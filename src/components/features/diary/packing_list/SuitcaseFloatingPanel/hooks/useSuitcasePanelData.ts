import {
  type MutableRefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useConfig } from '@/context/ConfigContext';
import { useItinerary } from '@/context/ItineraryContext';
import { useUI } from '@/context/UIContext';
import { useUser } from '@/context/UserContext';
import {
  useCityTypesTemplates,
  useCloneSuitcase,
  useGlobalTemplates,
  useSuitcaseItemsMutations,
  useUserSuitcases,
  useUserTemplatePreferences,
} from '@/hooks/useSuitcaseSystem';
import { getRejectionsBySuitcaseAsync } from '@/services/suitcase/suitcaseRejectionsService';
import type { CategorySetupMap } from '@/types/packingCatalog';
import type { Suitcase, SuitcaseRejection } from '@/types/suitcase';
import type { ToastVariant } from '@/types/toast';
import { deriveItineraryCityTypes } from '@/utils/deriveItineraryCityTypes';
import {
  getDraftLocalRejections,
  getGuestSuitcase,
  isDraftWorkspaceId,
  mapDraftLocalRejectionsToRuntime,
} from '@/utils/guestSuitcaseHelper';
import { isDiaryAssociable as checkDiaryAssociable } from '@/utils/itineraryAssociability';
import { isTdTemplate } from '@/utils/suitcaseDomain';
import { useSuitcaseSelectors } from '../selectors/suitcaseSelectors';
import type { SuitcasePanelViewMode } from '../types/panelViewMode';
import { resolveDefaultSuitcaseTab } from '../types/sourceTab';
import { useFloatingPanelModals } from './useFloatingPanelModals';
import { useFloatingPanelStateSync } from './useFloatingPanelOptimisticUpdates';
import { useFloatingPanelState } from './useFloatingPanelState';
import { useSuitcaseAffiliate } from './useSuitcaseAffiliate';
import { useSuitcaseLifecycle } from './useSuitcaseLifecycle';
import { useSuitcaseSuggestions } from './useSuitcaseSuggestions';

export type { SuitcaseSourceTab } from '../types/sourceTab';
export {
  isSuitcaseDashboardEmpty,
  resolveDefaultSuitcaseTab,
  resolveInitialSuitcaseTab,
} from '../types/sourceTab';

export type SeedItemsLocallyFn = (
  candidates: { name: string; category: string }[],
  context?: string,
) => Promise<number>;

export interface SuitcasePanelDataOptions {
  seedItemsLocallyRef?: MutableRefObject<SeedItemsLocallyFn | null>;
  /** Diario aperto con questo pannello azzerato da clearItinerary. */
  onBoundDiaryCleared?: () => void;
}

