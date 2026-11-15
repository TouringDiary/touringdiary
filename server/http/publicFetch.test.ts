import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo, LookupFunction } from 'node:net';
import { test } from 'node:test';
import {
  createPinnedLookup,
  followPublicHttp,
  isBlockedIpAddress,
  isPublicHttpUrl,
  selectPinnedAddress,
} from './publicFetch';

test('rifiuta schemi, credenziali e indirizzi interni', () => {
  assert.equal(isPublicHttpUrl('file:///etc/passwd'), null);
  assert.equal(isPublicHttpUrl('http://user:secret@example.com/icon.png'), null);
  assert.equal(isPublicHttpUrl('http://127.0.0.1/favicon.ico'), null);
  assert.equal(isPublicHttpUrl('http://169.254.169.254/latest/meta-data'), null);
  assert.equal(isPublicHttpUrl('http://localhost/favicon.ico'), null);
  assert.ok(isPublicHttpUrl('https://cdn.example.com/favicon.png'));
});

test('classifica gli indirizzi non instradabili pubblicamente', () => {
  for (const blocked of [
    '10.1.2.3',
    '192.168.0.8',
    '172.16.0.1',
    '127.0.0.1',
    '0.0.0.0',
    '100.64.0.1',
    '169.254.169.254',
    '192.0.0.1',
    '192.0.2.1',
    '192.88.99.1',
    '198.18.0.1',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '240.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'fc00::1',
    'fe80::1',
    'ff02::1',
    '2001:db8::1',
    '2001::1',
    '2001:100::1',
    '2001:1ff::1',
    '2001:2::1',
    '2002:0808:0808::',
    '64:ff9b::808:808',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:c000:201',
  ]) {
    assert.equal(isBlockedIpAddress(blocked), true, blocked);
  }
  assert.equal(isBlockedIpAddress('8.8.8.8'), false);
  assert.equal(isBlockedIpAddress('1.1.1.1'), false);
  assert.equal(isBlockedIpAddress('100.63.0.1'), false);
  assert.equal(isBlockedIpAddress('2606:4700:4700::1111'), false);
  assert.equal(isBlockedIpAddress('2001:200::1'), false);
  assert.equal(isBlockedIpAddress('::ffff:8.8.8.8'), false);
  assert.equal(isBlockedIpAddress('::ffff:808:808'), false);
});

test('rifiuta un record DNS la cui famiglia non coincide con l’indirizzo', () => {
  assert.equal(selectPinnedAddress([{ address: '1.1.1.1', family: 6 }]), null);
  assert.equal(
    selectPinnedAddress([
      { address: '2606:4700:4700::1111', family: 6 },
      { address: '1.1.1.1', family: 6 },
    ]),
    null,
  );
  assert.deepEqual(selectPinnedAddress([{ address: '2606:4700:4700::1111', family: 6 }]), {
    address: '2606:4700:4700::1111',
    family: 6,
  });
});

test('non sceglie un indirizzo se il DNS ne restituisce uno privato', () => {
  assert.equal(
    selectPinnedAddress([
      { address: '1.1.1.1', family: 4 },
      { address: '10.0.0.1', family: 4 },
    ]),
    null,
  );
  assert.deepEqual(selectPinnedAddress([{ address: '1.1.1.1', family: 4 }]), {
    address: '1.1.1.1',
    family: 4,
  });
});

test('il lookup della connessione usa solo l’indirizzo già verificato', async () => {
  let calls = 0;
  const lookup = createPinnedLookup(async () => {
    calls += 1;
    return [
      { address: '1.1.1.1', family: 4 },
      { address: '1.0.0.1', family: 4 },
    ];
  });
  const chosen = await new Promise<{ address: string; family: number }>((resolve, reject) => {
    lookup('cdn.example', {}, (error, address, family) => {
      if (error) {
        reject(error);
        return;
      }
      if (typeof address !== 'string' || typeof family !== 'number') {
        reject(new Error('attesa modalità single-address'));
        return;
      }
      resolve({ address, family });
    });
  });
  assert.equal(calls, 1);
  assert.deepEqual(chosen, { address: '1.1.1.1', family: 4 });

  const rebound = createPinnedLookup(async () => [
    { address: '1.1.1.1', family: 4 },
    { address: '127.0.0.1', family: 4 },
  ]);
  const error = await new Promise<NodeJS.ErrnoException>((resolve) => {
    rebound('cdn.example', {}, (failure) => {
      resolve(failure ?? new Error('atteso'));
    });
  });
  assert.equal(error.code, 'ENETUNREACH');
});

test('con options.all=true la callback riceve un array di { address, family }', async () => {
  const lookup = createPinnedLookup(async () => [
    { address: '1.1.1.1', family: 4 },
    { address: '1.0.0.1', family: 4 },
  ]);
  const addresses = await new Promise<readonly { address: string; family: number }[]>(
    (resolve, reject) => {
      lookup('cdn.example', { all: true }, (error, result) => {
        if (error) {
          reject(error);
          return;
        }
        if (!Array.isArray(result)) {
          reject(new Error('attesa modalità all'));
          return;
        }
        resolve(result);
      });
    },
  );
  assert.deepEqual(addresses, [{ address: '1.1.1.1', family: 4 }]);

  const rebound = createPinnedLookup(async () => [
    { address: '8.8.8.8', family: 4 },
    { address: '10.0.0.1', family: 4 },
  ]);
  const failure = await new Promise<NodeJS.ErrnoException>((resolve) => {
    rebound('cdn.example', { all: true }, (error) => {
      resolve(error ?? new Error('atteso'));
    });
  });
  assert.equal(failure.code, 'ENETUNREACH');
});

