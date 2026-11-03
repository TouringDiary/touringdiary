import {
  isMatrixRole,
  isOperationalPermissionCode,
  isPermissionCode,
  isPrivilegedPermissionCode,
  type MatrixRole,
} from '../../src/domain/admin/permissionCodes';
import type { TdAdminRole } from '../auth/tdAdmin';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

/** Predefiniti di ruolo. `admin_limited` non tocca le colonne amministrative. */
export function canEditRoleDefault(actorRole: TdAdminRole, targetRole: MatrixRole): boolean {
  if (actorRole === 'admin_all') return true;
  return targetRole === 'business' || targetRole === 'user';
}

/**
 * Un codice privilegiato si scrive solo da `admin_all` e solo sul ruolo
 * `admin_all` o `admin_limited`. `user` e `business` non lo ricevono.
 */
export function canAssignPrivilegedCode(
  actorRole: TdAdminRole,
  code: string,
  targetRole: string,
): boolean {
  if (!isPrivilegedPermissionCode(code)) return true;
  if (actorRole !== 'admin_all') return false;
  return targetRole === 'admin_all' || targetRole === 'admin_limited';
}

/** Override di un altro utente. `admin_all` può modificare anche il proprio. */
export function canEditUserOverride(
  actorRole: TdAdminRole,
  actorId: string,
  targetId: string,
): boolean {
  if (actorRole === 'admin_all') return true;
  return actorId !== targetId;
}

export type PermissionWriteIssue = 'unknown' | 'inactive' | 'role' | 'user' | 'granted';

export function classifyPermissionCode(code: unknown): PermissionWriteIssue | null {
  if (!isPermissionCode(code)) return 'unknown';
  if (!isOperationalPermissionCode(code)) return 'inactive';
  return null;
}

export { isMatrixRole, isOperationalPermissionCode, isPermissionCode, isPrivilegedPermissionCode };
