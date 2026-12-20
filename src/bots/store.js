import fs from 'node:fs/promises';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { formatEnv, readEnvText } from '../lib/env-file.js';

/** Métadonnées des bots, conservées dans bots.json. Les fichiers vivent à part. */
export class BotStore {
  #config;
  #bots = [];
  #writes = Promise.resolve();

  constructor(config) { this.#config = config; }

  async load() {
    for (const directory of [this.#config.botsDir, this.#config.importsDir, this.#config.manifestsDir]) {
      await fs.mkdir(directory, { recursive: true });
    }
    try {
      this.#bots = JSON.parse(await fs.readFile(this.#config.metadataFile, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await this.#migrateV1();
  }

  all() { return [...this.#bots]; }
  get(id) { return this.#bots.find(bot => bot.id === id); }
  directory(bot) { return path.join(this.#config.botsDir, bot.id); }
  manifest(bot) { return path.join(this.#config.manifestsDir, `${bot.id}.json`); }

  add(bot) { this.#bots.push(bot); return this.save(); }
  remove(bot) { this.#bots = this.#bots.filter(item => item !== bot); return this.save(); }

  /** Écritures en série et atomiques : le fichier n'est jamais à moitié écrit. */
  save() {
    const data = JSON.stringify(this.#bots, null, 2);
    const file = this.#config.metadataFile;
    const write = this.#writes.then(async () => {
      await fs.writeFile(`${file}.tmp`, data, { mode: 0o600 });
      await fs.rename(`${file}.tmp`, file);
    });
    this.#writes = write.catch(() => {});
    return write;
  }

  /**
   * La v1 gardait les variables dans bots.json en plus du .env. Le .env devient
   * la seule source ; les valeurs de bots.json, qui étaient prioritaires, le restent.
   */
  async #migrateV1() {
    const legacy = this.#bots.filter(bot => bot.env || 'needsEnv' in bot);
    if (!legacy.length) return;
    await fs.copyFile(this.#config.metadataFile, `${this.#config.metadataFile}.v1`);
    await fs.chmod(`${this.#config.metadataFile}.v1`, 0o600);
    for (const bot of legacy) {
      const directory = this.directory(bot);
      const current = parseEnv(await readEnvText(directory));
      const differs = Object.entries(bot.env || {}).some(([key, value]) => current[key] !== value);
      if (differs) {
        await fs.mkdir(directory, { recursive: true });
        await fs.writeFile(path.join(directory, '.env'), formatEnv({ ...current, ...bot.env }), { mode: 0o600 });
      }
      delete bot.env;
      delete bot.needsEnv;
    }
    await this.save();
  }
}
