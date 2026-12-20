import { api, upload } from './api.js';
import { attempt, el } from './dom.js';
import { checkLimits, fromDrop, fromInput, withoutRoot } from './local-files.js';

const DEFAULT_ENTRY = { javascript: 'index.js', python: 'main.py' };

/** Devine le langage et le fichier de démarrage à partir des fichiers choisis. */
async function detect(entries) {
  const names = new Set(entries.map(entry => entry.path));
  const isPython = !names.has('package.json') && entries.some(entry => /^[^/]+\.py$/.test(entry.path));
  const runtime = isPython ? 'python' : 'javascript';
  const candidates = isPython
    ? ['main.py', 'bot.py', 'app.py']
    : ['index.js', 'src/index.js', 'bot.js', 'main.js', 'index.mjs'];
  if (names.has('package.json')) {
    try {
      const { main } = JSON.parse(await entries.find(entry => entry.path === 'package.json').file.text());
      if (typeof main === 'string') candidates.unshift(main.replace(/^\.\//, ''));
    } catch { /* package.json invalide : npm le signalera */ }
  }
  return { runtime, entry: candidates.find(name => names.has(name)) || DEFAULT_ENTRY[runtime] };
}

/** Ouvre la fenêtre d'ajout. `onCreated` reçoit le bot créé. */
export function openAddBot(onCreated) {
  let entries = [];
  let busy = false;

  const source = (value, label, checked) => el('label', {},
    el('input', { type: 'radio', name: 'source', value, checked, onchange: switchSource }), label);
  const choice = el('div.choice', { role: 'radiogroup', 'aria-label': 'Origine du bot' },
    source('folder', 'Dossier local', true), source('github', 'Dépôt GitHub', false));

  const picker = el('input', {
    type: 'file', hidden: true, webkitdirectory: true, multiple: true,
    onchange: () => attempt(() => choose(fromInput(picker)))
  });
  const summary = el('p.hint', {}, 'node_modules, .venv et .git sont ignorés.');
  const pick = el('button', { type: 'button', onclick: () => picker.click() }, 'Choisir un dossier');
  const dropzone = el('div.dropzone', {
    ondragover: event => { event.preventDefault(); dropzone.classList.add('over'); },
    ondragleave: () => dropzone.classList.remove('over'),
    ondrop: event => {
      event.preventDefault();
      dropzone.classList.remove('over');
      const dropped = fromDrop(event.dataTransfer);
      void attempt(async () => choose(await dropped));
    }
  }, el('span', {}, 'Déposez le dossier du bot ici'), pick, summary, picker);

  const repository = el('input', { type: 'url', placeholder: 'https://github.com/propriétaire/dépôt' });
  const autoUpdate = el('input', { type: 'checkbox', role: 'switch' });
  const github = el('div', { hidden: true },
    el('label', {}, 'Lien du dépôt public', repository),
    el('label.switch', {}, autoUpdate, el('span', {}, 'Mises à jour automatiques',
      el('small', {}, 'Installe les nouveaux commits après une heure sans nouveau push.'))));
  github.className = 'form-page';

  const name = el('input', { required: true, maxLength: 80 });
  const runtime = el('select', {
    onchange: () => { if (Object.values(DEFAULT_ENTRY).includes(entry.value)) entry.value = DEFAULT_ENTRY[runtime.value]; }
  }, el('option', { value: 'javascript' }, 'JavaScript'), el('option', { value: 'python' }, 'Python'));
  const entry = el('input.code', { required: true, value: 'index.js', spellcheck: false });

  const progress = el('progress', { hidden: true });
  const error = el('p.form-error', { role: 'alert' });
  const submit = el('button.primary', { type: 'submit' }, 'Ajouter le bot');
  const isGitHub = () => choice.querySelector(':checked').value === 'github';

  function switchSource() {
    dropzone.hidden = isGitHub();
    github.hidden = !isGitHub();
    repository.required = isGitHub();
  }

  async function choose(selected) {
    checkLimits(selected);
    const folder = withoutRoot(selected);
    entries = folder.entries;
    const count = `${entries.length} fichier${entries.length > 1 ? 's' : ''}`;
    summary.textContent = `${folder.root || 'Sélection'} : ${count}${entries.some(item => item.path === '.env') ? ', .env compris' : ''}`;
    if (!name.value) name.value = folder.root;
    const guess = await detect(entries);
    runtime.value = guess.runtime;
    entry.value = guess.entry;
  }

  async function create() {
    const fields = { name: name.value, runtime: runtime.value, entry: entry.value.trim() };
    if (isGitHub()) {
      return api('POST', '/bots/github', { ...fields, url: repository.value.trim(), autoUpdate: autoUpdate.checked });
    }
    if (!entries.length) throw new Error('Choisissez d’abord le dossier du bot');
    return upload('/bots', entries, fields, value => {
      if (value < 1) progress.value = value; else progress.removeAttribute('value');
    });
  }

  const dialog = el('dialog', {
    oncancel: event => { if (busy) event.preventDefault(); },
    onclose: () => dialog.remove()
  }, el('form', {
    onsubmit: async event => {
      event.preventDefault();
      if (busy) return;
      busy = submit.disabled = true;
      progress.hidden = false;
      progress.removeAttribute('value');
      error.textContent = '';
      try {
        const bot = await create();
        dialog.close();
        onCreated(bot);
      } catch (failure) {
        error.textContent = failure.message;
      } finally {
        busy = submit.disabled = false;
        progress.hidden = true;
      }
    }
  },
  el('h2', {}, 'Ajouter un bot'), choice, dropzone, github,
  el('label', {}, 'Nom', name),
  el('div.row', {}, el('label', {}, 'Langage', runtime), el('label', {}, 'Fichier de démarrage', entry)),
  progress, error,
  el('div.dialog-actions', {},
    el('button', { type: 'button', onclick: () => { if (!busy) dialog.close(); } }, 'Annuler'), submit)));

  document.body.append(dialog);
  dialog.showModal();
}
