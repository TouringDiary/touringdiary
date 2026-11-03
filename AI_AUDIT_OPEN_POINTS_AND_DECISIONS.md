# Registro dei punti aperti — audit e decisioni

Ultimo aggiornamento: 14 ottobre 2026. Le sezioni A–C sotto restano l'audit del 12 ottobre. Lo stato del mattino del 13 è nel capitolo «Chiusura 13 ottobre 2026». Dove la sera del 13 contraddice quel capitolo, vale il capitolo «Sera 13 ottobre 2026». Il deploy Namecheap non è partito: vedi il capitolo del 14 ottobre.

---

## 14 ottobre 2026 — entrypoint di produzione, deploy non eseguito

Preparazione solo nel repository. Nessuna app creata nel cPanel, nessun upload, nessun DNS, nessun SMTP, nessun recupero password.

Fatto nel codice:

- `server/createApp.ts` registra gli stessi endpoint `/api` e il CORS già presente. In produzione serve `dist` e, solo per le route frontend, `index.html`. Un path `/api` senza route risponde 404 JSON. Un file statico mancante risponde 404 vuoto.
- `server/index.ts` resta l'avvio di sviluppo (`npm run dev:server`, `tsx`). Vite è un import dinamico ed entra solo se `NODE_ENV` non è `production`.
- `server/production.ts` non importa Vite. `npm run build:server` scrive `app.js`, lo startup `NAME.js` per cPanel. Express, CORS, dotenv e `@supabase/supabase-js` restano dipendenze esterne.
- `SUPABASE_SERVICE_ROLE_KEY` è letta da `process.env` dentro il bundle server. Il nome non compare in `src`. Nel `app.js` generato non c'è un JWT inline.

Porta e host, verificati sulle fonti pubbliche, non sul pannello:

- Phusion, reverse port binding: con un solo `http.Server`, `listen()` è obbligatorio; il numero di porta TCP viene ignorato e sostituito da un socket Unix. `listen('passenger')` vale solo se ci sono più server. Qui c'è un solo server e una sola `listen`, senza hostname.
- Il global `PhusionPassenger` non è stato osservato su Namecheap e non è usato per scegliere l'indirizzo. Un bind fisso su `127.0.0.1` è stato rimosso: se il selettore non aggancia `listen()`, quel bind può restare irraggiungibile dal proxy.
- Namecheap, «How to work with Node.js App» (10 ottobre 2025): startup in formato `NAME.js`, variabili nel pannello. Non indica un hostname.
- In produzione `listen` non riceve un hostname. In sviluppo `server/index.ts` passa `127.0.0.1`, come l'avvio precedente. Se `PORT` manca, la porta locale è 3000. Se `PORT` è presente ma non è un intero tra 1 e 65535, l'avvio termina senza log di ascolto. Una prova del bundle, avviato da una cartella esterna al repository, è rimasta in ascolto su `0.0.0.0:3219` e su `[::]:3219`. Lo sviluppo sulla porta 3222 è rimasto su `127.0.0.1`. Che Passenger sullo Stellar aggancio davvero `listen` non è verificabile da qui.

`server/loadEnv.ts` carica `.env` una volta, prima della lettura di `VITE_SUPABASE_URL`, e non lo carica se un segmento del percorso di lavoro è `public`, `public_html`, `www` o `dist`. `server/production.ts` imposta sempre `TD_RUNTIME=production-bundle` e `NODE_ENV=production` dopo il caricamento e prima di importare l'app. Un `NODE_ENV` del pannello assente, errato o uguale a `Development` non riapre `/api/dev/login`: la route lo rifiuta a ogni richiesta con 403, prima di leggere l'email. In sviluppo (`tsx`, senza quel runtime) il corpo vuoto resta 400. Il pulsante nel modale è compilato solo con `import.meta.env.DEV`. La modalità sul pannello non è stata controllata sull'host.

Prova locale del 14 ottobre, sul `dist` prodotto da `npm run build`, senza chiamate a Supabase: `GET /api/health` 200; `GET` e `POST /api/nonesiste` 404 JSON; `POST /api/dev/login` 403; `OPTIONS /api/health` 204; `HEAD` e `GET /europa/italia/campania` HTML (`HEAD` con corpo vuoto); `POST` sulla stessa route frontend 404 vuoto; `GET /assets/index-Dlf-iQYy.css` 200; `GET /assets/mancante.js` 404 vuoto. Con `dist/index.html` spostato fuori, la stessa route frontend ha risposto 503 `text/plain` (`Frontend build non disponibile.`) e, dopo il ripristino del file, di nuovo 200. `PORT=abc` è terminato con codice 1, dopo il messaggio di porta non valida e senza log di ascolto. Un `app.js` assente e un `app.js` non allineato a `server/loadEnv.ts` sono terminati con codice 1 prima di `listen`. Lo stesso 404 JSON per `/api/nonesiste` risponde anche da `tsx server/index.ts`. In sviluppo `POST /api/dev/login` con corpo vuoto risponde 400 e la pagina geografica contiene `/@vite/client`. `npm run dev` sulla porta 5200 rispondeva 200. I processi di prova sono stati spenti. Il secondo Vite, avviato mentre `npm run dev` era già acceso, ha segnalato la porta HMR 24678 già occupata e ha comunque servito le pagine.

`npm run build:server` scrive `app.js` solo dopo i controlli sul metafile di esbuild: import dinamico di `createApp`, niente Vite, dipendenze esterne presenti in `dependencies`. Una build ripetuta senza cambiare le sorgenti produce gli stessi byte. `npm start` è `node scripts/start-server.mjs`: se `app.js` manca, termina prima dell'ascolto. All'avvio `app.js` imposta la directory di lavoro sulla cartella che contiene il file, poi confronta l'hash delle 19 sorgenti incluse nel bundle. Se un file manca o è diverso, termina prima di `listen`. Le dipendenze esterne del bundle sono `express`, `cors`, `dotenv` e `@supabase/supabase-js`. `esbuild` 0.27.4 è dipendenza diretta di sviluppo, uguale nel lockfile. `typecheck:server` non sostituisce `npm run check`.

In produzione il CORS non riflette alcuna origine, nemmeno `http://localhost` e `http://127.0.0.1`. Una richiesta same-origin non ha bisogno di `Access-Control-Allow-Origin`: frontend e API escono dallo stesso processo. In sviluppo le origini locali e le altre restano consentite; per quelle non locali c'è un avviso. `chrome-error://chromewebdata` non è un'eccezione. Il frontend invia il token Supabase nell'header `Authorization`, non in un cookie. Il server Express non imposta cookie. L'origine pubblica di produzione non è nel repository: un frontend su un host diverso dall'API non è stato autorizzato. Il CORS non è la protezione delle route amministrative: senza Bearer, `/api/admin` risponde 401.

Questa macchina ha eseguito i test con Node v24.13.0. Il bundle dichiara `target: node22`. Node 22.23.3 non è stato avviato qui.

`npm run typecheck:server` è stato rieseguito dopo la correzione in `server/routes/admin.routes.ts`: lo stato e il badge della città passano dalle stesse liste già usate da `cityAdminService`. L'esito è 0. Prima della correzione il comando usciva 2 sulle righe 181 e 232.

Il deploy non è pronto. `GET /api/bootstrap/test-accounts` usa lo stesso cancello del login rapido e nel bundle risponde 403. `GET /api/bootstrap/all` e `GET /api/partner-integrations` non restituiscono `access_key` e `secret_key`. Anche `GET /api/admin/partner-integrations` le rimuove prima della risposta: il pannello mostra i campi password vuoti e scrive che un campo vuoto conserva la credenziale già salvata. Il salvataggio resta `PUT /api/admin/partner-integrations`, dopo l'autenticazione amministrativa, e unisce i segreti vuoti a quelli già memorizzati. `saveSetting` rifiuta la chiave `partner_integrations`, così la cache redatta non può riscriverla. Il client non seleziona più quella riga da PostgREST: né il fallback di `loadGlobalCache`, né `getSettings`, né `getSetting`, né `partnerIntegrationService`. Se il bootstrap API non è disponibile, la chiave non viene inserita in cache: l'assenza resta distinta da una configurazione vuota. Il pannello della scheda si apre lo stesso e legge solo `GET /api/admin/partner-integrations`. `getAiAdminData` e `getGlobalSettings` escludono la chiave dalla select. Un URL prodotto Amazon resta sullo stesso marketplace: ricerca e vetrina Store diventano `/dp/{id}`, un percorso che ha già `/dp/` sostituisce solo l'identificativo. HTTP e HTTPS sono gli unici protocolli accettati dai builder. La PUT rifiuta gli array, risponde 404 se la riga non c'è e non fa INSERT. La creazione utente non tratta un errore di lettura del profilo come assenza e non risponde successo se l'upsert del profilo fallisce; l'utente Auth già creato non viene cancellato. `loadServerEnv` è l'unico caricamento di `.env`, dalla directory di lavoro, senza sovrascrivere variabili già presenti. L'aggancio di Passenger non è verificato sull'host. La lettura e la scrittura della riga non sono atomiche: due salvataggi contemporanei possono perdere un aggiornamento. Non è stata aggiunta una RPC. La policy `global_settings_public_read` (`USING (true)` per `anon` e `authenticated`) è nel file di migration del repository e non è stata verificata sul database remoto. Una lettura diretta della tabella, fuori dall'applicazione, può ancora ottenere la riga intera. Chiuderla richiede una decisione su RLS o sullo spostamento delle credenziali. Query di sola lettura, da eseguire fuori da questo repository e senza selezionare `value` di `partner_integrations`: `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('global_settings', 'news_ticker', 'loading_tips') ORDER BY table_name, ordinal_position;` e `SELECT polname, polcmd, pg_get_expr(polqual, polrelid) AS using_expr, pg_get_expr(polwithcheck, polrelid) AS check_expr FROM pg_policy WHERE polrelid = 'public.global_settings'::regclass;`. Privilegi, sempre senza leggere `value`: `SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = 'global_settings' ORDER BY grantee, privilege_type;`. `GET /api/bootstrap/content` continua a usare `select('*')` su `news_ticker` e `loading_tips`: le colonne non sono state ristrette perché lo schema remoto non è stato letto. Gli errori di quelle route pubbliche non includono l'oggetto restituito da Supabase. Gli input di stato, badge e nome città già rifiutati dai servizi con i messaggi `Invalid status`, `Invalid city status`, `Invalid city badge`, `City ID mismatch` e `City name is required` rispondono 400; gli altri errori di quelle route restano 500. `npm run test:publication-gates` il 14 ottobre, dopo queste correzioni: 15 test nel primo processo, 1 sulle route amministrative con client simulato, 1 senza chiave di servizio, 1 senza URL o chiave anonima, tutti passati. `dist/index.html` è stato ripristinato. `npm run typecheck:server` esce 0. `npm run typecheck` esce 2 per errori preesistenti su `RefObject` e campi `string | null`, non sui file di questa review. Sul pannello restano da confermare: Node 22.23.3, startup `app.js`, la root dell'applicazione con `app.js`, `dist` e le sorgenti incluse nel timbro di quella build (se mancano o sono diverse, `app.js` termina prima di `listen`), variabili d'ambiente nell'applicazione e non in un `.env` sotto la web root, e che il sito risponda dopo l'aggancio di `listen`. `SUPABASE_SERVICE_ROLE_KEY` assente non blocca l'avvio: `/api/health` risponde 200. Le funzioni che usano il client amministrativo rispondono 500, senza sostituire la chiave anonima e senza includere la chiave nel messaggio. `/api/admin` senza la chiave risponde 500 `Missing SUPABASE_SERVICE_ROLE_KEY.`; con la chiave e senza Bearer resta 401. Lo slug di città senza chiave risponde 500, non più 400 «Slug non valido». Il favicon, se la chiave manca, continua a leggere l'impostazione con il client anonimo. SMTP e recupero password restano non configurati. Il link «Recupera password?» in `AuthModal.tsx` è `href="#"` preesistente e non è stato modificato. Gli avvisi schema JSON su `package.json` e `tsconfig.server.json` dipendono dal download degli schemi nell'editor: i due file non hanno `$schema` e non sono stati modificati per questo.

