import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AiTravelStyle } from '../../context/AiPlannerContext';
import { isAiTravelStyle, sessionTravelStyles } from './sessionTravelStyles';

/**
 * Mirrors AiPlannerForm.handleToggleStyle write path: mutate selection, then
 * normalize exclusively via sessionTravelStyles (no second overflow policy).
 */
function toggleStyle(currentRaw: unknown, styleId: string): AiTravelStyle[] {
  if (!isAiTravelStyle(styleId)) return sessionTravelStyles(currentRaw);
  if (styleId === 'balanced') return sessionTravelStyles(['balanced']);

  const current = sessionTravelStyles(currentRaw);
  const withoutBalanced = current.includes('balanced') ? [] : [...current];
  const next = withoutBalanced.includes(styleId)
    ? withoutBalanced.filter((id) => id !== styleId)
    : [...withoutBalanced, styleId];
  return sessionTravelStyles(next);
}

describe('sessionTravelStyles', () => {
  it('falls back to balanced for non-array and empty/invalid inputs', () => {
    assert.deepEqual(sessionTravelStyles(undefined), ['balanced']);
    assert.deepEqual(sessionTravelStyles(null), ['balanced']);
    assert.deepEqual(sessionTravelStyles('culture'), ['balanced']);
    assert.deepEqual(sessionTravelStyles({ id: 'culture' }), ['balanced']);
    assert.deepEqual(sessionTravelStyles([]), ['balanced']);
    assert.deepEqual(sessionTravelStyles(['x', 'y']), ['balanced']);
  });

  it('keeps only valid AiTravelStyle ids and drops invalid elements', () => {
    assert.deepEqual(sessionTravelStyles(['culture', 'nope', 3, null, 'taste']), [
      'culture',
      'taste',
    ]);
  });

  it('deduplicates while preserving first-seen order', () => {
    assert.deepEqual(sessionTravelStyles(['culture', 'taste', 'culture', 'leisure']), [
      'culture',
      'taste',
      'leisure',
    ]);
  });

  it('returns exclusively balanced when balanced appears with other styles', () => {
    assert.deepEqual(sessionTravelStyles(['culture', 'balanced', 'taste']), ['balanced']);
    assert.deepEqual(sessionTravelStyles(['balanced', 'leisure']), ['balanced']);
  });

  it('falls back to balanced when more than four valid non-balanced styles remain', () => {
    assert.deepEqual(
      sessionTravelStyles(['culture', 'taste', 'leisure', 'romantic', 'adventure']),
      ['balanced'],
    );
  });

  it('preserves a normal multi-style selection at or under the four-style limit', () => {
    assert.deepEqual(sessionTravelStyles(['culture', 'taste']), ['culture', 'taste']);
    assert.deepEqual(sessionTravelStyles(['leisure']), ['leisure']);
    assert.deepEqual(sessionTravelStyles(['culture', 'taste', 'leisure', 'romantic']), [
      'culture',
      'taste',
      'leisure',
      'romantic',
    ]);
  });

  it('matches toggle overflow: adding a fifth style normalizes to balanced', () => {
    const atCap: AiTravelStyle[] = ['culture', 'taste', 'leisure', 'romantic'];
    assert.deepEqual(toggleStyle(atCap, 'adventure'), ['balanced']);
    assert.deepEqual(sessionTravelStyles([...atCap, 'adventure']), toggleStyle(atCap, 'adventure'));
  });

  it('matches toggle deselect of the last non-balanced style → balanced', () => {
    assert.deepEqual(toggleStyle(['culture'], 'culture'), ['balanced']);
  });

  it('matches toggle select of balanced clearing other styles', () => {
    assert.deepEqual(toggleStyle(['culture', 'taste'], 'balanced'), ['balanced']);
  });

  it('matches toggle replace of balanced with a concrete style', () => {
    assert.deepEqual(toggleStyle(['balanced'], 'culture'), ['culture']);
  });

  it('matches toggle add under the four-style limit without collapsing to balanced', () => {
    assert.deepEqual(toggleStyle(['culture', 'taste'], 'leisure'), ['culture', 'taste', 'leisure']);
  });
});
