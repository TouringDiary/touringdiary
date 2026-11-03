import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HISTORICAL_KEYS, styleIdForSafeArtKey } from './safeArtStyles';

test('i quattro stili evidenziano solo la propria chiave', () => {
  assert.equal(styleIdForSafeArtKey('safe_art_photo_real'), 'realistico');
  assert.equal(styleIdForSafeArtKey('safe_art_cinematic_night'), 'cinematografico');
  assert.equal(styleIdForSafeArtKey('safe_art_people_sketch'), 'fumetto');
  assert.equal(styleIdForSafeArtKey('safe_art_city_real'), 'paesaggistico');
});

test('le chiavi storiche senza pulsante non evidenziano uno stile', () => {
  assert.equal(styleIdForSafeArtKey('safe_art_poi_vintage'), null);
  assert.equal(styleIdForSafeArtKey('safe_art_technical_prompt'), null);
  assert.equal(styleIdForSafeArtKey('safe_art_artistic'), null);
  for (const key of HISTORICAL_KEYS) {
    const styleId = styleIdForSafeArtKey(key);
    if (styleId === null) {
      assert.equal(
        ['safe_art_poi_vintage', 'safe_art_technical_prompt', 'safe_art_artistic'].includes(key),
        true,
      );
    }
  }
});
