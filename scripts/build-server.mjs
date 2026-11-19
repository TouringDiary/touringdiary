// STRATEGIA SOSPESA — pubblicazione Via A mediante swap, snapshot e recovery.
// Esecuzione operativa non autorizzata. La strategia attualmente preferita è una copia
// indipendente del progetto, senza sostituzioni preventive dei contenuti esistenti.
// Documentazione: AI_CONTEXT/08_HOSTING_NAMECHEAP_STELLAR_AUDIT.md

import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  closeSync,
  copyFileSync,
  cpSync,
  existsSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { builtinModules } from 'node:module';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const RELEASE_DIR = resolve(root, 'release');
const STAGING_DIR = resolve(root, 'release.staging');
const PREVIOUS_DIR = resolve(root, 'release.previous');
const ROOT_BACKUP = 'app.js.backup-20261117';
const ROOT_LEFTOVERS = ['app.js', 'app.js.building', 'app.js.next', 'app.js.previous'];
const RELEASE_ARTIFACTS = ['server', 'src', 'dist', 'server.mjs', 'package.json', 'app.js'];
const SNAPSHOT_NAME = '.snapshot-complete';
const MODULES_ASIDE_NAME = '.modules-aside';
const REPLACING_NAME = '.replacing';
const COMMIT_NAME = '.publish-committed';
const PUBLICATION_ID = /^[a-f0-9]{32}$/;
const builtins = new Set(builtinModules);

function assertNotBackup(file) {
  const name = file.replaceAll('\\', '/').split('/').pop();
  if (name === ROOT_BACKUP || resolve(file) === resolve(root, ROOT_BACKUP)) {
    throw new Error('[build:server] Il backup del 17 novembre non si tocca.');
  }
}

function removePath(file, options) {
  assertNotBackup(file);
  rmSync(file, options);
}

export function assertBackupPresent() {
  const backup = resolve(root, ROOT_BACKUP);
  let info;
  try {
    info = statSync(backup);
  } catch {
    throw new Error(`[build:server] Backup assente, build interrotta: ${ROOT_BACKUP}`);
  }
  if (!info.isFile() || info.size === 0) {
    throw new Error(`[build:server] Backup assente o vuoto, build interrotta: ${ROOT_BACKUP}`);
  }
}

function isBuiltin(specifier) {
  return builtins.has(specifier) || builtins.has(specifier.replace(/^node:/, ''));
}

function packageName(specifier) {
  if (specifier.startsWith('@')) {
    const [scope, name] = specifier.split('/');
    if (!scope || !name) return specifier;
    return `${scope}/${name}`;
  }
  return specifier.split('/')[0];
}

function normalizedSource(file) {
  return readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
}

function sourceStamp(inputs) {
  /** @type {Record<string, string>} */
  const stamp = {};
  for (const file of Object.keys(inputs).sort()) {
    const normalized = file.replaceAll('\\', '/');
    if (normalized.includes('node_modules/')) continue;
    stamp[normalized] = createHash('sha256').update(normalizedSource(normalized)).digest('hex');
  }
  return stamp;
}

export function pathInside(base, file) {
  if (typeof file !== 'string' || file.length === 0 || file.includes('\0')) {
    throw new Error(`[build:server] Percorso non valido: ${String(file)}`);
  }
  const normalized = file.replaceAll('\\', '/');
  if (normalized.startsWith('/') || normalized.startsWith('//') || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error(`[build:server] Percorso assoluto non ammesso: ${file}`);
  }
  const segments = normalized.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new Error(`[build:server] Percorso del timbro non valido: ${file}`);
  }
  if (segments.includes('node_modules')) {
    throw new Error(`[build:server] Il timbro non deve includere node_modules: ${file}`);
  }
  const baseResolved = resolve(base);
  const target = resolve(baseResolved, ...segments);
  const rel = relative(baseResolved, target);
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error(`[build:server] Percorso fuori dalla directory prevista: ${file}`);
  }
  return target;
}

function stampBanner(stamp) {
  return [
    "import { createHash as __tdHash } from 'node:crypto';",
    "import { readFileSync as __tdRead } from 'node:fs';",
    "import { dirname as __tdDirname, resolve as __tdResolve } from 'node:path';",
    "import { fileURLToPath as __tdFilename } from 'node:url';",
    'const __tdRoot = __tdDirname(__tdFilename(import.meta.url));',
    'process.chdir(__tdRoot);',
    `const __tdStamp = ${JSON.stringify(stamp)};`,
    'for (const [__tdFile, __tdExpected] of Object.entries(__tdStamp)) {',
    '  let __tdActual;',
    '  try {',
    "    __tdActual = __tdHash('sha256').update(__tdRead(__tdResolve(__tdRoot, __tdFile), 'utf8').replaceAll('\\r\\n', '\\n')).digest('hex');",
    '  } catch {',
    "    console.error('[server] server.mjs non è allineato alle sorgenti: manca ' + __tdFile + '.');",
    '    process.exit(1);',
    '  }',
    '  if (__tdActual !== __tdExpected) {',
    "    console.error('[server] server.mjs è obsoleto rispetto a ' + __tdFile + '. Eseguire npm run build:server.');",
    '    process.exit(1);',
    '  }',
    '}',
  ].join('\n');
}

function outputMeta(metafile, outfile) {
  const wanted = resolve(outfile);
  for (const [key, value] of Object.entries(metafile.outputs)) {
    if (resolve(key) === wanted) return value;
  }
  throw new Error(`[build:server] Output assente dal metafile: ${outfile}`);
}

function assertBundle(metafile, outfile) {
  const output = outputMeta(metafile, outfile);
  const entry = metafile.inputs['server/production.ts'];
  if (!entry) {
    throw new Error('[build:server] server/production.ts assente dal metafile.');
  }
  const appImport = entry.imports.find((item) =>
    item.path.replaceAll('\\', '/').endsWith('server/createApp.ts'),
  );
  if (appImport?.kind !== 'dynamic-import') {
    const found = entry.imports.map((item) => `${item.path}:${item.kind}`).join(', ');
    throw new Error(
      `[build:server] createApp deve restare un import dinamico, dopo il caricamento delle variabili. Trovato: ${found}`,
    );
  }

  for (const input of Object.keys(metafile.inputs)) {
    const normalized = input.replaceAll('\\', '/');
    if (
      normalized === 'vite' ||
      normalized.includes('/node_modules/vite/') ||
      normalized.includes('/node_modules/@vitejs/')
    ) {
      throw new Error('[build:server] Il bundle di produzione include Vite.');
    }
  }

  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  const runtimeDeps = new Set(Object.keys(pkg.dependencies ?? {}));
  /** @type {Set<string>} */
  const external = new Set();
  /** @type {Set<string>} */
  const missing = new Set();
  for (const item of output.imports) {
    if (!item.external) continue;
    if (isBuiltin(item.path)) continue;
    const name = packageName(item.path);
    if (name === 'vite' || name.startsWith('@vitejs/')) {
      throw new Error('[build:server] Il bundle di produzione importa Vite.');
    }
    external.add(name);
    if (!runtimeDeps.has(name)) missing.add(name);
  }
  if (missing.size > 0) {
    throw new Error(
      `[build:server] Dipendenze runtime non dichiarate: ${[...missing].sort().join(', ')}`,
    );
  }
  return [...external].sort();
}

function lockedVersion(name) {
  const lock = JSON.parse(readFileSync(resolve(root, 'package-lock.json'), 'utf8'));
  const entry = lock.packages?.[`node_modules/${name}`];
  if (!entry || typeof entry.version !== 'string') {
    throw new Error(`[build:server] Versione assente nel lockfile: ${name}`);
  }
  return entry.version;
}

function assertDependencyMap(dependencies) {
  if (dependencies === null || typeof dependencies !== 'object' || Array.isArray(dependencies)) {
    throw new Error('[build:server] dependencies deve essere un oggetto, non un array.');
  }
  for (const [name, version] of Object.entries(dependencies)) {
    if (!/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i.test(name)) {
      throw new Error(`[build:server] Nome dipendenza non valido: ${name}`);
    }
    if (typeof version !== 'string' || version.length === 0 || version.trim() !== version) {
      throw new Error(`[build:server] Versione non valida per ${name}.`);
    }
  }
}

function sameDependencies(left, right) {
  const leftNames = Object.keys(left).sort();
  const rightNames = Object.keys(right).sort();
  if (leftNames.length !== rightNames.length) return false;
  return leftNames.every((name, index) => name === rightNames[index] && left[name] === right[name]);
}

function productionManifest(external) {
  /** @type {Record<string, string>} */
  const dependencies = {};
  for (const name of external) {
    dependencies[name] = lockedVersion(name);
  }
  assertDependencyMap(dependencies);
  return {
    name: 'touringdiary-server',
    private: true,
    engines: { node: '>=22' },
    dependencies,
  };
}

