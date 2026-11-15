import { type Schema, Type } from '../../types/ai';
import type { ItineraryItem, RoadbookDay, RoadbookSegment } from '../../types/models/Itinerary';
import { loadPlannerDeps } from './aiPlanner.deps';
import { resolvePlannerModel } from './plannerModels';

const ROADBOOK_TRANSPORT_MODES = ['walk', 'transit', 'car'] as const;

const ROADBOOK_SCHEMA: Schema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      dayIndex: { type: Type.INTEGER },
      segments: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            from: { type: Type.STRING },
            to: { type: Type.STRING },
            transportMode: { type: Type.STRING },
            duration: { type: Type.STRING },
            instructions: { type: Type.STRING },
            tips: { type: Type.STRING },
            transportCost: { type: Type.STRING },
            ticketCost: { type: Type.STRING },
            foodCost: { type: Type.STRING },
          },
          required: [
            'from',
            'to',
            'transportMode',
            'duration',
            'instructions',
            'transportCost',
            'ticketCost',
            'foodCost',
          ],
        },
      },
    },
    required: ['dayIndex', 'segments'],
  },
};

export const generateRoadbook = async (
  itineraryItems: ItineraryItem[],
  cityName: string,
  forcedModel?: 'flash' | 'pro',
): Promise<RoadbookDay[]> => {
  if (!itineraryItems || itineraryItems.length === 0) return [];

  const { buildPlannerRoadbookPrompt, getAiPrompt, generateStructuredResponse } =
    await loadPlannerDeps();

  const dayIndices = itineraryItems.map((item) => item.dayIndex);
  const uniqueDays = [...new Set(dayIndices)];
  const daysCount = uniqueDays.length;

  const selectedModel = resolvePlannerModel(forcedModel || (daysCount <= 2 ? 'flash' : 'pro'));

  const simplifiedSchedule = itineraryItems.map((item) => ({
    d: item.dayIndex,
    t: item.timeSlotStr,
    p: item.poi.name,
    a: item.poi.address,
    c: item.poi.coords ? { lat: item.poi.coords.lat, lng: item.poi.coords.lng } : undefined,
  }));

  const dbPrompt = await getAiPrompt('planner_roadbook', { cityName }, '');
  const fullPrompt = `${dbPrompt}\n\n${buildPlannerRoadbookPrompt(cityName, JSON.stringify(simplifiedSchedule))}`;

  const data = await generateStructuredResponse<RoadbookDay[]>(
    selectedModel,
    fullPrompt,
    ROADBOOK_SCHEMA,
    'roadbook',
  );

  return assertRoadbookAiResponse(data);
};

function assertRoadbookSegment(seg: unknown, dayIndex: number, segIndex: number): RoadbookSegment {
  if (seg == null || typeof seg !== 'object' || Array.isArray(seg)) {
    throw new Error(
      `Risposta Roadbook malformata: segments[${segIndex}] del giorno ${dayIndex} non è un oggetto.`,
    );
  }
  const s = seg as Record<string, unknown>;
  const requireNonEmptyString = (key: string): string => {
    const v = s[key];
    if (typeof v !== 'string' || v.trim().length === 0) {
      throw new Error(
        `Risposta Roadbook malformata: segments[${segIndex}].${key} del giorno ${dayIndex} deve essere una stringa non vuota.`,
      );
    }
    return v;
  };
  const from = requireNonEmptyString('from');
  const to = requireNonEmptyString('to');
  const transportMode = requireNonEmptyString('transportMode');
  if (!(ROADBOOK_TRANSPORT_MODES as readonly string[]).includes(transportMode)) {
    throw new Error(
      `Risposta Roadbook malformata: transportMode non ammesso (giorno ${dayIndex}, segmento ${segIndex}).`,
    );
  }
  const duration = requireNonEmptyString('duration');
  const instructions = requireNonEmptyString('instructions');
  const transportCost = requireNonEmptyString('transportCost');
  const ticketCost = requireNonEmptyString('ticketCost');
  const foodCost = requireNonEmptyString('foodCost');
  const tips = s.tips;
  if (tips !== undefined && typeof tips !== 'string') {
    throw new Error(
      `Risposta Roadbook malformata: tips deve essere una stringa quando presente (giorno ${dayIndex}).`,
    );
  }
  const fromAddress = s.fromAddress;
  const toAddress = s.toAddress;
  if (fromAddress !== undefined && typeof fromAddress !== 'string') {
    throw new Error(
      `Risposta Roadbook malformata: fromAddress deve essere una stringa quando presente (giorno ${dayIndex}).`,
    );
  }
  if (toAddress !== undefined && typeof toAddress !== 'string') {
    throw new Error(
      `Risposta Roadbook malformata: toAddress deve essere una stringa quando presente (giorno ${dayIndex}).`,
    );
  }
  return {
    from,
    to,
    transportMode: transportMode as RoadbookSegment['transportMode'],
    duration,
    instructions,
    transportCost,
    ticketCost,
    foodCost,
    ...(typeof tips === 'string' ? { tips } : {}),
    ...(typeof fromAddress === 'string' ? { fromAddress } : {}),
    ...(typeof toAddress === 'string' ? { toAddress } : {}),
  };
}

/**
 * Fail-closed shape check for Roadbook AI payloads.
 * Empty `segments: []` is allowed (a day may have no segments).
 * Duplicate `dayIndex` values are rejected (ambiguous day mapping).
 */
export function assertRoadbookAiResponse(data: unknown): RoadbookDay[] {
  if (!Array.isArray(data)) {
    throw new Error('Risposta Roadbook malformata: atteso un array di giornate.');
  }
  const days: RoadbookDay[] = [];
  const seenDayIndexes = new Set<number>();
  for (const day of data) {
    if (day == null || typeof day !== 'object' || Array.isArray(day)) {
      throw new Error('Risposta Roadbook malformata: giornata non oggetto.');
    }
    const record = day as { dayIndex?: unknown; segments?: unknown };
    if (
      typeof record.dayIndex !== 'number' ||
      !Number.isSafeInteger(record.dayIndex) ||
      record.dayIndex < 0
    ) {
      throw new Error('Risposta Roadbook malformata: dayIndex deve essere un intero sicuro ≥ 0.');
    }
    if (seenDayIndexes.has(record.dayIndex)) {
      throw new Error(`Risposta Roadbook malformata: dayIndex duplicato (${record.dayIndex}).`);
    }
    seenDayIndexes.add(record.dayIndex);
    if (!Array.isArray(record.segments)) {
      throw new Error('Risposta Roadbook malformata: segments deve essere un array.');
    }
    const dayIndex = record.dayIndex;
    const segments = record.segments.map((seg, i) => assertRoadbookSegment(seg, dayIndex, i));
    days.push({ dayIndex, segments });
  }
  return days;
}
