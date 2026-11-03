import {
  buildDesignSystemSnapshot,
  type DesignSystemSnapshot,
  rulesArrayToMap,
  rulesMapFromSnapshot,
} from '@/domain/designSystem/designSnapshot';
import { redactPartnerSecrets } from '@/domain/partners/partnerCredentials';
import {
  PLATFORM_PLACEHOLDER_SETTING_KEYS,
  type PlatformPlaceholderSettingsSnapshot,
} from '@/domain/placeholders/platformPlaceholderOrigin';
import {
  createPlatformPlaceholderRegistry,
  mergeRetiredPlatformPlaceholderUrls,
  type PlatformPlaceholderRegistry,
} from '@/domain/placeholders/platformPlaceholderRegistry';
import type { Database, Json } from '@/types/supabase';
import type { GlobalSetting, StyleRule } from '../types';
import { supabase } from './supabaseClient';

type DesignSystemRuleInsert = Database['public']['Tables']['design_system_rules']['Insert'];

/** Maps domain StyleRule → typed Supabase Insert (required DB strings default to ''). */
const toDesignSystemRuleInsert = (rule: StyleRule): DesignSystemRuleInsert => ({
  component_key: rule.component_key,
  element_name: rule.element_name ?? '',
  // Insert.section is non-null string in generated types (DB NOT NULL).
  section: rule.section ?? '',
  css_class: rule.css_class ?? null,
  font_family: rule.font_family ?? '',
  text_size: rule.text_size ?? '',
  font_weight: rule.font_weight ?? '',
  line_height: rule.line_height ?? null,
  text_transform: rule.text_transform ?? null,
  tracking: rule.tracking ?? null,
  color_class: rule.color_class ?? null,
  effect_class: rule.effect_class ?? null,
  preview_text: rule.preview_text ?? null,
  updated_at: new Date().toISOString(),
});

// --- CHIAVI DELLE IMPOSTAZIONI ---
export const SETTINGS_KEYS = {
  // AI & Prompts
  AI_ENABLED: 'ai_enabled',
  PROMPT_CITY_AUDIT: 'prompt_city_audit',
  PROMPT_PEOPLE_SUGGEST: 'prompt_people_suggest',
  PROMPT_SYSTEM_HEADER: 'prompt_system_header',
  AI_TYPING_SUGGESTIONS: 'ai_typing_suggestions',

  // Marketing & Pricing
  MARKETING_PROMO_TYPES: 'marketing_promo_types',

  // Design & UI Assets
  HERO_IMAGE: 'hero_image',
  DEFAULT_PATRON_IMAGE: 'default_patron_image',
  AUTH_BACKGROUND_IMAGE: 'auth_background_image',
  SOCIAL_CANVAS_BG: 'social_canvas_bg',
  AI_CONSULTANT_BG: 'ai_consultant_bg',
  /** Browser favicon — served at GET /favicon.ico via Express proxy. */
  FAVICON_IMAGE: 'favicon_image',
  CATEGORY_PLACEHOLDERS: 'category_placeholders',
  SUITCASE_PLACEHOLDERS: 'suitcase_placeholders',
  FAMOUS_PERSON_CATEGORY_PLACEHOLDERS: 'famous_person_category_placeholders',
  FAMOUS_PERSON_GENERAL_PLACEHOLDER: 'famous_person_general_placeholder',
  /** Former Asset Globali URLs — Placeholder origin tombstones for Photo write-boundary. */
  RETIRED_PLATFORM_PLACEHOLDER_URLS: 'retired_platform_placeholder_urls',

  // Taxonomy & Data Structure
  TAXONOMY_NORMALIZATION: 'taxonomy_normalization',
  TAXONOMY_MAP: 'taxonomy_map',
  EVENT_CANONICAL_LIST: 'event_canonical_list',
  EVENT_TAXONOMY_MAP: 'event_taxonomy_map',
  POI_STRUCTURE: 'poi_structure',
  POI_ADVANCED_STRUCTURE: 'poi_advanced_structure',
  POI_CATEGORIES_CONFIG: 'poi_categories_config',

  // App-wide Configurations
  TRAVEL_STYLES_CONFIG: 'travel_styles_config',
  SERVICES_CONFIG: 'services_config',
  SERVICES_TYPE_MAPPING: 'services_type_mapping',
  GEO_OPTIONS: 'geo_options',
  PARTNER_INTEGRATIONS: 'partner_integrations',

  // Onboarding & UX Flow
  ONBOARDING_CONFIG: 'onboarding_config',

  // Storage & quote (Fase 10 allegati workspace — configurazione admin, nessun hardcode)
  STORAGE_LIMITS: 'storage_limits',

  // Collaborazione live — lock timeout e heartbeat (§18.1)
  COLLABORATION_LIVE_CONFIG: 'collaboration_live_config',

  // Motore workspace/collaborazione — governance globale (Fase 10 Admin)
  WORKSPACE_ENGINE_CONFIG: 'workspace_engine_config',

  /**
   * Design Snapshot (PO-BOOT-05 / STEP S.1).
   * Payload versionato `{ version, generatedAt, rules }` — first paint senza fetch Design remoto.
   */
  DESIGN_SYSTEM_SNAPSHOT: 'design_system_snapshot',
};

