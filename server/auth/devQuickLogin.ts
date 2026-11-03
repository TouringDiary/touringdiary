/** Impostato solo da `server/production.ts`, prima del caricamento delle route. */
export const PRODUCTION_BUNDLE_RUNTIME = 'production-bundle';

/**
 * Il collaudo rapido vive soltanto nel processo di sviluppo.
 * Il bundle di pubblicazione lo rifiuta anche se `NODE_ENV` manca,
 * è scritto in modo diverso da `production`, o vale `Development`.
 */
export function isDevQuickLoginAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.TD_RUNTIME === PRODUCTION_BUNDLE_RUNTIME) return false;
  if (env.NODE_ENV === 'production') return false;
  return true;
}
