import { AlertTriangle, Info, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CloseButton } from '@/components/ui/controls/CloseButton';
import type { CityDeleteOptions } from '../../../types/index';
import {
  CITY_DELETE_CHOICES,
  DEFAULT_CITY_DELETE_OPTIONS,
  setCityDeleteKeep,
} from './deleteCityOptionsState';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (options: CityDeleteOptions) => void;
  cityName: string;
  /** Operazione di eliminazione già avviata: non chiude e non rinvia. */
  busy?: boolean;
}

function getFocusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null);
}

function KeepSwitch({
  detailId,
  titleId,
  on,
  disabled,
  onChange,
}: {
  detailId: string;
  titleId: string;
  on: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={titleId}
      aria-describedby={detailId}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="inline-flex h-11 w-16 shrink-0 items-center justify-center rounded-full touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
    >
      <span
        className={`relative h-8 w-16 rounded-full transition-colors ${on ? 'bg-emerald-600' : 'bg-slate-700'}`}
      >
        <span
          className={`absolute inset-y-0 flex items-center text-[10px] font-black ${on ? 'left-2 text-white' : 'right-2 text-slate-300'}`}
        >
          {on ? 'ON' : 'OFF'}
        </span>
        <span
          aria-hidden="true"
          className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow ${on ? 'left-9' : 'left-1'}`}
        />
        <span className="sr-only">{on ? 'ON, conserva' : 'OFF, non conserva'}</span>
      </span>
    </button>
  );
}

export const DeleteCityOptionsModal = ({
  isOpen,
  onClose,
  onConfirm,
  cityName,
  busy = false,
}: Props) => {
  const [options, setOptions] = useState(DEFAULT_CITY_DELETE_OPTIONS);
  const [isConfirming, setIsConfirming] = useState(false);
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setOptions(DEFAULT_CITY_DELETE_OPTIONS);
    setIsConfirming(false);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const activeEl = document.activeElement;
    openerRef.current = activeEl instanceof HTMLElement ? activeEl : null;

    const dialog = dialogRef.current;
    const focusRaf = requestAnimationFrame(() => {
      if (!dialog) return;
      const focusable = getFocusableElements(dialog);
      if (focusable.length > 0) {
        focusable[0].focus();
      } else {
        dialog.focus();
      }
    });

    return () => {
      cancelAnimationFrame(focusRaf);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const focusable = getFocusableElements(dialog);
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const activeEl = document.activeElement;
      if (event.shiftKey && (activeEl === first || activeEl === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && activeEl === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || dialog.contains(target)) return;
      const focusable = getFocusableElements(dialog);
      (focusable[0] ?? dialog).focus();
    };

    dialog.addEventListener('keydown', handleKeyDown);
    document.addEventListener('focusin', handleFocusIn);

    return () => {
      dialog.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      const opener = openerRef.current;
      openerRef.current = null;
      if (
        opener instanceof HTMLElement &&
        document.contains(opener) &&
        typeof opener.focus === 'function' &&
        !opener.hasAttribute('disabled')
      ) {
        opener.focus();
      }
    }
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-admin-modal flex items-center justify-center p-4 bg-black/90 backdrop-blur-md animate-in fade-in">
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className="absolute inset-0 h-full w-full cursor-default border-0 bg-transparent p-0"
        onClick={() => {
          if (!busy) onClose();
        }}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className="relative bg-slate-900 w-full max-w-lg max-h-[calc(100dvh-2rem)] rounded-2xl border border-red-500/30 shadow-2xl flex flex-col overflow-hidden outline-none"
      >
        <CloseButton
          onClose={onClose}
          variant="primary"
          position="absolute"
          withEscape={!busy}
          disabled={busy}
          className="disabled:opacity-40"
        />

        <div className="p-6 pr-16 border-b border-slate-800 bg-red-950/10 flex gap-4 items-start shrink-0">
          <div className="p-3 bg-red-500/10 rounded-xl border border-red-500/30 text-red-500 shrink-0">
            <Trash2 className="w-8 h-8" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3
              id={titleId}
              className="text-xl font-bold text-white font-display uppercase tracking-wide"
            >
              Elimina {cityName}
            </h3>
            <p id={descriptionId} className="text-xs text-red-300 font-medium mt-1">
              Questa azione rimuoverà la città dal database.
            </p>
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-4 overflow-y-auto min-h-0 flex-1">
          <div className="bg-indigo-900/20 border border-indigo-500/30 p-4 rounded-xl flex gap-3">
            <Info className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-xs text-indigo-200 leading-relaxed">
              <strong>Nota dati staging (OSM):</strong> le righe di importazione non vengono
              cancellate. Restano collegate e ricevono il nome della città come etichetta di
              recupero: una città ricreata con lo stesso nome può riassegnarle. Un nome uguale a
              quello di un’altra città può riassegnare anche le sue etichette. Le segnalazioni non
              vengono cancellate. Se la città viene rimossa del tutto, resta la segnalazione e si
              azzera solo il collegamento alla città.
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex justify-end px-3">
              <span className="w-16 text-center text-[10px] font-black uppercase tracking-widest text-slate-400">
                CONSERVA
              </span>
            </div>
            {CITY_DELETE_CHOICES.map((choice) => {
              const kept = options[choice.key];
              const choiceTitleId = `${titleId}-${choice.key}`;
              const choiceDetailId = `${descriptionId}-${choice.key}`;
              return (
                <div
                  key={choice.key}
                  className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-950 p-3"
                >
                  <div className="min-w-0 flex-1">
                    <div id={choiceTitleId} className="text-sm font-bold text-white">
                      {choice.title}
                    </div>
                    <p id={choiceDetailId} className="text-xs text-slate-500 leading-snug">
                      {choice.detail}
                    </p>
                  </div>
                  <KeepSwitch
                    titleId={choiceTitleId}
                    detailId={choiceDetailId}
                    on={kept}
                    disabled={busy}
                    onChange={(next) =>
                      setOptions((prev) => setCityDeleteKeep(prev, choice.key, next))
                    }
                  />
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-4 bg-slate-950 border-t border-slate-800 flex flex-col-reverse sm:flex-row sm:justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="w-full sm:w-auto min-h-11 px-4 py-3 rounded-xl font-bold uppercase text-xs text-slate-400 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-800 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Annulla
          </button>
          {!isConfirming ? (
            <button
              type="button"
              onClick={() => setIsConfirming(true)}
              disabled={busy}
              className="w-full sm:w-auto min-h-11 px-6 py-3 rounded-xl font-bold uppercase text-xs text-white bg-red-600 hover:bg-red-500 shadow-lg shadow-red-900/20 transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Procedi con Eliminazione
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onConfirm(options)}
              disabled={busy}
              className="w-full sm:w-auto min-h-11 px-6 py-3 rounded-xl font-black uppercase text-xs text-white bg-red-600 hover:bg-red-500 shadow-lg animate-pulse flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <AlertTriangle className="w-4 h-4" aria-hidden="true" /> Conferma Definitiva
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
