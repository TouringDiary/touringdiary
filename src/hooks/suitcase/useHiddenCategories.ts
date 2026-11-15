import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  countRestorableHiddenCategories,
  enableOptionalSystemCategory,
  isSystemCategoryId,
  materializeCategorySetupForWrite,
  moveCategoryInDisplayOrder,
  removeDismissedCategoryId,
  setCategoryEnabled,
} from '@/domain/packing/categorySetup';
import type { CategorySetupMap } from '@/domain/packing/categorySetupTypes';
import { persistCategoryVisibilityAsync } from '@/services/suitcase/packingSeedService';

const sameIdOrder = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((id, index) => id === right[index]);

const nextActivatedOptionalSetup = (
  setup: CategorySetupMap,
  categoryId: string,
): CategorySetupMap => {
  const entry = setup[categoryId];
  if (entry?.enabled === true && entry.seeded === true) return setup;
  return enableOptionalSystemCategory(setup, categoryId);
};

const nextDismissedWithoutCategory = (dismissedIds: string[], categoryId: string): string[] => {
  if (!dismissedIds.includes(categoryId)) return dismissedIds;
  return removeDismissedCategoryId(dismissedIds, categoryId);
};

const nextMovedDisplayOrder = (
  order: string[],
  categoryId: string,
  direction: 'up' | 'down',
  visibleIds: string[],
): string[] => {
  const next = moveCategoryInDisplayOrder(order, categoryId, direction, visibleIds);
  return sameIdOrder(order, next) ? order : next;
};

const nextDisplayOrderAtIndex = (
  current: string[],
  categoryId: string,
  targetIndex: number,
  visibleIds: string[],
): string[] => {
  const visibleSet = new Set(visibleIds);
  const baseOrder =
    current.length > 0
      ? [...current]
      : visibleIds.filter((id, idx, arr) => arr.indexOf(id) === idx);

  for (const id of visibleIds) {
    if (!baseOrder.includes(id)) baseOrder.push(id);
  }

  const working = baseOrder.filter((id) => visibleSet.has(id));
  const currentIdx = working.indexOf(categoryId);
  if (
    currentIdx === -1 ||
    targetIndex < 0 ||
    targetIndex >= working.length ||
    currentIdx === targetIndex
  ) {
    return current;
  }

  const nextWorking = working.filter((id) => id !== categoryId);
  nextWorking.splice(targetIndex, 0, categoryId);

  const workingSet = new Set(working);
  const nextOrder: string[] = [];
  let writeIndex = 0;
  for (const id of baseOrder) {
    if (workingSet.has(id)) {
      const nextId = nextWorking[writeIndex];
      if (nextId === undefined) return current;
      nextOrder.push(nextId);
      writeIndex += 1;
    } else {
      nextOrder.push(id);
    }
  }
  while (writeIndex < nextWorking.length) {
    const nextId = nextWorking[writeIndex];
    if (nextId === undefined) return current;
    nextOrder.push(nextId);
    writeIndex += 1;
  }
  if (sameIdOrder(current, nextOrder)) return current;
  return nextOrder;
};

const nextShownCategorySetup = (setup: CategorySetupMap): CategorySetupMap => {
  let nextSetup = setup;
  for (const categoryId of Object.keys(setup)) {
    if (setup[categoryId]?.enabled === false) {
      nextSetup = setCategoryEnabled(nextSetup, categoryId, true);
    }
  }
  return nextSetup;
};

const nextShownCustomHiddenIds = (hiddenIds: string[]): string[] =>
  hiddenIds.length === 0 ? hiddenIds : [];

import type { Suitcase, SuitcaseUiState } from '@/types/suitcase';
import {
  getGuestSuitcase,
  isDraftWorkspaceId,
  saveGuestSuitcase,
} from '@/utils/guestSuitcaseHelper';
import { isTdTemplate } from '@/utils/suitcaseDomain';

export type CategoryVisibilityPatch = Pick<
  SuitcaseUiState,
  'category_setup' | 'hidden_category_ids' | 'dismissed_category_ids' | 'category_display_order'
