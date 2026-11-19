import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, inflateRawSync } from 'node:zlib';
import { Document, ImageRun, Packer, Paragraph } from 'docx';
import { DIARY_NOTES_STATE_VERSION } from '../types/models/DiaryNotes';
import { createEmptyItinerary } from '../types/models/Itinerary';
import {
  docxImage,
  generateTextFile,
  generateWordDocument,
  isCoverImage,
} from './exportGenerators';
import type { PreparedItinerary, PreparedItineraryItem } from './pdfUtils';

const JPEG = Buffer.from(
  'ffd8ffe000104a46494600010100000100010000ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27393d38323c2e333432ffc0000b080001000101011100ffc4001f0000010501010101010100000000000000000102030405060708090a0bffc400b5100002010303020403050504040000017d01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9faffda00080001000100003f00fbffd9',
  'hex',
);
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

function bmp1x1(): Buffer {
  const header = 14;
  const dib = 40;
  const pixels = 4;
  const bytes = Buffer.alloc(header + dib + pixels);
  bytes.write('BM', 0);
  bytes.writeUInt32LE(bytes.length, 2);
  bytes.writeUInt32LE(header + dib, 10);
  bytes.writeUInt32LE(dib, 14);
  bytes.writeInt32LE(1, 18);
  bytes.writeInt32LE(1, 22);
  bytes.writeUInt16LE(1, 26);
  bytes.writeUInt16LE(24, 28);
  return bytes;
}

function dataUrl(bytes: Uint8Array, mime: string): string {
  return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
}

function mediaPayload(packed: Buffer): Buffer {
  let offset = 0;
  while (offset + 30 <= packed.length) {
    if (packed.readUInt32LE(offset) !== 0x04034b50) {
      offset += 1;
      continue;
    }
    const method = packed.readUInt16LE(offset + 8);
    const compressedSize = packed.readUInt32LE(offset + 18);
    const nameLength = packed.readUInt16LE(offset + 26);
    const extraLength = packed.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = packed.toString('utf8', nameStart, nameStart + nameLength);
    const dataStart = nameStart + nameLength + extraLength;
    const data = packed.subarray(dataStart, dataStart + compressedSize);
    if (name.startsWith('word/media/') && name.endsWith('.jpg')) {
      return method === 0 ? data : inflateRawSync(data);
    }
    offset = dataStart + compressedSize;
  }
  throw new Error('parte immagine assente');
}

test('i formati DOCX validi sono riconosciuti dai byte, non dal MIME', () => {
  assert.equal(docxImage(dataUrl(JPEG, 'image/png'))?.type, 'jpg');
  assert.equal(docxImage(dataUrl(PNG, 'image/jpeg'))?.type, 'png');
  assert.equal(docxImage(dataUrl(GIF, 'image/png'))?.type, 'gif');
  assert.equal(docxImage(dataUrl(bmp1x1(), 'image/png'))?.type, 'bmp');
});

