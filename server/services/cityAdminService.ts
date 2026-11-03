import {
  CITY_BADGE_VALUES,
  CITY_STATUS_VALUES,
  EDITORIAL_STATUS_DB_VALUES,
  IMAGE_LICENSE_VALUES,
} from '../../src/constants/governance';
import type { CityUpsertPayload } from '../../src/types/write';
import { supabaseAdmin } from '../supabaseAdmin';

type CityStatus = (typeof CITY_STATUS_VALUES)[number];
type CityBadge = (typeof CITY_BADGE_VALUES)[number];

const ALLOWED_STATUSES = new Set<string>(CITY_STATUS_VALUES);
const ALLOWED_BADGES = new Set<string>(CITY_BADGE_VALUES);
const ALLOWED_LICENSES = new Set<string>(IMAGE_LICENSE_VALUES);
const ALLOWED_EDITORIAL_STATUSES = new Set<string>(EDITORIAL_STATUS_DB_VALUES);
const MEDIA_STATUSES = new Set<string>(['real', 'placeholder', 'missing']);

export function isCityStatus(value: string): value is CityStatus {
  return ALLOWED_STATUSES.has(value);
}

export function isCityBadge(value: string): value is CityBadge {
  return ALLOWED_BADGES.has(value);
}

/** Contratto condiviso con cityPayloadMapper / CityUpsertPayload. */
export type CityWritePayload = CityUpsertPayload;

export interface CityManifestPatch {
  name: string;
  zone?: string | null;
  status?: CityStatus | null;
  updated_at: string;
}

function assertAdminClient() {
  if (!supabaseAdmin) {
    throw new Error('Supabase Admin client not initialized');
  }
  return supabaseAdmin;
}

const CITY_WRITE_KEYS = [
  'name',
  'continent',
  'nation',
  'admin_region',
  'zone',
  'coords_lat',
  'coords_lng',
  'description',
  'slug',
  'status',
  'image_url',
  'image_status',
  'image_credit',
  'image_license',
  'hero_image',
  'hero_status',
  'rating',
  'visitors',
  'is_featured',
  'special_badge',
  'home_order',
  'subtitle',
  'history_snippet',
  'history_full',
  'official_website',
  'patron_details',
  'patron_editorial_status',
  'ratings',
  'gallery',
  'generation_logs',
  'updated_at',
] as const;

function pickKnownCityFields(source: object): Record<string, unknown> {
  const allowed = new Set<string>(CITY_WRITE_KEYS);
  return Object.fromEntries(Object.entries(source).filter(([key]) => allowed.has(key)));
}

const NULLABLE_TEXT_FIELDS = new Set<string>([
  'continent',
  'nation',
  'admin_region',
  'zone',
  'description',
  'slug',
  'image_url',
  'image_credit',
  'hero_image',
  'subtitle',
  'history_snippet',
  'history_full',
  'official_website',
]);

const NULLABLE_NUMBER_FIELDS = new Set<string>([
  'coords_lat',
  'coords_lng',
  'rating',
  'visitors',
  'home_order',
]);

const JSON_FIELDS = new Set<string>(['patron_details', 'ratings', 'gallery', 'generation_logs']);

function isNullableText(value: unknown): boolean {
  return value === null || typeof value === 'string';
}

function isNullableNumber(value: unknown): boolean {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function isJsonValue(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      if (!Object.hasOwn(value, index) || !isJsonValue(value[index])) return false;
    }
    return true;
  }
  if (typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  return Object.values(value).every((item) => item !== undefined && isJsonValue(item));
}

function isAllowedCityValue(key: string, value: unknown): boolean {
  if (NULLABLE_TEXT_FIELDS.has(key)) return isNullableText(value);
  if (NULLABLE_NUMBER_FIELDS.has(key)) return isNullableNumber(value);
  if (JSON_FIELDS.has(key)) return isJsonValue(value);
  if (key === 'is_featured') return value === null || typeof value === 'boolean';
  if (key === 'updated_at') return typeof value === 'string';
  if (key === 'image_status' || key === 'hero_status') {
    return typeof value === 'string' && MEDIA_STATUSES.has(value);
  }
  if (key === 'image_license') {
    return value === null || (typeof value === 'string' && ALLOWED_LICENSES.has(value));
  }
  if (key === 'special_badge') {
    return value === null || (typeof value === 'string' && ALLOWED_BADGES.has(value));
  }
  if (key === 'patron_editorial_status') {
    return value === null || (typeof value === 'string' && ALLOWED_EDITORIAL_STATUSES.has(value));
  }
  return key === 'status' && (value === null || (typeof value === 'string' && isCityStatus(value)));
}

