# 🛡️ DOC 08: ADMIN CONTROL CENTER GUIDE (v2.0 — CERTIFIED)

Questa guida operativa definisce le procedure amministrative per la gestione di TouringDiary. È destinata esclusivamente agli utenti con ruolo `admin_all` o `admin_limited`.

---

## 1. ARCHITETTURA PANNELLO ADMIN

Il sistema di controllo amministrativo è centralizzato in `AdminDashboard.tsx` ed è strutturato come un hub modulare con caricamento asincrono (`React.lazy`).

### Struttura Principale:
*   **Sidebar Navigation**: Gestita in `AdminSidebar.tsx`. Permette il passaggio rapido tra le viste (Cities, Users, Sponsors, AI Economics, etc.).
*   **Main Hub**: `AdminDashboard.tsx` coordina le sezioni tramite lo stato `view`.
*   **Modulo AI Economics**: Centralizzato in `AdminControlCenterAI.tsx` (Torre di controllo).

---

## 2. GESTIONE AI & ECONOMICS (CERTIFICATO)

### Calcolo MRR vs Costi AI
Il sistema calcola la sostenibilità in tempo reale tramite la RPC `get_ai_economics_stats_v4` (verificata in `aiAdminService.ts:379`).
*   **Ricavi (MRR)**: Somma dei `price_paid` dalle `subscriptions` attive.
*   **Costi AI**: Aggregazione dei log in `ai_global_usage` moltiplicati per i costi definiti in `ai_model_prices`.

### Aggregazione Consumi (Single Source of Truth)
A differenza del saldo "statico", il calcolo del limite residuo per l'utente è **dinamico** ed eseguito in `subscriptionService.ts:getUserModelLimits`:
1.  Recupera la `pricing_version` collegata alla `subscription`.
2.  Aggrega i log di `ai_global_usage` dalla data di inizio periodo (`current_period_start`).
3.  Restituisce i crediti `flash` e `pro` effettivamente rimanenti.

### Struttura JSON `ai_limits`
Definita in `pricing_versions.ai_limits`:
```json
{
  "models": {
    "flash": 500,
    "pro": 50
  },
  "soft_daily_limit": 100,
  "burst_allowed": true
}
```

---

## 3. PIPELINE STRIPE & EXTRA CREDITS (CERTIFICATO)

### Flusso Transazionale:
1.  **Pending**: `purchase-extra-credits` (Edge Function) crea la sessione Stripe e inserisce il record in `credit_transactions` (`status: pending`).
2.  **Webhook Success**: `stripe-webhook` riceve `checkout.session.completed`.
3.  **Certificazione**: Il webhook verifica che la transazione non sia già stata processata (`if (tx.status === 'completed') return`).
4.  **Accredito**: Inserimento in `user_ai_credits` con scadenza 365 giorni e link alla transazione originale.

---

## 4. STAGING & IMPORT POI PIPELINE (CERTIFICATO)

Il processo di importazione è diviso in fasi atomiche per garantire la qualità dei dati territoriali.

1.  **Ingestione**: `importService.ts` interroga Overpass API e salva i dati grezzi in `pois_staging` (`status: new`).
2.  **AI Rating**: `stagingService.ts:updateStagingAiRatings` assegna un rating (high, medium, low) basato sui metadati OSM.
3.  **Deduplica Smart**: `deduplicateStagingData` utilizza coordinate (distanza < 20m) e similarità stringa (Levenshtein > 80%) per pulire i duplicati.
4.  **Promozione (Live)**: `promoteToLive` esegue l'arricchimento finale tramite Gemini AI e sposta il POI nella tabella `pois` con stato `draft`.

---

## 5. TROUBLESHOOTING AVANZATO (CERTIFICATO)

