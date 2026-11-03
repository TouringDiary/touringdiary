import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, afterEach, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { corsMiddleware } from '../middleware/cors';
import adminRoutes from '../routes/admin.routes';
import authRoutes from '../routes/auth.routes';
import { isDevQuickLoginAllowed, PRODUCTION_BUNDLE_RUNTIME } from './devQuickLogin';

const previousNodeEnv = process.env.NODE_ENV;
const previousRuntime = process.env.TD_RUNTIME;
const previousPort = process.env.PORT;

afterEach(() => {
  restore('NODE_ENV', previousNodeEnv);
  restore('TD_RUNTIME', previousRuntime);
  restore('PORT', previousPort);
});

after(() => {
  restore('NODE_ENV', previousNodeEnv);
  restore('TD_RUNTIME', previousRuntime);
  restore('PORT', previousPort);
});

function restore(name: 'NODE_ENV' | 'TD_RUNTIME' | 'PORT', value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function closeHttpServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
      reject(
        new Error(
          'Timeout di chiusura: entro 5s la chiusura non è stata confermata. Le connessioni ancora aperte sono state richieste in chiusura.',
        ),
      );
    }, 5000);
    server.close((error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    });
  });
}

async function withApp(
  mount: (app: express.Express) => void,
  run: (base: string) => Promise<void>,
): Promise<void> {
  const app = express();
  app.use(express.json());
  mount(app);
  const server = app.listen(0);
  let failure: unknown;
  let closeError: unknown;
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error('listen timeout')), 5000);
      const finish = (error?: Error) => {
        clearTimeout(timer);
        server.off('listening', onListening);
        server.off('error', onError);
        if (error) reject(error);
        else resolve();
      };
      const onListening = () => finish();
      const onError = (error: Error) => finish(error);
      server.once('listening', onListening);
      server.once('error', onError);
    });
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('listen address');
    }
    await run(`http://127.0.0.1:${address.port}`);
  } catch (error) {
    failure = error;
  } finally {
    try {
      await closeHttpServer(server);
    } catch (error) {
      closeError = error;
    }
  }
  if (failure && closeError) {
    throw new AggregateError([failure, closeError], 'errore del test e chiusura del server');
  }
  if (failure) throw failure;
  if (closeError) throw closeError;
}

test('il collaudo rapido è chiuso nel bundle e con NODE_ENV=production', () => {
  assert.equal(
    isDevQuickLoginAllowed({ TD_RUNTIME: PRODUCTION_BUNDLE_RUNTIME, NODE_ENV: 'Development' }),
    false,
  );
  assert.equal(isDevQuickLoginAllowed({ TD_RUNTIME: PRODUCTION_BUNDLE_RUNTIME }), false);
  assert.equal(isDevQuickLoginAllowed({ NODE_ENV: 'production' }), false);
  assert.equal(isDevQuickLoginAllowed({ NODE_ENV: 'Development' }), true);
  assert.equal(isDevQuickLoginAllowed({}), true);
});

test('POST /api/dev/login è 403 nel bundle anche con NODE_ENV=Development', async () => {
  process.env.TD_RUNTIME = PRODUCTION_BUNDLE_RUNTIME;
  process.env.NODE_ENV = 'Development';
  await withApp(
    (app) => app.use('/api/dev', authRoutes),
    async (base) => {
      const res = await fetch(`${base}/api/dev/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'not-a-real-user@example.invalid' }),
      });
      const body = (await res.json()) as { success: boolean; error: string };
      assert.equal(res.status, 403);
      assert.equal(body.error, 'Endpoint non disponibile in produzione.');
    },
  );
});

test('nel processo di sviluppo il collaudo rapido rifiuta il corpo vuoto senza aprire una sessione', async () => {
  delete process.env.TD_RUNTIME;
  delete process.env.NODE_ENV;
  await withApp(
    (app) => app.use('/api/dev', authRoutes),
    async (base) => {
      const res = await fetch(`${base}/api/dev/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      const body = (await res.json()) as { error: string };
      assert.equal(res.status, 400);
      assert.equal(body.error, 'Email is required');
    },
  );
});

const authDirectory = path.dirname(fileURLToPath(import.meta.url));

async function exclusiveProbePath(): Promise<string> {
  const directory = authDirectory;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = path.join(directory, `.td-bearer-${process.pid}-${randomUUID()}.mjs`);
    try {
      const handle = await open(
        candidate,
        constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY,
      );
      await handle.close();
      return candidate;
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
      if (code === 'EEXIST') continue;
      throw error;
    }
  }
  throw new Error('Impossibile riservare un percorso esclusivo per il probe Bearer.');
}

