// STRATEGIA SOSPESA — modulo di supporto della pubblicazione Via A (swap, snapshot, recovery).
// Esecuzione operativa non autorizzata. L'importazione è consentita per analisi e futura
// rivalutazione. Non usare questi moduli per riattivare autonomamente la strategia.
// Strategia attualmente preferita: copia indipendente del progetto, senza sostituzioni
// preventive dei contenuti esistenti.
// Documentazione: AI_CONTEXT/08_HOSTING_NAMECHEAP_STELLAR_AUDIT.md

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  watch,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  decideRuntimeModules,
  installRuntimeDependencies,
  wrapperSource,
} from '../build-server.mjs';

export const OBSERVE_MS = 15000;
export const EXIT_MS = 5000;
export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const children = new Set();
export const startupErrors = new WeakMap();

export function exited(child) {
  return child.exitCode !== null || child.signalCode !== null;
}

function isStartupError(error) {
  return (
    typeof error === 'object' &&
    error !== null &&
    (('syscall' in error && error.syscall === 'spawn') ||
      ('code' in error && error.code === 'ENOENT'))
  );
}

function childErrorDetail(error) {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const { message } = error;
    if (typeof message === 'string') return message;
  }
  return String(error);
}

function handleChildError(child, error, rejectSettled) {
  const detail = childErrorDetail(error);
  if (isStartupError(error)) {
    startupErrors.set(child, error);
    rejectSettled(new Error(`avvio non riuscito: ${detail}`));
    return;
  }
  if (!exited(child)) rejectSettled(new Error(`segnale non consegnato: ${detail}`));
}

export function spawnTracked(args, execPath = process.execPath) {
  const child = spawn(execPath, args, { stdio: 'ignore' });
  children.add(child);
  child.once('error', (error) => {
    if (isStartupError(error)) startupErrors.set(child, error);
  });
  return child;
}

export function startupFailure(child) {
  const error = startupErrors.get(child);
  if (!error) return null;
  return new Error(`avvio non riuscito: ${error.message}`);
}

export function childAlive(child) {
  return !exited(child) && !startupErrors.has(child);
}

export function stopChild(child) {
  return new Promise((resolvePromise) => {
    let settled = false;
    const onError = () => {
      // Consuma l'evento: un segnale non consegnato non marca il processo come terminato.
    };
    const finish = (dead) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.off('exit', onExit);
      child.off('error', onError);
      resolvePromise(dead);
    };
    const onExit = () => finish(true);
    const timer = setTimeout(() => finish(exited(child)), EXIT_MS);
    child.on('error', onError);
    child.on('exit', onExit);
    if (exited(child)) {
      finish(true);
      return;
    }
    child.kill('SIGKILL');
    if (exited(child)) finish(true);
  });
}

export async function terminateChildren() {
  const pending = [...children].filter((child) => childAlive(child));
  const results = await Promise.all(pending.map((child) => stopChild(child)));
  if (results.some((dead) => !dead) || pending.some((child) => !exited(child))) {
    throw new Error(
      'pulizia annullata: un processo figlio è ancora attivo dopo SIGKILL. La directory temporanea è stata conservata.',
    );
  }
}

export function writeTree(dir, label, count) {
  mkdirSync(join(dir, 'server'), { recursive: true });
  writeFileSync(join(dir, 'app.js'), label);
  writeFileSync(join(dir, 'empty.txt'), '');
  for (let index = 0; index < count; index += 1) {
    writeFileSync(join(dir, 'server', `file-${index}.txt`), `${label}-${index}\n`);
  }
}

export function snapshotId(previous) {
  return JSON.parse(readFileSync(join(previous, '.snapshot-complete'), 'utf8')).id;
}

export function ownedReplacing(id) {
  return `replacing ${id}\n`;
}

export function ownedCommit(id) {
  return `${JSON.stringify({ id, modules: 'absent' })}\n`;
}

