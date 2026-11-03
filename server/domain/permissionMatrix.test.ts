import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  canAssignPrivilegedCode,
  canEditRoleDefault,
  canEditUserOverride,
} from './permissionMatrix';

const migrationPath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../supabase/migrations/20261017120000_role_permissions_and_overrides.sql',
);
const migration = readFileSync(migrationPath, 'utf8');
const sql = migration
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');

function policyStatement(name: string): string {
  const quoted = sql.indexOf(`CREATE POLICY "${name}"`);
  const plain = sql.indexOf(`CREATE POLICY ${name}`);
  const start = quoted >= 0 ? quoted : plain;
  assert.ok(start >= 0, name);
  const end = sql.indexOf(';', start);
  assert.ok(end > start, name);
  const statement = sql.slice(start, end);
  assert.match(statement, /ON public\./);
  assert.match(statement, /\bFOR\b/);
  return statement;
}

function functionBody(name: string): string {
  const marker = `FUNCTION public.${name}`;
  const created = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}`);
  const start = created >= 0 ? created : sql.indexOf(`CREATE FUNCTION public.${name}`);
  assert.ok(start >= 0, name);
  assert.ok(sql.indexOf(marker, start) >= start, name);
  const end = sql.indexOf('$$;', start);
  assert.ok(end > start, name);
  return sql.slice(start, end);
}

const droppedPolicies = [...sql.matchAll(/DROP POLICY IF EXISTS ("[^"]+"|\w+)/g)].map((match) =>
  match[1].replaceAll('"', ''),
);

test('admin_all modifica ogni predefinito e anche il proprio override', () => {
  assert.equal(canEditRoleDefault('admin_all', 'admin_all'), true);
  assert.equal(canEditRoleDefault('admin_all', 'admin_limited'), true);
  assert.equal(canEditRoleDefault('admin_all', 'business'), true);
  assert.equal(
    canEditUserOverride(
      'admin_all',
      '11111111-1111-1111-1111-111111111111',
      '11111111-1111-1111-1111-111111111111',
    ),
    true,
  );
});

test('admin_limited non tocca i predefiniti amministrativi né il proprio override', () => {
  assert.equal(canEditRoleDefault('admin_limited', 'admin_all'), false);
  assert.equal(canEditRoleDefault('admin_limited', 'admin_limited'), false);
  assert.equal(canEditRoleDefault('admin_limited', 'business'), true);
  assert.equal(canEditRoleDefault('admin_limited', 'user'), true);
  assert.equal(
    canEditUserOverride(
      'admin_limited',
      '22222222-2222-2222-2222-222222222222',
      '22222222-2222-2222-2222-222222222222',
    ),
    false,
  );
  assert.equal(
    canEditUserOverride(
      'admin_limited',
      '22222222-2222-2222-2222-222222222222',
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    ),
    true,
  );
});

test('un codice amministrativo non si assegna a user o business', () => {
  assert.equal(canAssignPrivilegedCode('admin_limited', 'ADM-LYT-EDIT', 'user'), false);
  assert.equal(canAssignPrivilegedCode('admin_limited', 'ADM-USR-FULL', 'business'), false);
  assert.equal(canAssignPrivilegedCode('admin_all', 'ADM-LYT-EDIT', 'user'), false);
  assert.equal(canAssignPrivilegedCode('admin_all', 'ADM-LYT-EDIT', 'admin_limited'), true);
  assert.equal(canAssignPrivilegedCode('admin_limited', 'CMT-VOT', 'user'), true);
});

test('testo SQL: la migrazione non cancella gli override quando cambia il ruolo', () => {
  assert.equal(sql.includes('CREATE TRIGGER'), true);
  assert.equal(sql.includes('itineraries_guard_privileged_columns'), true);
  assert.equal(/CREATE TRIGGER[\s\S]{0,200}user_permission_overrides/.test(sql), false);
  assert.equal(migration.includes('ON DELETE CASCADE'), true);
  assert.equal(migration.includes('DELETE FROM public.user_permission_overrides'), false);
});

test('testo SQL, non esecuzione: i codici amministrativi precedono la lettura dell’override', () => {
  const body = functionBody('effective_permission');
  const unknownList = body.indexOf('p_code NOT IN');
  const roleGate = body.indexOf('p_code IN (', unknownList + 1);
  const gateEnd = body.indexOf('AND v_role NOT IN', roleGate);
  const viewCheck = body.indexOf("p_code = 'ADM-USR-VIEW'", gateEnd);
  const overrideRead = body.indexOf('FROM public.user_permission_overrides', viewCheck);
  assert.ok(unknownList > 0 && roleGate > unknownList);
  assert.ok(gateEnd > roleGate && viewCheck > gateEnd && overrideRead > viewCheck);
  const gateList = body.slice(roleGate, gateEnd);
  for (const code of [
    'ADM-USR-FULL',
    'ADM-USR-VIEW',
    'ADM-CNT-FULL',
    'ADM-CNT-MOD',
    'ADM-SET-FULL',
    'ADM-LYT-EDIT',
    'ADM-STS-VIEW',
  ]) {
    assert.equal(gateList.includes(`'${code}'`), true, code);
  }
  assert.equal(gateList.includes('ITN-PLAN-SELF'), false);
  assert.equal(body.slice(gateEnd, viewCheck).includes("'admin_all', 'admin_limited'"), true);
});

test('testo SQL, non esecuzione RLS: le policy sostituite e Owner Mod', () => {
  const replaced = [
    'Admin Write Design',
    'Allow All Design Rules',
    'Enable write access for authenticated users',
    'Enable insert for authenticated users only',
    'Public Insert Reviews',
    'Users can create reviews',
    'Admin full access to reviews',
    'Auth Insert Itineraries',
    'Users Own Their Data',
    'Users can manage own itineraries',
    'Owner Mod Itineraries',
    'suggestions_insert_own',
    'suggestions_admin_all',
    'photo_submissions_admin_all',
    'photo_submissions_update_own_pending',
    'Public Read Itineraries',
    'Public Read Community',
    'Public itineraries are viewable by everyone',
    'Collaborators update shared diaries',
    'shared_resources_owner_write',
    'Authenticated users insert own sponsor requests',
  ];
  for (const name of replaced) {
    assert.equal(droppedPolicies.includes(name), true, name);
  }
  for (const name of [
    'design_system_rules_write_adm_lyt',
    'reviews_insert_own_cmt_vot',
    'Auth Insert Itineraries',
    'suggestions_insert_own',
    'photo_submissions_admin_update',
    'photo_submissions_admin_delete',
    'Public read published editorial itineraries',
    'Collaborators update shared diaries',
    'shared_resources_owner_write',
    'Admins delete editorial itineraries',
    'Authenticated users insert own sponsor requests',
  ]) {
    assert.ok(policyStatement(name).length > 0, name);
  }
  const kept = ['Collaborators view shared diaries', 'Allow admin roles to read sponsor requests'];
  for (const name of kept) {
    assert.equal(droppedPolicies.includes(name), false, name);
    assert.equal(sql.includes(`CREATE POLICY "${name}"`), false, name);
  }
  const design = policyStatement('design_system_rules_write_adm_lyt');
  assert.match(design, /FOR ALL/);
  assert.match(design, /TO authenticated/);
  assert.match(design, /is_td_admin\(auth\.uid\(\)\)/);
  assert.match(design, /effective_permission\(auth\.uid\(\), 'ADM-LYT-EDIT'\)/);
  const photoDelete = policyStatement('photo_submissions_admin_delete');
  assert.match(photoDelete, /caller_is_admin_all\(\)/);
  assert.equal(photoDelete.includes('is_admin_all(auth.uid())'), false);
  const callerStart = sql.indexOf('FUNCTION public.caller_is_admin_all()');
  const callerEnd = sql.indexOf('$$;', callerStart);
  const caller = sql.slice(callerStart, callerEnd);
  assert.match(caller, /SECURITY DEFINER/);
  assert.match(caller, /is_admin_all\(auth\.uid\(\)\)/);
  assert.equal(caller.includes('p_uid'), false);
  assert.equal(sql.includes('WITH CHECK (true)'), false);
  assert.equal(sql.includes('USING (true)'), false);
  assert.equal(sql.includes('TO anon'), false);
  assert.equal(sql.includes('global_settings'), false);
  const ownSelect = policyStatement('Users Own Their Data');
  assert.match(ownSelect, /FOR SELECT/);
  assert.equal(ownSelect.includes('FOR ALL'), false);
  assert.equal(ownSelect.includes('ITN-PLAN-SELF'), false);
  const ownDelete = policyStatement('Users can manage own itineraries');
  assert.match(ownDelete, /FOR DELETE/);
  assert.match(ownDelete, /auth\.uid\(\) = user_id/);
  assert.match(ownDelete, /type = 'personal'/);
  assert.match(ownDelete, /effective_permission\(auth\.uid\(\), 'ITN-PLAN-SELF'\)/);
  assert.equal(ownDelete.includes('FOR ALL'), false);
  const publicRead = policyStatement('Public read published editorial itineraries');
  assert.match(publicRead, /status = 'published'/);
  assert.match(publicRead, /'community'/);
  assert.match(publicRead, /'official'/);
  assert.match(publicRead, /'ai'/);
  assert.equal(publicRead.includes('true'), false);
  const collaboratorUpdate = policyStatement('Collaborators update shared diaries');
  assert.match(collaboratorUpdate, /type = 'personal'/);
  assert.match(collaboratorUpdate, /can_access_collaborative_diary\(id, true\)/);
  assert.match(sql, /copy_personal_diary_for_caller/);
  const ownerUpdate = policyStatement('Owner Mod Itineraries');
  assert.match(ownerUpdate, /FOR UPDATE/);
  assert.equal(/USING \(\s*auth\.uid\(\) = user_id/.test(ownerUpdate), false);
  assert.equal(/WITH CHECK \(\s*auth\.uid\(\) = user_id/.test(ownerUpdate), false);
  const nonPersonal = [
    ...ownerUpdate.matchAll(
      /type IS DISTINCT FROM 'personal'[\s\S]*?is_td_admin\(auth\.uid\(\)\)\s*\)/g,
    ),
  ];
  assert.equal(nonPersonal.length, 2);
  for (const branch of nonPersonal) {
    assert.equal(branch[0].includes('user_id'), false);
    assert.equal(branch[0].includes('auth.uid() = user_id'), false);
  }
  const personal = [
    ...ownerUpdate.matchAll(
      /type = 'personal'[\s\S]*?effective_permission\(auth\.uid\(\), 'ITN-PLAN-SELF'\)\s*\)/g,
    ),
  ];
  assert.equal(personal.length, 2);
  for (const branch of personal) {
    assert.match(branch[0], /user_id = auth\.uid\(\)/);
  }
  const authInsertDrop = sql.indexOf('DROP POLICY IF EXISTS "Auth Insert Itineraries"');
  const authInsertCreate = sql.indexOf('CREATE POLICY "Auth Insert Itineraries"');
  assert.ok(authInsertDrop >= 0 && authInsertCreate > authInsertDrop);
  assert.equal(sql.slice(authInsertDrop, authInsertCreate).includes('CREATE POLICY'), false);
  assert.match(policyStatement('Auth Insert Itineraries'), /FOR INSERT/);
  assert.equal(/FOR ALL\s+TO authenticated\s+USING \(auth\.uid\(\) = user_id\)/.test(sql), false);
  const editorialDelete = policyStatement('Admins delete editorial itineraries');
  assert.match(editorialDelete, /FOR DELETE/);
  assert.match(editorialDelete, /is_td_admin\(auth\.uid\(\)\)/);
  assert.match(editorialDelete, /'community'/);
  assert.match(editorialDelete, /'official'/);
  assert.match(editorialDelete, /'ai'/);
  assert.equal(editorialDelete.includes('ITN-PLAN-SELF'), false);
  assert.equal(editorialDelete.includes('personal'), false);
});

test('testo SQL, non esecuzione: la copia non usa il collegamento Workspace', () => {
  const body = functionBody('copy_personal_diary_for_caller');
  assert.match(body, /SECURITY DEFINER/);
  assert.match(body, /search_path = public, pg_temp/);
  assert.equal(body.includes('workspace_resources'), false);
  assert.equal(body.includes('workspace_resource_permissions'), false);
  assert.equal(body.includes('workspaces'), false);
  assert.match(body, /v_source\.user_id = v_uid/);
  assert.match(body, /invites\.status = 'pending'::public\.resource_invite_status/);
  assert.match(body, /resources\.owner_id = v_source\.user_id/);
  assert.match(body, /members\.user_id = v_uid/);
  assert.match(body, /v_source\.type IS DISTINCT FROM 'personal'/);
  assert.match(body, /user_id,\s*title/);
  const values = body.slice(body.indexOf('VALUES'));
  assert.match(values, /v_uid,/);
  assert.equal(values.includes('p_owner_id'), false);
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.copy_personal_diary_for_caller\(uuid, uuid, text\) TO authenticated;/,
  );
});

test('testo SQL, non esecuzione: il trigger dichiara EXECUTE e lascia user_id all’admin', () => {
  const body = functionBody('itineraries_guard_privileged_columns');
  assert.match(body, /NEW\.user_id IS DISTINCT FROM OLD\.user_id/);
  assert.match(body, /NEW\.type IS DISTINCT FROM OLD\.type/);
  assert.match(body, /is_td_admin\(auth\.uid\(\)\)/);
  assert.equal(body.includes('SECURITY DEFINER'), false);
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.itineraries_guard_privileged_columns\(\) TO authenticated, service_role;/,
  );
  assert.equal(
    sql.includes('GRANT EXECUTE ON FUNCTION public.itineraries_guard_privileged_columns() TO anon'),
    false,
  );
});

test('le route città restano delle due identità amministrative', () => {
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '../routes/admin.routes.ts'),
    'utf8',
  );
  const middleware = source.indexOf('await readTdAdmin(req)');
  const start = source.indexOf("router.patch('/cities/");
  const end = source.indexOf("router.get('/partner-integrations'");
  assert.ok(middleware >= 0 && start > middleware);
  const cities = source.slice(start, end);
  assert.equal(cities.includes('requireOwner'), false);
  assert.match(
    cities,
    /updateCityStatus\([\s\S]*persistCityDetails\([\s\S]*patchCityManifestFields\([\s\S]*patchCityBadge\([\s\S]*patchCityHomeOrder\(/,
  );
});
