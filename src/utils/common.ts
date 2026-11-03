import { Bed, Landmark, MapPin, Music, Scan, ShoppingBag, Sun, Utensils } from 'lucide-react';
import { getCachedSetting, SETTINGS_KEYS } from '../services/settingsService';
import type { PoiCategory, PointOfInterest } from '../types/index';
import { CITY_SERVICE_TYPE_VALUES, type CityServiceType } from '../types/models/City';
import { formatCivilDate } from './civilDate';

// NEW: Utility per correggere casing (es. tRECASE -> Trecase)
export const toTitleCase = (str: string) => {
  if (!str) return '';
  return str.replace(/\p{L}[\p{L}\p{M}]*/gu, (text) => {
    const first = text.charAt(0).toLocaleUpperCase('it-IT');
    return first + text.slice(1).toLocaleLowerCase('it-IT');
  });
};

export const formatDate = (dateString?: string) => {
  if (!dateString) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
    const civil = parseLocalCalendarDate(dateString);
    if (!civil) return '';
    return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' }).format(civil);
  }
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' }).format(date);
};

export const formatCurrency = (amount: number): string => {
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(amount);
};

export const formatVisitors = (num: number | undefined | null) => {
  if (num === undefined || num === null) return '-';
  if (num >= 1000000)
    return `${(num / 1000000).toLocaleString('it-IT', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })}M`;
  if (num >= 1000) return `${(num / 1000).toFixed(0)}k`;
  return num.toString();
};

/**
 * Parse YYYY-MM-DD as a local calendar date (midnight local).
 * Never use `new Date('YYYY-MM-DD')` — ES parses that as UTC and shifts the day in non-UTC TZ.
 */
export const parseLocalCalendarDate = (dateStr: string): Date | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const day = Number(dateStr.slice(8, 10));
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  // Reject overflow (e.g. 2026-02-31 → March)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
};

/** Format a local Date as YYYY-MM-DD. */
const formatLocalCalendarDate = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/** Consecutive local calendar days from start..end inclusive (YYYY-MM-DD strings). */
export const getDaysArray = (start: string, end: string): Date[] => {
  if (!start || !end) return [];
  const rangeStart = parseLocalCalendarDate(start);
  const rangeEnd = parseLocalCalendarDate(end);
  if (!rangeStart || !rangeEnd || rangeEnd < rangeStart) return [];

  const days: Date[] = [];
  for (
    let cursor = new Date(rangeStart.getFullYear(), rangeStart.getMonth(), rangeStart.getDate());
    cursor <= rangeEnd;
    cursor.setDate(cursor.getDate() + 1)
  ) {
    days.push(new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate()));
  }
  return days;
};

/** Inclusive day count for a local YYYY-MM-DD range (0 if invalid). */
export const countInclusiveLocalDays = (start: string, end: string): number =>
  getDaysArray(start, end).length;

/**
 * Add (or subtract) calendar days to a YYYY-MM-DD string in local time.
 * Returns null if the input is not a valid local calendar date.
 */
export const addLocalCalendarDays = (dateStr: string, deltaDays: number): string | null => {
  if (!Number.isFinite(deltaDays) || !Number.isInteger(deltaDays)) return null;
  const date = parseLocalCalendarDate(dateStr);
  if (!date) return null;
  date.setDate(date.getDate() + deltaDays);
  return formatLocalCalendarDate(date);
};

/** Display YYYY-MM-DD as DD/MM/YYYY without UTC shift. Empty string if invalid. */
export const formatLocalIsoDateDisplay = (dateStr: string): string => {
  const date = parseLocalCalendarDate(dateStr);
  if (!date) return '';
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
};

// --- PATCH APPLICATA ---
export const openMap = (lat: number, lng: number, name?: string, address?: string) => {
  // Stessa policy di open3DView / hasUsableCoords: finite, in range; solo (0,0) è placeholder.
  // Una sola coordinata a 0 (es. lat=0 equatore) resta valida — non usare if (lat && lng).
  const hasUsableCoords =
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0);

  const trimmedName = name?.trim() ?? '';
  const trimmedAddress = address?.trim() ?? '';
  let query: string;
  if (hasUsableCoords) {
    query =
      trimmedName && trimmedAddress
        ? `${trimmedName}, ${trimmedAddress}`
        : trimmedAddress || `${lat},${lng}`;
  } else if (trimmedAddress) {
    query = trimmedName ? `${trimmedName}, ${trimmedAddress}` : trimmedAddress;
  } else {
    return;
  }
  const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

  window.open(url, '_blank', 'noopener,noreferrer');
};