test('firme troncate e formati non supportati sono rifiutati', () => {
  assert.equal(docxImage(dataUrl(JPEG.subarray(0, JPEG.length - 2), 'image/jpeg')), null);
  assert.equal(docxImage(dataUrl(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg')), null);
  assert.equal(docxImage(dataUrl(PNG.subarray(0, 16), 'image/png')), null);
  assert.equal(docxImage(dataUrl(PNG.subarray(0, 8), 'image/png')), null);
  assert.equal(docxImage(dataUrl(PNG.subarray(0, 4), 'image/png')), null);
  assert.equal(docxImage(dataUrl(GIF.subarray(0, 6), 'image/gif')), null);
  assert.equal(docxImage(dataUrl(bmp1x1().subarray(0, 14), 'image/bmp')), null);
  assert.equal(docxImage(dataUrl(WEBP, 'image/png')), null);
  assert.equal(docxImage('data:image/png;base64,@@@'), null);
});

test('GIF con LZW o descrittore incoerente sono rifiutate; una GIF valida no', () => {
  assert.equal(docxImage(dataUrl(GIF, 'image/gif'))?.type, 'gif');
  const separator = GIF.indexOf(0x2c);
  assert.ok(separator > 0);
  const badLzw = Buffer.from(GIF);
  badLzw[separator + 10] = 0;
  assert.equal(docxImage(dataUrl(badLzw, 'image/gif')), null);
  const badWidth = Buffer.from(GIF);
  badWidth[separator + 5] = 0;
  badWidth[separator + 6] = 0;
  assert.equal(docxImage(dataUrl(badWidth, 'image/gif')), null);
  const localTable = Buffer.from(GIF);
  const packed = localTable[separator + 9];
  assert.ok(packed !== undefined);
  localTable[separator + 9] = packed | 0x80;
  assert.equal(docxImage(dataUrl(localTable, 'image/gif')), null);
  const lzw = separator + 10;
  const emptyImage = Buffer.concat([GIF.subarray(0, lzw + 1), Buffer.from([0x00, 0x3b])]);
  assert.equal(docxImage(dataUrl(emptyImage, 'image/gif')), null);
  const graphic = GIF.indexOf(Buffer.from([0x21, 0xf9]));
  assert.ok(graphic > 0);
  const badGraphic = Buffer.from(GIF);
  badGraphic[graphic + 2] = 3;
  assert.equal(docxImage(dataUrl(badGraphic, 'image/gif')), null);
  const trailer = GIF.lastIndexOf(0x3b);
  const badText = Buffer.concat([
    GIF.subarray(0, trailer),
    Buffer.from([0x21, 0x01, 0x0c, 0, 0, 0, 0, 0, 0, 0, 0, 8, 8, 0, 0, 0x00]),
    GIF.subarray(trailer),
  ]);
  assert.equal(docxImage(dataUrl(badText, 'image/gif')), null);
  const gif87 = Buffer.from(GIF);
  gif87[4] = 0x37;
  assert.equal(docxImage(dataUrl(gif87, 'image/gif')), null);
  const extension = GIF.indexOf(0x21);
  const image = GIF.indexOf(0x2c);
  const gif87Plain = Buffer.concat([
    Buffer.from([0x47, 0x49, 0x46, 0x38, 0x37, 0x61]),
    GIF.subarray(6, extension),
    GIF.subarray(image),
  ]);
  assert.equal(docxImage(dataUrl(gif87Plain, 'image/gif'))?.type, 'gif');
  assert.equal(docxImage(dataUrl(GIF, 'image/gif'))?.type, 'gif');
});

test('BMP con dimensioni, profondità, compressione o pixel incoerenti sono rifiutati', () => {
  assert.equal(docxImage(dataUrl(bmp1x1(), 'image/bmp'))?.type, 'bmp');
  const topDown = bmp1x1();
  topDown.writeInt32LE(-1, 22);
  assert.equal(docxImage(dataUrl(topDown, 'image/bmp'))?.type, 'bmp');
  const thirtyTwo = bmp1x1();
  thirtyTwo.writeUInt16LE(32, 28);
  assert.equal(docxImage(dataUrl(thirtyTwo, 'image/bmp'))?.type, 'bmp');
  assert.equal(docxImage(dataUrl(bmpOs2(), 'image/bmp'))?.type, 'bmp');

  const zeroWidth = bmp1x1();
  zeroWidth.writeInt32LE(0, 18);
  const oddDepth = bmp1x1();
  oddDepth.writeUInt16LE(3, 28);
  const rle = bmp1x1();
  rle.writeUInt32LE(1, 30);
  const shortPixels = bmp1x1();
  shortPixels.writeInt32LE(2, 22);
  const emptyPixels = bmp1x1();
  emptyPixels.writeUInt32LE(emptyPixels.length, 10);
  const coreHeader = bmp1x1();
  coreHeader.writeUInt32LE(16, 14);
  for (const bytes of [zeroWidth, oddDepth, rle, shortPixels, emptyPixels, coreHeader]) {
    assert.equal(docxImage(dataUrl(bytes, 'image/bmp')), null);
  }
  assert.equal(docxImage(dataUrl(bmpIndexed(1), 'image/bmp'))?.type, 'bmp');
  assert.equal(docxImage(dataUrl(bmpIndexed(256), 'image/bmp'))?.type, 'bmp');
  assert.equal(docxImage(dataUrl(bmpIndexed(257), 'image/bmp')), null);
  assert.equal(docxImage(dataUrl(bmp24Palette(300), 'image/bmp'))?.type, 'bmp');
  const palettePastOffset = bmp24Palette(300);
  palettePastOffset.writeUInt32LE(54, 10);
  assert.equal(docxImage(dataUrl(palettePastOffset, 'image/bmp')), null);
});

test('le maschere BI_BITFIELDS sono accettate solo se presenti, piene e non sovrapposte', () => {
  const valid16 = [0xf800, 0x07e0, 0x001f];
  const valid32 = [0x00ff0000, 0x0000ff00, 0x000000ff, 0xff000000];
  for (const dibSize of [40, 52, 56]) {
    const masks = dibSize >= 56 ? [...valid16, 0] : valid16;
    assert.equal(docxImage(dataUrl(bmpBitfields(dibSize, 16, masks), 'image/bmp'))?.type, 'bmp');
  }
  assert.equal(
    docxImage(dataUrl(bmpBitfields(40, 32, valid32.slice(0, 3)), 'image/bmp'))?.type,
    'bmp',
  );
  assert.equal(docxImage(dataUrl(bmpBitfields(108, 32, valid32), 'image/bmp'))?.type, 'bmp');
  assert.equal(docxImage(dataUrl(bmpBitfields(40, 16, [0, 0x07e0, 0x001f]), 'image/bmp')), null);
  assert.equal(
    docxImage(dataUrl(bmpBitfields(52, 16, [0xf800, 0xfc00, 0x001f]), 'image/bmp')),
    null,
  );
  assert.equal(
    docxImage(dataUrl(bmpBitfields(56, 16, [0x1f0000, 0x07e0, 0x001f, 0]), 'image/bmp')),
    null,
  );
});

test('i bit attivi di ogni maschera BI_BITFIELDS sono contigui', () => {
  const rgb16 = [0xf800, 0x07e0, 0x001f];
  const rgb32 = [0x00ff0000, 0x0000ff00, 0x000000ff];
  assert.equal(docxImage(dataUrl(bmpBitfields(40, 16, rgb16), 'image/bmp'))?.type, 'bmp');
  assert.equal(docxImage(dataUrl(bmpBitfields(40, 32, rgb32), 'image/bmp'))?.type, 'bmp');
  assert.equal(
    docxImage(dataUrl(bmpBitfields(40, 16, [0xf800, 0x001f, 0x07e0]), 'image/bmp'))?.type,
    'bmp',
  );
  assert.equal(
    docxImage(dataUrl(bmpBitfields(40, 32, [0x80000000, 0x00ff0000, 0x0000ff00]), 'image/bmp'))
      ?.type,
    'bmp',
  );
  assert.equal(
    docxImage(dataUrl(bmpBitfields(56, 32, [...rgb32, 0xff000000]), 'image/bmp'))?.type,
    'bmp',
  );
  assert.equal(
    docxImage(dataUrl(bmpBitfields(40, 16, [0xd800, 0x07e0, 0x001f]), 'image/bmp')),
    null,
  );
  assert.equal(
    docxImage(dataUrl(bmpBitfields(40, 32, [0x80000001, 0x00ff0000, 0x0000ff00]), 'image/bmp')),
    null,
  );
  assert.equal(docxImage(dataUrl(bmpBitfields(56, 32, [...rgb32, 0xaa000000]), 'image/bmp')), null);
});

function bmpBitfields(dibSize: number, bitCount: number, masks: readonly number[]): Buffer {
  const header = 14;
  const pixels = 4;
  const trailingMasks = dibSize === 40 ? 12 : 0;
  const bytes = Buffer.alloc(header + dibSize + trailingMasks + pixels);
  bytes.write('BM', 0);
  bytes.writeUInt32LE(bytes.length, 2);
  bytes.writeUInt32LE(header + dibSize + trailingMasks, 10);
  bytes.writeUInt32LE(dibSize, 14);
  bytes.writeInt32LE(1, 18);
  bytes.writeInt32LE(1, 22);
  bytes.writeUInt16LE(1, 26);
  bytes.writeUInt16LE(bitCount, 28);
  bytes.writeUInt32LE(3, 30);
  masks.forEach((mask, index) => {
    bytes.writeUInt32LE(mask, 54 + index * 4);
  });
  return bytes;
}

function bmpIndexed(entries: number): Buffer {
  return bmpWithPalette(8, entries, entries);
}

function bmp24Palette(entries: number): Buffer {
  return bmpWithPalette(24, entries, entries);
}

function bmpWithPalette(bitCount: number, clrUsed: number, storedEntries: number): Buffer {
  const header = 14;
  const dib = 40;
  const palette = storedEntries * 4;
  const pixels = 4;
  const bytes = Buffer.alloc(header + dib + palette + pixels);
  bytes.write('BM', 0);
  bytes.writeUInt32LE(bytes.length, 2);
  bytes.writeUInt32LE(header + dib + palette, 10);
  bytes.writeUInt32LE(dib, 14);
  bytes.writeInt32LE(1, 18);
  bytes.writeInt32LE(1, 22);
  bytes.writeUInt16LE(1, 26);
  bytes.writeUInt16LE(bitCount, 28);
  bytes.writeUInt32LE(clrUsed, 46);
  return bytes;
}

function bmpOs2(): Buffer {
  const bytes = Buffer.alloc(30);
  bytes.write('BM', 0);
  bytes.writeUInt32LE(bytes.length, 2);
  bytes.writeUInt32LE(26, 10);
  bytes.writeUInt32LE(12, 14);
  bytes.writeUInt16LE(1, 18);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt16LE(24, 24);
  return bytes;
}

test('un JPEG valido resta JPEG nel pacchetto Word', async () => {
  const image = docxImage(dataUrl(JPEG, 'image/jpeg'));
  assert.ok(image);
  assert.equal(image.type, 'jpg');
  assert.deepEqual(Buffer.from(image.data), JPEG);
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            children: [
              new ImageRun({
                data: image.data,
                type: image.type,
                transformation: { width: 10, height: 10 },
              }),
            ],
          }),
        ],
      },
    ],
  });
  const buffer = await Packer.toBuffer(doc);
  const payload = mediaPayload(buffer);
  assert.deepEqual(payload, JPEG);
  assert.equal(payload[0], 0xff);
  assert.equal(payload[1], 0xd8);
  assert.equal(payload[payload.length - 2], 0xff);
  assert.equal(payload[payload.length - 1], 0xd9);
});

