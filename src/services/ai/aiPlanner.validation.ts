import { POI_CATEGORY_VALUES } from '../../constants/governance';
import {
  buildPromptPoiByIdMap,
  hasTrustedGeoCoords,
  isUsablePlannerPoiRef,
  usablePlannerActivityName,
} from './aiPlanner.poi';
import { formatMinutesAsHhMm, parseHhMm, parseVisitDurationMinutes } from './aiPlanner.time';
import type { PlannerGeoAnchor, PlannerPoiRef, PlannerSessionConfig } from './aiPlanner.types';
import type { AiItineraryItem } from './types';

/**
 * Haversine km — same formula as `services/geo.calculateDistance`, without rounding.
 * Comparison uses the raw value; display may round to 1 decimal.
 * Inlined so validation unit tests do not load `geo.ts` (which imports supabaseClient).
 */
function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  // Clamp for floating-point drift outside [-1, 1] before asin/atan2 path.
  const safeA = Math.min(1, Math.max(0, a));
  const c = 2 * Math.atan2(Math.sqrt(safeA), Math.sqrt(1 - safeA));
  const km = R * c;
  return Number.isFinite(km) ? km : Number.NaN;
}

/**
 * Soft normalize for post-validation storage of string IDs.
 * Empty / whitespace-only → undefined (custom). Does not invent IDs.
 * Non-strings must not be passed here for apply decisions — use `classifyMatchedPoiId`.
 */
export function canonicalizeMatchedPoiId(raw: string | undefined): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Apply-boundary classification for `matchedPoiId`.
 * - absent / empty / whitespace-only string → custom stop
 * - non-empty string → matched id (trimmed)
 * - any other runtime type (number, boolean, null, object, …) → invalid (not custom)
 */
export type MatchedPoiIdClassification =
  | { status: 'custom' }
  | { status: 'matched'; id: string }
  | { status: 'invalid_type' };

export function classifyMatchedPoiId(raw: unknown): MatchedPoiIdClassification {
  if (raw === undefined) return { status: 'custom' };
  if (typeof raw !== 'string') return { status: 'invalid_type' };
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { status: 'custom' };
  return { status: 'matched', id: trimmed };
}

/**
 * Strict ID check for planner validation: empty → custom; padded spaces → error (not custom).
 */
function matchedPoiIdForValidation(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') {
    throw new Error('matchedPoiId non valido.');
  }
  if (raw.length === 0) return undefined;
  if (raw !== raw.trim()) {
    throw new Error(`matchedPoiId non canonico (spazi iniziali/finali non ammessi): "${raw}".`);
  }
  return raw;
}

type TrustedCoords = { lat: number; lng: number };

type BaseCoordResolution =
  | { status: 'absent' }
  | { status: 'resolved'; coords: TrustedCoords }
  | { status: 'unresolvable'; reason: string };

/**
 * Trusted stop coordinates: only POI rows from the prompt shortlist.
 * AI-generated lat/lng on the itinerary item are never used.
 */
function resolveTrustedStopCoords(
  item: AiItineraryItem,
  promptPoiById: Map<string, PlannerPoiRef>,
): TrustedCoords | null {
  const matchedId = matchedPoiIdForValidation(item.matchedPoiId);
  if (!matchedId) return null;
  const poi = promptPoiById.get(matchedId);
  if (
    !poi ||
    !hasTrustedGeoCoords(poi.lat, poi.lng) ||
    poi.lat === undefined ||
    poi.lng === undefined
  ) {
    return null;
  }
  return { lat: poi.lat, lng: poi.lng };
}

function sameTrustedCoords(a: TrustedCoords, b: TrustedCoords): boolean {
  return a.lat === b.lat && a.lng === b.lng;
}

/**
 * Resolve base by exact label against POI geo-lookup and optional trusted geoAnchors.
 * Never invents coordinates. Explicit rules:
 * - multiple POI with the same name → ambiguous;
 * - multiple anchors with the same label → ambiguous;
 * - one trusted POI and one trusted anchor with different coords → ambiguous;
 * - one trusted POI and one trusted anchor with identical coords → resolved;
 * - POI omonimo without trusted coords + unique trusted anchor → use the anchor;
 * - unique trusted POI only / unique trusted anchor only → resolved.
 */
