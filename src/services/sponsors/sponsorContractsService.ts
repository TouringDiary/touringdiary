import { PLAN_TYPES } from '../../constants/planTypes';
import type { PointOfInterest } from '../../types';
import type { Json } from '../../types/database';
import type { ResolvedSponsor, Sponsor, SponsorRequest } from '../../types/models/Sponsor';
import { supabase } from '../supabaseClient';
import { getTodayDateString } from './_internalTypes';
import { dedupeById, type SponsorTerritory, sponsorPinCoords } from './sponsorRegionalVisibility';
import {
  applyResolvedSponsorPoiDisplayImages,
  convertSponsorToPoi,
  mapResolvedSponsor,
  normalizeJoinedSponsorRow,
  SPONSOR_CONTRACT_SELECT,
  SPONSOR_PUBLIC_VITRINE_SELECT,
} from './sponsorResolvers';

interface BulkExtendRpcResult {
  count: number;
  skipped: number;
}

const isJsonRecord = (value: Json): value is { [key: string]: Json | undefined } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNonNegativeInteger = (value: Json | undefined): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

export function parseBulkExtendRpcResult(value: Json | null): BulkExtendRpcResult {
  if (value === null || !isJsonRecord(value)) {
    throw new Error('Risposta estensione sponsor non valida.');
  }
  if (!isNonNegativeInteger(value.count) || !isNonNegativeInteger(value.skipped)) {
    throw new Error('Risposta estensione sponsor non valida.');
  }
  return { count: value.count, skipped: value.skipped };
}

const activeSponsorQuery = (today: string) =>
  supabase
    .from('sponsors')
    .select(SPONSOR_PUBLIC_VITRINE_SELECT)
    .eq('status', 'approved')
    .lte('start_date', today)
    .gte('end_date', today);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Vero solo se la relazione contiene esplicitamente plans.type REGIONAL_ACTIVITY. */
const isRegionalActivityJoin = (value: unknown): boolean => {
  if (Array.isArray(value)) return value.some((item) => isRegionalActivityJoin(item));
  if (!isRecord(value)) return false;
  if ('plans' in value) return isRegionalActivityJoin(value.plans);
  return value.type === PLAN_TYPES.REGIONAL_ACTIVITY;
};

const localActiveQuery = (today: string) => activeSponsorQuery(today);

const withoutRegionalActivity = <T extends { pricing_versions?: unknown }>(rows: T[]): T[] =>
  rows.filter((row) => !isRegionalActivityJoin(row.pricing_versions));

export const onlyRegionalActivity = <T extends { pricing_versions?: unknown }>(rows: T[]): T[] =>
  rows.filter((row) => isRegionalActivityJoin(row.pricing_versions));

const PUBLIC_PLAN_EMBED = 'pricing_versions!pricing_version_id(price,plans:plan_id(name,type))';
const REGIONAL_PLAN_EMBED =
  'pricing_versions!pricing_version_id!inner(price,plans:plan_id!inner(name,type))';
const REGIONAL_VITRINE_COLUMNS =
  'id,city_id,region_id,company_name,contact_name,type,tier,status,start_date,end_date,plan,poi_category,poi_sub_category,poi_id,shop_id,guide_id,operator_id,address,pricing_version_id,request_id,created_at,updated_at';
const REGIONAL_RESOURCE_JOIN =
  'cities!city_id(*),last_city:cities!sponsors_last_city_id_fkey(name,continent,nation,admin_region,zone),pois!poi_id(name,description,image_url,image_status,coords_lat,coords_lng,category,sub_category,address,website,phone,opening_hours,city_id),shops!shop_id(name,slug,description,image_url,image_status,coords_lat,coords_lng,address,website,phone,opening_hours),city_guides!guide_id(name,slug,description,image_url,specialties,languages,phone,website),city_tour_operators!operator_id(name,slug,description,image_url,coords_lat,coords_lng,address,opening_hours)';
const REGIONAL_VITRINE_SELECT = `${REGIONAL_VITRINE_COLUMNS},${REGIONAL_RESOURCE_JOIN},${REGIONAL_PLAN_EMBED}`;

/**
 * `!inner` è la forma `field!hint!inner` accettata dal parser select di postgrest-js installato.
 * Il risultato resta il letterale `REGIONAL_VITRINE_SELECT`: `replace` restituirebbe `string`
 * e il client non riconoscerebbe più le colonne.
 */
