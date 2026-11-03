-- Visibilità pubblica, visite conservate, nove scelte di cancellazione città.
-- Non applicata al database remoto da questo intervento.
-- I file stanno in supabase/migrations. config.toml abilita [db.migrations]
-- con schema_paths vuoto. Il package è supabase 2.118.0. dist/supabase.js
-- avvia solo il binario: la funzione che applica un file non è nel repository.
-- Note pubbliche sulla 2.115 e sulla 2.116 descrivono una pipeline che non è
-- un blocco transazionale. Una nota Supabase dice che un COMMIT dentro il
-- file può lasciare le istruzioni già eseguite. Nessuna delle due è stata
-- riprodotta su questo binario 2.118.0. BEGIN e COMMIT restano e non
-- dimostrano l'atomicità. COMMIT è l'ultima istruzione: se una transazione
-- è già aperta, la chiude.

BEGIN;

-- GET /:cityId/details legge sei tabelle con il client service_role.
-- Il nome del ruolo non dimostra rolbypassrls. Se il ruolo manca o non
-- aggira la RLS, ci si ferma prima di ogni modifica. Non si altera il ruolo.
DO $int09_service_role_bypass$
DECLARE
  v_bypass boolean;
BEGIN
  SELECT rolbypassrls
  INTO v_bypass
  FROM pg_roles
  WHERE rolname = 'service_role';
  IF NOT FOUND OR v_bypass IS DISTINCT FROM true THEN
    RAISE EXCEPTION
      'service_role è assente da pg_roles oppure rolbypassrls non è true. Nessuna funzione, privilegio, policy o vincolo viene modificato.'
      USING ERRCODE = 'P0001';
  END IF;
END;
$int09_service_role_bypass$;

-- Policy restrittive, FK e PK delle visite, EXECUTE di authenticated.
-- Solo lettura del catalogo, prima di ogni modifica di questo file.
-- Il controllo che la RLS sia attiva resta dopo ENABLE ROW LEVEL SECURITY:
-- dipende da quell'ALTER.
DO $int09_before_policy_and_fk$
DECLARE
  v_def text;
  v_pk_count integer;
  v_pk_cols text[];
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_policy AS pol
    JOIN pg_class AS rel ON rel.oid = pol.polrelid
    JOIN pg_namespace AS namespace_info ON namespace_info.oid = rel.relnamespace
    WHERE namespace_info.nspname = 'public'
      AND rel.relname = ANY (ARRAY[
        'pois', 'shops', 'city_events', 'city_services',
        'city_guides', 'city_tour_operators', 'city_people'
      ])
      AND NOT pol.polpermissive
      AND pol.polcmd IN ('r', '*')
  ) THEN
    RAISE EXCEPTION
      'Una policy restrittiva di lettura sulle sette tabelle può negare la lettura pubblica. La migration si ferma prima di ogni modifica.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT pg_get_constraintdef(fk.oid)
  INTO v_def
  FROM pg_constraint AS fk
  JOIN pg_attribute AS source_att
    ON source_att.attrelid = fk.conrelid
   AND source_att.attnum = fk.conkey[1]
  JOIN pg_class AS target ON target.oid = fk.confrelid
  JOIN pg_namespace AS target_ns ON target_ns.oid = target.relnamespace
  JOIN pg_attribute AS target_att
    ON target_att.attrelid = fk.confrelid
   AND target_att.attnum = fk.confkey[1]
  WHERE fk.conname = 'user_visited_cities_city_id_fkey'
    AND fk.conrelid = 'public.user_visited_cities'::regclass
    AND fk.contype = 'f'
    AND fk.convalidated
    AND cardinality(fk.conkey) = 1
    AND cardinality(fk.confkey) = 1
    AND source_att.attname = 'city_id'
    AND source_att.attnotnull
    AND target_ns.nspname = 'public'
    AND target.relname = 'cities'
    AND target_att.attname = 'id'
    AND fk.confdeltype = 'c';
  IF to_regprocedure('public.is_td_admin(uuid)') IS NULL
     OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION
      'is_td_admin(uuid) o auth.uid() non è nel catalogo. Le policy autenticate non vengono create e nessuna policy viene eliminata.'
      USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.is_td_admin(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'auth.uid()', 'EXECUTE') THEN
    RAISE EXCEPTION
      'authenticated non può eseguire is_td_admin(uuid) o auth.uid(). Nessun privilegio viene concesso e nessuna policy viene eliminata.'
      USING ERRCODE = 'P0001';
  END IF;
  IF v_def IS NULL OR position('ON DELETE CASCADE' IN v_def) = 0 THEN
    RAISE EXCEPTION
      'user_visited_cities_city_id_fkey non è la foreign key validata di city_id verso cities.id ON DELETE CASCADE. Il vincolo non viene rimosso. Definizione: %',
      COALESCE(v_def, '(assente)')
      USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*)
  INTO v_pk_count
  FROM pg_constraint AS pk
  WHERE pk.conrelid = 'public.user_visited_cities'::regclass
    AND pk.contype = 'p';
  SELECT array_agg(att.attname::text ORDER BY key.ordinality)
  INTO v_pk_cols
  FROM pg_constraint AS pk
  CROSS JOIN LATERAL unnest(pk.conkey) WITH ORDINALITY AS key(attnum, ordinality)
  JOIN pg_attribute AS att
    ON att.attrelid = pk.conrelid
   AND att.attnum = key.attnum
   AND NOT att.attisdropped
  WHERE pk.conrelid = 'public.user_visited_cities'::regclass
    AND pk.contype = 'p';
  IF v_pk_count IS DISTINCT FROM 1
     OR v_pk_cols IS DISTINCT FROM ARRAY['user_id', 'city_id']::text[] THEN
    RAISE EXCEPTION
      'La chiave primaria di user_visited_cities non è esattamente (user_id, city_id). Il vincolo non viene rimosso. Colonne: %.',
      COALESCE(v_pk_cols::text, '(assente)')
      USING ERRCODE = 'P0001';
  END IF;
END;
$int09_before_policy_and_fk$;

-- Funzioni già nel catalogo. Non si concede EXECUTE.
-- Prima di ogni CREATE, REVOKE, GRANT, DROP e ALTER di questo file.
-- int09_parse_city_delete_options non è fra questi: questo file la ricrea
-- e il GRANT al proprietario di delete_city_admin resta dopo quel CREATE.
DO $int09_existing_execute$
DECLARE
  v_owner name;
  v_sig text;
  v_callee text;
  v_definer boolean;
