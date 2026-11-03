import { POI_CATEGORY_VALUES, POI_SUBCATEGORY_VALUES } from '../../constants/governance';
import {
  enrichPersonData,
  generateCitySection,
  type PersonDiscoveryResult,
  type RefinedServicesBundle,
  refineServiceData,
  type SuggestedCityItem,
  suggestCityItems,
  suggestCityPeople,
  suggestNewPois,
} from '../../services/ai';
import { AiEdgeError } from '../../services/ai/aiEdgeErrors';
import { validateAiSpecificSlugs } from '../../services/ai/generators/peopleCategoryValidation';
import {
  ensureFamousPersonCompletenessWithAi,
  toCompleteFamousPersonRequiredFields,
  toDraftFamousPersonSaveFields,
} from '../../services/ai/generators/peopleCompletenessPipeline';
import { getCorrectCategory } from '../../services/ai/utils/taxonomyUtils';
import { getRegistryCitySlugById, resolveCanonicalCityId } from '../../services/city/cityIdService';
import { scheduleCityHeroWikimediaDiscovery } from '../../services/city/cityRealImageDiscoveryService';
import type {
  SaveCityEventInput,
  SaveCityGuideInput,
  SaveCityServiceInput,
} from '../../services/city/entitiesService';
import { loadFamousPersonTaxonomy } from '../../services/city/famousPersonCategoryService';
import { mergePatronDetailsFromAi } from '../../services/city/parsers/content/mergePatronDetailsFromAi';
import { appendGenerationLogs } from '../../services/city/parsers/content/parseLogs';
import {
  getCityDetails,
  getCityPeople,
  getPoisByCityId,
  mapToTourOperatorInput,
  saveCityDetails,
  saveCityEvent,
  saveCityGuide,
  saveCityPerson,
  saveCityService,
  saveCityTourOperator,
  saveSinglePoi,
} from '../../services/cityService';
import { findExistingPortrait } from '../../services/mediaService';
import { ensureZoneExists, getTouristZones } from '../../services/zoneService';
import type {
  CityGeneralAiResult,
  CityHistoryAiResult,
  CityPatronAiResult,
  CityRatingsAiResult,
  CityStatsAiResult,
} from '../../types/ai/cityGeneration';
import type { CityDetails, PointOfInterest, PoiSubCategory, User } from '../../types/index';
import {
  canonicalCityServiceType,
  getSafeEventCategory,
  getSafeServiceType,
  toTitleCase,
} from '../../utils/common';
import {
  assertMagicCityFinalCity,
  CITY_GENERATOR_BUSY_MESSAGE,
  describePersonEnrichment,
  isGeographicCoord,
  MAGIC_CITY_GENERATE_ALL_SECTIONS,
  MAGIC_CITY_SKIPPED_STEP,
  magicCityFamousPersonStatus,
  mergeMagicCityCoreFields,
  type PersonEnrichmentTally,
  personEnrichmentNeedsPartialStep,
  retainMagicCityCollections,
} from './magicCityCoreSections';
import {
  commitMagicCityPayload,
  executeMagicCityAttempt,
  prefetchMagicCityUpdate,
  runMagicCityPoiCategory,
  toMagicCityDetailsSnapshot,
} from './magicCityUpdatePrefetch';
import { PartialStepError, type StepReport, type useAiTaskRunner } from './useAiTaskRunner';
import type { VerifyDraftsBatchFn } from './useAiValidation';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function presentText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function sameCityIdentity(left: string, right: string): boolean {
  return toTitleCase(left.trim()) === toTitleCase(right.trim());
}

function listedCategory(value: string): string | null {
  return POI_CATEGORY_VALUES.some((category) => category === value && category !== 'all')
    ? value
    : null;
}

function officialCategory(value: unknown, fallback: string): string {
  const requested = presentText(value);
  if (requested) {
    const listed = listedCategory(requested);
    if (listed) return listed;
  }
  return listedCategory(fallback) ?? '';
}

