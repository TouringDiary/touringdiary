import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatMsToTime,
  processLogOutcome,
  settledStepProgress,
  totalStepDurationMs,
  withOccurrenceKey,
} from '../../components/admin/cities/ProcessLogModal';
import { generationLogEntriesNotYetStored } from '../../services/city/parsers/content/parseLogs';
import { removeStorageItem, setStorageItem } from '../../services/storageService';
import { runGuardedCityGeneratorAction } from './cityGeneratorGuard';
import { CITY_GENERATOR_BUSY_MESSAGE, isPresentCityCoords } from './magicCityCoreSections';
import {
  type AiTaskRunnerStorage,
  classifyVerifiedPoiResults,
  createAiTaskRunnerController,
  PartialStepError,
  registeredStepRefusal,
  type StepReport,
} from './useAiTaskRunner';

const step = (name: string) => ({
  step: name,
  status: 'pending' as const,
  itemsCount: 0,
  durationMs: 0,
});

function memoryStorage() {
  let saved: unknown = null;
  const writes: unknown[] = [];
  const storage: AiTaskRunnerStorage = {
    read: () => saved,
    write: (session) => {
      const copy = structuredClone(session);
      writes.push(copy);
      saved = copy;
      return true;
    },
    remove: () => {
      saved = null;
      return true;
    },
  };
  return { writes, storage };
}

const validSession = {
  logs: ['[00:00:00] primo'],
  reports: [{ step: 'Analisi', status: 'processing' as const, itemsCount: 1, durationMs: 5 }],
  processing: true,
  timestamp: Date.now(),
};

test('performStep rilancia e marca lo step in errore', async () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  await assert.rejects(
    () =>
      runner.performStep('Analisi', async () => {
        throw new Error('db down');
      }),
    /db down/,
  );
  assert.equal(runner.getSnapshot().reports[0]?.status, 'error');
  assert.equal(runner.isRunActive(), true);
});

test('stopRunner persiste gli step aggiornati e non lancia se la scrittura fallisce', () => {
  const { storage, writes } = memoryStorage();
  const runner = createAiTaskRunnerController({
    ...storage,
    write: (session) => {
      writes.push(structuredClone(session));
      if (writes.length > 1) throw new Error('disk');
      return true;
    },
  });
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  runner.updateStepStatus('Analisi', 'success', 1, 10, 'ok');
  assert.doesNotThrow(() => runner.stopRunner());
  assert.equal(runner.isRunActive(), false);
  const last = writes.at(-1) as { reports: { status: string }[]; logs: string[] };
  assert.equal(last.reports[0]?.status, 'success');
  assert.match(last.logs.join('\n'), /disk/);
});

test('due begin sullo stesso runner non azzerano il primo', async () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Primo')]), true);
  runner.addLog('primo ancora attivo');
  assert.equal(runner.resetRunner([step('Secondo')]), false);
  assert.equal(runner.getSnapshot().reports[0]?.step, 'Primo');
  assert.match(runner.getSnapshot().logs.join('\n'), /primo ancora attivo/);

  let reloads = 0;
  const guarded = [
    () =>
      runGuardedCityGeneratorAction({
        isRunActive: runner.isRunActive,
        addLog: runner.addLog,
        onComplete: () => {
          reloads += 1;
        },
        run: async () => 'completed' as const,
      }),
    () =>
      runGuardedCityGeneratorAction({
        isRunActive: runner.isRunActive,
        addLog: runner.addLog,
        onComplete: () => {
          reloads += 1;
        },
        run: async () => 'completed' as const,
      }),
    () =>
      runGuardedCityGeneratorAction({
        isRunActive: runner.isRunActive,
        addLog: runner.addLog,
        onComplete: () => {
          reloads += 1;
        },
        run: async () => 'failed' as const,
      }),
    () =>
      runGuardedCityGeneratorAction({
        isRunActive: runner.isRunActive,
        addLog: runner.addLog,
        onComplete: () => {
          reloads += 1;
        },
        run: async () => 0,
      }),
    () =>
      runGuardedCityGeneratorAction({
        isRunActive: runner.isRunActive,
        addLog: runner.addLog,
        onComplete: () => {
          reloads += 1;
        },
        run: async () => 'completed' as const,
      }),
  ];
  const results = [];
  for (const action of guarded) results.push(await action());
  assert.deepEqual(results, ['busy', 'busy', 'busy', 'busy', 'busy']);
  assert.equal(reloads, 0);
  assert.equal(runner.getSnapshot().reports[0]?.step, 'Primo');
  assert.match(runner.getSnapshot().logs.join('\n'), new RegExp(CITY_GENERATOR_BUSY_MESSAGE));
});

