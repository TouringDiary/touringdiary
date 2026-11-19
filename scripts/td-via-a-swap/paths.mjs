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
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import {
  assertReleaseUsable,
  createSnapshot,
  decideRuntimeModules,
  pathInside,
  recoverInterruptedPublish,
  swapRelease,
} from '../build-server.mjs';
import {
  assertSameTree,
  ownedCommit,
  ownedReplacing,
  root,
  treeManifest,
  writeTree,
  writeUsable,
} from './helpers.mjs';

export function runPathTests(base) {
  for (const bad of [
    '../x',
    'foo/../../x',
    'foo/..',
    'foo\\..\\x',
    'C:/abs',
    'a//b',
    'node_modules/pkg',
  ]) {
    assert.throws(() => pathInside(root, bad), undefined, bad);
  }
  assert.equal(pathInside(root, 'server/createApp.ts'), resolve(root, 'server/createApp.ts'));

  const modules = join(base, 'modules');
  assert.equal(decideRuntimeModules(join(base, 'missing'), { express: '1.0.0' }), 'absent');
  mkdirSync(join(modules, 'express'), { recursive: true });
  writeFileSync(join(modules, 'express', 'package.json'), JSON.stringify({ version: '5.2.1' }));
  assert.equal(decideRuntimeModules(modules, { express: '5.2.1' }), 'reuse');
  assert.equal(decideRuntimeModules(modules, { express: '9.9.9' }), 'reinstall');
  assert.throws(() => decideRuntimeModules(modules, ['5.2.1']));
  assert.throws(() => decideRuntimeModules(modules, { express: '' }));
  assert.throws(() => decideRuntimeModules(modules, { '../express': '5.2.1' }));
  const linkedModules = join(base, 'modules-root-link');
  symlinkSync(modules, linkedModules, 'junction');
  assert.equal(decideRuntimeModules(linkedModules, { express: '5.2.1' }), 'reinstall');
  assert.equal(
    readFileSync(join(modules, 'express', 'package.json'), 'utf8').includes('5.2.1'),
    true,
  );
  const wrappedModules = join(base, 'modules-wrapped');
  const realExpress = join(base, 'express-real');
  mkdirSync(realExpress, { recursive: true });
  writeFileSync(join(realExpress, 'package.json'), JSON.stringify({ version: '5.2.1' }));
  mkdirSync(wrappedModules);
  symlinkSync(realExpress, join(wrappedModules, 'express'), 'junction');
  assert.equal(decideRuntimeModules(wrappedModules, { express: '5.2.1' }), 'reinstall');
  assert.equal(readFileSync(join(realExpress, 'package.json'), 'utf8').includes('5.2.1'), true);
  const jsonLinkModules = join(base, 'modules-json-link');
  const jsonTarget = join(base, 'pkg-json-target');
  mkdirSync(join(jsonLinkModules, 'express'), { recursive: true });
  mkdirSync(jsonTarget);
  writeFileSync(join(jsonTarget, 'keep.txt'), 'keep');
  symlinkSync(jsonTarget, join(jsonLinkModules, 'express', 'package.json'), 'junction');
  assert.equal(decideRuntimeModules(jsonLinkModules, { express: '5.2.1' }), 'reinstall');
  assert.equal(readFileSync(join(jsonTarget, 'keep.txt'), 'utf8'), 'keep');

  const manifestDir = join(base, 'manifest-type');
  writeUsable(manifestDir, 'type');
  const manifestPath = join(manifestDir, 'package.json');
  const originalManifest = readFileSync(manifestPath, 'utf8');
  const manifest = JSON.parse(originalManifest);
  for (const value of ['module', null, 1, false, { nested: true }]) {
    writeFileSync(manifestPath, JSON.stringify({ ...manifest, type: value }));
    assert.throws(
      () => assertReleaseUsable(manifestDir, { modules: 'absent' }),
      /non deve dichiarare "type"/,
    );
  }
  writeFileSync(manifestPath, originalManifest);
  assertReleaseUsable(manifestDir, { modules: 'absent' });
  assert.throws(() => assertReleaseUsable(manifestDir, { modules: 'reuse' }), /dipendenze assenti/);
  assert.throws(
    () =>
      assertReleaseUsable(manifestDir, {
        modules: 'reinstall',
        dependencies: { express: '0.0.0' },
      }),
    /non coincidono/,
  );
}

