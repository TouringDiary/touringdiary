import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { wrapperSource } from './build-server.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const release = resolve(root, 'release');
const realModules = resolve(release, 'node_modules');
const sentinel = resolve(realModules, 'express', 'package.json');

function output(result) {
  return `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
}

function fingerprint(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function optionalFingerprint(file) {
  let info;
  try {
    info = lstatSync(file);
  } catch (error) {
    if (typeof error === 'object' && error && 'code' in error && error.code === 'ENOENT') {
      return 'ASSENTE';
    }
    return 'NON_LEGIBILE';
  }
  if (info.isSymbolicLink()) {
    try {
      readlinkSync(file);
    } catch {
      return 'NON_LEGIBILE';
    }
    try {
      statSync(file);
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && error.code === 'ENOENT') {
        return 'COLLEGAMENTO_NON_VALIDO';
      }
      return 'NON_LEGIBILE';
    }
    return 'COLLEGAMENTO';
  }
  if (!info.isFile()) return 'NON_FILE';
  try {
    return fingerprint(file);
  } catch {
    return 'NON_LEGIBILE';
  }
}

const children = new Set();

function childExited(child) {
  return child.exitCode !== null || child.signalCode !== null;
}

function runNode(args, timeoutMs, execPath = process.execPath) {
  return new Promise((resolve, reject) => {
    const child = spawn(execPath, args, { cwd: copy });
    children.add(child);
    let spawned = false;
    let stdout = '';
    let stderr = '';
    if (child.stdout) {
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        stdout += chunk;
      });
    }
    if (child.stderr) {
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => {
        stderr += chunk;
      });
    }
    let settled = false;
    let timedOut = false;
    let killTimer = null;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (killTimer !== null) clearTimeout(killTimer);
      if (error) reject(error);
      else resolve(result);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
      killTimer = setTimeout(() => {
        if (childExited(child)) {
          finish(new Error('timeout: il processo figlio non è terminato nel tempo previsto'));
          return;
        }
        finish(new Error('timeout: il processo figlio è ancora attivo dopo SIGKILL'));
      }, 5000);
    }, timeoutMs);
    child.once('spawn', () => {
      spawned = true;
    });
    child.once('error', (error) => {
      const spawnFailed = !spawned && (error.syscall === 'spawn' || error.code === 'ENOENT');
      if (spawnFailed) {
        children.delete(child);
        finish(new Error(`avvio non riuscito: ${error.message}`));
        return;
      }
      if (childExited(child)) finish(new Error(`avvio non riuscito: ${error.message}`));
    });
    child.once('exit', (status, signal) => {
      if (timedOut) {
        finish(new Error('timeout: il processo figlio non è terminato nel tempo previsto'));
        return;
      }
      finish(null, { status, signal, stdout, stderr, error: undefined });
    });
  });
}

function activeChildren() {
  return [...children].filter((child) => !childExited(child));
}

function assertControlled(result, pattern) {
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 1);
  assert.match(output(result), pattern);
  assert.equal(output(result).includes('UnhandledPromiseRejection'), false);
}

function detachCopy(copy) {
  for (const child of children) {
    if (!childExited(child)) {
      return 'Pulizia non riuscita: un processo figlio è ancora attivo. La copia temporanea non è stata rimossa.';
    }
  }
  if (!copy || !existsSync(copy)) return '';
  const link = join(copy, 'node_modules');
  if (existsSync(link) || markerPresent(link)) {
    let info;
    try {
      info = lstatSync(link);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return `Pulizia non riuscita: node_modules della copia non è leggibile. ${detail}`;
    }
    if (!info.isSymbolicLink()) {
      return 'Pulizia non riuscita: node_modules della copia non è un collegamento. La copia è stata conservata e la destinazione reale non è stata toccata.';
    }
    let target;
    try {
      target = readlinkSync(link);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return `Pulizia non riuscita: destinazione del collegamento non leggibile. ${detail}`;
    }
    if (resolve(target).toLowerCase() !== resolve(realModules).toLowerCase()) {
      return 'Pulizia non riuscita: il collegamento non è quello creato dal test. Nessuna directory è stata rimossa.';
    }
    rmSync(link, { recursive: true, force: true });
    if (!existsSync(sentinel)) {
      return 'Pulizia non riuscita: la destinazione reale non è più presente dopo la rimozione del collegamento.';
    }
  }
  rmSync(copy, { recursive: true, force: true });
  if (existsSync(copy)) return 'Pulizia non riuscita: la copia temporanea è ancora presente.';
  return '';
}

function markerPresent(file) {
  try {
    lstatSync(file);
    return true;
  } catch {
    return false;
  }
}

let copy = '';
let failure = null;
let cleanupError = '';
let releaseGuard = null;

try {
  copy = mkdtempSync(join(tmpdir(), 'td-runtime-'));
  releaseGuard = {
    app: fingerprint(resolve(release, 'app.js')),
    bundle: fingerprint(resolve(release, 'server.mjs')),
    health: fingerprint(resolve(release, 'server', 'routes', 'health.routes.ts')),
    lock: fingerprint(resolve(root, 'package-lock.json')),
    modules: fingerprint(sentinel),
    env: optionalFingerprint(resolve(root, '.env')),
    releaseEnv: optionalFingerprint(resolve(release, '.env')),
  };
  assert.equal(optionalFingerprint(join(copy, 'missing-file')), 'ASSENTE');
  writeFileSync(join(copy, 'plain.txt'), 'abc');
  assert.equal(
    optionalFingerprint(join(copy, 'plain.txt')),
    createHash('sha256').update('abc').digest('hex'),
  );
  mkdirSync(join(copy, 'plain-dir'));
  assert.equal(optionalFingerprint(join(copy, 'plain-dir')), 'NON_FILE');
  const linkTarget = join(copy, 'link-target');
  mkdirSync(linkTarget);
  writeFileSync(join(linkTarget, 'keep.txt'), 'keep');
  symlinkSync(linkTarget, join(copy, 'link-ok'), 'junction');
  assert.equal(optionalFingerprint(join(copy, 'link-ok')), 'COLLEGAMENTO');
  const danglingDir = join(copy, 'dangling-dir');
  mkdirSync(danglingDir);
  symlinkSync(danglingDir, join(copy, 'link-bad'), 'junction');
  rmSync(danglingDir, { recursive: true, force: true });
  assert.equal(optionalFingerprint(join(copy, 'link-bad')), 'COLLEGAMENTO_NON_VALIDO');
  assert.equal(optionalFingerprint('nul-\0'), 'NON_LEGIBILE');
  const modulesLink = join(copy, 'node_modules');

  for (const name of ['server.mjs', 'package.json']) {
    cpSync(resolve(release, name), join(copy, name));
  }
  cpSync(resolve(release, 'server'), join(copy, 'server'), { recursive: true });
  cpSync(resolve(release, 'src'), join(copy, 'src'), { recursive: true });
  writeFileSync(join(copy, 'app.js'), wrapperSource());
  symlinkSync(realModules, modulesLink, 'junction');
  assert.equal(lstatSync(modulesLink).isSymbolicLink(), true);
  assert.equal(
    resolve(readlinkSync(modulesLink)).toLowerCase(),
    resolve(realModules).toLowerCase(),
  );

  const health = join(copy, 'server', 'routes', 'health.routes.ts');
  const originalHealth = readFileSync(health);
  writeFileSync(health, Buffer.concat([originalHealth, Buffer.from('\n')]));
  const stale = await runNode([join(copy, 'app.js')], 8000);
  assertControlled(stale, /obsoleto/);
  writeFileSync(health, originalHealth);

  const parked = `${health}.parked`;
  renameSync(health, parked);
  const missing = await runNode([join(copy, 'app.js')], 8000);
  assertControlled(missing, /manca/);
  renameSync(parked, health);

  const bundle = join(copy, 'server.mjs');
  const originalBundle = readFileSync(bundle);
  writeFileSync(bundle, '');
  const empty = await runNode([join(copy, 'app.js')], 8000);
  assertControlled(empty, /assente o vuoto/);

  writeFileSync(bundle, "throw new Error('avvio-di-prova');\n");
  const bad = await runNode([join(copy, 'app.js')], 8000);
  assertControlled(bad, /avvio non riuscito/);
  assert.match(output(bad), /avvio-di-prova/);
  writeFileSync(bundle, originalBundle);

  const wrapper = readFileSync(join(copy, 'app.js'), 'utf8');
  const code = wrapper
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');
  assert.equal(/^\s*import\s/m.test(code), false);
  assert.equal((code.match(/import\(/g) ?? []).length, 1);
  assert.equal(code.includes('listen('), false);
  assert.equal(code.includes('server.mjs assente o vuoto'), true);
  assert.equal(originalBundle.subarray(0, 7).toString('utf8'), 'import ');
  assert.equal(originalBundle.includes('listen('), true);

  const require = createRequire(join(copy, 'app.js'));
  assert.throws(
    () => require('./server.mjs'),
    (error) => error.code === 'ERR_REQUIRE_ASYNC_MODULE',
  );

  const manifest = JSON.parse(readFileSync(resolve(release, 'package.json'), 'utf8'));
  assert.equal(manifest.type, undefined);
  assert.equal(Array.isArray(manifest.dependencies), false);
  for (const [name, version] of Object.entries(manifest.dependencies)) {
    assert.equal(typeof version, 'string');
    assert.equal(version.length > 0, true);
    const installed = JSON.parse(
      readFileSync(resolve(realModules, name, 'package.json'), 'utf8'),
    ).version;
    assert.equal(installed, version, name);
  }

  assert.equal(existsSync(resolve(release, 'server', 'routes', 'health.routes.ts')), true);

  await assert.rejects(
    () => runNode(['-e', '0'], 2000, join(copy, 'node-inesistente.exe')),
    /avvio non riuscito/,
  );
  assert.equal(activeChildren().length, 0);
  await assert.rejects(() => runNode(['-e', 'setInterval(() => {}, 1000);'], 200), /timeout/);
  assert.equal(activeChildren().length, 0);
  console.log('runtime-test ok');
} catch (error) {
  failure = error;
} finally {
  cleanupError = detachCopy(copy);
}

if (releaseGuard) {
  assert.equal(fingerprint(sentinel), releaseGuard.modules);
  assert.equal(fingerprint(resolve(release, 'app.js')), releaseGuard.app);
  assert.equal(fingerprint(resolve(release, 'server.mjs')), releaseGuard.bundle);
  assert.equal(
    fingerprint(resolve(release, 'server', 'routes', 'health.routes.ts')),
    releaseGuard.health,
  );
  assert.equal(fingerprint(resolve(root, 'package-lock.json')), releaseGuard.lock);
  assert.equal(optionalFingerprint(resolve(root, '.env')), releaseGuard.env);
  assert.equal(optionalFingerprint(resolve(release, '.env')), releaseGuard.releaseEnv);
}
if (cleanupError) throw new Error(cleanupError);
assert.equal(copy === '' || existsSync(copy), false);
if (failure) throw failure;
