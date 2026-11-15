import { normalizeCategoryName } from '../../domain/packing/packingCategories';
import type { SuitcaseItem } from '../../types/suitcase';
import { randomUUID } from '../../utils/runtimeId';
import { isEphemeralItemId } from '../../utils/runtimeItemId';
import { supabase } from '../supabaseClient';
import { mapDbSuitcaseItemRowToRuntime } from './suitcaseCoreService';

// =============================================================================
// WRITE DTOs — Suitcase Items
// Contratti espliciti per le operazioni di scrittura sugli item valigia.
// Sono le UNICHE forme accettate al write boundary del service.
//
// Invarianti:
//   • Nessun Partial<SuitcaseItem> attraversa il boundary di scrittura.
//   • Nessun any[] attraversa il boundary di scrittura.
//   • Il mapping runtime → payload DB avviene esclusivamente qui.
//   • Hook e UI non conoscono i nomi delle colonne DB.
// =============================================================================

/**
 * Metadati opzionali per la creazione di un singolo item.
 * Parametro aggiuntivo di addSuitcaseItemAsync. Sostituisce Partial<SuitcaseItem>.
 * Non espone campi runtime-only (imageUrl, custom_categories, ecc.).
 */
export interface AddSuitcaseItemMetadata {
  id?: string;
  is_checked?: boolean | null;
  is_ai_suggestion?: boolean | null;
  quantity?: number | null;
  ai_suggestion_context?: string | null;
  suggested_at?: string | null;
  accepted_from_ai?: boolean;
  affiliate_tags?: string[] | null;
  poi_triggers?: string[] | null;
}

/**
 * DTO per la creazione bulk di item valigia.
 * Usato da addSuitcaseItemsBulkAsync. Sostituisce any[].
 * Contiene tutti i campi scrivibili inclusi suitcase_id, name, category.
 */
export interface AddSuitcaseItemDto {
  suitcase_id: string;
  name: string;
  category: string;
  id?: string;
  is_checked?: boolean | null;
  is_ai_suggestion?: boolean | null;
  quantity?: number | null;
  ai_suggestion_context?: string | null;
  suggested_at?: string | null;
  accepted_from_ai?: boolean;
  affiliate_tags?: string[] | null;
  poi_triggers?: string[] | null;
}

/**
 * DTO per l'aggiornamento parziale di un item valigia esistente.
 * Definisce i soli campi aggiornabili dal layer hook/UI.
 * Impedisce che campi runtime-only (id, suitcase_id, created_at, ecc.)
 * raggiungano il DB tramite Partial<SuitcaseItem>.
 */
export interface UpdateSuitcaseItemDto {
  is_checked?: boolean | null;
  is_ai_suggestion?: boolean | null;
  quantity?: number | null;
  name?: string;
  category?: string;
  accepted_from_ai?: boolean;
  affiliate_tags?: string[] | null;
  poi_triggers?: string[] | null;
}

// =============================================================================
// SERVICE FUNCTIONS
// =============================================================================

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Timestamp prodotto dai chiamanti con Date.toISOString() e riletto da timestamptz.
 * undefined omette la colonna e lascia il default now(). null viene scritto esplicitamente.
 */
const SUGGESTED_AT_PARTS =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|(?:\+|-)(\d{2}):(\d{2}))$/;

const isGregorianLeapYear = (year: number): boolean =>
  year % 400 === 0 || (year % 4 === 0 && year % 100 !== 0);

const daysInGregorianMonth = (year: number, month: number): number => {
  if (month === 2) return isGregorianLeapYear(year) ? 29 : 28;
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
};

const isSuggestedAtText = (value: string): boolean => {
  const match = SUGGESTED_AT_PARTS.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offset = match[8];
  if (offset === undefined) return false;
  const offsetHours = offset === 'Z' ? 0 : Number(match[9]);
  const offsetMinutes = offset === 'Z' ? 0 : Number(match[10]);
  if (
    !Number.isInteger(year) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysInGregorianMonth(year, month) ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    !Number.isInteger(offsetHours) ||
    offsetHours > 23 ||
    !Number.isInteger(offsetMinutes) ||
    offsetMinutes > 59
  ) {
    return false;
  }
  return !Number.isNaN(Date.parse(value));
};

