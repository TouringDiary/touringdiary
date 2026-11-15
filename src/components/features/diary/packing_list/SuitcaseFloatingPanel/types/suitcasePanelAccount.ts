/**
 * Account autenticato del pannello valigia.
 * Il guest resta `null`: la presenza dell'oggetto è il segnale di sessione autenticata.
 * Non è l'utente di dominio né l'utente Auth di Supabase.
 */
export type SuitcasePanelAccount = {
  id: string;
};