test('uscita anticipata marca gli step non eseguiti e ferma il runner', () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  runner.resetRunner([step('Analisi'), step('POI')]);
  runner.skipPendingSteps('Non eseguito');
  runner.stopRunner();
  const snapshot = runner.getSnapshot();
  assert.equal(snapshot.processing, false);
  assert.deepEqual(
    snapshot.reports.map((item) => item.status),
    ['skipped', 'skipped'],
  );
});

test('un esito failed ricarica i dati, un esito busy no', async () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  let reloads = 0;
  const completed = await runGuardedCityGeneratorAction({
    isRunActive: runner.isRunActive,
    addLog: runner.addLog,
    onComplete: () => {
      reloads += 1;
    },
    run: async () => {
      runner.resetRunner([step('Analisi')]);
      runner.stopRunner();
      return 'failed' as const;
    },
  });
  assert.equal(completed, 'failed');
  assert.equal(reloads, 1);
});

test('hydrate recupera una sessione valida e non duplica il messaggio', () => {
  const { storage } = memoryStorage();
  storage.write(validSession);
  const runner = createAiTaskRunnerController(storage);
  runner.hydrate();
  runner.hydrate();
  const snapshot = runner.getSnapshot();
  assert.equal(snapshot.recovered, true);
  assert.equal(snapshot.processing, false);
  assert.equal(snapshot.reports[0]?.status, 'error');
  assert.match(snapshot.reports[0]?.details ?? '', /Interrotto da riavvio/);
  const notes = snapshot.logs.filter((line) => line.includes('Sessione precedente recuperata'));
  assert.equal(notes.length, 1);

  const second = createAiTaskRunnerController(storage);
  second.hydrate();
  const again = second
    .getSnapshot()
    .logs.filter((line) => line.includes('Sessione precedente recuperata'));
  assert.equal(again.length, 1);
  const persisted = storage.read();
  assert.equal(typeof persisted, 'object');
  assert.ok(persisted && typeof persisted === 'object' && 'reports' in persisted);
  if (
    persisted &&
    typeof persisted === 'object' &&
    'reports' in persisted &&
    Array.isArray(persisted.reports)
  ) {
    const first = persisted.reports[0];
    assert.equal(
      typeof first === 'object' && first !== null && 'status' in first ? first.status : '',
      'error',
    );
  }
});

test('una sessione scaduta o malformata non lascia il runner attivo', () => {
  const expired = memoryStorage();
  expired.storage.write({ ...validSession, timestamp: Date.now() - 25 * 60 * 60 * 1000 });
  const expiredRunner = createAiTaskRunnerController(expired.storage);
  expiredRunner.hydrate();
  assert.equal(expiredRunner.getSnapshot().recovered, false);
  assert.equal(expiredRunner.getSnapshot().logs.length, 0);
  assert.equal(expired.storage.read(), null);

  let removed = false;
  const malformed = createAiTaskRunnerController({
    read: () => ({ logs: 'no', reports: null, timestamp: 'ieri', processing: 'si' }),
    write: () => true,
    remove: () => {
      removed = true;
      return true;
    },
  });
  assert.doesNotThrow(() => malformed.hydrate());
  assert.equal(removed, true);
  assert.equal(malformed.isRunActive(), false);
  assert.equal(malformed.getSnapshot().logs.length, 0);
});

test('storage non disponibile non blocca hydrate', () => {
  const runner = createAiTaskRunnerController({
    read: () => {
      throw new Error('disk');
    },
    write: () => {
      throw new Error('disk');
    },
    remove: () => {
      throw new Error('disk');
    },
  });
  assert.doesNotThrow(() => runner.hydrate());
  assert.equal(runner.getSnapshot().processing, false);
  assert.equal(runner.getSnapshot().logs.length, 0);
});

test('una sessione futura o con contatori negativi viene scartata', () => {
  const future = memoryStorage();
  future.storage.write({ ...validSession, timestamp: Date.now() + 60_000 });
  const futureRunner = createAiTaskRunnerController(future.storage);
  futureRunner.hydrate();
  assert.equal(future.storage.read(), null);
  assert.equal(futureRunner.getSnapshot().recovered, false);

  const negative = memoryStorage();
  negative.storage.write({
    ...validSession,
    reports: [{ step: 'Analisi', status: 'success', itemsCount: -1, durationMs: -5 }],
  });
  const negativeRunner = createAiTaskRunnerController(negative.storage);
  negativeRunner.hydrate();
  assert.equal(negative.storage.read(), null);
  assert.equal(negativeRunner.isRunActive(), false);
});

