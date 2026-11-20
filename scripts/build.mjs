import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const build = join(root, 'build');
mkdirSync(build, { recursive: true });
const output = join(build, process.platform === 'win32' ? 'geometry.exe' : 'geometry');
const compiler = process.env.CXX || 'g++';
const flags = ['-std=c++20', '-O2', '-Wall', '-Wextra', '-Wpedantic'];
if (process.platform === 'win32') flags.push('-static');

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}

run(compiler, [...flags, 'engine/main.cpp', '-o', output, '-lmpfr', '-lgmpxx', '-lgmp']);
for (const directory of ['server', 'web', 'tests', 'scripts']) {
  for (const file of readdirSync(join(root, directory))) {
    if (/\.m?js$/.test(file)) run(process.execPath, ['--check', join(directory, file)]);
  }
}
console.log(`Built ${output}`);
