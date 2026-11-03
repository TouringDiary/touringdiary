-- Gold regionale e contratto di cancellazione città.
-- Non modifica 20261012190000. Sostituisce delete_city_admin e
-- handle_city_deleted_for_sponsors con CREATE OR REPLACE.
--
-- Lettura remota del 2026-11-01, sola SELECT, prima di questo file:
-- gli sponsor con plans.type = REGIONAL_ACTIVITY erano 1;
-- missing_city = 0; missing_region = 0; ready = 1.
-- sponsors.region_id non esisteva. Nessun nome, email o altro dato
-- personale è stato letto. Il blocco sotto rifà il conteggio all'applicazione
-- e si ferma se un Gold non ha cities.region_id. Non usa admin_region
-- né last_city_id.
--
-- enforce_sponsor_region_coherence è SECURITY DEFINER perché la policy di
-- cities consente la lettura solo se status = 'published'. L'assegnazione
-- iniziale deve leggere cities.region_id anche di una città in bozza.
-- La funzione non scrive altre tabelle, non legge jwt e non accetta una
-- regione passata dal client: NEW.region_id viene sempre ricalcolato.
-- search_path è public, pg_temp. Non è un bypass delle policy di sponsors:
-- il trigger parte solo per chi può già scrivere la riga.
--
-- Il nome sponsors_region_coherence ordina il trigger prima di
-- zzz_sponsors_assignment_fit. Non assegna poi_id, status né
-- pricing_version_id, quindi non altera il conteggio della quota.
--
-- Lock, prima del precheck, senza attesa circolare.
-- Una scrittura sponsor prende ROW EXCLUSIVE su sponsors e poi, per la FK o
-- per enforce_sponsor_region_coherence, ACCESS SHARE o ROW SHARE su cities.
-- delete_city_admin prende prima ROW SHARE su cities (FOR UPDATE) e poi
-- ROW EXCLUSIVE su sponsors. Un DELETE/UPDATE diretto di cities prende
-- ROW EXCLUSIVE su cities e poi può dover bloccare sponsors.
-- ACCESS EXCLUSIVE su cities, tenuto mentre si aspetta sponsors, chiude il
-- primo percorso. L'ordine inverso con attesa su cities chiude il terzo.
-- Qui si aspetta solo sponsors, senza tenere cities. Poi SHARE NOWAIT su
-- cities: SHARE blocca le scritture di region_id e non confligge con
-- ACCESS SHARE né con ROW SHARE. Se cities ha già ROW EXCLUSIVE, NOWAIT
-- interrompe la migrazione e rilascia sponsors, invece di aspettare.
-- Dalla CLI 2.115 la pipeline di db push non è un transaction block:
-- LOCK TABLE richiede BEGIN/COMMIT dichiarati in questo file. I lock
-- restano fino al COMMIT finale. Nessun CREATE INDEX CONCURRENTLY né
-- ALTER TYPE ... ADD VALUE.

BEGIN;

LOCK TABLE public.sponsors IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.cities IN SHARE MODE NOWAIT;

DO $gold_region_precheck$
DECLARE
  v_missing integer;
BEGIN
  SELECT count(*)
  INTO v_missing
  FROM public.sponsors AS sponsor_row
  JOIN public.pricing_versions AS pricing_row
    ON pricing_row.id = sponsor_row.pricing_version_id
  JOIN public.plans AS plan_row
    ON plan_row.id = pricing_row.plan_id
   AND plan_row.type = 'REGIONAL_ACTIVITY'
  LEFT JOIN public.cities AS city_row
    ON city_row.id = sponsor_row.city_id
  WHERE sponsor_row.city_id IS NULL
     OR city_row.id IS NULL
     OR city_row.region_id IS NULL;

  IF v_missing > 0 THEN
    RAISE EXCEPTION
      'Backfill Gold interrotto: % sponsor REGIONAL_ACTIVITY senza city_id, senza città corrispondente o senza cities.region_id. Nessuna regione viene inventata e nessuna riga è stata aggiornata.',
      v_missing
      USING ERRCODE = 'P0001';
  END IF;
END;
$gold_region_precheck$;

ALTER TABLE public.sponsors
  ADD COLUMN region_id uuid NULL REFERENCES public.regions (id) ON DELETE RESTRICT;

COMMENT ON COLUMN public.sponsors.region_id IS
  'Regione del Gold (plans.type = REGIONAL_ACTIVITY). Assegnata una volta da cities.region_id e poi indipendente dalla città. NULL per ogni altro piano.';

CREATE INDEX idx_sponsors_region_id_not_null
  ON public.sponsors (region_id)
  WHERE region_id IS NOT NULL;

UPDATE public.sponsors AS sponsor_row
SET region_id = city_row.region_id
FROM public.pricing_versions AS pricing_row
JOIN public.plans AS plan_row
  ON plan_row.id = pricing_row.plan_id
 AND plan_row.type = 'REGIONAL_ACTIVITY'
JOIN public.cities AS city_row
  ON true
WHERE sponsor_row.pricing_version_id = pricing_row.id
  AND city_row.id = sponsor_row.city_id
  AND city_row.region_id IS NOT NULL
  AND sponsor_row.region_id IS DISTINCT FROM city_row.region_id;

DO $gold_region_after$
DECLARE
  v_bad integer;
BEGIN
  SELECT count(*)
  INTO v_bad
  FROM public.sponsors AS sponsor_row
  JOIN public.pricing_versions AS pricing_row
    ON pricing_row.id = sponsor_row.pricing_version_id
  JOIN public.plans AS plan_row
    ON plan_row.id = pricing_row.plan_id
   AND plan_row.type = 'REGIONAL_ACTIVITY'
  LEFT JOIN public.cities AS city_row
    ON city_row.id = sponsor_row.city_id
  WHERE sponsor_row.city_id IS NULL
     OR city_row.id IS NULL
     OR city_row.region_id IS NULL
     OR sponsor_row.region_id IS DISTINCT FROM city_row.region_id;

  IF v_bad > 0 THEN
    RAISE EXCEPTION
      'Backfill Gold incompleto: % sponsor REGIONAL_ACTIVITY restano senza city_id, senza città, senza cities.region_id, o con region_id diverso.',
      v_bad
      USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*)
  INTO v_bad
  FROM public.sponsors AS sponsor_row
  WHERE sponsor_row.region_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.pricing_versions AS pricing_row
      JOIN public.plans AS plan_row
        ON plan_row.id = pricing_row.plan_id
      WHERE pricing_row.id = sponsor_row.pricing_version_id
        AND plan_row.type = 'REGIONAL_ACTIVITY'
    );

  IF v_bad > 0 THEN
    RAISE EXCEPTION
      'Backfill Gold ha valorizzato region_id su % sponsor che non sono REGIONAL_ACTIVITY.',
      v_bad
      USING ERRCODE = 'P0001';
  END IF;
END;
$gold_region_after$;

CREATE OR REPLACE FUNCTION public.enforce_sponsor_region_coherence()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_plan text;
  v_region uuid;