test('i log ripristinati restano entro il limite', () => {
  const { storage } = memoryStorage();
  const logs = Array.from({ length: 140 }, (_, index) => `[00:00:00] riga ${index}`);
  storage.write({ ...validSession, logs, reports: [step('Analisi')], processing: false });
  const runner = createAiTaskRunnerController(storage);
  runner.hydrate();
  assert.ok(runner.getSnapshot().logs.length <= 100);
  const persisted = storage.read();
  assert.ok(persisted && typeof persisted === 'object' && 'logs' in persisted);
  if (
    persisted &&
    typeof persisted === 'object' &&
    'logs' in persisted &&
    Array.isArray(persisted.logs)
  ) {
    assert.ok(persisted.logs.length <= 100);
  }
});

test('un listener che fallisce non blocca gli altri', () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  const seen: string[] = [];
  const errors: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args[0]);
  };
  try {
    const unsubscribeBroken = runner.subscribe(() => {
      throw new Error('listener');
    });
    const unsubscribeOk = runner.subscribe(() => {
      seen.push('ok');
    });
    runner.addLog('notifica');
    assert.deepEqual(seen, ['ok']);
    assert.match(String(errors[0]), /listener ha fallito/);
    unsubscribeBroken();
    unsubscribeOk();
  } finally {
    console.error = original;
  }
});

const report = (
  status: 'pending' | 'processing' | 'success' | 'error' | 'skipped',
  durationMs = 0,
) => ({
  step: status,
  status,
  itemsCount: 0,
  durationMs,
});

test('il modale distingue gli esiti degli step senza trattare i pending come completati', () => {
  assert.equal(processLogOutcome([report('pending'), report('pending')], false, false), 'not-run');
  assert.equal(processLogOutcome([report('processing')], false, false), 'failed');
  assert.equal(
    processLogOutcome([report('success'), report('processing')], false, false),
    'partial',
  );
  assert.equal(processLogOutcome([report('skipped'), report('skipped')], false, false), 'not-run');
  assert.equal(processLogOutcome([report('error')], false, false), 'failed');
  assert.equal(processLogOutcome([report('success')], false, false), 'completed');
  assert.equal(
    processLogOutcome([report('success'), report('error'), report('skipped')], false, false),
    'partial',
  );
  assert.equal(processLogOutcome([report('success')], true, false), 'running');
  assert.equal(processLogOutcome([report('error')], false, true), 'recovered');
  assert.equal(processLogOutcome([], false, false), 'not-run');
  assert.equal(processLogOutcome([report('success'), report('pending')], false, false), 'partial');
  assert.equal(processLogOutcome([report('success'), report('skipped')], false, false), 'partial');
  assert.equal(processLogOutcome([report('error'), report('pending')], false, false), 'failed');
  assert.equal(processLogOutcome([report('pending')], true, false), 'running');
  assert.equal(processLogOutcome([report('success')], false, false, true), 'partial');
  const keys = withOccurrenceKey(['A', 'A#2', 'A'], (item) => item).map((row) => row.key);
  assert.equal(new Set(keys).size, keys.length);
});

test('formatMsToTime non arrotonda i secondi a 60', () => {
  assert.equal(formatMsToTime(0), '-');
  assert.equal(formatMsToTime(-1), '-');
  assert.equal(formatMsToTime(Number.POSITIVE_INFINITY), '-');
  assert.equal(formatMsToTime(59_499), '59s');
  assert.equal(formatMsToTime(59_500), '1m 00s');
  assert.equal(formatMsToTime(60_000), '1m 00s');
  assert.equal(formatMsToTime(119_500), '2m 00s');
  assert.equal(
    totalStepDurationMs([{ durationMs: Number.MAX_VALUE }, { durationMs: Number.MAX_VALUE }]),
    Number.MAX_VALUE,
  );
  assert.equal(totalStepDurationMs([{ durationMs: Number.NaN }, { durationMs: 1500 }]), 1500);
});

