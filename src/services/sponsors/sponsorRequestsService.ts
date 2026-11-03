import { PLAN_TYPE_VALUES } from '../../constants/governance';
import { PLAN_TYPES, type PlanType } from '../../constants/planTypes';
import type {
  DatabaseJoinedSponsor,
  DatabaseJoinedSponsorRequest,
  Json,
} from '../../types/database';
import type { PartnerLog, SponsorQueryOptions, SponsorRequest } from '../../types/models/Sponsor';
import { supabase } from '../supabaseClient';
import type { SponsorSubmitFormData } from './_internalTypes';
import {
  mapDbSponsorRequestToApp,
  mapDbSponsorToRequestApp,
  resolvePlanPoiCategory,
  SPONSOR_CONTRACT_SELECT,
  SPONSOR_REQUEST_SELECT,
} from './sponsorResolvers';

const isPlanTypeValue = (value: string): value is PlanType =>
  (PLAN_TYPE_VALUES as readonly string[]).includes(value);

/**
 * Recupera le richieste di sponsorizzazione con paginazione e filtri (Logica Multi-tabella).
 * Versione UUID-Native: Elimina lookup basati su email/VAT per la risoluzione dell'identità.
 */
const SPONSOR_TABLE_STATUSES = ['approved', 'expired', 'cancelled', 'disconnected'] as const;

function sponsorSortColumn(key: string, isSponsorTable: boolean): string {
  if (key === 'date') return 'created_at';
  if (key === 'endDate') return 'end_date';
  if (key === 'lastModified') return isSponsorTable ? 'updated_at' : 'status_changed_at';
  return key;
}

function readLinkedProfileId(row: unknown): string | null {
  if (typeof row !== 'object' || row === null) return null;
  const record = row as Record<string, unknown>;
  const profileId = record.profile_id;
  const ownerId = record.owner_id;
  if (typeof profileId === 'string' && profileId.length > 0) return profileId;
  if (typeof ownerId === 'string' && ownerId.length > 0) return ownerId;
  return null;
}

const UNREAD_COUNT_CONCURRENCY = 4;

async function unreadCountByProfile(profileIds: string[]): Promise<Record<string, number> | null> {
  if (profileIds.length === 0) return {};
  const unreadMap: Record<string, number> = {};
  for (let index = 0; index < profileIds.length; index += UNREAD_COUNT_CONCURRENCY) {
    const batch = profileIds.slice(index, index + UNREAD_COUNT_CONCURRENCY);
    const counts = await Promise.all(
      batch.map(async (profileId) => {
        const { count, error } = await supabase
          .from('sponsor_messages')
          .select('partner_id', { count: 'exact', head: true })
          .eq('partner_id', profileId)
          .eq('direction', 'partner')
          .eq('is_read', false);
        return { profileId, count, error };
      }),
    );
    for (const result of counts) {
      if (result.error || result.count === null) {
        console.error(
          '[SponsorService] Conteggio messaggi non letti non disponibile:',
          result.error?.message ?? 'count assente',
        );
        return null;
      }
      unreadMap[result.profileId] = result.count;
    }
  }
  return unreadMap;
}

function mapSponsorPage(
  rows: unknown[],
  count: number,
  isSponsorTable: boolean,
  unreadMap: Record<string, number> | null,
) {
  return {
    data: rows.map((dbRow) => {
      const appObj = isSponsorTable
        ? mapDbSponsorToRequestApp(dbRow as DatabaseJoinedSponsor)
        : mapDbSponsorRequestToApp(dbRow as DatabaseJoinedSponsorRequest);
      const resolvedId = readLinkedProfileId(dbRow);
      if (resolvedId) {
        appObj.profileId = resolvedId;
        if (unreadMap) appObj.unreadCount = unreadMap[resolvedId] ?? 0;
        appObj.identityType = 'linked';
      } else {
        appObj.identityType = 'guest';
      }
      return appObj;
    }),
    count,
  };
}

