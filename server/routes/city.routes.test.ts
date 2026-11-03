import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import express from 'express';

const calls: string[] = [];
const state = { status: 'draft', admin: false, adminThrows: false };

class TdAdminUnavailableError extends Error {
  constructor() {
    super('TdAdminUnavailable');
    this.name = 'TdAdminUnavailableError';
  }
}

mock.module('../auth/tdAdmin', {
  namedExports: {
    TdAdminUnavailableError,
    readTdAdmin: async () => {
      if (state.adminThrows) throw new TdAdminUnavailableError();
      return state.admin ? { userId: 'admin-1', role: 'admin_all' as const } : null;
    },
  },
});

mock.module('../supabaseAdmin', {
  namedExports: {
    supabaseAdmin: {
      from(table: string) {
        calls.push(table);
        const city = {
          id: 'city-1',
          name: 'Segreta',
          status: state.status,
          deleted_at: null,
        };
        return {
          select() {
            return this;
          },
          eq() {
            const listed = Promise.resolve({ data: [] as unknown[], error: null });
            return Object.assign(listed, {
              maybeSingle: async () => ({
                data: table === 'cities' ? city : null,
                error: null,
              }),
              order() {
                return Promise.resolve({ data: [] as unknown[], error: null });
              },
            });
          },
        };
      },
    },
  },
});

const { default: cityRoutes } = await import('./city.routes');

async function withServer(run: (base: string) => Promise<void>): Promise<void> {
  const app = express();
  app.use('/api/cities', cityRoutes);
  const server = app.listen(0);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('listening', () => resolve());
      server.once('error', reject);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('listen address');
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

test('le query correlate partono solo dopo la verifica di visibilità', async () => {
  calls.length = 0;
  state.status = 'draft';
  state.admin = false;
  state.adminThrows = false;
  await withServer(async (base) => {
    const response = await fetch(`${base}/api/cities/city-1/details`);
    const body = (await response.json()) as { success: boolean; error: string };
    assert.equal(response.status, 404);
    assert.equal(body.success, false);
    assert.equal(JSON.stringify(body).includes('Segreta'), false);
    assert.deepEqual(calls, ['cities']);
  });
});

test('una città pubblica restituisce lo stesso payload, dopo il controllo', async () => {
  calls.length = 0;
  state.status = 'published';
  await withServer(async (base) => {
    const response = await fetch(`${base}/api/cities/city-1/details`);
    const body = (await response.json()) as {
      success: boolean;
      city: { name: string };
      pois: unknown[];
    };
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.city.name, 'Segreta');
    assert.deepEqual(body.pois, []);
    assert.equal(calls.includes('pois'), true);
    assert.equal(calls[0], 'cities');
  });
});

test('l’indisponibilità del profilo amministrativo non autorizza la città', async () => {
  calls.length = 0;
  state.status = 'draft';
  state.adminThrows = true;
  await withServer(async (base) => {
    const response = await fetch(`${base}/api/cities/city-1/details`);
    const body = (await response.json()) as { success: boolean; error: string };
    assert.equal(response.status, 500);
    assert.equal(body.success, false);
    assert.equal(body.error, 'Lettura città non disponibile.');
    assert.equal(JSON.stringify(body).includes('Segreta'), false);
    assert.deepEqual(calls, ['cities']);
  });
});
