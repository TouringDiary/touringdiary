# Magic Planner — audit, crediti e decisioni

Documento canonico per riprendere il lavoro sul Magic Planner senza ricostruire le decisioni dalle conversazioni.

Questo file è documentazione. Non autorizza sviluppo, migrazioni o modifiche al database. Lo sviluppo inizia solo dopo un’approvazione esplicita successiva.

Etichette usate sotto:

- **FATTO VERIFICATO** — letto nel repository in questa revisione, oppure in un report che indica di aver osservato il remoto.
- **DECISIONE CONFERMATA** — scelta di prodotto già concordata. Non è ancora implementata, salvo dove il testo dice il contrario.
- **PROPOSTA TECNICA** — direzione di implementazione, in attesa di approvazione dei dettagli.
- **IPOTESI DA VERIFICARE** — conclusione plausibile, non misurata.
- **DECISIONE APERTA** — serve una scelta del proprietario.
- **NON VERIFICABILE IN QUESTA FASE** — manca il database remoto, un listino del fornitore o una prova non eseguita.

## 1. Scopo e ambito

Definire come, in un secondo momento, il Magic Planner potrà generare itinerari da 1 a 30 giorni, a blocchi di al massimo 7 giorni, riservando i Crediti Pro e addebitandoli solo a itinerario completo e valido.

Fuori ambito di questo documento come lavoro da fare ora: scrivere codice, creare migrazioni, chiamare Gemini, leggere o scrivere il database remoto, cambiare pacchetti e prezzi.

## 2. Stato del documento e cronologia

| Data | Revisione | Contenuto |
|---|---|---|
| 29 ottobre 2026 | 1 | Prima consolidazione. Nasce perché non esisteva un documento unico su durata, blocchi, riserva crediti, quota gratuita, recupero del risultato e salvataggio nel Diario. |
| 29 ottobre 2026 | 2 | Decisioni D15, D16, D17 e stato di D18. Il rinnovo automatico della riserva, proposto nella revisione 1, non è più il requisito di prodotto. Aggiunta la sezione 26 su costi Gemini, pacchetti e video rewarded. Nessuno sviluppo. |
| 29 ottobre 2026 | 3 | La sezione 26 resta nel documento ma è dichiarata preliminare e incompleta. Non conclude sostenibilità, rapporto video/crediti né modalità di acquisizione. Nessuna ricerca nuova e nessuno sviluppo. |
| 3 novembre 2026 | 4 | Solo allineamento evidenze: `20261028170000` risulta **applicata** sul remoto (overload a tre argomenti assente). Nessuno sviluppo Magic Planner. Nessuna nuova decisione di prodotto. |

Revisioni successive si aggiungono in questa tabella. Le motivazioni delle decisioni precedenti non si cancellano: si aggiorna lo stato nel registro della sezione 24.

## 3. Fonti esaminate

### Audit e report già nel repository

| Documento | Cosa copre | Rapporto con questo file |
|---|---|---|
| `AI_CONSUME_AI_CREDITS_OVERLOAD_AUDIT.md` | Due firme di `consume_ai_credits`. Il percorso vivo è quello a quattro argomenti. | Fonte storica sul consumo. Non descrive la riserva. |
| `AI_POST_MIGRATION_VERIFICATION_REPORT.md` | Osservazione remota del 28 ottobre 2026, precedente alla rimozione della firma a tre argomenti; addendum 2026-11-03 sul drop. | **FATTO VERIFICATO** come verbale di quella sessione. |
| `supabase/migrations/20261028170000_drop_legacy_consume_ai_credits_overload.sql` | Script che elimina solo la firma a tre argomenti. | Presente nel repository. **Applicata** sul remoto (verifica catalogo 2026-11-03: firma a tre assente). |
| `AI_CONTEXT/10_DATA_FLOW_MAP.md` §2 | Descrive il Magic Planner come `generateText`, modello Flash di default e applicazione automatica all’itinerario. | In contrasto con il codice attuale. Vedi sezione 4. Il file non è stato modificato. |
| `AI_CONTEXT/08_ADMIN_GUIDE.md` | Esempio di `ai_limits` e troubleshooting che cita `DAILY_LIMIT_EXCEEDED` e `INSUFFICIENT_FUNDS`. | Esempio e testo operativo. `consume_ai_credits` nel file del 13 ottobre 2026 non usa quelle due stringhe. |
| `AI_AUDIT_OPEN_POINTS_AND_DECISIONS.md` | Registro di altri temi, tra cui un’affermazione del 12–14 ottobre sul filtro `expires_at > now()`. | Non è il documento del Magic Planner. La migrazione referral successiva ammette i referral senza scadenza. |
| `GEMINI.md` | Regole di qualità (`npm run check`, Biome). | Non è un listino del modello Gemini. |

Le audit del 29 ottobre 2026 su durata, economia e riserva erano nelle conversazioni e non in file. Questo documento le incorpora.

### Codice riletto il 29 ottobre 2026

- `src/services/ai/dailyLogistics.ts` — nessun massimo di giorni; `Number.MAX_SAFE_INTEGER` resta accettato.
- `src/services/ai/aiPlanner.ts` — `generateItineraryPlan` usa `gemini-2.0-pro`; timeout client 180000 ms che non interrompe la chiamata.
- `src/hooks/useAiGeneration.ts` — normalizzazione `dayIndex - minDayIndex` dopo la generazione; `applyPlanToItinerary` copia il piano nell’itinerario in memoria.
- `src/components/modals/AiItineraryModal.tsx` — il risultato mostra `AiPlannerTimeline`.
- `src/components/aiPlanner/AiPlannerTimeline.tsx` — pulsante «Conferma e Inizia il Viaggio», non «Salva».
- `src/components/features/diary/TravelDiary.tsx` — il Salva del Diario chiama `useDiaryDocumentSave` (`state.documentSave.save()`).
- `src/services/ai/aiUtils.ts` — `EDGE_INVOKE_RETRIES = 0`.
- `supabase/functions/gemini-task/index.ts` — prompt fra 2 e 25000 caratteri, poi `consume_ai_credits`.
- `supabase/functions/_shared/geminiRuntime.ts` — fino a 3 tentativi sul fornitore, un solo consumo per richiesta HTTP.
- `supabase/functions/_shared/geminiGovernance.ts` — `consumeCreditsOrThrow`.
- `supabase/functions/_shared/credits.ts` — `assignCredits` dopo l’acquisto.
- `supabase/functions/stripe-webhook/index.ts` — accredito se la transazione non è già `completed`.
- `supabase/migrations/20261013180000_referral_program_nonexpiring_credits.sql` — corpo vigente nel repository di `consume_ai_credits` e `get_current_ai_quota`.
- `supabase/migrations/20260423111000_fase2_stripe_tables.sql` — seme dei pacchetti.
- `src/components/admin/economics/SustainabilityHelper.tsx` — simulatore, non listino applicato.
- `src/services/aiUsageService.ts` — `logAiTokenUsage` invia `p_estimated_cost_eur: 0`.

Non è stato eseguito `npm run check` in questa revisione. Non sono stati eseguiti test. Non è stato interrogato il database remoto.

## 4. Stato AS-IS verificato

**FATTO VERIFICATO.** Il planner tiene `daysCount` nello stato React (`AiPlannerContext`). I preset del form sono 1–7. Il campo personalizzato ha `min="1"` e non ha `max`. I pulsanti più e meno non hanno un tetto. `resizeDailyLogistics` accetta ogni intero sicuro positivo, quindi anche `Number.MAX_SAFE_INTEGER`, e crea un oggetto per giorno.

**FATTO VERIFICATO.** `generateItineraryPlan` fa una sola chiamata strutturata a `gemini-2.0-pro`, feature `planner`. Nel prompt entrano al massimo 80 POI. La logistica cresce di un blocco per giorno. `getAiPrompt('planner_itinerary')` legge un testo di configurazione: non è una seconda chiamata al modello.

**FATTO VERIFICATO.** `useAiGeneration`, dopo la risposta, sottrae a ogni `dayIndex` il minimo trovato. Su un unico viaggio che parte da zero è un allineamento. Su un blocco che il modello numera già da 7, la stessa operazione riporta i giorni a zero e li sovrappone al primo blocco. La correzione futura, non fatta ora, è non applicare questa sottrazione ai blocchi successivi e validare che gli indici coprano `0 .. daysCount-1` senza buchi né duplicati.

