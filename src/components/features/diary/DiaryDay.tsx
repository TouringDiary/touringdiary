import { Briefcase, Check, PlusCircle } from 'lucide-react';
import type React from 'react';
import { useRef, useState } from 'react';
import { AnchoredPopover } from '@/components/common/AnchoredPopover';
import { distanceFromPreviousGeoStop } from '@/domain/diary/itineraryDistance';
import { useDynamicStyles } from '@/hooks/useDynamicStyles';
import type { CitySummary, ItineraryItem, PointOfInterest } from '@/types';
import { formatCivilDate } from '@/utils/civilDate';
import { getCityDisplayName, isPlaceholderCityId } from './cityName';
import { DiaryMemoCard } from './DiaryMemoCard';
import { DiaryResourceCard } from './DiaryResourceCard';
import { DAY_COLORS, dayActionSurface, dayTitleTone, resolveDayColor } from './dayColors';
import { ItineraryItemCard } from './ItineraryItemCard';

interface DiaryDayProps {
  day: Date;
  dayIndex: number;
  items: ItineraryItem[]; // Già filtrati per questo giorno
  dayStyleClass?: string;
  isMobile: boolean;
  itemRefs: React.RefObject<{ [key: string]: HTMLElement | null }>;
  cityManifest?: CitySummary[];

  // State Props passate dal genitore
  userLocation: { lat: number; lng: number } | null;
  highlightedItemId: string | null;
  editingTimeId: string | null;
  iconPickerOpen: string | null;
  colorPickerOpen: number | null;

  // Actions
  onAddNote: (idx: number) => void;
  onColorPickerToggle: (idx: number | null) => void;
  onColorSelect: (idx: number, cls: string) => void;
  onDayDrop: (e: React.DragEvent, dayIdx: number, time?: string) => void;

  // Item Actions (Pass-through)
  onViewDetail: (poi: PointOfInterest) => void;
  onRemoveItem: (id: string) => void;
  onTimeChange: (id: string, time: string, dayIdx: number) => void;
  onSetEditingTime: (id: string | null) => void;
  onIconClick: (id: string | null) => void;
  onIconSelect: (id: string, iconKey: string) => void;
  onTransportSelect: (id: string, mode: string) => void;
  onNoteChange: (id: string, text: string) => void;
  onItemDrop: (e: React.DragEvent, dayIdx: number, time: string) => void;
  onMobileMoveClick: (item: ItineraryItem) => void;
  onEditResource: (item: ItineraryItem) => void;
  onMemoClick: (id: string) => void;
}

