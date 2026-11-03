import { PERMISSIONS_DESCRIPTION } from '../data/system/permissions';
import type { PermissionCode, User, UserRole, UserStatus } from '../types/users';
import { setAuthOperationInProgress, supabase } from './supabaseClient';

// Helper Regex UUID (Protezione Database)
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Cache locale per prestazioni (ma popolata dal DB)
let usersCache: User[] = [];

// Permessi Ruoli
let ROLE_PERMISSIONS: Record<UserRole, PermissionCode[]> = {
  admin_all: [
    'ADM-USR-FULL',
    'ADM-CNT-FULL',
    'ADM-SET-FULL',
    'ADM-LYT-EDIT',
    'ADM-STS-VIEW',
    'ADM-CNT-MOD',
    'ITN-PLAN-SELF',
    'CNT-SGT-EDIT',
    'CMT-VOT',
  ],
  admin_limited: ['ADM-CNT-MOD', 'ADM-STS-VIEW', 'ADM-USR-VIEW', 'ITN-PLAN-SELF'],
  business: [
    'BIZ-REG-SELF',
    'BIZ-REQ-FEAT',
    'BIZ-STS-VIEW',
    'ITN-PLAN-SELF',
    'CNT-SGT-EDIT',
    'CMT-VOT',
  ],
  user: ['ITN-PLAN-SELF', 'CNT-SGT-EDIT', 'CMT-VOT'],
  guest: [],
};

// --- HELPER REFERRAL ---
// Codice leggibile per l'utente; l'unicità è garantita dal vincolo DB su referral_code.
const generateReferralCode = (firstName: string): string => {
  const cleanName = firstName
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase()
    .substring(0, 5);
  const suffix = Math.random().toString(36).substring(2, 5).toUpperCase();
  return `${cleanName}-${suffix}`;
};

// --- VALIDATION HELPERS ---
const USER_ROLES: UserRole[] = ['admin_all', 'admin_limited', 'business', 'user', 'guest'];
const USER_STATUSES: UserStatus[] = ['active', 'inactive', 'suspended', 'pending'];

const isUserRole = (role: unknown): role is UserRole =>
  typeof role === 'string' && USER_ROLES.includes(role as UserRole);

const isUserStatus = (status: unknown): status is UserStatus =>
  typeof status === 'string' && USER_STATUSES.includes(status as UserStatus);

import { REFERRAL_PROGRAM_DISABLED_MESSAGE } from '@/domain/referral/referralProgram';
import type { DbProfile } from '../types/domain/index';
import {
  checkUsernameAvailability,
  resolveProfileSlug,
  USERNAME_TAKEN_MESSAGE,
  updateProfileAvatarUrl,
  uploadProfileAvatar,
} from './profileService';

/**
 * Converte un riga del database (p) nell'interfaccia User del frontend.
 */
export const mapProfileToUser = (p: DbProfile): User => {
  return {
    id: p.id,
    name: p.name || '',
    email: p.email || '',
    role: isUserRole(p.role) ? p.role : 'user',
    status: isUserStatus(p.status) ? p.status : 'active',
    isTestAccount: p.is_test_account || false,
    nation: p.nation || 'Italia',
    city: p.city || '',
    vatNumber: p.vat_number || undefined,
    companyName: p.company_name || undefined,
    avatar: p.avatar_url || undefined,
    xp: p.xp || 0,
    unlockedRewards: p.unlocked_rewards || [],
    registrationDate: p.created_at || new Date().toISOString(),
    lastAccess: p.last_access || '',
    referralCode: p.referral_code || undefined,
    referredBy: p.referred_by || undefined,
    extraQuota: 0,
    extraQuotaExpiresAt: undefined,
    slug: p.slug || undefined,
  };
};

// --- CORE DB SYNC ---

const PUBLIC_PROFILE_COLUMNS = 'id, name, avatar_url, xp';

type PublicProfileRow = {
  id: string;
  name: string | null;
  avatar_url: string | null;
  xp: number | null;
};

function isPublicProfileRow(value: unknown): value is PublicProfileRow {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === 'string';
}

