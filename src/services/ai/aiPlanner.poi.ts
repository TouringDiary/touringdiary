import { POI_CATEGORY_VALUES, TOURISM_INTEREST_VALUES } from '../../constants/governance';
import type { OpeningHours, TourismInterest } from '../../types/shared/primitives';
import { parseVisitDurationMinutes } from './aiPlanner.time';
import type { PlannerPoiRef } from './aiPlanner.types';

const ACTIVITY_NAME_PREFIX_RE = /^(Partenza da|Rientro a|Partenza|Rientro)[:\s]*/i;

function interestRank(interest: TourismInterest | undefined): number {
  if (interest === 'high') return 0;
  if (interest === 'medium') return 1;
  if (interest === 'low') return 2;
  return 3;
}

function isUsablePlannerPoiRef(p: unknown): p is PlannerPoiRef {
  if (p == null || typeof p !== 'object' || Array.isArray(p)) return false;
  const rec = p as PlannerPoiRef;
  if (typeof rec.id !== 'string' || rec.id.length === 0 || rec.id !== rec.id.trim()) return false;
  if (typeof rec.name !== 'string' || rec.name.trim().length === 0) return false;
  if (typeof rec.category !== 'string' || rec.category.trim().length === 0) return false;
  return true;
}

/** Runtime gate for POI / AI stop categories (`POI_CATEGORY_VALUES`). */
export function isDomainPoiCategory(value: unknown): value is (typeof POI_CATEGORY_VALUES)[number] {
  return typeof value === 'string' && (POI_CATEGORY_VALUES as readonly string[]).includes(value);
}

function asDomainTourismInterest(value: unknown): TourismInterest | undefined {
  if (typeof value !== 'string') return undefined;
  return (TOURISM_INTEREST_VALUES as readonly string[]).includes(value)
    ? (value as TourismInterest)
    : undefined;
}

/**
 * HIGH → MEDIUM first; LOW only to fill remaining slots. Unknown / malformed interest last.
 * `limit` must be a finite integer ≥ 0 (0 → empty list). Invalid limits throw.
 * Malformed POI refs (missing usable name/id/category) are skipped — never crash on `.localeCompare`.
 * Non-domain `tourismInterest` values are ignored for ranking (not treated as high/medium).
 */
export function selectPoisByTourismInterest(
  availablePois: readonly PlannerPoiRef[],
  limit: number,
): PlannerPoiRef[] {
  if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new RangeError(
      'selectPoisByTourismInterest: limit deve essere un intero sicuro ≥ 0 (valori negativi, frazionari o non finiti non ammessi).',
    );
  }
  if (limit === 0) return [];
  if (!Array.isArray(availablePois)) {
    throw new RangeError('selectPoisByTourismInterest: availablePois deve essere un array.');
  }

  const usable = availablePois.filter(isUsablePlannerPoiRef);
  const sorted = [...usable].sort((a, b) => {
    const rankDiff =
      interestRank(asDomainTourismInterest(a.tourismInterest)) -
      interestRank(asDomainTourismInterest(b.tourismInterest));
    if (rankDiff !== 0) return rankDiff;
    return a.name.localeCompare(b.name, 'it');
  });
  const highMedium = sorted.filter((p) => {
    const interest = asDomainTourismInterest(p.tourismInterest);
    return interest === 'high' || interest === 'medium';
  });
  if (highMedium.length >= limit) return highMedium.slice(0, limit);
  const rest = sorted.filter((p) => {
    const interest = asDomainTourismInterest(p.tourismInterest);
    return interest !== 'high' && interest !== 'medium';
  });
  return [...highMedium, ...rest].slice(0, limit);
}

/**
 * Display name after stripping departure/return prefixes used at apply time.
 * Empty / whitespace-only / prefix-only → null (not usable).
 */