export function regionalVitrineSelect(): typeof REGIONAL_VITRINE_SELECT {
  let occurrences = 0;
  let from = 0;
  while (from <= SPONSOR_PUBLIC_VITRINE_SELECT.length) {
    const found = SPONSOR_PUBLIC_VITRINE_SELECT.indexOf(PUBLIC_PLAN_EMBED, from);
    if (found === -1) break;
    occurrences += 1;
    from = found + PUBLIC_PLAN_EMBED.length;
  }
  const derived =
    occurrences === 1
      ? SPONSOR_PUBLIC_VITRINE_SELECT.replace(PUBLIC_PLAN_EMBED, REGIONAL_PLAN_EMBED)
      : '';
  if (derived !== REGIONAL_VITRINE_SELECT) {
    throw new Error('Select vetrina senza il join dei piani.');
  }
  return REGIONAL_VITRINE_SELECT;
}

const regionalActiveQuery = (today: string) =>
  supabase
    .from('sponsors')
    .select(regionalVitrineSelect())
    .eq('status', 'approved')
    .lte('start_date', today)
    .gte('end_date', today)
    .eq('pricing_versions.plans.type', PLAN_TYPES.REGIONAL_ACTIVITY);

const toResolvedSponsors = async (
  rows: Parameters<typeof normalizeJoinedSponsorRow>[0][],
): Promise<ResolvedSponsor[]> =>
  applyResolvedSponsorPoiDisplayImages(
    rows.map((row) => mapResolvedSponsor(normalizeJoinedSponsorRow(row))),
  );

const publishedRegionId = async (cityId: string): Promise<string | null> => {
  const { data, error } = await supabase
    .from('cities')
    .select('region_id, status')
    .eq('id', cityId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  if (data.status !== 'published') return null;
  return data.region_id;
};

const POSTGREST_MAX_ROWS = 1000;
const SPONSOR_IN_BATCH = 80;

export function sponsorInBatches(values: readonly string[]): string[][] {
  const unique = [...new Set(values)].sort();
  const batches: string[][] = [];
  for (let index = 0; index < unique.length; index += SPONSOR_IN_BATCH) {
    batches.push(unique.slice(index, index + SPONSOR_IN_BATCH));
  }
  return batches;
}

function sponsorPageId(row: unknown): string {
  if (typeof row !== 'object' || row === null || !('id' in row)) {
    throw new Error('Lettura sponsor incompleta.');
  }
  const id = Reflect.get(row, 'id');
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('Lettura sponsor incompleta.');
  }
  return id;
}

/**
 * `<=` è l'ordine UTF-16. Per `sponsors.id` uuid l'ordine testuale coincide solo con la forma canonica minuscola.
 * `cities.id` è testo nei tipi e la collation non è dichiarata.
 */
export async function collectIncreasingPages<T extends { id: string }>(
  fetchPage: (afterId: string | null) => Promise<T[]>,
): Promise<T[]> {
  const rows: T[] = [];
  let afterId: string | null = null;
  for (;;) {
    const page = await fetchPage(afterId);
    if (page.length === 0) return rows;
    let previous: string | null = afterId;
    for (const row of page) {
      const id = sponsorPageId(row);
      if (previous !== null && id <= previous) {
        throw new Error('Lettura sponsor incompleta.');
      }
      previous = id;
    }
    if (previous === null || previous === afterId) {
      throw new Error('Lettura sponsor incompleta.');
    }
    rows.push(...page);
    afterId = previous;
  }
}

