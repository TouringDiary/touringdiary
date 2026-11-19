import type { DiaryNotesNode } from '@/types/models/DiaryNotes';

function signatureValue(node: DiaryNotesNode): {
  type: string;
  text: string | null;
  attrs: DiaryNotesNode['attrs'] | null;
  marks: DiaryNotesNode['marks'] | null;
  content: ReturnType<typeof signatureValue>[] | null;
} {
  return {
    type: node.type,
    text: node.text ?? null,
    attrs: node.attrs ?? null,
    marks: node.marks ?? null,
    content: node.content?.map(signatureValue) ?? null,
  };
}

function nodeSignature(node: DiaryNotesNode): string {
  return JSON.stringify(signatureValue(node));
}

function isOccurrenceIndex(
  node: DiaryNotesNode,
  siblings: readonly DiaryNotesNode[],
  index: number,
): boolean {
  return (
    Number.isInteger(index) && index >= 0 && index < siblings.length && siblings[index] === node
  );
}

/**
 * Chiave stabile tra fratelli. I nodi Tiptap non hanno un id: si distingue il contenuto,
 * poi l'occorrenza precedente allo stesso indice. L'indice è obbligatorio perché lo stesso
 * oggetto può comparire più volte e l'identità da sola non sa quale copia sta chiedendo la chiave.
 */
export function diaryNotesNodeKey(
  node: DiaryNotesNode,
  siblings: readonly DiaryNotesNode[],
  index: number,
): string {
  if (!isOccurrenceIndex(node, siblings, index)) {
    throw new RangeError('Indice delle note non corrispondente al nodo.');
  }
  const signature = nodeSignature(node);
  let occurrence = 0;
  for (let position = 0; position < index; position += 1) {
    const sibling = siblings[position];
    if (sibling && nodeSignature(sibling) === signature) occurrence += 1;
  }
  return occurrence === 0 ? signature : `${signature}#${occurrence}`;
}
