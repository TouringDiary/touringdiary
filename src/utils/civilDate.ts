const MIN_CIVIL_YEAR = 0;
const MAX_CIVIL_YEAR = 9999;

/** Data civile locale, YYYY-MM-DD, senza passare dalla mezzanotte UTC. */
export function formatCivilDate(date: Date): string {
  if (Number.isNaN(date.getTime())) {
    throw new RangeError('formatCivilDate richiede una data valida.');
  }
  const year = date.getFullYear();
  if (!Number.isInteger(year) || year < MIN_CIVIL_YEAR || year > MAX_CIVIL_YEAR) {
    throw new RangeError('formatCivilDate richiede un anno di quattro cifre.');
  }
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${String(year).padStart(4, '0')}-${month}-${day}`;
}

function civilDateFromParts(year: number, month: number, day: number): Date | null {
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

/** Somma giorni a una data civile. Rifiuta le date inesistenti, per esempio il 31 febbraio. */
export function addCivilDays(isoDate: string, days: number): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match || !Number.isInteger(days)) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = civilDateFromParts(year, month, day);
  if (!date) return null;
  date.setDate(date.getDate() + days);
  if (Number.isNaN(date.getTime())) return null;
  const nextYear = date.getFullYear();
  if (nextYear < MIN_CIVIL_YEAR || nextYear > MAX_CIVIL_YEAR) return null;
  return formatCivilDate(date);
}
