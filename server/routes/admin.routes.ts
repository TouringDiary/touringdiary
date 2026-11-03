import { type Response, Router } from 'express';
import {
  canCreateAccountRole,
  resolveRequestedAccountRole,
} from '../../src/domain/admin/creatableAccountRoles';
import {
  mergePartnerSecrets,
  redactPartnerSecretsForAdmin,
} from '../../src/domain/partners/partnerCredentials';
import { callerHasPermission } from '../auth/effectivePermission';
import { isTdAdminRole, readTdAdmin, type TdAdminIdentity } from '../auth/tdAdmin';
import {
  isCityBadge,
  isCityStatus,
  patchCityBadge,
  patchCityHomeOrder,
  patchCityManifestFields,
  persistCityDetails,
  updateCityStatus,
} from '../services/cityAdminService';
import { supabaseAdmin } from '../supabaseAdmin';
import permissionRoutes from './permissionRoutes';

const router = Router();

function actorFrom(res: Response): TdAdminIdentity | null {
  const value: unknown = res.locals.tdAdmin;
  if (typeof value !== 'object' || value === null) return null;
  const userId = Object.entries(value).find(([key]) => key === 'userId')?.[1];
  const role = Object.entries(value).find(([key]) => key === 'role')?.[1];
  if (typeof userId !== 'string' || typeof role !== 'string' || !isTdAdminRole(role)) return null;
  return { userId, role };
}

const CITY_VALIDATION_ERRORS = new Set([
  'Invalid status',
  'Invalid city status',
  'Invalid city badge',
  'City ID mismatch',
  'City name is required',
  'Richiesta non valida.',
]);

function respondCityError(res: Response, error: unknown, logLabel: string): void {
  const message = error instanceof Error ? error.message : '';
  if (CITY_VALIDATION_ERRORS.has(message)) {
    res.status(400).json({ success: false, error: message });
    return;
  }
  console.error(logLabel);
  res.status(500).json({ success: false, error: 'Operazione sulla città non riuscita.' });
}

function plainBody(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value));
}

function rejectRequest(res: Response, error: string): void {
  res.status(400).json({ success: false, error });
}

/** Il proprietario è `admin_all`. Un amministratore limitato non eredita le sue operazioni. */
function requireOwner(res: Response): boolean {
  const actor = actorFrom(res);
  if (!actor) {
    res.status(401).json({ success: false, error: 'Autenticazione amministratore richiesta.' });
    return false;
  }
  if (actor.role !== 'admin_all') {
    res.status(403).json({ success: false, error: 'Operazione riservata al proprietario.' });
    return false;
  }
  return true;
}

router.use(async (req, res, next) => {
  if (!supabaseAdmin) {
    console.error('[admin] client amministrativo assente');
    res.status(500).json({ success: false, error: 'Auth admin non disponibile' });
    return;
  }
  try {
    const admin = await readTdAdmin(req);
    if (!admin) {
      res.status(401).json({ success: false, error: 'Autenticazione amministratore richiesta.' });
      return;
    }
    res.locals.tdAdmin = admin;
    next();
  } catch {
    console.error('[admin] verifica identità non riuscita');
    res.status(500).json({ success: false, error: 'Auth admin non disponibile' });
  }
});

