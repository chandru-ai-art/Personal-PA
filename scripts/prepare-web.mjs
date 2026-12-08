import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const outDir = path.join(rootDir, 'www');

const copyTargets = [
  'index.html',
  'manifest.json',
  'offline.html',
  'service-worker.js',
  'css',
  'js',
  'assets',
];

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const target of copyTargets) {
  const src = path.join(rootDir, target);
  const dest = path.join(outDir, target);
  if (!fs.existsSync(src)) continue;
  fs.cpSync(src, dest, { recursive: true });
}

console.log('Prepared www/ directory for Capacitor.');
