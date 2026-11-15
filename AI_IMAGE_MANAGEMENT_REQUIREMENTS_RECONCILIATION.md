# Registro di riconciliazione — sistema immagini

Data di questa fotografia: 2026-10-12, sera. Sviluppo avviato la stessa sera, senza applicare migration al database remoto e senza prove end-to-end.

## Aggiornamento stato — 2026-11-03 (sola lettura catalogo + repository)

Questa sezione **non riscrive** la fotografia del 2026-10-12: la conserva come verbale di quella sera. Aggiorna solo ciò che è cambiato sul remoto e nel repository dopo quella data.

| Tema | Stato al 2026-11-03 | Evidenza |
| --- | --- | --- |
| Visibilità pubblica + visite + nove scelte delete | Migrazione `20261012190000` **registrata sul remoto** | `schema_migrations`; policy `*_public/authenticated_read_published_city`; FK visite CASCADE assente |
| Campi candidatura Sponsor + quota media | Migrazione `20261012191000` **registrata**; colonne `sponsor_requests` (es. `public_name`) presenti; `assert_sponsor_media_quota` presente | Catalogo remoto |
| Contratto Gold + `delete_city_admin` vigente | Migrazione `20261101194500` **registrata**; `sponsors.region_id` presente; corpo delete/handle Gold | Catalogo + MD5 funzioni (verifica 2026-11-02) |
| Modale nove scelte | Client allineato (`CITY_DELETE_CHOICES`, 9 keep) | Codice `deleteCityOptionsState.ts` |
| Payload candidatura | `submitSponsorRequest` invia `public_name`, `website`, `public_phone`, `poi_id` | `sponsorRequestsService.ts` |
| Quota galleria Sponsor in upload | Funzione SQL presente; **nessun caller** in `src/` a `assert_sponsor_media_quota` / `check_sponsor_media_quota` | Grep repository |
| REQ-MAGIC / discovery automatica | `scheduleCityHeroWikimediaDiscovery` ancora richiamato da Magic Add | `useAiMagicCity.ts` |
| E2E / smoke delete città / browser anon | **Non eseguiti** in questa passata | — |
| `npm run typecheck` / E2E immagini | **Non rieseguiti** in questa passata; la nota del 12 ottobre su `LiveFeedHero.tsx` resta da riverificare | — |

Aggiornamento indice (solo le righe sotto; le altre restano al verbale 2026-10-12 finché non c’è una nuova prova di comportamento):

| ID | Stato aggiornato 2026-11-03 |
| --- | --- |
| REQ-CITY-DELETE | Codice + SQL remoto allineati alle nove scelte e al contratto Gold. **Comportamento delete non esercitato.** |
| REQ-USER-SAVES | Contratto SQL: visite non CASCADE; soft-path non cancella visite. **Non provato con una cancellazione reale.** |
| REQ-CITY-ORPHAN | Policy/API: da riesaminare rispetto al verbale 12 ottobre; gate URL diretto e smoke anon **non ripetuti**. |
| REQ-SPONSOR-ACCESS | Colonne remote presenti; payload client aggiornato. **Invio candidatura non rieseguito.** |
| REQ-SPONSOR-GALLERY | Quota SQL presente; **upload galleria non collega ancora la RPC** (gap integrazione). |
| REQ-MERGE | Stato remoto del merge non riletto in questa passata; resta il verbale precedente salvo prova nuova. |

## Sviluppo del 2026-10-12 — stato onesto

Il codice è stato modificato. Le migration sono solo nel repository. Non sono state applicate al remoto. Nessun test end-to-end è stato eseguito. `npm run typecheck` segnala ancora tre errori di sintassi in `src/components/community/liveFeed/LiveFeedHero.tsx`, file non toccato da questo intervento.

| Requisito | Codice in repository | Verifica |
| --- | --- | --- |
| REQ-CITY-ORPHAN / API pubbliche | Le API città e il manifest escludono bozza e città eliminate per chi non è admin. L’admin con sessione le vede ancora. Il messaggio di Q.2 è nel client. | Non provato in browser anonimo. |
| REQ-CITY-DELETE / REQ-USER-SAVES | Modale con nove scelte. Migration: niente cancellazione delle visite, niente CASCADE, policy di lettura solo per città pubblicate. | La funzione sul remoto è ancora quella vecchia finché la migration non viene applicata. Non eseguire una cancellazione città prima di allora: il client invia le chiavi nuove e la funzione vecchia le rifiuta. |
| REQ-SPONSOR-ACCESS | Un solo modale «Diventa Partner». Gold, Silver e shop sono riconosciuti. Guida e operatore aprono la categoria giusta. La segnalazione resta un suggerimento. Copertina, nome, sito, telefono, sottocategoria e id POI sono nel payload. Il tipo salvato segue il piano del listino. | L’invio fallisce sul remoto finché non esistono le colonne nuove. Nessuna candidatura è stata inviata. |
| REQ-SPONSOR-GALLERY | Migration `check_sponsor_media_quota`: Gold 10, Silver 5, guida 3, operatore 3, shop 15, tetto POI 10. | Nessun caricamento galleria chiama ancora la funzione. Foto grandi e piccole dello shop non sono distinguibili nello schema: non è stata inventata una colonna. |
| REQ-LIBRARY | Il cestino della cartella non mostra successo se Storage non conferma tutti i file. | X del dettaglio resta «Chiudi». Non esiste una RPC generica di scollegamento: non è stata inventata. Archivio sicuro già presente. Nessuna cancellazione eseguita. |
| REQ-SAFE-ART | Quattro stili e modifica delle sette chiavi storiche, senza rinominarle. | Non generata alcuna immagine. |
| REQ-PATRON-SAVE | Se la foto del patrono fallisce, compare «Dati salvati, foto non aggiornata». | Non simulato. |
| REQ-WM-POI / REQ-MAGIC | Tolti gli avvii automatici di Magic Add, creazione POI, bonifica, import di massa e Complete City. Il comando manuale POI, Hero e «Cerca Wikidata» sul personaggio resta. | Non provato a schermo. |
| REQ-MERGE | Migration che non trasferisce la foto del POI eliminato. | Non applicata e non eseguita. |
| REQ-SUSP | Non sviluppato in questo intervento. | — |

Le decisioni del Master Plan non sono state riscritte. Letture remote in sola lettura: 2026-10-11 e 2026-10-12. Il pomeriggio ha aggiunto il browser Admin e una lettura anonima delle tabelle. La sera ha riaperto le schede Media e ricontato i contenuti delle città non pubblicate. Il 2026-10-12 è stata fatta una richiesta HTTP di sola lettura sull’API locale. Nessuna scrittura, nessuna cancellazione, nessun merge. La frase del modale è quella approvata in Appendice Q.2, unica. Le nove scelte della cancellazione città sono il requisito del 2026-10-12: la frase precedente che trattava «sempre cancellato» come regola approvata è superata.

Questo file è l’unico registro attivo del delta e dello stato operativo. Non sostituisce il testo delle decisioni.

## Gerarchia

1. `AI_IMAGE_MANAGEMENT_MASTER_PLAN.md` — decisioni approvate. Un requisito che sta lì e non sta qui va aggiunto qui. Non si sceglie il codice al posto di una decisione.
2. Questo file — delta, gap, dipendenze, criteri, verifiche, blocchi.
3. Audit, analisi del 2026-09-27, piani di chiusura, audit di stato del 2026-10-07 — contesto ed evidenza. Non sono un secondo registro.
4. `AI_IMAGE_MANAGEMENT_MACROFASE_*_FILES.md` — perimetro della macrofase. Non introducono decisioni e non tengono lo stato.
5. `docs/testing/IMAGE_MANAGEMENT_E2E_MATRIX.md` e gli altri report di test — solo verifiche, con la natura dichiarata. Un PASS di quella matrice è analisi statica del codice. Non è typecheck, non è smoke, non è E2E, non è database remoto.

Se due decisioni del Master Plan confliggono, la voce qui è bloccata. Non si modifica il requisito per farlo coincidere con il codice.

Gli orari di apertura sono **FUORI SCOPE** di questo registro. Il file `AI_OPENING_HOURS_AUDIT.md` non è stato modificato in questa audit e non va riaperto da qui.

## Come si consulta

A ogni ripresa si aprono solo due file: il Master Plan per la decisione, questo file per il delta. L’audit indicato nella riga del requisito si apre solo se serve il dettaglio di quella verifica. Non si parte da una macrofase né da un piano di chiusura.

## Indice

| ID | Stato nel registro | Audit da aprire solo per quel tema |
| --- | --- | --- |
| REQ-WM-POI | Parziale, non verificato | `AI_IMAGE_STATUS_WIKIMEDIA_ALIGNMENT_AUDIT.md` sezioni 8–11; analisi 2026-09-27 §37–§38, §43 |
| REQ-D22 | Parziale, non verificato | Audit di stato sezione 10 |
| REQ-SPONSOR-GALLERY | Non implementato | Analisi 2026-09-27 §31.3, §32.3 |
| REQ-SPONSOR-ACCESS | Ingressi e salvataggio candidatura: confermati i difetti, nessuna prova di invio | Master Plan Appendice R |
| REQ-SUSP | Non implementato | Master Plan G.4, H.6 |
| REQ-REPORTS | Legacy ancora attivo | Audit di stato sezione 7; chiusura MF1–MF2 del 2026-09-18 |
| REQ-CITY-HERO | Resolver nel codice, non verificato; colonna legacy diversa | Audit di stato sezione 10 bis |
| REQ-UI | Parziale. Il 12 ottobre 2026, pomeriggio, libreria, segnalazioni, asset globali e lista città sono stati aperti. Tab Media di un POI no | Audit di stato sezione 12 |
| REQ-CITY-DELETE | IMPLEMENTATO DIVERSAMENTE: tre scelte in modale, cinque categorie sempre cancellate. Il requisito del 2026-10-12 è nove scelte | Master Plan H.1, 2026-10-12 |
| REQ-CITY-ORPHAN | Pubblico chiuso: deciso in Appendice P.3 e Q.2. ONLINE per categoria: ancora proposta | Master Plan P e Q.2 |
| REQ-MERGE | Implementato diversamente | Migration `20260924183300`; analisi §29–§30 |
| REQ-MAGIC | Deciso il 2026-10-11: niente ricerca automatica. Il codice la avvia ancora | Master Plan Appendice Q.1 |
| REQ-MANUAL-RESET-OBS | Trigger assenti nel codice letto, prove non eseguite | Master Plan L.1, L.2 |
| REQ-SAFE-ART | Diverso dal requisito | Master Plan G.6 |
| REQ-DECOM | Chiave hero ancora usata | Master Plan G.2, G.5, O |
| REQ-DB | Lettura remota 2026-10-11: conteggi, migration list, corpi di merge e delete città, policy Storage e RLS `cities` | Audit di stato sezione 13 |
| REQ-LIBRARY | Cestino cartelle Storage: successo a schermo, file non autorizzato alla DELETE | Master Plan §16 |
| REQ-TEST | Campagna non eseguita | `docs/testing/IMAGE_MANAGEMENT_E2E_MATRIX.md` |
| REQ-BACKFILL | Le foto di prova non si migrano (Q.3). Un backfill dei contenuti validi non è dimostrato | Master Plan Q.3 e Q.4 |
| REQ-PATRON-SAVE | Decisione approvata, codice non riesaminato in questa bonifica | Master Plan H.3, D-CONS-09 |
| REQ-USER-SAVES | Deciso in Q.2. Messaggio assente. Le visite si perdono solo nel ramo che cancella la riga città | Master Plan Appendice Q.2 |
| REQ-TEST-IMAGES | Sera 2026-10-11: i sette id, gli assignment e i file ci sono ancora. Hero Unsplash assente | Master Plan Appendice Q.3 |

D71, D78–D90 e D-CONS-01…36 sono decisioni del Master Plan, tabella §26. Quelle senza riga REQ sopra non sono annullate. Non vanno lette come completate: presenza di un file non è una prova. La sera del 2026-10-11 sono stati riletti sul codice e sul remoto i punti di questa passata: libreria, gate città, salvataggi, matrice §37.4, segnalazioni legacy, policy Storage. Il resto della tabella resta allo stato già scritto nelle sezioni REQ, oppure NON VERIFICATO se non ha una prova.

## Copertura

Il 2026-10-11, pomeriggio, sono stati letti il registro, la tabella delle decisioni del Master Plan (§26, D1–D90 e D-CONS-01–36), le appendici usate dai requisiti e l’Appendice Q. Non è stata riletta riga per riga l’analisi di esecuzione, la deep analysis, l’audit del 2026-09-19, il post-MF5, il piano di chiusura e le cinque macrofasi: restano storici. Le decisioni attive sono quelle della tabella §26 più l’Appendice Q, che sostituisce solo gli avvii automatici.

È stata eseguita una lettura remota in sola lettura, con il client del progetto. Nessuna RPC di scrittura è stata chiamata. Nessun test di comportamento.

## Perché esiste questo file

| Documento | Ruolo | Cosa non è |
| --- | --- | --- |
| `AI_IMAGE_MANAGEMENT_MASTER_PLAN.md` | Decisioni approvate. Ultimo aggiornamento delle decisioni: 2026-09-28. Appendici G–O del 2026-09-27. Il 2026-10-11 è stata sostituita solo la regola di lettura: l’audit non è più lo stato corrente. Le tabelle D-CONS non sono state riscritte. | Non è il registro del delta. |
| `AI_IMAGE_MANAGEMENT_CONSOLIDATION_EXECUTION_ANALYSIS_2026-09-27.md` | Dettaglio COSA / COME / TEST al 2026-09-27. | Storico. «Non implementata» è quella data. |
| `AI_IMAGE_MANAGEMENT_CONSOLIDATION_DEEP_ANALYSIS_2026-09-27_v5.md` | Evidenze di repository al 2026-09-28. | Storico. |
| `AI_IMAGE_MANAGEMENT_AUDIT.md` | Fotografia 2026-09-19. | Storico. Non è lo stato corrente. |
| `AI_IMAGE_MANAGEMENT_POST_MF5_GLOBAL_AUDIT.md` | Audit 2026-09-23, verdetto di allora NOT YET READY FOR CLOSURE. | Storico. |
| `AI_IMAGE_MANAGEMENT_FINAL_CLOSURE_PLAN.md` | Piano di chiusura al 2026-09-23, allora NON CHIUSO. La matrice «Source of Truth» di quel file è di quel giorno. | Storico. Non si aggiorna più per lo stato corrente. |
| `AI_IMAGE_MANAGEMENT_MF1_MF2_CLOSURE_AUDIT.md` | Verdetto statico del 2026-09-18. | Storico. Non è un E2E. |
| `AI_IMAGE_MANAGEMENT_MACROFASE_1_FILES.md` … `_5_FILES.md` | Perimetro di macrofase, settembre 2026. | Non sono un registro. |
| `AI_IMAGE_STATUS_WIKIMEDIA_ALIGNMENT_AUDIT.md` | Evidenza specialistica 2026-10-07: stati, segnalazioni, validazione, D-22, City Hero, CANCELLA FOTO. | Non è il registro. Non copre Sponsor, merge, City Delete, Magic Add, Safe-Art. |
| `docs/testing/IMAGE_MANAGEMENT_E2E_MATRIX.md` | Checklist MF5. PASS = analisi statica. | Non è un E2E eseguito. |
| `AI_IMAGE_MANAGEMENT_CITY_DELETE_ORPHAN_VISIBILITY_PLAN.md` | Piano 2026-09-30. Contiene proposte e chiusure locali. | Non è una fonte di decisioni. Vedi REQ-CITY-ORPHAN. |
| `AI_DELETED_CODE_REVIEW.md` | Appunto temporaneo delle righe tolte nella review corrente (WF-RV-01). | Non è documentazione di Image Management. |
| Questo file | Unico registro del delta. | Non è una nuova decisione. |

La lettura remota del 2026-10-11 non è una `migration list`. Dice quali funzioni sono esposte e quanti dati ci sono. Non dice che ogni migration del repository sia applicata, e non legge il corpo SQL remoto.

## Come leggere gli stati

