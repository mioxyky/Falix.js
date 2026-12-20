import { el } from './dom.js';
import { removeAfterExit, reveal } from './motion.js';

/** Chaque clé correspond à un bloc `[data-theme]` de themes.css. */
const THEMES = {
  auto: 'Système', clair: 'Clair', sombre: 'Sombre', ocean: 'Océan', prune: 'Prune', papier: 'Papier'
};
const root = document.documentElement;

if (!Object.hasOwn(THEMES, root.dataset.theme)) root.dataset.theme = 'auto';

function apply(theme) {
  root.dataset.theme = theme;
  try { localStorage.setItem('theme', theme); } catch { /* stockage bloqué : le choix vaut pour cette page */ }
}

// Garde les autres onglets du panel synchronisés.
window.addEventListener('storage', event => {
  if (event.key === 'theme' && Object.hasOwn(THEMES, event.newValue)) root.dataset.theme = event.newValue;
});

export function openThemes() {
  const choices = Object.entries(THEMES).map(([key, label]) => el('label.theme', {},
    el('input', { type: 'radio', name: 'theme', checked: key === root.dataset.theme, onchange: event => void reveal(event.target.closest('.theme').querySelector('.theme-preview'), () => apply(key)) }),
    el('div.theme-preview', { dataset: { theme: key }, 'aria-hidden': 'true' },
      el('span', {}, el('i'), el('i'), el('i'), el('i'))),
    label));
  const dialog = el('dialog', { onclose: () => void removeAfterExit(dialog) },
    el('form', { method: 'dialog' },
      el('h2', {}, 'Thème'),
      el('fieldset.themes', { 'aria-label': 'Thème' }, choices),
      el('p.hint', {}, 'Le choix est enregistré dans ce navigateur.'),
      el('div.dialog-actions', {}, el('button.primary', {}, 'Fermer'))));
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector(':checked').focus();
}