export const getSponsorsPaginated = async (options: SponsorQueryOptions) => {
  const {
    page,
    pageSize,
    status,
    filters = {},
    sortConfig = { key: 'date', direction: 'desc' },
    searchTerm = '',
  } = options;

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const isSponsorTable = (SPONSOR_TABLE_STATUSES as readonly string[]).includes(status);
  const today = new Date().toISOString().split('T')[0];
  const tierFilter = filters.tier;
  const sortKey = sponsorSortColumn(sortConfig.key, isSponsorTable);
  const ascending = sortConfig.direction === 'asc';

  const { data, error, count } = isSponsorTable
    ? await pageSponsorContracts({
        from,
        to,
        status,
        today,
        filters,
        tierFilter,
        searchTerm,
        sortKey,
        ascending,
      })
    : await pageSponsorRequests({
        from,
        to,
        status,
        filters,
        tierFilter,
        searchTerm,
        sortKey,
        ascending,
      });

  if (error) throw new Error(error.message);
  if (data === null || count === null) {
    throw new Error('Elenco sponsor incompleto: risposta o conteggio assente.');
  }
  const rows = data;
  const profileIds = [
    ...new Set(rows.map(readLinkedProfileId).filter((id): id is string => id !== null)),
  ];
  const unreadMap = await unreadCountByProfile(profileIds);
  return mapSponsorPage(rows, count, isSponsorTable, unreadMap);
};

const REGION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 31 || code === 127) return true;
  }
  return false;
}

function quotePostgrestLiteral(value: string): string {
  if (value.length === 0 || hasControlCharacter(value)) {
    throw new Error('Valore filtro non utilizzabile.');
  }
  const escaped = value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  return `"${escaped}"`;
}

function quoteRegionId(regionId: string): string {
  if (!REGION_ID_PATTERN.test(regionId)) {
    throw new Error('Identificativo regione non utilizzabile nel filtro.');
  }
  return quotePostgrestLiteral(regionId);
}

const UNQUOTED_EQ_TOKEN = /^[A-Za-z0-9_-]+$/;
const SPONSOR_PLAN_EMBED = 'pricing_versions!pricing_version_id(price,plans:plan_id(name,type))';
const SPONSOR_PLAN_EMBED_INNER =
  'pricing_versions!pricing_version_id!inner(price,plans:plan_id!inner(name,type))';

/**
 * Il filtro su `pricing_versions.plans.type` esclude le righe principali solo con `!inner`
 * sui due livelli. Senza, PostgREST filtra soltanto l'oggetto incorporato.
 */
export function selectFilteringPlanType(select: string, filterPlan: boolean): string {
  if (!filterPlan) return select;
  let occurrences = 0;
  let from = 0;
  while (from <= select.length) {
    const found = select.indexOf(SPONSOR_PLAN_EMBED, from);
    if (found === -1) break;
    occurrences += 1;
    from = found + SPONSOR_PLAN_EMBED.length;
  }
  if (occurrences !== 1) {
    throw new Error('Select sponsor: il join dei piani deve comparire una sola volta.');
  }
  return select.replace(SPONSOR_PLAN_EMBED, SPONSOR_PLAN_EMBED_INNER);
}

/** `.eq()` del client installato non quota il valore. I token sicuri usano `.eq()`; gli altri restano uguaglianze, con il letterale quotato. */
export function applyIndependentEqualities<
  Q extends {
    eq: (column: string, value: string) => Q;
    filter: (column: string, operator: string, value: string) => Q;
  },
>(query: Q, fields: ReadonlyArray<readonly [string, string]>): Q {
  let next = query;
  for (const [column, value] of fields) {
    if (value.length === 0 || hasControlCharacter(value)) {
      throw new Error('Valore filtro non utilizzabile.');
    }
    next = UNQUOTED_EQ_TOKEN.test(value)
      ? next.eq(column, value)
      : next.filter(column, 'eq', quotePostgrestLiteral(value));
  }
  return next;
}

