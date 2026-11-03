import type {
  DatabasePoiInsert,
  DatabasePoiStaging,
  DatabasePoiStagingInsert,
} from '../types/database'; // Usa Insert type per scrittura
import type { OpeningHours } from '../types/index';
import type { Json } from '../types/supabase';
import { CANONICAL_POI_OPENING_DAYS } from '../types/write/poiForm';
import { serializeOpeningHours } from '../utils/jsonSerialization';
import { getSimilarity } from '../utils/stringUtils';
import { enrichStagingPoi } from './ai/generators/poiGenerator';
import type { RatedPoiResult } from './ai/generators/qualityGenerator';
import { supabase } from './supabaseClient';

const POSTGREST_MAX_ROWS = 1000;

export function escapePostgrestIlike(term: string): string {
  for (const char of term) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 31 || code === 127) {
      throw new Error('Termine di ricerca staging non utilizzabile.');
    }
  }
  const likeLiteral = term.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
  const quoted = likeLiteral.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  return `"%${quoted}%"`;
}

async function walkPagesUntilEmpty<T extends { id: string }>(
  fetchPage: (afterId: string | null) => Promise<T[]>,
  visit: (row: T) => void,
): Promise<void> {
  let afterId: string | null = null;
  for (;;) {
    const page = await fetchPage(afterId);
    if (page.length === 0) return;
    let previous: string | null = afterId;
    for (const row of page) {
      if (
        typeof row.id !== 'string' ||
        row.id.length === 0 ||
        (previous !== null && row.id <= previous)
      ) {
        throw new Error('[Staging] Paginazione interrotta: identificativo non crescente.');
      }
      previous = row.id;
      visit(row);
    }
    if (previous === null || previous === afterId) {
      throw new Error('[Staging] Paginazione interrotta: il cursore non avanza.');
    }
    afterId = previous;
  }
}

export async function readPagesUntilEmpty<T extends { id: string }>(
  fetchPage: (afterId: string | null) => Promise<T[]>,
): Promise<T[]> {
  const rows: T[] = [];
  await walkPagesUntilEmpty(fetchPage, (row) => {
    rows.push(row);
  });
  return rows;
}

function stagingPage<T>(data: T[] | null, error: { message: string } | null): T[] {
  if (error) throw new Error(error.message);
  if (data === null) throw new Error('[Staging] Paginazione interrotta: risposta assente.');
  return data;
}

export interface StagingFilter {
  cityId: string;
  status?: 'new' | 'ready' | 'imported' | 'discarded' | 'all';
  search?: string;
  page?: number;
  pageSize?: number;
  aiRating?: string[];
  rawCategories?: string[];
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
}

/**
 * DTO canonico per l'ingestione di dati nella tabella di staging.
 * Definisce il contratto minimo richiesto dai parser esterni.
 */
export interface StagingIngestDTO {
  osm_id: string;
  name: string;
  raw_category: string;
  coords_lat: number;
  coords_lng: number;
  address?: string;
  ai_rating?: 'high' | 'medium' | 'low';
}

const STAGING_SORT_COLUMNS = [
  'created_at',
  'updated_at',
  'name',
  'ai_rating',
  'raw_category',
  'processing_status',
  'coords_lat',
  'address',
  'osm_id',
] as const;

type StagingSortColumn = (typeof STAGING_SORT_COLUMNS)[number];

const STAGING_MAX_PAGE_SIZE = 200;

const STAGING_ITEMS_BY_IDS_CHUNK = 50;
const STAGING_ITEMS_BY_IDS_CONCURRENCY = 4;
const STAGING_WRITE_CHUNK = 50;

function uniqueStagingIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const id of ids) {
    if (id.length === 0 || seen.has(id)) continue;
    seen.add(id);
    unique.push(id);
  }
  return unique;
}

/** Tutti e 7 i giorni canonici, senza espansione o normalizzazione Lun–Dom. */
function enrichmentOpeningDaysAreComplete(days: string[]): boolean {
  if (days.length !== CANONICAL_POI_OPENING_DAYS.length) return false;
  for (const day of CANONICAL_POI_OPENING_DAYS) {
    if (!days.includes(day)) return false;
  }
  return true;
}

/**
 * Opening hours da enrichment (openingDays + openingHours).
 * Giorni mancanti/incompleti o fascia oraria assente → errore esplicito (no null, no placeholder).
 */
function requireOpeningHoursFromEnrichment(
  poiName: string,
  openingDays: string[] | undefined,
  openingHours: string | undefined,
  isEstimated: boolean | undefined,
): OpeningHours {
  if (!Array.isArray(openingDays) || openingDays.length === 0) {
    throw new Error(
      `[Staging] Promote blocked: opening days missing for "${poiName}" (all canonical days Lun–Dom required).`,
    );
  }
  if (!enrichmentOpeningDaysAreComplete(openingDays)) {
    throw new Error(
      `[Staging] Promote blocked: opening days incomplete for "${poiName}" (expected exactly ${CANONICAL_POI_OPENING_DAYS.length} days: ${CANONICAL_POI_OPENING_DAYS.join(', ')}).`,
    );
  }

  const morning = openingHours?.trim() ?? '';
  const openingRange = '(?:[01]\\d|2[0-3]):[0-5]\\d\\s*-\\s*(?:[01]\\d|2[0-3]):[0-5]\\d';
  const openingSlot = new RegExp(`^${openingRange}(?:\\s*,\\s*${openingRange})*$`);
  if (!openingSlot.test(morning)) {
    throw new Error(
      `[Staging] Promote blocked: opening hours time slot missing or malformed for "${poiName}" (expected HH:MM - HH:MM).`,
    );
  }

  return {
    days: [...openingDays],
    morning,
    afternoon: null,
    evening: null,
    isEstimated: isEstimated ?? false,
  };
}

