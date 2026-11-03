import type { PartnerIntegration } from '../../types/partners';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function readAffiliate(value: unknown): PartnerIntegration['affiliate'] | undefined {
  if (!isRecord(value) || typeof value.base_url !== 'string') return undefined;
  return {
    base_url: value.base_url,
    param_name: typeof value.param_name === 'string' ? value.param_name : '',
    tracking_id: typeof value.tracking_id === 'string' ? value.tracking_id : '',
    search_query_param:
      typeof value.search_query_param === 'string' ? value.search_query_param : '',
  };
}

function readTracking(value: unknown): PartnerIntegration['tracking'] | undefined {
  if (!isRecord(value)) return undefined;
  const tier = value.monetization_tier === 'premium' ? 'premium' : 'standard';
  return {
    monetization_tier: tier,
    analytics_event_name:
      typeof value.analytics_event_name === 'string' ? value.analytics_event_name : '',
  };
}

function httpUrl(baseUrl: string): URL | null {
  try {
    const url = new URL(baseUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url;
  } catch {
    return null;
  }
}

function setNamedParam(url: URL, paramName: string, value: string): void {
  const name = paramName.trim();
  if (!name) return;
  url.searchParams.set(name, value);
}

/** Solo una stringa è un testo di configurazione. Un campo assente o di altro tipo non è un nome. */
function configuredText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Il contratto precedente usava `param_name || 'tag'`. Gli spazi non sono un nome. */
function affiliateParamName(paramName: unknown): string {
  return configuredText(paramName) || 'tag';
}

/**
 * URL prodotto sull'origine dell'URL di base ricevuto.
 * Non applica un elenco di domini: un host diverso da Amazon resta quello ricevuto.
 * `/s`, una vetrina o un altro percorso diventano `/dp/{id}`.
 * Un percorso che contiene già `/dp/{id}` sostituisce solo l'identificativo.
 */
export function amazonProductUrl(
  baseUrl: string,
  productId: string,
  paramName: string,
  trackingId: string,
): string {
  const id = productId.trim();
  const url = httpUrl(baseUrl);
  if (!url || !id) return '';
  const parts = url.pathname.split('/');
  const dpIndex = parts.indexOf('dp');
  const currentId = dpIndex >= 0 ? parts[dpIndex + 1] : undefined;
  if (dpIndex >= 0 && currentId) {
    parts[dpIndex + 1] = encodeURIComponent(id);
    url.pathname = parts.join('/');
  } else {
    url.pathname = `/dp/${encodeURIComponent(id)}`;
  }
  setNamedParam(url, paramName, trackingId);
  return url.toString();
}

/**
 * Costruisce un link di affiliazione. Un URL di base non valido restituisce stringa vuota.
 */
export const buildAffiliateLink = (
  partner: PartnerIntegration,
  params: {
    query?: string;
    checkin?: string;
    checkout?: string;
  },
): string => {
  if (!partner.affiliate?.base_url || !partner.affiliate.tracking_id) {
    return '';
  }

  const url = httpUrl(partner.affiliate.base_url);
  if (!url) return '';

  setNamedParam(
    url,
    affiliateParamName(partner.affiliate.param_name),
    partner.affiliate.tracking_id,
  );

  // Campo opzionale: assente, vuoto o non testuale significa «nessun parametro di ricerca».
  // Il link di tracciamento resta; la query del prodotto non viene aggiunta con un nome inventato.
  const searchParam = configuredText(partner.affiliate.search_query_param);
  if (params.query && searchParam) {
    url.searchParams.set(searchParam, params.query);
  }

  if (partner.id === 'booking') {
    if (params.checkin) url.searchParams.set('checkin', params.checkin);
    if (params.checkout) url.searchParams.set('checkout', params.checkout);
  }

  return url.toString();
};

/** Link diretto a un prodotto. Un URL di base non valido restituisce stringa vuota. */
export const buildProductAffiliateLink = (
  partner: PartnerIntegration,
  productId: string,
): string => {
  const product = productId.trim();
  if (!partner.affiliate?.base_url || !partner.affiliate.tracking_id || !product) {
    return '';
  }

  const paramName = affiliateParamName(partner.affiliate.param_name);
  if (partner.id === 'amazon') {
    return amazonProductUrl(
      partner.affiliate.base_url,
      product,
      paramName,
      partner.affiliate.tracking_id,
    );
  }

  const url = httpUrl(partner.affiliate.base_url);
  if (!url) return '';
  setNamedParam(url, paramName, partner.affiliate.tracking_id);

  if (partner.id === 'decathlon' || partner.id === 'booking_gear') {
    url.searchParams.set('product_id', product);
  }

  return url.toString();
};

/** Normalizza un oggetto grezzo nel modello PartnerIntegration, senza credenziali. */
export const mapDbPartnerIntegration = (id: string, raw: unknown): PartnerIntegration => {
  const partner = isRecord(raw) ? raw : {};
  const display = isRecord(partner.display_options) ? partner.display_options : {};
  const hints = isRecord(partner.ai_hints) ? partner.ai_hints : {};
  const promptTrigger = hints.prompt_trigger;
  const triggers = Array.isArray(promptTrigger)
    ? stringList(promptTrigger)
    : typeof promptTrigger === 'string'
      ? [promptTrigger]
      : [];
  const apiConfig = isRecord(partner.api_config) ? partner.api_config : undefined;
  const rawCredentials =
    apiConfig && isRecord(apiConfig.credentials) ? apiConfig.credentials : undefined;
  return {
    id,
    label: typeof partner.label === 'string' && partner.label ? partner.label : id,
    enabled: partner.enabled === true,
    capabilities: stringList(partner.capabilities),
    group: typeof partner.group === 'string' ? partner.group : undefined,
    priority: typeof partner.priority === 'number' ? partner.priority : 0,
    is_primary: partner.is_primary === true,
    display_options: {
      logo_url: typeof display.logo_url === 'string' ? display.logo_url : undefined,
      theme_color: typeof display.theme_color === 'string' ? display.theme_color : undefined,
    },
    ai_hints: {
      prompt_trigger: triggers,
      preferred_for_capability: stringList(hints.preferred_for_capability),
    },
    tracking: readTracking(partner.tracking),
    affiliate: readAffiliate(partner.affiliate),
    api_config: apiConfig
      ? {
          enabled: apiConfig.enabled === true,
          credentials: rawCredentials
            ? {
                ...(typeof rawCredentials.associate_tag === 'string'
                  ? { associate_tag: rawCredentials.associate_tag }
                  : {}),
                ...(typeof rawCredentials.marketplace === 'string'
                  ? { marketplace: rawCredentials.marketplace }
                  : {}),
              }
            : undefined,
        }
      : undefined,
  };
};
