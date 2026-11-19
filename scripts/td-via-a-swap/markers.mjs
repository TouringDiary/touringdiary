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
import {
  abandonOwnedSnapshot,
  createSnapshot,
  recoverInterruptedPublish,
  swapRelease,
} from '../build-server.mjs';
import {
  assertSameTree,
  ownedCommit,
  ownedReplacing,
  snapshotId,
  treeManifest,
  writeTree,
} from './helpers.mjs';

export function runMarkerOwnershipTests(base) {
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

  const liveEmptyWriting = join(base, 'live-empty-writing');
  const previousEmptyWriting = join(base, 'previous-empty-writing');
  writeTree(liveEmptyWriting, 'original', 1);
  const emptyWritingSnapshot = createSnapshot(liveEmptyWriting, previousEmptyWriting, anomalyNames);
  writeFileSync(
    join(liveEmptyWriting, '.replacing.writing'),
    ownedReplacing(emptyWritingSnapshot.id),
  );
  mkdirSync(join(previousEmptyWriting, 'empty-extra'));
  refuseTwice(liveEmptyWriting, previousEmptyWriting, /estranea|conservata/);
  assert.equal(lstatSync(join(previousEmptyWriting, 'empty-extra')).isDirectory(), true);
  assert.equal(existsSync(join(previousEmptyWriting, '.snapshot-complete')), true);
  assert.equal(
    readFileSync(join(liveEmptyWriting, '.replacing.writing'), 'utf8'),
    ownedReplacing(emptyWritingSnapshot.id),
  );

  const liveEmptyIdle = join(base, 'live-empty-idle');
  const previousEmptyIdle = join(base, 'previous-empty-idle');
  writeTree(liveEmptyIdle, 'original', 1);
  createSnapshot(liveEmptyIdle, previousEmptyIdle, anomalyNames);
  mkdirSync(join(previousEmptyIdle, 'empty-extra'));
  refuseTwice(liveEmptyIdle, previousEmptyIdle, /estranea|conservata/);
  assert.equal(lstatSync(join(previousEmptyIdle, 'empty-extra')).isDirectory(), true);
  assert.equal(existsSync(join(previousEmptyIdle, '.snapshot-complete')), true);

  const liveAbandon = join(base, 'live-abandon');
  const previousAbandon = join(base, 'previous-abandon');
  writeTree(liveAbandon, 'original', 1);
  const abandonTree = treeManifest(liveAbandon);
  const abandonSnapshot = createSnapshot(liveAbandon, previousAbandon, anomalyNames);
  mkdirSync(join(previousAbandon, 'empty-extra'));
  assert.throws(
    () => abandonOwnedSnapshot(previousAbandon, liveAbandon, abandonSnapshot.manifest),
    /estranea|conservata/,
  );
  assertSameTree(liveAbandon, abandonTree, 'abbandono senza modifiche');
  assert.equal(lstatSync(join(previousAbandon, 'empty-extra')).isDirectory(), true);
  assert.equal(existsSync(join(previousAbandon, '.snapshot-complete')), true);
  assert.throws(
    () => abandonOwnedSnapshot(previousAbandon, liveAbandon, abandonSnapshot.manifest),
    /estranea|conservata/,
  );
  assert.equal(existsSync(join(previousAbandon, 'empty-extra')), true);

  const liveForeignId = join(base, 'live-foreign-id');
  const previousForeignId = join(base, 'previous-foreign-id');
  writeTree(liveForeignId, 'original', 1);
  const foreignSnapshot = createSnapshot(liveForeignId, previousForeignId, anomalyNames);
  writeFileSync(join(liveForeignId, '.publish-committed'), ownedCommit(otherId));
  writeFileSync(join(liveForeignId, '.replacing'), ownedReplacing(otherId));
  refuseTwice(liveForeignId, previousForeignId, /conservata|non appartiene|non coincide/);
  assert.equal(
    readFileSync(join(liveForeignId, '.publish-committed'), 'utf8'),
    ownedCommit(otherId),
  );
  assert.equal(readFileSync(join(liveForeignId, '.replacing'), 'utf8'), ownedReplacing(otherId));
  assert.equal(snapshotId(previousForeignId), foreignSnapshot.id);

  const liveMarkerSwap = join(base, 'live-marker-swap');
  const stagingMarkerSwap = join(base, 'staging-marker-swap');
  const previousMarkerSwap = join(base, 'previous-marker-swap');
  writeTree(liveMarkerSwap, 'old', 1);
  writeTree(stagingMarkerSwap, 'new', 1);
  let markerCalls = 0;
  assert.throws(
    () =>
      swapRelease({
        live: liveMarkerSwap,
        staging: stagingMarkerSwap,
        previous: previousMarkerSwap,
        names: anomalyNames,
        publication: { modules: 'absent' },
        verify() {
          markerCalls += 1;
          if (markerCalls === 2) {
            writeFileSync(join(liveMarkerSwap, '.publish-committed'), ownedCommit(otherId));
          }
        },
      }),
    /conservata|non corrisponde|non appartengono/,
  );
  assert.equal(readFileSync(join(liveMarkerSwap, 'app.js'), 'utf8'), 'new');
  assert.equal(
    readFileSync(join(liveMarkerSwap, '.publish-committed'), 'utf8'),
    ownedCommit(otherId),
  );
  assert.equal(existsSync(previousMarkerSwap), true);
  const swappedPrevious = treeManifest(previousMarkerSwap);
  const swappedLive = treeManifest(liveMarkerSwap);
  refuseTwice(liveMarkerSwap, previousMarkerSwap, /conservata|non appartiene/);
  assertSameTree(previousMarkerSwap, swappedPrevious, 'swap del marcatore');
  assertSameTree(liveMarkerSwap, swappedLive, 'marcatori dopo il secondo recupero');

  const liveLateMarker = join(base, 'live-marker-late');
  const stagingLateMarker = join(base, 'staging-marker-late');
  const previousLateMarker = join(base, 'previous-marker-late');
  writeTree(liveLateMarker, 'old', 1);
  writeTree(stagingLateMarker, 'new', 1);
  assert.throws(
    () =>
      swapRelease({
        live: liveLateMarker,
        staging: stagingLateMarker,
        previous: previousLateMarker,
        names: anomalyNames,
        publication: { modules: 'absent' },
        verify() {},
        duringCleanup() {
          writeFileSync(join(liveLateMarker, '.publish-committed'), ownedCommit(otherId));
          writeFileSync(join(previousLateMarker, 'late.txt'), 'late\n');
        },
      }),
    /conservata|cambiata/,
  );
  assert.equal(
    readFileSync(join(liveLateMarker, '.publish-committed'), 'utf8'),
    ownedCommit(otherId),
  );
  assert.equal(existsSync(join(previousLateMarker, '.snapshot-complete')), true);
  assert.equal(readFileSync(join(previousLateMarker, 'late.txt'), 'utf8'), 'late\n');
  const latePrevious = treeManifest(previousLateMarker);
  const lateLive = treeManifest(liveLateMarker);
  refuseTwice(liveLateMarker, previousLateMarker, /non appartiene|conservata/);
  assertSameTree(previousLateMarker, latePrevious, 'marcatore sostituito durante la pulizia');
  assertSameTree(liveLateMarker, lateLive, 'marcatore estraneo ancora presente');
  assert.equal(
    readFileSync(join(liveLateMarker, '.publish-committed'), 'utf8'),
    ownedCommit(otherId),
  );

  const liveRollbackMarker = join(base, 'live-rollback-marker');
  const stagingRollbackMarker = join(base, 'staging-rollback-marker');
  const previousRollbackMarker = join(base, 'previous-rollback-marker');
  writeTree(liveRollbackMarker, 'old', 1);
  writeTree(stagingRollbackMarker, 'new', 1);
  assert.throws(
    () =>
      swapRelease({
        live: liveRollbackMarker,
        staging: stagingRollbackMarker,
        previous: previousRollbackMarker,
        names: anomalyNames,
        publication: { modules: 'absent' },
        verify() {
          writeFileSync(join(liveRollbackMarker, '.replacing'), ownedReplacing(otherId));
          throw new Error('rollback con marcatore modificato');
        },
      }),
    /conservato|incompleto/,
  );
  assert.equal(readFileSync(join(liveRollbackMarker, 'app.js'), 'utf8'), 'old');
  assert.equal(existsSync(join(liveRollbackMarker, '.publish-committed')), false);
  assert.equal(
    readFileSync(join(liveRollbackMarker, '.replacing'), 'utf8'),
    ownedReplacing(otherId),
  );
  assert.equal(existsSync(previousRollbackMarker), true);
  const rollbackPrevious = treeManifest(previousRollbackMarker);
  const rollbackLive = treeManifest(liveRollbackMarker);
  assert.throws(
    () => recoverInterruptedPublish({ live: liveRollbackMarker, previous: previousRollbackMarker }),
    /non appartiene|conservata|non coincide/,
  );
  assertSameTree(previousRollbackMarker, rollbackPrevious, 'rollback senza altra cancellazione');
  assertSameTree(liveRollbackMarker, rollbackLive, 'marcatori del rollback');
  assert.equal(
    readFileSync(join(liveRollbackMarker, '.replacing'), 'utf8'),
    ownedReplacing(otherId),
  );
}