const OSM_ID_LITERAL = /[A-Za-z0-9_-]/;
const OSM_ESCAPE_PREFIX = /^_x[0-9a-f]+x_/;

/**
 * Codifica iniettiva sui code unit UTF-16. Gli spazi restano nel risultato.
 * `/` resta `_x2fx_` e uno `_` che introduce già `_x…x_` resta `_x5fx_`.
 * Lo stesso `_` viene escapato se il carattere successivo non è letterale e,
 * insieme al prefisso `_x` + esadecimale canonico + `x`, formerebbe una
 * sequenza di escape già prodotta dall'algoritmo.
 */
function isLowerHexDigit(char: string): boolean {
  return /^[0-9a-f]$/.test(char);
}

function isCanonicalGeneratedEscape(hex: string): boolean {
  if (!/^(?:0|[1-9a-f][0-9a-f]*)$/.test(hex)) return false;
  const code = Number.parseInt(hex, 16);
  if (!Number.isInteger(code) || code < 0 || code > 0xffff || code.toString(16) !== hex) {
    return false;
  }
  return code === 0x5f || !OSM_ID_LITERAL.test(String.fromCharCode(code));
}

function underscoreStartsEscape(osmId: string, index: number): boolean {
  if (OSM_ESCAPE_PREFIX.test(osmId.slice(index))) return true;
  let cursor = index + 1;
  if (osmId[cursor] !== 'x') return false;
  cursor += 1;
  const hexStart = cursor;
  while (cursor < osmId.length && isLowerHexDigit(osmId[cursor] ?? '')) cursor += 1;
  if (osmId[cursor] !== 'x') return false;
  const next = osmId[cursor + 1];
  if (next === undefined || OSM_ID_LITERAL.test(next)) return false;
  return isCanonicalGeneratedEscape(osmId.slice(hexStart, cursor));
}

function encodeOsmIdBody(osmId: string): string {
  let encoded = '';
  for (let index = 0; index < osmId.length; index += 1) {
    const char = osmId[index] ?? '';
    if (char === '_' && underscoreStartsEscape(osmId, index)) {
      encoded += '_x5fx_';
      continue;
    }
    if (OSM_ID_LITERAL.test(char)) {
      encoded += char;
      continue;
    }
    encoded += `_x${char.charCodeAt(0).toString(16)}x_`;
  }
  return encoded;
}

function rejectIsolatedSurrogates(value: string): void {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0xd800 || code > 0xdfff) continue;
    const next = value.charCodeAt(index + 1);
    if (code <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
      index += 1;
      continue;
    }
    throw new Error('Identificativo OSM con surrogate Unicode isolata.');
  }
}

/** Byte UTF-8 dei code point scalari. Una surrogate isolata non è UTF-8. */
function utf8Bytes(value: string): number[] {
  rejectIsolatedSurrogates(value);
  const bytes: number[] = [];
  for (const char of value) {
    const point = char.codePointAt(0) ?? 0;
    if (point < 0x80) bytes.push(point);
    else if (point < 0x800) bytes.push(0xc0 | (point >> 6), 0x80 | (point & 0x3f));
    else if (point < 0x10000) {
      bytes.push(0xe0 | (point >> 12), 0x80 | ((point >> 6) & 0x3f), 0x80 | (point & 0x3f));
    } else {
      bytes.push(
        0xf0 | (point >> 18),
        0x80 | ((point >> 12) & 0x3f),
        0x80 | ((point >> 6) & 0x3f),
        0x80 | (point & 0x3f),
      );
    }
  }
  return bytes;
}

function rotateRight(value: number, shift: number): number {
  return (value >>> shift) | (value << (32 - shift));
}