function manifestText(manifest) {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

export function wrapperSource() {
  return [
    "'use strict';",
    '',
    '// Startup CommonJS per Phusion Passenger. Non ascolta: carica il bundle ESM una sola volta.',
    "if (typeof require !== 'function' || typeof module === 'undefined' || module.exports == null) {",
    "  console.error('[server] app.js deve essere eseguito come CommonJS.');",
    '  process.exit(1);',
    '}',
    '',
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    "const bundlePath = path.join(__dirname, 'server.mjs');",
    'let bundleInfo;',
    'try {',
    '  bundleInfo = fs.statSync(bundlePath);',
    '} catch {',
    "  console.error('[server] server.mjs assente');",
    '  process.exit(1);',
    '}',
    'if (!bundleInfo.isFile() || bundleInfo.size === 0) {',
    "  console.error('[server] server.mjs assente o vuoto');",
    '  process.exit(1);',
    '}',
    '',
    "import('./server.mjs').catch((error) => {",
    '  const detail = error instanceof Error ? error.message : error;',
    "  console.error('[server] avvio non riuscito');",
    '  console.error(detail);',
    '  process.exit(1);',
    '});',
    '',
  ].join('\n');
}

function assertWrapper(source) {
  const code = source
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');
  if (/^\s*import\s/m.test(code) || /^\s*import\{/m.test(code)) {
    throw new Error('[build:server] Il wrapper non deve avere import statici.');
  }
  const calls = code.match(/import\(/g) ?? [];
  if (calls.length !== 1 || !code.includes("import('./server.mjs')")) {
    throw new Error('[build:server] Il wrapper deve importare server.mjs una sola volta.');
  }
  if (code.includes('listen(')) {
    throw new Error('[build:server] Il wrapper non deve chiamare listen().');
  }
  if (!code.includes('.catch(') || !code.includes('process.exit(1)')) {
    throw new Error('[build:server] Il wrapper deve rifiutare l’avvio e terminare il processo.');
  }
  if (!code.includes("'use strict'")) {
    throw new Error('[build:server] Il wrapper deve essere CommonJS in strict mode.');
  }
  if (!code.includes('bundleInfo.size === 0') || !code.includes('server.mjs assente o vuoto')) {
    throw new Error('[build:server] Il wrapper deve rifiutare un bundle assente o vuoto.');
  }
}

function publishSources(staging, stamp) {
  const entries = Object.entries(stamp);
  if (entries.length === 0) {
    throw new Error('[build:server] Il timbro non contiene sorgenti.');
  }
  for (const [file, expected] of entries) {
    const source = pathInside(root, file);
    const destination = pathInside(staging, file);
    mkdirSync(dirname(destination), { recursive: true });
    try {
      copyFileSync(source, destination);
    } catch {
      throw new Error(`[build:server] Sorgente del timbro assente: ${file}`);
    }
    const actual = createHash('sha256').update(normalizedSource(destination)).digest('hex');
    if (actual !== expected) {
      throw new Error(`[build:server] Copia non coincidente con il timbro: ${file}`);
    }
  }
}

function stageFrontend(staging) {
  const index = resolve(root, 'dist', 'index.html');
  if (!existsSync(index)) {
    throw new Error(
      '[build:server] dist/index.html assente. Una release completa richiede il frontend (npm run build). La release precedente non è stata sostituita.',
    );
  }
  const destination = resolve(staging, 'dist');
  cpSync(resolve(root, 'dist'), destination, { recursive: true });
  if (!existsSync(resolve(destination, 'index.html'))) {
    throw new Error('[build:server] Il frontend preparato non contiene index.html.');
  }
}

function readInstalledVersion(modulesDir, name) {
  if (typeof name !== 'string' || name.length === 0 || name.includes('\0') || name.includes('\\')) {
    return null;
  }
  const segments = name.split('/');
  if (
    segments.length === 0 ||
    segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..')
  ) {
    return null;
  }
  let current = resolve(modulesDir);
  for (const segment of segments) {
    current = resolve(current, segment);
    let info;
    try {
      info = lstatSync(current);
    } catch {
      return null;
    }
    if (info.isSymbolicLink() || !info.isDirectory()) return null;
  }
  const pkgPath = resolve(current, 'package.json');
  let pkgInfo;
  try {
    pkgInfo = lstatSync(pkgPath);
  } catch {
    return null;
  }
  if (pkgInfo.isSymbolicLink() || !pkgInfo.isFile()) return null;
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  } catch {
    return null;
  }
  return typeof pkg.version === 'string' && pkg.version.length > 0 ? pkg.version : null;
}

function runtimeMismatches(modulesDir, dependencies) {
  assertDependencyMap(dependencies);
  /** @type {string[]} */
  const mismatches = [];
  for (const [name, version] of Object.entries(dependencies)) {
    const installed = readInstalledVersion(modulesDir, name);
    if (installed !== version) {
      mismatches.push(`${name}@${installed ?? 'assente'} (atteso ${version})`);
    }
  }
  return mismatches;
}

export function decideRuntimeModules(modulesDir, dependencies) {
  let info;
  try {
    info = lstatSync(modulesDir);
  } catch (error) {
    if (typeof error === 'object' && error && 'code' in error && error.code === 'ENOENT') {
      return 'absent';
    }
    return 'reinstall';
  }
  if (info.isSymbolicLink() || !info.isDirectory()) return 'reinstall';
  return runtimeMismatches(modulesDir, dependencies).length === 0 ? 'reuse' : 'reinstall';
}

export function installRuntimeDependencies(prefix) {
  const result = spawnSync('npm install --omit=dev --ignore-scripts --no-package-lock', {
    cwd: prefix,
    stdio: 'inherit',
    shell: true,
    env: process.env,
  });
  if (result.error) {
    throw new Error(`[build:server] Installazione runtime non avviata: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(
      `[build:server] Installazione runtime fallita (codice ${result.status ?? 'nullo'}). La release precedente non è stata sostituita.`,
    );
  }
  removePath(resolve(prefix, 'package-lock.json'), { force: true });
}

function pathExists(file) {
  try {
    lstatSync(file);
    return true;
  } catch {
    return false;
  }
}

function physicalPath(dir) {
  const resolved = resolve(dir);
  const missing = [];
  let current = resolved;
  while (!pathExists(current)) {
    const parent = dirname(current);
    if (parent === current) break;
    missing.push(basename(current));
    current = parent;
  }
  let real = current;
  try {
    real = realpathSync(current);
  } catch {
    real = resolve(current);
  }
  return missing.length === 0 ? real : resolve(real, ...missing.reverse());
}

function pathsOverlap(parent, child) {
  const rel = relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function assertDisjointRoots(live, staging, previous) {
  const entries = [
    ['live', live],
    ['staging', staging],
    ['previous', previous],
  ];
  const located = entries.map(([label, dir]) => ({ label, dir, real: physicalPath(dir) }));
  for (let index = 0; index < located.length; index += 1) {
    for (let other = index + 1; other < located.length; other += 1) {
      const left = located[index];
      const right = located[other];
      if (pathsOverlap(left.real, right.real) || pathsOverlap(right.real, left.real)) {
        throw new Error(
          `[build:server] I percorsi di pubblicazione non sono disgiunti: ${left.dir} e ${right.dir}.`,
        );
      }
    }
  }
}

function assertRealAncestors(dir) {
  let current = resolve(dir);
  while (true) {
    const parent = dirname(current);
    if (parent === current) return;
    let info;
    try {
      info = lstatSync(parent);
    } catch (error) {
      const code = typeof error === 'object' && error && 'code' in error ? error.code : '';
      if (code === 'ENOENT') {
        current = parent;
        continue;
      }
      throw new Error(
        `[build:server] Componente intermedio non verificabile: ${parent}. Nessun contenuto è stato attraversato.`,
      );
    }
    if (info.isSymbolicLink()) {
      throw new Error(
        `[build:server] Componente intermedio è un collegamento: ${parent}. Nessun contenuto è stato attraversato.`,
      );
    }
    if (!info.isDirectory()) {
      throw new Error(
        `[build:server] Componente intermedio non è una directory reale: ${parent}. Nessun contenuto è stato attraversato.`,
      );
    }
    current = parent;
  }
}

function assertNotLink(dir) {
  let info;
  try {
    info = lstatSync(dir);
  } catch (error) {
    if (typeof error === 'object' && error && 'code' in error && error.code === 'ENOENT') return;
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`[build:server] Percorso non leggibile: ${dir}. ${detail}`);
  }
  if (info.isSymbolicLink()) {
    throw new Error(`[build:server] Collegamento non ammesso: ${dir}`);
  }
}

function assertRealDirectory(dir, label) {
  let info;
  try {
    info = lstatSync(dir);
  } catch {
    throw new Error(`[build:server] ${label} assente: ${dir}`);
  }
  if (info.isSymbolicLink()) {
    throw new Error(`[build:server] Collegamento non ammesso: ${dir}`);
  }
  if (!info.isDirectory()) {
    throw new Error(`[build:server] ${label} non è una directory: ${dir}`);
  }
}

function assertDirectoryAvailable(dir) {
  let info;
  try {
    info = lstatSync(dir);
  } catch (error) {
    if (typeof error === 'object' && error && 'code' in error && error.code === 'ENOENT') return;
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`[build:server] Percorso non leggibile: ${dir}. ${detail}`);
  }
  if (info.isSymbolicLink()) {
    throw new Error(`[build:server] Collegamento non ammesso: ${dir}`);
  }
  throw new Error(
    `[build:server] ${dir} è già presente. La release corrente non è stata sostituita.`,
  );
}

function assertNoEscapingLink(base, target) {
  const baseResolved = resolve(base);
  const targetResolved = resolve(target);
  const rel = relative(baseResolved, targetResolved);
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error(`[build:server] Percorso fuori dalla directory prevista: ${target}`);
  }
  let current = baseResolved;
  for (const part of rel.split(sep)) {
    current = resolve(current, part);
    let info;
    try {
      info = lstatSync(current);
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && error.code === 'ENOENT') return;
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`[build:server] Percorso non leggibile: ${current}. ${detail}`);
    }
    if (info.isSymbolicLink()) {
      throw new Error(
        `[build:server] Collegamento non ammesso: ${relative(baseResolved, current)}`,
      );
    }
  }
}

function assertFile(file, label) {
  let info;
  try {
    info = lstatSync(file);
  } catch {
    throw new Error(`[build:server] Manca ${label}.`);
  }
  if (info.isSymbolicLink() || !info.isFile()) {
    throw new Error(`[build:server] ${label} non è un file normale.`);
  }
  if (info.size === 0) throw new Error(`[build:server] ${label} è vuoto.`);
}

export function assertReleaseUsable(dir, publication) {
  const app = resolve(dir, 'app.js');
  const bundle = resolve(dir, 'server.mjs');
  const manifestFile = resolve(dir, 'package.json');
  const dist = resolve(dir, 'dist');
  const index = resolve(dist, 'index.html');
  assertFile(app, 'app.js');
  assertWrapper(readFileSync(app, 'utf8'));
  assertFile(bundle, 'server.mjs');
  const bundleText = readFileSync(bundle, 'utf8');
  if (
    !bundleText.startsWith('import ') ||
    !bundleText.includes('listen(') ||
    !bundleText.includes('createApp')
  ) {
    throw new Error('[build:server] Il bundle non è un modulo ESM avviabile.');
  }
  assertFile(manifestFile, 'package.json');
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(manifestFile, 'utf8'));
  } catch {
    throw new Error('[build:server] Il manifest di produzione non è JSON valido.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('[build:server] Il manifest di produzione non è JSON valido.');
  }
  if (Object.hasOwn(parsed, 'type')) {
    throw new Error('[build:server] Il manifest di produzione non deve dichiarare "type".');
  }
  assertDependencyMap(parsed.dependencies);
  if (publication?.dependencies) {
    assertDependencyMap(publication.dependencies);
    if (!sameDependencies(parsed.dependencies, publication.dependencies)) {
      throw new Error('[build:server] Il manifest e il marcatore di pubblicazione non coincidono.');
    }
  }
  if (publication && publication.modules !== 'absent' && !publication.dependencies) {
    throw new Error('[build:server] Pubblicazione incompleta: dipendenze assenti.');
  }
  let distInfo;
  try {
    distInfo = lstatSync(dist);
  } catch {
    throw new Error('[build:server] Manca il frontend.');
  }
  if (distInfo.isSymbolicLink() || !distInfo.isDirectory()) {
    throw new Error('[build:server] dist non è una directory.');
  }
  assertFile(index, 'dist/index.html');
  const html = readFileSync(index, 'utf8');
  if (!/<!doctype html/i.test(html) && !/<html[\s>]/i.test(html)) {
    throw new Error('[build:server] Il frontend non contiene una pagina HTML.');
  }
  if (!publication || publication.modules === 'absent') return;
  if (publication.modules !== 'reuse' && publication.modules !== 'reinstall') {
    throw new Error('[build:server] Stato dei moduli incoerente.');
  }
  const modulesDir = resolve(dir, 'node_modules');
  let modulesInfo;
  try {
    modulesInfo = lstatSync(modulesDir);
  } catch {
    throw new Error('[build:server] node_modules assente.');
  }
  if (modulesInfo.isSymbolicLink() || !modulesInfo.isDirectory()) {
    throw new Error('[build:server] node_modules non è una directory.');
  }
  const mismatches = runtimeMismatches(modulesDir, publication.dependencies);
  if (mismatches.length > 0) {
    throw new Error(
      `[build:server] Manifest e node_modules non coincidono: ${mismatches.join(', ')}`,
    );
  }
}

function renameWithRetry(from, to) {
  let lastError;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      lastError = error;
      const code = typeof error === 'object' && error && 'code' in error ? error.code : '';
      if (code !== 'EPERM' && code !== 'EBUSY') throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  throw lastError;
}

function relativeFiles(dir) {
  /** @type {string[]} */
  const files = [];
  const walk = (current, prefix) => {
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`[build:server] Directory non leggibile: ${prefix || dir}. ${detail}`);
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) {
        throw new Error(`[build:server] Collegamento non ammesso nello snapshot: ${rel}`);
      }
      if (entry.isDirectory()) walk(resolve(current, entry.name), rel);
      else if (entry.isFile()) files.push(rel.replaceAll('\\', '/'));
      else throw new Error(`[build:server] ${rel} non è un file né una directory.`);
    }
  };
  if (existsSync(dir)) walk(dir, '');
  return files;
}

function relativeDirectories(dir) {
  /** @type {string[]} */
  const directories = [];
  const walk = (current, prefix) => {
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`[build:server] Directory non leggibile: ${prefix || dir}. ${detail}`);
    }
    entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) {
        throw new Error(`[build:server] Collegamento non ammesso nello snapshot: ${rel}`);
      }
      if (entry.isDirectory()) {
        directories.push(rel.replaceAll('\\', '/'));
        walk(resolve(current, entry.name), rel);
      } else if (!entry.isFile()) {
        throw new Error(`[build:server] ${rel} non è un file né una directory.`);
      }
    }
  };
  if (existsSync(dir)) walk(dir, '');
  return directories;
}

function markerKind(file) {
  try {
    const info = lstatSync(file);
    if (info.isSymbolicLink()) return 'link';
    if (info.isDirectory()) return 'directory';
    if (!info.isFile()) return 'other';
    if (info.size === 0) return 'empty';
    return 'file';
  } catch (error) {
    if (typeof error === 'object' && error && 'code' in error && error.code === 'ENOENT') {
      return 'absent';
    }
    return 'unreadable';
  }
}

class MarkerError extends Error {
  constructor(message, createdTemp, published) {
    super(message);
    this.name = 'MarkerError';
    this.createdTemp = createdTemp;
    this.published = published;
  }
}

function writeMarker(dir, name, content) {
  if (typeof content !== 'string' || content.length === 0) {
    throw new MarkerError('[build:server] Marcatore vuoto.', false, false);
  }
  mkdirSync(dir, { recursive: true });
  const finalPath = resolve(dir, name);
  const tempPath = `${finalPath}.writing`;
  if (markerKind(finalPath) !== 'absent') {
    throw new MarkerError(`[build:server] Marcatore già presente: ${name}`, false, false);
  }
  let fd;
  try {
    fd = openSync(tempPath, 'wx');
  } catch (error) {
    if (markerKind(tempPath) !== 'absent') {
      throw new MarkerError(
        `[build:server] Marcatore temporaneo già presente: ${name}.writing`,
        false,
        false,
      );
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new MarkerError(
      `[build:server] Marcatore temporaneo non creato: ${name}.writing. ${detail}`,
      false,
      false,
    );
  }
  let writeError = null;
  try {
    writeFileSync(fd, content);
    fsyncSync(fd);
  } catch (error) {
    writeError = error;
  }
  let closeError = null;
  try {
    closeSync(fd);
  } catch (error) {
    closeError = error;
  }
  if (writeError) {
    const detail = writeError instanceof Error ? writeError.message : String(writeError);
    const closed =
      closeError === null
        ? ''
        : ` Chiusura non riuscita: ${
            closeError instanceof Error ? closeError.message : String(closeError)
          }`;
    throw new MarkerError(
      `[build:server] Marcatore temporaneo incompleto: ${name}.writing. ${detail}${closed}`,
      true,
      false,
    );
  }
  if (closeError) {
    const detail = closeError instanceof Error ? closeError.message : String(closeError);
    throw new MarkerError(
      `[build:server] Marcatore temporaneo non chiuso: ${name}.writing. ${detail}`,
      true,
      false,
    );
  }
  if (markerKind(finalPath) !== 'absent') {
    throw new MarkerError(`[build:server] Marcatore già presente: ${name}`, true, false);
  }
  // Il nome finale nasce come hard link: se esiste già, la chiamata fallisce e non lo sovrascrive.
  try {
    linkSync(tempPath, finalPath);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new MarkerError(
      `[build:server] Marcatore non pubblicato: ${name}. ${detail}`,
      true,
      false,
    );
  }
  let finalInfo;
  let tempInfo;
  try {
    finalInfo = lstatSync(finalPath);
    tempInfo = lstatSync(tempPath);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new MarkerError(
      `[build:server] Marcatore non verificabile: ${name}. ${detail}`,
      true,
      true,
    );
  }
  if (
    finalInfo.isSymbolicLink() ||
    !finalInfo.isFile() ||
    tempInfo.isSymbolicLink() ||
    !tempInfo.isFile()
  ) {
    throw new MarkerError(
      `[build:server] Marcatore non verificabile: ${name}. Gli oggetti presenti sono stati conservati.`,
      true,
      true,
    );
  }
  try {
    unlinkSync(tempPath);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new MarkerError(
      `[build:server] Marcatore temporaneo non rimosso: ${name}.writing. ${detail}`,
      true,
      true,
    );
  }
}

function markerText(dir, name) {
  const file = resolve(dir, name);
  if (markerKind(file) !== 'file') return null;
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function blankMap() {
  return Object.create(null);
}

function putEntry(map, key, value) {
  if (!validSnapshotPath(key)) {
    throw new Error(`[build:server] Percorso non ammesso nello snapshot: ${key}`);
  }
  Object.defineProperty(map, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function canonicalManifest(manifest) {
  const files = blankMap();
  for (const key of Object.keys(manifest.files).sort()) {
    const value = manifest.files[key];
    putEntry(files, key, { sha256: value.sha256, size: value.size });
  }
  return {
    files,
    directories: [...manifest.directories].sort(),
    absent: [...manifest.absent].sort(),
  };
}

function artifactNames(manifest) {
  const names = new Set(manifest.absent);
  for (const file of Object.keys(manifest.files)) names.add(file.split('/')[0]);
  for (const directory of manifest.directories) names.add(directory.split('/')[0]);
  return [...names];
}

function fileDigest(file, label) {
  let info;
  try {
    info = lstatSync(file);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`[build:server] File non leggibile: ${label}. ${detail}`);
  }
  if (info.isSymbolicLink()) {
    throw new Error(`[build:server] Collegamento non ammesso nello snapshot: ${label}`);
  }
  if (!info.isFile()) throw new Error(`[build:server] ${label} non è un file.`);
  let bytes;
  try {
    bytes = readFileSync(file);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`[build:server] File non leggibile: ${label}. ${detail}`);
  }
  if (bytes.length !== info.size) {
    throw new Error(`[build:server] Lettura incompleta: ${label}.`);
  }
  return {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    size: bytes.length,
  };
}

function fileMap(dir, name) {
  const target = resolve(dir, name);
  let info;
  try {
    info = lstatSync(target);
  } catch (error) {
    if (typeof error === 'object' && error && 'code' in error && error.code === 'ENOENT')
      return null;
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`[build:server] Artefatto non leggibile: ${name}. ${detail}`);
  }
  if (info.isSymbolicLink()) {
    throw new Error(`[build:server] Collegamento non ammesso nello snapshot: ${name}`);
  }
  if (info.isFile()) {
    const map = blankMap();
    putEntry(map, name, fileDigest(target, name));
    return map;
  }
  if (!info.isDirectory()) {
    throw new Error(`[build:server] ${name} non è un file né una directory.`);
  }
  const map = blankMap();
  for (const rel of relativeFiles(target)) {
    putEntry(map, `${name}/${rel}`, fileDigest(resolve(target, rel), `${name}/${rel}`));
  }
  return map;
}

function directoryList(dir, name) {
  const target = resolve(dir, name);
  let info;
  try {
    info = lstatSync(target);
  } catch (error) {
    if (typeof error === 'object' && error && 'code' in error && error.code === 'ENOENT') {
      return null;
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`[build:server] Artefatto non leggibile: ${name}. ${detail}`);
  }
  if (info.isSymbolicLink()) {
    throw new Error(`[build:server] Collegamento non ammesso nello snapshot: ${name}`);
  }
  if (info.isFile()) return [];
  if (!info.isDirectory()) {
    throw new Error(`[build:server] ${name} non è un file né una directory.`);
  }
  return [name, ...relativeDirectories(target).map((rel) => `${name}/${rel}`)];
}

function manifestOf(dir, names) {
  const files = blankMap();
  /** @type {string[]} */
  const directories = [];
  /** @type {string[]} */
  const absent = [];
  for (const name of names) {
    if (name === 'node_modules' || name.startsWith('.') || !validArtifactName(name)) {
      throw new Error(`[build:server] Artefatto non ammesso nello snapshot: ${name}`);
    }
    const map = fileMap(dir, name);
    const dirs = directoryList(dir, name);
    if (map === null || dirs === null) absent.push(name);
    else {
      for (const key of Object.keys(map)) putEntry(files, key, map[key]);
      for (const directory of dirs) directories.push(directory);
    }
  }
  return canonicalManifest({ files, directories, absent });
}

function validSnapshotPath(file) {
  if (typeof file !== 'string' || file.length === 0 || file.includes('\\') || file.includes('\0')) {
    return false;
  }
  if (file.startsWith('/') || file.startsWith('//') || /^[a-zA-Z]:/.test(file)) return false;
  const segments = file.split('/');
  const reserved = new Set(['__proto__', 'constructor', 'prototype']);
  return !segments.some(
    (segment) =>
      segment.length === 0 ||
      segment === '.' ||
      segment === '..' ||
      reserved.has(segment.toLowerCase()),
  );
}

function validArtifactName(name) {
  return (
    typeof name === 'string' &&
    /^[A-Za-z0-9._-]+$/.test(name) &&
    !name.startsWith('.') &&
    name.toLowerCase() !== 'node_modules' &&
    !['__proto__', 'constructor', 'prototype'].includes(name.toLowerCase())
  );
}

function assertArtifactNames(names, allowModules) {
  if (!Array.isArray(names) || names.length === 0) {
    throw new Error('[build:server] Nessun artefatto da pubblicare.');
  }
  const seen = new Set();
  for (const name of names) {
    const modules = allowModules && name === 'node_modules';
    if (!modules && !validArtifactName(name)) {
      throw new Error(`[build:server] Artefatto non ammesso nello snapshot: ${name}`);
    }
    const key = typeof name === 'string' ? name.toLowerCase() : '';
    if (seen.has(key)) {
      throw new Error(`[build:server] Artefatto duplicato: ${name}`);
    }
    seen.add(key);
  }
}

function readSnapshot(previous) {
  if (markerKind(resolve(previous, `${SNAPSHOT_NAME}.writing`)) !== 'absent') return null;
  const text = markerText(previous, SNAPSHOT_NAME);
  if (text === null) return null;
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const keys = Object.keys(parsed);
    if (
      keys.length !== 4 ||
      !keys.includes('id') ||
      !keys.includes('files') ||
      !keys.includes('directories') ||
      !keys.includes('absent')
    ) {
      return null;
    }
    if (typeof parsed.id !== 'string' || !PUBLICATION_ID.test(parsed.id)) return null;
    if (!parsed.files || typeof parsed.files !== 'object' || Array.isArray(parsed.files)) {
      return null;
    }
    if (!Array.isArray(parsed.directories) || !Array.isArray(parsed.absent)) return null;
    for (const [file, value] of Object.entries(parsed.files)) {
      if (!validSnapshotPath(file)) return null;
      if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
      const valueKeys = Object.keys(value);
      if (valueKeys.length !== 2 || !valueKeys.includes('sha256') || !valueKeys.includes('size')) {
        return null;
      }
      if (typeof value.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(value.sha256)) return null;
      if (typeof value.size !== 'number' || !Number.isInteger(value.size) || value.size < 0) {
        return null;
      }
    }
    const directoryNames = parsed.directories;
    if (!directoryNames.every((name) => typeof name === 'string' && validSnapshotPath(name))) {
      return null;
    }
    if (new Set(directoryNames).size !== directoryNames.length) return null;
    for (const directory of directoryNames) {
      if (Object.hasOwn(parsed.files, directory)) return null;
      const parent = directory.includes('/') ? directory.slice(0, directory.lastIndexOf('/')) : '';
      if (parent && !directoryNames.includes(parent)) return null;
    }
    for (const file of Object.keys(parsed.files)) {
      const parts = file.split('/');
      let prefix = '';
      for (let index = 0; index < parts.length - 1; index += 1) {
        prefix = prefix ? `${prefix}/${parts[index]}` : parts[index];
        if (!directoryNames.includes(prefix)) return null;
      }
    }
    if (!parsed.absent.every((name) => validArtifactName(name))) return null;
    for (const name of parsed.absent) {
      const overlaps =
        Object.keys(parsed.files).some((file) => file === name || file.startsWith(`${name}/`)) ||
        directoryNames.some((directory) => directory === name || directory.startsWith(`${name}/`));
      if (overlaps) return null;
    }
    return { id: parsed.id, manifest: canonicalManifest(parsed) };
  } catch {
    return null;
  }
}

function parseCommitValue(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { status: 'invalid' };
  const keys = Object.keys(parsed);
  const modulesOk =
    parsed.modules === 'absent' || parsed.modules === 'reuse' || parsed.modules === 'reinstall';
  if (!modulesOk) return { status: 'invalid' };
  if (parsed.modules === 'absent' && keys.length === 1) {
    return { status: 'ok', value: { modules: 'absent' } };
  }
  if (keys.length !== 2 || !keys.includes('modules') || !keys.includes('dependencies')) {
    return { status: 'invalid' };
  }
  try {
    assertDependencyMap(parsed.dependencies);
  } catch {
    return { status: 'invalid' };
  }
  return {
    status: 'ok',
    value: { modules: parsed.modules, dependencies: parsed.dependencies },
  };
}

function payloadWithoutId(parsed) {
  const payload = Object.create(null);
  for (const key of Object.keys(parsed)) {
    if (key !== 'id') payload[key] = parsed[key];
  }
  return payload;
}

function parseCommitFile(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { status: 'invalid' };
  const payload = parseCommitValue(payloadWithoutId(parsed));
  const id = parsed.id;
  if (typeof id !== 'string' || !PUBLICATION_ID.test(id)) {
    return payload.status === 'ok' ? { status: 'foreign' } : { status: 'invalid' };
  }
  if (payload.status !== 'ok') return { status: 'invalid' };
  return { status: 'ok', id, value: payload.value };
}

function commitDocument(id, publication) {
  if (publication.modules === 'absent') return { id, modules: 'absent' };
  return { id, modules: publication.modules, dependencies: publication.dependencies };
}

function replacingDocument(id) {
  return `replacing ${id}\n`;
}

function commitState(live) {
  const finalKind = markerKind(resolve(live, COMMIT_NAME));
  const writingKind = markerKind(resolve(live, `${COMMIT_NAME}.writing`));
  if (writingKind !== 'absent' && finalKind !== 'absent') return { status: 'invalid' };
  if (
    writingKind === 'unreadable' ||
    writingKind === 'link' ||
    writingKind === 'directory' ||
    writingKind === 'other'
  ) {
    return { status: 'invalid' };
  }
  if (writingKind === 'file' || writingKind === 'empty') return { status: 'writing' };
  if (finalKind === 'absent') return { status: 'absent' };
  if (finalKind !== 'file') return { status: 'invalid' };
  const text = markerText(live, COMMIT_NAME);
  if (text === null) return { status: 'invalid' };
  try {
    return parseCommitFile(JSON.parse(text));
  } catch {
    return { status: 'invalid' };
  }
}

function copyArtifact(name, from, to) {
  const source = resolve(from, name);
  const destination = resolve(to, name);
  assertNoEscapingLink(from, source);
  assertNoEscapingLink(to, destination);
  let info;
  try {
    info = lstatSync(source);
  } catch (error) {
    if (typeof error === 'object' && error && 'code' in error && error.code === 'ENOENT') return;
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`[build:server] Artefatto non leggibile: ${name}. ${detail}`);
  }
  if (info.isSymbolicLink()) {
    throw new Error(`[build:server] Collegamento non ammesso nello snapshot: ${name}`);
  }
  if (info.isDirectory()) {
    mkdirSync(destination, { recursive: true });
    for (const rel of relativeDirectories(source)) {
      const target = resolve(destination, rel);
      assertNoEscapingLink(destination, target);
      assertNoEscapingLink(source, resolve(source, rel));
      mkdirSync(target);
    }
    for (const rel of relativeFiles(source)) {
      const target = resolve(destination, rel);
      assertNoEscapingLink(destination, target);
      assertNoEscapingLink(source, resolve(source, rel));
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(resolve(source, rel), target);
    }
    return;
  }
  if (!info.isFile()) throw new Error(`[build:server] Artefatto non copiabile: ${name}`);
  mkdirSync(dirname(destination), { recursive: true });
  copyFileSync(source, destination);
}

export function createSnapshot(live, previous, names, occupy) {
  assertArtifactNames(names, false);
  assertRealAncestors(live);
  assertRealAncestors(previous);
  assertNotLink(live);
  assertNotLink(previous);
  if (pathsOverlap(physicalPath(live), physicalPath(previous))) {
    throw new Error(
      `[build:server] I percorsi di pubblicazione non sono disgiunti: ${live} e ${previous}.`,
    );
  }
  if (pathsOverlap(physicalPath(previous), physicalPath(live))) {
    throw new Error(
      `[build:server] I percorsi di pubblicazione non sono disgiunti: ${live} e ${previous}.`,
    );
  }
  assertNotBackup(previous);
  assertDirectoryAvailable(previous);
  for (const name of names) assertNoEscapingLink(live, resolve(live, name));
  if (occupy !== undefined) {
    if (typeof occupy !== 'function') {
      throw new Error('[build:server] Prenotazione della copia precedente non valida.');
    }
    occupy();
  }
  try {
    mkdirSync(previous);
  } catch (error) {
    const code = typeof error === 'object' && error && 'code' in error ? error.code : '';
    if (code === 'EEXIST') {
      throw new Error(
        `[build:server] ${previous} è comparsa durante la creazione. L'oggetto preesistente non è stato modificato.`,
      );
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`[build:server] Copia precedente non creata: ${previous}. ${detail}`);
  }
  for (const name of names) copyArtifact(name, live, previous);
  const expected = manifestOf(live, names);
  const copied = manifestOf(previous, names);
  if (JSON.stringify(expected) !== JSON.stringify(copied)) {
    throw new Error(
      '[build:server] Lo snapshot non coincide con la release. La release non è stata sostituita.',
    );
  }
  const id = randomBytes(16).toString('hex');
  writeMarker(
    previous,
    SNAPSHOT_NAME,
    `${JSON.stringify({ id, files: expected.files, directories: expected.directories, absent: expected.absent })}\n`,
  );
  const recorded = readSnapshot(previous);
  if (
    !recorded ||
    recorded.id !== id ||
    JSON.stringify(recorded.manifest) !== JSON.stringify(expected)
  ) {
    throw new Error('[build:server] Il marcatore dello snapshot non è leggibile.');
  }
  return { id, manifest: expected };
}

function entryKind(file) {
  try {
    const info = lstatSync(file);
    if (info.isSymbolicLink()) return 'link';
    if (info.isDirectory()) return 'directory';
    if (info.isFile()) return 'file';
    return 'other';
  } catch (error) {
    const code = typeof error === 'object' && error && 'code' in error ? error.code : '';
    if (code === 'ENOENT') return 'absent';
    return 'unreadable';
  }
}

function keepVerified(detail) {
  throw new Error(`[build:server] ${detail} Il contenuto verificato è stato conservato.`);
}

function removeVerifiedFile(rootDir, target) {
  assertNotBackup(target);
  assertNoEscapingLink(rootDir, target);
  const info = lstatSync(target);
  if (info.isSymbolicLink() || !info.isFile()) {
    keepVerified(`${relative(rootDir, target)} non è un file reale.`);
  }
  unlinkSync(target);
}

function removeVerifiedTree(rootDir, target) {
  assertNotBackup(target);
  assertNoEscapingLink(rootDir, target);
  const kind = entryKind(target);
  if (kind === 'absent') return;
  if (kind === 'file') {
    removeVerifiedFile(rootDir, target);
    return;
  }
  if (kind !== 'directory') keepVerified(`${relative(rootDir, target)} non è verificabile.`);
  relativeFiles(target);
  relativeDirectories(target);
  let entries;
  try {
    entries = readdirSync(target);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    keepVerified(`Directory non leggibile: ${target}. ${detail}`);
  }
  for (const name of entries) removeVerifiedTree(rootDir, resolve(target, name));
  const again = lstatSync(target);
  if (again.isSymbolicLink() || !again.isDirectory()) {
    keepVerified(`${relative(rootDir, target)} non è una directory reale.`);
  }
  if (readdirSync(target).length > 0) {
    keepVerified(`${relative(rootDir, target)} è cambiata durante la rimozione.`);
  }
  rmdirSync(target);
}

function replaceDirectory(source, dest) {
  // Copia progressiva, non atomica: per un intervallo la directory contiene file di due generazioni.
  // Su hosting condiviso un Passenger già avviato non rilegge questi file. Non esiste uno scambio
  // compatibile con l'avvio attuale (app.js importa server.mjs) che chiuda quella finestra.
  // La riconciliazione è progressiva: un errore ferma le operazioni successive e non rende atomica la copia.
  if (entryKind(source) !== 'directory') {
    throw new Error(
      `[build:server] Sorgente non è una directory reale: ${source}. Nessun contenuto è stato modificato.`,
    );
  }
  if (entryKind(dirname(dest)) !== 'directory') {
    throw new Error(
      `[build:server] Destinazione non verificabile: ${dest}. Nessun contenuto è stato modificato.`,
    );
  }
  assertNoEscapingLink(dirname(dest), dest);
  const sourceDirs = relativeDirectories(source);
  const sourceFiles = relativeFiles(source);
  const sourceDirSet = new Set(sourceDirs);
  const sourceFileSet = new Set(sourceFiles);
  const destKind = entryKind(dest);
  if (destKind === 'link' || destKind === 'other' || destKind === 'unreadable') {
    throw new Error(
      `[build:server] ${dest} non è una directory reale. Nessun contenuto è stato modificato.`,
    );
  }
  if (destKind === 'directory') {
    relativeFiles(dest);
    relativeDirectories(dest);
  }
  if (destKind === 'file') removeVerifiedFile(dirname(dest), dest);
  if (entryKind(dest) === 'absent') mkdirSync(dest);
  if (entryKind(dest) !== 'directory') {
    keepVerified(`${dest} non è una directory reale.`);
  }
  const orderedDirs = [...sourceDirs].sort(
    (left, right) => left.split('/').length - right.split('/').length,
  );
  for (const rel of orderedDirs) {
    const target = resolve(dest, rel);
    assertNoEscapingLink(dest, target);
    assertNoEscapingLink(source, resolve(source, rel));
    const kind = entryKind(target);
    if (kind === 'directory') continue;
    if (kind === 'absent') {
      mkdirSync(target);
      continue;
    }
    if (kind !== 'file') keepVerified(`${rel} non è una directory reale.`);
    removeVerifiedFile(dest, target);
    mkdirSync(target);
  }
  for (const rel of sourceFiles) {
    const target = resolve(dest, rel);
    const from = resolve(source, rel);
    assertNoEscapingLink(dest, target);
    assertNoEscapingLink(source, from);
    const kind = entryKind(target);
    if (kind === 'directory') removeVerifiedTree(dest, target);
    else if (kind === 'file') {
      const info = lstatSync(target);
      if (info.isSymbolicLink() || !info.isFile()) keepVerified(`${rel} non è un file reale.`);
    } else if (kind !== 'absent') keepVerified(`${rel} non è un file reale.`);
    if (entryKind(dirname(target)) !== 'directory') keepVerified(`${rel} non è verificabile.`);
    copyFileSync(from, target);
  }
  for (const rel of relativeFiles(dest)) {
    if (sourceFileSet.has(rel)) continue;
    removeVerifiedFile(dest, resolve(dest, rel));
  }
  const obsoleteDirs = relativeDirectories(dest)
    .filter((rel) => !sourceDirSet.has(rel))
    .sort((left, right) => right.split('/').length - left.split('/').length);
  for (const rel of obsoleteDirs) {
    const target = resolve(dest, rel);
    assertNoEscapingLink(dest, target);
    const info = lstatSync(target);
    if (info.isSymbolicLink() || !info.isDirectory()) {
      keepVerified(`${rel} non è una directory reale.`);
    }
    if (readdirSync(target).length > 0) keepVerified(`${rel} contiene ancora oggetti.`);
    assertNotBackup(target);
    rmdirSync(target);
  }
}

function applyEntry(name, from, to) {
  assertNotBackup(name);
  if (!validArtifactName(name)) {
    throw new Error(`[build:server] Artefatto non ammesso nello snapshot: ${name}`);
  }
  const source = resolve(from, name);
  const destination = resolve(to, name);
  assertNoEscapingLink(from, source);
  assertNoEscapingLink(to, destination);
  const sourceKind = entryKind(source);
  if (sourceKind === 'link' || sourceKind === 'other' || sourceKind === 'unreadable') {
    throw new Error(
      `[build:server] Artefatto non copiabile: ${name}. Nessun contenuto è stato modificato.`,
    );
  }
  const destKind = entryKind(destination);
  if (destKind === 'link' || destKind === 'other' || destKind === 'unreadable') {
    keepVerified(`${name} non è verificabile.`);
  }
  assertRealAncestors(to);
  const parentKind = entryKind(to);
  if (parentKind === 'link' || parentKind === 'other' || parentKind === 'unreadable') {
    throw new Error(
      `[build:server] Directory di destinazione non verificabile: ${to}. Nessun contenuto è stato modificato.`,
    );
  }
  if (parentKind === 'absent') mkdirSync(to, { recursive: true });
  if (entryKind(to) !== 'directory') {
    throw new Error(
      `[build:server] Directory di destinazione non verificabile: ${to}. Nessun contenuto è stato modificato.`,
    );
  }
  if (sourceKind === 'absent') {
    if (destKind === 'file') removeVerifiedFile(to, destination);
    else if (destKind === 'directory') removeVerifiedTree(to, destination);
    return false;
  }
  if (sourceKind === 'directory') {
    replaceDirectory(source, destination);
    return true;
  }
  if (destKind === 'directory') removeVerifiedTree(to, destination);
  const again = entryKind(destination);
  if (again === 'directory' || (again !== 'absent' && again !== 'file')) {
    keepVerified(`${name} non è un file reale.`);
  }
  copyFileSync(source, destination);
  return true;
}

function moveModules(from, to) {
  const source = resolve(from, 'node_modules');
  let info;
  try {
    info = lstatSync(source);
  } catch (error) {
    if (typeof error === 'object' && error && 'code' in error && error.code === 'ENOENT') {
      return false;
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`[build:server] node_modules non leggibile. ${detail}`);
  }
  if (info.isSymbolicLink()) {
    throw new Error('[build:server] Collegamento non ammesso: node_modules');
  }
  if (!info.isDirectory()) {
    throw new Error('[build:server] node_modules non è una directory.');
  }
  assertNoEscapingLink(from, source);
  const destination = resolve(to, 'node_modules');
  assertNoEscapingLink(to, destination);
  if (pathExists(destination)) {
    throw new Error('[build:server] node_modules di destinazione già presente.');
  }
  mkdirSync(to, { recursive: true });
  renameWithRetry(source, destination);
  return true;
}

function isModulesPath(name) {
  return name === 'node_modules' || name.startsWith('node_modules/');
}

function canonicalModules(manifest) {
  const files = blankMap();
  for (const key of Object.keys(manifest.files).sort()) {
    const value = manifest.files[key];
    putEntry(files, key, { sha256: value.sha256, size: value.size });
  }
  return { files, directories: [...manifest.directories].sort() };
}

function inventoryModules(directory) {
  if (snapshotRootKind(directory) !== 'directory') {
    throw new Error('[build:server] node_modules non è una directory reale.');
  }
  const files = blankMap();
  const directories = ['node_modules'];
  for (const rel of relativeDirectories(directory)) directories.push(`node_modules/${rel}`);
  for (const rel of relativeFiles(directory)) {
    const label = `node_modules/${rel}`;
    putEntry(files, label, fileDigest(resolve(directory, rel), label));
  }
  return canonicalModules({ files, directories });
}

function modulesAsideDocument(id, manifest) {
  return `${JSON.stringify({ id, files: manifest.files, directories: manifest.directories })}\n`;
}

function readModulesAside(previous) {
  if (markerKind(resolve(previous, `${MODULES_ASIDE_NAME}.writing`)) !== 'absent') {
    return { status: 'writing' };
  }
  const kind = markerKind(resolve(previous, MODULES_ASIDE_NAME));
  if (kind === 'absent') return { status: 'absent' };
  if (kind !== 'file') return { status: 'blocked' };
  const text = markerText(previous, MODULES_ASIDE_NAME);
  if (text === null) return { status: 'blocked' };
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { status: 'invalid' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { status: 'invalid' };
  const keys = Object.keys(parsed);
  if (
    keys.length !== 3 ||
    !keys.includes('id') ||
    !keys.includes('files') ||
    !keys.includes('directories')
  ) {
    return { status: 'invalid' };
  }
  if (typeof parsed.id !== 'string' || !PUBLICATION_ID.test(parsed.id))
    return { status: 'invalid' };
  if (!parsed.files || typeof parsed.files !== 'object' || Array.isArray(parsed.files)) {
    return { status: 'invalid' };
  }
  if (!Array.isArray(parsed.directories)) return { status: 'invalid' };
  for (const [file, value] of Object.entries(parsed.files)) {
    if (!isModulesPath(file) || file === 'node_modules' || !validSnapshotPath(file)) {
      return { status: 'invalid' };
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { status: 'invalid' };
    const valueKeys = Object.keys(value);
    if (valueKeys.length !== 2 || !valueKeys.includes('sha256') || !valueKeys.includes('size')) {
      return { status: 'invalid' };
    }
    if (typeof value.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(value.sha256)) {
      return { status: 'invalid' };
    }
    if (typeof value.size !== 'number' || !Number.isInteger(value.size) || value.size < 0) {
      return { status: 'invalid' };
    }
  }
  if (new Set(parsed.directories).size !== parsed.directories.length) return { status: 'invalid' };
  if (!parsed.directories.includes('node_modules')) return { status: 'invalid' };
  for (const directory of parsed.directories) {
    if (
      typeof directory !== 'string' ||
      !isModulesPath(directory) ||
      !validSnapshotPath(directory)
    ) {
      return { status: 'invalid' };
    }
    if (Object.hasOwn(parsed.files, directory)) return { status: 'invalid' };
    const parent = directory.includes('/') ? directory.slice(0, directory.lastIndexOf('/')) : '';
    if (parent && !parsed.directories.includes(parent)) return { status: 'invalid' };
  }
  for (const file of Object.keys(parsed.files)) {
    const parts = file.split('/');
    let prefix = '';
    for (let index = 0; index < parts.length - 1; index += 1) {
      prefix = prefix ? `${prefix}/${parts[index]}` : parts[index];
      if (!parsed.directories.includes(prefix)) return { status: 'invalid' };
    }
  }
  const manifest = canonicalModules(parsed);
  if (text !== modulesAsideDocument(parsed.id, manifest)) return { status: 'invalid' };
  return { status: 'ok', id: parsed.id, manifest, text };
}

function requireOwnedModules(previous, publicationId, found) {
  const aside = readModulesAside(previous);
  const moduleFiles = Object.keys(found.files).filter(isModulesPath);
  const moduleDirs = found.directories.filter(isModulesPath);
  const asideListed = Object.hasOwn(found.files, MODULES_ASIDE_NAME);
  if (aside.status === 'writing' || aside.status === 'blocked' || aside.status === 'invalid') {
    keepPrevious('I moduli spostati non hanno una proprietà dimostrabile.');
  }
  if (aside.status === 'absent') {
    if (moduleFiles.length > 0 || moduleDirs.length > 0 || asideListed) {
      keepPrevious('node_modules senza proprietà dimostrabile.');
    }
    return null;
  }
  if (aside.id !== publicationId) {
    keepPrevious('Identificatore dei moduli spostati non coincidente.');
  }
  if (!asideListed) keepPrevious('Marcatore dei moduli spostati assente.');
  const expectedFiles = Object.keys(aside.manifest.files);
  const missing = expectedFiles.filter((name) => !Object.hasOwn(found.files, name));
  const extra = moduleFiles.filter((name) => !Object.hasOwn(aside.manifest.files, name));
  if (missing.length > 0 || extra.length > 0) {
    keepPrevious('node_modules non coincide con il contenuto spostato.');
  }
  for (const name of expectedFiles) {
    const wanted = aside.manifest.files[name];
    const actual = found.files[name];
    if (wanted.sha256 !== actual.sha256 || wanted.size !== actual.size) {
      keepPrevious(`Contenuto dei moduli diverso: ${name}.`);
    }
  }
  const missingDirs = aside.manifest.directories.filter((dir) => !moduleDirs.includes(dir));
  const extraDirs = moduleDirs.filter((dir) => !aside.manifest.directories.includes(dir));
  if (missingDirs.length > 0 || extraDirs.length > 0) {
    keepPrevious('Directory dei moduli non coincidenti.');
  }
  return aside;
}

function restoreOwnedModules(previous, live, publicationId) {
  const found = listPrevious(previous);
  const aside = requireOwnedModules(previous, publicationId, found);
  if (!aside) return false;
  const destination = resolve(live, 'node_modules');
  if (snapshotRootKind(destination) !== 'absent') {
    throw new Error(
      `[build:server] node_modules presente sia in ${live} sia in ${previous}. Nessun file è stato cancellato. Nessun marcatore è stato cancellato. La copia precedente è stata conservata.`,
    );
  }
  const source = resolve(previous, 'node_modules');
  const again = inventoryModules(source);
  if (JSON.stringify(again) !== JSON.stringify(aside.manifest)) {
    keepPrevious('I moduli spostati sono cambiati prima del ripristino.');
  }
  moveModules(previous, live);
  const restored = inventoryModules(destination);
  if (JSON.stringify(restored) !== JSON.stringify(aside.manifest)) {
    keepPrevious('Il ripristino dei moduli non coincide.');
  }
  if (snapshotRootKind(source) !== 'absent') {
    keepPrevious('node_modules è ancora nella copia precedente.');
  }
  const asidePath = resolve(previous, MODULES_ASIDE_NAME);
  if (markerKind(asidePath) !== 'file') {
    keepPrevious('Marcatore dei moduli non eliminabile.');
  }
  const text = markerText(previous, MODULES_ASIDE_NAME);
  if (text !== aside.text) keepPrevious('Marcatore dei moduli cambiato prima della rimozione.');
  unlinkSync(asidePath);
  return true;
}

function removeOwnedModules(previous, publicationId) {
  const found = listPrevious(previous);
  const aside = requireOwnedModules(previous, publicationId, found);
  if (!aside) return;
  for (const rel of Object.keys(aside.manifest.files)) {
    const target = resolve(previous, rel);
    assertSnapshotEntry(previous, rel, 'file');
    let digest;
    try {
      digest = fileDigest(target, rel);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      keepPrevious(`Modulo non più verificabile: ${rel}. ${detail}`);
    }
    const wanted = aside.manifest.files[rel];
    if (!wanted || digest.sha256 !== wanted.sha256 || digest.size !== wanted.size) {
      keepPrevious(`Contenuto dei moduli diverso: ${rel}.`);
    }
    assertSnapshotEntry(previous, rel, 'file');
    removePath(target, { force: true });
  }
  const left = listPrevious(previous);
  const moduleFiles = Object.keys(left.files).filter(isModulesPath);
  if (moduleFiles.length > 0) keepPrevious('I moduli sono cambiati durante la rimozione.');
  const moduleDirs = left.directories.filter(isModulesPath);
  const missingDirs = aside.manifest.directories.filter((dir) => !moduleDirs.includes(dir));
  const extraDirs = moduleDirs.filter((dir) => !aside.manifest.directories.includes(dir));
  if (missingDirs.length > 0 || extraDirs.length > 0) {
    keepPrevious('Directory dei moduli cambiate durante la rimozione.');
  }
  removeSnapshotDirectories(previous, aside.manifest.directories);
  if (snapshotRootKind(resolve(previous, 'node_modules')) !== 'absent') {
    keepPrevious('node_modules è ancora nella copia precedente.');
  }
  const asidePath = resolve(previous, MODULES_ASIDE_NAME);
  if (markerKind(asidePath) !== 'file') {
    keepPrevious('Marcatore dei moduli non eliminabile.');
  }
  const text = markerText(previous, MODULES_ASIDE_NAME);
  if (text !== aside.text) keepPrevious('Marcatore dei moduli cambiato prima della rimozione.');
  unlinkSync(asidePath);
}

function markerFile(kind) {
  return kind === 'file' || kind === 'empty';
}

function removeMarker(dir, name) {
  const file = resolve(dir, name);
  const rel = relative(resolve(dir), file);
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error(`[build:server] Marcatore fuori dalla directory prevista: ${name}`);
  }
  const kind = markerKind(file);
  if (kind === 'absent') return;
  if (!markerFile(kind)) {
    throw new Error(
      `[build:server] Marcatore non eliminabile: ${name} non è un file normale. È stato conservato.`,
    );
  }
  removePath(file, { force: true });
}

function markerAccepted(dir, name, expected, allowPartial) {
  const kind = markerKind(resolve(dir, name));
  if (kind === 'absent') return { state: 'absent', text: '' };
  if (!markerFile(kind)) return { state: 'blocked', text: '' };
  const text = markerText(dir, name);
  if (text === null || text.length === 0) return { state: 'blocked', text: '' };
  if (text === expected) return { state: 'exact', text };
  if (allowPartial && expected.startsWith(text)) return { state: 'partial', text };
  return { state: 'changed', text };
}

function removeOwnedMarkers(dir, specs) {
  const approved = [];
  for (const spec of specs) {
    const found = markerAccepted(dir, spec.name, spec.text, spec.name.endsWith('.writing'));
    if (found.state === 'absent') continue;
    if (found.state !== 'exact' && found.state !== 'partial') {
      throw new Error(
        `[build:server] Marcatore non eliminabile: ${spec.name} non corrisponde alla pubblicazione. È stato conservato.`,
      );
    }
    approved.push({ name: spec.name, text: found.text, expected: spec.text });
  }
  for (const spec of approved) {
    const again = markerAccepted(dir, spec.name, spec.expected, spec.name.endsWith('.writing'));
    if ((again.state !== 'exact' && again.state !== 'partial') || again.text !== spec.text) {
      throw new Error(
        `[build:server] Marcatore non eliminabile: ${spec.name} è cambiato prima della cancellazione. È stato conservato.`,
      );
    }
    removeMarker(dir, spec.name);
  }
}

function replacingPhase(live) {
  const writing = markerKind(resolve(live, `${REPLACING_NAME}.writing`));
  const finalKind = markerKind(resolve(live, REPLACING_NAME));
  if (writing === 'unreadable' || finalKind === 'unreadable') return 'unreadable';
  if (writing !== 'absent' && finalKind !== 'absent') return 'conflict';
  if (writing === 'link' || writing === 'directory' || writing === 'other') return 'blocked';
  if (
    finalKind === 'link' ||
    finalKind === 'directory' ||
    finalKind === 'other' ||
    finalKind === 'empty'
  ) {
    return 'blocked';
  }
  if (writing === 'file' || writing === 'empty') return 'writing';
  if (finalKind === 'file') return 'started';
  return 'absent';
}

function restoreFiles(live, previous, manifest) {
  assertSnapshotRoot(previous);
  for (const rel of Object.keys(manifest.files)) assertSnapshotEntry(previous, rel, 'file');
  for (const rel of manifest.directories) assertSnapshotEntry(previous, rel, 'directory');
  for (const name of artifactNames(manifest)) {
    if (manifest.absent.includes(name)) {
      const destination = resolve(live, name);
      assertNoEscapingLink(live, destination);
      const kind = entryKind(destination);
      if (kind === 'file') removeVerifiedFile(live, destination);
      else if (kind === 'directory') removeVerifiedTree(live, destination);
      else if (kind !== 'absent') keepVerified(`${name} non è verificabile.`);
      continue;
    }
    applyEntry(name, previous, live);
  }
  const directories = [...manifest.directories].sort(
    (left, right) => left.split('/').length - right.split('/').length,
  );
  for (const rel of directories) {
    const destination = resolve(live, rel);
    assertNoEscapingLink(live, destination);
    const kind = snapshotRootKind(destination);
    if (kind === 'absent') {
      mkdirSync(destination);
      continue;
    }
    if (kind !== 'directory') {
      throw new Error(
        `[build:server] Il ripristino non coincide con lo snapshot. Lo snapshot non è stato cancellato.`,
      );
    }
  }
  if (JSON.stringify(manifestOf(live, artifactNames(manifest))) !== JSON.stringify(manifest)) {
    throw new Error(
      '[build:server] Il ripristino non coincide con lo snapshot. Lo snapshot non è stato cancellato.',
    );
  }
}

function replacingPaths(live) {
  return {
    writing: resolve(live, `${REPLACING_NAME}.writing`),
    final: resolve(live, REPLACING_NAME),
  };
}

function assertReplacingAvailable(live) {
  const paths = replacingPaths(live);
  const writing = markerKind(paths.writing);
  const finalKind = markerKind(paths.final);
  if (writing === 'absent' && finalKind === 'absent') return;
  const name = writing !== 'absent' ? `${REPLACING_NAME}.writing` : REPLACING_NAME;
  throw new MarkerError(
    `[build:server] Marcatore già presente: ${name}. La release non è stata sostituita.`,
    false,
    false,
  );
}

function keepPrevious(detail) {
  throw new Error(`[build:server] ${detail} La copia precedente è stata conservata.`);
}

function snapshotRootKind(previous) {
  try {
    const info = lstatSync(previous);
    if (info.isSymbolicLink()) return 'link';
    if (info.isDirectory()) return 'directory';
    return 'other';
  } catch (error) {
    const code = typeof error === 'object' && error && 'code' in error ? error.code : '';
    if (code === 'ENOENT') return 'absent';
    return 'unreadable';
  }
}

function assertSnapshotRoot(previous) {
  assertRealAncestors(previous);
  const kind = snapshotRootKind(previous);
  if (kind === 'directory') return;
  if (kind === 'link') {
    keepPrevious('La copia precedente è un collegamento e non è stata attraversata.');
  }
  if (kind === 'unreadable') keepPrevious('La copia precedente non è verificabile.');
  keepPrevious('La copia precedente non è una directory reale.');
}

function assertInsideDirectory(root, target) {
  const rel = relative(resolve(root), resolve(target));
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    keepPrevious(`Percorso fuori dalla copia precedente: ${target}.`);
  }
}

function assertSnapshotEntry(previous, rel, kind) {
  assertSnapshotRoot(previous);
  const parts = rel.split('/');
  let current = resolve(previous);
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (!part || part === '.' || part === '..') {
      keepPrevious(`Percorso non ammesso nella copia precedente: ${rel}.`);
    }
    current = resolve(current, part);
    assertInsideDirectory(previous, current);
    let info;
    try {
      info = lstatSync(current);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      keepPrevious(`Percorso non verificabile: ${rel}. ${detail}`);
    }
    if (info.isSymbolicLink()) {
      keepPrevious(`Collegamento non ammesso nella copia precedente: ${rel}.`);
    }
    const last = index === parts.length - 1;
    if (last && kind === 'file') {
      if (!info.isFile()) keepPrevious(`Oggetto non ammesso nella copia precedente: ${rel}.`);
      continue;
    }
    if (!info.isDirectory()) {
      keepPrevious(`Directory intermedia non reale nella copia precedente: ${rel}.`);
    }
  }
}

