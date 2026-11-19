import type { TableRow as DocxTableRow, FileChild, ParagraphChild } from 'docx';
import FileSaver from 'file-saver';
import {
  EXPORT_LOGO_VIEWBOX_HEIGHT,
  EXPORT_LOGO_VIEWBOX_WIDTH,
} from '@/components/export/ExportLogo';
import { diaryNotesToPlainText } from '@/components/features/diary/notes/diaryNotesDocumentToPlainText';
import { publicSiteHost } from '@/config/publicSite';
import type { Itinerary, ItineraryItem } from '../types';
import { buildHeroCoverCollagePlan, heroCoverStackImageHeight } from './heroCoverCollagePlan';
import type { PreparedItinerary, PreparedItineraryItem } from './pdfUtils';

// --- CONFIGURAZIONE STILI WORD ---
const STYLES = {
  TITLE_SIZE: 52, // 26pt
  SUBTITLE_SIZE: 24, // 12pt
  HEADING_SIZE: 28, // 14pt
  BODY_SIZE: 22, // 11pt
  SMALL_SIZE: 18, // 9pt
  ACCENT_COLOR: 'D97706', // Amber 600
  TEXT_COLOR: '1F2937', // Slate 800
  GRAY_COLOR: '6B7280', // Slate 500
  RED_COLOR: 'DC2626', // Red 600
};

// Helper Mappatura Nomi Risorse
const getResourceLabel = (type: string) => {
  const t = (type || '').toLowerCase();
  if (t === 'operator' || t.includes('agency')) return 'Tour Operator';
  if (t === 'guide') return 'Guida Turistica';
  if (t === 'service') return 'Servizio';
  return 'Partner';
};

// Helper per risolvere i nomi città dagli ID
const resolveCityName = (cityId: string, citiesMap: Record<string, string>): string => {
  if (!cityId) return '';
  // Se abbiamo il nome nella mappa, usalo. Altrimenti prova a pulire l'ID.
  if (citiesMap[cityId]) return citiesMap[cityId];
  return cityId.replace(/_/g, ' ');
};

// Helper per processare Base64 -> Uint8Array per docx
const base64ToUint8Array = (base64: string): Uint8Array | null => {
  if (!base64 || typeof base64 !== 'string' || !base64.includes(',')) return null;
  try {
    const base64Data = base64.split(',')[1];
    const binaryString = atob(base64Data);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
};

type DocxImageType = 'jpg' | 'png' | 'gif' | 'bmp';

/** Bytes del data-URL; null se assente o non decodificabile. */
const bytesFor = (dataUrl?: string | null): Uint8Array | null => {
  if (!dataUrl) return null;
  const bytes = base64ToUint8Array(dataUrl);
  return bytes && bytes.length > 0 ? bytes : null;
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const GIF87_SIGNATURE = [0x47, 0x49, 0x46, 0x38, 0x37, 0x61] as const;
const GIF89_SIGNATURE = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61] as const;

function hasSignature(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) return false;
  return signature.every((value, index) => bytes[index] === value);
}

function uint32BE(bytes: Uint8Array, offset: number): number | null {
  if (offset < 0 || offset + 4 > bytes.length) return null;
  const b0 = bytes[offset];
  const b1 = bytes[offset + 1];
  const b2 = bytes[offset + 2];
  const b3 = bytes[offset + 3];
  if (b0 === undefined || b1 === undefined || b2 === undefined || b3 === undefined) return null;
  return (b0 * 0x1000000 + b1 * 0x10000 + b2 * 0x100 + b3) >>> 0;
}

function uint16BE(bytes: Uint8Array, offset: number): number | null {
  if (offset < 0 || offset + 2 > bytes.length) return null;
  const b0 = bytes[offset];
  const b1 = bytes[offset + 1];
  if (b0 === undefined || b1 === undefined) return null;
  return b0 * 0x100 + b1;
}

function uint16LE(bytes: Uint8Array, offset: number): number | null {
  if (offset < 0 || offset + 2 > bytes.length) return null;
  const b0 = bytes[offset];
  const b1 = bytes[offset + 1];
  if (b0 === undefined || b1 === undefined) return null;
  return b0 + b1 * 0x100;
}

function uint32LE(bytes: Uint8Array, offset: number): number | null {
  if (offset < 0 || offset + 4 > bytes.length) return null;
  const b0 = bytes[offset];
  const b1 = bytes[offset + 1];
  const b2 = bytes[offset + 2];
  const b3 = bytes[offset + 3];
  if (b0 === undefined || b1 === undefined || b2 === undefined || b3 === undefined) return null;
  return (b0 + b1 * 0x100 + b2 * 0x10000 + b3 * 0x1000000) >>> 0;
}

function int32LE(bytes: Uint8Array, offset: number): number | null {
  const value = uint32LE(bytes, offset);
  if (value === null) return null;
  return value > 0x7fffffff ? value - 0x100000000 : value;
}

const PNG_CRC_TABLE = new Uint32Array(256);
for (let index = 0; index < 256; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  PNG_CRC_TABLE[index] = value >>> 0;
}

