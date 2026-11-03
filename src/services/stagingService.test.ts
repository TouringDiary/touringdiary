import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mock, test } from 'node:test';

const supabaseCalls: string[] = [];
const supabaseResponses: Array<{
  data: unknown;
  error: { message: string } | null;
  count?: number | null;
}> = [];
const capturedIn: string[][] = [];

type RatingMode =
  | {
      kind: 'immediate';
      seen: string[];
      failIds: ReadonlySet<string>;
    }
  | {
      kind: 'gated';
      seen: string[];
      releases: Array<() => void>;
      inFlight: number;
      maxInFlight: number;
    };

let ratingMode: RatingMode | null = null;
let inFlightMode: {
  releases: Array<() => void>;
  inFlight: number;
  maxInFlight: number;
} | null = null;

function stagingQuery(result: {
  data: unknown;
  error: { message: string } | null;
  count?: number | null;
}) {
  const chain = Object.assign(Promise.resolve(result), {
    select() {
      return chain;
    },
    eq(_column: string, value: string) {
      const mode = ratingMode;
      if (mode?.kind === 'immediate') {
        mode.seen.push(value);
        return Promise.resolve({
          error: mode.failIds.has(value) ? { message: 'scrittura rifiutata' } : null,
        });
      }
      if (mode?.kind === 'gated') {
        mode.seen.push(value);
        mode.inFlight += 1;
        mode.maxInFlight = Math.max(mode.maxInFlight, mode.inFlight);
        return new Promise<{ error: null }>((resolve) => {
          mode.releases.push(() => {
            mode.inFlight -= 1;
            resolve({ error: null });
          });
        });
      }
      return chain;
    },
    in(_column: string, ids: string[]) {
      capturedIn.push([...ids]);
      const payload = {
        data: ids.map((id) => ({ id })),
        error: null,
      };
      const mode = inFlightMode;
      if (!mode) return Promise.resolve(payload);
      mode.inFlight += 1;
      mode.maxInFlight = Math.max(mode.maxInFlight, mode.inFlight);
      return new Promise<typeof payload>((resolve) => {
        mode.releases.push(() => {
          mode.inFlight -= 1;
          resolve(payload);
        });
      });
    },
    order() {
      return chain;
    },
    limit() {
      return chain;
    },
    gt() {
      return chain;
    },
    range() {
      return chain;
    },
    update() {
      return chain;
    },
    delete() {
      supabaseCalls.push('delete');
      return chain;
    },
  });
  return chain;
}

const stagingSupabase = {
  marker: 'staging-test-mock',
  from(table: string) {
    supabaseCalls.push(table);
    return stagingQuery(supabaseResponses.shift() ?? { data: [], error: null });
  },
};

mock.module('./supabaseClient.ts', {
  namedExports: {
    supabase: stagingSupabase,
    isSupabaseConfigured: () => false,
  },
});

mock.module('./ai/generators/poiGenerator.ts', {
  namedExports: {
    enrichStagingPoi: async () => {
      throw new Error('arricchimento non usato dal test');
    },
  },
});

const {
  buildPoiIdFromOsmId,
  clearCityStaging,
  deduplicateStagingData,
  escapePostgrestIlike,
  getStagingItemsByIds,
  getStagingPois,
  saveStagingBatch,
  readPagesUntilEmpty,
  resolveReclaimSourceCity,
  stagingDuplicateIds,
  updateStagingAiRatings,
} = await import('./stagingService.ts');

test('i mock intercettano gli stessi moduli importati da stagingService', async () => {
  const client = await import('./supabaseClient.ts');
  const clientFromServiceSpecifier = await import('./supabaseClient');
  assert.equal(client.supabase, stagingSupabase);
  assert.equal(clientFromServiceSpecifier.supabase, stagingSupabase);
  assert.equal(client.isSupabaseConfigured(), false);
  const generator = await import('./ai/generators/poiGenerator.ts');
  const generatorFromServiceSpecifier = await import('./ai/generators/poiGenerator');
  await assert.rejects(
    () => generator.enrichStagingPoi('poi', 'city', null),
    /arricchimento non usato dal test/,
  );
  await assert.rejects(
    () => generatorFromServiceSpecifier.enrichStagingPoi('poi', 'city', null),
    /arricchimento non usato dal test/,
  );
});

