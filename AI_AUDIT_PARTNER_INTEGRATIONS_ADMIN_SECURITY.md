# Audit — integrazioni partner, impostazioni, cache e ruoli amministrativi

## 1. Scopo, perimetro e regole

Questo documento è la fonte di continuità dell’audit sulla protezione delle integrazioni partner, sulla cache delle impostazioni e sui ruoli amministrativi di TouringDiary.

È un audit. Non autorizza modifiche al codice, ai test, alle migrazioni o al database. Ogni correzione resta una proposta finché non viene approvata.

Regole usate nell’analisi:

- `admin_all` conserva le funzioni del proprietario.
- `admin_limited` conserva le funzioni ordinarie già in uso e non deve gestire ruoli altrui né leggere o scrivere i segreti partner.
- Non si restringono città, profili o altre funzioni ordinarie senza una decisione esplicita.
- Il database remoto è la fonte di verità per policy, trigger e privilegi. Le migrazioni locali sono solo evidenza di repository.
- Nessun segreto, token o dato personale è riportato qui. I valori citati nei test sono fittizi.

## 2. Stato del documento

| Campo | Valore |
|---|---|
| Data dell’audit | 2026-10-15. Verifica integrativa nella stessa data: sezione 24. |
| Revisione Git esaminata | `c880279` (`fix: align AddToItineraryModal with modal standards`) |
| Stato del working tree | Modifiche locali non committate, più file nuovi non tracciati. Non sono il contenuto di `c880279`. |
| Tipo di verifica | Codice, PostgREST in sola lettura, poi catalogo SQL in sola lettura tramite la CLI ufficiale già autenticata. Nessuna scrittura remota. |
| Completezza | Il catalogo di `global_settings` e `profiles` è stato letto. Restano i JWT reali, il browser e la scelta su D-04. |
| Stato vigente | Revisione 16, 2026-10-16 ore 17:51. Il requisito C della revisione 15 resta. Questa revisione sostituisce l’elenco delle policy da toccare con il catalogo letto sulle sei tabelle. |

## 3. Executive summary

Le protezioni aggiunte nel codice Express e nel browser sono reali e coperte da test simulati. Un visitatore che passa dalle API dell’applicazione non riceve più l’oggetto `credentials`. Il pannello non ha bisogno di ricevere `api_key` per conservare la configurazione già salvata: se non invia `api`, il server ricopia quella presente nel database.

Questo non chiude l’accesso diretto a Supabase. Il catalogo reale, letto in sola lettura, conferma che RLS è attiva e che cinque policy di lettura hanno condizione sempre vera. La colonna `value` ha il privilegio `SELECT` per l’anonimo. Il contenuto non è stato letto. Sostituire solo la policy citata nelle migrazioni non chiuderebbe la riga: le altre quattro resterebbero.

Il trigger dei ruoli è quello del repository e non distingue `admin_all` da `admin_limited`. La policy di aggiornamento, assente nelle migrazioni e presente sul database, lascia modificare solo la propria riga. Un amministratore limitato non raggiunge il ruolo di un altro utente con un aggiornamento diretto. Può invece cambiare il proprio ruolo, e la funzione di attivazione sponsor può assegnare il ruolo `business` a un altro profilo.

Il typecheck del frontend fallisce con exit code 2 per errori già presenti in altri file, soprattutto `TS2322`. Nessuno dei file di questa attività compare nei 25 gruppi di errore più numerosi.

## 4. Fatti confermati, problemi risolti, problemi aperti, ipotesi

### Confermati sul codice attuale

- Una riga malformata del bootstrap invalida l’intero snapshot. `readCachedBootstrapSettings` in `src/services/settingsService.ts` restituisce `null` se l’elemento non è un oggetto o se `key` non è un testo.
- Una chiave sconosciuta ma testuale viene ignorata. `settings: []` è uno snapshot valido e sostituisce la cache.
- Un valore non JSON di una chiave nota invalida il payload prima di `settingsCache.clear()`.
- Il fallback PostgREST non include `partner_integrations` (`POSTGREST_PUBLIC_SETTING_KEYS`).
- `redactPartnerSecrets` elimina ogni oggetto `credentials` e i campi `access_key`, `secret_key` e `api_key`.
- `redactPartnerSecretsForAdmin` toglie solo quei tre campi e lascia, dentro `credentials`, i campi pubblici come `associate_tag`.
- `mergePartnerSecrets` ricopia `api` e `credentials` dal valore salvato quando il pannello non li invia, quando sono `null`, o quando il segreto arriva vuoto o fatto di spazi.
- `GET` e `PUT /api/admin/partner-integrations` chiamano `requireOwner`: solo `admin_all`.
- `POST /api/admin/create-user`, fino alla revisione 12, usava `insert` e non `upsert`. Superato dalla revisione 13: il codice attuale aggiorna il profilo per id e non scrive `referral_code`. L’utente Auth non viene cancellato se l’aggiornamento o l’inserimento di recupero fallisce.
- `admin_limited` può creare solo il ruolo `user` (`src/domain/admin/creatableAccountRoles.ts`).

### Risolti nel codice applicativo, non sul database

- Esposizione dei segreti attraverso Express e attraverso la cache popolata dal bootstrap.
- Perdita di `api` quando il pannello salva un partner senza inviare quella proprietà.
- Sostituzione della cache con uno snapshot che contiene una riga rotta.

### Aperti

- Lettura e scrittura diretta di `global_settings` / `partner_integrations`.
- Cambio di `profiles.role` da `admin_limited` se la policy e il trigger remoti coincidono con le migrazioni.
- Due salvataggi partner contemporanei possono perdersi l’un l’altro.
- `app.js` non è stato ricostruito: il bundle di produzione non contiene queste modifiche.
- Il browser del pannello non è stato provato.

> **Superato in parte dalla revisione 14.** I primi due punti descrivono lo stato prima di `20261016100000`. Il catalogo letto il 16 ottobre, dopo l’applicazione, non mostra più le cinque letture `USING (true)` e la funzione dei ruoli non tratta più `admin_limited` come autorizzato sui ruoli privilegiati. Restano non verificati i JWT. La concorrenza partner, `app.js` e il browser restano aperti.

### Ipotesi non promosse a fatti

- Che la policy remota sia identica alla migrazione `20260530120000_security_governance_hardening_phase1.sql`.
- Che `image_status` manchi davvero dalla view remota delle città.
- Che `referral_code` non abbia un vincolo univoco sul database vero.
- Che l’HTTP 200 anonimo sulla colonna `value`, osservato in una sessione precedente, sia ancora vero. Quella colonna non è stata riletta. Superato, solo per il nome della riga: la sezione 24 ha ricevuto `partner_integrations` chiedendo soltanto `key`.

## 5. Cronologia delle modifiche e delle decisioni

`HEAD` è `c880279` e non contiene questo lavoro. Il diff rispetto a `HEAD` è tutto locale e non committato.

Decisioni già applicate nel working tree, non ancora approvate come chiusura di sicurezza:

| Decisione | Stato nel codice | Effetto |
|---|---|---|
| Classifica pubblica: solo `status = active` e `is_test_account` diverso da vero | Applicata in `bootstrap.routes.ts` e in `refreshUsersCache` | Il payload pubblico è `id`, `name`, `avatar_url`, `xp` |
| `admin_limited` crea solo `user` | Applicata | L’owner crea anche business e amministratori |
| Partner Express solo per `admin_all` | Applicata con `requireOwner` | Non vale per PostgREST |
| Profilo creato con `insert` | Superata dalla revisione 13 | Il codice attuale aggiorna per id. L’`insert` resta solo se l’aggiornamento non trova righe, e non invia `referral_code` |
| Niente cancellazione Auth se la scrittura del profilo fallisce | Applicata | Vale ancora. Il recupero non cancella l’utente Auth |
| `23505` non nomina il vincolo | Applicata sull’inserimento di recupero | Il messaggio di revisione 13 non indica quale vincolo ha risposto |
| Errori Auth: 409 conflitto, 400 se il provider risponde 4xx, 500 se lo stato manca o è 5xx | Applicata | Il messaggio interno del provider non esce |
| Cache: riga malformata invalida il payload | Applicata | Test simulato presente |
| Segreti: `api_key` insieme a `access_key` e `secret_key` | Applicata | L’oggetto `credentials` non esce dalle risposte pubbliche |
| `api` conservata se il pannello non la invia | Applicata in `mergePartnerSecrets` | Test con valori fittizi |
| Città e `GET /profiles` restano aperti a entrambi gli amministratori | Nessuna restrizione aggiunta | Decisione esplicita di non inventare un ambito territoriale |
| Policy RLS e trigger | Superato dalla revisione 14 | `20261016100000` è in cronologia locale e remota. Gli oggetti letti coincidono col file. Le cinque migrazioni del 12 e 13 ottobre restano solo locali |

Perché i file sono aumentati rispetto ai quattro iniziali: la redazione e la fusione stanno in `partnerCredentials.ts`, il mapper del pannello in `partnerAffiliate.ts`, la route pubblica partner in `content.routes.ts`, il salvataggio del ruolo in `userService.ts`, e i consumatori della valigia leggono la stessa riga attraverso `ConfigContext`. Fermarsi ai quattro file avrebbe lasciato fuori il punto in cui il segreto viene tolto e il punto in cui il ruolo viene scritto.

## 6. Inventario

### Codice applicativo modificato rispetto a `HEAD`

| File | Ruolo |
|---|---|
| `server/routes/admin.routes.ts` | Creazione utenti, città, profili, GET/PUT partner |
| `server/routes/bootstrap.routes.ts` | Bootstrap pubblico, classifica, città, sponsor |
| `src/services/settingsService.ts` | Cache, fallback, lettura e salvataggio impostazioni |
| `src/components/admin/settings/PartnerIntegrationsPanel.tsx` | Pannello proprietario |
| `server/routes/content.routes.ts` | `GET /api/partner-integrations` pubblico |
| `src/services/userService.ts` | Classifica, creazione, `updateUser` |

### File nuovi non tracciati, necessari a questo perimetro

| File | Ruolo |
|---|---|
| `src/domain/partners/partnerCredentials.ts` | Redazione pubblica, redazione amministrativa, merge |
| `src/domain/partners/partnerAffiliate.ts` | Link di affiliazione e `mapDbPartnerIntegration` |
| `server/domain/partnerCredentials.test.ts` | Test delle funzioni, valori fittizi |
| `server/routes/adminPartnerRoutes.test.ts` | Route Express con Supabase e JWT simulati |
| `server/services/settingsService.cache.test.ts` | Cache con Vite e Supabase simulati |
| `server/routes/bootstrapProfiles.test.ts` | Filtro classifica simulato |
| `server/services/refreshUsersCache.test.ts` | Fallback classifica simulato |

### Dipendenze lette e non modificate in questa audit

`src/services/partnerIntegrationService.ts`, `src/context/ConfigContext.tsx`, `src/components/admin/settings/SettingsPage.tsx`, `src/hooks/usePartnerIntegrations.ts`, `src/hooks/suitcase/useAffiliateGear.ts`, `src/components/features/diary/packing_list/suitcase/CategorySuggestionPanel.tsx`, `src/components/features/diary/packing_list/SuitcaseFloatingPanel/hooks/useSuitcasePanelComposition.ts`, `src/components/admin/AdminUserManager.tsx`, `src/components/admin/userManager/EditUserModal.tsx`, `src/domain/admin/creatableAccountRoles.ts`, `src/services/aiAdminService.ts`, `server/auth/tdAdmin.ts`, `src/services/sponsors/sponsorLegacyAdapter.ts`, `src/services/city/cityReadService.ts`, `src/services/communicationService.ts`, `src/services/gamificationService.ts`.

`AI_DELETED_CODE_REVIEW.md` è un file di review gitignored. Contiene solo le eliminazioni della review corrente, non una storia.

### Oggetti database, solo da migrazioni locali

| Oggetto | File di migrazione | Non verificato in remoto in questa sessione |
|---|---|---|
| `global_settings_public_read` | `supabase/migrations/20260530120000_security_governance_hardening_phase1.sql` | Sì |
| `global_settings_admin_write` | stesso file | Sì |
| `is_td_admin` | stesso file, righe 13-25: `admin_all` oppure `admin_limited` | Sì |
| `profiles_guard_role_change` | stesso file, righe 655-669 | Sì |
| Policy RLS di `profiles` | assente nelle migrazioni del repository | Sì |
| Vincolo univoco su `referral_code` | non trovato nelle migrazioni locali | Sì |

## 7. Mappa architetturale

```mermaid
flowchart TD
  visitor[Visitatore o utente] --> boot["GET /api/bootstrap/all"]
  boot --> redactPublic["redactPartnerSecrets"]
  redactPublic --> cache["settingsCache nel browser"]
  cache --> suitcase[Valigia e link affiliati]
  visitor --> publicApi["GET /api/partner-integrations"]
  publicApi --> redactPublic
  owner[admin_all] --> adminGet["GET /api/admin/partner-integrations"]
  adminGet --> redactAdmin["redactPartnerSecretsForAdmin"]
  redactAdmin --> panel[PartnerIntegrationsPanel]
  panel --> adminPut["PUT /api/admin/partner-integrations"]
  adminPut --> merge["mergePartnerSecrets"]
  merge --> db[(global_settings)]
  anyone[Chiunque con la chiave anonima] --> postgrest["PostgREST global_settings"]
  postgrest --> db
```

```mermaid
flowchart TD
  limited[admin_limited] --> createApi["POST /api/admin/create-user"]
  createApi --> roleCheck["canCreateAccountRole: solo user"]
  roleCheck --> authCreate["auth.admin.createUser"]
  authCreate --> profileWrite["dalla revisione 13: update per id"]
  limited --> uiEdit[EditUserModal]
  uiEdit --> updateUser["userService.updateUser"]
  updateUser --> postgrestProfiles["PostgREST profiles.update role"]
  postgrestProfiles --> trigger["profiles_guard_role_change se presente in remoto"]
```

### Flussi

1. **Bootstrap impostazioni.** `GET /api/bootstrap/all` (`bootstrap.routes.ts`) legge `key, value` per `PUBLIC_SETTING_KEYS`, che include `partner_integrations`, poi applica `redactPartnerSecrets`. Il client `loadGlobalCache` valida il payload e, se è valido, sostituisce la cache. Sui dati partner applica di nuovo la redazione pubblica.
2. **Cache.** Timeout bootstrap 5 secondi, poi fallback altri 5 secondi. Il client PostgREST non è annullabile. La scrittura avviene dopo l’attesa: una risposta tardiva non entra in cache. `pendingLoadPromise` è condivisa dalle chiamate concorrenti e viene azzerata nel `finally`.
3. **Lettura pubblica partner.** Anche `content.routes.ts`, `partnerPayload`, usa `redactPartnerSecrets`. `getPartnerIntegrations()` chiama quell’endpoint e non ha chiamanti applicativi trovati.
4. **Lettura amministrativa.** Solo `admin_all`. La risposta tiene i campi pubblici delle credenziali e omette i tre segreti. Il pannello passa il risultato a `mapDbPartnerIntegration`, che copia solo `associate_tag` e `marketplace`.
5. **Salvataggio.** Il pannello invia lo stato normalizzato, senza `api` e senza i segreti. `mergePartnerSecrets` ricopia `api` e i segreti dal valore letto con il service role. La risposta è `{ success: true }`.
6. **Salvataggi simultanei.** Lettura, merge e update non sono atomici. È scritto nel commento di `PUT /partner-integrations`. Non esiste una RPC di progetto per questo caso.
7. **PostgREST.** `getSetting('partner_integrations')` non interroga il database: legge solo la cache già redatta. `aiAdminService` esclude quella chiave dalle select generiche. Un client che ignora questi servizi può chiamare PostgREST da solo.
8. **Creazione utenti.** Fino alla revisione 12: controllo email, poi Auth, poi `insert`. Dalla revisione 13: controllo email, poi Auth, poi aggiornamento per id. `admin_limited` riceve 403 sui ruoli privilegiati.
9. **Modifica ruolo.** `AdminUserManager` mostra a `admin_limited` solo il ruolo `user` nel menu. `updateUser` invia comunque `role` a `profiles.update`. Il trigger locale consente il cambio a ogni `is_td_admin`.
10. **Consumatori pubblici.** `useAffiliateGear` usa solo i partner con `enabled`. `usePartnerIntegrations`, `CategorySuggestionPanel` e `useSuitcasePanelComposition` ricevono la mappa dalla cache di `ConfigContext`. I link usano `affiliate.base_url`, `tracking_id` e `param_name`, non `credentials`.

## 8. Contratto dei dati partner

Il tipo `PartnerIntegration` descrive `api_config.credentials` con `access_key`, `secret_key`, `associate_tag` e `marketplace`. Il dato osservato in una lettura precedente, non ripetuta qui, aveva per GetYourGuide la forma `api.base_url`, `api.auth_type` e `api.credentials.api_key`, con `api_key` a `null`. Non c’erano `access_key` né `secret_key`. Gli altri partner della riga non avevano un oggetto `api` né `api_config`.

Quindi `api` e `api_config` sono due forme possibili, non due campi sempre presenti. Il merge deve conservare quella che è già salvata. Il pannello modifica la forma `api_config` e non visualizza `api`.

`associate_tag` e `marketplace` sono trattati come pubblici. `tracking_id` sta in `affiliate`, fuori da `credentials`, ed è necessario ai link. Non è classificato come segreto dal codice.

Valori vuoti: `null`, stringa vuota e stringa di soli spazi non sostituiscono un segreto non vuoto. Un segreto nuovo non vuoto lo sostituisce. Se `api` o `credentials` mancano nel payload, resta la copia del server.

## 9. Matrice dei campi

| Campo | Presenza | Natura | Sorgente | Consumatori | Destinazione | Lettura | Scrittura | Rischio | Test | Manca |
|---|---|---|---|---|---|---|---|---|---|---|
| `label`, `enabled` | Sì, nel tipo e nel dato osservato | Pubblico | Riga `partner_integrations` | Valigia, pannello | Bootstrap, admin, browser | Sì | Il pannello può cambiarli | Basso | Parziale, mock | Browser |
| `display_options.logo_url` | Nel tipo | Pubblico | Stessa riga | Pannello, eventuali vetrine | Bootstrap redato | Sì | Pannello | URL non validi filtrati da `partnerLogoSrc` | No componente | Browser |
| `affiliate.*` | Nel tipo; usato dai link | Pubblico | Stessa riga | `buildAffiliateLink`, `buildProductAffiliateLink` | Bootstrap | Sì | Pannello | `tracking_id` è un identificativo commerciale, non una chiave API | Test funzioni | Dato remoto non riletto |
| `api.base_url`, `api.auth_type` | Osservati solo su GetYourGuide, sessione precedente | Interno non segreto | Database | Nessun consumatore pubblico trovato | Restano nel bootstrap perché non sono dentro `credentials` | Sì, se la riga è nel bootstrap | Conservati se il pannello non invia `api` | Esposti come configurazione tecnica | Test fittizio del merge | Rilettura remota |
| `api.credentials` | Osservato, con `api_key` null | Segreto | Database | Nessuno nel browser dopo la redazione Express | Non deve uscire | Tolto da Express; non tolto da PostgREST | Merge conserva l’oggetto | Lettura diretta | Test fittizio | Policy remota attuale |
| `api_key`, `access_key`, `secret_key` | `api_key` osservata null; le altre due non osservate nella riga | Segreto | Dentro `credentials` | Server, merge | Mai al browser | Redazione | Vuoto conserva; valore nuovo sostituisce | Stesso della riga | Test fittizi | Valore reale non letto in questa sessione |
| `associate_tag`, `marketplace` | Nel tipo; non confermati nella riga osservata | Pubblico | Dentro `credentials` | Pannello, dopo redazione amministrativa | Admin sì, bootstrap no: la redazione pubblica toglie tutto `credentials` | Admin | Pannello | Il tag pubblico non arriva dal bootstrap, solo dall’admin | Test admin fittizio | Conferma se qualche link pubblico dipende dal tag dentro `credentials` |

La valigia non dipende da `associate_tag`. I link usano `affiliate.tracking_id`. Togliere `credentials` dal bootstrap non toglie quei link. Toglie il tag Amazon se qualcuno lo legge solo da `credentials` e solo dalla cache pubblica. Nessun lettore del genere è stato trovato.

## 10. Matrice delle autorizzazioni

| Ruolo | Operazione | Percorso | Atteso | Verificato |
|---|---|---|---|---|
| anonimo | Leggere impostazioni pubbliche via Express | `GET /api/bootstrap/all` | Sì, senza segreti | Codice. Test cache simulato |
| anonimo | Leggere `partner_integrations` via PostgREST | Client Supabase | No, se si vuole proteggere il segreto | Sezione 24: la riga è visibile chiedendo solo `key`. `value` non riletta. Testo della policy non letto. La matrice completa è nella sezione 24. |
| anonimo | Scrivere `global_settings` | PostgREST | No | Non provato. Una PATCH su una chiave inesistente, fatta in una sessione precedente, non dimostra né il permesso né il rifiuto |
| utente ordinario | Leggere o scrivere la riga partner | PostgREST con il proprio JWT | No | Non verificato: manca un JWT reale |
| `admin_limited` | Creare `user` | `POST /api/admin/create-user` | Sì | Test mock |
| `admin_limited` | Creare business o amministratori | Stessa route | No | Test mock, 403, `createUser` non chiamato |
| `admin_limited` | Leggere o salvare partner via Express | GET/PUT admin | No | Test mock, 403, tabella non toccata |
| `admin_limited` | Leggere o scrivere la riga via PostgREST | Client Supabase | No | Non verificato in remoto. Nel repository `is_td_admin` include `admin_limited` e la policy di scrittura usa quella funzione |
| `admin_limited` | Modificare città e leggere `GET /api/admin/profiles` | Express | Sì, finché non si decide diversamente | Codice: nessun `requireOwner` su quelle route |
| `admin_limited` | Cambiare `profiles.role` dal menu | `EditUserModal` | Il menu offre solo `user` | Codice UI |
| `admin_limited` | Cambiare `profiles.role` con una richiesta diretta | `updateUser` o PostgREST | No | Express non intercetta questo percorso. Trigger del repository: consentito. Remoto: non verificato |
| `admin_all` | Partner, creazione ruoli, cambio ruolo | Express e, se la policy lo permette, PostgREST | Sì | Express verificato nel codice e nei mock. Database non verificato |
| `readTdAdmin` | Riconoscere un amministratore | Bearer, poi `profiles.role` | `admin_all` e `admin_limited` | Codice. I test sostituiscono la funzione: non è una prova del JWT |

## 11. Audit database e API

Evidenza di repository, migrazione del 30 maggio 2026:

- `global_settings_public_read`: `SELECT` per `anon` e `authenticated`, condizione sempre vera.
- `global_settings_admin_write`: `ALL` per `authenticated` se `is_td_admin` o service role.
- `is_td_admin`: ruolo `admin_all` o `admin_limited`.
- `profiles_guard_role_change`: blocca il cambio di `role` solo se il chiamante non è service role e non è `is_td_admin`.
- Nessuna migrazione successiva trovata revoca la lettura pubblica di `global_settings`.
- Nessuna policy `ON public.profiles` è stata trovata nelle migrazioni. L’assenza nel repository non dimostra l’assenza sul database.

Evidenza remota precedente, storica. Non è la prova della sezione 24:

- Richiesta anonima `select=value` sulla riga `partner_integrations`: HTTP 200.
- Un solo oggetto `credentials`, in `getyourguide.api.credentials`, con il campo `api_key` a `null`.
- Nessun valore segreto è stato stampato.

La sezione 24 non ha ripetuto `select=value`. Ha ripetuto solo la visibilità del nome della riga.

API Express oggi:

- Pubbliche: bootstrap e `GET /api/partner-integrations` passano da `redactPartnerSecrets`.
- Amministrative: `redactPartnerSecretsForAdmin` e `requireOwner`.
- Il service role usato da Express aggira RLS. Per questo la redazione deve avvenire prima della risposta, e avviene.

Log: le route partner e la creazione utenti non registrano email, password, corpi o oggetti errore del provider. Registrano esiti generici.

## 12. Audit cache e concorrenza

| Caso | Comportamento attuale | Prova |
|---|---|---|
| JSON illeggibile | Cache precedente conservata se il fallback fallisce | Test simulato |
| Riga `null`, array, `key` numerica, `key` assente, valore non JSON | Payload rifiutato, cache conservata | Test simulato aggiunto nel working tree |
| Chiave sconosciuta testuale | Ignorata | Stesso test |
| `settings: []` | Valido: la cache viene svuotata | Stesso test. È il contratto, non un errore |
| Timeout e corpo tardivo | Il corpo tardivo non scrive | Test simulato |
| Query PostgREST tardiva | Non scrive dopo che un caricamento successivo è riuscito | Test simulato |
| Fallback | Non seleziona `partner_integrations` | Assert nel test sulla lista passata a `.in()` |
| Due load concorrenti | Condividono `pendingLoadPromise` | Test simulato |
| Due PUT partner concorrenti | Il secondo può coprire il primo | Codice. Nessun test con due richieste reali. Nessuna RPC |

Il fallback non è annullabile. Dopo il timeout una nuova lettura può partire mentre la query vecchia è ancora in volo. La scrittura è dopo l’attesa, quindi il risultato vecchio non entra in cache. Il tempo totale può essere circa dieci secondi.

`saveSetting` tratta `PGRST116` come riga assente e prova un `insert`. Il codice PostgREST usa quel codice sia per zero righe sia per più di una. `partner_integrations` non passa da `saveSetting`.

## 13. Audit del pannello

Il pannello carica `GET /api/admin/partner-integrations` con il Bearer. Senza token mostra un errore e non salva. Un 4xx è un rifiuto. Un 5xx, un JSON illeggibile o un timeout dopo l’invio restano «non confermato». `onSaveSuccess` parte solo se lo stato inviato è ancora quello corrente. `dirty` e `loadGeneration` impediscono a una lettura tardiva di coprire una modifica locale.

I campi password sono vuoti perché i segreti non arrivano. Lasciarli vuoti non li cancella, grazie al merge sul server. `api` non è nel pannello e non viene cancellata, per lo stesso motivo.

I pulsanti hanno altezza minima 44 pixel (`min-h-11`) e `focus-visible`. Le etichette sono associate agli input. Il messaggio di esito usa `role="alert"` o `role="status"`. `partnerLogoSrc` rifiuta stringa vuota e URL che iniziano con `//`; accetta `http` e `https` senza distinzione di maiuscole.

Non esiste una suite di componenti. Smartphone, tablet, desktop, tastiera e touch non sono stati provati. Questa è una lacuna di verifica, non un difetto dimostrato del layout.

## 14. Righe eliminate e regressioni

| Eliminazione | Perché | Effetto | Lettore danneggiato |
|---|---|---|---|
| `select('*')` pubblico su città, profili, sponsor, messaggi | Ridurre i campi esposti | Select esplicite | I consumatori trovati usano i campi ancora selezionati |
| `generation_logs` per i non amministratori | Storico AI | Resta per chi `readTdAdmin` riconosce, quindi anche `admin_limited` | Liste admin |
| Log di password, corpi e messaggi interni Auth | Non esporre segreti | Log generici | Nessuno |
| `upsert` del profilo | Non sovrascrivere stato, ruolo, xp | Fino alla revisione 12: `insert`. Dalla revisione 13: aggiornamento per id; `insert` solo se non c’è la riga, senza `referral_code` | Nessuno nel percorso attuale |
| `updateSetting` per le integrazioni | Evitare la scrittura generica dal browser | PUT amministrativo | Il pannello non lo chiama più |
| Redazione che lasciava `credentials` senza due campi | `api_key` restava | Ora l’oggetto intero esce solo dalle risposte pubbliche | I link affiliati no. Un lettore di `associate_tag` nella cache pubblica sì, e non ne è stato trovato uno |

`image_status` è letto da `cityReadService` e non è nella select pubblica. Non è stato confrontato con la view remota. Resta da verificare, non è un difetto certo.

## 15. Matrice dei rischi

### PA-SEC-001 — Lettura diretta della riga partner

- Severità: **BLOCCANTE** sul percorso diretto.
- Stato: parzialmente risolto in Express. **Confermato** sul catalogo nella revisione 3: RLS attiva, `SELECT` su `value` concesso all’anonimo, policy `USING (true)`. Il contenuto di `value` non è stato letto.
- Evidenza: sezione 24. La chiave anonima e il service role vedono lo stesso elenco di 43 nomi, incluso `partner_integrations`. `redactPartnerSecrets` non è sul percorso PostgREST. La vecchia lettura di `value` resta storica.
- Scenario: un visitatore chiede a Supabase la riga `partner_integrations` senza passare da Express.
- Conseguenza: se `api_key` venisse compilata, arriverebbe al browser. Nella lettura precedente era `null`.
- Dipendenze: policy remota, non il pannello.
- Test: i mock non lo dimostrano.
- Soluzione da valutare: policy che esclude quella riga da `anon`, `authenticated` e `admin_limited`.
- Autorizzazione: esplicita, perché è una migrazione.
- Accettazione: una lettura anonima della sola colonna `key` non restituisce la riga, senza stampare `value`.

### PA-SEC-002 — Scrittura diretta della riga da admin_limited

- Severità: **ALTA**.
- Stato: **confermato** sul catalogo. La scrittura usa `is_td_admin`, che include `admin_limited`. Non è stato eseguito un aggiornamento di prova.
- Evidenza: `global_settings_admin_write` e `is_td_admin`.
- Scenario: `admin_limited` aggiorna la riga con il proprio JWT.
- Conseguenza: aggira `requireOwner` e il merge che conserva i segreti vuoti.
- Soluzione: limitare la scrittura di quella riga a `admin_all` e al service role.
- Autorizzazione: migrazione.
- Accettazione: prova con il JWT reale di `admin_limited`, senza service role e senza stampare il valore.

### PA-SEC-003 — Cambio di ruolo

- Severità: **ALTA**.
- Stato: **confermato** per il proprio ruolo e per l’attivazione sponsor. L’aggiornamento diretto del ruolo di un altro utente non passa dalla policy viva «solo la propria riga». Nessun aggiornamento di prova.
- Evidenza: `userService.updateUser` scrive `role`; trigger `profiles_guard_role_change`; menu limitato a `user`.
- Scenario: richiesta diretta che imposta `admin_all`.
- Conseguenza: se RLS consente l’update, il trigger del repository non lo ferma.
- Dipendenze: policy di `profiles`, assente nel repository.
- Soluzione minima: il trigger accetta il cambio solo da `admin_all` e dal service role. La creazione ordinaria via Express resta.
- Autorizzazione: migrazione.
- Accettazione: `admin_limited` reale riceve il rifiuto; `admin_all` cambia un ruolo; la creazione di un utente ordinario continua.

### PA-SEC-004 — Salvataggi partner contemporanei

- Severità: **MEDIA**.
- Stato: confermato nel codice, non riprodotto con due client.
- Evidenza: commento e sequenza read-merge-update in `admin.routes.ts`.
- Conseguenza: l’ultimo salvataggio può cancellare la modifica dell’altro, pur conservando i segreti del valore che ha letto.
- Alternative: accettare il limite; oppure una funzione SQL atomica. La seconda richiede approvazione. Un lock in memoria del processo non sopravvive a più istanze.
- Accettazione: due PUT paralleli con campi diversi producono entrambi i campi, oppure il prodotto accetta esplicitamente l’ultima scrittura.

