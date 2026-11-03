export const SPONSOR_COVER_REQUIRED_MESSAGE = 'La foto di copertina è obbligatoria.';

export interface SponsorBeforeAccountInput {
  termsAccepted: boolean;
  privacyAccepted: boolean;
  hasPlan: boolean;
  isGuest: boolean;
  username: string;
  password: string;
  confirmPassword: string;
  coverPresent: boolean;
}

/** Controlli locali. Va chiamato prima di registerUser. */
export function validateSponsorBeforeAccount(input: SponsorBeforeAccountInput): string | null {
  if (!input.termsAccepted || !input.privacyAccepted) {
    return 'Devi accettare Termini e Privacy.';
  }
  if (!input.hasPlan) {
    return 'Devi selezionare un piano e una durata.';
  }
  if (input.isGuest) {
    if (!input.username.trim()) return 'Il nome utente è obbligatorio.';
    if (input.password.length < 6) return 'La password deve essere di almeno 6 caratteri.';
    if (input.password !== input.confirmPassword) return 'Le password non coincidono.';
  }
  if (!input.coverPresent) return SPONSOR_COVER_REQUIRED_MESSAGE;
  return null;
}

export function sponsorRegistrationFailureMessage(error: string | null | undefined): string {
  return error?.trim() || 'Registrazione fallita.';
}

/** Dopo l'autenticazione l'upload può fallire: il messaggio non finge che non sia successo nulla. */
export function sponsorUploadFailureMessage(accountCreated: boolean): string {
  if (accountCreated) {
    return 'Account creato. La copertina non è stata salvata e la candidatura non è stata inviata. Accedi e riprova dal modulo.';
  }
  return 'La copertina non è stata salvata. La candidatura non è stata inviata.';
}
