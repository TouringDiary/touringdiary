import { ArrowLeft, Loader2, Monitor, Save, Smartphone, X } from 'lucide-react';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Z_ADMIN_MODAL } from '@/constants/zIndex';
import type { StyleRule } from '@/types/designSystem';
import ComponentPreviewHost from './ComponentPreviewHost';
import { getFoundationPreviewMeta } from './foundation/foundationPreviewMeta';
import StyleEditor from './StyleEditor';
import {
  canSelectEditorDevice,
  type EditorCloseSnapshot,
  editorRuleKey,
  editorSavePlan,
  initialEditorDeviceView,
  isUnsavedStyleDraft,
  type RetainedStyleDraft,
} from './sideEditorSession';

export class DesignEditorBoundary extends React.Component<
  { children: React.ReactNode; label: string },
  { error: Error | null }
> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidUpdate(prevProps: { children: React.ReactNode; label: string }) {
    if (prevProps.label !== this.props.label && this.state.error) {
      this.setState({ error: null });
    }
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[DesignEditorBoundary "${this.props.label}"] CRASH:`, error.message);
    console.error(`[DesignEditorBoundary "${this.props.label}"] Stack:`, error.stack);
    console.error(
      `[DesignEditorBoundary "${this.props.label}"] Component tree:`,
      info.componentStack,
    );
  }

  override render() {
    if (this.state.error) {
      return (
        <div className="p-4 m-2 bg-red-950 border border-red-500 rounded-lg text-xs font-mono overflow-auto max-h-48">
          <p className="text-red-400 font-bold mb-1">⚠ CRASH [{this.props.label}]</p>
          <p className="text-red-300">{this.state.error.message}</p>
          <pre className="text-red-500 mt-2 text-[10px] whitespace-pre-wrap leading-tight">
            {this.state.error.stack?.split('\n').slice(0, 6).join('\n')}
          </pre>
        </div>
      );
    }
    return this.props.children;
  }
}

export interface SideEditorPanelProps {
  baseKey: string;
  desktopRule: StyleRule | null;
  mobileRule: StyleRule | null;
  editedRules: Record<string, StyleRule> | null;
  /** Baseline persistita. Senza questa regola non si dichiara una modifica non salvata. */
  baselineRules?: Record<string, StyleRule> | null;
  isSaving: boolean;
  onRuleChange: (ruleKey: string, updatedRule: StyleRule) => void;
  onClose: (snapshot: EditorCloseSnapshot) => void;
  onSave: (rule: StyleRule, retainedLocally?: RetainedStyleDraft | null) => void | Promise<void>;
  /** Messaggio già composto dal pannello: persistenza, cache o ricarica. */
  saveNotice?: string | null;
}

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function focusableItems(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
    (element) => !element.hasAttribute('disabled') && element.tabIndex !== -1,
  );
}

export const SideEditorPanel: React.FC<SideEditorPanelProps> = ({
  baseKey,
  desktopRule,
  mobileRule,
  editedRules,
  baselineRules = null,
  onRuleChange,
  onClose,
  onSave,
  isSaving,
  saveNotice = null,
}) => {
  const [deviceView, setDeviceView] = useState<'mobile' | 'desktop'>(() =>
    initialEditorDeviceView(desktopRule),
  );

  const activeRuleKey = deviceView === 'mobile' ? `${baseKey}_mobile` : baseKey;

  const resolveRule = useCallback(
    (view: 'mobile' | 'desktop'): StyleRule | null => {
      const key = view === 'mobile' ? `${baseKey}_mobile` : baseKey;
      if (editedRules?.[key]) return editedRules[key];
      return view === 'mobile' ? mobileRule : desktopRule;
    },
    [baseKey, desktopRule, editedRules, mobileRule],
  );

  const [drafts, setDrafts] = useState<{ desktop: StyleRule | null; mobile: StyleRule | null }>(
    () => ({
      desktop: resolveRule('desktop'),
      mobile: resolveRule('mobile'),
    }),
  );
  const [localSaveError, setLocalSaveError] = useState<string | null>(null);
  const draftsBaseKey = useRef(baseKey);
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef<() => void>(() => {});
  const titleId = useId();

  if (draftsBaseKey.current !== baseKey) {
    draftsBaseKey.current = baseKey;
    setDrafts({
      desktop: resolveRule('desktop'),
      mobile: resolveRule('mobile'),
    });
    setDeviceView(initialEditorDeviceView(desktopRule));
    setLocalSaveError(null);
  }

  const localRule = drafts[deviceView];
  const updateLocalRule = (next: StyleRule) => {
    setDrafts((current) => ({ ...current, [deviceView]: next }));
  };

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const root = panelRef.current;
      if (!root) return;
      const items = focusableItems(root);
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const outside = active === root || !root.contains(active);
      if (event.shiftKey && (active === first || outside)) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && (active === last || outside)) {
        event.preventDefault();
        first?.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown, true);
      opener?.focus();
    };
  }, []);

  const handleSyncAndSave = () => {
    if (isSaving) return;
    const plan = editorSavePlan(baseKey, deviceView, drafts);
    if (!plan) {
      setLocalSaveError(
        'La regola non è stata salvata: la chiave non coincide con la variante aperta.',
      );
      return;
    }
    if (plan.retainedLocally) {
      onRuleChange(plan.retainedLocally.ruleKey, plan.retainedLocally.rule);
    }
    onRuleChange(plan.savedKey, plan.ruleToSave);
    setLocalSaveError(null);
    void Promise.resolve(onSave(plan.ruleToSave, plan.retainedLocally)).catch((error: unknown) => {
      const detail =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : 'Salvataggio non riuscito.';
      console.error('Salvataggio editor non riuscito:', error);
      setLocalSaveError(detail);
    });
  };

  const requestClose = () => {
    if (isSaving) return;
    const activeKey = editorRuleKey(baseKey, deviceView);
    const otherView = deviceView === 'desktop' ? 'mobile' : 'desktop';
    const otherKey = editorRuleKey(baseKey, otherView);
    const activeRule = drafts[deviceView];
    const otherRule = drafts[otherView];
    const active = activeRule?.component_key === activeKey ? activeRule : null;
    const retained =
      otherRule?.component_key === otherKey ? { ruleKey: otherKey, rule: otherRule } : null;
    if (active) onRuleChange(activeKey, active);
    if (retained) onRuleChange(retained.ruleKey, retained.rule);
    onClose({ activeKey, activeRule: active, retained });
  };
  onCloseRef.current = requestClose;

  const visibleNotice = localSaveError ?? saveNotice;

  if (!localRule) {
    return null;
  }

  const isMobile = deviceView === 'mobile';
  const otherView = deviceView === 'desktop' ? 'mobile' : 'desktop';
  const otherDraft = drafts[otherView];
  const otherDirty = isUnsavedStyleDraft(
    otherDraft,
    baselineRules?.[editorRuleKey(baseKey, otherView)],
  );
  const saveLabel = isMobile ? 'Salva variante mobile' : 'Salva variante desktop';
  const saveHintId = `${titleId}-save-hint`;
  const canEditMobile = canSelectEditorDevice(
    'mobile',
    baseKey,
    desktopRule,
    mobileRule,
    editedRules,
  );
  const canEditDesktop = canSelectEditorDevice(
    'desktop',
    baseKey,
    desktopRule,
    mobileRule,
    editedRules,
  );
  const previewMeta =
    (localRule.section?.trim() ?? '') === 'foundation'
      ? getFoundationPreviewMeta(baseKey)
      : undefined;

  return createPortal(
    <>
      {/* Backdrop come controllo esplicito (button), non div statico con onClick */}
      <button
        type="button"
        className="fixed inset-0 bg-black/60 border-0 p-0 cursor-default disabled:cursor-not-allowed disabled:opacity-100"
        style={{ zIndex: Z_ADMIN_MODAL - 100 }}
        onClick={requestClose}
        disabled={isSaving}
        aria-label="Chiudi editor design"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="fixed inset-y-0 right-0 flex h-dvh max-h-dvh w-full max-w-2xl flex-col overflow-hidden bg-slate-900 border-l border-slate-700 shadow-2xl outline-none"
        style={{ zIndex: Z_ADMIN_MODAL }}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-800 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={requestClose}
              disabled={isSaving}
              aria-label="Chiudi editor"
              className="inline-flex min-h-11 min-w-11 items-center justify-center text-slate-300 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ArrowLeft size={20} />
            </button>
            <h2 id={titleId} className="truncate text-base font-semibold text-white">
              {localRule.element_name}
              <span className="ml-2 text-xs font-normal uppercase tracking-wider text-slate-400">
                {deviceView}
              </span>
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-1 rounded-lg bg-slate-800 p-1">
            <button
              type="button"
              onClick={() => canEditMobile && setDeviceView('mobile')}
              disabled={isSaving || !canEditMobile}
              aria-pressed={deviceView === 'mobile'}
              aria-label="Modifica stile mobile"
              title={
                isSaving
                  ? 'Salvataggio in corso'
                  : canEditMobile
                    ? 'Modifica stile mobile'
                    : 'Regola mobile non disponibile'
              }
              className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-md ${deviceView === 'mobile' ? 'bg-slate-700 text-indigo-400 shadow-sm' : 'text-slate-400'} disabled:cursor-not-allowed disabled:opacity-30`}
            >
              <Smartphone size={20} />
            </button>
            <button
              type="button"
              onClick={() => canEditDesktop && setDeviceView('desktop')}
              disabled={isSaving || !canEditDesktop}
              aria-pressed={deviceView === 'desktop'}
              aria-label="Modifica stile desktop"
              title={
                isSaving
                  ? 'Salvataggio in corso'
                  : canEditDesktop
                    ? 'Modifica stile desktop'
                    : 'Regola desktop non disponibile'
              }
              className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-md ${deviceView === 'desktop' ? 'bg-slate-700 text-indigo-400 shadow-sm' : 'text-slate-400'} disabled:cursor-not-allowed disabled:opacity-30`}
            >
              <Monitor size={20} />
            </button>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-center border-b border-slate-800 px-3 py-2">
          <div className="w-full max-w-md rounded-lg border border-slate-700 bg-slate-800">
            <DesignEditorBoundary label={`Preview:${activeRuleKey}`}>
              <ComponentPreviewHost
                rule={localRule}
                componentKey={activeRuleKey}
                isLarge={false}
                isMobile={isMobile}
                compact
                meta={previewMeta}
              />
            </DesignEditorBoundary>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 py-2">
          <h3 className="mb-2 shrink-0 text-sm font-bold text-white">Editor Proprietà CSS</h3>
          {isSaving ? (
            <p className="sr-only" role="status">
              Salvataggio in corso. La variante e le proprietà CSS non sono modificabili.
            </p>
          ) : null}
          <DesignEditorBoundary label={`StyleEditor:${activeRuleKey}`}>
            <fieldset
              disabled={isSaving}
              aria-busy={isSaving}
              className="m-0 flex min-h-0 min-w-0 flex-1 flex-col border-0 p-0"
            >
              <StyleEditor rule={localRule} onChange={updateLocalRule} />
            </fieldset>
          </DesignEditorBoundary>
        </div>

        <div className="flex shrink-0 flex-col gap-2 border-t border-slate-800 bg-slate-900 px-3 py-2">
          {otherDirty ? (
            <p id={saveHintId} className="text-sm text-amber-200" role="status">
              La variante {otherView} ha modifiche non salvate. Questa azione salva solo la variante{' '}
              {deviceView}.
            </p>
          ) : null}
          {visibleNotice ? (
            <p className="text-sm text-red-300" role="alert">
              {visibleNotice}
            </p>
          ) : null}
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={requestClose}
              disabled={isSaving}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg px-4 text-slate-300 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <X size={18} /> Annulla
            </button>
            <button
              type="button"
              onClick={handleSyncAndSave}
              disabled={isSaving}
              aria-describedby={otherDirty ? saveHintId : undefined}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 font-bold text-white shadow-md transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-600"
            >
              {isSaving ? <Loader2 className="animate-spin" size={20} /> : <Save size={20} />}
              {isSaving ? 'Salvataggio...' : saveLabel}
            </button>
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
};
