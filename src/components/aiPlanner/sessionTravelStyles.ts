import type { AiTravelStyle } from '../../context/AiPlannerContext';

const AI_TRAVEL_STYLE_VALUES = [
  'balanced',
  'leisure',
  'culture',
  'taste',
  'romantic',
  'adventure',
] as const satisfies readonly AiTravelStyle[];

export function isAiTravelStyle(value: string): value is AiTravelStyle {
  return (AI_TRAVEL_STYLE_VALUES as readonly string[]).includes(value);
}

/**
 * Coherent Planner travel-style selection (session data and toggle write path).
 * Valid AiTravelStyle ids only; deduped; `balanced` exclusive; max four;
 * overflow or empty/invalid → `balanced`.
 */
export function sessionTravelStyles(styles: unknown): AiTravelStyle[] {
  if (!Array.isArray(styles)) return ['balanced'];

  const seen = new Set<AiTravelStyle>();
  const valid: AiTravelStyle[] = [];
  for (const item of styles) {
    if (typeof item !== 'string' || !isAiTravelStyle(item)) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    valid.push(item);
  }

  if (valid.length === 0) return ['balanced'];
  if (valid.includes('balanced')) return ['balanced'];
  if (valid.length > 4) return ['balanced'];
  return valid;
}