**FATTO VERIFICATO.** `gemini-task` rifiuta il prompt fuori da 2–25000 caratteri prima del consumo. Poi chiama `consume_ai_credits`. Il modello il cui nome non contiene `flash` scala un’unità Pro. I retry interni (massimo 3, attesa 2 secondi poi 4) restano nella stessa richiesta. Il client non ripete la chiamata (`EDGE_INVOKE_RETRIES = 0`). Un nuovo clic è una nuova richiesta e una nuova unità.

**FATTO VERIFICATO.** Il timeout di 180 secondi è nel client, in `generateItineraryPlan`. Alla scadenza il client smette di aspettare e avvisa che il server può continuare. Il segnale di annullamento non è passato a `generateStructuredResponse`.

**FATTO VERIFICATO.** `consume_ai_credits` spende sempre un’unità, in quest’ordine, per un utente registrato: amministratore (`profiles.role` in `admin_all` o `admin_limited`) senza scalare il portafoglio, con incremento di `ai_global_usage`; abbonamento attivo entro `ai_limits.models` del modello; una riga di `user_ai_credits` con residuo, la più vicina alla scadenza, con eccezione dei referral senza `expires_at`; tetto giornaliero gratuito. Il parametro `p_feature` non è usato nel corpo. L’ospite usa solo il tetto giornaliero. Non esiste una funzione di riserva né di rimborso.

**FATTO VERIFICATO.** `get_current_ai_quota` somma residuo di abbonamento, pacchetti non bonus e bonus. Il tetto giornaliero gratuito non entra nel numero. Due consumi dello stesso utente sono serializzati da un lock interno alla funzione. Il lock non trattiene un’unità per i minuti di una generazione.

**FATTO VERIFICATO.** L’utente autenticato può leggere le proprie righe di `user_ai_credits`, non aggiornarle. `credit_transactions` è il registro degli acquisti Stripe. `assignCredits` inserisce crediti `purchase` con scadenza a 365 giorni.

**FATTO VERIFICATO.** A generazione riuscita il piano resta in sessione. «Conferma e Inizia il Viaggio» svuota l’itinerario corrente e vi copia le tappe. Il salvataggio del Diario è un altro gesto: `TravelDiary` chiama `useDiaryDocumentSave`. Chiudere il modale del planner, oggi, non avvisa che il piano non è nel Diario.

**Discrepanza.** `AI_CONTEXT/10_DATA_FLOW_MAP.md` §2 non corrisponde a questo flusso: il modello dell’itinerario è Pro, non Flash di default, e l’applicazione al Diario non è automatica. Il documento di contesto non è stato allineato in questa fase.

## 5. Decisioni confermate

Sono scelte di prodotto. Il codice attuale non le applica ancora.

1. Durata ammessa: da 1 a 30 giorni inclusi. Il controllo starà nel client, nei servizi e nel punto server che avvia la generazione.
2. Generazione in blocchi consecutivi di al massimo 7 giorni, in sequenza.
3. Crediti Pro richiesti: `Math.ceil(daysCount / 7)` dopo la validazione della durata. 1–7 → 1; 8–14 → 2; 15–21 → 3; 22–28 → 4; 29–30 → 5.
4. Nel modale si dice «Crediti» o «Crediti Pro». Il numero di chiamate non è il prezzo.
5. Nessun itinerario parziale mostrato o applicato se un blocco fallisce o se l’insieme non è valido.
6. Nessun addebito definitivo se la generazione non arriva a itinerario completo e valido.
7. L’addebito definitivo coincide con la validazione dell’intero itinerario, anche se l’utente non lo salva nel Diario.
8. Roadbook e modifica restano operazioni separate, con il consumo attuale, e non possono usare unità riservate a un’altra generazione.
9. Si usano i Crediti Pro già riconosciuti: abbonamento, pacchetti e le altre fonti che `get_current_ai_quota` mette in `pro_remaining` (bonus e referral compresi). Non si crea un secondo portafoglio.
10. Sequenza voluta: riservare prima, generare, confermare solo alla fine, liberare se si fallisce o si annulla prima della conclusione.
11. Se la riserva contiene già un risultato completo, un errore successivo non genera e non addebita una seconda volta.
12. La quota gratuita giornaliera non paga il Magic Planner.
13. Gli amministratori restano esenti dallo scalo del saldo normale.
14. Il salvataggio nel Diario usa `useDiaryDocumentSave`, non un secondo archivio di viaggi.
15. Chiudere il modale senza salvare, a generazione completata, mostra un avviso.
16. Il testo temporaneo resta sette giorni, anche dopo il Salva del Diario. La cancellazione anticipata al Salva, ancora aperta nella revisione 1, è chiusa da D17: non si cancella al Salva. Alla scadenza si toglie il testo e resta la traccia che impedisce un secondo addebito.
17. Nessuna implementazione senza un’approvazione esplicita successiva a questo documento.

## 6. Decisioni proposte ma non ancora approvate

**PROPOSTA TECNICA.** Tabella nuova `ai_credit_reservations`, più un aggiornamento di `consume_ai_credits` e di `get_current_ai_quota`, più un passaggio in `gemini-task` che, davanti a una riserva valida del planner, non chiama il consumo immediato.

**PROPOSTA TECNICA.** La riserva non scala il portafoglio al momento della creazione. La conferma finale, in una sola transazione, applica la stessa priorità di oggi: prima il residuo di abbonamento, poi le righe del portafoglio. Il rilascio cancella solo la riserva.

**PROPOSTA TECNICA.** Il risultato validato sta sulla riserva, sul server, non nella cache del browser e non come viaggio già salvato nel Diario.

**PROPOSTA TECNICA, superata come requisito di prodotto.** La revisione 1 proponeva di rinnovare la scadenza in automatico all’inizio di ogni blocco, con un tetto assoluto. D16, nello stesso giorno, sceglie un altro comportamento: 20 minuti, rinnovo solo se l’utente lo chiede, nessun tetto al numero di rinnovi, nessun rinnovo automatico, rilascio anticipato possibile. La frase resta per non perdere la motivazione della proposta scartata. Il disegno tecnico che realizza D16 è ancora da verificare (sezione 13).

**PROPOSTA TECNICA.** Gli amministratori usano la stessa riserva per idempotenza e validazione, con un segno che la conferma non scala crediti. Il segno lo scrive il server dopo aver letto `profiles.role`, non il browser.

Queste proposte non sono decisioni confermate nei dettagli. La direzione «serve una modifica al database» è la raccomandazione di audit del 29 ottobre 2026, non un’autorizzazione a scrivere la migrazione.

## 7. Domande ancora aperte

1. **Chiusa da D15.** La quota gratuita resta per le altre funzioni AI, com’è oggi. Non paga il Magic Planner. Un elenco futuro di sole funzioni di prova non fa parte di questa decisione.
2. **Chiusa come requisito di prodotto da D16. Aperta come fattibilità tecnica.** Periodi di 20 minuti, rinnovo solo esplicito, nessun tetto al numero di rinnovi, rilascio anticipato. Non si tengono lock SQL aperti per i 20 minuti. Resta da dimostrare, in implementazione, che una risposta arrivata dopo il rilascio non confermi la riserva. Un viaggio da 30 giorni può durare più di 20 minuti: cinque attese client da 180 secondi sono 15 minuti, e il server può continuare dopo il timeout. Senza un rinnovo esplicito la conferma non deve avvenire.
3. **Chiusa da D17.** Il testo resta sette giorni anche dopo il Salva del Diario.
4. **DECISIONE APERTA (D18).** Non è deciso se ospiti e utenti senza Crediti Pro restino fuori dal Magic Planner. È in valutazione un accesso tramite Crediti Pro ottenuti guardando video. L’analisi è nella sezione 26 e non chiude la scelta. Le due modalità, accumulo anticipato oppure video al momento della generazione, restano entrambe aperte.
5. **DECISIONE APERTA (D19).** Letture remote di sola lettura della sezione 23, più i token reali. Senza quei dati il margine non si calcola. La sezione 26 non li sostituisce.

