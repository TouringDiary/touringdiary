import { type Response, Router } from 'express';
import { redactPartnerSecrets } from '../../src/domain/partners/partnerCredentials';
import { getTodayDateString } from '../../src/services/sponsors/_internalTypes';
import { isDevQuickLoginAllowed } from '../auth/devQuickLogin';
import { readTdAdmin } from '../auth/tdAdmin';
import { supabaseAdmin } from '../supabaseAdmin';

const router = Router();

/**
 * Chiavi di global_settings leggibili senza autenticazione.
 * Una chiave nuova non entra da sola: va aggiunta qui solo dopo un lettore verificato.
 * I prompt di sistema restano fuori. Le chiavi presenti solo nel database restano fuori.
 * partner_integrations è inclusa e viene redatta prima della risposta.
 */
const PUBLIC_SETTING_KEYS = [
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
  'partner_integrations',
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

/** Colonne presenti in information_schema.columns di public.seo_city_routes, lettura 2026-10-16. */
const PUBLIC_CITY_COLUMNS =
  'admin_region, city_id, city_name, city_slug, city_types, classification_explainability, continent, continent_slug, coords_lat, coords_lng, created_at, description, hero_image, home_order, image_url, is_featured, nation, nation_slug, rating, region_id, region_slug, special_badge, status, subtitle, tourist_zone_id, updated_at, visitors, zone_slug';
/** Storico AI usato dalle liste admin (`hasGeneratedContent`). Non esce alle richieste anonime. */
const ADMIN_CITY_COLUMNS = `${PUBLIC_CITY_COLUMNS}, generation_logs`;
const PUBLIC_DESIGN_COLUMNS =
  'component_key, element_name, section, css_class, font_family, text_size, font_weight, line_height, text_transform, tracking, color_class, effect_class, preview_text';
const DESIGN_READ_COLUMNS = `id,${PUBLIC_DESIGN_COLUMNS}`;
const PUBLIC_DESIGN_KEYS = PUBLIC_DESIGN_COLUMNS.split(', ');
const PUBLIC_MESSAGE_COLUMNS =
  'key, type, label, title_template, body_template, variables, ui_config, device_target';

function unavailable(res: Response, logLabel: string, error: string, detail?: string): void {
  if (detail) console.error(logLabel, detail);
  else console.error(logLabel);
  res.setHeader('Cache-Control', 'no-store');
  res.status(500).json({ success: false, error });
}

const POSTGREST_PAGE_SIZE = 1000;

/**
 * La pagina successiva usa `.gt` sullo stesso campo di `.order`, entrambi valutati da
 * PostgreSQL. L'ultima chiave della pagina è quindi il cursore della query successiva.
 * Il confronto lessicografico JavaScript non è la collation del database e non decide
 * se la sequenza è completa.
 *
 * Un cursore vuoto non identifica una riga. Un cursore già visto non avanza: `.gt`
 * non può distinguere due righe con lo stesso valore e la query successiva ripeterebbe
 * la pagina. La lettura si interrompe invece di restituire un elenco parziale.
 *
 * `sponsors.id` è uuid e PRIMARY KEY in 20260415. Due righe non possono condividerlo.
 * `profiles.id` è uuid: le FK `uuid REFERENCES public.profiles(id)` esigono un vincolo univoco.
 * `system_messages.key` è stringa obbligatoria nei tipi generati. Le INSERT usano ON CONFLICT (key):
 * PostgreSQL le accetta solo con un indice o vincolo univoco su key. Il CREATE di quel vincolo
 * non è nelle migrazioni. Due stringhe distinte che la collation rende uguali restano
 * indistinguibili per `.gt`: il controllo vede solo il valore restituito.
 */
export async function readAllByCursor<T>(
  label: string,
  readPage: (
    afterCursor: string | null,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  cursorOf: (row: T) => string | null,
): Promise<T[]> {
  const rows: T[] = [];
  const seenCursors = new Set<string>();
  let afterCursor: string | null = null;
  for (;;) {
    const { data, error } = await readPage(afterCursor);
    if (error) throw new Error(error.message);
    if (data === null) throw new Error(`${label}: risposta non valida.`);
    if (data.length === 0) return rows;
    let pageCursor: string | null = null;
    for (const row of data) {
      const cursor = cursorOf(row);
      if (!cursor || seenCursors.has(cursor)) {
        throw new Error(`${label}: lettura incompleta.`);
      }
      seenCursors.add(cursor);
      pageCursor = cursor;
      rows.push(row);
    }
    if (pageCursor === null || pageCursor === afterCursor) {
      throw new Error(`${label}: lettura incompleta.`);
    }
    afterCursor = pageCursor;
  }
}

function publicDesignRow(row: unknown): Record<string, unknown> {
  if (typeof row !== 'object' || row === null) {
    throw new Error('Design system: risposta non valida.');
  }
  const copy: Record<string, unknown> = {};
  for (const key of PUBLIC_DESIGN_KEYS) {
    if (key in row) copy[key] = Reflect.get(row, key);
  }
  return copy;
}

function integerField(row: unknown, key: string): number | null {
  if (typeof row !== 'object' || row === null || !(key in row)) return null;
  const value = Reflect.get(row, key);
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

function textField(row: unknown, key: string): string | null {
  if (typeof row !== 'object' || row === null || !(key in row)) return null;
  const value = Reflect.get(row, key);
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * `count: 'exact'` di postgrest-js 2.99.2 è il COUNT(*) delle righe che soddisfano il filtro.
 * Con `.limit()` il client legge il totale dopo `/` in Content-Range, non la lunghezza della pagina.
 * `supabase/config.toml` imposta `max_rows = 1000` sull'API locale: limita le righe restituite.
 * Non dimostra che una pagina più corta di 1000 sia completa, né che il server usato qui applichi quel file.
 * La pagina è accettata solo se il conteggio è un intero non negativo e coincide con le righe ricevute.
 */
function assertCountedRows<T>(
  label: string,
  result: { data: T[] | null; error: { message: string } | null; count: number | null },
): T[] {
  if (result.error) throw new Error(result.error.message);
  if (
    result.data === null ||
    result.count === null ||
    !Number.isInteger(result.count) ||
    result.count < 0
  ) {
    throw new Error(`${label}: risposta non valida.`);
  }
  if (result.data.length !== result.count) {
    throw new Error(`${label}: lettura incompleta.`);
  }
  return result.data;
}

export function compareCityManifest(left: unknown, right: unknown): number {
  const leftUpdated = textField(left, 'updated_at');
  const rightUpdated = textField(right, 'updated_at');
  if (leftUpdated === null && rightUpdated !== null) return -1;
  if (leftUpdated !== null && rightUpdated === null) return 1;
  if (leftUpdated !== null && rightUpdated !== null && leftUpdated !== rightUpdated) {
    return leftUpdated < rightUpdated ? 1 : -1;
  }
  const leftId = textField(left, 'city_id') ?? '';
  const rightId = textField(right, 'city_id') ?? '';
  if (leftId === rightId) return 0;
  return leftId < rightId ? -1 : 1;
}

// BOOTSTRAP ENDPOINT
router.get('/all', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!supabaseAdmin) {
      unavailable(res, '[Bootstrap] Client amministrativo assente', 'Bootstrap non disponibile.');
      return;
    }

    if (PUBLIC_SETTING_KEYS.length > POSTGREST_PAGE_SIZE) {
      throw new Error('Bootstrap: insieme delle chiavi pubbliche oltre il limite di pagina.');
    }
    const db = supabaseAdmin;
    // id non ha PRIMARY KEY né UNIQUE nel repository. Il cursore è component_key:
    // ON CONFLICT (component_key) richiede un indice univoco. Il tipo generato è nullable,
    // quindi i nulli non usano questo cursore. La collation non è nel repository.
    // Un UNIQUE ordinario ammette più nulli. Senza un identificativo, la partizione è completa
    // solo se il conteggio esatto coincide con le righe ricevute.
    const [settingsRes, designRows, missingKeyResult] = await Promise.all([
      db
        .from('global_settings')
        .select('key, value')
        .in('key', [...PUBLIC_SETTING_KEYS]),
      readAllByCursor(
        'Design system',
        (afterKey) => {
          let designQuery = db
            .from('design_system_rules')
            .select(DESIGN_READ_COLUMNS)
            .not('component_key', 'is', null)
            .order('component_key', { ascending: true })
            .limit(POSTGREST_PAGE_SIZE);
          if (afterKey) designQuery = designQuery.gt('component_key', afterKey);
          return designQuery;
        },
        (row) => textField(row, 'component_key'),
      ),
      db
        .from('design_system_rules')
        .select(DESIGN_READ_COLUMNS, { count: 'exact' })
        .is('component_key', null)
        .limit(POSTGREST_PAGE_SIZE),
    ]);
    if (settingsRes.error) throw settingsRes.error;
    if (settingsRes.data === null) throw new Error('Bootstrap: risposta impostazioni non valida.');
    const missingKeyRows = assertCountedRows('Design system', missingKeyResult);
    const designSystem = [...designRows, ...missingKeyRows].map(publicDesignRow);

    console.log(
      `[Bootstrap] Successo: ${settingsRes.data.length} settings e ${designSystem.length} design rules`,
    );

    const settings = settingsRes.data.map((row) =>
      row.key === 'partner_integrations' ? { ...row, value: redactPartnerSecrets(row.value) } : row,
    );

    res.json({
      success: true,
      settings,
      designSystem,
      timestamp: new Date().toISOString(),
    });
  } catch {
    console.error('[Bootstrap] Errore critico');
    res.status(500).json({
      success: false,
      error: 'Bootstrap non disponibile.',
      message: 'Il client dovrebbe usare il fallback Supabase',
    });
  }
});

// CITY MANIFEST BOOTSTRAP ENDPOINT
router.get('/cities', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!supabaseAdmin) {
      unavailable(
        res,
        '[Bootstrap-Cities] Client amministrativo assente',
        'Manifest città non disponibile.',
      );
      return;
    }

    const admin = await readTdAdmin(req);
    const db = supabaseAdmin;
    const columns = admin ? ADMIN_CITY_COLUMNS : PUBLIC_CITY_COLUMNS;
    // city_id non ha PRIMARY KEY, UNIQUE né indice univoco nel repository.
    // isOneToOne nei tipi generati non è quel vincolo. Se lo stesso valore è diviso
    // dal limite di pagina, `.gt` esclude la riga successiva e il confronto non la vede.
    // La completezza richiede un identificativo univoco verificato. L'offset non lo sostituisce:
    // senza un ordinamento univoco può saltare o ripetere le parità.
    const linked = await readAllByCursor(
      'Manifest città',
      (afterCityId) => {
        let manifestQuery = db
          .from('seo_city_routes')
          .select(columns)
          .not('city_id', 'is', null)
          .order('city_id', { ascending: true })
          .limit(POSTGREST_PAGE_SIZE);
        if (!admin) manifestQuery = manifestQuery.eq('status', 'published');
        if (afterCityId) manifestQuery = manifestQuery.gt('city_id', afterCityId);
        return manifestQuery;
      },
      (row) => textField(row, 'city_id'),
    );
    // Nessuna colonna univoca verificata per city_id nullo. Nessuna paginazione su un cursore.
    // La partizione è completa solo se il conteggio esatto coincide con le righe ricevute.
    let unlinkedQuery = db
      .from('seo_city_routes')
      .select(columns, { count: 'exact' })
      .is('city_id', null)
      .limit(POSTGREST_PAGE_SIZE);
    if (!admin) unlinkedQuery = unlinkedQuery.eq('status', 'published');
    const unlinkedRows = assertCountedRows('Manifest città', await unlinkedQuery);
    const data = [...linked, ...unlinkedRows];
    data.sort(compareCityManifest);

    console.log(`[Bootstrap-Cities] Manifest inviato: ${data.length} città`);

    res.json({
      success: true,
      data,
      timestamp: new Date().toISOString(),
    });
  } catch {
    unavailable(res, '[Bootstrap-Cities] Errore manifest', 'Manifest città non disponibile.');
  }
});

