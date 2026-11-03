import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { AuthApiError, AuthRetryableFetchError, AuthUnknownError } from '@supabase/auth-js';
import express from 'express';

const state = {
  user: null as { id: string } | null,
  authError: null as { message: string; status?: number } | null,
  authThrows: false,
  profile: null as { role: string; status: string } | null,
  profileError: null as { message: string } | null,
  profileThrows: false,
};

function resetAuth(): void {
  state.user = null;
  state.authError = new AuthApiError('bad token', 401, 'bad_jwt');
  state.authThrows = false;
  state.profile = null;
  state.profileError = null;
  state.profileThrows = false;
}

mock.module('../supabaseAdmin', {
  namedExports: {
    supabaseAdmin: {
      auth: {
        getUser: async () => {
          if (state.authThrows) throw new Error('auth transport');
          return { data: { user: state.user }, error: state.authError };
        },
      },
      from() {
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          maybeSingle: async () => {
            if (state.profileThrows) throw new Error('profile query failed');
            return { data: state.profile, error: state.profileError };
          },
        };
      },
    },
  },
});

const { readTdAdmin, TdAdminUnavailableError } = await import('./tdAdmin');

async function statusFor(): Promise<number> {
  const app = express();
  app.get('/', async (req, res) => {
    try {
      const admin = await readTdAdmin(req);
      res.status(admin ? 200 : 401).end();
    } catch (error) {
      res.status(error instanceof TdAdminUnavailableError ? 503 : 500).end();
    }
  });
  const server = app.listen(0);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('listening', () => resolve());
      server.once('error', reject);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('listen address');
    const response = await fetch(`http://127.0.0.1:${address.port}/`, {
      headers: { authorization: 'Bearer token' },
    });
    return response.status;
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

test('un token non valido resta un rifiuto e un errore di profilo resta indisponibilità', async () => {
  resetAuth();
  assert.equal(await statusFor(), 401);
  state.authError = new AuthApiError('auth down', 500, 'unexpected_failure');
  assert.equal(await statusFor(), 503);
  state.authError = new AuthUnknownError('network', new Error('socket'));
  assert.equal(await statusFor(), 503);
  state.authError = new AuthRetryableFetchError('gateway', 503);
  assert.equal(await statusFor(), 503);
  state.user = { id: 'user-1' };
  state.authError = null;
  state.profileError = { message: 'db down' };
  assert.equal(await statusFor(), 503);
});

test('un HTTP 429 e un’eccezione di getUser sono indisponibilità, non un rifiuto', async () => {
  resetAuth();
  state.authError = new AuthApiError('slow down', 429, 'over_request_rate_limit');
  assert.equal(await statusFor(), 503);
  resetAuth();
  state.authThrows = true;
  assert.equal(await statusFor(), 503);
  resetAuth();
  assert.equal(await statusFor(), 401);
});

test('un’eccezione nella lettura del profilo è indisponibilità, non un rifiuto', async () => {
  resetAuth();
  state.user = { id: 'user-1' };
  state.authError = null;
  state.profileThrows = true;
  assert.equal(await statusFor(), 503);
});
