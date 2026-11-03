# Audit — due firme di `consume_ai_credits`

28 ottobre 2026. Diagnosi soltanto. Nessuna chiamata alle due funzioni, nessuna scrittura sul database, nessuna modifica al codice.

Classificazione: **🟡 Rischio plausibile, non uno sfruttamento dimostrato.**

Raccomandazione: **B. Rimuovere la firma vecchia con una migrazione futura.** Non applicarla adesso.

## Esito in breve

Il sito che consuma i crediti passa dalla funzione nuova, quella con quattro argomenti e il controllo sull'identità. La funzione vecchia, con tre argomenti, non controlla chi sta chiamando e potrebbe scalare i crediti di un'altra persona. Oggi una chiamata con tre argomenti non la esegue: PostgreSQL la considera ambigua e la rifiuta, perché la funzione nuova ha il quarto argomento facoltativo. Il buco non è aperto. La firma vecchia va comunque tolta, così una chiamata corta userà la funzione sicura invece di fallire.

## 1. Inventario delle chiamate

| Percorso | File | Argomenti inviati | Raggiungibile |
|---|---|---|---|
| Edge `gemini-chat` | `supabase/functions/gemini-chat/index.ts` | quattro, tramite `consumeCreditsOrThrow`: `p_user_id`, `p_model_type` `'flash'`, `p_feature`, `p_guest_id` | Sì. È un ingresso del consumo AI. |
| Edge `gemini-task` | `supabase/functions/gemini-task/index.ts` | quattro. Il modello diventa `flash` o `pro` dal nome. `p_guest_id` è sempre presente. | Sì. |
| Wrapper | `supabase/functions/_shared/geminiGovernance.ts`, `consumeCreditsOrThrow` | Inoltra l'oggetto ricevuto. Il tipo richiede anche `p_guest_id`. | Sì, solo dai due edge sopra. |
| Identità edge | `supabase/functions/_shared/geminiAuth.ts` | Non chiama la RPC. Ricava l'utente dal JWT e spiega perché un utente registrato non deve finire sul percorso ospite. | Indiretto. |
| Client deprecato | `src/services/aiUsageService.ts`, `incrementAiUsage` | Tre chiavi se c'è un utente (`p_guest_id` omesso). Quattro se è un ospite e `getGuestId()` è valorizzato. | Nessun altro file la chiama. `supabaseProvider.ts` importa solo `getGuestId`. |
| Tipi generati | `src/types/supabase.ts`, circa riga 6998 | Unione di due overload: tre argomenti, oppure quattro con `p_guest_id` opzionale. `Returns: Json`. | Dichiarazione. Non sceglie la funzione SQL. |
| Test SQL | `supabase/tests/quality_delta_city_sponsor_referral.sql` e `supabase/tests/concurrency/11_credit_holder.sql` | Quattro argomenti posizionali, il quarto è `NULL` o un UUID ospite. | Solo se qualcuno esegue quegli script. Non sono migrazioni e non sono stati eseguiti. |
| Test statico | `server/domain/candidateMigrationGuards.test.ts` | Legge il testo della migrazione a quattro argomenti. | Non chiama il database. |
| Documenti | `AI_CONTEXT`, `AI_CONTEXT_MASTER`, `AI_AUDIT_OPEN_POINTS_AND_DECISIONS.md` | Nominano la RPC. | Non sono chiamate. |

`purchase-extra-credits` e `stripe-webhook` non chiamano `consume_ai_credits`. Nel server applicativo non c'è una route che la chiami.

Le due edge function sono il percorso certo. `incrementAiUsage` è codice presente ma senza chiamanti trovati: non va dichiarato morto per sempre, perché un import futuro o un client esterno potrebbe usarlo. Oggi il repository non lo usa.

## 2. Le due funzioni remote

Query di sola lettura su `pg_proc` e `has_function_privilege`. Nessuna esecuzione.