function resolveTrustedBaseCoordsByName(
  baseName: string | undefined,
  geoLookupPois: readonly PlannerPoiRef[],
  geoAnchors: readonly PlannerGeoAnchor[],
): BaseCoordResolution {
  const name = baseName?.trim();
  if (!name) return { status: 'absent' };
  const needle = name.toLowerCase();

  const nameMatches = geoLookupPois.filter((p) => p.name.trim().toLowerCase() === needle);
  if (nameMatches.length > 1) {
    return {
      status: 'unresolvable',
      reason: `nome base ambiguo (${nameMatches.length} POI omonimi)`,
    };
  }

  const trustedPois = nameMatches.filter(
    (p): p is PlannerPoiRef & { lat: number; lng: number } =>
      hasTrustedGeoCoords(p.lat, p.lng) && p.lat !== undefined && p.lng !== undefined,
  );

  const anchorMatches = geoAnchors.filter((a) => a.label.trim().toLowerCase() === needle);
  if (anchorMatches.length > 1) {
    return {
      status: 'unresolvable',
      reason: `etichetta base ambigua (${anchorMatches.length} geoAnchors omonimi)`,
    };
  }

  const trustedAnchors = anchorMatches.filter((a) => hasTrustedGeoCoords(a.lat, a.lng));

  if (trustedPois.length > 1) {
    return {
      status: 'unresolvable',
      reason: `coordinate POI base ambigue (${trustedPois.length} risultati)`,
    };
  }

  const poiCoords =
    trustedPois.length === 1 ? { lat: trustedPois[0].lat, lng: trustedPois[0].lng } : undefined;
  const anchorCoords =
    trustedAnchors.length === 1
      ? { lat: trustedAnchors[0].lat, lng: trustedAnchors[0].lng }
      : undefined;

  if (poiCoords && anchorCoords) {
    if (!sameTrustedCoords(poiCoords, anchorCoords)) {
      return {
        status: 'unresolvable',
        reason: 'POI e geoAnchor omonimi con coordinate diverse (ambiguità di fonte)',
      };
    }
    return { status: 'resolved', coords: poiCoords };
  }
  if (poiCoords) return { status: 'resolved', coords: poiCoords };
  if (anchorCoords) {
    // Explicit: POI namesake without trusted coords does not block a unique trusted anchor.
    return { status: 'resolved', coords: anchorCoords };
  }

  if (nameMatches.length === 1) {
    return {
      status: 'unresolvable',
      reason: 'POI base senza coordinate geografiche attendibili e nessun geoAnchor utilizzabile',
    };
  }

  return {
    status: 'unresolvable',
    reason: 'nessun POI o geoAnchor con quel nome e coordinate attendibili',
  };
}

function assertMaxDistanceKm(
  from: TrustedCoords,
  to: TrustedCoords,
  maxKm: number,
  context: string,
): void {
  const km = distanceKm(from.lat, from.lng, to.lat, to.lng);
  if (!Number.isFinite(km)) {
    throw new Error(`${context}: distanza non calcolabile tra coordinate attendibili.`);
  }
  if (km > maxKm) {
    throw new Error(`${context}: distanza ${km.toFixed(1)} km oltre il massimo di ${maxKm} km.`);
  }
}

