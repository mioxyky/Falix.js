import { api } from './api.js';
import { attempt, el, icon } from './dom.js';

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
const MAX_DISPLAYED = 300_000;

export function createConsole(url) {
  const output = el('pre', { tabIndex: 0, 'aria-label': 'Sortie du bot', dataset: { empty: 'Rien à afficher pour le moment.' } });
  const input = el('input.code', { maxLength: 4096, autocomplete: 'off', 'aria-label': 'Envoyer une ligne au bot' });
  const send = el('button', { type: 'submit' }, icon('paper-plane-right'), 'Envoyer');
  const form = el('form', {
    onsubmit: event => {
      event.preventDefault();
      void attempt(async () => {
        await api('POST', `${url}/input`, { text: input.value });
        input.value = '';
      });
    }
  }, input, send);
  const clear = el('button.clear', { onclick: () => output.replaceChildren() }, icon('broom'), 'Effacer');
  let cursor = '';
  let loading = false;

  async function refresh() {
    if (loading) return;
    loading = true;
    try {
      const data = await api('GET', `${url}/logs?cursor=${encodeURIComponent(cursor)}`);
      cursor = data.cursor;
      const atBottom = output.scrollHeight - output.scrollTop - output.clientHeight < 40;
      if (data.reset) output.replaceChildren();
      if (data.text) output.append(data.text.replace(ANSI, ''));
      if (output.textContent.length > MAX_DISPLAYED) output.textContent = output.textContent.slice(-MAX_DISPLAYED / 2);
      if (data.text && atBottom) output.scrollTop = output.scrollHeight;
    } catch { /* main.js signale déjà un panel injoignable */ } finally {
      loading = false;
    }
  }

  return {
    node: el('section.tab', {}, el('div.console', {}, output, form, clear)),
    show: () => { void refresh().then(() => { output.scrollTop = output.scrollHeight; }); },
    tick: refresh,
    update(bot) {
      const running = bot.status === 'running';
      input.disabled = send.disabled = !running;
      input.placeholder = running ? 'Envoyer une ligne au bot' : 'Démarrez le bot pour lui écrire';
    }
  };
}
