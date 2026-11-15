import type { Suitcase } from '@/types/suitcase';
import {
  assignOwn,
  isRecord,
  ownValue,
  readDenseArray,
  readStoredDraftSuitcase,
} from './runtimeSuitcaseRead';

export const LOCAL_DRAFT_STORAGE_KEY = 'GUEST_LOCAL_SUITCASE';

export type DraftPersistPlan =
  | { kind: 'write'; suitcase: Suitcase }
  | { kind: 'replace'; suitcase: Suitcase; previousId: string }
  | { kind: 'remove'; suitcaseId: string };

export const withPreservedRejections = (draft: Suitcase, stored: Suitcase | null): Suitcase => {
  if (draft.local_rejections !== undefined) return draft;
  if (!stored || stored.id !== draft.id || stored.local_rejections === undefined) return draft;
  return { ...draft, local_rejections: stored.local_rejections };
};

type StoredDraftSnapshot =
  | { status: 'absent' }
  | { status: 'valid'; draft: Suitcase }
  | { status: 'invalid' }
  | { status: 'unavailable' };

export const readStoredDraftSnapshot = (): StoredDraftSnapshot => {
  try {
    const raw = localStorage.getItem(LOCAL_DRAFT_STORAGE_KEY);
    if (raw === null) return { status: 'absent' };
    if (raw === '') return { status: 'invalid' };
    const draft = readStoredDraftSuitcase(raw);
    if (!draft) return { status: 'invalid' };
    return { status: 'valid', draft };
  } catch (error: unknown) {
    console.error('[useUserSuitcases] Lettura bozza locale non riuscita:', error);
    return { status: 'unavailable' };
  }
};

const SUITCASE_KNOWN_KEYS = new Set([
  'id',
  'title',
  'icon',
  'user_id',
  'created_at',
  'updated_at',
  'last_modified_by',
  'created_by_name',
  'last_modified_by_name',
  'source_template_id',
  'custom_categories',
  'ui_state',
  'suitcase_items',
  'local_rejections',
  'itinerary_suitcases',
  'is_template',
  'is_user_template',
  'workspace_kind',
]);

const keepUnknownKeys = (
  base: Record<string, unknown> | null,
  known: Record<string, unknown>,
  allowed: ReadonlySet<string>,
): Record<string, unknown> => {
  const merged: Record<string, unknown> = {};
  if (base) {
    for (const [key, value] of Object.entries(base)) {
      if (!allowed.has(key)) assignOwn(merged, key, value);
    }
  }
  for (const [key, value] of Object.entries(known)) {
    assignOwn(merged, key, value);
  }
  return merged;
};

/**
 * Solo lookup di metadati. Una riga non valida è ignorata; un id duplicato vale null.
 * La mappa parziale non certifica l'array persistito.
 */
const recordById = (value: unknown): Map<string, Record<string, unknown> | null> => {
  const rows = new Map<string, Record<string, unknown> | null>();
  if (!Array.isArray(value)) return rows;
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index)) continue;
    const entry: unknown = value[index];
    if (!isRecord(entry) || typeof entry.id !== 'string') continue;
    rows.set(entry.id, rows.has(entry.id) ? null : entry);
  }
  return rows;
};

const keepOmitted = (
  target: Record<string, unknown>,
  key: string,
  value: unknown,
  previous: Record<string, unknown> | null,
) => {
  if (value !== undefined) {
    target[key] = value;
    return;
  }
  if (previous && Object.hasOwn(previous, key)) target[key] = previous[key];
};

