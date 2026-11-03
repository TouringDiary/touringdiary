import { AlertTriangle, CheckCircle, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  isMatrixRole,
  isOperationalPermissionCode,
  isPermissionCode,
  isPrivilegedPermissionCode,
  MATRIX_ROLES,
  type MatrixRole,
  PERMISSION_CODES,
} from '../../domain/admin/permissionCodes';
import {
  clearUserPermissionOverride,
  fetchRolePermissionDefaults,
  fetchUserPermissionOverrides,
  type RolePermissionDefault,
  saveRolePermissionDefault,
  saveUserPermissionOverride,
  type UserPermissionOverride,
} from '../../services/adminPermissionService';
import {
  fetchAdminProfiles,
  getPermissionsDescription,
  getRoleLabel,
} from '../../services/userService';
import type { PermissionCode, User } from '../../types/users';

interface AdminRoleManagerProps {
  currentUser?: User;
}

type CellState = 'inherited' | 'granted' | 'denied';

function defaultsMap(rows: RolePermissionDefault[]): Record<MatrixRole, PermissionCode[]> {
  const next = {
    admin_all: [],
    admin_limited: [],
    business: [],
    user: [],
  } as Record<MatrixRole, PermissionCode[]>;
  for (const row of rows) {
    if (!isMatrixRole(row.role) || !isPermissionCode(row.code)) continue;
    if (row.granted) next[row.role].push(row.code);
  }
  return next;
}

