import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  beginTouchPointer,
  canCommit,
  comboboxFocusOwner,
  type DestinationOptionEvent,
  destinationOptionEffect,
  restoresComboboxFocus,
  type TouchPointerEndEvent,
  type TouchPointerTrack,
  touchPointerEnded,
} from './plannerOptionGesture';

type EndEventType<T extends string> = TouchPointerEndEvent<T>['type'];
type IsPointerEnd<T extends string> = [EndEventType<T>] extends [never] ? false : true;

function acceptsPointerEnd<T extends string>(type: IsPointerEnd<T> extends true ? T : never): T {
  return type;
}

function rejectsPointerEnd<T extends string>(type: IsPointerEnd<T> extends false ? T : never): T {
  return type;
}

type SimEvent =
  | { type: 'pointerdown'; pointerType: string; pointerId: number }
  | { type: 'pointerup'; pointerId: number }
  | { type: 'pointercancel'; pointerId: number }
  | { type: 'mousedown' }
  | { type: 'click' }
  | { type: 'keydown'; key: string }
  | { type: 'blur' }
  | { type: 'detach' }
  | { type: 'release-commit' };

type Sim = {
  holdBlur: boolean;
  track: TouchPointerTrack | null;
  listening: boolean;
  selections: number;
  dismissed: boolean;
  prevented: string[];
  /** Quante volte il gesto chiede il ripristino. Non sposta un focus reale. */
  focusRestores: number;
  inFlight: boolean;
  rejectedCommits: number;
};

/**
 * Stessi passi dei handler: il listener di pointerup/pointercancel esiste solo
 * per il dito tracciato. detach toglie il listener senza ripristinare il focus
 * e senza selezionare. Non monta il DOM e non chiama focus().
 */
function run(events: SimEvent[]): Sim {
  const sim: Sim = {
    holdBlur: false,
    track: null,
    listening: false,
    selections: 0,
    dismissed: false,
    prevented: [],
    focusRestores: 0,
    inFlight: false,
    rejectedCommits: 0,
  };
  for (const event of events) apply(sim, event);
  return sim;
}

function apply(sim: Sim, event: SimEvent) {
  if (event.type === 'detach') {
    sim.listening = false;
    sim.track = null;
    sim.holdBlur = false;
    return;
  }
  if (event.type === 'release-commit') {
    sim.inFlight = false;
    return;
  }
  if (event.type === 'pointerup' || event.type === 'pointercancel') {
    if (!sim.listening || !touchPointerEnded(sim.track, event)) return;
    sim.listening = false;
    sim.track = null;
    const ended = destinationOptionEffect(sim.holdBlur, { type: event.type });
    if (ended.preventDefault) sim.prevented.push(event.type);
    if (ended.restoreFocus && !ended.preventDefault) sim.focusRestores += 1;
    if (ended.select) acceptCommit(sim);
    if (ended.dismiss) sim.dismissed = true;
    sim.holdBlur = ended.holdBlur;
    return;
  }
  if (event.type === 'pointerdown') {
    sim.listening = false;
    sim.track = null;
    const effect = destinationOptionEffect(sim.holdBlur, {
      type: 'pointerdown',
      pointerType: event.pointerType,
    });
    if (effect.preventDefault) sim.prevented.push('pointerdown');
    sim.holdBlur = effect.holdBlur;
    if (effect.holdBlur) {
      sim.track = beginTouchPointer(event.pointerId);
      sim.listening = true;
    }
    return;
  }
  const gesture = toGesture(event);
  const effect = destinationOptionEffect(sim.holdBlur, gesture);
  if (effect.preventDefault) sim.prevented.push(event.type);
  if (effect.restoreFocus && !effect.preventDefault) sim.focusRestores += 1;
  if (effect.select) acceptCommit(sim);
  if (effect.dismiss) sim.dismissed = true;
  sim.holdBlur = effect.holdBlur;
}

function acceptCommit(sim: Sim) {
  if (!canCommit(sim.inFlight)) {
    sim.rejectedCommits += 1;
    return;
  }
  sim.inFlight = true;
  sim.selections += 1;
}

function toGesture(
  event: Exclude<
    SimEvent,
    { type: 'pointerdown' | 'pointerup' | 'pointercancel' | 'detach' | 'release-commit' }
  >,
): DestinationOptionEvent {
  return event;
}