export function runCommitMarkerTests(base) {
  const liveEmptyCommit = join(base, 'live-empty-commit');
  const previousEmptyCommit = join(base, 'previous-empty-commit');
  writeTree(liveEmptyCommit, 'original', 1);
  createSnapshot(liveEmptyCommit, previousEmptyCommit, ['app.js', 'server', 'empty.txt']);
  writeFileSync(join(liveEmptyCommit, '.publish-committed'), '');
  const emptyCommitTree = treeManifest(liveEmptyCommit);
  assert.throws(
    () => recoverInterruptedPublish({ live: liveEmptyCommit, previous: previousEmptyCommit }),
    /incompleto o incoerente/,
  );
  assertSameTree(liveEmptyCommit, emptyCommitTree, 'commit vuoto');
  assert.equal(existsSync(previousEmptyCommit), true);

  const liveBrokenCommit = join(base, 'live-broken-commit');
  const previousBrokenCommit = join(base, 'previous-broken-commit');
  writeTree(liveBrokenCommit, 'original', 1);
  createSnapshot(liveBrokenCommit, previousBrokenCommit, ['app.js', 'server', 'empty.txt']);
  writeFileSync(join(liveBrokenCommit, '.publish-committed'), '{');
  const brokenCommitTree = treeManifest(liveBrokenCommit);
  assert.throws(
    () => recoverInterruptedPublish({ live: liveBrokenCommit, previous: previousBrokenCommit }),
    /incompleto o incoerente/,
  );
  assertSameTree(liveBrokenCommit, brokenCommitTree, 'commit malformato');
  assert.equal(existsSync(previousBrokenCommit), true);

  const liveDirCommit = join(base, 'live-dir-commit');
  const previousDirCommit = join(base, 'previous-dir-commit');
  writeTree(liveDirCommit, 'original', 1);
  createSnapshot(liveDirCommit, previousDirCommit, ['app.js', 'server', 'empty.txt']);
  mkdirSync(join(liveDirCommit, '.publish-committed'));
  const dirCommitTree = treeManifest(liveDirCommit);
  assert.throws(
    () => recoverInterruptedPublish({ live: liveDirCommit, previous: previousDirCommit }),
    /incompleto o incoerente/,
  );
  assertSameTree(liveDirCommit, dirCommitTree, 'commit directory');
  assert.equal(existsSync(join(liveDirCommit, '.publish-committed')), true);
  assert.equal(existsSync(previousDirCommit), true);

  const liveLinkCommit = join(base, 'live-link-commit');
  const previousLinkCommit = join(base, 'previous-link-commit');
  const outside = join(base, 'outside-dir');
  writeTree(liveLinkCommit, 'original', 1);
  createSnapshot(liveLinkCommit, previousLinkCommit, ['app.js', 'server', 'empty.txt']);
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(outside, 'keep.txt'), 'keep');
  symlinkSync(outside, join(liveLinkCommit, '.publish-committed'), 'junction');
  const linkCommitTree = treeManifest(liveLinkCommit);
  assert.throws(
    () => recoverInterruptedPublish({ live: liveLinkCommit, previous: previousLinkCommit }),
    /incompleto o incoerente/,
  );
  assertSameTree(liveLinkCommit, linkCommitTree, 'commit collegamento');
  assert.equal(readFileSync(join(outside, 'keep.txt'), 'utf8'), 'keep');
  assert.equal(existsSync(previousLinkCommit), true);

  const liveWriteFail = join(base, 'live-write-fail');
  const stagingWriteFail = join(base, 'staging-write-fail');
  const previousWriteFail = join(base, 'previous-write-fail');
  writeTree(liveWriteFail, 'old', 2);
  writeTree(stagingWriteFail, 'new', 2);
  const beforeWriteFail = treeManifest(liveWriteFail);
  mkdirSync(join(liveWriteFail, '.publish-committed.writing'));
  assert.throws(
    () =>
      swapRelease({
        live: liveWriteFail,
        staging: stagingWriteFail,
        previous: previousWriteFail,
        names: ['app.js', 'server', 'empty.txt'],
        publication: { modules: 'absent' },
        verify() {},
      }),
    /Marcatore temporaneo già presente/,
  );
  assertSameTree(liveWriteFail, beforeWriteFail, 'rollback dopo errore di commit');
  assert.equal(existsSync(previousWriteFail), true);
  const preservedWriting = join(liveWriteFail, '.publish-committed.writing');
  assert.equal(lstatSync(preservedWriting).isDirectory(), true);
  assert.equal(existsSync(join(liveWriteFail, '.replacing')), false);
  assert.throws(
    () => recoverInterruptedPublish({ live: liveWriteFail, previous: previousWriteFail }),
    /incompleto o incoerente/,
  );
  assert.equal(lstatSync(preservedWriting).isDirectory(), true);
  assert.equal(existsSync(previousWriteFail), true);
  assertSameTree(liveWriteFail, beforeWriteFail, 'recupero dopo rollback');

  const liveFileMarker = join(base, 'live-file-marker');
  const stagingFileMarker = join(base, 'staging-file-marker');
  const previousFileMarker = join(base, 'previous-file-marker');
  writeTree(liveFileMarker, 'old', 1);
  writeTree(stagingFileMarker, 'new', 1);
  const preexistingFile = join(liveFileMarker, '.publish-committed.writing');
  writeFileSync(preexistingFile, 'preesistente\n');
  const fileMarkerTree = treeManifest(liveFileMarker);
  assert.throws(
    () =>
      swapRelease({
        live: liveFileMarker,
        staging: stagingFileMarker,
        previous: previousFileMarker,
        names: ['app.js', 'server', 'empty.txt'],
        publication: { modules: 'absent' },
        verify() {},
      }),
    /Marcatore temporaneo già presente/,
  );
  assert.equal(readFileSync(preexistingFile, 'utf8'), 'preesistente\n');
  assert.equal(existsSync(previousFileMarker), true);
  assert.equal(existsSync(join(liveFileMarker, '.replacing')), false);
  assertSameTree(liveFileMarker, fileMarkerTree, 'file preesistente');
  assert.throws(
    () => recoverInterruptedPublish({ live: liveFileMarker, previous: previousFileMarker }),
    /non risulta iniziata/,
  );
  assert.equal(readFileSync(preexistingFile, 'utf8'), 'preesistente\n');
  assert.equal(existsSync(previousFileMarker), true);

  const liveLinkMarker = join(base, 'live-link-marker');
  const stagingLinkMarker = join(base, 'staging-link-marker');
  const previousLinkMarker = join(base, 'previous-link-marker');
  const linkOutside = join(base, 'link-marker-outside');
  writeTree(liveLinkMarker, 'old', 1);
  writeTree(stagingLinkMarker, 'new', 1);
  mkdirSync(linkOutside);
  writeFileSync(join(linkOutside, 'keep.txt'), 'keep');
  symlinkSync(linkOutside, join(liveLinkMarker, '.publish-committed.writing'), 'junction');
  const linkMarkerTree = treeManifest(liveLinkMarker);
  assert.throws(
    () =>
      swapRelease({
        live: liveLinkMarker,
        staging: stagingLinkMarker,
        previous: previousLinkMarker,
        names: ['app.js', 'server', 'empty.txt'],
        publication: { modules: 'absent' },
        verify() {},
      }),
    /Marcatore temporaneo già presente/,
  );
  assert.equal(readFileSync(join(linkOutside, 'keep.txt'), 'utf8'), 'keep');
  assert.equal(
    lstatSync(join(liveLinkMarker, '.publish-committed.writing')).isSymbolicLink(),
    true,
  );
  assert.equal(existsSync(previousLinkMarker), true);
  assertSameTree(liveLinkMarker, linkMarkerTree, 'collegamento preesistente');
  assert.throws(
    () => recoverInterruptedPublish({ live: liveLinkMarker, previous: previousLinkMarker }),
    /incompleto o incoerente/,
  );
  assert.equal(readFileSync(join(linkOutside, 'keep.txt'), 'utf8'), 'keep');
  assert.equal(
    lstatSync(join(liveLinkMarker, '.publish-committed.writing')).isSymbolicLink(),
    true,
  );
  assert.equal(existsSync(previousLinkMarker), true);

  const assertForeignWriting = (label, prepare) => {
    const live = join(base, `live-foreign-${label}`);
    const staging = join(base, `staging-foreign-${label}`);
    const previous = join(base, `previous-foreign-${label}`);
    writeTree(live, 'old', 1);
    writeTree(staging, 'new', 1);
    prepare(live);
    const before = treeManifest(live);
    assert.throws(
      () =>
        swapRelease({
          live,
          staging,
          previous,
          names: ['app.js', 'server', 'empty.txt'],
          publication: { modules: 'absent' },
          verify() {},
        }),
      /Marcatore già presente/,
    );
    assertSameTree(live, before, label);
    assert.equal(existsSync(previous), false);
    assert.throws(
      () => recoverInterruptedPublish({ live, previous }),
      /Nessun marcatore è stato cancellato|Nessun file/,
    );
    assertSameTree(live, before, `${label} dopo recupero`);
    assert.equal(existsSync(previous), false);
    assert.throws(
      () => recoverInterruptedPublish({ live, previous }),
      /Nessun marcatore è stato cancellato|Nessun file/,
    );
    assertSameTree(live, before, `${label} dopo secondo recupero`);
  };
  assertForeignWriting('file', (live) => {
    writeFileSync(join(live, '.replacing.writing'), 'preesistente\n');
  });
  assert.equal(
    readFileSync(join(base, 'live-foreign-file', '.replacing.writing'), 'utf8'),
    'preesistente\n',
  );
  assertForeignWriting('directory', (live) => {
    mkdirSync(join(live, '.replacing.writing'));
    writeFileSync(join(live, '.replacing.writing', 'keep.txt'), 'keep');
  });
  assert.equal(
    lstatSync(join(base, 'live-foreign-directory', '.replacing.writing')).isDirectory(),
    true,
  );
  assert.equal(
    readFileSync(join(base, 'live-foreign-directory', '.replacing.writing', 'keep.txt'), 'utf8'),
    'keep',
  );
  const foreignOutside = join(base, 'foreign-writing-outside');
  mkdirSync(foreignOutside);
  writeFileSync(join(foreignOutside, 'keep.txt'), 'keep');
  assertForeignWriting('junction', (live) => {
    symlinkSync(foreignOutside, join(live, '.replacing.writing'), 'junction');
  });
  assert.equal(
    lstatSync(join(base, 'live-foreign-junction', '.replacing.writing')).isSymbolicLink(),
    true,
  );
  assert.equal(readFileSync(join(foreignOutside, 'keep.txt'), 'utf8'), 'keep');
}