- `COMPLETATO E VERIFICATO` — serve una prova del comportamento, con comando o sessione, data e esito. L’analisi statica, il typecheck, lo smoke, l’E2E e la lettura del database remoto sono prove diverse e non si sostituiscono. In questo registro non c’è nessuna voce in questo stato. Un PASS della matrice E2E è analisi statica, non questo stato.
- `IMPLEMENTATO, NON VERIFICATO` — il codice o la migration nel repository fanno la cosa decisa. Non c’è un’esecuzione.
- `PARZIALMENTE IMPLEMENTATO` — una parte del requisito c’è, un’altra no.
- `NON IMPLEMENTATO` — il requisito approvato non ha un percorso nel repository.
- `IMPLEMENTATO DIVERSAMENTE` — c’è un comportamento, e non è quello scritto nella decisione.
- `LEGACY ANCORA ATTIVO` — il percorso che la decisione voleva togliere è ancora raggiungibile.
- `BLOCCATO DA DIPENDENZE` — non si chiude finché un altro requisito non è vero.
- `NON VERIFICABILE CON GLI ACCESSI DISPONIBILI` — servono database, browser o un test non eseguito.
- `DA CHIARIRE — NON MODIFICARE IL REQUISITO` — due testi approvati non si lasciano ridurre a uno solo senza una decisione nuova.

## Perché il quadro sembrava chiuso

Evidenza diretta, non un’ipotesi.

1. Il Master Plan, Appendice G, 2026-09-27, scrive: fase decisionale CHIUSA e, sulla stessa pagina, «Implementazione: non ancora eseguita».
2. L’analisi di esecuzione dello stesso giorno scrive che la priorità D-22 è decisa e non implementata, e che le quote Sponsor sono decise e assenti nel codice.
3. Il commit `2026-10-07 18:56` ha messaggio «Complete Wikimedia image management and diary media alignment». Il commit contiene resolver, validazione, hard delete, discovery e anche i due audit di stato. Il messaggio dice «Complete» sul perimetro dei file committati. Non dice che le Appendici G–O sono tutte nel codice.
4. L’audit di stato del 2026-10-07 verifica il modello file/utilizzo e i resolver. Non elenca INT-SPONSOR, INT-MERGE-IMG-01, INT-SAFE-ART-RESTORE-01, INT-13, INT-REP-DECOM-01.

Conclusione supportata da queste quattro evidenze: «chiuso» nei documenti di settembre è la chiusura delle decisioni. «Complete» nel commit di ottobre è la chiusura del perimetro committato quel giorno. Nessuno dei due testi è un verbale che ogni INT delle Appendici G–O abbia un test passato.

Non è determinabile, da questi file, un momento unico in cui un report abbia dichiarato superato un criterio di accettazione di Sponsor, merge survivor-only o Safe-Art. Quei criteri, nell’analisi del 2026-09-27, erano ancora da eseguire.

---

## REQ-WM-POI — Wikimedia POI

Fonte: Master Plan Appendice I.1, I.2, J.1–J.4, N.2, O.1–O.2. Dettaglio: Execution §37–§38, §43. ID già usati: D-CONS-16, D-CONS-17, D-CONS-18, D-CONS-19, INT-POI-REAL-DISCOVERY-01.

Requisito attivo, Appendice Q.1:

- Un orchestratore `poiRealImageDiscoveryService`.
- L’unica attivazione ammessa è il comando manuale dell’amministratore. I trigger A, B e C del 2026-09-27 sono superati.
- Esclusi, e già coerenti con Q.1: salvataggio di una scheda già esistente, Auto-Fix Tax, cambio Pubblica/Bozza, Osservatorio, Reset Img, creazione manuale della città.
- Una pipeline: `wikidataLookupService` → conferma se serve → `commonsDownloadPipeline`. Fail-closed. Nessuna seconda pipeline.
- Salvata non significa pubblica. Pubblica solo con `pois.wikimedia_public_enabled` true e con D-22. Default del toggle: false.
- Esempio ufficiale: POI nuovo, file Wikimedia in pancia, pubblico ancora placeholder finché il toggle è spento.
- Link Commons nel tab Media: `source_url`, componente `WikimediaSourceLink`.

Stato: **NON IMPLEMENTATO** sull’avvio solo manuale. La pipeline e il toggle spento sono nel codice. L’avvio automatico è ancora collegato. Nessuna prova runtime.

Evidenza nel repository:

- `src/services/poi/poiRealImageDiscoveryService.ts` esiste. Attivazioni nel tipo: `on_create`, `mass_import`, `bonifica`, `manual_api`.
- Chiamate da togliere, ricerca testuale del 2026-10-11: `poiWrite.ts` (`on_create`); `stagingService.ts` (`mass_import`); `usePoiActions.ts` e `useAiValidation.ts` (`bonifica`). Il manuale è `useWikimediaEntityImport.ts`.
- Ricerche Wikidata partite senza comando, stessa ricerca: `usePeopleAI.ts` dopo il salvataggio di un personaggio importato; `useAiCompleteCity.ts` dopo ogni personaggio inserito. La seconda chiamata in `usePeopleAI.ts`, dentro `selectWikidataCandidate`, è la conferma dell’amministratore e resta.
- `commonsDownloadPipeline` è il download usato da questo servizio.
- Colonna e RPC del toggle POI: migration `20261001200000_set_poi_wikimedia_public_enabled.sql`. Il resolver D-22 scarta l’origine `wikimedia` se il toggle è spento (`poiImageD22Resolver.ts`).
- `src/components/admin/media/WikimediaSourceLink.tsx` esiste.
- Validazione, quarantena e `wikimedia_validated`: audit di stato 2026-10-07, sezioni 8 e 9. Registrazione migration al 2026-10-06. Effetto sulle righe: non verificato.

Gap:

- Non è stata percorsa in questa attività la catena di ogni pulsante (Flash, City Audit, Regional, Validazione Pro) fino a una delle quattro attivazioni. I call site trovati sono quelli sopra.
- Licenza, credit e source nel percorso di import non sono stati rieseguiti.
- Toggle OFF/ON non è stato provato su un POI.
- L’audit di stato 2026-10-07 non è un test di questa pipeline.

Verifica: non eseguita (né browser, né RPC, né riga di database).

Criterio di accettazione: un POI nuovo, una bonifica, un import e Magic Add non chiamano la ricerca; il comando manuale sì; il pubblico mostra il placeholder finché il toggle è spento; il link Commons si apre dal tab Media. Dimostrazione: sessione registrata, non la sola presenza del file.

Dipendenze: REQ-D22, REQ-UI.

---

## REQ-D22 — Priorità immagini POI

Fonte: Master Plan Appendice G.3 e L.3. ID: D-CONS-06, INT-01, INT-01b.

Requisito: Sponsor → Admin → Real/Wikimedia → Community → AI → Placeholder. Cascata deterministica. Niente downgrade automatico. L’Admin può sostituire, sospendere, rimuovere, ripristinare. Il toggle Wikimedia non promuove da solo sopra Sponsor o Admin. `verified_real` sta nel gradino Real/Wikimedia e non dipende dal toggle.

Stato AS-IS: `PARZIALMENTE IMPLEMENTATO`.

Evidenza:

- `POI_D22_TIER_ORDER` in `src/domain/poi/poiImageD22Resolver.ts` è quell’ordine.
- `poiImageReadService.ts` chiama `resolvePoiPublicImageByD22`.
- L’audit di stato 2026-10-07, sezione 10, descrive le condizioni di eleggibilità. Esecuzione pubblica: non verificata, anche lì.
- `is_media_asset_publicly_usable` non conosce `admin_blocked` né `wikimedia_validated`. Non è questo resolver. Le upsert patrono la usano ancora.

Gap:

- Origine `sponsor` è nel tipo e nel resolver. Nessun writer in `src` assegna `originType: 'sponsor'` o `origin_type: 'sponsor'`. Il primo gradino non ha una foto che lo alimenti. Vedi REQ-SPONSOR.
- Un save POI con URL Admin passa da `save_poi_with_image_assignment` con `p_origin_type` admin. Non è stato dimostrato che questo save rifiuti di coprire uno Sponsor, perché lo Sponsor non viene scritto.
- Badge di provenienza in lettura pubblica: non verificato in questa attività.

Verifica: non eseguita sul pubblico.

Criterio di accettazione: con candidati di ogni origine, l’URL pubblico è quello del gradino più alto eleggibile; spegnere il toggle toglie solo Wikimedia; sospendere o cancellare il gradino alto fa salire il successivo senza scrivere un nuovo assignment di ripiego, salvo i casi in cui una decisione distinta chieda una nuova primary (REQ-SUSP).

---

## REQ-SPONSOR-GALLERY — Gallerie e quote Sponsor

Fonte: Execution §31.3 e §32.3, ripresa nel Master Plan G.3. ID: INT-SPONSOR-01, INT-SHOP-SPONSOR-01.

Quote approvate, da non ridurre:

| Piano | Minimo in adesione | Massimo, anche dopo |
| --- | --- | --- |
| Gold POI | 1 | 10 |
| Silver POI | 1 | 5 |
| Guida turistica | 1 | 3 |
| Tour operator | 1 | 3 |
| Digital Shop foto grandi | 1 | 5 |
| Digital Shop foto piccole | 1 | 10 |
| Digital Shop totale | — | 15 |
| POI Sponsor | 1 | 10 |

Enforcement previsto: frontend, backend e database. RPC nominata nel piano: `check_sponsor_media_quota`. Minimo obbligatorio all’adesione. Massimo anche sugli upload successivi.

Stato AS-IS: `NON IMPLEMENTATO`.

Il percorso del pulsante e i dati persi in candidatura sono in REQ-SPONSOR-ACCESS. Le quote foto restano assenti.

Evidenza: ricerca nel repository di `check_sponsor_media_quota` e di una scrittura `origin_type = sponsor`: nessun risultato in `src` né nelle migration cercate. `PoiMediaTab` ha una sezione che elenca le foto già classificate `sponsor`. La sera del 2026-10-12, sul POI Santa Croce, quella sezione dice «Nessuna foto sponsor collegata». `SponsorForm` non invia orari e non risulta un upload di galleria verso `media_assets`. L’analisi del 2026-09-27 dichiarava le quote assenti. Non risulta una migration successiva che le introduca. Gli orari di apertura non sono stati indagati.

Gap: intero requisito.

Verifica remota, 2026-10-11, sola lettura dello schema esposto: `check_sponsor_media_quota` non compare nell’elenco delle funzioni. **VERIFICATO** come assenza. Non è stata chiamata una funzione che scrive.

Criterio di accettazione: un’adesione sotto il minimo fallisce; un upload sopra il massimo fallisce in UI, nel servizio e nel database; i tre controlli rifiutano lo stesso caso; le foto accettate hanno origine `sponsor` e entrano in D-22.

Dipendenze: REQ-D22, REQ-SUSP.

---

## REQ-SPONSOR-ACCESS — Ingressi Partner e dati della candidatura

Fonte: Appendice R, 2026-10-12. Lettura del codice, senza invii e senza pagamenti. Nessun test a schermo in questa verifica: la schermata «Diventa Partner» è quella fornita dal proprietario.

### Due finestre, un solo salvataggio

`SponsorModal` è la finestra intitolata «Diventa Partner». La apre `AdminModals` quando il modale attivo è `sponsor`. Dentro ci sono `SponsorTypeSelector`, `SponsorPricingSelector`, `SponsorForm` e `useSponsorFormLogic`. L’invio chiama `submitSponsorRequest` in `sponsorRequestsService.ts` e inserisce una riga in `sponsor_requests` con stato `pending`.

`PoiClaimModal` è un’altra finestra, titolo «Gestisci: {nome}». La apre `FeatureModals` dal POI, quando il pulsante «Segnala / Rivendica» chiama `onSuggestEdit`. Non contiene le quattro categorie. Ha quattro schede: Gold, Silver, Bottega, Segnala errore. Le prime tre riusano gli stessi `SponsorPricingSelector`, `SponsorForm` e `useSponsorFormLogic`. La quarta chiama `addSuggestion` e scrive in `suggestions`, tipo `edit_info`. Non è una candidatura.

Gold e Silver della scheda POI sono i due piani di Attività commerciale (`REGIONAL_ACTIVITY` e `LOCAL_ACTIVITY`). Bottega è `DIGITAL_SHOWCASE`. Guida e Tour Operator esistono solo in «Diventa Partner».

### Categorie, piano iniziale, prezzo

Le quattro categorie di «Diventa Partner» sono nel codice: Attività commerciale (`LOCAL_ACTIVITY`), Bottega & Shop (`DIGITAL_SHOWCASE`), Tour Operator (`TOUR_OPERATOR`), Guida Turistica (`TOUR_GUIDE`). Dentro Attività commerciale il listino può mostrare Silver e Gold. Gli altri tre gruppi hanno un solo tipo di piano. I prezzi arrivano da `pricing_versions` tramite `getPricingVersions`. Il riepilogo mostra nome, durata, prezzo e la scritta «+ IVA». Non calcola un importo IVA e non lo salva. Il numero di partita IVA è un campo del modulo e viene salvato in `vat_number`.

Se nessuno passa un tipo valido, la finestra parte su Attività commerciale e il selettore prende la durata più corta del primo piano, cioè Silver. `SponsorModal` legge `modalProps.sponsorType`. Home, città e sidebar passano invece `sponsorTier` con i valori `gold` o `silver`. Quei valori vengono ignorati. Il pulsante Shop passa `shop`, che non è un tipo di piano: `AppRouter` lo scarta e la finestra si apre ancora su Attività commerciale.

Nella finestra del POI la scheda iniziale è Gold, e il listino preseleziona il piano Gold. È un comportamento diverso da «Diventa Partner».

### Cosa viene salvato e cosa si perde

L’insert scrive: ragione sociale, partita IVA, referente, email e telefono di amministrazione, indirizzo, comune scelto nel modulo, descrizione (anche nel campo `message`), tipo della categoria, id del listino, profilo e proprietario. Per la guida aggiunge le lingue. Per guida e operatore aggiunge il numero di licenza. Lo stato è `pending`.

Il piano Gold non finisce nella colonna `type`. Quella colonna resta `LOCAL_ACTIVITY` anche se la card scelta è Gold. L’id del listino Gold è in `pricing_version_id`. In amministrazione, `SponsorTable` mostra il badge GOLD solo se `type` è `REGIONAL_ACTIVITY`, e SILVER se `type` è `LOCAL_ACTIVITY`. Una scelta Gold può quindi comparire come Silver. L’attivazione usa l’id del listino, non il badge.

Dati raccolti e non scritti:

| Dato | Dove si ferma |
| --- | --- |
| Identificativo del POI | `PoiClaimModal` lo ha. Non esiste nel payload né in `sponsor_requests`. La richiesta non è riconducibile al POI. |
| Foto di copertina | Il file resta nello stato del modulo. L’asterisco in interfaccia non blocca l’invio. `handleSubmit` non passa `imageUrl`. La colonna `image_url` esiste e resta vuota. |
| Nome insegna | Obbligatorio nel modulo. Nessuna colonna, non entra nell’insert. |
| Categoria scelta nel menu | Obbligatoria per attività e bottega. L’insert scrive `poi_category` fisso (`discovery` o `shop`), non la voce scelta. `poi_sub_category` esiste e non viene compilata. |
| Sito e telefono pubblico | Presenti nel modulo, assenti dall’insert. Il telefono salvato è quello di amministrazione. |
| Orari | Presenti nel modulo, assenti dall’insert. Fuori scope: non si decide qui come trattarli. |
| Comune del POI | Non viene copiato. L’utente deve riselezionarlo. Un comune diverso associa la richiesta a un’altra città. |

Il prezzo numerico non è copiato sulla riga: resta solo l’id del listino.

`SponsorModal`, se l’invio va a buon fine, richiama subito `resetForm` mentre è ancora aperto. La schermata di successo può essere cancellata nello stesso momento. Non è stato provato a schermo.

### Pulsanti

