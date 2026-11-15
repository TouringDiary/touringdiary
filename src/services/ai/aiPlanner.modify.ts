import { POI_CATEGORY_VALUES } from '../../constants/governance';
import { loadPlannerDeps } from './aiPlanner.deps';
import {
  buildPlannerPoiSourceList,
  buildPromptPoiByIdMap,
  hasTrustedGeoCoords,
  selectPoisByTourismInterest,
  usablePlannerActivityName,
} from './aiPlanner.poi';
import type { PlannerPoiRef } from './aiPlanner.types';
import {
  classifyOptionalLatLngPair,
  isPlannerHhMm,
  parseVisitDurationMinutes,
} from './aiPlanner.validation';
import { PLANNER_PRO_MODEL } from './plannerModels';
import type { AiItineraryItem } from './types';

const MAX_POIS_MODIFY = 40;

export const modifyItinerary = async (
  currentPlan: AiItineraryItem[],
  userRequest: string,
  destination: string,
  availablePois: PlannerPoiRef[],
): Promise<{ updatedPlan: AiItineraryItem[]; chatReply: string }> => {
  const { buildPlannerModifyPrompt, generateStructuredResponse } = await loadPlannerDeps();

  const planSummary = currentPlan.map((i) => ({
    d: i.dayIndex,
    t: i.time,
    n: i.activityName,
    id: i.matchedPoiId,
  }));
  const shortlist = selectPoisByTourismInterest(availablePois, MAX_POIS_MODIFY);
  // Fail-closed on duplicate usable ids before prompt build (no arbitrary pick / silent collapse).
  buildPromptPoiByIdMap(shortlist);
  const dbAlternatives = buildPlannerPoiSourceList(shortlist);

  const prompt = buildPlannerModifyPrompt(
    destination,
    JSON.stringify(planSummary),
    userRequest,
    dbAlternatives,
  );

  const result = await generateStructuredResponse<{
    updatedPlan: AiItineraryItem[];
    chatReply: string;
  }>(PLANNER_PRO_MODEL, prompt, undefined, 'modify');

  // matchedPoiId non vuoti devono essere ID della shortlist effettivamente inviata al modello.
  return assertModifyItineraryAiResponse(result, shortlist);
};

