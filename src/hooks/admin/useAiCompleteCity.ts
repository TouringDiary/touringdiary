import {
  isFamousPersonComplete,
  isFamousPersonRequiredValuePresent,
} from '../../domain/city/famousPersonCompleteness';
import {
  generateCitySection,
  refineServiceData,
  suggestCityItems,
  suggestCityPeople,
} from '../../services/ai';
import { validateAiSpecificSlugs } from '../../services/ai/generators/peopleCategoryValidation';
import {
  ensureFamousPersonCompletenessWithAi,
  type FamousPersonRecoveryResult,
  toCompleteFamousPersonRequiredFields,
  toDraftFamousPersonSaveFields,
} from '../../services/ai/generators/peopleCompletenessPipeline';
import type { PersonDiscoveryResult } from '../../services/ai/generators/peopleGenerator';
import { reclaimOrphanedItems } from '../../services/city/cityLifecycleService';
import type {
  SaveCityEventInput,
  SaveCityGuideInput,
  SaveCityPersonInput,
  SaveCityServiceInput,
} from '../../services/city/entitiesService';
import { loadFamousPersonTaxonomy } from '../../services/city/famousPersonCategoryService';
import { mergePatronDetailsFromAi } from '../../services/city/parsers/content/mergePatronDetailsFromAi';
import {
  appendGenerationLogs,
  generationLogEntriesNotYetStored,
} from '../../services/city/parsers/content/parseLogs';
import {
  deleteCityPerson,
  getCityDetails,
  getCityPeople,
  mapToTourOperatorInput,
  saveCityDetails,
  saveCityEvent,
  saveCityGuide,
  saveCityPerson,
  saveCityService,
  saveCityTourOperator,
} from '../../services/cityService';
import { findExistingPortrait } from '../../services/mediaService';
import type { CityDetails, FamousPerson, User } from '../../types/index';
import {
  canonicalCityServiceType,
  getSafeEventCategory,
  getSafeServiceType,
} from '../../utils/common';
import {
  CITY_GENERATOR_BUSY_MESSAGE,
  isPresentCityCoords,
  MAGIC_CITY_SKIPPED_STEP,
  suggestedEventCoords,
} from './magicCityCoreSections';
import {
  describeNewPeopleFailure,
  maxOrderIndex as highestOrderIndex,
  isUnconfirmedPersonSave,
  matchPeopleByNormalizedName,
  NewPeopleInsertFailure,
  normalizePersonNameForMatch,
} from './peopleInsertAccounting';
import { PartialStepError, type StepReport, type useAiTaskRunner } from './useAiTaskRunner';
import type { VerifyDraftsBatchFn } from './useAiValidation';

const DEFAULT_RATINGS = {
  cultura: 50,
  monumenti: 50,
  musei_arte: 50,
  tradizione: 50,
  architettura: 50,
  natura: 50,
  mare_spiagge: 50,
  paesaggi: 50,
  clima: 50,
  sostenibilita: 50,
  gusto: 50,
  cucina: 50,
  vita_notturna: 50,
  caffe_bar: 50,
  mercati: 50,
  viaggiatore: 50,
  mobilita: 50,
  accoglienza: 50,
  costo: 50,
  sicurezza: 50,
};

function presentText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function textList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const texts: string[] = [];
  for (const entry of value) {
    const text = presentText(entry);
    if (text) texts.push(text);
  }
  return texts;
}

function positiveVisitors(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  return undefined;
}

function isDomainRating(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;
}

function mergeRatingsPreservingExisting(
  existing: CityDetails['details']['ratings'] | null | undefined,
  incoming: Partial<CityDetails['details']['ratings']> | null | undefined,
): CityDetails['details']['ratings'] {
  // Un 50 letto da getCityDetails può essere editoriale o DEFAULT_RATINGS: non è distinguibile.
  // Il record salvato richiede tutte le chiavi, quindi una chiave assente resta 50.
  const merged = { ...DEFAULT_RATINGS };
  for (const key of Object.keys(DEFAULT_RATINGS) as (keyof typeof DEFAULT_RATINGS)[]) {
    const current = existing?.[key];
    const suggested = incoming?.[key];
    if (isDomainRating(current)) merged[key] = current;
    else if (isDomainRating(suggested)) merged[key] = suggested;
  }
  return merged;
}

function isNonNegativeSeason(
  value: { spring: number; summer: number; autumn: number; winter: number } | null | undefined,
): boolean {
  if (!value) return false;
  return [value.spring, value.summer, value.autumn, value.winter].every(
    (item) => typeof item === 'number' && Number.isFinite(item) && item >= 0,
  );
}

