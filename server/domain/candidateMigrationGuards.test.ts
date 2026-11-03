import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../supabase/migrations');

function sql(name: string): string {
  return stripSqlComments(readFileSync(join(root, name), 'utf8'));
}

function body(source: string, name: string): string {
  return routine(source, `public.${name}`);
}

function routine(source: string, qualified: string): string {
  const start = source.indexOf(`FUNCTION ${qualified}`);
  assert.ok(start >= 0, qualified);
  const asMatch = /AS\s+(\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$)/.exec(source.slice(start));
  assert.ok(asMatch?.[1], qualified);
  const delimiter = asMatch[1];
  const delimiterAt = start + asMatch.index + asMatch[0].length - delimiter.length;
  const end = matchingDollarEnd(source, delimiterAt, delimiter);
  assert.ok(end > delimiterAt, qualified);
  return stripRoutineInterior(source.slice(start, end), delimiterAt - start, delimiter);
}

function doBlock(source: string, tag: string): string {
  const delimiter = `$${tag}$`;
  const start = source.indexOf(`DO ${delimiter}`);
  assert.ok(start >= 0, tag);
  const delimiterAt = start + 'DO '.length;
  const end = matchingDollarEnd(source, delimiterAt, delimiter);
  assert.ok(end > delimiterAt, tag);
  return stripRoutineInterior(source.slice(start, end), delimiterAt - start, delimiter);
}

function stripRoutineInterior(extracted: string, openAt: number, delimiter: string): string {
  const interiorStart = openAt + delimiter.length;
  return extracted.slice(0, interiorStart) + stripSqlComments(extracted.slice(interiorStart));
}

function stripSqlComments(source: string): string {
  let out = '';
  let index = 0;
  while (index < source.length) {
    if (source[index] === '"') {
      const end = quotedIdentifierEnd(source, index);
      out += source.slice(index, end);
      index = end;
      continue;
    }
    if (source.startsWith('--', index)) {
      const newline = source.indexOf('\n', index);
      index = newline < 0 ? source.length : newline;
      continue;
    }
    if (source.startsWith('/*', index)) {
      index = blockCommentEnd(source, index);
      continue;
    }
    const literalEnd = literalEndAt(source, index);
    if (literalEnd > index) {
      out += source.slice(index, literalEnd);
      index = literalEnd;
      continue;
    }
    out += source[index];
    index += 1;
  }
  return out;
}

function literalEndAt(source: string, index: number): number {
  const tag = dollarTag(source, index);
  if (tag) {
    const end = source.indexOf(tag, index + tag.length);
    return end < 0 ? source.length : end + tag.length;
  }
  if (isEscapeString(source, index)) return escapeStringEnd(source, index + 1);
  if (source[index] === "'") return singleQuoteEnd(source, index);
  return index;
}

function isEscapeString(source: string, index: number): boolean {
  const marker = source[index];
  if (marker !== 'E' && marker !== 'e') return false;
  if (source[index + 1] !== "'") return false;
  const previous = index === 0 ? '' : (source[index - 1] ?? '');
  return !/[A-Za-z0-9_]/.test(previous);
}

function singleQuoteEnd(source: string, index: number): number {
  let cursor = index + 1;
  while (cursor < source.length) {
    if (source.startsWith("''", cursor)) {
      cursor += 2;
      continue;
    }
    if (source[cursor] === "'") return cursor + 1;
    cursor += 1;
  }
  return source.length;
}

function escapeStringEnd(source: string, quoteAt: number): number {
  let cursor = quoteAt + 1;
  while (cursor < source.length) {
    if (source[cursor] === '\\') {
      cursor += 2;
      continue;
    }
    if (source.startsWith("''", cursor)) {
      cursor += 2;
      continue;
    }
    if (source[cursor] === "'") return cursor + 1;
    cursor += 1;
  }
  return source.length;
}

function blockCommentEnd(source: string, index: number): number {
  let depth = 1;
  let cursor = index + 2;
  while (cursor < source.length && depth > 0) {
    if (source.startsWith('/*', cursor)) {
      depth += 1;
      cursor += 2;
      continue;
    }
    if (source.startsWith('*/', cursor)) {
      depth -= 1;
      cursor += 2;
      continue;
    }
    cursor += 1;
  }
  return cursor;
}

function quotedIdentifierEnd(source: string, index: number): number {
  let cursor = index + 1;
  while (cursor < source.length) {
    if (source.startsWith('""', cursor)) {
      cursor += 2;
      continue;
    }
    if (source[cursor] === '"') return cursor + 1;
    cursor += 1;
  }
  return source.length;
}

function dollarTag(source: string, index: number): string | null {
  if (source[index] !== '$') return null;
  const previous = index === 0 ? '' : (source[index - 1] ?? '');
  if (/[A-Za-z0-9_$]/.test(previous)) return null;
  const first = source[index + 1];
  if (first === '$') return '$$';
  if (!first || !/[A-Za-z_]/.test(first)) return null;
  let cursor = index + 2;
  while (cursor < source.length && /[A-Za-z0-9_]/.test(source[cursor] ?? '')) cursor += 1;
  if (source[cursor] !== '$') return null;
  return source.slice(index, cursor + 1);
}

function matchingDollarEnd(source: string, openAt: number, delimiter: string): number {
  let index = openAt + delimiter.length;
  while (index < source.length) {
    if (source[index] === '"') {
      index = quotedIdentifierEnd(source, index);
      continue;
    }
    if (source.startsWith('--', index)) {
      const newline = source.indexOf('\n', index);
      index = newline < 0 ? source.length : newline + 1;
      continue;
    }
    if (source.startsWith('/*', index)) {
      index = blockCommentEnd(source, index);
      continue;
    }
    if (source.startsWith(delimiter, index)) return index;
    const literalEnd = literalEndAt(source, index);
    if (literalEnd > index) {
      index = literalEnd;
      continue;
    }
    index += 1;
  }
  return -1;
}

test('reject_sponsor_request aggiorna solo pending e non scrive updated_at', () => {
  const source = sql('20261013181000_reject_sponsor_request_status_changed_at.sql');
  const fn = body(source, 'reject_sponsor_request');
  assert.match(fn, /p_reason := btrim\(p_reason\)/);
  assert.match(fn, /AND status = 'pending'/);
  assert.match(fn, /status_changed_at = now\(\)/);
  assert.doesNotMatch(fn, /updated_at/);
  const updateAt = fn.indexOf('UPDATE public.sponsor_requests');
  const auditAt = fn.indexOf('record_sponsor_admin_audit');
  const foundAt = fn.indexOf('IF FOUND THEN');
  assert.ok(updateAt >= 0 && foundAt > updateAt && auditAt > foundAt);
  assert.match(fn, /Sponsor request not found/);
  assert.match(fn, /must be in pending status/);
});

test('consume_ai_credits rifiuta un modello diverso da flash e pro prima di ogni consumo', () => {
  const source = sql('20261013180000_referral_program_nonexpiring_credits.sql');
  const fn = body(source, 'consume_ai_credits');
  const guardAt = fn.indexOf('INVALID_MODEL_TYPE');
  const usageAt = fn.indexOf('increment_global_usage');
  assert.ok(guardAt >= 0 && usageAt > guardAt);
  assert.match(fn, /p_model_type IS DISTINCT FROM 'flash'/);
  assert.match(fn, /p_model_type IS DISTINCT FROM 'pro'/);
  assert.match(fn, /source = 'referral'::public\.ai_credit_source AND expires_at IS NULL/);
  assert.match(fn, /expires_at > now\(\)/);
});

