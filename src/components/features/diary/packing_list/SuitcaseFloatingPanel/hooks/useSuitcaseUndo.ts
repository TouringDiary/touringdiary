import { useCallback, useEffect, useRef } from 'react';
import { ensureUiStateForPersist } from '@/domain/packing/categorySetup';
import { useFocusMode } from '@/focus';
import { workspaceOwnsKeyboardShortcuts } from '@/focus/focusModeRegistry';
import {
  assertUserSuitcasesReady,
  type UserSuitcasesRead,
} from '@/hooks/suitcase/useUserSuitcases';
import type { UndoAction } from '@/hooks/useUndoStack';
import type {
  AddSuitcaseItemMetadata,
  UpdateSuitcaseItemDto,
} from '@/services/suitcase/suitcaseItemsService';
import type { Suitcase, SuitcaseItem } from '@/types/suitcase';

import type { ToastVariant } from '@/types/toast';
import type { SuitcasePanelViewMode } from '../types/panelViewMode';

const UNDO_UPDATE_FIELDS = ['category', 'is_checked', 'quantity', 'accepted_from_ai'] as const;
type UndoUpdateField = (typeof UNDO_UPDATE_FIELDS)[number];

const isUndoUpdateField = (field: string): field is UndoUpdateField =>
  UNDO_UPDATE_FIELDS.some((f) => f === field);

const isPersistableQuantity = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const undoValueMatchesField = (
  field: UndoUpdateField,
  value: unknown,
): value is string | boolean | number | null => {
  switch (field) {
    case 'category':
      return typeof value === 'string';
    case 'is_checked':
      return typeof value === 'boolean' || value === null;
    case 'accepted_from_ai':
      return typeof value === 'boolean';
    case 'quantity':
      return value === null || isPersistableQuantity(value);
    default: {
      const unreachable: never = field;
      return unreachable;
    }
  }
};

const buildUndoItemUpdate = (
  field: UndoUpdateField,
  val: string | boolean | number | null,
  extra?: UpdateSuitcaseItemDto,
): UpdateSuitcaseItemDto | null => {
  if (!extraAgreesWithField(field, val, extra)) return null;
  if (extraSetsOtherStructuralField(field, extra)) return null;
  const base: UpdateSuitcaseItemDto = extra ? { ...extra } : {};
  switch (field) {
    case 'category':
      return typeof val === 'string' ? { ...base, category: val } : base;
    case 'is_checked':
      return typeof val === 'boolean' || val === null ? { ...base, is_checked: val } : base;
    case 'quantity':
      return val === null || isPersistableQuantity(val) ? { ...base, quantity: val } : base;
    case 'accepted_from_ai':
      return typeof val === 'boolean' ? { ...base, accepted_from_ai: val } : base;
    default: {
      const _exhaustive: never = field;
      return _exhaustive;
    }
  }
};

/** Payload undo valigia: campi strutturali + eventuale SuitcaseItem su add/delete. */
export type SuitcaseUndoPayload = Partial<SuitcaseItem> & {
  previousItemDisplayOrder?: Record<string, string[]>;
  newItemDisplayOrder?: Record<string, string[]>;
  previousValue?: string | boolean | number | null;
  newValue?: string | boolean | number | null;
  suitcaseId?: string;
  inverseExtraUpdates?: UpdateSuitcaseItemDto;
  extraUpdates?: UpdateSuitcaseItemDto;
  field?: string;
  setter?: (val: unknown) => void;
  category?: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readUndoScalar = (
  value: unknown,
): string | boolean | number | null | undefined | 'invalid' => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return 'invalid';
};

const readDenseStringArray = (value: unknown): string[] | null => {
  if (!Array.isArray(value)) return null;
  const list: string[] = [];
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index)) return null;
    const entry: unknown = value[index];
    if (typeof entry !== 'string') return null;
    list.push(entry);
  }
  return list;
};

const readDisplayOrder = (value: unknown): Record<string, string[]> | undefined | null => {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return null;
  const order: Record<string, string[]> = {};
  for (const [key, entry] of Object.entries(value)) {
    const names = readDenseStringArray(entry);
    if (!names) return null;
    order[key] = names;
  }
  return order;
};

const readOptionalStringList = (value: unknown): string[] | null | undefined | 'invalid' => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const list = readDenseStringArray(value);
  if (!list) return 'invalid';
  return list;
};

