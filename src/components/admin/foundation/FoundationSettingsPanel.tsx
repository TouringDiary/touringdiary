import {
  AlertTriangle,
  ChevronRight,
  Layers,
  Loader2,
  Monitor,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useMemo, useState } from 'react';
import { useConfig } from '@/context/ConfigContext';
import { FOUNDATION_SETTINGS_GROUPS } from '@/data/system/foundationSettingsCatalog';
import { rebuildDesignSystemCache } from '@/services/settingsService';
import type { StyleRule } from '@/types/designSystem';
import ComponentPreviewHost from '../design/ComponentPreviewHost';
import { FoundationModalLivePreview } from '../design/foundation/FoundationPreviewComponents';
import { getFoundationPreviewMeta } from '../design/foundation/foundationPreviewMeta';
import { SideEditorPanel } from '../design/SideEditorPanel';
import { saveStyleRule } from '../design/saveStyleRule';
import {
  type EditorCloseSnapshot,
  localDraftCloseNotice,
  type RetainedStyleDraft,
} from '../design/sideEditorSession';
import { isSameStyleRule, useSyncedStyleRules } from '../design/syncLocalStyleRules';

const isFoundationRule = (rule: StyleRule): boolean =>
  (rule.section?.trim() ?? '') === 'foundation';