function listPrevious(previous) {
  assertSnapshotRoot(previous);
  const files = blankMap();
  /** @type {string[]} */
  const directories = [];
  const walk = (current, prefix) => {
    let currentInfo;
    try {
      currentInfo = lstatSync(current);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      keepPrevious(`Directory non verificabile: ${prefix || previous}. ${detail}`);
    }
    if (currentInfo.isSymbolicLink() || !currentInfo.isDirectory()) {
      keepPrevious(`Directory non reale: ${prefix || previous}.`);
    }
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      keepPrevious(`Directory non leggibile: ${prefix || previous}. ${detail}`);
    }
    entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = resolve(current, entry.name);
      assertInsideDirectory(previous, full);
      let info;
      try {
        info = lstatSync(full);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        keepPrevious(`Oggetto non leggibile: ${rel}. ${detail}`);
      }
      if (info.isSymbolicLink()) {
        keepPrevious(`Collegamento non ammesso nella copia precedente: ${rel}.`);
      }
      if (info.isDirectory()) {
        directories.push(rel.replaceAll('\\', '/'));
        walk(full, rel);
        continue;
      }
      if (!info.isFile()) keepPrevious(`Oggetto non ammesso nella copia precedente: ${rel}.`);
      if (prefix === '' && entry.name === SNAPSHOT_NAME) continue;
      const normalized = rel.replaceAll('\\', '/');
      if (!validSnapshotPath(normalized)) {
        keepPrevious(`Oggetto non ammesso nella copia precedente: ${rel}.`);
      }
      let digest;
      try {
        digest = fileDigest(full, rel);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        keepPrevious(`File non verificabile: ${rel}. ${detail}`);
      }
      if (!digest) keepPrevious(`File non verificabile: ${rel}.`);
      putEntry(files, normalized, digest);
    }
  };
  walk(previous, '');
  return { files, directories };
}