function pngCrc(bytes: Uint8Array, offset: number, length: number): number | null {
  let crc = 0xffffffff;
  for (let index = 0; index < length; index += 1) {
    const value = bytes[offset + index];
    const table = PNG_CRC_TABLE[(crc ^ (value ?? 0)) & 0xff];
    if (value === undefined || table === undefined) return null;
    crc = table ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunkType(bytes: Uint8Array, offset: number): string | null {
  if (offset < 0 || offset + 4 > bytes.length) return null;
  let type = '';
  for (let index = 0; index < 4; index += 1) {
    const value = bytes[offset + index];
    const isLetter =
      value !== undefined && ((value >= 65 && value <= 90) || (value >= 97 && value <= 122));
    if (!isLetter) return null;
    type += String.fromCharCode(value);
  }
  return type;
}

const PNG_CRITICAL_CHUNKS = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND']);

function isCriticalChunk(type: string): boolean {
  const first = type.charCodeAt(0);
  return first >= 65 && first <= 90;
}

function isReservedChunkBitClear(type: string): boolean {
  const third = type.charCodeAt(2);
  return third >= 65 && third <= 90;
}

/** Limite PNG: 2^31−1, per restare nei 32 bit con segno usati dal formato. */
const PNG_MAX_DIMENSION = 2_147_483_647;

function isValidIhdr(
  bytes: Uint8Array,
  offset: number,
): { colorType: number; bitDepth: number } | null {
  const width = uint32BE(bytes, offset);
  const height = uint32BE(bytes, offset + 4);
  const depth = bytes[offset + 8];
  const colorType = bytes[offset + 9];
  const compression = bytes[offset + 10];
  const filter = bytes[offset + 11];
  const interlace = bytes[offset + 12];
  if (width === null || height === null || width < 1 || height < 1) return null;
  if (width > PNG_MAX_DIMENSION || height > PNG_MAX_DIMENSION) return null;
  if (depth === undefined || colorType === undefined || compression !== 0 || filter !== 0) {
    return null;
  }
  if (interlace !== 0 && interlace !== 1) return null;
  const allowed: Readonly<Record<number, readonly number[]>> = {
    0: [1, 2, 4, 8, 16],
    2: [8, 16],
    3: [1, 2, 4, 8],
    4: [8, 16],
    6: [8, 16],
  };
  const depths = allowed[colorType];
  if (!depths?.includes(depth)) return null;
  return { colorType, bitDepth: depth };
}

const PNG_ONCE = new Set([
  'cHRM',
  'gAMA',
  'iCCP',
  'sBIT',
  'sRGB',
  'bKGD',
  'hIST',
  'tRNS',
  'pHYs',
  'tIME',
]);
const PNG_BEFORE_PALETTE = new Set(['cHRM', 'gAMA', 'iCCP', 'sBIT', 'sRGB']);

/** Campione PNG a 16 bit: i bit alti devono essere zero se la profondità è minore. */
function pngSamplesFitBitDepth(
  bytes: Uint8Array,
  offset: number,
  count: number,
  bitDepth: number,
): boolean {
  const maximum = 2 ** bitDepth - 1;
  for (let index = 0; index < count; index += 1) {
    const sample = uint16BE(bytes, offset + index * 2);
    if (sample === null || sample > maximum) return false;
  }
  return true;
}

function isValidTrns(
  bytes: Uint8Array,
  offset: number,
  colorType: number,
  bitDepth: number,
  length: number,
  sawPalette: boolean,
  paletteEntries: number,
): boolean {
  if (colorType === 0) return length === 2 && pngSamplesFitBitDepth(bytes, offset, 1, bitDepth);
  if (colorType === 2) return length === 6 && pngSamplesFitBitDepth(bytes, offset, 3, bitDepth);
  if (colorType === 3) return sawPalette && length >= 1 && length <= paletteEntries;
  return false;
}

function isValidBkgd(
  bytes: Uint8Array,
  offset: number,
  colorType: number,
  bitDepth: number,
  length: number,
  sawPalette: boolean,
  paletteEntries: number,
): boolean {
  if (colorType === 0 || colorType === 4) {
    return length === 2 && pngSamplesFitBitDepth(bytes, offset, 1, bitDepth);
  }
  if (colorType === 2 || colorType === 6) {
    return length === 6 && pngSamplesFitBitDepth(bytes, offset, 3, bitDepth);
  }
  if (colorType !== 3 || !sawPalette || length !== 1) return false;
  const index = bytes[offset];
  return index !== undefined && index < paletteEntries;
}

function isValidSbit(
  bytes: Uint8Array,
  offset: number,
  length: number,
  colorType: number,
  bitDepth: number,
): boolean {
  const expectedLength: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 3, 4: 2, 6: 4 };
  const expected = expectedLength[colorType];
  if (expected === undefined || length !== expected) return false;
  const sampleDepth = colorType === 3 ? 8 : bitDepth;
  for (let index = 0; index < length; index += 1) {
    const bits = bytes[offset + index];
    if (bits === undefined || bits < 1 || bits > sampleDepth) return false;
  }
  return true;
}

/** tIME: 7 byte, mese 1–12, giorno 1–31, ora 0–23, minuti 0–59, secondi 0–60. */
function isValidTime(bytes: Uint8Array, offset: number, length: number): boolean {
  if (length !== 7) return false;
  const month = bytes[offset + 2];
  const day = bytes[offset + 3];
  const hour = bytes[offset + 4];
  const minute = bytes[offset + 5];
  const second = bytes[offset + 6];
  if (
    month === undefined ||
    day === undefined ||
    hour === undefined ||
    minute === undefined ||
    second === undefined
  ) {
    return false;
  }
  return (
    month >= 1 && month <= 12 && day >= 1 && day <= 31 && hour <= 23 && minute <= 59 && second <= 60
  );
}

/**
 * iCCP minimo: nome Latin-1 da 1 a 79 caratteri, separatore nullo, metodo 0
 * e almeno un byte di profilo. Il profilo non viene decompresso.
 */
function isValidIccp(bytes: Uint8Array, offset: number, length: number): boolean {
  if (length < 4) return false;
  let nameEnd = -1;
  const limit = Math.min(length, 80);
  for (let index = 0; index < limit; index += 1) {
    const value = bytes[offset + index];
    if (value === undefined) return false;
    if (value === 0) {
      nameEnd = index;
      break;
    }
    const printable = (value >= 32 && value <= 126) || value >= 161;
    if (!printable) return false;
  }
  if (nameEnd < 1) return false;
  if (bytes[offset + nameEnd + 1] !== 0) return false;
  return nameEnd + 2 < length;
}

/**
 * PNG strutturale: firma, IHDR, bit riservato, CRC, PLTE, lunghezze dei chunk standard,
 * ordine, IDAT consecutivi e IEND. Un chunk diverso da IDAT, compreso tIME, chiude la
 * sequenza. sRGB e iCCP non possono coesistere. Non decodifica i pixel.
 */
function isPng(bytes: Uint8Array): boolean {
  if (!hasSignature(bytes, PNG_SIGNATURE)) return false;
  let offset = PNG_SIGNATURE.length;
  let sawHeader = false;
  let sawPalette = false;
  let sawTransparency = false;
  let sawBackground = false;
  let sawData = false;
  let dataClosed = false;
  let closed = false;
  let colorType = -1;
  let bitDepth = 0;
  let paletteEntries = 0;
  const seenOnce = new Set<string>();
  while (offset < bytes.length) {
    if (closed) return false;
    const length = uint32BE(bytes, offset);
    const type = chunkType(bytes, offset + 4);
    if (length === null || type === null || offset + 12 + length > bytes.length) return false;
    if (!isReservedChunkBitClear(type)) return false;
    const checksum = uint32BE(bytes, offset + 8 + length);
    const actual = pngCrc(bytes, offset + 4, 4 + length);
    if (checksum === null || actual === null || checksum !== actual) return false;
    if (!sawHeader && type !== 'IHDR') return false;
    if (isCriticalChunk(type) && !PNG_CRITICAL_CHUNKS.has(type)) return false;
    if (PNG_ONCE.has(type)) {
      if (seenOnce.has(type)) return false;
      seenOnce.add(type);
    }
    if (PNG_BEFORE_PALETTE.has(type) && (sawPalette || sawData)) return false;
    if (sawData && type !== 'IDAT') dataClosed = true;
    if (type === 'IHDR') {
      const header = isValidIhdr(bytes, offset + 8);
      if (sawHeader || length !== 13 || !header) return false;
      sawHeader = true;
      colorType = header.colorType;
      bitDepth = header.bitDepth;
    } else if (type === 'PLTE') {
      const entries = length / 3;
      const maxEntries = colorType === 3 ? 2 ** bitDepth : 256;
      if (
        sawPalette ||
        sawData ||
        colorType === 0 ||
        colorType === 4 ||
        length === 0 ||
        length % 3 !== 0 ||
        entries > maxEntries ||
        entries > 256 ||
        sawTransparency ||
        sawBackground
      ) {
        return false;
      }
      sawPalette = true;
      paletteEntries = entries;
    } else if (type === 'IDAT') {
      if (dataClosed || (colorType === 3 && !sawPalette)) return false;
      sawData = true;
    } else if (type === 'IEND') {
      if (length !== 0) return false;
      closed = true;
    } else if (type === 'hIST') {
      if (sawData || !sawPalette || length !== paletteEntries * 2) return false;
    } else if (type === 'tRNS') {
      if (
        sawData ||
        !isValidTrns(bytes, offset + 8, colorType, bitDepth, length, sawPalette, paletteEntries)
      ) {
        return false;
      }
      sawTransparency = true;
    } else if (type === 'bKGD') {
      if (
        sawData ||
        !isValidBkgd(bytes, offset + 8, colorType, bitDepth, length, sawPalette, paletteEntries)
      ) {
        return false;
      }
      sawBackground = true;
    } else if (type === 'tIME') {
      if (!isValidTime(bytes, offset + 8, length)) return false;
    } else if (type === 'iCCP') {
      if (seenOnce.has('sRGB') || !isValidIccp(bytes, offset + 8, length)) return false;
    } else if (type === 'gAMA') {
      const gamma = uint32BE(bytes, offset + 8);
      if (length !== 4 || gamma === null || gamma < 1) return false;
    } else if (type === 'cHRM') {
      if (length !== 32) return false;
    } else if (type === 'sRGB') {
      const intent = bytes[offset + 8];
      if (seenOnce.has('iCCP') || length !== 1 || intent === undefined || intent > 3) return false;
    } else if (type === 'pHYs') {
      const unit = bytes[offset + 16];
      if (sawData || length !== 9 || unit === undefined || unit > 1) return false;
    } else if (type === 'sBIT') {
      if (!isValidSbit(bytes, offset + 8, length, colorType, bitDepth)) return false;
    }
    offset += 12 + length;
  }
  return sawHeader && sawData && closed && offset === bytes.length;
}

function readGifSubBlocks(
  bytes: Uint8Array,
  offset: number,
): { next: number; size: number } | null {
  let cursor = offset;
  let size = 0;
  while (cursor < bytes.length) {
    const block = bytes[cursor];
    if (block === undefined) return null;
    cursor += 1;
    if (block === 0) return { next: cursor, size };
    cursor += block;
    if (cursor > bytes.length) return null;
    size += block;
  }
  return null;
}

/** Graphic Control Extension: un solo sub-block di 4 byte e il terminatore. */
function gifFixedBlock(bytes: Uint8Array, offset: number, size: number): number | null {
  if (bytes[offset] !== size) return null;
  const end = offset + 1 + size;
  if (end >= bytes.length || bytes[end] !== 0) return null;
  return end + 1;
}

/** Plain Text Extension: blocco fisso di 12 byte, poi il testo e il terminatore. */
function gifPlainText(
  bytes: Uint8Array,
  offset: number,
  screenWidth: number,
  screenHeight: number,
): number | null {
  if (bytes[offset] !== 12) return null;
  const left = uint16LE(bytes, offset + 1);
  const top = uint16LE(bytes, offset + 3);
  const width = uint16LE(bytes, offset + 5);
  const height = uint16LE(bytes, offset + 7);
  const cellWidth = bytes[offset + 9];
  const cellHeight = bytes[offset + 10];
  if (
    left === null ||
    top === null ||
    width === null ||
    height === null ||
    width < 1 ||
    height < 1 ||
    cellWidth === undefined ||
    cellHeight === undefined ||
    cellWidth < 1 ||
    cellHeight < 1 ||
    left > screenWidth - width ||
    top > screenHeight - height
  ) {
    return null;
  }
  return readGifSubBlocks(bytes, offset + 13)?.next ?? null;
}

/**
 * GIF strutturale: intestazione, logical screen, tabelle colore, descrittori immagine,
 * almeno un sub-block di dati, codice minimo LZW e trailer.
 * Graphic Control Extension e Plain Text Extension hanno il blocco fisso previsto.
 * Non decodifica i pixel LZW.
 * Il codice minimo LZW accettato è 2–8. Una GIF87a non può contenere estensioni: sono di GIF89a.
 */
function isGif(bytes: Uint8Array): boolean {
  const is87 = hasSignature(bytes, GIF87_SIGNATURE);
  const is89 = hasSignature(bytes, GIF89_SIGNATURE);
  if ((!is87 && !is89) || bytes.length < 13) return false;
  const screenWidth = uint16LE(bytes, 6);
  const screenHeight = uint16LE(bytes, 8);
  const packed = bytes[10];
  if (
    screenWidth === null ||
    screenHeight === null ||
    screenWidth < 1 ||
    screenHeight < 1 ||
    packed === undefined
  ) {
    return false;
  }
  let offset = 13;
  if ((packed & 0x80) !== 0) offset += gifColorTableBytes(packed);
  if (offset > bytes.length) return false;
  let sawImage = false;
  while (offset < bytes.length) {
    const separator = bytes[offset];
    offset += 1;
    if (separator === 0x3b) return sawImage && offset === bytes.length;
    if (separator === 0x21) {
      if (is87) return false;
      const label = bytes[offset];
      if (label === undefined) return false;
      const extension =
        label === 0xf9
          ? gifFixedBlock(bytes, offset + 1, 4)
          : label === 0x01
            ? gifPlainText(bytes, offset + 1, screenWidth, screenHeight)
            : readGifSubBlocks(bytes, offset + 1)?.next;
      if (extension === undefined || extension === null) return false;
      offset = extension;
      continue;
    }
    if (separator !== 0x2c || offset + 9 > bytes.length) return false;
    const left = uint16LE(bytes, offset);
    const top = uint16LE(bytes, offset + 2);
    const imageWidth = uint16LE(bytes, offset + 4);
    const imageHeight = uint16LE(bytes, offset + 6);
    const imagePacked = bytes[offset + 8];
    if (
      left === null ||
      top === null ||
      imageWidth === null ||
      imageHeight === null ||
      imageWidth < 1 ||
      imageHeight < 1 ||
      imagePacked === undefined ||
      left > screenWidth - imageWidth ||
      top > screenHeight - imageHeight
    ) {
      return false;
    }
    offset += 9;
    if ((imagePacked & 0x80) !== 0) offset += gifColorTableBytes(imagePacked);
    if (offset >= bytes.length) return false;
    const lzwMinimum = bytes[offset];
    if (lzwMinimum === undefined || lzwMinimum < 2 || lzwMinimum > 8) return false;
    offset += 1;
    const imageData = readGifSubBlocks(bytes, offset);
    if (imageData === null || imageData.size < 1) return false;
    offset = imageData.next;
    sawImage = true;
  }
  return false;
}

/** Tabella colore GIF: da 2 a 256 voci, tre byte ciascuna. */
function gifColorTableBytes(packed: number): number {
  const entries = 1 << ((packed & 0x07) + 1);
  return entries * 3;
}

/**
 * Struttura dei marker JPEG: SOI, un solo frame, uno o più scan ed EOI in coda.
 * Il byte stuffing e i restart marker sono ammessi solo dentro uno scan.
 * Fuori dallo scan è ammesso il marker standalone TEM.
 * Il controllo non decodifica i coefficienti e non dimostra che un JPEG progressivo sia visualizzabile.
 */
function isJpeg(bytes: Uint8Array): boolean {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let offset = 2;
  let sawFrame = false;
  let sawScan = false;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) return false;
    offset += 1;
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.length) return false;
    const marker = bytes[offset];
    offset += 1;
    if (marker === undefined) return false;
    if (marker === 0xd9) return sawFrame && sawScan && offset === bytes.length;
    if (marker === 0xd8 || marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) return false;
    if (marker === 0x01) continue;
    const length = uint16BE(bytes, offset);
    if (length === null || length < 2 || offset + length > bytes.length) return false;
    const isFrame =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) {
      if (sawFrame) return false;
      sawFrame = true;
    }
    if (marker === 0xda) {
      if (!sawFrame) return false;
      sawScan = true;
      offset += length;
      let resumeAt: number | null = null;
      while (offset < bytes.length) {
        if (bytes[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        const markerStart = offset;
        let next = offset + 1;
        while (next < bytes.length && bytes[next] === 0xff) next += 1;
        if (next >= bytes.length) return false;
        const scanMarker = bytes[next];
        if (
          scanMarker === 0x00 ||
          (scanMarker !== undefined && scanMarker >= 0xd0 && scanMarker <= 0xd7)
        ) {
          offset = next + 1;
          continue;
        }
        if (scanMarker === 0xd9) return next + 1 === bytes.length;
        resumeAt = markerStart;
        break;
      }
      if (resumeAt === null) return false;
      offset = resumeAt;
      continue;
    }
    offset += length;
  }
  return false;
}