const suggestedAtInsertField = (value: unknown): { suggested_at?: string | null } => {
  if (value === undefined) return {};
  if (value === null) return { suggested_at: null };
  if (typeof value !== 'string' || !isSuggestedAtText(value)) {
    throw new Error('[suitcaseItemsService] suggested_at non conforme.');
  }
  return { suggested_at: value };
};

const assertBoundaryFreeId = (value: string, message: string): string => {
  if (value.length === 0 || value !== value.trim()) {
    throw new Error(message);
  }
  return value;
};

const resolveInsertedItemId = (id: unknown): string => {
  if (id === undefined) return randomUUID();
  if (typeof id !== 'string') {
    throw new Error('[suitcaseItemsService] ID item presente ma non conforme.');
  }
  if (isEphemeralItemId(id)) return randomUUID();
  return assertBoundaryFreeId(id, '[suitcaseItemsService] ID item presente ma non conforme.');
};

const assertSuitcaseId = (suitcaseId: unknown): string => {
  if (typeof suitcaseId !== 'string') {
    throw new Error('[suitcaseItemsService] ID valigia non conforme.');
  }
  return assertBoundaryFreeId(suitcaseId, '[suitcaseItemsService] ID valigia non conforme.');
};

const readNullableBoolean = (value: unknown, label: string): boolean | null => {
  if (value === null) return null;
  if (typeof value !== 'boolean') {
    throw new Error(`[suitcaseItemsService] ${label} non conforme.`);
  }
  return value;
};

const readExplicitQuantity = (quantity: unknown): number | null => {
  if (quantity === null) return null;
  if (typeof quantity === 'number' && Number.isFinite(quantity) && quantity > 0) return quantity;
  throw new Error('[suitcaseItemsService] Quantità non conforme.');
};

const insertQuantity = (quantity: unknown): number | null => {
  if (quantity === undefined) return 1;
  return readExplicitQuantity(quantity);
};

const insertAcceptedFromAi = (value: unknown): boolean => {
  if (value === undefined) return false;
  if (value === null) {
    throw new Error('[suitcaseItemsService] accepted_from_ai null non è ammesso.');
  }
  if (typeof value !== 'boolean') {
    throw new Error('[suitcaseItemsService] accepted_from_ai non conforme.');
  }
  return value;
};

const assertNullableStringList = (value: unknown, label: string): string[] | null | undefined => {
  if (value === undefined || value === null) return value;
  if (!Array.isArray(value)) {
    throw new Error(`[suitcaseItemsService] ${label} non conforme.`);
  }
  const list: string[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const entry = value[index];
    if (!Object.hasOwn(value, index) || typeof entry !== 'string') {
      throw new Error(`[suitcaseItemsService] ${label} non conforme.`);
    }
    list.push(entry);
  }
  return list;
};

const assertItemIdentityText = (
  name: unknown,
  category: unknown,
  context: unknown,
  contextProvided: boolean,
): { name: string; category: string; suggestionContext: string | null | undefined } => {
  if (typeof name !== 'string' || typeof category !== 'string') {
    throw new Error('[suitcaseItemsService] Nome o categoria non conformi.');
  }
  if (!contextProvided) return { name, category, suggestionContext: undefined };
  if (context === null) return { name, category, suggestionContext: null };
  if (typeof context !== 'string') {
    throw new Error('[suitcaseItemsService] Contesto suggerimento non conforme.');
  }
  return { name, category, suggestionContext: context };
};

/** In INSERT l'assenza e null scrivono NULL. Per poi_triggers omettere la colonna applicherebbe '{}'. */
const insertNullableList = (value: unknown, label: string): string[] | null => {
  if (value === undefined || value === null) return null;
  const list = assertNullableStringList(value, label);
  if (list === undefined || list === null) {
    throw new Error(`[suitcaseItemsService] ${label} non conforme.`);
  }
  return list;
};

