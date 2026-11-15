import type React from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Z_POPOVER } from '@/constants/zIndex';
import { type AnchoredAlign, useAnchoredPortalPosition } from '@/hooks/useAnchoredPortalPosition';
import { useGlobalModalEscape } from '@/hooks/useGlobalModalEscape';

export interface AnchoredPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
  align?: AnchoredAlign;
  className?: string;
  /** Merged after the measured position. `z-index` remains `Z_POPOVER`. */
  style?: React.CSSProperties;
  /** Optional layout boundary — popover is clamped inside this element (and the viewport). */
  boundaryRef?: React.RefObject<HTMLElement | null>;
  /** Register close on ESC via LIFO stack (default true). */
  closeOnEscape?: boolean;
  /** Close when pointer down occurs outside popover + anchor (default true). */
  closeOnClickOutside?: boolean;
  role?: 'dialog' | 'menu' | 'tooltip' | 'listbox';
  onMouseEnter?: React.MouseEventHandler<HTMLDivElement>;
  onMouseLeave?: React.MouseEventHandler<HTMLDivElement>;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  /**
   * Ref mutabile del pannello portalato, per il coordinamento del focus con la modale padre.
   * Va creato con `useRef<HTMLDivElement | null>(null)`: è il sovraccarico di @types/react 18
   * che rende `current` scrivibile.
   */
  panelRef?: React.MutableRefObject<HTMLDivElement | null>;
}

/**
 * Portaled floating popover — shared pattern with CustomCalendar.
 * portal + fixed + anchorRef + getBoundingClientRect.
 * NO backdrop. NO raw keydown listeners.
 */
export const AnchoredPopover: React.FC<AnchoredPopoverProps> = ({
  isOpen,
  onClose,
  anchorRef,
  children,
  align = 'right',
  className = '',
  style,
  boundaryRef,
  closeOnEscape = true,
  closeOnClickOutside = true,
  role = 'dialog',
  onMouseEnter,
  onMouseLeave,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledby,
  'aria-describedby': ariaDescribedby,
  panelRef,
}) => {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const setPopoverRef = useCallback(
    (node: HTMLDivElement | null) => {
      popoverRef.current = node;
      if (panelRef) {
        panelRef.current = node;
      }
    },
    [panelRef],
  );
  const { position, ready, remeasure } = useAnchoredPortalPosition(
    anchorRef,
    isOpen,
    align,
    undefined,
    popoverRef,
    boundaryRef,
  );

  useGlobalModalEscape(isOpen && closeOnEscape, onClose);

  // Misurazione DETERMINISTICA: appena il portale è montato (position calcolata + ref popolato),
  // ricalcoliamo sincronamente PRIMA del paint. Così `ready` diventa true subito, senza dipendere
  // dalla corsa con il requestAnimationFrame: il popover non resta mai bloccato invisibile e appare
  // già nella posizione finale clampata (nessuno "scatto", nessun taglio ai bordi su mobile).
  useLayoutEffect(() => {
    if (isOpen && position && !ready && popoverRef.current) {
      remeasure();
    }
  }, [isOpen, position, ready, remeasure]);

  useEffect(() => {
    if (!isOpen || !closeOnClickOutside) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    return () => document.removeEventListener('pointerdown', handlePointerDown, true);
  }, [isOpen, closeOnClickOutside, onClose, anchorRef]);

  if (!isOpen || !position || typeof document === 'undefined') return null;

  const panelClassName = `fixed ${align === 'center' ? '-translate-x-1/2' : ''} ${ready ? 'animate-in fade-in zoom-in-95' : 'opacity-0 pointer-events-none'} ${className}`;
  const panelStyle: React.CSSProperties = { ...position, ...style, zIndex: Z_POPOVER };

  // Ruoli ARIA espliciti per branch: Biome analizza staticamente role/aria-* (non prop dinamiche).
  let panel: React.ReactNode;
  switch (role) {
    case 'menu':
      panel = (
        <div
          ref={setPopoverRef}
          role="menu"
          aria-label={ariaLabel}
          className={panelClassName}
          style={panelStyle}
        >
          {children}
        </div>
      );
      break;
    case 'listbox':
      panel = (
        <div
          ref={setPopoverRef}
          role="listbox"
          aria-label={ariaLabel}
          className={panelClassName}
          style={panelStyle}
        >
          {children}
        </div>
      );
      break;
    case 'tooltip':
      panel = (
        <div
          ref={setPopoverRef}
          role="tooltip"
          aria-label={ariaLabel}
          className={panelClassName}
          style={panelStyle}
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
        >
          {children}
        </div>
      );
      break;
    default:
      panel = (
        <div
          ref={setPopoverRef}
          role="dialog"
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledby}
          aria-describedby={ariaDescribedby}
          className={panelClassName}
          style={panelStyle}
        >
          {children}
        </div>
      );
      break;
  }

  // Finché la posizione non è "finale" (clamp/flip applicati dal posizionatore), il popover resta
  // montato ma invisibile: viene misurato a layout completo (offsetWidth ignora opacity) e rivelato
  // con l'animazione d'ingresso direttamente nella posizione corretta, senza scatti né tagli.
  return createPortal(panel, document.body);
};
