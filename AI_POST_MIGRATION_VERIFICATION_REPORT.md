# Verifica post-migrazione — 28 ottobre 2026

Verifica in sola lettura dopo `supabase db push --include-all`. Nessuna scrittura sul database remoto, nessuna correzione applicata.

Livelli di evidenza usati sotto: **osservato** (catalogo o cronologia letti), **testato** (test locale eseguito), **dedotto** (dal codice, senza esecuzione sul database), **non verificato**.

## 1. Esito sintetico

Le tre migrazioni sono registrate sul remoto e gli oggetti che dichiarano sono presenti. I corpi delle funzioni create o sostituite da questi file coincidono, byte per byte, con i file locali. `redeem_referral_code(text)` restituisce `jsonb`, è `SECURITY DEFINER`, ha `search_path=public, pg_temp` e appartiene a `postgres`.

Non risulta un difetto critico dimostrato. Due limiti restano aperti:

- I comportamenti che scrivono (riscatto, rifiuto sponsor, cambio permessi) non sono stati eseguiti.
- Sul remoto esiste ancora `consume_ai_credits(uuid, text, text)`, overload precedente, eseguibile da `anon` e `PUBLIC`, senza il controllo del modello e senza i crediti referral senza scadenza. La migrazione nuova sostituisce solo la firma a quattro argomenti.

## 2. Tabella per migrazione

| Migrazione | Remoto | Oggetti verificati | Test | Risultato | Ancora aperto |
|---|---|---|---|---|---|
| `20261013180000_referral_program_nonexpiring_credits` | Registrata, nome `referral_program_nonexpiring_credits` | Tabella grant, vincoli, indice, trigger, policy, flag, sei funzioni | Statici locali, 11 pass | Contratto presente e allineato al file | Riscatto reale, concorrenza, doppio accredito |
| `20261013181000_reject_sponsor_request_status_changed_at` | Registrata, nome `reject_sponsor_request_status_changed_at` | Colonna `status_changed_at`, funzione di rifiuto | Statico locale, pass | Colonna compatibile; funzione identica al file | Rifiuto di una richiesta, anche finta |
| `20261017120000_role_permissions_and_overrides` | Registrata, nome `role_permissions_and_overrides` | Due tabelle, vincoli, RLS, seme, policy, trigger, quattro funzioni | Statici e route mock, pass | Contratto presente; policy vecchie assenti | Sessione anon, autenticata e admin sul database |

## 3. Evidenze

Comandi eseguiti, tutti senza INSERT, UPDATE, DELETE, RPC o push:

- Lettura di `supabase_migrations.schema_migrations` per le tre versioni, tramite `npx supabase db query --linked` su sole `SELECT`.
- Catalogo: `pg_proc`, `pg_trigger`, `pg_index`, `pg_constraint`, `pg_policy`, `information_schema.columns`, `has_function_privilege`, `has_table_privilege`.
- Conteggi aggregati, senza identità di persone: codici referral, grant, override, seme permessi per ruolo.
- Confronto `md5(prosrc)` remoto con il corpo `AS $$ ... $$` dei file locali. Tredici funzioni: tutte uguali.
- `node --import tsx --test server/domain/candidateMigrationGuards.test.ts server/domain/permissionMatrix.test.ts` insieme a due file che richiedono il mock dei moduli.
- Primo avvio dei due file con mock, senza `--experimental-test-module-mocks`: 2 fail di avvio (`mock.module is not a function`). Non è un'asserzione di prodotto fallita.
- Secondo avvio con `node --experimental-test-module-mocks --import tsx --test server/auth/effectivePermission.test.ts server/routes/permissionRoutes.test.ts`: 49 pass, 0 fail. I mock non aprono il database.

Non eseguiti: `npm run check`, `npm run typecheck`, `npm run lint`, build, test che aprono un client Supabase reale, UI, qualsiasi riscatto o rifiuto.

## 4. Referral e crediti AI

`public.redeem_referral_code(code_input text)` — osservato:

| Controllo | Esito |
|---|---|
| Risultato | `jsonb` |
| Linguaggio | `plpgsql`, volatile |
| Sicurezza | `SECURITY DEFINER`, `search_path=public, pg_temp` |
| Proprietario | `postgres` |
| EXECUTE | `anon` no, `PUBLIC` no, `authenticated` sì, `service_role` sì |
| Corpo | MD5 identico al file locale |
| Costruttori | `jsonb_build_object` presente; `json_build_object` assente |
| Importi | chiama `referral_prize_amount` con fallback 15 e 5; il letterale `20` non è nel corpo |

