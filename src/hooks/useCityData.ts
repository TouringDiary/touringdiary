import { useCallback, useEffect, useRef, useState } from 'react';
import { CityCatalogUnavailableError, getCityDetails } from '../services/city/cityReadService';
import type { CityDetails } from '../types/index';

export const useCityData = (cityId: string | null) => {
  const [city, setCity] = useState<CityDetails | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const requestGenerationRef = useRef(0);

  // Funzione di caricamento isolata per poterla richiamare
  const load = useCallback(async () => {
    const generation = ++requestGenerationRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    if (!cityId) {
      setCity(null);
      setLoading(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setError(null);

    try {
      const data = await getCityDetails(cityId, controller.signal, { peopleAudience: 'public' });
      if (generation !== requestGenerationRef.current) return;
      setCity(data);
      if (!data) {
        setError('Dati città non disponibili.');
      }
    } catch (err: unknown) {
      if (generation !== requestGenerationRef.current) return;
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      if (err instanceof CityCatalogUnavailableError) {
        setCity(null);
        setError(err.message);
        return;
      }
      console.error(err);
      setError('Errore durante il caricamento dei dati.');
    } finally {
      if (
        abortControllerRef.current === controller &&
        generation === requestGenerationRef.current
      ) {
        setLoading(false);
      }
    }
  }, [cityId]);

  useEffect(() => {
    // Esegue il load iniziale
    load();

    // LISTENER PER REFRESH GLOBALE
    const handleGlobalRefresh = (e: CustomEvent) => {
      if (!e.detail?.cityId || e.detail?.cityId === cityId) {
        load();
      }
    };

    window.addEventListener('refresh-city-data', handleGlobalRefresh as EventListener);

    return () => {
      // Cleanup: annulla la fetch in corso allo smontaggio
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      window.removeEventListener('refresh-city-data', handleGlobalRefresh as EventListener);
    };
  }, [load, cityId]);

  return { city, loading, error, refresh: load };
};
