import { api } from './api.js';
import { attempt, confirmAction, el, icon, toast } from './dom.js';

export function createSettings(url, initial, onChange) {
  let bot = initial;
  const name = el('input', { value: bot.name, required: true, maxLength: 80 });
  const entry = el('input.code', { value: bot.entry, required: true, spellcheck: false });
  const save = el('button', { type: 'submit' }, icon('floppy-disk'), 'Enregistrer');

  const general = el('form', {
    onsubmit: event => {
      event.preventDefault();
      void attempt(async () => {
        await api('PATCH', url, { name: name.value, entry: entry.value.trim() });
        toast('Réglages enregistrés.');
        await onChange();
      }, save);
    }
  }, el('label', {}, 'Nom', name), el('label', {}, 'Fichier de démarrage', entry), save);

  function toggle(key, label, help) {
    const input = el('input', {
      type: 'checkbox', checked: bot[key], role: 'switch',
      onchange: async () => {
        await attempt(() => api('PATCH', url, { [key]: input.checked }), input);
        await onChange();
        input.checked = bot[key];
      }
    });
    return el('label.switch', {}, input, el('span', {}, label, el('small', {}, help)));
  }

  const install = el('button', {
    onclick: () => attempt(async () => {
      await api('POST', `${url}/install`);
      location.hash = `#/bot/${bot.id}/console`;
      await onChange();
    })
  }, icon('package'), 'Réinstaller les dépendances');

  const remove = el('button.danger', {
    onclick: async () => {
      const confirmed = await confirmAction({
        title: `Supprimer ${bot.name} ?`, label: 'Supprimer le bot', danger: true,
        message: 'Le bot, ses fichiers et ses variables seront effacés définitivement.'
      });
      if (!confirmed) return;
      await attempt(async () => {
        await api('DELETE', url);
        await onChange();
      });
    }
  }, icon('trash'), 'Supprimer le bot');
  const idleHint = el('p.hint', {}, 'Arrêtez le bot pour utiliser ces deux actions.');

  return {
    node: el('section.tab', {}, el('div.form-page', {},
      el('div.setting-group', {}, general),
      el('div.setting-group', {},
        toggle('autostart', 'Démarrage automatique', 'Lance le bot à chaque démarrage du panel.'),
        bot.repository && toggle('autoUpdate', 'Mises à jour automatiques',
          `Installe les nouveaux commits de ${bot.repository} après une heure sans nouveau push.`)),
      el('div.setting-group', {}, install, remove, idleHint))),
    show() {},
    update(next) {
      bot = next;
      const idle = bot.status === 'stopped';
      install.disabled = remove.disabled = !idle;
      idleHint.hidden = idle;
    }
  };
}
