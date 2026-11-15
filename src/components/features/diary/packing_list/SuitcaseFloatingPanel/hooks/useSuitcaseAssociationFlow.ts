import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { getDocumentSaveController } from '@/domain/save/documentSaveRegistry';
import type { UserSuitcasesRead } from '@/hooks/suitcase/useUserSuitcases';
import { prepareForAssociation } from '@/services/suitcase/prepareForAssociation';
import {
  linkSuitcaseToTripAsync,
  type SuitcaseTripLinkResult,
} from '@/services/suitcase/suitcaseLinkingService';
import type { Itinerary } from '@/types';
import type { Suitcase } from '@/types/suitcase';
import type { ToastVariant } from '@/types/toast';
import { isDraftWorkspaceId } from '@/utils/guestSuitcaseHelper';
import {
  type AssociationCase,
  associationCaseToModalVariant,
  isDiaryPersisted,
  isDiaryTempId,
  isSuitcasePersisted,
  type LinkModalVariant,
  resolveAssociationCase,
} from '@/utils/suitcaseAssociation';
import { isAssociableSuitcase } from '@/utils/suitcaseDomain';
import type { SuitcasePanelViewMode } from '../types/panelViewMode';
import type { SuitcasePanelAccount } from '../types/suitcasePanelAccount';
import type { LinkedIdsRead } from './useSuitcaseLifecycle';

export type SuitcaseLinkAttempt = { status: 'linked' } | { status: 'not_completed' };

function describeViaggioLink(result: SuitcaseTripLinkResult): string | null {
  if (result.status !== 'viaggio_link_failed') return null;
  return result.phase === 'viaggio_lookup'
    ? 'Il Diario è collegato, ma non è stato possibile verificare il Viaggio.'
    : 'Il Diario è collegato, ma il collegamento al Viaggio non è riuscito.';
}

type SuitcaseSaveController = NonNullable<ReturnType<typeof getDocumentSaveController>>;

interface SuitcaseSaveControllerResolution {
  suitcasePersisted: boolean;
  suitcaseController: SuitcaseSaveController | undefined;
}

/**
 * Il registry espone solo 'suitcase-active', senza l'id del documento.
 * Il controller si usa solo se la valigia richiesta è quella aperta nell'editor.
 * Una bozza non aperta non riceve il controller di un'altra valigia.
 */
function resolveSuitcaseSaveControllerForAssociation(
  suitcaseId: string,
  activeEditorSuitcaseId: string | null,
):
  | { ok: true; resolution: SuitcaseSaveControllerResolution }
  | { ok: false; reason: 'draft_not_open' | 'controller_unavailable' } {
  const rawSuitcaseController = getDocumentSaveController('suitcase-active');
  const suitcasePersisted = isSuitcasePersisted(suitcaseId);
  const suitcaseMatchesEditor =
    activeEditorSuitcaseId !== null && activeEditorSuitcaseId === suitcaseId;
  if (!suitcasePersisted && !suitcaseMatchesEditor) {
    return { ok: false, reason: 'draft_not_open' };
  }
  const needsSuitcaseController = !suitcasePersisted || suitcaseMatchesEditor;
  if (needsSuitcaseController && !rawSuitcaseController) {
    return { ok: false, reason: 'controller_unavailable' };
  }
  return {
    ok: true,
    resolution: {
      suitcasePersisted,
      suitcaseController: needsSuitcaseController ? rawSuitcaseController : undefined,
    },
  };
}

const ASSOCIATION_SUCCESS_TOAST: Record<AssociationCase, { message: string; description: string }> =
  {
    A: {
      message: 'Valigia collegata al diario',
      description: 'La valigia è ora sincronizzata con il diario di viaggio.',
    },
    B: {
      message: 'Diario salvato ed associato',
      description: 'Il diario di viaggio è stato salvato e collegato alla valigia.',
    },
    C: {
      message: 'Valigia salvata ed associata',
      description: 'La valigia è stata salvata e collegata al diario di viaggio.',
    },
    D: {
      message: 'Salvato ed associato',
      description: 'Il diario di viaggio e la valigia sono stati salvati ed associati.',
    },
  };

export type AssociationSuccessNavigation = 'editor' | 'selector';

type AssociationSession = {
  userId: string | null;
  itineraryId: string | null;
  itinerary: Itinerary;
  savedProjects: Itinerary[];
  editorSuitcaseId: string | null;
  isDiaryAssociable: boolean;
  userSuitcases: Suitcase[];
  guestSuitcase?: Suitcase | null;
};

