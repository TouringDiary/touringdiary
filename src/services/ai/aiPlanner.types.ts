import type { TourismInterest } from '../../types/shared/primitives';
import type { DailyLogistics } from './types';

export type { AiItineraryItem, DailyLogistics } from './types';

/** Minimal POI ref consumed by planner prompts. */
export interface PlannerPoiRef {
  id: string;
  name: string;
  category: string;
  rating?: number;
  subCategory?: string;
  lat?: number;
  lng?: number;
  tourismInterest?: TourismInterest;
  /** Compact opening-hours summary when available and structured. */
  openingHoursSummary?: string;
  /** True when opening hours are marked estimated — not treated as verified. */
  openingHoursIsEstimated?: boolean;
}

/** Labeled trusted position (e.g. city centre) for base legs without a POI name match. */
export interface PlannerGeoAnchor {
  label: string;
  lat: number;
  lng: number;
}

/** Session config for itinerary generation — only fields this module uses. */
export interface PlannerSessionConfig {
  dailyLogistics: DailyLogistics[];
  startLocation?: string;
  endLocation?: string;
  /** All selected travel styles (combined in the prompt). */
  styles: readonly string[];
  globalMaxDistance: number;
  bufferMinutes: number;
  startTime?: string;
  endTime?: string;
  /**
   * Optional trusted anchors (city centre, …) resolved by exact label match.
   * Used only for base→stop / stop→base distance — never as matchedPoiId.
   */
  geoAnchors?: readonly PlannerGeoAnchor[];
}
