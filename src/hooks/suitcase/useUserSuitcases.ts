import {
  type SetStateAction,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { fetchAccessibleSuitcasesForUserAsync } from '@/services/suitcaseService';
import type { Suitcase } from '@/types/suitcase';
import { isDraftWorkspaceId } from '@/utils/guestSuitcaseHelper';
import {
  type DraftPersistPlan,
  LOCAL_DRAFT_STORAGE_KEY,
  persistDraftPlan,
  readStoredDraftSnapshot,
  withPreservedRejections,
} from './draftSuitcaseStorage';
import { readRuntimeSuitcaseList } from './runtimeSuitcaseRead';

export { readStoredDraftSuitcase } from './runtimeSuitcaseRead';

export type UserSuitcasesRead =
  | { status: 'ready' }
  | {
      status: 'unavailable';
      /** Esito della lettura remota, distinto dal fatto che l’elenco complessivo sia completo. */
      remote: 'ready' | 'failed' | 'not_requested' | 'superseded';
    };

/**
 * Una lettura non pronta non certifica l’elenco completo.
 * Lo stato React può già contenere la porzione remota applicata: `remote` distingue quel caso.
 */
export function assertUserSuitcasesReady(read: UserSuitcasesRead): void {
  if (read.status !== 'ready') {
    throw new Error('Lettura valigie non disponibile');
  }
}

const draftBelongsToSession = (draft: Suitcase, userId: string | undefined): boolean => {
  if (!userId || userId === 'guest') return draft.user_id === 'guest';
  return draft.user_id === userId;
};

/**
 * Il setter non ha una prova di membership. Stesso id e stesso proprietario non
 * dimostrano che la condivisione sia ancora valida: la prova è solo il fetch remoto.
 * Rifiutare qui l'aggiornamento lascerebbe comunque l'elenco precedente, condivisione inclusa.
 */
const listFitsSession = (
  requested: Suitcase[],
  previous: Suitcase[],
  userId: string | undefined,
): boolean => {
  const previousById = new Map(previous.map((suitcase) => [suitcase.id, suitcase]));
  return requested.every((suitcase) => {
    const known = previousById.get(suitcase.id);
    if (isDraftWorkspaceId(suitcase.id)) {
      if (!draftBelongsToSession(suitcase, userId)) return false;
      return !known || (isDraftWorkspaceId(known.id) && draftBelongsToSession(known, userId));
    }
    if (suitcase.user_id === null) {
      return known !== undefined && !isDraftWorkspaceId(known.id) && known.user_id === null;
    }
    if (userId && suitcase.user_id === userId) {
      if (!known || isDraftWorkspaceId(known.id)) return true;
      return known.user_id === userId;
    }
    return (
      known !== undefined &&
      !isDraftWorkspaceId(known.id) &&
      known.user_id !== null &&
      known.user_id === suitcase.user_id
    );
  });
};

/**
 * Main hook to fetch all suitcases owned by the current user.
 */
export const useUserSuitcases = (userId: string | undefined) => {
  const [suitcases, setSuitcases] = useState<Suitcase[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const requestIdRef = useRef(0);
  const suitcasesRef = useRef(suitcases);
  const observedUserIdRef = useRef(userId);

  useLayoutEffect(() => {
    if (observedUserIdRef.current !== userId) {
      observedUserIdRef.current = userId;
      requestIdRef.current += 1;
      suitcasesRef.current = [];
      setSuitcases([]);
      setIsLoading(true);
      return;
    }
    suitcasesRef.current = suitcases;
  }, [suitcases, userId]);

  const fetchSuitcases = useCallback(async (): Promise<UserSuitcasesRead> => {
    const requestedUserId = userId;
    const finishIfCurrent = (requestId: number, nextList?: Suitcase[]) => {
      if (requestId !== requestIdRef.current || requestedUserId !== observedUserIdRef.current) {
        return false;
      }
      if (nextList) {
        suitcasesRef.current = nextList;
        setSuitcases(nextList);
      }
      setIsLoading(false);
      return true;
    };
    const requestId = ++requestIdRef.current;
    const remoteRequested = Boolean(requestedUserId && requestedUserId !== 'guest');
    setIsLoading(true);
    let remoteSuitcases: Suitcase[] = [];
    let remoteFailed = false;

    if (remoteRequested && requestedUserId) {
      try {
        const received: unknown = await fetchAccessibleSuitcasesForUserAsync(requestedUserId);
        const copied = readRuntimeSuitcaseList(received);
        if (!copied) {
          remoteFailed = true;
          console.error(
            '[useUserSuitcases] Lettura valigie remote non applicata: elenco non verificabile.',
          );
        } else {
          remoteSuitcases = copied;
        }
      } catch (error: unknown) {
        remoteFailed = true;
        console.error('[useUserSuitcases] Lettura valigie remote non riuscita:', error);
      }
    }

    if (requestId !== requestIdRef.current || requestedUserId !== observedUserIdRef.current) {
      return { status: 'unavailable', remote: 'superseded' };
    }

    if (remoteFailed) {
      finishIfCurrent(requestId);
      return { status: 'unavailable', remote: 'failed' };
    }

    const stored = readStoredDraftSnapshot();
    if (requestId !== requestIdRef.current || requestedUserId !== observedUserIdRef.current) {
      return { status: 'unavailable', remote: 'superseded' };
    }

    const remote = remoteRequested ? 'ready' : 'not_requested';
    if (stored.status === 'unavailable' || stored.status === 'invalid') {
      const currentDraft = suitcasesRef.current.find((suitcase) => isDraftWorkspaceId(suitcase.id));
      if (currentDraft) {
        if (!draftBelongsToSession(currentDraft, requestedUserId)) {
          if (!finishIfCurrent(requestId)) return { status: 'unavailable', remote: 'superseded' };
          return { status: 'unavailable', remote };
        }
        const remoteHasOtherDraft = remoteSuitcases.some(
          (suitcase) => isDraftWorkspaceId(suitcase.id) && suitcase.id !== currentDraft.id,
        );
        if (remoteHasOtherDraft) {
          console.error(
            '[useUserSuitcases] Elenco remoto non applicato: la bozza remota non coincide con la bozza corrente.',
          );
          if (!finishIfCurrent(requestId)) return { status: 'unavailable', remote: 'superseded' };
          return { status: 'unavailable', remote };
        }
        const merged = readRuntimeSuitcaseList([
          currentDraft,
          ...remoteSuitcases.filter((suitcase) => !isDraftWorkspaceId(suitcase.id)),
        ]);
        if (!merged) {
          console.error(
            '[useUserSuitcases] Elenco remoto non unito alla bozza corrente: risultato non verificabile.',
          );
          if (!finishIfCurrent(requestId)) return { status: 'unavailable', remote: 'superseded' };
          return { status: 'unavailable', remote };
        }
        if (!finishIfCurrent(requestId, merged)) {
          return { status: 'unavailable', remote: 'superseded' };
        }
        return { status: 'unavailable', remote };
      }
      const remoteDraftsBelong = remoteSuitcases.every(
        (suitcase) =>
          !isDraftWorkspaceId(suitcase.id) || draftBelongsToSession(suitcase, requestedUserId),
      );
      if (!remoteDraftsBelong) {
        console.error(
          '[useUserSuitcases] Elenco remoto non applicato: contiene una bozza di un’altra sessione.',
        );
        if (!finishIfCurrent(requestId)) return { status: 'unavailable', remote: 'superseded' };
        return { status: 'unavailable', remote };
      }
      if (!finishIfCurrent(requestId, remoteSuitcases)) {
        return { status: 'unavailable', remote: 'superseded' };
      }
      return { status: 'unavailable', remote };
    }

    let finalSuitcases = remoteSuitcases;
    if (
      stored.status === 'valid' &&
      draftBelongsToSession(stored.draft, requestedUserId) &&
      !finalSuitcases.some((suitcase) => suitcase.id === stored.draft.id)
    ) {
      finalSuitcases = [stored.draft, ...finalSuitcases];
    }
    const verifiedFinal = readRuntimeSuitcaseList(finalSuitcases);
    const draftsBelongToSession =
      verifiedFinal?.every(
        (suitcase) =>
          !isDraftWorkspaceId(suitcase.id) || draftBelongsToSession(suitcase, requestedUserId),
      ) ?? false;
    if (!verifiedFinal || !draftsBelongToSession) {
      console.error(
        '[useUserSuitcases] Elenco composto non applicato: bozze o identificativi non verificabili.',
      );
      if (!finishIfCurrent(requestId)) return { status: 'unavailable', remote: 'superseded' };
      return { status: 'unavailable', remote };
    }

    if (!finishIfCurrent(requestId, verifiedFinal)) {
      return { status: 'unavailable', remote: 'superseded' };
    }
    return { status: 'ready' };
  }, [userId]);

  useEffect(() => {
    const handleStorageChange = (event: StorageEvent) => {
      if (event.storageArea) {
        let localArea: Storage;
        try {
          localArea = localStorage;
        } catch (error: unknown) {
          console.error(
            '[useUserSuitcases] Evento storage ignorato: localStorage non è accessibile.',
            error,
          );
          return;
        }
        if (event.storageArea !== localArea) return;
      }
      if (event.key !== null && event.key !== LOCAL_DRAFT_STORAGE_KEY) return;
      void fetchSuitcases();
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, [fetchSuitcases]);

  useEffect(() => {
    void fetchSuitcases();
  }, [fetchSuitcases]);

  const setSuitcasesIntercepted = useCallback(
    (value: SetStateAction<Suitcase[]>) => {
      const createdForUserId = userId;
      if (observedUserIdRef.current !== createdForUserId) {
        console.error(
          '[useUserSuitcases] Aggiornamento ignorato: la callback appartiene a un’altra sessione.',
        );
        return;
      }
      const previous = suitcasesRef.current;
      let requestedRaw: unknown;
      try {
        requestedRaw = typeof value === 'function' ? value(previous) : value;
      } catch (error: unknown) {
        console.error('[useUserSuitcases] Aggiornamento elenco non applicato:', error);
        return;
      }
      const requested = readRuntimeSuitcaseList(requestedRaw);
      if (!requested) {
        console.error(
          '[useUserSuitcases] Aggiornamento rifiutato: l’elenco non è una lista di valigie verificabile.',
        );
        return;
      }
      if (observedUserIdRef.current !== createdForUserId) return;
      if (!listFitsSession(requested, previous, createdForUserId)) {
        console.error(
          '[useUserSuitcases] Aggiornamento rifiutato: l’elenco non appartiene alla sessione corrente.',
        );
        return;
      }

      const stored = readStoredDraftSnapshot();
      const previousDraft = previous.find((suitcase) => isDraftWorkspaceId(suitcase.id));
      const draft = requested.find((suitcase) => isDraftWorkspaceId(suitcase.id));
      let next = requested;
      let plan: DraftPersistPlan | null = null;

      if (previousDraft && draft && previousDraft.id !== draft.id) {
        const sameSession =
          draftBelongsToSession(previousDraft, createdForUserId) &&
          draftBelongsToSession(draft, createdForUserId);
        const storedIdentifiesPrevious =
          stored.status === 'absent' ||
          (stored.status === 'valid' && stored.draft.id === previousDraft.id);
        if (!sameSession || stored.status === 'unavailable' || stored.status === 'invalid') {
          console.error(
            '[useUserSuitcases] Bozza non sostituita: la bozza presente non è identificabile.',
          );
          return;
        }
        if (!storedIdentifiesPrevious) {
          console.error(
            '[useUserSuitcases] Bozza non sostituita: lo storage contiene un’altra identità.',
          );
          return;
        }
        next = requested;
        plan = { kind: 'replace', suitcase: draft, previousId: previousDraft.id };
      } else if (draft) {
        if (!draftBelongsToSession(draft, createdForUserId)) {
          console.error(
            '[useUserSuitcases] Bozza non scritta: non appartiene alla sessione corrente.',
          );
          return;
        }
        if (stored.status === 'unavailable' || stored.status === 'invalid') {
          console.error(
            '[useUserSuitcases] Bozza non riscritta: la lettura locale non è una bozza valida.',
          );
          return;
        }
        if (stored.status === 'valid' && stored.draft.id !== draft.id) {
          console.error(
            '[useUserSuitcases] Bozza non sovrascritta: lo storage contiene un’altra bozza.',
          );
          return;
        }
        const preserved = withPreservedRejections(
          draft,
          stored.status === 'valid' ? stored.draft : null,
        );
        next = requested.map((suitcase) => (suitcase.id === preserved.id ? preserved : suitcase));
        plan = { kind: 'write', suitcase: preserved };
      } else if (previousDraft) {
        if (stored.status === 'unavailable' || stored.status === 'invalid') {
          console.error(
            '[useUserSuitcases] Chiave locale non rimossa: la lettura della bozza non è riuscita.',
          );
          return;
        }
        if (stored.status === 'valid' && stored.draft.id !== previousDraft.id) {
          console.error(
            '[useUserSuitcases] Chiave locale non rimossa: la bozza presente ha un’altra identità.',
          );
          return;
        }
        plan = { kind: 'remove', suitcaseId: previousDraft.id };
      }

      if (observedUserIdRef.current !== createdForUserId) return;
      if (plan && !persistDraftPlan(plan)) return;
      if (observedUserIdRef.current !== createdForUserId) return;
      requestIdRef.current += 1;
      setIsLoading(false);
      suitcasesRef.current = next;
      setSuitcases(next);
    },
    [userId],
  );

  return { suitcases, setSuitcases: setSuitcasesIntercepted, isLoading, fetchSuitcases };
};
