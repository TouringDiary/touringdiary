import type {
  DraftLocalRejection,
  Suitcase,
  SuitcaseCategory,
  SuitcaseItem,
  SuitcaseUiState,
} from '@/types/suitcase';
import { isDraftWorkspaceId } from '@/utils/guestSuitcaseHelper';

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Copia il valore come proprietà propria. Non usa l'assegnazione, che per `__proto__` altera il prototipo. */
export const assignOwn = (target: object, key: string, value: unknown) => {
  Object.defineProperty(target, key, {
    configurable: true,
    enumerable: true,
    writable: true,
    value,
  });
};

export const ownValue = (source: Record<string, unknown>, key: string): unknown => {
  if (!Object.hasOwn(source, key)) return undefined;
  return Object.getOwnPropertyDescriptor(source, key)?.value;
};

export const readDenseArray = (value: unknown): unknown[] | null => {
  if (!Array.isArray(value)) return null;
  const copy: unknown[] = [];
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index)) return null;
    copy.push(value[index]);
  }
  return copy;
};

/** Quantità assente, oppure un numero finito maggiore di zero. Zero, negativi e non finiti non sono validi. */
const isStoredItemQuantity = (value: unknown): value is number | null =>
  value === null || (typeof value === 'number' && Number.isFinite(value) && value > 0);

const readOptionalBoolean = (value: unknown): boolean | null | undefined => {
  if (value === undefined) return undefined;
  if (typeof value === 'boolean' || value === null) return value;
  return undefined;
};

const readOptionalString = (value: unknown): string | null | undefined => {
  if (value === undefined) return undefined;
  if (typeof value === 'string' || value === null) return value;
  return undefined;
};

const readCopiedStringArray = (value: unknown): string[] | null => {
  if (!Array.isArray(value)) return null;
  const copy: string[] = [];
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index)) return null;
    const entry: unknown = value[index];
    if (typeof entry !== 'string') return null;
    copy.push(entry);
  }
  return copy;
};

const readStringList = (value: unknown): string[] | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return readCopiedStringArray(value) ?? undefined;
};

const isPresentInvalid = (source: Record<string, unknown>, key: string, accepted: boolean) =>
  Object.hasOwn(source, key) && !accepted;

const readDraftCategory = (value: unknown): SuitcaseCategory | null => {
  if (!isRecord(value)) return null;
  const id = ownValue(value, 'id');
  const name = ownValue(value, 'name');
  if (typeof id !== 'string' || typeof name !== 'string') return null;
  const category: SuitcaseCategory = { id, name };
  if (!Object.hasOwn(value, 'icon_key')) return category;
  const iconKey = ownValue(value, 'icon_key');
  if (iconKey === undefined) return category;
  if (typeof iconKey !== 'string') return null;
  category.icon_key = iconKey;
  return category;
};