export const DiaryDay: React.FC<DiaryDayProps> = ({
  day,
  dayIndex,
  items,
  dayStyleClass,
  isMobile,
  itemRefs,
  cityManifest,
  userLocation,
  highlightedItemId,
  editingTimeId,
  iconPickerOpen,
  colorPickerOpen,
  onAddNote,
  onColorPickerToggle,
  onColorSelect,
  onDayDrop,
  onViewDetail,
  onRemoveItem,
  onTimeChange,
  onSetEditingTime,
  onIconClick,
  onIconSelect,
  onTransportSelect,
  onNoteChange,
  onItemDrop,
  onMobileMoveClick,
  onEditResource,
  onMemoClick,
}) => {
  // Connessione corretta allo stile configurato
  const dayLabelStyle = useDynamicStyles('diary_day_label', isMobile);
  const dayStyle = resolveDayColor(dayStyleClass);
  const dayTone = dayTitleTone(dayStyle);
  const actionSurface = dayActionSurface(dayStyle);

  const colorAnchorRef = useRef<HTMLDivElement>(null);

  // Stato locale per evidenziare la Drop Zone specifica
  const [isOverDropZone, setIsOverDropZone] = useState(false);

  const uniqueCityIds = [
    ...new Set(
      items.flatMap((item) => {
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
  const dayCityStr = uniqueCityIds
    .map((id) => getCityDisplayName(id, cityManifest))
    .filter(Boolean)
    .join(', ');
  const dayHeading = dayCityStr
    ? `${dayCityStr} · Giorno ${dayIndex + 1}`
    : `Giorno ${dayIndex + 1}`;
  const hasCalendarDay = !Number.isNaN(day.getTime());
  const dayDateLabel = hasCalendarDay
    ? day.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })
    : '';
  const dayIso = hasCalendarDay ? formatCivilDate(day) : undefined;

  // --- STEP 3: SEPARAZIONE TIMELINE / RISORSE ---
  const timelineItems = items
    .filter((i) => !i.isResource)
    .sort((a, b) => a.timeSlotStr.localeCompare(b.timeSlotStr));
  const resourceItems = items.filter((i) => i.isResource);

  const getItemRowHeight = (item: ItineraryItem): number => {
    if (item.type === 'memo') return 1;
    const hasSecondRow = !!(item.poi?.address || !item.isCustom || item.poi?.visitDuration);
    return hasSecondRow ? 2 : 1;
  };

  // HANDLERS PER LA DROP ZONE ESPLICITA
  const handleDropZoneEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsOverDropZone(true);
  };

  const handleDropZoneLeave = (e: React.DragEvent<HTMLDivElement>) => {
    const next = e.relatedTarget;
    if (next instanceof Node && e.currentTarget.contains(next)) return;
    setIsOverDropZone(false);
  };

  const handleDropZoneDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsOverDropZone(false);
    onDayDrop(e, dayIndex); // Aggiunta generica al giorno
  };

  // ALTEZZA RIGA BASE
  const ROW_H = 'h-[1.75rem]'; // ~28px (h-7)

  return (
    <div className="relative pb-0 mb-0 transition-all rounded-xl">
      {/* HEADER GIORNO: 1 riga. Colonne laterali uguali (88px): il titolo resta al centro. */}
      <div
        className={`grid grid-cols-[88px_minmax(0,1fr)_88px] items-center px-2 ${ROW_H} border-b w-full box-border rounded-t-xl transition-colors border-stone-300 bg-[#e7e5e4]`}
      >
        <div aria-hidden="true" />

        <div className="flex min-w-0 justify-center px-2">
          <div
            className={`flex h-6 min-w-0 max-w-full items-center rounded-full px-4 shadow-sm ${dayStyle.className}`}
            style={{ backgroundColor: dayTone.background, color: dayTone.foreground }}
          >
            {hasCalendarDay && dayIso ? (
              <time
                dateTime={dayIso}
                className={`${dayLabelStyle} flex min-w-0 items-center leading-[24px]`}
                style={{ color: dayTone.foreground }}
              >
                {dayDateLabel ? <span className="sr-only">{`${dayDateLabel}, `}</span> : null}
                {dayCityStr ? (
                  <>
                    <span className="min-w-0 truncate">{dayCityStr}</span>
                    <span className="shrink-0">{` · Giorno ${dayIndex + 1}`}</span>
                  </>
                ) : (
                  dayHeading
                )}
              </time>
            ) : (
              <span
                className={`${dayLabelStyle} flex min-w-0 items-center leading-[24px]`}
                style={{ color: dayTone.foreground }}
              >
                {dayHeading}
              </span>
            )}
          </div>
        </div>

        <div className="relative z-10 h-6 w-[88px] justify-self-end">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-0 h-6 w-[calc(3.75rem+2px)] -translate-x-1/2 rounded-full border border-stone-400 shadow-sm"
            style={{ backgroundColor: actionSurface }}
          />
          <div className="absolute bottom-0 left-0 flex w-[88px]">
            <button
              type="button"
              onClick={() => onAddNote(dayIndex)}
              aria-label={`Aggiungi nota al Giorno ${dayIndex + 1}`}
              title={`Aggiungi nota al Giorno ${dayIndex + 1}`}
              className="group relative h-6 w-[44px] shrink-0 cursor-pointer border-0 bg-transparent p-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-stone-700"
            >
              <span
                aria-hidden
                className="pointer-events-none absolute right-1 bottom-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-stone-400 bg-white text-[12px] shadow-sm transition-all duration-150 group-hover:scale-105 group-hover:border-amber-500 group-hover:bg-amber-50 group-active:scale-95"
              >
                📝
              </span>
            </button>

            <div ref={colorAnchorRef} className="relative h-6 w-[44px] shrink-0">
              <button
                type="button"
                onClick={() => onColorPickerToggle(colorPickerOpen === dayIndex ? null : dayIndex)}
                aria-expanded={colorPickerOpen === dayIndex}
                aria-haspopup="dialog"
                aria-label={`Cambia colore del Giorno ${dayIndex + 1}`}
                title={`Cambia colore del Giorno ${dayIndex + 1}`}
                className="group relative h-6 w-[44px] cursor-pointer border-0 bg-transparent p-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-stone-700"
              >
                <span
                  aria-hidden
                  className="pointer-events-none absolute bottom-0.5 left-1 flex h-5 w-5 items-center justify-center rounded-full border border-stone-400 bg-white text-[12px] shadow-sm transition-all duration-150 group-hover:scale-105 group-hover:border-amber-500 group-hover:bg-amber-50 group-active:scale-95"
                >
                  🎨
                </span>
              </button>
              <AnchoredPopover
                isOpen={colorPickerOpen === dayIndex}
                onClose={() => onColorPickerToggle(null)}
                anchorRef={colorAnchorRef}
                align="center"
                className="flex gap-1.5 origin-top flex-wrap max-w-[calc(100vw-1rem)] rounded-xl border border-stone-200 bg-white p-2 shadow-2xl"
              >
                {DAY_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onColorSelect(dayIndex, c.className)}
                    aria-label={c.label}
                    aria-pressed={dayStyle.id === c.id}
                    title={c.label}
                    className="group relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-stone-200 p-0 shadow-sm transition-all hover:scale-110 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-stone-700"
                  >
                    <span
                      aria-hidden="true"
                      className={`relative z-10 h-full w-full rounded-full ${c.className.split(' ')[0]}`}
                      style={{ backgroundColor: c.hex }}
                    />
                    {dayStyle.id === c.id ? (
                      <Check
                        aria-hidden
                        className="absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 transition-transform group-hover:scale-110 group-active:scale-95"
                        style={{ color: dayTitleTone(c).foreground }}
                        size={16}
                        strokeWidth={3}
                      />
                    ) : null}
                  </button>
                ))}
              </AnchoredPopover>
            </div>
          </div>
        </div>
      </div>

      {/* SPACER RIGA VUOTA (PER MANTENERE BASELINE) */}
      <div className={ROW_H} />

      {/* CONTAINER LISTA ITEMS: NO GAP per allineamento griglia */}
      <div className="pt-0 px-2 flex flex-col gap-0 bg-transparent">
        {timelineItems.map((item, idx) => {
          const isFirstNode = idx === 0;
          const isLastNode = idx === timelineItems.length - 1;

          if (item.type === 'memo') {
            return (
              <DiaryMemoCard
                key={item.id}
                item={item}
                onMemoClick={onMemoClick}
                onRemove={onRemoveItem}
                isMobile={isMobile}
                onSetEditingTime={onSetEditingTime}
                editingTimeId={editingTimeId}
                onTimeChange={(id, time) => onTimeChange(id, time, dayIndex)}
                isFirstNode={isFirstNode}
                isLastNode={isLastNode}
              />
            );
          }

          const dist = distanceFromPreviousGeoStop(timelineItems, idx);

          const prevItem = timelineItems[idx - 1];
          const isBridge = !!prevItem && prevItem.type !== 'memo';
          const prevItemRows = prevItem ? getItemRowHeight(prevItem) : 0;

          return (
            <ItineraryItemCard
              innerRef={(el: HTMLElement | null) => {
                if (itemRefs.current) itemRefs.current[item.id] = el;
              }}
              key={item.id}
              item={item}
              dayIndex={dayIndex}
              distanceFromPrev={dist}
              isBridge={isBridge}
              prevItemRows={prevItemRows}
              userLocation={userLocation}
              isHighlighted={highlightedItemId === item.id}
              editingTimeId={editingTimeId}
              iconPickerOpen={iconPickerOpen}
              isMobile={isMobile}
              onMobileMoveClick={onMobileMoveClick}
              onSetEditingTime={onSetEditingTime}
              onTimeChange={onTimeChange}
              onIconClick={onIconClick}
              onIconSelect={onIconSelect}
              onTransportSelect={onTransportSelect}
              onViewDetail={onViewDetail}
              onRemove={onRemoveItem}
              onNoteChange={onNoteChange}
              onItemDrop={onItemDrop}
              itemIndex={idx}
              isFirstNode={isFirstNode}
              isLastNode={isLastNode}
            />
          );
        })}
      </div>

      {/* DROP ZONE SEMPRE VISIBILE (1 RIGA H-7 SU DESKTOP).
          Mobile: suggerimento statico. La tappa si aggiunge dal pulsante ADD della scheda.
          Desktop: solo rilascio del puntatore. Nascosta alle tecnologie assistive,
          perché non è un'azione e la stessa aggiunta è il pulsante ADD. */}
      {isMobile ? (
        <p
          className={`m-0 w-full flex items-center justify-center h-14 border-2 border-dashed border-indigo-400/70 bg-indigo-100/50 text-indigo-700`}
        >
          <span className="text-[10px] font-semibold leading-snug text-center text-balance px-3 select-none">
            Qui compariranno le tappe del tuo viaggio.
            <br />
            Usa il pulsante <PlusCircle className="inline-block align-middle w-3.5 h-3.5 mx-0.5" />{' '}
            ADD della scheda del luogo desiderato!
          </span>
        </p>
      ) : (
        <div
          aria-hidden="true"
          className={`m-0 w-full cursor-default font-inherit flex items-center justify-center transition-all duration-300 ${ROW_H} border-2 border-dashed ${
            isOverDropZone
              ? 'border-indigo-600 bg-indigo-200 text-indigo-900 shadow-inner scale-[1.01]'
              : 'border-indigo-400/70 bg-indigo-100/50 text-indigo-700 hover:bg-indigo-100 hover:border-indigo-500'
          }`}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onDragEnter={handleDropZoneEnter}
          onDragLeave={handleDropZoneLeave}
          onDrop={handleDropZoneDrop}
        >
          <span className="flex items-center gap-2 pointer-events-none select-none">
            <PlusCircle
              className={`w-3.5 h-3.5 shrink-0 ${isOverDropZone ? 'animate-bounce' : ''}`}
            />
            <span className="text-[9px] font-black uppercase tracking-widest">
              {isOverDropZone ? 'Rilascia qui' : 'Nuova Tappa'}
            </span>
          </span>
        </div>
      )}

      {/* SPACER RIGA VUOTA (PER MANTENERE BASELINE) */}
      <div className={ROW_H} />

      {/* RESOURCE DOCK (FOOTER) - STRICT ALIGNMENT */}
      {resourceItems.length > 0 && (
        <div className="w-full relative z-floating-panel bg-transparent">
          {/* HEADER SEZIONE RISORSE (1 Riga h-7) - MODIFICATO CON BORDO SUPERIORE NERO TRATTEGGIATO */}
          <div
            className={`flex items-center justify-center gap-2 ${ROW_H} border-t border-dashed border-black/40`}
          >
            <Briefcase className="w-3.5 h-3.5 text-stone-600" />
            <span className="text-[9px] font-black uppercase text-stone-700 tracking-widest pt-0.5">
              CONTATTI
            </span>
          </div>

          {/* Lista Risorse (Ogni card è h-14 = 2 righe) */}
          <div className="flex flex-col">
            {resourceItems.map((item) => (
              <DiaryResourceCard
                key={item.id}
                item={item}
                onViewDetail={onViewDetail}
                onEditResource={onEditResource}
                onRemove={onRemoveItem}
              />
            ))}
          </div>
          {/* Una riga di griglia tra l'ultima risorsa e il giorno successivo. */}
          <div className={ROW_H} />
        </div>
      )}
    </div>
  );
};
