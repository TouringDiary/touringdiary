import assert from 'node:assert/strict';
import { test } from 'node:test';
import { featureFlagNumberIssue } from './featureFlagNumberGuard';

const stars = { minimum: 0, maximum: 5, integerOnly: false };
const referralCredits = { minimum: 0, maximum: null, integerOnly: true };

test('il campo stelle accetta il decimo fra 0 e 5', () => {
  assert.equal(featureFlagNumberIssue('4.5', stars), null);
  assert.equal(featureFlagNumberIssue('5', stars), null);
  assert.equal(featureFlagNumberIssue('5.1', stars), 'Inserire un numero tra 0 e 5.');
  assert.equal(featureFlagNumberIssue('-0.1', stars), 'Inserire un numero tra 0 e 5.');
  assert.equal(featureFlagNumberIssue('0', stars), null);
  assert.equal(featureFlagNumberIssue('', stars), 'Inserire un numero tra 0 e 5.');
  assert.equal(featureFlagNumberIssue('   ', stars), 'Inserire un numero tra 0 e 5.');
  assert.equal(featureFlagNumberIssue('Infinity', stars), 'Inserire un numero tra 0 e 5.');
  assert.equal(featureFlagNumberIssue('abc', stars), 'Inserire un numero tra 0 e 5.');
});

test('i crediti referral accettano solo interi da 0 senza massimo', () => {
  assert.equal(featureFlagNumberIssue('15', referralCredits), null);
  assert.equal(featureFlagNumberIssue('0', referralCredits), null);
  assert.equal(
    featureFlagNumberIssue('1.5', referralCredits),
    'Inserire un numero intero maggiore o uguale a 0.',
  );
  assert.equal(
    featureFlagNumberIssue('-1', referralCredits),
    'Inserire un numero intero maggiore o uguale a 0.',
  );
});