// SYSTEM MESSAGES BOOTSTRAP ENDPOINT
router.get('/messages', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!supabaseAdmin) {
      unavailable(
        res,
        '[Bootstrap-Messages] Client amministrativo assente',
        'Messaggi non disponibili.',
      );
      return;
    }

    const db = supabaseAdmin;
    const data = await readAllByCursor(
      'Messaggi',
      (afterKey) => {
        let messageQuery = db
          .from('system_messages')
          .select(PUBLIC_MESSAGE_COLUMNS)
          .order('key', { ascending: true })
          .limit(POSTGREST_PAGE_SIZE);
        if (afterKey) messageQuery = messageQuery.gt('key', afterKey);
        return messageQuery;
      },
      (row) => textField(row, 'key'),
    );
    // ON CONFLICT (key) richiede l'univocità di key: `.gt` non esclude un duplicato.
    // L'ordine restituito è quello di PostgreSQL su key. Il fallback Supabase ordina label.
    // Uniformarli richiede di cambiare quel fallback, fuori da questo file.

    console.log(`[Bootstrap-Messages] Inviati: ${data.length} messaggi`);
    res.json({ success: true, data });
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : 'errore non classificato';
    unavailable(res, '[Bootstrap-Messages] Errore', 'Messaggi non disponibili.', detail);
  }
});

