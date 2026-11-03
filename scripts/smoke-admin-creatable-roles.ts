/**
 * Smoke — limiti di ruolo per POST /api/admin/create-user.
 * La rotta usa le stesse funzioni. Eseguire: npx tsx scripts/smoke-admin-creatable-roles.ts
 */
import {
  canCreateAccountRole,
  creatableRolesFor,
  resolveRequestedAccountRole,
} from '../src/domain/admin/creatableAccountRoles';

const issues: string[] = [];

function assert(condition: boolean, message: string): void {
  if (!condition) issues.push(message);
}

const adminAll = creatableRolesFor('admin_all');
const adminLimited = creatableRolesFor('admin_limited');

assert(
  adminAll.join(',') === 'user,business,admin_limited,admin_all',
  'admin_all deve poter creare user, business, admin_limited, admin_all',
);
assert(adminLimited.join(',') === 'user', 'admin_limited può creare solo un utente ordinario');
assert(creatableRolesFor('user').length === 0, 'un utente normale non ha ruoli creabili');
assert(creatableRolesFor('guest').length === 0, 'un ospite non ha ruoli creabili');
assert(creatableRolesFor('business').length === 0, 'un partner non ha ruoli creabili');

for (const role of ['user', 'business', 'admin_limited', 'admin_all'] as const) {
  assert(canCreateAccountRole('admin_all', role), `admin_all può creare ${role}`);
}
assert(
  canCreateAccountRole('admin_limited', 'user'),
  'admin_limited può creare un utente ordinario',
);
for (const role of ['business', 'admin_limited', 'admin_all'] as const) {
  assert(!canCreateAccountRole('admin_limited', role), `admin_limited non crea ${role}`);
}
assert(!canCreateAccountRole('admin_all', 'guest'), 'guest non è creabile');
assert(!canCreateAccountRole('user', 'user'), 'un non amministratore non crea utenti');
assert(!canCreateAccountRole('admin_all', 'superuser'), 'un ruolo sconosciuto è rifiutato');

assert(resolveRequestedAccountRole(undefined) === 'user', 'ruolo assente diventa user');
assert(resolveRequestedAccountRole('') === 'user', 'ruolo vuoto diventa user');
assert(resolveRequestedAccountRole('business') === 'business', 'ruolo esplicito resta');
assert(resolveRequestedAccountRole(12) === '', 'un ruolo non testuale non è valido');
assert(
  !canCreateAccountRole('admin_all', resolveRequestedAccountRole(['admin_all'])),
  'una richiesta con ruolo non testuale non passa',
);

if (issues.length > 0) {
  console.error('[smoke-admin-creatable-roles] FAILED');
  for (const issue of issues) console.error(' -', issue);
  process.exit(1);
}

console.log('[smoke-admin-creatable-roles] OK — matrice ruoli allineata a Nuova Utenza');
