// STRATEGIA SOSPESA — modulo di supporto della pubblicazione Via A (swap, snapshot, recovery).
// Esecuzione operativa non autorizzata. L'importazione è consentita per analisi e futura
// rivalutazione. Non usare questi moduli per riattivare autonomamente la strategia.
// Strategia attualmente preferita: copia indipendente del progetto, senza sostituzioni
// preventive dei contenuti esistenti.
// Documentazione: AI_CONTEXT/08_HOSTING_NAMECHEAP_STELLAR_AUDIT.md

import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { recoverInterruptedPublish, swapRelease } from '../build-server.mjs';
import {
  assertSameTree,
  childAlive,
  countDirectories,
  countFiles,
  exited,
  OBSERVE_MS,
  spawnTracked,
  treeManifest,
  waitExit,
  waitFor,
  waitForCleanup,
  waitForSpin,
  writeTree,
  writeUsable,
  writingBelongs,
} from './helpers.mjs';

export async function runStartupTests(base) {
  const missingNode = join(base, 'missing-node.exe');
  const missingChild = spawnTracked(['-e', '0'], missingNode);
  const startupTimeoutMs = 5000;
  const missingStarted = Date.now();
  await assert.rejects(
    () => waitFor(missingChild, () => false, startupTimeoutMs),
    /avvio non riuscito/,
  );
  assert.equal(Date.now() - missingStarted < startupTimeoutMs, true);
  const missingSpin = spawnTracked(['-e', '0'], missingNode);
  await assert.rejects(() => waitForSpin(missingSpin, () => false, 5000), /avvio non riuscito/);
  assert.equal(childAlive(missingChild), false);
  assert.equal(childAlive(missingSpin), false);
  const finished = spawnTracked(['-e', 'process.exit(0)']);
  await waitExit(finished, 5000);
  const againStarted = Date.now();
  await waitExit(finished, 5000);
  assert.equal(Date.now() - againStarted < 5000, true);
  assert.equal(await waitFor(finished, () => true, 2000), false);
  assert.equal(await waitForSpin(finished, () => true, 2000), false);
  assert.equal(exited(finished), true);
  assert.equal(childAlive(finished), false);
  assert.equal(finished.killed, false);
}

export async function runPlantFinalTests(base, self) {
  let finalAppearedDuringWrite = false;
  for (let attempt = 0; attempt < 8 && !finalAppearedDuringWrite; attempt += 1) {
    const live = join(base, `live-final-race-${attempt}`);
    const staging = join(base, `staging-final-race-${attempt}`);
    const previous = join(base, `previous-final-race-${attempt}`);
    writeTree(live, 'old', 1);
    writeTree(staging, 'new', 1);
    const before = treeManifest(live);
    const ready = join(base, `ready-final-${attempt}`);
    const child = spawnTracked([self, '--plant-final', live, ready]);
    const readyDeadline = Date.now() + OBSERVE_MS;
    while (!existsSync(ready) && !exited(child) && Date.now() < readyDeadline) {
      await new Promise((resolvePromise) => {
        setTimeout(resolvePromise, 5);
      });
    }
    if (!existsSync(ready) || exited(child)) {
      if (!exited(child)) child.kill('SIGKILL');
      await waitExit(child);
      throw new Error(
        'Il processo figlio non ha raggiunto la readiness. La simulazione non è stata avviata.',
      );
    }
    let swapError = null;
    try {
      swapRelease({
        live,
        staging,
        previous,
        names: ['app.js', 'server', 'empty.txt'],
        publication: { modules: 'absent' },
        verify() {},
      });
    } catch (error) {
      swapError = error;
    }
    await new Promise((resolvePromise) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolvePromise();
      };
      const timer = setTimeout(finish, 1000);
      child.once('exit', finish);
      if (exited(child)) finish();
    });
    if (!exited(child)) child.kill('SIGKILL');
    await waitExit(child);
    const finalName = join(live, '.replacing');
    if (child.exitCode !== 0 || !(swapError instanceof Error)) continue;
    if (!existsSync(finalName) || readFileSync(finalName, 'utf8') !== 'estraneo\n') continue;
    if (!/già presente|non pubblicato/.test(swapError.message)) continue;
    finalAppearedDuringWrite = true;
    const info = lstatSync(finalName);
    assert.equal(info.isFile(), true);
    assert.equal(info.isSymbolicLink(), false);
    assert.equal(existsSync(previous), false);
    const after = treeManifest(live);
    for (const key of Object.keys(before)) assert.equal(after[key], before[key], key);
    const extra = Object.keys(after).filter((key) => !Object.hasOwn(before, key));
    assert.deepEqual(
      extra.filter((key) => key !== '.replacing' && key !== '.replacing.writing'),
      [],
    );
    assert.throws(
      () => recoverInterruptedPublish({ live, previous }),
      /Nessun marcatore è stato cancellato|Nessun file|sostituzione interrotta/,
    );
    assert.equal(readFileSync(finalName, 'utf8'), 'estraneo\n');
    assert.equal(existsSync(previous), false);
    assert.throws(
      () => recoverInterruptedPublish({ live, previous }),
      /Nessun marcatore è stato cancellato|Nessun file|sostituzione interrotta/,
    );
    assert.equal(readFileSync(finalName, 'utf8'), 'estraneo\n');
    for (const key of Object.keys(before)) assert.equal(treeManifest(live)[key], before[key], key);
  }
  assert.equal(finalAppearedDuringWrite, true);
}

