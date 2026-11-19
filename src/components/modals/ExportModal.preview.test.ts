import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DiaryNotesNode } from '@/types/models/DiaryNotes';
import type { PreparedItineraryItem } from '../../utils/pdfUtils';
import {
  estimatePreviewBlockHeight,
  type PreviewFlowBlock,
  type PreviewMeasure,
  packPreviewBlocksIntoPages,
  previewContentWidth,
  previewMeasure,
} from './exportPreviewLayout';

const options = {
  coverIllustrated: false,
  photos: false,
  qrCodes: false,
  summary: false,
  details: false,
  notes: false,
  resources: false,
  travelNotes: true,
};

function plain(node: DiaryNotesNode): string {
  if (typeof node.text === 'string') return node.text;
  return node.content?.map(plain).join('') ?? '';
}

function notesText(measure: PreviewMeasure, text: string): string {
  const pages = packPreviewBlocksIntoPages(
    [
      {
        kind: 'notes-tab',
        tabId: 'diario',
        title: 'Diario',
        nodes: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
      },
    ],
    options,
    measure,
  );
  return pages
    .flat()
    .filter((block) => block.kind === 'notes-tab')
    .map((block) => block.nodes.map(plain).join(''))
    .join('');
}

test('a 540 px la pagina resta il foglio A4 di riferimento', () => {
  const desktop = previewMeasure(540);
  const wider = previewMeasure(900);
  assert.equal(desktop.pageWidth, 540);
  assert.equal(wider.pageWidth, 540);
  assert.equal(desktop.charsPerLine, 70);
  assert.equal(desktop.pageHeight, wider.pageHeight);
  assert.ok(desktop.bodyMax > 200);
});

test('sotto i 160 px l’anteprima usa lo spazio reale e resta in proporzione A4', () => {
  const width = previewContentWidth(80, 540);
  assert.equal(width, 80);
  assert.equal(previewContentWidth(159, 540), 159);
  const narrow = previewMeasure(width);
  assert.equal(narrow.pageWidth, 80);
  assert.equal(narrow.pageHeight, Math.round(80 * (297 / 210)));
  assert.ok(narrow.pageWidth < 160);
  const desktop = previewMeasure(previewContentWidth(900, 540));
  assert.equal(desktop.pageWidth, 540);
  assert.equal(previewContentWidth(0, 540), 540);
});

test('su una viewport stretta il testo lungo viene impaginato e non perde caratteri', () => {
  const text = 'Nota di viaggio su una riga stretta. '.repeat(80);
  const wide = previewMeasure(540);
  const narrow = previewMeasure(270);
  assert.ok(narrow.pageWidth < wide.pageWidth);
  assert.ok(narrow.charsPerLine < wide.charsPerLine);
  assert.ok(narrow.bodyMax < wide.bodyMax);
  assert.equal(notesText(narrow, text), text);
  assert.equal(notesText(wide, text), text);
  const narrowPages = packPreviewBlocksIntoPages(
    [
      {
        kind: 'notes-tab',
        tabId: 'diario',
        title: 'Diario',
        nodes: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
      },
    ],
    options,
    narrow,
  );
  const widePages = packPreviewBlocksIntoPages(
    [
      {
        kind: 'notes-tab',
        tabId: 'diario',
        title: 'Diario',
        nodes: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
      },
    ],
    options,
    wide,
  );
  assert.ok(narrowPages.length > widePages.length);
});

function pageText(pages: ReturnType<typeof packPreviewBlocksIntoPages>): string[] {
  return pages.map((page) =>
    page
      .filter((block) => block.kind === 'notes-tab')
      .map((block) => block.nodes.map(plain).join(''))
      .join(''),
  );
}

function textNodes(node: DiaryNotesNode): DiaryNotesNode[] {
  if (typeof node.text === 'string') return [node];
  return node.content?.flatMap(textNodes) ?? [];
}

