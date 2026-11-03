import type { DailyLogistics } from './types';

export interface DailyLogisticsDefaults {
  startLocation: string;
  endLocation: string;
  startTime: string;
  endTime: string;
}

const INVALID_DAY_COUNT = 'daysCount deve essere un intero da 1 a 7.';

function assertUsableDayIndex(dayIndex: number): void {
  if (!Number.isSafeInteger(dayIndex) || dayIndex < 0) {
    throw new RangeError(`dayIndex ${dayIndex} non è un intero non negativo.`);
  }
}

/**
 * Allinea i giorni al numero scelto.
 * Conserva i dayIndex ancora nel viaggio, aggiunge i mancanti e toglie gli altri.
 * Non modifica l'array ricevuto né i suoi elementi.
 * daysCount deve essere un intero da 1 a 7. Zero, i negativi, gli infiniti, NaN,
 * le frazioni, i valori oltre 7 e ciò che non è un numero sollevano RangeError
 * prima di ogni allocazione: non diventano un altro numero di giorni e non svuotano l'elenco.
 * Ogni dayIndex deve essere un intero sicuro non negativo e univoco.
 * Un indice non valido o ripetuto solleva RangeError: non viene scartato né scelto al posto di un'altra riga.
 * Un indice univoco fuori dal nuovo intervallo resta escluso dal risultato.
 */
export function resizeDailyLogistics(
  existing: readonly DailyLogistics[],
  daysCount: number,
  defaults: DailyLogisticsDefaults,
): DailyLogistics[] {
  if (
    typeof daysCount !== 'number' ||
    !Number.isSafeInteger(daysCount) ||
    daysCount < 1 ||
    daysCount > 7
  ) {
    throw new RangeError(INVALID_DAY_COUNT);
  }

  const byIndex = new Map<number, DailyLogistics>();
  for (const day of existing) {
    assertUsableDayIndex(day.dayIndex);
    if (byIndex.has(day.dayIndex)) {
      throw new RangeError(`dayIndex ${day.dayIndex} è duplicato.`);
    }
    byIndex.set(day.dayIndex, day);
  }

  const next: DailyLogistics[] = [];
  let nextStart = defaults.startLocation;

  for (let dayIndex = 0; dayIndex < daysCount; dayIndex++) {
    const current = byIndex.get(dayIndex);
    if (current) {
      next.push(current);
      nextStart = current.end;
      continue;
    }
    const created: DailyLogistics = {
      dayIndex,
      start: nextStart,
      end: defaults.endLocation,
      startTime: defaults.startTime,
      endTime: defaults.endTime,
    };
    next.push(created);
    nextStart = created.end;
  }

  return next;
}
