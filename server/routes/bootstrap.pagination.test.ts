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

const keyOf = (row: { key: string }): string | null =>
  typeof row.key === 'string' && row.key.length > 0 ? row.key : null;

test('una risposta nulla o un cursore vuoto interrompono la lettura', async () => {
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
});

test('auth_welcome prima di Card resta una lettura completa', async () => {
  const ordered = ['auth_welcome', 'Card'];
  const read = await readAllByCursor(
    'Messaggi',
    async (afterKey) => {
      const start = afterKey === null ? 0 : ordered.indexOf(afterKey) + 1;
      return { data: ordered.slice(start).map((key) => ({ key })), error: null };
    },
    keyOf,
  );
  assert.deepEqual(
    read.map((row) => row.key),
    ordered,
  );
});

test('la paginazione attraversa un confine che JavaScript ordinerebbe al contrario', async () => {
  const ordered = Array.from({ length: 1001 }, (_, index) => {
    if (index === 999) return 'auth_welcome';
    if (index === 1000) return 'Card';
    return `m${String(index).padStart(4, '0')}`;
  });
  const read = await readAllByCursor(
    'Messaggi',
    async (afterKey) => {
      const start = afterKey === null ? 0 : ordered.indexOf(afterKey) + 1;
      return {
        data: ordered.slice(start, start + 1000).map((key) => ({ key })),
        error: null,
      };
    },
    keyOf,
  );
  const keys = read.map((row) => row.key);
  assert.equal(keys.length, 1001);
  assert.deepEqual(keys, ordered);
  assert.equal(keys[999], 'auth_welcome');
  assert.equal(keys[1000], 'Card');
  assert.equal(new Set(keys).size, 1001);
});

test('un dataset vuoto termina senza righe', async () => {
  const read = await readAllByCursor(
    'Messaggi',
    async () => ({ data: [], error: null }),
    () => null,
  );
  assert.deepEqual(read, []);
});

test('una chiave duplicata non restituisce un elenco parziale', async () => {
  await assert.rejects(
    () =>
      readAllByCursor(
        'Messaggi',
        async (afterKey) => {
          if (afterKey !== null) return { data: [], error: null };
          return { data: [{ key: 'auth_welcome' }, { key: 'auth_welcome' }], error: null };
        },
        keyOf,
      ),
    /lettura incompleta/,
  );
  await assert.rejects(
    () =>
      readAllByCursor(
        'Messaggi',
        async (afterKey) => ({
          data: afterKey === null ? [{ key: 'Card' }] : [{ key: 'Card' }],
          error: null,
        }),
        keyOf,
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
