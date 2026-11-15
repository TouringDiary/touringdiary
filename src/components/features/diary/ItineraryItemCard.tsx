import {
  Anchor,
  ArrowRightLeft,
  Bed,
  Bus,
  Camera,
  Car,
  Clock,
  Coffee,
  Footprints,
  Landmark,
  MapPin,
  Music,
  Navigation,
  Plane,
  Route,
  Scan,
  ShoppingBag,
  // Nuove icone per diversificazione
  StickyNote,
  Sun,
  Train,
  Trash2,
  Trees,
  Utensils,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AnchoredPopover } from '@/components/common/AnchoredPopover';
import { DeleteConfirmationModal } from '@/components/common/DeleteConfirmationModal';
import { SwipeToDelete } from '@/components/common/SwipeToDelete';
import { useBelowLg } from '@/hooks/ui/useBelowLg';
import { useDynamicStyles } from '@/hooks/useDynamicStyles';
import { useSystemMessage } from '@/hooks/useSystemMessage';
import { calculateDistance } from '@/services/geo';
import type { ItineraryItem, PoiCategory, PointOfInterest } from '@/types';
import { openMap } from '@/utils/common';
import { TL_ARC_REACH, TL_LINE_X, TL_RAIL_W } from './timelineLayout';

// COSTANTE ALTEZZA RIGA (1.75rem, la riga del diario)
const ROW_HEIGHT_REM = 1.75;

function readRootFontPx(): number {
  if (typeof document === 'undefined') return 12;
  const size = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  return Number.isFinite(size) && size > 0 ? size : 12;
}

function subscribeRootFont(onChange: () => void): () => void {
  const query = window.matchMedia('(max-width: 768px)');
  const stops: Array<() => void> = [];
  if (typeof query.addEventListener === 'function') {
    query.addEventListener('change', onChange);
    stops.push(() => query.removeEventListener('change', onChange));
  } else {
    const legacy = query as MediaQueryList & {
      addListener?: (listener: () => void) => void;
      removeListener?: (listener: () => void) => void;
    };
    legacy.addListener?.(onChange);
    stops.push(() => legacy.removeListener?.(onChange));
  }
  window.addEventListener('resize', onChange);
  stops.push(() => window.removeEventListener('resize', onChange));
  const observer = new ResizeObserver(onChange);
  observer.observe(document.documentElement);
  stops.push(() => observer.disconnect());
  return () => {
    for (const stop of stops) stop();
  };
}

// MAPPING ICONE DIVERSIFICATE E PULITE
const CUSTOM_ICONS: Record<string, React.ElementType> = {
  note: StickyNote,
  plane: Plane,
  train: Train,
  car: Car,
  bus: Bus,
  ship: Anchor,
  walk: Footprints,
  bed: Bed,
  food: Utensils,
  coffee: Coffee,
  monument: Landmark,
  camera: Camera,
  nature: Trees,
  shop: ShoppingBag,
  music: Music,
};

const TIME_SLOTS = Array.from({ length: 96 }, (_, i) => {
  const h = Math.floor(i / 4);
  const m = (i % 4) * 15;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
});

const getCategoryIcon = (category: PoiCategory, cls = 'w-4 h-4') => {
  switch (category) {
    case 'monument':
      return <Landmark className={cls} />;
    case 'food':
      return <Utensils className={cls} />;
    case 'hotel':
      return <Bed className={cls} />;
    case 'shop':
      return <ShoppingBag className={cls} />;
    case 'nature':
      return <Sun className={cls} />;
    case 'discovery':
      return <Scan className={cls} />;
    case 'leisure':
      return <Music className={cls} />;
    default:
      return <MapPin className={cls} />;
  }
};

