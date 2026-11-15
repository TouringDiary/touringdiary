import { getDefaultUiStateForNewEntity } from '@/services/suitcase/packingSeedService';
import type {
  DraftLocalRejection,
  DraftWorkspaceKind,
  Suitcase,
  SuitcaseCategory,
  SuitcaseItem,
  SuitcaseRejection,
  SuitcaseUiState,
} from '../types/suitcase';
import { randomUUID } from './runtimeId';
import { normalizeItemName } from './tagDerivation';

const GUEST_STORAGE_KEY = 'GUEST_LOCAL_SUITCASE';

/** Prefisso ID per workspace temporanee (auth e guest, creazione nuova). */
export const DRAFT_SUITCASE_ID_PREFIX = 'draft-suitcase-';

/** Prefisso legacy — workspace guest create prima della generalizzazione draft. */
export const LEGACY_GUEST_SUITCASE_ID_PREFIX = 'guest-suitcase-';

/** Prefisso ID item in workspace draft (nuove creazioni). */
export const DRAFT_ITEM_ID_PREFIX = 'draft-item-';

/** Prefisso legacy item guest. */
export const LEGACY_GUEST_ITEM_ID_PREFIX = 'guest-item-';

/** Prefisso ID rejection AI in workspace draft (pre-save). */
export const DRAFT_REJECTION_ID_PREFIX = 'draft-rejection-';

/**
 * Item in ingresso a createDraftWorkspaceObject.
 * L'id è opzionale e non è un riferimento da conservare: i chiamanti che copiano
 * una sorgente lo rimuovono con toDraftWorkspaceSeedItems. Il factory assegna
 * sempre un nuovo draft-item-*. L'ordine visibile usa i nomi, non gli id.
 */
export type DraftWorkspaceSeedItem = Omit<SuitcaseItem, 'id' | 'suitcase_id'> & {
  id?: string;
  suitcase_id?: string;
};

/** Rimuove ID persistiti dagli item sorgente prima di popolare una draft workspace. */
export const toDraftWorkspaceSeedItems = (
  items: SuitcaseItem[],
  overrides: Partial<Pick<SuitcaseItem, 'is_checked' | 'is_ai_suggestion'>> = {},
): DraftWorkspaceSeedItem[] =>
  items.map((item) => {
    const { id: _id, suitcase_id: _suitcaseId, ...fields } = item;
    return { ...fields, ...overrides };
  });

/**
 * True se l'ID identifica una workspace temporanea (non persistita in DB).
 * Accetta il prefisso corrente e il legacy guest-suitcase-*.
 */
export const isDraftWorkspaceId = (id: string | null | undefined): boolean => {
  if (!id) return false;
  return id.startsWith(DRAFT_SUITCASE_ID_PREFIX) || id.startsWith(LEGACY_GUEST_SUITCASE_ID_PREFIX);
};

/**
 * True se l'ID identifica un item runtime in workspace temporanea.
 * Accetta draft-item-* e il legacy guest-item-*.
 */
export const isDraftItemId = (id: string | null | undefined): boolean => {
  if (!id) return false;
  return id.startsWith(DRAFT_ITEM_ID_PREFIX) || id.startsWith(LEGACY_GUEST_ITEM_ID_PREFIX);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isFinitePositive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const isStringList = (value: unknown): value is string[] => {
  if (!Array.isArray(value)) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index) || typeof value[index] !== 'string') return false;
  }
  return true;
};

const isOptionalNullableString = (record: Record<string, unknown>, key: string): boolean => {
  if (!Object.hasOwn(record, key)) return true;
  const value = record[key];
  return typeof value === 'string' || value === null;
};

const isOptionalBoolean = (record: Record<string, unknown>, key: string): boolean => {
  if (!Object.hasOwn(record, key)) return true;
  const value = record[key];
  return typeof value === 'boolean' || value === null;
};

const isCategory = (value: unknown): value is SuitcaseCategory => {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string' || typeof value.name !== 'string') return false;
  if (!Object.hasOwn(value, 'icon_key')) return true;
  return typeof value.icon_key === 'string';
};

