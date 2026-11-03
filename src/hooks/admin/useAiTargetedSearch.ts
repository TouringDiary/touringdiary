import { POI_CATEGORY_VALUES, POI_SUBCATEGORY_VALUES } from '../../constants/governance';
import { suggestNewPois } from '../../services/ai';
import { AiEdgeError } from '../../services/ai/aiEdgeErrors';
import { getCorrectCategory } from '../../services/ai/utils/taxonomyUtils';
import { saveSinglePoi } from '../../services/cityService';
import type { PointOfInterest, PoiSubCategory } from '../../types/index';
import { CITY_GENERATOR_BUSY_MESSAGE } from './magicCityCoreSections';
import { PartialStepError, type StepReport, type useAiTaskRunner } from './useAiTaskRunner';

// Helper delay
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function presentPoiName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function presentText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isGenerationCategory(value: string): boolean {
  return POI_CATEGORY_VALUES.some((category) => category === value && category !== 'all');
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  try {
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  } catch {
    return false;
  }
}

function positiveItemCount(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) return null;
  return value;
}

function addConfirmedCount(total: number, addition: number): number | null {
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(addition) || addition < 0) return null;
  const sum = total + addition;
  return Number.isSafeInteger(sum) ? sum : null;
}

function isDailyQuotaError(error: unknown): boolean {
  if (error instanceof AiEdgeError && error.code === 'QUOTA_EXCEEDED') return true;
  return error instanceof Error && error.message === 'QUOTA_EXCEEDED_DAILY';
}

function countText(value: unknown): string {
  return typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : 'non valido';
}

function officialCategory(value: unknown, fallback: string): string {
  if (typeof value === 'string' && isGenerationCategory(value)) return value;
  return fallback;
}

const toPoiSubCategory = (value: string | undefined): PoiSubCategory | undefined => {
  if (!value) return undefined;
  for (const v of POI_SUBCATEGORY_VALUES) {
    if (v === value) return v;
  }
  return undefined;
};

