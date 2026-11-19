import type { CityDetails } from '@/types';
import { publicSiteUrl } from '../config/publicSite';

export interface RouteSeo {
  continent_slug: string;
  nation_slug: string;
  region_slug: string;
  zone_slug: string;
  city_slug: string;
}

type SeoCityDetails = CityDetails['details'] & {
  seo_title?: string;
  seo_description?: string;
  main_image?: string;
};

const CITY_CANONICAL_ATTR = 'data-td-city-canonical';
const CITY_DESCRIPTION_ATTR = 'data-td-city-description';
const CITY_DESCRIPTION_CREATED_ATTR = 'data-td-city-description-created';
const OG_URL_SELECTOR = 'meta[property="og:url"]';
const OG_URL_PREVIOUS = 'data-td-og-url';

let shellCaptured = false;
let shellTitle = '';
let shellDescription = '';
let ownedTitle: string | null = null;
let ownedOgUrl: string | null = null;

function captureShellMetadata(): void {
  if (shellCaptured || typeof document === 'undefined') return;
  shellCaptured = true;
  shellTitle = document.title;
  const meta = document.querySelector('meta[name="description"]');
  shellDescription = meta?.getAttribute('content') ?? '';
}

if (typeof document !== 'undefined') captureShellMetadata();

function presentSegment(value: string | undefined | null): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Percorso canonical della città.
 * Le rotte pubbliche sono `/:continent/:nation/:region/:zone/:city` e
 * `/:continent/:nation/:region/:city`. La regione è obbligatoria: senza di essa
 * la zona occuperebbe il posto della regione, e tre segmenti non sono una rotta.
 * Non si inventano slug e non si usano i default `europa` / `italia` del router.
 */
export function cityCanonicalPath(route: RouteSeo | null): string | null {
  if (!route) return null;
  const continent = presentSegment(route.continent_slug);
  const nation = presentSegment(route.nation_slug);
  const region = presentSegment(route.region_slug);
  const zone = presentSegment(route.zone_slug);
  const city = presentSegment(route.city_slug);
  if (!continent || !nation || !region || !city) return null;
  const segments = zone
    ? [continent, nation, region, zone, city]
    : [continent, nation, region, city];
  return `/${segments.join('/')}`;
}

function usableText(value: string | undefined | null): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

function genericCityDescription(city: CityDetails): string {
  return `Scopri cosa vedere a ${city.name}, esperienze autentiche e consigli locali.`;
}

/** Meta description: testo SEO, oppure la frase generica. Non usa la descrizione editoriale. */
function metaDescription(city: CityDetails, details: SeoCityDetails | undefined): string {
  return usableText(details?.seo_description) ?? genericCityDescription(city);
}

/** JSON-LD: testo SEO, poi `city.description` se non vuota, poi la frase generica. */
function structuredDescription(city: CityDetails, details: SeoCityDetails | undefined): string {
  return (
    usableText(details?.seo_description) ??
    usableText(city.description) ??
    genericCityDescription(city)
  );
}

function cityCanonicalLink(): HTMLLinkElement | null {
  const link = document.querySelector(`link[rel="canonical"][${CITY_CANONICAL_ATTR}]`);
  return link instanceof HTMLLinkElement ? link : null;
}

function clearCityCanonical(): void {
  cityCanonicalLink()?.remove();
}

function descriptionMeta(): HTMLMetaElement | null {
  const meta = document.querySelector('meta[name="description"]');
  return meta instanceof HTMLMetaElement ? meta : null;
}

function setCityTitle(title: string): void {
  captureShellMetadata();
  ownedTitle = title;
  if (document.title !== title) document.title = title;
}

function setCityDescription(description: string): void {
  captureShellMetadata();
  let meta = descriptionMeta();
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'description');
    meta.setAttribute(CITY_DESCRIPTION_CREATED_ATTR, '');
    document.head.appendChild(meta);
  }
  meta.setAttribute(CITY_DESCRIPTION_ATTR, description);
  meta.setAttribute('content', description);
}

