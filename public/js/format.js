const LABELS = {
  stopped: 'Arrêté', starting: 'Démarrage', running: 'En ligne',
  installing: 'Installation des dépendances', updating: 'Mise à jour'
};

export const statusLabel = bot => bot.crash && bot.status === 'stopped' ? `Planté (${bot.crash})` : LABELS[bot.status];

export function lampStatus(bot) {
  if (bot.status === 'running') return 'running';
  if (bot.status !== 'stopped') return 'busy';
  return bot.crash ? 'crashed' : 'stopped';
}

export function fileSize(bytes) {
  if (bytes < 1000) return `${bytes} o`;
  if (bytes < 1e6) return `${Math.round(bytes / 1000)} Ko`;
  return `${(bytes / 1e6).toLocaleString('fr', { maximumFractionDigits: 1 })} Mo`;
}

export function uptime(startedAt) {
  const minutes = Math.floor((Date.now() - startedAt) / 60_000);
  if (minutes < 1) return 'depuis moins d’une minute';
  if (minutes < 60) return `depuis ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `depuis ${hours} h ${minutes % 60} min`;
  const days = Math.floor(hours / 24);
  return `depuis ${days} j ${hours % 24} h`;
}