## 8. Inventario del sistema dei crediti

| Pezzo | Ruolo verificato |
|---|---|
| `consume_ai_credits(uuid, text, text, text)` | Spesa immediata di un’unità Flash o Pro. Lock per utente. |
| `get_current_ai_quota` | Saldo mostrabile: abbonamento + portafoglio + bonus. Senza gratuito giornaliero. |
| `user_ai_credits` | Righe con `flash_remaining`, `pro_remaining`, `source`, `expires_at`, `metadata`. |
| Fonti dell’enum | `purchase`, `subscription`, `rollover`, `bonus`, `sponsor`, `promo`, `referral`. |
| `extra_credit_packages` | Catalogo vendibile. Il seme del 23 aprile 2026 non è il listino vivo. |
| `credit_transactions` | Acquisto Stripe (`pending`, `completed`, …), non consumo del planner. |
| `assignCredits` | Inserisce il pacchetto acquistato, scadenza 365 giorni. |
| `ai_global_usage` | Contatore giornaliero per modello. L’abbonamento e il gratuito leggono questo contatore. `increment_global_usage` sa solo aggiungere. |
| `ai_usage_logs` | Token per funzione e modello. Il costo in euro scritto dal task è 0. |
| `ai_model_prices` | `cost_per_request` configurabile dall’admin. Nessun valore nel repository. |

Priorità reale dello scalo Pro, da rispettare nella conferma e da non reinventare: abbonamento del modello Pro, poi righe portafoglio Pro non scadute (referral senza data per ultimi tra le scadenze nulle, come oggi `ORDER BY expires_at ASC NULLS LAST`), poi — solo negli altri flussi — il gratuito giornaliero. Il Magic Planner, per decisione confermata, si ferma prima del gratuito.

## 9. Audit economica e limiti dei dati

| Domanda | Evidenza | Stato |
|---|---|---|
| Modello del planner | `gemini-2.0-pro` in `generateItineraryPlan` | **FATTO VERIFICATO** |
| Quando si scala oggi | Prima della risposta del fornitore | **FATTO VERIFICATO** |
| Retry server | Fino a 3 nello stesso HTTP, un solo consumo | **FATTO VERIFICATO** |
| Retry dell’utente | Nuova richiesta, nuova unità | **FATTO VERIFICATO** |
| `estimated_cost_eur` | Scritto 0 in `gemini-task` e in `logAiTokenUsage` | **FATTO VERIFICATO** |
| Costo per richiesta del modello | Assente nel repository | **NON VERIFICABILE IN QUESTA FASE** |
| Simulatore `SustainabilityHelper` | Valori iniziali di un form (0,0001 e 0,0025 per 1.000 token) | Non è un listino |
| Seme pacchetti | 10 Pro a 3,00 €; 30 Pro a 7,00 €; tre pacchetti Flash. `ON CONFLICT DO NOTHING` | Prezzo di quel file, non del catalogo attivo |
| Roadbook e modifica | Chiamate proprie (`roadbook`, `modify`). Sopra 2 giorni il roadbook usa Pro | **FATTO VERIFICATO** — restano fuori dal prezzo del planner |

**NON VERIFICABILE IN QUESTA FASE.** Margine positivo o negativo. I Crediti della tabella 1–5 sono la regola di prodotto. Il prezzo in euro del seme non va mostrato all’utente come listino.

## 10. Architettura proposta

Confronto fatto il 29 ottobre 2026.

| Alternativa | Esito |
|---|---|
| Solo controllo nel browser e stato React | Insufficiente. Non blocca un’altra scheda, un altro dispositivo, il roadbook o la modifica. |
| Spendere subito con `consume_ai_credits` e restituire dopo | Non esiste una restituzione. Una generazione fallita resterebbe addebitata. |
| Generare prima e spendere dopo, senza riserva | Due richieste vedono lo stesso saldo. |
| Annotare la riserva in `metadata` o in `credit_transactions` senza cambiare le funzioni | Il consumo attuale non legge quelle annotazioni. L’abbonamento non è una riga del portafoglio: il suo residuo è un conteggio. |
| Tabella di riserva e aggiornamento di consumo e saldo | Unica alternativa che tiene insieme portafoglio, abbonamento, lock già esistente, conferma unica e rilascio. |

**PROPOSTA TECNICA** raccomandata: l’ultima riga. Non è approvata come migrazione.

Perché le strutture attuali non bastano: il lock di `consume_ai_credits` dura solo la transazione di un’unità. `increment_global_usage` non sa togliere. Una riserva scritta nel contatore sembrerebbe un consumo già fatto e, il giorno dopo, un decremento potrebbe togliere un uso vero.

Garanzie che la proposta deve dimostrare nei test, non solo a parole:

- La conferma ripetuta con la stessa chiave non scala due volte.
- Il rilascio ripetuto non aumenta il saldo.
- Conferma e rilascio rifiutano la riserva di un altro utente.
- `consume_ai_credits` e `get_current_ai_quota` sottraggono le riserve `held`, così roadbook e modifica non vedono quelle unità.
- Una riserva `committed` con risultato allegato, riletta con la stessa chiave, restituisce quel risultato e non richiama il modello.
- Una riserva senza risultato, scaduta e senza blocco in corso, torna `released` senza aver scalato.

## 11. Schema concettuale della riserva

Non è SQL e non è una migrazione.

Campi necessari:

- identificativo e `user_id`;
- chiave di idempotenza unica per utente;
- unità Pro richieste (1–5) e giorni (1–30);
- ripartizione prevista, calcolata sotto lock con la stessa priorità della sezione 8, senza includere il gratuito;
- stato: `held`, `committed`, `released`;
- `billable`: falso solo se il server ha riconosciuto l’amministratore;
- scadenza e istante di rinnovo;
- indice dell’ultimo blocco completato;
- risultato validato, quando c’è;
- vincolo: un utente non conferma o rilascia la riga di un altro.

La ripartizione si congela alla riserva, si ricontrolla alla conferma e si applica solo allora. Se nel frattempo un’altra operazione ha consumato unità non riservate e la conferma non trova più la copertura, la conferma fallisce, la riserva resta `held` con il risultato, e un tentativo successivo riprova la conferma senza una seconda generazione. Non si libera un risultato già valido solo perché la conferma contabile ha avuto un errore temporaneo.

## 12. Flusso di generazione e conferma

1. Il client valida 1–30 e calcola i Crediti.
2. Il server, sotto il lock già usato dal consumo (`ai_consume_user:` più l’utente), crea o restituisce la riserva della stessa chiave.
3. I blocchi partono uno dopo l’altro. Ogni chiamata a `gemini-task` presenta la riserva. Il server controlla utente, stato `held` e che i blocchi eseguiti non superino le unità. Non chiama `consume_ai_credits`.
4. Gli indici del blocco sono assoluti (0–6, poi 7–13, …). L’ultimo blocco di un viaggio da 30 giorni contiene i giorni 28 e 29.
5. Il server unisce i blocchi e verifica copertura, assenza di duplicati e coerenza delle date.
6. Solo allora scrive il risultato e, se `billable`, applica l’addebito e passa a `committed`.
7. La risposta al client è il piano completo. Il Diario non viene creato da questo passaggio.
8. «Salva» del Diario, dopo che l’utente ha portato il piano nell’itinerario, è `useDiaryDocumentSave`.

Il prompt di ogni blocco deve restare entro 25000 caratteri. Il contesto della settimana precedente si aggiunge solo se rientra in quel limite. Superarlo oggi fa fallire la chiamata prima del consumo; nel flusso nuovo deve far rilasciare la riserva se il risultato complessivo non c’è ancora.

## 13. Flusso di rilascio e recupero