const input = { id: 'input' };
const option = { id: 'option' };
const body = { id: 'body' };
const root = { id: 'html' };
const outside = { id: 'outside' };
const listbox = { contains: (node: unknown) => node === option };
const lostRoots = [body, root];

test('il tap touch seleziona una volta col click e chiede il ripristino del focus al pointerup', () => {
  const tap = run([
    { type: 'pointerdown', pointerType: 'touch', pointerId: 1 },
    { type: 'mousedown' },
    { type: 'pointerup', pointerId: 1 },
    { type: 'click' },
  ]);
  assert.equal(tap.selections, 1);
  assert.equal(tap.rejectedCommits, 0);
  assert.equal(tap.focusRestores, 1);
  assert.equal(tap.listening, false);
  assert.equal(tap.holdBlur, false);
  assert.deepEqual(tap.prevented, ['mousedown']);
});

test('pointerup e pointercancel non selezionano e chiedono il ripristino del focus', () => {
  // Senza DOM il test vede solo il tipo dell'evento, senza movimento né bersaglio.
  for (const end of ['pointerup', 'pointercancel'] as const) {
    const gesture = run([
      { type: 'pointerdown', pointerType: 'touch', pointerId: 4 },
      { type: 'mousedown' },
      { type: end, pointerId: 4 },
    ]);
    assert.equal(gesture.selections, 0, end);
    assert.equal(gesture.focusRestores, 1, end);
    assert.equal(gesture.dismissed, false, end);
    assert.equal(gesture.listening, false, end);
    assert.equal(gesture.prevented.includes(end), false, end);
  }
});

test('il blur chiude la lista solo quando il dito non è giù', () => {
  const during = run([
    { type: 'pointerdown', pointerType: 'touch', pointerId: 1 },
    { type: 'blur' },
  ]);
  assert.equal(during.dismissed, false);
  assert.equal(during.selections, 0);
  assert.equal(during.listening, true);

  const afterRelease = run([
    { type: 'pointerdown', pointerType: 'touch', pointerId: 1 },
    { type: 'pointerup', pointerId: 1 },
    { type: 'blur' },
  ]);
  assert.equal(afterRelease.dismissed, true);
  assert.equal(afterRelease.selections, 0);
  assert.equal(afterRelease.focusRestores, 1);
});

test("Invio e Spazio sull'opzione selezionano una volta, le altre chiavi no", () => {
  assert.equal(run([{ type: 'keydown', key: 'Enter' }]).selections, 1);
  assert.equal(run([{ type: 'keydown', key: ' ' }]).selections, 1);
  assert.equal(run([{ type: 'keydown', key: 'ArrowDown' }]).selections, 0);
  assert.equal(run([{ type: 'keydown', key: 'Escape' }]).selections, 0);
  assert.deepEqual(run([{ type: 'keydown', key: 'Enter' }]).prevented, ['keydown']);
});

test('un click senza pointerdown seleziona una volta', () => {
  const click = run([{ type: 'click' }]);
  assert.equal(click.selections, 1);
  assert.equal(click.focusRestores, 0);
  assert.equal(click.listening, false);
});

test('dopo pointerup o pointercancel un click successivo seleziona ancora', () => {
  for (const end of ['pointerup', 'pointercancel'] as const) {
    const later = run([
      { type: 'pointerdown', pointerType: 'touch', pointerId: 3 },
      { type: end, pointerId: 3 },
      { type: 'click' },
    ]);
    assert.equal(later.selections, 1, end);
    assert.equal(later.rejectedCommits, 0, end);
    assert.equal(later.focusRestores, 1, end);
  }
});

test('mouse e penna non aprono un listener touch e selezionano una volta col click', () => {
  for (const pointerType of ['mouse', 'pen']) {
    const gesture = run([
      { type: 'pointerdown', pointerType, pointerId: 8 },
      { type: 'mousedown' },
      { type: 'pointerup', pointerId: 8 },
      { type: 'click' },
    ]);
    assert.equal(gesture.selections, 1, pointerType);
    assert.equal(gesture.listening, false, pointerType);
    assert.equal(gesture.focusRestores, 0, pointerType);
    assert.deepEqual(gesture.prevented, ['pointerdown', 'mousedown'], pointerType);
  }
});