/**
 * Classifica pubblica di RankingTab, tramite refreshUsersCache.
 * Entra solo status active.
 * `.not('is_test_account', 'is', true)` è `NOT (is_test_account IS TRUE)`:
 * falso e NULL restano. Il mock dei test riproduce questo predicato, non il database.
 * Uno stato nullo o diverso da active non è active. Lo stato non entra nel payload.
 */
const PUBLIC_PROFILE_COLUMNS = 'id, name, avatar_url, xp';
const TEST_ACCOUNT_COLUMNS = 'id, name, avatar_url, role, email';
/** Campi letti da getSponsorsAsync. Nome contatto, request_id e pricing_version_id restano fuori. */
const PUBLIC_SPONSOR_COLUMNS =
  'id, city_id, region_id, company_name, address, status, tier, type, poi_category, start_date, end_date';
const PUBLIC_LEVEL_COLUMNS = 'level, name, min_xp, icon, color, description';

// PROFILES BOOTSTRAP ENDPOINT — solo i campi della classifica pubblica.
router.get('/profiles', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!supabaseAdmin) {
      unavailable(
        res,
        '[Bootstrap-Profiles] Client amministrativo assente',
        'Profili non disponibili.',
      );
      return;
    }
    const db = supabaseAdmin;
    const data = await readAllByCursor(
      'Profili',
      (afterId) => {
        let profileQuery = db
          .from('profiles')
          .select(PUBLIC_PROFILE_COLUMNS)
          .eq('status', 'active')
          .not('is_test_account', 'is', true)
          .order('id', { ascending: true })
          .limit(POSTGREST_PAGE_SIZE);
        if (afterId) profileQuery = profileQuery.gt('id', afterId);
        return profileQuery;
      },
      (row) => textField(row, 'id'),
    );

    console.log('[Bootstrap-Profiles] rows:', data.length);

    res.json({ success: true, data });
  } catch {
    unavailable(res, '[Bootstrap-Profiles] Errore', 'Profili non disponibili.');
  }
});

