import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { useCityEditor } from '@/context/CityEditorContext';
import { assertAiRuntimeAvailable } from '@/services/ai/aiRuntimeStatus';
import {
  type RefinedServicesBundle,
  refineServiceData,
  type SuggestedCityItem,
  suggestCityItems,
} from '../../services/ai';
import type {
  SaveCityEventInput,
  SaveCityGuideInput,
  SaveCityServiceInput,
} from '../../services/city/entitiesService';
import {
  appendGenerationLogs,
  generationLogEntriesNotYetStored,
} from '../../services/city/parsers/content/parseLogs';
import {
  deleteCityEvent,
  deleteCityGuide,
  deleteCityService,
  deleteCityTourOperator,
  getCityDetails,
  getCityEvents,
  getCityGuides,
  getCityServices,
  getCityTourOperators,
  mapToTourOperatorInput,
  saveCityDetails,
  saveCityEvent,
  saveCityGuide,
  saveCityService,
  saveCityTourOperator,
} from '../../services/cityService';
import type { CityEvent, CityGuide, CityService, CityTourOperator } from '../../types/index';
import type { User } from '../../types/users';
import {
  canonicalCityServiceType,
  getSafeEventCategory,
  getSafeServiceType,
} from '../../utils/common';
import { CITY_GENERATOR_BUSY_MESSAGE, isGeographicCoord } from './magicCityCoreSections';
import { PartialStepError, type StepReport, useAiTaskRunner } from './useAiTaskRunner';

/** Entity dominio → item AI bundle (stesso payload runtime, senza any). */
function isSuggestedContent(value: Record<string, unknown>): value is SuggestedCityItem {
  if (value.name !== undefined && typeof value.name !== 'string') return false;
  if (value.rating !== undefined && typeof value.rating !== 'number') return false;
  if (value.visitors !== undefined && typeof value.visitors !== 'number') return false;
  return true;
}

const toSuggestedCityItem = (item: { name: string } & object): SuggestedCityItem => {
  const nameOnly: SuggestedCityItem = { name: item.name };
  const source: unknown = item;
  if (!isPlainRecord(source)) return nameOnly;
  const suggested: Record<string, unknown> = { name: item.name };
  for (const key of SUGGESTED_CONTENT_KEYS) {
    if (Object.hasOwn(source, key)) suggested[key] = source[key];
  }
  return isSuggestedContent(suggested) ? suggested : nameOnly;
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  try {
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  } catch {
    return false;
  }
}

const SUGGESTED_CONTENT_KEYS = [
  'isOfficial',
  'languages',
  'specialties',
  'email',
  'phone',
  'website',
  'description',
  'rating',
  'date',
  'category',
  'location',
  'lat',
  'lng',
  'coords',
  'visitors',
  'type',
  'contact',
  'url',
  'address',
] as const;

type NamedCategory =
  | { kind: 'absent' }
  | { kind: 'empty' }
  | { kind: 'invalid'; reason: string }
  | { kind: 'ready'; items: SuggestedCityItem[] };

function readNamedCategory(items: unknown, label: string): NamedCategory {
  if (items === undefined) return { kind: 'absent' };
  if (!Array.isArray(items)) {
    return {
      kind: 'invalid',
      reason: `${label}: risultato non utilizzabile. I record precedenti restano.`,
    };
  }
  if (items.length === 0) return { kind: 'empty' };
  const ready: SuggestedCityItem[] = [];
  for (const item of items) {
    if (!isPlainRecord(item)) {
      return {
        kind: 'invalid',
        reason: `${label}: elemento nullo o non oggetto. I record precedenti restano.`,
      };
    }
    const name = item.name;
    if (typeof name !== 'string' || name.trim().length === 0) {
      return {
        kind: 'invalid',
        reason: `${label}: elemento senza nome. I record precedenti restano.`,
      };
    }
    ready.push({ ...item, name: name.trim() });
  }
  return { kind: 'ready', items: ready };
}

