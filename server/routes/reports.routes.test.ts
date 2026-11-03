import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mock, test } from 'node:test';
import { AuthApiError, AuthRetryableFetchError } from '@supabase/auth-js';
import express from 'express';

process.env.VITE_SUPABASE_URL = 'https://project.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test';

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01]);
const pngHash = createHash('sha256').update(png).digest('hex');

const state = {
  report: null as Record<string, unknown> | null,
  uploads: 0,
  fetchRedirect: undefined as string | undefined,
  fetchStatus: 200,
  fetchType: 'image/png',
  fetchBytes: png as Buffer,
  cancelled: false,
  contentLength: null as string | null,
  readFails: false,
  cancelFails: false,
  bodyCancelFails: false,
  errorResponseHasBody: false,
  readerCancelCalls: 0,
  bodyCancelCalls: 0,
  authUser: { id: 'user-1' } as { id: string } | null,
  authError: null as { message: string; status?: number } | null,
  authThrows: false,
};

mock.module('../supabaseAdmin', {
  namedExports: {
    supabaseAdmin: {
      auth: {
        getUser: async () => {
          if (state.authThrows) throw new Error('auth transport');
          return { data: { user: state.authUser }, error: state.authError };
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
          maybeSingle: async () => ({ data: state.report, error: null }),
        };
      },
      storage: {
        from() {
          return {
            upload: async () => {
              state.uploads += 1;
              return { data: { path: 'stored' }, error: null };
            },
          };
        },
      },
      rpc: async () => ({ data: { ok: true }, error: null }),
    },
  },
});

const {
  default: reportsRoutes,
  isStorageObjectAlreadyExistsError,
  publicStorageObjectPath,
} = await import('./reports.routes');

const originalFetch = globalThis.fetch;
let restoreReaderCancel: (() => void) | null = null;
let releaseOpenErrorStream: (() => Promise<void>) | null = null;

function trackReaderCancel(): void {
  const readerProto = ReadableStreamDefaultReader.prototype;
  const originalCancel = readerProto.cancel;
  readerProto.cancel = function (this: ReadableStreamDefaultReader<Uint8Array>, reason) {
    state.readerCancelCalls += 1;
    if (state.cancelFails) return Promise.reject(new Error('cancel failed'));
    return originalCancel.call(this, reason);
  };
  restoreReaderCancel = () => {
    readerProto.cancel = originalCancel;
    restoreReaderCancel = null;
  };
}

function installFetch(): void {
  globalThis.fetch = async (_input, init) => {
    state.fetchRedirect = init?.redirect;
    const headers = new Headers();
    if (state.fetchType) headers.set('content-type', state.fetchType);
    if (state.contentLength) headers.set('content-length', state.contentLength);
    if (state.fetchStatus !== 200) {
      if (!state.errorResponseHasBody) {
        return new Response(null, { status: state.fetchStatus, headers });
      }
      let errorStreamSettled = false;
      const errorStream = new ReadableStream<Uint8Array>({
        cancel() {
          errorStreamSettled = true;
        },
      });
      const cancelErrorBody = errorStream.cancel.bind(errorStream);
      releaseOpenErrorStream = async () => {
        if (errorStreamSettled) return;
        await cancelErrorBody();
      };
      errorStream.cancel = (reason) => {
        state.bodyCancelCalls += 1;
        const settled = cancelErrorBody(reason);
        if (state.bodyCancelFails) {
          return settled.then(() => Promise.reject(new Error('body cancel failed')));
        }
        return settled;
      };
      return new Response(errorStream, { status: state.fetchStatus, headers });
    }
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (state.readFails) {
          controller.error(new Error('read failed'));
          return;
        }
        controller.enqueue(state.fetchBytes);
        controller.close();
      },
      cancel() {
        state.cancelled = true;
      },
    });
    trackReaderCancel();
    const cancelBody = stream.cancel.bind(stream);
    stream.cancel = (reason) => {
      state.bodyCancelCalls += 1;
      if (state.bodyCancelFails) return Promise.reject(new Error('body cancel failed'));
      return cancelBody(reason);
    };
    return new Response(stream, { status: 200, headers });
  };
}