test('un conteggio decimale o non finito non viene persistito', async () => {
  const decimal = memoryStorage();
  decimal.storage.write({
    ...validSession,
    reports: [{ step: 'Analisi', status: 'success', itemsCount: 1.5, durationMs: 5 }],
    processing: false,
  });
  const decimalRunner = createAiTaskRunnerController(decimal.storage);
  decimalRunner.hydrate();
  assert.equal(decimal.storage.read(), null);

  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  runner.updateStepStatus('Analisi', 'success', 1.5, 10, 'decimale');
  runner.updateStepStatus('Analisi', 'success', Number.NaN, 10, 'nan');
  runner.updateStepStatus('Analisi', 'success', -1, 10, 'negativo');
  runner.updateStepStatus('Analisi', 'success', 1, Number.POSITIVE_INFINITY, 'durata');
  const current = runner.getSnapshot().reports[0];
  assert.equal(current?.status, 'pending');
  assert.equal(current?.itemsCount, 0);
  assert.equal(Number.isInteger(current?.itemsCount), true);
  assert.equal(Number.isFinite(current?.durationMs), true);
  assert.ok((current?.durationMs ?? -1) >= 0);

  await assert.rejects(
    () =>
      runner.performStep(
        'Analisi',
        async () => 1,
        () => 2.2,
      ),
    /non validi/,
  );
  const afterExtractor = runner.getSnapshot().reports[0];
  assert.equal(afterExtractor?.status, 'error');
  assert.equal(Number.isInteger(afterExtractor?.itemsCount), true);

  const recovered = createAiTaskRunnerController(storage);
  recovered.hydrate();
  assert.equal(recovered.getSnapshot().recovered, true);
  assert.equal(recovered.getSnapshot().reports[0]?.status, 'error');
  assert.equal(runner.resetRunner([step('Dopo')]), false);
  runner.stopRunner();
  assert.equal(runner.resetRunner([step('Dopo')]), true);
  await runner.performStep('Dopo', async () => 'ok');
  assert.equal(runner.getSnapshot().reports[0]?.status, 'success');
  assert.equal(runner.getSnapshot().reports[0]?.itemsCount, 1);
});

test('una sessione con array sparsi viene rifiutata', () => {
  const sparseLogs = ['prima'];
  sparseLogs.length = 3;
  let removedLogs = false;
  const logsRunner = createAiTaskRunnerController({
    read: () => ({ ...validSession, logs: sparseLogs, processing: false }),
    write: () => true,
    remove: () => {
      removedLogs = true;
      return true;
    },
  });
  logsRunner.hydrate();
  assert.equal(removedLogs, true);
  assert.equal(logsRunner.getSnapshot().recovered, false);

  const sparseReports = [step('Analisi')];
  sparseReports.length = 2;
  let removedReports = false;
  const reportsRunner = createAiTaskRunnerController({
    read: () => ({ ...validSession, reports: sparseReports, processing: false }),
    write: () => true,
    remove: () => {
      removedReports = true;
      return true;
    },
  });
  reportsRunner.hydrate();
  assert.equal(removedReports, true);
});

test('un listener che fallisce non blocca hydrate né stopRunner', () => {
  const { storage } = memoryStorage();
  storage.write({ ...validSession, processing: false, reports: [step('Analisi')] });
  const runner = createAiTaskRunnerController(storage);
  const seen: string[] = [];
  const errors: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args[0]);
  };
  try {
    const unsubscribeHydrateError = runner.subscribe(() => {
      throw new Error('hydrate');
    });
    const unsubscribeHydrateOk = runner.subscribe(() => {
      seen.push('hydrate');
    });
    runner.hydrate();
    assert.deepEqual(seen, ['hydrate']);
    assert.match(String(errors[0]), /listener ha fallito/);
    unsubscribeHydrateError();
    unsubscribeHydrateOk();

    runner.subscribe(() => {
      throw new Error('stop');
    });
    runner.subscribe(() => {
      seen.push('stop');
    });
    runner.stopRunner();
    assert.deepEqual(seen, ['hydrate', 'stop']);
    assert.match(String(errors.at(-1)), /listener ha fallito/);
  } finally {
    console.error = original;
  }
});

test('resetRunner rifiuta un array iniziale sparso e non tocca lo stato', () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  runner.stopRunner();
  runner.addLog('resta');
  const before = runner.getSnapshot();
  const sparse: ReturnType<typeof step>[] = [];
  sparse[1] = step('Nuovo');
  assert.equal(runner.resetRunner(sparse), false);
  const after = runner.getSnapshot();
  assert.equal(after.processing, before.processing);
  assert.deepEqual(after.reports, before.reports);
  assert.deepEqual(after.logs, before.logs);
  assert.equal(after.reports[0]?.step, 'Analisi');
});

test('resetRunner rifiuta un elemento malformato e non tocca lo stato', () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  runner.stopRunner();
  runner.addLog('resta');
  const before = runner.getSnapshot();
  assert.equal(
    runner.resetRunner([{ step: 'Nuovo', status: 'pending', itemsCount: 1.5, durationMs: 0 }]),
    false,
  );
  assert.deepEqual(runner.getSnapshot(), before);
});

