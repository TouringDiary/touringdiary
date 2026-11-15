import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StyleRule } from '../../../types/designSystem';
import {
  isSameStyleRule,
  mergePreservingDirtyEdits,
  normalizeStyleRules,
  styleRuleMapsEqual,
} from './syncLocalStyleRules';

const rule = (key: string, section: string, preview: string): StyleRule => ({
  component_key: key,
  section,
  preview_text: preview,
  css_class: 'p-2',
});

test('una configurazione estranea non azzera le modifiche locali', () => {
  const original = {
    diary_quote: rule('diary_quote', 'diary', 'originale'),
    diary_quote_mobile: rule('diary_quote_mobile', 'diary', 'mobile'),
  };
  const edited = {
    ...original,
    diary_quote: rule('diary_quote', 'diary', 'bozza desktop'),
  };
  const sameSource = normalizeStyleRules(
    {
      diary_quote: { ...original.diary_quote, component_key: 'altro' },
      diary_quote_mobile: original.diary_quote_mobile,
    },
    () => true,
  );
  assert.equal(styleRuleMapsEqual(original, sameSource), true);
  const merged = mergePreservingDirtyEdits(original, edited, sameSource);
  assert.equal(merged.edited.diary_quote?.preview_text, 'bozza desktop');
  assert.equal(merged.edited.diary_quote_mobile?.preview_text, 'mobile');
  assert.equal(merged.original.diary_quote?.preview_text, 'originale');
});

test('la sorgente aggiornata sostituisce solo le regole non modificate', () => {
  const original = {
    diary_quote: rule('diary_quote', 'diary', 'originale'),
    diary_title: rule('diary_title', 'diary', 'titolo'),
  };
  const edited = {
    diary_quote: rule('diary_quote', 'diary', 'bozza'),
    diary_title: original.diary_title,
  };
  const next = {
    diary_quote: rule('diary_quote', 'diary', 'server'),
    diary_title: rule('diary_title', 'diary', 'titolo nuovo'),
  };
  const merged = mergePreservingDirtyEdits(original, edited, next);
  assert.equal(merged.edited.diary_quote?.preview_text, 'bozza');
  assert.equal(merged.edited.diary_title?.preview_text, 'titolo nuovo');
  assert.equal(merged.original.diary_quote?.preview_text, 'server');
});

test('una regola tolta dalla sorgente non resta nel draft', () => {
  const original = {
    diary_quote: rule('diary_quote', 'diary', 'originale'),
    old_rule: rule('old_rule', 'diary', 'vecchia'),
  };
  const edited = {
    ...original,
    old_rule: rule('old_rule', 'diary', 'bozza vecchia'),
  };
  const next = { diary_quote: rule('diary_quote', 'diary', 'originale') };
  const merged = mergePreservingDirtyEdits(original, edited, next);
  assert.equal('old_rule' in merged.edited, false);
  assert.equal('old_rule' in merged.original, false);
});

const EDITABLE_FIELDS = [
  'component_key',
  'element_name',
  'section',
  'css_class',
  'font_family',
  'text_size',
  'font_weight',
  'line_height',
  'text_transform',
  'tracking',
  'color_class',
  'effect_class',
  'preview_text',
] as const satisfies readonly (keyof StyleRule)[];

test('ogni campo modificabile rende diverse due regole', () => {
  const base = rule('chiave', 'diary', 'testo');
  for (const field of EDITABLE_FIELDS) {
    const changed: StyleRule = { ...base, [field]: 'valore-diverso' };
    assert.equal(isSameStyleRule(base, changed), false, field);
  }
  assert.equal(isSameStyleRule(base, { ...base }), true);
});

test('il filtro myworld tiene solo le regole della sezione', () => {
  const myWorld = normalizeStyleRules(
    {
      myworld_card: rule('myworld_card', 'myworld', 'ok'),
      foundation_btn_primary: rule('foundation_btn_primary', 'foundation', 'no'),
    },
    (entry) => entry.section === 'myworld',
  );
  assert.deepEqual(Object.keys(myWorld), ['myworld_card']);
});

test('una chiave riservata non entra nella mappa', () => {
  const map = normalizeStyleRules({ constructor: rule('constructor', 'diary', 'x') }, () => true);
  assert.equal(Object.hasOwn(map, 'constructor'), false);
});

test('il filtro foundation e myworld resta sul confronto completo dei campi', () => {
  const foundation = normalizeStyleRules(
    {
      foundation_btn_primary: rule('foundation_btn_primary', 'foundation', 'ok'),
      diary_quote: rule('diary_quote', 'diary', 'no'),
    },
    (entry) => entry.section === 'foundation',
  );
  assert.deepEqual(Object.keys(foundation), ['foundation_btn_primary']);
  const changed = { ...foundation.foundation_btn_primary, css_class: 'p-4' };
  assert.equal(isSameStyleRule(foundation.foundation_btn_primary, changed), false);
  assert.equal(
    isSameStyleRule(foundation.foundation_btn_primary, { ...changed, css_class: 'p-2' }),
    true,
  );
});