function mapPublicProfile(row: PublicProfileRow): User {
  return {
    id: row.id,
    name: row.name || '',
    email: '',
    role: 'user',
    // Il payload non contiene status: la query ha già tenuto solo gli active.
    status: 'active',
    isTestAccount: false,
    nation: '',
    city: '',
    registrationDate: '',
    lastAccess: '',
    avatar: row.avatar_url || undefined,
    xp: row.xp || 0,
    unlockedRewards: [],
  };
}

/** Classifica pubblica: non scrive la cache amministrativa e non riceve dati riservati. */
export const refreshUsersCache = async (): Promise<User[]> => {
  try {
    let rows: PublicProfileRow[] | null = null;
    try {
      const apiResponse = await fetch(`${import.meta.env.VITE_API_URL}/api/bootstrap/profiles`);
      if (apiResponse.ok) {
        const apiData = (await apiResponse.json()) as unknown;
        if (
          apiData &&
          typeof apiData === 'object' &&
          'success' in apiData &&
          'data' in apiData &&
          (apiData as { success: boolean }).success &&
          Array.isArray((apiData as { data: unknown }).data)
        ) {
          rows = (apiData as { data: unknown[] }).data.filter(isPublicProfileRow);
        }
      }
    } catch (apiError) {
      console.warn('[UserService] Local API failed, falling back to Supabase.', apiError);
    }

    if (!rows) {
      const { data: supaData, error } = await supabase
        .from('profiles')
        .select(PUBLIC_PROFILE_COLUMNS)
        // Stessi criteri di GET /api/bootstrap/profiles.
        .eq('status', 'active')
        .not('is_test_account', 'is', true);
      if (error) throw error;
      rows = (supaData ?? []).filter(isPublicProfileRow);
    }

    return rows.map(mapPublicProfile);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === 'TypeError: Failed to fetch' || msg.includes('fetch')) {
      console.warn('User Sync (Background): Database/Proxy offline.');
    } else {
      console.warn('User Sync Warning:', e);
    }
    return [];
  }
};

type AdminProfileRow = {
  id: string;
  name: string | null;
  email: string | null;
  role: string | null;
  status: string | null;
  is_test_account: boolean | null;
  nation: string | null;
  city: string | null;
  vat_number: string | null;
  company_name: string | null;
  avatar_url: string | null;
  xp: number | null;
  unlocked_rewards: string[] | null;
  created_at: string | null;
  last_access: string | null;
  referral_code: string | null;
  referred_by: string | null;
  slug: string | null;
};

function mapDirectoryProfile(row: AdminProfileRow): User {
  return mapProfileToUser(row as DbProfile);
}

export const fetchAdminProfiles = async (): Promise<User[]> => {
  const { getOptionalAccessToken } = await import('@/services/auth/authIdentity');
  const token = await getOptionalAccessToken();
  const response = await fetch(`${import.meta.env.VITE_API_URL}/api/admin/profiles`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) return [];
  const body = (await response.json()) as { success?: boolean; data?: AdminProfileRow[] };
  if (!body.success || !Array.isArray(body.data)) return [];
  return body.data.map(mapDirectoryProfile);
};

type TestAccountRow = {
  id: string;
  name: string | null;
  avatar_url: string | null;
  role: string | null;
  email: string | null;
};

export const fetchTestAccounts = async (): Promise<User[]> => {
  const response = await fetch(`${import.meta.env.VITE_API_URL}/api/bootstrap/test-accounts`);
  if (!response.ok) return [];
  const body = (await response.json()) as { success?: boolean; data?: TestAccountRow[] };
  if (!body.success || !Array.isArray(body.data)) return [];
  return body.data.map((row) => ({
    id: row.id,
    name: row.name || '',
    email: row.email || '',
    role: isUserRole(row.role) ? row.role : 'user',
    status: 'active',
    isTestAccount: true,
    nation: '',
    city: '',
    registrationDate: '',
    lastAccess: '',
    avatar: row.avatar_url || undefined,
    xp: 0,
    unlockedRewards: [],
  }));
};

type ReferralProfileRow = {
  id: string;
  name: string | null;
  avatar_url: string | null;
  created_at: string | null;
};