// --- MEZZI DI TRASPORTO (scelta manuale per ogni spostamento) ---
interface TransportMode {
  key: string;
  emoji: string;
  label: string;
}
const TRANSPORT_MODES: TransportMode[] = [
  { key: 'walk', emoji: '🚶', label: 'A piedi' },
  { key: 'bike', emoji: '🚲', label: 'Bicicletta' },
  { key: 'scooter', emoji: '🛵', label: 'Scooter' },
  { key: 'motorbike', emoji: '🏍️', label: 'Moto' },
  { key: 'car', emoji: '🚗', label: 'Auto' },
  { key: 'taxi', emoji: '🚕', label: 'Taxi' },
  { key: 'bus', emoji: '🚌', label: 'Autobus' },
  { key: 'train', emoji: '🚆', label: 'Treno' },
  { key: 'subway', emoji: '🚇', label: 'Metropolitana' },
  { key: 'tram', emoji: '🚋', label: 'Tram' },
  { key: 'ferry', emoji: '🚤', label: 'Traghetto' },
  { key: 'boat', emoji: '⛵', label: 'Barca' },
  { key: 'plane', emoji: '✈️', label: 'Aereo' },
];

const getTransportMode = (key?: string): TransportMode | undefined =>
  key ? TRANSPORT_MODES.find((m) => m.key === key) : undefined;

const CUSTOM_ICON_LABELS: Record<string, string> = {
  note: 'Nota',
  plane: 'Aereo',
  train: 'Treno',
  car: 'Auto',
  bus: 'Autobus',
  ship: 'Nave',
  walk: 'A piedi',
  bed: 'Alloggio',
  food: 'Cibo',
  coffee: 'Caffè',
  monument: 'Monumento',
  camera: 'Foto',
  nature: 'Natura',
  shop: 'Negozio',
  music: 'Musica',
};

function hasGeographicCoords(
  coords: { lat: number; lng: number } | null | undefined,
): coords is { lat: number; lng: number } {
  if (!coords) return false;
  return (
    Number.isFinite(coords.lat) &&
    Number.isFinite(coords.lng) &&
    coords.lat >= -90 &&
    coords.lat <= 90 &&
    coords.lng >= -180 &&
    coords.lng <= 180
  );
}

// Distanza in stile diario: "850 m", "3,1 km", "25 km", "740 km"
const formatTimelineDistance = (km: number | null): string => {
  if (km === null || !Number.isFinite(km) || km <= 0) return '';
  if (km < 1) {
    const meters = Math.max(10, Math.round((km * 1000) / 10) * 10);
    return `${meters} m`;
  }
  if (km < 10) return `${km.toFixed(1).replace('.', ',')} km`;
  return `${Math.round(km)} km`;
};

const formatDurationCompact = (duration: string) => {
  if (!duration) return '';
  const hoursMatch = duration.match(/(\d+)\s*h/i);
  const minsMatch = duration.match(/(\d+)\s*min/i);
  if (!hoursMatch && !minsMatch) return duration;
  let h = hoursMatch ? parseInt(hoursMatch[1], 10) : 0;
  let m = minsMatch ? parseInt(minsMatch[1], 10) : 0;
  if (m >= 60) {
    h += Math.floor(m / 60);
    m = m % 60;
  }
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
};

interface ItineraryItemCardProps {
  item: ItineraryItem;
  dayIndex: number;
  distanceFromPrev: number | null;
  isBridge: boolean;
  prevItemRows: number;
  userLocation: { lat: number; lng: number } | null;
  isHighlighted: boolean;
  editingTimeId: string | null;
  iconPickerOpen: string | null;
  isMobile: boolean;
  onSetEditingTime: (id: string | null) => void;
  onTimeChange: (id: string, time: string, dayIdx: number) => void;
  onIconClick: (id: string | null) => void;
  onIconSelect: (id: string, iconKey: string) => void;
  onTransportSelect: (id: string, mode: string) => void;
  onViewDetail: (poi: PointOfInterest) => void;
  onRemove: (id: string) => void;
  onNoteChange: (id: string, text: string) => void;
  onItemDrop: (e: React.DragEvent, dayIdx: number, time: string) => void;
  onMobileMoveClick: (item: ItineraryItem) => void;
  innerRef: React.Ref<HTMLElement>;
  itemIndex: number;
  isFirstNode?: boolean;
  isLastNode?: boolean;
}

