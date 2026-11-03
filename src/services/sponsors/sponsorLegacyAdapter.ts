import {
  PLAN_TYPE_VALUES,
  POI_CATEGORY_VALUES,
  SPONSOR_STATUS_VALUES,
} from '../../constants/governance';
import type { PlanType, SponsorTier } from '../../constants/planTypes';
import { PLAN_TYPES, resolvePlanTier } from '../../constants/planTypes';
import type { PoiCategory } from '../../types';
import type { SponsorRequest } from '../../types/models/Sponsor';
import type { SponsorLifecycleStatus } from '../../types/shared/SponsorStatus';
import { supabase } from '../supabaseClient';
import { getTodayDateString } from './_internalTypes';
import { SPONSOR_PUBLIC_LEGACY_LIST_SELECT } from './sponsorResolvers';

type SponsorPricingPlanJoin = {
  type: string | null;
  name?: string | null;
};

type SponsorPricingVersionJoin = {
  price?: number | null;
  plans?: SponsorPricingPlanJoin | SponsorPricingPlanJoin[] | null;
};

/** Riga minima lista sponsor attivi (API bootstrap o Supabase vetrina). */
type SponsorPublicListRow = {
  id: string;
  company_name: string | null;
  vat_number?: string | null;
  address: string | null;
  city_id: string | null;
  status: string | null;
  tier: string | null;
  type: string | null;
  poi_category: string | null;
  start_date: string | null;
  end_date: string | null;
  pricing_versions?: SponsorPricingVersionJoin | SponsorPricingVersionJoin[] | null;
};

const firstJoinItem = <T>(value: T | T[] | null | undefined): T | undefined => {
  if (value == null) return undefined;
  return Array.isArray(value) ? value[0] : value;
};

const resolvePlanTypeFromPricingJoin = (
  pricingVersions: SponsorPublicListRow['pricing_versions'],
): string | null => {
  const version = firstJoinItem(pricingVersions);
  const plan = firstJoinItem(version?.plans ?? null);
  return plan?.type ?? null;
};

const isSponsorLifecycleStatus = (value: string): value is SponsorLifecycleStatus =>
  (SPONSOR_STATUS_VALUES as readonly string[]).includes(value);

const normalizeLegacyStatus = (status: string | null): SponsorLifecycleStatus => {
  if (status && isSponsorLifecycleStatus(status)) return status;
  return 'pending';
};

const isPlanType = (value: string): value is PlanType =>
  (PLAN_TYPE_VALUES as readonly string[]).includes(value);

const normalizeLegacyPlanType = (type: string | null): PlanType => {
  if (type && isPlanType(type)) return type;
  return PLAN_TYPES.LOCAL_ACTIVITY;
};

const isPoiCategory = (value: string): value is PoiCategory =>
  (POI_CATEGORY_VALUES as readonly string[]).includes(value);

const normalizeLegacyPoiCategory = (category: string | null): PoiCategory | undefined => {
  if (category && isPoiCategory(category)) return category;
  return undefined;
};

const ISO_CIVIL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const CIVIL_MONTH_LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

function isGregorianLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function isIsoCivilDate(value: string): boolean {
  const match = ISO_CIVIL_DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return false;
  const monthLength = CIVIL_MONTH_LENGTHS[month - 1] ?? 0;
  const maxDay = month === 2 && isGregorianLeapYear(year) ? 29 : monthLength;
  return day >= 1 && day <= maxDay;
}

export function isActivePublicSponsor(
  status: string | null,
  startDate: string | null,
  endDate: string | null,
  today: string,
): boolean {
  return (
    status === 'approved' &&
    startDate !== null &&
    endDate !== null &&
    isIsoCivilDate(startDate) &&
    isIsoCivilDate(endDate) &&
    isIsoCivilDate(today) &&
    startDate <= today &&
    endDate >= today
  );
}

const isActiveSponsorRow = (row: SponsorPublicListRow, today: string): boolean =>
  isActivePublicSponsor(row.status, row.start_date, row.end_date, today);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const nullableString = (value: unknown): string | null | undefined => {
  if (value === null) return null;
  if (typeof value === 'string') return value;
  return undefined;
};

const isBootstrapSponsorsPayload = (
  value: unknown,
): value is { success: boolean; data?: unknown[] } => {
  if (!isRecord(value) || typeof value.success !== 'boolean') return false;
  return value.data === undefined || Array.isArray(value.data);
};

const parsePricingPlan = (value: unknown): SponsorPricingPlanJoin | null => {
  if (!isRecord(value)) return null;
  const type = nullableString(value.type);
  if (type === undefined) return null;
  if (value.name === undefined) return { type, name: null };
  const name = nullableString(value.name);
  if (name === undefined) return null;
  return { type, name };
};

export const parsePricingVersion = (value: unknown): SponsorPricingVersionJoin | null => {
  if (!isRecord(value)) return null;
  let price: number | null | undefined;
  if (value.price === undefined) price = undefined;
  else if (value.price === null) price = null;
  else if (typeof value.price === 'number' && Number.isFinite(value.price)) price = value.price;
  else return null;
  if (value.plans === undefined) return { price };
  if (value.plans === null) return { price, plans: null };
  if (Array.isArray(value.plans)) {
    const plans: SponsorPricingPlanJoin[] = [];
    for (const item of value.plans) {
      const plan = parsePricingPlan(item);
      if (!plan) return null;
      plans.push(plan);
    }
    return { price, plans };
  }
  const plan = parsePricingPlan(value.plans);
  if (!plan) return null;
  return { price, plans: plan };
};

