import { ChevronDown, ChevronUp } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { AnchoredPopover } from '@/components/common/AnchoredPopover';
import { FOUNDATION_STYLE_KEYS } from '@/data/system/foundationSettingsCatalog';
import { useFoundationStyles } from '@/hooks/useFoundationStyles';
import {
  applyDiaryTimeStep,
  classifyDiaryTime,
  coerceDiaryTime,
  consumeDragDelta,
  consumeWheelDelta,
  DIARY_HOUR_MAX,
  DIARY_HOUR_MIN,
  DIARY_MINUTE_MAX,
  DIARY_MINUTE_MIN,
  DIARY_MINUTE_STEP,
  type DiaryTimeDirection,
  type DiaryTimePart,
  diaryWheelStrip,
  formatDiaryTime,
} from './diaryTime';
import './diary-time-wheel.css';

export interface DiaryTimeWheelProps {
  isOpen: boolean;
  /** Chiude senza scrivere: Annulla, Esc, clic esterno. */
  onClose: () => void;
  /** Applica l'orario della rotella e va chiamato insieme alla chiusura. */
  onConfirm: (time: string) => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  /** Orario già salvato sulla nota (`timeSlotStr`). La rotella non lo modifica da sola. */
  value: string;
  /** Classi del token `diary_time_slot`: famiglia, corpo, peso e colore dei numeri. */
  timeClassName: string;
}

interface WheelColumnProps {
  kind: DiaryTimePart;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  timeClassName: string;
  focusOnMount?: boolean;
  onCommit: (next: number) => void;
}

function padUnit(value: number): string {
  return String(value).padStart(2, '0');
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function WheelColumn({
  kind,
  label,
  value,
  min,
  max,
  step,
  timeClassName,
  focusOnMount = false,
  onCommit,
}: WheelColumnProps) {
  const labelId = useId();
  const spinRef = useRef<HTMLDivElement>(null);
  const previousRef = useRef(value);
  const dragRef = useRef({ active: false, y: 0, accumulated: 0 });
  const [shift, setShift] = useState(0);
  const [motion, setMotion] = useState(false);
  const canDecrease = value - step >= min;
  const canIncrease = value + step <= max;
  const unit = kind === 'hour' ? 'ore' : 'minuti';
  const valueRef = useRef(value);
  valueRef.current = value;

  useLayoutEffect(() => {
    if (!focusOnMount) return;
    spinRef.current?.focus({ preventScroll: true });
  }, [focusOnMount]);

  useLayoutEffect(() => {
    const previous = previousRef.current;
    previousRef.current = value;
    if (previous === value) return;
    const delta = value - previous;
    if (Math.abs(delta) !== step || prefersReducedMotion()) {
      setMotion(false);
      setShift(0);
      return;
    }
    setMotion(false);
    setShift(delta > 0 ? 1 : -1);
    const frame = requestAnimationFrame(() => {
      setMotion(true);
      setShift(0);
    });
    return () => cancelAnimationFrame(frame);
  }, [step, value]);

  const commitStep = useCallback(
    (direction: DiaryTimeDirection) => {
      const next = valueRef.current + direction * step;
      if (next < min || next > max) return;
      valueRef.current = next;
      onCommit(next);
    },
    [max, min, onCommit, step],
  );

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      commitStep(1);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      commitStep(-1);
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      if (value !== min) onCommit(min);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      if (value !== max) onCommit(max);
    }
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse') return;
    dragRef.current = { active: true, y: event.clientY, accumulated: 0 };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active) return;
    const delta = drag.y - event.clientY;
    drag.y = event.clientY;
    const result = consumeDragDelta(drag.accumulated, delta);
    drag.accumulated = result.accumulated;
    for (const direction of result.directions) commitStep(direction);
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    dragRef.current = { active: false, y: 0, accumulated: 0 };
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const cells = diaryWheelStrip(value, step, min, max);

  return (
    <div className="diary-time-wheel__column" data-wheel-column={kind}>
      <span
        className="diary-time-wheel__label font-sans text-[10px] font-bold uppercase tracking-wider text-stone-500"
        id={labelId}
      >
        {label}
      </span>
      <button
        type="button"
        className="diary-time-wheel__step"
        aria-label={kind === 'hour' ? 'Diminuisci le ore' : 'Diminuisci i minuti'}
        disabled={!canDecrease}
        onClick={() => commitStep(-1)}
      >
        <ChevronUp className="diary-time-wheel__icon" strokeWidth={2.25} aria-hidden />
      </button>
      <div
        ref={spinRef}
        className="diary-time-wheel__spin"
        role="spinbutton"
        tabIndex={0}
        aria-labelledby={labelId}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={`${padUnit(value)} ${unit}`}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div
          className={`diary-time-wheel__window ${timeClassName || 'diary-time-wheel__window--fallback'}`}
        >
          <div
            className={`diary-time-wheel__strip${motion ? ' diary-time-wheel__strip--motion' : ''}`}
            style={{ transform: `translateY(calc((${shift} - 1) * var(--wheel-row)))` }}
            aria-hidden="true"
          >
            {cells.map((cell, index) => {
              const slot = index - 2;
              return (
                <span
                  key={slot}
                  className={`diary-time-wheel__cell${
                    cell === null
                      ? ''
                      : cell === value
                        ? ' diary-time-wheel__cell--selected'
                        : ' diary-time-wheel__cell--adjacent'
                  }`}
                >
                  {cell === null ? '' : padUnit(cell)}
                </span>
              );
            })}
          </div>
          <div className="diary-time-wheel__band" aria-hidden="true" />
        </div>
      </div>
      <button
        type="button"
        className="diary-time-wheel__step"
        aria-label={kind === 'hour' ? 'Aumenta le ore' : 'Aumenta i minuti'}
        disabled={!canIncrease}
        onClick={() => commitStep(1)}
      >
        <ChevronDown className="diary-time-wheel__icon" strokeWidth={2.25} aria-hidden />
      </button>
    </div>
  );
}