/** Shared guards for generateItineraryPlan and validatePlannerItinerary. */
export function assertPlannerGenerationConfig(
  daysCount: number,
  config: PlannerSessionConfig,
): { startTime: string; endTime: string } {
  if (config == null || typeof config !== 'object' || Array.isArray(config)) {
    throw new RangeError('config di generazione non valida: atteso un oggetto.');
  }
  if (!Number.isInteger(daysCount) || daysCount < 1 || daysCount > 30) {
    throw new RangeError('daysCount deve essere un intero tra 1 e 30.');
  }
  if (!Number.isFinite(config.globalMaxDistance) || config.globalMaxDistance <= 0) {
    throw new RangeError('globalMaxDistance deve essere un numero positivo.');
  }
  if (
    !Number.isSafeInteger(config.bufferMinutes) ||
    config.bufferMinutes < 0 ||
    !Number.isInteger(config.bufferMinutes)
  ) {
    throw new RangeError('bufferMinutes deve essere un intero sicuro ≥ 0.');
  }

  if (!Array.isArray(config.dailyLogistics)) {
    throw new RangeError('dailyLogistics deve essere un array.');
  }

  if (!Array.isArray(config.styles)) {
    throw new RangeError('styles deve essere un array di stringhe.');
  }
  for (const style of config.styles) {
    if (typeof style !== 'string') {
      throw new RangeError('styles deve contenere solo stringhe.');
    }
    if (style.trim().length === 0) {
      throw new RangeError('styles non può contenere stringhe vuote o solo spazi.');
    }
  }

  // start/end location: absent (undefined) or string (incl. '' / whitespace = base non indicata).
  // null / non-string = malformed (rejected). Empty strings are intentional (see configNoBase).
  if (config.startLocation !== undefined && typeof config.startLocation !== 'string') {
    throw new RangeError(
      'startLocation deve essere una stringa quando presente (assente, "" o soli spazi ammessi; null/tipi errati no).',
    );
  }
  if (config.endLocation !== undefined && typeof config.endLocation !== 'string') {
    throw new RangeError(
      'endLocation deve essere una stringa quando presente (assente, "" o soli spazi ammessi; null/tipi errati no).',
    );
  }

  if (config.geoAnchors !== undefined) {
    if (!Array.isArray(config.geoAnchors)) {
      throw new RangeError('geoAnchors deve essere un array quando presente.');
    }
    for (const anchor of config.geoAnchors) {
      if (anchor == null || typeof anchor !== 'object' || Array.isArray(anchor)) {
        throw new RangeError('geoAnchors contiene un elemento non oggetto.');
      }
      if (typeof anchor.label !== 'string' || anchor.label.trim().length === 0) {
        throw new RangeError('geoAnchors.label deve essere una stringa utilizzabile.');
      }
      if (!hasTrustedGeoCoords(anchor.lat, anchor.lng)) {
        throw new RangeError(
          `geoAnchors coordinate non attendibili per label "${anchor.label.trim()}".`,
        );
      }
    }
  }

  const startTimeRaw = config.startTime;
  const endTimeRaw = config.endTime;
  if (typeof startTimeRaw !== 'string' || startTimeRaw.trim().length === 0) {
    throw new RangeError(
      'config.startTime obbligatorio nel formato HH:MM (nessun fallback inventato).',
    );
  }
  if (typeof endTimeRaw !== 'string' || endTimeRaw.trim().length === 0) {
    throw new RangeError(
      'config.endTime obbligatorio nel formato HH:MM (nessun fallback inventato).',
    );
  }
  const startTime = startTimeRaw.trim();
  const endTime = endTimeRaw.trim();
  const startMin = parseHhMm(startTime);
  const endMin = parseHhMm(endTime);
  if (startMin == null || endMin == null) {
    throw new RangeError(
      'config.startTime/endTime obbligatori nel formato HH:MM a due cifre (es. 09:30).',
    );
  }
  if (endMin <= startMin) {
    throw new RangeError('config.endTime deve essere successivo a config.startTime.');
  }

  const seenDayIndexes = new Set<number>();
  for (const log of config.dailyLogistics) {
    if (log == null || typeof log !== 'object' || Array.isArray(log)) {
      throw new RangeError('dailyLogistics contiene un elemento non oggetto.');
    }
    // Same contract as session start/end: string (possibly empty) or absent; not null/other types.
    if (log.start !== undefined && typeof log.start !== 'string') {
      throw new RangeError(
        'dailyLogistics.start deve essere una stringa quando presente (""/soli spazi ammessi; null/tipi errati no).',
      );
    }
    if (log.end !== undefined && typeof log.end !== 'string') {
      throw new RangeError(
        'dailyLogistics.end deve essere una stringa quando presente (""/soli spazi ammessi; null/tipi errati no).',
      );
    }
    if (log.startTime !== undefined && typeof log.startTime !== 'string') {
      throw new RangeError('dailyLogistics.startTime deve essere una stringa quando presente.');
    }
    if (log.endTime !== undefined && typeof log.endTime !== 'string') {
      throw new RangeError('dailyLogistics.endTime deve essere una stringa quando presente.');
    }
    const di = log.dayIndex;
    if (!Number.isInteger(di)) {
      throw new RangeError(
        `dailyLogistics.dayIndex deve essere un intero (ricevuto: ${String(di)}).`,
      );
    }
    if (di < 0 || di >= daysCount) {
      throw new RangeError(
        `dailyLogistics.dayIndex fuori intervallo (ricevuto: ${di}, valido: 0..${daysCount - 1}).`,
      );
    }
    if (seenDayIndexes.has(di)) {
      throw new RangeError(
        `dailyLogistics contiene dayIndex duplicato (${di}): configurazione rifiutata.`,
      );
    }
    seenDayIndexes.add(di);

    const dayStartSpec = typeof log.startTime === 'string' ? log.startTime.trim() : '';
    const dayEndSpec = typeof log.endTime === 'string' ? log.endTime.trim() : '';
    if (dayStartSpec.length > 0 && parseHhMm(dayStartSpec) == null) {
      throw new RangeError(
        `dailyLogistics.startTime deve essere HH:MM (dayIndex=${di}, ricevuto: "${log.startTime}").`,
      );
    }
    if (dayEndSpec.length > 0 && parseHhMm(dayEndSpec) == null) {
      throw new RangeError(
        `dailyLogistics.endTime deve essere HH:MM (dayIndex=${di}, ricevuto: "${log.endTime}").`,
      );
    }
    const winStart = dayStartSpec.length > 0 ? parseHhMm(dayStartSpec) : startMin;
    const winEnd = dayEndSpec.length > 0 ? parseHhMm(dayEndSpec) : endMin;
    if (winStart == null || winEnd == null || winEnd <= winStart) {
      throw new RangeError(
        `dailyLogistics finestra oraria incoerente (dayIndex=${di}): fine deve essere successiva all'inizio.`,
      );
    }
  }

  return { startTime, endTime };
}