---

## Sera 13 ottobre 2026 — Porta un Amico, profili, rifiuto sponsor, login rapido, recupero password

Nessuna migration è stata applicata. Nessun riscatto, nessun accredito, nessun rifiuto sponsor e nessun accesso con account reale sono stati eseguiti. Il database remoto non è stato modificato.

### Scadenza dei crediti — decisione applicata

Verificato nel repository, non sul database remoto.

- Non esiste un'impostazione di piattaforma che dica «i crediti AI scadono dopo N giorni».
- `get_current_ai_quota` (migration `20260530120000`) conta una riga solo se `expires_at > now()`. Il secchio bonus è `source = bonus`. Il secchio extra è tutto il resto, sempre con data futura.
- `consume_ai_credits` (migration `20260531120000`) scala una riga solo se `expires_at > now()`, dalla data più vicina.
- Una riga con `expires_at` vuoto non entra nel saldo e non viene consumata.
- I 365 giorni compaiono solo dentro l'acquisto (`supabase/functions/_shared/credits.ts`, fonte `purchase`) e dentro `grant_admin_ai_credits` (fonte `bonus`). Non sono una regola da copiare su una fonte nuova.
- `grant_admin_ai_credits` non è stata usata: scrive `bonus` e richiede un amministratore.

Comportamento scelto per Porta un Amico: i crediti nascono con `source = referral` e `expires_at` vuoto. Non scadono. La migration candidata allarga solo il secchio extra del saldo e il filtro del consumo con `source = referral AND expires_at IS NULL`. Bonus, acquisti e le altre righe con data restano com'erano. Tra le righe valide si consuma prima quella con data (`ORDER BY expires_at ASC NULLS LAST`).

### B-02 / B-03 / B-04 — sviluppato nel repository, non verificato sul database

Fatto nel codice e nella migration `supabase/migrations/20261013180000_referral_program_nonexpiring_credits.sql`, non applicata.

- Il pulsante «Riscatta Codice» chiama `redeem_referral_code`. La registrazione pubblica non scrive più `referred_by` dal browser: dopo la creazione del profilo chiama la stessa funzione. Il codice personale continua a essere generato anche a funzione spenta.
- La funzione, una volta applicata, rifiuta il codice vuoto, il codice inesistente o ambiguo, l'auto-invito e il secondo riscatto. Collegamento e due righe `user_ai_credits` stanno nella stessa transazione. La tabella `referral_credit_grants` ha un unico invitato. Un aggiornamento diretto di `referred_by` da un utente normale è rifiutato dal trigger. L'amministratore e il service role possono ancora aggiornare la colonna, come fa già «reset referral» nell'editor utenti: la riga del premio resta e un secondo premio non viene concesso.
- Importi letti dai flag `feature.platform.referral_flash` e `feature.platform.referral_pro`. Valori iniziali 15 e 5. Se il valore salvato non è un intero ≥ 0, la funzione usa 15 o 5. Il trigger sulla tabella flag rifiuta un override non intero o negativo.
- Centro di Controllo → Manutenzione: interruttore `feature.platform.referral` e i due numeri. Il salvataggio usa `mutate_platform_feature_flag`, che già scrive `platform_control_audit`. Il campo stelle 0–5 non è stato riusato: i due importi non hanno quel massimo. L'interruttore di riserva nel client è spento. La riga nel database, quando la migration sarà applicata, nasce spenta.
- A funzione spenta l'interfaccia nasconde la voce, il link del planner e il pannello. La funzione risponde `La funzione Porta un Amico è temporaneamente disattivata.` e non assegna premi. I codici non vengono cancellati.
- Il testo «+20» del pannello non era un accredito. Ora il pannello mostra gli importi configurati e dice che il premio sta nel wallet AI.

Non verificato:

- La funzione `redeem_referral_code` già presente sul remoto non è stata letta né eseguita. Finché la migration non è applicata, una chiamata diretta può ancora colpire quella funzione sconosciuta.
- Il blocco backend, il trigger e il conteggio nel saldo esistono solo dopo l'applicazione. Prima, il client nasconde la sezione perché il valore di riserva è spento, ma un aggiornamento diretto di `referred_by` resta possibile se le policy remote lo consentono.
- Salvare i flag prima della migration fallisce: la chiave non è ancora nel database.
- Nessun test di riscatto, di concorrenza o di consumo AI è stato eseguito.

### C-01 — audit profili, nessuna modifica

Evidenza fornita per il database remoto, non riletta in questa sessione: policy `Allow read profiles` per `authenticated` in lettura ampia; `profiles_select_own`, `profiles_insert_own`, `profiles_update_own`; GRANT ampi su `public.profiles` per `anon` e `authenticated`.

Verificato nel repository:

- Nessuna migration del repository esegue `ENABLE ROW LEVEL SECURITY` su `public.profiles`. Il trigger `profiles_guard_role_change` blocca solo il cambio di ruolo da chi non è amministratore. Non sostituisce una policy di lettura.
- Le colonne del tipo generato includono email, ruolo, stato, `is_test_account`, partita IVA, preferenze di collaborazione, codice invito, `referred_by`, XP e premi sbloccati. Le quote AI non sono più colonne di `profiles`: stanno in `user_ai_credits`.
- Letture `select('*')` sul proprio profilo: `UserSettingsTab` e `SetUsernameModal`. Altre letture dirette, non limitate al proprio id nel filtro applicativo: domande della community (`name, created_at` per `authorId`), amici bloccati (`id, name, slug`), ricerca collaborazione per email (`id` con `eq('email')`), `legacyExtraQuotaCompat` (`id, name, email, role, created_at`).
- Se la policy remota «Allow read profiles» è davvero permissiva per ogni autenticato, quelle query e un `select('*')` possono leggere email, ruolo, partita IVA e codice invito di altri utenti. Gravità alta, a condizione che l'evidenza remota sia confermata. Non è stata confermata di nuovo da qui.

Correzioni urgenti, non applicate: togliere la policy di lettura generale; lasciare la lettura del proprio profilo; esporre agli altri solo le colonne necessarie a community, amici e ricerca (per esempio nome, avatar, slug), con funzioni o viste dedicate per email e ruolo. Prima di farlo va elencato ogni chiamante, altrimenti community, inviti e login rapido degli account di prova si rompono.

Da verificare ancora sul remoto, in sola lettura: `relrowsecurity` e `relforcerowsecurity` di `profiles`; il testo delle policy; i GRANT effettivi; una prova con due utenti di prova che non modifica dati. Non è stata fatta.

### A-08 — rifiuto sponsor

Verificato nel repository. Il percorso `confirmRejection` → `rejectSponsor` chiama solo la RPC `reject_sponsor_request`. Non fa un UPDATE REST prima o dopo. `updateSponsor` è un UPDATE REST separato e non è su questo percorso.

La funzione nel file `20260717140000_sponsor_phase6_governance_audit.sql` scrive `updated_at = now()` su `sponsor_requests`. La migration del 16 luglio (`20260716154500`) aveva già stabilito di non aggiungere quella colonna e di usare `status_changed_at`. Il tipo generato ha `status_changed_at` e non ha `updated_at` su `sponsor_requests`. L'errore 400 descritto (`column "updated_at" of relation "sponsor_requests" does not exist`) coincide con quella funzione. Il corpo remoto non è stato riletto in questa sessione.

L'errore 403 sulla REST è un problema diverso: permessi o policy, non la colonna mancante. Non è stato riprodotto. Non sono state cambiate policy né GRANT.

Migration candidata, non applicata: `supabase/migrations/20261013181000_reject_sponsor_request_status_changed_at.sql`. Sostituisce solo il rifiuto, scrive `status_changed_at` e non aggiunge `updated_at`. Nella stessa fase 6 restano altre scritture di `updated_at` su `sponsor_requests` (passaggio a `waiting_payment` e aggiornamento note). Non sono state riscritte. Se il remoto non ha la colonna, anche quelle operazioni falliranno allo stesso modo.

### A-05 — Login rapido su localhost:4173

Verificato nel codice. Nessun comportamento è stato cambiato.

- Il pulsante «Test Mode: Login Rapido» in `AuthModal` non dipende da `import.meta.env.DEV`. È nel bundle anche quando la build è di produzione.
- `npm run preview` è `vite preview`. Serve la build di produzione in locale. La configurazione di Vite definisce il proxy `/api` solo per il server di sviluppo, non per la preview.
- La creazione della sessione è `POST /api/dev/login`. Se il processo API ha `NODE_ENV=production`, risponde 403 e non legge il corpo. Se il processo API non è in produzione, il login rapido degli account di prova resta attivo, come già deciso.
- Vedere il pulsante su `http://localhost:4173/` non dimostra che il sito pubblico lo usi per creare una sessione, né che il server pubblicato sia in produzione. Il `NODE_ENV` del server pubblicato non è stato controllato.

### A-02 — Recupero password, non sviluppato

Controlli da fare nella dashboard Supabase del progetto pubblicato, senza salvare modifiche:

1. Authentication → URL Configuration. Leggere Site URL. Il file locale `supabase/config.toml` ha `http://127.0.0.1:3000` e non è il progetto pubblicato.
2. Nello stesso pannello, leggere Redirect URLs. Un link di reset funziona solo se l'indirizzo di ritorno è in quell'elenco, carattere per carattere.
3. Authentication → Emails. Aprire il modello «Reset password» e vedere se il mittente è quello previsto. Non cambiare SMTP, DNS o il modello.
4. Non incollare ancora un indirizzo di ritorno nell'app: le rotte `/:city` e `/*` leggerebbero un percorso di un solo segmento come una città. La pagina di nuova password va registrata prima di quelle rotte, in un secondo momento.

