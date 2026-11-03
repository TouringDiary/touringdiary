import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type DailyLogisticsDefaults, resizeDailyLogistics } from './dailyLogistics';
import type { DailyLogistics } from './types';

const defaults: DailyLogisticsDefaults = {
  startLocation: 'Hotel',
  endLocation: 'Stazione',
  startTime: '09:30',
  endTime: '19:30',
};

function day(partial: Partial<DailyLogistics> & Pick<DailyLogistics, 'dayIndex'>): DailyLogistics {
  return {
    start: 'Hotel',
    end: 'Stazione',
    startTime: '09:30',
    endTime: '19:30',
    ...partial,
  };
}

test('apertura del pannello crea i giorni mancanti', () => {
  const opened = resizeDailyLogistics([], 2, defaults);
  assert.deepEqual(
    opened.map((item) => item.dayIndex),
    [0, 1],
  );
  assert.equal(opened[0]?.start, 'Hotel');
  assert.equal(opened[1]?.start, 'Stazione');
  assert.equal(opened.length, 2);
});

test('aumentare i giorni conserva quelli già compilati e aggiunge solo i mancanti', () => {
  const existing = [
    day({ dayIndex: 0, start: 'Porto', end: 'Museo' }),
    day({ dayIndex: 1, start: 'Museo' }),
  ];
  const grown = resizeDailyLogistics(existing, 3, defaults);
  assert.equal(grown[0]?.start, 'Porto');
  assert.equal(grown[0]?.end, 'Museo');
  assert.equal(grown[1]?.start, 'Museo');
  assert.equal(grown[2]?.dayIndex, 2);
  assert.equal(grown[2]?.start, 'Stazione');
  assert.equal(grown.length, 3);
});

test('diminuire i giorni toglie solo quelli fuori dal viaggio', () => {
  const existing = [
    day({ dayIndex: 0, start: 'Porto' }),
    day({ dayIndex: 1 }),
    day({ dayIndex: 2, start: 'Extra' }),
  ];
  const shrunk = resizeDailyLogistics(existing, 2, defaults);
  assert.deepEqual(
    shrunk.map((item) => item.dayIndex),
    [0, 1],
  );
  assert.equal(shrunk[0]?.start, 'Porto');
  assert.equal(
    shrunk.some((item) => item.start === 'Extra'),
    false,
  );
  assert.equal(existing.length, 3);
  assert.equal(existing[2]?.start, 'Extra');
});

test('il ridimensionamento allinea gli indici dei giorni conservati', () => {
  const aligned = resizeDailyLogistics([day({ dayIndex: 0, start: 'Porto' })], 2, defaults);
  assert.equal(aligned.length, 2);
  assert.deepEqual(
    aligned.map((item) => item.dayIndex),
    [0, 1],
  );
});

test('1 e 7 giorni sono accettati', () => {
  const one = resizeDailyLogistics([], 1, defaults);
  assert.equal(one.length, 1);
  assert.equal(one[0]?.dayIndex, 0);
  assert.equal(one[0]?.start, 'Hotel');
  assert.equal(one[0]?.end, 'Stazione');

  const week = resizeDailyLogistics([], 7, defaults);
  assert.equal(week.length, 7);
  assert.equal(week[0]?.dayIndex, 0);
  assert.equal(week[6]?.dayIndex, 6);
  assert.equal(week[6]?.start, 'Stazione');
});

test('daysCount fuori da 1 a 7 è rifiutato senza mutare i dati', () => {
  const kept = [day({ dayIndex: 0, start: 'Porto' })];
  const rejected = [
    0,
    -1,
    8,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.MAX_SAFE_INTEGER,
    Number.MAX_SAFE_INTEGER + 1,
  ];

  for (const daysCount of rejected) {
    assert.throws(
      () => resizeDailyLogistics(kept, daysCount, defaults),
      (error: unknown) => {
        assert.ok(error instanceof RangeError);
        assert.match(error.message, /intero da 1 a 7/);
        return true;
      },
    );
    assert.equal(kept.length, 1);
    assert.equal(kept[0]?.start, 'Porto');
  }

  assert.throws(
    () => resizeDailyLogistics(kept, '7' as unknown as number, defaults),
    (error: unknown) => {
      assert.ok(error instanceof RangeError);
      assert.match(error.message, /intero da 1 a 7/);
      return true;
    },
  );
  assert.equal(kept.length, 1);
  assert.equal(kept[0]?.start, 'Porto');
});

test('un dayIndex negativo o non intero è rifiutato senza mutare i dati', () => {
  for (const dayIndex of [
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ]) {
    const row = day({ dayIndex, start: 'Porto', end: 'Museo' });
    const existing = [row];
    assert.throws(
      () => resizeDailyLogistics(existing, 2, defaults),
      (error: unknown) => {
        assert.ok(error instanceof RangeError);
        assert.match(error.message, /non è un intero non negativo/);
        return true;
      },
    );
    assert.equal(existing.length, 1);
    assert.equal(existing[0], row);
    assert.equal(row.start, 'Porto');
    assert.equal(row.end, 'Museo');
  }
});

test('un dayIndex duplicato non sceglie una delle righe', () => {
  const first = day({ dayIndex: 0, start: 'Porto', end: 'Museo' });
  const again = day({ dayIndex: 0, start: 'Altro', end: 'Mercato' });
  const existing = [first, again];
  assert.throws(
    () => resizeDailyLogistics(existing, 2, defaults),
    (error: unknown) => {
      assert.ok(error instanceof RangeError);
      assert.match(error.message, /dayIndex 0 è duplicato/);
      return true;
    },
  );
  const outside = [day({ dayIndex: 4, end: 'Nord' }), day({ dayIndex: 4, end: 'Sud' })];
  assert.throws(() => resizeDailyLogistics(outside, 2, defaults), /dayIndex 4 è duplicato/);
  assert.equal(existing.length, 2);
  assert.equal(first.start, 'Porto');
  assert.equal(again.end, 'Mercato');
});

test('un giorno mancante in mezzo eredita la destinazione precedente', () => {
  const first = day({ dayIndex: 0, start: 'Porto', end: 'Museo', startTime: '08:00' });
  const third = day({ dayIndex: 2, start: 'Duomo', end: 'Teatro', endTime: '21:00' });
  const existing = [first, third];
  const resized = resizeDailyLogistics(existing, 3, defaults);

  assert.equal(resized[0], first);
  assert.equal(resized[2], third);
  assert.equal(resized[1]?.dayIndex, 1);
  assert.equal(resized[1]?.start, 'Museo');
  assert.equal(resized[1]?.end, 'Stazione');
  assert.equal(resized[1]?.startTime, '09:30');
  assert.equal(resized[1]?.endTime, '19:30');
  assert.equal(existing.length, 2);
  assert.equal(first.end, 'Museo');
  assert.equal(third.start, 'Duomo');
});