function legacyBuildPoiIdFromOsmId(osmId: string): string {
  const trimmed = osmId.trim();
  const encoded = trimmed.replace(/[^A-Za-z0-9_-]/g, (ch) => {
    const code = ch.codePointAt(0);
    return code === undefined ? '_' : `_x${code.toString(16)}x_`;
  });
  const id = `osm_${encoded}`;
  if (id.length <= 200) return id;
  let hash = 0;
  for (let index = 0; index < trimmed.length; index += 1) {
    hash = (hash * 31 + trimmed.charCodeAt(index)) >>> 0;
  }
  return `osm_h_${hash.toString(16)}_${encoded.slice(0, 120)}`;
}

test('il formato attuale degli ID POI è stabile e non prova gli ID già persistiti', () => {
  assert.equal(buildPoiIdFromOsmId('node/42'), 'osm_node_x2fx_42');
  assert.equal(buildPoiIdFromOsmId('/'), 'osm__x2fx_');
  assert.notEqual(buildPoiIdFromOsmId('/'), buildPoiIdFromOsmId('_x2fx_'));
  assert.equal(buildPoiIdFromOsmId('_x2fx_'), 'osm__x5fx_x2fx_');
  assert.notEqual(buildPoiIdFromOsmId(' node/42'), buildPoiIdFromOsmId('node/42'));
  assert.notEqual(buildPoiIdFromOsmId('node/42 '), buildPoiIdFromOsmId('node/42'));
  assert.equal(buildPoiIdFromOsmId('node/42'), buildPoiIdFromOsmId('node/42'));

  const longId = `way/${'x'.repeat(300)}`;
  const spaced = ` ${longId}`;
  assert.equal(buildPoiIdFromOsmId(longId), buildPoiIdFromOsmId(longId));
  assert.notEqual(buildPoiIdFromOsmId(longId), buildPoiIdFromOsmId(spaced));
  assert.match(buildPoiIdFromOsmId(longId), /^osm_h_[0-9a-f]{64}_/);
  assert.ok(buildPoiIdFromOsmId(longId).length <= 200);

  const unicode = `way/${'à'.repeat(40)}/${'x'.repeat(220)}`;
  const adjacent = `way/${'à'.repeat(40)}/${'x'.repeat(219)}y`;
  const unicodeId = buildPoiIdFromOsmId(unicode);
  const digest = createHash('sha256').update(unicode, 'utf8').digest('hex');
  assert.ok(unicodeId.startsWith(`osm_h_${digest}_`));
  assert.ok(unicodeId.length <= 200);
  assert.notEqual(unicodeId, buildPoiIdFromOsmId(adjacent));
  assert.notEqual(buildPoiIdFromOsmId('a//b'), buildPoiIdFromOsmId('a/b'));
  assert.notEqual(buildPoiIdFromOsmId('node/à'), buildPoiIdFromOsmId('node/a'));
  assert.equal(buildPoiIdFromOsmId('node/_x2fx_42'), buildPoiIdFromOsmId('node/_x2fx_42'));

  assert.equal(buildPoiIdFromOsmId('node/42'), legacyBuildPoiIdFromOsmId('node/42'));
  assert.equal(buildPoiIdFromOsmId('node/à'), legacyBuildPoiIdFromOsmId('node/à'));
  assert.notEqual(buildPoiIdFromOsmId(' node/42'), legacyBuildPoiIdFromOsmId(' node/42'));
  assert.equal(buildPoiIdFromOsmId('/'), legacyBuildPoiIdFromOsmId('/'));
  assert.equal(legacyBuildPoiIdFromOsmId('/'), legacyBuildPoiIdFromOsmId('_x2fx_'));
  assert.notEqual(buildPoiIdFromOsmId('_x2fx_'), legacyBuildPoiIdFromOsmId('_x2fx_'));
  const historicalLong = legacyBuildPoiIdFromOsmId(longId);
  assert.match(historicalLong, /^osm_h_[0-9a-f]{1,8}_/);
  assert.notEqual(buildPoiIdFromOsmId(longId), historicalLong);
});

