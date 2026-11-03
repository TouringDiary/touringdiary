import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addCivilDays, formatCivilDate } from './civilDate';

test('la data civile usa il calendario locale e non la mezzanotte UTC', () => {
  assert.equal(formatCivilDate(new Date(2026, 9, 29)), '2026-10-29');
  assert.equal(formatCivilDate(new Date(2026, 0, 1)), '2026-01-01');
});

test('la somma dei giorni attraversa fine mese e fine anno', () => {
  assert.equal(addCivilDays('2026-01-31', 1), '2026-02-01');
  assert.equal(addCivilDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addCivilDays('2026-03-01', -1), '2026-02-28');
});

test('una data inesistente non viene normalizzata', () => {
  assert.equal(addCivilDays('2026-02-31', 0), null);
  assert.equal(addCivilDays('31-01-2026', 1), null);
});

test('una data Date invalida non viene formattata', () => {
  assert.throws(() => formatCivilDate(new Date(Number.NaN)), RangeError);
});

test('un risultato non rappresentabile restituisce null', () => {
  assert.equal(addCivilDays('2026-01-01', Number.MAX_SAFE_INTEGER), null);
});

test('gli anni 0000-0099 restano nell’anno indicato', () => {
  assert.equal(addCivilDays('0099-06-15', 0), '0099-06-15');
  assert.equal(addCivilDays('0001-01-31', 1), '0001-02-01');
  assert.equal(formatCivilDate(civilDate(99, 6, 15)), '0099-06-15');
});

function civilDate(year: number, month: number, day: number): Date {
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  return date;
}