export function runReplacingMarkerTests(base) {
  const liveReplaceWrite = join(base, 'live-replace-write');
  const previousReplaceWrite = join(base, 'previous-replace-write');
  writeTree(liveReplaceWrite, 'original', 1);
  createSnapshot(liveReplaceWrite, previousReplaceWrite, ['app.js', 'server', 'empty.txt']);
  writeFileSync(join(liveReplaceWrite, 'app.js'), 'changed');
  writeFileSync(
    join(liveReplaceWrite, '.replacing.writing'),
    ownedReplacing(snapshotId(previousReplaceWrite)),
  );
  assert.throws(
    () => recoverInterruptedPublish({ live: liveReplaceWrite, previous: previousReplaceWrite }),
    /non coincide/,
  );
  assert.equal(readFileSync(join(liveReplaceWrite, 'app.js'), 'utf8'), 'changed');
  assert.equal(existsSync(join(liveReplaceWrite, '.replacing.writing')), true);
  assert.equal(existsSync(previousReplaceWrite), true);

  const liveReplaceDir = join(base, 'live-replace-dir');
  const previousReplaceDir = join(base, 'previous-replace-dir');
  writeTree(liveReplaceDir, 'original', 1);
  createSnapshot(liveReplaceDir, previousReplaceDir, ['app.js', 'server', 'empty.txt']);
  mkdirSync(join(liveReplaceDir, '.replacing.writing'));
  assert.throws(
    () => recoverInterruptedPublish({ live: liveReplaceDir, previous: previousReplaceDir }),
    /Nessun marcatore è stato cancellato/,
  );
  assert.equal(existsSync(join(liveReplaceDir, '.replacing.writing')), true);
  assert.equal(existsSync(previousReplaceDir), true);

  const liveReplaceBoth = join(base, 'live-replace-both');
  const previousReplaceBoth = join(base, 'previous-replace-both');
  writeTree(liveReplaceBoth, 'original', 1);
  createSnapshot(liveReplaceBoth, previousReplaceBoth, ['app.js', 'server', 'empty.txt']);
  writeFileSync(join(liveReplaceBoth, '.replacing'), 'replacing\n');
  writeFileSync(join(liveReplaceBoth, '.replacing.writing'), 'x\n');
  assert.throws(
    () => recoverInterruptedPublish({ live: liveReplaceBoth, previous: previousReplaceBoth }),
    /Nessun marcatore è stato cancellato/,
  );
  assert.equal(existsSync(join(liveReplaceBoth, '.replacing')), true);
  assert.equal(existsSync(join(liveReplaceBoth, '.replacing.writing')), true);
  assert.equal(existsSync(previousReplaceBoth), true);

  const liveReplaceCommit = join(base, 'live-replace-commit');
  const previousReplaceCommit = join(base, 'previous-replace-commit');
  writeTree(liveReplaceCommit, 'original', 1);
  createSnapshot(liveReplaceCommit, previousReplaceCommit, ['app.js', 'server', 'empty.txt']);
  writeFileSync(join(liveReplaceCommit, '.replacing.writing'), 'replacing\n');
  writeFileSync(
    join(liveReplaceCommit, '.publish-committed'),
    `${JSON.stringify({ modules: 'absent' })}\n`,
  );
  assert.throws(
    () => recoverInterruptedPublish({ live: liveReplaceCommit, previous: previousReplaceCommit }),
    /Nessun marcatore è stato cancellato/,
  );
  assert.equal(existsSync(join(liveReplaceCommit, '.replacing.writing')), true);
  assert.equal(existsSync(join(liveReplaceCommit, '.publish-committed')), true);
  assert.equal(existsSync(previousReplaceCommit), true);
}

