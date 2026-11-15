import { type Dispatch, type SetStateAction, useEffect, useRef, useState } from 'react';
import type { StyleRule } from '../../../types/designSystem';

/** Campi persistiti di StyleRule. Nessun campo modificabile dall'editor va escluso. */
const STYLE_RULE_FIELDS = [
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

type MissingStyleRuleField = Exclude<keyof StyleRule, (typeof STYLE_RULE_FIELDS)[number]>;

function assertCompleteStyleRuleFields(
  _complete: MissingStyleRuleField extends never ? true : never,
): void {
  void _complete;
}

assertCompleteStyleRuleFields(true);

function isUsableRuleKey(key: string): boolean {
  return key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

/** Copia campo per campo: structuredClone non esiste su Firefox 78. */
function cloneRule(rule: StyleRule): StyleRule {
  return {
    component_key: rule.component_key,
    element_name: rule.element_name,
    section: rule.section,
    css_class: rule.css_class,
    font_family: rule.font_family,
    text_size: rule.text_size,
    font_weight: rule.font_weight,
    line_height: rule.line_height,
    text_transform: rule.text_transform,
    tracking: rule.tracking,
    color_class: rule.color_class,
    effect_class: rule.effect_class,
    preview_text: rule.preview_text,
  };
}

export function isSameStyleRule(a: StyleRule | undefined, b: StyleRule | undefined): boolean {
  if (!a || !b) return a === b;
  return STYLE_RULE_FIELDS.every((field) => a[field] === b[field]);
}

export function styleRuleMapsEqual(
  a: Record<string, StyleRule>,
  b: Record<string, StyleRule>,
): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => isSameStyleRule(a[key], b[key]));
}

export function normalizeStyleRules(
  source: Record<string, StyleRule>,
  accept: (rule: StyleRule) => boolean,
): Record<string, StyleRule> {
  const map: Record<string, StyleRule> = {};
  for (const [key, value] of Object.entries(source)) {
    if (!isUsableRuleKey(key)) continue;
    const rule = cloneRule(value);
    rule.component_key = key;
    rule.section = value.section ?? 'uncategorized';
    if (accept(rule)) map[key] = rule;
  }
  return map;
}

/**
 * Aggiorna la baseline sulla sorgente.
 * Una regola locale diversa dalla baseline precedente resta nel draft.
 * Le chiavi assenti dalla sorgente non vengono conservate.
 */
export function mergePreservingDirtyEdits(
  previousOriginal: Record<string, StyleRule> | null,
  previousEdited: Record<string, StyleRule> | null,
  nextOriginal: Record<string, StyleRule>,
): { original: Record<string, StyleRule>; edited: Record<string, StyleRule> } {
  const original: Record<string, StyleRule> = {};
  for (const [key, rule] of Object.entries(nextOriginal)) {
    if (isUsableRuleKey(key)) original[key] = cloneRule(rule);
  }
  if (!previousOriginal || !previousEdited) {
    const edited: Record<string, StyleRule> = {};
    for (const [key, rule] of Object.entries(original)) edited[key] = cloneRule(rule);
    return { original, edited };
  }
  const edited: Record<string, StyleRule> = {};
  for (const key of Object.keys(original)) {
    const previousEdit = previousEdited[key];
    const dirty = previousEdit != null && !isSameStyleRule(previousEdit, previousOriginal[key]);
    const source = dirty ? previousEdit : original[key];
    if (source) edited[key] = cloneRule(source);
  }
  return { original, edited };
}

export function useSyncedStyleRules(
  source: Record<string, StyleRule> | undefined,
  accept: (rule: StyleRule) => boolean,
): {
  originalRules: Record<string, StyleRule> | null;
  editedRules: Record<string, StyleRule> | null;
  setEditedRules: Dispatch<SetStateAction<Record<string, StyleRule> | null>>;
} {
  const [originalRules, setOriginalRules] = useState<Record<string, StyleRule> | null>(null);
  const [editedRules, setEditedRules] = useState<Record<string, StyleRule> | null>(null);
  const snapshotRef = useRef({ original: originalRules, edited: editedRules });
  snapshotRef.current = { original: originalRules, edited: editedRules };

  useEffect(() => {
    if (!source) {
      if (!snapshotRef.current.original) {
        setOriginalRules(null);
        setEditedRules(null);
      }
      return;
    }
    const nextOriginal = normalizeStyleRules(source, accept);
    const { original, edited } = snapshotRef.current;
    if (original && styleRuleMapsEqual(original, nextOriginal)) return;
    const merged = mergePreservingDirtyEdits(original, edited, nextOriginal);
    setOriginalRules(merged.original);
    setEditedRules(merged.edited);
  }, [source, accept]);

  return { originalRules, editedRules, setEditedRules };
}
