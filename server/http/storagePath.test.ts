import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSafeStoragePath } from './storagePath';

test('accetta un percorso relativo e rifiuta risalite e percorsi malformati', () => {
  assert.equal(isSafeStoragePath('poi/photo-1/report.jpg'), true);
  assert.equal(isSafeStoragePath('../secret.png'), false);
  assert.equal(isSafeStoragePath('poi/%2e%2e/secret.png'), false);
  assert.equal(isSafeStoragePath('/absolute.png'), false);
  assert.equal(isSafeStoragePath('poi//photo.png'), false);
  assert.equal(isSafeStoragePath('poi\\photo.png'), false);
});