test('note lunghe, annidate e senza spazi conservano testo, ordine e formattazione', () => {
  const bold = 'AAAA'.repeat(80);
  const plainTail = `BBBB字é${'X'.repeat(200)}`;
  const nodes: DiaryNotesNode[] = [
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: bold, marks: [{ type: 'bold' }] }],
            },
          ],
        },
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: plainTail }] }],
        },
      ],
    },
  ];
  const narrow = previewMeasure(270);
  const pages = packPreviewBlocksIntoPages(
    [{ kind: 'notes-title' }, { kind: 'notes-tab', tabId: 'diario', title: 'Diario', nodes }],
    options,
    narrow,
  );
  const fragments = pageText(pages);
  assert.equal(fragments.join(''), `${bold}${plainTail}`);
  assert.ok(pages.length > 1);
  assert.equal(pages[0]?.[0]?.kind, 'notes-title');
  assert.equal(pages[0]?.[0]?.kind === 'notes-title' && pages[0][0].continued, undefined);
  const continuations = pages.filter(
    (page) => page[0]?.kind === 'notes-title' && page[0].continued === true,
  );
  assert.ok(continuations.length > 0);
  const rendered = pages
    .flat()
    .filter((block) => block.kind === 'notes-tab')
    .flatMap((block) => block.nodes);
  assert.ok(rendered.every((node) => node.type === 'bulletList'));
  const marked = rendered.flatMap(textNodes).filter((node) => node.text?.includes('A'));
  assert.ok(marked.length > 0);
  assert.ok(marked.every((node) => node.marks?.some((mark) => mark.type === 'bold')));
});

test('un blocco non ulteriormente suddivisibile resta intero e non condivide la pagina', () => {
  const tight: PreviewMeasure = { ...previewMeasure(540), bodyMax: 1, charsPerLine: 1 };
  const pages = packPreviewBlocksIntoPages(
    [
      {
        kind: 'notes-tab',
        tabId: 'diario',
        title: 'Diario',
        nodes: [
          { type: 'paragraph', content: [{ type: 'text', text: 'A' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'B' }] },
        ],
      },
    ],
    options,
    tight,
  );
  const fragments = pageText(pages).filter((text) => text.length > 0);
  assert.deepEqual(fragments, ['A', 'B']);
  for (const page of pages) {
    const notes = page.filter((block) => block.kind === 'notes-tab');
    assert.ok(notes.length <= 1);
    assertPageBudget(page, options, tight);
  }
});

function isTitle(block: PreviewFlowBlock): boolean {
  return (
    block.kind === 'day-title' || block.kind === 'notes-title' || block.kind === 'resources-title'
  );
}

function assertPageBudget(
  page: readonly PreviewFlowBlock[],
  opts: typeof options,
  measure: PreviewMeasure,
) {
  const sum = page.reduce(
    (total, block) => total + estimatePreviewBlockHeight(block, opts, measure),
    0,
  );
  assert.ok(page.some((block) => !isTitle(block)));
  if (sum <= measure.bodyMax) return;
  assert.equal(page.length, 1);
  const only = page[0];
  assert.ok(only);
  assert.ok(!isTitle(only));
  assert.ok(estimatePreviewBlockHeight(only, opts, measure) > measure.bodyMax);
}

function timelineItem(address: string, description: string, notes: string): PreparedItineraryItem {
  return {
    id: 'tappa-1',
    cityId: 'napoli',
    dayIndex: 0,
    timeSlotStr: '09:00',
    notes,
    poi: {
      id: 'poi-1',
      name: 'Maschio Angioino',
      description,
      address,
      category: 'monument',
    },
  };
}

test('indirizzi, descrizioni e note lunghe restano nel budget e non si duplicano', () => {
  const address = `ViaLungaSenzaSpazi字é${'N'.repeat(2400)}`;
  const description = `Descrizione del luogo. ${'D'.repeat(1800)}`;
  const note = `Nota字é${'K'.repeat(1600)}`;
  const item = timelineItem(address, description, note);
  const opts = { ...options, details: true, notes: true };
  const desktop = previewMeasure(540);
  const narrow = previewMeasure(270);
  const source: PreviewFlowBlock[] = [
    { kind: 'day-title', dayIndex: 0 },
    { kind: 'timeline-item', item },
  ];
  for (const measure of [desktop, narrow]) {
    const pages = packPreviewBlocksIntoPages(source, opts, measure);
    const pieces = pages.flat().filter((block) => block.kind === 'timeline-item');
    assert.equal(pieces.map((block) => block.item.poi.address ?? '').join(''), address);
    assert.equal(pieces.map((block) => block.item.poi.description).join(''), description);
    assert.equal(pieces.map((block) => block.item.notes ?? '').join(''), note);
    const addressParts = pieces
      .map((block) => block.item.poi.address ?? '')
      .filter((part) => part.length > 0);
    assert.equal(addressParts.join(''), address);
    if (addressParts.length > 1) {
      assert.ok(addressParts.every((part) => part !== address));
    }
    assert.ok(pages.some((page) => page[0]?.kind === 'day-title' && page[0].continued === true));
    for (const page of pages) assertPageBudget(page, opts, measure);
  }
  assert.ok(
    packPreviewBlocksIntoPages(source, opts, narrow).length >
      packPreviewBlocksIntoPages(source, opts, desktop).length,
  );
});