### PA-SEC-005 — Snapshot malformato della cache

- Severità: era **ALTA**.
- Stato: **risolto** nel codice attuale.
- Evidenza: `return null` al posto di `continue`; test simulato.
- Accettazione: già coperta dal test della cache. Non dipende dal database.

### PA-SEC-006 — Segreti nelle risposte Express

- Severità: era **BLOCCANTE** sul percorso Express.
- Stato: **risolto** per Express e per la cache che nasce dal bootstrap. Non risolve PA-SEC-001.
- Evidenza: `walkPublic` e `walkAdmin`; test con `guide-key-fixture`.
- Accettazione: le suite `partnerCredentials` e `adminPartnerRoutes` restano verdi. Non sostituiscono la prova PostgREST.

### PA-SEC-007 — Perdita di `api` al salvataggio

- Severità: era **ALTA**.
- Stato: **risolto** nel merge attuale, con test fittizio.
- Accettazione: un PUT che cambia solo l’etichetta conserva `base_url`, `auth_type` e `api_key`.

### PA-SEC-008 — `image_status` nella select città

- Severità: **DA VERIFICARE**.
- Stato: il mapper lo legge; la select pubblica non lo include; il tipo generato della view non è stato riconfrontato in questa sessione.

### PA-SEC-009 — `referral_code`

- Severità: **DA VERIFICARE**.
- Stato: il codice genera `nome` più un numero casuale. Le migrazioni locali non mostrano un `UNIQUE`. Il remoto non è stato letto. Il formato non va cambiato senza approvazione.

### PA-SEC-010 — Bundle di produzione

- Severità: **MEDIA** al momento del deploy.
- Stato: `app.js` non è stato ricostruito. `npm run build:server` lo sovrascriverebbe. Non è stato eseguito.

### PA-SEC-011 — Typecheck frontend

- Severità: **BASSA** per questo perimetro.
- Stato: exit 2 confermato. Vedi sezione 16. Non è causato dai file di questa attività, nei limiti del campione diagnostico.

### PA-SEC-012 — Contenuto di `variables` e `ui_config`

- Severità: **DA VERIFICARE**.
- Stato: le colonne sono nel contratto del mapper e, dalla sezione 24, anche nello schema API. L’anonimo riceve i nomi delle 78 righe di `system_messages`. I valori di `variables` e `ui_config` non sono stati letti. Non si dichiara né sicuro né vulnerabile.

## 16. Matrice dei test

Comandi eseguiti in questa audit o nella fase immediatamente precedente sullo stesso working tree. I test non sono stati modificati in questa fase di audit.

| Comando | Exit | Cosa dimostra | Cosa non dimostra |
|---|---|---|---|
| `node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 server/routes/adminPartnerRoutes.test.ts` | 0, 26 pass, nella fase precedente | Route Express, ruoli, merge, segreti assenti dalla risposta | JWT, RLS, trigger |
| `node --import tsx --test --test-concurrency=1 server/services/settingsService.cache.test.ts` | 0, 1 pass, nella fase precedente | Cache, righe malformate, snapshot vuoto, risposta tardiva, esclusione PostgREST della chiave partner | PostgREST reale |
| `node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 server/routes/bootstrapProfiles.test.ts` | 0, 1 pass | Filtro classifica sul mock locale | Semantica PostgREST di `null` |
| `node --import tsx --test --test-concurrency=1 server/services/refreshUsersCache.test.ts` | 0, 1 pass | Stesso filtro nel fallback, API spenta | Database |
| `node --import tsx --test --test-concurrency=1 server/domain/partnerCredentials.test.ts` | 0, 11 pass | Redazione, merge, link, valori fittizi | Riga remota |
| `npx tsc -p tsconfig.server.json --noEmit` | 0, nella fase precedente | Tipi server | Tipi app |
| `npx biome check` sui file allora modificati | 0 | Formato di quei file | Tutto il repository |
| `npx tsc -p tsconfig.app.json --noEmit --pretty false` | **2, in questa audit** | Il frontend non è pulito | Non attribuisce gli errori a questa attività |

Diagnostica del typecheck app, 2026-10-15. Exit 2. I 25 gruppi più numerosi sono `TS2322` e due `TS2540`, in file come `sponsorMessagesService.ts`, `CultureCornerModal.tsx`, `FunctionalAssetsSection.tsx`, `AnchoredPopover.tsx`. Nessun gruppo riguarda `settingsService.ts`, `PartnerIntegrationsPanel.tsx`, `partnerCredentials.ts`, `partnerAffiliate.ts` o `partnerIntegrationService.ts`. Il comando non ha modificato file. L’elenco è troncato ai 25 gruppi più frequenti: il totale può essere più alto, ma la causa non è questo perimetro.

Test mancanti, da scrivere solo dopo approvazione:

- Browser del pannello su tre viewport.
- Lettura anonima attuale della sola chiave `partner_integrations`, senza `value`.
- JWT reale di utente, `admin_limited` e `admin_all` su lettura e scrittura della riga.
- Cambio ruolo reale.
- Due PUT paralleli, se si decide di chiudere PA-SEC-004.

Build non eseguita: `npm run build` scrive `dist/`; `npm run build:server` scrive `app.js`. Vanno eseguite in un secondo momento, quando si decide di aggiornare gli artefatti.

## 17. Limiti

- Nella revisione 1 non c’erano query remote. La sezione 24 ne ha aggiunte solo di lettura: nomi delle chiavi, schema OpenAPI, conteggi. Nessun `value`, nessun testo di policy, nessun GRANT, nessun trigger.
- Nessun JWT reale.
- Nessun browser.
- Nessuna ispezione del contenuto di `variables`, `ui_config` o del JSON delle altre chiavi pubbliche.
- La policy di `profiles` non è nel repository.
- `AI_DELETED_CODE_REVIEW.md` non è una storia Git: il diff rispetto a `c880279` è la storia disponibile.
- I test admin sostituiscono `readTdAdmin`.

## 18. Decisioni da prendere

| ID | Decisione | Alternative | Conseguenza |
|---|---|---|---|
| D-01 | Chiudere la lettura diretta di `partner_integrations` | A. Policy che nega la riga ai non proprietari. B. Lasciare la policy e accettare che il segreto non sia protetto | A richiede migrazione. B lascia PA-SEC-001 aperto |
| D-02 | Chiudere la scrittura diretta per `admin_limited` | A. Policy distinta per quella riga. B. Accettare che ogni amministratore possa scriverla | A è coerente con `requireOwner`. B rende inutile il controllo Express |
| D-03 | Cambio di `profiles.role` | A. Trigger solo `admin_all` e service role. B. Lasciare `is_td_admin` | A è la regola di prodotto già dichiarata. B la contraddice se RLS permette l’update |
| D-04 | Salvataggi concorrenti | A. Accettare l’ultima scrittura. B. Funzione SQL atomica | A non richiede migrazione. B sì |
| D-05 | `associate_tag` nel bootstrap | A. Tenerlo fuori, com’è ora. B. Proiettarlo fuori da `credentials` se un consumatore pubblico lo richiede | Oggi non risulta un consumatore. B solo se ne compare uno |
| D-06 | Città e profili per `admin_limited` | Nessuna modifica finché non c’è un ambito territoriale | Restano com’è |
| D-07 | Ricostruire `app.js` e `dist/` | Quando si prepara il deploy | Prima il bundle non contiene questo codice |

## 19. Piano unitario di implementazione

Questo piano non è un’autorizzazione a modificare.

Ordine, se le decisioni A vengono approvate:

1. Nessun altro cambiamento applicativo è necessario per PA-SEC-005, PA-SEC-006 e PA-SEC-007: sono nel working tree. Vanno rieseguiti i test già elencati prima di un commit.
2. Migrazione, solo dopo D-01 e D-02: sostituire la lettura pubblica e la scrittura amministrativa di `partner_integrations` senza allargare o stringere le altre chiavi di `global_settings`, salvo decisione diversa. Motivazione: Express non è sul percorso PostgREST. Alternativa senza migrazione: nessuna che impedisca la richiesta diretta.
3. Migrazione, solo dopo D-03: aggiornare `profiles_guard_role_change`. Non cambiare `updateUser` da solo: il client può chiamare PostgREST senza quella funzione. Verificare prima, in sola lettura, la policy reale di `profiles`.
4. D-04 solo se si rifiuta l’ultima scrittura. Altrimenti il commento nel codice basta.
5. Verifica finale: test locali, lettura anonima senza stampare `value`, prova con tre JWT reali, poi build in un passaggio dedicato.
6. Browser del pannello dopo che l’API amministrativa è quella del working tree.

File che una futura implementazione toccherebbe solo se una decisione lo richiede:

- Migrazioni nuove per D-01, D-02, D-03. Non i file già modificati, se il comportamento applicativo resta quello attuale.
- `admin.routes.ts` solo se D-04 diventa una RPC chiamata dal PUT.
- Nessun ritorno a `select('*')`, `upsert` o `updateSetting`.

## 20. Criteri di accettazione

- I test elencati in sezione 16 sono verdi sul working tree che si intende consegnare.
- Una risposta Express pubblica non contiene `credentials`, `api_key`, `access_key` o `secret_key`.
- Un PUT che non invia `api` non cancella `base_url`, `auth_type` e il segreto.
- Un campo password vuoto non cancella il segreto corrispondente.
- `admin_limited` riceve 403 sulle route partner Express e non crea ruoli privilegiati.
- Dopo le migrazioni approvate, le prove remote descritte in PA-SEC-001, PA-SEC-002 e PA-SEC-003 passano senza stampare segreti.
- `npm run typecheck` può restare exit 2 solo se gli errori sono ancora quelli esterni a questo perimetro, elencati e non introdotti dalla modifica.

## 21. Rollback

Il lavoro è solo nel working tree. Rollback applicativo: scartare i file elencati in sezione 6 rispetto a `c880279`, sapendo che quel commit non ha queste protezioni. Non scartare altri file sporchi del repository che appartengono al lavoro sulle immagini.

Rollback di una futura migrazione: una migrazione inversa che ripristina le policy precedenti, solo con approvazione. Non c’è migrazione da annullare oggi.

Fino alla revisione 12, se un insert di profilo falliva, l’utente Auth restava. Dalla revisione 13 resta vero che l’utente Auth non viene cancellato; il percorso normale è l’aggiornamento per id, non l’insert.

## 22. Registro delle decisioni

| ID | Stato | Note |
|---|---|---|
| D-01 Lettura diretta | Da approvare come modifica | Catalogo letto. Vanno sostituite tutte e cinque le policy `USING (true)`, non una sola. Includere i tre prompt. |
| D-02 Scrittura `admin_limited` | Da approvare come modifica | La policy di scrittura viva usa `is_td_admin`. Va ristretta con `is_admin_all`, già presente, senza cambiare `is_td_admin`. |
| D-03 Trigger ruoli | Regola definita. Applicazione da approvare | Il trigger vivo non distingue i due ruoli. L’aggiornamento altrui diretto è già chiuso dalla policy «solo la propria riga». Dipendenza: l’attivazione sponsor. |
| D-04 Concorrenza | Approvata | L’ultimo salvataggio valido vince. Nessuna RPC e nessun controllo di conflitto. |
| D-05 Tag nel bootstrap | Da decidere | Proposta: lasciarlo fuori finché non c’è un consumatore |
| D-06 Città e profili | Approvata | Non restringere |
| D-07 Build | Da decidere | Non eseguita |
| D-08 Matrice | Superata dalla revisione 8 | Per utente, come nella revisione 7. Il collegamento dei tredici codici non è ancora sufficiente per il secondo file SQL. |
| D-09 Sponsor e `business` | Approvata | `admin_limited` continua ad attivare gli sponsor e ad assegnare `business`. |

## 23. Registro delle modifiche del documento

| Data | Revisione | Modifica |
|---|---|---|
| 2026-10-15 | 1 | Prima stesura. Codice confrontato con `c880279` e con il working tree. Typecheck app eseguito. Nessuna query remota in questa stesura. |
| 2026-10-15 | 2 | Sezione 24. Letture PostgREST senza `value` e senza scritture. Le frasi della revisione 1 che dicevano «remoto non riletto» restano come storia e sono segnate dove l’effetto di lettura le supera. |
| 2026-10-15 | 3 | Catalogo SQL letto con la CLI ufficiale, sole `SELECT`. Le frasi della revisione 2 che dicevano «catalogo non disponibile» restano come storia di quel momento. |
| 2026-10-15 | 4 | Matrice permessi, percorsi di ruolo e proposta di migrazione. Il punto 3 della revisione 3, che sostituiva tutto il controllo del trigger con `is_admin_all`, è superato: interromperebbe l’attivazione sponsor. |
| 2026-10-15 | 5 | Decisioni approvate registrate. Elenco policy ricontrollato. Raccomandazione: matrice informativa, separata dalla migrazione. |
| 2026-10-15 | 6 | La matrice informativa è superata dal requisito nuovo: deve essere operativa. Il modello è per utente, non per ruolo condiviso. |
| 2026-10-15 | 7 | Corretto il destinatario di `admin_limited`: tutti gli altri utenti, senza esclusione per ruolo. Piano di collegamento dei tredici codici. |
| 2026-10-15 | 8 | Rilette le operazioni e le policy dei codici. Pronto solo il file SQL di sicurezza. Il file degli override aspetta le decisioni sui codici. |
| 2026-10-16 | 9 | Rilette policy, grant, trigger e funzioni di `global_settings` e `profiles`. Il piano del file di sicurezza resta sufficiente. |
| 2026-10-16 | 10 | Preparato il file SQL di sicurezza, non applicato. Verifica statica. |
| 2026-10-16 | 11 | Controllo del file SQL. Catalogo riletto. Nessun difetto nel file. Non applicato. |
| 2026-10-16 | 12 | `global_settings.key` è NOT NULL. `service_role` ha `rolbypassrls`. File non modificato e non applicato. |
| 2026-10-16 16:55 | 13 | Allineato il documento al codice successivo alle 13:14. Nessun file di codice modificato in questa revisione. La migration resta non applicata. |
| 2026-10-16 17:32 | 14 | Stato dopo l’applicazione verificata di `20261016100000`. Audit definitiva di matrice, codici, route e piano unico. Nessun file applicativo modificato. |
| 2026-10-16 17:46 | 15 | Requisito C approvato. I predefiniti dei quattro ruoli si salvano, e un override individuale prevale. Sostituisce l’allowlist di un solo codice e i predefiniti solo in memoria della revisione 14. |
| 2026-10-16 17:51 | 16 | Catalogo in sola lettura delle policy di foto, design, suggerimenti, recensioni, itinerari e richieste sponsor. Il file SQL non è stato creato. L’esito è pronto per lo sviluppo, con l’elenco delle policy da sostituire insieme. |

## Controllo di completezza

1. Percorsi di lettura e scrittura partner: Express pubblico, Express admin, cache, PostgREST diretto, `saveSetting` e `aiAdminService` sono stati cercati. Edge Functions di questo repository non risultano sul percorso.
2. Vie di modifica del ruolo: creazione Express, menu, `updateUser`, trigger vivo, policy di aggiornamento della propria riga, funzione sponsor. Dettaglio nella revisione 3 della sezione 24.
3. Express e database sono distinti in sezione 10 e 11.
4. Consumatori pubblici trovati: valigia, hook partner, suggerimenti categoria, composizione pannello valigia. `getPartnerIntegrations()` non ha chiamanti.
5. Righe eliminate confrontate con il diff rispetto a `HEAD` e con `AI_DELETED_CODE_REVIEW.md` come review corrente, non come storia.
6. Typecheck: exit 2, causa esterna a questo perimetro nel campione dei 25 gruppi.
7. Mock, typecheck locale e assenza di browser restano distinti. La revisione 2 è PostgREST. La revisione 3 è il catalogo SQL. Nessuna delle due è una prova con JWT di utente.
8. Le ipotesi restano ipotesi.
9. Il piano comprende codice già presente, tre decisioni di migrazione e la build. Manca la policy reale di `profiles` prima di scrivere il trigger.
10. La sezione 24 ha chiuso l’effetto della lettura anonima delle chiavi. Restano il testo delle policy, i GRANT, i trigger, i JWT reali, il contenuto di `variables` e `ui_config`, e la view città per `image_status`.
11. Questo documento basta per riprendere il contesto senza ricostruire i flussi.
12. D-04 resta da scegliere. D-01, D-02 e D-03 hanno il catalogo nella revisione 3: la migrazione si può scrivere solo dopo l’approvazione, non prima. L’implementazione applicativa già nel working tree non richiede nuove dipendenze di codice.

## 24. Audit integrativa Supabase — verifica read-only e decisioni tecniche

### Data, metodo, oggetti

| Campo | Valore |
|---|---|
| Data | 2026-10-15, sessione successiva alla revisione 1 |
| Accesso | PostgREST del progetto indicato da `VITE_SUPABASE_URL`. Chiave pubblicabile dell’app per le letture anonime. Chiave segreta già configurata solo per lo schema OpenAPI, per l’elenco dei nomi e per il conteggio dei profili. |
| Scritture | Nessuna. Nessun PATCH, POST di dati, UPSERT o prova di rifiuto. |
| `value` | Non selezionata, né per `partner_integrations` né per le altre chiavi. |
| Catalogo SQL | Nella revisione 2 non era disponibile. Nella revisione 3 è stato letto. Vedi più sotto. |

Oggetti esaminati sull’API: `global_settings`, `profiles`, `system_messages`, elenco dei percorsi RPC. Non sono stati letti i corpi di `is_td_admin`, `is_service_role` e `profiles_guard_role_change`.

### Query di sola lettura eseguite

1. `GET /rest/v1/global_settings?select=key` con la chiave pubblicabile. HTTP 200. `Content-Range: 0-42/*`. Il corpo conteneva solo nomi di chiave: 43.
2. La stessa richiesta con la chiave segreta. HTTP 200. Stessi 43 nomi. Nessuna chiave presente solo per uno dei due ruoli.
3. `GET /rest/v1/global_settings?select=key&key=eq.partner_integrations` con la chiave pubblicabile. HTTP 200. L’unica riga restituita aveva nome `partner_integrations`.
4. `GET /rest/v1/` con Accept OpenAPI e chiave pubblicabile. HTTP 401, messaggio che chiede una chiave segreta. Nessuno schema.
5. Lo stesso OpenAPI con la chiave segreta. HTTP 200. Schema sotto. 150 percorsi `/rpc/`. Nessun percorso `pg_` o `information_schema`.
6. `GET /rest/v1/pg_policies?select=policyname&limit=1` con la chiave pubblicabile. HTTP 404, `PGRST205`.
7. `HEAD /rest/v1/profiles?select=id&limit=1` con conteggio esatto e chiave pubblicabile. HTTP 200. `Content-Range: */0`. Nessun identificativo stampato.
8. Lo stesso HEAD con la chiave segreta. HTTP 206. `Content-Range: 0-0/5`. Il service role vede 5 profili. L’anonimo non ne vede nessuno. Non è stata letta alcuna colonna di profilo.
9. `GET /rest/v1/system_messages?select=key` con la chiave pubblicabile. HTTP 200. `Content-Range: 0-77/*`. 78 nomi. `variables` e `ui_config` non sono stati selezionati.

La lettura storica di `value` resta storica. Non è stata usata come conferma delle policy di oggi.

### Schema visto dall’API

`global_settings`: `key` testo, `value` jsonb, `updated_at` testo. Il tipo generato del repository coincide.

`profiles`: tra le altre, `role` testo, `status` testo, `is_test_account` booleano, `email`, `referral_code`, `referred_by`. Lo schema non dice chi può leggerle.

`system_messages`: `variables` array, `ui_config` jsonb, più i campi di testo del messaggio. Il tipo generato coincide. `variables` nel codice è un elenco di nomi di segnaposto. `ui_config` è letto da `jsonToUiConfig` come etichette e posizioni, non come credenziale.

RPC il cui percorso contiene ruolo o impostazioni: `/rpc/is_td_admin`, `/rpc/is_service_role`, `/rpc/append_sponsor_partner_log`. Le funzioni ci sono nell’API. Il loro SQL non è stato letto. Non sono state chiamate.

### Effetto osservato su `global_settings`

L’anonimo riceve ogni nome che riceve il service role. Quindi oggi nessuna riga è nascosta all’anonimo. Questo effetto è compatibile con due stati diversi, e da qui non si distinguono:

- RLS attiva e una policy permissiva `SELECT` con `USING (true)` per `anon`, come nella migrazione `20260530120000_security_governance_hardening_phase1.sql`;
- RLS spenta e un `GRANT SELECT` verso `anon`.

In entrambi i casi la riga `partner_integrations` è raggiungibile senza passare da Express. La colonna `value` è nello schema esposto alla chiave segreta. Non è stato rifatto un `select=value`, quindi non si conferma di nuovo il contenuto. Si conferma che il nome della riga non è separato dalle altre impostazioni.

Non si può dire se le policy sono permissive o restrittive, né se si combinano, perché le espressioni non sono state lette. L’effetto combinato sulla lettura è comunque uno solo: tutte le righe escono.

La scrittura non è stata provata. La migrazione locale dà `ALL` agli `authenticated` se `is_td_admin` o service role, e `is_td_admin` è vero sia per `admin_all` sia per `admin_limited`. Questo resta evidenza di repository. Non è la policy viva.

### Nomi presenti e allowlist

L’anonimo vede anche chiavi che `PUBLIC_SETTING_KEYS` e il client non trattano come pubbliche:

`affiliate_config`, `anon_flash_budget_eur`, `anon_guest_budget_ratio`, `anon_pro_budget_eur`, `economics_churn_rate_estimate`, `economics_monthly_budget_cap`, `economics_recovery_rate_estimate`, `economics_target_margin_percent`, `marketing_price_history`, `marketing_promo_types`, `poi_reliability_legend`, `prompt_city_audit`, `prompt_people_suggest`, `prompt_system_header`, `social_preview_config`.

`social_preview_config` è una lettura voluta della pagina social: titolo, descrizione e immagine. Non è un segreto per il solo fatto di essere fuori dal bootstrap.

I tre `prompt_*` sono esclusi di proposito dal bootstrap e dalle scritture generiche. Il nome della riga è visibile. Il testo del prompt non è stato letto: il rischio sul contenuto è concreto come percorso, non come valore osservato.

Le chiavi `economics_*`, `anon_*`, `marketing_*` e `affiliate_config` hanno nomi da configurazione di prodotto. Non le classifico come segreti. Il valore non è stato letto.

Chiavi dell’allowlist pubblica senza una riga in questo elenco: `ai_box`, `design_system_snapshot`, `famous_person_category_placeholders`, `famous_person_general_placeholder`, `hero_image`, `service`. L’assenza della riga non è un difetto.

### Separare solo `partner_integrations`

L’effetto attuale non separa quella riga dalle altre. Una policy `USING (true)` non può proteggerla da sola. Il meccanismo che la protegge senza chiudere le altre chiavi pubbliche è una condizione sulla colonna `key`:

- lettura per `anon` e `authenticated`: `key` diverso da `partner_integrations`;
- scrittura per `admin_limited`: la stessa esclusione;
- scrittura e lettura della riga partner: `admin_all`;
- il service role continua a bypassare RLS, ed è il percorso di Express, dove la redazione c’è già.

`is_td_admin` non basta, perché oggi unisce i due ruoli amministrativi. Serve una condizione che guardi `profiles.role = 'admin_all'`, oppure una funzione nuova usata solo da queste policy. Non va cambiato `is_td_admin` per questo scopo: è usata da città, sponsor, immagini e altre funzioni che `admin_limited` deve conservare.

I prompt non vanno infilati nella stessa modifica per supposizione. Vanno elencati come scelta separata, dopo aver deciso se il loro testo è riservato. I valori non sono stati letti.

Non esiste un’alternativa senza toccare policy o privilegi: Express non è sul percorso della richiesta diretta. Questa frase è della revisione 2. Il catalogo è stato letto nella revisione 3: un `DROP` limitato al nome della migrazione lascerebbe attive le altre quattro policy.

### `profiles` e cambio di ruolo

Effetto osservato: 5 profili visibili al service role, zero all’anonimo. Qualcosa impedisce la lettura anonima. Non si sa se è RLS senza policy per `anon`, un `GRANT` mancante, o entrambi.

Non verificato:

- policy `SELECT`, `INSERT`, `UPDATE`, `DELETE` su `profiles`;
- se un utente autenticato o `admin_limited` può arrivare all’`UPDATE`;
- esistenza del trigger `trg_profiles_guard_role_change`;
- corpo attuale di `profiles_guard_role_change` e di `is_td_admin`;
- se il trigger distingue `admin_all` da `admin_limited`.

Nel repository il trigger lascia passare ogni `is_td_admin`, quindi anche `admin_limited`. Se quella funzione è ancora quella viva e se una policy di `UPDATE` lascia arrivare il client al trigger, `admin_limited` può cambiare `profiles.role` con una richiesta diretta. `updateUser` in `src/services/userService.ts` scrive `role` dal browser. Il menu gli offre solo `user`. Sono due livelli diversi: la UI non è l’autorizzazione.

Il controllo che dovrebbe impedirlo è un trigger che accetta il cambio di `role` solo da `admin_all` e dal service role, più una policy di `UPDATE` che non sia più larga del trigger. Quel controllo non è stato letto sul database attuale. Il punto resta non verificato. Non è stato fatto alcun aggiornamento di prova.

Altri percorsi nel repository, non confermati in remoto:

- `POST /api/admin/create-user` assegna il ruolo in inserimento e già limita `admin_limited` a `user`;
- `activate_sponsor_from_request` imposta `role = 'business'` e nel repository accetta `is_td_admin`. Non assegna `admin_all`. È un’assegnazione di sistema legata allo sponsor, non il menu utenti.

La regola di prodotto è già decisa: il cambio del ruolo altrui spetta a `admin_all` e al service role. Per applicarla servono, prima di scrivere SQL, le query di catalogo elencate più sotto. Poi la modifica è sul trigger, non su `is_td_admin` e non sulle route di città e profili.

### Matrice aggiornata

Livelli: UI, Express, privilegio SQL e policy RLS non sono la stessa cosa. Il service role di Express aggira RLS. I privilegi del service role oltre il conteggio e lo schema non sono stati elencati da `GRANT`.

| Ruolo | Operazione | Atteso | Policy e privilegi effettivi | Protezione applicativa | Evidenza | Stato |
|---|---|---|---|---|---|---|
| anonimo | Leggere le altre impostazioni | Sì per l’allowlist pubblica | Vede tutti i 43 nomi, anche fuori allowlist | Express reda solo `partner_integrations` nel bootstrap | `select=key`, 2026-10-15 | Effetto letto. Testo policy no |
| anonimo | Leggere `partner_integrations` | No | Il nome della riga è nel risultato | Express e cache redatti. PostgREST no | Stessa lettura | Percorso confermato. `value` non riletto |
| anonimo | Scrivere `partner_integrations` | No | Non provato | `saveSetting` rifiuta quella chiave | Nessuna scrittura | Non verificato |
| anonimo | Leggere `profiles` | No per email e ruoli | Zero righe su cinque esistenti | La classifica Express non passa da questa select | HEAD, `*/0` | Effetto letto. Meccanismo no |
| anonimo | Cambiare `profiles.role` | No | Non provato | Il browser non offre il comando | Nessuna scrittura | Non verificato |
| utente ordinario | Leggere o scrivere la riga partner | Lettura no, scrittura no | Nessun JWT di utente | Come l’anonimo sul client diretto | Manca il JWT | Non verificato |
| utente ordinario | Cambiare un ruolo altrui | No | Non letto | `updateUser` invia `role` se chiamato | Codice | Non verificato sul database |
| `admin_limited` | Leggere impostazioni pubbliche via Express | Sì | Non separato in questa prova | Bootstrap redato | Codice | Codice |
| `admin_limited` | Leggere o scrivere la riga partner via Express | No | Non provato con JWT | `requireOwner` prima della lettura | Test mock | Simulato |
| `admin_limited` | Leggere o scrivere la riga via PostgREST | No | Non letto. Nel repository `is_td_admin` lo include | Il client può ignorare Express | Manca JWT e catalogo | Non verificato |
| `admin_limited` | Leggere profili admin e modificare città | Sì, finché non c’è un ambito territoriale | Non letto | Route senza `requireOwner` | Codice | Codice. Database no |
| `admin_limited` | Cambiare `profiles.role` | No | Trigger e policy di UPDATE non letti | Il menu offre solo `user`. `updateUser` scrive `role` | Codice e migrazione | Non verificato sul database |
| `admin_limited` | Creare un utente ordinario | Sì | Non letto | Express: solo ruolo `user` | Test mock | Simulato |
| `admin_all` | Partner via Express | Sì, senza restituire i segreti al browser | Service role, fuori RLS | `requireOwner`, merge, redazione admin | Codice e test mock | Simulato. Database non provato con JWT |
| `admin_all` | Cambiare un ruolo | Sì | Non letto | UI ed `updateUser` | Codice | Non verificato sul database |
| service role | Leggere nomi e schema, contare profili | Uso del server | Ha visto gli stessi 43 nomi e 5 profili | È il client di Express | Questa sezione | Letto per questi usi. I `GRANT` non sono stati elencati |

### PA-SEC-004 — scritture contemporanee

Il `PUT` legge `value`, chiama `mergePartnerSecrets` e poi aggiorna. Non usa `updated_at`. Due salvataggi possono coprirsi. La colonna `updated_at` esiste nello schema.

| Alternativa | Problema risolto | Rischi residui | File | Database | Più istanze | Manutenzione | Accettazione |
|---|---|---|---|---|---|---|---|
| A. Ultima scrittura, documentata | Nessuno nuovo. Il limite resta esplicito | L’ultimo pannello vince. I segreti del valore che ha letto restano, se il merge è quello attuale | Commento già in `admin.routes.ts` | Nessuno | Sì, ed è proprio il caso in cui si perdono campi | Bassa | Il prodotto accetta che due salvataggi insieme tengano solo l’ultimo |
| B. Merge atomico in una funzione SQL | La perdita tra lettura e scrittura | Funzione da approvare, da provare e da non aggirare con un update diretto | `admin.routes.ts` e una migrazione | Funzione nuova | Sì, se tutti passano dalla funzione. L’update diretto no | Alta per un pannello di un proprietario | Due PUT paralleli con campi diversi conservano entrambi |
| C. Conflitto su `updated_at` già presente | Il secondo salvataggio fallisce invece di coprire il primo | L’utente deve ricaricare. Non unisce i campi da solo | `admin.routes.ts` e il pannello, per mostrare il conflitto | Nessun oggetto nuovo. Si filtra sull’`updated_at` letto | Sì | Media | Il secondo PUT riceve un conflitto e non cambia la riga |

Consiglio la A. Il pannello è del proprietario, un solo attore normale, e una funzione SQL sarebbe complessità non giustificata. Se l’ultima scrittura non è accettabile, la C usa una colonna già presente e vale anche con più istanze. La B non è necessaria per questo pannello.

### Decisioni

Decisioni di prodotto già definite, non riaperte:

- `admin_all` conserva le funzioni di proprietario.
- `admin_limited` conserva città, profili amministrativi e le altre funzioni ordinarie già in uso.
- `admin_limited` non cambia i ruoli altrui e non legge né scrive i segreti partner.
- I segreti non escono dalle risposte Express. Il merge conserva `api` e i segreti non reinviati.
- Nessuna cancellazione dell’utente Auth se l’inserimento del profilo fallisce.