const isCategoryList = (value: unknown): value is SuitcaseCategory[] => {
  if (!Array.isArray(value)) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index) || !isCategory(value[index])) return false;
  }
  return true;
};

const isDraftItem = (value: unknown): value is SuitcaseItem => {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string' || value.id.length === 0) return false;
  if (typeof value.name !== 'string' || typeof value.category !== 'string') return false;
  if (Object.hasOwn(value, 'suitcase_id') && typeof value.suitcase_id !== 'string') return false;
  if (!isOptionalBoolean(value, 'is_checked') || !isOptionalBoolean(value, 'is_ai_suggestion')) {
    return false;
  }
  if (
    Object.hasOwn(value, 'quantity') &&
    value.quantity !== null &&
    !isFinitePositive(value.quantity)
  ) {
    return false;
  }
  if (
    !isOptionalNullableString(value, 'ai_suggestion_context') ||
    !isOptionalNullableString(value, 'suggested_at') ||
    !isOptionalNullableString(value, 'created_at')
  ) {
    return false;
  }
  if (Object.hasOwn(value, 'accepted_from_ai') && typeof value.accepted_from_ai !== 'boolean') {
    return false;
  }
  if (
    Object.hasOwn(value, 'affiliate_tags') &&
    value.affiliate_tags !== null &&
    !isStringList(value.affiliate_tags)
  ) {
    return false;
  }
  if (
    Object.hasOwn(value, 'poi_triggers') &&
    value.poi_triggers !== null &&
    !isStringList(value.poi_triggers)
  ) {
    return false;
  }
  if (Object.hasOwn(value, 'custom_categories') && !isCategoryList(value.custom_categories))
    return false;
  return true;
};

const isItemList = (value: unknown): value is SuitcaseItem[] => {
  if (!Array.isArray(value)) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index) || !isDraftItem(value[index])) return false;
  }
  return true;
};

const isRejection = (value: unknown): value is DraftLocalRejection => {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string' || value.id.length === 0) return false;
  if (typeof value.name !== 'string' || typeof value.category !== 'string') return false;
  if (typeof value.created_at !== 'string') return false;
  return isOptionalNullableString(value, 'ai_suggestion_context');
};

const isRejectionList = (value: unknown): value is DraftLocalRejection[] => {
  if (!Array.isArray(value)) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index) || !isRejection(value[index])) return false;
  }
  return true;
};

const isUiState = (value: unknown): value is SuitcaseUiState => {
  if (!isRecord(value) || !isStringList(value.hidden_category_ids)) return false;
  if (
    Object.hasOwn(value, 'dismissed_category_ids') &&
    !isStringList(value.dismissed_category_ids)
  ) {
    return false;
  }
  if (
    Object.hasOwn(value, 'category_display_order') &&
    !isStringList(value.category_display_order)
  ) {
    return false;
  }
  if (Object.hasOwn(value, 'category_setup')) {
    if (!isRecord(value.category_setup)) return false;
    for (const entry of Object.values(value.category_setup)) {
      if (
        !isRecord(entry) ||
        typeof entry.enabled !== 'boolean' ||
        typeof entry.seeded !== 'boolean'
      ) {
        return false;
      }
    }
  }
  if (Object.hasOwn(value, 'item_display_order')) {
    if (!isRecord(value.item_display_order)) return false;
    for (const entry of Object.values(value.item_display_order)) {
      if (!isStringList(entry)) return false;
    }
  }
  return true;
};

const isItineraryLinks = (value: unknown): value is { itinerary_id: string }[] => {
  if (!Array.isArray(value)) return false;
  for (let index = 0; index < value.length; index += 1) {
    const entry = value[index];
    if (
      !Object.hasOwn(value, index) ||
      !isRecord(entry) ||
      typeof entry.itinerary_id !== 'string'
    ) {
      return false;
    }
  }
  return true;
};

