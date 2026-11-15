import { AlertCircle, AlertTriangle, Crown, Lock, LogIn, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CloseButton } from '@/components/ui/controls/CloseButton';
import { LAYOUT } from '@/constants/layout';
import { Z_MODAL, Z_MODAL_NESTED, Z_OVERLAY } from '@/constants/zIndex';
import { useAiPlanner } from '@/context/AiPlannerContext';
import { useModal } from '@/context/ModalContext';
import { useDialogFocusTrap } from '@/hooks/useDialogFocusTrap';
import { useGlobalModalEscape } from '@/hooks/useGlobalModalEscape';
import { useAiGeneration } from '../../hooks/useAiGeneration';
import { useDynamicStyles } from '../../hooks/useDynamicStyles';
import { useSystemMessage } from '../../hooks/useSystemMessage';
import type { User } from '../../types/index';
import { AiLoadingScreen, GenerationLoader } from '../aiPlanner/AiLoadingScreen';
import { AiPlannerForm } from '../aiPlanner/AiPlannerForm';
import { AiPlannerTimeline } from '../aiPlanner/AiPlannerTimeline';

// Re-export loader for compatibility
export { AiLoadingScreen, GenerationLoader };

const MODAL_DIALOG_FOCUS =
  'outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  defaultCity?: string;
  user?: User;
}

