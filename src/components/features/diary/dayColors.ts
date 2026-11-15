/**
 * Tavolozza dei giorni del diario.
 * Il valore persistito è `className` in `itinerary.dayStyles[dayIndex]`.
 * `hex` è la stessa tinta, per la barra DAY il cui sfondo è definito nel CSS del tab.
 */
export interface DayColor {
  id: string;
  className: string;
  label: string;
  hex: string;
  hexDeep: string;
}

export const DAY_COLORS: readonly DayColor[] = [
  {
    id: 'sea',
    className: 'bg-sky-700 text-white',
    label: 'Blu Mare',
    hex: '#0369a1',
    hexDeep: '#075985',
  },
  {
    id: 'emerald',
    className: 'bg-emerald-700 text-white',
    label: 'Verde Natura',
    hex: '#047857',
    hexDeep: '#065f46',
  },
  {
    id: 'yellow',
    className: 'bg-[#eab308] text-white',
    label: 'Giallo Oro',
    hex: '#eab308',
    hexDeep: '#947105',
  },
  {
    id: 'rose',
    className: 'bg-[#f43f5e] text-white',
    label: 'Rosso Vivo',
    hex: '#f43f5e',
    hexDeep: '#d90c2f',
  },
  {
    id: 'amber',
    className: 'bg-amber-700 text-white',
    label: 'Ambra',
    hex: '#b45309',
    hexDeep: '#92400e',
  },
  {
    id: 'blue',
    className: 'bg-blue-600 text-white',
    label: 'Blu',
    hex: '#2563eb',
    hexDeep: '#1d4ed8',
  },
  {
    id: 'slate',
    className: 'bg-slate-600 text-white',
    label: 'Grigio Urbano',
    hex: '#475569',
    hexDeep: '#334155',
  },
];

/**
 * Classi già salvate con una tinta precedente dello stesso colore.
 * Il valore nel diario non viene riscritto: la resa usa la tavolozza attuale.
 */
const LEGACY_CLASS_TO_ID: Record<string, string> = {
  'bg-amber-600 text-white': 'amber',
  'bg-emerald-600 text-white': 'emerald',
  'bg-yellow-700 text-white': 'yellow',
  'bg-[#887600] text-white': 'yellow',
  'bg-[#946b00] text-white': 'yellow',
  'bg-rose-600 text-white': 'rose',
  'bg-[#c62828] text-white': 'rose',
};

/**
 * Sfondo e testo di intestazione e tab del giorno.
 * Lo sfondo è sempre `hex`. Il testo è bianco se raggiunge 4,5:1, altrimenti stone-900.
 */
const WHITE = '#ffffff';
const INK = '#1c1917';

function linearChannel(hex: string, offset: number): number {
  const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  return (
    0.2126 * linearChannel(hex, 1) + 0.7152 * linearChannel(hex, 3) + 0.0722 * linearChannel(hex, 5)
  );
}

export function contrastRatio(foreground: string, background: string): number {
  const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background));
  const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

export interface DayTitleTone {
  background: string;
  foreground: string;
}

export function dayTitleTone(color: DayColor): DayTitleTone {
  const background = color.hex;
  const foreground = contrastRatio(WHITE, background) >= 4.5 ? WHITE : INK;
  return { background, foreground };
}

/** Quota della tinta del giorno nel box azioni: il resto è bianco, così il box resta più chiaro della pill. */
const ACTION_SURFACE_AMOUNT = 0.38;

function mixChannel(hex: string, offset: number): string {
  const channel = Number.parseInt(hex.slice(offset, offset + 2), 16);
  const mixed = Math.round(channel * ACTION_SURFACE_AMOUNT + 255 * (1 - ACTION_SURFACE_AMOUNT));
  return mixed.toString(16).padStart(2, '0');
}

/** Sfondo del box nota/colore: la stessa `hex` del giorno, alleggerita. */
export function dayActionSurface(color: DayColor): string {
  const { hex } = color;
  return `#${mixChannel(hex, 1)}${mixChannel(hex, 3)}${mixChannel(hex, 5)}`;
}

/** Colore del giorno: il valore salvato, oppure il blu mare se non c'è una scelta. */
export function resolveDayColor(stored: string | undefined): DayColor {
  const current = DAY_COLORS.find((color) => color.className === stored);
  if (current) return current;
  const legacyId = stored ? LEGACY_CLASS_TO_ID[stored] : undefined;
  return DAY_COLORS.find((color) => color.id === legacyId) ?? DAY_COLORS[0];
}
