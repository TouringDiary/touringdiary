import path from 'node:path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { corsMiddleware } from './middleware/cors';
import adminRoutes from './routes/admin.routes';
import authRoutes from './routes/auth.routes';
import bootstrapRoutes from './routes/bootstrap.routes';
import cityRoutes from './routes/city.routes';
import contentRoutes from './routes/content.routes';
import faviconRoutes from './routes/favicon.routes';
import healthRoutes from './routes/health.routes';
import reportsRoutes from './routes/reports.routes';
import userRoutes from './routes/user.routes';

const DIST_DIR = path.resolve(process.cwd(), 'dist');

function isApiPath(urlPath: string): boolean {
  return urlPath === '/api' || urlPath.startsWith('/api/');
}

/**
 * Produzione: file di `dist`, poi index.html solo per le route del frontend.
 * Un path sotto `/api` che non ha già risposto resta 404 JSON.
 * Un file statico mancante (estensione diversa da .html) resta 404, senza HTML dell'app.
 */
function mountProductionFrontend(app: Express): void {
  app.use(express.static(DIST_DIR));

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (isApiPath(req.path)) {
      res.status(404).json({ success: false, error: 'Endpoint non trovato.' });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(404).end();
      return;
    }

    const extension = path.extname(req.path);
    if (extension && extension !== '.html') {
      res.status(404).end();
      return;
    }

    const indexFile = path.join(DIST_DIR, 'index.html');
    res.sendFile(indexFile, (err) => {
      if (!err) return;
      console.error('[server] index.html non disponibile');
      if (!res.headersSent) {
        res.status(503).type('text/plain').send('Frontend build non disponibile.');
      } else {
        next(err);
      }
    });
  });
}

export function createApp(): Express {
  const app = express();

  app.use(corsMiddleware);

  // Fix preflight OPTIONS per Express 5
  app.use((req, res, next) => {
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Favicon before Vite/static — Admin Asset Globali → always HTTP 200
  app.use(faviconRoutes);
  console.log('[Route] Loaded: /favicon.ico (Asset Globali)');

  app.use('/api', healthRoutes);
  console.log('[Route] Loaded: /api/health');

  app.use('/api/dev', authRoutes);
  console.log('[Route] Loaded: /api/dev/login');

  app.use('/api/user', userRoutes);
  console.log('[Route] Loaded: /api/user/me');

  app.use('/api/bootstrap', bootstrapRoutes);
  console.log(
    '[Route] Loaded: /api/bootstrap/* (all, cities, messages, profiles, levels, sponsors)',
  );

  app.use('/api/city', cityRoutes);
  console.log('[Route] Loaded: /api/city/:cityId/details');

  app.use('/api/admin', adminRoutes);
  console.log('[Route] Loaded: /api/admin/create-user');

  app.use('/api/reports', reportsRoutes);
  console.log('[Route] Loaded: /api/reports/capture-evidence');

  app.use('/api', contentRoutes);
  console.log('[Route] Loaded: /api/partner-integrations');
  console.log('[Route] Loaded: /api/bootstrap/content');

  // Prima di `dist` e prima del middleware Vite (montato dopo, solo in sviluppo).
  // Un `/api` senza route non deve diventare HTML né un 500 del dev server.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!isApiPath(req.path)) {
      next();
      return;
    }
    res.status(404).json({ success: false, error: 'Endpoint non trovato.' });
  });

  if (process.env.NODE_ENV === 'production') {
    mountProductionFrontend(app);
  }

  return app;
}

function readListenPort(): number {
  const raw = process.env.PORT;
  if (raw === undefined || raw.trim() === '') return 3000;
  const normalized = raw.trim();
  if (!/^[0-9]+$/.test(normalized)) {
    throw new Error('[server] PORT deve essere un intero tra 1 e 65535.');
  }
  const port = Number(normalized);
  if (port < 1 || port > 65535) {
    throw new Error('[server] PORT deve essere un intero tra 1 e 65535.');
  }
  return port;
}

/**
 * Una sola `listen`.
 * In sviluppo `server/index.ts` passa `127.0.0.1`, come faceva l'avvio precedente.
 * In produzione non si passa un hostname: Phusion documenta che, con un solo
 * http.Server, aggancia questa chiamata e sostituisce la porta TCP con un
 * socket Unix. Il global `PhusionPassenger` non è stato osservato su Namecheap
 * e non si usa per scegliere l'indirizzo. Un bind fisso su `127.0.0.1` in
 * produzione può restare irraggiungibile dal proxy. La porta è `process.env.PORT`.
 * Se manca, in locale si usa 3000. Se è presente ma non è un intero tra 1 e
 * 65535, l'avvio fallisce e non scrive il log di ascolto. Che Passenger
 * aggancio davvero questa chiamata sullo Stellar non è verificabile da qui.
 */
export function listen(app: Express, host?: string): void {
  const port = readListenPort();
  const onListening = () => {
    console.log(`[server] in ascolto sulla porta ${port}`);
  };
  const server = host ? app.listen(port, host, onListening) : app.listen(port, onListening);
  server.on('error', (err: Error) => {
    console.error('[server] avvio non riuscito');
    console.error(err.message);
    process.exit(1);
  });
}
