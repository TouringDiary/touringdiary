import {
  CalendarDays,
  ChevronLeft,
  CloudOff,
  Edit2,
  Eye,
  Layout,
  Link2,
  Redo2,
  Sparkles,
  Trash2,
  Undo2,
  Users,
  Wrench,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SaveMenuPopover } from '@/components/save/SaveMenuPopover';
import { CloseButton } from '@/components/ui/controls/CloseButton';
import type { DocumentSavePhase } from '@/domain/save/documentSaveTypes';
import { useDynamicStyles } from '@/hooks/useDynamicStyles';
import type { Suitcase } from '@/types/suitcase';
import { formatItalianDateTime } from '@/utils/dateFormatters';
import { isSessionReadOnly } from '@/utils/suitcaseDomain';
import type { SuitcasePanelViewMode } from '../SuitcaseFloatingPanel/types/panelViewMode';
import { DashboardActionGroup } from './DashboardActionGroup';
import { SuitcaseActionMenu } from './SuitcaseActionMenu';
import {
  getAscentProgressColor,
  SuitcaseAscentProgressIndicator,
} from './SuitcaseAscentProgressIndicator';
import { SuitcaseSaveBadge } from './SuitcaseSaveBadge';
import { TemplateCategoryIcon } from './SuitcaseUtils';

/**
 * Cella touch condivisa (44×44px) dei pulsanti azione mobile (Undo, Redo, Visualizza/Modifica):
 * mantiene l'area interattiva accessibile ma racchiude un box visivo compatto (32×32px).
 */
const MOBILE_ACTION_BTN_CLASS =
  'group inline-flex items-center justify-center w-11 h-11 shrink-0 rounded-xl touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70 disabled:opacity-50 disabled:cursor-not-allowed';

const MOBILE_ACTION_VISUAL_CLASS =
  'inline-flex items-center justify-center w-8 h-8 rounded-lg border border-white/10 bg-slate-800/50 text-slate-300 group-hover:bg-white/10 group-hover:text-white group-disabled:group-hover:bg-slate-800/50 group-disabled:group-hover:text-slate-300 transition-all shadow-md';

export type ItineraryLinkStatus = 'linked' | 'unlinked' | 'unverified';

interface SuitcaseHeaderProps {
  viewMode: SuitcasePanelViewMode;
  activeSuitcase: Suitcase | null;
  isEditingTitle: boolean;
  tempTitle: string;
  titleInputRef: React.RefObject<HTMLInputElement>;
  saveStatus: string | null;
  itineraryLinkStatus: ItineraryLinkStatus;
  isDiaryAssociable?: boolean;
  isAssociable?: boolean;
  onEditTitle: () => void;
  onSaveTitle: () => void;
  onTitleChange: (val: string) => void;
  onClose: () => void;
  onDelete: () => void;
  onUnlink: () => void;
  onLink?: () => void;
  onBackToSelector: () => void;
  /** Selector view only — mobile/tablet create actions hosted next to the close button. */
  onCreateSuitcase?: () => void;
  onCreateTemplate?: () => void;
  onOpenRecommendedSuitcase?: () => void;
  showRecommendedSuitcase?: boolean;
  isCreatingSuitcase?: boolean;
  performUndo: () => Promise<boolean>;
  performRedo: () => Promise<boolean>;
  canUndo: boolean;
  canRedo: boolean;
  isGuest?: boolean;
  onGuestSaveAction?: () => void;
  onSave?: () => void;
  onSaveAs?: () => void;
  onAutosaveToggle?: (enabled: boolean) => void;
  savePhase?: DocumentSavePhase;
  lastSavedAt?: number | null;
  lastSaveError?: string | null;
  autosaveEnabled?: boolean;
  canUseAutosave?: boolean;
  /** Azioni Suggerimenti — confluiscono nel menu "Azione" su mobile/tablet (<lg). */
  onOpenAiModal?: () => void;
  onOpenBlacklist?: () => void;
  blacklistCount?: number;
  isSeedingAi?: boolean;
  isBlacklistFlashing?: boolean;
  /** Avanzamento valigia — mostrato (mobile) sotto al titolo, in alternanza con le date. */
  checkedCount?: number;
  totalCount?: number;
  progressPerc?: number;
  /** Toggle Visualizza/Modifica spostato nell'header su mobile (riusa la logica esistente). */
  panelViewMode?: 'viewer' | 'editor';
  canToggleViewMode?: boolean;
  onSetViewMode?: (mode: 'viewer' | 'editor') => void;
  canUseTemplateAction?: boolean;
  onUseTemplate?: () => void;
  onShare?: () => void;
  showShareButton?: boolean;
  canDeleteResource?: boolean;
}