test('la codifica OSM distingue gli escape annidati e le sequenze letterali prodotte', () => {
  const idOf = (value: string) => buildPoiIdFromOsmId(value);
  const slashEscape = idOf('_x2fx_');
  assert.equal(slashEscape, 'osm__x5fx_x2fx_');
  assert.notEqual(idOf('_x2fx_'), idOf('_x5fx_x2fx_'));
  assert.notEqual(idOf('_x2fx_'), idOf('_x5fx/'));
  assert.notEqual(idOf('_x2fx/'), idOf('/x2fx_'));
  assert.notEqual(idOf('_x20x_'), idOf('_x5fx '));
  assert.notEqual(idOf(' '), idOf('_x20x_'));

  const nested = ['_x5fx_', '_x5fx__x5fx_', '_x5fx_x5fx_', '_x5fx_x5fx_x5fx_', '_x5fx_x2fx__x5fx_'];
  const consecutive = ['/', '//', '///', '/_/', '_x2fx_/_x2fx_/', '_x2fx__x2fx_', '_x5fx__x5fx_'];
  const ascii = ['Abc-09_', 'node_42', 'x2fx', '_x2x', '_x02fx/', '_x61x/'];
  const bmp = ['à', 'node/à', '€', 'ÿ', String.fromCharCode(0), String.fromCharCode(0x100)];
  const beyondBmp = ['😀', '😁', 'node/😀', '😀😀', 'a😀b'];
  const repeated = ['_x2fx_'.repeat(2), '_x2fx_'.repeat(3), '_x5fx_'.repeat(2), '_x5fx_'.repeat(4)];
  const samples = [
    ...nested,
    ...consecutive,
    ...ascii,
    ...bmp,
    ...beyondBmp,
    ...repeated,
    'node/42',
    '/',
    '_x2fx_',
    '_x5fx_x2fx_',
    '_x5fx/',
    '_x2fx/',
    '/x2fx_',
  ];
  const seen = new Map<string, string>();
  for (const sample of samples) {
    const id = idOf(sample);
    const previous = seen.get(id);
    if (previous === sample) continue;
    assert.equal(
      previous,
      undefined,
      `${JSON.stringify(sample)} e ${JSON.stringify(previous)} → ${id}`,
    );
    seen.set(id, sample);
    assert.equal(idOf(sample), id);
    if (!id.startsWith('osm_h_')) {
      const body = id.slice('osm_'.length);
      if (body !== sample) assert.notEqual(idOf(body), id);
    }
  }

  const alphabet = ['_', 'x', '2', '5', 'f', '0', '/', 'a'];
  const generated: string[] = [''];
  for (let length = 1; length <= 5; length += 1) {
    const next: string[] = [];
    for (const prefix of generated.filter((value) => value.length === length - 1)) {
      for (const char of alphabet) next.push(prefix + char);
    }
    generated.push(...next);
  }
  const enumerated = new Map<string, string>();
  for (const sample of generated) {
    const id = idOf(sample);
    const previous = enumerated.get(id);
    assert.equal(
      previous,
      undefined,
      `${JSON.stringify(sample)} e ${JSON.stringify(previous)} → ${id}`,
    );
    enumerated.set(id, sample);
  }

  const longEscape = `way/_x5fx/${'à'.repeat(80)}/${'x'.repeat(180)}`;
  const longOther = `way/_x2fx_/${'à'.repeat(80)}/${'x'.repeat(180)}`;
  const longId = idOf(longEscape);
  const digest = createHash('sha256').update(longEscape, 'utf8').digest('hex');
  assert.match(longId, /^osm_h_[0-9a-f]{64}_/);
  assert.ok(longId.startsWith(`osm_h_${digest}_`));
  assert.ok(longId.length <= 200);
  assert.notEqual(longId, idOf(longOther));
  assert.equal(idOf('Abc-09_'), 'osm_Abc-09_');
  assert.equal(idOf('à'), 'osm__xe0x_');
  assert.notEqual(idOf('😀'), idOf('😁'));
  assert.notEqual(idOf('😀'), idOf(String.fromCharCode(0xd83d)));
});

test('un ID OSM lungo rifiuta le surrogate isolate prima dello SHA-256', () => {
  const ordinary = 'x'.repeat(220);
  const message = 'Identificativo OSM con surrogate Unicode isolata.';
  const rejected = [
    `${ordinary}\uD800`,
    `${ordinary}\uDC00`,
    `${'a'.repeat(110)}\uD800${'b'.repeat(110)}`,
    `${ordinary}\uD800\uD800`,
    `${ordinary}\uDE00\uD83D`,
  ];
  for (const value of rejected) {
    assert.throws(() => buildPoiIdFromOsmId(value), { message });
  }

  const valid = `${ordinary}😀`;
  const id = buildPoiIdFromOsmId(valid);
  const digest = createHash('sha256').update(valid, 'utf8').digest('hex');
  assert.match(id, /^osm_h_[0-9a-f]{64}_/);
  assert.ok(id.startsWith(`osm_h_${digest}_`));
  assert.ok(id.length <= 200);
});