/** Escape LIKE e poi escape PostgREST. Le wildcard esterne sono le uniche aggiunte dall'applicazione. */
export function quoteIlikeContains(term: string): string {
  if (term.length === 0 || hasControlCharacter(term)) {
    throw new Error('Valore filtro non utilizzabile.');
  }
  const likeLiteral = term.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
  return quotePostgrestLiteral(`%${likeLiteral}%`);
}

function orGroup(inner: string): string {
  return `or(${inner})`;
}

/**
 * Un solo argomento per `.or()`.
 * Il client installato accoda ogni `.or()` come parametro distinto; la congiunzione sta dentro `and(...)`.
 */
export function sponsorContractOrArgument(groups: readonly string[]): string | null {
  if (groups.length === 0) return null;
  const expression = groups.length === 1 ? (groups[0] ?? '') : `and(${groups.join(',')})`;
  if (expression.startsWith('or(') && expression.endsWith(')')) {
    return expression.slice(3, -1);
  }
  return expression;
}

export function buildSponsorContractFilter(input: {
  requireLinkedTerritory: boolean;
  city?: { cityId: string; regionId: string | null };
  geography?: {
    prefix: 'cities' | 'last_city';
    clauses: readonly string[];
    regionIds: readonly string[];
  };
  searchTerm?: string;
}): string | null {
  const groups: string[] = [];
  if (input.requireLinkedTerritory) {
    groups.push(orGroup('city_id.not.is.null,region_id.not.is.null'));
  }
  if (input.city?.regionId) {
    groups.push(
      orGroup(
        `city_id.eq.${quotePostgrestLiteral(input.city.cityId)},region_id.eq.${quoteRegionId(input.city.regionId)}`,
      ),
    );
  } else if (input.city) {
    groups.push(`city_id.eq.${quotePostgrestLiteral(input.city.cityId)}`);
  }
  if (input.geography && input.geography.clauses.length > 0) {
    const matchedEmbed = `${input.geography.prefix}.not.is.null`;
    const includeRegions =
      input.geography.prefix === 'cities' && input.geography.regionIds.length > 0;
    // Un solo region_id.in: più richieste non ricostruiscono conteggio e pagina offset.
    // La lunghezza dell'URL non è misurata sul server. Non si tronca la lista.
    groups.push(
      includeRegions
        ? orGroup(`${matchedEmbed},region_id.in.(${input.geography.regionIds.join(',')})`)
        : matchedEmbed,
    );
  }
  if (input.searchTerm) {
    groups.push(`company_name.ilike.${quoteIlikeContains(input.searchTerm)}`);
  }
  return sponsorContractOrArgument(groups);
}

function completePageId(row: unknown): string {
  if (typeof row !== 'object' || row === null || !('id' in row)) {
    throw new Error('Lettura incompleta: identificativo non crescente o duplicato.');
  }
  const id = Reflect.get(row, 'id');
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('Lettura incompleta: identificativo non crescente o duplicato.');
  }
  return id;
}

/**
 * `<=` è l'ordine UTF-16. `sponsors.id` nella migrazione 20260415 è uuid.
 * `sponsor_requests.id` è uuid perché `request_id` lo referenzia come uuid.
 * L'ordine uuid coincide con il testo solo nella forma canonica minuscola.
 * `cities.id` non passa di qui: è text e la collation non è nei tipi generati.
 */
export async function readCompleteById<T extends { id: string }>(
  readPage: (afterId: string | null) => Promise<T[]>,
): Promise<T[]> {
  const rows: T[] = [];
  const seen = new Set<string>();
  let afterId: string | null = null;
  for (;;) {
    const page = await readPage(afterId);
    if (page.length === 0) return rows;
    let previous: string | null = afterId;
    for (const row of page) {
      const id = completePageId(row);
      if (seen.has(id) || (previous !== null && id <= previous)) {
        throw new Error(
          previous !== null && id === afterId
            ? 'Lettura incompleta: il cursore non avanza.'
            : 'Lettura incompleta: identificativo non crescente o duplicato.',
        );
      }
      previous = id;
    }
    if (previous === null || previous === afterId) {
      throw new Error('Lettura incompleta: il cursore non avanza.');
    }
    for (const row of page) {
      seen.add(row.id);
      rows.push(row);
    }
    afterId = previous;
  }
}

