import { type Request, type Response, Router } from 'express';
import { callerHasPermission } from '../auth/effectivePermission';
import { isTdAdminRole, type TdAdminIdentity } from '../auth/tdAdmin';
import {
  canAssignPrivilegedCode,
  canEditRoleDefault,
  canEditUserOverride,
  classifyPermissionCode,
  isMatrixRole,
  isUuid,
} from '../domain/permissionMatrix';
import { supabaseAdmin } from '../supabaseAdmin';

const router = Router();

function actorFrom(res: Response): TdAdminIdentity | null {
  const value: unknown = res.locals.tdAdmin;
  if (typeof value !== 'object' || value === null) return null;
  const userId = Object.entries(value).find(([key]) => key === 'userId')?.[1];
  const role = Object.entries(value).find(([key]) => key === 'role')?.[1];
  if (typeof userId !== 'string' || typeof role !== 'string' || !isTdAdminRole(role)) return null;
  return { userId, role };
}

function plainBody(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value));
}

function readField(body: Record<string, unknown>, field: string): unknown {
  return Object.entries(body).find(([key]) => key === field)?.[1];
}

function codeError(code: unknown, res: Response): boolean {
  const issue = classifyPermissionCode(code);
  if (issue === 'unknown') {
    res.status(400).json({ success: false, error: 'Codice permesso sconosciuto.' });
    return true;
  }
  if (issue === 'inactive') {
    res.status(400).json({ success: false, error: 'Codice permesso non operativo.' });
    return true;
  }
  return false;
}

type TargetProfile =
  | { kind: 'unavailable' }
  | { kind: 'missing' }
  | { kind: 'found'; role: string };

/** `unavailable` è un errore di lettura. `missing` è un profilo assente. */
async function targetProfile(userId: string): Promise<TargetProfile> {
  if (!supabaseAdmin) return { kind: 'unavailable' };
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('role')
    .eq('id', userId)
    .maybeSingle();
  if (error) return { kind: 'unavailable' };
  if (!data || typeof data !== 'object') return { kind: 'missing' };
  const role = Object.entries(data).find(([key]) => key === 'role')?.[1];
  if (typeof role !== 'string' || role.length === 0) return { kind: 'found', role: '' };
  return { kind: 'found', role };
}

function sendTargetFailure(
  res: Response,
  profile: TargetProfile,
): profile is { kind: 'unavailable' } | { kind: 'missing' } {
  if (profile.kind === 'unavailable') {
    res.status(500).json({ success: false, error: 'Lettura utente non disponibile.' });
    return true;
  }
  if (profile.kind === 'missing') {
    res.status(404).json({ success: false, error: 'Utente non trovato.' });
    return true;
  }
  return false;
}

function oneParam(value: string | string[]): string {
  return Array.isArray(value) ? (value[0] ?? '') : value;
}

function route(
  method: 'get' | 'put' | 'patch' | 'delete',
  path: string,
  handler: (req: Request, res: Response) => Promise<void>,
): void {
  router[method](path, (req, res, next) => {
    handler(req, res).catch((error: unknown) => {
      if (res.headersSent) {
        next(error);
        return;
      }
      console.error('[permissions] operazione non riuscita');
      if (error instanceof Error) console.error('[permissions]', error.name);
      res.status(500).json({ success: false, error: 'Operazione sui permessi non riuscita.' });
    });
  });
}

route('get', '/permissions/defaults', async (_req, res) => {
  if (!actorFrom(res)) {
    res.status(401).json({ success: false, error: 'Autenticazione amministratore richiesta.' });
    return;
  }
  if (!supabaseAdmin) {
    res.status(500).json({ success: false, error: 'Lettura permessi non disponibile.' });
    return;
  }
  const { data, error } = await supabaseAdmin
    .from('role_permission_defaults')
    .select('role, code, granted');
  if (error) {
    res.status(500).json({ success: false, error: 'Lettura permessi non disponibile.' });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ success: true, defaults: data ?? [] });
});

