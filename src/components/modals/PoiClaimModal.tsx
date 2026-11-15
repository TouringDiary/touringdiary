import {
  Briefcase,
  CheckCircle,
  Flag,
  Info,
  Loader2,
  ShoppingCart,
  Store,
  UserCheck,
} from 'lucide-react';

import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CloseButton } from '@/components/ui/controls/CloseButton';
import { Z_MODAL, Z_OVERLAY } from '@/constants/zIndex';
import { useGlobalModalEscape } from '@/hooks/useGlobalModalEscape';
import { PLAN_TYPES } from '../../constants/planTypes';
import { useSponsorFormLogic } from '../../hooks/features/useSponsorFormLogic';
import { addSuggestion } from '../../services/communityService';
import type { PointOfInterest, User } from '../../types/index';
import { SponsorForm } from './sponsor/SponsorForm';
import { SponsorPricingSelector } from './sponsor/SponsorPricingSelector';
import { SponsorSuccess } from './sponsor/SponsorSuccess';

type ClaimTab = 'gold' | 'silver' | 'shop' | 'report';

const CLAIM_TABS: ClaimTab[] = ['gold', 'silver', 'shop', 'report'];

const claimTabId = (tab: ClaimTab) => `poi-claim-tab-${tab}`;
const claimPanelId = (tab: ClaimTab) =>
  tab === 'report' ? 'poi-claim-panel-report' : 'poi-claim-panel-commercial';

interface PoiClaimModalProps {
  isOpen: boolean;
  onClose: () => void;
  poi: PointOfInterest;
  user?: User;
}