function savedRowId(row: { id?: string } | null | undefined): string | null {
  if (typeof row?.id !== 'string') return null;
  const trimmed = row.id.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function requireConfirmedId(row: { id?: string } | null | undefined, label: string): string {
  const id = savedRowId(row);
  if (!id) {
    throw new Error(
      `${label}: salvataggio senza id confermato. I record precedenti di questa categoria non vengono rimossi.`,
    );
  }
  return id;
}

function textList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const texts: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (trimmed.length > 0) texts.push(trimmed);
  }
  return texts;
}

function guidePayload(item: SuggestedCityItem, orderIndex: number): SaveCityGuideInput | null {
  if (typeof item.name !== 'string' || item.name.trim().length === 0) return null;
  return {
    name: item.name.trim(),
    isOfficial: item.isOfficial === true,
    languages: textList(item.languages),
    specialties: textList(item.specialties),
    ...(typeof item.slug === 'string' ? { slug: item.slug } : {}),
    ...(typeof item.phone === 'string' ? { phone: item.phone } : {}),
    ...(typeof item.email === 'string' ? { email: item.email } : {}),
    ...(typeof item.website === 'string' ? { website: item.website } : {}),
    ...(typeof item.imageUrl === 'string' ? { imageUrl: item.imageUrl } : {}),
    ...(typeof item.rating === 'number' && Number.isFinite(item.rating) && item.rating >= 0
      ? { rating: item.rating }
      : {}),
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

function eventPayload(item: SuggestedCityItem, orderIndex: number): SaveCityEventInput | null {
  if (typeof item.name !== 'string' || item.name.trim().length === 0) return null;
  const own =
    typeof item.lat === 'number' && typeof item.lng === 'number'
      ? { lat: item.lat, lng: item.lng }
      : null;
  if (!isGeographicCoord(own)) return null;
  const date = typeof item.date === 'string' ? item.date.trim() : '';
  if (date.length === 0) return null;
  const category = eventCategoryFromSuggestion(item.category);
  if (category == null) return null;
  const rating =
    typeof item.rating === 'number' && Number.isFinite(item.rating) && item.rating >= 0
      ? item.rating
      : undefined;
  const visitors =
    typeof item.visitors === 'number' && Number.isFinite(item.visitors) && item.visitors >= 0
      ? item.visitors
      : undefined;
  return {
    name: item.name.trim(),
    date,
    category,
    description: typeof item.description === 'string' ? item.description : '',
    location: typeof item.location === 'string' ? item.location : '',
    coords: own,
    orderIndex,
    ...(rating !== undefined || visitors !== undefined
      ? {
          metadata: {
            ...(rating !== undefined ? { rating } : {}),
            ...(visitors !== undefined ? { visitors } : {}),
          },
        }
      : {}),
  };
}

function servicePayload(item: SuggestedCityItem, orderIndex: number): SaveCityServiceInput | null {
  if (typeof item.name !== 'string' || item.name.trim().length === 0) return null;
  const type = serviceTypeFromSuggestion(item.type, item.category);
  if (type == null) return null;
  const safeType = canonicalCityServiceType(type);
  return {
    name: item.name.trim(),
    type: safeType,
    contact: typeof item.contact === 'string' ? item.contact : '',
    ...(typeof item.category === 'string' ? { category: item.category } : {}),
    ...(typeof item.description === 'string' ? { description: item.description } : {}),
    ...(typeof item.url === 'string' ? { url: item.url } : {}),
    ...(typeof item.address === 'string' ? { address: item.address } : {}),
    orderIndex,
  };
}

type CurrentServiceEntities = {
  guides: CityGuide[];
  events: CityEvent[];
  services: CityService[];
  tourOperators: CityTourOperator[];
};

export const useServiceRegeneration = (currentUser: User) => {
  const { city, reloadCurrentCity } = useCityEditor();

  const [showConfirmRegen, setShowConfirmRegen] = useState(false);

  const {
    processLog,
    stepReports,
    isProcessing,
    sessionPersistenceFailed,
    addLog,
    performStep,
    resetRunner,
    stopRunner,
    skipPendingSteps,
  } = useAiTaskRunner();

  const [currentData, setCurrentData] = useState<CurrentServiceEntities>({
    guides: [],
    events: [],
    services: [],
    tourOperators: [],
  });
  const [entitiesStatus, setEntitiesStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadedCityId, setLoadedCityId] = useState<string | null>(null);
  const [entitiesError, setEntitiesError] = useState<string | null>(null);
  const activeCityIdRef = useRef(city?.id);
  activeCityIdRef.current = city?.id;

  useEffect(() => {
    const cityId = city?.id;
    if (!cityId) {
      setCurrentData({ guides: [], events: [], services: [], tourOperators: [] });
      setLoadedCityId(null);
      setEntitiesStatus('ready');
      setEntitiesError(null);
      return;
    }
    let active = true;
    setCurrentData({ guides: [], events: [], services: [], tourOperators: [] });
    setLoadedCityId(null);
    setEntitiesStatus('loading');
    setEntitiesError(null);
    Promise.all([
      getCityGuides(cityId),
      getCityEvents(cityId),
      getCityServices(cityId),
      getCityTourOperators(cityId),
    ])
      .then(([g, e, services, tourOperators]) => {
        if (!active || activeCityIdRef.current !== cityId) return;
        setCurrentData({ guides: g, events: e, services, tourOperators });
        setLoadedCityId(cityId);
        setEntitiesStatus('ready');
      })
      .catch((error: unknown) => {
        if (!active || activeCityIdRef.current !== cityId) return;
        setLoadedCityId(null);
        setEntitiesStatus('error');
        setEntitiesError(error instanceof Error ? error.message : 'Lettura servizi non riuscita');
      });
    return () => {
      active = false;
    };
  }, [city?.id]);

  const handleRegenerateClick = (e: React.MouseEvent) => {
    e.preventDefault();
    try {
      assertAiRuntimeAvailable({
        userRole: currentUser.role,
        isAuthenticated: true,
      });
    } catch {
      // UI already shows AdminAiRuntimeBanner + disabled button; no native alert.
      return;
    }
    if (!city?.id || !city.name) {
      alert('Inserisci il nome della città!');
      return;
    }
    if (entitiesStatus !== 'ready' || loadedCityId !== city.id) {
      alert(
        entitiesError ??
          'I servizi della città non sono stati letti. La rigenerazione non parte e i dati esistenti restano.',
      );
      return;
    }
    setShowConfirmRegen(true);
  };

  const closeProcessLog = () => {
    resetRunner([], 'clear');
  };

  const executeRegeneration = async () => {
    if (!city) return;
    if (entitiesStatus !== 'ready' || loadedCityId !== city.id) {
      alert(
        entitiesError ??
          'I servizi della città non sono stati letti. La rigenerazione non parte e i dati esistenti restano.',
      );
      return;
    }
    const entities = currentData;

    try {
      assertAiRuntimeAvailable({
        userRole: currentUser.role,
        isAuthenticated: true,
      });
    } catch {
      setShowConfirmRegen(false);
      // Same as click: banner + disabled state cover user feedback.
      return;
    }

    setShowConfirmRegen(false);

    const startedCityId = city.id;
    const startedCityName = city.name;
    const steps: StepReport[] = [
      { step: 'Analisi & Discovery (Flash)', status: 'pending', itemsCount: 0, durationMs: 0 },
      { step: 'Refinement & Merge (Pro)', status: 'pending', itemsCount: 0, durationMs: 0 },
      { step: 'Salvataggio Dati Certificati', status: 'pending', itemsCount: 0, durationMs: 0 },
      { step: 'Pulizia Database', status: 'pending', itemsCount: 0, durationMs: 0 },
    ];

    if (!resetRunner(steps)) {
      addLog(CITY_GENERATOR_BUSY_MESSAGE);
      return;
    }
    setLoadedCityId(null);
    setEntitiesStatus('loading');
    setEntitiesError(
      'Rigenerazione in corso: i dati visualizzati non sono ancora riconciliati con il database.',
    );
    addLog(`🚀 AVVIO RIGENERAZIONE SERVIZI: ${startedCityName}`);

    try {
      let rawData: RefinedServicesBundle = {};
      await performStep(
        'Analisi & Discovery (Flash)',
        async () => {
          const existG = entities.guides.map((i) => i.name);
          const existE = entities.events.map((i) => i.name);
          const existO = entities.tourOperators.map((i) => i.name);
          const existS = entities.services.map((i) => i.name);

          const servicesQuery =
            'stazione ferroviaria, metro, porto, traghetti, ospedale, farmacia, polizia, carabinieri';

          const [rawGuides, rawEvents, rawOperators, rawServices] = await Promise.all([
            suggestCityItems(startedCityName, 'guides', existG, '', 5),
            suggestCityItems(startedCityName, 'events', existE, '', 5),
            suggestCityItems(startedCityName, 'tour_operators', existO, '', 4),
            suggestCityItems(startedCityName, 'services', existS, servicesQuery, 10),
          ]);

          rawData = {
            guides: [...entities.guides.map(toSuggestedCityItem), ...rawGuides],
            events: [...entities.events.map(toSuggestedCityItem), ...rawEvents],
            tour_operators: [...entities.tourOperators.map(toSuggestedCityItem), ...rawOperators],
            services: [...entities.services.map(toSuggestedCityItem), ...rawServices],
          };

          return rawGuides.length + rawEvents.length + rawOperators.length + rawServices.length;
        },
        (count) => count,
        (count) => `${count} Nuovi elementi grezzi trovati`,
      );

      let refinedData: RefinedServicesBundle = {};
      await performStep(
        'Refinement & Merge (Pro)',
        async () => {
          refinedData = await refineServiceData(startedCityName, rawData);
          const totalItems =
            (refinedData.guides?.length || 0) +
            (refinedData.events?.length || 0) +
            (refinedData.tour_operators?.length || 0) +
            (refinedData.services?.length || 0);
          return totalItems;
        },
        (count) => count,
        (count) => `${count} Elementi unificati e bonificati`,
      );

      let obsoleteIds: {
        guides: string[];
        events: string[];
        services: string[];
        operators: string[];
      } | null = null;

      await performStep(
        'Salvataggio Dati Certificati',
        async () => {
          const guidesRead = readNamedCategory(refinedData.guides, 'Guide');
          const eventsRead = readNamedCategory(refinedData.events, 'Eventi');
          const operatorsRead = readNamedCategory(refinedData.tour_operators, 'Operatori');
          const servicesRead = readNamedCategory(refinedData.services, 'Servizi');
          const categoryReads = [guidesRead, eventsRead, operatorsRead, servicesRead];
          const invalidReasons = categoryReads.flatMap((category) =>
            category.kind === 'invalid' ? [category.reason] : [],
          );
          const guides = guidesRead.kind === 'ready' ? guidesRead.items : [];
          const events = eventsRead.kind === 'ready' ? eventsRead.items : [];
          const operators = operatorsRead.kind === 'ready' ? operatorsRead.items : [];
          const services = servicesRead.kind === 'ready' ? servicesRead.items : [];
          const replacementCount =
            guides.length + events.length + operators.length + services.length;
          const existingCount =
            entities.guides.length +
            entities.events.length +
            entities.services.length +
            entities.tourOperators.length;
          if (invalidReasons.length > 0) {
            for (const reason of invalidReasons) addLog(reason);
            throw new Error(
              `${invalidReasons[0]} La rigenerazione non è integrale e i record precedenti restano.`,
            );
          }
          if (replacementCount === 0 && existingCount > 0) {
            throw new Error('Risultato raffinato vuoto: i dati esistenti non vengono sostituiti.');
          }

          const guidePayloads = guides.map((guide, index) => guidePayload(guide, index + 1));
          const eventPayloads = events.map((event, index) => eventPayload(event, index + 1));
          const servicePayloads = services.map((service, index) =>
            servicePayload(service, index + 1),
          );
          const operatorPayloads = operators.map((operator) => {
            const name = typeof operator.name === 'string' ? operator.name.trim() : '';
            if (!name) return null;
            return mapToTourOperatorInput({
              name,
              ...(typeof operator.phone === 'string' ? { phone: operator.phone } : {}),
              ...(typeof operator.website === 'string' ? { website: operator.website } : {}),
              ...(typeof operator.description === 'string'
                ? { description: operator.description }
                : {}),
              ...(typeof operator.address === 'string' ? { address: operator.address } : {}),
              ...(typeof operator.email === 'string' ? { email: operator.email } : {}),
            });
          });
          if (
            guidePayloads.some((payload) => payload == null) ||
            eventPayloads.some((payload) => payload == null) ||
            servicePayloads.some((payload) => payload == null) ||
            operatorPayloads.some((payload) => payload == null || payload.name.trim().length === 0)
          ) {
            throw new Error(
              'Sostituzione incompleta: un elemento non ha un payload valido. I record precedenti restano.',
            );
          }

          const savedGuideIds: string[] = [];
          const savedEventIds: string[] = [];
          const savedOperatorIds: string[] = [];
          const savedServiceIds: string[] = [];
          let persisted = 0;
          try {
            for (const payload of guidePayloads) {
              if (!payload) continue;
              savedGuideIds.push(
                requireConfirmedId(await saveCityGuide(startedCityId, payload), 'Guida'),
              );
              persisted += 1;
            }
            for (const payload of eventPayloads) {
              if (!payload) continue;
              savedEventIds.push(
                requireConfirmedId(await saveCityEvent(startedCityId, payload), 'Evento'),
              );
              persisted += 1;
            }
            for (const payload of operatorPayloads) {
              if (!payload) continue;
              savedOperatorIds.push(
                requireConfirmedId(await saveCityTourOperator(startedCityId, payload), 'Operatore'),
              );
              persisted += 1;
            }
            for (const payload of servicePayloads) {
              if (!payload) continue;
              savedServiceIds.push(
                requireConfirmedId(await saveCityService(startedCityId, payload), 'Servizio'),
              );
              persisted += 1;
            }
          } catch (error) {
            const unconfirmed =
              error instanceof Error && error.message.includes('senza id confermato');
            const message = unconfirmed
              ? `${persisted} salvataggi confermati. Un salvataggio non ha restituito un id: esito non confermabile. I record precedenti non vengono rimossi.`
              : `${persisted} salvataggi già riusciti. I record precedenti non vengono rimossi.`;
            const failure = new PartialStepError(message, persisted);
            if (error instanceof Error) failure.cause = error;
            throw failure;
          }
          if (
            savedGuideIds.length !== guides.length ||
            savedEventIds.length !== events.length ||
            savedOperatorIds.length !== operators.length ||
            savedServiceIds.length !== services.length
          ) {
            throw new Error(
              'Salvataggi confermati incompleti: i record precedenti non vengono rimossi.',
            );
          }

          const kept = (existingIds: string[], savedIds: string[], replaced: boolean) =>
            replaced ? existingIds.filter((id) => !savedIds.includes(id)) : [];
          obsoleteIds = {
            guides: kept(
              entities.guides.map((item) => item.id),
              savedGuideIds,
              guides.length > 0,
            ),
            events: kept(
              entities.events.map((item) => item.id),
              savedEventIds,
              events.length > 0,
            ),
            services: kept(
              entities.services.map((item) => item.id),
              savedServiceIds,
              services.length > 0,
            ),
            operators: kept(
              entities.tourOperators.map((item) => item.id),
              savedOperatorIds,
              operators.length > 0,
            ),
          };
          return (
            savedGuideIds.length +
            savedEventIds.length +
            savedOperatorIds.length +
            savedServiceIds.length
          );
        },
        (count) => count,
        (count) => `${count} Record salvati nel DB`,
      );

      await performStep(
        'Pulizia Database',
        async () => {
          if (!obsoleteIds) {
            throw new Error('Nessuna sostituzione confermata: i dati esistenti restano.');
          }
          const deletions: Array<() => Promise<void>> = [
            ...obsoleteIds.guides.map((id) => () => deleteCityGuide(id)),
            ...obsoleteIds.events.map((id) => () => deleteCityEvent(id)),
            ...obsoleteIds.services.map((id) => () => deleteCityService(id)),
            ...obsoleteIds.operators.map((id) => () => deleteCityTourOperator(id)),
          ];
          let removed = 0;
          try {
            for (const remove of deletions) {
              await remove();
              removed += 1;
            }
          } catch (error) {
            const failure = new Error(
              `Pulizia parziale: ${removed} record precedenti cancellati prima dell'errore. I rimanenti non sono stati rimossi. Questo numero non è un conteggio di record persistiti.`,
            );
            if (error instanceof Error) failure.cause = error;
            throw failure;
          }
          return removed;
        },
        (count) => count,
        (count) => `${count} record precedenti sostituiti`,
      );

      const cityStillSelected = () => activeCityIdRef.current === startedCityId;
      const newLog = `[${new Date().toISOString()}] Fine: Rigenerazione Pagina Servizi`;
      let logsSaved = false;
      try {
        const freshCity = await getCityDetails(startedCityId, undefined, {
          peopleAudience: 'admin',
        });
        if (freshCity == null || freshCity.details == null || freshCity.id !== startedCityId) {
          addLog(
            'I generationLogs non sono stati aggiornati. I record già salvati restano e la rilettura delle entità prosegue.',
          );
        } else {
          const logEntries = generationLogEntriesNotYetStored(freshCity.details.generationLogs, [
            newLog,
          ]);
          await saveCityDetails({
            ...freshCity,
            details: {
              ...freshCity.details,
              generationLogs: appendGenerationLogs(freshCity.details.generationLogs, logEntries),
            },
          });
          logsSaved = true;
        }
      } catch (error) {
        addLog(
          `Aggiornamento dei generationLogs non riuscito. I record già salvati restano. ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      if (!cityStillSelected()) {
        addLog(
          'La città selezionata è cambiata: lo stato visualizzato non viene sovrascritto dal processo precedente.',
        );
        return;
      }
      try {
        await reloadCurrentCity();
      } catch (error) {
        addLog(
          `Ricaricamento della città non riuscito. La rilettura delle entità prosegue. ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      if (!cityStillSelected()) {
        addLog(
          'La città selezionata è cambiata durante il ricaricamento: lo stato visualizzato non viene sovrascritto.',
        );
        return;
      }

      let finalGuides: Awaited<ReturnType<typeof getCityGuides>>;
      let finalEvents: Awaited<ReturnType<typeof getCityEvents>>;
      let finalServices: Awaited<ReturnType<typeof getCityServices>>;
      let finalOperators: Awaited<ReturnType<typeof getCityTourOperators>>;
      try {
        [finalGuides, finalEvents, finalServices, finalOperators] = await Promise.all([
          getCityGuides(startedCityId),
          getCityEvents(startedCityId),
          getCityServices(startedCityId),
          getCityTourOperators(startedCityId),
        ]);
      } catch (error) {
        if (cityStillSelected()) {
          setEntitiesStatus('error');
          setEntitiesError(
            'Lettura finale non riuscita: lo stato visualizzato non è stato aggiornato.',
          );
        }
        throw error;
      }
      if (!cityStillSelected()) {
        addLog(
          'La città selezionata è cambiata durante la lettura finale: currentData non viene sovrascritto.',
        );
        return;
      }
      setLoadedCityId(startedCityId);
      setEntitiesStatus('ready');
      setEntitiesError(null);
      setCurrentData({
        guides: finalGuides,
        events: finalEvents,
        services: finalServices,
        tourOperators: finalOperators,
      });

      addLog(
        logsSaved
          ? 'Rigenerazione chiusa. I salvataggi confermati restano; le categorie assenti o vuote non hanno sostituito i record precedenti. I generationLogs sono stati aggiornati.'
          : 'Rigenerazione delle entità chiusa. I generationLogs non risultano aggiornati. Le categorie assenti o vuote non hanno sostituito i record precedenti.',
      );
    } catch (err: unknown) {
      skipPendingSteps('Non eseguito: la rigenerazione si è interrotta prima di questo step.');
      if (activeCityIdRef.current === startedCityId) {
        setLoadedCityId(null);
        setEntitiesStatus('error');
        setEntitiesError(
          'I dati visualizzati non sono riconciliati: il database può essere cambiato. Ricarica la città prima di una nuova rigenerazione.',
        );
      }
      console.error('Errore rigenerazione:', err);
      addLog(`❌ ERRORE FATALE: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      stopRunner();
    }
  };

  return {
    isProcessing,
    sessionPersistenceFailed,
    showConfirmRegen,
    setShowConfirmRegen,
    processLog,
    stepReports,
    handleRegenerateClick,
    executeRegeneration,
    closeProcessLog,
  };
};
