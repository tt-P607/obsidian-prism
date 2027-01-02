import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MANIFEST_CACHE = new Map();

function hasBorealisEntry(dir) {
  return fs.existsSync(path.join(dir, 'borealis-client.js')) || fs.existsSync(path.join(dir, 'dlc.manifest.json'));
}

export function resolveBorealisSourceDir(explicitPath, fallbackPath) {
  const raw = typeof explicitPath === 'string' && explicitPath.trim() ? explicitPath.trim() : fallbackPath;
  const resolved = path.resolve(raw);
  const nestedDlc = path.join(resolved, 'prism-dlc');
  let dir = resolved;
  let resolvedFrom = 'direct';
  if (!hasBorealisEntry(resolved) && hasBorealisEntry(nestedDlc)) {
    dir = nestedDlc;
    resolvedFrom = 'repo-root';
  }
  const manifestPath = path.join(dir, 'dlc.manifest.json');
  const exists = fs.existsSync(path.join(dir, 'borealis-client.js'));
  let id = null;
  let version = null;
  let fileCount = 0;
  let manifestSha256 = null;
  if (fs.existsSync(manifestPath)) {
    try {
      const rawBuf = fs.readFileSync(manifestPath);
      manifestSha256 = crypto.createHash('sha256').update(rawBuf).digest('hex');
      const parsed = JSON.parse(rawBuf.toString('utf8'));
      id = typeof parsed?.id === 'string' ? parsed.id : null;
      version = typeof parsed?.version === 'string' ? parsed.version : null;
      const filesObj = parsed?.integrity?.files;
      if (filesObj && typeof filesObj === 'object' && !Array.isArray(filesObj)) {
        fileCount = Object.keys(filesObj).length;
      }
    } catch {
      // Fail-soft for source discovery; integrity tests validate malformed manifests separately.
    }
  }
  return { dir, manifestPath, exists, id, version, fileCount, manifestSha256, resolvedFrom };
}

function loadManifest(srcDir) {
  const resolvedInfo = resolveBorealisSourceDir(srcDir, srcDir);
  const key = path.resolve(resolvedInfo.dir);
  if (MANIFEST_CACHE.has(key)) return MANIFEST_CACHE.get(key);
  let manifest = null;
  const manifestPath = path.join(key, 'dlc.manifest.json');
  if (fs.existsSync(manifestPath)) {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  }
  const styleFiles = [];
  const stylesObj = manifest?.entry?.styles;
  if (stylesObj && typeof stylesObj === 'object') {
    for (const val of Object.values(stylesObj)) {
      if (Array.isArray(val)) styleFiles.push(...val);
    }
  }
  const scriptFiles = Array.isArray(manifest?.entry?.scripts) ? manifest.entry.scripts.slice() : [];
  const scriptTexts = new Map();
  for (const rel of scriptFiles) {
    const abs = path.join(key, ...rel.split('/'));
    if (fs.existsSync(abs)) scriptTexts.set(rel, fs.readFileSync(abs, 'utf8'));
  }
  const entry = { key, manifest, styleFiles, scriptFiles, scriptTexts };
  MANIFEST_CACHE.set(key, entry);
  return entry;
}

function resolveCssFiles(info, rel) {
  const stem = rel.replace(/\.css$/i, '');
  const continuedRe = new RegExp(`^${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-continued(?:-\\d+)?\\.css$`, 'i');
  const matched = info.styleFiles.filter((f) => f === rel || continuedRe.test(f));
  return matched.length ? matched : [rel];
}

function collectFactoryDeps(info, rel, outOrder, visited) {
  if (visited.has(rel)) return;
  visited.add(rel);
  const src = info.scriptTexts.has(rel)
    ? info.scriptTexts.get(rel)
    : fs.readFileSync(path.join(info.key, ...rel.split('/')), 'utf8');
  const calls = [...src.matchAll(/__agPrismBorealisModules\.(create[A-Za-z0-9_]+Unit)\b/g)].map((m) => m[1]);
  if (calls.length) {
    const relIdx = info.scriptFiles.indexOf(rel);
    const limit = relIdx >= 0 ? relIdx : info.scriptFiles.length;
    for (const fnName of calls) {
      const defRe = new RegExp(`\\.${fnName}\\s*=`);
      for (let i = 0; i < limit; i += 1) {
        const cand = info.scriptFiles[i];
        const candSrc = info.scriptTexts.get(cand) || '';
        if (defRe.test(candSrc)) {
          collectFactoryDeps(info, cand, outOrder, visited);
          break;
        }
      }
    }
  }
  outOrder.push(rel);
}

export function readBorealisSource(srcDir, rel, rootDir = null) {
  if (rel === 'borealis-asset-bridge.js' && rootDir) {
    return fs.readFileSync(path.join(rootDir, 'src/runtime/theme-asset-bridge.js'), 'utf8');
  }
  const info = loadManifest(srcDir);
  if (/\.css$/i.test(rel)) {
    const files = resolveCssFiles(info, rel);
    return files.map((f) => fs.readFileSync(path.join(info.key, ...f.split('/')), 'utf8')).join('\n');
  }
  if (/\.js$/i.test(rel) && info.scriptFiles.length > 0) {
    const ordered = [];
    collectFactoryDeps(info, rel, ordered, new Set());
    return ordered
      .map((f) => (info.scriptTexts.has(f) ? info.scriptTexts.get(f) : fs.readFileSync(path.join(info.key, ...f.split('/')), 'utf8')))
      .join(';\n');
  }
  return fs.readFileSync(path.join(info.key, ...rel.split('/')), 'utf8');
}