test('note con nodi, marks e unicode rispettano il budget A4', () => {
  const bold = `GrassettoSenzaSpazi${'A'.repeat(1800)}`;
  const italic = `Corsivo字é${'B'.repeat(1800)}`;
  const nested = `Annidato${'C'.repeat(800)}`;
  const nodes: DiaryNotesNode[] = [
    { type: 'paragraph', content: [{ type: 'text', text: bold, marks: [{ type: 'bold' }] }] },
    { type: 'paragraph', content: [{ type: 'text', text: italic, marks: [{ type: 'italic' }] }] },
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: nested }] }],
        },
      ],
    },
  ];
  const desktop = previewMeasure(540);
  const tight: PreviewMeasure = {
    ...previewMeasure(540),
    charsPerLine: 4,
    addressCharsPerLine: 4,
  };
  for (const measure of [desktop, previewMeasure(270), tight]) {
    const pages = packPreviewBlocksIntoPages(
      [{ kind: 'notes-title' }, { kind: 'notes-tab', tabId: 'diario', title: 'Diario', nodes }],
      options,
      measure,
    );
    const rendered = pages.flat().filter((block) => block.kind === 'notes-tab');
    const texts = rendered.flatMap((block) => block.nodes).flatMap(textNodes);
    assert.equal(texts.map((node) => node.text ?? '').join(''), `${bold}${italic}${nested}`);
    const boldNodes = texts.filter((node) => node.text?.startsWith('Grassetto'));
    const italicNodes = texts.filter((node) => node.text?.includes('Corsivo'));
    assert.ok(boldNodes.length > 0);
    assert.ok(italicNodes.length > 0);
    assert.ok(boldNodes.every((node) => node.marks?.some((mark) => mark.type === 'bold')));
    assert.ok(italicNodes.every((node) => node.marks?.some((mark) => mark.type === 'italic')));
    assert.ok(rendered.some((block) => block.nodes.some((node) => node.type === 'bulletList')));
    assert.ok(pages.some((page) => page[0]?.kind === 'notes-title' && page[0].continued === true));
    for (const page of pages) assertPageBudget(page, options, measure);
  }
});

function inlinePieces(node: DiaryNotesNode): DiaryNotesNode[] {
  if (typeof node.text === 'string') return [node];
  return node.content?.flatMap(inlinePieces) ?? [];
}

function assertNotesPreserved(
  pages: ReturnType<typeof packPreviewBlocksIntoPages>,
  expected: string,
  measure: PreviewMeasure,
) {
  const blocks = pages.flat().filter((block) => block.kind === 'notes-tab');
  const pieces = blocks.flatMap((block) => block.nodes).flatMap(inlinePieces);
  assert.equal(pieces.map((node) => node.text ?? '').join(''), expected);
  assert.equal(
    pages.some((page) => page.length === 0),
    false,
  );
  for (const page of pages) {
    assert.ok(page.some((block) => block.kind === 'notes-tab'));
    assertPageBudget(page, options, measure);
  }
  return pieces;
}

test('un elemento di elenco con più testi formattati si divide senza perdere i marks', () => {
  const plainA = `Alpha${'a'.repeat(900)}`;
  const bold = `Bold${'b'.repeat(900)}`;
  const plainB = `Beta${'c'.repeat(900)}`;
  const italic = `Italic字é${'d'.repeat(900)}`;
  const nodes: DiaryNotesNode[] = [
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: plainA },
                { type: 'text', text: bold, marks: [{ type: 'bold' }] },
                { type: 'text', text: plainB },
                { type: 'text', text: italic, marks: [{ type: 'italic' }] },
              ],
            },
          ],
        },
      ],
    },
  ];
  const measure = previewMeasure(540);
  const pages = packPreviewBlocksIntoPages(
    [{ kind: 'notes-tab', tabId: 'diario', title: 'Diario', nodes }],
    options,
    measure,
  );
  const pieces = assertNotesPreserved(pages, `${plainA}${bold}${plainB}${italic}`, measure);
  assert.ok(pages.length > 1);
  const boldPieces = pieces.filter(
    (node) => node.text?.includes('b') || node.text?.startsWith('Bold'),
  );
  const italicPieces = pieces.filter(
    (node) => node.text?.includes('字') || node.text?.startsWith('Italic'),
  );
  assert.ok(boldPieces.length > 0);
  assert.ok(italicPieces.length > 0);
  assert.ok(boldPieces.every((node) => node.marks?.some((mark) => mark.type === 'bold')));
  assert.ok(italicPieces.every((node) => node.marks?.some((mark) => mark.type === 'italic')));
  assert.equal(
    pieces.filter((node) => node.text === `${plainA}${bold}${plainB}${italic}`).length,
    0,
  );
});