export const AdminRoleManager = ({ currentUser }: AdminRoleManagerProps) => {
  const [matrix, setMatrix] = useState<Record<MatrixRole, PermissionCode[]> | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedRole, setSelectedRole] = useState<MatrixRole | null>(null);
  const [overrides, setOverrides] = useState<UserPermissionOverride[]>([]);
  const [notice, setNotice] = useState<{ msg: string; type: 'error' | 'success' } | null>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [overrideLoad, setOverrideLoad] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const selectedUserRef = useRef(selectedUserId);
  selectedUserRef.current = selectedUserId;

  const isOwner = currentUser?.role === 'admin_all';

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setNotice(null);
      try {
        const [defaultsResult, directoryResult] = await Promise.allSettled([
          fetchRolePermissionDefaults(),
          fetchAdminProfiles(),
        ]);
        if (cancelled) return;
        const problems: string[] = [];
        if (defaultsResult.status === 'fulfilled') {
          setMatrix(defaultsMap(defaultsResult.value));
        } else {
          setMatrix(null);
          const reason = defaultsResult.reason;
          problems.push(reason instanceof Error ? reason.message : 'Permessi non caricati.');
        }
        if (directoryResult.status === 'fulfilled') {
          setUsers(directoryResult.value);
        } else {
          setUsers([]);
          const reason = directoryResult.reason;
          problems.push(reason instanceof Error ? reason.message : 'Utenti non caricati.');
        }
        if (problems.length > 0) {
          setNotice({ msg: problems.join(' '), type: 'error' });
        }
      } catch (error: unknown) {
        if (cancelled) return;
        setMatrix(null);
        setNotice({
          msg: error instanceof Error ? error.message : 'Permessi non caricati.',
          type: 'error',
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedUserId) {
      setOverrides([]);
      setSelectedRole(null);
      setOverrideLoad('idle');
      setPendingKey((current) => (current === 'user' ? null : current));
      return;
    }
    let cancelled = false;
    const requestedId = selectedUserId;
    setOverrides([]);
    setSelectedRole(null);
    setOverrideLoad('loading');
    setPendingKey('user');
    setNotice(null);
    const load = async () => {
      try {
        const result = await fetchUserPermissionOverrides(requestedId);
        if (cancelled || selectedUserRef.current !== requestedId) return;
        if (!isMatrixRole(result.role)) {
          throw new Error('Ruolo utente non riconosciuto.');
        }
        setSelectedRole(result.role);
        setOverrides(result.overrides);
        setOverrideLoad('ready');
      } catch (error: unknown) {
        if (cancelled || selectedUserRef.current !== requestedId) return;
        setOverrides([]);
        setSelectedRole(null);
        setOverrideLoad('error');
        setNotice({
          msg: error instanceof Error ? error.message : 'Override non caricati.',
          type: 'error',
        });
      } finally {
        if (!cancelled) setPendingKey((current) => (current === 'user' ? null : current));
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [selectedUserId]);

  const roleLocked = (role: MatrixRole): boolean =>
    !isOwner && (role === 'admin_all' || role === 'admin_limited');

  const privilegedLocked = (code: PermissionCode, targetRole: string | null): boolean => {
    if (!isPrivilegedPermissionCode(code)) return false;
    if (!isOwner) return true;
    return targetRole !== 'admin_all' && targetRole !== 'admin_limited';
  };

  const selfLocked = selectedUserId !== '' && !isOwner && selectedUserId === currentUser?.id;

  const inherited = (code: PermissionCode): boolean => {
    if (!isMatrixRole(selectedRole) || !matrix) return false;
    return matrix[selectedRole].includes(code);
  };

  const cellState = (code: PermissionCode): CellState => {
    const row = overrides.find((item) => item.code === code);
    if (!row) return 'inherited';
    return row.granted ? 'granted' : 'denied';
  };

  const run = async (
    key: string,
    action: () => Promise<boolean>,
    success: string,
    stillCurrent?: () => boolean,
  ) => {
    setPendingKey(key);
    setNotice(null);
    try {
      const applied = await action();
      if (!applied || (stillCurrent && !stillCurrent())) return;
      setNotice({ msg: success, type: 'success' });
    } catch (error: unknown) {
      if (stillCurrent && !stillCurrent()) return;
      setNotice({
        msg: error instanceof Error ? error.message : 'Salvataggio non riuscito.',
        type: 'error',
      });
    } finally {
      setPendingKey((current) => (current === key ? null : current));
    }
  };

  const toggleDefault = (role: MatrixRole, code: PermissionCode) => {
    if (
      !matrix ||
      !isOperationalPermissionCode(code) ||
      roleLocked(role) ||
      privilegedLocked(code, role) ||
      pendingKey
    ) {
      return;
    }
    const enabled = matrix[role].includes(code);
    const key = `${role}:${code}`;
    void run(
      key,
      async () => {
        await saveRolePermissionDefault(role, code, !enabled);
        setMatrix((current) => {
          if (!current) return current;
          const nextCodes = enabled
            ? current[role].filter((item) => item !== code)
            : [...current[role], code];
          return { ...current, [role]: nextCodes };
        });
        return true;
      },
      'Predefinito salvato.',
    );
  };

  const setOverride = (code: PermissionCode, state: CellState) => {
    if (
      !selectedUserId ||
      selfLocked ||
      !isOperationalPermissionCode(code) ||
      privilegedLocked(code, selectedRole) ||
      pendingKey
    ) {
      return;
    }
    const key = `user:${code}`;
    const targetId = selectedUserId;
    void run(
      key,
      async () => {
        if (state === 'inherited') {
          await clearUserPermissionOverride(targetId, code);
          if (selectedUserRef.current !== targetId) return false;
          setOverrides((current) => current.filter((item) => item.code !== code));
          return true;
        }
        const granted = state === 'granted';
        await saveUserPermissionOverride(targetId, code, granted);
        if (selectedUserRef.current !== targetId) return false;
        setOverrides((current) => {
          const rest = current.filter((item) => item.code !== code);
          return [...rest, { code, granted }];
        });
        return true;
      },
      state === 'inherited' ? 'Eredità ripristinata.' : 'Override salvato.',
      () => selectedUserRef.current === targetId,
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in flex flex-col h-full relative">
      {notice && (
        <div className="relative z-admin-modal max-w-full">
          <div
            role={notice.type === 'error' ? 'alert' : 'status'}
            className={`px-4 py-2 text-white rounded-lg shadow-xl font-bold text-sm flex items-center gap-2 border ${notice.type === 'error' ? 'bg-rose-700 border-rose-400' : 'bg-emerald-600 border-emerald-400'}`}
          >
            {notice.type === 'error' ? (
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            ) : (
              <CheckCircle className="w-4 h-4" aria-hidden="true" />
            )}
            {notice.msg}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-4 bg-slate-900 p-4 rounded-xl border border-slate-800 shrink-0 shadow-lg">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-fuchsia-600 rounded-lg shadow-lg">
            <ShieldCheck className="w-6 h-6 text-white" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white font-display">Matrice Permessi (ACL)</h2>
            <p className="text-sm text-slate-400">
              Il salvataggio compare solo dopo la conferma del server.
            </p>
          </div>
        </div>
        <label className="flex flex-col gap-1 text-xs font-bold text-slate-400 md:max-w-md">
          Utente per le eccezioni
          <select
            value={selectedUserId}
            aria-busy={overrideLoad === 'loading'}
            onChange={(event) => setSelectedUserId(event.target.value)}
            className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fuchsia-400"
          >
            <option value="">Predefiniti dei ruoli</option>
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name} · {getRoleLabel(user.role)}
              </option>
            ))}
          </select>
        </label>
        {overrideLoad === 'loading' && (
          <p role="status" aria-live="polite" className="text-xs text-slate-400">
            Caricamento eccezioni…
          </p>
        )}
        {overrideLoad === 'error' && (
          <p className="text-xs text-rose-300">
            Le eccezioni di questo utente non sono state caricate. La selezione resta attiva.
          </p>
        )}
        {selectedUserId && selectedRole && (
          <p className="text-xs text-slate-400">
            Ruolo letto dal server: {selectedRole}. Senza eccezione il permesso è ereditato.
          </p>
        )}
      </div>

      <div className="bg-slate-900 rounded-2xl border border-slate-800 overflow-hidden shadow-xl flex flex-col flex-1 min-h-0">
        <div className="overflow-x-auto flex-1 custom-scrollbar">
          {loading || !matrix ? (
            <p className="p-6 text-sm text-slate-400">
              {loading ? 'Caricamento permessi…' : 'Permessi non disponibili.'}
            </p>
          ) : (
            <table className="w-full text-left border-collapse min-w-[800px]">
              <thead>
                <tr className="bg-slate-950/80 text-slate-400 text-xs uppercase tracking-wider font-bold sticky top-0 z-floating-panel backdrop-blur-sm border-b border-slate-800">
                  <th className="px-4 py-3 w-56">Permesso</th>
                  {selectedUserId ? (
                    <th className="px-2 py-3 text-center">Eccezione</th>
                  ) : (
                    MATRIX_ROLES.map((role) => (
                      <th key={role} className="px-2 py-3 text-center w-24">
                        {getRoleLabel(role)}
                      </th>
                    ))
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {PERMISSION_CODES.map((code) => {
                  const operational = isOperationalPermissionCode(code);
                  return (
                    <tr key={code} className="hover:bg-slate-800/40 transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-200 text-xs font-mono mb-0.5">
                          {code}
                        </div>
                        <div className="text-[10px] text-slate-500 leading-tight">
                          {getPermissionsDescription(code)}
                        </div>
                        {!operational && (
                          <div className="text-[10px] text-amber-400 mt-1">Non operativo</div>
                        )}
                      </td>
                      {selectedUserId ? (
                        <td className="px-2 py-3 text-center">
                          {overrideLoad !== 'ready' ? (
                            <span className="text-xs text-slate-500">
                              {overrideLoad === 'loading' ? '…' : 'Non disponibili'}
                            </span>
                          ) : (
                            <select
                              aria-label={`Eccezione ${code}`}
                              disabled={
                                !operational ||
                                selfLocked ||
                                privilegedLocked(code, selectedRole) ||
                                pendingKey !== null
                              }
                              value={operational ? cellState(code) : 'inherited'}
                              onChange={(event) => {
                                const value = event.target.value;
                                if (
                                  value === 'inherited' ||
                                  value === 'granted' ||
                                  value === 'denied'
                                ) {
                                  setOverride(code, value);
                                }
                              }}
                              className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fuchsia-400"
                            >
                              <option value="inherited">
                                Ereditato{inherited(code) ? ' (attivo)' : ' (spento)'}
                              </option>
                              <option value="granted">Concesso</option>
                              <option value="denied">Negato</option>
                            </select>
                          )}
                        </td>
                      ) : (
                        MATRIX_ROLES.map((role) => {
                          const locked =
                            !operational || roleLocked(role) || privilegedLocked(code, role);
                          const enabled = matrix[role].includes(code);
                          return (
                            <td key={`${role}-${code}`} className="px-2 py-3 text-center">
                              <button
                                type="button"
                                disabled={locked || pendingKey !== null}
                                aria-pressed={enabled}
                                onClick={() => toggleDefault(role, code)}
                                className={`px-2 py-1 rounded text-[10px] font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fuchsia-400 ${locked ? 'opacity-30 cursor-not-allowed' : 'hover:bg-slate-700'} ${enabled ? 'text-emerald-400' : 'text-slate-500'}`}
                                title={locked ? 'Modifica non disponibile' : 'Clicca per salvare'}
                              >
                                {pendingKey === `${role}:${code}`
                                  ? '…'
                                  : enabled
                                    ? 'Attivo'
                                    : 'Spento'}
                              </button>
                            </td>
                          );
                        })
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
