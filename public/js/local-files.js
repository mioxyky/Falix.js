/** Lecture des fichiers choisis ou déposés par l'utilisateur. */
const GENERATED = new Set(['node_modules', '.venv', 'venv', '.git', '__pycache__']);
const MAX_FILES = 1000;
const MAX_SIZE = 20 * 1024 * 1024;

const generated = path => path.split('/').slice(0, -1).some(part => GENERATED.has(part));

export const fromInput = input =>
  [...input.files].map(file => ({ file, path: file.webkitRelativePath || file.name })).filter(entry => !generated(entry.path));

/** À appeler pendant l'événement `drop` : les éléments ne sont plus lisibles ensuite. */
export async function fromDrop(dataTransfer) {
  const roots = [...dataTransfer.items].map(item => item.webkitGetAsEntry?.()).filter(Boolean);
  const entries = [];
  async function visit(entry, path) {
    if (entry.isFile) {
      entries.push({ path, file: await new Promise((resolve, reject) => entry.file(resolve, reject)) });
    } else if (!GENERATED.has(entry.name)) {
      const reader = entry.createReader();
      // readEntries renvoie au plus 100 éléments à la fois.
      for (let batch; (batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject))).length;) {
        for (const child of batch) await visit(child, `${path}/${child.name}`);
      }
    }
  }
  for (const root of roots) await visit(root, root.name);
  return entries;
}

export function checkLimits(entries) {
  if (!entries.length) throw new Error('Aucun fichier à envoyer');
  if (entries.length > MAX_FILES) throw new Error(`${entries.length} fichiers : le maximum est de 1 000 par envoi`);
  const heavy = entries.find(entry => entry.file.size > MAX_SIZE);
  if (heavy) throw new Error(`${heavy.path} dépasse 20 Mo`);
}

/** Retire le dossier racine commun : « mon-bot/index.js » devient « index.js ». */
export function withoutRoot(entries) {
  const root = entries[0]?.path.split('/')[0];
  const shared = entries.every(entry => entry.path.startsWith(`${root}/`));
  return shared ? { root, entries: entries.map(entry => ({ ...entry, path: entry.path.slice(root.length + 1) })) } : { root: '', entries };
}

export const isFileDrag = event => event.dataTransfer?.types.includes('Files');