| Punto | Testo | Apre oggi | Categoria iniziale |
| --- | --- | --- | --- |
| Scheda POI, `PoiInfoSection` | Segnala / Rivendica | `PoiClaimModal` | Scheda Gold. Manca l’id POI al salvataggio. |
| Pagina città, `CityGuidesTab` | Sei tu? Rivendica Profilo | `SuggestionModal`, suggerimento `edit_info` | Nessuna. Si perde l’id della guida. Resta il nome. |
| Pagina città, `CityTourOperatorsTab` | Sei il proprietario? Rivendica | Stesso suggerimento | Nessuna. Si perde l’id dell’operatore. |
| Header città, `CityHeader` | SPONSOR | «Diventa Partner» | Attività commerciale / Silver. Il `gold` passato non arriva. |
| Placeholder Partner Gold o Silver, home e categorie | Partner, Partner Gold, Partner Silver | «Diventa Partner» | Sempre Attività commerciale / Silver. |
| Shop, `ShopHeader` e colonna partner | Sponsor | «Diventa Partner» | Attività commerciale, non Bottega. Il valore `shop` viene scartato. |
| Scheda POI in itinerario e in admin | Il pulsante non c’è | Nessuna finestra | `onSuggestEdit` non è collegato. |

Servizi città: «Segnala Errore» e «Aggiungi servizio» aprono i suggerimenti. Non sono pulsanti Sponsor. Restano così.

`FeatureModals` ha un ramo che, per le schede città del gestore modali, aprirebbe `PoiClaimModal` con un POI finto (`id: temp`). Non risulta un chiamante che apra quelle schede da lì. Il percorso vivo della pagina città è `CityDetailContent`.

Non esiste una funzione che assegni la scheda a chi invia la candidatura. Il testo della scheda Segnala dice di usare Gold, Silver o Bottega «per rivendicare»: è solo un invito alla candidatura.

### Decisioni ancora aperte

Gli orari compilati nel modulo non si salvano. Il sistema orari è fuori scope. Non si inventa qui il comportamento.

Non resta da decidere se creare una rivendicazione separata: il proprietario l’ha esclusa.

### Criteri di accettazione

Non eseguiti.

- «Sponsor/Segnala» sul POI apre «Diventa Partner» sulla categoria Attività commerciale, oppure la segnalazione. La segnalazione scrive ancora un suggerimento, non una riga `sponsor_requests`.
- «SEI IL PROPRIETARIO? DIVENTA SPONSOR» apre «Diventa Partner».
- Dalla guida la categoria iniziale è Guida Turistica. Dal tour operator è Tour Operator. Dal negozio è Bottega & Shop. Da un posto Gold il piano iniziale è Gold. Da un posto Silver è Silver.
- Una candidatura partita da un POI conserva l’id di quel POI.
- La copertina scelta compare sulla richiesta, in `image_url` o in un file raggiungibile da chi esamina.
- Nome insegna, categoria scelta, sito e telefono pubblico compilati sono visibili sulla richiesta.
- Il badge in amministrazione coincide con la card scelta: Gold non compare come Silver.
- `pricing_version_id` è quello della durata e del piano selezionati. Partita IVA, referente, email e telefono di amministrazione coincidono con il modulo.
- Gli altri ingressi già corretti non cambiano destinazione. I pulsanti «Segnala Errore» dei servizi restano suggerimenti.

Stato: difetti confermati sul codice. Sviluppo non iniziato. Codice, database e dati non modificati in questa verifica.

---

## REQ-SUSP — Sospensione Sponsor

Fonte: Master Plan G.4 e H.6. ID: D-CONS-12, INT-SUSP-ADMIN-01, INT-SPONSOR-NOTIF-01. Ordine: D-29 nell’analisi del 2026-09-27.

Requisito:

- L’Admin non sceglie a mano la sostituta.
- Tra le Sponsor valide, la successiva è la prossima per `created_at` crescente, spareggio `assignment_id` o `media_asset_id`.
- Se non restano Sponsor valide, cascata D-22.
- Una notifica per operazione, template `sponsor_photo_suspended`, titolo «Foto Sponsor non più attiva», anteprime in `link_data.suspendedPreviews`, dedup `suspensionOperationId`.
- Operazioni diverse: notifiche diverse.

Stato AS-IS: `NON IMPLEMENTATO` per la notifica e per la scelta della Sponsor successiva. La sospensione del file come blocco Admin è un’altra operazione, descritta nell’audit di stato sezione 4 (`admin_blocked`): nasconde il file, non riscrive gli assignment, non invia la notifica Sponsor.

Evidenza: nessun riferimento a `sponsor_photo_suspended` in `src`. `SuspendMediaAssetModal` esiste ed è il blocco/sospensione admin del file, non il flusso D-29.

Gap: notifica, ordine di caricamento, persistenza di una nuova primary Sponsor.

Verifica: non eseguita.

Criterio di accettazione: sospendere la primary Sponsor di un POI con due altre Sponsor fa comparire la più vecchia tra le rimanenti, senza scelta manuale; la notifica contiene le anteprime di quell’operazione; una seconda sospensione crea una seconda notifica; se non restano Sponsor, il pubblico segue D-22.

Dipendenze: REQ-SPONSOR-GALLERY, REQ-D22. Senza foto Sponsor il criterio non è eseguibile.

---

## REQ-REPORTS — Segnalazioni

Fonte: Master Plan G.7 e H.2. ID: INT-REP-DECOM-01.

Requisito: `content_reports` è l’unica fonte. Eliminare `famous_person_photo_reports` e `patron_photo_reports`, i servizi, i badge e le RPC legacy, dopo aver conservato ciò che va conservato nello storico deciso. Coda `verify_ai_image` separata dalla validazione Wikimedia. Conteggi e badge dell’hub allineati a `content_reports`, non ai conteggi legacy.

Stato AS-IS: `LEGACY ANCORA ATTIVO` insieme a un percorso nuovo `PARZIALMENTE IMPLEMENTATO`.

Evidenza:

- `content_reports` e il guard di una sola `image_abuse` aperta: migration `20261002218000`. Dettaglio nell’audit di stato sezione 7. Esecuzione: non verificata.
- `verify_ai_image` separata da Wikimedia: audit di stato sezione 11, migration `20261002215000`.
- `src/services/famousPerson/famousPersonPhotoReportService.ts` legge e scrive ancora `famous_person_photo_reports`.
- `patron_photo_reports` è nel tipo generato e viene cancellata nel ramo CANCELLA di `delete_city_admin` (`20260929100000`).
- La city delete, commento nella stessa migration: `content_reports` non si cancellano; sul hard-delete `city_id` diventa null.

Il 2026-10-11 e di nuovo il 2026-10-12, anche nel pomeriggio, le due tabelle legacy e `content_reports` hanno zero righe. `check_sponsor_media_quota` resta assente (`pg_proc` = 0). `submit_community_poi` è assente da `pg_proc` (0). La funzione di merge c’è ancora (1) e il corpo remoto contiene ancora `v_should_transfer`. Non c’è uno storico da spostare.

Nel browser, stesso pomeriggio, utente Admin All. La voce Segnalazioni mostra il numero 1. Dentro, scheda Community, c’è un suggerimento di luogo «PROVA · Torre del Greco», non una riga di `content_reports`. Le schede Abuso personaggio e Abuso foto non elencano segnalazioni. Non ho cambiato stati. I servizi scrivono ancora le tabelle vecchie: finché restano, le tabelle non si tolgono. Non serve una scelta del proprietario sul destino delle righe, perché non ce ne sono. Prima di un drop futuro serve un conteggio nuovo, non questo.

Writer e letture ancora nel repository, sera del 2026-10-11:

- `famousPersonPhotoReportService.ts`: insert, lista admin, conteggio, aggiornamento, `blockFamousPersonPhotoReportAndClearOfficialPhoto`.
- `famousPersonAdminCountsService.ts`: somma quel conteggio. `AdminDashboard.tsx` lo mostra.
- `patronPhotoReportService.ts`: `createPatronPhotoReport`, lista, conteggio, aggiornamenti.
- `patronAdminCountsService.ts` e lo stesso dashboard.
- Funzione `block_famous_person_photo_report_and_clear` (`20260907120000`, privilegi in `20260908120000`).
- `delete_city_admin` cancella `patron_photo_reports` e, se i personaggi sono in CANCELLA, `famous_person_photo_reports`.
- Trigger `trg_famous_person_photo_reports_updated_at` nella migration del 2026-08-27.
- Nessun componente, fuori da questi servizi, importa le funzioni di insert. Ricontrollato la sera del 2026-10-12: `createFamousPersonPhotoReport` e `createPatronPhotoReport` non hanno import. Il dashboard usa solo i conteggi. «Segnala abuso» passa da `ReportAbuseModal` a `content_reports`. Non ho inviato una segnalazione.

Si spengono prima i conteggi e le funzioni rimaste. Poi, a conteggio nuovo zero, si possono togliere tabelle, trigger, funzione di blocco e tipi. Non ora.

L’hub è stato aperto nel browser il 12 ottobre 2026. Il numero 1 è un suggerimento di luogo, non una segnalazione foto.

Criterio di accettazione: una segnalazione nuova finisce solo in `content_reports`; i badge dell’hub non sommano le tabelle legacy; le tabelle legacy non sono più scritte. Prima del drop: ricerca senza caller e conteggio nuovo a zero.

---

## REQ-CITY-HERO — City Hero

Fonte: Master Plan L.3, L.4, K.1, K.2, N.1. ID: D-CONS-21, D-CONS-22, D-CONS-25, D-CONS-26, D-CONS-27, INT-CITY-HERO-RESOLVER-01.

Requisito:

- Admin → Real/Wikimedia → Community → AI → Placeholder. Nessuno Sponsor.
- Un resolver. Magic Add non avvia la ricerca (Q.1). Il testo di K.1 che prevedeva l’hook è superato.
- `cities.wikimedia_hero_public_enabled` default false.
- OFF: il file resta, non entra in cascata. ON: entra se valido. Admin vince se presente.
- Nessun pulsante «Usa come copertina».
- `entity_type = city` e `entity_id = city_id`.
- `global_settings.hero_image` non è l’hero di città. È il placeholder di piattaforma, e la sua rimozione è REQ-DECOM, solo a consumer zero.

Stato AS-IS: `IMPLEMENTATO, NON VERIFICATO` sul resolver e sul contratto SQL. `IMPLEMENTATO DIVERSAMENTE` sulla colonna Admin, che resta un ingresso legacy accanto agli assignment.

Evidenza, già scritta nell’audit di stato 2026-10-07 sezione 10 bis e ricontrollata come ancore il 2026-10-07:

- `resolveCityHeroDisplayUrl` e `CITY_HERO_TIER_ORDER`.
- `cityHeroReadService`: filtri `entity_type = city`, entrambi gli id, ruolo `gallery`, `is_current`, stati `active` e `restored`.
- Migration `20261002219000`: se città, `entity_id` diverso da `city_id` solleva eccezione.
- Default toggle: `20260928100000`, `DEFAULT false`.
- Upload Admin di `cities.hero_image` tramite `uploadPublicMedia`: senza assignment. Il reader lo usa solo se `hero_status` è `real` e nessun candidato Admin, anche non pubblicabile, ha lo stesso file.
- `global_settings` chiave hero: letta come placeholder di piattaforma in `cityHeroReadService` (`SETTINGS_KEYS.HERO_IMAGE`) e ancora scritta da `useAdminHeaderManager.ts`.

`cityHeaderImageUrl` in `src/myspace/resolveCityPresentation.ts` non ricalcola la cascata: legge `city.heroImage` e lo passa a `resolveCityPresentation` come URL già risolto. Se il summary arriva da `applyCityHeroD22ToSummaries`, l’URL è quello del resolver. Un summary che non è passato di lì mostra il campo com’è. Questo percorso non è stato eseguito.

Verifica: browser e dati reali non eseguiti il 2026-10-11.

Criterio di accettazione: con toggle spento una Wikimedia di città non è la copertina; con toggle acceso e senza Admin lo è, se valida; la colonna `hero_image` non pubblica un file `admin_blocked` o non validato al posto della cascata; MySpace e la scheda città mostrano lo stesso URL.

---

## REQ-UI — UI immagini

Fonte: Master Plan I.3, H.7. ID: INT-WM-SOURCE-LINK-UI-01. Più i vincoli di badge, licenza, credit già nel principio del Master Plan sezione 2 (trasparenza reale / AI / placeholder).

Stato AS-IS: `PARZIALMENTE IMPLEMENTATO`.

Evidenza: `PoiMediaTab`, `TabMedia`, `WikimediaSourceLink`, `WikimediaValidationModal`, modale CANCELLA FOTO. Il 12 ottobre 2026, sera, nel browser da Admin All, senza salvare: scheda Media di Torre del Greco e scheda Media del POI Basilica Pontificia di Santa Croce. La città mostra copertina e card su placeholder, campi URL vuoti, toggle Wikimedia Hero su OFF. Il POI è Pubblico, toggle Wikimedia acceso, e la scheda scrive «Nessun asset Wikimedia collegato a questo POI». Non c’è un link Commons. Valida e Blocca foto sono spenti. Sponsor, Admin, Community e AI sono vuoti. Il placeholder di categoria è visibile. Non ho premuto il toggle, API WIKIMEDIA, Salva, Pubblica o Elimina.

Sulla home, larghezza 390 e 768, le quattro città pubblicate ci sono e Agropoli no. Non c’è scorrimento orizzontale della pagina. Un tasto Tab non ha spostato il focus dal corpo della pagina. Non è una prova completa di tastiera, telefono reale o errore di caricamento.

Gap: la home è stata vista a 390 e a 768 pixel, senza telefono fisico. Errori di caricamento, credit e link Commons su un asset davvero collegato restano senza prova.

Criterio di accettazione: su un POI e su una città, tab Media mostra provenienza, licenza, credit e link Commons quando l’asset li ha; CityHeader e CityCard usano l’URL del resolver; una prova desktop e una prova larga da telefono sono registrate, inclusi errore di caricamento e assenza immagine.

---

## REQ-CITY-DELETE — Cancellazione città

Fonte: Master Plan H.1, I.4, J.5. ID: D-CONS-20, INT-09.

Requisito:

- Solo `admin_all`. Admin limited escluso.
- Modale con CONSERVA/CANCELLA per le categorie decise, inclusi i personaggi.
- CONSERVA non distrugge immagini: stesso `city_id`, storico, relink se la città rinasce con lo stesso id.
- `content_reports` mai cancellati.
- RPC atomica. Niente CASCADE che cancelli assignment e report quando la scelta è CONSERVA.
- Soft-delete della città se restano contenuti conservati.

Stato AS-IS: `PARZIALMENTE IMPLEMENTATO`.

Evidenza:

- `delete_city_admin` in `20260929100000`: `assert_td_admin_all`, opzioni `keepUserPhotos`, `keepPOIs`, `keepPeople`.
- `DeleteCityOptionsModal` e `CitiesListTab`: il pulsante è titolato per `admin_all` (`isSuperAdmin`).
- Commento SQL: `content_reports` non si cancellano; sul hard-delete `city_id` diventa null.
- Nel ramo personaggi CANCELLA la funzione cancella `famous_person_photo_reports`. È il legacy di REQ-REPORTS, non `content_reports`.
- Negozi: il commento SQL dice sempre CANCELLA.

Gap, aggiornato il 2026-10-12. Non è stata eseguita una cancellazione. Il relink non è stato provato. In `CitiesListTab` il pulsante Del c’è solo se `currentUser.role === 'admin_all'`. La funzione inizia con `assert_td_admin_all()`. Un Admin limited che chiamasse la RPC da solo verrebbe rifiutato dal database: è nel testo SQL, non è stato provato con un login da moderatore.

Nel browser, stesso pomeriggio, la barra dice Admin-All. In Edit City il pulsante Del è visibile sulle righe. Il modale non è stato aperto: aprirlo avvia il percorso di cancellazione e non è stato confermato. I contatori di quella schermata dicono Online 4, Bozza 0, Mancanti 19. Nel codice «Bozza» è una città non pubblicata che ha già contenuti generati; «Mancanti» è non pubblicata senza quei contenuti. Non è il conteggio dello stato `draft` del database. Ci sono anche «+ Città (AI)» e «+ Città Manuale». Non sono stati usati.

