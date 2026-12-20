import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError, notFound } from './lib/errors.js';
import { requestGuard } from './lib/request-guard.js';
import { botRoutes } from './routes/bots.js';
import { systemRoutes } from './routes/system.js';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const highlightDir = path.dirname(fileURLToPath(import.meta.resolve('@highlightjs/cdn-assets/es/highlight.min.js')));

export function createApp(services) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin'
    });
    next();
  });
  app.use(requestGuard(services.config.allowedHosts));
  app.use(express.static(publicDir));
  app.use('/vendor/highlight', express.static(highlightDir));
  // Un fichier de 1 Mo peut tripler une fois échappé en JSON.
  app.use(express.json({ limit: '4mb' }));
  app.use((req, _res, next) => { req.body ??= {}; next(); });

  app.use('/api/bots', botRoutes(services));
  app.use('/api/system', systemRoutes(services));
  app.use('/api', () => { throw notFound('Route inconnue'); });

  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof HttpError) {
      return res.status(error.status).json({ error: error.message, ...error.details });
    }
    if (error.status >= 400 && error.status < 500) {
      return res.status(error.status).json({ error: 'Requête invalide' });
    }
    console.error(error);
    res.status(500).json({ error: 'Erreur interne, consultez les journaux du panel' });
  });
  return app;
}
