import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertMagicCityFinalCity,
  MAGIC_CITY_FINALIZE_MISSING_CITY,
} from './magicCityCoreSections';
import {
  commitMagicCityPayload,
  executeMagicCityAttempt,
  loadExistingCityForMagicUpdate,
  type MagicCityDetailsSnapshot,
  prefetchMagicCityUpdate,
  runMagicCityPoiCategory,
  toMagicCityDetailsSnapshot,
} from './magicCityUpdatePrefetch';

const preservedSections = {
  general: 'preserve',
  stats: 'preserve',
  history: 'preserve',
  ratings: 'preserve',
  patron: 'preserve',
} as const;

const published: MagicCityDetailsSnapshot = {
  status: 'published',
  description: 'breve',
  details: { ratings: {} },
};

test('entrambe le letture riuscite conservano nomi e sezioni', async () => {
  const result = await prefetchMagicCityUpdate('city-1', {
    getPoisByCityId: async () => [{ name: 'Duomo' }, { name: 'Foro' }],
    getCityDetails: async () => published,
  });
  assert.deepEqual(result, {
    action: 'continue',
    poiNames: ['Duomo', 'Foro'],
    sections: preservedSections,
    createPois: true,
    logs: [],
  });
});

test('un errore sui POI non rigenera le sezioni e non crea POI', async () => {
  let cityReads = 0;
  const result = await prefetchMagicCityUpdate('city-1', {
    getPoisByCityId: async () => {
      throw new Error('pois down');
    },
    getCityDetails: async () => {
      cityReads += 1;
      return published;
    },
  });
  assert.equal(cityReads, 1);
  assert.equal(result.action, 'continue');
  if (result.action !== 'continue') return;
  assert.deepEqual(result.sections, preservedSections);
  assert.equal(result.createPois, false);
  assert.deepEqual(result.poiNames, []);
  assert.equal(result.logs.length, 1);
  assert.match(result.logs[0] ?? '', /Elenco POI non letto/);
  assert.match(result.logs[0] ?? '', /pois down/);
});

test('un errore sui dettagli interrompe l arricchimento', async () => {
  let poiReads = 0;
  const result = await prefetchMagicCityUpdate('city-1', {
    getPoisByCityId: async () => {
      poiReads += 1;
      return [{ name: 'Duomo' }];
    },
    getCityDetails: async () => {
      throw new Error('city down');
    },
  });
  assert.equal(poiReads, 1);
  assert.equal(result.action, 'abort');
  assert.match(result.logs.join('\n'), /Dettagli città non letti/);
  assert.match(result.logs.join('\n'), /city down/);
  assert.doesNotMatch(result.logs.join('\n'), /Elenco POI/);
});

test('dettagli assenti non diventano una città da rigenerare', async () => {
  const result = await prefetchMagicCityUpdate('city-1', {
    getPoisByCityId: async () => [{ name: 'Duomo' }],
    getCityDetails: async () => null,
  });
  assert.equal(result.action, 'abort');
  assert.match(result.logs.join('\n'), /Dettagli città assenti/);
});

test('un elenco POI vuoto resta una lettura riuscita', async () => {
  const result = await prefetchMagicCityUpdate('city-1', {
    getPoisByCityId: async () => [],
    getCityDetails: async () => published,
  });
  assert.equal(result.action, 'continue');
  if (result.action !== 'continue') return;
  assert.deepEqual(result.poiNames, []);
  assert.equal(result.createPois, true);
  assert.deepEqual(result.sections, preservedSections);
});

test('un elenco POI non valido non è un elenco vuoto', async () => {
  const invalid = [null, undefined, { length: 0 }, [null], [{ name: 1 }], ['Duomo']];
  for (const rows of invalid) {
    const result = await prefetchMagicCityUpdate('city-1', {
      getPoisByCityId: async () => rows,
      getCityDetails: async () => published,
    });
    assert.equal(result.action, 'continue');
    if (result.action !== 'continue') return;
    assert.equal(
      result.createPois,
      false,
      `valore non trattato come illeggibile: ${JSON.stringify(rows)}`,
    );
    assert.deepEqual(result.poiNames, []);
    assert.deepEqual(result.sections, preservedSections);
    assert.match(result.logs.join('\n'), /elenco POI non valido/);
  }
});

