import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';

const execute = promisify(execFile);
async function version(command, args) {
  try {
    const { stdout } = await execute(command, args, { timeout:5000, windowsHide:true });
    return { available:true, version:stdout.trim() };
  } catch { return { available:false, version:null }; }
}
export async function detectRuntimes(pythonCommand) {
  const npm = process.platform === 'win32'
    ? version(process.execPath, [path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'), '--version'])
    : version('npm', ['--version']);
  const [npmResult, python] = await Promise.all([
    npm,
    version(pythonCommand, ['-c', 'import venv, ensurepip, platform; print(platform.python_version())'])
  ]);
  const docker = await fs.access('/.dockerenv').then(() => true).catch(() => false);
  return {
    node:{ available:Number(process.versions.node.split('.')[0]) >= 22, version:process.versions.node },
    npm:npmResult, python, platform:process.platform, docker
  };
}
