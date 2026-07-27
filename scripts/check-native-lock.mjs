import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lockPath = path.join(root, 'frontend', 'package-lock.json');
const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
const packages = lock.packages ?? {};

const linuxNativeDependencies = [
  {
    parent: 'node_modules/rollup',
    dependency: '@rollup/rollup-linux-x64-gnu'
  },
  {
    parent: 'node_modules/esbuild',
    dependency: '@esbuild/linux-x64'
  }
];

const errors = [];

for (const { parent, dependency } of linuxNativeDependencies) {
  const expected = packages[parent]?.optionalDependencies?.[dependency];
  const installed = packages[`node_modules/${dependency}`]?.version;

  if (!expected) {
    errors.push(`${parent} does not declare ${dependency}`);
  } else if (!installed) {
    errors.push(`${dependency}@${expected} is missing from frontend/package-lock.json`);
  } else if (installed !== expected) {
    errors.push(`${dependency} is locked at ${installed}, expected ${expected}`);
  }
}

if (errors.length > 0) {
  console.error('Linux native dependency lock check failed:');
  for (const error of errors) {
    console.error(`- ${error}`);
  }
  process.exit(1);
}

console.log('Linux x64 native dependencies are present in the frontend lock file.');