function mapReferralProfile(row: ReferralProfileRow): User {
  return {
    id: row.id,
    name: row.name || '',
    email: '',
    role: 'user',
    status: 'active',
    isTestAccount: false,
    nation: '',
    city: '',
    registrationDate: row.created_at || '',
    lastAccess: '',
    avatar: row.avatar_url || undefined,
    xp: 0,
    unlockedRewards: [],
  };
}

export const fetchMyReferrals = async (): Promise<{ referrals: User[]; referrer: User | null }> => {
  const { getOptionalAccessToken } = await import('@/services/auth/authIdentity');
  const token = await getOptionalAccessToken();
  if (!token) return { referrals: [], referrer: null };
  const response = await fetch(`${import.meta.env.VITE_API_URL}/api/user/referrals`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return { referrals: [], referrer: null };
  const body = (await response.json()) as {
    success?: boolean;
    referrals?: ReferralProfileRow[];
    referrer?: ReferralProfileRow | null;
  };
  if (!body.success) return { referrals: [], referrer: null };
  return {
    referrals: (body.referrals ?? []).map(mapReferralProfile),
    referrer: body.referrer ? mapReferralProfile(body.referrer) : null,
  };
};

export const getAllUsers = (): User[] => {
  return [...usersCache];
};

export const getUserById = (id: string): User | undefined => {
  return usersCache.find((u) => u.id === id);
};

export const getUserIdByEmail = async (email: string): Promise<string | null> => {
  if (!email) return null;

  const cachedUser = usersCache.find((u) => u.email.toLowerCase() === email.toLowerCase());
  if (cachedUser) return cachedUser.id;

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('id')
      .eq('email', email.toLowerCase())
      .maybeSingle();

    if (error || !data) return null;

    return data.id;
  } catch {
    return null;
  }
};

/**
 * Funzione di Login Rapido per Sviluppo.
 * Genera una sessione Supabase reale chiamando l'endpoint server protetto.
 */
export const devLogin = async (
  email: string,
): Promise<{ success: boolean; session?: unknown; error?: string }> => {
  try {
    const url = `${import.meta.env.VITE_API_URL}/api/dev/login`;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('[QuickLogin] Errore HTTP:', response.status, errorText);
      return { success: false, error: `Errore Server (${response.status})` };
    }

    const apiData = (await response.json()) as unknown;

    // Narrowing minimale payload dev login
    if (apiData && typeof apiData === 'object' && 'success' in apiData) {
      const typedData = apiData as {
        success: boolean;
        access_token?: string;
        refresh_token?: string;
        session?: unknown;
        error?: string;
      };

      if (typedData.success && typedData.access_token && typedData.refresh_token) {
        setAuthOperationInProgress(true);

        try {
          const { error: sessionError } = await supabase.auth.setSession({
            access_token: typedData.access_token,
            refresh_token: typedData.refresh_token,
          });

          if (sessionError) {
            console.error('[devLogin] Client setSession error:', sessionError);

            return {
              success: false,
              error: `Sessione ricevuta ma non valida: ${sessionError.message}`,
            };
          }

          return {
            success: true,
            session: typedData.session,
          };
        } finally {
          setAuthOperationInProgress(false);
        }
      }

      return {
        success: false,
        error: typedData.error || 'Errore durante la generazione della sessione.',
      };
    }

    return {
      success: false,
      error: 'Payload API non valido.',
    };
  } catch (e: unknown) {
    console.error('[QuickLogin] Errore fetch:', e);
    const msg = e instanceof Error ? e.message : 'Network error.';
    return { success: false, error: msg };
  }
};

/**
 * Recupera il profilo completo dell'utente corrente tramite l'API proxy.
 * Questo bypassa eventuali problemi di RLS nel frontend.
 * @param token Token di accesso opzionale (se fornito, evita getSession() concorrenti)
 */