export function comparePartnerHistory(
  left: { date?: string; id: string },
  right: { date?: string; id: string },
): number {
  const time = (value: string | undefined): number => {
    if (value === undefined || value.trim() === '') return 0;
    const parsed = new Date(value).getTime();
    if (Number.isNaN(parsed)) {
      throw new Error('Storico partner: data non valida.');
    }
    return parsed;
  };
  const dateDelta = time(right.date) - time(left.date);
  if (dateDelta !== 0) return dateDelta;
  if (left.id === right.id) return 0;
  return left.id < right.id ? 1 : -1;
}

const POSTGREST_MAX_ROWS = 1000;

/** `cities.id` è text. Il confronto `<=` interrompe la lettura se il cursore non cresce; la collation non è nel repository. */
async function regionIdsForCityGeography(
  filters: NonNullable<SponsorQueryOptions['filters']>,
): Promise<string[]> {
  const ids = new Set<string>();
  let afterId: string | null = null;
  for (;;) {
    let cityQuery = supabase
      .from('cities')
      .select('id, region_id')
      .not('region_id', 'is', null)
      .order('id', { ascending: true })
      .limit(POSTGREST_MAX_ROWS);
    const fields: Array<readonly [string, string]> = [];
    if (filters.continent) fields.push(['continent', filters.continent]);
    if (filters.nation) fields.push(['nation', filters.nation]);
    if (filters.adminRegion) fields.push(['admin_region', filters.adminRegion]);
    if (filters.zone) fields.push(['zone', filters.zone]);
    if (fields.length > 0) cityQuery = applyIndependentEqualities(cityQuery, fields);
    if (afterId) cityQuery = cityQuery.gt('id', afterId);
    const { data, error } = await cityQuery;
    if (error) throw new Error(error.message);
    if (data === null) throw new Error('Lettura delle città incompleta: risposta assente.');
    if (data.length === 0) break;
    let previous: string | null = afterId;
    const regionIds: string[] = [];
    for (const row of data) {
      if (
        typeof row.id !== 'string' ||
        row.id.length === 0 ||
        (previous !== null && row.id <= previous)
      ) {
        throw new Error('Lettura delle città incompleta: identificativo non crescente.');
      }
      previous = row.id;
      if (row.region_id === null) continue;
      if (typeof row.region_id !== 'string' || !REGION_ID_PATTERN.test(row.region_id)) {
        throw new Error('Identificativo regione non utilizzabile nel filtro.');
      }
      regionIds.push(row.region_id);
    }
    if (previous === null || previous === afterId) {
      throw new Error('Lettura delle città incompleta: il cursore non avanza.');
    }
    for (const regionId of regionIds) ids.add(regionId);
    afterId = previous;
  }
  return [...ids];
}

