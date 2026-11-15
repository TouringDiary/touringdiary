import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useModal } from '@/context/ModalContext';
import { useUndoStack } from '@/hooks/useUndoStack';
import {
  buildAffiliateLink,
  buildProductAffiliateLink,
  getPartnerById,
  resolveBestPartner,
} from '@/services/partnerIntegrationService';
import type { PartnerIntegrations } from '@/types/partners';
import { isDraftWorkspaceId } from '@/utils/guestSuitcaseHelper';
import { isTdTemplate } from '@/utils/suitcaseDomain';
import { getSuitcaseItemProgress } from '../../suitcase/SuitcaseUtils';
import { checkDuplicateItem } from '../utils/duplicateCheck';
import { useSuitcaseActions } from './useSuitcaseActions';
import { useSuitcaseAssociationFlow } from './useSuitcaseAssociationFlow';
import { useSuitcaseEditorLogic } from './useSuitcaseEditorLogic';
import { useSuitcaseHiddenCategories } from './useSuitcaseHiddenCategories';
import { useSuitcaseItemActions } from './useSuitcaseItemActions';
import { type SeedItemsLocallyFn, useSuitcasePanelData } from './useSuitcasePanelData';
import { type SuitcasePanelExitBindings, useSuitcasePanelExit } from './useSuitcasePanelExit';
import { useSuitcaseSuggestionActions } from './useSuitcaseSuggestionActions';
import { useSuitcaseUndo } from './useSuitcaseUndo';

interface UseSuitcasePanelCompositionOptions {
  itineraryId: string | null;
  cityType?: string;
  suitcaseId?: string | null;
  initialAction?: 'create-suitcase' | 'create-template' | null;
  requestClose: () => void;
  registerCloseAttempt?: (handler: () => void) => void;
  onOverlayModalOpenChange?: (open: boolean) => void;
}

