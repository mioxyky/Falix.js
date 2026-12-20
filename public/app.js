const $ = s => document.querySelector(s);
let selected = null, refreshing = false, editing = null;
async function api(url, options = {}) {
  const res = await fetch(url, options);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || 'Erreur');
  return body;
}
function notice(message = '') { $('#notice').textContent = message; }
function button(label, cls, action) {
  const b = document.createElement('button');
  b.textContent = label; b.className = cls;
  b.onclick = async () => { try { notice(); await action(); } catch (e) { notice(e.message); } };
  return b;
}
async function action(id, op) {
  await api('/api/bots/' + id + '/' + op, { method: 'POST' });
  if (op === 'install') { selected = id; await showConsole(id); }
  await refresh();
}
async function showConsole(id) {
  selected = id;
  $('#consolePanel').hidden = false;
  await updateConsole();
}
async function updateConsole() {
  if (!selected) return;
  const id = selected;
  const data = await api('/api/bots/' + id + '/logs');
  if (selected !== id) return;
  const el = $('#console');
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 30;
  const text = data.text || 'Aucune sortie pour le moment.';
  if (el.textContent !== text) { el.textContent = text; if (atBottom) el.scrollTop = el.scrollHeight; }
}
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    const bots = await api('/api/bots');
    $('#total').textContent = bots.length;
    $('#online').textContent = bots.filter(b => b.status === 'running').length;
    $('#offline').textContent = bots.filter(b => b.status === 'stopped').length;
    const list = $('#list');
    const snapshot = JSON.stringify(bots);
    if (list.dataset.snapshot !== snapshot) {
      list.dataset.snapshot = snapshot; list.replaceChildren();
      if (!bots.length) { const empty = document.createElement('div'); empty.className = 'empty'; empty.textContent = 'Aucun bot pour le moment. Ajoutez votre premier bot.'; list.append(empty); }
      for (const bot of bots) {
        const card = document.createElement('article'); card.className = 'card';
        card.classList.add('botCard');
        card.onclick = e => { if (!e.target.closest('button,a')) location.href = '/bot.html?id=' + encodeURIComponent(bot.id); };
        const info = document.createElement('div');
        const title = document.createElement('h3');
        const link = document.createElement('a'); link.href = '/bot.html?id=' + encodeURIComponent(bot.id); link.textContent = bot.name; title.append(link);
        const status = document.createElement('span'); status.className = 'status ' + bot.status;
        status.textContent = { running:'En ligne', stopped:'Arrêté', installing:'Installation', updating:'Mise à jour' }[bot.status];
        const detail = document.createElement('span'); detail.className = 'muted small'; detail.textContent = ' · ' + (bot.runtime === 'javascript' ? 'JavaScript' : 'Python') + ' · ' + bot.entry;
        info.append(title, status, detail);
        const controls = document.createElement('div'); controls.className = 'buttons';
        const open = document.createElement('a');
        open.className = 'openBot'; open.href = '/bot.html?id=' + encodeURIComponent(bot.id);
        open.textContent = 'Ouvrir →'; controls.append(open);
        card.append(info, controls); list.append(card);
      }
    }
    await updateConsole();
  } finally { refreshing = false; }
}
function closeConsole() { selected = null; $('#consolePanel').hidden = true; }
$('#closeConsole').onclick = closeConsole;
$('#inputForm').onsubmit = async e => {
  e.preventDefault();
  if (!selected) return;
  try {
    await api('/api/bots/' + selected + '/input', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ text:$('#consoleInput').value }) });
    $('#consoleInput').value = ''; notice();
  } catch (err) { notice(err.message); }
};
$('#envCancel').onclick = () => $('#envDialog').close();
$('#envForm').onsubmit = async e => {
  e.preventDefault();
  try {
    const env = {};
    for (const line of $('#envText').value.split('\n').filter(Boolean)) {
      const pos = line.indexOf('=');
      if (pos < 1) throw new Error('Utilisez NOM=valeur pour chaque ligne.');
      Object.defineProperty(env, line.slice(0, pos).trim(), { value: line.slice(pos + 1), enumerable: true, configurable: true });
    }
    await api('/api/bots/' + editing + '/env', { method:'PUT', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ env }) });
    $('#envDialog').close(); notice();
  } catch (err) { alert(err.message); }
};
$('#add').onclick = () => $('#dialog').showModal();
$('#cancel').onclick = () => $('#dialog').close();
$('#chooseFolder').onclick = () => $('#files').click();
$('#githubAutoUpdate').onchange = e => { $('#githubAutoLabel').textContent = e.target.checked ? 'Activé' : 'Désactivé'; };
$('#source').onchange = () => {
  const github = $('#source').value === 'github';
  $('#folderSource').hidden = github;
  $('#githubSource').hidden = !github;
  $('#githubUrl').required = github;
  $('#envName').hidden = github;
};
const ignoredFolders = new Set(['node_modules', '.venv', 'venv', '.git', '__pycache__']);
function folderEntries(files) {
  const entries = [];
  let ignored = 0;
  for (const file of files) {
    const parts = (file.webkitRelativePath || file.name).split('/').slice(file.webkitRelativePath ? 1 : 0);
    if (parts.slice(0, -1).some(part => ignoredFolders.has(part))) { ignored++; continue; }
    entries.push({ file, path:parts.join('/') });
  }
  return { entries, ignored };
}
function uploadBot(data) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/bots');
    let lastStep = -1;
    xhr.upload.onprogress = e => {
      const percent = e.lengthComputable ? Math.round(e.loaded / e.total * 100) : 0;
      $('#progressBar').style.width = percent + '%';
      $('#importStatus').textContent = e.lengthComputable ? 'Envoi · ' + percent + ' %' : 'Envoi en cours…';
      const step = Math.floor(percent / 25);
      if (step > lastStep) { importLine('Envoi · ' + percent + ' %'); lastStep = step; }
    };
    xhr.upload.onload = () => { $('#importStatus').textContent = 'Traitement du dossier…'; importLine('Traitement du dossier par le serveur…'); };
    xhr.onload = () => {
      let body;
      try { body = JSON.parse(xhr.responseText); } catch { reject(new Error('Réponse du serveur invalide')); return; }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body);
      else reject(new Error(body.error || 'Import impossible'));
    };
    xhr.onerror = () => reject(new Error('Connexion au panel interrompue'));
    xhr.send(data);
  });
}
function importLine(message) {
  const el = $('#importLog');
  el.textContent += '[' + new Date().toLocaleTimeString() + '] ' + message + '\n';
  el.scrollTop = el.scrollHeight;
}
$('#files').onchange = () => {
  const files = $('#files').files;
  const folder = files[0]?.webkitRelativePath.split('/')[0];
  const { entries, ignored } = folderEntries(files);
  $('#folderName').textContent = folder ? folder + ' · ' + entries.length + ' fichier(s)' + (ignored ? ' · ' + ignored + ' ignoré(s)' : '') : 'Aucun dossier choisi';
  const hasEnv = entries.some(e => e.path === '.env');
  $('#envName').textContent = hasEnv ? '.env détecté · sera importé automatiquement.' : 'Aucun .env détecté à la racine du dossier.';
};
$('#form').elements.runtime.onchange = e => { $('#form').elements.entry.value = e.target.value === 'python' ? 'main.py' : 'index.js'; };
$('#form').onsubmit = async e => {
  e.preventDefault();
  const form = e.currentTarget, data = new FormData();
  if ($('#source').value === 'github') {
    const submit = form.querySelector('[type=submit]');
    submit.disabled = true;
    $('#importProgress').hidden = false; $('#progressBar').style.width = '100%';
    $('#importLog').textContent = ''; importLine('Téléchargement du dépôt GitHub…');
    $('#importStatus').textContent = 'Import GitHub en cours…';
    try {
      const bot = await api('/api/bots/github', {
        method:'POST', headers:{ 'Content-Type':'application/json' },
        body:JSON.stringify({ name:form.elements.name.value, runtime:form.elements.runtime.value,
          entry:form.elements.entry.value, url:$('#githubUrl').value, autoUpdate:$('#githubAutoUpdate').checked })
      });
      location.href = '/bot.html?id=' + encodeURIComponent(bot.id);
    } catch (err) { $('#importStatus').textContent = err.message; importLine('Erreur · ' + err.message); }
    finally { submit.disabled = false; }
    return;
  }
  const files = [...$('#files').files];
  if (!files.length) { $('#chooseFolder').focus(); $('#folderName').textContent = 'Choisissez un dossier avant d’importer.'; return; }
  for (const key of ['name','runtime','entry']) data.append(key, form.elements[key].value);
  const { entries } = folderEntries(files);
  if (!entries.length) { $('#importStatus').textContent = 'Aucun fichier à importer.'; return; }
  if (entries.length > 1000) { $('#importStatus').textContent = 'Trop de fichiers : 1 000 maximum après exclusion.'; return; }
  data.append('paths', JSON.stringify(entries.map(e => e.path)));
  for (const e of entries) data.append('files', e.file);
  const submit = form.querySelector('[type=submit]'); submit.disabled = true;
  $('#importStatus').textContent = 'Préparation de l’envoi…';
  $('#importProgress').hidden = false; $('#importLog').textContent = ''; $('#progressBar').style.width = '0%';
  importLine('Préparation de ' + entries.length + ' fichier(s).');
  try { const bot = await uploadBot(data); importLine('Import terminé. Ouverture du bot…'); location.href = '/bot.html?id=' + encodeURIComponent(bot.id); }
  catch (err) { $('#importStatus').textContent = err.message; importLine('Erreur · ' + err.message); notice(err.message); }
  finally { submit.disabled = false; }
};
refresh().catch(e => notice(e.message));
setInterval(() => refresh().catch(e => notice(e.message)), 2000);
