const $ = s => document.querySelector(s);
const id = new URLSearchParams(location.search).get('id');
const base = '/api/bots/' + encodeURIComponent(id || '');
let status = '', previous = '', offset = 0, busy = false, prompted = false;
async function api(url, options = {}) {
  const res = await fetch(url, options);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Erreur');
  return data;
}
function error(message = '') { $('#error').textContent = message; }
function json(method, data) { return { method, headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(data) }; }
async function refresh() {
  if (busy) return;
  busy = true;
  try {
    if (!id) throw new Error('Bot introuvable');
    const [bot, logs] = await Promise.all([api(base), api(base + '/logs')]);
    status = bot.status;
    if (!$('#autostart').matches(':focus')) $('#autostart').checked = bot.autostart === true;
    $('#githubControls').hidden = !bot.repository;
    if (!$('#autoUpdate').matches(':focus')) $('#autoUpdate').checked = bot.autoUpdate === true;
    $('#autoUpdateLabel').textContent = $('#autoUpdate').checked ? 'Activé' : 'Désactivé';
    $('#updateBot').hidden = !bot.updateAvailable || status === 'updating';
    $('#updateBot').disabled = status === 'installing';
    if (bot.needsEnv && !prompted) {
      prompted = true;
      $('#envHint').textContent = bot.suggestedEnv?.length ? 'Variables détectées dans le dépôt · ' + bot.suggestedEnv.join(', ') : 'Aucun .env trouvé. Importez un fichier ou renseignez les variables utilisées par le bot.';
      $('#envText').value = (bot.suggestedEnv || []).map(key => key + '=').join('\n');
      $('#envDialog').showModal();
    }
    $('#botName').textContent = bot.name;
    document.title = bot.name + ' · Falix.js';
    $('#botDetail').textContent = (bot.runtime === 'javascript' ? 'JavaScript' : 'Python') + ' · ' + bot.entry;
    const badge = $('#botStatus');
    badge.className = 'status ' + status;
    badge.textContent = { running:'En ligne', stopped:'Arrêté', installing:'Installation des dépendances', updating:'Mise à jour en cours' }[status];
    $('#installIndicator').hidden = status !== 'installing';
    $('#start').disabled = status !== 'stopped';
    $('#stop').disabled = status !== 'running';
    for (const selector of ['#install','#variables','#remove']) $(selector).disabled = status !== 'stopped';
    $('#input').disabled = status !== 'running';
    $('#sendForm button').disabled = status !== 'running';
    const el = $('#output');
    if (logs.text !== previous) {
      if (logs.text.length < offset) offset = 0;
      const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 45;
      el.textContent = logs.text.slice(offset) || 'Aucune sortie pour le moment.';
      previous = logs.text;
      if (bottom) el.scrollTop = el.scrollHeight;
    } else if (!previous) el.textContent = 'Aucune sortie pour le moment.';
  } catch (e) { error(e.message); }
  finally { busy = false; }
}
$('#autoUpdate').onchange = async e => {
  const enabled = e.target.checked;
  $('#autoUpdateLabel').textContent = enabled ? 'Activé' : 'Désactivé';
  try { await api(base + '/auto-update', json('PUT', { enabled })); error(); }
  catch (err) { e.target.checked = !enabled; $('#autoUpdateLabel').textContent = !enabled ? 'Activé' : 'Désactivé'; error(err.message); }
};
$('#updateBot').onclick = async () => {
  if (!confirm('Mettre ce bot à jour ? S’il est actif, il sera arrêté puis redémarré.')) return;
  try { await api(base + '/update', { method:'POST' }); error(); await refresh(); }
  catch (e) { error(e.message); }
};
$('#autostart').onchange = async e => {
  const enabled = e.target.checked;
  try { await api(base + '/autostart', json('PUT', { enabled })); error(); }
  catch (err) { e.target.checked = !enabled; error(err.message); }
};
for (const op of ['start','stop','install']) {
  $('#' + op).onclick = async () => {
    try { error(); await api(base + '/' + op, { method:'POST' }); await refresh(); }
    catch (e) { error(e.message); }
  };
}
$('#clear').onclick = () => { offset = previous.length; $('#output').textContent = 'Affichage effacé.'; };
$('#sendForm').onsubmit = async e => {
  e.preventDefault();
  try { await api(base + '/input', json('POST', { text:$('#input').value })); $('#input').value = ''; error(); }
  catch (err) { error(err.message); }
};
$('#variables').onclick = async () => {
  try {
    const { env } = await api(base + '/env');
    $('#envHint').textContent = '';
    $('#envText').value = Object.entries(env).map(([k,v]) => k + '=' + v).join('\n');
    $('#envDialog').showModal();
  } catch (e) { error(e.message); }
};
$('#loadEnv').onclick = () => $('#envFile').click();
$('#envFile').onchange = async () => {
  const file = $('#envFile').files[0];
  if (!file) return;
  try { $('#envText').value = await file.text(); $('#envHint').textContent = 'Fichier chargé · ' + file.name; }
  catch { error('Lecture du fichier impossible'); }
  $('#envFile').value = '';
};
$('#cancelEnv').onclick = () => $('#envDialog').close();
$('#envForm').onsubmit = async e => {
  e.preventDefault();
  try {
    await api(base + '/env', json('PUT', { envText:$('#envText').value })); $('#envDialog').close(); error();
  } catch (err) { error(err.message); }
};
$('#remove').onclick = async () => {
  if (!confirm('Supprimer définitivement ce bot et ses fichiers ?')) return;
  try { await api(base, { method:'DELETE' }); location.href = '/'; }
  catch (e) { error(e.message); }
};
refresh();
setInterval(refresh, 1500);
