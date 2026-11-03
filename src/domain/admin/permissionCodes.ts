import type { PermissionCode } from '../../types/users';

/** I tredici codici della matrice. L'ordine è quello del pannello. */
export const PERMISSION_CODES = [
  'ADM-USR-FULL',
  'ADM-CNT-FULL',
  'ADM-SET-FULL',
  'ADM-LYT-EDIT',
  'ADM-CNT-MOD',
  'ADM-STS-VIEW',
  'ADM-USR-VIEW',
  'ITN-PLAN-SELF',
  'CNT-SGT-EDIT',
  'CMT-VOT',
  'BIZ-REG-SELF',
  'BIZ-REQ-FEAT',
  'BIZ-STS-VIEW',
] as const satisfies readonly PermissionCode[];

/**
 * Codici con un'operazione reale nel requisito C.
 * Gli altri si vedono in interfaccia e il server rifiuta di salvarli.
 */
export const OPERATIONAL_PERMISSION_CODES = [
  'ADM-USR-VIEW',
  'ADM-USR-FULL',
  'ADM-CNT-MOD',
  'ADM-LYT-EDIT',
  'ITN-PLAN-SELF',
  'CNT-SGT-EDIT',
  'CMT-VOT',
  'BIZ-REQ-FEAT',
] as const satisfies readonly PermissionCode[];

/**
 * Codici operativi che aprono un'operazione da amministratore.
 * Non hanno effetto su `user` e `business`, nemmeno con un override.
 */
export const PRIVILEGED_PERMISSION_CODES = [
  'ADM-USR-VIEW',
  'ADM-USR-FULL',
  'ADM-CNT-MOD',
  'ADM-LYT-EDIT',
] as const satisfies readonly PermissionCode[];

export const MATRIX_ROLES = ['admin_all', 'admin_limited', 'business', 'user'] as const;

export type MatrixRole = (typeof MATRIX_ROLES)[number];

const PERMISSION_CODE_SET = new Set<string>(PERMISSION_CODES);
const OPERATIONAL_CODE_SET = new Set<string>(OPERATIONAL_PERMISSION_CODES);
const PRIVILEGED_CODE_SET = new Set<string>(PRIVILEGED_PERMISSION_CODES);
const MATRIX_ROLE_SET = new Set<string>(MATRIX_ROLES);

export function isPermissionCode(value: unknown): value is PermissionCode {
  return typeof value === 'string' && PERMISSION_CODE_SET.has(value);
}

export function isOperationalPermissionCode(value: unknown): value is PermissionCode {
  return typeof value === 'string' && OPERATIONAL_CODE_SET.has(value);
}

export function isPrivilegedPermissionCode(value: unknown): value is PermissionCode {
  return typeof value === 'string' && PRIVILEGED_CODE_SET.has(value);
}

export function isMatrixRole(value: unknown): value is MatrixRole {
  return typeof value === 'string' && MATRIX_ROLE_SET.has(value);
}