Il collegamento «Recupera password?» resta `href="#"` e non invia email.

Come leggere le voci:

- **Decisione presa dall'utente:** indicazione già data. Non va richiesta di nuovo.
- **Verificato:** risulta da codice, migration, tipi generati o cronologia presenti nel repository.
- **Non verificato:** manca un accesso. Il risultato non è stato inventato.

Correzione rispetto alla prima stesura: i «+20 Crediti AI Extra» non vanno più trattati come testo decorativo. L'utente ha stabilito che sono un premio reale. Il codice attuale, però, non li accredita: questa seconda audit lo conferma e descrive dove il saldo crediti esiste già.

---

## A-01 — Azzeramento del modulo di registrazione

1. **ID e titolo**\
   A-01. Finestra di accesso: reset dei campi di registrazione.

2. **UI e funzionalità coinvolta**\
   Finestra di autenticazione. All'apertura la vista è «Accedi». I pulsanti sono «Accedi» e «Registrati». I campi azzerati sono nome, cognome, username, file avatar e anteprima, insieme a email, password ed errore.

3. **Comportamento attuale**\
   L'azzeramento avviene solo quando la finestra si apre (`isOpen` diventa vero). Il passaggio tra «Accedi» e «Registrati» cambia la vista e non svuota di nuovo i campi. La funzione `resetRegistrationFormFields` è dichiarata nel corpo del componente, quindi cambia identità a ogni aggiornamento. L'effetto dipende solo da `isOpen`, quindi non si ripete mentre la finestra resta aperta e l'utente scrive.

4. **Evidenze verificate**\
   `src/components/modals/AuthModal.tsx`: funzione alle righe 86-91, effetto alle righe 94-132, cambio vista alle righe 466-474. Dentro la funzione ci sono solo aggiornamenti di stato, stabili.

5. **Problema identificato**\
   Avviso Biome sulla dipendenza mancante. Non è un reset che non parte, né un ciclo durante la compilazione. Aggiungere la funzione così com'è alle dipendenze cancellerebbe i campi a ogni battitura e richiederebbe di nuovo le utenze di prova.

6. **Decisioni già prese dall'utente**\
   È autorizzata, in una fase successiva, la correzione tecnica. La UI resta identica. I campi non vanno cancellati mentre l'utente scrive. Non va eseguita durante questa audit.

7. **Verifiche ancora mancanti**\
   Nessuna sul comportamento attuale. La prova nel browser è prevista dopo lo sviluppo.

8. **Eventuali decisioni ancora necessarie**\
   Nessuna.

9. **Soluzione consigliata**\
   Memorizzare `resetRegistrationFormFields` con dipendenze vuote e citarla nell'effetto. Il reset resta legato all'apertura.

10. **Test da eseguire dopo lo sviluppo**\
    Aprire la finestra: i campi sono vuoti e la vista è «Accedi». Scrivere nel modulo di registrazione e passare ad «Accedi» e ritorno: il testo resta. Chiudere e riaprire: i campi sono di nuovo vuoti. Non compare una seconda richiesta delle utenze di prova mentre si scrive.

11. **Stato**\
    Pronto per lo sviluppo.

---

## A-02 — Recupero password

1. **ID e titolo**\
   A-02. «Recupera password?» nella finestra di accesso.

2. **UI e funzionalità coinvolta**\
   Vista «Accedi», a destra dell'etichetta «Password». Testo: «Recupera password?». Collegamento con destinazione `#`, senza azione al click.

3. **Comportamento attuale**\
   Il click non invia un'email e non apre una pagina per la nuova password. Il testo è presente dal commit iniziale del workspace (`366f090`). Non esiste nel codice dell'applicazione una chiamata di invio, una pagina di arrivo, né un ramo dell'avvio che riconosca il ritorno dal link.

4. **Evidenze verificate**\
   Configurazione locale in `supabase/config.toml`, non la configurazione del progetto pubblicato:
   - Auth acceso (`[auth] enabled = true`).
   - Iscrizione email accesa (`[auth.email] enable_signup = true`).
   - Conferma email di iscrizione spenta (`enable_confirmations = false`).
   - Cambio password con nuova autenticazione recente spento (`secure_password_change = false`).
   - Intervallo minimo tra email e scadenza OTP presenti (`max_frequency = "1s"`, `otp_expiry = 3600`).
   - Indirizzo del sito locale: `http://127.0.0.1:3000`.
   - Unico indirizzo aggiuntivo autorizzato: `https://127.0.0.1:3000`.
   - SMTP commentato: nessun host, utente o mittente nel repository.
   - I modelli email di invito e di avviso «password cambiata» sono commentati. Non c'è un modello di recupero.
   - Limite `email_sent = 2` nella sezione rate limit. Il commento del file dice che quel limite richiede SMTP acceso.
   - L'accesso normale usa `signInWithPassword` in `authenticateUser`.
   - L'ascolto sessione in `useAppInitialization` copre ingresso, rinnovo token, aggiornamento utente e uscita. Non ha un ramo per il recupero.

   Supabase Auth, come libreria già usata dal sito, sa inviare un reset e accettare una nuova password. Questo non dimostra che dal progetto pubblicato parta un'email.

5. **Problema identificato**\
   Manca il percorso intero: richiesta, invio, ritorno su un indirizzo autorizzato, modulo della nuova password, link scaduto. Il collegamento attuale non è un recupero.

6. **Decisioni già prese dall'utente**\
   Esiste un indirizzo ufficiale del sito per il ritorno, ma non è stato scritto in questa conversazione. Non va inventato. La direzione preferita è usare Supabase Auth come soluzione iniziale, senza un servizio email dedicato, se resta compatibile con la configurazione esistente. La configurazione remota non va modificata in questa audit.

7. **Verifiche ancora mancanti**\
   Sul progetto Supabase pubblicato, in sola lettura, dalla dashboard Authentication:
   - se l'email di Auth è accesa e quale mittente risulta;
   - se il modello «Reset password» è quello predefinito;
   - quali Site URL e Redirect URLs sono autorizzati;
   - se il piano usa l'invio predefinito di Supabase (spesso limitato agli indirizzi del team e a poche email all'ora) oppure un SMTP già collegato fuori dal repository.
   Queste informazioni non sono nel repository. Non sono state lette dalla dashboard.

8. **Eventuali decisioni ancora necessarie**\
   Superato il 13 ottobre 2026 per i testi e per l'indirizzo della home. I testi approvati e il motivo per cui il flusso non è stato sviluppato sono nella chiusura, voce A-02. Il percorso della pagina di ritorno non è ancora una route dell'applicazione.

9. **Soluzione consigliata**\
   Quando l'indirizzo ufficiale è noto:
   - «Recupera password?» apre un invio con l'email già scritta, se presente, verso Supabase Auth.
   - Il link torna solo su un indirizzo presente nella lista autorizzata del progetto. Un indirizzo non in lista va rifiutato dal servizio Auth: è il controllo anti-redirect già previsto da Supabase, non una lista inventata nell'app.
   - Una pagina dell'applicazione mostra i campi della nuova password e li salva con l'aggiornamento utente di Auth.
   - I testi approvati sono nella chiusura A-02, non quelli scartati più sopra.
   - Il flusso non è stato sviluppato: manca il percorso di ritorno autorizzato sul progetto pubblicato.
   - L'SMTP dedicato resta un passo successivo, se l'invio predefinito non raggiunge gli utenti reali o se il limite orario non basta. Non è necessario per disegnare la UI, ed è necessario prima di considerarlo affidabile in produzione.
   - Prova senza email a utenti reali: usare un indirizzo di prova del team sul progetto di sviluppo, oppure il flusso locale. Non usare l'elenco utenti di produzione.

10. **Test da eseguire dopo lo sviluppo**\
    Con un indirizzo di prova: richiesta, arrivo del link, nuova password, accesso con la password nuova, rifiuto del link già usato o scaduto, messaggio se l'invio fallisce. Verificare che un indirizzo di ritorno non autorizzato non venga accettato.

11. **Stato**\
    Bloccato da una verifica (mittente e URL autorizzati sul progetto pubblicato) e dall'indirizzo ufficiale non ancora comunicato. I testi non sono ancora confermati.

---

## A-03 — Punti esperienza e finestra «Congratulazioni!»

1. **ID e titolo**\
   A-03. Riferimento del livello all'avvio.

2. **UI e funzionalità coinvolta**\
   Finestra `LevelUpModal`: badge «Level Up!», titolo «Congratulazioni!», testo «Hai raggiunto il Livello …». Pulsante «Vedi Ricompense» se i premi sono attivi, altrimenti «Continua».

3. **Comportamento attuale**\
   Due effetti in `useAppInitialization`:
   - Il primo, con dipendenze vuote, collega la sessione, carica il profilo, avvia il caricamento livelli e, al termine, scrive in un riferimento il livello calcolato con i punti del primo rendering. Controlla anche la connessione.
   - Il secondo, con dipendenze `user.xp` e `user.id`, calcola il livello. Se cambia l'utente, aggiorna il riferimento e non apre la finestra. Se è lo stesso utente e il numero di livello sale, apre la finestra. `ModalManager` la mostra.

   `getCurrentLevel` sceglie il livello con la soglia più alta ancora minore o uguale ai punti. Se il caricamento livelli fallisce, usa l'elenco di riserva in `gamificationService`.

   Non esiste un test automatico di questo flusso.

4. **Evidenze verificate**\
   `useAppInitialization.ts` righe 37-158. `ModalManager.tsx` righe 68-75. `LevelUpModal.tsx`. `gamificationService.ts`, `getCurrentLevel`.

5. **Problema identificato**\
   Biome segnala `user.xp` letto dal primo effetto e assente dalle sue dipendenze. Aggiungerlo farebbe rieseguire sessione, connessione e caricamento livelli a ogni variazione di punti: inizializzazioni ripetute e possibile finestra duplicata.\
   Dal codice si ricostruisce anche una corsa: se il caricamento livelli del primo effetto finisce dopo l'ingresso e sovrascrive il riferimento con i punti dell'ospite, un aumento successivo può aprire «Congratulazioni!» senza un passaggio di livello vero. Non è stato osservato nel browser.

6. **Decisioni già prese dall'utente**\
   È autorizzata, dopo questa audit, la correzione del riferimento. Non deve produrre finestre duplicate né rifare l'inizializzazione. Le prove nel browser le farà l'utente dopo lo sviluppo.

7. **Verifiche ancora mancanti**\
   Prova nel browser, dopo lo sviluppo: ingresso, aumento punti oltre una soglia, cambio utente.

