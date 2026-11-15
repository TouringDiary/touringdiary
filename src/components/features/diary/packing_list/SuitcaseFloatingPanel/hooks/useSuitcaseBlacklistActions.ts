import { useCallback, useRef } from 'react';
import {
  removeRejectionAsync,
  removeRejectionByNameAsync,
} from '@/services/suitcase/suitcaseRejectionsService';
import type { SuitcaseItem, SuitcaseRejection } from '@/types/suitcase';
import {
  isDraftWorkspaceId,
  removeDraftLocalRejectionById,
  removeDraftLocalRejectionByName,
} from '@/utils/guestSuitcaseHelper';
import {
  createUndoAction,
  type ItemActionsProps,
  pendingNameRejectionKey,
  toAddItemMetadata,
  useRefreshUserSuitcases,
} from './suitcaseItemActionUtils';

export function useSuitcaseBlacklistActions({
  activeTabId,
  rejectItem,
  addItem,
  handleStateSync,
  pushAction,
  fetchUserSuitcases,
  showToast,
  fetchBlacklist,
}: ItemActionsProps) {
  const pendingBlacklistRestoreRef = useRef(
    new Map<string, { suitcaseId: string; item: SuitcaseItem }>(),
  );
  const refreshUserSuitcases = useRefreshUserSuitcases(fetchUserSuitcases);

  const handleRestoreFromBlacklist = useCallback(
    async (rejection: SuitcaseRejection) => {
      if (!activeTabId) return;
      const suitcaseId = activeTabId;
      const refreshAfterRestore = async () => {
        try {
          await refreshUserSuitcases();
        } catch (refreshError: unknown) {
          console.error('[handleRestoreFromBlacklist] Aggiornamento valigie:', refreshError);
        }
        if (!fetchBlacklist) return;
        try {
          await fetchBlacklist({ force: true });
        } catch (refreshError: unknown) {
          console.error('[handleRestoreFromBlacklist] Aggiornamento rifiuti:', refreshError);
        }
      };
      try {
        // rejection.id identifica la riga rifiuto, non il recupero per nome condiviso con l'undo.
        const pending = pendingBlacklistRestoreRef.current.get(rejection.id);
        const res =
          pending && pending.suitcaseId === suitcaseId
            ? pending.item
            : await addItem(suitcaseId, rejection.name, rejection.category, {
                ai_suggestion_context: rejection.ai_suggestion_context,
                is_ai_suggestion: true,
              });

        if (!res) {
          showToast(
            'Ripristino non riuscito',
            'L’oggetto non è stato aggiunto e il rifiuto è rimasto in elenco.',
            'destructive',
          );
          return;
        }
        let rejectionRemoved = true;
        try {
          if (isDraftWorkspaceId(suitcaseId)) {
            removeDraftLocalRejectionById(rejection.id);
          } else {
            await removeRejectionAsync(rejection.id);
          }
        } catch (rejectionError: unknown) {
          rejectionRemoved = false;
          pendingBlacklistRestoreRef.current.set(rejection.id, { suitcaseId, item: res });
          console.error('[handleRestoreFromBlacklist] Rimozione rifiuto:', rejectionError);
          showToast(
            'Ripristino incompleto',
            'L’oggetto è stato aggiunto, ma è rimasto tra i rifiutati. Un nuovo tentativo completa solo la rimozione del rifiuto.',
            'destructive',
          );
        }
        if (!rejectionRemoved) {
          await refreshAfterRestore();
          return;
        }
        pendingBlacklistRestoreRef.current.delete(rejection.id);

        await refreshAfterRestore();

        const action = createUndoAction<SuitcaseItem>({
          id: res.id,
          type: 'add',
          payload: { ...res },
          label: res.name,
          inverse: async (payload) => {
            await rejectItem(suitcaseId, payload);
            handleStateSync(action, true, suitcaseId);
            if (fetchBlacklist) {
              try {
                await fetchBlacklist({ force: true });
              } catch (refreshError: unknown) {
                console.error(
                  '[handleRestoreFromBlacklist] Aggiornamento rifiuti dopo la rimozione:',
                  refreshError,
                );
              }
            }
            showToast(`Oggetto rimosso: ${payload.name}`, undefined, 'destructive');
          },
          apply: async (payload) => {
            const pendingKey = pendingNameRejectionKey(suitcaseId, payload.name);
            const pending = pendingBlacklistRestoreRef.current.get(pendingKey);
            const added =
              pending && pending.suitcaseId === suitcaseId
                ? pending.item
                : await addItem(suitcaseId, payload.name, payload.category, {
                    ...toAddItemMetadata(payload),
                    is_ai_suggestion: true,
                  });
            if (!added) throw new Error('L’oggetto non è stato reinserito.');
            try {
              if (isDraftWorkspaceId(suitcaseId)) {
                removeDraftLocalRejectionByName(suitcaseId, payload.name);
              } else {
                await removeRejectionByNameAsync(suitcaseId, payload.name);
              }
            } catch (rejectionError: unknown) {
              pendingBlacklistRestoreRef.current.set(pendingKey, { suitcaseId, item: added });
              throw rejectionError;
            }
            pendingBlacklistRestoreRef.current.delete(pendingKey);
            try {
              await refreshUserSuitcases();
            } catch (refreshError: unknown) {
              console.error('[handleRestoreFromBlacklist] Aggiornamento valigie:', refreshError);
            }
            if (fetchBlacklist) {
              try {
                await fetchBlacklist({ force: true });
              } catch (refreshError: unknown) {
                console.error('[handleRestoreFromBlacklist] Aggiornamento rifiuti:', refreshError);
              }
            }
            handleStateSync(action, false, suitcaseId);
            showToast(`Oggetto ripristinato: ${payload.name}`, undefined, 'success');
          },
        });

        handleStateSync(action, false, suitcaseId);
        pushAction(action);

        showToast('Oggetto aggiunto', "L'oggetto è stato reinserito nella valigia.", 'success');
      } catch (err) {
        console.error('Restore from blacklist failed:', err);
        showToast('Errore durante il ripristino', 'Riprova più tardi', 'destructive');
      }
    },
    [
      activeTabId,
      addItem,
      rejectItem,
      handleStateSync,
      pushAction,
      refreshUserSuitcases,
      fetchBlacklist,
      showToast,
    ],
  );

  const handleRemoveFromBlacklist = useCallback(
    async (rejectionId: string) => {
      try {
        if (activeTabId && isDraftWorkspaceId(activeTabId)) {
          removeDraftLocalRejectionById(rejectionId);
        } else {
          await removeRejectionAsync(rejectionId);
        }
        if (fetchBlacklist) {
          try {
            await fetchBlacklist({ force: true });
          } catch (refreshError: unknown) {
            console.error('[handleRemoveFromBlacklist] Aggiornamento rifiuti:', refreshError);
          }
        }
        showToast(
          'Suggerimenti riattivati',
          "L'oggetto potrà essere nuovamente proposto dai suggerimenti AI.",
          'success',
        );
      } catch (err) {
        console.error('Remove from blacklist failed:', err);
        showToast('Errore durante la rimozione', 'Riprova più tardi', 'destructive');
      }
    },
    [activeTabId, fetchBlacklist, showToast],
  );

  return {
    handleRestoreFromBlacklist,
    handleRemoveFromBlacklist,
    pendingBlacklistRestoreRef,
  };
}