test('il saldo conta i referral senza data una sola volta e non allarga i bonus', () => {
  const source = sql('20261013180000_referral_program_nonexpiring_credits.sql');
  const fn = body(source, 'get_current_ai_quota');
  const bonusAt = fn.indexOf("source = 'bonus'::public.ai_credit_source");
  const extraAt = fn.indexOf("source = 'referral'::public.ai_credit_source AND expires_at IS NULL");
  assert.ok(bonusAt >= 0 && extraAt > bonusAt);
  const bonusClause = fn.slice(bonusAt - 180, bonusAt + 80);
  assert.doesNotMatch(bonusClause, /expires_at IS NULL/);
  assert.match(fn, /source IS NULL OR source <> 'bonus'::public\.ai_credit_source/);
});

test('gli importi referral non superano il limite integer', () => {
  const source = sql('20261013180000_referral_program_nonexpiring_credits.sql');
  assert.doesNotMatch(source, /ADD VALUE/);
  assert.match(source, /enumlabel = 'referral'/);
  assert.match(source, /Prerequisito non soddisfatto/);
  assert.match(body(source, 'referral_prize_amount'), /v_num > 2147483647/);
  const guard = body(source, 'platform_feature_flags_guard_referral_amounts');
  assert.match(guard, /NEW\.default_value/);
  assert.match(guard, /NEW\.manual_override/);
  assert.match(guard, /2147483647/);
  assert.match(guard, /v_num < 0/);
  assert.match(guard, /v_num <> trunc\(v_num\)/);
  assert.match(guard, /jsonb_typeof\(NEW\.default_value\) <> 'number'/);
  assert.match(guard, /jsonb_typeof\(NEW\.manual_override\) <> 'number'/);
  const redeem = body(source, 'redeem_referral_code');
  assert.match(redeem, /RETURNS jsonb/);
  assert.match(redeem, /jsonb_build_object/);
  assert.doesNotMatch(redeem, /\bjson_build_object/);
  const grantAt = redeem.indexOf('INSERT INTO public.referral_credit_grants');
  const referredAt = redeem.indexOf('SET referred_by = v_inviter');
  const creditsAt = redeem.indexOf('INSERT INTO public.user_ai_credits');
  assert.ok(grantAt >= 0 && referredAt > grantAt && creditsAt > referredAt);
  assert.match(redeem, /WHEN unique_violation/);
  assert.match(redeem, /CONSTRAINT_NAME/);
  assert.match(redeem, /referral_credit_grants_invitee_unique/);
  assert.ok(redeem.indexOf('v_caller < v_inviter') < redeem.indexOf('FOR UPDATE'));
  assert.ok(redeem.indexOf('FOR UPDATE') < redeem.indexOf('SET referred_by = v_inviter'));
  assert.match(redeem, /'role', 'invitee'/);
  assert.match(redeem, /'role', 'inviter'/);
  assert.doesNotMatch(source, /REVOKE ALL ON FUNCTION public\.consume_ai_credits/);
  const quotaRevokes = source.match(/REVOKE\b[^;]*get_current_ai_quota\(uuid\)[^;]*;/g) ?? [];
  assert.deepEqual(quotaRevokes, [
    'REVOKE ALL ON FUNCTION public.get_current_ai_quota(uuid) FROM PUBLIC, anon;',
  ]);
  assert.match(
    source,
    /OR NOT has_function_privilege\('authenticated', 'public\.get_current_ai_quota\(uuid\)', 'EXECUTE'\)/,
  );
  assert.match(
    source,
    /OR NOT has_function_privilege\('service_role', 'public\.get_current_ai_quota\(uuid\)', 'EXECUTE'\)/,
  );
  assert.match(
    source,
    /OR has_function_privilege\('anon', 'public\.get_current_ai_quota\(uuid\)', 'EXECUTE'\)/,
  );
  assert.match(
    source,
    /OR NOT has_function_privilege\('anon', 'public\.consume_ai_credits\(uuid,text,text,text\)', 'EXECUTE'\)/,
  );
  const previousAi = sql('20260530120000_security_governance_hardening_phase1.sql');
  assert.match(
    previousAi,
    /GRANT EXECUTE ON FUNCTION public\.consume_ai_credits\(uuid, text, text, text\) TO anon, authenticated, service_role/,
  );
  assert.match(
    previousAi,
    /GRANT EXECUTE ON FUNCTION public\.get_current_ai_quota\(uuid\) TO authenticated, service_role/,
  );
  assert.match(source, /UPDATE OF key, manual_override, default_value/);
  assert.doesNotMatch(source, /CREATE OR REPLACE FUNCTION public\.mutate_platform_feature_flag/);
});

test('la tabella campione temporanea non qualifica pg_temp nel CREATE', () => {
  const source = sql('20261013180000_referral_program_nonexpiring_credits.sql');
  assert.doesNotMatch(
    source,
    /CREATE\s+TEMP(?:ORARY)?\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?pg_temp\./i,
  );
  assert.match(source, /CREATE TEMP TABLE referral_expr_probe \(/);
  assert.match(source, /ALTER TABLE pg_temp\.referral_expr_probe/);
  assert.match(source, /ON pg_temp\.referral_expr_probe/);
  assert.match(source, /'pg_temp\.referral_expr_probe'::regclass/);
});

test('il contratto dell indice normalizzato legge il primo elemento 0-based', () => {
  const source = sql('20261013180000_referral_program_nonexpiring_credits.sql');
  const contract = doBlock(source, 'referral_code_index_contract');
  assert.match(source, /CREATE UNIQUE INDEX IF NOT EXISTS profiles_referral_code_normalized_uidx/);
  assert.match(contract, /index_info\.indkey\[0\]/);
  assert.match(contract, /index_info\.indoption\[0\]/);
  assert.match(contract, /index_info\.indcollation\[0\]/);
  assert.match(contract, /index_info\.indclass\[0\]/);
  assert.match(contract, /pg_get_expr\(index_info\.indexprs, index_info\.indrelid\)/);
  assert.match(contract, /pg_get_expr\(index_info\.indpred, index_info\.indrelid\)/);
  assert.match(contract, /Espressione: %\. Predicato: %/);
  assert.doesNotMatch(contract, /::(?:smallint|oid)\[\]\)\[1\]/);
});

