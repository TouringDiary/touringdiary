import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  beginReportRequest,
  createReportScope,
  decideReportLookup,
  publishReportScope,
  type ReportRequest,
  type ReportScope,
  retireReportScope,
} from './cultureCornerReportRequest';

function beginOpen(
  scope: ReportScope,
  request: { personId: string; cityId: string },
): { scope: ReportScope; request: ReportRequest } {
  const begun = beginReportRequest(scope, request);
  assert.equal(begun.ok, true);
  if (!begun.ok) throw new Error('scope aperto atteso');
  return begun;
}

test('una richiesta valida resta apribile, anche senza assignment', () => {
  let scope = publishReportScope(createReportScope(), {
    isOpen: true,
    personId: 'p1',
    cityId: 'c1',
  });
  const begun = beginOpen(scope, { personId: 'p1', cityId: 'c1' });
  scope = begun.scope;
  assert.deepEqual(
    decideReportLookup({
      scope,
      request: begun.request,
      failed: false,
      personId: 'p1',
      imageUrl: 'https://cdn.example/a.jpg',
      assignmentId: null,
    }),
    { status: 'open', assignmentId: null },
  );
});

test('chiusura, personaggio, città e nuova richiesta invalidano la precedente', () => {
  let scope = publishReportScope(createReportScope(), {
    isOpen: true,
    personId: 'p1',
    cityId: 'c1',
  });
  const first = beginOpen(scope, { personId: 'p1', cityId: 'c1' });
  scope = first.scope;

  scope = publishReportScope(scope, { isOpen: false, personId: 'p1', cityId: 'c1' });
  assert.equal(
    decideReportLookup({
      scope,
      request: first.request,
      failed: false,
      personId: 'p1',
      imageUrl: 'https://cdn.example/a.jpg',
      assignmentId: 'a1',
    }).status,
    'ignore',
  );

  scope = publishReportScope(scope, { isOpen: true, personId: 'p2', cityId: 'c1' });
  const second = beginOpen(scope, { personId: 'p2', cityId: 'c1' });
  scope = second.scope;
  scope = publishReportScope(scope, { isOpen: true, personId: 'p2', cityId: 'c2' });
  assert.equal(
    decideReportLookup({
      scope,
      request: second.request,
      failed: false,
      personId: 'p2',
      imageUrl: 'https://cdn.example/a.jpg',
      assignmentId: 'a2',
    }).status,
    'ignore',
  );

  scope = publishReportScope(scope, { isOpen: true, personId: 'p2', cityId: 'c2' });
  const older = beginOpen(scope, { personId: 'p2', cityId: 'c2' });
  const newer = beginOpen(older.scope, { personId: 'p2', cityId: 'c2' });
  assert.equal(
    decideReportLookup({
      scope: newer.scope,
      request: older.request,
      failed: false,
      personId: 'p2',
      imageUrl: 'https://cdn.example/a.jpg',
      assignmentId: 'a2',
    }).status,
    'ignore',
  );
  assert.equal(
    decideReportLookup({
      scope: newer.scope,
      request: newer.request,
      failed: false,
      personId: 'p2',
      imageUrl: 'https://cdn.example/a.jpg',
      assignmentId: 'a2',
    }).status,
    'open',
  );
});

test('Strict Mode: cleanup e secondo publish lasciano valida solo una richiesta successiva', () => {
  let scope = publishReportScope(createReportScope(), {
    isOpen: true,
    personId: 'p1',
    cityId: 'c1',
  });
  scope = retireReportScope(scope);
  scope = publishReportScope(scope, { isOpen: true, personId: 'p1', cityId: 'c1' });
  const begun = beginOpen(scope, { personId: 'p1', cityId: 'c1' });
  assert.equal(
    decideReportLookup({
      scope: begun.scope,
      request: begun.request,
      failed: false,
      personId: 'p1',
      imageUrl: 'https://cdn.example/a.jpg',
      assignmentId: 'a1',
    }).status,
    'open',
  );
  const retired = retireReportScope(begun.scope);
  assert.equal(
    decideReportLookup({
      scope: retired,
      request: begun.request,
      failed: false,
      personId: 'p1',
      imageUrl: 'https://cdn.example/a.jpg',
      assignmentId: 'a1',
    }).status,
    'ignore',
  );
});

test('errore di lettura e dati incompleti non aprono; la richiesta superata non mostra errore', () => {
  let scope = publishReportScope(createReportScope(), {
    isOpen: true,
    personId: 'p1',
    cityId: 'c1',
  });
  const begun = beginOpen(scope, { personId: 'p1', cityId: 'c1' });
  scope = begun.scope;
  assert.equal(
    decideReportLookup({
      scope,
      request: begun.request,
      failed: true,
      personId: 'p1',
      imageUrl: 'https://cdn.example/a.jpg',
      assignmentId: null,
    }).status,
    'error',
  );
  assert.equal(
    decideReportLookup({
      scope,
      request: begun.request,
      failed: false,
      personId: 'p1',
      imageUrl: '   ',
      assignmentId: 'a1',
    }).status,
    'error',
  );
  assert.equal(
    decideReportLookup({
      scope,
      request: begun.request,
      failed: false,
      personId: 'p1',
      imageUrl: 'https://cdn.example/a.jpg',
      assignmentId: '  ',
    }).status,
    'error',
  );
  scope = publishReportScope(scope, { isOpen: false, personId: 'p1', cityId: 'c1' });
  assert.equal(
    decideReportLookup({
      scope,
      request: begun.request,
      failed: true,
      personId: 'p1',
      imageUrl: 'https://cdn.example/a.jpg',
      assignmentId: null,
    }).status,
    'ignore',
  );
});

test('uno scope chiuso o non corrispondente non diventa una richiesta valida', () => {
  const closed = publishReportScope(createReportScope(), {
    isOpen: false,
    personId: 'p1',
    cityId: 'c1',
  });
  const refusedClosed = beginReportRequest(closed, { personId: 'p1', cityId: 'c1' });
  assert.equal(refusedClosed.ok, false);
  assert.deepEqual(refusedClosed.scope, closed);

  const open = publishReportScope(closed, { isOpen: true, personId: 'p1', cityId: 'c1' });
  const otherPerson = beginReportRequest(open, { personId: 'p2', cityId: 'c1' });
  assert.equal(otherPerson.ok, false);
  assert.deepEqual(otherPerson.scope, open);
  const otherCity = beginReportRequest(open, { personId: 'p1', cityId: 'c2' });
  assert.equal(otherCity.ok, false);
  assert.deepEqual(otherCity.scope, open);

  const accepted = beginReportRequest(open, { personId: 'p1', cityId: 'c1' });
  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;
  assert.equal(accepted.scope.isOpen, true);
  assert.equal(accepted.scope.personId, 'p1');
  assert.equal(accepted.scope.cityId, 'c1');
  assert.equal(
    decideReportLookup({
      scope: accepted.scope,
      request: accepted.request,
      failed: false,
      personId: 'p1',
      imageUrl: 'https://cdn.example/a.jpg',
      assignmentId: 'a1',
    }).status,
    'open',
  );
});
