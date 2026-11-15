import type { StyleRule } from '../../../types/designSystem';
import { isSameStyleRule } from './syncLocalStyleRules';

export type EditorDeviceView = 'mobile' | 'desktop';

export function initialEditorDeviceView(desktopRule: StyleRule | null): EditorDeviceView {
  return desktopRule ? 'desktop' : 'mobile';
}

export function editorRuleKey(baseKey: string, view: EditorDeviceView): string {
  return view === 'mobile' ? `${baseKey}_mobile` : baseKey;
}

export type RetainedStyleDraft = { ruleKey: string; rule: StyleRule };

/** La vista desktop esiste solo se è stata passata una regola desktop. */
export function canSelectEditorDevice(
  view: EditorDeviceView,
  baseKey: string,
  desktopRule: StyleRule | null,
  mobileRule: StyleRule | null,
  editedRules: Record<string, StyleRule> | null,
): boolean {
  if (view === 'desktop') return desktopRule != null;
  return Boolean(mobileRule || editedRules?.[editorRuleKey(baseKey, 'mobile')]);
}

/**
 * Persiste solo la vista attiva, e solo se la sua chiave è quella prevista.
 * La bozza dell'altra vista resta locale soltanto se anche la sua chiave coincide.
 */
export function editorSavePlan(
  baseKey: string,
  deviceView: EditorDeviceView,
  drafts: { desktop: StyleRule | null; mobile: StyleRule | null },
): { savedKey: string; ruleToSave: StyleRule; retainedLocally: RetainedStyleDraft | null } | null {
  const savedKey = editorRuleKey(baseKey, deviceView);
  const ruleToSave = drafts[deviceView];
  if (!ruleToSave || ruleToSave.component_key !== savedKey) return null;
  const otherView: EditorDeviceView = deviceView === 'desktop' ? 'mobile' : 'desktop';
  const otherKey = editorRuleKey(baseKey, otherView);
  const otherRule = drafts[otherView];
  return {
    savedKey,
    ruleToSave,
    retainedLocally:
      otherRule?.component_key === otherKey ? { ruleKey: otherKey, rule: otherRule } : null,
  };
}

/** Vera solo se esiste una baseline reale e la bozza se ne discosta. */
export function isUnsavedStyleDraft(
  draft: StyleRule | null,
  baseline: StyleRule | undefined,
): boolean {
  if (!draft || !baseline) return false;
  return !isSameStyleRule(baseline, draft);
}

export function unsavedVariantMessage(
  persistedKey: string | null,
  retained: RetainedStyleDraft,
): string {
  const pending = retained.ruleKey.endsWith('_mobile') ? 'mobile' : 'desktop';
  if (!persistedKey) {
    return `Nessuna modifica da salvare sulla variante aperta. La variante ${pending} non è stata salvata e resta in questa pagina.`;
  }
  const saved = persistedKey.endsWith('_mobile') ? 'mobile' : 'desktop';
  return `Variante ${saved} salvata. La variante ${pending} non è stata salvata e resta in questa pagina.`;
}

export type EditorCloseSnapshot = {
  activeKey: string;
  activeRule: StyleRule | null;
  retained: RetainedStyleDraft | null;
};

export type ActiveSaveOutcome = 'persisted' | 'persist-failed' | 'refresh-unconfirmed';

function variantLabel(ruleKey: string): 'mobile' | 'desktop' {
  return ruleKey.endsWith('_mobile') ? 'mobile' : 'desktop';
}

/**
 * Avviso dopo la chiusura. Non dichiara persistita una variante il cui salvataggio è fallito.
 * Un errore di refresh non conferma né smentisce la persistenza.
 */
