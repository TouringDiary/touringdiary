import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DiaryNotesNode } from '@/types/models/DiaryNotes';
import { diaryNotesNodeKey } from './diaryNotesNodeKey';

function textNode(text: string): DiaryNotesNode {
  return { type: 'text', text };
}

function paragraph(text: string): DiaryNotesNode {
  return { type: 'paragraph', content: [textNode(text)] };
}

function requireNode(node: DiaryNotesNode | undefined, label: string): DiaryNotesNode {
  if (!node) throw new Error(label);
  return node;
}

test('due paragrafi con contenuti differenti hanno chiavi diverse e stabili se riordinati', () => {
  const alpha = paragraph('alfa');
  const beta = paragraph('beta');
  const forward = [alpha, beta];
  const backward = [beta, alpha];
  const alphaKey = diaryNotesNodeKey(alpha, forward, 0);
  const betaKey = diaryNotesNodeKey(beta, forward, 1);
  assert.notEqual(alphaKey, betaKey);
  assert.equal(diaryNotesNodeKey(alpha, backward, 1), alphaKey);
  assert.equal(diaryNotesNodeKey(beta, backward, 0), betaKey);
  assert.equal(diaryNotesNodeKey(alpha, forward, 0), alphaKey);
});

test('nodi distinti con contenuto identico ricevono occorrenze diverse', () => {
  const first = paragraph('ciao');
  const second = paragraph('ciao');
  const siblings = [first, second];
  const firstKey = diaryNotesNodeKey(first, siblings, 0);
  const secondKey = diaryNotesNodeKey(second, siblings, 1);
  assert.notEqual(firstKey, secondKey);
  assert.equal(diaryNotesNodeKey(first, siblings, 0), firstKey);
  assert.equal(diaryNotesNodeKey(second, siblings, 1), secondKey);
});

test('lo stesso oggetto ripetuto resta univoco e stabile', () => {
  const shared = textNode('ciao');
  const siblings = [shared, textNode('altro'), shared];
  const first = diaryNotesNodeKey(shared, siblings, 0);
  const second = diaryNotesNodeKey(shared, siblings, 2);
  assert.notEqual(first, second);
  assert.equal(diaryNotesNodeKey(shared, siblings, 0), first);
  assert.equal(diaryNotesNodeKey(shared, siblings, 2), second);
});

test('un indice valido produce la chiave del nodo in quella posizione', () => {
  const siblings = [textNode('uno'), textNode('due')];
  const first = requireNode(siblings[0], 'primo nodo');
  const second = requireNode(siblings[1], 'secondo nodo');
  const firstKey = diaryNotesNodeKey(first, siblings, 0);
  const secondKey = diaryNotesNodeKey(second, siblings, 1);
  assert.notEqual(firstKey, secondKey);
  assert.match(firstKey, /uno/);
  assert.match(secondKey, /due/);
  assert.equal(diaryNotesNodeKey(second, siblings, 1), secondKey);
  assert.equal(secondKey.includes('#'), false);
});

test('lo stesso testo con attributi differenti produce firme differenti', () => {
  const plain = paragraph('stesso');
  const marked: DiaryNotesNode = {
    type: 'paragraph',
    attrs: { checked: true },
    content: [textNode('stesso')],
  };
  const siblings = [plain, marked];
  assert.notEqual(diaryNotesNodeKey(plain, siblings, 0), diaryNotesNodeKey(marked, siblings, 1));
});

test('lo stesso testo con marks differenti produce firme differenti', () => {
  const plain = textNode('stesso');
  const bold: DiaryNotesNode = { type: 'text', text: 'stesso', marks: [{ type: 'bold' }] };
  const siblings = [plain, bold];
  assert.notEqual(diaryNotesNodeKey(plain, siblings, 0), diaryNotesNodeKey(bold, siblings, 1));
});

test('contenuti annidati differenti producono firme differenti', () => {
  const flat = paragraph('alfa');
  const nested: DiaryNotesNode = {
    type: 'bulletList',
    content: [
      {
        type: 'listItem',
        content: [paragraph('alfa'), paragraph('beta')],
      },
    ],
  };
  const siblings = [flat, nested];
  assert.notEqual(diaryNotesNodeKey(flat, siblings, 0), diaryNotesNodeKey(nested, siblings, 1));
});

test('nodi con contenuti differenti restano stabili se riordinati', () => {
  const withAttr: DiaryNotesNode = {
    type: 'paragraph',
    attrs: { level: 2 },
    content: [textNode('alfa')],
  };
  const withMark: DiaryNotesNode = {
    type: 'paragraph',
    content: [{ type: 'text', text: 'alfa', marks: [{ type: 'italic' }] }],
  };
  const nested: DiaryNotesNode = {
    type: 'bulletList',
    content: [{ type: 'listItem', content: [paragraph('beta')] }],
  };
  const forward = [withAttr, withMark, nested];
  const backward = [nested, withMark, withAttr];
  assert.equal(diaryNotesNodeKey(withAttr, backward, 2), diaryNotesNodeKey(withAttr, forward, 0));
  assert.equal(diaryNotesNodeKey(withMark, backward, 1), diaryNotesNodeKey(withMark, forward, 1));
  assert.equal(diaryNotesNodeKey(nested, backward, 0), diaryNotesNodeKey(nested, forward, 2));
});

test('nodi distinti ma identici, anche annidati, ricevono occorrenze differenti', () => {
  const first: DiaryNotesNode = {
    type: 'bulletList',
    content: [{ type: 'listItem', content: [paragraph('uguale')] }],
  };
  const second: DiaryNotesNode = {
    type: 'bulletList',
    content: [{ type: 'listItem', content: [paragraph('uguale')] }],
  };
  const siblings = [first, second];
  const firstKey = diaryNotesNodeKey(first, siblings, 0);
  const secondKey = diaryNotesNodeKey(second, siblings, 1);
  assert.notEqual(firstKey, secondKey);
  assert.equal(diaryNotesNodeKey(first, siblings, 0), firstKey);
  assert.equal(diaryNotesNodeKey(second, siblings, 1), secondKey);
});

test('un indice non valido o non corrispondente al nodo viene rifiutato', () => {
  const shared = textNode('ciao');
  const siblings = [shared, textNode('altro'), shared];
  assert.throws(() => diaryNotesNodeKey(shared, siblings, -1), RangeError);
  assert.throws(() => diaryNotesNodeKey(shared, siblings, 0.5), RangeError);
  assert.throws(() => diaryNotesNodeKey(shared, siblings, siblings.length), RangeError);
  assert.throws(() => diaryNotesNodeKey(shared, siblings, 1), RangeError);
});