export function usablePlannerActivityName(raw: string | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(ACTIVITY_NAME_PREFIX_RE, '').trim();
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Builds a compact opening-hours description from structured data only.
 * Domain slots (`morning`/`afternoon`/`evening`) are free-form `string | null`
 * (see `OpeningHours` / poiForm / poiMapper) — not HH:MM; no invented time grammar.
 * Malformed records / non-string `days` / wrong-typed slots → undefined (no coerced summary).
 * Estimated hours are flagged — never presented as verified.
 */
export function describeOpeningHours(
  hours: OpeningHours | null | undefined,
): { summary: string; isEstimated: boolean } | undefined {
  if (hours == null || typeof hours !== 'object' || Array.isArray(hours)) return undefined;
  if (!Array.isArray(hours.days)) return undefined;
  for (const day of hours.days) {
    if (typeof day !== 'string') return undefined;
  }
  const days = hours.days.filter((day) => day.trim().length > 0);

  const readSlot = (value: unknown): string | undefined | 'invalid' => {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'string') return 'invalid';
    return value.trim().length > 0 ? value : undefined;
  };
  const morning = readSlot(hours.morning);
  const afternoon = readSlot(hours.afternoon);
  const evening = readSlot(hours.evening);
  if (morning === 'invalid' || afternoon === 'invalid' || evening === 'invalid') {
    return undefined;
  }
  if (
    hours.isEstimated !== undefined &&
    hours.isEstimated !== null &&
    typeof hours.isEstimated !== 'boolean'
  ) {
    return undefined;
  }

  const parts = [morning, afternoon, evening].filter(
    (slot): slot is string => typeof slot === 'string',
  );
  if (days.length === 0 && parts.length === 0) return undefined;
  const isEstimated = hours.isEstimated === true;
  const estimated = isEstimated ? ' (stima — non verificato)' : '';
  return {
    summary: `giorni:[${days.join(',')}] fasce:[${parts.join(' | ')}]${estimated}`,
    isEstimated,
  };
}

/** @deprecated Prefer describeOpeningHours — kept for callers that only need the summary string. */
export function summarizeOpeningHours(hours: OpeningHours | null | undefined): string | undefined {
  return describeOpeningHours(hours)?.summary;
}

/**
 * Resolve destination city id from a manifest-like list by exact name (case-insensitive).
 * Returns an id only when there is exactly one name match with a valid non-empty id
 * (no leading/trailing spaces). Zero matches, homonyms, or invalid id → null.
 */
export function resolveDestinationCityIdFromManifest(
  cities: readonly { id: string; name: string }[],
  destination: string,
): string | null {
  if (typeof destination !== 'string') return null;
  const needle = destination.trim().toLowerCase();
  if (!needle) return null;
  if (!Array.isArray(cities)) return null;
  const matches = cities.filter((c) => {
    if (c == null || typeof c !== 'object' || Array.isArray(c)) return false;
    if (typeof c.name !== 'string' || typeof c.id !== 'string') return false;
    return c.name.trim().toLowerCase() === needle;
  });
  if (matches.length !== 1) return null;
  const id = matches[0].id;
  if (id.length === 0 || id !== id.trim()) return null;
  return id;
}

/**
 * Real POI cityId must be a non-empty trimmed string that exists in the manifest.
 * No destination fallback — nearby-city POIs keep their own city id.
 */
export function resolveTrustedPoiCityIdFromManifest(
  cityId: string | undefined,
  cities: readonly { id: string }[],
): string | null {
  if (typeof cityId !== 'string') return null;
  if (cityId.length === 0 || cityId !== cityId.trim()) return null;
  if (!Array.isArray(cities)) return null;
  for (const c of cities) {
    if (c == null || typeof c !== 'object' || Array.isArray(c)) continue;
    if (typeof c.id !== 'string' || c.id.length === 0 || c.id !== c.id.trim()) continue;
    if (c.id === cityId) return cityId;
  }
  return null;
}

