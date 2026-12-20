import { Router } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { BotFiles } from '../bots/files.js';
import { readEnvText } from '../lib/env-file.js';
import { notFound } from '../lib/errors.js';
import { repositoryFromUrl } from '../lib/github.js';
import { fileRoutes } from './files.js';
import { receiveFiles } from './uploads.js';

export function botRoutes({ config, store, manager, updater }) {
  const router = Router();
  const created = async (res, bot) => res.status(201).json({
    ...manager.view(bot), missingEnv: await manager.missingVariables(bot)
  });

  router.param('id', (req, _res, next, id) => {
    req.bot = store.get(id);
    next(req.bot ? undefined : notFound('Ce bot n’existe pas'));
  });

  router.get('/', (_req, res) => res.json(store.all().map(bot => manager.view(bot))));

  router.post('/', receiveFiles(config.importsDir), async (req, res) => {
    const staging = await fs.mkdtemp(path.join(config.importsDir, 'folder-'));
    try {
      await new BotFiles(staging, config.importsDir).store(req.uploads);
      const { name, runtime, entry } = req.body;
      await created(res, await manager.create({ name, runtime, entry }, staging));
    } finally {
      await fs.rm(staging, { recursive: true, force: true });
    }
  });

  router.post('/github', async (req, res) => {
    const { url, ...options } = req.body;
    await created(res, await updater.import(repositoryFromUrl(url), options));
  });

  router.get('/:id', (req, res) => res.json(manager.view(req.bot)));

  router.patch('/:id', async (req, res) => {
    await manager.configure(req.bot, req.body);
    updater.applyIfAutomatic(req.bot);
    res.json(manager.view(req.bot));
  });

  router.delete('/:id', async (req, res) => {
    await manager.remove(req.bot);
    res.status(204).end();
  });

  router.post('/:id/start', async (req, res) => {
    manager.assertIdle(req.bot, 'de le démarrer');
    await manager.start(req.bot);
    res.json(manager.view(req.bot));
  });

  router.post('/:id/stop', async (req, res) => {
    manager.assertNotUpdating(req.bot);
    await manager.stop(req.bot);
    res.json(manager.view(req.bot));
  });

  router.post('/:id/restart', async (req, res) => {
    manager.assertNotUpdating(req.bot);
    await manager.stop(req.bot);
    manager.assertIdle(req.bot, 'de le redémarrer');
    await manager.start(req.bot);
    res.json(manager.view(req.bot));
  });

  router.post('/:id/install', (req, res) => {
    manager.assertIdle(req.bot, 'd’installer ses dépendances');
    void manager.install(req.bot);
    res.status(202).json(manager.view(req.bot));
  });

  router.post('/:id/update', (req, res) => {
    updater.assertAvailable(req.bot);
    void updater.apply(req.bot);
    res.status(202).json(manager.view(req.bot));
  });

  router.get('/:id/logs', (req, res) => res.json(manager.session(req.bot).log.read(req.query.cursor)));

  router.post('/:id/input', (req, res) => {
    manager.write(req.bot, req.body.text);
    res.status(204).end();
  });

  router.get('/:id/env', async (req, res) => res.json({
    text: await readEnvText(store.directory(req.bot)),
    missing: await manager.missingVariables(req.bot)
  }));

  router.use('/:id/files', fileRoutes({ config, store, manager }));
  return router;
}
