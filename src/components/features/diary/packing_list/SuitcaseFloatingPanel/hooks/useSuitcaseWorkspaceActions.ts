import { useRef } from 'react';
import {
  ensureUiStateForPersist,
  mergeTemplateWithOverlay,
  resolveCategorySetup,
} from '@/domain/packing/categorySetup';
import { createWorkspaceFromConfiguration } from '@/hooks/suitcase/createWorkspaceFromConfiguration';
import {
  createDraftWorkspaceFromMergedItems,
  createDraftWorkspaceFromSuitcase,
  createDraftWorkspaceFromTemplate,
  DRAFT_OVERWRITE_NEW_SUITCASE,
  DRAFT_OVERWRITE_NEW_TEMPLATE,
  DRAFT_OVERWRITE_SAVE_AS_TEMPLATE,
  DRAFT_OVERWRITE_SUGGESTED_TEMPLATES,
} from '@/hooks/suitcase/useSuitcaseCrud';
import { mergeTemplateItems } from '@/hooks/useSuitcaseSystem';
import { composeTdTemplateItemsAsync } from '@/services/suitcase/packingCompositionService';
import { fetchClonedTemplateDetailsAsync } from '@/services/suitcaseService';
import type { Suitcase } from '@/types/suitcase';
import {
  abandonDraftWorkspace,
  getGuestSuitcase,
  hasDraftWorkspaceInStorage,
  isDraftWorkspaceId,
  saveGuestSuitcase,
  toDraftWorkspaceSeedItems,
} from '@/utils/guestSuitcaseHelper';
import { isAssociableSuitcase, isTdTemplate } from '@/utils/suitcaseDomain';
import type { CategorySetupConfigurationResult } from '../../suitcase/CategorySetupConfigurationModal';
import { draftItemsFromSeed, restoreUnopenedDraft } from './suitcaseActionDraft';
import { createSuitcaseActionReads } from './suitcaseActionReads';
import type { SuitcaseActionsProps } from './suitcaseActionTypes';
import type { PendingWorkspaceCreate } from './useFloatingPanelModals';