async function pageSponsorContracts(input: {
  from: number;
  to: number;
  status: string;
  today: string;
  filters: NonNullable<SponsorQueryOptions['filters']>;
  tierFilter: string | undefined;
  searchTerm: string;
  sortKey: string;
  ascending: boolean;
}) {
  const requestedTier = input.tierFilter;
  const planType = requestedTier && isPlanTypeValue(requestedTier) ? requestedTier : null;
  let query = supabase
    .from('sponsors')
    .select(selectFilteringPlanType(SPONSOR_CONTRACT_SELECT, planType !== null), {
      count: 'exact',
    });
  if (input.status === 'approved') {
    query = query.eq('status', 'approved').gte('end_date', input.today);
  } else if (input.status === 'expired') {
    query = query.eq('status', 'approved').lt('end_date', input.today);
  } else if (input.status === 'disconnected') {
    query = query.eq('status', 'approved').is('city_id', null).is('region_id', null);
  } else if (input.status === 'cancelled') {
    query = query.eq('status', 'cancelled');
  } else {
    query = query.eq('status', input.status);
  }

  const cityJoinPrefix = input.status === 'disconnected' ? 'last_city' : 'cities';
  let cityRegionId: string | null = null;
  if (input.filters.cityId && input.status === 'disconnected') {
    query = query.eq('last_city_id', input.filters.cityId);
  } else if (input.filters.cityId) {
    const { data: cityRow, error: cityError } = await supabase
      .from('cities')
      .select('region_id')
      .eq('id', input.filters.cityId)
      .maybeSingle();
    if (cityError) throw new Error(cityError.message);
    cityRegionId = cityRow?.region_id ?? null;
  }
  if (planType) query = query.eq('pricing_versions.plans.type', planType);
  const geoFields: Array<readonly [string, string]> = [];
  if (input.filters.continent)
    geoFields.push([`${cityJoinPrefix}.continent`, input.filters.continent]);
  if (input.filters.nation) geoFields.push([`${cityJoinPrefix}.nation`, input.filters.nation]);
  if (input.filters.adminRegion) {
    geoFields.push([`${cityJoinPrefix}.admin_region`, input.filters.adminRegion]);
  }
  if (input.filters.zone) geoFields.push([`${cityJoinPrefix}.zone`, input.filters.zone]);
  if (geoFields.length > 0) query = applyIndependentEqualities(query, geoFields);
  const geoClauses = geoFields.map(([column]) => column);
  const geographyRegionIds =
    geoClauses.length > 0 && input.status !== 'disconnected'
      ? await regionIdsForCityGeography(input.filters)
      : [];
  const orFilter = buildSponsorContractFilter({
    requireLinkedTerritory: input.status === 'approved' || input.status === 'expired',
    ...(input.filters.cityId && input.status !== 'disconnected'
      ? { city: { cityId: input.filters.cityId, regionId: cityRegionId } }
      : {}),
    ...(geoClauses.length > 0
      ? {
          geography: {
            prefix: cityJoinPrefix,
            clauses: geoClauses,
            regionIds: geographyRegionIds,
          },
        }
      : {}),
    ...(input.searchTerm ? { searchTerm: input.searchTerm } : {}),
  });
  if (orFilter) query = query.or(orFilter);
  return query.order(input.sortKey, { ascending: input.ascending }).range(input.from, input.to);
}

async function pageSponsorRequests(input: {
  from: number;
  to: number;
  status: string;
  filters: NonNullable<SponsorQueryOptions['filters']>;
  tierFilter: string | undefined;
  searchTerm: string;
  sortKey: string;
  ascending: boolean;
}) {
  const requestedTier = input.tierFilter;
  const planType = requestedTier && isPlanTypeValue(requestedTier) ? requestedTier : null;
  let query = supabase
    .from('sponsor_requests')
    .select(selectFilteringPlanType(SPONSOR_REQUEST_SELECT, planType !== null), { count: 'exact' })
    .eq('status', input.status);
  if (input.filters.cityId) query = query.eq('city_id', input.filters.cityId);
  if (planType) query = query.eq('pricing_versions.plans.type', planType);
  const geoFields: Array<readonly [string, string]> = [];
  if (input.filters.continent) geoFields.push(['cities.continent', input.filters.continent]);
  if (input.filters.nation) geoFields.push(['cities.nation', input.filters.nation]);
  if (input.filters.adminRegion) {
    geoFields.push(['cities.admin_region', input.filters.adminRegion]);
  }
  if (input.filters.zone) geoFields.push(['cities.zone', input.filters.zone]);
  if (geoFields.length > 0) {
    query = applyIndependentEqualities(query, geoFields);
    query = query.not('cities', 'is', null);
  }
  if (input.searchTerm) {
    const pattern = quoteIlikeContains(input.searchTerm);
    query = query.or(`company_name.ilike.${pattern},requester_name.ilike.${pattern}`);
  }
  return query.order(input.sortKey, { ascending: input.ascending }).range(input.from, input.to);
}