test('il proprietario SECURITY DEFINER ha i privilegi delle operazioni e la visibilità RLS', () => {
  const source = sql('20261013180000_referral_program_nonexpiring_credits.sql');
  const sees = routine(source, 'pg_temp.owner_sees_table_rows');
  assert.match(sees, /NOT rel\.relrowsecurity/);
  assert.match(sees, /owner_role\.rolsuper/);
  assert.match(sees, /owner_role\.rolbypassrls/);
  assert.match(sees, /rel\.relowner = p_owner AND NOT rel\.relforcerowsecurity/);
  assert.doesNotMatch(sees, /pg_policy/);
  assert.doesNotMatch(sees, /pg_auth_members/);

  const definers = doBlock(source, 'referral_definer_contract');
  assert.match(
    definers,
    /OR has_function_privilege\('anon', 'public\.get_current_ai_quota\(uuid\)', 'EXECUTE'\)/,
  );
  assert.match(
    definers,
    /OR NOT has_function_privilege\('anon', 'public\.consume_ai_credits\(uuid,text,text,text\)', 'EXECUTE'\)/,
  );
  assert.doesNotMatch(definers, /pg_auth_members/);

  const owners = doBlock(source, 'referral_owner_relations');
  assert.doesNotMatch(owners, /\bGRANT\s+(SELECT|INSERT|UPDATE|ALL|EXECUTE)\b/);
  assert.doesNotMatch(owners, /\bREVOKE\b/);
  assert.match(
    owners,
    /SELECT fn\.proowner INTO v_redeem[\s\S]*'public\.redeem_referral_code\(text\)'::regprocedure/,
  );
  assert.match(
    owners,
    /SELECT fn\.proowner INTO v_enabled[\s\S]*'public\.referral_program_enabled\(\)'::regprocedure/,
  );
  assert.match(
    owners,
    /SELECT fn\.proowner INTO v_prize[\s\S]*'public\.referral_prize_amount\(text,integer\)'::regprocedure/,
  );
  assert.match(
    owners,
    /SELECT fn\.proowner INTO v_quota[\s\S]*'public\.get_current_ai_quota\(uuid\)'::regprocedure/,
  );
  assert.match(
    owners,
    /SELECT fn\.proowner INTO v_consume[\s\S]*'public\.consume_ai_credits\(uuid,text,text,text\)'::regprocedure/,
  );
  assert.match(
    owners,
    /SELECT fn\.proowner, fn\.prosecdef INTO v_admin, v_admin_definer[\s\S]*'public\.is_td_admin\(uuid\)'::regprocedure/,
  );
  assert.match(
    owners,
    /SELECT fn\.proowner, fn\.prosecdef INTO v_usage, v_usage_definer[\s\S]*'public\.increment_global_usage\(uuid,text,text\)'::regprocedure/,
  );
  assert.match(owners, /CASE WHEN v_admin_definer THEN v_admin ELSE v_quota END/);
  assert.match(owners, /CASE WHEN v_usage_definer THEN v_usage ELSE v_consume END/);
  assert.match(
    owners,
    /has_function_privilege\(v_redeem, 'auth\.uid\(\)', 'EXECUTE'\) IS NOT TRUE/,
  );
  assert.match(owners, /has_function_privilege\(v_quota, 'auth\.uid\(\)', 'EXECUTE'\) IS NOT TRUE/);
  assert.match(
    owners,
    /has_function_privilege\(v_consume, 'auth\.uid\(\)', 'EXECUTE'\) IS NOT TRUE/,
  );

  const visibleAt = owners.indexOf('FOR v_visible');
  assert.ok(visibleAt > 0);
  const privileges = owners.slice(0, visibleAt);
  const visibility = owners.slice(visibleAt);
  const requiredPrivileges = [
    ['v_redeem', 'public.profiles', 'SELECT'],
    ['v_redeem', 'public.profiles', 'UPDATE'],
    ['v_redeem', 'public.referral_credit_grants', 'SELECT'],
    ['v_redeem', 'public.referral_credit_grants', 'INSERT'],
    ['v_redeem', 'public.user_ai_credits', 'INSERT'],
    ['v_enabled', 'public.platform_feature_flags', 'SELECT'],
    ['v_prize', 'public.platform_feature_flags', 'SELECT'],
    ['v_quota', 'public.subscriptions', 'SELECT'],
    ['v_quota', 'public.pricing_versions', 'SELECT'],
    ['v_quota', 'public.ai_global_usage', 'SELECT'],
    ['v_quota', 'public.user_ai_credits', 'SELECT'],
    ['v_consume', 'public.global_settings', 'SELECT'],
    ['v_consume', 'public.ai_global_usage', 'SELECT'],
    ['v_consume', 'public.profiles', 'SELECT'],
    ['v_consume', 'public.subscriptions', 'SELECT'],
    ['v_consume', 'public.pricing_versions', 'SELECT'],
    ['v_consume', 'public.user_ai_credits', 'SELECT'],
    ['v_consume', 'public.user_ai_credits', 'UPDATE'],
    ['v_profile_reader', 'public.profiles', 'SELECT'],
    ['v_usage_writer', 'public.ai_global_usage', 'INSERT'],
    ['v_usage_writer', 'public.ai_global_usage', 'UPDATE'],
  ] as const;
  for (const [owner, relation, privilege] of requiredPrivileges) {
    assert.match(privileges, new RegExp(`\\(${owner}, '${relation}', '${privilege}'\\)`));
  }
  assert.match(
    privileges,
    /has_table_privilege\(v_privilege\.owner_oid, v_privilege\.relation, v_privilege\.privilege\) IS NOT TRUE/,
  );
  const requiredVisibility = [
    ['v_redeem', 'public.profiles'],
    ['v_redeem', 'public.referral_credit_grants'],
    ['v_redeem', 'public.user_ai_credits'],
    ['v_enabled', 'public.platform_feature_flags'],
    ['v_prize', 'public.platform_feature_flags'],
    ['v_quota', 'public.subscriptions'],
    ['v_quota', 'public.pricing_versions'],
    ['v_quota', 'public.ai_global_usage'],
    ['v_quota', 'public.user_ai_credits'],
    ['v_consume', 'public.global_settings'],
    ['v_consume', 'public.ai_global_usage'],
    ['v_consume', 'public.profiles'],
    ['v_consume', 'public.subscriptions'],
    ['v_consume', 'public.pricing_versions'],
    ['v_consume', 'public.user_ai_credits'],
    ['v_profile_reader', 'public.profiles'],
    ['v_usage_writer', 'public.ai_global_usage'],
  ] as const;
  for (const [owner, relation] of requiredVisibility) {
    assert.match(visibility, new RegExp(`\\(${owner}, '${relation}'\\)`));
  }
  assert.match(
    visibility,
    /owner_sees_table_rows\(v_visible\.owner_oid, v_visible\.relation::regclass\) IS NOT TRUE/,
  );
  assert.match(visibility, /profiles_guard_referred_by/);

  const createSees = source.indexOf('CREATE FUNCTION pg_temp.owner_sees_table_rows');
  const ownerAt = source.indexOf('DO $referral_owner_relations$');
  const dropSees = source.indexOf('DROP FUNCTION pg_temp.owner_sees_table_rows(oid, regclass)');
  const commitAt = source.lastIndexOf('\nCOMMIT');
  assert.ok(createSees >= 0 && ownerAt > createSees && dropSees > ownerAt && commitAt > dropSees);
});

test('referral_credit_grants resta con RLS, invitato unico e lettura delle parti', () => {
  const source = sql('20261013180000_referral_program_nonexpiring_credits.sql');
  assert.match(source, /ENABLE ROW LEVEL SECURITY/);
  assert.match(source, /CONSTRAINT referral_credit_grants_invitee_unique UNIQUE \(invitee_id\)/);
  assert.match(source, /invitee_id = auth\.uid\(\)/);
  assert.match(source, /inviter_id = auth\.uid\(\)/);
  assert.match(source, /public\.is_td_admin\(auth\.uid\(\)\)/);
  assert.match(source, /FOR SELECT\s+TO authenticated/);
  assert.doesNotMatch(source, /FOR INSERT\s+TO authenticated/);
  const redeem = body(source, 'redeem_referral_code');
  assert.match(redeem, /WHEN unique_violation THEN/);
  assert.match(redeem, /CONSTRAINT_NAME/);
  assert.doesNotMatch(redeem, /WHEN OTHERS THEN/);
  assert.match(source, /referral_credit_grants esiste già senza il contratto atteso/);
  const guard = body(source, 'profiles_guard_referred_by');
  assert.match(guard, /referral_credit_grants/);
  assert.doesNotMatch(guard, /touringdiary\.referral_grant/);
  assert.match(redeem, /FOR UPDATE/);
  assert.match(redeem, /expires_at,\s+source/);
  assert.match(redeem, /NULL,\s+'referral'::public\.ai_credit_source/);
  assert.doesNotMatch(redeem, /min\(id\)/);
  assert.match(source, /indnkeyatts/);
  assert.match(source, /pg_get_expr\(index_info\.indexprs, index_info\.indrelid\)/);
  assert.match(source, /referral_code IS NOT NULL AND btrim\(referral_code\) <> ''/);
  assert.match(source, /convert_to\(trigger_info\.tgname, 'UTF8'\)/);
  assert.match(source, /server_encoding/);
  assert.match(source, /indisvalid/);
  assert.match(
    source,
    /has_table_privilege\('service_role', 'public.referral_credit_grants', 'INSERT'\)/,
  );
  assert.match(source, /value_type IS DISTINCT FROM 'boolean'/);
});

