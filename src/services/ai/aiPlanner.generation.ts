import { type Schema, Type } from '../../types/ai';
import { AI_TIMEOUT_REPLAY_WARNING } from './aiEdgeErrors';
import { loadPlannerDeps } from './aiPlanner.deps';
import {
  buildPlannerPoiSourceList,
  escapePlannerPromptField,
  selectPoisByTourismInterest,
} from './aiPlanner.poi';
import type { PlannerPoiRef, PlannerSessionConfig } from './aiPlanner.types';
import {
  assertPlannerGenerationConfig,
  canonicalizeMatchedPoiId,
  validatePlannerItinerary,
} from './aiPlanner.validation';
import { PLANNER_PRO_MODEL } from './plannerModels';
import type { AiItineraryItem, DailyLogistics } from './types';

const PLANNER_CLIENT_TIMEOUT_MS = 180_000;
const MAX_POIS_IN_PROMPT = 80;

const ITINERARY_SCHEMA: Schema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      dayIndex: { type: Type.INTEGER },
      time: { type: Type.STRING },
      activityName: { type: Type.STRING },
      category: { type: Type.STRING },
      description: { type: Type.STRING },
      matchedPoiId: { type: Type.STRING },
      lat: { type: Type.NUMBER },
      lng: { type: Type.NUMBER },
      visitDuration: { type: Type.STRING },
    },
    required: ['dayIndex', 'time', 'activityName', 'category', 'matchedPoiId', 'visitDuration'],
  },
};

function assertAbort(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
}

/**
 * Runs `task` with client timeout + AbortSignal rejection.
 * LIMIT (explicit): client abort/timeout does **not** guarantee cancellation of the remote
 * Gemini/HTTP request (`generateStructuredResponse` / supabase invoke do not accept
 * AbortSignal). Callers must discard late results (settled flag + no session update after abort).
 * Sync throws from `task()` still clear timer and abort listener.
 */
function runWithClientTimeoutAndSignal<T>(
  task: () => Promise<T>,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const settleReject = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const settleResolve = (value: T) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };

    const onAbort = () => settleReject(new DOMException('Aborted', 'AbortError'));
    const timeoutId = setTimeout(() => {
      settleReject(
        new Error(
          `Timeout: l'elaborazione sta impiegando più del previsto. ${AI_TIMEOUT_REPLAY_WARNING}`,
        ),
      );
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onAbort);
    };

    if (signal?.aborted) {
      settleReject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    signal?.addEventListener('abort', onAbort);

    let pending: Promise<T>;
    try {
      pending = task();
    } catch (error) {
      // Sync throw from task(): still clear timeout + abort listener.
      settleReject(error);
      return;
    }

    pending
      .then((value) => {
        if (signal?.aborted) {
          settleReject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        settleResolve(value);
      })
      .catch((error: unknown) => settleReject(error));
  });
}