function assertPreviousIntact(previous, publicationId) {
  assertSnapshotRoot(previous);
  if (markerKind(resolve(previous, `${SNAPSHOT_NAME}.writing`)) !== 'absent') {
    keepPrevious('Marcatore .snapshot-complete.writing ancora presente.');
  }
  if (markerKind(resolve(previous, SNAPSHOT_NAME)) !== 'file') {
    keepPrevious('Marcatore .snapshot-complete assente o non valido.');
  }
  const recorded = readSnapshot(previous);
  if (!recorded) keepPrevious('Marcatore .snapshot-complete non valido.');
  if (recorded.id !== publicationId) {
    keepPrevious('Identificatore della pubblicazione non coincidente.');
  }
  const found = listPrevious(previous);
  requireOwnedModules(previous, publicationId, found);
  const contentFiles = blankMap();
  for (const name of Object.keys(found.files)) {
    if (isModulesPath(name) || name === MODULES_ASIDE_NAME) continue;
    putEntry(contentFiles, name, found.files[name]);
  }
  const contentDirs = found.directories.filter((dir) => !isModulesPath(dir));
  const expected = recorded.manifest;
  const expectedNames = Object.keys(expected.files);
  const foundNames = Object.keys(contentFiles);
  const missing = expectedNames.filter((name) => !Object.hasOwn(found.files, name));
  const extra = foundNames.filter((name) => !Object.hasOwn(expected.files, name));
  if (missing.length > 0) {
    keepPrevious(`File mancanti nella copia precedente: ${missing.join(', ')}.`);
  }
  if (extra.length > 0) {
    keepPrevious(`File aggiuntivi nella copia precedente: ${extra.join(', ')}.`);
  }
  for (const name of expectedNames) {
    const wanted = expected.files[name];
    const actual = contentFiles[name];
    if (!actual || wanted.sha256 !== actual.sha256 || wanted.size !== actual.size) {
      keepPrevious(`Contenuto diverso nella copia precedente: ${name}.`);
    }
  }
  for (const name of expected.absent) {
    const present =
      Object.hasOwn(contentFiles, name) ||
      foundNames.some((file) => file.startsWith(`${name}/`)) ||
      contentDirs.some((directory) => directory === name || directory.startsWith(`${name}/`));
    if (present) keepPrevious(`File aggiuntivi nella copia precedente: ${name}.`);
  }
  const missingDirs = expected.directories.filter((dir) => !contentDirs.includes(dir));
  const extraDirs = contentDirs.filter((dir) => !expected.directories.includes(dir));
  if (missingDirs.length > 0) {
    keepPrevious(`Directory mancanti nella copia precedente: ${missingDirs.join(', ')}.`);
  }
  if (extraDirs.length > 0) {
    keepPrevious(`Directory estranea nella copia precedente: ${extraDirs.join(', ')}.`);
  }
  return recorded;
}

