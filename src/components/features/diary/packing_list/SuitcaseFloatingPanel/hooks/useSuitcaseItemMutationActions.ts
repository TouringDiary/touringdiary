import { useCallback, useRef } from 'react';
import { ensureUiStateForPersist } from '@/domain/packing/categorySetup';
import {
  appendItemToDisplayOrder,
  cloneItemDisplayOrder,
  getItemDisplayOrder,
  isSameItemDisplayOrder,
  moveItemBetweenCategoriesInOrder,
  removeItemFromDisplayOrder,
  swapItemsInCategoryOrder,
} from '@/domain/packing/itemDisplayOrder';
import { getCategoryId, normalizeCategoryName } from '@/domain/packing/packingCategories';
import { assertUserSuitcasesReady } from '@/hooks/suitcase/useUserSuitcases';
import type { UndoAction } from '@/hooks/useUndoStack';
import type {
  AddSuitcaseItemMetadata,
  UpdateSuitcaseItemDto,
} from '@/services/suitcase/suitcaseItemsService';
import { removeRejectionByNameAsync } from '@/services/suitcase/suitcaseRejectionsService';
import type { Suitcase, SuitcaseItem } from '@/types/suitcase';
import { isDraftWorkspaceId, removeDraftLocalRejectionByName } from '@/utils/guestSuitcaseHelper';
import { randomUUID } from '@/utils/runtimeId';
import { isEphemeralItemId } from '@/utils/runtimeItemId';
import {
  createUndoAction,
  type ItemActionsProps,
  isPersistableQuantity,
  type PendingBlacklistRestoreRef,
  pendingNameRejectionKey,
  toAddItemMetadata,
  useRefreshUserSuitcases,
} from './suitcaseItemActionUtils';

/**
 * Factory per item aggiunti in locale nel flusso document-save (editor valigia).
 *
 * Invariante di dominio: l'id restituito deve sempre essere effimero
 * (`isEphemeralItemId(id) === true`), così `syncSuitcaseItemsDiff` tratta
 * l'item come INSERT e non come UPDATE su una riga DB inesistente.
 *
 * Un id persistente (UUID DB) passato in metadata.id verrebbe rigenerato:
 * preservarlo qui romperebbe il diff (ramo UPDATE senza baseline → nessun insert).
 */
function createRuntimeSuitcaseItem(
  suitcaseId: string,
  name: string,
  category: string,
  metadata: AddSuitcaseItemMetadata = {},
): SuitcaseItem {
  const itemId =
    metadata.id && isEphemeralItemId(metadata.id) ? metadata.id : `draft-item-${randomUUID()}`;
  const item: SuitcaseItem = {
    id: itemId,
    suitcase_id: suitcaseId,
    name,
    category: normalizeCategoryName(category),
    is_checked: metadata.is_checked === undefined ? false : metadata.is_checked,
    is_ai_suggestion: metadata.is_ai_suggestion === undefined ? false : metadata.is_ai_suggestion,
    quantity: metadata.quantity === undefined ? 1 : metadata.quantity,
    accepted_from_ai: metadata.accepted_from_ai === undefined ? false : metadata.accepted_from_ai,
  };
  if (metadata.ai_suggestion_context !== undefined) {
    item.ai_suggestion_context = metadata.ai_suggestion_context;
  }
  if (metadata.suggested_at !== undefined) {
    item.suggested_at = metadata.suggested_at;
  }
  if (metadata.affiliate_tags !== undefined) {
    item.affiliate_tags = metadata.affiliate_tags;
  }
  if (metadata.poi_triggers !== undefined) {
    item.poi_triggers = metadata.poi_triggers;
  }
  return item;
}

const LOCAL_UPDATE_NOT_REGISTERED =
  'La modifica è nello stato locale, ma il salvataggio differito non è stato registrato.';

const isPayloadRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * `handleStateSync` aggiorna `suitcase_items` solo se la valigia è già nello stato
 * e non restituisce l'esito. Per is_checked, quantity e accepted_from_ai la modifica
 * locale passa da `onSuitcaseLocalUpdate`, così il salvataggio differito parte
 * soltanto dopo l'aggiornamento del modello.
 */
function itemsAfterLocalFieldUpdate(
  suitcase: Suitcase,
  action: UndoAction,
  inverse = false,
): SuitcaseItem[] | null {
  if (action.type !== 'update' || !isPayloadRecord(action.payload)) return null;
  const field = action.payload.field;
  const newValue = action.payload.newValue;
  const directedValue =
    field === 'accepted_from_ai' && inverse ? action.payload.previousValue : newValue;
  const items = suitcase.suitcase_items ?? [];
  const index = items.findIndex((item) => item.id === action.id);
  const current = items[index];
  if (!current || typeof field !== 'string') return null;
  const next: SuitcaseItem = { ...current };
  if (field === 'is_checked') {
    if (typeof newValue !== 'boolean' && newValue !== null) return null;
    next.is_checked = newValue;
  } else if (field === 'quantity') {
    if (newValue !== null && !isPersistableQuantity(newValue)) return null;
    next.quantity = newValue;
  } else if (field === 'accepted_from_ai') {
    if (typeof directedValue !== 'boolean') return null;
    next.accepted_from_ai = directedValue;
    const extraSource = inverse ? action.payload.inverseExtraUpdates : action.payload.extraUpdates;
    if (extraSource !== undefined) {
      if (!isPayloadRecord(extraSource)) return null;
      if (Object.hasOwn(extraSource, 'is_ai_suggestion')) {
        const suggestion = extraSource.is_ai_suggestion;
        if (typeof suggestion !== 'boolean' && suggestion !== null) return null;
        next.is_ai_suggestion = suggestion;
      }
    }
  } else {
    return null;
  }
  return items.map((item, itemIndex) => (itemIndex === index ? next : item));
}

const PRESENT_UPDATE_KEYS = [
  'is_checked',
  'is_ai_suggestion',
  'quantity',
  'name',
  'category',
  'accepted_from_ai',
  'affiliate_tags',
  'poi_triggers',
] as const satisfies readonly (keyof UpdateSuitcaseItemDto)[];

function countPresentUpdates(updates: UpdateSuitcaseItemDto): number {
  return PRESENT_UPDATE_KEYS.reduce(
    (count, key) => (updates[key] !== undefined ? count + 1 : count),
    0,
  );
}

function itemWithPresentUpdates(
  item: SuitcaseItem,
  updates: UpdateSuitcaseItemDto,
  nextCategory: string | undefined,
): SuitcaseItem {
  const next: SuitcaseItem = { ...item };
  if (updates.is_checked !== undefined) next.is_checked = updates.is_checked;
  if (updates.is_ai_suggestion !== undefined) next.is_ai_suggestion = updates.is_ai_suggestion;
  if (updates.quantity !== undefined) next.quantity = updates.quantity;
  if (updates.name !== undefined) next.name = updates.name;
  if (nextCategory !== undefined) next.category = nextCategory;
  if (updates.accepted_from_ai !== undefined) next.accepted_from_ai = updates.accepted_from_ai;
  if (updates.affiliate_tags !== undefined) next.affiliate_tags = updates.affiliate_tags;
  if (updates.poi_triggers !== undefined) next.poi_triggers = updates.poi_triggers;
  return next;
}

