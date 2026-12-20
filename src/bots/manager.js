import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { npm, venvPython } from '../lib/commands.js';
import { readEnvText, suggestVariables } from '../lib/env-file.js';
import { badRequest, conflict } from '../lib/errors.js';
import { LogBuffer } from '../lib/log-buffer.js';
import { exists, resolveInside } from '../lib/paths.js';

const STOP_TIMEOUT = 5000;
const RUNTIMES = {
  javascript: { entry: 'index.js', manifest: 'package.json' },
  python: { entry: 'main.py', manifest: 'requirements.txt' }
};

/** Environnement transmis aux bots, sans la configuration propre au panel. */
function baseEnvironment() {
  const env = { ...process.env, PYTHONUNBUFFERED: '1' };
  for (const key of Object.keys(env)) {
    if (['PORT', 'HOST', 'DATA_DIR', 'PYTHON_BIN'].includes(key) || key.startsWith('FALIX_')) delete env[key];
  }
  return env;
}

function validName(name) {
  if (typeof name !== 'string' || !name.trim()) throw badRequest('Donnez un nom au bot');
  return name.trim().slice(0, 80);
}

/** Cycle de vie des bots : création, installation, démarrage, arrêt, suppression. */
export class BotManager {
  #config;
  #store;
  #sessions = new Map();

  constructor(config, store) {
    this.#config = config;
    this.#store = store;
  }

  /** État en mémoire d'un bot. `status` : stopped, starting, running ou installing. */
  session(bot) {
    let session = this.#sessions.get(bot.id);
    if (!session) {
      session = { status: 'stopped', updating: false, child: null, closed: null, stopping: false, startedAt: null, crash: null, log: new LogBuffer() };
      this.#sessions.set(bot.id, session);
    }
    return session;
  }

  log(bot, message) { this.session(bot).log.append(`${message}\n`); }

  view(bot) {
    const session = this.session(bot);
    const { id, name, runtime, entry, repository, revision, createdAt } = bot;
    return {
      id, name, runtime, entry, repository, revision, createdAt,
      autostart: bot.autostart === true,
      autoUpdate: bot.autoUpdate === true,
      updateAvailable: bot.updateAvailable === true,
      status: session.updating ? 'updating' : session.status,
      startedAt: session.startedAt,
      crash: session.crash
    };
  }

  assertNotUpdating(bot) {
    if (this.session(bot).updating) throw conflict('Une mise à jour est en cours');
  }

  assertIdle(bot, action) {
    this.assertNotUpdating(bot);
    const session = this.session(bot);
    if (session.status === 'installing') throw conflict('Une installation est en cours');
    if (session.status !== 'stopped') throw conflict(`Arrêtez le bot avant ${action}`);
  }

  /** Crée un bot à partir d'un dossier temporaire, qui est déplacé et non copié. */
  async create({ name, runtime, entry, ...extra }, staging) {
    name = validName(name);
    if (!Object.hasOwn(RUNTIMES, runtime)) throw badRequest('Langage inconnu');
    entry = (typeof entry === 'string' && entry.trim()) || RUNTIMES[runtime].entry;
    await this.#assertEntry(staging, entry);

    const bot = {
      id: randomUUID(), name, runtime, entry, ...extra,
      suggestedEnv: await suggestVariables(staging),
      createdAt: new Date().toISOString()
    };
    const directory = this.#store.directory(bot);
    await fs.rename(staging, directory);
    try {
      await this.#store.add(bot);
    } catch (error) {
      await this.#store.remove(bot).catch(() => {});
      await fs.rm(directory, { recursive: true, force: true });
      throw error;
    }
    this.log(bot, 'Import terminé.');
    if (await this.hasManifest(bot)) void this.install(bot);
    return bot;
  }

  async configure(bot, changes) {
    const next = {};
    if ('name' in changes) next.name = validName(changes.name);
    if ('entry' in changes) {
      await this.#assertEntry(this.#store.directory(bot), changes.entry);
      next.entry = changes.entry;
    }
    for (const key of ['autostart', 'autoUpdate']) {
      if (!(key in changes)) continue;
      if (typeof changes[key] !== 'boolean') throw badRequest('Réglage invalide');
      next[key] = changes[key];
    }
    if (next.autoUpdate && !bot.repository) throw badRequest('Ce bot ne vient pas de GitHub');
    Object.assign(bot, next);
    await this.#store.save();
  }