function snapshotStillOwned(previous, recorded, publicationId) {
  assertSnapshotRoot(previous);
  if (readSnapshot(previous)?.id !== publicationId) {
    keepPrevious('Marcatore .snapshot-complete non più verificabile.');
  }
  const left = listPrevious(previous);
  requireOwnedModules(previous, publicationId, left);
  const stray = Object.keys(left.files).filter(
    (name) => !isModulesPath(name) && name !== MODULES_ASIDE_NAME,
  );
  if (stray.length > 0) keepPrevious('La copia precedente è cambiata durante la rimozione.');
  const contentDirs = left.directories.filter((dir) => !isModulesPath(dir));
  const expectedDirs = recorded.manifest.directories;
  const missingDirs = expectedDirs.filter((dir) => !contentDirs.includes(dir));
  const extraDirs = contentDirs.filter((dir) => !expectedDirs.includes(dir));
  if (missingDirs.length > 0 || extraDirs.length > 0) {
    keepPrevious('La copia precedente è cambiata durante la rimozione.');
  }
}

function removeSnapshotDirectories(previous, directories) {
  const ordered = [...directories].sort(
    (left, right) => right.split('/').length - left.split('/').length,
  );
  for (const rel of ordered) {
    assertSnapshotEntry(previous, rel, 'directory');
    const target = resolve(previous, rel);
    let info;
    try {
      info = lstatSync(target);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      keepPrevious(`Directory non verificabile durante la rimozione. ${detail}`);
    }
    if (info.isSymbolicLink() || !info.isDirectory()) {
      keepPrevious('Oggetto comparso durante la rimozione.');
    }
    let entries;
    try {
      entries = readdirSync(target);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      keepPrevious(`Directory non leggibile durante la rimozione. ${detail}`);
    }
    if (entries.length > 0) keepPrevious('Oggetto comparso durante la rimozione.');
    try {
      rmdirSync(target);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      keepPrevious(`Directory non rimossa. ${detail}`);
    }
  }
}

