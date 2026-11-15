import { Store } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { CloseButton } from '@/components/ui/controls/CloseButton';
import { Z_MODAL, Z_OVERLAY } from '@/constants/zIndex';
import { useGlobalModalEscape } from '@/hooks/useGlobalModalEscape';
import type { PlanType } from '../../constants/planTypes';
import {
  PLATFORM_FEATURE_FLAG_KEYS,
  PLATFORM_MESSAGE_TEMPLATE_KEYS,
} from '../../constants/platformFeatureFlags';
import { useFeatureFlag } from '../../context/PlatformControlContext';
import { useSponsorFormLogic } from '../../hooks/features/useSponsorFormLogic';
import { useSystemMessage } from '../../hooks/useSystemMessage';
import type { User as UserType } from '../../types/index';
import { SponsorForm } from './sponsor/SponsorForm';
import {
  resolveSponsorableGroup,
  type SponsorPricingSelection,
  SponsorPricingSelector,
} from './sponsor/SponsorPricingSelector';
import { SponsorSuccess } from './sponsor/SponsorSuccess';
import { SponsorTypeSelector } from './sponsor/SponsorTypeSelector';

interface SponsorModalProps {
  isOpen: boolean;
  onClose: () => void;
  user?: UserType;
  initialType?: PlanType;
  initialPlanType?: PlanType;
  initialCityId?: string;
  initialPublicName?: string;
  initialAddress?: string;
  initialCategory?: string;
  initialDescription?: string;
  sourcePoiId?: string;
  onReportError?: () => void;
}