/**
 * Stesse chiavi pubbliche di GET /api/bootstrap/all, senza partner_integrations:
 * PostgREST non può redigere il JSON e non deve ricevere quella riga.
 * I prompt di sistema non sono in elenco.
 */
const POSTGREST_PUBLIC_SETTING_KEYS = [
  'ai_box',
  'ai_emergency_stop',
  'ai_enabled',
  'ai_typing_suggestions',
  'ai_consultant_bg',
  'auth_background_image',
  'category_placeholders',
  'collaboration_live_config',
  'default_patron_image',
  'design_system_snapshot',
  'event_canonical_list',
  'event_taxonomy_map',
  'famous_person_category_placeholders',
  'famous_person_general_placeholder',
  'favicon_image',
  'geo_options',
  'hero_image',
  'onboarding_config',
  'poi_advanced_structure',
  'poi_categories_config',
  'poi_structure',
  'retired_platform_placeholder_urls',
  'service',
  'services_config',
  'services_type_mapping',
  'social_canvas_bg',
  'storage_limits',
  'suitcase_placeholders',
  'taxonomy_map',
  'taxonomy_normalization',
  'ticker_config',
  'travel_styles_config',
  'workspace_engine_config',
] as const;

const CACHED_BOOTSTRAP_SETTING_KEYS = new Set<string>([
  ...POSTGREST_PUBLIC_SETTING_KEYS,
  'partner_integrations',
]);

/**
 * Lettura di una singola riga. `social_preview_config` non è nel bootstrap:
 * la pagina social la chiede da sola e contiene titolo, descrizione e immagine.
 */
const SINGLE_ROW_SETTING_KEYS = new Set<string>([
  ...POSTGREST_PUBLIC_SETTING_KEYS,
  'social_preview_config',
]);

const BLOCKED_GENERIC_WRITE_KEYS = new Set<string>([
  SETTINGS_KEYS.PARTNER_INTEGRATIONS,
  SETTINGS_KEYS.PROMPT_CITY_AUDIT,
  SETTINGS_KEYS.PROMPT_PEOPLE_SUGGEST,
  SETTINGS_KEYS.PROMPT_SYSTEM_HEADER,
]);

// --- CACHE IN MEMORIA & LOCK ---
const settingsCache: Map<string, Json> = new Map();
let designRulesCache: StyleRule[] | null = null;
/** Regole Design arrivate con `/api/bootstrap/all` — solo seed first-paint se Snapshot assente. */
let bootstrapDesignRulesHint: StyleRule[] | null = null;
let pendingLoadPromise: Promise<boolean> | null = null;

const BOOTSTRAP_REQUEST_MS = 5000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readStyleRule(value: unknown): StyleRule | null {
  if (!isRecord(value) || typeof value.component_key !== 'string' || value.component_key === '') {
    return null;
  }
  const rule: StyleRule = { component_key: value.component_key };
  if (value.element_name !== undefined && value.element_name !== null) {
    if (typeof value.element_name !== 'string') return null;
    rule.element_name = value.element_name;
  }
  const optional = [
    'section',
    'css_class',
    'font_family',
    'text_size',
    'font_weight',
    'line_height',
    'text_transform',
    'tracking',
    'color_class',
    'effect_class',
    'preview_text',
  ] as const;
  for (const field of optional) {
    const fieldValue = value[field];
    if (fieldValue === undefined) continue;
    if (fieldValue !== null && typeof fieldValue !== 'string') return null;
    rule[field] = fieldValue;
  }
  return rule;
}

