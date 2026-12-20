import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { repositoryFromUrl, environmentInfo, downloadRepository, latestRevision } from '../src/github-import.js';
import { c as createArchive } from 'tar';

test('liens de dépôts GitHub', () => {
  assert.equal(repositoryFromUrl('https://github.com/example/bot.git'), 'example/bot');
  assert.throws(() => repositoryFromUrl('https://example.com/example/bot'));
});
test('import d’une archive GitHub et exclusion des dépendances locales', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'falix-archive-test-'));
  const originalFetch = globalThis.fetch;
  try {
    const source = path.join(dir, 'repo');
    const target = path.join(dir, 'target');
    await fs.mkdir(path.join(source, 'node_modules'), { recursive:true });
    await fs.mkdir(target);
    await fs.writeFile(path.join(source, 'index.js'), 'console.log("ok")');
    await fs.writeFile(path.join(source, 'node_modules', 'ignored.js'), 'ignored');
    const chunks = [];
    for await (const chunk of createArchive({ cwd:dir, gzip:true }, ['repo'])) chunks.push(chunk);
    globalThis.fetch = async url => String(url).includes('/commits')
      ? Response.json([{ sha:'a'.repeat(40) }])
      : new Response(Buffer.concat(chunks));
    const sha = await latestRevision('example/bot');
    assert.equal(sha, 'a'.repeat(40));
    assert.equal(await downloadRepository('example/bot', target, sha), 1);
    assert.equal(await fs.readFile(path.join(target, 'index.js'), 'utf8'), 'console.log("ok")');
    await assert.rejects(fs.access(path.join(target, 'node_modules')));
  } finally {
    globalThis.fetch = originalFetch;
    await fs.rm(dir, { recursive:true, force:true });
  }
});
test('détection du .env et des variables suggérées', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'falix-env-test-'));
  try {
    await fs.writeFile(path.join(dir, '.env.example'), 'DISCORD_TOKEN=\n');
    await fs.writeFile(path.join(dir, 'index.js'), 'console.log(process.env.CLIENT_ID)');
    let info = await environmentInfo(dir);
    assert.equal(info.envText, undefined);
    assert.deepEqual(info.keys, ['CLIENT_ID', 'DISCORD_TOKEN']);
    await fs.writeFile(path.join(dir, '.env'), 'DISCORD_TOKEN=test\n');
    info = await environmentInfo(dir);
    assert.equal(info.envText, 'DISCORD_TOKEN=test\n');
  } finally { await fs.rm(dir, { recursive:true, force:true }); }
});