export function localDraftCloseNotice(input: {
  openKey: string;
  openDraft: StyleRule | null;
  other: RetainedStyleDraft | null;
  baseline: Record<string, StyleRule> | null;
  attempt: { key: string; outcome: ActiveSaveOutcome } | null;
}): string | null {
  const openDirty = isUnsavedStyleDraft(input.openDraft, input.baseline?.[input.openKey]);
  const otherDirty = isUnsavedStyleDraft(
    input.other?.rule ?? null,
    input.other ? input.baseline?.[input.other.ruleKey] : undefined,
  );
  const attempt = input.attempt;
  const lines: string[] = [];

  const describe = (key: string, dirty: boolean) => {
    const label = variantLabel(key);
    if (attempt?.key === key && attempt.outcome === 'persisted') return;
    if (attempt?.key === key && attempt.outcome === 'persist-failed') {
      if (!dirty) return;
      lines.push(
        `La variante ${label} non è stata persistita in modo confermato: il salvataggio non è riuscito e da qui non si può confermare se sia già stata scritta. Le modifiche restano in questa pagina.`,
      );
      return;
    }
    if (attempt?.key === key && attempt.outcome === 'refresh-unconfirmed') {
      lines.push(
        `L'aggiornamento della configurazione della variante ${label} non è riuscito: da qui non si può confermare se sia stata persistita. Le modifiche restano in questa pagina.`,
      );
      return;
    }
    if (dirty) lines.push(`La variante ${label} ha modifiche locali non salvate.`);
  };

  if (attempt?.outcome === 'persisted') {
    const pendingKey = input.openKey === attempt.key ? input.other?.ruleKey : input.openKey;
    const pendingRule = input.openKey === attempt.key ? input.other?.rule : input.openDraft;
    if (
      pendingKey &&
      pendingRule &&
      pendingKey !== attempt.key &&
      isUnsavedStyleDraft(pendingRule, input.baseline?.[pendingKey])
    ) {
      return unsavedVariantMessage(attempt.key, { ruleKey: pendingKey, rule: pendingRule });
    }
    return null;
  }
  if (!attempt && !openDirty && otherDirty && input.other) {
    return unsavedVariantMessage(null, input.other);
  }

  describe(input.openKey, openDirty);
  if (input.other) describe(input.other.ruleKey, otherDirty);
  return lines.length > 0 ? lines.join(' ') : null;
}

const HIDDEN_DESIGN_SECTIONS = new Set([
  'foundation',
  'myworld',
  '__proto__',
  'constructor',
  'prototype',
]);

export type DesignSectionRow = {
  key: string;
  desktop: StyleRule | null;
  mobile: StyleRule | null;
  section: string;
};

function designRuleSection(rule: StyleRule): string {
  const section = rule.section?.trim() ?? '';
  return section.length > 0 ? section : 'uncategorized';
}

function visibleDesignSection(rule: StyleRule): string | null {
  const section = designRuleSection(rule);
  return HIDDEN_DESIGN_SECTIONS.has(section) ? null : section;
}

/**
 * Una coppia con sezioni diverse conta una sola riga, nella sezione desktop.
 * Il mobile resta sulla stessa riga. Un mobile senza desktop visibile resta nella propria sezione.
 */
export function designSectionRows(rules: readonly StyleRule[]): DesignSectionRow[] {
  const bases = rules.filter((rule) => !rule.component_key.endsWith('_mobile'));
  const mobiles = new Map(
    rules
      .filter((rule) => rule.component_key.endsWith('_mobile'))
      .map((rule) => [rule.component_key.slice(0, -'_mobile'.length), rule] as const),
  );
  const rows: DesignSectionRow[] = [];
  const shownWithDesktop = new Set<string>();
  for (const desktop of bases) {
    const section = visibleDesignSection(desktop);
    const mobile = mobiles.get(desktop.component_key) ?? null;
    if (!section) continue;
    shownWithDesktop.add(desktop.component_key);
    rows.push({ key: desktop.component_key, desktop, mobile, section });
  }
  for (const [key, mobile] of mobiles) {
    if (shownWithDesktop.has(key)) continue;
    const section = visibleDesignSection(mobile);
    if (!section) continue;
    rows.push({ key, desktop: null, mobile, section });
  }
  return rows;
}

export function designSectionCounts(rows: readonly DesignSectionRow[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const current = Object.hasOwn(counts, row.section) ? counts[row.section] : 0;
    counts[row.section] = current + 1;
  }
  return counts;
}

export function sortDesignSections(sections: readonly string[]): string[] {
  return [...sections].sort((a, b) => {
    if (a === 'uncategorized') return 1;
    if (b === 'uncategorized') return -1;
    return a.localeCompare(b);
  });
}