| | Firma vecchia | Firma nuova |
|---|---|---|
| Argomenti | `p_user_id uuid, p_model_type text, p_feature text` | gli stessi, più `p_guest_id text DEFAULT NULL::text` |
| Default registrati | 0 | 1 |
| Risultato | `json` | `json` |
| Sicurezza | `SECURITY DEFINER` | `SECURITY DEFINER` |
| `search_path` | assente (`proconfig` nullo) | `public, pg_temp` |
| Proprietario | `postgres` | `postgres` |
| EXECUTE `anon` | sì | sì |
| EXECUTE `PUBLIC` | sì | no |
| EXECUTE `authenticated` e `service_role` | sì | sì |
| Corpo | 3719 caratteri, MD5 `f2077abe652034c4d6e0dc7320095bf4` | 6856 caratteri, MD5 `66f92041cf5fe37417df6f7b3d91ba7f`, identico al file `20261013180000` |

Differenze lette sul corpo remoto, non solo sul file locale:

| Comportamento | Vecchia | Nuova |
|---|---|---|
| `p_model_type` solo `flash` o `pro` | no | sì, `INVALID_MODEL_TYPE` |
| `EMERGENCY_STOP` | sì | sì |
| `AI_DISABLED` | no | sì |
| Identità | non confronta `p_user_id` con `auth.uid()` | se non è service role, `p_user_id` deve essere `auth.uid()`, altrimenti `FORBIDDEN` |
| Ospite | nessun `p_guest_id` | percorso dedicato, con UUID e lock |
| Crediti referral senza scadenza | no. Il testo non contiene `expires_at IS NULL` | sì, insieme a `expires_at > now()`, ordine `NULLS LAST` |
| Lock | niente `FOR UPDATE`, niente advisory lock, niente controllo `remaining > 0` nell'aggiornamento | advisory lock per utente o ospite, `FOR UPDATE`, decremento solo se il residuo è ancora positivo |
| Admin | se il `p_user_id` indicato ha ruolo admin, consuma senza scalare il wallet | uguale, ma solo dopo il controllo di identità |
| JSON | `allowed`, `reason`, `source`, e nei successi anche `pricing_version_id`, `record_id` o `remaining` | stessa forma, più i motivi nuovi |

La firma vecchia è il residuo dell'ultima definizione a tre argomenti (`20260526120000`). Dal 29 maggio la migrazione aggiunge il quarto argomento: `CREATE OR REPLACE` con una firma diversa crea un overload, non sostituisce la precedente. Le migrazioni successive, inclusa quella dei referral, aggiornano solo la firma a quattro argomenti.

## 3. Come si risolve una chiamata

Documentazione usata, senza prova sul database di produzione.

PostgreSQL 17, `CREATE FUNCTION`, sezione Overloading, esempio ufficiale: `foo(int)` insieme a `foo(int, int default 42)` rende `foo(10)` ambiguo. Il chiamante non ottiene né l'una né l'altra. È lo stesso schema di queste due firme.

PostgREST, documentazione v13, «Calling with POST»: ogni chiave del JSON diventa un argomento. «Overloaded functions»: un numero diverso di argomenti seleziona overload diversi, nell'esempio senza default. La documentazione non descrive il caso del default sovrapposto. Non si inventa un codice HTTP.

Conseguenza, non eseguita qui:

- JSON con `p_guest_id`, anche `null`: quattro argomenti. Solo la funzione nuova li accetta. È il caso delle edge function.
- JSON senza `p_guest_id`: tre argomenti. PostgreSQL deve rifiutare la chiamata come ambigua. Non esegue il corpo vecchio e non applica il default della funzione nuova.
- La prova isolata, su un Postgres vuoto e non sul remoto: due funzioni dummy con le stesse firme, poi una `SELECT` a tre argomenti. L'esito atteso dalla documentazione è `function ... is not unique`.

## 4. Sicurezza

**Anon può nominare la funzione vecchia.** Il privilegio EXECUTE c'è, per `anon` e per `PUBLIC`. Osservato. Poterla nominare non significa che una chiamata a tre argomenti la esegua: quella chiamata è ambigua.

**La funzione vecchia non lega l'identità.** Osservato nel corpo remoto. Se venisse eseguita, chiunque con EXECUTE potrebbe passare l'UUID di un altro utente e scalare i suoi crediti, oppure far risultare un admin e non scalare nulla. Questo non è stato provocato. Finché la chiamata a tre argomenti resta ambigua, quel corpo non parte.

