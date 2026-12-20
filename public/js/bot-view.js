import { api } from './api.js';
import { createConsole } from './console.js';
import { attempt, confirmAction, el, icon } from './dom.js';
import { createFiles } from './files.js';
import { lampStatus, statusLabel, uptime } from './format.js';
import { createSettings } from './settings.js';
import { createVariables } from './variables.js';

const TABS = { console: 'Console', files: 'Fichiers', variables: 'Variables', settings: 'Réglages' };

/** Page d'un bot. Les onglets restent en mémoire : en changer ne perd aucune saisie. */
export function createBotView(bot, onChange) {
  const url = `/bots/${bot.id}`;
  const panes = {
    console: createConsole(url),
    files: createFiles(url, bot),
    variables: createVariables(url),
    settings: createSettings(url, bot, onChange)
  };
  let current = null;

  const title = el('h1');
  const lamp = el('span.lamp');
  const state = el('span');
  const run = (action, label, kind = 'button') => el(kind, {
    onclick: event => attempt(async () => {
      await api('POST', `${url}/${action}`);
      await onChange();
    }, event.currentTarget)
  }, label);
  const start = run('start', 'Démarrer', 'button.primary');
  const restart = run('restart', 'Redémarrer');
  const stop = run('stop', 'Arrêter');

  const update = el('div.banner', { hidden: true }, el('span', {}, 'Une nouvelle version du dépôt est disponible.'),
    el('button.primary', {
      onclick: async () => {
        if (await confirmAction({
          title: 'Mettre à jour le bot ?', label: 'Mettre à jour',
          message: 'Les fichiers du dépôt seront remplacés par la dernière version. S’il est en ligne, le bot redémarrera.'
        })) await attempt(async () => { await api('POST', `${url}/update`); await onChange(); });
      }
    }, 'Mettre à jour'));

  const links = Object.entries(TABS).map(([key, label]) =>
    el('a', { href: `#/bot/${bot.id}/${key}`, dataset: { tab: key } }, label));

  const nodes = [
    el('header.bot-header', {},
      el('a.button.back', { href: '#/', 'aria-label': 'Tous les bots' }, icon('back')),
      el('div.bot-title', {}, title, el('p.bot-state', {}, lamp, state)),
      el('div.bot-actions', {}, start, restart, stop)),
    update,
    el('nav.tabs', { 'aria-label': 'Sections du bot' }, links),
    ...Object.values(panes).map(pane => pane.node)
  ];

  return {
    id: bot.id,
    nodes,
    show(tab) {
      const key = Object.hasOwn(TABS, tab) ? tab : 'console';
      if (key === current) return;
      current = key;
      for (const [name, pane] of Object.entries(panes)) pane.node.hidden = name !== key;
      for (const link of links) {
        if (link.dataset.tab === key) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
      panes[key].show();
    },
    update(next) {
      const running = next.status === 'running';
      title.textContent = next.name;
      document.title = `${next.name} – Falix.js`;
      lamp.dataset.status = lampStatus(next);
      state.textContent = running ? `${statusLabel(next)} ${uptime(next.startedAt)}` : statusLabel(next);
      start.hidden = running;
      start.disabled = next.status !== 'stopped';
      restart.hidden = stop.hidden = !running;
      update.hidden = !next.updateAvailable || !['running', 'stopped'].includes(next.status);
      for (const pane of Object.values(panes)) pane.update(next);
    },
    tick() { if (current === 'console') void panes.console.tick(); },
    isDirty: () => panes.files.isDirty() || panes.variables.isDirty()
  };
}