const mergeDraftRecord = (
  base: Record<string, unknown> | null,
  suitcase: Suitcase,
): Record<string, unknown> => {
  const known: Record<string, unknown> = {
    id: suitcase.id,
    title: suitcase.title,
    icon: suitcase.icon,
    user_id: suitcase.user_id,
  };
  if (suitcase.created_at !== undefined) known.created_at = suitcase.created_at;
  else keepOmitted(known, 'created_at', undefined, base);
  if (suitcase.updated_at !== undefined) known.updated_at = suitcase.updated_at;
  else keepOmitted(known, 'updated_at', undefined, base);
  keepOmitted(known, 'last_modified_by', suitcase.last_modified_by, base);
  keepOmitted(known, 'created_by_name', suitcase.created_by_name, base);
  keepOmitted(known, 'last_modified_by_name', suitcase.last_modified_by_name, base);
  keepOmitted(known, 'source_template_id', suitcase.source_template_id, base);
  keepOmitted(known, 'is_template', suitcase.is_template, base);
  keepOmitted(known, 'is_user_template', suitcase.is_user_template, base);
  keepOmitted(known, 'workspace_kind', suitcase.workspace_kind, base);
  if (suitcase.custom_categories !== undefined) {
    const previous = recordById(base?.custom_categories);
    known.custom_categories = suitcase.custom_categories.map((category) =>
      keepUnknownKeys(
        previous.get(category.id) ?? null,
        { ...category },
        new Set(['id', 'name', 'icon_key']),
      ),
    );
  } else {
    keepOmitted(known, 'custom_categories', undefined, base);
  }
  if (suitcase.ui_state !== undefined) {
    const previous = isRecord(base?.ui_state) ? base.ui_state : null;
    const uiKnown: Record<string, unknown> = {
      hidden_category_ids: suitcase.ui_state.hidden_category_ids,
    };
    keepOmitted(
      uiKnown,
      'dismissed_category_ids',
      suitcase.ui_state.dismissed_category_ids,
      previous,
    );
    keepOmitted(
      uiKnown,
      'category_display_order',
      suitcase.ui_state.category_display_order,
      previous,
    );
    if (suitcase.ui_state.category_setup !== undefined) {
      const previousSetup = isRecord(previous?.category_setup) ? previous.category_setup : null;
      const setup: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(suitcase.ui_state.category_setup)) {
        const storedEntry = previousSetup ? ownValue(previousSetup, key) : undefined;
        const previousEntry = isRecord(storedEntry) ? storedEntry : null;
        assignOwn(
          setup,
          key,
          keepUnknownKeys(
            previousEntry,
            { enabled: entry.enabled, seeded: entry.seeded },
            new Set(['enabled', 'seeded']),
          ),
        );
      }
      uiKnown.category_setup = setup;
    } else {
      keepOmitted(uiKnown, 'category_setup', undefined, previous);
    }
    keepOmitted(uiKnown, 'item_display_order', suitcase.ui_state.item_display_order, previous);
    known.ui_state = keepUnknownKeys(
      previous,
      uiKnown,
      new Set([
        'hidden_category_ids',
        'category_setup',
        'dismissed_category_ids',
        'category_display_order',
        'item_display_order',
      ]),
    );
  } else {
    keepOmitted(known, 'ui_state', undefined, base);
  }
  if (suitcase.suitcase_items !== undefined) {
    const previous = recordById(base?.suitcase_items);
    const itemKeys = new Set([
      'id',
      'name',
      'category',
      'suitcase_id',
      'is_checked',
      'is_ai_suggestion',
      'quantity',
      'ai_suggestion_context',
      'suggested_at',
      'accepted_from_ai',
      'created_at',
      'affiliate_tags',
      'poi_triggers',
      'custom_categories',
    ]);
    known.suitcase_items = suitcase.suitcase_items.map((item) => {
      const storedItem = previous.get(item.id) ?? null;
      const itemKnown: Record<string, unknown> = {
        id: item.id,
        name: item.name,
        category: item.category,
      };
      keepOmitted(itemKnown, 'suitcase_id', item.suitcase_id, storedItem);
      keepOmitted(itemKnown, 'is_checked', item.is_checked, storedItem);
      keepOmitted(itemKnown, 'is_ai_suggestion', item.is_ai_suggestion, storedItem);
      keepOmitted(itemKnown, 'quantity', item.quantity, storedItem);
      keepOmitted(itemKnown, 'ai_suggestion_context', item.ai_suggestion_context, storedItem);
      keepOmitted(itemKnown, 'suggested_at', item.suggested_at, storedItem);
      keepOmitted(itemKnown, 'accepted_from_ai', item.accepted_from_ai, storedItem);
      keepOmitted(itemKnown, 'created_at', item.created_at, storedItem);
      keepOmitted(itemKnown, 'affiliate_tags', item.affiliate_tags, storedItem);
      keepOmitted(itemKnown, 'poi_triggers', item.poi_triggers, storedItem);
      keepOmitted(itemKnown, 'custom_categories', item.custom_categories, storedItem);
      return keepUnknownKeys(storedItem, itemKnown, itemKeys);
    });
  } else {
    keepOmitted(known, 'suitcase_items', undefined, base);
  }
  if (suitcase.local_rejections !== undefined) {
    const previous = recordById(base?.local_rejections);
    const rejectionKeys = new Set([
      'id',
      'name',
      'category',
      'created_at',
      'ai_suggestion_context',
    ]);
    known.local_rejections = suitcase.local_rejections.map((rejection) =>
      keepUnknownKeys(previous.get(rejection.id) ?? null, { ...rejection }, rejectionKeys),
    );
  } else {
    keepOmitted(known, 'local_rejections', undefined, base);
  }
  if (suitcase.itinerary_suitcases !== undefined) {
    const previousRows = new Map<string, Record<string, unknown> | null>();
    const storedLinks = readDenseArray(base?.itinerary_suitcases);
    if (storedLinks) {
      for (const entry of storedLinks) {
        if (!isRecord(entry) || typeof entry.itinerary_id !== 'string') continue;
        previousRows.set(entry.itinerary_id, previousRows.has(entry.itinerary_id) ? null : entry);
      }
    }
    known.itinerary_suitcases = suitcase.itinerary_suitcases.map((link) =>
      keepUnknownKeys(
        previousRows.get(link.itinerary_id) ?? null,
        { ...link },
        new Set(['itinerary_id']),
      ),
    );
  } else {
    keepOmitted(known, 'itinerary_suitcases', undefined, base);
  }
  return keepUnknownKeys(base, known, SUITCASE_KNOWN_KEYS);
};