/**
 * BMP accettati, senza decoder:
 * - OS/2 BITMAPCOREHEADER (12): 1, 4, 8 o 24 bit, senza compressione;
 * - BITMAPINFOHEADER e le estensioni 52, 56, 108 e 124: 1, 4, 8, 16, 24 o 32 bit,
 *   BI_RGB oppure BI_BITFIELDS solo per 16 e 32 bit.
 * RLE, JPEG e PNG interni sono rifiutati: la loro dimensione non è verificabile qui.
 * Un header da 16 byte non è accettato, perché i campi non sono quelli di queste famiglie.
 * La palette indicizzata non supera 2^bitCount, quindi al massimo 256 voci.
 * Per 16, 24 e 32 bit biClrUsed è la tabella opzionale: il limite è lo spazio
 * prima dei pixel, non 256.
 * BI_BITFIELDS richiede maschere RGB non nulle, contigue, non sovrapposte e contenute nella profondità.
 * Il contenuto grafico non viene decodificato.
 */
const BMP_DIB_SIZES = [12, 40, 52, 56, 108, 124];
const BMP_INDEXED_DEPTHS = [1, 4, 8];
const BMP_DIRECT_DEPTHS = [16, 24, 32];

function isBmp(bytes: Uint8Array): boolean {
  if (bytes.length < 26 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) return false;
  const fileSize = uint32LE(bytes, 2);
  const pixelOffset = uint32LE(bytes, 10);
  const dibSize = uint32LE(bytes, 14);
  if (fileSize === null || pixelOffset === null || dibSize === null) return false;
  if (fileSize !== bytes.length || !BMP_DIB_SIZES.includes(dibSize)) return false;
  if (14 + dibSize > bytes.length || pixelOffset > bytes.length) return false;
  if (dibSize === 12) return isOs2Bmp(bytes, pixelOffset);
  return isInfoHeaderBmp(bytes, dibSize, pixelOffset);
}

