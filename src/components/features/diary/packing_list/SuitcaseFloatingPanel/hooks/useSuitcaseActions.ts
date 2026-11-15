import type { SuitcaseActionsProps } from './suitcaseActionTypes';
import { useSuitcaseRecordActions } from './useSuitcaseRecordActions';
import { useSuitcaseWorkspaceActions } from './useSuitcaseWorkspaceActions';

export type { DuplicateEntityResult } from './useSuitcaseRecordActions';

export const useSuitcaseActions = ({
  templatePreviewOverlays = {},
  ...props
}: SuitcaseActionsProps) => {
  const actions = { ...props, templatePreviewOverlays };
  const workspace = useSuitcaseWorkspaceActions(actions);
  const record = useSuitcaseRecordActions(actions);

  return {
    handleClose: props.requestClose,
    ...workspace,
    handleLinkExisting: props.handleLinkExisting,
    ...record,
    showCategorySetupModal: props.showCategorySetupModal,
    pendingWorkspaceCreate: props.pendingWorkspaceCreate,
    suitcaseToDelete: props.suitcaseToDelete,
    setSuitcaseToDelete: props.setSuitcaseToDelete,
    suitcaseToUnlink: props.suitcaseToUnlink,
    setSuitcaseToUnlink: props.setSuitcaseToUnlink,
    isDeleting: props.isDeleting,
    isEditingTitle: props.isEditingTitle,
    setIsEditingTitle: props.setIsEditingTitle,
    tempTitle: props.tempTitle,
    setTempTitle: props.setTempTitle,
    newSuitcaseId: props.newSuitcaseId,
    isNewSuitcaseSession: props.isNewSuitcaseSession,
  };
};