export function writingBelongs(previous, writing, kind) {
  try {
    const id = snapshotId(previous);
    const body = readFileSync(writing, 'utf8');
    if (kind === 'replacing') return body === ownedReplacing(id);
    const parsed = JSON.parse(body);
    return parsed.id === id && parsed.modules === 'absent';
  } catch {
    return false;
  }
}

export function treeManifest(dir) {
  const files = Object.create(null);
  const walk = (current, prefix) => {
    if (!existsSync(current)) return;
    const entries = readdirSync(current, { withFileTypes: true }).sort((left, right) =>
      left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
    );
    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = join(current, entry.name);
      if (entry.isSymbolicLink()) {
        Object.defineProperty(files, rel, {
          value: `link:${readlinkSync(full)}`,
          enumerable: true,
          writable: true,
          configurable: true,
        });
        continue;
      }
      if (entry.isDirectory()) walk(full, rel);
      else if (entry.isFile()) {
        const bytes = readFileSync(full);
        const hash = createHash('sha256').update(bytes).digest('hex');
        Object.defineProperty(files, rel, {
          value: `${hash}:${bytes.length}`,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      } else throw new Error(`Tipo di file non confrontabile: ${rel}`);
    }
  };
  walk(dir, '');
  return files;
}

export function assertSameTree(dir, expected, label) {
  const actual = treeManifest(dir);
  const missing = Object.keys(expected)
    .filter((key) => !Object.hasOwn(actual, key))
    .sort();
  const extra = Object.keys(actual)
    .filter((key) => !Object.hasOwn(expected, key))
    .sort();
  assert.deepEqual(missing, [], `${label} mancanti: ${missing.join(', ')}`);
  assert.deepEqual(extra, [], `${label} aggiuntivi: ${extra.join(', ')}`);
  for (const key of Object.keys(expected)) {
    assert.equal(actual[key], expected[key], `${label} ${key}`);
  }
}

export function waitFor(child, seen, timeoutMs = OBSERVE_MS) {
  const early = startupFailure(child);
  if (early) return Promise.reject(early);
  return new Promise((resolvePromise, reject) => {
    let settled = false;
    let timedOut = false;
    const onError = (error) => handleChildError(child, error, rejectSettled);
    const cleanup = () => {
      clearInterval(poll);
      clearTimeout(timer);
      child.off('error', onError);
    };
    const finish = (killed) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolvePromise(killed);
    };
    const rejectSettled = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      cleanup();
      stopChild(child).then((dead) => {
        if (!dead || !exited(child)) {
          rejectSettled(new Error('timeout: il processo figlio è ancora attivo dopo SIGKILL'));
          return;
        }
        rejectSettled(new Error('timeout in attesa della finestra di interruzione'));
      });
    }, timeoutMs);
    const poll = setInterval(() => {
      if (settled || timedOut) return;
      if (exited(child)) {
        finish(false);
        return;
      }
      if (!seen()) return;
      const delivered = child.kill('SIGKILL');
      if (!delivered && !exited(child)) {
        rejectSettled(new Error('SIGKILL non consegnato'));
        return;
      }
      finish(true);
    }, 5);
    child.once('error', onError);
  });
}

export function writeUsable(dir, label) {
  mkdirSync(join(dir, 'dist'), { recursive: true });
  mkdirSync(join(dir, 'payload'), { recursive: true });
  writeFileSync(join(dir, 'app.js'), wrapperSource());
  cpSync(resolve(root, 'release', 'server.mjs'), join(dir, 'server.mjs'));
  cpSync(resolve(root, 'release', 'package.json'), join(dir, 'package.json'));
  writeFileSync(join(dir, 'dist', 'index.html'), '<!doctype html><html></html>\n');
  writeFileSync(join(dir, 'payload', 'note.txt'), `${label}\n`);
}

export function countFiles(dir) {
  if (!existsSync(dir)) return 0;
  let count = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || !existsSync(current)) continue;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) count += 1;
    }
  }
  return count;
}