export const AiItineraryModal = ({ isOpen, onClose, defaultCity = '', user }: Props) => {
  const { aiSession, updateAiSession, resetAiSession } = useAiPlanner();
  const { openModal } = useModal();
  const guestTitleId = useId();
  const mainTitleId = useId();
  const validationTitleId = useId();
  const quotaTitleId = useId();
  const errorTitleId = useId();

  const guestDialogRef = useRef<HTMLDivElement>(null);
  const mainDialogRef = useRef<HTMLDivElement>(null);
  const validationDialogRef = useRef<HTMLDivElement>(null);
  const quotaDialogRef = useRef<HTMLDivElement>(null);
  const errorDialogRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  /** When true, skip restoring opener focus (hand-off to auth/upgrade). */
  const skipOpenerRestoreRef = useRef(false);

  // DB CONTENT FOR GUEST BLOCK — templates are plain strings (titleTemplate / bodyTemplate).
  const { getText: getBlockMessage } = useSystemMessage('guest_ai_block');
  const blockMsg = getBlockMessage();

  // DYNAMIC STYLES
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < LAYOUT.BREAKPOINTS.LG : false,
  );
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < LAYOUT.BREAKPOINTS.LG);
    check();
    window.addEventListener('resize', check, { passive: true });
    return () => window.removeEventListener('resize', check);
  }, []);

  const titleStyle = useDynamicStyles('planner_title', isMobile);

  const {
    loading,
    error,
    showValidationAlert,
    setShowValidationAlert,
    showQuotaAlert,
    setShowQuotaAlert,
    quotaLimit,
    errorModal,
    setErrorModal,
    generatePlan,
    applyPlanToItinerary,
    cancelGeneration,
  } = useAiGeneration({ onClose });

  const isGuest = !user || user.role === 'guest';

  // Ordinary close: abort in-flight generation so a hidden session cannot be overwritten later.
  // Hand-offs (auth/upgrade) also close the Planner; cancel is intentional and safe there.
  const handlePlannerClose = useCallback(() => {
    cancelGeneration();
    onClose();
  }, [cancelGeneration, onClose]);

  useEffect(() => {
    if (isOpen) return;
    cancelGeneration();
  }, [isOpen, cancelGeneration]);

  // Single foreground dialog for focus trap.
  // Guest renders only the guest dialog — never elevate nested alerts that are not mounted.
  // For authenticated users, alerts are mutually exclusive in useAiGeneration.
  const foregroundDialog = !isOpen
    ? null
    : isGuest
      ? 'guest'
      : errorModal
        ? 'error'
        : showQuotaAlert
          ? 'quota'
          : showValidationAlert
            ? 'validation'
            : 'main';

  const nestedAlertOpen =
    foregroundDialog === 'validation' ||
    foregroundDialog === 'quota' ||
    foregroundDialog === 'error';

  const prevForegroundRef = useRef(foregroundDialog);
  /** Tracks prior isOpen so opener is captured only on closed → open, not on every open render. */
  const wasPlannerOpenRef = useRef(false);

  // Capture opener in useLayoutEffect BEFORE focus-trap useEffects can move focus into the dialog.
  // Only on closed → open; keep for the whole session. Hand-off uses skipOpenerRestoreRef.
  useLayoutEffect(() => {
    if (isOpen) {
      if (!wasPlannerOpenRef.current) {
        const active = document.activeElement;
        openerRef.current = active instanceof HTMLElement ? active : null;
        wasPlannerOpenRef.current = true;
      }
      return;
    }

    wasPlannerOpenRef.current = false;
    const opener = openerRef.current;
    openerRef.current = null;
    if (skipOpenerRestoreRef.current) {
      skipOpenerRestoreRef.current = false;
      return;
    }
    if (opener?.isConnected && typeof opener.focus === 'function') {
      opener.focus();
    }
  }, [isOpen]);

  // ESC exclusive to the foreground dialog only (priority via foregroundDialog).
  useGlobalModalEscape(foregroundDialog === 'validation', () => setShowValidationAlert(false));
  useGlobalModalEscape(foregroundDialog === 'quota', () => setShowQuotaAlert(false));
  useGlobalModalEscape(foregroundDialog === 'error', () => setErrorModal(null));
  useGlobalModalEscape(
    foregroundDialog === 'main' || foregroundDialog === 'guest',
    handlePlannerClose,
  );

  // Focus traps (useEffect): run after opener capture layout effect on the same open tick.
  useDialogFocusTrap(foregroundDialog === 'guest', guestDialogRef, false);
  useDialogFocusTrap(foregroundDialog === 'main', mainDialogRef, loading);
  useDialogFocusTrap(foregroundDialog === 'validation', validationDialogRef, false);
  useDialogFocusTrap(foregroundDialog === 'quota', quotaDialogRef, false);
  useDialogFocusTrap(foregroundDialog === 'error', errorDialogRef, false);

  // Sync inert / aria-hidden before paint so the main trap never focuses an inert subtree.
  // On nested → main, clear isolation first; useDialogFocusTrap then focuses a usable control.
  useLayoutEffect(() => {
    const el = mainDialogRef.current;
    const prev = prevForegroundRef.current;
    prevForegroundRef.current = foregroundDialog;

    if (!el) return;

    if (nestedAlertOpen) {
      el.inert = true;
      el.setAttribute('aria-hidden', 'true');
      return;
    }

    el.inert = false;
    el.removeAttribute('aria-hidden');

    const returnedFromNested = prev === 'validation' || prev === 'quota' || prev === 'error';
    if (returnedFromNested && foregroundDialog === 'main' && !loading) {
      // If focus was left on a detached nested node/body, park it on the dialog so Tab works.
      const active = document.activeElement;
      if (
        !(active instanceof Node) ||
        !el.contains(active) ||
        (active instanceof HTMLElement && active.closest('[inert]'))
      ) {
        el.focus();
      }
    }
  }, [foregroundDialog, nestedAlertOpen, loading]);

  // Hand-off helpers: mark skip BEFORE closing so the opener-restore effect never steals
  // focus from the auth/upgrade modal that openModal will show next.
  const handOffToAuth = useCallback(() => {
    skipOpenerRestoreRef.current = true;
    handlePlannerClose();
    openModal('auth');
  }, [handlePlannerClose, openModal]);

  const handOffToUpgrade = useCallback(() => {
    setShowQuotaAlert(false);
    skipOpenerRestoreRef.current = true;
    handlePlannerClose();
    openModal('upgrade');
  }, [handlePlannerClose, openModal, setShowQuotaAlert]);

  // Pre-fill City (name only; PlannerDestinationField resolves a unique manifest id when possible)
  useEffect(() => {
    if (isOpen && !aiSession.destination && !aiSession.destinationCityId && defaultCity) {
      updateAiSession({ destination: defaultCity, destinationCityId: '' });
    }
  }, [isOpen, defaultCity, aiSession.destination, aiSession.destinationCityId, updateAiSession]);

  if (!isOpen) return null;

  // --- BLOCCO GUEST: plain text from system messages (no HTML / no dangerouslySetInnerHTML) ---
  if (isGuest) {
    return createPortal(
      <div
        className="td-modal-overlay bg-slate-950/90 backdrop-blur-xl animate-in fade-in flex justify-center p-0 md:p-4 overflow-y-auto pointer-events-auto"
        style={{ zIndex: Z_OVERLAY }}
        role="presentation"
      >
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          className="absolute inset-0 h-full w-full cursor-default border-0 bg-transparent p-0"
          onClick={handlePlannerClose}
        />
        <div
          ref={guestDialogRef}
          className={`relative bg-slate-900 w-full max-w-md p-8 rounded-[2rem] border border-indigo-500/30 shadow-2xl flex flex-col items-center text-center animate-in zoom-in-95 my-auto pointer-events-auto ${MODAL_DIALOG_FOCUS}`}
          style={{ zIndex: Z_MODAL }}
          role="dialog"
          aria-modal={foregroundDialog === 'guest'}
          aria-labelledby={guestTitleId}
          tabIndex={-1}
        >
          <CloseButton
            onClose={handlePlannerClose}
            position="absolute"
            variant="ghost"
            size="sm"
            withEscape={false}
          />

          <div className="w-20 h-20 bg-indigo-500/20 rounded-full flex items-center justify-center border-4 border-indigo-500/50 shadow-[0_0_30px_rgba(99,102,241,0.4)] mb-6">
            <Lock className="w-10 h-10 text-indigo-400" aria-hidden />
          </div>

          <h3 id={guestTitleId} className="text-2xl font-display font-bold text-white mb-3">
            {blockMsg.title || 'Funzionalità Esclusiva'}
          </h3>
          <p className="text-slate-300 text-sm leading-relaxed mb-8 whitespace-pre-line">
            {blockMsg.body || 'Il Magic Planner AI è riservato agli utenti registrati.'}
          </p>

          <button
            type="button"
            onClick={handOffToAuth}
            className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-3.5 rounded-xl shadow-lg flex items-center justify-center gap-2 transition-transform active:scale-95 uppercase tracking-wide text-xs"
          >
            <LogIn className="w-4 h-4" aria-hidden /> Accedi o Registrati
          </button>

          <p className="text-[10px] text-slate-500 mt-4">
            La registrazione è gratuita e richiede meno di 1 minuto.
          </p>
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      className="td-modal-overlay bg-slate-950/90 backdrop-blur-xl animate-in fade-in pointer-events-auto flex items-center justify-center p-0 md:p-4"
      style={{ zIndex: Z_OVERLAY }}
      role="presentation"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className="absolute inset-0 h-full w-full cursor-default border-0 bg-transparent p-0"
        onClick={handlePlannerClose}
      />
      {/* 1. VALIDATION ALERT — only the foreground nested dialog is exposed */}
      {foregroundDialog === 'validation' && (
        <div
          className="absolute inset-0 flex items-center justify-center p-6 bg-black/90 backdrop-blur-md animate-in fade-in pointer-events-auto"
          style={{ zIndex: Z_MODAL_NESTED }}
          role="presentation"
        >
          <div
            ref={validationDialogRef}
            className={`relative bg-slate-900 border-2 border-amber-500 p-8 md:p-10 rounded-[2rem] w-full max-w-lg shadow-2xl animate-in zoom-in-95 text-center flex flex-col items-center gap-6 pointer-events-auto ${MODAL_DIALOG_FOCUS}`}
            style={{ zIndex: Z_MODAL_NESTED }}
            role="dialog"
            aria-modal="true"
            aria-labelledby={validationTitleId}
            tabIndex={-1}
          >
            <div className="w-24 h-24 bg-amber-500/20 rounded-full flex items-center justify-center border-4 border-amber-500/50 shadow-[0_0_40px_rgba(245,158,11,0.4)]">
              <AlertTriangle className="w-12 h-12 text-amber-500 animate-pulse" aria-hidden />
            </div>
            <div>
              <h3
                id={validationTitleId}
                className="text-3xl font-display font-black text-white mb-3 tracking-wide"
              >
                Dati Mancanti
              </h3>
              <p className="text-lg text-slate-300 leading-relaxed">
                Per generare l&apos;itinerario perfetto, abbiamo bisogno di sapere{' '}
                <strong className="text-white border-b-2 border-amber-500">dove</strong> vuoi andare
                e <strong className="text-white border-b-2 border-amber-500">quando</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowValidationAlert(false)}
              className="w-full bg-amber-500 hover:bg-amber-400 text-black font-black text-lg py-4 rounded-2xl transition-transform active:scale-95 uppercase tracking-widest shadow-xl"
            >
              Ho Capito
            </button>
          </div>
        </div>
      )}

      {/* 2. QUOTA EXCEEDED ALERT */}
      {foregroundDialog === 'quota' && (
        <div
          className="absolute inset-0 flex items-center justify-center p-6 bg-black/90 backdrop-blur-md animate-in fade-in pointer-events-auto"
          style={{ zIndex: Z_MODAL_NESTED }}
          role="presentation"
        >
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            className="absolute inset-0 h-full w-full cursor-default border-0 bg-transparent p-0"
            onClick={() => setShowQuotaAlert(false)}
          />
          <div
            ref={quotaDialogRef}
            className={`bg-slate-900 border-2 border-red-500 p-8 rounded-[2rem] w-full max-w-md shadow-2xl relative animate-in zoom-in-95 text-center flex flex-col items-center gap-6 pointer-events-auto ${MODAL_DIALOG_FOCUS}`}
            style={{ zIndex: Z_MODAL_NESTED }}
            role="dialog"
            aria-modal="true"
            aria-labelledby={quotaTitleId}
            tabIndex={-1}
          >
            <div className="w-20 h-20 bg-red-500/20 rounded-full flex items-center justify-center border-4 border-red-500/50 shadow-[0_0_40px_rgba(239,68,68,0.4)]">
              <Lock className="w-10 h-10 text-red-500" aria-hidden />
            </div>
            <div>
              <h3
                id={quotaTitleId}
                className="text-2xl font-display font-black text-white mb-2 tracking-wide"
              >
                Crediti Smart Esauriti
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed mb-4">
                L&apos;analisi profonda dell&apos;itinerario richiede crediti{' '}
                <strong>Gemini Pro (Smart)</strong>. Hai raggiunto il tuo limite giornaliero di{' '}
                <strong className="text-red-400">{quotaLimit}</strong> crediti.
              </p>

              <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 text-xs text-slate-400">
                <p>
                  <strong>Vuoi continuare senza limiti?</strong>
                  <br />
                  Passa al piano <strong>Traveler Pro</strong> per sbloccare l&apos;AI avanzata
                  illimitata.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3 w-full">
              <button
                type="button"
                onClick={handOffToUpgrade}
                className="w-full bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 text-white font-bold py-3 rounded-xl shadow-lg flex items-center justify-center gap-2 transition-transform active:scale-95 uppercase text-xs tracking-widest"
              >
                <Crown className="w-4 h-4 fill-current" aria-hidden /> Upgrade a Pro
              </button>
              <button
                type="button"
                onClick={() => setShowQuotaAlert(false)}
                className="w-full bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold py-3 rounded-xl transition-colors text-xs uppercase"
              >
                Attendi domani
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. ERROR MODAL */}
      {foregroundDialog === 'error' && errorModal && (
        <div
          className="absolute inset-0 flex items-center justify-center p-6 bg-black/90 backdrop-blur-md animate-in fade-in pointer-events-auto"
          style={{ zIndex: Z_MODAL_NESTED }}
          role="presentation"
        >
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            className="absolute inset-0 h-full w-full cursor-default border-0 bg-transparent p-0"
            onClick={() => setErrorModal(null)}
          />
          <div
            ref={errorDialogRef}
            className={`bg-slate-900 border-2 border-red-500 p-8 rounded-[2rem] w-full max-w-md shadow-2xl relative animate-in zoom-in-95 text-center flex flex-col items-center gap-6 pointer-events-auto ${MODAL_DIALOG_FOCUS}`}
            style={{ zIndex: Z_MODAL_NESTED }}
            role="dialog"
            aria-modal="true"
            aria-labelledby={errorTitleId}
            tabIndex={-1}
          >
            <div className="w-20 h-20 bg-red-500/20 rounded-full flex items-center justify-center border-4 border-red-500/50 shadow-[0_0_30px_rgba(239,68,68,0.4)]">
              <AlertCircle className="w-10 h-10 text-red-500" aria-hidden />
            </div>
            <div>
              <h3
                id={errorTitleId}
                className="text-2xl font-display font-black text-white mb-3 tracking-wide"
              >
                {errorModal.title}
              </h3>
              <p className="text-base text-slate-300 leading-relaxed font-mono text-xs bg-black/50 p-3 rounded-lg border border-red-900/50 break-words whitespace-pre-wrap">
                {errorModal.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setErrorModal(null)}
              className="w-full bg-red-600 hover:bg-red-500 text-white font-bold py-3 rounded-xl transition-transform active:scale-95 uppercase tracking-widest shadow-xl"
            >
              Chiudi
            </button>
          </div>
        </div>
      )}

      <div
        ref={mainDialogRef}
        className={`relative bg-slate-900 w-full max-w-2xl h-full md:max-h-[92vh] md:rounded-[2rem] border-0 md:border border-indigo-500/30 shadow-2xl overflow-hidden flex flex-col animate-in slide-in-from-bottom-5 duration-500 ${
          foregroundDialog === 'main' ? 'pointer-events-auto' : 'pointer-events-none'
        } ${MODAL_DIALOG_FOCUS}`}
        style={{ zIndex: Z_MODAL }}
        role="dialog"
        aria-modal={foregroundDialog === 'main'}
        aria-labelledby={mainTitleId}
        tabIndex={foregroundDialog === 'main' ? -1 : undefined}
      >
        {loading && <AiLoadingScreen onCancel={cancelGeneration} />}

        <div className="flex justify-between items-center px-6 py-4 border-b border-slate-800 bg-[#0f172a]/80 backdrop-blur-md shrink-0 relative">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-gradient-to-br from-indigo-600 to-purple-600 rounded-xl shadow-xl shadow-indigo-900/40">
              <Sparkles className="w-6 h-6 text-white animate-pulse" aria-hidden />
            </div>
            <div>
              <h3
                id={mainTitleId}
                className={
                  titleStyle || 'text-xl font-display font-bold text-white uppercase tracking-wider'
                }
              >
                Magic Planner AI
              </h3>
              <p className="text-slate-500 text-[9px] font-black uppercase tracking-[0.2em]">
                Touring Diary Intelligence
              </p>
            </div>
          </div>
          <CloseButton onClose={handlePlannerClose} withEscape={false} />
        </div>

        <div className="flex-1 overflow-y-auto p-6 custom-scrollbar bg-slate-900 relative">
          {!aiSession.generatedPlan ? (
            <AiPlannerForm onGenerate={generatePlan} isLoading={loading} error={error} />
          ) : (
            <AiPlannerTimeline
              onApply={applyPlanToItinerary}
              onReset={resetAiSession}
              activeStyles={aiSession.styles}
            />
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
