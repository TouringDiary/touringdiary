import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { mock, test } from 'node:test';
import { createServer, type Plugin, type ViteDevServer } from 'vite';

interface SettingsQuery {
  data: { key: string; value: unknown }[] | null;
  error: { message: string } | null;
}

interface SettingsModule {
  loadGlobalCache: () => Promise<boolean>;
  getCachedSetting: <T>(key: string) => T | null;
  getBootstrapDesignRulesHint: () => unknown;
}

const QUERY_KEY = '__tdSettingsQuery';
const HERO = 'https://example.invalid/hero.jpg';
const validPayload = {
  success: true,
  settings: [
    { key: 'hero_image', value: HERO },
    { key: 'ai_enabled', value: true },
  ],
  designSystem: [],
};
const malformedPayload = {
  success: true,
  settings: [
    { key: 'ai_enabled', value: false },
    { key: 'hero_image', value: undefined },
  ],
  designSystem: [],
};
const latePayload = {
  success: true,
  settings: [{ key: 'hero_image', value: 'https://example.invalid/late.jpg' }],
  designSystem: [],
};

function isSettingsModule(value: unknown): value is SettingsModule {
  if (typeof value !== 'object' || value === null) return false;
  if (!('loadGlobalCache' in value) || typeof value.loadGlobalCache !== 'function') return false;
  if (!('getCachedSetting' in value) || typeof value.getCachedSetting !== 'function') return false;
  return (
    'getBootstrapDesignRulesHint' in value &&
    typeof value.getBootstrapDesignRulesHint === 'function'
  );
}

function stubPlugin(): Plugin {
  return {
    name: 'td-settings-supabase-stub',
    enforce: 'pre',
    resolveId(source) {
      if (source.includes('supabaseClient')) return '\0td-settings-supabase-stub';
      return null;
    },
    load(id) {
      if (id !== '\0td-settings-supabase-stub') return null;
      // Modulo Vite separato: non può chiudere sullo scope del test.
      // La funzione vive su globalThis solo per la durata del test e viene rimossa in finally.
      return `
        function builder() {
          return {
            select() { return this; },
            in(_column, keys) { globalThis.__tdSettingsIn = keys; return this; },
            then(onFulfilled, onRejected) {
              return Promise.resolve(globalThis.__tdSettingsQuery()).then(onFulfilled, onRejected);
            },
          };
        }
        export const supabase = { from() { return builder(); } };
      `;
    },
  };
}

