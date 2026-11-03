import { CheckCircle, RefreshCw } from 'lucide-react';
import React, { useEffect, useRef } from 'react';
import { PLAN_TYPES, type PlanType } from '@/constants/planTypes';
import { Z_ADMIN_MODAL, Z_OVERLAY } from '@/constants/zIndex';
import { saveSinglePoi } from '../../../services/cityService';
import type { CitySummary, PointOfInterest, User } from '../../../types/index';
import type { ModalPropsBag } from '../../../types/modalProps';

// Lazy Imports per Admin
const AdminPoiModal = React.lazy(() =>
  import('../../admin/AdminPoiModal').then((module) => ({ default: module.AdminPoiModal })),
);
const SponsorModal = React.lazy(() =>
  import('../../modals/SponsorModal').then((module) => ({ default: module.SponsorModal })),
);

function resolveSponsorLaunch(props: ModalPropsBag): {
  initialType: PlanType;
  initialPlanType?: PlanType;
} {
  if (props.sponsorTier === 'gold' || props.sponsorType === PLAN_TYPES.REGIONAL_ACTIVITY) {
    return {
      initialType: PLAN_TYPES.LOCAL_ACTIVITY,
      initialPlanType: PLAN_TYPES.REGIONAL_ACTIVITY,
    };
  }
  if (props.sponsorTier === 'silver') {
    return {
      initialType: PLAN_TYPES.LOCAL_ACTIVITY,
      initialPlanType: PLAN_TYPES.LOCAL_ACTIVITY,
    };
  }
  if (props.sponsorTier === 'shop' || props.sponsorType === PLAN_TYPES.DIGITAL_SHOWCASE) {
    return { initialType: PLAN_TYPES.DIGITAL_SHOWCASE };
  }
  if (props.sponsorType === PLAN_TYPES.TOUR_GUIDE) {
    return { initialType: PLAN_TYPES.TOUR_GUIDE };
  }
  if (props.sponsorType === PLAN_TYPES.TOUR_OPERATOR) {
    return { initialType: PLAN_TYPES.TOUR_OPERATOR };
  }
  if (props.sponsorType === PLAN_TYPES.LOCAL_ACTIVITY) {
    return {
      initialType: PLAN_TYPES.LOCAL_ACTIVITY,
      initialPlanType: PLAN_TYPES.LOCAL_ACTIVITY,
    };
  }
  return { initialType: PLAN_TYPES.LOCAL_ACTIVITY, initialPlanType: PLAN_TYPES.LOCAL_ACTIVITY };
}

interface AdminModalsProps {
  activeModal: string | null;
  modalProps: ModalPropsBag;
  closeModal: () => void;
  openModal: (type: string, props?: ModalPropsBag) => void;
  user: User;
  activeCityId: string | null;
  activeCitySummary?: CitySummary | null;
}

export const AdminModals = ({
  activeModal,
  modalProps,
  closeModal,
  openModal,
  user,
  activeCityId,
  activeCitySummary,
}: AdminModalsProps) => {
  const handleAdminSave = async (updatedPoi: PointOfInterest) => {
    if (!user || (user.role !== 'admin_all' && user.role !== 'admin_limited')) return;
    const targetCityId = updatedPoi.cityId?.trim() || activeCityId?.trim() || '';
    if (!targetCityId) {
      alert('Salvataggio interrotto: città del POI non disponibile.');
      return;
    }
    try {
      await saveSinglePoi(updatedPoi, targetCityId, user);
      openModal('adminSuccess');
    } catch (e) {
      console.error('Save error', e);
      alert('Errore salvataggio POI.');
    }
  };

  const successTitleId = 'admin-success-title';
  const successButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (activeModal !== 'adminSuccess') return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusFrame = requestAnimationFrame(() => {
      successButtonRef.current?.focus();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeModal();
        return;
      }
      if (event.key !== 'Tab') return;
      event.preventDefault();
      successButtonRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus();
    };
  }, [activeModal, closeModal]);

  const handleReload = () => {
    window.dispatchEvent(
      new CustomEvent('refresh-city-data', { detail: { cityId: activeCityId } }),
    );
    closeModal();
  };

  if (!activeModal) return null;

  // Nota: AdminDashboard di solito è una vista full-screen gestita da AppRouter,
  // ma se viene aperta come modale (es. overlay), la gestiamo qui.
  // Attualmente AppRouter gestisce viewMode='admin', quindi questo case potrebbe essere ridondante
  // ma lo teniamo per sicurezza o future implementazioni popup.

  return (
    <>
      {activeModal === 'adminEditPoi' && modalProps.poi && (
        <AdminPoiModal
          isOpen={true}
          onClose={closeModal}
          onSave={handleAdminSave}
          poi={modalProps.poi}
          cityName={activeCitySummary?.name || ''}
          canHardDeletePhotos={user.role === 'admin_all'}
        />
      )}

      {activeModal === 'sponsor' && (
        <SponsorModal
          isOpen={true}
          onClose={closeModal}
          user={user}
          initialType={resolveSponsorLaunch(modalProps).initialType}
          initialPlanType={resolveSponsorLaunch(modalProps).initialPlanType}
          initialCityId={modalProps.poi?.cityId || modalProps.cityId}
          initialPublicName={modalProps.poi?.name || modalProps.sponsorPublicName}
          initialAddress={modalProps.poi?.address}
          initialCategory={modalProps.poi?.category}
          initialDescription={modalProps.poi?.description}
          sourcePoiId={modalProps.poi?.id}
          onReportError={
            modalProps.poi
              ? () =>
                  openModal('suggestion', {
                    type: 'edit_info',
                    prefilledName: modalProps.poi?.name,
                    cityId: modalProps.poi?.cityId,
                    cityName: modalProps.cityName || modalProps.poi?.cityId || 'Città',
                  })
              : undefined
          }
        />
      )}

      {activeModal === 'adminSuccess' && (
        <div
          className="td-modal-overlay bg-black/90 backdrop-blur-sm p-4 animate-in fade-in zoom-in-95"
          style={{ zIndex: Z_OVERLAY }}
        >
          {/* admin-super-layer modal | intentionally rendered above global modal stack */}
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={successTitleId}
            className="relative bg-slate-900 border border-emerald-500/50 p-8 rounded-3xl max-w-sm w-full text-center shadow-2xl overflow-hidden animate-in zoom-in-95"
            style={{ zIndex: Z_ADMIN_MODAL }}
          >
            <div className="w-16 h-16 bg-emerald-500/20 rounded-full flex items-center justify-center border-2 border-emerald-500 shadow-[0_0_20px_rgba(16,185,129,0.3)] mx-auto mb-6">
              <CheckCircle className="w-8 h-8 text-emerald-500" />
            </div>
            <h3 id={successTitleId} className="text-xl font-bold text-white mb-2">
              Salvataggio Completato
            </h3>
            <p className="text-slate-300 text-sm mb-6">
              POI Aggiornato con successo.
              <br />I dati sono stati salvati nel cloud.
            </p>
            <button
              ref={successButtonRef}
              type="button"
              onClick={handleReload}
              className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-3 rounded-xl shadow-lg flex items-center justify-center gap-2 uppercase tracking-wide text-xs transition-all active:scale-95"
            >
              <RefreshCw className="w-4 h-4" /> OK, Aggiorna Vista
            </button>
          </div>
        </div>
      )}
    </>
  );
};
