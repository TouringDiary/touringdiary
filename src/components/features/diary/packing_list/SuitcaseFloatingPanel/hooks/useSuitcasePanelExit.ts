import { useCallback, useEffect, useRef } from 'react';
import type { DocumentSavePhase } from '@/domain/save/documentSaveTypes';
import { useSuitcaseDocumentSave } from '@/hooks/save/useSuitcaseDocumentSave';
import { assertUserSuitcasesReady } from '@/hooks/suitcase/useUserSuitcases';
import type { Suitcase } from '@/types/suitcase';
import { SUITCASE_MODIFIED_TOAST } from '@/types/toast';
import {
  deleteGuestSuitcase,
  getGuestSuitcase,
  isDraftWorkspaceId,
} from '@/utils/guestSuitcaseHelper';
import { isTdTemplate } from '@/utils/suitcaseDomain';
import { savedContentMatchesLive } from './persistentSuitcaseContent';
import type { useSuitcasePanelData } from './useSuitcasePanelData';

type PanelData = ReturnType<typeof useSuitcasePanelData>;

export type SuitcasePanelExitBindings = {
  actions: {
    handleBackToSelector: () => void;
    isTemplateDraftSession: boolean;
  } | null;
  associationLinkModalOpen: boolean;
};

type ReturnedSaveOutcome = 'missing' | 'pending' | 'dirty' | 'error' | 'never_saved' | 'confirmed';

function followReturnedSave(
  savedId: string | null,
  isSaving: boolean,
  phase: DocumentSavePhase,
): ReturnedSaveOutcome {
  if (!savedId || isSaving) return !savedId ? 'missing' : 'pending';
  switch (phase) {
    case 'synced':
      return 'confirmed';
    case 'never_saved':
      return 'never_saved';
    case 'dirty':
      return 'dirty';
    case 'error':
      return 'error';
    case 'saving':
      return 'pending';
    default: {
      const unreachable: never = phase;
      return unreachable;
    }
  }
}

