/**
 * Décide si un commit est assez ancien pour être installé. Chaque nouveau commit
 * détecté relance le délai, pour ne pas déployer au milieu d'une série de pushs.
 */
export function observe(state, sha, now, delay) {
  const next = { ...state };
  if (sha === next.installed) {
    next.candidate = null;
    next.firstSeen = null;
  } else if (sha !== next.candidate) {
    next.candidate = sha;
    next.firstSeen = now;
  }
  return { state: next, available: Boolean(next.candidate && now - next.firstSeen >= delay) };
}
