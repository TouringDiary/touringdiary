import { supabaseAdmin } from '../supabaseAdmin';

/** Concesso, negato, oppure non verificabile. Un errore non è un diniego. */
export type PermissionVerdict = 'granted' | 'denied' | 'unverified';

export async function callerHasPermission(
  userId: string,
  code: string,
): Promise<PermissionVerdict> {
  if (!supabaseAdmin) return 'unverified';
  const { data, error } = await supabaseAdmin.rpc('effective_permission', {
    p_uid: userId,
    p_code: code,
  });
  if (error) return 'unverified';
  if (data === true) return 'granted';
  if (data === false) return 'denied';
  return 'unverified';
}