/**
 * Recupera una singola richiesta di sponsor per ID.
 */
export const getSponsorById = async (id: string): Promise<SponsorRequest | null> => {
  const { data, error } = await supabase
    .from('sponsor_requests')
    .select(SPONSOR_REQUEST_SELECT)
    .eq('id', id)
    .maybeSingle();

  if (error) {
    console.error('Error fetching sponsor by ID:', error.message);
    return null;
  }
  if (!data) return null;
  const cities = data.cities;
  const pricing = data.pricing_versions;
  const plan = pricing?.plans ?? null;
  return mapDbSponsorRequestToApp({
    ...data,
    company_name: data.company_name ?? '',
    requester_name: data.requester_name ?? '',
    requester_email: data.requester_email ?? '',
    city_id: data.city_id ?? '',
    created_at: data.created_at ?? '',
    status: data.status ?? '',
    type: data.type && isPlanTypeValue(data.type) ? data.type : PLAN_TYPES.LOCAL_ACTIVITY,
    cities: cities
      ? {
          name: cities.name ?? '',
          continent: cities.continent ?? '',
          nation: cities.nation ?? '',
          admin_region: cities.admin_region ?? '',
          zone: cities.zone ?? '',
        }
      : null,
    pricing_versions: pricing
      ? {
          price: pricing.price,
          plans: plan ? { name: plan.name, type: plan.type } : null,
        }
      : null,
  });
};

/**
 * Approvazione iniziale admin: pending → waiting_payment (RPC gateway).
 */
export const updateSponsorStatus = async (id: string) => {
  const { data, error } = await supabase.rpc('approve_sponsor_request', {
    p_request_id: id,
  });

  if (error) throw new Error(error.message);
  return data ? [data] : null;
};

/**
 * Elimina una richiesta di sponsor (solo admin_all — RPC gateway).
 */
export const deleteSponsor = async (id: string) => {
  const { error } = await supabase.rpc('delete_sponsor_request', {
    p_request_id: id,
  });
  if (error) throw new Error(error.message);
};

/**
 * Elimina più richieste sponsor in sequenza (admin_all — stessa RPC singola).
 */
export const deleteSponsorsBulk = async (ids: string[]) => {
  for (const id of ids) {
    await deleteSponsor(id);
  }
  return true;
};

/**
 * Crea un nuovo sponsor (logica admin, non richiesta pubblica).
 */
export const createSponsor = async (sponsorData: Partial<SponsorRequest>) => {
  const { data, error } = await supabase.from('sponsor_requests').insert([sponsorData]).select();
  if (error) throw new Error(error.message);
  return data;
};

/**
 * Aggiorna i dati di una richiesta di sponsor.
 */
export const updateSponsor = async (id: string, sponsorData: Partial<SponsorRequest>) => {
  const { data, error } = await supabase
    .from('sponsor_requests')
    .update(sponsorData)
    .eq('id', id)
    .select();
  if (error) throw new Error(error.message);
  return data;
};

/**
 * Invia una richiesta di sponsorizzazione pubblica.
 * Forza il collegamento al profileId dell'utente loggato.
 */