test('resetRunner accetta un array iniziale denso e valido', () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi'), step('POI')]), true);
  assert.deepEqual(
    runner.getSnapshot().reports.map((report) => report.step),
    ['Analisi', 'POI'],
  );
  assert.equal(runner.isRunActive(), true);
});

test('resetRunner avvia la sessione in memoria se la scrittura restituisce false', () => {
  const runner = createAiTaskRunnerController({
    read: () => null,
    write: () => false,
    remove: () => false,
  });
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  assert.equal(runner.isRunActive(), true);
  assert.equal(runner.getSnapshot().reports[0]?.step, 'Analisi');
  assert.match(runner.getSnapshot().logs.join('\n'), /Persistenza sessione non riuscita/);
});

test('resetRunner non lancia se la scrittura iniziale genera un errore', () => {
  const runner = createAiTaskRunnerController({
    read: () => null,
    write: () => {
      throw new Error('disk');
    },
    remove: () => false,
  });
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  assert.equal(runner.isRunActive(), true);
  assert.equal(runner.getSnapshot().reports[0]?.step, 'Analisi');
  assert.match(runner.getSnapshot().logs.join('\n'), /disk/);
});

test('performStep riporta il conteggio di PartialStepError senza dichiarare successo', async () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Salva')]), true);
  await assert.rejects(
    () =>
      runner.performStep('Salva', async () => {
        throw new PartialStepError('due già scritti', 2);
      }),
    (error: unknown) => error instanceof PartialStepError && error.persistedCount === 2,
  );
  const report = runner.getSnapshot().reports[0];
  assert.equal(report?.status, 'error');
  assert.equal(report?.itemsCount, 2);
});

test('validazione: step assente, duplicati AI e centro 0,0', () => {
  assert.equal(isPresentCityCoords({ lat: 0, lng: 0 }), false);
  assert.equal(isPresentCityCoords(null), false);
  assert.equal(
    registeredStepRefusal([], 'Bonifica POI Pro (Daily)'),
    'Step non registrato nel runner: Bonifica POI Pro (Daily). La validazione non parte.',
  );
  assert.equal((registeredStepRefusal([], undefined) ?? '').length > 0, true);
  assert.equal(
    registeredStepRefusal([{ step: 'Bonifica POI Pro (Daily)' }], 'Bonifica POI Pro (Daily)'),
    null,
  );

  const discordant = classifyVerifiedPoiResults([
    { id: 'poi-1', name: 'Primo', status: 'ok' },
    { id: 'poi-1', name: 'Diverso', status: 'ok' },
  ]);
  assert.equal(discordant.byId.has('poi-1'), false);
  assert.deepEqual(discordant.discordantIds, ['poi-1']);

  const identical = classifyVerifiedPoiResults([
    { id: 'poi-2', name: 'Stesso', status: 'ok' },
    { id: ' poi-2 ', name: 'Stesso', status: 'ok' },
  ]);
  assert.equal(identical.byId.get('poi-2')?.name, 'Stesso');
  assert.deepEqual(identical.identicalDuplicateIds, ['poi-2']);
});

test('una sessione recuperata con step duplicati viene rifiutata e rimossa', () => {
  const { storage } = memoryStorage();
  storage.write({
    ...validSession,
    reports: [step('Analisi'), { ...step('Analisi'), status: 'success', itemsCount: 1 }],
    processing: false,
  });
  const runner = createAiTaskRunnerController(storage);
  runner.hydrate();
  assert.equal(storage.read(), null);
  assert.equal(runner.getSnapshot().recovered, false);
  assert.equal(runner.getSnapshot().reports.length, 0);
});

test('una sessione con step distinti viene recuperata', () => {
  const { storage } = memoryStorage();
  storage.write({
    ...validSession,
    reports: [step('Analisi'), step('Salvataggio')],
    processing: false,
  });
  const runner = createAiTaskRunnerController(storage);
  runner.hydrate();
  assert.equal(runner.getSnapshot().recovered, true);
  assert.deepEqual(
    runner.getSnapshot().reports.map((report) => report.step),
    ['Analisi', 'Salvataggio'],
  );
});

test('metriche invalide non cancellano un conteggio già confermato', () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  runner.updateStepStatus('Analisi', 'success', 4, 20, 'ok');
  runner.updateStepStatus('Analisi', 'success', Number.NaN, 20, 'conteggio');
  runner.updateStepStatus('Analisi', 'error', 0, 1, 'tardivo');
  runner.updateStepStatus('Analisi', 'success', 3, Number.POSITIVE_INFINITY, 'durata');
  const report = runner.getSnapshot().reports[0];
  assert.equal(report?.status, 'success');
  assert.equal(report?.itemsCount, 4);
  assert.equal(report?.durationMs, 20);
  assert.match(runner.getSnapshot().logs.join('\n'), /non consentita|non validi/);
});