test('lo stesso gesto non seleziona due volte; un commit già in corso rifiuta il successivo', () => {
  const once = run([
    { type: 'pointerdown', pointerType: 'touch', pointerId: 1 },
    { type: 'pointerup', pointerId: 1 },
    { type: 'click' },
    { type: 'click' },
  ]);
  assert.equal(once.selections, 1);
  assert.equal(once.rejectedCommits, 1);

  const later = run([{ type: 'click' }, { type: 'release-commit' }, { type: 'click' }]);
  assert.equal(later.selections, 2);
  assert.equal(later.rejectedCommits, 0);
});

test('solo pointerup e pointercancel chiudono il dito, e solo con lo stesso pointerId', () => {
  const track = beginTouchPointer(1);
  assert.equal(acceptsPointerEnd('pointerup'), 'pointerup');
  assert.equal(acceptsPointerEnd('pointercancel'), 'pointercancel');
  assert.equal(rejectsPointerEnd('click'), 'click');
  assert.equal(rejectsPointerEnd('pointerdown'), 'pointerdown');
  assert.equal(rejectsPointerEnd('mousedown'), 'mousedown');
  assert.equal(rejectsPointerEnd('pointermove'), 'pointermove');

  const domEvent = (type: string, pointerId: number): { type: string; pointerId: number } => ({
    type,
    pointerId,
  });
  for (const type of ['click', 'pointerdown', 'mousedown', 'pointermove']) {
    assert.equal(touchPointerEnded(track, domEvent(type, 1)), false, type);
  }
  assert.equal(touchPointerEnded(track, domEvent('pointerup', 1)), true);
  assert.equal(touchPointerEnded(track, domEvent('pointercancel', 1)), true);
  assert.equal(touchPointerEnded(track, domEvent('pointerup', 2)), false);
  assert.equal(touchPointerEnded(null, domEvent('pointerup', 1)), false);
});

test('il listener segue il pointerId, si sostituisce e si stacca senza selezionare', () => {
  const ignored = run([
    { type: 'pointerdown', pointerType: 'touch', pointerId: 1 },
    { type: 'pointerup', pointerId: 2 },
  ]);
  assert.equal(ignored.listening, true);
  assert.equal(ignored.selections, 0);
  assert.equal(ignored.focusRestores, 0);
  assert.equal(touchPointerEnded(ignored.track, { type: 'pointerup', pointerId: 2 }), false);
  assert.equal(touchPointerEnded(ignored.track, { type: 'pointerup', pointerId: 1 }), true);

  const replaced = run([
    { type: 'pointerdown', pointerType: 'touch', pointerId: 1 },
    { type: 'pointerdown', pointerType: 'touch', pointerId: 2 },
    { type: 'pointerup', pointerId: 1 },
    { type: 'pointercancel', pointerId: 2 },
  ]);
  assert.equal(replaced.selections, 0);
  assert.equal(replaced.focusRestores, 1);
  assert.equal(replaced.listening, false);

  const detached = run([
    { type: 'pointerdown', pointerType: 'touch', pointerId: 5 },
    { type: 'detach' },
    { type: 'pointerup', pointerId: 5 },
    { type: 'pointercancel', pointerId: 5 },
  ]);
  assert.equal(detached.listening, false);
  assert.equal(detached.track, null);
  assert.equal(detached.selections, 0);
  assert.equal(detached.focusRestores, 0);
  assert.equal(detached.holdBlur, false);
});

test('il ripristino del focus riguarda la lista o il focus perso, non un controllo esterno', () => {
  assert.equal(restoresComboboxFocus(comboboxFocusOwner(option, input, listbox, lostRoots)), true);
  assert.equal(restoresComboboxFocus(comboboxFocusOwner(null, input, listbox, lostRoots)), true);
  assert.equal(restoresComboboxFocus(comboboxFocusOwner(body, input, listbox, lostRoots)), true);
  assert.equal(restoresComboboxFocus(comboboxFocusOwner(root, input, listbox, lostRoots)), true);
  assert.equal(restoresComboboxFocus(comboboxFocusOwner(input, input, listbox, lostRoots)), false);
  assert.equal(
    restoresComboboxFocus(comboboxFocusOwner(outside, input, listbox, lostRoots)),
    false,
  );
});
