import { PLAN_TYPE_VALUES } from '../../constants/governance';
import type { SponsorStats } from '../../types/models/Sponsor';
import { supabase } from '../supabaseClient';

const supportedPlanTypes = (): string[] => [...PLAN_TYPE_VALUES];
const POSTGREST_MAX_ROWS = 1000;
const CONTRACT_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CONTRACT_MONTH_LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

/** `sponsors.end_date` è una data Postgres, serializzata da PostgREST come YYYY-MM-DD. */
export function isContractDate(value: string): boolean {
  const match = CONTRACT_DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year === 0) return false;
  if (month < 1 || month > 12) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const length = month === 2 && leap ? 29 : CONTRACT_MONTH_LENGTHS[month - 1];
  return length !== undefined && day >= 1 && day <= length;
}

function pageRowId(row: unknown): string {
  if (typeof row !== 'object' || row === null || !('id' in row)) {
    throw new Error('Lettura statistiche incompleta: identificativo non crescente.');
  }
  const id = Reflect.get(row, 'id');
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('Lettura statistiche incompleta: identificativo non crescente.');
  }
  return id;
}

async function readIdPages<T extends { id: string }>(
  fetchPage: (afterId: string | null) => Promise<T[]>,
  consume: (row: T) => void,
): Promise<void> {
  let afterId: string | null = null;
  for (;;) {
    const page = await fetchPage(afterId);
    if (page.length === 0) return;
    let previous: string | null = afterId;
    for (const row of page) {
      const id = pageRowId(row);
      if (previous !== null && id <= previous) {
        throw new Error('Lettura statistiche incompleta: identificativo non crescente.');
      }
      previous = id;
    }
    if (previous === null || previous === afterId) {
      throw new Error('Lettura statistiche incompleta: il cursore non avanza.');
    }
    for (const row of page) consume(row);
    afterId = previous;
  }
}

/**
 * Recupera i tier effettivamente presenti nel database per popolare il filtro.
 */
export const getSponsorTiers = async () => {
  type PricingVersionJoin = {
    plans?: { type?: string } | Array<{ type?: string }> | null;
  } | null;

  try {
    const types = new Set<string>();
    await readIdPages(
      async (afterId) => {
        let tierQuery = supabase
          .from('sponsors')
          .select('id, pricing_versions!pricing_version_id(plans:plan_id(type))')
          .not('pricing_version_id', 'is', null)
          .order('id', { ascending: true })
          .limit(POSTGREST_MAX_ROWS);
        if (afterId) tierQuery = tierQuery.gt('id', afterId);
        const { data: page, error } = await tierQuery;
        if (error) throw new Error(error.message);
        if (page === null) throw new Error('Lettura statistiche incompleta: risposta assente.');
        return page;
      },
      (row) => {
        const pv = (
          Array.isArray(row.pricing_versions) ? row.pricing_versions[0] : row.pricing_versions
        ) as PricingVersionJoin;
        const plan = (pv && Array.isArray(pv.plans) ? pv.plans[0] : pv?.plans) as {
          type?: string;
        } | null;
        if (plan?.type) types.add(plan.type);
      },
    );

    const unique = Array.from(types).sort();
    if (unique.length === 0) {
      console.warn('[SponsorService] Nessun tier letto dal database. Uso i tipi di governance.');
      return supportedPlanTypes();
    }
    return unique;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown';
    console.warn('[SponsorService] Falling back to default tiers due to error:', message);
    return supportedPlanTypes();
  }
};

/**
 * Calcola le statistiche aggregate analizzando entrambe le tabelle (richieste e contratti).
 * Le due letture non condividono uno snapshot: una scrittura concorrente può entrare in una sola
 * tabella, oppure comparire in una pagina e non nella successiva.
 */
export const getSponsorStats = async (): Promise<SponsorStats> => {
  const today = new Date().toISOString().split('T')[0];

  const counts: SponsorStats = {
    pending: 0,
    waiting: 0,
    approved: 0,
    disconnected: 0,
    expired: 0,
    rejected: 0,
    cancelled: 0,
    converted: 0,
    unreadMessages: 0,
  };

  await Promise.all([
    readIdPages(
      async (afterId) => {
        let query = supabase
          .from('sponsor_requests')
          .select('id, status')
          .order('id', { ascending: true })
          .limit(POSTGREST_MAX_ROWS);
        if (afterId) query = query.gt('id', afterId);
        const { data, error } = await query;
        if (error) throw new Error(error.message);
        if (data === null) throw new Error('Lettura statistiche incompleta: risposta assente.');
        return data;
      },
      (row) => {
        const statusKey = row.status === 'waiting_payment' ? 'waiting' : row.status;
        if (statusKey === 'pending') counts.pending++;
        else if (statusKey === 'waiting') counts.waiting++;
        else if (statusKey === 'rejected') counts.rejected++;
        else if (statusKey === 'converted') counts.converted++;
      },
    ),
    readIdPages(
      async (afterId) => {
        let query = supabase
          .from('sponsors')
          .select('id, status, end_date, city_id, region_id')
          .order('id', { ascending: true })
          .limit(POSTGREST_MAX_ROWS);
        if (afterId) query = query.gt('id', afterId);
        const { data, error } = await query;
        if (error) throw new Error(error.message);
        if (data === null) throw new Error('Lettura statistiche incompleta: risposta assente.');
        return data;
      },
      (row) => {
        if (row.status === 'approved') {
          if (!row.city_id && !row.region_id) {
            counts.disconnected++;
          } else if (typeof row.end_date !== 'string' || !isContractDate(row.end_date)) {
            throw new Error(
              'Statistiche sponsor: contratto approvato collegato con end_date assente o non valida.',
            );
          } else if (row.end_date < today) {
            counts.expired++;
          } else {
            counts.approved++;
          }
        } else if (row.status === 'cancelled') {
          counts.cancelled++;
        }
      },
    ),
  ]);

  return counts;
};