async function readSponsorPages<T extends { id: string }>(
  fetchPage: (
    afterId: string | null,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  return collectIncreasingPages(async (afterId) => {
    const { data, error } = await fetchPage(afterId);
    if (error) throw new Error(error.message);
    if (data === null) throw new Error('Lettura sponsor incompleta.');
    return data;
  });
}

const publishedRegionIds = async (cityIds: string[]): Promise<string[]> => {
  const ids = new Set<string>();
  for (const batch of sponsorInBatches(cityIds)) {
    const page = await collectIncreasingPages(async (afterId) => {
      let query = supabase
        .from('cities')
        .select('id, region_id')
        .in('id', batch)
        .eq('status', 'published')
        .order('id', { ascending: true })
        .limit(POSTGREST_MAX_ROWS);
      if (afterId) query = query.gt('id', afterId);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      if (data === null) throw new Error('Regioni delle città pubblicate non disponibili.');
      return data;
    });
    for (const row of page) {
      if (row.region_id === null) continue;
      if (typeof row.region_id !== 'string' || row.region_id.length === 0) {
        throw new Error('Regione della città pubblicata non utilizzabile.');
      }
      ids.add(row.region_id);
    }
  }
  return [...ids];
};

/**
 * Recupera gli sponsor attivi, risolvendo automaticamente i dati UI
 * tramite una query JOIN verso le tabelle risorsa.
 * Senza città: locali con city_id e Gold con region_id.
 * Con città pubblicata: locali della città e Gold della sua regione.
 */
export const fetchActiveSponsorsResolvedAsync = async (
  cityId?: string,
): Promise<ResolvedSponsor[]> => {
  const today = getTodayDateString();
  try {
    if (!cityId) {
      const localRows = await readSponsorPages((afterId) => {
        let query = localActiveQuery(today)
          .not('city_id', 'is', null)
          .order('id', { ascending: true })
          .limit(POSTGREST_MAX_ROWS);
        if (afterId) query = query.gt('id', afterId);
        return query;
      });
      const regionalRows = await readSponsorPages((afterId) => {
        let query = regionalActiveQuery(today)
          .not('region_id', 'is', null)
          .order('id', { ascending: true })
          .limit(POSTGREST_MAX_ROWS);
        if (afterId) query = query.gt('id', afterId);
        return query;
      });
      return toResolvedSponsors(
        dedupeById([...withoutRegionalActivity(localRows), ...onlyRegionalActivity(regionalRows)]),
      );
    }

    const regionId = await publishedRegionId(cityId);
    const localRows = await readSponsorPages((afterId) => {
      let query = localActiveQuery(today)
        .eq('city_id', cityId)
        .order('id', { ascending: true })
        .limit(POSTGREST_MAX_ROWS);
      if (afterId) query = query.gt('id', afterId);
      return query;
    });
    if (!regionId) return toResolvedSponsors(withoutRegionalActivity(localRows));
    const regionalRows = await readSponsorPages((afterId) => {
      let query = regionalActiveQuery(today)
        .eq('region_id', regionId)
        .order('id', { ascending: true })
        .limit(POSTGREST_MAX_ROWS);
      if (afterId) query = query.gt('id', afterId);
      return query;
    });
    return toResolvedSponsors(
      dedupeById([...withoutRegionalActivity(localRows), ...onlyRegionalActivity(regionalRows)]),
    );
  } catch (error) {
    console.error(
      '[SponsorService] Error fetching resolved sponsors:',
      error instanceof Error ? error.message : 'unknown',
    );
    return [];
  }
};

/**
 * Recupera gli sponsor di una città mappandoli come PointOfInterest per la UI.
 */
export const fetchSponsorsByCityAsync = async (cityId: string): Promise<PointOfInterest[]> => {
  const resolved = await fetchActiveSponsorsResolvedAsync(cityId);
  return resolved.map(convertSponsorToPoi);
};

/**
 * Batch: sponsor attivi per più città (Around Me e fusione).
 * I Gold seguono le regioni delle città pubblicate. Il pin Around Me resta sul POI nel raggio.
 */
export const fetchSponsorsByCityIdsAsync = async (
  cityIds: string[],
  territory: SponsorTerritory | null = null,
): Promise<PointOfInterest[]> => {
  if (cityIds.length === 0) return [];
  const today = getTodayDateString();
  let regionIds: string[];
  try {
    regionIds = await publishedRegionIds(cityIds);
  } catch (error) {
    console.error(
      '[SponsorService] Error fetching city regions:',
      error instanceof Error ? error.message : 'unknown',
    );
    throw error;
  }
  let rows: Awaited<ReturnType<typeof readSponsorPages>> = [];
  try {
    const localGroups = [];
    for (const batch of sponsorInBatches(cityIds)) {
      localGroups.push(
        await readSponsorPages((afterId) => {
          let query = localActiveQuery(today)
            .in('city_id', batch)
            .order('id', { ascending: true })
            .limit(POSTGREST_MAX_ROWS);
          if (afterId) query = query.gt('id', afterId);
          return query;
        }),
      );
    }
    rows = withoutRegionalActivity(dedupeById(localGroups.flat()));
    if (regionIds.length > 0) {
      const regionalGroups = [];
      for (const batch of sponsorInBatches(regionIds)) {
        regionalGroups.push(
          await readSponsorPages((afterId) => {
            let query = regionalActiveQuery(today)
              .in('region_id', batch)
              .order('id', { ascending: true })
              .limit(POSTGREST_MAX_ROWS);
            if (afterId) query = query.gt('id', afterId);
            return query;
          }),
        );
      }
      rows = dedupeById([...rows, ...onlyRegionalActivity(regionalGroups.flat())]);
    }
  } catch (error) {
    console.error(
      '[SponsorService] Error fetching sponsors by city ids:',
      error instanceof Error ? error.message : 'unknown',
    );
    throw error;
  }
  let resolved: ResolvedSponsor[];
  try {
    resolved = await toResolvedSponsors(rows);
  } catch (error) {
    console.error(
      '[SponsorService] Error resolving sponsors by city ids:',
      error instanceof Error ? error.message : 'unknown',
    );
    throw error;
  }
  return resolved.map((sponsor) => {
    const poi = convertSponsorToPoi(sponsor);
    if (!territory) return poi;
    return { ...poi, coords: sponsorPinCoords(poi.coords, territory) };
  });
};

/**
 * Recupera gli sponsor di tipo guida di una città mappandoli come PointOfInterest.
 */
export const getActiveGuideSponsors = async (cityId: string): Promise<PointOfInterest[]> => {
  const sponsors = await fetchSponsorsByCityAsync(cityId);
  return sponsors.filter((s) => s.resourceType === 'guide');
};

/**
 * @deprecated Usare `sync_sponsor_profile_from_shop` via `shopService` (Fase 2.4 / O6).
 */
export const startShopSubscription = async (
  _sponsorId: string,
  _tier: 'standard' | 'premium',
): Promise<{ success: boolean; error?: string }> => {
  throw new Error('startShopSubscription è deprecata. Usare sync_sponsor_profile_from_shop.');
};

/**
 * Tutti i contratti del proprietario, letti per intero.
 * BusinessContext li usa come elenco dei business, non solo come contratti attivi.
 */
export const getSponsorsByOwner = async (ownerId: string): Promise<ResolvedSponsor[]> => {
  try {
    const rows = await readSponsorPages((afterId) => {
      let query = supabase
        .from('sponsors')
        .select(SPONSOR_CONTRACT_SELECT)
        .eq('owner_id', ownerId)
        .order('id', { ascending: true })
        .limit(POSTGREST_MAX_ROWS);
      if (afterId) query = query.gt('id', afterId);
      return query;
    });
    return applyResolvedSponsorPoiDisplayImages(
      rows.map((row) => mapResolvedSponsor(normalizeJoinedSponsorRow(row))),
    );
  } catch (error) {
    console.error(
      '[SponsorService] Error fetching sponsors by owner:',
      error instanceof Error ? error.message : 'unknown',
    );
    throw error;
  }
};

/**
 * @deprecated Mantenuta temporaneamente durante la migrazione DL-017 (Fase 2.3) esclusivamente
 * per intercettare eventuali consumer legacy. Qualsiasi chiamata indica un percorso non migrato.
 * Percorso corretto: {@link activateSponsorFromRequestAsync} in `sponsorActivationService.ts`.
 * Rimozione completa quando non esisteranno più riferimenti nel codebase (grep `createSponsorFromRequest`).
 */
export const createSponsorFromRequest = async (_requestData: SponsorRequest): Promise<Sponsor> => {
  throw new Error('createSponsorFromRequest è deprecata. Usare activateSponsorFromRequestAsync.');
};

/**
 * Termina un contratto sponsor attivo (RPC gateway — admin_all only).
 */
export const cancelSponsor = async (id: string, reason: string) => {
  if (!reason?.trim()) {
    throw new Error('Motivazione obbligatoria per la terminazione contratto.');
  }

  const { data, error } = await supabase.rpc('cancel_sponsor_contract', {
    p_sponsor_id: id,
    p_reason: reason.trim(),
  });

  if (error) throw new Error(error.message);
  return data ? [data] : null;
};

/**
 * Estende la scadenza di un singolo contratto sponsor (RPC gateway — DL-023).
 */
export const updateSponsorExpiration = async (
  sponsorId: string,
  newEndDate: string,
  reason: string,
): Promise<boolean> => {
  if (!reason?.trim()) {
    throw new Error('Motivazione obbligatoria per estensione contratto.');
  }

  const { error } = await supabase.rpc('extend_sponsor_contract', {
    p_sponsor_id: sponsorId,
    p_new_end_date: newEndDate,
    p_reason: reason.trim(),
  });

  if (error) throw new Error(error.message);
  return true;
};

/**
 * Estensione massiva su sponsor selezionati via checkbox (RPC gateway — DL-028).
 */
export const extendAllActiveSponsors = async (
  sponsorIds: string[],
  days: number,
  reason: string,
  excludeCritical: boolean = false,
): Promise<{ count: number; skipped?: number }> => {
  if (!sponsorIds.length) {
    throw new Error('Seleziona almeno uno sponsor con le checkbox.');
  }
  if (!reason?.trim()) {
    throw new Error('Motivazione obbligatoria per estensione contratto.');
  }
  if (!days || days <= 0) {
    throw new Error('I giorni di estensione devono essere maggiori di zero.');
  }

  const { data, error } = await supabase.rpc('extend_sponsors_bulk', {
    p_sponsor_ids: sponsorIds,
    p_days: days,
    p_reason: reason.trim(),
    p_exclude_critical: excludeCritical,
  });

  if (error) throw new Error(error.message);

  return parseBulkExtendRpcResult(data);
};