export function useSuitcasePanelComposition({
  itineraryId: propItineraryId,
  cityType,
  suitcaseId,
  initialAction,
  requestClose,
  registerCloseAttempt,
  onOverlayModalOpenChange,
}: UseSuitcasePanelCompositionOptions) {
  const seedItemsLocallyRef = useRef<SeedItemsLocallyFn | null>(null);
  const onBoundDiaryCleared = useCallback(() => {
    requestClose();
  }, [requestClose]);
  const data = useSuitcasePanelData(propItineraryId, cityType, suitcaseId, {
    seedItemsLocallyRef,
    onBoundDiaryCleared,
  });
  const { openModal } = useModal();

  const {
    pushAction,
    undo,
    redo,
    cancelUndo,
    cancelRedo,
    resetStack,
    canUndo,
    canRedo,
    hasPersistentUndo,
    beginExecution,
    endExecution,
    isExecuting,
  } = useUndoStack(30);

  const { activeTabId, setSelectedItemName, viewMode } = data.panelState;

  const isGuestUser = !data.currentUser;
  const activeDocumentIdRef = useRef(activeTabId);
  const newSuitcaseIdRef = useRef(data.panelState.newSuitcaseId);
  useLayoutEffect(() => {
    activeDocumentIdRef.current = activeTabId;
    newSuitcaseIdRef.current = data.panelState.newSuitcaseId;
  }, [activeTabId, data.panelState.newSuitcaseId]);

  const exitBindingsRef = useRef<SuitcasePanelExitBindings>({
    actions: null,
    associationLinkModalOpen: false,
  });
  const readActiveDocumentId = useCallback(() => activeDocumentIdRef.current, []);
  const readNewSuitcaseId = useCallback(() => newSuitcaseIdRef.current, []);
  const readExitBindings = useCallback(() => exitBindingsRef.current, []);
  const {
    suitcaseDocumentSave,
    requestCloseGuarded,
    handleCancelUnsavedChanges,
    handleDiscardAndExit,
    handleBackToSelector,
    handleSaveOnly,
  } = useSuitcasePanelExit({
    data,
    readActiveDocumentId,
    readNewSuitcaseId,
    resetStack,
    hasPersistentUndo,
    requestClose,
    registerCloseAttempt,
    readExitBindings,
  });

  // Lo stack e la selezione appartengono al documento aperto. Si azzerano solo
  // quando activeTabId cambia, dopo il commit: mai durante il render.
  const [undoScopeTabId, setUndoScopeTabId] = useState(activeTabId);
  useEffect(() => {
    if (undoScopeTabId === activeTabId) return;
    setUndoScopeTabId(activeTabId);
    resetStack();
    setSelectedItemName(null);
  }, [activeTabId, undoScopeTabId, resetStack, setSelectedItemName]);

  const hiddenCategories = useSuitcaseHiddenCategories({
    activeSuitcase: data.activeSuitcase,
    onUpdateCategoryVisibility: (patch) => {
      if (data.activeSuitcase?.id && !isTdTemplate(data.activeSuitcase)) {
        data.handleUpdateSuitcaseLocal(data.activeSuitcase.id, {
          ui_state: {
            ...data.activeSuitcase.ui_state,
            category_setup: patch.category_setup,
            hidden_category_ids: patch.hidden_category_ids,
            dismissed_category_ids: patch.dismissed_category_ids,
            category_display_order: patch.category_display_order,
          },
        });
        suitcaseDocumentSave.notifyLocalMutation();
      }
    },
  });

  const { performUndo, performRedo } = useSuitcaseUndo({
    undo,
    redo,
    cancelUndo,
    cancelRedo,
    isExecuting,
    beginExecution,
    endExecution,
    isWriteInProgress: () =>
      suitcaseDocumentSave.isSaving() || suitcaseDocumentSave.getPhase() === 'saving',
    viewMode,
    ...data.mutations,
    getActiveSuitcase: () => data.activeSuitcase ?? undefined,
    fetchUserSuitcases: data.fetchUserSuitcases,
    setHighlightItemId: data.panelState.setHighlightItemId,
    activeSuitcaseId: activeTabId,
    onShowToast: data.showToast,
    onStateSync: data.handleStateSync,
    localDocumentEdits:
      viewMode === 'editor' &&
      !!data.activeSuitcase &&
      !isGuestUser &&
      !isTdTemplate(data.activeSuitcase) &&
      !isDraftWorkspaceId(data.activeSuitcase.id),
    applyLocalSuitcasePatch: data.handleUpdateSuitcaseLocal,
    onCheckDuplicate: (id, name, cat, scId, isUndo) =>
      checkDuplicateItem(
        id,
        name,
        cat,
        scId,
        data.panelState.activeTabId,
        data.userSuitcasesRef.current,
        isUndo,
      ),
  });

  const itemActions = useSuitcaseItemActions({
    activeTabId: data.panelState.activeTabId,
    ...data.mutations,
    checkDuplicateItem: (id, name, cat, scId, isUndo) =>
      checkDuplicateItem(
        id,
        name,
        cat,
        scId,
        data.panelState.activeTabId,
        data.userSuitcasesRef.current,
        isUndo,
      ),
    getActiveSuitcase: () => {
      const id = data.panelState.activeTabId;
      if (!id) return undefined;
      return (
        data.userSuitcasesRef.current.find((suitcase) => suitcase.id === id) ??
        data.globalTemplates.find((template) => template.id === id)
      );
    },
    getSuitcaseById: (id: string) =>
      data.userSuitcasesRef.current.find((suitcase) => suitcase.id === id) ??
      data.globalTemplates.find((template) => template.id === id),
    handleStateSync: data.handleStateSync,
    pushAction,
    fetchUserSuitcases: data.fetchUserSuitcases,
    showToast: data.showToast,
    fetchBlacklist: data.fetchBlacklist,
    triggerBlacklistFlash: data.triggerBlacklistFlash,
    onDocumentDirty: suitcaseDocumentSave.notifyLocalMutation,
    onSuitcaseLocalUpdate: data.handleUpdateSuitcaseLocal,
  });
  const { handleAcceptAiSuggestion, handleRejectAiSuggestion, handleActivateOptionalCategory } =
    useSuitcaseSuggestionActions({
      data,
      itemActions,
      isGuestUser,
      viewMode,
      readActiveDocumentId,
      seedItemsLocallyRef,
      activateOptionalCategory:
        hiddenCategories.enhancedHiddenCategoriesLogic.activateOptionalCategory,
    });

  const editorLogic = useSuitcaseEditorLogic({
    activeSuitcase: data.activeSuitcase ?? null,
    ...itemActions,
    fetchBlacklist: data.fetchBlacklist,
    modalState: data.modalState,
    panelState: data.panelState,
    showToast: data.showToast,
    pushAction,
  });
  const panelMountedRef = useRef(true);
  const loginFrameRef = useRef<number | null>(null);
  useEffect(() => {
    panelMountedRef.current = true;
    return () => {
      panelMountedRef.current = false;
      if (loginFrameRef.current != null) {
        cancelAnimationFrame(loginFrameRef.current);
        loginFrameRef.current = null;
      }
    };
  }, []);

  const handleLogin = useCallback(() => {
    if (loginFrameRef.current != null) cancelAnimationFrame(loginFrameRef.current);
    loginFrameRef.current = requestAnimationFrame(() => {
      loginFrameRef.current = null;
      if (!panelMountedRef.current) return;
      openModal('auth', {
        returnTo: 'packingList',
        returnProps: { itineraryId: propItineraryId },
      });
    });
  }, [openModal, propItineraryId]);

  const associationFlow = useSuitcaseAssociationFlow({
    itinerary: data.itinerary,
    savedProjects: data.savedProjects,
    isDiaryAssociable: data.isDiaryAssociable,
    currentUser: data.currentUser,
    userSuitcases: data.userSuitcases,
    guestSuitcase: data.guestSuitcase,
    activeEditorSuitcaseId: data.panelState.activeTabId,
    fetchLinkedIds: data.fetchLinkedIds,
    fetchUserSuitcases: data.fetchUserSuitcases,
    clearNewSuitcaseSession: data.panelState.clearNewSuitcaseSession,
    setShowAssociationModal: data.modalState.setShowAssociationModal,
    setActiveTabId: data.panelState.setActiveTabId,
    setViewMode: data.panelState.setViewMode,
    showToast: data.showToast,
    onLoginRequired: handleLogin,
  });
  const categorySetupModalOpen = data.modalState.showCategorySetupModal;
  const recommendedSuitcaseModalOpen = data.modalState.showRecommendedSuitcaseModal;
  useLayoutEffect(() => {
    onOverlayModalOpenChange?.(categorySetupModalOpen || recommendedSuitcaseModalOpen);
  }, [categorySetupModalOpen, recommendedSuitcaseModalOpen, onOverlayModalOpenChange]);
  const handleConfirmAssociateSaved = useCallback(async () => {
    const suitcaseId = data.modalState.suitcaseToAssociate;
    if (!suitcaseId) return;

    try {
      await associationFlow.requestAssociation(suitcaseId, {
        successNavigation: 'selector',
        successToast: {
          message: 'Valigia associata al diario',
          description: 'La valigia è stata spostata nella sezione Diario.',
        },
        onBeforeLinkModal: () => data.modalState.setSuitcaseToAssociate(null),
        onSuccess: () => {
          data.modalState.setSuitcaseToAssociate(null);
          data.panelState.setSourceTab('trip');
        },
      });
    } catch (error: unknown) {
      console.error('[useSuitcasePanelComposition] Associazione valigia salvata:', error);
      throw error;
    }
  }, [associationFlow, data.modalState, data.panelState]);

  const actions = useSuitcaseActions({
    ...data,
    ...data.panelState,
    ...data.modalState,
    ...data.mutations,
    requestClose: requestCloseGuarded,
    handleLinkExisting: associationFlow.handleLinkExisting,
    onDocumentDirty:
      viewMode === 'editor' && data.activeSuitcase && !isTdTemplate(data.activeSuitcase)
        ? suitcaseDocumentSave.notifyLocalMutation
        : undefined,
    onSuitcaseLocalUpdate: data.handleUpdateSuitcaseLocal,
  });

  // Avvio automatico di una pipeline di creazione esistente (riuso degli handler della Dashboard Valigia).
  // L'intento iniziale è uno stato "da consumare": una volta eseguito viene azzerato, così l'effect
  // non si rieseguirà anche se gli handler cambiano identità o se isLoadingUser oscilla.
  const { handleCreateNew, handleCreateTemplate } = actions;
  const lastConsumedInitialActionRef = useRef<typeof initialAction>(undefined);
  useEffect(() => {
    if (!initialAction) {
      lastConsumedInitialActionRef.current = undefined;
    }
  }, [initialAction]);
  useEffect(() => {
    if (!initialAction || data.isLoadingUser) return;
    if (lastConsumedInitialActionRef.current === initialAction) return;
    lastConsumedInitialActionRef.current = initialAction;
    const run =
      initialAction === 'create-suitcase'
        ? handleCreateNew
        : initialAction === 'create-template'
          ? handleCreateTemplate
          : null;
    if (!run) return;
    const attemptedAction = initialAction;
    void run().catch((error: unknown) => {
      console.error('[useSuitcasePanelComposition] Creazione iniziale non riuscita:', error);
      if (!panelMountedRef.current || lastConsumedInitialActionRef.current !== attemptedAction) {
        return;
      }
      data.showToast(
        'Creazione non riuscita',
        'Non è stato possibile completare la creazione. Non è stata avviata una seconda volta.',
        'destructive',
      );
    });
  }, [initialAction, data.isLoadingUser, data.showToast, handleCreateNew, handleCreateTemplate]);
  useLayoutEffect(() => {
    exitBindingsRef.current = {
      actions,
      associationLinkModalOpen: associationFlow.linkModalOpen,
    };
  }, [actions, associationFlow.linkModalOpen]);

  const isDataReady = !data.isLoadingUser && data.linkedSuitcaseIds !== null;
  const showLoadingShell = !isDataReady && data.panelState.viewMode === 'selector';

  const handleConfirmAssociation = async () => {
    if (!data.panelState.newSuitcaseId || !data.itineraryId || !data.currentUser) return;
    if (actions.isTemplateDraftSession) return;
    const originDocumentId = readActiveDocumentId();
    const originSessionId = readNewSuitcaseId();
    try {
      await associationFlow.requestAssociation(data.panelState.newSuitcaseId, {
        successNavigation: 'selector',
        closeAssociationModal: true,
      });
    } catch (error: unknown) {
      console.error('[useSuitcasePanelComposition] Conferma associazione:', error);
      if (readActiveDocumentId() !== originDocumentId || readNewSuitcaseId() !== originSessionId) {
        return;
      }
      data.showToast(
        'Associazione non riuscita',
        'Non è stato possibile associare la valigia. Riprova.',
        'destructive',
      );
    }
  };
  const partnerIntegrations = useMemo<PartnerIntegrations>(
    () => ({ partners: data.configs.partner_integrations ?? {} }),
    [data.configs.partner_integrations],
  );

  const handleLinkBuild = useCallback(
    (providerId: string, productId: string) => {
      const partner = getPartnerById(partnerIntegrations, providerId);
      return partner ? buildProductAffiliateLink(partner, productId) : '';
    },
    [partnerIntegrations],
  );

  const handleLinkBuildSearch = useCallback(
    (query: string, category?: string) => {
      const bestPartner = resolveBestPartner(partnerIntegrations, { category });
      if (bestPartner) return buildAffiliateLink(bestPartner, { query });
      return `https://www.amazon.it/s?k=${encodeURIComponent(query)}`;
    },
    [partnerIntegrations],
  );

  const {
    checked: checkedCount,
    total: totalCount,
    percentage: progressPerc,
  } = getSuitcaseItemProgress(data.activeSuitcase?.suitcase_items);

  const panelInsetStyle: React.CSSProperties = {
    left:
      !data.panelState.isMobile && data.isSidebarOpen
        ? 'var(--active-sidebar-width, 30rem)'
        : !data.panelState.isMobile
          ? '5rem'
          : '0px',
    right: !data.panelState.isMobile && !data.isSidebarOpen ? '5rem' : '0px',
  };

  return {
    data,
    actions,
    itemActions,
    editorLogic,
    hiddenCategories,
    showLoadingShell,
    handleConfirmAssociation,
    handleSaveOnly,
    handleLogin,
    associationFlow,
    handleLinkBuild,
    handleLinkBuildSearch,
    totalCount,
    checkedCount,
    progressPerc,
    panelInsetStyle,
    performUndo,
    performRedo,
    canUndo: canUndo && suitcaseDocumentSave.phase !== 'saving' && !suitcaseDocumentSave.isSaving(),
    canRedo: canRedo && suitcaseDocumentSave.phase !== 'saving' && !suitcaseDocumentSave.isSaving(),
    suitcaseDocumentSave,
    handleBackToSelector,
    handleDiscardAndExit,
    handleCancelUnsavedChanges,
    forceClose: requestClose,
    handleConfirmAssociateSaved,
    handleActivateOptionalCategory,
    handleAcceptAiSuggestion,
    handleRejectAiSuggestion,
  };
}

export type SuitcasePanelComposition = ReturnType<typeof useSuitcasePanelComposition>;