| Situazione | Stato atteso | Crediti | Risultato | Messaggio |
|---|---|---|---|---|
| Fallisce il primo blocco | `released` | Nessun addebito | Nessuno | Errore, nessun itinerario |
| Fallisce un blocco intermedio o l’ultimo | `released` | Nessun addebito | I blocchi già fatti non si mostrano | Errore, si può riprovare con una chiave nuova |
| JSON incompleto o non valido | `released` | Nessun addebito | Nessuno | Errore di risposta |
| Chiusura della pagina senza rinnovo e senza rilascio esplicito | Non è un rinnovo e non è un rilascio volontario. Il blocco HTTP già partito può finire | Conferma solo se, al momento della validazione, la riserva è ancora `held`, non scaduta e l’identificativo dell’operazione coincide | Se la validazione entra nei 20 minuti, il piano si recupera. Se i 20 minuti passano prima, nessun addebito e nessun parziale | Vedi sotto |
| Rete persa dopo il completamento sul server | `committed` | Addebitato una volta | Stesso piano alla chiave, per sette giorni | Recupero, non una nuova generazione |
| Il server si interrompe durante un blocco | Resta `held` fino alla scadenza dei 20 minuti, se l’utente non rinnova e non rilascia | Nessun addebito finché non c’è conferma | Nessuno se il risultato complessivo non è stato scritto | Dopo la scadenza, errore e possibilità di riprovare |
| Generazione valida, conferma contabile fallita | Resta `held` con risultato | Non addebitato finché la conferma non riesce | Conservato | «Itinerario pronto, conferma dei Crediti non completata» — non un successo di pagamento |
| Stessa richiesta ripetuta | Stessa riga | Una sola conferma | Stesso piano se già presente | Nessuna seconda generazione |
| Due generazioni diverse insieme | La seconda riserva nasce solo se il saldo, al netto della prima, basta | Unità distinte | Due piani solo se entrambe confermano | Se non basta, la seconda non parte |
| Roadbook o modifica durante la riserva | Consumano solo il saldo non riservato | La riserva non si tocca | — | Saldo insufficiente se restano solo unità riservate |
| Rinnovo esplicito mentre la riserva è `held` e non è scaduta | `expires_at` diventa l’istante del rinnovo più 20 minuti | Resta riservato, non si scala | — | Nessun rinnovo automatico |
| Rinnovo dopo che la riserva è già `released` | Rifiuto. Non si resuscita la riga | Nessun nuovo addebito | Nessuno | Serve una nuova generazione |
| Rilascio volontario prima dell’avvio | `released` | Unità di nuovo spendibili | Nessuno | I crediti tornano disponibili |
| Rilascio volontario con un blocco in corso o con blocchi conclusi ma itinerario non ancora valido | `released` e l’epoca della riserva aumenta | Nessun addebito | I blocchi parziali si scartano e non si mostrano | Una risposta tardiva con l’identificativo vecchio non conferma |
| Rilascio volontario quando il risultato complessivo è già valido | Rifiuto del rilascio | Si completa la conferma, una sola volta | Conservato | Non si ottiene il viaggio senza l’addebito |
| Scadenza dei 20 minuti senza rinnovo esplicito e senza risultato valido | `released` alla successiva operazione atomica | Nessun addebito | Parziali scartati | Anche se il server stava ancora lavorando: alla scrittura controlla scadenza ed epoca |
| Risultato completo non ancora confermato | Non si libera per scadenza né per rilascio volontario | Si ritenta la conferma | Conservato sette giorni dopo la conferma | Messaggio di conferma in corso, non di pagamento già riuscito |
| Pulizia delle scadute fallita | Restano `held` fino a un passaggio successivo del lock | Non spendibili dagli altri | — | Nessun addebito fantasma |
| Lettura o conferma della riserva altrui | Rifiuto | Nessuna modifica | Nessuno | Errore di autorizzazione |

La pulizia è pigra: avviene dentro un lock breve, alla successiva operazione dell’utente. Il lock non resta aperto per i 20 minuti. Se la pulizia fallisce, le righe `held` senza risultato restano non spendibili dagli altri flussi fino al passaggio successivo, che le rilascia se sono scadute.

**Requisito D16, fattibilità ancora da verificare.** Ogni blocco porta un identificativo di operazione e un’epoca della riserva. Rilascio e scadenza di una riserva ancora incompleta incrementano l’epoca. La funzione che riceve la risposta del modello accetta il blocco solo se, in quel momento, lo stato è `held`, `expires_at` è futuro, l’utente coincide e l’identificativo è quello corrente. Una richiesta vecchia, dopo il rilascio, non trova più quella condizione e non scala crediti. Se invece il risultato complessivo è già stato validato, la scadenza dei 20 minuti e il rilascio volontario non lo cancellano: si ritenta solo la conferma contabile, una volta.

Chiudere la pagina non rinnova e non libera. Se i blocchi terminano e la validazione avviene dentro il periodo ancora valido, l’addebito segue D6. Se i 20 minuti finiscono prima, la risposta che arriva dopo non conferma. Il costo del fornitore per il lavoro già fatto può esserci lo stesso: non è un addebito all’utente.

## 14. Quota gratuita e amministratori

### Quota gratuita

**FATTO VERIFICATO.** Per l’ospite è l’unico permesso: `daily_free_cap` in `global_settings` chiave `ai_limits_global`, default 10 nel codice se il valore manca. Il conteggio del giorno somma i modelli, non è separato per Flash e Pro né per funzione.

**FATTO VERIFICATO.** Per l’utente registrato lo stesso tetto è l’ultimo gradino, dopo abbonamento e portafoglio. Anche qui il conteggio del giorno non distingue il modello. `soft_daily_limit` è documentato in `AI_CONTEXT/08_ADMIN_GUIDE.md` e letto dal client quando l’errore è `RATE_LIMIT`, ma il corpo di `consume_ai_credits` esaminato non lo applica. Il client traduce `CREDITS_EXHAUSTED` in `RATE_LIMIT` (`aiEdgeErrors.ts`), quindi quel ramo può aprirsi anche quando il motivo è il saldo, non un tetto morbido.

**FATTO VERIFICATO.** Qualsiasi chiamata che arriva a `consume_ai_credits` può usare questo gradino: chat (`gemini-chat`), planner, roadbook, modifica, visione e gli altri task che passano da `gemini-task`. Non risulta nel codice una frase che la riservi all’onboarding.

Risposta alla domanda «se il Magic Planner non la usa, a cosa serve?»: oggi fa passare un numero limitato di chiamate AI al giorno quando non ci sono Crediti Pro di piano o di pacchetto, ed è l’unico accesso AI degli ospiti. Chat, roadbook, modifica, visione e gli altri task che arrivano a `consume_ai_credits` continuano a poterla usare.

**DECISIONE CONFERMATA (D15).** Chat, roadbook, modifica, visione e gli altri task che già passano da `consume_ai_credits` continuano a usare la quota com’è oggi. La quota e il suo valore non si modificano. Riservarla in futuro a un elenco di sole prove non è deciso e non fa parte di questa fase.

Il Magic Planner non la userà come pagamento. Perché gli altri flussi restino invariati, il suo ingresso nuovo non deve chiamare `consume_ai_credits`, e le altre funzioni devono continuare a chiamarlo. È un vincolo da coprire con un test di regressione su chat e roadbook, quando lo sviluppo sarà autorizzato.

### Amministratori

**FATTO VERIFICATO.** L’esenzione è in `consume_ai_credits`: ruolo `admin_all` o `admin_limited` sul profilo. Il consumo ritorna `source: admin`, incrementa il contatore di utilizzo e non scala `user_ai_credits`.

**PROPOSTA TECNICA.** La riserva del planner rilegge lo stesso ruolo sul server. `billable = false`. Validazione, chiave di idempotenza, rifiuto della riserva altrui e messaggi di errore restano. Un client non può dichiararsi amministratore. Un utente normale che presenta una riserva `billable = false` creata da lui non deve esistere: il flag nasce solo nella funzione, dopo la lettura del profilo.

## 15. Conservazione temporanea e salvataggio nel Diario

Tre oggetti distinti:

| Oggetto | Dove sta oggi | Dove sta nella proposta |
|---|---|---|
| Piano AI appena generato | Stato React della sessione planner | Risultato sulla riserva, per il recupero |
| Itinerario nel Diario | Memoria, poi `useDiaryDocumentSave` | Stesso percorso, dopo un gesto Salva |
| Traccia contabile | Consumo immediato, senza riserva | Riga `committed` anche dopo la cancellazione del testo |

Confronto:

