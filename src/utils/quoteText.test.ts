import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeQuoteNewlines, quoteBlockRows, segmentQuoteText } from './quoteText';

const joined = (text: string): string =>
  segmentQuoteText(text)
    .map((part) => part.value)
    .join('');

test('INVIO e righe vuote restano nel testo e alzano il riquadro', () => {
  const text = '❤️ Un luogo nel cuore...\n\n🌍...un ricordo che non muore!\n';
  assert.equal(joined(text), text);
  assert.equal(quoteBlockRows(text), 4);
  assert.equal(quoteBlockRows('una riga'), 2);
  assert.equal(quoteBlockRows('prima\nseconda'), 2);
  assert.equal(quoteBlockRows('a\r\n\r\nb'), 3);
});

test('emoji e icone sono segmenti distinti dal testo', () => {
  const parts = segmentQuoteText('1❤️ ciao 🌍 fine');
  assert.deepEqual(
    parts.map((part) => part.kind),
    ['text', 'emoji', 'text', 'emoji', 'text'],
  );
  assert.equal(parts[0]?.value, '1');
  assert.equal(parts[1]?.value, '❤️');
  assert.equal(parts[3]?.value, '🌍');
});

test('le sequenze emoji restano intere', () => {
  const family = '👨‍👩‍👧‍👦';
  const flag = '🇮🇹';
  const keycap = '1️⃣';
  const tone = '👍🏽';
  for (const sequence of [family, flag, keycap, tone]) {
    assert.deepEqual(segmentQuoteText(sequence), [{ kind: 'emoji', value: sequence }]);
  }
  const mixed = `${family} ${flag}${keycap}${tone}`;
  const parts = segmentQuoteText(mixed);
  assert.equal(joined(mixed), mixed);
  assert.deepEqual(
    parts.map((part) => part.kind),
    ['emoji', 'text', 'emoji'],
  );
  assert.equal(parts[0]?.value, family);
  assert.equal(parts[2]?.value, `${flag}${keycap}${tone}`);
});

const TAG_FLAG = '🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}';

function withoutSegmenter<T>(run: () => T): T {
  const descriptor = Object.getOwnPropertyDescriptor(Intl, 'Segmenter');
  Object.defineProperty(Intl, 'Segmenter', {
    value: undefined,
    configurable: true,
    writable: true,
  });
  try {
    return run();
  } finally {
    if (descriptor) Object.defineProperty(Intl, 'Segmenter', descriptor);
    else Reflect.deleteProperty(Intl, 'Segmenter');
  }
}

test('CRLF e CR diventano a capo anche nella segmentazione', () => {
  assert.equal(joined('a\r\nb'), 'a\nb');
  assert.equal(joined('a\rb'), 'a\nb');
  assert.deepEqual(
    segmentQuoteText('a\r\nb').map((part) => part.kind),
    ['text'],
  );
});

test('le bandiere con tag Unicode restano un solo segmento emoji', () => {
  assert.deepEqual(segmentQuoteText(TAG_FLAG), [{ kind: 'emoji', value: TAG_FLAG }]);
  assert.equal(joined(`x${TAG_FLAG}y`), `x${TAG_FLAG}y`);
});

test('senza Intl.Segmenter le sequenze e gli a capo restano interi', () => {
  withoutSegmenter(() => {
    const text = '❤️ Un luogo\n\n🌍 fine';
    assert.equal(joined(text), text);
    assert.deepEqual(segmentQuoteText('👨‍👩‍👧‍👦'), [{ kind: 'emoji', value: '👨‍👩‍👧‍👦' }]);
    assert.deepEqual(segmentQuoteText('🇮🇹'), [{ kind: 'emoji', value: '🇮🇹' }]);
    assert.deepEqual(segmentQuoteText('1️⃣'), [{ kind: 'emoji', value: '1️⃣' }]);
    assert.deepEqual(segmentQuoteText('👍🏽'), [{ kind: 'emoji', value: '👍🏽' }]);
    assert.deepEqual(segmentQuoteText(TAG_FLAG), [{ kind: 'emoji', value: TAG_FLAG }]);
    assert.equal(joined('a\r\nb'), 'a\nb');
    assert.deepEqual(segmentQuoteText('testo'), [{ kind: 'text', value: 'testo' }]);
    assert.deepEqual(segmentQuoteText('1❤️'), [
      { kind: 'text', value: '1' },
      { kind: 'emoji', value: '❤️' },
    ]);
  });
  assert.equal(typeof Intl.Segmenter, 'function');
});

const TEXT_HEART = '\u2764\uFE0E';
const EMOJI_HEART = '\u2764\uFE0F';
const LONE_INDICATOR = '\u{1F1E6}';
const DANGLING_ZWJ = '👨\u200D';
const INCOMPLETE_TAG = '🏴\u{E0067}';
const TEXT_KEYCAP = '1\uFE0E\u20E3';