/** SHA-256 dei byte UTF-8. Non è una prova matematica di unicità. */
function sha256Hex(bytes: readonly number[]): string {
  const primes = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const bitLength = bytes.length * 8;
  const padded = [...bytes, 0x80];
  while (padded.length % 64 !== 56) padded.push(0);
  const high = Math.floor(bitLength / 0x100000000);
  const low = bitLength >>> 0;
  padded.push((high >>> 24) & 0xff, (high >>> 16) & 0xff, (high >>> 8) & 0xff, high & 0xff);
  padded.push((low >>> 24) & 0xff, (low >>> 16) & 0xff, (low >>> 8) & 0xff, low & 0xff);
  const state = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const words = new Array<number>(64);
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      const base = offset + index * 4;
      words[index] =
        ((padded[base] ?? 0) << 24) |
        ((padded[base + 1] ?? 0) << 16) |
        ((padded[base + 2] ?? 0) << 8) |
        (padded[base + 3] ?? 0);
    }
    for (let index = 16; index < 64; index += 1) {
      const s0 =
        rotateRight(words[index - 15] ?? 0, 7) ^
        rotateRight(words[index - 15] ?? 0, 18) ^
        ((words[index - 15] ?? 0) >>> 3);
      const s1 =
        rotateRight(words[index - 2] ?? 0, 17) ^
        rotateRight(words[index - 2] ?? 0, 19) ^
        ((words[index - 2] ?? 0) >>> 10);
      words[index] = ((words[index - 16] ?? 0) + s0 + (words[index - 7] ?? 0) + s1) | 0;
    }
    let a = state[0] ?? 0;
    let b = state[1] ?? 0;
    let c = state[2] ?? 0;
    let d = state[3] ?? 0;
    let e = state[4] ?? 0;
    let f = state[5] ?? 0;
    let g = state[6] ?? 0;
    let h = state[7] ?? 0;
    for (let index = 0; index < 64; index += 1) {
      const sum1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
      const choice = (e & f) ^ (~e & g);
      const temp1 = (h + sum1 + choice + (primes[index] ?? 0) + (words[index] ?? 0)) | 0;
      const sum0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (sum0 + majority) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }
    state[0] = ((state[0] ?? 0) + a) | 0;
    state[1] = ((state[1] ?? 0) + b) | 0;
    state[2] = ((state[2] ?? 0) + c) | 0;
    state[3] = ((state[3] ?? 0) + d) | 0;
    state[4] = ((state[4] ?? 0) + e) | 0;
    state[5] = ((state[5] ?? 0) + f) | 0;
    state[6] = ((state[6] ?? 0) + g) | 0;
    state[7] = ((state[7] ?? 0) + h) | 0;
  }
  return state.map((word) => (word >>> 0).toString(16).padStart(8, '0')).join('');
}

export function buildPoiIdFromOsmId(osmId: string): string {
  const encoded = encodeOsmIdBody(osmId);
  const id = `osm_${encoded}`;
  if (id.length <= 200) return id;
  const digest = sha256Hex(utf8Bytes(osmId));
  // Calcolato solo per questo valore. Non riscrive identificativi già persistiti.
  return `osm_h_${digest}_${encoded.slice(0, 80)}`;
}

function assertFiniteStagingCoords(lat: number, lng: number, stagingId: string): void {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new Error(`[Staging] Coordinate non valide per staging ${stagingId}`);
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new Error(`[Staging] Coordinate fuori range per staging ${stagingId}`);
  }
}

function resolveStagingSortColumn(sortBy: string | undefined): StagingSortColumn {
  if (sortBy && (STAGING_SORT_COLUMNS as readonly string[]).includes(sortBy)) {
    return sortBy as StagingSortColumn;
  }
  return 'created_at';
}

// Colonne leggere per la lista
const LIGHTWEIGHT_COLS =
  'id, city_id, osm_id, name, raw_category, coords_lat, coords_lng, address, ai_rating, processing_status, created_at, updated_at';

/** Sottoinsieme di pois_staging restituito dalle query LIGHTWEIGHT_COLS. */
export type StagingPoiLightweight = {
  id: string;
  city_id: string;
  osm_id: string;
  name: string;
  raw_category: string | null;
  coords_lat: number;
  coords_lng: number;
  address: string | null;
  ai_rating: string | null;
  processing_status: string;
  created_at: string | null;
  updated_at: string | null;
};

function describeStagingPoiLightweightRowIssue(value: unknown): string | null {
  if (!value || typeof value !== 'object') return 'expected an object';
  if (!('id' in value) || typeof value.id !== 'string' || value.id.trim().length === 0) {
    return 'id must be a non-empty string';
  }
  if (
    !('city_id' in value) ||
    typeof value.city_id !== 'string' ||
    value.city_id.trim().length === 0
  )
    return 'city_id must be a non-empty string';
  if (
    !('osm_id' in value) ||
    typeof value.osm_id !== 'string' ||
    value.osm_id.trim().length === 0
  ) {
    return 'osm_id must be a non-empty string';
  }
  if (!('name' in value) || typeof value.name !== 'string' || value.name.trim().length === 0) {
    return 'name must be a non-empty string';
  }
  if (
    !('raw_category' in value) ||
    (typeof value.raw_category !== 'string' && value.raw_category !== null)
  )
    return 'raw_category must be a string or null';
  if (!('coords_lat' in value) || typeof value.coords_lat !== 'number')
    return 'coords_lat must be a finite number';
  if (!Number.isFinite(value.coords_lat) || value.coords_lat < -90 || value.coords_lat > 90) {
    return 'coords_lat must be a finite latitude';
  }
  if (!('coords_lng' in value) || typeof value.coords_lng !== 'number')
    return 'coords_lng must be a finite number';
  if (!Number.isFinite(value.coords_lng) || value.coords_lng < -180 || value.coords_lng > 180) {
    return 'coords_lng must be a finite longitude';
  }
  if (!('address' in value) || (typeof value.address !== 'string' && value.address !== null))
    return 'address must be a string or null';
  if (
    !('ai_rating' in value) ||
    (value.ai_rating !== null &&
      value.ai_rating !== 'high' &&
      value.ai_rating !== 'medium' &&
      value.ai_rating !== 'low')
  ) {
    return 'ai_rating must be high, medium, low or null';
  }
  if (
    !('processing_status' in value) ||
    (value.processing_status !== 'new' &&
      value.processing_status !== 'ready' &&
      value.processing_status !== 'imported' &&
      value.processing_status !== 'discarded')
  ) {
    return 'processing_status must be new, ready, imported or discarded';
  }
  if (
    !('created_at' in value) ||
    (typeof value.created_at !== 'string' && value.created_at !== null)
  )
    return 'created_at must be a string or null';
  if (
    !('updated_at' in value) ||
    (typeof value.updated_at !== 'string' && value.updated_at !== null)
  )
    return 'updated_at must be a string or null';
  return null;
}

