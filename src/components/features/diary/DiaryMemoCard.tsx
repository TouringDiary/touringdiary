import { Link2, Paperclip, Trash2 } from 'lucide-react';
import type React from 'react';
import { useLayoutEffect, useRef } from 'react';
import { useDynamicStyles } from '@/hooks/useDynamicStyles';
import type { ItineraryItem } from '@/types';
import { DiaryTimeWheel } from './DiaryTimeWheel';
import { TL_LINE_X, TL_RAIL_W } from './timelineLayout';

interface DiaryMemoCardProps {
  item: ItineraryItem;
  onMemoClick: (linkedId: string) => void;
  onRemove: (id: string) => void;
  onSetEditingTime: (id: string | null) => void;
  isMobile: boolean;
  editingTimeId: string | null;
  onTimeChange: (id: string, time: string) => void;
  isFirstNode?: boolean;
  isLastNode?: boolean;
}

export const DiaryMemoCard: React.FC<DiaryMemoCardProps> = ({
  item,
  onMemoClick,
  onRemove,
  onSetEditingTime,
  isMobile,
  editingTimeId,
  onTimeChange,
  isFirstNode,
  isLastNode,
}) => {
  const timeButtonRef = useRef<HTMLButtonElement>(null);
  const timeEditorWasOpenRef = useRef(false);
  const timeSlotStyle = useDynamicStyles('diary_time_slot', isMobile);
  const editingTime = editingTimeId === item.id;

  useLayoutEffect(() => {
    if (editingTime) {
      timeEditorWasOpenRef.current = true;
      return;
    }
    if (!timeEditorWasOpenRef.current) return;
    timeEditorWasOpenRef.current = false;
    if (document.activeElement === document.body) {
      timeButtonRef.current?.focus({ preventScroll: true });
    }
  }, [editingTime]);

  // LAYOUT RIGIDO PER ALLINEAMENTO GRIGLIA — rispecchia ItineraryItemCard:
  // 1. Timeline (linea + nodo): w-14
  // 2. Colonna Orario: w-12
  // 3. Colonna Contenuto: Flex-1

  return (
    <div className="flex w-full h-[1.75rem] group relative z-floating-panel mb-0 items-center">
      {/* 1. TIMELINE RAIL: stessa geometria calcolata delle tappe; il nodo è SULLA linea */}
      <div
        className="shrink-0 relative h-full pointer-events-none"
        style={{ width: `${TL_RAIL_W}px` }}
      >
        <div
          className="absolute top-0 bottom-0 w-[2px] -translate-x-1/2 bg-stone-300 lg:bg-stone-400 z-0"
          style={{ left: `${TL_LINE_X}px` }}
        />
        {isFirstNode && (
          <div
            className="absolute top-0 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-stone-400 ring-4 ring-[#e7e5e4] z-10"
            style={{ left: `${TL_LINE_X}px` }}
          />
        )}
        {isLastNode && (
          <div
            className="absolute bottom-0 -translate-x-1/2 translate-y-1/2 w-2.5 h-2.5 rounded-full bg-stone-400 ring-4 ring-[#e7e5e4] z-10"
            style={{ left: `${TL_LINE_X}px` }}
          />
        )}
        <div
          className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-[27px] h-[27px] lg:w-[23px] lg:h-[23px] rounded-full bg-[#e7e5e4] border border-stone-300 shadow-sm flex items-center justify-center z-20"
          style={{ left: `${TL_LINE_X}px` }}
        >
          <Paperclip className="w-3 h-3 text-stone-500 transform -rotate-45" />
        </div>
      </div>

      {/* 2. COLONNA ORARIO & CONTENUTO */}
      <div className="flex-1 flex items-center gap-0 min-w-0 h-full">
        {/* 3a. ORARIO */}
        <div className="w-12 flex items-center justify-center shrink-0 h-full">
          <button
            type="button"
            ref={timeButtonRef}
            aria-expanded={editingTime}
            aria-haspopup="dialog"
            onClick={() => onSetEditingTime(editingTime ? null : item.id)}
            className={`${timeSlotStyle} leading-[1.75rem] h-full flex items-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-600 ${
              editingTime ? 'shadow-[inset_0_-2px_0_0_#d97706]' : ''
            }`}
            aria-label={item.timeSlotStr ? `Modifica orario ${item.timeSlotStr}` : 'Imposta orario'}
          >
            {item.timeSlotStr || '--:--'}
          </button>
          <DiaryTimeWheel
            isOpen={editingTime}
            onClose={() => onSetEditingTime(null)}
            onConfirm={(time: string) => onTimeChange(item.id, time)}
            anchorRef={timeButtonRef}
            value={item.timeSlotStr}
            timeClassName={timeSlotStyle}
          />
        </div>

        {/* 3b. CARD MEMO — il salto alla risorsa è un bottone, la rimozione è un bottone fratello */}
        <div
          className={`group/card relative ml-1 flex h-[1.75rem] flex-1 items-center justify-between overflow-hidden rounded-lg border border-slate-200 bg-slate-50 px-3 shadow-sm transition-all ${
            item.linkedResourceId ? 'hover:border-indigo-200 hover:bg-white hover:shadow-md' : ''
          }`}
        >
          <div className="absolute left-0 top-0 h-full w-0.5 bg-indigo-400/50" aria-hidden="true" />

          {item.linkedResourceId ? (
            <button
              type="button"
              onClick={() => {
                const linkedId = item.linkedResourceId;
                if (linkedId) onMemoClick(linkedId);
              }}
              className="flex h-full min-w-0 flex-1 items-center gap-2 bg-transparent text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-indigo-600"
            >
              <span className="flex h-full min-w-0 items-center truncate font-serif text-xs italic leading-[1.75rem] text-slate-600">
                Nota:{' '}
                <span className="ml-1 font-semibold not-italic text-slate-800">
                  {item.poi.name}
                </span>
              </span>
              <Link2 className="h-3 w-3 shrink-0 text-indigo-300" aria-hidden="true" />
            </button>
          ) : (
            <div className="flex h-full min-w-0 flex-1 items-center">
              <span className="flex h-full min-w-0 items-center truncate font-serif text-xs italic leading-[1.75rem] text-slate-600">
                Nota:{' '}
                <span className="ml-1 font-semibold not-italic text-slate-800">
                  {item.poi.name}
                </span>
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => onRemove(item.id)}
            className="rounded p-1 text-slate-300 opacity-100 transition-colors hover:text-stone-700 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-stone-700 [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover/card:opacity-100"
            aria-label="Rimuovi memo"
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
