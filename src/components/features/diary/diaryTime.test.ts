import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyDiaryTimeStep,
  classifyDiaryTime,
  coerceDiaryTime,
  consumeDragDelta,
  consumeWheelDelta,
  displayDiaryTime,
  formatDiaryTime,
  parseDiaryTime,
  visibleDiaryWheelValues,
  WHEEL_GESTURE_THRESHOLD,
  WHEEL_NOTCH_LOCK_MS,
  WHEEL_TRACKPAD_LOCK_MS,
} from './diaryTime';

test('accetta solo gli slot del Diario, da 00:00 a 23:45', () => {
  assert.deepEqual(parseDiaryTime('05:30'), { hour: 5, minute: 30 });
  assert.deepEqual(parseDiaryTime('00:00'), { hour: 0, minute: 0 });
  assert.deepEqual(parseDiaryTime('23:45'), { hour: 23, minute: 45 });
  assert.equal(parseDiaryTime(''), null);
  assert.deepEqual(parseDiaryTime('5:30'), { hour: 5, minute: 30 });
  assert.equal(parseDiaryTime('24:00'), null);
  assert.equal(parseDiaryTime('23:46'), null);
  assert.equal(parseDiaryTime('05:10'), null);
  assert.equal(formatDiaryTime({ hour: 4, minute: 15 }), '04:15');
});

test('i minuti 60 e 99 non diventano un orario plausibile', () => {
  assert.equal(classifyDiaryTime(''), 'empty');
  assert.equal(classifyDiaryTime('05:30'), 'grid');
  assert.equal(classifyDiaryTime('05:10'), 'off-grid');
  assert.equal(classifyDiaryTime('05:60'), 'invalid');
  assert.equal(classifyDiaryTime('05:99'), 'invalid');
  assert.equal(classifyDiaryTime('24:00'), 'invalid');
  assert.equal(parseDiaryTime('05:60'), null);
  assert.equal(parseDiaryTime('05:99'), null);
  assert.deepEqual(coerceDiaryTime('05:60'), { hour: 0, minute: 0 });
  assert.deepEqual(coerceDiaryTime('05:99'), { hour: 0, minute: 0 });
  assert.notDeepEqual(coerceDiaryTime('05:60'), { hour: 5, minute: 45 });
  assert.notDeepEqual(coerceDiaryTime('05:60'), { hour: 5, minute: 0 });
});

test('il vuoto parte da 00:00 e i minuti fuori passo si avvicinano al quarto d’ora', () => {
  assert.deepEqual(coerceDiaryTime(''), { hour: 0, minute: 0 });
  assert.deepEqual(coerceDiaryTime('05:10'), { hour: 5, minute: 15 });
  assert.deepEqual(coerceDiaryTime('05:07'), { hour: 5, minute: 0 });
  assert.deepEqual(coerceDiaryTime('23:59'), { hour: 23, minute: 45 });
  assert.deepEqual(coerceDiaryTime('24:15'), { hour: 0, minute: 0 });
  assert.equal(displayDiaryTime('9:00'), '09:00');
});

test('l’esempio 05:30, freccia su su ore e minuti, diventa 04:15', () => {
  const start = { hour: 5, minute: 30 };
  assert.deepEqual(visibleDiaryWheelValues(5, 1, 0, 23), [4, 5, 6]);
  assert.deepEqual(visibleDiaryWheelValues(30, 15, 0, 45), [15, 30, 45]);

  const afterHour = applyDiaryTimeStep(start, 'hour', -1);
  assert.deepEqual(afterHour, { hour: 4, minute: 30 });
  const afterMinute = applyDiaryTimeStep(afterHour ?? start, 'minute', -1);
  assert.deepEqual(afterMinute, { hour: 4, minute: 15 });
  assert.equal(formatDiaryTime(afterMinute ?? start), '04:15');
  assert.deepEqual(visibleDiaryWheelValues(4, 1, 0, 23), [3, 4, 5]);
  assert.deepEqual(visibleDiaryWheelValues(15, 15, 0, 45), [0, 15, 30]);
});

