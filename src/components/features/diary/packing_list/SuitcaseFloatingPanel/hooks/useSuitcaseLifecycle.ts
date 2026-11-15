import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useUser } from '@/context/UserContext';
import { fetchLinkedSuitcaseIdsAsync } from '@/services/suitcaseService';
import type { SuitcasePanelViewMode } from '../types/panelViewMode';
import type { SuitcaseSourceTab } from '../types/sourceTab';
import type { SuitcasePanelAccount } from '../types/suitcasePanelAccount';

const copyLinkedSuitcaseIds = (received: unknown): string[] | null => {
  if (!Array.isArray(received)) return null;
  const ids: string[] = [];
  for (let index = 0; index < received.length; index += 1) {
    if (!Object.hasOwn(received, index)) return null;
    const entry: unknown = received[index];
    if (typeof entry !== 'string') return null;
    ids.push(entry);
  }
  return ids;
};

export type LinkedIdsRead = { status: 'ready'; ids: string[] } | { status: 'unavailable' };

interface LifecycleProps {
  itineraryId: string | null;
  activeTabId: string | null;
  setActiveTabId: (id: string | null) => void;
  viewMode: SuitcasePanelViewMode;
  setViewMode: (v: SuitcasePanelViewMode) => void;
  sourceTab: SuitcaseSourceTab;
  setSourceTab: (t: SuitcaseSourceTab) => void;
  setSelectedItemName: (n: string | null) => void;
}

export const useSuitcaseLifecycle = ({ itineraryId }: LifecycleProps) => {
  const { user: appUser } = useUser();
  const currentUser = useMemo<SuitcasePanelAccount | null>(() => {
    if (appUser.role === 'guest') return null;
    return { id: appUser.id };
  }, [appUser.id, appUser.role]);

  const propItineraryId = itineraryId ?? null;
  const [linkedSuitcaseIds, setLinkedSuitcaseIds] = useState<string[] | null>(
    propItineraryId ? null : [],
  );
  const requestSerialRef = useRef(0);
  const propItineraryIdRef = useRef(propItineraryId);

  useLayoutEffect(() => {
    const previousId = propItineraryIdRef.current;
    propItineraryIdRef.current = propItineraryId;
    if (previousId === propItineraryId) return;
    requestSerialRef.current += 1;
    setLinkedSuitcaseIds(propItineraryId ? null : []);
  }, [propItineraryId]);

  const fetchLinkedIds = useCallback(
    async (overrideItineraryId?: string): Promise<LinkedIdsRead> => {
      const activeId = propItineraryIdRef.current;
      if (overrideItineraryId !== undefined && overrideItineraryId !== activeId) {
        return { status: 'unavailable' };
      }
      const id = activeId;
      const requestSerial = ++requestSerialRef.current;
      if (!id) {
        if (requestSerial !== requestSerialRef.current) return { status: 'unavailable' };
        setLinkedSuitcaseIds([]);
        return { status: 'ready', ids: [] };
      }

      try {
        const received = await fetchLinkedSuitcaseIdsAsync(id);
        const ids = copyLinkedSuitcaseIds(received);
        if (requestSerial !== requestSerialRef.current || id !== propItineraryIdRef.current) {
          return { status: 'unavailable' };
        }
        if (!ids) return { status: 'unavailable' };
        setLinkedSuitcaseIds(ids);
        return { status: 'ready', ids };
      } catch (e) {
        console.error('Error fetching linked ids:', e);
        return { status: 'unavailable' };
      }
    },
    [],
  );

  // Linked ids: caricamento iniziale e refresh su cambio itineraryId (via fetchLinkedIds).
  useEffect(() => {
    void fetchLinkedIds(propItineraryId ?? undefined);
  }, [fetchLinkedIds, propItineraryId]);

  // Il filtraggio e la selezione dei tab sono ora delegati a useSuitcasePanelData
  // per garantire un'unica sorgente di verità e prevenire render loop.

  return { currentUser, linkedSuitcaseIds, fetchLinkedIds };
};