export function runForeignCommitTests(base) {
  const liveForeignCommit = join(base, 'live-foreign-commit');
  const stagingForeignCommit = join(base, 'staging-foreign-commit');
  const previousForeignCommit = join(base, 'previous-foreign-commit');
  writeTree(liveForeignCommit, 'old', 1);
  writeTree(stagingForeignCommit, 'new', 1);
  const foreignCommitId = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const foreignCommit = join(liveForeignCommit, '.publish-committed');
  const foreignCommitBody = ownedCommit(foreignCommitId);
  writeFileSync(foreignCommit, foreignCommitBody);
  const foreignCommitTree = treeManifest(liveForeignCommit);
  assert.throws(
    () =>
      swapRelease({
        live: liveForeignCommit,
        staging: stagingForeignCommit,
        previous: previousForeignCommit,
        names: ['app.js', 'server', 'empty.txt'],
        publication: { modules: 'absent' },
        verify() {},
      }),
    /Marcatore già presente/,
  );
  assert.equal(readFileSync(foreignCommit, 'utf8'), foreignCommitBody);
  assertSameTree(liveForeignCommit, foreignCommitTree, 'commit estraneo dopo swap');
  assert.equal(existsSync(previousForeignCommit), true);
  assert.throws(
    () =>
      recoverInterruptedPublish({
        live: liveForeignCommit,
        previous: previousForeignCommit,
      }),
    /conservata/,
  );
  assert.equal(readFileSync(foreignCommit, 'utf8'), foreignCommitBody);
  assert.equal(existsSync(previousForeignCommit), true);
  assert.throws(
    () =>
      recoverInterruptedPublish({
        live: liveForeignCommit,
        previous: previousForeignCommit,
      }),
    /conservata/,
  );
  assert.equal(readFileSync(foreignCommit, 'utf8'), foreignCommitBody);
  assertSameTree(liveForeignCommit, foreignCommitTree, 'commit estraneo dopo due recuperi');
  assert.equal(existsSync(previousForeignCommit), true);

  const liveOwned = join(base, 'live-owned-marker');
  const previousOwned = join(base, 'previous-owned-marker');
  writeTree(liveOwned, 'original', 1);
  const ownedTree = treeManifest(liveOwned);
  createSnapshot(liveOwned, previousOwned, ['app.js', 'server', 'empty.txt']);
  writeFileSync(join(liveOwned, '.replacing'), ownedReplacing(snapshotId(previousOwned)));
  writeFileSync(join(liveOwned, 'app.js'), 'mixed');
  recoverInterruptedPublish({ live: liveOwned, previous: previousOwned });
  assertSameTree(liveOwned, ownedTree, 'marcatore della pubblicazione');
  assert.equal(existsSync(join(liveOwned, '.replacing')), false);
  assert.equal(existsSync(previousOwned), false);

  const liveMixed = join(base, 'live-mixed-markers');
  const previousMixed = join(base, 'previous-mixed-markers');
  writeTree(liveMixed, 'original', 1);
  createSnapshot(liveMixed, previousMixed, ['app.js', 'server', 'empty.txt']);
  const mixedId = snapshotId(previousMixed);
  writeFileSync(join(liveMixed, '.replacing.writing'), ownedReplacing(mixedId));
  const mixedForeign = join(liveMixed, '.publish-committed');
  const mixedForeignBody = ownedCommit('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  writeFileSync(mixedForeign, mixedForeignBody);
  const mixedTree = treeManifest(liveMixed);
  assert.throws(
    () => recoverInterruptedPublish({ live: liveMixed, previous: previousMixed }),
    /non appartiene|Nessun marcatore è stato cancellato/,
  );
  assert.equal(readFileSync(mixedForeign, 'utf8'), mixedForeignBody);
  assert.equal(
    readFileSync(join(liveMixed, '.replacing.writing'), 'utf8'),
    ownedReplacing(mixedId),
  );
  assertSameTree(liveMixed, mixedTree, 'interruzione con marcatore estraneo');
  assert.equal(existsSync(previousMixed), true);
}
