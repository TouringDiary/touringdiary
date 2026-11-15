import type { UserSuitcasesRead } from '@/hooks/suitcase/useUserSuitcases';
import type { LinkedIdsRead } from './useSuitcaseLifecycle';

export type SuitcaseListRead = 'ready' | 'unavailable' | 'rejected';
export type LinkListRead = 'ready' | 'unavailable' | 'rejected';

export function createSuitcaseActionReads(deps: {
  fetchLinkedIds: () => Promise<LinkedIdsRead>;
  fetchUserSuitcases: () => Promise<UserSuitcasesRead>;
}) {
  const readLinkedSuitcases = async (context: string): Promise<LinkListRead> => {
    try {
      const read = await deps.fetchLinkedIds();
      return read.status === 'ready' ? 'ready' : 'unavailable';
    } catch (error: unknown) {
      console.error(`[useSuitcaseActions] ${context} — collegamenti:`, error);
      return 'rejected';
    }
  };

  const readUserSuitcases = async (context: string): Promise<SuitcaseListRead> => {
    try {
      const read = await deps.fetchUserSuitcases();
      if (read.status === 'ready') return 'ready';
      return read.remote === 'failed' ? 'rejected' : 'unavailable';
    } catch (error: unknown) {
      console.error(`[useSuitcaseActions] ${context} — valigie:`, error);
      return 'rejected';
    }
  };

  const describeLinkRefresh = (read: LinkListRead) => {
    if (read === 'ready') return null;
    return read === 'rejected'
      ? 'La lettura dei collegamenti è fallita.'
      : 'Non è possibile verificare se i collegamenti al diario sono aggiornati.';
  };

  const describeSuitcaseRefresh = (read: SuitcaseListRead) => {
    if (read === 'ready') return null;
    return read === 'rejected'
      ? 'L’aggiornamento dell’elenco delle valigie è fallito.'
      : 'Non è possibile verificare se l’elenco delle valigie è aggiornato.';
  };

  const joinRefreshNotes = (...parts: Array<string | null>) =>
    parts.filter((part): part is string => part != null && part.length > 0).join(' ');

  return {
    readLinkedSuitcases,
    readUserSuitcases,
    describeLinkRefresh,
    describeSuitcaseRefresh,
    joinRefreshNotes,
  };
}