export const SuitcaseHeader: React.FC<SuitcaseHeaderProps> = ({
  viewMode,
  activeSuitcase,
  isEditingTitle,
  tempTitle,
  titleInputRef,
  saveStatus,
  itineraryLinkStatus,
  isDiaryAssociable = true,
  isAssociable = true,
  onEditTitle,
  onSaveTitle,
  onTitleChange,
  onClose,
  onDelete,
  onUnlink,
  onLink,
  onBackToSelector,
  onCreateSuitcase,
  onCreateTemplate,
  onOpenRecommendedSuitcase,
  showRecommendedSuitcase = false,
  isCreatingSuitcase = false,
  performUndo,
  performRedo,
  canUndo,
  canRedo,
  isGuest = false,
  onGuestSaveAction,
  onSave,
  onSaveAs,
  onAutosaveToggle,
  savePhase = 'never_saved',
  lastSavedAt = null,
  lastSaveError = null,
  autosaveEnabled = false,
  canUseAutosave = false,
  onOpenAiModal,
  onOpenBlacklist,
  blacklistCount = 0,
  isSeedingAi = false,
  isBlacklistFlashing = false,
  checkedCount = 0,
  totalCount = 0,
  progressPerc = 0,
  panelViewMode = 'editor',
  canToggleViewMode = false,
  onSetViewMode,
  canUseTemplateAction = false,
  onUseTemplate,
  onShare,
  showShareButton = false,
  canDeleteResource = false,
}) => {
  const filterSectionLabel10Style = useDynamicStyles('filter_section_title', true);
  const isDetailView = viewMode === 'editor' || viewMode === 'viewer';
  const isReadOnlySession =
    isDetailView && activeSuitcase ? isSessionReadOnly(activeSuitcase, viewMode) : false;
  const serverSavedAt =
    activeSuitcase?.updated_at && !Number.isNaN(Date.parse(activeSuitcase.updated_at))
      ? Date.parse(activeSuitcase.updated_at)
      : null;

  // Alternanza (solo mobile) fra blocco "date" e blocco "avanzamento" nello stesso spazio.
  // Un UNICO timer di 5s: si riavvia all'apertura della valigia (id) e ogni volta che cambia la
  // data di salvataggio REALMENTE mostrata all'utente (savedDisplayTs), a prescindere dalla sua
  // origine (salvataggio locale o timestamp del server). Negli altri momenti resta l'avanzamento.
  const [showInfo, setShowInfo] = useState(true);
  const savedDisplayTs = lastSavedAt ?? serverSavedAt;
  const infoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [titleInputOnDesktop, setTitleInputOnDesktop] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches,
  );
  const suppressTitleBlurSaveRef = useRef(false);
  const blurSuppressTokenRef = useRef(0);
  const titleInputOnDesktopRef = useRef(titleInputOnDesktop);
  const isEditingTitleRef = useRef(isEditingTitle);
  titleInputOnDesktopRef.current = titleInputOnDesktop;
  isEditingTitleRef.current = isEditingTitle;
  useEffect(() => {
    if (activeSuitcase?.id === undefined && savedDisplayTs === null) return;
    setShowInfo(true);
    if (infoTimerRef.current) clearTimeout(infoTimerRef.current);
    infoTimerRef.current = setTimeout(() => setShowInfo(false), 5000);
    return () => {
      if (infoTimerRef.current) {
        clearTimeout(infoTimerRef.current);
        infoTimerRef.current = null;
      }
    };
  }, [activeSuitcase?.id, savedDisplayTs]);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    const apply = () => {
      const next = media.matches;
      if (next !== titleInputOnDesktopRef.current && isEditingTitleRef.current) {
        const token = blurSuppressTokenRef.current + 1;
        blurSuppressTokenRef.current = token;
        suppressTitleBlurSaveRef.current = true;
        queueMicrotask(() => {
          if (blurSuppressTokenRef.current === token) suppressTitleBlurSaveRef.current = false;
        });
      }
      setTitleInputOnDesktop(next);
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, []);

  useLayoutEffect(() => {
    if (!isEditingTitle || isReadOnlySession || activeSuitcase?.id === undefined) {
      suppressTitleBlurSaveRef.current = false;
      return;
    }
    const input = titleInputRef.current;
    if (!input || input.getClientRects().length === 0) {
      suppressTitleBlurSaveRef.current = false;
      return;
    }
    const inputKind = input.getAttribute('data-suitcase-title-input');
    if (titleInputOnDesktop && inputKind !== 'desktop') return;
    if (!titleInputOnDesktop && inputKind !== 'mobile') return;
    if (document.activeElement === input) return;
    const token = blurSuppressTokenRef.current + 1;
    blurSuppressTokenRef.current = token;
    suppressTitleBlurSaveRef.current = true;
    input.focus();
    queueMicrotask(() => {
      if (blurSuppressTokenRef.current === token) suppressTitleBlurSaveRef.current = false;
    });
  }, [
    isEditingTitle,
    isReadOnlySession,
    activeSuitcase?.id,
    titleInputOnDesktop,
    titleInputRef.current,
  ]);

  const commitTitleOnBlur = () => {
    if (suppressTitleBlurSaveRef.current) {
      suppressTitleBlurSaveRef.current = false;
      return;
    }
    onSaveTitle();
  };

  const progressAccent = getAscentProgressColor(progressPerc);
  const isViewer = panelViewMode === 'viewer';

  const undoRedoGroup = (
    <div className="flex items-center rounded-lg border border-white/10 bg-slate-800/50 overflow-hidden shrink-0">
      <button
        type="button"
        onClick={performUndo}
        disabled={!canUndo}
        className={`p-1.5 md:p-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-400/70 ${canUndo ? 'text-slate-300 hover:bg-white/10 hover:text-white' : 'text-slate-600 opacity-50 cursor-not-allowed'}`}
        title="Annulla (Ctrl+Z)"
        aria-label="Annulla"
      >
        <Undo2 className="w-4 h-4" />
      </button>
      <div className="w-px self-stretch bg-white/10 shrink-0" aria-hidden />
      <button
        type="button"
        onClick={performRedo}
        disabled={!canRedo}
        className={`p-1.5 md:p-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-400/70 ${canRedo ? 'text-slate-300 hover:bg-white/10 hover:text-white' : 'text-slate-600 opacity-50 cursor-not-allowed'}`}
        title="Ripristina (Ctrl+Y)"
        aria-label="Ripristina"
      >
        <Redo2 className="w-4 h-4" />
      </button>
    </div>
  );

  // Controllo Visualizza/Modifica (mobile): unico pulsante toggle che riusa onSetViewMode.
  // Per i template (nessun toggle) resta l'azione "Usa Template", come nella toolbar.
  const viewModeMobileControl =
    canUseTemplateAction && onUseTemplate ? (
      <button
        type="button"
        onClick={onUseTemplate}
        className={MOBILE_ACTION_BTN_CLASS}
        aria-label="Usa Template"
        title="Usa Template"
      >
        <span className={MOBILE_ACTION_VISUAL_CLASS}>
          <Sparkles className="w-4 h-4 shrink-0" aria-hidden />
        </span>
      </button>
    ) : canToggleViewMode && onSetViewMode ? (
      <button
        type="button"
        onClick={() => onSetViewMode(isViewer ? 'editor' : 'viewer')}
        className={MOBILE_ACTION_BTN_CLASS}
        aria-label={isViewer ? 'Modifica' : 'Visualizza'}
        title={isViewer ? 'Modifica' : 'Visualizza'}
      >
        <span className={MOBILE_ACTION_VISUAL_CLASS}>
          {isViewer ? (
            <Wrench className="w-4 h-4 shrink-0" aria-hidden />
          ) : (
            <Eye className="w-4 h-4 shrink-0" aria-hidden />
          )}
        </span>
      </button>
    ) : null;

  return (
    <div className="flex flex-col shrink-0 bg-slate-900/90 backdrop-blur-md border-b border-white/10 relative motion-reduce:[&_*]:transition-none motion-reduce:[&_*]:animate-none">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center px-4 md:px-6 min-h-[3.25rem] py-1 md:py-0 md:h-20 w-full gap-2 md:gap-4">
        <div className="flex items-center gap-3 md:gap-4 min-w-0 justify-self-start">
          {isDetailView ? (
            <button
              type="button"
              onClick={onBackToSelector}
              className="p-2 md:p-2.5 -ml-2 rounded-xl hover:bg-white/5 text-slate-400 hover:text-white transition-all group"
              title="Torna alla selezione"
              aria-label="Torna alla selezione"
            >
              <ChevronLeft className="w-5 h-5 md:w-6 md:h-6 group-hover:-translate-x-0.5 transition-transform" />
            </button>
          ) : (
            <div className="w-10 h-10 md:w-12 md:h-12 rounded-2xl bg-indigo-500/10 flex items-center justify-center text-indigo-400 border border-indigo-500/20 shadow-lg shadow-indigo-500/5">
              <Layout className="w-5 h-5 md:w-6 md:h-6" />
            </div>
          )}

          <div className="flex flex-col min-w-0">
            {isDetailView && activeSuitcase ? (
              <div className="flex flex-col gap-1">
                {/* Mobile: nome + matita/floppy a destra (posizione stabile); date impilate sotto */}
                <div className="flex flex-col gap-1 min-w-0 w-full md:hidden">
                  <div className="flex items-center gap-2 min-w-0 w-full">
                    <TemplateCategoryIcon
                      template={activeSuitcase}
                      className="text-xl shrink-0 flex items-center justify-center"
                    />
                    {isEditingTitle && !isReadOnlySession ? (
                      <input
                        ref={titleInputOnDesktop ? undefined : titleInputRef}
                        data-suitcase-title-input="mobile"
                        value={tempTitle}
                        aria-label="Nome valigia"
                        onChange={(e) => onTitleChange(e.target.value)}
                        onBlur={commitTitleOnBlur}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter') return;
                          e.preventDefault();
                          e.currentTarget.blur();
                        }}
                        className="flex-1 min-w-0 bg-slate-800 border border-indigo-500/50 rounded-lg px-2 py-1 text-base font-bold font-display text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                      />
                    ) : isReadOnlySession ? (
                      <h2 className="flex-1 min-w-0 text-base font-bold text-slate-50 truncate">
                        {activeSuitcase.title}
                      </h2>
                    ) : (
                      <button
                        type="button"
                        onClick={onEditTitle}
                        className="flex-1 min-w-0 text-base font-bold font-display text-slate-50 truncate text-left bg-transparent border-0 p-0 cursor-pointer hover:text-indigo-400 transition-colors rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40"
                      >
                        {activeSuitcase.title}
                      </button>
                    )}

                    {/* Rinomina/Salva su <lg sono nel menu "Azione"; qui il rename resta
                        disponibile col tap sul titolo. */}
                  </div>

                  {/* Stesso spazio verticale: le date (in-flow, definiscono l'altezza) e
                      l'avanzamento (overlay) si alternano in dissolvenza → header invariato. */}
                  <div className="relative min-w-0">
                    <div
                      className={`flex flex-col gap-0.5 min-w-0 transition-opacity duration-300 ${
                        showInfo ? 'opacity-100' : 'opacity-0 pointer-events-none'
                      }`}
                      aria-hidden={!showInfo}
                    >
                      {activeSuitcase.created_at && (
                        <span className="flex items-center gap-1.5 text-[10px] font-medium text-slate-400 tabular-nums">
                          <CalendarDays className="w-3 h-3 shrink-0 text-slate-500" aria-hidden />
                          <span className="truncate">
                            Creata il {formatItalianDateTime(activeSuitcase.created_at)}
                          </span>
                        </span>
                      )}
                    </div>
                    <div
                      className={`absolute inset-0 flex min-w-0 items-center gap-1 transition-opacity duration-300 ${
                        showInfo ? 'opacity-0 pointer-events-none' : 'opacity-100'
                      }`}
                      aria-hidden={showInfo}
                    >
                      <span className="sr-only">
                        Avanzamento {progressPerc} percento, {checkedCount} di {totalCount}
                      </span>
                      <span
                        className="text-xs font-black tabular-nums leading-none"
                        style={{ color: progressAccent }}
                        aria-hidden
                      >
                        {progressPerc}%
                      </span>
                      <div className="w-14 min-w-5 max-w-14 flex-1" aria-hidden>
                        <SuitcaseAscentProgressIndicator progressPerc={progressPerc} />
                      </div>
                      <span
                        className="text-[11px] font-black text-white tabular-nums leading-none"
                        aria-hidden
                      >
                        {checkedCount}
                        <span className="text-slate-400 font-bold mx-0.5">/</span>
                        {totalCount}
                      </span>
                      {!showInfo && viewMode === 'editor' && !isReadOnlySession && !isGuest && (
                        <SuitcaseSaveBadge
                          documentId={activeSuitcase.id}
                          phase={savePhase}
                          lastSavedAt={lastSavedAt}
                          lastError={lastSaveError}
                        />
                      )}
                    </div>
                  </div>
                </div>

                {/* Desktop (lg+): titolo e data su due righe nel contenitore esistente. */}
                <div className="hidden min-w-0 w-full flex-col justify-center gap-1 lg:flex">
                  <div className="group flex min-w-0 items-center gap-3">
                    <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 p-2.5 text-indigo-400">
                      <TemplateCategoryIcon
                        template={activeSuitcase}
                        className="text-2xl flex items-center justify-center"
                      />
                    </span>
                    {isEditingTitle && !isReadOnlySession ? (
                      <input
                        ref={titleInputOnDesktop ? titleInputRef : undefined}
                        data-suitcase-title-input="desktop"
                        value={tempTitle}
                        aria-label="Nome valigia"
                        onChange={(e) => onTitleChange(e.target.value)}
                        onBlur={commitTitleOnBlur}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter') return;
                          e.preventDefault();
                          e.currentTarget.blur();
                        }}
                        className="w-full max-w-[400px] min-w-0 rounded-lg border border-indigo-500/50 bg-slate-800 px-3 py-1 text-xl font-bold font-display text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                      />
                    ) : isReadOnlySession ? (
                      <h2 className="flex min-w-0 items-center gap-2 truncate text-2xl font-bold text-slate-50">
                        {activeSuitcase.title}
                      </h2>
                    ) : (
                      <button
                        type="button"
                        onClick={onEditTitle}
                        className="flex min-w-0 items-center gap-2 truncate border-0 bg-transparent p-0 text-left text-2xl font-bold font-display text-slate-50 transition-colors hover:text-indigo-400 cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40"
                      >
                        <span className="truncate">{activeSuitcase.title}</span>
                        <span className="h-4 shrink-0 border-l border-white/15" aria-hidden />
                        <Edit2 className="h-4 w-4 shrink-0 text-slate-400 transition-colors group-hover:text-indigo-400" />
                      </button>
                    )}
                    {viewMode === 'editor' &&
                      !isReadOnlySession &&
                      onSave &&
                      onSaveAs &&
                      onAutosaveToggle && (
                        <SaveMenuPopover
                          isGuest={isGuest}
                          autosaveEnabled={autosaveEnabled}
                          canUseAutosave={canUseAutosave}
                          onSave={onSave}
                          onSaveAs={onSaveAs}
                          onAutosaveToggle={onAutosaveToggle}
                          onGuestAction={onGuestSaveAction}
                          disabled={savePhase === 'saving'}
                          className="shrink-0"
                        />
                      )}
                    {viewMode === 'editor' && !isReadOnlySession && !isGuest && (
                      <SuitcaseSaveBadge
                        documentId={activeSuitcase.id}
                        phase={savePhase}
                        lastSavedAt={lastSavedAt}
                        lastError={lastSaveError}
                      />
                    )}
                  </div>
                  {activeSuitcase.created_at && (
                    <div className="flex min-w-0 items-center gap-1.5 pl-11 text-[10px] font-semibold text-slate-300 tabular-nums">
                      <CalendarDays className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
                      <span className="truncate">
                        Creata il {formatItalianDateTime(activeSuitcase.created_at)}
                      </span>
                    </div>
                  )}
                </div>

                {/* Tablet (md–lg): struttura precedente, con stato cloud raggiungibile al tocco. */}
                <div className="hidden min-w-0 w-full flex-wrap items-center gap-4 md:flex lg:hidden">
                  <div className="flex items-center gap-2 group min-w-0 flex-1">
                    <TemplateCategoryIcon
                      template={activeSuitcase}
                      className="text-3xl shrink-0 flex items-center justify-center"
                    />
                    {isEditingTitle && !isReadOnlySession ? (
                      <input
                        ref={titleInputOnDesktop ? titleInputRef : undefined}
                        data-suitcase-title-input="desktop"
                        value={tempTitle}
                        aria-label="Nome valigia"
                        onChange={(e) => onTitleChange(e.target.value)}
                        onBlur={commitTitleOnBlur}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter') return;
                          e.preventDefault();
                          e.currentTarget.blur();
                        }}
                        className="bg-slate-800 border border-indigo-500/50 rounded-lg px-3 py-1 text-xl font-bold font-display text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 w-full max-w-[400px]"
                      />
                    ) : isReadOnlySession ? (
                      <h2 className="text-2xl font-bold text-slate-50 truncate flex items-center gap-2 min-w-0">
                        {activeSuitcase.title}
                      </h2>
                    ) : (
                      <button
                        type="button"
                        onClick={onEditTitle}
                        className="text-2xl font-bold font-display text-slate-50 truncate flex items-center gap-2 min-w-0 text-left bg-transparent border-0 p-0 cursor-pointer hover:text-indigo-400 transition-colors rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40"
                      >
                        {activeSuitcase.title}
                        <Edit2 className="w-4 h-4 text-slate-400 group-hover:text-indigo-400 transition-colors shrink-0" />
                      </button>
                    )}
                    {viewMode === 'editor' &&
                      !isReadOnlySession &&
                      onSave &&
                      onSaveAs &&
                      onAutosaveToggle && (
                        <SaveMenuPopover
                          isGuest={isGuest}
                          autosaveEnabled={autosaveEnabled}
                          canUseAutosave={canUseAutosave}
                          onSave={onSave}
                          onSaveAs={onSaveAs}
                          onAutosaveToggle={onAutosaveToggle}
                          onGuestAction={onGuestSaveAction}
                          disabled={savePhase === 'saving'}
                          className="shrink-0 hidden lg:block"
                        />
                      )}
                  </div>
                </div>

                {activeSuitcase.created_at && (
                  <div className="hidden md:flex lg:hidden flex-col items-start sm:flex-row sm:items-center gap-1 sm:gap-3 md:gap-4 text-[10px] font-semibold text-slate-300 tabular-nums ml-1">
                    <span className="flex items-center gap-1.5">
                      <span title="Data creazione">
                        <CalendarDays className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden />
                      </span>
                      <span>Creata il {formatItalianDateTime(activeSuitcase.created_at)}</span>
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <h2 className="text-base md:text-2xl font-bold text-white tracking-tight">
                Le mie Valigie
              </h2>
            )}

            {!isDetailView && (
              <div className="flex items-center gap-3 mt-1">
                <span className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] whitespace-nowrap">
                  Gestione bagagli
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Colonna centrale: segnaposto per la stabilità della griglia su mobile. */}
        <div className="justify-self-center shrink-0 md:hidden" aria-hidden />

        <div className="flex items-center gap-2 md:gap-3 justify-self-end shrink-0 md:col-start-3">
          {/* Desktop (≥lg): azioni editor su riga singola (layout invariato). */}
          {isDetailView && activeSuitcase && viewMode === 'editor' && !isReadOnlySession && (
            <div className="hidden lg:flex items-center gap-3">
              <div className="flex items-center shrink-0">
                {itineraryLinkStatus === 'linked' ? (
                  <button
                    type="button"
                    onClick={onUnlink}
                    className="flex items-center gap-0 md:gap-2 p-2 md:px-4 md:py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 hover:bg-amber-500/10 hover:text-amber-500 hover:border-amber-500/20 transition-all group shadow-lg shadow-emerald-500/5"
                    title="Scollega dal diario"
                    aria-label="Scollega dal diario"
                  >
                    <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 group-hover:bg-amber-500 animate-pulse" />
                    <span className="text-[10px] font-black uppercase tracking-widest hidden md:inline">
                      Sincronizzato
                    </span>
                  </button>
                ) : itineraryLinkStatus === 'unlinked' && onLink && isAssociable ? (
                  <button
                    type="button"
                    onClick={onLink}
                    disabled={!isDiaryAssociable}
                    className={`flex items-center gap-0 md:gap-2 p-2 md:px-4 md:py-2 rounded-xl border border-white/10 transition-all shadow-lg ${
                      isDiaryAssociable
                        ? 'bg-slate-800 hover:bg-indigo-500/10 text-slate-400 hover:text-indigo-400 hover:border-indigo-500/20'
                        : 'bg-slate-800/50 text-slate-600 opacity-50 cursor-not-allowed'
                    }`}
                    title={
                      isDiaryAssociable
                        ? 'Collega al diario'
                        : 'Completa date e almeno una tappa nel diario per associare'
                    }
                    aria-label={
                      isDiaryAssociable
                        ? 'Collega al diario'
                        : 'Completa date e almeno una tappa nel diario per associare'
                    }
                  >
                    <Link2 className="w-4 h-4" />
                    <span className="text-[10px] font-black uppercase tracking-widest hidden md:inline">
                      Collega
                    </span>
                  </button>
                ) : itineraryLinkStatus === 'unverified' ? (
                  <div
                    className="flex items-center gap-2 p-2 md:px-4 md:py-2 rounded-xl bg-slate-800/50 border border-white/10"
                    role="status"
                    title="Il collegamento al diario non è stato verificato"
                  >
                    <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 hidden md:inline">
                      Collegamento non verificato
                    </span>
                    <span className="sr-only">Collegamento al diario non verificato</span>
                  </div>
                ) : onLink && !isAssociable ? (
                  <div
                    className="flex items-center gap-2 p-2 md:px-4 md:py-2 rounded-xl bg-slate-800/50 border border-white/10"
                    title="I template non possono essere collegati al diario"
                  >
                    <Layout className="w-4 h-4 text-slate-500" />
                    <span className={`${filterSectionLabel10Style} hidden md:inline`}>
                      Template · Non associabile
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 p-2 md:px-4 md:py-2 rounded-xl bg-slate-800/50 border border-white/10">
                    <CloudOff className="w-4 h-4 text-slate-500" />
                    <span className={`${filterSectionLabel10Style} hidden md:inline`}>Offline</span>
                  </div>
                )}
              </div>

              {undoRedoGroup}

              {showShareButton && onShare && (
                <button
                  type="button"
                  onClick={onShare}
                  className="flex items-center justify-center p-2.5 rounded-xl bg-slate-800/50 hover:bg-indigo-500/10 text-slate-400 hover:text-indigo-300 border border-white/10 hover:border-indigo-500/20 transition-all shadow-lg"
                  title="Condividi"
                  aria-label="Condividi"
                >
                  <Users className="w-5 h-5" />
                </button>
              )}

              {canDeleteResource && (
                <button
                  type="button"
                  onClick={onDelete}
                  className="flex items-center justify-center p-2.5 rounded-xl bg-slate-800/50 hover:bg-rose-500/10 text-slate-500 hover:text-rose-400 border border-white/10 hover:border-rose-500/20 transition-all shadow-lg"
                  title="Elimina valigia"
                  aria-label="Elimina valigia"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
              )}
            </div>
          )}

          {/* Mobile/Tablet (<lg): due righe accanto alla X →
              riga 1: Undo/Redo · riga 2: Visualizza/Modifica + Azione. */}
          {isDetailView &&
            activeSuitcase &&
            (viewModeMobileControl || (viewMode === 'editor' && !isReadOnlySession)) && (
              <div className="flex flex-col items-end gap-0 lg:hidden">
                {itineraryLinkStatus === 'unverified' && viewMode === 'editor' && (
                  <span
                    role="status"
                    className="max-w-[9rem] text-right text-[10px] font-black uppercase tracking-widest text-slate-400"
                  >
                    Collegamento non verificato
                  </span>
                )}
                {viewMode === 'editor' && !isReadOnlySession && (
                  <div className="flex items-center gap-0">
                    <button
                      type="button"
                      onClick={performUndo}
                      disabled={!canUndo}
                      className={MOBILE_ACTION_BTN_CLASS}
                      title="Annulla (Ctrl+Z)"
                      aria-label="Annulla"
                    >
                      <span className={MOBILE_ACTION_VISUAL_CLASS}>
                        <Undo2 className="w-4 h-4" />
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={performRedo}
                      disabled={!canRedo}
                      className={MOBILE_ACTION_BTN_CLASS}
                      title="Ripristina (Ctrl+Y)"
                      aria-label="Ripristina"
                    >
                      <span className={MOBILE_ACTION_VISUAL_CLASS}>
                        <Redo2 className="w-4 h-4" />
                      </span>
                    </button>
                  </div>
                )}
                <div className="flex items-center gap-0">
                  {viewModeMobileControl}
                  {viewMode === 'editor' && !isReadOnlySession && (
                    <SuitcaseActionMenu
                      className="w-11 h-11 inline-flex items-center justify-center"
                      onRename={onEditTitle}
                      onSave={onSave}
                      onSaveAs={onSaveAs}
                      onAutosaveToggle={onAutosaveToggle}
                      autosaveEnabled={autosaveEnabled}
                      canUseAutosave={canUseAutosave}
                      savePhase={savePhase}
                      isGuest={isGuest}
                      onGuestSaveAction={onGuestSaveAction}
                      onDelete={canDeleteResource ? onDelete : undefined}
                      isLinkedToItinerary={itineraryLinkStatus === 'linked'}
                      onLink={itineraryLinkStatus === 'unlinked' ? onLink : undefined}
                      onUnlink={onUnlink}
                      isAssociable={isAssociable}
                      isDiaryAssociable={isDiaryAssociable}
                      onOpenAiModal={onOpenAiModal}
                      onOpenBlacklist={onOpenBlacklist}
                      blacklistCount={blacklistCount}
                      isSeedingAi={isSeedingAi}
                      isBlacklistFlashing={isBlacklistFlashing}
                    />
                  )}
                </div>
              </div>
            )}

          {saveStatus && !lastSavedAt && (
            <div className="hidden md:flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 mr-2 shadow-lg shadow-emerald-500/5">
              <span className="text-[10px] font-black text-emerald-500 uppercase tracking-widest">
                {saveStatus}
              </span>
            </div>
          )}

          {/*
           * Selector view, mobile/tablet (< lg): le azioni di creazione vivono qui accanto
           * alla X per liberare la riga dei tab della Dashboard. Su desktop restano nella
           * toolbar della Dashboard, quindi qui sono lg:hidden. Riuso diretto di
           * DashboardActionGroup (stessi pulsanti, incluso "Crea Valigia Personalizzata").
           */}
          {!isDetailView && onCreateSuitcase && onCreateTemplate && (
            <div className="lg:hidden -mr-1 sm:mr-0">
              <DashboardActionGroup
                isCreating={isCreatingSuitcase}
                onCreateSuitcase={onCreateSuitcase}
                onCreateTemplate={onCreateTemplate}
                onOpenRecommendedSuitcase={onOpenRecommendedSuitcase}
                showRecommendedSuitcase={showRecommendedSuitcase}
                compact
              />
            </div>
          )}

          <CloseButton onClose={onClose} variant="primary" />
        </div>
      </div>
    </div>
  );
};
