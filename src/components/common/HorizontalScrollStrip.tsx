import { ChevronLeft, ChevronRight } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

const SCROLL_STEP_PX = 120;

interface HorizontalScrollStripSharedProps {
  children: React.ReactNode;
  /** Contenuto fisso a sinistra (es. pulsante +) */
  leading?: React.ReactNode;
  /** Contenuto fisso a destra */
  trailing?: React.ReactNode;
  className?: string;
  scrollClassName?: string;
  /** Classi opzionali per i pulsanti freccia (desktop) */
  arrowClassName?: string;
  /**
   * Disabilita la freccia quando il contenuto non può scorrere in quella direzione.
   * Lo scorrimento resta di 120px: fluido, oppure immediato se l'utente riduce il movimento.
   */
  disableArrowsAtBounds?: boolean;
  showArrows?: boolean;
  /**
   * Ref mutabile del contenitore che scorre. I chiamanti usano
   * `useRef<HTMLDivElement | null>(null)`.
   */
  scrollRef?: { current: HTMLDivElement | null };
}

type HorizontalScrollStripGroupProps = HorizontalScrollStripSharedProps & {
  scrollRole?: 'group';
  ariaLabel?: string;
  ariaOwns?: never;
};

type HorizontalScrollStripTabListProps = HorizontalScrollStripSharedProps & {
  scrollRole: 'tablist';
  ariaLabel: string;
  /** Id delle schede renderizzate, separati da spazio. */
  ariaOwns: string;
};

export type HorizontalScrollStripProps =
  | HorizontalScrollStripGroupProps
  | HorizontalScrollStripTabListProps;

/**
 * Fascia scrollabile orizzontale con frecce opzionali (desktop).
 * Su tablet/mobile le frecce sono nascoste: swipe nativo.
 */
export const HorizontalScrollStrip: React.FC<HorizontalScrollStripProps> = ({
  children,
  leading,
  trailing,
  className = '',
  scrollClassName = '',
  arrowClassName = 'hidden lg:inline-flex items-center justify-center self-center p-0.5 text-slate-500 hover:text-white shrink-0',
  disableArrowsAtBounds = false,
  showArrows = true,
  ariaLabel,
  scrollRole = 'group',
  ariaOwns,
  scrollRef: externalScrollRef,
}) => {
  const label = ariaLabel?.trim() ?? '';
  const ownedIds =
    scrollRole === 'tablist'
      ? [...new Set((ariaOwns ?? '').split(/\s+/).filter(Boolean))].join(' ')
      : '';
  const isTabList = scrollRole === 'tablist' && label.length > 0 && ownedIds.length > 0;
  const scrollNodeRef = useRef<HTMLDivElement | null>(null);
  const [scrollNode, setScrollNode] = useState<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const assignScrollNode = useCallback(
    (node: HTMLDivElement | null) => {
      scrollNodeRef.current = node;
      if (externalScrollRef) externalScrollRef.current = node;
      setScrollNode((current) => (current === node ? current : node));
    },
    [externalScrollRef],
  );

  useEffect(() => {
    const external = externalScrollRef;
    return () => {
      if (external && external.current === scrollNodeRef.current) {
        external.current = null;
      }
    };
  }, [externalScrollRef]);

  useEffect(() => {
    if (!disableArrowsAtBounds || !scrollNode) return;

    const update = () => {
      const remaining = scrollNode.scrollWidth - scrollNode.clientWidth - scrollNode.scrollLeft;
      const nextLeft = scrollNode.scrollLeft > 1;
      const nextRight = remaining > 1;
      setCanScrollLeft((current) => (current === nextLeft ? current : nextLeft));
      setCanScrollRight((current) => (current === nextRight ? current : nextRight));
    };

    let active = true;
    const measure = () => {
      if (!active) return;
      update();
    };
    const observer = new ResizeObserver(measure);
    const observed = new Set<Element>();
    const syncDirectChildren = () => {
      const next = new Set<Element>([scrollNode, ...scrollNode.children]);
      for (const node of observed) {
        if (!next.has(node)) observer.unobserve(node);
      }
      for (const node of next) {
        if (!observed.has(node)) observer.observe(node);
      }
      observed.clear();
      for (const node of next) observed.add(node);
    };
    const onMutation = (records: MutationRecord[]) => {
      if (!active) return;
      if (records.some((record) => record.type === 'childList' && record.target === scrollNode)) {
        syncDirectChildren();
      }
      measure();
    };

    syncDirectChildren();
    measure();
    scrollNode.addEventListener('scroll', measure, { passive: true });
    const mutations = new MutationObserver(onMutation);
    mutations.observe(scrollNode, { childList: true, subtree: true, characterData: true });

    return () => {
      active = false;
      scrollNode.removeEventListener('scroll', measure);
      observer.disconnect();
      mutations.disconnect();
    };
  }, [disableArrowsAtBounds, scrollNode]);

  useEffect(() => {
    if (!scrollNode) return;
    const revealFocusedChild = (event: FocusEvent) => {
      const target = event.target;
      if (
        !(target instanceof HTMLElement) ||
        target === scrollNode ||
        !scrollNode.contains(target)
      ) {
        return;
      }
      const targetRect = target.getBoundingClientRect();
      const stripRect = scrollNode.getBoundingClientRect();
      if (targetRect.left < stripRect.left) {
        scrollNode.scrollLeft -= stripRect.left - targetRect.left;
      } else if (targetRect.right > stripRect.right) {
        scrollNode.scrollLeft += targetRect.right - stripRect.right;
      }
    };
    scrollNode.addEventListener('focusin', revealFocusedChild);
    return () => scrollNode.removeEventListener('focusin', revealFocusedChild);
  }, [scrollNode]);

  const scrollBy = useCallback((direction: 'left' | 'right') => {
    const el = scrollNodeRef.current;
    if (!el) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({
      left: direction === 'left' ? -SCROLL_STEP_PX : SCROLL_STEP_PX,
      behavior: reduceMotion ? 'auto' : 'smooth',
    });
  }, []);

  return (
    <div className={`flex items-center gap-1 min-w-0 ${className}`}>
      {leading}

      {showArrows && (
        <button
          type="button"
          onClick={() => scrollBy('left')}
          className={`${arrowClassName} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-200`}
          aria-label="Scorri a sinistra"
          disabled={disableArrowsAtBounds && !canScrollLeft}
        >
          <ChevronLeft className="block w-3 h-3 shrink-0" aria-hidden />
        </button>
      )}

      <div
        ref={assignScrollNode}
        className={`flex flex-1 min-w-0 items-center gap-1 overflow-x-auto scroll-smooth scrollbar-hide motion-reduce:scroll-auto [scroll-padding-inline:4px] [-webkit-overflow-scrolling:touch] ${scrollClassName}`}
        {...(isTabList ? {} : { role: 'group', ...(label ? { 'aria-label': label } : {}) })}
      >
        {children}
      </div>
      {isTabList ? (
        <div role="tablist" aria-label={label} aria-owns={ownedIds} className="sr-only" />
      ) : null}

      {showArrows && (
        <button
          type="button"
          onClick={() => scrollBy('right')}
          className={`${arrowClassName} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-200`}
          aria-label="Scorri a destra"
          disabled={disableArrowsAtBounds && !canScrollRight}
        >
          <ChevronRight className="block w-3 h-3 shrink-0" aria-hidden />
        </button>
      )}

      {trailing}
    </div>
  );
};

HorizontalScrollStrip.displayName = 'HorizontalScrollStrip';