test('le distanze non finite non entrano nel TXT', () => {
  const poi = { id: 'poi', name: 'Duomo', description: '', category: 'monument' as const };
  const stops: PreparedItineraryItem[] = [
    { id: 'a', poi, cityId: 'c', dayIndex: 0, timeSlotStr: '09:00' },
    {
      id: 'b',
      poi,
      cityId: 'c',
      dayIndex: 0,
      timeSlotStr: '10:00',
      distanceFromPrev: Number.POSITIVE_INFINITY,
    },
    { id: 'c', poi, cityId: 'c', dayIndex: 0, timeSlotStr: '11:00', distanceFromPrev: 4 },
    { id: 'd', poi, cityId: 'c', dayIndex: 0, timeSlotStr: '12:00', distanceFromPrev: Number.NaN },
  ];
  const text = generateTextFile(
    { ...createEmptyItinerary(), name: 'Prova', items: stops },
    {},
    true,
  );
  assert.match(text, /DISTANZA 4 KM/);
  assert.equal(text.includes('Infinity'), false);
  assert.equal(text.includes('NaN'), false);
});

test('il TXT esporta tappe e risorse, e anche un diario fatto solo di risorse', () => {
  const stop: PreparedItineraryItem = {
    id: 'tappa',
    cityId: 'napoli',
    dayIndex: 0,
    timeSlotStr: '09:00',
    notes: 'Arrivare presto',
    poi: {
      id: 'duomo',
      name: 'Duomo',
      description: '',
      category: 'monument',
      address: 'Via Duomo',
      visitDuration: '1 ora',
    },
  };
  const guide: PreparedItineraryItem = {
    id: 'guida',
    cityId: 'napoli',
    dayIndex: 0,
    timeSlotStr: '00:00',
    isResource: true,
    poi: {
      id: 'guida-poi',
      name: 'Anna',
      description: '',
      category: 'monument',
      resourceType: 'guide',
      address: 'Via Toledo',
      contactInfo: { phone: '333111' },
    },
  };
  const operator: PreparedItineraryItem = {
    id: 'agenzia',
    cityId: 'napoli',
    dayIndex: 0,
    timeSlotStr: '00:00',
    isResource: true,
    poi: {
      id: 'agenzia-poi',
      name: 'Agenzia',
      description: '',
      category: 'monument',
      resourceType: 'operator',
      address: 'Corso Umberto',
    },
  };
  const notes: PreparedItinerary['diaryNotes'] = {
    version: DIARY_NOTES_STATE_VERSION,
    activeTabId: 'diario',
    tabs: [
      {
        id: 'diario',
        title: 'Diario',
        document: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Nota del viaggio' }] }],
        },
      },
    ],
  };
  const full = generateTextFile(
    {
      ...createEmptyItinerary(),
      name: 'Napoli',
      startDate: '2026-05-01',
      endDate: '2026-05-03',
      items: [{ ...stop }, { ...guide }, { ...operator, distanceFromPrev: 4 }],
      diaryNotes: notes,
    },
    { napoli: 'Napoli' },
    true,
  );
  assert.match(full, /NAPOLI/);
  assert.match(full, /Date: 2026-05-01 - 2026-05-03/);
  assert.match(full, /Città: Napoli/);
  assert.match(full, /\[09:00\] Duomo/);
  assert.match(full, /Indirizzo: Via Duomo/);
  assert.match(full, /Durata Visita: 1 ora/);
  assert.match(full, /NOTA: Arrivare presto/);
  assert.match(full, /CONTATTI E RISORSE/);
  assert.match(full, /Anna/);
  assert.match(full, /Tipo: Guida Turistica/);
  assert.match(full, /Contatto: 333111/);
  assert.match(full, /Tipo: Tour Operator/);
  assert.match(full, /Contatto: Corso Umberto/);
  assert.match(full, /NOTE DI VIAGGIO/);
  assert.match(full, /Nota del viaggio/);

  const onlyResources = generateTextFile(
    { ...createEmptyItinerary(), name: 'Contatti', items: [guide] },
    { napoli: 'Napoli' },
    true,
  );
  assert.match(onlyResources, /CONTATTI E RISORSE/);
  assert.match(onlyResources, /Contatto: 333111/);
  assert.equal(onlyResources.includes('GIORNO'), false);
  assert.equal(onlyResources.includes('Via Toledo'), false);
});

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBytes = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])) >>> 0);
  return Buffer.concat([length, typeBytes, data, checksum]);
}

