import { useCallback } from 'react';
import {
  COLLABORATION_RETURN_TO,
  isGuestUser,
  requestCollaborationAuth,
} from '@/collaboration/guestGate';
import { useModal } from '@/context/ModalContext';
import { useUser } from '@/context/UserContext';
import type { SharedResourceKind } from '@/domain/collaboration';
import { userNeedsUsername } from '@/domain/profile/username';
import {
  isCollaborationEngineEnabled,
  isSharedResourceKindEnabled,
} from '@/services/collaboration/workspaceEngineConfigService';
import type { ModalPropsBag } from '@/types/modalProps';

export interface CollaborationShareTarget {
  kind: SharedResourceKind;
  resourceId: string;
  resourceTitle: string;
}

/** Props della superficie corrente da ripristinare alla chiusura del share (senza annidare collaborationShare). */
function surfaceReturnProps(modalProps: ModalPropsBag): ModalPropsBag {
  const { returnTo, returnProps, ...surfaceProps } = modalProps;
  if (typeof returnTo === 'string' && returnTo !== 'collaborationShare') {
    return { ...surfaceProps, returnTo, returnProps };
  }
  return surfaceProps;
}

export function useOpenCollaborationShare() {
  const { openModal, activeModal, modalProps } = useModal();
  const { user } = useUser();

  return useCallback(
    (target: CollaborationShareTarget) => {
      const resumeSurface =
        activeModal && activeModal !== 'collaborationShare'
          ? {
              returnTo: activeModal,
              returnProps: surfaceReturnProps(modalProps),
            }
          : {};

      if (isGuestUser(user)) {
        requestCollaborationAuth(openModal, 'share', { ...target, ...resumeSurface });
        return;
      }

      if (userNeedsUsername(user.slug)) {
        openModal('setUsername', {
          mandatory: true,
          returnTo: COLLABORATION_RETURN_TO,
          returnProps: { ...target, ...resumeSurface },
        });
        return;
      }

      if (!isCollaborationEngineEnabled() || !isSharedResourceKindEnabled(target.kind)) {
        return;
      }

      openModal('collaborationShare', { ...target, ...resumeSurface });
    },
    [openModal, user, activeModal, modalProps],
  );
}
