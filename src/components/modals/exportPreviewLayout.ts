import type { DiaryNotesNode } from '@/types/models/DiaryNotes';
import type { PreparedItineraryItem } from '../../utils/pdfUtils';

/** Anteprima A4 di riferimento. Sotto i 540 px la pagina scala in proporzione e la stima segue la larghezza reale. */
export const PREVIEW_A4_WIDTH_PX = 540;
const PREVIEW_A4_HEIGHT_PX = Math.round(PREVIEW_A4_WIDTH_PX * (297 / 210));
const PREVIEW_PAGE_PAD_PX = 32;
const PREVIEW_SHEET_HEADER_PX = 56;
/** Area riservata al footer editoriale (separatore + numerazione), come nel PDF. */
const PREVIEW_SHEET_FOOTER_PX = 36;
const PREVIEW_REFERENCE_CHARS = 70;
const PREVIEW_REFERENCE_ADDRESS_CHARS = 60;

export type PreviewMeasure = {
  pageWidth: number;
  pageHeight: number;
  pagePad: number;
  header: number;
  footer: number;
  bodyMax: number;
  charsPerLine: number;
  addressCharsPerLine: number;
};

/**
 * Larghezza misurata del contenitore. Un valore positivo, anche sotto i 160 px,
 * resta quello reale: il foglio di riferimento si usa solo se la misura non è ancora disponibile.
 */
export function previewContentWidth(available: number, fallback: number): number {
  return available > 0 ? available : fallback;
}

/** Misure della pagina visibile. A 540 px coincidono con il foglio desktop; più strette, restano in proporzione A4. */
export function previewMeasure(availableWidth: number): PreviewMeasure {
  const width = Number.isFinite(availableWidth) ? availableWidth : PREVIEW_A4_WIDTH_PX;
  const pageWidth = Math.min(PREVIEW_A4_WIDTH_PX, Math.max(1, Math.floor(width)));
  const scale = pageWidth / PREVIEW_A4_WIDTH_PX;
  const pageHeight =
    pageWidth === PREVIEW_A4_WIDTH_PX ? PREVIEW_A4_HEIGHT_PX : Math.round(pageWidth * (297 / 210));
  const pagePad = Math.max(12, Math.round(PREVIEW_PAGE_PAD_PX * scale));
  const header = Math.max(52, Math.round(PREVIEW_SHEET_HEADER_PX * scale));
  const footer = Math.max(28, Math.round(PREVIEW_SHEET_FOOTER_PX * scale));
  return {
    pageWidth,
    pageHeight,
    pagePad,
    header,
    footer,
    bodyMax: Math.max(1, pageHeight - pagePad * 2 - header - footer),
    charsPerLine: Math.max(1, Math.round(PREVIEW_REFERENCE_CHARS * scale)),
    addressCharsPerLine: Math.max(1, Math.round(PREVIEW_REFERENCE_ADDRESS_CHARS * scale)),
  };
}

/** Stima altezza blocco timeline — colonna testo (~75%). */
const PREVIEW_TIMELINE_BASE_MAIN_H = 52;
const PREVIEW_DESC_BASE_H = 24;
const PREVIEW_DESC_LINE_H = 14;
const PREVIEW_NOTES_BLOCK_H = 48;
const PREVIEW_DISTANCE_BLOCK_H = 28;
/** Stima altezza blocco timeline — colonna laterale (~25%). */
const PREVIEW_DURATION_SIDE_H = 18;
export const PREVIEW_PHOTO_SIDE_H = 78;
const PREVIEW_QR_MIN_H = 72;
/** Flex 75/25 nella preview timeline (testo | durata+foto). */
export const PREVIEW_TIMELINE_MAIN_FLEX = '3 1 0%';
export const PREVIEW_TIMELINE_SIDE_FLEX = '1 1 0%';