const readDraftItem = (value: unknown): SuitcaseItem | null => {
  if (!isRecord(value)) return null;
  const id = ownValue(value, 'id');
  const name = ownValue(value, 'name');
  const categoryName = ownValue(value, 'category');
  if (typeof id !== 'string' || typeof name !== 'string' || typeof categoryName !== 'string') {
    return null;
  }
  const suitcaseId = Object.hasOwn(value, 'suitcase_id')
    ? ownValue(value, 'suitcase_id')
    : undefined;
  if (suitcaseId !== undefined && typeof suitcaseId !== 'string') return null;
  const isChecked = readOptionalBoolean(ownValue(value, 'is_checked'));
  const isAiSuggestion = readOptionalBoolean(ownValue(value, 'is_ai_suggestion'));
  const context = readOptionalString(ownValue(value, 'ai_suggestion_context'));
  const suggestedAt = readOptionalString(ownValue(value, 'suggested_at'));
  const createdAt = readOptionalString(ownValue(value, 'created_at'));
  const affiliateTags = readStringList(ownValue(value, 'affiliate_tags'));
  const poiTriggers = readStringList(ownValue(value, 'poi_triggers'));
  const quantity = ownValue(value, 'quantity');
  const acceptedFromAi = ownValue(value, 'accepted_from_ai');
  if (
    isPresentInvalid(value, 'is_checked', isChecked !== undefined) ||
    isPresentInvalid(value, 'is_ai_suggestion', isAiSuggestion !== undefined) ||
    isPresentInvalid(value, 'ai_suggestion_context', context !== undefined) ||
    isPresentInvalid(value, 'suggested_at', suggestedAt !== undefined) ||
    isPresentInvalid(value, 'created_at', createdAt !== undefined) ||
    isPresentInvalid(value, 'affiliate_tags', affiliateTags !== undefined) ||
    isPresentInvalid(value, 'poi_triggers', poiTriggers !== undefined) ||
    (Object.hasOwn(value, 'quantity') &&
      quantity !== undefined &&
      !isStoredItemQuantity(quantity)) ||
    (Object.hasOwn(value, 'accepted_from_ai') &&
      acceptedFromAi !== undefined &&
      typeof acceptedFromAi !== 'boolean')
  ) {
    return null;
  }
  let customCategories: SuitcaseCategory[] | undefined;
  if (Object.hasOwn(value, 'custom_categories')) {
    const categories = readCategoryList(ownValue(value, 'custom_categories'));
    if (!categories) return null;
    customCategories = categories;
  }
  const item: SuitcaseItem = {
    id,
    name,
    category: categoryName,
  };
  if (typeof suitcaseId === 'string') item.suitcase_id = suitcaseId;
  if (isChecked !== undefined) item.is_checked = isChecked;
  if (isAiSuggestion !== undefined) item.is_ai_suggestion = isAiSuggestion;
  if (Object.hasOwn(value, 'quantity') && isStoredItemQuantity(quantity)) {
    item.quantity = quantity;
  }
  if (context !== undefined) item.ai_suggestion_context = context;
  if (suggestedAt !== undefined) item.suggested_at = suggestedAt;
  if (createdAt !== undefined) item.created_at = createdAt;
  if (typeof acceptedFromAi === 'boolean') item.accepted_from_ai = acceptedFromAi;
  if (affiliateTags !== undefined) item.affiliate_tags = affiliateTags;
  if (poiTriggers !== undefined) item.poi_triggers = poiTriggers;
  if (customCategories) item.custom_categories = customCategories;
  return item;
};

const readDraftRejection = (value: unknown): DraftLocalRejection | null => {
  if (!isRecord(value)) return null;
  const id = ownValue(value, 'id');
  const name = ownValue(value, 'name');
  const categoryName = ownValue(value, 'category');
  const createdAt = ownValue(value, 'created_at');
  const context = readOptionalString(ownValue(value, 'ai_suggestion_context'));
  if (
    typeof id !== 'string' ||
    typeof name !== 'string' ||
    typeof categoryName !== 'string' ||
    typeof createdAt !== 'string' ||
    isPresentInvalid(value, 'ai_suggestion_context', context !== undefined)
  ) {
    return null;
  }
  const rejection: DraftLocalRejection = {
    id,
    name,
    category: categoryName,
    created_at: createdAt,
  };
  if (context !== undefined) rejection.ai_suggestion_context = context;
  return rejection;
};

const readStringArrayField = (value: unknown): string[] | null => readCopiedStringArray(value);

const readDraftUiState = (value: unknown): SuitcaseUiState | null => {
  if (!isRecord(value)) return null;
  const hidden = readStringArrayField(ownValue(value, 'hidden_category_ids'));
  if (!hidden) return null;
  const state: SuitcaseUiState = { hidden_category_ids: hidden };
  if (Object.hasOwn(value, 'dismissed_category_ids')) {
    const dismissed = readStringArrayField(ownValue(value, 'dismissed_category_ids'));
    if (!dismissed) return null;
    state.dismissed_category_ids = dismissed;
  }
  if (Object.hasOwn(value, 'category_display_order')) {
    const order = readStringArrayField(ownValue(value, 'category_display_order'));
    if (!order) return null;
    state.category_display_order = order;
  }
  if (Object.hasOwn(value, 'category_setup')) {
    const setupValue = ownValue(value, 'category_setup');
    if (!isRecord(setupValue)) return null;
    const setup: Record<string, { enabled: boolean; seeded: boolean }> = {};
    for (const [key, entry] of Object.entries(setupValue)) {
      if (!isRecord(entry)) return null;
      const enabled = ownValue(entry, 'enabled');
      const seeded = ownValue(entry, 'seeded');
      if (typeof enabled !== 'boolean' || typeof seeded !== 'boolean') return null;
      assignOwn(setup, key, { enabled, seeded });
    }
    state.category_setup = setup;
  }
  if (Object.hasOwn(value, 'item_display_order')) {
    const orderValue = ownValue(value, 'item_display_order');
    if (!isRecord(orderValue)) return null;
    const order: Record<string, string[]> = {};
    for (const [key, entry] of Object.entries(orderValue)) {
      const names = readStringArrayField(entry);
      if (!names) return null;
      assignOwn(order, key, names);
    }
    state.item_display_order = order;
  }
  return state;
};

