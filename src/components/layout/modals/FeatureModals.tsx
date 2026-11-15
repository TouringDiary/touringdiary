import React, { useEffect, useId, useMemo, useState } from 'react';
import { getUserReviewForPoi } from '@/services/communityService';
import type { PointOfInterest, Review } from '@/types';
import { isCityInfoPreviewTab } from '@/types/cityPreview';
import type { ModalPropsBag } from '@/types/modalProps';
import type { SuggestionType } from '@/types/shared/primitives';
import { getDaysArray } from '@/utils/common';
import { SUGGESTION_TYPE_VALUES } from '../../../constants/governance';
import { useInteraction } from '../../../context/InteractionContext';
import type { ModalManagerExternalProps } from '../ModalManagerTypes';

type GlobalSection = 'community' | 'sponsors' | 'itineraries';
type GlobalInitialTab = 'live' | 'qa' | 'diari';

const isGlobalSection = (value: string | undefined): value is GlobalSection =>
  value === 'community' || value === 'sponsors' || value === 'itineraries';

const isGlobalInitialTab = (value: string | undefined): value is GlobalInitialTab =>
  value === 'live' || value === 'qa' || value === 'diari';

const isSuggestionType = (value: string | undefined): value is SuggestionType =>
  typeof value === 'string' && (SUGGESTION_TYPE_VALUES as readonly string[]).includes(value);

// Lazy Imports
const PoiDetailModal = React.lazy(() =>
  import('@/components/modals/PoiDetailModal').then((module) => ({
    default: module.PoiDetailModal,
  })),
);
const ReviewModal = React.lazy(() =>
  import('@/components/modals/ReviewModal').then((module) => ({ default: module.ReviewModal })),
);
const AddToItineraryModal = React.lazy(() =>
  import('@/components/modals/AddToItineraryModal').then((module) => ({
    default: module.AddToItineraryModal,
  })),
);
const TimeConflictModal = React.lazy(() =>
  import('@/components/modals/TimeConflictModal').then((module) => ({
    default: module.TimeConflictModal,
  })),
);
const DuplicateResolutionModal = React.lazy(() =>
  import('@/components/modals/DuplicateResolutionModal').then((module) => ({
    default: module.DuplicateResolutionModal,
  })),
);
const CityInfoModal = React.lazy(() =>
  import('@/components/modals/CityInfoModal').then((module) => ({ default: module.CityInfoModal })),
);
const ProvinceModal = React.lazy(() =>
  import('@/components/modals/ProvinceModal').then((module) => ({ default: module.ProvinceModal })),
);
const LevelUpModal = React.lazy(() =>
  import('@/components/modals/LevelUpModal').then((module) => ({ default: module.LevelUpModal })),
);
const AiItineraryModal = React.lazy(() =>
  import('@/components/modals/AiItineraryModal').then((module) => ({
    default: module.AiItineraryModal,
  })),
);
const RoadbookModal = React.lazy(() =>
  import('@/components/modals/RoadbookModal').then((module) => ({ default: module.RoadbookModal })),
);
const SectionPreviewModal = React.lazy(() =>
  import('@/components/modals/SectionPreviewModal').then((module) => ({
    default: module.SectionPreviewModal,
  })),
);
const SuggestionModal = React.lazy(() =>
  import('@/components/modals/SuggestionModal').then((module) => ({
    default: module.SuggestionModal,
  })),
);
const UserUpgradeModal = React.lazy(() =>
  import('@/components/modals/UserUpgradeModal').then((module) => ({ default: module.default })),
);
const FullRankingsModal = React.lazy(() =>
  import('@/components/modals/FullRankingsModal').then((module) => ({
    default: module.FullRankingsModal,
  })),
);
const GlobalSectionView = React.lazy(() =>
  import('@/components/modals/GlobalSectionView').then((module) => ({
    default: module.GlobalSectionView,
  })),
);
const AroundMeWizard = React.lazy(() =>
  import('@/components/modals/AroundMeWizard').then((module) => ({
    default: module.AroundMeWizard,
  })),
);
const PoiClaimModal = React.lazy(() =>
  import('@/components/modals/PoiClaimModal').then((module) => ({ default: module.PoiClaimModal })),
);
const ExportModal = React.lazy(() =>
  import('@/components/modals/ExportModal').then((module) => ({ default: module.ExportModal })),
);
const EmptyDiaryModal = React.lazy(() =>
  import('@/components/modals/EmptyDiaryModal').then((module) => ({
    default: module.EmptyDiaryModal,
  })),
);
const ShareModal = React.lazy(() =>
  import('@/components/modals/ShareModal').then((module) => ({ default: module.ShareModal })),
);
const CollaborationShareModal = React.lazy(() =>
  import('@/components/collaboration/CollaborationShareModal').then((module) => ({
    default: module.CollaborationShareModal,
  })),
);
const BuyCreditsModal = React.lazy(() =>
  import('@/components/modals/BuyCreditsModal').then((module) => ({
    default: module.BuyCreditsModal,
  })),
);
const QuotaExceededModal = React.lazy(() =>
  import('@/components/modals/QuotaExceededModal').then((module) => ({
    default: module.QuotaExceededModal,
  })),
);