export function runLinkTests(base) {
  const anomalyNames = ['app.js', 'server', 'empty.txt'];
  const otherId = 'abcdefabcdefabcdefabcdefabcdefab';
  const refuseTwice = (live, previous, pattern) => {
    const previousTree = treeManifest(previous);
    const liveTree = treeManifest(live);
    assert.throws(() => recoverInterruptedPublish({ live, previous }), pattern);
    assertSameTree(previous, previousTree, 'copia invariata');
    assertSameTree(live, liveTree, 'release invariata');
    assert.throws(() => recoverInterruptedPublish({ live, previous }), pattern);
    assertSameTree(previous, previousTree, 'secondo recupero invariato');
    assertSameTree(live, liveTree, 'release ancora invariata');
  };
  const outsidePrevious = join(base, 'outside-previous');
  const liveLinkedPrevious = join(base, 'live-linked-previous');
  const linkedPrevious = join(base, 'linked-previous');
  mkdirSync(outsidePrevious, { recursive: true });
  writeFileSync(join(outsidePrevious, 'secret.txt'), 'secret\n');
  writeTree(liveLinkedPrevious, 'current', 1);
  symlinkSync(outsidePrevious, linkedPrevious, 'junction');
  writeFileSync(join(liveLinkedPrevious, '.replacing'), ownedReplacing(otherId));
  writeFileSync(join(liveLinkedPrevious, '.publish-committed'), ownedCommit(otherId));
  refuseTwice(liveLinkedPrevious, linkedPrevious, /directory reale|collegamento|conservata/);
  assert.equal(lstatSync(linkedPrevious).isSymbolicLink(), true);
  assert.equal(readFileSync(join(outsidePrevious, 'secret.txt'), 'utf8'), 'secret\n');
  assert.equal(
    readFileSync(join(liveLinkedPrevious, '.replacing'), 'utf8'),
    ownedReplacing(otherId),
  );
  assert.equal(
    readFileSync(join(liveLinkedPrevious, '.publish-committed'), 'utf8'),
    ownedCommit(otherId),
  );

  const outsideServer = join(base, 'outside-server');
  const liveLinkedServer = join(base, 'live-linked-server');
  const previousLinkedServer = join(base, 'previous-linked-server');
  mkdirSync(outsideServer, { recursive: true });
  writeFileSync(join(outsideServer, 'file-0.txt'), 'original-0\n');
  writeFileSync(join(outsideServer, 'secret.txt'), 'secret\n');
  writeTree(liveLinkedServer, 'original', 1);
  const linkedServerSnapshot = createSnapshot(liveLinkedServer, previousLinkedServer, anomalyNames);
  rmSync(join(previousLinkedServer, 'server'), { recursive: true, force: true });
  symlinkSync(outsideServer, join(previousLinkedServer, 'server'), 'junction');
  writeFileSync(join(liveLinkedServer, '.replacing'), ownedReplacing(linkedServerSnapshot.id));
  writeFileSync(join(liveLinkedServer, '.publish-committed'), ownedCommit(linkedServerSnapshot.id));
  refuseTwice(liveLinkedServer, previousLinkedServer, /collegamento|conservata/);
  assert.equal(lstatSync(join(previousLinkedServer, 'server')).isSymbolicLink(), true);
  assert.equal(readFileSync(join(outsideServer, 'file-0.txt'), 'utf8'), 'original-0\n');
  assert.equal(readFileSync(join(outsideServer, 'secret.txt'), 'utf8'), 'secret\n');
  assert.equal(existsSync(join(previousLinkedServer, '.snapshot-complete')), true);
  assert.equal(
    readFileSync(join(liveLinkedServer, '.publish-committed'), 'utf8'),
    ownedCommit(linkedServerSnapshot.id),
  );

  const outsideCleanup = join(base, 'outside-cleanup');
  const liveCleanupLink = join(base, 'live-cleanup-link');
  const stagingCleanupLink = join(base, 'staging-cleanup-link');
  const previousCleanupLink = join(base, 'previous-cleanup-link');
  mkdirSync(outsideCleanup, { recursive: true });
  writeFileSync(join(outsideCleanup, 'file-0.txt'), 'old-0\n');
  writeFileSync(join(outsideCleanup, 'secret.txt'), 'secret\n');
  writeTree(liveCleanupLink, 'old', 1);
  writeTree(stagingCleanupLink, 'new', 1);
  let cleanupCalls = 0;
  assert.throws(
    () =>
      swapRelease({
        live: liveCleanupLink,
        staging: stagingCleanupLink,
        previous: previousCleanupLink,
        names: anomalyNames,
        publication: { modules: 'absent' },
        verify() {
          cleanupCalls += 1;
          if (cleanupCalls !== 2) return;
          rmSync(join(previousCleanupLink, 'server'), { recursive: true, force: true });
          symlinkSync(outsideCleanup, join(previousCleanupLink, 'server'), 'junction');
        },
      }),
    /collegamento|conservata/,
  );
  assert.equal(readFileSync(join(liveCleanupLink, 'app.js'), 'utf8'), 'new');
  assert.equal(lstatSync(join(previousCleanupLink, 'server')).isSymbolicLink(), true);
  assert.equal(readFileSync(join(outsideCleanup, 'file-0.txt'), 'utf8'), 'old-0\n');
  assert.equal(readFileSync(join(outsideCleanup, 'secret.txt'), 'utf8'), 'secret\n');
  assert.equal(existsSync(join(previousCleanupLink, '.snapshot-complete')), true);
  assert.equal(existsSync(join(liveCleanupLink, '.replacing')), true);
  assert.equal(existsSync(join(liveCleanupLink, '.publish-committed')), true);
  refuseTwice(liveCleanupLink, previousCleanupLink, /collegamento|conservata/);
  assert.equal(readFileSync(join(outsideCleanup, 'secret.txt'), 'utf8'), 'secret\n');
}

