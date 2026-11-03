import {
  Activity,
  AlertTriangle,
  CheckCircle,
  Database,
  History,
  Loader2,
  Terminal,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { StepReport } from '../../../hooks/admin/useAiTaskRunner';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onClearSession?: () => void;
  isProcessing: boolean;
  isRecovered?: boolean;
  sessionPersistenceFailed?: boolean;
  logs: string[];
  reports: StepReport[];
  cityName?: string;
}

export function formatMsToTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '-';
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds <= 0) return '-';
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  return `${seconds}s`;
}

function finiteDurationMs(value: number): number {
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

export function totalStepDurationMs(reports: readonly { durationMs: number }[]): number {
  return reports.reduce((total, report) => {
    const next = total + finiteDurationMs(report.durationMs);
    return Number.isFinite(next) ? next : total;
  }, 0);
}

/** Chiave stabile dal testo e dall'ordine di apparizione. I log sono solo in append. */
export function withOccurrenceKey<T>(items: readonly T[], label: (item: T) => string) {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const value = label(item);
    const occurrence = (seen.get(value) ?? 0) + 1;
    seen.set(value, occurrence);
    return { item, key: JSON.stringify([value, occurrence]) };
  });
}

type ProcessLogOutcome = 'recovered' | 'running' | 'completed' | 'partial' | 'failed' | 'not-run';

export function settledStepProgress(reports: readonly { status: string }[]): number {
  if (reports.length === 0) return 0;
  const settled = reports.filter(
    (report) =>
      report.status === 'success' || report.status === 'error' || report.status === 'skipped',
  ).length;
  return Math.round((settled / reports.length) * 100);
}

export function processLogOutcome(
  reports: readonly StepReport[],
  isProcessing: boolean,
  isRecovered: boolean,
  sessionPersistenceFailed = false,
): ProcessLogOutcome {
  if (isRecovered) return 'recovered';
  if (isProcessing) return 'running';
  if (reports.length === 0) return 'not-run';
  const success = reports.some((report) => report.status === 'success');
  const failed = reports.some((report) => report.status === 'error');
  const skipped = reports.some((report) => report.status === 'skipped');
  const pending = reports.some((report) => report.status === 'pending');
  const stuck = reports.some((report) => report.status === 'processing');
  let outcome: ProcessLogOutcome = 'not-run';
  if (reports.every((report) => report.status === 'success')) outcome = 'completed';
  else if (stuck) outcome = success ? 'partial' : 'failed';
  else if (reports.every((report) => report.status === 'skipped')) outcome = 'not-run';
  else if (success && (failed || skipped || pending)) outcome = 'partial';
  else if (failed) outcome = 'failed';
  if (sessionPersistenceFailed && outcome === 'completed') return 'partial';
  return outcome;
}

function isShown(element: HTMLElement): boolean {
  if (element.hidden || element.getAttribute('aria-hidden') === 'true') return false;
  if (element.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
  const style = window.getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  return element.getClientRects().length > 0;
}

function isDisabled(element: HTMLElement): boolean {
  return element.matches(':disabled') || element.getAttribute('aria-disabled') === 'true';
}

function isUsableFocusTarget(element: HTMLElement | null): element is HTMLElement {
  if (!element?.isConnected) return false;
  if (isDisabled(element) || element.tabIndex < 0) return false;
  return isShown(element);
}

function dialogFocusable(node: HTMLElement): HTMLElement[] {
  return [
    ...node.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex]'),
  ].filter((element) => {
    if (element.tabIndex < 0 || isDisabled(element)) return false;
    if (element.closest('[inert]')) return false;
    const tag = element.tagName;
    const interactive =
      tag === 'BUTTON' ||
      tag === 'A' ||
      tag === 'INPUT' ||
      tag === 'SELECT' ||
      tag === 'TEXTAREA' ||
      element.hasAttribute('tabindex');
    return interactive && isShown(element);
  });
}

