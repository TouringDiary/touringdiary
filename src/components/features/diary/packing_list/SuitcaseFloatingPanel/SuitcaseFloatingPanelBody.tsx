import type React from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { resolveSuitcaseSharedResourceKind } from '@/collaboration/suitcaseResourceKind';
import { CollaborationLastEditorLine } from '@/components/collaboration/CollaborationLastEditorLine';
import { CollaborationLiveBar } from '@/components/collaboration/live/CollaborationLiveBar';
import { CollaborationLockBanner } from '@/components/collaboration/live/CollaborationLockBanner';
import { type SaveAsConfirmPayload, SaveAsModal } from '@/components/modals/SaveAsModal';
import { UnsavedChangesModal } from '@/components/modals/UnsavedChangesModal';
import {
  CollaborationLiveProvider,
  useCollaborationLive,
  useCollaborationReadOnly,
} from '@/context/CollaborationLiveContext';
import { useUser } from '@/context/UserContext';
import { type DocumentSavePhase, phaseHasUnsavedChanges } from '@/domain/save/documentSaveTypes';
import { assertUserSuitcasesReady } from '@/hooks/suitcase/useUserSuitcases';
import { useGlobalModalEscape } from '@/hooks/useGlobalModalEscape';
import { useOpenCollaborationShare } from '@/hooks/useOpenCollaborationShare';
import {
  type UseResourcePermissionResult,
  useResourcePermission,
} from '@/hooks/useResourcePermission';
import { applyViaggioAssociationToSuitcase } from '@/services/viaggio/resourceAssociationService';
import { SUITCASE_MODIFIED_TOAST } from '@/types/toast';
import { isDraftWorkspaceId } from '@/utils/guestSuitcaseHelper';
import { isAssociableSuitcase, isTdTemplate, isUserTemplate } from '@/utils/suitcaseDomain';
import { CategorySetupConfigurationModal } from '../suitcase/CategorySetupConfigurationModal';
import { RecommendedSuitcaseModal } from '../suitcase/RecommendedSuitcaseModal';
import { SuitcaseDashboard } from '../suitcase/SuitcaseDashboard';
import { SuitcaseEditorView } from '../suitcase/SuitcaseEditorView';
import { SuitcaseHeader } from '../suitcase/SuitcaseHeader';
import { SuitcaseModals } from './components/SuitcaseModals';
import type { SuitcasePanelComposition } from './hooks/useSuitcasePanelComposition';

type SettledPhaseRead =
  | { status: 'confirmed'; phase: Exclude<DocumentSavePhase, 'saving'> }
  | { status: 'phase_pending' }
  | { status: 'write_in_progress' }
  | { status: 'unconfirmed' };

async function readSettledPhase(
  readPhase: () => DocumentSavePhase,
  isSaving: () => boolean,
  awaitInFlight: () => Promise<void>,
  isDocumentCurrent: () => boolean,
): Promise<SettledPhaseRead> {
  if (!isDocumentCurrent()) return { status: 'unconfirmed' };
  if (isSaving()) await awaitInFlight();
  if (!isDocumentCurrent()) return { status: 'unconfirmed' };
  if (isSaving()) return { status: 'write_in_progress' };
  let phase = readPhase();
  if (phase === 'saving') {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
    if (!isDocumentCurrent()) return { status: 'unconfirmed' };
    if (isSaving()) return { status: 'write_in_progress' };
    phase = readPhase();
    if (phase === 'saving') return { status: 'phase_pending' };
  }
  return { status: 'confirmed', phase };
}

/** La fase `saving` a coda ferma non distingue un commit React arretrato da un errore o da modifiche residue non ancora pubblicati. Resta non confermata. */
function persistedWriteSettled(read: SettledPhaseRead, savedId: string | null): boolean {
  if (!savedId) return false;
  if (read.status !== 'confirmed') return false;
  return read.phase === 'synced';
}

interface Props {
  composition: SuitcasePanelComposition;
}

interface SuitcaseFloatingPanelBodyContentProps extends Props {
  canModifyActiveSuitcase: boolean;
  activeResourcePermission: UseResourcePermissionResult['permission'];
  isResourcePermissionLoading: boolean;
  isGuest: boolean;
}

