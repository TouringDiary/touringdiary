// STRATEGIA SOSPESA — modulo di supporto della pubblicazione Via A (swap, snapshot, recovery).
// Esecuzione operativa non autorizzata. L'importazione è consentita per analisi e futura
// rivalutazione. Non usare questi moduli per riattivare autonomamente la strategia.
// Strategia attualmente preferita: copia indipendente del progetto, senza sostituzioni
// preventive dei contenuti esistenti.
// Documentazione: AI_CONTEXT/08_HOSTING_NAMECHEAP_STELLAR_AUDIT.md

import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import {
  createSnapshot,
  recoverInterruptedPublish,
  swapRelease,
  wrapperSource,
} from '../build-server.mjs';
import {
  assertSameTree,
  ownedCommit,
  ownedReplacing,
  root,
  snapshotId,
  treeManifest,
  writeTree,
} from './helpers.mjs';

export function runRecoverTests(base) {
  const livePartial = join(base, 'live-partial');
  const previousPartial = join(base, 'previous-partial');
  writeTree(livePartial, 'original', 2);
  const partialTree = treeManifest(livePartial);
  mkdirSync(previousPartial, { recursive: true });
  writeFileSync(join(previousPartial, 'app.js'), 'partial');
  writeFileSync(join(previousPartial, '.snapshot-complete.writing'), '{"files":{},"absent":[]}\n');
  assert.throws(
    () => recoverInterruptedPublish({ live: livePartial, previous: previousPartial }),
    /Snapshot incompleto/,
  );
  assertSameTree(livePartial, partialTree, 'snapshot incompleto');
  assert.equal(readFileSync(join(previousPartial, 'app.js'), 'utf8'), 'partial');

  const liveSnap = join(base, 'live-snap');
  const previousSnap = join(base, 'previous-snap');
  writeTree(liveSnap, 'original', 2);
  const snapTree = treeManifest(liveSnap);
  createSnapshot(liveSnap, previousSnap, ['app.js', 'server', 'empty.txt']);
  recoverInterruptedPublish({ live: liveSnap, previous: previousSnap });
  assertSameTree(liveSnap, snapTree, 'snapshot completo');
  assert.equal(existsSync(previousSnap), false);

  const liveMid = join(base, 'live-mid');
  const previousMid = join(base, 'previous-mid');
  writeTree(liveMid, 'original', 2);
  const midTree = treeManifest(liveMid);
  createSnapshot(liveMid, previousMid, ['app.js', 'server', 'empty.txt']);
  writeFileSync(join(liveMid, '.replacing'), ownedReplacing(snapshotId(previousMid)));
  writeFileSync(join(liveMid, 'app.js'), 'mixed');
  recoverInterruptedPublish({ live: liveMid, previous: previousMid });
  assertSameTree(liveMid, midTree, 'sostituzione interrotta');
  assert.equal(existsSync(previousMid), false);
  assert.equal(existsSync(join(liveMid, '.replacing')), false);

  const liveChanged = join(base, 'live-changed');
  const previousChanged = join(base, 'previous-changed');
  writeTree(liveChanged, 'original', 2);
  createSnapshot(liveChanged, previousChanged, ['app.js', 'server', 'empty.txt']);
  writeFileSync(join(previousChanged, 'app.js'), 'ORIGINAX');
  const changedLive = treeManifest(liveChanged);
  assert.throws(
    () => recoverInterruptedPublish({ live: liveChanged, previous: previousChanged }),
    /non coincide/,
  );
  assertSameTree(liveChanged, changedLive, 'contenuto diverso');
  assert.equal(existsSync(previousChanged), true);

  const liveExtra = join(base, 'live-extra');
  const previousExtra = join(base, 'previous-extra');
  writeTree(liveExtra, 'original', 2);
  createSnapshot(liveExtra, previousExtra, ['app.js', 'server', 'empty.txt']);
  writeFileSync(join(previousExtra, 'server', 'extra.txt'), 'added\n');
  const extraLive = treeManifest(liveExtra);
  assert.throws(
    () => recoverInterruptedPublish({ live: liveExtra, previous: previousExtra }),
    /non coincide/,
  );
  assertSameTree(liveExtra, extraLive, 'file aggiuntivo');
  assert.equal(existsSync(join(previousExtra, 'server', 'extra.txt')), true);

  const liveMissing = join(base, 'live-missing');
  const previousMissing = join(base, 'previous-missing');
  writeTree(liveMissing, 'original', 2);
  createSnapshot(liveMissing, previousMissing, ['app.js', 'server', 'empty.txt']);
  rmSync(join(previousMissing, 'empty.txt'));
  const missingLive = treeManifest(liveMissing);
  assert.throws(
    () => recoverInterruptedPublish({ live: liveMissing, previous: previousMissing }),
    /non coincide/,
  );
  assertSameTree(liveMissing, missingLive, 'file mancante');
  assert.equal(existsSync(previousMissing), true);

  const liveLegacy = join(base, 'live-legacy');
  const previousLegacy = join(base, 'previous-legacy');
  writeTree(liveLegacy, 'original', 1);
  const legacyTree = treeManifest(liveLegacy);
  mkdirSync(previousLegacy, { recursive: true });
  writeFileSync(
    join(previousLegacy, '.snapshot-complete'),
    `${JSON.stringify({ files: { 'app.js': 8 }, absent: [] })}\n`,
  );
  assert.throws(
    () => recoverInterruptedPublish({ live: liveLegacy, previous: previousLegacy }),
    /Snapshot incompleto/,
  );
  assertSameTree(liveLegacy, legacyTree, 'marcatore per dimensioni');
  assert.equal(existsSync(previousLegacy), true);

  const liveDiverged = join(base, 'live-diverged');
  const previousDiverged = join(base, 'previous-diverged');
  writeTree(liveDiverged, 'original', 2);
  createSnapshot(liveDiverged, previousDiverged, ['app.js', 'server', 'empty.txt']);
  writeFileSync(join(liveDiverged, 'app.js'), 'edited');
  const divergedTree = treeManifest(liveDiverged);
  assert.throws(
    () => recoverInterruptedPublish({ live: liveDiverged, previous: previousDiverged }),
    /non coincide/,
  );
  assertSameTree(liveDiverged, divergedTree, 'release diversa senza sostituzione');
  assert.equal(existsSync(previousDiverged), true);

  const liveConflict = join(base, 'live-conflict');
  const previousConflict = join(base, 'previous-conflict');
  writeTree(liveConflict, 'original', 1);
  createSnapshot(liveConflict, previousConflict, ['app.js', 'server', 'empty.txt']);
  writeFileSync(join(liveConflict, '.replacing'), ownedReplacing(snapshotId(previousConflict)));
  mkdirSync(join(liveConflict, 'node_modules'), { recursive: true });
  mkdirSync(join(previousConflict, 'node_modules'), { recursive: true });
  writeFileSync(join(liveConflict, 'node_modules', 'keep.txt'), 'live');
  writeFileSync(join(previousConflict, 'node_modules', 'keep.txt'), 'previous');
  const conflictTree = treeManifest(liveConflict);
  assert.throws(
    () => recoverInterruptedPublish({ live: liveConflict, previous: previousConflict }),
    /Nessun file è stato cancellato/,
  );
  assertSameTree(liveConflict, conflictTree, 'node_modules doppio');
  assert.equal(existsSync(join(previousConflict, 'node_modules', 'keep.txt')), true);

  const liveBadCommit = join(base, 'live-bad-commit');
  const previousBadCommit = join(base, 'previous-bad-commit');
  writeTree(liveBadCommit, 'original', 1);
  createSnapshot(liveBadCommit, previousBadCommit, ['app.js', 'server', 'empty.txt']);
  writeFileSync(join(liveBadCommit, '.publish-committed'), '{"modules":"nope"}\n');
  writeFileSync(join(liveBadCommit, 'app.js'), 'mixed');
  const badCommitTree = treeManifest(liveBadCommit);
  assert.throws(
    () => recoverInterruptedPublish({ live: liveBadCommit, previous: previousBadCommit }),
    /incompleto o incoerente/,
  );
  assertSameTree(liveBadCommit, badCommitTree, 'commit incoerente');
  assert.equal(existsSync(previousBadCommit), true);

  const releaseNames = ['app.js', 'server.mjs', 'package.json', 'dist'];
  const liveCommit = join(base, 'live-commit');
  const previousCommit = join(base, 'previous-commit');
  mkdirSync(join(liveCommit, 'dist'), { recursive: true });
  writeFileSync(join(liveCommit, 'app.js'), wrapperSource());
  cpSync(resolve(root, 'release', 'server.mjs'), join(liveCommit, 'server.mjs'));
  cpSync(resolve(root, 'release', 'package.json'), join(liveCommit, 'package.json'));
  writeFileSync(join(liveCommit, 'dist', 'index.html'), '<!doctype html><html></html>\n');
  createSnapshot(liveCommit, previousCommit, releaseNames);
  const commitId = snapshotId(previousCommit);
  writeFileSync(join(liveCommit, '.publish-committed'), ownedCommit(commitId));
  writeFileSync(join(liveCommit, '.replacing'), ownedReplacing(commitId));
  const committedTree = treeManifest(liveCommit);
  delete committedTree['.publish-committed'];
  delete committedTree['.replacing'];
  recoverInterruptedPublish({ live: liveCommit, previous: previousCommit });
  assertSameTree(liveCommit, committedTree, 'commit verificato');
  assert.equal(existsSync(previousCommit), false);
  assert.equal(existsSync(join(liveCommit, '.publish-committed')), false);
  assert.equal(existsSync(join(liveCommit, '.replacing')), false);

  const liveCleanup = join(base, 'live-cleanup');
  const previousCleanup = join(base, 'previous-cleanup');
  mkdirSync(join(liveCleanup, 'dist'), { recursive: true });
  writeFileSync(join(liveCleanup, 'app.js'), wrapperSource());
  cpSync(resolve(root, 'release', 'server.mjs'), join(liveCleanup, 'server.mjs'));
  cpSync(resolve(root, 'release', 'package.json'), join(liveCleanup, 'package.json'));
  writeFileSync(join(liveCleanup, 'dist', 'index.html'), '<!doctype html><html></html>\n');
  const cleanupId = 'fedcba9876543210fedcba9876543210';
  writeFileSync(join(liveCleanup, '.publish-committed'), ownedCommit(cleanupId));
  writeFileSync(join(liveCleanup, '.replacing'), ownedReplacing(cleanupId));
  mkdirSync(previousCleanup, { recursive: true });
  writeFileSync(join(previousCleanup, 'app.js'), 'partial');
  writeFileSync(join(previousCleanup, '.snapshot-complete.writing'), '{');
  const cleanupPrevious = treeManifest(previousCleanup);
  const cleanupLive = treeManifest(liveCleanup);
  assert.throws(
    () => recoverInterruptedPublish({ live: liveCleanup, previous: previousCleanup }),
    /conservata/,
  );
  assertSameTree(previousCleanup, cleanupPrevious, 'snapshot incompleto conservato');
  assertSameTree(liveCleanup, cleanupLive, 'marcatori conservati');
  assert.throws(
    () => recoverInterruptedPublish({ live: liveCleanup, previous: previousCleanup }),
    /conservata/,
  );
  assertSameTree(previousCleanup, cleanupPrevious, 'secondo recupero dello snapshot incompleto');
  assert.equal(readFileSync(join(previousCleanup, 'app.js'), 'utf8'), 'partial');
}

