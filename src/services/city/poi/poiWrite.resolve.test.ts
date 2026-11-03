import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { PointOfInterest } from '../../../types/models/City';

type LookupRow = { id: string } | null;
type LookupResult = {
  data: LookupRow;
  error: { message: string } | null;
};

const lookup = {
  selectCount: 0,
  rpcCount: 0,
  lastEqId: '',
  result: { data: null, error: null } as LookupResult,
};

function resetLookup(result: LookupResult = { data: null, error: null }) {
  lookup.selectCount = 0;
  lookup.rpcCount = 0;
  lookup.lastEqId = '';
  lookup.result = result;
}

const supabase = {
  from(table: string) {
    assert.equal(table, 'pois');
    return {
      select(columns: string) {
        assert.equal(columns, 'id');
        return {
          eq(column: string, value: string) {
            assert.equal(column, 'id');
            lookup.lastEqId = value;
            return {
              maybeSingle() {
                lookup.selectCount += 1;
                return Promise.resolve(lookup.result);
              },
            };
          },
        };
      },
    };
  },
  rpc() {
    lookup.rpcCount += 1;
    return Promise.resolve({ data: null, error: null });
  },
};

mock.module('../../supabaseClient', {
  namedExports: { supabase },
});

const { resolvePersistedPoiId, saveSinglePoi } = await import('./poiWrite.ts');

function assertNewPoiId(value: string, previous: string) {
  assert.notEqual(value, previous);
  assert.match(value, /^poi_\d+_[a-z0-9]+$/);
}

test('un id canonico non esegue la SELECT e resta invariato', async () => {
  resetLookup();
  const resolved = await resolvePersistedPoiId('poi_1710000000000_ab12c');
  assert.equal(resolved, 'poi_1710000000000_ab12c');
  assert.equal(lookup.selectCount, 0);
});

test('un draft già presente non viene sostituito', async () => {
  resetLookup({ data: { id: 'draft_presente' }, error: null });
  const resolved = await resolvePersistedPoiId('draft_presente');
  assert.equal(resolved, 'draft_presente');
  assert.equal(lookup.selectCount, 1);
  assert.equal(lookup.lastEqId, 'draft_presente');
});

test('un draft assente riceve un id nuovo', async () => {
  resetLookup({ data: null, error: null });
  const resolved = await resolvePersistedPoiId('draft_assente');
  assertNewPoiId(resolved, 'draft_assente');
  assert.equal(lookup.selectCount, 1);
});

test('un temp già presente non viene sostituito', async () => {
  resetLookup({ data: { id: 'temp_presente' }, error: null });
  const resolved = await resolvePersistedPoiId('temp_presente');
  assert.equal(resolved, 'temp_presente');
  assert.equal(lookup.selectCount, 1);
});

test('audit e top_tier assenti ricevono un id nuovo', async () => {
  resetLookup({ data: null, error: null });
  const auditId = await resolvePersistedPoiId('audit_assente');
  assertNewPoiId(auditId, 'audit_assente');
  resetLookup({ data: null, error: null });
  const topTierId = await resolvePersistedPoiId('top_tier_assente');
  assertNewPoiId(topTierId, 'top_tier_assente');
  assert.notEqual(auditId, topTierId);
});

test('un id assente o vuoto riceve un id nuovo senza SELECT', async () => {
  resetLookup();
  const missing = await resolvePersistedPoiId(undefined);
  assert.match(missing, /^poi_\d+_[a-z0-9]+$/);
  assert.equal(lookup.selectCount, 0);

  resetLookup();
  const blank = await resolvePersistedPoiId('   ');
  assert.match(blank, /^poi_\d+_[a-z0-9]+$/);
  assert.notEqual(blank, missing);
  assert.equal(lookup.selectCount, 0);
});

test('un errore della SELECT interrompe il salvataggio prima della RPC', async () => {
  resetLookup({ data: null, error: { message: 'connessione rifiutata' } });
  const poi: PointOfInterest = {
    id: 'draft_errore',
    name: 'Prova',
    description: '',
    category: 'monument',
  };
  await assert.rejects(
    saveSinglePoi(poi, 'city_1'),
    /Verifica id POI non riuscita: connessione rifiutata/,
  );
  assert.equal(lookup.rpcCount, 0);
  assert.equal(lookup.selectCount, 1);
});

test('una riga con id diverso non viene adottata', async () => {
  resetLookup({ data: { id: 'poi_altro' }, error: null });
  const resolved = await resolvePersistedPoiId('draft_non_coincidente');
  assertNewPoiId(resolved, 'draft_non_coincidente');
  assert.notEqual(resolved, 'poi_altro');
});
