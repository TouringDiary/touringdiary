/** Ruolo amministrativo e profilo `active`. Uno stato assente o sospeso non autorizza. */
export function isActiveAdminProfile(role: unknown, status: unknown): boolean {
  return (role === 'admin_all' || role === 'admin_limited') && status === 'active';
}
