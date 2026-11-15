export type EditorialNode =
  | { kind: 'h1' | 'h2' | 'p'; text: string }
  | { kind: 'ul'; items: string[] };

/**
 * Documento di anteprima tipografica dell'editor.
 * Stesso contenuto del vecchio HTML statico: titoli, paragrafo, elenco.
 */
export const TYPOGRAPHY_FALLBACK_HTML =
  '<h1>Titolo pagina</h1><h2>Sottotitolo sezione</h2><p>Testo di paragrafo per preview tipografico.</p><ul><li>Voce elenco</li><li>Voce elenco</li></ul>';

const BLOCK = /^<(h1|h2|p)>([^<]*)<\/\1>/;
const LIST = /^<ul>\s*((?:<li>[^<]*<\/li>\s*)+)<\/ul>/;
const ITEM = /<li>([^<]*)<\/li>/g;

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00A0',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  laquo: '«',
  raquo: '»',
  middot: '·',
  copy: '©',
  reg: '®',
  trade: '™',
  euro: '€',
  eacute: 'é',
  egrave: 'è',
  agrave: 'à',
  ograve: 'ò',
  ugrave: 'ù',
  igrave: 'ì',
};

function decodeCodePoint(code: number, raw: string): string {
  if (!Number.isInteger(code) || code <= 0 || code > 0x10ffff) return raw;
  if (code >= 0xd800 && code <= 0xdfff) return raw;
  return String.fromCodePoint(code);
}

/** Decodifica il testo già estratto. Non interpreta tag. */
function decodeEditorialText(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      return decodeCodePoint(Number.parseInt(body.slice(2), 16), full);
    }
    if (body.startsWith('#')) {
      return decodeCodePoint(Number.parseInt(body.slice(1), 10), full);
    }
    return NAMED_ENTITIES[body] ?? full;
  });
}

/**
 * Accetta solo h1, h2, p e ul/li, senza attributi e senza markup nel testo.
 * Gli spazi fra i blocchi non diventano nodi. Qualsiasi altro frammento è rifiutato.
 */
export function parseEditorialPreview(html: string): EditorialNode[] | null {
  const nodes: EditorialNode[] = [];
  let rest = html;

  while (rest.length > 0) {
    rest = rest.trimStart();
    if (rest.length === 0) break;

    const block = BLOCK.exec(rest);
    if (block?.[1] === 'h1' || block?.[1] === 'h2' || block?.[1] === 'p') {
      nodes.push({ kind: block[1], text: decodeEditorialText(block[2] ?? '') });
      rest = rest.slice(block[0].length);
      continue;
    }

    const list = LIST.exec(rest);
    if (list?.[1]) {
      const items = [...list[1].matchAll(ITEM)].map((match) => decodeEditorialText(match[1] ?? ''));
      if (items.length === 0) return null;
      nodes.push({ kind: 'ul', items });
      rest = rest.slice(list[0].length);
      continue;
    }

    return null;
  }

  return nodes.length > 0 ? nodes : null;
}

function requireFallbackNodes(): EditorialNode[] {
  const nodes = parseEditorialPreview(TYPOGRAPHY_FALLBACK_HTML);
  if (!nodes) {
    throw new Error('Anteprima tipografica: il documento di fallback non è valido.');
  }
  return nodes;
}

const FALLBACK_NODES = requireFallbackNodes();

function copyEditorialNodes(nodes: readonly EditorialNode[]): EditorialNode[] {
  return nodes.map((node) =>
    node.kind === 'ul'
      ? { kind: 'ul', items: [...node.items] }
      : { kind: node.kind, text: node.text },
  );
}

export function editorialPreviewNodes(html: string | undefined): EditorialNode[] {
  if (html == null || html.length === 0) return copyEditorialNodes(FALLBACK_NODES);
  return parseEditorialPreview(html) ?? copyEditorialNodes(FALLBACK_NODES);
}
