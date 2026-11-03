import { POI_CATEGORY_VALUES, POI_SUBCATEGORY_VALUES } from '../../constants/governance';
import { verifyPoisBatch } from '../../services/ai';
import type { VerifiedPoiResult } from '../../services/ai/generators/poiGenerator';
import { getCorrectCategory } from '../../services/ai/utils/taxonomyUtils';
import { getCityDetails, getPoisByCityId, saveSinglePoi } from '../../services/cityService';
import type { OpeningHours, PointOfInterest, PoiSubCategory, User } from '../../types/index';
import { CITY_GENERATOR_BUSY_MESSAGE, isPresentCityCoords } from './magicCityCoreSections';
import {
  classifyVerifiedPoiResults,
  PartialStepError,
  registeredStepRefusal,
  type StepReport,
  type useAiTaskRunner,
} from './useAiTaskRunner';

export interface ValidationOptions {
  keepLogs?: boolean;
  /** Nome dello step già registrato dal runner chiamante. Obbligatorio con keepLogs. */
  registeredStep?: string;
}

export type VerifyDraftsBatchFn = (
  cityId: string,
  cityName: string,
  user?: User,
  categoryFilter?: string,
  targetIds?: string[],
  options?: ValidationOptions,
) => Promise<number | 'busy'>;

