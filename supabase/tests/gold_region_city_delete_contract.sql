-- =============================================================================
-- NOT A MIGRATION. Non applicare con supabase db push.
-- Non eseguire sul database remoto né su un database che non si possa
-- distruggere. Lo script termina con ROLLBACK.
--
-- Prerequisito: 20261101194500_sponsor_region_and_city_delete_contract.sql
-- è già applicata su un database isolato il cui nome inizia con td_scratch_.
-- Questo file, in questa attività, NON è stato eseguito.
-- =============================================================================

BEGIN;

DO $gold_contract$
DECLARE
  v_admin uuid := gen_random_uuid();
  v_plain uuid := gen_random_uuid();
  v_region uuid := gen_random_uuid();
  v_region_other uuid := gen_random_uuid();
  v_plan_gold uuid := gen_random_uuid();
  v_plan_local uuid := gen_random_uuid();
  v_price_gold uuid := gen_random_uuid();
  v_price_local uuid := gen_random_uuid();
  v_city text := 'gr_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
  v_city_other text := 'grb_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
  v_city_keep text := 'grk_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
  v_city_drop text := 'grd_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
  v_city_hard text := 'grh_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
  v_city_visit text := 'grv_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
  v_city_stage text := 'grs_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
  v_poi text := 'gr_poi_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  v_poi_keep text := 'gr_poik_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  v_poi_drop text := 'gr_poid_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  v_poi_quota text := 'gr_poiq_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  v_gold uuid;
  v_local uuid;
  v_region_seen uuid;
  v_message text;
  v_sqlstate text;
  v_context text;
  v_asset uuid;
  v_history uuid;
  v_tag_before text;
  v_status_before text;
  v_index integer;
  v_probe record;
  v_enabled_before "char";
  v_trigger_fn oid;
  v_trigger_def text;
  v_execute_denied boolean := false;
  v_city_sponsor_count integer;
  v_city_poi_count integer;
  v_gold_city text;
  v_gold_region uuid;
  v_gold_poi text;
  v_keep jsonb := '{"keepCommunityPhotos":true,"keepPatronPhotos":true,"keepPeople":true,"keepPOIs":true,"keepShops":true,"keepEvents":true,"keepServices":true,"keepGuides":true,"keepOperators":true}'::jsonb;
  v_drop jsonb := '{"keepCommunityPhotos":false,"keepPatronPhotos":false,"keepPeople":false,"keepPOIs":false,"keepShops":false,"keepEvents":false,"keepServices":false,"keepGuides":false,"keepOperators":false}'::jsonb;
