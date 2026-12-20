"use client";
import { useState } from 'react';

const commands = 'git clone https://github.com/mioxyky/Falix.js.git\ncd Falix.js\ndocker compose up -d --build';

export default function InstallCommands() {
  const [message, setMessage] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(commands);
      setMessage('Commandes copiées dans le presse-papiers.');
    } catch {
      setMessage('Copie indisponible. Sélectionnez les commandes ci-dessous.');
    }
  }
  return <><div className="codebox"><div className="codehead"><span>Terminal</span><button type="button" onClick={copy}>Copier</button></div><pre><code>{commands}</code></pre></div><p role="status" aria-live="polite">{message}</p></>;
}