route('put', '/permissions/defaults', async (req, res) => {
  const actor = actorFrom(res);
  if (!actor) {
    res.status(401).json({ success: false, error: 'Autenticazione amministratore richiesta.' });
    return;
  }
  const body = plainBody(req.body);
  if (!body) {
    res.status(400).json({ success: false, error: 'Payload non valido.' });
    return;
  }
  const code = readField(body, 'code');
  if (codeError(code, res)) return;
  const targetRoleName = readField(body, 'role');
  if (!isMatrixRole(targetRoleName)) {
    res.status(400).json({ success: false, error: 'Ruolo della matrice non valido.' });
    return;
  }
  const granted = readField(body, 'granted');
  if (typeof granted !== 'boolean') {
    res.status(400).json({ success: false, error: 'Valore permesso non valido.' });
    return;
  }
  if (!canEditRoleDefault(actor.role, targetRoleName)) {
    res.status(403).json({ success: false, error: 'Predefinito di ruolo non modificabile.' });
    return;
  }
  if (!canAssignPrivilegedCode(actor.role, String(code), targetRoleName)) {
    res.status(403).json({ success: false, error: 'Permesso amministrativo non assegnabile.' });
    return;
  }
  if (!supabaseAdmin) {
    res.status(500).json({ success: false, error: 'Scrittura permessi non disponibile.' });
    return;
  }
  const { data, error } = await supabaseAdmin
    .from('role_permission_defaults')
    .upsert({ role: targetRoleName, code, granted }, { onConflict: 'role,code' })
    .select('role, code, granted');
  if (error || !Array.isArray(data) || data.length === 0) {
    res.status(500).json({ success: false, error: 'Salvataggio del predefinito non riuscito.' });
    return;
  }
  res.json({ success: true, default: data[0] });
});

route('get', '/permissions/overrides/:userId', async (req, res) => {
  if (!actorFrom(res)) {
    res.status(401).json({ success: false, error: 'Autenticazione amministratore richiesta.' });
    return;
  }
  const userId = oneParam(req.params.userId);
  if (!isUuid(userId)) {
    res.status(400).json({ success: false, error: 'Utente non valido.' });
    return;
  }
  const profile = await targetProfile(userId);
  if (sendTargetFailure(res, profile)) return;
  if (!isMatrixRole(profile.role)) {
    res.status(409).json({ success: false, error: 'Ruolo profilo non gestito dalla matrice.' });
    return;
  }
  if (!supabaseAdmin) {
    res.status(500).json({ success: false, error: 'Lettura permessi non disponibile.' });
    return;
  }
  const { data, error } = await supabaseAdmin
    .from('user_permission_overrides')
    .select('code, granted')
    .eq('user_id', userId);
  if (error) {
    res.status(500).json({ success: false, error: 'Lettura override non riuscita.' });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ success: true, userId, role: profile.role, overrides: data ?? [] });
});

route('put', '/permissions/overrides', async (req, res) => {
  const actor = actorFrom(res);
  if (!actor) {
    res.status(401).json({ success: false, error: 'Autenticazione amministratore richiesta.' });
    return;
  }
  const body = plainBody(req.body);
  if (!body) {
    res.status(400).json({ success: false, error: 'Payload non valido.' });
    return;
  }
  const code = readField(body, 'code');
  if (codeError(code, res)) return;
  const userId = readField(body, 'userId');
  if (!isUuid(userId)) {
    res.status(400).json({ success: false, error: 'Utente non valido.' });
    return;
  }
  const granted = readField(body, 'granted');
  if (typeof granted !== 'boolean') {
    res.status(400).json({ success: false, error: 'Valore permesso non valido.' });
    return;
  }
  if (!canEditUserOverride(actor.role, actor.userId, userId)) {
    res.status(403).json({ success: false, error: 'Override proprio non modificabile.' });
    return;
  }
  const profile = await targetProfile(userId);
  if (sendTargetFailure(res, profile)) return;
  if (!isMatrixRole(profile.role)) {
    res.status(409).json({ success: false, error: 'Ruolo profilo non gestito dalla matrice.' });
    return;
  }
  if (!canAssignPrivilegedCode(actor.role, String(code), profile.role)) {
    res.status(403).json({ success: false, error: 'Permesso amministrativo non assegnabile.' });
    return;
  }
  if (!supabaseAdmin) {
    res.status(500).json({ success: false, error: 'Scrittura permessi non disponibile.' });
    return;
  }
  const { data, error } = await supabaseAdmin
    .from('user_permission_overrides')
    .upsert({ user_id: userId, code, granted }, { onConflict: 'user_id,code' })
    .select('user_id, code, granted');
  if (error || !Array.isArray(data) || data.length === 0) {
    res.status(500).json({ success: false, error: 'Salvataggio dell’override non riuscito.' });
    return;
  }
  res.json({ success: true, override: data[0] });
});