type PreviewExportOptions = {
  coverIllustrated: boolean;
  photos: boolean;
  qrCodes: boolean;
  summary: boolean;
  details: boolean;
  notes: boolean;
  resources: boolean;
  travelNotes: boolean;
};

export type PreviewFlowBlock =
  | { kind: 'day-title'; dayIndex: number; continued?: boolean }
  | { kind: 'timeline-item'; item: PreparedItineraryItem; part?: number }
  | { kind: 'resources-title'; continued?: boolean }
  | { kind: 'resource-row'; item: PreparedItineraryItem }
  | { kind: 'notes-title'; continued?: boolean }
  | { kind: 'notes-tab'; tabId: string; title: string; nodes: DiaryNotesNode[]; part?: number };

export function previewBlockKey(block: PreviewFlowBlock): string {
  switch (block.kind) {
    case 'timeline-item':
      return JSON.stringify(['timeline-item', block.item.id, block.part ?? 0]);
    case 'resource-row':
      return JSON.stringify(['resource-row', block.item.id]);
    case 'day-title':
      return JSON.stringify(['day', block.dayIndex, block.continued === true]);
    case 'notes-tab':
      return JSON.stringify(['notes', block.tabId, block.part ?? 0]);
    case 'resources-title':
      return JSON.stringify(['resources-title', block.continued === true]);
    case 'notes-title':
      return JSON.stringify(['notes-title', block.continued === true]);
    default:
      return JSON.stringify(block);
  }
}

const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function graphemes(text: string): string[] {
  return Array.from(graphemeSegmenter.segment(text), (part) => part.segment);
}

function isWideGrapheme(grapheme: string): boolean {
  if (grapheme.length > 2) return true;
  const code = grapheme.codePointAt(0);
  if (code === undefined) return false;
  if (code >= 0x1100 && code <= 0x115f) return true;
  if (code >= 0x2e80 && code <= 0x9fff) return true;
  if (code >= 0xac00 && code <= 0xd7af) return true;
  if (code >= 0x1f300 && code <= 0x1faff) return true;
  if (code >= 0xff01 && code <= 0xff60) return true;
  return code >= 0xffe0 && code <= 0xffe6;
}

/**
 * Colonne stimate, non la larghezza reale del font.
 * Un grafema largo (CJK, emoji, fullwidth) vale due colonne latine.
 * Legature, kerning e il font disegnato non entrano nel calcolo.
 */
function textColumns(text: string): number {
  let columns = 0;
  for (const grapheme of graphemes(text)) columns += isWideGrapheme(grapheme) ? 2 : 1;
  return columns;
}

function textLineHeight(columns: number, measure: PreviewMeasure): number {
  const lines = Math.max(1, Math.ceil(Math.max(columns, 1) / measure.charsPerLine));
  return lines * 18;
}

function ownTextHeight(node: DiaryNotesNode, measure: PreviewMeasure): number {
  if (typeof node.text !== 'string' || node.text.length === 0) return 0;
  return textLineHeight(textColumns(node.text), measure);
}

function nodeStructureHeight(node: DiaryNotesNode, measure: PreviewMeasure): number {
  const content = node.content ?? [];
  if (node.type === 'paragraph' || node.type === 'heading') {
    const heading = node.type === 'heading' ? 10 : 0;
    return 8 + heading + textLineHeight(textColumns(nodePlainText(node)), measure);
  }
  if (node.type === 'listItem' || node.type === 'taskItem') {
    const inner = content.reduce((sum, child) => sum + nodeStructureHeight(child, measure), 0);
    return 6 + inner + ownTextHeight(node, measure);
  }
  if (node.type === 'bulletList' || node.type === 'orderedList' || node.type === 'taskList') {
    const inner = content.reduce((sum, child) => sum + nodeStructureHeight(child, measure), 0);
    return 4 + inner + ownTextHeight(node, measure);
  }
  if (content.length > 0) {
    const inner = content.reduce((sum, child) => sum + nodeStructureHeight(child, measure), 0);
    return inner + ownTextHeight(node, measure);
  }
  return textLineHeight(textColumns(node.text ?? nodePlainText(node)), measure);
}