function isStagingPoiLightweightRow(value: unknown): value is StagingPoiLightweight {
  return describeStagingPoiLightweightRowIssue(value) === null;
}

function parseStagingPoiLightweightRows(data: unknown): StagingPoiLightweight[] {
  if (!Array.isArray(data)) {
    throw new Error('[Staging] Expected an array of lightweight staging rows');
  }

  return data.map((row, index) => {
    if (!isStagingPoiLightweightRow(row)) {
      const issue = describeStagingPoiLightweightRowIssue(row) ?? 'unknown validation failure';
      throw new Error(`[Staging] Invalid lightweight staging row at index ${index}: ${issue}`);
    }
    return row;
  });
}

function stagingRowId(row: unknown): string {
  if (!row || typeof row !== 'object' || !('id' in row)) {
    throw new Error('[Staging] Paginazione interrotta: id assente.');
  }
  const id = row.id;
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('[Staging] Paginazione interrotta: id assente.');
  }
  return id;
}

async function readStagingPages<T extends { id: string }>(
  fetchPage: (afterId: string | null) => Promise<T[]>,
): Promise<T[]> {
  return readPagesUntilEmpty(fetchPage);
}

async function readCheckedPages(
  fetchPage: (afterId: string | null) => Promise<unknown[]>,
): Promise<unknown[]> {
  const wrapped = await readPagesUntilEmpty(async (afterId) => {
    const page = await fetchPage(afterId);
    return page.map((row) => ({ id: stagingRowId(row), row }));
  });
  return wrapped.map((item) => item.row);
}

export const getDistinctRawCategories = async (cityId: string): Promise<string[]> => {
  const rows = await readStagingPages(async (afterId) => {
    let query = supabase
      .from('pois_staging')
      .select('id, raw_category')
      .eq('city_id', cityId)
      .order('id', { ascending: true })
      .limit(POSTGREST_MAX_ROWS);
    if (afterId) query = query.gt('id', afterId);
    const { data, error } = await query;
    return stagingPage(data, error);
  }).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'unknown';
    throw new Error(`[Staging] getDistinctRawCategories failed: ${message}`);
  });
  const uniqueCats = new Set<string>();
  for (const row of rows) {
    if (row.raw_category) uniqueCats.add(row.raw_category);
  }
  return Array.from(uniqueCats).sort();
};

export const getStagingPois = async ({
  cityId,
  status = 'all',
  search = '',
  page = 1,
  pageSize = 50,
  aiRating = [],
  rawCategories = [],
  sortBy = 'created_at',
  sortDir = 'desc',
}: StagingFilter) => {
  const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  const safePageSize =
    Number.isFinite(pageSize) && pageSize > 0
      ? Math.min(Math.floor(pageSize), STAGING_MAX_PAGE_SIZE)
      : 50;
  const orderColumn = resolveStagingSortColumn(sortBy);

  let query = supabase
    .from('pois_staging')
    .select(LIGHTWEIGHT_COLS, { count: 'exact' }) // USO COLONNE LEGGERE
    .eq('city_id', cityId);

  if (status !== 'all') {
    query = query.eq('processing_status', status);
  }

  if (search) {
    const escaped = escapePostgrestIlike(search);
    query = query.or(`name.ilike.${escaped},address.ilike.${escaped}`);
  }

  if (aiRating && aiRating.length > 0) {
    query = query.in('ai_rating', aiRating);
  }

  if (rawCategories && rawCategories.length > 0) {
    query = query.in('raw_category', rawCategories);
  }

  const from = (safePage - 1) * safePageSize;
  const to = from + safePageSize - 1;

  const { data, count, error } = await query
    .order(orderColumn, { ascending: sortDir === 'asc' })
    .order('id', { ascending: true })
    .range(from, to);

  if (error) {
    console.error('Error fetching staging POIs:', error);
    throw error;
  }

  if (count === null) {
    throw new Error('[Staging] getStagingPois: conteggio assente.');
  }

  return { data: parseStagingPoiLightweightRows(data), count };
};

function stagingFilteredQuery(
  columns: string,
  filters: Omit<StagingFilter, 'page' | 'pageSize' | 'sortBy' | 'sortDir'>,
) {
  let query = supabase.from('pois_staging').select(columns).eq('city_id', filters.cityId);
  if (filters.status && filters.status !== 'all') {
    query = query.eq('processing_status', filters.status);
  }
  if (filters.search) {
    const escaped = escapePostgrestIlike(filters.search);
    query = query.or(`name.ilike.${escaped},address.ilike.${escaped}`);
  }
  if (filters.aiRating && filters.aiRating.length > 0) {
    query = query.in('ai_rating', filters.aiRating);
  }
  if (filters.rawCategories && filters.rawCategories.length > 0) {
    query = query.in('raw_category', filters.rawCategories);
  }
  return query;
}