const readUndoPayload = (value: unknown): SuitcaseUndoPayload | null => {
  if (!isRecord(value)) return null;
  const previousOrder = readDisplayOrder(value.previousItemDisplayOrder);
  const nextOrder = readDisplayOrder(value.newItemDisplayOrder);
  const previousValue = readUndoScalar(value.previousValue);
  const newValue = readUndoScalar(value.newValue);
  const affiliateTags = readOptionalStringList(value.affiliate_tags);
  const poiTriggers = readOptionalStringList(value.poi_triggers);
  if (
    previousOrder === null ||
    nextOrder === null ||
    previousValue === 'invalid' ||
    newValue === 'invalid' ||
    affiliateTags === 'invalid' ||
    poiTriggers === 'invalid'
  ) {
    return null;
  }
  if (value.field !== undefined && typeof value.field !== 'string') return null;
  if (value.category !== undefined && typeof value.category !== 'string') return null;
  if (value.name !== undefined && typeof value.name !== 'string') return null;
  if (value.suitcaseId !== undefined && typeof value.suitcaseId !== 'string') return null;
  if (value.suitcase_id !== undefined && typeof value.suitcase_id !== 'string') return null;
  if (value.setter !== undefined && typeof value.setter !== 'function') return null;
  const payload: SuitcaseUndoPayload = {};
  if (typeof value.field === 'string') payload.field = value.field;
  if (typeof value.category === 'string') payload.category = value.category;
  if (typeof value.name === 'string') payload.name = value.name;
  if (typeof value.suitcaseId === 'string') payload.suitcaseId = value.suitcaseId;
  else if (typeof value.suitcase_id === 'string') payload.suitcaseId = value.suitcase_id;
  if (previousValue !== undefined) payload.previousValue = previousValue;
  if (newValue !== undefined) payload.newValue = newValue;
  if (previousOrder) payload.previousItemDisplayOrder = previousOrder;
  if (nextOrder) payload.newItemDisplayOrder = nextOrder;
  if (affiliateTags !== undefined) payload.affiliate_tags = affiliateTags;
  if (poiTriggers !== undefined) payload.poi_triggers = poiTriggers;
  if (typeof value.is_checked === 'boolean' || value.is_checked === null) {
    payload.is_checked = value.is_checked;
  } else if (value.is_checked !== undefined) return null;
  if (typeof value.is_ai_suggestion === 'boolean' || value.is_ai_suggestion === null) {
    payload.is_ai_suggestion = value.is_ai_suggestion;
  } else if (value.is_ai_suggestion !== undefined) return null;
  if (value.quantity === null || isPersistableQuantity(value.quantity)) {
    payload.quantity = value.quantity;
  } else if (value.quantity !== undefined) return null;
  if (typeof value.ai_suggestion_context === 'string' || value.ai_suggestion_context === null) {
    payload.ai_suggestion_context = value.ai_suggestion_context;
  } else if (value.ai_suggestion_context !== undefined) return null;
  if (typeof value.suggested_at === 'string' || value.suggested_at === null) {
    payload.suggested_at = value.suggested_at;
  } else if (value.suggested_at !== undefined) return null;
  if (typeof value.accepted_from_ai === 'boolean') {
    payload.accepted_from_ai = value.accepted_from_ai;
  } else if (value.accepted_from_ai !== undefined) return null;
  if (typeof value.setter === 'function') {
    const setter = value.setter;
    payload.setter = (next: unknown) => {
      setter(next);
    };
  }
  const inverseExtra = readItemUpdate(value.inverseExtraUpdates);
  const extra = readItemUpdate(value.extraUpdates);
  if (inverseExtra === null || extra === null) return null;
  if (inverseExtra) payload.inverseExtraUpdates = inverseExtra;
  if (extra) payload.extraUpdates = extra;
  return payload;
};

const readItemUpdate = (value: unknown): UpdateSuitcaseItemDto | undefined | null => {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return null;
  for (const key of Object.keys(value)) {
    if (
      key !== 'category' &&
      key !== 'name' &&
      key !== 'is_checked' &&
      key !== 'is_ai_suggestion' &&
      key !== 'accepted_from_ai' &&
      key !== 'quantity' &&
      key !== 'affiliate_tags' &&
      key !== 'poi_triggers'
    ) {
      return null;
    }
  }
  const update: UpdateSuitcaseItemDto = {};
  if (Object.hasOwn(value, 'category')) {
    if (typeof value.category !== 'string') return null;
    update.category = value.category;
  }
  if (Object.hasOwn(value, 'name')) {
    if (typeof value.name !== 'string') return null;
    update.name = value.name;
  }
  if (Object.hasOwn(value, 'is_checked')) {
    if (typeof value.is_checked !== 'boolean' && value.is_checked !== null) return null;
    update.is_checked = value.is_checked;
  }
  if (Object.hasOwn(value, 'is_ai_suggestion')) {
    if (typeof value.is_ai_suggestion !== 'boolean' && value.is_ai_suggestion !== null) return null;
    update.is_ai_suggestion = value.is_ai_suggestion;
  }
  if (Object.hasOwn(value, 'accepted_from_ai')) {
    if (typeof value.accepted_from_ai !== 'boolean') return null;
    update.accepted_from_ai = value.accepted_from_ai;
  }
  if (Object.hasOwn(value, 'quantity')) {
    if (value.quantity !== null && !isPersistableQuantity(value.quantity)) return null;
    update.quantity = value.quantity;
  }
  const tags = readOptionalStringList(value.affiliate_tags);
  const triggers = readOptionalStringList(value.poi_triggers);
  if (Object.hasOwn(value, 'affiliate_tags')) {
    if (value.affiliate_tags === undefined || tags === undefined || tags === 'invalid') return null;
    update.affiliate_tags = tags;
  }
  if (Object.hasOwn(value, 'poi_triggers')) {
    if (value.poi_triggers === undefined || triggers === undefined || triggers === 'invalid') {
      return null;
    }
    update.poi_triggers = triggers;
  }
  return update;
};

const extraAgreesWithField = (
  field: UndoUpdateField,
  value: string | boolean | number | null,
  extra: UpdateSuitcaseItemDto | undefined,
): boolean => {
  if (!extra) return true;
  if (field === 'category' && extra.category !== undefined && extra.category !== value)
    return false;
  if (field === 'quantity' && extra.quantity !== undefined && extra.quantity !== value)
    return false;
  if (field === 'is_checked' && extra.is_checked !== undefined && extra.is_checked !== value) {
    return false;
  }
  if (
    field === 'accepted_from_ai' &&
    extra.accepted_from_ai !== undefined &&
    extra.accepted_from_ai !== value
  ) {
    return false;
  }
  return true;
};

