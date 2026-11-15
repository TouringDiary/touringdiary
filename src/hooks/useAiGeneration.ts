import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useAiPlanner } from '@/context/AiPlannerContext';
import { useItinerary } from '@/context/ItineraryContext';
import { useUser } from '@/context/UserContext';
import { TOURISM_INTEREST_VALUES } from '../constants/governance';
import { generateItineraryPlan } from '../services/ai';
import { aiErrorModalTitle, aiErrorUserMessage, isAiEdgeError } from '../services/ai/aiEdgeErrors';
import {
  assertPlannerGenerationConfig,
  classifyMatchedPoiId,
  classifyOptionalLatLngPair,
  classifyOptionalTextField,
  describeOpeningHours,
  extractTrustedRealPoiCopy,
  hasTrustedGeoCoords,
  isDomainPoiCategory,
  isPlannerHhMm,
  isUsableCandidatePoi,
  lookupUsableCachedPoiById,
  parseVisitDurationMinutes,
  resolveTrustedPoiCityIdFromManifest,
  usablePlannerActivityName,
  usablePoiRating,
} from '../services/ai/aiPlanner';
import { getAiRuntimeStatus } from '../services/ai/aiRuntimeStatus';
import { getFullManifestAsync, getPoisByCityIds } from '../services/cityService';
import { calculateDistance } from '../services/geo';
import { getUserAiLimits } from '../services/subscriptionService';
import type { CitySummary, ItineraryItem, PointOfInterest } from '../types/index';
import type { TourismInterest } from '../types/shared/primitives';
import { addCivilDays } from '../utils/civilDate';

const DEFAULT_PLANNER_MAX_KM = 15;
const MIN_TRIP_DAYS = 1;
const MAX_TRIP_DAYS = 30;

/** Aligns with TOURISM_INTEREST_VALUES / TourismInterest / aiPlanner (lowercase enum). */
function asTourismInterest(value: unknown): TourismInterest | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  return (TOURISM_INTEREST_VALUES as readonly string[]).includes(normalized)
    ? (normalized as TourismInterest)
    : undefined;
}

type CityWithTrustedCenter = CitySummary & {
  coords: { lat: number; lng: number };
};

function isCityWithTrustedCenter(city: unknown): city is CityWithTrustedCenter {
  if (city == null || typeof city !== 'object' || Array.isArray(city)) return false;
  const rec = city as CitySummary;
  const coords = rec.coords;
  if (coords == null || typeof coords !== 'object' || Array.isArray(coords)) return false;
  return hasTrustedGeoCoords(coords.lat, coords.lng);
}

function isUsableManifestCity(city: unknown): city is CitySummary & { id: string; name: string } {
  if (city == null || typeof city !== 'object' || Array.isArray(city)) return false;
  const rec = city as CitySummary;
  return (
    typeof rec.id === 'string' &&
    rec.id.length > 0 &&
    rec.id === rec.id.trim() &&
    typeof rec.name === 'string' &&
    rec.name.trim().length > 0
  );
}

type UsableManifestCity = CitySummary & { id: string; name: string };

type ResolveCityByIdResult =
  | { kind: 'unique'; city: UsableManifestCity }
  | { kind: 'missing' }
  | { kind: 'conflict' };

function isCivilDateString(value: string): boolean {
  // addCivilDays rejects impossible civil dates (e.g. 2024-02-31) without normalizing them.
  return typeof value === 'string' && addCivilDays(value, 0) === value;
}

function civilDaysInclusive(start: string, end: string): number | null {
  if (!isCivilDateString(start) || !isCivilDateString(end) || end < start) return null;
  let count = 1;
  let cursor = start;
  while (cursor < end) {
    const next = addCivilDays(cursor, 1);
    if (!next) return null;
    cursor = next;
    count += 1;
    if (count > MAX_TRIP_DAYS) return count;
  }
  return count;
}

function normalizeCoordComponent(n: number): number {
  return Object.is(n, -0) ? 0 : n;
}

