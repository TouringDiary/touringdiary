import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  describeNewPeopleFailure,
  isUnconfirmedPersonSave,
  matchPeopleByNormalizedName,
  maxOrderIndex,
} from './peopleInsertAccounting';

test('un inserimento senza id non è un rollback riuscito', () => {
  const described = describeNewPeopleFailure({
    updatesSaved: 2,
    skipped: 1,
    discarded: 0,
    confirmedNotRemoved: 0,
    unconfirmedInsert: true,
    rollbackConfirmed: false,
    detail: 'id assente',
  });
  assert.equal(described.persistedCount, 2);
  assert.match(described.message, /non confermabile/);
  assert.equal(described.message.includes('rollback dei nuovi inserimenti è riuscito'), false);
  assert.match(
    described.message,
    /Aggiornamenti esistenti restano|aggiornamenti esistenti restano/i,
  );
});

test('gli id confermati non rimossi restano nel conteggio', () => {
  const described = describeNewPeopleFailure({
    updatesSaved: 1,
    skipped: 0,
    discarded: 0,
    confirmedNotRemoved: 2,
    unconfirmedInsert: true,
    rollbackConfirmed: false,
    detail: 'delete failed',
  });
  assert.equal(described.persistedCount, 3);
  assert.match(described.message, /non rimossi: 2/);
  assert.match(described.message, /non è stato cancellato/);
});

test('il rollback dei soli id confermati è distinto da un esito non confermabile', () => {
  const described = describeNewPeopleFailure({
    updatesSaved: 0,
    skipped: 0,
    discarded: 1,
    confirmedNotRemoved: 0,
    unconfirmedInsert: false,
    rollbackConfirmed: true,
    detail: '',
  });
  assert.equal(described.persistedCount, 0);
  assert.match(described.message, /id confermato è riuscito/);
  const unconfirmedRollback = describeNewPeopleFailure({
    updatesSaved: 1,
    skipped: 0,
    discarded: 0,
    confirmedNotRemoved: 0,
    unconfirmedInsert: false,
    rollbackConfirmed: false,
    detail: '',
  });
  assert.equal(unconfirmedRollback.persistedCount, 1);
  assert.match(unconfirmedRollback.message, /non è confermato/);
  assert.equal(unconfirmedRollback.message.includes('è riuscito'), false);
  assert.equal(isUnconfirmedPersonSave(new Error('db down')), false);
  assert.equal(
    isUnconfirmedPersonSave(
      new Error('save_city_person_with_image_assignment non ha restituito un id persona valido.'),
    ),
    true,
  );
});

test('orderIndex ignora valori non interi o non sicuri', () => {
  assert.equal(maxOrderIndex([1.5, -1, Number.MAX_SAFE_INTEGER + 1, 4]), 4);
  assert.equal(maxOrderIndex([]), 0);
});

test('il matching distingue assenza, unicità, ambiguità e id mancante', () => {
  const people = [
    { id: 'a', name: 'Ada Lovelace' },
    { id: 'b', name: '  ada   lovelace ' },
    { id: '', name: 'Nino Bixio' },
    { id: 'c', name: 'Carlo Levi' },
  ];
  const none = matchPeopleByNormalizedName(people, 'Inesistente');
  assert.equal(none.status, 'none');
  const ambiguous = matchPeopleByNormalizedName(people, 'Ada Lovelace');
  assert.equal(ambiguous.status, 'ambiguous');
  if (ambiguous.status === 'ambiguous') assert.equal(ambiguous.count, 2);
  const unconfirmed = matchPeopleByNormalizedName(people, 'Nino Bixio');
  assert.equal(unconfirmed.status, 'unconfirmed');
  const unique = matchPeopleByNormalizedName(people, 'Carlo Levi');
  assert.equal(unique.status, 'unique');
  if (unique.status === 'unique') assert.equal(unique.person.id, 'c');
});