export const getAllStagingPois = async (
  filters: Omit<StagingFilter, 'page' | 'pageSize'>,
): Promise<StagingPoiLightweight[]> => {
  const rows = await readCheckedPages(async (afterId) => {
    let page = stagingFilteredQuery(LIGHTWEIGHT_COLS, filters)
      .order('id', { ascending: true })
      .limit(POSTGREST_MAX_ROWS);
    if (afterId) page = page.gt('id', afterId);
    const { data, error } = await page;
    if (error) throw new Error(error.message);
    if (data === null) throw new Error('[Staging] Paginazione interrotta: risposta assente.');
    return data;
  });
  const parsed = parseStagingPoiLightweightRows(rows);
  parsed.sort((left, right) => {
    const created = (right.created_at ?? '').localeCompare(left.created_at ?? '');
    if (created !== 0) return created;
    return left.id.localeCompare(right.id);
  });
  return parsed;
};

export const getAllStagingIds = async (
  filters: Omit<StagingFilter, 'page' | 'pageSize'>,
): Promise<string[]> => {
  const rows = await readCheckedPages(async (afterId) => {
    let page = stagingFilteredQuery('id', filters)
      .order('id', { ascending: true })
      .limit(POSTGREST_MAX_ROWS);
    if (afterId) page = page.gt('id', afterId);
    const { data, error } = await page;
    if (error) throw new Error(error.message);
    if (data === null) throw new Error('[Staging] Paginazione interrotta: risposta assente.');
    return data;
  });
  return rows.map((row) => stagingRowId(row));
};

// FIX: Chunked fetch per evitare errori "Bad Request" su URL troppo lunghi
export const getStagingItemsByIds = async (ids: string[]): Promise<DatabasePoiStaging[]> => {
  const unique = uniqueStagingIds(ids);
  if (unique.length === 0) return [];

  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += STAGING_ITEMS_BY_IDS_CHUNK) {
    chunks.push(unique.slice(i, i + STAGING_ITEMS_BY_IDS_CHUNK));
  }

  const allData: DatabasePoiStaging[] = [];

  for (let i = 0; i < chunks.length; i += STAGING_ITEMS_BY_IDS_CONCURRENCY) {
    const batch = chunks.slice(i, i + STAGING_ITEMS_BY_IDS_CONCURRENCY);
    const results = await Promise.all(
      batch.map((chunk) => supabase.from('pois_staging').select('*').in('id', chunk)),
    );

    for (const result of results) {
      if (result.error) {
        throw new Error(`[Staging] getStagingItemsByIds chunk failed: ${result.error.message}`);
      }
      if (result.data === null) {
        throw new Error('[Staging] getStagingItemsByIds chunk failed: risposta assente.');
      }
      for (const row of result.data) allData.push(row);
    }
  }

  return allData;
};

const assertStagingIngestItem = (item: StagingIngestDTO): void => {
  if (item.osm_id.length === 0 || item.osm_id !== item.osm_id.trim()) {
    throw new Error('[Staging] osm_id non utilizzabile.');
  }
  if (item.name.trim().length === 0) {
    throw new Error('[Staging] osm_id e name sono obbligatori.');
  }
  const latitude = item.coords_lat;
  const longitude = item.coords_lng;
  const latitudeOk = Number.isFinite(latitude) && latitude >= -90 && latitude <= 90;
  const longitudeOk = Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
  if (!latitudeOk || !longitudeOk) {
    throw new Error('[Staging] Coordinate di ingestione fuori dai limiti geografici.');
  }
};

export const saveStagingBatch = async (cityId: string, rawItems: StagingIngestDTO[]) => {
  if (rawItems.length === 0) return { processed: 0, error: null };
  for (const item of rawItems) assertStagingIngestItem(item);

  const payload: DatabasePoiStagingInsert[] = rawItems.map((item) => ({
    city_id: cityId,
    osm_id: item.osm_id,
    name: item.name,
    raw_category: item.raw_category,
    coords_lat: item.coords_lat,
    coords_lng: item.coords_lng,
    address: item.address || null,
    ai_rating: item.ai_rating || 'medium',
    processing_status: 'new',
    updated_at: new Date().toISOString(),
  }));

  const { error } = await supabase
    .from('pois_staging')
    .upsert(payload, { onConflict: 'city_id,osm_id' });

  if (error) {
    console.error('Batch save error:', error);
    return { processed: 0, error };
  }

  return { processed: rawItems.length, error: null };
};

/**
 * Gli aggiornamenti partono in gruppi di STAGING_ITEMS_BY_IDS_CONCURRENCY.
 * Ogni aggiornamento del gruppo è atteso. Un errore viene rilevato prima del gruppo successivo.
 */
export const updateStagingAiRatings = async (results: RatedPoiResult[]) => {
  if (results.length === 0) return;
  for (let index = 0; index < results.length; index += STAGING_ITEMS_BY_IDS_CONCURRENCY) {
    const batch = results.slice(index, index + STAGING_ITEMS_BY_IDS_CONCURRENCY);
    const updateResults = await Promise.all(
      batch.map((item) => {
        const newStatus = item.rating === 'discard' ? 'discarded' : 'ready';
        const dbRating = item.rating === 'discard' ? 'low' : item.rating;
        return supabase
          .from('pois_staging')
          .update({
            ai_rating: dbRating,
            processing_status: newStatus,
            updated_at: new Date().toISOString(),
          })
          .eq('id', item.id);
      }),
    );
    for (const updateResult of updateResults) {
      if (updateResult.error) {
        throw new Error(`[Staging] updateStagingAiRatings failed: ${updateResult.error.message}`);
      }
    }
  }
};