export const SponsorModal = ({
  isOpen,
  onClose,
  user,
  initialType,
  initialPlanType,
  initialCityId,
  initialPublicName,
  initialAddress,
  initialCategory,
  initialDescription,
  sourcePoiId,
  onReportError,
}: SponsorModalProps) => {
  const {
    step,
    activeType,
    formData,
    isSubmitting,
    errorMsg,
    termsAccepted,
    privacyAccepted,
    coverImage,
    isGuest,
    setFormData,
    setTermsAccepted,
    setPrivacyAccepted,
    setCoverImage,
    setErrorMsg,
    setSelectedPricing,
    selectedPricing,
    handleTypeChange,
    handleSubmit,
    resetForm,
    handleMagicRewrite,
  } = useSponsorFormLogic({
    user,
    initialType,
    initialCityId,
    initialPublicName,
    initialAddress,
    initialCategory,
    initialDescription,
    sourcePoiId,
  });

  const applicationsFlag = useFeatureFlag(PLATFORM_FEATURE_FLAG_KEYS.SPONSOR_APPLICATIONS);
  const applicationsOpen = applicationsFlag?.enabled ?? true;
  const { getText: getPausedMsg } = useSystemMessage(
    PLATFORM_MESSAGE_TEMPLATE_KEYS.SPONSOR_APPLICATIONS_PAUSED,
  );

  const handlePricingSelection = useCallback(
    (selection: SponsorPricingSelection | null) => {
      setSelectedPricing(selection);
    },
    [setSelectedPricing],
  );

  useGlobalModalEscape(isOpen, onClose);

  const dialogRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current && step === 'success') resetForm();
    wasOpenRef.current = isOpen;
  }, [isOpen, resetForm, step]);

  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    const previouslyFocused = document.activeElement;
    const focusFrame = requestAnimationFrame(() => {
      dialog?.focus();
    });
    const isFocusTrapCandidate = (element: HTMLElement): boolean => {
      if (element.tabIndex < 0) return false;
      if (element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true') {
        return false;
      }
      // Esclude nodi in sottoalberi hidden/aria-hidden (non i controlli sr-only).
      let node: HTMLElement | null = element;
      while (node && node !== dialog) {
        if (node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true') {
          return false;
        }
        const style = window.getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden') {
          return false;
        }
        node = node.parentElement;
      }
      return true;
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter(isFocusTrapCandidate);
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const activeEl = document.activeElement;
      const inside = activeEl instanceof Node && dialog.contains(activeEl);
      if (!inside) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (event.shiftKey && (activeEl === first || activeEl === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (activeEl === last || activeEl === dialog)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', handleKeyDown);
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const pausedCopy = getPausedMsg({});
  const pausedTitle = pausedCopy.title || 'Candidature sospese';
  const pausedBody =
    pausedCopy.body ||
    'Le nuove candidature Sponsor sono temporaneamente sospese. Riprova più tardi.';

  return createPortal(
    <div
      className="td-modal-overlay bg-black/90 backdrop-blur-sm animate-in fade-in"
      style={{ zIndex: Z_OVERLAY }}
      role="presentation"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className="absolute inset-0 h-full w-full cursor-default border-0 bg-transparent p-0"
        onClick={onClose}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sponsor-partner-title"
        tabIndex={-1}
        className="relative bg-[#020617] w-full max-w-4xl h-full md:h-auto md:max-h-[90vh] md:rounded-3xl border-0 md:border border-slate-700 shadow-2xl flex flex-col animate-in zoom-in-95 pointer-events-auto"
        style={{ zIndex: Z_MODAL }}
      >
        <div className="flex justify-between items-center p-6 border-b border-slate-800 bg-[#0f172a] shrink-0 sticky top-0 md:rounded-t-3xl">
          <div className="flex items-center gap-4">
            <div className="bg-amber-600 p-2.5 rounded-xl shadow-lg shadow-amber-900/20">
              <Store className="w-6 h-6 text-white" />
            </div>
            <div>
              <h2
                id="sponsor-partner-title"
                className="text-2xl font-display font-bold text-white leading-none"
              >
                Diventa Partner
              </h2>
              <p className="text-xs text-slate-400 mt-1 font-medium">
                Entra nel network di Touring Diary
              </p>
            </div>
          </div>
          <CloseButton onClose={onClose} variant="primary" />
        </div>

        {step === 'success' ? (
          <SponsorSuccess
            contactName={formData.contactName}
            isGuest={isGuest}
            adminEmail={formData.adminEmail}
            onClose={onClose}
          />
        ) : !applicationsOpen ? (
          <div className="flex-1 overflow-y-auto p-6 md:p-10">
            <div className="max-w-xl mx-auto rounded-2xl border border-amber-500/30 bg-amber-950/20 p-6 space-y-3">
              <h3 className="text-lg font-bold text-amber-200">{pausedTitle}</h3>
              <p className="text-sm text-slate-300 leading-relaxed">{pausedBody}</p>
              <button
                type="button"
                onClick={onClose}
                className="mt-2 px-4 py-2 rounded-lg bg-slate-800 text-white text-xs font-bold"
              >
                Chiudi
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto custom-scrollbar bg-[#020617]">
            <div className="p-6 md:p-10 max-w-3xl mx-auto">
              <SponsorTypeSelector activeType={activeType} onChange={handleTypeChange} />
              {onReportError ? (
                <div className="mb-6 flex justify-end">
                  <button
                    type="button"
                    onClick={onReportError}
                    className="min-h-11 rounded-xl border border-red-500/40 px-4 py-2 text-[10px] font-bold uppercase text-red-300 hover:bg-red-950/40"
                  >
                    Segnala errore
                  </button>
                </div>
              ) : null}
              <SponsorPricingSelector
                activeGroup={resolveSponsorableGroup(activeType)}
                initialPlanType={initialPlanType}
                onSelectionChange={handlePricingSelection}
              />
              <SponsorForm
                formData={formData}
                setFormData={setFormData}
                activeType={activeType}
                isGuest={isGuest}
                isSubmitting={isSubmitting}
                errorMsg={errorMsg}
                setErrorMsg={setErrorMsg}
                onSubmit={handleSubmit}
                setCoverImage={(file) => setCoverImage(file)}
                coverImage={coverImage}
                termsAccepted={termsAccepted}
                setTermsAccepted={setTermsAccepted}
                privacyAccepted={privacyAccepted}
                setPrivacyAccepted={setPrivacyAccepted}
                handleMagicRewrite={handleMagicRewrite}
                pricingSummary={selectedPricing}
              />
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};