export function runSnapshotAnomalyTests(base) {
  const anomalyNames = ['app.js', 'server', 'empty.txt'];
  const plantRecovery = (label, mutate) => {
    const live = join(base, `live-anomaly-${label}`);
    const previous = join(base, `previous-anomaly-${label}`);
    writeTree(live, 'current', 1);
    createSnapshot(live, previous, anomalyNames);
    const id = snapshotId(previous);
    writeFileSync(join(live, '.replacing'), ownedReplacing(id));
    writeFileSync(join(live, '.publish-committed'), ownedCommit(id));
    mutate(previous);
    const beforePrevious = treeManifest(previous);
    const beforeLive = treeManifest(live);
    assert.throws(() => recoverInterruptedPublish({ live, previous }), /conservata/);
    assertSameTree(previous, beforePrevious, `${label} conservato`);
    assertSameTree(live, beforeLive, `${label} marcatori`);
    assert.throws(() => recoverInterruptedPublish({ live, previous }), /conservata/);
    assertSameTree(previous, beforePrevious, `${label} secondo recupero`);
    assertSameTree(live, beforeLive, `${label} marcatori invariati`);
  };
  plantRecovery('extra', (previous) => writeFileSync(join(previous, 'extra.txt'), 'foreign\n'));
  plantRecovery('modified', (previous) => writeFileSync(join(previous, 'app.js'), 'changed\n'));
  plantRecovery('missing', (previous) => rmSync(join(previous, 'empty.txt')));
  const junctionPrevious = join(base, 'previous-anomaly-link');
  const junctionLive = join(base, 'live-anomaly-link');
  const junctionKeep = join(base, 'anomaly-keep');
  writeTree(junctionLive, 'current', 1);
  createSnapshot(junctionLive, junctionPrevious, anomalyNames);
  const junctionId = snapshotId(junctionPrevious);
  writeFileSync(join(junctionLive, '.replacing'), ownedReplacing(junctionId));
  writeFileSync(join(junctionLive, '.publish-committed'), ownedCommit(junctionId));
  mkdirSync(junctionKeep, { recursive: true });
  writeFileSync(join(junctionKeep, 'keep.txt'), 'keep\n');
  symlinkSync(junctionKeep, join(junctionPrevious, 'linked'), 'junction');
  assert.throws(
    () => recoverInterruptedPublish({ live: junctionLive, previous: junctionPrevious }),
    /conservata/,
  );
  assert.equal(readFileSync(join(junctionKeep, 'keep.txt'), 'utf8'), 'keep\n');
  assert.equal(existsSync(join(junctionPrevious, 'linked')), true);

  const plantSwap = (label, mutate) => {
    const live = join(base, `live-swap-${label}`);
    const staging = join(base, `staging-swap-${label}`);
    const previous = join(base, `previous-swap-${label}`);
    writeTree(live, 'old', 1);
    writeTree(staging, 'new', 1);
    let calls = 0;
    assert.throws(
      () =>
        swapRelease({
          live,
          staging,
          previous,
          names: anomalyNames,
          publication: { modules: 'absent' },
          verify() {
            calls += 1;
            if (calls === 2) mutate(previous);
          },
        }),
      /conservata/,
    );
    assert.equal(readFileSync(join(live, 'app.js'), 'utf8'), 'new');
    const keptPrevious = treeManifest(previous);
    const keptLive = treeManifest(live);
    assert.equal(existsSync(join(live, '.replacing')), true);
    assert.equal(existsSync(join(live, '.publish-committed')), true);
    assert.throws(() => recoverInterruptedPublish({ live, previous }), /conservata/);
    assertSameTree(previous, keptPrevious, `${label} swap conservato`);
    assertSameTree(live, keptLive, `${label} swap marcatori`);
    assert.throws(() => recoverInterruptedPublish({ live, previous }), /conservata/);
    assertSameTree(previous, keptPrevious, `${label} swap secondo recupero`);
    assertSameTree(live, keptLive, `${label} swap invariato`);
  };
  plantSwap('extra', (previous) => writeFileSync(join(previous, 'extra.txt'), 'foreign\n'));
  plantSwap('modified', (previous) => writeFileSync(join(previous, 'app.js'), 'changed\n'));
  plantSwap('missing', (previous) => rmSync(join(previous, 'empty.txt')));
}