function mapSuggestedToGuideInput(
  item: Record<string, unknown>,
  orderIndex: number,
): SaveCityGuideInput | null {
  const name = presentText(item.name);
  if (!name) return null;
  return {
    name,
    slug: typeof item.slug === 'string' ? item.slug : undefined,
    isOfficial: typeof item.isOfficial === 'boolean' ? item.isOfficial : false,
    languages: textList(item.languages),
    specialties: textList(item.specialties),
    phone: typeof item.phone === 'string' ? item.phone : undefined,
    email: typeof item.email === 'string' ? item.email : undefined,
    website: typeof item.website === 'string' ? item.website : undefined,
    imageUrl: typeof item.imageUrl === 'string' ? item.imageUrl : undefined,
    rating:
      typeof item.rating === 'number' && Number.isFinite(item.rating) ? item.rating : undefined,
    orderIndex,
  };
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

function mapSuggestedToEventInput(
  item: Record<string, unknown>,
  orderIndex: number,
): SaveCityEventInput | null {
  const name = presentText(item.name);
  if (!name) return null;

  const coords = suggestedEventCoords(item.lat, item.lng);
  if (!coords) return null;
  const date = presentText(item.date);
  if (!date) return null;
  const category = eventCategoryFromSuggestion(item.category);
  if (category == null) return null;

  return {
    name,
    date,
    category,
    description: typeof item.description === 'string' ? item.description : '',
    location: typeof item.location === 'string' ? item.location : '',
    coords,
    imageUrl: typeof item.imageUrl === 'string' ? item.imageUrl : undefined,
    orderIndex,
  };
}

function mapSuggestedToServiceInput(
  item: Record<string, unknown>,
  orderIndex: number,
): SaveCityServiceInput | null {
  const name = presentText(item.name);
  if (!name) return null;
  const safeType = serviceTypeFromSuggestion(item.type, item.category);
  if (safeType == null) return null;
  return {
    name,
    type: canonicalCityServiceType(safeType),
    contact: typeof item.contact === 'string' ? item.contact : '',
    category: typeof item.category === 'string' ? item.category : undefined,
    description: typeof item.description === 'string' ? item.description : undefined,
    url: typeof item.url === 'string' ? item.url : undefined,
    address: typeof item.address === 'string' ? item.address : undefined,
    orderIndex,
  };
}

/**
 * Matching conservativo per nome nella stessa città.
 * Limiti: varianti ortografiche diverse restano distinte; non esiste slug/id di dominio per personaggi.
 */
function existingCategoryIds(person: FamousPerson): string[] {
  return (
    person.categories
      ?.map((c) => c.specificId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0) ?? []
  );
}

function preferExistingOptionalString(
  existing: string | null | undefined,
  candidate: string | null | undefined,
): string | null {
  if (isFamousPersonRequiredValuePresent(existing)) return existing.trim();
  if (isFamousPersonRequiredValuePresent(candidate)) return candidate.trim();
  return existing ?? null;
}

function maxOrderIndex(people: FamousPerson[]): number {
  return highestOrderIndex(people.map((person) => person.orderIndex));
}

/** Non inventa `true`: usa esistente, poi AI/recovery, altrimenti omette il campo. */
function resolveIsLivingForUpdate(
  existing: FamousPerson,
  present: ReturnType<typeof toDraftFamousPersonSaveFields>,
): boolean | undefined {
  if (typeof existing.isLiving === 'boolean') return existing.isLiving;
  if (typeof present.isLiving === 'boolean') return present.isLiving;
  return undefined;
}

function buildIncrementalUpdatePayload(
  existing: FamousPerson,
  recovered: FamousPersonRecoveryResult,
  aiSuggestion: PersonDiscoveryResult,
  validatedCategoryIds: string[],
): SaveCityPersonInput | null {
  if (!existing.id) return null;

  const present = toDraftFamousPersonSaveFields(recovered.person);
  const mergedCategoryIds =
    existingCategoryIds(existing).length > 0
      ? existingCategoryIds(existing)
      : (present.specificCategoryIds ?? validatedCategoryIds);
  const resolvedIsLiving = resolveIsLivingForUpdate(existing, present);

  return {
    id: existing.id,
    name: existing.name,
    bio: isFamousPersonRequiredValuePresent(existing.bio) ? existing.bio : (present.bio ?? null),
    imageUrl: isFamousPersonRequiredValuePresent(existing.imageUrl)
      ? existing.imageUrl
      : (present.imageUrl ?? null),
    specificCategoryIds: mergedCategoryIds,
    birthYear: existing.birthYear ?? present.birthYear ?? null,
    birthDate: existing.birthDate ?? present.birthDate ?? null,
    ...(typeof resolvedIsLiving === 'boolean' ? { isLiving: resolvedIsLiving } : {}),
    deathYear: resolvedIsLiving === true ? null : (existing.deathYear ?? present.deathYear ?? null),
    deathDate: resolvedIsLiving === true ? null : (existing.deathDate ?? present.deathDate ?? null),
    fullBio:
      preferExistingOptionalString(
        existing.fullBio,
        recovered.person.fullBio ?? aiSuggestion.fullBio,
      ) ?? undefined,
    quote:
      preferExistingOptionalString(existing.quote, recovered.person.quote ?? aiSuggestion.quote) ??
      undefined,
    famousWorks:
      existing.famousWorks && existing.famousWorks.length > 0
        ? existing.famousWorks
        : (recovered.person.famousWorks ?? aiSuggestion.famousWorks),
    relatedPlaces:
      existing.relatedPlaces && existing.relatedPlaces.length > 0
        ? existing.relatedPlaces
        : (recovered.person.relatedPlaces ?? aiSuggestion.relatedPlaces),
    privateLife:
      preferExistingOptionalString(
        existing.privateLife,
        recovered.person.privateLife ?? aiSuggestion.privateLife,
      ) ?? undefined,
    awards:
      existing.awards && existing.awards.length > 0
        ? existing.awards
        : (recovered.person.awards ?? aiSuggestion.awards),
    careerStats: existing.careerStats ?? recovered.person.careerStats ?? aiSuggestion.careerStats,
    collaborations:
      existing.collaborations && existing.collaborations.length > 0
        ? existing.collaborations
        : (recovered.person.collaborations ?? aiSuggestion.collaborations),
    status: existing.status,
    orderIndex: existing.orderIndex,
  };
}

async function rollbackInsertedCityPeopleIds(ids: string[]): Promise<string[]> {
  const failedIds: string[] = [];
  for (const id of ids) {
    try {
      await deleteCityPerson(id);
    } catch {
      failedIds.push(id);
    }
  }
  return failedIds;
}

async function insertNewCityPeopleWithRollback(
  cityId: string,
  prepared: SaveCityPersonInput[],
): Promise<number> {
  const createdIds: string[] = [];
  try {
    for (const person of prepared) {
      const saved = await saveCityPerson(cityId, { ...person, id: undefined });
      if (typeof saved.id !== 'string' || saved.id.length === 0) {
        throw new Error(
          '[useAiCompleteCity] saveCityPerson non ha restituito un id persistito; rollback insert parziale.',
        );
      }
      createdIds.push(saved.id);
    }
  } catch (error) {
    const failedRollbackIds = await rollbackInsertedCityPeopleIds(createdIds);
    const unconfirmedSave = isUnconfirmedPersonSave(error);
    const rollbackConfirmed = createdIds.length > 0 && failedRollbackIds.length === 0;
    throw new NewPeopleInsertFailure(
      failedRollbackIds.length > 0
        ? `Insert personaggi fallito e rollback incompleto. IDs confermati non rimossi: ${failedRollbackIds.join(', ')}.`
        : rollbackConfirmed
          ? 'Rollback dei record con id confermato riuscito.'
          : 'Inserimento personaggi non riuscito. Nessun id confermato da rimuovere.',
      {
        rollbackConfirmed,
        confirmedNotRemoved: failedRollbackIds.length,
        unconfirmedInsert: unconfirmedSave,
      },
      error,
    );
  }
  return createdIds.length;
}

export type CompleteCityConfig = { peopleCount: number; runPoiDeepScan: boolean };

function isPeopleCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isVerifiedDraftCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return isPlainRecord(value) ? value : null;
}