function readStyleRules(value: unknown): StyleRule[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const rules: StyleRule[] = [];
  for (const item of value) {
    const rule = readStyleRule(item);
    if (!rule) return null;
    rules.push(rule);
  }
  return rules;
}

/**
 * Contratto di `GET /api/bootstrap/all`: `success`, `settings` e `designSystem`
 * sono sempre presenti. L'array di regole vuoto è valido e non produce un hint.
 * Un `designSystem` assente, non array o con una regola non valida rende il
 * payload incompleto: la cache precedente non va toccata.
 * Una riga che non è un oggetto, o senza `key` testuale, invalida il payload.
 * Una chiave sconosciuta ma testuale si ignora. `settings` vuoto è valido.
 */
function readCachedBootstrapSettings(settings: unknown[]): Map<string, Json> | null {
  const next = new Map<string, Json>();
  for (const setting of settings) {
    if (!isRecord(setting) || typeof setting.key !== 'string') return null;
    if (!CACHED_BOOTSTRAP_SETTING_KEYS.has(setting.key)) continue;
    const value =
      setting.key === SETTINGS_KEYS.PARTNER_INTEGRATIONS
        ? redactPartnerSecrets(setting.value)
        : setting.value;
    if (!isJsonValue(value)) return null;
    next.set(setting.key, value);
  }
  return next;
}

function readBootstrapPayload(
  value: unknown,
): { settings: Map<string, Json>; designHint: StyleRule[] | null } | null {
  if (!isRecord(value) || value.success !== true) return null;
  if (!Array.isArray(value.settings) || !Array.isArray(value.designSystem)) return null;
  const settings = readCachedBootstrapSettings(value.settings);
  if (!settings) return null;
  if (value.designSystem.length === 0) {
    return { settings, designHint: null };
  }
  const designHint = readStyleRules(value.designSystem);
  if (!designHint) return null;
  return { settings, designHint };
}

function isJsonValue(value: unknown): value is Json {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return true;
  }
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (typeof value === 'object') return Object.values(value).every(isJsonValue);
  return false;
}

export const getBootstrapDesignRulesHint = (): StyleRule[] | null => bootstrapDesignRulesHint;

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

/** Termina quando vince `work` o quando il timeout abortisce il segnale. */
function untilAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      reject(error);
    };
    const succeed = (value: T) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      resolve(value);
    };
    const onAbort = () => fail(abortError());
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
    work.then(
      (value) => {
        if (signal.aborted) fail(abortError());
        else succeed(value);
      },
      (error: unknown) => fail(error),
    );
  });
}

/**
 * Popola la cache globale settings. Ritorna `true` solo se almeno un percorso
 * (API bootstrap o fallback Supabase) ha completato con successo il caricamento.
 */