export function runNameTests(base, outsideKeep) {
  const liveNames = join(base, 'live-names');
  const stagingNames = join(base, 'staging-names');
  writeTree(liveNames, 'old', 1);
  writeTree(stagingNames, 'new', 1);
  const namesTree = treeManifest(liveNames);
  for (const name of ['../outside-keep.txt', '..', 'constructor', 'prototype', 'Node_Modules']) {
    assert.throws(
      () => createSnapshot(liveNames, join(base, 'previous-names'), [name]),
      /non ammesso/,
      name,
    );
    assert.throws(
      () =>
        swapRelease({
          live: liveNames,
          staging: stagingNames,
          previous: join(base, 'previous-names'),
          names: [name],
          publication: { modules: 'absent' },
          verify() {},
        }),
      /non ammesso/,
      name,
    );
  }
  assert.throws(
    () => createSnapshot(liveNames, join(base, 'previous-names'), ['app.js', 'app.js']),
    /duplicato/,
  );
  assert.throws(
    () => createSnapshot(liveNames, join(base, 'previous-names'), ['app.js', 'App.js']),
    /duplicato/,
  );
  assert.equal(existsSync(join(base, 'previous-names')), false);
  assert.equal(readFileSync(outsideKeep, 'utf8'), 'keep');
  assertSameTree(liveNames, namesTree, 'nomi rifiutati');

  const liveSame = join(base, 'live-same');
  writeTree(liveSame, 'old', 1);
  const sameTree = treeManifest(liveSame);
  const sameDir = join(base, 'same-dir');
  mkdirSync(sameDir);
  assert.throws(
    () =>
      swapRelease({
        live: liveSame,
        staging: sameDir,
        previous: sameDir,
        names: ['app.js'],
        publication: { modules: 'absent' },
        verify() {},
      }),
    /non sono disgiunti/,
  );
  const outer = join(base, 'outer-staging');
  mkdirSync(outer);
  assert.throws(
    () =>
      swapRelease({
        live: liveSame,
        staging: outer,
        previous: join(outer, 'previous'),
        names: ['app.js'],
        publication: { modules: 'absent' },
        verify() {},
      }),
    /non sono disgiunti/,
  );
  const outerPrevious = join(base, 'outer-previous');
  mkdirSync(outerPrevious);
  assert.throws(
    () =>
      swapRelease({
        live: liveSame,
        staging: join(outerPrevious, 'staging'),
        previous: outerPrevious,
        names: ['app.js'],
        publication: { modules: 'absent' },
        verify() {},
      }),
    /non sono disgiunti/,
  );
  assertSameTree(liveSame, sameTree, 'percorsi annidati');

  const liveAlias = join(base, 'live-alias');
  writeTree(liveAlias, 'old', 1);
  const aliasTree = treeManifest(liveAlias);
  symlinkSync(liveAlias, join(base, 'staging-alias'), 'junction');
  assert.throws(
    () =>
      swapRelease({
        live: liveAlias,
        staging: join(base, 'staging-alias'),
        previous: join(base, 'previous-alias'),
        names: ['app.js'],
        publication: { modules: 'absent' },
        verify() {},
      }),
    /non sono disgiunti|Collegamento non ammesso/,
  );
  const outsideStaging = join(base, 'outside-staging');
  mkdirSync(outsideStaging);
  writeFileSync(join(outsideStaging, 'app.js'), 'foreign');
  symlinkSync(outsideStaging, join(base, 'staging-link'), 'junction');
  assert.throws(
    () =>
      swapRelease({
        live: liveAlias,
        staging: join(base, 'staging-link'),
        previous: join(base, 'previous-link-staging'),
        names: ['app.js'],
        publication: { modules: 'absent' },
        verify() {},
      }),
    /Collegamento non ammesso/,
  );
  assert.equal(readFileSync(join(outsideStaging, 'app.js'), 'utf8'), 'foreign');
  assert.equal(existsSync(join(base, 'previous-link-staging')), false);
  const linkedLive = join(base, 'live-linked-artifact');
  writeTree(linkedLive, 'old', 1);
  const outsideArtifact = join(base, 'outside-artifact');
  mkdirSync(outsideArtifact);
  writeFileSync(join(outsideArtifact, 'keep.txt'), 'keep');
  symlinkSync(outsideArtifact, join(linkedLive, 'linked'), 'junction');
  assert.throws(
    () => createSnapshot(linkedLive, join(base, 'previous-linked-artifact'), ['app.js', 'linked']),
    /Collegamento non ammesso/,
  );
  assert.equal(readFileSync(join(outsideArtifact, 'keep.txt'), 'utf8'), 'keep');
  assert.equal(existsSync(join(base, 'previous-linked-artifact')), false);
  assertSameTree(liveAlias, aliasTree, 'staging collegato');
  assert.equal(readFileSync(outsideKeep, 'utf8'), 'keep');
}

