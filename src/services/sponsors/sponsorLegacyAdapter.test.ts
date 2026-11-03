import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

const supabaseCalls: string[] = [];

mock.module('../supabaseClient.ts', {
  namedExports: {
    isSupabaseConfigured: () => false,
    supabase: {
      from(table: string) {
        supabaseCalls.push(table);
        const promise = Promise.resolve({ data: [] as unknown[], error: null });
        const chain = Object.assign(promise, {
          select() {
            return chain;
          },
          eq() {
            return chain;
          },
          lte() {
            return chain;
          },
          gte() {
            return chain;
          },
          or() {
            return chain;
          },
        });
        return chain;
      },
    },
  },
});

mock.module('../poi/poiImageReadService.ts', {
  namedExports: {
    applyPoiD22PublicDisplayImages: async <T>(rows: T) => rows,
  },
});

const { getSponsorsAsync, isActivePublicSponsor, isIsoCivilDate, parsePricingVersion } =
  await import('./sponsorLegacyAdapter.ts');

const originalFetch = globalThis.fetch;
const originalWarn = console.warn;

test('una data non civile non è un contratto attivo', () => {
  assert.equal(isIsoCivilDate('2026-02-28'), true);
  assert.equal(isIsoCivilDate('0000-01-01'), true);
  assert.equal(isIsoCivilDate('0000-02-29'), true);
  assert.equal(isIsoCivilDate('0099-01-31'), true);
  assert.equal(isIsoCivilDate('0099-02-29'), false);
  assert.equal(isIsoCivilDate('1900-02-29'), false);
  assert.equal(isIsoCivilDate('2000-02-29'), true);
  assert.equal(isIsoCivilDate('2026-02-31'), false);
  assert.equal(isIsoCivilDate('2026-13-01'), false);
  assert.equal(isIsoCivilDate('02-28-2026'), false);
  assert.equal(isActivePublicSponsor('approved', '2026-02-31', '2026-12-31', '2026-11-02'), false);
  assert.equal(isActivePublicSponsor('approved', null, '2026-12-31', '2026-11-02'), false);
  assert.equal(isActivePublicSponsor('approved', '2026-01-01', null, '2026-11-02'), false);
  assert.equal(isActivePublicSponsor('approved', '2026-01-01', '2026-12-31', '2026-11-02'), true);
});

test('price è accettato solo se nullo o numero finito', () => {
  assert.equal(parsePricingVersion({ price: null })?.price, null);
  assert.equal(parsePricingVersion({ price: 12 })?.price, 12);
  assert.equal(parsePricingVersion({ price: 0 })?.price, 0);
  assert.equal(parsePricingVersion({})?.price, undefined);
  assert.equal(parsePricingVersion({ price: Number.NaN }), null);
  assert.equal(parsePricingVersion({ price: Number.POSITIVE_INFINITY }), null);
  assert.equal(parsePricingVersion({ price: '12' }), null);
});

test('un payload HTTP 200 non conforme non diventa un elenco vuoto', async () => {
  const warnings: string[] = [];
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map((part) => String(part)).join(' '));
  };
  supabaseCalls.length = 0;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ success: true, note: 'payload-non-conforme' }), { status: 200 });
  try {
    const rows = await getSponsorsAsync();
    assert.deepEqual(rows, []);
    assert.deepEqual(supabaseCalls, ['sponsors']);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0] ?? '', /payload non conforme/);
    assert.equal((warnings[0] ?? '').includes('payload-non-conforme'), false);
  } finally {
    console.warn = originalWarn;
    globalThis.fetch = originalFetch;
  }
});

test('una risposta HTTP non OK viene registrata senza il corpo e il fallback resta attivo', async () => {
  const warnings: string[] = [];
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map((part) => String(part)).join(' '));
  };
  supabaseCalls.length = 0;
  globalThis.fetch = async () => new Response('segreto-non-loggare', { status: 503 });
  try {
    const rows = await getSponsorsAsync();
    assert.deepEqual(rows, []);
    assert.deepEqual(supabaseCalls, ['sponsors']);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0] ?? '', /HTTP 503/);
    assert.equal((warnings[0] ?? '').includes('segreto-non-loggare'), false);
  } finally {
    console.warn = originalWarn;
    globalThis.fetch = originalFetch;
  }
});