test('più paragrafi nello stesso elemento e le liste annidate conservano la struttura', () => {
  const first = `Primo${'p'.repeat(800)}`;
  const second = `Secondo${'s'.repeat(800)}`;
  const nested = `Annidato${'n'.repeat(800)}`;
  const nodes: DiaryNotesNode[] = [
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: first }] },
            {
              type: 'paragraph',
              content: [{ type: 'text', text: second, marks: [{ type: 'bold' }] }],
            },
            {
              type: 'orderedList',
              content: [
                {
                  type: 'listItem',
                  content: [
                    {
                      type: 'paragraph',
                      content: [{ type: 'text', text: nested, marks: [{ type: 'italic' }] }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ];
  const measure = previewMeasure(270);
  const pages = packPreviewBlocksIntoPages(
    [{ kind: 'notes-tab', tabId: 'diario', title: 'Diario', nodes }],
    options,
    measure,
  );
  const pieces = assertNotesPreserved(pages, `${first}${second}${nested}`, measure);
  assert.ok(pages.length > 1);
  const rendered = pages.flat().filter((block) => block.kind === 'notes-tab');
  assert.ok(rendered.every((block) => block.nodes.every((node) => node.type === 'bulletList')));
  assert.ok(pieces.some((node) => node.marks?.some((mark) => mark.type === 'bold')));
  assert.ok(pieces.some((node) => node.marks?.some((mark) => mark.type === 'italic')));
});

test('un elenco con molte voci è più alto di un paragrafo con gli stessi caratteri', () => {
  const itemText = 'voce';
  const paragraph: DiaryNotesNode = {
    type: 'paragraph',
    content: [{ type: 'text', text: itemText.repeat(8) }],
  };
  const list: DiaryNotesNode = {
    type: 'bulletList',
    content: Array.from({ length: 8 }, () => ({
      type: 'listItem',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: itemText }] }],
    })),
  };
  const measure = previewMeasure(540);
  const paragraphHeight = estimatePreviewBlockHeight(
    { kind: 'notes-tab', tabId: 'a', title: 'A', nodes: [paragraph] },
    options,
    measure,
  );
  const listHeight = estimatePreviewBlockHeight(
    { kind: 'notes-tab', tabId: 'b', title: 'B', nodes: [list] },
    options,
    measure,
  );
  assert.equal(nodePlain(paragraph), nodePlain(list));
  assert.ok(listHeight > paragraphHeight);
});

function nodePlain(node: DiaryNotesNode): string {
  if (typeof node.text === 'string') return node.text;
  return node.content?.map(nodePlain).join('') ?? '';
}

function hasLoneSurrogate(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    const high = code >= 0xd800 && code <= 0xdbff;
    const low = code >= 0xdc00 && code <= 0xdfff;
    if (high) {
      const next = text.charCodeAt(index + 1);
      const paired = next >= 0xdc00 && next <= 0xdfff;
      if (!paired) return true;
      index += 1;
    } else if (low) {
      return true;
    }
  }
  return false;
}

test('hasLoneSurrogate distingue coppie valide, high isolati e low isolati', () => {
  const pair = '\uD83D\uDE00';
  assert.equal(hasLoneSurrogate(pair), false);
  assert.equal(hasLoneSurrogate(`prima${pair}dopo`), false);
  assert.equal(hasLoneSurrogate('\uD83D'), true);
  assert.equal(hasLoneSurrogate('coda\uD83D'), true);
  assert.equal(hasLoneSurrogate('\uDE00'), true);
  assert.equal(hasLoneSurrogate('testa\uDE00'), true);
  assert.equal(hasLoneSurrogate('\uDE00\uD83D'), true);
});