Decisioni tecniche motivate dall’effetto letto:

- Proteggere la riga partner con una condizione su `key`, senza modificare `is_td_admin`.
- Non scrivere la migrazione finché le policy vive, i `GRANT` e i trigger non sono stati letti.
- Il cambio di ruolo, quando si potrà scrivere il trigger, distingue `admin_all` e il service role. Non si restringono le altre funzioni.

Ancora da approvare dal proprietario:

- D-04: accettare l’ultima scrittura, come consigliato, oppure il conflitto su `updated_at`.
- Se, in un intervento successivo e separato, anche `prompt_city_audit`, `prompt_people_suggest` e `prompt_system_header` devono uscire dalla lettura anonima. I testi non sono stati letti.

Verifiche bloccanti prima di qualsiasi SQL:

Eseguire in sola lettura, da una connessione Postgres autorizzata, e senza stampare `value` né dati personali:

```sql
SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('global_settings', 'profiles');
```

```sql
SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('global_settings', 'profiles');
```

```sql
SELECT table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN ('global_settings', 'profiles')
  AND grantee IN ('anon', 'authenticated', 'service_role');
```

```sql
SELECT tgname, pg_get_triggerdef(t.oid)
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname = 'profiles'
  AND NOT t.tgisinternal;
```

```sql
SELECT p.proname, pg_get_functiondef(p.oid)
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('is_td_admin', 'is_service_role', 'profiles_guard_role_change');
```

Risultato atteso della revisione 2, poi osservato nella revisione 3. I risultati sono sotto, non in questa frase.

### Test futuri, non eseguiti

| Prova | Scopo | Condizioni | Ambiente | Atteso |
|---|---|---|---|---|
| Lettura anonima di sola `key` per `partner_integrations` | Vedere se la riga è sparita | Dopo la policy approvata. Mai `value` | Supabase reale | Nessuna riga |
| Stessa lettura per `hero_image` o un’altra chiave pubblica presente | Non chiudere le impostazioni legittime | Dopo la stessa policy | Supabase reale | La riga c’è |
| Lettura e scrittura con JWT di `admin_limited` e di `admin_all` | Separare i due ruoli sulla sola riga partner | Identità già esistenti. Nessuna credenziale nuova | Supabase reale, senza service role | Il limitato non legge né scrive quella riga. Il proprietario sì |
| Cambio ruolo con gli stessi JWT | Verificare il trigger | Un profilo di prova già esistente, oppure solo dopo un piano che non lasci ruoli modificati | Supabase reale | Il limitato è rifiutato. Il proprietario cambia il ruolo |
| Due PUT paralleli | Solo se non si sceglie la A | Working tree attuale | Locale, valori fittizi | Se A: vince l’ultimo. Se C: il secondo è un conflitto |
| Browser del pannello | Errori, doppio invio, tre larghezze | Dev server già in uso, senza ricostruire `app.js` | Browser | Salvataggio, errore, nessun segreto visibile |
| Test locali, typecheck server, typecheck app | Non rompere il perimetro | Come in sezione 16 | Locale | Server 0. App può restare exit 2 fuori perimetro |
| Build | Allineare `app.js` e `dist/` | Solo quando si prepara il deploy | Ambiente isolato | Artefatti aggiornati |

### Risposte del controllo finale — revisione 2, superate dalla revisione 3

Queste risposte descrivono il momento in cui il catalogo non era ancora stato letto. Non sono più lo stato del documento.

1. Le policy remote di `global_settings` non sono state lette. È stato letto l’effetto della `SELECT` anonima: tutte le righe.
2. I privilegi SQL e le espressioni combinate non sono stati ricostruiti. L’effetto di lettura sì.
3. Le policy remote di `profiles` non sono state lette. L’anonimo vede zero righe e il service role ne conta cinque.
4. Il trigger e la sua funzione non sono stati verificati.
5. No. `partner_integrations` non è distinguibile, nell’effetto attuale, dalle altre chiavi.
6. Sì, come nomi. I tre prompt sono il caso da decidere. Gli altri nomi fuori allowlist non sono stati dichiarati segreti.
7. Il modo è un trigger sul cambio di `role` riservato a `admin_all` e al service role, senza toccare `is_td_admin`. Non è dimostrato che il trigger vivo sia ancora quello del repository, né che la policy di `UPDATE` faccia arrivare il client fino al trigger.
8. Sì. La scelta resta al proprietario. Il consiglio è l’ultima scrittura.
9. No. Manca il catalogo SQL prima di scrivere un’unica migrazione coerente. Il comportamento Express già presente nel working tree non dipende da quel catalogo.

### Registro

| ID | Stato dopo questa sezione | Nota |
|---|---|---|
| D-01 | Applicazione da approvare | Superato dalla revisione 3: il testo delle policy è noto. Non è ancora scritto un file di migrazione. |
| D-02 | Applicazione da approvare | Superato dalla revisione 3. |
| D-03 | Applicazione da approvare | Il catalogo è stato letto. La regola di prodotto non cambia. |
| D-04 | Da decidere | Consiglio: A |
| Prompt | Raccomandati nella stessa modifica di D-01 | Non più un intervento successivo. I testi non sono stati letti. |

Nessun file applicativo, test, migrazione o dato remoto è stato modificato in questa revisione.

### Revisione 3 — catalogo SQL, 2026-10-15

#### Accesso

Non c’è `DATABASE_URL` nel processo né un file di collegamento dentro `supabase/.temp`. La CLI ufficiale del progetto, versione 2.118.0, risultava già autenticata: `projects list` ha mostrato un solo progetto collegato, stato attivo, Postgres 17. Il comando usato è `supabase db query --linked`, che interroga il database del progetto collegato attraverso l’API di gestione. Sono state inviate solo istruzioni `SELECT`. Nessuna stringa di connessione è riportata qui. Il file SQL temporaneo è stato cancellato dopo ogni lettura.

Le query manuali della revisione 2 non servono più: sono state eseguite, con lo stesso limite, da questo accesso.

#### Provenienza delle letture PostgREST della revisione 2

Quelle osservazioni non sono il catalogo e non sono un JWT di utente.

- L’elenco di 43 nomi, incluso `partner_integrations`, è una `GET` con `select=key` usando la chiave pubblicabile già presente in `.env` sotto il nome `VITE_SUPABASE_ANON_KEY`. Non è una chiave anonima JWT legacy e non è la chiave segreta. Il corpo conteneva solo nomi.
- Lo schema OpenAPI, il confronto dei 43 nomi e il conteggio di 5 profili sono stati ottenuti nella stessa sessione con la chiave segreta del server, nome `SUPABASE_SERVICE_ROLE_KEY`, ancora senza `select=value` e senza stampare identificativi. Il service role ha `rolbypassrls = true`: quel confronto dice che l’anonimo vede tutte le righe che esistono, non che il service role sia soggetto alle policy.
- La richiesta OpenAPI con la chiave pubblicabile aveva risposto 401. Per questo lo schema non era una prova dei privilegi dell’anonimo. I privilegi di colonna sono quelli del catalogo, sotto.

#### `global_settings`

| Fatto | Remoto | Migrazioni locali |
|---|---|---|
| RLS | Attiva | Attivata nella migrazione del 30 maggio 2026 |
| FORCE RLS | Spenta | Non impostata |
| Lettura | Cinque policy permissive, tutte `USING (true)` | Solo `global_settings_public_read` |
| Scrittura | Una policy, `global_settings_admin_write`, `ALL` per `authenticated`, `USING` e `WITH CHECK` uguali a `is_td_admin(auth.uid()) OR is_service_role()` | Stessa policy |
| Policy restrittive | Nessuna | Nessuna |
| Viste sulla tabella | Nessuna | Non cercate come sostituto |

Nomi di lettura, tutti permissivi: `allow_public_read_global_settings` solo `anon`; `allow_authenticated_read_global_settings` solo `authenticated`; `global_settings_public_read`, `global_settings_read_policy` e `public_read_global_settings` per `anon` e `authenticated`. Gli ultimi quattro nomi non compaiono nel repository. Le policy permissive si sommano: finché una resta `USING (true)`, la riga `partner_integrations` resta leggibile. Una policy nuova, aggiunta accanto, non chiude nulla.

Privilegi di tabella per `anon`, `authenticated` e `service_role`: `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`. Non ci sono appartenenze di questi ruoli ad altri ruoli.

Privilegi di colonna, letti da `information_schema.column_privileges` e non dedotti dallo schema API:

| Colonna | anon | authenticated | service_role |
|---|---|---|---|
| `key` | `SELECT`, `INSERT`, `UPDATE`, `REFERENCES` | gli stessi | gli stessi |
| `value` | `SELECT`, `INSERT`, `UPDATE`, `REFERENCES` | gli stessi | gli stessi |
| `updated_at` | `SELECT`, `INSERT`, `UPDATE`, `REFERENCES` | gli stessi | gli stessi |

Non esiste un privilegio di colonna che nasconda `value`. L’anonimo può quindi leggere `value` quanto `key`. Il contenuto non è stato selezionato. Il `GRANT` da solo non basta per scrivere: per `anon` non c’è una policy di `INSERT`, `UPDATE` o `DELETE`. Questa è una lettura delle policy, non una prova di scrittura. Per `authenticated`, la scrittura passa solo se `is_td_admin` o service role. `is_td_admin` è vera per `admin_all` e per `admin_limited`. Quindi `admin_limited` è autorizzato dalla policy a scrivere ogni riga, compresa `partner_integrations`.

`service_role` aggira RLS. È il percorso di Express, non del browser.

Togliere il `SELECT` sulla colonna `value` all’anonimo chiuderebbe anche le impostazioni pubbliche, perché stanno nella stessa colonna. La separazione giusta è sulla riga, tramite `key`.

#### Prompt

`prompt_city_audit` e `prompt_people_suggest` non sono in `PUBLIC_SETTING_KEYS`. `getSetting` restituisce `null`. `saveSetting` rifiuta il percorso generico. I generatori in `src/data/ai/prompts.ts` leggono solo la cache e, se il testo manca, usano una frase fissa. Al momento di questa revisione, `prompt_system_header` non aveva nessun riferimento nel codice. Superato dalla revisione 13: la chiave è in `SETTINGS_KEYS` e nel blocco di lettura e scrittura generica. Non sono dati pubblici. Vanno nella stessa regola di `partner_integrations`, così non serve una seconda migrazione sulla stessa tabella. I testi remoti non sono stati letti.

Le altre chiavi fuori allowlist restano nomi di configurazione. Non sono segreti per il solo nome. `social_preview_config` è una lettura voluta della pagina social.

I 43 nomi della revisione 2 dimostrano la visibilità della riga, non il contenuto di `value`. Il privilegio `SELECT` su `value` è un fatto di catalogo distinto.

#### `profiles` e ruoli

RLS attiva, FORCE RLS spenta. Nessuna policy di `profiles` è nel repository. Sul database ci sono quattro policy, tutte permissive, tutte per `authenticated`:

- `Allow read profiles`: `SELECT`, `USING (true)`.
- `profiles_select_own`: `SELECT`, `USING (auth.uid() = id)`.
- `profiles_insert_own`: `INSERT`, `WITH CHECK (auth.uid() = id)`.
- `profiles_update_own`: `UPDATE`, `USING` e `WITH CHECK` uguali a `auth.uid() = id`.

Non c’è una policy per `anon`. Il `GRANT SELECT` c’è lo stesso. L’effetto, già visto con zero righe anonime su cinque, è coerente: senza policy la RLS blocca l’anonimo. Ogni utente autenticato può invece leggere tutte le righe, perché `USING (true)` si somma alla lettura della propria. Questo fatto non entra nella modifica dei partner e non va usato per togliere a `admin_limited` le funzioni ordinarie. Resta distinto.

La colonna `role` ha `SELECT`, `INSERT`, `UPDATE` e `REFERENCES` per `anon`, `authenticated` e `service_role`. Senza una policy di aggiornamento adatta, il privilegio non basta.

Trigger su `profiles`, nessun trigger su `global_settings`:

- `tr_generate_referral_code`, prima dell’inserimento.
- `trg_profiles_guard_role_change`, prima dell’aggiornamento di `role`, funzione `profiles_guard_role_change`.

Il corpo vivo del trigger è quello della migrazione: il cambio passa se `is_service_role()` oppure `is_td_admin(auth.uid())`. Non distingue `admin_all` da `admin_limited`. `is_td_admin` è `SECURITY DEFINER` e accetta i due ruoli. `is_service_role` legge il claim `role` del JWT. `profiles_guard_referred_by`, presente in una migrazione successiva, non è sul database.

`is_admin_all` esiste già, è `SECURITY DEFINER` e accetta solo `role = 'admin_all'`. È eseguibile da `anon`, `authenticated` e `service_role`. Non va confusa con `is_td_admin`, che deve restare com’è per città, sponsor e le altre funzioni ordinarie.

Effetto sul cambio ruolo, dedotto dalle policy e dal trigger, senza alcun `UPDATE` di prova:

- Il ruolo di un altro utente, via PostgREST, non raggiunge il trigger. L’unica policy di `UPDATE` è la propria riga.
- Il proprio ruolo raggiunge il trigger. Un utente ordinario viene rifiutato. `admin_limited` passa, perché è `is_td_admin`, e può quindi assegnarsi `admin_all`.
- `activate_sponsor_from_request` è l’unica funzione pubblica il cui sorgente aggiorna `profiles` e assegna `role`. È `SECURITY DEFINER`, eseguibile da `authenticated`, usa `is_td_admin` e contiene il letterale `business`, non `admin_all`. Aggira la policy «solo la propria riga» e il trigger la lascia passare. È il percorso con cui `admin_limited` cambia il ruolo di un altro profilo, limitato a `business`.

Se il trigger passerà a `is_admin_all` oppure service role, questa funzione fallirà quando la chiama `admin_limited`. È una dipendenza della stessa modifica, non un motivo per lasciare il trigger com’è. Le route di città e di profili amministrativi non vanno ristrette.

#### Soluzione, ancora non scritta

Una sola migrazione futura, dopo approvazione, non un file scritto adesso:

1. Sostituire le cinque policy di lettura con una policy per `anon` e `authenticated` la cui condizione esclude `partner_integrations`, `prompt_city_audit`, `prompt_people_suggest` e `prompt_system_header`. Non aggiungere una sesta policy accanto alle cinque.
2. Sostituire `global_settings_admin_write` in modo che `admin_limited` continui a scrivere le altre chiavi e che le quattro chiavi riservate accettino solo `is_admin_all` o `is_service_role`. Non modificare `is_td_admin`.
3. Nel trigger, sostituire `is_td_admin(auth.uid())` con `is_admin_all(auth.uid())`. Non aggiungere una policy che lasci agli amministratori l’aggiornamento di ogni profilo.
4. Nella stessa modifica, decidere il punto in cui `activate_sponsor_from_request` assegna `business`: o resta solo per `admin_all`, o l’attivazione dell’amministratore limitato non cambia il ruolo. Altrimenti l’attivazione sponsor di `admin_limited` si rompe.

Criteri perché la si possa dire applicata, tutti senza stampare `value` e senza un aggiornamento lasciato sul database:

- Nel catalogo non resta una policy di `SELECT` su `global_settings` con `USING (true)` per `anon` o `authenticated`.
- Resta una policy che continua a leggere le altre chiavi.
- La policy di scrittura non usa solo `is_td_admin` per le chiavi riservate.
- Il trigger nomina `is_admin_all` e non `is_td_admin`.
- `is_td_admin` resta la funzione dei due ruoli.
- Le policy di città e di lettura profili amministrativi via Express non cambiano.

#### Decisioni rimaste al proprietario

- Approvare l’applicazione della modifica descritta, compresi i tre prompt e la dipendenza dello sponsor.
- D-04: il consiglio resta accettare l’ultima scrittura.
- D-07: la build, solo al momento del deploy.

Non ci sono altre lacune di catalogo su queste due tabelle che impediscano di scrivere quella migrazione. Restano fuori da questa conclusione i JWT reali, il browser e il contenuto dei prompt. Non bloccano la forma della modifica. Nessuna migrazione è stata scritta e nessun dato è stato modificato.

## 25. Revisione 4 — matrice permessi, ruoli e proposta di migrazione

Data: 2026-10-15. Nessun file applicativo è stato modificato. Nessuna scrittura su Supabase. I valori di `global_settings.value` e i testi dei prompt non sono stati letti.

La revisione 3 resta valida sul catalogo. I punti 3 e 4 della sua bozza di migrazione sono superati da questa revisione: sostituire ogni controllo del trigger con `is_admin_all` farebbe fallire `activate_sponsor_from_request` quando la chiama `admin_limited`.

### Verdetto

**AUDIT SUFFICIENTE PER AUTORIZZARE LA PROPOSTA DI IMPLEMENTAZIONE.**

Il perimetro e l’ordine sono definiti. Non manca un oggetto di catalogo per scrivere la migrazione. Restano decisioni di approvazione, non verifiche bloccanti. La migrazione non è stata scritta.

### 1. Matrice permessi: modello reale

Il pannello è `UserManagementView`. Il tab «Matrice Permessi» monta `AdminRoleManager`. I ruoli mostrati sono `admin_all`, `admin_limited`, `business` e `user`. I codici sono una lista fissa in `AdminRoleManager` e le descrizioni stanno in `src/data/system/permissions.ts`.

Il salvataggio non esiste. `updateRolePermission` in `src/services/userService.ts` modifica solo la variabile di modulo `ROLE_PERMISSIONS`. Non chiama Supabase, Express o una RPC. Al ricaricamento della pagina torna l’elenco hardcoded. Il messaggio «SALVATO» è solo nell’interfaccia.

`hasPermission` legge quella variabile e i `customPermissions` dell’utente. Nel repository non ha chiamanti. Nessuna route, policy o funzione SQL consulta questi codici.

I lucchetti del pannello sono solo sul bottone: `admin_all` non può perdere `ADM-USR-FULL`; chi non è `admin_all` non modifica le colonne `admin_all` e `admin_limited`. Un altro ruolo può cambiare le colonne `business` e `user`. Quel cambio non esce dal processo del browser.

Classificazione: **A, con un’apparenza di B**. È una matrice visiva. La mutazione in memoria non applica autorizzazioni, perché niente le legge. Non è C e non è D.

La sidebar nasconde «Impostazioni Globali» a chi non è `admin_all` (`AdminSidebar`). «Utenti & Permessi» non è nascosto. Questi sono controlli di navigazione, non la matrice.

Non ci sono tabelle, cache o ambienti separati per la matrice. Non esiste una configurazione assente che allarghi i privilegi: i privilegi veri non passano da qui.

### 2. Fonti di verità

| Domanda | Fonte che prevale | La matrice |
|---|---|---|
| Chi è amministratore per città, sponsor e funzioni ordinarie | `is_td_admin`: `admin_all` e `admin_limited` | Non la consulta |
| Chi è proprietario | `is_admin_all` e, su Express, `requireOwner` | Non la consulta |
| Quali ruoli si possono creare | `creatableAccountRoles.ts` e `POST /api/admin/create-user` | Non la consulta |
| Cambio di `profiles.role` | Policy «solo la propria riga» e trigger `profiles_guard_role_change` | Non la consulta |
| Lettura e scrittura di `global_settings` | Policy e grant della revisione 3. Express reda i partner | Non la consulta |
| Cosa mostra il tab Matrice | Costanti di `userService.ts` | È solo quella schermata |

Le divergenze dimostrate: la matrice dice che `ADM-SET-FULL` è dell’`admin_all`, ma la policy di scrittura dà tutte le chiavi a `is_td_admin`. Dice che `ADM-USR-FULL` è dell’`admin_all`, ma `admin_limited` apre il pannello utenti e le route città e profili restano aperte a entrambi, come deciso. Il toast parla di un salvataggio che non c’è.

### 3. Percorsi che assegnano o cambiano `profiles.role`

| Percorso | Chi lo invoca | Ruolo scritto | Passa dal trigger di aggiornamento | Effetto se il trigger riservasse ogni cambio a `admin_all` | Correzione minima |
|---|---|---|---|---|---|
| `POST /api/admin/create-user` | `admin_all` crea anche amministratori. `admin_limited` solo `user`. Service role | Il ruolo richiesto, in inserimento | No: il trigger è `BEFORE UPDATE OF role` | Nessuno | Nessuna. Il controllo Express resta |
| `registerUser` e il profilo ospite della valigia | L’utente o il flusso ospite | `user`, in inserimento | No | Nessuno | Nessuna |
| `updateUser` | Il browser, con il JWT di chi è loggato | Il ruolo presente nell’oggetto | Sì, se la riga è la propria. La policy rifiuta la riga altrui | L’auto-promozione si chiuderebbe, ma anche un cambio verso `business` fatto da `admin_limited` | Bloccare solo l’arrivo a `admin_all` o `admin_limited` se il chiamante non è `admin_all` né service role |
| `activate_sponsor_from_request` | `activateSponsorFromRequestAsync`, da `useSponsorOperations`. Eseguibile da `authenticated`. Sul database è `SECURITY DEFINER`, usa `is_service_role` e `is_td_admin`, non `is_admin_all`, e assegna `business` | `business` sul profilo della richiesta | Sì. Il definier aggira la policy della propria riga; il trigger vede comunque `auth.uid()` | L’attivazione di `admin_limited` fallirebbe | Non toccare la funzione. Il trigger deve continuare a lasciare passare `business` |
| Trigger `tr_generate_referral_code` | Inserimento del profilo | Non il ruolo | No | Nessuno | Nessuna |

Confermato sul database in questa revisione, senza rileggere le policy: la funzione sponsor ha gli argomenti `p_request_id`, `p_pricing_version_id`, `p_amount`, `p_invoice_number`, è `SECURITY DEFINER`, usa `is_td_admin` e `is_service_role`, assegna `business` e non contiene `admin_all` né `admin_limited`. Il corpo completo non è stato copiato. Coincide con l’ultima definizione del repository, `20260717140000_sponsor_phase6_governance_audit.sql`.

Dedotto dalle policy della revisione 3, senza un `UPDATE` di prova: `admin_limited` non aggiorna la riga di un altro utente. Aggiorna la propria, e il trigger attuale lo lascia diventare `admin_all`. Il menu di modifica non offre quel ruolo; la richiesta diretta sì.

`is_td_admin` non va modificata.

### 4. Le quattro chiavi

| Chiave | Lettura prevista oggi | Scrittura prevista oggi | Effetto della policy proposta |
|---|---|---|---|
| `partner_integrations` | Bootstrap Express, redatto. Pannello solo `admin_all` via `requireOwner`. Valigia e affiliati usano la copia redatta | `PUT` amministrativo con merge. `saveSetting` rifiuta la chiave | L’anonimo e `admin_limited` non la leggono più da PostgREST. Express, con service role, continua |
| `prompt_city_audit` | Non è nel bootstrap. `getSetting` restituisce `null`. `buildCityAuditPrompt` usa la cache e, se manca, una frase fissa | `saveSetting` rifiuta la chiave | Il generatore non legge la riga. Chiuderla non ferma l’AI |
| `prompt_people_suggest` | Stesso schema. `buildSuggestPeoplePrompt` ha la stessa cache e una frase fissa | `saveSetting` rifiuta la chiave | Stesso effetto |
| `prompt_system_header` | Nessun riferimento nel codice al momento della revisione 4. Superato dalla revisione 13 | Nessun percorso applicativo allora. Oggi il percorso generico la rifiuta | Nessun servizio da interrompere |

Non c’è un pannello che modifica i tre prompt. Non c’è una route Express che li legga. L’unica lettura oggi possibile è PostgREST, grazie alle policy `USING (true)` e al `SELECT` su `value`. Il server AI non li usa.

Le altre chiavi pubbliche restano leggibili se la nuova policy di lettura le esclude dall’elenco riservato. `admin_limited` continua a scriverle finché la policy di scrittura, per le chiavi non riservate, resta `is_td_admin`. Città, profili amministrativi e sponsor non dipendono da queste quattro righe.

### 5. Proposta di migrazione, non scritta

Una migrazione futura, dopo approvazione. Non un file creato adesso. Non si aggiunge una sesta policy accanto alle cinque. Non si revocano i grant di tabella: chiudere `value` chiuderebbe anche le impostazioni pubbliche.

1. Eliminare le cinque policy di lettura: `allow_public_read_global_settings`, `allow_authenticated_read_global_settings`, `global_settings_public_read`, `global_settings_read_policy`, `public_read_global_settings`.
2. Creare una policy permissiva di `SELECT` per `anon` e `authenticated` con condizione `key` non compreso nelle quattro chiavi riservate.
3. Sostituire `global_settings_admin_write`. Per le quattro chiavi, `USING` e `WITH CHECK` accettano `is_admin_all(auth.uid())` o `is_service_role()`. Per le altre, accettano `is_td_admin(auth.uid())` o `is_service_role()`. `is_td_admin` non cambia.
4. Nel trigger, rifiutare il cambio solo quando il ruolo nuovo è `admin_all` o `admin_limited` e il chiamante non è `is_admin_all(auth.uid())` né `is_service_role()`. Un passaggio a `business` o a `user` resta quello di oggi. Così l’attivazione sponsor non si interrompe e l’auto-promozione si chiude.
5. Non aggiungere una policy che faccia aggiornare a un amministratore tutte le righe di `profiles`. Non toccare le route di città e di profili.

Rollback: ricreare le cinque policy, `global_settings_admin_write` e il corpo attuale del trigger, con i testi già letti nel catalogo. Nessun dato di `value` va toccato.

La matrice non governa queste regole. Sono vincoli di sicurezza. Renderla persistente e farla applicare da Express sarebbe un lavoro diverso, facoltativo, e non chiude PostgREST.

### 6. Matrice comparativa, per le operazioni di questa audit

| Operazione | Matrice | Frontend | Express | Database | Aggirabile |
|---|---|---|---|---|---|
| Vedere la matrice | Mostra i quattro ruoli a chi apre il tab | Il tab non è riservato a `admin_all` | Nessuna route | Nessuna tabella | Sì, è solo schermo |
| Modificarla | Sembra salvata | Il bottone blocca le colonne amministrative se non si è proprietario | Non esiste | Non esiste | Il cambio non ha effetto fuori dal processo |
| Creare utenti | `ADM-USR-FULL` solo `admin_all`, non applicato | Il menu di `admin_limited` offre solo `user` | Stesso limite | Inserimento con service role | La route è il controllo vero |
| Cambiare il ruolo altrui | Non distinto | Il menu non offre i ruoli privilegiati a `admin_limited` | Non intercetta `updateUser` | La policy consente solo la propria riga | La richiesta diretta sulla riga altrui è rifiutata dalla policy |
| Auto-promozione | Il lucchetto non riguarda il proprio `profiles.role` | Il menu non offre `admin_all` | Non intercetta | Il trigger attuale la consente | Sì, con un aggiornamento diretto della propria riga |
| Attivazione sponsor | Non presente | Aperta agli amministratori del pannello sponsor | Non è una route Express | `is_td_admin`, poi assegna `business` | La RPC è il percorso. Va conservata |
| Quattro chiavi | `ADM-SET-FULL` non è applicato | Impostazioni nascoste a `admin_limited`. I prompt non hanno pannello | Partner solo `admin_all`, redatti | Lettura per tutti. Scrittura per `is_td_admin` | Sì, PostgREST |
| Altre impostazioni | Non distinte | Il client ha un’allowlist | Il bootstrap reda solo i partner | Lettura pubblica | Devono restare leggibili |
| Città e profili admin | Non applicati | Visibili a entrambi gli amministratori | Nessun `requireOwner` | `is_td_admin` sulle funzioni ordinarie | Non vanno ristretti |

`service_role` aggira la RLS. È il percorso del server, non del browser.

### 7. Test

Eseguiti in questa revisione: lettura del codice della matrice, di `userService`, della sidebar, di `creatableAccountRoles`, di `updateUser`, della creazione utenti, dei generatori di prompt e di `sponsorActivationService`. Una `SELECT` sulla firma e sui marcatori di `activate_sponsor_from_request`. Nessun test locale rilanciato. Nessun browser. Nessun JWT. Nessuna scrittura.

Mancano, e non sono dichiarati superati: applicazione della migrazione, lettura anonima delle quattro chiavi dopo la policy, prova con JWT di `admin_limited` e `admin_all`, attivazione sponsor dopo il trigger, browser del pannello.

### 8. Decisioni del proprietario

1. Approvare la migrazione descritta, con il trigger che blocca solo i ruoli `admin_all` e `admin_limited` e lascia passare `business`.
2. Se invece ogni cambio di ruolo, compreso `business`, deve essere solo del proprietario, l’attivazione sponsor di `admin_limited` va riscritta nella stessa modifica. Non è il consiglio: contraddice le funzioni ordinarie dello sponsor.
3. D-04 resta l’ultima scrittura, salvo scelta diversa.
4. Non includere in questo intervento il salvataggio reale della matrice. È un lavoro separato e non chiude i buchi trovati.

### 9. File di una implementazione futura

Indispensabili per il rischio: una migrazione nuova. Nessun file applicativo è necessario perché Express, il merge e la redazione sono già nel working tree.

Facoltativi, non in questo perimetro: `AdminRoleManager.tsx` e `userService.ts`, solo se si decide che la matrice debba diventare vera. Non servono a chiudere PostgREST né l’auto-promozione.

## 26. Revisione 5 — decisioni approvate e piano consolidato

Data: 2026-10-15. Nessun altro file è stato modificato. Nessuna scrittura su Supabase. I valori di `global_settings.value` non sono stati letti.

Le decisioni dei punti 3.1, 3.2, 3.3 e 3.4 del mandato sono approvate. D-04 non è più aperta: vince l’ultimo salvataggio valido. L’assegnazione di `business` nell’attivazione sponsor resta. La matrice non entra nella migrazione.

### Policy ricontrollate

Una `SELECT` sui soli nomi, nello stesso giorno, ritrova le stesse dieci policy della revisione 3. Nessuna policy restrittiva. Su `global_settings` le cinque letture permissive e `global_settings_admin_write`. Su `profiles` le quattro policy già note. Non sono comparse policy nuove. Le espressioni non sono state rilette: restano quelle della revisione 3.

### Quattro chiavi

Il piano della revisione 4, punti 1–3, è sufficiente. Le policy permissive si sommano: vanno eliminate tutte e cinque, non affiancate. La nuova lettura è per `anon` e `authenticated` e esclude solo le quattro chiavi. `USING` e `WITH CHECK` della scrittura distinguono le quattro chiavi (`is_admin_all` o `is_service_role`) dalle altre (`is_td_admin` o `is_service_role`). Non si revocano i grant: `value` contiene anche le impostazioni pubbliche.

`NULL` sulla chiave non è un caso reale: `key` è la chiave primaria nel tipo generato. Una riga senza una delle quattro chiavi resta leggibile. Un ruolo non riconosciuto non è `is_admin_all` né `is_td_admin`: non scrive. Il service role aggira la RLS e resta il processo tecnico di Express.

I generatori AI non leggono le righe dei prompt. `getTemplate` in `src/data/ai/prompts.ts` usa la cache e, se il testo manca o è corto, la frase fissa. Chiudere le quattro chiavi non ferma quel percorso.

### Ruoli e sponsor

Il trigger deve rifiutare il cambio quando il ruolo nuovo oppure il ruolo precedente è `admin_all` o `admin_limited`, salvo `is_admin_all(auth.uid())` o `is_service_role()`.