/** La bozza è accettata solo se i campi usati da questo helper rispettano il modello. */
const isDraftSuitcase = (value: unknown): value is Suitcase => {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string' || !isDraftWorkspaceId(value.id)) return false;
  if (typeof value.title !== 'string' || typeof value.icon !== 'string') return false;
  if (!Object.hasOwn(value, 'user_id')) return false;
  if (value.user_id !== null && typeof value.user_id !== 'string') return false;
  if (Object.hasOwn(value, 'created_at') && typeof value.created_at !== 'string') return false;
  if (Object.hasOwn(value, 'updated_at') && typeof value.updated_at !== 'string') return false;
  if (!isOptionalNullableString(value, 'last_modified_by')) return false;
  if (!isOptionalNullableString(value, 'created_by_name')) return false;
  if (!isOptionalNullableString(value, 'last_modified_by_name')) return false;
  if (!isOptionalNullableString(value, 'source_template_id')) return false;
  if (Object.hasOwn(value, 'is_template') && typeof value.is_template !== 'boolean') return false;
  if (Object.hasOwn(value, 'is_user_template') && typeof value.is_user_template !== 'boolean') {
    return false;
  }
  if (
    Object.hasOwn(value, 'workspace_kind') &&
    value.workspace_kind !== 'suitcase' &&
    value.workspace_kind !== 'user_template'
  ) {
    return false;
  }
  if (Object.hasOwn(value, 'custom_categories') && !isCategoryList(value.custom_categories))
    return false;
  if (Object.hasOwn(value, 'ui_state') && !isUiState(value.ui_state)) return false;
  if (Object.hasOwn(value, 'suitcase_items') && !isItemList(value.suitcase_items)) return false;
  if (Object.hasOwn(value, 'local_rejections') && !isRejectionList(value.local_rejections))
    return false;
  if (Object.hasOwn(value, 'itinerary_suitcases') && !isItineraryLinks(value.itinerary_suitcases)) {
    return false;
  }
  return true;
};

type GuestStorageRead =
  | { status: 'absent' }
  | { status: 'unavailable' }
  | { status: 'invalid' }
  | { status: 'valid'; suitcase: Suitcase };

const readGuestStorage = (): GuestStorageRead => {
  let raw: string | null;
  try {
    raw = localStorage.getItem(GUEST_STORAGE_KEY);
  } catch (error: unknown) {
    console.error('[guestSuitcaseHelper] Lettura localStorage non disponibile:', error);
    return { status: 'unavailable' };
  }
  if (raw === null) return { status: 'absent' };
  if (raw === '') return { status: 'invalid' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error: unknown) {
    console.error('[guestSuitcaseHelper] Bozza locale non interpretabile:', error);
    return { status: 'invalid' };
  }
  if (!isDraftSuitcase(parsed)) return { status: 'invalid' };
  return { status: 'valid', suitcase: parsed };
};

const guestStorageFailure = (read: GuestStorageRead): Error =>
  new Error(
    read.status === 'unavailable'
      ? '[guestSuitcaseHelper] Lettura della bozza non disponibile.'
      : '[guestSuitcaseHelper] Bozza locale non conforme.',
  );

const readGuestSuitcaseForUpdate = (): Suitcase | null => {
  const read = readGuestStorage();
  if (read.status === 'valid') return read.suitcase;
  if (read.status === 'absent') return null;
  throw guestStorageFailure(read);
};

const notifyGuestStorage = (): void => {
  try {
    dispatchGuestStorageEvent();
  } catch (error: unknown) {
    console.error('[guestSuitcaseHelper] Notifica storage non riuscita:', error);
  }
};

/**
 * Indica se esiste una workspace temporanea serializzata in localStorage.
 * Una lettura non disponibile o non conforme non viene trattata come assenza.
 */
export const hasDraftWorkspaceInStorage = (): boolean => {
  const draft = getGuestSuitcase();
  return draft !== null && isDraftWorkspaceId(draft.id);
};

/**
 * Dispatcha l'evento storage per allineare reattivamente i listener React di altre schede/componenti.
 * L'evento è sintetico: non equivale all'evento nativo cross-tab del browser.
 */
export const dispatchGuestStorageEvent = (): void => {
  window.dispatchEvent(new StorageEvent('storage', { key: GUEST_STORAGE_KEY }));
};

