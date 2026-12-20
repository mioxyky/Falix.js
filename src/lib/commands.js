import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const windows = process.platform === 'win32';

/** Sous Windows, npm est un script .cmd que `spawn` ne lance pas directement. */
export const npm = args => windows
  ? [process.execPath, [path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'), ...args]]
  : ['npm', args];

export const venvPython = directory =>
  path.join(directory, '.venv', windows ? 'Scripts/python.exe' : 'bin/python');

const version = ([command, args]) =>
  execute(command, args, { timeout: 5000, windowsHide: true }).then(({ stdout }) => stdout.trim(), () => null);

export async function detectRuntimes({ python, docker }) {
  const [npmVersion, pythonVersion] = await Promise.all([
    version(npm(['--version'])),
    version([python, ['-c', 'import venv, ensurepip, platform; print(platform.python_version())']])
  ]);
  return { node: process.versions.node, npm: npmVersion, python: pythonVersion, platform: process.platform, docker };
}
