const button = document.querySelector('.updateButton');
const message = document.querySelector('.updateMessage');
let requested = false;
async function refreshUpdate() {
  try {
    const response = await fetch('/api/update', { cache:'no-store' });
    const state = await response.json();
    if (!response.ok) return;
    button.hidden = !state.available && !state.installing;
    button.disabled = Boolean(state.installing);
    button.textContent = state.installing ? '↻ Mise à jour en cours…' : '↻ Mise à jour';
    message.textContent = state.error || '';
    if (requested && !state.installing && !state.error) {
      requested = false;
      location.reload();
    }
    if (state.error) requested = false;
  } catch {
    if (requested) message.textContent = 'Redémarrage du panel…';
  }
}
button.onclick = async () => {
  if (!confirm('Installer la mise à jour ? Les bots en cours seront arrêtés pendant le redémarrage.')) return;
  try {
    const response = await fetch('/api/update/apply', { method:'POST' });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error);
    requested = true;
    button.disabled = true;
    button.textContent = '↻ Mise à jour en cours…';
    message.textContent = 'Téléchargement et installation…';
  } catch (e) { message.textContent = e.message || 'Mise à jour impossible'; }
};
void refreshUpdate();
setInterval(() => void refreshUpdate(), 5000);