interface WheelBodyProps {
  value: string;
  onConfirm: (time: string) => void;
  onClose: () => void;
  timeClassName: string;
  actionRowClassName: string;
}

function WheelBody({
  value,
  onConfirm,
  onClose,
  timeClassName,
  actionRowClassName,
}: WheelBodyProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState(() => formatDiaryTime(coerceDiaryTime(value)));
  const draftRef = useRef(draft);
  const seenSavedRef = useRef(value);
  const editedRef = useRef(false);
  if (seenSavedRef.current !== value) {
    seenSavedRef.current = value;
    editedRef.current = false;
    const next = formatDiaryTime(coerceDiaryTime(value));
    draftRef.current = next;
    setDraft(next);
  } else {
    draftRef.current = draft;
  }
  const onConfirmRef = useRef(onConfirm);
  const onCloseRef = useRef(onClose);
  onConfirmRef.current = onConfirm;
  onCloseRef.current = onClose;
  const parts = coerceDiaryTime(draft);

  const commit = useCallback((part: DiaryTimePart, next: number) => {
    const current = coerceDiaryTime(draftRef.current);
    const withinHours = next >= DIARY_HOUR_MIN && next <= DIARY_HOUR_MAX;
    const withinMinutes =
      next >= DIARY_MINUTE_MIN && next <= DIARY_MINUTE_MAX && next % DIARY_MINUTE_STEP === 0;
    if (part === 'hour' ? !withinHours : !withinMinutes) return;
    const partsNext =
      part === 'hour'
        ? { hour: next, minute: current.minute }
        : { hour: current.hour, minute: next };
    const formatted = formatDiaryTime(partsNext);
    if (formatted === formatDiaryTime(current)) return;
    draftRef.current = formatted;
    editedRef.current = true;
    setDraft(formatted);
  }, []);
  const commitRef = useRef(commit);
  commitRef.current = commit;

  const confirm = useCallback(() => {
    const saved = seenSavedRef.current;
    const next = formatDiaryTime(coerceDiaryTime(draftRef.current));
    const sameClock =
      classifyDiaryTime(saved) === 'grid' && next === formatDiaryTime(coerceDiaryTime(saved));
    if (editedRef.current && !sameClock) onConfirmRef.current(next);
    onCloseRef.current();
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const gesture = new Map<string, { accumulated: number; lockedUntil: number }>();
    const onWheel = (event: WheelEvent) => {
      const column = (event.target as Element | null)?.closest<HTMLElement>('[data-wheel-column]');
      const kind = column?.dataset.wheelColumn;
      if (kind !== 'hour' && kind !== 'minute') return;
      event.preventDefault();
      const state = gesture.get(kind) ?? { accumulated: 0, lockedUntil: 0 };
      const result = consumeWheelDelta(
        state.accumulated,
        event.deltaY,
        event.deltaMode,
        performance.now(),
        state.lockedUntil,
      );
      gesture.set(kind, { accumulated: result.accumulated, lockedUntil: result.lockedUntil });
      if (!result.direction) return;
      const next = applyDiaryTimeStep(coerceDiaryTime(draftRef.current), kind, result.direction);
      if (!next) return;
      commitRef.current(kind, kind === 'hour' ? next.hour : next.minute);
    };
    root.addEventListener('wheel', onWheel, { passive: false });
    return () => root.removeEventListener('wheel', onWheel);
  }, []);

  const onKeyDownCapture = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.nativeEvent.isComposing) return;
    const target = event.target;
    if (target instanceof Element && target.closest('button')) return;
    event.preventDefault();
    event.stopPropagation();
    confirm();
  };

  const commitHour = useCallback((next: number) => commit('hour', next), [commit]);
  const commitMinute = useCallback((next: number) => commit('minute', next), [commit]);
  const actionClass =
    'diary-time-wheel__action font-sans text-[10px] font-bold uppercase tracking-wider focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-600';

  return (
    <div ref={rootRef} className="diary-time-wheel__frame" onKeyDownCapture={onKeyDownCapture}>
      <div className="diary-time-wheel__body">
        <WheelColumn
          kind="hour"
          label="Ore"
          value={parts.hour}
          min={DIARY_HOUR_MIN}
          max={DIARY_HOUR_MAX}
          step={1}
          timeClassName={timeClassName}
          focusOnMount
          onCommit={commitHour}
        />
        <WheelColumn
          kind="minute"
          label="Minuti"
          value={parts.minute}
          min={DIARY_MINUTE_MIN}
          max={DIARY_MINUTE_MAX}
          step={DIARY_MINUTE_STEP}
          timeClassName={timeClassName}
          onCommit={commitMinute}
        />
      </div>
      <div className={`diary-time-wheel__actions ${actionRowClassName}`}>
        <button
          type="button"
          className={`${actionClass} diary-time-wheel__action--cancel`}
          onClick={onClose}
        >
          Annulla
        </button>
        <button
          type="button"
          className={`${actionClass} diary-time-wheel__action--confirm`}
          onClick={confirm}
        >
          Conferma
        </button>
      </div>
    </div>
  );
}

export function DiaryTimeWheel({
  isOpen,
  onClose,
  onConfirm,
  anchorRef,
  value,
  timeClassName,
}: DiaryTimeWheelProps) {
  const actionRowClassName = useFoundationStyles(FOUNDATION_STYLE_KEYS.modalFooterActions);

  return (
    <AnchoredPopover
      isOpen={isOpen}
      onClose={onClose}
      anchorRef={anchorRef}
      align="left"
      role="dialog"
      aria-label="Selettore orario"
      className="diary-time-wheel overflow-hidden rounded-xl border border-stone-300 bg-stone-100 text-stone-800 shadow-xl"
    >
      <WheelBody
        value={value}
        onConfirm={onConfirm}
        onClose={onClose}
        timeClassName={timeClassName}
        actionRowClassName={actionRowClassName}
      />
    </AnchoredPopover>
  );
}