export function runSnapshotEdgeTests(base) {
  const anomalyNames = ['app.js', 'server', 'empty.txt'];
  const liveRace = join(base, 'live-race');
  const previousRace = join(base, 'previous-race');
  writeTree(liveRace, 'original', 1);
  assert.throws(
    () =>
      createSnapshot(liveRace, previousRace, anomalyNames, () => {
        mkdirSync(previousRace);
        writeFileSync(join(previousRace, 'keep.txt'), 'keep\n');
      }),
    /comparsa|preesistente|non è stato modificato/,
  );
  assert.equal(readFileSync(join(previousRace, 'keep.txt'), 'utf8'), 'keep\n');
  assert.equal(existsSync(join(previousRace, '.snapshot-complete')), false);
  assert.equal(existsSync(join(previousRace, 'app.js')), false);

  const liveProto = join(base, 'live-proto');
  const previousProto = join(base, 'previous-proto');
  writeTree(liveProto, 'original', 1);
  writeFileSync(join(liveProto, '__proto__'), 'x');
  const protoTree = treeManifest(liveProto);
  assert.throws(
    () => createSnapshot(liveProto, previousProto, ['app.js', 'server', 'empty.txt', '__proto__']),
    /non ammesso/,
  );
  assertSameTree(liveProto, protoTree, 'nome riservato');

  const liveReserved = join(base, 'live-reserved');
  const previousReserved = join(base, 'previous-reserved');
  writeTree(liveReserved, 'original', 1);
  const reservedTree = treeManifest(liveReserved);
  mkdirSync(previousReserved, { recursive: true });
  const reservedFiles = Object.create(null);
  Object.defineProperty(reservedFiles, '__proto__', {
    value: { sha256: 'a'.repeat(64), size: 1 },
    enumerable: true,
  });
  writeFileSync(
    join(previousReserved, '.snapshot-complete'),
    `${JSON.stringify({ files: reservedFiles, absent: [] })}\n`,
  );
  assert.throws(
    () => recoverInterruptedPublish({ live: liveReserved, previous: previousReserved }),
    /Snapshot incompleto/,
  );
  assertSameTree(liveReserved, reservedTree, 'chiave riservata');
  assert.equal(existsSync(previousReserved), true);
}
