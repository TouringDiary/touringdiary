import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import express from 'express';

mock.module('../supabaseAdmin', {
  namedExports: {
    supabaseAdmin: null,
  },
});

const { readTdAdmin, TdAdminUnavailableError } = await import('./tdAdmin');

function appFor(read: typeof readTdAdmin) {
  const app = express();
  app.get('/', async (req, res) => {
    try {
      const admin = await read(req);
      res.status(admin ? 200 : 401).json({ admin: admin !== null });
    } catch (error) {
      res.status(error instanceof TdAdminUnavailableError ? 503 : 500).json({
        unavailable: error instanceof TdAdminUnavailableError,
      });
    }
  });
  return app;
}

async function statusOf(app: express.Express, authorization?: string): Promise<number> {
  const server = app.listen(0);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('listening', () => resolve());
      server.once('error', reject);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('listen address');
    const response = await fetch(`http://127.0.0.1:${address.port}/`, {
      headers: authorization ? { authorization } : {},
    });
    return response.status;
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

test('il client amministrativo assente non equivale a un utente non autorizzato', async () => {
  assert.equal(await statusOf(appFor(readTdAdmin), 'Bearer token'), 503);
});