test('https.request invoca createPinnedLookup con all=true e riceve un array, senza uscire in rete', async () => {
  let sawAll = false;
  let secondArgIsArray = false;
  const pinned = createPinnedLookup(async () => [{ address: '1.1.1.1', family: 4 }]);
  const lookup: LookupFunction = (hostname, options, callback) => {
    pinned(hostname, options, (error, address, family) => {
      sawAll = options.all === true;
      secondArgIsArray = Array.isArray(address);
      assert.equal(error, null);
      assert.ok(Array.isArray(address));
      assert.deepEqual(address, [{ address: '1.1.1.1', family: 4 }]);
      const stop: NodeJS.ErrnoException = new Error('stop-after-pinned-lookup');
      stop.code = 'ECONNRESET';
      callback(stop, address, family);
    });
  };

  const requestError = await new Promise<NodeJS.ErrnoException>((resolve, reject) => {
    const req = https.request(
      { hostname: 'pin-test.example', path: '/', method: 'GET', lookup },
      () => reject(new Error('risposta HTTPS non attesa')),
    );
    req.on('error', (error: Error) => {
      resolve(error);
    });
    req.end();
  });

  assert.equal(sawAll, true);
  assert.equal(secondArgIsArray, true);
  assert.equal(requestError.code, 'ECONNRESET');
});

test('https.request con createPinnedLookup resta fail-closed sul loopback', async () => {
  const lookup = createPinnedLookup(async () => [{ address: '127.0.0.1', family: 4 }]);
  const requestError = await new Promise<NodeJS.ErrnoException>((resolve, reject) => {
    const req = https.request(
      { hostname: 'pin-loopback.example', path: '/', method: 'GET', lookup },
      () => reject(new Error('risposta HTTPS non attesa su loopback')),
    );
    req.on('error', (error: Error) => {
      resolve(error);
    });
    req.end();
  });
  assert.equal(requestError.code, 'ENETUNREACH');
});

test('http.request locale accetta il formato callback all=true usato dal pinned lookup', async () => {
  const server = http.createServer((_req, res) => {
    res.statusCode = 200;
    res.end('pinned-ok');
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('listen address');
    const { port } = address as AddressInfo;
    const lookup: LookupFunction = (_hostname, options, callback) => {
      if (options.all === true) {
        callback(null, [{ address: '127.0.0.1', family: 4 }]);
        return;
      }
      callback(null, '127.0.0.1', 4);
    };
    const body = await new Promise<string>((resolve, reject) => {
      http
        .get({ hostname: 'pin.local', port, path: '/', lookup }, (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => {
            chunks.push(chunk);
          });
          res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        })
        .on('error', reject);
    });
    assert.equal(body, 'pinned-ok');
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('consuma il redirect e rifiuta una destinazione privata', async () => {
  const opened: string[] = [];
  const discarded: string[] = [];
  const controller = new AbortController();
  const result = await followPublicHttp(
    new URL('https://cdn.example/a'),
    { signal: controller.signal, maxRedirects: 3, maxBytes: 64 },
    async (url) => {
      opened.push(url.href);
      return {
        statusCode: 302,
        headers: { location: 'http://127.0.0.1/secret' },
        discard: async () => {
          discarded.push(url.href);
        },
        read: async () => Buffer.from('unused'),
      };
    },
  );
  assert.equal(result, null);
  assert.deepEqual(opened, ['https://cdn.example/a']);
  assert.deepEqual(discarded, ['https://cdn.example/a']);
});

test('si ferma al numero massimo di redirect', async () => {
  let opened = 0;
  const controller = new AbortController();
  const result = await followPublicHttp(
    new URL('https://cdn.example/start'),
    { signal: controller.signal, maxRedirects: 3, maxBytes: 64 },
    async (url) => {
      opened += 1;
      return {
        statusCode: 302,
        headers: { location: `https://cdn.example/hop-${opened}` },
        discard: async () => undefined,
        read: async () => Buffer.from(url.href),
      };
    },
  );
  assert.equal(result, null);
  assert.equal(opened, 4);
});

test('il timeout interrompe la lettura del body', async () => {
  const controller = new AbortController();
  const result = await followPublicHttp(
    new URL('https://cdn.example/slow'),
    { signal: controller.signal, maxRedirects: 0, maxBytes: 64 },
    async () => ({
      statusCode: 200,
      headers: {},
      discard: async () => undefined,
      read: (_maxBytes, signal) =>
        new Promise((resolve) => {
          const timer = setTimeout(() => controller.abort(), 15);
          const finish = () => {
            clearTimeout(timer);
            resolve(null);
          };
          if (signal.aborted) {
            finish();
            return;
          }
          signal.addEventListener('abort', finish, { once: true });
        }),
    }),
  );
  assert.equal(result, null);
});