/**
 * Recupera la valigia guest dal localStorage.
 * `null` indica soltanto la chiave assente. Dato non conforme o storage non disponibile sollevano un errore.
 */
export const getGuestSuitcase = (): Suitcase | null => readGuestSuitcaseForUpdate();

/**
 * Salva la valigia guest nel localStorage e notifica i componenti.
 * Una notifica fallita non maschera una scrittura già riuscita.
 */
export const saveGuestSuitcase = (suitcase: Suitcase): void => {
  if (!isDraftSuitcase(suitcase)) {
    throw new Error('[guestSuitcaseHelper] Bozza non conforme: scrittura non eseguita.');
  }
  localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(suitcase));
  notifyGuestStorage();
};

/**
 * Rimuove la valigia guest dal localStorage e notifica i componenti.
 */
export const deleteGuestSuitcase = (): void => {
  localStorage.removeItem(GUEST_STORAGE_KEY);
  notifyGuestStorage();
};

/**
 * Abbandona la workspace draft in localStorage senza toccare il DB.
 * Usato da «Esci senza salvare» (Discard), non da «Elimina valigia» (Delete).
 */
export const abandonDraftWorkspace = (): void => {
  deleteGuestSuitcase();
};

export const getDraftLocalRejections = (draft?: Suitcase | null): DraftLocalRejection[] => {
  if (draft === null) return [];
  const source = draft === undefined ? getGuestSuitcase() : draft;
  if (!source) return [];
  if (source.local_rejections === undefined) return [];
  if (!isRejectionList(source.local_rejections)) {
    throw new Error('[guestSuitcaseHelper] Rifiuti della bozza non conformi.');
  }
  return source.local_rejections;
};

/**
 * Preserva campi draft-only (es. local_rejections) già presenti in LS
 * quando si riserializza la workspace da React state.
 */
export const preserveDraftLocalStorageFields = (draft: Suitcase): Suitcase => {
  if (!isDraftWorkspaceId(draft.id)) return draft;

  const fromStorage = getGuestSuitcase();
  if (!fromStorage || fromStorage.id !== draft.id) return draft;

  if (draft.local_rejections !== undefined) return draft;
  if (fromStorage.local_rejections === undefined) return draft;
  return { ...draft, local_rejections: fromStorage.local_rejections };
};

export const mapDraftLocalRejectionsToRuntime = (
  rejections: DraftLocalRejection[],
  suitcaseId: string,
): SuitcaseRejection[] =>
  rejections.map((rejection) => {
    const mapped: SuitcaseRejection = {
      id: rejection.id,
      suitcase_id: suitcaseId,
      name: rejection.name,
      category: rejection.category,
      created_at: rejection.created_at,
    };
    if (rejection.ai_suggestion_context !== undefined) {
      mapped.ai_suggestion_context = rejection.ai_suggestion_context;
    }
    return mapped;
  });

const assertRejectionInput = (item: unknown): void => {
  if (!isRecord(item)) {
    throw new Error('[guestSuitcaseHelper] Rifiuto non conforme: scrittura non eseguita.');
  }
  if (typeof item.name !== 'string' || typeof item.category !== 'string') {
    throw new Error('[guestSuitcaseHelper] Rifiuto non conforme: scrittura non eseguita.');
  }
  if (
    item.ai_suggestion_context !== undefined &&
    item.ai_suggestion_context !== null &&
    typeof item.ai_suggestion_context !== 'string'
  ) {
    throw new Error('[guestSuitcaseHelper] Contesto del rifiuto non conforme.');
  }
};