export async function runChildTests(base, self, outsideKeep) {
  const sleeper = spawnTracked(['-e', 'setInterval(() => {}, 1000);']);
  await assert.rejects(
    () => waitFor(sleeper, () => false, 200),
    /timeout in attesa della finestra di interruzione/,
  );
  assert.equal(exited(sleeper), true);
  assert.equal(sleeper.killed, true);
  const sleeperSpin = spawnTracked(['-e', 'setInterval(() => {}, 1000);']);
  await assert.rejects(
    () => waitForSpin(sleeperSpin, () => false, 200),
    /timeout in attesa della finestra di interruzione/,
  );
  assert.equal(exited(sleeperSpin), true);
  const sleeperExit = spawnTracked(['-e', 'setInterval(() => {}, 1000);']);
  await assert.rejects(() => waitExit(sleeperExit, 200), /non è terminato nel tempo previsto/);
  assert.equal(exited(sleeperExit), true);
  const sleeperClean = spawnTracked(['-e', 'setInterval(() => {}, 1000);']);
  const timeoutPrevious = join(base, 'timeout-previous');
  mkdirSync(timeoutPrevious);
  writeFileSync(join(timeoutPrevious, 'a.txt'), 'a');
  writeFileSync(join(base, 'timeout-commit'), 'commit\n');
  await assert.rejects(
    () => waitForCleanup(sleeperClean, timeoutPrevious, join(base, 'timeout-commit'), 1, 300),
    /timeout in attesa della pulizia/,
  );
  assert.equal(exited(sleeperClean), true);
  assert.equal(readFileSync(join(timeoutPrevious, 'a.txt'), 'utf8'), 'a');
  assert.equal(readFileSync(outsideKeep, 'utf8'), 'keep');

  const notEnteredPrevious = join(base, 'cleanup-not-entered');
  mkdirSync(notEnteredPrevious);
  writeFileSync(join(notEnteredPrevious, 'a.txt'), 'a');
  const notEntered = spawnTracked(['-e', 'process.exit(0)']);
  assert.equal(
    await waitForCleanup(
      notEntered,
      notEnteredPrevious,
      join(base, 'cleanup-not-entered-commit'),
      1,
      2000,
      0,
    ),
    'not-entered',
  );
  assert.equal(notEntered.killed, false);
  assert.equal(readFileSync(join(notEnteredPrevious, 'a.txt'), 'utf8'), 'a');

  const beforePrevious = join(base, 'cleanup-before');
  mkdirSync(beforePrevious);
  writeFileSync(join(beforePrevious, 'a.txt'), 'a');
  writeFileSync(join(base, 'cleanup-before-commit'), 'commit\n');
  const beforeChild = spawnTracked(['-e', 'process.exit(0)']);
  assert.equal(
    await waitForCleanup(
      beforeChild,
      beforePrevious,
      join(base, 'cleanup-before-commit'),
      1,
      2000,
      0,
    ),
    'exited-before-deletion',
  );
  assert.equal(beforeChild.killed, false);
  assert.equal(readFileSync(join(beforePrevious, 'a.txt'), 'utf8'), 'a');

  writeFileSync(join(base, 'cleanup-gone-commit'), 'commit\n');
  const goneChild = spawnTracked(['-e', 'process.exit(0)']);
  assert.equal(
    await waitForCleanup(
      goneChild,
      join(base, 'cleanup-gone'),
      join(base, 'cleanup-gone-commit'),
      1,
      2000,
      0,
    ),
    'completed',
  );
  assert.equal(goneChild.killed, false);
  assert.equal(existsSync(join(base, 'cleanup-gone')), false);

  const duringPrevious = join(base, 'cleanup-during');
  mkdirSync(duringPrevious);
  writeFileSync(join(duringPrevious, 'a.txt'), 'a');
  writeFileSync(join(base, 'cleanup-during-commit'), 'commit\n');
  const duringChild = spawnTracked(['-e', 'process.exit(0)']);
  await waitExit(duringChild, 2000);
  assert.equal(duringChild.killed, false);
  assert.equal(
    await waitForCleanup(
      duringChild,
      duringPrevious,
      join(base, 'cleanup-during-commit'),
      5,
      2000,
      0,
    ),
    'exited-during-cleanup',
  );
  assert.equal(duringChild.killed, false);
  assert.equal(readFileSync(join(duringPrevious, 'a.txt'), 'utf8'), 'a');

  const directoryPrevious = join(base, 'cleanup-directory-signal');
  mkdirSync(directoryPrevious);
  writeFileSync(join(directoryPrevious, 'a.txt'), 'a');
  writeFileSync(join(base, 'cleanup-directory-commit'), 'commit\n');
  const directoryChild = spawnTracked(['-e', 'setInterval(() => {}, 1000);']);
  assert.equal(countFiles(directoryPrevious), 1);
  assert.equal(countDirectories(directoryPrevious), 0);
  assert.equal(
    await waitForCleanup(
      directoryChild,
      directoryPrevious,
      join(base, 'cleanup-directory-commit'),
      1,
      2000,
      1,
    ),
    'interrupted',
  );
  assert.equal(directoryChild.killed, true);
  assert.equal(exited(directoryChild), true);
  assert.equal(readFileSync(join(directoryPrevious, 'a.txt'), 'utf8'), 'a');

  let killedDuringSnapshot = false;
  for (let attempt = 0; attempt < 8 && !killedDuringSnapshot; attempt += 1) {
    const crashBase = join(base, `crash-snap-${attempt}`);
    writeTree(join(crashBase, 'live'), 'original', 2500);
    const before = treeManifest(join(crashBase, 'live'));
    const child = spawnTracked([self, '--snapshot-child', crashBase]);
    const killed = await waitFor(child, () => {
      const previous = join(crashBase, 'previous');
      return existsSync(previous) && !existsSync(join(previous, '.snapshot-complete'));
    });
    await waitExit(child);
    const previous = join(crashBase, 'previous');
    if (!killed || !child.killed || existsSync(join(previous, '.snapshot-complete'))) continue;
    killedDuringSnapshot = true;
    assert.throws(
      () => recoverInterruptedPublish({ live: join(crashBase, 'live'), previous }),
      /Snapshot incompleto/,
    );
    assertSameTree(join(crashBase, 'live'), before, 'kill durante snapshot');
    assert.equal(existsSync(previous), true);
  }
  assert.equal(killedDuringSnapshot, true);

  let killedDuringReplace = false;
  for (let attempt = 0; attempt < 8 && !killedDuringReplace; attempt += 1) {
    const crashBase = join(base, `crash-replace-${attempt}`);
    writeTree(join(crashBase, 'live'), 'original', 2500);
    writeTree(join(crashBase, 'staging'), 'new', 2500);
    const before = treeManifest(join(crashBase, 'live'));
    const child = spawnTracked([self, '--replace-child', crashBase]);
    const killed = await waitFor(child, () => {
      const live = join(crashBase, 'live');
      return existsSync(join(live, '.replacing')) && !existsSync(join(live, '.publish-committed'));
    });
    await waitExit(child);
    const live = join(crashBase, 'live');
    if (!killed || !child.killed || existsSync(join(live, '.publish-committed'))) continue;
    killedDuringReplace = true;
    recoverInterruptedPublish({ live, previous: join(crashBase, 'previous') });
    assertSameTree(live, before, 'kill durante sostituzione');
    assert.equal(existsSync(join(crashBase, 'previous')), false);
  }
  assert.equal(killedDuringReplace, true);

  let killedDuringCommitWrite = false;
  for (let attempt = 0; attempt < 8 && !killedDuringCommitWrite; attempt += 1) {
    const crashBase = join(base, `crash-commit-${attempt}`);
    writeTree(join(crashBase, 'live'), 'original', 2500);
    writeTree(join(crashBase, 'staging'), 'new', 2500);
    const before = treeManifest(join(crashBase, 'live'));
    const child = spawnTracked([self, '--replace-child', crashBase]);
    const writing = join(crashBase, 'live', '.publish-committed.writing');
    const finalCommit = join(crashBase, 'live', '.publish-committed');
    const killed = await waitForSpin(child, () => existsSync(writing) && !existsSync(finalCommit));
    await waitExit(child);
    if (!killed || !child.killed || existsSync(finalCommit) || !existsSync(writing)) continue;
    if (!writingBelongs(join(crashBase, 'previous'), writing, 'commit')) continue;
    killedDuringCommitWrite = true;
    const live = join(crashBase, 'live');
    recoverInterruptedPublish({ live, previous: join(crashBase, 'previous') });
    assertSameTree(live, before, 'kill durante scrittura commit');
    assert.equal(existsSync(join(crashBase, 'previous')), false);
    assert.equal(existsSync(writing), false);
    recoverInterruptedPublish({ live, previous: join(crashBase, 'previous') });
    assertSameTree(live, before, 'recupero dopo kill della scrittura');
  }
  assert.equal(killedDuringCommitWrite, true);

  let killedDuringReplacingWrite = false;
  for (let attempt = 0; attempt < 8 && !killedDuringReplacingWrite; attempt += 1) {
    const crashBase = join(base, `crash-replacing-${attempt}`);
    const live = join(crashBase, 'live');
    const staging = join(crashBase, 'staging');
    writeTree(live, 'original', 2500);
    writeTree(staging, 'new', 20);
    writeFileSync(join(live, 'note.txt'), 'keep\n');
    const before = treeManifest(live);
    const child = spawnTracked([self, '--replace-child', crashBase]);
    const writing = join(live, '.replacing.writing');
    const finalReplacing = join(live, '.replacing');
    const killed = await waitForSpin(
      child,
      () => existsSync(writing) && !existsSync(finalReplacing),
    );
    await waitExit(child);
    if (!killed || !child.killed || existsSync(finalReplacing) || !existsSync(writing)) continue;
    if (!writingBelongs(join(crashBase, 'previous'), writing, 'replacing')) continue;
    killedDuringReplacingWrite = true;
    recoverInterruptedPublish({ live, previous: join(crashBase, 'previous') });
    assertSameTree(live, before, 'kill durante .replacing.writing');
    assert.equal(existsSync(writing), false);
    assert.equal(existsSync(join(crashBase, 'previous')), false);
    assert.equal(readFileSync(outsideKeep, 'utf8'), 'keep');
    swapRelease({
      live,
      staging,
      previous: join(crashBase, 'previous'),
      names: ['app.js', 'server', 'empty.txt'],
      publication: { modules: 'absent' },
      verify(dir) {
        assert.equal(readFileSync(join(dir, 'app.js'), 'utf8'), 'new');
      },
    });
    const published = treeManifest(staging);
    published['note.txt'] = before['note.txt'];
    assertSameTree(live, published, 'nuova pubblicazione dopo il recupero');
    assert.equal(existsSync(join(crashBase, 'previous')), false);
    assert.equal(existsSync(join(live, '.replacing')), false);
    assert.equal(existsSync(writing), false);
    assert.equal(existsSync(join(live, '.publish-committed')), false);
  }
  assert.equal(killedDuringReplacingWrite, true);

  let killedDuringCleanup = false;
  for (let attempt = 0; attempt < 8 && !killedDuringCleanup; attempt += 1) {
    const crashBase = join(base, `crash-clean-${attempt}`);
    const live = join(crashBase, 'live');
    const staging = join(crashBase, 'staging');
    const previous = join(crashBase, 'previous');
    writeUsable(live, 'old');
    writeUsable(staging, 'new');
    const payload = join(live, 'payload');
    for (let index = 0; index < 4000; index += 1) {
      writeFileSync(join(payload, `a-${String(index).padStart(5, '0')}.txt`), `old-${index}\n`);
    }
    const expectedPayload = 4001;
    const fullCount = countFiles(live) + 1;
    const fullDirectories = countDirectories(live);
    const staged = treeManifest(staging);
    const child = spawnTracked([self, '--cleanup-child', crashBase]);
    const outcome = await waitForCleanup(
      child,
      previous,
      join(live, '.publish-committed'),
      fullCount,
      undefined,
      fullDirectories,
    );
    await waitExit(child);
    const payloadLeft = countFiles(join(previous, 'payload'));
    if (
      outcome !== 'interrupted' ||
      !child.killed ||
      !existsSync(previous) ||
      payloadLeft >= expectedPayload
    ) {
      continue;
    }
    killedDuringCleanup = true;
    const keptPrevious = treeManifest(previous);
    const keptLive = treeManifest(live);
    const published = treeManifest(live);
    delete published['.replacing'];
    delete published['.publish-committed'];
    assert.deepEqual(published, staged);
    assert.equal(existsSync(join(live, '.replacing')), true);
    assert.equal(existsSync(join(live, '.publish-committed')), true);
    assert.throws(() => recoverInterruptedPublish({ live, previous }), /conservata/);
    assertSameTree(previous, keptPrevious, 'pulizia interrotta conservata');
    assertSameTree(live, keptLive, 'release verificata non annullata');
    assert.throws(() => recoverInterruptedPublish({ live, previous }), /conservata/);
    assertSameTree(previous, keptPrevious, 'secondo recupero della pulizia');
    assertSameTree(live, keptLive, 'marcatori ancora presenti');
  }
  assert.equal(killedDuringCleanup, true);
}

export function runLingeringTest() {
  const lingering = spawnTracked(['-e', 'setInterval(() => {}, 1000);']);
  assert.equal(childAlive(lingering), true);
}
