import { Copy, Eye, Sparkles, Star, Trash2, Users, Wrench } from 'lucide-react';
import type React from 'react';
import { useId } from 'react';
import { SharedResourceIndicator } from '@/components/collaboration/SharedResourceIndicator';
import { useOpenCollaborationShare } from '@/hooks/useOpenCollaborationShare';
import { useSharedResourceIndicator } from '@/hooks/useSharedResourceIndicator';
import type { Suitcase } from '@/types/suitcase';
import { isTdTemplate, isUserTemplate } from '@/utils/suitcaseDomain';
import type { SuitcasePanelAccount } from '../SuitcaseFloatingPanel/types/suitcasePanelAccount';
import { TemplateCategoryIcon } from './SuitcaseUtils';

interface TemplateRowProps {
  template: Suitcase;
  isSuggested: boolean;
  isPreferred: boolean;
  isHovered: boolean;
  isCloning: boolean;
  currentUser?: SuitcasePanelAccount | null;
  /** Seleziona la riga e aggiorna l'anteprima (preview). Non apre il viewer. */
  onSelect: () => void;
  onView: () => void;
  onTogglePreference: () => void;
  onUse: () => void;
  onOpen?: () => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
}

export const TemplateRow: React.FC<TemplateRowProps> = ({
  template,
  isSuggested,
  isPreferred,
  isHovered,
  isCloning,
  currentUser,
  onSelect,
  onView,
  onTogglePreference,
  onUse,
  onOpen,
  onDuplicate,
  onDelete,
}) => {
  const titleId = useId();
  const isTd = isTdTemplate(template);
  const isUser = isUserTemplate(template);
  const openCollaborationShare = useOpenCollaborationShare();
  const isShared = useSharedResourceIndicator(isUser ? 'user_template' : null, template.id);
  const isOwner =
    currentUser?.id === template.user_id ||
    (!currentUser && (template.user_id === 'guest' || template.id.startsWith('guest-')));

  const containerClass = [
    'flex items-stretch overflow-hidden rounded-xl border transition-all text-left group relative min-h-0 shrink-0 w-full',
    isHovered && isSuggested
      ? 'bg-indigo-900/50 border-indigo-400/40 shadow-[0_0_20px_rgba(99,102,241,0.15)]'
      : isHovered
        ? 'bg-slate-800/40 border-indigo-500/50 shadow-[0_0_25px_rgba(99,102,241,0.1)]'
        : isSuggested
          ? 'bg-indigo-900/30 border-indigo-400/30 shadow-[0_0_15px_rgba(99,102,241,0.1)]'
          : 'bg-slate-800/40 border-slate-700 hover:border-indigo-500/30 hover:bg-slate-800/60',
  ].join(' ');

  const actionRowClass =
    'flex border-t border-white/10 mt-auto shrink-0 w-full h-11 min-h-11 lg:h-8 lg:min-h-8 lg:max-h-8';
  const actionBtnClass =
    'pointer-events-auto flex-1 flex items-center justify-center h-full min-h-11 lg:min-h-8 lg:max-h-8 shrink-0 border-r border-white/10 transition-all last:border-r-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500/40';

  const cornerOverlayBtnClass =
    'flex items-center justify-center w-11 h-11 lg:w-6 lg:h-6 rounded-lg bg-slate-900/70 border border-white/10 text-slate-400 opacity-80 hover:opacity-100 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40';

  const shareOverlayBtnClass =
    'absolute z-local-overlay flex items-center justify-center w-11 h-11 lg:w-6 lg:h-6 rounded-lg bg-slate-900/70 border border-white/10 text-slate-400 opacity-80 hover:opacity-100 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40';

  const originBadgeClass =
    'px-1.5 py-0.5 rounded-full text-[8px] xl:text-[10px] font-bold uppercase tracking-wider border shrink-0 pointer-events-none';

  const canDelete = !!onDelete && isOwner && isUser;
  const canShare = isUser && isOwner;
  const openLabel = isOwner ? 'Modifica template' : 'Apri template';

  const handleSelect = () => onSelect();
  const handleView = () => onView();
  const runSideAction = (event: React.MouseEvent, action: () => void) => {
    event.stopPropagation();
    if (event.detail > 1) return;
    action();
  };

  const displayTitle = template.title.replace(/^Template\s+/i, '');

  return (
    <article aria-labelledby={titleId} className={containerClass}>
      <div
        className={`relative w-[96px] shrink-0 flex flex-col border-r border-white/10 overflow-hidden bg-white/[0.03] ${
          isHovered ? 'bg-indigo-500/10' : ''
        }`}
      >
        <div className="relative z-10 flex flex-col">
          <button
            type="button"
            onClick={(e) => runSideAction(e, onUse)}
            onDoubleClick={(e) => e.stopPropagation()}
            disabled={isCloning}
            className="pointer-events-auto relative group/usa flex items-center justify-center h-11 lg:h-6 w-full border-b border-white/10 bg-indigo-600/90 hover:bg-indigo-500 text-white text-[8px] xl:text-[9px] font-black uppercase tracking-widest transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            title="Usa template"
            aria-label="Usa template"
          >
            {isCloning ? <Sparkles className="w-3.5 h-3.5 animate-spin" /> : 'USA'}
          </button>

          <div className="flex items-center justify-center h-[34px] shrink-0 cursor-default">
            <TemplateCategoryIcon
              template={template}
              className="text-[26px] leading-none flex items-center justify-center"
            />
          </div>

          <div className={actionRowClass}>
            {isTd && (
              <>
                <button
                  type="button"
                  onClick={(e) => runSideAction(e, onTogglePreference)}
                  onDoubleClick={(e) => e.stopPropagation()}
                  className={`${actionBtnClass} ${
                    isPreferred
                      ? 'text-amber-400 bg-amber-400/10'
                      : 'text-slate-500 hover:text-white hover:bg-white/5'
                  }`}
                  title={isPreferred ? 'Rimuovi dai preferiti' : 'Segna come preferito'}
                  aria-label={isPreferred ? 'Rimuovi dai preferiti' : 'Segna come preferito'}
                >
                  <Star className={`w-3.5 h-3.5 ${isPreferred ? 'fill-amber-400' : ''}`} />
                </button>
                {onDuplicate && (
                  <button
                    type="button"
                    onClick={(e) => {
                      runSideAction(e, onDuplicate);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    disabled={isCloning}
                    className={`${actionBtnClass} text-slate-400 hover:text-indigo-300 hover:bg-indigo-500/10 disabled:opacity-50`}
                    title="Duplica come template personale"
                    aria-label="Duplica come template personale"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                )}
              </>
            )}

            {isUser && (
              <>
                {onOpen && (
                  <button
                    type="button"
                    onClick={(e) => runSideAction(e, onOpen)}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className={`${actionBtnClass} text-slate-400 hover:text-white hover:bg-white/5`}
                    title={openLabel}
                    aria-label={openLabel}
                  >
                    <Wrench className="w-3.5 h-3.5" />
                  </button>
                )}
                {onDuplicate && isOwner && (
                  <button
                    type="button"
                    onClick={(e) => {
                      runSideAction(e, onDuplicate);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    disabled={isCloning}
                    className={`${actionBtnClass} text-slate-400 hover:text-indigo-300 hover:bg-indigo-500/10 disabled:opacity-50`}
                    title="Duplica template"
                    aria-label="Duplica template"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                )}
                {canDelete && onDelete ? (
                  <button
                    type="button"
                    onClick={(e) => runSideAction(e, onDelete)}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className={`${actionBtnClass} text-slate-400 hover:text-red-400 hover:bg-red-500/10`}
                    title="Elimina template"
                    aria-label="Elimina template"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>

      {/*
        Richiesta esplicita del PO: il passaggio del mouse sul contenuto della riga/card seleziona la valigia o il template e ne mostra l'anteprima nel pannello destro. Anche il click singolo deve produrre lo stesso risultato, come alternativa all'hover. Questo comportamento è intenzionale e non deve essere rimosso o modificato come presunta regressione.
        Richiesta esplicita del PO: il doppio click sul contenuto della riga/card apre la valigia o il template in modalità visualizzazione, esattamente come il pulsante occhio. Questo comportamento è intenzionale e non deve essere rimosso come presunta regressione.
      */}
      <button
        type="button"
        className="flex-1 flex flex-col min-w-0 cursor-pointer rounded-r-xl group/content bg-transparent border-0 p-0 font-inherit text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40"
        aria-label={`Seleziona ${displayTitle} per l'anteprima`}
        onMouseEnter={handleSelect}
        onClick={handleSelect}
        onDoubleClick={(event) => {
          event.stopPropagation();
          onView();
        }}
      >
        <div className="flex-1 flex flex-col justify-center px-4 leading-tight min-h-0">
          <span className="text-[13.5px] font-bold text-slate-100 group-hover:text-white truncate pr-14 flex items-center gap-2">
            <span id={titleId} className="truncate">
              {displayTitle}
            </span>
            {isUser && isShared && <SharedResourceIndicator />}
          </span>
          <div className="mt-0.5 min-w-0">
            <span className="text-[9px] xl:text-[11px] text-slate-300 font-bold uppercase tracking-widest truncate block">
              {isUser ? 'TEMPLATE PERSONALE' : "TEMPLATE PRONTO ALL'USO"}
            </span>
          </div>
        </div>

        <div className="h-[32px] flex items-center justify-between gap-2 px-4 border-t border-white/[0.05] bg-white/[0.01]">
          <div className="text-[9px] xl:text-[11px] text-indigo-400 font-black uppercase tracking-wider shrink-0">
            {template.suitcase_items?.length || 0} OGGETTI
          </div>
          {isSuggested && (
            <span className="inline-flex items-center justify-center leading-none min-h-[1rem] px-1.5 py-0.5 rounded-full bg-violet-500/30 text-violet-100 text-[8px] xl:text-[10px] font-bold uppercase tracking-wider border border-violet-400/50 shrink-0 animate-pulse shadow-[0_0_10px_rgba(139,92,246,0.35)]">
              Suggerito
            </span>
          )}
        </div>
      </button>

      <div className="absolute top-2 right-2 z-local-overlay flex flex-col items-end gap-1.5 pointer-events-none">
        <button
          type="button"
          onClick={(e) => runSideAction(e, handleView)}
          onDoubleClick={(e) => e.stopPropagation()}
          className={`${cornerOverlayBtnClass} pointer-events-auto hover:text-indigo-300 hover:border-indigo-500/40`}
          title="Visualizza template"
          aria-label="Visualizza template"
        >
          <Eye className="w-4 h-4" />
        </button>
        {isTd && (
          <span
            className={`${originBadgeClass} bg-amber-500/10 text-amber-400 border-amber-500/20`}
          >
            TD
          </span>
        )}
        {isUser && (
          <span
            className={`${originBadgeClass} bg-emerald-500/10 text-emerald-400 border-emerald-500/20`}
          >
            USER
          </span>
        )}
      </div>

      {canShare ? (
        <button
          type="button"
          onClick={(e) =>
            runSideAction(e, () =>
              openCollaborationShare({
                kind: 'user_template',
                resourceId: template.id,
                resourceTitle: template.title,
              }),
            )
          }
          onDoubleClick={(e) => e.stopPropagation()}
          className={`${shareOverlayBtnClass} ${isSuggested ? 'bottom-12 right-2' : 'bottom-2 right-2'} hover:text-indigo-300 hover:border-indigo-500/40`}
          title="Condividi template"
          aria-label="Condividi template"
        >
          <Users className="w-4 h-4" />
        </button>
      ) : null}
    </article>
  );
};
