/**
 * Regroupe les icônes Phosphor utilisées par l'interface dans public/icons.svg.
 * Pour en ajouter une : https://phosphoricons.com, puis `npm run icons`.
 */
import fs from 'node:fs/promises';

const ICONS = {
  regular: [
    'arrow-clockwise', 'arrows-clockwise', 'broom', 'caret-left', 'caret-right', 'check', 'check-circle', 'dots-three',
    'download-simple', 'file', 'file-audio', 'file-code', 'file-css', 'file-html', 'file-image', 'file-js', 'file-lock',
    'file-md', 'file-plus', 'file-py', 'file-sql', 'file-svg', 'file-text', 'file-ts', 'file-video', 'file-zip', 'files',
    'floppy-disk', 'folder-plus', 'folder-simple', 'github-logo', 'key', 'package', 'palette', 'paper-plane-right',
    'pencil-simple', 'plus', 'sliders-horizontal', 'terminal-window', 'trash', 'upload-simple', 'warning-circle', 'x'
  ],
  fill: ['folder', 'folder-open', 'play', 'stop']
};
const assets = new URL('../node_modules/@phosphor-icons/core/assets/', import.meta.url);

const symbols = [];
for (const [weight, names] of Object.entries(ICONS)) {
  for (const name of names) {
    const file = weight === 'regular' ? name : `${name}-${weight}`;
    const svg = await fs.readFile(new URL(`${weight}/${file}.svg`, assets), 'utf8');
    symbols.push(`  <symbol id="${name}" viewBox="0 0 256 256">${svg.replace(/^<svg[^>]*>|<\/svg>\s*$/g, '')}</symbol>`);
  }
}
await fs.writeFile(new URL('../public/icons.svg', import.meta.url),
  `<!-- Phosphor Icons, licence MIT, Copyright (c) 2023 Phosphor Icons. Généré par scripts/icons.js -->
<svg xmlns="http://www.w3.org/2000/svg" fill="currentColor">
${symbols.join('\n')}
</svg>
`);
console.log(`${symbols.length} icônes`);