export const SuitcaseFloatingPanelBody: React.FC<Props> = ({ composition }) => {
  const { data, showLoadingShell, suitcaseDocumentSave } = composition;

  const { user: appUser } = useUser();
  const isGuest = appUser.role === 'guest';
  const activeResourceKind = data.activeSuitcase
    ? resolveSuitcaseSharedResourceKind(data.activeSuitcase)
    : null;
  const activeSuitcaseIsTdTemplate = data.activeSuitcase
    ? isTdTemplate(data.activeSuitcase)
    : false;
  const { permission: activeResourcePermission, isLoading: isResourcePermissionLoading } =
    useResourcePermission(
      activeResourceKind,
      data.activeSuitcase?.id ?? null,
      isGuest ? null : appUser.id,
    );

  const collaborationCheckApplies =
    !!data.activeSuitcase && !!activeResourceKind && !isGuest && !activeSuitcaseIsTdTemplate;
  const canModifyActiveSuitcase =
    !!data.activeSuitcase &&
    !activeSuitcaseIsTdTemplate &&
    (isGuest ||
      (collaborationCheckApplies &&
        !isResourcePermissionLoading &&
        activeResourcePermission?.capabilities.canModifyContent === true));

  const isDirtyRef = useRef(false);
  const lockDocumentIdRef = useRef(data.activeSuitcase?.id ?? null);
  const committedPhaseRef = useRef(suitcaseDocumentSave.phase);
  useLayoutEffect(() => {
    isDirtyRef.current = phaseHasUnsavedChanges(suitcaseDocumentSave.phase);
    lockDocumentIdRef.current = data.activeSuitcase?.id ?? null;
    committedPhaseRef.current = suitcaseDocumentSave.phase;
  }, [data.activeSuitcase?.id, suitcaseDocumentSave.phase]);

  if (showLoadingShell) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center min-h-0">
        <div className="animate-pulse flex flex-col items-center gap-4">
          <div className="w-12 h-12 rounded-full border-2 border-indigo-500/20 border-t-indigo-500 animate-spin" />
          <div className="text-slate-500 font-black tracking-[0.2em] text-[10px] uppercase">
            Caricamento Dashboard...
          </div>
        </div>
      </div>
    );
  }

  return (
    <CollaborationLiveProvider
      kind={activeResourceKind}
      resourceId={data.activeSuitcase?.id ?? null}
      resourceTitle={data.activeSuitcase?.title}
      userId={isGuest ? null : appUser.id}
      userDisplayName={appUser.name ?? 'Utente'}
      canModifyContent={
        canModifyActiveSuitcase && !!data.activeSuitcase && !activeSuitcaseIsTdTemplate
      }
      isEditSessionActive={
        data.panelState.viewMode === 'editor' &&
        canModifyActiveSuitcase &&
        !!data.activeSuitcase &&
        !activeSuitcaseIsTdTemplate
      }
      onAutoSaveBeforeLockRelease={async () => {
        // Il rigetto segnala che il salvataggio non è confermato. Il provider
        // rilascia comunque il lock nel proprio finally: questo callback non lo trattiene.
        const originId = lockDocumentIdRef.current;
        if (!originId) {
          throw new Error('Documento assente prima del rilascio del lock');
        }
        const originWasDraft = isDraftWorkspaceId(originId);
        const readLockPhase = (sessionAccepted: (sessionId: string | null) => boolean) =>
          readSettledPhase(
            () => committedPhaseRef.current,
            () => suitcaseDocumentSave.isSaving(),
            () => suitcaseDocumentSave.awaitInFlight(),
            () => sessionAccepted(lockDocumentIdRef.current),
          );
        const phaseBeforeSave = await readLockPhase((sessionId) => sessionId === originId);
        if (phaseBeforeSave.status !== 'confirmed') {
          throw new Error('Salvataggio non confermato prima del rilascio del lock');
        }
        if (phaseBeforeSave.phase !== 'dirty' && phaseBeforeSave.phase !== 'error') return;
        const savedId = await suitcaseDocumentSave.save();
        const phaseAfterSave = await readLockPhase((sessionId) =>
          originWasDraft ? sessionId === originId || sessionId === savedId : sessionId === originId,
        );
        const sessionNow = lockDocumentIdRef.current;
        if (!persistedWriteSettled(phaseAfterSave, savedId) || suitcaseDocumentSave.isSaving()) {
          throw new Error('Salvataggio prima del rilascio del lock non riuscito');
        }
        if (originWasDraft) {
          if (isDraftWorkspaceId(savedId) || (sessionNow !== originId && sessionNow !== savedId)) {
            throw new Error(
              'Il salvataggio non corrisponde al documento che ha avviato il rilascio',
            );
          }
        } else if (savedId !== originId || sessionNow !== originId) {
          throw new Error('Il salvataggio non corrisponde al documento che ha avviato il rilascio');
        }
      }}
      onExitEditMode={() => data.panelState.setViewMode('viewer')}
      onRemoteContentRefresh={async () => {
        if (isDirtyRef.current) return;
        assertUserSuitcasesReady(await data.fetchUserSuitcases());
      }}
    >
      <SuitcaseFloatingPanelBodyContent
        composition={composition}
        canModifyActiveSuitcase={canModifyActiveSuitcase}
        activeResourcePermission={activeResourcePermission}
        isResourcePermissionLoading={isResourcePermissionLoading}
        isGuest={isGuest}
      />
    </CollaborationLiveProvider>
  );
};

