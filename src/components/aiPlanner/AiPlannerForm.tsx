import {
  AlertTriangle,
  Calendar,
  ChevronDown,
  ChevronUp,
  Clock,
  Coffee,
  Crown,
  Flag,
  Lightbulb,
  Loader2,
  Navigation,
  Sparkles,
} from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { PlannerDestinationField } from '@/components/aiPlanner/PlannerDestinationField';
import { type AiTravelStyle, useAiPlanner } from '@/context/AiPlannerContext';
import { useModal } from '@/context/ModalContext';
import { usePlatformControl } from '@/context/PlatformControlContext';
import { useUser } from '@/context/UserContext';
import { useMobileDetect } from '@/hooks/ui/useMobileDetect';
import { useReferralProgramEnabled } from '@/hooks/useReferralProgramEnabled';
import { useDynamicStyles } from '../../hooks/useDynamicStyles';
import type { DailyLogistics } from '../../services/ai/aiPlanner';
import { getAiRuntimeStatus } from '../../services/ai/aiRuntimeStatus';
import { resizeDailyLogistics } from '../../services/ai/dailyLogistics';
import { getCachedSetting, SETTINGS_KEYS } from '../../services/settingsService';
import { addCivilDays, formatCivilDate } from '../../utils/civilDate';
import { AiRuntimeBanner } from '../ai/AiRuntimeBanner';
import { isAiTravelStyle, sessionTravelStyles } from './sessionTravelStyles';

interface Props {
  onGenerate: () => void;
  isLoading: boolean;
  error: string | null;
}

interface TravelStyleOption {
  id: string;
  label: string;
  emoji?: string;
  desc?: string;
}

// Fallback minimo se il DB non è ancora popolato
const FALLBACK_STYLES: TravelStyleOption[] = [
  { id: 'balanced', label: 'Equilibrato', emoji: '⚖️', desc: 'Mix di tutto' },
];

const DISTANCE_STEPS = [2, 5, 10, 15, 20, 25, 30];
const MIN_TRIP_DAYS = 1;
const MAX_TRIP_DAYS = 30;
const PRESET_TRIP_DAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/** Accept only plain non-negative integer strings (rejects decimals / scientific / signs). */
function parseStrictTripDaysInput(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const val = Number(raw);
  if (!Number.isInteger(val)) return null;
  return val;
}

type DailyLogisticsEditableField = Exclude<keyof DailyLogistics, 'dayIndex'>;

type DailyLogisticsAlignDefaults = {
  startLocation: string;
  endLocation: string;
  startTime: string;
  endTime: string;
};

/** Shape guard — never read dayIndex/fields before this passes. */
function isValidDailyLogisticsShape(row: unknown): row is DailyLogistics {
  if (row == null || typeof row !== 'object' || Array.isArray(row)) return false;
  const candidate = row as Record<string, unknown>;
  return (
    Number.isSafeInteger(candidate.dayIndex) &&
    typeof candidate.start === 'string' &&
    typeof candidate.end === 'string' &&
    typeof candidate.startTime === 'string' &&
    typeof candidate.endTime === 'string'
  );
}

/** True when `row` is a full logistics object for the given day index (render-safe). */
function isRenderableDailyLogisticsRow(
  row: DailyLogistics | null | undefined,
  dayIndex: number,
): row is DailyLogistics {
  return isValidDailyLogisticsShape(row) && row.dayIndex === dayIndex;
}

function dailyLogisticsContentEqual(a: DailyLogistics, b: DailyLogistics): boolean {
  return (
    a.start === b.start && a.end === b.end && a.startTime === b.startTime && a.endTime === b.endTime
  );
}

/**
 * Dense 0..days-1 check. Do not use Array.every — it skips holes in sparse arrays.
 */
function isCoherentDailyLogisticsRows(rows: readonly DailyLogistics[], days: number): boolean {
  if (!Array.isArray(rows) || rows.length !== days) return false;
  for (let dayIndex = 0; dayIndex < days; dayIndex++) {
    if (!isRenderableDailyLogisticsRow(rows[dayIndex], dayIndex)) return false;
  }
  return true;
}

/**
 * Align logistics by dayIndex for spans above the shared resize helper's 1–7 contract.
 * Duplicate dayIndex with identical content collapses to one row; discordant duplicates
 * are fail-closed (index rebuilt from defaults — no arbitrary first-wins keep).
 * Non-arrays, sparse slots, null/undefined and malformed rows are skipped — never kept as valid.
 */
