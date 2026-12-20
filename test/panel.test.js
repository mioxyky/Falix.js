import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn) {
  for (let i = 0; i < 100; i++) {
    try { if (await fn()) return; } catch {}
    await delay(100);
  }
  throw new Error('Délai dépassé');
}
test('import, variables, démarrage, console et arrêt', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'falix-test-'));
  const socket = net.createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const launch = () => spawn(process.execPath, ['src/server.js'], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dir, npm_config_audit:'false', PYTHON_BIN: process.platform === 'win32' ? 'py' : 'python3' }, stdio: 'ignore'
  });
  let child = launch();
  const base = 'http://127.0.0.1:' + port;
  const request = async (url, options) => {
    const r = await fetch(base + url, options);
    assert.ok(r.ok, 'HTTP ' + r.status);
    return r.json();
  };
  try {
    await until(async () => (await fetch(base + '/api/bots')).ok);
    const form = new FormData();
    form.append('name', 'Test');
    form.append('runtime', 'javascript');
    form.append('entry', 'index.js');
    form.append('paths', JSON.stringify(['index.js', '.env']));
    form.append('files', new Blob(["console.log(process.env.TEST_VALUE); process.stdin.on('data', x => console.log('reçu: ' + x))"]), 'index.js');
    form.append('files', new Blob(['TEST_VALUE=depuis-env\n']), '.env');
    const bot = await request('/api/bots', { method:'POST', body:form });
    const url = '/api/bots/' + bot.id;
    assert.equal((await request(url + '/env')).env.TEST_VALUE, 'depuis-env');
    await request(url + '/env', { method:'PUT', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ env:{ TEST_VALUE:'bonjour' } }) });
    await request(url + '/start', { method:'POST' });
    await until(async () => (await request(url + '/logs')).text.includes('bonjour'));
    await request(url + '/input', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ text:'test-console' }) });
    await until(async () => (await request(url + '/logs')).text.includes('reçu: test-console'));
    assert.equal((await request('/api/bots'))[0].status, 'running');
    await request(url + '/stop', { method:'POST' });
    await until(async () => (await request('/api/bots'))[0].status === 'stopped');
    const enabled = await request(url + '/autostart', { method:'PUT', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ enabled:true }) });
    assert.equal(enabled.autostart, true);
    const stopped = once(child, 'close');
    child.kill();
    await stopped;
    child = launch();
    await until(async () => (await request(url)).status === 'running');
    await request(url + '/autostart', { method:'PUT', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ enabled:false }) });
    await request(url + '/stop', { method:'POST' });
    await until(async () => (await request(url)).status === 'stopped');
    await request(url, { method:'DELETE' });
    assert.deepEqual(await request('/api/bots'), []);
    const installForm = new FormData();
    installForm.append('name', 'Installation');
    installForm.append('runtime', 'javascript');
    installForm.append('entry', 'index.js');
    installForm.append('paths', JSON.stringify(['index.js', 'package.json']));
    installForm.append('files', new Blob(['console.log("ok")']), 'index.js');
    installForm.append('files', new Blob(['{"name":"test-bot","version":"1.0.0"}']), 'package.json');
    const installing = await request('/api/bots', { method:'POST', body:installForm });
    const installUrl = '/api/bots/' + installing.id;
    await until(async () => (await request(installUrl + '/logs')).text.includes('Dépendances installées.'));
    assert.equal((await request(installUrl)).status, 'stopped');
    await request(installUrl, { method:'DELETE' });
    const python = process.platform === 'win32' ? 'py' : 'python3';
    if (spawnSync(python, ['--version']).status === 0) {
      const pyForm = new FormData();
      pyForm.append('name', 'Python');
      pyForm.append('runtime', 'python');
      pyForm.append('entry', 'main.py');
      pyForm.append('paths', JSON.stringify(['main.py']));
      pyForm.append('files', new Blob(["import time\nprint('python prêt', flush=True)\ntime.sleep(60)\n"]), 'main.py');
      const pyBot = await request('/api/bots', { method:'POST', body:pyForm });
      const pyUrl = '/api/bots/' + pyBot.id;
      await request(pyUrl + '/start', { method:'POST' });
      await until(async () => (await request(pyUrl + '/logs')).text.includes('python prêt'));
      await request(pyUrl + '/stop', { method:'POST' });
      await until(async () => (await request('/api/bots'))[0].status === 'stopped');
      await request(pyUrl, { method:'DELETE' });
    }
  } finally {
    const closed = once(child, 'close');
    child.kill();
    await closed;
    await fs.rm(dir, { recursive:true, force:true });
  }
});