export type UsableCachePoiLookup<T extends { id: string }> =
  | { kind: 'none' }
  | { kind: 'unique'; poi: T }
  | { kind: 'ambiguous'; count: number };

/**
 * Safe lookup in a candidate-POI cache: skips null/malformed entries.
 * Duplicate usable ids → `ambiguous` (caller must reject, never pick arbitrarily).
 */
export function lookupUsableCachedPoiById<T extends { id: string }>(
  cache: readonly unknown[],
  matchedId: string,
): UsableCachePoiLookup<T> {
  if (typeof matchedId !== 'string' || matchedId.length === 0 || matchedId !== matchedId.trim()) {
    return { kind: 'none' };
  }
  if (!Array.isArray(cache)) return { kind: 'none' };
  const matches: T[] = [];
  for (const entry of cache) {
    if (entry == null || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const p = entry as {
      id?: unknown;
      name?: unknown;
      category?: unknown;
    };
    if (typeof p.id !== 'string' || p.id !== matchedId) continue;
    if (p.id.length === 0 || p.id !== p.id.trim()) continue;
    if (typeof p.name !== 'string' || p.name.trim().length === 0) continue;
    if (typeof p.category !== 'string' || p.category.trim().length === 0) continue;
    matches.push(entry as T);
  }
  if (matches.length === 0) return { kind: 'none' };
  if (matches.length > 1) return { kind: 'ambiguous', count: matches.length };
  return { kind: 'unique', poi: matches[0] };
}

/**
 * Unique usable cache match only. None or ambiguous → undefined
 * (ambiguous must be rejected by callers that care — prefer `lookupUsableCachedPoiById`).
 */
export function findUsableCachedPoiById<T extends { id: string }>(
  cache: readonly unknown[],
  matchedId: string,
): T | undefined {
  const lookup = lookupUsableCachedPoiById<T>(cache, matchedId);
  return lookup.kind === 'unique' ? lookup.poi : undefined;
}

/** True when cache has exactly one usable POI with the given id. */
export function cacheHasUsablePoiId(cache: readonly unknown[], matchedId: string): boolean {
  return lookupUsableCachedPoiById(cache, matchedId).kind === 'unique';
}

/** Same usability gate used before caching candidate POIs for apply. */
export function isUsableCandidatePoi(p: unknown): boolean {
  if (p == null || typeof p !== 'object' || Array.isArray(p)) return false;
  const rec = p as { id?: unknown; name?: unknown; category?: unknown };
  return (
    typeof rec.id === 'string' &&
    rec.id.length > 0 &&
    rec.id === rec.id.trim() &&
    typeof rec.name === 'string' &&
    rec.name.trim().length > 0 &&
    typeof rec.category === 'string' &&
    rec.category.trim().length > 0
  );
}

/**
 * Optional text field gate for AI / POI copy paths.
 * Distinguishes absent, blank/whitespace-only, wrong type, and usable string (unaltered).
 */
export type OptionalTextFieldClassification =
  | { status: 'absent' }
  | { status: 'blank' }
  | { status: 'invalid_type' }
  | { status: 'ok'; value: string };

export function classifyOptionalTextField(value: unknown): OptionalTextFieldClassification {
  if (value === undefined) return { status: 'absent' };
  if (typeof value !== 'string') return { status: 'invalid_type' };
  if (value.trim().length === 0) return { status: 'blank' };
  return { status: 'ok', value };
}

/** Trusted coords object only — wrong types / out-of-range / (0,0) → undefined. */
export function trustedCoordsFromUnknown(
  coords: unknown,
): { lat: number; lng: number } | undefined {
  if (coords == null || typeof coords !== 'object' || Array.isArray(coords)) return undefined;
  const rec = coords as { lat?: unknown; lng?: unknown };
  if (typeof rec.lat !== 'number' || typeof rec.lng !== 'number') return undefined;
  if (!hasTrustedGeoCoords(rec.lat, rec.lng)) return undefined;
  return { lat: rec.lat, lng: rec.lng };
}

/**
 * POI `imageUrl` usable for itinerary copy — verified project contract:
 * - absent / blank string = no image (`src/types/models/City.ts`)
 * - http(s) absolute URLs (`isHttpImageUrl` in `src/services/city/poi/poiWrite.ts`)
 * - scheme-less storage/relative paths used alongside public Storage URLs
 *   (`buildPublicStorageUrl` / assignment paths; not foreign schemes)
 * Dangerous schemes and malformed values are omitted; legitimate formats kept.
 */
export function usablePoiImageUrl(value: unknown): string | undefined {
  const field = classifyOptionalTextField(value);
  if (field.status !== 'ok') return undefined;
  const raw = field.value;
  const trimmed = raw.trim();
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return undefined;
  }
  if (trimmed.startsWith('//')) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return raw;
    return undefined;
  } catch {
    // Not an absolute URL — allow scheme-less product paths (bucket/…), not free-form labels.
    if (
      trimmed.includes('://') ||
      trimmed.includes('\\') ||
      /\s/.test(trimmed) ||
      !trimmed.includes('/')
    ) {
      return undefined;
    }
    return raw;
  }
}