test('la cache settings sopravvive a un bootstrap malformato e a una risposta tardiva', {
  timeout: 30000,
  concurrency: 1,
}, async () => {
  let queryResult: SettingsQuery = {
    data: null,
    error: { message: 'fallback non preparato' },
  };
  let queryCalls = 0;
  const hadQuery = Object.hasOwn(globalThis, QUERY_KEY);
  const previousQuery: unknown = Reflect.get(globalThis, QUERY_KEY);
  Reflect.set(globalThis, QUERY_KEY, () => {
    queryCalls += 1;
    return queryResult;
  });
  let mode:
    | 'valid'
    | 'malformed'
    | 'late-body'
    | 'stuck-fetch'
    | 'json-error'
    | 'http-error'
    | 'deferred'
    | 'payload' = 'valid';
  let scriptedPayload: unknown = validPayload;
  let fetchCalls = 0;
  let jsonRequested = false;
  let deliverLateBody: ((payload: unknown) => void) | undefined;
  let releaseFetch: ((response: Response) => void) | undefined;
  const previousFetch = globalThis.fetch;
  const replacement: typeof globalThis.fetch = async () => {
    fetchCalls += 1;
    if (mode === 'valid') {
      return new Response(JSON.stringify(validPayload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (mode === 'malformed') {
      const response = new Response(null, { status: 200 });
      Object.defineProperty(response, 'json', {
        value: async () => malformedPayload,
      });
      return response;
    }
    if (mode === 'stuck-fetch') {
      return new Promise<Response>(() => undefined);
    }
    if (mode === 'http-error') {
      return new Response(null, { status: 500 });
    }
    if (mode === 'json-error') {
      const response = new Response(null, { status: 200 });
      Object.defineProperty(response, 'json', {
        value: () => Promise.reject(new Error('json illeggibile')),
      });
      return response;
    }
    if (mode === 'payload') {
      return new Response(JSON.stringify(scriptedPayload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (mode === 'deferred') {
      return new Promise<Response>((resolve) => {
        releaseFetch = resolve;
      });
    }
    const response = new Response(null, { status: 200 });
    Object.defineProperty(response, 'json', {
      value: () => {
        jsonRequested = true;
        return new Promise((resolve) => {
          deliverLateBody = resolve;
        });
      },
    });
    return response;
  };
  globalThis.fetch = replacement;

  let server: ViteDevServer | undefined;
  const cacheDir = path.resolve(
    'node_modules',
    `.vite-settings-cache-test-${process.pid}-${randomUUID()}`,
  );
  try {
    server = await createServer({
      configFile: path.resolve('vite.config.ts'),
      cacheDir,
      logLevel: 'silent',
      server: { middlewareMode: true, hmr: false },
      optimizeDeps: { noDiscovery: true },
      appType: 'custom',
      plugins: [stubPlugin()],
    });
    const loadedModule: unknown = await server.ssrLoadModule('/src/services/settingsService.ts');
    if (!isSettingsModule(loadedModule)) {
      throw new Error('settingsService non espone le API pubbliche attese.');
    }
    const settings = loadedModule;

    const seeded = await settings.loadGlobalCache();
    assert.equal(seeded, true);
    assert.equal(queryCalls, 0);
    assert.equal(settings.getCachedSetting('hero_image'), HERO);
    assert.equal(settings.getCachedSetting('ai_enabled'), true);
    assert.equal(settings.getBootstrapDesignRulesHint(), null);

    mode = 'malformed';
    queryResult = { data: null, error: { message: 'db down' } };
    const rejected = await settings.loadGlobalCache();
    assert.equal(rejected, false);
    assert.equal(queryCalls, 1);
    assert.equal(settings.getCachedSetting('hero_image'), HERO);
    assert.equal(settings.getCachedSetting('ai_enabled'), true);

    mode = 'late-body';
    jsonRequested = false;
    mock.timers.enable({ apis: ['setTimeout'] });
    const pending = settings.loadGlobalCache();
    for (let step = 0; step < 20 && !jsonRequested; step += 1) {
      await Promise.resolve();
    }
    assert.equal(jsonRequested, true);
    assert.equal(typeof deliverLateBody, 'function');
    mock.timers.tick(5000);
    const timedOut = await pending;
    assert.equal(timedOut, false);
    assert.equal(queryCalls, 2);
    assert.equal(settings.getCachedSetting('hero_image'), HERO);
    assert.equal(settings.getCachedSetting('ai_enabled'), true);
    const deliver = deliverLateBody;
    deliverLateBody = undefined;
    deliver?.(latePayload);
    await Promise.resolve();
    assert.equal(settings.getCachedSetting('hero_image'), HERO);
    assert.equal(settings.getCachedSetting('ai_enabled'), true);

    mock.timers.reset();
    mode = 'stuck-fetch';
    mock.timers.enable({ apis: ['setTimeout'] });
    const stuck = settings.loadGlobalCache();
    mock.timers.tick(5000);
    assert.equal(await stuck, false);
    assert.equal(settings.getCachedSetting('hero_image'), HERO);

    mock.timers.reset();
    mode = 'json-error';
    const broken = await settings.loadGlobalCache();
    assert.equal(broken, false);
    assert.equal(settings.getCachedSetting('hero_image'), HERO);
    assert.equal(settings.getCachedSetting('ai_enabled'), true);

    mode = 'deferred';
    const callsBeforeConcurrent = fetchCalls;
    const first = settings.loadGlobalCache();
    const second = settings.loadGlobalCache();
    assert.equal(fetchCalls, callsBeforeConcurrent + 1);
    const release = releaseFetch;
    if (!release) throw new Error('la richiesta concorrente non è partita');
    release(
      new Response(JSON.stringify(validPayload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    assert.equal(await first, true);
    assert.equal(await second, true);

    mode = 'valid';
    const reloaded = await settings.loadGlobalCache();
    assert.equal(reloaded, true);
    assert.equal(settings.getCachedSetting('hero_image'), HERO);
    assert.equal(settings.getCachedSetting('ai_enabled'), true);

    const fromDatabase = 'https://example.invalid/from-db.jpg';
    mode = 'http-error';
    queryResult = {
      data: [
        { key: 'hero_image', value: fromDatabase },
        { key: 'ai_enabled', value: false },
      ],
      error: null,
    };
    const fallbackLoaded = await settings.loadGlobalCache();
    assert.equal(fallbackLoaded, true);
    assert.equal(settings.getCachedSetting('hero_image'), fromDatabase);
    assert.equal(settings.getCachedSetting('ai_enabled'), false);

    queryResult = { data: null, error: { message: 'db down' } };
    const fallbackFailed = await settings.loadGlobalCache();
    assert.equal(fallbackFailed, false);
    assert.equal(settings.getCachedSetting('hero_image'), fromDatabase);

    let releaseLateQuery: ((value: SettingsQuery) => void) | undefined;
    Reflect.set(globalThis, QUERY_KEY, () => {
      return new Promise<SettingsQuery>((resolve) => {
        releaseLateQuery = resolve;
      });
    });
    mock.timers.enable({ apis: ['setTimeout'] });
    const lateFallback = settings.loadGlobalCache();
    for (let step = 0; step < 20; step += 1) await Promise.resolve();
    mock.timers.tick(5000);
    assert.equal(await lateFallback, false);
    assert.equal(settings.getCachedSetting('hero_image'), fromDatabase);
    mock.timers.reset();
    mode = 'valid';
    Reflect.set(globalThis, QUERY_KEY, () => {
      queryCalls += 1;
      return queryResult;
    });
    const newer = await settings.loadGlobalCache();
    assert.equal(newer, true);
    assert.equal(settings.getCachedSetting('hero_image'), HERO);
    releaseLateQuery?.({
      data: [{ key: 'hero_image', value: 'https://example.invalid/late-db.jpg' }],
      error: null,
    });
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(settings.getCachedSetting('hero_image'), HERO);

    queryResult = { data: null, error: { message: 'db down' } };
    mode = 'payload';
    const rejectedShapes: unknown[] = [
      [null, { key: 'hero_image', value: 'https://example.invalid/rejected.jpg' }],
      [[1, 2], { key: 'hero_image', value: 'https://example.invalid/rejected.jpg' }],
      [{ key: 12, value: 'https://example.invalid/rejected.jpg' }],
      [{ value: 'https://example.invalid/rejected.jpg' }],
      [{ key: 'hero_image', value: undefined }],
    ];
    for (const settingsRows of rejectedShapes) {
      scriptedPayload = { success: true, settings: settingsRows, designSystem: [] };
      const rejectedShape = await settings.loadGlobalCache();
      assert.equal(rejectedShape, false);
      assert.equal(settings.getCachedSetting('hero_image'), HERO);
    }

    scriptedPayload = {
      success: true,
      settings: [
        { key: 'not_a_public_setting', value: 'ignored' },
        { key: 'hero_image', value: HERO },
      ],
      designSystem: [],
    };
    const unknownKey = await settings.loadGlobalCache();
    assert.equal(unknownKey, true);
    assert.equal(settings.getCachedSetting('hero_image'), HERO);
    assert.equal(settings.getCachedSetting('not_a_public_setting'), undefined);

    scriptedPayload = { success: true, settings: [], designSystem: [] };
    const emptySettings = await settings.loadGlobalCache();
    assert.equal(emptySettings, true);
    assert.equal(settings.getCachedSetting('hero_image'), undefined);

    const selectedKeys: unknown = Reflect.get(globalThis, '__tdSettingsIn');
    assert.equal(Array.isArray(selectedKeys), true);
    assert.equal((selectedKeys as unknown[]).includes('partner_integrations'), false);
  } finally {
    mock.timers.reset();
    globalThis.fetch = previousFetch;
    if (hadQuery) Reflect.set(globalThis, QUERY_KEY, previousQuery);
    else Reflect.deleteProperty(globalThis, QUERY_KEY);
    try {
      if (server) await server.close();
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  }
});