export const loadGlobalCache = async (): Promise<boolean> => {
  if (pendingLoadPromise) return pendingLoadPromise;

  console.log('[Cache] Starting loadGlobalCache...');
  const startTime = Date.now();

  pendingLoadPromise = (async (): Promise<boolean> => {
    try {
      // 1. TENTA IL CARICAMENTO TRAMITE API LOCALE (MOLTO PIÙ VELOCE IN IFRAME)
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), BOOTSTRAP_REQUEST_MS);
        try {
          const apiResponse = await untilAbort(
            fetch(`${import.meta.env.VITE_API_URL}/api/bootstrap/all`, {
              signal: controller.signal,
            }),
            controller.signal,
          );
          if (apiResponse.ok) {
            const accepted = readBootstrapPayload(
              await untilAbort(apiResponse.json(), controller.signal),
            );
            if (accepted) {
              settingsCache.clear();
              for (const [key, value] of accepted.settings) {
                settingsCache.set(key, value);
              }
              // Design remoto SoT: non popola designRulesCache (override async in ConfigContext).
              // Hint first-paint solo se Snapshot settings assente.
              bootstrapDesignRulesHint = accepted.designHint;
              console.log(
                `[Cache] Bootstrap loaded from API in ${Date.now() - startTime}ms.`,
                settingsCache.size,
                'settings',
              );
              return true;
            }
          }
        } finally {
          clearTimeout(timeoutId);
        }
      } catch (apiError) {
        console.warn(
          '[Cache] Local API Bootstrap failed or timeout, falling back to Supabase.',
          apiError,
        );
      }

      // 2. FALLBACK A SUPABASE
      // Il client PostgREST non è annullabile. Il bootstrap può attendere fino a
      // 5s e questo fallback altri 5s: il limite complessivo non è 5s.
      // `then` è chiamato una sola volta, così la query non parte due volte.
      // Se vince il timeout, l'esito tardivo non scrive: la scrittura è dopo l'await.
      console.log('[Cache] Using Supabase fallback for global settings...');

      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new Error('Timeout: global_settings non risponde in 5s')),
          5000,
        );
      });
      const queryPromise = Promise.resolve(
        supabase
          .from('global_settings')
          .select('key, value')
          .in('key', [...POSTGREST_PUBLIC_SETTING_KEYS]),
      );
      void queryPromise.then(
        () => undefined,
        () => undefined,
      );

      const result = await Promise.race([queryPromise, timeoutPromise]).finally(() => {
        if (timeoutId !== undefined) clearTimeout(timeoutId);
      });

      const { data, error } = result;

      if (error) {
        console.error('[Cache] Failed to fetch global settings from Supabase:', error);
        return false;
      }

      if (data) {
        settingsCache.clear();
        bootstrapDesignRulesHint = null;
        for (const setting of data) {
          if (setting.key === SETTINGS_KEYS.PARTNER_INTEGRATIONS) continue;
          settingsCache.set(setting.key, setting.value);
        }
        console.log(
          `[Cache] Global settings fallback loaded in ${Date.now() - startTime}ms.`,
          settingsCache.size,
          'keys',
        );
        return true;
      }

      return false;
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);
      console.error('[Cache] Error/Timeout during global cache load:', message);
      return false;
    } finally {
      pendingLoadPromise = null;
    }
  })();

  return pendingLoadPromise;
};

export const getCachedSetting = <T>(key: string): T | null => {
  return settingsCache.get(key) as T | null;
};

/** Placeholder immagine per categoria POI (`global_settings.category_placeholders`). */
export const getCategoryPlaceholders = (): Record<string, string> | null =>
  getCachedSetting<Record<string, string>>(SETTINGS_KEYS.CATEGORY_PLACEHOLDERS);

/**
 * Registry URL dei Placeholder da Asset Globali (cache bootstrap).
 * Origine = chiavi PLATFORM_PLACEHOLDER_SETTING_KEYS — non euristiche URL.
 */
export const getPlatformPlaceholderRegistry = (): PlatformPlaceholderRegistry => {
  const snapshot: PlatformPlaceholderSettingsSnapshot = {};
  for (const key of PLATFORM_PLACEHOLDER_SETTING_KEYS) {
    snapshot[key] = getCachedSetting(key) ?? undefined;
  }
  return createPlatformPlaceholderRegistry(snapshot);
};

/** Come `getPlatformPlaceholderRegistry`, ma attende il bootstrap settings se in corso. */
export const getPlatformPlaceholderRegistryAsync =
  async (): Promise<PlatformPlaceholderRegistry> => {
    if (pendingLoadPromise) {
      await pendingLoadPromise;
    }
    return getPlatformPlaceholderRegistry();
  };

/** Serializes retire registry writes within this client instance (read-merge-save is not atomic). */
let retirePlatformPlaceholderQueue: Promise<void> = Promise.resolve();

const retirePlatformPlaceholderUrlsImpl = async (
  urls: ReadonlyArray<string | null | undefined>,
): Promise<string[]> => {
  const existing =
    (await getSetting<string[]>(SETTINGS_KEYS.RETIRED_PLATFORM_PLACEHOLDER_URLS)) ?? [];
  const merged = mergeRetiredPlatformPlaceholderUrls(existing, urls);

  if (merged.length === existing.length && merged.every((url, i) => url === existing[i])) {
    return existing;
  }

  await saveSetting(SETTINGS_KEYS.RETIRED_PLATFORM_PLACEHOLDER_URLS, merged);
  return merged;
};

