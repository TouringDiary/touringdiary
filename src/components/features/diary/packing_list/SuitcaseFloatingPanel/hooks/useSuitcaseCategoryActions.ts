import { useCallback, useRef } from 'react';
import { assertUserSuitcasesReady } from '@/hooks/suitcase/useUserSuitcases';
import type { Suitcase, SuitcaseItem } from '@/types/suitcase';
import { isDraftWorkspaceId } from '@/utils/guestSuitcaseHelper';
import { isEphemeralItemId } from '@/utils/runtimeItemId';
import {
  type CategoryDeleteSnapshot,
  computeCategoryDeleteUpdates,
  computeCategoryRestoreUpdates,
  createCategoryDeleteSnapshot,
  getItemsRemovedByCategoryDelete,
} from '@/utils/suitcaseCategoryDelete';
import {
  createUndoAction,
  type ItemActionsProps,
  toAddItemMetadata,
  useRefreshUserSuitcases,
} from './suitcaseItemActionUtils';
import type { CategoryDeleteModalTarget } from './useFloatingPanelModals';

const categoryProgressKey = (suitcaseId: string, targetId: string) => `${suitcaseId}\0${targetId}`;

const snapshotProgressKey = (suitcaseId: string, snapshot: CategoryDeleteSnapshot): string => {
  const removedIds = snapshot.previousItems
    .filter((item) => item.category === snapshot.target.name)
    .map((item) => item.id);
  return [
    suitcaseId,
    snapshot.target.id,
    snapshot.target.source,
    removedIds.join('\u0001'),
    snapshot.previousCategoryDisplayOrder.join('\u0001'),
    snapshot.previousHiddenCategoryIds.join('\u0001'),
    snapshot.previousDismissedCategoryIds.join('\u0001'),
  ].join('\0');
};

const extraRowKey = (progressKey: string, index: number) => `${progressKey}\0${index}`;

class PartialCategoryWriteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PartialCategoryWriteError';
  }
}