test('il secondo salvataggio dei generationLogs non duplica il suffisso già scritto', () => {
  const first = ['inizio', 'step'];
  const stored = [...first];
  const delta = generationLogEntriesNotYetStored(stored, first);
  assert.deepEqual(delta, []);
  const extended = [...first, 'nuovo'];
  assert.deepEqual(generationLogEntriesNotYetStored(stored, extended), ['nuovo']);
});

test('resetRunner rifiuta step duplicati e conserva lo stato precedente', () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  runner.stopRunner();
  runner.addLog('resta');
  const before = runner.getSnapshot();
  assert.equal(runner.resetRunner([step('Analisi'), step('Analisi')]), false);
  assert.deepEqual(runner.getSnapshot(), before);
});

test('un errore esterno con il testo delle metriche resta un errore dello step', async () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  const message = 'Conteggio o durata non validi: aggiornamento rifiutato.';
  await assert.rejects(
    () =>
      runner.performStep('Analisi', async () => {
        throw new Error(message);
      }),
    (error: unknown) => error instanceof Error && error.message === message,
  );
  const report = runner.getSnapshot().reports[0];
  assert.equal(report?.status, 'error');
  assert.match(report?.details ?? '', /Conteggio o durata non validi/);
});

test('PartialStepError rifiuta un conteggio non intero o negativo', () => {
  assert.equal(new PartialStepError('ok', 0).persistedCount, 0);
  assert.throws(() => new PartialStepError('bad', -1), RangeError);
  assert.throws(() => new PartialStepError('bad', 1.5), RangeError);
  assert.throws(() => new PartialStepError('bad', Number.NaN), RangeError);
  assert.throws(() => new PartialStepError('bad', Number.POSITIVE_INFINITY), RangeError);
  assert.throws(() => new PartialStepError('bad', Number.MAX_SAFE_INTEGER + 1), RangeError);
});

test('un intero oltre il limite sicuro non è un conteggio né in aggiornamento né in idratazione', () => {
  const unsafe = Number.MAX_SAFE_INTEGER + 1;
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  runner.updateStepStatus('Analisi', 'success', unsafe, 10, 'oltre');
  const current = runner.getSnapshot().reports[0];
  assert.equal(current?.status, 'pending');
  assert.equal(current?.itemsCount, 0);
  assert.equal(current?.durationMs, 0);

  const hydrated = memoryStorage();
  hydrated.storage.write({
    ...validSession,
    reports: [{ step: 'Analisi', status: 'success', itemsCount: unsafe, durationMs: 5 }],
    processing: false,
  });
  const hydratedRunner = createAiTaskRunnerController(hydrated.storage);
  hydratedRunner.hydrate();
  assert.equal(hydrated.storage.read(), null);
});

test('clearSession azzera il fallimento di persistenza senza cancellare log e report', () => {
  let failWrites = false;
  let saved: unknown = null;
  const storage: AiTaskRunnerStorage = {
    read: () => saved,
    write: (session) => {
      if (failWrites) return false;
      saved = structuredClone(session);
      return true;
    },
    remove: () => {
      saved = null;
      return true;
    },
  };
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  failWrites = true;
  runner.updateStepStatus('Analisi', 'success', 2, 8, 'ok');
  assert.equal(runner.getSnapshot().sessionPersistenceFailed, true);
  const before = runner.getSnapshot();
  runner.clearSession();
  const after = runner.getSnapshot();
  assert.equal(after.sessionPersistenceFailed, false);
  assert.equal(after.recovered, false);
  assert.deepEqual(after.reports, before.reports);
  assert.deepEqual(after.logs, before.logs);
  assert.equal(saved, null);
});

test('uno step non registrato non risulta completato', async () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  await assert.rejects(() => runner.performStep('Manca', async () => 1), /non registrato/);
  assert.equal(runner.getSnapshot().reports[0]?.status, 'pending');
  runner.updateStepStatus('Manca', 'success', 4, 10, 'ok');
  assert.equal(runner.getSnapshot().reports[0]?.status, 'pending');
  assert.match(runner.getSnapshot().logs.join('\n'), /Aggiornamento non applicato/);
});

test('due chiamate sullo stesso step non sovrascrivono il conteggio', async () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = runner.performStep(
    'Analisi',
    async () => {
      await gate;
      return 3;
    },
    (count) => count,
  );
  await assert.rejects(() => runner.performStep('Analisi', async () => 9), /già in esecuzione/);
  release();
  assert.equal(await first, 3);
  assert.equal(runner.getSnapshot().reports[0]?.itemsCount, 3);
  assert.equal(runner.getSnapshot().reports[0]?.status, 'success');
});

