import { api } from './api.js';
import { attempt, confirmAction, toast } from './dom.js';

const POLL_INTERVAL = 5000;
const $ = selector => document.querySelector(selector);

/** Renvoie les logiciels manquants pour lancer des bots, en une phrase. */
function missingRuntimes({ npm, python, platform, docker }) {
  const missing = [!npm && 'npm', !python && 'Python 3 avec venv'].filter(Boolean).join(' et ');
  if (!missing) return '';
  const fix = docker ? 'Reconstruisez l’image : docker compose up -d --build.'
    : platform === 'linux' && npm ? 'Sous Debian : sudo apt install python3 python3-venv, puis relancez le panel.'
      : 'Installez-les puis relancez le panel.';
  return `${missing} introuvable sur cette machine. ${fix}`;
}

/**
 * Suit l'état du panel : logiciels manquants et nouvelles versions. Quand il a
 * redémarré, la page se recharge, sauf si `isBusy()` signale une saisie en cours.
 */
export function watchSystem(isBusy) {
  let instance = null;
  let announced = false;
  let warned = false;

  async function refresh() {
    let system;
    try { system = await api('GET', '/system'); } catch { return; }
    const { update, runtimes } = system;
    instance ??= system.instance;
    if (instance !== system.instance) {
      if (!isBusy()) return location.reload();
      if (!announced) toast('Le panel a redémarré. La page se rechargera quand vous aurez enregistré.');
      announced = true;
    }
    if (!warned) {
      warned = true;
      const message = missingRuntimes(runtimes);
      if (message) toast(message, 'error');
    }
    $('#panel-update').hidden = !update.available && !update.installing && !update.error;
    $('#panel-update-button').hidden = !update.available;
    $('#panel-update-text').textContent = update.error ||
      (update.installing ? 'Installation de la nouvelle version…' : 'Une nouvelle version de Falix.js est disponible.');
  }

  $('#panel-update-button').onclick = async () => {
    if (!await confirmAction({
      title: 'Mettre à jour le panel ?', label: 'Mettre à jour',
      message: 'Le panel va redémarrer. Les bots en ligne seront relancés juste après.'
    })) return;
    await attempt(async () => {
      await api('POST', '/system/update');
      await refresh();
    });
  };
  void refresh();
  setInterval(refresh, POLL_INTERVAL);
}
