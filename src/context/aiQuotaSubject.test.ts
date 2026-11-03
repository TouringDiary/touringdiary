import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aiQuotaSubjectId, readAiQuota } from './aiQuotaSubject';

test('l ospite non interroga la quota', () => {
  assert.equal(aiQuotaSubjectId({ id: 'guest', role: 'guest' }), null);
  assert.equal(aiQuotaSubjectId(null), null);
  assert.equal(aiQuotaSubjectId(undefined), null);
});

test('un account autenticato usa il proprio id', () => {
  assert.equal(aiQuotaSubjectId({ id: 'user-1', role: 'user' }), 'user-1');
});

test('lo stesso id con un altro oggetto resta lo stesso soggetto', () => {
  const first = aiQuotaSubjectId({ id: 'user-1', role: 'user' });
  const renamed = aiQuotaSubjectId({ id: 'user-1', role: 'user' });
  assert.equal(first, renamed);
});

test('un id vuoto non diventa soggetto della quota', () => {
  assert.equal(aiQuotaSubjectId({ id: '   ', role: 'user' }), null);
});

const quotaPayload = {
  flash_remaining: 3,
  pro_remaining: 1,
  flash_limit: 10,
  pro_limit: 2,
  has_active_subscription: true,
  admin_extra_quota: 0,
  total_remaining: 4,
};

test('la quota accettata ha i numeri finiti della funzione SQL', () => {
  assert.deepEqual(readAiQuota(quotaPayload), quotaPayload);
});

test('una quota incompleta, infinita o testuale viene rifiutata', () => {
  assert.equal(readAiQuota(null), null);
  assert.equal(readAiQuota([]), null);
  assert.equal(readAiQuota({ ...quotaPayload, flash_remaining: '3' }), null);
  assert.equal(readAiQuota({ ...quotaPayload, pro_remaining: Number.POSITIVE_INFINITY }), null);
  assert.equal(readAiQuota({ ...quotaPayload, has_active_subscription: 1 }), null);
  assert.equal(
    readAiQuota({
      flash_remaining: 3,
      pro_remaining: 1,
      flash_limit: 10,
      pro_limit: 2,
      has_active_subscription: false,
      admin_extra_quota: 0,
    })?.flash_remaining,
    3,
  );
});