function pngWithAncillaryChunks(base: Buffer): Buffer {
  const idat = base.indexOf(Buffer.from('IDAT'));
  if (idat < 4) throw new Error('IDAT assente');
  const srgb = pngChunk('sRGB', Buffer.from([0]));
  const text = pngChunk('tEXt', Buffer.from('Comment\0chunk ancillary', 'latin1'));
  return Buffer.concat([base.subarray(0, idat - 4), srgb, text, base.subarray(idat - 4)]);
}

/**
 * Fixture progressiva costruita dal JPEG baseline reale: stesso DHT/DQT, SOF2 e tre scan.
 * Il byte 0x3F è il codice DC di categoria 0 della tabella di luminanza, non uno scan vuoto.
 * Il parser verifica la struttura dei marker e quel byte, non la decodifica dell'immagine.
 */
function progressiveMultiscanJpeg(baseline: Buffer): Buffer {
  const sof = baseline.indexOf(Buffer.from([0xff, 0xc0]));
  const sos = baseline.indexOf(Buffer.from([0xff, 0xda]));
  if (sof < 0 || sos < sof) throw new Error('segmenti JPEG assenti');
  const sofLength = baseline.readUInt16BE(sof + 2);
  const scan = (start: number, end: number, entropy: number) =>
    Buffer.from([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, start, end, 0x00, entropy]);
  return Buffer.concat([
    baseline.subarray(0, sof),
    Buffer.from([0xff, 0xc2]),
    baseline.subarray(sof + 2, sof + 2 + sofLength),
    baseline.subarray(sof + 2 + sofLength, sos),
    scan(0, 0, 0x3f),
    scan(1, 5, 0xaf),
    scan(6, 63, 0xaf),
    Buffer.from([0xff, 0xd9]),
  ]);
}

function markerCount(bytes: Buffer, marker: number): number {
  let count = 0;
  for (let index = 0; index < bytes.length - 1; index += 1) {
    if (bytes[index] === 0xff && bytes[index + 1] === marker) count += 1;
  }
  return count;
}