Il frontend in `src/services/userService.ts` legge `success`, `message` e `inviter_id`. Quei campi sono nel corpo locale, quindi anche nel corpo remoto identico. `src/types/supabase.ts` dichiara `Returns: Json`, compatibile con `jsonb`. Dedotto dal codice, non da una chiamata.

`referral_credit_grants` — osservato:

- Sei colonne: `id uuid NOT NULL DEFAULT gen_random_uuid()`, `invitee_id` e `inviter_id uuid NOT NULL`, `flash_amount` e `pro_amount integer NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()`.
- Vincoli validati: chiave primaria su `id`, unicità su `invitee_id`, due foreign key verso `profiles(id)`, `CHECK (flash_amount >= 0)`, `CHECK (pro_amount >= 0)`, `CHECK (invitee_id <> inviter_id)`.
- RLS attivo, senza `FORCE`. Nessun privilegio di scrittura per `anon`, `authenticated` e `service_role`. `SELECT` solo per `authenticated` e `service_role`.
- Una sola policy, `referral_credit_grants_select_parties`, `SELECT` permissiva per `authenticated`, espressione `invitee_id = auth.uid() OR inviter_id = auth.uid() OR is_td_admin(auth.uid())`.
- Zero righe di grant. Il blocco del secondo riscatto e il doppio accredito non sono stati esercitati.

Indice `profiles_referral_code_normalized_uidx`: unico, valido, pronto, vivo, una chiave, `btree (upper(btrim(referral_code)))` con predicato `referral_code IS NOT NULL AND btrim(referral_code) <> ''`. Codici duplicati secondo quella normalizzazione: 0. Codici non vuoti diversi da `upper(btrim(...))`: 0. Osservato.

Trigger — osservato:

- `zzz_profiles_guard_referred_by`, abilitato, tipo 23 (BEFORE, riga, INSERT e UPDATE), funzione `profiles_guard_referred_by()`, senza elenco di colonne. Il trigger omonimo senza prefisso `zzz_` non c'è. Nessun BEFORE di riga con nome successivo.
- `platform_feature_flags_guard_referral_amounts`, abilitato, tipo 23, colonne `key`, `manual_override`, `default_value`, `value_type`.
- Entrambe le funzioni trigger sono `SECURITY INVOKER` e il loro corpo coincide col file. `EXECUTE` a `PUBLIC` resta il default delle funzioni trigger; non sono state revocate dal file.

Flag — osservato, senza override manuale:

| Chiave | Tipo | Default |
|---|---|---|
| `feature.platform.referral` | boolean | `false` |
| `feature.platform.referral_flash` | number | `15` |
| `feature.platform.referral_pro` | number | `5` |

Il messaggio `referral_program_disabled` è presente. Il programma risulta spento. Non è stata fatta una chiamata di riscatto.

`get_current_ai_quota(uuid)` e `consume_ai_credits(uuid, text, text, text)` — osservato:

- Entrambe `RETURNS json`, `SECURITY DEFINER`, `search_path=public, pg_temp`, proprietario `postgres`, corpo identico al file.
- Entrambe contengono la clausola dei crediti `referral` con `expires_at IS NULL`.
- Quota: `anon` e `PUBLIC` non eseguono; `authenticated` e `service_role` sì.
- Consumo a quattro argomenti: `anon`, `authenticated` e `service_role` eseguono; `PUBLIC` no. È il contratto del file, che non revoca `anon` su questa firma.

`referral_program_enabled()` e `referral_prize_amount(text, integer)` — osservato: `SECURITY DEFINER`, stesso `search_path`, corpo identico, `EXECUTE` solo per `service_role` tra i tre ruoli controllati.

### Overload precedente di consume

Osservato, non invocato: `consume_ai_credits(p_user_id uuid, p_model_type text, p_feature text)`.

