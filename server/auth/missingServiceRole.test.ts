import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { test } from 'node:test';
import express from 'express';

function restore(
  name: 'SUPABASE_SERVICE_ROLE_KEY' | 'TD_RUNTIME' | 'NODE_ENV',
  value: string | undefined,
): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function closeServer(server: Server): Promise<void> {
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

async function listen(app: express.Express): Promise<{ base: string; close: () => Promise<void> }> {
  const server = app.listen(0);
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
    if (address === null || typeof address === 'string') {
      throw new Error(`listen address non utilizzabile: ${JSON.stringify(address)}`);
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

test('senza chiave amministrativa il sito risponde e le funzioni che la richiedono no', async () => {
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const previousRuntime = process.env.TD_RUNTIME;
  const previousNodeEnv = process.env.NODE_ENV;
  // La stringa vuota è impostata prima degli import dinamici. Se questo file
  // gira in un processo che ha già valutato supabaseAdmin, il modulo resta
  // quello già creato: l'asserzione sul client nullo fallisce. L'isolamento
  // reale è il processo figlio di scripts/run-publication-env-tests.mjs.
  process.env.SUPABASE_SERVICE_ROLE_KEY = '';
  delete process.env.TD_RUNTIME;
  process.env.NODE_ENV = 'development';
  let running: { base: string; close: () => Promise<void> } | undefined;
  let failure: unknown;
  let closeError: unknown;
  try {
    if ((process.env.SUPABASE_SERVICE_ROLE_KEY ?? '') !== '') {
      throw new Error('SUPABASE_SERVICE_ROLE_KEY non è vuota prima dell’import di supabaseAdmin');
    }
    const { default: adminRoutes } = await import('../routes/admin.routes');
    const { default: cityRoutes } = await import('../routes/city.routes');
    const { default: healthRoutes } = await import('../routes/health.routes');
    const { default: bootstrapRoutes } = await import('../routes/bootstrap.routes');
    const { default: userRoutes } = await import('../routes/user.routes');
    const { default: reportsRoutes } = await import('../routes/reports.routes');
    const { supabaseAdmin, supabaseClient } = await import('../supabaseAdmin');
    assert.equal((process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').length === 0, true);
    assert.equal(
      supabaseAdmin,
      null,
      'supabaseAdmin è già inizializzato: la chiave non era vuota prima del primo import del modulo',
    );
    assert.notEqual(supabaseClient, null);

    const app = express();
    app.use(express.json());
    app.use('/api/admin', adminRoutes);
    app.use('/api/city', cityRoutes);
    app.use('/api/bootstrap', bootstrapRoutes);
    app.use('/api/user', userRoutes);
    app.use('/api/reports', reportsRoutes);
    app.use('/api', healthRoutes);
    running = await listen(app);

    const health = await fetch(`${running.base}/api/health`);
    assert.equal(health.status, 200);

    const admin = await fetch(`${running.base}/api/admin/profiles`);
    const adminBody = (await admin.json()) as { success: boolean; error: string };
    assert.equal(admin.status, 500);
    assert.equal(adminBody.success, false);
    assert.equal(adminBody.error, 'Auth admin non disponibile');
    assert.equal(adminBody.error.includes('eyJ'), false);

    const integrations = await fetch(`${running.base}/api/admin/partner-integrations`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ value: { amazon: { label: 'x' } } }),
    });
    const integrationsBody = (await integrations.json()) as { success: boolean; error: string };
    assert.equal(integrations.status, 500);
    assert.equal(integrationsBody.success, false);
    assert.equal(integrationsBody.error, 'Auth admin non disponibile');

    const city = await fetch(`${running.base}/api/city/by-slug/roma`);
    const cityBody = (await city.json()) as { success: boolean; error: string };
    assert.equal(city.status, 500);
    assert.equal(cityBody.error, 'Supabase Admin client not initialized');

    const accounts = await fetch(`${running.base}/api/bootstrap/test-accounts`);
    const accountsBody = (await accounts.json()) as {
      success: boolean;
      error: string;
      data?: unknown;
    };
    assert.equal(accounts.status, 500);
    assert.equal(accountsBody.success, false);
    assert.equal(accountsBody.error, 'Account di test non disponibili.');
    assert.equal(accountsBody.data, undefined);

    const me = await fetch(`${running.base}/api/user/me`);
    const meBody = (await me.json()) as { success: boolean; error: string };
    assert.equal(me.status, 500);
    assert.equal(meBody.success, false);
    assert.equal(meBody.error, 'Supabase Admin not initialized');

    const evidence = await fetch(`${running.base}/api/reports/capture-evidence`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    const evidenceBody = (await evidence.json()) as { success: boolean; error: string };
    assert.equal(evidence.status, 500);
    assert.equal(evidenceBody.success, false);
    assert.equal(evidenceBody.error, 'Supabase Admin non configurato.');
  } catch (error) {
    failure = error;
  } finally {
    try {
      if (running) await running.close();
    } catch (error) {
      closeError = error;
    }
    restore('SUPABASE_SERVICE_ROLE_KEY', previousKey);
    restore('TD_RUNTIME', previousRuntime);
    restore('NODE_ENV', previousNodeEnv);
  }
  if (failure !== undefined && closeError !== undefined) {
    throw new AggregateError(
      [failure, closeError],
      'errore del test e chiusura del server non confermata',
    );
  }
  if (failure !== undefined) throw failure;
  if (closeError !== undefined) throw closeError;
});