async function post(
  report: Record<string, unknown>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  state.report = report;
  state.uploads = 0;
  state.cancelled = false;
  state.readerCancelCalls = 0;
  state.bodyCancelCalls = 0;
  state.fetchRedirect = undefined;
  installFetch();
  const app = express();
  app.use(express.json());
  app.use('/api/reports', reportsRoutes);
  const server = app.listen(0);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('listening', () => resolve());
      server.once('error', reject);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('listen address');
    const response = await originalFetch(
      `http://127.0.0.1:${address.port}/api/reports/capture-evidence`,
      {
        method: 'POST',
        headers: { authorization: 'Bearer token', 'content-type': 'application/json' },
        body: JSON.stringify({ reportId: 'report-1' }),
      },
    );
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  } finally {
    try {
      globalThis.fetch = originalFetch;
    } finally {
      try {
        restoreReaderCancel?.();
      } finally {
        try {
          if (releaseOpenErrorStream) {
            await releaseOpenErrorStream().catch(() => undefined);
            releaseOpenErrorStream = null;
          }
          state.readFails = false;
          state.cancelFails = false;
          state.bodyCancelFails = false;
          state.errorResponseHasBody = false;
          state.fetchBytes = png;
          state.fetchType = 'image/png';
          state.authThrows = false;
          state.authError = null;
          state.authUser = { id: 'user-1' };
          state.fetchStatus = 200;
          state.contentLength = null;
        } finally {
          await new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
          });
        }
      }
    }
  }
}

const baseReport = {
  id: 'report-1',
  reporter_user_id: 'user-1',
  report_kind: 'image_abuse',
  entity_type: 'poi',
  entity_id: 'poi-1',
  evidence_storage_path: null,
  evidence_content_hash: null,
  snapshot_storage_bucket: 'public-media',
  snapshot_storage_path: 'poi/photo.png',
  snapshot_image_url: null,
};

test('interpreta solo il pathname dello storage atteso', () => {
  const origin = 'https://project.supabase.co';
  assert.equal(
    publicStorageObjectPath(
      `${origin}/storage/v1/object/public/public-media/poi/a.png?x=1`,
      'public-media',
      origin,
    ),
    'poi/a.png',
  );
  assert.equal(publicStorageObjectPath('http://%', 'public-media', origin), null);
  assert.equal(
    publicStorageObjectPath(
      `${origin}/note?u=/object/public/public-media/a.png`,
      'public-media',
      origin,
    ),
    null,
  );
  assert.equal(
    publicStorageObjectPath(
      'https://evil.example/storage/v1/object/public/public-media/a.png',
      'public-media',
      origin,
    ),
    null,
  );
  assert.equal(
    publicStorageObjectPath(
      `${origin}/storage/v1/object/public/public-media/%2e%2e/a.png`,
      'public-media',
      origin,
    ),
    null,
  );
  assert.equal(
    publicStorageObjectPath(
      `${origin}/storage/v1/object/public/other/a.png`,
      'public-media',
      origin,
    ),
    null,
  );
  assert.equal(
    publicStorageObjectPath(
      'https://user:secret@project.supabase.co/storage/v1/object/public/public-media/poi/a.png',
      'public-media',
      origin,
    ),
    null,
  );
});

test('non tratta come conflitto un errore che contiene solo la parola duplicate', () => {
  assert.equal(isStorageObjectAlreadyExistsError({ status: 500, statusCode: '500' }), false);
  assert.equal(isStorageObjectAlreadyExistsError({ status: 400, statusCode: '409' }), false);
  assert.equal(isStorageObjectAlreadyExistsError({ status: 409, statusCode: '409' }), true);
});

test('un URL non interpretabile non è un errore interno', async () => {
  const result = await post({
    ...baseReport,
    snapshot_storage_bucket: null,
    snapshot_storage_path: null,
    snapshot_image_url: 'non è un url',
  });
  assert.equal(result.status, 422);
  assert.equal(state.uploads, 0);
});

test('un riferimento di evidenza senza oggetto non è un successo', async () => {
  state.fetchStatus = 404;
  const result = await post({
    ...baseReport,
    evidence_storage_path: 'poi/poi-1/report-1.png',
    evidence_content_hash: pngHash,
  });
  assert.equal(result.status, 409);
  assert.equal(result.body.success, false);
  assert.equal(state.uploads, 0);
  assert.equal(state.fetchRedirect, 'error');
});

test('un percorso sicuro di un’altra segnalazione non è un successo idempotente', async () => {
  state.fetchStatus = 200;
  state.fetchBytes = png;
  state.fetchType = 'image/png';
  const result = await post({
    ...baseReport,
    evidence_storage_path: 'poi/other-entity/report-1.png',
    evidence_content_hash: pngHash,
  });
  assert.equal(result.status, 409);
  assert.equal(result.body.success, false);
  assert.equal(state.uploads, 0);
  assert.equal(state.fetchRedirect, undefined);
});

test('un hash diverso non sovrascrive l’evidenza', async () => {
  state.fetchStatus = 200;
  state.fetchBytes = png;
  state.fetchType = 'image/png';
  const result = await post({
    ...baseReport,
    evidence_storage_path: 'poi/poi-1/report-1.png',
    evidence_content_hash: 'a'.repeat(64),
  });
  assert.equal(result.status, 409);
  assert.equal(state.uploads, 0);
});

