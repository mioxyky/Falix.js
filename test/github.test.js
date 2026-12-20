import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { parseEnv } from 'node:util';
import { c as createArchive } from 'tar';
import { BotManager } from '../src/bots/manager.js';
import { BotStore } from '../src/bots/store.js';
import { RepositoryUpdater } from '../src/bots/updater.js';
import { loadConfig } from '../src/config.js';
import { formatEnv, suggestVariables } from '../src/lib/env-file.js';
import { repositoryFromUrl } from '../src/lib/github.js';
import { fingerprint, reconcile } from '../src/lib/release.js';
import { observe } from '../src/lib/update-policy.js';
import { tempDir } from './helpers.js';

const V1 = 'a'.repeat(40);
const V2 = 'b'.repeat(40);

test('liens de dépôts', () => {
  assert.equal(repositoryFromUrl('https://github.com/exemple/bot.git'), 'exemple/bot');
  assert.equal(repositoryFromUrl('https://github.com/exemple/bot/'), 'exemple/bot');
  for (const url of ['https://example.com/a/b', 'http://github.com/a/b', 'https://github.com/a', 'rien', undefined]) {
    assert.throws(() => repositoryFromUrl(url));
  }
});

test('un nouveau commit relance le délai', () => {
  let result = observe({ installed: 'a' }, 'b', 1000, 3600);
  result = observe(result.state, 'c', 2000, 3600);
  assert.equal(observe(result.state, 'c', 5599, 3600).available, false);
  assert.equal(observe(result.state, 'c', 5600, 3600).available, true);
  assert.equal(observe(result.state, 'a', 5600, 3600).state.candidate, null);
});

test('format .env', () => {
  const env = { A: 'simple', B: 'avec # dièse', C: ' espaces ', D: 'l\'un "ou" l\'autre', E: 'deux\nlignes', F: '' };
  assert.deepEqual({ ...parseEnv(formatEnv(env)) }, env);
});

test('variables suggérées', async t => {
  const dir = await tempDir(t);
  await fs.writeFile(path.join(dir, '.env.example'), 'DISCORD_TOKEN=\n');
  await fs.writeFile(path.join(dir, 'index.js'), 'process.env.CLIENT_ID; process.env["GUILD"]; process.env.NODE_ENV');
  await fs.writeFile(path.join(dir, 'main.py'), 'os.getenv("PY_A"); os.environ["PY_B"]');
  assert.deepEqual(await suggestVariables(dir), ['CLIENT_ID', 'DISCORD_TOKEN', 'GUILD', 'PY_A', 'PY_B']);
});

/** Remplace GitHub par des archives fabriquées sur place. */
async function fakeGitHub(t, dir) {
  const github = { sha: V1, files: {} };
  t.mock.method(globalThis, 'fetch', async url => {
    if (String(url).includes('/commits')) return Response.json([{ sha: github.sha }]);
    const source = await fs.mkdtemp(path.join(dir, 'archive-'));
    for (const [name, content] of Object.entries(github.files)) {
      await fs.mkdir(path.dirname(path.join(source, 'repo', name)), { recursive: true });
      await fs.writeFile(path.join(source, 'repo', name), content);
    }
    const chunks = [];
    for await (const chunk of createArchive({ cwd: source, gzip: true }, ['repo'])) chunks.push(chunk);
    return new Response(Buffer.concat(chunks));
  });
  return github;
}

test('mise à jour GitHub : remplace le dépôt, garde les fichiers locaux', async t => {
  const dir = await tempDir(t);
  const github = await fakeGitHub(t, dir);
  const config = loadConfig({ DATA_DIR: path.join(dir, 'data') });
  const store = new BotStore(config);
  await store.load();
  const manager = new BotManager(config, store);
  const updater = new RepositoryUpdater(config, store, manager);

  github.files = { 'index.js': 'v1', 'vieux.js': '', 'node_modules/x.js': '' };
  const bot = await updater.import('exemple/bot', { name: 'Bot', runtime: 'javascript' });
  const root = store.directory(bot);
  const read = name => fs.readFile(path.join(root, name), 'utf8');
  await assert.rejects(read('node_modules/x.js'));
  await fs.mkdir(path.join(root, 'data'));
  await fs.writeFile(path.join(root, 'data/base.sqlite'), 'données');
  await fs.writeFile(path.join(root, '.env'), 'A=1');
  await fs.writeFile(path.join(root, 'index.js'), 'modifié');

  github.files = { 'index.js': 'v2', 'neuf.js': '', '.env': 'A=0' };
  Object.assign(bot, { repoCandidate: V2, updateAvailable: true });
  await updater.apply(bot);
  assert.equal(bot.revision, V2);
  assert.deepEqual((await fs.readdir(root)).sort(), ['.env', 'data', 'index.js', 'neuf.js']);
  assert.deepEqual([await read('index.js'), await read('data/base.sqlite'), await read('.env')], ['v2', 'données', 'A=1']);

  // Version cassée : le package.json invalide fait échouer npm.
  github.files = { 'index.js': 'v3', 'package.json': '{' };
  Object.assign(bot, { repoCandidate: V1, updateAvailable: true });
  await updater.apply(bot);
  assert.equal(bot.revision, V2);
  assert.equal(await read('index.js'), 'v2');

  // Arrêt brutal au milieu d'une mise à jour.
  await fs.rename(root, path.join(config.importsDir, `backup-${bot.id}`));
  await updater.recover();
  assert.equal(await read('index.js'), 'v2');
  assert.deepEqual(await fs.readdir(config.importsDir), []);
});

test('une installation mise à jour à la main remplace la version téléchargée', async t => {
  const dir = await tempDir(t);
  await fs.mkdir(path.join(dir, 'src/lib'), { recursive: true });
  await fs.mkdir(path.join(dir, 'public'));
  await fs.writeFile(path.join(dir, 'package-lock.json'), '{}');
  await fs.writeFile(path.join(dir, 'src/lib/a.js'), '1');
  const before = await fingerprint(dir);
  assert.equal(await fingerprint(dir), before);
  const state = { bundle: before, installed: V1, release: V1 };
  assert.equal(reconcile(state, before), state);

  await fs.writeFile(path.join(dir, 'src/lib/a.js'), '2');
  const after = await fingerprint(dir);
  assert.deepEqual(reconcile(state, after), { bundle: after });
  assert.deepEqual(reconcile({ installed: V1, release: V1 }, after), { bundle: after }, 'état écrit par la v1');
});
