import cors from 'cors';

const LOCAL_ORIGINS = [/^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];

/**
 * In produzione non si riflette alcuna origine.
 * Il frontend e le API sono serviti dallo stesso processo: una richiesta
 * same-origin non ha bisogno di `Access-Control-Allow-Origin`.
 * `localhost` e `127.0.0.1` non sono un'eccezione di produzione: con
 * `credentials: true` aprirebbero il browser di chi visita il sito a una pagina
 * locale. In sviluppo restano consentiti, insieme alle altre origini.
 * Un'origine pubblica diversa non è scritta nel repository: non viene inventata qui.
 * `chrome-error://chromewebdata` non ha chiamanti nel repository.
 */
export const corsMiddleware = cors({
  origin(origin, callback) {
    if (!origin) {
      callback(null, true);
      return;
    }
    if (process.env.NODE_ENV !== 'production') {
      if (!LOCAL_ORIGINS.some((pattern) => pattern.test(origin))) {
        console.warn('[CORS] Origin non locale consentita solo in sviluppo:', origin);
      }
      callback(null, true);
      return;
    }
    callback(null, false);
  },
  credentials: true,
});
