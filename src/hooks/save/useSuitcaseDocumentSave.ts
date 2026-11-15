import { useCallback, useEffect, useRef } from 'react';
import { resolveSuitcaseSharedResourceKind } from '@/collaboration/suitcaseResourceKind';
import { normalizeCategoryName } from '@/domain/packing/packingCategories';
import { registerDocumentSaveController } from '@/domain/save/documentSaveRegistry';
import { AUTOSAVE_PREF_KEYS } from '@/domain/save/documentSaveTypes';
import { snapshotsEqual } from '@/domain/save/documentSnapshot';
import {
  controllerToExitRegistration,
  registerDocumentExitGate,
} from '@/focus/exitGate/documentExitRegistry';
import { useDocumentSaveController } from '@/hooks/save/useDocumentSaveController';
import { notifySharedResourceContentModified } from '@/services/collaboration/collaborationNotificationService';
import { recordCollaborationDomainEvent } from '@/services/collaboration/domainEventService';
import { listWorkspacesContainingResource } from '@/services/collaboration/workspaceCompositionService';
import { fetchSuitcasesByIdsAsync } from '@/services/suitcase/suitcaseCoreService';
import {
  saveSuitcaseDocumentAsync,
  syncSuitcaseItemsDiff,
} from '@/services/suitcase/suitcaseDocumentSaveService';
import type { Suitcase, SuitcaseItem } from '@/types/suitcase';
import { isDraftWorkspaceId } from '@/utils/guestSuitcaseHelper';
import { isEphemeralItemId } from '@/utils/runtimeItemId';

interface UseSuitcaseDocumentSaveOptions {
  activeSuitcase: Suitcase | null | undefined;
  isGuest: boolean;
  userId: string | null;
  onDocumentSaved: (suitcase: Suitcase) => void;
  onSaveAsNavigate: (newId: string) => void;
  enabled?: boolean;
}

function compareNullableNumber(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  return a - b;
}

function rankNullableBoolean(value: boolean | null): number {
  if (value === null) return 0;
  if (value) return 2;
  return 1;
}

/** Campi che persistSuitcaseItemsFromRuntimeAsync scrive davvero al primo inserimento. */
function encodeText(value: string): string {
  return `${value.length}:${value}`;
}

function encodeNullableText(value: string | null | undefined): string {
  if (value === null || value === undefined) return 'absent';
  return `text:${encodeText(value)}`;
}

function persistedItemKey(item: SuitcaseItem): string {
  // accepted_from_ai in tabella è boolean. L'insert scrive `?? false` e il mapper
  // di lettura conserva solo true: false e null non restano distinti dopo la persistenza.
  // toContentSnapshot continua a distinguerli per il dirty state locale.
  // quantity null diventa 1 nell'insert (`?? 1`). context e suggested_at null
  // restano assenti; la stringa vuota resta una stringa.
  return [
    encodeText(item.name),
    encodeText(normalizeCategoryName(item.category)),
    encodeText(String(item.quantity ?? 1)),
    encodeText(String(item.is_checked ?? false)),
    encodeText(String(item.is_ai_suggestion ?? false)),
    item.accepted_from_ai === true ? 'true' : 'not-true',
    encodeNullableText(item.ai_suggestion_context),
    encodeNullableText(item.suggested_at),
  ].join('|');
}

function nonPersistedItemKey(item: SuitcaseItem): string {
  const tags = [...(item.affiliate_tags ?? [])].sort((left, right) => left.localeCompare(right));
  const triggers = [...(item.poi_triggers ?? [])].sort((left, right) => left.localeCompare(right));
  return `${tags.map(encodeText).join(',')}|${triggers.map(encodeText).join(',')}`;
}

/**
 * Accoppia gli oggetti locali agli id restituiti da fetchSuitcasesByIdsAsync.
 * Ritorna null se il multiset non coincide o se oggetti identici nei campi persistiti
 * hanno tag diversi: in quel caso l'id non è assegnabile senza inventarlo.
 */
