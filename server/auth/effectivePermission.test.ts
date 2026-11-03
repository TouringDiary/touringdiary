import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { mock, test } from 'node:test';
import express from 'express';

const OWNER = '11111111-1111-1111-1111-111111111111';

mock.module('../supabaseAdmin', {
  namedExports: {
    supabaseAdmin: null,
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

test('senza client il permesso non è un diniego e la route non legge i profili', async () => {
  const { callerHasPermission } = await import('./effectivePermission');
  assert.equal(await callerHasPermission(OWNER, 'ADM-USR-VIEW'), 'unverified');

  const { default: adminRoutes } = await import('../routes/admin.routes');
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('listen');
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/admin/profiles`, {
      headers: { authorization: 'Bearer test-token' },
    });
    const body = (await response.json()) as { success?: boolean; error?: string };
    assert.equal(response.status, 500);
    assert.equal(body.success, false);
    assert.equal(body.error, 'Auth admin non disponibile');
  } finally {
    await closeServer(server);
  }
});
