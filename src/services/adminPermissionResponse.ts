import { isMatrixRole, isPermissionCode, type MatrixRole } from '../domain/admin/permissionCodes';
import type { PermissionCode } from '../types/users';

export interface RolePermissionDefault {
  role: MatrixRole;
  code: PermissionCode;
  granted: boolean;
}

export interface UserPermissionOverride {
  code: PermissionCode;
  granted: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function field(record: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

export function confirmedPermissionResponse(body: unknown, failure: string): void {
  if (!isRecord(body) || field(body, 'success') !== true) throw new Error(failure);
}

export function parsePermissionDefaults(body: unknown): RolePermissionDefault[] {
  confirmedPermissionResponse(body, 'Risposta permessi non valida.');
  if (!isRecord(body)) throw new Error('Risposta permessi non valida.');
  const defaults = field(body, 'defaults');
  if (!Array.isArray(defaults)) throw new Error('Risposta permessi non valida.');
  return defaults.map((value) => {
    if (!isRecord(value)) throw new Error('Risposta permessi non valida.');
    const role = field(value, 'role');
    const code = field(value, 'code');
    const granted = field(value, 'granted');
    if (!isMatrixRole(role) || !isPermissionCode(code) || typeof granted !== 'boolean') {
      throw new Error('Risposta permessi non valida.');
    }
    return { role, code, granted };
  });
}

export function parsePermissionOverrides(
  body: unknown,
  expectedUserId?: string,
): {
  role: MatrixRole;
  overrides: UserPermissionOverride[];
} {
  confirmedPermissionResponse(body, 'Risposta override non valida.');
  if (!isRecord(body)) throw new Error('Risposta override non valida.');
  if (expectedUserId !== undefined && field(body, 'userId') !== expectedUserId) {
    throw new Error('Risposta override non valida.');
  }
  const role = field(body, 'role');
  const overrides = field(body, 'overrides');
  if (!isMatrixRole(role) || !Array.isArray(overrides)) {
    throw new Error('Risposta override non valida.');
  }
  return {
    role,
    overrides: overrides.map((value) => {
      if (!isRecord(value)) throw new Error('Risposta override non valida.');
      const code = field(value, 'code');
      const granted = field(value, 'granted');
      if (!isPermissionCode(code) || typeof granted !== 'boolean') {
        throw new Error('Risposta override non valida.');
      }
      return { code, granted };
    }),
  };
}
