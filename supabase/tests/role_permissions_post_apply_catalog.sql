-- Catalogo in sola lettura dopo 20261017120000_role_permissions_and_overrides.sql.
-- Non è la migrazione. Non sostituisce quel file.
-- Nessuna istruzione di questo script crea o modifica oggetti.
-- Un oggetto assente nel catalogo non è un test di autorizzazione eseguito.
-- Le query 1-9 usano solo il catalogo e restano eseguibili anche se la
-- migrazione non è applicata. La query 10 legge le righe dei predefiniti:
-- va eseguita soltanto se la query 1 riporta present = true per
-- role_permission_defaults. Se la tabella non c'è, non eseguire la query 10:
-- l'errore "relation does not exist" segnala l'oggetto assente e non lo crea.

-- 1. Tabelle dei permessi e RLS.
-- present = false: la tabella non è nel catalogo.
-- rls_enabled e rls_forced descrivono i flag, non l'esito di un SELECT con JWT.
SELECT
  expected.relname,
  c.oid IS NOT NULL AS present,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced
FROM (
  VALUES
    ('role_permission_defaults'),
    ('user_permission_overrides')
) AS expected(relname)
LEFT JOIN pg_class AS c
  ON c.relname = expected.relname
 AND c.relnamespace = 'public'::regnamespace
 AND c.relkind = 'r'
ORDER BY expected.relname;

-- 2. Vincoli attesi, legati al nome e alla tabella.
-- present = false se il nome esiste solo su un'altra relazione.
-- Non dimostra che un INSERT venga rifiutato.
SELECT
  expected.table_name,
  expected.constraint_name,
  con.oid IS NOT NULL AS present,
  con.contype,
  CASE
    WHEN con.oid IS NULL THEN NULL
    ELSE pg_get_constraintdef(con.oid)
  END AS definition
FROM (
  VALUES
    ('role_permission_defaults', 'role_permission_defaults_pkey'),
    ('role_permission_defaults', 'role_permission_defaults_role_check'),
    ('role_permission_defaults', 'role_permission_defaults_code_check'),
    ('user_permission_overrides', 'user_permission_overrides_pkey'),
    ('user_permission_overrides', 'user_permission_overrides_code_check'),
    ('user_permission_overrides', 'user_permission_overrides_user_id_fkey')
) AS expected(table_name, constraint_name)
LEFT JOIN pg_class AS rel
  ON rel.relname = expected.table_name
 AND rel.relnamespace = 'public'::regnamespace
 AND rel.relkind = 'r'
LEFT JOIN pg_constraint AS con
  ON con.conrelid = rel.oid
 AND con.conname = expected.constraint_name
ORDER BY expected.table_name, expected.constraint_name;

-- 3. Privilegi SQL per ogni tabella, ruolo e operazione attesi.
-- grant_esplicito: presenza di una voce ACL concessa direttamente a quel ruolo.
-- grant_public: presenza di una voce ACL concessa a PUBLIC (grantee 0).
-- acl_registrata = false: relacl è nullo, quindi non c'è alcun grant memorizzato
-- e restano i diritti impliciti del proprietario.
-- privilegio_sql è il risultato di has_table_privilege, non l'unione dei due
-- campi precedenti. Il privilegio SQL effettivo può derivare da grant diretti,
-- grant a PUBLIC, appartenenza ad altri ruoli e altri privilegi impliciti
-- applicabili, inclusi quelli del proprietario della tabella o del superutente.
-- Misura il privilegio SQL, non le policy RLS.
-- oggetto assente e ruolo assente non sono un'autorizzazione negata.
SELECT
  expected.table_name,
  role_name.rolname,
  privilege.privilege_type,
  rel.oid IS NOT NULL AS table_present,
  CASE
    WHEN rel.oid IS NULL THEN NULL
    ELSE rel.relacl IS NOT NULL
  END AS acl_registrata,
  CASE
    WHEN rel.oid IS NULL THEN 'oggetto assente'
    WHEN target_role.oid IS NULL THEN 'ruolo assente'
    WHEN EXISTS (
      SELECT 1
      FROM aclexplode(rel.relacl) AS acl(grantor, grantee, privilege_type, is_grantable)
      WHERE acl.grantee = target_role.oid
        AND acl.privilege_type = privilege.privilege_type
    ) THEN 'grant esplicito'
    ELSE 'grant esplicito assente'
  END AS grant_esplicito,
  CASE
    WHEN rel.oid IS NULL THEN 'oggetto assente'
    WHEN EXISTS (
      SELECT 1
      FROM aclexplode(rel.relacl) AS acl(grantor, grantee, privilege_type, is_grantable)
      WHERE acl.grantee = 0
        AND acl.privilege_type = privilege.privilege_type
    ) THEN 'grant public'
    ELSE 'grant public assente'
  END AS grant_public,
  CASE
    WHEN rel.oid IS NULL THEN 'oggetto assente'
    WHEN target_role.oid IS NULL THEN 'ruolo assente'
    WHEN has_table_privilege(target_role.oid, rel.oid, privilege.privilege_type)
      THEN 'privilegio sql effettivo'
    ELSE 'privilegio sql assente'
  END AS privilegio_sql