export const getCurrentUserProfile = async (token?: string): Promise<User | null> => {
  try {
    let accessToken = token;

    // Se il token non è fornito, lo recuperiamo dalla sessione (può causare lock se concorrente)
    if (!accessToken) {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      accessToken = session?.access_token;
    }

    if (!accessToken) return null;

    const response = await fetch(`${import.meta.env.VITE_API_URL}/api/user/me`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('[userService] Failed to fetch profile via proxy:', errorText);
      return null;
    }

    const apiData = (await response.json()) as unknown;

    // Narrowing per /api/user/me
    if (
      apiData &&
      typeof apiData === 'object' &&
      'success' in apiData &&
      'user' in apiData &&
      (apiData as { success: boolean }).success
    ) {
      const payload = apiData as {
        success: boolean;
        user: DbProfile;
      };

      if (payload.user && typeof payload.user === 'object' && 'id' in payload.user) {
        const mappedUser = mapProfileToUser(payload.user);

        return mappedUser;
      }
    }

    return null;
  } catch (e) {
    console.error('[userService] Error in getCurrentUserProfile:', e);
    return null;
  }
};

export const authenticateUser = async (
  email: string,
  password: string,
): Promise<{ success: boolean; user?: User; error?: string }> => {
  const emailClean = email.trim().toLowerCase();
  const { error } = await supabase.auth.signInWithPassword({ email: emailClean, password });
  if (error) return { success: false, error: 'Credenziali non valide.' };

  const user = await getCurrentUserProfile();
  if (!user) return { success: false, error: 'Utente non trovato nel database.' };
  if (user.status !== 'active') {
    await supabase.auth.signOut();
    return { success: false, error: 'Account sospeso.' };
  }

  await supabase
    .from('profiles')
    .update({ last_access: new Date().toISOString() })
    .eq('id', user.id);

  return { success: true, user };
};

export interface RegisterUserInput {
  name: string;
  email: string;
  password: string;
  username?: string;
  role?: string;
  firstName?: string;
  lastName?: string;
  isTestAccount?: boolean;
  referredBy?: string;
  referralCode?: string;
  avatarFile?: File | null;
}

export async function redeemReferralCode(
  code: string,
): Promise<{ success: boolean; message: string; inviterId?: string }> {
  const trimmed = code.trim();
  if (!trimmed) {
    return { success: false, message: 'Inserisci un codice invito.' };
  }

  const { data, error } = await supabase.rpc('redeem_referral_code', { code_input: trimmed });
  if (error) {
    if (error.message.includes(REFERRAL_PROGRAM_DISABLED_MESSAGE)) {
      return { success: false, message: REFERRAL_PROGRAM_DISABLED_MESSAGE };
    }
    console.error('[redeemReferralCode]', error.message);
    return { success: false, message: 'Non è stato possibile riscattare il codice. Riprova.' };
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { success: false, message: 'Risposta non valida dal riscatto.' };
  }

  const row = data as { success?: boolean; message?: string; inviter_id?: string };
  return {
    success: row.success === true,
    message: typeof row.message === 'string' ? row.message : 'Operazione completata.',
    ...(typeof row.inviter_id === 'string' ? { inviterId: row.inviter_id } : {}),
  };
}

