import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import express from 'express';

mock.module('../supabaseAdmin', {
  namedExports: {
    supabaseAdmin: {
      from() {
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          maybeSingle: async () => ({
            data: { value: 'http://127.0.0.1/secret.svg' },
            error: null,
          }),
        };
      },
    },
    supabaseClient: null,
  },
});

const { default: faviconRoutes, rasterFaviconType } = await import('./favicon.routes');

test('non accetta un SVG remoto e richiede byte coerenti con il MIME', () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  assert.equal(rasterFaviconType(svg, 'image/svg+xml'), null);
  assert.equal(rasterFaviconType(svg, null), null);
  assert.equal(rasterFaviconType(png, 'image/svg+xml'), null);
  assert.equal(rasterFaviconType(png, 'image/jpeg'), null);
  assert.equal(rasterFaviconType(png, 'image/png'), 'image/png');
  assert.equal(rasterFaviconType(png, null), 'image/png');
});

test('un URL privato riceve il favicon statico dell’applicazione', async () => {
  const app = express();
  app.use(faviconRoutes);
  const server = app.listen(0);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('listening', () => resolve());
      server.once('error', reject);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('listen address');
    const response = await fetch(`http://127.0.0.1:${address.port}/favicon.ico`);
    const body = await response.text();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/svg+xml; charset=utf-8');
    assert.equal(body.includes('fill="#f59e0b"'), true);
    assert.equal(body.includes('secret.svg'), false);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
