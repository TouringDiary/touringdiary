-- Candidata, non applicata. Non eseguirla in questa attività.
--
-- Elimina solo public.consume_ai_credits(uuid, text, text).
-- Lascia invariata public.consume_ai_credits(uuid, text, text, text):
-- corpo, default di p_guest_id, search_path, proprietario, privilegi,
-- controllo di identità, percorso ospite e crediti referral.
--
-- Un solo blocco DO. Se un controllo fallisce, l'eccezione annulla
-- l'istruzione, compreso il DROP. Il file non contiene BEGIN né COMMIT:
-- con la CLI 2.118.0 un COMMIT può chiudere una transazione già aperta
-- dal runner.
--
-- Il catalogo deve coincidere con l'osservazione del 28 ottobre 2026.
-- Corpo vecchio: md5 f2077abe652034c4d6e0dc7320095bf4, lunghezza 3719,
-- nessun default, proconfig nullo. Corpo corrente: md5
-- 66f92041cf5fe37417df6f7b3d91ba7f, lunghezza 6856, un default.
-- Se il corpo è diverso, il DROP non parte.
--
-- pg_depend non vede una chiamata dinamica né un client esterno.
-- Un OID non è unico fra cataloghi: il riferimento alla funzione è
-- refclassid = pg_proc insieme a refobjid. Il solo refobjid può
-- coincidere con un oggetto di un altro catalogo.
-- Le righe in cui la funzione è il dipendente (classid = pg_proc e
-- objid della firma vecchia) sono dipendenze da tipi, linguaggio e
-- schema. Non bloccano il DROP e non entrano nel filtro.
-- pg_shdepend cita solo oggetti condivisi, come ruoli e tablespace.
-- Una funzione non può esserne il riferimento. Quel controllo non c'è:
-- un numero uguale all'OID della funzione non è una dipendenza e
-- fermerebbe la rimozione per una coincidenza.
-- L'appartenenza a un'estensione è la riga opposta: la funzione è il
-- dipendente e pg_extension è il riferimento, con deptype e.
-- Il blocco guarda anche trigger, altri corpi, viste e policy.
-- Nel repository non c'è una chiamata SQL a tre argomenti.
-- Le edge gemini-chat e gemini-task inviano anche p_guest_id.
-- incrementAiUsage omette quella chiave per l'utente autenticato e
-- non ha chiamanti nel repository: non va modificata qui.
-- I tipi generati restano quelli del database ancora con due firme.
--
-- Questo file non stabilisce come PostgREST risolva una chiamata che
-- omette p_guest_id. Quella prova si fa su staging, prima di applicare
-- il file al database usato dall'applicazione. Non usa dati reali.
-- Prima della rimozione, una RPC con tre chiavi va registrata senza
-- darla per ambigua solo perché lo dice la documentazione di PostgreSQL.
-- Il payload di quella prova usa un modello diverso da flash e pro,
-- così la firma corrente risponde INVALID_MODEL_TYPE prima di scalare.
-- Le prove che scalano davvero stanno in una transazione SQL con
-- ROLLBACK, su utenti creati nella stessa transazione.
-- Dopo la rimozione si ripetono: tre chiavi via PostgREST, quattro
-- chiavi con p_guest_id null, ospite con identificativo valido in
-- transazione annullata, e p_user_id diverso da auth.uid().

DO $drop_legacy_consume_ai_credits$
DECLARE
  v_old oid;
  v_new oid;
  v_count integer;
  v_old_md5 text;
  v_old_len integer;
  v_new_md5 text;
  v_new_len integer;
  v_new_acl aclitem[];
  v_new_config text[];
  v_new_owner oid;
  v_new_defaults smallint;
  v_new_definer boolean;
  v_new_identity text;
  v_new_arguments text;
  v_new_result text;
  v_blocker text;
