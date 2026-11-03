import {
  type MagicCityCoreSectionPlan,
  type MagicCityDetailsSnapshot,
  planMagicCityCoreSections,
} from './magicCityCoreSections';

export type { MagicCityDetailsSnapshot };

export type MagicCityUpdatePrefetch =
  | {
      action: 'continue';
      poiNames: string[];
      sections: MagicCityCoreSectionPlan;
      createPois: boolean;
      logs: string[];
    }
  | {
      action: 'abort';
      logs: string[];
    };

type PoiRead = { ok: true; names: string[] } | { ok: false; message: string };
type CityRead =
  | { ok: true; city: MagicCityDetailsSnapshot | null }
  | { ok: false; message: string };

const MISSING_CITY_BEFORE_SAVE =
  'Dettagli città assenti prima del salvataggio: nessun payload viene scritto.';

function hasUsableDetails(value: unknown): value is object {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function requireExistingCityForMagicUpdate<T extends { details?: unknown }>(existing: T | null): T {
  if (existing == null || !hasUsableDetails(existing.details)) {
    throw new Error(MISSING_CITY_BEFORE_SAVE);
  }
  return existing;
}

/**
 * Seconda lettura dello STEP 1, solo in aggiornamento.
 * `null` o un errore interrompono prima della costruzione del payload.
 * `updatedAt` del mapper non è un token di concorrenza: può essere vuoto e non esiste un confronto atomico.
 * Una modifica concorrente tra prefetch e questa lettura non è quindi rilevabile senza un nuovo contratto di persistenza.
 */
export async function loadExistingCityForMagicUpdate<T extends { details?: unknown }>(
  read: () => Promise<T | null>,
): Promise<T> {
  let existing: T | null;
  try {
    existing = await read();
  } catch (error) {
    throw new Error(
      `Dettagli città non riletti prima del salvataggio (${errorText(error)}): nessun payload viene scritto.`,
      { cause: error },
    );
  }
  return requireExistingCityForMagicUpdate(existing);
}

function readPoiName(row: unknown): string {
  if (typeof row !== 'object' || row == null) {
    throw new Error('elenco POI non valido');
  }
  const name = Object.getOwnPropertyDescriptor(row, 'name')?.value;
  if (typeof name !== 'string' || name.trim().length === 0) {
    throw new Error('elenco POI non valido');
  }
  return name.trim();
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Legge POI e dettagli in parallelo.
 * Un errore sui POI non decide la rigenerazione delle sezioni.
 * Un errore sui dettagli interrompe l'arricchimento, invece di trattare la città come vuota.
 * Senza l'elenco POI non si creano POI nuovi.
 */
export async function prefetchMagicCityUpdate(
  cityId: string,
  deps: {
    getPoisByCityId: (cityId: string) => Promise<unknown>;
    getCityDetails: (cityId: string) => Promise<MagicCityDetailsSnapshot | null>;
  },
): Promise<MagicCityUpdatePrefetch> {
  const [pois, city]: [PoiRead, CityRead] = await Promise.all([
    deps
      .getPoisByCityId(cityId)
      .then((rows) => {
        if (!Array.isArray(rows)) {
          throw new Error('elenco POI non valido');
        }
        // Un solo record non valido rifiuta l'elenco intero: non si accetta una lista parziale.
        return { ok: true as const, names: rows.map(readPoiName) };
      })
      .catch((error: unknown) => ({ ok: false as const, message: errorText(error) })),
    deps
      .getCityDetails(cityId)
      .then((value) => ({ ok: true as const, city: value }))
      .catch((error: unknown) => ({ ok: false as const, message: errorText(error) })),
  ]);

  const logs: string[] = [];
  if (!pois.ok) {
    logs.push(
      `Elenco POI non letto (${pois.message}): i nuovi POI non vengono creati, per non duplicare quelli già presenti.`,
    );
  }
  if (!city.ok) {
    logs.push(
      `Dettagli città non letti (${city.message}): arricchimento interrotto, le sezioni principali non vengono rigenerate.`,
    );
    return { action: 'abort', logs };
  }
  if (!city.city || !hasUsableDetails(city.city.details)) {
    logs.push(
      'Dettagli città assenti: arricchimento interrotto, le sezioni principali non vengono rigenerate.',
    );
    return { action: 'abort', logs };
  }

  return {
    action: 'continue',
    poiNames: pois.ok ? pois.names : [],
    sections: planMagicCityCoreSections(city.city),
    createPois: pois.ok,
    logs,
  };
}

/**
 * Unico varco verso `saveCityDetails` nello STEP 1.
 * In aggiornamento la lettura deve riuscire prima di costruire il payload.
 * In creazione non legge una città esistente.
 */
export async function commitMagicCityPayload<T extends { details?: unknown }>(input: {
  isUpdateMode: boolean;
  readExisting: () => Promise<T | null>;
  build: (existing: T | null) => Promise<T> | T;
  saveCityDetails: (payload: T) => Promise<void>;
}): Promise<void> {
  const existing = input.isUpdateMode
    ? await loadExistingCityForMagicUpdate(input.readExisting)
    : null;
  const payload = await input.build(existing);
  await input.saveCityDetails(payload);
}

/** L'unico percorso che chiama suggest/save dei POI. `createPois: false` non lo esegue. */
export type MagicCityPoiCategoryResult<T> =
  | { status: 'skipped' }
  | { status: 'completed'; value: T };

export async function runMagicCityPoiCategory<T>(input: {
  createPois: boolean;
  suggestAndSave: () => Promise<T>;
}): Promise<MagicCityPoiCategoryResult<T>> {
  if (!input.createPois) return { status: 'skipped' };
  return { status: 'completed', value: await input.suggestAndSave() };
}

/**
 * Adatta il record letto senza lanciare se `details` manca.
 * `details: { ratings: null }` resta uno snapshot valido.
 */
export function toMagicCityDetailsSnapshot(
  city: {
    status: string;
    description?: string | null;
    zone?: string | null;
    coords?: { lat: number; lng: number } | null;
    visitors?: number | null;
    details?: unknown;
  } | null,
): MagicCityDetailsSnapshot | null {
  if (city == null) return null;
  if (city.details == null || !hasUsableDetails(city.details)) {
    return {
      status: city.status,
      description: city.description ?? null,
      details: null,
    };
  }
  const details: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(city.details)) details[key] = value;
  const text = (key: string) => (typeof details[key] === 'string' ? details[key] : null);
  const patronDetails = hasUsableDetails(details.patronDetails)
    ? Object.fromEntries(Object.entries(details.patronDetails))
    : null;
  const seasonal = details.seasonalVisitors;
  const seasonalVisitors = hasUsableDetails(seasonal)
    ? seasonalRecord(Object.fromEntries(Object.entries(seasonal)))
    : null;
  const ratings = hasUsableDetails(details.ratings) ? details.ratings : null;
  return {
    status: city.status,
    description: city.description ?? null,
    zone: city.zone ?? null,
    subtitle: text('subtitle'),
    coords: city.coords ?? null,
    visitors: city.visitors ?? null,
    seasonalVisitors,
    historySnippet: text('historySnippet'),
    historyFull: text('historyFull'),
    patron: text('patron'),
    patronDate: typeof patronDetails?.date === 'string' ? patronDetails.date : null,
    patronHistory: typeof patronDetails?.history === 'string' ? patronDetails.history : null,
    details: { ratings },
  };
}

function seasonalRecord(
  value: Record<string, unknown>,
): { spring: number; summer: number; autumn: number; winter: number } | null {
  const spring = value.spring;
  const summer = value.summer;
  const autumn = value.autumn;
  const winter = value.winter;
  if (
    typeof spring !== 'number' ||
    typeof summer !== 'number' ||
    typeof autumn !== 'number' ||
    typeof winter !== 'number' ||
    !Number.isFinite(spring) ||
    !Number.isFinite(summer) ||
    !Number.isFinite(autumn) ||
    !Number.isFinite(winter)
  ) {
    return null;
  }
  return { spring, summer, autumn, winter };
}

/** `finally` del run Magic City: l'uscita anticipata ferma comunque il runner. */
export type MagicCityAttemptSignal = undefined | 'interrupted';

function observeSecondary(label: string, error: unknown) {
  console.error(`[executeMagicCityAttempt] ${label}`, error);
}

export async function executeMagicCityAttempt(input: {
  run: () => Promise<MagicCityAttemptSignal>;
  onError: (error: unknown) => void;
  onStopError?: (error: unknown) => void;
  stopRunner: () => void | Promise<void>;
}): Promise<'completed' | 'failed' | 'interrupted' | 'finalization_failed'> {
  let outcome: 'completed' | 'failed' | 'interrupted' = 'completed';
  let stopFailed = false;
  try {
    const signal = await input.run();
    if (signal === 'interrupted') outcome = 'interrupted';
  } catch (error) {
    outcome = 'failed';
    try {
      input.onError(error);
    } catch (secondary) {
      observeSecondary('onError ha fallito', secondary);
    }
  } finally {
    try {
      await input.stopRunner();
    } catch (stopError) {
      stopFailed = true;
      if (!input.onStopError) {
        observeSecondary('stopRunner ha fallito', stopError);
      } else {
        try {
          input.onStopError(stopError);
        } catch (secondary) {
          observeSecondary('onStopError ha fallito', secondary);
        }
      }
    }
  }
  if (stopFailed && outcome === 'completed') return 'finalization_failed';
  // Un'interruzione o un fallimento del run restano l'esito principale.
  // Il fallimento di stopRunner è già nel log e non li sostituisce.
  return outcome;
}