test('le policy pubbliche di città chiudono ogni SELECT permissiva', () => {
  const source = sql('20261012190000_public_city_visibility_visits_nine_choices.sql');
  assert.match(source, /polcmd IN \('r', '\*'\)/);
  assert.match(source, /p_roles IS NULL/);
  assert.match(source, /coalesce\(cardinality\(p_roles\), 0\) = 0/);
  assert.match(source, /role_oid IS DISTINCT FROM 0/);
  assert.match(source, /THEN 'PUBLIC'/);
  assert.match(source, /WITH ORDINALITY/);
  assert.match(source, /quote_ident\(r\.rolname\)/);
  assert.doesNotMatch(source, /left\(v_pol\.policy_name, 55\)/);
  assert.doesNotMatch(source, /ORDER BY r\.rolname/);
  assert.match(source, /CREATE POLICY %I ON public\.%I FOR INSERT%s WITH CHECK \(%s\)/);
  assert.doesNotMatch(source, /FOR INSERT%s USING/);
  assert.match(source, /FOR UPDATE%s USING \(%s\) WITH CHECK \(%s\)/);
  assert.match(source, /FOR DELETE%s USING \(%s\)/);
  assert.match(source, /COALESCE\(v_pol\.using_expr, 'true'\)/);
  assert.match(source, /COALESCE\(v_pol\.check_expr, v_using\)/);
  assert.doesNotMatch(source, /polcmd IN \('a'/);
  assert.match(source, /FOR INSERT/);
  assert.match(source, /FOR UPDATE/);
  assert.match(source, /FOR DELETE/);
  assert.doesNotMatch(
    source,
    /SET guide_id = NULL, operator_id = NULL, poi_id = NULL, shop_id = NULL/,
  );
  assert.match(source, /NOT v_keep_pois/);
  assert.match(source, /NOT v_keep_shops/);
  assert.match(source, /NOT v_keep_guides/);
  assert.match(source, /NOT v_keep_operators/);
  assert.match(source, /keep_pois := COALESCE\(\(v_opts ->> 'keepPOIs'\)::boolean, false\)/);
  assert.match(source, /keep_people := COALESCE\(\(v_opts ->> 'keepPeople'\)::boolean, true\)/);
  const softAt = source.indexOf('INTO v_soft_city');
  const decision = source.slice(source.lastIndexOf('SELECT (', softAt), softAt);
  assert.doesNotMatch(decision, /v_keep_/);
  assert.match(decision, /photo_submissions/);
  assert.match(decision, /entity_image_assignments/);
  const deleter = body(source, 'delete_city_admin');
  assert.match(deleter, /UPDATE public\.content_reports/);
  assert.match(deleter, /SET city_id = NULL/);
  assert.doesNotMatch(deleter, /DELETE FROM public\.user_visited_cities/);
  assert.match(source, /user_visited_cities DROP CONSTRAINT/);
  assert.match(source, /COMMENT ON FUNCTION public\.delete_city_admin\(text, jsonb\)/);
  assert.doesNotMatch(source, /COMMENT ON FUNCTION public\.delete_city_admin IS/);
  assert.match(source, /GRANT EXECUTE ON FUNCTION public\.city_is_publicly_visible\(text\)/);
  assert.match(source, /status = 'published'/);
  assert.match(source, /ENABLE ROW LEVEL SECURITY/);
  assert.match(source, /confdeltype = 'c'/);
  assert.match(source, /TO anon\s+USING \(public\.city_is_publicly_visible\(city_id\)\)/);
  assert.match(source, /PERFORM public\.assert_td_admin_all\(\)/);
  assert.match(source, /int09_select_policy_disposition/);
  assert.match(source, /int09_close_public_entity_reads/);
  assert.match(
    source,
    /lettura pubblica documentata ma non è solo PUBLIC USING \(true\) senza WITH CHECK\. Non viene eliminata/,
  );
  assert.match(
    source,
    /lettura permissiva aperta e non è fra quelle da sostituire\. Non viene eliminata/,
  );
  assert.match(
    source,
    /predicato non dimostrato\. Un testo diverso da true non basta a conservarla\. Non viene eliminata/,
  );
  const poiDelete = deleter.indexOf('PERFORM public.delete_poi_with_image_cleanup');
  const poiNull = deleter.indexOf('SET poi_id = NULL');
  const sponsorAt = deleter.indexOf("ma.origin_type = 'sponsor'");
  assert.ok(sponsorAt >= 0 && poiNull > sponsorAt && poiDelete > poiNull);
});

test('la quota sponsor legge il piano dallo sponsor e serializza gli insert', () => {
  const source = sql('20261012191000_sponsor_request_fields_and_quota.sql');
  const fn = body(source, 'assert_sponsor_media_quota');
  assert.match(fn, /plans pl/);
  assert.match(fn, /sp\.status = 'approved'/);
  assert.match(fn, /sp\.poi_id = p_entity_id/);
  assert.match(fn, /count\(\*\)::integer/);
  assert.doesNotMatch(fn, /count\(DISTINCT pl\.type\)/);
  assert.doesNotMatch(fn, /sp\.shop_id/);
  assert.doesNotMatch(fn, /sp\.guide_id/);
  assert.doesNotMatch(fn, /sp\.operator_id/);
  assert.match(fn, /p_entity_type IS DISTINCT FROM 'poi'/);
  assert.match(fn, /nessuna colonna documentata/);
  assert.match(fn, /collegamento sponsor approved non univoco/);
  assert.match(fn, /pg_advisory_xact_lock/);
  assert.match(fn, /origin_type = 'sponsor'/);
  assert.match(fn, /is_current = true/);
  assert.match(fn, /assignment_status = 'active'/);
  assert.match(fn, /sponsor_plan_media_max\(v_plan\)/);
  const limits = body(source, 'sponsor_plan_media_max');
  assert.match(limits, /WHEN 'REGIONAL_ACTIVITY' THEN 10/);
  assert.match(limits, /WHEN 'LOCAL_ACTIVITY' THEN 5/);
  assert.match(limits, /WHEN 'TOUR_GUIDE' THEN 3/);
  assert.match(limits, /WHEN 'TOUR_OPERATOR' THEN 3/);
  assert.match(limits, /WHEN 'DIGITAL_SHOWCASE' THEN 15/);
  assert.match(fn, /LEAST\(v_max, 10\)/);
  assert.match(fn, /p_exclude_assignment_id/);
  assert.doesNotMatch(fn, /p_plan_type/);
  const assignment = body(source, 'enforce_sponsor_media_quota');
  assert.match(assignment, /TG_OP = 'UPDATE'/);
  assert.match(assignment, /assert_sponsor_media_quota/);
  assert.ok(assignment.indexOf('FOR UPDATE') < assignment.indexOf('SELECT ma.origin_type'));
  assert.ok(assignment.indexOf('FOR UPDATE') < assignment.indexOf('assert_sponsor_media_quota'));
  const origin = body(source, 'enforce_sponsor_origin_quota');
  assert.match(origin, /NEW\.origin_type IS DISTINCT FROM 'sponsor'/);
  assert.match(origin, /ORDER BY eia\.entity_type, eia\.entity_id/);
  const originPlansAt = origin.indexOf('sponsor_quota_lock_plans');
  const originPoiAt = origin.indexOf('sponsor_media_quota:poi:');
  const originAssertAt = origin.lastIndexOf('assert_sponsor_media_quota');
  const originAssetAt = origin.indexOf('FOR UPDATE');
  assert.ok(
    originAssetAt > 0 &&
      originPlansAt > originAssetAt &&
      originPoiAt > originPlansAt &&
      originAssertAt > originPoiAt,
  );
  assert.match(
    source,
    /BEFORE INSERT OR UPDATE OF is_current, assignment_status, media_asset_id, entity_type, entity_id/,
  );
  assert.match(source, /BEFORE UPDATE OF origin_type ON public\.media_assets/);
  assert.match(source, /BEFORE INSERT OR UPDATE OF poi_id, status, pricing_version_id/);
  assert.match(source, /BEFORE UPDATE OF plan_id ON public\.pricing_versions/);
  assert.match(source, /BEFORE UPDATE OF type ON public\.plans/);
  assert.match(source, /sponsor_media_quota:poi:/);
  assert.match(source, /sponsor_media_quota:plan:/);
  const quotaFn = body(source, 'assert_sponsor_media_quota');
  assert.ok(
    quotaFn.indexOf('sponsor_quota_lock_plans') <
      quotaFn.indexOf("sponsor_media_quota:' || p_entity_type"),
  );
  const planType = body(source, 'enforce_plan_type_sponsor_quota');
  assert.ok(
    planType.indexOf('sponsor_quota_lock_plans') < planType.indexOf('SELECT DISTINCT sp.poi_id'),
  );
  const versionPlan = body(source, 'enforce_pricing_version_plan_quota');
  assert.ok(
    versionPlan.indexOf('sponsor_quota_lock_plans') <
      versionPlan.indexOf('SELECT DISTINCT sp.poi_id'),
  );
  const rowFit = body(source, 'enforce_sponsor_row_assignment_fit');
  const rowPlansAt = rowFit.indexOf('sponsor_quota_lock_plans');
  const rowPoiAt = rowFit.indexOf('sponsor_media_quota:poi:');
  const rowAssertAt = rowFit.indexOf('assert_poi_sponsor_assignments_fit');
  assert.ok(rowPlansAt >= 0 && rowPoiAt > rowPlansAt && rowAssertAt > rowPoiAt);
  assert.match(rowFit, /ERRCODE = '40001'/);
  assert.doesNotMatch(body(source, 'assert_poi_sponsor_assignments_fit'), /sp\.shop_id/);
  assert.match(
    source,
    /to_regprocedure\('public\.check_sponsor_media_quota\(text,text,text,integer\)'\) IS NOT NULL/,
  );
  assert.match(source, /check_sponsor_media_quota è presente e non viene eliminata/);
  assert.doesNotMatch(source, /DROP FUNCTION IF EXISTS public\.check_sponsor_media_quota/);
  assert.doesNotMatch(source, /CREATE OR REPLACE FUNCTION public\.check_sponsor_media_quota/);
  assert.doesNotMatch(source, /upsert_entity_image_assignment_dual_write/);
  assert.doesNotMatch(source, /INSERT INTO public\.entity_image_assignments/);
  assert.match(
    source,
    /COMMENT ON FUNCTION public\.assert_sponsor_media_quota\(text, text, integer, uuid\)/,
  );
  assert.doesNotMatch(source, /COMMENT ON FUNCTION public\.enforce_sponsor_media_quota IS/);
});

test('la migrazione elimina solo la firma vecchia di consume_ai_credits', () => {
  const source = sql('20261028170000_drop_legacy_consume_ai_credits_overload.sql');
  assert.match(source, /DROP FUNCTION public\.consume_ai_credits\(uuid, text, text\) RESTRICT;/);
  assert.deepEqual(source.match(/DROP FUNCTION[^;]+;/g), [
    'DROP FUNCTION public.consume_ai_credits(uuid, text, text) RESTRICT;',
  ]);
  assert.doesNotMatch(source, /CASCADE/i);
  assert.doesNotMatch(source, /DROP FUNCTION IF EXISTS/);
  assert.doesNotMatch(source, /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION/i);
  assert.doesNotMatch(source, /\bGRANT\b/);
  assert.doesNotMatch(source, /\bREVOKE\b/);
  assert.doesNotMatch(source, /\bALTER\s+FUNCTION\b/i);
  assert.doesNotMatch(source, /^\s*BEGIN\s*;/m);
  assert.doesNotMatch(source, /^\s*COMMIT\s*;/m);
  assert.match(source, /f2077abe652034c4d6e0dc7320095bf4/);
  assert.match(source, /66f92041cf5fe37417df6f7b3d91ba7f/);
  assert.match(source, /v_old_len IS DISTINCT FROM 3719/);
  assert.match(source, /length\(fn\.prosrc\) = 6856/);
  assert.match(source, /fn\.pronargdefaults = 0/);
  assert.match(source, /fn\.pronargdefaults = 1/);
  assert.match(source, /search_path=public,pg_temp/);
  assert.match(source, /p_guest_id text DEFAULT NULL::text/);
  assert.match(source, /INVALID_MODEL_TYPE/);
  assert.match(source, /auth\.uid\(\)/);
  assert.match(source, /expires_at IS NULL/);
  assert.match(source, /FOR UPDATE/);
  assert.match(source, /pg_depend/);
  assert.match(source, /fn\.proacl IS NOT DISTINCT FROM v_new_acl/);
  assert.doesNotMatch(source, /pg_shdepend/);
  const blockerStart = source.indexOf('INTO v_blocker');
  const blockerEnd = source.indexOf(') AS found');
  assert.ok(blockerStart >= 0 && blockerEnd > blockerStart);
  const branches = source.slice(blockerStart, blockerEnd).split('UNION ALL');
  assert.equal(branches.length, 6);
  for (const branch of branches) {
    if (/\brefobjid\b/.test(branch)) {
      assert.match(branch, /refclassid = '(?:pg_proc|pg_extension)'::regclass/);
    }
    if (/\bobjid = v_old\b/.test(branch)) {
      assert.match(branch, /classid = 'pg_proc'::regclass/);
    }
    assert.doesNotMatch(branch, /pg_shdepend/);
  }
  const dependents = branches.find((branch) => branch.includes("'pg_depend '"));
  const extension = branches.find((branch) => branch.includes("'extension '"));
  assert.ok(dependents);
  assert.ok(extension);
  assert.match(dependents, /d\.refclassid = 'pg_proc'::regclass/);
  assert.match(dependents, /d\.refobjid = v_old/);
  assert.match(dependents, /d\.refobjsubid = 0/);
  assert.match(dependents, /d\.deptype::text/);
  assert.doesNotMatch(dependents, /\|\| d\.deptype \|\|/);
  assert.doesNotMatch(dependents, /d\.objid = v_old/);
  assert.match(extension, /d\.classid = 'pg_proc'::regclass/);
  assert.match(extension, /d\.objid = v_old/);
  assert.match(extension, /d\.objsubid = 0/);
  assert.match(extension, /d\.refclassid = 'pg_extension'::regclass/);
  assert.match(extension, /d\.refobjsubid = 0/);
  assert.match(extension, /d\.deptype = 'e'/);
  assert.match(source, /Nessuna funzione è stata eliminata/);
  assert.match(source, /La rimozione è annullata/);
  assert.match(source, /to_regprocedure\('public\.consume_ai_credits\(uuid,text,text,text\)'\)/);
});

test('lo script di integrazione resta in rollback e non è una migration', () => {
  const script = readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      '../../supabase/tests/quality_delta_city_sponsor_referral.sql',
    ),
    'utf8',
  );
  assert.match(script, /qd\.confirm/);
  assert.match(script, /ROLLBACK;/);
  assert.doesNotMatch(script, /^\s*COMMIT\s*;/m);
  assert.match(script, /ARRAY\[0\]::oid\[\]/);
  assert.match(script, /int09_select_policy_disposition/);
  assert.match(script, /int09_close_public_entity_reads/);
  assert.match(script, /delete_city_admin\(v_city, '\{\}'::jsonb\)/);
  assert.match(script, /non univoco/);
  assert.match(script, /nessuna colonna documentata/);
  assert.match(script, /INVALID_MODEL_TYPE/);
  assert.match(script, /2147483648/);
  assert.match(script, /QD_SENTINEL/);
  assert.doesNotMatch(script, /LIKE 'qd\/fill-%'/);
  assert.match(script, /keepServices/);
  assert.match(script, /keepCommunityPhotos/);
  assert.match(script, /keepUserPhotos false non spegne entrambi i flag foto/);
  assert.match(script, /keepUserPhotos": false, "keepCommunityPhotos": true/);
  assert.match(script, /Un JSON null è stato accettato come opzioni/);
  assert.match(script, /chiave non consentita/);
  assert.match(script, /expected\(table_name, policy_name\)/);
  assert.match(script, /qd grant insert failed/);
  assert.match(script, /qd referred_by update failed/);
  assert.match(script, /request\.jwt\.claim\.sub/);
  assert.match(script, /pois_city_id_fkey/);
  assert.match(script, /origin_type = 'sponsor'/);
  assert.match(script, /referral_code duplicati dopo upper\(btrim\(\)\)/);
  assert.doesNotMatch(script, /min\(id\)/);
  assert.match(script, /profiles_referral_code_normalized_uidx/);
  assert.match(script, /indnkeyatts = 1/);
  assert.match(script, /v_sponsor_shop/);
  assert.match(script, /v_poi_cross, v_poi_limit, 'QD cross shop', 'qd', 'real'/);
  assert.match(script, /td_scratch_/);
  assert.match(script, /inet_server_addr/);
  assert.match(script, /data_directory/);
  assert.match(script, /v_poi_hidden/);
  assert.doesNotMatch(script, /run-quality-delta-concurrency/);
  assert.doesNotMatch(script, /quality_delta_two_sessions/);
});

