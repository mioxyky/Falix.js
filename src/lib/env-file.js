import fs from 'node:fs/promises';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { GENERATED_FOLDERS } from './paths.js';

const SOURCE_FILE = /\.(?:js|mjs|cjs|ts|py)$/;
const MAX_SCANNED_SIZE = 256_000;
const SYSTEM_VARIABLES = new Set(['NODE_ENV', 'PATH', 'HOME', 'USER', 'PWD', 'TZ']);
const REFERENCE = new RegExp([
  /process\.env\.([A-Za-z_]\w*)/,
  /(?:process\.env\[|os\.environ\[|os\.getenv\(\s*|os\.environ\.get\(\s*)["']([A-Za-z_]\w*)["']/
].map(pattern => pattern.source).join('|'), 'g');

const readIfExists = file => fs.readFile(file, 'utf8').catch(error => {
  if (error.code === 'ENOENT') return '';
  throw error;
});

export const readEnvText = directory => readIfExists(path.join(directory, '.env'));

/** Écrit un objet au format .env, avec des guillemets seulement si nécessaire. */
export function formatEnv(env) {
  return Object.entries(env).map(([key, value]) => {
    const candidates = [value, `'${value}'`, `"${value}"`, `\`${value}\``];
    const line = candidates.map(text => `${key}=${text}`).find(text => parseEnv(text)[key] === value);
    if (!line) throw new Error(`Valeur de ${key} impossible à écrire dans un fichier .env`);
    return line + '\n';
  }).join('');
}

/** Cherche les variables attendues par un bot : modèles .env, puis code source. */
export async function suggestVariables(directory) {
  const keys = new Set();
  for (const name of ['.env.example', '.env.sample', '.env.template']) {
    Object.keys(parseEnv(await readIfExists(path.join(directory, name)))).forEach(key => keys.add(key));
  }
  async function scan(folder) {
    for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory() && !GENERATED_FOLDERS.has(entry.name)) await scan(file);
      if (!entry.isFile() || !SOURCE_FILE.test(entry.name)) continue;
      if ((await fs.stat(file)).size > MAX_SCANNED_SIZE) continue;
      for (const match of (await fs.readFile(file, 'utf8')).matchAll(REFERENCE)) keys.add(match[1] || match[2]);
    }
  }
  await scan(directory);
  return [...keys].filter(key => !SYSTEM_VARIABLES.has(key)).sort();
}