function notesTabHeight(nodes: readonly DiaryNotesNode[], measure: PreviewMeasure): number {
  const textHeight = nodes.reduce((sum, node) => sum + nodeStructureHeight(node, measure), 0);
  return 40 + Math.max(PREVIEW_NOTES_BLOCK_H, textHeight);
}

function isSectionTitle(
  block: PreviewFlowBlock,
): block is Extract<PreviewFlowBlock, { kind: 'day-title' | 'resources-title' | 'notes-title' }> {
  return (
    block.kind === 'day-title' || block.kind === 'resources-title' || block.kind === 'notes-title'
  );
}

function continuationTitle(block: PreviewFlowBlock): PreviewFlowBlock | null {
  switch (block.kind) {
    case 'resource-row':
      return { kind: 'resources-title', continued: true };
    case 'timeline-item':
      return { kind: 'day-title', dayIndex: block.item.dayIndex, continued: true };
    case 'notes-tab':
      return { kind: 'notes-title', continued: true };
    default:
      return null;
  }
}

function timelineView(
  item: PreparedItineraryItem,
  description: string,
  notes: string,
  address: string,
  lead: boolean,
): PreparedItineraryItem {
  return {
    ...item,
    notes: notes.length > 0 ? notes : undefined,
    distanceFromPrev: lead ? item.distanceFromPrev : null,
    processedImage: lead ? item.processedImage : undefined,
    qrCodeUrl: lead ? item.qrCodeUrl : undefined,
    poi: {
      ...item.poi,
      description,
      address: address.length > 0 ? address : undefined,
    },
  };
}

/** Spazio utile dopo il titolo di sezione o di continuazione, mai oltre il corpo pagina. */
function splitBudget(bodyMax: number): number {
  const continuationTitle = 44;
  return Math.min(bodyMax, Math.max(1, bodyMax - continuationTitle));
}

function largestPrefix(text: string, fits: (prefix: string) => boolean): string {
  const units = graphemes(text);
  const first = units[0];
  if (!first || !fits(first)) return '';
  let low = 1;
  let high = units.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(units.slice(0, mid).join(''))) low = mid;
    else high = mid - 1;
  }
  return units.slice(0, low).join('');
}

function firstGrapheme(text: string): string {
  return graphemes(text)[0] ?? '';
}

