import { useEffect, useRef, useState } from 'react';
import { getStorageItem, removeStorageItem, setStorageItem } from '../../services/storageService';

export interface StepReport {
  step: string;
  status: 'pending' | 'processing' | 'success' | 'error' | 'skipped';
  itemsCount: number;
  durationMs: number;
  details?: string;
}

const SESSION_KEY = 'touring_ai_runner_session';
const LOG_LIMIT = 100;

interface AiTaskRunnerSession {
  logs: string[];
  reports: StepReport[];
  processing: boolean;
  timestamp: number;
}

export type AiTaskRunnerStorage = {
  read: () => unknown;
  write: (session: AiTaskRunnerSession) => boolean;
  remove: () => boolean;
};

export type AiTaskRunnerSnapshot = {
  logs: string[];
  reports: StepReport[];
  processing: boolean;
  recovered: boolean;
  sessionPersistenceFailed: boolean;
};

export type ResetRunnerMode = 'start' | 'clear';

const defaultStorage = (): AiTaskRunnerStorage => ({
  read: () => getStorageItem<AiTaskRunnerSession | null>(SESSION_KEY, null),
  write: (session) => setStorageItem(SESSION_KEY, session),
  remove: () => removeStorageItem(SESSION_KEY),
});

const stamp = (message: string) => `[${new Date().toLocaleTimeString()}] ${message}`;

const trimLogs = (logs: string[]) => (logs.length > LOG_LIMIT ? logs.slice(-LOG_LIMIT) : logs);

const RECOVERY_NOTE = '[SYSTEM] ⚠️ Sessione precedente recuperata.';
const INVALID_METRICS = 'Conteggio o durata non validi: aggiornamento rifiutato.';

/** Errore interno di performStep. Un errore esterno con lo stesso testo non è di questo tipo. */
class InvalidStepMetricsError extends Error {
  constructor() {
    super(INVALID_METRICS);
    this.name = 'InvalidStepMetricsError';
  }
}

/** Errore di step con un conteggio già persistito, intero e non negativo. */
export class PartialStepError extends Error {
  readonly persistedCount: number;

  constructor(message: string, persistedCount: number) {
    super(message);
    this.name = 'PartialStepError';
    if (!isItemCount(persistedCount)) {
      throw new RangeError('PartialStepError richiede un conteggio intero non negativo.');
    }
    this.persistedCount = persistedCount;
  }
}

type ClassifiedPoiRow = {
  id?: string;
  name?: string;
  address?: string;
  description?: string;
  coords?: { lat: number; lng: number };
  lat?: number;
  lng?: number;
  status?: string;
  category?: string;
  subCategory?: string;
  aiReliability?: string;
  visitDuration?: string;
  priceLevel?: number;
  tourismInterest?: string;
  openingHours?: string;
};

function classifiedText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function appliedCoord(lat: unknown, lng: unknown): string {
  if (typeof lat !== 'number' || typeof lng !== 'number') return '';
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return '';
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return '';
  return `${lat},${lng}`;
}

function appliedPrice(value: unknown): string {
  return value === 1 || value === 2 || value === 3 || value === 4 ? String(value) : '';
}

function appliedInterest(value: unknown): string {
  return value === 'high' || value === 'medium' || value === 'low' ? value : '';
}

/** Solo i campi che la bonifica applica davvero. Orari e metadati non usati restano fuori. */
function verificationSignature(row: ClassifiedPoiRow): string {
  const coords = row.coords ? appliedCoord(row.coords.lat, row.coords.lng) : '';
  return [
    classifiedText(row.name),
    classifiedText(row.address),
    classifiedText(row.description),
    coords || appliedCoord(row.lat, row.lng),
    classifiedText(row.status),
    classifiedText(row.category),
    classifiedText(row.subCategory),
    classifiedText(row.aiReliability),
    classifiedText(row.visitDuration),
    appliedPrice(row.priceLevel),
    appliedInterest(row.tourismInterest),
  ].join('\u0000');
}

function canApplyStatus(from: StepReport['status'], to: StepReport['status']): boolean {
  if (from === 'success' || from === 'error' || from === 'skipped') return false;
  if (from === 'pending') {
    return to === 'processing' || to === 'skipped' || to === 'error' || to === 'success';
  }
  return from === 'processing' && (to === 'success' || to === 'error');
}

export function registeredStepRefusal(
  reports: readonly { step: string }[],
  registeredStep: string | undefined,
  absentMessage?: string,
): string | null {
  if (typeof registeredStep === 'string' && reports.some((step) => step.step === registeredStep)) {
    return null;
  }
  if (absentMessage) return absentMessage;
  return registeredStep
    ? `Step non registrato nel runner: ${registeredStep}. La validazione non parte.`
    : 'La validazione con log condivisi richiede uno step già registrato.';
}

