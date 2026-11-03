export const PROFILE_UNAVAILABLE_MESSAGE =
  "Il profilo non è disponibile. Le funzioni dell'account restano disattivate.";

export type SessionProfileAction = 'guest' | 'ready' | 'keep' | 'unavailable';

/**
 * getCurrentUserProfile restituisce null sia se il profilo manca sia se la lettura fallisce.
 * Non distingue un errore temporaneo, quindi qui non c'è un retry.
 * keep: il profilo di questa sessione era già stato caricato.
 */
export function resolveSessionProfile(input: {
  sessionUserId: string | null;
  profileId: string | null;
  syncedUserId: string | null;
}): SessionProfileAction {
  if (!input.sessionUserId) return 'guest';
  if (input.profileId) return 'ready';
  if (input.syncedUserId !== null && input.syncedUserId === input.sessionUserId) return 'keep';
  return 'unavailable';
}

export function applyLevelUpTransition(
  previous: { userId: string; level: number },
  next: { userId: string; level: number },
): { userId: string; level: number; showLevelUp: boolean } {
  if (next.userId !== previous.userId) {
    return { userId: next.userId, level: next.level, showLevelUp: false };
  }
  return {
    userId: next.userId,
    level: next.level,
    showLevelUp: next.level > previous.level,
  };
}
