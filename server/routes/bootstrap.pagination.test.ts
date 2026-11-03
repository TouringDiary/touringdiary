import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

mock.module('../supabaseAdmin.ts', {
  namedExports: {
    supabaseAdmin: null,
    supabaseClient: {},
  },
});

const { compareCityManifest, readAllByCursor } = await import('./bootstrap.routes');

test('il manifest conserva l ordinamento per aggiornamento e risolve le parità', () => {
  const rows = [
    { city_id: 'b', updated_at: '2026-01-01T00:00:00.000Z' },
    { city_id: 'a', updated_at: '2026-01-02T00:00:00.000Z' },
    { city_id: 'c', updated_at: null },
    { city_id: 'd', updated_at: '2026-01-02T00:00:00.000Z' },
  ];
  rows.sort(compareCityManifest);
  assert.deepEqual(
    rows.map((row) => row.city_id),
    ['c', 'a', 'd', 'b'],
  );
});

test('la lettura bootstrap oltre 1000 righe è completa e senza duplicati', async () => {
  const rows = Array.from({ length: 1001 }, (_, index) => ({
    id: `id-${String(index).padStart(4, '0')}`,
    company_name: 'Acme',
  }));
  const read = await readAllByCursor(
    'Sponsor',
    async (afterId) => {
      const start = afterId === null ? 0 : rows.findIndex((row) => row.id === afterId) + 1;
      return { data: rows.slice(start, start + 1000), error: null };
    },
    (row) => (typeof row === 'object' && row !== null && 'id' in row ? String(row.id) : null),
  );
  assert.equal(read.length, 1001);
  assert.equal(new Set(read.map((row) => Reflect.get(row, 'id'))).size, 1001);
});

test('una risposta nulla, un cursore vuoto o un cursore non crescente interrompono la lettura', async () => {
  await assert.rejects(
    () =>
      readAllByCursor(
        'Sponsor',
        async () => ({ data: null, error: null }),
        () => 'id-1',
      ),
    /risposta non valida/,
  );
  await assert.rejects(
    () =>
      readAllByCursor(
        'Sponsor',
        async () => ({ data: [{ id: '' }, { id: 'b' }], error: null }),
        (row) => (typeof row === 'object' && row !== null && 'id' in row ? String(row.id) : null),
      ),
    /lettura incompleta/,
  );
  await assert.rejects(
    () =>
      readAllByCursor(
        'Sponsor',
        async () => ({ data: [{ id: 'b' }, { id: 'a' }], error: null }),
        (row) => (typeof row === 'object' && row !== null && 'id' in row ? String(row.id) : null),
      ),
    /lettura incompleta/,
  );
});

test('un cursore fermo non produce un elenco parziale', async () => {
  await assert.rejects(
    () =>
      readAllByCursor(
        'Sponsor',
        async () => ({ data: [{ id: 'same' }], error: null }),
        (row) => (typeof row === 'object' && row !== null && 'id' in row ? String(row.id) : null),
      ),
    /lettura incompleta/,
  );
});
