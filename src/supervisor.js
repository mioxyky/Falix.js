/**
 * Lance le panel et applique ses mises à jour. Chaque version est téléchargée dans
 * le dossier de données puis lancée à la place de la précédente.
 */
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { loadConfig } from './config.js';
import { npm } from './lib/commands.js';
import { checksStatus, downloadRepository, isAhead, latestRevision } from './lib/github.js';
import { fingerprint, reconcile } from './lib/release.js';
import { observe } from './lib/update-policy.js';

// Une nouvelle version doit démarrer dans ce délai, puis tenir quelques secondes.
const START_TIMEOUT = 60_000;
const TRIAL_DURATION = 5000;
// Temps laissé à GitHub pour lancer la CI d'un commit tout juste poussé.
const CHECKS_GRACE = 2 * 60_000;
const STOP_TIMEOUT = 15 * 60_000;
const execute = promisify(execFile);
const bundled = fileURLToPath(new URL('../', import.meta.url));
const { dataDir } = loadConfig();
const updatesDir = path.join(dataDir, '.falix-updates');
const stateFile = path.join(updatesDir, 'state.json');
const releaseDir = sha => path.join(updatesDir, 'releases', sha);

const repository = process.env.FALIX_REPOSITORY || null;
const automatic = process.env.FALIX_AUTO_UPDATE !== 'false';
const minutes = (name, fallback) => {
  const value = Number(process.env[name] || fallback);
  if (!(value >= 0)) throw new Error(`${name} doit être un nombre positif`);
  return value * 60_000;
};
const stability = minutes('FALIX_UPDATE_DELAY_MINUTES', 0);
const checkInterval = Math.max(minutes('FALIX_UPDATE_INTERVAL_MINUTES', 5), 1000);
if (repository && !/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error('FALIX_REPOSITORY doit être au format propriétaire/dépôt');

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

const currentDirectory = () => repository && state.release ? releaseDir(state.release) : bundled;

function start(directory, resume = []) {
  child = spawn(process.execPath, ['src/server.js'], {
    cwd: directory,
    env: { ...process.env, DATA_DIR: dataDir, FALIX_RESUME: resume.join(',') },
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

/** Arrête le panel et renvoie les bots qui étaient en ligne. */
async function stopForUpdate() {
  let resume = [];
  let acknowledged = false;
  const exited = new Promise(resolve => child.once('exit', resolve));
  child.on('message', message => {
    if (message?.type === 'stopping') acknowledged = true;
    if (message?.type === 'resume') resume = message.bots;
  });
  child.send({ type: 'stop-for-update' });
  // Une version qui ne connaît pas ce message est arrêtée normalement.
  const unanswered = setTimeout(() => { if (!acknowledged) child.kill('SIGTERM'); }, 5000);
  const stuck = setTimeout(() => child.kill('SIGKILL'), STOP_TIMEOUT);
  await exited;
  clearTimeout(unanswered);
  clearTimeout(stuck);
  return resume;
}

/** Vrai si le panel qui vient d'être lancé répond et ne plante pas aussitôt. */
async function isHealthy() {
  const trial = child;
  const ready = new Promise(resolve => {
    trial.on('message', message => { if (message?.type === 'ready') resolve(true); });
    trial.once('exit', () => resolve(false));
  });
  if (!await Promise.race([ready, delay(START_TIMEOUT, false, { ref: false })])) return false;
  await delay(TRIAL_DURATION);
  return trial.exitCode === null && trial.signalCode === null;
}

async function installedRevision() {
  if (process.env.FALIX_REVISION) return process.env.FALIX_REVISION;
  return execute('git', ['rev-parse', 'HEAD'], { cwd: bundled }).then(({ stdout }) => stdout.trim(), () => null);
}

async function check() {
  if (checking || applying || stopping) return;
  checking = true;
  let install = false;
  try {
    const sha = await latestRevision(repository);
    state.installed ??= await installedRevision() ?? sha;
    // Un candidat déjà connu a déjà été comparé : GitHub limite à 60 requêtes par heure.
    if (![state.installed, state.candidate].includes(sha) && !await isAhead(repository, state.installed, sha)) {
      throw new Error(`${repository} ne prolonge pas la version installée`);
    }
    const result = observe(state, sha, Date.now(), stability);
    state = result.state;
    await saveState();
    if (sha === state.failed) throw new Error(`La version ${sha.slice(0, 7)} ne fonctionne pas, la précédente est conservée`);
    const available = result.available && await passesChecks(sha);
    report({ available: available && !automatic, error: null });
    install = available && automatic;
  } catch (error) {
    report({ available: false, error: error.message });
  } finally {
    checking = false;
  }
  if (install) await apply();
}

async function passesChecks(sha) {
  const checks = await checksStatus(repository, sha);
  if (checks === 'failure') throw new Error(`Les tests de la version ${sha.slice(0, 7)} ont échoué, elle n’est pas installée`);
  return checks === 'success' || (checks === 'none' && Date.now() - state.firstSeen >= CHECKS_GRACE);
}

async function apply() {
  if (applying || stopping) return;
  applying = true;
  report({ installing: true, available: false, error: null });
  const sha = state.candidate;
  const release = releaseDir(sha);
  const previous = state.release;
  let resume = null;
  try {
    await fs.rm(release, { recursive: true, force: true });
    await fs.mkdir(release, { recursive: true });
    await downloadRepository(repository, release, sha, { limits: false });
    const [command, args] = npm(['ci', '--omit=dev']);
    await execute(command, args, { cwd: release, timeout: 600_000, maxBuffer: 10 * 1024 * 1024 });

    resume = await stopForUpdate();
    start(release, resume);
    if (!await isHealthy()) {
      state.failed = sha;
      throw new Error('la nouvelle version ne démarre pas');
    }
    // Enregistré seulement maintenant : après une coupure, c'est l'ancienne version qui repart.
    state = { bundle, installed: sha, release: sha, candidate: null, firstSeen: null };
    await saveState();
    report({ installing: false });
    console.log(`Panel mis à jour vers ${sha.slice(0, 7)}`);
    if (previous && previous !== sha) await fs.rm(releaseDir(previous), { recursive: true, force: true });
  } catch (error) {
    console.error(`Mise à jour du panel impossible : ${error.message}`);
    status = { ...status, installing: false, available: !automatic && !state.failed, error: `Mise à jour impossible : ${error.message}` };
    if (resume) {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = new Promise(resolve => child.once('exit', resolve));
        child.kill('SIGKILL');
        await exited;
      }
      start(currentDirectory(), resume);
    }
    await saveState().catch(console.error);
    await fs.rm(release, { recursive: true, force: true }).catch(console.error);
    report();
  } finally {
    applying = false;
  }
  if (child.exitCode !== null || child.signalCode !== null) process.exit(1);
}

function shutdown() {
  stopping = true;
  child.kill('SIGTERM');
  setTimeout(() => process.exit(0), 7000).unref();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);

start(currentDirectory());
if (repository) {
  void check();
  setInterval(() => void check(), checkInterval).unref();
}
