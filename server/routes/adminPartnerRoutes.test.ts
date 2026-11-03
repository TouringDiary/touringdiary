import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import express from 'express';

type RowResult = { data: unknown; error: { message: string } | null };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function recordField(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

const db = {
  profileRead: { data: null, error: null } as RowResult,
  profileWrite: { error: null } as { error: { message: string; code?: string } | null },
  createUserCalls: 0,
  createUserArgs: null as unknown,
  inserts: [] as { table: string; payload: unknown }[],
  upserts: [] as { table: string; payload: unknown; options: unknown }[],
  profileUpdates: [] as { payload: unknown; column: string; value: unknown }[],
  profileUpdateResult: {
    data: [{ id: 'user-1' }] as { id: string }[] | null,
    error: null as { message: string; code?: string } | null,
  },
  profileEmailReads: 0,
  secondEmailRead: null as RowResult | null,
  createUser: {
    data: { user: { id: 'user-1' } as { id: string } | null },
    error: null as { message?: string; status?: number } | null,
  },
  settingsRead: {
    data: {
      value: {
        amazon: {
          label: 'Amazon',
          api_config: {
            credentials: { access_key: 'stored-access', secret_key: 'stored-secret' },
          },
        },
      },
    },
    error: null,
  } as RowResult,
  settingsWrite: { data: [{ key: 'partner_integrations' }], error: null } as RowResult,
  lastUpdate: null as unknown,
  filters: [] as { table: string; column: string; value: unknown }[],
};

function query(table: string) {
  return {
    select() {
      return this;
    },
    eq(column: string, value: unknown) {
      db.filters.push({ table, column, value });
      return this;
    },
    maybeSingle: async () => {
      if (table !== 'profiles') return db.settingsRead;
      db.profileEmailReads += 1;
      if (db.secondEmailRead && db.profileEmailReads > 1) return db.secondEmailRead;
      return db.profileRead;
    },
    insert: async (payload: unknown) => {
      db.inserts.push({ table, payload });
      return db.profileWrite;
    },
    upsert: async (payload: unknown, options?: unknown) => {
      db.upserts.push({ table, payload, options });
      return db.profileWrite;
    },
    update(payload: unknown) {
      return {
        eq(column: string, value: unknown) {
          db.filters.push({ table, column, value });
          if (table === 'profiles') {
            db.profileUpdates.push({ payload, column, value });
            return { select: async () => db.profileUpdateResult };
          }
          db.lastUpdate = payload;
          return { select: async () => db.settingsWrite };
        },
      };
    },
  };
}

const supabaseAdmin = {
  from: query,
  auth: {
    admin: {
      createUser: async (args: unknown) => {
        db.createUserCalls += 1;
        db.createUserArgs = args;
        return db.createUser;
      },
    },
  },
};

mock.module('../supabaseAdmin', {
  namedExports: {
    supabaseAdmin,
    supabaseClient: null,
  },
});

const storedSettings = {
  value: {
    amazon: {
      label: 'Amazon',
      api_config: {
        credentials: { access_key: 'stored-access', secret_key: 'stored-secret' },
      },
    },
  },
};

function resetDb(): void {
  db.profileRead = { data: null, error: null };
  db.profileWrite = { error: null };
  db.createUserCalls = 0;
  db.createUserArgs = null;
  db.inserts = [];
  db.upserts = [];
  db.profileUpdates = [];
  db.profileUpdateResult = { data: [{ id: 'user-1' }], error: null };
  db.profileEmailReads = 0;
  db.secondEmailRead = null;
  db.createUser = { data: { user: { id: 'user-1' } }, error: null };
  db.settingsRead = { data: storedSettings, error: null };
  db.settingsWrite = { data: [{ key: 'partner_integrations' }], error: null };
  db.lastUpdate = null;
  db.filters = [];
}

function assertCreateUser(expected: {
  email: string;
  fullName: string;
  firstName: string;
  lastName: string;
  role: string;
}): void {
  assert.equal(isRecord(db.createUserArgs), true);
  if (!isRecord(db.createUserArgs)) return;
  assert.equal(db.createUserArgs.email, expected.email);
  assert.equal(db.createUserArgs.password, createBody.password);
  assert.equal(db.createUserArgs.email_confirm, true);
  const metadata = db.createUserArgs.user_metadata;
  assert.equal(isRecord(metadata), true);
  if (!isRecord(metadata)) return;
  assert.equal(metadata.full_name, expected.fullName);
  assert.equal(metadata.firstName, expected.firstName);
  assert.equal(metadata.lastName, expected.lastName);
  assert.equal(metadata.role, expected.role);
}

function assertProfileUpdate(expected: {
  email: string;
  name: string;
  role: string;
  testAccount: boolean;
}): void {
  assert.equal(db.upserts.length, 0);
  assert.equal(db.inserts.length, 0);
  assert.equal(db.profileUpdates.length, 1);
  const call = db.profileUpdates[0];
  assert.ok(call);
  assert.equal(call.column, 'id');
  assert.equal(call.value, 'user-1');
  assert.equal(isRecord(call.payload), true);
  if (!isRecord(call.payload)) return;
  assert.equal(Object.hasOwn(call.payload, 'referral_code'), false);
  assert.equal(call.payload.email, expected.email);
  assert.equal(call.payload.name, expected.name);
  assert.equal(call.payload.role, expected.role);
  assert.equal(call.payload.status, 'active');
  assert.equal(call.payload.is_test_account, expected.testAccount);
}

function assertFilter(table: string, column: string, value: unknown): void {
  assert.equal(
    db.filters.some(
      (filter) => filter.table === table && filter.column === column && filter.value === value,
    ),
    true,
  );
}

// PATCH /cities/* e GET /profiles non hanno una regola che separi admin_limited
// da admin_all. Non c'è un test che imponga un 403 su quelle route.
// Mock unitario: riconosce solo due token di test. Non verifica la firma del JWT.
// Un Bearer sconosciuto, vuoto o malformato non diventa admin_all.
mock.module('../auth/tdAdmin', {
  namedExports: {
    isTdAdminRole: (value: string | null | undefined) =>
      value === 'admin_all' || value === 'admin_limited',
    readTdAdmin: async (req: { headers?: { authorization?: string | string[] } }) => {
      const raw = req.headers?.authorization;
      const header = Array.isArray(raw) ? raw[0] : raw;
      if (typeof header !== 'string') return null;
      const match = /^Bearer (\S+)$/.exec(header);
      const token = match?.[1];
      if (token === 'test-token') {
        return { userId: 'actor-1', role: 'admin_all' as const };
      }
      if (token === 'limited-token') {
        return { userId: 'actor-2', role: 'admin_limited' as const };
      }
      return null;
    },
  },
});

type HttpServer = ReturnType<express.Express['listen']>;
type ServerListener = (() => void) | ((error: Error) => void);

function hasRemoveListener(server: object): server is {
  removeListener(event: 'listening' | 'error', listener: ServerListener): void;
} {
  return 'removeListener' in server && typeof server.removeListener === 'function';
}

function removeServerListener(
  server: HttpServer,
  event: 'listening' | 'error',
  listener: ServerListener,
): void {
  if (!hasRemoveListener(server)) {
    throw new Error('removeListener non disponibile');
  }
  server.removeListener(event, listener);
}

function closeServer(server: HttpServer): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      reject(new Error('close timeout: la chiusura non è stata confermata.'));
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

async function listen(app: express.Express): Promise<{ base: string; close: () => Promise<void> }> {
  const server = app.listen(0);
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error('listen timeout')), 5000);
      const finish = (error?: Error) => {
        clearTimeout(timer);
        removeServerListener(server, 'listening', onListening);
        removeServerListener(server, 'error', onError);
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
    return {
      base: `http://127.0.0.1:${address.port}`,
      close: () => closeServer(server),
    };
  } catch (listenError) {
    try {
      await closeServer(server);
    } catch (closeError) {
      throw new AggregateError(
        [listenError, closeError],
        'listen non riuscito e il server non si è chiuso',
      );
    }
    throw listenError;
  }
}

