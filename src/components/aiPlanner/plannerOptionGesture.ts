/**
 * Decisioni del combobox destinazione che non dipendono dal DOM.
 *
 * Il click seleziona. pointerup e pointercancel no: chiedono il ripristino del focus
 * senza preventDefault, così un click successivo resta possibile.
 * Il pointerdown del tocco non chiama preventDefault: il browser deve poter
 * scorrere la lista ed emettere il click. Il mousedown, anche quello di
 * compatibilità del tocco, chiama preventDefault così il focus resta
 * sull'input.
 */

export type DestinationOptionEvent =
  | { type: 'pointerdown'; pointerType: string }
  | { type: 'pointerup' }
  | { type: 'pointercancel' }
  | { type: 'mousedown' }
  | { type: 'click' }
  | { type: 'keydown'; key: string }
  | { type: 'blur' };

export type DestinationOptionEffect = {
  preventDefault: boolean;
  /** true finché il dito è giù: il blur dell'input non chiude la lista. */
  holdBlur: boolean;
  select: boolean;
  dismiss: boolean;
  /**
   * true su pointerup e pointercancel: il focus va riportato all'input
   * se è sulla lista o si è perso. Senza preventDefault, il click successivo resta possibile.
   */
  restoreFocus: boolean;
};

export function destinationOptionEffect(
  holdBlur: boolean,
  event: DestinationOptionEvent,
): DestinationOptionEffect {
  switch (event.type) {
    case 'pointerdown': {
      const touch = event.pointerType === 'touch';
      return {
        preventDefault: !touch,
        holdBlur: touch,
        select: false,
        dismiss: false,
        restoreFocus: false,
      };
    }
    case 'pointerup':
    case 'pointercancel':
      return {
        preventDefault: false,
        holdBlur: false,
        select: false,
        dismiss: false,
        restoreFocus: true,
      };
    case 'mousedown':
      return { preventDefault: true, holdBlur, select: false, dismiss: false, restoreFocus: false };
    case 'click':
      return {
        preventDefault: false,
        holdBlur: false,
        select: true,
        dismiss: false,
        restoreFocus: false,
      };
    case 'keydown': {
      const select = event.key === 'Enter' || event.key === ' ';
      return { preventDefault: select, holdBlur, select, dismiss: false, restoreFocus: false };
    }
    case 'blur':
      return {
        preventDefault: false,
        holdBlur,
        select: false,
        dismiss: !holdBlur,
        restoreFocus: false,
      };
    default: {
      const unreachable: never = event;
      return unreachable;
    }
  }
}

export type ComboboxFocusOwner = 'input' | 'listbox' | 'outside' | 'none';

/** Dopo la selezione il focus va riportato all'input se è finito sulla lista o si è perso. */
export function comboboxFocusOwner<T>(
  active: T | null,
  input: T | null,
  listbox: { contains(node: T | null): boolean } | null,
  lostRoots: readonly T[],
): ComboboxFocusOwner {
  if (active == null || lostRoots.includes(active)) return 'none';
  if (input != null && active === input) return 'input';
  if (listbox?.contains(active)) return 'listbox';
  return 'outside';
}

export function restoresComboboxFocus(owner: ComboboxFocusOwner): boolean {
  return owner === 'listbox' || owner === 'none';
}

export type TouchPointerTrack = {
  pointerId: number;
};

export function beginTouchPointer(pointerId: number): TouchPointerTrack {
  return { pointerId };
}

export type TouchPointerEndType = 'pointerup' | 'pointercancel';

/**
 * Evento che può chiudere il dito.
 * Un letterale diverso da `pointerup` e `pointercancel` diventa `never`.
 * `type: string` resta ammesso perché è il tipo di `PointerEvent`; il valore si controlla nella funzione.
 */
export type TouchPointerEndEvent<T extends string = TouchPointerEndType> = {
  pointerId: number;
  type: string extends T ? T : T extends TouchPointerEndType ? T : never;
};

/** true solo per il pointerup o pointercancel del dito che ha aperto il tracciamento. */
export function touchPointerEnded<T extends string>(
  track: TouchPointerTrack | null,
  event: TouchPointerEndEvent<T>,
): boolean {
  if (event.type !== 'pointerup' && event.type !== 'pointercancel') return false;
  return track != null && track.pointerId === event.pointerId;
}

/** Un commit già in corso nello stesso giro non ne accetta un altro. Dopo il rilascio sì. */
export function canCommit(inFlight: boolean): boolean {
  return !inFlight;
}
