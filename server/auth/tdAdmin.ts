import type { Request } from 'express';
import { supabaseAdmin } from '../supabaseAdmin';
import { isActiveAdminProfile } from './adminProfileAccess';

export type TdAdminRole = 'admin_all' | 'admin_limited';

export interface TdAdminIdentity {
  userId: string;
  role: TdAdminRole;
}

const ADMIN_ROLES = new Set<TdAdminRole>(['admin_all', 'admin_limited']);

export function isTdAdminRole(value: string | null | undefined): value is TdAdminRole {
  return value === 'admin_all' || value === 'admin_limited';
}

/** Lettura profilo non disponibile. Non è un rifiuto di credenziali. */
export class TdAdminUnavailableError extends Error {
  constructor() {
    super('TdAdminUnavailable');
    this.name = 'TdAdminUnavailableError';
  }
}

/**
 * Indisponibilità esposta da @supabase/auth-js 2.99.2, senza interpretare i codici.
 * status assente: nessuna risposta HTTP. status 0: fetch interrotto (AuthRetryableFetchError).
 * status 429: AuthApiError conserva lo status, che non è tra 502/503/504.
 * status >= 500: AuthRetryableFetchError oppure AuthApiError di servizio.
 */
export function isAuthServiceUnavailable(error: { status?: number }): boolean {
  const { status } = error;
  return status === undefined || status === 0 || status === 429 || status >= 500;
}

/**
 * Bearer valido e ruolo amministrativo non bastano.
 * Lo stato deve essere `active`. Sospeso, nullo o diverso non autorizza.
 * `is_test_account` non concede e non revoca l'accesso: il collaudo rapido è un altro endpoint.
 * Token assente o rifiutato da Auth: null.
 * Client assente o Auth temporaneamente non disponibile: TdAdminUnavailableError.
 */
export async function readTdAdmin(req: Request): Promise<TdAdminIdentity | null> {
  if (!supabaseAdmin) throw new TdAdminUnavailableError();
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  let authResult: Awaited<ReturnType<typeof supabaseAdmin.auth.getUser>>;
  try {
    authResult = await supabaseAdmin.auth.getUser(token);
  } catch {
    throw new TdAdminUnavailableError();
  }
  const {
    data: { user },
    error,
  } = authResult;
  if (error && isAuthServiceUnavailable(error)) {
    throw new TdAdminUnavailableError();
  }
  if (error || !user) return null;

  try {
    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('role, status')
      .eq('id', user.id)
      .maybeSingle();
    if (profileError) throw new TdAdminUnavailableError();
    if (!profile || !isActiveAdminProfile(profile.role, profile.status)) return null;
    if (!isTdAdminRole(profile.role)) return null;
    return { userId: user.id, role: profile.role };
  } catch (error) {
    if (error instanceof TdAdminUnavailableError) throw error;
    throw new TdAdminUnavailableError();
  }
}

export { ADMIN_ROLES };
