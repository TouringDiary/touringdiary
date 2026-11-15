import { useLayoutEffect, useRef, useState } from 'react';

const SHRINK_RATIO = 0.85;
/**
 * Altezze piene già confermate, per orientamento.
 * Un'istanza non scrive qui il primo campione se non può sapere se la tastiera è aperta.
 */
const confirmedBaselines = new Map<string, number>();

function listenMediaQuery(query: MediaQueryList, listener: () => void): () => void {
  if (typeof query.addEventListener === 'function') {
    query.addEventListener('change', listener);
    return () => query.removeEventListener('change', listener);
  }
  const legacy = query as MediaQueryList & {
    addListener?: (onChange: () => void) => void;
    removeListener?: (onChange: () => void) => void;
  };
  legacy.addListener?.(listener);
  return () => legacy.removeListener?.(listener);
}

function orientationKey(): string {
  const type = window.screen?.orientation?.type;
  if (type === 'portrait-primary' || type === 'portrait-secondary') return 'portrait';
  if (type === 'landscape-primary' || type === 'landscape-secondary') return 'landscape';
  return window.matchMedia('(orientation: portrait)').matches ? 'portrait' : 'landscape';
}

interface InsetSnapshot {
  generation: number;
  inset: number;
}

/**
 * Pixel di sovrapposizione della tastiera virtuale sul layout.
 * `0` se la variazione è sotto la soglia (barra URL, split view) oppure se,
 * alla prima attivazione con tastiera già aperta in `resizes-content`,
 * non esiste ancora un'altezza piena confermata: in quel caso l'inset non è attendibile.
 *
 * - `interactive-widget=resizes-content`: `innerHeight` si riduce rispetto all'altezza piena.
 * - overlay: `visualViewport` lascia un varco sotto il layout, misurabile senza baseline.
 */
export function useVirtualKeyboardInset(enabled: boolean): number {
  const generation = useRef(0);
  const [snapshot, setSnapshot] = useState<InsetSnapshot | null>(null);

  useLayoutEffect(() => {
    const generationId = generation.current + 1;
    generation.current = generationId;
    if (!enabled) {
      setSnapshot(null);
      return;
    }

    let candidate: number | null = null;

    const publish = (next: number) => {
      if (generation.current !== generationId) return;
      setSnapshot((current) => {
        if (generation.current !== generationId) return current;
        return current?.generation === generationId && current.inset === next
          ? current
          : { generation: generationId, inset: next };
      });
    };

    const sync = () => {
      if (generation.current !== generationId) return;
      const key = orientationKey();
      const layoutH = window.innerHeight;
      const visualViewport = window.visualViewport;
      const visualH = visualViewport?.height ?? layoutH;
      const offsetTop = visualViewport?.offsetTop ?? 0;
      const visualShrunk = visualH < layoutH * SHRINK_RATIO;
      const confirmed = confirmedBaselines.get(key);

      if (visualShrunk) {
        const overlayInset = Math.max(0, layoutH - offsetTop - visualH);
        const layoutInset = confirmed == null ? 0 : Math.max(0, confirmed - layoutH);
        publish(Math.max(overlayInset, layoutInset));
        return;
      }

      if (confirmed == null) {
        if (candidate == null) {
          candidate = layoutH;
          publish(0);
          return;
        }
        if (layoutH > candidate) {
          if (generation.current !== generationId) return;
          confirmedBaselines.set(key, layoutH);
          candidate = null;
          publish(0);
          return;
        }
        if (layoutH < candidate * SHRINK_RATIO) {
          if (generation.current !== generationId) return;
          confirmedBaselines.set(key, candidate);
          publish(Math.max(0, candidate - layoutH));
          return;
        }
        candidate = layoutH;
        publish(0);
        return;
      }

      if (layoutH > confirmed) {
        if (generation.current !== generationId) return;
        confirmedBaselines.set(key, layoutH);
        publish(0);
        return;
      }
      const layoutShrunk = layoutH < confirmed * SHRINK_RATIO;
      publish(layoutShrunk ? Math.max(0, confirmed - layoutH) : 0);
      if (!layoutShrunk && generation.current === generationId) {
        confirmedBaselines.set(key, layoutH);
      }
    };

    sync();
    window.addEventListener('resize', sync);
    const visualViewport = window.visualViewport;
    visualViewport?.addEventListener('resize', sync);
    visualViewport?.addEventListener('scroll', sync);
    const screenOrientation = window.screen?.orientation;
    screenOrientation?.addEventListener?.('change', sync);
    const portraitQuery = window.matchMedia('(orientation: portrait)');
    const stopPortraitQuery = listenMediaQuery(portraitQuery, sync);

    return () => {
      if (generation.current === generationId) generation.current += 1;
      window.removeEventListener('resize', sync);
      visualViewport?.removeEventListener('resize', sync);
      visualViewport?.removeEventListener('scroll', sync);
      screenOrientation?.removeEventListener?.('change', sync);
      stopPortraitQuery();
    };
  }, [enabled]);

  if (!enabled || snapshot == null || snapshot.generation !== generation.current) return 0;
  return snapshot.inset;
}

/** True when `useVirtualKeyboardInset` reports a real soft-keyboard overlap. */
export function useVirtualKeyboardOpen(enabled: boolean): boolean {
  return useVirtualKeyboardInset(enabled) > 0;
}