export const appendDraftLocalRejection = (
  suitcaseId: string,
  item: { name: string; category: string; ai_suggestion_context?: string | null },
): void => {
  assertRejectionInput(item);
  if (!isDraftWorkspaceId(suitcaseId)) return;
  const draft = getGuestSuitcase();
  if (!draft || draft.id !== suitcaseId) return;

  const processedName = normalizeItemName(item.name, { preserveCase: true });
  const normalizedKey = normalizeItemName(processedName);
  const existing = draft.local_rejections ?? [];
  if (!isRejectionList(existing)) {
    throw new Error('[guestSuitcaseHelper] Rifiuti della bozza non conformi.');
  }

  if (existing.some((rejection) => normalizeItemName(rejection.name) === normalizedKey)) {
    return;
  }

  const rejection: DraftLocalRejection = {
    id: `${DRAFT_REJECTION_ID_PREFIX}${randomUUID()}`,
    name: processedName,
    category: item.category,
    created_at: new Date().toISOString(),
  };
  if (item.ai_suggestion_context !== undefined) {
    rejection.ai_suggestion_context = item.ai_suggestion_context;
  }

  saveGuestSuitcase({ ...draft, local_rejections: [...existing, rejection] });
};

export const removeDraftLocalRejectionById = (rejectionId: string): void => {
  if (typeof rejectionId !== 'string' || rejectionId.length === 0) {
    throw new Error('[guestSuitcaseHelper] ID rifiuto non conforme.');
  }
  const draft = getGuestSuitcase();
  if (!draft || draft.local_rejections === undefined) return;
  if (!isRejectionList(draft.local_rejections)) {
    throw new Error('[guestSuitcaseHelper] Rifiuti della bozza non conformi.');
  }
  if (draft.local_rejections.length === 0) return;

  const next = draft.local_rejections.filter((rejection) => rejection.id !== rejectionId);
  if (next.length === draft.local_rejections.length) return;
  saveGuestSuitcase({
    ...draft,
    local_rejections: next,
  });
};

export const removeDraftLocalRejectionByName = (suitcaseId: string, name: string): void => {
  if (typeof name !== 'string' || !isDraftWorkspaceId(suitcaseId)) return;
  const draft = getGuestSuitcase();
  if (!draft || draft.id !== suitcaseId) return;

  const existing = draft.local_rejections ?? [];
  if (!isRejectionList(existing)) {
    throw new Error('[guestSuitcaseHelper] Rifiuti della bozza non conformi.');
  }
  const normalized = normalizeItemName(name);
  const next = existing.filter((rejection) => normalizeItemName(rejection.name) !== normalized);
  if (next.length === existing.length) return;

  saveGuestSuitcase({ ...draft, local_rejections: next });
};

/**
 * Inserisce candidati AI nella workspace draft (Direct Mode) senza toccare il DB.
 */
export const insertDraftAiSuggestions = (
  suitcaseId: string,
  candidates: { name: string; category: string }[],
  suggestionContext?: string,
): SuitcaseItem[] => {
  if (!isDraftWorkspaceId(suitcaseId)) return [];
  if (!Array.isArray(candidates)) {
    throw new Error('[guestSuitcaseHelper] Candidati AI non conformi: scrittura non eseguita.');
  }
  const acceptedCandidates: { name: string; category: string }[] = [];
  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index];
    if (
      !Object.hasOwn(candidates, index) ||
      !isRecord(candidate) ||
      typeof candidate.name !== 'string' ||
      typeof candidate.category !== 'string'
    ) {
      throw new Error('[guestSuitcaseHelper] Candidati AI non conformi: scrittura non eseguita.');
    }
    acceptedCandidates.push({ name: candidate.name, category: candidate.category });
  }
  if (suggestionContext !== undefined && typeof suggestionContext !== 'string') {
    throw new Error('[guestSuitcaseHelper] Contesto AI non conforme.');
  }
  const draft = getGuestSuitcase();
  if (!draft || draft.id !== suitcaseId) return [];

  const itemIdPrefix = suitcaseId.startsWith(DRAFT_SUITCASE_ID_PREFIX)
    ? DRAFT_ITEM_ID_PREFIX
    : LEGACY_GUEST_ITEM_ID_PREFIX;
  const now = new Date().toISOString();
  const existingItems = draft.suitcase_items ?? [];
  if (!isItemList(existingItems)) {
    throw new Error('[guestSuitcaseHelper] Oggetti della bozza non conformi.');
  }

  const newItems: SuitcaseItem[] = acceptedCandidates.map((candidate) => {
    const item: SuitcaseItem = {
      id: `${itemIdPrefix}${randomUUID()}`,
      suitcase_id: suitcaseId,
      name: candidate.name,
      category: candidate.category,
      is_checked: false,
      is_ai_suggestion: true,
      quantity: 1,
      suggested_at: now,
    };
    if (suggestionContext !== undefined) item.ai_suggestion_context = suggestionContext;
    return item;
  });

  saveGuestSuitcase({
    ...draft,
    suitcase_items: [...existingItems, ...newItems],
  });

  return newItems;
};

