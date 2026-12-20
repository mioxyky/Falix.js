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
