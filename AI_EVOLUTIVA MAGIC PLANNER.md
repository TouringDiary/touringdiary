# Evolutiva Magic Planner AI

**Data creazione:** 2026-11-05  
**Nome file (unico):** `AI_EVOLUTIVA MAGIC PLANNER.md`  
*(Il vecchio nome `EVOLUTIVA MAGIC PLANNER AI.md` è dismesso — non ripristinarlo.)*  
**Origine:** material rinviato da `AI_MAGIC_PLANNER_EVOLUTION_PLAN.md` (rev. 1–7) e audit storici  
**SoT fase attuale:** `AI_MAGIC_PLANNER_EVOLUTION_PLAN.md` (rev. 11+)  
**Recap:** `AI_RESIDUAL_DEVELOPMENT_RECAP_2026-11-03.md`

---

> **Questo documento contiene esclusivamente idee, decisioni progettuali, proposte e funzionalità rinviate a una futura evoluzione del Magic Planner AI.**
>
> - **Non** fa parte dello sviluppo attuale e **non** autorizza implementazione.  
> - Recuperabile **solo** su richiesta esplicita del proprietario.  
> - In ripresa: rivalutare conferma / modifica / abbandono.  
> - Vecchie decisioni ≠ approvazioni automatiche future.

---

## 0. Contesto del rinvio

Fase 1 (SoT): **1 città / 1–7 giorni**, 1 credito flat create/modify, hold singolo, wizard 5 step, AI gratuita cumulativa.  
Questo file conserva la complessità **oltre** quel perimetro, con dettaglio tecnico utile a non rifare analisi da zero.

---

## 1. Evoluzione multi-città

### 1.1 Ambito

- Itinerari **2 o 3 città**
- Trasferimenti tra città
- Città di partenza / arrivo
- Riorganizzazione multi-città
- Eventuale **riordino e sostituzione** città (storico: città già iniziate non spostabili; sviluppo differito)

### 1.2 Vincoli e regole storiche utili

- Indici giorno **assoluti** (no rinormalizzazione per blocco).
- Transfer default = città di **arrivo**; override indipendente → **partenza**.
- Crediti storici multi-città = **somma** ambiti per città (vedi §2) — **non** vigente in fase 1.
- Orchestrazione: blocchi ≤7 **per città**; stato per-blocco in metadata viaggio.

### 1.3 Struttura tecnica AS-IS al rinvio (utile per evoluzione)

| Pezzo | Evidenza al rinvio |
|---|---|
| Sessione | `AiPlannerContext` — **mono** `destination` + `destinationCityId` |
| UI | Una destinazione (`PlannerDestinationField`); non lista multi-città |
| Generazione | `useAiGeneration` → match manifesto su una città |
| Indici | `dayIndex` assoluti già usati in logistica/`DailyLogistics` |

Per multi-città servirà estendere sessione (lista città ordinate, transfer days) **senza** perdere indici assoluti e validazione distanze infra-città.

### 1.4 Motivazione del rinvio

Contenere tempi generazione e complessità validazione/crediti nella prima release.

---

## 2. Itinerari superiori a 7 giorni

### 2.1 Ambito

- Durata massima storica discussa fino a **30** giorni totali
- Generazione a **blocchi ≤ 7 giorni**
- Ricalcolo **parziale** di giorni già esistenti
- Orchestrazione multi-blocco con ripresa

### 2.2 Conteggio crediti storico (**NON vigente** in fase 1)

| Concetto | Regola storica |
|---|---|
| Unità | `crediti = ceil(giorni_ambito / 7)` per ambito elaborato |
| Ambito | Giorni che l’AI deve **rileggere e riorganizzare** (non necessariamente tutto il viaggio) |
| Esempio | Napoli 10 giorni, ricalcolo solo 3–5 → `ceil(3/7)=1` |
| Multi-città | Somma ambiti |
| Hold | Una prenotazione per **blocco** del ciclo |

Fase attuale: **1 credito flat** indipendente dai giorni (1–7). Questa sezione è solo archivio.

### 2.3 UI storica correlata

In Form esistevano preset 1–7 **e** box **GIORNI** +/- con `MAX_TRIP_DAYS = 30`. In fase 1 il box va eliminato e max=7 (SoT). L’estensione >7 resta evolutiva.

### 2.4 Metadata / stati blocco (storico)

Proposta tipica: `viaggi.metadata.magicPlanner` con `activeCycleId`, `generationEpoch`, per-blocco `aiStatus` (`pending|held|running|committed|failed|force_charged`).  
**Niente** `tripComplete` generale (SUPERATA anche in evolutiva come concetto da evitare).

---

## 3. Generazione AI multi-chiamata / timeout lunghi

### 3.1 Contesto infrastrutturale

- Requisito storico: fino a **~10 minuti per blocco logico**.
- Free Plan Edge: wall-clock **≤150s** (Billing PO). Paid ≤400s ancora << 600s.
- Client AS-IS al rinvio: timeout ~180s; AbortSignal non sempre propagato fino a structured generate.

### 3.2 Alternative analizzate (**PROPOSTA storica — non approvata**)

| Opzione | Architettura | Pro | Contro | Crediti / tardivi |
|---|---|---|---|---|
| **A. Multi-chiamata sync client** | Un blocco logico = N invoke Edge ≤~120s; contesto accumulato; checkpoint tra step; UI aperta | Compatibile Free; user-driven; no worker | Qualità/coerenza tra chunk; orchestrazione complessa | Hold sul blocco logico; commit a fine blocco; epoch invalida tardivi |
| **B. Backend HTTP lungo** | Server proprio (non Express-job) timeout alto | Timeout più lunghi | Hosting, secret Gemini, auth, costi, ops | Stesso modello hold/apply |
| **C. Edge self-host / infra alt.** | Deno Deploy / Cloudflare / ecc. | Controllo limiti | Migrazione edge, dual-stack | Idem |