BEGIN
  IF current_database() !~ '^td_scratch_[a-z0-9_]+$' THEN
    RAISE EXCEPTION
      'Rifiutato: il database % non è un isolato td_scratch_.',
      current_database();
  END IF;
  IF to_regprocedure('public.enforce_sponsor_region_coherence()') IS NULL THEN
    RAISE EXCEPTION 'Manca enforce_sponsor_region_coherence. Applicare prima 20261101194500.';
  END IF;

  INSERT INTO auth.users (id, email, raw_user_meta_data)
  VALUES
    (v_admin, 'gr-admin-' || v_admin::text || '@example.invalid', '{"role":"admin_all"}'::jsonb),
    (v_plain, 'gr-plain-' || v_plain::text || '@example.invalid', '{"role":"user"}'::jsonb);
  UPDATE public.profiles
  SET role = 'admin_all'
  WHERE id = v_admin;
  UPDATE public.profiles
  SET role = 'user'
  WHERE id = v_plain;
  IF (
    SELECT count(*)
    FROM public.profiles
    WHERE id = v_admin
      AND role = 'admin_all'
  ) IS DISTINCT FROM 1
  OR (
    SELECT count(*)
    FROM public.profiles
    WHERE id = v_plain
      AND role = 'user'
  ) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION
      'Profilo assente o ruolo diverso da admin_all/user prima delle prove di autorizzazione.';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);

  INSERT INTO public.regions (id, name, slug)
  VALUES
    (v_region, 'GR Region', 'gr-region-' || v_region::text),
    (v_region_other, 'GR Other', 'gr-other-' || v_region_other::text);

  INSERT INTO public.cities_registry (id, name, slug, region, province)
  VALUES
    (v_city, 'GR City', v_city, 'GR', 'GR'),
    (v_city_other, 'GR Other', v_city_other, 'GR', 'GR'),
    (v_city_keep, 'GR Keep', v_city_keep, 'GR', 'GR'),
    (v_city_drop, 'GR Drop', v_city_drop, 'GR', 'GR'),
    (v_city_hard, 'GR Hard', v_city_hard, 'GR', 'GR'),
    (v_city_visit, 'GR Visit', v_city_visit, 'GR', 'GR'),
    (v_city_stage, 'GR Stage', v_city_stage, 'GR', 'GR');
  INSERT INTO public.cities (id, name, slug, region_id, status)
  VALUES
    (v_city, 'GR City', v_city, v_region, 'published'),
    (v_city_other, 'GR Other', v_city_other, v_region_other, 'published'),
    (v_city_keep, 'GR Keep', v_city_keep, v_region, 'published'),
    (v_city_drop, 'GR Drop', v_city_drop, v_region, 'published'),
    (v_city_hard, 'GR Hard', v_city_hard, v_region, 'published'),
    (v_city_visit, 'GR Visit', v_city_visit, v_region, 'published'),
    (v_city_stage, 'GR Stage', v_city_stage, v_region, 'published');

  INSERT INTO public.plans (id, name, segment, type, is_active)
  VALUES
    (v_plan_gold, 'GR Gold', 'BUSINESS', 'REGIONAL_ACTIVITY', true),
    (v_plan_local, 'GR Local', 'BUSINESS', 'LOCAL_ACTIVITY', true);
  INSERT INTO public.pricing_versions (id, plan_id, price, duration_days, valid_from, currency)
  VALUES
    (v_price_gold, v_plan_gold, 0, 30, now(), 'EUR'),
    (v_price_local, v_plan_local, 0, 30, now(), 'EUR');

  INSERT INTO public.pois (id, name, city_id)
  VALUES
    (v_poi, 'GR POI', v_city),
    (v_poi_keep, 'GR Keep POI', v_city_keep),
    (v_poi_drop, 'GR Drop POI', v_city_drop),
    (v_poi_quota, 'GR Quota POI', v_city);

  INSERT INTO public.sponsors (city_id, poi_id, status, pricing_version_id, start_date, end_date)
  VALUES (v_city, v_poi, 'approved', v_price_local, current_date, current_date + 30)
  RETURNING id INTO v_local;
  IF (SELECT region_id FROM public.sponsors WHERE id = v_local) IS NOT NULL THEN
    RAISE EXCEPTION 'Lo sponsor LOCAL_ACTIVITY ha region_id.';
  END IF;

  UPDATE public.cities SET region_id = NULL WHERE id = v_city_other;
  BEGIN
    INSERT INTO public.sponsors (city_id, status, pricing_version_id, start_date, end_date)
    VALUES (v_city_other, 'approved', v_price_gold, current_date, current_date + 30);
    RAISE EXCEPTION 'GR_SENTINEL region null';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_sqlstate = RETURNED_SQLSTATE;
      IF v_message LIKE 'GR_SENTINEL%' THEN
        RAISE EXCEPTION 'Un Gold senza region_id di città è stato accettato.';
      END IF;
      IF v_sqlstate IS DISTINCT FROM 'P0001' OR v_message NOT LIKE '%non ha region_id%' THEN
        RAISE EXCEPTION 'Città senza region_id: % %', v_sqlstate, v_message;
      END IF;
  END;
  UPDATE public.cities SET region_id = v_region_other WHERE id = v_city_other;

  INSERT INTO public.sponsors (city_id, poi_id, status, pricing_version_id, start_date, end_date, region_id)
  VALUES (v_city, v_poi, 'approved', v_price_gold, current_date, current_date + 30, v_region_other)
  RETURNING id INTO v_gold;
  SELECT region_id INTO v_region_seen FROM public.sponsors WHERE id = v_gold;
  IF v_region_seen IS DISTINCT FROM v_region THEN
    RAISE EXCEPTION 'Il backfill di riga non ha usato cities.region_id.';
  END IF;

  UPDATE public.sponsors
  SET pricing_version_id = v_price_local
  WHERE id = v_gold;
  IF (SELECT region_id FROM public.sponsors WHERE id = v_gold) IS NOT NULL THEN
    RAISE EXCEPTION 'Gold diventato Silver ha conservato region_id.';
  END IF;
  UPDATE public.sponsors
  SET pricing_version_id = v_price_gold
  WHERE id = v_gold;
  IF (SELECT region_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_region THEN
    RAISE EXCEPTION 'Silver diventato Gold non ha ripreso cities.region_id.';
  END IF;

  UPDATE public.sponsors
  SET city_id = v_city_other, poi_id = NULL
  WHERE id = v_gold;
  IF (SELECT region_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_region
     OR (SELECT poi_id FROM public.sponsors WHERE id = v_gold) IS NOT NULL
     OR (SELECT city_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_city_other THEN
    RAISE EXCEPTION 'Il cambio di city_id ha cambiato la regione.';
  END IF;
  UPDATE public.sponsors SET city_id = v_city, poi_id = NULL WHERE id = v_gold;
  IF (SELECT region_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_region
     OR (SELECT poi_id FROM public.sponsors WHERE id = v_gold) IS NOT NULL THEN
    RAISE EXCEPTION 'poi_id nullo ha cambiato la regione.';
  END IF;
  UPDATE public.sponsors SET poi_id = v_poi WHERE id = v_gold;
  IF (
    SELECT poi_row.city_id
    FROM public.sponsors AS sponsor_row
    JOIN public.pois AS poi_row ON poi_row.id = sponsor_row.poi_id
    WHERE sponsor_row.id = v_gold
  ) IS DISTINCT FROM v_city THEN
    RAISE EXCEPTION 'Lo sponsor è rimasto associato a un POI di un''altra città.';
  END IF;

  UPDATE public.sponsors SET region_id = v_region_other WHERE id = v_gold;
  IF (SELECT region_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_region THEN
    RAISE EXCEPTION 'Un UPDATE diretto ha cambiato region_id.';
  END IF;

  UPDATE public.cities SET region_id = v_region_other WHERE id = v_city;
  IF (SELECT region_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_region THEN
    RAISE EXCEPTION 'Il cambio di regione della città si è propagato allo sponsor.';
  END IF;
  UPDATE public.cities SET region_id = v_region, status = 'draft' WHERE id = v_city;
  IF (SELECT region_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_region THEN
    RAISE EXCEPTION 'La bozza ha cambiato la regione.';
  END IF;
  UPDATE public.cities SET status = 'published' WHERE id = v_city;

  INSERT INTO public.sponsors (city_id, poi_id, status, pricing_version_id, start_date, end_date)
  VALUES (v_city_keep, v_poi_keep, 'approved', v_price_gold, current_date, current_date + 30);
  PERFORM public.delete_city_admin(v_city_keep, v_keep);
  IF (
    SELECT count(*)
    FROM public.sponsors
    WHERE city_id = v_city_keep
      AND poi_id = v_poi_keep
      AND region_id = v_region
  ) IS DISTINCT FROM 1
  OR (SELECT status FROM public.cities WHERE id = v_city_keep) IS DISTINCT FROM 'deleted_orphan' THEN
    RAISE EXCEPTION 'keepPOIs true non ha conservato i collegamenti.';
  END IF;
  BEGIN
    PERFORM public.delete_city_admin(v_city_keep, v_keep);
    RAISE EXCEPTION 'GR_SENTINEL second delete';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_sqlstate = RETURNED_SQLSTATE;
      IF v_message LIKE 'GR_SENTINEL%' THEN
        RAISE EXCEPTION 'La seconda cancellazione è stata accettata.';
      END IF;
      IF v_sqlstate IS DISTINCT FROM 'P0001' OR v_message NOT LIKE '%già eliminata%' THEN
        RAISE EXCEPTION 'Seconda cancellazione: % %', v_sqlstate, v_message;
      END IF;
  END;

  INSERT INTO public.sponsors (city_id, poi_id, status, pricing_version_id, start_date, end_date)
  VALUES
    (v_city_drop, v_poi_drop, 'approved', v_price_gold, current_date, current_date + 30),
    (v_city_drop, v_poi_drop, 'approved', v_price_local, current_date, current_date + 30);
  PERFORM public.delete_city_admin(v_city_drop, v_drop);
  IF EXISTS (SELECT 1 FROM public.pois WHERE id = v_poi_drop) THEN
    RAISE EXCEPTION 'keepPOIs false non ha rimosso il POI.';
  END IF;
  IF (
    SELECT count(*)
    FROM public.sponsors AS sponsor_row
    JOIN public.pricing_versions AS pricing_row ON pricing_row.id = sponsor_row.pricing_version_id
    JOIN public.plans AS plan_row ON plan_row.id = pricing_row.plan_id
    WHERE sponsor_row.city_id = v_city_drop
      AND plan_row.type = 'REGIONAL_ACTIVITY'
      AND sponsor_row.region_id = v_region
      AND sponsor_row.poi_id IS NULL
  ) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'Il Gold non ha conservato region_id dopo la rimozione del POI.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.sponsors AS sponsor_row
    JOIN public.pricing_versions AS pricing_row ON pricing_row.id = sponsor_row.pricing_version_id
    JOIN public.plans AS plan_row ON plan_row.id = pricing_row.plan_id
    WHERE sponsor_row.city_id = v_city_drop
      AND plan_row.type = 'LOCAL_ACTIVITY'
  ) OR (
    SELECT count(*)
    FROM public.sponsors AS sponsor_row
    JOIN public.pricing_versions AS pricing_row ON pricing_row.id = sponsor_row.pricing_version_id
    JOIN public.plans AS plan_row ON plan_row.id = pricing_row.plan_id
    WHERE sponsor_row.last_city_id = v_city_drop
      AND sponsor_row.city_id IS NULL
      AND plan_row.type = 'LOCAL_ACTIVITY'
  ) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'Lo sponsor locale non è stato scollegato nel ramo keepPOIs false.';
  END IF;
  IF (SELECT count(*) FROM public.pois WHERE city_id = v_city_drop) IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'È rimasto un POI sostitutivo.';
  END IF;
  IF (SELECT status FROM public.cities WHERE id = v_city_drop) IS DISTINCT FROM 'deleted_orphan'
     OR (SELECT deleted_at FROM public.cities WHERE id = v_city_drop) IS NULL THEN
    RAISE EXCEPTION 'keepPOIs false con Gold ancora collegato non ha lasciato la città in deleted_orphan.';
  END IF;

  INSERT INTO public.sponsors (city_id, status, pricing_version_id, start_date, end_date)
  VALUES (v_city_hard, 'approved', v_price_gold, current_date, current_date + 30)
  RETURNING id INTO v_gold;
  UPDATE public.sponsors SET city_id = v_city WHERE id = v_gold;
  IF (SELECT region_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_region THEN
    RAISE EXCEPTION 'Lo spostamento precedente all''hard-delete ha cambiato la regione.';
  END IF;
  PERFORM public.delete_city_admin(v_city_hard, v_drop);
  IF EXISTS (SELECT 1 FROM public.cities WHERE id = v_city_hard) THEN
    RAISE EXCEPTION 'La città senza riferimenti non è stata eliminata.';
  END IF;
  IF (SELECT region_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_region THEN
    RAISE EXCEPTION 'L''hard-delete ha cambiato la regione del Gold.';
  END IF;

  INSERT INTO public.user_visited_cities (city_id, user_id)
  VALUES (v_city_visit, v_admin);
  PERFORM public.delete_city_admin(v_city_visit, v_drop);
  IF (SELECT status FROM public.cities WHERE id = v_city_visit) IS DISTINCT FROM 'deleted_orphan'
     OR (SELECT count(*) FROM public.user_visited_cities WHERE city_id = v_city_visit) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'La visita non ha prodotto un soft-delete che conserva la riga.';
  END IF;

  INSERT INTO public.pois_staging (id, city_id, name, osm_id, coords_lat, coords_lng, processing_status)
  VALUES ('gr_stage_row', v_city_stage, 'GR stage', 'gr-osm', 0, 0, 'new');
  SELECT orphan_city_tag, status
  INTO v_tag_before, v_status_before
  FROM public.pois_staging AS staging_row
  JOIN public.cities AS city_row ON city_row.id = staging_row.city_id
  WHERE staging_row.id = 'gr_stage_row';
  BEGIN
    PERFORM public.delete_city_admin(v_city_stage, v_keep);
    IF (SELECT orphan_city_tag FROM public.pois_staging WHERE id = 'gr_stage_row') IS DISTINCT FROM 'GR Stage'
       OR (SELECT status FROM public.cities WHERE id = v_city_stage) IS DISTINCT FROM 'deleted_orphan' THEN
      RAISE EXCEPTION 'Il tag di staging non è nella stessa transazione della cancellazione.';
    END IF;
    RAISE EXCEPTION 'GR_ROLLBACK_STAGING';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
      IF v_message LIKE 'Il tag di staging%' THEN
        RAISE;
      END IF;
      IF v_message IS DISTINCT FROM 'GR_ROLLBACK_STAGING' THEN
        RAISE EXCEPTION 'Rollback staging interrotto da un altro errore: %', v_message;
      END IF;
  END;
  IF (SELECT orphan_city_tag FROM public.pois_staging WHERE id = 'gr_stage_row') IS DISTINCT FROM v_tag_before
     OR (SELECT status FROM public.cities WHERE id = v_city_stage) IS DISTINCT FROM v_status_before THEN
    RAISE EXCEPTION 'Il rollback non ha annullato tag e soft-delete.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  PERFORM set_config('request.jwt.claims', '{}', true);
  BEGIN
    PERFORM public.delete_city_admin(v_city, v_keep);
    RAISE EXCEPTION 'GR_SENTINEL anon';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_sqlstate = RETURNED_SQLSTATE;
      IF v_message LIKE 'GR_SENTINEL%' THEN
        RAISE EXCEPTION 'La chiamata senza utente è stata accettata.';
      END IF;
      IF v_sqlstate = '42501' THEN
        RAISE EXCEPTION 'La chiamata senza utente ha ricevuto il diniego EXECUTE, non il rifiuto per identità assente.';
      END IF;
      IF v_message NOT LIKE '%Autenticazione richiesta%' THEN
        RAISE EXCEPTION 'Chiamata anonima: % %', v_sqlstate, v_message;
      END IF;
  END;
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', v_admin::text, 'role', 'authenticated')::text,
    true
  );

  -- authenticated può eseguire delete_city_admin. Il corpo chiama assert_td_admin_all
  -- prima di ogni modifica. Un 42501 qui non dimostra quel controllo.
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', v_plain::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config(
      'request.jwt.claims',
      json_build_object('sub', v_plain::text, 'role', 'authenticated')::text,
      true
    );
    EXECUTE 'SET LOCAL ROLE authenticated';
    BEGIN
      PERFORM public.delete_city_admin(v_city, v_keep);
      RAISE EXCEPTION 'GR_SENTINEL plain delete';
    EXCEPTION
      WHEN insufficient_privilege THEN
        RAISE EXCEPTION 'delete_city_admin non è stato invocato: il diniego EXECUTE non prova il controllo amministrativo interno.';
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_sqlstate = RETURNED_SQLSTATE;
        IF v_message LIKE 'GR_SENTINEL%' THEN
          RAISE EXCEPTION 'Un authenticated non amministratore ha eseguito delete_city_admin.';
        END IF;
        IF v_sqlstate = '42501' THEN
          RAISE EXCEPTION 'delete_city_admin ha risposto 42501: non è il controllo amministrativo interno.';
        END IF;
        IF v_message LIKE '%Autenticazione richiesta%' THEN
          RAISE EXCEPTION 'La chiamata autenticata non amministrativa è stata trattata come priva di identità.';
        END IF;
        IF v_message NOT LIKE '%admin_all richiesto%' THEN
          RAISE EXCEPTION 'Chiamata autenticata non amministrativa: % %', v_sqlstate, v_message;
        END IF;
    END;
    RAISE EXCEPTION 'GR_RESET_PLAIN_ADMIN';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
      IF v_message IS DISTINCT FROM 'GR_RESET_PLAIN_ADMIN' THEN
        RAISE;
      END IF;
  END;
  IF (
    SELECT count(*)
    FROM public.sponsors
    WHERE id = v_local
      AND city_id = v_city
      AND last_city_id IS NULL
  ) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'delete_city_admin senza admin_all ha modificato lo sponsor locale.';
  END IF;

  -- Senza USAGE il 42501 può essere lo schema. Senza assenza di EXECUTE può essere il corpo.
  -- Il frame del contesto è solo una protezione aggiuntiva: format_procedure può qualificare public.
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', v_plain::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config(
      'request.jwt.claims',
      json_build_object('sub', v_plain::text, 'role', 'authenticated')::text,
      true
    );
    EXECUTE 'SET LOCAL ROLE authenticated';
    IF current_user IS DISTINCT FROM 'authenticated' THEN
      RAISE EXCEPTION 'Il ruolo effettivo non è authenticated: il diniego EXECUTE non è attribuibile.';
    END IF;
    IF has_function_privilege(
      'authenticated',
      'public.handle_city_deleted_for_sponsors(text)',
      'EXECUTE'
    ) THEN
      RAISE EXCEPTION
        'authenticated ha EXECUTE su handle_city_deleted_for_sponsors: un 42501 può nascere nel corpo e non prova il diniego.';
    END IF;
    IF NOT has_schema_privilege('authenticated', 'public', 'USAGE') THEN
      RAISE EXCEPTION
        'authenticated non ha USAGE sullo schema public: un 42501 non è attribuibile al diniego EXECUTE su handle_city_deleted_for_sponsors.';
    END IF;
    BEGIN
      PERFORM public.handle_city_deleted_for_sponsors(v_city);
      RAISE EXCEPTION 'GR_SENTINEL handle authenticated';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS
          v_message = MESSAGE_TEXT,
          v_sqlstate = RETURNED_SQLSTATE,
          v_context = PG_EXCEPTION_CONTEXT;
        IF v_message LIKE 'GR_SENTINEL%' THEN
          RAISE EXCEPTION 'Un authenticated non amministratore ha eseguito handle_city_deleted_for_sponsors.';
        END IF;
        IF v_sqlstate IS DISTINCT FROM '42501' THEN
          RAISE EXCEPTION
            'Rifiuto distinto dal diniego EXECUTE (42501): % %',
            v_sqlstate, v_message;
        END IF;
        IF v_context ~ '(function|funzione PL/pgSQL)[[:space:]]+(public\.)?handle_city_deleted_for_sponsors' THEN
          RAISE EXCEPTION
            '42501 nel frame di handle_city_deleted_for_sponsors: non è il diniego EXECUTE. %',
            v_message;
        END IF;
        v_execute_denied := true;
    END;
    IF NOT v_execute_denied THEN
      RAISE EXCEPTION 'authenticated non ha ricevuto il diniego EXECUTE su handle_city_deleted_for_sponsors.';
    END IF;
    RAISE EXCEPTION 'GR_RESET_ROLE';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
      IF v_message IS DISTINCT FROM 'GR_RESET_ROLE' THEN
        RAISE;
      END IF;
  END;
  IF (
    SELECT count(*)
    FROM public.sponsors
    WHERE id = v_local
      AND city_id = v_city
      AND last_city_id IS NULL
  ) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'handle_city_deleted_for_sponsors ha scollegato uno sponsor senza autorizzazione.';
  END IF;

  INSERT INTO public.sponsors (city_id, status, pricing_version_id, start_date, end_date)
  VALUES (v_city_other, 'approved', v_price_local, current_date, current_date + 30)
  RETURNING id INTO v_local;
  PERFORM public.delete_city_admin(v_city_other, v_drop);
  IF (
    SELECT count(*)
    FROM public.sponsors
    WHERE id = v_local
      AND city_id IS NULL
      AND last_city_id = v_city_other
  ) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'Il percorso amministrativo non ha scollegato lo sponsor locale.';
  END IF;

  v_status_before := (SELECT status FROM public.cities WHERE id = v_city);
  v_city_sponsor_count := (
    SELECT count(*) FROM public.sponsors WHERE city_id = v_city OR last_city_id = v_city
  );
  v_city_poi_count := (SELECT count(*) FROM public.pois WHERE city_id = v_city);
  SELECT city_id, region_id, poi_id
  INTO v_gold_city, v_gold_region, v_gold_poi
  FROM public.sponsors
  WHERE id = v_gold;
  SELECT trigger_info.tgfoid, trigger_info.tgenabled, pg_get_triggerdef(trigger_info.oid)
  INTO v_trigger_fn, v_enabled_before, v_trigger_def
  FROM pg_trigger AS trigger_info
  WHERE trigger_info.tgrelid = 'public.photo_submissions'::regclass
    AND trigger_info.tgname = 'on_photo_approved_update'
    AND NOT trigger_info.tgisinternal;
  IF v_trigger_fn IS NULL OR v_trigger_def IS NULL OR v_enabled_before IS NULL THEN
    RAISE EXCEPTION 'Definizione originaria di on_photo_approved_update assente.';
  END IF;
  BEGIN
    -- Queste istruzioni DDL non sono state eseguite su PostgreSQL in questa attività.
    CREATE FUNCTION public.gr_contract_wrong_photo_trigger()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $wrong$
    BEGIN
      RETURN NEW;
    END;
    $wrong$;
    DROP TRIGGER on_photo_approved_update ON public.photo_submissions;
    CREATE TRIGGER on_photo_approved_update
      AFTER UPDATE ON public.photo_submissions
      FOR EACH ROW
      WHEN (NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved')
      EXECUTE FUNCTION public.gr_contract_wrong_photo_trigger();
    BEGIN
      PERFORM public.delete_city_admin(v_city, v_keep);
      RAISE EXCEPTION 'GR_SENTINEL wrong trigger';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_sqlstate = RETURNED_SQLSTATE;
        IF v_message LIKE 'GR_SENTINEL%' THEN
          RAISE EXCEPTION 'Il preflight ha accettato un trigger associato a una funzione diversa.';
        END IF;
        IF v_sqlstate IS DISTINCT FROM 'P0001'
           OR v_message IS DISTINCT FROM 'on_photo_approved_update non è associato a award_xp_for_action.' THEN
          RAISE EXCEPTION 'Preflight funzione diversa: % %', v_sqlstate, v_message;
        END IF;
    END;
    IF (SELECT status FROM public.cities WHERE id = v_city) IS DISTINCT FROM v_status_before
       OR (SELECT deleted_at FROM public.cities WHERE id = v_city) IS NOT NULL
       OR (SELECT count(*) FROM public.pois WHERE city_id = v_city) IS DISTINCT FROM v_city_poi_count
       OR (SELECT count(*) FROM public.sponsors WHERE city_id = v_city OR last_city_id = v_city)
            IS DISTINCT FROM v_city_sponsor_count
       OR (SELECT city_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_gold_city
       OR (SELECT region_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_gold_region
       OR (SELECT poi_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_gold_poi THEN
      RAISE EXCEPTION 'Il preflight ha lasciato modifiche su città, POI o sponsor.';
    END IF;
    RAISE EXCEPTION 'GR_RESTORE_TRIGGER';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
      IF v_message IS DISTINCT FROM 'GR_RESTORE_TRIGGER' THEN
        RAISE;
      END IF;
  END;
  IF (
    SELECT count(*)
    FROM pg_trigger AS trigger_info
    WHERE trigger_info.tgrelid = 'public.photo_submissions'::regclass
      AND trigger_info.tgname = 'on_photo_approved_update'
      AND NOT trigger_info.tgisinternal
      AND trigger_info.tgfoid IS NOT DISTINCT FROM v_trigger_fn
      AND trigger_info.tgenabled IS NOT DISTINCT FROM v_enabled_before
      AND pg_get_triggerdef(trigger_info.oid) IS NOT DISTINCT FROM v_trigger_def
  ) IS DISTINCT FROM 1
  OR to_regprocedure('public.gr_contract_wrong_photo_trigger()') IS NOT NULL
  OR (SELECT status FROM public.cities WHERE id = v_city) IS DISTINCT FROM v_status_before THEN
    RAISE EXCEPTION 'on_photo_approved_update non è tornato a definizione e abilitazione originarie, la funzione temporanea è rimasta, o la città è cambiata.';
  END IF;

  -- Concorrenza dei lock: non è riproducibile in questo DO. Servono due sessioni
  -- sullo stesso td_scratch_*. La prima tiene ROW EXCLUSIVE su sponsors, oppure
  -- ROW EXCLUSIVE su cities. La seconda esegue i due LOCK della migrazione.
  -- Atteso: nessuna attesa circolare. Se cities ha già ROW EXCLUSIVE, SHARE NOWAIT
  -- fallisce e la transazione della migrazione non lascia modifiche. Non eseguito.

  v_status_before := (SELECT status FROM public.cities WHERE id = v_city);
  FOR v_probe IN
    SELECT probe.rel, probe.tgname
    FROM (
      VALUES
        ('public.photo_submissions'::regclass, 'on_photo_approved_update'),
        ('public.entity_image_assignments'::regclass, 'zzz_entity_image_assignments_sponsor_quota'),
        ('public.entity_image_history'::regclass, 'entity_image_history_append_only'),
        ('public.entity_image_history'::regclass, 'entity_image_history_deny_truncate'),
        ('public.reviews'::regclass, 'reviews_sync_poi_rating'),
        ('public.pois'::regclass, 'update_city_on_poi_change'),
        ('public.sponsors'::regclass, 'zzz_sponsors_assignment_fit'),
        ('public.sponsors'::regclass, 'trg_update_admin_notes_timestamp'),
        ('public.sponsors'::regclass, 'sponsors_region_coherence')
    ) AS probe(rel, tgname)
  LOOP
    IF (
      SELECT count(*)
      FROM pg_trigger AS trigger_info
      WHERE trigger_info.tgrelid = v_probe.rel
        AND trigger_info.tgname = v_probe.tgname
    ) IS DISTINCT FROM 1 THEN
      RAISE EXCEPTION 'Il trigger % sulla relazione % non è univoco.', v_probe.tgname, v_probe.rel::text;
    END IF;
    SELECT trigger_info.tgenabled
    INTO v_enabled_before
    FROM pg_trigger AS trigger_info
    WHERE trigger_info.tgrelid = v_probe.rel
      AND trigger_info.tgname = v_probe.tgname;
    IF v_enabled_before IS NULL OR v_enabled_before::text NOT IN ('O', 'A') THEN
      RAISE EXCEPTION 'Il trigger % non è abilitato in origine: il rifiuto non sarebbe attribuibile.', v_probe.tgname;
    END IF;
    BEGIN
      EXECUTE format('ALTER TABLE %s DISABLE TRIGGER %I', v_probe.rel::text, v_probe.tgname);
      IF (
        SELECT trigger_info.tgenabled::text
        FROM pg_trigger AS trigger_info
        WHERE trigger_info.tgrelid = v_probe.rel
          AND trigger_info.tgname = v_probe.tgname
      ) IS DISTINCT FROM 'D' THEN
        RAISE EXCEPTION 'DISABLE TRIGGER non ha messo % in stato D.', v_probe.tgname;
      END IF;
      BEGIN
        PERFORM public.delete_city_admin(v_city, v_keep);
        RAISE EXCEPTION 'GR_SENTINEL disabled trigger';
      EXCEPTION
        WHEN OTHERS THEN
          GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_sqlstate = RETURNED_SQLSTATE;
          IF v_message LIKE 'GR_SENTINEL%' THEN
            RAISE EXCEPTION 'Il preflight ha accettato il trigger disabilitato %.', v_probe.tgname;
          END IF;
          IF v_sqlstate IS DISTINCT FROM 'P0001'
             OR v_message IS DISTINCT FROM v_probe.tgname || ' non è abilitato.' THEN
            RAISE EXCEPTION 'Il rifiuto non è il preflight del trigger %: % %', v_probe.tgname, v_sqlstate, v_message;
          END IF;
      END;
      IF (SELECT status FROM public.cities WHERE id = v_city) IS DISTINCT FROM v_status_before
         OR (SELECT deleted_at FROM public.cities WHERE id = v_city) IS NOT NULL
         OR (SELECT count(*) FROM public.pois WHERE city_id = v_city) IS DISTINCT FROM v_city_poi_count
         OR (SELECT count(*) FROM public.sponsors WHERE city_id = v_city OR last_city_id = v_city)
              IS DISTINCT FROM v_city_sponsor_count
         OR (SELECT city_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_gold_city
         OR (SELECT region_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_gold_region
         OR (SELECT poi_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_gold_poi THEN
        RAISE EXCEPTION 'Il trigger disabilitato % ha lasciato modifiche su città, POI o sponsor.', v_probe.tgname;
      END IF;
      RAISE EXCEPTION 'GR_RESTORE_ENABLED';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
        IF v_message IS DISTINCT FROM 'GR_RESTORE_ENABLED' THEN
          RAISE;
        END IF;
    END;
    IF (
      SELECT trigger_info.tgenabled
      FROM pg_trigger AS trigger_info
      WHERE trigger_info.tgrelid = v_probe.rel
        AND trigger_info.tgname = v_probe.tgname
    ) IS DISTINCT FROM v_enabled_before THEN
      RAISE EXCEPTION 'Il trigger % non è tornato allo stato originario.', v_probe.tgname;
    END IF;
  END LOOP;

  v_status_before := (SELECT status FROM public.cities WHERE id = v_city);
  FOR v_probe IN
    SELECT probe.rel, probe.tgname
    FROM (
      VALUES
        ('public.photo_submissions'::regclass, 'on_photo_approved_update'),
        ('public.entity_image_assignments'::regclass, 'zzz_entity_image_assignments_sponsor_quota'),
        ('public.entity_image_history'::regclass, 'entity_image_history_append_only'),
        ('public.entity_image_history'::regclass, 'entity_image_history_deny_truncate'),
        ('public.reviews'::regclass, 'reviews_sync_poi_rating'),
        ('public.pois'::regclass, 'update_city_on_poi_change'),
        ('public.sponsors'::regclass, 'zzz_sponsors_assignment_fit'),
        ('public.sponsors'::regclass, 'trg_update_admin_notes_timestamp'),
        ('public.sponsors'::regclass, 'sponsors_region_coherence')
    ) AS probe(rel, tgname)
  LOOP
    IF (
      SELECT count(*)
      FROM pg_trigger AS trigger_info
      WHERE trigger_info.tgrelid = v_probe.rel
        AND trigger_info.tgname = v_probe.tgname
    ) IS DISTINCT FROM 1 THEN
      RAISE EXCEPTION 'Il trigger % sulla relazione % non è univoco.', v_probe.tgname, v_probe.rel::text;
    END IF;
    SELECT trigger_info.tgenabled
    INTO v_enabled_before
    FROM pg_trigger AS trigger_info
    WHERE trigger_info.tgrelid = v_probe.rel
      AND trigger_info.tgname = v_probe.tgname;
    IF v_enabled_before IS NULL OR v_enabled_before::text NOT IN ('O', 'A') THEN
      RAISE EXCEPTION 'Il trigger % non è abilitato in origine: il rifiuto non sarebbe attribuibile.', v_probe.tgname;
    END IF;
    BEGIN
      EXECUTE format('ALTER TABLE %s ENABLE REPLICA TRIGGER %I', v_probe.rel::text, v_probe.tgname);
      IF (
        SELECT trigger_info.tgenabled::text
        FROM pg_trigger AS trigger_info
        WHERE trigger_info.tgrelid = v_probe.rel
          AND trigger_info.tgname = v_probe.tgname
      ) IS DISTINCT FROM 'R' THEN
        RAISE EXCEPTION 'ENABLE REPLICA TRIGGER non ha messo % in stato R.', v_probe.tgname;
      END IF;
      BEGIN
        PERFORM public.delete_city_admin(v_city, v_keep);
        RAISE EXCEPTION 'GR_SENTINEL replica trigger';
      EXCEPTION
        WHEN OTHERS THEN
          GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_sqlstate = RETURNED_SQLSTATE;
          IF v_message LIKE 'GR_SENTINEL%' THEN
            RAISE EXCEPTION 'Il preflight ha accettato il trigger in replica %.', v_probe.tgname;
          END IF;
          IF v_sqlstate IS DISTINCT FROM 'P0001'
             OR v_message IS DISTINCT FROM v_probe.tgname || ' non è abilitato.' THEN
            RAISE EXCEPTION 'Il rifiuto non è il preflight del trigger in replica %: % %', v_probe.tgname, v_sqlstate, v_message;
          END IF;
      END;
      IF (SELECT status FROM public.cities WHERE id = v_city) IS DISTINCT FROM v_status_before
         OR (SELECT deleted_at FROM public.cities WHERE id = v_city) IS NOT NULL
         OR (SELECT count(*) FROM public.pois WHERE city_id = v_city) IS DISTINCT FROM v_city_poi_count
         OR (SELECT count(*) FROM public.sponsors WHERE city_id = v_city OR last_city_id = v_city)
              IS DISTINCT FROM v_city_sponsor_count
         OR (SELECT city_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_gold_city
         OR (SELECT region_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_gold_region
         OR (SELECT poi_id FROM public.sponsors WHERE id = v_gold) IS DISTINCT FROM v_gold_poi THEN
        RAISE EXCEPTION 'Il trigger in replica % ha lasciato modifiche su città, POI o sponsor.', v_probe.tgname;
      END IF;
      RAISE EXCEPTION 'GR_RESTORE_REPLICA';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
        IF v_message IS DISTINCT FROM 'GR_RESTORE_REPLICA' THEN
          RAISE;
        END IF;
    END;
    IF (
      SELECT trigger_info.tgenabled
      FROM pg_trigger AS trigger_info
      WHERE trigger_info.tgrelid = v_probe.rel
        AND trigger_info.tgname = v_probe.tgname
    ) IS DISTINCT FROM v_enabled_before THEN
      RAISE EXCEPTION 'Il trigger % non è tornato allo stato originario dopo la replica.', v_probe.tgname;
    END IF;
  END LOOP;

  INSERT INTO public.sponsors (city_id, poi_id, status, pricing_version_id, start_date, end_date)
  VALUES (v_city, v_poi_quota, 'approved', v_price_local, current_date, current_date + 30);

  FOR v_index IN 1..5 LOOP
    v_asset := gen_random_uuid();
    INSERT INTO public.media_assets (id, storage_bucket, storage_path, origin_type, is_placeholder, asset_status)
    VALUES (v_asset, 'public-media', 'gr/' || v_asset::text || '.jpg', 'sponsor', false, 'active');
    INSERT INTO public.entity_image_assignments (
      media_asset_id, entity_type, entity_id, city_id, assignment_role, assignment_status, is_current
    ) VALUES (
      v_asset, 'poi', v_poi_quota, v_city, 'gallery', 'active', true
    );
  END LOOP;
  IF (
    SELECT count(*)
    FROM public.entity_image_assignments AS assignment
    JOIN public.media_assets AS asset ON asset.id = assignment.media_asset_id
    WHERE assignment.entity_type = 'poi'
      AND assignment.entity_id = v_poi_quota
      AND assignment.is_current = true
      AND assignment.assignment_status = 'active'
      AND asset.origin_type = 'sponsor'
  ) IS DISTINCT FROM 5 THEN
    RAISE EXCEPTION 'Le assegnazioni sponsor valide del POI non sono cinque.';
  END IF;
  v_asset := gen_random_uuid();
  INSERT INTO public.media_assets (id, storage_bucket, storage_path, origin_type, is_placeholder, asset_status)
  VALUES (v_asset, 'public-media', 'gr/' || v_asset::text || '.jpg', 'sponsor', false, 'active');
  BEGIN
    INSERT INTO public.entity_image_assignments (
      media_asset_id, entity_type, entity_id, city_id, assignment_role, assignment_status, is_current
    ) VALUES (
      v_asset, 'poi', v_poi_quota, v_city, 'gallery', 'active', true
    );
    RAISE EXCEPTION 'GR_SENTINEL quota';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_sqlstate = RETURNED_SQLSTATE;
      IF v_message LIKE 'GR_SENTINEL%' THEN
        RAISE EXCEPTION 'La sesta assegnazione sponsor è stata accettata.';
      END IF;
      IF v_sqlstate IS DISTINCT FROM 'P0001' OR v_message NOT LIKE '%Quota sponsor superata%' THEN
        RAISE EXCEPTION 'Quota: % %', v_sqlstate, v_message;
      END IF;
  END;
  IF (
    SELECT count(*)
    FROM public.entity_image_assignments AS assignment
    JOIN public.media_assets AS asset ON asset.id = assignment.media_asset_id
    WHERE assignment.entity_type = 'poi'
      AND assignment.entity_id = v_poi_quota
      AND assignment.is_current = true
      AND assignment.assignment_status = 'active'
      AND asset.origin_type = 'sponsor'
  ) IS DISTINCT FROM 5 THEN
    RAISE EXCEPTION 'Il rifiuto della quota non ha lasciato cinque assegnazioni sponsor.';
  END IF;

  INSERT INTO public.entity_image_history (event_type)
  VALUES ('admin_note')
  RETURNING id INTO v_history;
  BEGIN
    UPDATE public.entity_image_history
    SET metadata = '{"changed":true}'::jsonb
    WHERE id = v_history;
    RAISE EXCEPTION 'GR_SENTINEL history update';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_sqlstate = RETURNED_SQLSTATE;
      IF v_message LIKE 'GR_SENTINEL%' THEN
        RAISE EXCEPTION 'Lo storico immagini ha accettato un UPDATE.';
      END IF;
      IF v_message IS DISTINCT FROM 'entity_image_history è append-only: UPDATE/DELETE non consentiti.' THEN
        RAISE EXCEPTION 'Storico UPDATE: % %', v_sqlstate, v_message;
      END IF;
  END;
  IF (SELECT count(*) FROM public.entity_image_history WHERE id = v_history) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'Lo storico immagini non ha conservato la riga dopo il rifiuto dell''UPDATE.';
  END IF;
  BEGIN
    DELETE FROM public.entity_image_history WHERE id = v_history;
    RAISE EXCEPTION 'GR_SENTINEL history delete';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_sqlstate = RETURNED_SQLSTATE;
      IF v_message LIKE 'GR_SENTINEL%' THEN
        RAISE EXCEPTION 'Lo storico immagini ha accettato un DELETE.';
      END IF;
      IF v_message IS DISTINCT FROM 'entity_image_history è append-only: UPDATE/DELETE non consentiti.' THEN
        RAISE EXCEPTION 'Storico DELETE: % %', v_sqlstate, v_message;
      END IF;
  END;
  IF (SELECT count(*) FROM public.entity_image_history WHERE id = v_history) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'Lo storico immagini non ha conservato la riga dopo il rifiuto del DELETE.';
  END IF;
  BEGIN
    TRUNCATE TABLE public.entity_image_history;
    RAISE EXCEPTION 'GR_SENTINEL history truncate';
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT, v_sqlstate = RETURNED_SQLSTATE;
      IF v_message LIKE 'GR_SENTINEL%' THEN
        RAISE EXCEPTION 'Lo storico immagini ha accettato un TRUNCATE.';
      END IF;
      IF v_message IS DISTINCT FROM 'entity_image_history è append-only: TRUNCATE non consentito.' THEN
        RAISE EXCEPTION 'Storico TRUNCATE: % %', v_sqlstate, v_message;
      END IF;
  END;
  IF (SELECT count(*) FROM public.entity_image_history WHERE id = v_history) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'Lo storico immagini non ha conservato la riga dopo il rifiuto del TRUNCATE.';
  END IF;
END;
$gold_contract$;

ROLLBACK;
