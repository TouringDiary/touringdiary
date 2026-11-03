import type { CityRatingsBlock } from '../../types/ai/cityGeneration';
import type { CityDetails } from '../../types/models/City';

/**
 * Sezioni principali di Magic City, allineate ai prompt
 * general / stats / history / ratings / patron.
 * Non esiste un flag che distingua un testo inserito a mano da uno generato.
 */
export type MagicCityCoreSectionId = 'general' | 'stats' | 'history' | 'ratings' | 'patron';

export type MagicCitySectionDecision = 'preserve' | 'generate';

export type MagicCityCoreSectionPlan = Record<MagicCityCoreSectionId, MagicCitySectionDecision>;

export type MagicCityDetailsSnapshot = {
  status: string;
  description?: string | null;
  zone?: string | null;
  subtitle?: string | null;
  coords?: { lat: number; lng: number } | null;
  visitors?: number | null;
  seasonalVisitors?: { spring: number; summer: number; autumn: number; winter: number } | null;
  historySnippet?: string | null;
  historyFull?: string | null;
  patron?: string | null;
  patronDate?: string | null;
  patronHistory?: string | null;
  details?: { ratings?: object | null } | null;
};

type RatingKey = keyof CityRatingsBlock;

type UniqueRatingKeys<T extends readonly PropertyKey[]> = T extends readonly [
  infer Head extends PropertyKey,
  ...infer Tail extends readonly PropertyKey[],
]
  ? Head extends Tail[number]
    ? never
    : UniqueRatingKeys<Tail>
  : true;

type ExactRatingKeys<T extends readonly RatingKey[]> =
  Exclude<RatingKey, T[number]> extends never
    ? UniqueRatingKeys<T> extends never
      ? never
      : T
    : never;

function ratingKeys<const T extends readonly RatingKey[]>(keys: ExactRatingKeys<T>): T {
  return keys;
}

/** Ogni chiave di `CityRatingsBlock`, senza chiavi estranee e senza duplicati. */
const RATING_KEYS = ratingKeys([
  'cultura',
  'monumenti',
  'musei_arte',
  'tradizione',
  'architettura',
  'natura',
  'mare_spiagge',
  'paesaggi',
  'clima',
  'sostenibilita',
  'gusto',
  'cucina',
  'vita_notturna',
  'caffe_bar',
  'mercati',
  'viaggiatore',
  'mobilita',
  'accoglienza',
  'costo',
  'sicurezza',
]);

const PRESERVE_ALL: MagicCityCoreSectionPlan = {
  general: 'preserve',
  stats: 'preserve',
  history: 'preserve',
  ratings: 'preserve',
  patron: 'preserve',
};

export const MAGIC_CITY_GENERATE_ALL_SECTIONS: MagicCityCoreSectionPlan = {
  general: 'generate',
  stats: 'generate',
  history: 'generate',
  ratings: 'generate',
  patron: 'generate',
};

export const CITY_GENERATOR_BUSY_MESSAGE =
  'Operazione già in corso: la nuova richiesta non è stata avviata.';

export const MAGIC_CITY_FINALIZE_MISSING_CITY =
  'Finalizzazione interrotta: la città non è stata riletta e i log di generazione non sono stati salvati.';

export const MAGIC_CITY_SKIPPED_STEP =
  'Non eseguito: il processo si è interrotto prima di questo step.';

/**
 * Completezza tecnica non è approvazione editoriale.
 * Magic City lascia sempre la persona in bozza.
 */
export function magicCityFamousPersonStatus(): 'draft' {
  return 'draft';
}