test('la presentazione testuale non è emoji e quella emoji resta emoji', () => {
  assert.deepEqual(segmentQuoteText(TEXT_HEART), [{ kind: 'text', value: TEXT_HEART }]);
  assert.deepEqual(segmentQuoteText(EMOJI_HEART), [{ kind: 'emoji', value: EMOJI_HEART }]);
  assert.deepEqual(segmentQuoteText('\u263A\uFE0E'), [{ kind: 'text', value: '\u263A\uFE0E' }]);
  assert.deepEqual(segmentQuoteText('\u263A\uFE0F'), [{ kind: 'emoji', value: '\u263A\uFE0F' }]);
  const mixed = `x${TEXT_HEART}y${EMOJI_HEART}`;
  assert.equal(joined(mixed), mixed);
  assert.deepEqual(
    segmentQuoteText(mixed).map((part) => part.kind),
    ['text', 'emoji'],
  );
});

test('sequenze incomplete o malformate restano intere e ricomponibili', () => {
  for (const sample of [
    LONE_INDICATOR,
    DANGLING_ZWJ,
    INCOMPLETE_TAG,
    'e\u0301',
    '\uFE0E',
    TEXT_KEYCAP,
  ]) {
    assert.equal(joined(sample), normalizeQuoteNewlines(sample));
    assert.equal(segmentQuoteText(sample).length, 1);
  }
  assert.deepEqual(segmentQuoteText(LONE_INDICATOR), [{ kind: 'emoji', value: LONE_INDICATOR }]);
  assert.deepEqual(segmentQuoteText(DANGLING_ZWJ), [{ kind: 'emoji', value: DANGLING_ZWJ }]);
  assert.deepEqual(segmentQuoteText(INCOMPLETE_TAG), [{ kind: 'emoji', value: INCOMPLETE_TAG }]);
  assert.deepEqual(segmentQuoteText('e\u0301'), [{ kind: 'text', value: 'e\u0301' }]);
  assert.deepEqual(segmentQuoteText('\uFE0E'), [{ kind: 'text', value: '\uFE0E' }]);
  assert.deepEqual(segmentQuoteText(TEXT_KEYCAP), [{ kind: 'text', value: TEXT_KEYCAP }]);
  assert.deepEqual(segmentQuoteText('1️⃣'), [{ kind: 'emoji', value: '1️⃣' }]);
});

test('CRLF e CR accanto a caratteri Unicode restano nel testo normalizzato', () => {
  const raw = `a\r\n${TEXT_HEART}\r${EMOJI_HEART}\r\n🇮🇹`;
  const normalized = normalizeQuoteNewlines(raw);
  assert.equal(joined(raw), normalized);
  assert.deepEqual(
    segmentQuoteText(raw).map((part) => part.kind),
    ['text', 'emoji', 'text', 'emoji'],
  );
  assert.equal(
    segmentQuoteText(raw)
      .map((part) => part.value)
      .join(''),
    normalized,
  );
});

const ZWJ_SAMPLES = [
  'a\u200D\u{1F30D}',
  '\u{1F30D}\u200Da',
  '\u2764\uFE0F\u200Da',
  'a\u200Db',
  'a\u200D',
  '👨\u200D',
  '👨‍👩‍👧‍👦',
  '\u2764\uFE0E\u200Da',
];

test('lo ZWJ non assorbe un carattere che Unicode tiene separato', () => {
  const expected: Record<string, Array<'text' | 'emoji'>> = {
    'a\u200D\u{1F30D}': ['text', 'emoji'],
    '\u{1F30D}\u200Da': ['emoji', 'text'],
    '\u2764\uFE0F\u200Da': ['emoji', 'text'],
    'a\u200Db': ['text'],
    'a\u200D': ['text'],
    '👨\u200D': ['emoji'],
    '👨‍👩‍👧‍👦': ['emoji'],
    '\u2764\uFE0E\u200Da': ['text'],
  };
  for (const sample of ZWJ_SAMPLES) {
    assert.equal(joined(sample), sample);
    assert.deepEqual(
      segmentQuoteText(sample).map((part) => part.kind),
      expected[sample],
      sample,
    );
  }
});

test('nativo e fallback classificano le stesse sequenze', () => {
  const samples = [
    '👨‍👩‍👧‍👦',
    '🇮🇹',
    '1️⃣',
    '👍🏽',
    TAG_FLAG,
    'a\r\nb',
    '1❤️',
    'testo',
    TEXT_HEART,
    EMOJI_HEART,
    LONE_INDICATOR,
    DANGLING_ZWJ,
    INCOMPLETE_TAG,
    'e\u0301',
    '\uFE0E',
    TEXT_KEYCAP,
    `a\r\n${TEXT_HEART}\r🇮🇹`,
    ...ZWJ_SAMPLES,
  ];
  const native = samples.map((sample) => segmentQuoteText(sample));
  const fallback = withoutSegmenter(() => samples.map((sample) => segmentQuoteText(sample)));
  assert.deepEqual(fallback, native);
  for (const sample of samples) {
    assert.equal(joined(sample), normalizeQuoteNewlines(sample));
  }
});

test('una citazione già salvata senza emoji resta un solo segmento', () => {
  const text = 'Un viaggio di mille miglia...';
  assert.deepEqual(segmentQuoteText(text), [{ kind: 'text', value: text }]);
  assert.deepEqual(segmentQuoteText(''), []);
});