/** Reject incomplete / incoherent trip schedule before generation or apply. */
function tripScheduleError(startDate: string, endDate: string, daysCount: number): string | null {
  if (!isCivilDateString(startDate) || !isCivilDateString(endDate)) {
    return 'Date del viaggio non valide. Controlla inizio e fine, poi riprova.';
  }
  if (endDate < startDate) {
    return 'La data di fine non può precedere la data di inizio.';
  }
  if (!Number.isInteger(daysCount) || daysCount < MIN_TRIP_DAYS || daysCount > MAX_TRIP_DAYS) {
    return 'Numero di giorni del viaggio non valido (attesi 1–30).';
  }
  const span = civilDaysInclusive(startDate, endDate);
  if (span == null || span !== daysCount) {
    return 'Durata e date del viaggio non sono allineate. Riallinea le date e riprova.';
  }
  return null;
}

function cityCenterIdentityKey(city: UsableManifestCity): string {
  if (!isCityWithTrustedCenter(city)) return 'untrusted';
  return `${normalizeCoordComponent(city.coords.lat)},${normalizeCoordComponent(city.coords.lng)}`;
}

/**
 * Resolve a destination by id with fail-closed identity rules:
 * same id + same name + same center → unique;
 * same id with conflicting names or discordant centers → conflict;
 * none → missing.
 */
function resolveUniqueUsableCityById(
  manifest: readonly CitySummary[],
  cityId: string,
): ResolveCityByIdResult {
  if (typeof cityId !== 'string' || cityId.length === 0 || cityId !== cityId.trim()) {
    return { kind: 'missing' };
  }
  const matches = manifest.filter(
    (c): c is UsableManifestCity => isUsableManifestCity(c) && c.id === cityId,
  );
  if (matches.length === 0) return { kind: 'missing' };

  const canonicalName = matches[0].name.trim().toLowerCase();
  const canonicalCenter = cityCenterIdentityKey(matches[0]);
  for (let i = 1; i < matches.length; i++) {
    if (
      matches[i].name.trim().toLowerCase() !== canonicalName ||
      cityCenterIdentityKey(matches[i]) !== canonicalCenter
    ) {
      return { kind: 'conflict' };
    }
  }
  return { kind: 'unique', city: matches[0] };
}

interface UseAiGenerationProps {
  onClose: () => void;
}

