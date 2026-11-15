import { type FC, useRef } from 'react';
import { DeleteConfirmationModal } from '@/components/common/DeleteConfirmationModal';
import type { SuitcaseRejection } from '@/types/suitcase';
import type { LinkModalVariant } from '@/utils/suitcaseAssociation';
import { AssociationConfirmationModal } from '../../suitcase/AssociationConfirmationModal';
import { BlacklistModal } from '../../suitcase/BlacklistModal';
import { ItemDeleteConfirmationModal } from '../../suitcase/ItemDeleteConfirmationModal';
import { LinkSuitcaseModal } from '../../suitcase/LinkSuitcaseModal';
import type { useFloatingPanelModals } from '../hooks/useFloatingPanelModals';
import type { useSuitcaseActions } from '../hooks/useSuitcaseActions';
import type { useSuitcaseItemActions } from '../hooks/useSuitcaseItemActions';

interface ModalsProps {
  modalState: ReturnType<typeof useFloatingPanelModals>;
  itineraryId: string | null;
  actions: ReturnType<typeof useSuitcaseActions>;
  itemActions: ReturnType<typeof useSuitcaseItemActions>;
  handleConfirmAssociation: () => Promise<void>;
  handleSaveOnly: () => Promise<void>;
  handleCancelAssociation: () => void;
  isGuest?: boolean;
  isDiaryAssociable?: boolean;
  onLogin?: () => void;
  blacklistItems?: SuitcaseRejection[];
  isFetchingBlacklist?: boolean;
  linkModalOpen?: boolean;
  linkModalVariant?: LinkModalVariant;
  isAssociating?: boolean;
  defaultDiaryName?: string;
  defaultSuitcaseName?: string;
  onLinkModalConfirm?: (values: { diaryName?: string; suitcaseName?: string }) => void;
  onLinkModalCancel?: () => void;
  isTemplateDraftSession?: boolean;
  pausedDraftKind?: 'suitcase' | 'user_template';
  onConfirmAssociateSaved?: () => void | Promise<void>;
  showToast?: (message: string, description?: string, variant?: 'destructive') => void;
}