function adoptPersistedItemIds(
  localItems: SuitcaseItem[],
  remoteItems: SuitcaseItem[],
  suitcaseId: string,
): SuitcaseItem[] | null {
  if (localItems.length !== remoteItems.length) return null;
  if (remoteItems.some((item) => item.id.length === 0 || isEphemeralItemId(item.id))) return null;
  if (new Set(remoteItems.map((item) => item.id)).size !== remoteItems.length) return null;

  const remotePools = new Map<string, SuitcaseItem[]>();
  const localGroups = new Map<string, SuitcaseItem[]>();
  for (const item of remoteItems) {
    const key = persistedItemKey(item);
    const pool = remotePools.get(key);
    if (pool) pool.push(item);
    else remotePools.set(key, [item]);
  }
  for (const item of localItems) {
    const key = persistedItemKey(item);
    const group = localGroups.get(key);
    if (group) group.push(item);
    else localGroups.set(key, [item]);
  }
  if (localGroups.size !== remotePools.size) return null;
  for (const [key, group] of localGroups) {
    const remote = remotePools.get(key);
    if (!remote || remote.length !== group.length) return null;
    if (group.length > 1 && new Set(group.map(nonPersistedItemKey)).size > 1) return null;
  }

  const adopted: SuitcaseItem[] = [];
  for (const item of localItems) {
    const remote = remotePools.get(persistedItemKey(item))?.shift();
    if (!remote) return null;
    adopted.push({ ...item, id: remote.id, suitcase_id: suitcaseId });
  }
  return adopted;
}

async function readPersistedSuitcaseItems(
  suitcaseId: string,
  localItems: SuitcaseItem[],
): Promise<{ adopted: SuitcaseItem[]; remoteItems: SuitcaseItem[] } | null> {
  try {
    const fetched = await fetchSuitcasesByIdsAsync([suitcaseId]);
    const suitcase = fetched.length === 1 ? fetched[0] : undefined;
    if (!suitcase || suitcase.id !== suitcaseId) return null;
    const remoteItems = suitcase.suitcase_items ?? [];
    const adopted = adoptPersistedItemIds(localItems, remoteItems, suitcaseId);
    if (!adopted) return null;
    return { adopted, remoteItems };
  } catch (error: unknown) {
    console.error('[useSuitcaseDocumentSave] Rilettura oggetti persistiti:', error);
    return null;
  }
}

/**
 * Content-only snapshot for dirty detection.
 * Excludes server-managed fields (updated_at, created_at) and item IDs
 * (which change from ephemeral to real after first save) to prevent
 * false dirty states after fetchUserSuitcases refreshes the suitcase.
 * Every field kept in the item snapshot participates in the sort, so two
 * different items that share category and name do not stay in source order.
 * L'ordine scelto dall'utente è ui_state.item_display_order, già nello snapshot:
 * ordinare gli oggetti non nasconde uno spostamento.
 */
function toContentSnapshot(sc: Suitcase) {
  return {
    title: sc.title ?? null,
    icon: sc.icon ?? null,
    custom_categories: sc.custom_categories ?? null,
    ui_state: sc.ui_state ?? null,
    items: (sc.suitcase_items ?? [])
      .map((i: SuitcaseItem) => ({
        name: i.name,
        category: i.category,
        quantity: i.quantity ?? null,
        is_checked: i.is_checked ?? false,
        is_ai_suggestion: i.is_ai_suggestion ?? false,
        accepted_from_ai: i.accepted_from_ai ?? null,
        // ai_suggestion_context e suggested_at sono scritti solo in inserimento:
        // updateSuitcaseItemAsync non li persiste, quindi non partecipano al dirty state.
        affiliate_tags: [...(i.affiliate_tags ?? [])].sort((left, right) =>
          left.localeCompare(right),
        ),
        poi_triggers: [...(i.poi_triggers ?? [])].sort((left, right) => left.localeCompare(right)),
      }))
      .sort((a, b) => {
        const category = a.category.localeCompare(b.category);
        if (category !== 0) return category;
        const name = a.name.localeCompare(b.name);
        if (name !== 0) return name;
        const quantity = compareNullableNumber(a.quantity, b.quantity);
        if (quantity !== 0) return quantity;
        const checked = Number(a.is_checked) - Number(b.is_checked);
        if (checked !== 0) return checked;
        const suggestion = Number(a.is_ai_suggestion) - Number(b.is_ai_suggestion);
        if (suggestion !== 0) return suggestion;
        const accepted =
          rankNullableBoolean(a.accepted_from_ai) - rankNullableBoolean(b.accepted_from_ai);
        if (accepted !== 0) return accepted;
        const affiliate = a.affiliate_tags
          .join('\u0000')
          .localeCompare(b.affiliate_tags.join('\u0000'));
        if (affiliate !== 0) return affiliate;
        return a.poi_triggers.join('\u0000').localeCompare(b.poi_triggers.join('\u0000'));
      }),
  };
}