BEGIN
  IF to_regprocedure('public.delete_city_admin(text,jsonb)') IS NULL THEN
    RAISE EXCEPTION
      'delete_city_admin non è nel catalogo. Nessuna policy viene eliminata.'
      USING ERRCODE = 'P0001';
  END IF;
  v_owner := NULL;
  SELECT owner_role.rolname
  INTO v_owner
  FROM pg_proc AS fn
  JOIN pg_roles AS owner_role ON owner_role.oid = fn.proowner
  WHERE fn.oid = 'public.delete_city_admin(text,jsonb)'::regprocedure;
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'delete_city_admin non ha un proprietario leggibile.'
      USING ERRCODE = 'P0001';
  END IF;
  FOREACH v_sig IN ARRAY ARRAY[
    'public.assert_td_admin_all()',
    'public.int09_revoke_photo_submission_assignments_for_city(text)',
    'public.delete_city_patron_gallery_photo_with_assignment(uuid)',
    'public.revoke_patron_primary_image_assignment(text)',
    'public.append_entity_image_history_trusted(text,uuid,uuid,text,text,text,text,text,public.image_asset_status,public.image_asset_status,uuid,text,text,boolean,jsonb)',
    'public.handle_city_deleted_for_sponsors(text)',
    'public.delete_city_person_with_image_cleanup(uuid)',
    'public.delete_poi_with_image_cleanup(text)'
  ]
  LOOP
    IF to_regprocedure(v_sig) IS NULL
       OR NOT has_function_privilege(v_owner, to_regprocedure(v_sig), 'EXECUTE') THEN
      RAISE EXCEPTION
        'Il proprietario di delete_city_admin (%) non può eseguire %. Nessun privilegio viene concesso e nessuna policy viene eliminata.',
        v_owner, v_sig
        USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- handle_city_deleted_for_sponsors non chiama altre funzioni: non è nel ciclo
  -- annidato. Il corpo è SECURITY DEFINER e l'UPDATE su sponsors è del suo
  -- proprietario. Se il catalogo non lo è, il ruolo effettivo sarebbe quello
  -- di delete_city_admin. Non si concede nulla.
  v_definer := NULL;
  SELECT fn.prosecdef
  INTO v_definer
  FROM pg_proc AS fn
  WHERE fn.oid = to_regprocedure('public.handle_city_deleted_for_sponsors(text)');
  IF v_definer IS DISTINCT FROM true THEN
    RAISE EXCEPTION
      'handle_city_deleted_for_sponsors(text) non è SECURITY DEFINER nel catalogo. L''UPDATE su sponsors non è attribuito al suo proprietario. Nessun privilegio viene concesso e nessuna policy viene eliminata.'
      USING ERRCODE = 'P0001';
  END IF;
  -- delete_city_admin chiama delete_city_patron_gallery_photo_with_assignment.
  -- Quella funzione, SECURITY DEFINER, chiama revoke_patron_gallery_image_assignment.
  -- Il controllo è sull'owner del chiamante, senza concedere EXECUTE.
  IF to_regprocedure('public.delete_city_patron_gallery_photo_with_assignment(uuid)') IS NULL
     OR to_regprocedure('public.revoke_patron_gallery_image_assignment(uuid)') IS NULL THEN
    RAISE EXCEPTION
      'delete_city_patron_gallery_photo_with_assignment(uuid) o revoke_patron_gallery_image_assignment(uuid) non è nel catalogo. Nessun privilegio viene concesso e nessuna policy viene eliminata.'
      USING ERRCODE = 'P0001';
  END IF;
  v_owner := NULL;
  v_definer := NULL;
  SELECT owner_role.rolname, fn.prosecdef
  INTO v_owner, v_definer
  FROM pg_proc AS fn
  JOIN pg_roles AS owner_role ON owner_role.oid = fn.proowner
  WHERE fn.oid = 'public.delete_city_patron_gallery_photo_with_assignment(uuid)'::regprocedure;
  IF v_definer IS DISTINCT FROM true OR v_owner IS NULL THEN
    RAISE EXCEPTION
      'delete_city_patron_gallery_photo_with_assignment(uuid) non è SECURITY DEFINER nel catalogo o non ha un proprietario leggibile. Il controllo non usa un ruolo diverso dal proprietario e nessun privilegio viene concesso.'
      USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_function_privilege(
       v_owner,
       'public.revoke_patron_gallery_image_assignment(uuid)',
       'EXECUTE'
     ) THEN
    RAISE EXCEPTION
      'Il proprietario di delete_city_patron_gallery_photo_with_assignment (%) non può eseguire revoke_patron_gallery_image_assignment(uuid). Nessun privilegio viene concesso e nessuna policy viene eliminata.',
      COALESCE(v_owner, '(assente)')
      USING ERRCODE = 'P0001';
  END IF;
  -- In SECURITY DEFINER PostgreSQL controlla EXECUTE della funzione chiamata
  -- con il proprietario di quella che sta eseguendo. Il controllo sul
  -- proprietario di delete_city_admin non copre append_entity_image_history_trusted
  -- chiamata da un'altra funzione. Non si concede EXECUTE.
  FOR v_sig, v_callee IN
    SELECT caller_sig, callee_sig
    FROM (VALUES
      ('public.int09_revoke_photo_submission_assignments_for_city(text)', 'public.append_entity_image_history_trusted(text,uuid,uuid,text,text,text,text,text,public.image_asset_status,public.image_asset_status,uuid,text,text,boolean,jsonb)'),
      ('public.revoke_patron_gallery_image_assignment(uuid)', 'public.append_entity_image_history_trusted(text,uuid,uuid,text,text,text,text,text,public.image_asset_status,public.image_asset_status,uuid,text,text,boolean,jsonb)'),
      ('public.revoke_patron_primary_image_assignment(text)', 'public.append_entity_image_history_trusted(text,uuid,uuid,text,text,text,text,text,public.image_asset_status,public.image_asset_status,uuid,text,text,boolean,jsonb)'),
      ('public.delete_poi_with_image_cleanup(text)', 'public.append_entity_image_history_trusted(text,uuid,uuid,text,text,text,text,text,public.image_asset_status,public.image_asset_status,uuid,text,text,boolean,jsonb)'),
      ('public.delete_city_person_with_image_cleanup(uuid)', 'public.append_entity_image_history_trusted(text,uuid,uuid,text,text,text,text,text,public.image_asset_status,public.image_asset_status,uuid,text,text,boolean,jsonb)'),
      ('public.append_entity_image_history_trusted(text,uuid,uuid,text,text,text,text,text,public.image_asset_status,public.image_asset_status,uuid,text,text,boolean,jsonb)', 'auth.uid()'),
      ('public.delete_city_patron_gallery_photo_with_assignment(uuid)', 'public.is_service_role()'),
      ('public.delete_city_patron_gallery_photo_with_assignment(uuid)', 'public.is_td_admin(uuid)'),
      ('public.delete_city_patron_gallery_photo_with_assignment(uuid)', 'auth.uid()'),
      ('public.revoke_patron_gallery_image_assignment(uuid)', 'public.is_service_role()'),
      ('public.revoke_patron_gallery_image_assignment(uuid)', 'public.is_td_admin(uuid)'),
      ('public.revoke_patron_gallery_image_assignment(uuid)', 'auth.uid()'),
      ('public.revoke_patron_primary_image_assignment(text)', 'public.is_service_role()'),
      ('public.revoke_patron_primary_image_assignment(text)', 'public.is_td_admin(uuid)'),
      ('public.revoke_patron_primary_image_assignment(text)', 'auth.uid()'),
      ('public.delete_poi_with_image_cleanup(text)', 'public.is_service_role()'),
      ('public.delete_poi_with_image_cleanup(text)', 'public.is_td_admin(uuid)'),
      ('public.delete_poi_with_image_cleanup(text)', 'auth.uid()'),
      ('public.delete_city_person_with_image_cleanup(uuid)', 'public.is_service_role()'),
      ('public.delete_city_person_with_image_cleanup(uuid)', 'public.is_td_admin(uuid)'),
      ('public.delete_city_person_with_image_cleanup(uuid)', 'auth.uid()')
    ) AS nested_call(caller_sig, callee_sig)
  LOOP
    IF to_regprocedure(v_sig) IS NULL OR to_regprocedure(v_callee) IS NULL THEN
      RAISE EXCEPTION
        'Chiamata annidata assente dal catalogo: % chiama %. Nessun privilegio viene concesso e nessuna policy viene eliminata.',
        v_sig, v_callee
        USING ERRCODE = 'P0001';
    END IF;
    v_owner := NULL;
    v_definer := NULL;
    SELECT owner_role.rolname, fn.prosecdef
    INTO v_owner, v_definer
    FROM pg_proc AS fn
    JOIN pg_roles AS owner_role ON owner_role.oid = fn.proowner
    WHERE fn.oid = to_regprocedure(v_sig);
    IF v_definer IS DISTINCT FROM true OR v_owner IS NULL THEN
      RAISE EXCEPTION
        '% non è SECURITY DEFINER nel catalogo o non ha un proprietario leggibile. L''EXECUTE della funzione chiamata non viene attribuito a un altro ruolo e nessun privilegio viene concesso.',
        v_sig
        USING ERRCODE = 'P0001';
    END IF;
    IF NOT has_function_privilege(v_owner, to_regprocedure(v_callee), 'EXECUTE') THEN
      RAISE EXCEPTION
        'Il proprietario di % (%) non può eseguire %. Il controllo è sul proprietario del chiamante SECURITY DEFINER. Nessun privilegio viene concesso e nessuna policy viene eliminata.',
        v_sig,
        COALESCE(v_owner, '(assente)'),
        v_callee
        USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  v_definer := NULL;
  SELECT fn.prosecdef
  INTO v_definer
  FROM pg_proc AS fn
  WHERE fn.oid = to_regprocedure('public.is_td_admin(uuid)');
  IF v_definer IS DISTINCT FROM true THEN
    RAISE EXCEPTION
      'is_td_admin(uuid) non è SECURITY DEFINER nel catalogo. Il SELECT su profiles non è attribuito al suo proprietario. Nessun privilegio viene concesso e nessuna policy viene eliminata.'
      USING ERRCODE = 'P0001';
  END IF;
  v_owner := NULL;
  v_definer := NULL;
  SELECT owner_role.rolname, fn.prosecdef
  INTO v_owner, v_definer
  FROM pg_proc AS fn
  JOIN pg_roles AS owner_role ON owner_role.oid = fn.proowner
  WHERE fn.oid = 'public.assert_td_admin_all()'::regprocedure;
  IF v_definer IS DISTINCT FROM true OR v_owner IS NULL THEN
    RAISE EXCEPTION
      'assert_td_admin_all() non è SECURITY DEFINER nel catalogo o non ha un proprietario leggibile. Nessun privilegio viene concesso e nessuna policy viene eliminata.'
      USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.is_service_role()') IS NULL
     OR NOT has_function_privilege(v_owner, 'public.is_service_role()', 'EXECUTE')
     OR NOT has_function_privilege(v_owner, 'auth.uid()', 'EXECUTE') THEN
    RAISE EXCEPTION
      'Il proprietario di assert_td_admin_all non può eseguire is_service_role() o auth.uid(). Nessun privilegio viene concesso e nessuna policy viene eliminata.'
      USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.relink_orphaned_city_content(text)') IS NULL THEN
    RAISE EXCEPTION
      'relink_orphaned_city_content non è nel catalogo. Nessuna policy viene eliminata.'
      USING ERRCODE = 'P0001';
  END IF;
  v_owner := NULL;
  v_definer := NULL;
  SELECT owner_role.rolname, fn.prosecdef
  INTO v_owner, v_definer
  FROM pg_proc AS fn
  JOIN pg_roles AS owner_role ON owner_role.oid = fn.proowner
  WHERE fn.oid = 'public.relink_orphaned_city_content(text)'::regprocedure;
  IF v_definer IS DISTINCT FROM true OR v_owner IS NULL THEN
    RAISE EXCEPTION
      'relink_orphaned_city_content(text) non è SECURITY DEFINER nel catalogo o non ha un proprietario leggibile. Nessun privilegio viene concesso e nessuna policy viene eliminata.'
      USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_function_privilege(v_owner, 'public.assert_td_admin_all()', 'EXECUTE') THEN
    RAISE EXCEPTION
      'Il proprietario di relink_orphaned_city_content (%) non può eseguire assert_td_admin_all(). Nessun privilegio viene concesso. REVOKE FROM PUBLIC non revoca una concessione diretta già presente.',
      COALESCE(v_owner, '(assente)')
      USING ERRCODE = 'P0001';
  END IF;
