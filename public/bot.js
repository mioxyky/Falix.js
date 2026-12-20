const $ = s => document.querySelector(s);
const id = new URLSearchParams(location.search).get('id');
const base = '/api/bots/' + encodeURIComponent(id || '');
let status = '', previous = '', offset = 0, busy = false;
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
    $('#botName').textContent = bot.name;
    document.title = bot.name + ' · Falix.js';
    $('#botDetail').textContent = (bot.runtime === 'javascript' ? 'JavaScript' : 'Python') + ' · ' + bot.entry;
    const badge = $('#botStatus');
    badge.className = 'status ' + status;
    badge.textContent = { running:'En ligne', stopped:'Arrêté', installing:'Installation des dépendances' }[status];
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
    $('#envText').value = Object.entries(env).map(([k,v]) => k + '=' + v).join('\n');
    $('#envDialog').showModal();
  } catch (e) { error(e.message); }
};
$('#cancelEnv').onclick = () => $('#envDialog').close();
$('#envForm').onsubmit = async e => {
  e.preventDefault();
  try {
    const env = Object.create(null);
    for (const line of $('#envText').value.split('\n').filter(Boolean)) {
      const pos = line.indexOf('=');
      if (pos < 1) throw new Error('Utilisez NOM=valeur.');
      env[line.slice(0, pos).trim()] = line.slice(pos + 1);
    }
    await api(base + '/env', json('PUT', { env })); $('#envDialog').close(); error();
  } catch (err) { error(err.message); }
};
$('#remove').onclick = async () => {
  if (!confirm('Supprimer définitivement ce bot et ses fichiers ?')) return;
  try { await api(base, { method:'DELETE' }); location.href = '/'; }
  catch (e) { error(e.message); }
};
refresh();
setInterval(refresh, 1500);