test('uno snapshot presente ma incompleto non è un errore di lettura', async () => {
  const result = await prefetchMagicCityUpdate('city-1', {
    getPoisByCityId: async () => [{ name: 'Duomo' }],
    getCityDetails: async () => ({
      status: '',
      description: 'breve',
      details: { ratings: null },
    }),
  });
  assert.equal(result.action, 'continue');
  if (result.action !== 'continue') return;
  assert.equal(result.createPois, true);
  assert.deepEqual(result.poiNames, ['Duomo']);
  assert.deepEqual(result.sections, preservedSections);
});

test('saveCityDetails non parte se la città esistente non è leggibile', async () => {
  const failures: Array<() => Promise<{ details?: unknown } | null>> = [
    async () => null,
    async () => ({ details: null }),
    async () => ({ details: undefined }),
    async () => {
      throw new Error('db down');
    },
  ];
  for (const readExisting of failures) {
    let builds = 0;
    let saves = 0;
    await assert.rejects(
      () =>
        commitMagicCityPayload<{ details?: unknown }>({
          isUpdateMode: true,
          readExisting,
          build: () => {
            builds += 1;
            return { details: { gallery: [] } };
          },
          saveCityDetails: async () => {
            saves += 1;
          },
        }),
      /nessun payload viene scritto/,
    );
    assert.equal(builds, 0);
    assert.equal(saves, 0);
  }
});

test('in creazione saveCityDetails parte senza leggere una città esistente', async () => {
  type Created = { details: { gallery: string[] } };
  let reads = 0;
  let saved: Created | null = null;
  await commitMagicCityPayload<Created>({
    isUpdateMode: false,
    readExisting: async () => {
      reads += 1;
      return null;
    },
    build: (existing) => {
      assert.equal(existing, null);
      return { details: { gallery: ['new'] } };
    },
    saveCityDetails: async (payload) => {
      saved = payload;
    },
  });
  assert.equal(reads, 0);
  assert.deepEqual(saved, { details: { gallery: ['new'] } });
});

test('in aggiornamento saveCityDetails riceve la città letta', async () => {
  const existing = { id: 'city-1', details: { gallery: ['keep'] } };
  let saved: typeof existing | null = null;
  await commitMagicCityPayload({
    isUpdateMode: true,
    readExisting: async () => existing,
    build: (city) => {
      assert.equal(city, existing);
      return city ?? { details: { gallery: [] } };
    },
    saveCityDetails: async (payload) => {
      saved = payload;
    },
  });
  assert.equal(saved, existing);
});

test('createPois true restituisce il risultato senza alterarlo', async () => {
  const saved = await runMagicCityPoiCategory({
    createPois: true,
    suggestAndSave: async () => 4,
  });
  assert.deepEqual(saved, { status: 'completed', value: 4 });
});

test('createPois false non chiama suggest né save dei POI', async () => {
  let calls = 0;
  const saved = await runMagicCityPoiCategory({
    createPois: false,
    suggestAndSave: async () => {
      calls += 1;
      return 4;
    },
  });
  assert.deepEqual(saved, { status: 'skipped' });
  assert.equal(calls, 0);
});

test('un elenco POI illeggibile non arriva alla creazione', async () => {
  const result = await prefetchMagicCityUpdate('city-1', {
    getPoisByCityId: async () => {
      throw new Error('pois down');
    },
    getCityDetails: async () => published,
  });
  assert.equal(result.action, 'continue');
  if (result.action !== 'continue') return;
  let calls = 0;
  const saved = await runMagicCityPoiCategory({
    createPois: result.createPois,
    suggestAndSave: async () => {
      calls += 1;
      return result.poiNames.length;
    },
  });
  assert.deepEqual(saved, { status: 'skipped' });
  assert.equal(calls, 0);
  assert.deepEqual(result.poiNames, []);
  assert.deepEqual(result.sections, preservedSections);
});

