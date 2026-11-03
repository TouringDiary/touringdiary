import type { MatrixRole } from '../domain/admin/permissionCodes';
import type { PermissionCode } from '../types/users';
import {
  confirmedPermissionResponse,
  parsePermissionDefaults,
  parsePermissionOverrides,
  type RolePermissionDefault,
  type UserPermissionOverride,
} from './adminPermissionResponse';
import { getOptionalAccessToken } from './auth/authIdentity';

export type { RolePermissionDefault, UserPermissionOverride };

/** Stringa vuota o solo spazi: URL relativo, come `VITE_API_URL=` nel progetto. */
export function resolvePermissionApiUrl(raw: unknown, path: string): string {
  if (typeof raw !== 'string') throw new Error('Configurazione API assente.');
  const base = raw.trim().replace(/\/+$/, '');
  return `${base}${path}`;
}

function apiUrl(path: string): string {
  const env = import.meta.env;
  const raw = env === undefined ? undefined : env.VITE_API_URL;
  return resolvePermissionApiUrl(raw, path);
}

async function authHeaders(json: boolean): Promise<Record<string, string>> {
  const token = await getOptionalAccessToken();
  return {
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function readError(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  if (typeof body === 'object' && body !== null && 'error' in body) {
    const message = Object.entries(body).find(([key]) => key === 'error')?.[1];
    if (typeof message === 'string' && message.length > 0) return message;
  }
  return 'Operazione sui permessi non riuscita.';
}

export async function fetchRolePermissionDefaults(): Promise<RolePermissionDefault[]> {
  const response = await fetch(apiUrl('/api/admin/permissions/defaults'), {
    headers: await authHeaders(false),
  });
  if (!response.ok) throw new Error(await readError(response));
  return parsePermissionDefaults(await response.json());
}

export async function saveRolePermissionDefault(
  role: MatrixRole,
  code: PermissionCode,
  granted: boolean,
): Promise<void> {
  const response = await fetch(apiUrl('/api/admin/permissions/defaults'), {
    method: 'PUT',
    headers: await authHeaders(true),
    body: JSON.stringify({ role, code, granted }),
  });
  if (!response.ok) throw new Error(await readError(response));
  confirmedPermissionResponse(await response.json(), 'Salvataggio non confermato.');
}

export async function fetchUserPermissionOverrides(userId: string): Promise<{
  role: MatrixRole;
  overrides: UserPermissionOverride[];
}> {
  const response = await fetch(
    apiUrl(`/api/admin/permissions/overrides/${encodeURIComponent(userId)}`),
    { headers: await authHeaders(false) },
  );
  if (!response.ok) throw new Error(await readError(response));
  return parsePermissionOverrides(await response.json(), userId);
}

export async function saveUserPermissionOverride(
  userId: string,
  code: PermissionCode,
  granted: boolean,
): Promise<void> {
  const response = await fetch(apiUrl('/api/admin/permissions/overrides'), {
    method: 'PUT',
    headers: await authHeaders(true),
    body: JSON.stringify({ userId, code, granted }),
  });
  if (!response.ok) throw new Error(await readError(response));
  confirmedPermissionResponse(await response.json(), 'Salvataggio non confermato.');
}

export async function clearUserPermissionOverride(
  userId: string,
  code: PermissionCode,
): Promise<void> {
  const params = new URLSearchParams({ userId, code });
  const response = await fetch(apiUrl(`/api/admin/permissions/overrides?${params.toString()}`), {
    method: 'DELETE',
    headers: await authHeaders(false),
  });
  if (!response.ok) throw new Error(await readError(response));
  confirmedPermissionResponse(await response.json(), 'Rimozione non confermata.');
}