export const open3DView = (lat?: number, lng?: number, name?: string, address?: string) => {
  // Coordinate usabili: finite, in range geografico; (0,0) = placeholder non utilizzabile.
  // Una sola coordinata a 0 (es. lat=0 equatore) resta valida.
  const hasUsableCoords =
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0);

  if (hasUsableCoords) {
    // Genera URL per Google Maps in modalità "map_action=map" con "tilt" per forzare il 3D
    // Se 3D non è disponibile nell'area, Google fa fallback automatico su 2D/Sat
    const url = `https://www.google.com/maps/@?api=1&map_action=map&center=${lat},${lng}&zoom=19&tilt=75&heading=0`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  // 2. Fallback su Address (Search) se coordinate assenti
  else if (address) {
    const query = name ? `${name}, ${address}` : address;
    const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }
};
// --- FINE PATCH ---

// --- CENTRALIZED POI UI HELPERS ---

export const getPoiCategoryLabel = (category: string): string => {
  switch (category) {
    case 'monument':
      return 'Destinazioni';
    case 'food':
      return 'Sapori';
    case 'hotel':
      return 'Alloggi';
    case 'nature':
      return 'Natura';
    case 'discovery':
      return 'Novità';
    case 'leisure':
      return 'Svago';
    case 'shop':
      return 'Shopping';
    default:
      return category.charAt(0).toUpperCase() + category.slice(1);
  }
};

export const getSubCategoryLabel = (subCat: string): string => {
  if (!subCat) return '';
  const lower = subCat.toLowerCase().trim();
  switch (lower) {
    // CIBO (Sapori)
    case 'restaurant':
      return 'Ristorante';
    case 'pizzeria':
      return 'Pizzeria';
    case 'trattoria':
      return 'Trattoria / Osteria';
    case 'street_food':
      return 'Street Food';
    case 'pastry':
      return 'Pasticceria';
    case 'gelato':
      return 'Gelateria';
    case 'cafe':
      return 'Caffetteria';
    case 'bakery':
      return 'Forno / Panetteria';
    case 'gastronomy':
      return 'Gastronomia';
    case 'dairy':
      return 'Caseificio';
    case 'braceria':
      return 'Braceria / Steakhouse'; // NEW
    case 'fast_food':
      return 'Fast Food'; // NEW

    // SVAGO (Leisure) - Include Nightlife ora
    case 'pub':
      return 'Pub & Birreria';
    case 'wine_bar':
      return 'Enoteca / Wine Bar';
    case 'cocktail_bar':
      return 'Cocktail Bar';
    case 'disco':
      return 'Discoteca / Club';
    case 'cinema':
      return 'Cinema';
    case 'theater':
      return 'Teatro';
    case 'spa':
      return 'SPA & Benessere';
    case 'water_park':
      return 'Acquapark';
    case 'zoo':
      return 'Zoo / Acquario';
    case 'playground':
      return 'Parco Giochi'; // NEW
    case 'stadium':
      return 'Stadio / Sport';

    // NATURA / MARE
    case 'beach_club':
      return 'Lido / Beach Club';
    case 'beach_free':
      return 'Spiaggia Libera'; // Distinct
    case 'park':
      return 'Parco Pubblico';
    case 'garden':
      return 'Giardino / Villa';
    case 'hiking':
      return 'Sentiero / Trekking';
    case 'viewpoint':
      return 'Belvedere / Panorama';
    case 'lake':
      return 'Lago';
    case 'river':
      return 'Fiume / Cascata';
    case 'reserve':
      return 'Riserva Naturale';

    // CULTURA (Monumenti)
    case 'church':
      return 'Chiesa / Luogo Sacro';
    case 'castle':
      return 'Castello / Fortezza';
    case 'museum':
      return 'Museo';
    case 'gallery':
      return "Galleria d'Arte";
    case 'square':
      return 'Piazza'; // Already present
    case 'archaeology':
      return 'Sito Archeologico';
    case 'palace':
      return 'Palazzo Storico';
    case 'monument':
      return 'Monumento / Statua';
    case 'library':
      return 'Biblioteca';

    // SHOPPING
    case 'fashion':
      return 'Moda & Abbigliamento';
    case 'crafts':
      return 'Artigianato Locale'; // Ceramiche, Presepi...
    case 'jewelry':
      return 'Gioielleria';
    case 'souvenir':
      return 'Souvenir';
    case 'market':
      return 'Mercato Rionale';
    case 'mall':
      return 'Centro Commerciale';
    case 'food_shop':
      return 'Prodotti Tipici (Vendita)'; // Diversi da ristorazione

    // HOTEL
    case 'hotel':
      return 'Hotel';
    case 'resort':
      return 'Resort';
    case 'bnb':
      return 'B&B';
    case 'apartment':
      return 'Casa Vacanze';
    case 'hostel':
      return 'Ostello';
    case 'guest_house':
      return 'Affittacamere';

    // DEFAULT FALLBACK
    default:
      return subCat.charAt(0).toUpperCase() + subCat.slice(1).replace(/_/g, ' ');
  }
};