| Conservazione | Ricaricamento | Altro dispositivo | Dopo sette giorni | Giudizio |
|---|---|---|---|---|
| Solo browser | Si perde se non è persistita in modo esplicito | Non segue l’utente | — | Non basta all’idempotenza |
| Diario creato in automatico | C’è un viaggio che l’utente non ha chiesto | Sì | Resta finché non lo cancella | Contrasta con la decisione di non salvare da soli |
| Testo sulla riserva, viaggio solo se l’utente salva | Recuperabile con la chiave | Sì, se l’utente è lo stesso | Il testo si toglie; l’addebito resta | Coerente con Diario e con la contabilità |

**PROPOSTA TECNICA.** La terza. Il pulsante del planner, a piano completo e conferma crediti riuscita, non inventa un salvataggio: porta le tappe nell’itinerario in memoria (l’effetto utile di «Conferma e Inizia il Viaggio») e il Salva vero resta quello del Diario. Il testo del pulsante va allineato a «Salva» nel Diario, senza una seconda funzione di persistenza. Dettaglio di etichetta da rivedere in implementazione, non deciso qui oltre al vincolo di riuso.

Accesso: la riga è leggibile solo dall’utente proprietario e dal ruolo di servizio, come il saldo. Un altro utente riceve rifiuto.

Cancellazione: allo scadere dei sette giorni si toglie il testo dell’itinerario. La riga contabile `committed` resta, senza il contenuto, così una chiave ripetuta non genera e non addebita di nuovo, e risponde che il recupero è scaduto. Se la cancellazione del testo fallisce, il testo resta fino al tentativo successivo; l’addebito non si duplica.

**DECISIONE CONFERMATA (D17).** Il testo resta sette giorni anche dopo un Salva del Diario riuscito. Il Salva continua a essere `useDiaryDocumentSave` e non crea un secondo archivio di viaggi. La copia sulla riserva serve al recupero e all’idempotenza: la stessa chiave, entro sette giorni, restituisce lo stesso piano e non genera e non addebita di nuovo. Allo scadere dei sette giorni si elimina il testo. Resta la registrazione che la generazione è stata confermata, senza il contenuto, così un secondo addebito non parte. Se la cancellazione del testo fallisce, il testo resta fino al tentativo successivo; l’addebito non si duplica.

Privacy e autorizzazioni. Il testo contiene luoghi e orari dell’utente. È un dato personale, non un log anonimo. Lo legge solo il proprietario della riserva e il ruolo di servizio. Un altro utente riceve rifiuto. Dopo il Salva nel Diario esistono due copie lecite per sette giorni: il viaggio nel Diario, finché l’utente non lo cancella, e il testo temporaneo, che ha una scadenza. Chiudere la pagina non cancella la copia server: al ritorno, entro sette giorni e con lo stesso account, la chiave recupera il piano. Da un altro dispositivo vale lo stesso account, non la cache del browser. Passati i sette giorni il recupero del testo fallisce e il Diario, se era stato salvato, resta l’unica copia.

## 16. UX e messaggi

Il modale esistente è `AiItineraryModal`: pannello scuro, titolo «Magic Planner AI», chiusura con `CloseButton`, su telefono a tutta altezza. I messaggi nuovi restano in quel contenitore, con gli stessi criteri già usati nel Diario per focus e chiusura (Escape disattivato quando un avviso interno è aperto).

Contenuto, in ordine, su schermo stretto:

1. Durata scelta e Crediti Pro richiesti.
2. Crediti Pro disponibili, cioè `pro_remaining` già al netto delle riserve. Si dice che il numero include piano e pacchetti. Non si somma il gratuito.
3. Se non bastano, il pulsante di avvio è disabilitato e il testo è: «Itinerario di N giorni. Servono X Crediti Pro. Il saldo non basta, quindi l’elaborazione non parte.»
4. Se bastano: «Itinerario di N giorni. Costo: X Crediti. L’itinerario viene elaborato settimana per settimana. Crediti Pro disponibili: Y. Dopo l’elaborazione: Y − X.»
5. Durante il lavoro, lo stato del blocco in corso (settimana 1 di K) senza chiamarlo «chiamata» e senza elencare tappe parziali. Prima della scadenza dei 20 minuti il modale chiede un rinnovo esplicito. Senza quel gesto la generazione non viene prolungata. Un pulsante distinto libera i crediti se l’itinerario non è ancora valido. Se il risultato è già valido, quel pulsante non libera i crediti: informa che la conferma dell’addebito va a termine.
6. A successo, solo dopo `committed`: il piano intero e il Salva del Diario.
7. Se il piano è valido ma la conferma crediti non è finita: testo di attesa o di nuovo tentativo, nessun segno di pagamento riuscito e nessun Salva che sembri aver già pagato.
8. A errore prima del completato: messaggio di errore e riprova. Nessuna timeline parziale.

Avviso di chiusura senza salvataggio, solo se il server ha già `committed` e il Diario non ha salvato questo piano:

«L’itinerario è pronto e i Crediti Pro di questa generazione sono stati usati. Chiudere non lo salva nel Diario. Puoi recuperarlo da questo account per sette giorni. Dopo, il costo resta e il testo no.»

Se la conferma crediti non è ancora riuscita, l’avviso non deve dire che i Crediti sono stati usati. Testo alternativo: «L’itinerario non è ancora confermato. Chiudere ora non salva nulla nel Diario. I Crediti Pro non risultano addebitati finché la conferma non è completata.»

Se il salvataggio del Diario è in corso, la chiusura aspetta l’esito o dice che il salvataggio è in corso, e non parla di dati persi.

Accessibilità da rispettare in implementazione, senza farla ora: titolo del dialogo, focus iniziale, ritorno del focus alla chiusura, etichette dei pulsanti, contrasto del testo di errore, area di tocco sufficiente, niente informazione affidata solo al colore, stato di caricamento annunciato.

## 17. Sicurezza, concorrenza e idempotenza

- Il lock è quello già usato dal consumo, esteso alle nuove funzioni di riserva, conferma, rinnovo e rilascio. Protegge la singola operazione. Non resta aperto per i 20 minuti della riserva.
- La chiave di idempotenza è legata all’utente. Due utenti non condividono una riga.
- Ogni blocco ha un identificativo di operazione. Rilascio e scadenza cambiano l’epoca. La conferma accetta solo l’identificativo corrente, lo stato ancora valido e `expires_at` futuro, salvo il caso del risultato già validato, che si conferma e non si libera.
- `gemini-task` accetta la riserva solo se l’utente della sessione è il proprietario e lo stato è `held`.
- Il numero di blocchi eseguiti non supera le unità riservate. I retry interni del fornitore restano dentro la stessa richiesta e non consumano un secondo blocco.
- La conferma è idempotente: la seconda volta legge `committed` e restituisce il risultato finché il testo c’è, oppure comunica che il testo è scaduto, senza scalare.
- Il rilascio su riga già `released` non modifica i saldi. Il rilascio su un risultato già valido è rifiutato.
- Il rinnovo è un aggiornamento atomico: riesce solo se la riga è ancora `held` e non è scaduta. Non parte da solo.
- L’amministratore è deciso dal profilo, non dal corpo della richiesta.
- Il webhook di acquisto non cambia. Il suo controllo `completed` senza lock resta un tema storico separato, non parte di questa modifica.

## 18. Matrice dei casi limite

I casi della sezione 13 sono il comportamento atteso. In più:

| Caso | Atteso |
|---|---|
| `daysCount` 0, negativo, `NaN`, infinito, non intero | Rifiuto prima di qualsiasi riserva. Oggi `<= 0` svuota la logistica; il massimo di dominio non c’è ancora. |
| 31 giorni | Rifiuto. |
| 7, 8, 14, 15, 21, 22, 28, 29, 30 | 1, 2, 2, 3, 3, 4, 4, 5, 5 Crediti. |
| Prompt oltre 25000 caratteri | Nessun consumo oggi; nel flusso nuovo, rilascio se non c’è risultato valido. |
| Doppio clic | Una riserva. |
| Apply del piano parziale | Non disponibile: la timeline non si mostra. |
| Rinnovo senza azione dell’utente | Non avviene. |
| Rilascio mentre la risposta AI è in volo | L’epoca cambia. La risposta vecchia non conferma. |
| Risultato già valido e richiesta di rilascio | Rilascio rifiutato. Conferma idempotente. |
| Pagina chiusa, 20 minuti superati, server ancora al lavoro | Nessuna conferma. Nessun parziale mostrato. |

