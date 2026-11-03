import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import { useEffect, useRef, useState } from 'react';
import { PLATFORM_FEATURE_FLAG_KEYS } from '@/constants/platformFeatureFlags';
import { evaluateCachedFeatureFlag } from '@/domain/platformControl/platformFlagCache';
import { getFullManifestAsync } from '../../services/city/cityReadService';
import { fetchLevelsAsync, getCurrentLevel } from '../../services/gamificationService'; // UPDATED
import { getSetting } from '../../services/settingsService';
import { isAuthOperationInProgress, supabase } from '../../services/supabaseClient';
import { getCurrentUserProfile } from '../../services/userService';
import type { CitySummary, User } from '../../types/index';
import { getGuestUser } from '../../utils/userUtils';
import { usePersistedState } from '../usePersistedState';
import {
  applyLevelUpTransition,
  PROFILE_UNAVAILABLE_MESSAGE,
  resolveSessionProfile,
} from './sessionProfile';

export const useAppInitialization = (viewMode: string) => {
  // State
  const [user, setUser] = useState<User>(() => getGuestUser());
  const [cityManifest, setCityManifest] = useState<CitySummary[]>([]);
  const [isLoadingManifest, setIsLoadingManifest] = useState(true);
  const [connectionError, setConnectionError] = useState(false);
  const [profileUnavailable, setProfileUnavailable] = useState(false);

  // Gamification State
  const [showLevelUp, setShowLevelUp] = useState(false);
  const prevLevelRef = useRef(1); // Default to level 1 safely
  const prevUserIdRef = useRef(user.id);

  // Onboarding Persistence
  const [hasSeenOnboarding, setHasSeenOnboarding] = usePersistedState<boolean>(
    'has_seen_onboarding_v3',
    false,
  );
  const [showOnboarding, setShowOnboarding] = useState(false);

  // Recovery Guard: previene loop infiniti in caso di sessione corrotta
  const sessionRecoveryAttemptedRef = useRef(false);
  const syncedUserIdRef = useRef<string | null>(null);
  const syncGenerationRef = useRef(0);
  const userSnapshotRef = useRef(user);
  userSnapshotRef.current = user;

  // 1. Global Setup & Connection Check & Auth Restoration
  useEffect(() => {
    const syncUserState = async (session: Session | null) => {
      const generation = ++syncGenerationRef.current;
      const isCurrent = () => generation === syncGenerationRef.current;

      if (!session?.user) {
        if (!isCurrent()) return;
        syncedUserIdRef.current = null;
        setProfileUnavailable(false);
        setUser(getGuestUser());
        return;
      }

      const sessionUserId = session.user.id;
      try {
        console.log('[AppInit] Sincronizzazione utente con token...');
        const currentUser = await getCurrentUserProfile(session.access_token);
        if (!isCurrent()) return;
        const action = resolveSessionProfile({
          sessionUserId,
          profileId: currentUser?.id ?? null,
          syncedUserId: syncedUserIdRef.current,
        });
        if (!isCurrent()) return;

        if (action === 'ready' && currentUser) {
          syncedUserIdRef.current = currentUser.id;
          setProfileUnavailable(false);
          setUser(currentUser);
          return;
        }
        if (action === 'keep') return;
        syncedUserIdRef.current = null;
        setProfileUnavailable(true);
        setUser(getGuestUser());
      } catch (e) {
        console.error('[AppInit] Error syncing user state:', e);
        if (!isCurrent()) return;
        if (syncedUserIdRef.current !== sessionUserId) {
          syncedUserIdRef.current = null;
          setProfileUnavailable(true);
          setUser(getGuestUser());
        }
      }
    };

    const deferProfileSync = (session: Session | null) => {
      window.setTimeout(() => {
        void syncUserState(session);
      }, 0);
    };

    const deferSessionBootstrap = (session: Session | null) => {
      if (!session?.user) {
        deferProfileSync(null);
        return;
      }
      const nowSec = Math.floor(Date.now() / 1000);
      const isExpired = session.expires_at != null && session.expires_at <= nowSec;
      if (!isExpired) {
        deferProfileSync(session);
        return;
      }
      if (!sessionRecoveryAttemptedRef.current) {
        sessionRecoveryAttemptedRef.current = true;
        window.setTimeout(() => {
          void supabase.auth.signOut();
        }, 0);
      }
    };

    // Un solo bootstrap: INITIAL_SESSION oppure getSession, mai entrambi.
    const bootstrapOwner: { current: 'idle' | 'listener' | 'init' } = { current: 'idle' };

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event: AuthChangeEvent, session) => {
      if (event === 'INITIAL_SESSION') {
        if (bootstrapOwner.current !== 'idle') return;
        bootstrapOwner.current = 'listener';
        deferSessionBootstrap(session);
        return;
      }
      if (
        event === 'SIGNED_IN' ||
        event === 'TOKEN_REFRESHED' ||
        (event as string) === 'USER_UPDATED'
      ) {
        deferProfileSync(session);
        return;
      }
      if (event === 'SIGNED_OUT' || (event as string) === 'USER_DELETED') {
        syncGenerationRef.current += 1;
        syncedUserIdRef.current = null;
        setProfileUnavailable(false);
        setUser(getGuestUser());
      }
    });

    const initUserSession = async () => {
      if (isAuthOperationInProgress) return;
      if (bootstrapOwner.current !== 'idle') return;
      bootstrapOwner.current = 'init';

      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (bootstrapOwner.current !== 'init') return;
        deferSessionBootstrap(session);
      } catch (e) {
        console.error('[AppInit] Error in initUserSession:', e);
      }
    };

    initUserSession();

    void fetchLevelsAsync()
      .then(() => {
        const snapshot = userSnapshotRef.current;
        if (prevUserIdRef.current !== snapshot.id) return;
        prevLevelRef.current = getCurrentLevel(snapshot.xp || 0).level;
      })
      .catch((error: unknown) => {
        console.error('[AppInit] Livelli non caricati:', error);
      });

    const checkConnection = async () => {
      try {
        // Usiamo getSession() come health check leggero:
        // non chiama PostgREST, non tocca global_settings,
        // fallisce solo se Supabase è completamente irraggiungibile.
        const { error } = await supabase.auth.getSession();
        setConnectionError(!!error);
      } catch (e: unknown) {
        console.error('[AppInit] connection check failed', e);
        setConnectionError(true);
      }
    };
    checkConnection();

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  // 2. CatalogRest (ex Manifest) — STEP S.4: NON gate del first paint Home.
  // isLoadingManifest resta per resolve slug / deep link / AI quota; AppRouter
  // monta HomeContent subito su `/` e aggiorna la vetrina quando i dati arrivano.
  useEffect(() => {
    if (viewMode === 'app') {
      let cancelled = false;
      setIsLoadingManifest(true);
      getFullManifestAsync()
        .then((data) => {
          if (cancelled) return;
          setCityManifest(data);
          setIsLoadingManifest(false);
        })
        .catch((error: unknown) => {
          console.error('[AppInit] Catalogo città non caricato:', error);
          if (cancelled) return;
          setIsLoadingManifest(false);
        });
      return () => {
        cancelled = true;
      };
    }
    // In modalità admin non carichiamo il manifest consumer,
    // ma segnamo comunque l'inizializzazione come completata.
    setIsLoadingManifest(false);
  }, [viewMode]);

  // 4. Level Up Detection
  useEffect(() => {
    const currentLvl = getCurrentLevel(user.xp || 0).level;
    const transition = applyLevelUpTransition(
      { userId: prevUserIdRef.current, level: prevLevelRef.current },
      { userId: user.id, level: currentLvl },
    );
    prevUserIdRef.current = transition.userId;
    prevLevelRef.current = transition.level;
    if (transition.showLevelUp) setShowLevelUp(true);
  }, [user.xp, user.id]);

  // 5. Onboarding — controllo leggero (flag + setting + already-seen).
  // Solo se serve: setShowOnboarding(true) → MainLayout fa dynamic import del Wizard.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const scheduleShowOnboarding = () => {
      if (cancelled) return;
      timer = setTimeout(() => setShowOnboarding(true), 800);
    };

    const checkAutoStart = async () => {
      if (hasSeenOnboarding || viewMode !== 'app') return;

      const onboardingEnabled =
        evaluateCachedFeatureFlag(PLATFORM_FEATURE_FLAG_KEYS.PLATFORM_ONBOARDING, {
          userRole: null,
          isAuthenticated: false,
        })?.enabled ?? true;

      if (!onboardingEnabled) return;

      try {
        const config = await getSetting<{ autoStart: boolean }>('onboarding_config');
        if (config && config.autoStart === false) {
          return;
        }
        scheduleShowOnboarding();
      } catch {
        scheduleShowOnboarding();
      }
    };

    void checkAutoStart();

    const handleManualRestart = () => {
      const onboardingEnabled =
        evaluateCachedFeatureFlag(PLATFORM_FEATURE_FLAG_KEYS.PLATFORM_ONBOARDING, {
          userRole: null,
          isAuthenticated: false,
        })?.enabled ?? true;
      if (!onboardingEnabled) return;
      setShowOnboarding(true);
    };

    window.addEventListener('restart-onboarding', handleManualRestart);
    return () => {
      cancelled = true;
      if (timer != null) clearTimeout(timer);
      window.removeEventListener('restart-onboarding', handleManualRestart);
    };
  }, [hasSeenOnboarding, viewMode]);

  const completeOnboarding = () => {
    setShowOnboarding(false);
    setHasSeenOnboarding(true);
  };

  const closeLevelUp = () => setShowLevelUp(false);

  return {
    user,
    setUser,
    cityManifest,
    isLoadingManifest,
    connectionError,
    profileUnavailableMessage: profileUnavailable ? PROFILE_UNAVAILABLE_MESSAGE : null,
    showLevelUp,
    closeLevelUp,
    showOnboarding,
    setShowOnboarding,
    completeOnboarding,
  };
};
