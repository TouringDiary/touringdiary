import { existsSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

if (!existsSync('app.js') || statSync('app.js').size === 0) {
  console.error('[server] app.js assente. Eseguire npm run build:server.');
  process.exit(1);
}

try {
  await import(pathToFileURL(resolve(root, 'app.js')).href);
} catch (err) {
  console.error('[server] app.js non è un bundle ESM avviabile.');
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
