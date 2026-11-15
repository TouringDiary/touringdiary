import { CheckSquare, Copy, Eye, Trash2, Unlink, Users, Wrench } from 'lucide-react';
import type React from 'react';
import { useId, useMemo } from 'react';
import { resolveSuitcaseSharedResourceKind } from '@/collaboration/suitcaseResourceKind';
import { SharedResourceIndicator } from '@/components/collaboration/SharedResourceIndicator';
import { useOpenCollaborationShare } from '@/hooks/useOpenCollaborationShare';
import { useSharedResourceIndicator } from '@/hooks/useSharedResourceIndicator';
import type { Suitcase } from '@/types/suitcase';
import { formatItalianDateTime } from '@/utils/dateFormatters';
import { isTdTemplate } from '@/utils/suitcaseDomain';
import type { SuitcasePanelAccount } from '../SuitcaseFloatingPanel/types/suitcasePanelAccount';
import { getSuitcaseItemProgress, TemplateCategoryIcon } from './SuitcaseUtils';

export type SuitcaseCardVariant = 'trip' | 'saved';
export type SuitcaseCardRemoveAction = 'delete' | 'unlink';

interface SuitcaseCardProps {
  suitcase: Suitcase;
  variant: SuitcaseCardVariant;
  /** Semantica del pulsante rimozione nella toolbar (default: elimina). */
  removeAction?: SuitcaseCardRemoveAction;
  isActive?: boolean;
  isLinked?: boolean;
  isCloning?: boolean;
  isDiaryAssociable?: boolean;
  currentUser?: SuitcasePanelAccount | null;
  isShared?: boolean;
  showShareAction?: boolean;
  onOpen: (id: string) => void;
  onView: (id: string) => void;
  onDelete?: (id: string) => void;
  onDuplicate?: (id: string) => void;
  onAssociate?: (id: string) => void;
  onUnlink?: (id: string) => void;
  /** Seleziona la riga e aggiorna l'anteprima (preview). Non apre il viewer. */
  onSelect?: () => void;
}

const actionBtnClass =
  'pointer-events-auto flex-1 flex items-center justify-center h-11 min-h-11 lg:h-8 lg:min-h-8 border-r border-white/10 transition-all last:border-r-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500/40';

const cornerOverlayBtnClass =
  'flex items-center justify-center w-11 h-11 lg:w-6 lg:h-6 rounded-lg bg-slate-900/70 border border-white/10 text-slate-400 opacity-80 hover:opacity-100 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40';

const shareOverlayBtnClass =
  'absolute z-local-overlay flex items-center justify-center w-11 h-11 lg:w-6 lg:h-6 rounded-lg bg-slate-900/70 border border-white/10 text-slate-400 opacity-80 hover:opacity-100 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40';