END;
$int09_existing_execute$;

-- Prima di CREATE OR REPLACE. Su una funzione già presente CREATE OR REPLACE
-- non cambia proprietario né privilegi: si verifica quel proprietario, e che
-- la sessione possa sostituirla. Se la funzione non c'è, il proprietario sarà
-- current_user: si verificano CREATE sullo schema, SELECT e RLS di quel ruolo,
-- senza presumere che possa leggere public.cities. Se il catalogo non basta,
-- ci si ferma. Nessun privilegio viene concesso e nessun proprietario viene
-- cambiato. BEGIN e COMMIT non dimostrano l'annullamento di un CREATE già eseguito.
DO $int09_visibility_owner$
DECLARE
  v_fn oid;
  v_owner oid;
  v_owner_name name;
  v_bypass boolean;
  v_super boolean;
  v_table_owner oid;
  v_rls boolean;
  v_force boolean;
  v_allowed boolean;
BEGIN
  v_table_owner := NULL;
  v_rls := NULL;
  v_force := NULL;
  SELECT rel.relowner, rel.relrowsecurity, rel.relforcerowsecurity
  INTO v_table_owner, v_rls, v_force
  FROM pg_class AS rel
  JOIN pg_namespace AS namespace_info ON namespace_info.oid = rel.relnamespace
  WHERE namespace_info.nspname = 'public'
    AND rel.relname = 'cities';
  IF v_table_owner IS NULL OR v_rls IS NULL OR v_force IS NULL THEN
    RAISE EXCEPTION
      'public.cities non ha proprietario o flag RLS leggibili. city_is_publicly_visible non viene creata né sostituita. Nessun privilegio viene concesso.'
      USING ERRCODE = 'P0001';
  END IF;

  v_fn := to_regprocedure('public.city_is_publicly_visible(text)');
  IF v_fn IS NOT NULL THEN
    v_owner := NULL;
    v_owner_name := NULL;
    v_bypass := NULL;
    v_super := NULL;
    SELECT fn.proowner, owner_role.rolname, owner_role.rolbypassrls, owner_role.rolsuper
    INTO v_owner, v_owner_name, v_bypass, v_super
    FROM pg_proc AS fn
    JOIN pg_roles AS owner_role ON owner_role.oid = fn.proowner
    WHERE fn.oid = v_fn;
    IF v_owner IS NULL
       OR v_owner_name IS NULL
       OR v_bypass IS NULL
       OR v_super IS NULL THEN
      RAISE EXCEPTION
        'city_is_publicly_visible è nel catalogo ma il proprietario o i suoi attributi non sono leggibili. Il corpo non viene sostituito e nessun privilegio viene concesso.'
        USING ERRCODE = 'P0001';
    END IF;
    v_allowed := pg_has_role(current_user, v_owner_name, 'USAGE');
    IF v_allowed IS DISTINCT FROM true THEN
      RAISE EXCEPTION
        'Il ruolo della sessione non risulta autorizzato a sostituire city_is_publicly_visible, di proprietà di %. Il corpo non viene sostituito e nessun privilegio viene concesso.',
        v_owner_name
        USING ERRCODE = 'P0001';
    END IF;
  ELSE
    v_owner := NULL;
    v_owner_name := NULL;
    v_bypass := NULL;
    v_super := NULL;
    SELECT creator.oid, creator.rolname, creator.rolbypassrls, creator.rolsuper
    INTO v_owner, v_owner_name, v_bypass, v_super
    FROM pg_roles AS creator
    WHERE creator.rolname = current_user;
    IF v_owner IS NULL
       OR v_owner_name IS NULL
       OR v_bypass IS NULL
       OR v_super IS NULL THEN
      RAISE EXCEPTION
        'city_is_publicly_visible è assente e current_user non è leggibile in pg_roles. La funzione non viene creata. Non si presume che il proprietario futuro possa leggere public.cities.'
        USING ERRCODE = 'P0001';
    END IF;
    v_allowed := has_schema_privilege(v_owner_name, 'public', 'CREATE');
    IF v_allowed IS DISTINCT FROM true THEN
      RAISE EXCEPTION
        'Il ruolo che creerebbe city_is_publicly_visible (%) non ha CREATE sullo schema public. La funzione non viene creata e nessun privilegio viene concesso.',
        v_owner_name
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF has_table_privilege(v_owner_name, 'public.cities'::regclass, 'SELECT') IS DISTINCT FROM true THEN
    RAISE EXCEPTION
      'Il proprietario effettivo o futuro di city_is_publicly_visible (%) non ha SELECT su public.cities. Nessun privilegio viene concesso e la funzione non viene creata o sostituita.',
      v_owner_name
      USING ERRCODE = 'P0001';
  END IF;
  IF v_rls AND NOT (
    v_bypass
    OR v_super
    OR (v_owner = v_table_owner AND NOT v_force)
  ) THEN
    RAISE EXCEPTION
      'Il proprietario effettivo o futuro di city_is_publicly_visible (%) è soggetto alla RLS di public.cities. La funzione non viene creata o sostituita e nessuna policy viene modificata.',
      v_owner_name
      USING ERRCODE = 'P0001';
  END IF;
END;
$int09_visibility_owner$;

CREATE OR REPLACE FUNCTION public.city_is_publicly_visible(p_city_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.cities c
    WHERE c.id = p_city_id
      AND c.status = 'published'
      AND c.deleted_at IS NULL
  );
$$;

