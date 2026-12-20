import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export async function tempDir(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'falix-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}

export async function until(check, timeout = 20_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await Promise.resolve().then(check).catch(() => false)) return;
    await delay(50);
  }
  throw new Error('Délai dépassé');
}

async function freePort() {
  const server = net.createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  return port;
}

/** Lance un vrai panel sur un port libre et renvoie un petit client HTTP. */
export async function startPanel(t, dataDir, { args = ['src/server.js'], env = {} } = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, args, {
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, ...env }, stdio: ['ignore', 'ignore', 'inherit']
  });
  const base = `http://127.0.0.1:${port}`;
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode) return;
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  };
  t.after(stop);

  async function call(method, url, body, headers = {}) {
    const isForm = body instanceof FormData;
    const response = await fetch(base + url, {
      method,
      headers: { ...(body && !isForm && { 'Content-Type': 'application/json' }), ...headers },
      body: isForm || !body ? body : JSON.stringify(body)
    });
    const text = await response.text();
    let data = text;
    try { data = JSON.parse(text); } catch { /* téléchargement */ }
    return { status: response.status, data };
  }
  await until(async () => (await call('GET', '/api/bots')).status === 200);

  async function createBot(fields, files) {
    const { status, data } = await call('POST', '/api/bots', form(files, fields));
    if (status !== 201) throw new Error(data.error);
    return { ...data, url: `/api/bots/${data.id}` };
  }
  return { base, call, createBot, stop };
}

export function form(files, fields = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.append(key, value);
  data.append('paths', JSON.stringify(Object.keys(files)));
  for (const [name, content] of Object.entries(files)) data.append('files', new Blob([content]), path.basename(name));
  return data;
}