test('emoji, accenti e CJK restano interi in note, indirizzi e descrizioni', () => {
  const emoji = '😀';
  const accent = 'e\u0301';
  const note = `${'A'.repeat(24)}${emoji}${accent}${'字'.repeat(36)}${emoji}`;
  const address = `${emoji}${accent}${'N'.repeat(80)}字`;
  const description = `Via ${emoji}${'漢'.repeat(50)}${accent}`;
  const measure: PreviewMeasure = {
    ...previewMeasure(540),
    charsPerLine: 6,
    addressCharsPerLine: 6,
    bodyMax: 180,
  };
  const opts = { ...options, details: true, notes: true };
  const pages = packPreviewBlocksIntoPages(
    [
      {
        kind: 'timeline-item',
        item: timelineItem(address, description, note),
      },
      {
        kind: 'notes-tab',
        tabId: 'diario',
        title: 'Diario',
        nodes: [
          {
            type: 'paragraph',
            attrs: { level: 1 },
            content: [
              { type: 'text', text: note, marks: [{ type: 'bold' }] },
              { type: 'text', text: accent, marks: [{ type: 'italic' }] },
            ],
          },
        ],
      },
    ],
    opts,
    measure,
  );
  const stops = pages.flat().filter((block) => block.kind === 'timeline-item');
  const notes = pages.flat().filter((block) => block.kind === 'notes-tab');
  assert.equal(stops.map((block) => block.item.poi.address ?? '').join(''), address);
  assert.equal(stops.map((block) => block.item.poi.description).join(''), description);
  assert.equal(stops.map((block) => block.item.notes ?? '').join(''), note);
  const noteText = notes.flatMap((block) => block.nodes).flatMap(inlinePieces);
  assert.equal(noteText.map((node) => node.text ?? '').join(''), `${note}${accent}`);
  assert.ok(noteText.some((node) => node.marks?.some((mark) => mark.type === 'bold')));
  assert.ok(noteText.some((node) => node.marks?.some((mark) => mark.type === 'italic')));
  const paragraphs = notes
    .flatMap((block) => block.nodes)
    .filter((node) => node.type === 'paragraph');
  assert.ok(paragraphs.length > 0);
  assert.ok(paragraphs.every((node) => node.attrs?.level === 1));
  const fragments = [
    ...stops.map((block) => block.item.poi.address ?? ''),
    ...stops.map((block) => block.item.poi.description),
    ...stops.map((block) => block.item.notes ?? ''),
    ...noteText.map((node) => node.text ?? ''),
  ];
  for (const fragment of fragments) {
    assert.equal(hasLoneSurrogate(fragment), false);
    assert.equal(fragment.startsWith('\u0301'), false);
  }
  for (const page of pages) {
    assert.ok(page.length > 0);
    assert.ok(page.some((block) => !isTitle(block)));
    assertPageBudget(page, opts, measure);
  }
});

test('un testo CJK è stimato più largo di un latino con lo stesso numero di caratteri', () => {
  const measure = previewMeasure(540);
  const latin = estimatePreviewBlockHeight(
    {
      kind: 'notes-tab',
      tabId: 'a',
      title: 'A',
      nodes: [{ type: 'paragraph', content: [{ type: 'text', text: 'a'.repeat(40) }] }],
    },
    options,
    { ...measure, charsPerLine: 10 },
  );
  const cjk = estimatePreviewBlockHeight(
    {
      kind: 'notes-tab',
      tabId: 'b',
      title: 'B',
      nodes: [{ type: 'paragraph', content: [{ type: 'text', text: '字'.repeat(40) }] }],
    },
    options,
    { ...measure, charsPerLine: 10 },
  );
  assert.ok(cjk > latin);
});

test('con un budget minimo i blocchi indivisibili restano isolati e il testo non si perde', () => {
  const tight: PreviewMeasure = { ...previewMeasure(540), bodyMax: 1, charsPerLine: 1 };
  const pages = packPreviewBlocksIntoPages(
    [
      {
        kind: 'notes-tab',
        tabId: 'diario',
        title: 'Diario',
        nodes: [
          { type: 'paragraph', content: [{ type: 'text', text: 'A字' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'B' }] },
        ],
      },
    ],
    options,
    tight,
  );
  const fragments = pageText(pages).filter((text) => text.length > 0);
  assert.equal(fragments.join(''), 'A字B');
  for (const page of pages) {
    assert.ok(page.length > 0);
    const notes = page.filter((block) => block.kind === 'notes-tab');
    assert.equal(notes.length, 1);
    assertPageBudget(page, options, tight);
  }
});

