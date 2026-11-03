import { useEffect, useState } from 'react';
import { CITY_NOT_PUBLIC_CODE } from '@/constants/cityCatalogUnavailable';
import { getOptionalAccessToken } from '@/services/auth/authIdentity';

interface UnpublishedCityGate {
  checking: boolean;
  blocked: boolean;
  adminCityId: string | null;
}

const IDLE: UnpublishedCityGate = { checking: false, blocked: false, adminCityId: null };

/**
 * Slug assente dal manifest pubblico: chiede solo se la città esiste e se è pubblica.
 * Non riceve il catalogo.
 */
export function useUnpublishedCityGate(
  citySlug: string | null,
  activeCityId: string | null,
  isLoadingManifest: boolean,
): UnpublishedCityGate {
  const [state, setState] = useState<UnpublishedCityGate>(IDLE);

  useEffect(() => {
    if (!citySlug || activeCityId || isLoadingManifest) {
      setState(IDLE);
      return;
    }

    const controller = new AbortController();
    setState({ checking: true, blocked: false, adminCityId: null });

    const run = async () => {
      try {
        const token = await getOptionalAccessToken();
        const response = await fetch(
          `${import.meta.env.VITE_API_URL}/api/city/by-slug/${encodeURIComponent(citySlug)}`,
          {
            signal: controller.signal,
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          },
        );
        const body = (await response.json().catch(() => null)) as {
          code?: string;
          id?: string;
          adminVisible?: boolean;
        } | null;
        if (controller.signal.aborted) return;
        if (body?.code === CITY_NOT_PUBLIC_CODE) {
          setState({ checking: false, blocked: true, adminCityId: null });
          return;
        }
        if (response.ok && body?.adminVisible && body.id) {
          setState({ checking: false, blocked: false, adminCityId: body.id });
          return;
        }
        setState(IDLE);
      } catch {
        if (!controller.signal.aborted) setState(IDLE);
      }
    };

    void run();
    return () => controller.abort();
  }, [citySlug, activeCityId, isLoadingManifest]);

  return state;
}
