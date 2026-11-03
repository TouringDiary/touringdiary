import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

const PUBLIC_CWD_NAMES = new Set(['public', 'public_html', 'www', 'dist']);

let loaded = false;

/**
 * Carica `.env` dalla directory di lavoro, una sola volta.
 * Non legge `.env` se un segmento del percorso di lavoro è `public`,
 * `public_html`, `www` o `dist`: quelle cartelle possono essere servite dal web.
 * Sul pannello le variabili vanno impostate nell'applicazione, non in un file pubblicato.
 * I valori già presenti in `process.env` non vengono sovrascritti.
 */
function hasPublicSegment(filePath: string): boolean {
  return filePath.split(/[/\\]/).some((segment) => PUBLIC_CWD_NAMES.has(segment.toLowerCase()));
}

function resolvedPath(filePath: string): string {
  try {
    return realpathSync(filePath);
  } catch {
    return filePath;
  }
}

export function loadServerEnv(): void {
  if (loaded) return;
  loaded = true;

  const cwd = process.cwd();
  const envPath = path.resolve(cwd, '.env');
  const candidates = [cwd, resolvedPath(cwd), envPath];
  if (existsSync(envPath)) candidates.push(resolvedPath(envPath));
  if (candidates.some((candidate) => hasPublicSegment(candidate))) {
    console.warn(
      '[server] .env non caricato: la directory di lavoro è una cartella pubblica. Usare le variabili del pannello.',
    );
    return;
  }

  dotenv.config({ path: envPath });
}
