import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Layers,
  MapPin,
  Navigation,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CloseButton } from '@/components/ui/controls/CloseButton';
import { GEO_CONFIG } from '@/constants/geoConfig';
import { Z_MODAL, Z_OVERLAY } from '@/constants/zIndex';
import { FOUNDATION_STYLE_KEYS } from '@/data/system/foundationSettingsCatalog';
import { useFoundationStyles } from '@/hooks/useFoundationStyles';
import { useGlobalModalEscape } from '@/hooks/useGlobalModalEscape';
import { calculateDistance } from '../../services/geo';
import type { CityDetails, CitySummary } from '../../types/index';
import { ImageWithFallback } from '../common/ImageWithFallback';

/** Scala raggio d'azione (km) — min/step UI; max = SoT dominio GEO_CONFIG.SEARCH_RADIUS_MAX. */
const DISTANCE_MIN_KM = 5;
const DISTANCE_MAX_KM = GEO_CONFIG.SEARCH_RADIUS_MAX;
const DISTANCE_STEP_KM = 5;
const DISTANCE_TICK_COUNT = (DISTANCE_MAX_KM - DISTANCE_MIN_KM) / DISTANCE_STEP_KM + 1;

interface Props {
  isOpen: boolean;
  onClose: () => void;
  currentCity: CityDetails;
  onSelectCity: (id: string) => void;
  liveManifest: CitySummary[];
  onToggleMerge?: (isActive: boolean, radius: number, selectedCityIds: string[]) => void;
  isMergeActive?: boolean;
}