export const useAiGeneration = ({ onClose }: UseAiGenerationProps) => {
  const { city: citySlug } = useParams<{ city: string }>();
  const { aiSession, updateAiSession, resetAiSession } = useAiPlanner();
  const { setItinerary, clearItinerary } = useItinerary();
  const { user } = useUser();

  // STATE
  const [loading, setLoading] = useState(false);
  const [manifest, setManifest] = useState<CitySummary[]>([]);
  const [manifestReady, setManifestReady] = useState(false);
  const [candidatePoisCache, setCandidatePoisCache] = useState<PointOfInterest[]>([]);

  // UI FLAGS
  const [showValidationAlert, setShowValidationAlert] = useState(false);
  const [showQuotaAlert, setShowQuotaAlert] = useState(false);
  const [quotaLimit, setQuotaLimit] = useState(0);
  const [errorModal, setErrorModal] = useState<{ title: string; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // REFS
  const prevCitySlugRef = useRef<string | undefined>(citySlug);
  const mountedRef = useRef(true);
  const abortControllerRef = useRef<AbortController | null>(null);
  /** Bumped on cancel / new generate so stale async completions cannot write state. */
  const generationEpochRef = useRef(0);

  const cancelGeneration = useCallback(() => {
    if (abortControllerRef.current) {
      console.log("[AI Planner] Cancellazione richiesta dall'utente.");
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    generationEpochRef.current += 1;
    setLoading(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setManifestReady(false);
    getFullManifestAsync()
      .then((data) => {
        if (!cancelled) {
          setManifest(data);
          setManifestReady(true);
        }
      })
      .catch((err: unknown) => {
        console.error('[AI Planner] Caricamento manifest città fallito:', err);
        if (!cancelled) {
          setManifest([]);
          setManifestReady(true);
          setError(
            'Impossibile caricare l’elenco città. Riprova più tardi: senza manifest non è possibile pianificare.',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (citySlug !== prevCitySlugRef.current) {
      console.log(
        `[AIContextReset] City change detected: ${prevCitySlugRef.current} -> ${citySlug}. Resetting session.`,
      );
      if (loading) {
        cancelGeneration();
      }
      resetAiSession();
      setCandidatePoisCache([]);
      prevCitySlugRef.current = citySlug;
    }
  }, [citySlug, loading, cancelGeneration, resetAiSession]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      generationEpochRef.current += 1;
    };
  }, []);

  const generatePlan = async () => {
    if (loading) return;

    if (
      !aiSession.destinationCityId?.trim() ||
      !aiSession.destination?.trim() ||
      !aiSession.startDate ||
      !aiSession.endDate ||
      !Number.isInteger(aiSession.daysCount) ||
      aiSession.daysCount < MIN_TRIP_DAYS
    ) {
      setShowQuotaAlert(false);
      setErrorModal(null);
      setShowValidationAlert(true);
      return;
    }

    const scheduleError = tripScheduleError(
      aiSession.startDate,
      aiSession.endDate,
      aiSession.daysCount,
    );
    if (scheduleError) {
      setShowValidationAlert(false);
      setShowQuotaAlert(false);
      setErrorModal(null);
      setError(scheduleError);
      return;
    }

    if (!manifestReady) {
      setShowValidationAlert(false);
      setShowQuotaAlert(false);
      setErrorModal(null);
      setError('Elenco città ancora in caricamento. Attendi il completamento e riprova.');
      return;
    }

    const runtimeStatus = getAiRuntimeStatus({
      userRole: user?.role ?? null,
      isAuthenticated: Boolean(user && user.role !== 'guest'),
    });
    if (!runtimeStatus.available) {
      setShowValidationAlert(false);
      setShowQuotaAlert(false);
      setError(null);
      setErrorModal({
        title:
          runtimeStatus.title ||
          (runtimeStatus.reason === 'EMERGENCY_STOP' ? 'Servizi AI sospesi' : 'Manutenzione AI'),
        message: runtimeStatus.message || 'I servizi AI non sono disponibili al momento.',
      });
      return;
    }

    abortControllerRef.current?.abort();
    abortControllerRef.current = new AbortController();
    const signal = abortControllerRef.current.signal;
    const generationEpoch = generationEpochRef.current + 1;
    generationEpochRef.current = generationEpoch;

    const isCurrentGeneration = () =>
      generationEpochRef.current === generationEpoch && !signal.aborted && mountedRef.current;

    // Nuova generazione: invalida subito piano+cache così un fallimento non lascia
    // un piano precedente applicabile con cache vuota/incoerente.
    setError(null);
    setShowValidationAlert(false);
    setShowQuotaAlert(false);
    setErrorModal(null);
    setCandidatePoisCache([]);
    updateAiSession({ generatedPlan: null });

    try {
      const selectedCityId = aiSession.destinationCityId.trim();
      const cityById = resolveUniqueUsableCityById(manifest, selectedCityId);
      if (cityById.kind === 'missing') {
        if (isCurrentGeneration()) {
          setError(
            `La destinazione selezionata non è più disponibile nel manifest di Touring Diary. Seleziona di nuovo una città dai suggerimenti.`,
          );
        }
        return;
      }
      if (cityById.kind === 'conflict') {
        if (isCurrentGeneration()) {
          setError(
            `La destinazione selezionata risulta inconsistente nel manifest (stesso ID con nomi o coordinate di centro discordanti). Seleziona di nuovo una città dai suggerimenti.`,
          );
        }
        return;
      }
      const matchedCityRaw = cityById.city;
      const destinationLabel = matchedCityRaw.name;
      if (!isCityWithTrustedCenter(matchedCityRaw)) {
        if (isCurrentGeneration()) {
          setError(
            `La città "${destinationLabel}" non ha coordinate di centro attendibili: impossibile selezionare le città vicine.`,
          );
        }
        return;
      }
      const matchedCity = matchedCityRaw;

      if (!isCurrentGeneration()) return;
      setLoading(true);

      if (!isCurrentGeneration()) throw new DOMException('Aborted', 'AbortError');

      // Preliminare: centri città entro maxKm (non distanza POI↔POI). Senza raggio urbano nei
      // dati disponibili non è possibile includere città con centro > maxKm ma POI interni al
      // raggio; la validazione finale delle tratte resta obbligatoria in aiPlanner.
      const maxKm =
        Number.isFinite(aiSession.globalMaxDistance) && aiSession.globalMaxDistance > 0
          ? aiSession.globalMaxDistance
          : DEFAULT_PLANNER_MAX_KM;

      // Fail-closed: only uniquely resolved city identities (no ambiguous duplicate ids).
      const targetCityIds: string[] = [];
      const consideredIds = new Set<string>();
      for (const entry of manifest) {
        if (!isUsableManifestCity(entry) || consideredIds.has(entry.id)) continue;
        consideredIds.add(entry.id);
        const resolved = resolveUniqueUsableCityById(manifest, entry.id);
        if (resolved.kind !== 'unique') continue;
        const city = resolved.city;
        if (city.id === matchedCity.id) {
          targetCityIds.push(city.id);
          continue;
        }
        if (!isCityWithTrustedCenter(city)) continue;
        const dist = calculateDistance(
          matchedCity.coords.lat,
          matchedCity.coords.lng,
          city.coords.lat,
          city.coords.lng,
        );
        if (Number.isFinite(dist) && dist <= maxKm) targetCityIds.push(city.id);
      }

      const allCandidatePois = await getPoisByCityIds(targetCityIds);

      if (!isCurrentGeneration()) throw new DOMException('Aborted', 'AbortError');

      if (allCandidatePois.length === 0) {
        throw new Error(
          `Nessun POI nel database per ${destinationLabel} e le città vicine (selezione preliminare sui centri città entro ${maxKm} km, non sulla distanza tra POI). Il limite di ${maxKm} km tra tappe consecutive resta obbligatorio in validazione.`,
        );
      }

      const cityCenterLabel = `Centro di ${matchedCity.name}`;
      const cityCenterAnchor = {
        label: cityCenterLabel,
        lat: matchedCity.coords.lat,
        lng: matchedCity.coords.lng,
      };

      let calculatedStart = aiSession.startLocation;
      let calculatedEnd = aiSession.endLocation;

      if (!calculatedStart?.trim() || !calculatedEnd?.trim()) {
        const accommodations = allCandidatePois
          .filter((p) => {
            if (p == null || typeof p !== 'object') return false;
            return (
              p.category === 'hotel' &&
              typeof p.name === 'string' &&
              p.name.trim().length > 0 &&
              hasTrustedGeoCoords(p.coords?.lat, p.coords?.lng)
            );
          })
          .sort((a, b) => {
            if (a.tier === 'gold' && b.tier !== 'gold') return -1;
            if (b.tier === 'gold' && a.tier !== 'gold') return 1;
            return a.name.localeCompare(b.name, 'it');
          });

        const topHotel = accommodations[0];
        const fallbackLabel = topHotel ? topHotel.name : cityCenterLabel;
        if (!calculatedStart?.trim()) calculatedStart = fallbackLabel;
        if (!calculatedEnd?.trim()) calculatedEnd = fallbackLabel;
      }

      const stylesForConfig = aiSession.styles.length > 0 ? aiSession.styles : [aiSession.style];
      // Fail-closed before .trim() on logistics fields (same rules as generateItineraryPlan).
      assertPlannerGenerationConfig(aiSession.daysCount, {
        dailyLogistics: aiSession.dailyLogistics,
        startLocation: calculatedStart,
        endLocation: calculatedEnd,
        bufferMinutes: aiSession.bufferMinutes,
        globalMaxDistance: maxKm,
        styles: stylesForConfig,
        startTime: aiSession.startTime,
        endTime: aiSession.endTime,
        geoAnchors: [cityCenterAnchor],
      });

      const enforcedLogistics = aiSession.dailyLogistics.map((log) => ({
        ...log,
        start: !log.start || log.start.trim() === '' ? calculatedStart : log.start,
        end: !log.end || log.end.trim() === '' ? calculatedEnd : log.end,
      }));

      if (enforcedLogistics.length === 0) {
        for (let i = 0; i < aiSession.daysCount; i++) {
          enforcedLogistics.push({
            dayIndex: i,
            start: calculatedStart,
            end: calculatedEnd,
            startTime: aiSession.startTime,
            endTime: aiSession.endTime,
          });
        }
      }

      if (!isCurrentGeneration()) throw new DOMException('Aborted', 'AbortError');

      const tPoiSelect0 = performance.now();
      const usableCandidatePois = allCandidatePois.filter((p): p is PointOfInterest =>
        isUsableCandidatePoi(p),
      );
      if (usableCandidatePois.length === 0) {
        throw new Error(
          `Nessun POI utilizzabile per ${destinationLabel} e le città vicine (selezione preliminare sui centri città entro ${maxKm} km). I record trovati non sono idonei alla generazione; il limite di ${maxKm} km tra tappe consecutive resta obbligatorio in validazione.`,
        );
      }
      const poisForAi = usableCandidatePois.flatMap((p) => {
        const coords = p.coords;
        const hasCoords = !!coords && hasTrustedGeoCoords(coords.lat, coords.lng);
        const tourismInterest = asTourismInterest(p.tourismInterest);
        const openingHours = describeOpeningHours(p.openingHours ?? null);
        const rating = usablePoiRating(p.rating);
        return [
          {
            id: p.id,
            name: p.name.replace(/["\\]/g, ''),
            category: p.category,
            ...(typeof p.subCategory === 'string' ? { subCategory: p.subCategory } : {}),
            ...(rating !== undefined ? { rating } : {}),
            ...(tourismInterest ? { tourismInterest } : {}),
            ...(openingHours
              ? {
                  openingHoursSummary: openingHours.summary,
                  openingHoursIsEstimated: openingHours.isEstimated,
                }
              : {}),
            ...(hasCoords
              ? {
                  lat: Number(coords.lat.toFixed(4)),
                  lng: Number(coords.lng.toFixed(4)),
                }
              : {}),
          },
        ];
      });

      const poiSelectMs = Math.round(performance.now() - tPoiSelect0);
      const tGen0 = performance.now();
      // AbortSignal: interrompe la gestione client (timeout/reject). Non garantisce
      // l'interruzione HTTP verso Gemini (gateway fuori perimetro). Nessun update sessione se abortito.
      // Keep session destination aligned with the verified manifest label (id already selected).
      if (isCurrentGeneration() && aiSession.destination !== destinationLabel) {
        updateAiSession({
          destination: destinationLabel,
          destinationCityId: selectedCityId,
        });
      }

      const generatedPlan = await generateItineraryPlan(
        aiSession.daysCount,
        aiSession.preferences,
        destinationLabel,
        poisForAi,
        {
          dailyLogistics: enforcedLogistics,
          startLocation: calculatedStart,
          endLocation: calculatedEnd,
          bufferMinutes: aiSession.bufferMinutes,
          globalMaxDistance: maxKm,
          styles: aiSession.styles.length > 0 ? aiSession.styles : [aiSession.style],
          startTime: aiSession.startTime,
          endTime: aiSession.endTime,
          geoAnchors: [cityCenterAnchor],
        },
        signal,
      );
      console.info('[MagicPlanner timing]', {
        phase: 'useAiGeneration',
        poiSelectMs,
        generateItineraryPlanMs: Math.round(performance.now() - tGen0),
        candidatePois: allCandidatePois.length,
        poisForAi: poisForAi.length,
      });

      if (!isCurrentGeneration()) throw new DOMException('Aborted', 'AbortError');

      if (!generatedPlan || generatedPlan.length === 0) {
        throw new Error("L'AI non ha generato nessuna tappa valida.");
      }

      // Cache e piano aggiornati insieme solo a successo; cache = stessi POI validi del prompt.
      if (!isCurrentGeneration()) return;
      setCandidatePoisCache(usableCandidatePois);
      updateAiSession({
        generatedPlan,
        startLocation: calculatedStart,
        endLocation: calculatedEnd,
        dailyLogistics: enforcedLogistics,
      });
    } catch (e: unknown) {
      const errName = e instanceof Error ? e.name : undefined;
      const errMsg = e instanceof Error ? e.message : String(e);
      if (errName === 'AbortError' || errMsg === 'Aborted' || errMsg === 'Canceled') {
        console.debug(
          '[AI Planner] Gestione client interrotta (AbortSignal). La richiesta remota può non essere stata cancellata.',
        );
        return;
      }

      if (!isCurrentGeneration()) return;

      console.error('AI Gen Error:', e);

      if (isAiEdgeError(e)) {
        if (e.code === 'RATE_LIMIT') {
          if (user?.id) {
            try {
              const limits = await getUserAiLimits(user.id);
              if (isCurrentGeneration() && limits && Number.isFinite(limits.soft_daily_limit)) {
                setQuotaLimit(limits.soft_daily_limit);
              }
            } catch (limitErr) {
              console.error('[AI Planner] Impossibile leggere soft_daily_limit:', limitErr);
            }
          }
          if (isCurrentGeneration()) {
            setShowValidationAlert(false);
            setErrorModal(null);
            setShowQuotaAlert(true);
          }
          return;
        }
        if (isCurrentGeneration()) {
          setShowValidationAlert(false);
          setShowQuotaAlert(false);
          setErrorModal({
            title: aiErrorModalTitle(e),
            message: e instanceof Error ? e.message : String(e),
          });
        }
        return;
      }

      if (isCurrentGeneration()) {
        setShowValidationAlert(false);
        setShowQuotaAlert(false);
        setErrorModal({
          title: 'Errore Generazione',
          message: aiErrorUserMessage(e, 'Errore tecnico del server AI.'),
        });
      }
    } finally {
      if (isCurrentGeneration()) {
        setLoading(false);
      }
    }
  };

  const applyPlanToItinerary = () => {
    const plan = aiSession.generatedPlan;
    if (!Array.isArray(plan) || plan.length === 0) {
      setErrorModal({
        title: 'Piano non applicabile',
        message: 'Nessuna tappa da applicare. Genera un piano valido prima di continuare.',
      });
      return;
    }

    const rawDestinationCityId = aiSession.destinationCityId;
    if (
      typeof rawDestinationCityId !== 'string' ||
      rawDestinationCityId.length === 0 ||
      rawDestinationCityId !== rawDestinationCityId.trim()
    ) {
      setErrorModal({
        title: 'Piano non applicabile',
        message:
          'Destinazione senza ID città valido. Seleziona di nuovo una città dai suggerimenti, poi rigenera il piano.',
      });
      return;
    }
    const selectedCityId = rawDestinationCityId;
    const cityById = resolveUniqueUsableCityById(manifest, selectedCityId);
    if (cityById.kind === 'missing') {
      setErrorModal({
        title: 'Piano non applicabile',
        message:
          'La destinazione selezionata non è più presente nel manifest. Seleziona di nuovo una città dai suggerimenti, poi rigenera.',
      });
      return;
    }
    if (cityById.kind === 'conflict') {
      setErrorModal({
        title: 'Piano non applicabile',
        message:
          'La destinazione selezionata risulta inconsistente nel manifest (stesso ID con nomi o coordinate di centro discordanti). Seleziona di nuovo una città dai suggerimenti, poi rigenera.',
      });
      return;
    }
    const matchedDestination = cityById.city;

    const destinationName = aiSession.destination.trim().toLowerCase();
    if (!destinationName || matchedDestination.name.trim().toLowerCase() !== destinationName) {
      setErrorModal({
        title: 'Piano non applicabile',
        message:
          'Nome destinazione e ID città non sono allineati. Seleziona di nuovo la città dai suggerimenti, poi rigenera.',
      });
      return;
    }

    const destinationCityId = selectedCityId;

    const scheduleError = tripScheduleError(
      aiSession.startDate,
      aiSession.endDate,
      aiSession.daysCount,
    );
    if (scheduleError) {
      setErrorModal({
        title: 'Piano non applicabile',
        message: `${scheduleError} Rigenera il piano.`,
      });
      return;
    }

    const tripDays = aiSession.daysCount;

    // Single pre-validation pass: no clearItinerary/setItinerary until every stop is usable.
    for (const item of plan) {
      if (item == null || typeof item !== 'object' || Array.isArray(item)) {
        setErrorModal({
          title: 'Piano non applicabile',
          message:
            'Il piano contiene tappe malformate (valori nulli o non oggetto). Rigenera il piano.',
        });
        return;
      }

      if (!Number.isInteger(item.dayIndex) || item.dayIndex < 0 || item.dayIndex >= tripDays) {
        setErrorModal({
          title: 'Piano non applicabile',
          message: `dayIndex non valido (${String(item.dayIndex)}, attesi 0..${tripDays - 1}). Rigenera il piano.`,
        });
        return;
      }
      if (!isPlannerHhMm(item.time)) {
        setErrorModal({
          title: 'Piano non applicabile',
          message: `Orario tappa non valido (atteso HH:MM): "${String(item.time)}". Rigenera il piano.`,
        });
        return;
      }
      if (parseVisitDurationMinutes(item.visitDuration) == null) {
        setErrorModal({
          title: 'Piano non applicabile',
          message: `Durata visita non utilizzabile: "${String(item.visitDuration ?? '')}". Rigenera il piano.`,
        });
        return;
      }
      if (usablePlannerActivityName(item.activityName) == null) {
        setErrorModal({
          title: 'Piano non applicabile',
          message:
            'Nome tappa non utilizzabile (vuoto, soli spazi o solo prefisso partenza/rientro). Rigenera il piano.',
        });
        return;
      }
      if (!isDomainPoiCategory(item.category)) {
        setErrorModal({
          title: 'Piano non applicabile',
          message: `Categoria tappa non ammessa: "${String(item.category)}". Rigenera il piano.`,
        });
        return;
      }

      if (classifyOptionalTextField(item.description).status === 'invalid_type') {
        setErrorModal({
          title: 'Piano non applicabile',
          message: 'description della tappa non è una stringa valida. Rigenera il piano.',
        });
        return;
      }
      if (classifyOptionalTextField(item.address).status === 'invalid_type') {
        setErrorModal({
          title: 'Piano non applicabile',
          message: 'address della tappa non è una stringa valida. Rigenera il piano.',
        });
        return;
      }

      // lat/lng: both absent OK; both finite numbers OK; incomplete or wrong types → reject.
      const coordsPair = classifyOptionalLatLngPair(item.lat, item.lng);
      if (coordsPair.status === 'incomplete') {
        setErrorModal({
          title: 'Piano non applicabile',
          message:
            'Coordinate tappa incomplete: lat e lng devono essere presenti insieme. Rigenera il piano.',
        });
        return;
      }
      if (coordsPair.status === 'invalid_type') {
        setErrorModal({
          title: 'Piano non applicabile',
          message:
            'Coordinate tappa non valide (lat/lng devono essere numeri finiti). Rigenera il piano.',
        });
        return;
      }

      const matched = classifyMatchedPoiId(item.matchedPoiId);
      if (matched.status === 'invalid_type') {
        setErrorModal({
          title: 'Piano non applicabile',
          message:
            'matchedPoiId di tipo non valido (attesa stringa, oppure assente/vuoto per tappa personalizzata). Rigenera il piano.',
        });
        return;
      }
      if (matched.status === 'matched') {
        if (candidatePoisCache.length === 0) {
          setErrorModal({
            title: 'Piano non applicabile',
            message:
              'La cache POI della generazione corrente è assente o obsoleta. Rigenera il piano prima di applicarlo.',
          });
          return;
        }
        const lookup = lookupUsableCachedPoiById<PointOfInterest>(candidatePoisCache, matched.id);
        if (lookup.kind === 'none') {
          setErrorModal({
            title: 'Piano non applicabile',
            message:
              'I riferimenti POI del piano non corrispondono alla cache corrente. Rigenera il piano prima di applicarlo.',
          });
          return;
        }
        if (lookup.kind === 'ambiguous') {
          setErrorModal({
            title: 'Piano non applicabile',
            message:
              'La cache POI della generazione corrente contiene ID duplicati ambigui. Rigenera il piano prima di applicarlo.',
          });
          return;
        }
        // Identity must still match the requested matchedPoiId (no arbitrary cache pick).
        if (lookup.poi.id !== matched.id) {
          setErrorModal({
            title: 'Piano non applicabile',
            message:
              'Il POI in cache non corrisponde al matchedPoiId della tappa. Rigenera il piano.',
          });
          return;
        }
        if (resolveTrustedPoiCityIdFromManifest(lookup.poi.cityId, manifest) == null) {
          setErrorModal({
            title: 'Piano non applicabile',
            message: `Il POI "${lookup.poi.name}" non ha un cityId valido presente nel manifest. Rigenera il piano.`,
          });
          return;
        }
        if (!isDomainPoiCategory(lookup.poi.category)) {
          setErrorModal({
            title: 'Piano non applicabile',
            message: `Il POI "${lookup.poi.name}" ha una categoria non ammessa nella cache. Rigenera il piano.`,
          });
          return;
        }
      }
    }

    // Construction: values already accepted in pre-validation (fail-closed if invariants break).
    const newItems: ItineraryItem[] = [];
    for (const item of plan) {
      const matched = classifyMatchedPoiId(item.matchedPoiId);
      if (matched.status !== 'custom' && matched.status !== 'matched') {
        setErrorModal({
          title: 'Piano non applicabile',
          message:
            'matchedPoiId di tipo non valido (attesa stringa, oppure assente/vuoto per tappa personalizzata). Rigenera il piano.',
        });
        return;
      }
      const cleanName = usablePlannerActivityName(item.activityName);
      const coordsPair = classifyOptionalLatLngPair(item.lat, item.lng);
      const trustedAiCoords =
        coordsPair.status === 'ok' && hasTrustedGeoCoords(coordsPair.lat, coordsPair.lng)
          ? { lat: coordsPair.lat, lng: coordsPair.lng }
          : undefined;
      const stopId = crypto.randomUUID();
      const descriptionField = classifyOptionalTextField(item.description);
      const addressField = classifyOptionalTextField(item.address);
      const notesText = descriptionField.status === 'ok' ? descriptionField.value : undefined;
      const addressText = addressField.status === 'ok' ? addressField.value : undefined;

      if (matched.status === 'matched') {
        const lookup = lookupUsableCachedPoiById<PointOfInterest>(candidatePoisCache, matched.id);
        if (lookup.kind !== 'unique' || lookup.poi.id !== matched.id) {
          setErrorModal({
            title: 'Piano non applicabile',
            message:
              lookup.kind === 'ambiguous'
                ? 'La cache POI della generazione corrente contiene ID duplicati ambigui. Rigenera il piano prima di applicarlo.'
                : 'I riferimenti POI del piano non corrispondono alla cache corrente. Rigenera il piano prima di applicarlo.',
          });
          return;
        }
        const realPoi = lookup.poi;
        const poiCityId = resolveTrustedPoiCityIdFromManifest(realPoi.cityId, manifest);
        if (!poiCityId) {
          setErrorModal({
            title: 'Piano non applicabile',
            message: `Il POI "${realPoi.name}" non ha un cityId valido presente nel manifest. Rigenera il piano.`,
          });
          return;
        }
        if (!isDomainPoiCategory(realPoi.category)) {
          setErrorModal({
            title: 'Piano non applicabile',
            message: `Il POI "${realPoi.name}" ha una categoria non ammessa nella cache. Rigenera il piano.`,
          });
          return;
        }
        // Real matched POI: copy only runtime-trusted fields. Hotel icon from real category only.
        // visitDuration: planned AI duration (validated), not the catalog default.
        const isHotelPoi = realPoi.category === 'hotel';
        const trusted = extractTrustedRealPoiCopy(realPoi);
        newItems.push({
          id: stopId,
          cityId: poiCityId,
          poi: {
            id: realPoi.id,
            name: realPoi.name,
            category: realPoi.category,
            description: trusted.description,
            ...(trusted.imageUrl !== undefined ? { imageUrl: trusted.imageUrl } : {}),
            ...(trusted.rating !== undefined ? { rating: trusted.rating } : {}),
            ...(trusted.votes !== undefined ? { votes: trusted.votes } : {}),
            ...(trusted.coords !== undefined ? { coords: trusted.coords } : {}),
            ...(trusted.address !== undefined ? { address: trusted.address } : {}),
            visitDuration: item.visitDuration,
            cityId: poiCityId,
          },
          dayIndex: item.dayIndex,
          timeSlotStr: item.time,
          ...(notesText !== undefined ? { notes: notesText } : {}),
          isCustom: false,
          customIcon: isHotelPoi ? 'bed' : undefined,
        });
        continue;
      }

      if (!cleanName || !isDomainPoiCategory(item.category)) {
        setErrorModal({
          title: 'Piano non applicabile',
          message:
            'Dati tappa personalizzata non validi dopo la prevalidazione. Rigenera il piano.',
        });
        return;
      }

      newItems.push({
        id: stopId,
        cityId: destinationCityId,
        poi: {
          id: crypto.randomUUID(),
          name: cleanName,
          category: item.category,
          description: cleanName,
          ...(addressText !== undefined ? { address: addressText } : {}),
          visitDuration: item.visitDuration,
          cityId: destinationCityId,
          ...(trustedAiCoords !== undefined ? { coords: trustedAiCoords } : {}),
        },
        dayIndex: item.dayIndex,
        timeSlotStr: item.time,
        ...(notesText !== undefined ? { notes: notesText } : {}),
        isCustom: true,
        customIcon: item.category === 'hotel' ? 'bed' : undefined,
      });
    }

    clearItinerary();

    setItinerary({
      id: crypto.randomUUID(),
      name: `Tour a ${aiSession.destination}`,
      startDate: aiSession.startDate,
      endDate: aiSession.endDate,
      items: newItems,
      createdAt: Date.now(),
      dayStyles: {},
      roadbook: [],
    });

    onClose();
  };

  return {
    loading,
    error,
    showValidationAlert,
    setShowValidationAlert,
    showQuotaAlert,
    setShowQuotaAlert,
    quotaLimit,
    errorModal,
    setErrorModal,
    generatePlan,
    applyPlanToItinerary,
    cancelGeneration,
  };
};