function isOs2Bmp(bytes: Uint8Array, pixelOffset: number): boolean {
  const width = uint16LE(bytes, 18);
  const height = uint16LE(bytes, 20);
  const planes = uint16LE(bytes, 22);
  const bitCount = uint16LE(bytes, 24);
  if (width === null || height === null || planes !== 1 || bitCount === null) return false;
  if (width < 1 || height < 1) return false;
  const indexed = BMP_INDEXED_DEPTHS.includes(bitCount);
  if (!indexed && bitCount !== 24) return false;
  const palette = indexed ? (1 << bitCount) * 3 : 0;
  if (pixelOffset < 26 + palette) return false;
  return bmpRowsFit(bytes, pixelOffset, width, height, bitCount);
}

function isInfoHeaderBmp(bytes: Uint8Array, dibSize: number, pixelOffset: number): boolean {
  const width = int32LE(bytes, 18);
  const height = int32LE(bytes, 22);
  const planes = uint16LE(bytes, 26);
  const bitCount = uint16LE(bytes, 28);
  const compression = uint32LE(bytes, 30);
  const clrUsed = uint32LE(bytes, 46);
  if (
    width === null ||
    height === null ||
    planes !== 1 ||
    bitCount === null ||
    compression === null ||
    clrUsed === null
  ) {
    return false;
  }
  const absHeight = Math.abs(height);
  if (width < 1 || absHeight < 1) return false;
  const indexed = BMP_INDEXED_DEPTHS.includes(bitCount);
  const direct = BMP_DIRECT_DEPTHS.includes(bitCount);
  if (!indexed && !direct) return false;
  if (compression !== 0 && compression !== 3) return false;
  if (compression === 3 && bitCount !== 16 && bitCount !== 32) return false;
  let beforePixels = 14 + dibSize;
  if (compression === 3 && dibSize === 40) beforePixels += 12;
  if (indexed) {
    const entries = clrUsed === 0 ? 1 << bitCount : clrUsed;
    if (entries < 1 || entries > 1 << bitCount) return false;
    beforePixels += entries * 4;
  } else if (clrUsed > 0) {
    const room = bytes.length - (14 + dibSize);
    if (clrUsed > Math.floor(room / 4)) return false;
    beforePixels += clrUsed * 4;
  }
  if (pixelOffset < beforePixels) return false;
  if (compression === 3 && !bmpBitfieldMasksValid(bytes, dibSize, bitCount)) return false;
  return bmpRowsFit(bytes, pixelOffset, width, absHeight, bitCount);
}