function assertModifyPlanStop(
  item: unknown,
  index: number,
  allowedMatchedPoiIds: ReadonlySet<string> | null,
): AiItineraryItem {
  if (item == null || typeof item !== 'object' || Array.isArray(item)) {
    throw new Error(
      `Risposta modifica itinerario malformata: updatedPlan[${index}] deve essere un oggetto.`,
    );
  }
  const r = item as Record<string, unknown>;
  const ctx = `updatedPlan[${index}]`;

  if (typeof r.dayIndex !== 'number' || !Number.isSafeInteger(r.dayIndex) || r.dayIndex < 0) {
    throw new Error(
      `Risposta modifica itinerario malformata: ${ctx}.dayIndex deve essere un intero sicuro ≥ 0.`,
    );
  }
  if (!isPlannerHhMm(r.time)) {
    throw new Error(
      `Risposta modifica itinerario malformata: ${ctx}.time deve essere HH:MM valido.`,
    );
  }
  const activityName = usablePlannerActivityName(
    typeof r.activityName === 'string' ? r.activityName : undefined,
  );
  if (activityName == null) {
    throw new Error(
      `Risposta modifica itinerario malformata: ${ctx}.activityName non utilizzabile.`,
    );
  }
  if (
    typeof r.category !== 'string' ||
    !(POI_CATEGORY_VALUES as readonly string[]).includes(r.category)
  ) {
    throw new Error(`Risposta modifica itinerario malformata: ${ctx}.category non ammessa.`);
  }
  if (typeof r.visitDuration !== 'string' || r.visitDuration.trim().length === 0) {
    throw new Error(
      `Risposta modifica itinerario malformata: ${ctx}.visitDuration obbligatoria e non vuota.`,
    );
  }
  if (parseVisitDurationMinutes(r.visitDuration) == null) {
    throw new Error(
      `Risposta modifica itinerario malformata: ${ctx}.visitDuration non interpretabile.`,
    );
  }
  if (r.description !== undefined && typeof r.description !== 'string') {
    throw new Error(
      `Risposta modifica itinerario malformata: ${ctx}.description deve essere una stringa quando presente.`,
    );
  }
  if (r.address !== undefined && typeof r.address !== 'string') {
    throw new Error(
      `Risposta modifica itinerario malformata: ${ctx}.address deve essere una stringa quando presente.`,
    );
  }

  let matchedPoiId: string | undefined;
  if (r.matchedPoiId !== undefined) {
    if (typeof r.matchedPoiId !== 'string') {
      throw new Error(
        `Risposta modifica itinerario malformata: ${ctx}.matchedPoiId deve essere una stringa quando presente.`,
      );
    }
    if (r.matchedPoiId.length === 0) {
      matchedPoiId = undefined;
    } else if (r.matchedPoiId !== r.matchedPoiId.trim()) {
      throw new Error(
        `Risposta modifica itinerario malformata: ${ctx}.matchedPoiId non canonico (spazi iniziali/finali).`,
      );
    } else {
      matchedPoiId = r.matchedPoiId;
    }
  }
  // Custom stops (absent/empty id) remain allowed. Non-empty ids must be in the prompt shortlist.
  if (matchedPoiId !== undefined && allowedMatchedPoiIds !== null) {
    if (!allowedMatchedPoiIds.has(matchedPoiId)) {
      throw new Error(
        `Risposta modifica itinerario malformata: ${ctx}.matchedPoiId non presente tra i POI forniti al modello (id=${matchedPoiId}).`,
      );
    }
  }

  const coordsPair = classifyOptionalLatLngPair(r.lat, r.lng);
  if (coordsPair.status === 'incomplete') {
    throw new Error(
      `Risposta modifica itinerario malformata: ${ctx} richiede lat e lng insieme quando uno è presente.`,
    );
  }
  if (coordsPair.status === 'invalid_type') {
    throw new Error(
      `Risposta modifica itinerario malformata: ${ctx}.lat/lng devono essere numeri finiti.`,
    );
  }
  let lat: number | undefined;
  let lng: number | undefined;
  if (coordsPair.status === 'ok') {
    if (!hasTrustedGeoCoords(coordsPair.lat, coordsPair.lng)) {
      throw new Error(
        `Risposta modifica itinerario malformata: ${ctx}.lat/lng non sono coordinate geografiche valide.`,
      );
    }
    lat = coordsPair.lat;
    lng = coordsPair.lng;
  }

  // AI lat/lng are never a trusted geo source for distance validation; include only a validated pair.
  const stop = {
    dayIndex: r.dayIndex,
    time: r.time as string,
    activityName,
    category: r.category,
    description: typeof r.description === 'string' ? r.description : '',
    visitDuration: r.visitDuration,
    ...(matchedPoiId !== undefined ? { matchedPoiId } : {}),
    ...(typeof r.address === 'string' ? { address: r.address } : {}),
    ...(lat !== undefined && lng !== undefined ? { lat, lng } : {}),
  };
  return stop as AiItineraryItem;
}

/**
 * Fail-closed shape check for modify-itinerary AI payloads (no silent plan/chat fallbacks).
 * When `allowedPromptPois` is provided, non-empty matchedPoiId must belong to that shortlist.
 */
export function assertModifyItineraryAiResponse(
  data: unknown,
  allowedPromptPois?: readonly PlannerPoiRef[],
): {
  updatedPlan: AiItineraryItem[];
  chatReply: string;
} {
  if (data == null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Risposta modifica itinerario malformata: atteso un oggetto.');
  }
  const record = data as { updatedPlan?: unknown; chatReply?: unknown };
  if (!Array.isArray(record.updatedPlan)) {
    throw new Error('Risposta modifica itinerario malformata: updatedPlan deve essere un array.');
  }
  if (record.updatedPlan.length === 0) {
    throw new Error(
      "Risposta modifica itinerario malformata: updatedPlan non puo essere vuoto (la modifica non cancella l'itinerario).",
    );
  }
  if (typeof record.chatReply !== 'string' || record.chatReply.trim().length === 0) {
    throw new Error(
      'Risposta modifica itinerario malformata: chatReply deve essere una stringa non vuota.',
    );
  }
  let allowedIds: ReadonlySet<string> | null = null;
  if (allowedPromptPois !== undefined) {
    // Detect duplicates explicitly before membership Set (same fail-closed policy as prompt map).
    const unique = buildPromptPoiByIdMap(allowedPromptPois);
    allowedIds = new Set(unique.keys());
  }
  return {
    updatedPlan: record.updatedPlan.map((item, i) => assertModifyPlanStop(item, i, allowedIds)),
    chatReply: record.chatReply,
  };
}
