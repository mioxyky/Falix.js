import { openAddBot } from './add-bot.js';
import { api } from './api.js';
import { createBotView } from './bot-view.js';
import { confirmAction, el, icon, toast } from './dom.js';
import { lampStatus, statusLabel } from './format.js';
import { setLamp } from './motion.js';
import { watchSystem } from './system.js';
import { openThemes } from './themes.js';

const POLL_INTERVAL = 1000;
const main = document.querySelector('#main');
const list = document.querySelector('#bot-list');
const wide = matchMedia('(min-width: 761px)');

let bots = null;
let view = null;
let route = '';
let offline = false;

function parseRoute() {
  const [, id, tab] = location.hash.match(/^#\/bot\/([\w-]+)(?:\/(\w+))?/) || [];
  return { id, tab };
}

/** Les liens sont conservés d'un rendu à l'autre, pour animer les seuls changements. */
const links = new Map();
function renderList() {
  const { id } = parseRoute();
  for (const bot of bots) {
    if (!links.has(bot.id)) {
      const item = { lamp: el('span.lamp'), name: el('strong'), status: el('small') };
      item.node = el('a.bot-link', { href: `#/bot/${bot.id}` }, item.lamp, item.name, item.status);
      links.set(bot.id, item);
      list.append(item.node);
    }
    const { node, lamp, name, status } = links.get(bot.id);
    setLamp(lamp, lampStatus(bot));
    if (name.textContent !== bot.name) name.textContent = bot.name;
    if (status.textContent !== statusLabel(bot)) status.textContent = statusLabel(bot);
    node.ariaCurrent = bot.id === id ? 'page' : null;
  }
  for (const [key, { node }] of links) {
    if (bots.some(bot => bot.id === key)) continue;
    links.delete(key);
    node.remove();
  }
}

function renderHome() {
  view = null;
  document.title = 'Falix.js';
  main.replaceChildren(el('div.welcome', {},
    el('img', { src: '/logo.svg', alt: '' }),
    el('h1', {}, 'Ajoutez votre premier bot'),
    el('p', {}, 'Importez le dossier d’un bot JavaScript ou Python, ou donnez le lien de son dépôt GitHub. Falix.js installe ses dépendances et le garde à portée de clic.'),
    el('button.primary', { onclick: addBot }, icon('plus'), 'Ajouter un bot')));
}

function render() {
  const { id, tab } = parseRoute();
  const bot = bots.find(item => item.id === id);
  if (!bot && (id || (bots.length && wide.matches))) {
    location.replace(bots.length && wide.matches ? `#/bot/${bots[0].id}` : '#/');
    return;
  }
  document.body.dataset.view = bot || !bots.length ? 'bot' : 'home';
  renderList();
  if (!bot) {
    if (view || !main.firstChild) renderHome();
    return;
  }
  if (view?.id !== bot.id) {
    view = createBotView(bot, refresh);
    main.replaceChildren(...view.nodes);
  }
  view.update(bot);
  view.show(tab);
}

let request = 0;
async function refresh() {
  const ticket = ++request;
  try {
    const next = await api('GET', '/bots');
    if (ticket !== request) return;
    bots = next;
    offline = false;
  } catch (error) {
    if (!offline) toast(error.message, 'error');
    offline = true;
    return;
  }
  render();
}

function addBot() {
  openAddBot(async bot => {
    await refresh();
    location.hash = `#/bot/${bot.id}/${bot.missingEnv.length ? 'variables' : 'console'}`;
    if (bot.missingEnv.length) toast('Renseignez les variables du bot avant de le démarrer.');
  });
}

window.addEventListener('hashchange', async () => {
  if (!bots) return;
  const leaving = view && parseRoute().id !== view.id && bots.some(bot => bot.id === view.id);
  if (leaving && view.isDirty()) {
    const target = location.hash;
    history.replaceState(null, '', route);
    if (!await confirmAction({
      title: 'Quitter sans enregistrer ?', label: 'Quitter', danger: true,
      message: 'Ce bot a des modifications non enregistrées dans ses fichiers ou ses variables.'
    })) return;
    history.replaceState(null, '', target);
  }
  route = location.hash;
  render();
});
window.addEventListener('beforeunload', event => { if (view?.isDirty()) event.preventDefault(); });
// Un fichier déposé à côté d'une zone prévue remplacerait la page.
for (const type of ['dragover', 'drop']) window.addEventListener(type, event => event.preventDefault());
wide.addEventListener('change', () => bots && render());
document.querySelector('#add-bot').onclick = addBot;
document.querySelector('#choose-theme').onclick = openThemes;

watchSystem(() => Boolean(view?.isDirty() || document.querySelector('dialog')));
await refresh();
route = location.hash;
setInterval(() => {
  if (document.hidden) return;
  void refresh();
  view?.tick();
}, POLL_INTERVAL);
