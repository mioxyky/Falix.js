import { Router } from 'express';
import { pipeline } from 'node:stream/promises';
import { BotFiles } from '../bots/files.js';
import { conflict } from '../lib/errors.js';
import { receiveFiles } from './uploads.js';

/** Gestionnaire de fichiers d'un bot, monté sous /api/bots/:id/files. */
export function fileRoutes({ config, store, manager }) {
  const router = Router({ mergeParams: true });

  router.use((req, _res, next) => {
    // Pendant une mise à jour, le dossier entier est remplacé.
    if (req.method !== 'GET' && manager.session(req.bot).updating) {
      throw conflict('Mise à jour en cours, les fichiers sont en lecture seule');
    }
    req.botFiles = new BotFiles(store.directory(req.bot), config.importsDir);
    next();
  });

  router.get('/', async (req, res) => res.json(await req.botFiles.list(req.query.path)));

  router.delete('/', async (req, res) => {
    await req.botFiles.remove(req.query.path);
    res.status(204).end();
  });

  router.get('/content', async (req, res) => res.json(await req.botFiles.read(req.query.path)));

  router.put('/content', async (req, res) => {
    const { path, text, version } = req.body;
    res.json(await req.botFiles.write(path, text, version));
  });

  router.post('/folder', async (req, res) => {
    await req.botFiles.createFolder(req.body.path);
    res.status(201).end();
  });

  router.post('/move', async (req, res) => {
    await req.botFiles.move(req.body.from, req.body.to);
    res.status(204).end();
  });

  router.post('/upload', receiveFiles(config.importsDir), async (req, res) => {
    await req.botFiles.store(req.uploads, { overwrite: req.body.overwrite === 'true' });
    res.status(201).end();
  });

  router.get('/download', async (req, res) => {
    const { name, file, stream } = await req.botFiles.download(req.query.path);
    if (file) return res.download(file, name, { dotfiles: 'allow' });
    res.attachment(name);
    await pipeline(stream, res);
  });

  return router;
}