function snapshotMarkerOnly(previous, publicationId) {
  assertSnapshotRoot(previous);
  assertSnapshotEntry(previous, SNAPSHOT_NAME, 'file');
  if (readSnapshot(previous)?.id !== publicationId) {
    keepPrevious('Marcatore .snapshot-complete non più verificabile.');
  }
  const left = listPrevious(previous);
  if (Object.keys(left.files).length > 0 || left.directories.length > 0) {
    keepPrevious('La copia precedente è cambiata durante la rimozione.');
  }
}

function removeVerifiedSnapshot(previous, publicationId, duringCleanup) {
  // Verifica e cancellazione non sono atomiche. Un collegamento o un file comparso nell'intervallo
  // interrompe la rimozione e conserva ciò che resta, senza attraversare la destinazione.
  assertSnapshotRoot(previous);
  assertPreviousIntact(previous, publicationId);
  const recorded = readSnapshot(previous);
  if (!recorded || recorded.id !== publicationId) {
    keepPrevious('Marcatore .snapshot-complete non più verificabile.');
  }
  for (const rel of Object.keys(recorded.manifest.files)) {
    const target = resolve(previous, rel);
    assertSnapshotEntry(previous, rel, 'file');
    let digest;
    try {
      digest = fileDigest(target, rel);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      keepPrevious(`File non più verificabile: ${rel}. ${detail}`);
    }
    const wanted = recorded.manifest.files[rel];
    if (!wanted || digest.sha256 !== wanted.sha256 || digest.size !== wanted.size) {
      keepPrevious(`Contenuto diverso nella copia precedente: ${rel}.`);
    }
    assertSnapshotEntry(previous, rel, 'file');
    removePath(target, { force: true });
  }
  snapshotStillOwned(previous, recorded, publicationId);
  if (duringCleanup !== undefined) {
    if (typeof duringCleanup !== 'function') {
      keepPrevious('Interruzione della pulizia non valida.');
    }
    duringCleanup();
  }
  snapshotStillOwned(previous, recorded, publicationId);
  removeSnapshotDirectories(previous, recorded.manifest.directories);
  removeOwnedModules(previous, publicationId);
  snapshotMarkerOnly(previous, publicationId);
  unlinkSync(resolve(previous, SNAPSHOT_NAME));
  let rootInfo;
  try {
    rootInfo = lstatSync(previous);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    keepPrevious(`Directory non verificabile durante la rimozione. ${detail}`);
  }
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
    keepPrevious('Oggetto comparso durante la rimozione.');
  }
  let rootEntries;
  try {
    rootEntries = readdirSync(previous);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    keepPrevious(`Directory non leggibile durante la rimozione. ${detail}`);
  }
  if (rootEntries.length > 0) keepPrevious('Oggetto comparso durante la rimozione.');
  try {
    rmdirSync(previous);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    keepPrevious(`Directory non rimossa. ${detail}`);
  }
}

