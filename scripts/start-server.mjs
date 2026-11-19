import { existsSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

const envFile = resolve(root, '.env');
if (existsSync(envFile)) {
  let loaded;
  try {
    loaded = dotenv.config({ path: envFile, override: false });
  } catch (error) {
    console.error('[server] Lettura di .env non riuscita.');
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
  if (loaded.error) {
    console.error('[server] Lettura di .env non riuscita.');
    console.error(loaded.error.message);
    process.exit(1);
  }
}

const bundle = resolve(root, 'release', 'server.mjs');
let bundleStat;
try {
  bundleStat = existsSync(bundle) ? statSync(bundle) : null;
} catch (error) {
  console.error('[server] release/server.mjs non è leggibile.');
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
if (!bundleStat?.isFile() || bundleStat.size === 0) {
  console.error('[server] release/server.mjs assente. Eseguire npm run build:server.');
  process.exit(1);
}

try {
  await import(pathToFileURL(bundle).href);
} catch (error) {
  console.error('[server] server.mjs non è un bundle ESM avviabile.');
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