function fullPlain(node: DiaryNotesNode): string {
  return `${node.text ?? ''}${node.content?.map(fullPlain).join('') ?? ''}`;
}

function walkNodes(node: DiaryNotesNode, visit: (node: DiaryNotesNode) => void) {
  visit(node);
  for (const child of node.content ?? []) walkNodes(child, visit);
}

function graphemeCount(text: string): number {
  return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text))
    .length;
}

test('un nodo con più figli si divide e un nodo senza testo resta intero', () => {
  const label = 'Etichetta';
  const bold = `Grassetto${'A'.repeat(500)}`;
  const tail = `Coda${'B'.repeat(500)}`;
  const image: DiaryNotesNode = { type: 'image', attrs: { alt: 'foto', src: 'copertina' } };
  const nodes: DiaryNotesNode[] = [
    {
      type: 'blockquote',
      attrs: { cite: 'diario' },
      text: label,
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: bold, marks: [{ type: 'bold' }] }],
        },
        image,
        { type: 'paragraph', content: [{ type: 'text', text: tail }] },
      ],
    },
  ];
  const measure: PreviewMeasure = {
    ...previewMeasure(540),
    charsPerLine: 8,
    addressCharsPerLine: 8,
    bodyMax: 220,
  };
  const pages = packPreviewBlocksIntoPages(
    [{ kind: 'notes-tab', tabId: 'diario', title: 'Diario', nodes }],
    options,
    measure,
  );
  const blocks = pages.flat().filter((block) => block.kind === 'notes-tab');
  assert.equal(
    blocks.map((block) => block.nodes.map(fullPlain).join('')).join(''),
    `${label}${bold}${tail}`,
  );
  const found: DiaryNotesNode[] = [];
  for (const block of blocks) {
    for (const node of block.nodes) walkNodes(node, (current) => found.push(current));
  }
  const images = found.filter((node) => node.type === 'image');
  assert.equal(images.length, 1);
  assert.equal(images[0]?.attrs?.alt, 'foto');
  assert.equal(images[0]?.attrs?.src, 'copertina');
  const quotes = found.filter((node) => node.type === 'blockquote');
  assert.ok(quotes.length > 1);
  assert.ok(quotes.every((node) => node.attrs?.cite === 'diario'));
  const boldNodes = found.filter(
    (node) => node.text?.includes('A') || node.text?.startsWith('Grassetto'),
  );
  assert.ok(boldNodes.length > 0);
  assert.ok(boldNodes.every((node) => node.marks?.some((mark) => mark.type === 'bold')));
  assert.equal(
    blocks.filter((block) => block.nodes.map(fullPlain).join('') === `${label}${bold}${tail}`)
      .length,
    0,
  );
  for (const page of pages) {
    assert.ok(page.length > 0);
    assert.ok(page.some((block) => block.kind === 'notes-tab'));
    assertPageBudget(page, options, measure);
  }
  for (const block of blocks) {
    const text = block.nodes.map(fullPlain).join('');
    if (graphemeCount(text) > 1) {
      assert.ok(estimatePreviewBlockHeight(block, options, measure) <= measure.bodyMax);
    }
  }
});

test('indirizzo, descrizione e note si dividono anche con un budget ridotto', () => {
  const address = `😀Via${'N'.repeat(80)}字`;
  const description = `e\u0301${'D'.repeat(80)}漢`;
  const note = `Nota😀${'K'.repeat(80)}`;
  const measure: PreviewMeasure = {
    ...previewMeasure(540),
    charsPerLine: 6,
    addressCharsPerLine: 6,
    bodyMax: 160,
  };
  const opts = { ...options, details: true, notes: true };
  const pages = packPreviewBlocksIntoPages(
    [
      { kind: 'day-title', dayIndex: 0 },
      { kind: 'timeline-item', item: timelineItem(address, description, note) },
    ],
    opts,
    measure,
  );
  const stops = pages.flat().filter((block) => block.kind === 'timeline-item');
  assert.ok(stops.length > 1);
  assert.equal(stops.map((block) => block.item.poi.address ?? '').join(''), address);
  assert.equal(stops.map((block) => block.item.poi.description).join(''), description);
  assert.equal(stops.map((block) => block.item.notes ?? '').join(''), note);
  for (const stop of stops) {
    const text = `${stop.item.poi.address ?? ''}${stop.item.poi.description}${stop.item.notes ?? ''}`;
    assert.equal(hasLoneSurrogate(text), false);
    assert.equal(text.startsWith('\u0301'), false);
    if (graphemeCount(text) > 1) {
      assert.ok(estimatePreviewBlockHeight(stop, opts, measure) <= measure.bodyMax);
    }
  }
  for (const page of pages) {
    assert.ok(page.length > 0);
    assert.ok(page.some((block) => !isTitle(block)));
    assertPageBudget(page, opts, measure);
  }
});

