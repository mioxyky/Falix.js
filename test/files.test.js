import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { BotFiles } from '../src/bots/files.js';
import { form, startPanel, tempDir } from './helpers.js';

async function setup(t) {
  const dir = await tempDir(t);
  const root = path.join(dir, 'bot');
  const temp = path.join(dir, 'temp');
  await fs.mkdir(path.join(root, 'src'), { recursive: true });
  await fs.mkdir(temp);
  await fs.writeFile(path.join(root, 'index.js'), 'bonjour');
  await fs.writeFile(path.join(dir, 'secret'), 'secret');
  return { dir, root, temp, files: new BotFiles(root, temp) };
}
const status = code => error => error.status === code;

test('liste les dossiers avant les fichiers', async t => {
  const { files } = await setup(t);
  assert.deepEqual((await files.list()).map(entry => [entry.name, entry.type]), [['src', 'folder'], ['index.js', 'file']]);
  await assert.rejects(files.list('absent'), status(404));
});

test('aucun chemin ne sort du dossier du bot', async t => {
  const { dir, root, files } = await setup(t);
  for (const bad of ['../secret', '/etc/passwd', 'src/../../secret', 'a//b', './index.js', 'a\\b', 'a\0b', '', undefined, 3]) {
    await assert.rejects(files.read(bad), status(400), String(bad));
    await assert.rejects(files.write(bad, 'x'), status(400), String(bad));
    await assert.rejects(files.remove(bad), status(400), String(bad));
    await assert.rejects(files.move('index.js', bad), status(400), String(bad));
  }
  await fs.symlink(dir, path.join(root, 'sortie'));
  await fs.symlink(path.join(dir, 'secret'), path.join(root, 'lien'));
  await fs.symlink(path.join(dir, 'nouveau'), path.join(root, 'casse'));
  await assert.rejects(files.read('sortie/secret'), status(400));
  await assert.rejects(files.read('lien'), status(400));
  await assert.rejects(files.write('lien', 'x'), status(400));
  await assert.rejects(files.write('casse', 'x'), status(400));
  await assert.rejects(files.list('sortie'), status(400));
  await assert.rejects(files.createFolder('sortie/x'), status(400));
  await files.remove('sortie');
  await files.remove('lien');
  assert.equal(await fs.readFile(path.join(dir, 'secret'), 'utf8'), 'secret');
});

test('lecture, écriture et conflits', async t => {
  const { root, temp, files } = await setup(t);
  const { text, version } = await files.read('index.js');
  assert.equal(text, 'bonjour');
  const saved = await files.write('index.js', 'salut', version);
  await assert.rejects(files.write('index.js', 'perdu', version), status(409));
  await files.write('index.js', 'encore', saved.version);
  await assert.rejects(files.write('index.js', '', null), status(409));
  await files.write('nouveau/dossier/a.txt', '', null);
  await assert.rejects(files.write('index.js/a.txt', ''), status(400));
  await fs.writeFile(path.join(root, 'image.png'), Buffer.from([0x89, 0x50, 0, 0xff]));
  await assert.rejects(files.read('image.png'), status(415));
  assert.deepEqual(await fs.readdir(temp), []);
});

test('déplacement et suppression', async t => {
  const { root, files } = await setup(t);
  await files.move('index.js', 'src/main.js');
  await assert.rejects(files.move('src', 'src/dedans'), status(400));
  await files.createFolder('autre');
  await assert.rejects(files.move('src', 'autre'), status(409));
  await files.remove('src');
  assert.deepEqual(await fs.readdir(root), ['autre']);
  await assert.rejects(files.remove('src'), status(404));
});

test('envoi et téléchargement par l’API', async t => {
  const panel = await startPanel(t, await tempDir(t));
  const bot = await panel.createBot({ name: 'Fichiers', runtime: 'javascript' }, { 'index.js': 'v1' });
  const upload = (files, fields) => panel.call('POST', `${bot.url}/files/upload`, form(files, fields));

  assert.equal((await upload({ 'assets/été.txt': 'soleil' })).status, 201);
  assert.equal((await panel.call('GET', `${bot.url}/files/download?path=${encodeURIComponent('assets/été.txt')}`)).data, 'soleil');
  const refused = await upload({ 'index.js': 'v2', 'b.js': '' });
  assert.deepEqual([refused.status, refused.data.existing], [409, ['index.js']]);
  assert.equal((await panel.call('GET', `${bot.url}/files/content?path=b.js`)).status, 404);
  assert.equal((await upload({ 'index.js': 'v2' }, { overwrite: 'true' })).status, 201);
  assert.equal((await panel.call('GET', `${bot.url}/files/content?path=index.js`)).data.text, 'v2');
  assert.equal((await upload({ '../x': '' })).status, 400);

  await panel.call('PUT', `${bot.url}/files/content`, { path: '.env', text: 'A=1', version: null });
  assert.equal((await panel.call('GET', `${bot.url}/files/download?path=.env`)).data, 'A=1');
  const archive = await fetch(`${panel.base}${bot.url}/files/download`);
  assert.match(archive.headers.get('content-disposition'), /bot\.tar\.gz/);
  assert.deepEqual([...new Uint8Array(await archive.arrayBuffer()).slice(0, 2)], [0x1f, 0x8b]);
});