function assertConsecutiveDistance(
  prevItem: AiItineraryItem,
  currItem: AiItineraryItem,
  promptPoiById: Map<string, PlannerPoiRef>,
  maxKm: number,
  context: string,
): void {
  const prevCoords = resolveTrustedStopCoords(prevItem, promptPoiById);
  const currCoords = resolveTrustedStopCoords(currItem, promptPoiById);
  const prevCustom = matchedPoiIdForValidation(prevItem.matchedPoiId) === undefined;
  const currCustom = matchedPoiIdForValidation(currItem.matchedPoiId) === undefined;

  if (!prevCoords || !currCoords) {
    const reason =
      prevCustom || currCustom
        ? 'attività personalizzata senza POI con coordinate attendibili nel prompt'
        : 'coordinate attendibili del POI assenti nel prompt';
    throw new Error(
      `${context} ("${prevItem.activityName}" → "${currItem.activityName}"): distanza obbligatoria non verificabile (${reason}). Le coordinate generate dall'AI non sono una fonte geografica valida.`,
    );
  }
  assertMaxDistanceKm(prevCoords, currCoords, maxKm, context);
}

/**
 * Base → first/last stop distance.
 * - Geolocalizable trusted base: distance is mandatory (same maxKm as POI legs).
 * - Base indicated but not uniquely geolocalizable: skip this leg only (do not invent
 *   coords / do not block the itinerary for base alone). Consecutive POI distances remain required.
 */
function assertBaseLegDistance(
  baseName: string | undefined,
  stopItem: AiItineraryItem,
  promptPoiById: Map<string, PlannerPoiRef>,
  geoLookupPois: readonly PlannerPoiRef[],
  geoAnchors: readonly PlannerGeoAnchor[],
  maxKm: number,
  context: string,
): void {
  const indicated = Boolean(baseName?.trim());
  if (!indicated) return;

  const resolved = resolveTrustedBaseCoordsByName(baseName, geoLookupPois, geoAnchors);
  if (resolved.status !== 'resolved') {
    return;
  }

  const stopCoords = resolveTrustedStopCoords(stopItem, promptPoiById);
  if (!stopCoords) {
    throw new Error(
      `${context} ("${baseName?.trim()}" ↔ "${stopItem.activityName}"): coordinate attendibili della tappa assenti nel prompt.`,
    );
  }
  assertMaxDistanceKm(resolved.coords, stopCoords, maxKm, context);
}

