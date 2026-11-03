import { Loader2 } from 'lucide-react';
import type React from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { getFeatureFlagAdminHelp } from '@/constants/platformFeatureFlags';
import { evaluateFeatureFlag } from '@/domain/platformControl/evaluateFeatureFlag';
import { usePlatformControlTypography } from '@/hooks/usePlatformControlTypography';
import type { PlatformFeatureFlagRecord } from '@/types/platformControl';
import { featureFlagNumberIssue } from './featureFlagNumberGuard';

function finiteFlagNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

interface FeatureFlagNumberRowProps {
  flag: PlatformFeatureFlagRecord;
  canWrite: boolean;
  schedulesSuspended?: boolean;
  onSave: (manualOverride: number | null) => Promise<void>;
  /** Minimo incluso. Il campo stelle resta a 0. */
  minimum?: number;
  /** Massimo incluso. Null = nessun massimo. Il campo stelle resta a 5. */
  maximum?: number | null;
  /** Rifiuta i decimali. Il campo stelle accetta il decimo. */
  integerOnly?: boolean;
  /** Suffisso del valore mostrato. Il campo stelle resta «★». */
  valueSuffix?: string;
}

export const FeatureFlagNumberRow: React.FC<FeatureFlagNumberRowProps> = ({
  flag,
  canWrite,
  schedulesSuspended = false,
  onSave,
  minimum = 0,
  maximum = 5,
  integerOnly = false,
  valueSuffix = '★',
}) => {
  const ty = usePlatformControlTypography();
  const errorId = useId();
  const evaluation = evaluateFeatureFlag(
    flag,
    { userRole: 'admin_all', isAuthenticated: true },
    new Date(),
    { schedulesSuspended },
  );
  const current =
    finiteFlagNumber(evaluation.effectiveValue) ?? finiteFlagNumber(flag.defaultValue);

  const [draft, setDraft] = useState(current == null ? '' : String(current));
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const draftDirtyRef = useRef(false);

  useEffect(() => {
    if (draftDirtyRef.current) return;
    setDraft(current == null ? '' : String(current));
  }, [current]);

  const handleSave = async () => {
    if (!canWrite || isSaving) return;
    const issue = featureFlagNumberIssue(draft, { minimum, maximum, integerOnly });
    if (issue) {
      setError(issue);
      return;
    }
    const parsed = Number(draft);
    setIsSaving(true);
    setError(null);
    try {
      await onSave(parsed);
      draftDirtyRef.current = false;
      setDraft(String(parsed));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Salvataggio non riuscito');
    } finally {
      setIsSaving(false);
    }
  };

  const handleClear = async () => {
    if (!canWrite || isSaving || flag.manualOverride === null) return;
    setIsSaving(true);
    setError(null);
    try {
      await onSave(null);
      draftDirtyRef.current = false;
      const cleared = evaluateFeatureFlag(
        { ...flag, manualOverride: null },
        { userRole: 'admin_all', isAuthenticated: true },
        new Date(),
        { schedulesSuspended },
      );
      const next = finiteFlagNumber(cleared.effectiveValue) ?? finiteFlagNumber(flag.defaultValue);
      setDraft(next == null ? '' : String(next));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Reset non riuscito');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <article className="h-full flex flex-col rounded-2xl border border-slate-800 bg-slate-950/50 p-3 sm:p-4 gap-2.5">
      <div className="flex items-start justify-between gap-3 min-w-0">
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className={`${ty.cardTitle} leading-snug`} title={flag.label}>
            {flag.label}
          </h3>
          <p className={`${ty.cardDescription} whitespace-pre-line`}>
            {getFeatureFlagAdminHelp(flag.key)}
          </p>
        </div>
        <span className={`${ty.valueEmphasis} shrink-0 tabular-nums`}>
          {current == null ? '—' : `${current}${valueSuffix}`}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 mt-auto">
        <input
          type="number"
          min={minimum}
          max={maximum ?? undefined}
          step={integerOnly ? 1 : 0.1}
          value={draft}
          disabled={!canWrite || isSaving}
          onChange={(e) => {
            draftDirtyRef.current = true;
            setDraft(e.target.value);
          }}
          aria-label={flag.label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={`w-20 min-h-11 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 disabled:opacity-50 ${ty.input}`}
        />
        {canWrite ? (
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={isSaving}
            aria-label="Salva"
            aria-busy={isSaving}
            className={`min-h-11 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 inline-flex items-center gap-1.5 touch-manipulation ${ty.btnPrimary}`}
          >
            {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : null}
            Salva
          </button>
        ) : null}
        {canWrite && flag.manualOverride !== null ? (
          <button
            type="button"
            onClick={() => void handleClear()}
            disabled={isSaving}
            className={`min-h-11 inline-flex items-center ${ty.actionLink} hover:text-white disabled:opacity-50`}
          >
            Default
          </button>
        ) : null}
      </div>

      <p className={`${ty.monoKey} truncate`} title={flag.key}>
        {flag.key} · {evaluation.source}
      </p>

      {error ? (
        <p id={errorId} role="alert" className={ty.error}>
          {error}
        </p>
      ) : null}
    </article>
  );
};
