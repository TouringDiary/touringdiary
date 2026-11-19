import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bundle = pathToFileURL(resolve(root, 'release', 'server.mjs')).href;
const cwd = mkdtempSync(resolve(tmpdir(), 'td-cwd-'));
const env = { ...process.env, PORT: '3413' };
delete env.VITE_SUPABASE_URL;
delete env.VITE_SUPABASE_ANON_KEY;

try {
  const result = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', `await import(${JSON.stringify(bundle)})`],
    { cwd, env, encoding: 'utf8', timeout: 8000 },
  );
  const text = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  const stale = text.includes('obsoleto') || text.includes('non è allineato');
  const config = text.includes('Configurazione mancante');
  const listening = text.includes('in ascolto');
  const timedOut = result.error?.code === 'ETIMEDOUT';

  if (result.error) {
    console.error(timedOut ? 'Timeout del processo.' : `Errore di avvio: ${result.error.message}`);
    process.exitCode = 1;
  } else if (result.signal) {
    console.error(`Processo terminato dal segnale ${result.signal}.`);
    process.exitCode = 1;
  } else if (stale) {
    console.error('Il timbro ha rifiutato il bundle avviato da un’altra directory.');
    process.exitCode = 1;
  } else if (result.status !== 1 || !config || listening) {
    console.error(
      `Esito non valido. status=${String(result.status)} config=${config} listen=${listening} stale=${stale}`,
    );
    console.error(
      text
        .split(/\r?\n/)
        .filter((line) => line.includes('['))
        .join('\n'),
    );
    process.exitCode = 1;
  } else {
    console.log('cwd-test ok status=1 signal=none config=true listen=false stale=false');
  }
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