8. **Eventuali decisioni ancora necessarie**\
   Nessuna.

9. **Soluzione consigliata**\
   Togliere la lettura di `user.xp` dal primo effetto. Lasciare il secondo effetto come unico aggiornamento del riferimento e come unica apertura della finestra. Non aggiungere `user.xp` alle dipendenze del primo effetto.

10. **Test da eseguire dopo lo sviluppo**\
    Stesso utente che supera una soglia: una sola finestra. Cambio utente: nessuna finestra. Nuovo aumento dopo il cambio: finestra solo se il livello di quel utente sale. L'ascolto della sessione non si ricrea a ogni variazione di punti (un solo collegamento all'avvio).

11. **Stato**\
    Pronto per lo sviluppo.

---

## A-04 — Errore di connessione

1. **ID e titolo**\
   A-04. Barra «Connessione al database instabile».

2. **UI e funzionalità coinvolta**\
   Barra rossa sopra l'header: «ATTENZIONE: Connessione al database instabile.»

3. **Comportamento attuale**\
   All'avvio viene chiamato `supabase.auth.getSession()`. Se la risposta ha un errore o la chiamata lancia un'eccezione, la barra compare. Nel ramo dell'eccezione la variabile `e` non è usata. Nello stesso effetto, l'errore di inizializzazione della sessione viene invece scritto in console. Non c'è un altro registro di questo fallimento.

4. **Evidenze verificate**\
   `useAppInitialization.ts` righe 107-116. `MainLayout.tsx` righe 147-150.

5. **Problema identificato**\
   La barra funziona. Manca il testo tecnico in console, quindi la causa è più difficile da leggere.

6. **Decisioni già prese dall'utente**\
   È autorizzata la registrazione diagnostica. Il messaggio visibile resta invariato.

7. **Verifiche ancora mancanti**\
   Nessuna sul comportamento attuale.

8. **Eventuali decisioni ancora necessarie**\
   Nessuna.

9. **Soluzione consigliata**\
   Nel `catch`, scrivere l'eccezione in console con un prefisso fisso `[AppInit] connection check failed`, poi impostare `connectionError` come oggi.

10. **Test da eseguire dopo lo sviluppo**\
    Con Supabase irraggiungibile la barra resta quella frase. In console compare l'eccezione. Con Supabase raggiungibile la barra non compare.

11. **Stato**\
    Pronto per lo sviluppo.

---

## A-05 — Collaudo rapido

1. **ID e titolo**\
   A-05. «Test Mode: Login Rapido» e parametro inutilizzato in produzione.

2. **UI e funzionalità coinvolta**\
   Finestra di accesso, pulsante «Test Mode: Login Rapido». Vista «Collaudo Rapido», sottotitolo «Utenze Test dal Database». Righe con nome e ruolo (Admin-All, Admin-Limited, Partner / Negoziante, Turista). Elenco vuoto: «Nessuna utenza di collaudo trovata.» Il pulsante non è nascosto dal codice della finestra quando il sito è in produzione.

3. **Comportamento attuale**\
   Il flusso usato dall'utente, fuori produzione:
   - `GET /api/bootstrap/test-accounts` non chiede login. Con il ruolo di servizio restituisce `id`, `name`, `avatar_url`, `role`, `email` dei profili con `is_test_account` vero.
   - La finestra mostra al massimo otto schede, ordinate per ruolo.
   - Il click invia solo l'email a `POST /api/dev/login`. Non c'è una password fissa. Il vecchio confronto con `123456` non è più nell'accesso normale.
   - Il server crea la sessione solo se `is_test_account` è vero. Altrimenti 403: «Il collaudo rapido è riservato alle utenze di prova.»
   - La sessione nasce da un magic link generato dal ruolo di servizio. I permessi sono il `role` già scritto sul profilo. Il collaudo non alza il ruolo.
   - In produzione lo stesso indirizzo risponde sempre 403: «Endpoint non disponibile in produzione.» Quel ramo non legge la richiesta. `git blame`: ramo del 21 maggio 2026 (`d4e8145`). Il percorso di sviluppo è l'altro `router.post`, che legge `req.body.email`.

   Chi raggiunge l'API può chiamare il login di sviluppo senza aprire la finestra. La protezione di produzione è nel server. Non è stato verificato che il processo pubblicato abbia `NODE_ENV=production`.

4. **Evidenze verificate**\
   `AuthModal.tsx` righe 251-267 e 655-662. `userService.ts` `devLogin` e `fetchTestAccounts`. `server/routes/auth.routes.ts`. `server/index.ts` monta il router su `/api/dev`.

5. **Problema identificato**\
   L'avviso Biome riguarda solo il ramo che in produzione rifiuta tutto. Non indica un collaudo rotto.\
   Osservazione di sicurezza, separata dall'avviso: l'elenco pubblico include email e ruolo; un'utenza di prova con ruolo amministratore entra con quel ruolo. L'utente accetta questo comportamento per le proprie utenze di prova, nell'ambiente di test attuale. Non è una falla da chiudere in questa fase. Resta un rischio se quelle email sono raggiungibili da qualcuno che non è l'utente, soprattutto se un processo non è davvero in produzione.

6. **Decisioni già prese dall'utente**\
   Il collaudo funziona e va lasciato com'è. È autorizzata solo la rinomina del parametro inutilizzato nel ramo di produzione. Email e ruolo nell'elenco restano, per le utenze di prova dell'utente. La gestione di accessi di prova per altre persone è rimandata. Non introdurre restrizioni nuove.

7. **Verifiche ancora mancanti**\
   `NODE_ENV` del server pubblicato. Non blocca la correzione del parametro.

8. **Eventuali decisioni ancora necessarie**\
   Nessuna per la correzione autorizzata. La revisione futura degli accessi di prova per terzi resta fuori da questo sviluppo.

9. **Soluzione consigliata**\
   Nel solo ramo `else` di produzione, rinominare `req` in `_req`. Non unire i due rami. Non leggere il corpo. Non filtrare l'elenco. Non impedire i ruoli amministratore sulle utenze di prova.

10. **Test da eseguire dopo lo sviluppo**\
    In sviluppo: «Test Mode: Login Rapido» entra ancora nell'utenza di prova scelta, compresa una utenza amministratore di prova se l'utente la usa. Un'email di account reale riceve 403. In produzione, o con `NODE_ENV=production`, la stessa chiamata riceve 403 senza creare sessione.

11. **Stato**\
    Pronto per lo sviluppo, limitato alla rinomina. Il comportamento di collaudo non va cambiato.

---

## A-06 — Controllo dei POI nella pagina città

1. **ID e titolo**\
   A-06. Controllo esplicito di `allPois`. Non applicare la catena opzionale.

2. **UI e funzionalità coinvolta**\
   Pagina città. Schede: «Vetrina», «Destinazioni», «Sapori», «Alloggi», «Shopping», «Svago», «Natura», «Novità», «Galleria».\
   L'espressione segnalata costruisce l'elenco dei luoghi pubblicati (`visibleAllPois`). Alimenta Vetrina, le schede di categoria e i luoghi già presenti nel modulo di suggerimento. Non è un pulsante.

3. **Comportamento attuale**\
   Se manca la città, l'elenco è vuoto. Se `allPois` manca, l'elenco è vuoto. Un array vuoto non è «mancante»: si prosegue e il filtro pubblico restituisce zero schede. Lo stato assente è trattato come pubblicato.\
   Nel tipo `CityDetails`, `details` e `allPois` sono obbligatori. Se `details` manca a runtime, il codice attuale va in errore. La catena opzionale suggerita da Biome, in quel caso, mostrerebbe un elenco vuoto e nasconderebbe il dato rotto. Con un dato conforme al tipo, le due forme mostrano gli stessi luoghi.

4. **Evidenze verificate**\
   `CityDetailContent.tsx` righe 75-85, 255-257, 271-332, 500-509. `City.ts` riga 380. `CityShowcaseTab.tsx`. Nessun caso reale di città senza `details` è stato letto dal database.

5. **Problema identificato**\
   Avviso stilistico. Nessun problema funzionale nuovo è emerso in questa audit.

6. **Decisioni già prese dall'utente**\
   Non intervenire sull'avviso. Conservare il controllo esplicito, salvo un problema funzionale reale. Non è emerso.

7. **Verifiche ancora mancanti**\
   Nessuna obbligatoria prima dello sviluppo. Una città senza `details` sul database remoto non è stata cercata e non cambia la decisione.

8. **Eventuali decisioni ancora necessarie**\
   Nessuna.

9. **Soluzione consigliata**\
   Non modificare l'espressione.

10. **Test da eseguire dopo lo sviluppo**\
    Nessuno legato a questo punto, perché non ci sarà una modifica. Le schede città vanno comunque guardate se altri lavori toccano la pagina.

11. **Stato**\
    Pronto: nessuna modifica da fare.

---

## A-07 — Registrazione dalla finestra «Nuova Utenza»

1. **ID e titolo**\
   A-07. Errore di rete in `registerUser` quando crea un account amministrativo.

2. **UI e funzionalità coinvolta**\
   Amministrazione, gestione utenti, pulsante «Crea». Finestra «Nuova Utenza». Campi nome, cognome, email, password, ruolo, interruttore «Collaudo» / «Produzione».

3. **Comportamento attuale**\
   La finestra chiama `registerUser` con un ruolo. Per questo `registerUser` non usa l'iscrizione pubblica: chiama `POST /api/admin/create-user` con il token. La rotta esige un profilo `admin_all` o `admin_limited`, crea l'utente Auth e scrive il profilo, incluso `is_test_account` e `role`.\
   Se il server risponde con un errore, la finestra mostra quel testo. Se la chiamata non ottiene risposta, l'amministratore vede «Network error in Admin registration.» La variabile `e` di quel `catch` non è registrata. Il server, quando l'errore gli arriva, lo scrive nei log `[AdminCreateUser]`.

   La finestra limita i ruoli (`getCreatableRoles`): `admin_all` può creare fino a `admin_all`; `admin_limited` fino a `admin_limited`. La rotta scrive il `role` del corpo senza ripetere quel limite.

4. **Evidenze verificate**\
   `CreateUserModal.tsx`. `userService.ts` righe 497-525. `server/routes/admin.routes.ts` `POST /create-user`. `AdminUserManager.tsx` `getCreatableRoles`. Non esiste una funzione separata di nome `registerUserAdmin`: il ramo è dentro `registerUser`.

5. **Problema identificato**\
   Manca il testo tecnico in console quando la rete fallisce. Il messaggio in finestra è quello giusto da conservare.\
   Il limite ruoli solo nella finestra è un fatto separato: un chiamante con token amministratore può inviare un ruolo diverso. Non è una prova che sia già stato usato.

