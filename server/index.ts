import { loadServerEnv } from './loadEnv';

loadServerEnv();

async function startServer() {
  const { createApp, listen } = await import('./createApp');
  const app = createApp();

  // Vite solo nello sviluppo. Il bundle di produzione non include questo file.
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  listen(app, '127.0.0.1');
}

startServer().catch((err) => {
  console.error('[server] avvio non riuscito');
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