function splitTimelineItem(
  item: PreparedItineraryItem,
  opts: PreviewExportOptions,
  measure: PreviewMeasure,
): PreviewFlowBlock[] {
  const sourceAddress = item.poi.address ?? '';
  const sourceDescription = opts.details ? (item.poi.description ?? '') : '';
  const sourceNotes = opts.notes && typeof item.notes === 'string' ? item.notes : '';
  const whole: PreviewFlowBlock = { kind: 'timeline-item', item };
  const budget = splitBudget(measure.bodyMax);
  if (estimatePreviewBlockHeight(whole, opts, measure) <= budget) return [whole];
  if (sourceAddress.length === 0 && sourceDescription.length === 0 && sourceNotes.length === 0) {
    return [whole];
  }

  const blocks: PreviewFlowBlock[] = [];
  let addressLeft = sourceAddress;
  let descriptionLeft = sourceDescription;
  let notesLeft = sourceNotes;
  let part = 0;
  while (addressLeft.length > 0 || descriptionLeft.length > 0 || notesLeft.length > 0) {
    const lead = part === 0;
    const fits = (address: string, description: string, notes: string) =>
      estimatePreviewBlockHeight(
        { kind: 'timeline-item', item: timelineView(item, description, notes, address, lead) },
        opts,
        measure,
      ) <= budget;
    let addressTake = '';
    let descriptionTake = '';
    let notesTake = '';
    if (fits(addressLeft, descriptionLeft, notesLeft)) {
      addressTake = addressLeft;
      descriptionTake = descriptionLeft;
      notesTake = notesLeft;
    } else if (addressLeft.length > 0) {
      addressTake = largestPrefix(addressLeft, (prefix) => fits(prefix, '', ''));
      if (addressTake.length === addressLeft.length) {
        descriptionTake = largestPrefix(descriptionLeft, (prefix) => fits(addressTake, prefix, ''));
        if (descriptionTake.length === descriptionLeft.length) {
          notesTake = largestPrefix(notesLeft, (prefix) =>
            fits(addressTake, descriptionTake, prefix),
          );
        }
      }
    } else if (descriptionLeft.length > 0) {
      descriptionTake = largestPrefix(descriptionLeft, (prefix) => fits('', prefix, ''));
      if (descriptionTake.length === descriptionLeft.length) {
        notesTake = largestPrefix(notesLeft, (prefix) => fits('', descriptionTake, prefix));
      }
    } else {
      notesTake = largestPrefix(notesLeft, (prefix) => fits('', '', prefix));
    }
    if (addressTake.length === 0 && descriptionTake.length === 0 && notesTake.length === 0) {
      if (addressLeft.length > 0) addressTake = firstGrapheme(addressLeft);
      else if (descriptionLeft.length > 0) descriptionTake = firstGrapheme(descriptionLeft);
      else notesTake = firstGrapheme(notesLeft);
      if (addressTake.length === 0 && descriptionTake.length === 0 && notesTake.length === 0) break;
    }
    const nextAddress = addressLeft.slice(addressTake.length);
    const nextDescription = descriptionLeft.slice(descriptionTake.length);
    const nextNotes = notesLeft.slice(notesTake.length);
    const before = addressLeft.length + descriptionLeft.length + notesLeft.length;
    const after = nextAddress.length + nextDescription.length + nextNotes.length;
    if (after >= before) {
      blocks.push({
        kind: 'timeline-item',
        item: timelineView(item, descriptionLeft, notesLeft, addressLeft, lead),
        part,
      });
      break;
    }
    blocks.push({
      kind: 'timeline-item',
      item: timelineView(item, descriptionTake, notesTake, addressTake, lead),
      part,
    });
    addressLeft = nextAddress;
    descriptionLeft = nextDescription;
    notesLeft = nextNotes;
    part += 1;
  }
  return blocks.length > 0 ? blocks : [whole];
}

function nodePlainText(node: DiaryNotesNode): string {
  const nested = node.content?.map(nodePlainText).join('') ?? '';
  if (typeof node.text === 'string') return `${node.text}${nested}`;
  return nested;
}

function nodeWithPlainText(node: DiaryNotesNode, text: string): DiaryNotesNode | null {
  if (typeof node.text === 'string' && !(node.content && node.content.length > 0)) {
    return { ...node, text };
  }
  if (node.content?.length === 1) {
    const only = node.content[0];
    if (!only) return null;
    const rewritten = nodeWithPlainText(only, text);
    return rewritten ? { ...node, content: [rewritten] } : null;
  }
  return null;
}

function sliceInlineNodes(
  nodes: readonly DiaryNotesNode[],
  count: number,
): { head: DiaryNotesNode[]; tail: DiaryNotesNode[] } {
  let remaining = count;
  const head: DiaryNotesNode[] = [];
  const tail: DiaryNotesNode[] = [];
  let inHead = true;
  for (const node of nodes) {
    const text = node.text ?? nodePlainText(node);
    const units = graphemes(text);
    if (!inHead) {
      tail.push(node);
      continue;
    }
    if (remaining >= units.length) {
      if (units.length > 0) head.push(node);
      remaining -= units.length;
      if (remaining === 0) inHead = false;
      continue;
    }
    if (remaining > 0) head.push({ ...node, text: units.slice(0, remaining).join('') });
    const rest = units.slice(remaining).join('');
    if (rest.length > 0) tail.push({ ...node, text: rest });
    inHead = false;
  }
  return { head, tail };
}