router.get('/test-accounts', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!isDevQuickLoginAllowed()) {
    res.status(403).json({ success: false, error: 'Endpoint non disponibile in produzione.' });
    return;
  }
  try {
    if (!supabaseAdmin) {
      unavailable(
        res,
        '[Bootstrap-TestAccounts] Client amministrativo assente',
        'Account di test non disponibili.',
      );
      return;
    }
    const db = supabaseAdmin;
    const data = await readAllByCursor(
      'Account di test',
      (afterId) => {
        let accountQuery = db
          .from('profiles')
          .select(TEST_ACCOUNT_COLUMNS)
          .eq('is_test_account', true)
          .order('id', { ascending: true })
          .limit(POSTGREST_PAGE_SIZE);
        if (afterId) accountQuery = accountQuery.gt('id', afterId);
        return accountQuery;
      },
      (row) => textField(row, 'id'),
    );
    res.json({ success: true, data });
  } catch {
    unavailable(res, '[Bootstrap-TestAccounts] Errore', 'Account di test non disponibili.');
  }
});

// LEVELS BOOTSTRAP ENDPOINT — soglie di gioco, senza dati personali.
router.get('/levels', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!supabaseAdmin) {
      unavailable(
        res,
        '[Bootstrap-Levels] Client amministrativo assente',
        'Livelli non disponibili.',
      );
      return;
    }
    const db = supabaseAdmin;
    // Nessun CREATE TABLE, UNIQUE, indice univoco o INSERT di gamification_levels è nel repository.
    // I tipi generati non hanno un id né un altro identificativo. Un livello duplicato a cavallo
    // della pagina è escluso da `.gt` prima del confronto numerico: la completezza non è garantita.
    // Un valore non intero o non crescente dentro la pagina interrompe la lettura.
    // Servirebbe UNIQUE (level), oppure una chiave primaria verificata. L'offset non chiude le parità.
    const data: unknown[] = [];
    let afterLevel: number | null = null;
    for (;;) {
      let levelQuery = db
        .from('gamification_levels')
        .select(PUBLIC_LEVEL_COLUMNS)
        .order('level', { ascending: true })
        .limit(POSTGREST_PAGE_SIZE);
      if (afterLevel !== null) levelQuery = levelQuery.gt('level', afterLevel);
      const { data: page, error } = await levelQuery;
      if (error) throw error;
      if (page === null) throw new Error('Livelli: risposta non valida.');
      if (page.length === 0) break;
      let previous: number | null = afterLevel;
      for (const row of page) {
        const level = integerField(row, 'level');
        if (level === null || (previous !== null && level <= previous)) {
          throw new Error('Livelli: lettura incompleta.');
        }
        previous = level;
        data.push(row);
      }
      if (previous === null || previous === afterLevel) {
        throw new Error('Livelli: lettura incompleta.');
      }
      afterLevel = previous;
    }
    res.json({ success: true, data });
  } catch {
    unavailable(res, '[Bootstrap-Levels] Errore', 'Livelli non disponibili.');
  }
});

