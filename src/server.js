import { createApp } from './app.js';
import { BotManager } from './bots/manager.js';
import { BotStore } from './bots/store.js';
import { RepositoryUpdater } from './bots/updater.js';
import { loadConfig } from './config.js';
import { detectRuntimes } from './lib/commands.js';

const CHECK_INTERVAL = 60 * 60_000;

const config = loadConfig();
const store = new BotStore(config);
await store.load();
const manager = new BotManager(config, store);
const updater = new RepositoryUpdater(config, store, manager);
await updater.recover();
const app = createApp({ config, store, manager, updater, runtimes: detectRuntimes(config) });

const server = app.listen(config.port, config.host, async error => {
  if (error) throw error;
  console.log(`Falix.js écoute sur http://${config.host}:${config.port}`);
  process.send?.({ type: 'ready' });
  await manager.startAll();
  void updater.checkAll();
});
setInterval(() => void updater.checkAll(), CHECK_INTERVAL).unref();

async function shutdown() {
  server.close();
  await manager.stopAll();
  process.exit(0);
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