function acceptedPayloads<T>(
  items: unknown,
  accept: (item: Record<string, unknown>, index: number) => T | null,
): { payloads: T[]; discarded: number } {
  if (items === undefined) return { payloads: [], discarded: 0 };
  if (!Array.isArray(items)) return { payloads: [], discarded: 1 };
  const payloads: T[] = [];
  let discarded = 0;
  for (const [index, item] of items.entries()) {
    const record = asRecord(item);
    if (!record) {
      discarded += 1;
      continue;
    }
    const payload = accept(record, index);
    if (payload == null) discarded += 1;
    else payloads.push(payload);
  }
  return { payloads, discarded };
}

export const useAiCompleteCity = (
  runner: ReturnType<typeof useAiTaskRunner>,
  verifyDraftsBatch: VerifyDraftsBatchFn,
) => {
  // Usiamo il runner passato dal parent, così i log sono visibili nell'UI principale
  const { addLog, performStep, resetRunner, stopRunner, getAccumulatedLogs, skipPendingSteps } =
    runner;

  const executeCompleteCity = async (
    cityId: string,
    cityName: string,
    config: CompleteCityConfig,
    user?: User,
  ) => {
    if (!isPeopleCount(config.peopleCount)) {
      addLog('peopleCount non valido: il completamento non viene avviato.');
      return 'failed';
    }

    // DEFINIZIONE STEP
    const steps: StepReport[] = [
      { step: 'Setup & Reclaim Dati', status: 'pending', itemsCount: 0, durationMs: 0 },
      { step: 'Generali & Statistiche', status: 'pending', itemsCount: 0, durationMs: 0 },
      { step: 'Valutazioni & Ratings', status: 'pending', itemsCount: 0, durationMs: 0 },
      { step: 'Storia & Cultura', status: 'pending', itemsCount: 0, durationMs: 0 },
      {
        step: `Generazione Personaggi (${config.peopleCount})`,
        status: 'pending',
        itemsCount: 0,
        durationMs: 0,
      },
      {
        step: 'Merge & Fix Servizi (Info & Guide)',
        status: 'pending',
        itemsCount: 0,
        durationMs: 0,
      },
      { step: 'Conservazione Hero esistente', status: 'pending', itemsCount: 0, durationMs: 0 },
    ];

    if (config.runPoiDeepScan) {
      steps.push({
        step: 'Bonifica POI Pro (Daily)',
        status: 'pending',
        itemsCount: 0,
        durationMs: 0,
      });
    }

    steps.push({ step: 'Finalizzazione & Log', status: 'pending', itemsCount: 0, durationMs: 0 });

    if (!resetRunner(steps)) {
      addLog(CITY_GENERATOR_BUSY_MESSAGE);
      return 'busy';
    }
    addLog(`🚀 AVVIO COMPLETAMENTO TOTALE: ${cityName}`);

    try {
      let currentCity: CityDetails | null = null;

      await performStep(
        'Setup & Reclaim Dati',
        async () => {
          const loaded = await getCityDetails(cityId, undefined, { peopleAudience: 'admin' });
          if (!loaded) throw new Error('Città non trovata.');
          currentCity = loaded;
          await reclaimOrphanedItems(cityId, cityName);
          return 1;
        },
        () => 1,
        () => 'Città caricata e dati orfani recuperati',
      );

      // 1. GENERALI & STATS
      await performStep('Generali & Statistiche', async () => {
        if (!currentCity) throw new Error('Città non trovata.');

        const [generalData, statsData] = await Promise.all([
          generateCitySection(cityName, 'general'),
          generateCitySection(cityName, 'stats'),
        ]);

        const newDetails = { ...currentCity.details };
        const aiSubtitle = presentText(generalData.subtitle);
        const aiWebsite = presentText(generalData.officialWebsite);
        if (!presentText(newDetails.subtitle) && aiSubtitle) newDetails.subtitle = aiSubtitle;
        if (!presentText(newDetails.officialWebsite) && aiWebsite) {
          newDetails.officialWebsite = aiWebsite;
        }
        if (
          !isNonNegativeSeason(newDetails.seasonalVisitors) &&
          isNonNegativeSeason(statsData.seasonalVisitors)
        ) {
          newDetails.seasonalVisitors = statsData.seasonalVisitors;
        }
        const aiCoords =
          typeof generalData.lat === 'number' && typeof generalData.lng === 'number'
            ? { lat: generalData.lat, lng: generalData.lng }
            : null;

        const updated: CityDetails = {
          ...currentCity,
          description:
            presentText(currentCity.description) ?? presentText(generalData.description) ?? '',
          zone: presentText(currentCity.zone) ?? presentText(generalData.zone) ?? currentCity.zone,
          adminRegion:
            presentText(currentCity.adminRegion) ??
            presentText(generalData.adminRegion) ??
            currentCity.adminRegion,
          nation:
            presentText(currentCity.nation) ??
            presentText(generalData.nation) ??
            currentCity.nation,
          continent:
            presentText(currentCity.continent) ??
            presentText(generalData.continent) ??
            currentCity.continent,
          coords: isPresentCityCoords(currentCity.coords)
            ? currentCity.coords
            : isPresentCityCoords(aiCoords)
              ? aiCoords
              : currentCity.coords,
          visitors:
            positiveVisitors(currentCity.visitors) ??
            positiveVisitors(statsData.visitorsEstimate) ??
            0,
          details: newDetails,
        };
        currentCity = updated; // Update local reference
        // SKIP RECLAIM: Già fatto all'inizio
        await saveCityDetails(updated, { skipReclaim: true });
        return 1;
      });

      // 2. RATINGS
      await performStep('Valutazioni & Ratings', async () => {
        if (!currentCity) throw new Error('Città non trovata.');

        const data = await generateCitySection(cityName, 'ratings');
        const newDetails = { ...currentCity.details };
        newDetails.ratings = mergeRatingsPreservingExisting(newDetails.ratings, data.ratings);

        const updated = { ...currentCity, details: newDetails };
        currentCity = updated;
        await saveCityDetails(updated, { skipReclaim: true });
        return 1;
      });

      // 3. STORIA & CULTURA
      await performStep('Storia & Cultura', async () => {
        if (!currentCity) throw new Error('Città non trovata.');

        const [historyData, patronData] = await Promise.all([
          generateCitySection(cityName, 'history'),
          generateCitySection(cityName, 'patron'),
        ]);

        const newDetails = { ...currentCity.details };
        newDetails.historySnippet =
          presentText(newDetails.historySnippet) ?? presentText(historyData.historySnippet) ?? '';
        newDetails.historyFull =
          presentText(newDetails.historyFull) ?? presentText(historyData.historyFull) ?? '';

        if (patronData.patron) {
          const aiPatron = patronData.patron;
          const currentPatron = newDetails.patronDetails;
          const keptName =
            presentText(newDetails.patron) ??
            presentText(currentPatron?.name) ??
            presentText(aiPatron.name);
          const keptDate = presentText(currentPatron?.date) ?? presentText(aiPatron.date) ?? '';
          const keptHistory =
            presentText(currentPatron?.history) ?? presentText(aiPatron.history) ?? '';
          if (keptName) {
            newDetails.patron = presentText(newDetails.patron) ?? keptName;
            newDetails.patronDetails = mergePatronDetailsFromAi(currentPatron, {
              ...aiPatron,
              name: keptName,
              date: keptDate,
              history: keptHistory,
            });
          }
        }

        const updated = { ...currentCity, details: newDetails };
        currentCity = updated;
        await saveCityDetails(updated, { skipReclaim: true });
        return 1;
      });

      // 4. PERSONAGGI — completamento incrementale (mai wipe-and-replace)
      await performStep(
        `Generazione Personaggi (${config.peopleCount})`,
        async () => {
          const existingPeople = await getCityPeople(cityId, 'admin');
          const existingNames = existingPeople.map((person) => person.name).filter(Boolean);
          const suggestions = await suggestCityPeople(
            cityName,
            existingNames,
            '',
            config.peopleCount,
          );

          const taxonomy = await loadFamousPersonTaxonomy({ activeOnly: true });
          const activeSpecifics = taxonomy.specifics.map((s) => ({
            slug: s.slug,
            id: s.id,
          }));

          const updatesToApply: SaveCityPersonInput[] = [];
          const newInserts: SaveCityPersonInput[] = [];
          const pendingNewNormalizedNames = new Set<string>();
          const scheduledUpdateIds = new Set<string>();
          let incompleteCount = 0;
          let skippedCount = 0;
          let nextOrderIndex = maxOrderIndex(existingPeople);
          if (!Number.isSafeInteger(nextOrderIndex + 1)) {
            throw new Error('orderIndex successivo non rappresentabile.');
          }
          nextOrderIndex += 1;

          for (const p of suggestions) {
            await new Promise((r) => setTimeout(r, 2000));
            const personName = presentText(p.name);
            if (!personName) {
              incompleteCount += 1;
              continue;
            }

            const personMatch = matchPeopleByNormalizedName(existingPeople, personName);
            if (personMatch.status === 'ambiguous' || personMatch.status === 'unconfirmed') {
              skippedCount += 1;
              addLog(
                personMatch.status === 'ambiguous'
                  ? `Suggerimento saltato: ${personMatch.count} personaggi della città condividono il nome normalizzato. Nessun aggiornamento e nessun nuovo inserimento.`
                  : 'Suggerimento saltato: la corrispondenza esistente non ha un id. Nessun nuovo inserimento.',
              );
              continue;
            }
            if (personMatch.status === 'unique') {
              const existingMatch = personMatch.person;
              if (existingMatch.status === 'published' || isFamousPersonComplete(existingMatch)) {
                skippedCount += 1;
                continue;
              }
              if (scheduledUpdateIds.has(existingMatch.id)) {
                skippedCount += 1;
                continue;
              }

              const slugValidation = validateAiSpecificSlugs(
                p.specificCategorySlugs ?? [],
                activeSpecifics,
              );
              const validatedCategoryIds = slugValidation.ok ? slugValidation.ids : [];
              if (!slugValidation.ok) {
                console.warn(
                  `[useAiCompleteCity] Categorie AI invalide per personaggio esistente ${personName}; categorie esistenti preservate, completamento altri campi prosegue.`,
                  slugValidation.invalid,
                );
              }

              const existingCats = existingCategoryIds(existingMatch);
              const categoryIdsForRecovery =
                existingCats.length > 0 ? existingCats : validatedCategoryIds;

              const existingUrl = await findExistingPortrait(existingMatch.name, cityId);
              const recovered = await ensureFamousPersonCompletenessWithAi(
                {
                  ...existingMatch,
                  ...p,
                  name: existingMatch.name,
                  bio: isFamousPersonRequiredValuePresent(existingMatch.bio)
                    ? existingMatch.bio
                    : (p.bio ?? existingMatch.bio),
                  imageUrl: isFamousPersonRequiredValuePresent(existingMatch.imageUrl)
                    ? existingMatch.imageUrl
                    : (existingUrl ?? p.imageUrl ?? existingMatch.imageUrl),
                  specificCategoryIds: categoryIdsForRecovery,
                  categories: existingMatch.categories,
                  birthYear: existingMatch.birthYear ?? p.birthYear,
                  birthDate: existingMatch.birthDate ?? p.birthDate,
                  isLiving: existingMatch.isLiving ?? p.isLiving,
                  deathYear: existingMatch.deathYear ?? p.deathYear,
                  deathDate: existingMatch.deathDate ?? p.deathDate,
                },
                cityName,
              );
              const updatePayload = buildIncrementalUpdatePayload(
                existingMatch,
                recovered,
                p,
                validatedCategoryIds,
              );
              if (updatePayload) {
                updatesToApply.push(updatePayload);
                scheduledUpdateIds.add(existingMatch.id);
              } else {
                skippedCount += 1;
              }
              continue;
            }

            const slugValidation = validateAiSpecificSlugs(
              p.specificCategorySlugs ?? [],
              activeSpecifics,
            );
            if (!slugValidation.ok) {
              incompleteCount += 1;
              console.warn(
                `[useAiCompleteCity] Personaggio scartato (categorie AI invalidi): ${personName}`,
                slugValidation.invalid,
              );
              continue;
            }

            const normalizedNewName = normalizePersonNameForMatch(personName);
            if (!normalizedNewName || pendingNewNormalizedNames.has(normalizedNewName)) {
              skippedCount += 1;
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
              cityName,
            );
            const required = toCompleteFamousPersonRequiredFields(recovered.person);
            if (!required) {
              incompleteCount += 1;
              console.warn(
                `[useAiCompleteCity] Personaggio scartato (incompleto): ${personName}`,
                recovered.missingFields,
              );
              continue;
            }

            pendingNewNormalizedNames.add(normalizedNewName);
            newInserts.push({
              ...required,
              imageUrl: required.imageUrl ?? null,
              quote: recovered.person.quote ?? p.quote,
              famousWorks: recovered.person.famousWorks ?? p.famousWorks,
              relatedPlaces: recovered.person.relatedPlaces ?? p.relatedPlaces,
              fullBio: recovered.person.fullBio ?? p.fullBio,
              privateLife: recovered.person.privateLife ?? p.privateLife,
              awards: recovered.person.awards ?? p.awards,
              collaborations: recovered.person.collaborations ?? p.collaborations,
              careerStats: recovered.person.careerStats ?? p.careerStats,
              status: 'draft',
              orderIndex: (() => {
                const current = nextOrderIndex;
                if (!Number.isSafeInteger(current) || !Number.isSafeInteger(current + 1)) {
                  throw new Error('orderIndex successivo non rappresentabile.');
                }
                nextOrderIndex += 1;
                return current;
              })(),
            });
          }

          if (updatesToApply.length === 0 && newInserts.length === 0) {
            if (incompleteCount > 0) {
              throw new Error(
                `Nessun personaggio salvato. Saltati ${skippedCount}. Scartati ${incompleteCount}. Il dataset esistente resta.`,
              );
            }
            return { saved: 0, skipped: skippedCount, discarded: 0 };
          }

          let applied = 0;
          const peopleSummary = (saved: number) =>
            `Salvati ${saved}. Saltati ${skippedCount}. Scartati ${incompleteCount}.`;
          try {
            for (const update of updatesToApply) {
              await saveCityPerson(cityId, update);
              applied += 1;
            }
          } catch (error) {
            const message = `${peopleSummary(applied)} Aggiornamenti non riusciti: ${updatesToApply.length - applied}. Nessun rollback degli aggiornamenti.`;
            const failure = new PartialStepError(message, applied);
            if (error instanceof Error) failure.cause = error;
            throw failure;
          }

          if (newInserts.length > 0) {
            try {
              applied += await insertNewCityPeopleWithRollback(cityId, newInserts);
            } catch (error) {
              const outcome = error instanceof NewPeopleInsertFailure ? error : null;
              const cause = outcome ? outcome.cause : error;
              const described = describeNewPeopleFailure({
                updatesSaved: applied,
                skipped: skippedCount,
                discarded: incompleteCount,
                confirmedNotRemoved: outcome?.confirmedNotRemoved ?? 0,
                unconfirmedInsert: outcome?.unconfirmedInsert ?? isUnconfirmedPersonSave(cause),
                rollbackConfirmed: outcome?.rollbackConfirmed ?? false,
                detail: error instanceof Error ? error.message : String(error),
              });
              const failure = new PartialStepError(described.message, described.persistedCount);
              if (cause instanceof Error) failure.cause = cause;
              throw failure;
            }
          }

          return { saved: applied, skipped: skippedCount, discarded: incompleteCount };
        },
        (result) => result.saved,
        (result) =>
          `Salvati ${result.saved}. Saltati ${result.skipped}. Scartati ${result.discarded}.`,
      );

      // 5. SERVIZI
      await performStep(
        'Merge & Fix Servizi (Info & Guide)',
        async () => {
          const [rawGuides, rawEvents, rawOperators, rawServices] = await Promise.all([
            suggestCityItems(cityName, 'guides', [], '', 3),
            suggestCityItems(cityName, 'events', [], '', 4),
            suggestCityItems(cityName, 'tour_operators', [], '', 3),
            suggestCityItems(cityName, 'services', [], 'trasporti, farmacie, ospedali', 8),
          ]);

          const mixedInput = {
            guides: rawGuides,
            events: rawEvents,
            tour_operators: rawOperators,
            services: rawServices,
          };

          const refinedData = await refineServiceData(cityName, mixedInput);

          const guides = acceptedPayloads(refinedData.guides, (item, index) =>
            mapSuggestedToGuideInput(item, index + 1),
          );
          const events = acceptedPayloads(refinedData.events, (item, index) =>
            mapSuggestedToEventInput(item, index + 1),
          );
          const services = acceptedPayloads(refinedData.services, (item, index) =>
            mapSuggestedToServiceInput(item, index + 1),
          );
          const operators = acceptedPayloads(refinedData.tour_operators, (item) => {
            const name = presentText(item.name);
            if (!name) return null;
            try {
              return mapToTourOperatorInput({
                name,
                ...(typeof item.phone === 'string' ? { phone: item.phone } : {}),
                ...(typeof item.website === 'string' ? { website: item.website } : {}),
                ...(typeof item.description === 'string' ? { description: item.description } : {}),
                ...(typeof item.address === 'string' ? { address: item.address } : {}),
                ...(typeof item.email === 'string' ? { email: item.email } : {}),
              });
            } catch {
              return null;
            }
          });
          const discarded =
            guides.discarded + events.discarded + services.discarded + operators.discarded;
          const savePromises = [
            ...guides.payloads.map((payload) => saveCityGuide(cityId, payload)),
            ...events.payloads.map((payload) => saveCityEvent(cityId, payload)),
            ...operators.payloads.map((payload) => saveCityTourOperator(cityId, payload)),
            ...services.payloads.map((payload) => saveCityService(cityId, payload)),
          ];
          if (savePromises.length === 0) {
            if (discarded > 0) {
              throw new PartialStepError(
                `Nessun contenuto salvato. Elementi scartati perché incompleti: ${discarded}.`,
                0,
              );
            }
            return 0;
          }

          const settled = await Promise.allSettled(savePromises);
          const failed = settled.filter((result) => result.status === 'rejected');
          const succeeded = settled.length - failed.length;
          if (failed.length > 0 || discarded > 0) {
            const message =
              failed.length > 0
                ? `${succeeded} salvataggi già persistiti. ${failed.length} non riusciti. ${discarded} elementi scartati prima del salvataggio. Nessuna cancellazione compensativa.`
                : `${succeeded} salvataggi persistiti. ${discarded} elementi scartati perché incompleti: la generazione non è integrale.`;
            const failure = new PartialStepError(message, succeeded);
            const reason = failed[0]?.reason;
            if (reason !== undefined) failure.cause = reason;
            throw failure;
          }
          return succeeded;
        },
        (c) => c,
      );

      // 6. MEDIA — nessun URL fittizio: senza sorgente reale non si sovrascrive la Hero.
      await performStep('Conservazione Hero esistente', async () => {
        if (!currentCity) return 0;
        const existingHero = currentCity.details.heroImage?.trim();
        if (existingHero) {
          return 1;
        }
        console.warn(
          '[useAiCompleteCity] Hero assente: nessun generatore Hero automatico disponibile. Completare via Tab Media.',
        );
        return 0;
      });

      // 7. POI DEEP SCAN
      if (config.runPoiDeepScan) {
        // Eseguiamo il deep scan usando la funzione passata (che usa il runner condiviso)
        // Passiamo keepLogs: true per non resettare la lista step
        const verified = await verifyDraftsBatch(cityId, cityName, user, undefined, undefined, {
          keepLogs: true,
          registeredStep: 'Bonifica POI Pro (Daily)',
        });
        if (verified === 'busy') {
          throw new Error(CITY_GENERATOR_BUSY_MESSAGE);
        }
        if (!isVerifiedDraftCount(verified)) {
          throw new Error(
            'Validazione Pro non completata: il risultato non è un intero non negativo.',
          );
        }
      }

      // FINALIZZAZIONE
      await performStep('Finalizzazione & Log', async () => {
        const finalCity = await getCityDetails(cityId, undefined, { peopleAudience: 'admin' });
        if (finalCity == null || finalCity.details == null) {
          throw new Error(
            'Finalizzazione interrotta: la città non è stata riletta e i log di generazione non sono stati salvati.',
          );
        }
        finalCity.details.generationLogs = appendGenerationLogs(
          finalCity.details.generationLogs,
          getAccumulatedLogs(),
        );
        await saveCityDetails(finalCity, { skipReclaim: false });
        let confirmed: Awaited<ReturnType<typeof getCityDetails>>;
        try {
          confirmed = await getCityDetails(cityId, undefined, { peopleAudience: 'admin' });
        } catch (error) {
          const failure = new PartialStepError(
            'Finalizzazione parziale: il primo salvataggio dei generationLogs è riuscito. La rilettura successiva è fallita.',
            1,
          );
          if (error instanceof Error) failure.cause = error;
          throw failure;
        }
        if (confirmed == null || confirmed.details == null) {
          throw new PartialStepError(
            'Finalizzazione parziale: il primo salvataggio dei generationLogs è riuscito. La rilettura successiva non ha restituito la città.',
            1,
          );
        }
        confirmed.details.generationLogs = appendGenerationLogs(
          confirmed.details.generationLogs,
          generationLogEntriesNotYetStored(confirmed.details.generationLogs, getAccumulatedLogs()),
        );
        try {
          await saveCityDetails(confirmed, { skipReclaim: false });
        } catch (error) {
          const failure = new PartialStepError(
            'Finalizzazione parziale: il primo salvataggio dei generationLogs è riuscito. Il secondo salvataggio è fallito.',
            1,
          );
          if (error instanceof Error) failure.cause = error;
          throw failure;
        }
        addLog('✅ COMPLETAMENTO CITTÀ TERMINATO CON SUCCESSO.');
        return 1;
      });

      return 'completed';
    } catch (e: unknown) {
      skipPendingSteps(MAGIC_CITY_SKIPPED_STEP);
      addLog(`❌ ERRORE CRITICO: ${e instanceof Error ? e.message : String(e)}`);
      return 'failed';
    } finally {
      stopRunner();
    }
  };

  return { executeCompleteCity };
};
