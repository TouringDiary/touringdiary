// STRATEGIA SOSPESA — modulo di supporto della pubblicazione Via A (swap, snapshot, recovery).
// Esecuzione operativa non autorizzata. L'importazione è consentita per analisi e futura
// rivalutazione. Non usare questi moduli per riattivare autonomamente la strategia.
// Strategia attualmente preferita: copia indipendente del progetto, senza sostituzioni
// preventive dei contenuti esistenti.
// Documentazione: AI_CONTEXT/08_HOSTING_NAMECHEAP_STELLAR_AUDIT.md

import assert from 'node:assert/strict';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { createSnapshot, recoverInterruptedPublish, swapRelease } from '../build-server.mjs';
import { ownedReplacing, snapshotId, treeManifest, writeTree } from './helpers.mjs';

const names = ['app.js', 'server', 'empty.txt', 'node_modules'];
const publication = { modules: 'reinstall', dependencies: { express: '5.2.1' } };

function plantModules(dir, body) {
  mkdirSync(join(dir, 'node_modules', 'pkg', 'vacant'), { recursive: true });
  writeFileSync(join(dir, 'node_modules', 'pkg', 'index.js'), body);
}

function unchanged(live, previous) {
  const liveTree = treeManifest(live);
  const previousTree = treeManifest(previous);
  assert.throws(
    () => recoverInterruptedPublish({ live, previous }),
    /conservata|proprietà|coincide/,
  );
  assert.deepEqual(treeManifest(live), liveTree);
  assert.deepEqual(treeManifest(previous), previousTree);
  assert.throws(
    () => recoverInterruptedPublish({ live, previous }),
    /conservata|proprietà|coincide/,
  );
  assert.deepEqual(treeManifest(live), liveTree);
  assert.deepEqual(treeManifest(previous), previousTree);
}