const extraSetsOtherStructuralField = (
  field: UndoUpdateField,
  extra: UpdateSuitcaseItemDto | undefined,
): boolean => {
  if (!extra) return false;
  if (field !== 'category' && extra.category !== undefined) return true;
  if (field !== 'quantity' && extra.quantity !== undefined) return true;
  if (field !== 'is_checked' && extra.is_checked !== undefined) return true;
  if (field !== 'accepted_from_ai' && extra.accepted_from_ai !== undefined) return true;
  return false;
};

const pendingStepKey = (
  suitcaseId: string,
  actionId: string,
  direction: 'undo' | 'redo',
  step: 'category' | 'view' | 'field' | 'add' | 'delete' | 'identity' | 'order',
): string => `${suitcaseId}:${actionId}:${direction}:${step}`;

type RemoteStepState =
  | { status: 'uncertain' }
  | { status: 'confirmed' }
  | { status: 'unexpected_identity'; returnedId: string };
const toAddItemMetadata = (
  payload: SuitcaseUndoPayload,
  id: string,
): AddSuitcaseItemMetadata | null => {
  if (
    payload.quantity !== undefined &&
    payload.quantity !== null &&
    !isPersistableQuantity(payload.quantity)
  ) {
    return null;
  }
  const metadata: AddSuitcaseItemMetadata = { id };
  if (payload.is_checked !== undefined) metadata.is_checked = payload.is_checked;
  if (payload.is_ai_suggestion !== undefined) metadata.is_ai_suggestion = payload.is_ai_suggestion;
  if (payload.quantity !== undefined) metadata.quantity = payload.quantity;
  if (payload.ai_suggestion_context !== undefined) {
    metadata.ai_suggestion_context = payload.ai_suggestion_context;
  }
  if (payload.suggested_at !== undefined) metadata.suggested_at = payload.suggested_at;
  if (payload.accepted_from_ai !== undefined) metadata.accepted_from_ai = payload.accepted_from_ai;
  if (payload.affiliate_tags !== undefined) metadata.affiliate_tags = payload.affiliate_tags;
  if (payload.poi_triggers !== undefined) metadata.poi_triggers = payload.poi_triggers;
  return metadata;
};

interface UndoProps {
  undo: () => UndoAction | null;
  redo: () => UndoAction | null;
  cancelUndo: () => void;
  cancelRedo: () => void;
  viewMode: SuitcasePanelViewMode;
  updateItem: (id: string, updates: UpdateSuitcaseItemDto) => Promise<void>;
  updateSuitcase: (suitcaseId: string, updates: Partial<Suitcase>) => Promise<void>;
  getActiveSuitcase: () => Suitcase | undefined;
  addItem: (
    suitcaseId: string,
    name: string,
    category: string,
    metadata?: AddSuitcaseItemMetadata,
  ) => Promise<SuitcaseItem | undefined>;
  deleteItem: (id: string) => Promise<void>;
  fetchUserSuitcases: () => Promise<UserSuitcasesRead>;
  setHighlightItemId: (id: string | null) => void;
  activeSuitcaseId: string | null;
  onShowToast: (message: string, description?: string, variant?: ToastVariant) => void;
  onStateSync: (action: UndoAction, inverse: boolean, suitcaseId: string | null) => void;
  onCheckDuplicate: (
    id: string,
    name: string,
    category: string,
    suitcaseId: string | null,
    isUndo?: boolean,
  ) => boolean;
  localDocumentEdits: boolean;
  applyLocalSuitcasePatch: (suitcaseId: string, updates: Partial<Suitcase>) => void;
  isExecuting: () => boolean;
  beginExecution: () => void;
  endExecution: () => void;
  isWriteInProgress?: () => boolean;
}

