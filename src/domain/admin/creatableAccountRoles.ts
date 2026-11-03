import type { UserRole } from '../../types/users';

/**
 * Stessi ruoli selezionabili in «Nuova Utenza» (`getCreatableRoles`).
 * `guest` non è creabile. Il flag collaudo non allarga l'elenco.
 */
const CREATABLE_BY_ACTOR: Record<'admin_all' | 'admin_limited', readonly UserRole[]> = {
  admin_all: ['user', 'business', 'admin_limited', 'admin_all'],
  admin_limited: ['user'],
};

export function creatableRolesFor(actorRole: string): UserRole[] {
  if (actorRole === 'admin_all' || actorRole === 'admin_limited') {
    return [...CREATABLE_BY_ACTOR[actorRole]];
  }
  return [];
}

/** Ruolo assente: il form e la rotta usano `user`. Un valore non testuale non è un ruolo. */
export function resolveRequestedAccountRole(role: unknown): string {
  if (role === undefined || role === null || role === '') return 'user';
  if (typeof role !== 'string') return '';
  return role;
}

export function canCreateAccountRole(actorRole: string, requestedRole: string): boolean {
  return creatableRolesFor(actorRole).includes(requestedRole as UserRole);
}
