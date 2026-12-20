import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

/** Empreinte du code livré avec l'installation (image Docker ou dossier cloné). */
export async function fingerprint(directory) {
  const hash = createHash('sha256');
  for (const folder of ['src', 'public']) {
    const entries = await fs.readdir(path.join(directory, folder), { recursive: true, withFileTypes: true });
    const files = entries.filter(entry => entry.isFile()).map(entry => path.join(entry.parentPath, entry.name)).sort();
    for (const file of files) hash.update(path.relative(directory, file)).update(await fs.readFile(file));
  }
  return hash.update(await fs.readFile(path.join(directory, 'package-lock.json'))).digest('hex');
}

/**
 * Une version téléchargée par le panel ne vaut que pour l'installation qui l'a
 * téléchargée. Si celle-ci a été mise à jour à la main depuis (git pull, image
 * reconstruite), l'ancienne version ne doit plus prendre sa place.
 */
export function reconcile(state, bundle) {
  return state.bundle === bundle ? state : { bundle };
}