export const registerUser = async (
  userData: RegisterUserInput,
): Promise<{
  user: User | null;
  success?: boolean;
  error: string | null;
  referralNotice?: string | null;
}> => {
  // Se abbiamo un ruolo specifico e siamo in modalità Admin (determinata dal contesto di chiamata)
  // usiamo l'endpoint server-side per saltare la conferma email.
  if (userData.role) {
    try {
      const { getOptionalAccessToken } = await import('@/services/auth/authIdentity');
      const token = await getOptionalAccessToken();
      const response = await fetch(`${import.meta.env.VITE_API_URL}/api/admin/create-user`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(userData),
      });
      const data = (await response.json()) as unknown;

      if (data && typeof data === 'object' && 'success' in data) {
        const typedData = data as { success: boolean; user: User | null; error: string | null };
        if (typedData.success) {
          return { success: true, user: typedData.user, error: null };
        }
        return {
          success: false,
          user: null,
          error: typedData.error || 'Unknown admin registration error',
        };
      }
      return { success: false, user: null, error: 'Invalid response from Admin registration API.' };
    } catch (e: unknown) {
      console.error('[registerUser] Admin registration network error:', e);
      return { success: false, user: null, error: 'Network error in Admin registration.' };
    }
  }

  try {
    const { data: authData, error: authError } = await supabase.auth.signUp({
      email: userData.email,
      password: userData.password,
    });

    if (authError) {
      return { user: null, error: authError.message };
    }
    if (!authData.user) {
      return { user: null, error: 'Registrazione fallita: utente non creato.' };
    }

    const mergedData = userData;
    const safeName =
      mergedData.name ||
      `${mergedData.firstName ?? ''} ${mergedData.lastName ?? ''}`.trim() ||
      mergedData.email.split('@')[0];

    const slugResolved = resolveProfileSlug(userData.username ?? '');
    if ('error' in slugResolved) {
      return { user: null, error: slugResolved.error };
    }

    const { slug } = slugResolved;
    const availability = await checkUsernameAvailability(userData.username ?? '');
    if (availability.status === 'taken') {
      return { user: null, error: USERNAME_TAKEN_MESSAGE };
    }
    if (availability.status === 'error') {
      console.error('[registerUser] slug availability check failed');
      return {
        user: null,
        error: 'Impossibile verificare la disponibilità del Nome utente. Riprova.',
      };
    }

    const referralCode = generateReferralCode(safeName);

    const { data, error: profileError } = await supabase
      .from('profiles')
      .insert({
        id: authData.user.id,
        name: safeName,
        email: userData.email,
        role: 'user',
        status: 'active',
        referral_code: referralCode,
        referred_by: null,
        slug,
      })
      .select()
      .single();

    if (profileError) {
      console.error('Fallimento creazione profilo:', profileError.message);
      if (profileError.code === '23505') {
        return { user: null, error: USERNAME_TAKEN_MESSAGE };
      }
      return { user: null, error: 'Impossibile creare il profilo utente dopo la registrazione.' };
    }

    let newUser = mapProfileToUser(data);

    if (userData.avatarFile) {
      const avatarUrl = await uploadProfileAvatar(newUser.id, userData.avatarFile);
      if (avatarUrl) {
        const avatarResult = await updateProfileAvatarUrl(newUser.id, avatarUrl);
        if (avatarResult.success) {
          newUser = { ...newUser, avatar: avatarUrl };
        }
      }
    }

    let referralNotice: string | null = null;
    if (userData.referralCode?.trim()) {
      const redeemed = await redeemReferralCode(userData.referralCode);
      if (redeemed.success && redeemed.inviterId) {
        newUser = { ...newUser, referredBy: redeemed.inviterId };
      } else if (!redeemed.success) {
        referralNotice = redeemed.message;
      }
    }

    const existingIndex = usersCache.findIndex((u) => u.id === newUser.id);
    if (existingIndex >= 0) {
      usersCache[existingIndex] = newUser;
    } else {
      usersCache.push(newUser);
    }

    return { success: true, user: newUser, error: null, referralNotice };
  } catch (e: unknown) {
    console.error('Errore imprevisto in registerUser:', e);
    const msg = e instanceof Error ? e.message : 'Errore sconosciuto durante la registrazione.';
    return { user: null, error: msg };
  }
};

export const updateUser = async (updatedUser: User): Promise<void> => {
  if (!updatedUser.id || updatedUser.id === 'guest' || !UUID_REGEX.test(updatedUser.id)) return;

  const { data, error } = await supabase
    .from('profiles')
    .update({
      name: updatedUser.name,
      email: updatedUser.email,
      role: updatedUser.role,
      status: updatedUser.status,
      is_test_account: updatedUser.isTestAccount,
      xp: updatedUser.xp,
      company_name: updatedUser.companyName,
      vat_number: updatedUser.vatNumber,
      unlocked_rewards: updatedUser.unlockedRewards,
      slug: updatedUser.slug ?? null,
      avatar_url: updatedUser.avatar ?? null,
    })
    .eq('id', updatedUser.id)
    .select();

  if (error) throw new Error(`Errore DB: ${error.message}`);
  if (!data || data.length === 0) throw new Error('Salvataggio fallito.');

  usersCache = usersCache.map((u) => (u.id === updatedUser.id ? updatedUser : u));
};

