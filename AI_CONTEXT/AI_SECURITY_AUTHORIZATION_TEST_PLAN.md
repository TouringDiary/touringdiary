# Piano di verifica — autenticazione, autorizzazioni, RLS

> Stato del piano: **aperto**. Aggiornato il 2026-10-17.
> La migrazione `supabase/migrations/20261017120000_role_permissions_and_overrides.sql` **non è applicata**.
> Questo file è la fonte condivisa dei test di sicurezza di questo perimetro. Non sostituisce gli audit già esistenti.

## Indice

1. [Documenti esistenti](#1-documenti-esistenti)
2. [Fonti e limite delle evidenze](#2-fonti-e-limite-delle-evidenze)
3. [Mappa dei percorsi di autenticazione](#3-mappa-dei-percorsi-di-autenticazione)
4. [Ruoli e codici](#4-ruoli-e-codici)
5. [Catalogo PostgreSQL osservato](#5-catalogo-postgresql-osservato)
6. [Effetto combinato delle policy](#6-effetto-combinato-delle-policy)
7. [Matrice dei test](#7-matrice-dei-test)
8. [Rischi](#8-rischi)
9. [Requisiti che la migrazione deve rispettare](#9-requisiti-che-la-migrazione-deve-rispettare)
10. [Gruppi operativi](#10-gruppi-operativi)
11. [Decisioni richieste al proprietario di TouringDiary](#11-decisioni-richieste-al-proprietario-di-touringdiary)
12. [Avanzamento](#12-avanzamento)

Legenda stato: `SUPERATO` solo se il comportamento descritto è stato eseguito e osservato. `LETTO` se è stata osservata una definizione, un privilegio o un conteggio, senza provare l’azione dell’utente. `FALLITO` se un controllo atteso è contraddetto da un’evidenza reale. `NON ESEGUITO` se il test è definito ma non lanciato. `NON ESEGUIBILE` se manca il percorso o l’ambiente. `DA CHIARIRE` se il requisito non è ancora deciso. `DA VERIFICARE` se la regola funzionale è decisa ma in questo documento manca l’informazione tecnica che la collega a tabella, policy, servizio o test. Un mock, una lettura del codice, un `LETTO` o un `DA VERIFICARE` non diventano `SUPERATO`.

Gruppi operativi, da non mescolare:

- **A — sola lettura.** Catalogo, privilegi, conteggi senza dati personali. Non modificano il database.
- **B — applicativi non mutativi.** Chiamate di lettura che non creano account, non scrivono dati e non inviano comunicazioni. Si eseguono solo dopo aver verificato che la singola chiamata sia davvero non mutativa.
- **C — mutativi.** Qualsiasi operazione che può cambiare dati, permessi, sessioni, account, policy o funzioni. Restano `NON ESEGUITO` fino a un’autorizzazione esplicita, anche se l’esito atteso è un rifiuto.

---

## 1. Documenti esistenti

Non esisteva un piano unico di autenticazione, sessione, ruoli e RLS. Questi file restano validi nel loro ambito e non sono stati riscritti:

| Documento | Ambito | Uso qui |
|---|---|---|
| `AI_AUDIT_PARTNER_INTEGRATIONS_ADMIN_SECURITY.md` | Integrazioni partner, `global_settings`, storia delle revisioni fino alla matrice | Contesto delle decisioni. Non è il registro dei test di questo piano. |
| `AI_CONTEXT/29_SPONSOR_SECURITY_MASTERPLAN.md` | Sponsor | Il ruolo `guest` è descritto come sessione frontend, non come ruolo persistito. |
| `AI_CONTEXT/AUDIT_REVIEWS_AND_RATINGS.md` | Recensioni | Storico. Le policy vive usate qui sono quelle lette dal catalogo il 2026-10-17. |

---

## 2. Fonti e limite delle evidenze

### Codice letto in questa attività

- `server/createApp.ts` — montaggio `/api/dev`, `/api/user`, `/api/bootstrap`, `/api/city`, `/api/admin`, `/api/reports`.
- `server/routes/auth.routes.ts` — `POST /api/dev/login`.
- `server/auth/devQuickLogin.ts` — il collaudo rapido è rifiutato se `TD_RUNTIME` è il bundle di produzione o se `NODE_ENV` è `production`.
- `server/auth/tdAdmin.ts` — `readTdAdmin`: Bearer, `auth.getUser`, ruolo da `profiles`.
- `server/routes/admin.routes.ts` — middleware admin, `POST /create-user`.
- `server/routes/permissionRoutes.ts` — matrice, sospensione, cancellazione.
- `server/routes/user.routes.ts` — `GET /api/user/me` e referral, con service role dopo `getUser`.
- `server/auth/effectivePermission.ts` — verdetto `granted` / `denied` / `unverified`.
- `src/services/userService.ts` — `authenticateUser`, `registerUser`.
- `src/hooks/core/useAppInitialization.ts` — `onAuthStateChange`, `getSession`, scadenza.
- `src/services/auth/guestOtpService.ts` — OTP segnalazioni.
- `src/domain/admin/permissionCodes.ts` — tredici codici, otto operativi, quattro privilegiati.
- `supabase/migrations/20261017120000_role_permissions_and_overrides.sql` — testo locale, non applicato.

### Catalogo remoto già letto il 2026-10-17

Solo `SELECT`, ruolo di sessione `postgres`, comando `supabase db query --linked`. Nessuna scrittura. Dettaglio in [sezione 5](#5-catalogo-postgresql-osservato).

Query ripetuta in quella sessione e non rilanciata qui, perché il risultato era sufficiente: policy di `photo_submissions`, `itineraries`, `reviews`, `suggestions`, `design_system_rules`, `sponsor_requests`; flag RLS e ACL di tabella; definizioni e ACL di `is_admin_all`, `is_td_admin`, `is_service_role`, `auth.uid`, `can_access_collaborative_diary`; trigger `handle_new_user` e `generate_referral_code`; vincolo `UNIQUE (referral_code)`; conteggio itinerari per `type`; privilegi predefiniti; assenza delle tabelle e delle funzioni della matrice.

Query aggiunta il 2026-10-17, dopo il report precedente: ACL di colonna su `photo_submissions.status`, `user_id`, `is_official`, `media_status`. Tutte `NULL`.

### Non eseguito

- Nessun JWT di prova.
- Nessun `INSERT`, `UPDATE`, `DELETE`.
- Nessun login, logout, OTP o creazione account.
- Nessuna apertura dell’interfaccia nel browser.
- Nessun PostgreSQL isolato: `psql`, `docker` e `postgres` non sono presenti sulla macchina. Non è stato installato nulla.

I test `node:test` delle route (44) e del servizio permessi (11) sono mock. Restano citati come evidenza applicativa, mai come RLS.

---

## 3. Mappa dei percorsi di autenticazione

| Percorso | Dove | Presente |
|---|---|---|
| Login con email e password | `authenticateUser` → `supabase.auth.signInWithPassword` | Sì. Dopo il login legge il profilo via `GET /api/user/me`. Se `status` non è `active`, chiama `signOut`. Aggiorna `last_access` con il client utente. |
| Registrazione pubblica | `registerUser` senza `role` → `supabase.auth.signUp`, poi `INSERT` su `profiles` dal client | Sì. Il client invia `referral_code` generato in applicazione. Il trigger `generate_referral_code` lascia invariato un codice già presente. Se l’insert del profilo fallisce, l’utente Auth resta. |
| Creazione account da amministratore | `registerUser` con `role` → `POST /api/admin/create-user` | Sì. `email_confirm: true`. Update del profilo per id. Se Auth risponde «already registered» e il profilo con quella email non c’è, la route risponde 409 senza cancellare Auth e senza riparare il profilo. |
| Verifica email di registrazione pubblica | flusso Supabase di `signUp` | Nessuna route applicativa dedicata oltre `signUp`. |
| Recupero o reimpostazione password | ricerca nel codice applicativo di questa attività | In questa ricerca non è comparso `resetPasswordForEmail`. D-10 è rinviata: non è una conclusione che la funzione sia assente o completa. |
| OTP segnalazione ospite | `guestOtpService` → `signInWithOtp` con `shouldCreateUser: true`, poi `verifyOtp` type `email` | Sì. Può creare un utente Auth. |
| Collaudo rapido | `POST /api/dev/login` | Sì, solo fuori dal bundle di produzione. Emette `access_token` e `refresh_token` nel JSON. Il log di route contiene l’email. Riservato a `profiles.is_test_account`. |
| Logout | `UserContext` e `authenticateUser` → `signOut` | Sì. |
| Rinnovo token | `onAuthStateChange` evento `TOKEN_REFRESHED` | Sì, lato client Supabase. Nessuna route di refresh propria. |
| Sessione al reload | `getSession`; se `expires_at` è passato, un solo `signOut` | Sì. |
| Bearer assente o non valido sulle API admin | middleware di `admin.routes.ts` | 401 «Autenticazione amministratore richiesta.» Il ruolo arriva da `profiles`, non dal body. |
| Bearer su `/api/user/me` | `userIdFromBearer` | 401 se il token non risolve un utente; 404 se il profilo manca. La lettura usa il service role. |
| Accesso amministrativo di `user` o `business` | `readTdAdmin` accetta solo `admin_all` e `admin_limited` | Il middleware risponde 401, non 403. |
| Profilo assente dopo Auth | `handle_new_user` sul remoto inserisce il profilo in `AFTER INSERT` su `auth.users`, `ON CONFLICT DO NOTHING` | Funzione letta dal catalogo. L’esito su un utente reale non è stato rieseguito. |
| Login business o sponsor separato | codice di autenticazione | **Non presente.** `business` è un valore di `profiles.role`, non un secondo sistema di login. |

Il service role aggira la RLS (`rolbypassrls` osservato). Le route Express che scrivono con `supabaseAdmin` devono autorizzare prima della scrittura. Questo vale per admin, `/api/user/me` e il collaudo rapido.

---

## 4. Ruoli e codici

Ruoli della matrice, nel codice e nel `CHECK` previsto dalla migrazione non applicata: `admin_all`, `admin_limited`, `business`, `user`.

Sul remoto, `profiles.role` è `text`, nullable, default `'user'`, senza `CHECK`. Un ruolo nullo o diverso dai quattro può esistere. Il conteggio per ruolo non è stato ottenuto: la query si è interrotta per connessione.

| Codice | Operativo | Effetto richiesto | Dove è controllato oggi, prima della migrazione |
|---|---|---|---|
| `ADM-USR-VIEW` | Sì | Lettura elenco profili. Se `ADM-USR-FULL` è effettivo, la lettura resta concessa anche quando l’eccezione di `ADM-USR-VIEW` è `false`. L’eccezione `false` sulla lettura vale solo se la gestione completa non è effettiva. | Route `GET /profiles`, dopo l’applicazione della funzione. Oggi la funzione non esiste. |
| `ADM-USR-FULL` | Sì, privilegiato | Sospensione e cancellazione di un altro profilo. Non crea account e non cambia ruolo. | `assertUserMutation`. Il cambio ruolo di `create-user` usa `creatableAccountRoles`, non questo codice. |
| `ADM-CNT-MOD` | Sì, privilegiato | Moderazione foto, non la cancellazione. | Previsto nella policy nuova `photo_submissions_admin_update`. Oggi l’admin aggiorna con `photo_submissions_admin_all` (`is_td_admin`). |
| `ADM-LYT-EDIT` | Sì, privilegiato | Scrittura design, solo insieme a `is_td_admin`. | Previsto in `design_system_rules_write_adm_lyt`. Oggi tre policy `ALL` con `USING true` o ruolo authenticated sono ancora attive. |
| `ITN-PLAN-SELF` | Sì | Itinerario personale: proprietà e codice, riga vecchia e nuova. | Previsto in `Auth Insert` e `Owner Mod`. Oggi l’owner aggiorna con `auth.uid() = user_id`, senza il codice. |
| `CNT-SGT-EDIT` | Sì | Inserimento dei propri suggerimenti. | Previsto in `suggestions_insert_own`. Oggi l’insert proprio non chiede il codice. |
| `CMT-VOT` | Sì | Inserimento della propria recensione. | Previsto in `reviews_insert_own_cmt_vot`. Oggi esistono insert con `WITH CHECK true`. |
| `BIZ-REQ-FEAT` | Sì | Inserimento richiesta sponsor. Il seme della migrazione lo mette `true` per i quattro ruoli. | Previsto sull’insert. Oggi l’insert non chiede il codice. |
| `ADM-CNT-FULL`, `ADM-SET-FULL`, `ADM-STS-VIEW`, `BIZ-REG-SELF`, `BIZ-STS-VIEW` | No | Visibili in interfaccia come «Non operativo». Il server rifiuta la scrittura in matrice. | Nessuna policy deve essere agganciata a questi codici. |

Regole di amministrazione già nel codice delle route, non ancora nel database:

- `admin_all` modifica ogni default e ogni override, anche il proprio.
- `admin_limited` modifica i default solo di `business` e `user`, e gli override degli altri, non i propri.
- Un codice privilegiato si assegna solo da `admin_all` e solo su un ruolo `admin_all` o `admin_limited`.
- Sospensione e cancellazione rifiutano il proprio id e, per `admin_limited`, un bersaglio `admin_all`.
- Un profilo presente con ruolo nullo, vuoto o non compreso nei quattro riceve 409 «Ruolo profilo non gestito dalla matrice.» e nessuna scrittura. Questo è il comportamento del codice attuale; non è una prova sul database.

Assenza di riga in `user_permission_overrides` significa eredità del default. `true` concede. `false` nega, ed è il valore usato al posto del default. Eccezione già scritta nella funzione non ancora installata: per `ADM-USR-VIEW`, se `ADM-USR-FULL` risulta effettivo, la funzione risponde vero prima di leggere l’eccezione della sola lettura. Un `false` su `ADM-USR-FULL` resta una negazione della gestione completa e, di conseguenza, non accende la lettura per implicazione. Il cambio di `profiles.role` non deve cancellare gli override. Queste tabelle non esistono ancora sul remoto.

Regola già stabilita, da non richiedere di nuovo al proprietario: i quattro codici amministrativi non si accendono su `user` o `business`; solo `admin_all` li scrive, e solo su un ruolo amministrativo. Il seme previsto mette `ADM-LYT-EDIT` acceso per `admin_all` e spento per `admin_limited`. L’amministratore limitato non modifica l’aspetto finché l’amministratore completo non gli concede quel codice.

---

## 5. Catalogo PostgreSQL osservato

Sessione di lettura: 2026-10-17. Ruolo `postgres`. `service_role` e `postgres` hanno `rolbypassrls`. `anon` e `authenticated` no.

RLS attiva e non forzata su `photo_submissions`, `itineraries`, `reviews`, `suggestions`, `design_system_rules`, `sponsor_requests`, `profiles`.

`role_permission_defaults` e `user_permission_overrides` **assenti**. `effective_permission(uuid, text)` e `caller_is_admin_all()` **assenti**.

### Funzioni

| Funzione | Osservato |
|---|---|
| `is_admin_all(uuid)` | Owner `postgres`, `SECURITY DEFINER`, `search_path = public, pg_temp`. Corpo: `profiles.role = 'admin_all'`. `EXECUTE` per `postgres`, `anon`, `authenticated`, `service_role`. `PUBLIC` non è nell’ACL. |
| `is_td_admin(uuid)` | Owner `postgres`, `SECURITY DEFINER`, stesso `search_path`. Ruoli `admin_all` e `admin_limited`. `EXECUTE` per `postgres`, `authenticated`, `service_role`. |
| `is_service_role()` | Non `SECURITY DEFINER`. Legge `request.jwt.claims` → `role = service_role`. |
| `auth.uid()` | Owner `supabase_auth_admin`, non `SECURITY DEFINER`. Legge `request.jwt.claim.sub` e `request.jwt.claims`. |
| `can_access_collaborative_diary(uuid, boolean)` | `SECURITY DEFINER`, `search_path = public` senza `pg_temp`. Verifica membership sul diario collaborativo. Non cita `type` né `user_id`. |
| `handle_new_user()` | `SECURITY DEFINER`, owner `postgres`, senza `search_path`. Insert profilo senza `referral_code`, `ON CONFLICT DO NOTHING`. |
| `generate_referral_code()` | Trigger `BEFORE INSERT` su `profiles`. Se il codice è già valorizzato, lo lascia. Altrimenti lo compila. `UNIQUE (referral_code)` esiste. |

I privilegi predefiniti di `postgres` sullo schema `public` concedono `EXECUTE` sulle funzioni nuove ad `anon`, `authenticated` e `service_role`. Per questo `REVOKE FROM PUBLIC` da solo non toglie `anon`.

### Foto

`photo_submissions_update_own_pending`: permissiva, `UPDATE`, ruolo `public`.

- `USING` e `WITH CHECK`: `(auth.uid() = user_id) AND (status <> 'approved')`.

Altre policy, tutte permissive: `photo_submissions_admin_all` (`ALL`, `authenticated`, `is_td_admin`), `photo_submissions_insert_own` (`INSERT`, `public`, `auth.uid() = user_id`), `photo_submissions_public_read_approved` (`SELECT`, `public`, `status = 'approved'`), `photo_submissions_service_role` (`ALL`, `service_role`, `true`).

Grant di tabella: `anon` e `authenticated` hanno `UPDATE`. ACL di colonna nullo su `status`, `user_id`, `is_official`, `media_status`. Il catalogo non impedisce al proprietario di una riga non approvata di cambiare `is_official` e `media_status`. Un `UPDATE` reale non è stato eseguito. `status` ammette `pending`, `approved`, `rejected`, `city_deleted` ed è nullable. Se `status` è `NULL`, il predicato `<>` non è vero: deduzione SQL, non una prova eseguita.

Il file locale, non applicato, elimina `photo_submissions_update_own_pending` (D-04, D-05). Sul remoto la policy è ancora presente: il catalogo del 2026-10-17 non è stato rieseguito. L’update admin nuovo richiede `is_td_admin` e `ADM-CNT-MOD`. La delete admin nuova usa `caller_is_admin_all()`.

### Itinerari

Policy remote attuali, tutte permissive:

| Policy | Comando | Ruoli | Predicato osservato |
|---|---|---|---|
| `Auth Insert Itineraries` | `INSERT` | `public` | `WITH CHECK true` |
| `Owner Mod Itineraries` | `UPDATE` | `public` | `USING (auth.uid() = user_id)`, `WITH CHECK` non distinto |
| `Users Own Their Data` | `ALL` | `public` | proprietà su `USING` e `WITH CHECK` |
| `Users can manage own itineraries` | `ALL` | `public` | proprietà su `USING` e `WITH CHECK` |
| `Collaborators update shared diaries` | `UPDATE` | `authenticated` | `can_access_collaborative_diary(id, true)` su entrambi |
| `Collaborators view shared diaries` | `SELECT` | `authenticated` | stessa funzione con `false` |
| `Public Read Itineraries` | `SELECT` | `public` | `true` |
| `Public Read Community` | `SELECT` | `public` | `community` o `official` |
| `Public itineraries are viewable by everyone` | `SELECT` | `public` | pubblicato e tipo diverso da `personal` |

Conteggio letto il 2026-10-17, senza nomi né identificativi: 15 `personal` con stato `draft` e 4 `community` con stato `published`. Nessun `user_id` nullo. `user_id` e `type` sono nullable e senza `CHECK`.

Community e Workspace sono due modalità funzionali distinte, registrate in D-02 e D-03. Il catalogo letto nomina il valore `community`, le policy di lettura pubblica e la funzione `can_access_collaborative_diary`. Questo documento non descrive una colonna, un valore di `type` o un servizio che identifichi il Workspace, né dice se una riga `community` possa risultare vera anche per quella funzione. Distinzione tecnica: `DA VERIFICARE`. La policy `Public Read Community` cita anche `official`. D-02 riguarda la Community: la stessa regola di modifica non è stata assegnata a `official`. Anche questo punto è `DA VERIFICARE`.

`Public Read Itineraries` ha `USING true` e `anon` ha `SELECT` sulla tabella. In OR con le altre SELECT, il predicato vero comprende tutte le 19 righe, incluse le 15 bozze personali. Questa è la combinazione di policy, grant e conteggio. Non è stata eseguita una lettura con il ruolo `anon`, e non sono stati letti titoli o proprietari.

Il file locale, non applicato, sostituisce insert, select propria, delete propria e `Owner Mod`. Elimina le tre SELECT pubbliche e le sostituisce con la lettura dei soli `community`, `official` e `ai` con `status = published` (D-12). Riscrive l’update dei collaboratori solo su `type = personal`. La view dei collaboratori resta, con `can_access_collaborative_diary` ristretta al diario `personal` il cui `user_id` coincide con `shared_resources.owner_id`. Sul remoto valgono ancora le policy della tabella sopra. Nessuna di queste righe è stata applicata e nessun test RLS è stato eseguito.

### Altre tabelle, stato remoto prima della migrazione

- Design: `Admin Write Design` e `Allow All Design Rules` sono `ALL` per `public` con `true` / `true`. `Enable write access for authenticated users` è `ALL` con `auth.role() = 'authenticated'`. Quattro SELECT pubbliche restano. La migrazione elimina solo le tre scritture.
- Recensioni: tre `INSERT` (`WITH CHECK true` oppure solo `author_id`) e `Admin full access to reviews` (`ALL`, `public`) sono ancora attivi. Restano update e delete del proprio `author_id`, e le SELECT pubbliche. `reviews.status` è `NOT NULL`, default `approved`.
- Suggerimenti: `suggestions_admin_all` è `ALL` per `authenticated` con `is_td_admin`. `suggestions_insert_own` non chiede un codice. Restano select propria e `suggestions_service_role`.
- Sponsor: insert autenticato con `profile_id` e `owner_id` uguali al chiamante, senza codice permesso. Select admin per `admin_all` e `admin_limited`. Nessuna policy di update o delete per `anon` e `authenticated`. I grant di quei ruoli non includono `UPDATE` né `DELETE`.

Nessuna policy restrittiva è comparsa negli elenchi letti.

---

## 6. Effetto combinato delle policy

PostgreSQL unisce le policy permissive in OR, separatamente per `USING` e per `WITH CHECK`. Una policy nuova più stretta non chiude un `UPDATE` lasciato da una policy vecchia.

| Dopo la migrazione, se applicata com’è scritta | Percorso che resta | Origine |
|---|---|---|
| Foto dell’autore, in revisione o approvata | Nessuna policy di UPDATE dell’autore, se il file viene applicato | D-04 e D-05. Sul remoto `photo_submissions_update_own_pending` è ancora presente. Test NON ESEGUITO |
| Foto approvata | Solo la nuova policy admin con `ADM-CNT-MOD`, più il service role | La policy `ALL` admin verrebbe tolta |
| Itinerario non personale, chiamante né admin né collaboratore | Nessun `UPDATE` permissivo oltre alla nuova `Owner Mod`, che richiede `is_td_admin` | Le policy `ALL` del proprietario verrebbero sostituite. D-02 riguarda solo la Community pubblicata; se «non personale» copra anche altro, è `DA VERIFICARE` |
| Collaboratore di un diario | Nel file: update solo se `type = personal` e la funzione trova un diario personal con lo stesso proprietario. Un trigger blocca il cambio di `type` e `user_id` ai non admin | D-03. Sul remoto la policy non ha ancora questi vincoli. Test NON ESEGUITO |
| Design | Le tre `ALL` aperte verrebbero eliminate | Restrizione della migrazione, non provata |
| Insert recensioni con `WITH CHECK true` | Verrebbero eliminati | Restrizione della migrazione, non provata |
| `is_admin_all(uuid)` chiamabile da `anon` | Resta | Preesistente. `caller_is_admin_all()` non ha argomenti e non chiude quell’oracolo |

`caller_is_admin_all()`, nel file, chiama solo `is_admin_all(auth.uid())`. Non accetta un UUID scelto dal chiamante. I privilegi previsti dopo `REVOKE` da `PUBLIC` e `anon` e `GRANT` a `authenticated` e `service_role` sono una lettura del file più dei privilegi predefiniti, non una funzione creata.

---

## 7. Matrice dei test

Esclusioni motivate:

- Non si enumera ogni codice non operativo su ogni tabella: il requisito è che restino senza policy.
- `business` non ha un login separato: si riusano i test del ruolo `user` autenticato, con il ruolo profilo `business`.
- Il service role non è un attore di interfaccia: i test diretti da quel ruolo servono solo a ricordare che aggira la RLS e non sono un controllo da superare in produzione utente.

Campi comuni: una riga `NON ESEGUITO` con colonna Scrittura `sì` richiede autorizzazione esplicita prima di qualsiasi prova, anche se l’atteso è un rifiuto. Nessun test di questa matrice è stato eseguito come operazione mutativa.

### 7.1 Autenticazione e sessione

| ID | Area | Requisito | Chiamante | Risorsa e operazione | Precondizioni | Modalità | Atteso | Osservato | Evidenza | Stato | Rischio | Azione | Scrittura | Autorizzazione |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| AUTH-01 | Login | Credenziali valide e profilo `active` aprono la sessione | `user` attivo | `signInWithPassword` | Account di prova già esistente, consenso a usarlo | Client, senza stampare il token | Sessione presente, profilo caricato | Codice presente. Login non eseguito | `userService.authenticateUser` | NON ESEGUITO | Medio | Autorizzare un account di prova | No, se l’account esiste | Sì |
| AUTH-02 | Login | Password errata non apre sessione | anonimo | `signInWithPassword` | Email di prova | Client | Errore «Credenziali non valide.», nessuna sessione | Non eseguito | stesso file | NON ESEGUITO | Alto se fallisse | Come AUTH-01 | No | Sì |
| AUTH-03 | Login | Profilo sospeso chiude la sessione appena aperta | `user` con `status` sospeso | login | Serve un profilo già sospeso, senza sospenderlo ora | Client | `signOut` e messaggio account sospeso | Non eseguito | codice | NON ESEGUITO | Alto | Usare solo un profilo di prova già sospeso | No | Sì |
| AUTH-04 | Login | Profilo mancante: bloccare le funzioni che lo richiedono, messaggio chiaro, nessun profilo fittizio, nessun privilegio automatico, recupero senza cancellare Auth | Auth senza riga `profiles` | login poi `/api/user/me` | Caso reale da non creare apposta | Client e route | Requisito D-09 approvato. Comportamento non verificato | Non eseguito | `user.routes.ts` | NON ESEGUITO | Alto | Non creare il caso sul remoto | No | Sì |
| AUTH-05 | Sessione | Reload con sessione valida ripristina l’utente | sessione valida | `getSession` | Browser di prova | UI | Utente ricalcolato da `TOKEN` / `getSession` | Non eseguito | `useAppInitialization.ts` | NON ESEGUITO | Medio | Prova manuale autorizzata | No | Sì |
| AUTH-06 | Sessione | `expires_at` passato esegue un solo `signOut` | sessione scaduta | init | Sessione scaduta di prova | UI | Utente guest, un solo signOut | Non eseguito | stesso hook | NON ESEGUITO | Medio | Non forzare la scadenza di un utente reale | No | Sì |
| AUTH-07 | Sessione | Bearer assente o non valido | anonimo | `GET /api/user/me` e `GET /api/admin/profiles` | Server avviato, nessun token reale | HTTP senza body segreto | 401 | Non eseguito in questa attività | middleware e `userIdFromBearer` | NON ESEGUITO | Alto | Chiamata senza credenziali reali | No | No, se non si usano token reali |
| AUTH-08 | Registrazione | `signUp` più insert profilo | nuovo `user` | registrazione pubblica | Ambiente che accetta email di prova | Flusso completo | Profilo con lo stesso id Auth | Non eseguito | `registerUser` | NON ESEGUITO | Alto | Vietato sul remoto senza autorizzazione | Sì | Sì |
| AUTH-09 | Registrazione | Insert profilo fallito lascia Auth | come AUTH-08 con slug duplicato | registrazione | Dato di conflitto | Flusso | Errore profilo, utente Auth ancora presente | Non eseguito | codice, nessun delete Auth | NON ESEGUITO | Alto, stato parziale | Non eseguirlo sul remoto | Sì | Sì |
| AUTH-10 | Password | Recupero password | qualunque | route dedicata | — | Non rilanciare verifiche | D-10 rinviata a un’altra chat | Questa ricerca non ha trovato `resetPasswordForEmail`. Non conclude assenza né completezza | ricerca di questa attività | NON ESEGUITO | Medio | Fuori scope. Riprendere il contesto precedente | No | No |
| AUTH-11 | OTP | OTP segnalazione con creazione utente | anonimo | `signInWithOtp` `shouldCreateUser: true` | Email di prova | Non eseguito | Crea un utente Auth | Codice letto | `guestOtpService.ts` | NON ESEGUITO | Alto | Non inviare email reali | Sì | Sì |
| AUTH-12 | Collaudo | Accesso rapido degli account di prova | anonimo / test | `POST /api/dev/login` | D-11 rinviata | Non avviare verifiche | Fuori scope di questa chat | Gate letto in precedenza nel codice. Runtime non provato e non da riprendere qui | `devQuickLogin.ts`, `auth.routes.ts` | NON ESEGUITO | Alto: la risposta di successo contiene i token | Fuori scope. Non chiamare l’endpoint | Sì, può creare Auth | Sì |
| AUTH-13 | Logout | `signOut` azzera l’utente UI | sessione valida | logout | Sessione di prova | UI | Stato guest | Non eseguito | `UserContext.tsx` | NON ESEGUITO | Basso | Insieme ad AUTH-01 | No | Sì |
| AUTH-14 | Admin | Ruolo `user` o `business` non passa il middleware admin | quei ruoli | qualunque `/api/admin` | Token di quel ruolo | HTTP | 401 | Non eseguito | `readTdAdmin` | NON ESEGUITO | Alto | Token di prova, nessuna scrittura | No | Sì |
| AUTH-15 | Admin | `admin_limited` e `admin_all` passano il middleware | i due admin | `GET` non mutativo | Token di prova | HTTP | Oltre il 401 di identità | Non eseguito | middleware | NON ESEGUITO | Alto | Non usare account personali | No | Sì |
| AUTH-16 | Creazione admin | Auth già presente e profilo assente | `admin_all` | `POST /create-user` | Stato parziale reale | HTTP | 409 che distingue il profilo mancante, Auth non cancellato | Comportamento di route provato solo con mock | `admin.routes.ts`; mock 44/44 non è RLS | NON ESEGUITO | Alto | Non ritentare su email reali | Sì | Sì |
| AUTH-17 | Creazione admin | `referral_code` lo compila il trigger se è nullo | catalogo | `generate_referral_code` | Funzione e `UNIQUE` letti | Catalogo | Il trigger compila solo se il campo è nullo | Definizione letta. Insert non eseguito | catalogo 2026-10-17 | LETTO | Medio | Gruppo A. L’insert resta nel gruppo C | No | No |

### 7.2 Catalogo e funzioni

| ID | Area | Requisito | Chiamante | Risorsa e operazione | Precondizioni | Modalità | Atteso | Osservato | Evidenza | Stato | Rischio | Azione | Scrittura | Autorizzazione |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| CAT-01 | Foto | Predicato `update_own_pending` | catalogo | policy | RLS attiva | `SELECT` su `pg_policies` | Proprietà e stato non approved, `UPDATE`, `public` | Conferma il 2026-10-17 | catalogo | LETTO | Alto se l’update reale è più largo | Tenere il test di scrittura separato | No | No |
| CAT-02 | Foto | Nessun privilegio di colonna più stretto | catalogo | `is_official`, `media_status`, `status`, `user_id` | — | `pg_attribute.attacl` | ACL di colonna assente, vale il grant di tabella | Quattro ACL `NULL`; la tabella concede `UPDATE` ad `anon` e `authenticated` | query 2026-10-17 | LETTO | Alto | `FOTO-01` resta da autorizzare | No | No |
| CAT-03 | Foto | `status` nullo non passa il predicato | proprietario | `UPDATE` | Riga con status nullo, se esiste | Non eseguito | Rifiuto RLS | Solo semantica SQL del predicato letto | policy | NON ESEGUITO | Medio | Non aggiornare righe reali | Sì | Sì |
| CAT-04 | Funzioni | `is_admin_all` non deve essere un oracolo pubblico | `anon`, `authenticated` | `EXECUTE` | Requisito storico: solo funzioni dello stesso owner | ACL | `EXECUTE` assente per `anon` e `authenticated` | Entrambi i ruoli hanno `EXECUTE` | `proacl` 2026-10-17 | FALLITO rispetto a quel requisito | Medio, preesistente | Non revocare in questa fase | No | Una eventuale `REVOKE` è una scrittura futura |
| CAT-05 | Funzioni | Le funzioni della matrice non sono ancora installate | catalogo | `effective_permission`, `caller_is_admin_all` | — | `pg_proc` | Assenti | Assenti | catalogo | LETTO | — | Non crearle sul remoto | No | No |
| CAT-06 | Tabelle | Le tabelle della matrice non sono ancora installate | catalogo | due tabelle nuove | — | `pg_class` | Assenti | Assenti | catalogo | LETTO | — | Non crearle sul remoto | No | No |
| CAT-07 | Itinerari | La policy collaboratori non vincola `type` e `user_id` | catalogo | policy e funzione | — | `pg_policies`, `pg_get_functiondef` | Predicato solo sulla membership | Confermato. D-03 richiede il vincolo nel Workspace; la policy non è stata modificata | catalogo | LETTO | Alto | `ITN-04` da autorizzare. Distinzione Community / Workspace `DA VERIFICARE` | No | No |
| CAT-08 | Itinerari | Policy owner attuali ancora larghe | catalogo | tre policy owner | Prima della migrazione | `pg_policies` | `ALL` o `UPDATE` sulla sola proprietà; insert `WITH CHECK true` | Confermato | catalogo | LETTO | Alto, preesistente | La migrazione le sostituisce, non è applicata | No | No |
| CAT-09 | Itinerari | Righe senza proprietario e stato | catalogo | `itineraries` | — | aggregato per tipo e stato | Conteggio senza dati personali | 15 bozze `personal`, 4 `community` pubblicate, nessun `user_id` nullo | catalogo 2026-10-17 | LETTO | Le 15 bozze rientrano nel predicato `USING true` | Non leggere i contenuti come anonimo in questa fase | No | No |
| CAT-10 | RLS | RLS attiva, non forzata; service role la aggira | catalogo | sei tabelle e ruoli | — | `pg_class`, `pg_roles` | Come osservato | Confermato | catalogo | LETTO | Alto sul service role | Le route devono autorizzare prima | No | No |
| CAT-11 | Privilegi | Default `EXECUTE` ad `anon` sulle funzioni nuove | catalogo | `pg_default_acl` | — | lettura | Grant predefinito presente | Presente per `postgres` su `public` | catalogo | LETTO | Alto se un `REVOKE` dimentica `anon` | Il file della migrazione revoca anche `anon` | No | No |
| CAT-12 | JWT | `auth.uid()` dentro una policy con JWT | `authenticated` | qualunque policy che chiama `auth.uid()` | JWT di prova | Non eseguito | L’identità del token, non un UUID scelto | Definizione della funzione letta. Nessun JWT | `auth.uid` | NON ESEGUITO | Alto | Ambiente isolato o autorizzazione | No se è solo `SELECT` della funzione con JWT di prova; un `UPDATE` è scrittura | Sì |

### 7.3 Operazioni per attore, dopo i requisiti della migrazione

Queste righe descrivono il risultato **atteso se la migrazione fosse applicata**. Oggi il database ha le policy della sezione 5, quindi l’atteso della migrazione non è lo stato remoto. Tutte sono `NON ESEGUITO`. Scrittura: sì anche per il caso di rifiuto, perché un `UPDATE` negato va comunque autorizzato prima di toccare il remoto. Autorizzazione: sì.

| ID | Chiamante | Operazione | Atteso secondo i requisiti | Perché non è eseguito |
|---|---|---|---|---|
| ITN-01 | amministratore nei limiti del proprio ruolo | `UPDATE` di un itinerario pubblicato in Community | D-02 lo consente solo agli amministratori autorizzati. Il file della migrazione usa `is_td_admin` su ogni riga non personale. Quale codice, se esiste, restringe questa modifica fra i due ruoli admin è `DA VERIFICARE`. Test NON ESEGUITO | JWT e scrittura |
| ITN-02 | `user` proprietario con `ITN-PLAN-SELF` | `UPDATE` del proprio itinerario personale | Consentito dal testo della nuova policy sul ramo personale. Non è una modifica di un itinerario pubblicato in Community | JWT e scrittura |
| ITN-03 | `user` non proprietario e non collaboratore | `UPDATE` itinerario altrui, personale o di Workspace | Negato. Un itinerario pubblicato in Community resta coperto da ITN-07 e ITN-08 | JWT e scrittura |
| ITN-04 | collaboratore autorizzato nel Workspace, non admin | `UPDATE` di `type` o `user_id` sul diario condiviso | D-03 lo vieta. Lo stesso collaboratore può modificare il contenuto di quel diario. La policy attuale non vincola le due colonne e non nomina il Workspace. Test NON ESEGUITO | Scrittura |
| ITN-05 | `user` senza `ITN-PLAN-SELF` | `UPDATE` del proprio personale | Negato dalla nuova policy | JWT e scrittura |
| ITN-06 | anonimo | `SELECT` itinerario personale | Requisito D-01 approvato: solo i diari di community pubblicati. `USING true` è ancora presente. Test NON ESEGUITO | Lettura dati reali non eseguita |
| ITN-07 | autore non amministratore | `UPDATE` del contenuto di un itinerario già pubblicato in Community | D-02 lo vieta. Le policy remote del proprietario oggi lo consentono. Il documento non riporta il predicato che blocca la modifica solo dopo la pubblicazione. `DA VERIFICARE`. Test NON ESEGUITO | Scrittura |
| ITN-08 | collaboratore non admin | `UPDATE` del contenuto di un itinerario pubblicato in Community | D-02 lo vieta. Il permesso di contenuto del Workspace non si estende alla Community. Se `can_access_collaborative_diary` possa essere vera su una riga `community` è `DA VERIFICARE`. Test NON ESEGUITO | Scrittura |
| FOTO-01 | proprietario, foto non approved | qualunque modifica prima dell’esame | Requisito D-04 approvato: vietata. Il catalogo autorizza ancora l’update. Test NON ESEGUITO | Scrittura |
| FOTO-02 | proprietario | portare `status` ad `approved` | Negato da `update_own_pending` | Scrittura |
| FOTO-03 | non proprietario, non admin | `UPDATE` foto altrui | Negato | Scrittura |
| FOTO-04 | admin con `ADM-CNT-MOD` | `UPDATE` foto altrui, anche approved | Consentito solo dopo la migrazione | Funzione assente; scrittura |
| FOTO-05 | `admin_limited` | `DELETE` foto | Negato: la delete nuova è `caller_is_admin_all()` | Funzione assente; scrittura |
| FOTO-06 | `admin_all` | `DELETE` foto | Consentito dalla policy nuova | Funzione assente; scrittura |
| REV-01 | `user` con `CMT-VOT` | `INSERT` recensione propria | Consentito dopo la migrazione | Scrittura |
| REV-02 | `user` | `INSERT` recensione con `author_id` altrui | Negato | Scrittura |
| REV-03 | admin nei limiti del proprio ruolo | moderazione di una recensione altrui | Requisito D-07 approvato. Non ogni amministratore ha gli stessi poteri. Test NON ESEGUITO | Scrittura |
| REV-04 | autore | `UPDATE` e `DELETE` solo della propria recensione | Requisito D-06 approvato. Le recensioni altrui restano vietate all’utente. Test NON ESEGUITO | Scrittura |
| SUG-01 | `user` con `CNT-SGT-EDIT` | `INSERT` di un suggerimento nuovo | L’invio resta previsto. Dopo l’invio l’autore non modifica quello già inviato: requisito D-08, test NON ESEGUITO | Scrittura |
| SUG-02 | admin secondo il flusso previsto | approvazione, rifiuto o trasformazione in contenuto ufficiale | Requisito D-08. L’autore non approva né rende ufficiale il proprio suggerimento. Test NON ESEGUITO | Scrittura |
| DES-01 | anonimo | `SELECT` design | Le SELECT pubbliche restano | Lettura non rieseguita; catalogo già letto |
| DES-02 | `authenticated` non admin | `UPDATE` design | Negato dopo la migrazione. Oggi le policy `ALL` lo consentono a livello di testo | Gruppo C. Il catalogo è `LETTO` nella sezione 5. La scrittura è NON ESEGUITO |
| DES-03 | admin senza `ADM-LYT-EDIT` | `UPDATE` design | Negato dopo la migrazione | Funzione assente; scrittura |
| DES-04 | admin con `ADM-LYT-EDIT` | `UPDATE` design | Consentito | Funzione assente; scrittura |
| SPO-01 | autenticato con `BIZ-REQ-FEAT` | `INSERT` richiesta propria | Consentito. Il seme mette il codice a `true` per i quattro ruoli | Scrittura |
| SPO-02 | anonimo | `UPDATE` sponsor | Nessuna policy e nessun grant `UPDATE` | Catalogo già letto. Prova di scrittura NON ESEGUITO |
| USR-01 | `admin_all` con `ADM-USR-VIEW` | `GET /api/admin/profiles` | 200 | Mock già verde. Chiamata reale NON ESEGUITO |
| USR-02 | admin senza il permesso, RPC falsa | stessa GET | 403 | Mock. Reale NON ESEGUITO |
| USR-03 | errore RPC | stessa GET e sospensione | 500, nessuna scrittura | Mock. Reale NON ESEGUITO |
| USR-04 | `admin_all` | sospende se stesso | 403, zero scritture | Mock. Reale NON ESEGUITO |
| USR-05 | `admin_limited` | sospende o cancella `admin_all` | 403 | Mock. Reale NON ESEGUITO |
| USR-06 | entrambi gli admin | sospendono o cancellano ruolo nullo, vuoto o `guest` | 409, zero scritture | Mock. Il ruolo `guest` non è un ruolo di matrice. Reale NON ESEGUITO |
| USR-07 | `admin_all` | cambia i propri override e ogni default | Consentito dalle route | Mock. Reale NON ESEGUITO. Le tabelle non esistono |
| USR-08 | `admin_limited` | cambia il proprio override o un default admin | 403 | Mock. Reale NON ESEGUITO |
| USR-09 | `admin_limited` | assegna `ADM-LYT-EDIT` a `user` | 403 | Mock. Reale NON ESEGUITO |
| USR-10 | profilo con override `false` su un codice operativo diverso da `ADM-USR-VIEW` | operazione di quel codice | Negato anche se il default è `true` | Tabelle assenti. NON ESEGUITO. Per `ADM-USR-VIEW` vale USR-14 |
| USR-11 | cambio di `profiles.role` | righe override | Restano | Nessun `DELETE` e nessun trigger nella migrazione: testo `LETTO`. Prova dati NON ESEGUITO |
| USR-14 | admin con `ADM-USR-FULL` effettivo e override `false` su `ADM-USR-VIEW` | lettura elenco profili | Lettura ancora concessa | Funzione assente. NON ESEGUITO. Non contraddice USR-10 |
| USR-12 | UI, caricamento override fallito | selettore utente | L’utente resta selezionato; le celle non risultano «ereditate» | Codice in `AdminRoleManager.tsx`. Browser NON ESEGUITO |
| USR-13 | UI, risposta di un utente precedente | stato del nuovo utente | Nessun override e nessun toast del bersaglio precedente | Codice. Browser NON ESEGUITO |
| API-01 | client Supabase `authenticated`, non service role | scritture dirette alle sei tabelle | Uguale alle policy, indipendente dalle route Express | JWT e scrittura. NON ESEGUITO |
| API-02 | `anon` | `SELECT is_admin_all(<uuid noto>)` | Il requisito storico è il rifiuto. L’ACL attuale consente l’esecuzione | Chiamata non eseguita. L’ACL è `FALLITO` in CAT-04 |

### 7.4 Mock già eseguiti, non riutilizzabili come RLS

| Suite | Comando | Esito | Vale per |
|---|---|---|---|
| Route permessi | `node --experimental-test-module-mocks --import tsx --test server/routes/permissionRoutes.test.ts` | 44/44 il 2026-10-17 | Contratto HTTP simulato |
| Servizio client | `node --experimental-test-module-mocks --import tsx --test src/services/adminPermissionService.test.ts` | 11/11 | Parser e URL. `import.meta.env` sotto tsx è assente |
| Testo SQL | `node --import tsx --test server/domain/permissionMatrix.test.ts` | 7/7 | Il file di migrazione contiene certe stringhe. Non è PostgreSQL |
| `tsc -p tsconfig.server.json --noEmit` | stesso giorno | esito 0 | Tipi server |

---

## 8. Rischi

### Bloccanti per applicare la migrazione al remoto

Non c’è un difetto nuovo, dimostrato nel testo della migrazione, che imponga una correzione prima del test isolato. Manca però ogni prova con JWT. Applicare sul remoto resta bloccato da questa assenza, non da un `FALLITO` del file SQL.

### Preesistenti, da non confondere con la migrazione

1. `is_admin_all(uuid)` è eseguibile da `anon` e `authenticated` (CAT-04, `FALLITO` sul requisito di riservatezza).
2. Il proprietario di una foto non approvata è autorizzato dal catalogo a cambiarla (CAT-01, CAT-02). D-04 ora lo vieta. L’`UPDATE` non è stato provato e la policy non è stata ristretta.
3. Il collaboratore può, in base al testo della policy, cambiare `type` e `user_id` (CAT-07). D-03 lo vieta nel Workspace. La stessa policy non distingue la Community: D-02 vieta al collaboratore la modifica del contenuto pubblicato. La policy non è stata modificata e il rischio resta aperto.
4. `Public Read Itineraries` ha `USING true`. D-01 ora vieta la lettura pubblica delle bozze personali. La policy non è stata modificata.
5. Le scritture design `ALL` con predicato vero, gli insert recensioni con `WITH CHECK true` e l’insert itinerari con `WITH CHECK true` sono lo stato remoto attuale.
6. `registerUser` e `/create-user` possono lasciare un utente Auth senza profilo aggiornato. La route admin ora lo dice con 409 nel caso «Auth già presente»; non ripara e non cancella.
7. `POST /api/dev/login` può emettere token e, nel ramo di creazione, creare un utente Auth. È chiuso dal gate di produzione solo a livello di codice.
8. L’OTP segnalazioni crea utenti Auth (`shouldCreateUser: true`).
9. `handle_new_user` è `SECURITY DEFINER` senza `search_path`.

### Effetti della migrazione, se venisse applicata

- Restringe design, insert recensioni, insert suggerimenti, insert e update itinerari del proprietario, update e delete foto admin.
- Non chiude l’oracolo `is_admin_all`. Nel file locale chiude l’update dell’autore sulle foto, sostituisce le SELECT pubbliche degli itinerari e restringe l’update del collaboratore al diario personal. Queste righe non sono applicate e non sono prove.
- Aggiunge tabelle senza policy per `anon` e `authenticated`, con `REVOKE` anche da `anon`.
- `effective_permission` restituisce falso per un UUID diverso da `auth.uid()` salvo service role o `is_td_admin`. Questo è il testo della funzione, non una chiamata.
- Un amministratore può ancora cambiare `user_id` di un itinerario non personale, perché la nuova `WITH CHECK` non immobilizza la colonna. RLS non confronta vecchio e nuovo valore della stessa colonna.
- L’autore di un itinerario pubblicato in Community, se non è amministratore, oggi può modificarlo perché le policy del proprietario glielo consentono. D-02 gli toglie questa modifica dopo la pubblicazione e la riserva agli amministratori autorizzati. D-03 resta sul Workspace: il collaboratore autorizzato modifica il contenuto del diario condiviso, non il tipo, non il proprietario e non gli itinerari pubblicati in Community. Le policy non sono state cambiate. Il modo in cui una riga viene riconosciuta come Community oppure come Workspace è `DA VERIFICARE`. La migrazione non è applicata e i test non sono eseguiti.

---

## 9. Requisiti che la migrazione deve rispettare

1. Non applicarla insieme alle cinque migrazioni del 12 e 13 ottobre né modificare `20261016100000`.
2. Non alterare `is_td_admin`, `is_admin_all`, `is_service_role`.
3. Creare le due tabelle solo se assenti, con i `CHECK` dei quattro ruoli e dei tredici codici, RLS attiva, nessun privilegio per `anon` e `authenticated`.
4. Il seme non deve riscrivere una riga già presente (`ON CONFLICT DO NOTHING`).
5. Nessun trigger che cancelli gli override al cambio ruolo.
6. `effective_permission`: codice sconosciuto o uid nullo → falso; altro uid solo per service role o admin; codici privilegiati falsi su `user` e `business` prima di ogni eccezione. Se il codice chiesto è `ADM-USR-VIEW` e `ADM-USR-FULL` è effettivo, la risposta è vero senza leggere l’eccezione della sola lettura. Per gli altri codici: eccezione se presente, altrimenti default.
7. `caller_is_admin_all()` senza argomenti, solo `auth.uid()`, `REVOKE` anche da `anon`.
8. Eliminare le policy larghe elencate nel file. Le SELECT pubbliche degli itinerari si sostituiscono con la lettura editoriale pubblicata (D-12). L’update collaboratori resta solo sul diario `personal`. `photo_submissions_update_own_pending` si elimina (D-04, D-05). Restano select propria dei suggerimenti, update e delete delle proprie recensioni, lettura admin degli sponsor. Sugli itinerari il file lascia due `DELETE` permissive: la propria riga solo se `type = personal`, e `community`, `official`, `ai` solo se `is_td_admin`.
9. `Owner Mod`, come scritta nel file: personale = proprietario e `ITN-PLAN-SELF` su riga vecchia e nuova; non personale = `is_td_admin` senza esigere `user_id = auth.uid()`. Il diario del Workspace è la riga `personal`. La copia Community è un’altra riga, non personale. Il ramo non personale comprende ogni tipo diverso da `personal`, non solo la Community pubblicata.
10. Le route Express restano il controllo del service role. La RLS non le sostituisce.
11. I cinque codici non operativi non guadagnano una policy.
12. Prima dell’applicazione sul remoto: i test ITN-01, ITN-02, ITN-03, FOTO-02, FOTO-05, DES-02, CAT-12 vanno eseguiti su un PostgreSQL che non sia il remoto di produzione, oppure vanno esplicitamente autorizzati uno per uno.

Modifiche SQL non richieste dalle evidenze attuali, salvo nuova decisione:

- la policy di view dei collaboratori resta; l’update è riscritto nel file solo sul diario `personal`, con trigger su `type` e `user_id`. Non è una prova eseguita;
- non revocare `is_admin_all` dentro questa migrazione;
- D-01, D-02, D-03, D-04 e D-05 sono decise e scritte nel file locale non applicato. Il comportamento RLS non è stato eseguito.

---

## 10. Gruppi operativi

### A — sola lettura, già raccolta o ancora possibile senza dati personali

Già `LETTO`: CAT-01, CAT-02, CAT-05, CAT-06, CAT-07, CAT-08, CAT-09, CAT-10, CAT-11, AUTH-17, policy e conteggi della sezione 5.

Ancora eseguibile, se serve, senza scrivere e senza leggere titoli o email: confermare che non esistano altre policy `UPDATE` sulle sei tabelle. L’elenco completo è già stato letto il 2026-10-17; non va ripetuto senza una contraddizione.

Non eseguire, in questo gruppo, una `SELECT` dei diari come visitatore: le 15 bozze personali rientrerebbero nel risultato.

### B — applicativi non mutativi, non ancora eseguiti

| ID | Perché è non mutativo | Condizione prima di lanciarlo |
|---|---|---|
| AUTH-07 | `GET` senza token. Non crea account e non scrive | Il server locale è avviato. Non inviare token |
| AUTH-10 | Recupero password | D-10 rinviata. Non è un test del gruppo B da eseguire in questa fase |

AUTH-14 e AUTH-15 richiedono un token vero. Non sono nel gruppo B finché non esiste un account di prova autorizzato. Il collaudo `AUTH-12` può creare un utente Auth: è gruppo C.

### C — mutativi, tutti `NON ESEGUITO`

Ogni riga indica il rischio se la prova venisse fatta sul remoto.

| ID | Risorsa | Atteso | Conseguenza se eseguito sul remoto |
|---|---|---|---|
| AUTH-01, AUTH-02, AUTH-03, AUTH-05, AUTH-06, AUTH-13 | Sessione di una persona | Apertura o chiusura sessione | Può invalidare la sessione di un account reale. `AUTH-03` aggiornerebbe `last_access` se il login riuscisse prima del controllo sospensione |
| AUTH-08, AUTH-09, AUTH-11 | Nuovo account Auth | Creazione | Lascia utenti e può inviare email |
| AUTH-12 | `/api/dev/login` | Token o 403 | Il ramo di creazione può creare un utente Auth |
| AUTH-16 | Account Auth già presente | 409 | Un retry su un’email reale non ripara il profilo e non deve essere provocato |
| ITN-01 … ITN-05, ITN-07, ITN-08 | Itinerari | Consenso o rifiuto, distinti fra Community e Workspace | Un successo modifica diario, tipo o proprietario. Un rifiuto non è stato provato e non va provocato sul remoto |
| ITN-06 | Lettura diari | Le 15 bozze sarebbero leggibili | Espone contenuti personali. Non eseguirla |
| FOTO-01 … FOTO-06 | Foto | Secondo la policy | Può cambiare stato, ufficialità o cancellare una foto |
| REV-01 … REV-04 | Recensioni | Secondo la policy | Può pubblicare, modificare o cancellare una recensione |
| SUG-01, SUG-02 | Suggerimenti | Secondo la policy | Può inserire o modificare un suggerimento |
| DES-02, DES-03, DES-04 | Aspetto del sito | Secondo la policy | Può cambiare regole di design visibili a tutti |
| SPO-01, SPO-02 | Richieste sponsor | Insert proprio o rifiuto | Può creare una richiesta |
| USR-01 … USR-09, USR-14 | Profili e permessi | Secondo le route | Le tabelle non esistono: una scrittura fallirebbe o, dopo una migrazione, cambierebbe permessi e stati |
| USR-12, USR-13 | Schermata permessi | Nessun dato obsoleto | Non scrivono, ma richiedono un amministratore connesso. Restano non eseguiti finché non c’è una sessione di prova autorizzata |
| API-01 | Scritture dirette dal client | Uguale alle policy | È una scrittura |
| API-02 | Chiamata a `is_admin_all` | L’ACL la consente | Non modifica dati, ma interroga se una persona è amministratore completo. Resta non eseguita: non usare UUID reali |

## 11. Decisioni richieste al proprietario di TouringDiary

Le regole già scritte non sono ripetute qui. In particolare non si chiede di nuovo chi può sospendere gli account, chi modifica i permessi, né se l’amministratore limitato modifica l’aspetto del sito: per impostazione prevista non può, salvo che l’amministratore completo gli conceda quel permesso.

D-01 … D-09 e D-12 sono requisiti approvati. Il file locale li recepisce nel testo SQL e nei servizi indicati sotto. Non sono test superati. D-10 e D-11 sono rinviate a un’altra chat e fuori scope.

Community e Workspace sono modalità diverse. La Community è la pubblicazione pubblica di un itinerario. Il Workspace è la condivisione privata di un diario con persone scelte dal proprietario, all’inizio oppure in seguito con i comandi dedicati. Una regola dell’una non si applica all’altra. Il file locale `20261017120000` ora codifica questa distinzione. Il comportamento con JWT e RLS non è stato eseguito: `NON ESEGUIBILE`, sezione 13.

| ID | Situazione | Alternative | Conseguenze | Risposta | Requisito tecnico | Test | Stato |
|---|---|---|---|---|---|---|---|
| D-01 | Un visitatore non entra nel sito. Esistono 15 bozze di diari personali. La regola attuale di lettura le include tutte. | A. Solo i diari di community pubblicati. B. Anche le bozze personali. C. Solo se l’autore le rende visibili. | A è la risposta. La policy `USING true` è ancora presente e il test non è stato eseguito | A | Il visitatore vede soltanto i diari di community pubblicati. Le bozze personali non sono accessibili pubblicamente | ITN-06 NON ESEGUITO | deciso |
| D-02 | Itinerario pubblicato nella Community. L’autore vuole modificarne ancora il contenuto. | Confermata. L’utente crea e pubblica in Community. Dopo la pubblicazione non modifica più quel contenuto. Lo modificano solo gli amministratori autorizzati, nei limiti delle autorizzazioni amministrative. La regola vale solo per gli itinerari pubblici della Community e non per i diari del Workspace | Le policy del proprietario oggi consentono ancora la modifica. Il file della migrazione non è applicato. Manca qui il criterio tecnico che riconosce la sola Community pubblicata | Confermata | Creazione e pubblicazione in Community consentite all’utente. Dopo la pubblicazione il contenuto è modificabile solo dagli amministratori autorizzati. Nessuna estensione al Workspace | ITN-01, ITN-07, ITN-08 NON ESEGUITI | deciso |
| D-03 | Diario condiviso nel Workspace. Un collaboratore vuole modificarlo, oppure cambiarne tipo o proprietario. | Confermata. Il proprietario sceglie le persone, subito o dopo. Solo i collaboratori autorizzati modificano il contenuto. Non modificano proprietario né tipo. Questo permesso non vale per gli itinerari pubblicati in Community e non è un permesso su qualsiasi diario | La policy collaboratori non vincola `type` e `user_id` e non nomina il Workspace. Test non eseguito | Confermata | Contenuto del diario condiviso solo per i collaboratori scelti dal proprietario. Proprietario e tipo immutabili per il collaboratore. Nessun diritto sulla Community pubblica | ITN-04 NON ESEGUITO | deciso |
| D-04 | Foto non ancora esaminata da un amministratore. L’autore vuole modificarla. | A. Anche i campi ufficiale e stato di elaborazione. B. La foto sì, quei campi no. C. Nessuna modifica. | C è la risposta. Il catalogo autorizza ancora l’update della foto non approvata | C | Nessuna modifica dell’autore finché un amministratore non ha esaminato la foto | FOTO-01 NON ESEGUITO | deciso |
| D-05 | Foto già approvata. L’autore vuole modificarla. | A. Non può più. B. Solo il contenuto. C. Come prima dell’approvazione. | A è la risposta. La policy del proprietario oggi non comprende la foto approvata; il comportamento non è stato provato | A | Dopo l’approvazione l’autore non modifica più la foto | Test dedicato, gruppo C, NON ESEGUITO | deciso |
| D-06 | Un utente ha pubblicato una recensione e vuole correggerla o cancellarla. | Approvata: può modificare e cancellare solo le proprie. Nessun utente modifica o cancella recensioni altrui. La moderazione amministrativa resta distinta. Lo storico va preservato quando le regole del sistema lo richiedono | La decisione non prova che le policy attuali lo facciano già | L’utente può modificare e cancellare esclusivamente le proprie recensioni. Moderazione amministrativa distinta. Storico quando previsto dal sistema | Solo le proprie recensioni in modifica e cancellazione. Recensioni altrui vietate agli utenti. Moderazione admin separata, con storico se il sistema lo prevede | REV-04, e un test che un utente non tocchi la recensione di un altro. Entrambi NON ESEGUITI | deciso |
| D-07 | Un amministratore vede la recensione di un altro utente. | Approvata: può moderare nei limiti del proprio ruolo. Non tutti gli amministratori hanno gli stessi poteri | Non sceglie tra riscrittura e sola rimozione oltre i poteri già definiti per i ruoli | Moderazione nei limiti del ruolo. Nessun potere pieno automatico per ogni amministratore | Rispettare le regole di ruolo già definite. Non ampliare i poteri in questa registrazione | REV-03 NON ESEGUITO | deciso |
| D-08 | Un utente ha inviato un suggerimento e vuole cambiarlo, oppure renderlo ufficiale. | Approvata: dopo l’invio l’autore non modifica quel suggerimento. Può inviarne altri. Approvazione, rifiuto e trasformazione in contenuto ufficiale spettano agli amministratori. L’utente non approva né rende ufficiale il proprio | L’autore non ha oggi una regola dedicata di modifica nel file della migrazione. Il requisito è approvato, il comportamento no | Suggerimento inviato immodificabile dall’autore. Nuovi invii separati consentiti. Esito ufficiale solo dagli amministratori, secondo il flusso previsto | Vietare la modifica dell’autore dopo l’invio. Vietare auto-approvazione e ufficializzazione. Lasciare approvazione, rifiuto e trasformazione agli amministratori | SUG-01 e SUG-02 NON ESEGUITI. Manca ancora un test esplicito di modifica autore, anch’esso NON ESEGUITO | deciso |
| D-09 | Una persona è autenticata ma il profilo manca o non è stato creato correttamente. | Approvata: bloccare le funzioni che richiedono un profilo valido; messaggio comprensibile; nessun profilo fittizio; nessun privilegio automatico; recupero controllato senza cancellare l’account Auth | Non è l’alternativa «entra comunque» né «solo assistenza senza recupero» | Blocco delle funzioni che richiedono il profilo, messaggio chiaro, niente dati inventati, niente privilegi automatici, recupero del profilo senza cancellare Auth | Da implementare in seguito. Oggi non risulta verificato | AUTH-04 e AUTH-09 NON ESEGUITI | deciso |
| D-10 | Password dimenticata. | Rinviata. Il proprietario ricorda un lavoro in un’altra conversazione e non sa se sia stato solo progettato o anche sviluppato in parte | Non concludere, da questa ricerca, che il recupero sia assente o completo | — | Fuori scope. In un’altra chat: recuperare il contesto e distinguere progettato, sviluppato e ancora da completare | AUTH-10 non va rieseguito in questa fase | rinviato — altra chat, fuori scope |
| D-11 | Accesso rapido per gli account di prova. | Rinviata. L’argomento è già in gestione in un’altra conversazione | Non aprire verifiche né modifiche da questa chat | — | Fuori scope. In un’altra chat: riprendere dal punto già raggiunto | AUTH-12 non va eseguito in questa fase | rinviato — altra chat, fuori scope |
| D-12 | Un visitatore non entra nel sito. Quali itinerari pubblicati può leggere. | C. Tutti i contenuti editoriali pubblicati: Community, Ufficiale (`official`) e Smart Trends (`ai`) | Le bozze personali e il Workspace restano privati. La pubblicazione non rende pubblica la bozza sorgente | C | Lettura pubblica solo se `status = published` e `type` è `community`, `official` o `ai`. Nessun `USING true` | ITN-06 e un test di lettura dei tre tipi pubblicati, entrambi NON ESEGUITI | deciso |

## 12. Avanzamento

| Voce | Stato |
|---|---|
| Mappa codice autenticazione | Scritta il 2026-10-17 |
| Catalogo remoto in lettura | Raccolto il 2026-10-17 |
| Test JWT / RLS mutativi | Nessuno |
| Test UI nel browser | Nessuno |
| Migrazione applicata | No |
| PostgreSQL isolato | Assente il 2026-10-17, seconda verifica nella sezione 13. Non creato |
| Decisioni D-01 … D-09 e D-12 | Approvate. Implementate nel file locale. Comportamento RLS `NON ESEGUIBILE` |
| Decisioni D-10, D-11 | Rinviate a un’altra chat. Fuori scope di questo lavoro |
| Migrazione `20261017120000` | Non applicata, né in locale né sul remoto. Riletta il 2026-10-17 sui punti copia, delete editoriale e `GRANT` del trigger: presenti nel testo |
| Prossimo aggiornamento di questo file | Dopo un PostgreSQL isolato già esistente, oppure dopo una revisione separata se si decide di predisporne uno |

Prossimo passo: non ridomandare D-01 … D-09 né D-12 e non riprendere D-10 né D-11. Non applicare la migrazione. I test A–G della sezione 13 restano bloccati finché non esiste un PostgreSQL isolato già predisposto, con ruoli `anon` e `authenticated` e JWT di prova.

## 13. Verifica del 2026-10-17 — ambiente e test reali

Questa sezione registra solo ciò che è stato eseguito in questa fase. Il testo SQL e i mock non sono prove di RLS.

### 13.1 Ambiente

| Controllo | Esito | Evidenza |
|---|---|---|
| `psql` | Assente | `where.exe psql` non trova il comando |
| `postgres` | Assente | `where.exe postgres` non trova il comando |
| Docker | Assente | `where.exe docker` non trova il comando. `docker` non è un cmdlet |
| Servizio PostgreSQL | Assente | `Get-Service` non elenca un servizio postgres o supabase |
| Porte `5432` e `54322` | Nessun listener | `Get-NetTCPConnection` senza righe |
| `PGHOST`, `DATABASE_URL` | Non impostate | Variabili assenti nel processo |
| CLI Supabase | Presente, `2.109.1` | Non usata sul remoto e non usata per creare un database |
| Database locale Supabase | Non predisposto | `--local` richiederebbe un database che non c’è. Non è stato creato |

Un test RLS con identità diverse non è riproducibile qui. Applicare `20261017120000` solo in un ambiente di test non è possibile: l’ambiente non esiste. Non è stato applicato da nessun’altra parte in questa fase.

### 13.2 Controlli eseguiti, non equivalenti a RLS

| ID | Requisito | Metodo | Osservato | Stato |
|---|---|---|---|---|
| STAT-01 | Il file contiene le policy descritte | `node --import tsx --test server/domain/permissionMatrix.test.ts` | 7/7 nel controllo ambiente. Rieseguita dopo la rilettura: 9/9, circa 303 ms | `LETTO`. Il test legge il file. Non apre PostgreSQL e non è `SUPERATO` |
| STAT-02 | Verdetto permesso senza client | `node --experimental-test-module-mocks --import tsx --test server/auth/effectivePermission.test.ts` | 1/1. Messaggio di log: client amministrativo assente. La GET profili non viene eseguita | Mock. Non è RLS e non è `SUPERATO` |

`permissionRoutes.test.ts` non è stato rilanciato in questa fase. L’esito 44/44 del 2026-10-17 resta un mock precedente, non una prova di database.

TypeScript e Biome non sono stati rieseguiti: questa fase non ha modificato codice. L’ultimo `tsc -p tsconfig.server.json --noEmit` della fase di sviluppo è uscito 0. L’ultimo `tsc -p tsconfig.app.json --noEmit` è uscito 2 per errori preesistenti fuori da `personalShareService.ts`. Non sono una prova RLS.

Sintassi SQL con un parser PostgreSQL: `NON ESEGUIBILE`. Manca `psql`.

### 13.3 Test reali bloccati

Tutti `NON ESEGUIBILE`. Manca un PostgreSQL isolato già predisposto, con le policy del file applicate solo lì, i ruoli `anon` e `authenticated`, e JWT di prova. Nessuna riga è stata letta o scritta sul remoto per sostituirli.

| Gruppo | Atteso, non osservato | Perché è bloccato |
|---|---|---|
| A. D-01, D-12 | L’anonimo non legge `personal`. Legge `community`, `official` e `ai` solo se `published`. Una bozza di quei tipi resta nascosta. La bozza sorgente e il Workspace non escono dalla SELECT pubblica | Serve un `SELECT` con ruolo `anon` dopo la migrazione, su dati di prova |
| B. D-02 | L’autore non aggiorna e non cancella la copia Community pubblicata. I due admin passano da `is_td_admin`, senza un codice itinerari distinto | Serve un `UPDATE` e un `DELETE` con JWT. Sul remoto sono vietati |
| C. D-03 | Il collaboratore modifica il contenuto `personal`, non `type` né `user_id`, non i tipi editoriali. Dopo la revoca l’update fallisce. Il registro diary rifiuta la riga editoriale o altrui | Serve insert di prova su `shared_resources` e update sulla riga |
| D. Copia | `copy_personal_diary_for_caller` crea una riga `personal` del chiamante solo se è il proprietario del diario, ha un invito personale `pending`, oppure è membro `collaborator` o `viewer` di un registro il cui `owner_id` è il proprietario del diario. Un collegamento `workspace_resources` non basta. Rifiuta i tipi editoriali | La funzione non esiste sul remoto. In locale non c’è un database su cui crearla. Il testo del file è stato ricontrollato in 13.6: controllo statico, non RLS |
| E. D-04, D-05, D-07 | L’autore non aggiorna foto in revisione né approvate, né stato e ufficialità. L’update admin richiede `ADM-CNT-MOD`. La delete resta `caller_is_admin_all` | Serve un `UPDATE` e un `DELETE` di prova |
| F. Permessi e D-09 | Override assente eredita il default. Override `false` nega. `admin_limited` non modifica i propri override. Profilo assente: nessun privilegio e nessun profilo fittizio. Il recupero controllato non è implementato | `effective_permission` non è installata. Il 404 di `/api/user/me` non è stato chiamato |
| G. `is_admin_all(uuid)` | Capire se un non admin ottiene solo un booleano o anche un’operazione | Non è stata chiamata, né con UUID reali né con UUID di prova |

### 13.4 `is_admin_all` e cambio di `type` / `user_id`

`is_admin_all(uuid)`, catalogo letto il 2026-10-17 e non riletto oggi: `EXECUTE` per `anon` e `authenticated`. Lo stato `CAT-04` resta `FALLITO` rispetto al requisito di riservatezza. È un fatto di ACL, non una chiamata. Il corpo letto restituisce un booleano: il profilo con quell’UUID ha ruolo `admin_all`. Non scrive e non concede da sola un’operazione amministrativa. Rivela però se un UUID noto è amministratore completo. Nessuna `REVOKE` è stata eseguita. Correzione proposta, da revisione separata e non applicata: togliere `EXECUTE` a `anon` e `authenticated` senza cambiare il corpo della funzione.

Il trigger `itineraries_guard_privileged_columns`, solo nel file, lascia cambiare `type` e `user_id` a `is_td_admin` e a `is_service_role`. Il cambio di tipo da parte dell’admin è coerente con l’editor che distingue `official`, `community` e `ai`. Il cambio di `user_id` sposta la proprietà della riga, compresa la copia Community pubblicata, e cambia chi supera la delete «propria riga». Questo secondo effetto non è stato richiesto da D-02 come capacità esplicita. È un rischio di alterazione della proprietà, non una prova eseguita. Va tenuto in una revisione separata se si vuole congelare `user_id` anche per gli admin.

### 13.5 Requisiti: file locale e comportamento

| Requisito | Nel file o nel codice | Comportamento |
|---|---|---|
| D-01 | SELECT pubblica senza predicato vero | `NON ESEGUIBILE` |
| D-02 | Update non personale solo `is_td_admin`. Delete propria solo `personal`. Delete di `community`, `official` e `ai` solo `is_td_admin`. Non c’è un codice operativo che separi i due admin su questa delete | `NON ESEGUIBILE` |
| D-03 | Update collaboratori e registro diary vincolati al `personal` dello stesso proprietario. Trigger su `type` e `user_id` | `NON ESEGUIBILE` |
| D-04, D-05 | Nessuna policy di update autore sulle foto | `NON ESEGUIBILE` |
| D-06 | Update e delete della propria recensione. Moderazione admin separata. Nessuna conservazione di cronologia aggiunta oltre questa regola | `NON ESEGUIBILE` |
| D-07 | Moderazione recensioni con `is_td_admin` per entrambi i ruoli. Delete foto solo `caller_is_admin_all` | `NON ESEGUIBILE` |
| D-08 | Nessuna policy di update autore sui suggerimenti. Insert con `CNT-SGT-EDIT` | `NON ESEGUIBILE` |
| D-09 | 404 se il profilo manca, senza insert e senza delete Auth. Recupero controllato assente | Codice `LETTO`. Chiamata HTTP `NON ESEGUITO`. Recupero non implementato e non completato |
| D-12 | Stessi limiti di D-01, inclusi `official` e `ai` pubblicati | `NON ESEGUIBILE` |

Prima di valutare l’applicazione sul remoto servono i test della sezione 13.3 su un PostgreSQL isolato già predisposto. Questo progetto non lo ha. Non va creato come effetto collaterale di questa verifica, e la migrazione non va applicata al database remoto per sostituirlo.

### 13.6 Correzione locale del 2026-10-17, non applicata

Il file `20261017120000` è stato modificato di nuovo. Non è stato applicato. Nessuna query sul remoto.

Copia. Tolti i due rami che autorizzavano il proprietario del Workspace o un permesso `workspace_resource_permissions`. Restano tre vie, tutte legate al proprietario del diario: il chiamante è `itineraries.user_id`; ha un invito `resource_invites` in stato `pending` su un registro `shared_resources` con `owner_id` uguale a quel proprietario e `sharing_mode = personal`; è membro `collaborator` o `viewer` di un registro `collaborative` con lo stesso vincolo di proprietario. Dopo la revoca il membro non c’è più e l’invito non è `pending`: il testo non ha un’altra via. La riga nuova ha `user_id = auth.uid()`. `p_owner_id` serve solo a confrontare la riga sorgente, non diventa il proprietario della copia.

Delete editoriale. Nuova policy `Admins delete editorial itineraries`: `DELETE` per `authenticated` se `is_td_admin` e il tipo è `community`, `official` o `ai`. La delete propria resta `type = personal`. L’autore non amministratore della copia Community non passa da nessuna delle due. I due ruoli admin non sono separati: nel progetto non c’è un codice operativo per questa cancellazione, e `ADM-CNT-MOD` resta la moderazione foto. `ADM-CNT-FULL` non è stato collegato.

`user_id`. Il trigger consente ancora a `is_td_admin` e `is_service_role` di cambiarlo, insieme al tipo. Non è stato congelato in questa correzione. Proposta separata, non implementata: nel trigger, rifiutare il cambio di `user_id` per tutti, e lasciare il cambio di `type` solo a `is_td_admin` e `is_service_role`.

Trigger. Nel file c’è ora `GRANT EXECUTE` esplicito a `authenticated` e `service_role`, e il `REVOKE` da `PUBLIC` e `anon`. Non è stato eseguito su un database, quindi non si sa se il trigger scatti.

Controllo statico, non RLS: `node --import tsx --test server/domain/permissionMatrix.test.ts` → 9/9. Stato `LETTO`. I casi di copia autorizzata, copia negata, collegamento Workspace, revoca, proprietario della copia, delete admin e delete dell’autore restano `NON ESEGUIBILE`.

D-09 non è stato toccato e non è completato. `is_admin_all(uuid)` non è stata modificata.