export function runIntermediatePathTests(base) {
  const outside = join(base, 'outside-intermediate');
  mkdirSync(outside);
  writeFileSync(join(outside, 'secret.txt'), 'secret\n');
  const gate = join(base, 'intermediate-gate');
  symlinkSync(outside, gate, 'junction');
  const live = join(base, 'live-intermediate-publish');
  const staging = join(base, 'staging-intermediate-publish');
  writeTree(live, 'old', 1);
  writeTree(staging, 'new', 1);
  const liveBefore = treeManifest(live);
  assert.throws(
    () =>
      swapRelease({
        live,
        staging,
        previous: join(gate, 'previous'),
        names: ['app.js', 'server', 'empty.txt'],
        publication: { modules: 'absent' },
        verify() {},
      }),
    /intermedio|collegamento|attraversato/,
  );
  assert.equal(lstatSync(gate).isSymbolicLink(), true);
  assert.equal(readFileSync(join(outside, 'secret.txt'), 'utf8'), 'secret\n');
  assert.equal(existsSync(join(outside, 'previous')), false);
  assert.equal(existsSync(join(live, '.replacing')), false);
  assert.equal(existsSync(join(live, '.publish-committed')), false);
  assertSameTree(live, liveBefore, 'pubblicazione attraverso un componente intermedio');

  const outsideRecover = join(base, 'outside-recover-mid');
  const holder = join(outsideRecover, 'holder');
  mkdirSync(holder, { recursive: true });
  writeFileSync(join(outsideRecover, 'secret.txt'), 'secret\n');
  const liveRecover = join(base, 'live-intermediate-recover');
  writeTree(liveRecover, 'current', 1);
  const created = createSnapshot(liveRecover, join(holder, 'previous'), [
    'app.js',
    'server',
    'empty.txt',
  ]);
  writeFileSync(join(liveRecover, '.replacing'), ownedReplacing(created.id));
  writeFileSync(join(liveRecover, '.publish-committed'), ownedCommit(created.id));
  const gateRecover = join(base, 'gate-recover');
  symlinkSync(holder, gateRecover, 'junction');
  const through = join(gateRecover, 'previous');
  assert.equal(lstatSync(gateRecover).isSymbolicLink(), true);
  assert.equal(lstatSync(through).isDirectory(), true);
  assert.equal(lstatSync(through).isSymbolicLink(), false);
  const marker = readFileSync(join(holder, 'previous', '.snapshot-complete'), 'utf8');
  assert.throws(
    () => recoverInterruptedPublish({ live: liveRecover, previous: through }),
    /intermedio|collegamento|attraversato/,
  );
  assert.equal(readFileSync(join(outsideRecover, 'secret.txt'), 'utf8'), 'secret\n');
  assert.equal(readFileSync(join(holder, 'previous', '.snapshot-complete'), 'utf8'), marker);
  assert.equal(
    readFileSync(join(liveRecover, '.publish-committed'), 'utf8'),
    ownedCommit(created.id),
  );
  assert.throws(
    () => recoverInterruptedPublish({ live: liveRecover, previous: through }),
    /intermedio|collegamento|attraversato/,
  );
  assert.equal(readFileSync(join(holder, 'previous', '.snapshot-complete'), 'utf8'), marker);
  assert.equal(readFileSync(join(outsideRecover, 'secret.txt'), 'utf8'), 'secret\n');
  assert.equal(readFileSync(join(liveRecover, '.replacing'), 'utf8'), ownedReplacing(created.id));

  const outsideMid = join(base, 'outside-mid-clean');
  mkdirSync(outsideMid);
  writeFileSync(join(outsideMid, 'secret.txt'), 'secret\n');
  writeFileSync(join(outsideMid, 'leaf.txt'), 'external\n');
  const liveClean = join(base, 'live-mid-clean');
  const stagingClean = join(base, 'staging-mid-clean');
  const previousClean = join(base, 'previous-mid-clean');
  mkdirSync(join(liveClean, 'tree', 'mid'), { recursive: true });
  writeFileSync(join(liveClean, 'app.js'), 'old');
  writeFileSync(join(liveClean, 'tree', 'mid', 'leaf.txt'), 'old\n');
  mkdirSync(join(stagingClean, 'tree', 'mid'), { recursive: true });
  writeFileSync(join(stagingClean, 'app.js'), 'new');
  writeFileSync(join(stagingClean, 'tree', 'mid', 'leaf.txt'), 'new\n');
  let calls = 0;
  assert.throws(
    () =>
      swapRelease({
        live: liveClean,
        staging: stagingClean,
        previous: previousClean,
        names: ['app.js', 'tree'],
        publication: { modules: 'absent' },
        verify() {
          calls += 1;
          if (calls !== 2) return;
          rmSync(join(previousClean, 'tree', 'mid'), { recursive: true, force: true });
          symlinkSync(outsideMid, join(previousClean, 'tree', 'mid'), 'junction');
        },
      }),
    /collegamento|conservata/,
  );
  assert.equal(lstatSync(join(previousClean, 'tree', 'mid')).isSymbolicLink(), true);
  assert.equal(readFileSync(join(outsideMid, 'secret.txt'), 'utf8'), 'secret\n');
  assert.equal(readFileSync(join(outsideMid, 'leaf.txt'), 'utf8'), 'external\n');
  assert.equal(existsSync(join(previousClean, '.snapshot-complete')), true);
  assert.equal(existsSync(join(liveClean, '.publish-committed')), true);
  const cleanPrevious = treeManifest(previousClean);
  const cleanLive = treeManifest(liveClean);
  assert.throws(
    () => recoverInterruptedPublish({ live: liveClean, previous: previousClean }),
    /collegamento|conservata/,
  );
  assertSameTree(previousClean, cleanPrevious, 'pulizia con componente intermedio');
  assertSameTree(liveClean, cleanLive, 'marcatori con componente intermedio');
  assert.equal(readFileSync(join(outsideMid, 'secret.txt'), 'utf8'), 'secret\n');
  assert.equal(readFileSync(join(outsideMid, 'leaf.txt'), 'utf8'), 'external\n');

  const names = ['app.js', 'server', 'empty.txt'];
  const liveGap = join(base, 'live-ancestor-gap');
  writeTree(liveGap, 'old', 1);
  assert.throws(
    () => createSnapshot(liveGap, join(base, 'missing-parent', 'previous'), names),
    /Copia precedente non creata/,
  );
  assert.equal(existsSync(join(base, 'missing-parent')), false);
  assert.equal(readFileSync(join(liveGap, 'app.js'), 'utf8'), 'old');

  writeFileSync(join(base, 'ancestor-file'), 'keep');
  const liveFile = join(base, 'live-ancestor-file');
  writeTree(liveFile, 'old', 1);
  assert.throws(
    () => createSnapshot(liveFile, join(base, 'ancestor-file', 'missing', 'previous'), names),
    /non è una directory reale/,
  );
  assert.equal(readFileSync(join(base, 'ancestor-file'), 'utf8'), 'keep');
  assert.equal(existsSync(join(base, 'ancestor-file', 'missing')), false);

  const outsideGap = join(base, 'outside-ancestor-gap');
  mkdirSync(outsideGap);
  writeFileSync(join(outsideGap, 'secret.txt'), 'secret\n');
  const gateGap = join(base, 'ancestor-gap-gate');
  symlinkSync(outsideGap, gateGap, 'junction');
  const liveThrough = join(base, 'live-ancestor-through');
  const stagingThrough = join(base, 'staging-ancestor-through');
  writeTree(liveThrough, 'old', 1);
  writeTree(stagingThrough, 'new', 1);
  const beforeThrough = treeManifest(liveThrough);
  assert.throws(
    () =>
      swapRelease({
        live: liveThrough,
        staging: stagingThrough,
        previous: join(gateGap, 'missing', 'previous'),
        names,
        publication: { modules: 'absent' },
        verify() {},
      }),
    /collegamento/,
  );
  assert.equal(readFileSync(join(outsideGap, 'secret.txt'), 'utf8'), 'secret\n');
  assert.equal(existsSync(join(outsideGap, 'missing')), false);
  assert.equal(existsSync(join(outsideGap, 'previous')), false);
  assert.equal(lstatSync(gateGap).isSymbolicLink(), true);
  assertSameTree(liveThrough, beforeThrough, 'antenato collegamento');

  const liveInvalid = join(base, 'live-ancestor-invalid');
  writeTree(liveInvalid, 'old', 1);
  assert.throws(
    () =>
      createSnapshot(liveInvalid, join(base, `bad${String.fromCharCode(0)}mid`, 'previous'), names),
    /non verificabile/,
  );
  assert.equal(readFileSync(join(liveInvalid, 'app.js'), 'utf8'), 'old');
}