export const useSuitcasePanelData = (
  propItineraryId: string | null,
  _cityType?: string,
  initialSuitcaseId?: string | null,
  panelOptions?: SuitcasePanelDataOptions,
) => {
  const { itinerary, savedProjects, saveProject } = useItinerary();
  const { cityManifest } = useUser();
  const liveItineraryId = itinerary?.id ?? null;
  const previousLiveItineraryIdRef = useRef(liveItineraryId);
  const [boundDiaryCleared, setBoundDiaryCleared] = useState(false);
  const onBoundDiaryCleared = panelOptions?.onBoundDiaryCleared;

  // L'id passato all'apertura è uno snapshot. Dopo lo svuotamento del diario (id null)
  // non va riusato: altrimenti il tab DIARIO continua a leggere le valigie del diario rimosso.
  useLayoutEffect(() => {
    const previousLiveId = previousLiveItineraryIdRef.current;
    previousLiveItineraryIdRef.current = liveItineraryId;
    if (boundDiaryCleared || propItineraryId === null || liveItineraryId !== null) return;
    if (previousLiveId !== propItineraryId) return;
    setBoundDiaryCleared(true);
    onBoundDiaryCleared?.();
  }, [boundDiaryCleared, liveItineraryId, onBoundDiaryCleared, propItineraryId]);

  const itineraryId = boundDiaryCleared ? null : (liveItineraryId ?? propItineraryId ?? null);
  const isDiaryAssociable = useMemo(() => checkDiaryAssociable(itinerary), [itinerary]);

  const { configs } = useConfig();
  const { isSidebarOpen } = useUI();

  /**
   * 1. Stato pannello
   *
   * Tab iniziale = INIZIA (start), aggiornato da resolveDefaultSuitcaseTab quando i dati sono pronti.
   */
  const panelState = useFloatingPanelState('selector', 'start');
  const modalState = useFloatingPanelModals();

  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [tempTitle, setTempTitle] = useState('');
  const titleInputRef = useRef<HTMLInputElement>(null);

  const [toast, setToast] = useState<{
    message: string;
    description?: string;
    variant: ToastVariant;
    visible: boolean;
  }>({
    message: '',
    variant: 'success',
    visible: false,
  });

  const [templatePreviewOverlays, setTemplatePreviewOverlays] = useState<
    Record<string, CategorySetupMap>
  >({});

  const updateTemplatePreviewOverlay = useCallback(
    (templateId: string, updater: (prev: CategorySetupMap) => CategorySetupMap) => {
      setTemplatePreviewOverlays((prev) => ({
        ...prev,
        [templateId]: updater(prev[templateId] ?? {}),
      }));
    },
    [],
  );

  const toastTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    };
  }, []);

  const showToast = useCallback(
    (message: string, description?: string, variant: ToastVariant = 'success') => {
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);

      setToast({ message, description, variant, visible: true });

      toastTimeoutRef.current = setTimeout(() => {
        setToast((prev) => ({ ...prev, visible: false }));
      }, 3000);
    },
    [],
  );

  /**
   * 2. Template globali
   */
  const {
    globalTemplates,
    isLoading: isLoadingGlobalTemplates,
    fetchError: globalTemplatesFetchError,
  } = useGlobalTemplates();

  /**
   * 3. Lifecycle
   *
   * Recupera:
   * - utente corrente
   * - id valigie collegate al diario
   */
  const { currentUser, linkedSuitcaseIds, fetchLinkedIds } = useSuitcaseLifecycle({
    itineraryId: itineraryId || null,
    activeTabId: panelState.activeTabId,
    setActiveTabId: panelState.setActiveTabId,
    viewMode: panelState.viewMode,
    setViewMode: panelState.setViewMode,
    sourceTab: panelState.sourceTab,
    setSourceTab: panelState.setSourceTab,
    setSelectedItemName: panelState.setSelectedItemName,
  });

  /**
   * 4. Valigie utente
   */
  const {
    suitcases: userSuitcases,
    setSuitcases: setUserSuitcases,
    isLoading: isLoadingUser,
    fetchSuitcases: fetchUserSuitcases,
  } = useUserSuitcases(currentUser?.id);

  const userSuitcasesRef = useRef(userSuitcases);
  useLayoutEffect(() => {
    userSuitcasesRef.current = userSuitcases;
  }, [userSuitcases]);

  /**
   * 5. Selectors derivati
   */
  const { tripSuitcases, savedSuitcases, userOwnedTemplates, activeSuitcase } =
    useSuitcaseSelectors(
      userSuitcases,
      globalTemplates,
      linkedSuitcaseIds,
      panelState.activeTabId,
      currentUser?.id,
    );

  const guestSuitcase = useMemo(
    () => userSuitcases.find((s) => isDraftWorkspaceId(s.id)) ?? null,
    [userSuitcases],
  );

  /**
   * 6. Blacklist (Rifiuti AI)
   */
  const [blacklistItems, setBlacklistItems] = useState<SuitcaseRejection[]>([]);
  const [isFetchingBlacklist, setIsFetchingBlacklist] = useState(false);
  const [isBlacklistFlashing, setIsBlacklistFlashing] = useState(false);
  const blacklistFlashTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const blacklistLoadedForIdRef = useRef<string | null>(null);
  const blacklistRequestRef = useRef(0);
  const activeSuitcaseIdRef = useRef<string | null>(activeSuitcase?.id ?? null);
  const blacklistSessionId = currentUser?.id ?? null;
  const blacklistSessionRef = useRef<string | null>(blacklistSessionId);

  useEffect(() => {
    return () => {
      if (blacklistFlashTimeoutRef.current) {
        clearTimeout(blacklistFlashTimeoutRef.current);
      }
    };
  }, []);

  const activeSuitcaseId = activeSuitcase?.id ?? null;
  const blacklistIdentityKey = `${blacklistSessionId ?? ''}\0${activeSuitcaseId ?? ''}`;
  const clearedBlacklistIdentityRef = useRef(blacklistIdentityKey);
  useLayoutEffect(() => {
    if (
      activeSuitcaseIdRef.current === activeSuitcaseId &&
      blacklistSessionRef.current === blacklistSessionId
    ) {
      return;
    }
    activeSuitcaseIdRef.current = activeSuitcaseId;
    blacklistSessionRef.current = blacklistSessionId;
    blacklistRequestRef.current += 1;
    blacklistLoadedForIdRef.current = null;
  }, [activeSuitcaseId, blacklistSessionId]);

  useEffect(() => {
    if (clearedBlacklistIdentityRef.current === blacklistIdentityKey) return;
    clearedBlacklistIdentityRef.current = blacklistIdentityKey;
    setBlacklistItems([]);
    setIsFetchingBlacklist(false);
  }, [blacklistIdentityKey]);

  const triggerBlacklistFlash = useCallback(() => {
    if (blacklistFlashTimeoutRef.current) clearTimeout(blacklistFlashTimeoutRef.current);
    setIsBlacklistFlashing(true);
    blacklistFlashTimeoutRef.current = setTimeout(() => setIsBlacklistFlashing(false), 2000);
  }, []);

  const activeDraftPresent =
    activeSuitcaseId !== null &&
    isDraftWorkspaceId(activeSuitcaseId) &&
    guestSuitcase?.id === activeSuitcaseId;

  const fetchBlacklist = useCallback(
    async (options?: { force?: boolean }) => {
      const suitcaseId = activeSuitcase?.id;
      if ((suitcaseId ?? null) !== activeSuitcaseIdRef.current) return;
      if (blacklistSessionRef.current !== blacklistSessionId) return;

      if (!suitcaseId) {
        blacklistRequestRef.current += 1;
        setBlacklistItems([]);
        blacklistLoadedForIdRef.current = null;
        setIsFetchingBlacklist(false);
        return;
      }

      if (!options?.force && blacklistLoadedForIdRef.current === suitcaseId) {
        return;
      }

      const requestId = blacklistRequestRef.current + 1;
      blacklistRequestRef.current = requestId;
      const sessionAtStart = blacklistSessionId;
      const isCurrent = () =>
        blacklistRequestRef.current === requestId &&
        activeSuitcaseIdRef.current === suitcaseId &&
        blacklistSessionRef.current === sessionAtStart;

      if (isDraftWorkspaceId(suitcaseId)) {
        if (!activeDraftPresent) {
          if (!isCurrent()) return;
          blacklistLoadedForIdRef.current = null;
          setBlacklistItems([]);
          setIsFetchingBlacklist(false);
          return;
        }
        try {
          const draft = getGuestSuitcase();
          if (!isCurrent()) return;
          if (!draft || draft.id !== suitcaseId) {
            blacklistLoadedForIdRef.current = null;
            setBlacklistItems([]);
            setIsFetchingBlacklist(false);
            console.error(
              '[useSuitcasePanelData] Bozza assente o non corrispondente: blacklist non verificata.',
            );
            return;
          }
          const locals = getDraftLocalRejections(draft);
          setBlacklistItems(mapDraftLocalRejectionsToRuntime(locals, suitcaseId));
          blacklistLoadedForIdRef.current = suitcaseId;
          setIsFetchingBlacklist(false);
        } catch (error: unknown) {
          console.error(
            '[useSuitcasePanelData] Lettura rifiuti della bozza non verificata:',
            error,
          );
          if (isCurrent()) {
            blacklistLoadedForIdRef.current = null;
            setBlacklistItems([]);
            setIsFetchingBlacklist(false);
          }
        }
        return;
      }

      setIsFetchingBlacklist(true);
      try {
        const rejections = await getRejectionsBySuitcaseAsync(suitcaseId);
        if (!isCurrent()) return;
        setBlacklistItems(rejections);
        blacklistLoadedForIdRef.current = suitcaseId;
      } catch (error: unknown) {
        console.error('[useSuitcasePanelData] Error fetching blacklist:', error);
        if (isCurrent()) blacklistLoadedForIdRef.current = null;
      } finally {
        if (isCurrent()) setIsFetchingBlacklist(false);
      }
    },
    [activeDraftPresent, activeSuitcase?.id, blacklistSessionId],
  );

  // Carica blacklist al cambio valigia attiva — badge toolbar corretto senza aprire Rifiutati.
  useEffect(() => {
    void fetchBlacklist();
  }, [fetchBlacklist]);

  /**
   * 7. Readiness selectors
   *
   * IMPORTANTE:
   * NON richiediamo currentUser !== null
   * perché:
   *
   * - utente anonimo → deve andare su TEMPLATE
   * - utente loggato senza valigie → TEMPLATE
   * - utente loggato con valigie → SALVATE
   *
   * quindi basta sapere che:
   * - loading terminato
   * - linkedSuitcaseIds disponibili
   *
   * `null` è una lettura non ancora verificata. Una lista non nulla è l'ultima
   * verifica riuscita: un refresh fallito dello stesso itinerario non è
   * osservabile qui, perché il lifecycle conserva la lista precedente.
   */

  /**
   * Selectors readiness
   *
   * IMPORTANTE:
   * - utente anonimo → dobbiamo comunque inizializzare il tab
   * - quindi NON aspettiamo isLoadingUser
   */

  /**
   * 8. Auto-selezione tab dinamica (logica UX definitiva)
   *
   * Auto-selezione tab deterministica
   *
   * Regole:
   *
   * - aspetta che linkedSuitcaseIds e userSuitcases siano caricati
   * - inizializza una sola volta il tab corretto
   * - aggiorna solo quando cambia il numero valigie nel diario
   */

  const previousTripCount = useRef<number>(0);
  const previousSavedCount = useRef<number>(0);
  const hasInitializedTab = useRef(false);
  /** Intent di apertura da modalProps — consumato una sola volta; la navigazione interna usa activeTabId. */
  const appliedInitialSuitcaseIdRef = useRef<string | null>(null);
  const initialIntentBaselineRef = useRef<{
    id: string;
    tab: string | null;
    mode: SuitcasePanelViewMode;
  } | null>(null);
  const [unresolvedInitialSuitcaseId, setUnresolvedInitialSuitcaseId] = useState<string | null>(
    null,
  );
  const observedAccountRef = useRef<string | null | undefined>(undefined);

  const accountId = currentUser?.id ?? null;
  const [suitcasesReadyForAccountId, setSuitcasesReadyForAccountId] = useState<
    string | null | undefined
  >(undefined);
  const suitcaseLoadSeenForAccountRef = useRef<string | null | undefined>(undefined);
  useLayoutEffect(() => {
    if (isLoadingUser) {
      suitcaseLoadSeenForAccountRef.current = accountId;
      return;
    }
    if (
      suitcaseLoadSeenForAccountRef.current === accountId &&
      suitcasesReadyForAccountId !== accountId
    ) {
      setSuitcasesReadyForAccountId(accountId);
    }
  }, [accountId, isLoadingUser, suitcasesReadyForAccountId]);
  const dataReady =
    suitcasesReadyForAccountId === accountId && !isLoadingUser && linkedSuitcaseIds !== null;

  useEffect(() => {
    if (observedAccountRef.current === undefined) {
      observedAccountRef.current = accountId;
      return;
    }
    if (observedAccountRef.current === accountId) return;
    observedAccountRef.current = accountId;
    hasInitializedTab.current = false;
    appliedInitialSuitcaseIdRef.current = null;
    initialIntentBaselineRef.current = null;
    previousTripCount.current = 0;
    previousSavedCount.current = 0;
    setUnresolvedInitialSuitcaseId(null);
  }, [accountId]);

  const { activeTabId, setActiveTabId, setSourceTab, setViewMode, sourceTab, viewMode } =
    panelState;
  const tripCount = tripSuitcases.length;
  const savedCount = savedSuitcases.length;

  useEffect(() => {
    if (!initialSuitcaseId) {
      appliedInitialSuitcaseIdRef.current = null;
      initialIntentBaselineRef.current = null;
      if (unresolvedInitialSuitcaseId !== null) setUnresolvedInitialSuitcaseId(null);
      return;
    }
    if (initialIntentBaselineRef.current?.id !== initialSuitcaseId) {
      initialIntentBaselineRef.current = {
        id: initialSuitcaseId,
        tab: activeTabId,
        mode: viewMode,
      };
    }
    if (!dataReady || appliedInitialSuitcaseIdRef.current === initialSuitcaseId) return;

    const userEntity = userSuitcases.find((suitcase) => suitcase.id === initialSuitcaseId);
    if (!userEntity && isLoadingGlobalTemplates) return;

    const entity =
      userEntity ?? globalTemplates.find((template) => template.id === initialSuitcaseId);
    if (!entity) {
      if (unresolvedInitialSuitcaseId !== initialSuitcaseId) {
        setUnresolvedInitialSuitcaseId(initialSuitcaseId);
      }
      return;
    }

    const intentBaseline = initialIntentBaselineRef.current;
    const userMovedBeforeOpen =
      intentBaseline !== null &&
      (intentBaseline.tab !== activeTabId || intentBaseline.mode !== viewMode);
    if (userMovedBeforeOpen) {
      if (unresolvedInitialSuitcaseId !== null) setUnresolvedInitialSuitcaseId(null);
      appliedInitialSuitcaseIdRef.current = initialSuitcaseId;
      return;
    }

    if (unresolvedInitialSuitcaseId !== null) setUnresolvedInitialSuitcaseId(null);
    setActiveTabId(initialSuitcaseId);
    setViewMode(isTdTemplate(entity) ? 'viewer' : 'editor');
    hasInitializedTab.current = true;
    appliedInitialSuitcaseIdRef.current = initialSuitcaseId;
  }, [
    initialSuitcaseId,
    dataReady,
    userSuitcases,
    globalTemplates,
    isLoadingGlobalTemplates,
    setActiveTabId,
    setViewMode,
    unresolvedInitialSuitcaseId,
    activeTabId,
    viewMode,
  ]);

  useEffect(() => {
    if (!dataReady || hasInitializedTab.current) return;
    if (initialSuitcaseId && unresolvedInitialSuitcaseId !== initialSuitcaseId) return;

    const initialTab = resolveDefaultSuitcaseTab(tripCount, savedCount);
    setSourceTab(initialTab);
    hasInitializedTab.current = true;
    previousTripCount.current = tripCount;
    previousSavedCount.current = savedCount;
  }, [
    dataReady,
    tripCount,
    savedCount,
    setSourceTab,
    initialSuitcaseId,
    unresolvedInitialSuitcaseId,
  ]);

  useEffect(() => {
    if (!dataReady || !hasInitializedTab.current) return;

    const initialTab = resolveDefaultSuitcaseTab(tripCount, savedCount);

    if (
      tripCount !== previousTripCount.current ||
      (savedCount !== previousSavedCount.current &&
        (sourceTab === 'default' || sourceTab === 'start'))
    ) {
      if (activeTabId && isDraftWorkspaceId(activeTabId)) {
        previousTripCount.current = tripCount;
        previousSavedCount.current = savedCount;
        return;
      }
      setSourceTab(initialTab);
    }

    previousTripCount.current = tripCount;
    previousSavedCount.current = savedCount;
  }, [dataReady, tripCount, savedCount, setSourceTab, sourceTab, activeTabId]);

  const prevPanelViewModeRef = useRef<SuitcasePanelViewMode | null>(null);
  const selectorRefreshRef = useRef(0);

  // Refresh selector: solo al ritorno da editor/viewer (mount iniziale coperto da lifecycle + useUserSuitcases).
  useEffect(() => {
    const prevViewMode = prevPanelViewModeRef.current;
    prevPanelViewModeRef.current = panelState.viewMode;

    if (panelState.viewMode !== 'selector') return;
    if (prevViewMode === null || prevViewMode === 'selector') return;

    const refreshId = selectorRefreshRef.current + 1;
    selectorRefreshRef.current = refreshId;
    const sessionAtStart = blacklistSessionRef.current;
    const refreshStillCurrent = () =>
      selectorRefreshRef.current === refreshId &&
      prevPanelViewModeRef.current === 'selector' &&
      blacklistSessionRef.current === sessionAtStart;

    void fetchLinkedIds().then(
      (result) => {
        if (!refreshStillCurrent()) return;
        if (result.status === 'unavailable') {
          console.error('[useSuitcasePanelData] Aggiornamento collegamenti non disponibile.');
        }
      },
      (error: unknown) => {
        if (!refreshStillCurrent()) return;
        console.error('[useSuitcasePanelData] Aggiornamento collegamenti:', error);
      },
    );
    void fetchUserSuitcases().then(
      (result) => {
        if (!refreshStillCurrent()) return;
        if (result.status !== 'ready') {
          console.error('[useSuitcasePanelData] Aggiornamento valigie non disponibile.');
        }
      },
      (error: unknown) => {
        if (!refreshStillCurrent()) return;
        console.error('[useSuitcasePanelData] Aggiornamento valigie:', error);
      },
    );
  }, [panelState.viewMode, fetchLinkedIds, fetchUserSuitcases]);

  /**
   * 9. Affiliate + Suggestions
   */

  const itineraryCityTypes = useMemo(
    () => deriveItineraryCityTypes(itinerary, cityManifest),
    [itinerary, cityManifest],
  );

  const { suggestedTemplateIds } = useCityTypesTemplates(itineraryCityTypes);

  const { preferences, togglePreference } = useUserTemplatePreferences(currentUser?.id);

  const { affiliateMaps, isLoadingTriggers } = useSuitcaseAffiliate(
    activeSuitcase || tripSuitcases[0],
  );

  const { handleStateSync } = useFloatingPanelStateSync(setUserSuitcases, panelState.activeTabId);

  const handleUpdateSuitcaseLocal = useCallback(
    (id: string, updates: Partial<Suitcase>) => {
      setUserSuitcases((prev) => prev.map((s) => (s.id === id ? { ...s, ...updates } : s)));
    },
    [setUserSuitcases],
  );

  /**
   * 10. Mutations
   */
  const mutations = useSuitcaseItemsMutations();
  const { cloneSuitcase, isCloning } = useCloneSuitcase();

  /**
   * 11. Suggestions engine
   */

  const suggestions = useSuitcaseSuggestions({
    linkedSuitcaseIds,
    suggestedTemplateIds,
    globalTemplates,
    activeSuitcase,
    itinerary,
    fetchUserSuitcases,
    setSaveStatus,
    showToast,
    seedItemsLocallyRef: panelOptions?.seedItemsLocallyRef,
  });

  /**
   * RETURN
   */

  return {
    itineraryId,
    configs,
    isSidebarOpen,
    panelState,
    modalState,
    saveStatus,
    setSaveStatus,
    isEditingTitle,
    setIsEditingTitle,
    tempTitle,
    setTempTitle,
    titleInputRef,
    toast,
    showToast,
    globalTemplates,
    isLoadingGlobalTemplates,
    globalTemplatesFetchError,
    currentUser,
    linkedSuitcaseIds,
    fetchLinkedIds,
    userSuitcases,
    setUserSuitcases,
    userSuitcasesRef,
    isLoadingUser,
    fetchUserSuitcases,
    suggestedTemplateIds,
    preferences,
    togglePreference,
    tripSuitcases,
    savedSuitcases,
    userOwnedTemplates,
    guestSuitcase,
    activeSuitcase,
    itineraryCityTypes,
    affiliateMaps,
    isLoadingAffiliateTriggers: isLoadingTriggers,
    handleStateSync,
    handleUpdateSuitcaseLocal,
    mutations,
    isCreatingSuitcase: modalState.isCreatingFromConfiguration,
    cloneSuitcase,
    isCloning,
    itinerary,
    savedProjects,
    saveProject,
    isDiaryAssociable,
    hasSuitcaseLinkedToDiary: tripSuitcases.length > 0,
    adminSuitcasePlaceholders: configs.suitcase_placeholders ?? {},
    blacklistItems,
    blacklistCount: blacklistItems.length,
    isFetchingBlacklist,
    isBlacklistFlashing,
    triggerBlacklistFlash,
    fetchBlacklist,
    templatePreviewOverlays,
    updateTemplatePreviewOverlay,
    ...suggestions,
  };
};