## 19. Piano di test e criteri di accettazione

Nessuno di questi test è stato eseguito il 29 ottobre 2026. Sono criteri per la fase di sviluppo.

Eseguibili in locale, con database di test e senza Gemini a pagamento: calcolo crediti per le durate della sezione 18; rifiuto oltre 30; indici 0..n-1 senza la sottrazione del minimo sui blocchi dopo il primo; riserva, conferma ripetuta, rilascio ripetuto, riserva altrui, amministratore non scalato, saldo che esclude le unità `held`, roadbook che non le prende, conferma che non parte se la copertura è sparita, risultato allegato che non si libera per un errore di conferma.

Richiedono staging autorizzato: concorrenza reale di due sessioni; generazione 7 e 30 giorni con il modello; prompt sotto i 25000 caratteri con il testo di stile vero; recupero dopo chiusura rete; Salva del Diario sullo stesso itinerario; scadenza dei sette giorni.

Qualità: `npm run check` (tipi app, Biome, layer), test SQL di concorrenza sullo stile di `supabase/tests/concurrency/11_credit_holder.sql`, regressione chat e roadbook sul gratuito, ARIA e uso da telefono del modale. I test non eseguiti non si dichiarano superati.

## 20. Piano di implementazione futuro

Solo dopo approvazione esplicita, in quest’ordine:

1. Funzioni e tabella in una migrazione, con test di concorrenza locali. Il disegno deve includere epoca, identificativo di operazione, rinnovo esplicito e rilascio che non conferma una risposta tardiva. D16 è un requisito di prodotto; questa voce non è ancora dimostrata nel codice.
2. `gemini-task`: riserva del planner senza consumo immediato; le altre feature restano sul consumo attuale, quota gratuita compresa (D15).
3. Limite 30 in `resizeDailyLogistics`, form e generazione; blocchi; niente sottrazione del `dayIndex` minimo per i blocchi dopo il primo.
4. Modale, avviso di rinnovo, rilascio anticipato, Salva collegato a `useDiaryDocumentSave`. Il testo temporaneo resta sette giorni anche dopo il Salva (D17).
5. Generazione di laboratorio autorizzata.
6. `npm run check` e test mirati.

I video rewarded e un eventuale accesso senza Crediti Pro non sono in questo piano. D18 è aperta. La sezione 26 non autorizza quel lavoro.

File poi coinvolti, non ora: la migrazione nuova, `consume` e `get_current_ai_quota` nel loro file di migrazione successivo, `gemini-task`, `geminiGovernance`, `dailyLogistics.ts` e il suo test, `AiPlannerForm.tsx`, `useAiGeneration.ts`, `aiPlanner.ts`, `AiItineraryModal.tsx`, `AiPlannerTimeline.tsx`.

## 21. Migrazioni e rollback proposti

Non esiste un file di migrazione per questa proposta.

Ordine di rilascio: prima le funzioni che, con tabella vuota, si comportano come oggi; poi il client che crea riserve. Il consumo vecchio, finché la tabella è vuota, non cambia i flussi attuali.

Rollback: rilasciare ogni riga ancora `held` senza risultato; non toccare le `committed`; ripristinare il corpo precedente di `consume_ai_credits` e `get_current_ai_quota`; solo dopo, rimuovere la tabella se non restano riserve aperte. Ripristinare il consumo prima di aver rilasciato le `held` riaprirebbe quelle unità a una doppia spesa.

Le `committed` non si annullano con il rollback: sono addebiti già dovuti.

## 22. Rischi, alternative scartate e motivazioni

| Rischio | Motivo | Mitigazione proposta |
|---|---|---|
| Addebito doppio | Conferma e retry | Stato `committed` e chiave unica |
| Crediti bloccati | Worker morto o 20 minuti senza rinnovo esplicito | Scadenza e rilascio pigro. Il rinnovo automatico della revisione 1 non è più il requisito |
| Viaggio valido senza pagamento | Conferma fallita dopo la validazione | Risultato conservato, conferma ritentata, niente rilascio |
| Itinerario perso | Solo memoria del browser | Testo sulla riserva per sette giorni |
| Doppio viaggio nel Diario | Salvataggio nuovo | Si riusa `useDiaryDocumentSave` |
| Roadbook spende la riserva | Consumo ignaro | Il consumo sottrae le `held` |
| Costo fornitore su un fallimento | Il modello è già stato chiamato | L’utente non paga; il costo TouringDiary resta non misurato |
| DOC 10 obsoleto | Descrive un flusso diverso | Non usato come fonte del comportamento attuale |

Alternative scartate: riserva solo React; rimborso inesistente; riuso di `credit_transactions` come registro misto acquisti e planner.

## 23. Dipendenze e verifiche esterne

Query di sola lettura, da eseguire in una fase autorizzata, senza `consume_ai_credits` e senza scrivere:

1. Pacchetti attivi: `id`, `name`, `flash_credits`, `pro_credits`, `price_eur`, `is_active` da `extra_credit_packages`.
2. `model`, `cost_per_request`, `updated_at` da `ai_model_prices`.
3. Somme di `prompt_tokens`, `completion_tokens`, `total_tokens` da `ai_usage_logs` dove `feature_name` è `planner` e `model_name` è `gemini-2.0-pro`. Non usare `estimated_cost_eur` come costo, perché il codice lo scrive a 0.
4. Presenza o assenza della firma `consume_ai_credits(uuid, text, text)`, per chiudere lo scarto fra il verbale post-migrazione e lo script di drop.

Permessi: lettura di quelle tabelle e del catalogo funzioni. Non servono acquisti né chiamate AI.

Il listino contrattuale del fornitore, se non è `cost_per_request`, resta esterno al database.

## 24. Registro delle decisioni

| Id | Decisione | Stato | Data |
|---|---|---|---|
| D1 | Massimo 30 giorni, controllo anche fuori dal campo del form | Confermata, non implementata | 29 ottobre 2026 |
| D2 | Blocchi da al massimo 7 giorni, in sequenza | Confermata, non implementata | 29 ottobre 2026 |
| D3 | Crediti = `Math.ceil(daysCount / 7)` in unità Pro | Confermata, non implementata | 29 ottobre 2026 |
| D4 | Nessun parziale mostrato o applicato | Confermata, non implementata | 29 ottobre 2026 |
| D5 | Nessun addebito definitivo se non si completa | Confermata, non implementata | 29 ottobre 2026 |
| D6 | Addebito alla validazione, anche senza Salva nel Diario | Confermata, non implementata | 29 ottobre 2026 |
| D7 | Roadbook e modifica restano a consumo proprio e non usano unità riservate | Confermata, non implementata | 29 ottobre 2026 |
| D8 | Riserva prima, conferma alla fine, rilascio se si fallisce | Confermata come obiettivo; fattibilità solo con modifica al database | 29 ottobre 2026 |
| D9 | Quota gratuita esclusa dal pagamento del planner | Confermata, non implementata | 29 ottobre 2026 |
| D10 | Amministratori senza scalo del saldo | Confermata; il percorso tecnico è proposta | 29 ottobre 2026 |
| D11 | Salva del Diario = `useDiaryDocumentSave` | Confermata, non implementata | 29 ottobre 2026 |
| D12 | Avviso se si chiude il modale senza salvare | Confermata come obbligo; testi in sezione 16 | 29 ottobre 2026 |
| D13 | Recupero del testo per sette giorni | Confermata da D17, anche dopo il Salva del Diario. Nella revisione 1 i dettagli erano aperti | 29 ottobre 2026 |
| D14 | Tabella `ai_credit_reservations` e aggiornamento delle due RPC | Proposta, non approvata nei dettagli | 29 ottobre 2026 |
| D15 | La quota gratuita resta per le altre funzioni AI già servite da `consume_ai_credits`. Il Magic Planner non la usa. Non si cambia valore, né si limita a un elenco di prove | Confermata, non implementata. Nella revisione 1 era aperta | 29 ottobre 2026 |
| D16 | Riserva di 20 minuti. Rinnovo solo se l’utente lo chiede, un altro periodo di 20 minuti, senza tetto al numero di rinnovi e senza rinnovo automatico. Rilascio anticipato consentito. Lock solo sulle operazioni atomiche. Un risultato già valido non si libera | Confermata come requisito di prodotto. Soluzione tecnica ancora da verificare. Nella revisione 1 era aperta e proponeva un rinnovo automatico con tetto di 45 minuti | 29 ottobre 2026 |
| D17 | Il testo temporaneo resta sette giorni anche dopo il Salva del Diario. Poi si elimina il testo e resta la traccia anti-doppio addebito. Il Salva è quello del Diario | Confermata, non implementata. Nella revisione 1 era aperta | 29 ottobre 2026 |
| D18 | Accesso di ospiti e utenti senza Crediti Pro, ed eventuale premio con video | Aperta. Non è approvata l’esclusione. La sezione 26 non sceglie un rapporto video/crediti né una modalità. Revisione 3: analisi preliminare, da riprendere | 29 ottobre 2026 |
| D19 | Letture remote di listino, costi e token | Non autorizzate. Revisione 3: restano fuori anche da un eventuale seguito, finché non c’è un perimetro separato | 29 ottobre 2026 |
| D20 | Nessuno sviluppo prima di un’approvazione esplicita | Confermata | 29 ottobre 2026 |
| D21 | Analisi economica Gemini, pacchetti Pro e video rewarded | Iniziata e non conclusa. Le cifre della sezione 26 sono esempi ipotetici, non costi né ricavi di TouringDiary. Nessuna decisione sul rapporto video/crediti né sulla modalità. Sviluppo video, modifiche ai crediti e query remote non autorizzati. Da riprendere in una fase con perimetro proprio | 29 ottobre 2026 |