/**
 * Record URLs that leave Asset Globali as retired Placeholder origin.
 * Photo write-boundary (`assertPhotographWrite`) reads them via the registry.
 * Call after the active setting SoT update succeeds so origin is not lost on replacement.
 */
export const retirePlatformPlaceholderUrls = async (
  urls: ReadonlyArray<string | null | undefined>,
): Promise<string[]> => {
  const operation = retirePlatformPlaceholderQueue.then(() =>
    retirePlatformPlaceholderUrlsImpl(urls),
  );
  retirePlatformPlaceholderQueue = operation.then(
    () => undefined,
    () => undefined,
  );
  return operation;
};

export const getSettings = async (): Promise<GlobalSetting[]> => {
  const { data, error } = await supabase
    .from('global_settings')
    .select('key, value')
    .in('key', [...POSTGREST_PUBLIC_SETTING_KEYS]);

  if (error) throw error;
  return data ?? [];
};

export const getSetting = async <T>(key: string): Promise<T | null> => {
  if (!key) {
    console.error('[SettingsService] getSetting called with invalid key:', key);
    return null;
  }

  // 1. ATTENDE IL CARICAMENTO DEL BOOTSTRAP SE IN CORSO
  if (pendingLoadPromise) {
    await pendingLoadPromise;
  }

  if (
    key === SETTINGS_KEYS.PROMPT_CITY_AUDIT ||
    key === SETTINGS_KEYS.PROMPT_PEOPLE_SUGGEST ||
    key === SETTINGS_KEYS.PROMPT_SYSTEM_HEADER
  ) {
    return null;
  }

  // Le credenziali partner non si leggono da PostgREST: la riga intera arriverebbe al browser.
  if (key === SETTINGS_KEYS.PARTNER_INTEGRATIONS) {
    const cachedPartner = settingsCache.get(key);
    return cachedPartner === undefined ? null : (cachedPartner as T);
  }

  // 2. TENTA IL RECUPERO DALLA CACHE (Popolata via API proxy in loadGlobalCache)
  const cached = settingsCache.get(key);
  if (cached !== undefined) {
    return cached as T;
  }

  if (!SINGLE_ROW_SETTING_KEYS.has(key)) {
    return null;
  }

  // 3. FALLBACK A SUPABASE (Solo se non presente in cache)
  console.log(`[SettingsService] Setting ${key} not in cache, fetching from Supabase...`);

  const { data, error } = await supabase
    .from('global_settings')
    .select('value')
    .eq('key', key)
    .maybeSingle(); // TASK 2: Use maybeSingle to prevent 406 Not Acceptable

  if (error) {
    console.error(`Error fetching setting ${key}:`, error);
    // Non rilanciamo l'errore per evitare crash, preferiamo il fallback
  }

  const value = data ? (data.value as T) : null;

  // Salva in cache per chiamate future
  if (value !== null) {
    settingsCache.set(key, value as Json);
  }

  return value;
};

/** Versione async per flussi non-React/export: attende bootstrap o fallback Supabase. */
export const getCategoryPlaceholdersAsync = (): Promise<Record<string, string> | null> =>
  getSetting<Record<string, string>>(SETTINGS_KEYS.CATEGORY_PLACEHOLDERS);

export const saveSetting = async <T = unknown>(key: string, value: T): Promise<GlobalSetting> => {
  if (key === SETTINGS_KEYS.PARTNER_INTEGRATIONS) {
    throw new Error('Le integrazioni partner si salvano dall’API amministrativa.');
  }
  if (BLOCKED_GENERIC_WRITE_KEYS.has(key)) {
    throw new Error('Questa impostazione non si salva dal percorso generico.');
  }
  const { data, error } = await supabase
    .from('global_settings')
    .update({ value: value as GlobalSetting['value'], updated_at: new Date().toISOString() })
    .eq('key', key)
    .select('key, value')
    .single();
  if (error) {
    if (error.code === 'PGRST116') {
      const { data: newData, error: newError } = await supabase
        .from('global_settings')
        .insert({ key, value: value as GlobalSetting['value'] })
        .select('key, value')
        .single();
      if (newError) throw newError;
      settingsCache.set(key, newData.value);
      return newData as GlobalSetting;
    }
    throw error;
  }
  settingsCache.set(key, data.value);
  return data as GlobalSetting;
};