Così:

- `admin_limited` non si promuove e non si toglie da solo il ruolo privilegiato;
- un passaggio da `user` a `business`, o da `business` a `user`, resta consentito a chi il trigger già lasciava passare;
- `activate_sponsor_from_request` assegna `business` a un profilo che non è amministratore e continua;
- se il profilo della richiesta fosse già `admin_all` o `admin_limited`, l’attivazione si fermerebbe sul cambio di ruolo. È il caso corretto: un amministratore limitato non degrada un ruolo privilegiato. Non è il flusso ordinario dello sponsor.

`NULL` come ruolo nuovo, partendo da un utente ordinario, non è un ruolo privilegiato e non viene bloccato da questa regola. Partendo da un amministratore, sì. Un testo qualunque diverso dai due ruoli privilegiati non concede `is_td_admin`. Non si allarga il divieto a ogni stringa sconosciuta: non è la decisione approvata.

L’inserimento di `POST /api/admin/create-user` non passa da questo trigger, perché è un `INSERT` con service role. `admin_limited` continua a creare solo `user` grazie a Express, non grazie al trigger.

Deduzione, non prova di scrittura: `profiles_update_own` consente l’aggiornamento solo della propria riga. Anche `admin_all`, dal pannello, chiama `updateUser` con il client del browser (`EditUserModal.tsx` riga 48, `AdminUserManager.tsx` riga 113). Il cambio del ruolo di un altro utente non arriva al trigger. L’assegnazione che funziona oggi è la creazione. La migrazione non deve aggiungere una policy che apra l’aggiornamento di tutte le righe: allargherebbe il perimetro. Se il proprietario vorrà modificare dopo il ruolo di un utente esistente, servirà una route con service role, in un intervento separato.

### Concorrenza

`PUT /api/admin/partner-integrations` legge, fonde e scrive. Due salvataggi validi: resta l’ultimo. Il merge conserva i segreti della lettura di chi scrive per ultimo; può perdere la modifica di campi diversi fatta dall’altro. È accettabile: il pannello è del proprietario e non si aggiungono RPC, versioni o conflitti. Il rischio resta documentato, non corretto.

### Matrice

Ricerca su tutto il codice applicativo: `hasPermission`, `updateRolePermission`, `ROLE_PERMISSIONS` e i codici `ADM-*` compaiono solo in `userService.ts`, `AdminRoleManager.tsx`, `permissions.ts` e `types/users.ts`. `customPermissions` è letto soltanto da `hasPermission`, che non ha chiamanti, e non è mai assegnato.

Il messaggio di `AdminRoleManager.tsx` righe 54–56 dice che il permesso è salvato. `updateRolePermission` righe 746–763 non scrive da nessuna parte. Dopo un refresh torna l’elenco delle righe 12–35 di `userService.ts`.

Confronto, per le capacità di questa audit:

| Funzione | Ruolo | Matrice | Codice effettivo | Database | Divergenza |
|---|---|---|---|---|---|
| Gestione utenti completa | `admin_all` ha `ADM-USR-FULL`. `admin_limited` no | Non applicata | Il menu limita `admin_limited` a `user` (`creatableAccountRoles.ts` righe 7–9). Il pannello utenti è aperto a entrambi | La creazione passa dal service role. L’aggiornamento altrui è chiuso dalla propria riga | La matrice non è il controllo. Il controllo vero è Express più la RLS |
| Impostazioni | `ADM-SET-FULL` solo `admin_all` | Non applicata | La voce Impostazioni è nascosta se non si è `admin_all` (`AdminSidebar.tsx` righe 248–255) | Scrittura di ogni chiave per `is_td_admin` | `admin_limited` non vede la pagina e può comunque scrivere da PostgREST, finché la migrazione non separa le quattro chiavi |
| Partner e prompt | Non distinti da `ADM-SET-FULL` | Non applicata | Express riserva i partner a `admin_all` (`admin.routes.ts` righe 61–67, 371, 396) | Le quattro righe sono leggibili da tutti | La UI e Express non chiudono PostgREST |
| Città | `ADM-CNT-FULL` solo `admin_all`. `admin_limited` ha solo moderazione e statistiche | Non applicata | Entrambi entrano nella lista. L’eliminazione città è condizionata a `admin_all` (`CitiesListTab.tsx` riga 120) | Le funzioni ordinarie usano `is_td_admin` | Non si restringe, per decisione |
| POI | Stessa voce contenuti | Non applicata | Azioni distruttive condizionate a `admin_all` (`AdminPoiManager.tsx` riga 51) | `is_td_admin` sulle RPC ordinarie | Non si restringe |
| Profili amministrativi | `ADM-USR-VIEW` per `admin_limited` | Non applicata | `GET /api/admin/profiles` accetta entrambi | Lettura di tutte le righe per ogni autenticato (`Allow read profiles`) | Fuori dalla migrazione |
| Sponsor | Assente dalla matrice | — | Attivazione dal pannello. Cancellazione massiva solo `admin_all` (`SponsorManager.tsx` riga 132) | RPC con `is_td_admin`, poi `business` | Va conservata |
| `business` e `user` | Itinerari, suggerimenti, voti | Non applicati da `hasPermission` | I flussi non consultano la matrice | RLS delle proprie risorse, non questi codici | La matrice descrive un modello che il codice non esegue |

`guest` è nel tipo e ha l’elenco vuoto. Non è una colonna della matrice.

### Architettura raccomandata

**A. Matrice informativa.** È la raccomandazione.

La schermata può continuare a mostrare chi, nel prodotto, fa che cosa, allineata ai controlli veri e non a un elenco modificabile. Il testo non deve dire che la modifica è salvata. I ruoli `admin_all` e `admin_limited` non diventano caselle che cambiano la sicurezza.

**B. Matrice configurabile.** Salvarebbe l’elenco e lo rileggerebbe. Oggi niente lo applica. Diventerebbe una seconda fonte, diversa da Express e dalle policy, finché ogni controllo non la consulta. Costo alto, rischio di credere che un permesso salvato sia effettivo quando non lo è.

**C. Autorizzazione unica.** È un altro sistema. Dovrebbe arrivare a Express e al database senza permettere all’interfaccia di indebolire i vincoli già approvati. Non è necessario per chiudere i quattro segreti né l’auto-promozione.

A non richiede Supabase. B e C sì, se la fonte sta nel database. A non crea una seconda fonte. B e C sì, se i controlli vecchi restano.

L’implementazione di A è separata dalla migrazione: tocca `AdminRoleManager.tsx` e il testo del toast, non le policy.

### Completezza della migrazione futura

Le evidenze bastano a scriverla, dopo un’autorizzazione nuova. Non è stata scritta.

Deve contenere, in un solo file:

1. `DROP` delle cinque policy di lettura, per nome.
2. Una policy permissiva di `SELECT` per `anon` e `authenticated` che esclude le quattro chiavi.
3. Sostituzione di `global_settings_admin_write` con `USING` e `WITH CHECK` distinti per le quattro chiavi e per le altre.
4. Sostituzione del corpo di `profiles_guard_role_change` come descritto sopra, senza cambiare `is_td_admin` e senza una nuova policy di aggiornamento su tutte le righe.

Prima di applicarla, rileggere i nomi delle policy: questa revisione li ha rivisti e coincidono. Se nel frattempo ne compare un’altra con `USING (true)`, il solo `DROP` dei cinque nomi non basta.

Rollback: un file inverso che ricrea le cinque policy, la scrittura attuale e il trigger attuale, con i testi della revisione 3. Non è automaticamente sicuro. Ripristina la lettura anonima delle quattro chiavi e l’auto-promozione. Va rivisto prima dell’uso e non va eseguito come annullamento cieco. Non tocca i valori delle righe.

### Cosa non è stato eseguito

Nessun test applicativo, nessun browser, nessun JWT, nessuna scrittura, nessuna build. Il comportamento del trigger e della policy «solo la propria riga» è dedotto dal catalogo, non da un aggiornamento di prova.

## 27. Revisione 6 — matrice operativa

Data: 2026-10-15. Nessun file applicativo è stato modificato. Nessuna scrittura su Supabase. I valori delle quattro chiavi non sono stati letti.

La raccomandazione «matrice informativa» della revisione 5 è superata. Il requisito nuovo è una matrice che salva e che il server applica. Le evidenze sul comportamento attuale restano valide.

> **Parzialmente superata dalla revisione 7.** Restano il modello per utente, il divieto di salvare gli override su `profiles`, il rifiuto del campo `role` e l’esclusione delle quattro chiavi. Non resta il 403 che impediva a `admin_limited` di modificare i permessi di `admin_all` o di un altro `admin_limited`. Quella regola contraddice il requisito del proprietario ed è corretta nella sezione 28. Non resta nemmeno, come stato finale, lasciare non salvabili i codici senza un controllo: la revisione 7 definisce come collegarli, e tiene spenta la casella solo finché il server non applica quel codice.

### Verdetto

**PRONTO PER PREPARARE IL PIANO IMPLEMENTATIVO E LA MIGRAZIONE SQL.**

Sono due artefatti distinti. La migrazione di `global_settings` e del trigger non aspetta la matrice. La matrice ha una sua tabella e una sua route, e il toast di successo arriva solo quando il server applica già quel permesso. Nessuno dei due file è stato scritto.

### Modello attuale, confermato

La griglia è per ruolo, non per utente. `AdminRoleManager.tsx` ha quattro colonne: `admin_all`, `admin_limited`, `business`, `user`. `guest` esiste nel tipo e non è una colonna. I codici sono in `src/types/users.ts` righe 6–23. L’elenco di partenza è in `userService.ts` righe 12–35. `customPermissions` è un campo opzionale del tipo, riga 51, e non viene mai scritto. `hasPermission` lo leggerebbe, ma non ha chiamanti.

Cambiare la colonna di un ruolo cambierebbe tutti gli utenti di quel ruolo. Se `admin_limited` potesse modificare la colonna `admin_limited`, modificherebbe anche i propri permessi. Per questo il requisito non si realizza restando su una sola riga condivisa.

Nessuno dei tredici codici è verificato da Express, da una RPC o da una policy. Sono etichette. Il toast «SALVATO» (`AdminRoleManager.tsx` righe 54–56) segue solo la modifica in memoria.

| Codice | Operazione che il nome descrive | Dove è applicato oggi | Dopo refresh |
|---|---|---|---|
| `ADM-USR-FULL` | Utenti, ban, ruoli | Creazione utenti: Express e `creatableAccountRoles.ts`. Non questo codice | Torna il valore fisso |
| `ADM-USR-VIEW` | Vedere gli utenti | Il pannello è aperto a entrambi gli amministratori. Non questo codice | Torna il valore fisso |
| `ADM-CNT-FULL` | Contenuti | Città e POI usano il ruolo o `is_td_admin` | Torna il valore fisso |
| `ADM-CNT-MOD` | Moderazione | Controlli di ruolo sparsi, non questo codice | Torna il valore fisso |
| `ADM-SET-FULL` | Impostazioni | Voce nascosta se non si è `admin_all`. Scrittura database ancora `is_td_admin` | Torna il valore fisso |
| `ADM-LYT-EDIT` | Layout | Non collegato | Torna il valore fisso |
| `ADM-STS-VIEW` | Statistiche | Non collegato | Torna il valore fisso |
| `ITN-PLAN-SELF`, `CNT-SGT-EDIT`, `CMT-VOT` | Uso ordinario | Non collegati a `hasPermission` | Torna il valore fisso |
| `BIZ-REG-SELF`, `BIZ-REQ-FEAT`, `BIZ-STS-VIEW` | Business | Non collegati a `hasPermission` | Torna il valore fisso |

Classificazione: i limiti della matrice sono **confermati**. I codici senza un controllo server sono **da correggere** prima di poter essere spenti o accesi. Città, profili amministrativi e sponsor ordinario restano **fuori** da questa matrice finché non c’è una decisione che li sposti. Il browser e i JWT restano **non verificati**.

### Soluzione raccomandata

Default per ruolo, nel codice, più override per singolo utente, nel database.

Il default è l’elenco attuale di `ROLE_PERMISSIONS`. Un utente senza righe di override ha solo quel default, non un permesso in più. L’override è una riga `(user_id, code, granted)`. `granted` falso toglie un default. `granted` vero aggiunge un codice dell’elenco chiuso.

Non si salva sulla tabella `profiles`. La policy `profiles_update_own` lascia a ciascuno l’aggiornamento della propria riga: un permesso messo lì sarebbe modificabile da `admin_limited` su sé stesso, anche senza passare dalla matrice.

La tabella nuova non ha policy di scrittura per `anon` né per `authenticated`. La lettura per gli amministratori può essere una policy `SELECT` con `is_td_admin`. Le scritture passano da Express con il service role, che aggira la RLS, dopo i controlli sotto. È lo stesso motivo per cui i partner non si salvano dal client: il client non deve essere il percorso che decide.

Controlli della route, prima di ogni scrittura:

- il chiamante è `admin_all` oppure `admin_limited`;
- `admin_limited` riceve 403 se l’utente bersaglio è sé stesso;
- `admin_limited` riceve 403 se il bersaglio ha ruolo `admin_all` o `admin_limited` — **superato dalla revisione 7**: il ruolo del destinatario non è un motivo di rifiuto;
- `admin_all` può modificare chiunque, sé compreso;
- il corpo non contiene un ruolo. Un campo `role` è rifiutato. I ruoli privilegiati restano sul trigger e su `create-user`;
- il codice deve appartenere all’elenco chiuso. L’elenco non include le quattro chiavi riservate né l’assegnazione di `admin_all` o `admin_limited`;
- un utente o un codice sconosciuto non diventa un permesso concesso.

`admin_limited` può quindi cambiare i permessi funzionali di utenti `user` e `business`, non i propri e non quelli di un amministratore. È la lettura che evita l’escalation. Se si volesse permettergli di modificare un altro `admin_limited`, basterebbe togliere quel 403: la tabella e il divieto su sé stesso restano. Non è il consiglio.

> **Superato dalla revisione 7.** Il proprietario ha richiesto che `admin_limited` modifichi i permessi funzionali di tutti gli altri utenti, compresi `admin_all` e gli altri `admin_limited`. L’escalation si evita perché la matrice non assegna ruoli e non apre le quattro chiavi, non perché il destinatario sia escluso in base al ruolo.

Ogni richiesta protetta rilegge default e override dal database. Non si tiene l’autorizzazione nella variabile di modulo, in `localStorage` o nello stato React. Dopo un salvataggio riuscito, la risposta è l’elenco appena scritto. Il toast di successo parte solo da quella risposta. Un errore di rete o un 403 lascia il messaggio di errore e non dice «SALVATO».

Un codice diventa spostabile nella griglia solo quando esiste il controllo server che lo legge. Finché `ADM-LYT-EDIT` non è consultato da nessuna route, la casella non si salva. Così la schermata non mostra un permesso che il server ignora.

Le quattro chiavi e il trigger dei ruoli non si delegano alla matrice. Un override non può riaprirli.

### Fasi

1. Migrazione di sicurezza, file proprio: cinque `DROP`, nuova lettura, nuova scrittura, trigger. Non crea la tabella dei permessi.
2. Elenco dei codici che hanno già un controllo da sostituire. Gli altri restano visibili e non salvabili. **Come stato finale è superato dalla revisione 7:** ogni codice con un’operazione reale va collegato; la casella resta spenta solo nell’intervallo in cui il server ancora non la legge.
3. Tabella, RLS senza scritture client, route Express di lettura e salvataggio, tipi. Il pannello legge da lì. Il toast segue la risposta.
4. Sostituire, un codice alla volta, i controlli solo di interfaccia con la lettura server. `is_td_admin` non si cambia per città e sponsor.
5. Test della sezione sotto. Nessuna fase mostra un successo se il passaggio precedente non è attivo.

La fase 1 non dipende dalla 3. La 4 dipende dalla 3. Il pannello non va in produzione tra la 3 e la 4 con caselle che non hanno un controllo.

### Quattro chiavi e lettura di `admin_all`

Confermato nel codice: il pannello partner carica e salva con l’API amministrativa e il Bearer (`PartnerIntegrationsPanel.tsx`, effetto da riga 199). Non seleziona la riga dal client. `getAiAdminData` e `getGlobalSettings` in `aiAdminService.ts` chiedono `global_settings` escludendo solo `partner_integrations` (righe 189–192 e 905–908). Includeranno i tre prompt finché la RLS li lascia uscire. Non esiste un pannello dei prompt. `updateAnonBudgets` rifiuta solo `partner_integrations` e può scrivere le altre chiavi, prompt compresi, se la policy lo consente.

`admin_all` non ha quindi bisogno di una `SELECT` diretta delle quattro chiavi. Il service role di Express aggira la RLS. La policy di lettura per `anon` e `authenticated` può escludere le quattro chiavi per tutti, proprietario compreso. La sua lettura autorizzata resta l’API.

La scrittura delle quattro chiavi non va concessa al JWT di `admin_all`. Anche il proprietario, da PostgREST, sostituirebbe il JSON e salterebbe il merge dei segreti. La policy di scrittura, in `USING` e in `WITH CHECK`, consente le altre chiavi a `is_td_admin` o al service role, e le quattro chiavi solo al service role. Il service role non ha bisogno della policy, perché aggira la RLS: scriverlo nella condizione rende esplicito che un JWT `authenticated`, anche `admin_all`, non passa. `requireOwner` resta il controllo applicativo del proprietario. `is_td_admin` non si modifica. I grant di colonna non si revocano.

`updateAnonBudgets` e le select dell’AI Control Center, dopo la migrazione, non riceveranno e non potranno scrivere le quattro chiavi. È l’effetto voluto. Le altre chiavi di quelle query restano.

### Trigger, senza nuova prova di scrittura

La regola approvata, dedotta dal catalogo e non eseguita su una riga vera:

| Scenario | Esito atteso |
|---|---|
| `admin_limited` imposta il proprio ruolo a `admin_all` | Il trigger rifiuta. La riga è la propria, quindi la policy la lascia arrivare |
| `admin_limited` assegna `admin_all` o `admin_limited` a un altro | La policy «solo la propria riga» rifiuta prima del trigger |
| `admin_all` cambia un ruolo privilegiato di un altro utente dal browser | Stessa policy: non arriva. La creazione con service role continua. Non si allarga l’`UPDATE` |
| `admin_limited` attiva uno sponsor e il profilo non è amministratore | Il ruolo nuovo è `business`. Il trigger lascia passare |
| Lo sponsor è già `admin_all` o `admin_limited` | Il trigger rifiuta il degrado. Non è il flusso ordinario |
| Si modificano i permessi funzionali | Nessun `UPDATE` di `profiles.role`. Il trigger non entra |

L’ultimo salvataggio partner resta la decisione approvata. La matrice non aggiunge una via per scrivere `partner_integrations`.

### Test da eseguire dopo, non ora

| Caso | Atteso | Quando |
|---|---|---|
| `admin_all` salva i permessi di un utente `user` | Riga nel database, ancora presente dopo refresh | Dopo la route, su Supabase reale, senza stampare altri dati |
| `admin_all` salva i permessi di un `admin_limited` e di un altro `admin_all` | Stesso esito | Dopo la route |
| `admin_limited` salva i permessi di un `user` o `business` | Stesso esito | Dopo la route |
| `admin_limited` dalla UI e con una richiesta diretta sui propri permessi | 403, nessuna riga, nessun toast di successo | Dopo la route |
| `admin_limited` sui permessi di un amministratore | 403 — **atteso superato dalla revisione 7**: il salvataggio è consentito se il destinatario non è l’autore | Dopo la route |
| Utente ordinario | 401 o 403 | Dopo la route |
| Salvataggio che fallisce | Messaggio di errore, stato precedente invariato | Test della route e prova manuale del pannello |
| Permesso revocato | La richiesta successiva lo rifiuta, senza usare la memoria del browser | Dopo il collegamento del codice |
| API diretta senza il permesso | Rifiuto del server | Dopo il collegamento del codice |
| Override che contiene un ruolo | 400, ruolo invariato | Test della route |
| Lettura anonima delle quattro chiavi | Nessuna riga, senza `value` | Dopo la migrazione di sicurezza |
| Scrittura browser di una delle quattro, anche con JWT da proprietario | Rifiuto. L’API del proprietario continua | Dopo la migrazione |
| Altra chiave pubblica | Ancora leggibile | Dopo la migrazione |
| Auto-promozione e sponsor ordinario | Come la tabella del trigger | Deduzione fino a una prova controllata, che non va lasciata applicata |
| Due salvataggi partner | Vince l’ultimo | Non richiede un test nuovo |

Nessuno di questi test è stato eseguito in questa revisione.

### Decisioni già chiuse e residui

Chiuse: quattro chiavi, trigger sui ruoli privilegiati, `business` dello sponsor, ultimo salvataggio, matrice operativa e non informativa, `is_td_admin` invariato.

Residuo accettato: la concorrenza dei partner. Residuo separato: il proprietario non modifica dal browser il ruolo di un profilo già esistente. Non verificato: browser, JWT, applicazione reale del trigger. Fuori scope: rendere dinamiche città e sponsor senza una decisione nuova.

## 28. Revisione 7 — destinatari della matrice e collegamento dei codici

Data: 2026-10-15. Nessun file applicativo è stato modificato. Nessuna migrazione è stata scritta. Nessuna scrittura su Supabase. I valori delle quattro chiavi non sono stati letti. Nessun test è stato eseguito.

### Verdetto

**PRONTO PER PREPARARE I FILE SQL E IL PIANO IMPLEMENTATIVO COMPLETO.**

Il piano è completo come istruzione di preparazione, non come autorizzazione a scriverlo o ad applicarlo. I due file SQL restano separati: sicurezza di `global_settings` e del trigger; tabella degli override. Le caselle si accendono solo quando il server applica quel codice. I codici senza un’operazione reale restano fuori dal primo elenco salvabile, con il motivo indicato sotto. Non sono un buco del piano: sono un divieto di inventare l’effetto.

### Divergenza corretta

La revisione 6, nei controlli della route e nel test corrispondente, faceva rifiutare a `admin_limited` la modifica dei permessi di `admin_all` e di un altro `admin_limited`. Quel vincolo è ritirato.

Regola vigente:

| Autore | Destinatario | Modifica dei permessi funzionali |
|---|---|---|
| `admin_all` | `user`, `business`, `admin_limited`, un altro `admin_all`, sé stesso | Consentita |
| `admin_limited` | qualunque altro utente, qualunque sia il suo ruolo | Consentita |
| `admin_limited` | sé stesso | Rifiutata dal server |
| ogni altro ruolo | chiunque | Rifiutata |

La modifica dei propri permessi funzionali non toglie a `admin_all` i vincoli del ruolo proprietario. Quei vincoli non sono codici della matrice.

### Due autorizzazioni distinte

**A. Amministrare la matrice.** Dipende solo dal ruolo di chi chiama, letto dal server su `profiles`, non dal corpo della richiesta e non da un codice `ADM-*`.

- `admin_all`: ogni destinatario, sé compreso.
- `admin_limited`: ogni destinatario il cui id è diverso dal proprio.
- gli altri ruoli: nessuna scrittura.

Revocare `ADM-USR-FULL` a un `admin_all` non gli toglie A. Concedere `ADM-USR-FULL` a un `user` non gli dà A.

**B. Eseguire l’operazione protetta.** La route, la RPC o la policy che compie l’operazione legge il permesso effettivo di chi la chiede. A non sostituisce B. B non sostituisce un vincolo di ruolo deliberato.

Vincoli che restano sul ruolo e che nessuna riga della matrice può concedere o togliere:

- lettura e scrittura delle quattro chiavi, con `requireOwner` e service role;
- cambio di `profiles.role` verso o da `admin_all` e `admin_limited`, con il trigger e `is_admin_all`;
- ruoli creabili in `POST /api/admin/create-user` (`creatableAccountRoles.ts`);
- città, profili amministrativi ordinari e attivazione sponsor che assegna `business` (`is_td_admin`, decisioni D-06 e D-09);
- eliminazioni già riservate nel codice a `admin_all`: città (`CitiesListTab.tsx`), foto in modo definitivo, cancellazione massiva sponsor (`SponsorManager.tsx`).

Un campo `role` nel payload dei permessi è rifiutato. Il salvataggio non esegue `UPDATE` di `profiles.role`.

### Modello per singolo utente

La griglia attuale resta quella descritta nella revisione 6: quattro colonne di ruolo, variabile di modulo, toast «SALVATO» senza scrittura. Non identifica un utente. Va sostituita, non estesa.

Percorso:

1. Nella sezione già esistente «Matrice Permessi» di `UserManagementView` si sceglie un utente già presente. L’id è il destinatario. Il client non invia il ruolo come dato attendibile.
2. Il server ricarica il profilo e le righe di override. Il permesso predefinito è l’elenco di `ROLE_PERMISSIONS` per il ruolo letto dal database, non quello mostrato in pagina.
3. Una riga `(user_id, code, granted)` modifica solo quel codice. `granted` vero è una concessione esplicita. `granted` falso è una revoca esplicita. L’assenza della riga è il predefinito del ruolo.
4. Togliere l’override cancella la riga. Il codice torna al predefinito del ruolo attuale.
5. Se il ruolo dell’utente cambia, le righe restano e il risultato si ricalcola sui predefiniti del ruolo nuovo. Una revoca continua a togliere quel codice anche dopo una promozione: il cambio di ruolo non restituisce in silenzio un permesso già revocato. Una concessione resta, ma non può attraversare i vincoli di ruolo elencati sopra.
6. `admin_limited` non scrive le proprie righe. Il server confronta l’id del chiamante, ottenuto come già fa `readTdAdmin`, con l’id del profilo ricaricato. Un flag del client non basta.
7. La tabella non è `profiles`. `profiles_update_own` lascerebbe a ciascuno l’aggiornamento della propria riga.

Lettura e scrittura autorizzate: Express con service role, dopo il controllo A. Nessuna policy di `INSERT`, `UPDATE` o `DELETE` per `anon` e `authenticated`. La `SELECT` amministrativa non è necessaria al client: la risposta della route è ciò che la pagina mostra. Una funzione nel database che legga gli override serve solo nella fase in cui un codice protegge una scrittura fatta dal browser direttamente su Supabase, perché Express non sta su quel percorso. Non si crea nella prima migrazione, finché nessun codice di quel tipo è collegato.

Cache: `usersCache` e `ROLE_PERMISSIONS` non sono autorità. Ogni operazione protetta rilegge profilo e override. Un permesso revocato non resta valido per una copia in memoria. Il toast «SALVATO» parte solo da una risposta riuscita della route. Un 403, un 400 o un errore di rete lasciano l’errore e non cambiano la copia mostrata.

Codice sconosciuto: rifiuto. Codice noto ma non ancora applicato da un controllo server: rifiuto, così non si persiste un valore che il server ignora. L’elenco dei codici salvabili cresce solo quando il controllo di quel codice è nello stesso rilascio della casella.

`admin_all` può revocare a sé stesso un codice funzionale. Non può, da questa schermata, spegnere `requireOwner`, il trigger o il proprio diritto ad aprire la matrice. La pagina non deve presentare `ADM-SET-FULL` come l’interruttore delle integrazioni partner.

### I tredici codici

Nessuno è letto fuori dall’interfaccia. `hasPermission` non ha chiamanti. La colonna «oggi» è il comportamento trovato nel codice, non l’effetto del codice. Le policy RLS di recensioni, itinerari, foto e `design_system_rules` non sono state rilette in questa revisione.

| Codice | Significato nei tipi e nelle descrizioni | Comportamento odierno individuato | Collegamento previsto | Verifica autorevole | Vincolo di ruolo da conservare |
|---|---|---|---|---|---|
| `ADM-USR-FULL` | Tipi: ban e ruoli. Descrizioni: crea, modifica, elimina | `POST /api/admin/create-user` usa `creatableAccountRoles.ts`, non questo codice. Sospensione e cancellazione passano da `updateUser` e `deleteUser` sul client (`AdminUserManager.tsx`) | La sospensione e la cancellazione già presenti in quella schermata, spostate su Express, leggono questo codice. L’assegnazione dei ruoli no | La route nuova di quelle due azioni già esistenti. Il client da solo non basta: oggi `profiles_update_own` ferma l’aggiornamento della riga altrui | `create-user` e il trigger restano. Concedere il codice non crea `admin_all` né `admin_limited` |
| `ADM-USR-VIEW` | Vedere gli utenti, senza modifica | `GET /api/admin/profiles` accetta entrambi gli amministratori. La voce «Utenti & Ruoli» non è nascosta | La stessa GET, dopo aver corretto il predefinito | Express, a ogni richiesta | La policy «Allow read profiles» per ogni autenticato resta fuori da questa migrazione, come già documentato |
| `ADM-CNT-FULL` | Gestione contenuti completa | Le PATCH città usano `readTdAdmin`, quindi entrambi gli amministratori. L’eliminazione città in interfaccia è `admin_all` | Nessuna città ordinaria: usarlo come gate contraddirebbe D-06, perché il predefinito di `admin_limited` non contiene il codice | — | `is_td_admin` sulle città. L’eliminazione resta `admin_all`, non questo codice |
| `ADM-CNT-MOD` | Moderazione di foto e testi | La voce «Foto & Moderazione» è aperta a entrambi. Alcune azioni distruttive guardano `admin_all` (`usePhotoModeration.ts`, `PhotoRow.tsx`). Il codice non è consultato | La scrittura di moderazione già presente, quando il suo percorso sarà riletto | Il punto che oggi esegue quella scrittura. Non è stato riletto qui: non si indica una policy | L’eliminazione definitiva delle foto resta `admin_all` |
| `ADM-SET-FULL` | Tutte le impostazioni | La voce «Impostazioni Globali» è visibile solo a `admin_all` (`AdminSidebar.tsx`). La scrittura database delle chiavi non riservate è ancora `is_td_admin` | Non le quattro chiavi e non la policy di `global_settings` | Nessuno, finché non si nomina un’impostazione revocabile diversa dalle chiavi riservate e diversa dalle chiavi che `admin_limited` deve continuare a scrivere | `requireOwner`, service role, `is_td_admin` sulle altre chiavi |
| `ADM-LYT-EDIT` | Layout e design | Il design system è un tab di Impostazioni, quindi dietro la voce riservata a `admin_all`. `updateDesignSystemRule` scrive `design_system_rules` dal client. «Asset Globali» è un’altra voce, visibile a entrambi | Non si uniscono le due voci. Il codice non si salva finché non si sceglie quale scrittura esistente deve leggerlo | Non verificata in questa revisione | La visibilità di Impostazioni non diventa, al contrario, un permesso concedibile a `admin_limited` sulle quattro chiavi |
| `ADM-STS-VIEW` | Statistiche | «Dashboard Generale» non distingue i due amministratori. `AdminDashboard` carica `getSponsorStats`. Il codice non è consultato | La lettura di quella dashboard, dopo aver fissato la query che la alimenta | Il servizio che esegue la lettura, non la sola voce di menu | Nessuno dei due amministratori va escluso dal predefinito: entrambi hanno già il codice in `ROLE_PERMISSIONS` |
| `ITN-PLAN-SELF` | Itinerari personali | Scritture su `itineraries` da servizi client (`viaggioDiaryService`, `itineraryService` e altri). Nessuna chiama `hasPermission` | Quelle scritture, solo dopo aver scelto il punto unico da proteggere | RLS o funzione invocata dalla policy, perché la scrittura non passa da Express | Non è un permesso amministrativo e non assegna ruoli |
| `CNT-SGT-EDIT` | Tipi: suggerire correzioni. Descrizioni: suggerimento e modifica | Esiste il modulo di segnalazione e la voce admin «Segnalazioni». Sono due azioni diverse. Il codice non le distingue | Da chiarire quale delle due. Non si attribuisce il codice a entrambe | — | La moderazione admin resta `ADM-CNT-MOD` o il ruolo, non questo codice |
| `CMT-VOT` | Voto e recensioni | `reviewService` inserisce in `reviews` dal client. Non legge questo codice | Quell’inserimento, quando la policy sarà riletta | La policy dell’inserimento, non il componente | I feature flag di sospensione recensioni restano un interruttore di piattaforma, non questa riga |
| `BIZ-REG-SELF` | Tipi: gestione della propria scheda. Descrizioni: registrazione account business | Le due frasi non descrivono la stessa azione. L’assegnazione di `business` è l’attivazione sponsor | Da chiarire. Non è lo sponsor | — | D-09: lo sponsor assegna `business` senza questo codice |
| `BIZ-REQ-FEAT` | Richiesta di funzioni a pagamento | Non è stata individuata un’operazione con questo nome, distinta dalle richieste sponsor | Da chiarire. Non si equipara allo sponsor | — | Lo sponsor resta `is_td_admin` |
| `BIZ-STS-VIEW` | Statistiche business | In `UserDashboard.tsx` il testo dice che le statistiche di visualizzazione saranno attivate in seguito | Nessuna operazione attuale da proteggere | — | Non si inventa la statistica per poter salvare la casella |