router.post('/create-user', async (req, res) => {
  try {
    const actor = actorFrom(res);
    if (!actor) {
      return res
        .status(401)
        .json({ success: false, error: 'Autenticazione amministratore richiesta.' });
    }

    const body = req.body;
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields (email, password, and a name format)',
      });
    }
    const readText = (field: string): string => {
      const value = Object.entries(body).find(([key]) => key === field)?.[1];
      return typeof value === 'string' ? value : '';
    };
    const email = readText('email').trim().toLowerCase();
    const password = readText('password');
    const firstName = readText('firstName').trim();
    const lastName = readText('lastName').trim();
    const explicitName = readText('name').trim();
    const role = Object.entries(body).find(([key]) => key === 'role')?.[1];
    const testFlag = Object.entries(body).find(([key]) => key === 'isTestAccount')?.[1];
    const isTestAccount = testFlag === true;
    const requestedRole = resolveRequestedAccountRole(role);
    if (!canCreateAccountRole(actor.role, requestedRole)) {
      return res.status(403).json({
        success: false,
        error: 'Ruolo non consentito per questo amministratore.',
      });
    }

    console.log('[AdminCreateUser] Richiesta ricevuta. Ruolo richiesto:', requestedRole);

    const combinedName = firstName && lastName ? `${firstName} ${lastName}` : '';
    const safeName = explicitName || combinedName;
    if (!email || !password || !safeName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      console.warn('[AdminCreateUser] Validazione fallita: campi mancanti');
      return res.status(400).json({
        success: false,
        error: 'Missing required fields (email, password, and a name format)',
      });
    }
    if (Object.hasOwn(body, 'isTestAccount') && typeof testFlag !== 'boolean') {
      return res.status(400).json({ success: false, error: 'isTestAccount non valido.' });
    }

    if (!supabaseAdmin) {
      console.error('[AdminCreateUser] Client amministrativo assente');
      return res.status(500).json({ success: false, error: 'User creation failed' });
    }

    // 0️⃣ Controllo preventivo: esiste già un profilo con questa email?
    // Può capitare se l'utente Auth è stato rimosso ma il profilo SQL è rimasto (orfano).
    const { data: existingProfile, error: existingProfileError } = await supabaseAdmin
      .from('profiles')
      .select('id,email')
      .eq('email', email)
      .maybeSingle();

    if (existingProfileError) {
      console.error('[AdminCreateUser] Lettura profilo non riuscita');
      return res.status(500).json({ success: false, error: 'User creation failed' });
    }

    if (existingProfile) {
      console.warn('[AdminCreateUser] Profilo già presente per questa email');
      return res.status(409).json({
        success: false,
        error: 'Esiste già un profilo con questa email.',
      });
    }

    console.log('[AdminCreateUser] Creazione utente auth');

    // 1️⃣ Crea utente in Auth con metadata espansi
    const { data: userData, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: safeName,
        firstName,
        lastName,
        role: requestedRole,
      },
    });

    if (createError || !userData?.user) {
      console.error('[AdminCreateUser] Creazione auth non riuscita');
      const providerStatus = typeof createError?.status === 'number' ? createError.status : null;
      const isConflict =
        providerStatus === 409 || createError?.message?.includes('already registered') === true;
      if (isConflict) {
        return res.status(409).json({
          success: false,
          error: 'Utente di autenticazione già presente. Il profilo con questa email non risulta.',
        });
      }
      // Un 4xx del provider è input rifiutato. Senza stato, o con 5xx, è infrastruttura.
      const rejectedInput =
        providerStatus !== null && providerStatus >= 400 && providerStatus < 500;
      return res.status(rejectedInput ? 400 : 500).json({
        success: false,
        error: 'User creation failed',
      });
    }

    // handle_new_user, sul database remoto, inserisce già il profilo allo stesso id.
    // Si aggiornano solo i campi amministrativi. referral_code resta quello del trigger:
    // il vincolo unico remoto non va riscritto con un codice casuale.
    // L'utente Auth non viene cancellato. Questo non è un upsert.
    const profileFields = {
      email,
      name: safeName,
      role: requestedRole,
      status: 'active',
      is_test_account: isTestAccount,
    };

    console.log('[AdminCreateUser] Aggiornamento profilo');

    const { data: updatedRows, error: updateError } = await supabaseAdmin
      .from('profiles')
      .update(profileFields)
      .eq('id', userData.user.id)
      .select('id');

    if (updateError) {
      console.error('[AdminCreateUser] Aggiornamento profilo non riuscito');
      return res.status(500).json({
        success: false,
        error: 'Profilo non aggiornato. L’utente di autenticazione risulta già creato.',
      });
    }

    const updatedCount = Array.isArray(updatedRows) ? updatedRows.length : 0;
    if (updatedCount === 0) {
      // Il trigger non ha lasciato una riga. L'insert non invia referral_code:
      // tr_generate_referral_code lo compila se la colonna resta nulla.
      // Un errore qui è distinto dall'aggiornamento e non diventa successo.
      console.warn('[AdminCreateUser] Profilo assente dopo Auth, inserimento senza referral_code');
      const { error: insertError } = await supabaseAdmin.from('profiles').insert({
        id: userData.user.id,
        ...profileFields,
        xp: 0,
      });
      if (insertError) {
        console.error('[AdminCreateUser] Inserimento profilo di recupero non riuscito');
        const uniqueConflict = insertError.code === '23505';
        return res.status(uniqueConflict ? 409 : 500).json({
          success: false,
          error: uniqueConflict
            ? 'Profilo non scritto dopo la creazione Auth. Il codice referral non è stato impostato dalla route.'
            : 'Profilo non scritto. L’utente di autenticazione risulta già creato.',
        });
      }
    }

    console.log('[AdminCreateUser] Utente creato');

    res.json({
      success: true,
      user: {
        id: userData.user.id,
        email,
        name: safeName,
      },
    });
  } catch {
    console.error('[AdminCreateUser] Errore imprevisto');
    res.status(500).json({
      success: false,
      error: 'User creation failed',
    });
  }
});