test('il contratto Gold regionale non riscrive la migrazione del 12 ottobre', () => {
  const source = sql('20261101194500_sponsor_region_and_city_delete_contract.sql');
  const region = body(source, 'enforce_sponsor_region_coherence');
  const handle = body(source, 'handle_city_deleted_for_sponsors');
  const deleter = body(source, 'delete_city_admin');
  const contract = body(source, 'int09_assert_city_delete_write_contract');
  assert.match(region, /SET search_path = public, pg_temp/);
  assert.match(region, /SECURITY DEFINER/);
  assert.match(region, /NEW\.region_id := OLD\.region_id/);
  assert.match(region, /NEW\.region_id := NULL/);
  assert.match(region, /REGIONAL_ACTIVITY/);
  assert.match(region, /cities\.region_id|city_row\.region_id/);
  assert.doesNotMatch(region, /last_city_id/);
  assert.doesNotMatch(region, /admin_region/);
  assert.doesNotMatch(region, /set_config/);
  assert.doesNotMatch(region, /current_setting/);
  assert.match(source, /REFERENCES public\.regions \(id\) ON DELETE RESTRICT/);
  assert.match(source, /idx_sponsors_region_id_not_null/);
  assert.match(source, /WHERE region_id IS NOT NULL/);
  assert.match(source, /Backfill Gold interrotto/);
  assert.match(source, /sponsors_region_coherence/);
  assert.match(source, /zzz_sponsors_assignment_fit/);
  assert.doesNotMatch(source, /set_sponsor_region/);
  assert.doesNotMatch(source, /CREATE TRIGGER[\s\S]*ON public\.cities/);
  assert.match(handle, /REGIONAL_ACTIVITY/);
  assert.match(handle, /last_city_id = sponsor_row\.city_id/);
  assert.match(handle, /SET search_path = public, pg_temp/);
  assert.doesNotMatch(
    source,
    /GRANT EXECUTE ON FUNCTION public\.handle_city_deleted_for_sponsors\(text\) TO authenticated/,
  );
  assert.match(
    source,
    /REVOKE ALL ON FUNCTION public\.handle_city_deleted_for_sponsors\(text\) FROM PUBLIC, anon, authenticated/,
  );
  assert.match(source, /has_function_privilege/);
  assert.match(source, /LOCK TABLE public\.sponsors IN ACCESS EXCLUSIVE MODE/);
  assert.match(source, /LOCK TABLE public\.cities IN SHARE MODE NOWAIT/);
  assert.doesNotMatch(source, /LOCK TABLE public\.cities IN ACCESS EXCLUSIVE MODE/);
  assert.ok(
    source.indexOf('LOCK TABLE public.sponsors') < source.indexOf('LOCK TABLE public.cities'),
  );
  assert.ok(source.indexOf('LOCK TABLE public.cities') < source.indexOf('$gold_region_precheck$'));
  assert.match(source, /city_row\.id IS NULL/);
  assert.match(
    source,
    /zzz_sponsors_assignment_fit non è associato a enforce_sponsor_row_assignment_fit/,
  );
  const handleAt = deleter.indexOf('PERFORM public.handle_city_deleted_for_sponsors');
  const poiNull = deleter.indexOf('SET poi_id = NULL');
  const poiDelete = deleter.indexOf('PERFORM public.delete_poi_with_image_cleanup');
  assert.ok(poiNull >= 0 && handleAt > poiNull && poiDelete > handleAt);
  assert.match(deleter.slice(handleAt - 40, handleAt), /IF NOT v_keep_pois THEN/);
  assert.match(deleter, /int09_assert_city_delete_write_contract/);
  assert.doesNotMatch(deleter, /v_unlisted/);
  assert.match(deleter, /pois_staging/);
  assert.match(deleter, /user_visited_cities/);
  assert.match(deleter, /affiliate_clicks/);
  assert.match(deleter, /sponsor_requests/);
  assert.match(deleter, /entity_image_history/);
  assert.match(deleter, /orphan_city_tag = v_city_name/);
  assert.doesNotMatch(deleter, /UPDATE public\.content_reports/);
  assert.doesNotMatch(deleter, /DELETE FROM public\.user_visited_cities/);
  assert.match(contract, /on_photo_approved_update/);
  assert.match(contract, /zzz_entity_image_assignments_sponsor_quota/);
  assert.match(contract, /reviews_sync_poi_rating/);
  assert.match(contract, /update_city_on_poi_change/);
  assert.match(contract, /1a6a3ea66dadbe991467047cea76ed41/);
  assert.match(contract, /bd0a5432d9e35289c241210b698866ac/);
  assert.match(contract, /e8c56095b25a284be96ac8faa2cd9cdd/);
  assert.match(contract, /98d621c6801b5044b1b193684848aad9/);
  assert.match(contract, /7467231ba10b18b705b03219aeb48622/);
  assert.match(contract, /e357d6199ff82d42fd522abc02fd1e5a/);
  assert.match(contract, /2afe689e69e15e88c0cebe999261ce21/);
  assert.match(contract, /tgfoid/);
  assert.match(contract, /non è associato a award_xp_for_action/);
  assert.match(contract, /v_type IS DISTINCT FROM 17::smallint/);
  assert.match(contract, /trigger_info\.tgfoid/);
  const photoUpdateAt = contract.indexOf('Contratto photo_submissions UPDATE');
  assert.ok(photoUpdateAt > 0);
  const photoUpdateQuery = contract.slice(
    contract.lastIndexOf("photo_submissions'::regclass", photoUpdateAt),
    photoUpdateAt,
  );
  assert.match(photoUpdateQuery, /\(trigger_info\.tgtype & 16\) = 16/);
  assert.match(photoUpdateQuery, /\(trigger_info\.tgtype & 8\) = 0/);
  assert.doesNotMatch(photoUpdateQuery, /\(trigger_info\.tgtype & 8\) = 8/);
  for (const triggerName of [
    'on_photo_approved_update',
    'zzz_entity_image_assignments_sponsor_quota',
    'entity_image_history_append_only',
    'entity_image_history_deny_truncate',
    'reviews_sync_poi_rating',
    'update_city_on_poi_change',
    'zzz_sponsors_assignment_fit',
    'trg_update_admin_notes_timestamp',
    'sponsors_region_coherence',
  ]) {
    const nameAt = contract.indexOf(`trigger_info.tgname = '${triggerName}'`);
    assert.ok(nameAt >= 0, triggerName);
    const selectAt = contract.lastIndexOf('SELECT trigger_info.tgenabled', nameAt);
    assert.ok(selectAt >= 0 && nameAt - selectAt < 900, triggerName);
    const check = contract.slice(nameAt, nameAt + 2500);
    const associatedAt = check.indexOf('non è associato');
    const enabledAt = check.indexOf(`${triggerName} non è abilitato`);
    assert.ok(associatedAt >= 0 && enabledAt > associatedAt, triggerName);
    assert.match(check, /v_enabled IS NULL OR v_enabled::text NOT IN \('O', 'A'\)/);
  }
  assert.match(contract, /non è associato a enforce_sponsor_media_quota/);
  assert.match(contract, /non è associato a entity_image_history_deny_mutation/);
  assert.match(contract, /regexp_replace\(btrim\(/);
  assert.match(
    contract,
    /'BEGIN RAISE EXCEPTION ''entity_image_history è append-only: UPDATE\/DELETE non consentiti\.''; END;'/,
  );
  assert.match(
    contract,
    /'BEGIN RAISE EXCEPTION ''entity_image_history è append-only: TRUNCATE non consentito\.''; END;'/,
  );
  assert.match(contract, /non è associato a trg_reviews_sync_poi_rating/);
  assert.match(contract, /non è associato a update_city_timestamp/);
  assert.match(contract, /non è associato a enforce_sponsor_row_assignment_fit/);
  assert.doesNotMatch(source, /handle_review_approval_xp/);
  assert.doesNotMatch(source, /auto_refresh_city_classification/);
  assert.doesNotMatch(source, /guard_wikimedia_validated_write/);
  assert.doesNotMatch(source, /guard_admin_blocked_write/);
  assert.doesNotMatch(source, /enforce_sponsor_origin_quota/);
  assert.doesNotMatch(source, /CREATE OR REPLACE FUNCTION public\.enforce_sponsor_media_quota/);
  assert.doesNotMatch(
    source,
    /CREATE OR REPLACE FUNCTION public\.entity_image_history_deny_mutation/,
  );
  const script = readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      '../../supabase/tests/gold_region_city_delete_contract.sql',
    ),
    'utf8',
  );
  assert.match(script, /ROLLBACK;/);
  assert.doesNotMatch(script, /^\s*COMMIT\s*;/m);
  assert.match(script, /td_scratch_/);
  assert.match(script, /NOT A MIGRATION/);
  assert.match(script, /cities\.region_id|Il backfill di riga non ha usato cities\.region_id/);
  assert.match(script, /keepPOIs true non ha conservato/);
  assert.match(script, /Gold non ha conservato region_id/);
  assert.match(script, /sponsor locale non è stato scollegato/);
  assert.match(script, /rollback non ha annullato/);
  assert.match(script, /Quota sponsor superata/);
  assert.match(script, /append-only: UPDATE\/DELETE non consentiti/);
  assert.match(script, /append-only: TRUNCATE non consentito/);
  assert.match(script, /ha accettato un UPDATE/);
  assert.match(script, /ha accettato un DELETE/);
  assert.match(script, /ha accettato un TRUNCATE/);
  assert.match(script, /TRUNCATE TABLE public\.entity_image_history/);
  assert.match(script, /DELETE FROM public\.entity_image_history WHERE id = v_history/);
  assert.match(script, /Autenticazione richiesta/);
  assert.match(script, /seconda cancellazione|Seconda cancellazione/);
  assert.doesNotMatch(script, /SAVEPOINT/);
  assert.doesNotMatch(script, /ROLLBACK TO/);
  assert.match(script, /GR_ROLLBACK_STAGING/);
  assert.match(script, /handle_city_deleted_for_sponsors/);
  assert.match(script, /SET LOCAL ROLE authenticated/);
  assert.match(script, /authenticated non amministratore/);
  assert.match(script, /percorso amministrativo non ha scollegato/);
  assert.match(script, /non è associato a award_xp_for_action/);
  assert.match(script, /SET city_id = v_city_other, poi_id = NULL/);
  assert.match(script, /DISABLE TRIGGER %I/);
  assert.match(script, /non è abilitato/);
  assert.doesNotMatch(script, /SET city_id = v_city_other WHERE id = v_gold/);
  const doStart = script.indexOf('DO $gold_contract$');
  const doEnd = script.indexOf('$gold_contract$;');
  assert.ok(doStart >= 0 && doEnd > doStart);
  const doBody = script.slice(doStart, doEnd);
  assert.doesNotMatch(doBody, /SAVEPOINT/);
  assert.doesNotMatch(doBody, /ROLLBACK\s+TO/);
  assert.match(doBody, /RAISE EXCEPTION 'GR_ROLLBACK_STAGING';\s*EXCEPTION/);
  const disableAt = doBody.indexOf('DISABLE TRIGGER');
  const restoreAt = doBody.indexOf('GR_RESTORE_ENABLED', disableAt);
  assert.ok(disableAt >= 0 && restoreAt > disableAt);
  assert.ok(doBody.indexOf('PERFORM public.delete_city_admin', disableAt) < restoreAt);
  const replicaAt = doBody.indexOf('ENABLE REPLICA TRIGGER', restoreAt);
  const replicaRestore = doBody.indexOf('GR_RESTORE_REPLICA', replicaAt);
  assert.ok(replicaAt > restoreAt && replicaRestore > replicaAt);
  const replica = doBody.slice(replicaAt, replicaRestore);
  assert.match(replica, /non è abilitato/);
  assert.ok(replica.includes('PERFORM public.delete_city_admin'));
  const disableCapture = doBody.lastIndexOf('INTO v_enabled_before', disableAt);
  const replicaCapture = doBody.lastIndexOf('INTO v_enabled_before', replicaAt);
  assert.ok(disableCapture >= 0 && disableAt - disableCapture < 500);
  assert.ok(replicaCapture > restoreAt && replicaAt - replicaCapture < 500);
  assert.match(doBody.slice(restoreAt, replicaAt), /IS DISTINCT FROM v_enabled_before/);
  assert.match(
    doBody.slice(replicaRestore, replicaRestore + 700),
    /IS DISTINCT FROM v_enabled_before/,
  );
});