6. **Decisioni già prese dall'utente**\
   Nessuna nuova su questo punto nella seconda audit. La registrazione diagnostica è coerente con la decisione A-04 (log senza cambiare il messaggio). Il limite ruoli sull'API non è stato deciso.

7. **Verifiche ancora mancanti**\
   Nessuna per il log.

8. **Eventuali decisioni ancora necessarie**\
   Se la rotta `create-user` deve rifiutare un ruolo che la finestra non offrirebbe a quell'amministratore. Non fa parte della pulizia autorizzata. Non va cambiata insieme al log, salvo decisione esplicita.

9. **Soluzione consigliata**\
   Nel `catch`, registrare l'eccezione in console e restituire lo stesso messaggio «Network error in Admin registration.» Non mostrare il testo grezzo nella finestra.

10. **Test da eseguire dopo lo sviluppo**\
    Con il server spento, «Crea» mostra ancora «Network error in Admin registration.» e la console ha l'eccezione. Con il server acceso, un errore di email già usata mostra il testo del server, non il messaggio di rete.

11. **Stato**\
    Pronto per il solo log. Il limite ruoli sull'API resta fuori, in attesa di decisione.

---

## A-08 — Cast delle query Sponsor e nota di rifiuto

1. **ID e titolo**\
   A-08. Tipi dei join Sponsor e `p_admin_notes` in `rejectSponsor`.

2. **UI e funzionalità coinvolta**\
   Elenco amministrativo Sponsor e azione di rifiuto di una richiesta ancora in attesa.

3. **Comportamento attuale**\
   Le query usano `select` con asterisco e join (`SPONSOR_CONTRACT_SELECT`, `SPONSOR_REQUEST_SELECT`). I tipi generati descrivono la riga semplice. Il risultato è assegnato con un cast a `DatabaseJoinedSponsor` o `DatabaseJoinedSponsorRequest`. Se un join non arriva, il mapper lascia vuoti città, importo o collegamento. I filtri di stato non dipendono dal cast.\
   `rejectSponsor` invia `p_admin_notes: notes ?? null`. Il tipo generato vuole `string | undefined`. Il SQL in `20260717140000_sponsor_phase6_governance_audit.sql` accetta `text DEFAULT NULL` e aggiorna con `COALESCE(p_admin_notes, admin_notes)`: una nota assente non cancella quella già salvata. La RPC esige motivo non vuoto, stato `pending` e un amministratore. TypeScript segnala il conflitto. Vite in sviluppo non blocca l'esecuzione per questo.

4. **Evidenze verificate**\
   `sponsorResolvers.ts`. `sponsorRequestsService.ts` `rejectSponsor` e `mapSponsorPage`. Migration citata, funzione `reject_sponsor_request`. Tipo generato `p_admin_notes?: string`.

5. **Problema identificato**\
   Il cast può far comparire campi vuoti se il join non coincide, senza un errore esplicito. Il `null` della nota è corretto per il database e sbagliato per il tipo generato. Non è stato eseguito un rifiuto reale.

6. **Decisioni già prese dall'utente**\
   Nessuna nuova. Non cambiare il comportamento del rifiuto.

7. **Verifiche ancora mancanti**\
   Un rifiuto di prova senza nota, dopo lo sviluppo, sull'ambiente di test. Non durante questa audit.

8. **Eventuali decisioni ancora necessarie**\
   Nessuna per allineare il tipo. Nessuna per riscrivere i join in questa fase.

9. **Soluzione consigliata**\
   Tenere i cast sul confine della query. Non riformattare il file dei tipi generati. Per la nota: omettere `p_admin_notes` quando non c'è, oppure allineare il tipo a `string | null`. In entrambi i casi il SQL conserva la nota precedente. Non modificare la RPC.

10. **Test da eseguire dopo lo sviluppo**\
    Rifiutare una richiesta in attesa senza nota: lo stato diventa rifiutato e la nota precedente, se c'era, resta. Rifiutare con una nota: la nota nuova è visibile. Un partner in elenco senza città va indagato come join mancante, non come filtro di stato.

11. **Stato**\
    Pronto per l'allineamento del tipo della nota. I cast restano finché non si osserva un join vuoto da correggere.

---

## B-01 — Porta un Amico: architettura attuale

1. **ID e titolo**\
   B-01. Cosa fa oggi il programma, dal link al saldo.

2. **UI e funzionalità coinvolta**\
   Dashboard utente, voce «Porta un Amico» sotto «Il mio Wallet». Altri ingressi: planner AI e rotta interna `porta-un-amico`.\
   Nella scheda: titolo «Porta un Amico, Viaggiate Gratis»; frase «Per ogni amico che si iscrive, entrambi ricevete +20 Crediti AI Extra»; «Il tuo Link Unico»; pulsanti WhatsApp, Facebook, X, LinkedIn e copia; «Il tuo Bottino» con Totale, Guide e Inviti; campo «Inserisci codice (es. MARIO-X92)» e pulsante «Riscatta Codice» se non c'è già una guida; altrimenti nome e avatar della guida; elenco «I tuoi Viaggiatori».

3. **Comportamento attuale**\
   Eseguito oggi:
   - Alla registrazione pubblica, `generateReferralCode` crea un codice `NOME-XXX` e lo salva in `profiles.referral_code`. Il commento nel codice dice che l'unicità è un vincolo del database. Nessuna migration del repository contiene quel vincolo: l'unicità non è dimostrata qui.
   - La creazione «Nuova Utenza» scrive un altro formato: nome più numero casuale, minuscolo.
   - Il link è l'indirizzo del sito più `?ref=` e il codice. `useReferralTracking` salva il codice in sessione (`pending_referral_code`) e lo toglie dall'indirizzo.
   - La finestra di registrazione mostra quel codice. `registerUser` risolve l'id con `resolveReferralCodeToUserId` (lettura `profiles.id` dove `referral_code` coincide) e lo scrive in `referred_by` sull'insert del profilo, dal browser.
   - La scheda legge invitati e invitante da `GET /api/user/referrals`, con il token dell'utente. Colonne: `id`, `name`, `avatar_url`, `created_at`.
   - Copia e condivisioni usano link e codice già presenti.
   - «Il tuo Bottino» somma 20 se `referredBy` è compilato e 20 per ogni persona nell'elenco. È un calcolo sullo schermo. Non legge il portafoglio crediti.

   Non eseguito oggi:
   - «Riscatta Codice» mostra solo «La funzione di riscatto codice è temporaneamente disabilitata.» `isRedeeming` resta falso. `onUpdateUser` (il dashboard passa `refreshData`) non è chiamata.
   - Nessun servizio inserisce una riga in `user_ai_credits` con sorgente `referral`.
   - La RPC `redeem_referral_code` non è chiamata da nessun file applicativo.

4. **Evidenze verificate**\
   `UserSidebar.tsx`. `UserReferralTab.tsx` righe 193-201 e 214-222. `useReferralTracking.ts`. `userService.ts` `generateReferralCode` e insert profilo. `profileService.ts` `resolveReferralCodeToUserId`. `server/routes/user.routes.ts` `GET /referrals`. `server/routes/admin.routes.ts` codice alla creazione admin. Commit `8989490`: il corpo di `handleRedeem` è stato sostituito con l'avviso; il diff mostra il vecchio richiamo a `redeemReferralCode`, già commentato. Quella funzione client non esiste più. Il messaggio di commit non documenta il motivo.

5. **Problema identificato**\
   Condivisione, codice personale e collegamento in registrazione sono vivi. Riscatto successivo e accredito non lo sono. I numeri del Bottino non sono il saldo AI.

6. **Decisioni già prese dall'utente**\
   «Riscatta Codice» deve funzionare. Dopo il riscatto la schermata deve mostrare i dati aggiornati. Servono controlli contro abusi e doppi riscatti. I 20 crediti sono un premio reale, non un testo. Nessun accredito retroattivo e nessun uso dei test già fatti come dati da recuperare. Il dettaglio di premio, interruttore e anti-abuso è in B-02, B-03 e B-04.

7. **Verifiche ancora mancanti**\
   Corpo della RPC e vincoli su `referred_by` nel database remoto. Vedi B-02.

8. **Eventuali decisioni ancora necessarie**\
   Destinatari, importi e scadenza sono chiusi. Vedi il capitolo «Sera 13 ottobre 2026».

9. **Soluzione consigliata**\
   Non riattaccare il commento del commit `8989490`. Il ripristino è descritto in B-02 e B-03, dentro una funzione di database che fa validazione, aggiornamento e accredito insieme.

10. **Test da eseguire dopo lo sviluppo**\
    Elencati in B-02, B-03 e B-04. Non usare account già esistenti per «recuperare» crediti di prova.

11. **Stato**\
    Il quadro attuale è verificato. Lo sviluppo del riscatto e dei crediti è bloccato dalle voci B-02 e B-03.

---

## B-02 — RPC `redeem_referral_code` e regole anti-abuso

1. **ID e titolo**\
   B-02. Definizione del riscatto e protezioni.

2. **UI e funzionalità coinvolta**\
   Pulsante «Riscatta Codice» e, in parallelo, il codice inserito in fase di registrazione.

3. **Comportamento attuale**\
   Il pulsante non chiama nulla.\
   La registrazione scrive `referred_by` dal browser, dopo una lettura del codice. Non c'è, nel repository, un controllo che impedisca il proprio codice, un secondo invito, o due richieste insieme. Non c'è un lock.\
   `GET /api/user/referrals` e l'insert del profilo non passano da `redeem_referral_code`.

4. **Evidenze verificate**\
   Cercato `redeem_referral_code` in migration, documenti, test e codice applicativo. Risultati:
   - Una riga nei tipi generati: argomento `code_input`, risultato JSON generico (`src/types/supabase.ts`). Il tipo non descrive i campi del JSON.
   - Nessuna migration, nessuno script SQL, nessun test, nessuna pagina di `AI_CONTEXT_MASTER/03_DATABASE_SCHEMA.md`.
   - L'unica altra occorrenza del nome client è il commento in `UserReferralTab.tsx`.
   - La cronologia utile è il commit `8989490`, che toglie la chiamata client. Non contiene il corpo SQL.
   - Non è stato interrogato il database remoto. Quindi non si sa se la funzione esista ancora lì, né cosa faccia. Non va trattata come funzionante.

   Regole anti-abuso oggi, per quanto è nel repository:

   | Regola | Nel database versionato | Nella UI |
   |---|---|---|
   | Non riscattare il proprio codice | Non presente | Non presente |
   | Non riscattare due volte | Non presente | Il campo sparisce solo se `referredBy` è già compilato |
   | Non assegnare due volte lo stesso premio | Nessun premio viene assegnato | Il Bottino ricalcola dai dati già mostrati |
   | Impedire la chiamata diretta | L'insert `referred_by` è sul client Supabase. Una policy che lo vieti non è nel repository | Il pulsante è spento; la registrazione no |
   | Richieste simultanee | Nessun lock versionato | Il setter di attesa non è usato |
   | Non modificare il codice altrui | Non dimostrato. Il trigger versionato su `profiles` protegge solo il cambio di `role` | L'utente vede il proprio codice |
   | Crediti solo se il riscatto è valido | Nessun accredito | I 20 del Bottino non dipendono da un riscatto valido nel portafoglio |