function restoreTitleIfOwned(): void {
  if (ownedTitle === null || document.title !== ownedTitle) {
    ownedTitle = null;
    return;
  }
  document.title = shellTitle;
  ownedTitle = null;
}

function restoreDescriptionIfOwned(): void {
  const meta = descriptionMeta();
  if (!meta?.hasAttribute(CITY_DESCRIPTION_ATTR)) return;
  const owned = meta.getAttribute(CITY_DESCRIPTION_ATTR);
  meta.removeAttribute(CITY_DESCRIPTION_ATTR);
  if (meta.getAttribute('content') !== owned) return;
  if (meta.hasAttribute(CITY_DESCRIPTION_CREATED_ATTR)) {
    meta.remove();
    return;
  }
  meta.setAttribute('content', shellDescription);
}

function ogUrlMeta(): HTMLMetaElement | null {
  const meta = document.querySelector(OG_URL_SELECTOR);
  return meta instanceof HTMLMetaElement ? meta : null;
}

function setOgUrl(url: string | null): void {
  const meta = ogUrlMeta();
  if (!meta) {
    if (!url) ownedOgUrl = null;
    return;
  }
  if (url) {
    if (!meta.hasAttribute(OG_URL_PREVIOUS)) {
      meta.setAttribute(OG_URL_PREVIOUS, meta.getAttribute('content') ?? '');
    }
    ownedOgUrl = url;
    if (meta.getAttribute('content') !== url) meta.setAttribute('content', url);
    return;
  }
  if (ownedOgUrl === null) return;
  const current = meta.getAttribute('content');
  const previous = meta.hasAttribute(OG_URL_PREVIOUS) ? meta.getAttribute(OG_URL_PREVIOUS) : null;
  meta.removeAttribute(OG_URL_PREVIOUS);
  if (current === ownedOgUrl && previous !== null) meta.setAttribute('content', previous);
  ownedOgUrl = null;
}

/** Rimuove solo il canonical di questo modulo e ripristina i metadati della shell che risultano ancora suoi. */
export function clearCityMetadata(): void {
  clearCityCanonical();
  setOgUrl(null);
  restoreTitleIfOwned();
  restoreDescriptionIfOwned();
}

/**
 * Gestione centralizzata metadati SEO con Strict Canonical Policy
 */
export const updateCityMetadata = (
  city: CityDetails | null | undefined,
  route: RouteSeo | null,
) => {
  if (!city) {
    clearCityMetadata();
    return null;
  }

  const details = city.details as SeoCityDetails | undefined;

  const newTitle = usableText(details?.seo_title) ?? `${city.name} cosa vedere | Touring Diary`;
  setCityTitle(newTitle);
  setCityDescription(metaDescription(city, details));

  const path = cityCanonicalPath(route);
  if (!path) {
    clearCityCanonical();
    setOgUrl(null);
    return null;
  }

  const canonicalUrl = publicSiteUrl(path);
  let canonical = cityCanonicalLink();
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.setAttribute('rel', 'canonical');
    canonical.setAttribute(CITY_CANONICAL_ATTR, '');
    document.head.appendChild(canonical);
  }
  canonical.setAttribute('href', canonicalUrl);
  setOgUrl(canonicalUrl);

  return canonicalUrl;
};

/**
 * Iniezione Structured Data JSON-LD (TouristDestination)
 * Utilizza esclusivamente i dati certificati del registro.
 */
export const injectJsonLd = (city: CityDetails, canonicalUrl: string) => {
  const id = 'json-ld-city';
  let script = document.getElementById(id) as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = id;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }

  const details = city.details as SeoCityDetails | undefined;
  const description = structuredDescription(city, details);

  const schema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'TouristDestination',
    name: city.name,
    description,
    url: canonicalUrl,
    image: details?.main_image || city.imageUrl,
  };

  const lat = city.coords?.lat;
  const lng = city.coords?.lng;
  if (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng)
  ) {
    schema.geo = {
      '@type': 'GeoCoordinates',
      latitude: lat,
      longitude: lng,
    };
  }

  script.text = JSON.stringify(schema);
  return () => script.remove();
};
