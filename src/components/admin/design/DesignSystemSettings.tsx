import {
  AlertTriangle,
  ChevronRight,
  Loader2,
  Monitor,
  RefreshCw,
  Smartphone,
  Wand2,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useConfig } from '@/context/ConfigContext';
import { rebuildDesignSystemCache } from '../../../services/settingsService';
import type { StyleRule } from '../../../types/designSystem';
import ComponentPreviewHost from './ComponentPreviewHost';
import { SideEditorPanel } from './SideEditorPanel';
import { saveStyleRule } from './saveStyleRule';
import {
  designSectionCounts,
  designSectionRows,
  type EditorCloseSnapshot,
  localDraftCloseNotice,
  type RetainedStyleDraft,
  sortDesignSections,
} from './sideEditorSession';
import { isSameStyleRule, useSyncedStyleRules } from './syncLocalStyleRules';

const DesignSystemSettings: React.FC = () => {
  const { configs, isLoading: isConfigLoading, refreshConfig } = useConfig();

  const { originalRules, editedRules, setEditedRules } = useSyncedStyleRules(
    configs.design_system_rules,
    () => true,
  );
  const [selectedBaseKey, setSelectedBaseKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('');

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

  const designRows = useMemo(
    () => (editedRules ? designSectionRows(Object.values(editedRules)) : []),
    [editedRules],
  );
  const sectionCounts = useMemo(() => designSectionCounts(designRows), [designRows]);
  const TABS = useMemo(() => sortDesignSections(Object.keys(sectionCounts)), [sectionCounts]);

  // ── Tab effettivamente attiva: preferenza utente se valida, altrimenti prima tab.
  // Derivazione pura — disponibile immediatamente nel render corrente,
  // prima che l'effect di sync abbia avuto modo di girare.
  const currentTab = TABS.length > 0 ? (TABS.includes(activeTab) ? activeTab : TABS[0]) : '';

  // ── Sincronizza activeTab state quando il valore corrente non è più valido.
  // Scatta solo se TABS o activeTab cambiano; se activeTab è già in TABS è no-op.
  // Nessun render loop: setActiveTab(TABS[0]) → activeTab === TABS[0] → TABS.includes = true → no-op.
  useEffect(() => {
    if (TABS.length > 0 && !TABS.includes(activeTab)) {
      setActiveTab(TABS[0]);
    }
  }, [TABS, activeTab]);

  // ── Righe visibili per la tab corrente.
  const groupedRules = useMemo(
    () => (currentTab ? designRows.filter((row) => row.section === currentTab) : []),
    [designRows, currentTab],
  );

  const selectedEditorContext = useMemo(() => {
    if (!editedRules || !selectedBaseKey) return null;
    return {
      baseKey: selectedBaseKey,
      desktop: editedRules[selectedBaseKey] ?? null,
      mobile: editedRules[`${selectedBaseKey}_mobile`] ?? null,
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
    try {
      try {
        await rebuildDesignSystemCache();
      } catch (err) {
        setRebuildError(err instanceof Error ? err.message : 'Errore sconosciuto.');
        return;
      }
      const refreshed = await refreshConfig();
      if (!refreshed) {
        setConfigError(
          "La cache è stata rigenerata. L'aggiornamento della configurazione non è riuscito.",
        );
        return;
      }
      setRebuildError(null);
      setConfigError(null);
    } catch (err) {
      setConfigError(
        err instanceof Error
          ? `La cache è stata rigenerata. L'aggiornamento della configurazione non è riuscito. ${err.message}`
          : "La cache è stata rigenerata. L'aggiornamento della configurazione non è riuscito.",
      );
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

  if (isConfigLoading && !editedRules) {
    return (
      <div className="p-8 flex items-center justify-center gap-3">
        <Loader2 className="animate-spin text-slate-500" />{' '}
        <span className="text-slate-400">Caricamento Design System...</span>
      </div>
    );
  }

  if (!groupedRules.length) {
    return (
      <div style={{ paddingBottom: '80px' }}>
        <div className="p-8 text-center bg-slate-800 rounded-lg border border-yellow-500/50">
          <div className="flex items-center justify-center gap-3 text-yellow-400">
            <AlertTriangle />
            <h3 className="text-xl font-bold">Design System non inizializzato</h3>
          </div>
          <p className="mt-2 text-slate-300">
            La cache del design system è vuota o non è stata generata.
          </p>
          <p className="mt-1 text-sm text-slate-400">
            Premi il pulsante qui sotto per processare le regole di stile e costruire la cache.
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
    <div style={{ paddingBottom: '80px' }}>
      <div className="mb-6 border-b border-slate-800">
        <nav
          className="-mb-px flex space-x-6 overflow-x-auto"
          aria-label="Sezioni del design system"
        >
          {TABS.map((tab) => (
            <button
              type="button"
              key={tab}
              onClick={() => setActiveTab(tab)}
              aria-pressed={currentTab === tab}
              className={`whitespace-nowrap capitalize py-3 px-1 border-b-2 font-medium text-sm flex items-center gap-2 ${
                currentTab === tab
                  ? 'border-indigo-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-white hover:border-slate-600'
              }`}
            >
              {tab}
              <span
                className={`text-xs px-2 py-0.5 rounded-full ${
                  currentTab === tab ? 'bg-indigo-500 text-white' : 'bg-slate-700 text-slate-300'
                }`}
              >
                {sectionCounts[tab] || 0}
              </span>
            </button>
          ))}
        </nav>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-lg shadow-lg">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-800">
            <thead className="bg-slate-900">
              <tr>
                <th
                  scope="col"
                  className="px-6 py-3 text-left text-xs font-medium text-slate-400 uppercase tracking-wider"
                >
                  Elemento UI
                </th>
                <th
                  scope="col"
                  className="px-6 py-3 text-left text-xs font-medium text-slate-400 uppercase tracking-wider"
                >
                  Key Sistema
                </th>
                <th
                  scope="col"
                  className="px-6 py-3 text-left text-xs font-medium text-slate-400 uppercase tracking-wider"
                >
                  Anteprima
                </th>
                <th scope="col" className="relative px-6 py-3">
                  <span className="sr-only">Edit</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {groupedRules.map(({ key, desktop, mobile }) => (
                <tr key={key} className="hover:bg-slate-800/50">
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="text-sm font-medium text-white">
                      {(desktop ?? mobile)?.element_name}
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <code className="text-sm text-slate-300 bg-slate-800 px-2 py-1 rounded">
                      {key}
                    </code>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap bg-slate-900">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {desktop ? (
                        <div className="bg-slate-800 rounded-lg border border-slate-700">
                          <div className="flex items-center gap-2 mb-2 text-xs text-slate-400 px-3 pt-2">
                            <Monitor size={14} /> Desktop
                          </div>
                          <ComponentPreviewHost
                            rule={desktop}
                            componentKey={desktop.component_key}
                            isLarge={false}
                            isMobile={false}
                          />
                        </div>
                      ) : (
                        <div className="bg-slate-800 rounded-lg border border-slate-700 px-3 py-4 text-xs text-slate-400">
                          Nessuna regola desktop
                        </div>
                      )}
                      {mobile && (
                        <div className="bg-slate-800 rounded-lg border border-slate-700">
                          <div className="flex items-center gap-2 mb-2 text-xs text-slate-400 px-3 pt-2">
                            <Smartphone size={14} /> Mobile
                          </div>
                          <ComponentPreviewHost
                            rule={mobile}
                            componentKey={mobile.component_key}
                            isLarge={false}
                            isMobile={true}
                          />
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                    <button
                      type="button"
                      onClick={() => {
                        if (key !== selectedBaseKey) {
                          setUnsavedVariantNotice(null);
                          setSaveAttempt(null);
                        }
                        setSelectedBaseKey(key);
                      }}
                      className="text-indigo-400 hover:text-indigo-300 flex items-center gap-2"
                    >
                      <Wand2 size={16} /> Modifica
                      <ChevronRight size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="sticky bottom-0 mt-6 py-3 px-4 bg-slate-900/80 border-t border-slate-800 backdrop-blur-sm flex justify-between items-center rounded-b-lg">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={handleRebuildCache}
            disabled={isRebuilding}
            className="text-slate-400 hover:text-white text-xs flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isRebuilding ? (
              <Loader2 className="animate-spin" size={14} />
            ) : (
              <RefreshCw size={14} />
            )}
            {isRebuilding ? 'Rigenerando...' : 'Rigenera Cache'}
          </button>
          {saveError && (
            <div className="text-sm text-red-500" role="alert">
              <strong>Errore salvataggio:</strong> {saveError}
            </div>
          )}
          {rebuildError && (
            <div className="text-sm text-red-500" role="alert">
              <strong>Errore cache:</strong> {rebuildError}
            </div>
          )}
          {configError && (
            <div className="text-sm text-red-500" role="alert">
              <strong>Errore configurazione:</strong> {configError}
            </div>
          )}
          {unsavedVariantNotice && (
            <p className="text-sm text-amber-300" role="status">
              {unsavedVariantNotice}
            </p>
          )}
        </div>
      </div>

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

export default DesignSystemSettings;
