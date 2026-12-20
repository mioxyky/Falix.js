import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { x as extract } from 'tar';
import { observe } from './update-policy.js';

const execute = promisify(execFile);
const bundled = fileURLToPath(new URL('../', import.meta.url));
const data = path.resolve(process.env.DATA_DIR || './data');
const updates = path.join(data, '.falix-updates');
const stateFile = path.join(updates, 'state.json');
const repo = process.env.FALIX_REPOSITORY || 'mioxyky/Falix.js';
const delay = Number(process.env.FALIX_UPDATE_DELAY_MINUTES || 60) * 60000;
const interval = 60 * 60000;
if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !Number.isFinite(delay) || delay < 0) throw new Error('Configuration des mises à jour invalide');
await fs.mkdir(updates, { recursive:true });
let state = {};
try { state = JSON.parse(await fs.readFile(stateFile, 'utf8')); }
catch (e) { if (e.code !== 'ENOENT') throw e; }
async function save() {
  await fs.writeFile(stateFile + '.tmp', JSON.stringify(state, null, 2));
  await fs.rename(stateFile + '.tmp', stateFile);
}
if (!state.installed) {
  state.installed = process.env.FALIX_REVISION || null;
  if (!state.installed) {
    try { state.installed = (await execute('git', ['rev-parse', 'HEAD'], { cwd:bundled })).stdout.trim(); } catch {}
  }
}
let child, applying = false, checking = false, stopping = false;
let status = { enabled:true, available:false, installing:false, error:null };
function publish() { if (child?.connected) child.send({ type:'update-status', status }); }
function report(fields) { status = { ...status, ...fields }; publish(); }
function start() {
  const cwd = state.release ? path.join(updates, 'releases', state.release) : bundled;
  child = spawn(process.execPath, ['src/server.js'], {
    cwd, env:{ ...process.env, DATA_DIR:data }, stdio:['inherit','inherit','inherit','ipc']
  });
  child.on('message', message => {
    if (message?.type === 'ready') publish();
    if (message?.type === 'apply-update' && status.available && !applying) void apply();
  });
  child.on('exit', code => {
    if (!applying && !stopping) {
      console.error('Panel terminé (' + code + ')');
      process.exitCode = code || 1;
    }
  });
}
async function remote() {
  const r = await fetch('https://api.github.com/repos/' + repo + '/commits?per_page=1', {
    headers:{ 'User-Agent':'Falix.js', Accept:'application/vnd.github+json' }, signal:AbortSignal.timeout(20000)
  });
  if (!r.ok) throw new Error('GitHub · HTTP ' + r.status);
  const [commit] = await r.json();
  if (!/^[a-f0-9]{40}$/.test(commit?.sha || '')) throw new Error('Version GitHub invalide');
  return commit.sha;
}
async function isAhead(installed, latest) {
  if (!installed || installed === latest) return true;
  const r = await fetch('https://api.github.com/repos/' + repo + '/compare/' + installed + '...' + latest, {
    headers:{ 'User-Agent':'Falix.js', Accept:'application/vnd.github+json' }, signal:AbortSignal.timeout(20000)
  });
  if (!r.ok) throw new Error('Comparaison GitHub impossible · HTTP ' + r.status);
  return (await r.json()).status === 'ahead';
}
async function check() {
  if (checking || applying || stopping) return false;
  checking = true;
  try {
    const sha = await remote();
    if (!state.installed) state.installed = sha;
    if (!await isAhead(state.installed, sha)) {
      report({ available:false, error:'La branche GitHub ne prolonge pas la version installée.' });
      return false;
    }
    const result = observe(state, sha, Date.now(), delay);
    state = result.state;
    await save();
    report({ available:result.available, revision:sha, firstSeen:state.firstSeen, error:null });
    return result.available;
  } catch (e) {
    report({ available:false, error:e.message });
    return false;
  } finally { checking = false; }
}
async function apply() {
  if (!await check()) return;
  applying = true;
  report({ installing:true, available:false, error:null });
  const sha = state.candidate;
  const release = path.join(updates, 'releases', sha);
  try {
    await fs.rm(release, { recursive:true, force:true });
    await fs.mkdir(release, { recursive:true });
    const response = await fetch('https://codeload.github.com/' + repo + '/tar.gz/' + sha, { signal:AbortSignal.timeout(120000) });
    if (!response.ok || !response.body) throw new Error('Téléchargement impossible');
    await pipeline(Readable.fromWeb(response.body), extract({ cwd:release, strip:1 }));
    await fs.access(path.join(release, 'src/server.js'));
    await execute(process.platform === 'win32' ? process.execPath : 'npm',
      process.platform === 'win32' ? [path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'), 'ci', '--omit=dev'] : ['ci', '--omit=dev'],
      { cwd:release, timeout:600000, maxBuffer:10 * 1024 * 1024 });
    await execute(process.execPath, ['--check', 'src/server.js'], { cwd:release });
    const old = child;
    if (old && old.exitCode === null) {
      const exited = new Promise(resolve => old.once('exit', resolve));
      old.kill('SIGTERM');
      await exited;
    }
    state = { installed:sha, release:sha, candidate:null, firstSeen:null };
    await save();
    applying = false;
    status = { enabled:true, available:false, installing:false, revision:sha, error:null };
    start();
  } catch (e) {
    applying = false;
    report({ installing:false, available:true, error:'Mise à jour impossible · ' + e.message });
    if (!child || child.exitCode !== null) start();
  }
}
function shutdown() {
  stopping = true;
  if (child && child.exitCode === null) child.kill('SIGTERM');
  else process.exit(0);
  setTimeout(() => process.exit(0), 7000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
start();
void check();
setInterval(() => void check(), interval).unref();
