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
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { createSnapshot, recoverInterruptedPublish, swapRelease } from '../build-server.mjs';
import { assertSameTree, ownedReplacing, treeManifest } from './helpers.mjs';

function snapshotText(previous) {
  return readFileSync(join(previous, '.snapshot-complete'), 'utf8');
}

function refuseTwice(live, previous) {
  const previousTree = treeManifest(previous);
  const liveTree = treeManifest(live);
  const marker = snapshotText(previous);
  assert.throws(
    () => recoverInterruptedPublish({ live, previous }),
    /estranea|conservata|cambiata/,
  );
  assert.equal(snapshotText(previous), marker);
  assertSameTree(previous, previousTree, 'copia invariata');
  assertSameTree(live, liveTree, 'release invariata');
  assert.throws(
    () => recoverInterruptedPublish({ live, previous }),
    /estranea|conservata|cambiata/,
  );
  assert.equal(snapshotText(previous), marker);
  assertSameTree(previous, previousTree, 'secondo recupero invariato');
  assertSameTree(live, liveTree, 'release ancora invariata');
}

export function runDirectoryTests(base) {
  const names = ['app.js', 'tree'];
  const live = join(base, 'live-owned-empty');
  const previous = join(base, 'previous-owned-empty');
  const staging = join(base, 'staging-owned-empty');
  mkdirSync(join(live, 'tree', 'vacant'), { recursive: true });
  writeFileSync(join(live, 'app.js'), 'old');
  writeFileSync(join(live, 'tree', 'note.txt'), 'note\n');
  mkdirSync(join(staging, 'tree', 'vacant'), { recursive: true });
  writeFileSync(join(staging, 'app.js'), 'new');
  writeFileSync(join(staging, 'tree', 'note.txt'), 'next\n');
  const created = createSnapshot(live, previous, names);
  assert.equal(lstatSync(join(previous, 'tree', 'vacant')).isDirectory(), true);
  const recorded = JSON.parse(snapshotText(previous));
  assert.deepEqual(recorded.directories, ['tree', 'tree/vacant']);
  assert.equal(recorded.id, created.id);

  rmSync(join(live, 'tree'), { recursive: true, force: true });
  writeFileSync(join(live, 'app.js'), 'changed');
  writeFileSync(join(live, '.replacing'), ownedReplacing(created.id));
  recoverInterruptedPublish({ live, previous });
  assert.equal(lstatSync(join(live, 'tree', 'vacant')).isDirectory(), true);
  assert.equal(readFileSync(join(live, 'tree', 'note.txt'), 'utf8'), 'note\n');
  assert.equal(readFileSync(join(live, 'app.js'), 'utf8'), 'old');
  assert.equal(existsSync(previous), false);
  assert.equal(existsSync(join(live, '.replacing')), false);

  swapRelease({
    live,
    staging,
    previous: join(base, 'previous-owned-empty-swap'),
    names,
    publication: { modules: 'absent' },
    verify() {},
  });
  assert.equal(lstatSync(join(live, 'tree', 'vacant')).isDirectory(), true);
  assert.equal(readFileSync(join(live, 'tree', 'note.txt'), 'utf8'), 'next\n');
  assert.equal(existsSync(join(base, 'previous-owned-empty-swap')), false);

  const liveAlien = join(base, 'live-alien-empty');
  const previousAlien = join(base, 'previous-alien-empty');
  mkdirSync(join(liveAlien, 'tree', 'vacant'), { recursive: true });
  writeFileSync(join(liveAlien, 'app.js'), 'old');
  writeFileSync(join(liveAlien, 'tree', 'note.txt'), 'note\n');
  createSnapshot(liveAlien, previousAlien, names);
  mkdirSync(join(previousAlien, 'alien'));
  assert.equal(lstatSync(join(previousAlien, 'alien')).isDirectory(), true);
  refuseTwice(liveAlien, previousAlien);
  assert.equal(lstatSync(join(previousAlien, 'alien')).isDirectory(), true);
  assert.equal(lstatSync(join(previousAlien, 'tree', 'vacant')).isDirectory(), true);

  const liveInterrupt = join(base, 'live-cleanup-interrupt');
  const stagingInterrupt = join(base, 'staging-cleanup-interrupt');
  const previousInterrupt = join(base, 'previous-cleanup-interrupt');
  mkdirSync(join(liveInterrupt, 'tree', 'vacant'), { recursive: true });
  writeFileSync(join(liveInterrupt, 'app.js'), 'old');
  writeFileSync(join(liveInterrupt, 'tree', 'note.txt'), 'note\n');
  mkdirSync(join(stagingInterrupt, 'tree', 'vacant'), { recursive: true });
  writeFileSync(join(stagingInterrupt, 'app.js'), 'new');
  writeFileSync(join(stagingInterrupt, 'tree', 'note.txt'), 'next\n');
  assert.throws(
    () =>
      swapRelease({
        live: liveInterrupt,
        staging: stagingInterrupt,
        previous: previousInterrupt,
        names,
        publication: { modules: 'absent' },
        verify() {},
        duringCleanup() {
          writeFileSync(join(previousInterrupt, 'stranger.txt'), 'stranger\n');
        },
      }),
    /cambiata|conservata/,
  );
  const interrupted = snapshotText(previousInterrupt);
  const interruptedParsed = JSON.parse(interrupted);
  assert.deepEqual(interruptedParsed.directories, ['tree', 'tree/vacant']);
  assert.equal(readFileSync(join(previousInterrupt, 'stranger.txt'), 'utf8'), 'stranger\n');
  assert.equal(lstatSync(join(previousInterrupt, 'tree', 'vacant')).isDirectory(), true);
  assert.equal(existsSync(join(liveInterrupt, '.publish-committed')), true);
  assert.equal(existsSync(join(liveInterrupt, '.replacing')), true);
  assert.equal(readFileSync(join(liveInterrupt, 'app.js'), 'utf8'), 'new');
  refuseTwice(liveInterrupt, previousInterrupt);
  assert.equal(snapshotText(previousInterrupt), interrupted);
  assert.equal(readFileSync(join(previousInterrupt, 'stranger.txt'), 'utf8'), 'stranger\n');
  assert.equal(lstatSync(join(previousInterrupt, 'tree', 'vacant')).isDirectory(), true);
  runReplaceDirectoryTests(base);
}