/** I chunk già scritti restano scritti se un chunk successivo fallisce: non c'è una transazione unica. */
export const updateStagingStatus = async (
  ids: string[],
  status: 'new' | 'ready' | 'imported' | 'discarded',
) => {
  const unique = uniqueStagingIds(ids);
  for (let index = 0; index < unique.length; index += STAGING_WRITE_CHUNK) {
    const chunk = unique.slice(index, index + STAGING_WRITE_CHUNK);
    const { error } = await supabase
      .from('pois_staging')
      .update({
        processing_status: status,
        updated_at: new Date().toISOString(),
      })
      .in('id', chunk);
    if (error) throw error;
  }
};

/** I chunk già cancellati restano cancellati se un chunk successivo fallisce: non c'è una transazione unica. */
export const deleteStagingPois = async (ids: string[]) => {
  const unique = uniqueStagingIds(ids);
  for (let index = 0; index < unique.length; index += STAGING_WRITE_CHUNK) {
    const chunk = unique.slice(index, index + STAGING_WRITE_CHUNK);
    const { error } = await supabase.from('pois_staging').delete().in('id', chunk);
    if (error) throw error;
  }
};

export const clearCityStaging = async (cityId: string): Promise<number> => {
  const { error, count } = await supabase
    .from('pois_staging')
    .delete({ count: 'exact' })
    .eq('city_id', cityId);

  if (error) throw error;
  if (count === null) {
    throw new Error('[Staging] clearCityStaging: conteggio assente.');
  }
  return count;
};

// --- GESTIONE ORFANI SICURA (TAGGING) ---

/**
 * Tag manuale dello staging. deleteCity non lo chiama:
 * delete_city_admin scrive orphan_city_tag nella stessa transazione della cancellazione.
 */
export const orphanCityStaging = async (cityId: string, cityName: string): Promise<void> => {
  const { error: tagError } = await supabase
    .from('pois_staging')
    .update({ orphan_city_tag: cityName })
    .eq('city_id', cityId);
  if (tagError) {
    throw new Error(`[Staging] Tagging pois_staging failed: ${tagError.message}`);
  }
};

/**
 * Reclaim staging tagged by delete_city_admin (orphan_city_tag = cities.name).
 * Riassegna solo se tutte le righe con quel nome esatto appartengono a una sola città.
 * Nomi identici su città diverse interrompono il recupero senza scrivere.
 * Un solo city_id tra le righe trovate non dimostra che il nome sia unico tra tutte le città.
 * I chiamanti passano il nome e la città di destinazione, non l'id della città cancellata.
 * La lettura è completa per id crescente e si ferma solo su una pagina vuota.
 * SELECT e UPDATE non sono una transazione: tra le due un'altra scrittura può cambiare le righe.
 * L'UPDATE resta filtrato per city_id sorgente e tag esatto.
 * Il conteggio restituito è quello dell'UPDATE, non il numero di righe lette prima.
 * `pois_staging.city_id` nel contratto tipi è stringa obbligatoria.
 * `.neq('city_id', destinazione)` esclude la destinazione e, in SQL, anche un NULL:
 * questa query non alimenta il ramo `missing`, che resta sul controllo puro delle righe.
 */
export function resolveReclaimSourceCity(
  rows: readonly { city_id: string | null }[],
):
  | { status: 'empty' }
  | { status: 'missing' }
  | { status: 'ambiguous' }
  | { status: 'unique'; cityId: string } {
  const ids = new Set<string>();
  let missing = false;
  for (const row of rows) {
    if (!row.city_id) missing = true;
    else ids.add(row.city_id);
  }
  if (ids.size > 1 || (ids.size === 1 && missing)) return { status: 'ambiguous' };
  if (missing) return { status: 'missing' };
  if (ids.size === 0) return { status: 'empty' };
  const cityId = [...ids][0];
  if (!cityId) return { status: 'missing' };
  return { status: 'unique', cityId };
}

export const reclaimStagingByCityName = async (
  cityName: string,
  newCityId: string,
): Promise<number> => {
  const trimmedCityId = newCityId.trim();
  const trimmedName = cityName.trim();
  if (!trimmedCityId || !trimmedName) return 0;

  const rows = await readStagingPages(async (afterId) => {
    let query = supabase
      .from('pois_staging')
      .select('id, city_id')
      .eq('orphan_city_tag', trimmedName)
      .neq('city_id', trimmedCityId)
      .order('id', { ascending: true })
      .limit(POSTGREST_MAX_ROWS);
    if (afterId) query = query.gt('id', afterId);
    const { data, error } = await query;
    return stagingPage(data, error);
  }).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'unknown';
    throw new Error(`[Staging] Reclaiming staging failed: ${message}`);
  });
  const source = resolveReclaimSourceCity(rows);
  if (source.status === 'empty') return 0;
  if (source.status === 'ambiguous') {
    throw new Error(
      '[Staging] Reclaim ambiguo: lo stesso nome è il tag di più città. Nessuna riga è stata riassegnata.',
    );
  }
  if (source.status === 'missing') {
    throw new Error('[Staging] Reclaiming staging failed: city_id sorgente assente.');
  }
  const updated = await supabase
    .from('pois_staging')
    .update(
      {
        city_id: trimmedCityId,
        orphan_city_tag: null,
      },
      { count: 'exact' },
    )
    .eq('city_id', source.cityId)
    .eq('orphan_city_tag', trimmedName)
    .select('id');

  if (updated.error) {
    throw new Error(`[Staging] Reclaiming staging failed: ${updated.error.message}`);
  }
  if (updated.count === null) {
    throw new Error('[Staging] Reclaiming staging failed: conteggio aggiornamento assente.');
  }
  return updated.count;
};

