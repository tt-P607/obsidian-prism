import fs from 'node:fs';
import path from 'node:path';

export function listJsFilesSorted(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  return fs
    .readdirSync(dirPath)
    .filter((name) => name.endsWith('.js'))
    .sort()
    .map((name) => path.join(dirPath, name));
}

export function readSidebarClientSource(rootDir) {
  const modDir = path.join(rootDir, 'vendor', 'sidebar-studio', 'modules');
  const entry = path.join(rootDir, 'vendor', 'sidebar-studio', 'sidebar-client.js');
  return [...listJsFilesSorted(modDir), entry]
    .map((filePath) => fs.readFileSync(filePath, 'utf8'))
    .join('\n');
}

export function readMascotRigSource(rootDir) {
  const modDir = path.join(rootDir, 'vendor', 'clawd-mascot', 'rig');
  const entry = path.join(rootDir, 'dual-mascot-rig.js');
  return [...listJsFilesSorted(modDir), entry]
    .map((filePath) => fs.readFileSync(filePath, 'utf8'))
    .join('\n');
}