interface FeatureModalsProps extends ModalManagerExternalProps {
  activeModal: string | null;
  modalProps: ModalPropsBag;
  closeModal: () => void;
  openModal: (type: string, props?: ModalPropsBag) => void;
  onAroundMeTrigger: (config: { type: 'gps' | 'manual'; cityId?: string; radius: number }) => void;
}

export const FeatureModals = (props: FeatureModalsProps) => {
  const { activeModal, modalProps, closeModal, openModal, user, itinerary, onToggleItinerary } =
    props;
  const { submitReview } = useInteraction();
  const [existingPoiReview, setExistingPoiReview] = useState<Review | null>(null);
  const [reviewLookup, setReviewLookup] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const reviewErrorTitleId = useId();

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (activeModal !== 'review' || !modalProps.poi?.id || !user?.id || user.role === 'guest') {
        setExistingPoiReview(null);
        setReviewLookup('idle');
        return;
      }
      setExistingPoiReview(null);
      setReviewLookup('loading');
      try {
        const existing = await getUserReviewForPoi(modalProps.poi.id, user.id);
        if (cancelled) return;
        setExistingPoiReview(existing);
        setReviewLookup('ready');
      } catch {
        if (cancelled) return;
        setExistingPoiReview(null);
        setReviewLookup('error');
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [activeModal, modalProps.poi?.id, user?.id, user?.role]);

  const diaryDays = useMemo(() => {
    if (itinerary.startDate === null || itinerary.endDate === null) return [];
    return getDaysArray(itinerary.startDate, itinerary.endDate);
  }, [itinerary.startDate, itinerary.endDate]);

  const suggestionCityId =
    typeof modalProps.cityId === 'string' && modalProps.cityId
      ? modalProps.cityId
      : props.activeCityId;
  const suggestionCityName =
    typeof modalProps.cityName === 'string' && modalProps.cityName
      ? modalProps.cityName
      : props.activeCitySummary?.name;

  const handleOpenReview = (poi: PointOfInterest) => {
    if (!user || user.role === 'guest') {
      openModal('auth', {
        returnTo: 'poiDetail',
        returnProps: { poi, initialView: 'reviews' },
      });
      return;
    }
    openModal('review', { poi });
  };

  const handleOpenPoiDetailFromRanking = (poi: PointOfInterest) => {
    closeModal();
    openModal('poiDetail', { poi });
  };

  const shouldRender = activeModal !== null || props.activePreview?.isOpen === true;

  if (!shouldRender) return null;

  const addPoi = modalProps.poi;
  const conflict = modalProps.conflict;
  const duplicate = modalProps.duplicate;
  const detailPoi = modalProps.poi;
  const claimPoi = modalProps.poi;
  const globalSection = isGlobalSection(modalProps.section) ? modalProps.section : undefined;
  const globalTab = isGlobalInitialTab(modalProps.tab) ? modalProps.tab : undefined;

  return (
    <>
      {/* --- ITINERARY & PLANNER --- */}
      {/* --- USER DASHBOARD & GAMIFICATION --- */}
      {activeModal === 'levelUp' && (
        <LevelUpModal
          isOpen={true}
          onClose={() => {
            closeModal();
            props.onCloseLevelUp();
          }}
          xp={user.xp || 0}
          onOpenRewards={() => {
            closeModal();
            props.onNavigateGlobal('rewards');
          }}
        />
      )}
      {activeModal === 'upgrade' && <UserUpgradeModal isOpen={true} onClose={closeModal} />}

      {/* --- ITINERARY & PLANNER --- */}
      {activeModal === 'aiPlanner' && (
        <AiItineraryModal
          isOpen={true}
          onClose={closeModal}
          defaultCity={props.activeCitySummary?.name || ''}
          user={user}
        />
      )}
      {activeModal === 'roadbook' && <RoadbookModal isOpen={true} onClose={closeModal} />}
      {activeModal === 'exportOptions' && <ExportModal isOpen={true} onClose={closeModal} />}
      {activeModal === 'emptyDiary' && (
        <EmptyDiaryModal
          isOpen={true}
          onClose={closeModal}
          onOpenAuth={() => openModal('auth')}
          user={user}
        />
      )}
      {activeModal === 'add' && addPoi && (
        <AddToItineraryModal
          isOpen={true}
          onClose={closeModal}
          onConfirm={(day, time) => {
            props.onConfirmAdd(addPoi, day, time);
          }}
          onRemove={(id) => {
            props.onRemoveItem(id);
          }}
          poi={addPoi}
          startDate={itinerary.startDate}
          endDate={itinerary.endDate}
          existingItems={itinerary.items}
          onDateSet={props.onSetItineraryDates}
        />
      )}
      {activeModal === 'conflict' && conflict && (
        <TimeConflictModal
          isOpen={true}
          onClose={closeModal}
          item={conflict.item}
          targetDayIndex={conflict.targetDayIndex}
          conflictingItem={conflict.conflictingItem}
          allItems={itinerary.items}
          onConfirm={(newTime) =>
            props.onResolveConflict(
              conflict.item,
              conflict.targetDayIndex,
              conflict.conflictingItem,
              'changeTime',
              newTime,
            )
          }
          onSwap={(itemTime, conflictTime) =>
            props.onResolveConflict(
              conflict.item,
              conflict.targetDayIndex,
              conflict.conflictingItem,
              'swap',
              undefined,
              { itemTime, conflictTime },
            )
          }
        />
      )}
      {activeModal === 'duplicate' && duplicate && (
        <DuplicateResolutionModal
          isOpen={true}
          onClose={closeModal}
          newItemPoi={duplicate.poi}
          existingItem={duplicate.existingItem}
          targetDayIndex={duplicate.dayIndex}
          targetTime={duplicate.timeSlotStr}
          days={diaryDays}
          onAddDuplicate={(dayIndex: number) =>
            props.onResolveDuplicate(
              duplicate.poi,
              dayIndex,
              duplicate.timeSlotStr,
              duplicate.existingItem,
              'add',
            )
          }
          onReplace={(dayIndex: number) =>
            props.onResolveDuplicate(
              duplicate.poi,
              dayIndex,
              duplicate.timeSlotStr,
              duplicate.existingItem,
              'replace',
            )
          }
        />
      )}

      {/* --- POI & REVIEWS (UNIFIED MODAL) --- */}
      {activeModal === 'review' && addPoi && reviewLookup === 'loading' && (
        <p
          role="status"
          className="fixed bottom-4 left-4 right-4 z-admin-modal mx-auto max-w-md rounded-xl bg-slate-900 px-4 py-3 text-sm text-slate-200 shadow-xl"
        >
          Verifica della recensione in corso.
        </p>
      )}
      {activeModal === 'review' && addPoi && reviewLookup === 'error' && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={reviewErrorTitleId}
          className="fixed inset-0 z-admin-modal flex items-end justify-center bg-black/70 p-4 sm:items-center"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-950 p-5">
            <h2 id={reviewErrorTitleId} className="text-base font-bold text-white">
              Recensione non verificata
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              Non è stato possibile verificare se esiste già una recensione. Il modulo non è stato
              aperto, per non registrarla una seconda volta.
            </p>
            <button
              type="button"
              onClick={closeModal}
              className="mt-4 min-h-11 rounded-xl bg-slate-800 px-4 py-2 text-sm font-bold text-white"
            >
              Chiudi
            </button>
          </div>
        </div>
      )}
      {activeModal === 'review' && addPoi && reviewLookup === 'ready' && (
        <ReviewModal
          isOpen={true}
          onClose={closeModal}
          poi={addPoi}
          existingReview={existingPoiReview}
          onSubmit={(rating, criteria, comment) =>
            submitReview(addPoi, rating, criteria, comment, user)
          }
          onSubmitSuccess={(result) => {
            if (result.operation === 'insert') {
              openModal('reviewSuccess');
              return;
            }
            if (result.operation === 'update') {
              openModal('reviewSuccess', { intent: 'update' });
              return;
            }
            closeModal();
          }}
        />
      )}

      {activeModal === 'poiDetail' && detailPoi && (
        <PoiDetailModal
          poi={detailPoi}
          onClose={() => {
            if (typeof modalProps.returnTo === 'string' && modalProps.returnTo) {
              openModal(modalProps.returnTo, modalProps.returnProps);
              return;
            }
            closeModal();
          }}
          onToggleItinerary={() => onToggleItinerary(detailPoi)}
          isInItinerary={itinerary.items.some((i) => i.poi.id === detailPoi.id)}
          onOpenReview={() => handleOpenReview(detailPoi)}
          userLocation={props.userLocation}
          onSuggestEdit={(_poiName) => {
            closeModal();
            openModal('sponsor', {
              poi: detailPoi,
              cityId: detailPoi.cityId,
            });
          }}
          onOpenShop={props.onOpenShop}
          user={user}
          onOpenAuth={() =>
            openModal('auth', {
              returnTo: 'poiDetail',
              returnProps: {
                poi: detailPoi,
                returnTo: modalProps.returnTo,
                returnProps: modalProps.returnProps,
              },
            })
          }
          initialView={modalProps.initialView}
        />
      )}

      {activeModal === 'claim' && claimPoi && (
        <PoiClaimModal isOpen={true} onClose={closeModal} poi={claimPoi} user={user} />
      )}

      {/* --- SOCIAL & DISCOVERY --- */}
      {activeModal === 'share' && (
        <ShareModal
          isOpen={true}
          onClose={closeModal}
          title={modalProps.title ?? ''}
          text={modalProps.text ?? ''}
          url={modalProps.url ?? ''}
        />
      )}
      {activeModal === 'collaborationShare' &&
        (modalProps.entryMode === 'create_workspace' ||
          modalProps.entryMode === 'workspace_from_viaggio' ||
          modalProps.entryMode === 'add_element_to_workspace' ||
          (modalProps.kind && modalProps.resourceId)) && (
          <CollaborationShareModal
            isOpen={true}
            onClose={() => {
              if (typeof modalProps.returnTo === 'string' && modalProps.returnTo) {
                openModal(modalProps.returnTo, modalProps.returnProps);
                return;
              }
              closeModal();
            }}
            user={user}
            entryMode={modalProps.entryMode}
            kind={modalProps.kind}
            resourceId={modalProps.resourceId}
            resourceTitle={modalProps.resourceTitle ?? ''}
            preselectedDiaryId={modalProps.preselectedDiaryId}
            preselectedDiaryTitle={modalProps.preselectedDiaryTitle}
            workspaceId={modalProps.workspaceId}
            viaggioId={modalProps.viaggioId}
            viaggioTitle={modalProps.viaggioTitle}
          />
        )}
      {activeModal === 'global' && globalSection && (
        <GlobalSectionView
          isOpen={true}
          section={globalSection}
          initialTab={globalTab}
          initialSelectedPostId={modalProps.id}
          qaRestore={modalProps.qaRestore}
          onClose={closeModal}
          user={user}
          onUserUpdate={props.onUserUpdate}
          onOpenAuth={() => openModal('auth', { returnTo: 'global', returnProps: modalProps })}
        />
      )}
      {activeModal === 'suggestion' && suggestionCityId && suggestionCityName && (
        <SuggestionModal
          isOpen={true}
          onClose={() => {
            if (typeof modalProps.returnTo === 'string' && modalProps.returnTo) {
              openModal(modalProps.returnTo, modalProps.returnProps);
            } else {
              closeModal();
            }
          }}
          cityId={suggestionCityId}
          cityName={suggestionCityName}
          user={user}
          onOpenAuth={() => openModal('auth', { returnTo: 'suggestion', returnProps: modalProps })}
          initialType={isSuggestionType(modalProps.type) ? modalProps.type : undefined}
          prefilledName={modalProps.prefilledName}
          existingPois={modalProps.existingPois ?? props.visibleAllPois}
          isServiceContext={Boolean(modalProps.isServiceContext)}
        />
      )}
      {activeModal === 'aroundMe' && (
        <AroundMeWizard
          isOpen={true}
          onClose={closeModal}
          cityManifest={props.cityManifest}
          onConfirm={(config) => {
            props.onAroundMeTrigger(config);
            closeModal();
          }}
        />
      )}
      {activeModal === 'fullRankings' && (
        <FullRankingsModal
          isOpen={true}
          onClose={closeModal}
          onNavigateToCity={(cityId) => {
            closeModal();
            props.onNavigateToCity(cityId);
          }}
          onOpenPoi={handleOpenPoiDetailFromRanking}
        />
      )}
      {props.activePreview?.isOpen === true && (
        <SectionPreviewModal
          isOpen={true}
          cities={props.activePreview.cities}
          title={props.activePreview.title}
          icon={props.activePreview.icon}
          categories={props.activePreview.categories}
          initialSelectedId={props.activePreview.selectedId || props.activeCityId}
          onClose={props.onClosePreview}
          onCitySelect={props.onNavigateToCity}
        />
      )}

      {/* --- CITY INFO TABS --- */}
      {activeModal !== null && isCityInfoPreviewTab(activeModal) && props.activeCityDetails && (
        <CityInfoModal
          isOpen={true}
          onClose={closeModal}
          city={props.activeCityDetails}
          initialTab={activeModal}
          onAddToItinerary={onToggleItinerary}
          user={user}
          onOpenAuth={() =>
            openModal('auth', {
              returnTo: activeModal,
              returnProps: { city: props.activeCityDetails },
            })
          }
          onSuggestEdit={(name, kind) => {
            closeModal();
            openModal('sponsor', {
              sponsorType:
                kind === 'operator'
                  ? 'TOUR_OPERATOR'
                  : kind === 'guide'
                    ? 'TOUR_GUIDE'
                    : 'LOCAL_ACTIVITY',
              cityId: props.activeCityDetails?.id,
              cityName: props.activeCityDetails?.name,
              sponsorPublicName: name,
            });
          }}
        />
      )}
      {activeModal === 'province' && props.activeCityDetails && (
        <ProvinceModal
          isOpen={true}
          onClose={closeModal}
          currentCity={props.activeCityDetails}
          onSelectCity={(id) => props.onNavigateToCity(id)}
          liveManifest={props.cityManifest}
        />
      )}

      {/* --- AI QUOTA & CREDITS (v4) --- */}
      {activeModal === 'buyCredits' && <BuyCreditsModal isOpen={true} onClose={closeModal} />}
      {activeModal === 'quotaExceeded' && (
        <QuotaExceededModal
          isOpen={true}
          onClose={closeModal}
          onBuyCredits={() => openModal('buyCredits')}
          reason={modalProps.reason}
        />
      )}
    </>
  );
};