FROM (
  VALUES
    ('role_permission_defaults'),
    ('user_permission_overrides')
) AS expected(table_name)
CROSS JOIN (
  VALUES ('anon'), ('authenticated'), ('service_role')
) AS role_name(rolname)
CROSS JOIN (
  VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')
) AS privilege(privilege_type)
LEFT JOIN pg_class AS rel
  ON rel.relname = expected.table_name
 AND rel.relnamespace = 'public'::regnamespace
 AND rel.relkind = 'r'
LEFT JOIN pg_roles AS target_role
  ON target_role.rolname = role_name.rolname
ORDER BY expected.table_name, role_name.rolname, privilege.privilege_type;

-- 4. Funzioni previste: esistenza, firma, definer e search_path.
-- identity_args è il testo di pg_get_function_identity_arguments: solo i tipi,
-- senza nomi di parametro e senza i default. Lo schema resta public.
-- present = false: nessuna funzione public con quel nome e quella lista di tipi.
-- Non dimostra il valore restituito da una chiamata.
SELECT
  expected.proname,
  expected.identity_args,
  p.oid IS NOT NULL AS present,
  p.prosecdef AS security_definer,
  p.proconfig
FROM (
  VALUES
    ('effective_permission', 'uuid, text'),
    ('caller_is_admin_all', ''),
    ('can_access_collaborative_diary', 'uuid, boolean'),
    ('copy_personal_diary_for_caller', 'uuid, uuid, text'),
    ('itineraries_guard_privileged_columns', '')
) AS expected(proname, identity_args)
LEFT JOIN pg_proc AS p
  ON p.proname = expected.proname
 AND p.pronamespace = 'public'::regnamespace
 AND pg_get_function_identity_arguments(p.oid) = expected.identity_args
ORDER BY expected.proname;

-- 5. EXECUTE sulle funzioni la cui firma coincide con la query 4.
-- Il confronto resta nome, schema public e pg_get_function_identity_arguments.
-- function_present = false: nessuna funzione public con quel nome e quei tipi.
-- ruolo assente: il nome non è in pg_roles. Non è un EXECUTE negato.
-- can_execute è has_function_privilege solo se funzione e ruolo esistono.
-- È l'ACL SQL, non l'esito di una chiamata e non l'effetto delle policy RLS.
SELECT
  expected.proname,
  expected.identity_args,
  role_name.rolname,
  p.oid IS NOT NULL AS function_present,
  CASE
    WHEN target_role.oid IS NULL THEN 'ruolo assente'
    ELSE 'ruolo presente'
  END AS ruolo,
  CASE
    WHEN p.oid IS NULL OR target_role.oid IS NULL THEN NULL
    ELSE has_function_privilege(target_role.oid, p.oid, 'EXECUTE')
  END AS can_execute,
  CASE
    WHEN p.oid IS NULL AND target_role.oid IS NULL THEN 'funzione assente, ruolo assente'
    WHEN p.oid IS NULL THEN 'funzione assente'
    WHEN target_role.oid IS NULL THEN 'ruolo assente'
    WHEN has_function_privilege(target_role.oid, p.oid, 'EXECUTE') THEN 'execute presente'
    ELSE 'execute assente'
  END AS esito
