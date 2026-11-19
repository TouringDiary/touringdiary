const DEFAULT_PUBLIC_SITE_ORIGIN = 'https://touringdiary-it.com';

const PUBLIC_SITE_ORIGIN_PLACEHOLDER = '__PUBLIC_SITE_ORIGIN__';

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

/**
 * Origine pubblica usata da canonical, Open Graph, PDF, export e fallback referral.
 * Stringa vuota o assente: dominio canonico. Uno slash finale viene tolto.
 */
export function resolvePublicSiteOrigin(raw?: string): string {
  const trimmed = raw?.trim() ?? '';
  const candidate = trimmed.length > 0 ? trimmed.replace(/\/+$/, '') : DEFAULT_PUBLIC_SITE_ORIGIN;

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new Error(`Origine pubblica non valida: ${candidate}`);
  }

  if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
    throw new Error(`Origine pubblica con protocollo non ammesso: ${url.protocol}`);
  }
  if (url.username !== '' || url.password !== '') {
    throw new Error('Origine pubblica con credenziali non ammessa.');
  }
  if (url.search !== '' || url.hash !== '') {
    throw new Error('Origine pubblica con query o fragment non ammessa.');
  }
  if (url.pathname !== '/' && url.pathname !== '') {
    throw new Error('Origine pubblica non può contenere un percorso.');
  }

  return url.origin;
}

function configuredPublicSiteOrigin(): string | undefined {
  try {
    const raw = import.meta.env.VITE_PUBLIC_SITE_ORIGIN;
    return typeof raw === 'string' ? raw : undefined;
  } catch {
    return undefined;
  }
}

export function publicSiteOrigin(): string {
  return resolvePublicSiteOrigin(configuredPublicSiteOrigin());
}

function requireExplicitOrigin(origin: string): string {
  if (origin.trim().length === 0) {
    throw new Error('Origine pubblica non valida.');
  }
  return resolvePublicSiteOrigin(origin);
}

export function publicSiteHost(origin = publicSiteOrigin()): string {
  return new URL(requireExplicitOrigin(origin)).host;
}

/** Percorso del sito, query o fragment. Non accetta un URL assoluto né un percorso che esce dal sito. */
export function publicSiteUrl(path: string, origin = publicSiteOrigin()): string {
  const base = requireExplicitOrigin(origin);
  if (
    path.startsWith('//') ||
    path.includes('\\') ||
    path.split('/').includes('..') ||
    /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(path)
  ) {
    throw new Error('publicSiteUrl accetta solo un percorso del sito.');
  }
  if (path === '' || path === '/') return `${base}/`;
  if (path.startsWith('/') || path.startsWith('?') || path.startsWith('#')) {
    return `${base}${path}`;
  }
  return `${base}/${path}`;
}

/** Sostituisce il segnaposto di index.html. Fallisce se il segnaposto resta nel risultato. */
export function applyPublicSiteOriginToHtml(html: string, origin: string): string {
  const marker = `content="${PUBLIC_SITE_ORIGIN_PLACEHOLDER}/"`;
  if (!html.includes(marker)) {
    throw new Error("index.html non contiene og:url con il segnaposto dell'origine pubblica.");
  }
  const normalized = resolvePublicSiteOrigin(origin);
  const next = html.replaceAll(marker, `content="${normalized}/"`);
  if (next.includes(PUBLIC_SITE_ORIGIN_PLACEHOLDER)) {
    throw new Error("Il segnaposto dell'origine pubblica è rimasto nell'HTML.");
  }
  return next;
}