/**
 * Community POI star rating — verified project contract:
 * - promote staging: `rating non valido (consentiti 0-5, escluso NaN)`
 *   (`supabase/migrations/20260924182000_promote_staging_poi_post_mf5_image.sql`)
 * - UI: `StarRating` default max = 5 (`src/components/common/StarRating.tsx`)
 * - model: optional number; absent = no known score (`src/types/models/City.ts`)
 * Absent / out of range / non-finite → omit (never invent a score).
 */
export function usablePoiRating(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  if (value < 0 || value > 5) return undefined;
  return value;
}

/**
 * Fields safe to copy from a real cached POI into an itinerary stop.
 * Omits optional fields that are absent or not usable; never invents values.
 * `description` follows PointOfInterest contract: string ('' when no usable text).
 */
export function extractTrustedRealPoiCopy(poi: {
  id: string;
  name: string;
  category: string;
  description?: unknown;
  imageUrl?: unknown;
  rating?: unknown;
  votes?: unknown;
  coords?: unknown;
  address?: unknown;
  visitDuration?: unknown;
}): {
  description: string;
  imageUrl?: string;
  rating?: number;
  votes?: number;
  coords?: { lat: number; lng: number };
  address?: string;
  visitDuration?: string;
} {
  const descriptionField = classifyOptionalTextField(poi.description);
  const description = descriptionField.status === 'ok' ? descriptionField.value : '';
  const addressField = classifyOptionalTextField(poi.address);
  const imageUrl = usablePoiImageUrl(poi.imageUrl);
  const rating = usablePoiRating(poi.rating);
  const votes =
    typeof poi.votes === 'number' && Number.isSafeInteger(poi.votes) && poi.votes >= 0
      ? poi.votes
      : undefined;
  const coords = trustedCoordsFromUnknown(poi.coords);
  const visitDuration =
    typeof poi.visitDuration === 'string' && parseVisitDurationMinutes(poi.visitDuration) != null
      ? poi.visitDuration
      : undefined;

  return {
    description,
    ...(imageUrl !== undefined ? { imageUrl } : {}),
    ...(rating !== undefined ? { rating } : {}),
    ...(votes !== undefined ? { votes } : {}),
    ...(coords !== undefined ? { coords } : {}),
    ...(addressField.status === 'ok' ? { address: addressField.value } : {}),
    ...(visitDuration !== undefined ? { visitDuration } : {}),
  };
}

/** Finite coords in geographic range, excluding the codebase placeholder (0,0). */
export function hasTrustedGeoCoords(lat: number | undefined, lng: number | undefined): boolean {
  if (lat === undefined || lng === undefined) return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat === 0 && lng === 0) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  return true;
}