/** Il record grezzo è usabile come base solo se lo stesso testo è una bozza valida. */
const readStoredRecord = (raw: string): Record<string, unknown> | null => {
  const draft = readStoredDraftSuitcase(raw);
  if (!draft) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error: unknown) {
    console.error('[useUserSuitcases] Bozza locale non interpretabile:', error);
    return null;
  }
  if (!isRecord(parsed) || ownValue(parsed, 'id') !== draft.id) return null;
  return parsed;
};

/**
 * Il confronto lettura/controllo/scrittura di localStorage non è una transazione:
 * un altro tab può cambiare la chiave fra le due letture. Se il testo letto non
 * coincide più, la scrittura o la rimozione non parte.
 */
export const persistDraftPlan = (plan: DraftPersistPlan): boolean => {
  if (plan.kind === 'replace' && plan.previousId === plan.suitcase.id) return false;
  try {
    const raw = localStorage.getItem(LOCAL_DRAFT_STORAGE_KEY);
    if (plan.kind === 'remove') {
      if (raw === null) return true;
      const stored = readStoredRecord(raw);
      if (!stored || stored.id !== plan.suitcaseId) return false;
      if (localStorage.getItem(LOCAL_DRAFT_STORAGE_KEY) !== raw) return false;
      localStorage.removeItem(LOCAL_DRAFT_STORAGE_KEY);
      return true;
    }
    const previousId = plan.kind === 'replace' ? plan.previousId : plan.suitcase.id;
    let base: Record<string, unknown> | null = null;
    if (raw !== null) {
      const stored = readStoredRecord(raw);
      if (!stored || stored.id !== previousId) return false;
      if (plan.kind === 'write') base = stored;
    }
    if (localStorage.getItem(LOCAL_DRAFT_STORAGE_KEY) !== raw) return false;
    localStorage.setItem(
      LOCAL_DRAFT_STORAGE_KEY,
      JSON.stringify(mergeDraftRecord(base, plan.suitcase)),
    );
    return true;
  } catch (error: unknown) {
    console.error('[useUserSuitcases] Persistenza bozza locale non riuscita:', error);
    return false;
  }
};
