import { api, upload } from './api.js';
import { askText, attempt, confirmAction, el, icon, setIcon, toast } from './dom.js';
import { createCodeArea } from './editor.js';
import { fileIcon } from './file-icons.js';
import { fileSize } from './format.js';
import { checkLimits, fromDrop, fromInput, isFileDrag } from './local-files.js';
import { fold, pop, spin, unfold } from './motion.js';

const join = (folder, name) => folder ? `${folder}/${name}` : name;
const parentOf = path => path.split('/').slice(0, -1).join('/');
const inside = (path, folder) => path === folder || path.startsWith(`${folder}/`);

/** Gestionnaire de fichiers : arborescence à gauche, éditeur à droite. */
export function createFiles(url, bot) {
  const query = path => `path=${encodeURIComponent(path)}`;
  const expanded = new Set();
  let open = null; // { path, version, area, dirty }
  let running = false;

  const tree = el('ul.tree');
  const picker = el('input', { type: 'file', multiple: true, hidden: true });
  const pane = el('div.editor-pane');
  const menu = el('div.menu', { popover: 'auto' });

  /* Arborescence */

  async function branch(folder) {
    const entries = await api('GET', `${url}/files?${query(folder)}`);
    return Promise.all(entries.map(async entry => {
      const path = join(folder, entry.name);
      const isOpen = entry.type === 'folder' && expanded.has(path);
      return el('li', {}, row(entry, path, isOpen), isOpen && await folderContent(path));
    }));
  }

  async function folderContent(path) {
    const items = await branch(path).catch(error => [el('li.tree-empty', {}, error.message)]);
    return el('ul', {}, items.length ? items : el('li.tree-empty', {}, 'Dossier vide'));
  }

  function row(entry, path, isOpen) {
    const isFolder = entry.type === 'folder';
    const node = el('div.tree-row', { dataset: { path, type: entry.type } },
      el('button.tree-open', {
        title: entry.name,
        'aria-expanded': isFolder ? String(isOpen) : undefined,
        onclick: () => isFolder ? toggle(path) : openFile(path)
      },
      icon('caret-right', isFolder ? 'chevron' : 'chevron blank'),
      isFolder ? icon(isOpen ? 'folder-open' : 'folder', 'folder') : fileIcon(entry.name),
      el('span', {}, entry.name),
      !isFolder && el('small', {}, fileSize(entry.size))),
      el('button.icon.more', {
        'aria-label': `Actions pour ${entry.name}`, 'aria-haspopup': 'menu',
        onclick: event => showMenu(event.currentTarget, entryMenu(entry, path))
      }, icon('dots-three')));
    node.classList.toggle('selected', open?.path === path);
    return node;
  }

  let rendering = 0;
  async function refresh() {
    const ticket = ++rendering;
    const focused = tree.contains(document.activeElement) && document.activeElement.closest('.tree-row')?.dataset.path;
    const items = await branch('');
    if (ticket !== rendering) return;
    tree.replaceChildren(...(items.length ? items : [el('li.tree-empty', {}, 'Aucun fichier. Déposez-en ici pour commencer.')]));
    if (focused) rowOf(focused)?.querySelector('button').focus();
  }
  const rowOf = path => [...tree.querySelectorAll('.tree-row')].find(node => node.dataset.path === path);

  /** Ouvre ou ferme un dossier sur place, sans redessiner le reste de l'arborescence. */
  async function toggle(path) {
    const item = rowOf(path).closest('li');
    const opening = !expanded.delete(path);
    if (opening) expanded.add(path);
    item.querySelector('.tree-open').ariaExpanded = String(opening);
    setIcon(item.querySelector('.folder'), opening ? 'folder-open' : 'folder');
    if (!opening) {
      const content = item.querySelector(':scope > ul');
      if (content) await fold(content);
      return;
    }
    const content = await folderContent(path);
    if (!item.isConnected) return attempt(refresh);
    if (!expanded.has(path)) return;
    item.querySelector(':scope > ul')?.remove();
    item.append(content);
    await unfold(content);
  }

  function reveal(path) {
    for (let folder = parentOf(path); folder; folder = parentOf(folder)) expanded.add(folder);
  }

  /** `items` : liste de [icône, libellé, action, sélecteur facultatif]. */
  function showMenu(button, items) {
    menu.replaceChildren(...items.map(([symbol, label, action, kind = 'button']) => el(kind, {
      onclick: () => { menu.hidePopover(); void attempt(action); }
    }, icon(symbol), label)));
    menu.showPopover();
    const anchor = button.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(anchor.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(anchor.bottom + 4, innerHeight - menu.offsetHeight - 8))}px`;
    menu.querySelector('button').focus();
  }

  const entryMenu = (entry, path) => [
    ...(entry.type === 'folder' ? [
      ['file-plus', 'Nouveau fichier', () => createFile(path)],
      ['folder-plus', 'Nouveau dossier', () => createFolder(path)],
      ['upload-simple', 'Importer ici', () => pickFiles(path)]
    ] : []),
    ['pencil-simple', 'Renommer ou déplacer', () => move(path)],
    ['download-simple', 'Télécharger', () => download(path)],
    ['trash', 'Supprimer', () => remove(entry, path), 'button.danger']
  ];

  /* Opérations */

  async function createFile(folder) {
    const name = await askText({ title: folder ? `Nouveau fichier dans ${folder}` : 'Nouveau fichier', field: 'Nom du fichier', label: 'Créer le fichier' });
    if (!name) return;
    const path = join(folder, name);
    await api('PUT', `${url}/files/content`, { path, text: '', version: null });
    reveal(path);
    await openFile(path);
    await refresh();
  }

  async function createFolder(folder) {
    const name = await askText({ title: folder ? `Nouveau dossier dans ${folder}` : 'Nouveau dossier', field: 'Nom du dossier', label: 'Créer le dossier' });
    if (!name) return;
    const path = join(folder, name);
    await api('POST', `${url}/files/folder`, { path });
    reveal(path);
    expanded.add(path);
    await refresh();
  }

  async function move(from) {
    const to = await askText({ title: 'Renommer ou déplacer', field: 'Chemin depuis le dossier du bot', value: from, label: 'Renommer' });
    if (!to || to === from) return;
    await api('POST', `${url}/files/move`, { from, to });
    for (const folder of [...expanded].filter(folder => inside(folder, from))) {
      expanded.delete(folder);
      expanded.add(to + folder.slice(from.length));
    }
    if (open && inside(open.path, from)) {
      open.path = to + open.path.slice(from.length);
      paintBar();
    }
    reveal(to);
    await refresh();
  }

  async function remove(entry, path) {
    const confirmed = await confirmAction({
      title: `Supprimer ${entry.name} ?`, label: 'Supprimer', danger: true,
      message: entry.type === 'folder' && !entry.link
        ? 'Le dossier et tout son contenu seront effacés définitivement.'
        : 'Le fichier sera effacé définitivement.'
    });
    if (!confirmed) return;
    await api('DELETE', `${url}/files?${query(path)}`);
    if (open && inside(open.path, path)) close();
    await refresh();
  }

  function download(path) {
    el('a', { href: `/api${url}/files/download?${query(path)}`, download: '' }).click();
  }

  function pickFiles(folder) {
    picker.value = '';
    picker.onchange = () => attempt(() => send(fromInput(picker), folder));
    picker.click();
  }

  async function send(entries, folder) {
    checkLimits(entries);
    const files = entries.map(entry => ({ ...entry, path: join(folder, entry.path) }));
    try {
      await upload(`${url}/files/upload`, files);
    } catch (error) {
      if (!error.existing) throw error;
      const names = error.existing.slice(0, 5).join(', ');
      const others = error.existing.length - 5;
      const confirmed = await confirmAction({
        title: 'Remplacer les fichiers existants ?', label: 'Remplacer', danger: true,
        message: `Déjà présents : ${names}${others > 0 ? ` et ${others} de plus` : ''}.`
      });
      if (!confirmed) return;
      await upload(`${url}/files/upload`, files, { overwrite: 'true' });
    }
    if (folder) { reveal(folder); expanded.add(folder); }
    await refresh();
    toast(files.length > 1 ? `${files.length} fichiers importés.` : `${entries[0].path} importé.`);
    if (open && !open.dirty && files.some(file => file.path === open.path)) await load(open.path);
  }

  /* Éditeur */

  const state = el('span.editor-state', { role: 'status' });
  const pathLabel = el('span.editor-path');
  const saveIcon = icon('floppy-disk');
  const save = el('button.primary', { onclick: () => saveFile() }, saveIcon, 'Enregistrer');
  const closeButton = el('button', { onclick: async () => { if (await canDiscard()) close(); } }, icon('x'), 'Fermer');
  const bar = el('div.editor-bar', {}, pathLabel, state, save, closeButton);

  function paintBar() {
    pathLabel.textContent = pathLabel.title = open.path;
    state.textContent = open.dirty ? 'Modifié' : '';
    setIcon(saveIcon, 'floppy-disk');
    save.hidden = !open.area;
    save.disabled = !open.dirty;
  }

  async function canDiscard() {
    if (!open?.dirty) return true;
    return confirmAction({
      title: 'Abandonner les modifications ?', label: 'Abandonner', danger: true,
      message: `${open.path} contient des modifications non enregistrées.`
    });
  }

  function select() {
    for (const node of tree.querySelectorAll('.tree-row')) node.classList.toggle('selected', node.dataset.path === open?.path);
    node.dataset.editing = String(Boolean(open));
  }

  function close() {
    open = null;
    pane.replaceChildren(el('p.editor-empty', {}, 'Choisissez un fichier pour le lire ou le modifier. Vous pouvez aussi déposer des fichiers n’importe où dans cet onglet.'));
    select();
  }

  async function openFile(path) {
    if (open?.path === path || !await canDiscard()) return;
    await attempt(() => load(path));
  }

  async function load(path) {
    let file;
    try {
      file = await api('GET', `${url}/files/content?${query(path)}`);
    } catch (error) {
      if (![413, 415].includes(error.status)) throw error;
      open = { path, dirty: false, area: null };
      pane.replaceChildren(bar, el('div.editor-notice', {}, el('p', {}, error.message),
        el('button', { onclick: () => download(open.path) }, icon('download-simple'), 'Télécharger')));
      paintBar();
      select();
      return;
    }
    const area = createCodeArea({
      path, text: file.text,
      onInput: () => { if (!open.dirty) { open.dirty = true; paintBar(); } },
      onSave: () => saveFile()
    });
    open = { path, version: file.version, dirty: false, area };
    pane.replaceChildren(bar, area.node);
    paintBar();
    select();
    area.focus();
  }

  let saving = false;
  async function saveFile(force = false) {
    if (saving || !open?.area || !open.dirty) return;
    saving = true;
    const target = open;
    const text = target.area.getText();
    let changed = false;
    try {
      const result = await api('PUT', `${url}/files/content`, {
        path: target.path, text, version: force ? undefined : target.version
      });
      target.version = result.version;
      target.dirty = target.area.getText() !== text;
      if (open === target) {
        paintBar();
        if (!target.dirty) {
          state.textContent = running ? 'Enregistré, redémarrez pour appliquer' : 'Enregistré';
          setIcon(saveIcon, 'check');
          void pop(saveIcon);
        }
      }
      void refresh().catch(() => {});
    } catch (error) {
      changed = error.changed;
      if (!changed) toast(error.message, 'error');
    } finally {
      saving = false;
    }
    if (changed && await confirmAction({
      title: 'Ce fichier a changé entre-temps', label: 'Écraser', danger: true,
      message: `${target.path} a été modifié ou supprimé depuis son ouverture. Le remplacer par votre version ?`
    })) await saveFile(true);
  }

  /* Assemblage */

  const node = el('section.tab.files', {},
    el('div.browser', {},
      el('div.browser-tools', {},
        el('button', { onclick: () => attempt(() => createFile('')) }, icon('file-plus'), 'Nouveau'),
        el('button', { onclick: () => pickFiles('') }, icon('upload-simple'), 'Importer'),
        el('button.icon', { title: 'Actualiser', 'aria-label': 'Actualiser', onclick: event => { void spin(event.currentTarget.firstChild); void attempt(refresh); } }, icon('arrows-clockwise')),
        el('button.icon', {
          'aria-label': 'Autres actions', title: 'Autres actions',
          onclick: event => showMenu(event.currentTarget, [
            ['folder-plus', 'Nouveau dossier', () => createFolder('')],
            ['download-simple', 'Tout télécharger', () => download('')]
          ])
        }, icon('dots-three'))),
      el('div.tree-scroll', {}, tree),
      bot.repository && el('p.hint', {}, 'Une mise à jour GitHub remplace les fichiers du dépôt. Ceux que vous ajoutez et le .env sont conservés.')),
    pane, picker, menu);

  const dropTarget = event => {
    const target = event.target.closest?.('.tree-row');
    if (!target) return { node, folder: '' };
    const folder = target.dataset.type === 'folder' ? target.dataset.path : parentOf(target.dataset.path);
    return { node: rowOf(folder) || node, folder };
  };
  const clearDrop = () => [node, ...tree.querySelectorAll('.over')].forEach(item => item.classList.remove('over'));
  node.addEventListener('dragover', event => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    clearDrop();
    dropTarget(event).node.classList.add('over');
  });
  node.addEventListener('dragleave', event => { if (!node.contains(event.relatedTarget)) clearDrop(); });
  node.addEventListener('drop', event => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    clearDrop();
    const { folder } = dropTarget(event);
    const dropped = fromDrop(event.dataTransfer);
    void attempt(async () => send(await dropped, folder));
  });
  close();

  return {
    node,
    show: () => void attempt(refresh),
    update: next => { running = next.status === 'running'; },
    isDirty: () => Boolean(open?.dirty)
  };
}
