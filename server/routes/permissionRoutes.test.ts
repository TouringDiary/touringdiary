import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { mock, test } from 'node:test';
import express from 'express';

const OWNER = '11111111-1111-1111-1111-111111111111';
const LIMITED = '22222222-2222-2222-2222-222222222222';
const OTHER = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const PRIVILEGED = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

const GUEST = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const ABSENT = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const BLANK = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

const state = {
  allow: new Set<string>(),
  upserts: [] as { table: string; payload: unknown }[],
  updates: [] as { table: string; payload: unknown }[],
  deletes: [] as { table: string; filters: Record<string, unknown>; removed: number }[],
  authDeletes: [] as string[],
  overrides: [] as { user_id: string; code: string; granted: boolean }[],
  profileReadError: false,
  upsertError: false,
  deleteError: false,
  throwFrom: false,
  rpcError: false,
  defaultsReadError: false,
  updateError: false,
  updateEmpty: false,
  authConflict: false,
  insertCode: null as string | null,
  profiles: [
    { id: OTHER, role: 'user' },
    { id: LIMITED, role: 'admin_limited' },
    { id: OWNER, role: 'admin_all' },
    { id: PRIVILEGED, role: 'admin_all' },
    { id: GUEST, role: 'guest' },
    { id: BLANK, role: null },
  ] as { id: string; role: string | null }[],
};

function reset(): void {
  state.allow = new Set([`${OWNER}:ADM-USR-VIEW`, `${OWNER}:ADM-USR-FULL`]);
  state.upserts = [];
  state.updates = [];
  state.deletes = [];
  state.authDeletes = [];
  state.overrides = [];
  state.profileReadError = false;
  state.upsertError = false;
  state.deleteError = false;
  state.throwFrom = false;
  state.rpcError = false;
  state.defaultsReadError = false;
  state.updateError = false;
  state.updateEmpty = false;
  state.authConflict = false;
  state.insertCode = null;
  state.profiles = [
    { id: OTHER, role: 'user' },
    { id: LIMITED, role: 'admin_limited' },
    { id: OWNER, role: 'admin_all' },
    { id: PRIVILEGED, role: 'admin_all' },
    { id: GUEST, role: 'guest' },
    { id: BLANK, role: null },
  ];
}