export const useSuitcaseUndo = ({
  undo,
  redo,
  cancelUndo,
  cancelRedo,
  viewMode,
  updateItem,
  updateSuitcase,
  getActiveSuitcase,
  addItem,
  deleteItem,
  fetchUserSuitcases,
  setHighlightItemId,
  activeSuitcaseId,
  onShowToast,
  onStateSync,
  onCheckDuplicate,
  localDocumentEdits,
  applyLocalSuitcasePatch,
  isExecuting,
  beginExecution,
  endExecution,
  isWriteInProgress,
}: UndoProps) => {
  const { mode } = useFocusMode();

  const undoRef = useRef(undo);
  const redoRef = useRef(redo);
  const cancelUndoRef = useRef(cancelUndo);
  const cancelRedoRef = useRef(cancelRedo);
  const pendingCategoryOrderRef = useRef(new Set<string>());
  const remoteStepRef = useRef(new Map<string, RemoteStepState>());

  useEffect(() => {
    undoRef.current = undo;
    redoRef.current = redo;
    cancelUndoRef.current = cancelUndo;
    cancelRedoRef.current = cancelRedo;
  }, [undo, redo, cancelUndo, cancelRedo]);

  const restoreItemDisplayOrder = useCallback(
    async (action: UndoAction, inverse: boolean) => {
      const suitcase = getActiveSuitcase();
      if (!suitcase || !activeSuitcaseId || suitcase.id !== activeSuitcaseId) {
        throw new Error('La valigia attiva non corrisponde alla sessione dell’ordine.');
      }
      const payload = readUndoPayload(action.payload);
      if (!payload) throw new Error('Payload dell’ordine non valido.');
      const order = inverse ? payload.previousItemDisplayOrder : payload.newItemDisplayOrder;
      if (!order) return 'skipped';

      const mergedUiState = ensureUiStateForPersist({
        ...suitcase,
        ui_state: {
          ...suitcase.ui_state,
          hidden_category_ids: suitcase.ui_state?.hidden_category_ids ?? [],
          item_display_order: order,
        },
      });
      if (localDocumentEdits) {
        applyLocalSuitcasePatch(activeSuitcaseId, { ui_state: mergedUiState });
        return 'local';
      }
      try {
        await updateSuitcase(activeSuitcaseId, { ui_state: mergedUiState });
        return 'confirmed';
      } catch (error: unknown) {
        console.error('[useSuitcaseUndo] Ordine remoto non verificato:', error);
        return 'uncertain';
      }
    },
    [
      activeSuitcaseId,
      applyLocalSuitcasePatch,
      getActiveSuitcase,
      localDocumentEdits,
      updateSuitcase,
    ],
  );

  const executeAction = useCallback(
    async (action: UndoAction, inverse: boolean): Promise<boolean> => {
      try {
        const payload = readUndoPayload(action.payload);
        if (!payload) {
          console.warn('[useSuitcaseUndo] Payload non valido');
          return false;
        }

        // La selezione è stato del pannello: il produttore, fuori da questo file, non
        // memorizza l'id della valigia. Non scrive il documento.
        if (action.type === 'selection' && !action.inverse && !action.apply) {
          const val = inverse ? payload.previousValue : payload.newValue;
          if (typeof payload.setter === 'function') {
            payload.setter(val);
          }
          onShowToast(
            val ? `Selezionato: ${action.label}` : `Selezione di ${action.label} rimossa`,
            undefined,
            inverse ? 'destructive' : 'success',
          );
          return true;
        }

        if (
          !payload.suitcaseId ||
          payload.suitcaseId !== activeSuitcaseId ||
          getActiveSuitcase()?.id !== payload.suitcaseId
        ) {
          onShowToast(
            'Operazione non applicata',
            'La valigia aperta non è quella dell’azione. La scrittura non è stata eseguita.',
            'destructive',
          );
          return false;
        }
        const documentSuitcaseId = payload.suitcaseId;
        const direction = inverse ? 'undo' : 'redo';
        const sessionChanged = (): boolean => getActiveSuitcase()?.id !== documentSuitcaseId;
        const stopIfSessionChanged = (): boolean => {
          if (!sessionChanged()) return false;
          onShowToast(
            'Operazione interrotta',
            'La valigia attiva è cambiata. Le scritture già concluse non vengono ripetute tornando su questa valigia.',
            'destructive',
          );
          return true;
        };

        if (inverse && action.inverse) {
          if (sessionChanged()) return false;
          await action.inverse(action.payload);
          if (stopIfSessionChanged()) return false;
          return true;
        }
        if (!inverse && action.apply) {
          if (sessionChanged()) return false;
          await action.apply(action.payload);
          if (stopIfSessionChanged()) return false;
          return true;
        }

        if (action.type === 'update') {
          const val = inverse ? payload.previousValue : payload.newValue;
          const extra = inverse ? payload.inverseExtraUpdates : payload.extraUpdates;
          const field = payload.field;

          if (!field || !isUndoUpdateField(field)) {
            console.warn('[useSuitcaseUndo] Unsupported update field:', field);
            return false;
          }
          if (!undoValueMatchesField(field, val)) {
            console.warn('[useSuitcaseUndo] Valore incompatibile con il campo:', field);
            return false;
          }

          if (field === 'category') {
            if (!activeSuitcaseId) {
              onShowToast(
                'Spostamento non riuscito',
                'La valigia attiva non è identificata.',
                'destructive',
              );
              return false;
            }
            if (typeof val !== 'string') return false;
            const isDuplicate = onCheckDuplicate(
              action.id,
              action.label || '',
              val,
              activeSuitcaseId,
              true,
            );

            if (isDuplicate) {
              onShowToast(`"${action.label}" è già presente in ${val}`, undefined, 'destructive');
              return false;
            }

            const viewKey = pendingStepKey(documentSuitcaseId, action.id, direction, 'view');
            if (!localDocumentEdits) {
              const categoryKey = pendingStepKey(
                documentSuitcaseId,
                action.id,
                direction,
                'category',
              );
              const orderKey = pendingStepKey(documentSuitcaseId, action.id, direction, 'order');
              const orderUnverified = remoteStepRef.current.get(orderKey)?.status === 'uncertain';
              if (remoteStepRef.current.get(viewKey)?.status === 'confirmed') {
                if (orderUnverified) {
                  onShowToast(
                    'Ordine sospeso',
                    'La categoria è già stata salvata e la vista è allineata. L’ordine ha un esito non verificabile e non viene scritto di nuovo.',
                    'destructive',
                  );
                  return false;
                }
                try {
                  onStateSync(action, inverse, activeSuitcaseId);
                  remoteStepRef.current.delete(viewKey);
                } catch (syncError: unknown) {
                  console.error(
                    '[useSuitcaseUndo] Sincronizzazione locale dopo la categoria:',
                    syncError,
                  );
                  onShowToast(
                    'Vista non allineata',
                    'La scrittura è già stata salvata. Un nuovo tentativo allinea solo la vista e non ripete la categoria.',
                    'destructive',
                  );
                  return false;
                }
                setHighlightItemId(action.id);
                onShowToast(
                  inverse
                    ? `${action.label} riportato in ${val}.`
                    : `${action.label} spostato in ${val}.`,
                  undefined,
                  'success',
                );
                return true;
              }
              const categoryAlreadyWritten = pendingCategoryOrderRef.current.has(categoryKey);
              if (remoteStepRef.current.get(categoryKey)?.status === 'uncertain') {
                onShowToast(
                  'Spostamento sospeso',
                  'Il cambio di categoria ha un esito non verificabile e non viene ripetuto.',
                  'destructive',
                );
                return false;
              }
              if (!categoryAlreadyWritten) {
                const categoryUpdate = buildUndoItemUpdate(field, val, extra);
                if (!categoryUpdate) {
                  onShowToast(
                    'Spostamento non riuscito',
                    'Gli aggiornamenti aggiuntivi non sono compatibili con la categoria.',
                    'destructive',
                  );
                  return false;
                }
                try {
                  await updateItem(action.id, categoryUpdate);
                  pendingCategoryOrderRef.current.add(categoryKey);
                  if (stopIfSessionChanged()) return false;
                } catch (error: unknown) {
                  remoteStepRef.current.set(categoryKey, { status: 'uncertain' });
                  console.error('[useSuitcaseUndo] Aggiornamento categoria:', error);
                  onShowToast(
                    'Spostamento sospeso',
                    'Il cambio di categoria ha un esito non verificabile e non viene ripetuto.',
                    'destructive',
                  );
                  return false;
                }
              }
              let orderWrite: 'skipped' | 'local' | 'confirmed' | 'uncertain';
              if (orderUnverified) {
                orderWrite = 'uncertain';
              } else {
                try {
                  orderWrite = await restoreItemDisplayOrder(action, inverse);
                } catch (error: unknown) {
                  console.error('[useSuitcaseUndo] Ordine dopo il cambio categoria:', error);
                  onShowToast(
                    'Spostamento non riuscito',
                    'L’ordine non è stato richiesto: la valigia o il payload non consentono la scrittura.',
                    'destructive',
                  );
                  return false;
                }
              }
              if (orderWrite === 'uncertain') {
                remoteStepRef.current.set(orderKey, { status: 'uncertain' });
                if (remoteStepRef.current.get(viewKey)?.status !== 'confirmed') {
                  try {
                    onStateSync(
                      {
                        ...action,
                        payload: {
                          field: 'category',
                          previousValue: payload.previousValue,
                          newValue: payload.newValue,
                        },
                      },
                      inverse,
                      activeSuitcaseId,
                    );
                    remoteStepRef.current.set(viewKey, { status: 'confirmed' });
                    setHighlightItemId(action.id);
                  } catch (syncError: unknown) {
                    console.error(
                      '[useSuitcaseUndo] Sincronizzazione locale dopo la categoria:',
                      syncError,
                    );
                    onShowToast(
                      'Vista non allineata',
                      'La categoria risulta richiesta e non viene ripetuta. Un nuovo tentativo allinea solo la vista e non ripete la categoria né l’ordine.',
                      'destructive',
                    );
                    return false;
                  }
                }
                onShowToast(
                  'Ordine sospeso',
                  'La categoria risulta richiesta. L’ordine ha un esito non verificabile e non viene scritto di nuovo.',
                  'destructive',
                );
                return false;
              }
              pendingCategoryOrderRef.current.delete(categoryKey);
              remoteStepRef.current.set(viewKey, { status: 'confirmed' });
              if (stopIfSessionChanged()) return false;
              try {
                assertUserSuitcasesReady(await fetchUserSuitcases());
              } catch (error: unknown) {
                console.error(
                  '[useSuitcaseUndo] Aggiornamento elenco dopo il cambio categoria:',
                  error,
                );
                onStateSync(action, inverse, activeSuitcaseId);
                setHighlightItemId(action.id);
                onShowToast(
                  inverse
                    ? `${action.label} riportato in ${val}.`
                    : `${action.label} spostato in ${val}.`,
                  'L’elenco non è stato aggiornato. La vista locale è stata allineata.',
                  'success',
                );
                remoteStepRef.current.delete(viewKey);
                return true;
              }
            } else {
              try {
                await restoreItemDisplayOrder(action, inverse);
              } catch (error: unknown) {
                console.error('[useSuitcaseUndo] Ordine locale della categoria:', error);
                onShowToast(
                  'Spostamento non riuscito',
                  'L’ordine locale non è stato aggiornato.',
                  'destructive',
                );
                return false;
              }
            }
            try {
              onStateSync(action, inverse, activeSuitcaseId);
              remoteStepRef.current.delete(viewKey);
            } catch (syncError: unknown) {
              console.error(
                '[useSuitcaseUndo] Sincronizzazione locale dopo la categoria:',
                syncError,
              );
              setHighlightItemId(action.id);
              onShowToast(
                inverse
                  ? `${action.label} riportato in ${val}.`
                  : `${action.label} spostato in ${val}.`,
                localDocumentEdits
                  ? 'L’ordine locale è stato aggiornato, ma la vista della categoria non è stata allineata. Un nuovo tentativo allinea solo la vista.'
                  : 'La scrittura è già stata salvata. Un nuovo tentativo allinea solo la vista e non ripete la categoria.',
                'destructive',
              );
              return false;
            }
            setHighlightItemId(action.id);
            onShowToast(
              inverse
                ? `${action.label} riportato in ${val}.`
                : `${action.label} spostato in ${val}.`,
              undefined,
              'success',
            );
            return true;
          }

          const syncKey = pendingStepKey(documentSuitcaseId, action.id, direction, 'field');
          const fieldStep = remoteStepRef.current.get(syncKey);
          if (!localDocumentEdits && fieldStep?.status === 'uncertain') {
            onShowToast(
              'Aggiornamento sospeso',
              'La modifica ha un esito non verificabile e non viene ripetuta. La vista non è stata aggiornata come se fosse confermata.',
              'destructive',
            );
            return false;
          }
          if (!localDocumentEdits && fieldStep?.status !== 'confirmed') {
            const itemUpdate = buildUndoItemUpdate(field, val, extra);
            if (!itemUpdate) {
              onShowToast(
                'Aggiornamento non applicato',
                'I dati aggiuntivi non sono compatibili con il campo modificato.',
                'destructive',
              );
              return false;
            }
            try {
              await updateItem(action.id, itemUpdate);
              remoteStepRef.current.set(syncKey, { status: 'confirmed' });
              if (stopIfSessionChanged()) return false;
            } catch (error: unknown) {
              remoteStepRef.current.set(syncKey, { status: 'uncertain' });
              console.error('[useSuitcaseUndo] Aggiornamento non verificato:', error);
              onShowToast(
                'Aggiornamento sospeso',
                'La modifica ha un esito non verificabile e non viene ripetuta.',
                'destructive',
              );
              return false;
            }
          }

          try {
            onStateSync(action, inverse, activeSuitcaseId);
            remoteStepRef.current.delete(syncKey);
          } catch (syncError: unknown) {
            console.error(
              '[useSuitcaseUndo] Sincronizzazione locale dopo l’aggiornamento:',
              syncError,
            );
            if (!localDocumentEdits) {
              setHighlightItemId(action.id);
              onShowToast(
                `${action.label} aggiornato`,
                'La modifica è stata salvata. Un nuovo tentativo allinea solo la vista e non ripete la scrittura.',
                'destructive',
              );
              return false;
            }
            onShowToast(
              'Aggiornamento non applicato',
              'La vista locale non è stata allineata.',
              'destructive',
            );
            return false;
          }

          setHighlightItemId(action.id);

          if (field === 'is_checked') {
            const state = val ? 'selezionato' : 'rimosso';
            onShowToast(
              `${action.label} è stato ${state}`,
              undefined,
              inverse ? 'destructive' : 'success',
            );
          } else {
            onShowToast(
              `${action.label} aggiornato`,
              undefined,
              inverse ? 'destructive' : 'success',
            );
          }
          return true;
        } else if (action.type === 'add') {
          const syncKey = pendingStepKey(documentSuitcaseId, action.id, direction, 'add');
          const identityKey = pendingStepKey(documentSuitcaseId, action.id, direction, 'identity');
          if (inverse) {
            const removalStep = remoteStepRef.current.get(syncKey);
            if (!localDocumentEdits && removalStep?.status === 'uncertain') {
              onShowToast(
                'Rimozione sospesa',
                'La rimozione ha un esito non verificabile e non viene ripetuta.',
                'destructive',
              );
              return false;
            }
            if (!localDocumentEdits && removalStep?.status !== 'confirmed') {
              try {
                await deleteItem(action.id);
                remoteStepRef.current.set(syncKey, { status: 'confirmed' });
                if (stopIfSessionChanged()) return false;
              } catch (error: unknown) {
                remoteStepRef.current.set(syncKey, { status: 'uncertain' });
                console.error('[useSuitcaseUndo] Rimozione non verificata:', error);
                onShowToast(
                  'Rimozione sospesa',
                  'La rimozione ha un esito non verificabile e non viene ripetuta.',
                  'destructive',
                );
                return false;
              }
            }
            try {
              onStateSync(action, inverse, activeSuitcaseId);
              remoteStepRef.current.delete(syncKey);
            } catch (syncError: unknown) {
              console.error('[useSuitcaseUndo] Sincronizzazione dopo la rimozione:', syncError);
              if (!localDocumentEdits) {
                onShowToast(
                  `Oggetto rimosso: ${action.label}`,
                  'La rimozione è stata salvata. Un nuovo tentativo allinea solo la vista e non ripete la scrittura.',
                  'destructive',
                );
                return false;
              }
              return false;
            }
            onShowToast(`Oggetto rimosso: ${action.label}`, undefined, 'destructive');
            return true;
          }
          if (!activeSuitcaseId) return false;
          const category = payload.category;
          if (typeof category !== 'string') {
            console.warn('[useSuitcaseUndo] Missing category on add payload');
            return false;
          }
          const isDuplicate = onCheckDuplicate(
            action.id,
            action.label || '',
            category,
            activeSuitcaseId,
            true,
          );
          if (isDuplicate) {
            onShowToast(`"${action.label}" è già presente in ${category}`, undefined, 'neutral');
            return false;
          }
          const addStep = remoteStepRef.current.get(syncKey);
          const identityStep = remoteStepRef.current.get(identityKey);
          if (
            !localDocumentEdits &&
            (addStep?.status === 'uncertain' || identityStep?.status === 'uncertain')
          ) {
            onShowToast(
              'Ripristino sospeso',
              'Il reinserimento ha un esito non verificabile e non viene ripetuto.',
              'destructive',
            );
            return false;
          }
          if (!localDocumentEdits && identityStep?.status === 'unexpected_identity') {
            onShowToast(
              'Identità inattesa',
              `Il reinserimento ha restituito l’identificativo ${identityStep.returnedId}. Non viene creato un altro oggetto e la riga inattesa non viene cancellata.`,
              'destructive',
            );
            return false;
          }
          if (!localDocumentEdits && addStep?.status !== 'confirmed') {
            const metadata = toAddItemMetadata(payload, action.id);
            if (!metadata) {
              console.warn('[useSuitcaseUndo] Metadati di ripristino non validi');
              return false;
            }
            let added: SuitcaseItem | undefined;
            try {
              added = await addItem(documentSuitcaseId, action.label || '', category, metadata);
            } catch (error: unknown) {
              remoteStepRef.current.set(syncKey, { status: 'uncertain' });
              console.error('[useSuitcaseUndo] Reinserimento non verificato:', error);
              onShowToast(
                'Ripristino sospeso',
                'Il reinserimento ha un esito non verificabile e non viene ripetuto.',
                'destructive',
              );
              return false;
            }
            const wrongSuitcase =
              added?.suitcase_id !== undefined &&
              added.suitcase_id !== null &&
              added.suitcase_id !== documentSuitcaseId;
            if (!added || added.id !== action.id || wrongSuitcase) {
              if (added) {
                remoteStepRef.current.set(identityKey, {
                  status: 'unexpected_identity',
                  returnedId: added.id,
                });
                onShowToast(
                  'Identità inattesa',
                  `Il reinserimento ha restituito l’identificativo ${added.id}. Non viene creato un altro oggetto e la riga inattesa non viene cancellata.`,
                  'destructive',
                );
              } else {
                onShowToast(
                  'Ripristino non completato',
                  'L’inserimento non ha restituito un oggetto. Non risulta una riga creata.',
                  'destructive',
                );
              }
              return false;
            }
            remoteStepRef.current.set(syncKey, { status: 'confirmed' });
            if (stopIfSessionChanged()) return false;
          }
          try {
            onStateSync(action, inverse, activeSuitcaseId);
            remoteStepRef.current.delete(syncKey);
          } catch (syncError: unknown) {
            console.error('[useSuitcaseUndo] Sincronizzazione dopo il ripristino:', syncError);
            if (!localDocumentEdits) {
              onShowToast(
                `Oggetto ripristinato: ${action.label}`,
                'L’oggetto è stato salvato. Un nuovo tentativo allinea solo la vista e non ripete la scrittura.',
                'destructive',
              );
              return false;
            }
            return false;
          }
          onShowToast(`Oggetto ripristinato: ${action.label}`, undefined, 'success');
          return true;
        } else if (action.type === 'delete') {
          if (inverse) {
            if (!activeSuitcaseId) return false;
            const category = payload.category;
            if (typeof category !== 'string') {
              console.warn('[useSuitcaseUndo] Missing category on delete payload');
              return false;
            }
            const isDuplicate = onCheckDuplicate(
              action.id,
              action.label || '',
              category,
              activeSuitcaseId,
              true,
            );
            if (isDuplicate) {
              onShowToast(`"${action.label}" è già presente in ${category}`, undefined, 'neutral');
              return false;
            }
            const syncKey = pendingStepKey(documentSuitcaseId, action.id, direction, 'delete');
            const identityKey = pendingStepKey(
              documentSuitcaseId,
              action.id,
              direction,
              'identity',
            );
            const deleteRestoreStep = remoteStepRef.current.get(syncKey);
            const identityStep = remoteStepRef.current.get(identityKey);
            if (
              !localDocumentEdits &&
              (deleteRestoreStep?.status === 'uncertain' || identityStep?.status === 'uncertain')
            ) {
              onShowToast(
                'Ripristino sospeso',
                'Il reinserimento ha un esito non verificabile e non viene ripetuto.',
                'destructive',
              );
              return false;
            }
            if (!localDocumentEdits && identityStep?.status === 'unexpected_identity') {
              onShowToast(
                'Identità inattesa',
                `Il reinserimento ha restituito l’identificativo ${identityStep.returnedId}. Non viene creato un altro oggetto e la riga inattesa non viene cancellata.`,
                'destructive',
              );
              return false;
            }
            if (!localDocumentEdits && deleteRestoreStep?.status !== 'confirmed') {
              const metadata = toAddItemMetadata(payload, action.id);
              if (!metadata) {
                console.warn('[useSuitcaseUndo] Metadati di ripristino non validi');
                return false;
              }
              let added: SuitcaseItem | undefined;
              try {
                added = await addItem(documentSuitcaseId, action.label || '', category, metadata);
              } catch (error: unknown) {
                remoteStepRef.current.set(syncKey, { status: 'uncertain' });
                console.error('[useSuitcaseUndo] Reinserimento non verificato:', error);
                onShowToast(
                  'Ripristino sospeso',
                  'Il reinserimento ha un esito non verificabile e non viene ripetuto.',
                  'destructive',
                );
                return false;
              }
              const wrongSuitcase =
                added?.suitcase_id !== undefined &&
                added.suitcase_id !== null &&
                added.suitcase_id !== documentSuitcaseId;
              if (!added || added.id !== action.id || wrongSuitcase) {
                if (added) {
                  remoteStepRef.current.set(identityKey, {
                    status: 'unexpected_identity',
                    returnedId: added.id,
                  });
                  onShowToast(
                    'Identità inattesa',
                    `Il reinserimento ha restituito l’identificativo ${added.id}. Non viene creato un altro oggetto e la riga inattesa non viene cancellata.`,
                    'destructive',
                  );
                } else {
                  onShowToast(
                    'Ripristino non completato',
                    'L’inserimento non ha restituito un oggetto. Non risulta una riga creata.',
                    'destructive',
                  );
                }
                return false;
              }
              remoteStepRef.current.set(syncKey, { status: 'confirmed' });
              if (stopIfSessionChanged()) return false;
            }
            try {
              onStateSync(action, inverse, activeSuitcaseId);
              remoteStepRef.current.delete(syncKey);
            } catch (syncError: unknown) {
              console.error('[useSuitcaseUndo] Sincronizzazione dopo il ripristino:', syncError);
              if (!localDocumentEdits) {
                onShowToast(
                  `Oggetto ripristinato: ${action.label}`,
                  'L’oggetto è stato salvato. Un nuovo tentativo allinea solo la vista e non ripete la scrittura.',
                  'destructive',
                );
                return false;
              }
              return false;
            }
            onShowToast(`Oggetto ripristinato: ${action.label}`, undefined, 'success');
            return true;
          }
          const deleteSyncKey = pendingStepKey(documentSuitcaseId, action.id, 'redo', 'delete');
          const deleteStep = remoteStepRef.current.get(deleteSyncKey);
          if (!localDocumentEdits && deleteStep?.status === 'uncertain') {
            onShowToast(
              'Eliminazione sospesa',
              'L’eliminazione ha un esito non verificabile e non viene ripetuta.',
              'destructive',
            );
            return false;
          }
          if (!localDocumentEdits && deleteStep?.status !== 'confirmed') {
            try {
              await deleteItem(action.id);
              remoteStepRef.current.set(deleteSyncKey, { status: 'confirmed' });
              if (stopIfSessionChanged()) return false;
            } catch (error: unknown) {
              remoteStepRef.current.set(deleteSyncKey, { status: 'uncertain' });
              console.error('[useSuitcaseUndo] Eliminazione non verificata:', error);
              onShowToast(
                'Eliminazione sospesa',
                'L’eliminazione ha un esito non verificabile e non viene ripetuta.',
                'destructive',
              );
              return false;
            }
          }
          try {
            onStateSync(action, inverse, activeSuitcaseId);
            remoteStepRef.current.delete(deleteSyncKey);
          } catch (syncError: unknown) {
            console.error('[useSuitcaseUndo] Sincronizzazione dopo l’eliminazione:', syncError);
            if (!localDocumentEdits) {
              onShowToast(
                `Oggetto eliminato: ${action.label}`,
                'L’eliminazione è stata salvata. Un nuovo tentativo allinea solo la vista e non ripete la scrittura.',
                'destructive',
              );
              return false;
            }
            return false;
          }
          onShowToast(`Oggetto eliminato: ${action.label}`, undefined, 'destructive');
          return true;
        }
        return false;
      } catch (err) {
        const localChangeKept =
          err instanceof Error &&
          err.message ===
            'La modifica è nello stato locale, ma il salvataggio differito non è stato registrato.';
        console.error('Action execution failed:', err);
        if (!localChangeKept) {
          onShowToast("Errore durante l'operazione", undefined, 'destructive');
          try {
            assertUserSuitcasesReady(await fetchUserSuitcases());
          } catch (refreshError: unknown) {
            console.error('[useSuitcaseUndo] Aggiornamento elenco dopo l’errore:', refreshError);
          }
        }
        return false;
      }
    },
    [
      activeSuitcaseId,
      onStateSync,
      onCheckDuplicate,
      updateItem,
      restoreItemDisplayOrder,
      setHighlightItemId,
      onShowToast,
      deleteItem,
      addItem,
      fetchUserSuitcases,
      getActiveSuitcase,
      localDocumentEdits,
    ],
  );

  const performUndo = useCallback(async () => {
    if (isExecuting() || isWriteInProgress?.()) return false;
    beginExecution();
    try {
      const action = undoRef.current();
      if (!action) return false;
      const applied = await executeAction(action, true);
      if (!applied) cancelUndoRef.current();
      return applied;
    } finally {
      endExecution();
    }
  }, [beginExecution, endExecution, executeAction, isExecuting, isWriteInProgress]);

  const performRedo = useCallback(async () => {
    if (isExecuting() || isWriteInProgress?.()) return false;
    beginExecution();
    try {
      const action = redoRef.current();
      if (!action) return false;
      const applied = await executeAction(action, false);
      if (!applied) cancelRedoRef.current();
      return applied;
    } finally {
      endExecution();
    }
  }, [beginExecution, endExecution, executeAction, isExecuting, isWriteInProgress]);

  useEffect(() => {
    if (!workspaceOwnsKeyboardShortcuts(mode)) return;
    if (viewMode !== 'editor') return;

    const handleKeyDown = async (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        await performUndo();
      }

      const isRedo =
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z');

      if (isRedo) {
        e.preventDefault();
        await performRedo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, viewMode, performUndo, performRedo]);

  return {
    performUndo,
    performRedo,
  };
};