export const ProcessLogModal = ({
  isOpen,
  onClose,
  onClearSession,
  isProcessing,
  isRecovered,
  sessionPersistenceFailed = false,
  logs,
  reports,
  cityName,
}: Props) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const logEndRef = useRef<HTMLDivElement>(null);
  const tableEndRef = useRef<HTMLTableRowElement>(null);
  const stickToLogEndRef = useRef(true);
  const stickToTableEndRef = useRef(true);
  const logRows = withOccurrenceKey(logs, (log) => log);
  const reportRows = withOccurrenceKey(reports, (report) => report.step);

  useEffect(() => {
    if (!isOpen) return;
    const active = document.activeElement;
    previousFocusRef.current = active instanceof HTMLElement ? active : null;
    const overlay = dialogRef.current?.parentElement;
    const changed: HTMLElement[] = [];
    if (overlay && overlay.parentElement === document.body) {
      for (const child of document.body.children) {
        if (!(child instanceof HTMLElement) || child === overlay || child.hasAttribute('inert')) {
          continue;
        }
        child.setAttribute('inert', '');
        changed.push(child);
      }
    }
    dialogRef.current?.focus();
    return () => {
      for (const element of changed) element.removeAttribute('inert');
      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      if (isUsableFocusTarget(previous)) previous.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const node = dialogRef.current;
    if (!node) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (node.closest('[inert]')) return;
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        if (!isProcessing) onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = dialogFocusable(node);
      if (focusable.length === 0) {
        event.preventDefault();
        node.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        return;
      }
      const active = document.activeElement;
      const inside = active instanceof Node && node.contains(active);
      if (!inside) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (event.shiftKey && (active === first || active === node)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, isProcessing, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    stickToLogEndRef.current = true;
    stickToTableEndRef.current = true;
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || logs.length === 0 || !stickToLogEndRef.current) return;
    logEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [isOpen, logs.length]);

  useEffect(() => {
    if (!isOpen || reports.length === 0 || !stickToTableEndRef.current) return;
    tableEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [isOpen, reports.length]);

  if (!isOpen) return null;

  const totalTimeMs = totalStepDurationMs(reports);
  const totalTimeFormatted = formatMsToTime(totalTimeMs);
  const successCount = reports.filter((report) => report.status === 'success').length;
  const settledCount = reports.filter(
    (report) =>
      report.status === 'success' || report.status === 'error' || report.status === 'skipped',
  ).length;
  const totalSteps = reports.length;
  const progressPercent = settledStepProgress(reports);
  const outcome = processLogOutcome(
    reports,
    isProcessing,
    Boolean(isRecovered),
    sessionPersistenceFailed,
  );
  const logsSavedInDatabase = reports.some(
    (report) => report.step === 'Finalizzazione & Log' && report.status === 'success',
  );
  const outcomeTitle =
    outcome === 'recovered'
      ? 'Sessione Ripristinata'
      : outcome === 'running'
        ? 'Generazione in Corso'
        : outcome === 'completed'
          ? 'Processo Completato'
          : outcome === 'partial'
            ? 'Completato parzialmente'
            : outcome === 'failed'
              ? 'Processo fallito'
              : 'Non eseguito';

  return createPortal(
    <div className="fixed inset-0 z-admin-modal flex h-[100dvh] max-h-[100dvh] items-center justify-center bg-black/95 p-4 backdrop-blur-md animate-in fade-in duration-300">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="process-log-title"
        aria-busy={isProcessing}
        tabIndex={-1}
        className="flex h-[min(90dvh,100%)] max-h-full min-h-0 w-full max-w-[95vw] flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl ring-1 ring-white/10 outline-none"
      >
        {/* HEADER */}
        <div
          className={`p-4 border-b ${outcome === 'recovered' || outcome === 'partial' || outcome === 'not-run' ? 'border-amber-500/50 bg-amber-950/20' : outcome === 'running' ? 'border-blue-500/30 bg-blue-950/10' : outcome === 'failed' ? 'border-red-500/40 bg-red-950/20' : 'border-emerald-500/30 bg-emerald-950/10'} flex justify-between items-center shrink-0 transition-colors duration-500`}
        >
          <div className="flex items-center gap-4">
            <div
              className={`p-2 rounded-lg ${outcome === 'recovered' || outcome === 'partial' || outcome === 'not-run' ? 'bg-amber-500/20 text-amber-500' : outcome === 'running' ? 'bg-blue-500/20 text-blue-500 animate-pulse' : outcome === 'failed' ? 'bg-red-500/20 text-red-400' : 'bg-emerald-500/20 text-emerald-500'}`}
            >
              {outcome === 'recovered' || outcome === 'partial' || outcome === 'not-run' ? (
                <History className="w-6 h-6" />
              ) : outcome === 'running' ? (
                <Activity className="w-6 h-6" />
              ) : outcome === 'failed' ? (
                <AlertTriangle className="w-6 h-6" />
              ) : (
                <CheckCircle className="w-6 h-6" />
              )}
            </div>
            <div>
              <h3
                id="process-log-title"
                className="font-black text-white text-lg uppercase tracking-wider flex items-center gap-2"
              >
                <span aria-live="polite">{outcomeTitle}</span>
                {isProcessing && (
                  <span className="text-xs bg-slate-800 text-slate-400 px-2 py-0.5 rounded border border-slate-700">
                    {progressPercent}%
                  </span>
                )}
              </h3>
              <p className="text-xs text-slate-400 font-mono flex items-center gap-2">
                Target: <span className="text-white font-bold">{cityName || 'Sconosciuto'}</span>
                <span className="text-slate-600">|</span>
                {isRecovered ? 'Processo Interrotto' : `Tempo Parziale: ${totalTimeFormatted}`}
              </p>
            </div>
          </div>
          {!isProcessing && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Chiudi"
              className="inline-flex min-h-11 min-w-11 items-center justify-center hover:bg-slate-800 rounded-full text-slate-400 hover:text-white transition-colors"
            >
              <X className="w-6 h-6" />
            </button>
          )}
        </div>

        {/* ALERT RECOVERY */}
        {isRecovered && (
          <div className="bg-amber-500/10 border-b border-amber-500/20 p-2 px-4 flex items-center justify-between text-xs text-amber-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" />
              <span>
                È stata rilevata una sessione precedente interrotta. I log mostrano lo stato al
                momento dell'interruzione.
              </span>
            </div>
            {onClearSession && !isProcessing && (
              <button
                type="button"
                onClick={onClearSession}
                className="min-h-11 text-[10px] font-bold uppercase bg-amber-900/30 hover:bg-amber-900/50 px-3 rounded border border-amber-500/30 flex items-center gap-1 transition-colors"
              >
                <Trash2 className="w-3 h-3" /> Scarta Sessione
              </button>
            )}
          </div>
        )}

        {/* SPLIT VIEW CONTENT */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
          {/* LEFT: CONSOLE (RAW) */}
          <div className="flex min-h-0 min-w-0 flex-[1.4] flex-col border-r border-slate-800 bg-[#050505] p-0 md:min-w-[300px]">
            <div className="bg-slate-900/50 p-2 border-b border-slate-800 flex justify-between items-center">
              <h4 className="text-slate-500 font-bold uppercase text-[10px] tracking-widest flex items-center gap-2">
                <Terminal className="w-3 h-3" /> Console Output
              </h4>
              <span className="text-[10px] text-slate-600 font-mono">{logs.length} linee</span>
            </div>
            <div
              className="min-h-0 flex-1 touch-pan-y space-y-1.5 overflow-y-auto scroll-smooth p-4 font-mono text-[11px]"
              onScroll={(event) => {
                const element = event.currentTarget;
                stickToLogEndRef.current =
                  element.scrollHeight - element.scrollTop - element.clientHeight < 48;
              }}
            >
              {logRows.map((row) => (
                <div
                  key={row.key}
                  className={`pb-1 border-b border-white/5 break-all ${row.item.includes('ERRORE') ? 'text-red-400 bg-red-900/10 p-1 rounded' : row.item.includes('✅') ? 'text-emerald-400' : row.item.includes('⏳') ? 'text-blue-400' : 'text-slate-300'}`}
                >
                  {row.item}
                </div>
              ))}
              <div ref={logEndRef} className="h-4" />
            </div>
          </div>

          {/* RIGHT: STRUCTURED TABLE */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-slate-900 md:min-w-[350px]">
            <div className="bg-slate-900 p-2 border-b border-slate-800 flex justify-between items-center">
              <h4 className="text-slate-400 font-bold uppercase text-[10px] tracking-widest flex items-center gap-2">
                <Timer className="w-3 h-3 text-indigo-400" /> Report Strutturato
              </h4>
              <span className="text-[10px] text-indigo-400 font-bold bg-indigo-900/20 px-2 py-0.5 rounded border border-indigo-500/20">
                {settledCount} / {totalSteps} conclusi · {successCount} riusciti
              </span>
            </div>

            <div
              className="custom-scrollbar relative min-h-0 flex-1 overflow-auto scroll-smooth p-0 [touch-action:pan-x_pan-y]"
              onScroll={(event) => {
                const element = event.currentTarget;
                stickToTableEndRef.current =
                  element.scrollHeight - element.scrollTop - element.clientHeight < 48;
              }}
            >
              <table className="w-full min-w-[40rem] text-left border-collapse">
                <caption className="sr-only">Report degli step del processo di generazione</caption>
                <thead className="bg-slate-950 text-slate-500 text-[9px] uppercase font-bold sticky top-0 z-floating-panel shadow-sm">
                  <tr>
                    <th scope="col" className="p-3 border-b border-slate-800">
                      Step Operativo
                    </th>
                    <th scope="col" className="p-3 border-b border-slate-800 text-center">
                      Stato
                    </th>
                    <th scope="col" className="p-3 border-b border-slate-800 text-center">
                      Elementi
                    </th>
                    <th scope="col" className="p-3 border-b border-slate-800 text-right">
                      Durata
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50 text-xs">
                  {reportRows.map((row) => {
                    const rep = row.item;
                    return (
                      <tr
                        key={row.key}
                        className={`transition-all duration-500 ${rep.status === 'processing' ? 'bg-blue-900/10' : rep.status === 'success' ? 'bg-emerald-900/5' : rep.status === 'error' ? 'bg-red-900/10' : ''}`}
                      >
                        <td
                          className="p-3 text-slate-300 font-medium border-l-2 border-transparent"
                          style={{
                            borderLeftColor:
                              rep.status === 'processing'
                                ? '#3b82f6'
                                : rep.status === 'success'
                                  ? '#10b981'
                                  : rep.status === 'error'
                                    ? '#ef4444'
                                    : 'transparent',
                          }}
                        >
                          <div className="flex items-center gap-2">
                            <span className="min-w-0">
                              {rep.step}
                              {(rep.status === 'error' || rep.status === 'skipped') &&
                              rep.details ? (
                                <span className="mt-1 block text-[10px] font-normal text-slate-400 break-all">
                                  {rep.details}
                                </span>
                              ) : null}
                            </span>
                            {rep.status === 'processing' && (
                              <Loader2 className="w-3 h-3 animate-spin text-blue-500 ml-auto shrink-0" />
                            )}
                          </div>
                        </td>
                        <td className="p-3 text-center">
                          {rep.status === 'success' && (
                            <span className="text-emerald-500 bg-emerald-900/20 px-2 py-0.5 rounded text-[10px] font-bold uppercase">
                              Fatto
                            </span>
                          )}
                          {rep.status === 'error' && (
                            <span
                              className="text-red-500 bg-red-900/20 px-2 py-0.5 rounded text-[10px] font-bold uppercase"
                              title={rep.details}
                            >
                              Errore
                            </span>
                          )}
                          {rep.status === 'pending' && (
                            <span className="text-slate-600 text-[10px] uppercase font-bold opacity-50">
                              In Coda
                            </span>
                          )}
                          {rep.status === 'skipped' && (
                            <span
                              className="text-amber-200/90 bg-amber-950/40 px-2 py-0.5 rounded text-[10px] font-bold uppercase"
                              title={rep.details}
                            >
                              Non eseguito
                            </span>
                          )}
                          {rep.status === 'processing' && (
                            <span className="text-blue-500 text-[9px] uppercase font-bold animate-pulse">
                              Eseguo...
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-center font-mono text-white">
                          {rep.status === 'success' ? (
                            rep.details ? (
                              <span className="text-[10px] font-bold text-slate-300 bg-slate-800 px-2 py-1 rounded">
                                {rep.details}
                              </span>
                            ) : rep.itemsCount > 0 ? (
                              <span className="font-bold">{rep.itemsCount}</span>
                            ) : (
                              '-'
                            )
                          ) : (
                            ''
                          )}
                        </td>
                        <td className="p-3 text-right font-mono text-slate-400">
                          {finiteDurationMs(rep.durationMs) > 0
                            ? formatMsToTime(rep.durationMs)
                            : ''}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="bg-slate-950/50 font-bold border-t-2 border-slate-800">
                    <td
                      className="p-3 text-right text-slate-300 uppercase tracking-widest"
                      colSpan={3}
                    >
                      TEMPO TOTALE:
                    </td>
                    <td className="p-3 text-right text-emerald-400 font-mono text-sm">
                      {totalTimeFormatted}
                    </td>
                  </tr>
                  <tr ref={tableEndRef}>
                    <td colSpan={4} className="h-0 p-0">
                      <span className="sr-only">Fine del report</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* FOOTER ACTIONS */}
        <div
          className={`p-4 border-t ${outcome === 'recovered' || outcome === 'partial' || outcome === 'not-run' ? 'border-amber-500/30 bg-amber-950/10' : outcome === 'running' ? 'border-blue-500/30 bg-blue-950/10' : outcome === 'failed' ? 'border-red-500/30 bg-red-950/10' : 'border-slate-800 bg-slate-900'} text-center shrink-0 transition-colors duration-500`}
        >
          {isProcessing ? (
            <div className="flex flex-col items-center justify-center gap-3 py-2">
              <div className="flex items-center gap-3 text-blue-400 font-bold uppercase tracking-widest text-sm animate-pulse">
                <Loader2 className="w-5 h-5 animate-spin" />
                Lavoro in corso... Non chiudere la finestra
              </div>
              <div
                role="progressbar"
                aria-valuenow={progressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Avanzamento degli step già conclusi, riusciti, falliti o saltati"
                className="w-full max-w-md h-1.5 bg-slate-800 rounded-full overflow-hidden"
              >
                <div
                  className="h-full bg-gradient-to-r from-blue-500 to-indigo-600 transition-all duration-500 ease-out"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <p className="text-[10px] text-slate-500">
                A fine processo i log restano in questa sessione. Il database li riceve solo se la
                finalizzazione riesce.
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between animate-in slide-in-from-bottom-4">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Database
                  className={`w-4 h-4 ${outcome === 'completed' && logsSavedInDatabase ? 'text-emerald-500' : 'text-slate-500'}`}
                />
                {outcome === 'completed' && logsSavedInDatabase
                  ? 'Log salvati localmente e nel database.'
                  : 'Log disponibili in questa sessione.'}
              </div>
              <button
                type="button"
                onClick={onClose}
                className={`min-h-11 w-full px-6 py-3 text-white rounded-xl font-black text-sm uppercase tracking-widest transition-colors shadow-lg flex items-center justify-center gap-2 sm:w-auto ${outcome === 'completed' ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-900/30' : outcome === 'failed' ? 'bg-red-700 hover:bg-red-600' : 'bg-slate-700 hover:bg-slate-600'}`}
              >
                {outcome === 'completed' ? <CheckCircle className="w-5 h-5" /> : null}
                {outcome === 'recovered' ? 'Chiudi recupero' : 'Chiudi e aggiorna'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