export const SuitcaseModals: FC<ModalsProps> = ({
  modalState,
  itineraryId,
  actions,
  itemActions,
  handleConfirmAssociation,
  handleSaveOnly,
  handleCancelAssociation,
  isGuest,
  isDiaryAssociable,
  onLogin,
  blacklistItems = [],
  isFetchingBlacklist = false,
  linkModalOpen = false,
  linkModalVariant = 'both',
  isAssociating = false,
  defaultDiaryName = '',
  defaultSuitcaseName = '',
  onLinkModalConfirm,
  onLinkModalCancel,
  isTemplateDraftSession = false,
  pausedDraftKind,
  onConfirmAssociateSaved,
  showToast,
}) => {
  const storedDraftIsTemplate = isTemplateDraftSession || pausedDraftKind === 'user_template';
  const duplicateInFlightRef = useRef(false);

  return (
    <>
      <DeleteConfirmationModal
        isOpen={modalState.suitcaseToAssociate !== null}
        title="Associare al Diario?"
        message={
          'La valigia verrà spostata nella sezione Diario.\n\n' +
          'Se desideri riutilizzarla in futuro, è consigliabile duplicarla o trasformarla in un Template.'
        }
        confirmLabel="Associa"
        cancelLabel="Annulla"
        variant="info"
        isDeleting={isAssociating}
        loadingLabel="Associazione..."
        onConfirm={() => {
          if (!onConfirmAssociateSaved) return;
          void Promise.resolve(onConfirmAssociateSaved()).catch((error: unknown) => {
            console.error('[SuitcaseModals] Associazione non riuscita:', error);
            showToast?.(
              'Associazione non riuscita',
              'Non è stato possibile associare la valigia. Riprova.',
              'destructive',
            );
          });
        }}
        onClose={() => {
          if (isAssociating) return;
          modalState.setSuitcaseToAssociate(null);
        }}
      />

      <DeleteConfirmationModal
        isOpen={modalState.showDraftOverwriteModal}
        title={`Sostituire ${storedDraftIsTemplate ? 'il template' : 'la valigia'} in pausa?`}
        message={
          storedDraftIsTemplate
            ? 'Hai già un template in pausa.\n\nVuoi eliminarlo e crearne uno nuovo?'
            : 'Hai già una valigia in pausa.\n\nVuoi eliminarla e crearne una nuova?'
        }
        confirmLabel="Sostituisci"
        variant="warning"
        onConfirm={actions.handleConfirmDraftOverwrite}
        onClose={() => {
          modalState.setShowDraftOverwriteModal(false);
          modalState.setDraftOverwriteIntent(null);
          modalState.setPendingMergeSources(null);
        }}
      />

      <DeleteConfirmationModal
        isOpen={modalState.suitcaseToDelete !== null || modalState.suitcaseToUnlink !== null}
        title={modalState.suitcaseToUnlink ? 'Scollega dal diario?' : 'Elimina Definitivamente'}
        message={
          modalState.suitcaseToUnlink
            ? 'Sei sicuro di voler scollegare questa valigia dal diario di viaggio? Rimarrà comunque tra le tue valigie salvate.'
            : 'Sei sicuro di voler eliminare questa valigia? Verrà rimossa dal tuo profilo e non potrai più recuperarla.'
        }
        confirmLabel={modalState.suitcaseToUnlink ? 'Scollega' : 'Elimina'}
        variant={modalState.suitcaseToUnlink ? 'warning' : 'danger'}
        onConfirm={
          modalState.suitcaseToUnlink
            ? actions.confirmUnlinkSuitcase
            : actions.confirmDeleteSuitcase
        }
        onClose={() => {
          modalState.setSuitcaseToDelete(null);
          modalState.setSuitcaseToUnlink(null);
        }}
        isDeleting={modalState.isDeleting}
      />

      <DeleteConfirmationModal
        isOpen={modalState.entityToDuplicate !== null}
        title={
          modalState.entityToDuplicate?.kind === 'template'
            ? 'Duplicare il template?'
            : 'Duplicare la valigia?'
        }
        message={
          modalState.entityToDuplicate?.kind === 'template'
            ? `Vuoi creare una copia del template «${modalState.entityToDuplicate.title}»?\n\nLa copia sarà disponibile tra i tuoi template personali.`
            : `Vuoi creare una copia della valigia «${modalState.entityToDuplicate?.title ?? ''}»?\n\nLa copia sarà disponibile tra le tue valigie salvate.`
        }
        confirmLabel="OK"
        cancelLabel="Annulla"
        variant="info"
        loadingLabel="Duplicazione..."
        isDeleting={modalState.isDuplicating}
        onConfirm={() => {
          const target = modalState.entityToDuplicate;
          if (!target || modalState.isDuplicating || duplicateInFlightRef.current) return;
          duplicateInFlightRef.current = true;
          modalState.setIsDuplicating(true);
          void (async () => {
            let duplicated = false;
            try {
              duplicated = (await actions.handleDuplicateEntity(target.id)) === 'duplicated';
            } catch (error) {
              console.error('Error duplicating entity:', error);
            } finally {
              duplicateInFlightRef.current = false;
              modalState.setIsDuplicating(false);
            }
            if (duplicated) {
              modalState.setEntityToDuplicate(null);
            }
          })();
        }}
        onClose={() => {
          if (modalState.isDuplicating || duplicateInFlightRef.current) return;
          modalState.setEntityToDuplicate(null);
        }}
      />

      <ItemDeleteConfirmationModal
        isOpen={modalState.itemToDelete !== null}
        itemName={modalState.itemToDelete?.name || ''}
        category={modalState.itemToDelete?.category || ''}
        isAiSuggestion={modalState.itemToDelete?.is_ai_suggestion ?? undefined}
        onClose={() => modalState.setItemToDelete(null)}
        onConfirm={async () => {
          if (!modalState.itemToDelete) return;
          try {
            await itemActions.handleDeleteItemConfirmed(modalState.itemToDelete);
            modalState.setItemToDelete(null);
          } catch (error: unknown) {
            console.error('[SuitcaseModals] Eliminazione oggetto:', error);
            showToast?.(
              'Eliminazione non riuscita',
              'Non è stato possibile eliminare l’oggetto. Riprova.',
              'destructive',
            );
          }
        }}
      />

      <DeleteConfirmationModal
        isOpen={modalState.categoryToDelete !== null}
        title="Eliminare categoria?"
        message={
          modalState.categoryToDelete
            ? modalState.categoryToDelete.itemCount > 0
              ? `Categoria: ${modalState.categoryToDelete.name}\n\nVerranno eliminati anche ${modalState.categoryToDelete.itemCount} oggett${modalState.categoryToDelete.itemCount === 1 ? 'o' : 'i'} contenuti nella categoria.\n\nL'operazione è definitiva.`
              : `Categoria: ${modalState.categoryToDelete.name}\n\nLa categoria verrà rimossa definitivamente.\n\nNon sono presenti oggetti.`
            : ''
        }
        confirmLabel="Elimina"
        variant="danger"
        isDeleting={modalState.isDeleting}
        onConfirm={async () => {
          if (!modalState.categoryToDelete) return;
          modalState.setIsDeleting(true);
          try {
            await itemActions.handleDeleteCategoryConfirmed(modalState.categoryToDelete);
            modalState.setCategoryToDelete(null);
          } catch (error: unknown) {
            console.error('[SuitcaseModals] Eliminazione categoria:', error);
            // handleDeleteCategoryConfirmed mostra già lo stesso toast e poi rilancia.
          } finally {
            modalState.setIsDeleting(false);
          }
        }}
        onClose={() => {
          if (modalState.isDeleting) return;
          modalState.setCategoryToDelete(null);
        }}
      />

      <LinkSuitcaseModal
        isOpen={linkModalOpen}
        variant={linkModalVariant}
        defaultDiaryName={defaultDiaryName}
        defaultSuitcaseName={defaultSuitcaseName}
        isSubmitting={isAssociating}
        onConfirm={(values) => {
          if (!onLinkModalConfirm) return;
          void Promise.resolve(onLinkModalConfirm(values)).catch((error: unknown) => {
            console.error('[SuitcaseModals] Conferma collegamento:', error);
            showToast?.(
              'Associazione non riuscita',
              'Non è stato possibile completare il collegamento. Riprova.',
              'destructive',
            );
          });
        }}
        onCancel={() => onLinkModalCancel?.()}
      />

      <AssociationConfirmationModal
        isOpen={modalState.showAssociationModal}
        title={
          isTemplateDraftSession
            ? 'Salva il template?'
            : itineraryId
              ? 'Associa al viaggio?'
              : 'Salva la valigia?'
        }
        message={
          isTemplateDraftSession
            ? 'Hai creato un nuovo template. Vuoi salvarlo tra i tuoi template personali?'
            : itineraryId
              ? 'Hai creato una nuova valigia. Vuoi associarla al diario di viaggio attualmente aperto?'
              : 'Hai creato una nuova valigia. Vuoi salvarla tra i tuoi elementi personali?'
        }
        hasActiveTrip={!!itineraryId}
        isTemplateDraft={isTemplateDraftSession}
        isLinking={isAssociating}
        onConfirm={handleConfirmAssociation}
        onClose={handleSaveOnly}
        onCancel={handleCancelAssociation}
        onDiscard={() => {
          void (async () => {
            try {
              const discarded = await actions.handleDiscardSuitcase();
              if (discarded) modalState.setShowAssociationModal(false);
            } catch (error: unknown) {
              console.error('[SuitcaseModals] Abbandono bozza:', error);
              showToast?.(
                'Bozza non abbandonata',
                'Non è stato possibile abbandonare la bozza. Riprova.',
                'destructive',
              );
            }
          })();
        }}
        isGuest={isGuest}
        isDiaryAssociable={isDiaryAssociable}
        onLogin={onLogin}
      />

      <BlacklistModal
        isOpen={modalState.showBlacklistModal}
        onClose={() => modalState.setShowBlacklistModal(false)}
        items={blacklistItems}
        isFetching={isFetchingBlacklist}
        onRestore={itemActions.handleRestoreFromBlacklist}
        onRemove={itemActions.handleRemoveFromBlacklist}
      />
    </>
  );
};
