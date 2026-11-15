import type React from 'react';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnchoredPopover } from '@/components/common/AnchoredPopover';
import { Z_POPOVER } from '@/constants/zIndex';
import type { DiaryActiveTab } from '@/domain/diary/diaryActiveTab';
import { isDayTab } from '@/domain/diary/diaryActiveTab';
import type { CitySummary, Itinerary, ItineraryItem, PointOfInterest } from '@/types';
import { getCityDisplayName, isPlaceholderCityId } from './cityName';
import { DiaryDay } from './DiaryDay';

function sameCityIds(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

export interface DiaryTimelineProps {
  itinerary: Itinerary;
  days: Date[];
  activeTab: DiaryActiveTab;
  userLocation: { lat: number; lng: number } | null;
  highlightedItemId: string | null;
  editingTimeId: string | null;
  iconPickerOpen: string | null;
  colorPickerOpen: number | null;
  isMobile: boolean;
  itemRefs: React.RefObject<{ [key: string]: HTMLElement | null }>;
  cityManifest?: CitySummary[];
  onCityClick: (id: string) => void;
  onAddNote: (idx: number) => void;
  onColorPickerToggle: (idx: number | null) => void;
  onColorSelect: (idx: number, cls: string) => void;
  onViewDetail: (poi: PointOfInterest) => void;
  onRemoveItem: (id: string) => void;
  onRemoveSingle?: (id: string) => void;
  onTimeChange: (id: string, time: string, dayIdx: number) => void;
  onSetEditingTime: (id: string | null) => void;
  onIconClick: (id: string | null) => void;
  onIconSelect: (id: string, iconKey: string) => void;
  onTransportSelect: (id: string, mode: string) => void;
  onNoteChange: (id: string, text: string) => void;
  onDayDrop: (e: React.DragEvent, dayIdx: number, time?: string) => void;
  onItemDrop: (e: React.DragEvent, dayIdx: number, time: string) => void;
  onMobileMoveClick: (item: ItineraryItem) => void;
  onEditResource: (item: ItineraryItem) => void;
  onMemoClick: (id: string) => void;
}

export const DiaryTimeline: React.FC<DiaryTimelineProps> = (props) => {
  const [cityTooltipOpen, setCityTooltipOpen] = useState(false);
  const [visibleCitiesCount, setVisibleCitiesCount] = useState(0);
  const cityDotsAnchorRef = useRef<HTMLButtonElement>(null);
  const cityListRef = useRef<HTMLDivElement>(null);
  const cityPanelRef = useRef<HTMLDivElement | null>(null);
  const focusCityOnOpenRef = useRef(false);
  const restoreCityFocusRef = useRef(false);
  const cityWasOpenRef = useRef(false);
  const cityPointerIsMouseRef = useRef(true);
  const outsidePointerCloseRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const dotsGhostRef = useRef<HTMLDivElement>(null);
  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCityCloseTimer = useCallback(() => {
    if (closeTimeoutRef.current === null) return;
    clearTimeout(closeTimeoutRef.current);
    closeTimeoutRef.current = null;
  }, []);

  const scheduleCityClose = useCallback(() => {
    clearCityCloseTimer();
    closeTimeoutRef.current = setTimeout(() => {
      closeTimeoutRef.current = null;
      restoreCityFocusRef.current = false;
      setCityTooltipOpen(false);
    }, 150);
  }, [clearCityCloseTimer]);

  useEffect(() => {
    return () => {
      clearCityCloseTimer();
    };
  }, [clearCityCloseTimer]);

  const cityPopoverTitleId = useId();

  const handleCityTooltipEnter = () => {
    if (!cityPointerIsMouseRef.current) return;
    clearCityCloseTimer();
    setCityTooltipOpen(true);
  };

  const handleCityTooltipLeave = () => {
    if (!cityPointerIsMouseRef.current) return;
    scheduleCityClose();
  };

  const closeCityPopover = (restoreFocus: boolean) => {
    clearCityCloseTimer();
    restoreCityFocusRef.current = restoreFocus;
    setCityTooltipOpen(false);
  };

  useLayoutEffect(() => {
    if (!cityTooltipOpen) return;
    const markOutsidePointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (cityPanelRef.current?.contains(target)) return;
      if (cityDotsAnchorRef.current?.contains(target)) return;
      outsidePointerCloseRef.current = true;
    };
    document.addEventListener('pointerdown', markOutsidePointer, true);
    return () => document.removeEventListener('pointerdown', markOutsidePointer, true);
  }, [cityTooltipOpen]);

  useLayoutEffect(() => {
    if (cityTooltipOpen) {
      cityWasOpenRef.current = true;
      if (!focusCityOnOpenRef.current) return;
      focusCityOnOpenRef.current = false;
      const firstCity = cityListRef.current?.querySelector('button');
      if (firstCity instanceof HTMLButtonElement) firstCity.focus();
      return;
    }
    if (!cityWasOpenRef.current) return;
    cityWasOpenRef.current = false;
    if (!restoreCityFocusRef.current) return;
    restoreCityFocusRef.current = false;
    cityDotsAnchorRef.current?.focus();
  }, [cityTooltipOpen]);

  useEffect(() => {
    if (!cityTooltipOpen) return;
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') cityPointerIsMouseRef.current = true;
      if (event.pointerType === 'touch' || event.pointerType === 'pen') {
        cityPointerIsMouseRef.current = false;
      }
      const target = event.target;
      if (!(target instanceof Node)) return;
      const overAnchor = cityDotsAnchorRef.current?.contains(target) ?? false;
      const overPanel = cityPanelRef.current?.contains(target) ?? false;
      if (overAnchor || overPanel) {
        clearCityCloseTimer();
        return;
      }
      if (closeTimeoutRef.current !== null || !cityPointerIsMouseRef.current) return;
      scheduleCityClose();
    };
    document.addEventListener('pointermove', onPointerMove);
    return () => document.removeEventListener('pointermove', onPointerMove);
  }, [cityTooltipOpen, clearCityCloseTimer, scheduleCityClose]);

  const cityName = (id: string) => getCityDisplayName(id, props.cityManifest);

  const uniqueCityIds = useMemo(() => {
    const activeItems =
      props.activeTab === 'all'
        ? props.itinerary.items
        : isDayTab(props.activeTab)
          ? props.itinerary.items.filter((item) => item.dayIndex === props.activeTab)
          : [];
    return [
      ...new Set(
        activeItems.flatMap((item) => {
          const poiCityId = item.poi?.cityId;
          const resolved =
            isPlaceholderCityId(item.cityId) && typeof poiCityId === 'string'
              ? poiCityId
              : item.cityId;
          if (
            typeof resolved !== 'string' ||
            resolved.length === 0 ||
            resolved === 'unknown' ||
            resolved === 'custom' ||
            isPlaceholderCityId(resolved)
          ) {
            return [];
          }
          return [resolved];
        }),
      ),
    ];
  }, [props.activeTab, props.itinerary.items]);
  const cityIdsRef = useRef(uniqueCityIds);
  const previousCityIdsRef = useRef(uniqueCityIds);

  useEffect(() => {
    if (sameCityIds(previousCityIdsRef.current, uniqueCityIds)) return;
    previousCityIdsRef.current = uniqueCityIds;
    restoreCityFocusRef.current = false;
    focusCityOnOpenRef.current = false;
    setCityTooltipOpen(false);
  }, [uniqueCityIds]);

  // --- SMART TRUNCATION LOGIC ---
  useLayoutEffect(() => {
    const ids = uniqueCityIds;
    cityIdsRef.current = ids;
    if (ids.length === 0) {
      setVisibleCitiesCount(0);
      return;
    }
    const measure = () => {
      if (cityIdsRef.current !== ids) return;
      if (
        !containerRef.current ||
        !ghostRef.current ||
        !dotsGhostRef.current ||
        cityIdsRef.current.length === 0
      )
        return;

      const containerWidth = containerRef.current.offsetWidth;
      const ghostItems = ghostRef.current.querySelectorAll('.ghost-city-item');
      const dotsEl = dotsGhostRef.current;
      const dotsMargin = Number.parseFloat(getComputedStyle(dotsEl).marginLeft) || 0;
      const dotsWidth = dotsEl.offsetWidth + dotsMargin;
      const parts = [...ghostItems].flatMap((node) => {
        if (!(node instanceof HTMLElement)) return [];
        const gap = node.querySelector('.ghost-city-gap');
        const gapWidth = gap instanceof HTMLElement ? gap.offsetWidth : 0;
        return [{ itemWidth: node.offsetWidth, gapWidth }];
      });

      if (parts.length === 0 || containerWidth <= 0) return;
      const publishCount = (next: number) => {
        setVisibleCitiesCount((current) => (current === next ? current : next));
      };

      const fullWidth = parts.reduce((sum, part) => sum + part.itemWidth, 0);
      if (fullWidth <= containerWidth) {
        publishCount(parts.length);
        return;
      }

      // I puntini sostituiscono il separatore dell'ultima città visibile: si conta una volta sola.
      let count = 0;
      for (let visible = 1; visible < parts.length; visible += 1) {
        let width = dotsWidth;
        for (let index = 0; index < visible; index += 1) {
          const part = parts[index];
          width += part.itemWidth - part.gapWidth;
          if (index < visible - 1) width += part.gapWidth;
        }
        if (width > containerWidth) break;
        count = visible;
      }
      publishCount(count);
    };

    // Coalescing: durante resize continui il ResizeObserver può scattare molte volte;
    // accorpiamo le misurazioni a una per frame (e annulliamo il rAF pendente al cleanup).
    let cancelled = false;
    let rafId: number | null = null;
    const handleResize = () => {
      if (cancelled) return;
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (!cancelled) measure();
      });
    };

    const observer = new ResizeObserver(handleResize);
    if (containerRef.current) observer.observe(containerRef.current);
    if (ghostRef.current) observer.observe(ghostRef.current);
    if (dotsGhostRef.current) observer.observe(dotsGhostRef.current);
    measure();
    const fonts = document.fonts;
    if (fonts) {
      void fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }
    return () => {
      cancelled = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [uniqueCityIds]);

  const truncateFirstCity = visibleCitiesCount === 0 && uniqueCityIds.length > 0;
  const shownCityCount = Math.min(uniqueCityIds.length, truncateFirstCity ? 1 : visibleCitiesCount);

  return (
    <div className="min-h-full flex flex-col">
      {/* ROW 1: HEADER INFORMATIVO (STICKY) */}
      <div
        className="sticky top-0 h-7 w-full px-3 md:px-4 flex items-center justify-between bg-[#e7e5e4] border-b border-stone-300 shadow-sm flex-shrink-0 box-border"
        style={{ zIndex: Z_POPOVER }}
      >
        {/* 1. CITTA' CON TRUNCATION INTELLIGENTE */}
        <div ref={containerRef} className="flex-1 min-w-0 mr-2 flex items-center relative h-full">
          {/* GHOST RENDERER PER MISURAZIONE (NON VISIBILE) */}
          <div
            ref={ghostRef}
            className="absolute invisible opacity-0 pointer-events-none flex items-center whitespace-nowrap font-handwriting text-sm md:text-xl font-bold"
          >
            {uniqueCityIds.map((id, idx) => (
              <span key={id} className="ghost-city-item inline-flex items-center">
                {cityName(id)}
                {idx < uniqueCityIds.length - 1 ? (
                  <span className="ghost-city-gap inline-flex items-center">
                    <span className="mr-1">,</span>
                    <span className="inline-block w-1" />
                  </span>
                ) : null}
              </span>
            ))}
          </div>

          {/* MISURATORE PUNTINI DYNAMICO */}
          <div
            ref={dotsGhostRef}
            className="absolute invisible opacity-0 pointer-events-none ml-1 inline-flex items-center font-handwriting text-sm md:text-xl font-bold whitespace-nowrap"
          >
            , + ...
          </div>

          <div className="flex min-w-0 items-center font-handwriting text-sm md:text-xl font-bold text-stone-800 leading-none pt-0.5 w-full">
            {uniqueCityIds.length > 0 ? (
              <>
                <div className="flex min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap">
                  {uniqueCityIds.slice(0, shownCityCount).map((id, idx) => (
                    <span
                      key={id}
                      className={
                        truncateFirstCity
                          ? 'flex min-w-[3ch] flex-1 items-center overflow-hidden'
                          : 'flex items-center flex-shrink-0'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => props.onCityClick(id)}
                        className={`transition-colors hover:text-amber-600 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-600 ${truncateFirstCity ? 'min-w-0 truncate' : ''}`}
                      >
                        {cityName(id)}
                      </button>
                      {idx < shownCityCount - 1 && <span className="mr-1">,</span>}
                    </span>
                  ))}
                </div>
                {shownCityCount < uniqueCityIds.length && (
                  <>
                    <button
                      type="button"
                      ref={cityDotsAnchorRef}
                      className="relative m-0 ml-1 inline-flex h-full flex-shrink-0 cursor-help items-center justify-center border-0 bg-transparent p-0 font-inherit text-stone-400 before:absolute before:left-1/2 before:top-1/2 before:h-[44px] before:w-[44px] before:-translate-x-1/2 before:-translate-y-1/2 before:content-[''] hover:text-amber-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-600"
                      aria-expanded={cityTooltipOpen}
                      aria-haspopup="dialog"
                      aria-label={`Altre ${uniqueCityIds.length - shownCityCount} città`}
                      onPointerEnter={(event) => {
                        cityPointerIsMouseRef.current = event.pointerType === 'mouse';
                      }}
                      onMouseEnter={handleCityTooltipEnter}
                      onMouseLeave={handleCityTooltipLeave}
                      onPointerDown={(event) => {
                        cityPointerIsMouseRef.current = event.pointerType === 'mouse';
                      }}
                      onClick={() => {
                        clearCityCloseTimer();
                        if (cityTooltipOpen) restoreCityFocusRef.current = true;
                        else focusCityOnOpenRef.current = true;
                        setCityTooltipOpen(!cityTooltipOpen);
                      }}
                    >
                      <span className="pointer-events-none">, + ...</span>
                    </button>
                    <AnchoredPopover
                      isOpen={cityTooltipOpen}
                      onClose={() => {
                        const fromOutsidePointer = outsidePointerCloseRef.current;
                        outsidePointerCloseRef.current = false;
                        closeCityPopover(!fromOutsidePointer);
                      }}
                      anchorRef={cityDotsAnchorRef}
                      align="right"
                      role="dialog"
                      aria-labelledby={cityPopoverTitleId}
                      closeOnEscape
                      closeOnClickOutside
                      panelRef={cityPanelRef}
                      className="flex max-h-[min(70dvh,calc(100dvh-4rem))] min-w-[200px] max-w-[calc(100vw-2rem)] origin-top-right flex-col rounded-xl border border-slate-700 bg-slate-900 p-4 shadow-2xl"
                    >
                      <p
                        id={cityPopoverTitleId}
                        className="mb-2 shrink-0 font-sans text-[10px] uppercase tracking-wider text-slate-500"
                      >
                        Tutte le tappe
                      </p>
                      <div
                        ref={cityListRef}
                        className="flex min-h-0 flex-col gap-1 overflow-y-auto"
                      >
                        {uniqueCityIds.map((id) => (
                          <button
                            type="button"
                            key={id}
                            onClick={() => {
                              props.onCityClick(id);
                              closeCityPopover(true);
                            }}
                            className="relative block w-full rounded-lg px-2 py-1.5 text-left text-sm text-slate-200 transition-all before:absolute before:inset-x-0 before:top-1/2 before:h-[44px] before:-translate-y-1/2 before:content-[''] hover:bg-amber-500/10 hover:text-amber-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-500"
                          >
                            {cityName(id)}
                          </button>
                        ))}
                      </div>
                    </AnchoredPopover>
                  </>
                )}
              </>
            ) : props.activeTab === 'all' ? (
              <span>Itinerario</span>
            ) : null}
          </div>
        </div>

        {/* 2. DURATA VIAGGIO (ALLINEATA A DESTRA) */}
        <span className="font-mono text-[9px] md:text-[10px] font-bold text-stone-800 uppercase tracking-tight leading-none flex-shrink-0 ml-auto">
          {props.days.length === 1 ? '1 GIORNO' : `${props.days.length} GIORNI`}
        </span>
      </div>

      {/* SPACER RIGA VUOTA (PER MANTENERE BASELINE) */}
      <div className="h-7 w-full flex-shrink-0" />

      {/* CONTENUTO GIORNI */}
      <div className="mt-0">
        {props.activeTab === 'all' ? (
          props.days.map((day, idx) => (
            <DiaryDay
              key={day.getTime()}
              {...props}
              day={day}
              dayIndex={idx}
              items={props.itinerary.items.filter((i) => i.dayIndex === idx)}
              dayStyleClass={props.itinerary.dayStyles?.[idx]}
            />
          ))
        ) : isDayTab(props.activeTab) && props.days[props.activeTab] ? (
          <DiaryDay
            key={props.activeTab}
            {...props}
            day={props.days[props.activeTab]}
            dayIndex={props.activeTab}
            items={props.itinerary.items.filter((i) => i.dayIndex === props.activeTab)}
            dayStyleClass={props.itinerary.dayStyles?.[props.activeTab]}
          />
        ) : null}
      </div>
    </div>
  );
};