function resolveDayTimeWindow(
  dayIndex: number,
  config: PlannerSessionConfig,
): { startMin: number; endMin: number; startLabel: string; endLabel: string } {
  const dayLog = config.dailyLogistics.find((l) => l.dayIndex === dayIndex);
  const startRaw = dayLog?.startTime?.trim() ? dayLog.startTime : config.startTime;
  const endRaw = dayLog?.endTime?.trim() ? dayLog.endTime : config.endTime;
  const startLabel = (startRaw ?? '').trim();
  const endLabel = (endRaw ?? '').trim();
  const startMin = parseHhMm(startLabel);
  const endMin = parseHhMm(endLabel);
  if (startMin == null || endMin == null) {
    throw new Error(
      `Finestra oraria del giorno ${dayIndex} non verificabile (start=${startLabel || '—'}, end=${endLabel || '—'}). Nessun orario di fallback inventato.`,
    );
  }
  if (endMin <= startMin) {
    throw new Error(
      `Finestra oraria del giorno ${dayIndex} incoerente (${startLabel}-${endLabel}).`,
    );
  }
  return { startMin, endMin, startLabel, endLabel };
}

function dayBaseNames(
  dayIndex: number,
  config: PlannerSessionConfig,
): { start: string | undefined; end: string | undefined } {
  const dayLog = config.dailyLogistics.find((l) => l.dayIndex === dayIndex);
  const startTrimmed = dayLog?.start?.trim() || config.startLocation?.trim() || '';
  const endTrimmed = dayLog?.end?.trim() || config.endLocation?.trim() || '';
  return {
    start: startTrimmed.length > 0 ? startTrimmed : undefined,
    end: endTrimmed.length > 0 ? endTrimmed : undefined,
  };
}

type TimedStop = {
  item: AiItineraryItem;
  startMin: number;
  durationMin: number;
  endMin: number;
};

/**
 * Builds timed stops in the AI's original order (no re-sort).
 * Chronological violations are rejected by the caller so the returned plan stays aligned.
 */
function buildTimedStopsForDay(
  dayIndex: number,
  items: AiItineraryItem[],
  config: PlannerSessionConfig,
): { window: ReturnType<typeof resolveDayTimeWindow>; timed: TimedStop[] } {
  const window = resolveDayTimeWindow(dayIndex, config);
  const timed = items.map((item) => {
    const startMin = parseHhMm(item.time);
    if (startMin == null) {
      throw new Error(
        `Orario tappa non valido o non verificabile (giorno ${dayIndex}, time="${String(item.time)}").`,
      );
    }
    const durationMin = parseVisitDurationMinutes(item.visitDuration);
    if (durationMin == null) {
      throw new Error(
        `Durata visita non interpretabile (giorno ${dayIndex}, "${item.activityName}", visitDuration="${String(item.visitDuration ?? '')}").`,
      );
    }
    const endMin = startMin + durationMin;
    if (!Number.isSafeInteger(endMin)) {
      throw new Error(
        `Fine visita non calcolabile in modo sicuro (giorno ${dayIndex}, "${item.activityName}": time="${String(item.time)}" + visitDuration="${String(item.visitDuration ?? '')}").`,
      );
    }
    return { item, startMin, durationMin, endMin };
  });
  return { window, timed };
}

/**
 * Deterministic validation of a generated plan.
 * @param promptPois POIs actually sent to the model — sole source for matchedPoiId + stop coords.
 * @param geoLookupPois optional wider candidate set for base/hotel name→coords (defaults to promptPois).
 */
