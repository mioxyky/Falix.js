// Chargé avant les styles, pour ne pas afficher un instant le mauvais thème.
try {
  document.documentElement.dataset.theme = localStorage.getItem('theme') || 'auto';
} catch {
  document.documentElement.dataset.theme = 'auto';
}
