# 📊 MASTER 03: DATABASE SCHEMA

## DESCRIZIONE SEMPLICE
Il database di TouringDiary è progettato per gestire relazioni complesse tra entità territoriali, economia AI e sistemi business. Utilizza ampiamente campi JSON per la flessibilità dei dati e RPC per la logica di business atomica.

---

## MODELLO PRIMARY KEY (DUAL-FAMILY)

Registrazione architetturale 2026-07-16 — SSOT: `AI_CONTEXT/33_ID_MODEL_DUAL_FAMILY.md`.

| Famiglia | Ambito tipico | Tipo PK | Generazione tipica |
|----------|---------------|---------|-------------------|
| **Territoriale** | `cities`, `pois`, `shops`, `shop_products` | **text** | App / registry / pipeline; spesso **senza** DEFAULT DB |
| **Piattaforma** | `profiles`, `sponsors`, `sponsor_requests`, subscriptions, guide/operator, collab, packing | **uuid** | DEFAULT `gen_random_uuid()` e/o client `randomUUID` |

**Non** è approvata una unificazione forzata degli ID. Eventuale futura «ID Governance» = solo regole/governance (non cambio modello), e solo dopo nuova ricognizione formale.

---

## TABELLE PRINCIPALI

### Core Territorial
*   **`cities`**: Dati anagrafici, coordinate, rating e campi JSON `patron_details` e `ratings`.
*   **`pois`**: Punti di interesse con metadati AI, campi JSON `opening_hours` e `affiliate`.
*   **`city_people`**: Personaggi famosi (date strutturate, `lifespan_display`; **no** `role`).
*   **`famous_person_master_categories` / `famous_person_specific_categories`**: SoT tassonomia globale Master→Specific (soft-delete `is_active`+`deleted_at`).
*   **`city_person_category_links`**: N:M personaggio ↔ Specific.
*   **`city_events`**: Calendario eventi con campo JSON `metadata`.
*   **`city_services`**: Servizi di pubblica utilità e servizi essenziali.
*   **`city_guides`**: Guide turistiche professionali con campo JSON `reviews`.
*   **`city_tour_operators`**: Operatori turistici (spesso mappati come `city_services`).

### Business & Economics
*   **`sponsors`**: Contratti attivi, tier, scadenze e campo JSON `partner_logs`. Il Gold (`plans.type = REGIONAL_ACTIVITY`) ha la relazione territoriale in `region_id` (migrazione `20261101194500`, **applicata** sul remoto; FK `regions(id)` ON DELETE RESTRICT; indice parziale su `region_id IS NOT NULL`). I piani locali restano su `city_id`.
*   **`shops`**: Marketplace (Botteghe) con rating, likes e campo JSON `reviews`.
*   **`shop_products`**: Catalogo prodotti delle botteghe.
*   **`subscriptions`**: Abbonamenti utenti collegati a `pricing_versions`.
*   **`pricing_versions`**: Configurazioni storiche di prezzi e limiti AI (`ai_limits` JSON).
*   **`user_ai_credits`**: Saldo crediti extra (top-up) per ogni utente.
*   **`credit_transactions`**: Storico acquisti e utilizzi crediti AI.
*   **`ai_global_usage`**: Statistiche aggregate di utilizzo modelli per scopi di analytics.

### User & Community
*   **`profiles`**: Dati utente, XP, badge, ruolo e contatori AI giornalieri.
*   **`reviews`**: Recensioni certificate (POI/Itinerari) con status di moderazione.
*   **`photo_submissions`**: Media inviati dalla community, approvati tramite dashboard admin.
*   **`notifications`**: Messaggi di sistema e notifiche utente persistenti.
*   **`xp_actions`**: Catalogo azioni che assegnano XP.
*   **`rewards_catalog`**: Premi riscattabili tramite XP.
*   **`community_posts`**: Post social e domande della community (`replies` jsonb = legacy; non scritto dal nuovo path Q&A).
*   **`community_replies`**: SoT delle risposte Q&A Local (nesting via `parent_reply_id`; insert solo via RPC `add_community_reply`).
*   Follow discussione Q&A: `user_interactions` con `target_type='community_post'` + `interaction_type='follow'` (auto-follow owner su INSERT post; fan-out notifiche server-side).

### Collaboration & Workspace (v1 — Fase 10)
*   **`shared_resources` / `shared_resource_members` / `resource_invites`**: ACL condivisione risorsa singola (Diario, Valigia, Template).
*   **`workspaces`** (+ `workspace_members`, `workspace_resources`, permessi, inviti): composizione multi-risorsa.
*   **`user_friend_requests` / `user_friends`**: amicizie (enum `friend_request_status`).
*   **`user_blocks`**: blocco utenti (indipendente dalle amicizie).
*   **`collaboration_domain_events`**: motore eventi dominio (feed attività, estendibile).
*   **`workspace_attachments`**: metadati allegati; file in bucket Storage privato `workspace-attachments`.
*   **`profiles.collaboration_notification_preferences`**: preferenze notifiche collaborative (jsonb).

### System Configuration
*   **`system_messages`**: Template per onboarding e messaggi mascot (campo JSON `ui_config`).
*   **`global_settings`**: Configurazioni dinamiche della piattaforma (campo JSON `value`). Chiavi collaborazione Fase 10: `workspace_engine_config`, `storage_limits`, `collaboration_live_config`.
*   **`analytics_events`**: Registro eventi per BI e tracciamento errori.

---

## RELAZIONI CHIAVE
*   **`cities` ↔ `pois`**: Relazione 1:N basata su `city_id`.
*   **`pois` ↔ `sponsors`**: Foreign key `sponsors.poi_id` → `pois.id` (collega uno sponsor a un POI).
*   **`profiles` ↔ `subscriptions`**: Foreign key `subscriptions.user_id` → `profiles.id` (relazione parent/child per abbonamenti e limiti).
*   **`pricing_versions` ↔ `subscriptions`**: Foreign key `subscriptions.pricing_version_id` → `pricing_versions.id` (collega la subscription alla pricing version associata).

## RPC (Remote Procedure Calls)
*   **`consume_ai_credits`**: Logica atomica per scalare crediti e verificare limiti.
*   **`log_ai_usage_tokens`**: Registrazione asincrona del consumo token.
*   **`activate_sponsor_with_resource`**: Pipeline transazionale per attivazione sponsor.
*   **`get_active_pricing_version_v2`**: Risoluzione della versione di pricing corrente.
*   **`get_ranked_cities`**: Aggregazione dati per classifiche territoriali.
*   **`mutate_platform_feature_flag`**: Mutazione Feature Flag Centro di Controllo + audit obbligatorio (`admin_all`).
*   **`add_community_reply`**: Inserisce risposta Q&A Local (identità da `profiles`; owner bloccato su root reply; nesting sullo stesso post).
*   **`delete_platform_control_audit_event` / `clear_platform_control_audit`**: Gestione Storico Audit (`admin_all`); nessun DELETE client diretto su `platform_control_audit`.

## JSON STRUCTURED FIELDS (Esempi)
*   **`pois.opening_hours`**: `{ days: string[], morning: string, afternoon: string, isEstimated: boolean }`.
*   **`pricing_versions.ai_limits`**: `{ daily_chat: number, flash_itinerary: number, pro_planner: number }`.
*   **`system_messages.ui_config`**: `{ mascot: {x, y}, bubble: {x, y}, targetId: string }`.
