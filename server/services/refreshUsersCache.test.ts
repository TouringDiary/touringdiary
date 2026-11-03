import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { createServer, type Plugin, type ViteDevServer } from 'vite';

interface PublicUser {
  id: string;
  status: string;
  isTestAccount: boolean;
  email: string;
  role: string;
}

interface UsersModule {
  refreshUsersCache: () => Promise<PublicUser[]>;
}

const QUERY_KEY = '__tdPublicProfileQuery';

function isUsersModule(value: unknown): value is UsersModule {
  return (
    typeof value === 'object' &&
    value !== null &&
    'refreshUsersCache' in value &&
    typeof value.refreshUsersCache === 'function'
  );
}

function stubPlugin(): Plugin {
  return {
    name: 'td-public-profile-stub',
    enforce: 'pre',
    resolveId(source) {
      if (source.includes('supabaseClient')) return '\0td-public-profile-stub';
      return null;
    },
    load(id) {
      if (id !== '\0td-public-profile-stub') return null;
      return `
        function builder() {
          const query = { columns: null, statusEq: null, notFilter: null };
          return {
            select(columns) {
              query.columns = columns;
              return this;
            },
            eq(column, value) {
              if (column === 'status') query.statusEq = value;
              return this;
            },
            not(column, operator, value) {
              query.notFilter = { column, operator, value };
              return Promise.resolve(globalThis.${QUERY_KEY}(query));
            },
          };
        }
        export const supabase = { from() { return builder(); } };
        export const setAuthOperationInProgress = () => undefined;
        export const isAuthOperationInProgress = false;
        export const isSupabaseConfigured = () => true;
        export const validateSession = async () => false;
      `;
    },
  };
}

test('il fallback della classifica applica gli stessi filtri della route', async () => {
  const profiles = [
    {
      id: 'ordinary',
      name: 'Ada',
      avatar_url: null,
      xp: 10,
      status: 'active',
      is_test_account: false,
    },
    {
      id: 'unset-flag',
      name: 'Bea',
      avatar_url: null,
      xp: 3,
      status: 'active',
      is_test_account: null,
    },
    {
      id: 'test-account',
      name: 'Bot',
      avatar_url: null,
      xp: 99,
      status: 'active',
      is_test_account: true,
    },
    {
      id: 'inactive',
      name: 'Ciro',
      avatar_url: null,
      xp: 4,
      status: 'inactive',
      is_test_account: false,
    },
    {
      id: 'suspended',
      name: 'Dina',
      avatar_url: null,
      xp: 5,
      status: 'suspended',
      is_test_account: false,
    },
    {
      id: 'pending',
      name: 'Enzo',
      avatar_url: null,
      xp: 1,
      status: 'pending',
      is_test_account: false,
    },
    {
      id: 'null-status',
      name: null,
      avatar_url: null,
      xp: null,
      status: null,
      is_test_account: false,
    },
    {
      id: 'legacy-status',
      name: 'Fede',
      avatar_url: null,
      xp: 2,
      status: 'disabled',
      is_test_account: false,
    },
  ];
  const hadQuery = Object.hasOwn(globalThis, QUERY_KEY);
  const previousQuery: unknown = Reflect.get(globalThis, QUERY_KEY);
  const seen = {
    columns: null as string | null,
    statusEq: null as string | null,
    notFilter: null as { column: string; operator: string; value: unknown } | null,
  };
  Reflect.set(
    globalThis,
    QUERY_KEY,
    (query: {
      columns: string | null;
      statusEq: string | null;
      notFilter: { column: string; operator: string; value: unknown } | null;
    }) => {
      seen.columns = query.columns;
      seen.statusEq = query.statusEq;
      seen.notFilter = query.notFilter;
      const rows = profiles.filter((row) => {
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
      return {
        data: rows.map((row) => ({
          id: row.id,
          name: row.name,
          avatar_url: row.avatar_url,
          xp: row.xp,
        })),
        error: null,
      };
    },
  );
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('api offline');
  };

  let server: ViteDevServer | undefined;
  const cacheDir = path.resolve(
    'node_modules',
    `.vite-public-profile-test-${process.pid}-${randomUUID()}`,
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
    const loaded: unknown = await server.ssrLoadModule('/src/services/userService.ts');
    if (!isUsersModule(loaded)) throw new Error('refreshUsersCache non è disponibile');
    const users = await loaded.refreshUsersCache();
    assert.deepEqual(users.map((user) => user.id).sort(), ['ordinary', 'unset-flag']);
    for (const user of users) {
      assert.equal(user.email, '');
      assert.equal(user.role, 'user');
      assert.equal(user.isTestAccount, false);
      assert.equal(user.status, 'active');
    }
    assert.equal(seen.columns, 'id, name, avatar_url, xp');
    assert.equal(seen.statusEq, 'active');
    assert.deepEqual(seen.notFilter, { column: 'is_test_account', operator: 'is', value: true });
  } finally {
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