5. **Problema identificato**\
   Chiamare la RPC solo perché il nome è nei tipi sarebbe uno sviluppo alla cieca. Il ripristino del vecchio client non è compatibile: la funzione client non c'è e il SQL non è nel repository.

6. **Decisioni già prese dall'utente**\
   Il riscatto deve funzionare, aggiornare la schermata e impedire abusi e doppi riscatti. Non eseguire la RPC durante l'audit. Non accreditare conti esistenti.

7. **Verifiche ancora mancanti**\
   Lettura sola, sul database remoto, senza eseguire la funzione. Nel SQL editor di Supabase, con un ruolo che può leggere il catalogo:

   `SELECT pg_get_functiondef(p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'redeem_referral_code';`

   E, per i vincoli, senza modificarli:

   `SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'profiles' AND indexdef ILIKE '%referral%';`

   Se la prima query non restituisce righe, la funzione non è sul database raggiunto. Se restituisce un corpo, va letto prima di decidere se riusarlo. Non va eseguita `SELECT redeem_referral_code(...)`.

8. **Eventuali decisioni ancora necessarie**\
   Nessuna sulle regole di abuso già chieste: un solo invito per persona, niente codice proprio, niente doppio premio, rifiuto delle chiamate dirette quando il programma è spento.\
   Resta da leggere il corpo remoto per sapere se riusarlo o sostituirlo. Questa è una verifica, non una nuova scelta di prodotto.

9. **Soluzione consigliata**\
   Dopo la lettura sola:
   - Se il corpo remoto applica già un solo `referred_by`, rifiuta il codice proprio e non accredita due volte, si può richiamarlo dal pulsante e aggiungere lì il controllo dell'interruttore e l'accredito, se mancano.
   - Se il corpo manca, è illeggibile o non rispetta quelle regole, non chiamarlo. Scrivere una nuova funzione di database, `SECURITY DEFINER`, usata sia dal pulsante sia dalla registrazione, che in un'unica transazione: verifica l'interruttore, verifica il codice, rifiuta il proprio e un `referred_by` già presente, scrive il collegamento, accredita una sola volta (B-03).\
   - Il client, durante l'attesa, disabilita «Riscatta Codice» con `setIsRedeeming` all'inizio e alla fine. Al successo chiama `refreshData` (`onUpdateUser`) e ricarica `GET /api/user/referrals`. All'errore mostra il messaggio nel riquadro già presente sotto il pulsante (`redeemResult`).\
   - La registrazione pubblica, oggi, scrive `referred_by` da sola. Va indirizzata alla stessa funzione, altrimenti il codice in iscrizione aggira il pulsante.

10. **Test da eseguire dopo lo sviluppo**\
    Su account nuovi di prova, non su saldi storici: codice valido; codice inesistente; codice proprio; secondo tentativo; due click ravvicinati producono un solo collegamento e un solo accredito; chiamata diretta con il programma spento riceve il messaggio di B-04; la scheda mostra guida e invitati senza bisogno di uscire e rientrare.

11. **Stato**\
    Bloccato dalla lettura del corpo SQL remoto. Le regole di prodotto da applicare sono già decise.

---

## B-03 — Venti crediti AI extra

1. **ID e titolo**\
   B-03. Dove sono i crediti e che cosa manca per assegnarne 20.

2. **UI e funzionalità coinvolta**\
   Frase della scheda: «Per ogni amico che si iscrive, entrambi ricevete +20 Crediti AI Extra.» Il Bottino mostra Guide +20 e Inviti +20 come somma locale.

3. **Comportamento attuale**\
   I crediti utilizzabili stanno in `user_ai_credits`: `flash_remaining`, `pro_remaining`, `expires_at`, `source`, `metadata`, `user_id`.\
   `get_current_ai_quota` somma, se non scaduti:
   - l'abbonamento;
   - il secchio `bonus` (è quello scritto da `grant_admin_ai_credits`, solo se il chiamante è amministratore);
   - il secchio extra: ogni altra sorgente, compresa `referral` se una riga esistesse.
   Il consumo decrementa `flash_remaining` o `pro_remaining` (`consume` nelle migration di maggio 2026).\
   L'enumerazione `ai_credit_source` include `referral` (`20260423104500_fase1_ai_quota_consolidation.sql`). Nessuna funzione del repository inserisce una riga con quella sorgente.\
   `grant_admin_ai_credits` non è il premio invita-un-amico: esige un amministratore, scrive sorgente `bonus` e un registro `admin_credit_grants` con sorgente `manual_adjustment`.\
   Policy versionata: un utente autenticato legge solo i propri `user_ai_credits`; un amministratore legge anche gli altri. Non c'è, nel repository, una policy che lasci inserire crediti dal browser.

4. **Evidenze verificate**\
   Tipi `user_ai_credits` e enum `ai_credit_source`. `20260528120000_get_current_ai_quota_wallet_only.sql` righe 56-77. `20260527120000_grant_admin_ai_credits.sql`. `20260530120000_security_governance_hardening_phase1.sql` policy `user_ai_credits_select_owner_admin`. Testo UI in `UserReferralTab.tsx` righe 219-221. Nessun altro file assegna 20 crediti per un referral.

5. **Problema identificato**\
   Il premio non viene scritto. Il testo della scheda dice che lo ricevono entrambi, al momento in cui un amico risulta iscritto con quel codice. Il codice non trasforma quella frase in un accredito. Non si può dedurre dal database se il 20 sia flash o pro: la frase dice solo «Crediti AI Extra», e il secchio extra del saldo è tutto ciò che non è `bonus`.

6. **Decisioni già prese dall'utente**\
   I 20 crediti vanno accreditati davvero quando le condizioni del programma sono valide. I test già fatti non si recuperano. Nessun accredito su account esistenti durante l'audit, e nessuno retroattivo nello sviluppo.

7. **Verifiche ancora mancanti**\
   Nessuna sul fatto che oggi l'accredito non esista: è verificato. Il corpo della RPC remota potrebbe contenere un accredito non versionato: va letto con la query di B-02, senza eseguirla. Se quel corpo accredita in modo diverso dalla frase della scheda, non va seguito alla cieca.

8. **Eventuali decisioni ancora necessarie**\
   Destinatari e importi sono chiusi. La scadenza è chiusa la sera del 13 ottobre 2026: non esiste una durata di piattaforma da copiare, quindi i crediti referral non scadono. Dettaglio nel capitolo «Sera 13 ottobre 2026».

9. **Soluzione consigliata**\
   Gli importi 20 e 0 di questa bozza non valgono più. Valgono 15 Flash e 5 Pro, letti dai flag, sorgente `referral`, senza data di scadenza. Nessun ricalcolo dei conti già esistenti.

