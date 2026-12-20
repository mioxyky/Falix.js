import fs from 'node:fs/promises';
import path from 'node:path';
import { c as createArchive } from 'tar';
import { badRequest, conflict, HttpError, notFound } from '../lib/errors.js';
import { exists, resolveInside } from '../lib/paths.js';

export const MAX_TEXT_SIZE = 1024 * 1024;

const versionOf = stat => `${stat.mtimeMs}-${stat.size}`;
const collator = new Intl.Collator('fr', { numeric: true });

async function statOrFail(file) {
  const stat = await fs.stat(file).catch(() => null);
  if (!stat) throw notFound('Ce fichier n’existe plus');
  return stat;
}

async function makeParent(file) {
  await fs.mkdir(path.dirname(file), { recursive: true }).catch(error => {
    if (['EEXIST', 'ENOTDIR'].includes(error.code)) throw conflict('Un fichier porte déjà le nom de ce dossier');
    throw error;
  });
}

/** Opérations sur les fichiers d'un bot. Tous les chemins sont relatifs à `root`. */
export class BotFiles {
  #root;
  #temp;

  /** `temp` doit être sur le même volume que `root`, pour que `rename` soit atomique. */
  constructor(root, temp) {
    this.#root = root;
    this.#temp = temp;
  }

  async list(relative = '') {
    const directory = await resolveInside(this.#root, relative, { allowRoot: true });
    if (!(await statOrFail(directory)).isDirectory()) throw badRequest('Ce n’est pas un dossier');
    const entries = await Promise.all((await fs.readdir(directory)).map(async name => {
      const file = path.join(directory, name);
      const link = await fs.lstat(file).catch(() => null);
      if (!link) return null;
      const stat = link.isSymbolicLink() ? await fs.stat(file).catch(() => link) : link;
      return {
        name,
        type: stat.isDirectory() ? 'folder' : 'file',
        link: link.isSymbolicLink(),
        size: stat.isDirectory() ? null : stat.size,
        modified: stat.mtimeMs
      };
    }));
    return entries.filter(Boolean).sort((a, b) =>
      (a.type === 'file') - (b.type === 'file') || collator.compare(a.name, b.name));
  }

  async read(relative) {
    const file = await resolveInside(this.#root, relative);
    const stat = await statOrFail(file);
    if (!stat.isFile()) throw badRequest('Ce n’est pas un fichier');
    if (stat.size > MAX_TEXT_SIZE) throw new HttpError(413, 'Fichier trop lourd pour l’éditeur (1 Mo maximum)');
    try {
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await fs.readFile(file));
      if (text.includes('\0')) throw new TypeError();
      return { text, version: versionOf(stat) };
    } catch (error) {
      if (error instanceof TypeError) throw new HttpError(415, 'Ce fichier n’est pas du texte');
      throw error;
    }
  }

  /**
   * Enregistre un fichier texte. `version` est celle reçue à la lecture ; si le
   * fichier a changé depuis, l'écriture est refusée. `null` crée un nouveau
   * fichier, `undefined` écrase sans vérifier.
   */
  async write(relative, text, version) {
    if (typeof text !== 'string') throw badRequest('Contenu invalide');
    if (Buffer.byteLength(text) > MAX_TEXT_SIZE) throw new HttpError(413, 'Fichier trop lourd (1 Mo maximum)');
    const file = await resolveInside(this.#root, relative);
    const stat = await fs.stat(file).catch(() => null);
    if (stat && !stat.isFile()) throw conflict('Un dossier porte déjà ce nom');
    if (version === null && stat) throw conflict('Ce nom est déjà utilisé');
    if (version && version !== (stat && versionOf(stat))) {
      throw conflict('Le fichier a été modifié ou supprimé entre-temps', { changed: true });
    }
    await makeParent(file);
    const directory = await fs.mkdtemp(path.join(this.#temp, 'write-'));
    try {
      const draft = path.join(directory, 'file');
      await fs.writeFile(draft, text);
      if (stat) await fs.chmod(draft, stat.mode);
      await fs.rename(draft, file);
    } finally {
      await fs.rm(directory, { recursive: true, force: true });
    }
    return { version: versionOf(await fs.stat(file)) };
  }

  async createFolder(relative) {
    const directory = await resolveInside(this.#root, relative);
    if (await exists(directory)) throw conflict('Ce nom est déjà utilisé');
    await makeParent(directory);
    await fs.mkdir(directory);
  }

  async move(from, to) {
    const source = await resolveInside(this.#root, from, { followLast: false });
    const target = await resolveInside(this.#root, to, { followLast: false });
    if (!await exists(source)) throw notFound('Ce fichier n’existe plus');
    if (source === target) return;
    if (target.startsWith(source + path.sep)) throw badRequest('Un dossier ne peut pas être déplacé dans lui-même');
    if (await exists(target)) throw conflict('Ce nom est déjà utilisé');
    await makeParent(target);
    await fs.rename(source, target);
  }

  async remove(relative) {
    const target = await resolveInside(this.#root, relative, { followLast: false });
    if (!await exists(target)) throw notFound('Ce fichier n’existe plus');
    await fs.rm(target, { recursive: true });
  }

  /** Range des fichiers déjà reçus (`{ source, path }`). Tout est vérifié avant d'écrire. */
  async store(uploads, { overwrite = false } = {}) {
    const targets = [];
    const existing = [];
    for (const { source, path: relative } of uploads) {
      const target = await resolveInside(this.#root, relative);
      const stat = await fs.stat(target).catch(() => null);
      if (stat?.isDirectory()) throw conflict(`Un dossier porte déjà le nom ${relative}`);
      if (stat) existing.push(relative);
      targets.push({ source, target });
    }
    if (existing.length && !overwrite) throw conflict('Des fichiers existent déjà', { existing });
    for (const { source, target } of targets) {
      await makeParent(target);
      await fs.copyFile(source, target);
    }
  }

  /** Fichier à envoyer tel quel, ou archive .tar.gz pour un dossier. */
  async download(relative = '') {
    const file = await resolveInside(this.#root, relative, { allowRoot: true });
    const stat = await statOrFail(file);
    const name = path.basename(relative);
    if (stat.isFile()) return { name, file };
    if (!stat.isDirectory()) throw badRequest('Téléchargement impossible');
    return { name: `${name || 'bot'}.tar.gz`, stream: createArchive({ cwd: file, gzip: true, portable: true }, ['.']) };
  }
}