/** Aggiornamento stato città (draft / published / needs_check) — evaluate & admin. */
router.patch('/cities/:cityId/status', async (req, res) => {
  try {
    const { cityId } = req.params;
    const body = plainBody(req.body);
    const status = body?.status;

    if (typeof status !== 'string' || status.length === 0) {
      return rejectRequest(res, 'Missing status');
    }
    if (!isCityStatus(status)) {
      throw new Error('Invalid status');
    }

    const data = await updateCityStatus(cityId, status);

    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data });
  } catch (e: unknown) {
    respondCityError(res, e, '[Admin] aggiornamento stato città non riuscito');
  }
});

/** Persistenza editor — UPDATE esplicito (INSERT solo se riga assente). */
router.patch('/cities/:cityId/details', async (req, res) => {
  try {
    const { cityId } = req.params;
    const payload = plainBody(req.body);
    if (!payload || (payload.name != null && typeof payload.name !== 'string')) {
      return rejectRequest(res, 'City name is required');
    }

    const data = await persistCityDetails(cityId, payload);

    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data });
  } catch (e: unknown) {
    respondCityError(res, e, '[Admin] aggiornamento dettagli città non riuscito');
  }
});

/** Aggiornamento minimale manifest (name, zone, status). */
router.patch('/cities/:cityId/manifest', async (req, res) => {
  try {
    const { cityId } = req.params;
    const patch = plainBody(req.body);
    if (!patch || (patch.name != null && typeof patch.name !== 'string')) {
      return rejectRequest(res, 'City name is required');
    }

    if (Object.hasOwn(patch, 'zone') && patch.zone !== null && typeof patch.zone !== 'string') {
      return rejectRequest(res, 'Richiesta non valida.');
    }
    if (
      Object.hasOwn(patch, 'status') &&
      patch.status !== null &&
      (typeof patch.status !== 'string' || !isCityStatus(patch.status))
    ) {
      throw new Error('Invalid city status');
    }
    const zone = patch.zone;
    const data = await patchCityManifestFields(cityId, {
      name: typeof patch.name === 'string' ? patch.name : '',
      ...(zone === null || typeof zone === 'string' ? { zone } : {}),
      status: typeof patch.status === 'string' && isCityStatus(patch.status) ? patch.status : null,
      updated_at:
        typeof patch.updated_at === 'string' ? patch.updated_at : new Date().toISOString(),
    });

    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data });
  } catch (e: unknown) {
    respondCityError(res, e, '[Admin] aggiornamento manifest città non riuscito');
  }
});

/** Aggiornamento special_badge. */
router.patch('/cities/:cityId/badge', async (req, res) => {
  try {
    const { cityId } = req.params;
    const body = plainBody(req.body);
    if (!body || !Object.hasOwn(body, 'badge')) {
      return rejectRequest(res, 'Invalid city badge');
    }
    const badge = body.badge;
    const badgeValue = typeof badge === 'string' && isCityBadge(badge) ? badge : null;
    if (badge !== null && badgeValue === null) {
      throw new Error('Invalid city badge');
    }

    const data = await patchCityBadge(cityId, badgeValue);

    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data });
  } catch (e: unknown) {
    respondCityError(res, e, '[Admin] aggiornamento badge città non riuscito');
  }
});

/** Aggiornamento home_order. */
router.patch('/cities/:cityId/home-order', async (req, res) => {
  try {
    const { cityId } = req.params;
    const body = plainBody(req.body);
    if (!body || !Object.hasOwn(body, 'home_order')) {
      return rejectRequest(res, 'Richiesta non valida.');
    }
    const rawOrder = body.home_order;
    let homeOrder: number | null = null;
    if (rawOrder !== undefined && rawOrder !== null) {
      if (typeof rawOrder !== 'number' || !Number.isFinite(rawOrder)) {
        return rejectRequest(res, 'Richiesta non valida.');
      }
      homeOrder = rawOrder;
    }

    const data = await patchCityHomeOrder(cityId, homeOrder);

    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data });
  } catch (e: unknown) {
    respondCityError(res, e, '[Admin] aggiornamento ordine home non riuscito');
  }
});

