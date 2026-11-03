import type { User } from '../types/index';
import { runGuardedCityGeneratorAction } from './admin/cityGeneratorGuard';
import { type CompleteCityConfig, useAiCompleteCity } from './admin/useAiCompleteCity';
// SUB-HOOKS (Modules)
import { useAiFlashSearch } from './admin/useAiFlashSearch';
import { useAiMagicCity } from './admin/useAiMagicCity';
import { useAiTargetedSearch } from './admin/useAiTargetedSearch';
import { type StepReport, useAiTaskRunner } from './admin/useAiTaskRunner';
import { useAiValidation } from './admin/useAiValidation';

export type { CompleteCityConfig, StepReport };
export type FlashCategoryRef = { id: string; label: string };

export type CityGeneratorRunResult = 'busy' | 'completed' | 'failed';

export { runGuardedCityGeneratorAction } from './admin/cityGeneratorGuard';

export const useCityGenerator = (onComplete?: () => void) => {
  // 1. Core Runner (State & Logs)
  const runner = useAiTaskRunner();
  const {
    processLog,
    stepReports,
    isProcessing,
    isRecovered,
    sessionPersistenceFailed,
    addLog,
    clearSession,
  } = runner;

  // 2. Initialize Sub-Modules
  const { verifyDraftsBatch } = useAiValidation(runner);
  const { generateTargetedPois } = useAiTargetedSearch(runner);
  const { generateDraftsOnly } = useAiFlashSearch(runner);
  const { executeMagicAdd } = useAiMagicCity(runner, verifyDraftsBatch);
  const { executeCompleteCity } = useAiCompleteCity(runner, verifyDraftsBatch);

  const handleCompletionWrapper = <T>(fn: () => Promise<T>) =>
    runGuardedCityGeneratorAction({
      isRunActive: runner.isRunActive,
      addLog,
      onComplete,
      run: fn,
    });

  const fixMissingStats = async (_targets: unknown[] | { id?: string }[], _mode: string) => {
    addLog('Funzionalità fixMissingStats non ancora implementata nel nuovo sistema modulare.');
  };

  return {
    // State
    processLog,
    stepReports,
    isProcessing,
    isRecovered,
    sessionPersistenceFailed,

    // Exposed Actions
    executeMagicAdd: (
      cityName: string,
      poiCount?: number,
      user?: User,
      existingCityId?: string,
      adminRegion?: string,
    ) =>
      handleCompletionWrapper(() =>
        executeMagicAdd(cityName, poiCount, user, existingCityId, adminRegion),
      ),

    executeCompleteCity: (
      cityId: string,
      cityName: string,
      config: CompleteCityConfig,
      user?: User,
    ) => handleCompletionWrapper(() => executeCompleteCity(cityId, cityName, config, user)),

    generateTargetedPois: (cityId: string, cityName: string, cats: Record<string, number>) =>
      handleCompletionWrapper(() => generateTargetedPois(cityId, cityName, cats)),

    verifyDraftsBatch: (
      cityId: string,
      cityName: string,
      user?: User,
      catFilter?: string,
      targetIds?: string[],
    ) =>
      handleCompletionWrapper(() =>
        verifyDraftsBatch(cityId, cityName, user, catFilter, targetIds),
      ),

    generateDraftsOnly: (
      cityId: string,
      cityName: string,
      count: number,
      cats: FlashCategoryRef[],
    ) => handleCompletionWrapper(() => generateDraftsOnly(cityId, cityName, count, cats)),

    clearSession, // NEW

    // Legacy
    fixMissingStats,
  };
};
