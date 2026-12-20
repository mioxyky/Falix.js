import fs from 'node:fs/promises';
import path from 'node:path';
import { conflict } from '../lib/errors.js';
import { downloadRepository, latestRevision } from '../lib/github.js';
import { exists, GENERATED_FOLDERS, resolveInside } from '../lib/paths.js';
import { observe } from '../lib/update-policy.js';

const STABILITY_DELAY = 60 * 60_000;

/** Importe les bots depuis GitHub et les garde à jour. */
export class RepositoryUpdater {
  #config;
  #store;
  #manager;
  #checking = false;

  constructor(config, store, manager) {
    this.#config = config;
    this.#store = store;
    this.#manager = manager;
  }

  /** Termine proprement une mise à jour coupée par un arrêt brutal, puis vide les fichiers temporaires. */
  async recover() {
    for (const bot of this.#store.all()) {
      const backup = this.#backup(bot);
      if (!bot.repoCandidate || !await exists(backup)) continue;
      const directory = this.#store.directory(bot);
      await fs.rm(directory, { recursive: true, force: true });
      await fs.rename(backup, directory);
      this.#manager.log(bot, 'Mise à jour interrompue, version précédente restaurée.');
    }
    for (const name of await fs.readdir(this.#config.importsDir)) {
      await fs.rm(path.join(this.#config.importsDir, name), { recursive: true, force: true });
    }
  }

  async import(repository, { name, runtime, entry, autoUpdate }) {
    const staging = await fs.mkdtemp(path.join(this.#config.importsDir, 'github-'));
    try {
      const revision = await latestRevision(repository);
      const files = await downloadRepository(repository, staging, revision);
      const bot = await this.#manager.create({
        name, runtime, entry, repository, revision, autoUpdate: autoUpdate === true
      }, staging);
      await this.#saveManifest(bot, files);
      return bot;
    } finally {
      await fs.rm(staging, { recursive: true, force: true });
    }
  }

  /** Cherche de nouveaux commits, et les installe si le bot l'autorise. */
  async checkAll() {
    if (this.#checking) return;
    this.#checking = true;
    try {
      const revisions = new Map();
      for (const bot of this.#store.all().filter(bot => bot.repository && bot.revision)) {
        if (this.#manager.session(bot).updating) continue;
        try {
          if (!revisions.has(bot.repository)) revisions.set(bot.repository, latestRevision(bot.repository));
          const sha = await revisions.get(bot.repository);
          const { state, available } = observe(
            { installed: bot.revision, candidate: bot.repoCandidate, firstSeen: bot.repoFirstSeen },
            sha, Date.now(), STABILITY_DELAY
          );
          Object.assign(bot, { repoCandidate: state.candidate, repoFirstSeen: state.firstSeen, updateAvailable: available });
          await this.#store.save();
          this.applyIfAutomatic(bot);
        } catch (error) {
          this.#manager.log(bot, `Vérification GitHub impossible : ${error.message}`);
        }
      }
    } finally {
      this.#checking = false;
    }
  }

  applyIfAutomatic(bot) {
    const { updating, status } = this.#manager.session(bot);
    if (bot.autoUpdate && bot.updateAvailable && !updating && ['running', 'stopped'].includes(status)) void this.apply(bot);
  }

  assertAvailable(bot) {
    const { updating, status } = this.#manager.session(bot);
    if (!bot.updateAvailable) throw conflict('Aucune mise à jour disponible');
    if (updating || !['running', 'stopped'].includes(status)) throw conflict('Une autre opération est en cours');
  }

  /** Installe la nouvelle version, ou restaure l'ancienne si quoi que ce soit échoue. */
  async apply(bot) {
    const manager = this.#manager;
    const session = manager.session(bot);
    const directory = this.#store.directory(bot);
    const backup = this.#backup(bot);
    const revision = bot.repoCandidate;
    const wasRunning = session.status === 'running';
    let staging;
    let replaced = false;
    session.updating = true;
    try {
      manager.log(bot, `Mise à jour vers ${revision.slice(0, 7)}…`);
      staging = await fs.mkdtemp(path.join(this.#config.importsDir, 'update-'));
      const files = await downloadRepository(bot.repository, staging, revision);
      if (!await exists(await resolveInside(staging, bot.entry))) {
        throw new Error(`${bot.entry} est absent de la nouvelle version`);
      }
      if (session.status === 'running') await manager.stop(bot);
      await this.#keepLocalFiles(bot, staging);

      await fs.rename(directory, backup);
      replaced = true;
      await fs.rename(staging, directory);
      if (await manager.hasManifest(bot) && !await manager.install(bot)) throw new Error('dépendances non installées');

      Object.assign(bot, { revision, repoCandidate: null, repoFirstSeen: null, updateAvailable: false });
      await this.#store.save();
      await this.#saveManifest(bot, files);
      replaced = false;
      await fs.rm(backup, { recursive: true, force: true }).catch(console.error);
      manager.log(bot, 'Mise à jour terminée.');
    } catch (error) {
      manager.log(bot, `Mise à jour annulée : ${error.message}`);
      if (replaced) {
        await fs.rm(directory, { recursive: true, force: true });
        await fs.rename(backup, directory);
        manager.log(bot, 'Version précédente restaurée.');
      }
    } finally {
      if (staging) await fs.rm(staging, { recursive: true, force: true }).catch(console.error);
      session.updating = false;
    }
    if (wasRunning && session.status === 'stopped') {
      await manager.start(bot).catch(error => manager.log(bot, `Redémarrage impossible : ${error.message}`));
    }
  }

  #backup(bot) { return path.join(this.#config.importsDir, `backup-${bot.id}`); }

  #saveManifest(bot, files) {
    return fs.writeFile(this.#store.manifest(bot), JSON.stringify(files));
  }

  /**
   * Recopie ce qui n'appartient pas au dépôt : .env, base de données, fichiers
   * ajoutés à la main. Les fichiers suivis par Git sont remplacés par la nouvelle version.
   */
  async #keepLocalFiles(bot, staging) {
    const source = this.#store.directory(bot);
    const tracked = new Set(await fs.readFile(this.#store.manifest(bot), 'utf8').then(JSON.parse, () => []));
    const visit = async folder => {
      for (const entry of await fs.readdir(path.join(source, folder), { withFileTypes: true })) {
        const relative = path.posix.join(folder, entry.name);
        const target = path.join(staging, relative);
        if (entry.isDirectory()) {
          if (!GENERATED_FOLDERS.has(entry.name)) await visit(relative);
        } else if (entry.isFile() && (relative === '.env' || (!tracked.has(relative) && !await exists(target)))) {
          await fs.mkdir(path.dirname(target), { recursive: true });
          await fs.copyFile(path.join(source, relative), target);
        }
      }
    };
    await visit('');
  }
}