REVOKE ALL ON FUNCTION public.city_is_publicly_visible(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.city_is_publicly_visible(text) TO anon, authenticated, service_role;

-- PUBLIC è l'OID 0. Vale anche se polroles è NULL o vuoto, e anche se 0
-- compare insieme ad altri ruoli: in quel caso la policy non è «solo di ruolo».
-- Il testo di pg_get_expr uguale a true segnala un predicato aperto. Un testo
-- diverso non dimostra che il predicato sia restrittivo: parentesi, OR e
-- ogni altra forma non letterale non si conservano.
-- SELECT:
--   nome documentato, solo PUBLIC, USING (true), senza WITH CHECK: si sostituisce;
--   stesso nome in altra forma, anche con ruoli accanto a PUBLIC: ci si ferma;
--   PUBLIC insieme ad altri ruoli: ci si ferma;
--   solo PUBLIC, oppure USING true o assente, se non è il nome documentato: ci si ferma;
--   SELECT il cui unico destinatario è service_role, letto da pg_roles: si lascia,
--   predicato compreso. Non è la lettura pubblica documentata;
--   ogni altra SELECT, anche di un solo ruolo e con testo diverso da true: ci si ferma.
-- ALL solo PUBLIC con USING true o assente: INSERT, UPDATE e DELETE, stessi
-- destinatari e stessi predicati. WITH CHECK assente resta il USING.
-- Un'ALL restrittiva non entra qui e ferma la migration prima dei DROP.
-- Un'ALL il cui unico destinatario è service_role, letto da pg_roles, si lascia
-- intera, qualunque siano USING e WITH CHECK.
-- Un'ALL con destinatari solo authenticated, service_role o entrambi, letti da
-- pg_roles, si lascia intera se USING è esattamente is_td_admin(auth.uid()) e
-- WITH CHECK è assente oppure è la stessa espressione. La riga non viene riscritta.
-- PUBLIC con USING true o assente viene divisa. Si lascia intera, senza
-- riscriverla, solo se è PUBLIC e ha una di queste forme del catalogo:
--   USING auth.role() = 'service_role'::text, anche fra parentesi, e WITH CHECK assente;
--   USING e WITH CHECK entrambi is_td_admin(auth.uid());
--   USING e WITH CHECK entrambi can_manage_shop(id).
-- PUBLIC insieme ad altri ruoli, anon, ogni altro ruolo e ogni altra espressione
-- fermano la migration.
CREATE OR REPLACE FUNCTION public.int09_select_policy_disposition(
  p_table text,
  p_name text,
  p_roles oid[],
  p_using text,
  p_check text
)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_expected text;
  v_has_public boolean;
  v_only_public boolean;
  v_service_role oid;
  v_only_service_role boolean;
BEGIN
  v_expected := CASE p_table
    WHEN 'pois' THEN 'Public read access for pois'
    WHEN 'shops' THEN 'Public Read Shops'
    WHEN 'city_events' THEN 'city_events_public_read'
    WHEN 'city_services' THEN 'city_services_public_read'
    WHEN 'city_guides' THEN 'Public Read Guides'
    WHEN 'city_tour_operators' THEN 'Public Read Operators'
    WHEN 'city_people' THEN 'city_people_public_read'
    ELSE NULL
  END;
  v_has_public := p_roles IS NULL
    OR coalesce(cardinality(p_roles), 0) = 0
    OR 0 = ANY (p_roles);
  v_only_public := p_roles IS NULL
    OR coalesce(cardinality(p_roles), 0) = 0
    OR NOT EXISTS (
      SELECT 1
      FROM unnest(p_roles) AS role_oid
      WHERE role_oid IS DISTINCT FROM 0
    );
  IF p_name IS NOT DISTINCT FROM v_expected
     AND v_only_public
     AND p_using IS NOT NULL
     AND lower(btrim(p_using)) = 'true'
     AND p_check IS NULL THEN
    RETURN 'replace';
  END IF;
  IF p_name IS NOT DISTINCT FROM v_expected THEN
    RAISE EXCEPTION
      'Policy SELECT % su % è la lettura pubblica documentata ma non è solo PUBLIC USING (true) senza WITH CHECK. Non viene eliminata. USING %.',
      COALESCE(p_name, '(senza nome)'),
      p_table,
      COALESCE(p_using, '(assente)');
  END IF;
  IF v_has_public AND NOT v_only_public THEN
    RAISE EXCEPTION
      'Policy SELECT % su % include PUBLIC insieme ad altri destinatari. Non è una policy solo di ruolo e non viene eliminata. USING %.',
      COALESCE(p_name, '(senza nome)'),
      p_table,
      COALESCE(p_using, '(assente)');
  END IF;
  SELECT oid
  INTO v_service_role
  FROM pg_roles
  WHERE rolname = 'service_role';
  v_only_service_role := v_service_role IS NOT NULL
    AND p_roles IS NOT NULL
    AND coalesce(cardinality(p_roles), 0) > 0
    AND NOT EXISTS (
      SELECT 1
      FROM unnest(p_roles) AS role_oid
      WHERE role_oid IS DISTINCT FROM v_service_role
    );
  IF v_only_service_role THEN
    RETURN 'keep';
  END IF;
  IF v_has_public OR p_using IS NULL OR lower(btrim(p_using)) = 'true' THEN
    RAISE EXCEPTION
      'Policy SELECT % su % è una lettura permissiva aperta e non è fra quelle da sostituire. Non viene eliminata. USING %.',
      COALESCE(p_name, '(senza nome)'),
      p_table,
      COALESCE(p_using, '(assente)');
  END IF;
  RAISE EXCEPTION
    'Policy SELECT % su % ha un predicato non dimostrato. Un testo diverso da true non basta a conservarla. Non viene eliminata. USING %.',
    COALESCE(p_name, '(senza nome)'),
    p_table,
    COALESCE(p_using, '(assente)');
END;
$$;

DROP FUNCTION IF EXISTS public.int09_close_public_entity_reads(text[]);
DROP FUNCTION IF EXISTS public.int09_assert_all_policy_select_replaced(text, text, oid[], text);
CREATE FUNCTION public.int09_assert_all_policy_select_replaced(
  p_table text,
  p_name text,
  p_roles oid[],
  p_using text,
  p_check text
)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_has_public boolean;
  v_only_public boolean;
  v_service_role oid;
  v_only_service_role boolean;
  v_authenticated oid;
  v_only_session_roles boolean;
  v_using_text text;
  v_check_text text;
BEGIN
  v_has_public := p_roles IS NULL
    OR coalesce(cardinality(p_roles), 0) = 0
    OR 0 = ANY (p_roles);
  v_only_public := p_roles IS NULL
    OR coalesce(cardinality(p_roles), 0) = 0
    OR NOT EXISTS (
      SELECT 1
      FROM unnest(p_roles) AS role_oid
      WHERE role_oid IS DISTINCT FROM 0
    );
  SELECT oid
  INTO v_service_role
  FROM pg_roles
  WHERE rolname = 'service_role';
  v_only_service_role := v_service_role IS NOT NULL
    AND p_roles IS NOT NULL
    AND coalesce(cardinality(p_roles), 0) > 0
    AND NOT EXISTS (
      SELECT 1
      FROM unnest(p_roles) AS role_oid
      WHERE role_oid IS DISTINCT FROM v_service_role
    );
  IF v_only_public AND (p_using IS NULL OR lower(btrim(p_using)) = 'true') THEN
    RETURN 'split';
  END IF;
  IF v_has_public AND NOT v_only_public THEN
    RAISE EXCEPTION
      'Policy ALL % su % include PUBLIC insieme ad altri destinatari. Non viene ricostruita né trattata come policy solo di ruolo. USING %.',
      p_name,
      p_table,
      COALESCE(p_using, '(assente)');
  END IF;
  IF v_only_service_role THEN
    RETURN 'keep';
  END IF;
  SELECT oid
  INTO v_authenticated
  FROM pg_roles
  WHERE rolname = 'authenticated';
  v_only_session_roles := v_authenticated IS NOT NULL
    AND p_roles IS NOT NULL
    AND coalesce(cardinality(p_roles), 0) > 0
    AND NOT v_has_public
    AND NOT EXISTS (
      SELECT 1
      FROM unnest(p_roles) AS role_oid
      WHERE role_oid IS DISTINCT FROM v_authenticated
        AND role_oid IS DISTINCT FROM v_service_role
    );
  v_using_text := lower(btrim(p_using));
  v_check_text := lower(btrim(p_check));
  IF v_only_session_roles
     AND v_using_text = 'is_td_admin(auth.uid())'
     AND (p_check IS NULL OR v_check_text = v_using_text) THEN
    RETURN 'keep';
  END IF;
  IF v_only_public
     AND p_check IS NULL
     AND v_using_text IN (
       'auth.role() = ''service_role''::text',
       '(auth.role() = ''service_role''::text)'
     ) THEN
    RETURN 'keep';
  END IF;
  IF v_only_public
     AND v_using_text = 'is_td_admin(auth.uid())'
     AND v_check_text = v_using_text THEN
    RETURN 'keep';
  END IF;
  IF v_only_public
     AND v_using_text = 'can_manage_shop(id)'
     AND v_check_text = v_using_text THEN
    RETURN 'keep';
  END IF;
  RAISE EXCEPTION
    'Policy ALL % su % non è ricostruibile: PUBLIC con USING diverso da true, oppure destinatari che non sono il solo service_role. Un predicato diverso da true non dimostra che sia restrittivo. Non viene modificata. USING %.',
    p_name,
    p_table,
    COALESCE(p_using, '(assente)');
END;
$$;

CREATE OR REPLACE FUNCTION public.int09_close_public_entity_reads(p_tables text[])
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pol record;
  v_roles text;
  v_using text;
  v_check text;
  v_unresolved integer;
  v_names text[] := ARRAY[NULL, NULL, NULL];
  v_suffixes text[] := ARRAY['ins', 'upd', 'del'];
  v_i integer;
  v_n integer;
  v_candidate text;
  v_pass integer;
BEGIN
  FOR v_pass IN 1..2 LOOP
    FOR v_pol IN
      SELECT
        c.relname AS table_name,
        pol.polname AS policy_name,
        pol.polcmd AS command,
        pol.polroles AS role_oids,
        pg_get_expr(pol.polqual, pol.polrelid) AS using_expr,
        pg_get_expr(pol.polwithcheck, pol.polrelid) AS check_expr
      FROM pg_policy pol
      JOIN pg_class c ON c.oid = pol.polrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = ANY (p_tables)
        AND pol.polpermissive
        AND pol.polcmd IN ('r', '*')
      ORDER BY c.relname, pol.polname
    LOOP
      IF v_pol.command = 'r' THEN
        IF public.int09_select_policy_disposition(
          v_pol.table_name,
          v_pol.policy_name,
          v_pol.role_oids,
          v_pol.using_expr,
          v_pol.check_expr
        ) = 'replace' AND v_pass = 2 THEN
          EXECUTE format(
            'DROP POLICY IF EXISTS %I ON public.%I',
            v_pol.policy_name,
            v_pol.table_name
          );
        END IF;
      ELSIF v_pol.command = '*' THEN
        IF public.int09_assert_all_policy_select_replaced(
          v_pol.table_name,
          v_pol.policy_name,
          v_pol.role_oids,
          v_pol.using_expr,
          v_pol.check_expr
        ) = 'keep' THEN
          CONTINUE;
        END IF;
        IF v_pol.role_oids IS NULL
           OR coalesce(cardinality(v_pol.role_oids), 0) = 0
           OR NOT EXISTS (
             SELECT 1
             FROM unnest(v_pol.role_oids) AS role_oid
             WHERE role_oid IS DISTINCT FROM 0
           ) THEN
          v_roles := ' TO PUBLIC';
        ELSIF 0 = ANY (v_pol.role_oids) THEN
          RAISE EXCEPTION
            'Policy ALL % su % include PUBLIC insieme ad altri destinatari e non arriva alla ricostruzione.',
            v_pol.policy_name, v_pol.table_name;
        ELSE
          SELECT count(*)
          INTO v_unresolved
          FROM unnest(v_pol.role_oids) AS role_oid
          WHERE role_oid <> 0
            AND NOT EXISTS (
              SELECT 1 FROM pg_roles r WHERE r.oid = role_oid
            );
          IF v_unresolved > 0 THEN
            RAISE EXCEPTION
              'Policy % su % ha un destinatario assente da pg_roles e diverso da PUBLIC.',
              v_pol.policy_name, v_pol.table_name;
          END IF;
          SELECT string_agg(
            CASE
              WHEN u.role_oid = 0 THEN 'PUBLIC'
              ELSE quote_ident(r.rolname)
            END,
            ', ' ORDER BY u.ord
          )
          INTO v_roles
          FROM unnest(v_pol.role_oids) WITH ORDINALITY AS u(role_oid, ord)
          LEFT JOIN pg_roles r ON r.oid = u.role_oid AND u.role_oid <> 0;
          v_roles := ' TO ' || v_roles;
        END IF;

        -- %s riceve l'espressione come argomento: format non rilegge i percento
        -- che contiene. Un LIKE 'foo%' resta LIKE 'foo%'.
        v_using := COALESCE(v_pol.using_expr, 'true');
        v_check := COALESCE(v_pol.check_expr, v_using);

        FOR v_i IN 1..3 LOOP
          v_n := 0;
          LOOP
            v_candidate := 'cv'
              || substr(md5(v_pol.table_name || E'\n' || v_pol.policy_name), 1, 16)
              || CASE WHEN v_n = 0 THEN '' ELSE v_n::text END
              || '_' || v_suffixes[v_i];
            EXIT WHEN NOT EXISTS (
              SELECT 1
              FROM pg_policy existing
              JOIN pg_class existing_table ON existing_table.oid = existing.polrelid
              JOIN pg_namespace existing_ns ON existing_ns.oid = existing_table.relnamespace
              WHERE existing_ns.nspname = 'public'
                AND existing_table.relname = v_pol.table_name
                AND existing.polname = v_candidate
            );
            v_n := v_n + 1;
            IF v_n > 20 THEN
              RAISE EXCEPTION
                'Nome policy ricostruita in collisione su %.', v_pol.table_name;
            END IF;
          END LOOP;
          v_names[v_i] := v_candidate;
        END LOOP;

        IF v_pass = 2 THEN
          EXECUTE format(
            'DROP POLICY IF EXISTS %I ON public.%I',
            v_pol.policy_name,
            v_pol.table_name
          );
          EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR INSERT%s WITH CHECK (%s)',
            v_names[1],
            v_pol.table_name,
            v_roles,
            v_check
          );
          EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR UPDATE%s USING (%s) WITH CHECK (%s)',
            v_names[2],
            v_pol.table_name,
            v_roles,
            v_using,
            v_check
          );
          EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR DELETE%s USING (%s)',
            v_names[3],
            v_pol.table_name,
            v_roles,
            v_using
          );
        END IF;
      END IF;
    END LOOP;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.int09_select_policy_disposition(text, text, oid[], text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.int09_assert_all_policy_select_replaced(text, text, oid[], text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.int09_close_public_entity_reads(text[]) FROM PUBLIC, anon, authenticated, service_role;


SELECT public.int09_close_public_entity_reads(ARRAY[
  'pois',
  'shops',
  'city_events',
  'city_services',
  'city_guides',
  'city_tour_operators',
  'city_people'
]);

-- Admins can manage pois è ALL per PUBLIC e chiama is_td_admin.
-- anon non ha EXECUTE su quella funzione. La SELECT nuova per anon non
-- rimuove la ALL. Il destinatario diventa authenticated. USING e WITH
-- CHECK restano is_td_admin(auth.uid()). I tre keep non cambiano.
ALTER POLICY "Admins can manage pois"
  ON public.pois
  TO authenticated
  USING (public.is_td_admin(auth.uid()))
  WITH CHECK (public.is_td_admin(auth.uid()));

-- Lettura pubblica solo per anon e authenticated. Nessuna policy
-- *_any_role_read_published_city. EXECUTE di city_is_publicly_visible
-- non è concesso a PUBLIC.
-- Le policy TO anon non chiamano is_td_admin. 20260620120000 revoca
-- EXECUTE di is_td_admin ad anon e non a PUBLIC: quel REVOKE non toglie
-- la concessione a PUBLIC nata con la funzione.
-- L'amministratore autenticato resta sulla policy authenticated.
-- int09_close_public_entity_reads elimina le SELECT documentate. Per una
-- ALL solo PUBLIC con USING true o assente crea INSERT, UPDATE e DELETE.
-- Non crea policy SELECT di lettura pubblica.
CREATE POLICY pois_public_read_published_city ON public.pois
  FOR SELECT TO anon
  USING (
    public.city_is_publicly_visible(city_id)
    AND status = 'published'
  );
CREATE POLICY pois_authenticated_read_published_city ON public.pois
  FOR SELECT TO authenticated
  USING (
    (
      public.city_is_publicly_visible(city_id)
      AND status = 'published'
    )
    OR public.is_td_admin(auth.uid())
  );
CREATE POLICY shops_public_read_published_city ON public.shops
  FOR SELECT TO anon
  USING (public.city_is_publicly_visible(city_id));
CREATE POLICY shops_authenticated_read_published_city ON public.shops
  FOR SELECT TO authenticated
  USING (public.city_is_publicly_visible(city_id) OR public.is_td_admin(auth.uid()));
CREATE POLICY city_events_public_read_published_city ON public.city_events
  FOR SELECT TO anon
  USING (public.city_is_publicly_visible(city_id));
CREATE POLICY city_events_authenticated_read_published_city ON public.city_events
  FOR SELECT TO authenticated
  USING (public.city_is_publicly_visible(city_id) OR public.is_td_admin(auth.uid()));
CREATE POLICY city_services_public_read_published_city ON public.city_services
  FOR SELECT TO anon
  USING (public.city_is_publicly_visible(city_id));
CREATE POLICY city_services_authenticated_read_published_city ON public.city_services
  FOR SELECT TO authenticated
  USING (public.city_is_publicly_visible(city_id) OR public.is_td_admin(auth.uid()));
CREATE POLICY city_guides_public_read_published_city ON public.city_guides
  FOR SELECT TO anon
  USING (public.city_is_publicly_visible(city_id));
CREATE POLICY city_guides_authenticated_read_published_city ON public.city_guides
  FOR SELECT TO authenticated
  USING (public.city_is_publicly_visible(city_id) OR public.is_td_admin(auth.uid()));
CREATE POLICY city_tour_operators_public_read_published_city ON public.city_tour_operators
  FOR SELECT TO anon
  USING (public.city_is_publicly_visible(city_id));
CREATE POLICY city_tour_operators_authenticated_read_published_city ON public.city_tour_operators
  FOR SELECT TO authenticated
  USING (public.city_is_publicly_visible(city_id) OR public.is_td_admin(auth.uid()));
CREATE POLICY city_people_public_read_published_city ON public.city_people
  FOR SELECT TO anon
  USING (
    public.city_is_publicly_visible(city_id)
    AND status = 'published'
  );
CREATE POLICY city_people_authenticated_read_published_city ON public.city_people
  FOR SELECT TO authenticated
  USING (
    (
      public.city_is_publicly_visible(city_id)
      AND status = 'published'
    )
    OR public.is_td_admin(auth.uid())
  );

-- POI e persone: solo status published è pubblico (20260916120000).
-- NULL, draft, suspended, canceled e needs_check restano fuori.
-- Le altre cinque tabelle non hanno una colonna di stato editoriale.
-- Il controllo seguente dipende da ENABLE ROW LEVEL SECURITY e non può
-- precedere questa modifica.
ALTER TABLE public.pois ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.city_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.city_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.city_guides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.city_tour_operators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.city_people ENABLE ROW LEVEL SECURITY;

DO $int09_rls_required$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_class AS rel
    JOIN pg_namespace AS namespace_info ON namespace_info.oid = rel.relnamespace
    WHERE namespace_info.nspname = 'public'
      AND rel.relname = ANY (ARRAY[
        'pois', 'shops', 'city_events', 'city_services',
        'city_guides', 'city_tour_operators', 'city_people'
      ])
      AND NOT rel.relrowsecurity
  ) THEN
    RAISE EXCEPTION
      'RLS non è attiva su una delle sette tabelle di lettura pubblica.'
      USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_policy AS pol
    JOIN pg_class AS rel ON rel.oid = pol.polrelid
    JOIN pg_namespace AS namespace_info ON namespace_info.oid = rel.relnamespace
    WHERE namespace_info.nspname = 'public'
      AND rel.relname = ANY (ARRAY[
        'pois', 'shops', 'city_events', 'city_services',
        'city_guides', 'city_tour_operators', 'city_people'
      ])
      AND NOT pol.polpermissive
      AND pol.polcmd IN ('r', '*')
  ) THEN
    RAISE EXCEPTION
      'Una policy restrittiva di lettura sulle sette tabelle può negare la lettura pubblica. La migration non la modifica e si ferma.'
      USING ERRCODE = 'P0001';
  END IF;
