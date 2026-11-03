import { useEffect, useRef } from 'react';
import { CITY_CATALOG_UNAVAILABLE_MESSAGE } from '@/constants/cityCatalogUnavailable';
import { Z_MODAL } from '@/constants/zIndex';
import { useDialogFocusTrap } from '@/hooks/useDialogFocusTrap';

interface CityCatalogUnavailableNoticeProps {
  onBack: () => void;
}

/** Messaggio unico di Appendice Q.2. Non mostra il catalogo della città. */
export const CityCatalogUnavailableNotice = ({ onBack }: CityCatalogUnavailableNoticeProps) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const previous = document.activeElement;
    returnFocusRef.current = previous instanceof HTMLElement ? previous : null;
    return () => {
      returnFocusRef.current?.focus();
    };
  }, []);

  useDialogFocusTrap(true, dialogRef, false);

  return (
    <div
      ref={dialogRef}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="city-catalog-unavailable-title"
      aria-describedby="city-catalog-unavailable-body"
      tabIndex={-1}
      className="fixed inset-0 flex items-end justify-center bg-black/80 p-4 sm:items-center"
      style={{ zIndex: Z_MODAL }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onBack();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-950 p-6 shadow-2xl">
        <h2 id="city-catalog-unavailable-title" className="text-lg font-bold text-white">
          Contenuto non disponibile
        </h2>
        <p
          id="city-catalog-unavailable-body"
          className="mt-4 text-sm leading-relaxed text-slate-200"
        >
          {CITY_CATALOG_UNAVAILABLE_MESSAGE}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-6 min-h-11 w-full rounded-xl bg-slate-800 px-4 py-3 text-xs font-bold uppercase text-white hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          Torna indietro
        </button>
      </div>
    </div>
  );
};
