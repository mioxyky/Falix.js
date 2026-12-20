import hljs from '/vendor/highlight/highlight.min.js';
import { el } from './dom.js';

const LANGUAGES = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript',
  py: 'python', json: 'json', md: 'markdown', yml: 'yaml', yaml: 'yaml', toml: 'ini', ini: 'ini', cfg: 'ini', env: 'ini',
  css: 'css', scss: 'scss', html: 'xml', xml: 'xml', svg: 'xml', sh: 'bash', sql: 'sql', lua: 'lua'
};
// Au-delà, la coloration à chaque frappe se ferait sentir.
const MAX_HIGHLIGHTED = 120_000;

function languageOf(path) {
  const name = path.split('/').pop().toLowerCase();
  return name.startsWith('.env') ? 'ini' : LANGUAGES[name.split('.').pop()];
}

/** Zone de code : un textarea transparent posé sur le même texte, coloré. */
export function createCodeArea({ path, text, onInput, onSave }) {
  // Un textarea convertit les fins de ligne Windows : elles sont remises à l'enregistrement.
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const language = languageOf(path);
  const indent = language === 'python' || /^ {4}\S/m.test(text) ? '    ' : /^\t/m.test(text) ? '\t' : '  ';
  const gutter = el('pre.gutter', { 'aria-hidden': 'true' });
  const colored = el('pre', { 'aria-hidden': 'true' });
  const input = el('textarea', {
    value: text, spellcheck: false, autocapitalize: 'off', autocomplete: 'off', wrap: 'off',
    'aria-label': `Contenu de ${path}`,
    'aria-description': 'Tabulation indente. Échap puis Tabulation quitte l’éditeur.'
  });
  let leaving = false;
  let lines = 0;

  function paint() {
    const { value } = input;
    // Le saut final réserve la hauteur d'une dernière ligne vide.
    if (language && value.length < MAX_HIGHLIGHTED) {
      colored.innerHTML = `${hljs.highlight(value, { language }).value}\n`;
    } else {
      colored.textContent = `${value}\n`;
    }
    const count = value.split('\n').length;
    if (count !== lines) {
      lines = count;
      gutter.textContent = Array.from({ length: count }, (_, index) => index + 1).join('\n');
    }
  }

  // execCommand est déprécié, mais reste la seule façon de conserver l'annulation (Ctrl+Z).
  const insert = value => document.execCommand('insertText', false, value);

  function indentLines(remove) {
    const { value, selectionStart, selectionEnd } = input;
    const start = value.lastIndexOf('\n', selectionStart - 1) + 1;
    const block = value.slice(start, selectionEnd);
    const result = remove
      ? block.replace(new RegExp(`^(?:\\t| {1,${indent.length}})`, 'gm'), '')
      : block.replace(/^(?=.)/gm, indent);
    if (result === block) return;
    input.setSelectionRange(start, selectionEnd);
    if (result) insert(result); else document.execCommand('delete');
    input.setSelectionRange(start, start + result.length);
  }

  input.addEventListener('input', () => { paint(); onInput(); });
  input.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      onSave();
    } else if (event.key === 'Tab' && !leaving && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      if (event.shiftKey || input.selectionStart !== input.selectionEnd) indentLines(event.shiftKey);
      else insert(indent);
    } else if (event.key === 'Enter' && !event.isComposing && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      const before = input.value.slice(0, input.selectionStart);
      insert(`\n${before.slice(before.lastIndexOf('\n') + 1).match(/^[ \t]*/)[0]}`);
    }
    if (event.key !== 'Shift') leaving = event.key === 'Escape';
  });
  paint();

  return {
    node: el('div.editor', {}, gutter, el('div.code-area', {}, colored, input)),
    getText: () => eol === '\n' ? input.value : input.value.replaceAll('\n', eol),
    focus() { input.focus({ preventScroll: true }); input.setSelectionRange(0, 0); }
  };
}