function from(table: string) {
  if (state.throwFrom) throw new Error('rete supabase');
  const filters: Record<string, unknown> = {};
  const profileRows = () => {
    if (typeof filters.id === 'string') {
      return state.profiles.filter((row) => row.id === filters.id);
    }
    if (typeof filters.email === 'string') return [];
    return state.profiles;
  };
  const listResult = () => {
    if (table === 'role_permission_defaults') {
      return { data: [{ role: 'user', code: 'ITN-PLAN-SELF', granted: true }], error: null };
    }
    if (table === 'user_permission_overrides') {
      const rows = state.overrides.filter((row) =>
        typeof filters.user_id === 'string' ? row.user_id === filters.user_id : true,
      );
      return {
        data: rows.map((row) => ({ code: row.code, granted: row.granted })),
        error: null,
      };
    }
    if (table === 'profiles') return { data: profileRows(), error: null };
    return { data: null, error: { message: 'tabella inattesa' } };
  };
  const builder = {
    select() {
      return builder;
    },
    eq(column: string, value: unknown) {
      filters[column] = value;
      return builder;
    },
    maybeSingle: async () => {
      if (table === 'profiles' && state.profileReadError) {
        return { data: null, error: { message: 'db' } };
      }
      if (table !== 'profiles') return { data: null, error: { message: 'tabella inattesa' } };
      const rows = profileRows();
      if (rows.length > 1) return { data: null, error: { message: 'più di una riga' } };
      return { data: rows[0] ?? null, error: null };
    },
    upsert(payload: unknown) {
      state.upserts.push({ table, payload });
      return {
        select: async () => {
          if (state.upsertError) return { data: null, error: { message: 'db' } };
          return { data: [payload], error: null };
        },
      };
    },
    insert(payload: unknown) {
      if (state.insertCode) {
        return Promise.resolve({ error: { code: state.insertCode, message: 'conflict' } });
      }
      state.upserts.push({ table, payload });
      return Promise.resolve({ error: null });
    },
    update(payload: unknown) {
      state.updates.push({ table, payload });
      return {
        eq(column: string, value: unknown) {
          filters[column] = value;
          return {
            select: async () => {
              if (state.updateError) return { data: null, error: { message: 'db' } };
              if (state.updateEmpty) return { data: [], error: null };
              return { data: [{ id: value }], error: null };
            },
          };
        },
      };
    },
    delete() {
      return {
        eq(column: string, value: unknown) {
          filters[column] = value;
          return {
            eq(column2: string, value2: unknown) {
              filters[column2] = value2;
              if (state.deleteError) return Promise.resolve({ error: { message: 'db' } });
              const removed =
                table === 'user_permission_overrides'
                  ? state.overrides.filter(
                      (row) => row.user_id === filters.user_id && row.code === filters.code,
                    ).length
                  : 0;
              if (table === 'user_permission_overrides') {
                state.overrides = state.overrides.filter(
                  (row) => !(row.user_id === filters.user_id && row.code === filters.code),
                );
              }
              state.deletes.push({ table, filters: { ...filters }, removed });
              return Promise.resolve({ error: null });
            },
            select: async () => {
              if (state.deleteError) return { data: null, error: { message: 'db' } };
              const rows = table === 'profiles' ? profileRows().map((row) => ({ id: row.id })) : [];
              if (table === 'profiles') {
                state.profiles = state.profiles.filter((row) => row.id !== filters.id);
              }
              state.deletes.push({ table, filters: { ...filters }, removed: rows.length });
              return { data: rows, error: null };
            },
          };
        },
      };
    },
    // Il mock deve essere attendibile come il builder di supabase.
    // biome-ignore lint/suspicious/noThenProperty: builder finto, non una Promise accidentale
    then(onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) {
      if (table === 'role_permission_defaults' && state.defaultsReadError) {
        return Promise.resolve({ data: null, error: { message: 'db' } }).then(
          onFulfilled,
          onRejected,
        );
      }
      return Promise.resolve(listResult()).then(onFulfilled, onRejected);
    },
  };
  return builder;
}

mock.module('../supabaseAdmin', {
  namedExports: {
    supabaseAdmin: {
      from,
      auth: {
        admin: {
          deleteUser: async (id: string) => {
            state.authDeletes.push(id);
            return { data: { user: null }, error: null };
          },
          createUser: async () => {
            if (state.authConflict) {
              return {
                data: { user: null },
                error: { message: 'already registered', status: 409 },
              };
            }
            return {
              data: { user: { id: 'ffffffff-ffff-ffff-ffff-ffffffffffff' } },
              error: null,
            };
          },
        },
      },
      rpc: async (_name: string, args: { p_uid?: string; p_code?: string }) => {
        if (state.rpcError) return { data: null, error: { message: 'rpc' } };
        const direct = state.allow.has(`${args.p_uid}:${args.p_code}`);
        const implied =
          args.p_code === 'ADM-USR-VIEW' && state.allow.has(`${args.p_uid}:ADM-USR-FULL`);
        return { data: direct || implied, error: null };
      },
    },
    supabaseClient: null,
  },
});

mock.module('../auth/tdAdmin', {
  namedExports: {
    isTdAdminRole: (value: string | null | undefined) =>
      value === 'admin_all' || value === 'admin_limited',
    readTdAdmin: async (req: { headers?: { authorization?: string | string[] } }) => {
      const raw = req.headers?.authorization;
      const header = Array.isArray(raw) ? raw[0] : raw;
      if (header === 'Bearer test-token') return { userId: OWNER, role: 'admin_all' as const };
      if (header === 'Bearer limited-token') {
        return { userId: LIMITED, role: 'admin_limited' as const };
      }
      return null;
    },
  },
});

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function ownerHeaders(): Record<string, string> {
  return { authorization: 'Bearer test-token', 'content-type': 'application/json' };
}