export function classifyVerifiedPoiResults<T extends ClassifiedPoiRow>(
  rows: readonly T[],
): {
  byId: Map<string, T>;
  discordantIds: string[];
  identicalDuplicateIds: string[];
} {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const id = classifiedText(row.id);
    if (!id) continue;
    const current = grouped.get(id);
    if (current) current.push(row);
    else grouped.set(id, [row]);
  }
  const byId = new Map<string, T>();
  const discordantIds: string[] = [];
  const identicalDuplicateIds: string[] = [];
  for (const [id, group] of grouped) {
    const first = group[0];
    if (!first) continue;
    if (group.length === 1) {
      byId.set(id, first);
      continue;
    }
    const signature = verificationSignature(first);
    if (group.some((row) => verificationSignature(row) !== signature)) {
      discordantIds.push(id);
      continue;
    }
    byId.set(id, first);
    identicalDuplicateIds.push(id);
  }
  return { byId, discordantIds, identicalDuplicateIds };
}

function persistedCountOf(error: unknown): number {
  if (!(error instanceof PartialStepError)) return 0;
  return error.persistedCount;
}
const SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const STEP_STATUSES = ['pending', 'processing', 'success', 'error', 'skipped'] as const;

function isStepStatus(value: unknown): value is StepReport['status'] {
  return typeof value === 'string' && (STEP_STATUSES as readonly string[]).includes(value);
}

function isItemCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isDurationMs(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isDenseArray(value: unknown): value is unknown[] {
  if (!Array.isArray(value)) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index)) return false;
  }
  return true;
}

class StepOutcomeUnconfirmedError extends Error {
  constructor(message: string, cause: unknown) {
    super(message);
    this.name = 'StepOutcomeUnconfirmedError';
    if (cause instanceof Error) this.cause = cause;
  }
}

function isStepReportList(value: unknown): value is StepReport[] {
  return isDenseArray(value) && value.every(isStepReport);
}

function hasDuplicateStepNames(steps: readonly StepReport[]): boolean {
  const names = new Set<string>();
  for (const step of steps) {
    if (names.has(step.step)) return true;
    names.add(step.step);
  }
  return false;
}

function isStepReport(value: unknown): value is StepReport {
  if (typeof value !== 'object' || value === null) return false;
  if (
    !('step' in value) ||
    !('status' in value) ||
    !('itemsCount' in value) ||
    !('durationMs' in value)
  ) {
    return false;
  }
  const { step, status, itemsCount, durationMs } = value;
  if (typeof step !== 'string' || step.trim().length === 0) return false;
  if (!isStepStatus(status)) return false;
  if (!isItemCount(itemsCount) || !isDurationMs(durationMs)) return false;
  if ('details' in value && value.details !== undefined && typeof value.details !== 'string')
    return false;
  return true;
}

function isRunnerSession(value: unknown): value is AiTaskRunnerSession {
  if (typeof value !== 'object' || value === null) return false;
  if (
    !('logs' in value) ||
    !('reports' in value) ||
    !('timestamp' in value) ||
    !('processing' in value)
  ) {
    return false;
  }
  const { logs, reports, timestamp, processing } = value;
  if (!isDenseArray(logs) || !logs.every((entry) => typeof entry === 'string')) return false;
  if (!isStepReportList(reports) || hasDuplicateStepNames(reports)) return false;
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp > Date.now()) {
    return false;
  }
  if (typeof processing !== 'boolean') return false;
  return true;
}

