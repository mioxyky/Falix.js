import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { form, startPanel, tempDir, until } from './helpers.js';

const ECHO = `
console.log('valeur=' + process.env.VALUE, 'port=' + process.env.PORT);
process.stdin.on('data', data => console.log('reçu=' + data));
`;

test('cycle de vie d’un bot JavaScript', async t => {
  const dir = await tempDir(t);
  let panel = await startPanel(t, dir);
  const bot = await panel.createBot({ name: 'Test', runtime: 'javascript' }, { 'index.js': ECHO, '.env': 'VALUE=abc\n' });
  const status = async () => (await panel.call('GET', bot.url)).data.status;
  const logs = async () => (await panel.call('GET', `${bot.url}/logs`)).data.text;

  await panel.call('POST', `${bot.url}/start`);
  await until(async () => (await logs()).includes('valeur=abc port=undefined'));
  assert.equal((await panel.call('POST', `${bot.url}/start`)).status, 409);
  assert.equal((await panel.call('DELETE', bot.url)).status, 409);

  const { cursor } = (await panel.call('GET', `${bot.url}/logs`)).data;
  await panel.call('POST', `${bot.url}/input`, { text: 'salut' });
  await until(async () => (await logs()).includes('reçu=salut'));
  const rest = (await panel.call('GET', `${bot.url}/logs?cursor=${cursor}`)).data;
  assert.equal(rest.reset, false);
  assert.ok(!rest.text.includes('valeur='));

  await panel.call('PUT', `${bot.url}/files/content`, { path: '.env', text: 'VALUE=def\n' });
  assert.equal((await panel.call('POST', `${bot.url}/restart`)).data.status, 'running');
  await until(async () => (await logs()).includes('valeur=def'));
  assert.equal((await panel.call('POST', `${bot.url}/stop`)).data.status, 'stopped');

  await panel.call('PATCH', bot.url, { autostart: true, name: 'Renommé' });
  assert.equal((await panel.call('PATCH', bot.url, { entry: 'absent.js' })).status, 400);
  await panel.stop();
  panel = await startPanel(t, dir);
  await until(async () => await status() === 'running');
  assert.equal((await panel.call('GET', bot.url)).data.name, 'Renommé');
  await panel.call('POST', `${bot.url}/stop`);
  assert.equal((await panel.call('DELETE', bot.url)).status, 204);
  assert.deepEqual((await panel.call('GET', '/api/bots')).data, []);
  assert.deepEqual(await fs.readdir(path.join(dir, 'bots')), []);
  assert.deepEqual(await fs.readdir(path.join(dir, 'imports')), []);
});

test('un plantage est signalé, pas un arrêt demandé', async t => {
  const panel = await startPanel(t, await tempDir(t));
  const bot = await panel.createBot({ name: 'Crash', runtime: 'javascript' }, { 'index.js': 'process.exit(3)' });
  await panel.call('POST', `${bot.url}/start`);
  await until(async () => (await panel.call('GET', bot.url)).data.crash === 'code 3');
});

test('installation des dépendances npm à l’import', async t => {
  const panel = await startPanel(t, await tempDir(t));
  const bot = await panel.createBot({ name: 'npm', runtime: 'javascript' }, {
    'index.js': '', 'package.json': '{"name":"bot","version":"1.0.0"}'
  });
  await until(async () => (await panel.call('GET', `${bot.url}/logs`)).data.text.includes('Dépendances installées.'));
  assert.equal((await panel.call('GET', bot.url)).data.status, 'stopped');
});

test('bot Python', { skip: spawnSync('python3', ['--version']).status !== 0 }, async t => {
  const panel = await startPanel(t, await tempDir(t));
  const bot = await panel.createBot({ name: 'Py', runtime: 'python' }, {
    'main.py': 'import time\nprint("python prêt")\ntime.sleep(60)'
  });
  await panel.call('POST', `${bot.url}/start`);
  await until(async () => (await panel.call('GET', `${bot.url}/logs`)).data.text.includes('python prêt'));
  assert.equal((await panel.call('POST', `${bot.url}/stop`)).data.status, 'stopped');
});

test('migration des données de la v1', async t => {
  const dir = await tempDir(t);
  const id = '11111111-1111-4111-8111-111111111111';
  await fs.mkdir(path.join(dir, 'bots', id), { recursive: true });
  await fs.writeFile(path.join(dir, 'bots', id, 'index.js'), '');
  await fs.writeFile(path.join(dir, 'bots', id, '.env'), 'TOKEN=ancien\nAUTRE=1\n');
  await fs.writeFile(path.join(dir, 'bots.json'), JSON.stringify([
    { id, name: 'V1', runtime: 'javascript', entry: 'index.js', env: { TOKEN: 'actuel # "x"' }, needsEnv: false }
  ]));
  const panel = await startPanel(t, dir);
  assert.equal((await panel.call('GET', `/api/bots/${id}/env`)).data.text, 'AUTRE=1\nTOKEN=\'actuel # "x"\'\n');
  assert.ok(!(await fs.readFile(path.join(dir, 'bots.json'), 'utf8')).includes('actuel'));
  assert.ok((await fs.readFile(path.join(dir, 'bots.json.v1'), 'utf8')).includes('actuel'));
});

test('les requêtes venues d’un autre site sont refusées', async t => {
  const panel = await startPanel(t, await tempDir(t));
  const post = headers => panel.call('POST', '/api/system/update', null, headers);
  assert.equal((await post({ Origin: 'https://example.com' })).status, 403);
  assert.equal((await post({ 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await post({ Origin: panel.base })).status, 409);
  const status = await new Promise(resolve =>
    http.get(`${panel.base}/api/bots`, { headers: { Host: 'pirate.example.com' } }, res => resolve(res.resume().statusCode)));
  assert.equal(status, 403);
});