/**
 * Neutralizes control / line-breaking chars and prompt delimiters so POI / base fields
 * cannot break `ID: "…" | NOME: "…" | …` or quoted daily base lines.
 * `|` → space (no false fields); quotes/backslashes escaped; U+2028/U+2029 and C1 → space.
 */
function escapePlannerPromptField(value: string): string {
  let out = '';
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      code < 0x20 ||
      code === 0x7f ||
      (code >= 0x80 && code <= 0x9f) ||
      code === 0x2028 ||
      code === 0x2029
    ) {
      out += ' ';
      continue;
    }
    if (ch === '|') {
      out += ' ';
      continue;
    }
    if (ch === '\\' || ch === '"') {
      out += `\\${ch}`;
      continue;
    }
    out += ch;
  }
  return out;
}

function formatPoiLine(p: PlannerPoiRef): string {
  if (!isUsablePlannerPoiRef(p)) {
    throw new Error(
      'POI prompt malformato: id, name e category devono essere stringhe utilizzabili.',
    );
  }
  const id = escapePlannerPromptField(p.id);
  const name = escapePlannerPromptField(p.name);
  const category = escapePlannerPromptField(p.category);
  // Optional fields: each checked by its own contract; never required; malformed → omitted.
  const sub =
    typeof p.subCategory === 'string' && p.subCategory.trim().length > 0
      ? escapePlannerPromptField(p.subCategory)
      : '';
  const geo =
    hasTrustedGeoCoords(p.lat, p.lng) && p.lat !== undefined && p.lng !== undefined
      ? ` | LAT:${p.lat.toFixed(4)} LNG:${p.lng.toFixed(4)}`
      : '';
  const domainInterest = asDomainTourismInterest(p.tourismInterest);
  const interest = domainInterest ? ` | INTEREST:${domainInterest}` : '';
  const ratingValue = usablePoiRating(p.rating);
  const rating = ratingValue !== undefined ? ` | RATING:${ratingValue}` : '';
  let hours = '';
  const hoursSummary =
    typeof p.openingHoursSummary === 'string' && p.openingHoursSummary.trim().length > 0
      ? p.openingHoursSummary
      : undefined;
  // Malformed estimated flag → omit hours (do not present as trustworthy).
  const estimatedFlagOk =
    p.openingHoursIsEstimated === undefined || typeof p.openingHoursIsEstimated === 'boolean';
  if (hoursSummary !== undefined && estimatedFlagOk) {
    // Reported ≠ verified: both tags are informational only; validation does not check opening hours.
    const tag = p.openingHoursIsEstimated === true ? 'HOURS_ESTIMATED' : 'HOURS_UNVERIFIED';
    hours = ` | ${tag}:${escapePlannerPromptField(hoursSummary)}`;
  }
  return `ID: "${id}" | NOME: "${name}" | CAT: "${category}" | SUB: "${sub}"${interest}${rating}${geo}${hours}`;
}

/** Prompt shortlist index: usable refs only; duplicate ids are rejected (fail-closed). */
function buildPromptPoiByIdMap(promptPois: readonly PlannerPoiRef[]): Map<string, PlannerPoiRef> {
  const map = new Map<string, PlannerPoiRef>();
  for (const p of promptPois) {
    if (!isUsablePlannerPoiRef(p)) continue;
    if (map.has(p.id)) {
      throw new Error(`promptPois malformato: id duplicato "${p.id}".`);
    }
    map.set(p.id, p);
  }
  return map;
}

/** Prompt shortlist block: one physical line per POI (fields escaped). */
export function buildPlannerPoiSourceList(pois: readonly PlannerPoiRef[]): string {
  return pois.map(formatPoiLine).join('\n');
}

/** @internal Shared by validation/modify — not part of the public facade surface. */
export { buildPromptPoiByIdMap, escapePlannerPromptField, isUsablePlannerPoiRef };