export const getStagingStats = async (cityId: string) => {
  const stats: Record<'new' | 'ready' | 'imported' | 'discarded', number> = {
    new: 0,
    ready: 0,
    imported: 0,
    discarded: 0,
  };
  const isCountedStatus = (status: string): status is 'new' | 'ready' | 'imported' | 'discarded' =>
    status === 'new' || status === 'ready' || status === 'imported' || status === 'discarded';
  await walkPagesUntilEmpty(
    async (afterId) => {
      let query = supabase
        .from('pois_staging')
        .select('id, processing_status')
        .eq('city_id', cityId)
        .order('id', { ascending: true })
        .limit(POSTGREST_MAX_ROWS);
      if (afterId) query = query.gt('id', afterId);
      const { data, error } = await query;
      return stagingPage(data, error);
    },
    (row) => {
      if (isCountedStatus(row.processing_status)) stats[row.processing_status] += 1;
    },
  ).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'unknown';
    throw new Error(`[Staging] getStagingStats failed: ${message}`);
  });
  return stats;
};

interface StagingComparisonItem {
  id: string;
  osm_id: string;
  name: string;
  coords_lat: number;
  coords_lng: number;
  raw_category: string | null;
  address: string | null;
}

function stagingCoordsAreComparable(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function stagingDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  if (!stagingCoordsAreComparable(lat1, lon1) || !stagingCoordsAreComparable(lat2, lon2)) {
    return Number.POSITIVE_INFINITY;
  }
  const earthRadiusMeters = 6371000;
  const latDelta = ((lat2 - lat1) * Math.PI) / 180;
  const lonDelta = ((lon2 - lon1) * Math.PI) / 180;
  const lat1Rad = (lat1 * Math.PI) / 180;
  const lat2Rad = (lat2 * Math.PI) / 180;
  const a =
    Math.sin(latDelta / 2) * Math.sin(latDelta / 2) +
    Math.cos(lat1Rad) * Math.cos(lat2Rad) * Math.sin(lonDelta / 2) * Math.sin(lonDelta / 2);
  const distance = earthRadiusMeters * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number.isFinite(distance) ? distance : Number.POSITIVE_INFINITY;
}

function stagingItemsAreDuplicates(
  left: StagingComparisonItem,
  right: StagingComparisonItem,
): boolean {
  if (left.osm_id.length > 0 && left.osm_id === right.osm_id) return true;
  if (
    stagingDistanceMeters(left.coords_lat, left.coords_lng, right.coords_lat, right.coords_lng) >=
    20
  ) {
    return false;
  }
  return getSimilarity(left.name, right.name) > 0.8;
}

function stagingDataScore(item: StagingComparisonItem): number {
  let score = 0;
  if (item.address && item.address.length > 5) score += 2;
  if (item.raw_category && item.raw_category !== 'unknown') score += 1;
  if (item.name && item.name.length > 3) score += 1;
  return score;
}

/**
 * Tiene il record di qualità maggiore. A parità di punteggio vince l'id minore.
 * Un elemento è duplicato solo di un record tenuto: la vicinanza non è transitiva.
 */
export function stagingDuplicateIds(items: readonly StagingComparisonItem[]): string[] {
  const ranked = [...items].sort((left, right) => {
    const scoreDiff = stagingDataScore(right) - stagingDataScore(left);
    if (scoreDiff !== 0) return scoreDiff;
    return left.id.localeCompare(right.id);
  });
  const kept: StagingComparisonItem[] = [];
  const losers: string[] = [];
  for (const item of ranked) {
    if (kept.some((winner) => stagingItemsAreDuplicates(winner, item))) losers.push(item.id);
    else kept.push(item);
  }
  return losers;
}

// --- ALGORITMO DI DEDUPLICA (SMART) ---
export const deduplicateStagingData = async (cityId: string): Promise<number> => {
  try {
    // 1. Scarica tutti i dati staging della città (solo colonne per confronto)
    const data = await readStagingPages(async (afterId) => {
      let query = supabase
        .from('pois_staging')
        .select('id, osm_id, name, coords_lat, coords_lng, raw_category, address')
        .eq('city_id', cityId)
        .order('id', { ascending: true })
        .limit(POSTGREST_MAX_ROWS);
      if (afterId) query = query.gt('id', afterId);
      const { data: page, error } = await query;
      return stagingPage(page, error);
    }).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'unknown';
      throw new Error(`[Staging] Failed to load data for deduplication: ${message}`);
    });

    if (data.length === 0) {
      return 0;
    }

    const allItems: StagingComparisonItem[] = data.map((row) => ({
      id: row.id,
      osm_id: row.osm_id,
      name: row.name,
      coords_lat: row.coords_lat,
      coords_lng: row.coords_lng,
      raw_category: row.raw_category,
      address: row.address,
    }));

    // Confronto quadratico sull'intero insieme già letto: il costo cresce con il quadrato delle righe.
    // La lettura resta completa prima di ogni DELETE. L'ottimizzazione generale resta fuori da questa correzione.
    const toDeleteIds = new Set(stagingDuplicateIds(allItems));

    // 3. Esegui cancellazione massiva
    if (toDeleteIds.size > 0) {
      const ids = Array.from(toDeleteIds);
      const CHUNK = 500;
      for (let i = 0; i < ids.length; i += CHUNK) {
        const { error: deleteError } = await supabase
          .from('pois_staging')
          .delete()
          .in('id', ids.slice(i, i + CHUNK));
        if (deleteError) {
          throw new Error(`[Staging] Chunked delete failed: ${deleteError.message}`);
        }
      }
    }

    return toDeleteIds.size;
  } catch (e) {
    console.error('[Staging] Deduplication error:', e);
    throw e;
  }
};