function splitNodeToFit(
  node: DiaryNotesNode,
  budget: number,
  measure: PreviewMeasure,
): DiaryNotesNode[] {
  if (notesTabHeight([node], measure) <= budget) return [node];
  const content = node.content ?? [];
  if (typeof node.text === 'string' && node.text.length > 0 && content.length > 0) {
    return peelOwnedText(node, budget, measure);
  }
  if (
    (node.type === 'paragraph' || node.type === 'heading') &&
    content.length > 0 &&
    content.every((child) => typeof child.text === 'string' && !child.content?.length)
  ) {
    const plain = nodePlainText(node);
    const total = graphemes(plain).length;
    const fitsCount = (count: number) => {
      const sliced = sliceInlineNodes(content, count);
      return (
        sliced.head.length > 0 &&
        notesTabHeight([{ ...node, content: sliced.head }], measure) <= budget
      );
    };
    let take = 0;
    if (fitsCount(1) || plain.length === 0) {
      let low = 1;
      let high = total;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (fitsCount(mid)) low = mid;
        else high = mid - 1;
      }
      take = fitsCount(low) ? low : 1;
    } else {
      take = 1;
    }
    if (take >= total) return [node];
    const sliced = sliceInlineNodes(content, take);
    if (sliced.head.length > 0 && sliced.tail.length > 0) {
      const head = withContent(node, sliced.head, true);
      const tail = withContent(node, sliced.tail, false);
      return [head, ...splitNodeToFit(tail, budget, measure)];
    }
  }
  if (content.length > 1) return splitCompositeNode(node, content, budget, measure);
  if (content.length === 1) {
    const only = content[0];
    if (only) {
      const overhead = Math.max(
        0,
        notesTabHeight([node], measure) - notesTabHeight([only], measure),
      );
      const childBudget = Math.max(1, budget - overhead);
      const parts = splitNodeToFit(only, childBudget, measure);
      if (parts.length > 1 || parts[0] !== only) {
        return parts.map((part, index) => withContent(node, [part], index === 0));
      }
    }
  }
  const plain = nodePlainText(node);
  if (graphemes(plain).length <= 1) return [node];
  const sample = (prefix: string) => nodeWithPlainText(node, prefix);
  const fits = (prefix: string) => {
    const rewritten = sample(prefix);
    return rewritten !== null && notesTabHeight([rewritten], measure) <= budget;
  };
  let take = largestPrefix(plain, fits);
  if (take.length === 0) take = firstGrapheme(plain);
  if (take.length >= plain.length) return [node];
  const head = sample(plain.slice(0, take.length));
  const tail = sample(plain.slice(take.length));
  if (!head || !tail) return [node];
  return [head, ...splitNodeToFit(tail, budget, measure)];
}

function withoutContent(node: DiaryNotesNode): DiaryNotesNode {
  const { content: _content, ...rest } = node;
  return rest;
}

function withoutText(node: DiaryNotesNode): DiaryNotesNode {
  const { text: _owned, ...rest } = node;
  return rest;
}

function peelOwnedText(
  node: DiaryNotesNode,
  budget: number,
  measure: PreviewMeasure,
): DiaryNotesNode[] {
  const owned = node.text ?? '';
  const textOnly = withoutContent(node);
  const fits = (prefix: string) =>
    notesTabHeight([{ ...textOnly, text: prefix }], measure) <= budget;
  if (!fits(owned) && graphemes(owned).length > 1) {
    let take = largestPrefix(owned, fits);
    if (take.length === 0) take = firstGrapheme(owned);
    if (take.length > 0 && take.length < owned.length) {
      const head = { ...textOnly, text: take };
      const tail = { ...node, text: owned.slice(take.length) };
      return [head, ...splitNodeToFit(tail, budget, measure)];
    }
  }
  const head = { ...textOnly, text: owned };
  const tail = withoutText(node);
  if ((tail.content?.length ?? 0) === 0) return [head];
  return [head, ...splitNodeToFit(tail, budget, measure)];
}