const createBody = {
  email: 'person@example.com',
  password: 'not-a-real-secret',
  name: 'Persona Prova',
};

function authHeaders(json = false): Record<string, string> {
  return {
    authorization: 'Bearer test-token',
    ...(json ? { 'content-type': 'application/json' } : {}),
  };
}

test('route amministrative partner', { concurrency: 1 }, async (t) => {
  const { default: adminRoutes } = await import('./admin.routes');
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  const running = await listen(app);

  t.after(async () => {
    await running.close();
  });
  t.beforeEach(() => {
    resetDb();
  });
  t.afterEach(() => {
    resetDb();
  });

  await t.test('senza Bearer la richiesta è rifiutata', async () => {
    const response = await fetch(`${running.base}/api/admin/partner-integrations`);
    const body = (await response.json()) as { error: string };
    assert.equal(response.status, 401);
    assert.equal(body.error, 'Autenticazione amministratore richiesta.');
    assert.equal(JSON.stringify(body).includes('stored-secret'), false);
    assert.equal(JSON.stringify(body).includes('stored-access'), false);
  });

  await t.test('un Bearer non riconosciuto non esegue operazioni amministrative', async () => {
    const rejectedAuth = {
      authorization: 'Bearer not-a-test-token',
      'content-type': 'application/json',
    };
    const created = await fetch(`${running.base}/api/admin/create-user`, {
      method: 'POST',
      headers: rejectedAuth,
      body: JSON.stringify(createBody),
    });
    const createdBody = (await created.json()) as { error: string };
    assert.equal(created.status, 401);
    assert.equal(createdBody.error, 'Autenticazione amministratore richiesta.');
    assert.equal(db.createUserCalls, 0);
    assert.equal(db.inserts.length, 0);

    const saved = await fetch(`${running.base}/api/admin/partner-integrations`, {
      method: 'PUT',
      headers: rejectedAuth,
      body: JSON.stringify({ amazon: { label: 'Amazon' } }),
    });
    const savedBody = (await saved.json()) as { error: string };
    assert.equal(saved.status, 401);
    assert.equal(savedBody.error, 'Autenticazione amministratore richiesta.');
    assert.equal(db.lastUpdate, null);
    assert.equal(db.createUserCalls, 0);
    assert.equal(db.inserts.length, 0);
  });

  await t.test('la lettura del profilo fallita non crea l’utente Auth', async () => {
    db.profileRead = { data: null, error: { message: 'db down' } };
    const response = await fetch(`${running.base}/api/admin/create-user`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify(createBody),
    });
    const body = (await response.json()) as { error: string };
    assert.equal(response.status, 500);
    assert.equal(body.error, 'User creation failed');
    assert.equal(body.error.includes('db down'), false);
    assert.equal(db.createUserCalls, 0);
    assertFilter('profiles', 'email', createBody.email);
  });

  await t.test('un profilo già presente non crea un secondo utente Auth', async () => {
    db.profileRead = { data: { id: 'profile-esistente', email: createBody.email }, error: null };
    const response = await fetch(`${running.base}/api/admin/create-user`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify(createBody),
    });
    const body = (await response.json()) as { success: boolean; error: string };
    assert.equal(response.status, 409);
    assert.equal(body.success, false);
    assert.equal(body.error, 'Esiste già un profilo con questa email.');
    assert.equal(db.createUserCalls, 0);
    assertFilter('profiles', 'email', createBody.email);
  });

  await t.test('un ruolo non consentito non crea l’utente Auth', async () => {
    const response = await fetch(`${running.base}/api/admin/create-user`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer limited-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ ...createBody, role: 'admin_all' }),
    });
    const body = (await response.json()) as { success: boolean; error: string };
    assert.equal(response.status, 403);
    assert.equal(body.success, false);
    assert.equal(body.error, 'Ruolo non consentito per questo amministratore.');
    assert.equal(db.createUserCalls, 0);
  });

  await t.test('un’email già registrata in Auth non dichiara successo', async () => {
    db.createUser = {
      data: { user: null },
      error: { message: 'already registered', status: 409 },
    };
    const response = await fetch(`${running.base}/api/admin/create-user`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify(createBody),
    });
    const body = (await response.json()) as { success: boolean; error: string };
    assert.equal(response.status, 409);
    assert.equal(
      body.error,
      'Utente di autenticazione già presente. Il profilo con questa email non risulta.',
    );
    assert.equal(JSON.stringify(body).includes('provider'), false);
    assert.equal(db.createUserCalls, 1);
  });

  await t.test('un errore infrastrutturale di Auth non è un errore di input', async () => {
    db.createUser = { data: { user: null }, error: { message: 'provider down' } };
    const response = await fetch(`${running.base}/api/admin/create-user`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify(createBody),
    });
    const body = (await response.json()) as { success: boolean; error: string };
    assert.equal(response.status, 500);
    assert.equal(body.error, 'User creation failed');
    assert.equal(JSON.stringify(body).includes('provider down'), false);
    assert.equal(db.createUserCalls, 1);
  });

  await t.test('un rifiuto 4xx di Auth resta un errore di input', async () => {
    db.createUser = {
      data: { user: null },
      error: { message: 'password criteria not met', status: 422 },
    };
    const response = await fetch(`${running.base}/api/admin/create-user`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify(createBody),
    });
    const body = (await response.json()) as { success: boolean; error: string };
    assert.equal(response.status, 400);
    assert.equal(body.error, 'User creation failed');
    assert.equal(JSON.stringify(body).includes('password criteria'), false);
    assert.equal(db.createUserCalls, 1);
  });

  await t.test('un errore di aggiornamento non dichiara successo e non cancella Auth', async () => {
    db.profileUpdateResult = { data: null, error: { message: 'write failed' } };
    const response = await fetch(`${running.base}/api/admin/create-user`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify(createBody),
    });
    const body = (await response.json()) as { success: boolean; error: string };
    assert.equal(response.status, 500);
    assert.equal(body.success, false);
    assert.equal(body.error.includes('write failed'), false);
    assert.equal(
      body.error,
      'Profilo non aggiornato. L’utente di autenticazione risulta già creato.',
    );
    assert.equal(db.createUserCalls, 1);
    assert.equal(db.profileUpdates.length, 1);
    assert.equal(db.inserts.length, 0);
    assert.equal(db.upserts.length, 0);
    assertFilter('profiles', 'email', createBody.email);
  });

  await t.test('il profilo creato dal trigger viene aggiornato senza referral_code', async () => {
    const response = await fetch(`${running.base}/api/admin/create-user`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({ ...createBody, isTestAccount: true }),
    });
    const body = (await response.json()) as { success: boolean; user: { id: string } };
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.user.id, 'user-1');
    assertProfileUpdate({
      email: createBody.email,
      name: createBody.name,
      role: 'user',
      testAccount: true,
    });
  });

  await t.test('senza riga del trigger l’inserimento non invia referral_code', async () => {
    db.profileUpdateResult = { data: [], error: null };
    const response = await fetch(`${running.base}/api/admin/create-user`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify(createBody),
    });
    const body = (await response.json()) as { success: boolean };
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(db.inserts.length, 1);
    const call = db.inserts[0];
    assert.ok(call);
    assert.equal(isRecord(call.payload), true);
    if (!isRecord(call.payload)) return;
    assert.equal(Object.hasOwn(call.payload, 'referral_code'), false);
    assert.equal(call.payload.id, 'user-1');
    assert.equal(call.payload.xp, 0);
  });

  await t.test('il conflitto sull’inserimento di recupero non è un successo', async () => {
    db.profileUpdateResult = { data: [], error: null };
    db.profileWrite = { error: { message: 'duplicate key', code: '23505' } };
    const response = await fetch(`${running.base}/api/admin/create-user`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify(createBody),
    });
    const body = (await response.json()) as { success: boolean; error: string };
    assert.equal(response.status, 409);
    assert.equal(body.success, false);
    assert.equal(
      body.error,
      'Profilo non scritto dopo la creazione Auth. Il codice referral non è stato impostato dalla route.',
    );
    assert.equal(body.error.includes('duplicate key'), false);
    assert.equal(db.createUserCalls, 1);
    assert.equal(db.upserts.length, 0);
  });

  await t.test(
    'due letture concorrenti della stessa email non creano due utenti Auth',
    async () => {
      // Contatore in-process del mock: non dimostra una transazione del database.
      db.secondEmailRead = {
        data: { id: 'profile-esistente', email: createBody.email },
        error: null,
      };
      const [first, second] = await Promise.all([
        fetch(`${running.base}/api/admin/create-user`, {
          method: 'POST',
          headers: authHeaders(true),
          body: JSON.stringify(createBody),
        }),
        fetch(`${running.base}/api/admin/create-user`, {
          method: 'POST',
          headers: authHeaders(true),
          body: JSON.stringify(createBody),
        }),
      ]);
      const statuses = [first.status, second.status].sort();
      assert.deepEqual(statuses, [200, 409]);
      assert.equal(db.createUserCalls, 1);
      assert.equal(db.upserts.length, 0);
    },
  );

  await t.test('un amministratore limitato crea solo un utente ordinario', async () => {
    const response = await fetch(`${running.base}/api/admin/create-user`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer limited-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ ...createBody, role: 'user', privileges: ['admin_all'] }),
    });
    const body = (await response.json()) as { success: boolean; user: { id: string } };
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(db.createUserCalls, 1);
    assertProfileUpdate({
      email: createBody.email,
      name: createBody.name,
      role: 'user',
      testAccount: false,
    });
  });

  await t.test('un amministratore limitato non crea ruoli privilegiati', async () => {
    for (const role of ['business', 'admin_limited', 'admin_all', 'ADMIN_ALL', 12]) {
      db.createUserCalls = 0;
      db.inserts = [];
      const response = await fetch(`${running.base}/api/admin/create-user`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer limited-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ ...createBody, role }),
      });
      const body = (await response.json()) as { success: boolean; error: string };
      assert.equal(response.status, 403);
      assert.equal(body.success, false);
      assert.equal(body.error, 'Ruolo non consentito per questo amministratore.');
      assert.equal(db.createUserCalls, 0);
      assert.equal(db.inserts.length, 0);
    }
  });

  await t.test('un amministratore limitato non legge né salva le integrazioni', async () => {
    const headers = {
      authorization: 'Bearer limited-token',
      'content-type': 'application/json',
    };
    const read = await fetch(`${running.base}/api/admin/partner-integrations`, { headers });
    const readBody = (await read.json()) as { success: boolean; error: string };
    assert.equal(read.status, 403);
    assert.equal(readBody.error, 'Operazione riservata al proprietario.');
    assert.equal(JSON.stringify(readBody).includes('stored-secret'), false);
    assert.equal(JSON.stringify(readBody).includes('stored-access'), false);

    const write = await fetch(`${running.base}/api/admin/partner-integrations`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        value: {
          amazon: { api_config: { credentials: { access_key: 'new', secret_key: '' } } },
        },
      }),
    });
    const writeBody = (await write.json()) as { success: boolean; error: string };
    assert.equal(write.status, 403);
    assert.equal(writeBody.error, 'Operazione riservata al proprietario.');
    assert.equal(db.lastUpdate, null);
    assert.equal(
      db.filters.some((filter) => filter.table === 'global_settings'),
      false,
    );
  });

  await t.test('isTestAccount non booleano non crea l’utente Auth', async () => {
    const response = await fetch(`${running.base}/api/admin/create-user`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({ ...createBody, isTestAccount: 'yes' }),
    });
    const body = (await response.json()) as { success: boolean; error: string };
    assert.equal(response.status, 400);
    assert.equal(body.success, false);
    assert.equal(body.error, 'isTestAccount non valido.');
    assert.equal(db.createUserCalls, 0);
    assert.equal(db.upserts.length, 0);
  });

  await t.test('un nome composto solo da spazi non crea l’utente Auth', async () => {
    const response = await fetch(`${running.base}/api/admin/create-user`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({ ...createBody, name: '   ', firstName: '  ', lastName: ' ' }),
    });
    const body = (await response.json()) as { success: boolean; error: string };
    assert.equal(response.status, 400);
    assert.equal(body.success, false);
    assert.equal(body.error, 'Missing required fields (email, password, and a name format)');
    assert.equal(db.createUserCalls, 0);
    assert.equal(db.createUserArgs, null);
    assert.equal(db.upserts.length, 0);
    assert.equal(db.filters.length, 0);
  });

  await t.test(
    'la creazione normalizza email e nome e collega il profilo all’utente Auth',
    async () => {
      const response = await fetch(`${running.base}/api/admin/create-user`, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          email: '  Person@Example.com ',
          password: createBody.password,
          name: '  Ada Lovelace  ',
          role: 'business',
          isTestAccount: true,
        }),
      });
      const body = (await response.json()) as {
        success: boolean;
        user: { id: string; email: string; name: string };
      };
      assert.equal(response.status, 200);
      assert.equal(body.success, true);
      assert.equal(body.user.id, 'user-1');
      assert.equal(body.user.email, 'person@example.com');
      assert.equal(body.user.name, 'Ada Lovelace');
      assert.equal(db.createUserCalls, 1);
      assertCreateUser({
        email: 'person@example.com',
        fullName: 'Ada Lovelace',
        firstName: '',
        lastName: '',
        role: 'business',
      });
      assertProfileUpdate({
        email: 'person@example.com',
        name: 'Ada Lovelace',
        role: 'business',
        testAccount: true,
      });
      assertFilter('profiles', 'email', 'person@example.com');
    },
  );

  await t.test('senza name usa firstName e lastName e il ruolo predefinito è user', async () => {
    const response = await fetch(`${running.base}/api/admin/create-user`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({
        email: createBody.email,
        password: createBody.password,
        firstName: '  Ada ',
        lastName: ' Lovelace ',
      }),
    });
    const body = (await response.json()) as { success: boolean; user: { name: string } };
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.user.name, 'Ada Lovelace');
    assertCreateUser({
      email: createBody.email,
      fullName: 'Ada Lovelace',
      firstName: 'Ada',
      lastName: 'Lovelace',
      role: 'user',
    });
    assertProfileUpdate({
      email: createBody.email,
      name: 'Ada Lovelace',
      role: 'user',
      testAccount: false,
    });
    assertFilter('profiles', 'email', createBody.email);
  });

  await t.test('un payload array è rifiutato', async () => {
    const response = await fetch(`${running.base}/api/admin/partner-integrations`, {
      method: 'PUT',
      headers: authHeaders(true),
      body: JSON.stringify({ value: [{ id: 'amazon' }] }),
    });
    const body = (await response.json()) as { error: string };
    assert.equal(response.status, 400);
    assert.equal(body.error, 'Valore integrazioni non valido.');
    assert.equal(db.lastUpdate, null);
  });

  await t.test('la configurazione assente non viene creata', async () => {
    db.settingsRead = { data: null, error: null };
    const response = await fetch(`${running.base}/api/admin/partner-integrations`, {
      method: 'PUT',
      headers: authHeaders(true),
      body: JSON.stringify({ value: { amazon: { label: 'Amazon' } } }),
    });
    const body = (await response.json()) as { error: string };
    assert.equal(response.status, 404);
    assert.equal(body.error, 'Configurazione integrazioni assente.');
    assert.equal(db.lastUpdate, null);
    assertFilter('global_settings', 'key', 'partner_integrations');
  });

  await t.test('un errore di lettura non espone il messaggio del database', async () => {
    db.settingsRead = { data: null, error: { message: 'read failed' } };
    const response = await fetch(`${running.base}/api/admin/partner-integrations`, {
      method: 'PUT',
      headers: authHeaders(true),
      body: JSON.stringify({ value: { amazon: { label: 'Amazon' } } }),
    });
    const body = (await response.json()) as { error: string };
    assert.equal(response.status, 500);
    assert.equal(body.error, 'Salvataggio integrazioni non riuscito.');
    assert.equal(body.error.includes('read failed'), false);
  });

  await t.test('un errore di scrittura non espone il messaggio del database', async () => {
    db.settingsWrite = { data: null, error: { message: 'write failed' } };
    const response = await fetch(`${running.base}/api/admin/partner-integrations`, {
      method: 'PUT',
      headers: authHeaders(true),
      body: JSON.stringify({ value: { amazon: { label: 'Amazon' } } }),
    });
    const body = (await response.json()) as { error: string };
    assert.equal(response.status, 500);
    assert.equal(body.error, 'Salvataggio integrazioni non riuscito.');
    assert.equal(body.error.includes('write failed'), false);
  });

  await t.test('un aggiornamento senza riga modificata è 404', async () => {
    db.settingsWrite = { data: [], error: null };
    const response = await fetch(`${running.base}/api/admin/partner-integrations`, {
      method: 'PUT',
      headers: authHeaders(true),
      body: JSON.stringify({ value: { amazon: { label: 'Amazon' } } }),
    });
    const body = (await response.json()) as { error: string };
    assert.equal(response.status, 404);
    assert.equal(body.error, 'Configurazione integrazioni assente.');
    assert.equal(
      db.filters.filter((filter) => filter.table === 'global_settings' && filter.column === 'key')
        .length,
      2,
    );
  });

  await t.test('un errore di lettura della configurazione non espone il database', async () => {
    db.settingsRead = { data: null, error: { message: 'select failed' } };
    const response = await fetch(`${running.base}/api/admin/partner-integrations`, {
      headers: authHeaders(),
    });
    const body = (await response.json()) as { error: string };
    assert.equal(response.status, 500);
    assert.equal(body.error, 'Lettura integrazioni non disponibile.');
    assert.equal(body.error.includes('select failed'), false);
    assertFilter('global_settings', 'key', 'partner_integrations');
  });

  await t.test('la risposta non contiene i segreti memorizzati', async () => {
    const response = await fetch(`${running.base}/api/admin/partner-integrations`, {
      headers: authHeaders(),
    });
    const body: unknown = await response.json();
    assert.equal(response.status, 200);
    const serialized = JSON.stringify(body);
    assert.equal(serialized.includes('stored-secret'), false);
    assert.equal(serialized.includes('stored-access'), false);
    assert.equal(serialized.includes('access_key'), false);
    assert.equal(serialized.includes('secret_key'), false);
    assert.equal(serialized.includes('api_key'), false);
    assertFilter('global_settings', 'key', 'partner_integrations');
  });

  await t.test('un campo non correlato conserva api e non rimanda il segreto', async () => {
    db.settingsRead = {
      data: {
        value: {
          getyourguide: {
            label: 'GetYourGuide',
            enabled: true,
            api: {
              base_url: 'https://example.invalid/guide',
              auth_type: 'header',
              credentials: { api_key: 'guide-key-fixture' },
            },
          },
        },
      },
      error: null,
    };
    const response = await fetch(`${running.base}/api/admin/partner-integrations`, {
      method: 'PUT',
      headers: authHeaders(true),
      body: JSON.stringify({
        value: { getyourguide: { label: 'GYG', enabled: false } },
      }),
    });
    const body = (await response.json()) as { success: boolean };
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(JSON.stringify(body).includes('guide-key-fixture'), false);
    const written = recordField(recordField(db.lastUpdate, 'value'), 'getyourguide');
    const api = recordField(written, 'api');
    assert.equal(recordField(api, 'base_url'), 'https://example.invalid/guide');
    assert.equal(recordField(api, 'auth_type'), 'header');
    assert.equal(recordField(recordField(api, 'credentials'), 'api_key'), 'guide-key-fixture');
  });

  await t.test('una credenziale vuota conserva quella memorizzata', async () => {
    const response = await fetch(`${running.base}/api/admin/partner-integrations`, {
      method: 'PUT',
      headers: authHeaders(true),
      body: JSON.stringify({
        value: {
          amazon: {
            label: 'Amazon IT',
            api_config: { credentials: { access_key: '', secret_key: '   ' } },
          },
        },
      }),
    });
    const body = (await response.json()) as { success: boolean };
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(JSON.stringify(body).includes('stored-secret'), false);
    const payload: unknown = db.lastUpdate;
    const value = recordField(payload, 'value');
    const amazon = recordField(value, 'amazon');
    const apiConfig = recordField(amazon, 'api_config');
    const credentials = recordField(apiConfig, 'credentials');
    assert.equal(isRecord(credentials), true);
    if (!isRecord(credentials)) return;
    assert.equal(credentials.access_key, 'stored-access');
    assert.equal(credentials.secret_key, 'stored-secret');
    assert.equal(recordField(amazon, 'label'), 'Amazon IT');
    assertFilter('global_settings', 'key', 'partner_integrations');
    assert.equal(
      db.filters.filter((filter) => filter.table === 'global_settings' && filter.column === 'key')
        .length,
      2,
    );
  });
});
