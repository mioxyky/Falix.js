const $ = s => document.querySelector(s);
let runtime;
async function checkRuntimes() {
  try {
    const response = await fetch('/api/runtimes');
    if (!response.ok) return;
    runtime = await response.json();
    const missing = [];
    if (!runtime.node.available || !runtime.npm.available) missing.push('Node.js 22+ / npm');
    if (!runtime.python.available) missing.push('Python 3 avec venv');
    if (missing.length) {
      $('#runtimeSummary').textContent = missing.join(' · ');
      $('#runtimeNotice').hidden = false;
    }
  } catch {}
}
$('#runtimeHelp').onclick = () => {
  let description, commands;
  if (runtime.docker) {
    description = 'Le conteneur doit fournir Node.js et Python. Récupérez les fichiers du projet puis reconstruisez l’image.';
    commands = 'docker compose up -d --build';
  } else if (runtime.platform === 'linux') {
    description = 'Sur Debian, installez Python et son module venv. Pour JavaScript, utilisez Node.js 22 ou supérieur avec npm. Les instructions Node.js figurent dans le README.';
    commands = 'sudo apt update\nsudo apt install python3 python3-venv';
  } else {
    description = 'Installez Node.js 22 ou supérieur avec npm depuis nodejs.org et Python 3 depuis python.org. Relancez ensuite Falix.js.';
    commands = 'node --version\nnpm --version\npython --version';
  }
  $('#runtimeInstructions').textContent = description;
  $('#runtimeCommands').textContent = commands;
  $('#runtimeDialog').showModal();
};
$('#closeRuntime').onclick = () => $('#runtimeDialog').close();
void checkRuntimes();