test('abort non avvia gli step successivi e ferma il runner', async () => {
  const events: string[] = [];
  const outcome = await executeMagicCityAttempt({
    stopRunner: () => {
      events.push('stop');
    },
    onError: () => {
      events.push('error');
    },
    run: async () => {
      const result = await prefetchMagicCityUpdate('city-1', {
        getPoisByCityId: async () => [{ name: 'Duomo' }],
        getCityDetails: async () => null,
      });
      if (result.action === 'abort') {
        events.push('abort');
        return 'interrupted';
      }
      events.push('step');
    },
  });
  assert.equal(outcome, 'interrupted');
  assert.deepEqual(events, ['abort', 'stop']);
  assert.equal(events.includes('step'), false);
  assert.equal(events.includes('error'), false);
});

test('un errore prima del payload non esegue saveCityDetails né gli step dopo', async () => {
  const events: string[] = [];
  await executeMagicCityAttempt({
    stopRunner: () => {
      events.push('stop');
    },
    onError: () => {
      events.push('error');
    },
    run: async () => {
      await commitMagicCityPayload({
        isUpdateMode: true,
        readExisting: async () => null,
        build: () => {
          events.push('build');
          return { details: { gallery: [] } };
        },
        saveCityDetails: async () => {
          events.push('save');
        },
      });
      events.push('step-poi');
      return undefined;
    },
  });
  assert.deepEqual(events, ['error', 'stop']);
});

test('errori su entrambe le letture non autorizzano rigenerazione né nuovi POI', async () => {
  const result = await prefetchMagicCityUpdate('city-1', {
    getPoisByCityId: async () => {
      throw new Error('pois down');
    },
    getCityDetails: async () => {
      throw new Error('city down');
    },
  });
  assert.equal(result.action, 'abort');
  const text = result.logs.join('\n');
  assert.match(text, /Elenco POI non letto/);
  assert.match(text, /Dettagli città non letti/);
});

test('uno snapshot senza details o con details null non prosegue', async () => {
  const missing = [
    { status: 'draft', description: 'testo' },
    { status: 'draft', description: 'testo', details: undefined },
    { status: 'draft', description: 'testo', details: null },
  ];
  for (const city of missing) {
    const result = await prefetchMagicCityUpdate('city-1', {
      getPoisByCityId: async () => [{ name: 'Duomo' }],
      getCityDetails: async () => city,
    });
    assert.equal(result.action, 'abort', JSON.stringify(city));
    assert.match(result.logs.join('\n'), /Dettagli città assenti/);
  }
});

test('ratings null resta uno snapshot valido e non conserva la sezione valutazioni', async () => {
  const result = await prefetchMagicCityUpdate('city-1', {
    getPoisByCityId: async () => [{ name: 'Duomo' }],
    getCityDetails: async () => ({
      status: 'draft',
      description: 'breve',
      details: { ratings: null },
    }),
  });
  assert.equal(result.action, 'continue');
  if (result.action !== 'continue') return;
  assert.equal(result.sections.ratings, 'generate');
  assert.equal(result.createPois, true);
});

test('l adattatore non lancia se details manca e distingue ratings null', () => {
  assert.equal(toMagicCityDetailsSnapshot(null), null);
  assert.equal(
    toMagicCityDetailsSnapshot({ status: 'draft', description: 'x', details: null })?.details,
    null,
  );
  assert.equal(toMagicCityDetailsSnapshot({ status: 'draft', description: 'x' })?.details, null);
  const valid = toMagicCityDetailsSnapshot({
    status: 'draft',
    description: 'x',
    details: { ratings: null },
  });
  assert.deepEqual(valid?.details, { ratings: null });
});

test('la finalizzazione senza città non restituisce successo', () => {
  assert.throws(() => assertMagicCityFinalCity(null), new RegExp(MAGIC_CITY_FINALIZE_MISSING_CITY));
  assert.throws(() => assertMagicCityFinalCity({ details: undefined }), /non è stata riletta/);
  assert.equal(
    assertMagicCityFinalCity({ details: { generationLogs: [] } }).details?.generationLogs?.length,
    0,
  );
});

test('un errore di stopRunner non sostituisce l errore del run', async () => {
  const seen: string[] = [];
  const outcome = await executeMagicCityAttempt({
    stopRunner: () => {
      throw new Error('disk');
    },
    onError: (error) => {
      seen.push(error instanceof Error ? error.message : String(error));
    },
    onStopError: (error) => {
      seen.push(`stop:${error instanceof Error ? error.message : String(error)}`);
    },
    run: async () => {
      throw new Error('db down');
    },
  });
  assert.equal(outcome, 'failed');
  assert.deepEqual(seen, ['db down', 'stop:disk']);
});