export const SuitcaseCard: React.FC<SuitcaseCardProps> = ({
  suitcase,
  variant,
  removeAction = 'delete',
  isActive,
  isLinked = false,
  isCloning = false,
  isDiaryAssociable = true,
  currentUser,
  isShared: isSharedProp = false,
  showShareAction = true,
  onOpen,
  onView,
  onDelete,
  onDuplicate,
  onAssociate,
  onUnlink,
  onSelect,
}) => {
  const titleId = useId();
  const associateTipId = useId();
  const openCollaborationShare = useOpenCollaborationShare();
  const resourceKind = resolveSuitcaseSharedResourceKind(suitcase);
  const sharedFromHook = useSharedResourceIndicator(resourceKind, suitcase.id);
  // Segnale additivo: i chiamanti non passano un override. `false` non spegne l'hook.
  const isShared = isSharedProp || sharedFromHook;

  const isOwner =
    currentUser?.id === suitcase.user_id ||
    (!currentUser && (suitcase.user_id === 'guest' || suitcase.id.startsWith('guest-')));

  const canShare = showShareAction && isOwner && resourceKind !== null && !isTdTemplate(suitcase);

  const progress = useMemo(
    () => getSuitcaseItemProgress(suitcase.suitcase_items),
    [suitcase.suitcase_items],
  );

  const showAssociateCta =
    variant === 'saved' && !!onAssociate && isOwner && !isLinked && isDiaryAssociable;

  const showLinkedBadge = variant === 'trip' && isLinked && !showAssociateCta;

  const showAvailableBadge =
    variant === 'saved' && isOwner && !isLinked && !isDiaryAssociable && !showAssociateCta;

  const showTopBadge = showAssociateCta || showLinkedBadge || showAvailableBadge;

  const topBadgeClass =
    'flex items-center justify-center h-11 lg:h-6 w-full border-b border-white/10 text-[8px] xl:text-[9px] font-black uppercase tracking-widest';

  const removeLabels =
    removeAction === 'unlink'
      ? {
          title: 'Scollega dal diario',
          ariaLabel: 'Scollega valigia dal diario',
        }
      : {
          title: 'Elimina valigia',
          ariaLabel: 'Elimina valigia',
        };

  const isSelectable = typeof onSelect === 'function';
  const selectionKnown = isActive === true || isActive === false;
  const handleSelect = () => onSelect?.();
  const runOnce = (event: React.MouseEvent, action: () => void) => {
    event.stopPropagation();
    if (event.detail > 1) return;
    action();
  };
  const handleView = () => onView(suitcase.id);

  const canDelete = removeAction !== 'unlink' && !!onDelete && isOwner;
  const canUnlink = removeAction === 'unlink' && !!onUnlink && isOwner;

  const cardClassName = `flex items-stretch overflow-hidden rounded-xl border transition-all text-left group relative min-h-0 shrink-0 w-full ${
    isActive
      ? 'bg-indigo-500/10 border-indigo-500/50 shadow-[0_0_25px_rgba(99,102,241,0.1)]'
      : 'bg-slate-800/40 border-slate-700 hover:border-indigo-500/30 hover:bg-slate-800/60'
  }`;

  const previewPaneClass = `flex-1 flex flex-col min-w-0 rounded-r-xl group/content bg-transparent border-0 p-0 font-inherit text-left ${
    isSelectable
      ? 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40'
      : ''
  }`;

  const previewDetails = (
    <>
      <div className="flex-1 flex flex-col justify-center px-4 leading-tight min-h-0">
        <div className="flex items-center gap-1.5 min-w-0 pr-10">
          <span
            id={titleId}
            className="text-[13.5px] font-bold text-slate-100 group-hover:text-white truncate"
          >
            {suitcase.title}
          </span>
          {isShared && <SharedResourceIndicator />}
        </div>
        {suitcase.created_at && (
          <div className="text-[9px] xl:text-[11px] text-slate-300 tabular-nums leading-snug">
            Creato il: {formatItalianDateTime(suitcase.created_at)}
          </div>
        )}
        {suitcase.updated_at && suitcase.user_id && (
          <div className="text-[9px] xl:text-[11px] text-slate-300 tabular-nums leading-snug">
            Modificato il: {formatItalianDateTime(suitcase.updated_at)}
          </div>
        )}
      </div>
      <div className="h-[32px] flex items-center justify-between gap-2 px-4 border-t border-white/[0.05] bg-white/[0.01]">
        <div className="flex items-center gap-1.5 min-w-0">
          <CheckSquare
            className={`w-3 h-3 shrink-0 ${
              progress.percentage === 100 ? 'text-emerald-500' : 'text-indigo-400'
            }`}
          />
          <span className="text-[9px] xl:text-[11px] text-indigo-400 font-black uppercase tracking-wider tabular-nums">
            {progress.checked}/{progress.total} <span className="opacity-40 mx-0.5">•</span>{' '}
            {progress.percentage}%
          </span>
        </div>
      </div>
    </>
  );

  return (
    <article aria-labelledby={titleId} className={cardClassName}>
      <div
        className={`relative w-[96px] shrink-0 flex flex-col border-r border-white/10 overflow-hidden bg-white/[0.03] ${
          isActive ? 'bg-indigo-500/10' : ''
        }`}
      >
        <div className="relative z-10 flex min-h-0 flex-1 flex-col">
          {showAssociateCta && onAssociate ? (
            <button
              type="button"
              onClick={(e) => runOnce(e, () => onAssociate(suitcase.id))}
              aria-describedby={associateTipId}
              onDoubleClick={(e) => e.stopPropagation()}
              className={`pointer-events-auto relative group/cta ${topBadgeClass} bg-amber-600/90 hover:bg-amber-500 text-white transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70`}
              aria-label="Associa questa valigia al Diario"
            >
              ASSOCIA
              <span
                id={associateTipId}
                role="tooltip"
                className="pointer-events-none absolute bottom-[calc(100%+4px)] left-1/2 -translate-x-1/2 px-2 py-1 rounded-md bg-slate-950 border border-white/10 text-[10px] font-medium text-slate-200 whitespace-nowrap opacity-0 group-hover/cta:opacity-100 group-focus-visible/cta:opacity-100 transition-opacity duration-100 z-local-overlay shadow-lg normal-case tracking-normal font-medium"
              >
                Associa questa valigia al Diario.
              </span>
            </button>
          ) : null}

          {showLinkedBadge ? (
            canUnlink && onUnlink ? (
              <button
                type="button"
                onClick={(e) => runOnce(e, () => onUnlink(suitcase.id))}
                onDoubleClick={(e) => e.stopPropagation()}
                className={`pointer-events-auto ${topBadgeClass} bg-emerald-600/90 hover:bg-emerald-500 text-white transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70`}
                title="Scollega dal diario"
                aria-label="Valigia associata al diario — clicca per scollegare"
              >
                ASSOCIATA
              </button>
            ) : (
              <span
                className={`${topBadgeClass} bg-emerald-600/90 text-white cursor-default select-none`}
              >
                ASSOCIATA
              </span>
            )
          ) : null}

          {showAvailableBadge && (
            <div className={`${topBadgeClass} bg-amber-500 text-white cursor-default select-none`}>
              DISPONIBILE
            </div>
          )}

          <div
            className={`flex items-center justify-center shrink-0 cursor-default ${
              showTopBadge ? 'h-[34px]' : 'h-[58px]'
            }`}
          >
            <TemplateCategoryIcon
              template={suitcase}
              className="text-[26px] leading-none flex items-center justify-center"
            />
          </div>

          <div className="flex border-t border-white/10 mt-auto">
            <button
              type="button"
              onClick={(e) => runOnce(e, () => onOpen(suitcase.id))}
              onDoubleClick={(e) => e.stopPropagation()}
              className={`${actionBtnClass} text-slate-400 hover:text-white hover:bg-white/5`}
              title="Modifica valigia"
              aria-label="Modifica valigia"
            >
              <Wrench className="w-3.5 h-3.5" />
            </button>

            {onDuplicate && isOwner && (
              <button
                type="button"
                onClick={(e) => runOnce(e, () => onDuplicate(suitcase.id))}
                onDoubleClick={(e) => e.stopPropagation()}
                disabled={isCloning}
                className={`${actionBtnClass} text-slate-400 hover:text-indigo-300 hover:bg-indigo-500/10 disabled:opacity-50`}
                title="Duplica valigia"
                aria-label="Duplica valigia"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            )}

            {(canUnlink || canDelete) && (
              <button
                type="button"
                onClick={(e) =>
                  runOnce(e, () => {
                    if (canUnlink) onUnlink?.(suitcase.id);
                    else onDelete?.(suitcase.id);
                  })
                }
                className={`${actionBtnClass} text-slate-400 hover:text-red-400 hover:bg-red-500/10`}
                title={removeLabels.title}
                aria-label={removeLabels.ariaLabel}
              >
                {canUnlink ? (
                  <Unlink className="w-3.5 h-3.5" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/*
        Richiesta esplicita del PO: il passaggio del mouse sul contenuto della riga/card seleziona la valigia o il template e ne mostra l'anteprima nel pannello destro. Anche il click singolo deve produrre lo stesso risultato, come alternativa all'hover. Questo comportamento è intenzionale e non deve essere rimosso o modificato come presunta regressione.
        Richiesta esplicita del PO: il doppio click sul contenuto della riga/card apre la valigia o il template in modalità visualizzazione, esattamente come il pulsante occhio. Questo comportamento è intenzionale e non deve essere rimosso come presunta regressione.
      */}
      {isSelectable ? (
        <button
          type="button"
          className={previewPaneClass}
          aria-pressed={selectionKnown ? isActive : undefined}
          aria-label={`Seleziona ${suitcase.title} per l'anteprima`}
          onMouseEnter={handleSelect}
          onClick={handleSelect}
          onDoubleClick={(event) => {
            event.stopPropagation();
            handleView();
          }}
        >
          {previewDetails}
        </button>
      ) : (
        <div className={previewPaneClass}>{previewDetails}</div>
      )}

      <div className="absolute top-2 right-2 z-local-overlay flex flex-col items-end gap-1.5 pointer-events-none">
        <button
          type="button"
          onClick={(e) => runOnce(e, handleView)}
          onDoubleClick={(e) => e.stopPropagation()}
          className={`${cornerOverlayBtnClass} pointer-events-auto hover:text-indigo-300 hover:border-indigo-500/40`}
          title="Visualizza valigia"
          aria-label="Visualizza valigia"
        >
          <Eye className="w-4 h-4" />
        </button>
      </div>

      {canShare && resourceKind ? (
        <button
          type="button"
          onClick={(e) =>
            runOnce(e, () =>
              openCollaborationShare({
                kind: resourceKind,
                resourceId: suitcase.id,
                resourceTitle: suitcase.title,
              }),
            )
          }
          onDoubleClick={(e) => e.stopPropagation()}
          className={`${shareOverlayBtnClass} bottom-2 right-2 hover:text-indigo-300 hover:border-indigo-500/40`}
          title="Condividi valigia"
          aria-label="Condividi valigia"
        >
          <Users className="w-4 h-4" />
        </button>
      ) : null}
    </article>
  );
};