export const useAiTargetedSearch = (runner: ReturnType<typeof useAiTaskRunner>) => {
  const { performStep, addLog, resetRunner, stopRunner, skipPendingSteps } = runner;

  const generateTargetedPois = async (
    cityId: string,
    cityName: string,
    categoriesToSearch: Record<string, number>,
  ) => {
    if (!isPlainRecord(categoriesToSearch)) {
      addLog('Richiesta non valida: la ricerca non viene avviata.');
      return 'failed';
    }
    let rawEntries: [string, unknown][];
    try {
      rawEntries = Object.entries(categoriesToSearch);
    } catch {
      addLog('Richiesta non ispezionabile: la ricerca non viene avviata.');
      return 'failed';
    }
    const requested = rawEntries.map(([catId, rawCount]) => {
      const count = positiveItemCount(rawCount);
      const step = `Ricerca Mirata: ${catId} (${countText(rawCount)} item)`;
      const canonicalId = catId.trim();
      const valid =
        catId === canonicalId &&
        canonicalId.length > 0 &&
        isGenerationCategory(canonicalId) &&
        count != null;
      return { catId, count, step, valid };
    });
    if (requested.length === 0) {
      addLog('Nessuna categoria richiesta: la ricerca non viene avviata.');
      return 'failed';
    }

    const steps: StepReport[] = requested.map((entry) => ({
      step: entry.step,
      status: entry.valid ? 'pending' : 'skipped',
      itemsCount: 0,
      durationMs: 0,
      ...(entry.valid ? {} : { details: 'Categoria o quantità non valida.' }),
    }));

    if (!resetRunner(steps)) {
      addLog(CITY_GENERATOR_BUSY_MESSAGE);
      return 'busy';
    }
    addLog(`🚀 AVVIO RICERCA MIRATA: ${cityName}`);

    let totalSaved = 0;
    let completed = 0;
    let failed = 0;
    let skipped = 0;
    try {
      for (const entry of requested) {
        await delay(300);

        if (!entry.valid || entry.count == null) {
          addLog(`Richiesta non valida per ${entry.catId}: l'AI non viene chiamata.`);
          skipped += 1;
          continue;
        }
        const { catId, count } = entry;
        const stepName = entry.step;

        const savedForCat = await performStep(
          stepName,
          async () => {
            const items = await suggestNewPois(
              cityName,
              [],
              `Solo luoghi di tipo ${catId}`,
              count,
              catId,
            );

            let savedForCat = 0;
            let discardedForCat = 0;
            if (items && items.length > 0) {
              try {
                for (const pData of items) {
                  const name = presentPoiName(pData.name);
                  if (!name) {
                    discardedForCat += 1;
                    addLog('POI senza nome valido: non salvato.');
                    continue;
                  }
                  const safeSub = toPoiSubCategory(pData.subCategory);
                  const correctCategory = getCorrectCategory(
                    safeSub ?? '',
                    officialCategory(pData.category, catId),
                    name,
                  );
                  const interest = pData.tourismInterest;

                  const address = presentText(pData.address);
                  const newPoi: PointOfInterest = {
                    id: '',
                    name,
                    category: correctCategory,
                    subCategory: toPoiSubCategory(pData.subCategory),
                    description: presentText(pData.description) ?? '',
                    imageUrl: '',
                    cityId: cityId,
                    status: 'draft',
                    dateAdded: new Date().toISOString(),
                    aiReliability: 'low',
                    ...(address ? { address } : {}),
                    ...(interest === 'high' || interest === 'medium' || interest === 'low'
                      ? { tourismInterest: interest }
                      : {}),
                  };
                  await saveSinglePoi(newPoi, cityId);
                  savedForCat++;
                }
              } catch (error) {
                if (error instanceof PartialStepError) throw error;
                const failure = new PartialStepError(
                  `${catId}: ${savedForCat} chiamate a saveSinglePoi concluse senza errore del servizio. L'errore successivo può essere di preparazione o di persistenza e non è un mancato salvataggio dimostrato. Nessun rollback.`,
                  savedForCat,
                );
                if (error instanceof Error) failure.cause = error;
                throw failure;
              }
            }
            if (discardedForCat > 0) {
              throw new PartialStepError(
                `${catId}: ${savedForCat} bozze persistite. ${discardedForCat} risultati senza nome non salvati. La ricerca non è integrale.`,
                savedForCat,
              );
            }
            return savedForCat;
          },
          (cnt) => cnt,
        );
        const nextSaved = addConfirmedCount(totalSaved, savedForCat);
        if (nextSaved == null) {
          addLog(
            'Conteggio cumulativo non rappresentabile: il totale confermato non viene aggiornato.',
          );
        } else {
          totalSaved = nextSaved;
        }
        completed += 1;
      }

      if (skipped > 0) {
        addLog(
          `Ricerca mirata chiusa. Completate: ${completed}. Fallite: ${failed}. Non eseguite: ${skipped}. Salvataggi conclusi senza errore: ${totalSaved}.`,
        );
        return 'failed';
      }
      addLog(
        `Ricerca mirata completata. Completate: ${completed}. Fallite: ${failed}. Non eseguite: ${skipped}. Salvataggi conclusi senza errore: ${totalSaved}. Nessun risultato scartato.`,
      );
      return 'completed';
    } catch (e: unknown) {
      failed += 1;
      if (e instanceof PartialStepError) {
        const nextSaved = addConfirmedCount(totalSaved, e.persistedCount);
        if (nextSaved == null) {
          addLog(
            'Conteggio cumulativo non rappresentabile: il totale confermato non viene aggiornato.',
          );
        } else {
          totalSaved = nextSaved;
        }
      }
      skipPendingSteps('Non eseguito: la ricerca si è interrotta prima di questa categoria.');
      if (isDailyQuotaError(e)) {
        addLog(
          `⛔ STOP: Quota giornaliera Google esaurita. Completate: ${completed}. Fallite: ${failed}. Non eseguite: ${skipped}. Salvataggi conclusi senza errore: ${totalSaved}. Restano nel database.`,
        );
      } else {
        addLog(
          `❌ ERRORE RICERCA MIRATA: ${e instanceof Error ? e.message : String(e)}. Completate: ${completed}. Fallite: ${failed}. Non eseguite: ${skipped}. Salvataggi conclusi senza errore: ${totalSaved}. Restano nel database.`,
        );
      }
      return 'failed';
    } finally {
      stopRunner();
    }
  };

  return { generateTargetedPois };
};