function alignDailyLogisticsByDayIndex(
  existing: unknown,
  daysCount: number,
  defaults: DailyLogisticsAlignDefaults,
): DailyLogistics[] {
  if (!Number.isInteger(daysCount) || daysCount < MIN_TRIP_DAYS || daysCount > MAX_TRIP_DAYS) {
    return [];
  }
  const source: readonly unknown[] = Array.isArray(existing) ? existing : [];
  const byIndex = new Map<number, DailyLogistics>();
  const conflictedIndexes = new Set<number>();
  // Index loop — for…of / every skip holes in sparse arrays.
  for (let i = 0; i < source.length; i++) {
    const day = source[i];
    if (!isValidDailyLogisticsShape(day)) continue;
    if (day.dayIndex < 0 || day.dayIndex >= daysCount) continue;
    if (conflictedIndexes.has(day.dayIndex)) continue;
    const normalized: DailyLogistics = {
      dayIndex: day.dayIndex,
      start: day.start,
      end: day.end,
      startTime: day.startTime,
      endTime: day.endTime,
    };
    const prior = byIndex.get(day.dayIndex);
    if (!prior) {
      byIndex.set(day.dayIndex, normalized);
      continue;
    }
    if (!dailyLogisticsContentEqual(prior, normalized)) {
      byIndex.delete(day.dayIndex);
      conflictedIndexes.add(day.dayIndex);
    }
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
  if (!isCoherentDailyLogisticsRows(next, daysCount)) {
    // Valid daysCount must always yield a dense coherent list. Retry from defaults only once.
    if (source.length === 0) {
      throw new Error(
        'alignDailyLogisticsByDayIndex: failed to build a coherent logistics list from defaults',
      );
    }
    return alignDailyLogisticsByDayIndex([], daysCount, defaults);
  }
  return next;
}

/**
 * Prefer resize (1–7) when input is resize-safe; otherwise defensive align.
 * Never returns a non-coherent list. Re-throws unexpected resize errors (non-RangeError).
 */
function rebuildDailyLogisticsForDays(
  existing: readonly DailyLogistics[],
  daysCount: number,
  defaults: DailyLogisticsAlignDefaults,
): DailyLogistics[] {
  if (!Number.isInteger(daysCount) || daysCount < MIN_TRIP_DAYS || daysCount > MAX_TRIP_DAYS) {
    return [];
  }
  if (daysCount <= 7) {
    const forResize: DailyLogistics[] = [];
    const seenIndexes = new Set<number>();
    let resizeSafe = Array.isArray(existing);
    if (resizeSafe) {
      for (let i = 0; i < existing.length; i++) {
        // Sparse holes are skipped by resize's for…of; explicit null/junk must not reach it.
        if (!(i in existing)) continue;
        const row = existing[i];
        if (!isValidDailyLogisticsShape(row) || row.dayIndex < 0) {
          resizeSafe = false;
          break;
        }
        if (seenIndexes.has(row.dayIndex)) {
          resizeSafe = false;
          break;
        }
        seenIndexes.add(row.dayIndex);
        forResize.push({
          dayIndex: row.dayIndex,
          start: row.start,
          end: row.end,
          startTime: row.startTime,
          endTime: row.endTime,
        });
      }
    }
    if (resizeSafe) {
      try {
        const resized = resizeDailyLogistics(forResize, daysCount, defaults);
        if (isCoherentDailyLogisticsRows(resized, daysCount)) {
          return resized;
        }
      } catch (error) {
        // Contract violations from resizeDailyLogistics are RangeError — fall back.
        if (!(error instanceof RangeError)) {
          throw error;
        }
      }
    }
    return alignDailyLogisticsByDayIndex(existing, daysCount, defaults);
  }
  return alignDailyLogisticsByDayIndex(existing, daysCount, defaults);
}

function isCivilDateString(value: string): boolean {
  return addCivilDays(value, 0) === value;
}

/** Inclusive civil-day span (start..end). Null if invalid or end before start. */
function civilDaysInclusive(start: string, end: string): number | null {
  if (!isCivilDateString(start) || !isCivilDateString(end) || end < start) return null;
  let count = 1;
  let cursor = start;
  while (cursor < end) {
    const next = addCivilDays(cursor, 1);
    if (!next) return null;
    cursor = next;
    count += 1;
    if (count > MAX_TRIP_DAYS) return count;
  }
  return count;
}

/** Accept only AiTravelStyle ids from settings cache; dedupe; fall back to balanced. */
function sanitizeTravelStylesConfig(raw: unknown): TravelStyleOption[] {
  if (!Array.isArray(raw)) return FALLBACK_STYLES;

  const seen = new Set<AiTravelStyle>();
  const sanitized: TravelStyleOption[] = [];

  for (const item of raw) {
    if (item == null || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== 'string' || !isAiTravelStyle(rec.id)) continue;
    if (seen.has(rec.id)) continue;
    seen.add(rec.id);

    const option: TravelStyleOption = {
      id: rec.id,
      label:
        typeof rec.label === 'string' && rec.label.trim().length > 0 ? rec.label.trim() : rec.id,
    };
    if (typeof rec.emoji === 'string') option.emoji = rec.emoji;
    if (typeof rec.desc === 'string') option.desc = rec.desc;
    sanitized.push(option);
  }

  return sanitized.length > 0 ? sanitized : FALLBACK_STYLES;
}

function openDatePicker(input: HTMLInputElement | null) {
  if (!input) return;
  if (typeof input.showPicker !== 'function') {
    input.focus();
    return;
  }
  try {
    input.showPicker();
  } catch {
    input.focus();
  }
}

// ─── Date Range Picker sub-component ───────────────────────────────────────
interface DateRangePickerProps {
  startDate: string;
  endDate: string;
  minDate: string;
  maxEndDate?: string;
  startInputId: string;
  endInputId: string;
  onStartDateChange: (val: string) => void;
  onEndDateChange: (val: string) => void;
}
const DateRangePicker = ({
  startDate,
  endDate,
  minDate,
  maxEndDate,
  startInputId,
  endInputId,
  onStartDateChange,
  onEndDateChange,
}: DateRangePickerProps) => {
  const startRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLInputElement>(null);
  const endMin = startDate && startDate > minDate ? startDate : minDate;
  return (
    <div className="grid grid-cols-2 gap-2 sm:gap-4 bg-slate-950/40 p-3 sm:p-4 rounded-2xl border border-slate-800 min-w-0">
      {/* DAL */}
      <div className="space-y-1 min-w-0">
        <label
          htmlFor={startInputId}
          className="text-[10px] text-slate-500 uppercase font-black ml-1"
        >
          Dal
        </label>
        <div className="relative flex items-center min-w-0">
          <input
            ref={startRef}
            type="date"
            id={startInputId}
            min={minDate}
            value={startDate}
            onChange={(e) => {
              if (e.target.value < minDate) return;
              onStartDateChange(e.target.value);
            }}
            className="w-full min-w-0 bg-slate-900 border border-slate-700 rounded-xl py-2 pl-2 pr-12 text-white text-sm sm:text-base font-black font-mono text-left sm:text-center outline-none focus:border-indigo-500 transition-colors"
          />
          <button
            type="button"
            className="absolute right-0.5 top-1/2 -translate-y-1/2 z-dropdown cursor-pointer select-none pointer-events-auto flex items-center justify-center min-w-11 min-h-11 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 group"
            aria-label="Apri il calendario della data di inizio"
            onClick={() => openDatePicker(startRef.current)}
          >
            <span className="text-base" aria-hidden>
              📅
            </span>
          </button>
        </div>
      </div>
      {/* AL */}
      <div className="space-y-1 min-w-0">
        <label
          htmlFor={endInputId}
          className="text-[10px] text-slate-500 uppercase font-black ml-1"
        >
          Al
        </label>
        <div className="relative flex items-center min-w-0">
          <input
            ref={endRef}
            type="date"
            id={endInputId}
            min={endMin}
            max={maxEndDate || undefined}
            value={endDate}
            onChange={(e) => {
              if (e.target.value < endMin) return;
              if (maxEndDate && e.target.value > maxEndDate) return;
              onEndDateChange(e.target.value);
            }}
            className="w-full min-w-0 bg-slate-900 border border-slate-700 rounded-xl py-2 pl-2 pr-12 text-white text-sm sm:text-base font-black font-mono text-left sm:text-center outline-none focus:border-indigo-500 transition-colors"
          />
          <button
            type="button"
            className="absolute right-0.5 top-1/2 -translate-y-1/2 z-dropdown cursor-pointer select-none pointer-events-auto flex items-center justify-center min-w-11 min-h-11 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 group"
            aria-label="Apri il calendario della data di fine"
            onClick={() => openDatePicker(endRef.current)}
          >
            <span className="text-base" aria-hidden>
              📅
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

// Presentational step header — isMobile comes from parent (single responsive source).
const SectionHeader = ({
  num,
  title,
  isMobile,
}: {
  num: string;
  title: string;
  isMobile: boolean;
}) => {
  const titleStyle = useDynamicStyles('planner_step_title', isMobile);

  return (
    <div className="flex items-center gap-3 mb-3">
      <div className="w-8 h-8 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center font-display font-black text-indigo-400 text-lg shadow-lg shrink-0">
        {num}
      </div>
      <h4
        className={`${titleStyle || 'text-lg font-display font-bold text-[#facc15] tracking-tight uppercase drop-shadow-sm'} pt-0.5`}
      >
        {title}
      </h4>
      <div className="h-px flex-1 bg-gradient-to-r from-slate-700/50 to-transparent"></div>
    </div>
  );
};

export const AiPlannerForm = ({ onGenerate, isLoading, error }: Props) => {
  const { aiSession, updateAiSession } = useAiPlanner();

  const handleDestinationChange = useCallback(
    (next: { name: string; cityId: string }) => {
      updateAiSession({ destination: next.name, destinationCityId: next.cityId });
    },
    [updateAiSession],
  );
  const { openModal } = useModal();
  const { user } = useUser();
  const { evaluationNowMs } = usePlatformControl();
  const referralEnabled = useReferralProgramEnabled();
  const [isCustomDays, setIsCustomDays] = useState(
    () => Number.isInteger(aiSession.daysCount) && aiSession.daysCount > 7,
  );
  const [showDailyLogistics, setShowDailyLogistics] = useState(false);
  /** Stable unique prefix so labels/ids stay unique if the form mounts more than once. */
  const fieldIdPrefix = useId();
  const fieldId = (suffix: string) => `${fieldIdPrefix}-${suffix}`;
  const dailyLogisticsPanelId = fieldId('daily-logistics-panel');
  /**
   * Local duration writes: seq + expected daysCount identify the echo.
   * Tick forces the effect to run even when daysCount is unchanged (re-click same preset).
   * LIMIT: without a Context reset generation, reset with unchanged daysCount does not
   * force-sync isCustomDays via session "initial shape" (avoids false positives on manual restore).
   */
  const localDaysWriteSeqRef = useRef(0);
  const pendingLocalDaysWriteRef = useRef<{ seq: number; expectedDaysCount: number } | null>(null);
  const [localDaysWriteTick, setLocalDaysWriteTick] = useState(0);
  const prevDaysCountRef = useRef(aiSession.daysCount);
  const markLocalDaysWrite = (expectedDaysCount: number) => {
    localDaysWriteSeqRef.current += 1;
    pendingLocalDaysWriteRef.current = {
      seq: localDaysWriteSeqRef.current,
      expectedDaysCount,
    };
    setLocalDaysWriteTick(localDaysWriteSeqRef.current);
  };

  // Local duration echoes must not flip custom UI; external daysCount changes must.
  useEffect(() => {
    const days = aiSession.daysCount;
    const applyCustomFromDays = () => {
      if (!Number.isInteger(days) || days < MIN_TRIP_DAYS) {
        setIsCustomDays(true);
        return;
      }
      setIsCustomDays(days > 7);
    };

    const pending = pendingLocalDaysWriteRef.current;

    if (pending != null && pending.seq === localDaysWriteTick) {
      pendingLocalDaysWriteRef.current = null;
      if (days === pending.expectedDaysCount) {
        // Echo of our duration write (incl. no-op re-select of the same daysCount).
        prevDaysCountRef.current = days;
        return;
      }
      // Session days diverged from what we wrote — treat as external.
      prevDaysCountRef.current = days;
      applyCustomFromDays();
      return;
    }

    const daysChanged = prevDaysCountRef.current !== days;
    prevDaysCountRef.current = days;
    if (!daysChanged) return;

    applyCustomFromDays();
  }, [aiSession.daysCount, localDaysWriteTick]);

  void evaluationNowMs;
  const aiRuntimeStatus = getAiRuntimeStatus({
    userRole: user?.role ?? null,
    isAuthenticated: Boolean(user && user.role !== 'guest'),
  });
  const aiBlocked = !aiRuntimeStatus.available;
  /** CTA / disabled label — always derived from Runtime Status SoT (title, then fallback). */
  const aiUnavailableLabel = aiRuntimeStatus.title || 'AI non disponibile';

  // FETCH STYLES FROM DB CACHE — only valid AiTravelStyle ids, deduped
  const travelStyles = sanitizeTravelStylesConfig(
    getCachedSetting(SETTINGS_KEYS.TRAVEL_STYLES_CONFIG),
  );
  const activeTravelStyles = sessionTravelStyles(aiSession.styles);

  const isMobile = useMobileDetect();
  const textStyle = useDynamicStyles('planner_text', isMobile);
  const filterSectionLabel10Style = useDynamicStyles('filter_section_title', true);

  const logisticsDefaults = {
    startLocation: aiSession.startLocation,
    endLocation: aiSession.endLocation,
    startTime: aiSession.startTime,
    endTime: aiSession.endTime,
  };

  const handleGenerateClick = () => {
    onGenerate();
  };

  const minDate = formatCivilDate(new Date());

  const syncDates = (start: string, days: number) => {
    if (!start) return;
    if (!isCivilDateString(start)) return;
    if (start < minDate) return;
    if (!Number.isInteger(days) || days < MIN_TRIP_DAYS || days > MAX_TRIP_DAYS) return;
    const endDate = addCivilDays(start, days - 1);
    if (!endDate) return;
    updateAiSession({
      startDate: start,
      endDate,
    });
  };

  const writeDaysCount = (count: number, mode: 'preset' | 'custom') => {
    const safeCount = Math.min(MAX_TRIP_DAYS, Math.max(MIN_TRIP_DAYS, count));
    if (mode === 'custom') {
      setIsCustomDays(true);
    } else {
      setIsCustomDays(false);
    }
    markLocalDaysWrite(safeCount);
    updateAiSession({
      daysCount: safeCount,
      dailyLogistics: rebuildDailyLogisticsForDays(
        aiSession.dailyLogistics,
        safeCount,
        logisticsDefaults,
      ),
      ...(aiSession.startDate &&
      isCivilDateString(aiSession.startDate) &&
      aiSession.startDate >= minDate
        ? (() => {
            const endDate = addCivilDays(aiSession.startDate, safeCount - 1);
            return endDate ? { startDate: aiSession.startDate, endDate } : {};
          })()
        : {}),
    });
  };

  const handleManualIncrement = () => {
    if ((aiSession.daysCount || 0) >= MAX_TRIP_DAYS) {
      setIsCustomDays(true);
      return;
    }
    writeDaysCount((aiSession.daysCount || 0) + 1, 'custom');
  };

  const handleManualDecrement = () => {
    writeDaysCount((aiSession.daysCount || 0) - 1, 'custom');
  };

  const handleStartDateChange = (val: string) => {
    if (!isCivilDateString(val)) return;
    if (val < minDate) return;
    const days = aiSession.daysCount;
    // Transient empty custom days (0): update start only; never invent an end before start.
    if (!Number.isInteger(days) || days < MIN_TRIP_DAYS) {
      updateAiSession({
        startDate: val,
        ...(aiSession.endDate && aiSession.endDate < val ? { endDate: val } : {}),
      });
      return;
    }
    syncDates(val, days);
  };

  const handleEndDateChange = (val: string) => {
    if (!isCivilDateString(val)) return;
    if (val < minDate) return;
    const start = aiSession.startDate;
    // Without a valid start: store end only — never invent startDate or daysCount.
    if (!start || !isCivilDateString(start)) {
      updateAiSession({ endDate: val });
      return;
    }
    if (start < minDate) return;
    if (val < start) return;
    const span = civilDaysInclusive(start, val);
    if (span == null || span < MIN_TRIP_DAYS || span > MAX_TRIP_DAYS) return;
    markLocalDaysWrite(span);
    setIsCustomDays(span > 7);
    updateAiSession({
      endDate: val,
      daysCount: span,
      dailyLogistics: rebuildDailyLogisticsForDays(
        aiSession.dailyLogistics,
        span,
        logisticsDefaults,
      ),
    });
  };

  const maxEndDate =
    aiSession.startDate && isCivilDateString(aiSession.startDate) && aiSession.startDate >= minDate
      ? (addCivilDays(aiSession.startDate, MAX_TRIP_DAYS - 1) ?? undefined)
      : undefined;

  const handleToggleStyle = (styleId: string) => {
    if (!isAiTravelStyle(styleId)) return;

    if (styleId === 'balanced') {
      updateAiSession({ styles: sessionTravelStyles(['balanced']) });
      return;
    }

    const current = sessionTravelStyles(aiSession.styles);
    const withoutBalanced = current.includes('balanced') ? [] : [...current];
    const next = withoutBalanced.includes(styleId)
      ? withoutBalanced.filter((id) => id !== styleId)
      : [...withoutBalanced, styleId];

    updateAiSession({ styles: sessionTravelStyles(next) });
  };

  const updateDayLogistic = (
    dayIndex: number,
    field: DailyLogisticsEditableField,
    value: string,
  ) => {
    const days = aiSession.daysCount;
    // Transient empty / out-of-range duration: never invent sparse or incomplete rows.
    if (!Number.isInteger(days) || days < MIN_TRIP_DAYS || days > MAX_TRIP_DAYS) return;
    if (!Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex >= days) return;

    const coherent = isCoherentDailyLogisticsRows(aiSession.dailyLogistics, days);

    const newList: DailyLogistics[] = coherent
      ? [...aiSession.dailyLogistics]
      : rebuildDailyLogisticsForDays(aiSession.dailyLogistics, days, logisticsDefaults);

    if (!isCoherentDailyLogisticsRows(newList, days)) return;

    const current = newList[dayIndex];
    if (!isRenderableDailyLogisticsRow(current, dayIndex)) return;
    newList[dayIndex] = { ...current, dayIndex, [field]: value };

    if (field === 'end' && dayIndex < days - 1) {
      const next = newList[dayIndex + 1];
      if (!isRenderableDailyLogisticsRow(next, dayIndex + 1)) return;
      newList[dayIndex + 1] = { ...next, dayIndex: dayIndex + 1, start: value };
    }

    updateAiSession({ dailyLogistics: newList });
  };

  const currentDistanceIndex = DISTANCE_STEPS.indexOf(aiSession.globalMaxDistance);
  const sliderValue = currentDistanceIndex !== -1 ? currentDistanceIndex : 1;
  const buttonLabel = isLoading
    ? 'Analisi in corso...'
    : aiBlocked
      ? aiUnavailableLabel
      : 'Genera Itinerario Magico';

  // Defensive panel rows: coherent session data as-is; otherwise rebuild without crashing on sparse/malformed.
  const dailyLogisticsPanelRows = (() => {
    if (!showDailyLogistics) return [] as DailyLogistics[];
    const days = aiSession.daysCount;
    if (!Number.isInteger(days) || days < MIN_TRIP_DAYS || days > MAX_TRIP_DAYS) {
      return [] as DailyLogistics[];
    }
    if (isCoherentDailyLogisticsRows(aiSession.dailyLogistics, days)) {
      return aiSession.dailyLogistics;
    }
    return rebuildDailyLogisticsForDays(aiSession.dailyLogistics, days, logisticsDefaults);
  })();

  return (
    <div className="space-y-5 pb-6">
      <style>{`
                .slider-navigator::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 14px; height: 14px; background: #f97316; clip-path: polygon(100% 50%, 0% 0%, 25% 50%, 0% 100%); cursor: pointer; border: none; box-shadow: 0 0 10px rgba(249, 115, 22, 0.4); }
                .slider-clock::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 18px; height: 18px; background: #facc15; border-radius: 50%; border: 2px solid #854d0e; cursor: pointer; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23854d0e' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='10'/%3E%3Cpolyline points='12 6 12 12 16 14'/%3E%3C/svg%3E"); background-size: 65%; background-repeat: no-repeat; background-position: center; }
                input[type=number]::-webkit-inner-spin-button, input[type=number]::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
                input[type="date"]::-webkit-calendar-picker-indicator {
                  opacity: 0 !important;
                  display: none !important;
                  -webkit-appearance: none !important;
                }
                input[type="date"] {
                  appearance: none !important;
                  -webkit-appearance: none !important;
                }
            `}</style>

      {aiBlocked && <AiRuntimeBanner status={aiRuntimeStatus} className="mb-1" />}

      <section>
        <SectionHeader num="1" title="DOVE VUOI ANDARE" isMobile={isMobile} />
        <PlannerDestinationField
          destination={aiSession.destination}
          destinationCityId={aiSession.destinationCityId}
          onDestinationChange={handleDestinationChange}
          textStyle={textStyle}
        />
      </section>

      <section>
        <SectionHeader num="2" title="quando e quanto" isMobile={isMobile} />
        <div className="space-y-4">
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <legend className="sr-only">Durata viaggio</legend>
            <div className="flex justify-between items-end mb-1 px-1">
              <span className="text-[10px] font-black text-[#f97316] uppercase tracking-[0.2em] flex items-center gap-2">
                <Calendar className="w-3.5 h-3.5" aria-hidden /> Durata Viaggio
              </span>
              <label
                htmlFor={fieldId('custom-days')}
                className="text-[10px] font-black text-[#f97316] uppercase tracking-[0.2em] flex items-center gap-1"
              >
                GIORNI
              </label>
            </div>
            {/* Shared fixed height so presets and GIORNI match exactly (not only min-height). */}
            <div className="flex gap-1.5 sm:gap-2 items-stretch h-16 min-w-0">
              <div className="flex-1 min-w-0 h-full overflow-x-auto overscroll-x-contain touch-pan-x sm:overflow-visible [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
                <div className="flex gap-1 h-full w-max min-w-full sm:w-full">
                  {PRESET_TRIP_DAYS.map((d) => (
                    <button
                      type="button"
                      key={d}
                      onClick={() => writeDaysCount(d, 'preset')}
                      className={`h-full min-h-11 min-w-11 w-11 shrink-0 touch-manipulation rounded-lg font-black text-xs sm:text-sm border-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 sm:min-w-0 sm:w-auto sm:flex-1 ${aiSession.daysCount === d && !isCustomDays ? 'bg-indigo-600 text-white border-indigo-400 shadow-md' : 'bg-slate-950 text-slate-500 border-slate-800 hover:bg-slate-900'}`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className={`w-16 h-full shrink-0 rounded-lg border-2 transition-all bg-slate-900 flex flex-col overflow-hidden ${isCustomDays ? 'border-indigo-400' : 'border-slate-800'}`}
              >
                <div className="flex h-10 min-h-10 shrink-0 border-b border-slate-700/50">
                  <button
                    type="button"
                    onClick={handleManualDecrement}
                    aria-label="Diminuisci giorni di viaggio"
                    className="flex-1 min-w-0 min-h-10 touch-manipulation flex items-center justify-center hover:bg-slate-800 text-[#facc15] active:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500/60 text-lg font-black leading-none"
                  >
                    <span aria-hidden>−</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleManualIncrement}
                    aria-label="Aumenta giorni di viaggio"
                    className="flex-1 min-w-0 min-h-10 touch-manipulation flex items-center justify-center border-l border-slate-700/50 hover:bg-slate-800 text-[#facc15] active:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500/60 text-lg font-black leading-none"
                  >
                    <span aria-hidden>+</span>
                  </button>
                </div>
                <input
                  id={fieldId('custom-days')}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  value={isCustomDays ? aiSession.daysCount || '' : ''}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    if (raw === '') {
                      // Transient empty: clear duration + endDate so the visible interval
                      // cannot disagree with daysCount (generation already rejects days < 1).
                      setIsCustomDays(true);
                      markLocalDaysWrite(0);
                      updateAiSession({
                        daysCount: 0,
                        dailyLogistics: [],
                        endDate: '',
                      });
                      return;
                    }
                    const val = parseStrictTripDaysInput(raw);
                    if (val == null) return;
                    writeDaysCount(val, 'custom');
                  }}
                  onFocus={() => setIsCustomDays(true)}
                  onClick={() => setIsCustomDays(true)}
                  placeholder="Gg"
                  aria-label="Giorni di viaggio personalizzati"
                  className="flex-1 w-full min-h-0 bg-transparent text-white font-black text-center text-sm outline-none px-1 focus-visible:ring-2 focus-visible:ring-indigo-500/60 focus-visible:ring-inset"
                />
              </div>
            </div>
          </fieldset>

          <DateRangePicker
            startDate={aiSession.startDate}
            endDate={aiSession.endDate}
            minDate={minDate}
            maxEndDate={maxEndDate}
            startInputId={fieldId('date-dal')}
            endInputId={fieldId('date-al')}
            onStartDateChange={handleStartDateChange}
            onEndDateChange={handleEndDateChange}
          />
        </div>
      </section>

      <section>
        <SectionHeader num="3" title="logistica" isMobile={isMobile} />
        <div className="space-y-4">
          <div className="flex justify-between items-center mb-1 px-1">
            <button
              type="button"
              aria-expanded={showDailyLogistics}
              aria-controls={showDailyLogistics ? dailyLogisticsPanelId : undefined}
              onClick={() => {
                const next = !showDailyLogistics;
                setShowDailyLogistics(next);
                const days = aiSession.daysCount;
                if (
                  next &&
                  Number.isInteger(days) &&
                  days >= MIN_TRIP_DAYS &&
                  days <= MAX_TRIP_DAYS
                ) {
                  updateAiSession({
                    dailyLogistics: rebuildDailyLogisticsForDays(
                      aiSession.dailyLogistics,
                      days,
                      logisticsDefaults,
                    ),
                  });
                }
              }}
              className={`text-[10px] font-black uppercase tracking-widest flex items-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 rounded-sm ${showDailyLogistics ? 'text-[#facc15]' : 'text-slate-500 hover:text-slate-300'}`}
            >
              {showDailyLogistics ? (
                <ChevronUp className="w-4 h-4" aria-hidden />
              ) : (
                <ChevronDown className="w-4 h-4" aria-hidden />
              )}{' '}
              Configura giorni singoli (Opzionale)
            </button>
          </div>

          {!showDailyLogistics ? (
            <div className="space-y-4 animate-in fade-in slide-in-from-top-2">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label
                    htmlFor={fieldId('start-location')}
                    className="uppercase font-black ml-1 flex items-center gap-1 leading-tight"
                  >
                    <Navigation className="w-3 h-3 text-[#f97316]" aria-hidden />
                    <span className="text-[#f97316] text-[10px]">PARTENZA</span>
                    <span className="text-slate-500 text-[8px] font-bold tracking-wide opacity-70">
                      (Hotel, Aeroporto, ...)
                    </span>
                  </label>
                  <input
                    id={fieldId('start-location')}
                    value={aiSession.startLocation}
                    onChange={(e) => updateAiSession({ startLocation: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white text-xs outline-none font-bold focus:border-emerald-500 transition-colors"
                    placeholder="Es. Stazione Centrale"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor={fieldId('end-location')}
                    className="uppercase font-black ml-1 flex items-center gap-1 leading-tight"
                  >
                    <Flag className="w-3 h-3 text-[#f97316]" aria-hidden />
                    <span className="text-[#f97316] text-[10px]">ARRIVO</span>
                    <span className="text-slate-500 text-[8px] font-bold tracking-wide opacity-70">
                      (Hotel, Aeroporto, ...)
                    </span>
                  </label>
                  <input
                    id={fieldId('end-location')}
                    value={aiSession.endLocation}
                    onChange={(e) => updateAiSession({ endLocation: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white text-xs outline-none font-bold focus:border-red-500 transition-colors"
                    placeholder="Es. Hotel Centro"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 pt-2">
                <div className="space-y-1">
                  <label
                    htmlFor={fieldId('start-time')}
                    className="uppercase font-black ml-1 flex items-center gap-1 text-[10px] text-slate-500"
                  >
                    <Clock className="w-3 h-3" aria-hidden /> INIZIO TOUR
                  </label>
                  <input
                    id={fieldId('start-time')}
                    type="time"
                    value={aiSession.startTime}
                    onChange={(e) => updateAiSession({ startTime: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-800 rounded-xl p-2.5 text-white text-xs outline-none font-bold focus:border-indigo-500 transition-colors text-center"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor={fieldId('end-time')}
                    className="uppercase font-black ml-1 flex items-center gap-1 text-[10px] text-slate-500"
                  >
                    <Clock className="w-3 h-3" aria-hidden /> FINE TOUR
                  </label>
                  <input
                    id={fieldId('end-time')}
                    type="time"
                    value={aiSession.endTime}
                    onChange={(e) => updateAiSession({ endTime: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-800 rounded-xl p-2.5 text-white text-xs outline-none font-bold focus:border-indigo-500 transition-colors text-center"
                  />
                </div>
              </div>

              <div className="pt-2">
                <div className="flex justify-between items-end mb-2 px-1">
                  <label
                    htmlFor={fieldId('max-distance')}
                    className={`${filterSectionLabel10Style} flex items-center gap-2`}
                  >
                    <Navigation className="w-3.5 h-3.5" aria-hidden /> DISTANZA MASSIMA SPOSTAMENTI
                  </label>
                  <span className="text-sm font-black text-indigo-400">
                    {aiSession.globalMaxDistance} km
                  </span>
                </div>
                <input
                  id={fieldId('max-distance')}
                  type="range"
                  min="0"
                  max={DISTANCE_STEPS.length - 1}
                  step="1"
                  value={sliderValue}
                  onChange={(e) =>
                    updateAiSession({
                      globalMaxDistance: DISTANCE_STEPS[parseInt(e.target.value, 10)],
                    })
                  }
                  className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500 slider-navigator"
                />
                <div className="flex justify-between text-[8px] text-slate-600 mt-1 font-bold px-1">
                  <span>2km</span>
                  <span>30km</span>
                </div>
              </div>
            </div>
          ) : (
            <div
              id={dailyLogisticsPanelId}
              className="space-y-3 animate-in fade-in slide-in-from-top-2 max-h-80 overflow-y-auto custom-scrollbar pr-1"
            >
              {dailyLogisticsPanelRows.map((dayLog, position) => {
                if (!isRenderableDailyLogisticsRow(dayLog, position)) return null;
                return (
                  <div
                    key={dayLog.dayIndex}
                    className="p-4 bg-slate-950/60 border border-slate-800 rounded-2xl space-y-3 shadow-inner hover:border-indigo-500/30 transition-colors"
                  >
                    <div className="flex items-center gap-2 border-b border-slate-800 pb-2 mb-2">
                      <span className="bg-indigo-600 text-white text-[9px] font-black px-2 py-0.5 rounded uppercase shadow-sm">
                        GIORNO {dayLog.dayIndex + 1}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label
                          htmlFor={fieldId(`day-${dayLog.dayIndex}-start`)}
                          className="text-[8px] font-black text-slate-500 uppercase ml-1"
                        >
                          Partenza Da
                        </label>
                        <input
                          id={fieldId(`day-${dayLog.dayIndex}-start`)}
                          value={dayLog.start}
                          onChange={(e) =>
                            updateDayLogistic(dayLog.dayIndex, 'start', e.target.value)
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-[10px] text-white font-bold focus:border-indigo-500 outline-none"
                          placeholder="Luogo Start"
                        />
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor={fieldId(`day-${dayLog.dayIndex}-end`)}
                          className="text-[8px] font-black text-slate-500 uppercase ml-1"
                        >
                          Fine A
                        </label>
                        <input
                          id={fieldId(`day-${dayLog.dayIndex}-end`)}
                          value={dayLog.end}
                          onChange={(e) =>
                            updateDayLogistic(dayLog.dayIndex, 'end', e.target.value)
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-[10px] text-white font-bold focus:border-indigo-500 outline-none"
                          placeholder="Luogo End"
                        />
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor={fieldId(`day-${dayLog.dayIndex}-start-time`)}
                          className="text-[8px] font-black text-slate-500 uppercase ml-1"
                        >
                          Ore Inizio
                        </label>
                        <input
                          id={fieldId(`day-${dayLog.dayIndex}-start-time`)}
                          type="time"
                          value={dayLog.startTime}
                          onChange={(e) =>
                            updateDayLogistic(dayLog.dayIndex, 'startTime', e.target.value)
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-sm font-black text-white text-center font-mono focus:border-indigo-500 outline-none"
                        />
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor={fieldId(`day-${dayLog.dayIndex}-end-time`)}
                          className="text-[8px] font-black text-slate-500 uppercase ml-1"
                        >
                          Ore Fine
                        </label>
                        <input
                          id={fieldId(`day-${dayLog.dayIndex}-end-time`)}
                          type="time"
                          value={dayLog.endTime}
                          onChange={(e) =>
                            updateDayLogistic(dayLog.dayIndex, 'endTime', e.target.value)
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-sm font-black text-white text-center font-mono focus:border-indigo-500 outline-none"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section>
        <SectionHeader num="4" title="stile e ritmo" isMobile={isMobile} />
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
            {travelStyles.map((s) => {
              const selected = isAiTravelStyle(s.id) && activeTravelStyles.includes(s.id);
              return (
                <button
                  type="button"
                  key={s.id}
                  onClick={() => handleToggleStyle(s.id)}
                  aria-pressed={selected}
                  className={`p-2.5 sm:p-3 rounded-2xl border transition-all text-left flex items-center gap-2 sm:gap-3 min-h-[4.5rem] sm:min-h-20 h-auto relative overflow-hidden group ${selected ? 'bg-indigo-600 border-indigo-400 shadow-md ring-2 ring-indigo-400' : 'bg-[#0b0f1a] border-[#1e293b] hover:border-slate-600 hover:bg-slate-900'}`}
                >
                  {s.emoji ? (
                    <div
                      className="shrink-0 text-xl sm:text-2xl drop-shadow-md group-hover:scale-110 transition-transform duration-300"
                      aria-hidden
                    >
                      {s.emoji}
                    </div>
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-xs sm:text-sm font-black leading-tight line-clamp-2 break-words ${selected ? 'text-white' : 'text-slate-200'}`}
                    >
                      {s.label}
                    </div>
                    {s.desc ? (
                      <div
                        className={`text-[9px] font-bold leading-tight mt-0.5 line-clamp-2 break-words ${selected ? 'text-indigo-200' : 'text-slate-500'}`}
                      >
                        {s.desc}
                      </div>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="pt-2">
            <div className="flex justify-between items-end mb-2 px-1">
              <label
                htmlFor={fieldId('buffer-minutes')}
                className={`${filterSectionLabel10Style} flex items-center gap-2`}
              >
                <Coffee className="w-3.5 h-3.5" aria-hidden /> Pausa Relax tra le tappe
              </label>
              <span className="text-sm font-black text-amber-500">
                {aiSession.bufferMinutes} min
              </span>
            </div>
            <input
              id={fieldId('buffer-minutes')}
              type="range"
              min="0"
              max="60"
              step="5"
              value={aiSession.bufferMinutes}
              onChange={(e) => updateAiSession({ bufferMinutes: parseInt(e.target.value, 10) })}
              className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-amber-500 slider-clock"
            />
          </div>
        </div>
      </section>

      <section>
        <SectionHeader num="5" title="note extra" isMobile={isMobile} />
        <div className="space-y-4">
          <label htmlFor={fieldId('preferences')} className="sr-only">
            Note extra per l&apos;itinerario
          </label>
          <textarea
            id={fieldId('preferences')}
            value={aiSession.preferences}
            onChange={(e) => updateAiSession({ preferences: e.target.value })}
            placeholder="Es. Ho bambini piccoli, evitate percorsi troppo ripidi..."
            className={`w-full bg-slate-950 border border-slate-800 rounded-xl p-4 text-white text-sm focus:border-indigo-500 outline-none resize-none h-24 placeholder:text-slate-700 transition-all shadow-inner ${textStyle}`}
          />

          <div className="bg-indigo-900/10 border border-indigo-500/20 p-4 rounded-xl flex gap-3">
            <div className="p-2 bg-indigo-500/20 rounded-lg text-indigo-400 h-fit">
              <Lightbulb className="w-4 h-4" aria-hidden />
            </div>
            <div>
              <h5 className="text-[10px] font-black text-indigo-300 uppercase tracking-widest mb-1">
                CONSIGLIO PRO
              </h5>
              <p className="text-xs text-slate-400 leading-relaxed">
                Sfoglia le pagine della città per scoprire tappe uniche da aggiungere al diario!
              </p>
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div className="p-4 bg-red-900/30 border border-red-500/50 rounded-xl text-red-400 text-xs font-bold flex items-center gap-2 animate-in slide-in-from-top-2">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden /> {error}
        </div>
      )}

      <div className="flex flex-col items-center gap-3 pt-4">
        <button
          type="button"
          onClick={handleGenerateClick}
          disabled={isLoading || aiBlocked}
          className="w-full max-w-sm bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 text-white font-display font-bold uppercase tracking-[0.15em] py-4 rounded-[1.5rem] shadow-2xl shadow-indigo-900/50 flex items-center justify-center gap-3 transition-all transform hover:scale-[1.02] active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed text-sm border border-indigo-400/20"
        >
          {isLoading ? (
            <Loader2 className="w-5 h-5 animate-spin" aria-hidden />
          ) : (
            <Sparkles className="w-5 h-5" aria-hidden />
          )}
          {buttonLabel}
        </button>

        {!aiBlocked && (
          <div className="text-center w-full max-w-sm mx-auto mt-2">
            {referralEnabled ? (
              <div className="text-center text-xs text-slate-400">
                Desideri ottenere crediti extra gratuiti?{' '}
                <button
                  type="button"
                  onClick={() => openModal('userDashboard', { tab: 'referral' })}
                  className="text-amber-500 hover:text-amber-400 font-bold underline transition-colors"
                >
                  Clicca qui
                </button>
              </div>
            ) : null}

            <div className="relative py-2 mt-2">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-800"></div>
              </div>
              <div className="relative flex justify-center text-[9px] uppercase font-black text-slate-600 bg-[#020617] px-2 tracking-widest">
                Oppure
              </div>
            </div>

            <div className="flex flex-col items-center gap-1">
              <p className="text-[10px] text-indigo-300 font-bold uppercase tracking-wide">
                Vuoi crediti infiniti?
              </p>
              <button
                type="button"
                onClick={() => openModal('upgrade')}
                className="w-full bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-white font-bold py-2.5 rounded-xl shadow-lg shadow-amber-900/20 flex items-center justify-center gap-2 transition-all active:scale-95 text-xs uppercase tracking-wider"
              >
                <Crown className="w-4 h-4 fill-current" aria-hidden /> PASSA A PREMIUM
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
