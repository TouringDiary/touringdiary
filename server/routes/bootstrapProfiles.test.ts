import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import express from 'express';

interface StoredProfile {
  id: string;
  name: string | null;
  avatar_url: string | null;
  xp: number | null;
  status: string | null;
  is_test_account: boolean | null;
  role: string;
  email: string;
}

const stored: StoredProfile[] = [
  {
    id: 'ordinary',
    name: 'Ada',
    avatar_url: null,
    xp: 10,
    status: 'active',
    is_test_account: false,
    role: 'user',
    email: 'ada@example.invalid',
  },
  {
    id: 'unset-flag',
    // Il mock tiene la riga con is_test_account null: simula NOT (flag IS TRUE), non PostgREST.
    name: 'Bea',
    avatar_url: null,
    xp: 3,
    status: 'active',
    is_test_account: null,
    role: 'user',
    email: 'bea@example.invalid',
  },
  {
    id: 'test-account',
    name: 'Bot',
    avatar_url: null,
    xp: 99,
    status: 'active',
    is_test_account: true,
    role: 'user',
    email: 'bot@example.invalid',
  },
  {
    id: 'inactive',
    name: 'Ciro',
    avatar_url: null,
    xp: 4,
    status: 'inactive',
    is_test_account: false,
    role: 'user',
    email: 'ciro@example.invalid',
  },
  {
    id: 'suspended',
    name: 'Dina',
    avatar_url: null,
    xp: 5,
    status: 'suspended',
    is_test_account: false,
    role: 'user',
    email: 'dina@example.invalid',
  },
  {
    id: 'pending',
    name: 'Enzo',
    avatar_url: null,
    xp: 1,
    status: 'pending',
    is_test_account: false,
    role: 'user',
    email: 'enzo@example.invalid',
  },
  {
    id: 'null-status',
    name: null,
    avatar_url: null,
    xp: null,
    status: null,
    is_test_account: false,
    role: 'user',
    email: 'null@example.invalid',
  },
  {
    id: 'legacy-status',
    name: 'Fede',
    avatar_url: null,
    xp: 2,
    status: 'disabled',
    is_test_account: false,
    role: 'user',
    email: 'fede@example.invalid',
  },
];

interface ProfileQuery {
  columns: string | null;
  statusEq: string | null;
  notFilter: { column: string; operator: string; value: unknown } | null;
}

const queries: ProfileQuery[] = [];

function publicRow(row: StoredProfile): {
  id: string;
  name: string | null;
  avatar_url: string | null;
  xp: number | null;
} {
  return { id: row.id, name: row.name, avatar_url: row.avatar_url, xp: row.xp };
}

function rowsFor(query: ProfileQuery): { data: unknown; error: null } {
  queries.push(query);
  const rows = stored.filter((row) => {
    if (query.statusEq !== null && row.status !== query.statusEq) return false;
    if (
      query.notFilter?.column === 'is_test_account' &&
      query.notFilter.operator === 'is' &&
      row.is_test_account === query.notFilter.value
    ) {
      return false;
    }
    return true;
  });
  return { data: rows.map(publicRow), error: null };
}

mock.module('../supabaseAdmin.ts', {
  namedExports: {
    supabaseAdmin: {
      from(table: string) {
        const query: ProfileQuery = { columns: null, statusEq: null, notFilter: null };
        return {
          select(columns: string) {
            query.columns = columns;
            return this;
          },
          eq(column: string, value: unknown) {
            if (column === 'status' && typeof value === 'string') query.statusEq = value;
            return this;
          },
          not(column: string, operator: string, value: unknown) {
            if (table !== 'profiles') {
              return Promise.resolve({ data: null, error: null });
            }
            query.notFilter = { column, operator, value };
            return Promise.resolve(rowsFor(query));
          },
        };
      },
    },
    supabaseClient: null,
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

function closeHttpServer(server: HttpServer): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      reject(new Error('Timeout di chiusura: la chiusura non è stata confermata.'));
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

test('la classifica pubblica tiene solo i profili attivi e non di test', async () => {
  queries.length = 0;
  const { default: bootstrapRoutes } = await import('./bootstrap.routes');
  const app = express();
  app.use('/api/bootstrap', bootstrapRoutes);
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
    if (!address || typeof address === 'string') throw new Error('listen address');
    const response = await fetch(`http://127.0.0.1:${address.port}/api/bootstrap/profiles`);
    const body = (await response.json()) as {
      success: boolean;
      data: Array<Record<string, unknown>>;
    };
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    const ids = body.data.map((row) => row.id).sort();
    assert.deepEqual(ids, ['ordinary', 'unset-flag']);
    for (const excluded of [
      'test-account',
      'inactive',
      'suspended',
      'pending',
      'null-status',
      'legacy-status',
    ]) {
      assert.equal(
        body.data.some((row) => row.id === excluded),
        false,
      );
    }
    for (const row of body.data) {
      assert.deepEqual(Object.keys(row).sort(), ['avatar_url', 'id', 'name', 'xp']);
      assert.equal(Object.hasOwn(row, 'is_test_account'), false);
      assert.equal(Object.hasOwn(row, 'email'), false);
      assert.equal(Object.hasOwn(row, 'role'), false);
      assert.equal(Object.hasOwn(row, 'status'), false);
    }
    assert.equal(queries.length, 1);
    assert.equal(queries[0]?.columns, 'id, name, avatar_url, xp');
    assert.equal(queries[0]?.statusEq, 'active');
    assert.deepEqual(queries[0]?.notFilter, {
      column: 'is_test_account',
      operator: 'is',
      value: true,
    });
  } finally {
    await closeHttpServer(server);
  }
});
