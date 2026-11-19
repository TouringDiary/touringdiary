// STRATEGIA SOSPESA — modulo di supporto della pubblicazione Via A (swap, snapshot, recovery).
// Esecuzione operativa non autorizzata. L'importazione è consentita per analisi e futura
// rivalutazione. Non usare questi moduli per riattivare autonomamente la strategia.
// Strategia attualmente preferita: copia indipendente del progetto, senza sostituzioni
// preventive dei contenuti esistenti.
// Documentazione: AI_CONTEXT/08_HOSTING_NAMECHEAP_STELLAR_AUDIT.md

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { swapRelease } from '../build-server.mjs';
import { assertSameTree, treeManifest, writeTree } from './helpers.mjs';

export function runPublishTests(base) {
  const liveOk = join(base, 'live-ok');
  const stagingOk = join(base, 'staging-ok');
  const previousOk = join(base, 'previous-ok');
  writeTree(liveOk, 'old', 2);
  writeTree(stagingOk, 'new', 2);
  mkdirSync(join(liveOk, 'node_modules'), { recursive: true });
  writeFileSync(join(liveOk, 'node_modules', 'keep.txt'), 'yes');
  writeFileSync(join(liveOk, '.env'), 'SECRET=1\n');
  const keptEnv = treeManifest(liveOk);
  swapRelease({
    live: liveOk,
    staging: stagingOk,
    previous: previousOk,
    names: ['app.js', 'server', 'empty.txt'],
    publication: { modules: 'absent' },
    verify(dir) {
      assert.equal(readFileSync(join(dir, 'app.js'), 'utf8'), 'new');
    },
  });
  const swapped = treeManifest(stagingOk);
  swapped['node_modules/keep.txt'] = keptEnv['node_modules/keep.txt'];
  swapped['.env'] = keptEnv['.env'];
  assertSameTree(liveOk, swapped, 'scambio');
  assert.equal(existsSync(previousOk), false);
  assert.equal(existsSync(join(liveOk, '.publish-committed')), false);

  const liveNo = join(base, 'live-no');
  const stagingNo = join(base, 'staging-no');
  const previousNo = join(base, 'previous-no');
  writeTree(liveNo, 'old', 2);
  writeTree(stagingNo, 'new', 2);
  mkdirSync(join(liveNo, 'node_modules'), { recursive: true });
  writeFileSync(join(liveNo, 'node_modules', 'keep.txt'), 'yes');
  writeFileSync(join(liveNo, '.env'), 'SECRET=1\n');
  const beforeRollback = treeManifest(liveNo);
  assert.throws(
    () =>
      swapRelease({
        live: liveNo,
        staging: stagingNo,
        previous: previousNo,
        names: ['app.js', 'server', 'empty.txt'],
        publication: { modules: 'absent' },
        verify() {
          throw new Error('verifica rifiutata');
        },
      }),
    /verifica rifiutata/,
  );
  assertSameTree(liveNo, beforeRollback, 'rollback');
  assert.equal(existsSync(previousNo), false);

  const liveBlocked = join(base, 'live-blocked');
  const previousBlocked = join(base, 'previous-blocked');
  writeTree(liveBlocked, 'old', 1);
  const blockedTree = treeManifest(liveBlocked);
  mkdirSync(previousBlocked, { recursive: true });
  assert.throws(
    () =>
      swapRelease({
        live: liveBlocked,
        staging: stagingOk,
        previous: previousBlocked,
        names: ['app.js'],
        publication: { modules: 'absent' },
        verify() {},
      }),
    /non è stata sostituita/,
  );
  assertSameTree(liveBlocked, blockedTree, 'previous esistente');

  const liveInside = join(base, 'live-inside');
  writeTree(liveInside, 'old', 1);
  const insideTree = treeManifest(liveInside);
  assert.throws(() =>
    swapRelease({
      live: liveInside,
      staging: join(liveInside, 'nested'),
      previous: join(base, 'previous-inside'),
      names: ['app.js'],
      publication: { modules: 'absent' },
      verify() {},
    }),
  );
  assertSameTree(liveInside, insideTree, 'staging interno');
}
