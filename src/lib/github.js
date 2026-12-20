import { x as extract } from 'tar';
import { badRequest, HttpError } from './errors.js';
import { GENERATED_FOLDERS } from './paths.js';

const API = 'https://api.github.com/repos/';
const MAX_FILES = 1000;
const MAX_BYTES = 100 * 1024 * 1024;

async function request(path, timeout = 20_000) {
  let response;
  try {
    response = await fetch(API + path, {
      headers: { 'User-Agent': 'Falix.js', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(timeout)
    });
  } catch {
    throw new HttpError(502, 'GitHub est injoignable');
  }
  if (response.status === 404) throw new HttpError(404, 'Dépôt introuvable ou privé');
  if (response.status === 403 || response.status === 429) {
    throw new HttpError(503, 'Limite de requêtes GitHub atteinte, réessayez plus tard');
  }
  if (!response.ok || !response.body) throw new HttpError(502, `GitHub a répondu HTTP ${response.status}`);
  return response;
}

export function repositoryFromUrl(value) {
  const url = URL.parse(String(value));
  const parts = url?.pathname.split('/').filter(Boolean) ?? [];
  const valid = url?.protocol === 'https:' && url.hostname === 'github.com' && parts.length === 2 &&
    parts.every(part => /^[\w.-]+$/.test(part) && part !== '.' && part !== '..');
  if (!valid) throw badRequest('Lien attendu : https://github.com/propriétaire/dépôt');
  return `${parts[0]}/${parts[1].replace(/\.git$/, '')}`;
}

export async function latestRevision(repository) {
  const [commit] = await (await request(`${repository}/commits?per_page=1`)).json();
  if (!/^[a-f0-9]{40}$/.test(commit?.sha || '')) throw new HttpError(502, 'Réponse GitHub inattendue');
  return commit.sha;
}

export async function isAhead(repository, base, head) {
  return (await (await request(`${repository}/compare/${base}...${head}`)).json()).status === 'ahead';
}

/** Résultat de la CI d'un commit : `success`, `pending`, `failure`, ou `none` s'il n'y en a pas. */
export async function checksStatus(repository, sha) {
  const { check_runs: runs } = await (await request(`${repository}/commits/${sha}/check-runs?per_page=100`)).json();
  if (!runs.length) return 'none';
  if (runs.some(run => ['failure', 'timed_out', 'cancelled', 'action_required'].includes(run.conclusion))) return 'failure';
  return runs.every(run => run.status === 'completed') ? 'success' : 'pending';
}

/** Extrait une révision dans `directory` et renvoie la liste des fichiers écrits. */
export async function downloadRepository(repository, directory, revision, { limits = true } = {}) {
  const response = await request(`${repository}/tarball/${revision}`, 120_000);
  const files = [];
  let bytes = 0;
  let exceeded = false;
  await extract({
    input: response.body,
    cwd: directory,
    strip: 1,
    filter(name, entry) {
      const parts = name.split('/').slice(1);
      if (parts.some(part => GENERATED_FOLDERS.has(part))) return false;
      if (entry.type === 'File') {
        bytes += entry.size;
        exceeded ||= limits && (files.length >= MAX_FILES || bytes > MAX_BYTES);
        if (exceeded) return false;
        files.push(parts.join('/'));
      }
      return true;
    }
  });
  if (exceeded) throw new HttpError(413, 'Dépôt trop volumineux : 1 000 fichiers et 100 Mo maximum');
  return files;
}