export const submitSponsorRequest = async (
  formData: SponsorSubmitFormData,
  activeType: PlanType,
  selectedPlan: string,
  profileId?: string,
): Promise<boolean> => {
  try {
    if (!profileId || profileId === 'guest') {
      throw new Error('Autenticazione richiesta per inviare la candidatura Sponsor.');
    }
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || sessionData.session?.user?.id !== profileId) {
      throw new Error('Autenticazione richiesta per inviare la candidatura Sponsor.');
    }

    const { error } = await supabase.from('sponsor_requests').insert({
      company_name: formData.companyName,
      vat_number: formData.vatNumber,
      requester_name: formData.contactName,
      requester_email: formData.adminEmail,
      requester_phone: formData.adminPhone,
      address: formData.address,
      city_id: formData.cityId,
      message: formData.description,
      description: formData.description,
      public_name: formData.publicName || null,
      website: formData.website || null,
      public_phone: formData.publicPhone || null,
      poi_id: formData.poiId || null,
      poi_sub_category: formData.poiSubCategory || null,
      image_url: formData.imageUrl,
      coords_lat: formData.coords?.lat,
      coords_lng: formData.coords?.lng,
      profile_id: profileId,
      owner_id: profileId,
      ...(activeType === PLAN_TYPES.TOUR_GUIDE && {
        languages: Array.isArray(formData.languages)
          ? formData.languages.filter(
              (lang): lang is string => typeof lang === 'string' && lang.trim().length > 0,
            )
          : [],

        specialties: Array.isArray(formData.specialties)
          ? formData.specialties.filter(
              (spec): spec is string => typeof spec === 'string' && spec.trim().length > 0,
            )
          : [],
      }),
      ...((activeType === PLAN_TYPES.TOUR_GUIDE || activeType === PLAN_TYPES.TOUR_OPERATOR) && {
        license_number: formData.licenseNumber,
      }),
      poi_category: resolvePlanPoiCategory(activeType),
      type: activeType,
      pricing_version_id: selectedPlan,
      status: 'pending',
    });

    if (error) {
      console.error('Error inserting sponsor request:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Unexpected error in submitSponsorRequest:', err);
    return false;
  }
};

/**
 * Rifiuta una richiesta di sponsorizzazione.
 */
export const rejectSponsor = async (id: string, reason: string, notes?: string) => {
  const { data, error } = await supabase.rpc('reject_sponsor_request', {
    p_request_id: id,
    p_reason: reason,
    ...(notes !== undefined ? { p_admin_notes: notes } : {}),
  });

  if (error) throw new Error(error.message);
  return data ? [data] : null;
};

/**
 * Recupera lo storico completo di un partner tramite il suo profileId (UUID-Only).
 * Elimina i lookup basati su email/VAT per l'aggregazione.
 */
export const getPartnerHistoryAsync = async (identity: {
  profileId: string;
}): Promise<SponsorRequest[]> => {
  const { profileId } = identity;

  if (!profileId) return [];

  const identified = (row: unknown): { id: string; source: unknown } => {
    if (typeof row !== 'object' || row === null || !('id' in row)) {
      throw new Error('Storico partner incompleto: identificativo assente.');
    }
    const id = Reflect.get(row, 'id');
    if (typeof id !== 'string' || id.length === 0) {
      throw new Error('Storico partner incompleto: identificativo assente.');
    }
    return { id, source: row };
  };

  const [requestRows, contractRows] = await Promise.all([
    readCompleteById(async (afterId) => {
      let historyQuery = supabase
        .from('sponsor_requests')
        .select(SPONSOR_REQUEST_SELECT)
        .eq('profile_id', profileId)
        .order('id', { ascending: true })
        .limit(POSTGREST_MAX_ROWS);
      if (afterId) historyQuery = historyQuery.gt('id', afterId);
      const { data, error } = await historyQuery;
      if (error) throw new Error(error.message);
      if (data === null) throw new Error('Storico partner incompleto: risposta assente.');
      return data.map(identified);
    }),
    readCompleteById(async (afterId) => {
      let historyQuery = supabase
        .from('sponsors')
        .select(SPONSOR_CONTRACT_SELECT)
        .eq('owner_id', profileId)
        .order('id', { ascending: true })
        .limit(POSTGREST_MAX_ROWS);
      if (afterId) historyQuery = historyQuery.gt('id', afterId);
      const { data, error } = await historyQuery;
      if (error) throw new Error(error.message);
      if (data === null) throw new Error('Storico partner incompleto: risposta assente.');
      return data.map(identified);
    }),
  ]);

  const historyReq = requestRows.map((entry) =>
    mapDbSponsorRequestToApp(entry.source as DatabaseJoinedSponsorRequest),
  );
  const historySpon = contractRows.map((entry) =>
    mapDbSponsorToRequestApp(entry.source as DatabaseJoinedSponsor),
  );

  return [...historyReq, ...historySpon].sort(comparePartnerHistory);
};

