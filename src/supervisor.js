/**
 * Lance le panel et applique ses mises à jour. Chaque version est téléchargée dans
 * le dossier de données puis lancée à la place de la précédente.
 */
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { loadConfig } from './config.js';
import { npm } from './lib/commands.js';
import { downloadRepository, isAhead, latestRevision } from './lib/github.js';
import { fingerprint, reconcile } from './lib/release.js';
import { observe } from './lib/update-policy.js';

const CHECK_INTERVAL = 60 * 60_000;
const execute = promisify(execFile);
const bundled = fileURLToPath(new URL('../', import.meta.url));
const { dataDir } = loadConfig();
const updatesDir = path.join(dataDir, '.falix-updates');
const stateFile = path.join(updatesDir, 'state.json');
const releaseDir = sha => path.join(updatesDir, 'releases', sha);

const repository = process.env.FALIX_REPOSITORY || null;
const delay = Number(process.env.FALIX_UPDATE_DELAY_MINUTES || 60) * 60_000;
if (repository && !/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error('FALIX_REPOSITORY doit être au format propriétaire/dépôt');
if (!(delay >= 0)) throw new Error('FALIX_UPDATE_DELAY_MINUTES doit être un nombre positif');

let state = await fs.readFile(stateFile, 'utf8').then(JSON.parse, error => {
  if (error.code === 'ENOENT') return {};
  throw error;
});
const bundle = await fingerprint(bundled);
if (state.bundle !== bundle) {
  state = reconcile(state, bundle);
  await saveState();
  await fs.rm(path.join(updatesDir, 'releases'), { recursive: true, force: true });
}
let status = { enabled: Boolean(repository), available: false, installing: false, error: null };
let child;
let checking = false;
let applying = false;
let stopping = false;

async function saveState() {
  await fs.mkdir(updatesDir, { recursive: true });
  await fs.writeFile(`${stateFile}.tmp`, JSON.stringify(state, null, 2));
  await fs.rename(`${stateFile}.tmp`, stateFile);
}

function report(changes = {}) {
  status = { ...status, ...changes };
  if (child?.connected) child.send({ type: 'update-status', status });
}

function start() {
  child = spawn(process.execPath, ['src/server.js'], {
    cwd: repository && state.release ? releaseDir(state.release) : bundled,
    env: { ...process.env, DATA_DIR: dataDir },
    stdio: ['inherit', 'inherit', 'inherit', 'ipc']
  });
  child.on('message', message => {
    if (message?.type === 'ready') report();
    if (message?.type === 'apply-update' && status.available && !applying) void apply();
  });
  child.on('exit', code => {
    if (stopping) process.exit(0);
    if (!applying) process.exit(code || 1);
  });
}

async function installedRevision() {
  if (process.env.FALIX_REVISION) return process.env.FALIX_REVISION;
  return execute('git', ['rev-parse', 'HEAD'], { cwd: bundled }).then(({ stdout }) => stdout.trim(), () => null);
}

async function check() {
  if (checking || applying || stopping) return;
  checking = true;
  try {
    const sha = await latestRevision(repository);
    state.installed ??= await installedRevision() ?? sha;
    if (state.installed !== sha && !await isAhead(repository, state.installed, sha)) {
      throw new Error(`${repository} ne prolonge pas la version installée`);
    }
    const result = observe(state, sha, Date.now(), delay);
    state = result.state;
    await saveState();
    report({ available: result.available, error: null });
  } catch (error) {
    report({ available: false, error: error.message });
  } finally {
    checking = false;
  }
}

async function apply() {
  applying = true;
  report({ installing: true, available: false, error: null });
  const sha = state.candidate;
  const release = releaseDir(sha);
  const previous = state;
  try {
    await fs.rm(release, { recursive: true, force: true });
    await fs.mkdir(release, { recursive: true });
    await downloadRepository(repository, release, sha, { limits: false });
    const [command, args] = npm(['ci', '--omit=dev']);
    await execute(command, args, { cwd: release, timeout: 600_000, maxBuffer: 10 * 1024 * 1024 });
    await execute(process.execPath, ['--check', 'src/server.js'], { cwd: release });
    state = { bundle, installed: sha, release: sha, candidate: null, firstSeen: null };
    await saveState();
    if (child.exitCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve));
      child.kill('SIGTERM');
      await exited;
    }
    status = { ...status, installing: false };
    start();
    if (previous.release) await fs.rm(releaseDir(previous.release), { recursive: true, force: true });
  } catch (error) {
    state = previous;
    report({ installing: false, available: true, error: `Mise à jour impossible : ${error.message}` });
    if (child.exitCode !== null) start();
  } finally {
    applying = false;
  }
}

function shutdown() {
  stopping = true;
  child.kill('SIGTERM');
  setTimeout(() => process.exit(0), 7000).unref();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);

start();
if (repository) {
  void check();
  setInterval(() => void check(), CHECK_INTERVAL).unref();
}
