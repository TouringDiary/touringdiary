import type { LookupAddress, LookupOptions } from 'node:dns';
import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';

const BLOCKED_HOSTS = new Set(['localhost', 'localhost.localdomain', 'metadata.google.internal']);

type AddressRecord = LookupAddress;

/** Argomento callback di `net.LookupFunction` (stesso contratto di `https.request` / `http.request`). */
type LookupResultCallback = Parameters<LookupFunction>[2];

/**
 * Completa la callback DNS nel formato richiesto da Node:
 * - `options.all === true` → `(err, LookupAddress[])`
 * - altrimenti → `(err, address, family)`
 */
function finishLookup(
  options: LookupOptions,
  callback: LookupResultCallback,
  result: { error: NodeJS.ErrnoException } | { record: AddressRecord },
): void {
  if ('error' in result) {
    if (options.all === true) {
      callback(result.error, []);
      return;
    }
    callback(result.error, '', 4);
    return;
  }
  if (options.all === true) {
    callback(null, [result.record]);
    return;
  }
  callback(null, result.record.address, result.record.family);
}

function blockedAddressError(): NodeJS.ErrnoException {
  const error: NodeJS.ErrnoException = new Error('indirizzo non pubblico');
  error.code = 'ENETUNREACH';
  return error;
}

function isBlockedIpv4(address: string): boolean {
  const parts = address.split('.');
  if (parts.length !== 4) return true;
  const nums = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : Number.NaN));
  if (nums.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b, c] = nums;
  if (a === undefined || b === undefined || c === undefined) return true;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 88 && c === 99) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return false;
}

function expandIpv6(address: string): string[] | null {
  const withoutZone = address.split('%')[0] ?? address;
  if (withoutZone !== address) return null;
  if (withoutZone.includes('.')) {
    const lastColon = withoutZone.lastIndexOf(':');
    const dotted = withoutZone.slice(lastColon + 1);
    if (isIP(dotted) !== 4 || isBlockedIpv4(dotted)) return null;
    const octets = dotted.split('.').map((part) => Number(part));
    const [o0, o1, o2, o3] = octets;
    if (o0 === undefined || o1 === undefined || o2 === undefined || o3 === undefined) return null;
    const high = ((o0 << 8) | o1).toString(16);
    const low = ((o2 << 8) | o3).toString(16);
    return expandIpv6(`${withoutZone.slice(0, lastColon)}:${high}:${low}`);
  }
  const halves = withoutZone.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (halves.length === 1 && head.length !== 8) return null;
  const missing = 8 - head.length - tail.length;
  if (missing < 0) return null;
  const groups =
    halves.length === 1 ? head : [...head, ...Array<string>(missing).fill('0'), ...tail];
  if (groups.length !== 8) return null;
  if (groups.some((group) => !/^[0-9a-f]{1,4}$/i.test(group))) return null;
  return groups.map((group) => group.padStart(4, '0').toLowerCase());
}

function ipv4FromGroups(high: string, low: string): string {
  const left = Number.parseInt(high, 16);
  const right = Number.parseInt(low, 16);
  return `${(left >> 8) & 255}.${left & 255}.${(right >> 8) & 255}.${right & 255}`;
}

function isBlockedIpv6(address: string): boolean {
  const groups = expandIpv6(address);
  if (!groups) return true;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
  if (!g0 || !g1 || !g2 || !g3 || !g4 || !g5 || !g6 || !g7) return true;
  if (
    g0 === '0000' &&
    g1 === '0000' &&
    g2 === '0000' &&
    g3 === '0000' &&
    g4 === '0000' &&
    g5 === 'ffff'
  ) {
    return isBlockedIpv4(ipv4FromGroups(g6, g7));
  }
  const first = Number.parseInt(g0, 16);
  const second = Number.parseInt(g1, 16);
  const third = Number.parseInt(g2, 16);
  if (first < 0x2000 || first > 0x3fff) return true;
  if (first === 0x2001 && second <= 0x01ff) return true;
  if (first === 0x2001 && second === 0x2 && third === 0) return true;
  if (first === 0x2001 && second === 0xdb8) return true;
  if (first === 0x2001 && second >= 0x10 && second <= 0x1f) return true;
  if (first === 0x2001 && second >= 0x20 && second <= 0x2f) return true;
  if (first === 0x2002 || first === 0x3ffe) return true;
  return false;
}

export function isBlockedIpAddress(address: string): boolean {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, '');
  if (normalized.startsWith('::ffff:')) {
    const embedded = normalized.slice('::ffff:'.length);
    if (isIP(embedded) === 4) return isBlockedIpv4(embedded);
  }
  const version = isIP(normalized);
  if (version === 4) return isBlockedIpv4(normalized);
  if (version === 6) return isBlockedIpv6(normalized);
  return true;
}

function addressFamily(address: string): 4 | 6 | null {
  const version = isIP(address);
  if (version === 4 || version === 6) return version;
  return null;
}

/** Indirizzo usato dal socket. Famiglia incoerente o indirizzo non pubblico: nessun indirizzo. */
export function selectPinnedAddress(records: readonly AddressRecord[]): AddressRecord | null {
  if (records.length === 0) return null;
  for (const record of records) {
    if (addressFamily(record.address) !== record.family || isBlockedIpAddress(record.address)) {
      return null;
    }
  }
  const chosen = records[0];
  return chosen ? { address: chosen.address, family: chosen.family } : null;
}

