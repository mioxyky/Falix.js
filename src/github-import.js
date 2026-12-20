import fs from 'node:fs/promises';
import path from 'node:path';
import { x as extract } from 'tar';
import { parseEnv } from 'node:util';

const ignored = new Set(['node_modules', '.venv', 'venv', '.git', '__pycache__']);
export function repositoryFromUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Lien GitHub invalide'); }
  const parts = url.pathname.replace(/\/$/, '').split('/').filter(Boolean);
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || parts.length !== 2 ||
      parts.some(p => !/^[\w.-]+$/.test(p) || p === '.' || p === '..')) {
    throw new Error('Utilisez le lien du dépôt https://github.com/propriétaire/dépôt');
  }
  return parts[0] + '/' + parts[1].replace(/\.git$/, '');
}
export async function latestRevision(repo) {
  const response = await fetch('https://api.github.com/repos/' + repo + '/commits?per_page=1', {
    headers:{ 'User-Agent':'Falix.js', Accept:'application/vnd.github+json' }, signal:AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error('Dépôt public inaccessible · HTTP ' + response.status);
  const [commit] = await response.json();
  if (!/^[a-f0-9]{40}$/.test(commit?.sha || '')) throw new Error('Version GitHub invalide');
  return commit.sha;
}
export async function downloadRepository(repo, directory, revision) {
  const response = await fetch('https://api.github.com/repos/' + repo + '/tarball' + (revision ? '/' + revision : ''), {
    headers:{ 'User-Agent':'Falix.js', Accept:'application/vnd.github+json' },
    signal:AbortSignal.timeout(120000)
  });
  if (!response.ok || !response.body) throw new Error('Dépôt public inaccessible · HTTP ' + response.status);
  let count = 0, bytes = 0, exceeded = false;
  await extract({
    input:response.body, cwd:directory, strip:1,
    filter(name, entry) {
      const parts = name.split('/').slice(1);
      if (parts.some(p => ignored.has(p))) return false;
      if (entry.type === 'File') {
        count++; bytes += entry.size;
        if (count > 1000 || bytes > 100 * 1024 * 1024) { exceeded = true; return false; }
      }
      return true;
    }
  });
  if (exceeded) throw new Error('Dépôt trop volumineux · maximum 1 000 fichiers et 100 Mo');
  return count;
}
export async function environmentInfo(directory) {
  let envText;
  try { envText = await fs.readFile(path.join(directory, '.env'), 'utf8'); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  const keys = new Set();
  for (const name of ['.env.example', '.env.sample', '.env.template']) {
    try {
      const example = await fs.readFile(path.join(directory, name), 'utf8');
      Object.keys(parseEnv(example)).forEach(key => keys.add(key));
    } catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
  async function scan(dir) {
    for (const item of await fs.readdir(dir, { withFileTypes:true })) {
      const file = path.join(dir, item.name);
      if (item.isDirectory() && !ignored.has(item.name)) await scan(file);
      else if (item.isFile() && /\.(?:js|mjs|cjs|ts|py)$/.test(item.name)) {
        if ((await fs.stat(file)).size > 256000) continue;
        const text = await fs.readFile(file, 'utf8');
        for (const match of text.matchAll(/process\.env\.([A-Za-z_][A-Za-z0-9_]*)|(?:process\.env\[|os\.environ\[|os\.getenv\(\s*|os\.environ\.get\(\s*)["']([A-Za-z_][A-Za-z0-9_]*)["']/g)) {
          keys.add(match[1] || match[2]);
        }
      }
    }
  }
  if (envText === undefined) await scan(directory);
  return { envText, keys:[...keys].sort() };
}