type PendingAssociationOwner = {
  attemptId: number;
  userId: string | null;
  itineraryId: string | null;
  editorSuitcaseId: string | null;
  suitcaseId: string;
};

const suitcaseInSession = (session: AssociationSession, suitcaseId: string) =>
  session.userSuitcases.find((suitcase) => suitcase.id === suitcaseId) ??
  (session.guestSuitcase?.id === suitcaseId ? session.guestSuitcase : undefined);

const sameOperationContext = (left: AssociationSession, right: AssociationSession) =>
  left.userId === right.userId &&
  left.itinerary === right.itinerary &&
  left.savedProjects === right.savedProjects &&
  left.editorSuitcaseId === right.editorSuitcaseId &&
  left.isDiaryAssociable === right.isDiaryAssociable &&
  left.userSuitcases === right.userSuitcases &&
  left.guestSuitcase === right.guestSuitcase;

const pendingOwnerMatches = (owner: PendingAssociationOwner, session: AssociationSession) =>
  owner.userId === session.userId &&
  owner.itineraryId === session.itineraryId &&
  owner.editorSuitcaseId === session.editorSuitcaseId;

export interface RequestAssociationOptions {
  successNavigation: AssociationSuccessNavigation;
  closeAssociationModal?: boolean;
  successToast?: { message: string; description: string };
  /** Chiamato quando l'associazione passa al modale nomi (B/C/D), prima di aprirlo. */
  onBeforeLinkModal?: () => void;
  onSuccess?: () => void;
}

interface AssociationFlowProps {
  itinerary: Itinerary;
  savedProjects: Itinerary[];
  isDiaryAssociable: boolean;
  currentUser: SuitcasePanelAccount | null;
  userSuitcases: Suitcase[];
  guestSuitcase?: Suitcase | null;
  activeEditorSuitcaseId?: string | null;
  fetchLinkedIds: (overrideItineraryId?: string) => Promise<LinkedIdsRead>;
  fetchUserSuitcases: () => Promise<UserSuitcasesRead>;
  clearNewSuitcaseSession: () => void;
  setShowAssociationModal: (value: boolean) => void;
  setActiveTabId: (id: string | null) => void;
  setViewMode: (mode: SuitcasePanelViewMode) => void;
  showToast: (message: string, description?: string, variant?: ToastVariant) => void;
  onLoginRequired: () => void;
}

