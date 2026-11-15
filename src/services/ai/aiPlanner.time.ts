/**
 * Planner time / duration parsers shared by POI copy and itinerary validation.
 * Kept separate so poi ↔ validation do not form a cycle.
 */

/** Strict HH:MM (zero-padded hours and minutes). Non-strings → null (no TypeError). */
function parseHhMm(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

/** True when `value` is domain HH:MM (reuse from apply / callers without duplicating the regex). */
export function isPlannerHhMm(value: unknown): boolean {
  return parseHhMm(value) != null;
}

/**
 * Parses visitDuration formats already used in the product (defaults / forms / AI):
 * `1h`, `2h`, `30 min`, `45 min`, `1h 30min`, `1 h 30 m`, `1h30min`.
 * Unknown or empty → null (never coerced to 0).
 */
function asSafePositiveMinutes(total: number): number | null {
  if (!Number.isFinite(total) || !Number.isSafeInteger(total) || total <= 0) return null;
  return total;
}

export function parseVisitDurationMinutes(raw: string | undefined): number | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  if (!s) return null;

  const combined = /^(\d+)\s*h(?:ours?)?\s*(\d+)\s*m(?:in(?:utes?)?)?$/.exec(s);
  if (combined) {
    const h = Number(combined[1]);
    const m = Number(combined[2]);
    if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || m < 0 || m > 59) return null;
    return asSafePositiveMinutes(h * 60 + m);
  }

  const hoursOnly = /^(\d+)\s*h(?:ours?)?$/.exec(s);
  if (hoursOnly) {
    const h = Number(hoursOnly[1]);
    if (!Number.isInteger(h) || h <= 0) return null;
    return asSafePositiveMinutes(h * 60);
  }

  const minsOnly = /^(\d+)\s*m(?:in(?:utes?)?)?$/.exec(s);
  if (minsOnly) {
    const m = Number(minsOnly[1]);
    if (!Number.isInteger(m) || m <= 0) return null;
    return asSafePositiveMinutes(m);
  }

  return null;
}

function formatMinutesAsHhMm(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export { formatMinutesAsHhMm, parseHhMm };