const readCategoryList = (value: unknown): SuitcaseCategory[] | null => {
  const entries = readDenseArray(value);
  if (!entries) return null;
  const categories: SuitcaseCategory[] = [];
  for (const entry of entries) {
    const category = readDraftCategory(entry);
    if (!category) return null;
    categories.push(category);
  }
  return categories;
};

const readItemList = (value: unknown): SuitcaseItem[] | null => {
  const entries = readDenseArray(value);
  if (!entries) return null;
  const items: SuitcaseItem[] = [];
  for (const entry of entries) {
    const item = readDraftItem(entry);
    if (!item) return null;
    items.push(item);
  }
  return items;
};

const readRejectionList = (value: unknown): DraftLocalRejection[] | null => {
  const entries = readDenseArray(value);
  if (!entries) return null;
  const rejections: DraftLocalRejection[] = [];
  for (const entry of entries) {
    const rejection = readDraftRejection(entry);
    if (!rejection) return null;
    rejections.push(rejection);
  }
  return rejections;
};

const readItineraryLinks = (value: unknown): { itinerary_id: string }[] | null => {
  const entries = readDenseArray(value);
  if (!entries) return null;
  const links: { itinerary_id: string }[] = [];
  for (const entry of entries) {
    if (!isRecord(entry)) return null;
    const itineraryId = ownValue(entry, 'itinerary_id');
    if (typeof itineraryId !== 'string') return null;
    links.push({ itinerary_id: itineraryId });
  }
  return links;
};

const readPresentNullableString = (
  record: Record<string, unknown>,
  key: string,
): { accepted: true; value?: string | null } | { accepted: false } => {
  if (!Object.hasOwn(record, key)) return { accepted: true };
  const value = ownValue(record, key);
  if (value === undefined) return { accepted: true };
  if (typeof value === 'string' || value === null) return { accepted: true, value };
  return { accepted: false };
};

/**
 * Ricostruisce il modello applicativo.
 * Una proprietà opzionale con valore `undefined` è assenza: il mapper remoto assegna
 * `undefined` ai campi nullable del database. `null` resta `null` solo dove il modello lo prevede.
 */