test('una risposta assente non viene trattata come fine della deduplicazione', async () => {
  supabaseCalls.length = 0;
  supabaseResponses.length = 0;
  supabaseResponses.push({ data: null, error: null });
  await assert.rejects(() => deduplicateStagingData('city-1'), /risposta assente/);
  assert.equal(supabaseCalls.includes('delete'), false);
  assert.deepEqual(supabaseCalls, ['pois_staging']);
});

test('la serializzazione ilike quota i caratteri riservati e non esegue PostgREST', () => {
  assert.equal(escapePostgrestIlike('a"b'), '"%a\\"b%"');
  assert.equal(escapePostgrestIlike('a\\b'), '"%a\\\\\\\\b%"');
  assert.equal(escapePostgrestIlike('100%'), '"%100\\\\%%"');
  assert.equal(escapePostgrestIlike('a_b'), '"%a\\\\_b%"');
  assert.equal(escapePostgrestIlike('a,b'), '"%a,b%"');
  assert.equal(escapePostgrestIlike('a(b)'), '"%a(b)%"');
  assert.throws(() => escapePostgrestIlike('a\nb'), /non utilizzabile/);
});

test('la paginazione rifiuta id vuoti, duplicati e sequenze non crescenti', async () => {
  await assert.rejects(() => readPagesUntilEmpty(async () => [{ id: '' }]), /non crescente/);
  await assert.rejects(
    () => readPagesUntilEmpty(async () => [{ id: 'b' }, { id: 'a' }]),
    /non crescente/,
  );
  await assert.rejects(
    () => readPagesUntilEmpty(async () => [{ id: 'a' }, { id: 'a' }]),
    /non crescente/,
  );
  await assert.rejects(
    () =>
      readPagesUntilEmpty(async (afterId) => {
        if (afterId === null) return [{ id: 'm' }];
        if (afterId === 'm') return [{ id: 'a' }];
        return [];
      }),
    /non crescente/,
  );
});

test('il reclaim fallisce se le pagine complete contengono più città sorgenti', async () => {
  const page = Array.from({ length: 1000 }, (_, index) => ({
    id: `a${String(index).padStart(4, '0')}`,
    city_id: 'city-a',
  }));
  const extra = [{ id: 'b0000', city_id: 'city-b' }];
  let calls = 0;
  const rows = await readPagesUntilEmpty(async () => {
    calls += 1;
    if (calls === 1) return page;
    if (calls === 2) return extra;
    return [];
  });
  assert.equal(calls, 3);
  assert.equal(rows.length, 1001);
  assert.equal(resolveReclaimSourceCity(rows).status, 'ambiguous');
  assert.deepEqual(resolveReclaimSourceCity(page), { status: 'unique', cityId: 'city-a' });
  assert.equal(resolveReclaimSourceCity([]).status, 'empty');
  assert.equal(resolveReclaimSourceCity([{ city_id: null }]).status, 'missing');
});

test('updateStagingAiRatings attende al massimo quattro aggiornamenti per volta', async () => {
  const mode: Extract<RatingMode, { kind: 'gated' }> = {
    kind: 'gated',
    seen: [],
    releases: [],
    inFlight: 0,
    maxInFlight: 0,
  };
  ratingMode = mode;
  try {
    const pending = updateStagingAiRatings(
      ['1', '2', '3', '4', '5', '6'].map((id) => ({ id, rating: 'high' })),
    );
    assert.deepEqual(mode.seen, ['1', '2', '3', '4']);
    assert.equal(mode.maxInFlight, 4);
    for (const release of mode.releases.splice(0, 4)) release();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(mode.seen, ['1', '2', '3', '4', '5', '6']);
    assert.equal(mode.maxInFlight, 4);
    for (const release of mode.releases.splice(0)) release();
    await pending;
  } finally {
    for (const release of mode.releases.splice(0)) release();
    ratingMode = null;
  }
});

test('updateStagingAiRatings rileva l’errore prima del gruppo successivo', async () => {
  const mode: Extract<RatingMode, { kind: 'immediate' }> = {
    kind: 'immediate',
    seen: [],
    failIds: new Set(['2']),
  };
  ratingMode = mode;
  try {
    await assert.rejects(
      () =>
        updateStagingAiRatings([
          { id: '1', rating: 'high' },
          { id: '2', rating: 'low' },
          { id: '3', rating: 'medium' },
          { id: '4', rating: 'service' },
          { id: '5', rating: 'discard' },
        ]),
      /scrittura rifiutata/,
    );
    assert.deepEqual(mode.seen, ['1', '2', '3', '4']);
  } finally {
    ratingMode = null;
  }
});