Classificazione:

- **Da collegare, con operazione già trovata:** `ADM-USR-FULL` limitato a sospensione e cancellazione; `ADM-USR-VIEW` sulla GET profili; `ADM-STS-VIEW` sulla dashboard; `ITN-PLAN-SELF` e `CMT-VOT` sulle scritture client, dopo la rilettura della policy.
- **Da chiarire prima di qualsiasi salvataggio:** `ADM-CNT-FULL`, `ADM-SET-FULL`, `ADM-LYT-EDIT`, `CNT-SGT-EDIT`, `BIZ-REG-SELF`, `BIZ-REQ-FEAT`, `BIZ-STS-VIEW`.
- **Collegabile dopo una rilettura mirata, non fatta qui:** `ADM-CNT-MOD`.

> **Superato dalla revisione 8.** La rilettura è stata fatta. `ADM-STS-VIEW` non ha una lettura di statistiche distinta. Sospensione e cancellazione non persistono sulla riga altrui. Itinerari e recensioni hanno policy di inserimento con controllo vero. Il dettaglio e le classificazioni nuove sono nella sezione 29.

Correzione dei predefiniti, prima di accendere un codice:

- `admin_all` non ha `ADM-USR-VIEW` nell’elenco di `userService.ts`. Se la GET richiedesse solo quel codice, il proprietario resterebbe fuori. Il controllo deve trattare `ADM-USR-FULL` come sufficiente per la lettura, oppure il predefinito del proprietario deve includere la lettura. Va deciso nel codice del controllo, non lasciato al caso.
- `admin_limited` oggi può tentare la sospensione di un utente che non è `admin_all` (`canManageUser`). Non ha `ADM-USR-FULL`. Accendere il codice con i predefiniti attuali gli toglierebbe quel tentativo. Prima dell’accensione si conferma se la sospensione resta disponibile a entrambi gli amministratori. In quel caso il predefinito di `admin_limited` include il codice, oppure la route distingue la sospensione dal resto del codice. Non si cambia questo comportamento in silenzio.

`guest` ha l’elenco vuoto e non è una colonna. Resta fuori dalla selezione finché non esiste un profilo ospite reale da modificare. Non gli si concede nulla per assenza di righe.

### Piano

Le fasi 1 e 2 si preparano senza attendere i codici da chiarire. La fase 3 non pubblica una casella prima del controllo. La fase 4 non mostra come modificabile un codice rifiutato dalla route.

> **Parzialmente superato dalla revisione 8.** La fase 1, il file di sicurezza, resta preparabile. La fase 2, la tabella degli override, no: quasi nessun codice ha un controllo che si possa accendere senza una decisione o senza cambiare chi oggi può scrivere.

1. **Sicurezza già approvata.** Un file SQL: cinque `DROP` di lettura, nuova `SELECT` che esclude le quattro chiavi per `anon` e `authenticated`, scrittura che non lascia a un JWT `authenticated` le quattro chiavi, trigger sui ruoli privilegiati. Non crea la tabella dei permessi. Non modifica `is_td_admin`. Non aggiunge un `UPDATE` su tutte le righe di `profiles`. Dipende da un’autorizzazione esplicita a scrivere il file, non da questa revisione.
2. **Persistenza e autorizzazione A.** Un secondo file SQL: tabella `(user_id, code, granted)`, senza scritture client. Route Express di lettura e salvataggio. Il destinatario è ricaricato dal server. Valgono le regole della tabella autori/destinatari di questa revisione. Il corpo con `role` è rifiutato. I codici da chiarire e quelli non ancora collegati sono rifiutati. Il toast segue la risposta. File interessati, quando sarà autorizzato: la route in `server/routes/admin.routes.ts`, i tipi in `src/types/users.ts`, `userService.ts` solo per smettere di trattare la variabile di modulo come salvataggio. Nessuno di questi file è stato modificato ora.
3. **Applicazione di B, un codice alla volta.** Prima i codici «da collegare». Per ciascuno: allineare il predefinito al comportamento odierno, mettere il controllo sul percorso reale, aggiungere il codice all’elenco che la route accetta, solo allora rendere modificabile la casella. Le scritture che il browser manda direttamente a Supabase non si considerano protette da un controllo presente solo in React. `ADM-CNT-MOD` entra qui dopo la rilettura del percorso foto. I codici da chiarire entrano solo dopo una decisione del proprietario che nomini l’operazione esistente.
4. **Interfaccia per utente.** Al posto delle quattro colonne si selezionano l’utente, il predefinito ereditato, la concessione e la revoca. `admin_limited` non ha l’azione sulla propria riga; il server resta il controllo. Gli invarianti di ruolo sono testo, non caselle. La pubblicazione di questa schermata come modificabile coincide con i codici già accettati dalla route, non con l’intera lista dei tredici.
5. **Verifiche.** Test automatici della route con identità simulate, come già avviene per i partner. Test manuali del pannello. Prove su Supabase reale solo dopo l’applicazione, senza stampare i valori delle quattro chiavi e senza lasciare applicata una promozione di prova.

Dipendenze: 4 dipende da 2 e dai codici già chiusi in 3. 3 non dipende da 1. 1 non dipende da 2. Si può applicare la sicurezza senza la matrice. Non si può mostrare una matrice operativa senza 2 e senza il controllo del codice visibile.

Regressioni da evitare: togliere le città a `admin_limited`; chiudere lo sponsor; far scrivere le quattro chiavi dal browser del proprietario; permettere a `admin_limited` di assegnarsi un ruolo privilegiato attraverso un permesso; pubblicare il toast prima della risposta; lasciare in `usersCache` un permesso revocato.

### Test

Nessuno è stato eseguito in questa revisione. Sono criteri di accettazione.

| Caso | Atteso | Tipo |
|---|---|---|
| `admin_all` modifica i permessi di un `user`, di un `business`, di un `admin_limited` e di un altro `admin_all` | Salvataggio persistente | Automatico sulla route; manuale sul pannello; Supabase reale solo dopo la migrazione |
| `admin_all` revoca a sé stesso un codice funzionale | La riga è salvata. Partner, quattro chiavi, trigger e accesso alla matrice restano | Automatico sulla route e sulla route partner; il trigger solo su Supabase reale, senza lasciare il dato di prova |
| `admin_limited` modifica un `user`, un `business`, un altro `admin_limited` e un `admin_all` | Salvataggio. Il ruolo del destinatario non cambia | Automatico sulla route |
| `admin_limited` modifica sé stesso dalla UI e con una richiesta diretta | 403, nessuna riga, niente «SALVATO» | Automatico sulla route; manuale per la UI |
| Un `user` modifica permessi | 401 o 403 | Automatico |
| Il payload contiene anche `role` | 400, ruolo invariato | Automatico |
| Un codice revocato | L’operazione successiva è rifiutata anche con una chiamata diretta e dopo un nuovo caricamento | Automatico sul codice già collegato; non dichiarabile per i codici da chiarire |
| Refresh e nuova sessione | Si rilegge il valore salvato | Manuale, dopo la route |
| Salvataggio fallito | Nessun «SALVATO» | Automatico e manuale |
| Quattro chiavi, auto-promozione, sponsor verso `business`, ultimo salvataggio partner | Invariati rispetto alle revisioni 5 e 6 | Come già classificato: la forma è dedotta dal catalogo finché non c’è una prova controllata |

### Cosa resta e cosa no

Confermati e non riaperti: cinque policy di lettura, scrittura con `is_td_admin`, trigger che non distingue i due ruoli, sponsor che assegna `business`, ultima scrittura partner, `admin_all` che dal browser non aggiorna il ruolo di un altro profilo, assenza di bisogno di una `SELECT` diretta delle quattro chiavi.

Da correggere nell’implementazione futura, non ora: il 403 sui destinatari amministratori; il toast senza scrittura; la griglia per ruolo; i codici da collegare.

Fuori scope: chiudere «Allow read profiles»; restringere città e sponsor; concorrenza dei partner; build di `app.js`.

Non verificato in questa revisione: browser, JWT, policy di recensioni, itinerari, foto e design system, effetto reale del trigger su una riga.

Decisioni ancora aperte, e non bloccano i due file SQL: quale operazione esistente associare ai sette codici da chiarire; se la sospensione resta di entrambi gli amministratori prima di accendere `ADM-USR-FULL`. D-05 e D-07 restano quelle delle revisioni precedenti.

> **Superato dalla revisione 8** nel punto in cui le decisioni non bloccano il secondo file SQL. Bloccano la tabella degli override e l’accensione delle caselle. Non bloccano il file di sicurezza.

## 29. Revisione 8 — verifica prima dei file SQL

Data: 2026-10-15. È stato modificato solo questo documento. Nessun file SQL è stato creato. Nessuna scrittura su Supabase. Nessun test, nessun browser, nessun JWT. I valori delle quattro chiavi non sono stati letti. I nomi delle policy di `global_settings` non sono stati riletti in questa revisione: restano quelli della revisione 5.

> **Chiuso dalla revisione 9.** Il 2026-10-16 il catalogo è stato riletto. I sei nomi e le espressioni coincidono. Il dettaglio è nella sezione 30.

### Verdetto

**B. PRONTO SOLO PER IL FILE SQL DI SICUREZZA.**

| Artefatto | Esito |
|---|---|
| File SQL di `global_settings` e del trigger | Sufficiente. Si può preparare dopo un’autorizzazione esplicita, rileggendo i nomi delle policy prima di scriverlo. Non è stato scritto. La rilettura è avvenuta nella revisione 9 e non ha cambiato il piano. |
| File SQL degli override | Non ancora. Lo schema è descritto, ma accendere la tabella senza un codice applicabile in sicurezza farebbe persistere permessi che nessuna operazione legge. |
| Piano di collegamento dei tredici codici | Non completo. Manca la decisione del proprietario sui casi elencati sotto. |
| Codici pronti da collegare | Solo `ADM-USR-VIEW`, e solo dopo il file degli override, con la regola che `ADM-USR-FULL` basta per vedere la lista. Non si accende in questo passaggio. |

### I tredici codici

Le policy sotto sono state lette dal catalogo in questa revisione: nome, comando, espressione. I ruoli del database a cui ciascuna policy è assegnata non sono stati letti. Non si deduce il ruolo dal nome della policy.

| Codice | Operazione reale | Percorso | Controllo attuale | Controllo necessario | Verifica | Decisione |
|---|---|---|---|---|---|---|
| `ADM-USR-FULL` | La UI tenta sospensione e cancellazione. Non include la creazione né i ruoli privilegiati | `handleStatusToggle` e `confirmDelete` chiamano `updateUser` e `deleteUser`, che aggiornano o cancellano `profiles` dal browser | `canManageUser` è solo interfaccia: `admin_limited` non agisce su `admin_all`. `updateUser` fallisce se il database non restituisce righe. La policy nota è l’aggiornamento della propria riga | Una route nuova che scriva lo stato di un altro utente. Oggi quel salvataggio non esiste come operazione che persiste | Codice confermato. Effetto sul database dedotto dalla policy della revisione 3, non da una prova di scrittura | Sì. Vedi domanda 1 |
| `ADM-USR-VIEW` | Elenco amministrativo degli utenti | `GET /api/admin/profiles` | `readTdAdmin`: entrambi gli amministratori. Il codice non è letto. `admin_all` non ha questo codice nel predefinito e ha `ADM-USR-FULL` | La stessa GET. Il permesso effettivo di visualizzazione è vero se è vero `ADM-USR-VIEW` oppure `ADM-USR-FULL`. L’autorizzazione ad aprire la matrice non è questo codice | Codice confermato | No, se vale la regola dell’implicazione. Non pubblicare la casella prima del controllo |
| `ADM-CNT-FULL` | Nessuna operazione che sia solo questo codice | Le PATCH città usano `readTdAdmin`. Le eliminazioni già riservate in interfaccia a `admin_all` restano vincoli di ruolo | `is_td_admin` e, in interfaccia, `admin_all` per l’eliminazione | Nessuno dentro il perimetro approvato. Collegarlo alle città toglierebbe l’accesso a `admin_limited`, contro D-06 | Codice confermato | No. Il codice resta spento |
| `ADM-CNT-MOD` | Cambio di stato di una foto in moderazione | `updatePhotoStatusInDb` aggiorna `photo_submissions` dal browser. La cancellazione della submission è un’altra funzione, `deletePhotoSubmissionInDb` | La policy viva `photo_submissions_admin_all` è `FOR ALL` e usa `is_td_admin`. Vale quindi per entrambi gli amministratori, stato e cancellazione. L’interfaccia impedisce la cancellazione se non si è `admin_all` (`usePhotoModeration.ts`). Il nome della policy non è il controllo | Non si può attaccare il codice all’intera policy: includerebbe la cancellazione. Prima andrebbe separato lo stato dalla cancellazione. La cancellazione non diventa un permesso concedibile | Catalogo confermato in questa revisione. Nessuna prova di cancellazione | Sì. Vedi domanda 2 |
| `ADM-SET-FULL` | Nessuna operazione rimasta fuori dai vincoli di ruolo | Impostazioni Globali è una voce solo per `admin_all`. Le quattro chiavi restano su Express e service role. Le altre chiavi restano `is_td_admin` | Già deciso nelle revisioni 5 e 6 | Nessuno. Il codice non sostituisce quei vincoli | Codice confermato. Corpo remoto di `mutate_platform_feature_flag` non riletto | No. Il codice resta spento |
| `ADM-LYT-EDIT` | Aggiornamento di `design_system_rules` | `updateDesignSystemRule` in `settingsService.ts`, dal browser | Sul database, tra le altre: `Allow All Design Rules` con controllo vero; `Enable write access for authenticated users` per ogni comando, con `auth.role() = authenticated`. Un controllo solo in React non chiude la scrittura | Sostituire quelle policy. È un cambiamento di chi può scrivere, non l’aggiunta di un controllo accanto | Catalogo confermato. I ruoli esatti delle policy non sono stati letti | Sì. Vedi domanda 3 |
| `ADM-STS-VIEW` | Nessuna lettura di statistiche distinta | `AdminStatsDashboard` calcola i numeri nel browser da `getFullManifestAsync` e `getSponsorsDashboardAsync`. Il manifesto città serve anche al catalogo pubblico | Nessun codice. La dashboard si apre perché `AppCoordinator` lascia entrare i due ruoli amministrativi | Non si protegge il manifesto: si proteggerebbero altre funzioni. Manca un’operazione propria | Codice confermato | No. Il codice resta spento finché non esiste una lettura dedicata. Non va inventata |
| `ITN-PLAN-SELF` | Salvataggio della bozza personale | `itineraryService` fa upsert su `itineraries` dal browser. Ci sono altre scritture sulla stessa tabella, tra cui gli itinerari preconfezionati e le condivisioni | Policy vive: `Auth Insert Itineraries` in inserimento con controllo vero; `Users can manage own itineraries` e `Users Own Their Data` con `auth.uid() = user_id`; aggiornamento collaboratori a parte. Le policy permissive si sommano: il controllo vero resta una via di inserimento | Il controllo va nella policy di inserimento e aggiornamento della bozza personale. Express non sta su questa scrittura. Una funzione usata dalla policy serve solo qui, non nel file di sicurezza | Catalogo confermato. I ruoli a cui si applica `Auth Insert Itineraries` non sono stati letti | Sì. Vedi domanda 4 |
| `CNT-SGT-EDIT` | Invio di un suggerimento sul contenuto | `addSuggestion` inserisce in `suggestions` dal browser. La moderazione amministrativa è un aggiornamento diverso, con `is_td_admin` | `suggestions_insert_own`: inserimento se `auth.uid() = user_id`. Il feature flag nel servizio è aggirabile con l’inserimento diretto. Il predefinito del codice non include `admin_limited`; la policy sì | La policy di inserimento deve leggere il permesso. Non basta il servizio | Catalogo confermato | Sì. Vedi domanda 5 |
| `CMT-VOT` | Inserimento di una recensione | `reviewService` inserisce in `reviews` dal browser | Tre policy di inserimento. Due hanno controllo vero: `Enable insert for authenticated users only` e `Public Insert Reviews`. La terza, `Users can create reviews`, richiede `auth.uid() = author_id`. Finché una policy permissiva ha controllo vero, un controllo in React non impedisce l’inserimento | Restringere le policy con controllo vero, poi leggere il permesso. Il feature flag delle recensioni resta un interruttore di piattaforma, non questo codice | Catalogo confermato. I ruoli delle due policy aperte non sono stati letti | Sì. Vedi domanda 4 |
| `BIZ-REG-SELF` | Nessuna operazione unica | I tipi dicono «gestione della propria scheda». Le descrizioni dicono «registrazione account business». L’attivazione sponsor che assegna `business` è un vincolo di ruolo e non è questo codice | — | Nessuno finché non si nomina un’operazione esistente | Testi confermati. Non è stata scelta un’operazione | Sì. Vedi domanda 6 |
| `BIZ-REQ-FEAT` | Nessuna operazione con questo nome | L’unica candidata concreta è `submitSponsorRequest`, che inserisce in `sponsor_requests` con piano e prezzo. La policy viva consente l’inserimento all’utente autenticato sulla propria riga | Quella policy, non il codice. Vale per ogni autenticato, non solo per `business` | Non si assegna questa insert a due codici diversi | Catalogo e codice confermati | Sì. Vedi domanda 6 |
| `BIZ-STS-VIEW` | Nessuna | In `UserDashboard.tsx` i numeri di engagement sono «--» e il testo dice che le analitiche sono in attivazione. Non c’è una query | Nessuno | Nessuno | Codice confermato | No. Il codice resta spento |

Classificazione unica:

- **COLLEGABILE:** `ADM-USR-VIEW`.
- **COLLEGABILE DOPO DECISIONE:** `ADM-USR-FULL`, `ADM-CNT-MOD`, `ADM-LYT-EDIT`, `ITN-PLAN-SELF`, `CNT-SGT-EDIT`, `CMT-VOT`, `BIZ-REG-SELF`, `BIZ-REQ-FEAT`.
- **NESSUNA OPERAZIONE ESISTENTE:** `ADM-CNT-FULL`, `ADM-SET-FULL`, `ADM-STS-VIEW`, `BIZ-STS-VIEW`.
- **NON VERIFICATO:** i ruoli del database delle policy con controllo vero; il corpo remoto attuale di `mutate_platform_feature_flag`. Nel repository l’ultima definizione, `20260717180000_platform_control_phase34_schedule_pause.sql`, controlla solo `is_td_admin`. La definizione precedente richiedeva anche `profiles.role = admin_all`. L’interfaccia del Centro di Controllo scrive solo se il ruolo è `admin_all`. Non è un codice della matrice e non entra nel file di sicurezza.

### Regole di calcolo, senza cambiare i predefiniti

Fonte dei predefiniti: solo `ROLE_PERMISSIONS` in `userService.ts`. `getRolePermissions` e `hasPermission` leggono quella variabile. Non c’è un secondo elenco. `hasPermission` non ha chiamanti. `mapProfileToUser` non assegna `customPermissions`.

Permesso effettivo, quando un codice sarà acceso:

1. Ruolo sconosciuto, oppure ruolo `guest`: rifiuto. `guest` ha l’elenco vuoto e non è un profilo da selezionare nella matrice.
2. Codice fuori dai tredici: rifiuto.
3. Lettura degli override fallita, tabella assente o database non raggiungibile: rifiuto. Non si ricade sul predefinito.
4. Riga presente: vale `granted`, vero o falso.
5. Riga assente: vale l’appartenenza all’elenco del ruolo.
6. Per la sola visualizzazione utenti: il risultato è vero se è vero il punto 4–5 di `ADM-USR-VIEW` oppure quello di `ADM-USR-FULL`. Così il proprietario, che non ha `ADM-USR-VIEW` nel predefinito, non perde la lista. Revocare solo la visualizzazione non ha effetto finché la gestione completa resta effettiva.
7. L’autorizzazione ad amministrare la matrice non usa questi codici. Resta il ruolo verificato dal server.

Una revoca resta dopo il cambio di ruolo. Una concessione resta, e non attraversa i vincoli di ruolo. Cancellare l’override cancella la riga e torna il predefinito del ruolo attuale. Profilo inesistente: la route risponde che il destinatario non c’è e non crea la riga. Unicità di `(user_id, code)`. Chiave esterna verso `profiles` con cancellazione delle righe quando il profilo è eliminato.

Cache: oggi l’unica memoria dei permessi è la variabile di modulo, persa al refresh e comunque non autoritativa. `usersCache` conserva l’utente senza i codici. Non va aggiunta una cache del permesso effettivo. Il manifesto città ha una cache propria e non deve contenere permessi.

Errore: il toast di successo solo se la risposta è positiva e contiene la riga salvata. Errore HTTP, rete o corpo non leggibile: nessuno «SALVATO» e nessuna modifica della copia a video.

### File A — sicurezza

Restano sufficienti, e non sono stati contraddetti da questa revisione:

- i cinque nomi di lettura e `global_settings_admin_write`, come nella revisione 5;
- l’esclusione delle quattro chiavi per `anon` e `authenticated`, proprietario compreso, perché la lettura autorizzata è Express;
- la scrittura delle quattro chiavi non concessa a un JWT `authenticated`, così il browser non salta il merge;
- le altre chiavi ancora con `is_td_admin` o service role;
- `is_td_admin` invariato; `is_admin_all` solo dove il ruolo proprietario è il vincolo;
- il trigger che blocca `admin_all` e `admin_limited` come ruolo vecchio o nuovo, salvo `is_admin_all` o service role, e lascia `business`;
- nessuno `UPDATE` generale su `profiles`;
- nessun `REVOKE` sulla colonna `value`.

Prima di scrivere il file, rileggere i nomi. Se compare un’altra policy di lettura con condizione vera, il `DROP` dei cinque nomi non basta. Il rollback che ricrea le policy vecchie riapre la lettura delle quattro chiavi e l’auto-promozione: non è un annullamento cieco e non tocca i valori.

### File B — override

Lo schema minimo, quando sarà autorizzato, è: `user_id` uuid, `code` testo, `granted` booleano, unicità della coppia, chiave esterna verso `profiles` con cancellazione a cascata, controllo che `code` sia uno dei tredici. RLS attiva. Nessuna policy di scrittura per `anon` e `authenticated`. Nessuna policy di lettura per il client: legge Express con il service role. Non si crea ora la funzione che le policy di recensioni o itinerari dovrebbero chiamare, perché quei codici non sono ancora autorizzati.

La route rifiuta il campo `role`, l’autore che non è uno dei due amministratori, `admin_limited` sul proprio id, il codice sconosciuto e ogni codice non ancora presente nell’elenco applicato. Quell’elenco, oggi, può contenere solo `ADM-USR-VIEW`, e solo quando il controllo sulla GET è nello stesso rilascio. Gli altri dodici sono rifiutati. Per questo il file non va preparato insieme al file di sicurezza: servirebbe soltanto a conservare righe che la route deve rifiutare.

### Domande per il proprietario

Non è stata scelta una risposta.

1. **Sospensione e cancellazione utenti.** Oggi non persistono sulla riga di un altro profilo. Si lascia `ADM-USR-FULL` spento, oppure si autorizza una route che le renda reali? Se si autorizza, `admin_limited` può sospendere chi non è `admin_all`, come tenta già l’interfaccia, oppure no? La creazione utenti e i ruoli privilegiati restano fuori in entrambi i casi.
2. **Cancellazione foto.** La policy dà `FOR ALL` a `is_td_admin`, quindi anche a `admin_limited`. L’interfaccia no. Si allinea la policy al solo `admin_all` in un intervento separato, oppure si lascia e `ADM-CNT-MOD` resta spento finché stato e cancellazione condividono la stessa policy?
3. **Design system.** Si chiudono le policy che lasciano scrivere `design_system_rules` a un utente autenticato, e solo dopo si collega `ADM-LYT-EDIT`? Oppure il codice resta spento?
4. **Inserimenti aperti.** Si accettano di restringere `Auth Insert Itineraries` e le due policy di recensioni con controllo vero, così `ITN-PLAN-SELF` e `CMT-VOT` possono essere applicati nel database? Senza questo, i due codici restano spenti. Un controllo in React non basta.
5. **Suggerimenti.** L’inserimento in `suggestions` è l’operazione di `CNT-SGT-EDIT`? Se sì, il predefinito che esclude `admin_limited` diventa anche il comportamento del database, salvo un override. Se no, il codice resta spento.
6. **Business.** `submitSponsorRequest` è `BIZ-REG-SELF`, `BIZ-REQ-FEAT`, nessuno dei due, o un’operazione che non va messa nella matrice? Non può essere entrambi. Lo sponsor che assegna `business` non è candidato.

### Decisioni che restano approvate

Quattro chiavi; ultimo salvataggio partner; trigger sui ruoli privilegiati; sponsor che assegna `business`; `is_td_admin` invariato; città e profili amministrativi non ristretti; `admin_limited` modifica i permessi funzionali di ogni altro utente e non i propri; la matrice non assegna ruoli e non apre le quattro chiavi; niente toast di successo senza risposta positiva.

### Verifiche

Eseguite: lettura del codice di utenti, dashboard, foto, suggerimenti, recensioni, itinerari, design system, sponsor e Centro di Controllo; una `SELECT` di catalogo su policy di `reviews`, `itineraries`, `suggestions`, `photo_submissions`, `design_system_rules`, `sponsor_requests`.

Non eseguite: test, browser, JWT, scritture, ruoli delle policy, rilettura delle policy di `global_settings`, corpo remoto del trigger e di `mutate_platform_feature_flag`, valori delle quattro chiavi.

### Piano da questo punto

1. Preparare, solo dopo autorizzazione, il file di sicurezza. Non applicarlo in questa attività.
2. Non preparare il file degli override finché le domande 1–6 non hanno risposta, oppure finché non si conferma che l’unico codice accendibile è `ADM-USR-VIEW` e che gli altri restano rifiutati dalla route.
3. Collegare un codice alla volta, prima il controllo reale e poi la casella. Per itinerari, recensioni, suggerimenti e design system il controllo è nella policy, non in Express.
4. La schermata per utente sostituisce le quattro colonne solo per i codici che la route accetta.

Regressioni da non introdurre nel file di sicurezza: città, sponsor, altre chiavi di `global_settings`, merge dei partner, lettura pubblica delle impostazioni non riservate.

### Criteri di accettazione aggiuntivi

- Nessuna casella modificabile per i quattro codici senza operazione e per quelli in attesa di decisione.
- `admin_all` continua a chiamare `GET /api/admin/profiles` anche senza `ADM-USR-VIEW` nel predefinito.
- Un inserimento diretto di recensione o itinerario non si considera protetto da un controllo presente solo nell’interfaccia.
- La policy foto non viene allargata. Se un intervento futuro la restringe al proprietario per la sola cancellazione, non passa da un codice concedibile a `admin_limited`.

## 30. Revisione 9 — verifica finale read-only del catalogo prima del file SQL di sicurezza

Data: 2026-10-16. Letture `SELECT` sul catalogo del progetto collegato, con la CLI ufficiale. Nessun file SQL è stato creato. Nessuna scrittura. `global_settings.value` non è stato letto. Nessun profilo è stato letto come dato. Nessun JWT. Nessun test.

### Verdetto

**A. PRONTO PER PREPARARE IL FILE SQL DI SICUREZZA.**

Il catalogo di oggi contiene le stesse sei policy di `global_settings` e le stesse quattro di `profiles` usate dal piano. Non c’è una policy permissiva aggiuntiva. Il trigger consente ancora il cambio a `is_td_admin` o al service role. Il file non è stato scritto in questa revisione e non va applicato senza una nuova autorizzazione. Il file degli override resta quello della revisione 8: non è pronto.

> **Il file è stato preparato nella revisione 10.** Non è stato applicato.

### `global_settings`

RLS attiva. FORCE RLS disattiva. Sei policy, tutte permissive. Nessuna restrittiva. Nessun altro nome.

| Policy | Comando | Ruoli | USING | WITH CHECK |
|---|---|---|---|---|
| `allow_authenticated_read_global_settings` | SELECT | `authenticated` | vero | — |
| `allow_public_read_global_settings` | SELECT | `anon` | vero | — |
| `global_settings_public_read` | SELECT | `anon`, `authenticated` | vero | — |
| `global_settings_read_policy` | SELECT | `anon`, `authenticated` | vero | — |
| `public_read_global_settings` | SELECT | `anon`, `authenticated` | vero | — |
| `global_settings_admin_write` | ALL | `authenticated` | `is_td_admin(auth.uid()) OR is_service_role()` | la stessa |

Le cinque letture sono ancora quelle da eliminare tutte. Una sola nuova lettura che escluda le quattro chiavi non basta finché una di queste resta.

Su tabella, `anon`, `authenticated` e `service_role` hanno SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER e MAINTAIN. Sulla colonna `value`, gli stessi tre ruoli hanno SELECT, INSERT, UPDATE e REFERENCES. Il file non revoca questi privilegi: `value` contiene anche le impostazioni pubbliche. MAINTAIN non era nominato nelle revisioni precedenti; non cambia il piano, perché il piano già non revoca i grant. Senza una policy di scrittura, il grant da solo non fa passare `anon`.

### `profiles` e funzioni

RLS attiva. FORCE RLS disattiva. Quattro policy, tutte permissive, tutte per `authenticated`. Nessun’altra.

| Policy | Comando | USING | WITH CHECK |
|---|---|---|---|
| `Allow read profiles` | SELECT | vero | — |
| `profiles_select_own` | SELECT | `auth.uid() = id` | — |
| `profiles_insert_own` | INSERT | — | `auth.uid() = id` |
| `profiles_update_own` | UPDATE | `auth.uid() = id` | `auth.uid() = id` |

Non c’è una policy di aggiornamento di tutte le righe. Non c’è una policy di DELETE. I grant di tabella e della colonna `role` esistono per i tre ruoli, come per `global_settings`. Non si revocano e non si aggiunge un aggiornamento generale.

