import express from 'express';
import multer from 'multer';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { detectRuntimes } from './runtimes.js';
import { repositoryFromUrl, downloadRepository, environmentInfo, latestRevision } from './github-import.js';
import { observe } from './update-policy.js';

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
const running = new Map(), logs = new Map(), states = new Map(), updatingBots = new Set();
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
  return { ...publicBot, status: updatingBots.has(b.id) ? 'updating' : states.get(b.id) || 'stopped' };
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
app.post('/api/bots/github', async (req, res) => {
  const { url, name, runtime, entry, autoUpdate } = req.body;
  if (typeof name !== 'string' || !name.trim() || !['javascript','python'].includes(runtime)) throw new Error('Nom et langage requis');
  const repo = repositoryFromUrl(url);
  const id = randomUUID(), dir = botPath(id);
  const staging = await fs.mkdtemp(path.join(importsDir, 'github-'));
  let moved = false;
  try {
    const revision = await latestRevision(repo);
    const count = await downloadRepository(repo, staging, revision);
    const main = typeof entry === 'string' && entry.trim() ? entry.trim() : runtime === 'javascript' ? 'index.js' : 'main.py';
    await fs.access(safePath(staging, main)).catch(() => { throw new Error('Fichier de démarrage introuvable dans le dépôt'); });
    const info = await environmentInfo(staging);
    await fs.rename(staging, dir);
    moved = true;
    const bot = {
      id, name:name.trim().slice(0, 80), runtime, entry:main,
      env:info.envText === undefined ? {} : parseEnv(info.envText),
      needsEnv:info.envText === undefined, suggestedEnv:info.keys, repository:repo,
      revision, autoUpdate:autoUpdate === true, updateAvailable:false, createdAt:new Date().toISOString()
    };
    bots.push(bot);
    await save();
    log(id, 'Import GitHub terminé · ' + count + ' fichier(s).\n');
    log(id, bot.needsEnv ? 'Configuration .env à compléter.\n' : '.env chargé.\n');
    const manifest = runtime === 'javascript' ? 'package.json' : 'requirements.txt';
    if (await fs.access(path.join(dir, manifest)).then(() => true).catch(() => false)) beginInstall(bot);
    res.status(201).json(view(bot));
  } catch (e) {
    bots = bots.filter(b => b.id !== id);
    if (moved) await fs.rm(dir, { recursive:true, force:true });
    throw e;
  } finally { await fs.rm(staging, { recursive:true, force:true }); }
});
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
app.put('/api/bots/:id/auto-update', findBot, async (req, res) => {
  if (!req.bot.repository || typeof req.body.enabled !== 'boolean') return res.status(400).json({ error:'Réglage invalide' });
  req.bot.autoUpdate = req.body.enabled;
  await save();
  res.json(view(req.bot));
  if (req.bot.autoUpdate && req.bot.updateAvailable) void updateBot(req.bot);
});
app.post('/api/bots/:id/update', findBot, (req, res) => {
  if (!req.bot.repository || !req.bot.updateAvailable || updatingBots.has(req.bot.id) || states.get(req.bot.id) === 'installing') {
    return res.status(409).json({ error:'Mise à jour indisponible' });
  }
  void updateBot(req.bot);
  res.status(202).json({ ok:true });
});
app.put('/api/bots/:id/autostart', findBot, async (req, res) => {
  if (typeof req.body.enabled !== 'boolean') return res.status(400).json({ error:'Valeur invalide' });
  req.bot.autostart = req.body.enabled;
  await save();
  res.json(view(req.bot));
});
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
  if (updatingBots.has(req.bot.id)) return res.status(409).json({ error:'Mise à jour en cours' });
  if (states.get(req.bot.id) === 'running') return res.status(409).json({ error: 'Arrêtez le bot avant modification' });
  const env = typeof req.body.envText === 'string' ? parseEnv(req.body.envText) : req.body.env;
  if (!env || typeof env !== 'object' || Array.isArray(env) ||
      Object.entries(env).some(([key, value]) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || typeof value !== 'string')) {
    return res.status(400).json({ error: 'Variables invalides' });
  }
  req.bot.env = env;
  req.bot.needsEnv = false;
  if (typeof req.body.envText === 'string') await fs.writeFile(path.join(botPath(req.bot.id), '.env'), req.body.envText);
  await save();
  res.json({ ok: true });
});
async function startBot(b) {
  const dir = botPath(b.id);
  if (running.has(b.id)) throw new Error('Bot déjà actif');
  await fs.access(safePath(dir, b.entry)).catch(() => { throw new Error('Fichier de démarrage introuvable'); });
  if (running.has(b.id)) throw new Error('Bot déjà actif');
  const venv = path.join(dir, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  let command = process.execPath;
  if (b.runtime === 'python') {
    command = await fs.access(venv).then(() => venv).catch(() => pythonCommand);
  }
  if (running.has(b.id)) throw new Error('Bot déjà actif');
  log(b.id, 'Démarrage…\n');
  runCommand(b.id, command, [b.entry], dir, 'running', b.env || {});
}
app.post('/api/bots/:id/start', findBot, async (req, res) => {
  const b = req.bot;
  if (updatingBots.has(b.id)) return res.status(409).json({ error:'Mise à jour en cours' });
  if (running.has(b.id)) return res.status(409).json({ error:'Bot déjà actif' });
  await startBot(b);
  res.json(view(b));
});
app.post('/api/bots/:id/stop', findBot, (req, res) => {
  if (updatingBots.has(req.bot.id)) return res.status(409).json({ error:'Mise à jour en cours' });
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
  return (async () => { try {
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
      return code === 0;
    } else {
      const created = await runCommand(b.id, pythonCommand, ['-m', 'venv', '.venv'], dir, 'installing').done;
      if (created !== 0) return false;
      const executable = path.join(dir, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
      await fs.access(path.join(dir, 'requirements.txt'));
      const code = await runCommand(b.id, executable, ['-m', 'pip', 'install', '-r', 'requirements.txt'], dir, 'installing').done;
      log(b.id, code === 0 ? 'Dépendances installées.\n' : 'Installation échouée.\n');
      return code === 0;
    }
  } catch (e) { log(b.id, 'Erreur : ' + e.message + '\n'); return false; }
  finally { running.delete(b.id); states.delete(b.id); } })();
}
async function updateBot(b) {
  if (updatingBots.has(b.id) || !b.updateAvailable || states.get(b.id) === 'installing') return;
  updatingBots.add(b.id);
  const dir = botPath(b.id);
  const backup = path.join(importsDir, 'backup-' + b.id);
  const previous = { revision:b.revision, repoCandidate:b.repoCandidate, repoFirstSeen:b.repoFirstSeen, updateAvailable:b.updateAvailable };
  let staging, movedOld = false, movedNew = false, stopped = false;
  const wasRunning = states.get(b.id) === 'running';
  try {
    log(b.id, 'Mise à jour du dépôt GitHub…\n');
    staging = await fs.mkdtemp(path.join(importsDir, 'update-'));
    await downloadRepository(b.repository, staging, b.repoCandidate);
    await fs.access(safePath(staging, b.entry)).catch(() => { throw new Error('Fichier de démarrage absent de la nouvelle version'); });
    const oldEnv = path.join(dir, '.env');
    if (await fs.access(oldEnv).then(() => true).catch(() => false)) await fs.copyFile(oldEnv, path.join(staging, '.env'));
    if (wasRunning) {
      const child = running.get(b.id);
      if (child) {
        const closed = new Promise(resolve => child.once('close', resolve));
        child.kill('SIGTERM');
        const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
        await closed; clearTimeout(timer);
      }
      stopped = true;
    }
    await fs.rename(dir, backup); movedOld = true;
    await fs.rename(staging, dir); movedNew = true;
    const manifest = b.runtime === 'javascript' ? 'package.json' : 'requirements.txt';
    if (await fs.access(path.join(dir, manifest)).then(() => true).catch(() => false)) {
      if (!await beginInstall(b)) throw new Error('Installation des dépendances échouée');
    }
    b.revision = b.repoCandidate;
    b.repoCandidate = null; b.repoFirstSeen = null; b.updateAvailable = false;
    await save();
    if (wasRunning) await startBot(b);
    await fs.rm(backup, { recursive:true, force:true }).catch(console.error);
    log(b.id, 'Mise à jour terminée.\n');
  } catch (e) {
    log(b.id, 'Mise à jour échouée · ' + e.message + '\n');
    if (movedOld) {
      if (movedNew) await fs.rm(dir, { recursive:true, force:true });
      await fs.rename(backup, dir);
      Object.assign(b, previous);
      await save();
    }
    if (wasRunning && stopped && !running.has(b.id)) {
      try { await startBot(b); } catch (err) { log(b.id, 'Redémarrage impossible · ' + err.message + '\n'); }
    }
  } finally {
    if (staging) await fs.rm(staging, { recursive:true, force:true }).catch(console.error);
    updatingBots.delete(b.id);
  }
}
let checkingRepositories = false;
async function checkRepositories() {
  if (checkingRepositories) return;
  checkingRepositories = true;
  try {
    const revisions = new Map();
    for (const b of bots.filter(b => b.repository && b.revision && !updatingBots.has(b.id))) {
      try {
        if (!revisions.has(b.repository)) revisions.set(b.repository, latestRevision(b.repository));
        const sha = await revisions.get(b.repository);
        const result = observe({ installed:b.revision, candidate:b.repoCandidate, firstSeen:b.repoFirstSeen }, sha, Date.now(), 3600000);
        b.repoCandidate = result.state.candidate;
        b.repoFirstSeen = result.state.firstSeen;
        b.updateAvailable = result.available;
        await save();
        if (b.autoUpdate && b.updateAvailable && states.get(b.id) !== 'installing') {
          void updateBot(b);
        }
      } catch (e) { log(b.id, 'Vérification GitHub · ' + e.message + '\n'); }
    }
  } finally { checkingRepositories = false; }
}
app.post('/api/bots/:id/install', findBot, (req, res) => {
  if (updatingBots.has(req.bot.id)) return res.status(409).json({ error:'Mise à jour en cours' });
  if (running.has(req.bot.id)) return res.status(409).json({ error: 'Arrêtez le bot avant installation' });
  beginInstall(req.bot);
  res.json({ ok: true });
});
app.delete('/api/bots/:id', findBot, async (req, res) => {
  const b = req.bot;
  if (updatingBots.has(b.id)) return res.status(409).json({ error:'Mise à jour en cours' });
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
const server = app.listen(Number(process.env.PORT || 3000), '0.0.0.0', async () => {
  console.log('Falix.js démarré');
  if (process.send) process.send({ type:'ready' });
  for (const bot of bots.filter(b => b.autostart === true)) {
    try { await startBot(bot); }
    catch (e) { log(bot.id, 'Démarrage automatique impossible · ' + e.message + '\n'); }
  }
  void checkRepositories();
});
setInterval(() => void checkRepositories(), 3600000).unref();
function shutdown() {
  for (const child of running.values()) child.kill('SIGTERM');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5500).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