export function validatePlannerItinerary(
  plan: AiItineraryItem[],
  daysCount: number,
  promptPois: readonly PlannerPoiRef[],
  config: PlannerSessionConfig,
  geoLookupPois?: readonly PlannerPoiRef[],
): void {
  assertPlannerGenerationConfig(daysCount, config);

  if (!Array.isArray(plan)) {
    throw new Error('Piano AI malformato: atteso un array di tappe.');
  }
  if (plan.length === 0) {
    throw new Error('Piano AI vuoto: nessuna tappa da validare.');
  }
  if (!Array.isArray(promptPois)) {
    throw new Error('promptPois malformato: atteso un array.');
  }
  if (geoLookupPois !== undefined && !Array.isArray(geoLookupPois)) {
    throw new Error('geoLookupPois malformato: atteso un array quando fornito.');
  }

  const promptPoiById = buildPromptPoiByIdMap(promptPois);
  const geoLookup = (geoLookupPois ?? promptPois).filter(isUsablePlannerPoiRef);
  const geoAnchors = config.geoAnchors ?? [];
  const bufferMinutes = config.bufferMinutes;
  const maxKm = config.globalMaxDistance;

  for (const item of plan) {
    if (item == null || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error('Piano AI malformato: ogni tappa deve essere un oggetto.');
    }

    if (!Number.isInteger(item.dayIndex) || item.dayIndex < 0 || item.dayIndex >= daysCount) {
      throw new Error(
        `Giorno non valido nel risultato AI (dayIndex=${String(item.dayIndex)}, attesi 0..${daysCount - 1}).`,
      );
    }

    if (usablePlannerActivityName(item.activityName) == null) {
      throw new Error(
        `activityName non utilizzabile (vuoto, soli spazi o solo prefisso partenza/rientro): "${String(item.activityName ?? '')}".`,
      );
    }

    if (
      typeof item.category !== 'string' ||
      !(POI_CATEGORY_VALUES as readonly string[]).includes(item.category)
    ) {
      throw new Error(`category non ammessa nel risultato AI: "${String(item.category ?? '')}".`);
    }

    if (item.description !== undefined && typeof item.description !== 'string') {
      throw new Error(
        `description non valida nel risultato AI: deve essere una stringa quando presente.`,
      );
    }
    if (item.address !== undefined && typeof item.address !== 'string') {
      throw new Error(
        `address non valido nel risultato AI: deve essere una stringa quando presente.`,
      );
    }

    // Optional AI lat/lng pair: both absent OK; incomplete / wrong types rejected.
    // Pair acceptance ≠ geographic trust — distance checks still use only POI/geoAnchor coords.
    const coordsPair = classifyOptionalLatLngPair(item.lat, item.lng);
    if (coordsPair.status === 'incomplete') {
      throw new Error(
        'Coordinate tappa incomplete nel risultato AI: lat e lng devono essere presenti insieme.',
      );
    }
    if (coordsPair.status === 'invalid_type') {
      throw new Error(
        'Coordinate tappa non valide nel risultato AI: lat/lng devono essere numeri finiti.',
      );
    }

    const matchedId = matchedPoiIdForValidation(item.matchedPoiId);
    if (matchedId && !promptPoiById.has(matchedId)) {
      // Geo-lookup-only POIs are intentionally excluded: matchedPoiId must be in the prompt shortlist.
      throw new Error(
        `Il risultato AI riferisce un POI non presente nel prompt (id=${matchedId}).`,
      );
    }
    // matchedPoiId assente o "" → attività personalizzata legittima (nessun riferimento POI).
  }

  const itemsByDay = new Map<number, AiItineraryItem[]>();
  for (const item of plan) {
    const list = itemsByDay.get(item.dayIndex) ?? [];
    list.push(item);
    itemsByDay.set(item.dayIndex, list);
  }

  // Only days that actually contain stops participate in geographic day-to-day links.
  // Empty / missing day indices do not invent stops; consecutive non-empty days are linked.
  const timedByDay = new Map<number, TimedStop[]>();
  const occupiedDays = [...itemsByDay.keys()].sort((a, b) => a - b);

  for (const dayIndex of occupiedDays) {
    const rawItems = itemsByDay.get(dayIndex) ?? [];
    const { window, timed } = buildTimedStopsForDay(dayIndex, rawItems, config);
    timedByDay.set(dayIndex, timed);

    for (let i = 0; i < timed.length; i++) {
      const curr = timed[i];
      if (curr.startMin < window.startMin || curr.startMin > window.endMin) {
        throw new Error(
          `Orario tappa fuori dalla finestra del giorno ${dayIndex} (${curr.item.time} non in ${window.startLabel}-${window.endLabel}).`,
        );
      }
      if (curr.endMin > window.endMin) {
        throw new Error(
          `La visita "${curr.item.activityName}" (inizio ${curr.item.time}, durata ${curr.item.visitDuration}) termina oltre la fine giornata ${window.endLabel}.`,
        );
      }

      if (i === 0) continue;

      const prev = timed[i - 1];
      // Reject AI order that is not chronological (no silent re-sort of the delivered plan).
      if (curr.startMin < prev.startMin) {
        throw new Error(
          `Ordine cronologico non valido nel giorno ${dayIndex}: "${curr.item.activityName}" (${curr.item.time}) precede "${prev.item.activityName}" (${prev.item.time}) nell'ordine restituito dall'AI.`,
        );
      }

      // Buffer is a minimum pause between visits — not travel time. Transfer is never invented.
      const earliestNext = prev.endMin + bufferMinutes;
      if (curr.startMin < earliestNext) {
        throw new Error(
          `Sovrapposizione o buffer insufficiente nel giorno ${dayIndex}: "${curr.item.activityName}" inizia alle ${curr.item.time}, ma "${prev.item.activityName}" richiede almeno ${formatMinutesAsHhMm(earliestNext)} (visita ${prev.item.visitDuration} + buffer ${bufferMinutes} min; il trasferimento non è stimato).`,
        );
      }

      assertConsecutiveDistance(
        prev.item,
        curr.item,
        promptPoiById,
        maxKm,
        `Distanza tra tappe consecutive nel giorno ${dayIndex}`,
      );
    }

    const bases = dayBaseNames(dayIndex, config);
    const first = timed[0];
    const last = timed[timed.length - 1];
    if (first) {
      assertBaseLegDistance(
        bases.start,
        first.item,
        promptPoiById,
        geoLookup,
        geoAnchors,
        maxKm,
        `Distanza partenza→prima tappa nel giorno ${dayIndex}`,
      );
    }
    if (last) {
      assertBaseLegDistance(
        bases.end,
        last.item,
        promptPoiById,
        geoLookup,
        geoAnchors,
        maxKm,
        `Distanza ultima tappa→rientro nel giorno ${dayIndex}`,
      );
    }
  }

  // Geographic continuity between last stop of one occupied day and first of the next occupied day.
  // No temporal transfer invented across midnight / empty days.
  for (let i = 1; i < occupiedDays.length; i++) {
    const prevDay = occupiedDays[i - 1];
    const nextDay = occupiedDays[i];
    const prevStops = timedByDay.get(prevDay) ?? [];
    const nextStops = timedByDay.get(nextDay) ?? [];
    const prevLast = prevStops[prevStops.length - 1];
    const nextFirst = nextStops[0];
    if (!prevLast || !nextFirst) {
      throw new Error(
        `Collegamento geografico tra giorno ${prevDay} e giorno ${nextDay} non verificabile: giornata senza tappe utilizzabili.`,
      );
    }
    assertConsecutiveDistance(
      prevLast.item,
      nextFirst.item,
      promptPoiById,
      maxKm,
      `Distanza tra fine giorno ${prevDay} e inizio giorno ${nextDay}`,
    );
  }
}

/**
 * Optional AI lat/lng pair contract (same as modify / apply):
 * both absent OK; both finite numbers OK; one-only or wrong types → invalid.
 * Does not imply geographic trust — callers still use `hasTrustedGeoCoords`.
 */
export type OptionalLatLngPairClassification =
  | { status: 'absent' }
  | { status: 'ok'; lat: number; lng: number }
  | { status: 'incomplete' }
  | { status: 'invalid_type' };

export function classifyOptionalLatLngPair(
  lat: unknown,
  lng: unknown,
): OptionalLatLngPairClassification {
  const hasLat = lat !== undefined;
  const hasLng = lng !== undefined;
  if (!hasLat && !hasLng) return { status: 'absent' };
  if (hasLat !== hasLng) return { status: 'incomplete' };
  if (typeof lat !== 'number' || typeof lng !== 'number') return { status: 'invalid_type' };
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { status: 'invalid_type' };
  return { status: 'ok', lat, lng };
}

// Re-export time helpers that were historically part of the aiPlanner public surface.
export {
  isPlannerHhMm,
  parseVisitDurationMinutes,
} from './aiPlanner.time';
