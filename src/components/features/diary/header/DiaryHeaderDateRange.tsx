import { Pencil, X } from 'lucide-react';
import type React from 'react';
import { useId, useRef } from 'react';
import { CustomCalendar } from '@/components/common/CustomCalendar';
import type { Itinerary } from '@/types';
import { DiaryHeaderUndoRedo } from './DiaryHeaderUndoRedo';

interface DiaryHeaderDateRangeProps {
  itinerary: Itinerary;
  displayStartDate: string;
  setDisplayStartDate: (v: string) => void;
  handleDateBlur: (e: React.FocusEvent<HTMLInputElement>, type: 'startDate' | 'endDate') => void;
  isStartCalendarOpen: boolean;
  setIsStartCalendarOpen: (v: boolean) => void;
  setIsEndCalendarOpen: (v: boolean) => void;
  minDateStr: string;
  handleLocalDateChange: (type: 'startDate' | 'endDate', val: string) => void;
  setDateToClear: (v: 'startDate' | 'endDate' | null) => void;
  highlightDates: boolean;
  displayEndDate: string;
  setDisplayEndDate: (v: string) => void;
  isEndCalendarOpen: boolean;
  endMinDateStr: string;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
}

export const DiaryHeaderDateRange: React.FC<DiaryHeaderDateRangeProps> = ({
  itinerary,
  displayStartDate,
  setDisplayStartDate,
  handleDateBlur,
  isStartCalendarOpen,
  setIsStartCalendarOpen,
  setIsEndCalendarOpen,
  minDateStr,
  handleLocalDateChange,
  setDateToClear,
  highlightDates,
  displayEndDate,
  setDisplayEndDate,
  isEndCalendarOpen,
  endMinDateStr,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
}) => {
  // Anchor refs for portaled calendar positioning.
  // The calendar portals to document.body (escaping TravelDiary's overflow-hidden).
  // Positioning is calculated from these refs via getBoundingClientRect().
  const startAnchorRef = useRef<HTMLDivElement>(null);
  const endAnchorRef = useRef<HTMLDivElement>(null);
  const startDateId = useId();
  const endDateId = useId();
  const fieldClass =
    'h-full w-full bg-transparent pl-1 pr-7 text-left font-mono text-xs font-bold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-300 md:pl-0 md:pr-0 md:text-center md:text-sm';
  const calendarButtonClass =
    'pointer-events-auto absolute right-2 top-1/2 z-dropdown flex h-6 w-6 -translate-y-1/2 cursor-pointer select-none items-center justify-center border-0 bg-transparent p-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-300 group';
  const labelClass =
    'm-0 flex h-full w-8 shrink-0 items-center justify-center border-r border-slate-600/50 bg-slate-900/30 md:w-10';

  return (
    <div className="flex w-full min-w-0 items-center gap-3">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="flex-1 min-w-0" ref={startAnchorRef}>
          <div
            className={`flex items-center bg-slate-800 rounded border h-9 overflow-hidden ${highlightDates ? 'border-red-500 ring-2 ring-red-500 animate-pulse' : 'border-slate-700'}`}
          >
            <label htmlFor={startDateId} className={labelClass}>
              <span className="text-[10px] font-bold text-amber-500 uppercase leading-none">
                Dal
              </span>
            </label>
            <div className="relative flex-1 h-full">
              <input
                id={startDateId}
                type="text"
                placeholder="GG/MM/AAAA"
                className={fieldClass}
                value={displayStartDate}
                onChange={(e) => setDisplayStartDate(e.target.value)}
                onBlur={(e) => handleDateBlur(e, 'startDate')}
              />
              <button
                type="button"
                aria-label={isStartCalendarOpen ? 'Chiudi calendario' : 'Apri calendario'}
                className={calendarButtonClass}
                onClick={(e) => {
                  e.stopPropagation();
                  if (isStartCalendarOpen) {
                    setIsStartCalendarOpen(false);
                  } else {
                    setIsStartCalendarOpen(true);
                    setIsEndCalendarOpen(false);
                  }
                }}
              >
                {isStartCalendarOpen ? (
                  <X className="w-4 h-4 text-red-500" />
                ) : (
                  <>
                    <span className="text-base group-hover:hidden">📅</span>
                    <Pencil className="w-4 h-4 text-amber-500 hidden group-hover:block" />
                  </>
                )}
              </button>
            </div>
          </div>
          <CustomCalendar
            isOpen={isStartCalendarOpen}
            value={itinerary.startDate}
            minDateStr={minDateStr}
            maxDateStr={itinerary.endDate || undefined}
            onChange={(val) => handleLocalDateChange('startDate', val)}
            onClose={() => setIsStartCalendarOpen(false)}
            onClearRequest={() => setDateToClear('startDate')}
            anchorRef={startAnchorRef}
          />
        </div>
        <div className="flex-1 min-w-0" ref={endAnchorRef}>
          <div
            className={`flex items-center bg-slate-800 rounded border h-9 overflow-hidden ${highlightDates ? 'border-red-500 ring-2 ring-red-500 animate-pulse' : 'border-slate-700'}`}
          >
            <label htmlFor={endDateId} className={labelClass}>
              <span className="text-[10px] font-bold text-amber-500 uppercase leading-none">
                Al
              </span>
            </label>
            <div className="relative flex-1 h-full">
              <input
                id={endDateId}
                type="text"
                placeholder="GG/MM/AAAA"
                className={fieldClass}
                value={displayEndDate}
                onChange={(e) => setDisplayEndDate(e.target.value)}
                onBlur={(e) => handleDateBlur(e, 'endDate')}
              />
              <button
                type="button"
                aria-label={isEndCalendarOpen ? 'Chiudi calendario' : 'Apri calendario'}
                className={calendarButtonClass}
                onClick={(e) => {
                  e.stopPropagation();
                  if (isEndCalendarOpen) {
                    setIsEndCalendarOpen(false);
                  } else {
                    setIsEndCalendarOpen(true);
                    setIsStartCalendarOpen(false);
                  }
                }}
              >
                {isEndCalendarOpen ? (
                  <X className="w-4 h-4 text-red-500" />
                ) : (
                  <>
                    <span className="text-base group-hover:hidden">📅</span>
                    <Pencil className="w-4 h-4 text-amber-500 hidden group-hover:block" />
                  </>
                )}
              </button>
            </div>
          </div>
          <CustomCalendar
            isOpen={isEndCalendarOpen}
            value={itinerary.endDate}
            minDateStr={endMinDateStr}
            align="right"
            onChange={(val) => handleLocalDateChange('endDate', val)}
            onClose={() => setIsEndCalendarOpen(false)}
            onClearRequest={() => setDateToClear('endDate')}
            anchorRef={endAnchorRef}
          />
        </div>
      </div>

      <div className="flex shrink-0 items-center">
        <DiaryHeaderUndoRedo onUndo={onUndo} onRedo={onRedo} canUndo={canUndo} canRedo={canRedo} />
      </div>
    </div>
  );
};