test('stripSqlComments conserva le stringhe dollar-quoted e rimuove i commenti SQL', () => {
  const dollar = stripSqlComments('SELECT $$-- resta$$, $tag$/* resta */$tag$;');
  assert.equal(dollar, 'SELECT $$-- resta$$, $tag$/* resta */$tag$;');

  const comments = stripSqlComments('SELECT 1; -- via\n/* outer /* inner */ still */\nSELECT 2;');
  assert.equal(comments, 'SELECT 1; \n\nSELECT 2;');

  const quotes = stripSqlComments("SELECT E'a\\'--b', 'c''--d'; -- fine\nSELECT 3;");
  assert.equal(quotes, "SELECT E'a\\'--b', 'c''--d'; \nSELECT 3;");

  const source = [
    'CREATE FUNCTION public.sample()',
    'AS $fn$',
    'BEGIN',
    '  -- nota',
    '  PERFORM $$; SELECT 1; $$;',
    '  PERFORM $tag$/* resta */$tag$;',
    'END;',
    '$fn$;',
  ].join('\n');
  const whole = stripSqlComments(source);
  assert.match(whole, /-- nota/);
  assert.match(whole, /PERFORM \$\$; SELECT 1; \$\$;/);
  const extracted = routine(whole, 'public.sample');
  assert.match(extracted, /AS \$fn\$/);
  assert.match(extracted, /PERFORM \$\$; SELECT 1; \$\$;/);
  assert.match(extracted, /PERFORM \$tag\$\/\* resta \*\/\$tag\$;/);
  assert.match(extracted, /END;/);
  assert.doesNotMatch(extracted, /-- nota/);
  assert.doesNotMatch(extracted, /\$fn$;/);

  assert.equal(
    stripSqlComments('SELECT $$-- resta /* resta */$$;'),
    'SELECT $$-- resta /* resta */$$;',
  );
  assert.equal(
    stripSqlComments('SELECT $_a1$-- resta /* resta */$_a1$;'),
    'SELECT $_a1$-- resta /* resta */$_a1$;',
  );
  assert.equal(
    stripSqlComments('SELECT $tag2$-- resta /* resta */$tag2$;'),
    'SELECT $tag2$-- resta /* resta */$tag2$;',
  );
  assert.equal(
    stripSqlComments('SELECT $1abc$ -- via /* no */\nSELECT 2;'),
    'SELECT $1abc$ \nSELECT 2;',
  );
  const named = routine(
    [
      'CREATE FUNCTION public.sample() AS $_a1$',
      'BEGIN',
      '  PERFORM $$-- resta /* resta */$$;',
      'END;',
      '$_a1$;',
    ].join('\n'),
    'public.sample',
  );
  assert.match(named, /AS \$_a1\$/);
  assert.match(named, /PERFORM \$\$-- resta \/\* resta \*\/\$\$;/);
  assert.match(named, /END;/);

  assert.equal(
    stripSqlComments('-- $tag$\nSELECT 1; -- via\nSELECT 2;'),
    '\nSELECT 1; \nSELECT 2;',
  );
  assert.equal(stripSqlComments('/* $fn$ */\nSELECT 1;'), '\nSELECT 1;');
  assert.equal(
    stripSqlComments("SELECT '-- $tag$ /* resta */'; -- via\nSELECT 2;"),
    "SELECT '-- $tag$ /* resta */'; \nSELECT 2;",
  );

  const commentedRoutine = routine(
    [
      'CREATE FUNCTION public.sample()',
      'AS $fn$',
      'BEGIN',
      '  -- $fn$',
      '  RETURN 1;',
      'END;',
      '$fn$;',
      'SELECT 9;',
    ].join('\n'),
    'public.sample',
  );
  assert.match(commentedRoutine, /RETURN 1;/);
  assert.match(commentedRoutine, /END;/);
  assert.doesNotMatch(commentedRoutine, /SELECT 9/);

  const commentedDo = doBlock(
    ['DO $gold$', 'BEGIN', '  /* $gold$ */', '  PERFORM 1;', 'END;', '$gold$;', 'SELECT 9;'].join(
      '\n',
    ),
    'gold',
  );
  assert.match(commentedDo, /PERFORM 1;/);
  assert.match(commentedDo, /END;/);
  assert.doesNotMatch(commentedDo, /SELECT 9/);
});

