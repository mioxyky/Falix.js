/** Animations déclenchées depuis le code. Le reste est en CSS, dans motion.css. */
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const EASE_OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

function animate(node, keyframes, options) {
  if (reduced.matches) return Promise.resolve();
  return node.animate(keyframes, { easing: EASE_OUT, ...options }).finished.catch(() => {});
}

/** Déplie une liste à sa hauteur réelle. */
export function unfold(node) {
  node.style.overflow = 'hidden';
  return animate(node, { height: ['0px', `${node.offsetHeight}px`], opacity: [0, 1] }, { duration: 180 })
    .then(() => { node.style.overflow = ''; });
}

export function fold(node) {
  node.style.overflow = 'hidden';
  return animate(node, { height: [`${node.offsetHeight}px`, '0px'], opacity: [1, 0] }, { duration: 140 })
    .then(() => node.remove());
}

export const leave = node => animate(node, { opacity: [1, 0], translate: ['0', '16px'] }, { duration: 160 }).then(() => node.remove());

export const pop = node => animate(node, { scale: [0.5, 1.2, 1] }, { duration: 280 });

export const spin = node => animate(node, { rotate: ['0deg', '360deg'] }, { duration: 500 });

/** Retire une fenêtre une fois sa transition de fermeture terminée. */
export async function removeAfterExit(dialog) {
  await Promise.allSettled(dialog.getAnimations().map(animation => animation.finished));
  dialog.remove();
}

/** Change l'état d'un voyant. Une onde part quand le bot passe en ligne. */
export function setLamp(lamp, status) {
  const previous = lamp.dataset.status;
  if (previous === status) return;
  lamp.dataset.status = status;
  if (previous && status === 'running') {
    void animate(lamp, { scale: [0.4, 1], opacity: [0.8, 0] }, { duration: 900, pseudoElement: '::after' });
  }
}

/** Applique un changement visuel global en cercle, depuis l'élément `origin`. */
export async function reveal(origin, change) {
  if (reduced.matches || !document.startViewTransition) return change();
  const box = origin.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const transition = document.startViewTransition(change);
  transition.finished.catch(() => {});
  try {
    await transition.ready;
    document.documentElement.animate(
      { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 420, easing: EASE_OUT, pseudoElement: '::view-transition-new(root)' }
    );
  } catch { /* un autre choix a interrompu la transition */ }
}
