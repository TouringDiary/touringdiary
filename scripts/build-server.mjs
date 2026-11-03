import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

const OUTFILE = 'app.js';
const TEMP_FILE = 'app.js.building';
const NEXT_FILE = 'app.js.next';
const PREVIOUS_FILE = 'app.js.previous';
const builtins = new Set(builtinModules);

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
    "    console.error('[server] app.js non è allineato alle sorgenti: manca ' + __tdFile + '.');",
    '    process.exit(1);',
    '  }',
    '  if (__tdActual !== __tdExpected) {',
    "    console.error('[server] app.js è obsoleto rispetto a ' + __tdFile + '. Eseguire npm run build:server.');",
    '    process.exit(1);',
    '  }',
    '}',
  ].join('\n');
}

function assertBundle(metafile) {
  const output = metafile.outputs[TEMP_FILE];
  if (!output) {
    throw new Error(`[build:server] Output assente dal metafile: ${TEMP_FILE}`);
  }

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

  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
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

let published = false;
try {
  const result = await esbuild.build({
    entryPoints: ['server/production.ts'],
    outfile: TEMP_FILE,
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
        '// TouringDiary — startup di produzione per cPanel (Setup Node.js App).',
        '// Generato da npm run build:server. Non modificare a mano.',
      ].join('\n'),
    },
  });
  if (!result.metafile) {
    throw new Error('[build:server] Metafile assente.');
  }
  const external = assertBundle(result.metafile);
  const body = readFileSync(TEMP_FILE, 'utf8');
  if (!body.includes('createApp')) {
    throw new Error('[build:server] Il bundle temporaneo non contiene createApp.');
  }
  writeFileSync(NEXT_FILE, `${stampBanner(sourceStamp(result.metafile.inputs))}\n${body}`);
  const staged = readFileSync(NEXT_FILE, 'utf8');
  if (!staged.startsWith('import ')) {
    throw new Error('[build:server] Il bundle pronto non è un modulo ESM.');
  }
  rmSync(PREVIOUS_FILE, { force: true });
  const hadPrevious = existsSync(OUTFILE);
  if (hadPrevious) renameSync(OUTFILE, PREVIOUS_FILE);
  try {
    renameSync(NEXT_FILE, OUTFILE);
  } catch (renameError) {
    if (hadPrevious && existsSync(PREVIOUS_FILE) && !existsSync(OUTFILE)) {
      renameSync(PREVIOUS_FILE, OUTFILE);
    }
    throw renameError;
  }
  rmSync(PREVIOUS_FILE, { force: true });
  published = true;
  console.log(`[build:server] ${OUTFILE} pronto. Dipendenze esterne: ${external.join(', ')}`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  rmSync(TEMP_FILE, { force: true });
  if (!published) rmSync(NEXT_FILE, { force: true });
}