test('un PNG con chunk ancillary minuscoli resta valido e uno troncato no', () => {
  const png = pngWithAncillaryChunks(PNG);
  assert.ok(png.includes(Buffer.from('sRGB')));
  assert.ok(png.includes(Buffer.from('tEXt')));
  assert.equal(docxImage(dataUrl(png, 'image/jpeg'))?.type, 'png');
  const iend = png.indexOf(Buffer.from('IEND'));
  assert.equal(docxImage(dataUrl(png.subarray(0, iend), 'image/png')), null);
  const broken = Buffer.from(png);
  broken[11] = 12;
  assert.equal(docxImage(dataUrl(broken, 'image/png')), null);
  const trailing = Buffer.concat([png, Buffer.from([0])]);
  assert.equal(docxImage(dataUrl(trailing, 'image/png')), null);
  const badCrc = Buffer.from(png);
  badCrc[badCrc.length - 1] ^= 0xff;
  assert.equal(docxImage(dataUrl(badCrc, 'image/png')), null);
  const idat = png.indexOf(Buffer.from('IDAT'));
  const critical = pngChunk('TEST', Buffer.from([1, 2, 3]));
  const withCritical = Buffer.concat([png.subarray(0, idat - 4), critical, png.subarray(idat - 4)]);
  assert.equal(docxImage(dataUrl(withCritical, 'image/png')), null);
  const badIend = Buffer.from(png);
  const iendType = badIend.indexOf(Buffer.from('IEND'));
  badIend[iendType - 1] = 1;
  assert.equal(docxImage(dataUrl(badIend, 'image/png')), null);
  const badColor = withIhdr(PNG, (data) => {
    data[9] = 1;
  });
  assert.equal(docxImage(dataUrl(badColor, 'image/png')), null);
  const reserved = withChunkBeforeIdat(PNG, 'tExT', Buffer.from('bad\0reserved', 'latin1'));
  assert.equal(docxImage(dataUrl(reserved, 'image/png')), null);
  const paletteOnGrayscale = withChunkBeforeIdat(
    withIhdr(PNG, (data) => {
      data[9] = 0;
    }),
    'PLTE',
    Buffer.from([0, 0, 0]),
  );
  assert.equal(docxImage(dataUrl(paletteOnGrayscale, 'image/png')), null);
  const indexedWithoutPalette = withIhdr(PNG, (data) => {
    data[9] = 3;
  });
  assert.equal(docxImage(dataUrl(indexedWithoutPalette, 'image/png')), null);
  const zeroWidth = withIhdr(PNG, (data) => {
    data[3] = 0;
  });
  assert.equal(docxImage(dataUrl(zeroWidth, 'image/png')), null);
  const badPaletteLength = withChunkBeforeIdat(PNG, 'PLTE', Buffer.from([1, 2]));
  assert.equal(docxImage(dataUrl(badPaletteLength, 'image/png')), null);
  const optionalPalette = withChunkBeforeIdat(PNG, 'PLTE', Buffer.from([255, 0, 0]));
  assert.equal(docxImage(dataUrl(optionalPalette, 'image/png'))?.type, 'png');
  assert.equal(isCoverImage(dataUrl(WEBP, 'image/png')), false);
  assert.equal(isCoverImage(dataUrl(PNG, 'image/jpeg')), true);
  assert.equal(isCoverImage(dataUrl(GIF, 'image/gif')), false);
  const iendAt = PNG.indexOf(Buffer.from('IEND'));
  const paletteAfterData = Buffer.concat([
    PNG.subarray(0, iendAt - 4),
    pngChunk('PLTE', Buffer.from([0, 0, 0])),
    PNG.subarray(iendAt - 4),
  ]);
  assert.equal(docxImage(dataUrl(paletteAfterData, 'image/png')), null);
  assert.equal(docxImage(dataUrl(WEBP, 'image/png')), null);
  const indexed = withIhdr(PNG, (data) => {
    data[8] = 1;
    data[9] = 3;
  });
  const compatiblePalette = withChunkBeforeIdat(
    indexed,
    'PLTE',
    Buffer.from([0, 0, 0, 255, 255, 255]),
  );
  assert.equal(docxImage(dataUrl(compatiblePalette, 'image/png'))?.type, 'png');
  const incompatiblePalette = withChunkBeforeIdat(
    indexed,
    'PLTE',
    Buffer.from([0, 0, 0, 1, 1, 1, 2, 2, 2]),
  );
  assert.equal(docxImage(dataUrl(incompatiblePalette, 'image/png')), null);
  const tooWide = withIhdr(PNG, (data) => {
    data[0] = 0x80;
  });
  assert.equal(docxImage(dataUrl(tooWide, 'image/png')), null);
  const repeatedText = withChunkBeforeIdat(
    withChunkBeforeIdat(PNG, 'tEXt', Buffer.from('A\0a', 'latin1')),
    'tEXt',
    Buffer.from('B\0b', 'latin1'),
  );
  assert.equal(docxImage(dataUrl(repeatedText, 'image/png'))?.type, 'png');
  const repeatedGamma = withChunkBeforeIdat(
    withChunkBeforeIdat(PNG, 'gAMA', Buffer.from([0, 0, 0xb1, 0x8f])),
    'gAMA',
    Buffer.from([0, 0, 0xb1, 0x8f]),
  );
  assert.equal(docxImage(dataUrl(repeatedGamma, 'image/png')), null);
  assert.equal(
    docxImage(
      dataUrl(withChunkBeforeIdat(PNG, 'gAMA', Buffer.from([0, 0, 0xb1, 0x8f])), 'image/png'),
    )?.type,
    'png',
  );
  assert.equal(
    docxImage(dataUrl(withChunkBeforeIdat(PNG, 'gAMA', Buffer.from([0, 1])), 'image/png')),
    null,
  );
  assert.equal(
    docxImage(dataUrl(withChunkBeforeIdat(PNG, 'gAMA', Buffer.from([0, 0, 0, 0])), 'image/png')),
    null,
  );
  assert.equal(
    docxImage(dataUrl(withChunkBeforeIdat(PNG, 'cHRM', Buffer.alloc(32, 1)), 'image/png'))?.type,
    'png',
  );
  assert.equal(
    docxImage(dataUrl(withChunkBeforeIdat(PNG, 'cHRM', Buffer.alloc(4, 1)), 'image/png')),
    null,
  );
  assert.equal(
    docxImage(dataUrl(withChunkBeforeIdat(PNG, 'sRGB', Buffer.from([0])), 'image/png'))?.type,
    'png',
  );
  assert.equal(
    docxImage(dataUrl(withChunkBeforeIdat(PNG, 'sRGB', Buffer.from([4])), 'image/png')),
    null,
  );
  const pixels = Buffer.alloc(9);
  pixels[8] = 1;
  assert.equal(
    docxImage(dataUrl(withChunkBeforeIdat(PNG, 'pHYs', pixels), 'image/png'))?.type,
    'png',
  );
  const badUnit = Buffer.from(pixels);
  badUnit[8] = 2;
  assert.equal(docxImage(dataUrl(withChunkBeforeIdat(PNG, 'pHYs', badUnit), 'image/png')), null);
  const physAfterData = Buffer.concat([
    PNG.subarray(0, PNG.indexOf(Buffer.from('IEND')) - 4),
    pngChunk('pHYs', pixels),
    PNG.subarray(PNG.indexOf(Buffer.from('IEND')) - 4),
  ]);
  assert.equal(docxImage(dataUrl(physAfterData, 'image/png')), null);
  assert.equal(
    docxImage(dataUrl(withChunkBeforeIdat(PNG, 'sBIT', Buffer.from([8, 8, 8, 8])), 'image/png'))
      ?.type,
    'png',
  );
  assert.equal(
    docxImage(dataUrl(withChunkBeforeIdat(PNG, 'sBIT', Buffer.from([8, 8, 8])), 'image/png')),
    null,
  );
  assert.equal(
    docxImage(dataUrl(withChunkBeforeIdat(PNG, 'sBIT', Buffer.from([8, 8, 8, 9])), 'image/png')),
    null,
  );
  const indexedDepth = withIhdr(PNG, (data) => {
    data[8] = 8;
    data[9] = 3;
  });
  const indexedPalette = withChunkBefore(indexedDepth, 'IDAT', 'PLTE', Buffer.from([9, 8, 7]));
  const indexedBits = withChunkBefore(indexedPalette, 'PLTE', 'sBIT', Buffer.from([8, 8, 8]));
  assert.equal(docxImage(dataUrl(indexedBits, 'image/png'))?.type, 'png');
  const indexedBitsAfterPalette = withChunkBefore(
    indexedPalette,
    'IDAT',
    'sBIT',
    Buffer.from([8, 8, 8]),
  );
  assert.equal(docxImage(dataUrl(indexedBitsAfterPalette, 'image/png')), null);
});

