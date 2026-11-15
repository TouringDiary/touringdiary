import { useRef } from 'react';
import { fetchDiaryIdsLinkedToSuitcaseAsync } from '@/services/suitcase/suitcaseLinkingService';
import {
  duplicateSuitcaseEntityAsync,
  fetchClonedTemplateDetailsAsync,
} from '@/services/suitcaseService';
import { SUITCASE_MODIFIED_TOAST } from '@/types/toast';
import { getGuestSuitcase, isDraftWorkspaceId } from '@/utils/guestSuitcaseHelper';
import { getDraftWorkspaceKind, isTdTemplate, isUserTemplate } from '@/utils/suitcaseDomain';
import { createSuitcaseActionReads } from './suitcaseActionReads';
import type { SuitcaseActionsProps } from './suitcaseActionTypes';

export type DuplicateEntityResult = 'duplicated' | 'failed' | 'unavailable';

export function useSuitcaseRecordActions({
  currentUser,
  itineraryId,
  activeTabId,
  setActiveTabId,
  setViewMode,
  fetchLinkedIds,
  fetchUserSuitcases,
  unlinkSuitcase,
  deleteSuitcase,
  updateSuitcase,
  globalTemplates,
  userOwnedTemplates,
  userSuitcases,
  setAutoOpenNewCategory,
  activeSuitcase,
  showToast,
  suitcaseToDelete,
  setSuitcaseToDelete,
  suitcaseToUnlink,
  setSuitcaseToUnlink,
  setIsDeleting,
  setIsEditingTitle,
  tempTitle,
  setTempTitle,
  newSuitcaseId,
  isNewSuitcaseSession,
  beginNewSuitcaseSession,
  clearNewSuitcaseSession,
  setShowAssociationModal,
  onDocumentDirty,
  onSuitcaseLocalUpdate,
}: SuitcaseActionsProps) {
  const {
    readLinkedSuitcases,
    readUserSuitcases,
    describeLinkRefresh,
    describeSuitcaseRefresh,
    joinRefreshNotes,
  } = createSuitcaseActionReads({ fetchLinkedIds, fetchUserSuitcases });
  const unlinkInFlightIdRef = useRef<string | null>(null);
  const deleteInFlightIdRef = useRef<string | null>(null);
  const duplicateInFlightRef = useRef<string | null>(null);
  const structuralWriteInFlight = () =>
    unlinkInFlightIdRef.current !== null ||
    deleteInFlightIdRef.current !== null ||
    duplicateInFlightRef.current !== null;
  const releaseDeletingIfIdle = () => {
    if (!deleteInFlightIdRef.current && !unlinkInFlightIdRef.current) setIsDeleting(false);
  };
  const allResolvableTemplates = [...globalTemplates, ...userOwnedTemplates];

  const handleUnlink = async (suitcaseId: string) => {
    if (!itineraryId) {
      showToast(
        'Scollegamento non disponibile',
        'Il diario non è identificato. La valigia resta collegata.',
        'destructive',
      );
      return;
    }
    if (structuralWriteInFlight()) {
      return;
    }
    unlinkInFlightIdRef.current = suitcaseId;
    try {
      try {
        await unlinkSuitcase(itineraryId, suitcaseId);
      } catch (error: unknown) {
        console.error('[useSuitcaseActions] Scollegamento valigia:', error);
        showToast(
          'Scollegamento non riuscito',
          'La valigia è ancora collegata al diario. Riprova.',
          'destructive',
        );
        return;
      }
      setSuitcaseToUnlink(null);
      const links = await readLinkedSuitcases('Scollegamento');
      const suitcases = await readUserSuitcases('Scollegamento');
      showToast(
        'Valigia scollegata',
        joinRefreshNotes(
          'La valigia è stata scollegata.',
          describeLinkRefresh(links),
          describeSuitcaseRefresh(suitcases),
        ),
        'success',
      );
    } finally {
      unlinkInFlightIdRef.current = null;
    }
  };

  const confirmDeleteSuitcase = async () => {
    if (!suitcaseToDelete || structuralWriteInFlight()) return;
    const deletedId = suitcaseToDelete;
    const wasDraft = isDraftWorkspaceId(deletedId);
    if (wasDraft) {
      const storedDraft = getGuestSuitcase();
      if (!storedDraft || storedDraft.id !== deletedId) {
        showToast(
          'Eliminazione non riuscita',
          'La bozza aperta non corrisponde a quella salvata in locale.',
          'destructive',
        );
        return;
      }
    }
    deleteInFlightIdRef.current = deletedId;
    setIsDeleting(true);
    let unlinkedBeforeDelete = false;
    try {
      if (!wasDraft) {
        let diaryIds: string[];
        try {
          diaryIds = await fetchDiaryIdsLinkedToSuitcaseAsync(deletedId);
        } catch (error: unknown) {
          console.error(
            '[useSuitcaseActions] Lettura collegamenti prima dell’eliminazione:',
            error,
          );
          showToast(
            'Eliminazione non eseguita',
            'Non è stato possibile verificare i collegamenti. La valigia non è stata eliminata. Riprova.',
            'destructive',
          );
          return;
        }
        const unlinkedDiaryIds: string[] = [];
        try {
          for (const diaryId of diaryIds) {
            await unlinkSuitcase(diaryId, deletedId);
            unlinkedDiaryIds.push(diaryId);
            unlinkedBeforeDelete = true;
          }
        } catch (err) {
          console.error('Error unlinking suitcase before delete:', err);
          let remaining: string[] | null = null;
          try {
            remaining = await fetchDiaryIdsLinkedToSuitcaseAsync(deletedId);
          } catch (readError: unknown) {
            console.error(
              '[useSuitcaseActions] Rilettura collegamenti dopo scollegamento parziale:',
              readError,
            );
          }
          const detail =
            remaining === null
              ? unlinkedDiaryIds.length > 0
                ? `Lo scollegamento si è interrotto dopo ${unlinkedDiaryIds.length} di ${diaryIds.length} diari. I collegamenti rimasti non sono verificabili. La valigia non è stata eliminata. Riprova.`
                : 'Lo scollegamento non è riuscito e i collegamenti rimasti non sono verificabili. La valigia non è stata eliminata. Riprova.'
              : remaining.length === 0
                ? 'I collegamenti appena letti non risultano più presenti, ma la valigia non è stata eliminata. Riprova.'
                : `Risultano ancora ${remaining.length} collegamenti. La valigia non è stata eliminata. Riprova.`;
          showToast('Eliminazione non riuscita', detail, 'destructive');
          return;
        }
      }
      try {
        await deleteSuitcase(deletedId);
      } catch (err) {
        console.error('Error deleting suitcase:', err);
        if (unlinkedBeforeDelete) {
          let remaining: string[] | null = null;
          try {
            remaining = await fetchDiaryIdsLinkedToSuitcaseAsync(deletedId);
          } catch (readError: unknown) {
            console.error(
              '[useSuitcaseActions] Rilettura collegamenti dopo eliminazione non riuscita:',
              readError,
            );
          }
          const suitcases = await readUserSuitcases('Eliminazione non riuscita');
          const linkNote =
            remaining === null
              ? 'I collegamenti rimasti non sono verificabili.'
              : remaining.length === 0
                ? 'I collegamenti appena letti non risultano più presenti.'
                : `Risultano ancora ${remaining.length} collegamenti.`;
          showToast(
            'Eliminazione non riuscita',
            joinRefreshNotes(
              'La valigia non è stata eliminata.',
              linkNote,
              describeSuitcaseRefresh(suitcases),
              'Riprova.',
            ),
            'destructive',
          );
        } else {
          showToast(
            'Eliminazione non riuscita',
            'Non è stato possibile eliminare. Riprova.',
            'destructive',
          );
        }
        return;
      }
      setSuitcaseToDelete(null);
      if (activeTabId === deletedId || newSuitcaseId === deletedId) {
        clearNewSuitcaseSession();
        setViewMode('selector');
        setActiveTabId(null);
      }
      if (wasDraft) {
        const suitcases = await readUserSuitcases('Eliminazione bozza');
        showToast(
          'Bozza eliminata',
          joinRefreshNotes('La bozza è stata eliminata.', describeSuitcaseRefresh(suitcases)),
          'success',
        );
      } else {
        const links = await readLinkedSuitcases('Eliminazione');
        const suitcases = await readUserSuitcases('Eliminazione');
        showToast(
          'Eliminato',
          joinRefreshNotes(
            'L’elemento è stato eliminato.',
            describeLinkRefresh(links),
            describeSuitcaseRefresh(suitcases),
          ),
          'success',
        );
      }
    } finally {
      deleteInFlightIdRef.current = null;
      releaseDeletingIfIdle();
    }
  };

  const confirmUnlinkSuitcase = async () => {
    if (!suitcaseToUnlink || structuralWriteInFlight()) return;
    setIsDeleting(true);
    try {
      await handleUnlink(suitcaseToUnlink);
    } catch (error: unknown) {
      console.error('[useSuitcaseActions] Conferma scollegamento:', error);
    } finally {
      releaseDeletingIfIdle();
    }
  };

  const handleSaveSuitcaseTitle = async () => {
    if (!activeTabId || !tempTitle.trim()) {
      setIsEditingTitle(false);
      return;
    }
    if (onDocumentDirty) {
      if (!onSuitcaseLocalUpdate) {
        showToast(
          'Titolo non applicato',
          'Il salvataggio differito non può aggiornare la valigia. Il titolo non è stato scritto.',
          'destructive',
        );
        return;
      }
      const title = tempTitle.trim();
      onSuitcaseLocalUpdate(activeTabId, { title });
      try {
        onDocumentDirty();
      } catch (error: unknown) {
        console.error('[useSuitcaseActions] Notifica del titolo locale:', error);
        showToast(
          'Titolo applicato in locale',
          'Il titolo è stato aggiornato nella valigia, ma il salvataggio differito non è stato registrato. Non è stato scritto una seconda volta.',
          'destructive',
        );
        setIsEditingTitle(false);
        return;
      }
      setIsEditingTitle(false);
      return;
    }
    try {
      await updateSuitcase(activeTabId, { title: tempTitle.trim() });
    } catch (error: unknown) {
      console.error('[useSuitcaseActions] Salvataggio titolo:', error);
      showToast(
        'Titolo non salvato',
        'Il titolo non è stato aggiornato. Puoi riprovare.',
        'destructive',
      );
      return;
    }
    setIsEditingTitle(false);
    const suitcases = await readUserSuitcases('Titolo');
    showToast(
      SUITCASE_MODIFIED_TOAST.message,
      joinRefreshNotes(SUITCASE_MODIFIED_TOAST.description, describeSuitcaseRefresh(suitcases)),
      'success',
    );
  };

  const startEditingTitle = () => {
    if (activeSuitcase) {
      setTempTitle(activeSuitcase.title);
      setIsEditingTitle(true);
    }
  };

  const handleBackToSelector = () => {
    if (isNewSuitcaseSession) {
      setShowAssociationModal(true);
    } else {
      setViewMode('selector');
      setAutoOpenNewCategory(false);
      setActiveTabId(null);
      void readLinkedSuitcases('Ritorno al selettore').then((links) => {
        const note = describeLinkRefresh(links);
        if (!note) return;
        showToast('Selettore aperto', `Il selettore è aperto. ${note}`, 'neutral');
      });
      void readUserSuitcases('Ritorno al selettore').then((suitcases) => {
        const note = describeSuitcaseRefresh(suitcases);
        if (!note) return;
        showToast('Selettore aperto', `Il selettore è aperto. ${note}`, 'neutral');
      });
    }
  };

  const handleContinueGuestWorkspace = () => {
    const draftSc = getGuestSuitcase();
    if (!draftSc?.id || !isDraftWorkspaceId(draftSc.id)) return;
    beginNewSuitcaseSession(draftSc.id);
    setViewMode('editor');
    setActiveTabId(draftSc.id);
  };

  const handleAddCategoryFromPreview = (id: string) => {
    const target = allResolvableTemplates.find((t) => t.id === id);
    if (target && isTdTemplate(target)) {
      showToast(
        'Template di sistema',
        'I template TD non sono modificabili. Usa «Usa template» per creare una valigia.',
        'neutral',
      );
      return;
    }

    clearNewSuitcaseSession();
    setActiveTabId(id);
    setViewMode('editor');
    setAutoOpenNewCategory(true);
  };

  const reportDuplicateFailure = (error: unknown) => {
    console.error('Error duplicating entity:', error);
    showToast(
      'Duplicazione non riuscita',
      'Non è stato possibile completare la duplicazione. Riprova.',
      'destructive',
    );
  };

  const handleDuplicateEntity = async (entityId: string): Promise<DuplicateEntityResult> => {
    if (!currentUser) return 'unavailable';
    if (structuralWriteInFlight()) {
      return 'unavailable';
    }
    duplicateInFlightRef.current = entityId;

    try {
      const source =
        userSuitcases.find((s) => s.id === entityId) ??
        allResolvableTemplates.find((t) => t.id === entityId) ??
        (await fetchClonedTemplateDetailsAsync(entityId));

      if (!source) {
        reportDuplicateFailure(new Error('Sorgente della duplicazione assente.'));
        return 'failed';
      }

      const isTemplateSource = isTdTemplate(source) || isUserTemplate(source);
      const baseTitle =
        source?.title?.replace(/ \(Copia\)$/i, '') ?? (isTemplateSource ? 'Template' : 'Valigia');
      const newTitle = `${baseTitle} (Copia)`;

      const newId = await duplicateSuitcaseEntityAsync(entityId, currentUser.id, newTitle);
      if (!newId.trim()) {
        reportDuplicateFailure(new Error('Identificativo della copia assente.'));
        return 'failed';
      }

      const suitcases = await readUserSuitcases('Duplicazione');
      const listNote = describeSuitcaseRefresh(suitcases);
      showToast(
        isTemplateSource ? 'Template duplicato' : 'Valigia duplicata',
        listNote
          ? `La copia è stata creata. ${listNote} Non ripetere la duplicazione.`
          : isTemplateSource
            ? 'La copia è disponibile nel tab Template.'
            : 'La copia è disponibile tra le tue valigie.',
        'success',
      );
      return 'duplicated';
    } catch (e) {
      reportDuplicateFailure(e);
      return 'failed';
    } finally {
      if (duplicateInFlightRef.current === entityId) {
        duplicateInFlightRef.current = null;
      }
    }
  };

  const isTemplateDraftSession = activeSuitcase
    ? getDraftWorkspaceKind(activeSuitcase) === 'user_template'
    : false;

  return {
    handleUnlink,
    confirmDeleteSuitcase,
    confirmUnlinkSuitcase,
    handleSaveSuitcaseTitle,
    startEditingTitle,
    handleAddCategoryFromPreview,
    handleDuplicateEntity,
    handleBackToSelector,
    handleContinueGuestWorkspace,
    isTemplateDraftSession,
  };
}
