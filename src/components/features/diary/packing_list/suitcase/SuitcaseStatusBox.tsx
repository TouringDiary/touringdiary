import type React from 'react';
import { useEffect, useMemo, useRef } from 'react';
import type { Suitcase } from '@/types/suitcase';
import { SuitcaseAscentProgressIndicator } from './SuitcaseAscentProgressIndicator';
import { SuitcaseToolbarProgressBox } from './SuitcaseToolbarProgressBox';
import { getSuitcaseItemProgress } from './SuitcaseUtils';

interface SuitcaseStatusBoxProps {
  suitcases: Suitcase[];
  onOpenSuitcase: (id: string) => void;
  onHoverSuitcase: (id: string | null) => void;
  onSelectSuitcase?: (id: string) => void;
  /** Selezione anteprima già persistita dal parent. Il leave del riquadro la ripristina. */
  previewSelectionId?: string | null;
  activeTabId: string | null;
  /**
   * `embedded`: solo i riquadri di progresso, senza bordo/header propri —
   * usati dentro il box sinistro unico del tab DIARIO (stesso chrome di VALIGIE/TEMPLATE).
   */
  variant?: 'standalone' | 'embedded';
}

export const SuitcaseStatusBox: React.FC<SuitcaseStatusBoxProps> = ({
  suitcases,
  onOpenSuitcase,
  onHoverSuitcase,
  onSelectSuitcase,
  previewSelectionId = null,
  activeTabId,
  variant = 'standalone',
}) => {
  const globalStats = useMemo(() => {
    const allItems = suitcases.flatMap((s) => s.suitcase_items ?? []);
    return getSuitcaseItemProgress(allItems);
  }, [suitcases]);
  const hoverSnapshotRef = useRef<string | null | undefined>(undefined);
  const aliveRef = useRef(true);
  const touchSelectionPendingRef = useRef(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const suitcaseIdsRef = useRef(suitcases.map((suitcase) => suitcase.id));
  suitcaseIdsRef.current = suitcases.map((suitcase) => suitcase.id);
  const onHoverRef = useRef(onHoverSuitcase);
  const onSelectRef = useRef(onSelectSuitcase);
  const previewSelectionIdRef = useRef(previewSelectionId);
  onHoverRef.current = onHoverSuitcase;
  onSelectRef.current = onSelectSuitcase;
  previewSelectionIdRef.current = previewSelectionId;

  useEffect(() => {
    aliveRef.current = true;
  }, []);

  const restorePreviewSelection = () => {
    if (!aliveRef.current || !onSelectRef.current || hoverSnapshotRef.current === undefined) return;
    const snapshot = hoverSnapshotRef.current;
    hoverSnapshotRef.current = undefined;
    if (snapshot !== null && !suitcaseIdsRef.current.includes(snapshot)) {
      onHoverRef.current(null);
      return;
    }
    onHoverRef.current(snapshot);
  };

  useEffect(() => {
    if (onSelectSuitcase) return;
    if (hoverSnapshotRef.current === undefined) return;
    hoverSnapshotRef.current = undefined;
    if (aliveRef.current) onHoverRef.current(null);
  }, [onSelectSuitcase]);

  const pointerStillInsideGrid = (next: EventTarget | null, grid: HTMLElement | null) => {
    if (!(next instanceof Node) || !next.isConnected) return false;
    return grid?.contains(next) ?? false;
  };

  useEffect(() => {
    if (suitcases.length === 0) return;
    const grid = gridRef.current;
    if (!grid) return;
    const onLeave = (event: PointerEvent) => {
      if (!onSelectRef.current) {
        if (aliveRef.current) onHoverRef.current(null);
        return;
      }
      const next = event.relatedTarget;
      if (next instanceof Node && next.isConnected && grid.contains(next)) return;
      if (touchSelectionPendingRef.current) return;
      if (!aliveRef.current || hoverSnapshotRef.current === undefined) return;
      const snapshot = hoverSnapshotRef.current;
      if (snapshot !== null && !suitcaseIdsRef.current.includes(snapshot)) {
        hoverSnapshotRef.current = undefined;
        onHoverRef.current(null);
        return;
      }
      hoverSnapshotRef.current = undefined;
      onHoverRef.current(snapshot);
    };
    grid.addEventListener('pointerleave', onLeave);
    return () => {
      grid.removeEventListener('pointerleave', onLeave);
      if (!aliveRef.current) return;
      if (touchSelectionPendingRef.current) return;
      if (hoverSnapshotRef.current === undefined) return;
      const snapshot = hoverSnapshotRef.current;
      if (snapshot !== null && !suitcaseIdsRef.current.includes(snapshot)) {
        hoverSnapshotRef.current = undefined;
        onHoverRef.current(null);
        return;
      }
      hoverSnapshotRef.current = undefined;
      onHoverRef.current(snapshot);
    };
  }, [suitcases.length]);

  useEffect(() => {
    return () => {
      aliveRef.current = false;
    };
  }, []);

  if (suitcases.length === 0) return null;

  const suitcaseGridClass = suitcases.length === 2 ? 'grid-cols-2' : 'grid-cols-1';
  const isEmbedded = variant === 'embedded';

  const progressGrid = (
    <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2 sm:gap-3 lg:gap-4 items-stretch min-w-0 w-full">
      <SuitcaseToolbarProgressBox
        checkedCount={globalStats.checked}
        totalCount={globalStats.total}
        progressPerc={globalStats.percentage}
        variant="panels"
        panelsBgClassName="bg-slate-800/40"
        className="w-full h-full min-w-0"
        mobileSingleRow
      />

      <div
        ref={gridRef}
        className={`grid ${suitcaseGridClass} gap-2 min-w-0 min-h-0 ${
          suitcases.length > 2
            ? 'max-h-36 overflow-y-auto custom-scrollbar pr-0.5 sm:max-h-40 lg:max-h-40'
            : ''
        }`}
      >
        {suitcases.map((s) => {
          const { percentage: perc } = getSuitcaseItemProgress(s.suitcase_items);
          const isActive = activeTabId === s.id;

          const dotClass = `w-1.5 h-1.5 rounded-full shrink-0 ${
            perc === 100
              ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]'
              : 'bg-indigo-500 shadow-[0_0_8px_rgba(99,102,241,0.5)]'
          }`;

          return (
            <button
              type="button"
              key={s.id}
              aria-pressed={onSelectSuitcase ? previewSelectionId === s.id : undefined}
              aria-current={isActive ? 'true' : undefined}
              onClick={() => {
                touchSelectionPendingRef.current = false;
                if (onSelectSuitcase) {
                  if (hoverSnapshotRef.current !== undefined) {
                    hoverSnapshotRef.current = s.id;
                  }
                  onSelectSuitcase(s.id);
                  return;
                }
                onOpenSuitcase(s.id);
              }}
              onPointerEnter={() => {
                if (!onSelectRef.current) {
                  onHoverRef.current(s.id);
                  return;
                }
                if (hoverSnapshotRef.current === undefined) {
                  hoverSnapshotRef.current = previewSelectionIdRef.current;
                }
                onHoverRef.current(s.id);
              }}
              onPointerUp={(event) => {
                if (event.pointerType !== 'touch' || !onSelectRef.current) return;
                touchSelectionPendingRef.current = true;
              }}
              onPointerCancel={(event) => {
                touchSelectionPendingRef.current = false;
                if (event.pointerType === 'mouse' || !onSelectRef.current) return;
                restorePreviewSelection();
              }}
              onFocus={() => {
                if (!onSelectRef.current) return;
                if (hoverSnapshotRef.current === undefined) {
                  hoverSnapshotRef.current = previewSelectionIdRef.current;
                }
                onHoverRef.current(s.id);
              }}
              onBlur={(event) => {
                if (!onSelectRef.current) return;
                if (pointerStillInsideGrid(event.relatedTarget, gridRef.current)) return;
                restorePreviewSelection();
              }}
              className={`flex flex-col justify-center h-full rounded-xl border transition-all cursor-pointer px-2.5 py-1.5 min-h-11 lg:px-3 lg:py-2.5 lg:min-h-[4.5rem] text-left w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                isActive
                  ? 'bg-indigo-500/10 border-indigo-500/30 text-white'
                  : 'bg-slate-800/40 border-white/5 hover:border-white/10 hover:bg-slate-800/60 text-slate-400'
              }`}
            >
              {/* Mobile (<lg): nome + % su una riga, barra avanzamento sotto */}
              <div className="flex lg:hidden flex-col gap-1">
                <div className="flex items-center gap-2 min-w-0">
                  <div className={dotClass} />
                  <span className="text-[10px] font-bold leading-snug truncate flex-1 min-w-0">
                    {s.title}
                  </span>
                  <span className="text-[10px] font-black tabular-nums text-white shrink-0">
                    {perc}%
                  </span>
                </div>
                <SuitcaseAscentProgressIndicator progressPerc={perc} />
              </div>

              {/* Desktop (lg+): layout originale invariato */}
              <div className="hidden lg:flex lg:flex-col lg:gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className={dotClass} />
                  <span className="text-[10px] font-bold line-clamp-2 leading-snug flex-1 min-w-0">
                    {s.title}
                  </span>
                </div>
                <span className="text-[10px] font-black tabular-nums text-white self-end">
                  {perc}%
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );

  if (isEmbedded) {
    return <div className="w-full shrink-0 animate-in fade-in duration-500">{progressGrid}</div>;
  }

  return (
    <div className="bg-slate-950/30 backdrop-blur-md rounded-2xl border border-white/10 p-2 sm:p-4 w-full flex flex-col animate-in fade-in zoom-in duration-500">
      <div className="flex items-center gap-3 mb-1 sm:mb-2 px-1 shrink-0 min-h-[36px]">
        <div className="w-1 h-5 bg-amber-500 rounded-full shrink-0" />
        <h3 className="text-[11px] font-black text-amber-500 uppercase tracking-[0.2em]">
          Avanzamento Valigia
        </h3>
      </div>
      {progressGrid}
    </div>
  );
};