>;

const isJsonRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const canonicalJson = (value: unknown): string | null => {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(value) : null;
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (let index = 0; index < value.length; index += 1) {
      if (!Object.hasOwn(value, index)) return null;
      const encoded = canonicalJson(value[index]);
      if (encoded === null) return null;
      parts.push(encoded);
    }
    return `[${parts.join(',')}]`;
  }
  if (isJsonRecord(value)) {
    const parts: string[] = [];
    for (const key of Object.keys(value).sort()) {
      const encoded = canonicalJson(value[key]);
      if (encoded === null) return null;
      parts.push(`${JSON.stringify(key)}:${encoded}`);
    }
    return `{${parts.join(',')}}`;
  }
  return null;
};

const sameCanonical = (left: string | null, right: string | null): boolean =>
  left !== null && left === right;

const visibilitySnapshot = (state: SuitcaseUiState | null | undefined): string | null =>
  canonicalJson({
    category_setup: state?.category_setup,
    hidden_category_ids: state?.hidden_category_ids,
    dismissed_category_ids: state?.dismissed_category_ids,
    category_display_order: state?.category_display_order,
  });

/**
 * Gestisce visibilità categorie via category_setup.enabled (sistema)
 * e hidden_category_ids (solo categorie custom).
 */
export const useHiddenCategories = (
  suitcaseId: string | undefined,
  suitcase: Suitcase | undefined,
  onSync?: (patch: CategoryVisibilityPatch) => void,
) => {
  const materialized = useMemo(
    () =>
      suitcase
        ? materializeCategorySetupForWrite(suitcase)
        : {
            setup: {},
            hidden_category_ids: [],
            dismissed_category_ids: [],
            category_display_order: [],
          },
    [suitcase],
  );

  const [categorySetup, setCategorySetup] = useState<CategorySetupMap>(materialized.setup);
  const [customHiddenIds, setCustomHiddenIds] = useState<string[]>(
    materialized.hidden_category_ids,
  );
  const [dismissedIds, setDismissedIds] = useState<string[]>(materialized.dismissed_category_ids);
  const [displayOrder, setDisplayOrder] = useState<string[]>(materialized.category_display_order);
  const [appliedSuitcaseId, setAppliedSuitcaseId] = useState<string | undefined>(suitcase?.id);
  const categorySetupRef = useRef(categorySetup);
  const customHiddenIdsRef = useRef(customHiddenIds);
  const dismissedIdsRef = useRef(dismissedIds);
  const displayOrderRef = useRef(displayOrder);
  const categorySetupCommittedRef = useRef(categorySetup);
  const customHiddenIdsCommittedRef = useRef(customHiddenIds);
  const dismissedIdsCommittedRef = useRef(dismissedIds);
  const displayOrderCommittedRef = useRef(displayOrder);
  const isInitialMount = useRef(true);
  const acceptedMaterializedRef = useRef<string | null>(null);
  const userPendingVisibilityRef = useRef(false);
  const remoteWriteChainRef = useRef<Promise<void>>(Promise.resolve());
  const remoteGenerationRef = useRef(new Map<string, number>());
  const pendingRemoteVisibilityRef = useRef(new Map<string, CategoryVisibilityPatch>());
  const syncedVisibilityRef = useRef<{ suitcaseId: string; signature: string } | null>(null);
  const failedVisibilityRef = useRef<{ suitcaseId: string; signature: string } | null>(null);
  const visibilityRetryTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const editGenerationRef = useRef(0);
  const publishedGenerationRef = useRef(0);
  const confirmedGenerationRef = useRef(0);
  const bindingGenerationRef = useRef(0);
  const boundSuitcaseIdRef = useRef<string | undefined>(suitcase?.id);
  const appliedSuitcaseIdRef = useRef<string | undefined>(appliedSuitcaseId);
  useLayoutEffect(() => {
    appliedSuitcaseIdRef.current = appliedSuitcaseId;
  }, [appliedSuitcaseId]);
  useLayoutEffect(() => {
    if (boundSuitcaseIdRef.current === suitcase?.id) return;
    const previousSuitcaseId = boundSuitcaseIdRef.current;
    boundSuitcaseIdRef.current = suitcase?.id;
    bindingGenerationRef.current += 1;
    if (previousSuitcaseId !== undefined) {
      pendingRemoteVisibilityRef.current.delete(previousSuitcaseId);
      remoteGenerationRef.current.delete(previousSuitcaseId);
    }
  }, [suitcase?.id]);

  const noteLocalEdit = useCallback(() => {
    editGenerationRef.current += 1;
    userPendingVisibilityRef.current = true;
  }, []);

  const adoptCommittedVisibility = useCallback(
    (setup: CategorySetupMap, hiddenIds: string[], dismissed: string[], order: string[]) => {
      categorySetupRef.current = setup;
      categorySetupCommittedRef.current = setup;
      customHiddenIdsRef.current = hiddenIds;
      customHiddenIdsCommittedRef.current = hiddenIds;
      dismissedIdsRef.current = dismissed;
      dismissedIdsCommittedRef.current = dismissed;
      displayOrderRef.current = order;
      displayOrderCommittedRef.current = order;
    },
    [],
  );

  useLayoutEffect(() => {
    if (categorySetupRef.current === categorySetupCommittedRef.current) {
      categorySetupRef.current = categorySetup;
    }
    categorySetupCommittedRef.current = categorySetup;
    if (customHiddenIdsRef.current === customHiddenIdsCommittedRef.current) {
      customHiddenIdsRef.current = customHiddenIds;
    }
    customHiddenIdsCommittedRef.current = customHiddenIds;
    if (dismissedIdsRef.current === dismissedIdsCommittedRef.current) {
      dismissedIdsRef.current = dismissedIds;
    }
    dismissedIdsCommittedRef.current = dismissedIds;
    if (displayOrderRef.current === displayOrderCommittedRef.current) {
      displayOrderRef.current = displayOrder;
    }
    displayOrderCommittedRef.current = displayOrder;
  }, [categorySetup, customHiddenIds, dismissedIds, displayOrder]);

  useEffect(() => {
    const incomingId = suitcase?.id;
    const incoming = canonicalJson({
      category_setup: materialized.setup,
      hidden_category_ids: materialized.hidden_category_ids,
      dismissed_category_ids: materialized.dismissed_category_ids,
      category_display_order: materialized.category_display_order,
    });
    if (incoming === null) return;
    if (incomingId !== appliedSuitcaseId) {
      adoptCommittedVisibility(
        materialized.setup,
        materialized.hidden_category_ids,
        materialized.dismissed_category_ids,
        materialized.category_display_order,
      );
      setCategorySetup(materialized.setup);
      setCustomHiddenIds(materialized.hidden_category_ids);
      setDismissedIds(materialized.dismissed_category_ids);
      setDisplayOrder(materialized.category_display_order);
      setAppliedSuitcaseId(incomingId);
      acceptedMaterializedRef.current = incoming;
      userPendingVisibilityRef.current = false;
      editGenerationRef.current = 0;
      publishedGenerationRef.current = 0;
      confirmedGenerationRef.current = 0;
      syncedVisibilityRef.current = null;
      failedVisibilityRef.current = null;
      if (visibilityRetryTimerRef.current !== undefined) {
        clearTimeout(visibilityRetryTimerRef.current);
        visibilityRetryTimerRef.current = undefined;
      }
      return;
    }

    const local = canonicalJson({
      category_setup: categorySetup,
      hidden_category_ids: customHiddenIds,
      dismissed_category_ids: dismissedIds,
      category_display_order: displayOrder,
    });
    const accepted = acceptedMaterializedRef.current;
    const editGeneration = editGenerationRef.current;
    const hasUnconfirmedEdit = editGeneration !== confirmedGenerationRef.current;
    if (hasUnconfirmedEdit && !sameCanonical(local, incoming)) {
      userPendingVisibilityRef.current = true;
      return;
    }
    if (hasUnconfirmedEdit && sameCanonical(local, incoming)) {
      if (publishedGenerationRef.current === editGeneration || sameCanonical(local, accepted)) {
        confirmedGenerationRef.current = editGeneration;
        userPendingVisibilityRef.current = false;
        acceptedMaterializedRef.current = incoming;
        return;
      }
      userPendingVisibilityRef.current = true;
      return;
    }

    userPendingVisibilityRef.current = false;

    if (!sameCanonical(local, incoming)) {
      adoptCommittedVisibility(
        materialized.setup,
        materialized.hidden_category_ids,
        materialized.dismissed_category_ids,
        materialized.category_display_order,
      );
      setCategorySetup(materialized.setup);
      setCustomHiddenIds(materialized.hidden_category_ids);
      setDismissedIds(materialized.dismissed_category_ids);
      setDisplayOrder(materialized.category_display_order);
    }
    acceptedMaterializedRef.current = incoming;
  }, [
    adoptCommittedVisibility,
    appliedSuitcaseId,
    categorySetup,
    customHiddenIds,
    dismissedIds,
    displayOrder,
    materialized.category_display_order,
    materialized.dismissed_category_ids,
    materialized.hidden_category_ids,
    materialized.setup,
    suitcase?.id,
  ]);

  useEffect(() => {
    return () => {
      if (visibilityRetryTimerRef.current !== undefined) {
        clearTimeout(visibilityRetryTimerRef.current);
        visibilityRetryTimerRef.current = undefined;
      }
    };
  }, []);

  const localStateMatchesSuitcase =
    suitcaseId !== undefined && suitcase?.id === suitcaseId && appliedSuitcaseId === suitcaseId;

  useEffect(() => {
    if (!userPendingVisibilityRef.current || !localStateMatchesSuitcase || !onSync) return;
    if (suitcaseId === undefined) return;
    const patch: CategoryVisibilityPatch = {
      category_setup: categorySetup,
      hidden_category_ids: customHiddenIds,
      dismissed_category_ids: dismissedIds,
      category_display_order: displayOrder,
    };
    const signature = canonicalJson(patch);
    if (signature === null) return;
    const sameSuitcase = (record: { suitcaseId: string; signature: string } | null) =>
      record?.suitcaseId === suitcaseId && record.signature === signature;
    const generation = editGenerationRef.current;
    const binding = bindingGenerationRef.current;
    const publish = () => {
      onSync(patch);
      publishedGenerationRef.current = generation;
      syncedVisibilityRef.current = { suitcaseId, signature };
      failedVisibilityRef.current = null;
    };
    const attemptStillCurrent = () =>
      bindingGenerationRef.current === binding &&
      appliedSuitcaseIdRef.current === suitcaseId &&
      editGenerationRef.current === generation &&
      userPendingVisibilityRef.current &&
      sameSuitcase(failedVisibilityRef.current);
    const scheduleRetry = () => {
      if (visibilityRetryTimerRef.current !== undefined) return;
      visibilityRetryTimerRef.current = setTimeout(() => {
        visibilityRetryTimerRef.current = undefined;
        if (!attemptStillCurrent()) return;
        try {
          publish();
        } catch (retryError: unknown) {
          console.error('[useHiddenCategories] Sincronizzazione locale non applicata:', retryError);
        }
      }, 800);
    };
    if (
      publishedGenerationRef.current === generation &&
      sameSuitcase(syncedVisibilityRef.current) &&
      failedVisibilityRef.current === null
    ) {
      return;
    }
    if (sameSuitcase(failedVisibilityRef.current)) {
      scheduleRetry();
      return;
    }
    if (visibilityRetryTimerRef.current !== undefined) {
      clearTimeout(visibilityRetryTimerRef.current);
      visibilityRetryTimerRef.current = undefined;
    }
    try {
      publish();
    } catch (error: unknown) {
      console.error('[useHiddenCategories] Sincronizzazione locale non applicata:', error);
      failedVisibilityRef.current = { suitcaseId, signature };
      scheduleRetry();
    }
  }, [
    categorySetup,
    customHiddenIds,
    dismissedIds,
    displayOrder,
    localStateMatchesSuitcase,
    onSync,
    suitcaseId,
  ]);

  const toggleCategory = useCallback(
    (categoryId: string) => {
      if (!localStateMatchesSuitcase) return;
      noteLocalEdit();
      if (isSystemCategoryId(categoryId)) {
        const next = setCategoryEnabled(
          categorySetupRef.current,
          categoryId,
          categorySetupRef.current[categoryId]?.enabled === false,
        );
        categorySetupRef.current = next;
        setCategorySetup((current) =>
          setCategoryEnabled(current, categoryId, current[categoryId]?.enabled === false),
        );
        return;
      }

      const currentHidden = customHiddenIdsRef.current;
      const nextHidden = currentHidden.includes(categoryId)
        ? currentHidden.filter((id) => id !== categoryId)
        : [...currentHidden, categoryId];
      customHiddenIdsRef.current = nextHidden;
      setCustomHiddenIds((current) =>
        current.includes(categoryId)
          ? current.filter((id) => id !== categoryId)
          : [...current, categoryId],
      );
    },
    [localStateMatchesSuitcase, noteLocalEdit],
  );

  const activateOptionalCategory = useCallback(
    (categoryId: string) => {
      if (!localStateMatchesSuitcase) return;
      const nextSetup = nextActivatedOptionalSetup(categorySetupRef.current, categoryId);
      const nextDismissed = nextDismissedWithoutCategory(dismissedIdsRef.current, categoryId);
      const setupChanged = nextSetup !== categorySetupRef.current;
      const dismissedChanged = nextDismissed !== dismissedIdsRef.current;
      if (!setupChanged && !dismissedChanged) return;
      if (setupChanged) {
        categorySetupRef.current = nextSetup;
        setCategorySetup((current) => nextActivatedOptionalSetup(current, categoryId));
      }
      if (dismissedChanged) {
        dismissedIdsRef.current = nextDismissed;
        setDismissedIds((current) => nextDismissedWithoutCategory(current, categoryId));
      }
      noteLocalEdit();
    },
    [localStateMatchesSuitcase, noteLocalEdit],
  );

  const moveCategory = useCallback(
    (categoryId: string, direction: 'up' | 'down', visibleIds: string[]) => {
      if (!localStateMatchesSuitcase) return;
      const next = nextMovedDisplayOrder(
        displayOrderRef.current,
        categoryId,
        direction,
        visibleIds,
      );
      if (next === displayOrderRef.current) return;
      displayOrderRef.current = next;
      setDisplayOrder((current) =>
        nextMovedDisplayOrder(current, categoryId, direction, visibleIds),
      );
      noteLocalEdit();
    },
    [localStateMatchesSuitcase, noteLocalEdit],
  );

  const reorderCategoryToIndex = useCallback(
    (categoryId: string, targetIndex: number, visibleIds: string[]) => {
      if (!localStateMatchesSuitcase) return;
      const next = nextDisplayOrderAtIndex(
        displayOrderRef.current,
        categoryId,
        targetIndex,
        visibleIds,
      );
      if (next === displayOrderRef.current) return;
      displayOrderRef.current = next;
      setDisplayOrder((current) =>
        nextDisplayOrderAtIndex(current, categoryId, targetIndex, visibleIds),
      );
      noteLocalEdit();
    },
    [localStateMatchesSuitcase, noteLocalEdit],
  );

  const showAll = useCallback(() => {
    if (!localStateMatchesSuitcase) return;
    const nextSetup = nextShownCategorySetup(categorySetupRef.current);
    const nextHidden = nextShownCustomHiddenIds(customHiddenIdsRef.current);
    const setupChanged = nextSetup !== categorySetupRef.current;
    const hiddenChanged = nextHidden !== customHiddenIdsRef.current;
    if (!setupChanged && !hiddenChanged) return;
    if (setupChanged) {
      categorySetupRef.current = nextSetup;
      setCategorySetup((current) => nextShownCategorySetup(current));
    }
    if (hiddenChanged) {
      customHiddenIdsRef.current = nextHidden;
      setCustomHiddenIds((current) => nextShownCustomHiddenIds(current));
    }
    noteLocalEdit();
  }, [localStateMatchesSuitcase, noteLocalEdit]);

  const isHidden = useCallback(
    (categoryId: string) => {
      if (isSystemCategoryId(categoryId)) {
        return categorySetup[categoryId]?.enabled === false;
      }
      return customHiddenIds.includes(categoryId);
    },
    [categorySetup, customHiddenIds],
  );

  const hiddenIds = useMemo(() => {
    const disabledSystemIds = Object.entries(categorySetup)
      .filter(([, entry]) => entry.enabled === false)
      .map(([id]) => id);
    return [...disabledSystemIds, ...customHiddenIds];
  }, [categorySetup, customHiddenIds]);

  const restorableHiddenCount = useMemo(() => {
    if (!suitcase) return 0;
    const withState: Suitcase = {
      ...suitcase,
      ui_state: {
        ...suitcase.ui_state,
        category_setup: categorySetup,
        hidden_category_ids: customHiddenIds,
        dismissed_category_ids: dismissedIds,
        category_display_order: displayOrder,
      },
    };
    return countRestorableHiddenCategories(withState, isHidden);
  }, [suitcase, categorySetup, customHiddenIds, dismissedIds, displayOrder, isHidden]);

  const isTemplateDocument = suitcase !== undefined && isTdTemplate(suitcase);
  const suitcaseMatchesRequest = suitcase !== undefined && suitcase.id === suitcaseId;
  const materializedSignature = canonicalJson({
    category_setup: materialized.setup,
    hidden_category_ids: materialized.hidden_category_ids,
    dismissed_category_ids: materialized.dismissed_category_ids,
    category_display_order: materialized.category_display_order,
  });

  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }

    if (!suitcaseId || !suitcaseMatchesRequest || isTemplateDocument) return;
    if (appliedSuitcaseId !== suitcaseId) return;

    const patch: CategoryVisibilityPatch = {
      category_setup: categorySetup,
      hidden_category_ids: customHiddenIds,
      dismissed_category_ids: dismissedIds,
      category_display_order: displayOrder,
    };
    const patchSignature = canonicalJson(patch);
    if (patchSignature === null || sameCanonical(patchSignature, materializedSignature)) return;

    if (isDraftWorkspaceId(suitcaseId)) {
      let baselineVisibility: string | null;
      try {
        const draftAtSchedule = getGuestSuitcase();
        if (!draftAtSchedule || draftAtSchedule.id !== suitcaseId) return;
        baselineVisibility = visibilitySnapshot(draftAtSchedule.ui_state);
      } catch (error: unknown) {
        console.error('[useHiddenCategories] Lettura bozza non disponibile:', error);
        return;
      }
      const patchVisibility = canonicalJson(patch);
      if (patchVisibility === null || sameCanonical(baselineVisibility, patchVisibility)) return;

      const bindingAtSchedule = bindingGenerationRef.current;
      const timers: ReturnType<typeof setTimeout>[] = [];
      let writeRetried = false;
      const attemptStillCurrent = () =>
        bindingGenerationRef.current === bindingAtSchedule &&
        appliedSuitcaseIdRef.current === suitcaseId;
      const scheduleAttempt = (delay: number, run: () => void) => {
        const timer = setTimeout(() => {
          if (!attemptStillCurrent()) return;
          run();
        }, delay);
        timers.push(timer);
      };
      const writeIfUnchanged = (allowDeferredLook: boolean) => {
        if (!attemptStillCurrent()) return;
        try {
          const draft = getGuestSuitcase();
          if (!draft || draft.id !== suitcaseId) return;
          const currentVisibility = visibilitySnapshot(draft.ui_state);
          if (sameCanonical(currentVisibility, patchVisibility)) return;
          if (!sameCanonical(currentVisibility, baselineVisibility)) {
            if (allowDeferredLook) {
              scheduleAttempt(800, () => writeIfUnchanged(false));
              return;
            }
            console.error(
              '[useHiddenCategories] La bozza è cambiata prima della scrittura. Aggiornamento non applicato.',
            );
            return;
          }
          const nextDraft = {
            ...draft,
            ui_state: {
              ...draft.ui_state,
              ...patch,
            },
          };
          if (!attemptStillCurrent()) return;
          let writeError: unknown;
          try {
            saveGuestSuitcase(nextDraft);
          } catch (error: unknown) {
            writeError = error;
          }
          try {
            const written = getGuestSuitcase();
            if (
              written?.id === suitcaseId &&
              sameCanonical(visibilitySnapshot(written.ui_state), patchVisibility)
            ) {
              return;
            }
          } catch (error: unknown) {
            console.error('[useHiddenCategories] Verifica della bozza non disponibile:', error);
            return;
          }
          if (!writeRetried) {
            writeRetried = true;
            scheduleAttempt(800, () => writeIfUnchanged(false));
            return;
          }
          if (writeError !== undefined) {
            console.error('[useHiddenCategories] Bozza non aggiornata:', writeError);
            return;
          }
          console.error('[useHiddenCategories] Scrittura della bozza non verificata.');
        } catch (error: unknown) {
          console.error('[useHiddenCategories] Bozza non aggiornata:', error);
        }
      };

      scheduleAttempt(800, () => writeIfUnchanged(true));
      return () => {
        for (const timer of timers) clearTimeout(timer);
      };
    }

    if (onSync) return;

    const targetSuitcaseId = suitcaseId;
    const bindingAtSchedule = bindingGenerationRef.current;
    const timer = setTimeout(() => {
      if (
        bindingGenerationRef.current !== bindingAtSchedule ||
        appliedSuitcaseIdRef.current !== targetSuitcaseId
      ) {
        return;
      }
      const generation = (remoteGenerationRef.current.get(targetSuitcaseId) ?? 0) + 1;
      remoteGenerationRef.current.set(targetSuitcaseId, generation);
      pendingRemoteVisibilityRef.current.set(targetSuitcaseId, patch);
      remoteWriteChainRef.current = remoteWriteChainRef.current
        .catch(() => undefined)
        .then(async () => {
          for (let attempt = 0; attempt < 2; attempt += 1) {
            if (bindingGenerationRef.current !== bindingAtSchedule) return;
            if (appliedSuitcaseIdRef.current !== targetSuitcaseId) return;
            if (remoteGenerationRef.current.get(targetSuitcaseId) !== generation) return;
            const captured = pendingRemoteVisibilityRef.current.get(targetSuitcaseId);
            if (!captured) return;
            pendingRemoteVisibilityRef.current.delete(targetSuitcaseId);
            try {
              await persistCategoryVisibilityAsync(targetSuitcaseId, captured);
              return;
            } catch (error: unknown) {
              console.error('[useHiddenCategories] Errore salvataggio category_setup:', error);
              if (bindingGenerationRef.current !== bindingAtSchedule) return;
              if (appliedSuitcaseIdRef.current !== targetSuitcaseId) return;
              if (remoteGenerationRef.current.get(targetSuitcaseId) !== generation) return;
              if (pendingRemoteVisibilityRef.current.has(targetSuitcaseId)) return;
              if (attempt === 1) return;
              pendingRemoteVisibilityRef.current.set(targetSuitcaseId, captured);
            }
          }
        });
    }, 800);

    return () => clearTimeout(timer);
  }, [
    appliedSuitcaseId,
    categorySetup,
    customHiddenIds,
    dismissedIds,
    displayOrder,
    isTemplateDocument,
    materializedSignature,
    onSync,
    suitcaseId,
    suitcaseMatchesRequest,
  ]);

  return {
    hiddenIds,
    restorableHiddenCount,
    toggleCategory,
    activateOptionalCategory,
    moveCategory,
    reorderCategoryToIndex,
    showAll,
    isHidden,
    categorySetup,
    dismissedIds,
    displayOrder,
  };
};