test('testo proprio breve o lungo resta prima dei figli, senza perdite', () => {
  const shortLabel = 'Breve';
  const longLabel = `Proprio${'P'.repeat(400)}`;
  const childA = 'FiglioA';
  const childB = 'FiglioB';
  const childC = `Nel${'N'.repeat(240)}`;
  const image: DiaryNotesNode = { type: 'image', attrs: { alt: 'mappa' } };
  const measure: PreviewMeasure = {
    ...previewMeasure(540),
    charsPerLine: 8,
    addressCharsPerLine: 8,
    bodyMax: 220,
  };
  const pack = (text: string) =>
    packPreviewBlocksIntoPages(
      [
        {
          kind: 'notes-tab',
          tabId: 'diario',
          title: 'Diario',
          nodes: [
            {
              type: 'callout',
              attrs: { id: 'n1' },
              marks: [{ type: 'italic' }],
              text,
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: childA, marks: [{ type: 'bold' }] }],
                },
                image,
                { type: 'paragraph', content: [{ type: 'text', text: childB }] },
              ],
            },
          ],
        },
      ],
      options,
      measure,
    );
  const childOnly: DiaryNotesNode = {
    type: 'callout',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: childC }] }],
  };
  const bare = estimatePreviewBlockHeight(
    { kind: 'notes-tab', tabId: 'a', title: 'A', nodes: [childOnly] },
    options,
    measure,
  );
  const labeled = estimatePreviewBlockHeight(
    {
      kind: 'notes-tab',
      tabId: 'b',
      title: 'B',
      nodes: [{ ...childOnly, text: shortLabel }],
    },
    options,
    measure,
  );
  assert.ok(labeled > bare);
  for (const owned of [shortLabel, longLabel]) {
    const pages = pack(owned);
    const blocks = pages.flat().filter((block) => block.kind === 'notes-tab');
    const combined = blocks.map((block) => block.nodes.map(fullPlain).join('')).join('');
    assert.equal(combined, `${owned}${childA}${childB}`);
    assert.equal(combined.indexOf(childA), owned.length);
    assert.equal(combined.split(owned).length, 2);
    const found: DiaryNotesNode[] = [];
    for (const block of blocks) {
      for (const node of block.nodes) walkNodes(node, (current) => found.push(current));
    }
    const callouts = found.filter((node) => node.type === 'callout');
    assert.ok(callouts.length >= 1);
    if (owned === longLabel) {
      assert.ok(callouts.length > 1);
      const ownedPieces = found.filter(
        (node) => node.text?.includes('Proprio') || node.text?.includes('P'),
      );
      assert.ok(ownedPieces.length > 1);
      assert.ok(ownedPieces.every((node) => node.text !== longLabel));
    }
    assert.ok(callouts.every((node) => node.attrs?.id === 'n1'));
    assert.ok(callouts.every((node) => node.marks?.some((mark) => mark.type === 'italic')));
    const images = found.filter((node) => node.type === 'image');
    assert.equal(images.length, 1);
    assert.equal(images[0]?.attrs?.alt, 'mappa');
    const bold = found.filter((node) => node.text === childA);
    assert.equal(bold.length, 1);
    assert.ok(bold[0]?.marks?.some((mark) => mark.type === 'bold'));
    for (const page of pages) {
      assert.ok(page.length > 0);
      assert.ok(page.some((block) => block.kind === 'notes-tab'));
      assertPageBudget(page, options, measure);
    }
    for (const block of blocks) {
      const text = block.nodes.map(fullPlain).join('');
      if (graphemeCount(text) > 1) {
        assert.ok(estimatePreviewBlockHeight(block, options, measure) <= measure.bodyMax);
      }
    }
  }
});