END;
$int09_rls_required$;

-- Archivio Esploratore (DOC 35): la visita non segue la cancellazione del
-- Viaggio e non segue nemmeno l'hard-delete della città. La chiave originale
-- è ON DELETE CASCADE (20260728120000): lasciarla cancellerebbe le visite.
-- Sostituirla con NO ACTION bloccherebbe l'hard-delete finché esiste una
-- visita e la farebbe entrare di fatto in v_soft_city. ON DELETE SET NULL
-- non è applicabile: city_id è NOT NULL. Il controllo precedente esige la
-- chiave primaria esattamente (user_id, city_id), come in 20260728120000.
-- ensureVisitedCitiesAuto usa onConflict su user_id,city_id.
-- listVisitedCities legge user_id, city_id, first_seen_at, source, senza join.
-- MySpaceExplorerRoot, se getCitiesMinimalByIds non ha il nome, mostra cityId.
-- Il controllo del vincolo è già stato eseguito prima di ogni modifica.
ALTER TABLE public.user_visited_cities DROP CONSTRAINT user_visited_cities_city_id_fkey;

DROP FUNCTION IF EXISTS public.int09_parse_city_delete_options(jsonb);

CREATE OR REPLACE FUNCTION public.int09_parse_city_delete_options(p_options jsonb)
RETURNS TABLE (
  keep_community_photos boolean,
  keep_patron_photos boolean,
  keep_people boolean,
  keep_pois boolean,
  keep_shops boolean,
  keep_events boolean,
  keep_services boolean,
  keep_guides boolean,
  keep_operators boolean
)
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_opts jsonb := COALESCE(p_options, '{}'::jsonb);
  v_key text;
  v_legacy_photos boolean;