test('getStagingItemsByIds non ripete gli identificativi duplicati', async () => {
  capturedIn.length = 0;
  const rows = await getStagingItemsByIds(['b', 'a', 'b', '']);
  assert.deepEqual(capturedIn, [['b', 'a']]);
  assert.deepEqual(
    rows.map((row) => row.id),
    ['b', 'a'],
  );
});

test('getStagingItemsByIds invia i chunk a gruppi di quattro', async () => {
  capturedIn.length = 0;
  const ids = Array.from({ length: 201 }, (_, index) => `id-${String(index).padStart(3, '0')}`);
  const mode: { releases: Array<() => void>; inFlight: number; maxInFlight: number } = {
    releases: [],
    inFlight: 0,
    maxInFlight: 0,
  };
  inFlightMode = mode;
  const pending = getStagingItemsByIds(ids);
  try {
    assert.equal(capturedIn.length, 4);
    assert.equal(mode.maxInFlight, 4);
    assert.deepEqual(capturedIn[0], ids.slice(0, 50));
    assert.deepEqual(capturedIn[3], ids.slice(150, 200));
    for (const release of mode.releases.splice(0)) release();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(capturedIn.length, 5);
    assert.deepEqual(capturedIn[4], ids.slice(200));
    assert.equal(mode.maxInFlight, 4);
    for (const release of mode.releases.splice(0)) release();
    const rows = await pending;
    assert.equal(rows.length, 201);
  } finally {
    for (const release of mode.releases.splice(0)) release();
    inFlightMode = null;
    await pending.then(
      () => undefined,
      () => undefined,
    );
  }
});

test('saveStagingBatch rifiuta un osm_id con spazi esterni e non scrive', async () => {
  supabaseCalls.length = 0;
  await assert.rejects(
    () =>
      saveStagingBatch('city-1', [
        {
          osm_id: ' node/42',
          name: 'Nome',
          raw_category: 'museum',
          coords_lat: 41,
          coords_lng: 14,
        },
      ]),
    /osm_id non utilizzabile/,
  );
  assert.deepEqual(supabaseCalls, []);
});

test('i duplicati sovrapposti non cancellano un POI solo perché condivide un vicino', () => {
  const connector = {
    id: 'a',
    osm_id: 'node/a',
    name: 'Museo Civico',
    coords_lat: 41,
    coords_lng: 14,
    raw_category: 'unknown',
    address: null,
  };
  const north = {
    id: 'm',
    osm_id: 'node/m',
    name: 'Museo Civico',
    coords_lat: 41.000135,
    coords_lng: 14,
    raw_category: 'museum',
    address: 'Via Roma 12',
  };
  const south = {
    id: 'z',
    osm_id: 'node/z',
    name: 'Museo Civico',
    coords_lat: 40.999865,
    coords_lng: 14,
    raw_category: 'museum',
    address: null,
  };
  assert.deepEqual(stagingDuplicateIds([connector, north, south]).sort(), ['a']);
  assert.deepEqual(
    stagingDuplicateIds([
      { ...north, id: 'a', address: null, raw_category: 'unknown' },
      { ...connector, id: 'm', address: 'Via Roma 12', raw_category: 'museum' },
      { ...south, id: 'z' },
    ]).sort(),
    ['a', 'z'],
  );
});

test('coordinate fuori range non diventano duplicati per il solo nome', () => {
  assert.deepEqual(
    stagingDuplicateIds([
      {
        id: 'a',
        osm_id: '',
        name: 'Museo Civico',
        coords_lat: 1000,
        coords_lng: 14,
        raw_category: 'museum',
        address: 'Via Roma 12',
      },
      {
        id: 'b',
        osm_id: '',
        name: 'Museo Civico',
        coords_lat: 1000,
        coords_lng: 14,
        raw_category: 'unknown',
        address: null,
      },
    ]),
    [],
  );
});

test('clearCityStaging non converte un conteggio assente in zero', async () => {
  supabaseResponses.length = 0;
  supabaseResponses.push({ data: null, error: null, count: null });
  await assert.rejects(() => clearCityStaging('city-1'), /conteggio assente/);
});

test('getStagingPois non converte un conteggio assente in zero', async () => {
  supabaseResponses.length = 0;
  supabaseResponses.push({ data: [], error: null, count: null });
  await assert.rejects(
    () => getStagingPois({ cityId: 'city-1', page: 1, pageSize: 50 }),
    /conteggio assente/,
  );
});