test('PNG rifiuta IDAT non consecutivi, ordine di PLTE e chunk tIME o iCCP incoerenti', () => {
  const iend = PNG.indexOf(Buffer.from('IEND')) - 4;
  const idat = PNG.indexOf(Buffer.from('IDAT')) - 4;
  const time = pngChunk('tIME', Buffer.from([0x07, 0xea, 11, 17, 19, 0, 0]));
  const withTime = Buffer.concat([PNG.subarray(0, iend), time, PNG.subarray(iend)]);
  assert.equal(docxImage(dataUrl(withTime, 'image/png'))?.type, 'png');
  const splitIdat = Buffer.concat([
    PNG.subarray(0, iend),
    time,
    PNG.subarray(idat, iend),
    PNG.subarray(iend),
  ]);
  assert.equal(docxImage(dataUrl(splitIdat, 'image/png')), null);
  assert.equal(
    docxImage(dataUrl(pngChunkAfter(PNG, 'tIME', Buffer.from([0x07, 0xea, 11])), 'image/png')),
    null,
  );
  assert.equal(
    docxImage(
      dataUrl(pngChunkAfter(PNG, 'tIME', Buffer.from([0x07, 0xea, 13, 17, 19, 0, 0])), 'image/png'),
    ),
    null,
  );

  const rgb = withIhdr(PNG, (data) => {
    data[9] = 2;
  });
  const palette = Buffer.from([255, 0, 0]);
  const transparency = Buffer.from([0, 255, 0, 0, 0, 0]);
  const background = Buffer.from([0, 1, 0, 2, 0, 3]);
  const transparencyBeforePalette = withChunkBefore(
    withChunkBefore(rgb, 'IDAT', 'PLTE', palette),
    'PLTE',
    'tRNS',
    transparency,
  );
  assert.equal(docxImage(dataUrl(transparencyBeforePalette, 'image/png')), null);
  const transparencyAfterPalette = withChunkBefore(
    withChunkBefore(rgb, 'IDAT', 'tRNS', transparency),
    'tRNS',
    'PLTE',
    palette,
  );
  assert.equal(docxImage(dataUrl(transparencyAfterPalette, 'image/png'))?.type, 'png');
  const backgroundBeforePalette = withChunkBefore(
    withChunkBefore(rgb, 'IDAT', 'PLTE', palette),
    'PLTE',
    'bKGD',
    background,
  );
  assert.equal(docxImage(dataUrl(backgroundBeforePalette, 'image/png')), null);
  const backgroundAfterPalette = withChunkBefore(
    withChunkBefore(rgb, 'IDAT', 'bKGD', background),
    'bKGD',
    'PLTE',
    palette,
  );
  assert.equal(docxImage(dataUrl(backgroundAfterPalette, 'image/png'))?.type, 'png');
  const transparencyAfterData = Buffer.concat([
    rgb.subarray(0, rgb.indexOf(Buffer.from('IEND')) - 4),
    pngChunk('tRNS', transparency),
    rgb.subarray(rgb.indexOf(Buffer.from('IEND')) - 4),
  ]);
  assert.equal(docxImage(dataUrl(transparencyAfterData, 'image/png')), null);

  const profile = Buffer.concat([Buffer.from('sRGB\0', 'latin1'), Buffer.from([0, 1])]);
  assert.equal(
    docxImage(dataUrl(withChunkBeforeIdat(PNG, 'iCCP', profile), 'image/png'))?.type,
    'png',
  );
  assert.equal(
    docxImage(
      dataUrl(withChunkBeforeIdat(PNG, 'iCCP', Buffer.from('sRGB', 'latin1')), 'image/png'),
    ),
    null,
  );
  assert.equal(
    docxImage(
      dataUrl(
        withChunkBeforeIdat(
          PNG,
          'iCCP',
          Buffer.concat([Buffer.from('sRGB\0', 'latin1'), Buffer.from([1, 1])]),
        ),
        'image/png',
      ),
    ),
    null,
  );
  assert.equal(
    docxImage(
      dataUrl(
        withChunkBeforeIdat(
          PNG,
          'iCCP',
          Buffer.concat([Buffer.from('sRGB\0', 'latin1'), Buffer.from([0])]),
        ),
        'image/png',
      ),
    ),
    null,
  );
  const both = withChunkBeforeIdat(
    withChunkBeforeIdat(PNG, 'iCCP', profile),
    'sRGB',
    Buffer.from([0]),
  );
  assert.equal(docxImage(dataUrl(both, 'image/png')), null);
});

test('bKGD e tRNS rifiutano campioni fuori dalla profondità e indici fuori palette', () => {
  const gray = (depth: number) =>
    withIhdr(PNG, (data) => {
      data[8] = depth;
      data[9] = 0;
    });
  const rgb = (depth: number) =>
    withIhdr(PNG, (data) => {
      data[8] = depth;
      data[9] = 2;
    });
  const accepts = (bytes: Buffer) => docxImage(dataUrl(bytes, 'image/png'))?.type === 'png';

  assert.equal(accepts(withChunkBeforeIdat(gray(8), 'bKGD', Buffer.from([0, 255]))), true);
  assert.equal(accepts(withChunkBeforeIdat(gray(8), 'bKGD', Buffer.from([1, 0]))), false);
  assert.equal(accepts(withChunkBeforeIdat(gray(1), 'bKGD', Buffer.from([0, 1]))), true);
  assert.equal(accepts(withChunkBeforeIdat(gray(1), 'bKGD', Buffer.from([0, 2]))), false);
  assert.equal(accepts(withChunkBeforeIdat(gray(4), 'tRNS', Buffer.from([0, 15]))), true);
  assert.equal(accepts(withChunkBeforeIdat(gray(4), 'tRNS', Buffer.from([0, 16]))), false);
  assert.equal(accepts(withChunkBeforeIdat(gray(16), 'tRNS', Buffer.from([1, 0]))), true);
  assert.equal(accepts(withChunkBeforeIdat(gray(2), 'tRNS', Buffer.from([0, 3]))), true);
  assert.equal(accepts(withChunkBeforeIdat(gray(2), 'tRNS', Buffer.from([0, 4]))), false);

  const grayAlpha = withIhdr(PNG, (data) => {
    data[8] = 8;
    data[9] = 4;
  });
  assert.equal(accepts(withChunkBeforeIdat(grayAlpha, 'bKGD', Buffer.from([0, 128]))), true);
  assert.equal(accepts(withChunkBeforeIdat(grayAlpha, 'bKGD', Buffer.from([1, 0]))), false);
  assert.equal(
    accepts(withChunkBeforeIdat(rgb(8), 'bKGD', Buffer.from([0, 255, 0, 1, 0, 2]))),
    true,
  );
  assert.equal(
    accepts(withChunkBeforeIdat(rgb(8), 'bKGD', Buffer.from([0, 0, 1, 0, 0, 0]))),
    false,
  );
  assert.equal(
    accepts(withChunkBeforeIdat(rgb(16), 'bKGD', Buffer.from([1, 0, 0, 0, 0, 0]))),
    true,
  );
  assert.equal(
    accepts(withChunkBeforeIdat(rgb(8), 'tRNS', Buffer.from([0, 255, 0, 0, 0, 0]))),
    true,
  );
  assert.equal(
    accepts(withChunkBeforeIdat(rgb(8), 'tRNS', Buffer.from([1, 0, 0, 0, 0, 0]))),
    false,
  );
  assert.equal(
    accepts(withChunkBeforeIdat(rgb(16), 'tRNS', Buffer.from([0, 0, 1, 0, 0, 0]))),
    true,
  );
  assert.equal(accepts(withChunkBeforeIdat(PNG, 'bKGD', Buffer.from([0, 1, 0, 2, 0, 3]))), true);
  assert.equal(accepts(withChunkBeforeIdat(PNG, 'bKGD', Buffer.from([0, 0, 1, 0, 0, 0]))), false);

  const indexed = withChunkBefore(
    withIhdr(PNG, (data) => {
      data[8] = 2;
      data[9] = 3;
    }),
    'IDAT',
    'PLTE',
    Buffer.from([0, 0, 0, 1, 1, 1, 2, 2, 2]),
  );
  assert.equal(accepts(withChunkBefore(indexed, 'IDAT', 'bKGD', Buffer.from([2]))), true);
  assert.equal(accepts(withChunkBefore(indexed, 'IDAT', 'bKGD', Buffer.from([3]))), false);
  assert.equal(accepts(withChunkBefore(indexed, 'IDAT', 'tRNS', Buffer.from([0, 255, 128]))), true);
  assert.equal(
    accepts(withChunkBefore(indexed, 'IDAT', 'tRNS', Buffer.from([0, 255, 128, 1]))),
    false,
  );
});