export const promoteToLive = async (
  stagingItem: DatabasePoiStaging,
  cityName: string,
  useSearch: boolean = false,
): Promise<boolean> => {
  let cityId = '';
  let poiId = '';

  try {
    cityId = stagingItem.city_id.trim();
    if (cityId.length === 0) {
      throw new Error(`[Staging] Cannot promote staging item ${stagingItem.id} without city_id`);
    }

    if (typeof stagingItem.osm_id !== 'string' || stagingItem.osm_id.trim().length === 0) {
      throw new Error(`[Staging] Invalid osm_id for staging item ${stagingItem.id}`);
    }

    // 1. Arricchimento AI
    const enriched = await enrichStagingPoi(
      stagingItem.name,
      cityName,
      stagingItem.raw_category,
      useSearch,
    );

    if (enriched.description?.includes('Generazione AI fallita') || !enriched.description?.trim()) {
      throw new Error(
        `[Staging] Promote blocked: enrichment incomplete for "${stagingItem.name}" (description required).`,
      );
    }

    const openingHoursDomain = requireOpeningHoursFromEnrichment(
      stagingItem.name,
      enriched.openingDays,
      enriched.openingHours,
      enriched.isEstimated,
    );
    const openingHoursJson = serializeOpeningHours(openingHoursDomain);
    if (openingHoursJson === null) {
      throw new Error(
        `[Staging] Promote blocked: opening hours serialization failed for "${stagingItem.name}".`,
      );
    }

    assertFiniteStagingCoords(stagingItem.coords_lat, stagingItem.coords_lng, stagingItem.id);

    const category = enriched.category || 'discovery';

    const finalAddress = enriched.address ?? stagingItem.address ?? null;
    const finalStatus = 'draft';
    const stagingInterest = stagingItem.ai_rating || 'medium';

    poiId = buildPoiIdFromOsmId(stagingItem.osm_id);

    const visitDuration = enriched.visitDuration?.trim() || null;
    const priceLevel =
      enriched.priceLevel === 1 ||
      enriched.priceLevel === 2 ||
      enriched.priceLevel === 3 ||
      enriched.priceLevel === 4
        ? enriched.priceLevel
        : null;

    const newPoi: DatabasePoiInsert = {
      id: poiId,
      city_id: cityId,
      name: stagingItem.name,

      category: category,
      sub_category: enriched.rawSubCategory || stagingItem.raw_category || 'generic',

      description: enriched.description.trim(),

      coords_lat: stagingItem.coords_lat,
      coords_lng: stagingItem.coords_lng,
      address: finalAddress,

      visit_duration: visitDuration,
      price_level: priceLevel,

      tourism_interest: stagingInterest,
      ai_reliability: useSearch ? 'high' : 'medium',

      rating: 0,
      votes: 0,
      status: finalStatus, // Forced Draft
      date_added: new Date().toISOString(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),

      is_sponsored: false,
      tier: null,
      opening_hours: openingHoursJson,
      affiliate: null,
      link_metadata: null,
      showcase_expiry: null,
      created_by: 'Import System',
      updated_by: useSearch ? 'AI Pro + Search' : 'AI Flash',

      last_verified: new Date().toISOString(),
    };

    // 4. Promozione atomica (POI upsert + staging imported in un'unica transazione DB)
    const p_poi: Json = {
      id: newPoi.id,
      city_id: newPoi.city_id,
      name: newPoi.name,
      category: newPoi.category,
      sub_category: newPoi.sub_category,
      description: newPoi.description,
      coords_lat: newPoi.coords_lat,
      coords_lng: newPoi.coords_lng,
      address: newPoi.address,
      visit_duration: newPoi.visit_duration,
      price_level: newPoi.price_level,
      tourism_interest: newPoi.tourism_interest,
      ai_reliability: newPoi.ai_reliability,
      rating: newPoi.rating,
      votes: newPoi.votes,
      status: newPoi.status,
      date_added: newPoi.date_added,
      created_at: newPoi.created_at,
      updated_at: newPoi.updated_at,
      is_sponsored: newPoi.is_sponsored,
      tier: newPoi.tier,
      opening_hours: newPoi.opening_hours,
      affiliate: newPoi.affiliate,
      link_metadata: newPoi.link_metadata,
      showcase_expiry: newPoi.showcase_expiry,
      created_by: newPoi.created_by,
      updated_by: newPoi.updated_by,
      last_verified: newPoi.last_verified,
    };

    const { error: rpcError } = await supabase.rpc('promote_staging_poi_to_live', {
      p_staging_id: stagingItem.id,
      p_poi,
    });

    if (rpcError) {
      throw new Error(`[Staging] Atomic promote failed for ${stagingItem.id}: ${rpcError.message}`);
    }
  } catch (e) {
    console.error(`Failed to promote item ${stagingItem.name}:`, e);
    return false;
  }

  return true;
};
