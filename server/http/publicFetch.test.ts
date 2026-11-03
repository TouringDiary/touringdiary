import assert from 'node:assert/strict';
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
      if (error) reject(error);
      else resolve({ address, family });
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