export function runModuleTests(base) {
  const live = join(base, 'live-modules-ok');
  const staging = join(base, 'staging-modules-ok');
  const previous = join(base, 'previous-modules-ok');
  writeTree(live, 'old', 1);
  writeTree(staging, 'new', 1);
  plantModules(live, 'old\n');
  plantModules(staging, 'new\n');
  swapRelease({
    live,
    staging,
    previous,
    names,
    publication,
    verify() {},
  });
  assert.equal(readFileSync(join(live, 'node_modules', 'pkg', 'index.js'), 'utf8'), 'new\n');
  assert.equal(lstatSync(join(live, 'node_modules', 'pkg', 'vacant')).isDirectory(), true);
  assert.equal(readFileSync(join(live, 'app.js'), 'utf8'), 'new');
  assert.equal(existsSync(join(staging, 'node_modules')), false);
  assert.equal(existsSync(previous), false);
  assert.equal(existsSync(join(live, '.replacing')), false);
  assert.equal(existsSync(join(live, '.publish-committed')), false);
  assert.equal(existsSync(join(live, '.modules-aside')), false);

  const liveRollback = join(base, 'live-modules-rollback');
  const stagingRollback = join(base, 'staging-modules-rollback');
  const previousRollback = join(base, 'previous-modules-rollback');
  writeTree(liveRollback, 'old', 1);
  writeTree(stagingRollback, 'new', 1);
  plantModules(liveRollback, 'old\n');
  plantModules(stagingRollback, 'new\n');
  assert.throws(
    () =>
      swapRelease({
        live: liveRollback,
        staging: stagingRollback,
        previous: previousRollback,
        names,
        publication,
        verify() {
          throw new Error('stop moduli');
        },
      }),
    /stop moduli/,
  );
  assert.equal(
    readFileSync(join(liveRollback, 'node_modules', 'pkg', 'index.js'), 'utf8'),
    'old\n',
  );
  assert.equal(lstatSync(join(liveRollback, 'node_modules', 'pkg', 'vacant')).isDirectory(), true);
  assert.equal(
    readFileSync(join(stagingRollback, 'node_modules', 'pkg', 'index.js'), 'utf8'),
    'new\n',
  );
  assert.equal(readFileSync(join(liveRollback, 'app.js'), 'utf8'), 'old');
  assert.equal(existsSync(previousRollback), false);
  assert.equal(existsSync(join(liveRollback, '.replacing')), false);
  assert.equal(existsSync(join(liveRollback, '.publish-committed')), false);

  const liveForeign = join(base, 'live-modules-foreign');
  const stagingForeign = join(base, 'staging-modules-foreign');
  const previousForeign = join(base, 'previous-modules-foreign');
  writeTree(liveForeign, 'old', 1);
  writeTree(stagingForeign, 'new', 1);
  plantModules(liveForeign, 'old\n');
  plantModules(stagingForeign, 'new\n');
  let foreignCalls = 0;
  assert.throws(
    () =>
      swapRelease({
        live: liveForeign,
        staging: stagingForeign,
        previous: previousForeign,
        names,
        publication,
        verify() {
          foreignCalls += 1;
          if (foreignCalls === 2) {
            writeFileSync(join(previousForeign, 'node_modules', 'stranger.txt'), 'x\n');
          }
        },
      }),
    /conservata|coincide|proprietà/,
  );
  assert.equal(readFileSync(join(previousForeign, 'node_modules', 'stranger.txt'), 'utf8'), 'x\n');
  assert.equal(
    readFileSync(join(previousForeign, 'node_modules', 'pkg', 'index.js'), 'utf8'),
    'old\n',
  );
  assert.equal(existsSync(join(previousForeign, '.modules-aside')), true);
  assert.equal(existsSync(join(previousForeign, '.snapshot-complete')), true);
  assert.equal(existsSync(join(liveForeign, '.publish-committed')), true);
  assert.equal(existsSync(join(liveForeign, '.replacing')), true);
  assert.equal(readFileSync(join(liveForeign, 'node_modules', 'pkg', 'index.js'), 'utf8'), 'new\n');
  unchanged(liveForeign, previousForeign);
  assert.equal(readFileSync(join(previousForeign, 'node_modules', 'stranger.txt'), 'utf8'), 'x\n');
  assert.equal(existsSync(join(liveForeign, '.publish-committed')), true);

  const liveChanged = join(base, 'live-modules-changed');
  const stagingChanged = join(base, 'staging-modules-changed');
  const previousChanged = join(base, 'previous-modules-changed');
  writeTree(liveChanged, 'old', 1);
  writeTree(stagingChanged, 'new', 1);
  plantModules(liveChanged, 'old\n');
  plantModules(stagingChanged, 'new\n');
  assert.throws(
    () =>
      swapRelease({
        live: liveChanged,
        staging: stagingChanged,
        previous: previousChanged,
        names,
        publication,
        verify() {},
        duringCleanup() {
          writeFileSync(join(previousChanged, 'node_modules', 'pkg', 'index.js'), 'changed\n');
        },
      }),
    /conservata|diverso|coincide/,
  );
  assert.equal(
    readFileSync(join(previousChanged, 'node_modules', 'pkg', 'index.js'), 'utf8'),
    'changed\n',
  );
  assert.equal(existsSync(join(previousChanged, '.modules-aside')), true);
  assert.equal(existsSync(join(previousChanged, '.snapshot-complete')), true);
  assert.equal(existsSync(join(liveChanged, '.publish-committed')), true);
  unchanged(liveChanged, previousChanged);

  const liveDir = join(base, 'live-modules-dir');
  const stagingDir = join(base, 'staging-modules-dir');
  const previousDir = join(base, 'previous-modules-dir');
  writeTree(liveDir, 'old', 1);
  writeTree(stagingDir, 'new', 1);
  plantModules(liveDir, 'old\n');
  plantModules(stagingDir, 'new\n');
  assert.throws(
    () =>
      swapRelease({
        live: liveDir,
        staging: stagingDir,
        previous: previousDir,
        names,
        publication,
        verify() {},
        duringCleanup() {
          mkdirSync(join(previousDir, 'node_modules', 'alien'));
        },
      }),
    /conservata|coincidenti|coincide/,
  );
  assert.equal(lstatSync(join(previousDir, 'node_modules', 'alien')).isDirectory(), true);
  assert.equal(existsSync(join(previousDir, '.modules-aside')), true);
  assert.equal(existsSync(join(previousDir, '.snapshot-complete')), true);
  assert.equal(existsSync(join(liveDir, '.replacing')), true);
  unchanged(liveDir, previousDir);
  assert.equal(lstatSync(join(previousDir, 'node_modules', 'alien')).isDirectory(), true);

  const liveUnproven = join(base, 'live-modules-unproven');
  const previousUnproven = join(base, 'previous-modules-unproven');
  writeTree(liveUnproven, 'current', 1);
  plantModules(liveUnproven, 'kept\n');
  createSnapshot(liveUnproven, previousUnproven, ['app.js', 'server', 'empty.txt']);
  const unprovenId = snapshotId(previousUnproven);
  writeFileSync(join(liveUnproven, '.replacing'), ownedReplacing(unprovenId));
  mkdirSync(join(previousUnproven, 'node_modules'), { recursive: true });
  writeFileSync(join(previousUnproven, 'node_modules', 'keep.txt'), 'kept\n');
  assert.throws(
    () => recoverInterruptedPublish({ live: liveUnproven, previous: previousUnproven }),
    /proprietà|conservata/,
  );
  assert.equal(readFileSync(join(previousUnproven, 'node_modules', 'keep.txt'), 'utf8'), 'kept\n');
  assert.equal(existsSync(join(previousUnproven, '.snapshot-complete')), true);
  assert.equal(readFileSync(join(liveUnproven, '.replacing'), 'utf8'), ownedReplacing(unprovenId));
  unchanged(liveUnproven, previousUnproven);

  const outsideMove = join(base, 'outside-modules-move');
  mkdirSync(outsideMove);
  writeFileSync(join(outsideMove, 'secret.txt'), 'secret\n');
  const liveMove = join(base, 'live-modules-move');
  const stagingMove = join(base, 'staging-modules-move');
  const previousMove = join(base, 'previous-modules-move');
  writeTree(liveMove, 'old', 1);
  writeTree(stagingMove, 'new', 1);
  plantModules(liveMove, 'old\n');
  symlinkSync(outsideMove, join(stagingMove, 'node_modules'), 'junction');
  assert.throws(
    () =>
      swapRelease({
        live: liveMove,
        staging: stagingMove,
        previous: previousMove,
        names,
        publication,
        verify() {},
      }),
    /Collegamento non ammesso/,
  );
  assert.equal(readFileSync(join(liveMove, 'node_modules', 'pkg', 'index.js'), 'utf8'), 'old\n');
  assert.equal(lstatSync(join(liveMove, 'node_modules', 'pkg', 'vacant')).isDirectory(), true);
  assert.equal(readFileSync(join(outsideMove, 'secret.txt'), 'utf8'), 'secret\n');
  assert.equal(lstatSync(join(stagingMove, 'node_modules')).isSymbolicLink(), true);
  assert.equal(existsSync(previousMove), false);
  assert.equal(existsSync(join(liveMove, '.replacing')), false);

  const outsideLink = join(base, 'outside-modules-link');
  mkdirSync(outsideLink);
  writeFileSync(join(outsideLink, 'secret.txt'), 'secret\n');
  const liveLink = join(base, 'live-modules-link');
  const stagingLink = join(base, 'staging-modules-link');
  const previousLink = join(base, 'previous-modules-link');
  writeTree(liveLink, 'old', 1);
  writeTree(stagingLink, 'new', 1);
  mkdirSync(join(liveLink, 'node_modules'));
  symlinkSync(outsideLink, join(liveLink, 'node_modules', 'linked'), 'junction');
  plantModules(stagingLink, 'new\n');
  assert.throws(
    () =>
      swapRelease({
        live: liveLink,
        staging: stagingLink,
        previous: previousLink,
        names,
        publication,
        verify() {},
      }),
    /Collegamento non ammesso/,
  );
  assert.equal(readFileSync(join(outsideLink, 'secret.txt'), 'utf8'), 'secret\n');
  assert.equal(lstatSync(join(liveLink, 'node_modules', 'linked')).isSymbolicLink(), true);
  assert.equal(existsSync(previousLink), false);

  const liveBoth = join(base, 'live-modules-both');
  const stagingBoth = join(base, 'staging-modules-both');
  const previousBoth = join(base, 'previous-modules-both');
  writeTree(liveBoth, 'old', 1);
  writeTree(stagingBoth, 'new', 1);
  plantModules(liveBoth, 'old\n');
  plantModules(stagingBoth, 'new\n');
  assert.throws(
    () =>
      swapRelease({
        live: liveBoth,
        staging: stagingBoth,
        previous: previousBoth,
        names,
        publication,
        verify() {
          mkdirSync(join(stagingBoth, 'node_modules'));
          writeFileSync(join(stagingBoth, 'node_modules', 'block.txt'), 'block\n');
          throw new Error('stop dopo i due alberi');
        },
      }),
    /già presente|conservata|cancellato/,
  );
  assert.equal(readFileSync(join(liveBoth, 'node_modules', 'pkg', 'index.js'), 'utf8'), 'new\n');
  assert.equal(
    readFileSync(join(previousBoth, 'node_modules', 'pkg', 'index.js'), 'utf8'),
    'old\n',
  );
  assert.equal(existsSync(join(previousBoth, '.modules-aside')), true);
  assert.equal(existsSync(join(previousBoth, '.snapshot-complete')), true);
  assert.equal(existsSync(join(liveBoth, '.replacing')), true);
  assert.equal(readFileSync(join(stagingBoth, 'node_modules', 'block.txt'), 'utf8'), 'block\n');
  unchanged(liveBoth, previousBoth);
  assert.equal(readFileSync(join(liveBoth, 'node_modules', 'pkg', 'index.js'), 'utf8'), 'new\n');
  assert.equal(
    readFileSync(join(previousBoth, 'node_modules', 'pkg', 'index.js'), 'utf8'),
    'old\n',
  );
  assert.equal(existsSync(join(liveBoth, '.replacing')), true);
}