| Problema | Verifica Tecnica | Risoluzione |
| :--- | :--- | :--- |
| **Credito Duplicato** | Stato transazione in `credit_transactions` è già `completed`. | Nessuna azione. Il webhook di TouringDiary è idempotente (Riga 55 `stripe-webhook`). |
| **Credito Scaduto** | Campo `expires_at` in `user_ai_credits` è passato (fonte diversa da `referral`). | La RPC `consume_ai_credits` (firma a quattro argomenti) include i crediti `referral` con `expires_at IS NULL` e filtra le altre fonti scadute. Non è necessario intervento manuale. |
| **RPC Consume Fallita** | Motivi tipici nel corpo vigente: `CREDITS_EXHAUSTED`, `FORBIDDEN`, `INVALID_MODEL_TYPE`, `EMERGENCY_STOP`, `AI_DISABLED`, `GUEST_ID_REQUIRED`. | Verificare saldo `user_ai_credits`, piano/abbonamento, flag `ai_enabled` / `ai_emergency_stop`, e che il client/edge invii `p_guest_id` (anche `null`) sulla firma a quattro argomenti. Il client può mappare `CREDITS_EXHAUSTED` in `RATE_LIMIT`. Le stringhe storiche `DAILY_LIMIT_EXCEEDED` / `INSUFFICIENT_FUNDS` **non** compaiono nel corpo SQL vigente. |
| **Webhook Signature Error** | Log Edge Function: "Missing stripe signature". | Verificare che `STRIPE_WEBHOOK_SECRET` sia correttamente impostato nei segreti Supabase. |
| **Subscription Orfana** | `subscriptions.pricing_version_id` è NULL. | Fallback manuale: Collegare l'utente a una versione valida tramite `activatePricingVersion`. |
| **Sponsor Inattivo** | Mancanza del record in `sponsors` nonostante pagamento. | Usare il flusso di attivazione vigente (`sponsorActivationService` / RPC post–DL-017). Non rieseguire `activate_sponsor_with_resource` come procedura ordinaria: è legacy rispetto al gateway attuale. |
| **Duplicati in Staging** | Presenza di più POI con stesso `osm_id`. | Avviare `deduplicateStagingData` dal pannello `ImportDashboard.tsx`. |
| **Mismatch Limiti AI** | Differenza tra saldo UI e saldo reale. | `subscriptionService` aggrega i log reali. Se c'è discrepanza, verificare eventuali log orfani in `ai_global_usage`. |

---

## 6. IMPOSTAZIONI GLOBALI — TAB WORKSPACE (Fase 10)

In **Admin Panel → Impostazioni Globali → Workspace** (`SettingsPage.tsx`, `WorkspaceEngineSettingsPanel.tsx`):

*   **Motore collaborazione**: abilitazione globale, presenza live, Shared Resource Kind abilitati, categorie notifiche collaborative (default piattaforma).
*   **Lock live**: timeout e heartbeat (`collaboration_live_config`).
*   **Storage**: limiti allegati (`storage_limits`) — unica fonte per quote workspace/account/file.

Tutte le chiavi persistono in `global_settings` e sono lette via `ConfigContext` / `settingsService.ts`. **Non** esiste un servizio config dedicato per storage o engine.

Governance globale del motore collaborativo; **non** sostituisce ACL per risorsa (owner/collaborator per singola entità).

Dettaglio architetturale: `28_COLLABORATION_WORKSPACE_SYSTEM.md`.

---

## 7. UTENTI & RUOLI (riferimento PO — 2026-07-14)

**Percorso UI:** Admin Panel → **Utenti & Ruoli**

**SSOT ruoli piattaforma:** `profiles.role` (`UserRole` in `src/types/users.ts`). I permessi della matrice, dal requisito C, stanno in `role_permission_defaults` e `user_permission_overrides` (`supabase/migrations/20261017120000_role_permissions_and_overrides.sql`, non ancora applicata). `ADM-USR-VIEW`, `ADM-USR-FULL`, `ADM-CNT-MOD` e `ADM-LYT-EDIT` valgono solo per `admin_all` e `admin_limited`: un override non li accende su `user` o `business`. Li scrive solo `admin_all`, e solo su un ruolo amministrativo. `ROLE_PERMISSIONS` in `userService.ts` non è più la copia salvata dal pannello.

| Ruolo | Uso |
|-------|-----|
| `user` | Utente registrato |
| `business` | Partner / Sponsor attivo (Silver e Gold) — assegnato **dal sistema** all'attivazione Sponsor |
| `admin_limited` | Admin delegato |
| `admin_all` | Super admin |

**Regole PO:**

- L'utente **non sceglie** il proprio ruolo.
- **Operazioni irreversibili** (terminazione contratto Sponsor, eliminazione bulk, modifica privilegi) → **solo `admin_all`** (`02_GOVERNANCE.md` §11; DOC 29 DL-034).
- Dominio Sponsor: matrice dettagliata in `29_SPONSOR_SECURITY_MASTERPLAN.md` § *Matrice permessi target*.

---

> [!IMPORTANT]
> L'amministratore deve monitorare periodicamente la `Ai Economics Dashboard` (Modulo `ai_economics`) per verificare che i costi di Google Vertex AI non superino l'MRR generato dalle sottoscrizioni.
