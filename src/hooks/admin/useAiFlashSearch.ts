import { POI_CATEGORY_VALUES, POI_SUBCATEGORY_VALUES } from '../../constants/governance';
import { suggestNewPois } from '../../services/ai';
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

export const useAiFlashSearch = (runner: ReturnType<typeof useAiTaskRunner>) => {
  const { performStep, addLog, resetRunner, stopRunner, skipPendingSteps, updateStepStatus } =
    runner;

  const generateDraftsOnly = async (
    cityId: string,
    cityName: string,
    poiCount: number,
    categories: { id: string; label: string }[],
  ) => {
    const requestedCount = positiveItemCount(poiCount);
    if (requestedCount == null) {
      addLog('Quantità POI non valida: la ricerca non viene avviata.');
      return 'failed';
    }
    if (!Array.isArray(categories) || categories.length === 0) {
      addLog('Nessuna categoria richiesta: la ricerca non viene avviata.');
      return 'failed';
    }
    const prepared: { id: string; label: string }[] = [];
    const seenIds = new Set<string>();
    const seenSteps = new Set<string>();
    for (const cat of categories) {
      if (!isPlainRecord(cat)) {
        addLog('Categoria non valida: la ricerca non viene avviata.');
        return 'failed';
      }
      const id = typeof cat.id === 'string' ? cat.id.trim() : '';
      const label = typeof cat.label === 'string' ? cat.label.trim() : '';
      if (!id || !label || !isGenerationCategory(id)) {
        addLog(
          `Categoria non valida (${id || 'senza identificativo'}): la ricerca non viene avviata.`,
        );
        return 'failed';
      }
      const stepName = `Ricerca Flash: ${label}`;
      if (seenIds.has(id) || seenSteps.has(stepName)) {
        addLog('Categorie o etichette duplicate: la ricerca non viene avviata.');
        return 'failed';
      }
      seenIds.add(id);
      seenSteps.add(stepName);
      prepared.push({ id, label });
    }

    const initialSteps: StepReport[] = prepared.map((cat) => ({
      step: `Ricerca Flash: ${cat.label}`,
      status: 'pending' as const,
      itemsCount: 0,
      durationMs: 0,
    }));

    if (!resetRunner(initialSteps)) {
      addLog(CITY_GENERATOR_BUSY_MESSAGE);
      return 'busy';
    }
    addLog(`🚀 AVVIO RICERCA FLASH (Bozze non validate): ${cityName}`);

    let totalSaved = 0;
    let completed = 0;
    let failed = 0;
    let skipped = 0;
    try {
      for (const cat of prepared) {
        await delay(300);

        if (!isGenerationCategory(cat.id)) {
          addLog(`Categoria non valida (${cat.id}): nessuna bozza viene creata.`);
          updateStepStatus(
            `Ricerca Flash: ${cat.label}`,
            'skipped',
            0,
            0,
            'Categoria fuori dal vocabolario POI.',
          );
          skipped += 1;
          continue;
        }

        const savedForCat = await performStep(
          `Ricerca Flash: ${cat.label}`,
          async () => {
            // Genera con Flash
            const draftPois = await suggestNewPois(cityName, [], undefined, requestedCount, cat.id);

            // Salva subito come BOZZA (Draft) senza validazione
            let savedCount = 0;
            let discardedCount = 0;
            if (draftPois && draftPois.length > 0) {
              try {
                for (const pData of draftPois) {
                  const name = presentPoiName(pData.name);
                  if (!name) {
                    discardedCount += 1;
                    addLog('POI senza nome valido: non salvato.');
                    continue;
                  }
                  const safeSub = toPoiSubCategory(pData.subCategory);
                  const correctCategory = getCorrectCategory(
                    safeSub ?? '',
                    officialCategory(pData.category, cat.id),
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
                  savedCount++;
                }
              } catch (error) {
                if (error instanceof PartialStepError) throw error;
                const failure = new PartialStepError(
                  `${cat.label}: ${savedCount} chiamate a saveSinglePoi concluse senza errore del servizio. L'errore successivo può essere di preparazione o di persistenza e non è un mancato salvataggio dimostrato. Nessun rollback.`,
                  savedCount,
                );
                if (error instanceof Error) failure.cause = error;
                throw failure;
              }
            }
            if (discardedCount > 0) {
              throw new PartialStepError(
                `${cat.label}: ${savedCount} bozze persistite. ${discardedCount} risultati senza nome non salvati. La categoria non è integrale.`,
                savedCount,
              );
            }
            return savedCount;
          },
          (count) => count,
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
          `Ricerca flash non integrale. Completate: ${completed}. Fallite: ${failed}. Saltate: ${skipped}. Salvataggi conclusi senza errore: ${totalSaved}.`,
        );
        return 'failed';
      }
      addLog(
        `Ricerca flash completata. Completate: ${completed}. Fallite: ${failed}. Saltate: ${skipped}. Salvataggi conclusi senza errore: ${totalSaved}. Nessun risultato scartato. I POI restano in bozza.`,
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
      addLog(
        `Ricerca flash interrotta. Completate: ${completed}. Fallite: ${failed}. Saltate: ${skipped}. Salvataggi conclusi senza errore: ${totalSaved}. ${e instanceof Error ? e.message : String(e)}`,
      );
      return 'failed';
    } finally {
      stopRunner();
    }
  };

  return { generateDraftsOnly };
};