function runChild(args: string[], cwd: string, timeoutMs: number, label: string): Promise<void> {
  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(process.execPath, args, { cwd, stdio: 'inherit' });
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    let settled = false;
    let timedOut = false;
    let force: ReturnType<typeof setTimeout> | undefined;
    const settle = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(limit);
      if (force) clearTimeout(force);
      if (error) reject(error);
      else resolve();
    };
    const limit = setTimeout(() => {
      timedOut = true;
      child.kill();
      force = setTimeout(() => {
        child.kill('SIGKILL');
        child.unref();
        settle(
          new Error(
            `${label}: timeout di ${timeoutMs}ms e la chiusura del processo non è stata confermata.`,
          ),
        );
      }, 2000);
    }, timeoutMs);
    child.once('error', (error) => {
      settle(error instanceof Error ? error : new Error(String(error)));
    });
    child.once('exit', (code, signal) => {
      if (timedOut) {
        settle(
          new Error(
            `${label}: terminato (${signal ?? `codice ${code ?? 1}`}) dopo il timeout, prima della conferma.`,
          ),
        );
        return;
      }
      if (signal) {
        settle(new Error(`${label}: terminato dal segnale ${signal} prima della conferma.`));
        return;
      }
      if (code === 0) settle();
      else settle(new Error(`${label}: uscito con codice ${code ?? 1}.`));
    });
  });
}

function runProbe(scriptPath: string): Promise<void> {
  return runChild(
    ['--experimental-test-module-mocks', '--import', 'tsx', scriptPath],
    process.cwd(),
    15000,
    'probe Bearer',
  );
}

test('un Bearer non vuoto ma non valido non apre una sessione amministrativa', async () => {
  // Processo separato: il client amministrativo è finto e getUser rifiuta il token
  // senza rete. Non è una validazione JWT reale. Il file ha un nome esclusivo.
  const scriptPath = await exclusiveProbePath();
  const script = `import { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

mock.module('../supabaseAdmin.ts', {
  namedExports: {
    supabaseAdmin: {
      auth: {
        getUser: async () => ({ data: { user: null }, error: { message: 'invalid jwt' } }),
      },
      from() {
        throw new Error('la query profili non deve partire');
      },
    },
    supabaseClient: null,
  },
});

const { default: adminRoutes } = await import('../routes/admin.routes.ts');
const app = express();
app.use(express.json());
app.use('/api/admin', adminRoutes);
const server = app.listen(0);
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('listen timeout')), 5000);
    server.once('listening', () => {
      clearTimeout(timer);
      resolve();
    });
    server.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('listen address');
  const response = await fetch('http://127.0.0.1:' + address.port + '/api/admin/profiles', {
    headers: { authorization: 'Bearer not-a-real-token' },
  });
  const body = await response.json();
  assert.equal(response.status, 401);
  assert.equal(body.success, false);
  assert.equal(body.error, 'Autenticazione amministratore richiesta.');
  assert.equal(JSON.stringify(body).includes('invalid jwt'), false);
} finally {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      reject(new Error('Timeout di chiusura del probe: la chiusura non è stata confermata.'));
    }, 5000);
    server.close((error) => {
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    });
  });
}
`;
  try {
    await writeFile(scriptPath, script);
    await runProbe(scriptPath);
  } finally {
    await rm(scriptPath, { force: true });
  }
});

test('un amministratore senza Bearer riceve 401, non un accesso', async () => {
  const { supabaseAdmin } = await import('../supabaseAdmin');
  await withApp(
    (app) => app.use('/api/admin', adminRoutes),
    async (base) => {
      const res = await fetch(`${base}/api/admin/profiles`);
      const body = (await res.json()) as { success: boolean; error: string };
      if (!supabaseAdmin) {
        assert.equal(res.status, 500);
        assert.equal(body.error, 'Auth admin non disponibile');
        return;
      }
      assert.equal(res.status, 401);
      assert.equal(body.success, false);
      assert.equal(body.error, 'Autenticazione amministratore richiesta.');

      const integrations = await fetch(`${base}/api/admin/partner-integrations`);
      assert.equal(integrations.status, 401);
      const put = await fetch(`${base}/api/admin/partner-integrations`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ value: { amazon: { label: 'x' } } }),
      });
      assert.equal(put.status, 401);
    },
  );
});