export function countDirectories(dir) {
  if (!existsSync(dir)) return 0;
  let count = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      return -1;
    }
    for (const entry of entries) {
      const full = join(current, entry.name);
      let info;
      try {
        info = lstatSync(full);
      } catch {
        return -1;
      }
      if (info.isSymbolicLink()) return -1;
      if (info.isDirectory()) {
        count += 1;
        stack.push(full);
      }
    }
  }
  return count;
}

export function waitForSpin(child, seen, timeoutMs = OBSERVE_MS) {
  const early = startupFailure(child);
  if (early) return Promise.reject(early);
  return new Promise((resolvePromise, reject) => {
    let settled = false;
    let timedOut = false;
    const onError = (error) => handleChildError(child, error, rejectSettled);
    const cleanup = () => {
      clearInterval(poll);
      clearTimeout(timer);
      child.off('error', onError);
    };
    const finish = (killed) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolvePromise(killed);
    };
    const rejectSettled = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      cleanup();
      stopChild(child).then((dead) => {
        if (!dead || !exited(child)) {
          rejectSettled(new Error('timeout: il processo figlio è ancora attivo dopo SIGKILL'));
          return;
        }
        rejectSettled(new Error('timeout in attesa della finestra di interruzione'));
      });
    }, timeoutMs);
    const poll = setInterval(() => {
      if (settled || timedOut) return;
      if (exited(child)) {
        finish(false);
        return;
      }
      if (!seen()) return;
      const delivered = child.kill('SIGKILL');
      if (!delivered && !exited(child)) {
        rejectSettled(new Error('SIGKILL non consegnato'));
        return;
      }
      finish(true);
    }, 1);
    child.once('error', onError);
  });
}

export function waitForCleanup(
  child,
  previous,
  commit,
  fullCount,
  timeoutMs = OBSERVE_MS,
  fullDirectories,
) {
  const early = startupFailure(child);
  if (early) return Promise.reject(early);
  return new Promise((resolvePromise, reject) => {
    let settled = false;
    let timedOut = false;
    let watcher = null;
    let poll = null;
    let killRequested = false;
    const closeWatcher = () => {
      if (!watcher) return;
      watcher.close();
      watcher = null;
    };
    const stopPoll = () => {
      if (poll === null) return;
      clearInterval(poll);
      poll = null;
    };
    const onError = (error) => handleChildError(child, error, rejectSettled);
    const onExit = () => {
      if (settled || timedOut) return;
      finish(classifyFinal());
    };
    const releaseError = () => child.off('error', onError);
    const releaseExit = () => child.off('exit', onExit);
    const finish = (outcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stopPoll();
      closeWatcher();
      releaseError();
      releaseExit();
      resolvePromise(outcome);
    };
    const rejectSettled = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stopPoll();
      closeWatcher();
      releaseError();
      releaseExit();
      reject(error);
    };
    const treeState = () => {
      if (!existsSync(commit)) return 'no-commit';
      if (!existsSync(previous)) return 'gone';
      const files = countFiles(previous);
      const directories = countDirectories(previous);
      const filesPartial = files < fullCount;
      const directoriesPartial =
        typeof fullDirectories === 'number' && (directories < 0 || directories < fullDirectories);
      if (filesPartial || directoriesPartial || directories < 0) return 'partial';
      return 'intact';
    };
    const classifyFinal = () => {
      const state = treeState();
      if (state === 'no-commit') return 'not-entered';
      if (state === 'gone') return 'completed';
      if (state === 'intact') return 'exited-before-deletion';
      return killRequested ? 'interrupted' : 'exited-during-cleanup';
    };
    const killNow = () => {
      if (killRequested || settled || timedOut) return;
      killRequested = true;
      const delivered = child.kill('SIGKILL');
      if (!delivered && !exited(child)) rejectSettled(new Error('SIGKILL non consegnato'));
    };
    const observe = () => {
      if (settled || timedOut || exited(child) || killRequested) return;
      if (treeState() === 'partial') killNow();
    };
    const arm = () => {
      if (watcher || settled || timedOut || !existsSync(commit) || !existsSync(previous)) return;
      try {
        let accept = false;
        watcher = watch(previous, { recursive: true, persistent: false }, () => {
          if (!accept || settled || timedOut) return;
          observe();
        });
        accept = true;
      } catch {
        watcher = null;
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stopPoll();
      closeWatcher();
      releaseError();
      releaseExit();
      stopChild(child).then((dead) => {
        if (!dead || !exited(child)) {
          rejectSettled(new Error('timeout: il processo figlio è ancora attivo dopo SIGKILL'));
          return;
        }
        rejectSettled(new Error('timeout in attesa della pulizia'));
      });
    }, timeoutMs);
    child.on('error', onError);
    child.on('exit', onExit);
    if (exited(child)) {
      onExit();
      return;
    }
    poll = setInterval(() => {
      if (settled || timedOut) return;
      if (exited(child)) {
        finish(classifyFinal());
        return;
      }
      observe();
      if (!settled && existsSync(commit) && existsSync(previous)) arm();
    }, 15);
    poll.unref();
  });
}

