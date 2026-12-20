import { icon } from './dom.js';

/** [icône, teinte] selon l'extension. Les teintes suivent le thème, voir files.css. */
const TYPES = {
  js: ['file-js', 'script'], mjs: ['file-js', 'script'], cjs: ['file-js', 'script'], ts: ['file-ts', 'script'],
  py: ['file-py', 'python'], html: ['file-html', 'script'], css: ['file-css', 'style'], scss: ['file-css', 'style'],
  json: ['file-code', 'data'], yml: ['file-code', 'data'], yaml: ['file-code', 'data'], toml: ['file-code', 'data'],
  ini: ['file-code', 'data'], xml: ['file-code', 'data'], sh: ['file-code', 'script'], lua: ['file-code', 'script'],
  sql: ['file-sql', 'data'], db: ['file-sql', 'data'], sqlite: ['file-sql', 'data'],
  md: ['file-md', 'style'], txt: ['file-text'], log: ['file-text'], svg: ['file-svg', 'media'],
  zip: ['file-zip', 'data'], gz: ['file-zip', 'data'], tar: ['file-zip', 'data']
};
for (const extension of ['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico']) TYPES[extension] = ['file-image', 'media'];
for (const extension of ['mp3', 'ogg', 'wav', 'flac']) TYPES[extension] = ['file-audio', 'media'];
for (const extension of ['mp4', 'webm', 'mov']) TYPES[extension] = ['file-video', 'media'];

export function fileIcon(name) {
  const lower = name.toLowerCase();
  const extension = lower.split('.').pop();
  const [symbol, tint = ''] = lower.startsWith('.env') ? ['file-lock', 'secret']
    : Object.hasOwn(TYPES, extension) ? TYPES[extension] : ['file'];
  const svg = icon(symbol);
  svg.dataset.tint = tint;
  return svg;
}