Trigger presenti, e solo questi due: `tr_generate_referral_code` prima dell’inserimento; `trg_profiles_guard_role_change` prima dell’aggiornamento di `role`, che esegue `profiles_guard_role_change()`.

La funzione rifiuta se il ruolo nuovo è diverso dal vecchio e il chiamante non è `is_service_role()` né `is_td_admin(auth.uid())`. È ancora il comportamento da sostituire. Non distingue `admin_all` da `admin_limited`.

`is_td_admin` è `SECURITY DEFINER` e accetta `admin_all` e `admin_limited`. Non va modificata. `is_admin_all` è `SECURITY DEFINER` e accetta solo `admin_all`. `is_service_role` non è `SECURITY DEFINER` e legge il claim `role` del JWT. Le tre funzioni sono quelle che il piano usa già.

### Confronto con il piano

Nessuna divergenza che cambi il file. Il file deve ancora:

- eliminare le cinque policy di lettura, per nome;
- creare una lettura per `anon` e `authenticated` che escluda `partner_integrations`, `prompt_city_audit`, `prompt_people_suggest` e `prompt_system_header`;
- sostituire `global_settings_admin_write` così un JWT `authenticated`, anche `admin_all`, non scrive quelle quattro chiavi, e le altre restano a `is_td_admin` o al service role;
- sostituire il corpo del trigger: blocco se il ruolo vecchio o il nuovo è `admin_all` o `admin_limited`, salvo `is_admin_all(auth.uid())` o `is_service_role()`;
- lasciare passare `business`;
- non aprire l’aggiornamento di tutte le righe di `profiles`;
- non revocare i grant di `value`;
- non toccare le route di città e profili.

`rolbypassrls` del service role non è stato riletto in questa revisione. Resta il fatto della revisione 3. La lettura autorizzata delle quattro chiavi continua a essere Express, non PostgREST.

Prima di applicare, non prima di preparare il testo, i nomi vanno riletti un’altra volta: questa fotografia è del 2026-10-16. Il rollback che ricrea le policy attuali riapre la lettura delle quattro chiavi e l’auto-promozione.

### Non eseguito

Nessuna scrittura, nessuna migrazione, nessun test, nessun browser, nessun JWT, nessuna lettura di `value`, nessuna prova del trigger su una riga. Il file degli override e le sei domande della revisione 8 restano aperti e non entrano in questo file.

## 31. Revisione 10 — preparazione e verifica statica del file SQL di sicurezza

Data: 2026-10-16. È stato creato un solo file locale. Il database remoto non è stato modificato. Il file non è stato applicato. Non sono stati eseguiti `supabase db push`, `supabase migration up`, né query di scrittura. Codice applicativo, test, configurazioni, matrice degli override, build e deploy non sono stati toccati.

### File

`supabase/migrations/20261016100000_security_global_settings_and_role_trigger.sql`

Il timestamp è successivo a `20261013181000`, l’ultima migrazione già presente. Il nome non coincide con nessun altro file della cartella.

### Oggetti che la migrazione sostituisce

| Oggetto | Operazione | Requisito della revisione 9 |
|---|---|---|
| Le cinque policy di lettura | `DROP` per nome | Sì. Senza quelle, una lettura nuova non si somma a `USING (true)` |
| `global_settings_read_non_reserved` | `SELECT` per `anon` e `authenticated`, `key` fuori dalle quattro chiavi | Sì. Le altre chiavi restano leggibili |
| `global_settings_admin_write` | Sostituita. `USING` e `WITH CHECK` uguali: chiave non riservata e `is_td_admin` o `is_service_role` | Sì. Un JWT `authenticated`, anche `admin_all`, non scrive le quattro chiavi |
| `profiles_guard_role_change` | Corpo sostituito. Il trigger esistente non è stato ricreato: chiama già questa funzione | Sì, con la precisazione sotto |
| `is_td_admin`, `is_admin_all`, `is_service_role` | Non toccate | Sì |
| Grant, policy di `profiles`, route, valori | Non toccati | Sì |

`activate_sponsor_from_request` nell’ultima migrazione locale, `20260717140000_sponsor_phase6_governance_audit.sql`, assegna `role = 'business'` dopo il controllo `is_td_admin`. Non è stata modificata.

### Trigger

Se il ruolo vecchio o il nuovo è `admin_all` o `admin_limited`, il cambio passa solo con `is_admin_all(auth.uid())` o `is_service_role()`. `admin_limited` non passa.

Se nessuno dei due ruoli è privilegiato, resta il controllo di oggi: `is_td_admin` o `is_service_role()`. Serve perché `profiles_update_own` lascia aggiornare la propria riga. Senza questo ramo un utente ordinario potrebbe assegnarsi `business`. Lo sponsor ordinario continua: il ruolo nuovo è `business`, il chiamante è `is_td_admin`, il profilo di partenza non è un amministratore. Se il profilo è già `admin_all` o `admin_limited`, il primo ramo rifiuta il degrado fatto da `admin_limited`.

### Controlli statici eseguiti

- Le cinque `DROP` precedono la policy nuova. Nel file non resta un `USING (true)` eseguito.
- La lettura esclude le quattro chiavi con `key <> ALL`.
- La scrittura ripete la stessa esclusione in `USING` e in `WITH CHECK`. La policy è `TO authenticated`: non apre una scrittura al browser oltre quel ruolo.
- Non ci sono `GRANT`, `REVOKE`, `INSERT`, `UPDATE` di dati, né policy nuove su `profiles`.
- Il trigger esistente non è stato eliminato. La funzione che esegue è sostituita.
- Il rollback è solo in commento, dopo `COMMIT`. Non fa parte dell’esecuzione. Il commento dice che ricreare le policy riapre le quattro chiavi e che il trigger precedente riapre l’auto-promozione.
- Nessuna migrazione precedente è stata modificata.

### Non verificato

Il file non è stato applicato e non è stato eseguito su un database. Non ci sono prove con JWT. Il catalogo non è stato riletto in questa revisione: la fotografia resta quella della revisione 9, la stessa mattina. Se nel frattempo è comparsa un’altra policy di lettura con condizione vera, il `DROP` dei cinque nomi non la toglie. `rolbypassrls` del service role non è stato riletto: la continuità di Express dipende da quel fatto della revisione 3. L’effetto dello sponsor e dell’auto-promozione è dedotto dal testo, non da un aggiornamento di prova.

> **Catalogo riletto nella revisione 11**, lo stesso giorno. Le sei policy sono ancora le stesse. Il file resta non applicato.

### Stato

Il file è pronto per la revisione umana. Non è pronto per essere applicato finché quella revisione non lo autorizza, e finché i nomi delle policy non vengono riletti subito prima dell’applicazione. La matrice degli override resta fuori.

Prossima attività: rivedere il file SQL prima di decidere se autorizzarne l’applicazione.

## 32. Revisione 11 — controllo del file SQL di sicurezza

Data: 2026-10-16. File esaminato: `supabase/migrations/20261016100000_security_global_settings_and_role_trigger.sql`. Il commento che cita la revisione 9 resta corretto: è la fotografia su cui il file è stato scritto. Questa revisione l’ha ricontrollata. Il file SQL non è stato modificato: non è emerso un difetto. Stato di applicazione: **NON APPLICATA**.

### Classificazione

**Accettabile.** I controlli architetturali e logici sul testo e sul catalogo non hanno trovato un blocco. Non è una prova di esecuzione.

### Catalogo remoto, sola lettura

Sei policy su `global_settings`, le stesse della revisione 9. Tutte permissive. Nessuna settima policy. Le cinque letture hanno ancora `USING (true)`. `global_settings_admin_write` è `ALL` per `authenticated`, con `is_td_admin` o `is_service_role` in `USING` e `WITH CHECK`. Nessuna vista la cui definizione nomini `global_settings`.

Il trigger `trg_profiles_guard_role_change` è abilitato (`tgenabled` origin). È `BEFORE UPDATE OF role`, per ogni riga, ed esegue `profiles_guard_role_change()`. L’altro trigger, `tr_generate_referral_code`, è prima dell’inserimento e non aggiorna il ruolo. Sostituire il corpo della funzione è sufficiente: il trigger già la chiama.

`rolbypassrls` e il vincolo `NOT NULL` di `global_settings.key` non sono stati riletti in questa revisione. Una chiave nulla, se esistesse, non passerebbe `key <> ALL`: la riga non uscirebbe. Non è stato confermato che il catalogo vieti il nullo.

### Logica del file, statica

Le cinque `DROP` precedono la nuova lettura. Nel repository l’unica policy di lettura creata da una migrazione è `global_settings_public_read`, in `20260530120000_security_governance_hardening_phase1.sql`. Le altre quattro esistono sul remoto e non nel repository: il `DROP` per nome le copre, ed è quello che serve. Dopo il `DROP` non resta, nel file, una policy permissiva con condizione vera che si sommi in OR.

`global_settings_read_non_reserved` esclude le quattro chiavi per `anon` e `authenticated`. `global_settings_admin_write` è ancora `FOR ALL` e ancora solo per `authenticated`, come prima. Per le chiavi non riservate la condizione è la stessa di prima. Per le quattro chiavi `USING` e `WITH CHECK` falliscono, quindi un JWT `authenticated` non le legge da questa policy, non le inserisce, non le aggiorna e non le cancella. Cambiare la chiave di una riga pubblica verso una delle quattro fallisce in `WITH CHECK`. Una riga già riservata non è visibile alla policy, quindi non si rinomina dal browser. Non ci sono `GRANT` né `REVOKE`.

`GET` e `PUT /api/admin/partner-integrations` usano `requireOwner` e poi `supabaseAdmin` (`admin.routes.ts`). Quel percorso non passa da queste policy. Non è stato rieseguito.

### Trigger, per transizione

`is_service_role()` legge il claim `role` del JWT. Non diventa vera solo perché la funzione è `SECURITY DEFINER`. `auth.uid()` resta il chiamante.

| Transizione | Chi passa | Perché |
|---|---|---|
| Ruolo ordinario → `admin_all` o `admin_limited` | `admin_all` o service role | Il ruolo nuovo è privilegiato |
| `admin_limited` o `admin_all` → ruolo ordinario | `admin_all` o service role | Il ruolo vecchio è privilegiato. `admin_limited` non passa |
| `admin_limited` ↔ `admin_all` | `admin_all` o service role | Entrambi i lati sono privilegiati |
| Ruolo ordinario → altro ruolo ordinario, compreso `business` | `is_td_admin` o service role | Stesso controllo di oggi. Un utente ordinario no |
| Aggiornamento senza cambio di ruolo | Chiunque arrivi al trigger | Ritorno immediato, nessun effetto sul ruolo |

Un utente non si promuove: la propria riga arriva al trigger grazie a `profiles_update_own`, e il ramo privilegiato lo rifiuta. `admin_limited` non modifica un ruolo privilegiato. Il service role passa da `is_service_role()`.

### Sponsor

Percorso nel codice: `useSponsorOperations` chiama `activateSponsorFromRequestAsync`, che esegue `supabase.rpc('activate_sponsor_from_request')` con il client dell’utente, non con il service role. L’ultima definizione nel repository è `20260717140000_sponsor_phase6_governance_audit.sql`: se il JWT non è service role, il chiamante deve essere `is_td_admin`; poi `UPDATE profiles SET role = 'business'`. La funzione è `SECURITY DEFINER`, quindi aggira la policy della propria riga, ma il trigger vede comunque `auth.uid()` del chiamante. `is_service_role()` è falsa. Se il profilo non è già `admin_all` o `admin_limited`, il ramo ordinario lascia passare `admin_limited` perché è `is_td_admin`. Se il profilo è già privilegiato, il ramo nuovo rifiuta il degrado. Nessuna migrazione successiva sostituisce questa funzione. Non è stato eseguito un test.

### Rollback

Il blocco è commentato, dopo `COMMIT`, e dice che non è un annullamento automatico. Ricrea le cinque letture con condizione vera, la scrittura precedente e il corpo precedente della funzione. Non ricrea il trigger, perché la migrazione non lo elimina. Ripristinare quel testo riapre la lettura delle quattro chiavi e l’auto-promozione. Non è stato eseguito.

### Non eseguito

Applicazione, JWT, prova dello sponsor, prova di scrittura PostgREST, rilettura di `rolbypassrls` e del `NOT NULL` sulla chiave. La matrice degli override resta fuori.

> **Chiuso per questi due punti dalla revisione 12.** `attnotnull` è vero e `rolbypassrls` di `service_role` è vero. Il resto di questo elenco resta non eseguito.

### Prima di applicare

Rileggere i nomi delle policy un’ultima volta, nel momento dell’applicazione. Autorizzazione esplicita. Non applicare il rollback insieme al file.

## 33. Revisione 12 — vincolo della chiave e bypass del service role

Data: 2026-10-16. Perimetro: `public.global_settings.key` e l’attributo `rolbypassrls` del ruolo `service_role`. Una sola `SELECT` sul catalogo del progetto collegato. Nessuna scrittura. `global_settings.value` non è stato letto. Il file SQL non è stato modificato. Stato della migrazione: **NON APPLICATA**.

### Query eseguita

`pg_attribute.attnotnull` e il tipo della colonna `key`; i vincoli di tabella che includono `key`; `pg_roles.rolbypassrls` per il ruolo `service_role`.

Non è la rilettura delle policy della revisione 11. Quelle restano la fotografia delle sei policy e del trigger.

### Risultati

| Controllo | Risultato | Fonte |
|---|---|---|
| `public.global_settings.key` | `attnotnull` vero. Tipo `text` | Catalogo remoto |
| Vincolo sulla stessa colonna | `PRIMARY KEY (key)` | Catalogo remoto |
| `service_role.rolbypassrls` | vero | Catalogo remoto |

Una riga con `key` nulla non è ammessa dallo schema effettivo. Il caso `NULL <> ALL` non si presenta. La condizione del file non va cambiata.

`rolbypassrls` è l’attributo PostgreSQL del ruolo. Non è il claim JWT, non è `is_service_role()` e non è l’effetto di `SECURITY DEFINER`. Con questo attributo vero, il client amministrativo non è soggetto alle policy di `global_settings`. Le route `GET` e `PUT /api/admin/partner-integrations` chiamano ancora `requireOwner` e poi `supabaseAdmin` (`admin.routes.ts`, righe 370–372 e 395). È una lettura del codice, non una richiesta eseguita.

### Coerenza con il file, senza nuove prove

Restano quelli della revisione 11: le cinque policy sono eliminate prima della nuova; le quattro chiavi sono escluse in lettura e in scrittura; le altre chiavi tengono `is_td_admin` o `is_service_role`; il trigger separa i ruoli privilegiati da quelli ordinari; `activate_sponsor_from_request` non è nel file; il rollback è commentato. Nessuno di questi punti è stato rieseguito sul database.

### Classificazione

**Accettabile.** Le due lacune hanno un risultato di catalogo. Non è emerso un difetto. Non sono stati eseguiti test, JWT, né l’applicazione.

Prima di applicare restano l’autorizzazione esplicita e un’ultima lettura dei nomi delle policy in quel momento.

## 34. Revisione 13 — allineamento al codice del 16 ottobre, ore 16:55

Questa revisione aggiorna solo questo documento. Non modifica codice, test, migration o database. Non riesegue i test. I conteggi sotto sono quelli dell’ultima esecuzione documentata, avvenuta dopo l’ultima scrittura dei file interessati e prima di questa revisione. Non sono una nuova esecuzione.

Le sezioni 4, 5, 7 e le revisioni 3 e 4 contenevano due affermazioni poi superate: il profilo si creava con `insert`, e `prompt_system_header` non compariva nel codice. Quei passaggi restano come storia e sono segnati. Lo stato vigente è questa sezione.

### Codice presente

`src/services/settingsService.ts` definisce `SETTINGS_KEYS.PROMPT_SYSTEM_HEADER`. `BLOCKED_GENERIC_WRITE_KEYS` contiene `partner_integrations`, `prompt_city_audit`, `prompt_people_suggest` e `prompt_system_header`. `getSetting` restituisce `null` per le tre chiavi prompt. `saveSetting` rifiuta il percorso generico. `POSTGREST_PUBLIC_SETTING_KEYS` non include `partner_integrations` né i prompt.

`PartnerIntegrationsPanel.tsx` legge e scrive con `GET` e `PUT /api/admin/partner-integrations`. Il corpo del salvataggio è `{ value }`. I campi password restano vuoti in interfaccia. La conservazione di un segreto vuoto, nullo o fatto di spazi non è garantita dal pannello: la fa `mergePartnerSecrets` sul server. Una risposta tardiva non sovrascrive l’editor se `dirty` è vero. Un esito HTTP ambiguo o un 5xx non viene presentato come salvataggio certo. Il browser non è stato aperto.

`src/domain/partners/partnerCredentials.ts` tratta come segreti solo `access_key`, `secret_key` e `api_key`. Il tipo `PartnerIntegration` prevede, dentro `api_config.credentials`, `access_key`, `secret_key`, `associate_tag` e `marketplace`. `api_key` non è in quel tipo; è comunque rimosso se presente. Non risultano nel dominio partner `client_secret`, `private_key` o `password` come campi di credenziale. `redactPartnerSecrets` toglie ogni oggetto `credentials` e i tre nomi a qualsiasi profondità. `redactPartnerSecretsForAdmin`, dentro `credentials`, copia i campi non segreti passando il valore da `walkAdmin`. `mergePartnerSecrets` ricopia `api` e `credentials` se il payload li omette o li manda nulli, e conserva il segreto salvato se il nuovo valore è vuoto o solo spazi. Sugli array, la prima riga con lo stesso `id` fornisce il segreto. Il valore partner usato dal pannello è un oggetto per provider, non un array.

`server/routes/admin.routes.ts`, dopo `createUser`, aggiorna `profiles` per l’id Auth. I campi sono `email`, `name`, `role`, `status` e `is_test_account`. `referral_code` non è nel payload. Se l’aggiornamento torna un errore, la risposta è 500 e non c’è un inserimento. Se non trova righe, inserisce gli stessi campi più `xp`, senza `referral_code`. Un `23505` su quell’inserimento è 409. L’utente Auth non viene cancellato. Non è un `upsert`. Il catalogo remoto, letto in sola lettura in questa sessione e non ripetuto qui, mostra `on_auth_user_created` che esegue `handle_new_user` e `UNIQUE (referral_code)`. Quella lettura non è stata rifatta per questa revisione.

`server/routes/bootstrap.routes.ts` seleziona colonne esplicite. `partner_integrations` è in `PUBLIC_SETTING_KEYS` e passa da `redactPartnerSecrets` prima della risposta. Lo stesso fa `content.routes.ts`. `generation_logs` è aggiunto solo se `readTdAdmin()` riconosce `admin_all` o `admin_limited`. Le route città e `GET /profiles` amministrative restano aperte a entrambi, come già deciso. I due `.or()` degli sponsor sono due chiamate. Nella `postgrest-js` installata, `or` fa `searchParams.append`. Non è stata eseguita la query contro le righe sponsor. Il commento nel file cita il confronto con `information_schema` del 16 ottobre: in quell’esecuzione le colonne selezionate per città, sponsor, profili, messaggi, livelli e design risultavano presenti. Non è stata ripetuta adesso.

`GET` e `PUT /api/admin/partner-integrations` chiamano `requireOwner`. Solo `admin_all`. Il mock di `adminPartnerRoutes.test.ts` accetta solo `test-token` e `limited-token`. Il commento nel test dice che non è una verifica della firma JWT.

### Test documentati, non rieseguiti in questa revisione

Ultima esecuzione documentata, Node v24.13.0, dopo l’ultima scrittura dei file (l’ultima è `adminPartnerRoutes.test.ts` alle 16:04). Questa revisione non li ha rilanciati. Le date di scrittura dei file, rilette prima di questo aggiornamento, coincidono con quelle di allora.

| Controllo | Comando documentato | Exit | Esito |
|---|---|---|---|
| Credenziali e link | `node --import tsx --test server/domain/partnerCredentials.test.ts` | 0 | 12 pass, 0 fail, 0 skip |
| Route admin | `node --experimental-test-module-mocks --import tsx --test server/routes/adminPartnerRoutes.test.ts` | 0 | 30 pass, 0 fail, 0 skip |
| Cache | `node --experimental-test-module-mocks --import tsx --test server/services/settingsService.cache.test.ts` | 0 | 1 pass, 0 fail, 0 skip |
| Biome sugli otto file di codice | `npx biome check` su pannello, settings, credenziali, test credenziali, admin, bootstrap, test admin, test cache | 0 | nessun errore |
| Typecheck server | `npx tsc -p tsconfig.server.json --noEmit` | 0 | nessun errore |

Conteggi precedenti, non più attuali: 11 e poi 12 per le credenziali; 26, poi 27, poi 30 per le route admin. Il 30 include i casi del trigger simulato. L’1 della cache non è cambiato.

Il typecheck frontend, in un’esecuzione precedente e non ripetuta, è uscito con codice 2 per errori fuori da questi file. La build `npm run build` è stata eseguita una volta, exit 0, e ha scritto `dist/`. Non è stata rieseguita. Non è una prova nuova.

I test admin sono mock. Non provano il trigger reale, la firma JWT né l’atomicità di due creazioni. Il test di concorrenza fa trovare il profilo alla seconda lettura. Non è un lock sul database.

### Migration

`supabase/migrations/20261016100000_security_global_settings_and_role_trigger.sql` è nel repository locale. Non risulta applicata. Accettare il file non attiva le policy sul database. Finché non è applicata e verificata, le cinque letture `USING (true)` descritte nelle revisioni precedenti restano lo stato remoto conosciuto. Prima di applicarla servono un’autorizzazione esplicita e una nuova lettura dei nomi delle policy in quel momento.

> **Superato dalla revisione 14.** Il file è stato applicato dall’SQL Editor e registrato con `migration repair`. Il catalogo successivo non contiene più le cinque letture. Questa frase resta come stato delle 16:55.

### Stato del pacchetto

**Codice.** La diagnosi di chiusura del 16 ottobre ha classificato come accettabili otto file: `PartnerIntegrationsPanel.tsx`, `settingsService.ts`, `partnerCredentials.ts`, `partnerCredentials.test.ts`, `admin.routes.ts`, `bootstrap.routes.ts`, `adminPartnerRoutes.test.ts` e `supabase/migrations/20261016100000_security_global_settings_and_role_trigger.sql`. `settingsService.cache.test.ts` era già stato classificato accettabile nell’audit immediatamente precedente, con 1 test superato. Questa è la classificazione documentata, non una garanzia che non esistano altri difetti.

**Documentazione.** Questa revisione sostituisce le descrizioni superate. Lo storico delle revisioni 1–12 resta.

**Database.** Il file SQL è locale. Le protezioni che descrive non sono attive finché l’applicazione non è verificata.

> **Superato dalla revisione 14** per gli oggetti di catalogo. L’effetto con un JWT non è stato rieseguito.

**Fuori perimetro.** `src/services/userService.ts`, funzione `registerUser`, inserisce ancora il profilo dopo la signup. Non va modificato in questa attività. Lo stesso trigger remoto può rispondere `23505` su quell’inserimento. È un punto separato.

**Verifiche non eseguite, e non trasformate in difetti.** Browser del pannello. Creazione utente reale. Query sponsor eseguita contro le righe. Contenuto di `variables` e `ui_config`. Applicazione della migration. Typecheck frontend e build non sono stati ripetuti in questa revisione.

> L’applicazione della migration è stata verificata sul catalogo nella revisione 14. Le altre voci di questo elenco restano non eseguite.

## 35. Revisione 14 — stato del 16 ottobre, ore 17:32

> **Superata, per l’architettura della matrice, dalla revisione 15.** Restano validi il catalogo di `20261016100000`, le protezioni partner e le regole di ruolo. Non restano validi: i predefiniti solo in `ROLE_PERMISSIONS`, l’allowlist limitata a `ADM-USR-VIEW`, e il rifiuto di persistere gli altri codici. Il proprietario ha approvato il requisito C.

Non modifica codice, test, SQL, database né Git. Le sezioni 1–34 restano. Dove parlano di migration non applicata, di cinque letture `USING (true)` ancora presenti, o di trigger che tratta `admin_limited` come autorizzato sui ruoli privilegiati, quel testo è lo stato precedente.

SHA-256 del file `supabase/migrations/20261016100000_security_global_settings_and_role_trigger.sql`, calcolato sul file locale senza normalizzarlo: `31850b575c61f1f1880fda93e4bfac2bcac8f4b00da8024b9a8915f43344c758`.

### 35.1 Sintesi

Le protezioni Express dei partner e la migrazione di `global_settings` e del trigger dei ruoli sono nel repository e, per gli oggetti di catalogo, sul database collegato. La matrice in **Utenti & Permessi → Matrice Permessi** non è un sistema di autorizzazione. Mostra quattro colonne di ruolo, scrive un array in memoria e mostra un toast «SALVATO». Nessuna route legge quei codici. `hasPermission` non ha chiamanti.

Il passo di sviluppo successivo è uno solo: override per utente, persistiti, applicati dal server solo sui codici che hanno già un’operazione protetta. I codici senza operazione restano visibili come non operativi. Non si salva la matrice per ruolo.

### 35.2 Stato verificato

| Elemento | Evidenza | Classificazione |
|---|---|---|
| Policy `global_settings` dopo `20261016100000` | Catalogo letto in sola lettura il 16 ottobre: due policy permissive, quattro chiavi escluse in `USING` e, per la scrittura, anche in `WITH CHECK`. Le cinque letture vecchie assenti. RLS attiva, non forzata. Nessuna view sulla tabella | ACCETTABILE sugli oggetti. NON VERIFICATO con JWT anonimo o autenticato |
| `profiles_guard_role_change()` | Corpo remoto uguale al file. `SECURITY DEFINER`. `search_path` `public, pg_temp`. Trigger `trg_profiles_guard_role_change` `BEFORE UPDATE OF role`, abilitato | ACCETTABILE sul corpo. NON VERIFICATO su profili reali |
| `is_service_role()` | Non è `SECURITY DEFINER`. Vera solo se `request.jwt.claims` ha `role` = `service_role` | ACCETTABILE come definizione. NON VERIFICATO sulla chiamata Express |
| `service_role` | `rolbypassrls` vero. `supabaseAdmin` è `createClient` con la chiave service role (`server/supabaseAdmin.ts` righe 16–19) | Dedotto: PostgREST di solito imposta il claim. Non osservato con una richiesta |
| Partner Express | `requireOwner` in `admin.routes.ts` righe 61–71. GET e PUT alle righe 384 e 409 | ACCETTABILE sul codice. I test sono mock |
| Creazione utenti | Update per id, senza `referral_code`. `creatableAccountRoles.ts` | ACCETTABILE sul codice. NON VERIFICATO su Auth reale |
| Matrice | `AdminRoleManager.tsx` e `ROLE_PERMISSIONS` in `userService.ts` righe 12–35 | DA CORREGGERE: il toast afferma un salvataggio che non esiste |
| Override per utente | `customPermissions` è un campo del tipo `User` e non è scritto né letto dal database | NON IMPLEMENTATO |
| Cinque migrazioni del 12 e 13 ottobre | `migration list`: remote vuoto | FUORI SCOPE. Non applicarle insieme agli override |

`supabase migration list --linked`, nella stessa giornata e prima di questa revisione, mostra `20261016100000` locale e remoto. Restano solo locali: `20261012190000`, `20261012191000`, `20261012193000`, `20261013180000`, `20261013181000`. Non è stato rieseguito il comando in questa revisione documentale. Non è stata rieseguita la `SELECT` di catalogo. L’identità byte-per-byte dello script incollato nell’SQL Editor non è dimostrabile: si confrontano gli oggetti risultanti.

### 35.3 Decisioni ancora valide

Restano approvate, e questa revisione non le riapre:

- Quattro chiavi riservate: `partner_integrations`, `prompt_city_audit`, `prompt_people_suggest`, `prompt_system_header`. Solo `admin_all` più il service role di Express le scrivono. Un JWT `authenticated`, anche `admin_all`, non le scrive da PostgREST.
- Nessun `REVOKE` sulla colonna `value`.
- `is_td_admin` continua a riconoscere `admin_all` e `admin_limited`. `is_admin_all` solo `admin_all`. Non si modificano.
- Ruoli privilegiati (`admin_all` o `admin_limited` come valore vecchio o nuovo) solo `is_admin_all` o `is_service_role`. I passaggi ordinari, incluso verso `business`, restano `is_td_admin` o service role.
- Lo sponsor che assegna `business` resta. Se il bersaglio è già privilegiato, il trigger rifiuta.
- Città e `GET /profiles` amministrative restano aperte a entrambi gli amministratori.
- Due salvataggi partner contemporanei: vince l’ultimo valido. Nessuna UI di conflitto.
- `admin_limited` amministra i permessi funzionali degli altri utenti, non i propri. `admin_all` anche i propri. Gli altri ruoli no. Il ruolo del chiamante si legge dal profilo, non dal payload.
- La matrice non cambia `profiles.role` e non apre le quattro chiavi.
- `registerUser` è fuori da questo perimetro.

### 35.4 Open point

| Punto | Stato al 16 ottobre, revisione 14 |
|---|---|
| PA-SEC-001 lettura delle quattro chiavi | Oggetti di catalogo chiusi. JWT non provato. NON VERIFICATO sull’effetto |
| PA-SEC-002 scrittura `admin_limited` delle quattro chiavi | La policy di scrittura le esclude per ogni `authenticated`. JWT non provato |
| PA-SEC-003 auto-promozione | La funzione rifiuta il ramo privilegiato se il chiamante non è `admin_all` né service role. Non eseguito su una riga |
| PA-SEC-004 concorrenza partner | Decisione chiusa: ultimo salvataggio. Non è un difetto aperto |
| PA-SEC-005 cache malformata | Codice e test simulato. ACCETTABILE sul test documentato, non rieseguito qui |
| PA-SEC-006 segreti Express | Redazione e `requireOwner`. ACCETTABILE sul codice e sui mock documentati |
| PA-SEC-007 perdita di `api` | `mergePartnerSecrets`. ACCETTABILE sul test documentato |
| PA-SEC-008 `image_status` | La view `seo_city_routes` letta il 16 ottobre non ha quella colonna. Il dettaglio legge `cities`. Non è una regressione dimostrata della select esplicita |
| PA-SEC-009 `referral_code` | Unico sul remoto, da catalogo precedente non ripetuto qui. La route admin non lo scrive. `registerUser` sì: FUORI SCOPE |
| PA-SEC-010 bundle | `npm run build` è uscito 0 una volta e ha scritto `dist/`. Non ripetuto. `app.js` non è stato ricostruito in questa revisione. D-07 resta aperto per il deploy |
| PA-SEC-011 typecheck frontend | Exit 2 precedente, fuori da questi file. Non ripetuto |
| PA-SEC-012 `variables` e `ui_config` | Colonne presenti. I valori non sono stati letti. NON VERIFICATO |
| D-05 `associate_tag` nel bootstrap | Aperto. Nessun consumatore pubblico trovato. Proposta invariata: tenerlo fuori |
| D-07 build al deploy | Aperto. Non eseguire la build in questo ciclo di permessi |
| Domande 1–6 della revisione 8 | Ancora senza risposta del proprietario. Vedere 35.14 |
| Browser del pannello partner | NON VERIFICATO |
| Creazione utente reale e sponsor sulle righe | NON VERIFICATO |
| Matrice operativa | NON IMPLEMENTATO |

