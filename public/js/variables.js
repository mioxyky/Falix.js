import { api } from './api.js';
import { attempt, el, icon, toast } from './dom.js';

/** Le fichier .env, présenté à part car c'est le premier réglage d'un bot. */
export function createVariables(url) {
  const text = el('textarea.code.secret', {
    rows: 12, spellcheck: false, autocomplete: 'off', placeholder: 'DISCORD_TOKEN=…', oninput: () => { dirty = true; }
  });
  const suggestions = el('div.suggestions', { hidden: true });
  const save = el('button.primary', { type: 'submit' }, icon('floppy-disk'), 'Enregistrer');
  let dirty = false;
  let running = false;

  function suggest(missing) {
    suggestions.hidden = !missing.length;
    suggestions.replaceChildren(el('span', {}, 'Le code utilise aussi :'), ...missing.map(key =>
      el('button', {
        type: 'button',
        onclick: event => {
          const current = text.value.trimEnd();
          if (!new RegExp(`^${key}=`, 'm').test(current)) text.value = `${current}${current && '\n'}${key}=`;
          dirty = true;
          event.currentTarget.remove();
          text.focus();
          const position = text.value.match(new RegExp(`^${key}=`, 'm'));
          const end = position.index + position[0].length;
          text.setSelectionRange(end, end);
        }
      }, icon('plus'), key)));
  }

  async function load() {
    const data = await api('GET', `${url}/env`);
    text.value = data.text;
    dirty = false;
    suggest(data.missing);
  }

  const form = el('form.form-page', {
    onsubmit: event => {
      event.preventDefault();
      void attempt(async () => {
        await api('PUT', `${url}/files/content`, { path: '.env', text: text.value });
        await load();
        toast(running ? 'Variables enregistrées. Redémarrez le bot pour les appliquer.' : 'Variables enregistrées.');
      }, save);
    }
  },
  el('p.muted', {}, 'Une variable par ligne, sous la forme NOM=valeur. Elles sont enregistrées dans le fichier .env du bot et masquées tant que vous ne cliquez pas dessus.'),
  el('label', {}, 'Contenu du fichier .env', text),
  suggestions,
  el('div.actions', {}, save));

  return {
    node: el('section.tab', {}, form),
    show: () => { if (!dirty) void attempt(load); },
    update: bot => { running = bot.status === 'running'; },
    isDirty: () => dirty
  };
}