export const ProvinceModal = ({
  isOpen,
  onClose,
  currentCity,
  onSelectCity,
  liveManifest,
  onToggleMerge,
  isMergeActive = false,
}: Props) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef({
    isDown: false,
    startX: 0,
    scrollLeft: 0,
    isDragging: false,
  });
  /** Tap vs scroll/drag on city cards (mouse + touch + stylus); window listeners avoid stealing native scroll. */
  const cardPointerRef = useRef({ x: 0, y: 0, dragged: false });
  const cardPointerCleanupRef = useRef<(() => void) | null>(null);
  const [isGrabbing, setIsGrabbing] = useState(false);

  const [maxDistance, setMaxDistance] = useState(GEO_CONFIG.SEARCH_RADIUS_DEFAULT);
  const [mergeEnabled, setMergeEnabled] = useState(isMergeActive);
  // Selezione città per la fusione: di default TUTTE selezionate. Tracciamo le sole
  // città DESELEZIONATE, così le nuove città che entrano nel raggio restano incluse.
  const [deselectedIds, setDeselectedIds] = useState<Set<string>>(() => new Set());

  // Dim locale SoT (Foundation): ProvinceModal è fuori ModalManager → FocusOverlay non applica modalDim.
  const overlayShell = useFoundationStyles(FOUNDATION_STYLE_KEYS.modalOverlay);

  // Apertura / cambio città / cambio raggio → selezione riallineata (tutte incluse).
  // Pattern React: adjust state during render when epoch changes (no void / no deps fittizie).
  const mergeSelectionEpoch = `${isOpen ? '1' : '0'}|${currentCity?.id ?? ''}|${maxDistance}`;
  const [appliedMergeSelectionEpoch, setAppliedMergeSelectionEpoch] = useState(mergeSelectionEpoch);
  if (mergeSelectionEpoch !== appliedMergeSelectionEpoch) {
    setAppliedMergeSelectionEpoch(mergeSelectionEpoch);
    setDeselectedIds(new Set());
  }

  // isMergeActive può arrivare da isVirtual (CityDetailContent): riallinea all'apertura/cambio prop.
  useEffect(() => {
    if (!isOpen) return;
    setMergeEnabled(isMergeActive);
  }, [isOpen, isMergeActive]);

  const nearbyCities = useMemo(() => {
    if (!currentCity || !liveManifest) return [];

    // 1. Validazione Coordinate Origine (Se sono 0,0 non possiamo calcolare nulla)
    if (!currentCity.coords || (currentCity.coords.lat === 0 && currentCity.coords.lng === 0)) {
      return [];
    }

    return (
      liveManifest
        .filter((c) => c.id !== currentCity.id)
        // 2. Validazione Coordinate Destinazione (Escludi città con coord 0,0 o nulle)
        .filter((c) => c.coords && (c.coords.lat !== 0 || c.coords.lng !== 0))
        .map((c) => {
          const dist = calculateDistance(
            currentCity.coords.lat,
            currentCity.coords.lng,
            c.coords.lat,
            c.coords.lng,
          );
          return { ...c, distance: dist };
        })
        // 3. Filtro Raggio:
        // - distance <= maxDistance
        // - distance > 0.1 (Evita falsi positivi di calcolo o città sovrapposte erroneamente)
        .filter((c) => c.distance <= maxDistance && c.distance > 0.1)
        .sort((a, b) => a.distance - b.distance)
    );
  }, [currentCity, liveManifest, maxDistance]);

  const scroll = (direction: 'left' | 'right') => {
    if (scrollRef.current) {
      scrollRef.current.scrollBy({ left: direction === 'left' ? -320 : 320, behavior: 'smooth' });
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!scrollRef.current) return;
    dragRef.current = {
      isDown: true,
      startX: e.pageX - scrollRef.current.offsetLeft,
      scrollLeft: scrollRef.current.scrollLeft,
      isDragging: false,
    };
    setIsGrabbing(true);
  };
  const endMouseDrag = () => {
    dragRef.current.isDown = false;
    setIsGrabbing(false);
  };
  const handleMouseMove = (e: React.MouseEvent) => {
    const drag = dragRef.current;
    if (!drag.isDown || !scrollRef.current) return;
    e.preventDefault();
    const x = e.pageX - scrollRef.current.offsetLeft;
    const walk = (x - drag.startX) * 2;
    if (Math.abs(walk) > 5) drag.isDragging = true;
    scrollRef.current.scrollLeft = drag.scrollLeft - walk;
  };

  const isCitySelected = (cityId: string) => !deselectedIds.has(cityId);

  const toggleCitySelection = (cityId: string) => {
    setDeselectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(cityId)) next.delete(cityId);
      else next.add(cityId);
      return next;
    });
  };

  const handleCardClick = (cityId: string) => {
    if (dragRef.current.isDragging) {
      dragRef.current.isDragging = false;
      return;
    }
    if (cardPointerRef.current.dragged) return;
    // In Modalità Tutto Incluso il tap sulla card cura la selezione (non naviga).
    if (mergeEnabled) {
      toggleCitySelection(cityId);
      return;
    }
    onSelectCity(cityId);
    onClose();
  };

  /**
   * Track pointer on window so horizontal scroll past the card edge still marks `dragged`.
   * No setPointerCapture: keeps native touch scroll and desktop mouse-drag on the slider.
   */
  const beginCardPointerTracking = (e: React.PointerEvent<HTMLButtonElement>) => {
    cardPointerCleanupRef.current?.();
    cardPointerRef.current = {
      x: e.clientX,
      y: e.clientY,
      dragged: false,
    };
    const pointerId = e.pointerId;
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (cardPointerRef.current.dragged) return;
      const dx = Math.abs(ev.clientX - cardPointerRef.current.x);
      const dy = Math.abs(ev.clientY - cardPointerRef.current.y);
      if (dx > 10 || dy > 10) cardPointerRef.current.dragged = true;
    };
    const onEnd = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      cardPointerCleanupRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    cardPointerCleanupRef.current = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
  };

  const handleToggle = () => {
    // Aggiorna solo lo stato locale visivo
    setMergeEnabled(!mergeEnabled);
  };

  const handleConfirm = () => {
    // Applica la logica e chiude. La fusione esistente resta invariata:
    // cambia SOLO l'insieme di città passato (solo quelle selezionate).
    if (onToggleMerge) {
      const selectedCityIds = nearbyCities.filter((c) => !deselectedIds.has(c.id)).map((c) => c.id);
      onToggleMerge(mergeEnabled, maxDistance, selectedCityIds);
    }
    onClose();
  };

  useGlobalModalEscape(isOpen, onClose);

  useEffect(() => {
    return () => {
      cardPointerCleanupRef.current?.();
      cardPointerCleanupRef.current = null;
    };
  }, []);

  if (!isOpen) return null;

  // Altezza card sincronizzata per i bottoni laterali
  const cardHeightClass = 'h-[22rem] md:h-[26rem]';

  return createPortal(
    <div
      className={`td-modal-overlay ${overlayShell} !p-0 md:!p-4 pointer-events-auto`}
      style={{ zIndex: Z_OVERLAY }}
      role="presentation"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className="absolute inset-0 h-full w-full cursor-default border-0 bg-transparent p-0"
        onClick={onClose}
      />
      <style>{`
                .slider-distance {
                    -webkit-appearance: none;
                    appearance: none;
                    width: 100%;
                    height: 4px;
                    border-radius: 2px;
                    background: #1e293b;
                    outline: none;
                }
                /* Compass Icon SVG (Bussola) - Smaller Size (20px) — WebKit/Blink */
                .slider-distance::-webkit-slider-thumb {
                    -webkit-appearance: none;
                    appearance: none;
                    width: 24px;
                    height: 24px;
                    background-color: #0f172a;
                    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23f59e0b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='10'/%3E%3Cpolygon points='16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76' fill='%23f59e0b'/%3E%3C/svg%3E");
                    background-repeat: no-repeat;
                    background-position: center;
                    background-size: cover;
                    cursor: grab;
                    margin-top: -4px;
                    border-radius: 50%;
                    box-shadow: 0 0 10px rgba(245, 158, 11, 0.4);
                    transition: transform 0.1s;
                    border: 2px solid #1e293b;
                }
                .slider-distance::-webkit-slider-thumb:active { cursor: grabbing; transform: scale(1.2); }
                /* Firefox — stesso thumb compass */
                .slider-distance::-moz-range-track {
                    height: 4px;
                    border-radius: 2px;
                    background: #1e293b;
                    border: none;
                }
                .slider-distance::-moz-range-thumb {
                    width: 24px;
                    height: 24px;
                    background-color: #0f172a;
                    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23f59e0b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='10'/%3E%3Cpolygon points='16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76' fill='%23f59e0b'/%3E%3C/svg%3E");
                    background-repeat: no-repeat;
                    background-position: center;
                    background-size: cover;
                    cursor: grab;
                    border-radius: 50%;
                    box-shadow: 0 0 10px rgba(245, 158, 11, 0.4);
                    transition: transform 0.1s;
                    border: 2px solid #1e293b;
                }
                .slider-distance::-moz-range-thumb:active { cursor: grabbing; transform: scale(1.2); }
            `}</style>

      <div
        className="relative bg-[#020617] w-full max-w-7xl h-full md:h-auto md:max-h-[98vh] md:rounded-3xl border-0 md:border border-slate-700 shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-bottom-5 pointer-events-auto"
        style={{ zIndex: Z_MODAL }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="province-modal-title"
      >
        {/* HEADER */}
        <div className="flex justify-between items-center px-4 md:px-6 py-3 border-b border-slate-800 bg-[#020617] shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-slate-900 rounded-xl border border-slate-800 text-amber-500">
              <Navigation className="w-5 h-5 transform rotate-45" />
            </div>
            <div>
              <h2
                id="province-modal-title"
                className="text-base md:text-lg font-bold text-white uppercase tracking-wide"
              >
                Esplora Dintorni
              </h2>
              <p className="text-[9px] text-slate-500 font-bold uppercase tracking-widest">
                Partenza da {currentCity.name}
              </p>
            </div>
          </div>
          <CloseButton onClose={onClose} variant="primary" />
        </div>

        <div className="flex-1 overflow-y-auto p-4 md:p-6 custom-scrollbar bg-[#020617] flex flex-col relative">
          {/* TOP SECTION: RAGGIO & CONTROLLI */}
          <div className="flex flex-col xl:flex-row items-end justify-between gap-4 mb-2 w-full shrink-0">
            {/* LEFT: INFO TESTUALE INGRANDITA */}
            <div className="flex flex-col gap-1 w-full xl:w-auto self-start xl:self-center">
              <div className="flex items-baseline gap-2">
                <p className="text-xl md:text-3xl text-slate-200 font-light leading-tight whitespace-nowrap">
                  Raggio d'azione: <span className="text-white font-black">{maxDistance} km</span>
                </p>
              </div>
              <span className="text-base md:text-lg text-slate-500 font-bold tracking-wide">
                <strong className="text-indigo-400">{nearbyCities.length}</strong> città trovate
              </span>
            </div>

            {/* RIGHT: SLIDER ALLARGATO & RIDISEGNATO */}
            <div className="w-full xl:w-auto flex justify-end">
              <div className="w-full md:w-96 bg-slate-900 px-5 py-5 rounded-xl border border-slate-700 shadow-inner relative group flex flex-col justify-center">
                <div className="flex justify-between items-center text-[10px] font-bold text-slate-400 mb-3 tracking-widest absolute top-2 left-4 right-4">
                  <span className="text-amber-500 font-black">ESTENDI RAGGIO &gt;</span>
                </div>

                {/* MODIFICATO: Aggiunto pt-1 per spostare leggermente in basso la riga con i KM */}
                <div className="flex items-center gap-3 mt-3 pt-1">
                  <span className="text-[10px] font-bold text-slate-500 min-w-[30px]">
                    {DISTANCE_MIN_KM}KM
                  </span>
                  <div className="relative flex-1">
                    <input
                      type="range"
                      min={DISTANCE_MIN_KM}
                      max={DISTANCE_MAX_KM}
                      step={DISTANCE_STEP_KM}
                      value={maxDistance}
                      onChange={(e) => setMaxDistance(parseInt(e.target.value, 10))}
                      aria-label={`Raggio d'azione: ${maxDistance} chilometri`}
                      className="slider-distance w-full cursor-pointer relative z-floating-panel"
                    />
                    <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-1 flex justify-between pointer-events-none opacity-30 px-1">
                      {Array.from({ length: DISTANCE_TICK_COUNT }, (_slot, tick) => ({ tick })).map(
                        (item) => (
                          <div key={`dist-tick-${item.tick}`} className="w-px h-1.5 bg-slate-400" />
                        ),
                      )}
                    </div>
                  </div>
                  <span className="text-[10px] font-bold text-slate-500 min-w-[35px] text-right">
                    {DISTANCE_MAX_KM}KM
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* SEPARATOR 1 (TOP) */}
          <div className="h-px w-full bg-gradient-to-r from-transparent via-slate-700 to-transparent my-4 shrink-0"></div>

          {/* LISTA CITTÀ (CARDS) CON FRECCE LATERALI MIGLIORATE */}
          <div className="flex items-center gap-2 md:gap-4 shrink-0 mb-4">
            {/* LEFT ARROW - STYLED */}
            <button
              type="button"
              onClick={() => scroll('left')}
              className={`hidden md:flex items-center justify-center ${cardHeightClass} w-9 bg-slate-900 border border-slate-700 rounded-xl text-slate-400 hover:text-white hover:border-amber-500/50 hover:bg-slate-800 hover:shadow-lg hover:shadow-amber-900/20 transition-all active:scale-95 shrink-0 group/arrow`}
            >
              <ChevronLeft className="w-6 h-6 group-hover/arrow:-translate-x-0.5 transition-transform" />
            </button>

            <div className="flex-1 overflow-hidden min-w-0">
              {nearbyCities.length > 0 ? (
                <div
                  ref={scrollRef}
                  onMouseDown={handleMouseDown}
                  onMouseLeave={endMouseDrag}
                  onMouseUp={endMouseDrag}
                  onMouseMove={handleMouseMove}
                  className={`flex gap-4 overflow-x-auto pb-4 pt-1 scrollbar-hide snap-x ${isGrabbing ? 'cursor-grabbing snap-none' : 'cursor-grab snap-mandatory'}`}
                >
                  {nearbyCities.map((city) => {
                    const selected = isCitySelected(city.id);
                    return (
                      <button
                        type="button"
                        key={city.id}
                        onPointerDown={beginCardPointerTracking}
                        onClick={() => handleCardClick(city.id)}
                        aria-pressed={mergeEnabled ? selected : undefined}
                        aria-label={
                          mergeEnabled
                            ? selected
                              ? `Escludi ${city.name} dalla fusione`
                              : `Includi ${city.name} nella fusione`
                            : `Visita ${city.name}`
                        }
                        className={`snap-center flex-shrink-0 w-60 md:w-72 ${cardHeightClass} bg-slate-900 rounded-2xl border overflow-hidden cursor-pointer group transition-all hover:shadow-2xl hover:shadow-amber-900/10 relative flex flex-col hover:-translate-y-1 text-left p-0 ${mergeEnabled && !selected ? 'border-slate-800 opacity-40 grayscale' : mergeEnabled && selected ? 'border-indigo-500/60' : 'border-slate-800 hover:border-amber-500/50'}`}
                      >
                        {/* IMMAGINE CITTÀ */}
                        <div className="h-36 md:h-44 overflow-hidden relative border-b border-slate-800 shrink-0">
                          <ImageWithFallback
                            src={city.imageUrl}
                            alt=""
                            className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700 opacity-80 group-hover:opacity-100"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-slate-900 via-transparent to-transparent opacity-80"></div>

                          {/* Indicatore selezione — solo in Modalità Tutto Incluso (la card è il controllo) */}
                          {mergeEnabled && (
                            <span
                              aria-hidden="true"
                              className={`absolute top-2 left-2 z-local-overlay w-7 h-7 rounded-lg flex items-center justify-center border shadow-lg pointer-events-none ${selected ? 'bg-indigo-500 border-indigo-400 text-white' : 'bg-slate-950/80 border-slate-500 text-transparent'}`}
                            >
                              <Check className="w-4 h-4 stroke-[3]" />
                            </span>
                          )}

                          <div className="absolute top-2 right-2 bg-black/80 backdrop-blur-md px-1.5 py-0.5 rounded text-[10px] font-bold text-amber-400 border border-amber-500/30 shadow-lg flex items-center gap-1">
                            <Navigation className="w-2.5 h-2.5 fill-current transform rotate-45" />
                            {city.distance.toFixed(1)} km
                          </div>
                        </div>

                        {/* CONTENUTO */}
                        <div className="p-3 md:p-4 flex-1 flex flex-col bg-slate-900 min-h-0">
                          <div className="h-5 mb-0.5 overflow-hidden shrink-0">
                            <span className="text-[8px] font-black uppercase tracking-wider text-slate-500 bg-slate-800/50 px-1.5 py-0.5 rounded border border-slate-700/50 whitespace-nowrap">
                              {city.zone}
                            </span>
                          </div>

                          <div className="mb-0.5 shrink-0">
                            {/* MODIFICATO: Font size aumentato */}
                            <h4 className="font-display font-bold text-white text-lg md:text-xl group-hover:text-amber-400 transition-colors leading-tight line-clamp-1">
                              {city.name}
                            </h4>
                          </div>

                          <div className="flex-1 min-h-0">
                            {/* MODIFICATO: line-clamp aumentato a 4 per permettere più righe */}
                            <p className="text-xs md:text-sm text-slate-400 line-clamp-4 leading-relaxed">
                              {city.description}
                            </p>
                          </div>

                          <div className="pt-2 mt-auto border-t border-slate-800 flex items-center justify-between h-8 shrink-0">
                            <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest group-hover:text-white transition-colors">
                              {mergeEnabled ? (selected ? 'Inclusa' : 'Esclusa') : 'Visita'}
                            </span>
                            <div className="bg-slate-800 p-1 rounded-full text-slate-400 group-hover:bg-amber-600 group-hover:text-white transition-all transform group-hover:translate-x-1">
                              <ArrowRight className="w-3 h-3" />
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-10 md:py-20 text-slate-500 italic bg-slate-900/30 rounded-3xl border border-slate-800 border-dashed flex flex-col items-center justify-center gap-4 mx-auto w-full h-full">
                  <div className="p-3 bg-slate-900 rounded-full border border-slate-800 shadow-xl">
                    <MapPin className="w-8 h-8 opacity-30" />
                  </div>
                  <div>
                    <p className="text-base font-medium text-slate-300">
                      Nessuna città nel raggio selezionato ({maxDistance} km).
                    </p>
                    <p className="text-xs mt-0.5">
                      Prova ad aumentare il raggio o controlla che le città vicine siano
                      geolocalizzate.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* RIGHT ARROW - STYLED */}
            <button
              type="button"
              onClick={() => scroll('right')}
              className={`hidden md:flex items-center justify-center ${cardHeightClass} w-9 bg-slate-900 border border-slate-700 rounded-xl text-slate-400 hover:text-white hover:border-amber-500/50 hover:bg-slate-800 hover:shadow-lg hover:shadow-amber-900/20 transition-all active:scale-95 shrink-0 group/arrow`}
            >
              <ChevronRight className="w-6 h-6 group-hover/arrow:translate-x-0.5 transition-transform" />
            </button>
          </div>

          {/* SEPARATOR 2 (BOTTOM) */}
          <div className="h-px w-full bg-gradient-to-r from-transparent via-slate-700 to-transparent my-4 shrink-0"></div>

          {/* BOTTOM: TOGGLE + OK — verticale su mobile, in linea da tablet/desktop */}
          <div className="flex flex-col md:flex-row items-stretch gap-3 mb-2">
            {/* TOGGLE "TUTTO INCLUSO" */}
            {onToggleMerge ? (
              <button
                type="button"
                onClick={handleToggle}
                aria-pressed={mergeEnabled}
                className={`flex-1 flex items-center gap-3 md:gap-4 p-4 min-h-[44px] rounded-2xl border cursor-pointer transition-all shadow-lg group hover:border-indigo-500/50 text-left ${mergeEnabled ? 'bg-indigo-900/10 border-indigo-500/40' : 'bg-slate-900 border-slate-800'}`}
              >
                {/* SWITCH UI - COMPACT */}
                <span
                  aria-hidden="true"
                  className={`w-11 h-6 rounded-full p-1 transition-colors flex items-center shrink-0 ${mergeEnabled ? 'bg-indigo-500' : 'bg-slate-700'}`}
                >
                  <span
                    className={`w-4 h-4 rounded-full bg-white shadow-md transition-transform duration-300 ${mergeEnabled ? 'translate-x-5' : 'translate-x-0'}`}
                  />
                </span>

                {/* TEXT CONTENT - colonna su mobile, riga su desktop */}
                <span className="flex-1 min-w-0 flex flex-col md:flex-row md:items-center gap-1 md:gap-3">
                  <span className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-sm md:text-base font-bold uppercase tracking-wide whitespace-nowrap ${mergeEnabled ? 'text-indigo-300' : 'text-white'}`}
                    >
                      Modalità "Tutto Incluso"
                    </span>
                    {mergeEnabled && (
                      <Layers
                        className="w-4 h-4 text-indigo-400 animate-pulse"
                        aria-hidden="true"
                      />
                    )}
                  </span>
                  <span
                    className="hidden md:block w-px h-4 bg-slate-700 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="text-xs md:text-sm text-slate-300 leading-snug md:leading-none md:truncate w-full">
                    I contenuti delle città selezionate saranno fusi in un'unica lista esplorabile!
                  </span>
                </span>
              </button>
            ) : null}

            {/* TASTO OK - full width su mobile */}
            <button
              type="button"
              onClick={handleConfirm}
              className="w-full md:w-auto px-8 py-3.5 md:py-0 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs uppercase tracking-widest shadow-lg transition-all active:scale-95 flex items-center justify-center gap-2"
            >
              OK <Check className="w-5 h-5" />
            </button>
          </div>

          {/* SUGGERIMENTO SMART (SENZA BOX, SOLO TESTO) - ICONA CORRETTA */}
          <div className="flex items-center gap-2 text-xs text-slate-100 w-full md:w-fit mx-auto md:mx-0 mt-2 px-2">
            <MapPin className="w-4 h-4 text-emerald-500" />
            <span>
              <strong className="text-white">Suggerimento Smart:</strong> Attiva il GPS dal menu in
              alto per calcolare le distanze reali nel contesto unificato.
            </span>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
