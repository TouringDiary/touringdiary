import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyLevelUpTransition, resolveSessionProfile } from './sessionProfile';

test('profilo presente apre l account', () => {
  assert.equal(
    resolveSessionProfile({
      sessionUserId: 'user-1',
      profileId: 'user-1',
      syncedUserId: null,
    }),
    'ready',
  );
});

test('profilo assente con sessione non finge il login', () => {
  assert.equal(
    resolveSessionProfile({
      sessionUserId: 'user-1',
      profileId: null,
      syncedUserId: null,
    }),
    'unavailable',
  );
});

test('una lettura fallita arriva già come profilo nullo e non apre l account', () => {
  assert.equal(
    resolveSessionProfile({
      sessionUserId: 'user-1',
      profileId: null,
      syncedUserId: null,
    }),
    'unavailable',
  );
});

test('un null successivo non cancella il profilo già sincronizzato', () => {
  assert.equal(
    resolveSessionProfile({
      sessionUserId: 'user-1',
      profileId: null,
      syncedUserId: 'user-1',
    }),
    'keep',
  );
});

test('senza sessione si resta ospiti', () => {
  assert.equal(
    resolveSessionProfile({
      sessionUserId: null,
      profileId: null,
      syncedUserId: 'user-1',
    }),
    'guest',
  );
});

test('il login con XP già sopra il livello iniziale non mostra il level up', () => {
  const transition = applyLevelUpTransition(
    { userId: 'guest', level: 1 },
    { userId: 'user-1', level: 4 },
  );
  assert.equal(transition.showLevelUp, false);
  assert.equal(transition.level, 4);
  assert.equal(transition.userId, 'user-1');
});

test('lo stesso utente che sale di livello mostra il level up', () => {
  const transition = applyLevelUpTransition(
    { userId: 'user-1', level: 4 },
    { userId: 'user-1', level: 5 },
  );
  assert.equal(transition.showLevelUp, true);
});