const parsePricingVersions = (
  value: unknown,
): SponsorPublicListRow['pricing_versions'] | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (Array.isArray(value)) {
    const versions: SponsorPricingVersionJoin[] = [];
    for (const item of value) {
      const version = parsePricingVersion(item);
      if (!version) return null;
      versions.push(version);
    }
    return versions;
  }
  return parsePricingVersion(value);
};

const parseSponsorPublicListRow = (value: unknown): SponsorPublicListRow | null => {
  if (!isRecord(value) || typeof value.id !== 'string' || value.id.length === 0) return null;
  const companyName = nullableString(value.company_name);
  const address = nullableString(value.address);
  const cityId = nullableString(value.city_id);
  const status = nullableString(value.status);
  const tier = nullableString(value.tier);
  const type = nullableString(value.type);
  const poiCategory = nullableString(value.poi_category);
  const startDate = nullableString(value.start_date);
  const endDate = nullableString(value.end_date);
  if (
    companyName === undefined ||
    address === undefined ||
    cityId === undefined ||
    status === undefined ||
    tier === undefined ||
    type === undefined ||
    poiCategory === undefined ||
    startDate === undefined ||
    endDate === undefined
  ) {
    return null;
  }
  const vatNumber = nullableString(value.vat_number);
  if (value.vat_number !== undefined && vatNumber === undefined) return null;
  const row: SponsorPublicListRow = {
    id: value.id,
    company_name: companyName,
    vat_number: vatNumber ?? undefined,
    address,
    city_id: cityId,
    status,
    tier,
    type,
    poi_category: poiCategory,
    start_date: startDate,
    end_date: endDate,
  };
  if (!('pricing_versions' in value)) return row;
  const pricingVersions = parsePricingVersions(value.pricing_versions);
  if (pricingVersions === null && value.pricing_versions !== null) return null;
  row.pricing_versions = pricingVersions;
  return row;
};

const parseSponsorPublicListRows = (value: unknown): SponsorPublicListRow[] | null => {
  if (!Array.isArray(value)) return null;
  const rows: SponsorPublicListRow[] = [];
  for (const item of value) {
    const row = parseSponsorPublicListRow(item);
    if (!row) return null;
    rows.push(row);
  }
  return rows;
};

const mapPublicListRowToSponsorRequest = (row: SponsorPublicListRow): SponsorRequest => {
  const planType = resolvePlanTypeFromPricingJoin(row.pricing_versions);
  const tier: SponsorTier = resolvePlanTier(planType ?? row.tier);

  return {
    id: row.id,
    cityId: row.city_id ?? '',
    contactName: '',
    companyName: row.company_name ?? '',
    vatNumber: row.vat_number ?? undefined,
    email: '',
    phone: '',
    address: row.address ?? undefined,
    status: normalizeLegacyStatus(row.status),
    date: row.start_date ?? row.end_date ?? '',
    type: normalizeLegacyPlanType(row.type),
    poiCategory: normalizeLegacyPoiCategory(row.poi_category),
    tier,
    startDate: row.start_date ?? undefined,
    endDate: row.end_date ?? undefined,
  };
};

/**
 * Recupera gli sponsor attivi (legacy compat).
 * Tenta di caricare da API proxy con fallback su Supabase.
 */
export const getSponsorsAsync = async (): Promise<SponsorRequest[]> => {
  try {
    const today = getTodayDateString();
    let rows: SponsorPublicListRow[] | null = null;

    try {
      const apiResponse = await fetch(`${import.meta.env?.VITE_API_URL}/api/bootstrap/sponsors`);
      if (!apiResponse.ok) {
        console.warn(
          `[SponsorService] getSponsorsAsync risposta HTTP ${apiResponse.status}: fallback Supabase`,
        );
      } else {
        const apiData: unknown = await apiResponse.json();
        const parsed =
          isBootstrapSponsorsPayload(apiData) && apiData.success === true && apiData.data
            ? parseSponsorPublicListRows(apiData.data)
            : null;
        if (parsed) rows = parsed.filter((row) => isActiveSponsorRow(row, today));
        else {
          console.warn('[SponsorService] getSponsorsAsync payload non conforme: fallback Supabase');
        }
      }
    } catch {
      console.warn('[SponsorService] getSponsorsAsync API fallback to Supabase');
    }

    const source: 'API' | 'Supabase' = rows === null ? 'Supabase' : 'API';

    if (rows === null) {
      const { data: supaData, error } = await supabase
        .from('sponsors')
        .select(SPONSOR_PUBLIC_LEGACY_LIST_SELECT)
        .eq('status', 'approved')
        .lte('start_date', today)
        .gte('end_date', today)
        .or('city_id.not.is.null,region_id.not.is.null');

      if (error) throw error;
      const parsed = parseSponsorPublicListRows(supaData ?? []);
      if (!parsed) throw new Error('Risposta sponsor Supabase non conforme.');
      rows = parsed.filter((row) => isActiveSponsorRow(row, today));
    }

    const activeRows = rows ?? [];

    if (import.meta.env?.DEV) {
      console.log(`[SponsorService] Active sponsors loaded from ${source}:`, activeRows.length);
    }

    return activeRows.map(mapPublicListRowToSponsorRequest);
  } catch (e) {
    console.error('Error in getSponsorsAsync:', e);
    return [];
  }
};