const assertItemId = (itemId: unknown): void => {
  if (typeof itemId !== 'string') {
    throw new Error('[suitcaseItemsService] ID item non conforme.');
  }
  assertBoundaryFreeId(itemId, '[suitcaseItemsService] ID item non conforme.');
};

const assertRuntimeItemForInsert = (item: unknown): void => {
  if (!isRecord(item)) {
    throw new Error('[suitcaseItemsService] Item runtime non conforme.');
  }
  assertItemIdentityText(
    item.name,
    item.category,
    item.ai_suggestion_context,
    item.ai_suggestion_context !== undefined,
  );
  if (item.id !== undefined) {
    if (typeof item.id !== 'string') {
      throw new Error('[suitcaseItemsService] ID item presente ma non conforme.');
    }
    if (!isEphemeralItemId(item.id)) {
      assertBoundaryFreeId(item.id, '[suitcaseItemsService] ID item presente ma non conforme.');
    }
  }
  if (item.is_checked !== undefined) readNullableBoolean(item.is_checked, 'is_checked');
  if (item.is_ai_suggestion !== undefined) {
    readNullableBoolean(item.is_ai_suggestion, 'is_ai_suggestion');
  }
  if (item.quantity !== undefined) readExplicitQuantity(item.quantity);
  if (item.accepted_from_ai !== undefined) insertAcceptedFromAi(item.accepted_from_ai);
  if (item.suggested_at !== undefined) suggestedAtInsertField(item.suggested_at);
  if (item.affiliate_tags !== undefined) insertNullableList(item.affiliate_tags, 'affiliate_tags');
  if (item.poi_triggers !== undefined) insertNullableList(item.poi_triggers, 'poi_triggers');
};

const buildInsertedItemRow = (input: unknown) => {
  if (!isRecord(input)) {
    throw new Error('[suitcaseItemsService] Item non conforme.');
  }
  const identity = assertItemIdentityText(
    input.name,
    input.category,
    input.ai_suggestion_context,
    input.ai_suggestion_context !== undefined,
  );
  return {
    id: resolveInsertedItemId(input.id),
    suitcase_id: assertSuitcaseId(input.suitcase_id),
    name: identity.name,
    category: normalizeCategoryName(identity.category),
    is_checked:
      input.is_checked === undefined ? false : readNullableBoolean(input.is_checked, 'is_checked'),
    is_ai_suggestion:
      input.is_ai_suggestion === undefined
        ? false
        : readNullableBoolean(input.is_ai_suggestion, 'is_ai_suggestion'),
    quantity: insertQuantity(input.quantity),
    accepted_from_ai: insertAcceptedFromAi(input.accepted_from_ai),
    ai_suggestion_context:
      identity.suggestionContext === undefined ? null : identity.suggestionContext,
    ...suggestedAtInsertField(input.suggested_at),
    affiliate_tags: insertNullableList(input.affiliate_tags, 'affiliate_tags'),
    poi_triggers: insertNullableList(input.poi_triggers, 'poi_triggers'),
  };
};

/**
 * Aggiunge un singolo item a una valigia.
 * Restituisce il modello runtime SuitcaseItem mappato dal DB.
 */
export const addSuitcaseItemAsync = async (
  suitcaseId: string,
  name: string,
  category: string,
  metadata: AddSuitcaseItemMetadata = {},
): Promise<SuitcaseItem> => {
  const { data, error } = await supabase
    .from('suitcase_items')
    .insert(buildInsertedItemRow({ ...metadata, suitcase_id: suitcaseId, name, category }))
    .select()
    .single();

  if (error) throw error;
  if (data === null) {
    throw new Error('[suitcaseItemsService] Inserimento item senza riga restituita.');
  }
  return mapDbSuitcaseItemRowToRuntime(data);
};