export const ItineraryItemCard: React.FC<ItineraryItemCardProps> = ({
  item,
  dayIndex,
  distanceFromPrev,
  prevItemRows,
  userLocation,
  isHighlighted,
  editingTimeId,
  iconPickerOpen,
  isMobile,
  onSetEditingTime,
  onTimeChange,
  onIconClick,
  onIconSelect,
  onTransportSelect,
  onViewDetail,
  onRemove,
  onNoteChange,
  onItemDrop,
  onMobileMoveClick,
  innerRef,
  isFirstNode,
  isLastNode,
}) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [transportOpen, setTransportOpen] = useState(false);
  const { getText: getDeleteText } = useSystemMessage('confirm_delete_diary_item');
  // Su mobile/tablet (sotto lg) la tappa si elimina con lo swipe (come Valigia/Template):
  // niente X inline, si riusa il componente condiviso SwipeToDelete.
  const isBelowLg = useBelowLg();

  // --- HOOKS STILI DINAMICI ---
  const timeSlotStyle = useDynamicStyles('diary_time_slot', isMobile);
  const poiNameStyle = useDynamicStyles('diary_poi_name', isMobile);
  const durationStyle = useDynamicStyles('diary_duration', isMobile);
  const iconAnchorRef = useRef<HTMLDivElement>(null);
  const transportAnchorRef = useRef<HTMLButtonElement>(null);
  const timeSelectRef = useRef<HTMLSelectElement>(null);
  const timeButtonRef = useRef<HTMLButtonElement>(null);
  const noteInputRef = useRef<HTMLInputElement>(null);
  const noteButtonRef = useRef<HTMLButtonElement>(null);
  const dismissedBlankNoteRef = useRef(false);
  const seenNoteItemIdRef = useRef(item.id);
  const timeEditorWasOpenRef = useRef(false);
  const rootFontPx = useSyncExternalStore(subscribeRootFont, readRootFontPx, () => 12);

  const noteText = typeof item.poi.description === 'string' ? item.poi.description : '';
  const customNoteIsBlank = item.isCustom === true && noteText.trim() === '';
  useLayoutEffect(() => {
    const itemChanged = seenNoteItemIdRef.current !== item.id;
    if (!itemChanged) return;
    const active = document.activeElement;
    const focusWasInNote =
      active instanceof HTMLElement &&
      (active === noteInputRef.current || active === noteButtonRef.current);
    seenNoteItemIdRef.current = item.id;
    dismissedBlankNoteRef.current = false;
    setShowDeleteConfirm(false);
    setTransportOpen(false);
    setIsEditingNote(customNoteIsBlank);
    if (!focusWasInNote) return;
    const frame = requestAnimationFrame(() => {
      if (customNoteIsBlank) noteInputRef.current?.focus();
      else noteButtonRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [customNoteIsBlank, item.id]);

  useEffect(() => {
    if (seenNoteItemIdRef.current !== item.id) return;
    if (!customNoteIsBlank) {
      dismissedBlankNoteRef.current = false;
      return;
    }
    if (!dismissedBlankNoteRef.current) setIsEditingNote(true);
  }, [customNoteIsBlank, item.id]);

  useLayoutEffect(() => {
    const editingThisTime = editingTimeId === item.id;
    if (editingThisTime) {
      timeEditorWasOpenRef.current = true;
      timeSelectRef.current?.focus();
      return;
    }
    if (!timeEditorWasOpenRef.current) return;
    timeEditorWasOpenRef.current = false;
    if (
      document.activeElement === timeSelectRef.current ||
      document.activeElement === document.body
    ) {
      timeButtonRef.current?.focus();
    }
  }, [editingTimeId, item.id]);

  useLayoutEffect(() => {
    if (!isEditingNote || seenNoteItemIdRef.current !== item.id) return;
    noteInputRef.current?.focus();
  }, [isEditingNote, item.id]);

  let userDist: number | null = null;
  if (hasGeographicCoords(userLocation) && hasGeographicCoords(item.poi.coords)) {
    const distance = calculateDistance(
      userLocation.lat,
      userLocation.lng,
      item.poi.coords.lat,
      item.poi.coords.lng,
    );
    userDist = Number.isFinite(distance) ? distance : null;
  }
  const userDistLabel = formatTimelineDistance(userDist);

  const handleDragStart = (e: React.DragEvent) => {
    if (isMobile) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData('text/plain', JSON.stringify({ type: 'MOVE_ITEM', id: item.id }));
    e.dataTransfer.effectAllowed = 'copyMove';
  };
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragOver) setIsDragOver(true);
  };
  const handleDragLeave = (e: React.DragEvent<HTMLElement>) => {
    const next = e.relatedTarget;
    if (next instanceof Node && e.currentTarget.contains(next)) return;
    setIsDragOver(false);
  };
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    onItemDrop(e, dayIndex, item.timeSlotStr || '09:00');
  };
  const handleNoteKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    if (noteText.trim() === '') dismissedBlankNoteRef.current = true;
    setIsEditingNote(false);
    requestAnimationFrame(() => noteButtonRef.current?.focus());
  };
  const closeNoteEditor = () => {
    if (noteText.trim() === '') dismissedBlankNoteRef.current = true;
    setIsEditingNote(false);
  };

  const rowHeightClass = 'h-[1.75rem]';
  const showSecondRow = !!(item.poi.address || !item.isCustom || item.poi.visitDuration);

  // --- GEOMETRIA TIMELINE 3.0 ---
  // La linea verticale ospita SOLO le tappe (icona categoria al centro della card).
  // Lo spostamento "si stacca" dalla linea con un piccolo arco morbido verso sinistra.
  const safePrevRows = prevItemRows || 1;
  const myRows = showSecondRow ? 2 : 1;

  // Geometria orizzontale calcolata (vedi timelineLayout.ts): linea, raggio della curva
  // e larghezza del binario derivano dall'ingombro reale degli elementi.
  const LINE_X = TL_LINE_X;

  const nodeCenterRem = (myRows * ROW_HEIGHT_REM) / 2; // centro verticale della tappa
  const prevCenterRem = -(safePrevRows * ROW_HEIGHT_REM) / 2; // centro tappa precedente (sopra)
  const connectorPx = (nodeCenterRem - prevCenterRem) * rootFontPx;
  const movementMidRem = (prevCenterRem + nodeCenterRem) / 2; // punto medio fra le due tappe

  // Lo "spostamento" esiste solo se c'è un tragitto reale verso questa tappa.
  const hasMovement =
    typeof distanceFromPrev === 'number' &&
    Number.isFinite(distanceFromPrev) &&
    distanceFromPrev > 0 &&
    !item.isCustom;

  const transport = getTransportMode(item.transportMode);
  const distanceLabel = formatTimelineDistance(distanceFromPrev);

  const renderCustomIcon = (cls = 'w-4 h-4 text-stone-600') => {
    const Icon = CUSTOM_ICONS[item.customIcon || 'note'] || StickyNote;
    return <Icon className={cls} />;
  };

  const renderInfoBox = () => {
    return (
      <span
        className={`${durationStyle} leading-[1.75rem] text-center flex items-center justify-center gap-0.5 h-full`}
      >
        <Clock className="w-2.5 h-2.5 opacity-60" />
        {item.poi.visitDuration ? formatDurationCompact(item.poi.visitDuration) : '--'}
      </span>
    );
  };

  const deleteMsgData = getDeleteText({
    poiName: item.poi.name,
    timeSlot: item.timeSlotStr ? `delle ${item.timeSlotStr}` : '',
  });

  return (
    <SwipeToDelete
      onDelete={() => setShowDeleteConfirm(true)}
      label="Elimina"
      inlineLabel={item.isCustom}
      revealClassName="inset-y-[10%] rounded-xl"
    >
      <article
        ref={innerRef}
        draggable={!isMobile}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`group group/item relative m-0 min-w-0 w-full [min-inline-size:0] border-0 bg-transparent p-0 transition-all flex 
                ${!isMobile ? 'cursor-grab active:cursor-grabbing hover:bg-black/5' : ''} 
                ${isDragOver ? 'bg-indigo-100 ring-2 ring-indigo-500 scale-[1.02] z-floating-panel shadow-lg' : ''}
            `}
      >
        {/* FIX: HIGHLIGHT OVERLAY ABSOLUTE (FULL WIDTH) */}
        {/* Usiamo -left-2 e -right-2 per compensare il padding px-2 del contenitore padre (DiaryDay) */}
        {isHighlighted && (
          <>
            {/* Background Layer */}
            <div className="absolute -left-2 -right-2 top-0 bottom-0 bg-amber-100/60 pointer-events-none z-0"></div>

            {/* Bordo sopra il fondo della card, sotto il contenuto della timeline.
                z-dropdown lo portava sopra orari e testi durante lo scroll. */}
            <div className="absolute -left-2 -right-2 top-0 bottom-0 border-y-[1px] border-amber-500/80 pointer-events-none z-local-raised shadow-[inset_0_0_6px_rgba(245,158,11,0.1)]"></div>
          </>
        )}

        {/* COLUMN 1: TIMELINE — larghezza calcolata; il contenuto inizia esattamente dopo */}
        <div
          className="shrink-0 relative overflow-visible z-floating-panel pointer-events-none"
          style={{ width: `${TL_RAIL_W}px` }}
        >
          {/* LINEA VERTICALE CONTINUA (riferimento principale).
                    Su desktop (lg) i nodi sono più piccoli e la linea è leggermente più scura,
                    così torna ben visibile fra una tappa e l'altra. */}
          <div
            className="absolute top-0 bottom-0 w-[2px] -translate-x-1/2 bg-stone-300 lg:bg-stone-400 z-0"
            style={{ left: `${LINE_X}px` }}
          />

          {/* NODO INIZIALE */}
          {isFirstNode && (
            <div
              className="absolute top-0 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-stone-400 ring-4 ring-[#e7e5e4] z-10"
              style={{ left: `${LINE_X}px` }}
            />
          )}

          {/* NODO FINALE */}
          {isLastNode && (
            <div
              className="absolute bottom-0 -translate-x-1/2 translate-y-1/2 w-2.5 h-2.5 rounded-full bg-stone-400 ring-4 ring-[#e7e5e4] z-10"
              style={{ left: `${LINE_X}px` }}
            />
          )}

          {/* SPOSTAMENTO — la curva parte dalla linea, esce a sinistra e SOSTIENE l'icona del mezzo;
                    la distanza vive SULLA linea, nel vuoto fra le due tappe (niente colonne extra) */}
          {hasMovement && (
            <>
              <svg
                aria-hidden="true"
                className="absolute overflow-visible z-10 pointer-events-none"
                width={LINE_X}
                height={connectorPx}
                viewBox={`0 0 ${LINE_X} ${connectorPx}`}
                fill="none"
                style={{ left: 0, top: `${prevCenterRem}rem` }}
              >
                <path
                  d={`M ${LINE_X} ${connectorPx / 2 + 2} Q ${LINE_X} ${connectorPx / 2 - 12} ${LINE_X - TL_ARC_REACH} ${connectorPx / 2 - 12}`}
                  stroke="#a8a29e"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                  strokeLinecap="round"
                />
              </svg>

              {/* ICONA MEZZO — appoggiata sull'estremità sinistra della curva */}
              <button
                type="button"
                ref={transportAnchorRef}
                onClick={(e) => {
                  e.stopPropagation();
                  setTransportOpen((o) => !o);
                }}
                className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 z-20 flex h-[27px] w-[27px] items-center justify-center rounded-full border border-stone-300 bg-[#f5f5f4] shadow-sm transition-colors hover:border-amber-500 hover:bg-amber-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-600 lg:h-[23px] lg:w-[23px]`}
                style={{
                  left: `${LINE_X - TL_ARC_REACH}px`,
                  top: `calc(${movementMidRem}rem - 12px)`,
                }}
                aria-label={
                  transport ? `Mezzo: ${transport.label}` : 'Scegli il mezzo di trasporto'
                }
                aria-expanded={transportOpen}
                aria-haspopup="dialog"
              >
                {transport ? (
                  <span className="text-[12px] lg:text-[11px] leading-none">{transport.emoji}</span>
                ) : (
                  <Route className="w-3 h-3 text-stone-400" />
                )}
              </button>

              {/* DISTANZA — centrata SULLA linea verticale, fra le due tappe */}
              <span
                className="absolute -translate-x-1/2 -translate-y-1/2 z-20 px-1 rounded bg-[#e7e5e4] text-[9px] md:text-[10px] font-semibold text-stone-500 leading-none whitespace-nowrap"
                style={{ left: `${LINE_X}px`, top: `${movementMidRem}rem` }}
              >
                {distanceLabel}
              </span>
            </>
          )}

          {/* NODO "TAPPA RAGGIUNTA" — icona categoria, prominente, al centro delle due righe, SULLA linea */}
          <div
            className="absolute -translate-x-1/2 -translate-y-1/2 z-30"
            style={{ left: `${LINE_X}px`, top: `${nodeCenterRem}rem` }}
          >
            {item.isCustom ? (
              <div ref={iconAnchorRef}>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onIconClick(iconPickerOpen === item.id ? null : item.id);
                  }}
                  className="pointer-events-auto flex h-[27px] w-[27px] items-center justify-center rounded-full border border-stone-300 bg-[#e7e5e4] text-stone-700 shadow-sm transition-colors hover:border-amber-500 hover:text-amber-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-600 lg:h-[23px] lg:w-[23px]"
                  aria-label="Cambia icona della nota"
                  aria-expanded={iconPickerOpen === item.id}
                  aria-haspopup="dialog"
                >
                  {renderCustomIcon('w-3 h-3 text-stone-600')}
                </button>
                <AnchoredPopover
                  isOpen={iconPickerOpen === item.id}
                  onClose={() => onIconClick(null)}
                  anchorRef={iconAnchorRef}
                  align="left"
                  className="w-56 max-w-[calc(100vw-2rem)] rounded-lg border border-stone-300 bg-[#f5f5f4] p-2 shadow-xl"
                >
                  <div className="flex justify-between items-center mb-2 px-1 border-b border-stone-200 pb-1">
                    <span className="text-[10px] font-bold text-stone-500 uppercase tracking-wider">
                      Icona Nota
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onIconClick(null);
                      }}
                      className="p-1 text-stone-400 hover:text-stone-700 transition-colors rounded-full hover:bg-stone-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-stone-700"
                      aria-label="Chiudi"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-5 gap-2">
                    {Object.entries(CUSTOM_ICONS).map(([key, Icon]) => (
                      <button
                        type="button"
                        key={key}
                        onClick={() => onIconSelect(item.id, key)}
                        className="flex items-center justify-center rounded p-2 text-stone-700 transition-colors hover:bg-stone-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-stone-700"
                        aria-label={CUSTOM_ICON_LABELS[key] ?? key}
                        aria-pressed={(item.customIcon || 'note') === key}
                      >
                        <Icon className="w-5 h-5" />
                      </button>
                    ))}
                  </div>
                </AnchoredPopover>
              </div>
            ) : (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onViewDetail(item.poi);
                }}
                className={`pointer-events-auto flex h-[27px] w-[27px] items-center justify-center rounded-full border shadow-sm transition-colors hover:border-amber-500 hover:text-amber-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-600 lg:h-[23px] lg:w-[23px] ${item.completed ? 'text-emerald-700 border-emerald-300' : 'text-stone-700 border-stone-300'} bg-[#e7e5e4]`}
                aria-label={`Apri ${item.poi.name}`}
              >
                {getCategoryIcon(item.poi.category, 'w-3 h-3')}
              </button>
            )}
          </div>

          {/* POPOVER SCELTA MEZZO DI TRASPORTO */}
          {hasMovement && (
            <AnchoredPopover
              isOpen={transportOpen}
              onClose={() => setTransportOpen(false)}
              anchorRef={transportAnchorRef}
              align="left"
              className="w-56 max-w-[calc(100vw-2rem)] rounded-lg border border-stone-300 bg-[#f5f5f4] p-2 shadow-xl"
            >
              <div className="flex justify-between items-center mb-2 px-1 border-b border-stone-200 pb-1">
                <span className="text-[10px] font-bold text-stone-500 uppercase tracking-wider">
                  Mezzo di trasporto
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTransportOpen(false);
                  }}
                  className="p-1 text-stone-400 hover:text-stone-700 transition-colors rounded-full hover:bg-stone-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-stone-700"
                  aria-label="Chiudi"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-5 gap-1">
                {TRANSPORT_MODES.map((m) => (
                  <button
                    type="button"
                    key={m.key}
                    onClick={() => {
                      onTransportSelect(item.id, m.key);
                      setTransportOpen(false);
                    }}
                    className={`flex h-9 items-center justify-center rounded text-lg leading-none transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-stone-700 ${item.transportMode === m.key ? 'bg-amber-100 ring-1 ring-amber-400' : 'hover:bg-stone-200'}`}
                    aria-label={m.label}
                    aria-pressed={item.transportMode === m.key}
                  >
                    <span>{m.emoji}</span>
                  </button>
                ))}
              </div>
              {item.transportMode && (
                <button
                  type="button"
                  onClick={() => {
                    onTransportSelect(item.id, '');
                    setTransportOpen(false);
                  }}
                  className="mt-2 w-full rounded py-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-500 transition-colors hover:bg-stone-200 hover:text-stone-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-stone-700"
                >
                  Rimuovi mezzo
                </button>
              )}
            </AnchoredPopover>
          )}
        </div>

        {/* COLUMN 2: CONTENUTO (orario · nome · indirizzo) */}
        <div className="flex-1 min-w-0 flex bg-transparent pointer-events-none z-floating-panel">
          {/* CONTENUTO (orario · nome · indirizzo).
                    Il bordo destro vive QUI, sul contenitore di tutte le righe, così risulta
                    continuo per l'intera altezza della tappa (2 righe per i POI, 1 per le note)
                    invece di apparire spezzato riga per riga. */}
          <div className="flex-1 min-w-0 flex flex-col border-r border-stone-300/40">
            <div className={`${rowHeightClass} flex items-center relative z-floating-panel w-full`}>
              {/* TIME SLOT */}
              <div className="w-12 flex flex-col items-center justify-center shrink-0 h-full z-floating-panel relative pointer-events-auto leading-[1.75rem] border-r border-stone-300/30">
                {editingTimeId === item.id ? (
                  <select
                    ref={timeSelectRef}
                    className={`w-full bg-transparent text-stone-900 border-b border-stone-500 p-0 h-full leading-[1.75rem] appearance-none text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-600 ${timeSlotStyle}`}
                    aria-label="Orario della tappa"
                    value={item.timeSlotStr}
                    onChange={(e) => {
                      onTimeChange(item.id, e.target.value, dayIndex);
                      onSetEditingTime(null);
                    }}
                    onBlur={() => onSetEditingTime(null)}
                  >
                    <option value="" disabled>
                      --:--
                    </option>
                    {TIME_SLOTS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                ) : (
                  <button
                    type="button"
                    ref={timeButtonRef}
                    onClick={() => onSetEditingTime(item.id)}
                    className={`${timeSlotStyle} leading-[1.75rem] flex items-center justify-center w-full h-full hover:text-amber-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-600`}
                    aria-label={`Orario ${item.timeSlotStr || 'non impostato'}`}
                  >
                    {item.timeSlotStr || (
                      <span className="text-stone-400 font-mono text-xs">--:--</span>
                    )}
                  </button>
                )}
              </div>

              {/* POI NAME */}
              <div className="flex-1 flex items-center min-w-0 pl-2 h-full relative overflow-hidden z-floating-panel pointer-events-auto">
                {item.isCustom ? (
                  isEditingNote ? (
                    <input
                      ref={noteInputRef}
                      className={`flex-1 bg-transparent text-stone-900 placeholder-stone-500 leading-[1.75rem] border-b border-stone-400 h-full truncate focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-stone-700 ${poiNameStyle}`}
                      placeholder="Scrivi nota..."
                      value={noteText}
                      onChange={(e) => onNoteChange(item.id, e.target.value)}
                      onKeyDown={handleNoteKeyDown}
                      onBlur={closeNoteEditor}
                    />
                  ) : (
                    <button
                      type="button"
                      ref={noteButtonRef}
                      onClick={() => {
                        dismissedBlankNoteRef.current = false;
                        setIsEditingNote(true);
                      }}
                      aria-label={noteText.trim() ? 'Modifica nota' : 'Scrivi nota'}
                      className={`flex h-full flex-1 cursor-text items-center truncate border-0 bg-transparent p-0 text-left leading-[1.75rem] hover:text-stone-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-stone-700 ${poiNameStyle}`}
                    >
                      {noteText || (
                        <span className="text-stone-400 italic">Clicca per scrivere...</span>
                      )}
                    </button>
                  )
                ) : (
                  <h4 className="m-0 flex h-full min-w-0 w-full items-center">
                    <button
                      type="button"
                      onClick={() => onViewDetail(item.poi)}
                      className={`${poiNameStyle} h-full min-w-0 w-full truncate border-0 bg-transparent p-0 text-left leading-[1.75rem] cursor-pointer hover:text-amber-700 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-700`}
                    >
                      {item.poi.name}
                    </button>
                  </h4>
                )}
              </div>

              <div
                className={`flex items-center justify-end z-dropdown gap-1 shrink-0 pl-1 pointer-events-auto ${isMobile ? 'pr-12' : 'pr-1'}`}
              >
                {userDistLabel !== '' && (
                  <div className="flex items-center gap-0.5 text-[8px] md:text-[10px] font-bold text-emerald-600 bg-emerald-100/50 px-1 rounded border border-emerald-500/30 whitespace-nowrap shrink-0">
                    <Navigation className="w-2.5 h-2.5 fill-current transform rotate-45" />{' '}
                    {userDistLabel}
                  </div>
                )}
                {isBelowLg ? (
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(true)}
                    className="sr-only pointer-events-none focus-visible:not-sr-only focus-visible:pointer-events-auto focus-visible:absolute focus-visible:right-1 focus-visible:top-0 focus-visible:z-30 focus-visible:inline-flex focus-visible:h-[1.75rem] focus-visible:items-center focus-visible:bg-white focus-visible:px-2 focus-visible:text-xs focus-visible:font-bold focus-visible:text-red-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-600"
                  >
                    Elimina tappa
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(true)}
                    className="pointer-events-auto flex w-8 cursor-pointer items-center justify-center p-1 text-stone-400 opacity-100 transition-all duration-150 hover:text-red-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-600 [@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:focus-visible:pointer-events-auto [@media(hover:hover)]:focus-visible:opacity-100 [@media(hover:hover)]:group-hover:pointer-events-auto [@media(hover:hover)]:group-hover:opacity-100"
                    aria-label="Elimina tappa"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {showSecondRow && (
              <div
                className={`${rowHeightClass} flex items-center border-b border-stone-300/30 relative z-floating-panel w-full h-[1.75rem]`}
              >
                <div className="w-12 shrink-0 flex items-center justify-center h-full pointer-events-auto border-r border-stone-300/30 bg-[#e7e5e4]/50">
                  {renderInfoBox()}
                </div>

                <div
                  className={`flex-1 flex items-center min-w-0 h-full overflow-hidden pl-2 pointer-events-auto ${isMobile ? 'pr-12' : 'pr-9'}`}
                >
                  {item.poi.address ? (
                    hasGeographicCoords(item.poi.coords) ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (!hasGeographicCoords(item.poi.coords)) return;
                          openMap(item.poi.coords.lat, item.poi.coords.lng);
                        }}
                        className="h-full w-full truncate text-left text-[10px] font-medium leading-[1.75rem] text-stone-500 hover:text-amber-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-600"
                        aria-label={`Apri la mappa: ${item.poi.address}`}
                      >
                        {item.poi.address}
                      </button>
                    ) : (
                      <span className="h-full w-full truncate text-left text-[10px] font-medium leading-[1.75rem] text-stone-500">
                        {item.poi.address}
                      </span>
                    )
                  ) : (
                    <span className="text-[9px] text-stone-400 italic leading-[1.75rem] h-full flex items-center">
                      Nessun indirizzo
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* PULSANTE SPOSTA (sotto lg): assoluto e centrato sul blocco. right-4 lo stacca
                dal bordo dello swipe senza cambiare misura del pulsante. */}
        {isMobile && (
          <button
            type="button"
            onClick={() => onMobileMoveClick(item)}
            className="pointer-events-auto absolute right-4 top-1/2 z-dropdown flex h-6 w-7 -translate-y-1/2 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-600 shadow-sm transition-all hover:border-indigo-300 hover:bg-indigo-100 hover:text-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-indigo-700 active:scale-95"
            aria-label="Sposta tappa in un altro giorno"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
          </button>
        )}

        {/* MODALE CONFERMA ELIMINAZIONE (DARK GLASS DESIGN) */}
        <DeleteConfirmationModal
          isOpen={showDeleteConfirm}
          onClose={() => setShowDeleteConfirm(false)}
          onConfirm={() => {
            onRemove(item.id);
            setShowDeleteConfirm(false);
          }}
          title={deleteMsgData.title}
          message={deleteMsgData.body}
          confirmLabel={deleteMsgData.confirmLabel}
          cancelLabel={deleteMsgData.cancelLabel}
          variant="danger"
          icon={<Trash2 className="w-8 h-8 text-red-500" />}
        />
      </article>
    </SwipeToDelete>
  );
};
