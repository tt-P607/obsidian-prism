import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_ROOT = path.resolve(import.meta.dirname, '..', '..');

export const CS_DIRS = Object.freeze({
  common: 'installer/common',
  setup: 'installer/setup',
  watcher: 'installer/watcher',
});

function resolveDirRel(dirOrKey) {
  return CS_DIRS[dirOrKey] || dirOrKey;
}

function asciiSort(a, b) {
  return a < b ? -1 : (a > b ? 1 : 0);
}

/**
 * Deterministically list all .cs files in an installer C# directory.
 * @param {string} dirOrKey - 'common' | 'setup' | 'watcher' | repo-relative dir path
 * @param {{ root?: string, exclude?: string[] }} [opts]
 * @returns {string[]} Absolute paths sorted by filename (ASCII order)
 */
export function listCsFiles(dirOrKey, { root = DEFAULT_ROOT, exclude = [] } = {}) {
  const relDir = resolveDirRel(dirOrKey);
  const absDir = path.join(root, relDir);
  const excluded = new Set(exclude.map((name) => name.toLowerCase()));
  return fs
    .readdirSync(absDir, { withFileTypes: true })
    .filter((ent) => ent.isFile() && ent.name.endsWith('.cs') && !excluded.has(ent.name.toLowerCase()))
    .map((ent) => ent.name)
    .sort(asciiSort)
    .map((name) => path.join(absDir, name));
}

export function listCommonCsFiles({ root = DEFAULT_ROOT, includeInstallManifest = false, exclude = [] } = {}) {
  const ex = includeInstallManifest ? [...exclude] : ['InstallManifest.cs', ...exclude];
  return listCsFiles('common', { root, exclude: ex });
}

export function listSetupCsFiles({ root = DEFAULT_ROOT, exclude = [] } = {}) {
  return listCsFiles('setup', { root, exclude });
}

export function listWatcherCsFiles({ root = DEFAULT_ROOT, exclude = [] } = {}) {
  return listCsFiles('watcher', { root, exclude });
}

/**
 * Read every .cs file in a directory with raw Buffer & UTF-8 text metadata.
 */
export function readCsEntries(dirOrKey, { root = DEFAULT_ROOT, exclude = [] } = {}) {
  const relDir = resolveDirRel(dirOrKey).replace(/\\/g, '/').replace(/\/+$/, '');
  return listCsFiles(relDir, { root, exclude }).map((absPath) => {
    const file = path.basename(absPath);
    const buf = fs.readFileSync(absPath);
    return {
      file,
      rel: `${relDir}/${file}`,
      absPath,
      buf,
      text: buf.toString('utf8'),
    };
  });
}

/**
 * Deterministically aggregate all .cs source files in a directory into one UTF-8 string.
 */
export function readCsDir(dirOrKey, { root = DEFAULT_ROOT, exclude = [] } = {}) {
  return readCsEntries(dirOrKey, { root, exclude })
    .map((e) => e.text)
    .join('\n');
}

export function readCommonCs({ root = DEFAULT_ROOT, exclude = [] } = {}) {
  return readCsDir('common', { root, exclude });
}

export function readSetupCs({ root = DEFAULT_ROOT, exclude = [] } = {}) {
  return readCsDir('setup', { root, exclude });
}

export function readWatcherCs({ root = DEFAULT_ROOT, exclude = [] } = {}) {
  return readCsDir('watcher', { root, exclude });
}