- `RETURNS json`, `SECURITY DEFINER`, `proconfig` nullo.
- `EXECUTE` per `anon` e per `PUBLIC`.
- Il corpo non contiene `p_guest_id`, non contiene `INVALID_MODEL_TYPE` e non contiene la clausola referral senza scadenza. Contiene `EMERGENCY_STOP`.
- Lunghezza 3719. Non è la funzione scritta da `20261013180000`, che ha quattro argomenti e lunghezza 6856.
- `src/types/supabase.ts` elenca ancora entrambe le firme. `incrementAiUsage` omette `p_guest_id` quando l'utente è autenticato. La firma nuova ha `p_guest_id text DEFAULT NULL`, quindi una chiamata a tre argomenti può essere ambigua. L'ambiguità su PostgREST non è stata provocata.

Questa overload non è stata creata dalle tre migrazioni. La migrazione referral non la elimina. È il punto da decidere prima di un altro intervento.

## 5. Ruoli e policy

`role_permission_defaults` e `user_permission_overrides` — osservato:

- Colonne, chiave primaria, check sui quattro ruoli e sui tredici codici, foreign key dell'override verso `profiles(id) ON DELETE CASCADE`, tutti validati.
- RLS attivo, zero policy. `anon` e `authenticated` non hanno `SELECT`, `INSERT`, `UPDATE`, `DELETE`. `service_role` ha tutti e quattro.
- Seme aggregato: 13 righe per ruolo. Concessi: `admin_all` 10, `admin_limited` 5, `business` 6, `user` 4. Sono gli stessi totali delle `VALUES` del file. Le singole celle non sono state elencate.
- Override: 0 righe. La precedenza di un override su un utente reale non è stata eseguita.

Funzioni, corpi identici al file e privilegi osservati:

| Funzione | Sicurezza | anon | authenticated | service_role |
|---|---|---|---|---|
| `effective_permission(uuid, text)` | DEFINER, stable, `search_path` atteso | no | sì | sì |
| `caller_is_admin_all()` | DEFINER, stable, `search_path` atteso | no | sì | sì |
| `is_admin_all(uuid)` | DEFINER, stable, `search_path` atteso | no | no | sì |
| `can_access_collaborative_diary(uuid, boolean)` | DEFINER, stable, `search_path` atteso | no | sì | no |
| `itineraries_guard_privileged_columns()` | INVOKER, `search_path` atteso | no | sì | sì |
| `copy_personal_diary_for_caller(uuid, uuid, text)` | DEFINER, `search_path` atteso | no | sì | no |

`is_admin_all` non è ricreata da questo file: il file la revoca a `anon` e `authenticated`. Quel risultato è osservato. Il corpo non è stato confrontato con un `CREATE` di questa migrazione, perché non c'è.

`can_access_collaborative_diary` e `copy_personal_diary_for_caller` non sono eseguibili da `service_role`. Il file concede `EXECUTE` solo a `authenticated`. Coerente col file, non con un'ipotesi che il service role debba chiamarle.

Trigger `itineraries_guard_privileged_columns`: abilitato, tipo 19 (BEFORE, riga, UPDATE), senza colonne `UPDATE OF`. Corrisponde al `CREATE TRIGGER` del file.

Policy eliminate dal file e ancora cercate per nome: nessuna presente. Osservato.

Policy create dal file e lette dal catalogo, tutte permissive. Le espressioni osservate contengono i codici attesi:

- `design_system_rules_write_adm_lyt`: `ALL` per `authenticated`, `is_td_admin` e `ADM-LYT-EDIT`.
- `reviews_insert_own_cmt_vot`: `INSERT`, autore e `CMT-VOT`.
- `reviews_admin_select`, `reviews_admin_update`, `reviews_admin_delete`: `is_td_admin`.
- Itinerari: lettura pubblica solo se `status = published` e tipo editoriale; insert con `ITN-PLAN-SELF` per il diario personale; update collaboratori via `can_access_collaborative_diary(id, true)`; delete proprio con `ITN-PLAN-SELF`; delete editoriale per admin.
- `suggestions_insert_own`: `CNT-SGT-EDIT`. Select, update e delete admin: `is_td_admin`.
- `photo_submissions_admin_delete`: `caller_is_admin_all()`. Update admin: `is_td_admin` e `ADM-CNT-MOD`.
- Insert sponsor: profilo proprio e `BIZ-REQ-FEAT`.
- `shared_resources_owner_write`: `USING (owner_id = auth.uid())` e `WITH CHECK` sul diario personale del proprietario.

