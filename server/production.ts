import { PRODUCTION_BUNDLE_RUNTIME } from './auth/devQuickLogin';
import { loadServerEnv } from './loadEnv';

try {
  loadServerEnv();
  process.env.TD_RUNTIME = PRODUCTION_BUNDLE_RUNTIME;
  process.env.NODE_ENV = 'production';

  const { createApp, listen } = await import('./createApp');
  listen(createApp());
} catch (err) {
  console.error('[server] avvio non riuscito');
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