test('identificatori quotati e dollar quote restano nel loro contesto lessicale', () => {
  assert.equal(stripSqlComments('SELECT "keep--this" FROM t;'), 'SELECT "keep--this" FROM t;');
  assert.equal(
    stripSqlComments('SELECT "keep/*this*/too" FROM t;'),
    'SELECT "keep/*this*/too" FROM t;',
  );
  assert.equal(stripSqlComments('SELECT "a""b" FROM t;'), 'SELECT "a""b" FROM t;');
  assert.equal(
    stripSqlComments('SELECT column$tag$ FROM t; -- via\n'),
    'SELECT column$tag$ FROM t; \n',
  );
  assert.equal(stripSqlComments('SELECT "column$tag$" FROM t;'), 'SELECT "column$tag$" FROM t;');
  assert.equal(stripSqlComments('SELECT column$$ FROM t; -- via\n'), 'SELECT column$$ FROM t; \n');
  assert.equal(
    stripSqlComments('SELECT column$$$tag$ FROM t; -- via\n'),
    'SELECT column$$$tag$ FROM t; \n',
  );
  assert.equal(
    stripSqlComments('SELECT column$tag$more$ FROM t; -- via\n'),
    'SELECT column$tag$more$ FROM t; \n',
  );
  assert.equal(
    stripSqlComments('SELECT $$-- resta /* resta */$$;'),
    'SELECT $$-- resta /* resta */$$;',
  );
  assert.equal(stripSqlComments('SELECT $tag$-- resta$tag$;'), 'SELECT $tag$-- resta$tag$;');
  assert.equal(stripSqlComments('SELECT $1abc$ -- via\nSELECT 2;'), 'SELECT $1abc$ \nSELECT 2;');

  const extracted = routine(
    [
      'CREATE FUNCTION public.sample()',
      'AS $fn$',
      'BEGIN',
      '  PERFORM "keep--this /* $fn$ */";',
      '  PERFORM column$tag$;',
      "  PERFORM '-- $fn$';",
      '  RETURN 1;',
      'END;',
      '$fn$;',
      '-- $fn$',
      'SELECT 9;',
    ].join('\n'),
    'public.sample',
  );
  assert.match(extracted, /"keep--this \/\* \$fn\$ \*\/"/);
  assert.match(extracted, /column\$tag\$/);
  assert.match(extracted, /'-- \$fn\$'/);
  assert.match(extracted, /RETURN 1;/);
  assert.doesNotMatch(extracted, /SELECT 9/);

  const block = doBlock(
    [
      'DO $gold$',
      'BEGIN',
      '  PERFORM "/* $gold$ */";',
      '  PERFORM 1;',
      'END;',
      '$gold$;',
      '/* $gold$ */',
      'SELECT 9;',
    ].join('\n'),
    'gold',
  );
  assert.match(block, /"\/\* \$gold\$ \*\/"/);
  assert.match(block, /PERFORM 1;/);
  assert.doesNotMatch(block, /SELECT 9/);
});