test('un nome POI viene normalizzato e uno vuoto non è valido', async () => {
  const trimmed = await prefetchMagicCityUpdate('city-1', {
    getPoisByCityId: async () => [{ name: '  Duomo  ' }],
    getCityDetails: async () => published,
  });
  assert.equal(trimmed.action, 'continue');
  if (trimmed.action !== 'continue') return;
  assert.deepEqual(trimmed.poiNames, ['Duomo']);

  const blank = await prefetchMagicCityUpdate('city-1', {
    getPoisByCityId: async () => [{ name: '   ' }],
    getCityDetails: async () => published,
  });
  assert.equal(blank.action, 'continue');
  if (blank.action !== 'continue') return;
  assert.equal(blank.createPois, false);
});

test('details non oggetto interrompe prima del payload', async () => {
  const snapshot = toMagicCityDetailsSnapshot({
    status: 'draft',
    description: 'x',
    details: 'malformato',
  });
  assert.equal(snapshot?.details, null);
  const result = await prefetchMagicCityUpdate('city-1', {
    getPoisByCityId: async () => [{ name: 'Duomo' }],
    getCityDetails: async () => snapshot,
  });
  assert.equal(result.action, 'abort');
});

test('stopRunner senza callback resta osservabile e non cambia l esito', async () => {
  const errors: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args);
  };
  try {
    const failed = await executeMagicCityAttempt({
      stopRunner: () => {
        throw new Error('disk');
      },
      onError: () => undefined,
      run: async () => {
        throw new Error('db down');
      },
    });
    assert.equal(failed, 'failed');
    assert.match(JSON.stringify(errors), /stopRunner ha fallito/);

    errors.length = 0;
    const interrupted = await executeMagicCityAttempt({
      stopRunner: () => {
        throw new Error('disk');
      },
      onError: () => undefined,
      onStopError: () => {
        throw new Error('callback');
      },
      run: async () => 'interrupted',
    });
    assert.equal(interrupted, 'interrupted');
    assert.match(JSON.stringify(errors), /onStopError ha fallito/);
  } finally {
    console.error = original;
  }
});

test('uno stop fallito dopo un run riuscito non risulta completed', async () => {
  const syncFailure = await executeMagicCityAttempt({
    stopRunner: () => {
      throw new Error('disk');
    },
    onError: () => undefined,
    run: async () => undefined,
  });
  assert.equal(syncFailure, 'finalization_failed');

  const asyncFailure = await executeMagicCityAttempt({
    stopRunner: async () => {
      throw new Error('later');
    },
    onError: () => undefined,
    run: async () => undefined,
  });
  assert.equal(asyncFailure, 'finalization_failed');
});

test('un run concluso senza errori resta completed', async () => {
  const result = await executeMagicCityAttempt({
    stopRunner: () => undefined,
    onError: () => undefined,
    run: async () => undefined,
  });
  assert.equal(result, 'completed');
});

test('un errore della callback onError non cambia l esito del run', async () => {
  const original = console.error;
  const errors: unknown[] = [];
  console.error = (...args: unknown[]) => {
    errors.push(args);
  };
  try {
    const result = await executeMagicCityAttempt({
      stopRunner: () => undefined,
      onError: () => {
        throw new Error('callback');
      },
      run: async () => {
        throw new Error('db down');
      },
    });
    assert.equal(result, 'failed');
    assert.match(JSON.stringify(errors), /onError ha fallito/);
  } finally {
    console.error = original;
  }
});

test('la rilettura fallita conserva la causa originale', async () => {
  const cause = new Error('db down');
  await assert.rejects(
    () =>
      loadExistingCityForMagicUpdate(async () => {
        throw cause;
      }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.cause, cause);
      return true;
    },
  );
});

test('details non plain object non è uno snapshot utilizzabile', () => {
  const snapshot = toMagicCityDetailsSnapshot({
    status: 'draft',
    description: 'x',
    details: new Date(),
  });
  assert.equal(snapshot?.details, null);

  const ratings = toMagicCityDetailsSnapshot({
    status: 'draft',
    description: 'x',
    details: { ratings: new Date() },
  });
  assert.deepEqual(ratings?.details, { ratings: null });
});