export function useSuitcaseCategoryActions({
  activeTabId,
  deleteItem,
  addItem,
  updateSuitcase,
  getSuitcaseById,
  pushAction,
  fetchUserSuitcases,
  showToast,
  onDocumentDirty,
  onSuitcaseLocalUpdate,
}: ItemActionsProps) {
  const refreshUserSuitcases = useRefreshUserSuitcases(fetchUserSuitcases);
  const pendingRecoveryRef = useRef(new Map<string, SuitcaseItem[]>());
  const unverifiedRecoveryRef = useRef(new Map<string, SuitcaseItem[]>());
  const restoredIndexesRef = useRef(new Map<string, Set<number>>());
  const unverifiedRestoreRef = useRef(new Map<string, Set<number>>());
  const categoryBusyRef = useRef(new Set<string>());
  const uncertainDeleteRef = useRef(new Map<string, string>());
  const uncertainRestoreMetadataRef = useRef(new Set<string>());
  const pendingExtraRowRef = useRef(new Map<string, string>());
  const pendingRecoveryExtraRef = useRef(new Map<string, string>());

  const reinsertCategoryItems = useCallback(
    async (suitcaseId: string, items: SuitcaseItem[]) => {
      let restored = 0;
      for (const item of items) {
        const keepsId =
          Boolean(item.id) && !isEphemeralItemId(item.id) && !item.id.startsWith('temp-');
        const extraKey = `${suitcaseId}\0${item.id}`;
        if (keepsId) {
          const pendingExtraId = pendingRecoveryExtraRef.current.get(extraKey);
          if (pendingExtraId) {
            try {
              await deleteItem(pendingExtraId);
            } catch (cleanupError: unknown) {
              console.error(
                '[persistCategoryDelete] Pulizia della riga aggiuntiva non verificata:',
                cleanupError,
              );
              return { restored, incomplete: true, retryable: true };
            }
            pendingRecoveryExtraRef.current.delete(extraKey);
          }
        }
        try {
          const added = await addItem(
            suitcaseId,
            item.name,
            item.category,
            toAddItemMetadata(item),
          );
          if (!added) return { restored, incomplete: true, retryable: false };
          if (keepsId && added.id !== item.id) {
            try {
              await deleteItem(added.id);
            } catch (cleanupError: unknown) {
              pendingRecoveryExtraRef.current.set(extraKey, added.id);
              console.error(
                '[persistCategoryDelete] Rimozione identificativo inatteso:',
                cleanupError,
              );
              return { restored, incomplete: true, retryable: true };
            }
            return { restored, incomplete: true, retryable: true };
          }
          restored += 1;
        } catch (error: unknown) {
          console.error('[persistCategoryDelete] Reinserimento dopo eliminazione parziale:', error);
          return { restored, incomplete: true, retryable: false };
        }
      }
      return { restored, incomplete: false, retryable: false };
    },
    [addItem, deleteItem],
  );

  const persistCategoryDelete = useCallback(
    async (suitcaseId: string, suitcase: Suitcase, target: CategoryDeleteSnapshot['target']) => {
      const operationKey = categoryProgressKey(suitcaseId, target.id);
      if (categoryBusyRef.current.has(operationKey)) {
        throw new PartialCategoryWriteError(
          'Un’altra operazione su questa categoria è ancora in corso.',
        );
      }
      categoryBusyRef.current.add(operationKey);
      try {
        const updates = computeCategoryDeleteUpdates(suitcase, target);
        const removedItems = getItemsRemovedByCategoryDelete(suitcase, target);

        if (isDraftWorkspaceId(suitcaseId)) {
          await updateSuitcase(suitcaseId, updates);
          return;
        }

        const persistedItems = removedItems.filter(
          (item) => item.id && !isEphemeralItemId(item.id) && !item.id.startsWith('temp-'),
        );
        const recoveryKey = categoryProgressKey(suitcaseId, target.id);
        const rememberRecovery = (
          pending: SuitcaseItem[],
          restored: number,
          incomplete: boolean,
          retryable = false,
        ) => {
          const blocksRetry = incomplete && !retryable;
          const unverified = blocksRetry ? pending[restored] : undefined;
          const remaining = pending.slice(restored + (blocksRetry ? 1 : 0));
          if (unverified) {
            const blocked = unverifiedRecoveryRef.current.get(recoveryKey) ?? [];
            unverifiedRecoveryRef.current.set(recoveryKey, [...blocked, unverified]);
          }
          if (remaining.length > 0) pendingRecoveryRef.current.set(recoveryKey, remaining);
          else pendingRecoveryRef.current.delete(recoveryKey);
        };
        const pendingRecovery = pendingRecoveryRef.current.get(recoveryKey);
        const blockedRecovery = unverifiedRecoveryRef.current.get(recoveryKey) ?? [];
        if ((pendingRecovery && pendingRecovery.length > 0) || blockedRecovery.length > 0) {
          if (pendingRecovery && pendingRecovery.length > 0) {
            const recovery = await reinsertCategoryItems(suitcaseId, pendingRecovery);
            rememberRecovery(
              pendingRecovery,
              recovery.restored,
              recovery.incomplete,
              recovery.retryable,
            );
            const stillPending = pendingRecoveryRef.current.get(recoveryKey);
            if (stillPending && stillPending.length > 0) {
              throw new PartialCategoryWriteError(
                'Recupero ancora incompleto. Un nuovo tentativo reinserisce solo gli oggetti non ancora confermati e non ripete un esito non verificabile.',
              );
            }
          }
          const stillBlocked = unverifiedRecoveryRef.current.get(recoveryKey) ?? [];
          if (stillBlocked.length > 0) {
            throw new PartialCategoryWriteError(
              'Il recupero confermato è concluso. Almeno un reinserimento resta non verificabile e non viene ripetuto. L’eliminazione non è stata ripetuta.',
            );
          }
          throw new PartialCategoryWriteError(
            'Gli oggetti dell’eliminazione interrotta sono stati reinseriti. L’eliminazione non è stata ripetuta.',
          );
        }
        const recoverPartialDelete = async (
          removedCount: number,
          metadataOutcome: 'not_attempted' | 'rejected',
        ): Promise<never> => {
          const pending = persistedItems.slice(0, removedCount);
          const recovery = await reinsertCategoryItems(suitcaseId, pending);
          rememberRecovery(pending, recovery.restored, recovery.incomplete, recovery.retryable);
          const metadataNote =
            metadataOutcome === 'rejected'
              ? ' Il rifiuto dell’aggiornamento dei metadati non dimostra che la scrittura non sia stata applicata.'
              : '';
          const fidelityNote =
            ' L’identificativo originale, se non è effimero, viaggia nel contratto di aggiunta e viene verificato sulla risposta.';
          if (!recovery.incomplete) {
            throw new PartialCategoryWriteError(
              `Eliminazione non confermata. Gli oggetti rimossi sono stati reinseriti.${fidelityNote}${metadataNote}`,
            );
          }
          if (recovery.restored > 0 || recovery.retryable) {
            throw new PartialCategoryWriteError(
              recovery.restored > 0
                ? `Eliminazione interrotta. Solo una parte degli oggetti rimossi è stata reinserita. Un nuovo tentativo completa solo quelli mancanti.${fidelityNote}${metadataNote}`
                : `Eliminazione interrotta. Gli oggetti rimossi non sono stati reinseriti. Un nuovo tentativo completa solo quelli mancanti.${fidelityNote}${metadataNote}`,
            );
          }
          throw new PartialCategoryWriteError(
            `Eliminazione interrotta. Gli oggetti rimossi non sono stati reinseriti. Un esito non verificabile non viene ripetuto.${metadataNote}`,
          );
        };
        const uncertainItemId = uncertainDeleteRef.current.get(recoveryKey);
        if (uncertainItemId) {
          throw new PartialCategoryWriteError(
            'Un’eliminazione ha un esito non verificabile e non viene ripetuta. Le eliminazioni già confermate non vengono ripetute e gli oggetti non ancora elaborati restano invariati.',
          );
        }
        let removedCount = 0;
        for (const item of persistedItems) {
          try {
            await deleteItem(item.id);
            removedCount += 1;
          } catch (error: unknown) {
            console.error('[persistCategoryDelete] Eliminazione oggetto:', error);
            uncertainDeleteRef.current.set(recoveryKey, item.id);
            if (removedCount === 0) {
              throw new PartialCategoryWriteError(
                'Eliminazione non verificata: la richiesta è fallita e non è possibile stabilire se l’oggetto è stato rimosso. Lo stesso oggetto non viene eliminato di nuovo e gli oggetti successivi non sono stati eliminati.',
              );
            }
            return recoverPartialDelete(removedCount, 'not_attempted');
          }
        }
        uncertainDeleteRef.current.delete(recoveryKey);

        const metadataUpdates: Partial<Suitcase> = {};
        if (updates.custom_categories !== undefined) {
          metadataUpdates.custom_categories = updates.custom_categories;
        }
        if (updates.ui_state !== undefined) {
          metadataUpdates.ui_state = updates.ui_state;
        }
        if (Object.keys(metadataUpdates).length > 0) {
          try {
            await updateSuitcase(suitcaseId, metadataUpdates);
          } catch (error: unknown) {
            console.error('[persistCategoryDelete] Aggiornamento categoria:', error);
            if (removedCount === 0) throw error;
            return recoverPartialDelete(removedCount, 'rejected');
          }
        }
        if (onSuitcaseLocalUpdate) {
          const localPatch: Partial<Suitcase> = {};
          if (updates.suitcase_items !== undefined) {
            localPatch.suitcase_items = updates.suitcase_items;
          }
          if (updates.custom_categories !== undefined) {
            localPatch.custom_categories = updates.custom_categories;
          }
          if (updates.ui_state !== undefined) localPatch.ui_state = updates.ui_state;
          if (Object.keys(localPatch).length > 0) {
            onSuitcaseLocalUpdate(suitcaseId, localPatch);
          }
          if (updates.suitcase_items === undefined && removedItems.length > 0) {
            console.error(
              '[persistCategoryDelete] Gli oggetti rimossi non sono presenti nel patch locale.',
            );
          }
        }
      } finally {
        categoryBusyRef.current.delete(operationKey);
      }
    },
    [deleteItem, onSuitcaseLocalUpdate, reinsertCategoryItems, updateSuitcase],
  );

  const persistCategoryRestore = useCallback(
    async (suitcaseId: string, snapshot: CategoryDeleteSnapshot) => {
      const operationKey = categoryProgressKey(suitcaseId, snapshot.target.id);
      if (categoryBusyRef.current.has(operationKey)) {
        throw new PartialCategoryWriteError(
          'Un’altra operazione su questa categoria è ancora in corso.',
        );
      }
      categoryBusyRef.current.add(operationKey);
      try {
        const updates = computeCategoryRestoreUpdates(snapshot);
        const removedItems = snapshot.previousItems.filter(
          (item) => item.category === snapshot.target.name,
        );

        if (isDraftWorkspaceId(suitcaseId)) {
          await updateSuitcase(suitcaseId, updates);
          return;
        }

        if (uncertainRestoreMetadataRef.current.has(operationKey)) {
          throw new PartialCategoryWriteError(
            'L’aggiornamento dei metadati precedente non è verificabile e non viene ripetuto. Gli oggetti non sono stati reinseriti.',
          );
        }

        try {
          await updateSuitcase(suitcaseId, {
            custom_categories: updates.custom_categories,
            ui_state: updates.ui_state,
          });
        } catch (error: unknown) {
          uncertainRestoreMetadataRef.current.add(operationKey);
          console.error('[persistCategoryRestore] Aggiornamento metadati:', error);
          throw new PartialCategoryWriteError(
            'Aggiornamento dei metadati non verificato: la richiesta è fallita e gli oggetti non sono stati reinseriti. Non è dimostrato che i metadati siano rimasti invariati.',
          );
        }

        const restoreKey = snapshotProgressKey(suitcaseId, snapshot);
        const completed = restoredIndexesRef.current.get(restoreKey) ?? new Set<number>();
        const unverified = unverifiedRestoreRef.current.get(restoreKey) ?? new Set<number>();
        let restoredCount = completed.size;
        const fidelityNote =
          ' L’identificativo originale, se non è effimero, è inviato nel contratto di aggiunta e verificato sulla risposta.';
        const markUnverified = (index: number) => {
          unverified.add(index);
          unverifiedRestoreRef.current.set(restoreKey, unverified);
        };

        for (let index = 0; index < removedItems.length; index += 1) {
          const cleanupKey = extraRowKey(restoreKey, index);
          const pendingExtraId = pendingExtraRowRef.current.get(cleanupKey);
          if (pendingExtraId) {
            try {
              await deleteItem(pendingExtraId);
            } catch (cleanupError: unknown) {
              console.error(
                '[persistCategoryRestore] Pulizia della riga aggiuntiva non verificata:',
                cleanupError,
              );
              markUnverified(index);
              continue;
            }
            pendingExtraRowRef.current.delete(cleanupKey);
            unverified.delete(index);
            if (unverified.size === 0) unverifiedRestoreRef.current.delete(restoreKey);
            else unverifiedRestoreRef.current.set(restoreKey, unverified);
          }
          if (completed.has(index) || unverified.has(index)) continue;
          const item = removedItems[index];
          if (!item) continue;
          const keepsId =
            Boolean(item.id) && !isEphemeralItemId(item.id) && !item.id.startsWith('temp-');
          try {
            const added = await addItem(
              suitcaseId,
              item.name,
              item.category,
              toAddItemMetadata(item),
            );
            if (!added || (keepsId && added.id !== item.id)) {
              if (added && keepsId && added.id !== item.id) {
                try {
                  await deleteItem(added.id);
                } catch (cleanupError: unknown) {
                  pendingExtraRowRef.current.set(cleanupKey, added.id);
                  console.error(
                    '[persistCategoryRestore] Rimozione identificativo inatteso:',
                    cleanupError,
                  );
                  markUnverified(index);
                  continue;
                }
                continue;
              }
              markUnverified(index);
              continue;
            }
            completed.add(index);
            restoredIndexesRef.current.set(restoreKey, completed);
            restoredCount += 1;
          } catch (error: unknown) {
            console.error('[persistCategoryRestore] Reinserimento oggetto:', error);
            markUnverified(index);
          }
        }

        if (unverified.size === 0 && completed.size === removedItems.length) {
          restoredIndexesRef.current.delete(restoreKey);
          unverifiedRestoreRef.current.delete(restoreKey);
          return;
        }
        restoredIndexesRef.current.set(restoreKey, completed);
        throw new PartialCategoryWriteError(
          unverified.size > 0
            ? `I metadati della categoria sono stati richiesti. ${restoredCount} oggetti risultano reinseriti; ${unverified.size} hanno un esito non verificabile e non vengono scritti di nuovo.${fidelityNote}`
            : `I metadati della categoria sono stati richiesti, ma solo ${restoredCount} oggetti risultano reinseriti. Un nuovo tentativo completa soltanto i mancanti.${fidelityNote}`,
        );
      } finally {
        categoryBusyRef.current.delete(operationKey);
      }
    },
    [addItem, deleteItem, updateSuitcase],
  );

  const handleDeleteCategoryConfirmed = useCallback(
    async (target: CategoryDeleteModalTarget) => {
      const suitcaseId = target.suitcaseId ?? activeTabId;
      if (!suitcaseId) return;
      const suitcase = getSuitcaseById?.(suitcaseId);
      if (!suitcase) return;

      const snapshot = createCategoryDeleteSnapshot(suitcase, target);

      try {
        if (onDocumentDirty) {
          if (!onSuitcaseLocalUpdate) {
            showToast(
              'Eliminazione non applicata',
              'Il salvataggio differito non può aggiornare la valigia.',
              'destructive',
            );
            return;
          }
          onSuitcaseLocalUpdate(suitcaseId, computeCategoryDeleteUpdates(suitcase, target));
          const notifyCategory = (title: string, description: string) => {
            if (!onDocumentDirty) return false;
            try {
              onDocumentDirty();
              return true;
            } catch (dirtyError: unknown) {
              console.error(
                '[handleDeleteCategoryConfirmed] Notifica della categoria locale:',
                dirtyError,
              );
              showToast(title, description, 'destructive');
              return false;
            }
          };
          const action = createUndoAction<CategoryDeleteSnapshot & { suitcaseId: string }>({
            id: `category-${target.id}`,
            payload: { ...snapshot, suitcaseId },
            label: target.name,
            inverse: async (payload) => {
              if (!onSuitcaseLocalUpdate) {
                throw new Error(
                  'Ripristino non applicato: l’aggiornamento locale della valigia non è disponibile.',
                );
              }
              onSuitcaseLocalUpdate(suitcaseId, computeCategoryRestoreUpdates(payload));
              if (
                !notifyCategory(
                  'Categoria ripristinata in locale',
                  'Il ripristino è nella valigia, ma il salvataggio differito non è stato registrato. Non è stato ripetuto.',
                )
              ) {
                throw new Error(
                  'La modifica è nello stato locale, ma il salvataggio differito non è stato registrato.',
                );
              }
              showToast(`Categoria ripristinata: ${payload.target.name}`, undefined, 'success');
            },
            apply: async (payload) => {
              const currentSuitcase = getSuitcaseById?.(suitcaseId);
              if (!currentSuitcase || !onSuitcaseLocalUpdate) {
                throw new Error(
                  'Eliminazione non applicata: la valigia attesa o l’aggiornamento locale non è disponibile.',
                );
              }
              onSuitcaseLocalUpdate(
                suitcaseId,
                computeCategoryDeleteUpdates(currentSuitcase, payload.target),
              );
              if (
                !notifyCategory(
                  'Categoria eliminata in locale',
                  'L’eliminazione è nella valigia, ma il salvataggio differito non è stato registrato. Non è stata ripetuta.',
                )
              ) {
                throw new Error(
                  'La modifica è nello stato locale, ma il salvataggio differito non è stato registrato.',
                );
              }
              showToast(`Categoria eliminata: ${payload.target.name}`, undefined, 'destructive');
            },
          });
          if (
            !notifyCategory(
              'Categoria eliminata in locale',
              'La categoria è stata aggiornata nella valigia, ma il salvataggio differito non è stato registrato. L’eliminazione non è stata ripetuta.',
            )
          ) {
            pushAction(action);
            return;
          }
          pushAction(action);
          showToast(
            `Categoria eliminata: ${target.name}`,
            target.itemCount > 0
              ? `${target.itemCount} oggett${target.itemCount === 1 ? 'o rimosso' : 'i rimossi'}.`
              : undefined,
            'destructive',
          );
          return;
        }

        await persistCategoryDelete(suitcaseId, suitcase, target);
        let listUpdated = true;
        try {
          await refreshUserSuitcases();
        } catch (refreshError: unknown) {
          listUpdated = false;
          console.error(
            '[handleDeleteCategoryConfirmed] Elenco dopo l’eliminazione:',
            refreshError,
          );
        }

        const action = createUndoAction<CategoryDeleteSnapshot & { suitcaseId: string }>({
          id: `category-${target.id}`,
          payload: { ...snapshot, suitcaseId },
          label: target.name,
          inverse: async (payload) => {
            await persistCategoryRestore(suitcaseId, payload);
            try {
              await refreshUserSuitcases();
            } catch (refreshError: unknown) {
              console.error(
                '[handleDeleteCategoryConfirmed] Elenco dopo il ripristino:',
                refreshError,
              );
            }
            showToast(`Categoria ripristinata: ${payload.target.name}`, undefined, 'success');
          },
          apply: async (payload) => {
            const currentSuitcase = getSuitcaseById?.(suitcaseId);
            if (!currentSuitcase) return;
            await persistCategoryDelete(suitcaseId, currentSuitcase, payload.target);
            try {
              await refreshUserSuitcases();
            } catch (refreshError: unknown) {
              console.error(
                '[handleDeleteCategoryConfirmed] Elenco dopo l’eliminazione:',
                refreshError,
              );
            }
            showToast(`Categoria eliminata: ${payload.target.name}`, undefined, 'destructive');
          },
        });

        pushAction(action);
        showToast(
          `Categoria eliminata: ${target.name}`,
          listUpdated
            ? target.itemCount > 0
              ? `${target.itemCount} oggett${target.itemCount === 1 ? 'o rimosso' : 'i rimossi'}.`
              : undefined
            : 'La categoria è stata eliminata, ma l’elenco non è stato aggiornato.',
          'destructive',
        );
      } catch (err) {
        console.error('Delete category failed:', err);
        try {
          assertUserSuitcasesReady(await fetchUserSuitcases());
        } catch (refreshError: unknown) {
          console.error(
            '[useSuitcaseItemActions] Aggiornamento elenco dopo l’errore sulla categoria:',
            refreshError,
          );
        }
        showToast(
          'Eliminazione non riuscita',
          err instanceof PartialCategoryWriteError
            ? err.message
            : 'Non è stato possibile eliminare la categoria. Riprova.',
          'destructive',
        );
        throw err;
      }
    },
    [
      activeTabId,
      fetchUserSuitcases,
      refreshUserSuitcases,
      getSuitcaseById,
      persistCategoryDelete,
      persistCategoryRestore,
      pushAction,
      showToast,
      onDocumentDirty,
      onSuitcaseLocalUpdate,
    ],
  );

  return { handleDeleteCategoryConfirmed };
}
