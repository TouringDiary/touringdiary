/**
 * Public facade for the Magic Planner AI service.
 * Implementation is split by responsibility; callers keep importing from this module
 * (or from `services/ai` which re-exports it).
 */

export { generateItineraryPlan } from './aiPlanner.generation';
export { assertModifyItineraryAiResponse, modifyItinerary } from './aiPlanner.modify';
export {
  buildPlannerPoiSourceList,
  cacheHasUsablePoiId,
  classifyOptionalTextField,
  describeOpeningHours,
  extractTrustedRealPoiCopy,
  findUsableCachedPoiById,
  hasTrustedGeoCoords,
  isDomainPoiCategory,
  isUsableCandidatePoi,
  lookupUsableCachedPoiById,
  type OptionalTextFieldClassification,
  resolveDestinationCityIdFromManifest,
  resolveTrustedPoiCityIdFromManifest,
  selectPoisByTourismInterest,
  summarizeOpeningHours,
  trustedCoordsFromUnknown,
  type UsableCachePoiLookup,
  usablePlannerActivityName,
  usablePoiImageUrl,
  usablePoiRating,
} from './aiPlanner.poi';
export { assertRoadbookAiResponse, generateRoadbook } from './aiPlanner.roadbook';
export type {
  PlannerGeoAnchor,
  PlannerPoiRef,
  PlannerSessionConfig,
} from './aiPlanner.types';
export {
  assertPlannerGenerationConfig,
  canonicalizeMatchedPoiId,
  classifyMatchedPoiId,
  classifyOptionalLatLngPair,
  isPlannerHhMm,
  type MatchedPoiIdClassification,
  type OptionalLatLngPairClassification,
  parseVisitDurationMinutes,
  validatePlannerItinerary,
} from './aiPlanner.validation';
export { PLANNER_FLASH_MODEL, PLANNER_PRO_MODEL, resolvePlannerModel } from './plannerModels';
export type { AiItineraryItem, DailyLogistics } from './types';
