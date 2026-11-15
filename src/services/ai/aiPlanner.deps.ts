/** Lazy: avoids pulling settings/gateway graphs into pure validation unit tests. */
export async function loadPlannerDeps() {
  const [
    { buildPlannerItineraryPrompt, buildPlannerModifyPrompt, buildPlannerRoadbookPrompt },
    { getAiPrompt },
    { generateStructuredResponse },
  ] = await Promise.all([
    import('../../data/ai/prompts'),
    import('../aiConfigService'),
    import('./aiUtils'),
  ]);
  return {
    buildPlannerItineraryPrompt,
    buildPlannerModifyPrompt,
    buildPlannerRoadbookPrompt,
    getAiPrompt,
    generateStructuredResponse,
  };
}