/**
 * Maschere RGB di BI_BITFIELDS. Negli header da 40 byte stanno subito dopo;
 * da 52 byte in poi sono nei 12 byte finali dell'header, e da 56 byte c'è anche il canale alfa.
 * Devono essere presenti, non nulle, contigue, senza sovrapposizioni e dentro i bit della profondità.
 */
function bmpBitfieldMasksValid(bytes: Uint8Array, dibSize: number, bitCount: number): boolean {
  const red = uint32LE(bytes, 54);
  const green = uint32LE(bytes, 58);
  const blue = uint32LE(bytes, 62);
  if (red === null || green === null || blue === null || red === 0 || green === 0 || blue === 0) {
    return false;
  }
  const alpha = dibSize >= 56 ? uint32LE(bytes, 66) : 0;
  if (alpha === null) return false;
  const masks = [red, green, blue, alpha];
  if (bitCount < 32 && masks.some((mask) => mask >= 2 ** bitCount)) return false;
  if (
    !bmpMaskBitsAreContiguous(red) ||
    !bmpMaskBitsAreContiguous(green) ||
    !bmpMaskBitsAreContiguous(blue) ||
    (alpha !== 0 && !bmpMaskBitsAreContiguous(alpha))
  ) {
    return false;
  }
  return (
    (red & green) === 0 &&
    (red & blue) === 0 &&
    (green & blue) === 0 &&
    (red & alpha) === 0 &&
    (green & alpha) === 0 &&
    (blue & alpha) === 0
  );
}

/** I bit attivi di una maschera unsigned a 32 bit formano un solo blocco, senza buchi. */
function bmpMaskBitsAreContiguous(mask: number): boolean {
  let seen = false;
  let closed = false;
  for (let bit = 0; bit < 32; bit += 1) {
    const active = ((mask >>> bit) & 1) === 1;
    if (active) {
      if (closed) return false;
      seen = true;
    } else if (seen) {
      closed = true;
    }
  }
  return seen;
}

/** Righe non compresse, allineate a 4 byte, interamente contenute dopo l'offset pixel. */
function bmpRowsFit(
  bytes: Uint8Array,
  pixelOffset: number,
  width: number,
  height: number,
  bitCount: number,
): boolean {
  if (width > Math.floor((Number.MAX_SAFE_INTEGER - 31) / bitCount)) return false;
  const stride = Math.floor((width * bitCount + 31) / 32) * 4;
  if (stride < 1 || pixelOffset > bytes.length) return false;
  return height <= Math.floor((bytes.length - pixelOffset) / stride);
}

/** Formato reale dei byte. DOCX accetta solo jpg, png, gif e bmp: un WebP non viene etichettato come PNG. */
function sniffDocxImageType(bytes: Uint8Array): DocxImageType | null {
  if (isJpeg(bytes)) return 'jpg';
  if (isPng(bytes)) return 'png';
  if (isGif(bytes)) return 'gif';
  if (isBmp(bytes)) return 'bmp';
  return null;
}

export function docxImage(
  dataUrl?: string | null,
): { data: Uint8Array; type: DocxImageType } | null {
  const data = bytesFor(dataUrl);
  if (!data) return null;
  const type = sniffDocxImageType(data);
  return type ? { data, type } : null;
}

/** Copertina condivisa da anteprima, PDF e DOCX: solo JPEG o PNG i cui byte superano docxImage. */
export function isCoverImage(value: string | null | undefined): value is string {
  if (typeof value !== 'string') return false;
  const image = docxImage(value);
  return image?.type === 'jpg' || image?.type === 'png';
}

function isForbiddenFileNameChar(char: string): boolean {
  const code = char.charCodeAt(0);
  return code <= 31 || code === 127 || '\\/:*?"<>|'.includes(char);
}

function sanitizeFileNamePart(value: string): string {
  let cleaned = '';
  for (const char of value) {
    if (!isForbiddenFileNameChar(char)) cleaned += char;
  }
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  while (cleaned.endsWith('.') || cleaned.endsWith(' ')) cleaned = cleaned.slice(0, -1);
  return cleaned.replace(/ /g, '_');
}

export type ExportFileExtension = 'pdf' | 'docx' | 'txt';

export function exportFileStem(
  itineraryName: string | null | undefined,
  cityNames: readonly string[],
): string {
  const cities = cityNames
    .map((name) => sanitizeFileNamePart(name))
    .filter((name) => name.length > 0);
  if (cities.length > 0) return `TD-Viaggio-${cities.join('_')}`;
  const trip = sanitizeFileNamePart(itineraryName ?? '');
  if (trip.length > 0) return `TD-Viaggio-${trip}`;
  return 'TD-Viaggio';
}

export function buildExportFilename(
  extension: ExportFileExtension,
  itineraryName: string | null | undefined,
  cityNames: readonly string[],
): string {
  return `${exportFileStem(itineraryName, cityNames)}.${extension}`;
}

function positiveDistanceKm(item: ItineraryItem | undefined): number | null {
  if (item === undefined || !('distanceFromPrev' in item)) return null;
  const distance = item.distanceFromPrev;
  return typeof distance === 'number' && Number.isFinite(distance) && distance > 0
    ? distance
    : null;
}