FROM (
  VALUES
    ('effective_permission', 'uuid, text'),
    ('caller_is_admin_all', ''),
    ('can_access_collaborative_diary', 'uuid, boolean'),
    ('copy_personal_diary_for_caller', 'uuid, uuid, text'),
    ('itineraries_guard_privileged_columns', '')
) AS expected(proname, identity_args)
CROSS JOIN (
  VALUES ('anon'), ('authenticated'), ('service_role')
) AS role_name(rolname)
LEFT JOIN pg_proc AS p
  ON p.proname = expected.proname
 AND p.pronamespace = 'public'::regnamespace
 AND pg_get_function_identity_arguments(p.oid) = expected.identity_args
LEFT JOIN pg_roles AS target_role
  ON target_role.rolname = role_name.rolname
ORDER BY expected.proname, role_name.rolname;

-- 6. Trigger sugli itinerari.
-- Nome atteso, da CREATE TRIGGER nella migrazione: itineraries_guard_privileged_columns.
-- La funzione collegata si legge da tgfoid, non dal nome del trigger.
-- Nessuna riga: quel trigger non è registrato. tgenabled è solo lo stato di catalogo.
-- expected_function confronta la funzione public senza argomenti.
-- Non dimostra che il trigger scatti su una riga.
SELECT
  c.relname AS table_name,
  t.tgname,
  t.tgenabled,
  fn.proname AS function_name,
  fn.pronamespace = 'public'::regnamespace AS function_in_public,
  CASE
    WHEN fn.oid IS NULL THEN NULL
    ELSE pg_get_function_identity_arguments(fn.oid)
  END AS function_identity_args,
  CASE
    WHEN fn.oid IS NULL THEN false
    ELSE fn.proname = 'itineraries_guard_privileged_columns'
      AND fn.pronamespace = 'public'::regnamespace
      AND pg_get_function_identity_arguments(fn.oid) = ''
  END AS expected_function,
  pg_get_triggerdef(t.oid) AS definition
FROM pg_trigger AS t
JOIN pg_class AS c
  ON c.oid = t.tgrelid
JOIN pg_namespace AS n
  ON n.oid = c.relnamespace
LEFT JOIN pg_proc AS fn
  ON fn.oid = t.tgfoid
WHERE n.nspname = 'public'
  AND c.relname = 'itineraries'
  AND t.tgname = 'itineraries_guard_privileged_columns'
  AND NOT t.tgisinternal;

-- 7. Policy attuali delle tabelle toccate dalla migrazione.
-- Elenco di catalogo: comando, ruoli, USING, WITH CHECK, permissive o restrictive.
-- Non è l'OR valutato con un JWT.
SELECT
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual AS using_expression,
  with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'design_system_rules',
    'reviews',
    'itineraries',
    'suggestions',
    'photo_submissions',
    'sponsor_requests',
    'shared_resources',
    'role_permission_defaults',
    'user_permission_overrides'
  )
ORDER BY tablename, cmd, policyname;

-- 8. Policy attese dopo la migrazione.
-- present = false: il nome non è nel catalogo. Non è un accesso negato.
SELECT
  expected.tablename,
  expected.policyname,
  pol.policyname IS NOT NULL AS present,
  pol.cmd,
  pol.permissive,
  pol.qual AS using_expression,
  pol.with_check
