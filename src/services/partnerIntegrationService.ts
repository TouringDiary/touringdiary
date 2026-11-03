import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildAffiliateLink,
  buildProductAffiliateLink,
  mapDbPartnerIntegration,
} from '../domain/partners/partnerAffiliate';
import { redactPartnerSecrets } from '../domain/partners/partnerCredentials';
import type { PartnerCapability, PartnerIntegration, PartnerIntegrations } from '../types';
import type { Database } from '../types/database';

export {
  amazonProductUrl,
  buildAffiliateLink,
  buildProductAffiliateLink,
  mapDbPartnerIntegration,
} from '../domain/partners/partnerAffiliate';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function asSettingsObject(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function categoryPriority(value: unknown): Record<string, string[]> | undefined {
  if (!isRecord(value)) return undefined;
  const next: Record<string, string[]> = {};
  for (const [key, item] of Object.entries(value)) {
    const labels = stringList(item);
    if (labels.length > 0) next[key] = labels;
  }
  return next;
}

function normalizePartnerPayload(body: unknown): PartnerIntegrations {
  const redacted = redactPartnerSecrets(body);
  const record = asSettingsObject(redacted);
  const source = isRecord(record.partners) ? record.partners : record;
  const partners: Record<string, PartnerIntegration> = {};
  for (const [key, value] of Object.entries(source)) {
    if (key === 'category_partner_priority' || key === 'partners') continue;
    if (!isRecord(value)) continue;
    partners[key] = mapDbPartnerIntegration(key, value);
  }
  return {
    partners,
    category_partner_priority: categoryPriority(record.category_partner_priority),
  };
}

/**
 * Servizio per la gestione delle integrazioni con i partner.
 * Fornisce metodi per recuperare, manipolare e utilizzare le configurazioni
 * dei partner (es. Booking, GetYourGuide).
 */
export const partnerIntegrationService = (_supabase: SupabaseClient<Database>) => ({
  /**
   * Recupera le configurazioni pubbliche dei partner dall'API.
   * Non legge `partner_integrations` da PostgREST: la riga intera arriverebbe al browser.
   */
  getPartnerIntegrations: async (): Promise<PartnerIntegrations> => {
    const response = await fetch(`${import.meta.env.VITE_API_URL}/api/partner-integrations`);
    if (!response.ok) {
      console.error('[partnerIntegration] API non disponibile:', response.status);
      return { partners: {} };
    }
    const body: unknown = await response.json();
    return normalizePartnerPayload(body);
  },

  buildAffiliateLink,
  buildProductAffiliateLink,
});

/**
 * Trova un partner specifico per ID dall'oggetto delle integrazioni.
 */
export const getPartnerById = (
  integrations: PartnerIntegrations,
  id: string,
): PartnerIntegration | undefined => {
  const p = integrations.partners?.[id];
  return p?.enabled ? p : undefined;
};

/**
 * Trova il partner di integrazione più adatto in base a un prompt utente.
 */
export const getPartnerByAiIntent = (
  userPrompt: string,
  integrations: PartnerIntegrations,
): PartnerIntegration | undefined => {
  if (!integrations?.partners || !userPrompt) {
    return undefined;
  }

  const lowerCasePrompt = userPrompt.toLowerCase();
  const enabledPartners = Object.values(integrations.partners).filter((p) => p.enabled);

  return enabledPartners.find((partner) => {
    const trigger = partner.ai_hints?.prompt_trigger;
    if (!trigger) return false;

    const triggers = Array.isArray(trigger) ? trigger : [trigger];
    return triggers.some(
      (keyword) => typeof keyword === 'string' && lowerCasePrompt.includes(keyword.toLowerCase()),
    );
  });
};

/**
 * Trova il primo partner abilitato che supporta una data capability.
 */
export const getPartnerByCapability = (
  integrations: PartnerIntegrations | null,
  capability: PartnerCapability,
): PartnerIntegration | undefined => {
  if (!integrations?.partners) {
    return undefined;
  }

  const enabledPartners = Object.values(integrations.partners).filter((p) => p.enabled);

  return enabledPartners.find((partner) => partner.capabilities.includes(capability));
};

/**
 * Risolve il miglior partner disponibile seguendo la priorità definita.
 */
export const resolveBestPartner = (
  integrations: PartnerIntegrations | null,
  options: {
    category?: string;
    capability?: PartnerCapability;
  },
): PartnerIntegration | undefined => {
  if (!integrations?.partners) return undefined;

  // 1. Category Priority mapping
  if (options.category && integrations.category_partner_priority) {
    const catKey = options.category.toLowerCase();
    const priorityList = integrations.category_partner_priority[catKey];
    if (priorityList && Array.isArray(priorityList)) {
      for (const partnerId of priorityList) {
        const p = getPartnerById(integrations, partnerId);
        if (p?.enabled) return p;
      }
    }
  }

  // 2. Global Primary Partner
  const primary = Object.values(integrations.partners).find((p) => p.enabled && p.is_primary);
  if (primary) return primary;

  // 3. Capability Match
  if (options.capability) {
    const p = getPartnerByCapability(integrations, options.capability);
    if (p) return p;
  }

  // 4. Fallback Amazon
  return getPartnerById(integrations, 'amazon');
};
