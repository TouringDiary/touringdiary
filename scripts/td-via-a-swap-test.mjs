// STRATEGIA SOSPESA — pubblicazione Via A mediante swap, snapshot e recovery.
// Esecuzione operativa non autorizzata. La strategia attualmente preferita è una copia
// indipendente del progetto, senza sostituzioni preventive dei contenuti esistenti.
// Documentazione: AI_CONTEXT/08_HOSTING_NAMECHEAP_STELLAR_AUDIT.md

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  watch,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertReleaseUsable, createSnapshot, swapRelease } from './build-server.mjs';
import { runDirectoryTests } from './td-via-a-swap/directories.mjs';
import {
  childAlive,
  children,
  root,
  runInstall,
  terminateChildren,
} from './td-via-a-swap/helpers.mjs';
import {
  runCommitMarkerTests,
  runForeignCommitTests,
  runMarkerOwnershipTests,
  runReplacingMarkerTests,
} from './td-via-a-swap/markers.mjs';
import { runModuleTests } from './td-via-a-swap/modules.mjs';
import {
  runIntermediatePathTests,
  runLinkTests,
  runNameTests,
  runPathTests,
} from './td-via-a-swap/paths.mjs';
import {
  runChildTests,
  runLingeringTest,
  runPlantFinalTests,
  runStartupTests,
} from './td-via-a-swap/processes.mjs';
import { runPublishTests } from './td-via-a-swap/publish.mjs';
import {
  runRecoverTests,
  runSnapshotAnomalyTests,
  runSnapshotEdgeTests,
} from './td-via-a-swap/recover.mjs';

function isDirectExecution() {
  const entry = process.argv[1];
  if (!entry) return false;
  return resolve(entry).toLowerCase() === resolve(fileURLToPath(import.meta.url)).toLowerCase();
}

function operationalExecutionAuthorized() {
  return false;
}

async function runSwapSuite() {
  const self = fileURLToPath(import.meta.url);

  if (process.argv[2] === '--plant-final') {
    const live = process.argv[3];
    const ready = process.argv[4];
    const writing = join(live, '.replacing.writing');
    const finalName = join(live, '.replacing');
    const deadline = Date.now() + 20000;
    let finished = false;
    let watcher = null;
    let poll = null;
    let timer = null;
    const finish = (code) => {
      if (finished) return;
      finished = true;
      if (poll !== null) clearInterval(poll);
      if (timer !== null) clearTimeout(timer);
      if (watcher) watcher.close();
      process.exit(code);
    };
    const tryPlant = () => {
      if (finished) return;
      if (Date.now() >= deadline) {
        finish(3);
        return;
      }
      if (!existsSync(writing)) return;
      try {
        const fd = openSync(finalName, 'wx');
        try {
          writeFileSync(fd, 'estraneo\n');
        } finally {
          closeSync(fd);
        }
        finish(0);
      } catch (error) {
        const code = typeof error === 'object' && error && 'code' in error ? error.code : '';
        if (code === 'EEXIST' || code === 'EPERM') finish(2);
        else finish(1);
      }
    };
    try {
      watcher = watch(live, () => {
        tryPlant();
      });
    } catch {
      watcher = null;
    }
    poll = setInterval(tryPlant, 15);
    timer = setTimeout(() => finish(3), Math.max(0, deadline - Date.now()));
    writeFileSync(ready, 'ready\n');
    await new Promise(() => {});
  }

  if (process.argv[2] === '--snapshot-child') {
    const base = process.argv[3];
    createSnapshot(join(base, 'live'), join(base, 'previous'), ['app.js', 'server', 'empty.txt']);
    process.exit(0);
  }

  if (process.argv[2] === '--replace-child') {
    const base = process.argv[3];
    swapRelease({
      live: join(base, 'live'),
      staging: join(base, 'staging'),
      previous: join(base, 'previous'),
      names: ['app.js', 'server', 'empty.txt'],
      publication: { modules: 'absent' },
      verify() {},
    });
    process.exit(0);
  }

  if (process.argv[2] === '--cleanup-child') {
    const base = process.argv[3];
    swapRelease({
      live: join(base, 'live'),
      staging: join(base, 'staging'),
      previous: join(base, 'previous'),
      names: ['app.js', 'server.mjs', 'package.json', 'dist', 'payload'],
      publication: { modules: 'absent' },
      verify(dir) {
        assertReleaseUsable(dir, { modules: 'absent' });
      },
    });
    process.exit(0);
  }

  if (process.argv[2] === '--install') {
    await runInstall();
    process.exit(0);
  }

  const base = mkdtempSync(join(tmpdir(), 'td-swap-'));
  const lockBefore = createHash('sha256')
    .update(readFileSync(resolve(root, 'package-lock.json')))
    .digest('hex');

  let failure = null;
  try {
    const outsideKeep = join(base, 'outside-keep.txt');
    writeFileSync(outsideKeep, 'keep');
    runPathTests(base);
    await runStartupTests(base);
    runDirectoryTests(base);
    runModuleTests(base);
    runIntermediatePathTests(base);
    runPublishTests(base);
    runRecoverTests(base);
    runSnapshotAnomalyTests(base);
    runMarkerOwnershipTests(base);
    runLinkTests(base);
    runSnapshotEdgeTests(base);
    runCommitMarkerTests(base);
    await runPlantFinalTests(base, self);
    runNameTests(base, outsideKeep);
    runReplacingMarkerTests(base);
    await runChildTests(base, self, outsideKeep);
    runForeignCommitTests(base);
    runLingeringTest();

    const lockAfter = createHash('sha256')
      .update(readFileSync(resolve(root, 'package-lock.json')))
      .digest('hex');
    assert.equal(lockAfter, lockBefore);
    console.log('swap-test ok');
  } catch (error) {
    failure = error;
  } finally {
    let cleanupError = null;
    try {
      await terminateChildren();
    } catch (error) {
      cleanupError = error instanceof Error ? error : new Error(String(error));
    }
    const alive = [...children].some((child) => childAlive(child));
    if (alive || cleanupError) {
      const message = cleanupError
        ? cleanupError.message
        : 'pulizia annullata: un processo figlio è ancora attivo. La directory temporanea è stata conservata.';
      failure = failure ? new Error(`${message}. ${failure.message}`) : new Error(message);
    } else {
      rmSync(base, { recursive: true, force: true });
    }
  }
  if (failure) throw failure;
}

if (isDirectExecution()) {
  if (operationalExecutionAuthorized()) {
    await runSwapSuite();
  } else {
    console.error(
      [
        '[via-a-swap] STRATEGIA SOSPESA. Esecuzione operativa non autorizzata.',
        'La strategia attualmente preferita è una copia indipendente del progetto,',
        'senza sostituzioni preventive dei contenuti esistenti.',
        'Documentazione: AI_CONTEXT/08_HOSTING_NAMECHEAP_STELLAR_AUDIT.md',
      ].join(' '),
    );
    process.exitCode = 1;
  }
}