export function useSuitcasePanelExit({
  data,
  readActiveDocumentId,
  readNewSuitcaseId,
  resetStack,
  hasPersistentUndo,
  requestClose,
  registerCloseAttempt,
  readExitBindings,
}: {
  data: PanelData;
  readActiveDocumentId: () => string | null;
  readNewSuitcaseId: () => PanelData['panelState']['newSuitcaseId'];
  resetStack: () => void;
  hasPersistentUndo: boolean;
  requestClose: () => void;
  registerCloseAttempt?: (handler: () => void) => void;
  readExitBindings: () => SuitcasePanelExitBindings;
}) {
  const isGuestUser = !data.currentUser;
  const { activeTabId, setActiveTabId, setViewMode, viewMode } = data.panelState;

  const handleDocumentSaved = useCallback(
    (sc: Suitcase) => {
      const live = data.userSuitcasesRef.current.find((suitcase) => suitcase.id === sc.id);
      if (!live || savedContentMatchesLive(live, sc)) {
        data.handleUpdateSuitcaseLocal(sc.id, sc);
      }
      const stored = getGuestSuitcase();
      const sessionId = readActiveDocumentId();
      const draftSessionId = readNewSuitcaseId();
      if (
        stored &&
        isDraftWorkspaceId(stored.id) &&
        !isDraftWorkspaceId(sc.id) &&
        (stored.id === sessionId || stored.id === draftSessionId)
      ) {
        deleteGuestSuitcase();
      }
    },
    [
      data.handleUpdateSuitcaseLocal,
      data.userSuitcasesRef,
      readActiveDocumentId,
      readNewSuitcaseId,
    ],
  );

  const handleSaveAsNavigate = useCallback(
    (newId: string) => {
      resetStack();
      setActiveTabId(newId);
      setViewMode('editor');
      const reportCopyListRefresh = (error: unknown, copyStillActive: boolean) => {
        console.error(
          '[useSuitcasePanelComposition] Aggiornamento elenco dopo salvataggio copia:',
          error,
        );
        if (!copyStillActive) return;
        data.showToast(
          'Elenco non aggiornato',
          'La copia è stata creata, ma l’elenco non si è aggiornato.',
          'destructive',
        );
      };
      try {
        const pending = data.fetchUserSuitcases();
        void Promise.resolve(pending)
          .then((read) => {
            assertUserSuitcasesReady(read);
          })
          .catch((error: unknown) => {
            reportCopyListRefresh(error, readActiveDocumentId() === newId);
          });
      } catch (error: unknown) {
        reportCopyListRefresh(error, true);
      }
    },
    [
      data.fetchUserSuitcases,
      data.showToast,
      readActiveDocumentId,
      resetStack,
      setActiveTabId,
      setViewMode,
    ],
  );

  const suitcaseDocumentSave = useSuitcaseDocumentSave({
    activeSuitcase: data.activeSuitcase,
    isGuest: isGuestUser,
    userId: data.currentUser?.id ?? null,
    onDocumentSaved: handleDocumentSaved,
    onSaveAsNavigate: handleSaveAsNavigate,
    enabled: viewMode === 'editor' && !!data.activeSuitcase && !isTdTemplate(data.activeSuitcase),
  });

  const lastAutosaveErrorToastRef = useRef<string | null>(null);
  useEffect(() => {
    if (suitcaseDocumentSave.phase !== 'error' || !suitcaseDocumentSave.lastError) {
      if (suitcaseDocumentSave.phase !== 'error') {
        lastAutosaveErrorToastRef.current = null;
      }
      return;
    }
    if (lastAutosaveErrorToastRef.current === suitcaseDocumentSave.lastError) return;
    lastAutosaveErrorToastRef.current = suitcaseDocumentSave.lastError;
    data.showToast('Salvataggio non riuscito', suitcaseDocumentSave.lastError, 'destructive');
  }, [data.showToast, suitcaseDocumentSave.lastError, suitcaseDocumentSave.phase]);

  // Chiusura unificata (X / ESC / Indietro): se ci sono modifiche non salvate apre il dialogo
  // unico "Modifiche non salvate" (Salva / Annulla le modifiche / Continua a modificare),
  // altrimenti chiude direttamente. Sostituisce il vecchio flusso "Metti in pausa".
  const requestCloseGuarded = useCallback(() => {
    const m = data.modalState;
    // Un solo punto di verità per "c'è già un modale che intercetta la chiusura": finché uno di
    // questi è aperto la X/ESC/Indietro li chiude per primi e non deve avviare il flusso di uscita.
    // Aggiungendo nuovi modal in futuro basta estenderne l'elenco qui.
    const hasBlockingModalOpen =
      m.showUnsavedChangesModal ||
      m.showAssociationModal ||
      m.showDraftOverwriteModal ||
      m.showCategorySetupModal ||
      m.showRecommendedSuitcaseModal ||
      m.suitcaseToDelete !== null ||
      m.suitcaseToUnlink !== null ||
      m.entityToDuplicate !== null ||
      m.itemToDelete !== null ||
      m.categoryToDelete !== null ||
      m.showBlacklistModal ||
      m.suitcaseToAssociate !== null ||
      readExitBindings().associationLinkModalOpen;

    if (
      hasBlockingModalOpen ||
      suitcaseDocumentSave.phase === 'saving' ||
      suitcaseDocumentSave.isSaving()
    ) {
      return;
    }

    const activeId = data.panelState.activeTabId;
    const inEditor = data.panelState.viewMode === 'editor' && activeId !== null;
    const isDraft = activeId ? isDraftWorkspaceId(activeId) : false;
    const storedDraft = getGuestSuitcase();
    const storedDraftIsThisDocument =
      !!activeId &&
      !!storedDraft &&
      storedDraft.id === activeId &&
      isDraftWorkspaceId(storedDraft.id);
    const savePhase = suitcaseDocumentSave.phase;
    // Proteggiamo bozza/dirty/error. `saving` è gestita sopra (blocco chiusura).
    // La bozza in storage conta solo se è il documento aperto.
    const hasUnsavedChanges =
      inEditor &&
      (isDraft || storedDraftIsThisDocument || savePhase === 'dirty' || savePhase === 'error');

    if (!hasUnsavedChanges) {
      requestClose();
      return;
    }

    m.setShowUnsavedChangesModal(true);
  }, [
    data.modalState,
    data.panelState.activeTabId,
    data.panelState.viewMode,
    requestClose,
    readExitBindings,
    suitcaseDocumentSave.isSaving,
    suitcaseDocumentSave.phase,
  ]);

  useEffect(() => {
    registerCloseAttempt?.(requestCloseGuarded);
  }, [registerCloseAttempt, requestCloseGuarded]);

  // "Continua a modificare": chiude solo il dialogo, resta nell'editor.
  const handleCancelUnsavedChanges = useCallback(() => {
    data.modalState.setShowUnsavedChangesModal(false);
  }, [data.modalState]);

  // "Annulla le modifiche": nessuna pausa. Se è una bozza locale viene abbandonata, così le
  // modifiche sono davvero scartate e non riproposte alla riapertura; poi chiude il pannello.
  const handleDiscardAndExit = useCallback(() => {
    const activeId = data.panelState.activeTabId;
    if (suitcaseDocumentSave.isSaving() || suitcaseDocumentSave.getPhase() === 'saving') {
      data.showToast(
        'Salvataggio in corso',
        'Non è possibile scartare le modifiche mentre una scrittura può ancora arrivare sul server. Il ripristino locale non annulla quella scrittura.',
        'destructive',
      );
      return;
    }
    const storedDraft = getGuestSuitcase();
    const storedDraftIsThisDocument =
      !!activeId &&
      !!storedDraft &&
      storedDraft.id === activeId &&
      isDraftWorkspaceId(storedDraft.id);
    if (activeId && isDraftWorkspaceId(activeId)) {
      if (storedDraftIsThisDocument) deleteGuestSuitcase();
      data.panelState.clearNewSuitcaseSession();
    } else if (activeId && !isDraftWorkspaceId(activeId)) {
      const restored = suitcaseDocumentSave.discardToBaseline();
      if (!restored) {
        data.showToast(
          'Ripristino non disponibile',
          'Le modifiche restano nell’editor. Il ripristino locale non è stato applicato e non annulla una scrittura già avviata.',
          'destructive',
        );
        return;
      }
      resetStack();
    }
    data.modalState.setShowUnsavedChangesModal(false);
    requestClose();
  }, [
    data.modalState,
    data.panelState,
    data.showToast,
    requestClose,
    resetStack,
    suitcaseDocumentSave,
  ]);

  const handleBackToSelector = useCallback(async () => {
    const originDocumentId = activeTabId;
    const originSessionId = data.panelState.newSuitcaseId;
    const originStillCurrent = () =>
      readActiveDocumentId() === originDocumentId && readNewSuitcaseId() === originSessionId;
    const isDraft = !!originDocumentId && isDraftWorkspaceId(originDocumentId);
    const isExistingPersisted =
      !!originDocumentId && !isDraft && !data.panelState.isNewSuitcaseSession;

    try {
      if (suitcaseDocumentSave.isSaving()) {
        await suitcaseDocumentSave.awaitInFlight();
      }
    } catch (error: unknown) {
      console.error('[useSuitcasePanelComposition] Attesa salvataggio prima dell’uscita:', error);
      if (!originStillCurrent()) return;
      data.showToast(
        'Salvataggio non completato',
        'Non è stato possibile attendere la scrittura in corso. Resta nell’editor.',
        'destructive',
      );
      return;
    }
    if (!originStillCurrent()) return;
    if (suitcaseDocumentSave.isSaving() || suitcaseDocumentSave.getPhase() === 'saving') {
      data.showToast(
        'Salvataggio non confermato',
        'La scrittura non risulta conclusa. Il selettore non è stato aperto e non è stata avviata un’altra scrittura.',
        'destructive',
      );
      return;
    }

    if (isDraft) {
      if (suitcaseDocumentSave.isSaving() || suitcaseDocumentSave.getPhase() === 'saving') {
        data.showToast(
          'Salvataggio non confermato',
          'La fase è ancora di salvataggio. Il controller non conferma che la scrittura sia conclusa, quindi il selettore non è stato aperto.',
          'destructive',
        );
        return;
      }
      data.modalState.setShowUnsavedChangesModal(true);
      return;
    }

    if (isExistingPersisted) {
      let savedId: string | null = originDocumentId;
      try {
        const phaseNow = suitcaseDocumentSave.getPhase();
        if (suitcaseDocumentSave.isSaving() || phaseNow === 'saving') {
          data.showToast(
            'Salvataggio non confermato',
            'La fase è ancora di salvataggio. Non è stato avviato un altro salvataggio e il selettore non è stato aperto.',
            'destructive',
          );
          return;
        }
        if (!isGuestUser && (phaseNow === 'dirty' || phaseNow === 'error')) {
          if (!originStillCurrent()) return;
          savedId = await suitcaseDocumentSave.save();
        }
      } catch (error: unknown) {
        console.error('[useSuitcasePanelComposition] Salvataggio prima dell’uscita:', error);
        if (!originStillCurrent()) return;
        data.showToast(
          'Salvataggio non riuscito',
          'Le modifiche sono ancora nell’editor. Riprova prima di uscire.',
          'destructive',
        );
        return;
      }
      if (!originStillCurrent()) return;
      const phase = suitcaseDocumentSave.getPhase();
      const outcome = followReturnedSave(savedId, suitcaseDocumentSave.isSaving(), phase);
      const persistedHere = outcome === 'confirmed' && savedId === originDocumentId;
      const pristine = outcome === 'never_saved' && savedId === originDocumentId;
      if (!persistedHere && !pristine) {
        data.showToast(
          phase === 'error' || outcome === 'error'
            ? 'Salvataggio non riuscito'
            : 'Salvataggio non confermato',
          outcome === 'pending' || phase === 'saving'
            ? 'La fase è ancora di salvataggio. Il selettore non è stato aperto.'
            : outcome === 'error' || phase === 'error'
              ? suitcaseDocumentSave.lastError ||
                'Le ultime modifiche non sono state salvate. Riprova.'
              : 'Le modifiche sono ancora nell’editor. Resta qui per riprovare il salvataggio.',
          'destructive',
        );
        return;
      }
      if (suitcaseDocumentSave.isSaving()) {
        data.showToast(
          'Salvataggio in corso',
          'Attendi la fine della scrittura prima di uscire.',
          'destructive',
        );
        return;
      }
      if (persistedHere && hasPersistentUndo && phase === 'synced') {
        data.showToast(
          SUITCASE_MODIFIED_TOAST.message,
          SUITCASE_MODIFIED_TOAST.description,
          'success',
        );
      }
    }

    if (!originStillCurrent()) return;
    const boundActions = readExitBindings().actions;
    if (!boundActions) return;
    boundActions.handleBackToSelector();
  }, [
    activeTabId,
    data.modalState,
    data.panelState.isNewSuitcaseSession,
    data.panelState.newSuitcaseId,
    data.showToast,
    hasPersistentUndo,
    isGuestUser,
    readActiveDocumentId,
    readExitBindings,
    readNewSuitcaseId,
    suitcaseDocumentSave,
  ]);

  const handleSaveOnly = async () => {
    const sessionId = data.panelState.newSuitcaseId;
    if (!sessionId || !data.currentUser) return;
    const wasDraft = isDraftWorkspaceId(sessionId);
    const boundActions = readExitBindings().actions;
    if (!boundActions) return;
    const isTemplateDraft = boundActions.isTemplateDraftSession;
    let persistedDocumentId: string | null = null;
    const savedSessionStillCurrent = () => {
      const activeId = readActiveDocumentId();
      const sessionNow = readNewSuitcaseId();
      const sessionHeld = sessionNow === sessionId || sessionNow === persistedDocumentId;
      const documentHeld =
        activeId === sessionId ||
        (persistedDocumentId !== null && activeId === persistedDocumentId);
      return sessionHeld && documentHeld;
    };
    try {
      if (wasDraft) {
        const draftId = sessionId;
        const storedBeforeWait = getGuestSuitcase();
        const thisDraftWasStored = storedBeforeWait?.id === draftId;
        suitcaseDocumentSave.cancelPendingAutosave();
        if (suitcaseDocumentSave.isSaving() || suitcaseDocumentSave.getPhase() === 'saving') {
          try {
            await suitcaseDocumentSave.awaitInFlight();
          } catch (error: unknown) {
            console.error(
              '[useSuitcasePanelComposition] Attesa salvataggio prima della persistenza bozza:',
              error,
            );
            if (!savedSessionStillCurrent()) return;
            data.showToast(
              'Salvataggio in corso',
              'Non è stato possibile attendere la scrittura già avviata. La bozza non è stata salvata di nuovo.',
              'destructive',
            );
            return;
          }
          if (!savedSessionStillCurrent()) return;
        }
        if (suitcaseDocumentSave.isSaving() || suitcaseDocumentSave.getPhase() === 'saving') {
          data.showToast(
            'Salvataggio in corso',
            'Attendi la fine della scrittura prima di salvare di nuovo la bozza.',
            'destructive',
          );
          return;
        }
        if (suitcaseDocumentSave.getPhase() === 'error') {
          data.showToast(
            'Salvataggio non riuscito',
            suitcaseDocumentSave.lastError ||
              'La scrittura precedente non è riuscita. La bozza non è stata salvata di nuovo.',
            'destructive',
          );
          return;
        }
        if (!savedSessionStillCurrent()) return;
        const storedDraft = getGuestSuitcase();
        const draftStillStored = storedDraft?.id === draftId;
        if (storedDraft && !draftStillStored) {
          if (savedSessionStillCurrent()) {
            data.showToast(
              'Salvataggio non riuscito',
              'La bozza salvata in locale non è quella aperta. Non è stata sostituita.',
              'destructive',
            );
          }
          return;
        }
        if (thisDraftWasStored && !storedDraft) {
          if (savedSessionStillCurrent()) {
            data.showToast(
              'Salvataggio non confermato',
              'La bozza locale non è più presente. La sua scomparsa non è un salvataggio. Il selettore non è stato aperto.',
              'destructive',
            );
          }
          return;
        }
        const savedId = await suitcaseDocumentSave.save();
        const outcome = followReturnedSave(
          savedId,
          suitcaseDocumentSave.isSaving(),
          suitcaseDocumentSave.getPhase(),
        );
        if (outcome !== 'confirmed' || !savedId || isDraftWorkspaceId(savedId)) {
          if (savedSessionStillCurrent() && suitcaseDocumentSave.getPhase() !== 'error') {
            data.showToast(
              'Salvataggio non confermato',
              outcome === 'pending' || suitcaseDocumentSave.getPhase() === 'saving'
                ? 'La fase è ancora di salvataggio. Il selettore non è stato aperto.'
                : 'La bozza non è stata confermata. Resta nell’editor per riprovare.',
              'destructive',
            );
          }
          return;
        }
        persistedDocumentId = savedId;
        if (!savedSessionStillCurrent()) return;
      } else if (
        suitcaseDocumentSave.getPhase() === 'dirty' ||
        suitcaseDocumentSave.getPhase() === 'error' ||
        suitcaseDocumentSave.getPhase() === 'saving'
      ) {
        let savedId: string | null = sessionId;
        try {
          if (suitcaseDocumentSave.isSaving() || suitcaseDocumentSave.getPhase() === 'saving') {
            await suitcaseDocumentSave.awaitInFlight();
            if (!savedSessionStillCurrent()) return;
          }
          if (suitcaseDocumentSave.isSaving() || suitcaseDocumentSave.getPhase() === 'saving') {
            data.showToast(
              'Salvataggio non confermato',
              'La fase è ancora di salvataggio. Non è stato avviato un altro salvataggio e il selettore non è stato aperto.',
              'destructive',
            );
            return;
          }
          const phaseAfterWait = suitcaseDocumentSave.getPhase();
          if (phaseAfterWait === 'dirty' || phaseAfterWait === 'error') {
            if (!savedSessionStillCurrent()) return;
            savedId = await suitcaseDocumentSave.save();
            if (!savedSessionStillCurrent()) return;
          }
        } catch (error: unknown) {
          console.error('[useSuitcasePanelComposition] Salvataggio esplicito:', error);
          if (!savedSessionStillCurrent()) return;
          data.showToast(
            'Salvataggio non riuscito',
            'Le modifiche non sono state salvate. Resta nell’editor per riprovare.',
            'destructive',
          );
          return;
        }
        if (!savedSessionStillCurrent()) return;
        const phase = suitcaseDocumentSave.getPhase();
        const outcome = followReturnedSave(savedId, suitcaseDocumentSave.isSaving(), phase);
        if (outcome === 'confirmed' && savedId === sessionId) {
          persistedDocumentId = savedId;
        }
        if (outcome !== 'confirmed' || savedId !== sessionId) {
          data.showToast(
            'Salvataggio non confermato',
            phase === 'saving'
              ? 'La fase è ancora di salvataggio. Il selettore non è stato aperto.'
              : suitcaseDocumentSave.lastError ||
                  'Le modifiche non sono state salvate. Resta nell’editor per riprovare.',
            'destructive',
          );
          return;
        }
      }
      if (!savedSessionStillCurrent()) return;
      if (
        !wasDraft &&
        persistedDocumentId === null &&
        suitcaseDocumentSave.getPhase() === 'never_saved'
      ) {
        data.showToast(
          'Salvataggio non confermato',
          'Il documento non risulta persistito. Il selettore non è stato aperto.',
          'destructive',
        );
        return;
      }
      if (suitcaseDocumentSave.isSaving()) {
        data.showToast(
          'Salvataggio non confermato',
          'La scrittura è ancora in corso. Il selettore non è stato aperto e non è stata avviata un’altra scrittura.',
          'destructive',
        );
        return;
      }
      try {
        assertUserSuitcasesReady(await data.fetchUserSuitcases());
      } catch (error: unknown) {
        console.error(
          '[useSuitcasePanelComposition] Aggiornamento elenco dopo salvataggio:',
          error,
        );
        if (!savedSessionStillCurrent()) return;
        data.showToast(
          'Elenco non aggiornato',
          isTemplateDraft
            ? 'Il template è stato salvato, ma l’elenco non si è aggiornato. L’editor resta aperto.'
            : 'La valigia è stata salvata, ma l’elenco non si è aggiornato. L’editor resta aperto.',
          'destructive',
        );
        return;
      }
      if (!savedSessionStillCurrent()) return;
      data.panelState.clearNewSuitcaseSession();
      data.modalState.setShowAssociationModal(false);
      data.panelState.setViewMode('selector');
      data.panelState.setActiveTabId(null);
      data.showToast(
        isTemplateDraft
          ? 'Template salvato'
          : wasDraft
            ? 'Valigia salvata'
            : SUITCASE_MODIFIED_TOAST.message,
        isTemplateDraft
          ? 'È ora disponibile nel tab Template.'
          : wasDraft
            ? 'È ora disponibile tra le tue valigie personali.'
            : SUITCASE_MODIFIED_TOAST.description,
        'success',
      );
    } catch (e) {
      console.error('Error saving suitcase:', e);
      if (!savedSessionStillCurrent()) return;
      data.showToast(
        'Salvataggio non riuscito',
        isTemplateDraft
          ? 'Non è stato possibile salvare il template. Riprova.'
          : 'Non è stato possibile salvare la valigia. Riprova.',
        'destructive',
      );
    }
  };

  return {
    suitcaseDocumentSave,
    requestCloseGuarded,
    handleCancelUnsavedChanges,
    handleDiscardAndExit,
    handleBackToSelector,
    handleSaveOnly,
  };
}