### 35.5 Matrice permessi — stato reale

Percorso UI: `UserManagementView` (`src/components/admin/views/UserManagementView.tsx` righe 38–41 e 63) monta `AdminRoleManager` nel tab «Matrice Permessi». Il titolo della pagina è «Utenti & Permessi».

1. **UI.** Quattro colonne: `admin_all`, `admin_limited`, `business`, `user`. `guest` è nel tipo e nei predefiniti, non nella tabella. Il lucchetto è solo sul bottone (`AdminRoleManager.tsx` righe 119–130): non si toglie `ADM-USR-FULL` a `admin_all`; chi non è `admin_all` non tocca le colonne `admin_all` e `admin_limited`. Le colonne `business` e `user` restano modificabili da chiunque apra il tab. Il testo dice «salvate automaticamente» e il toast aggiunge «SALVATO» (righe 54–56 e 82–84).
2. **Dati.** `updateRolePermission` (`userService.ts` righe 746–763) riassegna `ROLE_PERMISSIONS`, una variabile del modulo. Non c’è `insert`, `update` né `fetch`. Un refresh ricostruisce i predefiniti delle righe 12–35.
3. **API.** Nessuna route di permessi.
4. **Chiamante.** Il tab non verifica il ruolo sul server. Il lucchetto legge `currentUser.role` passato dal client.
5. **Applicazione.** `hasPermission` (righe 727–736) non ha import nel repository. `customPermissions` non è assegnato in `mapProfileToUser`.
6. **Test.** Nessun test di `AdminRoleManager`, di `hasPermission` o di `updateRolePermission`.

Classificazione: **DA CORREGGERE** come interfaccia che dichiara un salvataggio falso. **NON IMPLEMENTATO** come autorizzazione per utente.

### 35.6 Inventario dei tredici codici

Predefiniti in `userService.ts` righe 12–35. Nessuno è letto da una route. «Persistenza» è sempre: solo memoria di processo, persa al refresh.

| Codice | Significato nel tipo e nella descrizione | Predefinito | Operazione trovata | Controllo server che legge il codice | Per renderlo operativo | Dipendenza |
|---|---|---|---|---|---|---|
| `ADM-USR-FULL` | Ban e ruoli nel tipo; crea, modifica, elimina nella descrizione | `admin_all` | Sospensione e cancellazione tentate da `AdminUserManager` via `updateUser` e `deleteUser` sul client (`userService.ts` 666–701). Creazione è `POST /api/admin/create-user`, che usa `creatableAccountRoles`, non questo codice | Nessuno | Non collegarlo a creazione e ruoli. Sospensione e cancellazione richiedono una route nuova: oggi `profiles_update_own` riguarda la propria riga e non c’è policy di delete per l’amministratore. Domanda 1 | Domanda 1. Il trigger dei ruoli resta fuori |
| `ADM-USR-VIEW` | Lista utenti | `admin_limited` | `GET /api/admin/profiles` e `fetchAdminProfiles` | `readTdAdmin`: entrambi gli amministratori. Il codice non è letto | Stessa GET. Vero se vale il codice oppure `ADM-USR-FULL`, così `admin_all` non perde la lista. Il predefinito di `admin_limited` resta acceso. Un override `granted = false` è l’unico modo per togliergliela | Tabella override e allowlist. Non cambia il comportamento finché non esiste una riga di negazione |
| `ADM-CNT-FULL` | Gestione contenuti completa | `admin_all` | Nessuna operazione distinta da città e POI già aperte a entrambi gli amministratori | Nessuno | Resta spento. Accenderlo restringerebbe città e POI senza una decisione | Decisione esplicita. Non inventare un ambito |
| `ADM-CNT-MOD` | Moderazione | `admin_all`, `admin_limited` | Foto e testi nel pannello. Policy foto, da catalogo della revisione 8, `FOR ALL` a `is_td_admin` | Nessuno che legga il codice | Resta spento finché cancellazione e stato condividono la stessa policy. Domanda 2 | Non allargare la policy |
| `ADM-SET-FULL` | Tutte le impostazioni | `admin_all` | Impostazioni Globali nascoste se non si è `admin_all`. Le quattro chiavi sono Express e service role. Le altre chiavi restano `is_td_admin` | Nessuno | Resta spento. Non è l’interruttore dei partner | `requireOwner` e la policy nuova restano |
| `ADM-LYT-EDIT` | Layout e design | `admin_all` | Design system. La revisione 8 ha trovato scritture aperte a `authenticated` | Nessuno | Resta spento finché quelle policy non sono chiuse. Domanda 3 | Intervento policy separato, non in questo ciclo |
| `ADM-STS-VIEW` | Statistiche | `admin_all`, `admin_limited` | Nessuna dashboard trovata che neghi i numeri in base a questo codice | Nessuno | Resta spento. Non presentare la casella come protezione | Nessuna |
| `ITN-PLAN-SELF` | Itinerari personali | `admin_all`, `admin_limited`, `business`, `user` | Inserimento itinerari. Policy della revisione 8 con controllo debole | Nessuno | Resta spento. Un controllo React non basta. Domanda 4 | Restringere la policy, se approvato, in un intervento proprio |
| `CNT-SGT-EDIT` | Suggerimenti | `admin_all`, `business`, `user`. Non `admin_limited` | Inserimento in `suggestions`, candidato non confermato | Nessuno | Resta spento. Domanda 5 | Se confermato, il predefinito che esclude `admin_limited` diventa anche il comportamento del database |
| `CMT-VOT` | Voto e community | `admin_all`, `business`, `user` | Recensioni. Policy della revisione 8 aperte | Nessuno | Resta spento. Domanda 4 | Come gli itinerari |
| `BIZ-REG-SELF` | Scheda business | `business` | `submitSponsorRequest` è un candidato, non una corrispondenza dimostrata | Nessuno | Resta spento. Domanda 6 | Lo sponsor che assegna `business` non è questo codice |
| `BIZ-REQ-FEAT` | Feature a pagamento | `business` | Stessa incertezza. Non può essere la stessa operazione di `BIZ-REG-SELF` | Nessuno | Resta spento | Domanda 6 |
| `BIZ-STS-VIEW` | Statistiche business | `business` | Nessuna lettura di statistiche business legata al codice | Nessuno | Resta spento | Nessuna |

### 35.7 Architettura conclusiva

Un solo sistema. I ruoli restano la fonte dei predefiniti, nel codice (`ROLE_PERMISSIONS`), non in una riga condivisa modificabile. Gli override sono righe per utente. L’assenza di riga significa eredità dal ruolo. Una riga dice `granted` vero o falso ed è l’origine mostrata in interfaccia. Cambiare un permesso non scrive `profiles.role`.

Calcolo, sul server, per un’operazione già protetta:

1. Il chiamante è il Bearer verificato da `readTdAdmin` o, per le operazioni non amministrative future, dall’utente della sessione. Il campo `role` del body è ignorato.
2. Il predefinito è quello del ruolo letto da `profiles`.
3. Se esiste un override per quella coppia utente-codice, sostituisce il predefinito.
4. `ADM-USR-FULL` effettivo implica la lettura utenti. Non serve un secondo codice acceso.
5. Un codice assente dall’allowlist è rifiutato in scrittura e non è consultato dalle route.

Allowlist del primo rilascio: solo `ADM-USR-VIEW`. Gli altri dodici compaiono in interfaccia come non operativi e la route li rifiuta. Non si persistono finché la domanda corrispondente non è chiusa e il controllo dell’operazione è nello stesso rilascio.

Amministrazione degli override, route Express con service role in lettura e scrittura della tabella nuova:

- `admin_all`: qualsiasi utente, incluso sé stesso.
- `admin_limited`: qualsiasi altro utente, non il proprio id.
- altri ruoli: 403.
- codice sconosciuto, id non valido, campo `role` nel payload: 400.
- questa route non esegue città, partner, ban o cambio ruolo.

`requireOwner`, le quattro chiavi, `creatableAccountRoles` e il trigger non leggono la tabella. Un override non diventa un modo per ottenere `admin_all`.

La schermata a quattro colonne va tolta o ridotta a sola lettura dei predefiniti, senza toast di salvataggio. Al suo posto, nella stessa sezione, si sceglie un utente già presente. L’id è il destinatario.

Schema, non ancora un file SQL. Nome proposto: `public.user_permission_overrides`.

- `user_id uuid not null` con chiave esterna verso `profiles(id)` `on delete cascade`.
- `code text not null` con vincolo sui tredici letterali, anche se la route ne accetta uno solo.
- `granted boolean not null`.
- chiave primaria `(user_id, code)`.
- nessun indice aggiuntivo oltre la primaria, finché le letture sono per `user_id`.
- RLS attiva. Nessuna policy per `anon` e `authenticated`. Nessuna policy di lettura per il browser. Express usa il service role, che aggira la RLS.
- non si aggiunge una funzione chiamabile dalle policy di recensioni o itinerari in questo rilascio.

Versione del file: successiva a `20261016100000`, per esempio `20261017120000`. Applicazione: solo quel file, dall’SQL Editor o con una query del file, poi `migration repair --status applied` di quella sola versione. Non usare `supabase db push` e non usare `migration up`: includerebbero le cinque migrazioni pendenti. Non modificare la cronologia di quelle cinque.

### 35.8 Route e operazioni amministrative

`server/routes/admin.routes.ts`. Ogni route passa da `readTdAdmin` (righe 74–92): Bearer, `auth.getUser`, ruolo letto da `profiles`. `admin_all` e `admin_limited` entrano. Gli altri ricevono 401.

| Route | Chi passa oltre `readTdAdmin` | Note |
|---|---|---|
| `POST /create-user` | entrambi, poi `canCreateAccountRole` | `admin_limited` solo `user`. `admin_all` anche `business`, `admin_limited`, `admin_all`. Service role. Non è un upsert |
| `PATCH /cities/:id/...` | entrambi | Stato, dettagli, manifest, badge, ordine home. Decisione: non restringere |
| `GET` e `PUT /partner-integrations` | solo `admin_all` (`requireOwner`) | Merge e redazione sul server |
| `GET /profiles` | entrambi | Elenco amministrativo. Non consulta i codici |

`updateUser` e `deleteUser` non passano da Express. Aggiornano o cancellano `profiles` con il client dell’utente. La policy nota è l’aggiornamento della propria riga. Non c’è una policy di delete per un amministratore sull’altrui riga. Sospensione e cancellazione di un altro utente non sono operazioni persistenti verificate. `canManageUser` (`AdminUserManager.tsx` righe 79–83) è solo interfaccia: `admin_limited` non agisce su `admin_all`.

Lo sponsor usa `activateSponsorFromRequestAsync` con il client dell’utente (`sponsorActivationService.ts`). La funzione SQL è `SECURITY DEFINER` e assegna `business`. Il trigger vede `auth.uid()`. Non è stato rieseguito.

`registerUser` (`userService.ts` circa 606–618) inserisce il profilo dopo `signUp` e mappa `23505` a nome utente occupato. Il trigger `handle_new_user` può già avere inserito la riga. Fuori scope.

### 35.9 Partner e credenziali

Classificazione del codice attuale: **ACCETTABILE**, nei limiti dei test mock documentati in revisione 13 (12, 30 e 1, non rieseguiti qui).

- Segreti trattati: `access_key`, `secret_key`, `api_key`. `redactPartnerSecrets` toglie `credentials` e quei nomi a qualsiasi profondità. La redazione amministrativa, dentro `credentials`, ricorre con `walkAdmin`.
- `mergePartnerSecrets` ricopia `api` e `credentials` se omessi o nulli, e tiene il segreto salvato se il nuovo valore è vuoto o solo spazi.
- `saveSetting` rifiuta `partner_integrations` e le tre chiavi prompt. `getSetting` restituisce `null` per i prompt.
- Il bootstrap include `partner_integrations` e poi redige. `content.routes.ts` fa lo stesso sulla GET pubblica.
- Il pannello non è stato aperto nel browser. NON VERIFICATO come comportamento visivo.
- La policy nuova chiude la lettura e la scrittura PostgREST delle quattro chiavi per `anon` e `authenticated`. L’effetto non è stato chiesto con un JWT. Il service role continua a leggerle e scriverle perché aggira la RLS: è il percorso Express, dopo `requireOwner`.

### 35.10 Migrazioni

| Versione | Stato | Uso |
|---|---|---|
| `20261016100000_security_global_settings_and_role_trigger` | Locale e remoto. Oggetti allineati al file | Non riapplicare. Il rollback commentato riapre le cinque letture e il trigger vecchio: non usarlo come annullamento cieco |
| `20261012190000` città | Solo locale | Fuori da questo ciclo |
| `20261012191000` sponsor | Solo locale | Fuori |
| `20261012193000` immagini POI | Solo locale | Fuori |
| `20261013180000` referral | Solo locale | Fuori |
| `20261013181000` reject sponsor | Solo locale | Fuori |
| Override, non scritto | Assente | Unico file SQL del ciclo permessi. Applicarlo da solo |

### 35.11 Rischi

- Un `db push` applicherebbe le cinque migrazioni pendenti insieme a qualsiasi file nuovo.
- Accendere `ADM-USR-FULL` con i predefiniti attuali toglierebbe a `admin_limited` il tentativo di sospensione, che oggi è solo interfaccia e comunque non persiste. Non accenderlo in silenzio.
- Accendere `ADM-CNT-FULL` o restringere città cambierebbe una decisione già chiusa.
- Il toast attuale fa credere che un permesso sia stato revocato sul server.
- `admin_all` dal browser non aggiorna il ruolo di un altro profilo. Il percorso che funziona è la creazione Express.
- Due creazioni concorrenti possono entrambe chiamare `createUser` se entrambe non vedono ancora il profilo. Il test mock non è un lock.
- JWT, browser e sponsor sulle righe restano non dimostrati. Non sono difetti del codice già accettato.

### 35.12 Piano unico di sviluppo

Un ciclo. Le fasi sono interne. Non si commissione un’altra audit prima di scrivere il codice, dopo che il proprietario ha risposto alle voci della sezione 35.14. Se risponde «i dodici codici restano spenti», il ciclo parte subito con l’allowlist di un solo codice.

**Fase A — togliere il falso salvataggio e preparare la lettura onesta.** Obiettivo: la matrice non dice più «SALVATO» per una variabile in memoria. File: `AdminRoleManager.tsx`, `UserManagementView.tsx`. Nessun file SQL. Dipendenza: nessuna. Rischio: chi usava il tab perde un controllo che non aveva effetto. Test: il componente non chiama `updateRolePermission` verso uno stato presentato come persistente; i predefiniti restano quelli delle righe 12–35. Completata quando il tab, o la sua sostituzione, distingue predefinito, override e codice non operativo.

**Fase B — tabella e route.** Obiettivo: persistenza e autorizzazione del chiamante, senza effetto sulle operazioni esistenti finché l’allowlist contiene solo codici già collegati. File nuovi: migrazione `20261017120000_user_permission_overrides.sql` (nome indicativo), route Express dedicata, test della route con mock. File esistenti: `server/auth/tdAdmin.ts` solo se serve riusare `readTdAdmin`, senza duplicare un secondo login. Dipendenza: fase A non è bloccante; la decisione 35.14 sull’allowlist sì. Rischio: `db push`. Applicare solo questo file. Test: `admin_all` scrive sul proprio id e su un altro; `admin_limited` scrive su un altro e riceve 403 sul proprio; un utente ordinario riceve 403; un codice fuori allowlist riceve 400; il body con `role` è ignorato o rifiutato; un id non valido è 400. Completata quando i test mock coprono questi casi e la tabella non ha policy per il browser.

**Fase C — un codice operativo.** Obiettivo: `GET /api/admin/profiles` nega l’elenco solo se l’override di `ADM-USR-VIEW` è `granted = false` e `ADM-USR-FULL` non è effettivo. Con i predefiniti e zero righe, `admin_all` e `admin_limited` continuano a ricevere l’elenco. File: `admin.routes.ts`, eventuale modulo `server/auth/permissionOverrides.ts`, test in `adminPartnerRoutes.test.ts` o in un file nuovo che non carichi insieme `bootstrapProfiles` (entrambi mockano `supabaseAdmin`). Dipendenza: fase B. Rischio: negare la lista al proprietario perché non ha `ADM-USR-VIEW` nel predefinito. La regola di implicazione lo impedisce. Completata quando un test mostra 200 senza override e 403 con negazione esplicita su `admin_limited`, e 200 per `admin_all` anche senza il codice di sola lettura.

**Fase D — interfaccia per utente.** Obiettivo: scegliere un utente, vedere ereditato o override, salvare solo `ADM-USR-VIEW`, mostrare gli altri dodici come non operativi. File: `UserManagementView.tsx` e un componente nuovo al posto delle quattro colonne modificabili. Dipendenza: fasi B e C. Rischio: un toast di successo senza risposta 2xx. Il salvataggio attende la risposta. Completata quando un refresh mostra la stessa riga e un codice non operativo non è inviato.

**Fase E — codici ulteriori, solo dopo ogni domanda chiusa.** Non fanno parte del primo rilascio. Per ciascuno: prima il controllo server o la policy, poi l’ingresso nell’allowlist, poi la casella. Sospensione e cancellazione, se autorizzate, sono route Express nuove e non riusano `updateUser` del browser. Foto, design, itinerari, recensioni e suggerimenti non si restringono in questo ciclo.

Criterio di chiusura del ciclo: fasi A–D completate, cinque migrazioni pendenti ancora non applicate, `20261016100000` non rieseguita, partner e creazione utenti senza regressione sui test già documentati, rieseguiti dopo le modifiche di `admin.routes.ts`.

### 35.13 Piano di test

Già documentati e non rieseguiti in questa revisione: 12 test credenziali, 30 route admin, 1 cache. Non provano la matrice né la RLS.

Da automatizzare nel ciclo, senza database remoto:

- override da `admin_all` su di sé e su un altro;
- override da `admin_limited` su un altro;
- 403 di `admin_limited` sul proprio id;
- 403 degli altri ruoli;
- payload con `role: admin_all` ignorato: il ruolo esce da `readTdAdmin`;
- codice sconosciuto e codice noto ma fuori allowlist;
- id non uuid;
- negazione di `ADM-USR-VIEW` sulla GET, e implicazione di `ADM-USR-FULL`;
- assenza di riga: comportamento attuale della GET;
- `requireOwner` invariato su GET e PUT partner;
- `admin_limited` che crea solo `user`.

Da eseguire solo in staging, mai sui profili di produzione:

- rilettura della riga di override dopo un nuovo login;
- `SELECT` anonima della sola colonna `key` per le quattro chiavi, attesa vuota;
- update del proprio ruolo da utente, atteso `42501`;
- sponsor verso `business` da `admin_limited` su un profilo non privilegiato, e rifiuto se il bersaglio è già `admin_all` o `admin_limited`;
- browser del pannello partner: campo password vuoto, salvataggio, risposta tardiva che non copre le modifiche.

Non eseguiti in questa revisione, e non dichiarati superati: tutti i punti di questo elenco.

### 35.14 Decisioni che richiedono il proprietario

Non sono state prese qui. La proposta conclusiva, se accettata, sblocca le fasi A–D senza un’altra audit.

1. **Allowlist.** Si accende solo `ADM-USR-VIEW`, con l’implicazione di `ADM-USR-FULL`, e gli altri dodici restano rifiutati e non operativi? Proposta: sì.
2. **Sospensione e cancellazione.** Restano non persistenti e `ADM-USR-FULL` spento in questo ciclo? Proposta: sì. Una route futura, se voluta, va chiesta a parte e deve dire se `admin_limited` può sospendere chi non è `admin_all`.
3. **Foto.** Non si cambia la policy `is_td_admin` e `ADM-CNT-MOD` resta spento? Proposta: sì.
4. **Design system.** Non si chiudono le scritture aperte in questo ciclo e `ADM-LYT-EDIT` resta spento? Proposta: sì.
5. **Itinerari e recensioni.** Non si restringono le policy in questo ciclo? Proposta: sì. `ITN-PLAN-SELF` e `CMT-VOT` restano spenti.
6. **Suggerimenti.** L’inserimento in `suggestions` non entra nell’allowlist finché non è confermato? Proposta: sì, resta spento.
7. **Business.** I tre codici `BIZ-*` restano spenti e lo sponsor non entra nella matrice? Proposta: sì.
8. **D-05 e D-07.** Restano fuori da questo ciclo? Proposta: sì.
9. **Applicazione della migrazione override.** Si autorizza, a sviluppo concluso e test mock verdi, l’applicazione del solo file nuovo con SQL Editor e `migration repair` di quella versione, senza `db push`? Va confermata al momento dell’applicazione, non ora.

### 35.15 Checklist di completamento di questa audit

- Documento aggiornato alla revisione 14, storia 1–13 conservata, revisione 13 segnata dove diceva che la migration non era applicata.
- Matrice descritta come memoria di processo, non come autorizzazione.
- Tredici codici percorsi fino all’operazione o classificati senza operazione.
- Architettura per utente definita, con allowlist di un codice.
- Migrazione `20261016100000` citata come applicata e verificata sul catalogo; cinque migrazioni pendenti non toccate.
- Piano A–E unico. Nessun file SQL creato.
- Nessun file applicativo modificato in questa revisione. Nessuna scrittura sul database. Nessuna migrazione applicata. Nessun comando Git di staging, commit, reset o clean.

### 35.16 Classificazione di chiusura

| Elemento | Esito |
|---|---|
| File SQL `20261016100000` e oggetti remoti corrispondenti | ACCETTABILE. Effetto JWT non verificato |
| Partner Express, redazione, merge, blocco `saveSetting` | ACCETTABILE sul codice e sui test documentati |
| Creazione utenti per id | ACCETTABILE sul codice. NON VERIFICATO sul trigger reale |
| Bootstrap a colonne esplicite | ACCETTABILE sul confronto di catalogo del 16 ottobre, non ripetuto qui |
| Matrice a quattro colonne | DA CORREGGERE |
| Override per utente e applicazione dei codici | NON IMPLEMENTATO |
| Domande 1–6, D-05, D-07, browser, JWT, sponsor sulle righe | NON VERIFICATO oppure in attesa di decisione |
| `registerUser` e le cinque migrazioni pendenti | FUORI SCOPE |

## 36. Revisione 15 — requisito C, 2026-10-16 ore 17:46

Il proprietario ha approvato il requisito C: dalla matrice si modificano i predefiniti dei quattro ruoli, le modifiche restano dopo il refresh, e su un singolo utente si può concedere o negare un permesso in deroga. Il backend applica il risultato alle operazioni che esistono. L’interfaccia resta la tabella attuale, con uno stato onesto.

Questa revisione non modifica codice, test, SQL né database. Non ripete il catalogo della revisione 14. I percorsi dei tredici codici sono quelli già letti nella revisione 8 e ricontrollati sul codice di oggi: `hasPermission` non ha ancora chiamanti.

### 36.1 Architettura

Una sola fonte di verità, sul database. `ROLE_PERMISSIONS` in `userService.ts` resta il seme iniziale e il fallback di compilazione, non il valore che la UI salva.

Due tabelle, lette da una sola funzione.

`public.role_permission_defaults`

- `role text` tra `admin_all`, `admin_limited`, `business`, `user`. `guest` non c’è.
- `code text` tra i tredici codici.
- `granted boolean not null`.
- chiave primaria `(role, code)`.
- una riga per ogni coppia, 52 righe. `granted` falso è un predefinito esplicito, non una riga mancante.
- seme: `granted` vero se il codice è nell’array attuale di quel ruolo in `userService.ts` righe 12–35, salvo `BIZ-REQ-FEAT` (sezione 36.3).

`public.user_permission_overrides`

- `user_id uuid` chiave esterna verso `profiles(id)` con cancellazione a cascata.
- `code text` tra i tredici.
- `granted boolean not null`. Vero è una concessione. Falso è una negazione.
- chiave primaria `(user_id, code)`.
- nessuna riga significa ereditato. Non si salva l’eredità come riga.

Funzione `public.effective_permission(p_uid uuid, p_code text) returns boolean`, `SECURITY DEFINER`, `search_path = public, pg_temp`.

1. Codice fuori dai tredici, profilo assente o ruolo fuori dai quattro: falso.
2. Errore di lettura: falso. Non si usa l’array in memoria.
3. Riga di override: vale `granted`.
4. Altrimenti: vale `granted` della riga di ruolo.
5. `ADM-USR-VIEW` è vero anche se `ADM-USR-FULL` è vero. `ADM-USR-FULL` non implica gli altri codici.

Cambio di `profiles.role`: gli override restano. I valori ereditati diventano quelli del ruolo nuovo. L’interfaccia, dopo il cambio, rilegge. Cancellare l’override cancella la riga e torna il predefinito.

Chi scrive, verificato con `readTdAdmin`, mai con un ruolo nel body:

- predefiniti di `admin_all` e `admin_limited`: solo `admin_all`. Un predefinito di `admin_limited` cambierebbe anche i permessi di chi lo modifica.
- predefiniti di `business` e `user`: `admin_all`, e anche `admin_limited`. Non toccano il suo ruolo.
- override: `admin_all` su chiunque, incluso sé stesso. `admin_limited` su un altro utente, mai sul proprio id. Gli altri ruoli ricevono 403.
- codice sconosciuto, id non valido, codice non operativo: 400. Nessuna riga.
- il body non contiene `role` come dato attendibile. Se c’è, si ignora. La route non aggiorna `profiles`.

La route della matrice non è un quattordicesimo codice. Non sostituisce `requireOwner`, `creatableAccountRoles`, il trigger dei ruoli, l’attivazione sponsor né le quattro chiavi.

Le operazioni che passano da Express interrogano la funzione prima del service role, perché il service role aggira la RLS. Le scritture che restano sul client dell’utente interrogano la stessa funzione dentro la policy. Un controllo solo in React non conta.

### 36.2 Interfaccia

Si tiene `AdminRoleManager`. La tabella dei quattro ruoli carica i predefiniti dal server. Il clic invia la scrittura e aspetta la risposta. Stati visibili: in corso, salvato solo se il corpo conferma la riga, errore se la rete o lo stato non sono di successo. Il testo «salvate automaticamente» e il toast «SALVATO» prima della risposta si tolgono.

Sopra la tabella, la scelta di un utente già in elenco. Per lui la stessa griglia mostra, per ogni codice operativo: ereditato, concesso, negato. Il terzo stato è l’assenza di riga, non un booleano. I codici non operativi sono disabilitati e portano la dicitura «non operativo». Non si inviano.

Nessun altro restyling.

### 36.3 I tredici codici

| Codice | Funzione reale | Dove è autorizzata oggi | Nel requisito C | Test che dimostra la protezione |
|---|---|---|---|---|
| `ADM-USR-VIEW` | Elenco `GET /api/admin/profiles`, chiamato da `fetchAdminProfiles` | `readTdAdmin`, entrambi gli amministratori. Il codice non è letto | Operativo. La GET chiama la funzione. Vero se lo è questo codice o `ADM-USR-FULL`. Seme: spento per `admin_all`, acceso per `admin_limited`. Il proprietario non perde la lista grazie all’implicazione | 200 senza override; 403 se negato a `admin_limited`; 200 per `admin_all` senza questo codice ma con `ADM-USR-FULL` |
| `ADM-USR-FULL` | Sospensione e cancellazione già tentate da `handleStatusToggle` e `confirmDelete` | Solo UI, `canManageUser`. `updateUser` e `deleteUser` usano il client e la policy della propria riga. Non persistono sull’altrui profilo | Operativo sulle due azioni, con route nuove. Non include `POST /create-user` né il cambio di `role`. `admin_limited` non agisce su un bersaglio `admin_all`. Seme: solo `admin_all`. Conseguenza: la sospensione altrui, oggi non persistente, inizia a persistere per chi ha il codice | `admin_all` sospende un altro utente; `admin_limited` riceve 403 sul codice e 403 su un bersaglio `admin_all`; il body `role` non cambia il profilo |
| `ADM-CNT-FULL` | Nessuna operazione distinta dalle PATCH città, già aperte a entrambi | `readTdAdmin` | Non operativo. Collegarlo toglierebbe le città a `admin_limited`, contro la decisione già presa | La route rifiuta il codice. Le PATCH città non leggono la funzione |
| `ADM-CNT-MOD` | Cambio stato in `photo_submissions` (`photoService.ts`, da `usePhotoModeration`) | Policy `photo_submissions_admin_all`, `FOR ALL`, `is_td_admin`. La cancellazione è la stessa policy. L’UI riserva la cancellazione a `admin_all` | Operativo sul solo cambio stato. La cancellazione resta `admin_all` e non è questo codice. Seme: entrambi gli amministratori, quindi il giorno uno lo stato non cambia. La policy di update deve chiamare la funzione, altrimenti la revoca è aggirabile | Revoca a `admin_limited`: l’update diretto e la route falliscono. La delete resta negata a `admin_limited` |
| `ADM-SET-FULL` | Nessuna operazione che non sia già un vincolo di ruolo | Voce Impostazioni solo se `admin_all` (`AdminSidebar.tsx` 248–255). Quattro chiavi: `requireOwner` e policy della revisione 14. Altre chiavi: `is_td_admin` | Non operativo. Non apre e non chiude le quattro chiavi | GET e PUT partner restano `requireOwner`. Il codice è rifiutato |
| `ADM-LYT-EDIT` | `updateDesignSystemRule` in `settingsService.ts` | Policy aperte a `authenticated`, catalogo revisione 8. La voce Asset Globali è visibile anche a `admin_limited` | Operativo. Seme: solo `admin_all`, com’è l’array. Conseguenza esplicita: `admin_limited` e gli altri autenticati perdono la scrittura diretta che oggi la policy aperta consente. Non è una funzione ordinaria già decisa | Un utente senza il codice riceve il rifiuto della policy. `admin_all` continua a scrivere |
| `ADM-STS-VIEW` | Nessuna lettura dedicata. `AdminStatsDashboard` usa il manifesto città, che è anche pubblico | Nessuna | Non operativo. Non si protegge il manifesto | Il codice è rifiutato. Il manifesto pubblico resta |
| `ITN-PLAN-SELF` | `saveUserDraft` in `itineraryService.ts` | Inserimento con policy `Auth Insert Itineraries` a controllo vero, più le policy sulla propria riga. Gli itinerari preconfezionati (`savePremadeItinerary`) e le condivisioni usano la stessa tabella e non sono questo codice | Operativo solo sulla bozza personale. Seme: i quattro ruoli, quindi il giorno uno non li perde. I ruoli esatti della policy a controllo vero non sono stati riletti: prima dello SQL va riletto il catalogo e, se compare un’altra policy non elencata, ci si ferma | Un ruolo con il codice spento non inserisce una bozza personale. Il salvataggio preconfezionato di `admin_all` non dipende da questo codice |
| `CNT-SGT-EDIT` | `addSuggestion` | `suggestions_insert_own`: `auth.uid() = user_id`. Il feature flag nel servizio è aggirabile con l’insert diretto. La moderazione (`updateSuggestionStatus`) è un altro aggiornamento, da `is_td_admin`, e non è questo codice | Operativo sull’inserimento. Seme: acceso per `admin_all`, `business`, `user`; spento per `admin_limited`, come l’array. Conseguenza: `admin_limited` non inserisce più un suggerimento, cosa che la policy attuale consente | Insert negato senza il codice, anche senza passare dal servizio. La moderazione amministrativa resta |
| `CMT-VOT` | `saveUnifiedReview` | Due policy di inserimento a controllo vero e una sulla propria riga. Il feature flag delle recensioni resta un interruttore di piattaforma | Operativo sull’inserimento della recensione. Seme: `admin_all`, `business`, `user`. `admin_limited` non lo ha. Le policy a controllo vero vanno ristrette, altrimenti la revoca non tiene. I ruoli di quelle policy non sono stati riletti | Insert diretto negato se il codice è spento. Il feature flag continua a poter spegnere la piattaforma |
| `BIZ-REG-SELF` | Nessuna scheda propria distinta | I testi del tipo e della descrizione non coincidono. L’attivazione che assegna `business` non è questo codice | Non operativo | Il codice è rifiutato. `activate_sponsor_from_request` non legge la funzione |
| `BIZ-REQ-FEAT` | `submitSponsorRequest`, insert in `sponsor_requests` | Policy sull’utente autenticato e sulla propria riga. Vale per ogni autenticato, non solo per `business`. È l’unica operazione concreta: non si assegna anche a `BIZ-REG-SELF` | Operativo sull’insert della richiesta. Il seme non copia l’array, che accende solo `business`: si accende per i quattro ruoli, perché oggi l’insert non distingue il ruolo. La matrice può poi negarlo. L’attivazione del contratto e il ruolo `business` non leggono questo codice | Un override falso blocca l’insert. Senza override, un `user` continua a inviare la richiesta |
| `BIZ-STS-VIEW` | `getBusinessStats` esiste, ma viste e preferiti sono zero fisso. I conteggi prodotti non sono questa statistica | Nessun codice | Non operativo. Non si chiude `shop_products` | Il codice è rifiutato. La lettura prodotti resta |