export const generateItineraryPlan = async (
  daysCount: number,
  preferences: string,
  destination: string,
  availablePois: PlannerPoiRef[],
  config: PlannerSessionConfig,
  signal?: AbortSignal,
): Promise<AiItineraryItem[]> => {
  const { startTime: sessionStart, endTime: sessionEnd } = assertPlannerGenerationConfig(
    daysCount,
    config,
  );

  const styles = config.styles.length > 0 ? [...config.styles] : (['balanced'] as string[]);
  const stylesLabel = styles.join(', ');

  const generationTask = async () => {
    const t0 = performance.now();
    const { buildPlannerItineraryPrompt, getAiPrompt, generateStructuredResponse } =
      await loadPlannerDeps();
    const topPois = selectPoisByTourismInterest(availablePois, MAX_POIS_IN_PROMPT);
    // Prompt shortlist for matchedPoiId; full availablePois kept for base/hotel geo lookup.
    const dbSourceList = buildPlannerPoiSourceList(topPois);

    let dailyInstructions = '';
    const dailyLogs = config.dailyLogistics;
    const forcedStart = config.startLocation?.trim() || '';
    const forcedEnd = config.endLocation?.trim() || '';

    for (let i = 0; i < daysCount; i++) {
      const dayLog: Partial<DailyLogistics> = dailyLogs.find((l) => l.dayIndex === i) || {};
      const dayStartRaw =
        dayLog.start && dayLog.start.trim() !== '' ? dayLog.start.trim() : forcedStart;
      const dayEndRaw = dayLog.end && dayLog.end.trim() !== '' ? dayLog.end.trim() : forcedEnd;
      const dayStartSafe = dayStartRaw ? escapePlannerPromptField(dayStartRaw) : '';
      const dayEndSafe = dayEndRaw ? escapePlannerPromptField(dayEndRaw) : '';
      const dayStartLine = dayStartSafe
        ? `- Punto Partenza (Hotel/Base): "${dayStartSafe}"`
        : '- Punto Partenza (Hotel/Base): NON INDICATA — non inventare una località di partenza';
      const dayEndLine = dayEndSafe
        ? `- Punto Rientro (Hotel/Base): "${dayEndSafe}"`
        : '- Punto Rientro (Hotel/Base): NON INDICATO — non inventare una località di rientro';
      const startTimeRaw = dayLog.startTime?.trim() ? dayLog.startTime.trim() : sessionStart;
      const endTimeRaw = dayLog.endTime?.trim() ? dayLog.endTime.trim() : sessionEnd;
      // HH:MM already validated in assertPlannerGenerationConfig; escape still blocks control chars.
      const startTime = escapePlannerPromptField(startTimeRaw);
      const endTime = escapePlannerPromptField(endTimeRaw);
      dailyInstructions += `\nGIORNO ${i} (Index ${i}):\n${dayStartLine}\n${dayEndLine}\n- Orari Attivi: ${startTime} - ${endTime}.\n`;
    }

    assertAbort(signal);

    const tPrompt0 = performance.now();
    const stylePrompt = await getAiPrompt(
      'planner_itinerary',
      { destination, style: stylesLabel },
      `Sei un Travel Planner esperto per ${destination}. Stili richiesti (combinarli): ${stylesLabel}.`,
    );

    const constraints = `
VINCOLI OBBLIGATORI (verificati deterministicamente sul risultato):
- Combina tutti gli stili selezionati: ${stylesLabel}.
- Distanza massima tra tappe consecutive (anche tra giorni) e con le basi se geolocalizzate: ${config.globalMaxDistance} km. Usa solo coordinate dei POI in DB SOURCE; non inventare coordinate.
- visitDuration è vincolante: inizio tappa successiva >= fine visita precedente + buffer ${config.bufferMinutes} minuti. Buffer ≠ durata visita ≠ trasferimento (il trasferimento non è calcolato).
- Ordine cronologico obbligatorio nell'ordine restituito (non riordinare mentalmente le tappe).
- matchedPoiId: solo ID presenti in DB SOURCE (senza spazi ai bordi), oppure stringa vuota per attività personalizzata.
- HOURS_UNVERIFIED / HOURS_ESTIMATED: solo informativi; il sistema non verifica la compatibilità visita↔orari di apertura. Se assenti, non inventare orari.
`;

    const fullPrompt = `${stylePrompt}\n\n${buildPlannerItineraryPrompt(destination, stylesLabel, daysCount, preferences, dailyInstructions, dbSourceList)}\n${constraints}`;
    const promptPrepMs = Math.round(performance.now() - tPrompt0);

    assertAbort(signal);

    const model = PLANNER_PRO_MODEL;
    const tGemini0 = performance.now();
    const result = await generateStructuredResponse<AiItineraryItem[]>(
      model,
      fullPrompt,
      ITINERARY_SCHEMA,
      'planner',
    );
    const geminiMs = Math.round(performance.now() - tGemini0);

    assertAbort(signal);

    if (!Array.isArray(result)) {
      throw new Error("L'AI non ha restituito un itinerario valido.");
    }
    if (result.length === 0) {
      throw new Error("L'AI non ha generato nessuna tappa valida.");
    }

    validatePlannerItinerary(result, daysCount, topPois, config, availablePois);

    const normalized = result.map((item) => ({
      ...item,
      matchedPoiId: canonicalizeMatchedPoiId(item.matchedPoiId) ?? '',
    }));

    console.info('[MagicPlanner timing]', {
      model,
      daysCount,
      destination,
      promptPrepMs,
      geminiMs,
      totalTaskMs: Math.round(performance.now() - t0),
      promptChars: fullPrompt.length,
      poiCount: topPois.length,
      stops: normalized.length,
    });
    return normalized;
  };

  return runWithClientTimeoutAndSignal(generationTask, signal, PLANNER_CLIENT_TIMEOUT_MS);
};