10. **Test da eseguire dopo lo sviluppo**\
    Due account nuovi. Invito valido: ciascuno ha una sola riga `referral` con i Flash e i Pro configurati in quel momento (all'inizio 15 e 5). Secondo tentativo: saldo invariato. Codice proprio: saldo invariato. Programma spento: saldo invariato. Account già esistenti: saldo invariato.

11. **Stato**\
    Scritto nel repository la sera del 13 ottobre 2026. Migration non applicata. Test non eseguiti. La RPC remota non è stata letta. Vedi il capitolo in testa.

---

## B-04 — Interruttore «Porta un Amico» in Manutenzione

1. **ID e titolo**\
   B-04. Un solo interruttore globale nel Centro di Controllo.

2. **UI e funzionalità coinvolta**\
   Amministrazione, «Centro di Controllo», scheda «Manutenzione». Già presenti, nello stesso pannello: manutenzione, registrazione nuovi account, tour guidato, premi Gamification. Testo del pannello: «Controlli operativi — manutenzione, accessi e premi Gamification.»\
   Lato utente: la voce «Porta un Amico».

3. **Comportamento attuale**\
   Gli interruttori stanno in `platform_feature_flags`. Chiunque può leggerli (policy `SELECT` per `anon` e `authenticated`). Le modifiche passano solo da `mutate_platform_feature_flag`, che esige `is_td_admin` e scrive `platform_control_audit` (attore, chiave, azione, valore prima e dopo, motivo). Lo storico è la scheda «Storico Audit».\
   Il browser ricarica i flag all'avvio del provider e subito dopo un salvataggio fatto in quella sessione amministrativa. Tornare sulla scheda del browser riallinea solo l'orologio delle programmazioni: non ricarica da solo i flag. Non serve riavviare il server. Non c'è un canale in tempo reale: gli altri browser vedono il nuovo valore al prossimo caricamento dell'applicazione.\
   Il server Express non legge `platform_feature_flags`. L'esempio della registrazione pubblica è solo nel browser (`AuthModal`).\
   Non esiste una chiave referral, inviti o riscatto. Il seed di luglio 2026 non la contiene.

4. **Evidenze verificate**\
   `platformFeatureFlags.ts` (`PLATFORM_CONTROL_UI_TABS`, help dei flag). `MaintenancePanel.tsx` `TOP_FLAG_KEYS`. `PlatformControlContext.tsx` `refreshFlags` all'avvio e dentro `mutateFlag`. `platformControlService.ts`. Migration `20260717160000_platform_control_phase1_configuration_source.sql`: tabella, policy di lettura, RPC, audit, seed. Nessun flag referral in quel seed né nel catalogo TypeScript.

5. **Problema identificato**\
   Nascondere la voce non basta. La registrazione scrive `referred_by` dal browser. Senza un controllo nella funzione di database, una chiamata diretta aggira la scheda. Il server Express, da solo, non vede i flag.

6. **Decisioni già prese dall'utente**\
   - Scheda «Manutenzione».
   - Un solo interruttore per tutta la funzione.
   - OFF: la voce «Porta un Amico» non compare nel profilo.
   - OFF: il server, nel senso di regola non aggirabile dalla UI, blocca l'uso dei codici. Il messaggio è: «La funzione Porta un Amico è temporaneamente disattivata.»
   - OFF: i nuovi account ricevono comunque il proprio codice.
   - OFF: i codici esistenti non si cancellano e non si usano per le operazioni del programma.
   - ON: la voce torna, il riscatto funziona, i controlli e gli accrediti funzionano.

7. **Verifiche ancora mancanti**\
   Nessuna sul meccanismo dei flag. La chiave nuova non è nel database finché non esiste una migration, e quella migration non va applicata in questa audit.

8. **Eventuali decisioni ancora necessarie**\
   Nessuna sul posizionamento, sul numero di interruttori, sul messaggio, né sulla conservazione del codice. Già approvati.

9. **Soluzione consigliata**\
   Una chiave nuova nel catalogo, per esempio `feature.platform.referral`, categoria manutenzione, card in `MaintenancePanel`, riga inserita con una migration nuova sullo stesso schema delle altre. Valore iniziale acceso solo quando riscatto e accredito sono pronti; finché il pulsante è l'avviso di funzione disabilitata, accenderlo mostrerebbe un programma incompleto. Questo è un ordine di sviluppo, non una modifica da fare ora.\
   La UI nasconde la voce in `UserSidebar`, non apre la scheda dal planner e non tratta `porta-un-amico` come ingresso attivo.\
   La funzione di B-02 legge la riga del flag. Se è spenta, non scrive `referred_by` e non inserisce crediti, e restituisce il messaggio approvato. La generazione di `referral_code` alla creazione account resta fuori da quel blocco.\
   Non creare una seconda tabella di configurazione. L'audit del Centro di Controllo registra il cambio tramite la RPC già esistente.\
   Dopo il salvataggio, la sessione amministrativa ricarica i flag da sola. Gli utenti vedono la voce aggiornata al caricamento successivo dell'app.

10. **Test da eseguire dopo lo sviluppo**\
    OFF: la voce non è nel profilo; registrazione con `?ref=` crea l'account e il suo codice, non compila `referred_by`, non accredita, e il tentativo di riscatto risponde con «La funzione Porta un Amico è temporaneamente disattivata.»; i codici già presenti restano. ON: la voce torna; un invito nuovo collega e accredita secondo B-03. Lo storico audit mostra il cambio dell'interruttore. Un browser già aperto vede il nuovo stato dopo un nuovo caricamento, senza riavvio del server.

11. **Stato**\
    Scritto nel repository la sera del 13 ottobre 2026, insieme al riscatto. L'interruttore nasce spento. Migration non applicata. Test non eseguiti.

---

## C-01 — Letture dei profili e policy

1. **ID e titolo**\
   C-01. Chi può leggere `profiles`, per quanto è dimostrabile.

2. **UI e funzionalità coinvolta**\
   Classifica, autore di una domanda community, amici e blocchi, inviti di collaborazione, controllo username, impostazioni profilo, ruolo in upload foto, quote AI legacy, nomi nello storico audit amministrativo, collegamento di un codice invito, collegamento sponsor per email, elenco utenze di prova.

3. **Comportamento attuale**\
   Il ruolo di servizio sul server ignora le policy e restituisce solo le colonne scritte nella rotta. Il browser usa il token dell'utente: decide la policy, che non è nel repository.

   | Percorso | UI | Dati | Perché | Chi lancia la richiesta | Controllo nel codice |
   |---|---|---|---|---|---|
   | `GET /api/bootstrap/profiles` | Classifica | `id`, `name`, `avatar_url`, `xp` | Nomi e punteggi | Chiunque raggiunga l'API | Colonne ristrette. Nessun token |
   | Query diretta di riserva della classifica | Stessa classifica se l'API non risponde | Le stesse quattro colonne | Stesso scopo | Browser | Stesse colonne. Policy ignota |
   | `QaAuthorDetailDialog` | Domanda community, dialogo autore | `name`, `created_at` di un altro id | Nome e data di iscrizione | Browser | Nessuna colonna riservata nel select. Policy ignota |
   | Amici e blocchi | Schede amici | `id`, `name`, `slug`, `avatar_url` | Mostrare persone già collegate | Browser, sugli id già noti | Policy ignota |
   | Ricerca collaborazioni | Inviti | `id` per email o username; nome e slug | Trovare la persona | Browser | La ricerca per email è il caso più sensibile. Policy ignota |
   | Username | Registrazione e impostazioni | `id` dello slug | Sapere se il nome è libero | Browser | Conferma se lo slug esiste. Policy ignota |
   | Impostazioni | Scheda impostazioni | `select('*')` della propria riga | Ricaricare dopo il salvataggio | Browser, filtro sul proprio id | Il filtro è del programma. Se la policy lascia leggere tutte le righe, il filtro non protegge le altre |
   | Upload foto | Caricamento | `role` della propria riga | Capire se è un amministratore | Browser, proprio id | Policy ignota |
   | Quote AI legacy | Schermata quote | `id`, `name`, `email`, `role`, `created_at` | Elenco per le quote | Browser, anche con ricerca email | Nessun controllo di ruolo prima della query in `legacyExtraQuotaCompat.ts` |
   | Audit amministrativo | Storico audit | `id`, `name` | Nome di chi ha agito | Browser, sugli id già nello storico | Policy ignota |
   | Codice invito | Registrazione | `id` del `referral_code` | Collegare l'invitante | Browser | Non è l'email. Policy ignota |
   | Sponsor per email | Collegamento sponsor | `id` a partire dall'email | Associare un profilo | Browser | Policy ignota |
   | `GET /api/user/me` | Profilo proprio | Riga del chiamante | Dati del titolare | Token del chiamante | Verificato nel codice della rotta |
   | `GET /api/user/referrals` | Porta un Amico | `id`, `name`, `avatar_url`, `created_at` | Invitati e guida | Token del chiamante | Solo i profili collegati a lui |
   | `GET /api/admin/profiles` | Gestione utenti | Colonne ampie, inclusa email | Amministrazione | Token amministratore | 401 senza admin |
   | `GET /api/bootstrap/test-accounts` | Collaudo rapido | `id`, `name`, `avatar_url`, `role`, `email` | Schede di prova | Chiunque raggiunga l'API | Solo `is_test_account`. Vedi A-05 |
   | `GET /api/bootstrap/levels` | Livelli | Soglie di gioco, senza dati personali | Livelli | Chiunque | Colonne di gioco |
   | `GET /api/bootstrap/sponsors` | Vetrina sponsor | Colonne pubbliche, solo `approved` e nel periodo | Vetrina | Chiunque | Il ruolo di servizio non restituisce le altre candidature su questa rotta |
   | Elenco admin sponsor | Amministrazione sponsor | Anche gli altri stati | Gestione | Client dell'amministratore, non la rotta pubblica | Non passa dalla vetrina |

   Trigger versionato `profiles_guard_role_change`: un non amministratore non può cambiare `role`. Non regola la lettura.

   Cercate tutte le migration: non compare `ENABLE ROW LEVEL SECURITY` su `public.profiles` né una policy di `SELECT`.

4. **Evidenze verificate**\
   File citati nella prima audit e riletti in questa: `userService.ts`, `QaAuthorDetailDialog.tsx`, `friendService.ts`, `UserFriendsTab.tsx`, `collaborationUserSearchService.ts`, `profileService.ts`, `UserSettingsTab.tsx`, `photoService.ts`, `legacyExtraQuotaCompat.ts`, `AuditHistoryPanel.tsx`, rotte `bootstrap`, `user`, `admin`. Migration `20260530120000_security_governance_hardening_phase1.sql` per il trigger sul ruolo. Policy crediti e flag come in B-03 e B-04. Nessuna query remota.

5. **Problema identificato**\
   Le rotte nuove limitano le colonne quando passa il server. Le letture dirette del browser non sono né dichiarabili sicure né dichiarabili aperte. Le più esposte, se la policy fosse permissiva, sono quote AI (email e ruolo), ricerca collaborazioni per email, e `select('*')` delle impostazioni se il filtro sul proprio id non è ripetuto dal database.

6. **Decisioni già prese dall'utente**\
   L'elenco delle proprie utenze di prova, con email e ruolo, resta com'è per il collaudo. Non cambiarlo in questa fase. Vedi A-05.

7. **Verifiche ancora mancanti**\
   Nel SQL editor del progetto, sola lettura:

   `SELECT polname, polcmd, polroles::regrole[], pg_get_expr(polqual, polrelid) AS using_expr, pg_get_expr(polwithcheck, polrelid) AS check_expr FROM pg_policy WHERE polrelid = 'public.profiles'::regclass;`

   e i grant:

   `SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = 'profiles' AND grantee IN ('anon', 'authenticated');`

   Risultato utile: per `anon` e `authenticated`, quali comandi (`SELECT`, `INSERT`, `UPDATE`) sono consentiti e con quale condizione. Senza questo esito la decisione sulle letture dirette non si chiude.

8. **Eventuali decisioni ancora necessarie**\
   Nessuna sul collaudo. Dopo il risultato della query, andrà deciso se le letture di email dal browser (quote e collaborazioni) devono passare da una rotta amministrativa. Non è decidibile prima.

9. **Soluzione consigliata**\
   Non modificare policy in questa fase. Nello sviluppo successivo non aggiungere nuove `select` dal browser su email o ruolo. Le funzioni già ristrette (classifica, referral, admin profili, sponsor pubblico) restano il modello. Le quote AI e la ricerca per email si spostano dietro un controllo server solo dopo la lettura delle policy e una decisione dedicata.

10. **Test da eseguire dopo lo sviluppo**\
    Nessuno finché le policy non sono lette e non c'è una modifica autorizzata. Quando ci sarà: un utente normale non ottiene l'email di un altro dalla classifica; un amministratore ottiene l'elenco dalla rotta admin; il collaudo mostra ancora le utenze di prova dell'utente.

11. **Stato**\
    Bloccato dalla verifica remota per ogni giudizio di sicurezza sulle query dirette. Le rotte server già ristrette sono verificate nel codice. Il collaudo non va toccato.

---

## Chiusura 13 ottobre 2026

Le correzioni sotto sono nel codice. Non sono state applicate migration, non è stata eseguita `redeem_referral_code`, non sono stati accreditati crediti e non sono state cambiate configurazioni remote.

### A-01 — fatto, in attesa della prova nel browser

Prima: la funzione di reset cambiava identità a ogni aggiornamento. Intervento: `resetRegistrationFormFields` è memorizzata con dipendenze vuote e citata nell'effetto insieme a `isOpen`. File: `src/components/modals/AuthModal.tsx`. La UI non è cambiata. Il passaggio Accedi/Registrati non è tra le dipendenze, quindi non azzera i campi. Biome su questo file segnala ancora solo `href="#"` di «Recupera password?», lasciato di proposito. Prova manuale ancora da fare: scrivere, cambiare vista, chiudere e riaprire.

### A-03 — fatto, in attesa della prova nel browser

Prima: il primo effetto riscriveva il livello con i punti del primo rendering. Intervento: quel effetto chiama ancora `fetchLevelsAsync` e non scrive più il riferimento. Il secondo effetto, con `user.xp` e `user.id`, resta l'unico che apre «Congratulazioni!». File: `src/hooks/core/useAppInitialization.ts`. Non è stato aggiunto `user.xp` al primo effetto. Prova manuale: un solo avviso quando lo stesso utente sale di livello; nessuno al cambio utente.

### A-04 — fatto

L'eccezione del controllo connessione va in console con `[AppInit] connection check failed`. La barra resta «ATTENZIONE: Connessione al database instabile.» File: `useAppInitialization.ts`. Prova manuale con Supabase irraggiungibile non eseguita.

### A-05 — fatto, solo il ramo di produzione

`req` è diventato `_req` nel ramo che risponde 403. Il login di sviluppo, l'elenco con email e ruolo e i ruoli delle utenze di prova non sono stati modificati. File: `server/routes/auth.routes.ts`. `NODE_ENV` del server pubblicato non è stato verificato né cambiato.

### A-06 — non toccato

Il controllo esplicito dei POI in `CityDetailContent.tsx` è invariato.

### A-07 — fatto il log; fatto anche il limite ruoli

Log: in `registerUser` l'eccezione di rete è scritta in console. Il messaggio in finestra resta `Network error in Admin registration.` File: `src/services/userService.ts`.

Limite ruoli, intervento separato e autorizzato. La finestra «Nuova Utenza» già permetteva:
- `admin_all`: user, business, admin_limited, admin_all;
- `admin_limited`: user, business, admin_limited;
- gli altri ruoli del modello (`user`, `business`, `guest`) non creano account;
- `guest` non è tra i ruoli creabili;
- «Collaudo» / «Produzione» non cambia l'elenco.

La stessa regola è ora in `src/domain/admin/creatableAccountRoles.ts`, usata dalla finestra e da `POST /api/admin/create-user`. Il controllo avviene prima di creare l'utente Auth. Un ruolo non consentito, anche in una richiesta costruita a mano, riceve 403 «Ruolo non consentito per questo amministratore.» Un ruolo assente resta `user`, come prima. Chi non è amministratore resta sul 401 già presente. File: `server/routes/admin.routes.ts`, `AdminUserManager.tsx`.

Test automatico eseguito: `npx tsx scripts/smoke-admin-creatable-roles.ts` — esito OK. Non è stata chiamata l'API reale e non è stato creato un account. Prova manuale ancora da fare: dalla finestra, un Admin Limited non vede Admin-All; una richiesta diretta con ruolo `admin_all` e token da Admin Limited riceve 403 e non crea l'utente.

### A-08 — fatto sul tipo, cast lasciati

`rejectSponsor` omette `p_admin_notes` quando la nota non è passata. Il valore predefinito SQL resta NULL e `COALESCE` conserva la nota già salvata. Se la nota c'è, viene inviata come testo. La RPC non è stata modificata. I cast dei join restano. File: `src/services/sponsors/sponsorRequestsService.ts`. Il controllo tipi dell'app, filtrato su questo file, non ha riportato l'errore precedente. Un rifiuto reale non è stato eseguito.

### A-02 — audit aggiornata, sviluppo non fatto

Indirizzo della home comunicato: `https://touringdiary-it.com/`. Non è nel `config.toml` locale, che ha solo `http://127.0.0.1:3000` e `https://127.0.0.1:3000`. Non è stato verificato come Site URL del progetto pubblicato. Non è un percorso di ritorno già esistente.

Testi approvati, da usare quando si svilupperà:
- «Abbiamo inviato un'email per scegliere una nuova password all'indirizzo indicato.»
- «Non siamo riusciti a inviare l'email. Riprova tra qualche minuto.»
- «Questo link non è più valido. Richiedi un nuovo recupero password.»
- «Password aggiornata. Accedi nuovamente.»
- «La password deve essere di almeno 6 caratteri.»

Routing verificato: `AppRouter` ha un catch-all `/:city` e `/*`. Un percorso di un solo segmento verrebbe letto come città. La pagina della nuova password va registrata prima di quelle rotte, nello stesso router, non in una app parallela. Oggi non esiste. Il ritorno da Auth (`PASSWORD_RECOVERY`) non è gestito in `useAppInitialization`.

Il flusso applicativo non è stato scritto: l'indirizzo di ritorno completo non è verificabile e il link funziona solo se quell'indirizzo è nella lista autorizzata del progetto pubblicato. Modificare quella lista è una configurazione remota, non fatta.

Email: nel repository l'SMTP è spento e `email_sent = 2` vale, secondo il commento del file, solo con SMTP acceso. I limiti reali dell'invio predefinito del progetto pubblicato non sono stati letti. Non si dichiara il servizio insufficiente. Per distinguerli: se la chiamata di invio risponde successo e l'email non arriva, è un limite o un mittente del servizio; se la chiamata risponde errore, è il codice o la configurazione rifiutata. Un SMTP dedicato è un passo successivo, solo dopo quella verifica.

Prossimo passo, utente: in Supabase, Authentication, copiare Site URL, Redirect URLs e se c'è un SMTP, senza cambiarli. Poi si potrà aggiungere la pagina e l'indirizzo di ritorno. Cursor non deve modificare DNS o Auth prima di quel dato.

### B-02, B-03, B-04 — audit del mattino

Il pacchetto è stato poi scritto nel repository la sera dello stesso giorno. Vale il capitolo «Sera 13 ottobre 2026». La scadenza non è più una domanda aperta: i crediti referral non scadono.

Decisioni già approvate, non più domande:
- premio a entrambi;
- l'invitante lo riceve solo quando un nuovo invitato completa una registrazione valida con il suo codice;
- inviare link non accredita;
- un invito valido produce un solo premio per ciascun destinatario;
- nessun accredito retroattivo;
- importi iniziali 15 Flash e 5 Pro, modificabili;
- un solo interruttore in Manutenzione, stessa sezione dei due numeri;
- con OFF il codice personale si genera e non si cancella;
- messaggio OFF: «La funzione Porta un Amico è temporaneamente disattivata.»

Nuove evidenze sul portafoglio, verificate nelle migration:
- saldo e consumo contano una riga di `user_ai_credits` solo se `expires_at` è nel futuro (`get_current_ai_quota` e il consumo con `FOR UPDATE`);
- una riga senza scadenza non entra nel saldo e non viene consumata;
- `grant_admin_ai_credits` scrive sorgente `bonus` e richiede un amministratore: non va usata;
- la sorgente `referral` esiste nell'enumerazione e finirebbe nel secchio extra, insieme ad acquisti e promo, se la riga avesse una scadenza futura;
- il componente numerico già presente, `FeatureFlagNumberRow`, accetta solo numeri da 0 a 5 perché serve alle stelle Sponsor. Non può ospitare 15. I flag di tipo numero esistono (`threshold.sponsor_rating_alert_stars`), ma la sezione «Porta un Amico» deve avere campi propri, salvati con `mutate_platform_feature_flag` e quindi nello storico audit. Non un secondo sistema di flag.

Decisione ancora necessaria, una sola: questi crediti scadono oppure no. Non è stata inventata una durata. Proposta semplice, non applicata: se non devono scadere, la lettura del saldo e il consumo vanno estesi alle sole righe `referral` con `expires_at` nullo, senza cambiare acquisti, bonus e abbonamenti. Se devono scadere, serve la durata scelta dall'utente.

Schema proposto, non scritto come migration e non applicato:
- tre chiavi nel catalogo flag, scheda Manutenzione, sezione «Porta un Amico»: un booleano e due numeri (Flash, Pro), default 15 e 5, minimo 0, rifiuto dei valori non numerici;
- una funzione di database, transazionale, che legge il flag, rifiuta programma spento con il messaggio approvato, rifiuta codice proprio e secondo collegamento, scrive `referred_by`, inserisce due righe `user_ai_credits` con sorgente `referral` e gli importi letti in quel momento, e impedisce la stessa coppia con un vincolo unico;
- la registrazione pubblica deve passare da quella funzione, perché oggi scrive `referred_by` dal browser;
- i valori cambiati dopo valgono per gli inviti successivi, non per le righe già scritte;
- l'interruttore resta spento finché la prova su account nuovi non è passata.

La RPC `redeem_referral_code` non è stata letta sul database remoto e non è stata eseguita. Senza il suo corpo non si sviluppa il pacchetto e non si richiama il vecchio client.

Query da eseguire dall'utente, SQL editor, sola lettura. Non eseguire `SELECT redeem_referral_code(...)`.

1. Aprire il progetto Supabase, SQL Editor.
2. Incollare ed eseguire:

`SELECT pg_get_functiondef(p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'redeem_referral_code';`

3. Poi:

`SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'profiles' AND (indexdef ILIKE '%referral%' OR indexdef ILIKE '%referred_by%');`

4. Copiare l'esito, anche se è vuoto, e riportarlo. Vuoto significa che la funzione o l'indice non ci sono sul database raggiunto.

### C-01 — ancora bloccato sulle policy remote

Il limite ruoli della creazione account è stato chiuso nel codice (A-07). L'elenco utenze di prova non è stato modificato. Le letture dirette di `profiles` restano senza giudizio di sicurezza.

Istruzioni per l'utente, senza modificare nulla:
1. Stesso SQL Editor.
2. Eseguire la query delle policy e quella dei grant già scritte nel punto C-01 più sopra.
3. Copiare le righe. Se non ci sono righe, scriverlo: significa che su quel database non risulta una policy.
4. Non eseguire `CREATE POLICY`, `ALTER` o `GRANT`.

### Controlli eseguiti il 13 ottobre 2026

- Smoke ruoli: OK.
- Biome sui file toccati: gli altri file sono puliti; `AuthModal.tsx` conserva l'errore `href="#"` non autorizzato a essere cambiato.
- `tsc -p tsconfig.app.json` termina ancora con errori preesistenti del progetto. Nel filtro su AuthModal, useAppInitialization, userService, sponsorRequestsService, AdminUserManager, creatableAccountRoles e CityDetailContent non è comparso alcun errore.
- Il server non è nel progetto tipi dell'app. Il ramo `_req` e il 403 ruoli sono stati controllati nel codice e nello smoke della funzione pura, non con una chiamata HTTP.
- Prove nel browser non eseguite.

## 17 ottobre 2026 — D-12, visibilità degli itinerari editoriali

Decisione approvata: **C**. I visitatori vedono gli itinerari pubblicati Community (`community`), Ufficiali (`official`) e Smart Trends (`ai`). Bozze personali e Workspace restano privati.

Il requisito è nel piano `AI_CONTEXT/AI_SECURITY_AUTHORIZATION_TEST_PLAN.md`. Il file SQL locale `20261017120000` la recepisce e non è applicato al database remoto. D-12 non è un test superato. D-10 e D-11, in questo registro come recupero password e collaudo rapido, restano fuori da quel lavoro.

## Stato del lavoro

Questo paragrafo descrive il mattino. Lo stato della sera è nel capitolo in testa: Porta un Amico è nel repository e non è applicato al database; C-01 è solo audit; A-08 ha una migration candidata non applicata; A-02 non è sviluppato; A-05 non è stato modificato.