Requisito vigente, H.1 del 2026-10-12, non riaprire: nove scelte indipendenti. §37.4 F, che cancellava sempre negozi, eventi, servizi, guide e operatori, è superato. Foto community e foto patrono sono due scelte, non una.

| Categoria | In modale oggi | SQL oggi | Chiave verso `cities` letta il 2026-10-12 | Richiesto |
| --- | --- | --- | --- | --- |
| Foto community | Sì, insieme al patrono (`keepUserPhotos`) | Se CANCELLA: revoca e delete `photo_submissions` | `photo_submissions`, senza azione esplicita (il default impedisce di cancellare la città se restano righe) | Scelta propria |
| Foto patrono | No, sta nella stessa scelta | Se CANCELLA: delete gallery, revoke primary, delete suggerimenti e report legacy | `city_patron_gallery` RESTRICT | Scelta propria |
| Personaggi | Sì, `keepPeople` | Delete solo se CANCELLA | `city_people`, default | Scelta, già prevista |
| POI | Sì, `keepPOIs` | Delete solo se CANCELLA, con pulizia immagini | `pois`, default | Scelta, già prevista |
| Negozi | No | `DELETE FROM shops` sempre | colonna `city_id`, nessuna chiave esterna | Scelta. Oggi è un difetto |
| Eventi | No | `DELETE FROM city_events` sempre | chiave, default | Scelta. Oggi è un difetto |
| Servizi | No | `DELETE FROM city_services` sempre | chiave, default | Scelta. Oggi è un difetto |
| Guide | No | `DELETE FROM city_guides` sempre | chiave, default | Scelta. Oggi è un difetto |
| Tour operator | No | `DELETE FROM city_tour_operators` sempre | colonna `city_id`, nessuna chiave esterna | Scelta. Oggi è un difetto |

`content_reports`: la funzione non le cancella; sul hard path mette `city_id` a null. La chiave remota è `ON DELETE SET NULL`. Coerente con «non cancellare le segnalazioni nuove». I report legacy di personaggi e patrono hanno `ON DELETE CASCADE`: sul hard path spariscono anche se la scelta fosse CONSERVA, se non si toglie la cascata. `user_visited_cities` è `ON DELETE CASCADE` e in più la funzione la svuota. `entity_image_assignments` è RESTRICT, non CASCADE: la frase vecchia di H.1 che diceva CASCADE è superata dal vincolo letto oggi. `entity_image_history` è SET NULL.

Correzione: un flag per ciascuna delle nove; il SQL cancella solo se la scelta è CANCELLA; se una scelta è CONSERVA la riga città resta e il `city_id` resta; le cascate che cancellano visite o report contro la scelta si tolgono. Solo `admin_all`, già nel `PERFORM assert_td_admin_all()`.

Verifica: non eseguita. Applicazione remota della migration: non riverificata il 2026-10-11.

Criterio di accettazione: un `admin_all` esegue CONSERVA e CANCELLA su ciascuna categoria della matrice; un limited riceve il rifiuto della RPC anche se la UI fosse aggirata; dopo CONSERVA i report e gli assignment ci sono ancora con lo stesso `city_id`; un errore a metà non lascia la città mezza cancellata (rollback della funzione).

I salvataggi degli utenti sono REQ-USER-SAVES. Non sono questo requisito. Il ramo che cancella `user_visited_cities` va corretto lì.

Dipendenze: il gate pubblico è REQ-CITY-ORPHAN. Non si allarga la modale in questa voce.

---

## REQ-CITY-ORPHAN — Visibilità degli orfani dopo City Delete

Fonte: Master Plan Appendice P.3 e Q.2. Il piano del 2026-09-30 è contesto. Le sue etichette «decisione chiusa» non bastano da sole; P.3 e Q.2 sì, per la parte pubblica.

Ciò che il piano chiama chiuso e che coincide già con il Master Plan (H.1, I.4) resta in REQ-CITY-DELETE: CONSERVA non cancella assignment, history e asset; `content_reports` non si cancellano; solo `admin_all`.

Deciso in P.3 e Q.2, e quindi requisito:

- una città `published` è raggiungibile; `draft` e `deleted_orphan` no, nemmeno con id noto (pagina, link diretto, API pubblica);
- l’amministratore continua a vederle;
- conservare una riga non la pubblica.

La matrice a tre flag è il comportamento attuale. Dal 2026-10-12 non è più il requisito: servono nove scelte. Il flag ONLINE non si aggiunge.

Proposte del piano, non approvate: separare stato editoriale e pubblicabilità; un flag ONLINE per categoria; Image Management invariato al delete con un layer di pubblicabilità sopra. Decisione ancora aperta nello stesso piano: basta nascondere la UI oppure serve anche il rifiuto dell’URL diretto. Policy di cache sugli orfani: aperta.

Decisione: una città `draft` o `deleted_orphan` non è pubblica. È già scritta nell’Appendice P.3 e confermata in Q.2. Lo stato del codice, secondo il piano del 2026-09-30, non rispetta ancora tutti gli ingressi. Quella tabella non è stata rieseguita il 2026-10-11: gli ingressi pubblici restano `NON VERIFICATI` uno per uno.

Il flag ONLINE per categoria resta proposta. Non è Q.2.

Stato AS-IS del gate pubblico: `PARZIALMENTE IMPLEMENTATO` o non verificato sugli ingressi. Non si dichiara chiuso.

Evidenza del problema che il piano segnala, non riverificata il 2026-10-11: `photo_submissions.status = 'city_deleted'` sul ramo CONSERVA della migration `20260929100000`, mentre POI e personaggi non cambiano status allo stesso modo. È un’osservazione del piano. Non è stata rieseguita.

Verifica: non eseguita. Né statica ripetuta su ogni entry point della tabella del piano, né database, né E2E.

Criterio di accettazione: un id noto di città `deleted_orphan` non risponde al pubblico, su pagina e su API; l’amministratore la vede ancora. Non eseguito. Il flag ONLINE per categoria non fa parte di questo criterio.

---

## REQ-MERGE — Merge POI e immagini

Fonte: Master Plan G.7 e analisi 2026-09-27 §29–§30. ID: INT-MERGE-IMG-01.

Requisito approvato: dopo il merge restano solo le immagini del POI tenuto (survivor). Le immagini del POI eliminato (victim) non passano all’altro. Il SQL che le trasferisce è la discrepanza da correggere. INT-03 (transfer generico) è rimosso come progetto.

Stato AS-IS: `IMPLEMENTATO DIVERSAMENTE`.

Evidenza diretta in `supabase/migrations/20260924183300_reconcile_poi_image_assignments_for_merge.sql`: se la primary del victim è usabile e il survivor non ha una primary usabile, oppure la priorità del victim è maggiore, `v_should_transfer` diventa true e la funzione chiama `upsert_poi_primary_image_assignment` sul survivor. Poi revoca le primary del victim e cancella il POI. Non c’è una migration successiva con lo stesso nome. `merge_pois_observatory_atomic` (`20260924183500`) chiama questa funzione. Il client è `poiMergeImageAssignments.ts`.

Questo è il comportamento che l’analisi del 2026-09-27 aveva già segnato da correggere. Il file è ancora quello.

Verifica remota, sera del 2026-10-11: la funzione è applicata con la migration `20260924183300`. Il testo remoto, letto senza eseguirla, contiene `v_should_transfer`. Il trasferimento è ancora nel database. La funzione non è stata eseguita.

Criterio di accettazione: un merge con foto solo sul victim lascia il survivor senza quelle foto; gli assignment del victim sono revocati o rimossi e non diventano assignment del survivor; un test SQL in transazione rollback lo dimostra. Fino ad allora il requisito resta aperto. Non va riscritto come «tieni la foto migliore»: quella era la regola che INT-MERGE-IMG-01 doveva sostituire.

Dipendenze: nessuna sul resolver D-22. L’analisi dice che allineare la priorità di merge a D-22 non serve se il victim non si trasferisce.

---

## REQ-MAGIC — Magic Add

Fonte: Master Plan G.1 (D-CONS-01) e K.1 (D-CONS-21).

I due testi, in ordine:

- G.1: Magic Add resta per i contenuti. Non assegna automaticamente una fotografia di città. Non legge `global_settings.hero_image`. Se non c’è una foto valida, la città resta senza immagine.
- K.1, stessa data, appendice successiva: hook di discovery Wikimedia dopo il salvataggio di Magic Add e di Complete City se l’hero è assente. La frase nel Master Plan dice che questo non sostituisce G.1, perché discovery non è l’assegnazione dell’hero pubblica.

Decisione del 2026-10-11, Appendice Q.1: nessuna ricerca automatica. Il conflitto G.1 / K.1 è chiuso. K.1, sulla parte automatica, è superata.

Stato del codice: `IMPLEMENTATO DIVERSAMENTE`. Magic Add, dopo `saveCityDetails`, chiama `scheduleCityHeroWikimediaDiscovery(..., 'magic_add')` in `useAiMagicCity.ts`. Quel percorso va tolto. Il pulsante manuale `API WIKIMEDIA (Hero)` in `TabMedia.tsx` resta.

Altri avvii automatici, da togliere nello stesso intervento, perché Q.1 vale per tutti:

- `poiWrite.ts`, scoperta `on_create` sui POI nuovi;
- `usePoiActions.ts` e `useAiValidation.ts`, attivazione `bonifica`;
- `stagingService.ts`, attivazione `mass_import`.

`complete_city` è un valore del servizio città. `discoverCityHeroWikimedia` lo usa e non ha altri chiamanti. `useAiCompleteCity.ts` avvia comunque una ricerca Wikidata dopo ogni personaggio inserito. Anche quella va tolta. Il comando manuale resta.

La generazione AI di un’immagine non è questa ricerca. Non va mescolata.

Verifica di un Magic Add reale: non eseguita. Analisi statica dei chiamanti: sì, in questa audit.

Evidenza:

- `useAiMagicCity.ts` copia `heroImage` solo se già presente e non contiene `unsplash`. Non assegna un URL nuovo in quel punto. Non legge `SETTINGS_KEYS.HERO_IMAGE`.
- Subito dopo `saveCityDetails` chiama `scheduleCityHeroWikimediaDiscovery(..., 'magic_add')`.
- `runAutomaticCityHeroWikimediaDiscovery` salta se `hero_image` è già valorizzato. Se la proposta è auto-importabile, `runCommonsDownloadPipeline` con `assignToEntity: true` e ruolo `gallery`.
- Il toggle città nasce false. Il resolver non mette in pubblico una Wikimedia se il toggle è spento.

Il codice, se la proposta è importabile, può ancora creare un assignment gallery. Q.1 dice che quell’avvio non deve esistere. Togliere la chiamata. Non pubblicare comunque: il toggle nasce spento.

Criterio di accettazione: una città creata con Magic Add non chiama la discovery; non riceve `global_settings.hero_image`; un’immagine Wikimedia compare solo dopo il comando manuale, e non è pubblica finché il toggle è spento. La prova non è stata eseguita.

---

## REQ-MANUAL-RESET-OBS — + Città Manuale, Reset Img, Osservatorio

Fonte: Master Plan L.1, L.2, J.3, O.1. ID: D-CONS-23, D-CONS-24, D-CONS-18.

Requisito:

- + Città Manuale: niente auto-discovery hero.
- Reset Img: niente nuova ricerca Wikimedia. Revoca della primary, non cancellazione dell’asset.
- Osservatorio (duplicati, anomalie): non è un trigger Wikimedia.
- Merge: REQ-MERGE.

Stato AS-IS: `IMPLEMENTATO, NON VERIFICATO` sull’assenza dei trigger. Il merge è REQ-MERGE.

Evidenza:

- `bulkResetImages` in `usePoiActions.ts` chiama `saveSinglePoi` con `imageUrl: ''` e `primaryImage: 'revoke_if_cleared'`. Non chiama `schedulePoiRealImageDiscovery`. `poiWrite` avvia `on_create` solo per id vuoto o prefissi draft. Un POI già in database non rientra in quel ramo.
- `src/services/observatory` non contiene `schedulePoiRealImageDiscovery`.
- `scheduleCityHeroWikimediaDiscovery` risulta chiamato da Magic Add (`useAiMagicCity.ts`) e dal tab Media (`TabMedia.tsx`). Non risulta un caller «città manuale» in questa ricerca. L’assenza di un caller non è stata dimostrata su ogni pulsante di creazione città: stato dell’ultimo miglio UI `DA CHIARIRE — NON MODIFICARE IL REQUISITO` solo per l’elenco completo dei pulsanti, non per la regola.

Verifica: i tre flussi non sono stati eseguiti.

Criterio di accettazione: tre prove registrate. Reset Img su un POI con Wikimedia in galleria revoca la primary e non lancia un import. Creare una città dal percorso manuale non chiama la discovery. Deduplica osservatorio non chiama la discovery. Il merge segue REQ-MERGE.

---

## REQ-SAFE-ART — AI per sezione e Safe-Art

Fonte: Master Plan G.2, G.6, G.7. ID: INT-AI-CONFIG-01, INT-SAFE-ART-RESTORE-01.

Requisito:

- Configurazione AI per sezione, non una schermata globale unica.
- Label obbligatoria: «CONFIGURA GENERATORE AI».
- Safe-Art autonomo, non dipendente da Applica Header.
- Non cancellare le 7 chiavi storiche `safe_art_*`.
- Quattro stili prodotto: Realistico, Cinematografico, Fumetto, Paesaggistico. Selezione stile, modifica, salvataggio in `ai_configs`.
- Il generatore deve leggere e scrivere quelle chiavi.

Stato AS-IS: `PARZIALMENTE IMPLEMENTATO` e, sul pannello Safe-Art, `IMPLEMENTATO DIVERSAMENTE`.

Evidenza:

- `AiFieldHelper.tsx` persiste `ai_config_${fieldId}`. La label visibile è «Generatore AI» oppure «Configura Strategia AI». Non è la stringa approvata «CONFIGURA GENERATORE AI».
- `SafeArtPanel.tsx` ha un solo stile nel codice (`city_real`), `defaultPrompt` e `previewUrl` impostati al carattere `...`, commenti «SAME AS BEFORE» e «rest of UI». `generateImage` chiama `aiGateway.generateLegacy` e `uploadPublicMedia` in `ai_generated`. Non risulta una lettura di `safe_art_city_real` da `ai_configs` in questo file.
- Le 7 chiavi remote ci sono, con i nomi storici elencati in REQ-DB. Non sono i quattro stili di prodotto. Non sono state cancellate.
- Nel browser, Asset globali, il pulsante «Safe-Art Gen» apre «Safe-Art Generator». «Genera Safe-Art» resta spento finché non c’è un testo. Non è stato generato nulla. La stessa schermata scrive che l’header globale si salva da solo dopo upload, ritaglio o Safe-Art. I quattro stili approvati non compaiono. Ci sono i placeholder di categoria e il placeholder generale dei personaggi. Non è stato premuto Salva né Rimuovi.

Gap: label, quattro stili, persistenza delle istruzioni, UI del pannello ridotta a un bottone. Non cancellare le chiavi resta un vincolo: questo audit non ha fatto DELETE.

Verifica remota dei nomi: eseguita, REQ-DB. La generazione con il testo salvato non è stata eseguita.

Criterio di accettazione: la label è quella approvata su ogni sezione; i quattro stili caricano e salvano la chiave corrispondente senza cancellare le altre `safe_art_*`; una generazione usa il testo salvato, non il letterale `...`.

---

## REQ-DECOM — Decommission

Fonte: Master Plan G.2, G.5, O. ID: D-CONS-02, D-CONS-04, INT-APPLY-HEADER-DECOM-01, INT-13-REMOVE-01.

Requisito:

- Togliere Applica Header dopo che Magic Add non dipende dal hero globale.
- Togliere la chiave `global_settings.hero_image` solo quando non resta nessun consumer legittimo. Il placeholder di piattaforma City Hero, se ancora deciso come tale, è un consumer: non si cancella la chiave finché il resolver la legge.

