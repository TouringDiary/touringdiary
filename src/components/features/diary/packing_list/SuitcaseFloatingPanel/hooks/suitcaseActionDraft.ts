import type { Suitcase, SuitcaseItem } from '@/types/suitcase';
import {
  DRAFT_ITEM_ID_PREFIX,
  deleteGuestSuitcase,
  getGuestSuitcase,
  saveGuestSuitcase,
  type toDraftWorkspaceSeedItems,
} from '@/utils/guestSuitcaseHelper';
import { randomUUID } from '@/utils/runtimeId';

/**
 * Ripristina la bozza precedente solo se l'id restituito dalla creazione
 * è ancora quello in memoria. Titolo e tipo non bastano: un'altra creazione
 * può coincidere. Se la scrittura fallisce prima di restituire l'id, la chiave
 * non viene toccata. Per ripristinare anche quel caso servirebbe l'id nell'errore.
 */
export function restoreUnopenedDraft(
  previous: Suitcase | null,
  opened: boolean,
  writtenId: string | null,
) {
  if (opened || !writtenId) return;
  const stored = getGuestSuitcase();
  if (stored?.id !== writtenId) return;
  if (previous) saveGuestSuitcase(previous);
  else deleteGuestSuitcase();
}

export function draftItemsFromSeed(
  items: ReturnType<typeof toDraftWorkspaceSeedItems>,
): SuitcaseItem[] {
  return items.map((item) => ({
    ...item,
    id: item.id ?? `${DRAFT_ITEM_ID_PREFIX}${randomUUID()}`,
  }));
}
