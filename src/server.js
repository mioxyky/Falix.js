import express from 'express';
import multer from 'multer';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { detectRuntimes } from './runtimes.js';

const root = path.resolve(process.env.DATA_DIR || './data');
const botsDir = path.join(root, 'bots');
const importsDir = path.join(root, 'imports');
const metadata = path.join(root, 'bots.json');
const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const pythonCommand = process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3');
await fs.mkdir(botsDir, { recursive: true });
await fs.mkdir(importsDir, { recursive: true });
let bots = [];
try { bots = JSON.parse(await fs.readFile(metadata, 'utf8')); }
catch (e) { if (e.code !== 'ENOENT') throw e; }
const running = new Map(), logs = new Map(), states = new Map();
let writes = Promise.resolve();
function save() {
  const data = JSON.stringify(bots, null, 2);
  const job = writes.then(async () => {
    await fs.writeFile(metadata + '.tmp', data);
    await fs.rename(metadata + '.tmp', metadata);
  });
  writes = job.catch(() => {});
  return job;
}
function log(id, value) {
  const lines = logs.get(id) || [];
  lines.push(String(value));
  while (lines.length > 500) lines.shift();
  logs.set(id, lines);
}
function botPath(id) { return path.join(botsDir, id); }
function safePath(base, relative) {
  if (typeof relative !== 'string' || !relative || relative.includes('\\') || path.isAbsolute(relative) ||
      relative.split('/').some(p => !p || p === '.' || p === '..')) throw new Error('Chemin invalide');
  const target = path.resolve(base, relative);
  if (!target.startsWith(path.resolve(base) + path.sep)) throw new Error('Chemin invalide');
  return target;
}
function findBot(req, res, next) {
  req.bot = bots.find(b => b.id === req.params.id);
  if (!req.bot) return res.status(404).json({ error: 'Bot introuvable' });
  next();
}
function view(b) {
  const { env, ...publicBot } = b;
  return { ...publicBot, status: states.get(b.id) || 'stopped' };
}
function runCommand(id, command, args, cwd, kind, extraEnv = {}) {
  const child = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...extraEnv, PYTHONUNBUFFERED: '1' } });
  child.stdin.on('error', () => {});
  running.set(id, child);
  states.set(id, kind);
  child.stdout.on('data', data => log(id, data.toString()));
  child.stderr.on('data', data => log(id, data.toString()));
  child.on('error', e => log(id, 'Erreur : ' + e.message + '\n'));
  const done = new Promise(resolve => child.on('close', (code, signal) => {
    log(id, '\nProcessus terminé (' + (signal || code) + ')\n');
    if (kind === 'running' && running.get(id) === child) { running.delete(id); states.delete(id); }
    resolve(code);
  }));
  return { child, done };
}
const app = express();
const runtimes = detectRuntimes(pythonCommand);
let updateStatus = { enabled:false, available:false, installing:false };
process.on('message', message => {
  if (message?.type === 'update-status') updateStatus = message.status;
});
app.use(express.json({ limit: '1mb' }));
app.use(express.static(publicDir));
app.get('/api/runtimes', async (_req, res) => res.json(await runtimes));
app.get('/api/update', (_req, res) => res.json(updateStatus));
app.post('/api/update/apply', (_req, res) => {
  if (!process.send || !updateStatus.available || updateStatus.installing) return res.status(409).json({ error:'Aucune mise à jour disponible' });
  updateStatus = { ...updateStatus, installing:true, available:false };
  process.send({ type:'apply-update' });
  res.status(202).json({ ok:true });
});
const upload = multer({ dest: importsDir, limits: { fileSize: 20 * 1024 * 1024, files: 1000, fieldSize: 1024 * 1024 } });
app.get('/api/bots', (_req, res) => res.json(bots.map(view)));
app.post('/api/bots', (req, res, next) => {
  res.on('close', () => {
    for (const file of req.files || []) fs.rm(file.path, { force: true }).catch(console.error);
  });
  next();
}, upload.array('files'), async (req, res) => {
  const { name, runtime, entry } = req.body;
  if (!name?.trim() || !['javascript', 'python'].includes(runtime)) return res.status(400).json({ error: 'Nom et langage requis' });
  const id = randomUUID();
  const dir = botPath(id);
  let paths;
  try { paths = JSON.parse(req.body.paths || '[]'); } catch { return res.status(400).json({ error: 'Liste de fichiers invalide' }); }
  if (!Array.isArray(paths) || paths.length !== (req.files?.length || 0)) return res.status(400).json({ error: 'Liste de fichiers invalide' });
  const main = entry?.trim() || (runtime === 'javascript' ? 'index.js' : 'main.py');
  safePath(dir, main);
  const targets = paths.map(p => safePath(dir, p));
  await fs.mkdir(dir, { recursive: true });
  try {
    for (let i = 0; i < targets.length; i++) {
      await fs.mkdir(path.dirname(targets[i]), { recursive: true });
      await fs.copyFile(req.files[i].path, targets[i]);
    }
    const envIndex = paths.indexOf('.env');
    const env = envIndex >= 0 ? parseEnv(await fs.readFile(req.files[envIndex].path, 'utf8')) : {};
    const bot = { id, name: name.trim().slice(0, 80), runtime, entry: main, env, createdAt: new Date().toISOString() };
    bots.push(bot);
    await save();
    log(id, 'Import terminé · ' + targets.length + ' fichier(s) copiés.\n');
    log(id, envIndex >= 0 ? '.env chargé.\n' : 'Aucun .env à la racine.\n');
    const manifest = runtime === 'javascript' ? 'package.json' : 'requirements.txt';
    if (paths.includes(manifest)) beginInstall(bot);
    else log(id, 'Aucun ' + manifest + ' trouvé, installation ignorée.\n');
    res.status(201).json(view(bot));
  } catch (e) {
    bots = bots.filter(b => b.id !== id);
    await fs.rm(dir, { recursive: true, force: true });
    throw e;
  }
});
app.get('/api/bots/:id', findBot, (req, res) => res.json(view(req.bot)));
app.get('/api/bots/:id/logs', findBot, (req, res) => res.json({ text: (logs.get(req.bot.id) || []).join('') }));
app.post('/api/bots/:id/input', findBot, (req, res) => {
  const child = running.get(req.bot.id);
  if (states.get(req.bot.id) !== 'running' || !child?.stdin?.writable) return res.status(409).json({ error: 'Bot arrêté' });
  if (typeof req.body.text !== 'string' || req.body.text.length > 4096) return res.status(400).json({ error: 'Entrée invalide' });
  child.stdin.write(req.body.text + '\n');
  res.json({ ok: true });
});
app.get('/api/bots/:id/env', findBot, (req, res) => res.json({ env: req.bot.env || {} }));
app.put('/api/bots/:id/env', findBot, async (req, res) => {
  if (running.has(req.bot.id)) return res.status(409).json({ error: 'Arrêtez le bot avant modification' });
  const env = req.body.env;
  if (!env || typeof env !== 'object' || Array.isArray(env) ||
      Object.entries(env).some(([key, value]) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || typeof value !== 'string')) {
    return res.status(400).json({ error: 'Variables invalides' });
  }
  req.bot.env = env;
  await save();
  res.json({ ok: true });
});
app.post('/api/bots/:id/start', findBot, async (req, res) => {
  const b = req.bot, dir = botPath(b.id);
  if (running.has(b.id)) return res.status(409).json({ error: 'Bot déjà actif' });
  await fs.access(safePath(dir, b.entry)).catch(() => { throw new Error('Fichier de démarrage introuvable'); });
  if (running.has(b.id)) return res.status(409).json({ error: 'Bot déjà actif' });
  const venv = path.join(dir, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  let command = process.execPath;
  if (b.runtime === 'python') {
    command = await fs.access(venv).then(() => venv).catch(() => pythonCommand);
  }
  if (running.has(b.id)) return res.status(409).json({ error: 'Bot déjà actif' });
  log(b.id, 'Démarrage…\n');
  runCommand(b.id, command, [b.entry], dir, 'running', b.env || {});
  res.json(view(b));
});
app.post('/api/bots/:id/stop', findBot, (req, res) => {
  const child = running.get(req.bot.id);
  if (!child || states.get(req.bot.id) !== 'running') return res.status(409).json({ error: 'Bot arrêté ou installation en cours' });
  child.kill('SIGTERM');
  const timer = setTimeout(() => { if (running.get(req.bot.id) === child) child.kill('SIGKILL'); }, 5000);
  timer.unref();
  res.json({ ok: true });
});
function beginInstall(b) {
  const dir = botPath(b.id);
  states.set(b.id, 'installing');
  running.set(b.id, { kill() {} });
  (async () => { try {
    log(b.id, 'Installation des dépendances…\n');
    if (b.runtime === 'javascript') {
      await fs.access(path.join(dir, 'package.json'));
      const npmCommand = process.platform === 'win32' ? process.execPath : 'npm';
      const npmArgs = process.platform === 'win32'
        ? [path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'), 'install']
        : ['install'];
      const { done } = runCommand(b.id, npmCommand, npmArgs, dir, 'installing');
      const code = await done;
      log(b.id, code === 0 ? 'Dépendances installées.\n' : 'Installation échouée.\n');
    } else {
      const created = await runCommand(b.id, pythonCommand, ['-m', 'venv', '.venv'], dir, 'installing').done;
      if (created !== 0) return;
      const executable = path.join(dir, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
      await fs.access(path.join(dir, 'requirements.txt'));
      const code = await runCommand(b.id, executable, ['-m', 'pip', 'install', '-r', 'requirements.txt'], dir, 'installing').done;
      log(b.id, code === 0 ? 'Dépendances installées.\n' : 'Installation échouée.\n');
    }
  } catch (e) { log(b.id, 'Erreur : ' + e.message + '\n'); }
  finally { running.delete(b.id); states.delete(b.id); } })();
}
app.post('/api/bots/:id/install', findBot, (req, res) => {
  if (running.has(req.bot.id)) return res.status(409).json({ error: 'Arrêtez le bot avant installation' });
  beginInstall(req.bot);
  res.json({ ok: true });
});
app.delete('/api/bots/:id', findBot, async (req, res) => {
  const b = req.bot;
  if (running.has(b.id)) return res.status(409).json({ error: 'Arrêtez le bot avant suppression' });
  bots = bots.filter(item => item.id !== b.id);
  await save();
  await fs.rm(botPath(b.id), { recursive: true, force: true });
  logs.delete(b.id);
  res.json({ ok: true });
});
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(400).json({ error: err.message || 'Erreur' });
});
const server = app.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => {
  console.log('Falix.js démarré');
  if (process.send) process.send({ type:'ready' });
});
function shutdown() {
  for (const child of running.values()) child.kill('SIGTERM');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5500).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
