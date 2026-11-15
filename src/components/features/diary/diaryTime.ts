/**
 * Griglia oraria del Diario: ore 00–23, minuti a passi di 15, da 00:00 a 23:45.
 * Le due colonne non si trascinano a vicenda e non oltrepassano gli estremi.
 */

export const DIARY_HOUR_MIN = 0;
export const DIARY_HOUR_MAX = 23;
export const DIARY_MINUTE_MIN = 0;
export const DIARY_MINUTE_MAX = 45;
export const DIARY_MINUTE_STEP = 15;

/** Un evento wheel sotto questa soglia (px) non cambia valore: assorbe il trackpad. */
export const WHEEL_GESTURE_THRESHOLD = 48;
/** Un singolo delta già così ampio è uno scatto di rotella, non un trackpad. */
export const WHEEL_NOTCH_DELTA = 40;
export const WHEEL_NOTCH_LOCK_MS = 280;
export const WHEEL_TRACKPAD_LOCK_MS = 340;
/** Trascinamento touch: uno scatto ogni N pixel, al massimo tre per evento. */
export const WHEEL_DRAG_THRESHOLD = 28;
export const WHEEL_DRAG_MAX_STEPS = 3;

export type DiaryTimeDirection = -1 | 1;
export type DiaryTimePart = 'hour' | 'minute';

export interface DiaryTimeParts {
  hour: number;
  minute: number;
}

export interface WheelGesture {
  accumulated: number;
  lockedUntil: number;
  direction: DiaryTimeDirection | null;
}

const TIME_PATTERN = /^(\d{1,2}):(\d{2})$/;

function isQuarterMinute(minute: number): boolean {
  return minute === 0 || minute === 15 || minute === 30 || minute === 45;
}

/** Orario già sulla griglia del Diario. `null` se assente o fuori griglia. */
export function parseDiaryTime(value: string | null | undefined): DiaryTimeParts | null {
  if (!value) return null;
  const match = TIME_PATTERN.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  if (hour < DIARY_HOUR_MIN || hour > DIARY_HOUR_MAX) return null;
  if (!isQuarterMinute(minute)) return null;
  return { hour, minute };
}

export function formatDiaryTime(parts: DiaryTimeParts): string {
  const hour = String(parts.hour).padStart(2, '0');
  const minute = String(parts.minute).padStart(2, '0');
  return `${hour}:${minute}`;
}

export type DiaryTimeClass = 'empty' | 'grid' | 'off-grid' | 'invalid';

/** Distingue vuoto, griglia, orologio reale fuori passo e valore non rappresentabile. */
export function classifyDiaryTime(value: string | null | undefined): DiaryTimeClass {
  if (value == null || value.trim() === '') return 'empty';
  if (parseDiaryTime(value)) return 'grid';
  const match = TIME_PATTERN.exec(value.trim());
  if (!match) return 'invalid';
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || hour < DIARY_HOUR_MIN || hour > DIARY_HOUR_MAX) return 'invalid';
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) return 'invalid';
  return 'off-grid';
}

const WHEEL_EMPTY: DiaryTimeParts = { hour: DIARY_HOUR_MIN, minute: DIARY_MINUTE_MIN };

/**
 * Valore mostrato dalla rotella. Non riscrive il dato salvato.
 * Vuoto o non valido (minuti 60, 99, ora fuori scala) → 00:00, senza fingere un orario vicino.
 * Orologio reale fuori griglia → quarto d'ora più vicino, senza passare all'ora successiva.
 */
export function coerceDiaryTime(value: string | null | undefined): DiaryTimeParts {
  const exact = parseDiaryTime(value);
  if (exact) return exact;
  if (classifyDiaryTime(value) !== 'off-grid') return WHEEL_EMPTY;
  const match = TIME_PATTERN.exec((value ?? '').trim());
  if (!match) return WHEEL_EMPTY;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const snapped = Math.round(minute / DIARY_MINUTE_STEP) * DIARY_MINUTE_STEP;
  return { hour, minute: snapped >= 60 ? DIARY_MINUTE_MAX : snapped };
}

