import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { startPanel, tempDir, until } from './helpers.js';

const passed = [{ status: 'completed', conclusion: 'success' }];
const failed = [{ status: 'completed', conclusion: 'failure' }];
const pending = [{ status: 'in_progress', conclusion: null }];
const sha = letter => letter.repeat(40);

test('le panel se met à jour seul, relance les bots et annule une version cassée', async t => {
  const dir = await tempDir(t);
  const github = path.join(dir, 'github');
  const publish = async (letter, checks) => {
    await fs.writeFile(path.join(github, 'state.tmp'), JSON.stringify({ sha: sha(letter), checks }));
    await fs.rename(path.join(github, 'state.tmp'), path.join(github, 'state.json'));
  };
  const prepare = async (letter, change) => {
    const repo = path.join(github, sha(letter), 'repo');
    await fs.mkdir(repo, { recursive: true });
    for (const name of ['src', 'public', 'package.json', 'package-lock.json']) await fs.cp(name, path.join(repo, name), { recursive: true });
    await change(repo);
  };
  await prepare('b', repo => fs.writeFile(path.join(repo, 'public/version.txt'), 'b'));
  await prepare('c', repo => fs.writeFile(path.join(repo, 'src/server.js'), 'throw new Error("cassé")'));
  await publish('a', passed);

  const dataDir = path.join(dir, 'data');
  const panel = await startPanel(t, dataDir, {
    args: ['--import', './test/fake-github.js', 'src/supervisor.js'],
    env: {
      FAKE_GITHUB: github, FALIX_REPOSITORY: 'exemple/panel', FALIX_REVISION: sha('a'),
      FALIX_AUTO_UPDATE: 'true', FALIX_UPDATE_DELAY_MINUTES: '0', FALIX_UPDATE_INTERVAL_MINUTES: '0.01'
    }
  });
  const online = await panel.createBot({ name: 'En ligne', runtime: 'javascript' }, { 'index.js': 'process.stdin.resume()' });
  const idle = await panel.createBot({ name: 'Arrêté', runtime: 'javascript' }, { 'index.js': '' });
  await panel.call('POST', `${online.url}/start`);
  const version = async () => (await panel.call('GET', '/version.txt')).status === 200;
  const status = async bot => (await panel.call('GET', bot.url)).data.status;
  const update = async () => (await panel.call('GET', '/api/system')).data.update;

  // Ni tests en cours, ni tests en échec.
  await publish('b', pending);
  await delay(2500);
  assert.equal(await version(), false);
  await publish('b', failed);
  await until(async () => (await update()).error?.includes('ont échoué'));
  assert.equal(await version(), false);

  await publish('b', passed);
  await until(version, 60_000);
  await until(async () => await status(online) === 'running');
  assert.equal(await status(idle), 'stopped');
  const stateFile = path.join(dataDir, '.falix-updates/state.json');
  const state = async () => JSON.parse(await fs.readFile(stateFile, 'utf8'));
  await until(async () => (await state()).release === sha('b'));

  await publish('c', passed);
  await until(async () => (await state()).failed === sha('c'), 60_000);
  await until(async () => await version() && await status(online) === 'running');
  assert.equal((await state()).release, sha('b'));
  await until(async () => (await update()).error?.includes('ne fonctionne pas'));
  assert.deepEqual(await fs.readdir(path.join(dataDir, '.falix-updates/releases')), [sha('b')]);
});