test('stopRunner durante uno step non lo mostra come fermo', async () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  let started: () => void = () => {};
  let release: () => void = () => {};
  const startedGate = new Promise<void>((resolve) => {
    started = resolve;
  });
  const releaseGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const run = runner.performStep('Analisi', async () => {
    started();
    await releaseGate;
    return 1;
  });
  await startedGate;
  runner.stopRunner();
  assert.equal(runner.isRunActive(), true);
  release();
  await run;
  assert.equal(runner.isRunActive(), false);
});

test('un extractor che fallisce non dichiara zero record persistiti', async () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  await assert.rejects(
    () =>
      runner.performStep(
        'Analisi',
        async () => 1,
        () => {
          throw new Error('conteggio illeggibile');
        },
      ),
    /non è confermato/,
  );
  const report = runner.getSnapshot().reports[0];
  assert.equal(report?.status, 'error');
  assert.match(report?.details ?? '', /non è confermato/);
});

test('un array sparso locale non è una lista di step', () => {
  const hole = new Array(1);
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  runner.stopRunner();
  const before = runner.getSnapshot();
  assert.equal(runner.resetRunner(hole as StepReport[]), false);
  assert.deepEqual(runner.getSnapshot().reports, before.reports);
});

test('performStep dopo stopRunner non avvia lo step', async () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  runner.stopRunner();
  await assert.rejects(() => runner.performStep('Analisi', async () => 1), /Sessione non attiva/);
  assert.equal(runner.getSnapshot().reports[0]?.status, 'pending');
});

test('uno step terminale non viene riavviato', async () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  runner.updateStepStatus('Analisi', 'success', 2, 5, 'fatto');
  await assert.rejects(() => runner.performStep('Analisi', async () => 9), /già concluso/);
  assert.equal(runner.getSnapshot().reports[0]?.itemsCount, 2);
  runner.updateStepStatus('Analisi', 'error', 0, 1, 'tardivo');
  assert.equal(runner.getSnapshot().reports[0]?.status, 'success');
});

test('uno step saltato non diventa un successo', () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  runner.skipPendingSteps('non richiesto');
  runner.updateStepStatus('Analisi', 'success', 3, 4, 'no');
  const report = runner.getSnapshot().reports[0];
  assert.equal(report?.status, 'skipped');
  assert.equal(report?.itemsCount, 0);
});

test('stopRunner con più step in volo resta attivo fino all ultimo', async () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Uno'), step('Due')]), true);
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = runner.performStep('Uno', async () => {
    await gate;
    return 1;
  });
  const second = runner.performStep('Due', async () => {
    await gate;
    return 2;
  });
  runner.stopRunner();
  assert.equal(runner.isRunActive(), true);
  await assert.rejects(
    () => runner.performStep('Uno', async () => 0),
    /Arresto già richiesto|già in esecuzione/,
  );
  release();
  assert.equal(await first, 1);
  assert.equal(await second, 2);
  assert.equal(runner.isRunActive(), false);
  assert.equal(runner.getSnapshot().reports[0]?.status, 'success');
  assert.equal(runner.getSnapshot().reports[1]?.status, 'success');
});

test('resetRunner durante uno step non sostituisce i report', async () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const run = runner.performStep('Analisi', async () => {
    await gate;
    return 1;
  });
  assert.equal(runner.resetRunner([step('Altro')]), false);
  assert.equal(runner.getSnapshot().reports[0]?.step, 'Analisi');
  release();
  await run;
});

test('PartialStepError con zero persistiti non è un successo', async () => {
  const { storage } = memoryStorage();
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Salva')]), true);
  await assert.rejects(
    () =>
      runner.performStep('Salva', async () => {
        throw new PartialStepError('nessun record confermato', 0);
      }),
    (error: unknown) => error instanceof PartialStepError && error.persistedCount === 0,
  );
  const report = runner.getSnapshot().reports[0];
  assert.equal(report?.status, 'error');
  assert.equal(report?.itemsCount, 0);
  assert.match(report?.details ?? '', /nessun record confermato/);
});