export const getPoiIcon = (category: PoiCategory) => {
  switch (category) {
    case 'monument':
      return Landmark;
    case 'food':
      return Utensils;
    case 'hotel':
      return Bed;
    case 'shop':
      return ShoppingBag;
    case 'nature':
      return Sun;
    case 'discovery':
      return Scan;
    case 'leisure':
      return Music;
    default:
      return MapPin;
  }
};

export const getPoiColorStyle = (category: string) => {
  switch (category) {
    case 'monument':
      return {
        bg: 'bg-violet-500/20',
        text: 'text-violet-200',
        border: 'border-violet-500/50',
        icon: 'text-violet-400',
      };
    case 'food':
      return {
        bg: 'bg-orange-500/20',
        text: 'text-orange-200',
        border: 'border-orange-500/50',
        icon: 'text-orange-400',
      };
    case 'nature':
      return {
        bg: 'bg-emerald-500/20',
        text: 'text-emerald-200',
        border: 'border-emerald-500/50',
        icon: 'text-emerald-400',
      };
    case 'shop':
      return {
        bg: 'bg-fuchsia-500/20',
        text: 'text-fuchsia-200',
        border: 'border-fuchsia-500/50',
        icon: 'text-fuchsia-400',
      };
    case 'leisure':
      return {
        bg: 'bg-cyan-500/20',
        text: 'text-cyan-200',
        border: 'border-cyan-500/50',
        icon: 'text-cyan-400',
      };
    case 'hotel':
      return {
        bg: 'bg-blue-500/20',
        text: 'text-blue-200',
        border: 'border-blue-500/50',
        icon: 'text-blue-400',
      };
    default:
      return {
        bg: 'bg-indigo-500/20',
        text: 'text-indigo-200',
        border: 'border-indigo-500/50',
        icon: 'text-indigo-400',
      };
  }
};

export const isPoiNew = (poi: PointOfInterest): boolean => {
  if (poi.showcaseExpiry) return poi.showcaseExpiry >= formatCivilDate(new Date());
  if (poi.category === 'discovery') return true;
  if (poi.dateAdded) {
    const added = new Date(poi.dateAdded);
    const limit = new Date();
    limit.setDate(limit.getDate() - 90);
    return added >= limit;
  }
  return false;
};

// Robust DataURL → File. Invalid input throws (no empty/placeholder File).
export const dataURLtoFile = (dataurl: string, filename: string): File => {
  const arr = dataurl.split(',');
  if (arr.length < 2) {
    throw new Error('Invalid data URL format');
  }

  const mimeMatch = arr[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';

  const bstr = atob(arr[1].trim());
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new File([u8arr], filename, { type: mime });
};

const compressImageGeneric = (file: File, maxWidth: number, quality: number): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const elem = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > maxWidth) {
            height *= maxWidth / width;
            width = maxWidth;
          }
        } else {
          if (height > maxWidth) {
            width *= maxWidth / height;
            height = maxWidth;
          }
        }
        elem.width = width;
        elem.height = height;
        const ctx = elem.getContext('2d');
        if (!ctx) return reject(new Error('Canvas error'));
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(elem.toDataURL('image/jpeg', quality));
      };
      img.onerror = (e) => reject(e);
    };
    reader.onerror = (e) => reject(e);
  });
};

