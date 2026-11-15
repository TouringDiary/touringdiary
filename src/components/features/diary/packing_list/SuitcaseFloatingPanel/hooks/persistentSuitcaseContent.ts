import { snapshotsEqual } from '@/domain/save/documentSnapshot';
import type { Suitcase, SuitcaseCategory } from '@/types/suitcase';

/** Ordine per unità di codice: non dipende dalla locale e non equipara stringhe diverse. */
function compareCodeUnits(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function compareOptionalString(a: string | null | undefined, b: string | null | undefined): number {
  if (a === b) return 0;
  if (a === undefined) return -1;
  if (b === undefined) return 1;
  if (a === null) return -1;
  if (b === null) return 1;
  return compareCodeUnits(a, b);
}

function compareQuantity(a: number | null | undefined, b: number | null | undefined): number {
  if (a === b) return 0;
  if (a === undefined) return -1;
  if (b === undefined) return 1;
  if (a === null) return -1;
  if (b === null) return 1;
  return a - b;
}

/** undefined, null, false e true restano distinti. */
function rankTriBoolean(value: boolean | null | undefined): number {
  if (value === undefined) return 0;
  if (value === null) return 1;
  if (value === false) return 2;
  return 3;
}

function compareStringList(a: string[] | null | undefined, b: string[] | null | undefined): number {
  if (a === b) return 0;
  if (a === undefined) return -1;
  if (b === undefined) return 1;
  if (a === null) return -1;
  if (b === null) return 1;
  const length = a.length - b.length;
  if (length !== 0) return length;
  for (let index = 0; index < a.length; index += 1) {
    const compared = compareCodeUnits(a[index], b[index]);
    if (compared !== 0) return compared;
  }
  return 0;
}

function compareCategories(
  a: SuitcaseCategory[] | undefined,
  b: SuitcaseCategory[] | undefined,
): number {
  if (a === b) return 0;
  if (a === undefined) return -1;
  if (b === undefined) return 1;
  const length = a.length - b.length;
  if (length !== 0) return length;
  for (let index = 0; index < a.length; index += 1) {
    const id = compareCodeUnits(a[index].id, b[index].id);
    if (id !== 0) return id;
    const name = compareCodeUnits(a[index].name, b[index].name);
    if (name !== 0) return name;
    const icon = compareOptionalString(a[index].icon_key, b[index].icon_key);
    if (icon !== 0) return icon;
  }
  return 0;
}

/**
 * Contenuto confrontabile tra lo snapshot appena salvato e la riga viva.
 * L'ordine visibile sta in ui_state.item_display_order. L'id dell'item resta fuori:
 * al primo persist viene sostituito con l'id remoto e non è contenuto utente.
 * Assente, null e lista vuota restano distinti.
 * affiliate_tags e poi_triggers conservano l'ordine: il dominio non li dichiara insiemi.
 * suitcase_id e created_at degli item restano fuori: il primo è il legame al documento,
 * che cambia al primo persist, e il secondo è un timestamp di server, non una modifica utente.
 * snapshotsEqual omette le proprietà undefined: assente e undefined risultano uguali; null no.
 */
export function persistentContentSignature(sc: Suitcase) {
  return {
    title: sc.title,
    icon: sc.icon,
    user_id: sc.user_id,
    custom_categories: sc.custom_categories,
    ui_state: sc.ui_state,
    source_template_id: sc.source_template_id,
    workspace_kind: sc.workspace_kind,
    is_template: sc.is_template,
    is_user_template: sc.is_user_template,
    local_rejections: sc.local_rejections,
    items: sc.suitcase_items?.map((item) => ({
      name: item.name,
      category: item.category,
      quantity: item.quantity,
      is_checked: item.is_checked,
      is_ai_suggestion: item.is_ai_suggestion,
      accepted_from_ai: item.accepted_from_ai,
      suggested_at: item.suggested_at,
      ai_suggestion_context: item.ai_suggestion_context,
      affiliate_tags: item.affiliate_tags,
      poi_triggers: item.poi_triggers,
      custom_categories: item.custom_categories,
    })),
  };
}

function compareItems(
  a: NonNullable<ReturnType<typeof persistentContentSignature>['items']>[number],
  b: NonNullable<ReturnType<typeof persistentContentSignature>['items']>[number],
): number {
  const category = compareCodeUnits(a.category, b.category);
  if (category !== 0) return category;
  const name = compareCodeUnits(a.name, b.name);
  if (name !== 0) return name;
  const quantity = compareQuantity(a.quantity, b.quantity);
  if (quantity !== 0) return quantity;
  const checked = rankTriBoolean(a.is_checked) - rankTriBoolean(b.is_checked);
  if (checked !== 0) return checked;
  const suggestion = rankTriBoolean(a.is_ai_suggestion) - rankTriBoolean(b.is_ai_suggestion);
  if (suggestion !== 0) return suggestion;
  const accepted = rankTriBoolean(a.accepted_from_ai) - rankTriBoolean(b.accepted_from_ai);
  if (accepted !== 0) return accepted;
  const tags = compareStringList(a.affiliate_tags, b.affiliate_tags);
  if (tags !== 0) return tags;
  const triggers = compareStringList(a.poi_triggers, b.poi_triggers);
  if (triggers !== 0) return triggers;
  const categories = compareCategories(a.custom_categories, b.custom_categories);
  if (categories !== 0) return categories;
  const suggested = compareOptionalString(a.suggested_at, b.suggested_at);
  if (suggested !== 0) return suggested;
  return compareOptionalString(a.ai_suggestion_context, b.ai_suggestion_context);
}

export function savedContentMatchesLive(live: Suitcase, saved: Suitcase): boolean {
  const liveSignature = persistentContentSignature(live);
  const savedSignature = persistentContentSignature(saved);
  return snapshotsEqual(
    { ...liveSignature, items: liveSignature.items?.slice().sort(compareItems) },
    { ...savedSignature, items: savedSignature.items?.slice().sort(compareItems) },
  );
}
