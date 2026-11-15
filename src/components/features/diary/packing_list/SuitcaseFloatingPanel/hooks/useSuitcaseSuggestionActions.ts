import { useCallback, useEffect } from 'react';
import {
  enableOptionalSystemCategory,
  materializeCategorySetupForWrite,
} from '@/domain/packing/categorySetup';
import { CATEGORY_ID_MAP, normalizeCategoryName } from '@/domain/packing/packingCategories';
import { buildMissingStandardSeedItems } from '@/services/suitcase/packingSeedService';
import { isDraftWorkspaceId } from '@/utils/guestSuitcaseHelper';
import { isTdTemplate } from '@/utils/suitcaseDomain';
import { normalizeItemName } from '@/utils/tagDerivation';
import type { useSuitcaseItemActions } from './useSuitcaseItemActions';
import type { SeedItemsLocallyFn, useSuitcasePanelData } from './useSuitcasePanelData';

type PanelData = ReturnType<typeof useSuitcasePanelData>;
type ItemActions = ReturnType<typeof useSuitcaseItemActions>;

export function useSuitcaseSuggestionActions({
  data,
  itemActions,
  isGuestUser,
  viewMode,
  readActiveDocumentId,
  seedItemsLocallyRef,
  activateOptionalCategory,
}: {
  data: PanelData;
  itemActions: ItemActions;
  isGuestUser: boolean;
  viewMode: PanelData['panelState']['viewMode'];
  readActiveDocumentId: () => string | null;
  seedItemsLocallyRef: { current: SeedItemsLocallyFn | null };
  activateOptionalCategory: (categoryId: string) => void;
}) {
  const usesLocalDocumentSeed =
    viewMode === 'editor' &&
    !!data.activeSuitcase &&
    !isGuestUser &&
    !isTdTemplate(data.activeSuitcase) &&
    !isDraftWorkspaceId(data.activeSuitcase.id);

  const activeSuitcaseId = data.activeSuitcase?.id;
  useEffect(() => {
    if (!usesLocalDocumentSeed || !activeSuitcaseId) {
      seedItemsLocallyRef.current = null;
      return;
    }
    const documentId = activeSuitcaseId;
    seedItemsLocallyRef.current = async (candidates, context) => {
      let inserted = 0;
      for (const candidate of candidates) {
        if (readActiveDocumentId() !== documentId) return inserted;
        const added = await itemActions.handleAddItemConfirmed(
          documentId,
          candidate.name,
          candidate.category,
          {
            is_ai_suggestion: true,
            ai_suggestion_context: context ?? null,
            suggested_at: new Date().toISOString(),
          },
        );
        if (readActiveDocumentId() !== documentId) return inserted;
        if (added) inserted += 1;
      }
      return inserted;
    };
    return () => {
      seedItemsLocallyRef.current = null;
    };
  }, [
    activeSuitcaseId,
    itemActions.handleAddItemConfirmed,
    readActiveDocumentId,
    seedItemsLocallyRef,
    usesLocalDocumentSeed,
  ]);

  const resolveActiveSuitcase = useCallback(() => {
    const id = data.panelState.activeTabId;
    if (!id) return undefined;
    return (
      data.userSuitcasesRef.current.find((suitcase) => suitcase.id === id) ??
      data.globalTemplates.find((template) => template.id === id)
    );
  }, [data.globalTemplates, data.panelState.activeTabId, data.userSuitcasesRef]);

  /** Handler unico per accettazione suggerimenti AI (review modal, desktop/mobile/tablet). */
  const handleAcceptAiSuggestion = useCallback(
    async (name: string, category: string) => {
      const suitcase = resolveActiveSuitcase();
      if (!suitcase) return;
      const originId = suitcase.id;

      const normalizedName = normalizeItemName(name);
      const normalizedCategory = normalizeCategoryName(category);
      const existing = suitcase.suitcase_items?.find(
        (item) =>
          normalizeItemName(item.name) === normalizedName &&
          normalizeCategoryName(item.category) === normalizedCategory &&
          !!item.is_ai_suggestion &&
          !item.accepted_from_ai,
      );

      if (existing) {
        try {
          await itemActions.handleUpdateItemConfirmed(
            existing.id,
            { is_ai_suggestion: false, accepted_from_ai: true },
            existing,
          );
        } catch (error: unknown) {
          console.error('[useSuitcasePanelComposition] Accettazione suggerimento:', error);
          if (readActiveDocumentId() !== originId) return;
          data.showToast(
            'Suggerimento non accettato',
            'La modifica non è stata applicata. Riprova.',
            'destructive',
          );
          return;
        }
      } else {
        let added: Awaited<ReturnType<typeof itemActions.handleAddItemConfirmed>>;
        try {
          added = await itemActions.handleAddItemConfirmed(suitcase.id, name, category, {
            accepted_from_ai: true,
            is_ai_suggestion: false,
          });
        } catch (error: unknown) {
          console.error('[useSuitcasePanelComposition] Accettazione suggerimento:', error);
          if (readActiveDocumentId() !== originId) return;
          data.showToast(
            'Suggerimento non accettato',
            'L’oggetto non è stato aggiunto. Riprova.',
            'destructive',
          );
          return;
        }
        if (readActiveDocumentId() !== originId) return;
        if (!added) return;
      }

      if (readActiveDocumentId() !== originId) return;
      data.setAiSuggestions((prev) =>
        prev.map((suggestion) =>
          normalizeItemName(suggestion.name) === normalizedName &&
          normalizeCategoryName(suggestion.category) === normalizedCategory
            ? { ...suggestion, status: 'accepted' as const }
            : suggestion,
        ),
      );
    },
    [
      data.setAiSuggestions,
      data.showToast,
      itemActions,
      readActiveDocumentId,
      resolveActiveSuitcase,
    ],
  );

  const handleRejectAiSuggestion = useCallback(
    async (name: string, category: string) => {
      const suitcase = resolveActiveSuitcase();
      if (!suitcase) return;
      const originId = suitcase.id;

      const normalizedName = normalizeItemName(name);
      const normalizedCategory = normalizeCategoryName(category);
      try {
        await data.mutations.rejectItem(originId, { name, category });
      } catch (error: unknown) {
        console.error('[useSuitcasePanelComposition] Rifiuto suggerimento:', error);
        if (readActiveDocumentId() !== originId) return;
        data.showToast(
          'Suggerimento non rifiutato',
          'Lo stato del suggerimento non è stato aggiornato. Riprova.',
          'destructive',
        );
        return;
      }
      if (readActiveDocumentId() !== originId) return;
      data.setAiSuggestions((prev) =>
        prev.map((suggestion) =>
          normalizeItemName(suggestion.name) === normalizedName &&
          normalizeCategoryName(suggestion.category) === normalizedCategory
            ? { ...suggestion, status: 'rejected' as const }
            : suggestion,
        ),
      );
      if (readActiveDocumentId() !== originId) return;
      try {
        await data.fetchBlacklist({ force: true });
      } catch (error: unknown) {
        console.error('[useSuitcasePanelComposition] Aggiornamento blacklist:', error);
      }
    },
    [
      data.fetchBlacklist,
      data.mutations,
      data.setAiSuggestions,
      data.showToast,
      readActiveDocumentId,
      resolveActiveSuitcase,
    ],
  );

  const handleActivateOptionalCategory = useCallback(
    async (categoryId: string) => {
      const suitcase = data.activeSuitcase;
      if (!suitcase) return;
      const suitcaseId = suitcase.id;
      const categoryName = Object.entries(CATEGORY_ID_MAP).find(([, id]) => id === categoryId)?.[0];
      if (!categoryName) {
        console.error(
          '[useSuitcasePanelComposition] Categoria opzionale senza corrispondenza standard:',
          categoryId,
        );
        data.showToast(
          'Oggetti non generati',
          'La categoria non corrisponde a una categoria standard. Non è stata attivata e nessun oggetto è stato aggiunto.',
          'destructive',
        );
        return;
      }
      if (readActiveDocumentId() !== suitcaseId) return;

      const { setup } = materializeCategorySetupForWrite(suitcase);
      const nextSetup = enableOptionalSystemCategory(setup, categoryId);
      activateOptionalCategory(categoryId);
      let seedItems: Awaited<ReturnType<typeof buildMissingStandardSeedItems>>;
      try {
        seedItems = await buildMissingStandardSeedItems(suitcase, nextSetup);
      } catch (error: unknown) {
        if (readActiveDocumentId() !== suitcaseId) return;
        console.error('[useSuitcasePanelComposition] Generazione oggetti categoria:', error);
        data.showToast(
          'Oggetti non generati',
          'La categoria è stata attivata, ma gli oggetti standard non sono stati aggiunti.',
          'destructive',
        );
        return;
      }
      if (readActiveDocumentId() !== suitcaseId) return;
      const toAdd = seedItems.filter(
        (item) => normalizeCategoryName(item.category) === categoryName,
      );
      if (toAdd.length === 0) {
        data.showToast(
          'Categoria attiva',
          'Non ci sono oggetti standard mancanti per questa categoria.',
          'neutral',
        );
        return;
      }

      for (const item of toAdd) {
        if (readActiveDocumentId() !== suitcaseId) return;
        try {
          const added = await itemActions.handleAddItemConfirmed(
            suitcaseId,
            item.name,
            item.category,
          );
          if (readActiveDocumentId() !== suitcaseId) return;
          if (!added) {
            data.showToast(
              'Oggetti non completati',
              'La categoria è attiva, ma non tutti gli oggetti standard sono stati aggiunti.',
              'destructive',
            );
            return;
          }
        } catch (error: unknown) {
          if (readActiveDocumentId() !== suitcaseId) return;
          console.error('[useSuitcasePanelComposition] Inserimento oggetti categoria:', error);
          data.showToast(
            'Oggetti non completati',
            'La categoria è attiva, ma non tutti gli oggetti standard sono stati aggiunti.',
            'destructive',
          );
          return;
        }
      }
    },
    [
      data.activeSuitcase,
      data.showToast,
      activateOptionalCategory,
      itemActions,
      readActiveDocumentId,
    ],
  );
  return { handleAcceptAiSuggestion, handleRejectAiSuggestion, handleActivateOptionalCategory };
}