export function createPinnedLookup(
  resolveAll: (hostname: string) => Promise<readonly AddressRecord[]>,
): LookupFunction {
  return (hostname, options, callback) => {
    void resolveAll(hostname).then(
      (records) => {
        const chosen = selectPinnedAddress(records);
        if (!chosen) {
          finishLookup(options, callback, { error: blockedAddressError() });
          return;
        }
        finishLookup(options, callback, { record: chosen });
      },
      (error: unknown) => {
        const failure: NodeJS.ErrnoException = error instanceof Error ? error : new Error('dns');
        finishLookup(options, callback, { error: failure });
      },
    );
  };
}

const pinnedLookup = createPinnedLookup(async (hostname) => {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => ({ address: record.address, family: record.family }));
});

export function isPublicHttpUrl(value: string): URL | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || BLOCKED_HOSTS.has(host)) return null;
  if (isIP(host) && isBlockedIpAddress(host)) return null;
  return url;
}

export async function resolvesToPublicAddress(url: URL): Promise<boolean> {
  if (isIP(url.hostname)) return !isBlockedIpAddress(url.hostname);
  try {
    const records = await lookup(url.hostname, { all: true, verbatim: true });
    return selectPinnedAddress(records) !== null;
  } catch {
    return false;
  }
}

export interface PinnedExchange {
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  discard: () => Promise<void>;
  read: (maxBytes: number, signal: AbortSignal) => Promise<Buffer | null>;
}

function headerValue(headers: http.IncomingHttpHeaders, name: string): string | null {
  const value = headers[name];
  if (Array.isArray(value)) return value[0] ?? null;
  return typeof value === 'string' ? value : null;
}

function discardMessage(message: http.IncomingMessage, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    };
    const onAbort = () => {
      message.destroy();
      finish();
    };
    if (signal.aborted) {
      message.destroy();
      resolve();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    message.on('error', finish);
    message.on('end', finish);
    message.resume();
  });
}

function readMessage(
  message: http.IncomingMessage,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Buffer | null> {
  const declared = Number(headerValue(message.headers, 'content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    message.destroy();
    return Promise.resolve(null);
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    const finish = (result: Buffer | null, error?: Error) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      message.off('data', onData);
      message.off('end', onEnd);
      message.off('error', onError);
      if (error && !signal.aborted) reject(error);
      else resolve(result);
    };
    const onAbort = () => {
      message.destroy();
      finish(null);
    };
    const onData = (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        message.destroy();
        finish(null);
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () => finish(total > 0 ? Buffer.concat(chunks, total) : null);
    const onError = (error: Error) => finish(null, error);
    if (signal.aborted) {
      message.destroy();
      finish(null);
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    message.on('data', onData);
    message.on('end', onEnd);
    message.on('error', onError);
  });
}

function requestPinned(url: URL, signal: AbortSignal): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const encrypted = url.protocol === 'https:';
    const options: https.RequestOptions = {
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port === '' ? undefined : url.port,
      path: `${url.pathname}${url.search}`,
      method: 'GET',
      lookup: pinnedLookup,
      signal,
    };
    if (encrypted && isIP(url.hostname) === 0) options.servername = url.hostname;
    const req = (encrypted ? https : http).request(options, resolve);
    req.on('error', reject);
    req.end();
  });
}

async function openPinned(url: URL, signal: AbortSignal): Promise<PinnedExchange | null> {
  try {
    const message = await requestPinned(url, signal);
    return {
      statusCode: message.statusCode ?? 0,
      headers: message.headers,
      discard: () => discardMessage(message, signal),
      read: (maxBytes) => readMessage(message, maxBytes, signal),
    };
  } catch (error) {
    if (signal.aborted) throw error;
    return null;
  }
}

export async function followPublicHttp(
  initial: URL,
  options: { signal: AbortSignal; maxRedirects: number; maxBytes: number },
  open: (url: URL, signal: AbortSignal) => Promise<PinnedExchange | null> = openPinned,
): Promise<{ bytes: Buffer; headers: http.IncomingHttpHeaders } | null> {
  let current = initial;
  for (let hop = 0; hop <= options.maxRedirects; hop += 1) {
    if (options.signal.aborted) throw new Error('aborted');
    const exchange = await open(current, options.signal);
    if (!exchange) return null;
    if (exchange.statusCode >= 300 && exchange.statusCode < 400) {
      const location = headerValue(exchange.headers, 'location');
      if (!location || hop === options.maxRedirects) {
        await exchange.discard();
        return null;
      }
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        await exchange.discard();
        return null;
      }
      const safe = isPublicHttpUrl(next.href);
      await exchange.discard();
      if (!safe) return null;
      current = safe;
      continue;
    }
    if (exchange.statusCode < 200 || exchange.statusCode >= 300) {
      await exchange.discard();
      return null;
    }
    const bytes = await exchange.read(options.maxBytes, options.signal);
    if (!bytes) return null;
    return { bytes, headers: exchange.headers };
  }
  return null;
}

export function fetchPinnedPublic(
  url: URL,
  options: { signal: AbortSignal; maxRedirects: number; maxBytes: number },
): Promise<{ bytes: Buffer; headers: http.IncomingHttpHeaders } | null> {
  return followPublicHttp(url, options);
}