route('delete', '/permissions/overrides', async (req, res) => {
  const actor = actorFrom(res);
  if (!actor) {
    res.status(401).json({ success: false, error: 'Autenticazione amministratore richiesta.' });
    return;
  }
  const userId = req.query.userId;
  const code = req.query.code;
  if (codeError(code, res)) return;
  if (!isUuid(userId)) {
    res.status(400).json({ success: false, error: 'Utente non valido.' });
    return;
  }
  if (!canEditUserOverride(actor.role, actor.userId, userId)) {
    res.status(403).json({ success: false, error: 'Override proprio non modificabile.' });
    return;
  }
  const profile = await targetProfile(userId);
  if (sendTargetFailure(res, profile)) return;
  if (!isMatrixRole(profile.role)) {
    res.status(409).json({ success: false, error: 'Ruolo profilo non gestito dalla matrice.' });
    return;
  }
  if (!canAssignPrivilegedCode(actor.role, String(code), profile.role)) {
    res.status(403).json({ success: false, error: 'Permesso amministrativo non assegnabile.' });
    return;
  }
  if (!supabaseAdmin) {
    res.status(500).json({ success: false, error: 'Scrittura permessi non disponibile.' });
    return;
  }
  const { error } = await supabaseAdmin
    .from('user_permission_overrides')
    .delete()
    .eq('user_id', userId)
    .eq('code', code);
  if (error) {
    res.status(500).json({ success: false, error: 'Rimozione dell’override non riuscita.' });
    return;
  }
  // Nessuna riga da cancellare resta un successo: l'assenza è già l'eredità.
  res.json({ success: true, userId, code, inherited: true });
});

async function assertUserMutation(
  res: Response,
  targetId: string,
): Promise<{ actor: TdAdminIdentity } | null> {
  const actor = actorFrom(res);
  if (!actor) {
    res.status(401).json({ success: false, error: 'Autenticazione amministratore richiesta.' });
    return null;
  }
  if (!isUuid(targetId)) {
    res.status(400).json({ success: false, error: 'Utente non valido.' });
    return null;
  }
  const verdict = await callerHasPermission(actor.userId, 'ADM-USR-FULL');
  if (verdict !== 'granted') {
    if (verdict === 'denied') {
      res.status(403).json({ success: false, error: 'Permesso di gestione utenti assente.' });
    } else {
      console.error('[permissions] permesso non verificabile');
      res.status(500).json({ success: false, error: 'Verifica del permesso non disponibile.' });
    }
    return null;
  }
  if (actor.userId === targetId) {
    res.status(403).json({ success: false, error: 'Il proprio profilo non si modifica da qui.' });
    return null;
  }
  const profile = await targetProfile(targetId);
  if (sendTargetFailure(res, profile)) return null;
  if (!isMatrixRole(profile.role)) {
    res.status(409).json({ success: false, error: 'Ruolo profilo non gestito dalla matrice.' });
    return null;
  }
  if (actor.role === 'admin_limited' && profile.role === 'admin_all') {
    res.status(403).json({ success: false, error: 'Profilo del proprietario non modificabile.' });
    return null;
  }
  return { actor };
}

route('patch', '/profiles/:id/status', async (req, res) => {
  const targetId = oneParam(req.params.id);
  const gate = await assertUserMutation(res, targetId);
  if (!gate) return;
  const body = plainBody(req.body);
  if (!body) {
    res.status(400).json({ success: false, error: 'Payload non valido.' });
    return;
  }
  const status = readField(body, 'status');
  if (status !== 'active' && status !== 'suspended') {
    res.status(400).json({ success: false, error: 'Stato non valido.' });
    return;
  }
  if (!supabaseAdmin) {
    res.status(500).json({ success: false, error: 'Aggiornamento utente non disponibile.' });
    return;
  }
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .update({ status })
    .eq('id', targetId)
    .select('id');
  if (error) {
    res.status(500).json({ success: false, error: 'Aggiornamento utente non riuscito.' });
    return;
  }
  if (!Array.isArray(data) || data.length === 0) {
    res.status(404).json({ success: false, error: 'Utente non trovato.' });
    return;
  }
  res.json({ success: true, id: targetId, status });
});

route('delete', '/profiles/:id', async (req, res) => {
  const targetId = oneParam(req.params.id);
  const gate = await assertUserMutation(res, targetId);
  if (!gate) return;
  if (!supabaseAdmin) {
    res.status(500).json({ success: false, error: 'Cancellazione utente non disponibile.' });
    return;
  }
  // Contratto di deleteUser e di ADM-USR-FULL: si cancella la riga profiles.
  // L'account Auth non viene rimosso. Un profilo assente non è un successo.
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .delete()
    .eq('id', targetId)
    .select('id');
  if (error) {
    res.status(500).json({ success: false, error: 'Cancellazione utente non riuscita.' });
    return;
  }
  if (!Array.isArray(data) || data.length === 0) {
    res.status(404).json({ success: false, error: 'Utente non trovato.' });
    return;
  }
  res.json({ success: true, id: targetId });
});

export default router;
