import { type Request, type Response, Router } from 'express';
import { fetchPinnedPublic, isPublicHttpUrl } from '../http/publicFetch';
import { supabaseAdmin, supabaseClient } from '../supabaseAdmin';

const FAVICON_SETTING_KEY = 'favicon_image';
const UPSTREAM_FETCH_TIMEOUT_MS = 2500;
const MAX_FAVICON_BYTES = 256 * 1024;
const MAX_REDIRECTS = 3;
const UPSTREAM_CACHE_HEADERS = ['etag', 'last-modified'] as const;
const ALLOWED_FAVICON_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]);

/** Minimal brand-colored SVG served when Asset Globali has no favicon URL. */
const DEFAULT_FAVICON_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" rx="6" fill="#020617"/>
  <circle cx="16" cy="14" r="7" fill="#f59e0b"/>
  <rect x="10" y="22" width="12" height="3" rx="1.5" fill="#e2e8f0"/>
</svg>`;

const router = Router();

async function resolveFaviconUrl(): Promise<string | null> {
  const client = supabaseAdmin ?? supabaseClient;
  const { data, error } = await client
    .from('global_settings')
    .select('value')
    .eq('key', FAVICON_SETTING_KEY)
    .maybeSingle();

  if (error) {
    console.warn('[favicon] global_settings read failed:', error.message);
    return null;
  }

  return readFaviconSetting(data?.value);
}

function readFaviconSetting(raw: unknown): string | null {
  if (typeof raw === 'string') return raw.trim() || null;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const url = Object.entries(raw).find(([key]) => key === 'url')?.[1];
  return typeof url === 'string' ? url.trim() || null : null;
}

function sendDefaultFavicon(res: Response): void {
  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.status(200).send(DEFAULT_FAVICON_SVG);
}

type RasterFavicon = 'png' | 'jpeg' | 'gif' | 'webp' | 'ico';

function startsWith(bytes: Buffer, prefix: readonly number[]): boolean {
  return prefix.every((value, index) => bytes[index] === value);
}

function detectRasterFavicon(bytes: Buffer): RasterFavicon | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (
    bytes.subarray(0, 6).toString('ascii') === 'GIF87a' ||
    bytes.subarray(0, 6).toString('ascii') === 'GIF89a'
  ) {
    return 'gif';
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  if (startsWith(bytes, [0x00, 0x00, 0x01, 0x00]) || startsWith(bytes, [0x00, 0x00, 0x02, 0x00]))
    return 'ico';
  return null;
}

function mimeForRaster(format: RasterFavicon): string {
  switch (format) {
    case 'png':
      return 'image/png';
    case 'jpeg':
      return 'image/jpeg';
    case 'gif':
      return 'image/gif';
    case 'webp':
      return 'image/webp';
    case 'ico':
      return 'image/x-icon';
  }
}

/** SVG remoto escluso. Il MIME dichiarato deve concordare con i byte, se presente. */
export function rasterFaviconType(bytes: Buffer, declaredHeader: string | null): string | null {
  const detected = detectRasterFavicon(bytes);
  if (!detected) return null;
  const declared = declaredHeader?.split(';')[0]?.trim().toLowerCase() ?? '';
  const canonical = mimeForRaster(detected);
  if (!declared) return canonical;
  if (!ALLOWED_FAVICON_TYPES.has(declared) || declared === 'image/svg+xml') return null;
  const compatible =
    declared === canonical || (detected === 'ico' && declared === 'image/vnd.microsoft.icon');
  return compatible ? declared : null;
}

function responseHeader(
  headers: { [key: string]: string | string[] | undefined },
  name: string,
): string | null {
  const value = headers[name];
  if (Array.isArray(value)) return value[0] ?? null;
  return typeof value === 'string' ? value : null;
}

/**
 * GET /favicon.ico — always HTTP 200.
 * Proxies Admin → Asset Globali `favicon_image` when set; otherwise default SVG.
 */
router.get('/favicon.ico', async (_req: Request, res: Response) => {
  try {
    const url = await resolveFaviconUrl();
    const target = url ? isPublicHttpUrl(url) : null;
    if (!target) {
      sendDefaultFavicon(res);
      return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_FETCH_TIMEOUT_MS);
    const image = await fetchPinnedPublic(target, {
      signal: controller.signal,
      maxRedirects: MAX_REDIRECTS,
      maxBytes: MAX_FAVICON_BYTES,
    }).finally(() => {
      clearTimeout(timeoutId);
    });
    const contentType = image
      ? rasterFaviconType(image.bytes, responseHeader(image.headers, 'content-type'))
      : null;
    if (!image || !contentType) {
      console.warn('[favicon] risorsa remota non utilizzabile');
      sendDefaultFavicon(res);
      return;
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=300');
    for (const header of UPSTREAM_CACHE_HEADERS) {
      const value = responseHeader(image.headers, header);
      if (value) res.setHeader(header, value);
    }
    res.status(200).send(image.bytes);
  } catch (err) {
    console.warn('[favicon] proxy error:', err);
    sendDefaultFavicon(res);
  }
});

export default router;
