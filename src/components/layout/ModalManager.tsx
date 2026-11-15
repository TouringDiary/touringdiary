import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { COLLABORATION_RETURN_TO } from '@/collaboration/guestGate';
import { WORKSPACE_PANEL_SECTIONS } from '@/components/workspace/global/globalWorkspacePresentation';
import { Z_TOAST } from '@/constants/zIndex';
import { useGps } from '@/context/GpsContext';
import { useItinerary } from '@/context/ItineraryContext';
import { useModal } from '@/context/ModalContext';
import { useUser } from '@/context/UserContext';
import { useDiaryInteractionsContext } from '@/context/useDiaryInteractionsContext';
import { useNavigation } from '@/context/useNavigation';
import { userNeedsUsername } from '@/domain/profile/username';
import { resolveWorkspaceId } from '@/focus';
import { openCollaborationWorkspaceFlow } from '@/hooks/useOpenCollaborationWorkspace';
import { openMyWorldFlow } from '@/hooks/useOpenMyWorld';
import { useCityData } from '../../hooks/useCityData';
import type { ItineraryItem, PointOfInterest, User } from '../../types/index';
import { ModalLoading } from '../common/ModalLoading';
import type { ModalManagerExternalProps } from './ModalManagerTypes';

/** Shell modali — fuori dal grafo sync Home; caricati al primo utilizzo del dominio. */
const CoreModals = React.lazy(() =>
  import('./modals/CoreModals').then((module) => ({ default: module.CoreModals })),
);
const AdminModals = React.lazy(() =>
  import('./modals/AdminModals').then((module) => ({ default: module.AdminModals })),
);
const FeatureModals = React.lazy(() =>
  import('./modals/FeatureModals').then((module) => ({ default: module.FeatureModals })),
);

const CORE_MODAL_KEYS = new Set([
  'auth',
  'setUsername',
  'gpsAlert',
  'gpsError',
  'reviewSuccess',
  'static',
]);
const ADMIN_MODAL_KEYS = new Set(['adminEditPoi', 'sponsor', 'adminSuccess']);

/**
 * ModalManager — entry.
 *
 * Workspace keys (MySpace / MyWorld / Valigia / collaboration) are owned by
 * WorkspaceHost + FocusOverlay, not by classic modal trees. While a workspace
 * owns `activeModal`, skip the portal and all heavy context fan-out.
 * Remount Classic immediately when `activeModal` leaves WORKSPACE_REGISTRY
 * (e.g. auth / poiDetail replacing the workspace key).
 */
export const ModalManager = () => {
  const { activeModal } = useModal();
  if (resolveWorkspaceId(activeModal) != null) {
    return null;
  }
  return <ModalManagerClassic />;
};

