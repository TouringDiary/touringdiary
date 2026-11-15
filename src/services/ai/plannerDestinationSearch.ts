import type { CitySummary } from '../../types/index';

type UsableDestinationCity = CitySummary & { id: string; name: string };

/**
 * Usable manifest city for destination autocomplete / id resolution.
 * Aligns with planner POI helpers: non-empty id/name, id without leading/trailing spaces
 * (no silent id normalization — padded ids are rejected).
 */
export function isUsableManifestDestinationCity(city: unknown): city is UsableDestinationCity {
  if (city == null || typeof city !== 'object' || Array.isArray(city)) return false;
  const rec = city as CitySummary;
  if (typeof rec.id !== 'string' || rec.id.length === 0 || rec.id !== rec.id.trim()) return false;
  if (typeof rec.name !== 'string' || rec.name.trim().length === 0) return false;
  return true;
}

function normalizedCityName(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Index usable cities by id. Same id + same name → one entry.
 * Same id + conflicting names → id excluded (fail-closed, no arbitrary pick).
 */
function indexUsableCitiesById(
  manifest: readonly CitySummary[],
): Map<string, UsableDestinationCity> {
  const byId = new Map<string, UsableDestinationCity>();
  const conflictedIds = new Set<string>();

  for (const city of manifest) {
    if (!isUsableManifestDestinationCity(city)) continue;
    if (conflictedIds.has(city.id)) continue;

    const existing = byId.get(city.id);
    if (!existing) {
      byId.set(city.id, city);
      continue;
    }

    if (normalizedCityName(existing.name) !== normalizedCityName(city.name)) {
      byId.delete(city.id);
      conflictedIds.add(city.id);
    }
  }

  return byId;
}

/**
 * Same filtering idea as hero «Trova la tua meta» (`useHeroLogic` searchResults):
 * case-insensitive substring on manifest city names, sorted by name.
 * Sync — no stale async race for the suggestion list itself.
 * Dedupes by city id; id/name conflicts are omitted fail-closed.
 */
export function filterManifestCitiesForDestination(
  manifest: readonly CitySummary[],
  query: string,
  limit = 12,
): CitySummary[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : 0;
  const byId = indexUsableCitiesById(manifest);

  return [...byId.values()]
    .filter((city) => normalizedCityName(city.name).includes(needle))
    .sort((a, b) => a.name.localeCompare(b.name, 'it'))
    .slice(0, safeLimit);
}

/**
 * Unique usable id for an exact name match (prefill); null if missing or ambiguous.
 * Dedupes by city id: duplicate rows with the same id+name are one city.
 * Same id with conflicting names is excluded; distinct ids sharing a name → ambiguous.
 */
export function resolveUniqueManifestCityIdByName(
  manifest: readonly CitySummary[],
  name: string,
): string | null {
  const needle = name.trim().toLowerCase();
  if (!needle) return null;

  const matches = [...indexUsableCitiesById(manifest).values()].filter(
    (city) => normalizedCityName(city.name) === needle,
  );
  if (matches.length !== 1) return null;
  return matches[0].id;
}

/**
 * Pure typing update for PlannerDestinationField ↔ session destination.
 * Keeps the typed name; clears cityId unless the text still matches a committed selection.
 */
export function buildDestinationTypingUpdate(
  typed: string,
  committedLabel: string,
  currentCityId: string,
): { name: string; cityId: string } {
  const hasCommittedId =
    typeof currentCityId === 'string' &&
    currentCityId.length > 0 &&
    currentCityId === currentCityId.trim();
  if (hasCommittedId && typed === committedLabel) {
    return { name: typed, cityId: currentCityId };
  }
  return { name: typed, cityId: '' };
}