export function abandonOwnedSnapshot(previous, live, manifest) {
  if (snapshotRootKind(previous) === 'absent') return;
  assertSnapshotRoot(previous);
  const names = artifactNames(manifest);
  if (!releaseMatches(live, names, manifest)) {
    throw new Error(
      `[build:server] Snapshot conservato: ${live} non coincide più. Nessun marcatore è stato cancellato.`,
    );
  }
  const recorded = readSnapshot(previous);
  if (!recorded || JSON.stringify(recorded.manifest) !== JSON.stringify(manifest)) {
    throw new Error(
      '[build:server] Snapshot conservato: il marcatore non è verificabile. Nessun marcatore è stato cancellato.',
    );
  }
  try {
    assertPreviousIntact(previous, recorded.id);
    removeVerifiedSnapshot(previous, recorded.id);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`${detail} Nessun marcatore è stato cancellato.`);
  }
}

function preserveForeignReplacing(previous, live, manifest, error) {
  const created = error instanceof MarkerError && error.createdTemp === true;
  const published = error instanceof MarkerError && error.published === true;
  const finalKind = markerKind(replacingPaths(live).final);
  if (published) return;
  if (created && finalKind === 'absent') {
    const tempKind = markerKind(replacingPaths(live).writing);
    if (markerFile(tempKind)) {
      try {
        removeMarker(live, `${REPLACING_NAME}.writing`);
      } catch (cleanupError) {
        const primary = error instanceof Error ? error.message : String(error);
        const secondary =
          cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
        throw new Error(`${primary}\n${secondary}`);
      }
    }
    try {
      abandonOwnedSnapshot(previous, live, manifest);
    } catch (cleanupError) {
      const primary = error instanceof Error ? error.message : String(error);
      const secondary = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
      throw new Error(`${primary}\n${secondary}`);
    }
    return;
  }
  try {
    abandonOwnedSnapshot(previous, live, manifest);
  } catch (cleanupError) {
    const primary = error instanceof Error ? error.message : String(error);
    const secondary = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
    throw new Error(`${primary}\n${secondary}`);
  }
  if (!created || finalKind === 'absent') return;
  const tempKind = markerKind(replacingPaths(live).writing);
  if (!markerFile(tempKind)) return;
  try {
    removeMarker(live, `${REPLACING_NAME}.writing`);
  } catch (cleanupError) {
    const primary = error instanceof Error ? error.message : String(error);
    const secondary = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
    throw new Error(`${primary}\n${secondary}`);
  }
}

function commitMatches(live, id, text) {
  const state = commitState(live);
  const replacing = replacingIdentity(live, REPLACING_NAME);
  return (
    state.status === 'ok' &&
    state.id === id &&
    markerText(live, COMMIT_NAME) === text &&
    replacing.state === 'owned' &&
    replacing.id === id &&
    markerText(live, REPLACING_NAME) === replacingDocument(id)
  );
}

export function swapRelease({
  live,
  staging,
  previous,
  names,
  verify,
  publication,
  duringCleanup,
}) {
  // La rinomina di release/ su questo computer restituisce EPERM finché la cartella è aperta.
  // La pubblicazione non è atomica: copia i file e resta mista finché il commit non è scritto.
  // .replacing.writing non significa che la sostituzione sia iniziata: lo diventa solo il file .replacing.
  assertArtifactNames(names, true);
  assertDisjointRoots(live, staging, previous);
  assertRealAncestors(live);
  assertRealAncestors(staging);
  assertRealAncestors(previous);
  assertNotLink(live);
  assertRealDirectory(staging, 'Staging');
  assertDirectoryAvailable(previous);
  if (typeof verify !== 'function') {
    throw new Error('[build:server] Verifica della release assente.');
  }
  mkdirSync(live, { recursive: true });
  const fileNames = names.filter((name) => name !== 'node_modules');
  const replaceModules = names.includes('node_modules');
  const commitTemp = resolve(live, `${COMMIT_NAME}.writing`);
  const commitFinal = resolve(live, COMMIT_NAME);
  const commitTempBefore = markerKind(commitTemp);
  const commitFinalBefore = markerKind(commitFinal);
  assertReplacingAvailable(live);
  const snapshot = createSnapshot(live, previous, fileNames);
  const manifest = snapshot.manifest;
  try {
    assertReplacingAvailable(live);
    writeMarker(live, REPLACING_NAME, replacingDocument(snapshot.id));
  } catch (error) {
    preserveForeignReplacing(previous, live, manifest, error);
    throw error;
  }

  let modulesAside = false;
  let modulesManifest = null;
  let modulesIncoming = false;
  let commitSealed = false;
  let commitText = '';
  const replacingText = replacingDocument(snapshot.id);
  try {
    if (replaceModules) {
      const liveModules = resolve(live, 'node_modules');
      const liveKind = snapshotRootKind(liveModules);
      if (liveKind === 'directory') {
        modulesManifest = inventoryModules(liveModules);
        moveModules(live, previous);
        try {
          const copied = inventoryModules(resolve(previous, 'node_modules'));
          if (JSON.stringify(modulesManifest) !== JSON.stringify(copied)) {
            throw new Error(
              '[build:server] I moduli spostati non coincidono. Il contenuto è stato conservato.',
            );
          }
          writeMarker(previous, MODULES_ASIDE_NAME, modulesAsideDocument(snapshot.id, copied));
          const recordedAside = readModulesAside(previous);
          if (
            recordedAside.status !== 'ok' ||
            recordedAside.id !== snapshot.id ||
            JSON.stringify(recordedAside.manifest) !== JSON.stringify(copied)
          ) {
            throw new Error(
              '[build:server] Marcatore dei moduli non verificabile. Il contenuto è stato conservato.',
            );
          }
          modulesAside = true;
        } catch (error) {
          const asideKind = snapshotRootKind(resolve(previous, 'node_modules'));
          if (
            snapshotRootKind(liveModules) === 'absent' &&
            asideKind === 'directory' &&
            JSON.stringify(inventoryModules(resolve(previous, 'node_modules'))) ===
              JSON.stringify(modulesManifest)
          ) {
            moveModules(previous, live);
          }
          throw error;
        }
      } else if (liveKind !== 'absent') {
        throw new Error('[build:server] node_modules non è una directory reale.');
      }
      modulesIncoming = moveModules(staging, live);
    }
    for (const name of fileNames) applyEntry(name, staging, live);
    const commitValue = publication ?? { modules: 'absent' };
    if (parseCommitValue(commitValue).status !== 'ok') {
      throw new Error('[build:server] Pubblicazione incoerente: marcatore di commit rifiutato.');
    }
    commitText = `${JSON.stringify(commitDocument(snapshot.id, commitValue))}\n`;
    verify(live);
    writeMarker(live, COMMIT_NAME, commitText);
    commitSealed = true;
    if (!commitMatches(live, snapshot.id, commitText)) {
      throw new Error(
        '[build:server] Il marcatore di commit non appartiene a questa pubblicazione.',
      );
    }
    verify(live);
  } catch (error) {
    try {
      if (modulesIncoming) {
        if (snapshotRootKind(resolve(staging, 'node_modules')) !== 'absent') {
          throw new Error(
            `[build:server] node_modules di destinazione già presente. Nessuno dei due alberi è stato cancellato.`,
          );
        }
        moveModules(live, staging);
      } else if (
        snapshotRootKind(resolve(live, 'node_modules')) === 'directory' &&
        snapshotRootKind(resolve(previous, 'node_modules')) === 'directory'
      ) {
        throw new Error(
          `[build:server] node_modules presente sia in ${live} sia in ${previous}. Nessuno dei due alberi è stato cancellato.`,
        );
      }
      if (modulesAside) restoreOwnedModules(previous, live, snapshot.id);
      restoreFiles(live, previous, manifest);
      const specs = [{ name: REPLACING_NAME, text: replacingText }];
      if (commitSealed && commitFinalBefore === 'absent') {
        specs.push({ name: COMMIT_NAME, text: commitText });
      }
      const commitTempNow = markerKind(commitTemp);
      const commitFinalNow = markerKind(commitFinal);
      if (
        !commitSealed &&
        commitTempBefore === 'absent' &&
        commitFinalNow === 'absent' &&
        markerFile(commitTempNow)
      ) {
        specs.push({ name: `${COMMIT_NAME}.writing`, text: commitText });
      }
      removeOwnedMarkers(live, specs);
      const preexisting =
        commitTempBefore !== 'absent' ||
        commitFinalBefore !== 'absent' ||
        (!commitSealed && commitFinalNow !== 'absent');
      if (!preexisting) {
        assertNotBackup(previous);
        removeVerifiedSnapshot(previous, snapshot.id);
      }
    } catch (rollbackError) {
      throw new Error(
        `${error instanceof Error ? error.message : error}\n[build:server] Pubblicazione fallita e ripristino incompleto. Controllare ${previous}. ${rollbackError instanceof Error ? rollbackError.message : rollbackError}`,
      );
    }
    throw error;
  }

  if (!commitMatches(live, snapshot.id, commitText)) {
    throw new Error(
      '[build:server] I marcatori non appartengono più a questa pubblicazione. La copia precedente è stata conservata. Nessun marcatore è stato cancellato.',
    );
  }
  const previousKind = snapshotRootKind(previous);
  if (previousKind !== 'directory' && previousKind !== 'absent') {
    throw new Error(
      `[build:server] ${previous} non è una directory reale. La copia precedente è stata conservata. Nessun marcatore è stato cancellato.`,
    );
  }
  assertNotBackup(previous);
  try {
    if (previousKind === 'directory') {
      removeVerifiedSnapshot(previous, snapshot.id, duringCleanup);
    }
    if (!commitMatches(live, snapshot.id, commitText)) {
      throw new Error(
        '[build:server] I marcatori sono cambiati prima della rimozione. Nessun marcatore è stato cancellato.',
      );
    }
    removeOwnedMarkers(live, [
      { name: REPLACING_NAME, text: replacingText },
      { name: COMMIT_NAME, text: commitText },
    ]);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `[build:server] La nuova release è già verificata e non viene annullata. Nessun marcatore è stato cancellato. ${detail}`,
    );
  }
}

function refuseCommit(live, previous) {
  const kept =
    snapshotRootKind(previous) === 'absent'
      ? `${live} non è stato modificato`
      : `${live} e ${previous} non sono stati modificati`;
  throw new Error(
    `[build:server] Marcatore .publish-committed incompleto o incoerente. ${kept}. Controllare la release attiva prima di rimuovere qualunque copia.`,
  );
}

function refuseKept(live, previous, detail) {
  const kept =
    snapshotRootKind(previous) === 'absent'
      ? `${live} non è stato modificato`
      : `${live} e ${previous} non sono stati modificati`;
  throw new Error(`[build:server] ${detail} ${kept}. Nessun marcatore è stato cancellato.`);
}

function releaseMatches(live, names, manifest) {
  return JSON.stringify(manifestOf(live, names)) === JSON.stringify(manifest);
}

function replacingIdentity(dir, name) {
  const kind = markerKind(resolve(dir, name));
  if (kind === 'absent') return { state: 'absent' };
  if (kind !== 'file') return { state: 'blocked' };
  const text = markerText(dir, name);
  if (text === null) return { state: 'blocked' };
  const matched = /^replacing ([a-f0-9]{32})\n$/.exec(text);
  if (!matched) return { state: 'foreign' };
  return { state: 'owned', id: matched[1] };
}

function commitIdentity(dir, name) {
  const kind = markerKind(resolve(dir, name));
  if (kind === 'absent') return { state: 'absent' };
  if (kind !== 'file') return { state: 'blocked' };
  const text = markerText(dir, name);
  if (text === null) return { state: 'blocked' };
  try {
    const parsed = parseCommitFile(JSON.parse(text));
    if (parsed.status === 'ok') return { state: 'owned', id: parsed.id, value: parsed.value };
    if (parsed.status === 'foreign') return { state: 'foreign' };
    return { state: 'invalid' };
  } catch {
    return { state: 'invalid' };
  }
}

function unownedMarker(live, previous) {
  refuseKept(
    live,
    previous,
    'Un marcatore non appartiene a questa pubblicazione oppure la sua proprietà non è dimostrabile.',
  );
}

function samePublication(snapshotId, identities) {
  const present = identities.filter((identity) => identity.state !== 'absent');
  if (present.some((identity) => identity.state !== 'owned')) return false;
  if (present.length === 0) return true;
  const id = present[0].id;
  if (present.some((identity) => identity.id !== id)) return false;
  return snapshotId === null || snapshotId === id;
}