/**
 * Aggiunge più item in bulk a una valigia.
 * Accetta AddSuitcaseItemDto[]. Costruisce internamente il payload DB.
 * Restituisce SuitcaseItem[] mappati dal DB.
 */
export const addSuitcaseItemsBulkAsync = async (
  dtos: AddSuitcaseItemDto[],
): Promise<SuitcaseItem[]> => {
  if (!Array.isArray(dtos)) {
    throw new Error('[suitcaseItemsService] Elenco item non conforme.');
  }
  if (dtos.length === 0) return [];
  const rows = [];
  for (let index = 0; index < dtos.length; index += 1) {
    if (!Object.hasOwn(dtos, index)) {
      throw new Error('[suitcaseItemsService] Elenco item non conforme.');
    }
    const dto: unknown = dtos[index];
    if (!isRecord(dto)) {
      throw new Error('[suitcaseItemsService] Item bulk non conforme.');
    }
    rows.push(buildInsertedItemRow(dto));
  }

  const { data, error } = await supabase.from('suitcase_items').insert(rows).select();

  if (error) throw error;
  if (!Array.isArray(data)) {
    throw new Error('[suitcaseItemsService] Inserimento bulk senza collezione restituita.');
  }
  return data.map(mapDbSuitcaseItemRowToRuntime);
};

/**
 * Aggiorna le proprietà di un item esistente.
 * Accetta UpdateSuitcaseItemDto. Costruisce esplicitamente il payload DB
 * includendo solo i campi presenti nel DTO: nessun campo runtime-only raggiunge il DB.
 */
export const updateSuitcaseItemAsync = async (
  itemId: string,
  dto: UpdateSuitcaseItemDto,
): Promise<void> => {
  assertItemId(itemId);
  if (!isRecord(dto)) {
    throw new Error('[suitcaseItemsService] Aggiornamento item non conforme.');
  }
  if (
    (dto.name !== undefined && typeof dto.name !== 'string') ||
    (dto.category !== undefined && typeof dto.category !== 'string')
  ) {
    throw new Error('[suitcaseItemsService] Nome o categoria non conformi.');
  }
  const payload: {
    is_checked?: boolean | null;
    is_ai_suggestion?: boolean | null;
    quantity?: number | null;
    name?: string;
    category?: string;
    accepted_from_ai?: boolean;
    affiliate_tags?: string[] | null;
    poi_triggers?: string[] | null;
  } = {};

  if (dto.is_checked !== undefined) {
    payload.is_checked = readNullableBoolean(dto.is_checked, 'is_checked');
  }
  if (dto.is_ai_suggestion !== undefined) {
    payload.is_ai_suggestion = readNullableBoolean(dto.is_ai_suggestion, 'is_ai_suggestion');
  }
  if (dto.quantity !== undefined) payload.quantity = readExplicitQuantity(dto.quantity);
  if (dto.name !== undefined) payload.name = dto.name;
  if (dto.category !== undefined) payload.category = normalizeCategoryName(dto.category);
  if (dto.accepted_from_ai !== undefined) {
    if (typeof dto.accepted_from_ai !== 'boolean') {
      throw new Error('[suitcaseItemsService] accepted_from_ai non conforme.');
    }
    payload.accepted_from_ai = dto.accepted_from_ai;
  }
  if (dto.affiliate_tags !== undefined) {
    const tags = assertNullableStringList(dto.affiliate_tags, 'affiliate_tags');
    if (tags !== undefined) payload.affiliate_tags = tags;
  }
  if (dto.poi_triggers !== undefined) {
    const triggers = assertNullableStringList(dto.poi_triggers, 'poi_triggers');
    if (triggers !== undefined) payload.poi_triggers = triggers;
  }

  if (Object.keys(payload).length === 0) return;

  const { error } = await supabase.from('suitcase_items').update(payload).eq('id', itemId);

  if (error) throw error;
};

/**
 * Persiste una lista di item runtime nel DB, nella valigia specificata.
 * Accetta SuitcaseItem[] (modello runtime): la proiezione verso AddSuitcaseItemDto[]
 * avviene esclusivamente qui.
 * Hook e utility non conoscono i nomi delle colonne DB.
 */
