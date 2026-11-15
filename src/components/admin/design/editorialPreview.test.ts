import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  editorialPreviewNodes,
  parseEditorialPreview,
  TYPOGRAPHY_FALLBACK_HTML,
} from './editorialPreview';

test('il documento tipografico di fallback resta titoli, paragrafo ed elenco', () => {
  assert.deepEqual(parseEditorialPreview(TYPOGRAPHY_FALLBACK_HTML), [
    { kind: 'h1', text: 'Titolo pagina' },
    { kind: 'h2', text: 'Sottotitolo sezione' },
    { kind: 'p', text: 'Testo di paragrafo per preview tipografico.' },
    { kind: 'ul', items: ['Voce elenco', 'Voce elenco'] },
  ]);
  assert.deepEqual(
    editorialPreviewNodes(undefined),
    editorialPreviewNodes(TYPOGRAPHY_FALLBACK_HTML),
  );
});

test('markup fuori dal documento editoriale è rifiutato', () => {
  assert.equal(parseEditorialPreview('<script>alert(1)</script>'), null);
  assert.equal(parseEditorialPreview('<h1 onclick="x">Titolo</h1>'), null);
  assert.equal(parseEditorialPreview('<h1>Titolo</h1><img src="x">'), null);
  assert.equal(parseEditorialPreview('<p>testo <b>grassetto</b></p>'), null);
  assert.equal(parseEditorialPreview(''), null);
  assert.deepEqual(
    editorialPreviewNodes('<script>alert(1)</script>'),
    editorialPreviewNodes(undefined),
  );
});
