import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { conflict } from '../lib/errors.js';

/** État du panel. Les mises à jour sont appliquées par le superviseur, via IPC. */
export function systemRoutes({ runtimes }) {
  const router = Router();
  // Change à chaque démarrage : les pages ouvertes savent qu'elles doivent se recharger.
  const instance = randomUUID();
  let update = { enabled: false, available: false, installing: false, error: null };

  process.on('message', message => {
    if (message?.type === 'update-status') update = message.status;
  });

  router.get('/', async (_req, res) => res.json({ instance, runtimes: await runtimes, update }));

  router.post('/update', (_req, res) => {
    if (!process.send || !update.available || update.installing) throw conflict('Aucune mise à jour disponible');
    update = { ...update, installing: true, available: false };
    process.send({ type: 'apply-update' });
    res.status(202).end();
  });

  return router;
}
