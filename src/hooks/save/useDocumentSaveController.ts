import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DocumentSavePhase, PersistResult } from '@/domain/save/documentSaveTypes';
import { snapshotsEqual } from '@/domain/save/documentSnapshot';
import { getStorageItem, setStorageItem } from '@/services/storageService';

const DEFAULT_DEBOUNCE_MS = 2500;
const DEFAULT_SAFETY_MS = 60_000;

type SaveRequestOptions = {
  name?: string;
  asCopy?: boolean;
  force?: boolean;
};

type SaveJob = {
  options: SaveRequestOptions;
  shouldEnableAutosaveAfter: boolean;
  waiters: Array<(id: string | null) => void>;
  settled: boolean;
  /** Documento per cui il job è stato richiesto. Non segue un cambio successivo. */
  documentId: string | null;
  /**
   * Generazione interna delle bozze senza id persistito.
   * Non è un identificativo di dominio e non viene scritto nel documento.
   */
  draftSession: number;
  /** Stato di prima persistenza catturato all’accodamento, non riletto a esecuzione. */
  neverSavedAtEnqueue: boolean;
};

const readPersistedId = (result: PersistResult): string | null => {
  if (typeof result !== 'object' || result === null) return null;
  const id = result.id;
  if (typeof id !== 'string' || id.length === 0) return null;
  return id;
};

export interface UseDocumentSaveControllerOptions<TSnapshot> {
  /** Unique key for autosave preference in storage */
  autosavePreferenceKey: string;
  isGuest: boolean;
  isNeverSaved: () => boolean;
  /**
   * Se false, l'autosave (!force) non tenta il persist e non marca `error`
   * (es. nome obbligatorio ancora assente). Il save manuale usa `force` e resta invariato.
   */
  canPersist?: () => boolean;
  getSnapshot: () => TSnapshot;
  getDocumentId: () => string | null;
  persist: (
    snapshot: TSnapshot,
    options: {
      name?: string;
      asCopy?: boolean;
      documentId: string | null;
    },
  ) => Promise<PersistResult>;
  onPersisted?: (result: PersistResult, snapshot: TSnapshot) => void;
  debounceMs?: number;
  safetyIntervalMs?: number;
  enabled?: boolean;
}

