import { supabase } from '../supabaseClient';
import { linkSuitcaseToViaggio } from '../viaggio/viaggioSuitcaseService';

/**
 * Recupera tutte le valigie collegate a un itinerario.
 */
export const fetchLinkedSuitcaseIdsAsync = async (itineraryId: string): Promise<string[]> => {
  const { data, error } = await supabase
    .from('itinerary_suitcases')
    .select('suitcase_id')
    .eq('itinerary_id', itineraryId);

  if (error) throw error;
  return (data ?? []).flatMap((row) => (row.suitcase_id ? [row.suitcase_id] : []));
};

/** Diari collegati a una valigia. L'elenco vuoto è una lettura riuscita; l'errore viene rilanciato. */
export const fetchDiaryIdsLinkedToSuitcaseAsync = async (suitcaseId: string): Promise<string[]> => {
  const { data, error } = await supabase
    .from('itinerary_suitcases')
    .select('itinerary_id')
    .eq('suitcase_id', suitcaseId);

  if (error) throw error;
  return [...new Set((data ?? []).flatMap((row) => (row.itinerary_id ? [row.itinerary_id] : [])))];
};

export type SuitcaseTripLinkResult =
  | { status: 'diary_linked' }
  | { status: 'diary_and_viaggio_linked'; viaggioId: string }
  | {
      status: 'viaggio_link_failed';
      phase: 'viaggio_lookup' | 'viaggio_write';
      viaggioId: string | null;
      error: unknown;
    };

/**
 * Collega una valigia a un Diario e, se il Diario ha un viaggio_id, anche al Viaggio.
 * La prima scrittura resta un upsert idempotente e, se fallisce, rilancia l'errore:
 * i chiamanti esterni trattano la Promise risolta come collegamento riuscito.
 * Non annulla il Diario se la seconda associazione fallisce: quel caso è un esito restituito.
 */
export const linkSuitcaseToTripAsync = async (
  itineraryId: string,
  suitcaseId: string,
  userId?: string | null,
): Promise<SuitcaseTripLinkResult> => {
  const { error } = await supabase.from('itinerary_suitcases').upsert(
    {
      itinerary_id: itineraryId,
      suitcase_id: suitcaseId,
      user_id: userId || null,
    },
    { onConflict: 'itinerary_id,suitcase_id' },
  );

  if (error) throw error;

  const { data: diary, error: diaryError } = await supabase
    .from('itineraries')
    .select('viaggio_id')
    .eq('id', itineraryId)
    .maybeSingle();

  if (diaryError) {
    return {
      status: 'viaggio_link_failed',
      phase: 'viaggio_lookup',
      viaggioId: null,
      error: diaryError,
    };
  }

  const viaggioId = diary?.viaggio_id ?? null;
  if (!viaggioId) return { status: 'diary_linked' };

  try {
    await linkSuitcaseToViaggio(viaggioId, suitcaseId, userId);
  } catch (error: unknown) {
    return {
      status: 'viaggio_link_failed',
      phase: 'viaggio_write',
      viaggioId,
      error,
    };
  }

  return { status: 'diary_and_viaggio_linked', viaggioId };
};

/**
 * Scollega una valigia da un itinerario.
 */
export const unlinkSuitcaseAsync = async (
  itineraryId: string,
  suitcaseId: string,
): Promise<void> => {
  const { error } = await supabase
    .from('itinerary_suitcases')
    .delete()
    .eq('itinerary_id', itineraryId)
    .eq('suitcase_id', suitcaseId);

  if (error) throw error;
};
