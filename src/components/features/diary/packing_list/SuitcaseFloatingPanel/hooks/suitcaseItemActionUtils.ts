import { type MutableRefObject, useCallback } from 'react';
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

export interface ItemActionsProps {
  activeTabId: string | null;
  updateItem: (id: string, updates: UpdateSuitcaseItemDto) => Promise<void>;
  deleteItem: (id: string) => Promise<void>;
  rejectItem: (suitcaseId: string, item: SuitcaseItem) => Promise<void>;
  addItem: (
    suitcaseId: string,
    name: string,
    category: string,
    metadata?: AddSuitcaseItemMetadata,
  ) => Promise<SuitcaseItem | undefined>;
  updateSuitcase: (suitcaseId: string, updates: Partial<Suitcase>) => Promise<void>;
  getActiveSuitcase: () => Suitcase | undefined;
  getSuitcaseById?: (id: string) => Suitcase | undefined;
  handleStateSync: (action: UndoAction, inverse: boolean, suitcaseId: string | null) => void;
  pushAction: (action: UndoAction) => void;
  fetchUserSuitcases: () => Promise<UserSuitcasesRead>;
  showToast: (message: string, description?: string, variant?: ToastVariant) => void;
  fetchBlacklist?: (options?: { force?: boolean }) => Promise<void>;
  triggerBlacklistFlash?: () => void;
  checkDuplicateItem: (
    id: string,
    name: string,
    category: string,
    suitcaseId: string | null,
    isUndo?: boolean,
  ) => boolean;
  /** Document save model: mutations stay local until flush. */
  onDocumentDirty?: () => void;
  onSuitcaseLocalUpdate?: (suitcaseId: string, updates: Partial<Suitcase>) => void;
}

export type PendingBlacklistRestoreRef = MutableRefObject<
  Map<string, { suitcaseId: string; item: SuitcaseItem }>
>;

/** Inizializza un UndoAction con timestamp; il payload resta tipizzato dal generic. */
export function createUndoAction<T>(
  init: Omit<UndoAction<T>, 'timestamp'> & { timestamp?: number },
): UndoAction<T> {
  return {
    timestamp: Date.now(),
    ...init,
  };
}

export const isPersistableQuantity = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

/**
 * Oggetto già inserito, rimozione del rifiuto per nome ancora aperta.
 * È lo stesso recupero dell'annullamento di un rifiuto e del redo del ripristino
 * dalla blacklist: una seconda chiave inserirebbe un'altra riga.
 * Il primo ripristino di una riga rifiuto resta indicizzato da rejection.id.
 */
export function pendingNameRejectionKey(suitcaseId: string, itemName: string): string {
  return `undo-reject:${suitcaseId}:${itemName}`;
}

export function toAddItemMetadata(
  item: Pick<
    SuitcaseItem,
    | 'id'
    | 'is_checked'
    | 'is_ai_suggestion'
    | 'quantity'
    | 'ai_suggestion_context'
    | 'suggested_at'
    | 'accepted_from_ai'
    | 'affiliate_tags'
    | 'poi_triggers'
  >,
): AddSuitcaseItemMetadata {
  if (
    item.quantity !== undefined &&
    item.quantity !== null &&
    !isPersistableQuantity(item.quantity)
  ) {
    throw new Error('[suitcaseItemActionUtils] Quantità non conforme.');
  }
  return {
    id: item.id,
    is_checked: item.is_checked,
    is_ai_suggestion: item.is_ai_suggestion,
    quantity: item.quantity,
    ai_suggestion_context: item.ai_suggestion_context,
    suggested_at: item.suggested_at,
    accepted_from_ai: item.accepted_from_ai,
    affiliate_tags: item.affiliate_tags,
    poi_triggers: item.poi_triggers,
  };
}

export function useRefreshUserSuitcases(fetchUserSuitcases: () => Promise<UserSuitcasesRead>) {
  return useCallback(async () => {
    assertUserSuitcasesReady(await fetchUserSuitcases());
  }, [fetchUserSuitcases]);
}
