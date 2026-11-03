import React, { createContext, type ReactNode, useContext } from 'react';
import { useAppInitialization } from '../hooks/core/useAppInitialization';
import { supabase } from '../services/supabaseClient';
import type { AiQuota } from '../types/ai';
import type { CitySummary, User } from '../types/index';
import { getGuestUser } from '../utils/userUtils';
import { aiQuotaSubjectId, readAiQuota } from './aiQuotaSubject';

interface UserContextType {
  user: User;
  setUser: (u: User) => void;
  cityManifest: CitySummary[];
  isLoadingManifest: boolean;
  connectionError: boolean;
  profileUnavailableMessage: string | null;
  handleLogout: () => void;

  // AI Quota
  aiQuota: AiQuota | null;
  refreshAiQuota: () => Promise<void>;

  // Gamification & Onboarding (parte di AppInit)
  showLevelUp: boolean;
  closeLevelUp: () => void;
  showOnboarding: boolean;
  completeOnboarding: () => void;
  syncMode: (path: string) => void;
}

const UserContext = createContext<UserContextType | undefined>(undefined);

export function UserProvider({ children }: { children?: ReactNode }) {
  // Gestiamo la modalità corrente in modo reattivo per intercettare il ritorno da Admin a App (es. Browser Back)
  const [currentMode, setCurrentMode] = React.useState<'app' | 'admin'>(() =>
    window.location.pathname.startsWith('/admin') ? 'admin' : 'app',
  );

  // Sincronizzazione con l'URL fornita ai figli (NavigationProvider) per gestire la volatilità
  const syncMode = React.useCallback(
    (path: string) => {
      const nextMode = path.startsWith('/admin') ? 'admin' : 'app';
      if (nextMode !== currentMode) {
        setCurrentMode(nextMode);
      }
    },
    [currentMode],
  );

  const {
    user,
    setUser,
    cityManifest,
    isLoadingManifest,
    connectionError,
    profileUnavailableMessage,
    showLevelUp,
    closeLevelUp,
    showOnboarding,
    completeOnboarding,
  } = useAppInitialization(currentMode);

  const [aiQuota, setAiQuota] = React.useState<AiQuota | null>(null);
  const quotaUserId = aiQuotaSubjectId(user);
  const quotaRequestRef = React.useRef(0);

  const refreshAiQuota = React.useCallback(async () => {
    const requestId = ++quotaRequestRef.current;
    if (quotaUserId === null) {
      setAiQuota(null);
      return;
    }
    try {
      const { data, error } = await supabase.rpc('get_current_ai_quota', {
        p_user_id: quotaUserId,
      });
      if (requestId !== quotaRequestRef.current) return;
      if (error) throw error;
      const quota = readAiQuota(data);
      if (!quota) {
        console.error('[UserContext] Quota payload rejected');
        setAiQuota(null);
        return;
      }
      setAiQuota(quota);
    } catch (err) {
      if (requestId !== quotaRequestRef.current) return;
      console.error('[UserContext] Error fetching quota:', err);
      setAiQuota(null);
    }
  }, [quotaUserId]);

  React.useEffect(() => {
    quotaRequestRef.current += 1;
    setAiQuota(null);
    if (quotaUserId === null) return;
  }, [quotaUserId]);

  // Inizializzazione completata
  React.useEffect(() => {
    if (!isLoadingManifest) {
      // Manifest inizializzato correttamente (o saltato in modalità admin)
      refreshAiQuota();
    }
  }, [isLoadingManifest, refreshAiQuota]);

  const handleLogout = React.useCallback(async () => {
    try {
      // 1. Logout reale da Supabase per invalidare sessione server-side e locale
      await supabase.auth.signOut();
    } catch (error) {
      console.error('[Logout] Errore reset sessione:', error);
    } finally {
      // 2. Reset deterministico dello stato locale
      setUser(getGuestUser());
    }
  }, [setUser]);

  const value = React.useMemo(
    () => ({
      user,
      setUser,
      cityManifest,
      isLoadingManifest,
      connectionError,
      profileUnavailableMessage,
      handleLogout,
      aiQuota,
      refreshAiQuota,
      showLevelUp,
      closeLevelUp,
      showOnboarding,
      completeOnboarding,
      syncMode,
    }),
    [
      user,
      setUser,
      cityManifest,
      isLoadingManifest,
      connectionError,
      profileUnavailableMessage,
      handleLogout,
      aiQuota,
      refreshAiQuota,
      showLevelUp,
      closeLevelUp,
      showOnboarding,
      completeOnboarding,
      syncMode,
    ],
  );

  return <UserContext.Provider value={value}>{children}</UserContext.Provider>;
}

export const useUser = () => {
  const context = useContext(UserContext);
  if (!context) throw new Error('useUser must be used within UserProvider');
  return context;
};