BEGIN
  IF jsonb_typeof(v_opts) <> 'object' THEN
    RAISE EXCEPTION 'p_options deve essere un oggetto JSON.';
  END IF;

  FOR v_key IN SELECT jsonb_object_keys(v_opts)
  LOOP
    IF v_key NOT IN (
      'keepCommunityPhotos',
      'keepPatronPhotos',
      'keepPeople',
      'keepPOIs',
      'keepShops',
      'keepEvents',
      'keepServices',
      'keepGuides',
      'keepOperators',
      'keepUserPhotos'
    ) THEN
      RAISE EXCEPTION 'p_options chiave non consentita: %', v_key;
    END IF;
    IF jsonb_typeof(v_opts -> v_key) <> 'boolean' THEN
      RAISE EXCEPTION 'p_options.% deve essere boolean.', v_key;
    END IF;
  END LOOP;

  v_legacy_photos := COALESCE((v_opts ->> 'keepUserPhotos')::boolean, true);
  keep_community_photos := COALESCE((v_opts ->> 'keepCommunityPhotos')::boolean, v_legacy_photos);
  keep_patron_photos := COALESCE((v_opts ->> 'keepPatronPhotos')::boolean, v_legacy_photos);
  keep_people := COALESCE((v_opts ->> 'keepPeople')::boolean, true);
  keep_pois := COALESCE((v_opts ->> 'keepPOIs')::boolean, false);
  keep_shops := COALESCE((v_opts ->> 'keepShops')::boolean, true);
  keep_events := COALESCE((v_opts ->> 'keepEvents')::boolean, true);
  keep_services := COALESCE((v_opts ->> 'keepServices')::boolean, true);
  keep_guides := COALESCE((v_opts ->> 'keepGuides')::boolean, true);
  keep_operators := COALESCE((v_opts ->> 'keepOperators')::boolean, true);
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.int09_parse_city_delete_options(jsonb) FROM PUBLIC, anon, authenticated, service_role;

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
  v_unlisted text;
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

  PERFORM 1
  FROM public.cities c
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
      'Cancellazione interrotta prima di ogni modifica: public.cities ha trigger non interni su UPDATE, DELETE o TRUNCATE. Non esiste un elenco approvato. Nessuna riga collegata viene toccata.'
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
      'public.delete_poi_with_image_cleanup(text)'
    ]) AS signature(sig)
    WHERE to_regprocedure(signature.sig) IS NULL
  ) THEN
    RAISE EXCEPTION
      'Cancellazione interrotta prima di ogni modifica: una funzione di pulizia del contratto non è nel catalogo. Nessuna riga collegata viene toccata.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Prima di ogni modifica. Vede solo linguaggio non sql/plpgsql fuori da
  -- pg_catalog, EXECUTE e alcuni effetti esterni. Non certifica il percorso.
  -- revoke_patron_gallery_image_assignment è nel seed: il corpo è letto anche
  -- se pg_depend non registra la chiamata.
  IF EXISTS (
    WITH RECURSIVE reached(fn_oid) AS (
      SELECT fn.oid
      FROM unnest(ARRAY[
        'public.int09_revoke_photo_submission_assignments_for_city(text)',
        'public.delete_city_patron_gallery_photo_with_assignment(uuid)',
        'public.revoke_patron_gallery_image_assignment(uuid)',
        'public.revoke_patron_primary_image_assignment(text)',
        'public.append_entity_image_history_trusted(text,uuid,uuid,text,text,text,text,text,public.image_asset_status,public.image_asset_status,uuid,text,text,boolean,jsonb)',
        'public.handle_city_deleted_for_sponsors(text)',
        'public.delete_city_person_with_image_cleanup(uuid)',
        'public.delete_poi_with_image_cleanup(text)',
        'public.assert_td_admin_all()',
        'public.int09_parse_city_delete_options(jsonb)'
      ]) AS signature(sig)
      JOIN pg_proc AS fn ON fn.oid = to_regprocedure(signature.sig)
      UNION
      SELECT trigger_info.tgfoid
      FROM pg_trigger AS trigger_info
      WHERE NOT trigger_info.tgisinternal
        AND trigger_info.tgrelid = ANY (ARRAY[
          'public.cities'::regclass,
          'public.photo_submissions'::regclass,
          'public.patron_photo_reports'::regclass,
          'public.city_patron_gallery'::regclass,
          'public.patron_photo_suggestions'::regclass,
          'public.sponsors'::regclass,
          'public.entity_image_assignments'::regclass,
          'public.shops'::regclass,
          'public.famous_person_photo_reports'::regclass,
          'public.famous_person_photo_suggestions'::regclass,
          'public.famous_person_suggestions'::regclass,
          'public.city_people'::regclass,
          'public.reviews'::regclass,
          'public.suggestions'::regclass,
          'public.pois'::regclass,
          'public.city_events'::regclass,
          'public.city_services'::regclass,
          'public.city_guides'::regclass,
          'public.city_tour_operators'::regclass,
          'public.content_reports'::regclass,
          'public.entity_image_history'::regclass,
          'public.media_assets'::regclass
        ])
      UNION
      SELECT dependency.refobjid
      FROM reached
      JOIN pg_depend AS dependency
        ON dependency.classid = 'pg_proc'::regclass
       AND dependency.objid = reached.fn_oid
       AND dependency.refclassid = 'pg_proc'::regclass
       AND dependency.deptype = 'n'
       AND dependency.refobjid IS DISTINCT FROM reached.fn_oid
    )
    SELECT 1
    FROM reached
    JOIN pg_proc AS fn ON fn.oid = reached.fn_oid
    JOIN pg_namespace AS ns ON ns.oid = fn.pronamespace
    JOIN pg_language AS lang ON lang.oid = fn.prolang
    WHERE coalesce(fn.prosrc, '') ~* '(dblink|pg_net|net\.http|http_request|http_post|storage\.objects|lo_export|lo_import)'
       OR (
         ns.nspname IS DISTINCT FROM 'pg_catalog'
         AND (
           lang.lanname NOT IN ('sql', 'plpgsql')
           OR coalesce(fn.prosrc, '') ~* '\mexecute\M'
         )
       )
  ) THEN
    RAISE EXCEPTION
      'Cancellazione interrotta prima di ogni modifica: nel grafo statico c''è un linguaggio non sql/plpgsql fuori da pg_catalog, EXECUTE, oppure un effetto non annullato dal rollback. Una chiamata senza dipendenza non è visibile e questo controllo non certifica il percorso. Nessuna riga collegata viene toccata.'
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

  -- Le prime modifiche chiamano le pulizie e i trigger di foto, sponsor, POI
  -- e persone. L'elenco va verificato prima, non solo sull'hard-delete.
  -- Non certifica le chiamate senza pg_depend. Se fallisce, il soft-delete
  -- non parte in questa chiamata: userebbe le stesse funzioni. Quando
  -- l'elenco è soddisfatto, il soft-delete resta il ramo con righe rimaste.
  SELECT string_agg(
    ns.nspname || '.' || fn.proname || '(' || pg_get_function_identity_arguments(fn.oid) || ')',
    ', ' ORDER BY ns.nspname, fn.proname
  )
  INTO v_unlisted
  FROM (
    WITH RECURSIVE reached(fn_oid) AS (
      SELECT fn.oid
      FROM unnest(ARRAY[
        'public.int09_revoke_photo_submission_assignments_for_city(text)',
        'public.delete_city_patron_gallery_photo_with_assignment(uuid)',
        'public.revoke_patron_gallery_image_assignment(uuid)',
        'public.revoke_patron_primary_image_assignment(text)',
        'public.append_entity_image_history_trusted(text,uuid,uuid,text,text,text,text,text,public.image_asset_status,public.image_asset_status,uuid,text,text,boolean,jsonb)',
        'public.handle_city_deleted_for_sponsors(text)',
        'public.delete_city_person_with_image_cleanup(uuid)',
        'public.delete_poi_with_image_cleanup(text)',
        'public.assert_td_admin_all()',
        'public.int09_parse_city_delete_options(jsonb)'
      ]) AS signature(sig)
      JOIN pg_proc AS fn ON fn.oid = to_regprocedure(signature.sig)
      UNION
      SELECT trigger_info.tgfoid
      FROM pg_trigger AS trigger_info
      WHERE NOT trigger_info.tgisinternal
        AND trigger_info.tgrelid = ANY (ARRAY[
          'public.cities'::regclass,
          'public.photo_submissions'::regclass,
          'public.patron_photo_reports'::regclass,
          'public.city_patron_gallery'::regclass,
          'public.patron_photo_suggestions'::regclass,
          'public.sponsors'::regclass,
          'public.entity_image_assignments'::regclass,
          'public.shops'::regclass,
          'public.famous_person_photo_reports'::regclass,
          'public.famous_person_photo_suggestions'::regclass,
          'public.famous_person_suggestions'::regclass,
          'public.city_people'::regclass,
          'public.reviews'::regclass,
          'public.suggestions'::regclass,
          'public.pois'::regclass,
          'public.city_events'::regclass,
          'public.city_services'::regclass,
          'public.city_guides'::regclass,
          'public.city_tour_operators'::regclass,
          'public.content_reports'::regclass,
          'public.entity_image_history'::regclass,
          'public.media_assets'::regclass
        ])
      UNION
      SELECT dependency.refobjid
      FROM reached
      JOIN pg_depend AS dependency
        ON dependency.classid = 'pg_proc'::regclass
       AND dependency.objid = reached.fn_oid
       AND dependency.refclassid = 'pg_proc'::regclass
       AND dependency.deptype = 'n'
       AND dependency.refobjid IS DISTINCT FROM reached.fn_oid
    )
    SELECT reached.fn_oid FROM reached
  ) AS reached_fn
  JOIN pg_proc AS fn ON fn.oid = reached_fn.fn_oid
  JOIN pg_namespace AS ns ON ns.oid = fn.pronamespace
  WHERE ns.nspname IS DISTINCT FROM 'pg_catalog'
    AND fn.oid <> ALL (COALESCE((
      SELECT array_agg(known.oid)
      FROM unnest(ARRAY[
        'public.int09_revoke_photo_submission_assignments_for_city(text)',
        'public.delete_city_patron_gallery_photo_with_assignment(uuid)',
        -- Chiamata da delete_city_admin. Il corpo chiama la firma successiva.
        'public.revoke_patron_gallery_image_assignment(uuid)',
        'public.revoke_patron_primary_image_assignment(text)',
        'public.append_entity_image_history_trusted(text,uuid,uuid,text,text,text,text,text,public.image_asset_status,public.image_asset_status,uuid,text,text,boolean,jsonb)',
        'public.handle_city_deleted_for_sponsors(text)',
        'public.delete_city_person_with_image_cleanup(uuid)',
        'public.delete_poi_with_image_cleanup(text)',
        'public.assert_td_admin_all()',
        'public.int09_parse_city_delete_options(jsonb)',
        'public.is_service_role()',
        'public.is_td_admin(uuid)',
        'auth.uid()'
      ]) AS signature(sig)
      JOIN pg_proc AS known ON known.oid = to_regprocedure(signature.sig)
    ), ARRAY[]::oid[]));
  IF v_unlisted IS NOT NULL THEN
    RAISE EXCEPTION
      'Prerequisito non soddisfatto, prima di ogni modifica: il grafo statico raggiunge funzioni non recensite (%). pg_depend non dimostra l''assenza di chiamate dinamiche e questo controllo non certifica il percorso. Nessuna riga viene toccata. Il soft-delete non parte in questa chiamata perché userebbe le stesse funzioni.',
      v_unlisted
      USING ERRCODE = 'P0001';
  END IF;

  IF v_keep_community THEN
    UPDATE public.photo_submissions ps
    SET status = 'city_deleted', updated_at = now()
    WHERE ps.city_id = v_city_id;
  ELSE
    PERFORM public.int09_revoke_photo_submission_assignments_for_city(v_city_id);
    DELETE FROM public.photo_submissions ps WHERE ps.city_id = v_city_id;
  END IF;

  IF NOT v_keep_patron THEN
    DELETE FROM public.patron_photo_reports ppr WHERE ppr.city_id = v_city_id;
    FOR v_gallery_id IN
      SELECT g.id FROM public.city_patron_gallery g WHERE g.city_id = v_city_id
    LOOP
      PERFORM public.delete_city_patron_gallery_photo_with_assignment(v_gallery_id);
    END LOOP;
    PERFORM public.revoke_patron_primary_image_assignment(v_city_id);
    DELETE FROM public.patron_photo_suggestions pps WHERE pps.city_id = v_city_id;
  END IF;

  SELECT coalesce(array_agg(g.id::text), '{}') INTO v_guide_ids
  FROM public.city_guides g WHERE g.city_id = v_city_id;
  SELECT coalesce(array_agg(o.id::text), '{}') INTO v_operator_ids
  FROM public.city_tour_operators o WHERE o.city_id = v_city_id;
  SELECT coalesce(array_agg(p.id::text), '{}') INTO v_poi_ids
  FROM public.pois p WHERE p.city_id = v_city_id;
  SELECT coalesce(array_agg(s.id::text), '{}') INTO v_shop_ids
  FROM public.shops s WHERE s.city_id = v_city_id;

  IF cardinality(v_guide_ids) > 0 AND NOT v_keep_guides THEN
    UPDATE public.sponsors sp SET guide_id = NULL WHERE sp.guide_id = ANY (v_guide_ids);
  END IF;
  IF cardinality(v_operator_ids) > 0 AND NOT v_keep_operators THEN
    UPDATE public.sponsors sp SET operator_id = NULL WHERE sp.operator_id = ANY (v_operator_ids);
  END IF;
  IF cardinality(v_poi_ids) > 0 AND NOT v_keep_pois THEN
    FOR v_assignment IN
      SELECT eia.*
      FROM public.entity_image_assignments eia
      JOIN public.media_assets ma ON ma.id = eia.media_asset_id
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

    UPDATE public.sponsors sp SET poi_id = NULL WHERE sp.poi_id = ANY (v_poi_ids);
  END IF;
  IF cardinality(v_shop_ids) > 0 AND NOT v_keep_shops THEN
    UPDATE public.sponsors sp SET shop_id = NULL WHERE sp.shop_id = ANY (v_shop_ids);
  END IF;

  PERFORM public.handle_city_deleted_for_sponsors(v_city_id);

  IF NOT v_keep_shops THEN
    DELETE FROM public.shops sh WHERE sh.city_id = v_city_id;
  END IF;

  IF NOT v_keep_people THEN
    DELETE FROM public.famous_person_photo_reports WHERE city_id = v_city_id;
    DELETE FROM public.famous_person_photo_suggestions WHERE city_id = v_city_id;
    DELETE FROM public.famous_person_suggestions WHERE city_id = v_city_id;
    FOR v_person_id IN
      SELECT cp.id FROM public.city_people cp WHERE cp.city_id = v_city_id
    LOOP
      PERFORM public.delete_city_person_with_image_cleanup(v_person_id);
    END LOOP;
  END IF;

  IF NOT v_keep_pois THEN
    FOR v_poi_id IN
      SELECT p.id FROM public.pois p WHERE p.city_id = v_city_id
    LOOP
      DELETE FROM public.reviews r WHERE r.poi_id = v_poi_id;
      DELETE FROM public.suggestions su WHERE su.poi_id = v_poi_id;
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

  -- v_keep_* è solo la scelta di cancellazione. Qui contano le righe rimaste.
  -- 20260929100000 ha cambiato alcune FK: il catalogo, non questo elenco,
  -- decide se un CASCADE residuo ha ancora righe.
  SELECT (
    EXISTS (SELECT 1 FROM public.photo_submissions ps WHERE ps.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.pois p WHERE p.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.city_people cp WHERE cp.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.city_patron_gallery g WHERE g.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.patron_photo_reports ppr WHERE ppr.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.patron_photo_suggestions pps WHERE pps.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.famous_person_photo_reports fpr WHERE fpr.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.famous_person_photo_suggestions fps WHERE fps.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.famous_person_suggestions fsu WHERE fsu.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.shops sh WHERE sh.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.city_events ev WHERE ev.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.city_services sv WHERE sv.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.city_guides gd WHERE gd.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.city_tour_operators op WHERE op.city_id = v_city_id)
    OR EXISTS (SELECT 1 FROM public.entity_image_assignments eia WHERE eia.city_id = v_city_id)
  ) INTO v_soft_city;

  IF v_soft_city THEN
    UPDATE public.cities c
    SET status = 'deleted_orphan', deleted_at = now(), updated_at = now()
    WHERE c.id = v_city_id;
  ELSE
    -- L'elenco delle funzioni è già stato controllato prima delle nove scelte.
    UPDATE public.content_reports cr
    SET city_id = NULL
    WHERE cr.city_id = v_city_id;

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
          'Hard-delete interrotto: %.% ha ancora righe e % è SET NULL o SET DEFAULT. Nessuna riga viene riscritta implicitamente.',
          v_fk.schema_name,
          v_fk.table_name,
          v_fk.constraint_name
          USING ERRCODE = 'P0001';
      END IF;
    END LOOP;

    DELETE FROM public.cities c WHERE c.id = v_city_id;
  END IF;
