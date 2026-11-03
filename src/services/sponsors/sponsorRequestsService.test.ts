import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { PostgrestClient } from '@supabase/postgrest-js';

mock.module('../supabaseClient.ts', {
  namedExports: {
    supabase: {},
    isSupabaseConfigured: () => false,
  },
});

mock.module('../poi/poiImageReadService.ts', {
  namedExports: {
    applyPoiD22PublicDisplayImages: async <T>(rows: T) => rows,
  },
});

const {
  applyIndependentEqualities,
  buildSponsorContractFilter,
  comparePartnerHistory,
  quoteIlikeContains,
  readCompleteById,
  selectFilteringPlanType,
} = await import('./sponsorRequestsService.ts');

const REGION_ID = '11111111-1111-4111-8111-111111111111';

function queryUrl(query: object): URL {
  const value = Reflect.get(query, 'url');
  if (!(value instanceof URL)) throw new Error('URL assente');
  return value;
}

test('i filtri geografici sono uguaglianze contemporanee', () => {
  const calls: string[] = [];
  const query = {
    eq(column: string, value: string) {
      calls.push(`eq ${column} ${value}`);
      return query;
    },
    filter(column: string, operator: string, value: string) {
      calls.push(`filter ${column} ${operator} ${value}`);
      return query;
    },
  };
  applyIndependentEqualities(query, [
    ['continent', 'Europe'],
    ['nation', 'Italy'],
    ['admin_region', 'Lazio'],
    ['zone', 'Centro'],
  ]);
  assert.deepEqual(calls, [
    'eq continent Europe',
    'eq nation Italy',
    'eq admin_region Lazio',
    'eq zone Centro',
  ]);

  const client = new PostgrestClient('http://localhost');
  const params = queryUrl(
    client
      .from('cities')
      .select('id')
      .eq('continent', 'Europe')
      .eq('nation', 'Italy')
      .eq('admin_region', 'Lazio')
      .eq('zone', 'Centro'),
  ).searchParams;
  assert.deepEqual(params.getAll('or'), []);
  assert.equal(params.get('continent'), 'eq.Europe');
  assert.equal(params.get('nation'), 'eq.Italy');
  assert.equal(params.get('admin_region'), 'eq.Lazio');
  assert.equal(params.get('zone'), 'eq.Centro');
});

test('un valore geografico con spazi resta una sola uguaglianza quotata', () => {
  const calls: string[] = [];
  const query = {
    eq(column: string, value: string) {
      calls.push(`eq ${column} ${value}`);
      return query;
    },
    filter(column: string, operator: string, value: string) {
      calls.push(`filter ${column} ${operator} ${value}`);
      return query;
    },
  };
  applyIndependentEqualities(query, [['admin_region', 'Friuli Venezia Giulia']]);
  assert.deepEqual(calls, ['filter admin_region eq "Friuli Venezia Giulia"']);

  const client = new PostgrestClient('http://localhost');
  const params = queryUrl(
    client.from('cities').select('id').filter('admin_region', 'eq', '"Friuli Venezia Giulia"'),
  ).searchParams;
  assert.deepEqual(params.getAll('or'), []);
  assert.equal(params.get('admin_region'), 'eq."Friuli Venezia Giulia"');
});

test('più chiamate or del client installato restano parametri distinti', () => {
  const client = new PostgrestClient('http://localhost');
  const query = client.from('sponsors').select('id').or('city_id.eq.1').or('region_id.eq.2');
  assert.equal(queryUrl(query).searchParams.getAll('or').length, 2);
});