## 25. Condizioni per autorizzare lo sviluppo

Lo sviluppo non è autorizzato da questo file. Servono ancora, in modo esplicito:

1. Accettare la proposta D14, includendo il disegno di epoca e identificativo di operazione richiesto da D16, oppure indicarne un’altra che copra le stesse garanzie.
2. D15 e D17 sono chiuse come prodotto e non bloccano più l’avvio, ma non sono implementate.
3. D16 è chiusa come requisito e aperta come prova tecnica: lo sviluppo non parte finché il proprietario non accetta anche il comportamento della sezione 13 sulle risposte tardive.
4. D18 resta aperta. Non si escludono gli utenti senza Crediti Pro e non si implementano i video.
5. D19 può restare successiva: non blocca la correttezza dei crediti, blocca il giudizio economico e la convenienza dei video.

Fino a un’approvazione esplicita successiva non si creano migrazioni e non si modifica il comportamento del planner.

## 26. Costi Gemini, pacchetti e video rewarded

**Stato dalla revisione 3: preliminare, incompleta, da riprendere.** L’analisi è iniziata e non è conclusa. Non dimostra la sostenibilità del progetto. I costi reali di Gemini, i pacchetti Pro attivi e i ricavi pubblicitari non sono stati verificati integralmente. Non è stato deciso quanti video valgono un Credito Pro. Non è stata scelta la modalità di acquisizione, né l’accumulo anticipato né i video al momento della generazione. Non sono autorizzati lo sviluppo dei video, le modifiche al sistema dei crediti e le query al database remoto. Il tema si riprende in una fase successiva, con perimetro e verifiche definiti a parte. Le cifre sotto restano esempi ipotetici, non costi e non ricavi di TouringDiary.

Revisione 2, conservata. Non è un listino. La raccomandazione tecnica della sezione 26.5 non è una decisione adottata.

### 26.1 Dati verificati nel repository

| Voce | Fonte | Stato |
|---|---|---|
| Modello del planner | `generateItineraryPlan` invia `gemini-2.0-pro` | **FATTO VERIFICATO** |
| Chiamate oggi | Una per l’intero itinerario, non una per giorno | **FATTO VERIFICATO** |
| Chiamate previste | Una per blocco, quindi da 1 a 5 per un viaggio di 1–30 giorni | **DECISIONE CONFERMATA**, non implementata |
| Tetto del prompt | `gemini-task` rifiuta sopra 25.000 caratteri, prima del consumo | **FATTO VERIFICATO** |
| Retry del fornitore | Fino a 3 nello stesso HTTP | **FATTO VERIFICATO**. Non è scritto se il fornitore fattura ogni tentativo |
| `estimated_cost_eur` | Scritto 0 | **FATTO VERIFICATO**. Non significa che la chiamata sia gratuita |
| Token misurati | Colonne in `ai_usage_logs`, valori assenti dal repository | **NON VERIFICABILE IN QUESTA FASE** |
| Seme pacchetti, 23 aprile 2026 | `20260423111000_fase2_stripe_tables.sql`, `ON CONFLICT DO NOTHING` | Prezzo di quel file, non del catalogo attivo |
| 10 Pro a 3,00 € | stesso seme | 0,30 € nominali per Credito Pro, solo se quel pacchetto è quello venduto |
| 30 Pro a 7,00 € | stesso seme | circa 0,233 € nominali per Credito Pro, stesso limite |
| Flash 50 / 150 / 500 a 1 €, 2 € e 5 € | stesso seme | Non pagano il planner, che scala Pro |
| Scadenza acquisto | `assignCredits`, 365 giorni | **FATTO VERIFICATO** nel codice di accredito |
| Commissioni Stripe, IVA sui pacchetti | Non risultano nel flusso crediti | **NON VERIFICABILE IN QUESTA FASE** |
| Video rewarded, AdMob, eCPM | Nessuna occorrenza nel codice cercato | Assenti. Non c’è un ricavo pubblicitario di TouringDiary |
| Abbonamenti | `pricing_versions.ai_limits` include un numero di richieste Pro, non un prezzo per token. L’esempio 50 Pro in `AI_CONTEXT/08_ADMIN_GUIDE.md` è un esempio | Il prezzo vivo dell’abbonamento non è in questo audit |

Il prezzo nominale del seme non è il costo di Gemini e non è il ricavo netto.

### 26.2 Tariffe ufficiali consultate

