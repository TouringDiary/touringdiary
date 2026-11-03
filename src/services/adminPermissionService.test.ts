import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import {
  confirmedPermissionResponse,
  parsePermissionDefaults,
  parsePermissionOverrides,
} from './adminPermissionResponse';

test('accetta predefiniti con ruolo, codice e booleano', () => {
  assert.deepEqual(
    parsePermissionDefaults({
      success: true,
      defaults: [{ role: 'user', code: 'CMT-VOT', granted: true }],
    }),
    [{ role: 'user', code: 'CMT-VOT', granted: true }],
  );
});

test('rifiuta un predefinito con granted non booleano', () => {
  assert.throws(
    () =>
      parsePermissionDefaults({
        success: true,
        defaults: [{ role: 'user', code: 'CMT-VOT', granted: 'true' }],
      }),
    /non valida/,
  );
});

test('rifiuta un ruolo fuori dalla matrice', () => {
  assert.throws(
    () =>
      parsePermissionDefaults({
        success: true,
        defaults: [{ role: 'guest', code: 'CMT-VOT', granted: true }],
      }),
    /non valida/,
  );
});

test('accetta gli override solo con un ruolo della matrice', () => {
  assert.deepEqual(
    parsePermissionOverrides({
      success: true,
      userId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      role: 'business',
      overrides: [{ code: 'ITN-PLAN-SELF', granted: false }],
    }),
    {
      role: 'business',
      overrides: [{ code: 'ITN-PLAN-SELF', granted: false }],
    },
  );
});

test('rifiuta un override malformato', () => {
  assert.throws(
    () =>
      parsePermissionOverrides({
        success: true,
        role: 'user',
        overrides: [{ code: 'CMT-VOT' }],
      }),
    /non valida/,
  );
});

test('una risposta senza success non conferma', () => {
  assert.throws(
    () => confirmedPermissionResponse({ ok: true }, 'Salvataggio non confermato.'),
    /non confermato/,
  );
});

test('un elenco valido senza success è rifiutato', () => {
  assert.throws(
    () =>
      parsePermissionDefaults({
        defaults: [{ role: 'user', code: 'CMT-VOT', granted: true }],
      }),
    /non valida/,
  );
  assert.throws(
    () =>
      parsePermissionOverrides({
        success: false,
        role: 'user',
        overrides: [],
      }),
    /non valida/,
  );
});

test('lo userId restituito deve coincidere con quello richiesto', () => {
  assert.throws(
    () =>
      parsePermissionOverrides(
        {
          success: true,
          userId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
          role: 'user',
          overrides: [],
        },
        'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      ),
    /non valida/,
  );
});

test('un corpo non oggetto non diventa un elenco', () => {
  assert.throws(() => parsePermissionDefaults(null), /non valida/);
  assert.throws(() => parsePermissionOverrides([]), /non valida/);
});

mock.module('./auth/authIdentity', {
  namedExports: {
    getOptionalAccessToken: async () => null,
  },
});

test('URL permesso: assente, vuoto, spazi e base con slash finale', async () => {
  const { resolvePermissionApiUrl } = await import('./adminPermissionService.ts');
  const path = '/api/admin/permissions/defaults';
  assert.throws(() => resolvePermissionApiUrl(undefined, path), /assente/);
  assert.equal(resolvePermissionApiUrl('', path), path);
  assert.equal(resolvePermissionApiUrl('   ', path), path);
  assert.equal(resolvePermissionApiUrl('https://api.example/', path), `https://api.example${path}`);
});

test('con import.meta.env assente il servizio non chiama fetch', async () => {
  assert.equal(import.meta.env, undefined);
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    calls.push(String(input));
    return new Response('{}', { status: 200 });
  };
  try {
    const service = await import('./adminPermissionService.ts');
    await assert.rejects(() => service.fetchRolePermissionDefaults(), /Configurazione API assente/);
    assert.equal(calls.length, 0);
  } finally {
    globalThis.fetch = original;
  }
});