BEGIN
  SELECT plan_row.type
  INTO v_plan
  FROM public.pricing_versions AS pricing_row
  JOIN public.plans AS plan_row
    ON plan_row.id = pricing_row.plan_id
  WHERE pricing_row.id = NEW.pricing_version_id;

  IF v_plan IS DISTINCT FROM 'REGIONAL_ACTIVITY' THEN
    NEW.region_id := NULL;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.region_id IS NOT NULL THEN
      NEW.region_id := OLD.region_id;
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.city_id IS NULL THEN
    RAISE EXCEPTION
      'Sponsor REGIONAL_ACTIVITY senza city_id: region_id non viene inventato.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT city_row.region_id
  INTO v_region
  FROM public.cities AS city_row
  WHERE city_row.id = NEW.city_id;

  IF v_region IS NULL THEN
    RAISE EXCEPTION
      'La città % non ha region_id. Lo sponsor Gold non riceve una regione inventata.',
      NEW.city_id
      USING ERRCODE = 'P0001';
  END IF;

  NEW.region_id := v_region;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_sponsor_region_coherence() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enforce_sponsor_region_coherence() TO authenticated, service_role;

DROP TRIGGER IF EXISTS sponsors_region_coherence ON public.sponsors;
CREATE TRIGGER sponsors_region_coherence
  BEFORE INSERT OR UPDATE
  ON public.sponsors
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_sponsor_region_coherence();

DO $region_trigger_before_quota$
BEGIN
  IF current_setting('server_encoding') IS DISTINCT FROM 'UTF8' THEN
    RAISE EXCEPTION
      'Prerequisito non soddisfatto: l''ordine dei trigger si confronta in UTF-8. server_encoding è %.',
      current_setting('server_encoding')
      USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger AS trigger_info
    JOIN pg_proc AS fn ON fn.oid = trigger_info.tgfoid
    WHERE trigger_info.tgrelid = 'public.sponsors'::regclass
      AND trigger_info.tgname = 'zzz_sponsors_assignment_fit'
      AND NOT trigger_info.tgisinternal
      AND fn.oid = 'public.enforce_sponsor_row_assignment_fit()'::regprocedure
  ) THEN
    RAISE EXCEPTION
      'zzz_sponsors_assignment_fit non è associato a enforce_sponsor_row_assignment_fit. L''ordine di sponsors_region_coherence non è valido.'
      USING ERRCODE = 'P0001';
  END IF;
  IF convert_to('sponsors_region_coherence', 'UTF8')
     >= convert_to('zzz_sponsors_assignment_fit', 'UTF8') THEN
    RAISE EXCEPTION
      'sponsors_region_coherence non precede zzz_sponsors_assignment_fit. La quota resterebbe dopo un trigger che potrebbe cambiare NEW.'
      USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_trigger AS trigger_info
    WHERE trigger_info.tgrelid = 'public.sponsors'::regclass
      AND NOT trigger_info.tgisinternal
      AND (trigger_info.tgtype & 1) = 1
      AND (trigger_info.tgtype & 2) = 2
      AND ((trigger_info.tgtype & 4) = 4 OR (trigger_info.tgtype & 16) = 16)
      AND convert_to(trigger_info.tgname, 'UTF8')
          > convert_to('zzz_sponsors_assignment_fit', 'UTF8')
  ) THEN
    RAISE EXCEPTION
      'Un trigger BEFORE di riga su sponsors è successivo a zzz_sponsors_assignment_fit.'
      USING ERRCODE = 'P0001';
  END IF;
END;
$region_trigger_before_quota$;