A cosa serve, in parole semplici. Non è la copertina di una città. È l’immagine di sfondo della piattaforma. La schermata è Admin, Asset globali: `AdminHeaderManager` e `HeroSection`. Si carica, si ritaglia, si toglie con «Rimuovi Immagine». Il salvataggio scrive la chiave `hero_image` in `global_settings` (`useAdminHeaderManager`, `SETTINGS_KEYS.HERO_IMAGE`). Se il valore è vuoto, l’anteprima usa `GLOBAL_ASSET_DEFAULTS.hero`. `cityHeroReadService` legge la stessa chiave come placeholder quando la città non ha una copertina propria. Il 2026-10-12 la riga `hero_image` non c’è in `global_settings`; c’è `default_patron_image`. La stringa «Applica Header» non compare in `src`. `cities.hero_image` è un altro campo: Copertina Hero in Modifica città, scheda Media. `cities.image_url` è Card Anteprima. Non si tolgono finché il resolver e il salvataggio città li usano.
- `registerAiGeneratedPortraitAsset`: approvato per rimozione se zero caller. Il ritratto reale resta `generateHistoricalPortrait` → `saveCityPerson`.
- `submit_community_poi`: il Master Plan, riga di aggiornamento 2026-09-28, dice verifica Supabase chiusa. Il dettaglio di quella chiusura non è stato riaperto in questa attività.
- D-CONS-34: `useAiTargetedSearch` chiama ancora `saveSinglePoi`. I POI nuovi partono da `on_create`. Non è rimossa.
- D-CONS-35: `regeneratePoiData` è definita in `poiGenerator.ts`. In `src` non risulta un chiamante. Non è una prova che il pulsante in ogni schermata sia sparito.
- D-CONS-36: `submit_community_poi` è 0 in `pg_proc` il 12 ottobre 2026, pomeriggio. La migration di drop è nel repository.
- Targeted search e mass regeneration non si tolgono finché un caller è raggiungibile e la rimozione non ha un test del flusso che le sostituisce.

Stato AS-IS:

| Pezzo | Stato |
| --- | --- |
| Magic Add non legge il hero globale | `IMPLEMENTATO, NON VERIFICATO` (REQ-MAGIC) |
| `useAdminHeaderManager` legge e scrive `SETTINGS_KEYS.HERO_IMAGE` | `LEGACY ANCORA ATTIVO` come gestione asset globali. Non è stato cercato il pulsante con etichetta «Applica Header» in ogni schermata: assenza dell’etichetta `NON VERIFICABILE` oltre i file aperti. Ricerca della stringa «Applica Header» in `src` `*.ts`/`*.tsx`: nessun match. |
| City Hero legge la stessa chiave come placeholder | Consumer legittimo ancora nel resolver. Cancellare la chiave ora contraddirebbe D-CONS-02. |
| `registerAiGeneratedPortraitAsset` | Ricerca in `src` `*.ts`/`*.tsx`: nessun match. `IMPLEMENTATO, NON VERIFICATO` come assenza di caller. Non risulta una cancellazione del simbolo accompagnata da un test. |
| `submit_community_poi` | Nessun match in `src` `*.ts`/`*.tsx` in questa ricerca. Stato nel Master Plan: verifica dichiarata chiusa il 2026-09-28. Non ripetuta qui. |

Criterio di accettazione per una rimozione: elenco caller vuoto nel repository, consumer di prodotto deciso (la chiave hero globale no, finché il placeholder di piattaforma è richiesto), poi rimozione e test che il ritratto persone e il placeholder di città si comportano come prima.

---

## REQ-USER-SAVES — Salvataggi personali e collaborativi se la città è eliminata

Fonte: Master Plan Appendice Q.2, 2026-10-11. Non è una proposta.

Comportamento deciso:

- Diario, tappe, itinerari, preferiti, città visitate, originali MySpace e copie Workspace restano.
- I riferimenti non si cancellano e non si sostituiscono.
- Il click su un contenuto di quella città mostra il messaggio di Q.2. Il resto del salvataggio si consulta.
- Il catalogo di quella città non diventa pubblico per far funzionare il click.
- Se la città torna con lo stesso id, i salvataggi si ricollegano senza essere riscritti.

Stato AS-IS: `NON IMPLEMENTATO` per il messaggio. Nel codice non c’è quella frase.

Il testo di `delete_city_admin` nel repository, riletto il 12 ottobre 2026 senza eseguirlo, cancella `user_visited_cities` solo nel ramo che elimina la riga città. Se resta almeno una scelta CONSERVA, o una riga ancora legata, la città diventa `deleted_orphan` e quel `DELETE` non parte. I valori di partenza del modale tengono foto e personaggi: quel percorso è il ramo morbido. Negozi, eventi, servizi, guide e operatori si cancellano prima, in ogni ramo. La chiave `ON DELETE CASCADE` scatta solo se la riga città sparisce. `relink_orphaned_city_content` rimette la stessa città in bozza e non riscrive i salvataggi. Non è stato eseguito. Itinerari, viaggi e preferiti non hanno una chiave verso `cities`.

`ItineraryItem` contiene il POI e `cityId` dentro il diario. `delete_city_admin` non nomina `itineraries`. Non risulta, nella funzione letta, una cancellazione dei diari. Non è stata provata un’eliminazione.

Il 2026-10-11 il remoto ha 19 itinerari, 18 viaggi, 9 preferiti e 2 città visitate. Non esiste una riga `deleted_orphan`: la conservazione non è stata provata cancellando una città.

`getCityDetails` e `server/routes/city.routes.ts` caricano la città per id senza guardare `draft` o `deleted_orphan`. Il manifesto esclude `deleted_orphan` e, se `onlyPublished`, tiene solo le pubblicate. Il bootstrap `GET /cities` legge `seo_city_routes` senza filtro di stato. Il gate sull’indirizzo diretto è **NON IMPLEMENTATO**. Non è stata fatta una richiesta HTTP.

Ingressi già individuati, senza averli aperti:

- pagina città: `useCityData` chiama `getCityDetails` con pubblico;
- itinerario: `ItineraryDetail` chiama `getCityDetails` con pubblico per gli id città del diario;
- planner: `AiPlannerTimeline` parte dal manifesto e poi chiama `getCityDetails`;
- PDF: `pdfUtils` chiama `getCityDetails` con pubblico;
- la tappa tiene `poi` e `cityId` dentro `items_json`, quindi il click sulla tappa non passa solo dalla pagina città.

Manca la schermata con il messaggio. La frase da usare è quella unica di Q.2. Non si sviluppa il flag ONLINE.

La tabella `workspace_copies` non esiste sul remoto (catalogo `pg_class`, sera del 2026-10-11). Le copie stanno in `workspace_resources`: `resource_id` è testo, senza chiave verso `cities`. I tipi sono diario, valigia e modello utente. `delete_city_admin` non le nomina. MySpace e Workspace non sono stati aperti in una pagina.

Il 2026-10-12, sull’API locale `http://127.0.0.1:3000`, senza utente e senza scrivere:

- `GET /api/city/city_agropoli/details` ha risposto 200, `success` true, `city.status` = `draft`.
- `GET /api/bootstrap/cities` ha risposto 200 con 23 città: 4 `published` e 19 `draft`.

È una prova HTTP di lettura. Non è la prova di un browser disconnesso sulla pagina, e non c’è una città `deleted_orphan` da aprire.

Ingressi, con quella prova dove c’è:

| Ingresso | File | Come legge | Filtro stato | Ruolo | Esito atteso Q.2 | Ora |
| --- | --- | --- | --- | --- | --- | --- |
| Pagina città | `useCityData` → `getCityDetails` | prima `GET /api/city/:id/details` | nessuno | nessuno sull’API | bozza e orfana non rispondono al pubblico | VERIFICATO in lettura HTTP: `city_agropoli` draft risponde 200 |
| Stessa API | `server/routes/city.routes.ts` | `cities` per id, più POI, eventi, servizi, guide, operatori, personaggi | nessuno | la route non chiede un utente | come sopra | bypass della RLS |
| Manifesto | `getFullManifestAsync` | `GET /api/bootstrap/cities` | il client toglie `deleted_orphan` e, se pubblicato, tiene `published` | nessuno | l’API non deve spedire le bozze | VERIFICATO: la risposta contiene 19 bozze |
| View | `seo_city_routes` | tutte le `cities`, con `hero_image` e `image_url` | nessuno nel SQL letto | — | non è un elenco pubblico | definizione remota letta |
| RLS `cities` | policy `Allow public read only published cities` | `status = published` | sì, per il client anonimo | public | coerente con Q.2 sul client diretto | RLS attiva. Non ferma il service role |
| PDF e planner e itinerario | `pdfUtils`, `AiPlannerTimeline`, `ItineraryDetail` | `getCityDetails` pubblico | nessuno | utente dell’app | modale, non il catalogo | passano dall’API aperta |
| Admin | `cityAdminService` | service role | vede anche la bozza | va tenuto | l’amministratore gestisce | non provato con un login |

Punti in cui il modale di Q.2 dovrà aprirsi, senza implementarlo ora. La città assente non è la stessa cosa di una foto assente.

- Diario e tappe: `ItineraryDetail` carica le città con `getCityDetails`; la tappa tiene `poi` e `cityId` in `items_json`.
- Planner: `AiPlannerTimeline`.
- PDF: `pdfUtils`.
- Preferiti: `userFavoritesService`, tipi `city`, `poi`, `shop`, `guide`, `tour_operator`, `character`. Pulsante `FavoriteBookmarkButton`. Elenco in `CityCategoryTab`.
- Città visitate: `userVisitedCitiesService.listVisitedCities`, schermata `MySpaceExplorerRoot`.
- Workspace: `workspace_resources.resource_id`, tipi diario, valigia, modello. Nessuna chiave verso la città.
- Link diretto: la pagina città e le due API sopra.

Il criterio resta: un anonimo che conosce l’id non riceve la città né i suoi contenuti; l’amministratore sì. Il click su un salvataggio mostra la frase di Q.2 e il resto del salvataggio resta.

Il 2026-10-12, lettura delle policy, senza una select anonima. Queste policy di lettura sono `TO public` e `USING (true)`: non guardano lo stato della città.

- `pois` — `Public read access for pois`
- `shops` — `Public Read Shops`
- `city_events` — `city_events_public_read`
- `city_services` — `city_services_public_read`
- `city_guides` — `Public Read Guides`
- `city_tour_operators` — `Public Read Operators`
- `city_people` — `city_people_public_read`

Il 12 ottobre 2026, pomeriggio, una lettura anonima delle tabelle (chiave pubblica, senza utente) ha restituito 4 città, zero bozze e zero righe per `city_agropoli`. La stessa lettura ha restituito 5 POI, 2 personaggi e 5 eventi. La sera, sul database, i contenuti collegati a una città non pubblicata sono zero: POI, personaggi, eventi, servizi, guide, operatori e negozi. Quei 5 POI e quei 5 eventi appartengono a città pubblicate. La policy resta aperta: se una bozza avesse un POI, il client diretto lo leggerebbe. Oggi non c’è una riga da leggere. Non ho una finestra anonima separata: il browser di lavoro resta quello già autenticato. La prova senza utente è la richiesta HTTP e la lettura delle tabelle.

La stessa sera, di nuovo senza utente, `GET /api/city/city_agropoli/details` ha risposto con stato `draft` e zero POI, personaggi, eventi, servizi, guide e operatori. I negozi non sono in questa risposta. `GET /api/bootstrap/cities` ha di nuovo 4 pubblicate e 19 bozze. Le route di scrittura `/api/admin/cities/:id/status` e `/api/admin/cities/:id/details` non controllano un utente nel file della route. Non le ho chiamate: una chiamata cambierebbe i dati.

Nel browser, con l’utente già autenticato come Admin All, la home e il menu Città della Campania mostrano solo Castellammare di Stabia, Torre Annunziata, Torre del Greco e Sorrento. Cercare «Agropoli» non la fa comparire in quell’elenco. Gli indirizzi `/agropoli` e `/city_agropoli` restano sulla home: la città in bozza non si apre. Il manifesto pubblico, dopo la risposta dell’API, tiene solo le città pubblicate (`getFullManifestAsync`, `onlyPublished` vero di default). L’API, se chiamata per id, restituisce comunque la bozza. La frase di Q.2 non compare. Non è stata aperta una finestra disconnessa.

Creazione città, stessa lettura del codice. Nessuna città è stata creata.

- `CityGeneratorModal` in `CitiesListTab` e `CitiesManager` chiama `executeMagicAdd`. Crea la città in bozza e poi `scheduleCityHeroWikimediaDiscovery` con `magic_add`. I POI nuovi passano da `saveSinglePoi`, che avvia `on_create`.
- `RegionalAnalysisModal` chiama `importRegionalData`: insert in bozza, con un URL Unsplash fisso in `image_url`, poi gli stessi POI nuovi.
- `persistCityDetails` in `cityAdminService` inserisce la riga se l’id non esiste. È il salvataggio admin, non una ricerca.
- Flash, City Audit, ricerca mirata, Complete City e la bonifica non creano la città: creano o salvano POI o personaggi e, nei punti già elencati, avviano la ricerca.
- In Edit City, nel browser del 12 ottobre 2026, ci sono «+ Città (AI)» e «+ Città Manuale». Non sono stati premuti. Il primo è Magic Add. Il secondo non è stato seguito fino al salvataggio: non è dimostrato che inserisca una città senza ricerca.

Criterio di accettazione: dopo l’eliminazione, il diario c’è ancora; il click sul POI mostra il messaggio; la pagina pubblica della città no; `user_visited_cities` di quell’utente c’è ancora; un ripristino con lo stesso id non obbliga a rifare il diario. Prove su telefono e desktop. Nessuna è stata eseguita.

---

## REQ-TEST-IMAGES — Foto di prova

Fonte: Master Plan Appendice Q.3. Si eliminano. Non si migrano.

Inventario in sola lettura, 2026-10-11. `media_assets`: 10 righe. Nessuna ha un marcatore «test». Non si cancella l’intera tabella.

Perimetro che corrisponde a «caricate dall’utente», per il percorso di storage, non per un’etichetta:

| id | percorso | origine |
| --- | --- | --- |
| bfb8f22d-f704-4714-a91f-d9a4e9fa2f3f | `city_patron_gallery/city_torre-annunziata/` jpeg | admin |
| 0d6565fe-3b3d-4022-b33d-3a23b262d94f | stesso | admin |
| a1cd0c44-d76d-49fa-8419-d5de9e88922d | stesso | admin |
| af5e0e85-5df5-40c9-a417-d080d542e452 | stesso | community |
| 3ab650f6-11f4-4cec-b9f0-e54328f5acec | stesso | community |
| e920504c-8079-4115-a9bc-d2d6a2c378c0 | stesso | admin |
| 95c8f311-6195-49fc-b90e-0546d017e72b | `edited_assets/` jpg | admin |

Rilettura in sola lettura, sera del 2026-10-11, dopo le cancellazioni del proprietario. Metodo: `select` sulle tabelle e elenco dei file nello storage. Nessuna funzione è stata eseguita.

I sette id sono ancora in `media_assets`, `asset_status` active. I sette assignment sul patrono di `city_torre-annunziata` ci sono ancora, con stato `removed` e `is_current` false. Nel pomeriggio erano `active`. La tabella `city_patron_gallery` ha zero righe. Nello storage `public-media` i sei jpeg della cartella patrono e il file `edited_assets/1787306426998_edited_1787306426993.jpg` ci sono ancora. Su 15 righe di `entity_image_history`, 14 puntano a questi id.

Rilettura ulteriore, stessa sera, ancora in sola lettura. `cities.hero_image` e `cities.image_url` sono vuote su Torre Annunziata, Castellammare, Torre del Greco e Sorrento. Copertina Hero e Card Anteprima scrivono quelle due colonne (`cityPayloadMapper`, `TabMedia`, `AdminImageInput`). «Link URL» è il modo di inserimento dell’indirizzo in `AdminImageInput`, non una terza colonna e non il catalogo. Svuotarle non tocca `media_assets`, lo storico né lo Storage. Per questo i sette file sono ancora lì.