export function recoverInterruptedPublish({
  live = RELEASE_DIR,
  previous = PREVIOUS_DIR,
  duringCleanup,
} = {}) {
  assertRealAncestors(live);
  assertRealAncestors(previous);
  const rootKind = snapshotRootKind(previous);
  if (rootKind === 'link' || rootKind === 'other' || rootKind === 'unreadable') {
    throw new Error(
      `[build:server] ${previous} non è una directory reale. La copia precedente è stata conservata. Nessun marcatore è stato cancellato.`,
    );
  }
  const phase = replacingPhase(live);
  const committed = commitState(live);
  if (phase === 'unreadable' || phase === 'conflict' || phase === 'blocked') {
    refuseKept(
      live,
      previous,
      '.replacing non è un file normale oppure la sua scrittura è incoerente.',
    );
  }
  if (phase === 'writing' && committed.status !== 'absent') {
    refuseKept(
      live,
      previous,
      'Scrittura di .replacing.writing interrotta insieme a un altro marcatore.',
    );
  }
  if (committed.status === 'invalid') refuseCommit(live, previous);
  if (committed.status === 'foreign') unownedMarker(live, previous);
  if (committed.status === 'writing' && rootKind === 'absent') {
    throw new Error(
      `[build:server] Scrittura di .publish-committed.writing interrotta e snapshot assente. Nessun file di ${live} è stato cancellato.`,
    );
  }

  if (rootKind === 'absent') {
    if (committed.status === 'ok') {
      const replacing = replacingIdentity(live, REPLACING_NAME);
      const commitText = markerText(live, COMMIT_NAME);
      const replacingText = replacingDocument(committed.id);
      if (
        replacing.state !== 'owned' ||
        replacing.id !== committed.id ||
        commitText === null ||
        markerText(live, REPLACING_NAME) !== replacingText
      ) {
        unownedMarker(live, previous);
      }
      assertReleaseUsable(live, committed.value);
      removeOwnedMarkers(live, [
        { name: COMMIT_NAME, text: commitText },
        { name: REPLACING_NAME, text: replacingText },
      ]);
      return;
    }
    if (phase === 'writing') {
      throw new Error(
        `[build:server] Scrittura di .replacing.writing interrotta e snapshot assente. Nessun file di ${live} è stato cancellato.`,
      );
    }
    if (phase === 'started') {
      throw new Error(
        `[build:server] Sostituzione interrotta e snapshot assente. Nessun file di ${live} è stato cancellato.`,
      );
    }
    return;
  }

  if (committed.status === 'ok') {
    const replacing = replacingIdentity(live, REPLACING_NAME);
    if (
      replacing.state !== 'absent' &&
      (replacing.state !== 'owned' || replacing.id !== committed.id)
    ) {
      unownedMarker(live, previous);
    }
    try {
      assertPreviousIntact(previous, committed.id);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`${detail} Nessun marcatore è stato cancellato.`);
    }
    try {
      assertReleaseUsable(live, committed.value);
    } catch (error) {
      throw new Error(
        `${error instanceof Error ? error.message : error}\n[build:server] La pubblicazione risulta conclusa ma la release non è più verificabile. ${previous} non è stato cancellato.`,
      );
    }
    const commitText = markerText(live, COMMIT_NAME);
    if (commitText === null) unownedMarker(live, previous);
    const specs = [{ name: COMMIT_NAME, text: commitText }];
    if (replacing.state === 'owned') {
      const replacingText = replacingDocument(committed.id);
      if (markerText(live, REPLACING_NAME) !== replacingText) unownedMarker(live, previous);
      specs.push({ name: REPLACING_NAME, text: replacingText });
    }
    try {
      removeVerifiedSnapshot(previous, committed.id, duringCleanup);
      removeOwnedMarkers(live, specs);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`${detail} Nessun marcatore è stato cancellato.`);
    }
    console.log('[build:server] Rimossa la copia precedente di una pubblicazione già verificata.');
    return;
  }

  assertSnapshotRoot(previous);
  const recorded = readSnapshot(previous);
  if (!recorded) {
    const writing = markerKind(resolve(previous, `${SNAPSHOT_NAME}.writing`)) !== 'absent';
    throw new Error(
      writing
        ? `[build:server] Snapshot incompleto in ${previous}: .snapshot-complete.writing è ancora presente. ${live} non è stato modificato e nessun marcatore è stato cancellato.`
        : `[build:server] Snapshot incompleto in ${previous}. ${live} non è stato modificato da questo recupero. Controllare che ${live} sia integra e solo dopo rimuovere lo snapshot incompleto.`,
    );
  }
  const manifest = recorded.manifest;
  const names = artifactNames(manifest);
  try {
    assertPreviousIntact(previous, recorded.id);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `${detail} Lo snapshot non coincide. Nessun file è stato cancellato. Nessun marcatore è stato cancellato.`,
    );
  }

  if (phase === 'writing') {
    const writing = replacingIdentity(live, `${REPLACING_NAME}.writing`);
    const commitWriting = commitIdentity(live, `${COMMIT_NAME}.writing`);
    if (
      !samePublication(recorded.id, [writing, commitWriting]) ||
      writing.state !== 'owned' ||
      writing.id !== recorded.id
    ) {
      unownedMarker(live, previous);
    }
    if (!releaseMatches(live, names, manifest)) {
      throw new Error(
        `[build:server] Scrittura di .replacing.writing interrotta e ${live} non coincide con lo snapshot. Nessun file è stato cancellato.`,
      );
    }
    const writingText = replacingDocument(recorded.id);
    if (markerText(live, `${REPLACING_NAME}.writing`) !== writingText)
      unownedMarker(live, previous);
    assertNotBackup(previous);
    restoreOwnedModules(previous, live, recorded.id);
    removeVerifiedSnapshot(previous, recorded.id);
    removeOwnedMarkers(live, [{ name: `${REPLACING_NAME}.writing`, text: writingText }]);
    console.log(
      '[build:server] Rimossa la scrittura interrotta di .replacing: la release coincideva con lo snapshot.',
    );
    return;
  }

  if (phase !== 'started') {
    if (committed.status === 'writing') {
      throw new Error(
        `[build:server] .publish-committed.writing è presente ma la sostituzione non risulta iniziata. ${live} e ${previous} non sono stati modificati. Nessun marcatore è stato cancellato.`,
      );
    }
    if (!releaseMatches(live, names, manifest)) {
      throw new Error(
        `[build:server] Lo snapshot è completo ma ${live} non coincide e la sostituzione non risulta iniziata. Nessun file è stato cancellato.`,
      );
    }
    assertNotBackup(previous);
    restoreOwnedModules(previous, live, recorded.id);
    removeVerifiedSnapshot(previous, recorded.id);
    console.log(
      '[build:server] Rimosso uno snapshot completo: la release non era stata sostituita.',
    );
    return;
  }

  const replacing = replacingIdentity(live, REPLACING_NAME);
  const commitWriting = commitIdentity(live, `${COMMIT_NAME}.writing`);
  if (
    !samePublication(recorded.id, [replacing, commitWriting]) ||
    replacing.state !== 'owned' ||
    replacing.id !== recorded.id
  ) {
    unownedMarker(live, previous);
  }
  restoreOwnedModules(previous, live, recorded.id);
  restoreFiles(live, previous, manifest);
  const specs = [{ name: REPLACING_NAME, text: replacingDocument(recorded.id) }];
  if (commitWriting.state === 'owned' && commitWriting.id === recorded.id) {
    const writingText = markerText(live, `${COMMIT_NAME}.writing`);
    if (writingText === null) unownedMarker(live, previous);
    specs.push({ name: `${COMMIT_NAME}.writing`, text: writingText });
  }
  removeVerifiedSnapshot(previous, recorded.id);
  removeOwnedMarkers(live, specs);
  console.log('[build:server] Ripristinata la release dallo snapshot completo.');
}

function removeStaleRootBundle() {
  assertBackupPresent();
  for (const leftover of ROOT_LEFTOVERS) {
    assertNotBackup(leftover);
    removePath(resolve(root, leftover), { force: true });
  }
}

function isDirectExecution() {
  const entry = process.argv[1];
  if (!entry) return false;
  return resolve(entry).toLowerCase() === resolve(fileURLToPath(import.meta.url)).toLowerCase();
}

async function buildServer() {
  // entryPoints e il timbro usano percorsi relativi alla working directory.
  // È indipendente da process.chdir(__tdRoot) generato dentro server.mjs.
  process.chdir(root);
  assertBackupPresent();
  assertDisjointRoots(RELEASE_DIR, STAGING_DIR, PREVIOUS_DIR);
  recoverInterruptedPublish();
  if (existsSync(STAGING_DIR)) removePath(STAGING_DIR, { recursive: true, force: true });
  mkdirSync(STAGING_DIR, { recursive: true });

  try {
    const building = resolve(STAGING_DIR, 'server.mjs.building');
    const result = await esbuild.build({
      entryPoints: ['server/production.ts'],
      outfile: building,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      packages: 'external',
      legalComments: 'none',
      metafile: true,
      logLevel: 'info',
      banner: {
        js: [
          '// TouringDiary — bundle ESM di produzione (server.mjs).',
          '// Non è lo startup di Passenger. Generato da npm run build:server. Non modificare a mano.',
        ].join('\n'),
      },
    });
    if (!result.metafile) throw new Error('[build:server] Metafile assente.');

    const external = assertBundle(result.metafile, building);
    const stamp = sourceStamp(result.metafile.inputs);
    const body = readFileSync(building, 'utf8');
    if (!body.includes('createApp') || !body.includes('listen(')) {
      throw new Error('[build:server] Il bundle temporaneo non contiene createApp e listen().');
    }
    const bundle = resolve(STAGING_DIR, 'server.mjs');
    writeFileSync(bundle, `${stampBanner(stamp)}\n${body}`);
    removePath(building, { force: true });
    const stagedBundle = readFileSync(bundle, 'utf8');
    if (!stagedBundle.startsWith('import ') || statSync(bundle).size === 0) {
      throw new Error('[build:server] Il bundle pronto non è un modulo ESM.');
    }

    publishSources(STAGING_DIR, stamp);
    stageFrontend(STAGING_DIR);

    const manifest = productionManifest(external);
    if (Object.hasOwn(manifest, 'type')) {
      throw new Error('[build:server] Il manifest di produzione non deve dichiarare "type".');
    }
    const manifestFile = resolve(STAGING_DIR, 'package.json');
    writeFileSync(manifestFile, manifestText(manifest));
    const wrapper = wrapperSource();
    assertWrapper(wrapper);
    writeFileSync(resolve(STAGING_DIR, 'app.js'), wrapper);

    const modulesDir = resolve(RELEASE_DIR, 'node_modules');
    const action = decideRuntimeModules(modulesDir, manifest.dependencies);
    if (action === 'reinstall') {
      const mismatches = runtimeMismatches(modulesDir, manifest.dependencies);
      console.log(
        `[build:server] Dipendenze installate diverse dal lockfile: ${mismatches.join(', ')}. Installazione nel solo staging.`,
      );
      installRuntimeDependencies(STAGING_DIR);
      writeFileSync(manifestFile, manifestText(manifest));
      const still = runtimeMismatches(resolve(STAGING_DIR, 'node_modules'), manifest.dependencies);
      if (still.length > 0) {
        throw new Error(
          `[build:server] Dopo l’installazione i moduli non coincidono: ${still.join(', ')}`,
        );
      }
    }

    const names = [...RELEASE_ARTIFACTS];
    if (action === 'reinstall') names.unshift('node_modules');

    const publication = { modules: action, dependencies: manifest.dependencies };
    swapRelease({
      live: RELEASE_DIR,
      staging: STAGING_DIR,
      previous: PREVIOUS_DIR,
      names,
      publication,
      verify(live) {
        assertReleaseUsable(live, publication);
      },
    });
    if (existsSync(STAGING_DIR)) removePath(STAGING_DIR, { recursive: true, force: true });

    removeStaleRootBundle();
    const moduleNote =
      action === 'reuse'
        ? 'node_modules conservato, versioni già allineate'
        : action === 'reinstall'
          ? 'node_modules reinstallato nello staging prima della sostituzione'
          : 'node_modules assente: installazione non eseguita';
    console.log(
      `[build:server] release/server.mjs pronto. Timbro: ${Object.keys(stamp).length}. Dipendenze esterne: ${external.join(', ')}`,
    );
    console.log(
      `[build:server] release/app.js è il wrapper CommonJS. Frontend incluso. ${moduleNote}.`,
    );
  } catch (error) {
    if (existsSync(STAGING_DIR) && !existsSync(PREVIOUS_DIR)) {
      removePath(STAGING_DIR, { recursive: true, force: true });
    }
    throw error;
  }
}

function operationalExecutionAuthorized() {
  return false;
}

if (isDirectExecution()) {
  if (operationalExecutionAuthorized()) {
    try {
      await buildServer();
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    }
  } else {
    console.error(
      [
        '[build:server] STRATEGIA SOSPESA. Esecuzione operativa non autorizzata.',
        'La strategia attualmente preferita è una copia indipendente del progetto,',
        'senza sostituzioni preventive dei contenuti esistenti.',
        'Documentazione: AI_CONTEXT/08_HOSTING_NAMECHEAP_STELLAR_AUDIT.md',
      ].join(' '),
    );
    process.exitCode = 1;
  }
}