export const generateWordDocument = async (
  itinerary: PreparedItinerary,
  options: {
    photos: boolean;
    qrCodes: boolean;
    summary: boolean;
    coverIllustrated: boolean;
    details: boolean;
    notes: boolean;
    resources: boolean;
    travelNotes?: boolean;
  },
  logoBase64?: string,
  cityNamesMap: Record<string, string> = {},
  shouldSave?: () => boolean,
) => {
  const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    Table,
    TableRow,
    TableCell,
    WidthType,
    BorderStyle,
    AlignmentType,
    Footer,
    ImageRun,
    VerticalAlign,
  } = await import('docx');

  const timelineItems = itinerary.items.filter((i) => !i.isResource);
  const resourceItems = itinerary.items.filter((i) => i.isResource);

  // Raggruppa per giorni
  const daysMap = new Map<number, PreparedItineraryItem[]>();
  timelineItems.forEach((item) => {
    const current = daysMap.get(item.dayIndex) || [];
    current.push(item);
    daysMap.set(item.dayIndex, current);
  });

  const sortedDays = Array.from(daysMap.keys()).sort((a, b) => a - b);

  // Costruisci stringa città risolta
  const uniqueIds = Array.from(
    new Set(itinerary.items.map((i) => i.cityId).filter((id) => id && id !== 'custom')),
  );
  const citiesListString = uniqueIds.map((id) => resolveCityName(id, cityNamesMap)).join(', ');

  const children: FileChild[] = [];

  // --- HEADER: Logo + Link ---
  let headerChildren: ParagraphChild[] = [];
  const logo = logoBase64 ? docxImage(logoBase64) : null;
  if (logo) {
    const logoDisplayWidth = 150;
    const logoDisplayHeight = Math.round(
      logoDisplayWidth * (EXPORT_LOGO_VIEWBOX_HEIGHT / EXPORT_LOGO_VIEWBOX_WIDTH),
    );
    headerChildren = [
      new ImageRun({
        data: logo.data,
        transformation: { width: logoDisplayWidth, height: logoDisplayHeight },
        type: logo.type,
      }),
    ];
  } else {
    headerChildren = [
      new TextRun({ text: 'TOURING DIARY', bold: true, size: 24, color: STYLES.ACCENT_COLOR }),
    ];
  }

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.NONE },
        bottom: { style: BorderStyle.SINGLE, size: 6, color: 'E5E7EB' },
        left: { style: BorderStyle.NONE },
        right: { style: BorderStyle.NONE },
        insideHorizontal: { style: BorderStyle.NONE },
        insideVertical: { style: BorderStyle.NONE },
      },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 50, type: WidthType.PERCENTAGE },
              children: [new Paragraph({ children: headerChildren })],
              borders: {
                top: { style: BorderStyle.NONE },
                bottom: { style: BorderStyle.NONE },
                left: { style: BorderStyle.NONE },
                right: { style: BorderStyle.NONE },
              },
            }),
            new TableCell({
              width: { size: 50, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  children: [
                    new TextRun({
                      text: publicSiteHost(),
                      size: 18,
                      color: STYLES.GRAY_COLOR,
                    }),
                  ],
                }),
              ],
              borders: {
                top: { style: BorderStyle.NONE },
                bottom: { style: BorderStyle.NONE },
                left: { style: BorderStyle.NONE },
                right: { style: BorderStyle.NONE },
              },
            }),
          ],
        }),
      ],
    }),
  );

  children.push(
    new Paragraph({
      spacing: { after: 400 },
    }),
  );

  const heroImages = itinerary.citiesInfo.map((city) => city.heroImageBase64).filter(isCoverImage);

  // Stessa condizione del PDF: riepilogo oppure copertina illustrata, anche senza foto.
  const hasCoverPage = Boolean(options.summary || options.coverIllustrated);

  if (options.summary) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 100 },
        children: [
          new TextRun({
            text: (itinerary.name || 'IL MIO VIAGGIO').toUpperCase(),
            bold: true,
            size: STYLES.TITLE_SIZE,
            color: STYLES.TEXT_COLOR,
            font: 'Times New Roman',
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 80 },
        children: [
          new TextRun({
            text: citiesListString,
            italics: true,
            size: STYLES.SUBTITLE_SIZE,
            color: STYLES.GRAY_COLOR,
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 400 },
        children: [
          new TextRun({
            text: `${itinerary.startDate || 'Data inizio'} — ${itinerary.endDate || 'Data fine'}`,
            size: 20,
            color: STYLES.ACCENT_COLOR,
            bold: true,
          }),
        ],
      }),
    );
  }

  if (options.coverIllustrated && heroImages.length === 0) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 200, after: 200 },
        children: [
          new TextRun({
            text: 'Nessuna foto disponibile',
            bold: true,
            size: STYLES.SMALL_SIZE,
            color: STYLES.GRAY_COLOR,
          }),
        ],
      }),
    );
  }

  if (options.coverIllustrated && heroImages.length > 0) {
    const plan = buildHeroCoverCollagePlan(heroImages.length);

    if (plan.kind === 'single') {
      const image = docxImage(heroImages[plan.top]);
      if (image) {
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 200 },
            children: [
              new ImageRun({
                data: image.data,
                transformation: { width: 550, height: 300 },
                type: image.type,
              }),
            ],
          }),
        );
      }
    } else {
      // Colonna verticale: immagini più strette, gap uniforme, centrate.
      const tileHeight = heroCoverStackImageHeight(heroImages.length);
      const tileWidth = 420; // ~76% della larghezza utile → margini laterali
      const gapTwips = 160; // ~8pt tra le immagini

      plan.indices.forEach((idx, i) => {
        const image = docxImage(heroImages[idx]);
        if (!image) return;

        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: {
              after: i === plan.indices.length - 1 ? 200 : gapTwips,
            },
            children: [
              new ImageRun({
                data: image.data,
                transformation: { width: tileWidth, height: tileHeight },
                type: image.type,
              }),
            ],
          }),
        );
      });
    }
  }

  // --- TIMELINE VISUALE ---
  sortedDays.forEach((dayIndex, dayOrdinal) => {
    const items =
      daysMap.get(dayIndex)?.sort((a, b) => a.timeSlotStr.localeCompare(b.timeSlotStr)) || [];

    children.push(
      new Paragraph({
        heading: 'Heading1',
        alignment: AlignmentType.LEFT,
        spacing: { before: 400, after: 200 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 6, color: STYLES.ACCENT_COLOR, space: 4 },
        },
        // Regola fissa: con copertina, ogni giorno inizia su pagina nuova (Giorno 1 = pagina 2).
        pageBreakBefore: hasCoverPage || dayOrdinal > 0,
        children: [
          new TextRun({
            text: `GIORNO ${dayIndex + 1}`,
            bold: true,
            size: STYLES.HEADING_SIZE,
            color: STYLES.ACCENT_COLOR,
          }),
        ],
      }),
    );

    const tableRows: DocxTableRow[] = [];

    items.forEach((item) => {
      const distanceKm = positiveDistanceKm(item);

      // Image processing
      let imageRun: InstanceType<typeof ImageRun> | null = null;
      if (options.photos) {
        const image = docxImage(item.processedImage);
        if (image) {
          imageRun = new ImageRun({
            data: image.data,
            transformation: { width: 100, height: 75 },
            type: image.type,
          });
        }
      }

      // QR processing
      let qrRun: InstanceType<typeof ImageRun> | null = null;
      if (options.qrCodes) {
        const image = docxImage(item.qrCodeUrl);
        if (image) {
          qrRun = new ImageRun({
            data: image.data,
            transformation: { width: 50, height: 50 },
            type: image.type,
          });
        }
      }

      // Item Row — allineato al PDF: QR | linea | 75% testo | 25% durata+foto
      tableRows.push(
        new TableRow({
          children: [
            // ORA + QR
            new TableCell({
              width: { size: 15, type: WidthType.PERCENTAGE },
              verticalAlign: VerticalAlign.TOP,
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  children: [
                    new TextRun({
                      text: item.timeSlotStr,
                      bold: true,
                      size: STYLES.BODY_SIZE,
                      color: STYLES.TEXT_COLOR,
                    }),
                  ],
                }),
                ...(qrRun
                  ? [
                      new Paragraph({
                        alignment: AlignmentType.RIGHT,
                        spacing: { before: 100 },
                        children: [qrRun],
                      }),
                    ]
                  : []),
              ],
              borders: {
                top: { style: BorderStyle.NONE },
                bottom: { style: BorderStyle.NONE },
                left: { style: BorderStyle.NONE },
                right: { style: BorderStyle.NONE },
              },
            }),
            // DOT LINE
            new TableCell({
              width: { size: 5, type: WidthType.PERCENTAGE },
              verticalAlign: VerticalAlign.TOP,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [new TextRun({ text: '•', size: 30, color: STYLES.GRAY_COLOR })],
                }),
              ],
              borders: {
                top: { style: BorderStyle.NONE },
                bottom: { style: BorderStyle.NONE },
                left: { style: BorderStyle.NONE },
                right: { style: BorderStyle.NONE },
              },
            }),
            // CONTENUTO PRINCIPALE (~75% della zona a destra del QR)
            new TableCell({
              width: { size: 60, type: WidthType.PERCENTAGE },
              verticalAlign: VerticalAlign.TOP,
              children: [
                ...(distanceKm != null
                  ? [
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        spacing: { after: 60 },
                        children: [
                          new TextRun({
                            text: `--- DISTANZA ${distanceKm} KM ---`,
                            size: 14,
                            bold: true,
                            color: STYLES.RED_COLOR,
                          }),
                        ],
                      }),
                    ]
                  : []),
                new Paragraph({
                  children: [
                    new TextRun({
                      text: (item.poi.category || 'POI').toUpperCase(),
                      size: 14,
                      color: STYLES.ACCENT_COLOR,
                      bold: true,
                    }),
                    new TextRun({
                      text: `\n${item.poi.name}`,
                      bold: true,
                      size: STYLES.HEADING_SIZE,
                      color: STYLES.TEXT_COLOR,
                    }),
                  ],
                }),
                new Paragraph({
                  spacing: { before: 60 },
                  children: [
                    new TextRun({
                      text: item.poi.address || '',
                      italics: true,
                      size: STYLES.SMALL_SIZE,
                      color: STYLES.GRAY_COLOR,
                    }),
                  ],
                }),
                ...(options.details
                  ? [
                      new Paragraph({
                        spacing: { before: 100 },
                        children: [
                          new TextRun({
                            text: item.poi.description || '',
                            size: STYLES.SMALL_SIZE,
                            color: STYLES.TEXT_COLOR,
                          }),
                        ],
                      }),
                    ]
                  : []),
                ...(options.notes && item.notes
                  ? [
                      new Paragraph({
                        spacing: { before: 60 },
                        shading: { fill: 'FEF3C7' },
                        children: [
                          new TextRun({
                            text: `NOTA: ${item.notes}`,
                            bold: true,
                            size: STYLES.SMALL_SIZE,
                            color: '92400E',
                          }),
                        ],
                      }),
                    ]
                  : []),
              ],
              borders: {
                top: { style: BorderStyle.NONE },
                bottom: { style: BorderStyle.NONE },
                left: { style: BorderStyle.NONE },
                right: { style: BorderStyle.NONE },
              },
              margins: { top: 100, bottom: 200, left: 100, right: 60 },
            }),
            // COLONNA LATERALE (~25%): durata visita + foto
            new TableCell({
              width: { size: 20, type: WidthType.PERCENTAGE },
              verticalAlign: VerticalAlign.TOP,
              children: [
                ...(item.poi.visitDuration
                  ? [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: `Durata visita: ${item.poi.visitDuration}`,
                            size: STYLES.SMALL_SIZE,
                            color: STYLES.GRAY_COLOR,
                            bold: true,
                          }),
                        ],
                      }),
                    ]
                  : []),
                ...(imageRun
                  ? [
                      new Paragraph({
                        spacing: { before: item.poi.visitDuration ? 80 : 0 },
                        children: [imageRun],
                      }),
                    ]
                  : []),
                ...(!item.poi.visitDuration && !imageRun ? [new Paragraph({ children: [] })] : []),
              ],
              borders: {
                top: { style: BorderStyle.NONE },
                bottom: { style: BorderStyle.NONE },
                left: { style: BorderStyle.NONE },
                right: { style: BorderStyle.NONE },
              },
              margins: { top: 100, bottom: 200, left: 40, right: 40 },
            }),
          ],
        }),
      );

      // Spazio tra POI (la distanza è già nel blocco testo principale, come nel PDF)
      tableRows.push(
        new TableRow({
          children: [
            new TableCell({
              children: [],
              columnSpan: 4,
              borders: {
                top: { style: BorderStyle.NONE },
                bottom: { style: BorderStyle.NONE },
                left: { style: BorderStyle.NONE },
                right: { style: BorderStyle.NONE },
              },
            }),
          ],
          height: { value: 200, rule: 'exact' },
        }),
      );
    });

    children.push(
      new Table({
        rows: tableRows,
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.NONE },
          bottom: { style: BorderStyle.NONE },
          left: { style: BorderStyle.NONE },
          right: { style: BorderStyle.NONE },
          insideHorizontal: { style: BorderStyle.NONE },
          insideVertical: { style: BorderStyle.NONE },
        },
      }),
    );
    children.push(new Paragraph({ spacing: { after: 400 } }));
  });

  // Resources
  if (resourceItems.length > 0 && options.resources) {
    children.push(
      new Paragraph({
        text: 'CONTATTI E RISORSE',
        heading: 'Heading1',
        alignment: AlignmentType.LEFT,
        spacing: { before: 600, after: 300 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 6, color: STYLES.GRAY_COLOR, space: 4 },
        },
        pageBreakBefore: hasCoverPage || sortedDays.length > 0,
      }),
    );

    const resRows: DocxTableRow[] = [];

    // Header Riga
    resRows.push(
      new TableRow({
        tableHeader: true,
        children: [
          new TableCell({
            children: [
              new Paragraph({
                children: [new TextRun({ text: 'NOME', bold: true })],
                alignment: AlignmentType.CENTER,
              }),
            ],
            width: { size: 40, type: WidthType.PERCENTAGE },
            shading: { fill: 'F3F4F6' },
          }),
          new TableCell({
            children: [
              new Paragraph({
                children: [new TextRun({ text: 'TIPO', bold: true })],
                alignment: AlignmentType.CENTER,
              }),
            ],
            width: { size: 25, type: WidthType.PERCENTAGE },
            shading: { fill: 'F3F4F6' },
          }),
          new TableCell({
            children: [
              new Paragraph({
                children: [new TextRun({ text: 'CONTATTO', bold: true })],
                alignment: AlignmentType.CENTER,
              }),
            ],
            width: { size: 35, type: WidthType.PERCENTAGE },
            shading: { fill: 'F3F4F6' },
          }),
        ],
      }),
    );

    resourceItems.forEach((res) => {
      resRows.push(
        new TableRow({
          children: [
            new TableCell({
              children: [
                new Paragraph({
                  children: [new TextRun({ text: res.poi.name, bold: true })],
                  alignment: AlignmentType.CENTER,
                }),
              ],
              width: { size: 40, type: WidthType.PERCENTAGE },
            }),
            new TableCell({
              children: [
                new Paragraph({
                  text: getResourceLabel(res.poi.resourceType || ''),
                  alignment: AlignmentType.CENTER,
                }),
              ],
              width: { size: 25, type: WidthType.PERCENTAGE },
            }),
            new TableCell({
              children: [
                new Paragraph({
                  text: res.poi.contactInfo?.phone || res.poi.address || '-',
                  alignment: AlignmentType.CENTER,
                }),
              ],
              width: { size: 35, type: WidthType.PERCENTAGE },
            }),
          ],
        }),
      );
    });

    children.push(
      new Table({
        rows: resRows,
        width: { size: 100, type: WidthType.PERCENTAGE },
      }),
    );
  }

  const diaryNotesText = options.travelNotes ? diaryNotesToPlainText(itinerary.diaryNotes) : '';
  if (diaryNotesText) {
    children.push(
      new Paragraph({
        text: 'NOTE DI VIAGGIO',
        heading: 'Heading1',
        alignment: AlignmentType.LEFT,
        spacing: { before: 600, after: 300 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 6, color: STYLES.GRAY_COLOR, space: 4 },
        },
        pageBreakBefore:
          hasCoverPage || sortedDays.length > 0 || (resourceItems.length > 0 && options.resources),
      }),
    );
    diaryNotesText.split('\n').forEach((line) => {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: line, size: STYLES.BODY_SIZE, color: STYLES.TEXT_COLOR })],
          spacing: { after: 80 },
        }),
      );
    });
  }

  const doc = new Document({
    sections: [
      {
        properties: {},
        children: children,
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: 'Generato con Touring Diary',
                    size: 16,
                    color: STYLES.GRAY_COLOR,
                  }),
                ],
              }),
            ],
          }),
        },
      },
    ],
  });

  const cityIds = Array.from(
    new Set(itinerary.items.map((item) => item.cityId).filter((id) => id && id !== 'custom')),
  );
  const cityNames = cityIds.map((id) => resolveCityName(id, cityNamesMap));
  const filename = buildExportFilename('docx', itinerary.name, cityNames);

  const blob = await Packer.toBlob(doc);
  if (shouldSave && !shouldSave()) return blob;
  FileSaver.saveAs(blob, filename);
  return blob;
};

