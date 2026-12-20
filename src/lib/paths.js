import fs from 'node:fs/promises';
import path from 'node:path';
import { badRequest } from './errors.js';

/** Dossiers générés localement, jamais importés ni recopiés. */
export const GENERATED_FOLDERS = new Set(['node_modules', '.venv', 'venv', '.git', '__pycache__']);

export const exists = file => fs.lstat(file).then(() => true, () => false);

function segments(relative) {
  if (typeof relative !== 'string' || /[\\\0]/.test(relative)) throw badRequest('Chemin invalide');
  const parts = relative.split('/');
  if (parts.some(part => !part || part === '.' || part === '..')) throw badRequest('Chemin invalide');
  return parts;
}

/**
 * Traduit un chemin relatif reçu du navigateur en chemin absolu, en garantissant
 * qu'il reste dans `root` même à travers des liens symboliques.
 *
 * `followLast: false` désigne le lien lui-même plutôt que sa cible
 * (renommage, suppression).
 */
export async function resolveInside(root, relative, { allowRoot = false, followLast = true } = {}) {
  const base = await fs.realpath(root);
  if (allowRoot && (relative === '' || relative === undefined)) return base;

  const parts = segments(relative);
  let current = base;
  for (const [index, part] of parts.entries()) {
    const next = path.join(current, part);
    const isLast = index === parts.length - 1;
    const stat = await fs.lstat(next).catch(error => {
      if (error.code === 'ENOENT') return null;
      if (error.code === 'ENOTDIR') throw badRequest('Chemin invalide');
      throw error;
    });
    if (!stat) return path.join(current, ...parts.slice(index));
    if (stat.isSymbolicLink() && (!isLast || followLast)) {
      current = await fs.realpath(next).catch(() => { throw badRequest('Lien symbolique cassé'); });
      if (current !== base && !current.startsWith(base + path.sep)) {
        throw badRequest('Ce lien pointe hors du dossier du bot');
      }
    } else {
      current = next;
    }
  }
  return current;
}