Pagina [Gemini Developer API pricing](https://ai.google.dev/gemini-api/docs/pricing), consultata il 29 ottobre 2026. La pagina indica ultimo aggiornamento 2026-10-28 UTC. In quel testo non compare una riga di prezzo per `gemini-2.0-pro`, che è il nome usato dal codice.

Le note di rilascio ufficiali, [changelog Gemini API](https://ai.google.dev/gemini-api/docs/changelog), consultate lo stesso giorno, indicano lo spegnimento previsto il 9 dicembre 2025 dei modelli sperimentali `gemini-2.0-pro-exp` e `gemini-2.0-pro-exp-02-05`. Non è la stessa stringa del codice. Non è stato verificato se `gemini-2.0-pro` risponda ancora.

Sulla stessa pagina di prezzo compare `gemini-2.5-pro`, con più tabelle a pagamento. La prima tabella sotto quel modello, nel testo recuperato, indica per il livello a pagamento 1,25 USD per milione di token di input e 10 USD per milione di token di output, soglia 200.000 token di prompt, output che include i token di ragionamento, e tariffe più alte sopra quella soglia. Altre tabelle dello stesso modello mostrano cifre diverse. **Non sono la tariffa del Magic Planner.** Sono citate solo come riferimento esterno di un altro modello. Non si cambia il modello configurato.

### 26.3 Stima per durata

Regola confermata: dopo una durata valida, i Crediti Pro sono `Math.ceil(daysCount / 7)`. Con i blocchi, il numero di chiamate previste coincide con quel numero. Il costo non si ottiene moltiplicando il costo di un giorno per i giorni, perché il blocco condivide l’elenco dei POI, oggi tagliato a 80, e la logistica di una settimana.

Il numero di token non è nel repository. Lo schema della risposta non fissa quante tappe tornano. Per questo non c’è un costo minimo, centrale o prudenziale verificato.

Esempio ipotetico, non un costo di TouringDiary. Da sostituire quando esisteranno i token reali. Ipotesi, tutte non misurate:

- 4 caratteri per token;
- input per blocco: 8.000, 16.000 o 25.000 caratteri (l’ultimo è il tetto del codice);
- output per blocco: 4.000, 12.000 o 25.000 caratteri (l’ultimo non è un tetto del codice);
- tariffa di comodo: la prima tabella di `gemini-2.5-pro` citata sopra, non il modello del planner;
- un solo tentativo nel caso basso e centrale; il caso prudenziale moltiplica per 3 perché i retry esistono e non è noto se il fornitore li fatturi.

| Caso per blocco | Token input / output ipotizzati | USD illustrativi per blocco, un tentativo | Per 5 blocchi (29–30 giorni) |
|---|---|---:|---:|
| Basso | 2.000 / 1.000 | 0,0125 | 0,0625 |
| Centrale | 4.000 / 3.000 | 0,035 | 0,175 |
| Alto, un tentativo | 6.250 / 6.250 | 0,070 | 0,352 |
| Alto e 3 tentativi | stessi token, tre volte | 0,211 | 1,055 |

Queste cifre non sono un costo di TouringDiary. Sono in dollari, su un altro modello, con token inventati come ordine di grandezza. Un output reale più lungo, o una tariffa diversa di `gemini-2.0-pro`, le sposta. Il costo per giorno non è il costo del blocco diviso 7 in senso contabile: i primi giorni del blocco portano lo stesso prompt dei successivi.

| Giorni | Blocchi e Crediti Pro | Costo Gemini |
|---:|---:|---|
| 1 e 7 | 1 | Dato mancante. Nell’illustrazione, una volta la riga del blocco |
| 8 e 14 | 2 | Dato mancante. Due volte, se ogni blocco ripete il contesto |
| 15 e 21 | 3 | Dato mancante |
| 22 e 28 | 4 | Dato mancante |
| 29 e 30 | 5 | Dato mancante |

Roadbook e modifica restano chiamate in più, fuori da questa tabella.

### 26.4 Video rewarded

Nessun ricavo pubblicitario è nel progetto. L’eCPM è il ricavo per mille impressioni monetizzate, non una tariffa garantita per ogni video completato. Video completato, evento di ricompensa, impressione monetizzata e ricavo riconosciuto sono quattro cose diverse. Riempimento, paese, dispositivo e domanda degli inserzionisti non sono noti.

Formula, con `C` costo Gemini sconosciuto di un Credito Pro (un blocco) e `eCPM` in USD per mille impressioni monetizzate:

`ricavo_per_impressione = eCPM / 1000`

`video_monetizzati_per_pareggiare_un_credito = C / ricavo_per_impressione = C * 1000 / eCPM`

Se solo una frazione `f` dei video completati è monetizzata, i video completati da chiedere all’utente sono quel numero diviso `f`.

Esempio numerico, non una misura. Si usa il caso centrale dell’illustrazione, `C = 0,035` USD, e tre eCPM rotondi scelti solo per far girare la formula: 5, 10 e 20 USD. Non sono eCPM di TouringDiary.

| eCPM di esempio | Ricavo per impressione monetizzata | Video per pareggiare 0,035 USD | Video per pareggiare 0,211 USD |
|---:|---:|---:|---:|
| 5 | 0,005 | 7 | 42,2 |
| 10 | 0,010 | 3,5 | 21,1 |
| 20 | 0,020 | 1,75 | 10,6 |

Rapporti chiesti, sempre sull’illustrazione centrale e con `f = 1`, che è ottimistico:

| Video completati e monetizzati per 1 Credito Pro | Ricavo a eCPM 5 | Ricavo a eCPM 20 | Confronto con 0,035 USD |
|---:|---:|---:|---|
| 1 | 0,005 | 0,020 | Sotto, in entrambi gli esempi |
| 2 | 0,010 | 0,040 | Sotto a 5; sopra a 20, solo sull’illustrazione centrale e senza altri costi |
| 3 | 0,015 | 0,060 | Stessa lettura |
| 5 | 0,025 | 0,100 | A eCPM 5 resta sotto 0,035; a eCPM 20 copre l’illustrazione centrale e non il caso a 3 tentativi |

Per 7, 14, 21, 28 e 30 giorni i Crediti sono 1, 2, 3, 4 e 5. Il ricavo pubblicitario dell’itinerario, se ogni credito richiede lo stesso numero di video, è il ricavo di un credito moltiplicato per quei numeri. Il costo Gemini dell’itinerario è il costo di un blocco moltiplicato per gli stessi numeri, finché ogni blocco ha un prompt simile. La differenza non è un margine: hosting, commissioni, assistenza e sviluppo non hanno importi in questo repository, quindi la quota che resterebbe per coprirli non si calcola. Lo scenario è in perdita quando il ricavo monetizzato è inferiore a `C`, prima ancora di quegli altri costi. È sopra il solo costo Gemini illustrato quando il ricavo supera `C`. Nessuna delle due frasi è una conclusione sul prodotto.

### 26.5 Due modalità, nessuna scelta di prodotto

**A. Crediti accumulati prima.** L’utente guarda i video, il server accredita Crediti Pro, il planner li riserva come gli altri. Il browser non può accreditarsi da solo: serve un callback della rete pubblicitaria, verificato sul server, con chiave di idempotenza, altrimenti lo stesso video paga due volte. Il codice non ha questo callback. La fonte `promo` esiste nell’enum, ma non risulta un flusso video che la usi. Scadenza e tetto di accumulo non sono decisi. Il rischio economico è assegnare crediti prima di sapere se l’impressione sarà pagata.

**B. Video al momento della generazione.** L’utente guarda i video di quel viaggio e poi parte la riserva. Meno crediti lasciati nel saldo, più attrito su un viaggio da 5 crediti. Se un video non è disponibile, la generazione non parte. Se l’utente abbandona a metà sequenza, va deciso se i video già visti diventano crediti oppure no. Se la generazione fallisce dopo i video, D5 vieta l’addebito del planner: o i video sono persi per l’utente, oppure diventano crediti nel saldo. La seconda strada è la modalità A.

**Raccomandazione tecnica, non economica.** La più semplice da mantenere, se i video si faranno, è la A: un solo accredito verificato sul server dentro il portafoglio già esistente, e il planner che riserva quei Crediti Pro come gli altri. La B, appena si rispetta il fallimento senza far perdere i video già visti, riapre la A. La convenienza economica resta aperta: dipende da `C`, dall’eCPM reale e dalla frazione monetizzata, che qui non ci sono.

Protezione comune, non implementata: nessuna ricompensa decisa dal browser; una ricompensa, una volta; il premio è Pro e non Flash, se il prodotto confermerà che serve al planner.

### 26.6 Tabella di sintesi

Esempi ipotetici della revisione 2. Non sono costi né ricavi verificati.

| Domanda | Risposta in questa revisione |
|---|---|
| Costo Gemini per Credito Pro | Non verificato. Illustrazione centrale 0,035 USD su un altro modello e token ipotetici |
| Costo Gemini per 7–30 giorni | Non verificato. Da 1 a 5 volte il costo del blocco, se i blocchi si somigliano |
| Valore nominale del credito | Solo il seme: 0,30 € nel pacchetto da 10 Pro, circa 0,23 € in quello da 30. Catalogo attivo non letto |
| Ricavo per video | Non noto. Formula `eCPM / 1000` per impressione monetizzata |
| Video per pareggiare un credito | `C * 1000 / eCPM`, diviso la frazione monetizzata. Con i numeri di esempio, da 1,75 a 42,2 |
| Rischio economico | Pagare Gemini su un modello senza tariffa verificata; regalare crediti prima dell’incasso; confondere il seme dei pacchetti con il costo |
| Complessità | A riusa il portafoglio e la riserva. B è più corta solo finché il fallimento non deve conservare i video |
| Scelta tecnica più semplice | A, se si deciderà di fare i video. Non è una decisione economica e non è autorizzata |

Dato minimo per una decisione economica: token reali di `planner` / `gemini-2.0-pro` (prompt, completamento, totale, per chiamata); tariffa contrattuale di quel nome modello, input e output; pacchetti Pro attivi con prezzo e quantità; un eCPM e un fill rate della rete che si intende usare, dopo un periodo di prova, non prima. Le query di sola lettura già elencate in sezione 23 coprono i primi tre punti interni. La tariffa e l’eCPM sono esterni. Nessuna di queste letture è stata eseguita ora.