test('in produzione un origine esterna e chrome-error non ricevono CORS; il preflight resta 204', async () => {
  // Lo status 200 senza header CORS significa che il server ha risposto.
  // Non significa che il server abbia rifiutato la richiesta HTTP.
  // L'handler OPTIONS di questo test non è quello di createApp. Il preflight
  // dell'applicazione reale è nel test che monta createApp.
  process.env.NODE_ENV = 'production';
  delete process.env.TD_RUNTIME;
  await withApp(
    (app) => {
      app.use(corsMiddleware);
      app.use((req, res, next) => {
        if (req.method === 'OPTIONS') {
          res.sendStatus(204);
          return;
        }
        next();
      });
      app.get('/api/health', (_req, res) => {
        res.json({ status: 'ok' });
      });
    },
    async (base) => {
      const foreign = await fetch(`${base}/api/health`, {
        headers: { origin: 'https://example.invalid' },
      });
      assert.equal(foreign.status, 200);
      assert.equal(foreign.headers.get('access-control-allow-origin'), null);

      const chromeError = await fetch(`${base}/api/health`, {
        headers: { origin: 'chrome-error://chromewebdata' },
      });
      assert.equal(chromeError.status, 200);
      assert.equal(chromeError.headers.get('access-control-allow-origin'), null);

      const sameOrigin = await fetch(`${base}/api/health`);
      assert.equal(sameOrigin.status, 200);
      assert.equal(((await sameOrigin.json()) as { status: string }).status, 'ok');

      const local = await fetch(`${base}/api/health`, {
        headers: { origin: 'http://127.0.0.1:5200' },
      });
      assert.equal(local.status, 200);
      assert.equal(local.headers.get('access-control-allow-origin'), null);
      assert.equal(local.headers.get('access-control-allow-credentials'), null);

      const preflight = await fetch(`${base}/api/health`, {
        method: 'OPTIONS',
        headers: {
          origin: 'https://example.invalid',
          'access-control-request-method': 'GET',
        },
      });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get('access-control-allow-origin'), null);
    },
  );
});

test('in sviluppo un origine esterna resta consentita', async () => {
  delete process.env.TD_RUNTIME;
  process.env.NODE_ENV = 'development';
  await withApp(
    (app) => {
      app.use(corsMiddleware);
      app.get('/api/health', (_req, res) => {
        res.json({ status: 'ok' });
      });
    },
    async (base) => {
      const res = await fetch(`${base}/api/health`, {
        headers: { origin: 'https://example.invalid' },
      });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('access-control-allow-origin'), 'https://example.invalid');

      const local = await fetch(`${base}/api/health`, {
        headers: { origin: 'http://127.0.0.1:5200' },
      });
      assert.equal(local.headers.get('access-control-allow-origin'), 'http://127.0.0.1:5200');
    },
  );
});

test('l’elenco degli account di test è chiuso nel bundle', async () => {
  process.env.TD_RUNTIME = PRODUCTION_BUNDLE_RUNTIME;
  process.env.NODE_ENV = 'Development';
  const { default: bootstrapRoutes } = await import('../routes/bootstrap.routes');
  await withApp(
    (app) => app.use('/api/bootstrap', bootstrapRoutes),
    async (base) => {
      const res = await fetch(`${base}/api/bootstrap/test-accounts`);
      const body = (await res.json()) as { success: boolean; data?: unknown; error: string };
      assert.equal(res.status, 403);
      assert.equal(body.error, 'Endpoint non disponibile in produzione.');
      assert.equal(body.data, undefined);
    },
  );
});

test('una PORT non valida ferma listen prima dell’ascolto', async () => {
  const previousPort = process.env.PORT;
  process.env.PORT = 'abc';
  try {
    const { listen } = await import('../createApp');
    assert.throws(() => listen(express()), /PORT deve essere un intero tra 1 e 65535/);
  } finally {
    if (previousPort === undefined) delete process.env.PORT;
    else process.env.PORT = previousPort;
  }
});

