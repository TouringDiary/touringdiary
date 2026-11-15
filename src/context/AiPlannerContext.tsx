import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import type { AiItineraryItem, DailyLogistics } from '../services/ai/types';
import { addCivilDays, formatCivilDate } from '../utils/civilDate';

export type AiTravelStyle = 'balanced' | 'leisure' | 'culture' | 'taste' | 'romantic' | 'adventure';

export interface AiSessionState {
  /** Display name of the selected destination city (manifest). */
  destination: string;
  /** Manifest city id — required for generation; empty until a suggestion is chosen. */
  destinationCityId: string;
  preferences: string;
  startDate: string;
  endDate: string;
  daysCount: number;
  startTime: string;
  endTime: string;
  startLocation: string;
  endLocation: string;
  dailyLogistics: DailyLogistics[];
  generatedPlan: AiItineraryItem[] | null;
  /**
   * Canonical multi-style selection (product: combine all selected styles).
   * Callers that still write only `style` are normalized to a one-element `styles`.
   */
  styles: AiTravelStyle[];
  /**
   * First selected style — kept for callers outside this change set
   * (`AiPlannerForm`, `AiItineraryModal`) until they pass `styles` explicitly.
   */
  style: AiTravelStyle;
  globalMaxDistance: number;
  bufferMinutes: number;
}

interface AiPlannerContextType {
  aiSession: AiSessionState;
  updateAiSession: (updates: Partial<AiSessionState>) => void;
  resetAiSession: () => void;
}

const AiPlannerContext = createContext<AiPlannerContextType | undefined>(undefined);

const DEFAULT_STYLE: AiTravelStyle = 'balanced';

function createInitialSession(): AiSessionState {
  const startDate = formatCivilDate(new Date());
  const endDate = addCivilDays(startDate, 1) ?? startDate;
  return {
    destination: '',
    destinationCityId: '',
    preferences: '',
    startDate,
    endDate,
    daysCount: 2,
    startTime: '09:30',
    endTime: '19:30',
    startLocation: '',
    endLocation: '',
    dailyLogistics: [],
    generatedPlan: null,
    styles: [DEFAULT_STYLE],
    style: DEFAULT_STYLE,
    globalMaxDistance: 15,
    bufferMinutes: 15,
  };
}

function normalizeStyles(styles: readonly AiTravelStyle[]): AiTravelStyle[] {
  const unique: AiTravelStyle[] = [];
  for (const style of styles) {
    if (!unique.includes(style)) unique.push(style);
  }
  return unique.length > 0 ? unique : [DEFAULT_STYLE];
}

export const AiPlannerProvider = ({ children }: { children?: ReactNode }) => {
  const [aiSession, setAiSession] = useState<AiSessionState>(createInitialSession);

  const updateAiSession = useCallback((updates: Partial<AiSessionState>) => {
    setAiSession((prev) => {
      const next: AiSessionState = { ...prev, ...updates };

      // Destination ↔ cityId coherence: changing the name without an explicit new id
      // invalidates the previous id. Providing both (or only id) leaves them as written.
      if (updates.destination !== undefined && updates.destinationCityId === undefined) {
        if (updates.destination !== prev.destination) {
          next.destinationCityId = '';
        }
      }

      if (updates.styles !== undefined) {
        const styles = normalizeStyles(updates.styles);
        next.styles = styles;
        next.style = styles[0] ?? DEFAULT_STYLE;
      } else if (updates.style !== undefined) {
        // Legacy single-style writers: keep styles in sync as one element.
        next.style = updates.style;
        next.styles = [updates.style];
      }
      return next;
    });
  }, []);

  const resetAiSession = useCallback(() => {
    setAiSession(createInitialSession());
  }, []);

  const value = useMemo<AiPlannerContextType>(
    () => ({
      aiSession,
      updateAiSession,
      resetAiSession,
    }),
    [aiSession, updateAiSession, resetAiSession],
  );

  return <AiPlannerContext.Provider value={value}>{children}</AiPlannerContext.Provider>;
};

export const useAiPlanner = () => {
  const context = useContext(AiPlannerContext);
  if (!context) throw new Error('useAiPlanner must be used within AiPlannerProvider');
  return context;
};
