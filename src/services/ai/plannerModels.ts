/**
 * Model IDs used by Magic Planner (itinerary, modify, roadbook).
 *
 * These constants are the only IDs this module resolves to. They do **not** prove
 * live API availability — that must be verified against the Gemini API at runtime.
 *
 * `resolvePlannerModel` behavior (documented, not silent):
 * - `forced` absent (`undefined`) or `''` → **explicit default** to `PLANNER_PRO_MODEL`
 * - known aliases / current ids / obsolete ids → **explicit mapping** to Flash or Pro
 * - any other unknown string → **throws** (no silent Flash/Pro fallback, no “contains flash”)
 *
 * Edge `gemini-task` credit class: model id containing `flash` → flash unit, else → pro.
 */

export const PLANNER_PRO_MODEL = 'gemini-3.1-pro-preview' as const;
export const PLANNER_FLASH_MODEL = 'gemini-2.5-flash' as const;

export type PlannerModelId = typeof PLANNER_PRO_MODEL | typeof PLANNER_FLASH_MODEL;

const OBSOLETE_FLASH = new Set([
  'gemini-2.0-flash',
  'gemini-2.0-flash-001',
  'gemini-2.0-flash-lite',
  'gemini-2.0-flash-lite-001',
]);

/** Pro IDs retired for new API access (404 NOT_FOUND) — map to current Pro. */
const OBSOLETE_PRO = new Set(['gemini-2.0-pro', 'gemini-2.5-pro']);

/**
 * Resolves planner model selection for callers.
 *
 * - Omitting `forced`, or passing `''`, returns `PLANNER_PRO_MODEL` (explicit default).
 * - `'flash'` / `'pro'`, current ids, and known obsolete ids map explicitly to the pair.
 * - Any other string throws — no silent fallback to Flash or Pro.
 */
export function resolvePlannerModel(forced?: 'flash' | 'pro' | string): PlannerModelId {
  if (forced === undefined || forced === '') {
    return PLANNER_PRO_MODEL;
  }
  if (forced === 'flash' || forced === PLANNER_FLASH_MODEL) {
    return PLANNER_FLASH_MODEL;
  }
  if (forced === 'pro' || forced === PLANNER_PRO_MODEL) {
    return PLANNER_PRO_MODEL;
  }
  if (OBSOLETE_FLASH.has(forced)) {
    return PLANNER_FLASH_MODEL;
  }
  if (OBSOLETE_PRO.has(forced)) {
    return PLANNER_PRO_MODEL;
  }
  throw new Error(
    `Modello Planner non riconosciuto: "${forced}". Usare "flash", "pro", "${PLANNER_FLASH_MODEL}" o "${PLANNER_PRO_MODEL}".`,
  );
}