FROM (
  VALUES
    ('design_system_rules', 'design_system_rules_write_adm_lyt'),
    ('reviews', 'reviews_insert_own_cmt_vot'),
    ('reviews', 'reviews_admin_select'),
    ('reviews', 'reviews_admin_update'),
    ('reviews', 'reviews_admin_delete'),
    ('itineraries', 'Public read published editorial itineraries'),
    ('itineraries', 'Admins read editorial itineraries'),
    ('itineraries', 'Auth Insert Itineraries'),
    ('itineraries', 'Users Own Their Data'),
    ('itineraries', 'Users can manage own itineraries'),
    ('itineraries', 'Admins delete editorial itineraries'),
    ('itineraries', 'Collaborators update shared diaries'),
    ('itineraries', 'Owner Mod Itineraries'),
    ('suggestions', 'suggestions_insert_own'),
    ('suggestions', 'suggestions_admin_select'),
    ('suggestions', 'suggestions_admin_update'),
    ('suggestions', 'suggestions_admin_delete'),
    ('photo_submissions', 'photo_submissions_admin_select'),
    ('photo_submissions', 'photo_submissions_admin_insert'),
    ('photo_submissions', 'photo_submissions_admin_update'),
    ('photo_submissions', 'photo_submissions_admin_delete'),
    ('sponsor_requests', 'Authenticated users insert own sponsor requests'),
    ('shared_resources', 'shared_resources_owner_write')
) AS expected(tablename, policyname)
LEFT JOIN pg_policies AS pol
  ON pol.schemaname = 'public'
 AND pol.tablename = expected.tablename
 AND pol.policyname = expected.policyname
ORDER BY expected.tablename, expected.policyname;

-- 9. Policy che la migrazione doveva eliminare e che sono ancora nel catalogo.
-- Una riga qui è un nome ancora presente, quindi ancora permissivo se
-- permissive = PERMISSIVE. Non misura l'effetto combinato con un JWT.
SELECT
  pol.tablename,
  pol.policyname,
  pol.permissive,
  pol.roles,
  pol.cmd,
  pol.qual AS using_expression,
  pol.with_check
FROM (
  VALUES
    ('design_system_rules', 'Admin Write Design'),
    ('design_system_rules', 'Allow All Design Rules'),
    ('design_system_rules', 'Enable write access for authenticated users'),
    ('reviews', 'Enable insert for authenticated users only'),
    ('reviews', 'Public Insert Reviews'),
    ('reviews', 'Users can create reviews'),
    ('reviews', 'Admin full access to reviews'),
    ('itineraries', 'Public Read Itineraries'),
    ('itineraries', 'Public Read Community'),
    ('itineraries', 'Public itineraries are viewable by everyone'),
    ('suggestions', 'suggestions_admin_all'),
    ('photo_submissions', 'photo_submissions_update_own_pending'),
    ('photo_submissions', 'photo_submissions_admin_all')
) AS retired(tablename, policyname)
JOIN pg_policies AS pol
  ON pol.schemaname = 'public'
 AND pol.tablename = retired.tablename
 AND pol.policyname = retired.policyname
ORDER BY pol.tablename, pol.policyname;