function pngChunkAfter(base: Buffer, type: string, data: Buffer): Buffer {
  const iend = base.indexOf(Buffer.from('IEND'));
  return Buffer.concat([base.subarray(0, iend - 4), pngChunk(type, data), base.subarray(iend - 4)]);
}

function withChunkBefore(base: Buffer, marker: string, type: string, data: Buffer): Buffer {
  const at = base.indexOf(Buffer.from(marker));
  if (at < 4) throw new Error('chunk assente');
  return Buffer.concat([base.subarray(0, at - 4), pngChunk(type, data), base.subarray(at - 4)]);
}

function withIhdr(base: Buffer, patch: (data: Buffer) => void): Buffer {
  const copy = Buffer.from(base);
  const data = copy.subarray(16, 29);
  patch(data);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(copy.subarray(12, 29)) >>> 0);
  checksum.copy(copy, 29);
  return copy;
}

function withChunkBeforeIdat(base: Buffer, type: string, data: Buffer): Buffer {
  const idat = base.indexOf(Buffer.from('IDAT'));
  return Buffer.concat([base.subarray(0, idat - 4), pngChunk(type, data), base.subarray(idat - 4)]);
}

test('JPEG baseline, progressivi e multiscan sono accettati; i file incoerenti no', () => {
  // Il progressivo è il baseline con SOF2 e tre SOS. Verifica solo la struttura dei marker,
  // non che i coefficienti formino un JPEG progressivo decodificabile.
  const progressive = progressiveMultiscanJpeg(JPEG);
  assert.equal(markerCount(progressive, 0xc2), 1);
  assert.equal(markerCount(progressive, 0xda), 3);
  assert.equal(docxImage(dataUrl(JPEG, 'image/png'))?.type, 'jpg');
  assert.equal(docxImage(dataUrl(progressive, 'image/png'))?.type, 'jpg');
  assert.equal(
    docxImage(dataUrl(progressive.subarray(0, progressive.length - 2), 'image/jpeg')),
    null,
  );
  const sosBeforeFrame = Buffer.from([
    0xff, 0xd8, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x3f, 0xff, 0xd9,
  ]);
  const lengthPastEnd = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x20]);
  assert.equal(docxImage(dataUrl(sosBeforeFrame, 'image/jpeg')), null);
  assert.equal(docxImage(dataUrl(lengthPastEnd, 'image/jpeg')), null);
  const dcScan = progressive.indexOf(Buffer.from([0xff, 0xda]));
  assert.equal(progressive[dcScan + 10], 0x3f);
  assert.equal(progressive[progressive.length - 2], 0xff);
  assert.equal(progressive[progressive.length - 1], 0xd9);
  const sosAt = JPEG.indexOf(Buffer.from([0xff, 0xda]));
  const beforeScan = (marker: Buffer) =>
    Buffer.concat([JPEG.subarray(0, sosAt), marker, JPEG.subarray(sosAt)]);
  const insideScan = (marker: Buffer) =>
    Buffer.concat([JPEG.subarray(0, JPEG.length - 2), marker, JPEG.subarray(JPEG.length - 2)]);
  assert.equal(
    docxImage(dataUrl(insideScan(Buffer.from([0xff, 0x00])), 'image/jpeg'))?.type,
    'jpg',
  );
  assert.equal(
    docxImage(dataUrl(insideScan(Buffer.from([0xff, 0xd0])), 'image/jpeg'))?.type,
    'jpg',
  );
  assert.equal(
    docxImage(dataUrl(beforeScan(Buffer.from([0xff, 0x01])), 'image/jpeg'))?.type,
    'jpg',
  );
  assert.equal(docxImage(dataUrl(beforeScan(Buffer.from([0xff, 0x00])), 'image/jpeg')), null);
  assert.equal(docxImage(dataUrl(beforeScan(Buffer.from([0xff, 0xd7])), 'image/jpeg')), null);
  assert.equal(docxImage(dataUrl(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg')), null);
  const secondSoi = Buffer.concat([
    JPEG.subarray(0, 2),
    Buffer.from([0xff, 0xd8]),
    JPEG.subarray(2),
  ]);
  assert.equal(docxImage(dataUrl(secondSoi, 'image/jpeg')), null);
});

const wordOptions = {
  photos: false,
  qrCodes: false,
  summary: false,
  coverIllustrated: false,
  details: false,
  notes: false,
  resources: false,
  travelNotes: false,
};

function wordItinerary(
  items: PreparedItinerary['items'],
  diaryNotes: PreparedItinerary['diaryNotes'],
): PreparedItinerary {
  return {
    ...createEmptyItinerary(),
    name: 'Diario prova',
    items,
    diaryNotes,
    citiesInfo: [],
    formattedCityList: '',
  };
}

function zipText(packed: Buffer): string {
  let offset = 0;
  const parts: string[] = [];
  while (offset + 30 <= packed.length && packed.readUInt32LE(offset) === 0x04034b50) {
    const method = packed.readUInt16LE(offset + 8);
    const compressedSize = packed.readUInt32LE(offset + 18);
    const nameLength = packed.readUInt16LE(offset + 26);
    const extraLength = packed.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = packed.toString('utf8', nameStart, nameStart + nameLength);
    const dataStart = nameStart + nameLength + extraLength;
    const data = packed.subarray(dataStart, dataStart + compressedSize);
    if (name.endsWith('.xml')) {
      const xml = method === 0 ? data : inflateRawSync(data);
      parts.push(xml.toString('utf8'));
    }
    offset = dataStart + compressedSize;
  }
  return parts.join('\n');
}

test('Word non apre una pagina vuota se manca il contenuto che precede la sezione', async () => {
  const resource: PreparedItineraryItem = {
    id: 'risorsa',
    cityId: 'custom',
    dayIndex: 0,
    timeSlotStr: '00:00',
    isResource: true,
    poi: {
      id: 'guida',
      name: 'Guida locale',
      description: '',
      category: 'monument',
      resourceType: 'guide',
      address: 'Via Toledo 1',
    },
  };
  const stop: PreparedItineraryItem = {
    id: 'tappa',
    cityId: 'custom',
    dayIndex: 0,
    timeSlotStr: '09:00',
    poi: { id: 'poi', name: 'Duomo', description: '', category: 'monument' },
  };
  const notes: PreparedItinerary['diaryNotes'] = {
    version: DIARY_NOTES_STATE_VERSION,
    activeTabId: 'nota-1',
    tabs: [
      {
        id: 'nota-1',
        title: 'Nota 1',
        document: {
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Promemoria del viaggio' }] },
          ],
        },
      },
    ],
  };

  const onlyResources = await generateWordDocument(wordItinerary([resource], null), {
    ...wordOptions,
    resources: true,
  });
  const resourcesXml = zipText(Buffer.from(await onlyResources.arrayBuffer()));
  assert.equal(resourcesXml.includes('w:pageBreakBefore'), false);
  assert.match(resourcesXml, /CONTATTI E RISORSE/);
  assert.match(resourcesXml, /TOURING DIARY/);
  assert.match(resourcesXml, /Generato con Touring Diary/);

  const onlyNotes = await generateWordDocument(wordItinerary([], notes), {
    ...wordOptions,
    travelNotes: true,
  });
  const notesXml = zipText(Buffer.from(await onlyNotes.arrayBuffer()));
  assert.equal(notesXml.includes('w:pageBreakBefore'), false);
  assert.match(notesXml, /NOTE DI VIAGGIO/);
  assert.match(notesXml, /Promemoria del viaggio/);
  assert.match(notesXml, /TOURING DIARY/);

  const empty = await generateWordDocument(wordItinerary([], null), wordOptions);
  const emptyXml = zipText(Buffer.from(await empty.arrayBuffer()));
  assert.equal(emptyXml.includes('w:pageBreakBefore'), false);
  assert.equal(emptyXml.includes('CONTATTI E RISORSE'), false);
  assert.equal(emptyXml.includes('NOTE DI VIAGGIO'), false);
  assert.match(emptyXml, /TOURING DIARY/);
  assert.match(emptyXml, /Generato con Touring Diary/);

  const withStop = await generateWordDocument(wordItinerary([stop, resource], null), {
    ...wordOptions,
    resources: true,
  });
  const withStopXml = zipText(Buffer.from(await withStop.arrayBuffer()));
  assert.match(withStopXml, /CONTATTI E RISORSE/);
  assert.match(withStopXml, /w:pageBreakBefore/);
  assert.match(withStopXml, /Duomo/);

  const invalidCover = {
    ...wordItinerary([], null),
    citiesInfo: [{ id: 'citta', name: 'Napoli', heroImageBase64: dataUrl(WEBP, 'image/png') }],
  };
  const invalidCoverDoc = await generateWordDocument(invalidCover, {
    ...wordOptions,
    coverIllustrated: true,
  });
  const invalidCoverXml = zipText(Buffer.from(await invalidCoverDoc.arrayBuffer()));
  assert.match(invalidCoverXml, /Nessuna foto disponibile/);
  assert.equal(invalidCoverXml.includes('w:drawing'), false);

  const gifCover = {
    ...wordItinerary([], null),
    citiesInfo: [{ id: 'citta', name: 'Napoli', heroImageBase64: dataUrl(GIF, 'image/gif') }],
  };
  const gifCoverDoc = await generateWordDocument(gifCover, {
    ...wordOptions,
    coverIllustrated: true,
  });
  const gifCoverXml = zipText(Buffer.from(await gifCoverDoc.arrayBuffer()));
  assert.match(gifCoverXml, /Nessuna foto disponibile/);
  assert.equal(gifCoverXml.includes('w:drawing'), false);

  const pngCover = {
    ...wordItinerary([], null),
    citiesInfo: [{ id: 'citta', name: 'Napoli', heroImageBase64: dataUrl(PNG, 'image/png') }],
  };
  const pngCoverDoc = await generateWordDocument(pngCover, {
    ...wordOptions,
    coverIllustrated: true,
  });
  const pngCoverXml = zipText(Buffer.from(await pngCoverDoc.arrayBuffer()));
  assert.equal(pngCoverXml.includes('Nessuna foto disponibile'), false);
  assert.match(pngCoverXml, /w:drawing/);

  const illustrated = await generateWordDocument(wordItinerary([], null), {
    ...wordOptions,
    coverIllustrated: true,
  });
  const illustratedXml = zipText(Buffer.from(await illustrated.arrayBuffer()));
  assert.match(illustratedXml, /Nessuna foto disponibile/);
  assert.equal(illustratedXml.includes('w:pageBreakBefore'), false);
  assert.match(illustratedXml, /TOURING DIARY/);
  assert.match(illustratedXml, /Generato con Touring Diary/);

  const illustratedResources = await generateWordDocument(wordItinerary([resource], null), {
    ...wordOptions,
    coverIllustrated: true,
    resources: true,
  });
  const illustratedResourcesXml = zipText(Buffer.from(await illustratedResources.arrayBuffer()));
  assert.match(illustratedResourcesXml, /Nessuna foto disponibile/);
  assert.match(illustratedResourcesXml, /CONTATTI E RISORSE/);
  assert.match(illustratedResourcesXml, /w:pageBreakBefore/);

  const notesAndResources = await generateWordDocument(wordItinerary([resource], notes), {
    ...wordOptions,
    resources: true,
    travelNotes: true,
  });
  const notesAndResourcesXml = zipText(Buffer.from(await notesAndResources.arrayBuffer()));
  assert.match(notesAndResourcesXml, /CONTATTI E RISORSE/);
  assert.match(notesAndResourcesXml, /NOTE DI VIAGGIO/);
  assert.match(notesAndResourcesXml, /Promemoria del viaggio/);
  assert.equal(notesAndResourcesXml.split('w:pageBreakBefore').length - 1, 1);
});