export function createAiTaskRunnerController(storage: AiTaskRunnerStorage = defaultStorage()) {
  let logs: string[] = [];
  let reports: StepReport[] = [];
  let processing = false;
  let recovered = false;
  let hydrated = false;
  let sessionPersistenceFailed = false;
  let inFlightSteps = 0;
  let stopDeferred = false;
  const activeStepNames = new Set<string>();
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) {
      try {
        listener();
      } catch (error) {
        console.error('[useAiTaskRunner] un listener ha fallito', error);
      }
    }
  };

  const persist = (): string | null => {
    try {
      const saved = storage.write({
        logs,
        reports,
        processing,
        timestamp: Date.now(),
      });
      sessionPersistenceFailed = !saved;
      return saved ? null : 'Sessione non persistita.';
    } catch (error) {
      sessionPersistenceFailed = true;
      return error instanceof Error && error.message ? error.message : 'Sessione non persistita.';
    }
  };

  const notePersistenceFailure = (message: string) => {
    logs = trimLogs([...logs, stamp(`Persistenza sessione non riuscita: ${message}`)]);
    try {
      sessionPersistenceFailed = !storage.write({
        logs,
        reports,
        processing,
        timestamp: Date.now(),
      });
    } catch {
      sessionPersistenceFailed = true;
    }
  };

  const persistAndEmit = () => {
    const failure = persist();
    if (failure) notePersistenceFailure(failure);
    emit();
  };

  const getSnapshot = (): AiTaskRunnerSnapshot => ({
    logs: [...logs],
    reports: reports.map((step) => ({ ...step })),
    processing,
    recovered,
    sessionPersistenceFailed,
  });

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const addLog = (message: string) => {
    logs = trimLogs([...logs, stamp(message)]);
    persistAndEmit();
  };

  const updateStepStatus = (
    stepName: string,
    status: StepReport['status'],
    count = 0,
    duration = 0,
    details = '',
  ) => {
    const refusal = registeredStepRefusal(
      reports,
      stepName,
      `Step non registrato nel runner: ${stepName}. Aggiornamento non applicato.`,
    );
    if (refusal) {
      logs = trimLogs([...logs, stamp(refusal)]);
      persistAndEmit();
      return;
    }
    const current = reports.find((step) => step.step === stepName);
    if (!current) return;
    if (!isItemCount(count) || !isDurationMs(duration)) {
      logs = trimLogs([...logs, stamp(`${stepName}: ${INVALID_METRICS}`)]);
      persistAndEmit();
      return;
    }
    if (!canApplyStatus(current.status, status)) {
      logs = trimLogs([
        ...logs,
        stamp(`${stepName}: transizione non consentita da ${current.status} a ${status}.`),
      ]);
      persistAndEmit();
      return;
    }
    reports = reports.map((step) =>
      step.step === stepName
        ? { ...step, status, itemsCount: count, durationMs: duration, details }
        : step,
    );
    persistAndEmit();
  };

  const skipPendingSteps = (reason: string) => {
    reports = reports.map((step) =>
      step.status === 'pending' ? { ...step, status: 'skipped', details: reason } : step,
    );
    persistAndEmit();
  };

  const performStep = async <T>(
    stepName: string,
    fn: () => Promise<T>,
    countExtractor?: (res: T) => number,
    detailsExtractor?: (res: T) => string,
  ): Promise<T> => {
    const refusal = registeredStepRefusal(
      reports,
      stepName,
      `Step non registrato nel runner: ${stepName}. L'operazione non parte.`,
    );
    if (refusal) {
      addLog(refusal);
      throw new Error(refusal);
    }
    if (!processing || stopDeferred) {
      const message = stopDeferred
        ? `Arresto già richiesto: ${stepName} non parte.`
        : `Sessione non attiva: ${stepName} non parte.`;
      addLog(message);
      throw new Error(message);
    }
    if (activeStepNames.has(stepName)) {
      const message = `Step già in esecuzione: ${stepName}. La seconda chiamata non parte.`;
      addLog(message);
      throw new Error(message);
    }
    const current = reports.find((step) => step.step === stepName);
    if (current?.status !== 'pending') {
      const message = `Step già concluso (${current?.status ?? 'assente'}): ${stepName}. Non viene riavviato.`;
      addLog(message);
      throw new Error(message);
    }

    const startTime = performance.now();
    activeStepNames.add(stepName);
    inFlightSteps += 1;
    addLog(`⏳ Inizio: ${stepName}...`);
    updateStepStatus(stepName, 'processing');

    try {
      const result = await fn();
      const duration = performance.now() - startTime;
      let count: number;
      let details: string;
      try {
        count = countExtractor ? countExtractor(result) : 1;
        details = detailsExtractor ? detailsExtractor(result) : '';
      } catch (extractError) {
        const message =
          'Operazione conclusa, ma il conteggio o il dettaglio non sono stati prodotti. Il numero di record persistiti non è confermato.';
        addLog(`❌ ${stepName}: ${message}`);
        const safeDuration = isDurationMs(duration) ? duration : 0;
        updateStepStatus(stepName, 'error', 0, safeDuration, message);
        throw new StepOutcomeUnconfirmedError(message, extractError);
      }
      if (!isItemCount(count) || !isDurationMs(duration)) {
        addLog(`❌ ${stepName}: conteggio o durata non validi. Lo step non risulta riuscito.`);
        updateStepStatus(stepName, 'error', 0, 0, INVALID_METRICS);
        throw new InvalidStepMetricsError();
      }
      const seconds = (duration / 1000).toFixed(1);

      if (count === 0 && countExtractor) {
        addLog(`⚠️ ${stepName}: Nessun elemento (in ${seconds}s).`);
        updateStepStatus(stepName, 'success', 0, duration, details || 'Nessun risultato');
      } else {
        addLog(`✅ Fine: ${stepName} (${count}) in ${seconds}s`);
        updateStepStatus(stepName, 'success', count, duration, details);
      }
      return result;
    } catch (error: unknown) {
      if (
        error instanceof InvalidStepMetricsError ||
        error instanceof StepOutcomeUnconfirmedError
      ) {
        throw error;
      }
      const rawDuration = performance.now() - startTime;
      const duration = isDurationMs(rawDuration) ? rawDuration : 0;
      const errorMessage =
        (error instanceof Error ? error.message : String(error)) || 'Errore sconosciuto';
      addLog(`❌ Errore ${stepName}: ${errorMessage}`);
      updateStepStatus(stepName, 'error', persistedCountOf(error), duration, errorMessage);
      throw error;
    } finally {
      activeStepNames.delete(stepName);
      inFlightSteps -= 1;
      if (stopDeferred && inFlightSteps === 0) {
        stopDeferred = false;
        processing = false;
        const failure = persist();
        if (failure) notePersistenceFailure(failure);
        emit();
      }
    }
  };

  const resetRunner = (initialSteps: StepReport[], mode: ResetRunnerMode = 'start'): boolean => {
    if (processing || stopDeferred || inFlightSteps > 0 || activeStepNames.size > 0) return false;
    if (!isStepReportList(initialSteps) || hasDuplicateStepNames(initialSteps)) return false;
    reports = initialSteps.map((step) => ({ ...step }));
    logs = [];
    recovered = false;
    sessionPersistenceFailed = false;
    processing = mode === 'start';
    persistAndEmit();
    return true;
  };

  const stopRunner = () => {
    if (inFlightSteps > 0) {
      stopDeferred = true;
      logs = trimLogs([...logs, stamp('Arresto richiesto: uno step è ancora in esecuzione.')]);
      persistAndEmit();
      return;
    }
    stopDeferred = false;
    processing = false;
    const failure = persist();
    if (failure) notePersistenceFailure(failure);
    emit();
  };

  const clearSession = () => {
    let removed = false;
    try {
      removed = storage.remove() === true;
    } catch {
      removed = false;
    }
    if (!removed) {
      sessionPersistenceFailed = true;
      logs = trimLogs([...logs, stamp('Rimozione della sessione non riuscita.')]);
      emit();
      return;
    }
    recovered = false;
    sessionPersistenceFailed = false;
    emit();
  };

  const hydrate = () => {
    if (hydrated || processing) return;
    hydrated = true;
    let saved: unknown = null;
    try {
      saved = storage.read();
    } catch {
      return;
    }
    if (saved == null) return;
    if (!isRunnerSession(saved)) {
      clearSession();
      return;
    }
    const isFresh = Date.now() - saved.timestamp < SESSION_MAX_AGE_MS;
    if (!isFresh) {
      clearSession();
      return;
    }

    sessionPersistenceFailed = false;
    logs = trimLogs([...saved.logs]);
    reports = saved.reports.map((step) =>
      step.status === 'processing'
        ? { ...step, status: 'error', details: 'Interrotto da riavvio pagina/sistema' }
        : { ...step },
    );
    processing = false;
    if (logs.length > 0 || reports.length > 0) {
      recovered = true;
      if (!logs.some((line) => line.includes(RECOVERY_NOTE))) {
        logs = trimLogs([...logs, stamp(RECOVERY_NOTE)]);
      }
    }
    persistAndEmit();
  };

  const isRunActive = () => processing;

  const getAccumulatedLogs = () => [...logs];

  return {
    getSnapshot,
    subscribe,
    addLog,
    updateStepStatus,
    skipPendingSteps,
    performStep,
    resetRunner,
    stopRunner,
    clearSession,
    hydrate,
    isRunActive,
    getAccumulatedLogs,
  };
}

export type AiTaskRunnerController = ReturnType<typeof createAiTaskRunnerController>;

export const useAiTaskRunner = () => {
  const controllerRef = useRef<AiTaskRunnerController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = createAiTaskRunnerController();
  }
  const controller = controllerRef.current;
  const [snapshot, setSnapshot] = useState(() => controller.getSnapshot());

  useEffect(() => {
    controller.hydrate();
    setSnapshot(controller.getSnapshot());
    return controller.subscribe(() => setSnapshot(controller.getSnapshot()));
  }, [controller]);

  return {
    processLog: snapshot.logs,
    stepReports: snapshot.reports,
    isProcessing: snapshot.processing,
    isRecovered: snapshot.recovered,
    sessionPersistenceFailed: snapshot.sessionPersistenceFailed,
    addLog: controller.addLog,
    performStep: controller.performStep,
    resetRunner: controller.resetRunner,
    stopRunner: controller.stopRunner,
    clearSession: controller.clearSession,
    getAccumulatedLogs: controller.getAccumulatedLogs,
    isRunActive: controller.isRunActive,
    skipPendingSteps: controller.skipPendingSteps,
    updateStepStatus: controller.updateStepStatus,
    getSnapshot: controller.getSnapshot,
  };
};
