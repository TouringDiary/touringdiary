import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

const state = {
  updates: 0,
  inserts: 0,
  lastUpdate: null as unknown,
  existing: { data: null as { id: string } | null, error: null as { message: string } | null },
  insertResult: {
    data: { id: 'city-1', updated_at: '2024-01-01T00:00:00.000Z' } as {
      id: string;
      updated_at: string;
    } | null,
    error: null as { code?: string; details?: string | null; message: string } | null,
  },
  updateResult: {
    data: { id: 'city-1', updated_at: '2024-01-01T00:00:00.000Z' } as {
      id: string;
      updated_at: string;
    } | null,
    error: null as { message: string } | null,
  },
};

mock.module('../supabaseAdmin', {
  namedExports: {
    supabaseAdmin: {
      from() {
        return {
          select() {
            return { eq: () => ({ maybeSingle: async () => state.existing }) };
          },
          insert() {
            state.inserts += 1;
            return { select: () => ({ single: async () => state.insertResult }) };
          },
          update(payload: unknown) {
            state.updates += 1;
            state.lastUpdate = payload;
            return {
              eq() {
                return {
                  select() {
                    return {
                      maybeSingle: async () => state.updateResult,
                      single: async () => state.updateResult,
                    };
                  },
                };
              },
            };
          },
        };
      },
    },
  },
});

const { persistCityDetails, patchCityManifestFields } = await import('./cityAdminService');

const stamp = '2024-01-02T00:00:00.000Z';

test('rifiuta un identificativo città assente, malformato o diverso', async () => {
  await assert.rejects(() => persistCityDetails('city-1', { name: 'Roma' }), /City ID mismatch/);
  await assert.rejects(
    () => persistCityDetails('city-1', { id: 12, name: 'Roma' }),
    /City ID mismatch/,
  );
  await assert.rejects(
    () => persistCityDetails('city-1', { id: 'other', name: 'Roma' }),
    /City ID mismatch/,
  );
  assert.equal(state.updates, 0);
});

test('un conflitto su una colonna diversa dall’id non diventa un aggiornamento', async () => {
  state.updates = 0;
  state.insertResult = {
    data: null,
    error: {
      code: '23505',
      details: 'Key (slug)=(roma) already exists.',
      message: 'duplicate key',
    },
  };
  await assert.rejects(
    () => persistCityDetails('city-1', { id: 'city-1', name: 'Roma' }),
    /City insert conflict/,
  );
  assert.equal(state.updates, 0);
});

test('il retry dopo il conflitto sull’id fallisce se non modifica una riga', async () => {
  state.updates = 0;
  state.insertResult = {
    data: null,
    error: {
      code: '23505',
      details: 'Key (id)=(city-1) already exists.',
      message: 'duplicate key',
    },
  };
  state.updateResult = { data: null, error: null };
  await assert.rejects(
    () => persistCityDetails('city-1', { id: 'city-1', name: 'Roma' }),
    /City insert conflict/,
  );
  assert.equal(state.updates, 1);
});

test('il retry dopo il conflitto sull’id aggiorna la riga con il payload validato', async () => {
  state.updates = 0;
  state.existing = { data: null, error: null };
  state.insertResult = {
    data: null,
    error: {
      code: '23505',
      details: 'Key (id)=(city-1) already exists.',
      message: 'duplicate key',
    },
  };
  state.updateResult = { data: { id: 'city-1', updated_at: stamp }, error: null };
  const result = await persistCityDetails('city-1', {
    id: 'city-1',
    name: '  Roma  ',
    status: 'published',
  });
  assert.equal(result.id, 'city-1');
  assert.equal(result.updated_at, stamp);
  assert.equal(state.updates, 1);
  assert.equal(isRecord(state.lastUpdate), true);
  if (!isRecord(state.lastUpdate)) return;
  assert.equal(state.lastUpdate.name, 'Roma');
  assert.equal(state.lastUpdate.status, 'published');
});

test('rifiuta i tipi non previsti dal contratto e normalizza il nome scritto', async () => {
  state.updates = 0;
  state.existing = { data: { id: 'city-1' }, error: null };
  const base = { id: 'city-1', name: 'Roma' };
  await assert.rejects(
    () => persistCityDetails('city-1', { ...base, coords_lat: '41.9' }),
    /Richiesta non valida/,
  );
  await assert.rejects(
    () => persistCityDetails('city-1', { ...base, is_featured: 'true' }),
    /Richiesta non valida/,
  );
  await assert.rejects(
    () => persistCityDetails('city-1', { ...base, image_status: null }),
    /Richiesta non valida/,
  );
  await assert.rejects(
    () => persistCityDetails('city-1', { ...base, image_license: 'unknown' }),
    /Richiesta non valida/,
  );
  await assert.rejects(
    () => persistCityDetails('city-1', { ...base, gallery: new Date(stamp) }),
    /Richiesta non valida/,
  );
  await assert.rejects(
    () => persistCityDetails('city-1', { ...base, status: 'archived' }),
    /Invalid city status/,
  );
  assert.equal(state.updates, 0);

  state.updateResult = { data: { id: 'city-1', updated_at: stamp }, error: null };
  await persistCityDetails('city-1', {
    ...base,
    name: '  Roma  ',
    status: 'draft',
    coords_lat: 41.9,
    is_featured: false,
    image_status: 'real',
    gallery: ['a'],
    extra: true,
  });
  assert.equal(state.updates, 1);
  assert.equal(isRecord(state.lastUpdate), true);
  if (!isRecord(state.lastUpdate)) return;
  assert.equal(state.lastUpdate.name, 'Roma');
  assert.equal(state.lastUpdate.status, 'draft');
  assert.equal(state.lastUpdate.coords_lat, 41.9);
  assert.equal(state.lastUpdate.image_status, 'real');
  assert.equal(Object.hasOwn(state.lastUpdate, 'extra'), false);

  state.updates = 0;
  await persistCityDetails('city-1', { ...base, status: null });
  assert.equal(state.updates, 1);
  assert.equal(isRecord(state.lastUpdate), true);
  if (!isRecord(state.lastUpdate)) return;
  assert.equal(Object.hasOwn(state.lastUpdate, 'status'), false);
});