function cityWriteFields(cityId: string, raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('City name is required');
  }
  const body = Object.fromEntries(Object.entries(raw));
  if (typeof body.id !== 'string' || body.id !== cityId) {
    throw new Error('City ID mismatch');
  }
  if (typeof body.name !== 'string' || !body.name.trim()) {
    throw new Error('City name is required');
  }
  if (
    Object.hasOwn(body, 'status') &&
    body.status != null &&
    !isAllowedCityValue('status', body.status)
  ) {
    throw new Error('Invalid city status');
  }
  for (const key of CITY_WRITE_KEYS) {
    if (key === 'name' || !Object.hasOwn(body, key)) continue;
    if (!isAllowedCityValue(key, body[key])) throw new Error('Richiesta non valida.');
  }
  const fields = pickKnownCityFields(body);
  fields.name = body.name.trim();
  if (fields.status == null) delete fields.status;
  return fields;
}

function isCityIdUniqueConflict(error: {
  code?: string;
  details?: string | null;
  message: string;
}): boolean {
  if (error.code !== '23505') return false;
  const details = `${error.details ?? ''}\n${error.message}`;
  return /\(id\)\s*=/.test(details) || details.includes('cities_pkey');
}

export async function persistCityDetails(cityId: string, raw: unknown) {
  const updateFields = cityWriteFields(cityId, raw);
  const admin = assertAdminClient();

  const { data: existing, error: existingError } = await admin
    .from('cities')
    .select('id')
    .eq('id', cityId)
    .maybeSingle();

  if (existingError) {
    throw new Error(existingError.message);
  }

  if (existing) {
    const { data, error } = await admin
      .from('cities')
      .update(updateFields)
      .eq('id', cityId)
      .select('id, updated_at')
      .single();

    if (error || !data) {
      throw new Error(error?.message || 'City update failed');
    }

    return data;
  }

  const { data, error } = await admin
    .from('cities')
    .insert({ id: cityId, ...updateFields })
    .select('id, updated_at')
    .single();

  if (error && isCityIdUniqueConflict(error)) {
    const retry = await admin
      .from('cities')
      .update(updateFields)
      .eq('id', cityId)
      .select('id, updated_at')
      .maybeSingle();
    if (retry.error || !retry.data) {
      throw new Error('City insert conflict');
    }
    return retry.data;
  }
  if (error?.code === '23505') {
    throw new Error('City insert conflict');
  }

  if (error || !data) {
    throw new Error(error?.message || 'City insert failed');
  }

  return data;
}

export async function updateCityStatus(cityId: string, status: CityStatus) {
  if (!ALLOWED_STATUSES.has(status)) {
    throw new Error('Invalid status');
  }

  const admin = assertAdminClient();
  const updated_at = new Date().toISOString();

  const { data, error } = await admin
    .from('cities')
    .update({ status, updated_at })
    .eq('id', cityId)
    .select('id, status, updated_at')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Status update failed');
  }

  return data;
}

function manifestFields(raw: unknown): {
  name: string;
  updated_at: string;
  zone?: string | null;
  status?: CityStatus;
} {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('City name is required');
  }
  const patch = Object.fromEntries(Object.entries(raw));
  if (typeof patch.name !== 'string' || !patch.name.trim()) {
    throw new Error('City name is required');
  }
  if (typeof patch.updated_at !== 'string' || Number.isNaN(Date.parse(patch.updated_at))) {
    throw new Error('Richiesta non valida.');
  }
  const fields: {
    name: string;
    updated_at: string;
    zone?: string | null;
    status?: CityStatus;
  } = {
    name: patch.name.trim(),
    updated_at: patch.updated_at,
  };
  if (Object.hasOwn(patch, 'zone')) {
    if (patch.zone === null) {
      fields.zone = null;
    } else if (typeof patch.zone === 'string' && patch.zone.trim()) {
      fields.zone = patch.zone.trim();
    } else {
      throw new Error('Richiesta non valida.');
    }
  }
  if (patch.status != null) {
    if (typeof patch.status !== 'string' || !isCityStatus(patch.status)) {
      throw new Error('Invalid city status');
    }
    fields.status = patch.status;
  }
  return fields;
}

export async function patchCityManifestFields(cityId: string, patch: unknown) {
  const fields = manifestFields(patch);
  const admin = assertAdminClient();

  const { data, error } = await admin
    .from('cities')
    .update(fields)
    .eq('id', cityId)
    .select('id, updated_at')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Manifest update failed');
  }

  return data;
}

export async function patchCityBadge(cityId: string, special_badge: CityBadge | null) {
  if (special_badge != null && !ALLOWED_BADGES.has(special_badge)) {
    throw new Error('Invalid city badge');
  }

  const admin = assertAdminClient();

  const { data, error } = await admin
    .from('cities')
    .update({ special_badge, updated_at: new Date().toISOString() })
    .eq('id', cityId)
    .select('id, updated_at')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Badge update failed');
  }

  return data;
}

export async function patchCityHomeOrder(cityId: string, home_order: number | null) {
  const admin = assertAdminClient();

  const { data, error } = await admin
    .from('cities')
    .update({ home_order, updated_at: new Date().toISOString() })
    .eq('id', cityId)
    .select('id, updated_at')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Home order update failed');
  }

  return data;
}