Non si aggiungono codici. La descrizione di `ADM-USR-FULL` in `permissions.ts` va allineata a sospensione e cancellazione, non a creazione e ruoli. È una correzione di testo, non un permesso nuovo.

### 36.4 Cosa non cambia

- `admin_all` resta il proprietario di partner, quattro chiavi e creazione dei ruoli privilegiati.
- `admin_limited` resta sulle città, sulle PATCH e su `GET /profiles`, finché un override non nega `ADM-USR-VIEW` e non ha `ADM-USR-FULL`.
- Lo sponsor che assegna `business` non chiama `effective_permission`.
- Il trigger dei ruoli e `20261016100000` non si rieseguono.
- `registerUser`, D-05, D-07, DNS, Namecheap, WordPress e le cinque migrazioni del 12 e 13 ottobre restano fuori.

### 36.5 Migrazione

Un solo file nuovo, non creato ora: `supabase/migrations/20261017120000_role_permissions_and_overrides.sql`.

Contiene le due tabelle, il seme, la funzione, RLS attiva senza policy per `anon` e `authenticated`, e le sostituzioni elencate in 37.2. Non contiene `DROP` delle cinque migrazioni pendenti e non tocca `global_settings`.

Applicazione, quando il codice e i test mock sono verdi: solo quel file, dall’SQL Editor, poi `migration repair --status applied` di quella sola versione. Vietato `db push` e `migration up`.

> **L’elenco dei nomi è quello della revisione 16, non quello della revisione 8.** Una policy permissiva lasciata con `WITH CHECK` vero rende inutile la restrizione di un’altra policy sulla stessa operazione. Il file deve trattare insieme tutte le policy di scrittura nominate in 37.2. Non si revocano i grant. Non si toccano le letture pubbliche, le policy dei collaboratori, la lettura amministrativa delle richieste sponsor, né `activate_sponsor_from_request`.

### 36.6 Piano unico

Ordine tecnico di un solo intervento.

1. Lettura di catalogo sulle sei tabelle: eseguita nella revisione 16. Il passo successivo è scrivere il file secondo 37.2, ancora senza applicarlo.
2. File SQL come in 36.5, ancora non applicato.
3. Modulo `server/auth/effectivePermission.ts` che chiama la funzione. Route nuove in un file `server/routes/permissionRoutes.ts`: lettura della matrice, scrittura di un predefinito, scrittura e cancellazione di un override. Montate dietro `readTdAdmin`.
4. `GET /api/admin/profiles` consulta `ADM-USR-VIEW` con l’implicazione. Route `PATCH /api/admin/profiles/:id/status` e `DELETE /api/admin/profiles/:id` consultano `ADM-USR-FULL`, ignorano `role`, e rifiutano `admin_limited` su un bersaglio `admin_all`.
5. `AdminUserManager` usa quelle route al posto di `updateUser` e `deleteUser` per sospensione e cancellazione. `updateUser` non si usa più per il ruolo altrui.
6. `AdminRoleManager` e `UserManagementView`: caricamento, salvataggio confermato, scelta utente, codici non operativi disabilitati.
7. I servizi di bozza, suggerimento, recensione, stato foto, design e richiesta sponsor non diventano la protezione. La protezione è la policy o la route. Il servizio può anticipare il messaggio, dopo che il server ha già deciso.
8. Test mock delle route e della funzione di calcolo, senza database remoto. Poi, in staging, le prove della sezione 36.7. Solo dopo, l’applicazione del solo file SQL.

File esistenti da modificare: `AdminRoleManager.tsx`, `UserManagementView.tsx`, `AdminUserManager.tsx`, `userService.ts` (le due chiamate di stato e cancellazione, e il testo che i predefiniti non sono più la fonte viva), `permissions.ts` (descrizione di `ADM-USR-FULL`), `admin.routes.ts` (la GET profili), `server/index.ts` o il punto in cui le route admin sono montate, se il file nuovo va registrato lì.

File nuovi: la migrazione, `permissionRoutes.ts`, `effectivePermission.ts`, `server/routes/permissionRoutes.test.ts`.

Non si modificano `partnerCredentials.ts`, `creatableAccountRoles.ts`, `sponsorActivationService.ts`, `registerUser`, `20261016100000`.

### 36.7 Test e accettazione

Automatici, senza remoto: calcolo ereditato, concessione, negazione, ruolo cambiato con override ancora presente, codice sconosciuto, `admin_limited` sul proprio override, `admin_limited` sul predefinito di `admin_all`, `admin_all` sul proprio override, body con `role` ignorato, codici non operativi rifiutati, implicazione di `ADM-USR-FULL`, partner ancora `requireOwner`, città ancora senza questo modulo.

Staging, dopo l’applicazione del solo file: refresh della matrice, insert diretto di suggerimento e recensione con codice spento, bozza personale, richiesta sponsor con override falso e senza override, stato foto, design, sospensione di un utente di prova, quattro chiavi ancora illeggibili da anonimo. Non si usano profili di produzione.

Il ciclo è accettato quando i codici operativi della tabella 36.3 rifiutano l’operazione anche fuori dal pannello, i cinque non operativi non sembrano attivi, il toast arriva solo dopo la risposta, e le cinque migrazioni pendenti sono ancora solo locali.

### 36.8 Decisioni già chiuse da questo requisito

Non restano aperte le domande 1–6 come alternative. Il requisito C le chiude così: si applicano i codici che hanno una funzione, con il seme della sezione 36.3; gli altri quattro senza funzione, più `ADM-SET-FULL` e `ADM-CNT-FULL` e `BIZ-REG-SELF`, restano non operativi per non contraddire una regola già approvata. D-05 e D-07 restano fuori. L’applicazione dello SQL resta un atto separato, dopo i test, e non è autorizzata da questa revisione.

### 36.9 Evidenza ancora mancante

> **Chiuso per i nomi, i ruoli e le espressioni dalla revisione 16.** Il catalogo delle sei tabelle è stato letto. Restano non verificati, e non bloccano il disegno del file: JWT, browser del pannello partner, sponsor sulle righe vere, e se le righe di itinerario preconfezionato abbiano `user_id` valorizzato. `itineraries.user_id` è nullable e senza default: il salvataggio preconfezionato nel codice non invia quella colonna, quindi l’inserimento passa da `Auth Insert Itineraries`. Non è stata letta alcuna riga.

### 36.10 Checklist

- Modello per ruolo e per utente definito. L’override prevale. L’assenza di riga è l’eredità.
- Tredici codici classificati uno per uno.
- File, route e migrazione nominati. Le cinque pendenti e `20261016100000` esclusi.
- Nessun file applicativo modificato. Nessuna scrittura sul database. Nessuna migrazione applicata. Nessuna operazione Git.

## 37. Revisione 16 — catalogo delle sei tabelle, 2026-10-16 ore 17:51

Lettura di `pg_policy`, dei grant tramite `aclexplode` e di `information_schema.view_table_usage`. Nessuna riga di utente. Nessuna scrittura. RLS attiva e non forzata su tutte e sei. Nessuna view. Nessuna policy restrittiva: sono tutte permissive, quindi sulla stessa operazione basta che una sia vera.

`PUBLIC` significa `polroles = {0}`: la policy vale per ogni ruolo, anonimo compreso. Dove `WITH CHECK` è assente su un comando che scrive, PostgreSQL riusa `USING`.

I grant di `anon` e `authenticated` includono SELECT, INSERT, UPDATE e DELETE su foto, design, suggerimenti, recensioni e itinerari. Su `sponsor_requests` i due ruoli hanno solo SELECT e INSERT. `service_role` ha i quattro privilegi su tutte e sei e, come già verificato, aggira la RLS. I grant non sono stati revocati e questo file non li revoca: senza una policy di scrittura il grant non basta.

### 37.1 Policy lette

**`design_system_rules`**

| Nome | Comando | Ruoli | USING | WITH CHECK |
|---|---|---|---|---|
| `Admin Write Design` | ALL | PUBLIC | vero | vero |
| `Allow All Design Rules` | ALL | PUBLIC | vero | vero |
| `Enable write access for authenticated users` | ALL | PUBLIC | `auth.role() = authenticated` | assente, quindi uguale a USING |
| `Enable read access for all users` | SELECT | PUBLIC | vero | — |
| `Public Read Design` | SELECT | PUBLIC | vero | — |
| `allow_anon_select_design_system_rules` | SELECT | `anon` | vero | — |
| `anon_select_design_system_rules` | SELECT | `anon` | vero | — |

**`itineraries`**

| Nome | Comando | Ruoli | USING | WITH CHECK |
|---|---|---|---|---|
| `Auth Insert Itineraries` | INSERT | PUBLIC | — | vero |
| `Users Own Their Data` | ALL | PUBLIC | `auth.uid() = user_id` | la stessa |
| `Users can manage own itineraries` | ALL | PUBLIC | `auth.uid() = user_id` | la stessa |
| `Owner Mod Itineraries` | UPDATE | PUBLIC | `auth.uid() = user_id` | assente, quindi la stessa |
| `Collaborators update shared diaries` | UPDATE | `authenticated` | `can_access_collaborative_diary(id, true)` | la stessa |
| `Collaborators view shared diaries` | SELECT | `authenticated` | `can_access_collaborative_diary(id, false)` | — |
| `Public Read Community` | SELECT | PUBLIC | `type` community oppure official | — |
| `Public Read Itineraries` | SELECT | PUBLIC | vero | — |
| `Public itineraries are viewable by everyone` | SELECT | PUBLIC | published e tipo diverso da personal | — |

`user_id` è nullable e senza default. `savePremadeItinerary` non invia `user_id`. L’inserimento di quell’itinerario oggi è autorizzato da `Auth Insert Itineraries`, non dalle policy sulla propria riga.

**`photo_submissions`**

| Nome | Comando | Ruoli | USING | WITH CHECK |
|---|---|---|---|---|
| `photo_submissions_admin_all` | ALL | `authenticated` | `is_td_admin(auth.uid())` | la stessa |
| `photo_submissions_insert_own` | INSERT | PUBLIC | — | `auth.uid() = user_id` |
| `photo_submissions_update_own_pending` | UPDATE | PUBLIC | propria riga e stato diverso da approved | la stessa |
| `photo_submissions_public_read_approved` | SELECT | PUBLIC | `status = approved` | — |
| `photo_submissions_service_role` | ALL | `service_role` | vero | vero |

Non c’è `is_admin_all` su questa tabella. La cancellazione di `admin_limited` passa da `is_td_admin`, non dall’interfaccia.

**`reviews`**

| Nome | Comando | Ruoli | USING | WITH CHECK |
|---|---|---|---|---|
| `Enable insert for authenticated users only` | INSERT | `authenticated` | — | vero |
| `Public Insert Reviews` | INSERT | PUBLIC | — | vero |
| `Users can create reviews` | INSERT | PUBLIC | — | `auth.uid() = author_id` |
| `Admin full access to reviews` | ALL | PUBLIC | profilo `admin_all` o `admin_limited` | assente, quindi la stessa |
| `Users update own reviews` | UPDATE | `authenticated` | `auth.uid() = author_id` | la stessa |
| `Users delete own reviews` | DELETE | `authenticated` | `auth.uid() = author_id` | — |
| `Public Read Reviews` | SELECT | PUBLIC | vero | — |
| `Public read approved reviews` | SELECT | PUBLIC | `status = approved` | — |

**`suggestions`**

| Nome | Comando | Ruoli | USING | WITH CHECK |
|---|---|---|---|---|
| `suggestions_insert_own` | INSERT | `authenticated` | — | `auth.uid() = user_id` |
| `suggestions_admin_all` | ALL | `authenticated` | `is_td_admin(auth.uid())` | la stessa |
| `suggestions_select_own` | SELECT | `authenticated` | `auth.uid() = user_id` | — |
| `suggestions_service_role` | ALL | `service_role` | vero | vero |

**`sponsor_requests`**

| Nome | Comando | Ruoli | USING | WITH CHECK |
|---|---|---|---|---|
| `Authenticated users insert own sponsor requests` | INSERT | `authenticated` | — | `auth.uid()` non nullo, `profile_id` uguale, `owner_id` nullo o uguale |
| `Allow admin roles to read sponsor requests` | SELECT | `authenticated` | profilo `admin_all` o `admin_limited` | — |

Non c’è una seconda policy di inserimento. Non c’è policy di UPDATE o DELETE per `anon` e `authenticated`. L’attivazione che assegna `business` non è una di queste policy.

### 37.2 Correzione del file previsto

Il requisito C e i codici operativi della sezione 36.3 non cambiano. Cambia quali policy vanno riscritte insieme. Sostituirne una sola lascia l’altra permissiva.

- **`ADM-LYT-EDIT`.** Vanno riscritte tutte e tre le scritture: `Admin Write Design`, `Allow All Design Rules`, `Enable write access for authenticated users`. Le quattro SELECT restano. La nuova scrittura è per `authenticated` e richiede `effective_permission` su `ADM-LYT-EDIT`. Il seme resta solo `admin_all`: `admin_limited` e l’anonimo perdono la scrittura che oggi `WITH CHECK` vero concede. La lettura del design resta pubblica.
- **`CMT-VOT`.** Vanno riscritti i tre INSERT: `Enable insert for authenticated users only`, `Public Insert Reviews`, `Users can create reviews`. Il nuovo INSERT è per `authenticated`, con `author_id = auth.uid()` e il codice. `Admin full access to reviews` resta per la moderazione e non deve richiedere `CMT-VOT`, altrimenti `admin_limited` non modera più. Va però tolto l’INSERT da quella policy ALL, altrimenti `admin_limited` continua a inserire senza il codice. Update e delete della propria recensione restano e non sono questo codice.
- **`ITN-PLAN-SELF`.** `Auth Insert Itineraries` da sola non basta: `Users Own Their Data` e `Users can manage own itineraries` inseriscono comunque la propria riga. Il predicato della bozza personale va sulle tre policy della propria riga e su `Auth Insert Itineraries`. Per il tipo `personal` servono `user_id = auth.uid()` e il codice. Per un tipo diverso, l’inserimento resta a `is_td_admin`, così l’itinerario preconfezionato senza `user_id` non dipende dal codice. Non si toccano le due policy dei collaboratori né le tre SELECT.
- **`CNT-SGT-EDIT`.** `suggestions_insert_own` riceve il codice. `suggestions_admin_all` oggi inserisce anche per `admin_limited`. L’INSERT va staccato da quella policy ALL; SELECT, UPDATE e DELETE amministrativi restano `is_td_admin`. `suggestions_service_role` e `suggestions_select_own` restano.
- **`ADM-CNT-MOD`.** Si divide `photo_submissions_admin_all`: l’UPDATE richiede `is_td_admin` e il codice; il DELETE diventa `is_admin_all`. SELECT e INSERT amministrativi restano `is_td_admin`. `photo_submissions_update_own_pending` resta per la propria foto non approvata e non usa questo codice. Lettura pubblica e policy `service_role` restano. Con il seme attuale i due amministratori continuano a cambiare lo stato. `admin_limited` non cancella più dalla policy, allineandosi all’interfaccia.
- **`BIZ-REQ-FEAT`.** Si aggiunge il codice solo a `Authenticated users insert own sponsor requests`. Non c’è un’altra policy di inserimento da lasciare aperta. La SELECT amministrativa resta. Il seme acceso per i quattro ruoli conserva l’invio di oggi.

`ADM-USR-VIEW` e `ADM-USR-FULL` non usano queste sei tabelle. I cinque codici non operativi non ricevono policy.

### 37.3 Esito

**A. PRONTO PER LO SVILUPPO COORDINATO.**

Le policy che possono autorizzare le operazioni del requisito C sono state lette, compresi ruoli ed espressioni. Il file `20261017120000_role_permissions_and_overrides.sql` si può scrivere sull’elenco di 37.2. Non è stato creato. Non si usa `db push`. Non si riesegue `20261016100000`. Le cinque migrazioni del 12 e 13 ottobre restano fuori.

Non è un blocco: non si sa, senza leggere righe, se gli itinerari preconfezionati già presenti abbiano `user_id`. Il disegno non dipende da quel valore, perché l’inserimento senza `user_id` resta sulla via `is_td_admin`.

## 38. Revisione 17 — 17 ottobre 2026 — D-12 e file locale

La sezione 37 resta lo stato letto prima di questa revisione. Non è stata riscritta.

**D-12, approvata: C.** I visitatori vedono gli itinerari pubblicati di tipo `community`, `official` e `ai`. Le bozze personali e il Workspace restano privati. La pubblicazione Community non rende pubblica la bozza sorgente.

Il file `supabase/migrations/20261017120000_role_permissions_and_overrides.sql` è stato aggiornato in locale e **non è applicato**. Rispetto al testo descritto in 37.2 ora anche:

- elimina `Public Read Itineraries`, `Public Read Community` e `Public itineraries are viewable by everyone`;
- crea la SELECT pubblica solo per `status = published` e tipo `community`, `official` o `ai`;
- limita delete propria e update collaboratori al tipo `personal`;
- restringe `can_access_collaborative_diary` al diario personal il cui proprietario coincide con `shared_resources.owner_id`;
- richiede lo stesso vincolo in `shared_resources_owner_write` per `kind = diary`;
- blocca con trigger il cambio di `type` e `user_id` fuori da `is_td_admin` e `is_service_role`;
- elimina `photo_submissions_update_own_pending`;
- aggiunge `copy_personal_diary_for_caller`, usata da `personalShareService.ts`.

`is_td_admin`, `is_admin_all` e `is_service_role` non sono state modificate. L’oracolo `is_admin_all` della sezione precedente resta. Nessun test RLS è stato eseguito. Il catalogo remoto non è stato riletto in questa revisione.

## 39. Revisione 18 — 17 ottobre 2026 — verifica reale non eseguibile

La sezione 38 resta. Non è stata riscritta.

In questa fase non è stato modificato codice né SQL. Non è stata eseguita alcuna query sul database remoto. La migrazione non è stata applicata.

Ambiente controllato sullo stesso PC: assenti `psql`, `postgres` e Docker; nessun servizio PostgreSQL; nessuna connessione in ascolto su `5432` o `54322`; CLI Supabase `2.109.1` presente e non usata per creare un database. Dettaglio e tabella dei test in `AI_CONTEXT/AI_SECURITY_AUTHORIZATION_TEST_PLAN.md`, sezione 13.

Eseguiti solo due controlli locali, nessuno dei due è RLS:

- `server/domain/permissionMatrix.test.ts`: 7/7, lettura del file. Stato `LETTO`.
- `server/auth/effectivePermission.test.ts`: 1/1, mock senza client. Non è un permesso reale.

`is_admin_all(uuid)` non è stata chiamata. Il `CAT-04` del 2026-10-17 resta `FALLITO` sull’ACL: `anon` e `authenticated` hanno `EXECUTE`. La funzione, nel testo già letto, restituisce solo se quell’UUID ha ruolo `admin_all`. Non concede un’operazione. Rivela un booleano su un UUID noto. Proposta non applicata, da revisione separata: revocare `EXECUTE` a `anon` e `authenticated`.

Il trigger nel file lascia a `is_td_admin` e `is_service_role` il cambio di `type` e di `user_id`. Il cambio di tipo serve all’editor admin. Il cambio di `user_id` sposta la proprietà della riga pubblicata. Non è stato osservato su un database. Va rivalutato in una revisione separata se la proprietà deve restare ferma anche per gli admin.

I gruppi A–G del piano, da D-01 a D-09 e D-12, sono `NON ESEGUIBILE`. D-09 resta incompleto sul recupero del profilo. Nessuno di questi requisiti è `SUPERATO`.

## 40. Revisione 19 — 17 ottobre 2026 — correzione locale non applicata

La sezione 39 resta. Il file `20261017120000` è stato corretto in locale e non è stato applicato. Nessuna query sul remoto. `20260708120000` non è stata modificata. `is_admin_all`, `is_td_admin` e `is_service_role` non sono state modificate.

`copy_personal_diary_for_caller` non considera più `workspace_resources` né `workspace_resource_permissions`. La copia è consentita, nel testo, solo se il chiamante è il proprietario del diario, ha un invito personale `pending` sul registro di quel proprietario, oppure è membro `collaborator` o `viewer` della condivisione collaborative di quel registro. La riga nuova appartiene a `auth.uid()`. Questo è un controllo sul testo, non una prova RLS.

`Admins delete editorial itineraries` consente la delete di `community`, `official` e `ai` a `is_td_admin`. La delete propria resta sul tipo `personal`. Non è stato introdotto un codice nuovo: i due admin restano sullo stesso gate già usato per l’update di quelle righe.

Il trigger ha un `GRANT EXECUTE` esplicito a `authenticated` e `service_role`. Continua a permettere a quegli stessi ruoli il cambio di `user_id`. Quel cambio non è stato chiuso. Proposta non implementata: rifiutare sempre il cambio di `user_id` e lasciare il cambio di `type` agli admin e al service role.

`server/domain/permissionMatrix.test.ts`: 9/9, lettura del file. Stato `LETTO`. D-09 resta incompleto. La migrazione non è pronta per il remoto.

## 41. Revisione 20 — 17 ottobre 2026 — rilettura dei tre punti, senza nuova modifica SQL

La sezione 40 resta. In questa rilettura il file `20261017120000` non è stato modificato e non è stato applicato. Nessuna query sul remoto.

La funzione `copy_personal_diary_for_caller` non cita `workspace_resources` né `workspace_resource_permissions`. Usa `resource_invites`, `shared_resources` e `shared_resource_members` con i campi e gli enum già creati nelle migrazioni `20260703120000` e `20260704120000`. L’invito vale solo se `status = pending` e `shared_resources.owner_id` è il `user_id` del diario sorgente. La membership vale solo per `collaborator` o `viewer` sullo stesso vincolo. `accepted`, `rejected` e `revoked` non passano. La riga inserita ha `user_id = auth.uid()`. La firma coincide con `personalShareService.ts`.

Le uniche `DELETE` sugli itinerari nel file sono `Users can manage own itineraries` (`personal` e proprietario) e `Admins delete editorial itineraries` (`is_td_admin` e tipo `community`, `official` o `ai`). Le policy `ALL` omonime vengono eliminate e ricreate su un solo comando. `Collaborators view shared diaries` resta una `SELECT`.

Il trigger ha `REVOKE` da `PUBLIC` e `anon` e `GRANT EXECUTE` a `authenticated` e `service_role`. Continua a lasciare il cambio di `user_id` a `is_td_admin` e `is_service_role`. Non è stata aggiunta una regola nuova.

Nel piano, la sezione 9 diceva ancora che le policy di D-01…D-05 non erano state modificate. La sezione 13.2 contava 7 test statici. Entrambe sono state allineate al file. Nessun test è stato marcato `SUPERATO`. La stessa suite è stata rieseguita: 9/9 in circa 303 ms. Stato `LETTO`. Non è RLS.

## 42. Revisione 21 — 23 ottobre 2026 — testo storico di `20261016100000`

La sezione 41 resta. Il database non è stato letto né modificato. La migrazione non è stata riapplicata e la sua versione non è stata registrata di nuovo.

Il working tree di `supabase/migrations/20261016100000_security_global_settings_and_role_trigger.sql` aveva commenti diversi dal testo indicizzato: l’intestazione parlava di migrazione già applicata e il titolo del rollback diceva «esempio storico». Quei commenti sono stati tolti. Il file su disco è stato riportato ai byte il cui SHA-256, senza normalizzazione, è `31850b575c61f1f1880fda93e4bfac2bcac8f4b00da8024b9a8915f43344c758`, lo stesso registrato nella sezione 35. L’indice Git ha lo stesso testo con soli LF: il suo SHA-256 è `3641839b0adf0d2cc89c56c24d92536c0803978b3694843b08978d71742b69bd`. Non c’è un commit precedente del file: `git log` su quel percorso è vuoto. Il testo recuperabile è l’indice, e i byte che coincidono con l’hash del 16 ottobre sono quelli con CRLF.

Uso operativo, fuori dal file SQL. Non riapplicare `20261016100000`. Il blocco dopo `COMMIT` resta commentato. Non è una procedura di rollback e non va decommentato: le istruzioni commentate ricreano policy `USING (true)` e le quattro chiavi riservate tornerebbero leggibili. `is_td_admin`, `is_admin_all`, `is_service_role`, i grant e i dati non vanno modificati da questo file, e non vanno aggiunte policy su `profiles`.

Per rileggere lo stato remoto, solo `SELECT`: versione `20261016100000` in `supabase_migrations.schema_migrations`; policy di `public.global_settings` in `pg_policies`; `relrowsecurity` e `relforcerowsecurity` di quella tabella; `pg_get_functiondef` di `public.profiles_guard_role_change`; `pg_get_triggerdef` del trigger su `public.profiles` con nome `trg_profiles_guard_role_change`. Queste query non sono state eseguite in questa revisione.

## 43. Revisione 22 — 23 ottobre 2026 — script di catalogo, non eseguito

La sezione 42 resta. Nessuna sezione da 35 a 42 è stata riscritta. Nessuna query è stata eseguita. Il database non è stato letto né modificato. Nessuna migrazione è stata applicata, riapplicata o registrata.

`20261016100000_security_global_settings_and_role_trigger.sql` resta il testo ripristinato nella sezione 42. Non è stato riapplicato.

`supabase/tests/role_permissions_post_apply_catalog.sql` è uno script separato di sole letture. Non sostituisce `supabase/migrations/20261017120000_role_permissions_and_overrides.sql`, che in questa revisione non è stato modificato. L’ultima evidenza documentata, revisione 20, è che quella migrazione non è applicata. Questa frase non è una lettura del catalogo di oggi.

Correzioni verificate nel file di catalogo, non sul database:

- Query 4 e 5. `identity_args` è la lista di tipi di `pg_get_function_identity_arguments`, senza nomi di parametro: `uuid, text`; stringa vuota; `uuid, boolean`; `uuid, uuid, text`; stringa vuota. Il confronto resta nello schema `public`. La query 4 segna `present = false` se nome e tipi non coincidono. La query 5 fa il `JOIN` solo sulle firme coincidenti e legge l’ACL `EXECUTE`.
- Query 6. Il nome del trigger è `itineraries_guard_privileged_columns`, preso da `CREATE TRIGGER` nella migrazione, righe 613-617. La funzione si verifica con `tgfoid`, non assumendo che il nome del trigger basti. `tgenabled` resta uno stato di catalogo.
- Query 10. Entrambe le sottoquery usano `unnest(actual.granted_values) AS granted_list(granted_value)` e confrontano il booleano con `IS DISTINCT FROM`. Restano i flag mancante, non previsto, duplicato e valore diverso. Si esegue solo se la query 1 mostra la tabella presente.

Le query 1, 2, 3, 7, 8 e 9 restano i controlli di tabelle, RLS, vincoli su `conrelid`, grant presente o assente, policy attuali, policy attese e policy obsolete.

Presenza di oggetti, testo delle policy e ACL non sono test RLS con JWT. Nessun esito di questo script è `SUPERATO`. Lo stato resta `NON ESEGUITO` finché le query non vengono lanciate, e i comportamenti con JWT restano `NON ESEGUIBILE` senza un PostgreSQL isolato.

## 44. Revisione 23 — 23 ottobre 2026 — query 3 e query 5 dello script di catalogo

La sezione 43 resta. Nessuna sezione da 35 a 43 è stata riscritta. Nessuna query è stata eseguita. Il database non è stato letto né modificato. Nessun test RLS con JWT è stato svolto. Nessuna migrazione è stata applicata. Lo script non è stato eseguito.

`supabase/tests/role_permissions_post_apply_catalog.sql` resta uno script di sole letture. Non sostituisce `supabase/migrations/20261017120000_role_permissions_and_overrides.sql`, che in questa revisione non è stato modificato. Lo stato di quella migrazione resta quello documentato nella revisione 20: non applicata. Questa frase non è una verifica aggiornata del catalogo.

Query 3, già nel file e non descritta così nella sezione 43. Non usa più `information_schema.role_table_grants`. Per ogni tabella, ruolo (`anon`, `authenticated`, `service_role`) e operazione (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) legge `pg_class.relacl` con `aclexplode` e, solo se tabella e ruolo esistono, `has_table_privilege`. `grant_esplicito` è la presenza di una voce ACL concessa direttamente al ruolo. `grant_public` è la presenza di una voce ACL concessa a `PUBLIC`, il grantee `0`. `privilegio_sql` è il risultato di `has_table_privilege`, non l’unione di quei due campi. Il privilegio SQL effettivo può derivare da grant diretti, grant a `PUBLIC`, appartenenza ad altri ruoli e altri privilegi impliciti applicabili, inclusi quelli del proprietario della tabella o del superutente. Non è l’effetto delle policy RLS. Tabella assente e ruolo assente restano esiti distinti da un permesso negato.

Query 5. L’elenco atteso di funzioni e firme, lo schema `public` e il confronto con `pg_get_function_identity_arguments` restano. Il ruolo si risolve con `LEFT JOIN` su `pg_roles`. Se l’oid manca, l’esito è `ruolo assente` e `has_function_privilege` non viene chiamata. `funzione assente`, `ruolo assente` ed `execute assente` sono esiti distinti. Se funzione e ruolo esistono, `can_execute` resta il booleano di `has_function_privilege`. Nessun grant è stato modificato.

Presenza di oggetti e ACL non sono test RLS con JWT. Nessun esito di questo script è `SUPERATO`. Lo stato resta `NON ESEGUITO`.

`supabase/tests/role_permissions_post_apply_catalog.sql` non è tracciato da Git. Rispetto a `HEAD`, questo audit compare solo come aggiunta: il diff non ha righe eliminate di questi due file. `AI_DELETED_CODE_REVIEW.md` è vuoto. Quel vuoto non prova l’assenza di regressioni.
