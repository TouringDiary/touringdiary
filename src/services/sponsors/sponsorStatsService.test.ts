import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

mock.module('../supabaseClient.ts', {
  namedExports: {
    supabase: {},
    isSupabaseConfigured: () => false,
  },
});

const { isContractDate } = await import('./sponsorStatsService.ts');

test('isContractDate rifiuta anno 0000, date impossibili e valori fuori formato', () => {
  assert.equal(isContractDate('0000-01-01'), false);
  assert.equal(isContractDate('0000-02-29'), false);
  assert.equal(isContractDate('0001-01-01'), true);
  assert.equal(isContractDate('0099-12-31'), true);
  assert.equal(isContractDate('2024-02-29'), true);
  assert.equal(isContractDate('2000-02-29'), true);
  assert.equal(isContractDate('1900-02-29'), false);
  assert.equal(isContractDate('2023-02-29'), false);
  assert.equal(isContractDate('2023-04-31'), false);
  assert.equal(isContractDate('2023-13-01'), false);
  assert.equal(isContractDate('2023-00-10'), false);
  assert.equal(isContractDate('2023-01-00'), false);
  assert.equal(isContractDate('2023-01-32'), false);
  assert.equal(isContractDate(''), false);
  assert.equal(isContractDate('2023-1-01'), false);
  assert.equal(isContractDate('2023-01-1'), false);
  assert.equal(isContractDate('10000-01-01'), false);
});
