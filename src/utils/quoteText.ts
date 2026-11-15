export type QuoteSegment = {
  kind: 'text' | 'emoji';
  value: string;
};

const EMOJI_GRAPHEME =
  /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u20E3|\uFE0F/u;

const EMOJI_GLUE = /^[\u200D\uFE0F\u20E3]+$/u;

/** Altezza minima del riquadro citazione, in righe della griglia diario (1.75rem). */
export const DIARY_QUOTE_MIN_ROWS = 2;

export const DIARY_QUOTE_ROW_REM = 1.75;

export function isDiaryQuoteKey(componentKey: string): boolean {
  return componentKey === 'diary_quote' || componentKey === 'diary_quote_mobile';
}

export function normalizeQuoteNewlines(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * Righe esplicite della citazione, dopo la normalizzazione degli a capo.
 * Il wrapping dipende dalla larghezza reale e va misurato dal layout:
 * questa funzione non stima larghezze che non conosce.
 * Una citazione su una sola riga resta alta almeno due righe.
 */
export function quoteBlockRows(text: string): number {
  const normalized = normalizeQuoteNewlines(text);
  const lines = normalized.length === 0 ? 1 : normalized.split('\n').length;
  return Math.max(DIARY_QUOTE_MIN_ROWS, lines);
}

/** L'ultimo selettore di variazione decide. U+FE0E chiede la presentazione testuale. */
function prefersTextPresentation(grapheme: string): boolean {
  let textPresentation = false;
  for (const char of grapheme) {
    if (char === '\uFE0E') textPresentation = true;
    else if (char === '\uFE0F') textPresentation = false;
  }
  return textPresentation;
}

function isEmojiGrapheme(grapheme: string): boolean {
  if (prefersTextPresentation(grapheme)) return false;
  return EMOJI_GRAPHEME.test(grapheme);
}

function isExtendedPictographic(char: string | undefined): boolean {
  return Boolean(char && /\p{Extended_Pictographic}/u.test(char));
}

function isRegionalIndicator(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return code >= 0x1f1e6 && code <= 0x1f1ff;
}

function isEmojiModifier(char: string | undefined): boolean {
  if (!char) return false;
  const code = char.codePointAt(0) ?? 0;
  return code >= 0x1f3fb && code <= 0x1f3ff;
}

function isVariationOrKeycap(char: string | undefined): boolean {
  return char === '\uFE0E' || char === '\uFE0F' || char === '\u20E3';
}

function isCombiningMark(char: string | undefined): boolean {
  return Boolean(char && /\p{M}/u.test(char));
}

/** Tag Unicode delle emoji (U+E0020–U+E007F), incluso il cancel tag. */
function isEmojiTag(char: string | undefined): boolean {
  if (!char) return false;
  const code = char.codePointAt(0) ?? 0;
  return code >= 0xe0020 && code <= 0xe007f;
}

function attachEmojiContinuation(
  chars: string[],
  index: number,
  grapheme: string,
): {
  grapheme: string;
  index: number;
} {
  let nextGrapheme = grapheme;
  let nextIndex = index;
  while (
    isEmojiModifier(chars[nextIndex + 1]) ||
    isVariationOrKeycap(chars[nextIndex + 1]) ||
    isCombiningMark(chars[nextIndex + 1]) ||
    isEmojiTag(chars[nextIndex + 1])
  ) {
    nextGrapheme += chars[nextIndex + 1] ?? '';
    nextIndex += 1;
  }
  return { grapheme: nextGrapheme, index: nextIndex };
}

/**
 * Grapheme senza Intl.Segmenter (Firefox < 125, dentro il target Vite firefox78).
 * Riattacca ZWJ, bandiere, keycap, toni, tag Unicode e segni combinanti. Il testo adiacente
 * viene poi riunito da pushSegment.
 */
function legacyGraphemes(text: string): string[] {
  const chars = Array.from(text);
  const graphemes: string[] = [];
  for (let index = 0; index < chars.length; index += 1) {
    let grapheme = chars[index] ?? '';
    const next = chars[index + 1];
    if (next && isRegionalIndicator(grapheme) && isRegionalIndicator(next)) {
      grapheme += next;
      index += 1;
    }
    ({ grapheme, index } = attachEmojiContinuation(chars, index, grapheme));
    while (chars[index + 1] === '\u200D') {
      const follower = chars[index + 2];
      if (isExtendedPictographic(grapheme) && isExtendedPictographic(follower)) {
        grapheme += `${chars[index + 1] ?? ''}${follower ?? ''}`;
        index += 2;
        ({ grapheme, index } = attachEmojiContinuation(chars, index, grapheme));
        continue;
      }
      grapheme += chars[index + 1] ?? '';
      index += 1;
      break;
    }
    graphemes.push(grapheme);
  }
  return graphemes;
}

function graphemeSegments(text: string): string[] {
  if (typeof Intl.Segmenter === 'function') {
    return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map(
      (part) => part.segment,
    );
  }
  return legacyGraphemes(text);
}

function pushSegment(segments: QuoteSegment[], kind: QuoteSegment['kind'], value: string): void {
  const last = segments[segments.length - 1];
  if (last && last.kind === kind) {
    last.value += value;
    return;
  }
  segments.push({ kind, value });
}

/**
 * Separa il testo dalle sequenze emoji (grapheme Unicode: ZWJ, selettori,
 * toni della pelle, bandiere, keycap) senza spezzare il contenuto.
 */
export function segmentQuoteText(text: string): QuoteSegment[] {
  const normalized = normalizeQuoteNewlines(text);
  if (normalized.length === 0) return [];

  const segments: QuoteSegment[] = [];
  for (const segment of graphemeSegments(normalized)) {
    if (segment.length === 0) continue;
    const kind = isEmojiGrapheme(segment) ? 'emoji' : 'text';
    const last = segments[segments.length - 1];
    if (kind === 'text' && last?.kind === 'emoji' && EMOJI_GLUE.test(segment)) {
      last.value += segment;
      continue;
    }
    pushSegment(segments, kind, segment);
  }
  return segments;
}
