import { ensureArray } from '../shared/ensureArray';

/**
 * Utilities per lo storico permanente `generation_logs` / `generationLogs`.
 * - READ: parseLogs (normalizzazione da DB)
 * - WRITE: appendGenerationLogs (unico modo ammesso per aggiungere eventi)
 */

/** Normalizza array di stringhe (es: generation_logs) dal DB. */
export const parseLogs = (raw: unknown): string[] => {
  const rawArray = ensureArray<unknown>(raw);

  return rawArray.reduce<string[]>((acc, item, index) => {
    if (typeof item === 'string') {
      acc.push(item);
    } else if (import.meta.env.DEV && item !== null) {
      console.warn(`[Parser:Logs] Invalid log item at index ${index}:`, item);
    }
    return acc;
  }, []);
};

/**
 * Aggiunge nuovi eventi allo storico esistente senza mai rimuovere o sostituire righe precedenti.
 * Regola di dominio: ogni pipeline AI deve usare questa funzione per persistere log.
 */
export const appendGenerationLogs = (
  existing: string[] | null | undefined,
  entries: string[] | null | undefined,
): string[] => {
  const base = existing ?? [];
  if (!entries?.length) {
    return [...base];
  }

  const validEntries = entries.filter(
    (entry): entry is string => typeof entry === 'string' && entry.length > 0,
  );
  if (!validEntries.length) {
    return [...base];
  }

  return [...base, ...validEntries];
};

/**
 * Parte di `entries` non già presente come suffisso di `existing`.
 * Il secondo salvataggio degli stessi log non li concatena di nuovo.
 */
export function generationLogEntriesNotYetStored(
  existing: readonly string[] | null | undefined,
  entries: readonly string[] | null | undefined,
): string[] {
  const base = existing ?? [];
  const incoming = (entries ?? []).filter(
    (entry): entry is string => typeof entry === 'string' && entry.length > 0,
  );
  const limit = Math.min(base.length, incoming.length);
  for (let size = limit; size >= 0; size -= 1) {
    let matches = size === 0;
    if (size > 0) {
      matches = true;
      for (let index = 0; index < size; index += 1) {
        if (base[base.length - size + index] !== incoming[index]) {
          matches = false;
          break;
        }
      }
    }
    if (matches) return incoming.slice(size);
  }
  return incoming;
}
