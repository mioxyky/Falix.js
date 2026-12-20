import { existsSync } from 'node:fs';
import path from 'node:path';

const list = value => (value || '').split(',').map(item => item.trim().toLowerCase()).filter(Boolean);

export function loadConfig(env = process.env) {
  const dataDir = path.resolve(env.DATA_DIR || './data');
  const docker = existsSync('/.dockerenv');
  return {
    dataDir,
    botsDir: path.join(dataDir, 'bots'),
    importsDir: path.join(dataDir, 'imports'),
    manifestsDir: path.join(dataDir, 'manifests'),
    metadataFile: path.join(dataDir, 'bots.json'),
    docker,
    port: Number(env.PORT || 3000),
    // Dans un conteneur, c'est Docker qui décide de l'exposition du port.
    host: env.HOST || (docker ? '0.0.0.0' : '127.0.0.1'),
    allowedHosts: list(env.FALIX_ALLOWED_HOSTS),
    python: env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3')
  };
}