function withContent(
  node: DiaryNotesNode,
  group: readonly DiaryNotesNode[],
  keepText: boolean,
): DiaryNotesNode {
  if (keepText || typeof node.text !== 'string') return { ...node, content: [...group] };
  const { text: _text, ...rest } = node;
  return { ...rest, content: [...group] };
}

function splitCompositeNode(
  node: DiaryNotesNode,
  content: readonly DiaryNotesNode[],
  budget: number,
  measure: PreviewMeasure,
): DiaryNotesNode[] {
  const overhead = Math.max(0, notesTabHeight([node], measure) - notesTabHeight(content, measure));
  const childBudget = Math.max(1, budget - overhead);
  const groups = packNoteNodes(content, childBudget, measure);
  const wrapped = groups.map((group, index) => withContent(node, group, index === 0));
  if (wrapped.length > 1) return wrapped;
  const onlyWrap = wrapped[0];
  if (onlyWrap && notesTabHeight([onlyWrap], measure) <= budget) return [onlyWrap];
  const first = content[0];
  const rest = content.slice(1);
  if (!first || rest.length === 0) return [node];
  const firstParts = splitNodeToFit(first, childBudget, measure);
  const head = withContent(node, [firstParts[0] ?? first], true);
  const tailContent = [...firstParts.slice(1), ...rest];
  const headPieces =
    notesTabHeight([head], measure) <= budget ? [head] : splitNodeToFit(head, budget, measure);
  if (tailContent.length === 0) return headPieces;
  return [...headPieces, ...splitNodeToFit(withContent(node, tailContent, false), budget, measure)];
}

