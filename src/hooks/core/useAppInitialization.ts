import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PLATFORM_FEATURE_FLAG_KEYS } from '@/constants/platformFeatureFlags';
import { evaluateCachedFeatureFlag } from '@/domain/platformControl/platformFlagCache';
import { getFullManifestAsync } from '../../services/city/cityReadService';
import { fetchLevelsAsync, getCurrentLevel } from '../../services/gamificationService';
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
  const sessionRecoveryAttemptedRef = useRef<string | null>(null);
  const syncedUserIdRef = useRef<string | null>(null);
  const syncGenerationRef = useRef(0);
  const deferredSyncEpochRef = useRef(0);
  const userSnapshotRef = useRef(user);
  userSnapshotRef.current = user;
  const [levelsReady, setLevelsReady] = useState(false);

  // 1. Global Setup & Connection Check & Auth Restoration
  useEffect(() => {
    let isMounted = true;
    const deferredSyncTimers = new Set<number>();
    const scheduledSignOutTimers = new Set<number>();

    const scheduleDeferred = (fn: () => void) => {
      const timer = window.setTimeout(() => {
        deferredSyncTimers.delete(timer);
        if (!isMounted) return;
        fn();
      }, 0);
      deferredSyncTimers.add(timer);
    };

    const syncUserState = async (session: Session | null) => {
      const generation = ++syncGenerationRef.current;
      const isCurrent = () => generation === syncGenerationRef.current;

      if (!session?.user) {
        if (!isCurrent() || !isMounted) return;
        syncedUserIdRef.current = null;
        setProfileUnavailable(false);
        setUser(getGuestUser());
        return;
      }

      const sessionUserId = session.user.id;
      try {
        console.log('[AppInit] Sincronizzazione utente con token...');
        const currentUser = await getCurrentUserProfile(session.access_token);
        if (!isCurrent() || !isMounted) return;
        const action = resolveSessionProfile({
          sessionUserId,
          profileId: currentUser?.id ?? null,
          syncedUserId: syncedUserIdRef.current,
        });
        if (!isCurrent() || !isMounted) return;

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
        if (!isCurrent() || !isMounted) return;
        if (syncedUserIdRef.current !== sessionUserId) {
          syncedUserIdRef.current = null;
          setProfileUnavailable(true);
          setUser(getGuestUser());
        }
      }
    };

    const cancelDeferredProfileSync = () => {
      for (const timer of deferredSyncTimers) {
        clearTimeout(timer);
      }
      deferredSyncTimers.clear();
    };

    const deferProfileSync = (session: Session | null) => {
      const epoch = deferredSyncEpochRef.current;
      scheduleDeferred(() => {
        if (epoch !== deferredSyncEpochRef.current) return;
        void syncUserState(session);
      });
    };

    const activeRecoveryKeyRef: { current: string | null } = { current: null };
    const recoveryGenerationRef: { current: number } = { current: 0 };
    const clearSessionRecovery = () => {
      recoveryGenerationRef.current += 1;
      activeRecoveryKeyRef.current = null;
      sessionRecoveryAttemptedRef.current = null;
    };

    const deferSessionBootstrap = (session: Session | null) => {
      if (!session?.user) {
        deferProfileSync(null);
        return;
      }
      const nowSec = Math.floor(Date.now() / 1000);
      const isExpired = session.expires_at != null && session.expires_at <= nowSec;
      if (!isExpired) {
        setConnectionError(false);
        deferProfileSync(session);
        return;
      }
      const expiredAttemptKey = `${session.user.id}:${session.access_token}`;
      if (sessionRecoveryAttemptedRef.current !== expiredAttemptKey) {
        sessionRecoveryAttemptedRef.current = expiredAttemptKey;
        const expiredUserId = session.user.id;
        const expiredAccessToken = session.access_token;
        const recoveryGeneration = recoveryGenerationRef.current;
        activeRecoveryKeyRef.current = expiredAttemptKey;
        const timer = window.setTimeout(() => {
          scheduledSignOutTimers.delete(timer);
          if (!isMounted) return;
          void supabase.auth
            .getSession()
            .then(({ data: { session: currentSession }, error }) => {
              if (!isMounted) return;
              if (activeRecoveryKeyRef.current !== expiredAttemptKey) return;
              if (error) {
                console.error('[AppInit] Recupero sessione scaduta non riuscito:', error);
                setConnectionError(true);
                clearSessionRecovery();
                return;
              }
              setConnectionError(false);
              if (!currentSession?.user) {
                clearSessionRecovery();
                deferProfileSync(null);
                return;
              }
              if (
                currentSession.user.id !== expiredUserId ||
                currentSession.access_token !== expiredAccessToken
              ) {
                if (activeRecoveryKeyRef.current !== expiredAttemptKey) return;
                clearSessionRecovery();
                deferProfileSync(currentSession);
                return;
              }
              if (
                !isMounted ||
                activeRecoveryKeyRef.current !== expiredAttemptKey ||
                recoveryGenerationRef.current !== recoveryGeneration
              ) {
                return;
              }
              void supabase.auth
                .signOut()
                .then(({ error: signOutError }) => {
                  if (!isMounted || recoveryGenerationRef.current !== recoveryGeneration) return;
                  if (signOutError) {
                    console.error('[AppInit] Logout sessione scaduta non riuscito:', signOutError);
                  }
                })
                .catch((signOutError: unknown) => {
                  if (!isMounted || recoveryGenerationRef.current !== recoveryGeneration) return;
                  console.error('[AppInit] Logout sessione scaduta non riuscito:', signOutError);
                });
            })
            .catch((error: unknown) => {
              if (!isMounted) return;
              console.error('[AppInit] Recupero sessione scaduta non riuscito:', error);
              setConnectionError(true);
              clearSessionRecovery();
            });
        }, 0);
        scheduledSignOutTimers.add(timer);
      }
    };

    // Un solo bootstrap: INITIAL_SESSION oppure getSession, mai entrambi.
    // Se INITIAL_SESSION arriva mentre getSession è in corso, il payload resta
    // disponibile solo come recupero se getSession fallisce.
    const bootstrapOwner: { current: 'idle' | 'listener' | 'init' } = { current: 'idle' };
    let initialSessionDuringInit: Session | null | undefined;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event: AuthChangeEvent, session) => {
      if (event === 'INITIAL_SESSION') {
        if (bootstrapOwner.current === 'idle') {
          bootstrapOwner.current = 'listener';
          deferSessionBootstrap(session);
          return;
        }
        if (bootstrapOwner.current === 'init') {
          initialSessionDuringInit = session;
        }
        return;
      }
      if (
        event === 'SIGNED_IN' ||
        event === 'TOKEN_REFRESHED' ||
        (event as string) === 'USER_UPDATED'
      ) {
        if (activeRecoveryKeyRef.current) clearSessionRecovery();
        if (session?.user) setConnectionError(false);
        deferProfileSync(session);
        return;
      }
      if (event === 'SIGNED_OUT' || (event as string) === 'USER_DELETED') {
        clearSessionRecovery();
        cancelDeferredProfileSync();
        deferredSyncEpochRef.current += 1;
        syncGenerationRef.current += 1;
        syncedUserIdRef.current = null;
        if (!isMounted) return;
        setProfileUnavailable(false);
        setUser(getGuestUser());
      }
    });

    const initUserSession = async () => {
      if (isAuthOperationInProgress) {
        if (!authLockRetryUsed) {
          authLockRetryUsed = true;
          scheduleDeferred(() => {
            void initUserSession();
          });
          return;
        }
        // Unico retry esaurito: niente altri timer. INITIAL_SESSION, se non ha
        // già preso il bootstrap mentre il lock era attivo, resta l'ingresso.
        return;
      }
      if (bootstrapOwner.current !== 'idle') return;
      bootstrapOwner.current = 'init';

      try {
        const {
          data: { session },
          error,
        } = await supabase.auth.getSession();
        if (!isMounted) return;
        // Il banner legge connectionError come connettività corrente, non come
        // storico del primo tentativo. Un recupero successivo con sessione lo azzera.
        // Non è una sonda periodica del database.
        setConnectionError(!!error);
        if (error) {
          console.error('[AppInit] Error in initUserSession:', error);
          if (bootstrapOwner.current !== 'init') return;
          if (initialSessionDuringInit?.user) {
            setConnectionError(false);
            bootstrapOwner.current = 'listener';
            deferSessionBootstrap(initialSessionDuringInit);
          } else {
            bootstrapOwner.current = 'idle';
          }
          return;
        }
        if (bootstrapOwner.current !== 'init') return;
        bootstrapOwner.current = 'listener';
        deferSessionBootstrap(session);
      } catch (e) {
        console.error('[AppInit] Error in initUserSession:', e);
        if (!isMounted) return;
        setConnectionError(true);
        if (bootstrapOwner.current === 'init') {
          if (initialSessionDuringInit?.user) {
            setConnectionError(false);
            bootstrapOwner.current = 'listener';
            deferSessionBootstrap(initialSessionDuringInit);
          } else {
            bootstrapOwner.current = 'idle';
          }
        }
      }
    };

    let authLockRetryUsed = false;
    // Il lock Auth non emette un evento di rilascio. Un solo retry differito:
    // se il lock dura ancora, il listener resta l'unico bootstrap e non si avvia un polling.
    initUserSession();

    void fetchLevelsAsync()
      .then(() => {
        if (!isMounted) return;
        const snapshot = userSnapshotRef.current;
        prevUserIdRef.current = snapshot.id;
        prevLevelRef.current = getCurrentLevel(snapshot.xp || 0).level;
        setLevelsReady(true);
      })
      .catch((error: unknown) => {
        console.error('[AppInit] Livelli non caricati:', error);
        if (!isMounted) return;
        const snapshot = userSnapshotRef.current;
        prevUserIdRef.current = snapshot.id;
        prevLevelRef.current = getCurrentLevel(snapshot.xp || 0).level;
        setLevelsReady(true);
      });

    return () => {
      isMounted = false;
      for (const timer of deferredSyncTimers) {
        clearTimeout(timer);
      }
      for (const timer of scheduledSignOutTimers) {
        clearTimeout(timer);
      }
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
          // Si conserva l'ultimo catalogo valido: un errore di rete non deve svuotare la vetrina.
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
    if (!levelsReady) return;
    const currentLvl = getCurrentLevel(user.xp || 0).level;
    const transition = applyLevelUpTransition(
      { userId: prevUserIdRef.current, level: prevLevelRef.current },
      { userId: user.id, level: currentLvl },
    );
    prevUserIdRef.current = transition.userId;
    prevLevelRef.current = transition.level;
    if (transition.showLevelUp) setShowLevelUp(true);
  }, [levelsReady, user.xp, user.id]);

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
          userRole: user.role,
          isAuthenticated: user.role !== 'guest',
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
          userRole: user.role,
          isAuthenticated: user.role !== 'guest',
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
  }, [hasSeenOnboarding, user.role, viewMode]);

  const completeOnboarding = () => {
    setShowOnboarding(false);
    setHasSeenOnboarding(true);
  };

  const closeLevelUp = useCallback(() => {
    setShowLevelUp(false);
  }, []);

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