// SPONSORS BOOTSTRAP ENDPOINT — solo contratti approvati e nel periodo valido.
router.get('/sponsors', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!supabaseAdmin) {
      unavailable(
        res,
        '[Bootstrap-Sponsors] Client amministrativo assente',
        'Sponsor non disponibili.',
      );
      return;
    }
    const today = getTodayDateString();
    const db = supabaseAdmin;
    const data = await readAllByCursor(
      'Sponsor',
      (afterId) => {
        let sponsorQuery = db
          .from('sponsors')
          .select(PUBLIC_SPONSOR_COLUMNS)
          .eq('status', 'approved')
          // Una data nulla non è un estremo aperto: isActivePublicSponsor la esclude.
          .lte('start_date', today)
          .gte('end_date', today)
          .or('city_id.not.is.null,region_id.not.is.null')
          .order('id', { ascending: true })
          .limit(POSTGREST_PAGE_SIZE);
        if (afterId) sponsorQuery = sponsorQuery.gt('id', afterId);
        return sponsorQuery;
      },
      (row) => textField(row, 'id'),
    );
    res.json({ success: true, data });
  } catch (error) {
    console.error('[Bootstrap-Sponsors] Errore', error);
    unavailable(res, '[Bootstrap-Sponsors] Errore', 'Sponsor non disponibili.');
  }
});

export default router;