/**
 * Recupera le richieste di sponsorizzazione associate a un profilo (UUID).
 */
export const getSponsorRequestsByProfile = async (profileId: string): Promise<SponsorRequest[]> => {
  try {
    const rows = await readCompleteById(async (afterId) => {
      let requestQuery = supabase
        .from('sponsor_requests')
        .select(SPONSOR_REQUEST_SELECT)
        .eq('profile_id', profileId)
        .order('id', { ascending: true })
        .limit(POSTGREST_MAX_ROWS);
      if (afterId) requestQuery = requestQuery.gt('id', afterId);
      const { data, error } = await requestQuery;
      if (error) throw new Error(error.message);
      if (data === null) throw new Error('Richieste sponsor incomplete.');
      return data.map((row) => {
        if (typeof row.id !== 'string' || row.id.length === 0) {
          throw new Error('Richieste sponsor incomplete.');
        }
        return { id: row.id, source: row };
      });
    });
    return rows
      .map((entry) => mapDbSponsorRequestToApp(entry.source as DatabaseJoinedSponsorRequest))
      .sort(comparePartnerHistory);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown';
    console.error('[SponsorService] Error fetching requests by profileId:', message);
    throw error;
  }
};

/**
 * Lettura e scrittura di partner_logs non sono atomiche.
 * Due chiamate concorrenti possono perdere un aggiornamento. Nessuna RPC di append è nel perimetro.
 */
export const addPartnerLogAsync = async (requestId: string, log: PartnerLog) => {
  const { data: requests, error: fetchError } = await supabase
    .from('sponsor_requests')
    .select('id, partner_logs')
    .eq('id', requestId)
    .limit(1);

  if (fetchError || !requests || requests.length === 0) {
    throw new Error('Impossibile trovare la richiesta per aggiungere il log.');
  }

  const currentLogs = (requests[0].partner_logs as unknown as PartnerLog[]) || [];
  const updatedLogs = [...currentLogs, log];

  const { error: updateError } = await supabase
    .from('sponsor_requests')
    .update({ partner_logs: updatedLogs as unknown as Json })
    .eq('id', requestId);

  if (updateError) throw updateError;
  return true;
};

/** Stessa lettura-scrittura non atomica di addPartnerLogAsync. I chiamanti non serializzano le due operazioni. */
export const markPartnerLogsAsRead = async (requestId: string) => {
  const { data: requests, error: fetchError } = await supabase
    .from('sponsor_requests')
    .select('id, partner_logs')
    .eq('id', requestId)
    .limit(1);

  if (fetchError || !requests || requests.length === 0) return;

  const currentLogs = (requests[0].partner_logs as unknown as PartnerLog[]) || [];
  const updatedLogs = currentLogs.map((l) => ({ ...l, isUnread: false }));

  const { error: updateError } = await supabase
    .from('sponsor_requests')
    .update({ partner_logs: updatedLogs as unknown as Json })
    .eq('id', requestId);
  if (updateError) throw new Error(updateError.message);
};

/**
 * Aggiorna le note amministrative interne di una richiesta o di un contratto attivo.
 */
export const updateSponsorInternalNotes = async (
  id: string,
  notes: string,
  isContract: boolean = false,
) => {
  if (!isContract) {
    const { error } = await supabase.rpc('update_sponsor_request_admin_notes', {
      p_request_id: id,
      p_notes: notes,
    });

    if (error) {
      console.error('[SponsorService] Error updating notes on sponsor_requests:', error.message);
      throw new Error(error.message);
    }
    return true;
  }

  const { error } = await supabase
    .from('sponsors')
    .update({
      admin_notes: notes,
      admin_notes_last_updated: new Date().toISOString(),
    })
    .eq('id', id);

  if (error) {
    console.error('[SponsorService] Error updating notes on sponsors:', error.message);
    throw new Error(error.message);
  }
  return true;
};
