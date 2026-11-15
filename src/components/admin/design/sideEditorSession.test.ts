import assert from 'node:assert/strict';
import test from 'node:test';
import type { StyleRule } from '../../../types/designSystem';
import {
  canSelectEditorDevice,
  designSectionCounts,
  designSectionRows,
  editorSavePlan,
  initialEditorDeviceView,
  isUnsavedStyleDraft,
  localDraftCloseNotice,
  unsavedVariantMessage,
} from './sideEditorSession';

function rule(componentKey: string): StyleRule {
  return { component_key: componentKey, element_name: componentKey };
}

const baseKey = 'diary_quote';
const desktop = rule(baseKey);
const mobile = rule(`${baseKey}_mobile`);

test('la coppia parte dal desktop e può usare entrambe le viste', () => {
  assert.equal(initialEditorDeviceView(desktop), 'desktop');
  assert.equal(canSelectEditorDevice('desktop', baseKey, desktop, mobile, null), true);
  assert.equal(canSelectEditorDevice('mobile', baseKey, desktop, mobile, null), true);
});

test('la regola solo mobile apre il mobile e non abilita il desktop', () => {
  assert.equal(initialEditorDeviceView(null), 'mobile');
  assert.equal(canSelectEditorDevice('desktop', baseKey, null, mobile, null), false);
  assert.equal(canSelectEditorDevice('mobile', baseKey, null, mobile, null), true);
  assert.equal(
    canSelectEditorDevice('desktop', baseKey, null, mobile, { [baseKey]: desktop }),
    false,
  );
});

test('il salvataggio solo mobile aggiorna esclusivamente la chiave mobile', () => {
  const plan = editorSavePlan(baseKey, 'mobile', { desktop: null, mobile });
  assert.ok(plan);
  assert.equal(plan.savedKey, `${baseKey}_mobile`);
  assert.equal(plan.ruleToSave.component_key, `${baseKey}_mobile`);
  assert.equal(plan.retainedLocally, null);
});

test('la coppia persiste solo la vista attiva e trattiene l’altra in locale', () => {
  const fromDesktop = editorSavePlan(baseKey, 'desktop', { desktop, mobile });
  assert.ok(fromDesktop);
  assert.equal(fromDesktop.savedKey, baseKey);
  assert.equal(fromDesktop.ruleToSave, desktop);
  assert.deepEqual(fromDesktop.retainedLocally, {
    ruleKey: `${baseKey}_mobile`,
    rule: mobile,
  });
  assert.notEqual(fromDesktop.retainedLocally?.ruleKey, fromDesktop.savedKey);

  const fromMobile = editorSavePlan(baseKey, 'mobile', { desktop, mobile });
  assert.ok(fromMobile);
  assert.equal(fromMobile.savedKey, `${baseKey}_mobile`);
  assert.equal(fromMobile.ruleToSave, mobile);
  assert.deepEqual(fromMobile.retainedLocally, { ruleKey: baseKey, rule: desktop });
  assert.notEqual(fromMobile.retainedLocally?.ruleKey, fromMobile.savedKey);
});

test('senza bozza della vista attiva non c’è nulla da salvare', () => {
  assert.equal(editorSavePlan(baseKey, 'desktop', { desktop: null, mobile: null }), null);
  assert.equal(editorSavePlan(baseKey, 'mobile', { desktop: null, mobile: null }), null);
});

test('una chiave diversa da quella della vista non viene salvata', () => {
  const mismatched = rule('altra-chiave');
  assert.equal(editorSavePlan(baseKey, 'desktop', { desktop: mismatched, mobile: null }), null);

  const badMobile = rule('mobile-inesatto');
  const plan = editorSavePlan(baseKey, 'desktop', { desktop, mobile: badMobile });
  assert.ok(plan);
  assert.equal(plan.savedKey, baseKey);
  assert.equal(plan.ruleToSave.component_key, baseKey);
  assert.equal(plan.retainedLocally, null);
});

test('la variante invariata non risulta da salvare e quella modificata sì', () => {
  assert.equal(isUnsavedStyleDraft(mobile, mobile), false);
  assert.equal(isUnsavedStyleDraft(mobile, undefined), false);
  assert.equal(isUnsavedStyleDraft(null, mobile), false);
  const edited = { ...mobile, css_class: 'text-lg' };
  assert.equal(isUnsavedStyleDraft(edited, mobile), true);
  assert.match(
    unsavedVariantMessage(baseKey, { ruleKey: `${baseKey}_mobile`, rule: edited }),
    /mobile/,
  );
  assert.doesNotMatch(
    unsavedVariantMessage(baseKey, { ruleKey: `${baseKey}_mobile`, rule: edited }),
    /salvata\. La variante mobile è stata salvata/,
  );
  assert.match(
    unsavedVariantMessage(null, { ruleKey: baseKey, rule: desktop }),
    /non è stata salvata/,
  );
});

test('dopo un salvataggio fallito la chiusura non dichiara persistita la variante attiva', () => {
  const edited = { ...desktop, css_class: 'p-4' };
  const notice = localDraftCloseNotice({
    openKey: baseKey,
    openDraft: edited,
    other: null,
    baseline: { [baseKey]: desktop },
    attempt: { key: baseKey, outcome: 'persist-failed' },
  });
  assert.match(notice ?? '', /desktop non è stata persistita/);
  assert.doesNotMatch(notice ?? '', /Variante (desktop|mobile) salvata/);
  assert.doesNotMatch(notice ?? '', /è stata salvata/);
});

