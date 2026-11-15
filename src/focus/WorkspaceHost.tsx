import React, { Suspense, useEffect } from 'react';
import { useModal } from '@/context/ModalContext';
import { useUser } from '@/context/UserContext';
import {
  isMyWorldFamilyModal,
  type MyWorldFamilyModalKey,
  saveLastMyWorldSurface,
} from '@/myworld/myWorldSession';
import { resolveWorkspaceId } from './focusModeRegistry';
import { useWorkspaceSessionEnd } from './useWorkspaceSessionEnd';

const SuitcaseFloatingPanel = React.lazy(() =>
  import('@/components/features/diary/packing_list/SuitcaseFloatingPanel').then((module) => ({
    default: module.SuitcaseFloatingPanel,
  })),
);

const GlobalWorkspacePanelRoot = React.lazy(() =>
  import('@/components/workspace/global/GlobalWorkspacePanelRoot').then((module) => ({
    default: module.GlobalWorkspacePanelRoot,
  })),
);

const MyWorldChooserPanel = React.lazy(() =>
  import('@/components/myworld/MyWorldChooserPanel').then((module) => ({
    default: module.MyWorldChooserPanel,
  })),
);

const MySpaceMinimalShell = React.lazy(() =>
  import('@/components/myspace/MySpaceMinimalShell').then((module) => ({
    default: module.MySpaceMinimalShell,
  })),
);

/**
 * Mounts workspace focus panels (NOT classic modals) based on active modal key.
 *
 * Se un overlay (es. collaborationShare) apre con `returnTo` verso un workspace,
 * il pannello resta montato sotto il modale così scroll/selezione non si perdono.
 */
export const WorkspaceHost: React.FC = () => {
  const { activeModal, modalProps, closeModal } = useModal();
  const { user } = useUser();
  const directWorkspaceId = resolveWorkspaceId(activeModal);

  let resumedWorkspaceId: ReturnType<typeof resolveWorkspaceId> = null;
  let resumedWorkspaceProps = modalProps.returnProps ?? {};
  if (!directWorkspaceId) {
    if (typeof modalProps.returnTo === 'string') {
      const fromReturnTo = resolveWorkspaceId(modalProps.returnTo);
      if (fromReturnTo) {
        resumedWorkspaceId = fromReturnTo;
        resumedWorkspaceProps = modalProps.returnProps ?? {};
      }
    }
    if (
      !resumedWorkspaceId &&
      modalProps.returnProps &&
      typeof modalProps.returnProps.returnTo === 'string'
    ) {
      const fromNestedReturnTo = resolveWorkspaceId(modalProps.returnProps.returnTo);
      if (fromNestedReturnTo) {
        resumedWorkspaceId = fromNestedReturnTo;
        resumedWorkspaceProps = modalProps.returnProps.returnProps ?? modalProps.returnProps;
      }
    }
  }

  const workspaceId = directWorkspaceId ?? resumedWorkspaceId;
  const workspaceProps = directWorkspaceId ? modalProps : resumedWorkspaceProps;

  useWorkspaceSessionEnd(workspaceId, closeModal);

  /** Memorizza l’ultima superficie MyWorld attiva (non packing / altri modal). */
  useEffect(() => {
    if (!user?.id || !isMyWorldFamilyModal(activeModal)) return;
    saveLastMyWorldSurface(user.id, activeModal as MyWorldFamilyModalKey);
  }, [activeModal, user?.id]);

  if (!workspaceId) return null;

  switch (workspaceId) {
    case 'packingList':
      return (
        <Suspense fallback={null}>
          <SuitcaseFloatingPanel
            itineraryId={workspaceProps.itineraryId || null}
            cityType={workspaceProps.cityType}
            suitcaseId={workspaceProps.suitcaseId}
            initialAction={workspaceProps.initialAction}
          />
        </Suspense>
      );
    case 'collaborationWorkspace':
      return (
        <Suspense fallback={null}>
          <GlobalWorkspacePanelRoot />
        </Suspense>
      );
    case 'myWorld':
      return (
        <Suspense fallback={null}>
          <MyWorldChooserPanel />
        </Suspense>
      );
    case 'mySpace':
      return (
        <Suspense fallback={null}>
          <MySpaceMinimalShell />
        </Suspense>
      );
    default:
      return null;
  }
};