test('alle estremità la freccia che uscirebbe da 00:00 o 23:45 non scatta', () => {
  assert.equal(applyDiaryTimeStep({ hour: 0, minute: 0 }, 'hour', -1), null);
  assert.equal(applyDiaryTimeStep({ hour: 0, minute: 0 }, 'minute', -1), null);
  assert.equal(applyDiaryTimeStep({ hour: 23, minute: 45 }, 'hour', 1), null);
  assert.equal(applyDiaryTimeStep({ hour: 23, minute: 45 }, 'minute', 1), null);
  assert.deepEqual(applyDiaryTimeStep({ hour: 23, minute: 45 }, 'minute', -1), {
    hour: 23,
    minute: 30,
  });
  assert.deepEqual(applyDiaryTimeStep({ hour: 23, minute: 0 }, 'hour', -1), {
    hour: 22,
    minute: 0,
  });
  assert.deepEqual(visibleDiaryWheelValues(0, 1, 0, 23), [null, 0, 1]);
  assert.deepEqual(visibleDiaryWheelValues(23, 1, 0, 23), [22, 23, null]);
  assert.deepEqual(visibleDiaryWheelValues(0, 15, 0, 45), [null, 0, 15]);
  assert.deepEqual(visibleDiaryWheelValues(45, 15, 0, 45), [30, 45, null]);
});

test('le colonne restano indipendenti', () => {
  assert.deepEqual(applyDiaryTimeStep({ hour: 5, minute: 30 }, 'hour', 1), {
    hour: 6,
    minute: 30,
  });
  assert.deepEqual(applyDiaryTimeStep({ hour: 5, minute: 30 }, 'minute', 1), {
    hour: 5,
    minute: 45,
  });
});

test('la rotella a scatto e il trackpad producono un solo incremento', () => {
  const notch = consumeWheelDelta(0, 120, 0, 1_000, 0);
  assert.equal(notch.direction, 1);
  assert.equal(notch.accumulated, 0);
  assert.equal(notch.lockedUntil, 1_000 + WHEEL_NOTCH_LOCK_MS);

  const swallowed = consumeWheelDelta(40, 120, 0, notch.lockedUntil - 1, notch.lockedUntil);
  assert.equal(swallowed.direction, null);
  assert.equal(swallowed.accumulated, 0);

  const after = consumeWheelDelta(0, -100, 0, notch.lockedUntil + 1, notch.lockedUntil);
  assert.equal(after.direction, -1);

  let gesture = consumeWheelDelta(0, 16, 0, 0, 0);
  assert.equal(gesture.direction, null);
  gesture = consumeWheelDelta(gesture.accumulated, 16, 0, 10, gesture.lockedUntil);
  assert.equal(gesture.direction, null);
  gesture = consumeWheelDelta(gesture.accumulated, 16, 0, 20, gesture.lockedUntil);
  assert.equal(gesture.direction, 1);
  assert.equal(gesture.accumulated, 0);
  assert.equal(gesture.lockedUntil, 20 + WHEEL_TRACKPAD_LOCK_MS);
  assert.ok(WHEEL_GESTURE_THRESHOLD <= 48);

  const line = consumeWheelDelta(10, 1, 1, 50, 0);
  assert.equal(line.direction, 1);
  const page = consumeWheelDelta(0, -1, 2, 80, 0);
  assert.equal(page.direction, -1);
});

test('il trascinamento touch conta la distanza e non esplode in un solo evento', () => {
  const small = consumeDragDelta(0, 10);
  assert.deepEqual(small.directions, []);
  const one = consumeDragDelta(small.accumulated, 20);
  assert.deepEqual(one.directions, [1]);
  const burst = consumeDragDelta(0, 28 * 6);
  assert.deepEqual(burst.directions, [1, 1, 1]);
  const up = consumeDragDelta(0, -28);
  assert.deepEqual(up.directions, [-1]);
});