test('la variante alternativa modificata resta locale e quella invariata no', () => {
  const edited = { ...mobile, css_class: 'text-lg' };
  const onlyOther = localDraftCloseNotice({
    openKey: baseKey,
    openDraft: desktop,
    other: { ruleKey: `${baseKey}_mobile`, rule: edited },
    baseline: { [baseKey]: desktop, [`${baseKey}_mobile`]: mobile },
    attempt: null,
  });
  assert.match(onlyOther ?? '', /Nessuna modifica da salvare sulla variante aperta/);
  assert.match(onlyOther ?? '', /mobile non è stata salvata/);

  const unchanged = localDraftCloseNotice({
    openKey: baseKey,
    openDraft: desktop,
    other: { ruleKey: `${baseKey}_mobile`, rule: mobile },
    baseline: { [baseKey]: desktop, [`${baseKey}_mobile`]: mobile },
    attempt: null,
  });
  assert.equal(unchanged, null);
});

test('se entrambe sono modificate e il salvataggio fallisce nessuna risulta persistita', () => {
  const notice = localDraftCloseNotice({
    openKey: baseKey,
    openDraft: { ...desktop, css_class: 'p-2' },
    other: { ruleKey: `${baseKey}_mobile`, rule: { ...mobile, css_class: 'p-3' } },
    baseline: { [baseKey]: desktop, [`${baseKey}_mobile`]: mobile },
    attempt: { key: baseKey, outcome: 'persist-failed' },
  });
  assert.match(notice ?? '', /desktop non è stata persistita/);
  assert.match(notice ?? '', /mobile ha modifiche locali non salvate/);
  assert.doesNotMatch(notice ?? '', /Variante (desktop|mobile) salvata/);
  assert.doesNotMatch(notice ?? '', /è stata salvata/);
});

test('un errore di refresh non conferma la persistenza della variante attiva', () => {
  const notice = localDraftCloseNotice({
    openKey: baseKey,
    openDraft: { ...desktop, css_class: 'p-2' },
    other: { ruleKey: `${baseKey}_mobile`, rule: { ...mobile, css_class: 'p-3' } },
    baseline: { [baseKey]: desktop, [`${baseKey}_mobile`]: mobile },
    attempt: { key: baseKey, outcome: 'refresh-unconfirmed' },
  });
  assert.match(notice ?? '', /non si può confermare se sia stata persistita/);
  assert.match(notice ?? '', /mobile ha modifiche locali non salvate/);
  assert.doesNotMatch(notice ?? '', /Variante (desktop|mobile) salvata/);
  assert.doesNotMatch(notice ?? '', /è stata salvata/);
  assert.doesNotMatch(notice ?? '', /desktop non è stata persistita/);
});

test('la variante persistita resta distinta da quella solo locale', () => {
  const saved = localDraftCloseNotice({
    openKey: baseKey,
    openDraft: { ...desktop, css_class: 'p-2' },
    other: { ruleKey: `${baseKey}_mobile`, rule: { ...mobile, css_class: 'p-3' } },
    baseline: { [baseKey]: desktop, [`${baseKey}_mobile`]: mobile },
    attempt: { key: baseKey, outcome: 'persisted' },
  });
  assert.match(saved ?? '', /Variante desktop salvata/);
  assert.match(saved ?? '', /mobile non è stata salvata/);

  const onlySaved = localDraftCloseNotice({
    openKey: baseKey,
    openDraft: { ...desktop, css_class: 'p-2' },
    other: { ruleKey: `${baseKey}_mobile`, rule: mobile },
    baseline: { [baseKey]: desktop, [`${baseKey}_mobile`]: mobile },
    attempt: { key: baseKey, outcome: 'persisted' },
  });
  assert.equal(onlySaved, null);
});

test('i conteggi ignorano le proprietà ereditate da Object.prototype', () => {
  const rows = designSectionRows([
    { component_key: 'a', section: 'toString', element_name: 'A' },
    { component_key: 'b', section: 'toString', element_name: 'B' },
    { component_key: 'c', section: 'valueOf', element_name: 'C' },
    { component_key: 'd', section: 'tipo', element_name: 'D' },
  ]);
  const counts = designSectionCounts(rows);
  assert.equal(counts.toString, 2);
  assert.equal(counts.valueOf, 1);
  assert.equal(counts.tipo, 1);
  assert.equal(typeof counts.toString, 'number');
  assert.equal(typeof counts.valueOf, 'number');
  assert.deepEqual(Object.keys(counts).sort(), ['tipo', 'toString', 'valueOf']);
});

test('desktop e mobile in sezioni diverse contano una sola riga', () => {
  const rows = designSectionRows([
    { component_key: 'title', section: 'tipo', element_name: 'Titolo' },
    { component_key: 'title_mobile', section: 'layout', element_name: 'Titolo mobile' },
    { component_key: 'solo_mobile', section: 'layout', element_name: 'Solo mobile' },
    { component_key: 'fond', section: 'foundation', element_name: 'Nascosta' },
  ]);
  const counts = designSectionCounts(rows);
  assert.equal(counts.tipo, 1);
  assert.equal(counts.layout, 1);
  assert.equal(counts.foundation, undefined);
  assert.equal(rows.filter((row) => row.key === 'title').length, 1);
  assert.equal(rows.find((row) => row.key === 'title')?.mobile?.component_key, 'title_mobile');
  assert.equal(rows.find((row) => row.key === 'title')?.section, 'tipo');
  assert.equal(rows.find((row) => row.mobile?.component_key === 'solo_mobile')?.section, 'layout');
  assert.equal(
    rows.some((row) => row.desktop === null && row.mobile?.component_key === 'title_mobile'),
    false,
  );
});
