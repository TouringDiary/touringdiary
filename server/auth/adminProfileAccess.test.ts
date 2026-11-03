import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isActiveAdminProfile } from './adminProfileAccess';

test('un amministratore è autorizzato solo con profilo active', () => {
  assert.equal(isActiveAdminProfile('admin_all', 'active'), true);
  assert.equal(isActiveAdminProfile('admin_limited', 'active'), true);
  assert.equal(isActiveAdminProfile('admin_all', 'suspended'), false);
  assert.equal(isActiveAdminProfile('admin_all', null), false);
  assert.equal(isActiveAdminProfile('user', 'active'), false);
  assert.equal(isActiveAdminProfile('admin_all', 'active-test'), false);
});
