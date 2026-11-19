import type { Itinerary, ItineraryItem } from '../types/models/Itinerary';

/**
 * Revisione dei soli dati che `prepareItineraryForPdf` copia nel documento.
 * Nome, date e note di viaggio restano fuori: il modale li legge dall'itinerario vivo.
 * `updatedAt` e `lastModifiedBy` non rientrano: un autosave o un sync senza variazioni
 * delle tappe non deve rifare immagini e QR.
 * Il nome entra solo se non c'è una città da cui derivare la copertina, perché in quel
 * caso la preparazione lo usa come etichetta di fallback.
 */
export function exportPreparationRevision(itinerary: Itinerary): string {
  const parts: string[] = [];
  const hasFetchableCity = itinerary.items.some(
    (item) => item.cityId !== '' && item.cityId !== 'custom' && item.cityId !== 'unknown',
  );
  if (!hasFetchableCity) push(parts, itinerary.name);
  for (const item of itinerary.items) pushItem(parts, item);
  return parts.join('\u001f');
}

function pushItem(parts: string[], item: ItineraryItem): void {
  push(parts, item.id);
  push(parts, item.dayIndex);
  push(parts, item.timeSlotStr);
  push(parts, item.cityId);
  push(parts, item.isResource ? 1 : 0);
  push(parts, item.isCustom ? 1 : 0);
  push(parts, item.type ?? '');
  push(parts, item.notes ?? '');
  const poi = item.poi;
  push(parts, poi.id);
  push(parts, poi.name);
  push(parts, poi.description);
  push(parts, poi.imageUrl ?? '');
  push(parts, poi.category);
  push(parts, poi.address ?? '');
  push(parts, poi.visitDuration ?? '');
  push(parts, poi.resourceType ?? '');
  const coords = poi.coords;
  if (coords) {
    push(parts, 1);
    push(parts, coords.lat);
    push(parts, coords.lng);
  } else {
    push(parts, 0);
  }
  const contact = poi.contactInfo;
  push(parts, contact?.phone ?? '');
  push(parts, contact?.email ?? '');
  push(parts, contact?.whatsapp ?? '');
  push(parts, contact?.website ?? '');
}

function push(parts: string[], value: string | number): void {
  const text = String(value);
  parts.push(String(text.length), text);
}

/** La preparazione accettata è ancora quella avviata per questi dati. */
export function exportPreparationIsCurrent(input: {
  request: number;
  activeRequest: number;
  sourceRevision: string;
  currentRevision: string;
}): boolean {
  return input.request === input.activeRequest && input.sourceRevision === input.currentRevision;
}

/**
 * Un risultato di preparazione aggiorna lo stato solo se il modale è ancora aperto
 * sulla stessa sessione. La sessione cambia appena `isOpen` diventa falso, prima
 * della cleanup dell'effect.
 */
export function exportPreparedResultIsCurrent(input: {
  request: number;
  activeRequest: number;
  sourceRevision: string;
  currentRevision: string;
  modalOpen: boolean;
  session: number;
  activeSession: number;
}): boolean {
  return (
    input.modalOpen && input.session === input.activeSession && exportPreparationIsCurrent(input)
  );
}

/**
 * Il caricamento della generazione resta di questa sessione solo se il token
 * è ancora corrente, il modale è aperto e la sessione non è cambiata.
 * Una generazione precedente non azzera lo spinner di quella successiva.
 */
export function exportGenerationStillCurrent(input: {
  generationToken: number;
  activeGenerationToken: number;
  modalOpen: boolean;
  session: number;
  activeSession: number;
}): boolean {
  return (
    input.generationToken === input.activeGenerationToken &&
    input.modalOpen &&
    input.session === input.activeSession
  );
}

/**
 * PDF e DOCX si salvano solo se il modale è aperto e preparazione e generazione
 * appartengono ancora alla stessa versione del viaggio.
 */
export function exportDownloadIsCurrent(input: {
  prepareRequest: number;
  activePrepareRequest: number;
  generationToken: number;
  activeGenerationToken: number;
  sourceId: string | null | undefined;
  currentId: string | null | undefined;
  sourceRevision: string;
  currentRevision: string;
  modalOpen: boolean;
  session: number;
  activeSession: number;
}): boolean {
  return (
    exportPreparedResultIsCurrent({
      request: input.prepareRequest,
      activeRequest: input.activePrepareRequest,
      sourceRevision: input.sourceRevision,
      currentRevision: input.currentRevision,
      modalOpen: input.modalOpen,
      session: input.session,
      activeSession: input.activeSession,
    }) &&
    exportGenerationStillCurrent(input) &&
    input.sourceId === input.currentId
  );
}
