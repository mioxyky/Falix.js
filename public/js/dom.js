import { leave, removeAfterExit } from './motion.js';

/** Crée un élément : `el('button.primary', { onclick }, 'Texte')`. */
export function el(selector, props = {}, ...children) {
  const [tag, ...classes] = selector.split('.');
  const node = document.createElement(tag);
  node.classList.add(...classes);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue;
    if (key.includes('-') || key === 'for' || key === 'role') node.setAttribute(key, value);
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else node[key] = value;
  }
  node.append(...children.flat().filter(child => child !== null && child !== undefined && child !== false));
  return node;
}

export function icon(name, className = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', `icon ${className}`.trim());
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `/icons.svg#${name}`);
  svg.append(use);
  return svg;
}

export const setIcon = (svg, name) => svg.firstChild.setAttribute('href', `/icons.svg#${name}`);

export function toast(message, type = 'info') {
  const node = el(`div.toast.${type}`, {}, icon(type === 'error' ? 'warning-circle' : 'check-circle'), el('span', {}, message));
  document.querySelector('#toasts').append(node);
  setTimeout(() => leave(node), type === 'error' ? 8000 : 3500);
}

/** Exécute une action en désactivant son bouton, et affiche l'erreur éventuelle. */
export async function attempt(action, button) {
  if (button) { button.disabled = true; button.ariaBusy = 'true'; }
  try {
    return await action();
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    if (button) { button.disabled = false; button.ariaBusy = null; }
  }
}

function openDialog(build) {
  return new Promise(resolve => {
    let result = null;
    const dialog = el('dialog');
    dialog.append(build(value => { result = value; dialog.close(); }));
    dialog.addEventListener('close', () => { void removeAfterExit(dialog); resolve(result); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

const actions = (close, label, danger) => el('div.dialog-actions', {},
  el('button', { type: 'button', onclick: () => close(null) }, 'Annuler'),
  el(danger ? 'button.danger' : 'button.primary', { type: 'submit' }, label));

/** Demande une confirmation. Renvoie `true` ou `null`. */
export const confirmAction = ({ title, message, label, danger = false }) => openDialog(close =>
  el('form', { onsubmit: event => { event.preventDefault(); close(true); } },
    el('h2', {}, title), el('p', {}, message), actions(close, label, danger)));

/** Demande un texte. Renvoie la saisie ou `null`. */
export const askText = ({ title, field, value = '', label }) => openDialog(close => {
  const input = el('input.code', { value, required: true, autofocus: true, spellcheck: false, autocomplete: 'off' });
  const dot = value.lastIndexOf('.');
  input.addEventListener('focus', () => input.setSelectionRange(0, dot > 0 ? dot : value.length), { once: true });
  return el('form', { onsubmit: event => { event.preventDefault(); close(input.value.trim()); } },
    el('h2', {}, title), el('label', {}, field, input), actions(close, label));
});