async function adminJsonHeaders(): Promise<Record<string, string>> {
  const { getOptionalAccessToken } = await import('@/services/auth/authIdentity');
  const token = await getOptionalAccessToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function readAdminError(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  if (typeof body === 'object' && body !== null && 'error' in body) {
    const message = Object.entries(body).find(([key]) => key === 'error')?.[1];
    if (typeof message === 'string' && message.length > 0) return message;
  }
  return 'Operazione sugli utenti non riuscita.';
}

async function assertAdminSuccess(response: Response): Promise<void> {
  if (!response.ok) throw new Error(await readAdminError(response));
  const body: unknown = await response.json().catch(() => null);
  if (typeof body !== 'object' || body === null) {
    throw new Error('Risposta utente non valida.');
  }
  const success = Object.entries(body).find(([key]) => key === 'success')?.[1];
  if (success !== true) throw new Error('Operazione utente non confermata.');
}

export const setAdminUserStatus = async (
  id: string,
  status: 'active' | 'suspended',
): Promise<void> => {
  const response = await fetch(`${import.meta.env.VITE_API_URL}/api/admin/profiles/${id}/status`, {
    method: 'PATCH',
    headers: await adminJsonHeaders(),
    body: JSON.stringify({ status }),
  });
  await assertAdminSuccess(response);
};

export const deleteAdminUser = async (id: string): Promise<void> => {
  const response = await fetch(`${import.meta.env.VITE_API_URL}/api/admin/profiles/${id}`, {
    method: 'DELETE',
    headers: await adminJsonHeaders(),
  });
  await assertAdminSuccess(response);
};

export const deleteUser = async (id: string): Promise<void> => {
  if (!id || id === 'guest' || !UUID_REGEX.test(id)) return;

  const { data, error } = await supabase.from('profiles').delete().eq('id', id).select();

  if (error) throw new Error(`Errore cancellazione DB: ${error.message}`);
  if (!data || data.length === 0) throw new Error('Cancellazione fallita.');

  usersCache = usersCache.filter((u) => u.id !== id);
};

// 🔧 FUNZIONE CHE MANCAVA (CAUSA DEL CRASH ADMIN)

export const resetUserReferralStatus = async (userId: string): Promise<void> => {
  if (!userId || !UUID_REGEX.test(userId)) {
    throw new Error('ID utente non valido.');
  }

  const { error } = await supabase.from('profiles').update({ referred_by: null }).eq('id', userId);

  if (error) {
    throw new Error(`Errore DB: ${error.message}`);
  }

  const userIndex = usersCache.findIndex((u) => u.id === userId);

  if (userIndex !== -1) {
    usersCache[userIndex] = {
      ...usersCache[userIndex],
      referredBy: undefined,
    };
  }
};

export const hasPermission = (user: User, code: PermissionCode): boolean => {
  if (!user) return false;

  const rolePerms = ROLE_PERMISSIONS[user.role] || [];

  if (rolePerms.includes(code)) return true;
  if (user.customPermissions?.includes(code)) return true;

  return false;
};

export const getRolePermissions = (): Record<UserRole, PermissionCode[]> => ({
  ...ROLE_PERMISSIONS,
});

export const getPermissionsDescription = (code: PermissionCode): string => {
  return PERMISSIONS_DESCRIPTION[code] || 'Permesso non documentato';
};

export const updateRolePermission = (
  role: UserRole,
  code: PermissionCode,
  enabled: boolean,
): void => {
  const current = ROLE_PERMISSIONS[role] || [];

  if (enabled) {
    if (!current.includes(code)) {
      ROLE_PERMISSIONS = { ...ROLE_PERMISSIONS, [role]: [...current, code] };
    }
  } else {
    ROLE_PERMISSIONS = {
      ...ROLE_PERMISSIONS,
      [role]: current.filter((c) => c !== code),
    };
  }
};

export const getRoleLabel = (role: UserRole): string => {
  switch (role) {
    case 'admin_all':
      return 'Admin-All';
    case 'admin_limited':
      return 'Admin-Limited';
    case 'business':
      return 'Business';
    case 'user':
      return 'Utente';
    case 'guest':
      return 'Ospite';
    default:
      return role;
  }
};