function limitedHeaders(): Record<string, string> {
  return { authorization: 'Bearer limited-token', 'content-type': 'application/json' };
}

test('route della matrice permessi', { concurrency: 1 }, async (t) => {
  const { default: adminRoutes } = await import('./admin.routes');
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('listen');
  const base = `http://127.0.0.1:${address.port}`;
  t.after(async () => {
    await closeServer(server);
  });
  t.beforeEach(() => {
    reset();
  });

  await t.test('senza identità la matrice è rifiutata', async () => {
    const response = await fetch(`${base}/api/admin/permissions/defaults`, { method: 'PUT' });
    assert.equal(response.status, 401);
    assert.equal(state.upserts.length, 0);
    assert.equal(state.updates.length, 0);
    assert.equal(state.deletes.length, 0);
    assert.equal(state.authDeletes.length, 0);
  });

  await t.test('un Bearer sconosciuto non scrive', async () => {
    const response = await fetch(`${base}/api/admin/permissions/defaults`, {
      method: 'PUT',
      headers: { authorization: 'Bearer altro', 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'user', code: 'ITN-PLAN-SELF', granted: false }),
    });
    assert.equal(response.status, 401);
    assert.equal(state.upserts.length, 0);
  });

  await t.test('admin_limited non modifica i predefiniti amministrativi', async () => {
    const response = await fetch(`${base}/api/admin/permissions/defaults`, {
      method: 'PUT',
      headers: limitedHeaders(),
      body: JSON.stringify({ role: 'admin_all', code: 'ITN-PLAN-SELF', granted: false }),
    });
    assert.equal(response.status, 403);
    assert.equal(state.upserts.length, 0);
  });

  await t.test('admin_limited modifica il predefinito di user', async () => {
    const response = await fetch(`${base}/api/admin/permissions/defaults`, {
      method: 'PUT',
      headers: limitedHeaders(),
      body: JSON.stringify({ role: 'user', code: 'CMT-VOT', granted: false }),
    });
    assert.equal(response.status, 200);
    assert.equal(state.upserts.length, 1);
    assert.equal(JSON.stringify(state.upserts[0]?.payload).includes('admin_all'), false);
  });

  await t.test('admin_all salva il proprio override', async () => {
    const response = await fetch(`${base}/api/admin/permissions/overrides`, {
      method: 'PUT',
      headers: ownerHeaders(),
      body: JSON.stringify({ userId: OWNER, code: 'CMT-VOT', granted: false, role: 'user' }),
    });
    assert.equal(response.status, 200);
    const payload = state.upserts[0]?.payload;
    assert.equal(typeof payload === 'object' && payload !== null, true);
    if (typeof payload === 'object' && payload !== null) {
      assert.equal('role' in payload, false);
      assert.equal(Object.hasOwn(payload, 'user_id'), true);
    }
    assert.equal(state.updates.length, 0);
  });

  await t.test('admin_limited non salva il proprio override', async () => {
    const response = await fetch(`${base}/api/admin/permissions/overrides`, {
      method: 'PUT',
      headers: limitedHeaders(),
      body: JSON.stringify({ userId: LIMITED, code: 'CMT-VOT', granted: true }),
    });
    assert.equal(response.status, 403);
    assert.equal(state.upserts.length, 0);
  });

  await t.test('admin_limited salva l’override di un altro utente', async () => {
    const response = await fetch(`${base}/api/admin/permissions/overrides`, {
      method: 'PUT',
      headers: limitedHeaders(),
      body: JSON.stringify({ userId: OTHER, code: 'CMT-VOT', granted: true }),
    });
    assert.equal(response.status, 200);
  });

  await t.test('admin_limited non assegna un permesso amministrativo a un utente', async () => {
    const response = await fetch(`${base}/api/admin/permissions/overrides`, {
      method: 'PUT',
      headers: limitedHeaders(),
      body: JSON.stringify({ userId: OTHER, code: 'ADM-LYT-EDIT', granted: true }),
    });
    assert.equal(response.status, 403);
    assert.equal(state.upserts.length, 0);
  });

  await t.test(
    'admin_all non assegna un permesso amministrativo a un utente ordinario',
    async () => {
      const response = await fetch(`${base}/api/admin/permissions/overrides`, {
        method: 'PUT',
        headers: ownerHeaders(),
        body: JSON.stringify({ userId: OTHER, code: 'ADM-USR-FULL', granted: true }),
      });
      assert.equal(response.status, 403);
      assert.equal(state.upserts.length, 0);
    },
  );

  await t.test(
    'admin_all assegna un permesso amministrativo a un altro amministratore',
    async () => {
      const response = await fetch(`${base}/api/admin/permissions/overrides`, {
        method: 'PUT',
        headers: ownerHeaders(),
        body: JSON.stringify({ userId: LIMITED, code: 'ADM-LYT-EDIT', granted: true }),
      });
      assert.equal(response.status, 200);
      assert.equal(state.upserts.length, 1);
    },
  );

  await t.test(
    'admin_limited non accende un permesso amministrativo nel predefinito user',
    async () => {
      const response = await fetch(`${base}/api/admin/permissions/defaults`, {
        method: 'PUT',
        headers: limitedHeaders(),
        body: JSON.stringify({ role: 'user', code: 'ADM-CNT-MOD', granted: true }),
      });
      assert.equal(response.status, 403);
      assert.equal(state.upserts.length, 0);
    },
  );

  await t.test('un codice sconosciuto è rifiutato', async () => {
    const response = await fetch(`${base}/api/admin/permissions/defaults`, {
      method: 'PUT',
      headers: ownerHeaders(),
      body: JSON.stringify({ role: 'user', code: 'ADM-NON', granted: true }),
    });
    assert.equal(response.status, 400);
    assert.equal(state.upserts.length, 0);
    assert.equal(state.updates.length, 0);
    assert.equal(state.deletes.length, 0);
  });

  await t.test('un codice non operativo è rifiutato', async () => {
    const response = await fetch(`${base}/api/admin/permissions/defaults`, {
      method: 'PUT',
      headers: ownerHeaders(),
      body: JSON.stringify({ role: 'admin_all', code: 'ADM-CNT-FULL', granted: false }),
    });
    assert.equal(response.status, 400);
    assert.equal(state.upserts.length, 0);
  });

  await t.test('un identificativo non valido è rifiutato', async () => {
    const response = await fetch(`${base}/api/admin/permissions/overrides`, {
      method: 'PUT',
      headers: ownerHeaders(),
      body: JSON.stringify({ userId: 'non-uuid', code: 'CMT-VOT', granted: true }),
    });
    assert.equal(response.status, 400);
    assert.equal(state.upserts.length, 0);
    assert.equal(state.updates.length, 0);
    assert.equal(state.deletes.length, 0);
  });

  await t.test('lo stato non scrive il ruolo arrivato nel body', async () => {
    const response = await fetch(`${base}/api/admin/profiles/${OTHER}/status`, {
      method: 'PATCH',
      headers: ownerHeaders(),
      body: JSON.stringify({ status: 'suspended', role: 'admin_all' }),
    });
    assert.equal(response.status, 200);
    const payload = state.updates[0]?.payload;
    assert.equal(typeof payload === 'object' && payload !== null, true);
    if (typeof payload === 'object' && payload !== null) {
      assert.deepEqual(payload, { status: 'suspended' });
    }
  });

  await t.test('la lettura profili segue il permesso e non il solo ruolo', async () => {
    state.allow.delete(`${OWNER}:ADM-USR-VIEW`);
    state.allow.delete(`${OWNER}:ADM-USR-FULL`);
    const denied = await fetch(`${base}/api/admin/profiles`, {
      headers: { authorization: 'Bearer test-token' },
    });
    assert.equal(denied.status, 403);
    assert.equal(state.upserts.length, 0);
    assert.equal(state.updates.length, 0);
    assert.equal(state.deletes.length, 0);
    state.allow.add(`${OWNER}:ADM-USR-FULL`);
    const allowed = await fetch(`${base}/api/admin/profiles`, {
      headers: { authorization: 'Bearer test-token' },
    });
    assert.equal(allowed.status, 200);
  });

  await t.test('admin_limited non sospende un admin_all anche con il permesso', async () => {
    state.allow.add(`${LIMITED}:ADM-USR-FULL`);
    const response = await fetch(`${base}/api/admin/profiles/${PRIVILEGED}/status`, {
      method: 'PATCH',
      headers: limitedHeaders(),
      body: JSON.stringify({ status: 'suspended' }),
    });
    assert.equal(response.status, 403);
    assert.equal(state.updates.length, 0);
  });

  await t.test('una lettura profilo fallita non diventa utente assente', async () => {
    state.profileReadError = true;
    const response = await fetch(`${base}/api/admin/permissions/overrides/${OTHER}`, {
      headers: { authorization: 'Bearer test-token' },
    });
    assert.equal(response.status, 500);
  });

  await t.test('un profilo con ruolo vuoto non risulta assente', async () => {
    const response = await fetch(`${base}/api/admin/permissions/overrides`, {
      method: 'PUT',
      headers: ownerHeaders(),
      body: JSON.stringify({ userId: BLANK, code: 'CMT-VOT', granted: true }),
    });
    const body = (await response.json()) as { success?: boolean; error?: string };
    assert.equal(response.status, 409);
    assert.equal(body.success, false);
    assert.equal(body.error, 'Ruolo profilo non gestito dalla matrice.');
    assert.equal(state.upserts.length, 0);
  });

  await t.test('un ruolo fuori dalla matrice non riceve un override', async () => {
    const response = await fetch(`${base}/api/admin/permissions/overrides`, {
      method: 'PUT',
      headers: ownerHeaders(),
      body: JSON.stringify({ userId: GUEST, code: 'CMT-VOT', granted: true }),
    });
    assert.equal(response.status, 409);
    assert.equal(state.upserts.length, 0);
  });

  await t.test('un payload non oggetto è rifiutato', async () => {
    const response = await fetch(`${base}/api/admin/permissions/defaults`, {
      method: 'PUT',
      headers: ownerHeaders(),
      body: JSON.stringify(['user']),
    });
    assert.equal(response.status, 400);
    assert.equal(state.upserts.length, 0);
  });

  await t.test('un errore di upsert non conferma il salvataggio', async () => {
    state.upsertError = true;
    const response = await fetch(`${base}/api/admin/permissions/defaults`, {
      method: 'PUT',
      headers: ownerHeaders(),
      body: JSON.stringify({ role: 'user', code: 'CMT-VOT', granted: false }),
    });
    const body = (await response.json()) as { success?: boolean };
    assert.equal(response.status, 500);
    assert.equal(body.success, false);
  });

  await t.test('un’eccezione del client non conferma l’operazione', async () => {
    state.throwFrom = true;
    const response = await fetch(`${base}/api/admin/permissions/defaults`, {
      headers: { authorization: 'Bearer test-token' },
    });
    const body = (await response.json()) as { success?: boolean; error?: string };
    assert.equal(response.status, 500);
    assert.equal(body.success, false);
    assert.equal(body.error?.includes('rete supabase'), false);
  });

  await t.test('un permesso negato non sospende', async () => {
    state.allow.delete(`${OWNER}:ADM-USR-FULL`);
    const response = await fetch(`${base}/api/admin/profiles/${OTHER}/status`, {
      method: 'PATCH',
      headers: ownerHeaders(),
      body: JSON.stringify({ status: 'suspended' }),
    });
    const body = (await response.json()) as { success?: boolean; error?: string };
    assert.equal(response.status, 403);
    assert.equal(body.success, false);
    assert.equal(body.error, 'Permesso di gestione utenti assente.');
    assert.equal(state.updates.length, 0);
  });

  await t.test('un errore RPC non autorizza la sospensione', async () => {
    state.rpcError = true;
    const response = await fetch(`${base}/api/admin/profiles/${OTHER}/status`, {
      method: 'PATCH',
      headers: ownerHeaders(),
      body: JSON.stringify({ status: 'suspended' }),
    });
    const body = (await response.json()) as { success?: boolean; error?: string };
    assert.equal(response.status, 500);
    assert.equal(body.success, false);
    assert.equal(body.error, 'Verifica del permesso non disponibile.');
    assert.equal(state.updates.length, 0);
  });

  await t.test('un errore RPC non autorizza la lettura dei profili', async () => {
    state.rpcError = true;
    const response = await fetch(`${base}/api/admin/profiles`, {
      headers: { authorization: 'Bearer test-token' },
    });
    const body = (await response.json()) as { success?: boolean };
    assert.equal(response.status, 500);
    assert.equal(body.success, false);
  });

  await t.test('il proprietario non sospende il proprio profilo', async () => {
    const response = await fetch(`${base}/api/admin/profiles/${OWNER}/status`, {
      method: 'PATCH',
      headers: ownerHeaders(),
      body: JSON.stringify({ status: 'suspended' }),
    });
    assert.equal(response.status, 403);
    assert.equal(state.updates.length, 0);
  });

  await t.test('il proprietario non cancella il proprio profilo', async () => {
    const response = await fetch(`${base}/api/admin/profiles/${OWNER}`, {
      method: 'DELETE',
      headers: ownerHeaders(),
    });
    assert.equal(response.status, 403);
    assert.equal(state.deletes.length, 0);
    assert.equal(state.authDeletes.length, 0);
  });

  await t.test('la cancellazione toglie il profilo e non l’account Auth', async () => {
    const response = await fetch(`${base}/api/admin/profiles/${OTHER}`, {
      method: 'DELETE',
      headers: ownerHeaders(),
    });
    const body = (await response.json()) as { success?: boolean; id?: string };
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.id, OTHER);
    assert.equal(state.deletes[0]?.table, 'profiles');
    assert.equal(state.deletes[0]?.removed, 1);
    assert.equal(
      state.profiles.some((row) => row.id === OTHER),
      false,
    );
    assert.equal(state.authDeletes.length, 0);
  });

  await t.test('un errore di cancellazione del profilo non è un successo', async () => {
    state.deleteError = true;
    const response = await fetch(`${base}/api/admin/profiles/${OTHER}`, {
      method: 'DELETE',
      headers: ownerHeaders(),
    });
    const body = (await response.json()) as { success?: boolean };
    assert.equal(response.status, 500);
    assert.equal(body.success, false);
    assert.equal(state.deletes.length, 0);
    assert.equal(state.authDeletes.length, 0);
    assert.equal(
      state.profiles.some((row) => row.id === OTHER),
      true,
    );
  });

  await t.test('un profilo assente non risulta cancellato', async () => {
    const response = await fetch(`${base}/api/admin/profiles/${ABSENT}`, {
      method: 'DELETE',
      headers: ownerHeaders(),
    });
    const body = (await response.json()) as { success?: boolean; error?: string };
    assert.equal(response.status, 404);
    assert.equal(body.success, false);
    assert.equal(body.error, 'Utente non trovato.');
    assert.equal(state.deletes.length, 0);
    assert.equal(state.authDeletes.length, 0);
  });

  await t.test('admin_limited non cancella un admin_all', async () => {
    state.allow.add(`${LIMITED}:ADM-USR-FULL`);
    const response = await fetch(`${base}/api/admin/profiles/${PRIVILEGED}`, {
      method: 'DELETE',
      headers: limitedHeaders(),
    });
    assert.equal(response.status, 403);
    assert.equal(state.deletes.length, 0);
    assert.equal(state.authDeletes.length, 0);
  });

  await t.test('un errore di lettura dei predefiniti non è un divieto', async () => {
    state.defaultsReadError = true;
    const response = await fetch(`${base}/api/admin/permissions/defaults`, {
      headers: ownerHeaders(),
    });
    const body = (await response.json()) as { success?: boolean };
    assert.equal(response.status, 500);
    assert.equal(body.success, false);
  });

  await t.test('admin_all non rimuove un permesso amministrativo da un utente', async () => {
    const response = await fetch(
      `${base}/api/admin/permissions/overrides?userId=${OTHER}&code=ADM-LYT-EDIT`,
      { method: 'DELETE', headers: ownerHeaders() },
    );
    assert.equal(response.status, 403);
    assert.equal(state.deletes.length, 0);
  });

  await t.test('admin_all rimuove un permesso amministrativo da un amministratore', async () => {
    state.overrides = [{ user_id: LIMITED, code: 'ADM-LYT-EDIT', granted: true }];
    const response = await fetch(
      `${base}/api/admin/permissions/overrides?userId=${LIMITED}&code=ADM-LYT-EDIT`,
      { method: 'DELETE', headers: ownerHeaders() },
    );
    const body = (await response.json()) as { inherited?: boolean };
    assert.equal(response.status, 200);
    assert.equal(body.inherited, true);
    assert.equal(state.deletes[0]?.removed, 1);
    assert.equal(state.overrides.length, 0);
  });

  await t.test('un errore di aggiornamento non sospende l’utente', async () => {
    state.updateError = true;
    const response = await fetch(`${base}/api/admin/profiles/${OTHER}/status`, {
      method: 'PATCH',
      headers: ownerHeaders(),
      body: JSON.stringify({ status: 'suspended' }),
    });
    const body = (await response.json()) as { success?: boolean };
    assert.equal(response.status, 500);
    assert.equal(body.success, false);
  });

  await t.test('cancellare un override presente toglie la riga simulata', async () => {
    state.overrides = [{ user_id: OTHER, code: 'CMT-VOT', granted: false }];
    const response = await fetch(
      `${base}/api/admin/permissions/overrides?userId=${OTHER}&code=CMT-VOT`,
      { method: 'DELETE', headers: ownerHeaders() },
    );
    const body = (await response.json()) as { inherited?: boolean };
    assert.equal(response.status, 200);
    assert.equal(body.inherited, true);
    assert.equal(state.deletes[0]?.removed, 1);
    assert.equal(state.overrides.length, 0);
  });

  await t.test('cancellare un override assente resta eredità senza rimozione', async () => {
    const response = await fetch(
      `${base}/api/admin/permissions/overrides?userId=${OTHER}&code=CMT-VOT`,
      { method: 'DELETE', headers: ownerHeaders() },
    );
    const body = (await response.json()) as { inherited?: boolean };
    assert.equal(response.status, 200);
    assert.equal(body.inherited, true);
    assert.equal(state.deletes[0]?.removed, 0);
    assert.equal(state.overrides.length, 0);
  });

  await t.test('un profilo assente non cancella un override', async () => {
    const response = await fetch(
      `${base}/api/admin/permissions/overrides?userId=${ABSENT}&code=CMT-VOT`,
      { method: 'DELETE', headers: ownerHeaders() },
    );
    assert.equal(response.status, 404);
    assert.equal(state.deletes.length, 0);
    assert.equal(state.overrides.length, 0);
  });

  await t.test('un errore di cancellazione non dichiara l’eredità', async () => {
    state.overrides = [{ user_id: OTHER, code: 'CMT-VOT', granted: true }];
    state.deleteError = true;
    const response = await fetch(
      `${base}/api/admin/permissions/overrides?userId=${OTHER}&code=CMT-VOT`,
      { method: 'DELETE', headers: ownerHeaders() },
    );
    const body = (await response.json()) as { success?: boolean; inherited?: boolean };
    assert.equal(response.status, 500);
    assert.equal(body.success, false);
    assert.equal(body.inherited, undefined);
    assert.equal(state.deletes.length, 0);
    assert.equal(state.overrides.length, 1);
  });

  await t.test('admin_all non sospende un ruolo nullo o sconosciuto', async () => {
    for (const target of [BLANK, GUEST]) {
      state.updates = [];
      const response = await fetch(`${base}/api/admin/profiles/${target}/status`, {
        method: 'PATCH',
        headers: ownerHeaders(),
        body: JSON.stringify({ status: 'suspended' }),
      });
      const body = (await response.json()) as { error?: string };
      assert.equal(response.status, 409);
      assert.equal(body.error, 'Ruolo profilo non gestito dalla matrice.');
      assert.equal(state.updates.length, 0);
    }
  });

  await t.test('admin_limited non cancella un ruolo nullo o sconosciuto', async () => {
    state.allow.add(`${LIMITED}:ADM-USR-FULL`);
    for (const target of [BLANK, GUEST]) {
      state.deletes = [];
      const response = await fetch(`${base}/api/admin/profiles/${target}`, {
        method: 'DELETE',
        headers: limitedHeaders(),
      });
      const body = (await response.json()) as { error?: string };
      assert.equal(response.status, 409);
      assert.equal(body.error, 'Ruolo profilo non gestito dalla matrice.');
      assert.equal(state.deletes.length, 0);
    }
  });

  await t.test('un Auth già presente senza profilo non risulta un account completo', async () => {
    state.authConflict = true;
    const response = await fetch(`${base}/api/admin/create-user`, {
      method: 'POST',
      headers: ownerHeaders(),
      body: JSON.stringify({
        email: 'nuovo@example.com',
        password: 'secret-value',
        name: 'Nuovo Utente',
        role: 'user',
      }),
    });
    const body = (await response.json()) as { success?: boolean; error?: string };
    assert.equal(response.status, 409);
    assert.equal(body.success, false);
    assert.equal(
      body.error,
      'Utente di autenticazione già presente. Il profilo con questa email non risulta.',
    );
    assert.equal(JSON.stringify(body).includes('secret-value'), false);
    assert.equal(state.updates.length, 0);
    assert.equal(state.upserts.length, 0);
  });

  await t.test(
    'un errore di aggiornamento del profilo non diventa creazione riuscita',
    async () => {
      state.updateError = true;
      const response = await fetch(`${base}/api/admin/create-user`, {
        method: 'POST',
        headers: ownerHeaders(),
        body: JSON.stringify({
          email: 'nuovo@example.com',
          password: 'secret-value',
          name: 'Nuovo Utente',
          role: 'user',
        }),
      });
      const body = (await response.json()) as { success?: boolean; error?: string };
      assert.equal(response.status, 500);
      assert.equal(body.success, false);
      assert.match(body.error ?? '', /già creato/);
      assert.equal(JSON.stringify(body).includes('secret-value'), false);
    },
  );

  await t.test('un inserimento in conflitto non diventa creazione riuscita', async () => {
    state.updateEmpty = true;
    state.insertCode = '23505';
    const response = await fetch(`${base}/api/admin/create-user`, {
      method: 'POST',
      headers: ownerHeaders(),
      body: JSON.stringify({
        email: 'nuovo@example.com',
        password: 'secret-value',
        name: 'Nuovo Utente',
        role: 'user',
      }),
    });
    const body = (await response.json()) as { success?: boolean; error?: string };
    assert.equal(response.status, 409);
    assert.equal(body.success, false);
    assert.match(body.error ?? '', /non scritto/);
    assert.equal(JSON.stringify(body).includes('secret-value'), false);
  });

  await t.test('le integrazioni partner restano del proprietario', async () => {
    const response = await fetch(`${base}/api/admin/partner-integrations`, {
      headers: { authorization: 'Bearer limited-token' },
    });
    assert.equal(response.status, 403);
    assert.equal(state.updates.length, 0);
    assert.equal(state.upserts.length, 0);
  });

  await t.test('la creazione utenti non passa dalla matrice', async () => {
    const response = await fetch(`${base}/api/admin/create-user`, {
      method: 'POST',
      headers: limitedHeaders(),
      body: JSON.stringify({ role: 'admin_all' }),
    });
    assert.equal(response.status, 403);
    assert.equal(state.upserts.length, 0);
    assert.equal(state.updates.length, 0);
  });
});
