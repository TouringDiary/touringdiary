import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mapDbFeatureFlagRow } from './platformControlMapper';

function numberRow(defaultValue: number, manualOverride: number | null = null) {
  return {
    key: 'feature.test.number',
    category: 'test',
    label: 'Numero di prova',
    value_type: 'number',
    default_value: defaultValue,
    supports_schedule: false,
    supports_audience: false,
    manual_override: manualOverride,
    schedules: [],
    audience: null,
    blocked_audiences: null,
    message_key: null,
    audit_required: false,
  };
}

test('un numero finito resta il valore del flag', () => {
  const mapped = mapDbFeatureFlagRow(numberRow(15, 0));
  assert.equal(mapped.defaultValue, 15);
  assert.equal(mapped.manualOverride, 0);
});

test('un numero infinito obbligatorio è rifiutato e uno opzionale diventa nullo', () => {
  assert.throws(() => mapDbFeatureFlagRow(numberRow(Number.POSITIVE_INFINITY)));
  const mapped = mapDbFeatureFlagRow(numberRow(4, Number.POSITIVE_INFINITY));
  assert.equal(mapped.defaultValue, 4);
  assert.equal(mapped.manualOverride, null);
});
