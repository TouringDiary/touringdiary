import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PLANNER_FLASH_MODEL, PLANNER_PRO_MODEL, resolvePlannerModel } from './plannerModels';

describe('plannerModels', () => {
  it('exposes current Flash/Pro constant ids', () => {
    assert.equal(PLANNER_PRO_MODEL, 'gemini-3.1-pro-preview');
    assert.equal(PLANNER_FLASH_MODEL, 'gemini-2.5-flash');
  });

  it('resolves flash/pro aliases and current ids', () => {
    assert.equal(resolvePlannerModel('flash'), PLANNER_FLASH_MODEL);
    assert.equal(resolvePlannerModel('pro'), PLANNER_PRO_MODEL);
    assert.equal(resolvePlannerModel(PLANNER_FLASH_MODEL), PLANNER_FLASH_MODEL);
    assert.equal(resolvePlannerModel(PLANNER_PRO_MODEL), PLANNER_PRO_MODEL);
  });

  it('defaults undefined/empty to Pro', () => {
    assert.equal(resolvePlannerModel(), PLANNER_PRO_MODEL);
    assert.equal(resolvePlannerModel(''), PLANNER_PRO_MODEL);
  });

  it('maps obsolete 2.0 / 2.5-pro ids explicitly to the current pair', () => {
    assert.equal(resolvePlannerModel('gemini-2.0-flash'), PLANNER_FLASH_MODEL);
    assert.equal(resolvePlannerModel('gemini-2.0-flash-001'), PLANNER_FLASH_MODEL);
    assert.equal(resolvePlannerModel('gemini-2.0-flash-lite'), PLANNER_FLASH_MODEL);
    assert.equal(resolvePlannerModel('gemini-2.0-flash-lite-001'), PLANNER_FLASH_MODEL);
    assert.equal(resolvePlannerModel('gemini-2.0-pro'), PLANNER_PRO_MODEL);
    assert.equal(resolvePlannerModel('gemini-2.5-pro'), PLANNER_PRO_MODEL);
  });

  it('rejects unknown strings (no silent flash substring or Pro fallback)', () => {
    assert.throws(() => resolvePlannerModel('gemini-9.9-flash-experimental'), /non riconosciuto/);
    assert.throws(() => resolvePlannerModel('totally-unknown'), /non riconosciuto/);
    assert.throws(() => resolvePlannerModel('gemini-2.5-pro-preview'), /non riconosciuto/);
  });
});