test('in produzione un API sconosciuta è 404 JSON e un asset mancante non è la SPA', async () => {
  const previousPort = process.env.PORT;
  delete process.env.PORT;
  process.env.NODE_ENV = 'production';
  let server: ReturnType<express.Express['listen']> | undefined;
  let failure: unknown;
  let closeError: unknown;
  try {
    const { createApp } = await import('../createApp');
    const app = createApp();
    server = app.listen(0);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error('listen timeout')), 5000);
      const finish = (error?: Error) => {
        clearTimeout(timer);
        server?.off('listening', onListening);
        server?.off('error', onError);
        if (error) reject(error);
        else resolve();
      };
      const onListening = () => finish();
      const onError = (error: Error) => finish(error);
      server?.once('listening', onListening);
      server?.once('error', onError);
    });
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('listen address');
    }
    const base = `http://127.0.0.1:${address.port}`;
    const api = await fetch(`${base}/api/nonesiste`);
    const apiBody = (await api.json()) as { success: boolean; error: string };
    assert.equal(api.status, 404);
    assert.equal(apiBody.error, 'Endpoint non trovato.');

    const asset = await fetch(`${base}/assets/mancante.js`);
    const assetBody = await asset.text();
    assert.equal(asset.status, 404);
    assert.equal(assetBody.includes('id="root"'), false);

    const page = await fetch(`${base}/`);
    const html = await page.text();
    assert.equal(page.status, 200);
    assert.equal(html.includes('id="root"'), true);

    const preflight = await fetch(`${base}/api/health`, {
      method: 'OPTIONS',
      headers: {
        origin: 'https://example.invalid',
        'access-control-request-method': 'GET',
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), null);
  } catch (error) {
    failure = error;
  } finally {
    const listening = server;
    if (listening) {
      try {
        await closeHttpServer(listening);
      } catch (error) {
        closeError = error;
      }
    }
    restore('PORT', previousPort);
    restore('NODE_ENV', previousNodeEnv);
    restore('TD_RUNTIME', previousRuntime);
  }
  const problems: string[] = [];
  if (failure instanceof Error) problems.push(failure.message);
  else if (failure !== undefined) problems.push(String(failure));
  if (closeError instanceof Error) problems.push(closeError.message);
  if (problems.length > 0) throw new Error(problems.join('\n'));
});

async function fingerprint(file: string): Promise<string | null> {
  try {
    const bytes = await readFile(file);
    return createHash('sha256').update(bytes).digest('hex');
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
    if (code === 'ENOENT') return null;
    throw error;
  }
}

test('senza index.html una route frontend risponde 503', async () => {
  // createApp risolve dist da process.cwd() al primo import del modulo.
  // Un altro processo, con una directory di lavoro temporanea, non tocca il dist condiviso.
  const indexFile = path.resolve('dist/index.html');
  const before = await fingerprint(indexFile);
  const workspace = await mkdtemp(path.join(tmpdir(), 'td-frontend-missing-'));
  const scriptPath = path.join(workspace, 'missing-index.mjs');
  const createAppUrl = pathToFileURL(path.resolve('server/createApp.ts')).href;
  const tsxLoader = pathToFileURL(path.resolve('node_modules/tsx/dist/loader.mjs')).href;
  const script = `import assert from 'node:assert/strict';

delete process.env.PORT;
process.env.NODE_ENV = 'production';
const { createApp } = await import(${JSON.stringify(createAppUrl)});
const app = createApp();
const server = app.listen(0);
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('listen timeout')), 5000);
    server.once('listening', () => {
      clearTimeout(timer);
      resolve();
    });
    server.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('listen address');
  const page = await fetch('http://127.0.0.1:' + address.port + '/');
  const text = await page.text();
  assert.equal(page.status, 503);
  assert.equal(page.headers.get('content-type')?.startsWith('text/plain'), true);
  assert.equal(text, 'Frontend build non disponibile.');
} finally {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      reject(new Error('Timeout di chiusura: la chiusura non è stata confermata.'));
    }, 5000);
    server.close((error) => {
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    });
  });
}
`;
  let childError: unknown;
  let cleanupError: unknown;
  try {
    await mkdir(path.join(workspace, 'dist'));
    await writeFile(scriptPath, script);
    await runChild(['--import', tsxLoader, scriptPath], workspace, 15000, 'frontend assente');
  } catch (error) {
    childError = error;
  } finally {
    try {
      await rm(workspace, { recursive: true, force: true });
    } catch (error) {
      cleanupError = error;
    }
  }
  const after = await fingerprint(indexFile);
  assert.equal(after, before);
  if (cleanupError instanceof Error) throw cleanupError;
  if (childError instanceof Error) throw childError;
  if (childError !== undefined) throw new Error(String(childError));
});