export const compressImage = (file: File) => compressImageGeneric(file, 1024, 0.7);
export const compressImageHighQuality = (file: File) => compressImageGeneric(file, 1920, 0.9);

export const canonicalCityServiceType = (value: string): CityServiceType => {
  for (const candidate of CITY_SERVICE_TYPE_VALUES) {
    if (candidate === value) return candidate;
  }
  return 'other';
};

export const getSafeServiceType = (rawType: string): string => {
  const t = rawType ? rawType.toLowerCase().trim() : 'other';
  const validTypes = [
    'airport',
    'train',
    'bus',
    'taxi',
    'maritime',
    'other',
    'emergency',
    'pharmacy',
    'guide',
    'transport',
    'info',
    'hospital',
    'police',
    'fire',
    'atm',
    'consulate',
    'parking',
    'rental',
    'post',
    'water',
    'luggage',
  ];
  if (validTypes.includes(t)) return t;
  if (t.includes('aeroport') || t.includes('aereo') || t.includes('volo')) return 'airport';
  if (
    t.includes('treno') ||
    t.includes('ferrovi') ||
    t.includes('stazione') ||
    t.includes('metro') ||
    t.includes('circum')
  )
    return 'train';
  if (
    t.includes('bus') ||
    t.includes('autobus') ||
    t.includes('tram') ||
    t.includes('pullman') ||
    t.includes('navetta')
  )
    return 'bus';
  // Parking before taxi: "parcheggio" must not match the taxi fuzzy branch.
  if (t.includes('parcheg') || t.includes('parking')) return 'parking';
  // Police before the taxi "car" token: "carabinieri" contains "car".
  if (
    t.includes('polizia') ||
    t.includes('carabinieri') ||
    t.includes('vigili') ||
    t.includes('questura')
  )
    return 'police';
  if (
    t.includes('taxi') ||
    t.includes('ncc') ||
    t.includes('noleggio') ||
    t.includes('auto') ||
    t.includes('car')
  )
    return 'taxi';
  if (
    t.includes('porto') ||
    t.includes('nave') ||
    t.includes('traghetto') ||
    t.includes('aliscafo') ||
    t.includes('marittim')
  )
    return 'maritime';
  if (
    t.includes('ospedale') ||
    t.includes('pronto soccorso') ||
    t.includes('medico') ||
    t.includes('clinica') ||
    t.includes('sanit')
  )
    return 'hospital';
  if (t.includes('farmacia') || t.includes('parafarmacia')) return 'pharmacy';
  if (t.includes('pompieri') || t.includes('fuoco')) return 'fire';
  if (t.includes('emergenza') || t.includes('soccorso')) return 'emergency';
  if (t.includes('post')) return 'post';
  if (t.includes('banca') || t.includes('bancomat') || t.includes('atm')) return 'atm';
  if (t.includes('info') || t.includes('turism') || t.includes('pro loco')) return 'info';
  if (t.includes('bagagli')) return 'luggage';
  if (t.includes('acqua') || t.includes('fontan')) return 'water';
  if (t.includes('consolato') || t.includes('ambasciata')) return 'consulate';
  return 'other';
};

// --- FIX: SANITIZZAZIONE EVENTI DINAMICA ---
// Usa la mappa tassonomica recuperata dal DB (o fallback)
export const getSafeEventCategory = (rawCat: string): string => {
  if (!rawCat) return 'Altro';
  const c = rawCat.toLowerCase().trim();

  // Recupera mappa dalla cache (sincrona)
  const map = getCachedSetting<Record<string, string>>(SETTINGS_KEYS.EVENT_TAXONOMY_MAP) || {};

  // Itera attraverso le chiavi (sinonimi) della mappa
  for (const [key, canonical] of Object.entries(map)) {
    if (c.includes(key)) {
      return canonical;
    }
  }

  // Fallback se nessun match
  return 'Altro';
};