test('clearSession non conferma una rimozione che restituisce false', () => {
  let saved: unknown = { marker: true };
  const storage: AiTaskRunnerStorage = {
    read: () => saved,
    write: (session) => {
      saved = structuredClone(session);
      return true;
    },
    remove: () => false,
  };
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi'), step('POI')]), true);
  runner.addLog('resta in memoria');
  const before = runner.getSnapshot();
  runner.clearSession();
  const after = runner.getSnapshot();
  assert.equal(after.sessionPersistenceFailed, true);
  assert.deepEqual(after.reports, before.reports);
  assert.equal(after.logs.slice(0, before.logs.length).join('\n'), before.logs.join('\n'));
  assert.match(after.logs.join('\n'), /Rimozione della sessione non riuscita/);
  assert.notEqual(saved, null);
});

test('removeStorageItem non conferma il fallimento silenzioso del browser', () => {
  const store = new Map<string, string>();
  const key = 'td-remove-probe';
  const previous = globalThis.window;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        setItem: (name: string, value: string) => {
          store.set(name, value);
        },
        removeItem: () => {
          throw new Error('bloccato');
        },
        getItem: (name: string) => store.get(name) ?? null,
      },
    },
  });
  try {
    assert.equal(setStorageItem(key, { n: 1 }), true);
    assert.equal(removeStorageItem(key), false);
    assert.equal(store.has(key), true);
  } finally {
    if (previous === undefined) Reflect.deleteProperty(globalThis, 'window');
    else Object.defineProperty(globalThis, 'window', { configurable: true, value: previous });
    removeStorageItem(key);
    store.delete(key);
  }
});

test('la rimozione della sessione fallita non risulta riuscita', () => {
  const saved: unknown = { marker: true };
  const storage: AiTaskRunnerStorage = {
    read: () => saved,
    write: () => true,
    remove: () => {
      throw new Error('storage bloccato');
    },
  };
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  runner.clearSession();
  assert.equal(runner.getSnapshot().sessionPersistenceFailed, true);
  assert.notEqual(saved, null);
  assert.match(runner.getSnapshot().logs.join('\n'), /Rimozione della sessione non riuscita/);
});

test('il recupero distingue step pending e processing', () => {
  const { storage } = memoryStorage();
  storage.write({
    ...validSession,
    reports: [
      step('Attesa'),
      { ...step('In corso'), status: 'processing', itemsCount: 1, durationMs: 4 },
    ],
    processing: true,
  });
  const runner = createAiTaskRunnerController(storage);
  runner.hydrate();
  const reports = runner.getSnapshot().reports;
  assert.equal(reports[0]?.status, 'pending');
  assert.equal(reports[1]?.status, 'error');
  assert.match(reports[1]?.details ?? '', /Interrotto/);
  assert.equal(runner.isRunActive(), false);
  assert.equal(runner.getSnapshot().recovered, true);
});

test('una persistenza fallita e poi riuscita conserva lo snapshot più recente', () => {
  let failWrites = true;
  let saved: unknown = null;
  const storage: AiTaskRunnerStorage = {
    read: () => saved,
    write: (session) => {
      if (failWrites) return false;
      saved = structuredClone(session);
      return true;
    },
    remove: () => {
      saved = null;
      return true;
    },
  };
  const runner = createAiTaskRunnerController(storage);
  assert.equal(runner.resetRunner([step('Analisi')]), true);
  assert.equal(runner.getSnapshot().sessionPersistenceFailed, true);
  failWrites = false;
  runner.updateStepStatus('Analisi', 'success', 6, 12, 'dopo');
  assert.equal(runner.getSnapshot().sessionPersistenceFailed, false);
  const storedCount =
    saved &&
    typeof saved === 'object' &&
    'reports' in saved &&
    Array.isArray(saved.reports) &&
    typeof saved.reports[0] === 'object' &&
    saved.reports[0] !== null &&
    'itemsCount' in saved.reports[0] &&
    typeof saved.reports[0].itemsCount === 'number'
      ? saved.reports[0].itemsCount
      : null;
  assert.equal(storedCount, 6);
});

test('orari diversi non rendono discordante un esito altrimenti uguale', () => {
  const same = classifyVerifiedPoiResults([
    { id: 'a', name: 'N', openingHours: '9-12' },
    { id: 'a', name: 'N', openingHours: '14-18' },
  ]);
  assert.deepEqual(same.identicalDuplicateIds, ['a']);
  const prices = classifyVerifiedPoiResults([
    { id: 'b', name: 'N', priceLevel: 1 },
    { id: 'b', name: 'N', priceLevel: 2 },
  ]);
  assert.deepEqual(prices.discordantIds, ['b']);
});

test('la barra conta gli step conclusi, non solo quelli riusciti', () => {
  assert.equal(
    settledStepProgress([
      { status: 'success' },
      { status: 'error' },
      { status: 'skipped' },
      { status: 'pending' },
    ]),
    75,
  );
});