export function displayDiaryTime(value: string | null | undefined): string {
  return formatDiaryTime(coerceDiaryTime(value));
}

/** `null` se il passo uscirebbe dall'intervallo: niente rotazione 23→00 né 45→00. */
export function stepDiaryPart(
  current: number,
  direction: DiaryTimeDirection,
  step: number,
  min: number,
  max: number,
): number | null {
  const next = current + direction * step;
  if (next < min || next > max) return null;
  return next;
}

export function applyDiaryTimeStep(
  parts: DiaryTimeParts,
  part: DiaryTimePart,
  direction: DiaryTimeDirection,
): DiaryTimeParts | null {
  if (part === 'hour') {
    const hour = stepDiaryPart(parts.hour, direction, 1, DIARY_HOUR_MIN, DIARY_HOUR_MAX);
    if (hour === null) return null;
    return { hour, minute: parts.minute };
  }
  const minute = stepDiaryPart(
    parts.minute,
    direction,
    DIARY_MINUTE_STEP,
    DIARY_MINUTE_MIN,
    DIARY_MINUTE_MAX,
  );
  if (minute === null) return null;
  return { hour: parts.hour, minute };
}

/** Cinque celle (due fuori vista) per far scorrere la striscia di una riga. */
export function diaryWheelStrip(
  value: number,
  step: number,
  min: number,
  max: number,
): Array<number | null> {
  return [-2, -1, 0, 1, 2].map((offset) => {
    const next = value + offset * step;
    return next >= min && next <= max ? next : null;
  });
}

/** Le tre cifre visibili a riposo: precedente, selezionato, successivo. */
export function visibleDiaryWheelValues(
  value: number,
  step: number,
  min: number,
  max: number,
): Array<number | null> {
  return diaryWheelStrip(value, step, min, max).slice(1, 4);
}

/**
 * Rotella del mouse / trackpad.
 * deltaY positivo (verso il basso) incrementa, come la freccia inferiore.
 * Un notch o un impulso del trackpad producono un solo scatto.
 */
export function consumeWheelDelta(
  accumulated: number,
  deltaY: number,
  deltaMode: number,
  now: number,
  lockedUntil: number,
): WheelGesture {
  if (now < lockedUntil || !Number.isFinite(deltaY) || deltaY === 0) {
    return { accumulated: now < lockedUntil ? 0 : accumulated, lockedUntil, direction: null };
  }

  if (deltaMode === 1 || deltaMode === 2) {
    return {
      accumulated: 0,
      lockedUntil: now + WHEEL_NOTCH_LOCK_MS,
      direction: deltaY > 0 ? 1 : -1,
    };
  }

  if (Math.abs(deltaY) >= WHEEL_NOTCH_DELTA) {
    return {
      accumulated: 0,
      lockedUntil: now + WHEEL_NOTCH_LOCK_MS,
      direction: deltaY > 0 ? 1 : -1,
    };
  }

  const next = accumulated + deltaY;
  if (Math.abs(next) < WHEEL_GESTURE_THRESHOLD) {
    return { accumulated: next, lockedUntil, direction: null };
  }
  return {
    accumulated: 0,
    lockedUntil: now + WHEEL_TRACKPAD_LOCK_MS,
    direction: next > 0 ? 1 : -1,
  };
}

/** Dito verso l'alto = delta positivo = incremento. Al massimo tre scatti per evento. */
export function consumeDragDelta(
  accumulated: number,
  delta: number,
): { accumulated: number; directions: DiaryTimeDirection[] } {
  if (!Number.isFinite(delta) || delta === 0) {
    return { accumulated, directions: [] };
  }
  let next = accumulated + delta;
  const directions: DiaryTimeDirection[] = [];
  while (Math.abs(next) >= WHEEL_DRAG_THRESHOLD && directions.length < WHEEL_DRAG_MAX_STEPS) {
    const direction: DiaryTimeDirection = next > 0 ? 1 : -1;
    directions.push(direction);
    next -= direction * WHEEL_DRAG_THRESHOLD;
  }
  return { accumulated: next, directions };
}
