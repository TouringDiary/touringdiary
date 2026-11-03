import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { PLAN_TYPES } from '../../constants/planTypes';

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

const { dedupeById } = await import('./sponsorRegionalVisibility.ts');
const {
  collectIncreasingPages,
  onlyRegionalActivity,
  parseBulkExtendRpcResult,
  regionalVitrineSelect,
  sponsorInBatches,
} = await import('./sponsorContractsService.ts');

test('la select regionale usa il join interno sul piano', () => {
  const select = regionalVitrineSelect();
  assert.match(select, /pricing_versions!pricing_version_id!inner\(/);
  assert.match(select, /plans:plan_id!inner\(name,type\)/);
  assert.equal(select.includes('pricing_versions!pricing_version_id(price'), false);
});

test('un piano locale o assente non è classificato come Gold', () => {
  const rows = onlyRegionalActivity([
    { id: 'gold', pricing_versions: { plans: { type: PLAN_TYPES.REGIONAL_ACTIVITY } } },
    { id: 'local', pricing_versions: { plans: { type: PLAN_TYPES.LOCAL_ACTIVITY } } },
    { id: 'missing', pricing_versions: null },
    { id: 'empty' },
  ]);
  assert.deepEqual(
    rows.map((row) => row.id),
    ['gold'],
  );
});

test('la paginazione sponsor rifiuta pagine vuote solo come termine e non accetta cursori incoerenti', async () => {
  const rows = Array.from({ length: 1001 }, (_, index) => ({
    id: `id-${String(index).padStart(4, '0')}`,
  }));
  const read = await collectIncreasingPages(async (afterId) => {
    const start = afterId === null ? 0 : rows.findIndex((row) => row.id === afterId) + 1;
    return rows.slice(start, start + 1000);
  });
  assert.equal(read.length, 1001);
  await assert.rejects(
    () => collectIncreasingPages(async () => [{ id: 'b' }, { id: 'b' }]),
    /incompleta/,
  );
  await assert.rejects(
    () => collectIncreasingPages(async () => [{ id: 'b' }, { id: 'a' }]),
    /incompleta/,
  );
  const stopped = await collectIncreasingPages(async (afterId) =>
    afterId === null ? [{ id: 'a' }] : [],
  );
  assert.deepEqual(
    stopped.map((row) => row.id),
    ['a'],
  );
});

test('i batch coprono gli identificativi duplicati e la deduplica non perde righe distinte', () => {
  const values = ['c', 'a', 'b', 'a', ...Array.from({ length: 90 }, (_, index) => `n-${index}`)];
  const batches = sponsorInBatches(values);
  const flat = batches.flat();
  assert.deepEqual(flat, [...new Set(values)].sort());
  assert.ok(batches.every((batch) => batch.length > 0 && batch.length <= 80));
  const firstDuplicate = { id: '2', batch: 'first' };
  const merged = dedupeById([
    { id: '1', batch: 'first' },
    firstDuplicate,
    { id: '2', batch: 'second' },
    { id: '3', batch: 'second' },
  ]);
  assert.deepEqual(
    merged.map((row) => row.id),
    ['1', '2', '3'],
  );
  assert.equal(new Set(merged.map((row) => row.id)).size, merged.length);
  assert.equal(merged[1], firstDuplicate);
});

test('una risposta RPC anomala non diventa un conteggio zero', () => {
  assert.deepEqual(parseBulkExtendRpcResult({ count: 2, skipped: 0 }), { count: 2, skipped: 0 });
  assert.throws(() => parseBulkExtendRpcResult(null), /non valida/);
  assert.throws(() => parseBulkExtendRpcResult([]), /non valida/);
  assert.throws(() => parseBulkExtendRpcResult({ count: 1 }), /non valida/);
  assert.throws(() => parseBulkExtendRpcResult({ count: 1.5, skipped: 0 }), /non valida/);
  assert.throws(() => parseBulkExtendRpcResult({ count: -1, skipped: 0 }), /non valida/);
  assert.throws(() => parseBulkExtendRpcResult({ count: '1', skipped: 0 }), /non valida/);
});