export function useSuitcaseWorkspaceActions({
  currentUser,
  activeTabId,
  setActiveTabId,
  setViewMode,
  fetchLinkedIds,
  fetchUserSuitcases,
  setUserSuitcases,
  cloneSuitcase,
  globalTemplates,
  userOwnedTemplates,
  mergedSuggestedItems,
  suggestedTemplates,
  setIsMerging,
  showToast,
  beginNewSuitcaseSession,
  clearNewSuitcaseSession,
  setShowDraftOverwriteModal,
  setShowRecommendedSuitcaseModal,
  setShowCategorySetupModal,
  pendingWorkspaceCreate,
  setPendingWorkspaceCreate,
  setIsCreatingFromConfiguration,
  draftOverwriteIntent,
  setDraftOverwriteIntent,
  pendingMergeSources,
  setPendingMergeSources,
  templatePreviewOverlays = {},
}: SuitcaseActionsProps) {
  const { readUserSuitcases, describeSuitcaseRefresh, joinRefreshNotes } =
    createSuitcaseActionReads({ fetchLinkedIds, fetchUserSuitcases });
  const overwriteInFlightRef = useRef(false);
  const templateOpenInFlightRef = useRef(false);
  const mergeInFlightRef = useRef(false);
  const categorySetupInFlightRef = useRef(false);
  const categorySetupOpenRef = useRef(false);
  const openedEditorIdRef = useRef<string | null>(null);
  const pendingOverwriteAfterSetupRef = useRef<{
    intent: string;
    sources: Suitcase[] | null;
  } | null>(null);

  const openNewSuitcaseEditor = (suitcase: Suitcase) => {
    const openedId = suitcase.id;
    openedEditorIdRef.current = openedId;
    setUserSuitcases((prev) => [
      suitcase,
      ...prev.filter((s) => !isDraftWorkspaceId(s.id) && s.id !== suitcase.id),
    ]);
    beginNewSuitcaseSession(openedId);
    void readUserSuitcases('Apertura editor').then((suitcases) => {
      if (openedEditorIdRef.current !== openedId) return;
      const note = describeSuitcaseRefresh(suitcases);
      if (!note) return;
      showToast('Bozza aperta', `La bozza è aperta. ${note}`, 'success');
    });
  };

  const allResolvableTemplates = [...globalTemplates, ...userOwnedTemplates];

  const resolveTemplateDetails = async (templateId: string): Promise<Suitcase | null> => {
    const cached = allResolvableTemplates.find((t) => t.id === templateId);
    if (cached) return cached;
    return fetchClonedTemplateDetailsAsync(templateId);
  };

  const openTemplateAsDraftWorkspace = async (
    templateId: string,
  ): Promise<'opened' | 'unavailable' | 'in_progress' | 'retryable'> => {
    if (templateOpenInFlightRef.current) return 'in_progress';
    if (
      mergeInFlightRef.current ||
      categorySetupInFlightRef.current ||
      categorySetupOpenRef.current
    ) {
      showToast(
        'Operazione già in corso',
        'Un’altra modifica della bozza è in corso. Attendi prima di aprirne un’altra.',
        'neutral',
      );
      return 'in_progress';
    }
    templateOpenInFlightRef.current = true;
    const previousDraft = getGuestSuitcase();
    let opened = false;
    let writtenId: string | null = null;
    const releaseWrittenDraft = () => {
      restoreUnopenedDraft(previousDraft, opened, writtenId);
    };
    try {
      const template = await resolveTemplateDetails(templateId);
      if (!template) {
        showToast(
          'Template non disponibile',
          'Il template non è stato trovato e non è stato aperto.',
          'destructive',
        );
        return 'unavailable';
      }

      const userId = currentUser?.id || 'guest';
      const isGuest = userId === 'guest' || !currentUser;
      const overlay = templatePreviewOverlays[templateId];

      let resolvedTemplate = template;
      if (overlay && Object.keys(overlay).length > 0) {
        const withSetup = mergeTemplateWithOverlay(template, overlay);
        if (isTdTemplate(template)) {
          const items = await composeTdTemplateItemsAsync(template, {
            categorySetup: resolveCategorySetup(withSetup),
          });
          resolvedTemplate = {
            ...withSetup,
            suitcase_items: items,
          };
        } else {
          resolvedTemplate = withSetup;
        }
      }

      if (isGuest) {
        let newTitle = resolvedTemplate.title;
        if (newTitle?.startsWith('Template ')) {
          newTitle = newTitle.replace('Template ', 'Valigia ');
        }
        const createdId = await cloneSuitcase(templateId, userId, newTitle);
        writtenId = createdId;
        const draftSc = getGuestSuitcase();
        if (!draftSc || draftSc.id !== createdId) {
          releaseWrittenDraft();
          showToast(
            'Bozza non disponibile',
            previousDraft
              ? 'Non è stato possibile aprire la bozza appena creata. La bozza precedente resta disponibile.'
              : 'Non è stato possibile aprire la bozza appena creata.',
            'destructive',
          );
          return 'retryable';
        }
        if (resolvedTemplate !== template) {
          saveGuestSuitcase({
            ...draftSc,
            suitcase_items: draftItemsFromSeed(
              toDraftWorkspaceSeedItems(resolvedTemplate.suitcase_items ?? [], {
                is_checked: false,
                is_ai_suggestion: false,
              }),
            ),
            custom_categories: resolvedTemplate.custom_categories ?? draftSc.custom_categories,
            ui_state: ensureUiStateForPersist({
              ...draftSc,
              ui_state: resolvedTemplate.ui_state,
              custom_categories: resolvedTemplate.custom_categories ?? draftSc.custom_categories,
            }),
          });
          const updatedDraft = getGuestSuitcase();
          if (!updatedDraft || updatedDraft.id !== createdId) {
            releaseWrittenDraft();
            showToast(
              'Bozza non disponibile',
              previousDraft
                ? 'La bozza modificata non corrisponde a quella appena creata. La bozza precedente resta disponibile.'
                : 'La bozza modificata non corrisponde a quella appena creata.',
              'destructive',
            );
            return 'retryable';
          }
          openNewSuitcaseEditor(updatedDraft);
          opened = true;
          return 'opened';
        }
        openNewSuitcaseEditor(draftSc);
        opened = true;
        return 'opened';
      }

      const draft = createDraftWorkspaceFromTemplate(userId, resolvedTemplate);
      writtenId = draft.id;
      openNewSuitcaseEditor(draft);
      opened = true;
      return 'opened';
    } catch (error: unknown) {
      releaseWrittenDraft();
      throw error;
    } finally {
      templateOpenInFlightRef.current = false;
    }
  };

  const openMergedSourcesAsDraftWorkspace = async (
    sources: Suitcase[],
  ): Promise<'opened' | 'no-items' | 'busy'> => {
    if (
      templateOpenInFlightRef.current ||
      categorySetupInFlightRef.current ||
      categorySetupOpenRef.current
    ) {
      showToast(
        'Operazione già in corso',
        'Un’altra modifica della bozza è in corso. Attendi prima di unire i template.',
        'neutral',
      );
      return 'busy';
    }
    if (!currentUser) {
      throw new Error('Utente non disponibile per unire i template.');
    }
    if (sources.length === 0) {
      showToast(
        'Nessun elemento',
        'I template selezionati non contengono elementi da unire.',
        'destructive',
      );
      return 'no-items';
    }

    const previousDraft = getGuestSuitcase();
    let opened = false;
    let writtenId: string | null = null;
    try {
      const mergedItems = mergeTemplateItems(sources);
      if (mergedItems.length === 0) {
        showToast(
          'Nessun elemento',
          'I template selezionati non contengono elementi da unire.',
          'destructive',
        );
        return 'no-items';
      }
      const names = sources.map((s) => s.title).join(' + ');
      const mergedTitleValue = `Valigia ${names}`;
      const icon = sources[0]?.icon ?? '🎒';
      const draft = createDraftWorkspaceFromMergedItems(
        currentUser.id,
        mergedTitleValue,
        mergedItems,
        icon,
      );
      writtenId = draft.id;
      openNewSuitcaseEditor(draft);
      opened = true;
      return 'opened';
    } catch (error: unknown) {
      restoreUnopenedDraft(previousDraft, opened, writtenId);
      throw error;
    }
  };

  const openCategorySetupModal = (pending: PendingWorkspaceCreate) => {
    categorySetupOpenRef.current = true;
    setPendingWorkspaceCreate(pending);
    setShowCategorySetupModal(true);
  };

  const handleCancelCategorySetup = () => {
    categorySetupOpenRef.current = false;
    setShowCategorySetupModal(false);
    setPendingWorkspaceCreate(null);
    const pendingOverwrite = pendingOverwriteAfterSetupRef.current;
    pendingOverwriteAfterSetupRef.current = null;
    if (!pendingOverwrite) return;
    setDraftOverwriteIntent(pendingOverwrite.intent);
    setPendingMergeSources(pendingOverwrite.sources);
    setShowDraftOverwriteModal(true);
  };

  const handleConfirmCategorySetup = async (result: CategorySetupConfigurationResult) => {
    if (!pendingWorkspaceCreate || categorySetupInFlightRef.current) return;
    if (
      mergeInFlightRef.current ||
      templateOpenInFlightRef.current ||
      overwriteInFlightRef.current
    ) {
      showToast(
        'Operazione già in corso',
        'Un’altra modifica della bozza è in corso. La configurazione non è stata applicata.',
        'neutral',
      );
      return;
    }

    const userId = currentUser?.id || 'guest';
    const previousDraft = getGuestSuitcase();
    let opened = false;
    let writtenId: string | null = null;
    categorySetupInFlightRef.current = true;
    setIsCreatingFromConfiguration(true);

    try {
      const workspace = await createWorkspaceFromConfiguration({
        userId,
        title: pendingWorkspaceCreate.title,
        icon: pendingWorkspaceCreate.icon,
        workspaceKind: pendingWorkspaceCreate.kind,
        categorySetup: result.categorySetup,
        customCategories: result.customCategories,
      });
      writtenId = workspace.id;
      pendingOverwriteAfterSetupRef.current = null;

      setShowCategorySetupModal(false);
      setPendingWorkspaceCreate(null);
      openNewSuitcaseEditor(workspace);
      opened = true;
    } catch (err) {
      restoreUnopenedDraft(previousDraft, opened, writtenId);
      console.error('Error creating workspace from configuration:', err);
      showToast(
        'Creazione non riuscita',
        'Non è stato possibile creare la valigia. Riprova.',
        'destructive',
      );
    } finally {
      categorySetupInFlightRef.current = false;
      setIsCreatingFromConfiguration(false);
      if (opened) categorySetupOpenRef.current = false;
    }
  };

  const requestNewSuitcaseConfiguration = () => {
    openCategorySetupModal({
      kind: 'suitcase',
      title: 'Nuova Valigia',
      icon: '🎒',
    });
  };

  const requestNewTemplateConfiguration = () => {
    openCategorySetupModal({
      kind: 'user_template',
      title: 'Nuovo Template',
      icon: '🎒',
    });
  };

  const createAndOpenNewSuitcase = async () => {
    requestNewSuitcaseConfiguration();
  };

  const createAndOpenNewTemplate = async () => {
    requestNewTemplateConfiguration();
  };

  const handleDiscardSuitcase = async (): Promise<boolean> => {
    if (activeTabId && isDraftWorkspaceId(activeTabId)) {
      const storedDraft = getGuestSuitcase();
      if (!storedDraft || storedDraft.id !== activeTabId) {
        showToast(
          'Bozza non abbandonata',
          'La bozza aperta non corrisponde a quella salvata in locale.',
          'destructive',
        );
        return false;
      }
      try {
        abandonDraftWorkspace();
      } catch (err) {
        console.error('Error abandoning draft workspace:', err);
        showToast(
          'Operazione non riuscita',
          'Non è stato possibile abbandonare la bozza. Riprova.',
          'destructive',
        );
        return false;
      }
      const suitcases = await readUserSuitcases('Abbandono bozza');
      showToast(
        'Modifiche non salvate',
        joinRefreshNotes(
          'La bozza locale è stata abbandonata.',
          describeSuitcaseRefresh(suitcases),
        ),
        'success',
      );
    }
    clearNewSuitcaseSession();
    setViewMode('selector');
    setActiveTabId(null);
    return true;
  };

  const handleUseSuggestedTemplates = async () => {
    if (mergeInFlightRef.current || mergedSuggestedItems.length === 0 || !currentUser) return;
    if (
      templateOpenInFlightRef.current ||
      categorySetupInFlightRef.current ||
      categorySetupOpenRef.current ||
      overwriteInFlightRef.current
    ) {
      showToast(
        'Operazione già in corso',
        'Un’altra modifica della bozza è in corso. L’unione non è stata avviata.',
        'neutral',
      );
      return;
    }
    mergeInFlightRef.current = true;
    setIsMerging(true);
    try {
      if (hasDraftWorkspaceInStorage()) {
        setPendingMergeSources(suggestedTemplates);
        setDraftOverwriteIntent(DRAFT_OVERWRITE_SUGGESTED_TEMPLATES);
        setShowDraftOverwriteModal(true);
        return;
      }
      await openMergedSourcesAsDraftWorkspace(suggestedTemplates);
    } catch (error: unknown) {
      console.error('[useSuitcaseActions] Unione template suggeriti:', error);
      showToast(
        'Unione non riuscita',
        'Non è stato possibile unire i template. La bozza precedente non è stata sostituita se la creazione non si è aperta.',
        'destructive',
      );
    } finally {
      mergeInFlightRef.current = false;
      setIsMerging(false);
    }
  };

  const handleOpenRecommendedSuitcase = () => {
    if (!currentUser) {
      showToast(
        'Accesso richiesto',
        'Effettua il login per usare la Valigia Personalizzata.',
        'destructive',
      );
      return;
    }
    setShowRecommendedSuitcaseModal(true);
  };

  const handleConfirmRecommendedSuitcase = async (selectedSources: Suitcase[]) => {
    if (mergeInFlightRef.current || !currentUser || selectedSources.length === 0) return;
    if (
      templateOpenInFlightRef.current ||
      categorySetupInFlightRef.current ||
      categorySetupOpenRef.current ||
      overwriteInFlightRef.current
    ) {
      showToast(
        'Operazione già in corso',
        'Un’altra modifica della bozza è in corso. L’unione non è stata avviata.',
        'neutral',
      );
      return;
    }
    mergeInFlightRef.current = true;
    setIsMerging(true);
    try {
      if (hasDraftWorkspaceInStorage()) {
        setPendingMergeSources(selectedSources);
        setDraftOverwriteIntent(DRAFT_OVERWRITE_SUGGESTED_TEMPLATES);
        setShowDraftOverwriteModal(true);
        return;
      }
      const opened = await openMergedSourcesAsDraftWorkspace(selectedSources);
      if (opened === 'opened') setShowRecommendedSuitcaseModal(false);
    } catch (error: unknown) {
      console.error('[useSuitcaseActions] Valigia consigliata:', error);
      showToast(
        'Unione non riuscita',
        'Non è stato possibile preparare la valigia consigliata. Riprova.',
        'destructive',
      );
    } finally {
      mergeInFlightRef.current = false;
      setIsMerging(false);
    }
  };

  const handleUseTemplate = async (templateId: string) => {
    if (
      mergeInFlightRef.current ||
      templateOpenInFlightRef.current ||
      categorySetupInFlightRef.current ||
      categorySetupOpenRef.current ||
      overwriteInFlightRef.current
    ) {
      showToast(
        'Operazione già in corso',
        'Un’altra modifica della bozza è in corso. Il template non è stato aperto.',
        'neutral',
      );
      return;
    }
    try {
      if (hasDraftWorkspaceInStorage()) {
        setDraftOverwriteIntent(templateId);
        setShowDraftOverwriteModal(true);
        return;
      }
      await openTemplateAsDraftWorkspace(templateId);
    } catch (e) {
      console.error('Error opening template as draft workspace', e);
      showToast(
        'Apertura non riuscita',
        'Non è stato possibile aprire il template. Riprova.',
        'destructive',
      );
    }
  };

  const handleSaveAsTemplate = async (suitcaseId: string) => {
    if (!currentUser) return;
    if (
      mergeInFlightRef.current ||
      templateOpenInFlightRef.current ||
      categorySetupInFlightRef.current ||
      categorySetupOpenRef.current ||
      overwriteInFlightRef.current
    ) {
      showToast(
        'Operazione già in corso',
        'Un’altra modifica della bozza è in corso. Il template non è stato preparato.',
        'neutral',
      );
      return;
    }

    const previousDraft = getGuestSuitcase();
    let opened = false;
    let writtenId: string | null = null;
    try {
      const source = await fetchClonedTemplateDetailsAsync(suitcaseId);

      if (!source || !isAssociableSuitcase(source)) {
        showToast(
          'Operazione non disponibile',
          'Solo le valigie possono essere salvate come template.',
          'destructive',
        );
        return;
      }

      if (hasDraftWorkspaceInStorage()) {
        setDraftOverwriteIntent(`${DRAFT_OVERWRITE_SAVE_AS_TEMPLATE}:${suitcaseId}`);
        setShowDraftOverwriteModal(true);
        return;
      }

      const draft = createDraftWorkspaceFromSuitcase(currentUser.id, source, 'user_template');
      writtenId = draft.id;
      openNewSuitcaseEditor(draft);
      opened = true;
    } catch (error: unknown) {
      restoreUnopenedDraft(previousDraft, opened, writtenId);
      console.error('[useSuitcaseActions] Salvataggio come template:', error);
      showToast(
        'Operazione non riuscita',
        'Non è stato possibile preparare il template. Riprova.',
        'destructive',
      );
    }
  };

  const handleCreateNew = async () => {
    if (
      mergeInFlightRef.current ||
      templateOpenInFlightRef.current ||
      categorySetupInFlightRef.current ||
      categorySetupOpenRef.current ||
      overwriteInFlightRef.current
    ) {
      showToast(
        'Operazione già in corso',
        'Un’altra modifica della bozza è in corso. La nuova valigia non è stata avviata.',
        'neutral',
      );
      return;
    }
    if (hasDraftWorkspaceInStorage()) {
      setDraftOverwriteIntent(DRAFT_OVERWRITE_NEW_SUITCASE);
      setShowDraftOverwriteModal(true);
      return;
    }
    await createAndOpenNewSuitcase();
  };

  const handleConfirmDraftOverwrite = async () => {
    if (
      overwriteInFlightRef.current ||
      mergeInFlightRef.current ||
      categorySetupInFlightRef.current ||
      categorySetupOpenRef.current ||
      templateOpenInFlightRef.current
    ) {
      return;
    }
    const intent = draftOverwriteIntent;
    if (!intent) return;
    overwriteInFlightRef.current = true;
    const sourcesSnapshot = pendingMergeSources;
    setShowDraftOverwriteModal(false);
    setDraftOverwriteIntent(null);
    let completed = false;
    let handedToCategorySetup = false;

    try {
      if (intent === DRAFT_OVERWRITE_NEW_TEMPLATE) {
        await createAndOpenNewTemplate();
        handedToCategorySetup = true;
        return;
      }
      if (intent === DRAFT_OVERWRITE_SUGGESTED_TEMPLATES) {
        const sources = sourcesSnapshot ?? suggestedTemplates;
        setPendingMergeSources(null);
        const mergeResult = await openMergedSourcesAsDraftWorkspace(sources);
        completed = mergeResult === 'opened';
        if (mergeResult === 'opened') setShowRecommendedSuitcaseModal(false);
        return;
      }
      const saveAsPrefix = `${DRAFT_OVERWRITE_SAVE_AS_TEMPLATE}:`;
      if (intent.startsWith(saveAsPrefix)) {
        const suitcaseId = intent.slice(saveAsPrefix.length);
        if (!suitcaseId || !currentUser) {
          showToast(
            'Operazione non completata',
            'Il template da creare non è stato identificato. La bozza precedente è ancora disponibile.',
            'destructive',
          );
          return;
        }
        const previousDraft = getGuestSuitcase();
        let opened = false;
        let writtenId: string | null = null;
        try {
          const source = await fetchClonedTemplateDetailsAsync(suitcaseId);
          if (!source || !isAssociableSuitcase(source)) {
            showToast(
              'Operazione non disponibile',
              'Solo le valigie possono essere salvate come template. La bozza precedente è ancora disponibile.',
              'destructive',
            );
            return;
          }
          const draft = createDraftWorkspaceFromSuitcase(currentUser.id, source, 'user_template');
          writtenId = draft.id;
          openNewSuitcaseEditor(draft);
          opened = true;
        } catch (error: unknown) {
          restoreUnopenedDraft(previousDraft, opened, writtenId);
          throw error;
        }
        completed = true;
        return;
      }
      if (intent !== DRAFT_OVERWRITE_NEW_SUITCASE) {
        const outcome = await openTemplateAsDraftWorkspace(intent);
        completed = outcome === 'opened';
        return;
      }
      await createAndOpenNewSuitcase();
      handedToCategorySetup = true;
    } catch (error: unknown) {
      console.error('[useSuitcaseActions] Sostituzione bozza:', error);
      showToast(
        'Operazione non completata',
        'La nuova bozza non è stata preparata. La bozza precedente non è stata eliminata in anticipo.',
        'destructive',
      );
    } finally {
      overwriteInFlightRef.current = false;
      if (handedToCategorySetup) {
        pendingOverwriteAfterSetupRef.current = { intent, sources: sourcesSnapshot };
      } else if (!completed) {
        setDraftOverwriteIntent(intent);
        setPendingMergeSources(sourcesSnapshot);
        setShowDraftOverwriteModal(true);
      }
    }
  };

  const handleCreateTemplate = async () => {
    if (
      mergeInFlightRef.current ||
      templateOpenInFlightRef.current ||
      categorySetupInFlightRef.current ||
      categorySetupOpenRef.current ||
      overwriteInFlightRef.current
    ) {
      showToast(
        'Operazione già in corso',
        'Un’altra modifica della bozza è in corso. Il nuovo template non è stato avviato.',
        'neutral',
      );
      return;
    }
    if (hasDraftWorkspaceInStorage()) {
      setDraftOverwriteIntent(DRAFT_OVERWRITE_NEW_TEMPLATE);
      setShowDraftOverwriteModal(true);
      return;
    }
    await createAndOpenNewTemplate();
  };

  return {
    handleDiscardSuitcase,
    handleUseSuggestedTemplates,
    handleOpenRecommendedSuitcase,
    handleConfirmRecommendedSuitcase,
    handleUseTemplate,
    handleSaveAsTemplate,
    handleCreateNew,
    handleConfirmDraftOverwrite,
    handleCreateTemplate,
    handleConfirmCategorySetup,
    handleCancelCategorySetup,
  };
}
