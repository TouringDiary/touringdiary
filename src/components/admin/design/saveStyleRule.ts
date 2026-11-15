import {
  rebuildDesignSystemCache,
  updateDesignSystemRule,
} from '../../../services/settingsService';
import type { StyleRule } from '../../../types/designSystem';

function styleSaveErrorMessage(error: unknown): string {
  if (typeof error === 'string' && error.trim().length > 0) return error.trim();
  if (typeof error === 'number' || typeof error === 'boolean') return String(error);
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = error.message;
    if (typeof message === 'string' && message.trim().length > 0) return message.trim();
  }
  return 'Errore sconosciuto.';
}

function describeStyleSaveFailure(phase: 'persist' | 'cache' | 'refresh', detail: string): string {
  if (phase === 'persist') {
    return `Esito del salvataggio non confermato: ${detail}. La funzione scrive la regola e, dopo, pubblica lo snapshot: se restituisce un errore, da qui non si può confermare se la regola sia già stata scritta.`;
  }
  if (phase === 'cache') {
    return `La regola è stata salvata. La rigenerazione della cache non è riuscita: ${detail}`;
  }
  return `La regola è stata salvata. L'aggiornamento della configurazione non è riuscito: ${detail}`;
}

export type StyleRuleSaveResult =
  | { status: 'saved' }
  | { status: 'failed'; phase: 'persist' | 'cache' | 'refresh'; message: string };

/** Persistenza, poi cache, poi ricarica configurazione. Il fallimento indica la fase. */
export async function saveStyleRule(
  rule: StyleRule,
  refreshConfig: () => Promise<boolean>,
): Promise<StyleRuleSaveResult> {
  try {
    await updateDesignSystemRule(rule);
  } catch (error) {
    return {
      status: 'failed',
      phase: 'persist',
      message: describeStyleSaveFailure('persist', styleSaveErrorMessage(error)),
    };
  }

  try {
    await rebuildDesignSystemCache();
  } catch (error) {
    return {
      status: 'failed',
      phase: 'cache',
      message: describeStyleSaveFailure('cache', styleSaveErrorMessage(error)),
    };
  }

  try {
    const refreshed = await refreshConfig();
    if (!refreshed) {
      return {
        status: 'failed',
        phase: 'refresh',
        message: describeStyleSaveFailure('refresh', 'La configurazione non è stata ricaricata.'),
      };
    }
  } catch (error) {
    return {
      status: 'failed',
      phase: 'refresh',
      message: describeStyleSaveFailure('refresh', styleSaveErrorMessage(error)),
    };
  }

  return { status: 'saved' };
}