END;
$$;

-- int09_parse_city_delete_options è creata e revocata a PUBLIC in questo file.
-- Il proprietario di delete_city_admin la chiama come SECURITY DEFINER: la
-- concessione è solo quella, e solo a quel proprietario.
DO $int09_caller_execute$
DECLARE
  v_owner name;
BEGIN
  SELECT owner_role.rolname
  INTO v_owner
  FROM pg_proc AS fn
  JOIN pg_roles AS owner_role ON owner_role.oid = fn.proowner
  WHERE fn.oid = 'public.delete_city_admin(text,jsonb)'::regprocedure;
  IF v_owner IS NULL OR to_regprocedure('public.int09_parse_city_delete_options(jsonb)') IS NULL THEN
    RAISE EXCEPTION
      'delete_city_admin o int09_parse_city_delete_options non è leggibile. Nessun altro privilegio viene concesso.'
      USING ERRCODE = 'P0001';
  END IF;
  EXECUTE format(
    'GRANT EXECUTE ON FUNCTION public.int09_parse_city_delete_options(jsonb) TO %I',
    v_owner
  );
  IF NOT has_function_privilege(v_owner, 'public.int09_parse_city_delete_options(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION
      'Il proprietario di delete_city_admin (%) non può eseguire int09_parse_city_delete_options.',
      v_owner
      USING ERRCODE = 'P0001';
  END IF;
END;
$int09_caller_execute$;

COMMENT ON FUNCTION public.delete_city_admin(text, jsonb) IS
  'Nove scelte indipendenti. Non cancella user_visited_cities né content_reports. Si ferma prima di ogni modifica se public.cities ha un trigger non interno su UPDATE, DELETE o TRUNCATE, se manca una funzione di pulizia, se il grafo statico contiene un linguaggio non sql/plpgsql fuori da pg_catalog, EXECUTE, o un effetto non annullato dal rollback, oppure se raggiunge una funzione non recensita. Quei controlli non certificano le chiamate senza dipendenza. In quel caso questa chiamata non modifica righe e non esegue il soft-delete. Se il prerequisito è soddisfatto, soft-delete quando restano righe. Hard-path azzera content_reports.city_id e si ferma se una foreign key CASCADE, SET NULL o SET DEFAULT verso cities ha ancora righe. NO ACTION e RESTRICT restano al DELETE. I riferimenti sponsor si azzerano solo per le entità non conservate. admin_all.';

COMMIT;