Restano policy di lettura precedenti che questo file non rimuove, per esempio le `SELECT` pubbliche su `design_system_rules`, recensioni approvate e foto approvate. I grant di tabella ampi su itinerari, recensioni, suggerimenti e foto restano: il file dichiara di non revocarli. Con RLS attivo, l'assenza di una policy per quel comando e quel ruolo nega l'operazione. Questa negazione è dedotta dal catalogo, non provata aprendo una sessione `anon`.

`role_permission_defaults` non ha policy. Un utente `authenticated` non ha il grant di tabella. La lettura applicativa della matrice passa dal service role in `server/auth/effectivePermission.ts`. Dedotto dal codice; la route è stata esercitata solo con mock.

## 6. Regressioni applicative

Nessuna regressione osservata nell'interfaccia: l'interfaccia non è stata aperta.

Nessun test di prodotto fallito. I due fail del primo avvio sono l'assenza di `--experimental-test-module-mocks`.

Il codice client del riscatto e del rifiuto sponsor è coerente con le firme remote:

- `redeemReferralCode` invia `code_input` e legge `success`, `message`, `inviter_id`.
- `reject_sponsor_request` è chiamata da `src/services/sponsors/sponsorRequestsService.ts`. Lo schema locale e i tipi trattano `status_changed_at` come timestamp annullabile. La colonna `updated_at` su `sponsor_requests` non c'è, e la funzione non la assegna.

`incrementAiUsage` è marcato deprecato e, per l'utente autenticato, non invia `p_guest_id`. Insieme all'overload a tre argomenti è il rischio di regressione più concreto, non una regressione già vista a runtime.

## 7. Verifiche non eseguite

| Verifica | Motivo | Come farla senza toccare i dati reali |
|---|---|---|
| Riscatto valido, codice proprio, codice errato, secondo riscatto, programma spento | Scrive profili, grant e crediti | Staging con due utenti finti e il flag acceso solo lì |
| Credito referral senza `expires_at` dentro quota e consumo | Scrive crediti e li consuma | Staging, una riga `user_ai_credits` finta |
| Due riscatto concorrenti | Scrive | Staging, due transazioni sugli stessi UUID finti |
| Rifiuto sponsor `pending` e rifiuto di uno stato diverso | Aggiorna una richiesta | Staging, una richiesta finta |
| `effective_permission` con override | Legge o scrive override reali se si usa il remoto | Staging, oppure solo il mock già eseguito |
| Policy come `anon`, utente e admin | Richiede JWT reali | Staging con tre sessioni, sole `SELECT` e poi un insert su righe finte |
| UI referral, sponsor, admin | Non aperta; le azioni utili salvano dati | Staging, senza usare il sito di produzione |
| `npm run check`, typecheck, Biome, build | Non osservano il catalogo remoto | Utili a parte, non come prova di queste migrazioni |

## 8. Problemi classificati

### Critico

Nessuno dimostrato.

### Da approfondire

1. **Overload `consume_ai_credits(uuid, text, text)`** — osservato. Resta eseguibile da `anon` e `PUBLIC`, senza `search_path`, senza `INVALID_MODEL_TYPE` e senza i crediti referral non scadenti. La firma nuova ha il quarto argomento con default, quindi una chiamata a tre argomenti può non essere univoca. Non è stata invocata.
2. **Comportamenti di scrittura** — non verificati. Registro, definizioni e privilegi non sostituiscono un riscatto, un rifiuto o un cambio permessi.
3. **Seme permessi** — osservato solo per totali di ruolo. Una permuta interna di booleani con gli stessi totali non sarebbe visibile in questo controllo.
4. **Grant di tabella preesistenti** su itinerari, recensioni, suggerimenti, foto e design — osservati. Il file non li revoca. La chiusura dipende dalle policy. Non è stata aperta una sessione `anon`.

### Verificato