// ========================================================================
// DESIGN SYSTEM + DESIGN SNAPSHOT (PO-BOOT-05 / STEP S.1)
// ========================================================================

export const getDesignSystemRules = async (options?: { force?: boolean }): Promise<StyleRule[]> => {
  if (!options?.force && designRulesCache && designRulesCache.length > 0) {
    console.log('[DesignSystem] Using cached design rules (in-memory cache)');
    return designRulesCache;
  }

  console.log('[DesignSystem] Fetching rules from SOURCE OF TRUTH (Supabase)');
  const { data, error } = await supabase
    .from('design_system_rules')
    .select(
      'component_key, element_name, section, css_class, font_family, text_size, font_weight, line_height, text_transform, tracking, color_class, effect_class, preview_text',
    )
    .order('id', { ascending: true });
  if (error) {
    console.warn('[DesignSystem] Error fetching from Supabase, returning empty array');
    return [];
  }

  const normalized: StyleRule[] = (data ?? [])
    .filter((row): row is typeof row & { component_key: string } => Boolean(row.component_key))
    .map((row) => ({
      component_key: row.component_key,
      element_name: row.element_name ?? undefined,
      section: row.section,
      css_class: row.css_class,
      font_family: row.font_family,
      text_size: row.text_size,
      font_weight: row.font_weight,
      line_height: row.line_height,
      text_transform: row.text_transform,
      tracking: row.tracking,
      color_class: row.color_class,
      effect_class: row.effect_class,
      preview_text: row.preview_text,
    }));

  designRulesCache = normalized;
  return normalized;
};

/**
 * First-paint Design bag: Snapshot settings → hint bootstrap/all → {}.
 * Never awaits Design remoto.
 */
export const resolveDesignRulesForFirstPaint = (): Record<string, StyleRule> => {
  const fromSnapshot = rulesMapFromSnapshot(
    getCachedSetting<DesignSystemSnapshot>(SETTINGS_KEYS.DESIGN_SYSTEM_SNAPSHOT),
  );
  if (fromSnapshot) {
    console.log(
      '[DesignSnapshot] First paint from settings snapshot.',
      Object.keys(fromSnapshot).length,
    );
    return fromSnapshot;
  }

  const hint = getBootstrapDesignRulesHint();
  if (hint && hint.length > 0) {
    console.log(
      '[DesignSnapshot] First paint from bootstrap/all hint (no snapshot yet).',
      hint.length,
    );
    return rulesArrayToMap(hint);
  }

  console.log('[DesignSnapshot] First paint with empty rules (Home still mountable).');
  return {};
};

/**
 * Persist Snapshot after SoT mutation. Throws on failure (Admin must see errors).
 */
export const publishDesignSystemSnapshot = async (
  rules?: StyleRule[],
): Promise<DesignSystemSnapshot> => {
  const source = rules ?? (await getDesignSystemRules({ force: true }));
  const snapshot = buildDesignSystemSnapshot(source);
  await saveSetting(SETTINGS_KEYS.DESIGN_SYSTEM_SNAPSHOT, snapshot);
  console.log(
    `[DesignSnapshot] Published version=${snapshot.version.slice(0, 12)}… rules=${snapshot.rules.length} at ${snapshot.generatedAt}`,
  );
  return snapshot;
};

/**
 * Aggiorna una regola nella SOURCE OF TRUTH e rigenera lo Snapshot.
 */
export const updateDesignSystemRule = async (rule: StyleRule): Promise<void> => {
  console.log(`[DesignSystem] Updating rule ${rule.component_key}`);

  const payload = toDesignSystemRuleInsert(rule);

  const { error } = await supabase
    .from('design_system_rules')
    .upsert(payload, { onConflict: 'component_key' });

  if (error) {
    console.error('Error updating design system rule:', error);
    throw error;
  }

  designRulesCache = null;
  await publishDesignSystemSnapshot();
};

export const rebuildDesignSystemCache = async (): Promise<Record<string, StyleRule>> => {
  console.log('[DesignSystem] Rebuilding cache from Supabase...');

  designRulesCache = null;
  const rules = await getDesignSystemRules({ force: true });

  const componentsMap = rulesArrayToMap(rules);

  await publishDesignSystemSnapshot(rules);

  console.log(`[DesignSystem] Cache rebuilt: ${rules.length} rules`);
  return componentsMap;
};