const SuitcaseFloatingPanelBodyContent: React.FC<SuitcaseFloatingPanelBodyContentProps> = ({
  composition,
  canModifyActiveSuitcase,
  activeResourcePermission,
  isResourcePermissionLoading,
  isGuest,
}) => {
  const {
    data,
    actions,
    itemActions,
    editorLogic,
    hiddenCategories,
    handleConfirmAssociation,
    handleSaveOnly,
    handleLogin,
    associationFlow,
    handleLinkBuild,
    handleLinkBuildSearch,
    performUndo,
    performRedo,
    canUndo,
    canRedo,
    handleBackToSelector,
    handleDiscardAndExit,
    handleCancelUnsavedChanges,
    forceClose,
    handleConfirmAssociateSaved,
    handleActivateOptionalCategory,
    handleAcceptAiSuggestion,
    handleRejectAiSuggestion,
    suitcaseDocumentSave,
  } = composition;

  const [suitcaseSaveAsOpen, setSuitcaseSaveAsOpen] = useState(false);
  const [pendingExitAfterSave, setPendingExitAfterSave] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const openCollaborationShare = useOpenCollaborationShare();
  const collaborationLive = useCollaborationLive();
  const collaborationReadOnly = useCollaborationReadOnly();

  const activeResourceKind = data.activeSuitcase
    ? resolveSuitcaseSharedResourceKind(data.activeSuitcase)
    : null;
  const activeSuitcaseIsTdTemplate = data.activeSuitcase
    ? isTdTemplate(data.activeSuitcase)
    : false;
  const collaborationCheckApplies =
    !!data.activeSuitcase && !!activeResourceKind && !isGuest && !activeSuitcaseIsTdTemplate;
  const canModifyContent = canModifyActiveSuitcase;

  const openSuitcaseWithPermission = (id: string, preferredMode: 'viewer' | 'editor') => {
    data.panelState.clearNewSuitcaseSession();
    data.panelState.setActiveTabId(id);
    data.panelState.setViewMode(preferredMode);
  };

  useEffect(() => {
    if (!data.activeSuitcase || isResourcePermissionLoading) return;
    if (!canModifyContent && data.panelState.viewMode === 'editor' && !activeSuitcaseIsTdTemplate) {
      data.panelState.setViewMode('viewer');
    }
  }, [
    data.activeSuitcase,
    isResourcePermissionLoading,
    canModifyContent,
    activeSuitcaseIsTdTemplate,
    data.panelState.viewMode,
    data.panelState,
  ]);

  // ESC chiude (annulla) il dialogo unico "Modifiche non salvate" senza uscire dal pannello.
  useGlobalModalEscape(
    data.modalState.showUnsavedChangesModal === true,
    handleCancelUnsavedChanges,
  );

  const activeSuitcaseIdRef = useRef(data.activeSuitcase?.id ?? null);
  const committedPhaseRef = useRef(suitcaseDocumentSave.phase);
  const mountedRef = useRef(true);
  const saveAsConfirmRef = useRef(false);
  const saveAsCancelRef = useRef(0);
  const pendingExitAfterSaveRef = useRef(false);
  pendingExitAfterSaveRef.current = pendingExitAfterSave;
  useLayoutEffect(() => {
    activeSuitcaseIdRef.current = data.activeSuitcase?.id ?? null;
    committedPhaseRef.current = suitcaseDocumentSave.phase;
  }, [data.activeSuitcase?.id, suitcaseDocumentSave.phase]);
  const savedAssociationRef = useRef<{ originId: string; savedId: string; name: string } | null>(
    null,
  );
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // "Salva" dal dialogo di chiusura: per ospiti rimanda al login, per documenti mai salvati apre
  // SaveAs (richiede un nome), altrimenti salva e poi chiude il pannello.
  const handleUnsavedSaveAndExit = async () => {
    if (isGuest) {
      data.modalState.setShowUnsavedChangesModal(false);
      handleLogin();
      return;
    }
    const originId = data.activeSuitcase?.id ?? null;
    if (!originId) return;
    if (suitcaseDocumentSave.isSuitcaseNeverSaved()) {
      setPendingExitAfterSave(true);
      data.modalState.setShowUnsavedChangesModal(false);
      setSuitcaseSaveAsOpen(true);
      return;
    }
    let savedId: string | null = null;
    try {
      savedId = await suitcaseDocumentSave.save();
    } catch (error: unknown) {
      console.error(
        '[SuitcaseFloatingPanelBody] Salvataggio prima della chiusura non riuscito:',
        error,
      );
      data.showToast(
        'Salvataggio non riuscito',
        'Le modifiche non sono state salvate. Il documento resta aperto.',
        'destructive',
      );
      return;
    }
    let phaseAfterSave: SettledPhaseRead = { status: 'unconfirmed' };
    if (savedId) {
      try {
        phaseAfterSave = await readSettledPhase(
          () => committedPhaseRef.current,
          () => suitcaseDocumentSave.isSaving(),
          () => suitcaseDocumentSave.awaitInFlight(),
          () => activeSuitcaseIdRef.current === originId,
        );
      } catch (error: unknown) {
        console.error('[SuitcaseFloatingPanelBody] Fase dopo il salvataggio:', error);
        if (!mountedRef.current) return;
        data.showToast(
          'Salvataggio non confermato',
          'La fase di salvataggio non è confermata. Il documento resta aperto.',
          'destructive',
        );
        return;
      }
    }
    if (!mountedRef.current) return;
    if (!savedId || savedId !== originId) {
      data.showToast(
        'Salvataggio non riuscito',
        'Le modifiche non sono state salvate. Il documento resta aperto.',
        'destructive',
      );
      return;
    }
    if (!persistedWriteSettled(phaseAfterSave, savedId)) {
      data.showToast(
        phaseAfterSave.status === 'confirmed'
          ? 'Salvataggio non completato'
          : 'Salvataggio non confermato',
        phaseAfterSave.status === 'confirmed'
          ? 'Restano modifiche non salvate. Il documento resta aperto.'
          : 'La fase non è confermata. Il documento resta aperto e non è stata avviata un’altra scrittura.',
        'destructive',
      );
      return;
    }
    if (activeSuitcaseIdRef.current !== originId) {
      data.showToast(
        'Documento cambiato',
        'La sessione aperta non è più quella del salvataggio. Il pannello non è stato chiuso.',
        'destructive',
      );
      return;
    }
    data.modalState.setShowUnsavedChangesModal(false);
    forceClose();
  };

  useEffect(() => {
    if (data.panelState.viewMode !== 'editor' && aiModalOpen) {
      setAiModalOpen(false);
    }
  }, [data.panelState.viewMode, aiModalOpen]);

  // Il modale AI appartiene al documento aperto. Al cambio di id si chiude nel
  // render, confrontando l'identificativo: così la chiusura resta legata al
  // documento e non a un effetto che non legge quel valore.
  const activeSuitcaseDocumentId = data.activeSuitcase?.id ?? null;
  const [aiModalDocumentId, setAiModalDocumentId] = useState(activeSuitcaseDocumentId);
  if (aiModalDocumentId !== activeSuitcaseDocumentId) {
    setAiModalDocumentId(activeSuitcaseDocumentId);
    setAiModalOpen(false);
  }

  return (
    <>
      <SuitcaseModals
        modalState={data.modalState}
        itineraryId={data.itineraryId}
        actions={actions}
        itemActions={itemActions}
        handleConfirmAssociation={handleConfirmAssociation}
        handleSaveOnly={handleSaveOnly}
        handleCancelAssociation={() => data.modalState.setShowAssociationModal(false)}
        isGuest={isGuest}
        isDiaryAssociable={data.isDiaryAssociable}
        onLogin={handleLogin}
        blacklistItems={data.blacklistItems}
        isFetchingBlacklist={data.isFetchingBlacklist}
        linkModalOpen={associationFlow.linkModalOpen}
        linkModalVariant={associationFlow.linkModalVariant}
        isAssociating={associationFlow.isAssociating}
        defaultDiaryName={associationFlow.defaultDiaryName}
        defaultSuitcaseName={associationFlow.defaultSuitcaseName}
        onLinkModalConfirm={associationFlow.handleLinkModalConfirm}
        onLinkModalCancel={associationFlow.handleLinkModalCancel}
        onConfirmAssociateSaved={handleConfirmAssociateSaved}
        isTemplateDraftSession={actions.isTemplateDraftSession}
        pausedDraftKind={
          data.guestSuitcase ? (data.guestSuitcase.workspace_kind ?? 'suitcase') : undefined
        }
        showToast={data.showToast}
      />

      <UnsavedChangesModal
        isOpen={data.modalState.showUnsavedChangesModal}
        message="Hai modifiche non salvate. Cosa vuoi fare?"
        confirmLabel="Salva"
        discardLabel="Annulla le modifiche"
        cancelLabel="Continua a modificare"
        isProcessing={suitcaseDocumentSave.phase === 'saving' || suitcaseDocumentSave.isSaving()}
        onSaveAndExit={handleUnsavedSaveAndExit}
        onDiscard={handleDiscardAndExit}
        onCancel={handleCancelUnsavedChanges}
      />

      <RecommendedSuitcaseModal
        isOpen={data.modalState.showRecommendedSuitcaseModal}
        onClose={() => data.modalState.setShowRecommendedSuitcaseModal(false)}
        onConfirm={actions.handleConfirmRecommendedSuitcase}
        isSubmitting={data.isMerging}
        suggestedTemplateIds={data.suggestedTemplateIds ?? []}
        globalTemplates={data.globalTemplates}
        userOwnedTemplates={data.userOwnedTemplates}
        savedSuitcases={data.savedSuitcases}
      />

      <CategorySetupConfigurationModal
        isOpen={actions.showCategorySetupModal && !!actions.pendingWorkspaceCreate}
        title={actions.pendingWorkspaceCreate?.title ?? 'Nuova Valigia'}
        isSubmitting={data.modalState.isCreatingFromConfiguration}
        onConfirm={actions.handleConfirmCategorySetup}
        onClose={actions.handleCancelCategorySetup}
      />

      {(collaborationLive.isEnabled || collaborationLive.lockBlockedMessage) && (
        <div className="px-4 md:px-6 py-2 space-y-2 border-b border-white/5 shrink-0">
          {collaborationLive.isEnabled && (
            <>
              <CollaborationLiveBar
                peers={collaborationLive.presencePeers}
                editingStatusMessage={collaborationLive.editingStatusMessage}
              />
              <CollaborationLastEditorLine
                editorName={data.activeSuitcase?.last_modified_by_name}
              />
            </>
          )}
          {collaborationLive.lockBlockedMessage && (
            <CollaborationLockBanner
              message={collaborationLive.lockBlockedMessage}
              onRetry={() => {
                data.panelState.setViewMode('editor');
                void collaborationLive.retryAcquireLock();
              }}
            />
          )}
        </div>
      )}

      <SuitcaseHeader
        viewMode={data.panelState.viewMode}
        activeSuitcase={data.activeSuitcase || null}
        isEditingTitle={data.isEditingTitle}
        tempTitle={data.tempTitle}
        titleInputRef={data.titleInputRef}
        saveStatus={data.saveStatus}
        itineraryLinkStatus={
          data.linkedSuitcaseIds === null
            ? 'unverified'
            : data.linkedSuitcaseIds.includes(data.panelState.activeTabId || '')
              ? 'linked'
              : 'unlinked'
        }
        onEditTitle={actions.startEditingTitle}
        onSaveTitle={actions.handleSaveSuitcaseTitle}
        onTitleChange={data.setTempTitle}
        onClose={actions.handleClose}
        onDelete={() => data.modalState.setSuitcaseToDelete(data.panelState.activeTabId)}
        onUnlink={() =>
          data.panelState.activeTabId &&
          data.modalState.setSuitcaseToUnlink(data.panelState.activeTabId)
        }
        onCreateSuitcase={actions.handleCreateNew}
        onCreateTemplate={actions.handleCreateTemplate}
        onOpenRecommendedSuitcase={actions.handleOpenRecommendedSuitcase}
        showRecommendedSuitcase={
          !isGuest && !!data.itineraryId && (data.itineraryCityTypes?.length ?? 0) > 0
        }
        isDiaryAssociable={data.isDiaryAssociable}
        isAssociable={data.activeSuitcase ? isAssociableSuitcase(data.activeSuitcase) : false}
        onLink={() =>
          data.panelState.activeTabId && actions.handleLinkExisting(data.panelState.activeTabId)
        }
        onBackToSelector={handleBackToSelector}
        performUndo={performUndo}
        performRedo={performRedo}
        canUndo={canUndo}
        canRedo={canRedo}
        isGuest={isGuest}
        onGuestSaveAction={handleLogin}
        onSave={() => {
          const originId = data.activeSuitcase?.id ?? null;
          if (suitcaseDocumentSave.isSuitcaseNeverSaved()) {
            setSuitcaseSaveAsOpen(true);
            return;
          }
          if (!originId) return;
          void (async () => {
            let savedId: string | null = null;
            try {
              savedId = await suitcaseDocumentSave.save();
            } catch (error: unknown) {
              console.error('[SuitcaseFloatingPanelBody] Salvataggio esplicito:', error);
              if (!mountedRef.current) return;
              data.showToast(
                'Salvataggio non riuscito',
                'Le modifiche non sono state salvate. Riprova.',
                'destructive',
              );
              return;
            }
            if (!savedId || savedId !== originId) {
              if (!mountedRef.current) return;
              data.showToast(
                'Salvataggio non riuscito',
                'Le modifiche non sono state salvate. Riprova.',
                'destructive',
              );
              return;
            }
            let settled: SettledPhaseRead;
            try {
              settled = await readSettledPhase(
                () => committedPhaseRef.current,
                () => suitcaseDocumentSave.isSaving(),
                () => suitcaseDocumentSave.awaitInFlight(),
                () => activeSuitcaseIdRef.current === originId,
              );
            } catch (error: unknown) {
              console.error('[SuitcaseFloatingPanelBody] Fase dopo il salvataggio:', error);
              if (!mountedRef.current) return;
              data.showToast(
                'Salvataggio non confermato',
                'La fase non è confermata. Non è stata avviata un’altra scrittura.',
                'destructive',
              );
              return;
            }
            if (!mountedRef.current) return;
            if (activeSuitcaseIdRef.current !== originId) {
              data.showToast(
                'Documento cambiato',
                'La sessione aperta non è più quella del salvataggio. Il documento resta aperto.',
                'destructive',
              );
              return;
            }
            if (!persistedWriteSettled(settled, savedId)) {
              data.showToast(
                settled.status === 'confirmed'
                  ? 'Salvataggio non completato'
                  : 'Salvataggio non confermato',
                settled.status === 'confirmed'
                  ? 'Le modifiche non risultano salvate. Riprova.'
                  : 'La fase non è confermata. Non è stata avviata un’altra scrittura.',
                'destructive',
              );
            }
          })();
        }}
        onSaveAs={() => setSuitcaseSaveAsOpen(true)}
        onAutosaveToggle={suitcaseDocumentSave.setAutosaveEnabled}
        savePhase={suitcaseDocumentSave.phase}
        lastSavedAt={suitcaseDocumentSave.lastSavedAt}
        lastSaveError={suitcaseDocumentSave.lastError}
        autosaveEnabled={suitcaseDocumentSave.autosaveEnabled}
        canUseAutosave={suitcaseDocumentSave.canUseAutosave}
        onOpenAiModal={() => setAiModalOpen(true)}
        onOpenBlacklist={editorLogic.onOpenBlacklist}
        blacklistCount={data.blacklistCount}
        isSeedingAi={data.isSeedingAi}
        isBlacklistFlashing={data.isBlacklistFlashing}
        checkedCount={composition.checkedCount}
        totalCount={composition.totalCount}
        progressPerc={composition.progressPerc}
        panelViewMode={data.panelState.viewMode === 'viewer' ? 'viewer' : 'editor'}
        canToggleViewMode={!!data.activeSuitcase && !activeSuitcaseIsTdTemplate && canModifyContent}
        onSetViewMode={(mode) => data.panelState.setViewMode(mode)}
        showShareButton={
          !!activeResourceKind &&
          (activeResourcePermission?.capabilities.canManageCollaboration ?? false)
        }
        onShare={
          data.activeSuitcase && activeResourceKind
            ? () => {
                const suitcase = data.activeSuitcase;
                if (!suitcase) return;
                openCollaborationShare({
                  kind: activeResourceKind,
                  resourceId: suitcase.id,
                  resourceTitle: suitcase.title,
                });
              }
            : undefined
        }
        canDeleteResource={
          !!data.activeSuitcase &&
          !activeSuitcaseIsTdTemplate &&
          (isGuest ||
            (collaborationCheckApplies &&
              !isResourcePermissionLoading &&
              activeResourcePermission?.capabilities.canDeleteResource === true))
        }
        canUseTemplateAction={
          !!data.activeSuitcase &&
          activeSuitcaseIsTdTemplate &&
          data.panelState.viewMode === 'viewer'
        }
        onUseTemplate={(() => {
          const suitcase = data.activeSuitcase;
          if (!suitcase || !activeSuitcaseIsTdTemplate) return undefined;
          const templateId = suitcase.id;
          return () => actions.handleUseTemplate(templateId);
        })()}
      />
      {suitcaseSaveAsOpen && data.activeSuitcase && (
        <SaveAsModal
          isOpen={suitcaseSaveAsOpen}
          onClose={() => {
            saveAsCancelRef.current += 1;
            pendingExitAfterSaveRef.current = false;
            savedAssociationRef.current = null;
            setSuitcaseSaveAsOpen(false);
            setPendingExitAfterSave(false);
          }}
          onConfirm={async (payload: SaveAsConfirmPayload) => {
            if (saveAsConfirmRef.current) return;
            saveAsConfirmRef.current = true;
            const cancelGeneration = saveAsCancelRef.current;
            const saveAsCancelled = () => saveAsCancelRef.current !== cancelGeneration;
            const originId = data.activeSuitcase?.id ?? null;
            if (!originId) {
              saveAsConfirmRef.current = false;
              return;
            }
            try {
              const isFirst = suitcaseDocumentSave.isSuitcaseNeverSaved();
              const previousSave = savedAssociationRef.current;
              const sessionMatches =
                previousSave !== null &&
                (activeSuitcaseIdRef.current === previousSave.originId ||
                  activeSuitcaseIdRef.current === previousSave.savedId);
              const publishedPhase = committedPhaseRef.current;
              const contentStillMatchesSave =
                !suitcaseDocumentSave.isSaving() && publishedPhase === 'synced';
              const reuseSave = Boolean(
                previousSave &&
                  sessionMatches &&
                  previousSave.name === payload.name &&
                  contentStillMatchesSave,
              );
              let savedId: string | null = previousSave && reuseSave ? previousSave.savedId : null;
              if (
                previousSave &&
                previousSave.name === payload.name &&
                sessionMatches &&
                !reuseSave
              ) {
                if (!mountedRef.current) return;
                data.showToast(
                  'Salvataggio non riutilizzato',
                  suitcaseDocumentSave.isSaving() || publishedPhase === 'saving'
                    ? 'Una scrittura è ancora da confermare. Il salvataggio precedente non è stato ripetuto e il dialogo resta aperto.'
                    : 'Il documento è cambiato dopo il salvataggio precedente. Non è stata creata un’altra copia e il dialogo resta aperto.',
                  'destructive',
                );
                return;
              }
              if (!reuseSave) {
                try {
                  savedId = isFirst
                    ? await suitcaseDocumentSave.save({ name: payload.name })
                    : await suitcaseDocumentSave.saveAs(payload.name);
                } catch (error: unknown) {
                  console.error('[SuitcaseFloatingPanelBody] Save As:', error);
                  if (!mountedRef.current || saveAsCancelled()) return;
                  data.showToast(
                    'Salvataggio non confermato',
                    isFirst
                      ? 'Il salvataggio non è stato confermato. Se la scrittura era già partita, il documento può esistere comunque. Il dialogo resta aperto.'
                      : 'La copia non è stata confermata su questo documento. Se la scrittura era già partita, la copia può esistere comunque. Il dialogo resta aperto.',
                    'destructive',
                  );
                  return;
                }
              }
              if (saveAsCancelled()) return;
              if (savedId) {
                savedAssociationRef.current = { originId, savedId, name: payload.name };
              }
              let phase: SettledPhaseRead = { status: 'unconfirmed' };
              if (savedId) {
                try {
                  phase = await readSettledPhase(
                    () => committedPhaseRef.current,
                    () => suitcaseDocumentSave.isSaving(),
                    () => suitcaseDocumentSave.awaitInFlight(),
                    () => {
                      const sessionId = activeSuitcaseIdRef.current;
                      return sessionId === originId || sessionId === savedId;
                    },
                  );
                } catch (error: unknown) {
                  console.error('[SuitcaseFloatingPanelBody] Fase dopo Save As:', error);
                  if (!mountedRef.current || saveAsCancelled()) return;
                  data.showToast(
                    'Salvataggio non confermato',
                    'La fase non è confermata. Il dialogo resta aperto e il salvataggio non è stato ripetuto.',
                    'destructive',
                  );
                  return;
                }
              }
              if (!mountedRef.current || saveAsCancelled()) return;
              if (!savedId || !persistedWriteSettled(phase, savedId)) {
                const phaseConfirmed = phase.status === 'confirmed';
                data.showToast(
                  savedId && phaseConfirmed
                    ? 'Salvataggio non completato'
                    : 'Salvataggio non confermato',
                  savedId
                    ? phaseConfirmed
                      ? 'Restano modifiche non salvate. Il dialogo resta aperto e il salvataggio non è stato ripetuto.'
                      : 'La fase non è confermata. Il dialogo resta aperto e il salvataggio non è stato ripetuto.'
                    : isFirst
                      ? 'Il salvataggio non è stato confermato. Se la scrittura era già partita, il documento può esistere comunque. Il dialogo resta aperto.'
                      : 'La copia non è stata confermata su questo documento. Se la scrittura era già partita, la copia può esistere comunque. Il dialogo resta aperto.',
                  'destructive',
                );
                return;
              }
              const sessionNow = activeSuitcaseIdRef.current;
              if (sessionNow !== originId && sessionNow !== savedId) {
                if (!mountedRef.current) return;
                data.showToast(
                  'Documento cambiato',
                  'La sessione aperta è cambiata. L’associazione al diario non è stata eseguita e il dialogo resta aperto.',
                  'destructive',
                );
                return;
              }
              savedAssociationRef.current = { originId, savedId, name: payload.name };
              if (payload.viaggio && data.currentUser?.id) {
                try {
                  await applyViaggioAssociationToSuitcase({
                    suitcaseId: savedId,
                    userId: data.currentUser.id,
                    viaggioOptions: payload.viaggio,
                    title: payload.name,
                  });
                  if (!mountedRef.current || saveAsCancelled()) return;
                } catch (linkErr) {
                  console.error('[SuitcaseFloatingPanelBody] viaggio link after save-as:', linkErr);
                  if (!mountedRef.current || saveAsCancelled()) return;
                  data.showToast(
                    'Valigia salvata',
                    'Il salvataggio è riuscito, ma l’associazione al diario non è andata a buon fine. Il dialogo resta aperto: puoi riprovare l’associazione senza salvare di nuovo.',
                    'destructive',
                  );
                  return;
                }
              }
              const sessionAfterLink = activeSuitcaseIdRef.current;
              if (sessionAfterLink !== originId && sessionAfterLink !== savedId) {
                if (!mountedRef.current) return;
                data.showToast(
                  'Documento cambiato',
                  'La sessione aperta è cambiata durante l’associazione. Il dialogo e il pannello restano come sono.',
                  'destructive',
                );
                return;
              }
              if (!mountedRef.current || saveAsCancelled()) return;
              savedAssociationRef.current = null;
              setSuitcaseSaveAsOpen(false);
              if (pendingExitAfterSaveRef.current) {
                pendingExitAfterSaveRef.current = false;
                setPendingExitAfterSave(false);
                forceClose();
              }
            } finally {
              saveAsConfirmRef.current = false;
            }
          }}
          currentName={data.activeSuitcase.title}
          showViaggioAssociation={!isGuest}
          userId={data.currentUser?.id}
          resourceLabel="valigia"
        />
      )}
      <div className="flex flex-1 flex-col min-h-0 overflow-x-visible overflow-y-hidden bg-slate-900">
        <div className="flex flex-1 flex-col min-h-0 overflow-x-visible overflow-y-hidden p-0">
          {data.isLoadingUser && data.panelState.viewMode === 'selector' && (
            <div className="text-center text-slate-400 py-12">Caricamento valigie...</div>
          )}
          {data.panelState.viewMode === 'selector' && !data.isLoadingUser && (
            <SuitcaseDashboard
              {...data}
              tripSuitcases={data.tripSuitcases}
              savedSuitcases={data.savedSuitcases}
              allSuitcases={[...data.globalTemplates, ...data.userSuitcases]}
              linkedSuitcaseIds={data.linkedSuitcaseIds}
              activeTabId={data.panelState.activeTabId}
              hoveredItemId={data.panelState.hoveredItemId}
              onLinkSuitcase={actions.handleLinkExisting}
              onViewSuitcase={(id) => {
                data.panelState.setHoveredItemId(id);
                openSuitcaseWithPermission(id, 'viewer');
              }}
              onOpenSuitcase={(id) => {
                const entity =
                  data.userSuitcases.find((s) => s.id === id) ??
                  data.globalTemplates.find((s) => s.id === id);
                data.panelState.setHoveredItemId(id);
                if (entity && isTdTemplate(entity)) {
                  openSuitcaseWithPermission(id, 'viewer');
                  return;
                }
                openSuitcaseWithPermission(id, 'editor');
              }}
              onUnlinkSuitcase={(id) => data.modalState.setSuitcaseToUnlink(id)}
              onDeleteSuitcase={(id) => data.modalState.setSuitcaseToDelete(id)}
              onHover={data.panelState.setHoveredItemId}
              onTogglePreference={data.togglePreference}
              onUseTemplate={(id) => actions.handleUseTemplate(id)}
              templatePreviewOverlays={data.templatePreviewOverlays}
              onTemplatePreviewOverlayChange={data.updateTemplatePreviewOverlay}
              onDuplicateEntity={(id) => {
                const entity =
                  data.userSuitcases.find((s) => s.id === id) ??
                  data.globalTemplates.find((s) => s.id === id) ??
                  data.savedSuitcases.find((s) => s.id === id) ??
                  data.tripSuitcases.find((s) => s.id === id);
                const isTemplate = !!entity && (isTdTemplate(entity) || isUserTemplate(entity));
                data.modalState.setEntityToDuplicate({
                  id,
                  kind: isTemplate ? 'template' : 'suitcase',
                  title:
                    entity?.title?.replace(/^Template\s+/i, '') ||
                    (isTemplate ? 'Template' : 'Valigia'),
                });
              }}
              onRequestAssociate={(id) => data.modalState.setSuitcaseToAssociate(id)}
              onCreateSuitcase={actions.handleCreateNew}
              onCreateTemplate={actions.handleCreateTemplate}
              onOpenRecommendedSuitcase={actions.handleOpenRecommendedSuitcase}
              showRecommendedSuitcase={
                !isGuest && !!data.itineraryId && (data.itineraryCityTypes?.length ?? 0) > 0
              }
              onSaveAsTemplate={actions.handleSaveAsTemplate}
              onAddCategory={actions.handleAddCategoryFromPreview}
              onDeleteCategory={(suitcaseId, category) => {
                const suitcase =
                  data.userSuitcases.find((s) => s.id === suitcaseId) ??
                  data.savedSuitcases.find((s) => s.id === suitcaseId) ??
                  data.tripSuitcases.find((s) => s.id === suitcaseId);
                if (!suitcase) return;
                const itemCount =
                  suitcase.suitcase_items?.filter((item) => item.category === category.name)
                    .length ?? 0;
                data.modalState.setCategoryToDelete({
                  id: category.id,
                  name: category.name,
                  source: category.source === 'user' ? 'user' : 'system',
                  itemCount,
                  suitcaseId,
                });
              }}
              onSaveTitle={async (id, title) => {
                try {
                  await data.mutations.updateSuitcase(id, { title: title.trim() });
                } catch (error: unknown) {
                  console.error('[SuitcaseFloatingPanelBody] Salvataggio titolo:', error);
                  data.showToast(
                    'Titolo non salvato',
                    'Non è stato possibile salvare il titolo. Riprova.',
                    'destructive',
                  );
                  return;
                }
                try {
                  assertUserSuitcasesReady(await data.fetchUserSuitcases());
                } catch (error: unknown) {
                  console.error(
                    '[SuitcaseFloatingPanelBody] Aggiornamento elenco dopo titolo:',
                    error,
                  );
                  data.showToast(
                    'Elenco non aggiornato',
                    'Il titolo è stato salvato, ma l’elenco non si è aggiornato.',
                    'destructive',
                  );
                  return;
                }
                data.showToast(
                  SUITCASE_MODIFIED_TOAST.message,
                  SUITCASE_MODIFIED_TOAST.description,
                  'success',
                );
              }}
              onUpdateSuitcaseLocal={data.handleUpdateSuitcaseLocal}
              sourceTab={data.panelState.sourceTab}
              setSourceTab={data.panelState.setSourceTab}
              itemMap={data.affiliateMaps.items}
              categoryMap={data.affiliateMaps.categories}
              globalMap={data.affiliateMaps.global}
              placeholders={data.affiliateMaps.placeholders}
              overrides={data.affiliateMaps.overrides}
              isLoadingAffiliateTriggers={data.isLoadingAffiliateTriggers}
              hasActiveDiary={!!data.itineraryId}
              isDiaryAssociable={data.isDiaryAssociable}
              onLinkBuild={handleLinkBuild}
              toast={data.toast}
              guestSuitcase={data.guestSuitcase}
              onContinueGuestSuitcase={actions.handleContinueGuestWorkspace}
              isLoadingGlobalTemplates={data.isLoadingGlobalTemplates}
              globalTemplatesFetchError={data.globalTemplatesFetchError}
              isGuest={isGuest}
              onLogin={handleLogin}
            />
          )}
          {(() => {
            const suitcase = data.activeSuitcase;
            if (
              (data.panelState.viewMode !== 'editor' && data.panelState.viewMode !== 'viewer') ||
              !suitcase
            ) {
              return null;
            }
            const suitcaseId = suitcase.id;
            return (
              <SuitcaseEditorView
                suitcase={suitcase}
                saveBadge={
                  data.panelState.viewMode === 'editor' &&
                  !isGuest &&
                  !activeSuitcaseIsTdTemplate &&
                  !isUserTemplate(suitcase) &&
                  !isDraftWorkspaceId(suitcaseId) &&
                  canModifyActiveSuitcase &&
                  !collaborationReadOnly
                    ? {
                        documentId: suitcaseId,
                        phase: suitcaseDocumentSave.phase,
                        lastSavedAt: suitcaseDocumentSave.lastSavedAt,
                        lastError: suitcaseDocumentSave.lastError,
                      }
                    : undefined
                }
                readOnly={
                  data.panelState.viewMode === 'viewer' ||
                  activeSuitcaseIsTdTemplate ||
                  !canModifyActiveSuitcase ||
                  collaborationReadOnly
                }
                categorySetupOverlay={
                  activeSuitcaseIsTdTemplate ? data.templatePreviewOverlays[suitcaseId] : undefined
                }
                onCategorySetupOverlayChange={
                  activeSuitcaseIsTdTemplate
                    ? (updater) => data.updateTemplatePreviewOverlay(suitcaseId, updater)
                    : undefined
                }
                {...editorLogic}
                onUpdateSuitcase={async (updates) => {
                  let appliedLocally = false;
                  try {
                    data.handleUpdateSuitcaseLocal(suitcaseId, updates);
                    appliedLocally = true;
                    if (!isDraftWorkspaceId(suitcaseId)) {
                      suitcaseDocumentSave.notifyLocalMutation();
                    }
                  } catch (error: unknown) {
                    console.error(
                      '[SuitcaseFloatingPanelBody] Aggiornamento locale della valigia non riuscito:',
                      error,
                    );
                    data.showToast(
                      appliedLocally ? 'Modifica applicata in locale' : 'Modifica non applicata',
                      appliedLocally
                        ? 'La modifica è nella valigia, ma il salvataggio differito non è stato registrato. Non è stata ripetuta.'
                        : 'La modifica non è stata applicata alla valigia. Riprova.',
                      'destructive',
                    );
                  }
                }}
                onUpdateSuitcaseLocal={data.handleUpdateSuitcaseLocal}
                onSeedAi={data.handleSeedAi}
                isSeedingAi={data.isSeedingAi}
                aiSuggestions={data.aiSuggestions}
                onAcceptAiSuggestion={handleAcceptAiSuggestion}
                onRejectAiSuggestion={handleRejectAiSuggestion}
                onShowMoreAi={data.handleShowMoreAi}
                hasMoreAi={data.hasMoreAi}
                aiQuotaFeedback={data.aiQuotaFeedback}
                exhaustedCategories={data.exhaustedCategories}
                itemMap={data.affiliateMaps.items}
                categoryMap={data.affiliateMaps.categories}
                globalMap={data.affiliateMaps.global}
                placeholders={data.affiliateMaps.placeholders}
                overrides={data.affiliateMaps.overrides}
                onLinkBuild={handleLinkBuild}
                onLinkBuildSearch={handleLinkBuildSearch}
                highlightItemId={data.panelState.highlightItemId}
                selectedItemName={data.panelState.selectedItemName}
                autoOpenNewCategory={data.panelState.autoOpenNewCategory}
                hiddenCategories={hiddenCategories}
                onActivateOptionalCategory={handleActivateOptionalCategory}
                showToast={data.showToast}
                toast={data.toast}
                blacklistCount={data.blacklistCount}
                isBlacklistFlashing={data.isBlacklistFlashing}
                isAddingNewCategory={data.panelState.isAddingNewCategory}
                setIsAddingNewCategory={data.panelState.setIsAddingNewCategory}
                showGuestWarning={
                  isGuest && !!data.activeSuitcase?.id && isDraftWorkspaceId(data.activeSuitcase.id)
                }
                panelViewMode={data.panelState.viewMode === 'viewer' ? 'viewer' : 'editor'}
                onSetViewMode={(mode) => data.panelState.setViewMode(mode)}
                onUseTemplate={
                  activeSuitcaseIsTdTemplate
                    ? () => actions.handleUseTemplate(suitcaseId)
                    : undefined
                }
                aiModalOpen={aiModalOpen}
                onAiModalOpenChange={setAiModalOpen}
              />
            );
          })()}
        </div>
      </div>
    </>
  );
};