test('città, geografia e ricerca stanno in un solo filtro congiunto', () => {
  const filter = buildSponsorContractFilter({
    requireLinkedTerritory: true,
    city: { cityId: 'city-1', regionId: REGION_ID },
    geography: {
      prefix: 'cities',
      clauses: [
        'cities.continent.eq."Europe"',
        'cities.nation.eq."Italy"',
        'cities.admin_region.eq."Lazio"',
        'cities.zone.eq."Centro"',
      ],
      regionIds: [REGION_ID],
    },
    searchTerm: 'Acme',
  });
  assert.ok(filter);
  const client = new PostgrestClient('http://localhost');
  const query = client.from('sponsors').select('id').or(filter);
  const ors = queryUrl(query).searchParams.getAll('or');
  assert.equal(ors.length, 1);
  const expression = ors[0] ?? '';
  assert.match(expression, /^\(and\(/);
  assert.match(expression, /city_id\.not\.is\.null/);
  assert.match(expression, /city_id\.eq\."city-1"/);
  assert.match(expression, new RegExp(`region_id\\.eq\\."${REGION_ID}"`));
  assert.match(expression, /cities\.not\.is\.null/);
  assert.doesNotMatch(expression, /cities\.continent\.eq/);
  assert.match(expression, /region_id\.in\.\(/);
  assert.match(expression, /company_name\.ilike/);
  const shaped = client
    .from('sponsors')
    .select('id')
    .eq('cities.continent', 'Europe')
    .eq('cities.nation', 'Italy')
    .eq('cities.admin_region', 'Lazio')
    .eq('cities.zone', 'Centro')
    .or(filter);
  const params = queryUrl(shaped).searchParams;
  assert.equal(params.get('cities.continent'), 'eq.Europe');
  assert.equal(params.get('cities.nation'), 'eq.Italy');
  assert.equal(params.get('cities.admin_region'), 'eq.Lazio');
  assert.equal(params.get('cities.zone'), 'eq.Centro');
  assert.equal(params.getAll('or').length, 1);
});

test('il filtro sul tipo di piano usa il join interno documentato', () => {
  const select = selectFilteringPlanType(
    'id,pricing_versions!pricing_version_id(price,plans:plan_id(name,type))',
    true,
  );
  assert.match(select, /pricing_versions!pricing_version_id!inner\(/);
  assert.match(select, /plans:plan_id!inner\(name,type\)/);
  const client = new PostgrestClient('http://localhost');
  const params = queryUrl(
    client.from('sponsors').select(select).eq('pricing_versions.plans.type', 'LOCAL_ACTIVITY'),
  ).searchParams;
  assert.equal(params.get('pricing_versions.plans.type'), 'eq.LOCAL_ACTIVITY');
  assert.equal(
    selectFilteringPlanType(
      'id,pricing_versions!pricing_version_id(price,plans:plan_id(name,type))',
      false,
    ).includes('!inner'),
    false,
  );
});

test('il Gold con city_id nullo resta selezionabile tramite region_id', () => {
  const filter = buildSponsorContractFilter({
    requireLinkedTerritory: true,
    city: { cityId: 'city-1', regionId: REGION_ID },
  });
  assert.match(filter ?? '', /or\(city_id\.eq\."city-1",region_id\.eq\."/);
  assert.match(filter ?? '', /region_id\.not\.is\.null/);
});

test('la geografia di uno sponsor scollegato non usa region_id', () => {
  const filter = buildSponsorContractFilter({
    requireLinkedTerritory: false,
    geography: {
      prefix: 'last_city',
      clauses: ['last_city.continent.eq."Europe"'],
      regionIds: [REGION_ID],
    },
  });
  assert.equal(filter?.includes('region_id'), false);
  assert.match(filter ?? '', /last_city\.not\.is\.null/);
  assert.doesNotMatch(filter ?? '', /last_city\.continent\.eq/);
});

test('la ricerca tratta come letterali percentuale, underscore, backslash, virgolette, virgole e parentesi', () => {
  assert.equal(quoteIlikeContains('100%'), '"%100\\\\%%"');
  assert.equal(quoteIlikeContains('a_b'), '"%a\\\\_b%"');
  assert.equal(quoteIlikeContains('a\\b'), '"%a\\\\\\\\b%"');
  assert.equal(quoteIlikeContains('a"b'), '"%a\\"b%"');
  assert.equal(quoteIlikeContains('a,b'), '"%a,b%"');
  assert.equal(quoteIlikeContains('a(b)'), '"%a(b)%"');
  assert.throws(() => quoteIlikeContains('a\nb'), /non utilizzabile/);
});

test('la paginazione oltre 1000 righe non perde né duplica, anche con created_at uguale', async () => {
  const rows = Array.from({ length: 1001 }, (_, index) => ({
    id: `id-${String(index).padStart(4, '0')}`,
    date:
      index === 4 || index === 900
        ? '2026-01-01T00:00:00.000Z'
        : `2026-03-01T00:00:${String(index % 60).padStart(2, '0')}.000Z`,
  }));
  const read = await readCompleteById(async (afterId) => {
    const start = afterId === null ? 0 : rows.findIndex((row) => row.id === afterId) + 1;
    return rows.slice(start, start + 1000);
  });
  assert.equal(read.length, 1001);
  assert.equal(new Set(read.map((row) => row.id)).size, 1001);
  const tied = [...read]
    .sort(comparePartnerHistory)
    .filter((row) => row.date === '2026-01-01T00:00:00.000Z');
  assert.deepEqual(
    tied.map((row) => row.id),
    ['id-0900', 'id-0004'],
  );
});

test('un cursore fermo non viene restituito come lettura completa', async () => {
  await assert.rejects(() => readCompleteById(async () => [{ id: 'same' }]), /cursore non avanza/);
});
