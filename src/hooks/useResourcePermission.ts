import { useLayoutEffect, useRef, useState } from 'react';
import type { ResolvedResourcePermission, SharedResourceKind } from '@/domain/collaboration';
import { resolveResourcePermission } from '@/services/collaboration';

export interface UseResourcePermissionResult {
  permission: ResolvedResourcePermission | null;
  isLoading: boolean;
  /** La risoluzione è fallita: il permesso non è verificato. */
  hasError: boolean;
}

interface PermissionState {
  /** Identifica la singola richiesta, non solo la risorsa. */
  serial: number;
  key: string;
  permission: ResolvedResourcePermission | null;
  isLoading: boolean;
  hasError: boolean;
}

const idlePermission: PermissionState = {
  serial: 0,
  key: '',
  permission: null,
  isLoading: false,
  hasError: false,
};

export function useResourcePermission(
  kind: SharedResourceKind | null | undefined,
  resourceId: string | null | undefined,
  userId: string | null | undefined,
): UseResourcePermissionResult {
  const requestKey = kind && resourceId && userId ? `${kind}\0${resourceId}\0${userId}` : '';
  const requestSerial = useRef(0);
  const [state, setState] = useState<PermissionState>(idlePermission);

  useLayoutEffect(() => {
    const serial = requestSerial.current + 1;
    requestSerial.current = serial;

    if (!requestKey || !kind || !resourceId || !userId) {
      setState((current) =>
        current.serial === serial && current.key === ''
          ? current
          : { serial, key: '', permission: null, isLoading: false, hasError: false },
      );
      return;
    }

    let active = true;
    setState({ serial, key: requestKey, permission: null, isLoading: true, hasError: false });

    resolveResourcePermission(userId, kind, resourceId)
      .then((resolved) => {
        if (!active || requestSerial.current !== serial) return;
        setState({
          serial,
          key: requestKey,
          permission: resolved,
          isLoading: false,
          hasError: false,
        });
      })
      .catch(() => {
        if (!active || requestSerial.current !== serial) return;
        setState({ serial, key: requestKey, permission: null, isLoading: false, hasError: true });
      });

    return () => {
      active = false;
    };
  }, [requestKey, kind, resourceId, userId]);

  if (state.serial !== requestSerial.current || state.key !== requestKey) {
    return {
      permission: null,
      isLoading: requestKey.length > 0,
      hasError: false,
    };
  }

  return {
    permission: state.permission,
    isLoading: state.isLoading,
    hasError: state.hasError,
  };
}