function isPlainDetails(value: unknown): value is object {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function assertMagicCityFinalCity<T extends { details?: unknown }>(city: T | null): T {
  if (city == null || !isPlainDetails(city.details)) {
    throw new Error(MAGIC_CITY_FINALIZE_MISSING_CITY);
  }
  return city;
}

export type PersonEnrichmentTally = {
  saved: number;
  failed: number;
  skipped: number;
};

export function personEnrichmentNeedsPartialStep(
  tally: Partial<PersonEnrichmentTally> | null,
): boolean {
  if (
    typeof tally !== 'object' ||
    tally === null ||
    !isEnrichmentCount(tally.saved) ||
    !isEnrichmentCount(tally.failed) ||
    !isEnrichmentCount(tally.skipped)
  ) {
    return true;
  }
  return tally.failed > 0 || tally.skipped > 0;
}

function isEnrichmentCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function describePersonEnrichment(tally: Partial<PersonEnrichmentTally> | null): string {
  // Il chiamante non passa il numero di persone esaminate: non si inventa un totale.
  if (
    typeof tally !== 'object' ||
    tally === null ||
    !isEnrichmentCount(tally.saved) ||
    !isEnrichmentCount(tally.failed) ||
    !isEnrichmentCount(tally.skipped)
  ) {
    return 'Arricchimento persone non descrivibile: i contatori non sono interi non negativi.';
  }
  const outcome =
    tally.failed > 0 ? 'parziale' : tally.skipped > 0 ? 'parziale, senza fallimenti' : 'completato';
  return `Arricchimento persone ${outcome}: elaborati ${tally.saved}, falliti ${tally.failed}, saltati ${tally.skipped}.`;
}

function presentText(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function keepText(
  current: string | null | undefined,
  incoming: string | null | undefined,
  fallback = '',
): string {
  return presentText(current) ?? presentText(incoming) ?? fallback;
}

/**
 * Il mapper di lettura sostituisce lat/lng assenti con 0.
 * La coppia 0,0 è quindi il fallback di coordinate mancanti, non un giudizio di impossibilità geografica.
 * Un solo zero, sull'equatore o sul meridiano, resta una coordinata valida.
 */
/** Intervallo geografico. La coppia `0,0` resta valida: non è il fallback del mapper città. */
export function suggestedEventCoords(
  lat: unknown,
  lng: unknown,
): { lat: number; lng: number } | null {
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  const coords = { lat, lng };
  return isGeographicCoord(coords) ? coords : null;
}

export function isGeographicCoord(
  coords: { lat: number; lng: number } | null | undefined,
): coords is { lat: number; lng: number } {
  if (!coords) return false;
  const { lat, lng } = coords;
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function isPresentCityCoords(
  coords: { lat: number; lng: number } | null | undefined,
): coords is { lat: number; lng: number } {
  if (!coords) return false;
  const { lat, lng } = coords;
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (lat === 0 && lng === 0) return false;
  return true;
}

function isSeasonalVisitors(
  value: { spring: number; summer: number; autumn: number; winter: number } | null | undefined,
): value is { spring: number; summer: number; autumn: number; winter: number } {
  if (!value) return false;
  return [value.spring, value.summer, value.autumn, value.winter].every(
    (item) => typeof item === 'number' && Number.isFinite(item) && item >= 0,
  );
}

function isDomainRating(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;
}

function isRatingRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCompleteRatings(value: unknown): value is CityRatingsBlock {
  if (!isRatingRecord(value)) return false;
  // Dopo getCityDetails un ratings assente arriva già fuso con DEFAULT_RATINGS (tutti 50).
  // Un 50 editoriale è indistinguibile da quel default: non va trattato come mancante.
  return RATING_KEYS.every((key) => isDomainRating(value[key]));
}

function sectionDecision(complete: boolean): MagicCitySectionDecision {
  return complete ? 'preserve' : 'generate';
}

/**
 * Pubblicata: nessuna sezione principale viene rigenerata.
 * Gli altri stati città ammessi (`draft`, `needs_check`) si valutano sezione per sezione.
 * `suspended` e `canceled` non sono stati di `cities.status`.
 */
export function planMagicCityCoreSections(
  snapshot: MagicCityDetailsSnapshot,
): MagicCityCoreSectionPlan {
  if (snapshot.status === 'published') return { ...PRESERVE_ALL };
  if (snapshot.status !== 'draft' && snapshot.status !== 'needs_check') return { ...PRESERVE_ALL };

  const ratings = snapshot.details?.ratings;
  return {
    general: sectionDecision(
      presentText(snapshot.description) !== undefined &&
        presentText(snapshot.subtitle) !== undefined &&
        presentText(snapshot.zone) !== undefined &&
        isPresentCityCoords(snapshot.coords),
    ),
    stats: sectionDecision(
      typeof snapshot.visitors === 'number' &&
        Number.isFinite(snapshot.visitors) &&
        snapshot.visitors > 0 &&
        isSeasonalVisitors(snapshot.seasonalVisitors),
    ),
    history: sectionDecision(
      presentText(snapshot.historySnippet) !== undefined &&
        presentText(snapshot.historyFull) !== undefined,
    ),
    ratings: sectionDecision(isCompleteRatings(ratings)),
    patron: sectionDecision(
      presentText(snapshot.patron) !== undefined &&
        presentText(snapshot.patronDate) !== undefined &&
        presentText(snapshot.patronHistory) !== undefined,
    ),
  };
}

export type MagicCityCoreAiInput = {
  description?: string | null;
  subtitle?: string | null;
  zone?: string | null;
  adminRegion?: string | null;
  nation?: string | null;
  continent?: string | null;
  officialWebsite?: string | null;
  lat?: number | null;
  lng?: number | null;
  visitorsEstimate?: number | null;
  seasonalVisitors?: { spring: number; summer: number; autumn: number; winter: number } | null;
  historySnippet?: string | null;
  historyFull?: string | null;
  ratings?: Partial<CityRatingsBlock> | null;
  patronName?: string | null;
  patronDate?: string | null;
  patronHistory?: string | null;
};

export type MagicCityMergedCore = {
  description: string;
  subtitle: string;
  zone: string;
  adminRegion: string;
  nation: string;
  continent: string;
  officialWebsite: string;
  coords?: { lat: number; lng: number };
  visitors: number;
  seasonalVisitors?: { spring: number; summer: number; autumn: number; winter: number };
  historySnippet: string;
  historyFull: string;
  ratings: Partial<CityRatingsBlock>;
  patronName: string;
  patronDate: string;
  patronHistory: string;
};

/**
 * Un valore già presente resta. L'AI riempie solo i vuoti.
 * `visitors` 0 non è una stima: il lettore e il lifecycle lo trattano come assenza.
 * Una valutazione 0 è invece un punteggio ammesso e si conserva.
 */
export function mergeMagicCityCoreFields(
  existing: MagicCityCoreAiInput | null,
  incoming: MagicCityCoreAiInput,
): MagicCityMergedCore {
  const current = existing ?? {};
  const coords = preferCoords(current.lat, current.lng) ?? preferCoords(incoming.lat, incoming.lng);

  return {
    description: keepText(current.description, incoming.description),
    subtitle: keepText(current.subtitle, incoming.subtitle),
    zone: keepText(current.zone, incoming.zone),
    adminRegion: keepText(current.adminRegion, incoming.adminRegion),
    nation: keepText(current.nation, incoming.nation),
    continent: keepText(current.continent, incoming.continent),
    officialWebsite: keepText(current.officialWebsite, incoming.officialWebsite),
    ...(coords ? { coords } : {}),
    visitors: keepVisitors(current.visitorsEstimate, incoming.visitorsEstimate),
    seasonalVisitors: isSeasonalVisitors(current.seasonalVisitors)
      ? current.seasonalVisitors
      : isSeasonalVisitors(incoming.seasonalVisitors)
        ? incoming.seasonalVisitors
        : undefined,
    historySnippet: keepText(current.historySnippet, incoming.historySnippet),
    historyFull: keepText(current.historyFull, incoming.historyFull),
    ratings: mergeRatings(current.ratings, incoming.ratings),
    patronName: keepText(current.patronName, incoming.patronName),
    patronDate: keepText(current.patronDate, incoming.patronDate),
    patronHistory: keepText(current.patronHistory, incoming.patronHistory),
  };
}

function preferCoords(
  lat: number | null | undefined,
  lng: number | null | undefined,
): { lat: number; lng: number } | undefined {
  if (typeof lat !== 'number' || typeof lng !== 'number') return undefined;
  const coords = { lat, lng };
  return isPresentCityCoords(coords) ? coords : undefined;
}

function positiveVisitors(value: number | null | undefined): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  return undefined;
}

function keepVisitors(
  current: number | null | undefined,
  incoming: number | null | undefined,
): number {
  return positiveVisitors(current) ?? positiveVisitors(incoming) ?? 0;
}

function mergeRatings(
  current: Partial<CityRatingsBlock> | null | undefined,
  incoming: Partial<CityRatingsBlock> | null | undefined,
): Partial<CityRatingsBlock> {
  const result: Partial<CityRatingsBlock> = {};
  for (const key of RATING_KEYS) {
    const existingValue = current?.[key];
    const incomingValue = incoming?.[key];
    if (typeof existingValue === 'number' && isDomainRating(existingValue)) {
      result[key] = existingValue;
    } else if (typeof incomingValue === 'number' && isDomainRating(incomingValue)) {
      result[key] = incomingValue;
    }
  }
  return result;
}

export function retainMagicCityCollections(
  existing: Partial<CityDetails['details']> | null | undefined,
): Pick<
  CityDetails['details'],
  | 'famousPeople'
  | 'services'
  | 'events'
  | 'guides'
  | 'gallery'
  | 'allPois'
  | 'topAttractions'
  | 'foodSpots'
  | 'hotels'
  | 'newDiscoveries'
  | 'leisureSpots'
  | 'historySections'
  | 'historyGallery'
> & { tourOperators: NonNullable<CityDetails['details']['tourOperators']> } {
  return {
    famousPeople: existing?.famousPeople ?? [],
    services: existing?.services ?? [],
    events: existing?.events ?? [],
    guides: existing?.guides ?? [],
    gallery: existing?.gallery ?? [],
    allPois: existing?.allPois ?? [],
    topAttractions: existing?.topAttractions ?? [],
    foodSpots: existing?.foodSpots ?? [],
    hotels: existing?.hotels ?? [],
    newDiscoveries: existing?.newDiscoveries ?? [],
    leisureSpots: existing?.leisureSpots ?? [],
    historySections: existing?.historySections ?? [],
    historyGallery: existing?.historyGallery ?? [],
    tourOperators: existing?.tourOperators ?? [],
  };
}