export const PoiClaimModal = ({ isOpen, onClose, poi, user }: PoiClaimModalProps) => {
  // 1. Local State per il Tab Attivo
  const [activeTab, setActiveTab] = useState<ClaimTab>('gold');

  // 2. States for Suggestion (Report Mode only)
  const [suggestionText, setSuggestionText] = useState('');
  const [suggestionErrorTypes, setSuggestionErrorTypes] = useState({
    name: false,
    location: false,
    hours: false,
    photo: false,
  });
  const [isReporting, setIsReporting] = useState(false);
  const [reportSuccess, setReportSuccess] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  useGlobalModalEscape(isOpen, onClose);

  // 4. Hook Logica Sponsor — Gold iniziale via initialType (LOCAL_ACTIVITY + initialPlanType Gold).
  const {
    step,
    activeType,
    formData,
    isGuest,
    isSubmitting,
    errorMsg,
    termsAccepted,
    privacyAccepted,
    coverImage,
    selectedPricing,
    setFormData,
    setTermsAccepted,
    setPrivacyAccepted,
    setCoverImage,
    setErrorMsg,
    setSelectedPricing,
    handleTypeChange,
    handleSubmit,
    handleMagicRewrite,
  } = useSponsorFormLogic({
    user,
    initialType: PLAN_TYPES.LOCAL_ACTIVITY,
  });

  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = 'poi-claim-modal-title';

  // Focus iniziale + trap Tab nel dialog (Escape già gestito da useGlobalModalEscape).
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

  /** Cambio tab: tipo sponsor solo quando il gruppo commerciale cambia davvero. */
  const selectTab = (tab: ClaimTab) => {
    setActiveTab(tab);
    if (tab === 'gold' || tab === 'silver') {
      if (activeType !== PLAN_TYPES.LOCAL_ACTIVITY) {
        handleTypeChange(PLAN_TYPES.LOCAL_ACTIVITY);
      }
    } else if (tab === 'shop') {
      if (activeType !== PLAN_TYPES.DIGITAL_SHOWCASE) {
        handleTypeChange(PLAN_TYPES.DIGITAL_SHOWCASE);
      }
    }
  };

  const focusClaimTab = (tab: ClaimTab) => {
    requestAnimationFrame(() => {
      document.getElementById(claimTabId(tab))?.focus();
    });
  };

  const handleTabListKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = CLAIM_TABS.indexOf(activeTab);
    if (currentIndex < 0) return;

    let nextIndex = currentIndex;
    switch (event.key) {
      case 'ArrowRight':
        nextIndex = (currentIndex + 1) % CLAIM_TABS.length;
        break;
      case 'ArrowLeft':
        nextIndex = (currentIndex - 1 + CLAIM_TABS.length) % CLAIM_TABS.length;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = CLAIM_TABS.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    const nextTab = CLAIM_TABS[nextIndex];
    selectTab(nextTab);
    focusClaimTab(nextTab);
  };

  // Prefill per identità POI: prima init o POI diverso. Stesso POI → non sovrascrive edit utente.
  const prefilledPoiIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (prefilledPoiIdRef.current === poi.id) return;
    prefilledPoiIdRef.current = poi.id;
    setFormData((prev) => ({
      ...prev,
      publicName: poi.name,
      address: poi.address || '',
      category: poi.category || '',
      description: poi.description || '',
    }));
  }, [poi.id, poi.name, poi.address, poi.category, poi.description, setFormData]);

  // 7. Handler per "Segnala" (Report)
  const handleSuggestionSubmit = async () => {
    if (!suggestionText.trim()) {
      setReportError("Descrivi cosa c'è da modificare.");
      return;
    }
    setIsReporting(true);
    setReportError(null);
    try {
      await addSuggestion({
        userId: user?.id || 'guest',
        userName: user?.name || 'Ospite',
        cityId: poi.cityId || 'unknown',
        cityName: 'N/A',
        poiId: poi.id,
        type: 'edit_info',
        details: {
          title: poi.name,
          description: suggestionText,
          errorTypes: suggestionErrorTypes,
        },
      });
      setReportSuccess(true);
    } catch {
      setReportError('Errore invio segnalazione.');
    } finally {
      setIsReporting(false);
    }
  };

  if (!isOpen) return null;

  const commercialPanelId = claimPanelId('gold');
  const reportPanelId = claimPanelId('report');
  const activeTabDomId = claimTabId(activeTab);

  return createPortal(
    <div
      className="td-modal-overlay bg-black/90 backdrop-blur-sm p-0 md:p-4 animate-in fade-in"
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
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative bg-slate-900 w-full max-w-4xl rounded-3xl border border-slate-700 shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 max-h-[90vh] pointer-events-auto outline-none"
        style={{ zIndex: Z_MODAL }}
      >
        {/* HEADER */}
        <div className="p-6 border-b border-slate-800 bg-[#0f172a] flex justify-between items-center shrink-0">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-indigo-600 rounded-xl shadow-lg">
              <Briefcase className="w-6 h-6 text-white" />
            </div>
            <div>
              <h2 id={titleId} className="text-xl font-bold text-white font-display">
                Gestisci: {poi.name}
              </h2>
              <p className="text-xs text-slate-400">
                Sei il proprietario o vuoi segnalare un errore?
              </p>
            </div>
          </div>
          <CloseButton onClose={onClose} variant="primary" />
        </div>

        {/* TABS NAVIGATION */}
        <div
          role="tablist"
          aria-label="Modalità di gestione POI"
          onKeyDown={handleTabListKeyDown}
          className="grid grid-cols-4 p-2 bg-slate-950 border-b border-slate-800 gap-2 shrink-0"
        >
          <button
            type="button"
            id={claimTabId('gold')}
            role="tab"
            aria-selected={activeTab === 'gold'}
            aria-controls={commercialPanelId}
            tabIndex={activeTab === 'gold' ? 0 : -1}
            onClick={() => selectTab('gold')}
            className={`py-3 px-2 text-[10px] md:text-xs font-bold uppercase rounded-xl transition-all flex flex-col items-center gap-1.5 ${activeTab === 'gold' ? 'bg-amber-900/20 text-amber-500 shadow-lg border border-amber-500/50' : 'text-slate-500 hover:text-slate-300 hover:bg-slate-900'}`}
          >
            <UserCheck className="w-5 h-5" />
            <span>
              Gold <span className="opacity-70 block mt-0.5 text-[9px]">Consigliato</span>
            </span>
          </button>

          <button
            type="button"
            id={claimTabId('silver')}
            role="tab"
            aria-selected={activeTab === 'silver'}
            aria-controls={commercialPanelId}
            tabIndex={activeTab === 'silver' ? 0 : -1}
            onClick={() => selectTab('silver')}
            className={`py-3 px-2 text-[10px] md:text-xs font-bold uppercase rounded-xl transition-all flex flex-col items-center gap-1.5 ${activeTab === 'silver' ? 'bg-slate-800 text-white shadow-lg border border-slate-600' : 'text-slate-500 hover:text-slate-300 hover:bg-slate-900'}`}
          >
            <Store className="w-5 h-5" />
            <span>
              Silver <span className="opacity-70 block mt-0.5 text-[9px]">Standard</span>
            </span>
          </button>

          <button
            type="button"
            id={claimTabId('shop')}
            role="tab"
            aria-selected={activeTab === 'shop'}
            aria-controls={commercialPanelId}
            tabIndex={activeTab === 'shop' ? 0 : -1}
            onClick={() => selectTab('shop')}
            className={`py-3 px-2 text-[10px] md:text-xs font-bold uppercase rounded-xl transition-all flex flex-col items-center gap-1.5 ${activeTab === 'shop' ? 'bg-indigo-900/20 text-indigo-400 shadow-lg border border-indigo-500/50' : 'text-slate-500 hover:text-slate-300 hover:bg-slate-900'}`}
          >
            <ShoppingCart className="w-5 h-5" />
            <span>
              Bottega <span className="opacity-70 block mt-0.5 text-[9px]">E-Commerce</span>
            </span>
          </button>

          <button
            type="button"
            id={claimTabId('report')}
            role="tab"
            aria-selected={activeTab === 'report'}
            aria-controls={reportPanelId}
            tabIndex={activeTab === 'report' ? 0 : -1}
            onClick={() => selectTab('report')}
            className={`py-3 px-2 text-[10px] md:text-xs font-bold uppercase rounded-xl transition-all flex flex-col items-center gap-1.5 ${activeTab === 'report' ? 'bg-red-900/20 text-red-400 shadow-lg border border-red-500/50' : 'text-slate-500 hover:text-slate-300 hover:bg-slate-900'}`}
          >
            <Flag className="w-5 h-5" />
            <span>
              Segnala <span className="opacity-70 block mt-0.5">Errore</span>
            </span>
          </button>
        </div>

        {/* CONTENT AREA — entrambi i pannelli restano nel DOM; hidden nasconde quello inattivo. */}
        <div className="flex-1 overflow-y-auto custom-scrollbar bg-[#020617]">
          <div className="p-6 md:p-10 max-w-3xl mx-auto">
            {/* CASO 1: SEGNALAZIONE */}
            <div
              id={reportPanelId}
              role="tabpanel"
              aria-labelledby={claimTabId('report')}
              hidden={activeTab !== 'report'}
              className="outline-none"
            >
              {reportSuccess ? (
                <div className="text-center py-12 space-y-6">
                  <div className="w-20 h-20 bg-emerald-500/20 rounded-full flex items-center justify-center border-2 border-emerald-500 shadow-lg mx-auto">
                    <CheckCircle className="w-10 h-10 text-emerald-500" />
                  </div>
                  <h3 className="text-2xl font-bold text-white">Segnalazione Inviata!</h3>
                  <p className="text-slate-400">
                    Grazie per il tuo contributo. Verificheremo i dati al più presto.
                  </p>
                  <button
                    type="button"
                    onClick={onClose}
                    className="bg-slate-800 px-8 py-3 rounded-xl font-bold text-white uppercase text-xs hover:bg-slate-700 transition-colors border border-slate-700"
                  >
                    Chiudi
                  </button>
                </div>
              ) : (
                <div className="space-y-6 animate-in fade-in">
                  <div className="bg-red-900/10 border border-red-500/20 p-4 rounded-xl flex items-start gap-3">
                    <Info className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                    <p className="text-xs text-red-200 leading-relaxed">
                      Usa questo modulo solo per segnalare inesattezze (orari, indirizzo, nome
                      errato). Se sei il proprietario, usa i tab Gold, Silver o Bottega per
                      rivendicare.
                    </p>
                  </div>

                  <div className="space-y-4">
                    <fieldset className="m-0 border-0 p-0 min-w-0 space-y-3">
                      <legend className="px-0 text-xs font-bold text-slate-500 uppercase">
                        Cosa c'è di sbagliato?
                      </legend>
                      <div className="grid grid-cols-2 gap-3">
                        {Object.keys(suggestionErrorTypes).map((k) => {
                          const pressed =
                            suggestionErrorTypes[k as keyof typeof suggestionErrorTypes];
                          return (
                            <button
                              type="button"
                              key={k}
                              aria-pressed={pressed}
                              onClick={() =>
                                setSuggestionErrorTypes((p) => ({
                                  ...p,
                                  [k]: !p[k as keyof typeof p],
                                }))
                              }
                              className={`p-3 rounded-lg border text-xs font-bold uppercase transition-all ${pressed ? 'bg-red-600 border-red-500 text-white' : 'bg-slate-900 border-slate-800 text-slate-500'}`}
                            >
                              {k}
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>

                    <label
                      htmlFor="fld-modals-poiclaimmodal-tsx-l235"
                      className="text-xs font-bold text-slate-500 uppercase block mt-4"
                    >
                      Dettagli Corretti
                    </label>
                    <textarea
                      id="fld-modals-poiclaimmodal-tsx-l235"
                      value={suggestionText}
                      onChange={(e) => setSuggestionText(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl p-4 text-white text-sm h-32 focus:border-red-500 outline-none resize-none"
                      placeholder="Scrivi qui i dati corretti..."
                    />

                    {reportError && (
                      <p className="text-red-400 text-xs font-bold bg-red-900/20 p-2 rounded border border-red-500/30">
                        {reportError}
                      </p>
                    )}

                    <button
                      type="button"
                      onClick={handleSuggestionSubmit}
                      disabled={isReporting}
                      className="w-full bg-red-600 hover:bg-red-500 text-white py-4 rounded-xl font-bold uppercase text-xs shadow-lg transition-all"
                    >
                      {isReporting ? (
                        <Loader2 className="w-4 h-4 animate-spin mx-auto" />
                      ) : (
                        'Invia Segnalazione'
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* CASO 2: RIVENDICAZIONE BUSINESS (GOLD/SILVER/SHOP) — pannello condiviso */}
            <div
              id={commercialPanelId}
              role="tabpanel"
              aria-labelledby={activeTab === 'report' ? claimTabId('gold') : activeTabDomId}
              hidden={activeTab === 'report'}
              className="outline-none"
            >
              {step === 'success' ? (
                <SponsorSuccess
                  contactName={formData.contactName}
                  isGuest={isGuest}
                  adminEmail={formData.adminEmail}
                  onClose={onClose}
                />
              ) : (
                <>
                  <div className="mb-8">
                    <SponsorPricingSelector
                      activeGroup={
                        activeType === PLAN_TYPES.DIGITAL_SHOWCASE
                          ? PLAN_TYPES.DIGITAL_SHOWCASE
                          : PLAN_TYPES.LOCAL_ACTIVITY
                      }
                      initialPlanType={
                        activeTab === 'gold'
                          ? PLAN_TYPES.REGIONAL_ACTIVITY
                          : activeTab === 'silver'
                            ? PLAN_TYPES.LOCAL_ACTIVITY
                            : undefined
                      }
                      onSelectionChange={setSelectedPricing}
                    />
                  </div>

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
                    pricingSummary={selectedPricing}
                    setPrivacyAccepted={setPrivacyAccepted}
                    handleMagicRewrite={handleMagicRewrite}
                  />
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