const ADMIN_PROFILE_COLUMNS =
  'id, name, email, role, status, is_test_account, nation, city, vat_number, company_name, avatar_url, xp, unlocked_rewards, created_at, last_access, referral_code, referred_by, slug';

router.get('/partner-integrations', async (_req, res) => {
  if (!requireOwner(res)) return;
  if (!supabaseAdmin) {
    console.error('[admin/partner-integrations] client amministrativo assente');
    res.status(500).json({ success: false, error: 'Lettura integrazioni non disponibile.' });
    return;
  }
  try {
    const { data, error } = await supabaseAdmin
      .from('global_settings')
      .select('value')
      .eq('key', 'partner_integrations')
      .maybeSingle();
    if (error) {
      console.error('[admin/partner-integrations] lettura non riuscita');
      res.status(500).json({ success: false, error: 'Lettura integrazioni non disponibile.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, value: redactPartnerSecretsForAdmin(data?.value ?? {}) });
  } catch {
    res.status(500).json({ success: false, error: 'Lettura integrazioni non disponibile.' });
  }
});

router.put('/partner-integrations', async (req, res) => {
  if (!requireOwner(res)) return;
  if (!supabaseAdmin) {
    console.error('[admin/partner-integrations] client amministrativo assente');
    res.status(500).json({ success: false, error: 'Salvataggio integrazioni non riuscito.' });
    return;
  }
  const incoming: unknown = req.body?.value;
  if (typeof incoming !== 'object' || incoming === null || Array.isArray(incoming)) {
    res.status(400).json({ success: false, error: 'Valore integrazioni non valido.' });
    return;
  }
  try {
    const { data: current, error: readError } = await supabaseAdmin
      .from('global_settings')
      .select('value')
      .eq('key', 'partner_integrations')
      .maybeSingle();
    if (readError) {
      console.error('[admin/partner-integrations] lettura precedente non riuscita');
      res.status(500).json({ success: false, error: 'Salvataggio integrazioni non riuscito.' });
      return;
    }
    if (!current) {
      res.status(404).json({ success: false, error: 'Configurazione integrazioni assente.' });
      return;
    }
    // Lettura, fusione e scrittura non sono atomiche: due salvataggi
    // contemporanei possono perdersi. La fusione atomica richiede una
    // funzione SQL approvata, non implementata qui.
    const value = mergePartnerSecrets(incoming, current.value ?? {});
    const { data: updated, error: writeError } = await supabaseAdmin
      .from('global_settings')
      .update({ value, updated_at: new Date().toISOString() })
      .eq('key', 'partner_integrations')
      .select('key');
    if (writeError) {
      console.error('[admin/partner-integrations] salvataggio non riuscito');
      res.status(500).json({ success: false, error: 'Salvataggio integrazioni non riuscito.' });
      return;
    }
    if (!updated || updated.length === 0) {
      res.status(404).json({ success: false, error: 'Configurazione integrazioni assente.' });
      return;
    }
    res.json({ success: true });
  } catch {
    res.status(500).json({ success: false, error: 'Salvataggio integrazioni non riuscito.' });
  }
});

router.use(permissionRoutes);

router.get('/profiles', async (_req, res) => {
  try {
    const actor = actorFrom(res);
    if (!actor) {
      res.status(401).json({ success: false, error: 'Autenticazione amministratore richiesta.' });
      return;
    }
    const verdict = await callerHasPermission(actor.userId, 'ADM-USR-VIEW');
    if (verdict !== 'granted') {
      if (verdict === 'denied') {
        res.status(403).json({ success: false, error: 'Permesso di lettura utenti assente.' });
      } else {
        console.error('[admin/profiles] permesso non verificabile');
        res.status(500).json({ success: false, error: 'Verifica del permesso non disponibile.' });
      }
      return;
    }
    if (!supabaseAdmin) {
      console.error('[admin/profiles] client amministrativo assente');
      res.status(500).json({ success: false, error: 'Lettura profili non disponibile.' });
      return;
    }
    const { data, error } = await supabaseAdmin.from('profiles').select(ADMIN_PROFILE_COLUMNS);
    if (error) throw error;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data: data || [] });
  } catch {
    console.error('[admin/profiles] lettura non riuscita');
    res.status(500).json({ success: false, error: 'Lettura profili non disponibile.' });
  }
});

/** Evita che richieste admin non gestite cadano nel middleware Vite (PATCH/GET pendenti). */
router.use((req, res) => {
  res.status(404).json({
    success: false,
    error: `Admin route not found: ${req.method} ${req.path}`,
  });
});

export default router;
