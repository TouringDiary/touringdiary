import { Check, Trophy } from 'lucide-react';
import type React from 'react';
import { createPortal } from 'react-dom';
import { RewardsFreezeNotice } from '@/components/gamification/RewardsFreezeNotice';
import { CloseButton } from '@/components/ui/controls/CloseButton';
import { Z_MODAL, Z_OVERLAY } from '@/constants/zIndex';
import { FOUNDATION_STYLE_KEYS } from '@/data/system/foundationSettingsCatalog';
import { useMobileDetect } from '@/hooks/ui/useMobileDetect';
import { useAreRewardsEnabled } from '@/hooks/useAreRewardsEnabled';
import { useFoundationStyles } from '@/hooks/useFoundationStyles';
import { useGlobalModalEscape } from '@/hooks/useGlobalModalEscape';
import type { SaveUserDraftViaggioOptions } from '@/types/resourceAssociation';
import { useSystemMessage } from '../../../hooks/useSystemMessage';
import type { Itinerary, ItineraryItem } from '../../../types/index';
import { AddToItineraryModal } from '../../modals/AddToItineraryModal';
import { ConfirmClearModal } from '../../modals/ConfirmClearModal';
import { DateChangeWarningModal } from '../../modals/DateChangeWarningModal';
import { DateShiftConfirmModal } from '../../modals/DateShiftConfirmModal';
import { MobileMoveModal } from '../../modals/MobileMoveModal';
import { type SaveAsConfirmPayload, SaveAsModal } from '../../modals/SaveAsModal';

interface DiaryModalsProps {
  state: {
    itemToMove: ItineraryItem | null;
    saveAsModalOpen: boolean;
    clearModalOpen: boolean;
    warningModal: {
      isOpen: boolean;
      type: 'startDate' | 'endDate';
      value: string;
      lostCount: number;
    } | null;
    shiftModal: {
      isOpen: boolean;
      oldStartDate: string;
      oldEndDate: string;
      newStartDate: string;
      newEndDate: string;
    } | null;
    memoTargetItem: ItineraryItem | null;
    toastMessage: { title: string; xp: number } | null;
  };
  setters: {
    setItemToMove: (item: ItineraryItem | null) => void;
    setSaveAsModalOpen: (v: boolean) => void;
    setClearModalOpen: (v: boolean) => void;
    setWarningModal: (val: DiaryModalsProps['state']['warningModal']) => void;
    setShiftModal: (val: DiaryModalsProps['state']['shiftModal']) => void;
    setItinerary: React.Dispatch<React.SetStateAction<Itinerary>>;
    setToastMessage: (msg: { title: string; xp: number } | null) => void;
    setMemoTargetItem: (item: ItineraryItem | null) => void;
  };
  actions: {
    saveProject: (
      name?: string,
      isSaveAs?: boolean,
      viaggioOptions?: SaveUserDraftViaggioOptions,
    ) => Promise<string | null>;
    clearItinerary: () => void;
    confirmDateChange: () => void;
    confirmDateShift: () => void;
    handleConfirmAddMemo: (day: number, time: string) => void;
    handleGuardedDrop: (dayIndex: number, data: string, targetTime?: string) => void;
    /** Rimozione guida/TO/servizio dal Diario (passa da undo stack). */
    removeItem: (id: string) => void;
  };
  itinerary: Itinerary;
  days: Date[];
  userId?: string | null;
  isGuest?: boolean;
}