function packNoteNodes(
  nodes: readonly DiaryNotesNode[],
  budget: number,
  measure: PreviewMeasure,
): DiaryNotesNode[][] {
  const chunks: DiaryNotesNode[][] = [];
  let current: DiaryNotesNode[] = [];
  for (const node of nodes) {
    for (const part of splitNodeToFit(node, budget, measure)) {
      if (current.length > 0 && notesTabHeight([...current, part], measure) > budget) {
        chunks.push(current);
        current = [];
      }
      current = [...current, part];
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks.length > 0 ? chunks : [nodes.slice()];
}

function splitNotesTab(
  block: Extract<PreviewFlowBlock, { kind: 'notes-tab' }>,
  measure: PreviewMeasure,
) {
  const budget = splitBudget(measure.bodyMax);
  if (notesTabHeight(block.nodes, measure) <= budget) return [block];
  const groups = packNoteNodes(block.nodes, budget, measure);
  if (groups.length === 0) return [block];
  return groups.map((nodes, part) => ({ ...block, nodes, part }));
}

export const estimatePreviewBlockHeight = (
  block: PreviewFlowBlock,
  opts: PreviewExportOptions,
  measure: PreviewMeasure,
): number => {
  switch (block.kind) {
    case 'day-title':
      return block.continued ? 36 : 44;
    case 'timeline-item': {
      // Layout 75/25: foto a destra → altezza guidata dal max(testo, durata+foto)
      let mainH = PREVIEW_TIMELINE_BASE_MAIN_H;
      const description = opts.details ? block.item.poi?.description : undefined;
      if (description) {
        mainH +=
          PREVIEW_DESC_BASE_H +
          Math.ceil(textColumns(description) / measure.charsPerLine) * PREVIEW_DESC_LINE_H;
      }
      if (block.item.poi?.address) {
        mainH +=
          16 +
          Math.ceil(textColumns(block.item.poi.address) / measure.addressCharsPerLine) *
            PREVIEW_DESC_LINE_H;
      }
      if (opts.notes && block.item.notes) {
        mainH +=
          20 +
          Math.ceil(textColumns(block.item.notes) / measure.addressCharsPerLine) *
            PREVIEW_DESC_LINE_H;
      }
      if (block.item.distanceFromPrev != null && block.item.distanceFromPrev > 0) {
        mainH += PREVIEW_DISTANCE_BLOCK_H;
      }

      let sideH = 8;
      if (block.item.poi?.visitDuration) sideH += PREVIEW_DURATION_SIDE_H;
      if (opts.photos && block.item.processedImage) sideH += PREVIEW_PHOTO_SIDE_H;

      let h = Math.max(mainH, sideH);
      if (opts.qrCodes && block.item.qrCodeUrl) h = Math.max(h, PREVIEW_QR_MIN_H);
      return h;
    }
    case 'resources-title':
    case 'notes-title':
      return 44;
    case 'resource-row': {
      const columnChars = Math.max(1, Math.floor(measure.charsPerLine / 3));
      const contact = block.item.poi.contactInfo?.phone || block.item.poi.address || '-';
      const fields = [block.item.poi.name, block.item.poi.resourceType || 'Partner', contact];
      const lines = fields.reduce(
        (max, field) => Math.max(max, Math.ceil(textColumns(field) / columnChars)),
        1,
      );
      return Math.max(36, 12 + lines * 16);
    }
    case 'notes-tab':
      return notesTabHeight(block.nodes, measure);
    default:
      return 40;
  }
};

function expandPreviewBlocks(
  blocks: readonly PreviewFlowBlock[],
  opts: PreviewExportOptions,
  measure: PreviewMeasure,
): PreviewFlowBlock[] {
  const expanded: PreviewFlowBlock[] = [];
  for (const block of blocks) {
    if (block.kind === 'notes-tab') expanded.push(...splitNotesTab(block, measure));
    else if (block.kind === 'timeline-item') {
      expanded.push(...splitTimelineItem(block.item, opts, measure));
    } else expanded.push(block);
  }
  return expanded;
}

/**
 * Packing greedy. Un titolo condivide la pagina solo se titolo e blocco stanno nel budget.
 * Un blocco indivisibile più alto del budget resta solo: il titolo non aggiunge altro overflow.
 */
export const packPreviewBlocksIntoPages = (
  blocks: PreviewFlowBlock[],
  opts: PreviewExportOptions,
  measure: PreviewMeasure,
): PreviewFlowBlock[][] => {
  const source = expandPreviewBlocks(blocks, opts, measure);
  if (source.length === 0) return [];
  const pages: PreviewFlowBlock[][] = [];
  let current: PreviewFlowBlock[] = [];
  let used = 0;

  const flush = () => {
    if (current.length === 0) return;
    if (!current.some((block) => !isSectionTitle(block))) {
      current = [];
      used = 0;
      return;
    }
    pages.push(current);
    current = [];
    used = 0;
  };

  for (const block of source) {
    const startsSection =
      (block.kind === 'day-title' ||
        block.kind === 'notes-title' ||
        block.kind === 'resources-title') &&
      !block.continued;
    if (startsSection && current.length > 0) flush();

    const height = estimatePreviewBlockHeight(block, opts, measure);
    const overflows = height > measure.bodyMax;
    const keepWithBlock = (title: PreviewFlowBlock) => {
      const titleHeight = estimatePreviewBlockHeight(title, opts, measure);
      if (titleHeight + height > measure.bodyMax) return;
      current.push(title);
      used += titleHeight;
    };
    if (current.length > 0 && (overflows || used + height > measure.bodyMax)) {
      const last = current[current.length - 1];
      if (last && isSectionTitle(last) && !last.continued) {
        current.pop();
        flush();
        keepWithBlock(last);
      } else {
        flush();
        const title = continuationTitle(block);
        if (title) keepWithBlock(title);
      }
    }
    current.push(block);
    used += height;
    if (overflows) flush();
  }
  flush();
  return pages;
};