BEGIN
  v_old := to_regprocedure('public.consume_ai_credits(uuid,text,text)');
  v_new := to_regprocedure('public.consume_ai_credits(uuid,text,text,text)');

  SELECT count(*) INTO v_count
  FROM pg_proc AS fn
  JOIN pg_namespace AS ns ON ns.oid = fn.pronamespace
  WHERE ns.nspname = 'public'
    AND fn.proname = 'consume_ai_credits';

  IF v_old IS NULL OR v_new IS NULL OR v_count IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION
      'Rimozione interrotta prima del DROP: servono esattamente le due firme public.consume_ai_credits a tre e a quattro argomenti. Nessuna funzione è stata eliminata.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT md5(fn.prosrc), length(fn.prosrc)
  INTO v_old_md5, v_old_len
  FROM pg_proc AS fn
  JOIN pg_roles AS owner_role ON owner_role.oid = fn.proowner
  JOIN pg_language AS lang ON lang.oid = fn.prolang
  WHERE fn.oid = v_old
    AND owner_role.rolname = 'postgres'
    AND lang.lanname = 'plpgsql'
    AND fn.pronargs = 3
    AND fn.pronargdefaults = 0
    AND fn.proargnames = ARRAY['p_user_id', 'p_model_type', 'p_feature']::text[]
    AND pg_get_function_identity_arguments(fn.oid) = 'p_user_id uuid, p_model_type text, p_feature text'
    AND fn.prorettype = 'json'::regtype
    AND fn.prosecdef
    AND fn.provolatile = 'v'
    AND fn.proconfig IS NULL
    AND fn.prosrc LIKE '%EMERGENCY_STOP%'
    AND fn.prosrc NOT LIKE '%INVALID_MODEL_TYPE%'
    AND fn.prosrc NOT LIKE '%p_guest_id%'
    AND fn.prosrc NOT LIKE '%auth.uid()%'
    AND fn.prosrc NOT LIKE '%FOR UPDATE%'
    AND fn.prosrc NOT LIKE '%expires_at IS NULL%';

  IF v_old_md5 IS DISTINCT FROM 'f2077abe652034c4d6e0dc7320095bf4'
     OR v_old_len IS DISTINCT FROM 3719 THEN
    RAISE EXCEPTION
      'Rimozione interrotta prima del DROP: la firma a tre argomenti non ha la struttura o il corpo osservati il 28 ottobre 2026. Nessuna funzione è stata eliminata.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT
    md5(fn.prosrc),
    length(fn.prosrc),
    fn.proacl,
    fn.proconfig,
    fn.proowner,
    fn.pronargdefaults,
    fn.prosecdef,
    pg_get_function_identity_arguments(fn.oid),
    pg_get_function_arguments(fn.oid),
    pg_get_function_result(fn.oid)
  INTO
    v_new_md5,
    v_new_len,
    v_new_acl,
    v_new_config,
    v_new_owner,
    v_new_defaults,
    v_new_definer,
    v_new_identity,
    v_new_arguments,
    v_new_result
  FROM pg_proc AS fn
  JOIN pg_roles AS owner_role ON owner_role.oid = fn.proowner
  JOIN pg_language AS lang ON lang.oid = fn.prolang
  WHERE fn.oid = v_new
    AND owner_role.rolname = 'postgres'
    AND lang.lanname = 'plpgsql'
    AND fn.pronargs = 4
    AND fn.pronargdefaults = 1
    AND fn.prosecdef
    AND fn.provolatile = 'v'
    AND fn.prorettype = 'json'::regtype
    AND pg_get_function_identity_arguments(fn.oid) = 'p_user_id uuid, p_model_type text, p_feature text, p_guest_id text'
    AND pg_get_function_arguments(fn.oid) LIKE '%p_guest_id text DEFAULT NULL::text%'
    AND EXISTS (
      SELECT 1
      FROM unnest(coalesce(fn.proconfig, ARRAY[]::text[])) AS cfg
      WHERE regexp_replace(lower(cfg), '[[:space:]]+', '', 'g') = 'search_path=public,pg_temp'
    )
    AND fn.prosrc LIKE '%INVALID_MODEL_TYPE%'
    AND fn.prosrc LIKE '%auth.uid()%'
    AND fn.prosrc LIKE '%p_guest_id%'
    AND fn.prosrc LIKE '%source = ''referral''::public.ai_credit_source AND expires_at IS NULL%'
    AND fn.prosrc LIKE '%FOR UPDATE%'
    AND md5(fn.prosrc) = '66f92041cf5fe37417df6f7b3d91ba7f'
    AND length(fn.prosrc) = 6856;

  IF v_new_md5 IS NULL THEN
    RAISE EXCEPTION
      'Rimozione interrotta prima del DROP: la firma a quattro argomenti non coincide con corpo, default, search_path o proprietario osservati. Nessuna funzione è stata eliminata.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT left(string_agg(found.detail, ', '), 500)
  INTO v_blocker
  FROM (
    -- deptype è "char": senza cast a text l'operatore || non è univoco (42725).
    SELECT 'pg_depend ' || d.deptype::text || ' ' || d.classid::regclass::text AS detail
    FROM pg_depend AS d
    WHERE d.refclassid = 'pg_proc'::regclass
      AND d.refobjid = v_old
      AND d.refobjsubid = 0
    UNION ALL
    SELECT 'extension ' || ext.extname
    FROM pg_depend AS d
    JOIN pg_extension AS ext ON ext.oid = d.refobjid
    WHERE d.classid = 'pg_proc'::regclass
      AND d.objid = v_old
      AND d.objsubid = 0
      AND d.refclassid = 'pg_extension'::regclass
      AND d.refobjsubid = 0
      AND d.deptype = 'e'
    UNION ALL
    SELECT 'trigger ' || trg.tgname
    FROM pg_trigger AS trg
    WHERE trg.tgfoid = v_old
    UNION ALL
    SELECT 'function ' || ns.nspname || '.' || fn.proname
    FROM pg_proc AS fn
    JOIN pg_namespace AS ns ON ns.oid = fn.pronamespace
    WHERE fn.oid <> v_old
      AND fn.oid <> v_new
      AND fn.prosrc ILIKE '%consume_ai_credits%'
    UNION ALL
    SELECT 'view ' || ns.nspname || '.' || rel.relname
    FROM pg_class AS rel
    JOIN pg_namespace AS ns ON ns.oid = rel.relnamespace
    WHERE rel.relkind IN ('v', 'm')
      AND ns.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_temp')
      AND pg_get_viewdef(rel.oid) ILIKE '%consume_ai_credits%'
    UNION ALL
    SELECT 'policy ' || rel.relname || '.' || pol.polname
    FROM pg_policy AS pol
    JOIN pg_class AS rel ON rel.oid = pol.polrelid
    WHERE coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') ILIKE '%consume_ai_credits%'
       OR coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '') ILIKE '%consume_ai_credits%'
  ) AS found;

  IF v_blocker IS NOT NULL THEN
    RAISE EXCEPTION
      'Rimozione interrotta prima del DROP: la firma a tre argomenti ha un riferimento nel catalogo (%). Nessuna funzione è stata eliminata.',
      v_blocker
      USING ERRCODE = 'P0001';
  END IF;

  DROP FUNCTION public.consume_ai_credits(uuid, text, text) RESTRICT;

  IF to_regprocedure('public.consume_ai_credits(uuid,text,text)') IS NOT NULL
     OR to_regprocedure('public.consume_ai_credits(uuid,text,text,text)') IS DISTINCT FROM v_new
     OR (
       SELECT count(*)
       FROM pg_proc AS fn
       JOIN pg_namespace AS ns ON ns.oid = fn.pronamespace
       WHERE ns.nspname = 'public'
         AND fn.proname = 'consume_ai_credits'
     ) IS DISTINCT FROM 1
     OR NOT EXISTS (
       SELECT 1
       FROM pg_proc AS fn
       WHERE fn.oid = v_new
         AND md5(fn.prosrc) = v_new_md5
         AND length(fn.prosrc) = v_new_len
         AND fn.proacl IS NOT DISTINCT FROM v_new_acl
         AND fn.proconfig IS NOT DISTINCT FROM v_new_config
         AND fn.proowner = v_new_owner
         AND fn.pronargdefaults = v_new_defaults
         AND fn.prosecdef = v_new_definer
         AND pg_get_function_identity_arguments(fn.oid) = v_new_identity
         AND pg_get_function_arguments(fn.oid) = v_new_arguments
         AND pg_get_function_result(fn.oid) = v_new_result
     )
  THEN
    RAISE EXCEPTION
      'La firma a quattro argomenti risulta cambiata oppure la firma a tre argomenti è ancora presente. La rimozione è annullata.'
      USING ERRCODE = 'P0001';
  END IF;
END;
$drop_legacy_consume_ai_credits$;