export function waitExit(child, timeoutMs = EXIT_MS) {
  const early = startupFailure(child);
  if (early) return Promise.reject(early);
  return new Promise((resolvePromise, reject) => {
    let settled = false;
    let timedOut = false;
    const onError = (error) => handleChildError(child, error, rejectSettled);
    const onExit = () => {
      if (settled || timedOut) return;
      settled = true;
      clearTimeout(timer);
      releaseError();
      releaseExit();
      resolvePromise();
    };
    const releaseError = () => child.off('error', onError);
    const releaseExit = () => child.off('exit', onExit);
    const timer = setTimeout(() => {
      timedOut = true;
      releaseError();
      releaseExit();
      stopChild(child).then((dead) => {
        if (settled) return;
        settled = true;
        if (!dead || !exited(child)) {
          reject(new Error('timeout: il processo figlio è ancora attivo dopo SIGKILL'));
          return;
        }
        reject(new Error('timeout: il processo figlio non è terminato nel tempo previsto'));
      });
    }, timeoutMs);
    const rejectSettled = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      releaseError();
      releaseExit();
      reject(error);
    };
    child.on('exit', onExit);
    child.on('error', onError);
    if (exited(child)) onExit();
  });
}

export async function runInstall() {
  const base = mkdtempSync(join(tmpdir(), 'td-swap-install-'));
  const lockBefore = createHash('sha256')
    .update(readFileSync(resolve(root, 'package-lock.json')))
    .digest('hex');
  try {
    const installDir = join(base, 'install');
    mkdirSync(join(installDir, 'node_modules', 'cors'), { recursive: true });
    writeFileSync(
      join(installDir, 'node_modules', 'cors', 'package.json'),
      JSON.stringify({ version: '9.9.9' }),
    );
    writeFileSync(
      join(installDir, 'package.json'),
      `${JSON.stringify({ private: true, dependencies: { cors: '2.8.6' } }, null, 2)}\n`,
    );
    assert.equal(
      decideRuntimeModules(join(installDir, 'node_modules'), { cors: '2.8.6' }),
      'reinstall',
    );
    installRuntimeDependencies(installDir);
    const installed = JSON.parse(
      readFileSync(join(installDir, 'node_modules', 'cors', 'package.json'), 'utf8'),
    ).version;
    assert.equal(installed, '2.8.6');
    assert.equal(
      decideRuntimeModules(join(installDir, 'node_modules'), { cors: '2.8.6' }),
      'reuse',
    );
    assert.equal(existsSync(join(installDir, 'package-lock.json')), false);
    const lockAfter = createHash('sha256')
      .update(readFileSync(resolve(root, 'package-lock.json')))
      .digest('hex');
    assert.equal(lockAfter, lockBefore);
    console.log('swap-install ok');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}
