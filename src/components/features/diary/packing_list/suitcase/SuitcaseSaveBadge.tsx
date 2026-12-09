import { AlertTriangle, Check, Cloud, RefreshCw } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Z_POPOVER } from '@/constants/zIndex';
import type { DocumentSavePhase } from '@/domain/save/documentSaveTypes';
import { formatItalianDate, formatItalianTimeWithSeconds } from '@/utils/dateFormatters';

const SYNCED_LABEL_DURATION_MS = 5000;
const NO_SESSION_SAVE_LABEL = 'Nessun nuovo salvataggio in questa sessione';

interface SuitcaseSaveBadgeProps {
  documentId: string;
  phase: DocumentSavePhase;
  lastSavedAt: number | null;
  lastError: string | null;
}

interface SaveObservation {
  documentId: string;
  phase: DocumentSavePhase;
  lastSavedAt: number | null;
}

interface CompletedSave {
  documentId: string;
  timestamp: number;
}

const isValidTimestamp = (value: number | null): value is number =>
  value !== null && Number.isFinite(value) && value > 0;

export const SuitcaseSaveBadge: React.FC<SuitcaseSaveBadgeProps> = ({
  documentId,
  phase,
  lastSavedAt,
  lastError,
}) => {
  const tooltipId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const wrapperRef = useRef<HTMLFieldSetElement | null>(null);
  const tooltipRef = useRef<HTMLSpanElement | null>(null);
  const previousRef = useRef<SaveObservation>({ documentId, phase, lastSavedAt });
  const pendingSavedAtRef = useRef<number | null>(null);
  const pinnedTooltipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [completedSave, setCompletedSave] = useState<CompletedSave | null>(null);
  const [showSyncedLabel, setShowSyncedLabel] = useState(false);
  const [pinnedTooltipDocumentId, setPinnedTooltipDocumentId] = useState<string | null>(null);
  const [tooltipPosition, setTooltipPosition] = useState<{ top: number; left: number } | null>(
    null,
  );

  const clearPinnedTooltipTimer = useCallback(() => {
    if (pinnedTooltipTimerRef.current) {
      clearTimeout(pinnedTooltipTimerRef.current);
      pinnedTooltipTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    const previous = previousRef.current;
    const observation = { documentId, phase, lastSavedAt };

    if (previous.documentId !== documentId) {
      clearPinnedTooltipTimer();
      setPinnedTooltipDocumentId(null);
      previousRef.current = observation;
      pendingSavedAtRef.current = null;
      setCompletedSave(null);
      setShowSyncedLabel(false);
      return;
    }

    if (
      phase === 'saving' &&
      previous.lastSavedAt !== lastSavedAt &&
      isValidTimestamp(lastSavedAt)
    ) {
      pendingSavedAtRef.current = lastSavedAt;
    }

    const completedTimestamp = pendingSavedAtRef.current ?? lastSavedAt;
    const completedSuccessfully =
      previous.phase === 'saving' &&
      (phase === 'synced' || phase === 'dirty') &&
      isValidTimestamp(completedTimestamp) &&
      (pendingSavedAtRef.current !== null || previous.lastSavedAt !== lastSavedAt);

    if (completedSuccessfully && isValidTimestamp(completedTimestamp)) {
      setCompletedSave({ documentId, timestamp: completedTimestamp });
      pendingSavedAtRef.current = null;
    } else if (phase === 'error') {
      pendingSavedAtRef.current = null;
    }
    previousRef.current = observation;
  }, [clearPinnedTooltipTimer, documentId, lastSavedAt, phase]);

  useEffect(() => {
    if (!completedSave || completedSave.documentId !== documentId) return;

    setShowSyncedLabel(true);
    const timer = setTimeout(() => {
      setShowSyncedLabel(false);
    }, SYNCED_LABEL_DURATION_MS);

    return () => clearTimeout(timer);
  }, [completedSave, documentId]);

  useEffect(
    () => () => {
      if (pinnedTooltipTimerRef.current) clearTimeout(pinnedTooltipTimerRef.current);
    },
    [],
  );

  const savedAt = completedSave?.documentId === documentId ? completedSave.timestamp : null;
  const formattedSavedAt = isValidTimestamp(savedAt)
    ? `Salvato il ${formatItalianDate(savedAt)} alle ${formatItalianTimeWithSeconds(savedAt)}`
    : null;
  const isOpen = pinnedTooltipDocumentId === documentId;
  const isSaving = phase === 'saving';
  const isSynced = phase === 'synced';
  const isDirty = phase === 'dirty';
  const isError = phase === 'error';

  useLayoutEffect(() => {
    if (!isOpen) return;

    const updatePosition = () => {
      const trigger = triggerRef.current;
      const tooltip = tooltipRef.current;
      if (!trigger || !tooltip) return;

      const triggerRect = trigger.getBoundingClientRect();
      const tooltipRect = tooltip.getBoundingClientRect();
      const edgeGap = 8;
      const maxLeft = Math.max(edgeGap, window.innerWidth - tooltipRect.width - edgeGap);
      const left = Math.min(
        maxLeft,
        Math.max(edgeGap, triggerRect.left + (triggerRect.width - tooltipRect.width) / 2),
      );
      const aboveTop = triggerRect.top - tooltipRect.height - edgeGap;
      const maxTop = Math.max(edgeGap, window.innerHeight - tooltipRect.height - edgeGap);
      const top = aboveTop >= edgeGap ? aboveTop : Math.min(maxTop, triggerRect.bottom + edgeGap);

      setTooltipPosition({ top, left });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    document.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      document.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen]);

  const openPinnedTooltip = () => {
    clearPinnedTooltipTimer();
    setPinnedTooltipDocumentId(documentId);
    pinnedTooltipTimerRef.current = setTimeout(() => {
      pinnedTooltipTimerRef.current = null;
      setPinnedTooltipDocumentId(null);
    }, SYNCED_LABEL_DURATION_MS);
  };

  const statusLabel = isError
    ? lastError?.trim() || 'Errore di salvataggio'
    : isSaving
      ? 'Salvataggio in corso'
      : isDirty
        ? 'Modifiche da salvare'
        : isSynced
          ? (formattedSavedAt ?? NO_SESSION_SAVE_LABEL)
          : NO_SESSION_SAVE_LABEL;

  const tooltipText = isError
    ? `${statusLabel}${formattedSavedAt ? `. ${formattedSavedAt}` : ''}`
    : isSaving
      ? `Salvataggio in corso${formattedSavedAt ? `. ${formattedSavedAt}` : ''}`
      : isDirty
        ? `Modifiche non salvate${formattedSavedAt ? `. ${formattedSavedAt}` : ''}`
        : isSynced
          ? (formattedSavedAt ?? statusLabel)
          : statusLabel;

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      clearPinnedTooltipTimer();
      setPinnedTooltipDocumentId(null);
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [clearPinnedTooltipTimer, isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        (wrapperRef.current?.contains(target) || tooltipRef.current?.contains(target))
      ) {
        return;
      }
      clearPinnedTooltipTimer();
      setPinnedTooltipDocumentId(null);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [clearPinnedTooltipTimer, isOpen]);

  return (
    <fieldset
      ref={wrapperRef}
      aria-label="Stato del salvataggio"
      className="relative m-0 inline-flex min-w-0 shrink-0 items-center border-0 p-0"
    >
      <legend className="sr-only">Stato del salvataggio</legend>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Stato del salvataggio: ${statusLabel}`}
        aria-describedby={isOpen ? tooltipId : undefined}
        aria-expanded={isOpen}
        aria-controls={tooltipId}
        className="inline-flex h-11 w-11 shrink-0 touch-manipulation items-center justify-center rounded-full text-slate-300 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70 lg:h-8 lg:w-8"
        onClick={() => {
          const nextOpen = !isOpen;
          if (nextOpen) {
            openPinnedTooltip();
          } else {
            clearPinnedTooltipTimer();
            setPinnedTooltipDocumentId(null);
          }
        }}
      >
        <span className="relative inline-flex" aria-hidden="true">
          <Cloud className={`h-4 w-4 ${isError ? 'text-rose-300' : 'text-slate-400'}`} />
          {isSaving && (
            <RefreshCw className="absolute -right-1.5 -top-1.5 h-2.5 w-2.5 animate-spin text-indigo-300 motion-reduce:animate-none" />
          )}
          {isSynced && (
            <span className="absolute -right-1.5 -top-1.5 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500">
              <Check className="h-2.5 w-2.5 shrink-0 text-white" strokeWidth={3} />
            </span>
          )}
          {isError && (
            <AlertTriangle className="absolute -right-1.5 -top-1.5 h-2.5 w-2.5 text-rose-300" />
          )}
          {isDirty && (
            <span className="absolute -right-1 -top-1 h-2 w-2 animate-pulse rounded-full bg-amber-400 motion-reduce:animate-none" />
          )}
        </span>
      </button>
      {showSyncedLabel && (isSynced || isDirty) && formattedSavedAt && (
        <span
          className="whitespace-nowrap text-[10px] font-semibold tabular-nums text-white motion-reduce:transition-none lg:hidden"
          aria-live="polite"
        >
          {formattedSavedAt}
        </span>
      )}
      {showSyncedLabel && (isSynced || isDirty) && formattedSavedAt && (
        <span
          className="hidden whitespace-nowrap text-[10px] font-semibold tabular-nums text-white motion-reduce:transition-none lg:inline"
          aria-live="polite"
        >
          {formattedSavedAt}
        </span>
      )}
      {typeof document !== 'undefined' &&
        createPortal(
          <span
            ref={tooltipRef}
            id={tooltipId}
            role="tooltip"
            aria-hidden={!isOpen}
            className={`fixed w-64 max-w-[calc(100vw-1rem)] max-h-[calc(100vh-1rem)] overflow-y-auto rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium leading-relaxed text-slate-100 shadow-xl transition-opacity motion-reduce:transition-none ${
              isOpen ? 'visible opacity-100' : 'invisible opacity-0 pointer-events-none'
            }`}
            style={{
              top: tooltipPosition?.top ?? 0,
              left: tooltipPosition?.left ?? 0,
              zIndex: Z_POPOVER,
            }}
          >
            {tooltipText}
          </span>,
          document.body,
        )}
    </fieldset>
  );
};