CREATE OR REPLACE FUNCTION public.handle_city_deleted_for_sponsors(p_city_id text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.sponsors AS sponsor_row
  SET last_city_id = sponsor_row.city_id,
      city_id = NULL,
      updated_at = now()
  WHERE sponsor_row.city_id = p_city_id
    AND sponsor_row.status = 'approved'
    AND NOT EXISTS (
      SELECT 1
      FROM public.pricing_versions AS pricing_row
      JOIN public.plans AS plan_row
        ON plan_row.id = pricing_row.plan_id
      WHERE pricing_row.id = sponsor_row.pricing_version_id
        AND plan_row.type = 'REGIONAL_ACTIVITY'
    );

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_city_deleted_for_sponsors(text) FROM PUBLIC, anon, authenticated;

-- delete_city_admin è SECURITY DEFINER: PostgreSQL controlla EXECUTE di
-- handle_city_deleted_for_sponsors con il proprietario del chiamante, non con
-- il ruolo authenticated della sessione. Non si concede EXECUTE a
-- authenticated né ad anon. service_role non riceve un grant nuovo: resta
-- solo se il CREATE OR REPLACE ha conservato quello già presente.
DO $handle_execute_owner$
DECLARE
  v_owner name;
  v_caller_definer boolean;
  v_handle_definer boolean;
BEGIN
  SELECT owner_role.rolname, fn.prosecdef
  INTO v_owner, v_caller_definer
  FROM pg_proc AS fn
  JOIN pg_roles AS owner_role ON owner_role.oid = fn.proowner
  WHERE fn.oid = 'public.delete_city_admin(text,jsonb)'::regprocedure;

  SELECT fn.prosecdef
  INTO v_handle_definer
  FROM pg_proc AS fn
  WHERE fn.oid = 'public.handle_city_deleted_for_sponsors(text)'::regprocedure;

  IF v_caller_definer IS DISTINCT FROM true OR v_owner IS NULL THEN
    RAISE EXCEPTION
      'delete_city_admin non è SECURITY DEFINER o non ha un proprietario leggibile. Nessun privilegio viene concesso.'
      USING ERRCODE = 'P0001';
  END IF;
  IF v_handle_definer IS DISTINCT FROM true THEN
    RAISE EXCEPTION
      'handle_city_deleted_for_sponsors non è SECURITY DEFINER. Nessun privilegio viene concesso.'
      USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_function_privilege(
    v_owner,
    'public.handle_city_deleted_for_sponsors(text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION
      'Il proprietario di delete_city_admin (%) non può eseguire handle_city_deleted_for_sponsors. Nessun privilegio viene concesso.',
      v_owner
      USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public.handle_city_deleted_for_sponsors(text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.handle_city_deleted_for_sponsors(text)', 'EXECUTE') THEN
    RAISE EXCEPTION
      'anon o authenticated possono ancora eseguire handle_city_deleted_for_sponsors. Nessun privilegio viene concesso.'
      USING ERRCODE = 'P0001';
  END IF;
END;
$handle_execute_owner$;

CREATE OR REPLACE FUNCTION public.int09_assert_city_delete_write_contract()
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actual text;
  v_hash text;
  v_fn oid;
  v_type smallint;
  v_def text;
  v_cols text;
  v_enabled "char";
BEGIN
  SELECT trigger_info.tgenabled, trigger_info.tgfoid, trigger_info.tgtype, pg_get_triggerdef(trigger_info.oid),
         (
           SELECT string_agg(column_info.attname, ', ' ORDER BY column_info.attname)
           FROM unnest(trigger_info.tgattr) AS column_ord(attnum)
           JOIN pg_attribute AS column_info
             ON column_info.attrelid = trigger_info.tgrelid
            AND column_info.attnum = column_ord.attnum
         )
  INTO v_enabled, v_fn, v_type, v_def, v_cols
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.photo_submissions'::regclass
    AND trigger_info.tgname = 'on_photo_approved_update'
    AND NOT trigger_info.tgisinternal;
  IF v_fn IS DISTINCT FROM 'public.award_xp_for_action()'::regprocedure
     OR v_type IS DISTINCT FROM 17::smallint
     OR v_cols IS NOT NULL
     OR v_def IS NULL
     OR v_def NOT ILIKE '%approved%' THEN
    RAISE EXCEPTION 'on_photo_approved_update non è associato a award_xp_for_action.'
      USING ERRCODE = 'P0001';
  END IF;
  IF v_enabled IS NULL OR v_enabled::text NOT IN ('O', 'A') THEN
    RAISE EXCEPTION 'on_photo_approved_update non è abilitato.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT trigger_info.tgenabled, trigger_info.tgfoid, trigger_info.tgtype, pg_get_triggerdef(trigger_info.oid),
         (
           SELECT string_agg(column_info.attname, ', ' ORDER BY column_info.attname)
           FROM unnest(trigger_info.tgattr) AS column_ord(attnum)
           JOIN pg_attribute AS column_info
             ON column_info.attrelid = trigger_info.tgrelid
            AND column_info.attnum = column_ord.attnum
         )
  INTO v_enabled, v_fn, v_type, v_def, v_cols
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.entity_image_assignments'::regclass
    AND trigger_info.tgname = 'zzz_entity_image_assignments_sponsor_quota'
    AND NOT trigger_info.tgisinternal;
  IF v_fn IS DISTINCT FROM 'public.enforce_sponsor_media_quota()'::regprocedure
     OR v_type IS DISTINCT FROM 23::smallint
     OR v_cols IS DISTINCT FROM 'assignment_status, entity_id, entity_type, is_current, media_asset_id'
     OR v_def IS NULL
     OR position(' WHEN ' IN v_def) > 0 THEN
    RAISE EXCEPTION 'zzz_entity_image_assignments_sponsor_quota non è associato a enforce_sponsor_media_quota.'
      USING ERRCODE = 'P0001';
  END IF;
  IF v_enabled IS NULL OR v_enabled::text NOT IN ('O', 'A') THEN
    RAISE EXCEPTION 'zzz_entity_image_assignments_sponsor_quota non è abilitato.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT trigger_info.tgenabled, trigger_info.tgfoid, trigger_info.tgtype, pg_get_triggerdef(trigger_info.oid)
  INTO v_enabled, v_fn, v_type, v_def
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.entity_image_history'::regclass
    AND trigger_info.tgname = 'entity_image_history_append_only'
    AND NOT trigger_info.tgisinternal;
  IF v_fn IS DISTINCT FROM 'public.entity_image_history_deny_mutation()'::regprocedure
     OR v_type IS DISTINCT FROM 27::smallint
     OR v_def IS NULL
     OR position(' WHEN ' IN v_def) > 0
     OR regexp_replace(btrim((
       SELECT fn.prosrc FROM pg_proc AS fn WHERE fn.oid = v_fn
     )), '\s+', ' ', 'g') IS DISTINCT FROM
     'BEGIN RAISE EXCEPTION ''entity_image_history è append-only: UPDATE/DELETE non consentiti.''; END;'
  THEN
    RAISE EXCEPTION 'entity_image_history_append_only non è associato a entity_image_history_deny_mutation.'
      USING ERRCODE = 'P0001';
  END IF;
  IF v_enabled IS NULL OR v_enabled::text NOT IN ('O', 'A') THEN
    RAISE EXCEPTION 'entity_image_history_append_only non è abilitato.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT trigger_info.tgenabled, trigger_info.tgfoid, trigger_info.tgtype, pg_get_triggerdef(trigger_info.oid)
  INTO v_enabled, v_fn, v_type, v_def
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.entity_image_history'::regclass
    AND trigger_info.tgname = 'entity_image_history_deny_truncate'
    AND NOT trigger_info.tgisinternal;
  IF v_fn IS DISTINCT FROM 'public.entity_image_history_deny_truncate()'::regprocedure
     OR v_type IS DISTINCT FROM 34::smallint
     OR v_def IS NULL
     OR regexp_replace(btrim((
       SELECT fn.prosrc FROM pg_proc AS fn WHERE fn.oid = v_fn
     )), '\s+', ' ', 'g') IS DISTINCT FROM
     'BEGIN RAISE EXCEPTION ''entity_image_history è append-only: TRUNCATE non consentito.''; END;'
  THEN
    RAISE EXCEPTION 'entity_image_history_deny_truncate non è associato a entity_image_history_deny_truncate.'
      USING ERRCODE = 'P0001';
  END IF;
  IF v_enabled IS NULL OR v_enabled::text NOT IN ('O', 'A') THEN
    RAISE EXCEPTION 'entity_image_history_deny_truncate non è abilitato.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT trigger_info.tgenabled, trigger_info.tgfoid, trigger_info.tgtype, pg_get_triggerdef(trigger_info.oid)
  INTO v_enabled, v_fn, v_type, v_def
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.reviews'::regclass
    AND trigger_info.tgname = 'reviews_sync_poi_rating'
    AND NOT trigger_info.tgisinternal;
  IF v_fn IS DISTINCT FROM 'public.trg_reviews_sync_poi_rating()'::regprocedure
     OR v_type IS DISTINCT FROM 29::smallint
     OR v_def IS NULL
     OR position(' WHEN ' IN v_def) > 0 THEN
    RAISE EXCEPTION 'reviews_sync_poi_rating non è associato a trg_reviews_sync_poi_rating.'
      USING ERRCODE = 'P0001';
  END IF;
  IF v_enabled IS NULL OR v_enabled::text NOT IN ('O', 'A') THEN
    RAISE EXCEPTION 'reviews_sync_poi_rating non è abilitato.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT trigger_info.tgenabled, trigger_info.tgfoid, trigger_info.tgtype, pg_get_triggerdef(trigger_info.oid)
  INTO v_enabled, v_fn, v_type, v_def
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.pois'::regclass
    AND trigger_info.tgname = 'update_city_on_poi_change'
    AND NOT trigger_info.tgisinternal;
  IF v_fn IS DISTINCT FROM 'public.update_city_timestamp()'::regprocedure
     OR v_type IS DISTINCT FROM 29::smallint
     OR v_def IS NULL
     OR position(' WHEN ' IN v_def) > 0 THEN
    RAISE EXCEPTION 'update_city_on_poi_change non è associato a update_city_timestamp.'
      USING ERRCODE = 'P0001';
  END IF;
  IF v_enabled IS NULL OR v_enabled::text NOT IN ('O', 'A') THEN
    RAISE EXCEPTION 'update_city_on_poi_change non è abilitato.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT trigger_info.tgenabled, trigger_info.tgfoid, trigger_info.tgtype, pg_get_triggerdef(trigger_info.oid),
         (
           SELECT string_agg(column_info.attname, ', ' ORDER BY column_info.attname)
           FROM unnest(trigger_info.tgattr) AS column_ord(attnum)
           JOIN pg_attribute AS column_info
             ON column_info.attrelid = trigger_info.tgrelid
            AND column_info.attnum = column_ord.attnum
         )
  INTO v_enabled, v_fn, v_type, v_def, v_cols
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.sponsors'::regclass
    AND trigger_info.tgname = 'zzz_sponsors_assignment_fit'
    AND NOT trigger_info.tgisinternal;
  IF v_fn IS DISTINCT FROM 'public.enforce_sponsor_row_assignment_fit()'::regprocedure
     OR v_type IS DISTINCT FROM 23::smallint
     OR v_cols IS DISTINCT FROM 'poi_id, pricing_version_id, status'
     OR v_def IS NULL
     OR position(' WHEN ' IN v_def) > 0 THEN
    RAISE EXCEPTION 'zzz_sponsors_assignment_fit non è associato a enforce_sponsor_row_assignment_fit.'
      USING ERRCODE = 'P0001';
  END IF;
  IF v_enabled IS NULL OR v_enabled::text NOT IN ('O', 'A') THEN
    RAISE EXCEPTION 'zzz_sponsors_assignment_fit non è abilitato.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT trigger_info.tgenabled, trigger_info.tgfoid, trigger_info.tgtype, pg_get_triggerdef(trigger_info.oid)
  INTO v_enabled, v_fn, v_type, v_def
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.sponsors'::regclass
    AND trigger_info.tgname = 'trg_update_admin_notes_timestamp'
    AND NOT trigger_info.tgisinternal;
  IF v_fn IS DISTINCT FROM 'public.update_admin_notes_timestamp()'::regprocedure
     OR v_type IS DISTINCT FROM 19::smallint
     OR v_def IS NULL
     OR position(' WHEN ' IN v_def) > 0 THEN
    RAISE EXCEPTION 'trg_update_admin_notes_timestamp non è associato a update_admin_notes_timestamp.'
      USING ERRCODE = 'P0001';
  END IF;
  IF v_enabled IS NULL OR v_enabled::text NOT IN ('O', 'A') THEN
    RAISE EXCEPTION 'trg_update_admin_notes_timestamp non è abilitato.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT trigger_info.tgenabled, trigger_info.tgfoid, trigger_info.tgtype, pg_get_triggerdef(trigger_info.oid),
         (
           SELECT string_agg(column_info.attname, ', ' ORDER BY column_info.attname)
           FROM unnest(trigger_info.tgattr) AS column_ord(attnum)
           JOIN pg_attribute AS column_info
             ON column_info.attrelid = trigger_info.tgrelid
            AND column_info.attnum = column_ord.attnum
         )
  INTO v_enabled, v_fn, v_type, v_def, v_cols
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.sponsors'::regclass
    AND trigger_info.tgname = 'sponsors_region_coherence'
    AND NOT trigger_info.tgisinternal;
  IF v_fn IS DISTINCT FROM 'public.enforce_sponsor_region_coherence()'::regprocedure
     OR v_type IS DISTINCT FROM 23::smallint
     OR v_cols IS NOT NULL
     OR v_def IS NULL
     OR position(' WHEN ' IN v_def) > 0 THEN
    RAISE EXCEPTION 'sponsors_region_coherence non è associato a enforce_sponsor_region_coherence.'
      USING ERRCODE = 'P0001';
  END IF;
  IF v_enabled IS NULL OR v_enabled::text NOT IN ('O', 'A') THEN
    RAISE EXCEPTION 'sponsors_region_coherence non è abilitato.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT string_agg(trigger_info.tgname, ', ' ORDER BY trigger_info.tgname)
  INTO v_actual
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.photo_submissions'::regclass
    AND NOT trigger_info.tgisinternal
    AND (trigger_info.tgtype & 16) = 16
    AND (trigger_info.tgtype & 8) = 0
    AND (
      coalesce(cardinality(trigger_info.tgattr), 0) = 0
      OR EXISTS (
        SELECT 1
        FROM unnest(trigger_info.tgattr) AS column_ord(attnum)
        JOIN pg_attribute AS column_info
          ON column_info.attrelid = trigger_info.tgrelid
         AND column_info.attnum = column_ord.attnum
        WHERE column_info.attname IN ('status', 'updated_at')
      )
    );
  IF v_actual IS DISTINCT FROM 'on_photo_approved_update' THEN
    RAISE EXCEPTION
      'Contratto photo_submissions UPDATE: atteso on_photo_approved_update, trovato %.',
      coalesce(v_actual, '(nessuno)')
      USING ERRCODE = 'P0001';
  END IF;
  IF pg_get_triggerdef(
    (
      SELECT trigger_info.oid
      FROM pg_trigger AS trigger_info
      WHERE trigger_info.tgrelid = 'public.photo_submissions'::regclass
        AND trigger_info.tgname = 'on_photo_approved_update'
    )
  ) NOT ILIKE '%approved%' THEN
    RAISE EXCEPTION
      'on_photo_approved_update non è limitato allo stato approved.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT string_agg(trigger_info.tgname, ', ' ORDER BY trigger_info.tgname)
  INTO v_actual
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.photo_submissions'::regclass
    AND NOT trigger_info.tgisinternal
    AND (trigger_info.tgtype & 8) = 8;
  IF v_actual IS NOT NULL THEN
    RAISE EXCEPTION
      'Contratto photo_submissions DELETE: nessun trigger atteso, trovato %.',
      v_actual
      USING ERRCODE = 'P0001';
  END IF;

  SELECT string_agg(trigger_info.tgname, ', ' ORDER BY trigger_info.tgname)
  INTO v_actual
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.entity_image_assignments'::regclass
    AND NOT trigger_info.tgisinternal
    AND (trigger_info.tgtype & 16) = 16
    AND (
      coalesce(cardinality(trigger_info.tgattr), 0) = 0
      OR EXISTS (
        SELECT 1
        FROM unnest(trigger_info.tgattr) AS column_ord(attnum)
        JOIN pg_attribute AS column_info
          ON column_info.attrelid = trigger_info.tgrelid
         AND column_info.attnum = column_ord.attnum
        WHERE column_info.attname IN ('assignment_status', 'is_current', 'removed_at', 'updated_at')
      )
    );
  IF v_actual IS DISTINCT FROM 'zzz_entity_image_assignments_sponsor_quota' THEN
    RAISE EXCEPTION
      'Contratto entity_image_assignments UPDATE: atteso zzz_entity_image_assignments_sponsor_quota, trovato %.',
      coalesce(v_actual, '(nessuno)')
      USING ERRCODE = 'P0001';
  END IF;

  SELECT string_agg(trigger_info.tgname, ', ' ORDER BY trigger_info.tgname)
  INTO v_actual
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.entity_image_history'::regclass
    AND NOT trigger_info.tgisinternal
    AND (trigger_info.tgtype & 4) = 4;
  IF v_actual IS NOT NULL THEN
    RAISE EXCEPTION
      'Contratto entity_image_history INSERT: nessun trigger atteso, trovato %.',
      v_actual
      USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger AS trigger_info
    WHERE trigger_info.tgrelid = 'public.entity_image_history'::regclass
      AND trigger_info.tgname = 'entity_image_history_append_only'
      AND NOT trigger_info.tgisinternal
      AND (trigger_info.tgtype & 16) = 16
      AND (trigger_info.tgtype & 8) = 8
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_trigger AS trigger_info
    WHERE trigger_info.tgrelid = 'public.entity_image_history'::regclass
      AND trigger_info.tgname = 'entity_image_history_deny_truncate'
      AND NOT trigger_info.tgisinternal
      AND (trigger_info.tgtype & 32) = 32
  ) THEN
    RAISE EXCEPTION
      'I trigger append-only di entity_image_history non sono quelli recensiti.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT string_agg(trigger_info.tgname, ', ' ORDER BY trigger_info.tgname)
  INTO v_actual
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.sponsors'::regclass
    AND NOT trigger_info.tgisinternal
    AND (trigger_info.tgtype & 16) = 16
    AND (
      coalesce(cardinality(trigger_info.tgattr), 0) = 0
      OR EXISTS (
        SELECT 1
        FROM unnest(trigger_info.tgattr) AS column_ord(attnum)
        JOIN pg_attribute AS column_info
          ON column_info.attrelid = trigger_info.tgrelid
         AND column_info.attnum = column_ord.attnum
        WHERE column_info.attname IN ('poi_id', 'updated_at')
      )
    );
  IF v_actual IS DISTINCT FROM 'sponsors_region_coherence, trg_update_admin_notes_timestamp, zzz_sponsors_assignment_fit' THEN
    RAISE EXCEPTION
      'Contratto sponsors UPDATE poi_id: trigger %, attesi sponsors_region_coherence, trg_update_admin_notes_timestamp, zzz_sponsors_assignment_fit.',
      coalesce(v_actual, '(nessuno)')
      USING ERRCODE = 'P0001';
  END IF;

  SELECT string_agg(trigger_info.tgname, ', ' ORDER BY trigger_info.tgname)
  INTO v_actual
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.sponsors'::regclass
    AND NOT trigger_info.tgisinternal
    AND (trigger_info.tgtype & 16) = 16
    AND (
      coalesce(cardinality(trigger_info.tgattr), 0) = 0
      OR EXISTS (
        SELECT 1
        FROM unnest(trigger_info.tgattr) AS column_ord(attnum)
        JOIN pg_attribute AS column_info
          ON column_info.attrelid = trigger_info.tgrelid
         AND column_info.attnum = column_ord.attnum
        WHERE column_info.attname IN ('city_id', 'last_city_id', 'updated_at')
      )
    );
  IF v_actual IS DISTINCT FROM 'sponsors_region_coherence, trg_update_admin_notes_timestamp' THEN
    RAISE EXCEPTION
      'Contratto sponsors UPDATE city_id: trigger %, attesi sponsors_region_coherence, trg_update_admin_notes_timestamp.',
      coalesce(v_actual, '(nessuno)')
      USING ERRCODE = 'P0001';
  END IF;

  SELECT string_agg(trigger_info.tgname, ', ' ORDER BY trigger_info.tgname)
  INTO v_actual
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.reviews'::regclass
    AND NOT trigger_info.tgisinternal
    AND (trigger_info.tgtype & 8) = 8;
  IF v_actual IS DISTINCT FROM 'reviews_sync_poi_rating' THEN
    RAISE EXCEPTION
      'Contratto reviews DELETE: atteso reviews_sync_poi_rating, trovato %.',
      coalesce(v_actual, '(nessuno)')
      USING ERRCODE = 'P0001';
  END IF;

  SELECT string_agg(trigger_info.tgname, ', ' ORDER BY trigger_info.tgname)
  INTO v_actual
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.pois'::regclass
    AND NOT trigger_info.tgisinternal
    AND (trigger_info.tgtype & 8) = 8;
  IF v_actual IS DISTINCT FROM 'update_city_on_poi_change' THEN
    RAISE EXCEPTION
      'Contratto pois DELETE: atteso update_city_on_poi_change, trovato %.',
      coalesce(v_actual, '(nessuno)')
      USING ERRCODE = 'P0001';
  END IF;

  SELECT string_agg(trigger_info.tgname, ', ' ORDER BY trigger_info.tgname)
  INTO v_actual
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.pois'::regclass
    AND NOT trigger_info.tgisinternal
    AND (trigger_info.tgtype & 16) = 16
    AND (
      coalesce(cardinality(trigger_info.tgattr), 0) = 0
      OR EXISTS (
        SELECT 1
        FROM unnest(trigger_info.tgattr) AS column_ord(attnum)
        JOIN pg_attribute AS column_info
          ON column_info.attrelid = trigger_info.tgrelid
         AND column_info.attnum = column_ord.attnum
        WHERE column_info.attname IN ('rating', 'updated_at')
      )
    );
  IF v_actual IS DISTINCT FROM 'update_city_on_poi_change' THEN
    RAISE EXCEPTION
      'Contratto pois UPDATE rating: atteso update_city_on_poi_change, trovato %.',
      coalesce(v_actual, '(nessuno)')
      USING ERRCODE = 'P0001';
  END IF;

  SELECT string_agg(trigger_info.tgname, ', ' ORDER BY trigger_info.tgname)
  INTO v_actual
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.cities'::regclass
    AND NOT trigger_info.tgisinternal
    AND (
      (trigger_info.tgtype & 16) = 16
      OR (trigger_info.tgtype & 8) = 8
      OR (trigger_info.tgtype & 32) = 32
    );
  IF v_actual IS NOT NULL THEN
    RAISE EXCEPTION
      'Contratto cities UPDATE/DELETE: nessun trigger atteso, trovato %.',
      v_actual
      USING ERRCODE = 'P0001';
  END IF;

  SELECT string_agg(trigger_info.tgname, ', ' ORDER BY trigger_info.tgname)
  INTO v_actual
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.pois_staging'::regclass
    AND NOT trigger_info.tgisinternal
    AND (trigger_info.tgtype & 16) = 16
    AND (
      coalesce(cardinality(trigger_info.tgattr), 0) = 0
      OR EXISTS (
        SELECT 1
        FROM unnest(trigger_info.tgattr) AS column_ord(attnum)
        JOIN pg_attribute AS column_info
          ON column_info.attrelid = trigger_info.tgrelid
         AND column_info.attnum = column_ord.attnum
        WHERE column_info.attname = 'orphan_city_tag'
      )
    );
  IF v_actual IS NOT NULL THEN
    RAISE EXCEPTION
      'Contratto pois_staging UPDATE orphan_city_tag: nessun trigger atteso, trovato %.',
      v_actual
      USING ERRCODE = 'P0001';
  END IF;

  -- Hash di pg_proc.prosrc della funzione legata da tgfoid, CRLF ridotti a LF,
  -- letti il 2026-11-01. Non coincidono con gli hash citati nell'audit
  -- precedente, tranne trg_reviews_sync_poi_rating.
  SELECT md5(replace(fn.prosrc, chr(13) || chr(10), chr(10)))
  INTO v_hash
  FROM pg_trigger AS trigger_info
  JOIN pg_proc AS fn ON fn.oid = trigger_info.tgfoid
  WHERE trigger_info.tgrelid = 'public.photo_submissions'::regclass
    AND trigger_info.tgname = 'on_photo_approved_update'
    AND NOT trigger_info.tgisinternal;
  IF v_hash IS DISTINCT FROM '1a6a3ea66dadbe991467047cea76ed41' THEN
    RAISE EXCEPTION 'award_xp_for_action non ha il corpo recensito.' USING ERRCODE = 'P0001';
  END IF;
  SELECT md5(replace(fn.prosrc, chr(13) || chr(10), chr(10)))
  INTO v_hash
  FROM pg_trigger AS trigger_info
  JOIN pg_proc AS fn ON fn.oid = trigger_info.tgfoid
  WHERE trigger_info.tgrelid = 'public.entity_image_assignments'::regclass
    AND trigger_info.tgname = 'zzz_entity_image_assignments_sponsor_quota'
    AND NOT trigger_info.tgisinternal;
  IF v_hash IS DISTINCT FROM 'bd0a5432d9e35289c241210b698866ac' THEN
    RAISE EXCEPTION 'enforce_sponsor_media_quota non ha il corpo recensito.' USING ERRCODE = 'P0001';
  END IF;
  SELECT md5(replace(fn.prosrc, chr(13) || chr(10), chr(10)))
  INTO v_hash
  FROM pg_trigger AS trigger_info
  JOIN pg_proc AS fn ON fn.oid = trigger_info.tgfoid
  WHERE trigger_info.tgrelid = 'public.sponsors'::regclass
    AND trigger_info.tgname = 'zzz_sponsors_assignment_fit'
    AND NOT trigger_info.tgisinternal;
  IF v_hash IS DISTINCT FROM 'e8c56095b25a284be96ac8faa2cd9cdd' THEN
    RAISE EXCEPTION 'enforce_sponsor_row_assignment_fit non ha il corpo recensito.' USING ERRCODE = 'P0001';
  END IF;
  SELECT md5(replace(fn.prosrc, chr(13) || chr(10), chr(10)))
  INTO v_hash
  FROM pg_trigger AS trigger_info
  JOIN pg_proc AS fn ON fn.oid = trigger_info.tgfoid
  WHERE trigger_info.tgrelid = 'public.sponsors'::regclass
    AND trigger_info.tgname = 'trg_update_admin_notes_timestamp'
    AND NOT trigger_info.tgisinternal;
  IF v_hash IS DISTINCT FROM '98d621c6801b5044b1b193684848aad9' THEN
    RAISE EXCEPTION 'update_admin_notes_timestamp non ha il corpo recensito.' USING ERRCODE = 'P0001';
  END IF;
  SELECT md5(replace(fn.prosrc, chr(13) || chr(10), chr(10)))
  INTO v_hash
  FROM pg_trigger AS trigger_info
  JOIN pg_proc AS fn ON fn.oid = trigger_info.tgfoid
  WHERE trigger_info.tgrelid = 'public.pois'::regclass
    AND trigger_info.tgname = 'update_city_on_poi_change'
    AND NOT trigger_info.tgisinternal;
  IF v_hash IS DISTINCT FROM '7467231ba10b18b705b03219aeb48622' THEN
    RAISE EXCEPTION 'update_city_timestamp non ha il corpo recensito.' USING ERRCODE = 'P0001';
  END IF;
  SELECT md5(replace(fn.prosrc, chr(13) || chr(10), chr(10)))
  INTO v_hash
  FROM pg_trigger AS trigger_info
  JOIN pg_proc AS fn ON fn.oid = trigger_info.tgfoid
  WHERE trigger_info.tgrelid = 'public.reviews'::regclass
    AND trigger_info.tgname = 'reviews_sync_poi_rating'
    AND NOT trigger_info.tgisinternal;
  IF v_hash IS DISTINCT FROM 'e357d6199ff82d42fd522abc02fd1e5a' THEN
    RAISE EXCEPTION 'trg_reviews_sync_poi_rating non ha il corpo recensito.' USING ERRCODE = 'P0001';
  END IF;
  IF position(
    'sync_poi_rating_from_reviews' IN (
      SELECT fn.prosrc
      FROM pg_trigger AS trigger_info
      JOIN pg_proc AS fn ON fn.oid = trigger_info.tgfoid
      WHERE trigger_info.tgrelid = 'public.reviews'::regclass
        AND trigger_info.tgname = 'reviews_sync_poi_rating'
        AND NOT trigger_info.tgisinternal
    )
  ) = 0 THEN
    RAISE EXCEPTION
      'trg_reviews_sync_poi_rating non chiama sync_poi_rating_from_reviews.'
      USING ERRCODE = 'P0001';
  END IF;
  SELECT md5(replace(fn.prosrc, chr(13) || chr(10), chr(10)))
  INTO v_hash
  FROM pg_proc AS fn
  WHERE fn.oid = 'public.sync_poi_rating_from_reviews(text)'::regprocedure;
  IF v_hash IS DISTINCT FROM '2afe689e69e15e88c0cebe999261ce21' THEN
    RAISE EXCEPTION 'sync_poi_rating_from_reviews non ha il corpo recensito.'
      USING ERRCODE = 'P0001';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.int09_assert_city_delete_write_contract() FROM PUBLIC, anon, authenticated, service_role;

DO $int09_write_contract_execute$
DECLARE
  v_owner name;
BEGIN
  SELECT owner_role.rolname
  INTO v_owner
  FROM pg_proc AS fn
  JOIN pg_roles AS owner_role ON owner_role.oid = fn.proowner
  WHERE fn.oid = 'public.delete_city_admin(text,jsonb)'::regprocedure;
  IF v_owner IS NULL THEN
    RAISE EXCEPTION
      'delete_city_admin non ha un proprietario leggibile. Nessun privilegio viene concesso.'
      USING ERRCODE = 'P0001';
  END IF;
  EXECUTE format(
    'GRANT EXECUTE ON FUNCTION public.int09_assert_city_delete_write_contract() TO %I',
    v_owner
  );
END;
$int09_write_contract_execute$;

CREATE OR REPLACE FUNCTION public.delete_city_admin(
  p_city_id text,
  p_options jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_city_id text := NULLIF(trim(p_city_id), '');
  v_city_name text;
  v_keep_community boolean;
  v_keep_patron boolean;
  v_keep_pois boolean;
  v_keep_people boolean;
  v_keep_shops boolean;
  v_keep_events boolean;
  v_keep_services boolean;
  v_keep_guides boolean;
  v_keep_operators boolean;
  v_soft_city boolean;
  v_cascade_hit boolean;
  v_fk record;
  v_poi_id text;
  v_person_id uuid;
  v_gallery_id uuid;
  v_guide_ids text[];
  v_operator_ids text[];
  v_poi_ids text[];
  v_shop_ids text[];
  v_assignment public.entity_image_assignments%ROWTYPE;
BEGIN
  PERFORM public.assert_td_admin_all();

  IF v_city_id IS NULL THEN
    RAISE EXCEPTION 'city_id obbligatorio.';
  END IF;

  SELECT
    t.keep_community_photos,
    t.keep_patron_photos,
    t.keep_pois,
    t.keep_people,
    t.keep_shops,
    t.keep_events,
    t.keep_services,
    t.keep_guides,
    t.keep_operators
  INTO
    v_keep_community,
    v_keep_patron,
    v_keep_pois,
    v_keep_people,
    v_keep_shops,
    v_keep_events,
    v_keep_services,
    v_keep_guides,
    v_keep_operators
  FROM public.int09_parse_city_delete_options(p_options) AS t;

  PERFORM pg_advisory_xact_lock(hashtext('delete_city_admin:' || v_city_id));

  SELECT c.name
  INTO v_city_name
  FROM public.cities AS c
  WHERE c.id = v_city_id
    AND c.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Città % non trovata o già eliminata (soft-deleted).', v_city_id;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_trigger AS trigger_info
    WHERE trigger_info.tgrelid = 'public.cities'::regclass
      AND NOT trigger_info.tgisinternal
      AND (
        (trigger_info.tgtype & 8) = 8
        OR (trigger_info.tgtype & 16) = 16
        OR (trigger_info.tgtype & 32) = 32
      )
  ) THEN
    RAISE EXCEPTION
      'Cancellazione interrotta prima di ogni modifica: public.cities ha trigger non interni su UPDATE, DELETE o TRUNCATE.'
      USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(ARRAY[
      'public.int09_revoke_photo_submission_assignments_for_city(text)',
      'public.delete_city_patron_gallery_photo_with_assignment(uuid)',
      'public.revoke_patron_gallery_image_assignment(uuid)',
      'public.revoke_patron_primary_image_assignment(text)',
      'public.append_entity_image_history_trusted(text,uuid,uuid,text,text,text,text,text,public.image_asset_status,public.image_asset_status,uuid,text,text,boolean,jsonb)',
      'public.handle_city_deleted_for_sponsors(text)',
      'public.delete_city_person_with_image_cleanup(uuid)',
      'public.delete_poi_with_image_cleanup(text)',
      'public.int09_assert_city_delete_write_contract()'
    ]) AS signature(sig)
    WHERE to_regprocedure(signature.sig) IS NULL
  ) THEN
    RAISE EXCEPTION
      'Cancellazione interrotta prima di ogni modifica: una funzione di pulizia del contratto non è nel catalogo.'
      USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_constraint AS fk
    WHERE fk.confrelid = 'public.cities'::regclass
      AND fk.contype = 'f'
      AND (
        NOT fk.convalidated
        OR fk.confdeltype NOT IN ('a', 'r', 'c', 'n', 'd')
        OR (
          fk.confdeltype IN ('c', 'n', 'd')
          AND cardinality(fk.conkey) IS DISTINCT FROM 1
        )
      )
  ) THEN
    RAISE EXCEPTION
      'Cancellazione interrotta prima di ogni modifica: una foreign key verso cities non è validata, ha un''azione sconosciuta, oppure CASCADE, SET NULL o SET DEFAULT non è a colonna singola.'
      USING ERRCODE = 'P0001';
  END IF;

  PERFORM public.int09_assert_city_delete_write_contract();

  IF v_keep_community THEN
    UPDATE public.photo_submissions AS ps
    SET status = 'city_deleted', updated_at = now()
    WHERE ps.city_id = v_city_id;
  ELSE
    PERFORM public.int09_revoke_photo_submission_assignments_for_city(v_city_id);
    DELETE FROM public.photo_submissions AS ps WHERE ps.city_id = v_city_id;
  END IF;

  IF NOT v_keep_patron THEN
    DELETE FROM public.patron_photo_reports AS ppr WHERE ppr.city_id = v_city_id;
    FOR v_gallery_id IN
      SELECT g.id FROM public.city_patron_gallery AS g WHERE g.city_id = v_city_id
    LOOP
      PERFORM public.delete_city_patron_gallery_photo_with_assignment(v_gallery_id);
    END LOOP;
    PERFORM public.revoke_patron_primary_image_assignment(v_city_id);
    DELETE FROM public.patron_photo_suggestions AS pps WHERE pps.city_id = v_city_id;
  END IF;

  SELECT coalesce(array_agg(g.id::text), '{}') INTO v_guide_ids
  FROM public.city_guides AS g WHERE g.city_id = v_city_id;
  SELECT coalesce(array_agg(o.id::text), '{}') INTO v_operator_ids
  FROM public.city_tour_operators AS o WHERE o.city_id = v_city_id;
  SELECT coalesce(array_agg(p.id::text), '{}') INTO v_poi_ids
  FROM public.pois AS p WHERE p.city_id = v_city_id;
  SELECT coalesce(array_agg(s.id::text), '{}') INTO v_shop_ids
  FROM public.shops AS s WHERE s.city_id = v_city_id;

  IF cardinality(v_guide_ids) > 0 AND NOT v_keep_guides THEN
    UPDATE public.sponsors AS sp SET guide_id = NULL WHERE sp.guide_id = ANY (v_guide_ids);
  END IF;
  IF cardinality(v_operator_ids) > 0 AND NOT v_keep_operators THEN
    UPDATE public.sponsors AS sp SET operator_id = NULL WHERE sp.operator_id = ANY (v_operator_ids);
  END IF;
  IF cardinality(v_poi_ids) > 0 AND NOT v_keep_pois THEN
    FOR v_assignment IN
      SELECT eia.*
      FROM public.entity_image_assignments AS eia
      JOIN public.media_assets AS ma ON ma.id = eia.media_asset_id
      WHERE eia.entity_type = 'poi'
        AND eia.entity_id = ANY (v_poi_ids)
        AND eia.is_current = true
        AND eia.assignment_status = 'active'
        AND ma.origin_type = 'sponsor'
      ORDER BY eia.entity_id, eia.id
    LOOP
      UPDATE public.entity_image_assignments
      SET
        assignment_status = 'removed',
        is_current = false,
        removed_at = now(),
        updated_at = now()
      WHERE id = v_assignment.id;

      PERFORM public.append_entity_image_history_trusted(
        'assignment_status_changed',
        v_assignment.media_asset_id,
        v_assignment.id,
        'poi',
        v_assignment.entity_id,
        v_assignment.city_id,
        'active',
        'removed',
        NULL,
        NULL,
        NULL,
        NULL,
        NULL,
        false,
        jsonb_build_object(
          'assignment_role', v_assignment.assignment_role,
          'source', 'delete_city_admin',
          'reason', 'poi_deleted'
        )
      );
    END LOOP;

    UPDATE public.sponsors AS sp SET poi_id = NULL WHERE sp.poi_id = ANY (v_poi_ids);
  END IF;
  IF cardinality(v_shop_ids) > 0 AND NOT v_keep_shops THEN
    UPDATE public.sponsors AS sp SET shop_id = NULL WHERE sp.shop_id = ANY (v_shop_ids);
  END IF;

  IF NOT v_keep_pois THEN
    PERFORM public.handle_city_deleted_for_sponsors(v_city_id);
  END IF;

  IF NOT v_keep_shops THEN
    DELETE FROM public.shops AS sh WHERE sh.city_id = v_city_id;
  END IF;

  IF NOT v_keep_people THEN
    DELETE FROM public.famous_person_photo_reports WHERE city_id = v_city_id;
    DELETE FROM public.famous_person_photo_suggestions WHERE city_id = v_city_id;
    DELETE FROM public.famous_person_suggestions WHERE city_id = v_city_id;
    FOR v_person_id IN
      SELECT cp.id FROM public.city_people AS cp WHERE cp.city_id = v_city_id
    LOOP
      PERFORM public.delete_city_person_with_image_cleanup(v_person_id);
    END LOOP;
  END IF;

  IF NOT v_keep_pois THEN
    FOR v_poi_id IN
      SELECT p.id FROM public.pois AS p WHERE p.city_id = v_city_id
    LOOP
      DELETE FROM public.reviews AS r WHERE r.poi_id = v_poi_id;
      DELETE FROM public.suggestions AS su WHERE su.poi_id = v_poi_id;
      PERFORM public.delete_poi_with_image_cleanup(v_poi_id);
    END LOOP;
  END IF;

  IF NOT v_keep_events THEN
    DELETE FROM public.city_events WHERE city_id = v_city_id;
  END IF;
  IF NOT v_keep_services THEN
    DELETE FROM public.city_services WHERE city_id = v_city_id;
  END IF;
  IF NOT v_keep_guides THEN
    DELETE FROM public.city_guides WHERE city_id = v_city_id;
  END IF;
  IF NOT v_keep_operators THEN
    DELETE FROM public.city_tour_operators WHERE city_id = v_city_id;
  END IF;

  SELECT (
    EXISTS (SELECT 1 FROM public.photo_submissions AS ps WHERE ps.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.pois AS p WHERE p.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.city_people AS cp WHERE cp.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.city_patron_gallery AS g WHERE g.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.patron_photo_reports AS ppr WHERE ppr.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.patron_photo_suggestions AS pps WHERE pps.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.famous_person_photo_reports AS fpr WHERE fpr.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.famous_person_photo_suggestions AS fps WHERE fps.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.famous_person_suggestions AS fsu WHERE fsu.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.shops AS sh WHERE sh.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.city_events AS ev WHERE ev.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.city_services AS sv WHERE sv.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.city_guides AS gd WHERE gd.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.city_tour_operators AS op WHERE op.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.entity_image_assignments AS eia WHERE eia.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.pois_staging AS staging_row WHERE staging_row.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.user_visited_cities AS visit_row WHERE visit_row.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.affiliate_clicks AS click_row WHERE click_row.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.sponsor_requests AS request_row WHERE request_row.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.entity_image_history AS history_row WHERE history_row.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.content_reports AS report_row WHERE report_row.city_id = v_city_id)
    OR EXISTS (
      SELECT 1
      FROM public.sponsors AS sponsor_row
      WHERE sponsor_row.city_id = v_city_id
         OR sponsor_row.last_city_id = v_city_id
    )
  ) INTO v_soft_city;

  IF v_soft_city THEN
    UPDATE public.pois_staging AS staging_row
    SET orphan_city_tag = v_city_name
    WHERE staging_row.city_id = v_city_id
      AND staging_row.orphan_city_tag IS DISTINCT FROM v_city_name;

    UPDATE public.cities AS c
    SET status = 'deleted_orphan', deleted_at = now(), updated_at = now()
    WHERE c.id = v_city_id;
  ELSE
    FOR v_fk IN
      SELECT
        namespace_info.nspname AS schema_name,
        source_rel.relname AS table_name,
        source_att.attname AS column_name,
        fk.conname AS constraint_name
      FROM pg_constraint AS fk
      JOIN pg_class AS source_rel ON source_rel.oid = fk.conrelid
      JOIN pg_namespace AS namespace_info ON namespace_info.oid = source_rel.relnamespace
      JOIN pg_attribute AS source_att
        ON source_att.attrelid = fk.conrelid
       AND source_att.attnum = fk.conkey[1]
      WHERE fk.confrelid = 'public.cities'::regclass
        AND fk.contype = 'f'
        AND fk.confdeltype = 'c'
        AND cardinality(fk.conkey) = 1
    LOOP
      EXECUTE format(
        'SELECT EXISTS (SELECT 1 FROM %I.%I WHERE %I = $1)',
        v_fk.schema_name,
        v_fk.table_name,
        v_fk.column_name
      ) INTO v_cascade_hit USING v_city_id;
      IF v_cascade_hit THEN
        RAISE EXCEPTION
          'Hard-delete interrotto: %.% ha ancora righe e % è ON DELETE CASCADE. Nessuna riga viene cancellata implicitamente.',
          v_fk.schema_name,
          v_fk.table_name,
          v_fk.constraint_name
          USING ERRCODE = 'P0001';
      END IF;
    END LOOP;

    FOR v_fk IN
      SELECT
        namespace_info.nspname AS schema_name,
        source_rel.relname AS table_name,
        source_att.attname AS column_name,
        fk.conname AS constraint_name
      FROM pg_constraint AS fk
      JOIN pg_class AS source_rel ON source_rel.oid = fk.conrelid
      JOIN pg_namespace AS namespace_info ON namespace_info.oid = source_rel.relnamespace
      JOIN pg_attribute AS source_att
        ON source_att.attrelid = fk.conrelid
       AND source_att.attnum = fk.conkey[1]
      WHERE fk.confrelid = 'public.cities'::regclass
        AND fk.contype = 'f'
        AND fk.confdeltype IN ('n', 'd')
        AND cardinality(fk.conkey) = 1
    LOOP
      EXECUTE format(
        'SELECT EXISTS (SELECT 1 FROM %I.%I WHERE %I = $1)',
        v_fk.schema_name,
        v_fk.table_name,
        v_fk.column_name
      ) INTO v_cascade_hit USING v_city_id;
      IF v_cascade_hit THEN
        RAISE EXCEPTION
          'Hard-delete interrotto: %.% ha ancora righe e % è SET NULL o SET DEFAULT. Il riferimento resta e la città diventa da rivalutare: questa chiamata non la elimina.',
          v_fk.schema_name,
          v_fk.table_name,
          v_fk.constraint_name
          USING ERRCODE = 'P0001';
      END IF;
    END LOOP;

    DELETE FROM public.cities AS c WHERE c.id = v_city_id;
  END IF;
END;
$$;

COMMENT ON FUNCTION public.delete_city_admin(text, jsonb) IS
  'Nove scelte. keepPOIs true non scollega gli sponsor. keepPOIs false scollega solo gli approved il cui piano non è REGIONAL_ACTIVITY. Il Gold conserva region_id. Soft-delete se restano staging, visite, click, richieste, storia, report, sponsor o righe delle entità conservate. Il tag di staging è nella stessa transazione. Non azzera content_reports. admin_all.';

COMMIT;