export function useSuitcaseDocumentSave({
  activeSuitcase,
  isGuest,
  userId,
  onDocumentSaved,
  onSaveAsNavigate,
  enabled = true,
}: UseSuitcaseDocumentSaveOptions) {
  const suitcaseRef = useRef(activeSuitcase);
  const baselineSuitcaseRef = useRef<Suitcase | null>(null);
  const discardGenerationRef = useRef(0);
  const unreliableItemIdentityRef = useRef(new Set<string>());
  suitcaseRef.current = activeSuitcase;

  const isNeverSaved = useCallback(() => {
    const sc = suitcaseRef.current;
    if (!sc?.id) return true;
    return isDraftWorkspaceId(sc.id);
  }, []);

  const persist = useCallback(
    async (
      _snapshot: ReturnType<typeof toContentSnapshot>,
      options: { name?: string; asCopy?: boolean; documentId: string | null },
    ) => {
      if (!userId) throw new Error('Utente non autenticato');

      const discardGeneration = discardGenerationRef.current;
      const sc = suitcaseRef.current;
      if (!sc) throw new Error('Valigia non disponibile');
      if (!snapshotsEqual(toContentSnapshot(sc), _snapshot)) {
        throw new Error('Snapshot di salvataggio non allineato alla valigia attiva');
      }
      if (options.documentId != null && options.documentId !== sc.id) {
        throw new Error('Documento di salvataggio non allineato');
      }
      const operationDocumentId = sc.id;
      let operationSuitcase = sc;
      let operationBaselineItems =
        baselineSuitcaseRef.current?.id === operationDocumentId
          ? (baselineSuitcaseRef.current.suitcase_items ?? [])
          : null;
      const wasPersisted = !!options.documentId && !isDraftWorkspaceId(options.documentId);
      if (wasPersisted && unreliableItemIdentityRef.current.has(operationDocumentId)) {
        const readBack = await readPersistedSuitcaseItems(
          operationDocumentId,
          sc.suitcase_items ?? [],
        );
        if (!readBack) {
          throw new Error(
            'Sincronizzazione oggetti non disponibile: gli id persistiti non sono verificabili. Nessun oggetto è stato aggiornato o eliminato. saveSuitcaseDocumentAsync restituisce solo { id }.',
          );
        }
        const liveDuringReconcile = suitcaseRef.current;
        if (
          discardGenerationRef.current !== discardGeneration ||
          !liveDuringReconcile ||
          liveDuringReconcile.id !== operationDocumentId ||
          !snapshotsEqual(toContentSnapshot(liveDuringReconcile), toContentSnapshot(sc))
        ) {
          throw new Error(
            'Il documento attivo è cambiato durante la riconciliazione degli id. Lo stato locale non è stato sostituito.',
          );
        }
        unreliableItemIdentityRef.current.delete(operationDocumentId);
        // Gli oggetti locali tengono il contenuto corrente e gli id letti dal remoto.
        // La baseline del diff resta il contenuto remoto: se coincidesse con gli
        // oggetti locali, le modifiche fatte dopo la creazione non verrebbero scritte.
        operationSuitcase = { ...liveDuringReconcile, suitcase_items: readBack.adopted };
        operationBaselineItems = readBack.remoteItems;
        onDocumentSaved(operationSuitcase);
        baselineSuitcaseRef.current = structuredClone({
          ...operationSuitcase,
          suitcase_items: readBack.remoteItems,
        });
      }
      if (wasPersisted && !operationBaselineItems) {
        throw new Error(
          'Baseline degli oggetti assente: il salvataggio non può aggiornare gli oggetti della valigia.',
        );
      }

      const result = await saveSuitcaseDocumentAsync(operationSuitcase, {
        userId,
        name: options.name,
        asCopy: options.asCopy,
        documentId: options.documentId,
      });

      if (options.asCopy) {
        const liveCopy = suitcaseRef.current;
        if (
          discardGenerationRef.current !== discardGeneration ||
          !liveCopy ||
          liveCopy.id !== operationDocumentId
        ) {
          throw new Error(
            'Il documento attivo è cambiato durante il salvataggio. La copia è stata creata, ma non sostituisce il documento corrente.',
          );
        }
        if (!snapshotsEqual(toContentSnapshot(liveCopy), toContentSnapshot(operationSuitcase))) {
          throw new Error(
            'Il documento è cambiato durante il salvataggio. La copia è stata creata con lo stato già inviato; le modifiche più recenti restano da salvare.',
          );
        }
        onSaveAsNavigate(result.id);
        return result;
      }

      let savedSuitcase: Suitcase;
      if (wasPersisted && operationBaselineItems) {
        if (result.id !== operationDocumentId) {
          throw new Error(
            'Il salvataggio non ha confermato lo stesso id del documento. Gli oggetti non sono stati sincronizzati.',
          );
        }
        const liveBeforeItems = suitcaseRef.current;
        if (
          discardGenerationRef.current !== discardGeneration ||
          !liveBeforeItems ||
          liveBeforeItems.id !== operationDocumentId ||
          !snapshotsEqual(toContentSnapshot(liveBeforeItems), toContentSnapshot(operationSuitcase))
        ) {
          throw new Error(
            'Il documento attivo è cambiato durante il salvataggio. La sincronizzazione degli oggetti è stata interrotta.',
          );
        }
        // syncSuitcaseItemsDiff non è atomica e non segnala il progresso parziale.
        // Un errore a metà lascia le scritture già eseguite: il servizio non le annulla.
        // Se il documento locale cambia durante la sync, i controlli successivi non
        // assegnano baseline né stato al risultato, ormai non più attuale.
        const syncedItems = await syncSuitcaseItemsDiff(
          result.id,
          operationSuitcase.suitcase_items ?? [],
          operationBaselineItems,
        );
        savedSuitcase = {
          ...operationSuitcase,
          id: result.id,
          suitcase_items: syncedItems,
        };
      } else {
        const readBack = await readPersistedSuitcaseItems(
          result.id,
          operationSuitcase.suitcase_items ?? [],
        );
        if (!readBack) {
          const liveCreated = suitcaseRef.current;
          if (
            discardGenerationRef.current !== discardGeneration ||
            !liveCreated ||
            liveCreated.id !== operationDocumentId ||
            !snapshotsEqual(toContentSnapshot(liveCreated), toContentSnapshot(operationSuitcase))
          ) {
            throw new Error(
              'Il documento attivo è cambiato durante il salvataggio. Lo stato corrente non è stato sostituito.',
            );
          }
          unreliableItemIdentityRef.current.add(result.id);
          const createdWithoutItemIdentity = { ...operationSuitcase, id: result.id };
          onDocumentSaved(createdWithoutItemIdentity);
          baselineSuitcaseRef.current = structuredClone(createdWithoutItemIdentity);
          throw new Error(
            'La valigia è stata creata, ma gli id degli oggetti persistiti non sono verificabili. I salvataggi successivi non aggiornano né eliminano oggetti. saveSuitcaseDocumentAsync restituisce solo { id }.',
          );
        }
        unreliableItemIdentityRef.current.delete(result.id);
        savedSuitcase = {
          ...operationSuitcase,
          id: result.id,
          suitcase_items: readBack.adopted,
        };
      }

      if (discardGenerationRef.current !== discardGeneration) {
        throw new Error(
          'Il documento attivo è cambiato durante il salvataggio. Lo stato corrente non è stato sostituito.',
        );
      }
      const liveAfterWrite = suitcaseRef.current;
      if (!liveAfterWrite || liveAfterWrite.id !== operationDocumentId) {
        throw new Error(
          'Il documento attivo è cambiato durante il salvataggio. Lo stato corrente non è stato sostituito.',
        );
      }
      if (
        !snapshotsEqual(toContentSnapshot(liveAfterWrite), toContentSnapshot(operationSuitcase))
      ) {
        throw new Error(
          'Il documento è cambiato durante il salvataggio. Le modifiche più recenti restano da salvare.',
        );
      }

      onDocumentSaved(savedSuitcase);
      baselineSuitcaseRef.current = structuredClone(savedSuitcase);

      const resourceKind = resolveSuitcaseSharedResourceKind(savedSuitcase);
      if (resourceKind && wasPersisted) {
        void notifySharedResourceContentModified(
          resourceKind,
          savedSuitcase.id,
          savedSuitcase.title,
        ).catch((notificationError) => {
          console.error(
            '[useSuitcaseDocumentSave] notifySharedResourceContentModified:',
            notificationError,
          );
        });
        // listWorkspacesContainingResource restituisce [] sia senza collegamenti sia
        // dopo un errore di lettura, senza rilanciare. Una lista vuota non è un
        // workspace verificato: non si registra l'evento. Gli id presenti sono quelli
        // restituiti dalla lettura e ricevono ciascuno un evento, senza usare il primo.
        void listWorkspacesContainingResource(resourceKind, savedSuitcase.id)
          .then((workspaces) => {
            const workspaceIds = [
              ...new Set(workspaces.flatMap((workspace) => (workspace.id ? [workspace.id] : []))),
            ];
            if (workspaceIds.length === 0) return;
            for (const workspaceId of workspaceIds) {
              void recordCollaborationDomainEvent({
                eventType: 'resource.content_updated',
                kind: resourceKind,
                resourceId: savedSuitcase.id,
                workspaceId,
                summary: `${resourceKind === 'user_template' ? 'Template' : 'Valigia'} "${savedSuitcase.title}" aggiornata`,
              }).catch((eventError: unknown) => {
                console.error(
                  '[useSuitcaseDocumentSave] recordCollaborationDomainEvent:',
                  eventError,
                );
              });
            }
          })
          .catch((eventError: unknown) => {
            console.error(
              '[useSuitcaseDocumentSave] listWorkspacesContainingResource:',
              eventError,
            );
          });
      }

      return result;
    },
    [onDocumentSaved, onSaveAsNavigate, userId],
  );

  const controller = useDocumentSaveController({
    autosavePreferenceKey: AUTOSAVE_PREF_KEYS.suitcase,
    isGuest,
    isNeverSaved,
    // Content-only snapshot: excludes updated_at/created_at and item IDs.
    // This prevents computePhaseFromSnapshot from returning 'dirty' after
    // fetchUserSuitcases refreshes server-side metadata or after ephemeral
    // item IDs are replaced with real DB IDs on first save.
    getSnapshot: () => {
      const current = suitcaseRef.current;
      if (!current) throw new Error('Valigia non disponibile');
      return toContentSnapshot(current);
    },
    getDocumentId: () => suitcaseRef.current?.id ?? null,
    persist,
    enabled: enabled && !!activeSuitcase && !isGuest,
  });

  // Set baseline when switching to a different suitcase.
  // Suitcase is JSON-serializable — see structuredClone note in persist().
  useEffect(() => {
    if (!activeSuitcase || isGuest) return;
    if (baselineSuitcaseRef.current?.id !== activeSuitcase.id) {
      baselineSuitcaseRef.current = structuredClone(activeSuitcase);
      controller.setBaseline(toContentSnapshot(activeSuitcase));
    }
  }, [activeSuitcase?.id, activeSuitcase, controller, isGuest]);

  // Dirty detection: use content comparison to ignore server metadata and ID changes
  useEffect(() => {
    if (!activeSuitcase || isGuest) return;
    if (
      baselineSuitcaseRef.current &&
      baselineSuitcaseRef.current.id === activeSuitcase.id &&
      !snapshotsEqual(
        toContentSnapshot(baselineSuitcaseRef.current),
        toContentSnapshot(activeSuitcase),
      )
    ) {
      controller.markDirty();
    }
  }, [activeSuitcase, controller, isGuest]);

  useEffect(() => {
    const documentId = activeSuitcase?.id;
    const documentTitle = activeSuitcase?.title;
    if (!enabled || isGuest || !documentId) return;
    const gateId = `suitcase-${documentId}`;
    const unregister = registerDocumentExitGate(
      controllerToExitRegistration(gateId, documentTitle || 'Valigia', controller),
    );
    const unregisterSave = registerDocumentSaveController('suitcase-active', controller);
    return () => {
      unregister();
      unregisterSave();
    };
  }, [activeSuitcase?.id, activeSuitcase?.title, controller, enabled, isGuest]);

  const notifyLocalMutation = useCallback(() => {
    // Segnale esplicito di mutazione locale: forza il dirty anche se lo snapshot
    // non riflette ancora il commit React (stesso flusso per desktop/tablet/mobile).
    controller.markDirty(true);
  }, [controller]);

  const onBaselineSynced = useCallback(
    (sc: Suitcase) => {
      const currentId = suitcaseRef.current?.id;
      if (!currentId || currentId !== sc.id) return;
      baselineSuitcaseRef.current = structuredClone(sc);
      controller.setBaseline(toContentSnapshot(sc));
    },
    [controller],
  );

  const discardToBaseline = useCallback(() => {
    controller.cancelPendingAutosave();
    if (controller.isSaving() || controller.getPhase() === 'saving') {
      return false;
    }
    const baseline = baselineSuitcaseRef.current;
    const current = suitcaseRef.current;
    if (!baseline || !current || baseline.id !== current.id) return false;

    discardGenerationRef.current += 1;
    const restored = structuredClone(baseline);
    onDocumentSaved(restored);
    baselineSuitcaseRef.current = structuredClone(restored);
    controller.setBaseline(toContentSnapshot(restored));
    return true;
  }, [controller, onDocumentSaved]);

  return {
    ...controller,
    notifyLocalMutation,
    onBaselineSynced,
    discardToBaseline,
    isSuitcaseNeverSaved: isNeverSaved,
  };
}