export function useDocumentSaveController<TSnapshot>({
  autosavePreferenceKey,
  isGuest,
  isNeverSaved,
  canPersist,
  getSnapshot,
  getDocumentId,
  persist,
  onPersisted,
  debounceMs = DEFAULT_DEBOUNCE_MS,
  safetyIntervalMs = DEFAULT_SAFETY_MS,
  enabled = true,
}: UseDocumentSaveControllerOptions<TSnapshot>) {
  const [phase, setPhase] = useState<DocumentSavePhase>('never_saved');
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [autosaveEnabled, setAutosaveEnabledState] = useState<boolean>(() => {
    // Preferenza persistita; se assente parte da OFF (nuovi diari). Dopo il primo salvataggio
    // manuale viene attivata automaticamente — vedi runSave.
    const stored = getStorageItem<boolean | null>(autosavePreferenceKey, null);
    return stored ?? false;
  });

  const baselineRef = useRef<TSnapshot | null>(null);
  const phaseRef = useRef<DocumentSavePhase>('never_saved');
  const mountedRef = useRef(true);
  const draftSessionRef = useRef(0);
  const observedDocumentIdRef = useRef<string | null | undefined>(undefined);
  const publishPhase = useCallback((next: DocumentSavePhase) => {
    phaseRef.current = next;
    if (!mountedRef.current) return;
    setPhase(next);
  }, []);
  const queueRef = useRef<SaveJob[]>([]);
  const pumpPromiseRef = useRef<Promise<void> | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtySinceRef = useRef<number | null>(null);
  /** Id per cui una persistenza è già riuscita in questa sessione del controller. */
  const confirmedDocumentIdsRef = useRef<ReadonlySet<string>>(new Set());
  /** Save As la cui risposta non distingue un rifiuto certo da una copia già creata. */
  const uncertainSaveAsRef = useRef(new Set<string>());

  const getSnapshotRef = useRef(getSnapshot);
  const isNeverSavedRef = useRef(isNeverSaved);
  const canPersistRef = useRef(canPersist);
  const persistRef = useRef(persist);
  const onPersistedRef = useRef(onPersisted);
  const getDocumentIdRef = useRef(getDocumentId);

  useEffect(() => {
    getSnapshotRef.current = getSnapshot;
  }, [getSnapshot]);
  useEffect(() => {
    isNeverSavedRef.current = isNeverSaved;
  }, [isNeverSaved]);
  useEffect(() => {
    canPersistRef.current = canPersist;
  }, [canPersist]);
  useEffect(() => {
    persistRef.current = persist;
  }, [persist]);
  useEffect(() => {
    onPersistedRef.current = onPersisted;
  }, [onPersisted]);
  useEffect(() => {
    getDocumentIdRef.current = getDocumentId;
  }, [getDocumentId]);

  // Autosave solo dopo il primo salvataggio riuscito (documento persistito), e solo
  // se il controller è abilitato. Allinea il flag alla possibilità runtime reale.
  const canUseAutosave = enabled && !isGuest && !isNeverSaved();

  const clearDebounce = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const cancelPendingAutosave = clearDebounce;

  const computePhaseFromSnapshot = useCallback((): DocumentSavePhase => {
    const snapshot = getSnapshotRef.current();
    const currentDocumentId = getDocumentIdRef.current();
    const writeConfirmed =
      currentDocumentId !== null && confirmedDocumentIdsRef.current.has(currentDocumentId);
    if (baselineRef.current === null) {
      return isNeverSavedRef.current() && !writeConfirmed ? 'never_saved' : 'dirty';
    }
    if (snapshotsEqual(snapshot, baselineRef.current)) {
      return isNeverSavedRef.current() && !writeConfirmed ? 'never_saved' : 'synced';
    }
    return 'dirty';
  }, []);

  const markDirty = useCallback(
    (forceExplicit = false) => {
      if (!enabled) return;
      if (phaseRef.current === 'saving') return;
      const next = computePhaseFromSnapshot();
      if (next === 'dirty') {
        if (dirtySinceRef.current === null) dirtySinceRef.current = Date.now();
        publishPhase('dirty');
        setLastError(null);
        return;
      }
      // `forceExplicit` proviene da una mutazione locale appena applicata
      // (notifyLocalMutation): lo snapshot letto qui può precedere il commit React,
      // quindi `computePhaseFromSnapshot` restituirebbe ancora 'synced' e il segnale
      // andrebbe perso. Onoriamo il segnale solo se il documento è già persistito
      // (le bozze non fanno autosave); l'effetto di ricomputo post-commit riporta
      // a 'synced' se la mutazione non ha prodotto differenze reali, e runSave
      // protegge comunque da salvataggi no-op.
      if (forceExplicit && !isNeverSavedRef.current()) {
        if (dirtySinceRef.current === null) dirtySinceRef.current = Date.now();
        publishPhase('dirty');
        setLastError(null);
      }
    },
    [computePhaseFromSnapshot, enabled, publishPhase],
  );

  const setBaseline = useCallback(
    (snapshot: TSnapshot) => {
      const documentId = getDocumentIdRef.current();
      const observed = observedDocumentIdRef.current;
      if (
        observed !== undefined &&
        observed !== documentId &&
        (documentId === null || observed === null)
      ) {
        draftSessionRef.current += 1;
      }
      observedDocumentIdRef.current = documentId;
      baselineRef.current = snapshot;
      dirtySinceRef.current = null;
      if (mountedRef.current) setLastError(null);
      publishPhase(computePhaseFromSnapshot());
    },
    [computePhaseFromSnapshot, publishPhase],
  );

  const seedLastSavedAt = useCallback((at: number) => {
    setLastSavedAt((prev) => prev ?? at);
  }, []);

  const restoreLastSavedAt = useCallback((at: number) => {
    setLastSavedAt(at);
  }, []);

  const resetBaseline = useCallback(() => {
    setBaseline(getSnapshotRef.current());
  }, [setBaseline]);

  const resolveWaiters = useCallback((job: SaveJob, id: string | null) => {
    if (job.settled) return;
    job.settled = true;
    for (const waiter of job.waiters) {
      try {
        waiter(id);
      } catch (waiterError: unknown) {
        console.error('[useDocumentSaveController] Waiter del salvataggio:', waiterError);
      }
    }
  }, []);

  const rememberAutosavePreference = useCallback(
    (value: boolean): boolean => {
      const stored = setStorageItem(autosavePreferenceKey, value);
      if (!stored) {
        console.error(
          '[useDocumentSaveController] La preferenza di salvataggio automatico non è stata memorizzata.',
        );
        return false;
      }
      if (mountedRef.current) setAutosaveEnabledState(value);
      return true;
    },
    [autosavePreferenceKey],
  );

  const executeJob = useCallback(
    async (job: SaveJob) => {
      const jobMatchesCurrent = (candidate: SaveJob) => {
        const documentId = getDocumentIdRef.current();
        return (
          candidate.documentId === documentId &&
          (documentId !== null || candidate.draftSession === draftSessionRef.current)
        );
      };
      const releaseSavingIfIdle = () => {
        if (phaseRef.current !== 'saving') return;
        const documentId = getDocumentIdRef.current();
        const currentQueued = queueRef.current.some(
          (queued) =>
            queued.documentId === documentId &&
            (documentId !== null || queued.draftSession === draftSessionRef.current),
        );
        if (!currentQueued) publishPhase(computePhaseFromSnapshot());
      };
      const documentStillCurrent = () => jobMatchesCurrent(job);
      try {
        if (!documentStillCurrent()) {
          resolveWaiters(job, null);
          releaseSavingIfIdle();
          return;
        }
        // Snapshot all'avvio della write, solo se il documento del job è ancora attivo.
        const snapshot = getSnapshotRef.current();

        if (!job.options.force && !job.options.asCopy) {
          if (isNeverSavedRef.current() || (canPersistRef.current && !canPersistRef.current())) {
            // runSave aveva già messo `saving`; ripristina la fase dallo snapshot corrente.
            publishPhase(computePhaseFromSnapshot());
            resolveWaiters(job, null);
            return;
          }
          if (baselineRef.current !== null && snapshotsEqual(snapshot, baselineRef.current)) {
            dirtySinceRef.current = null;
            publishPhase(computePhaseFromSnapshot());
            resolveWaiters(job, job.documentId);
            return;
          }
        }

        const saveAsKey = `${job.documentId ?? ''}\0${job.draftSession}`;
        if (job.options.asCopy && uncertainSaveAsRef.current.has(saveAsKey)) {
          if (documentStillCurrent()) {
            if (mountedRef.current) {
              setLastError(
                'La copia precedente ha un esito non verificabile. Non è stata creata un’altra copia.',
              );
            }
            publishPhase('error');
          } else {
            releaseSavingIfIdle();
          }
          resolveWaiters(job, null);
          return;
        }

        publishPhase('saving');
        if (mountedRef.current) setLastError(null);

        const result = await persistRef.current(snapshot, {
          name: job.options.name,
          asCopy: job.options.asCopy,
          documentId: job.documentId,
        });
        const persistedId = readPersistedId(result);
        const stillCurrent = documentStillCurrent();
        if (!persistedId) {
          if (stillCurrent) {
            if (mountedRef.current) setLastError('Salvataggio non riuscito');
            publishPhase('error');
          } else {
            releaseSavingIfIdle();
          }
          resolveWaiters(job, null);
          return;
        }

        const ordinaryPersistedSave =
          !job.options.asCopy && !job.neverSavedAtEnqueue && job.documentId !== null;
        if (ordinaryPersistedSave && persistedId !== job.documentId) {
          if (stillCurrent) {
            if (mountedRef.current) setLastError('Salvataggio non riuscito');
            publishPhase('error');
          } else {
            releaseSavingIfIdle();
          }
          resolveWaiters(job, null);
          return;
        }

        if (job.options.asCopy) {
          resolveWaiters(job, persistedId);
          if (stillCurrent) publishPhase(computePhaseFromSnapshot());
          else releaseSavingIfIdle();
          return;
        }

        if (!stillCurrent) {
          resolveWaiters(job, persistedId);
          releaseSavingIfIdle();
          return;
        }

        const confirmedIds = new Set(confirmedDocumentIdsRef.current);
        confirmedIds.add(persistedId);
        confirmedDocumentIdsRef.current = confirmedIds;

        if (job.shouldEnableAutosaveAfter) {
          rememberAutosavePreference(true);
        }

        baselineRef.current = snapshot;
        if (mountedRef.current) setLastSavedAt(Date.now());

        const currentAfterSave = getSnapshotRef.current();
        if (!snapshotsEqual(currentAfterSave, snapshot)) {
          dirtySinceRef.current = Date.now();
          publishPhase('dirty');
        } else {
          dirtySinceRef.current = null;
          publishPhase('synced');
        }
        resolveWaiters(job, persistedId);

        if (onPersistedRef.current) {
          try {
            onPersistedRef.current(result, snapshot);
          } catch (onPersistedError) {
            console.error(
              '[useDocumentSaveController] Error inside onPersisted callback:',
              onPersistedError,
            );
          }
        }
      } catch (error) {
        if (job.options.asCopy) {
          uncertainSaveAsRef.current.add(`${job.documentId ?? ''}\0${job.draftSession}`);
        }
        if (!documentStillCurrent()) {
          resolveWaiters(job, null);
          releaseSavingIfIdle();
          return;
        }
        const message = error instanceof Error ? error.message : 'Salvataggio non riuscito';
        if (mountedRef.current) setLastError(message);
        publishPhase('error');
        resolveWaiters(job, null);
      }
    },
    [computePhaseFromSnapshot, publishPhase, rememberAutosavePreference, resolveWaiters],
  );

  const pumpQueue = useCallback(() => {
    if (pumpPromiseRef.current) return;

    const pump = (async () => {
      while (queueRef.current.length > 0) {
        const job = queueRef.current.shift();
        if (!job) break;
        try {
          await executeJob(job);
        } catch (pumpErr) {
          console.error(
            '[useDocumentSaveController] executeJob threw unhandled exception:',
            pumpErr,
          );
          resolveWaiters(job, null);
        }
      }
    })();

    pumpPromiseRef.current = pump;
    void pump
      .finally(() => {
        try {
          if (pumpPromiseRef.current === pump) {
            pumpPromiseRef.current = null;
          }
          // Nuovi job possono essere arrivati tra l'uscita del while e il clear del pump.
          if (queueRef.current.length > 0) {
            pumpQueue();
          }
        } catch (finalizeError: unknown) {
          console.error('[useDocumentSaveController] Chiusura della coda:', finalizeError);
          if (pumpPromiseRef.current === pump) {
            pumpPromiseRef.current = null;
          }
        }
      })
      .catch((pumpError: unknown) => {
        console.error('[useDocumentSaveController] Coda di salvataggio rifiutata:', pumpError);
      });
  }, [executeJob, resolveWaiters]);

  const enqueueJob = useCallback(
    (
      job: Omit<
        SaveJob,
        'waiters' | 'settled' | 'documentId' | 'draftSession' | 'neverSavedAtEnqueue'
      >,
    ): Promise<string | null> => {
      return new Promise<string | null>((resolve) => {
        const queue = queueRef.current;
        const last = queue[queue.length - 1];
        const documentId = getDocumentIdRef.current();
        const observed = observedDocumentIdRef.current;
        if (observed === undefined) {
          observedDocumentIdRef.current = documentId;
        } else if (observed !== documentId) {
          if (documentId === null || observed === null) draftSessionRef.current += 1;
          observedDocumentIdRef.current = documentId;
        }
        const draftSession = draftSessionRef.current;
        const neverSavedAtEnqueue = isNeverSavedRef.current();
        const sameUnsavedSession = documentId !== null || last?.draftSession === draftSession;
        // Coalesce solo save normali dello stesso documento: l'ultimo snapshot vince all'avvio.
        if (
          last &&
          !last.options.asCopy &&
          !job.options.asCopy &&
          last.documentId === documentId &&
          sameUnsavedSession
        ) {
          last.options = {
            force: !!(last.options.force || job.options.force),
            name: job.options.name ?? last.options.name,
            asCopy: false,
          };
          last.shouldEnableAutosaveAfter =
            last.shouldEnableAutosaveAfter || job.shouldEnableAutosaveAfter;
          last.waiters.push(resolve);
        } else {
          queue.push({
            options: job.options,
            shouldEnableAutosaveAfter: job.shouldEnableAutosaveAfter,
            waiters: [resolve],
            settled: false,
            documentId,
            draftSession,
            neverSavedAtEnqueue,
          });
        }
        pumpQueue();
      });
    },
    [pumpQueue],
  );

  const runSave = useCallback(
    async (options?: {
      name?: string;
      asCopy?: boolean;
      force?: boolean;
    }): Promise<string | null> => {
      if (isGuest) return null;

      const snapshot = getSnapshotRef.current();

      // Percorso autosave (!force): skip silenzioso se il documento non è ancora persistibile.
      // Nessun phase=error — distingue "non pronto" da un vero fallimento di salvataggio.
      if (!options?.force && !options?.asCopy) {
        if (isNeverSavedRef.current()) return null;
        if (canPersistRef.current && !canPersistRef.current()) return null;
      }

      if (
        !options?.force &&
        baselineRef.current !== null &&
        snapshotsEqual(snapshot, baselineRef.current) &&
        !options?.asCopy
      ) {
        dirtySinceRef.current = null;
        publishPhase(computePhaseFromSnapshot());
        return getDocumentIdRef.current();
      }

      clearDebounce();
      publishPhase('saving');
      setLastError(null);

      // Nuovo diario: al primo salvataggio manuale attiva Auto-save (ON). I diari già esistenti non passano da qui.
      const shouldEnableAutosaveAfter =
        !!options?.force && !options?.asCopy && isNeverSavedRef.current();

      return enqueueJob({
        options: {
          name: options?.name,
          asCopy: options?.asCopy,
          force: options?.force,
        },
        shouldEnableAutosaveAfter,
      });
    },
    [clearDebounce, computePhaseFromSnapshot, enqueueJob, isGuest, publishPhase],
  );

  const flush = useCallback(() => runSave({ force: true }), [runSave]);

  const save = useCallback(
    (options?: { name?: string }) => runSave({ name: options?.name, force: true }),
    [runSave],
  );

  const saveAs = useCallback(
    (name: string) => runSave({ name, asCopy: true, force: true }),
    [runSave],
  );

  const awaitInFlight = useCallback(async () => {
    // Attende il drain completo: write in corso + eventuali job coalesced ancora in coda.
    while (pumpPromiseRef.current || queueRef.current.length > 0) {
      if (pumpPromiseRef.current) {
        await pumpPromiseRef.current;
      } else if (queueRef.current.length > 0) {
        pumpQueue();
        if (pumpPromiseRef.current) {
          await pumpPromiseRef.current;
        }
      }
    }
  }, [pumpQueue]);

  const isSaving = useCallback(
    () => pumpPromiseRef.current !== null || queueRef.current.length > 0,
    [],
  );

  const setAutosaveEnabled = useCallback(
    (value: boolean) => {
      rememberAutosavePreference(value);
    },
    [rememberAutosavePreference],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Dopo il commit, allinea la fase allo snapshot solo se ref e stato React
  // descrivono ancora la stessa fase. Un publishPhase più recente (scrittura
  // conclusa o modifica arrivata durante il salvataggio) non viene sovrascritto
  // dalla fase chiusa in questo render. Il dirty esplicito senza differenze
  // reali torna synced; le modifiche residue restano dirty.
  useEffect(() => {
    if (!enabled) return;
    if (phase === 'saving' || phase === 'error') return;
    if (phaseRef.current === 'saving' || phaseRef.current === 'error') return;
    if (phaseRef.current !== phase) return;
    const next = computePhaseFromSnapshot();
    if (next !== phaseRef.current) {
      publishPhase(next);
    }
  }, [computePhaseFromSnapshot, enabled, phase, publishPhase]);

  // Debounced autosave
  useEffect(() => {
    if (!enabled || isGuest || !autosaveEnabled || !canUseAutosave) return;
    if (phase !== 'dirty') return;

    clearDebounce();
    debounceTimerRef.current = setTimeout(() => {
      void runSave();
    }, debounceMs);

    return clearDebounce;
  }, [
    autosaveEnabled,
    canUseAutosave,
    clearDebounce,
    debounceMs,
    enabled,
    isGuest,
    phase,
    runSave,
  ]);

  // Safety interval save
  useEffect(() => {
    if (!enabled || isGuest || !autosaveEnabled || !canUseAutosave) return;

    const interval = setInterval(() => {
      if (phaseRef.current !== 'dirty') return;
      if (dirtySinceRef.current === null) return;
      if (Date.now() - dirtySinceRef.current < safetyIntervalMs) return;
      void runSave();
    }, 5000);

    return () => clearInterval(interval);
  }, [autosaveEnabled, canUseAutosave, enabled, isGuest, runSave, safetyIntervalMs]);

  // Enable autosave preference after first successful save
  useEffect(() => {
    if (phase === 'synced' && !isNeverSaved() && !isGuest) {
      const pref = getStorageItem<boolean | null>(autosavePreferenceKey, null);
      if (pref === null) {
        setAutosaveEnabled(true);
      }
    }
  }, [autosavePreferenceKey, isGuest, isNeverSaved, phase, setAutosaveEnabled]);

  const controller = useMemo(
    () => ({
      phase,
      lastSavedAt,
      lastError,
      autosaveEnabled,
      canUseAutosave,
      isGuest,
      markDirty,
      save,
      saveAs,
      flush,
      setAutosaveEnabled,
      resetBaseline,
      setBaseline,
      seedLastSavedAt,
      restoreLastSavedAt,
      awaitInFlight,
      isSaving,
      cancelPendingAutosave,
      getPhase: () => phaseRef.current,
    }),
    [
      phase,
      lastSavedAt,
      lastError,
      autosaveEnabled,
      canUseAutosave,
      isGuest,
      markDirty,
      save,
      saveAs,
      flush,
      setAutosaveEnabled,
      resetBaseline,
      setBaseline,
      seedLastSavedAt,
      restoreLastSavedAt,
      awaitInFlight,
      isSaving,
      cancelPendingAutosave,
    ],
  );

  return controller;
}