export interface CreateWorkspaceObjectOptions {
  ui_state?: SuitcaseUiState;
  custom_categories?: SuitcaseCategory[];
  workspace_kind?: DraftWorkspaceKind;
}

export const removeDraftItemFromWorkspace = (suitcaseId: string, itemId: string): void => {
  if (!isDraftWorkspaceId(suitcaseId) || typeof itemId !== 'string' || itemId.length === 0) return;
  const draft = getGuestSuitcase();
  if (!draft || draft.id !== suitcaseId) return;

  const items = draft.suitcase_items ?? [];
  if (!isItemList(items)) {
    throw new Error('[guestSuitcaseHelper] Oggetti della bozza non conformi.');
  }
  const next = items.filter((item) => item.id !== itemId);
  if (next.length === items.length) return;
  saveGuestSuitcase({
    ...draft,
    suitcase_items: next,
  });
};

/**
 * Genera una nuova workspace temporanea (draft) con ID draft-suitcase-*.
 * Ogni oggetto riceve un nuovo draft-item-*: un id già presente nel seed viene scartato.
 * @param userId UUID utente autenticato oppure 'guest' per sessione anonima.
 */
export const createDraftWorkspaceObject = (
  userId: string,
  title: string,
  icon: string,
  items: DraftWorkspaceSeedItem[] = [],
  workspaceKind: DraftWorkspaceKind = 'suitcase',
  options: CreateWorkspaceObjectOptions = {},
): Suitcase => {
  const draftId = `${DRAFT_SUITCASE_ID_PREFIX}${randomUUID()}`;
  const now = new Date().toISOString();
  const resolvedKind = options.workspace_kind ?? workspaceKind;

  return {
    id: draftId,
    title,
    icon,
    user_id: userId,
    created_at: now,
    updated_at: now,
    suitcase_items: items.map((item) => {
      const { id: _id, ...fields } = item;
      return {
        ...fields,
        id: `${DRAFT_ITEM_ID_PREFIX}${randomUUID()}`,
        suitcase_id: draftId,
      };
    }),
    custom_categories: options.custom_categories ?? [],
    ui_state: options.ui_state ?? getDefaultUiStateForNewEntity(),
    source_template_id: null,
    workspace_kind: resolvedKind,
    is_user_template: resolvedKind === 'user_template',
  };
};

/**
 * Genera una nuova struttura dati per una valigia guest (legacy ID guest-suitcase-*).
 * I caller esistenti restano invariati fino alle PR successive.
 * Per nuove workspace auth usare createDraftWorkspaceObject.
 */
export const createGuestSuitcaseObject = (
  title: string,
  icon: string,
  items: SuitcaseItem[] = [],
  options: CreateWorkspaceObjectOptions = {},
): Suitcase => {
  const workspaceKind = options.workspace_kind ?? 'suitcase';
  const guestId = `${LEGACY_GUEST_SUITCASE_ID_PREFIX}${randomUUID()}`;
  return {
    id: guestId,
    title,
    icon,
    user_id: 'guest',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    suitcase_items: items.map((item) => ({
      ...item,
      id: isDraftItemId(item.id) ? item.id : `${LEGACY_GUEST_ITEM_ID_PREFIX}${randomUUID()}`,
      suitcase_id: guestId,
    })),
    custom_categories: options.custom_categories ?? [],
    ui_state: options.ui_state ?? getDefaultUiStateForNewEntity(),
    source_template_id: null,
    workspace_kind: workspaceKind,
    is_user_template: workspaceKind === 'user_template',
  };
};