function parseGeoCoords(
  input: { lat: number; lng: number } | undefined,
): { lat: number; lng: number } | null {
  if (!input) return null;
  const { lat, lng } = input;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function parseVerifiedCoords(verified: VerifiedPoiResult): { lat: number; lng: number } | null {
  if (verified.coords) {
    const fromCoords = parseGeoCoords(verified.coords);
    if (fromCoords) return fromCoords;
  }
  if (typeof verified.lat === 'number' && typeof verified.lng === 'number') {
    return parseGeoCoords({ lat: verified.lat, lng: verified.lng });
  }
  return null;
}

function presentText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function openingHoursFromAi(
  _verified: VerifiedPoiResult,
  existing: OpeningHours | null | undefined,
): OpeningHours | null | undefined {
  // Il testo AI non indica la fascia. Non viene assegnato al mattino.
  return existing ?? null;
}

function toPoiSubCategory(value: unknown): PoiSubCategory | undefined {
  if (typeof value !== 'string') return undefined;
  for (const candidate of POI_SUBCATEGORY_VALUES) {
    if (candidate === value) return candidate;
  }
  return undefined;
}

function poiIdentity(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function officialCategory(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  for (const category of POI_CATEGORY_VALUES) {
    if (category !== 'all' && category === value) return category;
  }
  return null;
}

function isTourismInterest(value: unknown): value is PointOfInterest['tourismInterest'] {
  return value === 'high' || value === 'medium' || value === 'low';
}

function normalizeTargetIds(value: string[] | undefined): string[] | undefined | null {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return null;
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string') return null;
    const id = item.trim();
    if (id.length === 0) return null;
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

export const useAiValidation = (runner: ReturnType<typeof useAiTaskRunner>) => {
  const { performStep, addLog, resetRunner, stopRunner, skipPendingSteps, updateStepStatus } =
    runner;

  const verifyDraftsBatch: VerifyDraftsBatchFn = async (
    cityId,
    cityName,
    _user,
    categoryFilter,
    targetIds,
    options = {},
  ) => {
    if (
      categoryFilter &&
      !POI_CATEGORY_VALUES.some((category) => category === categoryFilter && category !== 'all')
    ) {
      const reason = 'Categoria di validazione non prevista.';
      addLog(reason);
      throw new Error(reason);
    }

    if (options.keepLogs) {
      const message = registeredStepRefusal(runner.getSnapshot().reports, options.registeredStep);
      if (message) {
        addLog(message);
        throw new Error(message);
      }
    }

    const selectedIds = normalizeTargetIds(targetIds);
    if (selectedIds === null) {
      const reason = 'Identificativi di validazione non validi.';
      addLog(reason);
      if (options.keepLogs && options.registeredStep) {
        updateStepStatus(options.registeredStep, 'skipped', 0, 0, reason);
      }
      throw new Error(reason);
    }

    const stepName = options.registeredStep
      ? options.registeredStep
      : categoryFilter
        ? `Validazione Pro: ${categoryFilter}`
        : selectedIds
          ? `Validazione Selezione (${selectedIds.length})`
          : 'Validazione Pro Massiva';

    if (selectedIds !== undefined && selectedIds.length === 0) {
      addLog('⚠️ Nessun POI selezionato per la validazione.');
      if (options.keepLogs && options.registeredStep) {
        updateStepStatus(options.registeredStep, 'skipped', 0, 0, 'Nessun POI da validare.');
      }
      return 0;
    }

    let sessionStarted = false;
    if (!options.keepLogs) {
      const steps: StepReport[] =
        !categoryFilter && !selectedIds
          ? [
              { step: 'Recupero Bozze DB', status: 'pending', itemsCount: 0, durationMs: 0 },
              { step: stepName, status: 'pending', itemsCount: 0, durationMs: 0 },
            ]
          : categoryFilter
            ? [{ step: stepName, status: 'pending', itemsCount: 0, durationMs: 0 }]
            : selectedIds
              ? [{ step: stepName, status: 'pending', itemsCount: 0, durationMs: 0 }]
              : [];
      if (steps.length > 0 && !resetRunner(steps)) {
        addLog(CITY_GENERATOR_BUSY_MESSAGE);
        return 'busy';
      }
      sessionStarted = steps.length > 0;
    }

    const markNotRun = (reason: string) => {
      if (options.keepLogs) {
        if (options.registeredStep)
          updateStepStatus(options.registeredStep, 'skipped', 0, 0, reason);
        return;
      }
      if (sessionStarted) skipPendingSteps(reason);
    };

    addLog(`🚀 AVVIO VALIDAZIONE PRO: ${cityName}`);

    try {
      let cityCenterCoords: { lat: number; lng: number } | null = null;
      try {
        const cityDetails = await getCityDetails(cityId, undefined, { peopleAudience: 'admin' });
        if (cityDetails && cityDetails.id !== cityId) {
          addLog('La città letta non appartiene alla richiesta: il centro non viene usato.');
        } else if (cityDetails) {
          cityCenterCoords = isPresentCityCoords(cityDetails.coords) ? cityDetails.coords : null;
          if (cityCenterCoords && !categoryFilter) {
            addLog(`📍 Centro città riferimento: ${cityCenterCoords.lat}, ${cityCenterCoords.lng}`);
          }
        }
      } catch (err: unknown) {
        const cause = err instanceof Error && err.message ? err.message : 'lettura non riuscita';
        addLog(`Lettura del centro città non riuscita: ${cause}.`);
      }

      if (!cityCenterCoords) {
        addLog(
          '❌ Centro città non disponibile o coordinate non valide: validazione Pro non eseguita (fail-closed).',
        );
        markNotRun('Centro città non disponibile o coordinate non valide.');
        throw new Error(
          'Centro città non disponibile o coordinate non valide: validazione Pro non eseguita.',
        );
      }

      const loadDrafts = async () => {
        const allPois = await getPoisByCityId(cityId);
        const sameCity = allPois.filter((poi) => poi.cityId === cityId);
        if (selectedIds && selectedIds.length > 0) {
          return sameCity.filter((p) => selectedIds.includes(p.id));
        }
        return sameCity.filter((p) => {
          if (p.status === 'published') return false;
          const needsWork =
            p.status === 'draft' ||
            p.status === 'needs_check' ||
            p.aiReliability === 'low' ||
            !parseGeoCoords(p.coords ?? undefined);
          const isCategoryMatch = categoryFilter ? p.category === categoryFilter : true;
          return needsWork && isCategoryMatch;
        });
      };

      const draftsToVerify =
        sessionStarted && !categoryFilter && !selectedIds
          ? await performStep(
              'Recupero Bozze DB',
              loadDrafts,
              (rows) => rows.length,
              (rows) => (rows.length === 0 ? 'Nessun POI da validare' : `${rows.length} bozze`),
            )
          : await loadDrafts();

      if (selectedIds && selectedIds.length > 0) {
        const found = new Set(draftsToVerify.map((poi) => poi.id));
        const missing = selectedIds.filter((id) => !found.has(id));
        if (missing.length > 0) {
          const message = `Selezione incompleta: ${missing.length} identificativi non trovati. La validazione non prosegue.`;
          addLog(message);
          markNotRun(message);
          throw new Error(message);
        }
      }

      if (draftsToVerify.length === 0) {
        addLog('⚠️ Nessun POI da validare trovato.');
        markNotRun('Nessun POI da validare.');
        return 0;
      }

      const resultStats = await performStep(
        stepName,
        async () => {
          const inputList = draftsToVerify.map((p) => ({
            id: p.id,
            name: p.name,
            category: p.category,
            subCategory: p.subCategory,
            address: p.address,
          }));

          const verifiedResults = await verifyPoisBatch(inputList, cityName, cityCenterCoords);

          const classified = classifyVerifiedPoiResults(verifiedResults);
          const verifiedById = classified.byId;
          for (const id of classified.discordantIds) {
            addLog(
              `Esiti AI multipli e discordanti per ${id}: nessuno viene applicato, manca una scelta affidabile.`,
            );
          }
          for (const id of classified.identicalDuplicateIds) {
            addLog(
              `Esiti AI duplicati e identici per ${id}: si conserva il primo e si ignorano gli altri.`,
            );
          }

          let successCount = 0;
          let draftKeptCount = 0;
          let invalidCount = 0;
          let missingAiCount = 0;
          let duplicateCount = 0;
          let discordantCount = 0;
          let persisted = 0;
          let examined = 0;
          const discordantIds = new Set(classified.discordantIds);
          const unfinishedMessage = () => {
            const notStarted = Math.max(0, draftsToVerify.length - examined - 1);
            return `${persisted} POI persistiti. Il POI corrente non è stato completato. Non ancora esaminati: ${notStarted}. Nessuna cancellazione compensativa.`;
          };
          const persistPoi = async (poi: PointOfInterest) => {
            try {
              await saveSinglePoi(poi, cityId, undefined, { primaryImage: 'preserve_assignment' });
              persisted += 1;
            } catch (error) {
              const failure = new PartialStepError(unfinishedMessage(), persisted);
              if (error instanceof Error) failure.cause = error;
              throw failure;
            }
          };

          try {
            for (const originalPoi of draftsToVerify) {
              const originalId = poiIdentity(originalPoi.id);
              const verified = originalId ? verifiedById.get(originalId) : undefined;
              if (originalId && discordantIds.has(originalId)) {
                discordantCount += 1;
                examined += 1;
                continue;
              }

              if (!verified) {
                addLog(`⚠️ Nessun esito AI per: ${originalPoi.name}`);
                missingAiCount++;
                examined += 1;
                continue;
              }

              if (verified.aiReliability === 'duplicate') {
                addLog(
                  `Duplicato segnalato, non rimosso: la classificazione AI di ${originalPoi.name} non è una conferma indipendente.`,
                );
                duplicateCount += 1;
                examined += 1;
                continue;
              }

              if (verified.status === 'invalid') {
                const invalidText = presentText(verified.description);
                const nextStatus =
                  originalPoi.status === 'published' ? 'needs_check' : originalPoi.status;
                const description = invalidText
                  ? invalidText.startsWith('[AI INVALIDATO]')
                    ? invalidText
                    : `[AI INVALIDATO] ${invalidText}`
                  : (originalPoi.description ?? '');
                await persistPoi({
                  ...originalPoi,
                  status: nextStatus,
                  aiReliability: 'invalidated',
                  description,
                });
                if (originalPoi.status === 'published') {
                  addLog(
                    `${originalPoi.name}: status published portato a needs_check. L'affidabilità invalidated da sola non lo esclude dalla vista pubblica.`,
                  );
                }
                invalidCount++;
                examined += 1;
                continue;
              }

              const verifiedCoords = parseVerifiedCoords(verified);

              if (!verifiedCoords) {
                await persistPoi({
                  ...originalPoi,
                  aiReliability: 'low',
                  description: presentText(verified.description) ?? originalPoi.description ?? '',
                  updatedAt: new Date().toISOString(),
                });
                draftKeptCount++;
                examined += 1;
                continue;
              }

              const aiName = presentText(verified.name) ?? originalPoi.name;
              const aiAddress = presentText(verified.address);
              const aiDescription = presentText(verified.description);
              const verifiedSubCategory = toPoiSubCategory(verified.subCategory);

              const tourismInterest = isTourismInterest(verified.tourismInterest)
                ? verified.tourismInterest
                : originalPoi.tourismInterest;

              const updatedPoi: PointOfInterest = {
                ...originalPoi,
                name: aiName,
                address: aiAddress ?? originalPoi.address,
                coords: verifiedCoords,
                category: getCorrectCategory(
                  verifiedSubCategory ?? '',
                  officialCategory(verified.category) ?? originalPoi.category,
                  aiName,
                ),
                subCategory: verifiedSubCategory ?? originalPoi.subCategory,
                description: aiDescription ?? originalPoi.description,
                visitDuration:
                  typeof verified.visitDuration === 'string' &&
                  verified.visitDuration.trim().length > 0
                    ? verified.visitDuration
                    : originalPoi.visitDuration,
                priceLevel:
                  verified.priceLevel === 1 ||
                  verified.priceLevel === 2 ||
                  verified.priceLevel === 3 ||
                  verified.priceLevel === 4
                    ? verified.priceLevel
                    : originalPoi.priceLevel,
                openingHours: openingHoursFromAi(verified, originalPoi.openingHours),
                status: originalPoi.status,
                aiReliability: 'high',
                tourismInterest,
                updatedAt: new Date().toISOString(),
                lastVerified: new Date().toISOString(),
              };

              await persistPoi(updatedPoi);
              successCount++;
              examined += 1;
            }
          } catch (error) {
            if (error instanceof PartialStepError) throw error;
            const failure = new PartialStepError(unfinishedMessage(), persisted);
            if (error instanceof Error) failure.cause = error;
            throw failure;
          }

          if (invalidCount > 0) addLog(`🚫 Invalidati e aggiornati: ${invalidCount}.`);
          if (draftKeptCount > 0)
            addLog(`⚠️ In bozza per coordinate AI non valide: ${draftKeptCount}.`);
          if (missingAiCount > 0) addLog(`⚠️ Senza esito AI: ${missingAiCount}.`);
          if (duplicateCount > 0) addLog(`Duplicati non applicati: ${duplicateCount}.`);
          if (discordantCount > 0) addLog(`Esiti discordanti non applicati: ${discordantCount}.`);

          const residual = missingAiCount + duplicateCount + discordantCount + draftKeptCount;
          const details = `Validati ${successCount}. Invalidati aggiornati ${invalidCount}. In bozza per coordinate ${draftKeptCount}. Senza esito ${missingAiCount}. Duplicati non applicati ${duplicateCount}. Discordanti ${discordantCount}. Persistiti ${persisted}.`;
          if (residual > 0) {
            throw new PartialStepError(details, persisted);
          }
          return {
            validated: successCount,
            invalidated: invalidCount,
            draftKept: draftKeptCount,
            missingAi: missingAiCount,
            duplicates: duplicateCount,
            discordant: discordantCount,
            persisted,
          };
        },
        (res) => res.validated,
        (res) =>
          `Validati ${res.validated}. Invalidati aggiornati ${res.invalidated}. In bozza per coordinate ${res.draftKept}. Senza esito ${res.missingAi}. Duplicati non applicati ${res.duplicates}. Discordanti ${res.discordant}. Persistiti ${res.persisted}.`,
      );

      const residual =
        resultStats.invalidated +
        resultStats.draftKept +
        resultStats.missingAi +
        resultStats.duplicates +
        resultStats.discordant;
      if (residual > 0) {
        addLog(
          `Bonifica chiusa con elementi ancora da verificare. Validati ${resultStats.validated}. Invalidati aggiornati ${resultStats.invalidated}. In bozza per coordinate ${resultStats.draftKept}. Senza esito ${resultStats.missingAi}. Duplicati non applicati ${resultStats.duplicates}. Discordanti ${resultStats.discordant}.`,
        );
      } else {
        addLog(`Bonifica chiusa. POI validati e aggiornati: ${resultStats.validated}.`);
      }
      return resultStats.validated;
    } catch (e: unknown) {
      addLog(`❌ ERRORE VALIDAZIONE: ${e instanceof Error ? e.message : String(e)}`);
      if (!options.keepLogs && sessionStarted) {
        skipPendingSteps('Non eseguito: la validazione si è interrotta.');
      }
      throw e;
    } finally {
      if (!options.keepLogs && sessionStarted) stopRunner();
    }
  };

  return { verifyDraftsBatch };
};