**`search_path` assente.** Osservato. È una configurazione debole per una funzione `SECURITY DEFINER`. Nel corpo della versione a tre argomenti del 26 maggio i riferimenti a tabelle e funzioni sono qualificati con `public.`. Non è stato dimostrato un dirottamento tramite un oggetto omonimo. Non è il difetto principale.

**Consumare i crediti altrui, aggirare i limiti, doppio consumo.** Sul corpo vecchio questi difetti ci sono: niente vincolo di identità, niente `FOR UPDATE`, aggiornamento senza `remaining > 0`, niente crediti referral non scadenti, niente rifiuto del modello. Sono proprietà del testo. Non sono un exploit eseguito. Sulla funzione nuova il vincolo di identità c'è, il lock c'è, il modello è limitato e i referral senza scadenza sono inclusi. Anche la nuova è eseguibile da `anon`, ed è voluto: l'ospite ha un percorso proprio e un utente registrato non può indicare un altro `p_user_id`.

**Conclusione di sicurezza.** Configurazione pericolosa, sfruttamento non dimostrato. Il pericolo diventa concreto se una modifica futura toglie il default o la firma nuova e lascia la vecchia, oppure se una versione di PostgreSQL risolvesse la chiamata a tre argomenti sulla firma esatta. Su PostgreSQL 17 la documentazione dice che quella chiamata fallisce.

## 5. Applicazione

Il consumo effettivo è nelle edge `gemini-chat` e `gemini-task`. Entrambe inviano `p_guest_id`. Usano quindi la firma nuova. Il client è quello dell'utente, con il suo JWT, non il service role: il controllo `auth.uid()` della funzione nuova si applica.

`incrementAiUsage` non ha chiamanti nel repository. Se un utente autenticato la usasse, ometterebbe `p_guest_id` e la chiamata a tre argomenti fallirebbe per ambiguità. Non userebbe in silenzio la funzione vecchia. Se un ospite la usasse e `getGuestId()` fosse presente, invierebbe quattro argomenti e finirebbe sulla funzione nuova.

Togliere la firma vecchia non rompe le edge function: continuano a inviare quattro argomenti. Le chiamate a tre argomenti, oggi rifiutate, passerebbero alla funzione nuova tramite il default `NULL`. È il comportamento desiderato. I test SQL locali usano già quattro argomenti. I tipi generati elencano ancora entrambe le firme: andrebbero rigenerati dopo la rimozione, non prima. Il TypeScript non decide quale funzione SQL eseguire.

## 6. Raccomandazione

**B. Rimuovere la firma vecchia in una migrazione futura.**

Non A: tenerle entrambe lascia una funzione `SECURITY DEFINER` senza controllo di identità, eseguibile da `anon` e `PUBLIC`, e impedisce al default della funzione nuova di servire le chiamate corte.

Non C: il percorso applicativo che consuma davvero i crediti è già sulla firma nuova. Non c'è un client da correggere prima.

La migrazione futura, non scritta e non applicata qui, deve eliminare solo:

`public.consume_ai_credits(uuid, text, text)`

Non deve toccare `public.consume_ai_credits(uuid, text, text, text)`.

Prima di applicarla, su uno staging vuoto: confermare che la chiamata a tre argomenti oggi è ambigua; dopo la rimozione, confermare che la stessa chiamata usa la funzione nuova, rifiuta l'UUID di un altro utente e continua ad accettare l'ospite. Non fare questa prova sul database di produzione.

## Riepilogo per chi non programma

Esistono due interruttori con lo stesso nome per spendere i crediti. Quello vecchio non chiede «sei proprio tu?» e, se partisse, potrebbe spendere i crediti di un'altra persona. Quello nuovo lo chiede, ed è quello usato dalle funzioni che rispondono in chat e nei compiti AI.

Una richiesta incompleta, senza il quarto dato, oggi non fa partire nessuno dei due: il database dice che la richiesta è ambigua. Per questo non c'è un buco aperto in questo momento. L'interruttore vecchio va comunque smontato, in un secondo momento e su una copia di prova, così una richiesta incompleta userà solo quello nuovo.