test('rifiuta un MIME incompatibile con i magic bytes', async () => {
  state.fetchStatus = 200;
  state.fetchBytes = png;
  state.fetchType = 'image/jpeg';
  const result = await post(baseReport);
  assert.equal(result.status, 422);
  assert.equal(state.uploads, 0);
  assert.equal(state.fetchRedirect, 'error');
});

test('distingue un token rifiutato dall’indisponibilità di Auth', async () => {
  state.authUser = null;
  state.authError = new AuthApiError('bad token', 401, 'bad_jwt');
  const rejected = await post(baseReport);
  assert.equal(rejected.status, 401);
  assert.equal(rejected.body.error, 'Sessione non valida.');
  assert.equal(state.uploads, 0);

  state.authUser = null;
  state.authError = new AuthApiError('slow down', 429, 'over_request_rate_limit');
  const limited = await post(baseReport);
  assert.equal(limited.status, 503);
  assert.equal(limited.body.error, 'Autenticazione temporaneamente non disponibile.');
  assert.equal(JSON.stringify(limited.body).includes('slow down'), false);

  state.authError = new AuthRetryableFetchError('gateway', 503);
  const unavailable = await post(baseReport);
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.body.error, 'Autenticazione temporaneamente non disponibile.');

  state.authThrows = true;
  const thrown = await post(baseReport);
  assert.equal(thrown.status, 503);
  assert.equal(thrown.body.error, 'Autenticazione temporaneamente non disponibile.');
  assert.equal(state.uploads, 0);
});

test('un errore di lettura cancella solo il reader già acquisito', async () => {
  state.fetchStatus = 200;
  state.readFails = true;
  const failed = await post(baseReport);
  assert.equal(failed.status, 502);
  assert.equal(failed.body.error, 'Download immagine sorgente fallito.');
  assert.equal(state.readerCancelCalls, 1);
  assert.equal(state.bodyCancelCalls, 0);
  assert.equal(JSON.stringify(failed.body).includes('read failed'), false);
  assert.equal(state.uploads, 0);

  state.fetchStatus = 200;
  state.readFails = true;
  state.cancelFails = true;
  const cancelFailed = await post(baseReport);
  assert.equal(cancelFailed.status, 502);
  assert.equal(cancelFailed.body.error, 'Download immagine sorgente fallito.');
  assert.equal(state.readerCancelCalls, 1);
  assert.equal(state.bodyCancelCalls, 0);
  assert.equal(JSON.stringify(cancelFailed.body).includes('cancel failed'), false);
});

test('un content-length oltre il limite annulla il body', async () => {
  state.fetchStatus = 200;
  state.contentLength = String(16 * 1024 * 1024);
  const result = await post(baseReport);
  assert.equal(result.status, 413);
  assert.equal(state.cancelled, true);
  assert.equal(state.uploads, 0);
  state.contentLength = null;
});

test('un Content-Length oltre il limite resta 413 se la cancellazione del body fallisce', async () => {
  state.fetchStatus = 200;
  state.contentLength = String(16 * 1024 * 1024);
  state.bodyCancelFails = true;
  const result = await post(baseReport);
  assert.equal(result.status, 413);
  assert.equal(result.body.error, 'Immagine troppo grande per evidenza.');
  assert.equal(state.uploads, 0);
  assert.equal(state.bodyCancelCalls, 1);
  assert.equal(state.readerCancelCalls, 0);
  assert.equal(JSON.stringify(result.body).includes('body cancel failed'), false);
});

test('una risposta HTTP non riuscita resta unavailable se la cancellazione del body fallisce', async () => {
  state.fetchStatus = 404;
  state.errorResponseHasBody = true;
  state.bodyCancelFails = true;
  const result = await post(baseReport);
  assert.equal(result.status, 502);
  assert.equal(result.body.error, 'Download immagine sorgente fallito.');
  assert.equal(state.bodyCancelCalls, 1);
  assert.equal(state.readerCancelCalls, 0);
  assert.equal(state.uploads, 0);
  assert.equal(JSON.stringify(result.body).includes('body cancel failed'), false);
});

test('il superamento del limite in lettura resta 413 se reader.cancel fallisce', async () => {
  state.fetchStatus = 200;
  state.contentLength = null;
  state.fetchBytes = Buffer.alloc(15 * 1024 * 1024 + 1);
  state.cancelFails = true;
  const result = await post(baseReport);
  assert.equal(result.status, 413);
  assert.equal(result.body.error, 'Immagine troppo grande per evidenza.');
  assert.equal(state.readerCancelCalls, 1);
  assert.equal(state.bodyCancelCalls, 0);
  assert.equal(state.uploads, 0);
  assert.equal(JSON.stringify(result.body).includes('cancel failed'), false);
});
