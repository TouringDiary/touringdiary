import { Footprints, PlusCircle, Sparkles } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { QuoteText } from '@/components/common/QuoteText';
import { useMobileCompact } from '@/hooks/ui/useMobileCompact';
import { DIARY_QUOTE_ROW_REM, quoteBlockRows } from '@/utils/quoteText';
import { useDynamicContent } from '../../../hooks/useDynamicContent';

const DIARY_QUOTE_FALLBACK =
  'Ogni viaggio lo vivi tre volte:\nquando lo sogni, quando lo vivi e quando lo ricordi.';

interface DiaryEmptyStateProps {
  isDraggingOver?: boolean;
}

export const DiaryEmptyState = ({ isDraggingOver }: DiaryEmptyStateProps) => {
  // COSTANTI MATEMATICHE PER GRIGLIA SFONDO (Background è 1.75rem = h-7)
  // Ogni elemento DEVE essere un multiplo esatto di h-7 per non sfasare le righe successive.
  const ROW_H = 'h-7'; // 1.75rem (Singola riga)
  const DOUBLE_ROW = 'h-14'; // 3.5rem  (Doppia riga)
  const TRIPLE_ROW = 'h-[5.25rem]'; // 5.25rem (Tripla riga)

  // Classe base per centrare il contenuto nel "rigo"
  const CENTERED_ROW = 'w-full flex items-center justify-center relative';

  const isMobile = useMobileCompact();
  const badgeConfig = useDynamicContent('diary_badge', isMobile);
  const quoteConfig = useDynamicContent('diary_quote', isMobile);
  const ctaConfig = useDynamicContent('diary_cta', isMobile);
  const footerConfig = useDynamicContent('diary_footer', isMobile);
  const quoteText = quoteConfig.text || DIARY_QUOTE_FALLBACK;
  const quoteRef = useRef<HTMLHeadingElement>(null);
  const [quoteRows, setQuoteRows] = useState(() => quoteBlockRows(quoteText));

  useLayoutEffect(() => {
    const node = quoteRef.current;
    if (!node) return;

    const measure = () => {
      const rootSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      const fallbackRowPx = DIARY_QUOTE_ROW_REM * (Number.isFinite(rootSize) ? rootSize : 16);
      const parsedLine = Number.parseFloat(getComputedStyle(node).lineHeight);
      const rowPx = Number.isFinite(parsedLine) && parsedLine > 0 ? parsedLine : fallbackRowPx;
      const wrappedRows = Math.ceil(node.scrollHeight / rowPx - 0.01);
      const next = Math.max(quoteBlockRows(quoteText), wrappedRows);
      setQuoteRows((current) => (current === next ? current : next));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    if (node.parentElement) observer.observe(node.parentElement);
    return () => observer.disconnect();
  }, [quoteText]);

  return (
    <div className="min-h-full flex flex-col items-center pointer-events-none select-none w-full pb-8">
      {/* 1. SPAZIO INIZIALE (1 RIGA) */}
      <div className={ROW_H}></div>

      {/* 2. BADGE GRATIS (2 RIGHE) */}
      {/* Usiamo 2 righe per dare aria sopra e sotto senza rompere il ritmo */}
      <div className={`${DOUBLE_ROW} ${CENTERED_ROW}`}>
        <div className="relative group cursor-default pointer-events-auto">
          <span className="relative inline-flex items-center gap-2 px-6 py-1.5 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 text-white shadow-[0_0_20px_rgba(245,158,11,0.6)] animate-pulse border border-orange-300">
            <Sparkles className="w-3.5 h-3.5 text-white" />
            <span className={`${badgeConfig.style} leading-none`}>
              {badgeConfig.text || 'GRATIS'}
            </span>
            <Sparkles className="w-3.5 h-3.5 text-white" />
          </span>
        </div>
      </div>

      {/* 3. SPAZIO (1 RIGA) */}
      <div className={ROW_H}></div>

      {/* 4. QUOTE — multipli di 1,75rem. Le righe includono a capo e wrapping reale. */}
      <div
        className={`${CENTERED_ROW} px-4 text-center items-end`}
        style={{ height: `${quoteRows * DIARY_QUOTE_ROW_REM}rem` }}
      >
        <h3
          ref={quoteRef}
          className={`${quoteConfig.style} w-full whitespace-pre-line text-center`}
          style={{ lineHeight: `${DIARY_QUOTE_ROW_REM}rem` }}
        >
          <QuoteText text={quoteText} />
        </h3>
      </div>

      {/* 5. SPAZIO (1 RIGA) */}
      <div className={ROW_H}></div>

      {/* 6. ICONA (3 RIGHE) */}
      <div className={`${TRIPLE_ROW} ${CENTERED_ROW} shrink-0`}>
        <div className="h-16 w-16 rounded-full border-2 border-dashed border-slate-400/40 flex items-center justify-center bg-white/20 backdrop-blur-sm shadow-inner">
          <Footprints className="w-8 h-8 text-slate-400" />
        </div>
      </div>

      {/* 7. SPAZIO (1 RIGA) */}
      <div className={ROW_H}></div>

      {/* 8. CTA PRINCIPALE (1 RIGA) */}
      <div className={`${ROW_H} ${CENTERED_ROW}`}>
        <p className={`${ctaConfig.style} leading-none pt-1`}>
          {ctaConfig.text || 'ANNOTA QUI IL TUO SOGNO'}
        </p>
      </div>

      {/* 9. SPAZIO (1 RIGA) */}
      <div className={ROW_H}></div>

      {/* 10. FOOTER ISTRUZIONI (1 RIGA) */}
      <div className={`${ROW_H} ${CENTERED_ROW}`}>
        <div className="w-full max-w-md flex items-center justify-center">
          <p className={`${footerConfig.style} leading-none text-center whitespace-pre-line pt-1`}>
            {footerConfig.text || 'Trascina qui le tappe'}
          </p>
        </div>
      </div>

      {/* Drop Zone Overlay (Appare solo durante il drag) */}
      {isDraggingOver && (
        <div className="absolute inset-0 flex items-center justify-center bg-indigo-50/50 z-floating-panel backdrop-blur-[1px]">
          <div className="bg-indigo-600 text-white px-8 py-4 rounded-2xl shadow-2xl font-bold uppercase tracking-widest text-sm border-2 border-white/50 whitespace-nowrap flex items-center gap-3 animate-bounce">
            <PlusCircle className="w-6 h-6" /> Rilascia per aggiungere
          </div>
        </div>
      )}
    </div>
  );
};