I sei assignment di galleria hanno `removed_at` il 2026-10-11 alle 13:45 UTC, a circa due secondi l’uno dall’altro. Quegli asset hanno `archived_at` valorizzato e `asset_status` ancora `active`: `safe_archive_media_asset` segna la data e non cambia lo stato, e non cancella il file. L’assignment primary `95c8f311-6195-49fc-b90e-0546d017e72b` è stato revocato sette secondi dopo e non è archiviato. La revoca della primary, in `saveCityDetails`, scatta se l’URL della foto del patrono è vuoto e non cancella il file. La revoca della galleria patrono è `delete_city_patron_gallery_photo_with_assignment`: toglie la riga galleria, revoca l’assignment, e lascia catalogo e file. Il cestino di Hero e Card in `TabMedia` aggiorna solo i campi del form.

La colonna `cities.hero_image` è vuota su tutte le 23 città. La copertina Unsplash di Castellammare non c’è più. Quel punto è chiuso come assenza verificata.

Futura cancellazione, non eseguita qui: togliere i sette id da catalogo, assignment, storico che li tratta come contenuto valido, e i sette file nello Storage.

Il 12 ottobre 2026, pomeriggio, confronto fra `storage.objects` e `media_assets.storage_path`. Quindici file in `edited_assets` non hanno una riga con lo stesso percorso: non sono i sette di prova e non hanno un’origine accertata. Quattro ritratti non hanno riga di catalogo: Maria Orsini Natale, Nicol d’Alagno, Ernesto Cesàro, San Giuseppe Moscati. Il file di Poppea c’è, e la riga `f2d67df5-4b9d-42a6-83a8-1e35b2ce5a23` pure, ma il percorso in catalogo è l’URL pubblico intero, non la chiave dell’oggetto: per questo un confronto sul solo percorso la lascia fuori. Non si cancella. Le due Wikimedia di Santa Croce restano fuori. Il conteggio «34 file» del giorno prima non è più il numero attuale.

Nello stesso bucket ci sono altri 34 file in `edited_assets` e 4 ritratti in `people_portraits` che non hanno una riga tra i 10 `media_assets`. Non hanno un marcatore di prova. La loro natura non è stabilita. Non entrano nel perimetro dei sette id.

`photo_submissions` è scesa da 3 a 2: resta l’approvata di Torre Annunziata e la rifiutata di Sorrento. Non sono nel perimetro dei sette id.

Fuori da questo perimetro, perché non sono un caricamento dell’utente:

- `f2d67df5-4b9d-42a6-83a8-1e35b2ce5a23`, ritratto in `people_portraits/`, assignment del personaggio;
- `4554fa14-07c7-4e4a-8fd4-d5b71fa5e206`, Wikimedia in quarantena, stato sospeso;
- `6bd86088-c757-401d-a1c3-052c8d1501c1`, Wikimedia attiva, `wikimedia_validated` false. I due file sono ancora nello storage, cartella `wikimedia/quarantine/Q3635748`.

Sponsor: zero assignment di origine sponsor. Non c’è una foto sponsor da confondere.

Criterio: dopo l’intervento, i sette id e i loro assignment e file non ci sono; le tre righe di pipeline restano; un diario che citava solo un id tolto mostra il messaggio di Q.2. Non eseguito.

---

## REQ-BACKFILL — Backfill dei contenuti validi

Fonte: D71 per l’idea di riallineare il legacy. Appendice Q.4 per il confine: le foto di Q.3 non entrano.

Stato: esecuzione `NON VERIFICATA`. Lo script non è stato lanciato. Non si usa il backfill per tenere le foto di prova.

Il 2026-10-12 i file nello Storage non coincidono con le dieci righe di catalogo. Ci sono 59 `admin_assets`, 16 `ai_generated`, 16 `edited_assets`, 8 `onboarding_assets`, 5 `people_portraits`, 4 `social_templates`, 6 `city_patron_gallery`, 2 `wikimedia`, e zero file in `general`, `shop_products` e `comms_assets`. Un backfill che copia nello catalogo tutto lo Storage mescolerebbe prove, header di piattaforma e file non identificati. Non è necessario finché non si decide, file per file, quali di questi sono immagini di contenuto ancora usate. I sette id di prova ne restano fuori. Un primo controllo del 2026-10-12 si è fermato sul login. Ripetuto subito dopo, in sola lettura: i sette id sono ancora in `media_assets`, stato `active`; i sei della galleria patrono hanno `archived_at`; la primary `95c8f311-6195-49fc-b90e-0546d017e72b` no. I sette percorsi sono ancora in `storage.objects`, bucket `public-media`. Non ho cancellato nulla.

Criterio: se un backfill dei contenuti validi serve ancora, il perimetro esclude Q.3, e l’esito ha data e conteggio. Finché non c’è quell’esito, non è fatto.

---

## REQ-PATRON-SAVE — Salvataggio patrono se la foto fallisce

Fonte: Master Plan H.3, D-CONS-09. Se la foto fallisce, i dati si salvano, resta la primary precedente o il placeholder, messaggio «Dati salvati, foto non aggiornata».

Stato: **PARZIALMENTE IMPLEMENTATO**. `saveCityDetails` scrive prima i dati. Se l’assignment della foto del patrono fallisce, l’errore è solo in console e il salvataggio dei dati non viene annullato. Il messaggio «Dati salvati, foto non aggiornata» non è nel codice. L’upload rapido della foto, se fallisce da solo, mostra un avviso generico e non tocca i testi. Nessuna prova runtime.

Criterio di accettazione: un salvataggio patrono con foto che fallisce conserva i dati e mostra quel messaggio. Prova non eseguita.

---

## REQ-DB — Database e sicurezza

Fonte: Master Plan N.1, I.4, M.1. Più l’audit di stato 2026-10-07 sezione 13.

Nel repository, non sul remoto riverificato oggi:

- `entity_type = city` con `entity_id = city_id`: `20261002219000`.
- Toggle città e POI: `20260928100000`, `20261001200000`.
- `admin_blocked`, `wikimedia_validated`, guard segnalazione, hard delete, uscita da quarantena: elenco nell’audit di stato sezione 13.
- City delete e FK report: `20260929100000`.
- Merge con transfer: `20260924183300`.

Lettura remota della sera del 2026-10-11, dopo le cancellazioni del proprietario. Metodo: select, elenco storage, `supabase migration list`, lettura del testo delle funzioni con `pg_get_functiondef` senza eseguirle. **VERIFICATO** come conteggio o come testo, non come comportamento di una pagina:

| Controllo | Esito |
| --- | --- |
| `media_assets` | 10. Origini: admin 6, community 2, wikimedia 2. Una sospesa. Nessuna con `wikimedia_validated` true e sospesa. I sette id di REQ-TEST-IMAGES ci sono ancora. |
| `entity_image_assignments` | 8. Il personaggio è active. I sette del patrono sono `removed`. |
| `entity_image_history` | 15. 14 puntano ai sette id. |
| `city_patron_gallery` | 0 |
| `cities.hero_image` | 0 valori. La copertina Unsplash non c’è. |
| `content_reports` | 0 |
| `famous_person_photo_reports` | 0 |
| `patron_photo_reports` | 0 |
| `ai_configs` chiavi `safe_art_*` | 7, nomi storici invariati |
| `cities` | 23. Bozza 19, pubblicate 4, `deleted_orphan` 0. |
| `user_visited_cities` | 2. Chiave verso `cities` con `ON DELETE CASCADE`, letta sul remoto. |
| `user_favorites` | 9. Nessuna chiave verso `cities` tra le tabelle di salvataggio cercate. |
| `itineraries` | 19. Nessuna chiave verso `cities`. |
| `viaggi` | 18. Nessuna chiave verso `cities`. |
| `photo_submissions` | 2 |
| `check_sponsor_media_quota` | assente da `pg_proc` e dall’elenco funzioni |
| `reconcile_poi_image_assignments_for_merge` | Firma a quattro testi. Il testo remoto contiene `v_should_transfer`. Non è stata eseguita. |
| `delete_city_admin` | Firma `p_city_id text, p_options jsonb`. Il testo remoto contiene `DELETE FROM public.user_visited_cities`. Non è stata eseguita. |
| Migration `20260924183300`–`20261005143000` | Presenti in locale e in remoto, stesso elenco, `supabase migration list` del 2026-10-11 sera. L’elenco intero del progetto è allineato. Questo non prova le policy RLS con un utente pubblico. |

La sera del 2026-10-12 il remoto ha 156 righe in `schema_migrations` e l’ultima è `20261005143000`. I file in `supabase/migrations` sono 156. È lo stesso numero, non un confronto di ogni corpo SQL.

Le policy di lettura anonime sono state provate il pomeriggio sulle tabelle, non con una finestra del browser disconnessa. Le pagine Admin e la home sono state aperte dopo, con l’utente già autenticato.

Tipi: `src/types/supabase.ts` contiene `delete_city_admin`, `reconcile_poi_image_assignments_for_merge`, `hero_image`, `wikimedia_hero_public_enabled`. Allineamento tipi/remoto: non verificato oggi.

Criterio di accettazione: una `migration list` nuova, archiviata con data, e per ogni RPC di questo registro una prova che la firma nel database è quella del file. Senza questo, nessuna voce passa a `COMPLETATO E VERIFICATO`.

---

## REQ-TEST — Test

Fonte: criteri nelle sezioni Execution citate dal Master Plan. Matrice: `docs/testing/IMAGE_MANAGEMENT_E2E_MATRIX.md`.

Stato AS-IS: `NON IMPLEMENTATO` come campagna. I file smoke esistono (`scripts/smoke-image-mgmt-phase1-unit.ts`, `scripts/smoke-mf3-image-management.ts`, `scripts/smoke-mf4-wikimedia.ts`, `scripts/smoke-mf5-image-management.ts`, `supabase/tests/hard_delete_media_photo_contract.sql`). La matrice E2E marca molti casi NON VERIFICATO e definisce PASS come controllo statico.

In questa attività non è stato lanciato nessuno di questi comandi. L’audit di stato 2026-10-07 dichiara la stessa cosa per gli smoke e per il contract del hard delete.

Criterio di accettazione: per ogni REQ di questo registro, il criterio della sezione è eseguito e il comando, la data e l’esito sono scritti qui. Fino ad allora ogni `IMPLEMENTATO` resta `NON VERIFICATO`.

---

## Implementazioni oltre il perimetro delle Appendici G–O

Presenti nel codice e descritte nell’audit di stato 2026-10-07. Non erano il testo di settembre sullo stesso nome, oppure sono arrivate dopo:

| Pezzo | Dove | Nota |
| --- | --- | --- |
| `wikimedia_validated` e uscita da quarantena su VALIDA | `20261002210000`, `20261005123000` | Coerente con «pubblico solo se verificato». Il blocco `DO` sulle righe vecchie non è stato contato. |
| `admin_blocked` globale | `20261002217000` | Non è la sospensione Sponsor di REQ-SUSP. |
| CANCELLA FOTO `hard_delete_media_photo` | `20261005143000` | Non è la city delete e non è il Reset Img. |
| Assignment `replaced` che non ritira l’asset | `20261002219000` | Coerente con «un utilizzo non cancella il file». |
| Colonna `cities.hero_image` ancora letta dal resolver | `cityHeroReadService` | Legacy di upload senza assignment. Non è un requisito nuovo. È un ingresso in più rispetto a «solo assignment». |

Nessuna di queste è `COMPLETATO E VERIFICATO`.

---

## Attività residue, in ordine

Non sono un incarico di sviluppo. L’ordine segue le dipendenze già scritte nel Master Plan Appendice M, aggiornate con ciò che nel repository c’è già.

1. REQ-DB — l’elenco migration e il testo delle due funzioni sono stati letti la sera del 2026-10-11. Restano le prove con un utente pubblico e le pagine. Non bloccano più l’avvio dello sviluppo.
2. REQ-MERGE — il SQL trasferisce ancora. È una discrepanza già nominata il 2026-09-27 e ancora nel file.
3. REQ-SPONSOR-GALLERY poi REQ-SUSP e il gradino Sponsor di REQ-D22. Senza quote non c’è una sospensione da provare.
4. REQ-REPORTS — spegnere le scritture legacy prima di cancellare tabelle.
5. REQ-SAFE-ART — label e quattro stili. Non cancellare chiavi.
6. REQ-MAGIC — togliere gli avvii automatici elencati nella sezione. Poi una prova: Magic Add non cerca; il comando manuale cerca e non pubblica se il toggle è spento.
7. REQ-MANUAL-RESET-OBS — tre prove. La regola è già Q.1.
8. REQ-USER-SAVES insieme a REQ-CITY-DELETE e REQ-CITY-ORPHAN — non cancellare diari, viaggi, itinerari, preferiti e città visitate; togliere la `DELETE` e la chiave a cascata; la città eliminata non è pubblica; il modale usa solo la frase approvata in Q.2. Il flag ONLINE non si sviluppa.
9. REQ-WM-POI e REQ-CITY-HERO — prove toggle e trigger, non nuovi resolver.
10. REQ-UI — browser, telefono, stati vuoti.
11. REQ-DECOM — solo dopo che il placeholder di piattaforma non è più un consumer, se si decide di togliere la chiave. La rimozione di `registerAiGeneratedPortraitAsset` è già senza caller in `src`; va chiusa con una ricerca definitiva e un test del ritratto, non con una cancellazione in questa fase.
12. REQ-TEST — scrivere gli esiti nel criterio di ciascuna sezione.

## Collaudi del proprietario, dopo lo sviluppo

Nessuno di questi è stato eseguito. Non sono un PASS.

| Prova | Passi | Atteso |
| --- | --- | --- |
| Magic Add | Creare una città con Magic Add | Nessuna ricerca Wikimedia. Nessuna copertina presa dal placeholder globale. |
| Comando manuale | Sul POI e sulla città premere `API WIKIMEDIA` | Parte la ricerca. Con il toggle spento l’immagine non è pubblica. |
| Città eliminata | Eliminare una città di prova che ha un diario e una visita | Il diario, il viaggio e la riga in `user_visited_cities` restano. La pagina pubblica e l’API non mostrano la città. Il click dal diario apre il modale, non il catalogo. |
| Ripristino | Ricreare la stessa città con lo stesso id | I salvataggi tornano a aprirsi senza essere rifatti. |
| Merge | Unire due POI, foto solo sul POI eliminato | Il POI tenuto non riceve quelle foto. |
| Patrono | Salvare i testi e far fallire la foto | I testi restano. Compare «Dati salvati, foto non aggiornata». |
| Sponsor | Caricare oltre il massimo del piano | Il caricamento è rifiutato. Una sospensione manda una sola notifica «Foto Sponsor non più attiva». |
| Schermi | Ripetere città, diario e tab Media su telefono, tablet e desktop, e con la tastiera | Stesso esito. Il messaggio è leggibile. Un errore di caricamento non lascia la pagina vuota. |
| Libreria, dieci cartelle | Aprire Storage cartelle, ogni tab, cestino su un file di prova creato per il test | Il file non c’è più al rientro. Se non si può cancellare, compare l’errore e il file resta in elenco. |
| Città in bozza, indirizzo noto | Da disconnesso aprire la pagina e chiamare il dettaglio con l’id | Non arriva il catalogo. L’amministratore, dal pannello, la vede. |

## Questioni da non chiudere da soli

- Magic Add e ricerca automatica: chiuso il 2026-10-11, Appendice Q.1. Non è più una domanda.
- Quale frase mostrare quando la città non è disponibile: chiuso la sera del 2026-10-11. Vale solo il testo in Q.2. Non è più una domanda.
- Se la colonna `cities.hero_image` senza assignment debba restare un ingresso del resolver. Il codice la tiene. Il Master Plan L.5 parlava di un resolver al posto di `cityHeaderImageUrl` semplice. Non è una licenza a togliere la colonna senza decisione.
- Le tabelle legacy delle segnalazioni sono vuote al 2026-10-11. Non resta una scelta sui dati. Resta da spegnere i servizi che le scrivono, prima di togliere le tabelle.
- `global_settings.hero_image`: consumer del placeholder City Hero contro decommission D-CONS-02. Finché il resolver la legge, la chiave non è a zero consumer.
- Le nove scelte della cancellazione città sono approvate il 2026-10-12. Non è una domanda. Il flag ONLINE non è approvato.
- Elenco esaustivo dei pulsanti «nuova città» oltre Magic Add e tab Media.
- Il flag ONLINE per categoria resta una proposta dell’Appendice P.4. Q.2 non lo approva. La non pubblicità di `draft` e `deleted_orphan` è già decisa.