function officialSubCategory(value: unknown): PoiSubCategory | undefined {
  const text = presentText(value);
  if (!text) return undefined;
  for (const candidate of POI_SUBCATEGORY_VALUES) {
    if (candidate === text) return candidate;
  }
  return undefined;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function eventCategoryFromSuggestion(category: unknown): string | null {
  if (category == null || category === '') return getSafeEventCategory('');
  if (typeof category !== 'string') return null;
  return getSafeEventCategory(category);
}

function serviceTypeFromSuggestion(type: unknown, category: unknown): string | null {
  if (typeof type === 'string') return getSafeServiceType(type);
  if (type != null) return null;
  if (typeof category === 'string') return getSafeServiceType(category);
  if (category != null) return null;
  return getSafeServiceType('');
}

export const useAiMagicCity = (
  runner: ReturnType<typeof useAiTaskRunner>,
  verifyDraftsBatch: VerifyDraftsBatchFn,
) => {
  // Usiamo il runner passato dal parent, così i log sono visibili nell'UI principale
  const {
    performStep,
    addLog,
    resetRunner,
    stopRunner,
    getAccumulatedLogs,
    skipPendingSteps,
    updateStepStatus,
    isRunActive,
    getSnapshot,
  } = runner;
  const executeMagicAdd = async (
    rawCityName: string,
    poiCount: number = 10,
    user?: User,
    existingCityId?: string,
    adminRegion?: string,
  ) => {
    if (isRunActive()) {
      addLog(CITY_GENERATOR_BUSY_MESSAGE);
      return 'busy';
    }

    const requestedName = presentText(rawCityName);
    const requestedCityId = presentText(existingCityId);
    const isUpdateMode = requestedCityId != null;
    let rawServicesData: RefinedServicesBundle = {};

    const categoriesToGenerate = [
      { id: 'monument', label: 'Monumenti' },
      { id: 'food', label: 'Cibo & Sapori' },
      { id: 'nature', label: 'Natura & Relax' },
      { id: 'leisure', label: 'Svago & Nightlife' },
      { id: 'shop', label: 'Shopping & Artigianato' },
      { id: 'hotel', label: 'Hotel & Alloggi' },
    ];

    const poiSteps = categoriesToGenerate.map((cat) => ({
      step: `Ricerca Flash: ${cat.label}`,
      status: 'pending' as const,
      itemsCount: 0,
      durationMs: 0,
    }));

    const allSteps: StepReport[] = [
      {
        step: isUpdateMode ? 'Analisi & Popolamento (Arricchimento)' : 'Analisi & Creazione Città',
        status: 'pending',
        itemsCount: 0,
        durationMs: 0,
      },
      ...poiSteps,
      { step: 'Bonifica Servizi & Eventi (Pro)', status: 'pending', itemsCount: 0, durationMs: 0 },
      { step: 'Validazione & Deep Check (Pro)', status: 'pending', itemsCount: 0, durationMs: 0 },
      { step: 'Finalizzazione & Log', status: 'pending', itemsCount: 0, durationMs: 0 },
    ];

    if (!resetRunner(allSteps)) {
      addLog(CITY_GENERATOR_BUSY_MESSAGE);
      return 'busy';
    }

    const openingStep = allSteps[0]?.step ?? 'Analisi & Creazione Città';
    const refuseBeforeGeneration = async (message: string) => {
      try {
        await performStep(openingStep, async () => {
          throw new Error(message);
        });
      } catch {
        // Lo step di apertura resta in errore e gli step successivi non partono.
      }
      skipPendingSteps(MAGIC_CITY_SKIPPED_STEP);
      try {
        await stopRunner();
      } catch (error) {
        const message = error instanceof Error ? error.message : 'errore di finalizzazione';
        addLog(
          `Finalizzazione della sessione non riuscita dopo il rifiuto: ${message}. La generazione non è stata eseguita.`,
        );
        return 'finalization_failed' as const;
      }
      if (getSnapshot().sessionPersistenceFailed) {
        addLog(
          'Finalizzazione della sessione non riuscita dopo il rifiuto. La generazione non è stata eseguita.',
        );
        return 'finalization_failed' as const;
      }
      return 'failed' as const;
    };

    if (!requestedName) {
      return refuseBeforeGeneration('Nome città assente: nessuna generazione e nessuna scrittura.');
    }

    let operationName = toTitleCase(requestedName);
    if (isUpdateMode && requestedCityId) {
      let persisted: Awaited<ReturnType<typeof getCityDetails>>;
      try {
        persisted = await getCityDetails(requestedCityId, undefined, { peopleAudience: 'admin' });
      } catch (error) {
        return refuseBeforeGeneration(
          `Lettura della città ${requestedCityId} non riuscita: ${error instanceof Error ? error.message : String(error)}. Nessuna generazione.`,
        );
      }
      const persistedName = presentText(persisted?.name);
      if (!persisted || persisted.id !== requestedCityId) {
        return refuseBeforeGeneration(
          `Il record letto non appartiene a ${requestedCityId}: nessuna generazione e nessuna scrittura.`,
        );
      }
      if (!persistedName) {
        return refuseBeforeGeneration(
          'Nome città persistito assente: aggiornamento interrotto per non rinominare il record.',
        );
      }
      if (!sameCityIdentity(persistedName, requestedName)) {
        return refuseBeforeGeneration(
          `Identità discordante: richiesto "${operationName}", persistito "${persistedName}" (${requestedCityId}). Nessuna generazione e nessuna scrittura.`,
        );
      }
      operationName = persistedName;
    }

    addLog(`🚀 AVVIO MAGIC ${isUpdateMode ? 'ENRICHMENT' : 'ADD'} v3.5: ${operationName}`);

    return executeMagicCityAttempt({
      stopRunner,
      onStopError: (error) => {
        addLog(
          `Persistenza sessione non riuscita: ${error instanceof Error ? error.message : String(error)}`,
        );
      },
      onError: (e: unknown) => {
        skipPendingSteps(MAGIC_CITY_SKIPPED_STEP);
        if (
          (e instanceof AiEdgeError && e.code === 'QUOTA_EXCEEDED') ||
          (e instanceof Error && e.message === 'QUOTA_EXCEEDED_DAILY')
        ) {
          addLog(`⚠️ PROCESSO INTERROTTO: Quota API esaurita.`);
        } else {
          addLog(`❌ ERRORE CRITICO: ${e instanceof Error ? e.message : String(e)}`);
        }
      },
      run: async () => {
        let cityId = requestedCityId ?? '';
        let existingPoiNames: string[] = [];
        let sectionPlan = MAGIC_CITY_GENERATE_ALL_SECTIONS;
        let createPois = true;
        let discoveryName = operationName;

        if (isUpdateMode && requestedCityId) {
          const prefetch = await prefetchMagicCityUpdate(requestedCityId, {
            getPoisByCityId: (id) => getPoisByCityId(id),
            getCityDetails: async (id) =>
              toMagicCityDetailsSnapshot(
                await getCityDetails(id, undefined, { peopleAudience: 'admin' }),
              ),
          });
          for (const line of prefetch.logs) {
            console.warn(`[useAiMagicCity] ${line}`);
            addLog(line);
          }
          if (prefetch.action === 'abort') {
            skipPendingSteps(MAGIC_CITY_SKIPPED_STEP);
            return 'interrupted';
          }
          existingPoiNames = prefetch.poiNames;
          sectionPlan = prefetch.sections;
          createPois = prefetch.createPois;
        }

        const knownZones = await getTouristZones();
        const knownZoneNames = knownZones.map((z) => z.name);

        // STEP 1: ANALISI E POPOLAMENTO
        await performStep(
          isUpdateMode ? 'Analisi & Popolamento (Arricchimento)' : 'Analisi & Creazione Città',
          async () => {
            // In aggiornamento cityId è già noto: resolveCanonicalCityId non parte e la regione non disambigua.
            const currentRegion = adminRegion;

            if (!cityId) {
              try {
                // Risolviamo l'ID canonico PRIMA di procedere con la regione (se disponibile)
                cityId = await resolveCanonicalCityId(operationName, currentRegion);
                addLog(
                  `📍 ID Canonico risolto: ${cityId} ${currentRegion ? `(${currentRegion})` : ''}`,
                );
              } catch (_err: unknown) {
                addLog(
                  `❌ ERRORE: La città "${operationName}" ${currentRegion ? `in ${currentRegion}` : ''} non è presente nel registro ufficiale (cities_registry).`,
                );
                throw new Error('CITY_NOT_IN_REGISTRY');
              }
            }
            const servicesQuery =
              'stazione ferroviaria, metro, porto, traghetti, ospedale, farmacia, polizia, carabinieri, trasporti pubblici';

            let generalData: CityGeneralAiResult = {};
            let statsData: CityStatsAiResult = {};
            let historyData: CityHistoryAiResult = {};
            let ratingsData: CityRatingsAiResult = {};
            let patronData: CityPatronAiResult = {};
            let guides: SuggestedCityItem[] = [];
            let events: SuggestedCityItem[] = [];
            let services: SuggestedCityItem[] = [];
            let people: PersonDiscoveryResult[] = [];

            const generated = await Promise.all([
              sectionPlan.general === 'generate'
                ? generateCitySection(operationName, 'general', '', knownZoneNames)
                : Promise.resolve(null),
              sectionPlan.stats === 'generate'
                ? generateCitySection(operationName, 'stats')
                : Promise.resolve(null),
              sectionPlan.history === 'generate'
                ? generateCitySection(operationName, 'history')
                : Promise.resolve(null),
              sectionPlan.ratings === 'generate'
                ? generateCitySection(operationName, 'ratings')
                : Promise.resolve(null),
              sectionPlan.patron === 'generate'
                ? generateCitySection(operationName, 'patron')
                : Promise.resolve(null),
              suggestCityItems(operationName, 'guides', [], '', 3),
              suggestCityItems(
                operationName,
                'events',
                [],
                'Cerca festival cinema, arte o musica.',
                4,
              ),
              suggestCityItems(operationName, 'services', [], servicesQuery, 10),
              suggestCityPeople(operationName, [], '', 5),
            ]);
            if (generated[0]) generalData = generated[0];
            if (generated[1]) statsData = generated[1];
            if (generated[2]) historyData = generated[2];
            if (generated[3]) ratingsData = generated[3];
            if (generated[4]) patronData = generated[4];
            guides = generated[5];
            events = generated[6];
            services = generated[7];
            people = generated[8];

            await commitMagicCityPayload({
              isUpdateMode,
              readExisting: () => getCityDetails(cityId, undefined, { peopleAudience: 'admin' }),
              build: async (existingCityData) => {
                const citySlug = existingCityData?.slug ?? (await getRegistryCitySlugById(cityId));
                const merged = mergeMagicCityCoreFields(
                  {
                    description: existingCityData?.description,
                    subtitle: existingCityData?.details?.subtitle,
                    zone: existingCityData?.zone,
                    adminRegion: existingCityData?.adminRegion,
                    nation: existingCityData?.nation,
                    continent: existingCityData?.continent,
                    officialWebsite: existingCityData?.details?.officialWebsite,
                    lat: existingCityData?.coords?.lat,
                    lng: existingCityData?.coords?.lng,
                    visitorsEstimate: existingCityData?.visitors,
                    seasonalVisitors: existingCityData?.details?.seasonalVisitors,
                    historySnippet: existingCityData?.details?.historySnippet,
                    historyFull: existingCityData?.details?.historyFull,
                    ratings: existingCityData?.details?.ratings,
                    patronName: existingCityData?.details?.patron,
                    patronDate: existingCityData?.details?.patronDetails?.date,
                    patronHistory: existingCityData?.details?.patronDetails?.history,
                  },
                  {
                    description: generalData.description,
                    subtitle: generalData.subtitle,
                    zone: generalData.zone,
                    adminRegion: generalData.adminRegion,
                    nation: generalData.nation,
                    continent: generalData.continent,
                    officialWebsite: generalData.officialWebsite,
                    lat: generalData.lat,
                    lng: generalData.lng,
                    visitorsEstimate: statsData.visitorsEstimate,
                    seasonalVisitors: statsData.seasonalVisitors,
                    historySnippet: historyData.historySnippet,
                    historyFull: historyData.historyFull,
                    ratings: ratingsData.ratings,
                    patronName: patronData.patron?.name,
                    patronDate: patronData.patron?.date,
                    patronHistory: patronData.patron?.history,
                  },
                );
                const collections = retainMagicCityCollections(existingCityData?.details);

                const persistedName = presentText(existingCityData?.name);
                if (
                  isUpdateMode &&
                  (!persistedName ||
                    !sameCityIdentity(persistedName, operationName) ||
                    existingCityData?.id !== cityId)
                ) {
                  throw new Error(
                    'Identità città non più coerente con il record persistito: salvataggio interrotto, nessuna rinomina.',
                  );
                }
                const savedName = isUpdateMode && persistedName ? persistedName : operationName;
                discoveryName = savedName;

                const cityPayload = {
                  id: cityId,
                  slug: citySlug,
                  name: savedName,
                  zone: merged.zone,
                  adminRegion: merged.adminRegion,
                  nation: merged.nation,
                  continent: merged.continent,
                  description: merged.description,
                  imageUrl: existingCityData?.imageUrl?.trim() ? existingCityData.imageUrl : '',
                  ...(merged.coords ? { coords: merged.coords } : {}),
                  rating: existingCityData?.rating || 0,
                  visitors: merged.visitors,
                  isFeatured: existingCityData?.isFeatured || false,
                  status: existingCityData?.status ?? 'draft',
                  tags: existingCityData?.tags || [],
                  details: {
                    subtitle: merged.subtitle,
                    heroImage: existingCityData?.details?.heroImage?.trim()
                      ? existingCityData.details.heroImage
                      : '',
                    historySnippet: merged.historySnippet,
                    historyFull: merged.historyFull,
                    officialWebsite: merged.officialWebsite,
                    ratings: merged.ratings,
                    patron: merged.patronName,
                    patronDetails: patronData.patron
                      ? mergePatronDetailsFromAi(existingCityData?.details?.patronDetails, {
                          name: merged.patronName,
                          date: merged.patronDate,
                          history: merged.patronHistory,
                        })
                      : existingCityData?.details?.patronDetails || undefined,
                    seasonalVisitors: merged.seasonalVisitors,
                    generationLogs: existingCityData?.details?.generationLogs ?? [],
                    // Update: preserva collection esistenti (saveCityDetails riscrive anche details.gallery se presente nel payload).
                    // Galleria fotografica operativa MF4: entity_image_assignments (TabMedia / cityPhotographicGalleryService).
                    // gallery JSON: persistenza legacy ancora passata qui solo per non azzerarla al save — non è writer MF4 (D-MC-05).
                    ...collections,
                  },
                } as CityDetails;

                if (cityPayload.zone)
                  await ensureZoneExists(cityPayload.zone, cityPayload.adminRegion);
                return cityPayload;
              },
              saveCityDetails: (payload) => saveCityDetails(payload),
            });
            try {
              // La funzione restituisce void: i rifiuti della scoperta restano nel servizio.
              scheduleCityHeroWikimediaDiscovery(cityId, discoveryName, 'magic_add');
            } catch (error) {
              addLog(
                `Pianificazione immagine hero non riuscita: ${error instanceof Error ? error.message : String(error)}. Lo STEP 1 resta salvato.`,
              );
            }

            let peopleSaved = 0;
            try {
              if (Array.isArray(people)) {
                let orderIdx = 1;
                const taxonomy = await loadFamousPersonTaxonomy({ activeOnly: true });
                const activeSpecifics = taxonomy.specifics.map((s) => ({
                  slug: s.slug,
                  id: s.id,
                }));
                for (const p of people) {
                  const personName = presentText(p?.name);
                  if (!personName) continue;
                  const slugValidation = validateAiSpecificSlugs(
                    p.specificCategorySlugs ?? [],
                    activeSpecifics,
                  );
                  if (!slugValidation.ok) {
                    console.warn(
                      `[useAiMagicCity] Personaggio scartato (categorie AI invalidi): ${personName}`,
                      slugValidation.invalid,
                    );
                    continue;
                  }
                  const existingUrl = await findExistingPortrait(personName, cityId);
                  const recovered = await ensureFamousPersonCompletenessWithAi(
                    {
                      ...p,
                      name: personName,
                      specificCategoryIds: slugValidation.ids,
                      imageUrl: existingUrl ?? p.imageUrl,
                    },
                    operationName,
                  );
                  const required = toCompleteFamousPersonRequiredFields(recovered.person);
                  if (!required) {
                    console.warn(
                      `[useAiMagicCity] Personaggio scartato (incompleto): ${personName}`,
                      recovered.missingFields,
                    );
                    continue;
                  }
                  await saveCityPerson(cityId, {
                    ...required,
                    quote: recovered.person.quote ?? p.quote,
                    famousWorks: recovered.person.famousWorks ?? p.famousWorks,
                    relatedPlaces: recovered.person.relatedPlaces ?? p.relatedPlaces,
                    fullBio: recovered.person.fullBio ?? p.fullBio,
                    privateLife: recovered.person.privateLife ?? p.privateLife,
                    awards: recovered.person.awards ?? p.awards,
                    careerStats: recovered.person.careerStats ?? p.careerStats,
                    status: magicCityFamousPersonStatus(),
                    orderIndex: orderIdx++,
                  });
                  peopleSaved += 1;
                }
              }
            } catch (error) {
              if (error instanceof PartialStepError) throw error;
              if (!isNonNegativeInteger(peopleSaved)) {
                throw new Error('Conteggio persone non valido.');
              }
              const confirmed = 1 + peopleSaved;
              if (!Number.isSafeInteger(confirmed)) {
                throw new Error('Conteggio dello step non rappresentabile.');
              }
              const failure = new PartialStepError(
                `Record città già salvato (1). Persone nuove confermate: ${peopleSaved}. Conteggio confermato dello step: ${confirmed}. Nessun rollback della città.`,
                confirmed,
              );
              failure.cause = error;
              throw failure;
            }

            rawServicesData = { guides, events, services, tour_operators: [] };
            if (!isNonNegativeInteger(peopleSaved) || !Number.isSafeInteger(1 + peopleSaved)) {
              throw new Error('Conteggio dello step non rappresentabile.');
            }
            return 1 + peopleSaved;
          },
        );

        // STEP 2: FLASH GATHERING POI
        for (const cat of categoriesToGenerate) {
          if (!createPois) {
            updateStepStatus(
              `Ricerca Flash: ${cat.label}`,
              'skipped',
              0,
              0,
              'Creazione POI non richiesta.',
            );
            continue;
          }
          await delay(2000);

          await performStep(
            `Ricerca Flash: ${cat.label}`,
            async () => {
              const outcome = await runMagicCityPoiCategory({
                createPois: true,
                suggestAndSave: async () => {
                  const items = await suggestNewPois(
                    operationName,
                    existingPoiNames,
                    undefined,
                    poiCount,
                    cat.id,
                  );
                  let savedForCat = 0;
                  try {
                    if (items && items.length > 0) {
                      for (const pData of items) {
                        if (typeof pData !== 'object' || pData === null) {
                          addLog('POI non valido: non salvato.');
                          continue;
                        }
                        const name = presentText(pData.name);
                        if (!name) {
                          addLog('POI senza nome valido: non salvato.');
                          continue;
                        }
                        const draftSubCategory = officialSubCategory(pData.subCategory);
                        const correctCategory = getCorrectCategory(
                          draftSubCategory ?? '',
                          officialCategory(pData.category, cat.id),
                          name,
                        );
                        const trimmedAddress = presentText(pData.address);
                        const description = presentText(pData.description) ?? '';
                        const interest = pData.tourismInterest;
                        const newPoi: PointOfInterest = {
                          id: '',
                          name,
                          category: correctCategory,
                          subCategory: draftSubCategory,
                          description,
                          imageUrl: '',
                          cityId: cityId,
                          status: 'draft',
                          dateAdded: new Date().toISOString(),
                          aiReliability: 'low',
                          ...(interest === 'high' || interest === 'medium' || interest === 'low'
                            ? { tourismInterest: interest }
                            : {}),
                          ...(trimmedAddress ? { address: trimmedAddress } : {}),
                        };
                        await saveSinglePoi(newPoi, cityId);
                        existingPoiNames.push(name);
                        savedForCat++;
                      }
                    }
                  } catch (error) {
                    if (error instanceof PartialStepError) throw error;
                    const failure = new PartialStepError(
                      `${cat.label}: ${savedForCat} bozze con salvataggio risolto restano. L'elemento successivo non ha una conferma. Nessun rollback.`,
                      savedForCat,
                    );
                    if (error instanceof Error) failure.cause = error;
                    throw failure;
                  }
                  return savedForCat;
                },
              });
              if (outcome.status === 'skipped') {
                throw new Error('Creazione POI non richiesta.');
              }
              return outcome.value;
            },
            (cnt) => cnt,
          );
        }

        // STEP 3: REFINEMENT SERVIZI
        await performStep('Bonifica Servizi & Eventi (Pro)', async () => {
          const refinedData = await refineServiceData(operationName, rawServicesData);
          const savePromises: Promise<unknown>[] = [];
          const named = (item: SuggestedCityItem) =>
            typeof item.name === 'string' && item.name.trim().length > 0 ? item.name.trim() : null;

          for (const [index, guide] of (refinedData.guides ?? []).entries()) {
            const name = named(guide);
            if (!name) {
              addLog('Guida senza nome valido: non salvata.');
              continue;
            }
            const payload: SaveCityGuideInput = {
              name,
              isOfficial: guide.isOfficial === true,
              languages: Array.isArray(guide.languages)
                ? guide.languages.filter((value): value is string => typeof value === 'string')
                : [],
              specialties: Array.isArray(guide.specialties)
                ? guide.specialties.filter((value): value is string => typeof value === 'string')
                : [],
              orderIndex: index + 1,
            };
            savePromises.push(saveCityGuide(cityId, payload));
          }
          for (const [index, event] of (refinedData.events ?? []).entries()) {
            const name = named(event);
            if (!name) {
              addLog('Evento senza nome valido: non salvato.');
              continue;
            }
            const own =
              typeof event.lat === 'number' && typeof event.lng === 'number'
                ? { lat: event.lat, lng: event.lng }
                : null;
            if (!isGeographicCoord(own)) {
              addLog(`Evento ${name}: coordinate assenti o non valide, non salvato.`);
              continue;
            }
            const date = presentText(event.date);
            if (!date) {
              addLog(`Evento ${name}: data assente, non salvato.`);
              continue;
            }
            const rating =
              typeof event.rating === 'number' && Number.isFinite(event.rating) && event.rating >= 0
                ? event.rating
                : undefined;
            const visitors =
              typeof event.visitors === 'number' &&
              Number.isFinite(event.visitors) &&
              event.visitors >= 0
                ? event.visitors
                : undefined;
            if (
              (typeof event.rating === 'number' && rating === undefined) ||
              (typeof event.visitors === 'number' && visitors === undefined)
            ) {
              addLog(
                `Evento ${name}: rating o visitatori negativi o non finiti non vengono persistiti.`,
              );
            }
            const category = eventCategoryFromSuggestion(event.category);
            if (category == null) {
              addLog(`Evento ${name}: categoria non valida, non salvato.`);
              continue;
            }
            const payload: SaveCityEventInput = {
              name,
              date,
              category,
              description: typeof event.description === 'string' ? event.description : '',
              location: typeof event.location === 'string' ? event.location : '',
              coords: own,
              orderIndex: index + 1,
              ...(rating !== undefined || visitors !== undefined
                ? {
                    metadata: {
                      ...(rating !== undefined ? { rating } : {}),
                      ...(visitors !== undefined ? { visitors } : {}),
                    },
                  }
                : {}),
            };
            savePromises.push(saveCityEvent(cityId, payload));
          }
          for (const operator of refinedData.tour_operators ?? []) {
            const name = named(operator);
            if (!name) {
              addLog('Operatore senza nome valido: non salvato.');
              continue;
            }
            savePromises.push(
              saveCityTourOperator(
                cityId,
                mapToTourOperatorInput({
                  name,
                  ...(typeof operator.phone === 'string' ? { phone: operator.phone } : {}),
                  ...(typeof operator.website === 'string' ? { website: operator.website } : {}),
                  ...(typeof operator.description === 'string'
                    ? { description: operator.description }
                    : {}),
                  ...(typeof operator.address === 'string' ? { address: operator.address } : {}),
                  ...(typeof operator.email === 'string' ? { email: operator.email } : {}),
                }),
              ),
            );
          }
          for (const [index, service] of (refinedData.services ?? []).entries()) {
            const name = named(service);
            if (!name) {
              addLog('Servizio senza nome valido: non salvato.');
              continue;
            }
            const type = serviceTypeFromSuggestion(service.type, service.category);
            if (type == null) {
              addLog(`Servizio ${name}: tipo non valido, non salvato.`);
              continue;
            }
            const payload: SaveCityServiceInput = {
              name,
              type: canonicalCityServiceType(type),
              contact: typeof service.contact === 'string' ? service.contact : '',
              orderIndex: index + 1,
            };
            savePromises.push(saveCityService(cityId, payload));
          }

          const settled = await Promise.allSettled(savePromises);
          const failed = settled.filter((result) => result.status === 'rejected');
          if (failed.length > 0) {
            const succeeded = settled.length - failed.length;
            const failure = new PartialStepError(
              `${succeeded} salvataggi di servizi o eventi sono già persistiti. ${failed.length} non riusciti. Nessuna cancellazione compensativa.`,
              succeeded,
            );
            const reason = failed[0]?.reason;
            if (reason !== undefined) failure.cause = reason;
            throw failure;
          }
          return settled.length;
        });

        // STEP 4: VALIDAZIONE
        const peopleTally: PersonEnrichmentTally = { saved: 0, failed: 0, skipped: 0 };
        await performStep(
          'Validazione & Deep Check (Pro)',
          async () => {
            const verifiedResult = await verifyDraftsBatch(
              cityId,
              operationName,
              user,
              undefined,
              undefined,
              {
                keepLogs: true,
                registeredStep: 'Validazione & Deep Check (Pro)',
              },
            );
            if (verifiedResult === 'busy') {
              throw new Error(CITY_GENERATOR_BUSY_MESSAGE);
            }
            if (!isNonNegativeInteger(verifiedResult)) {
              throw new Error(
                'Validazione Pro non completata: il risultato non è un intero non negativo.',
              );
            }
            const verifiedCount = verifiedResult;

            const currentPeople = await getCityPeople(cityId);
            const draftPeople = currentPeople.filter((p) => p.status === 'draft');
            const taxonomy = await loadFamousPersonTaxonomy({ activeOnly: true });
            const activeSpecifics = taxonomy.specifics.map((s) => ({
              slug: s.slug,
              id: s.id,
            }));

            for (const person of draftPeople) {
              const personName = typeof person.name === 'string' ? person.name.trim() : '';
              if (!personName) {
                peopleTally.skipped += 1;
                addLog('Persona saltata: nome assente o non valido.');
                continue;
              }
              try {
                if (peopleTally.saved > 0) await delay(5000);

                const enrichedData = await enrichPersonData(personName, operationName);
                if (!enrichedData) {
                  peopleTally.skipped += 1;
                  addLog(`Persona saltata, nessun dato di arricchimento: ${person.name}`);
                  continue;
                }
                let specificCategoryIds =
                  person.categories?.map((c) => c.specificId).filter(Boolean) ?? [];
                if (enrichedData.specificCategorySlugs?.length) {
                  const slugValidation = validateAiSpecificSlugs(
                    enrichedData.specificCategorySlugs,
                    activeSpecifics,
                  );
                  if (slugValidation.ok) {
                    specificCategoryIds = slugValidation.ids;
                  } else {
                    addLog(`Categorie non applicate, restano quelle già presenti: ${person.name}`);
                  }
                }

                const recovered = await ensureFamousPersonCompletenessWithAi(
                  {
                    ...person,
                    ...enrichedData,
                    name: person.name,
                    bio: enrichedData.bio || person.bio,
                    imageUrl: person.imageUrl,
                    specificCategoryIds,
                    categories: person.categories,
                    birthYear: enrichedData.birthYear ?? person.birthYear,
                    birthDate: enrichedData.birthDate ?? person.birthDate,
                    isLiving: enrichedData.isLiving ?? person.isLiving,
                    deathYear: enrichedData.deathYear ?? person.deathYear,
                    deathDate: enrichedData.deathDate ?? person.deathDate,
                    fullBio: enrichedData.fullBio ?? person.fullBio,
                  },
                  operationName,
                );
                const present = toDraftFamousPersonSaveFields(recovered.person);
                if (!present.name) {
                  peopleTally.skipped += 1;
                  addLog('Persona saltata: nome assente dopo l’arricchimento.');
                  continue;
                }
                const resolvedIsLiving =
                  typeof present.isLiving === 'boolean'
                    ? present.isLiving
                    : typeof person.isLiving === 'boolean'
                      ? person.isLiving
                      : typeof enrichedData.isLiving === 'boolean'
                        ? enrichedData.isLiving
                        : undefined;
                await saveCityPerson(cityId, {
                  ...person,
                  ...enrichedData,
                  name: present.name,
                  bio: present.bio ?? null,
                  imageUrl: present.imageUrl ?? null,
                  specificCategoryIds: present.specificCategoryIds ?? specificCategoryIds,
                  birthYear: present.birthYear ?? null,
                  birthDate: present.birthDate ?? null,
                  ...(typeof resolvedIsLiving === 'boolean' ? { isLiving: resolvedIsLiving } : {}),
                  deathYear:
                    resolvedIsLiving === true
                      ? null
                      : (present.deathYear ?? person.deathYear ?? null),
                  deathDate:
                    resolvedIsLiving === true
                      ? null
                      : (present.deathDate ?? person.deathDate ?? null),
                  fullBio: recovered.person.fullBio ?? enrichedData.fullBio ?? person.fullBio,
                  status: magicCityFamousPersonStatus(),
                });
                peopleTally.saved += 1;
              } catch (err) {
                peopleTally.failed += 1;
                const message =
                  err instanceof Error ? err.message : 'errore durante l’arricchimento';
                addLog(`Arricchimento non riuscito per ${person.name}: ${message}`);
              }
            }
            addLog(describePersonEnrichment(peopleTally));
            addLog(
              `POI validati in questo passaggio: ${verifiedCount}. Non sono sommati alle persone persistite.`,
            );
            if (!isNonNegativeInteger(peopleTally.saved)) {
              throw new Error('Conteggio persone salvate non valido.');
            }
            if (personEnrichmentNeedsPartialStep(peopleTally)) {
              throw new PartialStepError(
                `${describePersonEnrichment(peopleTally)} POI validati: ${verifiedCount}, non sommati al conteggio delle persone.`,
                peopleTally.saved,
              );
            }
            return peopleTally.saved;
          },
          (count) => count,
          () => describePersonEnrichment(peopleTally),
        );

        // STEP 5: FINAL
        await performStep('Finalizzazione & Log', async () => {
          const finalCity = assertMagicCityFinalCity(
            await getCityDetails(cityId, undefined, { peopleAudience: 'admin' }),
          );
          if (finalCity.id !== cityId) {
            throw new Error(
              'La rilettura finale non appartiene alla città dell’operazione: i log non vengono scritti.',
            );
          }
          finalCity.details.generationLogs = appendGenerationLogs(
            finalCity.details.generationLogs,
            getAccumulatedLogs(),
          );
          await saveCityDetails(finalCity, { skipReclaim: false });
          return 1;
        });

        addLog('✅ COMPLETAMENTO CITTÀ TERMINATO CON SUCCESSO.');
      },
    });
  };

  return { executeMagicAdd };
};