**Raccomandazione storica:** A come percorso primario sul Free Plan. **Non** considerarla approvata.  
Misura reale 2gg/1 città era prerequisito prima di fissare soglie — in fase 1 la misura resta informativa e **non** sblocca chunking senza nuova decisione.

### 3.3 Elementi correlati

- Checkpoint / contesto accumulato / budget prompt ≤25 000 char
- Gestione risposte tardive multi-epoch
- **Vietati** salvo nuova decisione: Express worker, job background, notifiche di generazione, Cron **per generare**

### 3.4 Comportamento fase 1 (riferimento SoT, non evolutiva)

Timeout → fallimento + restituzione credito + Diario non parziale. Chunking **non** in scope.

---

## 4. Selezione POI — interesse + rating

### 4.1 Decisione futura esplicita

**L’AI dovrà utilizzare sia l’interesse turistico sia il rating** per selezione/ordinamento.

Fase attuale: solo **HIGH → MEDIUM → LOW**; rating non primario (solo tag opzionale).

### 4.2 Materiale tecnico da conservare

- Valori `tourism_interest`: `high` \| `medium` \| `low`
- Shortlist progressiva: HIGH+MEDIUM prima; LOW solo se insufficienti (`selectPoisByTourismInterest` già in fase 1 per solo interesse)
- Ranking combinato interesse + rating (da progettare in ripresa)
- Validazione distanze tappa→tappa (già in fase 1; soglie/geo avanzate possono tornare qui)
- Contesto snello multi-blocco con budget sezioni

### 4.3 AS-IS al rinvio (qualità)

- Shortlist senza sort rating
- Orari: allora prompt-only (in fase 1 ora gerarchia P1–P3 in SoT — non duplicare qui come requisito evolutivo)

---

## 5. Gestione crediti / hold evoluta

### 5.1 Oltre il hold singolo di fase 1

- Più blocchi AI → **più crediti prenotati** contemporaneamente
- Riassegnazione/adeguamento holds se cambiano città/giorni
- Cicli: `cycle_id`, `block_key` (includere `diary_id`), stati per-blocco
- Liberazione dei soli blocchi **non avviati** dopo force-unlock di un blocco running
- Settle lazy + eventuale Cron **solo contabile** (mai AI) — in fase 1 lazy settle senza Cron nuovo è già SoT per hold **singolo**

### 5.2 Schema hold storico (riferimento)

Campi tipici discussi: `units`, `model_type`, `credit_source` (`subscription`\|`extra`\|`bonus`), `credit_record_id`, `status`, `cycle_id`, `block_key`, `generation_epoch`, `city_id`, `day_from`, `day_to`, `held_at`, `expires_at`.  
UNIQUE consigliato storicamente: `(diary_id, cycle_id, block_key)` o `block_key` globale che include diary+cycle.

Fase 1 semplifica a **una** prenotazione per richiesta (vedi SoT).

### 5.3 Conteggio storico vs fase 1

Non confondere `ceil(ambito/7)` multi-hold con il modello flat 1+1 della fase attuale.

---

## 6. UX evolutiva e accordion (**SUPERATA**)

### 6.1 Accordion cinque sezioni — **SUPERATA** (nota storica dettagliata)

Proposta precedente: cinque sezioni exclusive in un’unica schermata (`AiPlannerForm`), una sola aperta, footer fisso GENERA / crediti / Premium; titoli DOVE / PERIODO / LOGISTICA / STILE / NOTE; a11y `aria-expanded`.

**Sostituita** dal **wizard a 5 step** (fase attuale, SoT) sul pattern condivisione Diario.  
**Non** ripristinare l’accordion come evolutiva approvata. Si conserva solo il ragionamento (shell flex, footer fuori scroll, a11y) se un giorno si ripensasse una vista “tutto in pagina”.

### 6.2 Altri elementi UX rinviate

- Visualizzazione avanzamento multi-blocco
- Hydrator ripresa generazioni multi-step
- Liste città / transfer / riordino UI

---

## 7. Decisioni / proposte storiche SUPERATE

| Tema | Nota |
|---|---|
| Background Express / job 60 min / notifiche | SUPERATA |
| Hold 10 min + heartbeat generazione | SUPERATA |
| Testo temporaneo 7 gg al posto del Diario | SUPERATA |
| `tripComplete` come concetto Planner | SUPERATA / non introdurre |
| Heartbeat lock 15 min | SUPERATA → force-unlock (vigente fase 1 semplificato) |
| Compensare ricalcoli con crediti già spesi | SUPERATA |
| Video rewarded D18/D21 nel Planner | Fuori Planner |
| Migrazione massiva `ai_item_*` | Non pianificata (owner cancella test; nuove tappe UUID) |

### Non appartiene a questo file (fase attuale — SoT)

Hold singolo + libera; PRENOTATI; lucchetti; lock Diario; apply+note; **wizard 5 step**; Flash/Pro; 1 città/7gg; timeout semplice; AI gratuita cumulativa; Matrice; riga GRATIS; consumo per scadenza; Guest off; no AI infinita admin; orari P1–P3.

---

## 8. Prerequisiti e alternative (se ripresa)

1. Misure reali generazione su ambiti >7 / multi-città  
2. Decisione esplicita chunking A/B/C e soglie  
3. Revisione regole crediti (flat vs ambito/7)  
4. Capacità Edge / piano Billing  
5. UX multi-città (estensione sessione oltre mono-destination)  
6. Rivalutazione rating + interesse  
7. Eventuale Cron **solo** settle multi-hold — mai generazione  

**Nessuna** autorizzazione da questo file.