function publish(base, label, prepare) {
  const live = join(base, `live-${label}`);
  const staging = join(base, `staging-${label}`);
  const previous = join(base, `previous-${label}`);
  const outside = join(base, `outside-${label}`);
  mkdirSync(outside);
  writeFileSync(join(outside, 'secret.txt'), 'secret\n');
  prepare(live, staging, outside);
  return { live, staging, previous, outside };
}

function swapTree(paths, names = ['app.js', 'tree']) {
  swapRelease({
    live: paths.live,
    staging: paths.staging,
    previous: paths.previous,
    names,
    publication: { modules: 'absent' },
    verify() {},
  });
}

export function runReplaceDirectoryTests(base) {
  const same = publish(base, 'replace-same', (live, staging, outside) => {
    for (const dir of [live, staging]) {
      mkdirSync(join(dir, 'tree', 'keep'), { recursive: true });
      writeFileSync(join(dir, 'app.js'), 'same');
      writeFileSync(join(dir, 'tree', 'note.txt'), 'note\n');
      writeFileSync(join(dir, 'tree', 'keep', 'inner.txt'), 'inner\n');
    }
    writeFileSync(join(live, 'kept.txt'), 'kept\n');
    symlinkSync(outside, join(live, 'gate'), 'junction');
  });
  swapTree(same);
  assert.equal(readFileSync(join(same.live, 'tree', 'note.txt'), 'utf8'), 'note\n');
  assert.equal(readFileSync(join(same.live, 'tree', 'keep', 'inner.txt'), 'utf8'), 'inner\n');
  assert.equal(lstatSync(join(same.live, 'tree', 'keep')).isDirectory(), true);
  assert.equal(readFileSync(join(same.live, 'kept.txt'), 'utf8'), 'kept\n');
  assert.equal(lstatSync(join(same.live, 'gate')).isSymbolicLink(), true);
  assert.equal(readFileSync(join(same.outside, 'secret.txt'), 'utf8'), 'secret\n');
  assert.deepEqual(readdirSync(same.outside), ['secret.txt']);
  assert.equal(existsSync(same.previous), false);

  const obsolete = publish(base, 'replace-obsolete', (live, staging) => {
    mkdirSync(join(live, 'tree', 'gone'), { recursive: true });
    mkdirSync(join(live, 'tree', 'vacant'), { recursive: true });
    writeFileSync(join(live, 'app.js'), 'old');
    writeFileSync(join(live, 'tree', 'keep.txt'), 'old\n');
    writeFileSync(join(live, 'tree', 'old.txt'), 'stale\n');
    writeFileSync(join(live, 'tree', 'gone', 'stale.txt'), 'stale\n');
    mkdirSync(join(staging, 'tree'), { recursive: true });
    writeFileSync(join(staging, 'app.js'), 'new');
    writeFileSync(join(staging, 'tree', 'keep.txt'), 'next\n');
  });
  swapTree(obsolete);
  assert.equal(readFileSync(join(obsolete.live, 'tree', 'keep.txt'), 'utf8'), 'next\n');
  assert.equal(existsSync(join(obsolete.live, 'tree', 'old.txt')), false);
  assert.equal(existsSync(join(obsolete.live, 'tree', 'gone')), false);
  assert.equal(existsSync(join(obsolete.live, 'tree', 'vacant')), false);
  assert.equal(readFileSync(join(obsolete.outside, 'secret.txt'), 'utf8'), 'secret\n');
  assert.equal(existsSync(obsolete.previous), false);

  const fileToDir = publish(base, 'replace-file-dir', (live, staging) => {
    mkdirSync(live);
    writeFileSync(join(live, 'app.js'), 'old');
    writeFileSync(join(live, 'tree'), 'file-body');
    mkdirSync(join(staging, 'tree'), { recursive: true });
    writeFileSync(join(staging, 'app.js'), 'new');
    writeFileSync(join(staging, 'tree', 'note.txt'), 'note\n');
  });
  swapTree(fileToDir);
  assert.equal(lstatSync(join(fileToDir.live, 'tree')).isDirectory(), true);
  assert.equal(readFileSync(join(fileToDir.live, 'tree', 'note.txt'), 'utf8'), 'note\n');
  assert.equal(readFileSync(join(fileToDir.outside, 'secret.txt'), 'utf8'), 'secret\n');

  const dirToFile = publish(base, 'replace-dir-file', (live, staging) => {
    mkdirSync(join(live, 'tree'), { recursive: true });
    writeFileSync(join(live, 'app.js'), 'old');
    writeFileSync(join(live, 'tree', 'note.txt'), 'note\n');
    mkdirSync(staging);
    writeFileSync(join(staging, 'app.js'), 'new');
    writeFileSync(join(staging, 'tree'), 'file-body');
  });
  swapTree(dirToFile);
  assert.equal(lstatSync(join(dirToFile.live, 'tree')).isFile(), true);
  assert.equal(readFileSync(join(dirToFile.live, 'tree'), 'utf8'), 'file-body');
  assert.equal(existsSync(join(dirToFile.live, 'tree', 'note.txt')), false);
  assert.equal(readFileSync(join(dirToFile.outside, 'secret.txt'), 'utf8'), 'secret\n');

  const nested = publish(base, 'replace-nested', (live, staging) => {
    mkdirSync(join(live, 'tree', 'b'), { recursive: true });
    writeFileSync(join(live, 'app.js'), 'old');
    writeFileSync(join(live, 'tree', 'a'), 'file-a');
    writeFileSync(join(live, 'tree', 'b', 'c.txt'), 'old-c\n');
    mkdirSync(join(staging, 'tree', 'a'), { recursive: true });
    writeFileSync(join(staging, 'app.js'), 'new');
    writeFileSync(join(staging, 'tree', 'a', 'leaf.txt'), 'leaf\n');
    writeFileSync(join(staging, 'tree', 'b'), 'file-b');
  });
  swapTree(nested);
  assert.equal(lstatSync(join(nested.live, 'tree', 'a')).isDirectory(), true);
  assert.equal(readFileSync(join(nested.live, 'tree', 'a', 'leaf.txt'), 'utf8'), 'leaf\n');
  assert.equal(lstatSync(join(nested.live, 'tree', 'b')).isFile(), true);
  assert.equal(readFileSync(join(nested.live, 'tree', 'b'), 'utf8'), 'file-b');
  assert.equal(existsSync(join(nested.live, 'tree', 'b', 'c.txt')), false);
  assert.equal(readFileSync(join(nested.outside, 'secret.txt'), 'utf8'), 'secret\n');

  const linked = publish(base, 'replace-link', (live, staging, outside) => {
    mkdirSync(join(live, 'tree'), { recursive: true });
    writeFileSync(join(live, 'app.js'), 'old');
    writeFileSync(join(live, 'tree', 'note.txt'), 'old\n');
    mkdirSync(join(staging, 'tree'), { recursive: true });
    writeFileSync(join(staging, 'app.js'), 'new');
    writeFileSync(join(staging, 'tree', 'note.txt'), 'new\n');
    symlinkSync(outside, join(staging, 'tree', 'linked'), 'junction');
  });
  const linkedBefore = readFileSync(join(linked.live, 'tree', 'note.txt'), 'utf8');
  assert.throws(() => swapTree(linked), /Collegamento non ammesso/);
  assert.equal(readFileSync(join(linked.live, 'tree', 'note.txt'), 'utf8'), linkedBefore);
  assert.equal(readFileSync(join(linked.outside, 'secret.txt'), 'utf8'), 'secret\n');
  assert.deepEqual(readdirSync(linked.outside), ['secret.txt']);
  assert.equal(lstatSync(join(linked.staging, 'tree', 'linked')).isSymbolicLink(), true);
  assert.equal(existsSync(join(linked.live, '.publish-committed')), false);
}