export const persistSuitcaseItemsFromRuntimeAsync = async (
  suitcaseId: string,
  items: SuitcaseItem[],
): Promise<SuitcaseItem[]> => {
  if (!Array.isArray(items)) {
    throw new Error('[suitcaseItemsService] Elenco item runtime non conforme.');
  }
  for (let index = 0; index < items.length; index += 1) {
    if (!Object.hasOwn(items, index)) {
      throw new Error('[suitcaseItemsService] Elenco item runtime non conforme.');
    }
    assertRuntimeItemForInsert(items[index]);
  }
  const dtos: AddSuitcaseItemDto[] = items.map((item) => {
    const dto: AddSuitcaseItemDto = {
      suitcase_id: suitcaseId,
      name: item.name,
      category: item.category,
    };
    if (item.is_checked !== undefined) dto.is_checked = item.is_checked;
    if (item.is_ai_suggestion !== undefined) dto.is_ai_suggestion = item.is_ai_suggestion;
    if (item.quantity !== undefined) dto.quantity = item.quantity;
    if (item.ai_suggestion_context !== undefined) {
      dto.ai_suggestion_context = item.ai_suggestion_context;
    }
    if (item.suggested_at !== undefined) dto.suggested_at = item.suggested_at;
    if (item.accepted_from_ai !== undefined) dto.accepted_from_ai = item.accepted_from_ai;
    if (item.affiliate_tags !== undefined) dto.affiliate_tags = item.affiliate_tags;
    if (item.poi_triggers !== undefined) dto.poi_triggers = item.poi_triggers;
    return dto;
  });
  return addSuitcaseItemsBulkAsync(dtos);
};

/**
 * Inserisce item suggeriti dall'AI in una valigia.
 * Accetta candidati semantici {name, category}: la proiezione verso AddSuitcaseItemDto[]
 * (is_ai_suggestion, is_checked, quantity, timestamp) avviene esclusivamente qui.
 * La utility aiSuggestions non conosce i nomi delle colonne DB.
 */
export const addAiSuggestedItemsAsync = async (
  suitcaseId: string,
  candidates: { name: string; category: string }[],
  context?: string,
): Promise<SuitcaseItem[]> => {
  assertSuitcaseId(suitcaseId);
  if (context !== undefined && typeof context !== 'string') {
    throw new Error('[suitcaseItemsService] Contesto suggerimento non conforme.');
  }
  if (!Array.isArray(candidates)) {
    throw new Error('[suitcaseItemsService] Candidati suggerimento non conformi.');
  }
  for (let index = 0; index < candidates.length; index += 1) {
    if (!Object.hasOwn(candidates, index)) {
      throw new Error('[suitcaseItemsService] Candidati suggerimento non conformi.');
    }
    const candidate: unknown = candidates[index];
    if (
      !isRecord(candidate) ||
      typeof candidate.name !== 'string' ||
      typeof candidate.category !== 'string'
    ) {
      throw new Error('[suitcaseItemsService] Candidato suggerimento non conforme.');
    }
  }
  const now = new Date().toISOString();
  const dtos: AddSuitcaseItemDto[] = candidates.map((candidate) => {
    const dto: AddSuitcaseItemDto = {
      suitcase_id: suitcaseId,
      name: candidate.name,
      category: candidate.category,
      is_checked: false,
      is_ai_suggestion: true,
      quantity: 1,
      suggested_at: now,
    };
    if (context !== undefined) dto.ai_suggestion_context = context;
    return dto;
  });
  return addSuitcaseItemsBulkAsync(dtos);
};

/**
 * Elimina un item da una valigia.
 */
export const deleteSuitcaseItemAsync = async (itemId: string): Promise<void> => {
  assertItemId(itemId);
  const { error } = await supabase.from('suitcase_items').delete().eq('id', itemId);

  if (error) throw error;
};
