import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CityDeleteOptions } from '../../../types/index';
import {
  CITY_DELETE_CHOICES,
  DEFAULT_CITY_DELETE_OPTIONS,
  setCityDeleteKeep,
} from './deleteCityOptionsState';

const KEYS: (keyof CityDeleteOptions)[] = [
  'keepCommunityPhotos',
  'keepPatronPhotos',
  'keepPeople',
  'keepPOIs',
  'keepShops',
  'keepEvents',
  'keepServices',
  'keepGuides',
  'keepOperators',
];

test('le nove opzioni partono tutte su conserva', () => {
  assert.deepEqual(
    CITY_DELETE_CHOICES.map((choice) => choice.key),
    KEYS,
  );
  for (const key of KEYS) {
    assert.equal(DEFAULT_CITY_DELETE_OPTIONS[key], true);
  }
});

test('ON resta true e OFF diventa false senza toccare le altre opzioni', () => {
  const off = setCityDeleteKeep(DEFAULT_CITY_DELETE_OPTIONS, 'keepPOIs', false);
  assert.equal(off.keepPOIs, false);
  assert.equal(off.keepShops, true);
  assert.equal(off.keepCommunityPhotos, true);

  const onAgain = setCityDeleteKeep(off, 'keepPOIs', true);
  assert.deepEqual(onAgain, DEFAULT_CITY_DELETE_OPTIONS);
});

test('il payload di conferma è lo stato dei toggle, non un booleano invertito', () => {
  let options = DEFAULT_CITY_DELETE_OPTIONS;
  options = setCityDeleteKeep(options, 'keepEvents', false);
  options = setCityDeleteKeep(options, 'keepGuides', false);
  const payload: CityDeleteOptions = options;
  assert.equal(payload.keepEvents, false);
  assert.equal(payload.keepGuides, false);
  assert.equal(payload.keepOperators, true);
  assert.equal(payload.keepPeople, true);
});
