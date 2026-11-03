import { PLAN_TYPE_VALUES } from '../../constants/governance';
import { PLAN_TYPES } from '../../constants/planTypes';

/** Centro e raggio di Around Me. Il pin resta sulle coordinate del POI. */
export interface SponsorTerritory {
  center: { lat: number; lng: number };
  radiusKm: number;
}

const isSupportedPlanType = (value: string): boolean =>
  (PLAN_TYPE_VALUES as readonly string[]).includes(value);

/**
 * Visibile in vetrina.
 * Il Gold (plans.type REGIONAL_ACTIVITY) conta solo se ha region_id.
 * Gli altri tipi in PLAN_TYPE_VALUES contano solo se hanno city_id.
 * Un tipo nullo o fuori elenco non è visibile.
 */
export const isPublicSponsorRowVisible = (row: {
  city_id: string | null;
  region_id: string | null;
  plan_type: string | null;
}): boolean => {
  if (!row.plan_type || !isSupportedPlanType(row.plan_type)) return false;
  if (row.plan_type === PLAN_TYPES.REGIONAL_ACTIVITY) return row.region_id !== null;
  return row.city_id !== null;
};

export const dedupeById = <T extends { id: string }>(rows: readonly T[]): T[] => {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    unique.push(row);
  }
  return unique;
};

export const hasUsableSponsorCoords = (
  coords: { lat: number; lng: number } | null | undefined,
): coords is { lat: number; lng: number } => {
  if (!coords) return false;
  return (
    Number.isFinite(coords.lat) &&
    Number.isFinite(coords.lng) &&
    coords.lat >= -90 &&
    coords.lat <= 90 &&
    coords.lng >= -180 &&
    coords.lng <= 180 &&
    !(coords.lat === 0 && coords.lng === 0)
  );
};

const isValidTerritory = (territory: SponsorTerritory): boolean =>
  Number.isFinite(territory.center.lat) &&
  Number.isFinite(territory.center.lng) &&
  territory.center.lat >= -90 &&
  territory.center.lat <= 90 &&
  territory.center.lng >= -180 &&
  territory.center.lng <= 180 &&
  Number.isFinite(territory.radiusKm) &&
  territory.radiusKm >= 0;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

/** Distanza in km. Non tratta 0 come coordinata assente. */
export const distanceKm = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
  const earthKm = 6371;
  const latDelta = toRadians(lat2 - lat1);
  const lonDelta = toRadians(lon2 - lon1);
  const arc =
    Math.sin(latDelta / 2) * Math.sin(latDelta / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(lonDelta / 2) *
      Math.sin(lonDelta / 2);
  const clamped = Math.min(1, Math.max(0, arc));
  return earthKm * 2 * Math.atan2(Math.sqrt(clamped), Math.sqrt(1 - clamped));
};

/**
 * Coordinate del pin. Senza territorio restano quelle del POI, se usabili.
 * Nel raggio Around Me il pin esiste solo se il POI è dentro il raggio.
 * Fuori raggio, territorio non valido o coordinate non usabili: segnaposto senza pin.
 */
export const sponsorPinCoords = (
  coords: { lat: number; lng: number } | null | undefined,
  territory: SponsorTerritory | null,
): { lat: number; lng: number } => {
  const absent = { lat: 0, lng: 0 };
  if (!hasUsableSponsorCoords(coords)) return absent;
  if (!territory) return coords;
  if (!isValidTerritory(territory)) return absent;
  const distance = distanceKm(territory.center.lat, territory.center.lng, coords.lat, coords.lng);
  if (!Number.isFinite(distance) || distance > territory.radiusKm) return absent;
  return coords;
};
