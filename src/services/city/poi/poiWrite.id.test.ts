import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyClientPoiId } from './poiIdClassification';

test('un id canonico non è un segnaposto', () => {
  assert.equal(classifyClientPoiId('poi_1710000000000_ab12c'), 'canonical');
  assert.equal(classifyClientPoiId('  poi_live  '), 'canonical');
});

test('i prefissi temporanei restano distinti dagli id canonici', () => {
  assert.equal(classifyClientPoiId('temp_1'), 'placeholder');
  assert.equal(classifyClientPoiId('draft_1'), 'placeholder');
  assert.equal(classifyClientPoiId('audit_1'), 'placeholder');
  assert.equal(classifyClientPoiId('top_tier_1'), 'placeholder');
});

test('un id assente non viene trattato come canonico', () => {
  assert.equal(classifyClientPoiId(undefined), 'missing');
  assert.equal(classifyClientPoiId('   '), 'missing');
});
