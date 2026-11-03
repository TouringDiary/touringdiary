import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Avvia un file di test con alcune variabili forzate a stringa vuota.
 * `dotenv` non sovrascrive una variabile già presente: la stringa vuota impedisce
 * a `.env` di reintrodurre il valore del processo padre.
 */
function run(testFile, blankNames) {
  const env = { ...process.env };
  for (const name of blankNames) env[name] = '';
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', '--test', '--test-concurrency=1', testFile],
      { cwd: root, env, stdio: 'inherit' },
    );
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`[publication-env] ${testFile} uscito con codice ${code ?? 1}`));
    });
  });
}

await run('server/auth/missingServiceRole.test.ts', ['SUPABASE_SERVICE_ROLE_KEY']);
await run('server/auth/missingPublicEnv.test.ts', ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY']);