## Verifiche di database ancora necessarie

| Domanda | Come | Cosa sblocca |
| --- | --- | --- |
| Le migration da `20260924183300` a `20261005143000` sono sul remoto? | `npx supabase migration list`, data nel risultato | REQ-DB e ogni «applicata» |
| `reconcile_poi_image_assignments_for_merge` sul remoto è il corpo del file, con `v_should_transfer`? | Definizione della funzione, sola lettura | REQ-MERGE |
| Esiste `check_sponsor_media_quota`? | Catalogo `pg_proc`, sola lettura | REQ-SPONSOR-GALLERY |
| Quante righe hanno `wikimedia_validated = true` e `asset_status = suspended`? | `SELECT` di conteggio | Effetto del `DO` di `20261005123000` |
| `ai_configs` contiene ancora le 7 chiavi `safe_art_*`? | `SELECT` delle chiavi | REQ-SAFE-ART, vincolo di non cancellarle |
| `famous_person_photo_reports` e `patron_photo_reports` hanno righe? | Conteggio | REQ-REPORTS, prima di qualsiasi drop |
| Un POI con toggle spento e un asset Wikimedia è pubblicato dal resolver in un ambiente reale? | Lettura pubblica, non una modifica | REQ-WM-POI, REQ-D22, REQ-CITY-HERO |
| Quali righe di `media_assets`, assignment e storage sono le foto di prova dell’utente, e quali sono utenti, sponsor o catalogo? | Inventario in sola lettura. Nessun `DELETE` | REQ-TEST-IMAGES. Senza questo elenco non si cancella |
| `user_visited_cities` ha una chiave verso `cities` con cancellazione a cascata, e `delete_city_admin` la svuota nel ramo hard? | Lettura dello schema e del corpo remoto della funzione | REQ-USER-SAVES. Sera 2026-10-11: sì, entrambe, lette senza eseguire la funzione |

La sera del 2026-10-11 sono state chiuse, in sola lettura, tutte le righe di questa tabella tranne l’ultima prova pubblica: il toggle spento su una pagina reale non è stato aperto.

La sera del 2026-10-11 queste verifiche sono state ripetute in sola lettura, dopo le cancellazioni del proprietario. I risultati sono in REQ-DB e REQ-TEST-IMAGES. Non è stata aperta una pagina pubblica. Nessun test di comportamento è stato eseguito: li farà il proprietario dopo lo sviluppo.

## Sicurezza dello script del pomeriggio

Lo script `image_audit_readonly.mts` non è nel repository. Una copia temporanea, `scripts/_audit_readonly_tmp.mts`, è stata eseguita nel pomeriggio e poi cancellata. Quella copia ha chiamato `reconcile_poi_image_assignments_for_merge` senza argomenti e `check_sponsor_media_quota` con un oggetto vuoto.

Entrambe le chiamate hanno risposto `PGRST202`: la funzione senza parametri non è nello schema. La funzione di merge, letta la sera senza eseguirla, richiede quattro testi. Non esiste una versione senza argomenti. Una risposta `PGRST202` arriva prima del corpo SQL. Quella chiamata non ha eseguito il trasferimento né una cancellazione.

La funzione, se venisse chiamata con quattro id veri, scrive: il testo contiene `v_should_transfer`. Non è stata chiamata così.

Non c’è un log applicativo che elenchi ogni scrittura del pomeriggio. L’evidenza è la risposta dell’API e la firma remota. Su questa base la chiamata senza argomenti non ha modificato i dati. Non dimostra che nessun altro intervento, fuori da quello script, abbia scritto. Il passaggio degli assignment da `active` a `removed`, visto solo la sera, è successivo a quella chiamata e coincide con le cancellazioni dichiarate dal proprietario. Non è attribuito allo script.

Lo script della sera ha usato solo `select`, l’elenco dello storage e la lettura del testo delle funzioni. Non ha chiamato RPC.

## Frase del messaggio

DECISIONE APPROVATA. Unica frase, Appendice Q.2:

«Questo contenuto non è attualmente disponibile perché la città è in manutenzione o non è più presente nel catalogo. I tuoi salvataggi e la cronologia delle visite sono conservati. Se la città verrà ripristinata, i contenuti torneranno disponibili automaticamente. Non è necessario ricreare i tuoi salvataggi.»

La frase precedente è sostituita. Il modale non è nel codice: NON IMPLEMENTATO. La frase parla di cronologia delle visite conservata: oggi `delete_city_admin` e `ON DELETE CASCADE` le cancellano. Il modale si mostra dopo che quella conservazione è vera, sugli ingressi di REQ-USER-SAVES. Il resto del salvataggio resta usabile.

## Chiamate Wikimedia ancora automatiche

Ricerca sui percorsi, sera del 2026-10-11. Non è stata eseguita una città.

Avviano una ricerca senza comando manuale:

- `useAiMagicCity.ts`: dopo il salvataggio chiama la discovery della copertina.
- `poiWrite.ts`: ogni POI nuovo, o con id `temp_`, `draft_`, `audit_`, `top_tier_`, chiama `on_create`. Ci passano Magic Add, Flash (`useAiFlashSearch.ts`), analisi regionale (`RegionalAnalysisModal.tsx`), City Audit (`CityAuditModal.tsx`), ricerca mirata (`useAiTargetedSearch.ts`) e il salvataggio di un POI senza id (`usePoiActions.ts` `savePoi`).
- `usePoiActions.ts` `executeDailyDeepScan` e `useAiValidation.ts`: attivazione `bonifica`.
- `stagingService.ts` `promoteToLive`: attivazione `mass_import`.
- `usePeopleAI.ts`: dopo l’import di un personaggio chiama il lookup Wikidata. Il download successivo è la conferma di quella proposta, non un pulsante separato.
- `useAiCompleteCity.ts`: dopo ogni personaggio inserito chiama il lookup e scrive solo in log.

Non avviano la ricerca:

- Reset Img: revoca la primary e salva un POI già esistente.
- Osservatorio: `AnomalyInspector` salva un POI esistente. La cartella observatory non chiama la discovery. Il merge chiama la funzione di riconciliazione, che non è una ricerca.
- Auto-Fix Tax e cambio stato di un POI già salvato: il salvataggio non entra nel ramo `on_create`.
- Il pulsante `API WIKIMEDIA` in `PoiMediaTab` e `TabMedia` è il comando manuale. Resta.
- `selectWikidataCandidate` in `usePeopleAI.ts` è la conferma di una proposta già aperta. Non è un secondo avvio indipendente.

`discoverCityHeroWikimedia` con `complete_city` non ha un chiamante oltre alla funzione. Complete City avvia comunque il lookup dei personaggi.

## REQ-LIBRARY — Cestino della Libreria Media

Fonte: Master Plan §16.2. Ciò che esiste e non funziona si corregge. La cancellazione di una foto di catalogo è CANCELLA FOTO, non una regola nuova.

Schermata: `AdminAssetLibrary.tsx`. Due modi: Catalogo DB e Storage cartelle. I dieci nomi della barra sono cartelle di `public-media`, non dieci servizi. L’etichetta è il nome cartella con la prima sottolineatura sostituita e le lettere maiuscole dello stile.

| Tab | Cartella | Upload trovato | Cestino |
| --- | --- | --- | --- |
| PEOPLE PORTRAITS | `people_portraits` | `aiVision.ts` `generateHistoricalPortrait` | stesso `confirmDelete` |
| AI GENERATED | `ai_generated` | `SafeArtPanel.tsx` | stesso |
| GENERAL | `general` | nessun upload in `src` con questa cartella | stesso |
| ADMIN ASSETS | `admin_assets` | `useAdminHeaderManager.ts` | stesso |
| EDITED ASSETS | `edited_assets` | `AdminPhotoInspector.tsx` | stesso |
| SHOP PRODUCTS | `shop_products` | `BusinessShopManager.tsx` | stesso |
| COMMS ASSETS | `comms_assets` | `CommsComposer.tsx` | stesso |
| ONBOARDING ASSETS | `onboarding_assets` | `OnboardingVisualEditor.tsx` | stesso |
| SOCIAL TEMPLATES | `social_templates` | `AiBackgroundPanel.tsx` | stesso |
| VERIFIED/WIKIMEDIA | `verified/wikimedia` | pipeline Wikimedia | il cestino si ferma prima: il percorso è bloccato come gestito |

Non sono tab: `admin_uploads` (22 file), `city_patron_gallery` (6), `wikimedia` (2), `patron_photo_suggestions` (4), `viaggio_covers` (1). Conteggio `storage.objects` del 2026-10-12, sola lettura, prima cartella del percorso.

| Tab | File nel bucket | Note |
| --- | --- | --- |
| PEOPLE PORTRAITS | 5 | Poppea più quattro ritratti senza scheda di catalogo, già fuori dal perimetro di prova |
| AI GENERATED | 16 | caricati da Safe-Art, che non legge le chiavi di stile |
| GENERAL | 0 | tab vuoto |
| ADMIN ASSETS | 59 | header di piattaforma; l’elenco UI ne mostra al massimo 100 |
| EDITED ASSETS | 16 | il 2026-10-11 si contavano più file in questa cartella; oggi sono 16. Non ho riclassificato i singoli nomi |
| SHOP PRODUCTS | 0 | |
| COMMS ASSETS | 0 | |
| ONBOARDING ASSETS | 8 | |
| SOCIAL TEMPLATES | 4 | |
| VERIFIED/WIKIMEDIA | 0 in `verified/wikimedia` | i 2 file Wikimedia stanno sotto `wikimedia/`, non in questo tab |

Il comando è lo stesso su tutti i tab che hanno file. Non ho premuto il cestino. Le policy DELETE del 2026-10-11 restano: un amministratore che non è il proprietario dell’oggetto non cancella `edited_assets` né `admin_assets`. Lo schermo, se non riceve un errore, toglie il nome lo stesso.

Nel browser, 12 ottobre 2026, pomeriggio, Admin All, `/admin/assets`. Catalogo DB: due file Santa Croce (uno active, uno suspended) e la foto di prova `1787306426998_edited_1787306426993.jpg`. Storage cartelle: le dieci etichette ci sono. People portraits elenca cinque file, tra cui Poppea e i quattro ritratti senza scheda, con Apri originale, Elimina e Copia link. Edited assets elenca 16 jpg, inclusa la stessa foto di prova. Non c’è un comando X per scollegare un solo utilizzo, né un archivio sulle cartelle. Il dettaglio catalogo, nel codice, ha «Archivia in sicurezza» e una X che chiude il pannello. Non ho premuto Elimina né Archivia.

Manca, rispetto a §16.5: la X che scollega un solo utilizzo; l’icona di archivio distinta dal cestino nel browser delle cartelle; il cestino che fallisce in modo visibile; il passaggio in bozza dell’oggetto che resta senza l’immagine necessaria. Il POI ha già un blocco se manca l’immagine e lo stato è pubblicato (`usePoiForm`). Non è il passaggio automatico in bozza dopo una cancellazione dalla libreria. Il catalogo DB archivia e non cancella il file. La cancellazione vera è solo nel tab Media del POI.

Il cestino delle cartelle chiama `confirmDelete`. Non chiama `hard_delete_media_photo`. Non scrive `media_hard_delete_objects`. Chiama `supabase.storage.from('public-media').remove`. Se `error` è vuoto, toglie il nome dallo stato dello schermo e chiude il modale. Non controlla se il file è davvero sparito. Al rientro, `loadFiles` rilegge lo Storage.

Policy DELETE remote, lette la sera del 2026-10-11 senza cancellare nulla:

- `Users Can Delete Own Media`: solo se `auth.uid()` è il proprietario dell’oggetto;
- `public_media_patron_gallery_admin_delete`: solo `city_patron_gallery/` e `patron_photo_suggestions/`;
- `public_media_famous_person_suggestions_admin_delete`: solo `famous_person_photo_suggestions/`;
- `media_hard_delete_authorized_delete`: solo con un’autorizzazione temporanea e se non resta una riga `media_assets` su quel percorso.

`edited_assets` e `admin_assets` non sono in quelle eccezioni. Un amministratore che non è il proprietario dell’oggetto non passa. Il file resta. Lo schermo, in quella sessione, lo ha già tolto. Non ho premuto il cestino: la conclusione è il codice più le policy, non un click.

Il modo Catalogo non usa questo cestino. Il pannello archivia con `safe_archive_media_asset` (`archived_at`, stato invariato, file presente). La cancellazione vera di una foto di catalogo è `HardDeleteMediaPhotoModal`, oggi aperta dal tab Media del POI, non dalla libreria.

Criterio: dopo il cestino, o il file non è più nello Storage e il catalogo è allineato, o lo schermo mostra l’errore e il file resta visibile. Un file ancora usato da un’altra entità non si cancella. Lo storico non si usa come blocco eterno se CANCELLA FOTO lo consente. Non eseguito.

## Conformità delle decisioni, 2026-10-12

Non è un nuovo registro. È lo stato dopo questa passata. «Approvata» nel Master Plan non significa che il comportamento sia stato provato.

| Decisioni | Stato | Prova di questa passata |
| --- | --- | --- |
| D1 | Raffinata da D-CONS-06 e D-CONS-25. Non è un conflitto aperto | Le due gerarchie sono quelle vigenti |
| D2, D3, D4, D5, D10, D11, D16, D79, D80 | Regole di licenza e prudenza. Il codice della pipeline c’è. Nessun import eseguito | NON VERIFICATO come comportamento |
| D6, D7, D26, D50, D51, D53, D63, D66, D78 | AI e dicitura. Safe-Art non è allineato: REQ-SAFE-ART | Codice letto: pannello con un solo stile e prompt `...` |
| D8, D9, D22, D23, D65, D89 | Placeholder in Asset globali | Schermata `AdminHeaderManager` letta. Generazione non eseguita |
| D12, D13, D14, D40, D59, D60, D75, D76, D83, D84 | File, utilizzo, storico, archivio | §16.5 distingue X, archivio e cestino. Il cestino delle cartelle non cancella. D13 resta l’archivio, non il cestino |
| D15, D21, D25, D27, D44, D45 | Filtri, origine, sede personaggi | Non riaperti. Nessuna contraddizione nuova con Q |
| D17, D18 | Beni culturali e diritti | Nessun codice di questa passata li cambia |
| D19, D20, D28, D90 | RPC personaggi e atomicità | Non rieseguite |
| D24, D67 | Libreria = catalogo | REQ-LIBRARY: le cartelle non sono il catalogo |
| D29–D35, D37, D38, D42, D43, D46–D48, D55–D57, D70, D73, D74, D77, D85, D86, D88 | Segnalazioni | `content_reports` è la fonte decisa. I writer legacy sono ancora nel codice. Hub non aperto |
| D30 | Testo «Segnala abuso» | Non cercata una stringa nuova in questa passata |
| D32, D69 | Guest OTP | Verifica post-sviluppo nel Master Plan. Non eseguita |
| D36, D62 | Superate | D88 e D78 |
| D39, D41, D49, D72, D72-UI | Stati entità e patrono | Gate città: la bozza è ancora leggibile dall’API. REQ-USER-SAVES |
| D52, D81, D82 | Coda AI e override | Non eseguiti |
| D54, D58, D68 | Macrofasi | Organizzazione del lavoro, non un comportamento |
| D61 | Avviso altri utilizzi | Il cestino non elenca gli utilizzi prima di dichiarare successo |
| D64, D-CONS-11, 14, 16, 18, 21, 31, 32, 33 | Avvio automatico superato da Q.1 | I chiamanti sono ancora nel codice. REQ-WM-POI |
| D71 | Backfill solo se serve, senza le prove | Conteggio Storage del 2026-10-12: non lanciare un backfill cieco |
| D-CONS-01, 23, 24, 28, 29, 30 | Niente ricerca su Magic Add città, Reset, Osservatorio, salva, tax, pubblica | Magic Add città chiama ancora la discovery hero. Gli altri, nella lettura precedente, no |
| D-CONS-02 | Header globale solo a consumer zero | La chiave non ha riga; il resolver e `HeroSection` la usano ancora |
| D-CONS-03, 06, 12 | D-22 e notifica sponsor | Resolver nel codice. Quote e notifica assenti. REQ-SPONSOR, REQ-SUSP |
| D-CONS-04 | Togliere `registerAiGeneratedPortraitAsset` | Nessun caller in `src` nella ricerca precedente |
| D-CONS-05 | Safe-Art, quattro stili, non cancellare chiavi | REQ-SAFE-ART |
| D-CONS-07, 20 | Conservare con lo stesso id | Dal 2026-10-12 sono nove scelte. Il SQL ne rispetta tre e ne cancella cinque sempre |
| D-CONS-08 | Report legacy | Writer ancora attivi. Tabelle a zero il 2026-10-11 |
| D-CONS-09 | Messaggio patrono | Testi salvati se la foto fallisce; il messaggio approvato non c’è |
| D-CONS-10, 13, 15, 17, 19, 22, 25, 26, 27 | Pipeline, toggle, hero | Codice presente. Toggle e pagina pubblica non provati, tranne il buco delle bozze |
| D-CONS-34, 35, 36 | Togliere ricerca mirata, rigenerazione, `submit_community_poi` | Ricerca mirata ancora su `saveSinglePoi`. `regeneratePoiData` senza chiamante trovato in `src`. `submit_community_poi` assente da `pg_proc` il 12 ottobre 2026 |
| Q.1, Q.2, Q.3, Q.4 | Vigenti | Q.2 ha ora la prova HTTP della bozza. Q.3 non è stata eseguita come cancellazione |
| Flag ONLINE | Non approvato | Non è un requisito |