/**
 * Dump TXT del diario. Accetta `Itinerary` (runtime) o `PreparedItinerary`
 * (stesso shape + campi export opzionali come `distanceFromPrev`).
 */
export const generateTextFile = (
  itinerary: Itinerary | PreparedItinerary,
  cityNamesMap: Record<string, string> = {},
  returnString: boolean = false,
) => {
  const lines: string[] = [];
  const items = itinerary.items;
  lines.push(`${(itinerary.name || 'IL MIO VIAGGIO').toUpperCase()}`);
  lines.push(`Date: ${itinerary.startDate || '?'} - ${itinerary.endDate || '?'}`);

  // Lista città formattata
  const uniqueCityIds = Array.from(
    new Set(
      items.map((i) => i.cityId).filter((id): id is string => Boolean(id) && id !== 'custom'),
    ),
  );
  const cityNames = uniqueCityIds.map((id) => resolveCityName(id, cityNamesMap) || id).join(', ');

  lines.push(`Città: ${cityNames}\n`);

  const timelineItems = items
    .filter((i) => !i.isResource)
    .sort((a, b) => a.dayIndex - b.dayIndex || a.timeSlotStr.localeCompare(b.timeSlotStr));
  const days = Array.from(new Set(timelineItems.map((i) => i.dayIndex))).sort((a, b) => a - b);

  days.forEach((day) => {
    lines.push(`\n--- GIORNO ${day + 1} ---`);
    const dayItems = timelineItems.filter((i) => i.dayIndex === day);
    dayItems.forEach((item, idx) => {
      lines.push(`[${item.timeSlotStr}] ${item.poi.name} (${item.poi.category})`);
      if (item.poi.address) lines.push(`   Indirizzo: ${item.poi.address}`);
      if (item.poi.visitDuration) lines.push(`   Durata Visita: ${item.poi.visitDuration}`);
      if (item.notes) lines.push(`   NOTA: ${item.notes}`);

      const distanceKm = positiveDistanceKm(dayItems[idx + 1]);
      if (distanceKm != null) {
        lines.push(`   --- DISTANZA ${distanceKm} KM ---`);
      }

      lines.push('');
    });
  });

  const resourceItems = items.filter((item) => item.isResource);
  if (resourceItems.length > 0) {
    lines.push('\n--- CONTATTI E RISORSE ---');
    for (const resource of resourceItems) {
      lines.push(resource.poi.name);
      lines.push(`   Tipo: ${getResourceLabel(resource.poi.resourceType || '')}`);
      lines.push(`   Contatto: ${resource.poi.contactInfo?.phone || resource.poi.address || '-'}`);
    }
  }

  const diaryNotesText = diaryNotesToPlainText(itinerary.diaryNotes);
  // Il TXT è un dump testuale completo: le Note di Viaggio sono sempre incluse se presenti
  // (non governate da options.travelNotes, riservata a PDF/Word).
  if (diaryNotesText) {
    lines.push('\n--- NOTE DI VIAGGIO ---');
    lines.push(diaryNotesText);
  }

  const text = lines.join('\n');
  if (returnString) return text;

  const filename = buildExportFilename(
    'txt',
    itinerary.name,
    uniqueCityIds.map((id) => resolveCityName(id, cityNamesMap)),
  );

  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  FileSaver.saveAs(blob, filename);
  return '';
};