export const DiaryModals: React.FC<DiaryModalsProps> = ({
  state,
  setters,
  actions,
  itinerary,
  days,
  userId,
  isGuest = false,
}) => {
  const { getText: getSuccessMsg } = useSystemMessage('toast_save_success');
  const rewardsEnabled = useAreRewardsEnabled();

  const isMobile = useMobileDetect();
  const overlayShell = useFoundationStyles(FOUNDATION_STYLE_KEYS.modalOverlay);
  const containerShell = useFoundationStyles(FOUNDATION_STYLE_KEYS.modalContainer);
  const bodyShell = useFoundationStyles(FOUNDATION_STYLE_KEYS.modalBody);
  const closeOffsetShell = useFoundationStyles(FOUNDATION_STYLE_KEYS.modalCloseOffset);
  const modalTitleShell = useFoundationStyles(FOUNDATION_STYLE_KEYS.modalTitle, isMobile);
  const modalSubtitleShell = useFoundationStyles(FOUNDATION_STYLE_KEYS.modalSubtitle, isMobile);

  const xpToastOpen = state.toastMessage !== null;
  const handleCloseXpToast = () => setters.setToastMessage(null);
  useGlobalModalEscape(xpToastOpen, handleCloseXpToast);

  const handleSaveConfirm = async (payload: SaveAsConfirmPayload) => {
    const savedId = await actions.saveProject(payload.name, true, payload.viaggio);
    if (savedId) {
      setters.setSaveAsModalOpen(false);
    }
  };

  return (
    <>
      {state.itemToMove && (
        <MobileMoveModal
          isOpen={true}
          onClose={() => setters.setItemToMove(null)}
          onConfirm={(nd, nt, forceSwap) => {
            if (state.itemToMove) {
              actions.handleGuardedDrop(
                nd,
                JSON.stringify({ type: 'MOVE_ITEM', id: state.itemToMove.id, forceSwap }),
                nt,
              );
            }
            setters.setItemToMove(null);
          }}
          item={state.itemToMove}
          days={days}
          allItems={itinerary.items}
        />
      )}

      {state.memoTargetItem && (
        <AddToItineraryModal
          isOpen={true}
          onClose={() => setters.setMemoTargetItem(null)}
          onConfirm={(day, time) => actions.handleConfirmAddMemo(day, time)}
          onRemove={(itemId) => {
            actions.removeItem(itemId);
            if (state.memoTargetItem?.id === itemId) {
              setters.setMemoTargetItem(null);
            }
          }}
          poi={state.memoTargetItem.poi}
          startDate={itinerary.startDate}
          endDate={itinerary.endDate}
          existingItems={itinerary.items}
          onDateSet={(s, e) =>
            setters.setItinerary((prev) => ({ ...prev, startDate: s, endDate: e }))
          }
        />
      )}

      {state.warningModal && (
        <DateChangeWarningModal
          isOpen={state.warningModal.isOpen}
          onClose={() => setters.setWarningModal(null)}
          onConfirm={actions.confirmDateChange}
          lostDaysCount={state.warningModal.lostCount}
        />
      )}

      {state.shiftModal && (
        <DateShiftConfirmModal
          isOpen={state.shiftModal.isOpen}
          onClose={() => setters.setShiftModal(null)}
          onConfirm={actions.confirmDateShift}
          oldStartDate={state.shiftModal.oldStartDate}
          oldEndDate={state.shiftModal.oldEndDate}
          newStartDate={state.shiftModal.newStartDate}
          newEndDate={state.shiftModal.newEndDate}
        />
      )}

      {state.saveAsModalOpen && (
        <SaveAsModal
          isOpen={state.saveAsModalOpen}
          onClose={() => setters.setSaveAsModalOpen(false)}
          onConfirm={handleSaveConfirm}
          currentName={itinerary.name}
          showViaggioAssociation={!isGuest}
          userId={userId}
          resourceLabel="diario"
        />
      )}

      {state.clearModalOpen && (
        <ConfirmClearModal
          isOpen={state.clearModalOpen}
          onClose={() => setters.setClearModalOpen(false)}
          onConfirm={actions.clearItinerary}
        />
      )}

      {state.toastMessage &&
        createPortal(
          <div
            className={`td-modal-overlay ${overlayShell}`}
            style={{ zIndex: Z_OVERLAY }}
            role="presentation"
          >
            <button
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              className="absolute inset-0 h-full w-full cursor-default border-0 bg-transparent p-0"
              onClick={handleCloseXpToast}
            />
            <div
              className={`${containerShell} max-w-sm outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 border-emerald-500/30`}
              style={{ zIndex: Z_MODAL }}
              role="dialog"
              aria-modal="true"
              aria-labelledby="diary-xp-success-title"
              aria-describedby="diary-xp-success-desc"
            >
              <CloseButton
                onClose={handleCloseXpToast}
                variant="primary"
                position="absolute"
                className={`${closeOffsetShell} z-local-overlay`}
              />
              <div
                className="absolute -top-10 -right-10 w-32 h-32 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none"
                aria-hidden
              />
              <div className={`${bodyShell} flex flex-col items-center text-center gap-4 min-h-0`}>
                <div className="w-20 h-20 bg-emerald-500/20 rounded-full flex items-center justify-center border border-emerald-500/30 shadow-[0_0_20px_rgba(16,185,129,0.2)]">
                  <Trophy className="w-10 h-10 text-emerald-500" aria-hidden />
                </div>
                <h2
                  id="diary-xp-success-title"
                  className={`${modalTitleShell} uppercase tracking-wider`}
                >
                  {state.toastMessage.title || getSuccessMsg().title || 'Ottimo Lavoro!'}
                </h2>
                <p
                  id="diary-xp-success-desc"
                  className={`${modalSubtitleShell} whitespace-pre-line`}
                >
                  {state.toastMessage.xp > 0 ? (
                    <>
                      Hai guadagnato punti esperienza per questa attività.
                      <strong className="text-white block mt-2 text-lg">
                        +{state.toastMessage.xp} XP
                      </strong>
                      <span className="text-xs font-normal opacity-70">
                        Aggiunti al tuo profilo
                      </span>
                    </>
                  ) : (
                    'Le modifiche sono state salvate nel cloud in modo sicuro.'
                  )}
                </p>
                {state.toastMessage.xp > 0 && !rewardsEnabled && (
                  <RewardsFreezeNotice variant="compact" className="w-full" />
                )}
                <button
                  type="button"
                  onClick={handleCloseXpToast}
                  className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-black py-4 rounded-2xl uppercase tracking-widest text-xs shadow-lg transition-all active:scale-95 flex items-center justify-center gap-2"
                >
                  <Check className="w-4 h-4" aria-hidden /> Ok
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
