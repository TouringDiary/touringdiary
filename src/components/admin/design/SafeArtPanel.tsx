import { Loader2, PenTool, Save, Wand2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { aiGateway } from '@/services/ai/aiGateway';
import { extractInlineDataFromRaw } from '@/services/ai/aiLegacyPayload';
import { getAiConfig, saveAiConfig } from '@/services/aiConfigService';
import { uploadPublicMedia } from '../../../services/mediaService';
import { dataURLtoFile } from '../../../utils/common';
import {
  HISTORICAL_KEYS,
  SAFE_ART_STYLES,
  type SafeArtStyleId,
  styleIdForSafeArtKey,
} from './safeArtStyles';

export const SafeArtPanel = ({
  onImageGenerated,
  onError,
}: {
  onImageGenerated: (url: string) => void;
  onError: (msg: string) => void;
}) => {
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [genPrompt, setGenPrompt] = useState('');
  const [activeKey, setActiveKey] = useState<string>(SAFE_ART_STYLES[0].dbKey);
  const [instruction, setInstruction] = useState('');
  const [instructionState, setInstructionState] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const activeKeyRef = useRef(activeKey);
  activeKeyRef.current = activeKey;
  const pressedStyleId = styleIdForSafeArtKey(activeKey);
  const instructionsReady = instructionState === 'ready';

  useEffect(() => {
    let cancelled = false;
    setInstruction('');
    setInstructionState('loading');
    setLoadError(null);
    void (async () => {
      try {
        const config = await getAiConfig(activeKey);
        if (cancelled) return;
        if (!config) {
          setInstruction('');
          setInstructionState('error');
          setLoadError(
            'Istruzioni non trovate per questa chiave. Il record storico non viene creato da qui.',
          );
          return;
        }
        setInstruction((config.selected.length > 0 ? config.selected : config.prompts).join('\n'));
        setInstructionState('ready');
      } catch (error: unknown) {
        if (cancelled) return;
        setInstruction('');
        setInstructionState('error');
        setLoadError(
          error instanceof Error ? error.message : 'Lettura delle istruzioni non riuscita.',
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeKey]);

  const selectStyle = (styleId: SafeArtStyleId) => {
    const style = SAFE_ART_STYLES.find((item) => item.id === styleId);
    if (!style) return;
    setActiveKey(style.dbKey);
  };

  const saveInstruction = async () => {
    if (!instructionsReady) return;
    const keyAtSave = activeKey;
    const instructionAtSave = instruction;
    setIsSaving(true);
    setLoadError(null);
    try {
      const existing = await getAiConfig(keyAtSave);
      if (activeKeyRef.current !== keyAtSave) {
        setLoadError('Salvataggio annullato: lo stile selezionato è cambiato.');
        return;
      }
      if (!existing) {
        setLoadError('Salvataggio annullato: la chiave storica non è presente.');
        return;
      }
      const trimmedInstruction = instructionAtSave.trim();
      if (trimmedInstruction.length === 0) return;
      const lines = trimmedInstruction
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      if (lines.length === 0) return;
      await saveAiConfig(keyAtSave, existing.prompts, lines, existing.presets);
    } catch (error: unknown) {
      onError(error instanceof Error ? error.message : 'Salvataggio istruzioni non riuscito.');
    } finally {
      setIsSaving(false);
    }
  };

  const generateImage = async () => {
    if (!instructionsReady || !genPrompt.trim() || !instruction.trim()) return;
    setIsGenerating(true);
    try {
      const fullPrompt = `Genera un'immagine. Soggetto: ${genPrompt}. STILE: ${instruction}. NO TESTO.`;
      const response = await aiGateway.generateLegacy({
        model: 'gemini-2.5-flash-image',
        contents: { parts: [{ text: fullPrompt }] },
        config: { imageConfig: { aspectRatio: '16:9' } },
      });
      const dataUrl = extractInlineDataFromRaw(response.raw);
      const generatedBase64 = dataUrl?.includes('base64,') ? dataUrl.split('base64,')[1] : '';
      if (!generatedBase64) throw new Error('Nessun dato immagine.');
      const file = dataURLtoFile(
        `data:image/png;base64,${generatedBase64}`,
        `ai_gen_${Date.now()}.png`,
      );
      const publicUrl = await uploadPublicMedia(file, 'ai_generated');
      if (publicUrl) onImageGenerated(publicUrl);
      else onError('Errore salvataggio cloud.');
    } catch (e: unknown) {
      console.error('Safe-Art Error', e);
      onError(`Errore generazione: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="flex flex-col gap-5 bg-slate-950 p-5 rounded-2xl border border-indigo-500/30 shadow-xl">
      <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
        <Wand2 className="w-5 h-5 text-indigo-400" aria-hidden />
        <h3 className="font-bold text-white text-sm">Safe-Art Generator</h3>
      </div>

      <fieldset className="grid grid-cols-2 gap-2 border-0 p-0">
        <legend className="sr-only">Stile Safe-Art</legend>
        {SAFE_ART_STYLES.map((style) => (
          <button
            key={style.id}
            type="button"
            aria-pressed={pressedStyleId === style.id}
            onClick={() => selectStyle(style.id)}
            className={`min-h-11 rounded-xl border px-3 py-2 text-xs font-bold uppercase ${pressedStyleId === style.id ? 'border-indigo-400 bg-indigo-600 text-white' : 'border-slate-700 text-slate-300'}`}
          >
            {style.label}
          </button>
        ))}
      </fieldset>

      <label
        className="block text-[10px] font-bold uppercase text-slate-500"
        htmlFor="safe-art-key"
      >
        Chiave istruzioni
      </label>
      <select
        id="safe-art-key"
        value={activeKey}
        onChange={(event) => setActiveKey(event.target.value)}
        className="w-full rounded-xl border border-slate-700 bg-slate-900 p-3 text-sm text-white"
      >
        {HISTORICAL_KEYS.map((key) => (
          <option key={key} value={key}>
            {key}
          </option>
        ))}
      </select>

      <label
        className="block text-[10px] font-bold uppercase text-slate-500"
        htmlFor="safe-art-instruction"
      >
        Istruzioni dello stile
      </label>
      <textarea
        id="safe-art-instruction"
        value={instruction}
        onChange={(event) => setInstruction(event.target.value)}
        rows={6}
        className="w-full rounded-xl border border-slate-700 bg-slate-900 p-3 text-sm text-white"
      />
      {loadError ? <p className="text-xs text-amber-300">{loadError}</p> : null}

      <button
        type="button"
        onClick={() => void saveInstruction()}
        disabled={isSaving || !instructionsReady || instruction.trim().length === 0}
        className="min-h-11 rounded-xl border border-slate-600 px-4 py-3 text-xs font-bold uppercase text-white"
      >
        {isSaving ? (
          <Loader2 className="mx-auto h-4 w-4 animate-spin" />
        ) : (
          <Save className="mr-2 inline h-4 w-4" />
        )}
        Salva istruzioni
      </button>

      <label
        className="block text-[10px] font-bold uppercase text-slate-500"
        htmlFor="safe-art-prompt"
      >
        Soggetto
      </label>
      <textarea
        id="safe-art-prompt"
        value={genPrompt}
        onChange={(event) => setGenPrompt(event.target.value)}
        rows={3}
        className="w-full rounded-xl border border-slate-700 bg-slate-900 p-3 text-sm text-white"
      />

      <button
        type="button"
        onClick={() => void generateImage()}
        disabled={isGenerating || !instructionsReady || !genPrompt.trim() || !instruction.trim()}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-4 text-xs font-bold uppercase text-white disabled:opacity-50"
      >
        {isGenerating ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <PenTool className="h-4 w-4" />
        )}
        {isGenerating ? 'Creazione in corso...' : 'Genera Safe-Art'}
      </button>
    </div>
  );
};