-- 10. Matrice dei predefiniti. Eseguirla solo se la query 1 ha present = true
-- per role_permission_defaults. Non eseguirla se la tabella è assente.
-- Conta le righe per coppia (role, code), qualunque sia granted.
-- Nessuna riga in risultato: ogni coppia attesa ha una sola riga e il booleano
-- atteso. Questo confronta il catalogo dei dati, non un permesso effettivo.
WITH expected(role, code, granted) AS (
  VALUES
    ('admin_all', 'ADM-USR-FULL', true),
    ('admin_all', 'ADM-USR-VIEW', false),
    ('admin_all', 'ADM-CNT-FULL', true),
    ('admin_all', 'ADM-CNT-MOD', true),
    ('admin_all', 'ADM-SET-FULL', true),
    ('admin_all', 'ADM-LYT-EDIT', true),
    ('admin_all', 'ADM-STS-VIEW', true),
    ('admin_all', 'ITN-PLAN-SELF', true),
    ('admin_all', 'CNT-SGT-EDIT', true),
    ('admin_all', 'CMT-VOT', true),
    ('admin_all', 'BIZ-REG-SELF', false),
    ('admin_all', 'BIZ-REQ-FEAT', true),
    ('admin_all', 'BIZ-STS-VIEW', false),
    ('admin_limited', 'ADM-USR-FULL', false),
    ('admin_limited', 'ADM-USR-VIEW', true),
    ('admin_limited', 'ADM-CNT-FULL', false),
    ('admin_limited', 'ADM-CNT-MOD', true),
    ('admin_limited', 'ADM-SET-FULL', false),
    ('admin_limited', 'ADM-LYT-EDIT', false),
    ('admin_limited', 'ADM-STS-VIEW', true),
    ('admin_limited', 'ITN-PLAN-SELF', true),
    ('admin_limited', 'CNT-SGT-EDIT', false),
    ('admin_limited', 'CMT-VOT', false),
    ('admin_limited', 'BIZ-REG-SELF', false),
    ('admin_limited', 'BIZ-REQ-FEAT', true),
    ('admin_limited', 'BIZ-STS-VIEW', false),
    ('business', 'ADM-USR-FULL', false),
    ('business', 'ADM-USR-VIEW', false),
    ('business', 'ADM-CNT-FULL', false),
    ('business', 'ADM-CNT-MOD', false),
    ('business', 'ADM-SET-FULL', false),
    ('business', 'ADM-LYT-EDIT', false),
    ('business', 'ADM-STS-VIEW', false),
    ('business', 'ITN-PLAN-SELF', true),
    ('business', 'CNT-SGT-EDIT', true),
    ('business', 'CMT-VOT', true),
    ('business', 'BIZ-REG-SELF', true),
    ('business', 'BIZ-REQ-FEAT', true),
    ('business', 'BIZ-STS-VIEW', true),
    ('user', 'ADM-USR-FULL', false),
    ('user', 'ADM-USR-VIEW', false),
    ('user', 'ADM-CNT-FULL', false),
    ('user', 'ADM-CNT-MOD', false),
    ('user', 'ADM-SET-FULL', false),
    ('user', 'ADM-LYT-EDIT', false),
    ('user', 'ADM-STS-VIEW', false),
    ('user', 'ITN-PLAN-SELF', true),
    ('user', 'CNT-SGT-EDIT', true),
    ('user', 'CMT-VOT', true),
    ('user', 'BIZ-REG-SELF', false),
    ('user', 'BIZ-REQ-FEAT', true),
    ('user', 'BIZ-STS-VIEW', false)
),
actual AS (
  SELECT
    role,
    code,
    count(*) AS copies,
    array_agg(granted ORDER BY granted) AS granted_values
  FROM public.role_permission_defaults
  GROUP BY role, code
)
SELECT
  COALESCE(expected.role, actual.role) AS role,
  COALESCE(expected.code, actual.code) AS code,
  expected.granted AS expected_granted,
  COALESCE(actual.copies, 0) AS copies,
  actual.granted_values,
  (actual.role IS NULL) AS mancante,
  (expected.role IS NULL) AS non_previsto,
  (COALESCE(actual.copies, 0) > 1) AS duplicato,
  (
    expected.role IS NOT NULL
    AND COALESCE(actual.copies, 0) > 0
    AND EXISTS (
      SELECT 1
      FROM unnest(actual.granted_values) AS granted_list(granted_value)
      WHERE granted_value IS DISTINCT FROM expected.granted
    )
  ) AS valore_diverso
FROM expected
FULL OUTER JOIN actual
  ON actual.role = expected.role
 AND actual.code = expected.code
WHERE actual.role IS NULL
   OR expected.role IS NULL
   OR COALESCE(actual.copies, 0) > 1
   OR (
     expected.role IS NOT NULL
     AND COALESCE(actual.copies, 0) > 0
     AND EXISTS (
       SELECT 1
       FROM unnest(actual.granted_values) AS granted_list(granted_value)
       WHERE granted_value IS DISTINCT FROM expected.granted
     )
   )
ORDER BY role, code;
