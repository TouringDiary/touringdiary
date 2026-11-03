export const UNCONFIRMED_PERSON_SAVE_MESSAGES = [
  '[useAiCompleteCity] saveCityPerson non ha restituito un id persistito; rollback insert parziale.',
  'save_city_person_with_image_assignment non ha restituito un id persona valido.',
] as const;

export function isUnconfirmedPersonSave(error: unknown): boolean {
  return (
    error instanceof Error &&
    UNCONFIRMED_PERSON_SAVE_MESSAGES.some((message) => message === error.message)
  );
}

export function normalizePersonNameForMatch(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');
}

export type NormalizedPersonMatch<T> =
  | { status: 'none' }
  | { status: 'unique'; person: T }
  | { status: 'ambiguous'; count: number }
  | { status: 'unconfirmed' };

export function matchPeopleByNormalizedName<T extends { id?: string | null; name?: string | null }>(
  people: readonly T[],
  aiName: string,
): NormalizedPersonMatch<T> {
  const normalized = normalizePersonNameForMatch(aiName);
  if (!normalized) return { status: 'none' };
  const matches = people.filter((person) => {
    if (typeof person.name !== 'string') return false;
    return normalizePersonNameForMatch(person.name) === normalized;
  });
  if (matches.length === 0) return { status: 'none' };
  if (matches.length > 1) return { status: 'ambiguous', count: matches.length };
  const only = matches[0];
  if (!only || typeof only.id !== 'string' || only.id.trim().length === 0) {
    return { status: 'unconfirmed' };
  }
  return { status: 'unique', person: only };
}

export function maxOrderIndex(orderIndexes: readonly unknown[]): number {
  return orderIndexes.reduce<number>((max, orderIndex) => {
    if (typeof orderIndex !== 'number' || !Number.isSafeInteger(orderIndex) || orderIndex < 0) {
      return max;
    }
    return Math.max(max, orderIndex);
  }, 0);
}

export class NewPeopleInsertFailure extends Error {
  readonly rollbackConfirmed: boolean;
  readonly confirmedNotRemoved: number;
  readonly unconfirmedInsert: boolean;

  constructor(
    message: string,
    outcome: {
      rollbackConfirmed: boolean;
      confirmedNotRemoved: number;
      unconfirmedInsert: boolean;
    },
    cause: unknown,
  ) {
    super(message);
    this.name = 'NewPeopleInsertFailure';
    this.rollbackConfirmed = outcome.rollbackConfirmed;
    this.confirmedNotRemoved = outcome.confirmedNotRemoved;
    this.unconfirmedInsert = outcome.unconfirmedInsert;
    this.cause = cause;
  }
}

export function describeNewPeopleFailure(input: {
  updatesSaved: number;
  skipped: number;
  discarded: number;
  confirmedNotRemoved: number;
  unconfirmedInsert: boolean;
  rollbackConfirmed: boolean;
  detail: string;
}): { message: string; persistedCount: number } {
  const summary = `Salvati ${input.updatesSaved}. Saltati ${input.skipped}. Scartati ${input.discarded}.`;
  const persistedCount = input.updatesSaved + input.confirmedNotRemoved;
  if (input.confirmedNotRemoved > 0) {
    const unconfirmed = input.unconfirmedInsert
      ? ' Un inserimento senza id non è conteggiato e non è stato cancellato.'
      : '';
    return {
      persistedCount,
      message:
        `${summary} Nuovi record con id confermato non rimossi: ${input.confirmedNotRemoved}.${unconfirmed} ${input.detail}`.trim(),
    };
  }
  if (input.unconfirmedInsert) {
    return {
      persistedCount,
      message: `${summary} Gli aggiornamenti esistenti restano. Un inserimento senza id ha esito non confermabile: non è conteggiato e non è descritto come cancellato.`,
    };
  }
  if (!input.rollbackConfirmed) {
    return {
      persistedCount,
      message: `${summary} Il rollback dei nuovi inserimenti con id confermato non è confermato. Gli aggiornamenti esistenti non sono stati ripristinati.`,
    };
  }
  return {
    persistedCount,
    message: `${summary} Il rollback dei nuovi inserimenti con id confermato è riuscito; gli aggiornamenti esistenti non sono stati ripristinati.`,
  };
}