function withItemDisplayOrderUiState(
  suitcase: Suitcase,
  itemDisplayOrder: ReturnType<typeof getItemDisplayOrder>,
) {
  return ensureUiStateForPersist({
    ...suitcase,
    ui_state: {
      ...suitcase.ui_state,
      hidden_category_ids: suitcase.ui_state?.hidden_category_ids ?? [],
      item_display_order: itemDisplayOrder,
    },
  });
}

const documentRejectionKey = (suitcaseId: string, itemId: string) => `${suitcaseId}\0${itemId}`;

export function useSuitcaseItemMutationActions({
  activeTabId,
  updateItem,
  deleteItem,
  rejectItem,
  addItem,
  updateSuitcase,
  getActiveSuitcase,
  getSuitcaseById,
  handleStateSync,
  pushAction,
  fetchUserSuitcases,
  showToast,
  fetchBlacklist,
  triggerBlacklistFlash,
  checkDuplicateItem,
  onDocumentDirty,
  onSuitcaseLocalUpdate,
  pendingBlacklistRestoreRef,
}: ItemActionsProps & { pendingBlacklistRestoreRef: PendingBlacklistRestoreRef }) {
  const refreshUserSuitcases = useRefreshUserSuitcases(fetchUserSuitcases);
  const confirmedDocumentRejectionRef = useRef(new Set<string>());

  const applyDocumentMutation = useCallback(
    async (action: UndoAction, persistFn?: () => Promise<void>) => {
      if (onDocumentDirty) {
        const suitcase = activeTabId ? getActiveSuitcase() : undefined;
        if (!onSuitcaseLocalUpdate || !suitcase || suitcase.id !== activeTabId) {
          throw new Error(
            'Salvataggio differito senza aggiornamento locale: la modifica non è stata applicata.',
          );
        }
        const nextItems = itemsAfterLocalFieldUpdate(suitcase, action);
        if (!nextItems) {
          throw new Error(
            'La modifica non è stata applicata allo stato locale e il salvataggio differito non è stato notificato.',
          );
        }
        onSuitcaseLocalUpdate(suitcase.id, { suitcase_items: nextItems });
        try {
          onDocumentDirty();
        } catch (dirtyError: unknown) {
          console.error(
            '[applyDocumentMutation] Notifica dopo l’aggiornamento locale:',
            dirtyError,
          );
          pushAction(action);
          throw new Error(LOCAL_UPDATE_NOT_REGISTERED);
        }
        pushAction(action);
        return;
      }
      if (persistFn) await persistFn();
      handleStateSync(action, false, activeTabId);
      try {
        await refreshUserSuitcases();
      } catch (refreshError: unknown) {
        console.error(
          '[applyDocumentMutation] Aggiornamento elenco dopo la scrittura:',
          refreshError,
        );
      }
      pushAction(action);
    },
    [
      activeTabId,
      refreshUserSuitcases,
      handleStateSync,
      onDocumentDirty,
      onSuitcaseLocalUpdate,
      getActiveSuitcase,
      pushAction,
    ],
  );

  const persistItemDisplayOrder = useCallback(
    async (suitcase: Suitcase, itemDisplayOrder: ReturnType<typeof getItemDisplayOrder>) => {
      const mergedUiState = withItemDisplayOrderUiState(suitcase, itemDisplayOrder);
      if (onDocumentDirty) {
        if (!onSuitcaseLocalUpdate) {
          throw new Error(
            'Salvataggio differito senza aggiornamento locale: l’ordine non è stato scritto.',
          );
        }
        onSuitcaseLocalUpdate(suitcase.id, { ui_state: mergedUiState });
        return;
      }
      await updateSuitcase(suitcase.id, { ui_state: mergedUiState });
    },
    [onDocumentDirty, onSuitcaseLocalUpdate, updateSuitcase],
  );

  const handleUpdateItemConfirmed = useCallback(
    async (itemId: string, updates: UpdateSuitcaseItemDto, currentItem: SuitcaseItem) => {
      try {
        if (countPresentUpdates(updates) > 1) {
          if (
            updates.quantity !== undefined &&
            updates.quantity !== null &&
            !isPersistableQuantity(updates.quantity)
          ) {
            showToast(
              'Quantità non valida',
              'La quantità deve essere un numero finito maggiore di zero.',
              'destructive',
            );
            return;
          }

          const suitcase = getActiveSuitcase();
          let categoryChanged = false;
          let previousCategory = normalizeCategoryName(currentItem.category);
          let nextCategory = previousCategory;
          let previousItemDisplayOrder: ReturnType<typeof getItemDisplayOrder> | undefined;
          let nextItemDisplayOrder: ReturnType<typeof getItemDisplayOrder> | undefined;
          if (updates.category !== undefined) {
            nextCategory = normalizeCategoryName(updates.category);
            previousCategory = normalizeCategoryName(currentItem.category);
            categoryChanged = nextCategory !== previousCategory;
          }
          if (categoryChanged) {
            if (!suitcase || !activeTabId) return;
            const nextName = updates.name !== undefined ? updates.name : currentItem.name;
            if (checkDuplicateItem(itemId, nextName, nextCategory, activeTabId, false)) {
              showToast(
                `"${nextName}" è già presente in ${nextCategory}`,
                undefined,
                'destructive',
              );
              return;
            }
            previousItemDisplayOrder = cloneItemDisplayOrder(getItemDisplayOrder(suitcase));
            const destinationCategoryId = getCategoryId(nextCategory, suitcase.custom_categories);
            nextItemDisplayOrder = moveItemBetweenCategoriesInOrder(
              previousItemDisplayOrder,
              getCategoryId(previousCategory, suitcase.custom_categories),
              destinationCategoryId,
              currentItem.name,
            );
            if (updates.name !== undefined && updates.name !== currentItem.name) {
              nextItemDisplayOrder = appendItemToDisplayOrder(
                removeItemFromDisplayOrder(
                  nextItemDisplayOrder,
                  destinationCategoryId,
                  currentItem.name,
                ),
                destinationCategoryId,
                updates.name,
              );
            }
          }

          const patched = itemWithPresentUpdates(
            currentItem,
            updates,
            categoryChanged ? nextCategory : undefined,
          );
          const structural: Array<'is_checked' | 'quantity' | 'accepted_from_ai' | 'category'> = [];
          if (updates.is_checked !== undefined) structural.push('is_checked');
          if (updates.quantity !== undefined) structural.push('quantity');
          if (updates.accepted_from_ai !== undefined) structural.push('accepted_from_ai');
          if (categoryChanged) structural.push('category');
          const primary = structural.length === 1 ? structural[0] : undefined;
          const extraUpdates: UpdateSuitcaseItemDto = {};
          const inverseExtraUpdates: UpdateSuitcaseItemDto = {};
          let extrasRestorable = primary !== undefined;
          if (updates.is_ai_suggestion !== undefined) {
            if (
              typeof currentItem.is_ai_suggestion !== 'boolean' &&
              currentItem.is_ai_suggestion !== null
            ) {
              extrasRestorable = false;
            } else {
              extraUpdates.is_ai_suggestion = updates.is_ai_suggestion;
              inverseExtraUpdates.is_ai_suggestion = currentItem.is_ai_suggestion;
            }
          }
          if (updates.name !== undefined) {
            extraUpdates.name = updates.name;
            inverseExtraUpdates.name = currentItem.name;
          }
          if (updates.affiliate_tags !== undefined) {
            if (currentItem.affiliate_tags === undefined) extrasRestorable = false;
            else {
              extraUpdates.affiliate_tags = updates.affiliate_tags;
              inverseExtraUpdates.affiliate_tags = currentItem.affiliate_tags;
            }
          }
          if (updates.poi_triggers !== undefined) {
            if (currentItem.poi_triggers === undefined) extrasRestorable = false;
            else {
              extraUpdates.poi_triggers = updates.poi_triggers;
              inverseExtraUpdates.poi_triggers = currentItem.poi_triggers;
            }
          }
          const hasExtras = Object.keys(extraUpdates).length > 0;
          let previousValue: string | number | boolean | null | undefined;
          let newValue: string | number | boolean | null | undefined;
          if (primary === 'is_checked') {
            if (
              currentItem.is_checked === undefined ||
              (currentItem.is_checked !== null && typeof currentItem.is_checked !== 'boolean') ||
              (updates.is_checked !== null && typeof updates.is_checked !== 'boolean')
            ) {
              extrasRestorable = false;
            } else {
              previousValue = currentItem.is_checked;
              newValue = updates.is_checked;
            }
          } else if (primary === 'quantity') {
            const previousQuantity = currentItem.quantity;
            const nextQuantity = updates.quantity;
            if (
              previousQuantity === undefined ||
              nextQuantity === undefined ||
              (previousQuantity !== null && !isPersistableQuantity(previousQuantity)) ||
              (nextQuantity !== null && !isPersistableQuantity(nextQuantity))
            ) {
              extrasRestorable = false;
            } else {
              previousValue = previousQuantity;
              newValue = nextQuantity;
            }
          } else if (primary === 'accepted_from_ai') {
            if (
              typeof currentItem.accepted_from_ai !== 'boolean' ||
              typeof updates.accepted_from_ai !== 'boolean'
            ) {
              extrasRestorable = false;
            } else {
              previousValue = currentItem.accepted_from_ai;
              newValue = updates.accepted_from_ai;
            }
          } else if (primary === 'category') {
            previousValue = previousCategory;
            newValue = nextCategory;
          }
          const action =
            extrasRestorable && primary && previousValue !== undefined && newValue !== undefined
              ? createUndoAction({
                  id: itemId,
                  type: 'update',
                  payload: {
                    field: primary,
                    previousValue,
                    newValue,
                    ...(hasExtras ? { extraUpdates, inverseExtraUpdates } : {}),
                    ...(primary === 'category' && previousItemDisplayOrder && nextItemDisplayOrder
                      ? { previousItemDisplayOrder, newItemDisplayOrder: nextItemDisplayOrder }
                      : {}),
                    ...(suitcase ? { suitcaseId: suitcase.id } : {}),
                  },
                  label: currentItem.name,
                })
              : null;

          const writeLocalItems = () => {
            if (!onSuitcaseLocalUpdate || !suitcase) return false;
            const sourceItems = suitcase.suitcase_items ?? [];
            if (!sourceItems.some((item) => item.id === itemId)) return false;
            onSuitcaseLocalUpdate(suitcase.id, {
              suitcase_items: sourceItems.map((item) => (item.id === itemId ? patched : item)),
              ...(categoryChanged && nextItemDisplayOrder
                ? { ui_state: withItemDisplayOrderUiState(suitcase, nextItemDisplayOrder) }
                : {}),
            });
            return true;
          };

          if (onDocumentDirty) {
            if (!suitcase || suitcase.id !== activeTabId || !writeLocalItems()) {
              showToast(
                'Aggiornamento non applicato',
                'Il salvataggio differito non può aggiornare la valigia.',
                'destructive',
              );
              return;
            }
            try {
              onDocumentDirty();
            } catch (dirtyError: unknown) {
              console.error(
                '[handleUpdateItemConfirmed] Notifica dopo l’aggiornamento locale:',
                dirtyError,
              );
              if (action) pushAction(action);
              showToast(
                'Aggiornamento applicato in locale',
                'La modifica è nella valigia, ma il salvataggio differito non è stato registrato.',
                'destructive',
              );
              return;
            }
            if (action) pushAction(action);
            return;
          }

          await updateItem(itemId, updates);
          if (categoryChanged && suitcase && nextItemDisplayOrder) {
            try {
              await persistItemDisplayOrder(suitcase, nextItemDisplayOrder);
            } catch (orderError: unknown) {
              console.error(
                '[handleUpdateItemConfirmed] Ordine dopo l’aggiornamento multiplo:',
                orderError,
              );
              let listUpdated = true;
              try {
                await refreshUserSuitcases();
              } catch (refreshError: unknown) {
                listUpdated = false;
                console.error(
                  '[handleUpdateItemConfirmed] Elenco dopo l’ordine non salvato:',
                  refreshError,
                );
              }
              if (!listUpdated && onSuitcaseLocalUpdate) {
                const sourceItems = suitcase.suitcase_items ?? [];
                if (sourceItems.some((item) => item.id === itemId)) {
                  onSuitcaseLocalUpdate(suitcase.id, {
                    suitcase_items: sourceItems.map((item) =>
                      item.id === itemId ? patched : item,
                    ),
                  });
                }
              }
              if (action && isPayloadRecord(action.payload)) {
                const itemPayload: Record<string, unknown> = {};
                for (const [key, value] of Object.entries(action.payload)) {
                  if (key === 'previousItemDisplayOrder' || key === 'newItemDisplayOrder') continue;
                  itemPayload[key] = value;
                }
                pushAction({ ...action, payload: itemPayload });
              } else if (action) {
                pushAction(action);
              }
              showToast(
                'Aggiornamento incompleto',
                listUpdated
                  ? 'I campi dell’oggetto sono stati aggiornati. L’ordine non è stato salvato.'
                  : 'I campi dell’oggetto sono stati aggiornati. L’ordine non è stato salvato e l’elenco non è stato riallineato dal server.',
                'destructive',
              );
              return;
            }
          }
          let listUpdated = true;
          try {
            await refreshUserSuitcases();
          } catch (refreshError: unknown) {
            listUpdated = false;
            console.error(
              '[handleUpdateItemConfirmed] Elenco dopo l’aggiornamento multiplo:',
              refreshError,
            );
          }
          if (!listUpdated) writeLocalItems();
          if (action) pushAction(action);
          if (categoryChanged) {
            showToast(
              `${currentItem.name} spostato in ${nextCategory}.`,
              listUpdated
                ? undefined
                : 'Lo spostamento è stato salvato, ma l’elenco non è stato aggiornato.',
              'success',
            );
          }
          return;
        }
        if (updates.is_checked !== undefined) {
          const nextChecked = updates.is_checked;
          const previousChecked = currentItem.is_checked;
          const checkedPatch = { is_checked: nextChecked };
          if (previousChecked === undefined) {
            if (onDocumentDirty) {
              const suitcase = getActiveSuitcase();
              const sourceItems = suitcase?.suitcase_items ?? [];
              if (
                !onSuitcaseLocalUpdate ||
                !suitcase ||
                suitcase.id !== activeTabId ||
                !sourceItems.some((item) => item.id === itemId)
              ) {
                showToast(
                  'Aggiornamento non applicato',
                  'Il salvataggio differito non può aggiornare la valigia.',
                  'destructive',
                );
                return;
              }
              onSuitcaseLocalUpdate(suitcase.id, {
                suitcase_items: sourceItems.map((item) =>
                  item.id === itemId ? { ...item, ...checkedPatch } : item,
                ),
              });
              try {
                onDocumentDirty();
              } catch (dirtyError: unknown) {
                console.error(
                  '[handleUpdateItemConfirmed] Notifica dopo lo stato locale:',
                  dirtyError,
                );
                showToast(
                  'Aggiornamento applicato in locale',
                  'La modifica è nella valigia, ma il salvataggio differito non è stato registrato. Non è stata ripetuta.',
                  'destructive',
                );
              }
              return;
            }
            await updateItem(itemId, checkedPatch);
            try {
              await refreshUserSuitcases();
            } catch (refreshError: unknown) {
              console.error(
                '[handleUpdateItemConfirmed] Elenco dopo lo stato senza Undo:',
                refreshError,
              );
            }
            return;
          }
          const action = createUndoAction({
            id: itemId,
            type: 'update',
            payload: {
              field: 'is_checked',
              previousValue: previousChecked,
              newValue: nextChecked,
              ...(activeTabId ? { suitcaseId: activeTabId } : {}),
            },
            label: currentItem.name,
          });

          await applyDocumentMutation(action, () => updateItem(itemId, checkedPatch));
        } else if (updates.quantity !== undefined) {
          if (updates.quantity !== null && !isPersistableQuantity(updates.quantity)) {
            showToast(
              'Quantità non valida',
              'La quantità deve essere un numero finito maggiore di zero.',
              'destructive',
            );
            return;
          }
          const nextQuantity = updates.quantity;
          const previousQuantity = currentItem.quantity;
          const quantityPatch = { quantity: nextQuantity };
          if (previousQuantity === undefined) {
            if (onDocumentDirty) {
              const suitcase = getActiveSuitcase();
              const sourceItems = suitcase?.suitcase_items ?? [];
              if (
                !onSuitcaseLocalUpdate ||
                !suitcase ||
                suitcase.id !== activeTabId ||
                !sourceItems.some((item) => item.id === itemId)
              ) {
                showToast(
                  'Aggiornamento non applicato',
                  'Il salvataggio differito non può aggiornare la valigia.',
                  'destructive',
                );
                return;
              }
              onSuitcaseLocalUpdate(suitcase.id, {
                suitcase_items: sourceItems.map((item) =>
                  item.id === itemId ? { ...item, ...quantityPatch } : item,
                ),
              });
              try {
                onDocumentDirty();
              } catch (dirtyError: unknown) {
                console.error(
                  '[handleUpdateItemConfirmed] Notifica dopo la quantità locale:',
                  dirtyError,
                );
                showToast(
                  'Aggiornamento applicato in locale',
                  'La modifica è nella valigia, ma il salvataggio differito non è stato registrato. Non è stata ripetuta.',
                  'destructive',
                );
              }
              return;
            }
            await updateItem(itemId, quantityPatch);
            try {
              await refreshUserSuitcases();
            } catch (refreshError: unknown) {
              console.error(
                '[handleUpdateItemConfirmed] Elenco dopo la quantità senza Undo:',
                refreshError,
              );
            }
            return;
          }
          const action = createUndoAction({
            id: itemId,
            type: 'update',
            payload: {
              field: 'quantity',
              previousValue: previousQuantity,
              newValue: nextQuantity,
              ...(activeTabId ? { suitcaseId: activeTabId } : {}),
            },
            label: currentItem.name,
          });

          await applyDocumentMutation(action, () => updateItem(itemId, quantityPatch));
        } else if (updates.accepted_from_ai === true) {
          const previousAccepted = currentItem.accepted_from_ai;
          const previousSuggestion = currentItem.is_ai_suggestion;
          if (
            typeof previousAccepted !== 'boolean' ||
            (typeof previousSuggestion !== 'boolean' && previousSuggestion !== null)
          ) {
            if (onDocumentDirty) {
              const suitcase = getActiveSuitcase();
              const sourceItems = suitcase?.suitcase_items ?? [];
              if (
                !onSuitcaseLocalUpdate ||
                !suitcase ||
                suitcase.id !== activeTabId ||
                !sourceItems.some((item) => item.id === itemId)
              ) {
                showToast(
                  'Aggiornamento non applicato',
                  'Il salvataggio differito non può aggiornare la valigia.',
                  'destructive',
                );
                return;
              }
              onSuitcaseLocalUpdate(suitcase.id, {
                suitcase_items: sourceItems.map((item) =>
                  item.id === itemId
                    ? { ...item, accepted_from_ai: true, is_ai_suggestion: false }
                    : item,
                ),
              });
              try {
                onDocumentDirty();
              } catch (dirtyError: unknown) {
                console.error(
                  '[handleUpdateItemConfirmed] Notifica dopo l’accettazione senza Undo:',
                  dirtyError,
                );
                showToast(
                  'Aggiornamento applicato in locale',
                  'La modifica è nella valigia, ma il salvataggio differito non è stato registrato. Non è stata ripetuta.',
                  'destructive',
                );
              }
              return;
            }
            await updateItem(itemId, updates);
            try {
              await refreshUserSuitcases();
            } catch (refreshError: unknown) {
              console.error(
                '[handleUpdateItemConfirmed] Elenco dopo l’accettazione senza Undo:',
                refreshError,
              );
            }
            showToast('Oggetto aggiunto', "L'oggetto è stato aggiunto alla valigia.", 'success');
            return;
          }
          const acceptancePayload = {
            field: 'accepted_from_ai',
            previousValue: previousAccepted,
            newValue: true,
            extraUpdates: { is_ai_suggestion: false },
            inverseExtraUpdates: { is_ai_suggestion: previousSuggestion },
            ...(activeTabId ? { suitcaseId: activeTabId } : {}),
          };
          const applyAcceptedDirection = async (payload: unknown, inverse: boolean) => {
            const suitcase = activeTabId ? getActiveSuitcase() : undefined;
            if (
              !onDocumentDirty ||
              !onSuitcaseLocalUpdate ||
              !suitcase ||
              suitcase.id !== activeTabId
            ) {
              throw new Error(
                'Salvataggio differito senza aggiornamento locale: la modifica non è stata applicata.',
              );
            }
            const nextItems = itemsAfterLocalFieldUpdate(
              suitcase,
              { id: itemId, type: 'update', payload },
              inverse,
            );
            if (!nextItems) {
              throw new Error(
                'La modifica non è stata applicata allo stato locale e il salvataggio differito non è stato notificato.',
              );
            }
            onSuitcaseLocalUpdate(suitcase.id, { suitcase_items: nextItems });
            try {
              onDocumentDirty();
            } catch (dirtyError: unknown) {
              console.error(
                '[handleUpdateItemConfirmed] Notifica dopo l’accettazione locale:',
                dirtyError,
              );
              throw new Error(LOCAL_UPDATE_NOT_REGISTERED);
            }
          };
          const action = createUndoAction({
            id: itemId,
            type: 'update',
            payload: acceptancePayload,
            label: currentItem.name,
            ...(onDocumentDirty
              ? {
                  inverse: async (payload: unknown) => {
                    await applyAcceptedDirection(payload, true);
                  },
                  apply: async (payload: unknown) => {
                    await applyAcceptedDirection(payload, false);
                  },
                }
              : {}),
          });
          await applyDocumentMutation(action, () => updateItem(itemId, updates));
          if (!onDocumentDirty) {
            showToast('Oggetto aggiunto', "L'oggetto è stato aggiunto alla valigia.", 'success');
          }
        } else if (updates.category !== undefined) {
          const newCategory = normalizeCategoryName(updates.category);
          const previousCategory = normalizeCategoryName(currentItem.category);
          if (newCategory === previousCategory) return;

          const suitcase = getActiveSuitcase();
          if (!suitcase || !activeTabId) return;

          const isDuplicate = checkDuplicateItem(
            itemId,
            currentItem.name,
            newCategory,
            activeTabId,
            false,
          );
          if (isDuplicate) {
            showToast(
              `"${currentItem.name}" è già presente in ${newCategory}`,
              undefined,
              'destructive',
            );
            return;
          }

          const sourceCategoryId = getCategoryId(previousCategory, suitcase.custom_categories);
          const destCategoryId = getCategoryId(newCategory, suitcase.custom_categories);
          const previousItemDisplayOrder = cloneItemDisplayOrder(getItemDisplayOrder(suitcase));
          const newItemDisplayOrder = moveItemBetweenCategoriesInOrder(
            previousItemDisplayOrder,
            sourceCategoryId,
            destCategoryId,
            currentItem.name,
          );

          const action = createUndoAction({
            id: itemId,
            type: 'update',
            payload: {
              field: 'category',
              previousValue: previousCategory,
              newValue: newCategory,
              previousItemDisplayOrder,
              newItemDisplayOrder,
              suitcaseId: suitcase.id,
            },
            label: currentItem.name,
          });

          if (onDocumentDirty) {
            if (!onSuitcaseLocalUpdate || suitcase.id !== activeTabId) {
              showToast(
                'Spostamento non applicato',
                'Il salvataggio differito non può aggiornare la valigia.',
                'destructive',
              );
              return;
            }
            const sourceItems = suitcase.suitcase_items ?? [];
            if (!sourceItems.some((item) => item.id === itemId)) {
              showToast(
                'Spostamento non applicato',
                'L’oggetto non è più nella valigia. Categoria e ordine non sono stati modificati.',
                'destructive',
              );
              return;
            }
            const nextItems = sourceItems.map((item) =>
              item.id === itemId ? { ...item, category: newCategory } : item,
            );
            onSuitcaseLocalUpdate(suitcase.id, {
              suitcase_items: nextItems,
              ui_state: withItemDisplayOrderUiState(suitcase, newItemDisplayOrder),
            });
            let deferredRegistered = true;
            try {
              onDocumentDirty();
            } catch (dirtyError: unknown) {
              deferredRegistered = false;
              console.error(
                '[handleUpdateItemConfirmed] Notifica dopo lo spostamento locale:',
                dirtyError,
              );
            }
            pushAction(action);
            showToast(
              deferredRegistered
                ? `${currentItem.name} spostato in ${newCategory}.`
                : 'Spostamento applicato',
              deferredRegistered
                ? undefined
                : 'La categoria e l’ordine sono nella valigia, ma il salvataggio differito non è stato registrato.',
              deferredRegistered ? 'success' : 'destructive',
            );
            return;
          }

          await updateItem(itemId, { category: newCategory });
          try {
            await persistItemDisplayOrder(suitcase, newItemDisplayOrder);
          } catch (orderError: unknown) {
            console.error(
              '[handleUpdateItemConfirmed] Ordine dopo il cambio categoria:',
              orderError,
            );
            let listSynced = false;
            try {
              assertUserSuitcasesReady(await fetchUserSuitcases());
              listSynced = true;
            } catch (refreshError: unknown) {
              console.error(
                '[handleUpdateItemConfirmed] Elenco dopo lo spostamento incompleto:',
                refreshError,
              );
            }
            if (!listSynced) {
              handleStateSync(
                {
                  ...action,
                  payload: {
                    field: 'category',
                    previousValue: previousCategory,
                    newValue: newCategory,
                  },
                },
                false,
                suitcase.id,
              );
            }
            showToast(
              'Spostamento incompleto',
              'La categoria è stata aggiornata, ma l’ordine non è stato salvato. Riprova.',
              'destructive',
            );
            return;
          }
          let listUpdated = true;
          try {
            await refreshUserSuitcases();
          } catch (refreshError: unknown) {
            listUpdated = false;
            console.error(
              '[handleUpdateItemConfirmed] Elenco dopo il cambio categoria:',
              refreshError,
            );
          }
          handleStateSync(action, false, activeTabId);
          pushAction(action);
          showToast(
            `${currentItem.name} spostato in ${newCategory}.`,
            listUpdated
              ? undefined
              : 'Lo spostamento è stato salvato, ma l’elenco non è stato aggiornato.',
            'success',
          );
        } else if (onDocumentDirty) {
          const suitcase = getActiveSuitcase();
          if (!onSuitcaseLocalUpdate || !suitcase || suitcase.id !== activeTabId) {
            showToast(
              'Aggiornamento non applicato',
              'Il salvataggio differito non può aggiornare la valigia.',
              'destructive',
            );
            return;
          }
          const sourceItems = suitcase.suitcase_items ?? [];
          if (!sourceItems.some((item) => item.id === itemId)) {
            showToast(
              'Aggiornamento non applicato',
              'L’oggetto non è più nella valigia. Nessun campo è stato modificato.',
              'destructive',
            );
            return;
          }
          onSuitcaseLocalUpdate(suitcase.id, {
            suitcase_items: sourceItems.map((item) =>
              item.id === itemId ? itemWithPresentUpdates(item, updates, undefined) : item,
            ),
          });
          try {
            onDocumentDirty();
          } catch (dirtyError: unknown) {
            console.error(
              '[handleUpdateItemConfirmed] Notifica dopo l’aggiornamento locale:',
              dirtyError,
            );
            showToast(
              'Aggiornamento applicato in locale',
              'La modifica è nella valigia, ma il salvataggio differito non è stato registrato. Non è stata ripetuta.',
              'destructive',
            );
            return;
          }
        } else {
          await updateItem(itemId, updates);
          await refreshUserSuitcases();
        }
      } catch (err) {
        console.error('Update failed:', err);
        const localAlreadyApplied =
          err instanceof Error && err.message === LOCAL_UPDATE_NOT_REGISTERED;
        if (!localAlreadyApplied) {
          try {
            assertUserSuitcasesReady(await fetchUserSuitcases());
          } catch (refreshError: unknown) {
            console.error(
              '[useSuitcaseItemActions] Aggiornamento elenco dopo l’errore:',
              refreshError,
            );
          }
        }
        throw err;
      }
    },
    [
      activeTabId,
      updateItem,
      handleStateSync,
      pushAction,
      fetchUserSuitcases,
      refreshUserSuitcases,
      showToast,
      checkDuplicateItem,
      getActiveSuitcase,
      persistItemDisplayOrder,
      onDocumentDirty,
      onSuitcaseLocalUpdate,
      applyDocumentMutation,
    ],
  );

  const handleDeleteItemConfirmed = useCallback(
    async (itemToDelete: SuitcaseItem) => {
      const suitcaseId = activeTabId;
      if (!suitcaseId) return;
      try {
        const id = itemToDelete.id;
        const suitcase = getActiveSuitcase();

        const action = createUndoAction<SuitcaseItem>({
          id,
          type: 'delete',
          payload: { ...itemToDelete },
          label: itemToDelete.name,
          ...(itemToDelete.is_ai_suggestion
            ? {
                inverse: async (payload) => {
                  const pendingKey = pendingNameRejectionKey(suitcaseId, payload.name);
                  if (!onDocumentDirty) {
                    const pending = pendingBlacklistRestoreRef.current.get(pendingKey);
                    const restored =
                      pending && pending.suitcaseId === suitcaseId
                        ? pending.item
                        : await addItem(
                            suitcaseId,
                            payload.name,
                            payload.category,
                            toAddItemMetadata(payload),
                          );
                    if (!restored) {
                      throw new Error('Il suggerimento non è stato ripristinato.');
                    }
                    try {
                      if (isDraftWorkspaceId(suitcaseId)) {
                        removeDraftLocalRejectionByName(suitcaseId, payload.name);
                      } else {
                        await removeRejectionByNameAsync(suitcaseId, payload.name);
                      }
                    } catch (rejectionError: unknown) {
                      pendingBlacklistRestoreRef.current.set(pendingKey, {
                        suitcaseId,
                        item: restored,
                      });
                      throw rejectionError;
                    }
                    pendingBlacklistRestoreRef.current.delete(pendingKey);
                  } else if (isDraftWorkspaceId(suitcaseId)) {
                    removeDraftLocalRejectionByName(suitcaseId, payload.name);
                  } else {
                    await removeRejectionByNameAsync(suitcaseId, payload.name);
                  }
                  handleStateSync(action, true, suitcaseId);
                  if (fetchBlacklist) {
                    try {
                      await fetchBlacklist({ force: true });
                    } catch (refreshError: unknown) {
                      console.error(
                        '[handleDeleteItemConfirmed] Aggiornamento rifiuti dopo il ripristino:',
                        refreshError,
                      );
                    }
                  }
                  confirmedDocumentRejectionRef.current.delete(
                    documentRejectionKey(suitcaseId, payload.id),
                  );
                  showToast(`Suggerimento ripristinato: ${payload.name}`, undefined, 'success');
                },
                apply: async (payload) => {
                  const rejectionKeyForItem = documentRejectionKey(suitcaseId, payload.id);
                  if (!confirmedDocumentRejectionRef.current.has(rejectionKeyForItem)) {
                    await rejectItem(suitcaseId, payload);
                    confirmedDocumentRejectionRef.current.add(rejectionKeyForItem);
                  }
                  handleStateSync(action, false, suitcaseId);
                  if (fetchBlacklist) {
                    try {
                      await fetchBlacklist({ force: true });
                    } catch (refreshError: unknown) {
                      console.error(
                        '[handleDeleteItemConfirmed] Aggiornamento rifiuti dopo il rifiuto:',
                        refreshError,
                      );
                    }
                  }
                  showToast(`Suggerimento rimosso: ${payload.name}`, undefined, 'destructive');
                },
              }
            : {}),
        });

        if (onDocumentDirty) {
          if (!onSuitcaseLocalUpdate || !suitcase || suitcase.id !== suitcaseId) {
            showToast(
              'Rimozione non applicata',
              'Il salvataggio differito non può aggiornare la valigia.',
              'destructive',
            );
            return;
          }
          const rejectionKeyForItem = documentRejectionKey(suitcaseId, itemToDelete.id);
          let rejectionApplied = confirmedDocumentRejectionRef.current.has(rejectionKeyForItem);
          if (itemToDelete.is_ai_suggestion && !rejectionApplied) {
            await rejectItem(suitcaseId, itemToDelete);
            confirmedDocumentRejectionRef.current.add(rejectionKeyForItem);
            rejectionApplied = true;
          }
          const categoryId = getCategoryId(itemToDelete.category, suitcase.custom_categories);
          const nextOrder = removeItemFromDisplayOrder(
            getItemDisplayOrder(suitcase),
            categoryId,
            itemToDelete.name,
          );
          try {
            onSuitcaseLocalUpdate(suitcase.id, {
              ui_state: withItemDisplayOrderUiState(suitcase, nextOrder),
            });
          } catch (localError: unknown) {
            console.error(
              '[handleDeleteItemConfirmed] Aggiornamento locale dopo la rimozione:',
              localError,
            );
            pushAction(action);
            showToast(
              rejectionApplied ? 'Rifiuto registrato' : 'Rimozione non completata',
              rejectionApplied
                ? 'Il suggerimento è stato rifiutato e non viene rifiutato di nuovo. L’oggetto è ancora nella valigia.'
                : 'L’aggiornamento locale non è stato completato. L’oggetto è ancora nella valigia.',
              'destructive',
            );
            return;
          }
          try {
            handleStateSync(action, false, suitcaseId);
          } catch (syncError: unknown) {
            console.error(
              '[handleDeleteItemConfirmed] Allineamento locale dopo la rimozione:',
              syncError,
            );
            pushAction(action);
            showToast(
              rejectionApplied ? 'Rifiuto registrato' : 'Rimozione non completata',
              rejectionApplied
                ? 'Il suggerimento è stato rifiutato e non viene rifiutato di nuovo. La rimozione dalla valigia non è completata.'
                : 'La rimozione dalla valigia non è completata.',
              'destructive',
            );
            return;
          }
          try {
            onDocumentDirty();
          } catch (dirtyError: unknown) {
            console.error(
              '[handleDeleteItemConfirmed] Notifica dopo l’aggiornamento locale:',
              dirtyError,
            );
            pushAction(action);
            showToast(
              rejectionApplied ? 'Rifiuto registrato' : 'Rimozione applicata in locale',
              'La modifica è nello stato locale, ma il salvataggio differito non è stato registrato. Non è stata ripetuta.',
              'destructive',
            );
            return;
          }
          pushAction(action);
          if (itemToDelete.is_ai_suggestion) {
            if (fetchBlacklist) {
              try {
                await fetchBlacklist({ force: true });
              } catch (refreshError: unknown) {
                console.error(
                  '[handleDeleteItemConfirmed] Aggiornamento rifiuti dopo la rejection:',
                  refreshError,
                );
              }
            }
            if (triggerBlacklistFlash) triggerBlacklistFlash();
            showToast(
              'Oggetto spostato nei rifiutati',
              "L'oggetto non verrà più suggerito per questa valigia.",
              'success',
            );
          }
          return;
        }

        if (itemToDelete.is_ai_suggestion) {
          await rejectItem(suitcaseId, itemToDelete);
        } else {
          await deleteItem(id);
        }

        let orderPersisted = true;
        if (suitcase && suitcase.id === suitcaseId) {
          const categoryId = getCategoryId(itemToDelete.category, suitcase.custom_categories);
          const nextOrder = removeItemFromDisplayOrder(
            getItemDisplayOrder(suitcase),
            categoryId,
            itemToDelete.name,
          );
          try {
            await persistItemDisplayOrder(suitcase, nextOrder);
          } catch (orderError: unknown) {
            orderPersisted = false;
            console.error('[handleDeleteItemConfirmed] Ordine dopo la rimozione:', orderError);
          }
        } else if (suitcase) {
          orderPersisted = false;
        }

        try {
          await refreshUserSuitcases();
        } catch (refreshError: unknown) {
          console.error(
            '[handleDeleteItemConfirmed] Aggiornamento elenco dopo la rimozione:',
            refreshError,
          );
        }

        handleStateSync(action, false, suitcaseId);
        pushAction(action);

        if (!orderPersisted) {
          showToast(
            'Rimozione incompleta',
            'L’oggetto non è più nella valigia, ma la sua posizione nell’ordine non è stata aggiornata. L’annullamento resta disponibile.',
            'destructive',
          );
          return;
        }

        if (itemToDelete.is_ai_suggestion) {
          if (fetchBlacklist) {
            try {
              await fetchBlacklist({ force: true });
            } catch (refreshError: unknown) {
              console.error(
                '[handleDeleteItemConfirmed] Aggiornamento rifiuti dopo la rejection:',
                refreshError,
              );
            }
          }
          if (triggerBlacklistFlash) triggerBlacklistFlash();
          showToast(
            'Oggetto spostato nei rifiutati',
            "L'oggetto non verrà più suggerito per questa valigia.",
            'success',
          );
        }
      } catch (err) {
        console.error('Delete failed:', err);
        try {
          assertUserSuitcasesReady(await fetchUserSuitcases());
        } catch (refreshError: unknown) {
          console.error(
            '[useSuitcaseItemActions] Aggiornamento elenco dopo l’errore:',
            refreshError,
          );
        }
        throw err;
      }
    },
    [
      activeTabId,
      deleteItem,
      rejectItem,
      addItem,
      pendingBlacklistRestoreRef,
      handleStateSync,
      pushAction,
      fetchUserSuitcases,
      refreshUserSuitcases,
      fetchBlacklist,
      showToast,
      getActiveSuitcase,
      persistItemDisplayOrder,
      triggerBlacklistFlash,
      onDocumentDirty,
      onSuitcaseLocalUpdate,
    ],
  );

  const handleAddItemConfirmed = useCallback(
    async (
      suitcaseId: string,
      name: string,
      category: string,
      metadata?: AddSuitcaseItemMetadata,
    ) => {
      try {
        const suitcase = getSuitcaseById?.(suitcaseId);
        const orderSuitcase = suitcase?.id === suitcaseId ? suitcase : undefined;

        if (onDocumentDirty) {
          if (!onSuitcaseLocalUpdate || !orderSuitcase) {
            showToast(
              'Oggetto non aggiunto',
              'Il salvataggio differito non può aggiornare la valigia. L’oggetto non è stato aggiunto.',
              'destructive',
            );
            return undefined;
          }
          const res = createRuntimeSuitcaseItem(suitcaseId, name, category, metadata);
          const action = createUndoAction<SuitcaseItem>({
            id: res.id,
            type: 'add',
            payload: { ...res },
            label: name,
          });
          const categoryId = getCategoryId(category, orderSuitcase.custom_categories);
          const nextOrder = appendItemToDisplayOrder(
            getItemDisplayOrder(orderSuitcase),
            categoryId,
            name,
          );
          onSuitcaseLocalUpdate(suitcaseId, {
            suitcase_items: [...(orderSuitcase.suitcase_items ?? []), res],
            ui_state: withItemDisplayOrderUiState(orderSuitcase, nextOrder),
          });
          try {
            onDocumentDirty();
          } catch (dirtyError: unknown) {
            console.error('[handleAddItemConfirmed] Notifica dopo l’aggiunta locale:', dirtyError);
            pushAction(action);
            showToast(
              'Oggetto aggiunto in locale',
              'L’oggetto è nella valigia, ma il salvataggio differito non è stato registrato. Non è stato aggiunto una seconda volta.',
              'destructive',
            );
            return res;
          }
          pushAction(action);
          return res;
        }

        const res = await addItem(suitcaseId, name, category, metadata);
        if (res) {
          let orderSaved = true;
          if (orderSuitcase) {
            const categoryId = getCategoryId(category, orderSuitcase.custom_categories);
            const nextOrder = appendItemToDisplayOrder(
              getItemDisplayOrder(orderSuitcase),
              categoryId,
              name,
            );
            try {
              await persistItemDisplayOrder(
                {
                  ...orderSuitcase,
                  suitcase_items: [...(orderSuitcase.suitcase_items ?? []), res],
                },
                nextOrder,
              );
            } catch (orderError: unknown) {
              orderSaved = false;
              console.error('[handleAddItemConfirmed] Ordine dopo l’aggiunta:', orderError);
            }
          }

          let listUpdated = true;
          try {
            await refreshUserSuitcases();
          } catch (refreshError: unknown) {
            listUpdated = false;
            console.error('[handleAddItemConfirmed] Elenco dopo l’aggiunta:', refreshError);
          }

          const action = createUndoAction<SuitcaseItem>({
            id: res.id,
            type: 'add',
            payload: { ...res },
            label: name,
          });

          try {
            handleStateSync(action, false, suitcaseId);
          } catch (syncError: unknown) {
            console.error('[handleAddItemConfirmed] Vista dopo l’aggiunta:', syncError);
            pushAction(action);
            showToast(
              'Oggetto aggiunto',
              orderSaved
                ? 'L’oggetto è stato aggiunto, ma la vista non è stata allineata.'
                : 'L’oggetto è stato aggiunto, ma il suo ordine non è stato salvato e la vista non è stata allineata.',
              'destructive',
            );
            return res;
          }
          pushAction(action);
          if (!orderSaved) {
            showToast(
              'Oggetto aggiunto',
              listUpdated
                ? 'L’oggetto è stato aggiunto, ma il suo ordine non è stato salvato.'
                : 'L’oggetto è stato aggiunto, ma il suo ordine non è stato salvato e l’elenco non è stato aggiornato.',
              'destructive',
            );
          } else if (!listUpdated) {
            showToast(
              'Oggetto aggiunto',
              'L’oggetto è stato aggiunto, ma l’elenco non è stato aggiornato.',
              'success',
            );
          }
          return res;
        }
      } catch (err) {
        console.error('Add item failed:', err);
        try {
          assertUserSuitcasesReady(await fetchUserSuitcases());
        } catch (refreshError: unknown) {
          console.error(
            '[useSuitcaseItemActions] Aggiornamento elenco dopo l’errore:',
            refreshError,
          );
        }
        throw err;
      }
    },
    [
      addItem,
      handleStateSync,
      pushAction,
      fetchUserSuitcases,
      refreshUserSuitcases,
      getSuitcaseById,
      persistItemDisplayOrder,
      onDocumentDirty,
      onSuitcaseLocalUpdate,
      showToast,
    ],
  );

  const handleSwapItemsInCategory = useCallback(
    async (
      categoryId: string,
      draggedName: string,
      targetName: string,
      visibleNamesInOrder: string[],
    ) => {
      const suitcase = getActiveSuitcase();
      if (!suitcase || !activeTabId) return;

      const previousOrder = cloneItemDisplayOrder(getItemDisplayOrder(suitcase));
      const nextOrder = swapItemsInCategoryOrder(
        previousOrder,
        categoryId,
        draggedName,
        targetName,
        visibleNamesInOrder,
      );

      if (isSameItemDisplayOrder(previousOrder, nextOrder)) return;

      if (onDocumentDirty) {
        if (!onSuitcaseLocalUpdate) {
          showToast(
            'Ordine non aggiornato',
            'Il salvataggio differito non può aggiornare la valigia. L’ordine non è stato modificato.',
            'destructive',
          );
          return;
        }
        onSuitcaseLocalUpdate(suitcase.id, {
          ui_state: withItemDisplayOrderUiState(suitcase, nextOrder),
        });
        const restoreOrder = (order: ReturnType<typeof getItemDisplayOrder>): boolean => {
          const current = getActiveSuitcase();
          if (!onSuitcaseLocalUpdate || !current || current.id !== suitcase.id) return false;
          onSuitcaseLocalUpdate(current.id, {
            ui_state: withItemDisplayOrderUiState(current, order),
          });
          return true;
        };
        const notifyOrder = (title: string): boolean => {
          if (!onDocumentDirty) return false;
          try {
            onDocumentDirty();
            return true;
          } catch (dirtyError: unknown) {
            console.error('[handleSwapItemsInCategory] Notifica dell’ordine locale:', dirtyError);
            showToast(
              title,
              'L’ordine è nella valigia, ma il salvataggio differito non è stato registrato. Non è stato modificato una seconda volta.',
              'destructive',
            );
            return false;
          }
        };
        const orderAction = createUndoAction({
          id: `order-${suitcase.id}-${categoryId}`,
          type: 'update',
          payload: { suitcaseId: suitcase.id },
          label: 'Ordine oggetti',
          inverse: async () => {
            if (!restoreOrder(previousOrder)) {
              throw new Error('La valigia attiva non corrisponde all’ordine da ripristinare.');
            }
            if (!notifyOrder('Ordine ripristinato in locale')) {
              throw new Error(LOCAL_UPDATE_NOT_REGISTERED);
            }
            showToast('Ordine ripristinato', undefined, 'success');
          },
          apply: async () => {
            if (!restoreOrder(nextOrder)) {
              throw new Error('La valigia attiva non corrisponde all’ordine da aggiornare.');
            }
            if (!notifyOrder('Ordine applicato in locale')) {
              throw new Error(LOCAL_UPDATE_NOT_REGISTERED);
            }
            showToast('Ordine aggiornato', undefined, 'success');
          },
        });
        try {
          onDocumentDirty();
        } catch (dirtyError: unknown) {
          console.error(
            '[handleSwapItemsInCategory] Notifica dopo il riordino locale:',
            dirtyError,
          );
          pushAction(orderAction);
          showToast(
            'Ordine applicato in locale',
            'L’ordine è nella valigia, ma il salvataggio differito non è stato registrato. Non è stato modificato una seconda volta.',
            'destructive',
          );
          return;
        }
        pushAction(orderAction);
        return;
      }

      await persistItemDisplayOrder(suitcase, nextOrder);
      try {
        await refreshUserSuitcases();
      } catch (refreshError: unknown) {
        console.error('[handleSwapItemsInCategory] Elenco dopo il riordino:', refreshError);
        showToast(
          'Ordine aggiornato',
          'L’ordine è stato salvato, ma l’elenco non è stato aggiornato.',
          'success',
        );
      }
    },
    [
      activeTabId,
      refreshUserSuitcases,
      getActiveSuitcase,
      onDocumentDirty,
      onSuitcaseLocalUpdate,
      persistItemDisplayOrder,
      pushAction,
      showToast,
    ],
  );

  return {
    handleUpdateItemConfirmed,
    handleDeleteItemConfirmed,
    handleAddItemConfirmed,
    handleSwapItemsInCategory,
  };
}