  async missingVariables(bot) {
    const env = parseEnv(await readEnvText(this.#store.directory(bot)));
    return (bot.suggestedEnv || []).filter(key => !env[key]);
  }

  hasManifest(bot) {
    return exists(path.join(this.#store.directory(bot), RUNTIMES[bot.runtime].manifest));
  }

  async start(bot) {
    const session = this.session(bot);
    if (session.status !== 'stopped') throw conflict('Le bot est déjà actif');
    session.status = 'starting';
    try {
      const directory = this.#store.directory(bot);
      await this.#assertEntry(directory, bot.entry);
      const env = parseEnv(await readEnvText(directory));
      let command = process.execPath;
      if (bot.runtime === 'python') {
        const venv = venvPython(directory);
        command = await exists(venv) ? venv : this.#config.python;
      }
      this.log(bot, 'Démarrage…');
      session.crash = null;
      session.startedAt = Date.now();
      this.#run(bot, 'running', command, [bot.entry], env);
    } catch (error) {
      session.status = 'stopped';
      throw error;
    }
  }

  /** Se termine quand le processus est réellement arrêté. */
  async stop(bot) {
    const session = this.session(bot);
    if (session.status !== 'running') throw conflict('Le bot est déjà arrêté');
    const { child, closed } = session;
    session.stopping = true;
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), STOP_TIMEOUT);
    await closed;
    clearTimeout(timer);
  }

  write(bot, text) {
    const { status, child } = this.session(bot);
    if (typeof text !== 'string' || text.length > 4096) throw badRequest('Entrée invalide');
    if (status !== 'running' || !child.stdin.writable) throw conflict('Le bot est arrêté');
    child.stdin.write(`${text}\n`);
  }

  /** Installe les dépendances. Renvoie `false` en cas d'échec, détaillé dans la console. */
  async install(bot) {
    const session = this.session(bot);
    if (session.status !== 'stopped') throw conflict('Arrêtez le bot avant d’installer ses dépendances');
    session.status = 'installing';
    this.log(bot, 'Installation des dépendances…');
    try {
      if (!await this.hasManifest(bot)) throw new Error(`${RUNTIMES[bot.runtime].manifest} introuvable`);
      const steps = bot.runtime === 'javascript'
        ? [npm(['install', '--no-audit', '--no-fund'])]
        : [
            [this.#config.python, ['-m', 'venv', '.venv']],
            [venvPython(this.#store.directory(bot)), ['-m', 'pip', 'install', '--disable-pip-version-check', '-r', 'requirements.txt']]
          ];
      for (const [command, args] of steps) {
        const code = await this.#run(bot, 'installing', command, args);
        if (code !== 0) throw new Error(`la commande a échoué (code ${code})`);
      }
      this.log(bot, 'Dépendances installées.');
      return true;
    } catch (error) {
      this.log(bot, `Installation interrompue : ${error.message}`);
      return false;
    } finally {
      session.status = 'stopped';
    }
  }

  async remove(bot) {
    this.assertIdle(bot, 'de le supprimer');
    await this.#store.remove(bot);
    this.#sessions.delete(bot.id);
    await fs.rm(this.#store.directory(bot), { recursive: true, force: true });
    await fs.rm(this.#store.manifest(bot), { force: true });
  }

  /** Lance les bots en démarrage automatique, et ceux de `resume`, en ligne avant une mise à jour du panel. */
  async startAll(resume = []) {
    for (const bot of this.#store.all().filter(bot => bot.autostart || resume.includes(bot.id))) {
      await this.start(bot).catch(error => this.log(bot, `Démarrage automatique impossible : ${error.message}`));
    }
  }

  runningIds() {
    return this.#store.all().filter(bot => this.session(bot).status === 'running').map(bot => bot.id);
  }

  /** Vrai si un bot s'installe ou se met à jour : l'interrompre le laisserait à moitié installé. */
  isBusy() {
    return [...this.#sessions.values()].some(session => session.updating || session.status === 'installing');
  }

  async stopAll() {
    await Promise.all([...this.#sessions.values()].filter(session => session.child).map(session => {
      session.stopping = true;
      session.child.kill('SIGTERM');
      setTimeout(() => session.child?.kill('SIGKILL'), STOP_TIMEOUT).unref();
      return session.closed;
    }));
  }

  async #assertEntry(directory, entry) {
    const file = await resolveInside(directory, entry);
    const stat = await fs.stat(file).catch(() => null);
    if (!stat?.isFile()) throw badRequest(`Fichier de démarrage introuvable : ${entry}`);
  }

  #run(bot, status, command, args, env = {}) {
    const session = this.session(bot);
    const child = spawn(command, args, {
      cwd: this.#store.directory(bot),
      env: { ...baseEnvironment(), ...env },
      stdio: 'pipe',
      windowsHide: true
    });
    Object.assign(session, { child, status, stopping: false });
    child.stdin.on('error', () => {});
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', data => session.log.append(data));
    }
    child.on('error', error => this.log(bot, `Erreur : ${error.message}`));
    session.closed = new Promise(resolve => child.on('close', (code, signal) => {
      session.child = null;
      if (status === 'running') {
        session.status = 'stopped';
        session.startedAt = null;
        if (!session.stopping && code !== 0) session.crash = signal || `code ${code}`;
        this.log(bot, session.stopping ? 'Bot arrêté.' : `Le bot s’est terminé (${signal || `code ${code}`}).`);
      }
      resolve(code ?? signal);
    }));
    return session.closed;
  }
}
