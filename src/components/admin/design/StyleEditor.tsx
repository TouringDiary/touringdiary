import type React from 'react';
import { useId, useState } from 'react';
import {
  COLOR_TOKENS,
  EFFECT_TOKENS,
  FONT_TOKENS,
  LINE_HEIGHT_TOKENS,
  SIZE_TOKENS,
  TRACKING_TOKENS,
  TRANSFORM_TOKENS,
  UTILITY_CSS_PRESETS,
  WEIGHT_TOKENS,
} from '../../../data/system/designTokens';
import type { StyleRule } from '../../../types/designSystem';
import { isDiaryQuoteKey } from '../../../utils/quoteText';
import { sanitizeUtilityCssClass, validateUtilityCssClass } from './utilityCssValidation';

// --- Props ---

interface StyleEditorProps {
  rule: StyleRule;
  onChange: (updatedRule: StyleRule) => void;
}

// --- SelectControl ---
//
// Rimane sempre controllato. Se il valore corrente non è nel registry registrato
// (token custom, valore legacy, token fuori standard), viene aggiunto dinamicamente
// come prima opzione con un indicatore visivo esplicito sul label.
// Il valore è preservato intatto: nessuna coercizione, nessun blocco del save.

interface SelectControlProps {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
}

const SelectControl: React.FC<SelectControlProps> = ({ label, value, options, onChange }) => {
  const selectId = useId();
  const isCustom = Boolean(value && !options.includes(value));
  const showEmpty = value === '' && !options.includes('');

  return (
    <div>
      <div className="flex items-center gap-1.5 mb-1">
        <label htmlFor={selectId} className="text-xs font-semibold text-slate-400 uppercase">
          {label}
        </label>
        {isCustom && (
          <span
            className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-900/40 text-amber-400 border border-amber-700/50"
            title={`"${value}" non è nel registry standard dei token`}
          >
            custom
          </span>
        )}
      </div>
      <select
        id={selectId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full min-h-11 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-sm text-slate-200 focus:ring-indigo-500 focus:border-indigo-500"
      >
        {showEmpty && <option value="">Nessun valore</option>}
        {isCustom && <option value={value}>{value}</option>}
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>
    </div>
  );
};

// --- StyleEditor (pure form component) ---
//
// Responsabilità: modificare i token di uno StyleRule tramite form controls.
// NON gestisce preview — la preview live è responsabilità di ComponentPreviewHost,
// orchestrata da SideEditorPanel in DesignSystemSettings.

const StyleEditor: React.FC<StyleEditorProps> = ({ rule, onChange }) => {
  const componentKey = rule?.component_key ?? '';
  const persistedClass = rule?.css_class ?? '';
  const [utilityState, setUtilityState] = useState(() => ({
    componentKey,
    persistedClass,
    draft: persistedClass,
    error: null as string | null,
  }));
  const utilityFieldId = useId();
  const utilityErrorId = useId();
  const previewFieldId = useId();

  // Il draft segue il valore persistito solo quando cambia il componente o css_class.
  // Avviene nel render, non in un effect: il draft non resta indietro di un frame,
  // StrictMode non rilancia il commit e un draft in corso sopravvive finché quelle chiavi restano.
  if (
    utilityState.componentKey !== componentKey ||
    utilityState.persistedClass !== persistedClass
  ) {
    setUtilityState({
      componentKey,
      persistedClass,
      draft: persistedClass,
      error: null,
    });
  }

  const utilityDraft = utilityState.draft;
  const utilityError = utilityState.error;
  const draftClasses = utilityDraft.trim().split(/\s+/).filter(Boolean);

  if (!rule) {
    return (
      <div className="p-6 text-center text-slate-400">Seleziona un componente da modificare.</div>
    );
  }

  const handleFieldChange = (field: keyof StyleRule, value: string) => {
    onChange({ ...rule, [field]: value });
  };

  // Comportamento intenzionale: draft invalido su blur → ripristina il valore persistito (rule.css_class),
  // senza propagare onChange. Non rimuovere: evita regressioni UX (commit parziale / valore corrotto).
  const commitUtilityDraft = (raw: string) => {
    const sanitized = sanitizeUtilityCssClass(raw);
    const validation = validateUtilityCssClass(sanitized);
    if (!validation.valid) {
      setUtilityState((prev) => ({
        ...prev,
        error: validation.message ?? 'Utility non valida',
        draft: rule.css_class ?? '',
      }));
      return;
    }
    setUtilityState((prev) => ({ ...prev, error: null, draft: sanitized }));
    handleFieldChange('css_class', sanitized);
  };

  const applyUtilityClasses = (classes: string[]) => {
    commitUtilityDraft(classes.join(' '));
  };

  const handleUtilityInput = (value: string) => {
    const validation = validateUtilityCssClass(sanitizeUtilityCssClass(value));
    setUtilityState((prev) => ({
      ...prev,
      draft: value,
      error: validation.valid ? null : (validation.message ?? 'Utility non valida'),
    }));
  };

  const toggleUtilityPreset = (preset: string) => {
    const next = draftClasses.includes(preset)
      ? draftClasses.filter((c) => c !== preset)
      : [...draftClasses, preset];
    applyUtilityClasses(next);
  };

  const quoteEditor = isDiaryQuoteKey(rule.component_key);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-slate-900">
      <div className="shrink-0">
        <h3 className="text-sm font-semibold text-slate-300 mb-2 border-b border-slate-700 pb-1">
          Typography
        </h3>
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-x-3 gap-y-2">
          <SelectControl
            label="Font Family"
            value={rule.font_family ?? ''}
            options={FONT_TOKENS}
            onChange={(v) => handleFieldChange('font_family', v)}
          />
          <SelectControl
            label="Text Size"
            value={rule.text_size ?? ''}
            options={SIZE_TOKENS}
            onChange={(v) => handleFieldChange('text_size', v)}
          />
          <SelectControl
            label="Font Weight"
            value={rule.font_weight ?? ''}
            options={WEIGHT_TOKENS}
            onChange={(v) => handleFieldChange('font_weight', v)}
          />
          <SelectControl
            label="Line Height"
            value={rule.line_height ?? ''}
            options={LINE_HEIGHT_TOKENS}
            onChange={(v) => handleFieldChange('line_height', v)}
          />
          <SelectControl
            label="Transform"
            value={rule.text_transform ?? ''}
            options={TRANSFORM_TOKENS}
            onChange={(v) => handleFieldChange('text_transform', v)}
          />
          <SelectControl
            label="Letter Spacing"
            value={rule.tracking ?? ''}
            options={TRACKING_TOKENS}
            onChange={(v) => handleFieldChange('tracking', v)}
          />
          <SelectControl
            label="Color"
            value={rule.color_class ?? ''}
            options={COLOR_TOKENS}
            onChange={(v) => handleFieldChange('color_class', v)}
          />
          <SelectControl
            label="Effect"
            value={rule.effect_class ?? ''}
            options={EFFECT_TOKENS}
            onChange={(v) => handleFieldChange('effect_class', v)}
          />
        </div>
      </div>

      <div className="shrink-0">
        <h3 className="text-sm font-semibold text-slate-300 mb-2 border-b border-slate-700 pb-1">
          Utility Classes (css_class)
        </h3>
        <p className="text-xs text-slate-500 mb-2">
          Layout, spacing, sizing e radius. Non usare i campi typography per utility Tailwind.
        </p>
        <div className="mb-2 flex gap-1.5 overflow-x-auto lg:flex-wrap lg:overflow-visible">
          {UTILITY_CSS_PRESETS.map((preset) => {
            const active = draftClasses.includes(preset);
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={active}
                onClick={() => toggleUtilityPreset(preset)}
                className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors ${active ? 'border-indigo-500 bg-indigo-600/30 text-indigo-200' : 'border-slate-700 bg-slate-800 text-slate-400 hover:text-white'}`}
              >
                {preset}
              </button>
            );
          })}
        </div>
        <label
          htmlFor={utilityFieldId}
          className="block text-xs font-semibold text-slate-400 mb-1 uppercase"
        >
          css_class
        </label>
        <input
          id={utilityFieldId}
          type="text"
          value={utilityDraft}
          aria-invalid={utilityError ? true : undefined}
          aria-describedby={utilityError ? utilityErrorId : undefined}
          onChange={(e) => handleUtilityInput(e.target.value)}
          onBlur={(e) => commitUtilityDraft(e.target.value)}
          placeholder="es. shrink-0 mb-2 p-3 rounded-xl w-8 h-8"
          className={`w-full min-h-11 bg-slate-800 border rounded-md px-2 py-1.5 text-sm text-slate-200 font-mono placeholder-slate-500 focus:ring-indigo-500 focus:border-indigo-500 ${utilityError ? 'border-red-500' : 'border-slate-700'}`}
        />
        {utilityError ? (
          <p id={utilityErrorId} className="text-xs text-red-400 mt-1">
            {utilityError}
          </p>
        ) : (
          <p className="text-[10px] text-slate-500 mt-1">
            Bloccati: position, z-index, overflow, transform, valori arbitrari [...]
          </p>
        )}
      </div>

      <div className={quoteEditor ? 'flex min-h-32 flex-1 flex-col' : 'shrink-0'}>
        <label
          htmlFor={previewFieldId}
          className="mb-1 block shrink-0 text-xs font-semibold text-slate-400 uppercase"
        >
          Preview Text
        </label>
        {quoteEditor ? (
          <textarea
            id={previewFieldId}
            value={rule.preview_text ?? ''}
            onChange={(e) => handleFieldChange('preview_text', e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.stopPropagation();
            }}
            className="min-h-0 w-full flex-1 resize-none overflow-auto whitespace-pre-wrap rounded-md border border-slate-700 bg-slate-800 px-2 py-1.5 text-sm text-slate-200 placeholder-slate-500 focus:border-indigo-500 focus:ring-indigo-500"
            placeholder="Testo per l'anteprima..."
          />
        ) : (
          <input
            id={previewFieldId}
            type="text"
            value={rule.preview_text ?? ''}
            onChange={(e) => handleFieldChange('preview_text', e.target.value)}
            className="w-full min-h-11 bg-slate-800 border border-slate-700 rounded-md px-2 py-1.5 text-sm text-slate-200 placeholder-slate-500 focus:ring-indigo-500 focus:border-indigo-500"
            placeholder="Testo per l'anteprima..."
          />
        )}
        {quoteEditor ? (
          <p className="mt-1 shrink-0 text-[10px] text-slate-500">
            Invio inserisce una nuova riga.
          </p>
        ) : null}
      </div>
    </div>
  );
};

export default StyleEditor;
