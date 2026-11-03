import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SPONSOR_COVER_REQUIRED_MESSAGE,
  sponsorRegistrationFailureMessage,
  sponsorUploadFailureMessage,
  validateSponsorBeforeAccount,
} from './sponsorSubmitGuards';

const readyGuest = {
  termsAccepted: true,
  privacyAccepted: true,
  hasPlan: true,
  isGuest: true,
  username: 'ospite',
  password: 'segreto',
  confirmPassword: 'segreto',
  coverPresent: true,
};

test('ospite senza copertina è bloccato prima della registrazione', () => {
  assert.equal(
    validateSponsorBeforeAccount({ ...readyGuest, coverPresent: false }),
    SPONSOR_COVER_REQUIRED_MESSAGE,
  );
});

test('ospite con copertina supera i controlli locali', () => {
  assert.equal(validateSponsorBeforeAccount(readyGuest), null);
});

test('utente già autenticato senza copertina è bloccato', () => {
  assert.equal(
    validateSponsorBeforeAccount({
      ...readyGuest,
      isGuest: false,
      username: '',
      password: '',
      confirmPassword: '',
      coverPresent: false,
    }),
    SPONSOR_COVER_REQUIRED_MESSAGE,
  );
});

test('il fallimento dell upload dopo la registrazione dice che l account esiste', () => {
  assert.match(sponsorUploadFailureMessage(true), /Account creato/);
  assert.doesNotMatch(sponsorUploadFailureMessage(false), /Account creato/);
});

test('l errore di registrazione resta il messaggio del servizio', () => {
  assert.equal(sponsorRegistrationFailureMessage('Email già usata'), 'Email già usata');
  assert.equal(sponsorRegistrationFailureMessage('  '), 'Registrazione fallita.');
  assert.equal(sponsorRegistrationFailureMessage(null), 'Registrazione fallita.');
});