1. Le tre versioni sono in `schema_migrations` — osservato.
2. `redeem_referral_code(text)` è `jsonb`, DEFINER, `search_path` atteso, proprietario `postgres`, privilegi attesi, corpo identico al file, fallback 15 e 5 — osservato.
3. Tabella grant, vincoli, RLS, unica policy e privilegi — osservato.
4. Indice normalizzato, zero duplicati, zero codici non normalizzati, nessun BEFORE successivo — osservato.
5. Trigger referral su profili e su `platform_feature_flags`, con le quattro colonne attese — osservato.
6. Flag `false` / `15` / `5`, messaggio di programma disattivato presente — osservato.
7. `get_current_ai_quota(uuid)` e `consume_ai_credits` a quattro argomenti: corpo identico al file, clausola referral senza scadenza presente, privilegi attesi — osservato.
8. `status_changed_at` è `timestamptz`, annullabile, senza default. `updated_at` assente. `reject_sponsor_request` identica al file, aggiorna solo `pending` nel testo, non assegna `updated_at` — osservato e testato sul testo locale.
9. Tabelle permessi, RLS senza policy, grant solo a `service_role`, totali del seme, policy nuove presenti, policy droppate assenti, funzioni e trigger del file identici — osservato.
10. Test statici delle tre migrazioni e route permessi mockate — testato, pass.

## 9. Prossime azioni

1. Non correggere e non rilanciare push su questa base. Gli oggetti previsti dalle tre migrazioni ci sono.
2. Decidere, in una migrazione successiva e solo dopo autorizzazione, se eliminare `consume_ai_credits(uuid, text, text)` o se lasciarla. Prima va controllato chi la chiama ancora. Non va fatto sul database in questa verifica.
3. Preparare uno staging e lì, su dati finti: riscatto spento e acceso, codice invalido, codice proprio, secondo riscatto, quota con credito referral senza scadenza, rifiuto di una richiesta `pending`, lettura delle policy con tre ruoli.
4. Non usare il sito di produzione per queste prove.

## Risposte dirette

Le tre migrazioni sono coerenti con lo stato remoto per gli oggetti che creano o sostituiscono. La prova è la registrazione, il catalogo e l'MD5 dei corpi.

`redeem_referral_code` è compatibile col contratto SQL atteso: `jsonb`, stessa firma, DEFINER, `search_path`, proprietario `postgres`, privilegi e corpo del file.

Non c'è una violazione di sicurezza dimostrata con un'azione. L'overload vecchio di `consume_ai_credits` è un rischio reale e non esercitato. Non ci sono regressioni viste nell'interfaccia.

Test passati: 11 guardie di migrazione, 9 controlli della matrice sul testo SQL, 49 test mock delle route e del permesso. Test falliti di prodotto: nessuno. Due avvii sono falliti solo perché mancava il flag sperimentale dei mock; ripetuti col flag, sono passati.

Senza scrivere dati non si possono verificare il riscatto, il rifiuto sponsor, l'accredito, la concorrenza e le policy viste da un utente reale.

Un intervento correttivo sulle tre migrazioni appena applicate non è necessario. L'unico intervento da valutare dopo è il destino dell'overload a tre argomenti di `consume_ai_credits`, in un secondo momento e con autorizzazione.

---

## Addendum — 2026-11-03 (sola lettura)

Questo verbale del 28 ottobre **resta valido** come fotografia di quella sessione. Non è stato riscritto. Di seguito solo fatti successivi, osservati sul catalogo remoto senza nuove scritture.

| Punto del verbale 28/10 | Stato al 2026-11-03 |
|---|---|
| Overload `consume_ai_credits(uuid, text, text)` ancora presente | **Rimosso.** Migrazione `20261028170000` registrata sul remoto; `to_regprocedure` della firma a tre argomenti è NULL; resta solo la firma a quattro argomenti (MD5 corpo `66f92041…`, len 6856). |
| Ambiguità PostgREST a tre chiavi | Con una sola firma e `p_guest_id` DEFAULT NULL, una chiamata a tre argomenti può risolvere sulla funzione vigente. **Non riesercitata** in questa passata. |
| Scritture (riscatto, rifiuto, permessi JWT) | Restano **non eseguite** (invariato rispetto al verbale). |
| Migrazioni correlate successive | Anche `20261016100000`, `20261017120000`, `20261012190000`, `20261012191000`, `20261101194500` risultano registrate sul remoto (elenco `schema_migrations`, 2026-11-03). |

Documenti collegati: `AI_CONSUME_AI_CREDITS_OVERLOAD_AUDIT.md` (diagnosi pre-drop); `AI_MAGIC_PLANNER_CREDITS_AUDIT_DECISIONS.md` (piano riserva, non implementato).