const readSuitcaseModel = (parsed: unknown): Suitcase | null => {
  if (!isRecord(parsed)) return null;
  const id = ownValue(parsed, 'id');
  const title = ownValue(parsed, 'title');
  const icon = ownValue(parsed, 'icon');
  const ownerId = ownValue(parsed, 'user_id');
  if (typeof id !== 'string' || typeof title !== 'string' || typeof icon !== 'string') return null;
  if (!Object.hasOwn(parsed, 'user_id') || (ownerId !== null && typeof ownerId !== 'string')) {
    return null;
  }
  const createdAt = ownValue(parsed, 'created_at');
  const updatedAt = ownValue(parsed, 'updated_at');
  if (
    Object.hasOwn(parsed, 'created_at') &&
    createdAt !== undefined &&
    typeof createdAt !== 'string'
  ) {
    return null;
  }
  if (
    Object.hasOwn(parsed, 'updated_at') &&
    updatedAt !== undefined &&
    typeof updatedAt !== 'string'
  ) {
    return null;
  }
  const lastModifiedBy = readPresentNullableString(parsed, 'last_modified_by');
  const createdByName = readPresentNullableString(parsed, 'created_by_name');
  const lastModifiedByName = readPresentNullableString(parsed, 'last_modified_by_name');
  const sourceTemplateId = readPresentNullableString(parsed, 'source_template_id');
  const isTemplate = ownValue(parsed, 'is_template');
  const isUserTemplate = ownValue(parsed, 'is_user_template');
  const workspaceKind = ownValue(parsed, 'workspace_kind');
  if (
    !lastModifiedBy.accepted ||
    !createdByName.accepted ||
    !lastModifiedByName.accepted ||
    !sourceTemplateId.accepted ||
    (Object.hasOwn(parsed, 'is_template') &&
      isTemplate !== undefined &&
      typeof isTemplate !== 'boolean') ||
    (Object.hasOwn(parsed, 'is_user_template') &&
      isUserTemplate !== undefined &&
      typeof isUserTemplate !== 'boolean') ||
    (Object.hasOwn(parsed, 'workspace_kind') &&
      workspaceKind !== undefined &&
      workspaceKind !== 'suitcase' &&
      workspaceKind !== 'user_template')
  ) {
    return null;
  }

  const draft: Suitcase = {
    id,
    title,
    icon,
    user_id: typeof ownerId === 'string' ? ownerId : null,
  };
  if (typeof createdAt === 'string') draft.created_at = createdAt;
  if (typeof updatedAt === 'string') draft.updated_at = updatedAt;
  if (lastModifiedBy.value !== undefined) draft.last_modified_by = lastModifiedBy.value;
  if (createdByName.value !== undefined) draft.created_by_name = createdByName.value;
  if (lastModifiedByName.value !== undefined)
    draft.last_modified_by_name = lastModifiedByName.value;
  if (sourceTemplateId.value !== undefined) draft.source_template_id = sourceTemplateId.value;
  if (typeof isTemplate === 'boolean') draft.is_template = isTemplate;
  if (typeof isUserTemplate === 'boolean') draft.is_user_template = isUserTemplate;
  if (workspaceKind === 'suitcase' || workspaceKind === 'user_template') {
    draft.workspace_kind = workspaceKind;
  }
  if (Object.hasOwn(parsed, 'custom_categories')) {
    const rawCategories = ownValue(parsed, 'custom_categories');
    if (rawCategories !== undefined) {
      const categories = readCategoryList(rawCategories);
      if (!categories) return null;
      draft.custom_categories = categories;
    }
  }
  if (Object.hasOwn(parsed, 'ui_state')) {
    const rawUiState = ownValue(parsed, 'ui_state');
    if (rawUiState !== undefined) {
      const uiState = readDraftUiState(rawUiState);
      if (!uiState) return null;
      draft.ui_state = uiState;
    }
  }
  if (Object.hasOwn(parsed, 'suitcase_items')) {
    const rawItems = ownValue(parsed, 'suitcase_items');
    if (rawItems !== undefined) {
      const items = readItemList(rawItems);
      if (!items) return null;
      draft.suitcase_items = items;
    }
  }
  if (Object.hasOwn(parsed, 'local_rejections')) {
    const rawRejections = ownValue(parsed, 'local_rejections');
    if (rawRejections !== undefined) {
      const rejections = readRejectionList(rawRejections);
      if (!rejections) return null;
      draft.local_rejections = rejections;
    }
  }
  if (Object.hasOwn(parsed, 'itinerary_suitcases')) {
    const rawLinks = ownValue(parsed, 'itinerary_suitcases');
    if (rawLinks !== undefined) {
      const links = readItineraryLinks(rawLinks);
      if (!links) return null;
      draft.itinerary_suitcases = links;
    }
  }
  return draft;
};

/** Accetta solo una bozza con i campi obbligatori del modello. Il JSON grezzo non è una Suitcase. */
export function readStoredDraftSuitcase(raw: string): Suitcase | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error: unknown) {
    console.error('[useUserSuitcases] Bozza locale non interpretabile:', error);
    return null;
  }
  const draft = readSuitcaseModel(parsed);
  if (!draft || !isDraftWorkspaceId(draft.id)) return null;
  return draft;
}

/** Rifiuta l'intero elenco: uno slot vuoto, un duplicato o una bozza doppia non vengono applicati in parte. */
export const readRuntimeSuitcaseList = (value: unknown): Suitcase[] | null => {
  const entries = readDenseArray(value);
  if (!entries) return null;
  const list: Suitcase[] = [];
  const seenIds = new Set<string>();
  let draftCount = 0;
  for (const entry of entries) {
    const suitcase = readSuitcaseModel(entry);
    if (!suitcase || seenIds.has(suitcase.id)) return null;
    seenIds.add(suitcase.id);
    if (isDraftWorkspaceId(suitcase.id)) draftCount += 1;
    if (draftCount > 1) return null;
    list.push(suitcase);
  }
  return list;
};