export const useSuitcaseAssociationFlow = ({
  itinerary,
  savedProjects,
  isDiaryAssociable,
  currentUser,
  userSuitcases,
  guestSuitcase,
  activeEditorSuitcaseId = null,
  fetchLinkedIds,
  fetchUserSuitcases,
  clearNewSuitcaseSession,
  setShowAssociationModal,
  setActiveTabId,
  setViewMode,
  showToast,
  onLoginRequired,
}: AssociationFlowProps) => {
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkModalVariant, setLinkModalVariant] = useState<LinkModalVariant>('both');
  const [pendingSuitcaseId, setPendingSuitcaseId] = useState<string | null>(null);
  const [pendingSuitcaseTitle, setPendingSuitcaseTitle] = useState('');
  const [isAssociating, setIsAssociating] = useState(false);
  const pendingAssociationOptsRef = useRef<Partial<RequestAssociationOptions>>({});
  const pendingSuccessNavigationRef = useRef<AssociationSuccessNavigation>('editor');
  const associationInFlightRef = useRef(false);
  const flightEpochRef = useRef(0);
  const attemptSeqRef = useRef(0);
  const liveAttemptIdRef = useRef<number | null>(null);
  const linkModalOpenRef = useRef(false);
  const pendingOwnerRef = useRef<PendingAssociationOwner | null>(null);
  const sessionRef = useRef<AssociationSession>({
    userId: currentUser?.id ?? null,
    itineraryId: itinerary.id,
    itinerary,
    savedProjects,
    editorSuitcaseId: activeEditorSuitcaseId,
    isDiaryAssociable,
    userSuitcases,
    guestSuitcase,
  });

  useLayoutEffect(() => {
    const next: AssociationSession = {
      userId: currentUser?.id ?? null,
      itineraryId: itinerary.id,
      itinerary,
      savedProjects,
      editorSuitcaseId: activeEditorSuitcaseId,
      isDiaryAssociable,
      userSuitcases,
      guestSuitcase,
    };
    sessionRef.current = next;
    const owner = pendingOwnerRef.current;
    if (!owner) return;
    const suitcase = suitcaseInSession(next, owner.suitcaseId);
    const suitcaseOk = suitcase !== undefined && isAssociableSuitcase(suitcase);
    const diaryOk = next.isDiaryAssociable;
    const sameUser = owner.userId === next.userId;
    const sameStructure =
      sameUser &&
      owner.itineraryId === next.itineraryId &&
      owner.editorSuitcaseId === next.editorSuitcaseId;
    const inFlight = associationInFlightRef.current && sameUser && diaryOk;
    const editorId = next.editorSuitcaseId;
    const editorSuitcase = editorId ? suitcaseInSession(next, editorId) : undefined;
    const draftReplacedBySavedSuitcase =
      isDraftWorkspaceId(owner.suitcaseId) &&
      editorId !== null &&
      editorId !== owner.suitcaseId &&
      !isDraftWorkspaceId(editorId) &&
      editorSuitcase !== undefined &&
      isAssociableSuitcase(editorSuitcase);
    if (suitcaseOk && diaryOk && (sameStructure || inFlight)) return;
    if (inFlight && suitcase === undefined && draftReplacedBySavedSuitcase) return;
    if (pendingOwnerRef.current?.attemptId !== owner.attemptId) return;
    if (liveAttemptIdRef.current === owner.attemptId) liveAttemptIdRef.current = null;
    pendingOwnerRef.current = null;
    pendingAssociationOptsRef.current = {};
    pendingSuccessNavigationRef.current = 'editor';
    linkModalOpenRef.current = false;
    setLinkModalOpen(false);
    setPendingSuitcaseId(null);
    setPendingSuitcaseTitle('');
  }, [
    activeEditorSuitcaseId,
    currentUser?.id,
    guestSuitcase,
    isDiaryAssociable,
    itinerary,
    savedProjects,
    userSuitcases,
  ]);

  const closureMatchesSession = useCallback(() => {
    const captured: AssociationSession = {
      userId: currentUser?.id ?? null,
      itineraryId: itinerary.id,
      itinerary,
      savedProjects,
      editorSuitcaseId: activeEditorSuitcaseId,
      isDiaryAssociable,
      userSuitcases,
      guestSuitcase,
    };
    return sameOperationContext(sessionRef.current, captured);
  }, [
    activeEditorSuitcaseId,
    currentUser?.id,
    guestSuitcase,
    isDiaryAssociable,
    itinerary,
    savedProjects,
    userSuitcases,
  ]);

  const clearPendingAssociation = useCallback(() => {
    pendingAssociationOptsRef.current = {};
    pendingSuccessNavigationRef.current = 'editor';
  }, []);

  const setLinkModalOpenTracked = useCallback((open: boolean) => {
    linkModalOpenRef.current = open;
    setLinkModalOpen(open);
  }, []);

  const applyAssociationSuccess = useCallback(
    async (
      result: { itineraryId: string; suitcaseId: string },
      navigation: AssociationSuccessNavigation,
      associationCase: AssociationCase,
      viaggioNote: string | null,
      captured: {
        successToast?: { message: string; description: string };
        onSuccess?: () => void;
      },
      stillCurrent: () => boolean,
      markNavigationApplied: () => void,
      releasePending: () => void,
    ) => {
      if (!stillCurrent()) {
        console.error(
          '[useSuitcaseAssociationFlow] Collegamento riuscito, interfaccia non aggiornata: il contesto è cambiato.',
        );
        releasePending();
        return;
      }
      try {
        clearNewSuitcaseSession();
      } catch (error: unknown) {
        console.error('[useSuitcaseAssociationFlow] Reset sessione dopo il collegamento:', error);
      }
      if (!stillCurrent()) {
        releasePending();
        return;
      }

      if (navigation === 'editor') {
        setActiveTabId(result.suitcaseId);
        setViewMode('editor');
      } else {
        setShowAssociationModal(false);
        setViewMode('selector');
        setActiveTabId(null);
      }
      markNavigationApplied();
      if (!stillCurrent()) {
        releasePending();
        return;
      }

      const toast = captured.successToast ?? ASSOCIATION_SUCCESS_TOAST[associationCase];
      releasePending();
      if (!stillCurrent()) {
        releasePending();
        return;
      }
      try {
        captured.onSuccess?.();
      } catch (error: unknown) {
        console.error('[useSuitcaseAssociationFlow] Callback dopo il collegamento:', error);
      }
      if (!stillCurrent()) {
        releasePending();
        return;
      }
      const refreshNotes: string[] = viaggioNote ? [viaggioNote] : [];
      try {
        const linkRead = await fetchLinkedIds(result.itineraryId);
        if (linkRead.status !== 'ready') {
          refreshNotes.push('L’elenco dei collegamenti non è stato aggiornato.');
        }
      } catch (error: unknown) {
        console.error(
          '[useSuitcaseAssociationFlow] Aggiornamento collegamenti dopo l’associazione:',
          error,
        );
        refreshNotes.push('L’elenco dei collegamenti non è stato aggiornato.');
      }
      if (!stillCurrent()) {
        releasePending();
        return;
      }
      try {
        const suitcaseRead = await fetchUserSuitcases();
        if (suitcaseRead.status !== 'ready') {
          refreshNotes.push('L’elenco delle valigie non è stato aggiornato.');
        }
      } catch (error: unknown) {
        console.error(
          '[useSuitcaseAssociationFlow] Aggiornamento valigie dopo l’associazione:',
          error,
        );
        refreshNotes.push('L’elenco delle valigie non è stato aggiornato.');
      }
      if (!stillCurrent()) {
        console.error(
          '[useSuitcaseAssociationFlow] Esito del collegamento non mostrato: il contesto è cambiato.',
        );
        releasePending();
        return;
      }
      const description =
        refreshNotes.length === 0
          ? toast.description
          : `${toast.description} ${refreshNotes.join(' ')}`;
      showToast(toast.message, description, viaggioNote ? 'neutral' : 'success');
    },
    [
      clearNewSuitcaseSession,
      fetchLinkedIds,
      fetchUserSuitcases,
      setActiveTabId,
      setShowAssociationModal,
      setViewMode,
      showToast,
    ],
  );

  const runAssociation = useCallback(
    async (
      suitcaseId: string,
      names?: { diaryName?: string; suitcaseName?: string },
    ): Promise<SuitcaseLinkAttempt> => {
      if (!closureMatchesSession() || associationInFlightRef.current) {
        return { status: 'not_completed' };
      }
      const attemptOwner = pendingOwnerRef.current;
      if (
        !attemptOwner ||
        attemptOwner.suitcaseId !== suitcaseId ||
        liveAttemptIdRef.current !== attemptOwner.attemptId ||
        !pendingOwnerMatches(attemptOwner, sessionRef.current)
      ) {
        return { status: 'not_completed' };
      }
      const abandonAttempt = () => {
        if (liveAttemptIdRef.current === attemptOwner.attemptId) {
          liveAttemptIdRef.current = null;
        }
        if (pendingOwnerRef.current?.attemptId !== attemptOwner.attemptId) return;
        pendingOwnerRef.current = null;
        clearPendingAssociation();
        if (!linkModalOpenRef.current) return;
        setLinkModalOpenTracked(false);
        setPendingSuitcaseId(null);
        setPendingSuitcaseTitle('');
      };
      const reportIfCurrent = (message: string, description: string) => {
        if (liveAttemptIdRef.current !== attemptOwner.attemptId) return;
        if (pendingOwnerRef.current?.attemptId !== attemptOwner.attemptId) return;
        if (!pendingOwnerMatches(attemptOwner, sessionRef.current)) return;
        showToast(message, description, 'destructive');
        abandonAttempt();
      };
      if (!sessionRef.current.userId) {
        reportIfCurrent(
          'Accesso richiesto',
          'Effettua il login per associare una valigia al diario.',
        );
        abandonAttempt();
        onLoginRequired();
        return { status: 'not_completed' };
      }
      const panelSuitcase = suitcaseInSession(sessionRef.current, suitcaseId);
      if (
        !panelSuitcase ||
        !isAssociableSuitcase(panelSuitcase) ||
        !sessionRef.current.isDiaryAssociable
      ) {
        reportIfCurrent(
          'Associazione non disponibile',
          panelSuitcase
            ? 'Questa valigia non può essere associata al diario.'
            : 'La valigia non è più disponibile. Il collegamento non è stato avviato.',
        );
        abandonAttempt();
        return { status: 'not_completed' };
      }

      const diaryController = getDocumentSaveController('diary');
      const suitcaseResolution = resolveSuitcaseSaveControllerForAssociation(
        suitcaseId,
        activeEditorSuitcaseId,
      );

      if (!diaryController) {
        reportIfCurrent('Associazione non riuscita', 'Sistema di salvataggio non pronto. Riprova.');
        abandonAttempt();
        return { status: 'not_completed' };
      }

      if (!suitcaseResolution.ok) {
        reportIfCurrent(
          'Associazione non riuscita',
          suitcaseResolution.reason === 'draft_not_open'
            ? 'Apri la valigia prima di collegarla. Una bozza non aperta non può essere salvata da questo flusso.'
            : 'Sistema di salvataggio non pronto. Riprova.',
        );
        abandonAttempt();
        return { status: 'not_completed' };
      }
      const { suitcasePersisted, suitcaseController } = suitcaseResolution.resolution;

      const captured = {
        successNavigation: pendingSuccessNavigationRef.current,
        successToast: pendingAssociationOptsRef.current.successToast,
        onSuccess: pendingAssociationOptsRef.current.onSuccess,
      };
      const startedSession = sessionRef.current;
      const panelIdsAtStart = new Set(startedSession.userSuitcases.map((suitcase) => suitcase.id));
      if (startedSession.guestSuitcase?.id) panelIdsAtStart.add(startedSession.guestSuitcase.id);
      const controllersCurrent = () => {
        if (getDocumentSaveController('diary') !== diaryController) return false;
        return (
          !suitcaseController || getDocumentSaveController('suitcase-active') === suitcaseController
        );
      };
      const diaryIdentityOk = (preparedItineraryId: string) => {
        if (!preparedItineraryId || isDiaryTempId(preparedItineraryId)) return false;
        if (preparedItineraryId === startedSession.itineraryId) return true;
        if (isDiaryPersisted(itinerary, savedProjects)) return false;
        return !savedProjects.some((project) => project.id === preparedItineraryId);
      };
      const suitcaseIdentityOk = (preparedId: string) => {
        if (preparedId === suitcaseId) return true;
        if (suitcasePersisted || !suitcaseController) return false;
        if (getDocumentSaveController('suitcase-active') !== suitcaseController) return false;
        if (preparedId.length === 0 || isDraftWorkspaceId(preparedId)) return false;
        if (panelIdsAtStart.has(preparedId)) return false;
        const editorId = sessionRef.current.editorSuitcaseId;
        return editorId === suitcaseId || editorId === preparedId;
      };
      const editorStillOrigin = (preparedSuitcaseId?: string) => {
        const editorId = sessionRef.current.editorSuitcaseId;
        if (editorId === startedSession.editorSuitcaseId) return true;
        if (!preparedSuitcaseId || suitcasePersisted || panelIdsAtStart.has(preparedSuitcaseId)) {
          return false;
        }
        return editorId === preparedSuitcaseId;
      };
      const linkContextCurrent = (prepared?: { itineraryId: string; suitcaseId: string }) => {
        if (liveAttemptIdRef.current !== attemptOwner.attemptId) return false;
        if (pendingOwnerRef.current?.attemptId !== attemptOwner.attemptId) return false;
        const live = sessionRef.current;
        if (live.userId !== startedSession.userId || !controllersCurrent()) return false;
        if (live.isDiaryAssociable !== startedSession.isDiaryAssociable) return false;
        if (!editorStillOrigin(prepared?.suitcaseId)) return false;
        if (live.itineraryId === startedSession.itineraryId) return true;
        return (
          prepared !== undefined &&
          live.itineraryId === prepared.itineraryId &&
          diaryIdentityOk(prepared.itineraryId)
        );
      };
      let navigationApplied = false;
      const uiContextCurrent = (
        navigation: AssociationSuccessNavigation,
        saved: { itineraryId: string; suitcaseId: string },
      ) => {
        if (liveAttemptIdRef.current !== attemptOwner.attemptId) return false;
        const live = sessionRef.current;
        if (live.userId !== startedSession.userId) return false;
        if (
          live.itineraryId !== startedSession.itineraryId &&
          live.itineraryId !== saved.itineraryId
        ) {
          return false;
        }
        if (live.itineraryId === saved.itineraryId && !diaryIdentityOk(saved.itineraryId)) {
          return false;
        }
        if (!navigationApplied) return editorStillOrigin(saved.suitcaseId);
        const expectedEditor = navigation === 'selector' ? null : saved.suitcaseId;
        return (
          live.editorSuitcaseId === startedSession.editorSuitcaseId ||
          live.editorSuitcaseId === expectedEditor
        );
      };
      const releasePending = () => {
        if (pendingOwnerRef.current?.attemptId !== attemptOwner.attemptId) return;
        pendingOwnerRef.current = null;
        clearPendingAssociation();
        setLinkModalOpenTracked(false);
        setPendingSuitcaseId(null);
        setPendingSuitcaseTitle('');
      };

      const associationCase = resolveAssociationCase(
        isDiaryPersisted(itinerary, savedProjects),
        suitcasePersisted,
      );

      const epoch = ++flightEpochRef.current;
      associationInFlightRef.current = true;
      setIsAssociating(true);
      try {
        if (!linkContextCurrent()) {
          reportIfCurrent(
            'Associazione non completata',
            'Il contesto è cambiato prima del collegamento.',
          );
          abandonAttempt();
          return { status: 'not_completed' };
        }
        const readiness = await prepareForAssociation({
          isGuest: false,
          onLoginRequired,
          diaryController,
          suitcaseController,
          itinerary,
          savedProjects,
          suitcaseId,
          diaryName: names?.diaryName ?? itinerary.name,
          suitcaseName: names?.suitcaseName ?? pendingSuitcaseTitle,
          isSuitcaseNeverSaved: (id) => isDraftWorkspaceId(id),
        });

        if (readiness.ready === false) {
          if (!linkContextCurrent()) {
            abandonAttempt();
            return { status: 'not_completed' };
          }
          const currentSuitcase = suitcaseInSession(sessionRef.current, suitcaseId);
          if (
            !currentSuitcase ||
            !isAssociableSuitcase(currentSuitcase) ||
            !sessionRef.current.isDiaryAssociable
          ) {
            reportIfCurrent(
              'Associazione non completata',
              'La valigia o il diario non sono più associabili. Il collegamento non è stato eseguito.',
            );
            abandonAttempt();
            return { status: 'not_completed' };
          }
          if (readiness.reason === 'needs_name') {
            const modalVariant = associationCaseToModalVariant(associationCase);
            if (!modalVariant) {
              reportIfCurrent(
                'Associazione non riuscita',
                "Nome mancante per completare l'associazione.",
              );
              abandonAttempt();
              return { status: 'not_completed' };
            }
            setPendingSuitcaseId(suitcaseId);
            setPendingSuitcaseTitle(currentSuitcase.title || '');
            setLinkModalVariant(modalVariant);
            setLinkModalOpenTracked(true);
            return { status: 'not_completed' };
          }
          if (readiness.reason === 'error') {
            reportIfCurrent(
              'Associazione non riuscita',
              'Risolvi gli errori di salvataggio prima di collegare.',
            );
            abandonAttempt();
            return { status: 'not_completed' };
          }
          abandonAttempt();
          return { status: 'not_completed' };
        }

        const savedIdentity = {
          itineraryId: readiness.itineraryId,
          suitcaseId: readiness.suitcaseId,
        };
        if (
          !diaryIdentityOk(savedIdentity.itineraryId) ||
          !suitcaseIdentityOk(savedIdentity.suitcaseId)
        ) {
          reportIfCurrent(
            'Associazione non completata',
            'La valigia preparata non coincide con quella richiesta. Il collegamento non è stato eseguito.',
          );
          abandonAttempt();
          return { status: 'not_completed' };
        }
        if (!linkContextCurrent(savedIdentity)) {
          abandonAttempt();
          return { status: 'not_completed' };
        }
        const preparedSuitcase = suitcaseInSession(sessionRef.current, savedIdentity.suitcaseId);
        if (
          !preparedSuitcase ||
          preparedSuitcase.id !== savedIdentity.suitcaseId ||
          !isAssociableSuitcase(preparedSuitcase)
        ) {
          reportIfCurrent(
            'Associazione non completata',
            'La valigia preparata non è più associabile. Il collegamento non è stato eseguito.',
          );
          abandonAttempt();
          return { status: 'not_completed' };
        }

        const linkResult = await linkSuitcaseToTripAsync(
          savedIdentity.itineraryId,
          savedIdentity.suitcaseId,
          startedSession.userId ?? undefined,
        );
        if (!linkContextCurrent(savedIdentity)) {
          console.error(
            '[useSuitcaseAssociationFlow] Collegamento riuscito, interfaccia non aggiornata: il contesto è cambiato.',
          );
          releasePending();
          return { status: 'linked' };
        }
        try {
          await applyAssociationSuccess(
            savedIdentity,
            captured.successNavigation,
            associationCase,
            describeViaggioLink(linkResult),
            captured,
            () => uiContextCurrent(captured.successNavigation, savedIdentity),
            () => {
              navigationApplied = true;
            },
            releasePending,
          );
        } catch (error: unknown) {
          console.error(
            '[useSuitcaseAssociationFlow] Chiusura dopo il collegamento già riuscito:',
            error,
          );
        }
        return { status: 'linked' };
      } catch (error) {
        console.error('[useSuitcaseAssociationFlow] Association failed:', error);
        const message =
          error instanceof Error ? error.message : 'Associazione non riuscita. Riprova.';
        if (linkContextCurrent()) reportIfCurrent('Associazione non riuscita', message);
        abandonAttempt();
        return { status: 'not_completed' };
      } finally {
        if (flightEpochRef.current === epoch) {
          associationInFlightRef.current = false;
          setIsAssociating(false);
        }
        if (
          pendingOwnerRef.current?.attemptId !== attemptOwner.attemptId &&
          liveAttemptIdRef.current === attemptOwner.attemptId
        ) {
          liveAttemptIdRef.current = null;
        }
      }
    },
    [
      activeEditorSuitcaseId,
      applyAssociationSuccess,
      clearPendingAssociation,
      closureMatchesSession,
      itinerary,
      onLoginRequired,
      pendingSuitcaseTitle,
      savedProjects,
      setLinkModalOpenTracked,
      showToast,
    ],
  );

  const requestAssociation = useCallback(
    async (
      suitcaseId: string,
      options: RequestAssociationOptions,
    ): Promise<SuitcaseLinkAttempt> => {
      if (!closureMatchesSession()) return { status: 'not_completed' };
      if (associationInFlightRef.current || linkModalOpenRef.current) {
        return { status: 'not_completed' };
      }
      const clearCurrentPending = () => {
        const owner = pendingOwnerRef.current;
        if (owner && !pendingOwnerMatches(owner, sessionRef.current)) return;
        if (owner && liveAttemptIdRef.current === owner.attemptId) {
          liveAttemptIdRef.current = null;
        }
        pendingOwnerRef.current = null;
        clearPendingAssociation();
        setLinkModalOpenTracked(false);
        setPendingSuitcaseId(null);
        setPendingSuitcaseTitle('');
      };
      if (!sessionRef.current.userId) {
        clearCurrentPending();
        showToast(
          'Accesso richiesto',
          'Effettua il login per associare una valigia al diario.',
          'destructive',
        );
        onLoginRequired();
        return { status: 'not_completed' };
      }
      const panelSuitcase = suitcaseInSession(sessionRef.current, suitcaseId);
      if (!panelSuitcase || !isAssociableSuitcase(panelSuitcase)) {
        clearCurrentPending();
        showToast(
          'Associazione non disponibile',
          panelSuitcase
            ? 'I template non possono essere associati al diario. Usa «Usa template» per creare una valigia.'
            : 'La valigia non è tra quelle disponibili in questo pannello. L’associazione non è stata avviata.',
          'destructive',
        );
        return { status: 'not_completed' };
      }
      if (!sessionRef.current.isDiaryAssociable) {
        clearCurrentPending();
        showToast(
          'Diario non associabile',
          'Imposta le date del viaggio e aggiungi almeno una tappa per associare una valigia.',
          'destructive',
        );
        return { status: 'not_completed' };
      }

      const diaryPersisted = isDiaryPersisted(itinerary, savedProjects);
      const suitcasePersisted = isSuitcasePersisted(suitcaseId);
      const associationCase = resolveAssociationCase(diaryPersisted, suitcasePersisted);
      const modalVariant = associationCaseToModalVariant(associationCase);
      const publishAttempt = () => {
        const live = sessionRef.current;
        const attemptId = ++attemptSeqRef.current;
        liveAttemptIdRef.current = attemptId;
        pendingOwnerRef.current = {
          attemptId,
          userId: live.userId,
          itineraryId: live.itineraryId,
          editorSuitcaseId: live.editorSuitcaseId,
          suitcaseId,
        };
        pendingSuccessNavigationRef.current = options.successNavigation;
        pendingAssociationOptsRef.current = options;
      };

      if (modalVariant) {
        if (options.closeAssociationModal) {
          setShowAssociationModal(false);
        }
        const startedContext = sessionRef.current;
        try {
          options.onBeforeLinkModal?.();
        } catch (error: unknown) {
          console.error('[useSuitcaseAssociationFlow] Preparazione modale nomi:', error);
          if (sameOperationContext(sessionRef.current, startedContext)) {
            clearCurrentPending();
            showToast(
              'Associazione non avviata',
              'La preparazione del collegamento non è riuscita. Le opzioni precedenti sono state annullate.',
              'destructive',
            );
          }
          return { status: 'not_completed' };
        }
        if (!sameOperationContext(sessionRef.current, startedContext)) {
          return { status: 'not_completed' };
        }
        const confirmedSuitcase = suitcaseInSession(sessionRef.current, suitcaseId);
        if (
          !sessionRef.current.isDiaryAssociable ||
          !confirmedSuitcase ||
          !isAssociableSuitcase(confirmedSuitcase)
        ) {
          clearCurrentPending();
          showToast(
            'Associazione non avviata',
            'La valigia o il diario non sono più associabili. Il modale non è stato aperto.',
            'destructive',
          );
          return { status: 'not_completed' };
        }
        publishAttempt();
        setPendingSuitcaseId(suitcaseId);
        setPendingSuitcaseTitle(confirmedSuitcase.title || '');
        setLinkModalVariant(modalVariant);
        setLinkModalOpenTracked(true);
        return { status: 'not_completed' };
      }

      publishAttempt();
      return runAssociation(suitcaseId);
    },
    [
      clearPendingAssociation,
      closureMatchesSession,
      itinerary,
      onLoginRequired,
      runAssociation,
      savedProjects,
      setLinkModalOpenTracked,
      setShowAssociationModal,
      showToast,
    ],
  );

  const handleLinkExisting = useCallback(
    async (suitcaseId: string): Promise<SuitcaseLinkAttempt> => {
      if (!closureMatchesSession()) return { status: 'not_completed' };
      const suitcase = suitcaseInSession(sessionRef.current, suitcaseId);
      if (!suitcase || !isAssociableSuitcase(suitcase)) {
        showToast(
          'Associazione non disponibile',
          suitcase
            ? 'I template non possono essere associati al diario. Usa «Usa template» per creare una valigia.'
            : 'La valigia non è tra quelle disponibili in questo pannello. L’associazione non è stata avviata.',
          'destructive',
        );
        return { status: 'not_completed' };
      }
      if (!sessionRef.current.isDiaryAssociable) {
        showToast(
          'Diario non associabile',
          'Imposta le date del viaggio e aggiungi almeno una tappa per associare una valigia.',
          'destructive',
        );
        return { status: 'not_completed' };
      }
      return requestAssociation(suitcaseId, { successNavigation: 'editor' });
    },
    [closureMatchesSession, requestAssociation, showToast],
  );

  const handleLinkModalConfirm = useCallback(
    async (values: { diaryName?: string; suitcaseName?: string }) => {
      if (!closureMatchesSession() || associationInFlightRef.current) return;
      const owner = pendingOwnerRef.current;
      const live = sessionRef.current;
      if (
        !pendingSuitcaseId ||
        !owner ||
        owner.suitcaseId !== pendingSuitcaseId ||
        liveAttemptIdRef.current !== owner.attemptId ||
        !pendingOwnerMatches(owner, live)
      ) {
        return;
      }
      const suitcase = suitcaseInSession(live, pendingSuitcaseId);
      if (!suitcase || !isAssociableSuitcase(suitcase) || !live.isDiaryAssociable || !live.userId) {
        if (pendingOwnerRef.current?.attemptId === owner.attemptId) {
          if (liveAttemptIdRef.current === owner.attemptId) liveAttemptIdRef.current = null;
          pendingOwnerRef.current = null;
          clearPendingAssociation();
          setLinkModalOpenTracked(false);
          setPendingSuitcaseId(null);
          setPendingSuitcaseTitle('');
        }
        showToast(
          'Associazione non disponibile',
          'La valigia non è più associabile. Il collegamento non è stato avviato.',
          'destructive',
        );
        return;
      }
      await runAssociation(pendingSuitcaseId, values);
    },
    [
      clearPendingAssociation,
      closureMatchesSession,
      pendingSuitcaseId,
      runAssociation,
      setLinkModalOpenTracked,
      showToast,
    ],
  );

  const handleLinkModalCancel = useCallback(() => {
    if (!closureMatchesSession() || isAssociating || associationInFlightRef.current) return;
    const owner = pendingOwnerRef.current;
    if (owner && !pendingOwnerMatches(owner, sessionRef.current)) return;
    if (owner && liveAttemptIdRef.current === owner.attemptId) {
      liveAttemptIdRef.current = null;
    }
    pendingOwnerRef.current = null;
    setLinkModalOpenTracked(false);
    setPendingSuitcaseId(null);
    setPendingSuitcaseTitle('');
    clearPendingAssociation();
  }, [clearPendingAssociation, closureMatchesSession, isAssociating, setLinkModalOpenTracked]);

  return {
    handleLinkExisting,
    requestAssociation,
    linkModalOpen,
    linkModalVariant,
    isAssociating,
    defaultDiaryName: itinerary.name || '',
    defaultSuitcaseName: pendingSuitcaseTitle,
    handleLinkModalConfirm,
    handleLinkModalCancel,
  };
};