test('rifiuta undefined e gli array sparsi e accetta un oggetto JSON', async () => {
  state.updates = 0;
  state.inserts = 0;
  state.existing = { data: { id: 'city-1' }, error: null };
  const base = { id: 'city-1', name: 'Roma' };
  const sparse = ['a'];
  delete sparse[0];
  await assert.rejects(
    () => persistCityDetails('city-1', { ...base, gallery: { cover: undefined } }),
    /Richiesta non valida/,
  );
  await assert.rejects(
    () => persistCityDetails('city-1', { ...base, gallery: [undefined] }),
    /Richiesta non valida/,
  );
  await assert.rejects(
    () => persistCityDetails('city-1', { ...base, ratings: sparse }),
    /Richiesta non valida/,
  );
  assert.equal(state.updates, 0);
  assert.equal(state.inserts, 0);

  state.updateResult = { data: { id: 'city-1', updated_at: stamp }, error: null };
  await persistCityDetails('city-1', {
    ...base,
    gallery: { cover: 'a', tags: ['x'] },
  });
  assert.equal(state.updates, 1);
  assert.equal(state.inserts, 0);
  assert.equal(isRecord(state.lastUpdate), true);
  if (!isRecord(state.lastUpdate) || !isRecord(state.lastUpdate.gallery)) return;
  assert.equal(state.lastUpdate.gallery.cover, 'a');
  assert.deepEqual(state.lastUpdate.gallery.tags, ['x']);
});

test('il manifest distingue zona e status omessi, null e valorizzati', async () => {
  state.updateResult = { data: { id: 'city-1', updated_at: stamp }, error: null };
  await patchCityManifestFields('city-1', { name: 'Roma', updated_at: stamp });
  assert.equal(isRecord(state.lastUpdate), true);
  if (!isRecord(state.lastUpdate)) return;
  assert.equal(Object.hasOwn(state.lastUpdate, 'zone'), false);
  assert.equal(Object.hasOwn(state.lastUpdate, 'status'), false);

  await patchCityManifestFields('city-1', {
    name: 'Roma',
    updated_at: stamp,
    zone: null,
    status: null,
  });
  if (!isRecord(state.lastUpdate)) return;
  assert.equal(state.lastUpdate.zone, null);
  assert.equal(Object.hasOwn(state.lastUpdate, 'status'), false);

  await patchCityManifestFields('city-1', {
    name: 'Roma',
    updated_at: stamp,
    zone: '  nord  ',
    status: 'needs_check',
  });
  if (!isRecord(state.lastUpdate)) return;
  assert.equal(state.lastUpdate.zone, 'nord');
  assert.equal(state.lastUpdate.status, 'needs_check');

  await assert.rejects(
    () =>
      patchCityManifestFields('city-1', { name: 'Roma', updated_at: stamp, status: 'archived' }),
    /Invalid city status/,
  );
});

test('il manifest valida nome, data, zona e status senza azzerare i campi omessi', async () => {
  state.updates = 0;
  state.updateResult = { data: { id: 'city-1', updated_at: stamp }, error: null };
  await patchCityManifestFields('city-1', { name: '  Roma  ', updated_at: stamp, status: null });
  assert.equal(isRecord(state.lastUpdate), true);
  if (!isRecord(state.lastUpdate)) return;
  assert.equal(state.lastUpdate.name, 'Roma');
  assert.equal(Object.hasOwn(state.lastUpdate, 'zone'), false);
  assert.equal(Object.hasOwn(state.lastUpdate, 'status'), false);

  state.updates = 0;
  await patchCityManifestFields('city-1', { name: 'Roma', updated_at: stamp, zone: null });
  if (!isRecord(state.lastUpdate)) return;
  assert.equal(state.lastUpdate.zone, null);

  await assert.rejects(
    () => patchCityManifestFields('city-1', { name: 'Roma', updated_at: 'non-è-una-data' }),
    /Richiesta non valida/,
  );
  await assert.rejects(
    () => patchCityManifestFields('city-1', { name: 'Roma', updated_at: stamp, zone: 4 }),
    /Richiesta non valida/,
  );
  await assert.rejects(
    () => patchCityManifestFields('city-1', { name: '   ', updated_at: stamp }),
    /City name is required/,
  );
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