const FoundationSettingsPanel: React.FC = () => {
  const { configs, isLoading: isConfigLoading, refreshConfig } = useConfig();

  const { originalRules, editedRules, setEditedRules } = useSyncedStyleRules(
    configs.design_system_rules,
    isFoundationRule,
  );
  const [selectedBaseKey, setSelectedBaseKey] = useState<string | null>(null);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(FOUNDATION_SETTINGS_GROUPS.map((g) => [g.id, true])),
  );

  const [isSaving, setIsSaving] = useState(false);
  const [isRebuilding, setIsRebuilding] = useState(false);
  const [rebuildError, setRebuildError] = useState<string | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [unsavedVariantNotice, setUnsavedVariantNotice] = useState<string | null>(null);
  const [saveAttempt, setSaveAttempt] = useState<{
    key: string;
    outcome: 'persisted' | 'persist-failed' | 'refresh-unconfirmed';
  } | null>(null);

  const activeRules = editedRules ?? {};

  const selectedEditorContext = useMemo(() => {
    if (!editedRules || !selectedBaseKey) return null;
    const baseKey = selectedBaseKey.endsWith('_mobile')
      ? selectedBaseKey.slice(0, -'_mobile'.length)
      : selectedBaseKey;
    return {
      baseKey,
      desktop: editedRules[baseKey] ?? null,
      mobile: editedRules[`${baseKey}_mobile`] ?? null,
    };
  }, [editedRules, selectedBaseKey]);

  const handleRuleChange = useCallback(
    (ruleKey: string, updatedRule: StyleRule) => {
      setEditedRules((prev) => (prev ? { ...prev, [ruleKey]: updatedRule } : null));
    },
    [setEditedRules],
  );

  const handleRebuildCache = useCallback(async () => {
    setIsRebuilding(true);
    setRebuildError(null);
    setConfigError(null);
    const reloadFailed = (detail?: string) => {
      const suffix = detail ? ` ${detail}` : '';
      setConfigError(
        `La cache è stata rigenerata. L'aggiornamento della configurazione non è riuscito.${suffix}`,
      );
    };
    try {
      try {
        await rebuildDesignSystemCache();
      } catch (err) {
        setRebuildError(
          err instanceof Error && err.message.trim().length > 0
            ? err.message
            : 'La rigenerazione della cache non è riuscita.',
        );
        return;
      }
      try {
        const refreshed = await refreshConfig();
        if (!refreshed) {
          reloadFailed();
          return;
        }
        setRebuildError(null);
        setConfigError(null);
      } catch (err) {
        reloadFailed(
          err instanceof Error && err.message.trim().length > 0 ? err.message : undefined,
        );
      }
    } finally {
      setIsRebuilding(false);
    }
  }, [refreshConfig]);

  const handleSaveChanges = async (
    ruleToSave: StyleRule,
    retainedLocally?: RetainedStyleDraft | null,
  ) => {
    const saveKey = ruleToSave.component_key;
    if (!originalRules || !saveKey) {
      setSaveError('La regola non può essere salvata: chiave o baseline assente.');
      return;
    }
    const closeAfterAttempt = (
      attempt: {
        key: string;
        outcome: 'persisted' | 'persist-failed' | 'refresh-unconfirmed';
      } | null,
    ) => {
      setSaveAttempt(null);
      setUnsavedVariantNotice(
        localDraftCloseNotice({
          openKey: saveKey,
          openDraft: ruleToSave,
          other: retainedLocally ?? null,
          baseline: originalRules,
          attempt,
        }),
      );
      setSelectedBaseKey(null);
    };

    if (isSameStyleRule(originalRules[saveKey], ruleToSave)) {
      setSaveError(null);
      closeAfterAttempt(null);
      return;
    }

    setIsSaving(true);
    setSaveError(null);
    setUnsavedVariantNotice(null);
    setSaveAttempt(null);
    try {
      const result = await saveStyleRule(ruleToSave, refreshConfig);
      if (result.status === 'failed') {
        console.error(result.message);
        if (result.phase === 'cache') {
          setSaveError(null);
          setConfigError(null);
          setRebuildError(result.message);
          setSaveAttempt({ key: saveKey, outcome: 'persisted' });
          return;
        }
        if (result.phase === 'refresh') {
          setSaveError(null);
          setRebuildError(null);
          setConfigError(
            result.message.replace(
              /^La regola è stata salvata\.\s*/,
              'Esito della persistenza non confermato. ',
            ),
          );
          setSaveAttempt({ key: saveKey, outcome: 'refresh-unconfirmed' });
          return;
        }
        setSaveError(result.message);
        setSaveAttempt({ key: saveKey, outcome: 'persist-failed' });
        return;
      }
      setSaveError(null);
      setRebuildError(null);
      setConfigError(null);
      closeAfterAttempt({ key: saveKey, outcome: 'persisted' });
    } finally {
      setIsSaving(false);
    }
  };

  const toggleGroup = (groupId: string) => {
    setExpandedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const foundationRuleCount = FOUNDATION_SETTINGS_GROUPS.reduce(
    (count, group) =>
      count +
      group.items.filter(
        (item) => activeRules[item.baseKey] || activeRules[`${item.baseKey}_mobile`],
      ).length,
    0,
  );

  if (isConfigLoading && !editedRules) {
    return (
      <div className="p-8 flex items-center justify-center gap-3">
        <Loader2 className="animate-spin text-slate-500" />
        <span className="text-slate-400">Caricamento Foundation...</span>
      </div>
    );
  }

  if (foundationRuleCount === 0) {
    return (
      <div style={{ paddingBottom: '80px' }}>
        <div className="p-8 text-center bg-slate-800 rounded-lg border border-yellow-500/50">
          <div className="flex items-center justify-center gap-3 text-yellow-400">
            <AlertTriangle />
            <h3 className="text-xl font-bold">Foundation non inizializzata</h3>
          </div>
          <p className="mt-2 text-slate-300">
            Nessuna regola Foundation trovata in{' '}
            <code className="text-indigo-300">design_system_rules</code>.
          </p>
          <p className="mt-1 text-sm text-slate-400">
            Le regole Foundation mancano. Rigenerare la cache non le crea: serve il seed delle
            regole.
          </p>
          {rebuildError && (
            <div
              className="mt-4 p-3 bg-red-900/50 border border-red-500/50 rounded-lg text-sm text-red-300"
              role="alert"
            >
              <strong>Errore cache:</strong> {rebuildError}
            </div>
          )}
          {configError && (
            <div
              className="mt-4 p-3 bg-red-900/50 border border-red-500/50 rounded-lg text-sm text-red-300"
              role="alert"
            >
              <strong>Errore configurazione:</strong> {configError}
            </div>
          )}
          <div className="mt-6">
            <button
              type="button"
              onClick={handleRebuildCache}
              disabled={isRebuilding}
              className="bg-indigo-600 hover:bg-indigo-500 text-white px-6 py-3 rounded-lg font-bold text-sm flex items-center gap-2 transition-all disabled:opacity-50 mx-auto"
            >
              {isRebuilding ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <RefreshCw className="w-5 h-5" />
              )}
              {isRebuilding ? 'Rigenerazione in corso...' : 'Rigenera Cache'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-20">
      {saveError && (
        <div
          className="p-3 bg-red-900/50 border border-red-500/50 rounded-lg text-sm text-red-300"
          role="alert"
        >
          <strong>Errore salvataggio:</strong> {saveError}
        </div>
      )}
      {rebuildError && (
        <div
          className="p-3 bg-red-900/50 border border-red-500/50 rounded-lg text-sm text-red-300"
          role="alert"
        >
          <strong>Errore cache:</strong> {rebuildError}
        </div>
      )}
      {configError && (
        <div
          className="p-3 bg-red-900/50 border border-red-500/50 rounded-lg text-sm text-red-300"
          role="alert"
        >
          <strong>Errore configurazione:</strong> {configError}
        </div>
      )}
      {unsavedVariantNotice && (
        <p
          className="p-3 bg-amber-950/40 border border-amber-500/40 rounded-lg text-sm text-amber-200"
          role="status"
        >
          {unsavedVariantNotice}
        </p>
      )}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-indigo-400 mb-1">
            <Layers className="w-4 h-4" />
            <span className="text-[10px] font-black uppercase tracking-[0.2em]">Design System</span>
          </div>
          <h3 className="text-lg font-bold text-white">Foundation modali</h3>
          <p className="text-sm text-slate-400 mt-1 max-w-2xl">
            Standard grafico ufficiale per modali e componenti condivisi. Le modali future
            leggeranno questi token tramite{' '}
            <code className="text-slate-300">useFoundationStyles</code>.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRebuildCache}
          disabled={isRebuilding}
          className="self-start lg:self-center bg-slate-800 hover:bg-slate-700 text-slate-200 px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-wider flex items-center gap-2 border border-slate-700 disabled:opacity-50"
        >
          {isRebuilding ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <RefreshCw className="w-4 h-4" />
          )}
          Rigenera cache
        </button>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-white">Anteprima live modale</h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Composizione dai token Foundation correnti (non salvati finché non confermi nel
              editor).
            </p>
          </div>
          <div className="flex items-center gap-2 p-1 bg-slate-800 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setPreviewDevice('desktop')}
              aria-pressed={previewDevice === 'desktop'}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-xs font-bold uppercase ${
                previewDevice === 'desktop' ? 'bg-slate-700 text-indigo-400' : 'text-slate-400'
              }`}
            >
              <Monitor className="w-4 h-4" /> Desktop
            </button>
            <button
              type="button"
              onClick={() => setPreviewDevice('mobile')}
              aria-pressed={previewDevice === 'mobile'}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-xs font-bold uppercase ${
                previewDevice === 'mobile' ? 'bg-slate-700 text-indigo-400' : 'text-slate-400'
              }`}
            >
              <Smartphone className="w-4 h-4" /> Mobile
            </button>
          </div>
        </div>
        <div className="p-4 bg-slate-950/50">
          <FoundationModalLivePreview rules={activeRules} isMobile={previewDevice === 'mobile'} />
        </div>
      </div>

      {FOUNDATION_SETTINGS_GROUPS.map((group) => (
        <section
          key={group.id}
          className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden"
        >
          <button
            type="button"
            onClick={() => toggleGroup(group.id)}
            aria-expanded={expandedGroups[group.id] === true}
            aria-controls={
              expandedGroups[group.id] === true ? `foundation-group-${group.id}` : undefined
            }
            className="flex min-h-11 w-full items-center justify-between gap-4 px-5 py-4 text-left hover:bg-slate-800/40 transition-colors"
          >
            <div>
              <h4 className="text-sm font-bold text-white">{group.label}</h4>
              <p className="text-xs text-slate-500 mt-0.5">{group.description}</p>
            </div>
            <span className="text-[10px] font-black uppercase tracking-widest text-slate-500 shrink-0">
              {group.items.length} elementi {expandedGroups[group.id] ? '▾' : '▸'}
            </span>
          </button>

          {expandedGroups[group.id] && (
            <div
              id={`foundation-group-${group.id}`}
              className="border-t border-slate-800 divide-y divide-slate-800"
            >
              {group.items.map(({ baseKey, label }) => {
                const desktop = activeRules[baseKey];
                const mobile = activeRules[`${baseKey}_mobile`] ?? null;
                if (!desktop && !mobile) return null;
                const shown = desktop ?? mobile;
                if (!shown) return null;

                const displayName = label ?? shown.element_name ?? baseKey;
                const previewMeta = getFoundationPreviewMeta(baseKey);

                return (
                  <div
                    key={baseKey}
                    className="grid grid-cols-1 xl:grid-cols-[1fr_280px_auto] gap-4 px-5 py-4 items-center hover:bg-slate-800/30"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white">{displayName}</div>
                      <code className="text-xs text-slate-400 bg-slate-800 px-2 py-0.5 rounded mt-1 inline-block">
                        {baseKey}
                      </code>
                    </div>

                    <div className="bg-slate-800 rounded-lg border border-slate-700 p-2 min-h-[64px] flex items-center justify-center overflow-hidden">
                      <ComponentPreviewHost
                        rule={shown}
                        componentKey={shown.component_key}
                        isLarge={false}
                        isMobile={!desktop}
                        meta={previewMeta}
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (baseKey !== selectedBaseKey) {
                          setUnsavedVariantNotice(null);
                          setSaveAttempt(null);
                        }
                        setSelectedBaseKey(baseKey);
                      }}
                      title={
                        desktop && mobile
                          ? 'Modifica la coppia desktop e mobile'
                          : desktop
                            ? 'Modifica la regola desktop'
                            : 'Modifica la variante mobile'
                      }
                      className="flex items-center justify-center gap-1 px-4 py-2 rounded-lg bg-indigo-600/10 text-indigo-400 hover:bg-indigo-600 hover:text-white border border-indigo-500/20 text-xs font-bold uppercase tracking-wider transition-colors shrink-0"
                    >
                      Modifica
                      <ChevronRight className="w-4 h-4" />
                    </button>

                    {mobile && (
                      <div className="xl:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-3 pl-0 md:pl-4 border-t border-slate-800/60 pt-3 md:border-0 md:pt-0">
                        <div className="text-[10px] text-slate-500 uppercase tracking-widest flex items-center gap-1">
                          <Smartphone className="w-3 h-3" />
                          {desktop
                            ? "Variante mobile modificabile nell'editor. Questa riga mostra solo l'anteprima desktop."
                            : 'Solo variante mobile. La modifica non crea una regola desktop.'}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ))}

      {selectedEditorContext && (selectedEditorContext.desktop || selectedEditorContext.mobile) ? (
        <SideEditorPanel
          baseKey={selectedEditorContext.baseKey}
          desktopRule={selectedEditorContext.desktop}
          mobileRule={selectedEditorContext.mobile}
          editedRules={editedRules}
          baselineRules={originalRules}
          isSaving={isSaving}
          saveNotice={saveError ?? configError ?? rebuildError}
          onRuleChange={handleRuleChange}
          onClose={(snapshot: EditorCloseSnapshot) => {
            if (snapshot.activeRule) handleRuleChange(snapshot.activeKey, snapshot.activeRule);
            if (snapshot.retained) {
              handleRuleChange(snapshot.retained.ruleKey, snapshot.retained.rule);
            }
            const attempt =
              saveAttempt &&
              (saveAttempt.key === snapshot.activeKey ||
                saveAttempt.key === snapshot.retained?.ruleKey)
                ? saveAttempt
                : null;
            setUnsavedVariantNotice(
              localDraftCloseNotice({
                openKey: snapshot.activeKey,
                openDraft: snapshot.activeRule,
                other: snapshot.retained,
                baseline: originalRules,
                attempt,
              }),
            );
            setSaveAttempt(null);
            setSelectedBaseKey(null);
          }}
          onSave={handleSaveChanges}
        />
      ) : null}
    </div>
  );
};

export default FoundationSettingsPanel;