/** Classic consumer/admin/feature modal portal — mounted only when not in workspace focus. */
const ModalManagerClassic = () => {
  // 1. CONSUMO CONTEXT (Smart Component)
  const { activeModal, modalProps, closeModal, openModal } = useModal();
  const { user, setUser, cityManifest, showLevelUp, closeLevelUp, handleLogout } = useUser();
  const { itinerary, setItinerary, removeItem } = useItinerary();
  const { userLocation, confirmGpsFromModal } = useGps();

  const [removalNotice, setRemovalNotice] = useState<string | null>(null);
  const removalInFlightRef = useRef(false);

  // Il level-up aspetta che non ci sia un altro modale. closeLevelUp azzera showLevelUp
  // nello stesso gesto che chiude il modale, quindi la chiusura non lo riapre.
  useEffect(() => {
    if (!showLevelUp || activeModal != null) return;
    openModal('levelUp');
  }, [showLevelUp, activeModal, openModal]);

  useEffect(() => {
    if (activeModal == null || activeModal === 'removeSelection') return;
    setRemovalNotice(null);
  }, [activeModal]);

  const {
    activeCityId,
    navigateToCity,
    handleNavigateGlobal,
    openShopFromPoi,
    activePreview,
    setActivePreview,
    handleAroundMeTrigger,
  } = useNavigation();

  const { confirmAddToItinerary, resolveConflict, resolveDuplicate } =
    useDiaryInteractionsContext();

  // 2. DATI CITTÀ ATTIVA (On-Demand)
  const { city: activeCityDetails } = useCityData(activeCityId);

  // 3. HANDLERS ADATTATI
  const resumeAfterIdentitySetup = useCallback(
    (u: User) => {
      const pendingReturnTo = modalProps.returnTo;
      const pendingReturnProps = modalProps.returnProps;

      if (pendingReturnTo === 'dashboard') {
        closeModal();
        handleNavigateGlobal('profile', undefined, undefined, { slug: u.slug });
        return;
      }
      if (pendingReturnTo === COLLABORATION_RETURN_TO) {
        closeModal();
        const resumeProps = pendingReturnProps;
        if (resumeProps?.intent === 'myworld') {
          openMyWorldFlow(u, openModal);
          return;
        }
        if (resumeProps?.intent === 'workspace') {
          const initialSection = WORKSPACE_PANEL_SECTIONS.find(
            (section) => section === resumeProps.initialSection,
          );
          openCollaborationWorkspaceFlow(u, openModal, {
            workspaceId: resumeProps.workspaceId,
            ...(initialSection !== undefined ? { initialSection } : {}),
          });
          return;
        }
        if (resumeProps?.entryMode === 'create_workspace') {
          openModal('collaborationShare', {
            entryMode: 'create_workspace',
            preselectedDiaryId: resumeProps.preselectedDiaryId,
            preselectedDiaryTitle: resumeProps.preselectedDiaryTitle,
          });
          return;
        }
        if (resumeProps?.entryMode === 'workspace_from_viaggio' && resumeProps?.viaggioId) {
          openModal('collaborationShare', {
            entryMode: 'workspace_from_viaggio',
            viaggioId: resumeProps.viaggioId,
            viaggioTitle: resumeProps.viaggioTitle,
            preselectedDiaryId: resumeProps.preselectedDiaryId,
          });
          return;
        }
        if (resumeProps?.kind && resumeProps?.resourceId) {
          openModal('collaborationShare', {
            kind: resumeProps.kind,
            resourceId: resumeProps.resourceId,
            resourceTitle: resumeProps.resourceTitle ?? '',
            ...(typeof resumeProps.returnTo === 'string' && resumeProps.returnTo
              ? {
                  returnTo: resumeProps.returnTo,
                  returnProps: resumeProps.returnProps,
                }
              : {}),
          });
        }
        return;
      }
      if (pendingReturnTo) {
        openModal(pendingReturnTo, pendingReturnProps);
        return;
      }
      closeModal();
    },
    [modalProps.returnTo, modalProps.returnProps, closeModal, openModal, handleNavigateGlobal],
  );

  const handleAuthSuccess = useCallback(
    (u: User) => {
      setUser(u);
      if (userNeedsUsername(u.slug)) {
        openModal('setUsername', {
          returnTo: modalProps.returnTo,
          returnProps: modalProps.returnProps,
          mandatory: true,
        });
        return;
      }
      resumeAfterIdentitySetup(u);
    },
    [setUser, openModal, modalProps.returnTo, modalProps.returnProps, resumeAfterIdentitySetup],
  );

  const handleUsernameComplete = useCallback(
    (u: User) => {
      setUser(u);
      resumeAfterIdentitySetup(u);
    },
    [setUser, resumeAfterIdentitySetup],
  );

  const handleCloseAuth = useCallback(() => {
    if (modalProps.returnTo === COLLABORATION_RETURN_TO) {
      const nested = modalProps.returnProps;
      if (typeof nested?.returnTo === 'string' && nested.returnTo) {
        openModal(nested.returnTo, nested.returnProps);
      } else {
        closeModal();
      }
      return;
    }
    if (modalProps.returnTo) {
      openModal(modalProps.returnTo, modalProps.returnProps);
    } else {
      closeModal();
    }
  }, [modalProps.returnTo, modalProps.returnProps, openModal, closeModal]);

  const handleRemoveAll = useCallback(
    async (items: ItineraryItem[]) => {
      if (removalInFlightRef.current) return;
      removalInFlightRef.current = true;
      const failedLabels: string[] = [];
      try {
        for (const item of items) {
          try {
            await removeItem(item.id);
          } catch (error: unknown) {
            console.error('[ModalManager] removeItem failed:', item.id, error);
            failedLabels.push(
              `${item.poi.name} (giorno ${item.dayIndex + 1}, ore ${item.timeSlotStr})`,
            );
          }
        }
        if (failedLabels.length > 0) {
          setRemovalNotice(
            `Non è stato possibile rimuovere: ${failedLabels.join('; ')}. Gli elementi non elencati, se presenti, sono stati rimossi.`,
          );
          return;
        }
        setRemovalNotice(null);
        closeModal();
      } finally {
        removalInFlightRef.current = false;
      }
    },
    [closeModal, removeItem],
  );

  const handleRemoveSingle = useCallback(
    async (id: string) => {
      if (removalInFlightRef.current) return;
      removalInFlightRef.current = true;
      try {
        await removeItem(id);
      } catch (error: unknown) {
        console.error('[ModalManager] removeItem failed:', id, error);
        setRemovalNotice('Non è stato possibile rimuovere l’elemento.');
        return;
      } finally {
        removalInFlightRef.current = false;
      }
      setRemovalNotice(null);
      closeModal();
    },
    [removeItem, closeModal],
  );

  const handleToggleItinerary = useCallback(
    (poi: PointOfInterest) => {
      const exists = itinerary.items.some((i) => i.poi.id === poi.id);
      if (exists) {
        const items = itinerary.items.filter((i) => i.poi.id === poi.id);
        if (items.length === 1) {
          const itemId = items[0].id;
          if (removalInFlightRef.current) return;
          removalInFlightRef.current = true;
          void (async () => {
            try {
              await removeItem(itemId);
              setRemovalNotice(null);
            } catch (error: unknown) {
              console.error('[ModalManager] removeItem failed:', itemId, error);
              setRemovalNotice('Non è stato possibile rimuovere l’elemento dall’itinerario.');
            } finally {
              removalInFlightRef.current = false;
            }
          })();
        } else {
          openModal('removeSelection', {
            items,
            onRemoveSingle: handleRemoveSingle,
            onRemoveAll: async () => {
              await handleRemoveAll(items);
            },
          });
        }
      } else {
        openModal('add', { poi });
      }
    },
    [itinerary.items, removeItem, openModal, handleRemoveSingle, handleRemoveAll],
  );

  const handleSetItineraryDates = useCallback(
    (s: string, e: string) => {
      setItinerary((prev) => ({ ...prev, startDate: s, endDate: e }));
    },
    [setItinerary],
  );

  const handleClosePreview = useCallback(() => {
    setActivePreview((prev) => ({ ...prev, isOpen: false }));
  }, [setActivePreview]);

  const activeCitySummary = activeCityId ? cityManifest.find((c) => c.id === activeCityId) : null;

  // Props aggregate per i sotto-modali
  const sharedProps: ModalManagerExternalProps = useMemo(
    () => ({
      user,
      itinerary,
      userLocation,
      activeCityId,
      activeCitySummary,
      visibleAllPois: activeCityDetails?.details.allPois || [],
      activeCityDetails,
      cityManifest,
      onAuthSuccess: handleAuthSuccess,
      onConfirmGps: confirmGpsFromModal,
      onCloseLevelUp: closeLevelUp,
      onNavigateToCity: navigateToCity,
      onToggleItinerary: handleToggleItinerary,
      onConfirmAdd: confirmAddToItinerary,
      onRemoveItem: removeItem,
      onSetItineraryDates: handleSetItineraryDates,
      onResolveConflict: resolveConflict,
      onResolveDuplicate: resolveDuplicate,
      onRemoveSingle: handleRemoveSingle,
      onRemoveAll: handleRemoveAll,
      onUserUpdate: setUser,
      onNavigateGlobal: handleNavigateGlobal,
      onOpenShop: openShopFromPoi,
      activePreview,
      onClosePreview: handleClosePreview,
      onLogout: handleLogout,
      onAroundMeTrigger: handleAroundMeTrigger,
    }),
    [
      user,
      itinerary,
      userLocation,
      activeCityId,
      activeCitySummary,
      activeCityDetails,
      cityManifest,
      activePreview,
      handleAuthSuccess,
      confirmGpsFromModal,
      closeLevelUp,
      navigateToCity,
      handleToggleItinerary,
      confirmAddToItinerary,
      removeItem,
      handleSetItineraryDates,
      resolveConflict,
      resolveDuplicate,
      handleRemoveSingle,
      handleRemoveAll,
      setUser,
      handleNavigateGlobal,
      openShopFromPoi,
      handleClosePreview,
      handleLogout,
      handleAroundMeTrigger,
    ],
  );

  if (typeof document === 'undefined') return null;

  const needsCore = activeModal != null && CORE_MODAL_KEYS.has(activeModal);
  const needsAdmin = activeModal != null && ADMIN_MODAL_KEYS.has(activeModal);
  // removeSelection è montato in AppCoordinator (lazy dedicato), non in FeatureModals.
  const needsFeature =
    activePreview?.isOpen === true ||
    (activeModal != null &&
      activeModal !== 'removeSelection' &&
      !CORE_MODAL_KEYS.has(activeModal) &&
      !ADMIN_MODAL_KEYS.has(activeModal));

  const removalAlert = removalNotice
    ? createPortal(
        <div
          role="alert"
          className="fixed inset-x-0 top-0 flex items-center justify-center gap-3 bg-red-600 px-4 py-2 text-center text-xs font-bold text-white"
          style={{ zIndex: Z_TOAST }}
        >
          <span>{removalNotice}</span>
          <button type="button" className="underline" onClick={() => setRemovalNotice(null)}>
            Chiudi
          </button>
        </div>,
        document.body,
      )
    : null;

  if (!needsCore && !needsAdmin && !needsFeature) return removalAlert;

  return (
    <>
      {removalAlert}
      {createPortal(
        <Suspense fallback={<ModalLoading />}>
          {needsCore && (
            <CoreModals
              activeModal={activeModal}
              modalProps={modalProps}
              closeModal={closeModal}
              onConfirmGps={confirmGpsFromModal}
              onAuthSuccess={handleAuthSuccess}
              onCloseAuth={handleCloseAuth}
              user={user}
              onUsernameComplete={handleUsernameComplete}
            />
          )}

          {needsAdmin && (
            <AdminModals
              activeModal={activeModal}
              modalProps={modalProps}
              closeModal={closeModal}
              openModal={openModal}
              user={user}
              activeCityId={activeCityId}
              activeCitySummary={activeCitySummary}
            />
          )}

          {needsFeature && (
            <FeatureModals
              {...sharedProps}
              activeModal={activeModal}
              modalProps={modalProps}
              closeModal={closeModal}
              openModal={openModal}
            />
          )}
        </Suspense>,
        document.body,
      )}
    </>
  );
};