Nessuna contraddizione aperta fra decisioni vigenti. §37.4 F è storia, non una seconda regola.

## Backlog del delta

Ordine di sviluppo. Nessuna voce è stata implementata in questa audit. «Pronto» significa che la decisione c’è e il lavoro si può avviare. Non significa che il comportamento attuale sia già corretto.

### Pronti per lo sviluppo

1. **Ricerca Wikimedia solo manuale.** Togliere gli avvii in `useAiMagicCity.ts`, `poiWrite.ts` (`on_create`), Flash, analisi regionale, City Audit, ricerca mirata, `savePoi` di un POI nuovo, `executeDailyDeepScan`, `useAiValidation.ts`, `stagingService.ts` `promoteToLive`, `usePeopleAI.ts` e `useAiCompleteCity.ts`. Tenere `API WIKIMEDIA` in `TabMedia` e `PoiMediaTab`. Perché: Q.1. Database: nessuno. Rischio: togliere anche il comando manuale, o lasciare un chiamante. Accettazione: Magic Add, nascita POI, bonifica e import non cercano; il pulsante manuale cerca e non pubblica se il toggle è spento. Test dopo lo sviluppo, su desktop. Stato: NON IMPLEMENTATO. Certezza sul chiamante: alta, lettura del codice. Certezza sul runtime: nessuna, non eseguito.

2. **Merge: solo le foto del POI tenuto.** In `reconcile_poi_image_assignments_for_merge` non trasferire l’assignment del POI eliminato. File: migration `20260924183300`, chiamanti `20260924183500` e `poiMergeImageAssignments.ts`. Il corpo remoto, letto senza eseguirlo, ha ancora `v_should_transfer`. Rischio: eseguire la funzione durante la verifica, o lasciare il POI tenuto senza le sue foto. Accettazione: un merge di prova non copia le foto del POI eliminato e non cancella quelle del tenuto. Stato: IMPLEMENTATO DIVERSAMENTE. Certezza sul testo SQL: alta. Certezza sul merge reale: nessuna, non eseguito.

3. **Città in bozza o eliminata non pubblica.** Bloccare pagina, link diretto e API (`getCityDetails`, `server/routes/city.routes.ts`, bootstrap `seo_city_routes`). L’amministratore continua a vederla. Perché: Q.2. Database: nessun flag ONLINE. Rischio: chiudere anche l’Admin. Accettazione: un id `draft` o `deleted_orphan` non risponde al pubblico e risponde all’amministratore. Stato: NON IMPLEMENTATO. La risposta HTTP delle bozze è già provata. Manca il filtro, non un’altra lettura.

4. **Conservare le città visitate.** Togliere il `DELETE` del ramo che elimina la riga città e la chiave `ON DELETE CASCADE`. Il ramo morbido, con le scelte di partenza, non esegue quel `DELETE`. Perché: Q.2. Rischio: cambiare solo uno dei due, e poi una cancellazione totale le perde lo stesso. Accettazione: dopo un’eliminazione di prova la riga dell’utente c’è ancora, e un `DELETE` della città non la porta via. Stato: NON IMPLEMENTATO sul ramo duro e sulla cascata.

5. **Modale di contenuto non disponibile.** Mostrare solo la frase di Q.2 quando si apre un contenuto della città, da diario, tappa, itinerario, viaggio, preferito, città visitata, MySpace e Workspace. Il resto del salvataggio resta usabile. Dipende da 3 e 4: la frase dice che le visite sono conservate. File da toccare in sviluppo: gli ingressi elencati in REQ-USER-SAVES, più i lettori di MySpace e Workspace ancora da percorrere in quella fase. Rischio: pagina vuota, o catalogo pubblico per far funzionare il click. Accettazione: il click apre il modale con quella frase e il salvataggio resta. Stato: NON IMPLEMENTATO.

6. **Cancellare i sette file di prova e i riferimenti.** Id in REQ-TEST-IMAGES. Catalogo, assignment, storico che li tratta come contenuto, file Storage. Non un backfill. Perché: Q.3. Rischio: cancellare Poppea, le due Wikimedia, i quindici `edited_assets` senza scheda, i quattro ritratti senza catalogo, o le due submission. Accettazione: i sette id e i sette file non ci sono; le tre righe di pipeline restano. Stato: NON IMPLEMENTATO. I sei di galleria hanno già `archived_at`; il file c’è lo stesso. La primary non è archiviata.

7. **Messaggio del patrono.** Se la foto fallisce, i testi restano e compare «Dati salvati, foto non aggiornata». File: `cityWriteService.ts`, sezione foto del patrono. Il ritratto storico resta `generateHistoricalPortrait` → `people_portraits/` → `saveCityPerson`. Database: nessuno. Accettazione: prova con foto che fallisce. Stato: PARZIALMENTE IMPLEMENTATO. Il messaggio non è nel codice. Runtime NON VERIFICATO.

8. **Safe-Art.** Etichetta `CONFIGURA GENERATORE AI`. Stili Realistico, Cinematografico, Fumetto, Paesaggistico. Nessun legame con «Applica Header». Non cancellare le sette chiavi `safe_art_*`. File: `AiFieldHelper`, `SafeArtPanel.tsx`. Stato: IMPLEMENTATO DIVERSAMENTE. Le chiavi remote ci sono, lette in sola lettura.

9. **Segnalazioni.** Prima togliere le scritture di `famousPersonPhotoReportService.ts` e `patronPhotoReportService.ts`. Poi, solo dopo una nuova conta a zero e un controllo dei chiamanti, dismettere tabelle e funzioni vecchie. Oggi le tre tabelle hanno 0 righe, conta della sera. `content_reports` è la fonte. Stato: LEGACY ANCORA ATTIVO. Non cancellare le tabelle in questo backlog prima delle scritture.

10. **Galleria Sponsor.** Quote già decise (Gold 1–10, Silver 1–5, guida 1–3, tour operator 1–3, negozio grande 1–5, piccolo 1–10, totale negozi 15, POI sponsor 1–10). Sospensione: la successiva per `created_at` crescente, poi D-22. Una notifica `sponsor_photo_suspended`, titolo «Foto Sponsor non più attiva». `check_sponsor_media_quota` è assente da `pg_proc`, controllato senza invocare la funzione. Nessuno scrive origine sponsor. Stato: NON IMPLEMENTATO. Non inventare quote nuove.

11. **Backfill solo di immagini valide**, se ancora serve. Script `scripts/backfill_media_assets_from_legacy.ts`. Esclude i sette id. Esecuzione NON VERIFICATO. Non parte insieme alla cancellazione di prova.

12. **Cestino della Libreria Media.** `AdminAssetLibrary.confirmDelete` non deve dire che ha cancellato se lo Storage tiene il file. Le foto di catalogo passano da `hard_delete_media_photo`. I file senza riga di catalogo, nelle dieci cartelle, oggi non hanno una DELETE per l’amministratore se non è il proprietario dell’oggetto. Perché: §16.2. Database: le policy già lette; un’autorizzazione come `media_hard_delete_objects` se serve, senza una policy aperta sul bucket. Rischio: cancellare un file ancora usato, o i sette di prova, o Poppea, o le due Wikimedia. Accettazione: il file sparisce e al rientro non c’è; se la policy rifiuta, lo schermo resta e mostra l’errore. Stato: il percorso è difettoso sulla base del codice e delle policy. Il click non è stato eseguito. Dipende da non mescolarlo con la cancellazione dei sette id.

13. **Gate pubblico prima del modale.** Il 2026-10-12 le due API hanno restituito le bozze. In più, le policy di lettura di POI, negozi, eventi, servizi, guide, operatori e personaggi sono `USING (true)` per il ruolo public: non guardano lo stato della città. Chiudere solo le API non basta. L’amministratore resta sulle route di gestione. Poi il modale, solo dopo che le visite non vengono più cancellate.

14. **Nove scelte nella cancellazione città.** `DeleteCityOptionsModal` e `delete_city_admin`. Oggi tre scelte, e negozi, eventi, servizi, guide e tour operator si cancellano sempre. Il patrono è accorpato alle foto. Perché: H.1 del 2026-10-12. Prima di provarla, togliere la `DELETE` delle visite e la cascata, altrimenti un hard path le perde. Non aggiungere il flag ONLINE.

### Ricognizione chiusa il 12 ottobre 2026

Non serve un altro audit prima di sviluppare. Le prove stanno nelle sezioni REQ. Qui resta solo ciò che un test di sviluppo dovrà dimostrare, perché manca un dato o perché la prova cambierebbe lo stato.

Confermato in lettura, e utile allo sviluppo:

- `is_media_asset_publicly_usable` guarda stato, percorso e archivio. Non guarda `admin_blocked` né `wikimedia_validated`. Il resolver della pagina sì. Il merge usa la funzione SQL per decidere se la foto del POI eliminato è usabile: può quindi copiare anche una foto bloccata o non validata, se il resto della condizione di trasferimento è vero. La correzione del merge è non trasferire. La funzione SQL va allineata al resolver nel lavoro sulla cascata, non prima.
- Le route di scrittura `/api/admin/cities/:id/status` e `/api/admin/cities/:id/details` non controllano un utente nel file. Non sono state chiamate. Vanno chiuse insieme alla lettura pubblica, altrimenti filtrare le GET lascia aperta la modifica.
- I 156 file e le 156 righe remote dicono che l’elenco delle migration coincide. Non dicono che ogni corpo SQL sia quello del file. Il corpo del merge è stato letto e contiene ancora il trasferimento.

Da provare solo dopo il codice, non con un altro giro di lettura:

- una città eliminata vera, il modale, il ripristino dello stesso id;
- il toggle su una pagina pubblica che abbia una foto Wikimedia collegata;
- MySpace e Workspace aperti;
- telefono fisico, errore di caricamento, tastiera completa;
- una finestra disconnessa;
- patrono con foto che fallisce, Safe-Art che genera, merge, cestino, Sponsor.

File senza scheda e sette prove: non sono un’indagine aperta. Non si catalogano e non si cancellano in questo primo intervento.

### Decisioni del proprietario

Nessuna domanda aperta su ricerca automatica, pubblicità della città eliminata, frase del modale, foto di prova, flag ONLINE o orari. Gli orari restano fuori da questo registro.

### Test solo dopo lo sviluppo

La matrice `docs/testing/IMAGE_MANAGEMENT_E2E_MATRIX.md` non è stata eseguita. I PASS di quel file sono controlli statici. Dopo lo sviluppo: desktop, tablet, smartphone, tastiera, e i collaudi già elencati sopra. Non eseguirli prima del codice.

## File letti e non usati come registro

Informazioni ancora valide, già riportate qui: conteggi, chiamanti, frase approvata, esito dello script. I file sotto non sono stati modificati in questa sera. Restano contesto.

- `docs/testing/IMAGE_MANAGEMENT_E2E_MATRIX.md` — i PASS sono controlli statici. Nessun collaudo di comportamento.
- `AI_IMAGE_STATUS_WIKIMEDIA_ALIGNMENT_AUDIT.md` — fotografia del 2026-10-07.
- `AI_IMAGE_MANAGEMENT_CITY_DELETE_ORPHAN_VISIBILITY_PLAN.md` — il flag ONLINE resta proposta.
- `AI_OPENING_HOURS_AUDIT.md` — fuori scope. Non modificato.

Non è stato creato un nuovo documento di audit.

## Matrice di test — 2026-10-11

Nessuna riga è stata eseguita. «Letto nel codice» non è un esito. Non c’è un PASS.

| Scenario | Atteso | Visto nel codice, senza prova | Esito |
| --- | --- | --- | --- |
| Magic Add | Non parte una ricerca Wikimedia | Parte, `useAiMagicCity.ts` | NON IMPLEMENTATO |
| Ricerca manuale città | Parte solo dal comando `API WIKIMEDIA` | Pulsante in `TabMedia.tsx` | NON VERIFICATO |
| Ricerca manuale non pubblica | Toggle spento: l’immagine non è pubblica | Santa Croce: toggle acceso, nessun asset collegato, nessun link Commons. Non ho premuto API WIKIMEDIA | PARZIALE |
| Nascita POI, bonifica, import bozze | Non partono ricerche | Partono, in `poiWrite.ts`, `usePoiActions.ts`, `useAiValidation.ts`, `stagingService.ts` | NON IMPLEMENTATO |
| Sospensione foto Sponsor | La successiva secondo l’ordine, una notifica «Foto Sponsor non più attiva» | Nessun `sponsor_photo_suspended` trovato in questa audit | NON IMPLEMENTATO |
| Merge POI | Restano solo le foto del survivor | Il SQL può ancora trasferire | IMPLEMENTATO DIVERSAMENTE |
| Segnalazione | Una riga in `content_reports` | I servizi dei personaggi scrivono ancora le tabelle vecchie | PARZIALMENTE IMPLEMENTATO |
| City Hero e toggle spento | Wikimedia non in copertina pubblica | Torre del Greco: toggle OFF, placeholder in scheda Media. Non ho cambiato il toggle. Pagina pubblica non confrontata con una foto Wikimedia | PARZIALE |
| Patrono, foto che fallisce | Dati salvati, messaggio «Dati salvati, foto non aggiornata» | Non riesaminato in questa passata | NON VERIFICATO |
| Reset Img | Revoca la primary, non cancella il file, non cerca | `bulkResetImages` non chiama la discovery | NON VERIFICATO |
| Città eliminata, diario | Il diario resta | La RPC letta non nomina `itineraries` | NON VERIFICATO |
| Città eliminate, città visitate | La riga dell’utente resta | Il ramo hard fa `DELETE`, e la chiave è `ON DELETE CASCADE` | NON IMPLEMENTATO |
| Click su un POI di città eliminata | Modale con la frase unica di Q.2, non pagina vuota | La frase non è nel codice | NON IMPLEMENTATO |
| MySpace e Workspace | Originali e copie restano; stesso messaggio | Non percorso per intero | NON VERIFICATO |
| Pagina pubblica della città eliminata | Non risponde | `/agropoli` e `/city_agropoli` restano sulla home, utente autenticato. L’API per id risponde ancora 200 sulla bozza. Nessuna città eliminata | PARZIALE: la pagina non si apre; l’API sì |
| Ripristino stesso id | I salvataggi tornano a collegarsi senza essere riscritti | Relink catalogo previsto; prova assente | NON VERIFICATO |
| Orari | Fuori da questo registro | Non riesaminati qui | FUORI SCOPE |
| Foto di prova | I sette id e i file non ci sono più | Inventario fatto. Cancellazione non eseguita | NON IMPLEMENTATO |

Telefono, tablet e desktop: non aperti. Accessibilità: non provata.