function resourceRow(name: string): PreviewFlowBlock {
  return {
    kind: 'resource-row',
    item: {
      id: `res-${name}`,
      cityId: 'napoli',
      dayIndex: 0,
      timeSlotStr: '00:00',
      isResource: true,
      poi: {
        id: 'poi-res',
        name,
        description: '',
        category: 'monument',
        resourceType: 'guide',
        address: 'Via Toledo',
      },
    },
  };
}

function pageSum(page: readonly PreviewFlowBlock[], measure: PreviewMeasure): number {
  return page.reduce(
    (total, block) => total + estimatePreviewBlockHeight(block, options, measure),
    0,
  );
}

test('il titolo resta con la riga risorsa se insieme stanno nel budget', () => {
  const measure = { ...previewMeasure(540), bodyMax: 90 };
  const pages = packPreviewBlocksIntoPages(
    [{ kind: 'resources-title' }, resourceRow('Guida')],
    options,
    measure,
  );
  assert.equal(pages.length, 1);
  const page = pages[0];
  assert.ok(page);
  assert.equal(page[0]?.kind, 'resources-title');
  assert.equal(page[1]?.kind, 'resource-row');
  assert.ok(pageSum(page, measure) <= measure.bodyMax);
  assertPageBudget(page, options, measure);
});

test('una riga risorsa che entra da sola non condivide la pagina con il titolo', () => {
  const measure = { ...previewMeasure(540), bodyMax: 70 };
  const row = resourceRow('Guida');
  const titleHeight = estimatePreviewBlockHeight({ kind: 'resources-title' }, options, measure);
  const rowHeight = estimatePreviewBlockHeight(row, options, measure);
  assert.ok(rowHeight <= measure.bodyMax);
  assert.ok(titleHeight + rowHeight > measure.bodyMax);
  const pages = packPreviewBlocksIntoPages(
    [{ kind: 'resources-title' }, row, resourceRow('Mappa')],
    options,
    measure,
  );
  assert.ok(pages.length >= 1);
  for (const page of pages) {
    assert.ok(page.length > 0);
    assert.ok(!page.every(isTitle));
    assertPageBudget(page, options, measure);
    assert.ok(pageSum(page, measure) <= measure.bodyMax);
    if (page.some((block) => block.kind === 'resource-row')) {
      assert.equal(
        page.some((block) => block.kind === 'resources-title'),
        false,
      );
    }
  }
  const rows = pages.flat().filter((block) => block.kind === 'resource-row');
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.item.poi.name, 'Guida');
  assert.equal(rows[1]?.item.poi.name, 'Mappa');
});

test('una riga risorsa più alta del budget resta sola, senza titolo', () => {
  const measure = { ...previewMeasure(540), bodyMax: 20 };
  const row = resourceRow('Guida');
  const rowHeight = estimatePreviewBlockHeight(row, options, measure);
  assert.ok(rowHeight > measure.bodyMax);
  const pages = packPreviewBlocksIntoPages([{ kind: 'resources-title' }, row], options, measure);
  assert.equal(pages.length, 1);
  const page = pages[0];
  assert.ok(page);
  assert.equal(page.length, 1);
  assert.equal(page[0]?.kind, 'resource-row');
  assert.equal(page[0]?.item.poi.name, 'Guida');
  assertPageBudget(page, options, measure);
});

test('il titolo di continuazione torna se entra con la riga successiva', () => {
  const measure = { ...previewMeasure(540), bodyMax: 90 };
  const pages = packPreviewBlocksIntoPages(
    [{ kind: 'resources-title' }, resourceRow('Guida'), resourceRow('Mappa')],
    options,
    measure,
  );
  assert.ok(pages.length >= 2);
  const first = pages[0];
  const second = pages[1];
  assert.ok(first && second);
  assert.equal(first[0]?.kind, 'resources-title');
  assert.equal(second[0]?.kind, 'resources-title');
  if (first[0]?.kind === 'resources-title') assert.equal(first[0].continued, undefined);
  if (second[0]?.kind === 'resources-title') assert.equal(second[0].continued, true);
  assert.equal(
    second.some((block) => block.kind === 'resource-row'),
    true,
  );
  for (const page of pages) {
    assert.ok(page.length > 0);
    assert.ok(!page.every(isTitle));
    assertPageBudget(page, options, measure);
  }
  const names = pages
    .flat()
    .filter((block) => block.kind === 'resource-row')
    .map((block) => block.item.poi.name);
  assert.deepEqual(names, ['Guida', 'Mappa']);
});
