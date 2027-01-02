// Obsidian Prism — Channel 7 媒体安全校验、路径清洗与文件头魔数核验（零第三方依赖 ESM）
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const WALLPAPER_CONFIG_FILENAME = 'obsidian-prism-wallpaper.json';
export const MAX_BLOB_FALLBACK_BYTES = 8 * 1024 * 1024; // 8 MiB
export const MAX_COMPANION_DEPTH_BYTES = 8 * 1024 * 1024; // 8 MiB
export const MAX_IMAGE_FILE_BYTES = 64 * 1024 * 1024; // 64 MiB
export const MAX_VIDEO_FILE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB
export const MAX_CONFIG_FILE_BYTES = 64 * 1024;

export const ALLOWED_MEDIA_EXTENSIONS = Object.freeze({
  '.jpg': Object.freeze({ mediaType: 'image', mimeType: 'image/jpeg' }),
  '.jpeg': Object.freeze({ mediaType: 'image', mimeType: 'image/jpeg' }),
  '.png': Object.freeze({ mediaType: 'image', mimeType: 'image/png' }),
  '.webp': Object.freeze({ mediaType: 'image', mimeType: 'image/webp' }),
  '.gif': Object.freeze({ mediaType: 'image', mimeType: 'image/gif' }),
  '.avif': Object.freeze({ mediaType: 'image', mimeType: 'image/avif' }),
  '.mp4': Object.freeze({ mediaType: 'video', mimeType: 'video/mp4' }),
  '.webm': Object.freeze({ mediaType: 'video', mimeType: 'video/webm' }),
});

export const ALLOWED_VIDEO_EXTENSIONS = new Set(['.mp4', '.webm']);
export const ALLOWED_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif']);
export const WORKSHOP_ID_RE = /^\d{1,16}$/;
export const RECENT_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
export const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
export const URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]+:/;
export const ALLOWED_ORIGIN_RE =
  /^(?:https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?|(?:vscode-file|app|plugin|chrome-extension):\/\/[a-z0-9._-]+)$/i;
export const ALLOWED_EXT_ORIGIN_RE = /^(?:vscode-file|app|plugin|chrome-extension):\/\/[a-z0-9._-]+$/i;

export const BLOCKED_DIR_SEGMENTS = new Set([
  '.ssh', '.aws', '.azure', '.kube', '.gnupg', '.gpg', '.docker',
  '.gemini', '.antigravity', '.claude', '.codex', '.cursor', '.vscode-server',
  'keychains', '1password', 'bitwarden',
]);

const BLOCKED_SUBPATHS = [
  '/.config/gcloud', '/.config/gh', '/.config/op', '/.config/aws',
  '/.config/antigravity', '/.config/code',
  '/appdata/roaming/gnupg', '/appdata/roaming/microsoft/protect',
  '/appdata/roaming/microsoft/credentials', '/appdata/local/microsoft/credentials',
  '/appdata/roaming/antigravity', '/appdata/local/antigravity',
  '/library/keychains', '/library/application support/antigravity',
];

const REDLINE_DIR_SEGMENTS = new Set([
  'conversations_archive', 'prism-knowledge-space', 'antigravity-spark',
]);

const WIN_RESERVED_DEVICE_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

const MP4_BRANDS = new Set([
  'isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'avc1', 'mp41', 'mp42',
  'M4V ', 'M4A ', 'f4v ', 'qt  ', 'dash', 'msdh', 'msix', 'av01', 'hev1',
  'hvc1', '3gp4', '3gp5', '3gp6',
]);
const AVIF_BRANDS = new Set(['avif', 'avis']);

export function isPlainObject(val) { return Boolean(val && typeof val === 'object' && !Array.isArray(val)); }
export function hasOwn(obj, key) { return Boolean(obj && !FORBIDDEN_OBJECT_KEYS.has(key) && Object.prototype.hasOwnProperty.call(obj, key)); }
export function clampNumber(val, min, max, fallback, decimals = 2) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.min(max, Math.max(min, n));
  if (decimals <= 0) return Math.round(clamped);
  const factor = 10 ** decimals;
  return Math.round(clamped * factor) / factor;
}
export function stripTrailingSlashes(str) {
  let s = String(str || '');
  while (s.endsWith('/')) s = s.slice(0, -1);
  return s;
}
export function stripExtendedWinPrefix(p) {
  const s = String(p || '');
  return /^\\\\\?\\[a-zA-Z]:\\/.test(s) ? s.slice(4) : s;
}
export const OPEN_NOFOLLOW_RDONLY = fs.constants.O_RDONLY | (typeof fs.constants.O_NOFOLLOW === 'number' ? fs.constants.O_NOFOLLOW : 0);
export function realpathNativeCleanSync(targetPath) {
  const fn = typeof fs.realpathSync.native === 'function' ? fs.realpathSync.native : fs.realpathSync;
  return stripExtendedWinPrefix(fn(targetPath));
}
export async function realpathNativeCleanAsync(targetPath) { return stripExtendedWinPrefix(await fs.promises.realpath(targetPath)); }
export function etagMatchesHeader(ifNoneMatch, etag) {
  if (!ifNoneMatch || !etag) return false;
  const raw = String(ifNoneMatch).trim();
  if (!raw) return false;
  if (raw === '*' || raw === etag) return true;
  const normTarget = etag.startsWith('W/') ? etag.slice(2) : etag;
  for (const part of raw.split(',')) {
    const tok = part.trim();
    if (tok && (tok.startsWith('W/') ? tok.slice(2) : tok) === normTarget) return true;
  }
  return false;
}
export const normalizePosixLower = (p) => String(p || '').replace(/\\/g, '/').toLowerCase();

export function isWindowsShortNameSegment(seg) {
  const idx = seg.lastIndexOf('~');
  if (idx < 0 || idx === seg.length - 1) return false;
  for (let i = idx + 1; i < seg.length; i++) {
    const code = seg.charCodeAt(i);
    if (code < 48 || code > 57) return false;
  }
  return true;
}

export function hasWindowsShortNameSegment(candidatePath) {
  const s = String(candidatePath || '');
  if (process.platform !== 'win32' && !/^[a-zA-Z]:[\\/]/.test(s)) {
    return false;
  }
  const segs = normalizePosixLower(s).split('/');
  for (let i = 0; i < segs.length; i++) {
    if (segs[i] && isWindowsShortNameSegment(segs[i])) {
      return true;
    }
  }
  return false;
}

export function hasRedlineSegment(targetPath) {
  const parts = path.resolve(targetPath).split(/[\\/]+/).filter(Boolean);
  for (const seg of parts) {
    if (REDLINE_DIR_SEGMENTS.has(seg.toLowerCase())) {
      return true;
    }
  }
  return false;
}

export function normalizeCmpPath(p) {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function isWithinOrEqualDir(targetPath, rootDir) {
  if (!targetPath || !rootDir) return false;
  const t = normalizeCmpPath(targetPath);
  const r = normalizeCmpPath(rootDir);
  if (t === r) return true;
  const prefix = r.endsWith(path.sep) ? r : r + path.sep;
  return t.startsWith(prefix);
}

export function isStrictlyWithinDir(targetPath, rootDir) {
  if (!targetPath || !rootDir) return false;
  const t = normalizeCmpPath(targetPath);
  const r = normalizeCmpPath(rootDir);
  if (t === r) return false;
  const prefix = r.endsWith(path.sep) ? r : r + path.sep;
  return t.startsWith(prefix);
}

export function hasSymlinkInChain(targetPath, stopRoot = '') {
  let cur = path.resolve(targetPath);
  const stop = stopRoot ? normalizeCmpPath(stopRoot) : '';
  for (let depth = 0; depth < 64; depth++) {
    try { if (fs.lstatSync(cur).isSymbolicLink() && !isTrustedWinGeminiJunctionPath(cur)) return true; }
    catch (err) { if (err && err.code !== 'ENOENT') return true; }
    if (stop && normalizeCmpPath(cur) === stop) break;
    const parent = path.dirname(cur);
    if (!parent || parent === cur) break;
    cur = parent;
  }
  return false;
}
export async function hasSymlinkInChainAsync(targetPath, stopRoot = '') {
  let cur = path.resolve(targetPath);
  const stop = stopRoot ? normalizeCmpPath(stopRoot) : '';
  for (let depth = 0; depth < 64; depth++) {
    try { if ((await fs.promises.lstat(cur)).isSymbolicLink() && !isTrustedWinGeminiJunctionPath(cur)) return true; }
    catch (err) { if (err && err.code !== 'ENOENT') return true; }
    if (stop && normalizeCmpPath(cur) === stop) break;
    const parent = path.dirname(cur);
    if (!parent || parent === cur) break;
    cur = parent;
  }
  return false;
}

export function isSymlinkPathSync(targetPath) {
  try {
    return fs.lstatSync(targetPath).isSymbolicLink();
  } catch {
    return false;
  }
}

export function isUncOrDevicePath(rawStr) {
  const s = String(rawStr || '');
  if (!s) return false;
  if (s.startsWith('\\\\') || s.startsWith('//')) return true;
  if (/^[\\/]{2}[?.][\\/]/.test(s)) return true;
  const parts = s.split(/[\\/]+/).filter(Boolean);
  for (const part of parts) {
    const base = part.split('.')[0];
    if (WIN_RESERVED_DEVICE_RE.test(base)) return true;
  }
  return false;
}

export function expandLeadingTilde(rawPath) {
  if (rawPath === '~') return os.homedir();
  if (rawPath.startsWith('~/') || rawPath.startsWith('~\\')) {
    return path.join(os.homedir(), rawPath.slice(2));
  }
  return rawPath;
}

export function isSystemOrBlockedSubpath(candidatePath, opts = {}) {
  const norm = normalizePosixLower(candidatePath).replace(/\/+/g, '/');
  if (!norm) return true;

  if (/^[a-z]:\/(?:windows|programdata|system volume information|\$recycle\.bin)(?:\/|$)/.test(norm)) {
    return true;
  }
  if (/^\/(?:etc|proc|sys|dev|boot|root|sbin|usr\/sbin|var\/run|run|private\/etc|private\/var\/db|system\/library)(?:\/|$)/.test(norm)) {
    return true;
  }
  if (/^[a-z]:\/(?:etc|proc|sys|dev|boot|root)(?:\/|$)/.test(norm)) {
    return true;
  }

  for (const envVar of [process.env.SystemRoot, process.env.WINDIR]) {
    if (!envVar) continue;
    const envNorm = stripTrailingSlashes(normalizePosixLower(envVar));
    if (envNorm && (norm === envNorm || norm.startsWith(`${envNorm}/`))) {
      return true;
    }
  }

  if (Array.isArray(opts.extraBlockedDirs)) {
    for (const dir of opts.extraBlockedDirs) {
      if (typeof dir !== 'string' || !dir.trim()) continue;
      const dNorm = stripTrailingSlashes(normalizePosixLower(path.resolve(dir)));
      if (dNorm && (norm === dNorm || norm.startsWith(`${dNorm}/`))) {
        return true;
      }
    }
  }

  const lastSlash = norm.lastIndexOf('/');
  const dirPart = lastSlash >= 0 ? norm.slice(0, lastSlash) : '';
  const paddedDir = `${dirPart}/`;
  for (const sub of BLOCKED_SUBPATHS) {
    if (paddedDir.includes(`${sub}/`)) {
      return true;
    }
  }
  return false;
}

export function isSensitiveSystemOrCredentialPath(candidatePath, opts = {}) {
  const norm = normalizePosixLower(candidatePath).replace(/\/+/g, '/');
  if (!norm) return true;
  if (isSystemOrBlockedSubpath(candidatePath, opts)) return true;

  const lastSlash = norm.lastIndexOf('/');
  const dirPart = lastSlash >= 0 ? norm.slice(0, lastSlash) : '';
  const dirSegments = dirPart.split('/').filter(Boolean);
  for (const seg of dirSegments) {
    if (BLOCKED_DIR_SEGMENTS.has(seg)) {
      return true;
    }
  }
  return false;
}

export function isSensitiveDirectoryPath(dirPath, opts = {}) {
  const norm = stripTrailingSlashes(normalizePosixLower(dirPath).replace(/\/+/g, '/'));
  if (!norm) return true;
  if (isSystemOrBlockedSubpath(`${norm}/placeholder.txt`, opts)) return true;
  const segs = norm.split('/').filter(Boolean);
  for (const seg of segs) {
    if (BLOCKED_DIR_SEGMENTS.has(seg) || REDLINE_DIR_SEGMENTS.has(seg)) {
      return true;
    }
  }
  return false;
}

const TRUSTED_WIN_GEMINI_SUBDIRS = new Set(['config', 'antigravity', 'antigravity-cli']);

const isSafeWinRealDir = (real) => Boolean(real && !isUncOrDevicePath(real) && !hasWindowsShortNameSegment(real) && !hasRedlineSegment(real) && !isSystemOrBlockedSubpath(`${real}/placeholder.txt`));
function resolveTrustedWinJunctionTarget(dirPath) {
  if (process.platform !== 'win32') return null;
  try {
    if (!fs.lstatSync(dirPath).isSymbolicLink() || !fs.statSync(dirPath).isDirectory()) return null;
    const real = realpathNativeCleanSync(dirPath);
    return isSafeWinRealDir(real) ? real : null;
  } catch { return null; }
}
const resolveTrustedGeminiRoot = (homeDir = os.homedir()) => { const r = path.join(path.resolve(homeDir), '.gemini'); return resolveTrustedWinJunctionTarget(r) || r; };
function isTrustedWinGeminiJunctionPath(targetPath, homeDir = os.homedir()) {
  if (process.platform !== 'win32') return false;
  const norm = normalizeCmpPath(targetPath), root = path.join(path.resolve(homeDir), '.gemini');
  return [root, ...[...TRUSTED_WIN_GEMINI_SUBDIRS].map((s) => path.join(root, s))].some((c) => norm === normalizeCmpPath(c) && Boolean(resolveTrustedWinJunctionTarget(c)));
}
function canonicalizeTrustedGeminiPath(targetPath, homeDir = os.homedir()) {
  const resolved = path.resolve(targetPath);
  if (process.platform !== 'win32') return { effectivePath: resolved, effectiveRoot: '' };
  const root = path.join(path.resolve(homeDir), '.gemini');
  const pairs = [...[...TRUSTED_WIN_GEMINI_SUBDIRS].map((s) => [path.join(root, s), () => resolveTrustedGeminiSubdir(s, homeDir)]), [root, () => resolveTrustedGeminiRoot(homeDir)]];
  for (const [rawBase, getReal] of pairs) {
    if (!isWithinOrEqualDir(resolved, rawBase)) continue;
    const realBase = getReal();
    if (normalizeCmpPath(realBase) === normalizeCmpPath(rawBase)) continue;
    const rel = path.relative(rawBase, resolved);
    return { effectivePath: rel ? path.join(realBase, rel) : realBase, effectiveRoot: realBase };
  }
  return { effectivePath: resolved, effectiveRoot: '' };
}
export function resolveTrustedGeminiSubdir(subdir, homeDir = os.homedir()) {
  const rawRoot = path.join(path.resolve(homeDir), '.gemini'), base = path.join(rawRoot, subdir);
  if (process.platform !== 'win32' || !TRUSTED_WIN_GEMINI_SUBDIRS.has(subdir)) return base;
  const direct = resolveTrustedWinJunctionTarget(base);
  if (direct) return direct;
  const trustedRoot = resolveTrustedGeminiRoot(homeDir), candidate = path.join(trustedRoot, subdir);
  if (normalizeCmpPath(trustedRoot) === normalizeCmpPath(rawRoot)) return base;
  try {
    const lst = fs.lstatSync(candidate);
    if (lst.isSymbolicLink()) return resolveTrustedWinJunctionTarget(candidate) || base;
    if (!lst.isDirectory()) return base;
    const real = realpathNativeCleanSync(candidate);
    return isSafeWinRealDir(real) ? real : base;
  } catch (err) { return err?.code === 'ENOENT' ? candidate : base; }
}
export function collectAllowedConfigRoots(homeDir = os.homedir()) {
  const h = path.resolve(homeDir);
  const baseRoots = [resolveTrustedGeminiRoot(h), path.join(h, '.gemini'), resolveTrustedGeminiSubdir('config', h), resolveTrustedGeminiSubdir('antigravity', h), resolveTrustedGeminiSubdir('antigravity-cli', h), os.tmpdir()].filter(Boolean);
  const allRoots = [], realRoots = [], seenAll = new Set(), seenReal = new Set();
  for (const root of baseRoots) {
    const resolved = path.resolve(root), key = normalizeCmpPath(resolved);
    if (!seenAll.has(key)) { seenAll.add(key); allRoots.push(resolved); }
    try {
      const real = realpathNativeCleanSync(resolved), rKey = normalizeCmpPath(real);
      if (!seenAll.has(rKey)) { seenAll.add(rKey); allRoots.push(real); }
      if (!seenReal.has(rKey)) { seenReal.add(rKey); realRoots.push(real); }
    } catch { if (!seenReal.has(key)) { seenReal.add(key); realRoots.push(resolved); } }
  }
  return { allRoots, realRoots };
}

function resolveSafeConfigPathOverride(rawCandidate) {
  if (typeof rawCandidate !== 'string') return null;
  const trimmed = rawCandidate.trim();
  if (!trimmed || trimmed.length > 4096) return null;
  if (CONTROL_CHAR_RE.test(trimmed) || URL_SCHEME_RE.test(trimmed)) return null;
  if (isUncOrDevicePath(trimmed)) return null;

  const expanded = expandLeadingTilde(trimmed);
  if (isUncOrDevicePath(expanded)) return null;

  const rawResolved = path.resolve(expanded);
  if (isUncOrDevicePath(rawResolved)) return null;
  if (path.basename(rawResolved).toLowerCase() !== WALLPAPER_CONFIG_FILENAME) return null;
  if (hasRedlineSegment(rawResolved) || isSystemOrBlockedSubpath(rawResolved)) return null;

  const canon = canonicalizeTrustedGeminiPath(rawResolved);
  const resolved = canon.effectivePath;
  if (isUncOrDevicePath(resolved)) return null;
  if (hasRedlineSegment(resolved) || isSystemOrBlockedSubpath(resolved)) return null;

  const parentDir = path.dirname(resolved);
  const { allRoots, realRoots } = collectAllowedConfigRoots();
  const matchedRoot = (canon.effectiveRoot && isWithinOrEqualDir(parentDir, canon.effectiveRoot) ? canon.effectiveRoot : null)
    || allRoots.find((root) => isWithinOrEqualDir(parentDir, root));
  if (!matchedRoot) return null;

  const relDir = path.relative(matchedRoot, parentDir);
  if (relDir) {
    const relSegs = relDir.split(/[\\/]+/).filter(Boolean);
    for (const seg of relSegs) {
      const low = seg.toLowerCase();
      if (low === '..' || BLOCKED_DIR_SEGMENTS.has(low) || REDLINE_DIR_SEGMENTS.has(low)) {
        return null;
      }
      if ((process.platform === 'win32' || /^[a-zA-Z]:[\\/]/.test(resolved)) && isWindowsShortNameSegment(low)) {
        return null;
      }
    }
  }

  if (hasSymlinkInChain(resolved, matchedRoot)) return null;

  let existingCur = parentDir;
  let realExisting = '';
  for (let depth = 0; depth < 64; depth++) {
    try {
      fs.lstatSync(existingCur);
      realExisting = realpathNativeCleanSync(existingCur);
      break;
    } catch (err) {
      if (!err || err.code !== 'ENOENT') return null;
      if (normalizeCmpPath(existingCur) === normalizeCmpPath(matchedRoot)) break;
      const up = path.dirname(existingCur);
      if (!up || up === existingCur) break;
      existingCur = up;
    }
  }
  if (realExisting) {
    if (isUncOrDevicePath(realExisting) || hasWindowsShortNameSegment(realExisting)) return null;
    if (hasRedlineSegment(realExisting) || isSystemOrBlockedSubpath(path.join(realExisting, WALLPAPER_CONFIG_FILENAME))) {
      return null;
    }
    if (!realRoots.some((root) => isWithinOrEqualDir(realExisting, root))) {
      return null;
    }
  }
  return resolved;
}

export function resolveWallpaperConfigPath(opts = {}) {
  const defaultPath = path.join(resolveTrustedGeminiSubdir('config'), WALLPAPER_CONFIG_FILENAME);
  if (opts && typeof opts.configPath === 'string' && opts.configPath.trim()) {
    const trimmed = opts.configPath.trim();
    if (!CONTROL_CHAR_RE.test(trimmed) && !URL_SCHEME_RE.test(trimmed) && !isUncOrDevicePath(trimmed)) {
      const rawResolved = path.resolve(expandLeadingTilde(trimmed));
      if (!isUncOrDevicePath(rawResolved) && !hasRedlineSegment(rawResolved)) {
        const resolved = canonicalizeTrustedGeminiPath(rawResolved).effectivePath;
        if (!isUncOrDevicePath(resolved) && !hasRedlineSegment(resolved)) {
          return resolved;
        }
      }
    }
    return defaultPath;
  }
  const envPath = String(process.env.PRISM_WALLPAPER_CONFIG_PATH || '').trim();
  if (envPath) {
    const safeOverride = resolveSafeConfigPathOverride(envPath);
    if (safeOverride) return safeOverride;
  }
  return defaultPath;
}

export function readSmallTextFileSingleFdSync(targetPath, maxBytes) {
  let fd = null;
  try {
    const lst = fs.lstatSync(targetPath);
    if (lst.isSymbolicLink() || !lst.isFile()) return null;
    fd = fs.openSync(targetPath, 'r');
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size <= 0 || st.size > maxBytes) return null;
    if (lst.ino && st.ino && (lst.ino !== st.ino || lst.dev !== st.dev)) return null;
    const buf = Buffer.allocUnsafe(st.size);
    let total = 0;
    while (total < st.size) {
      const n = fs.readSync(fd, buf, total, st.size - total, total);
      if (n <= 0) break;
      total += n;
    }
    return buf.subarray(0, total).toString('utf8');
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

export function verifyMediaMagicBytes(ext, headerBuf, bytesRead = headerBuf?.length || 0) {
  if (!Buffer.isBuffer(headerBuf) || bytesRead < 4) return false;
  const e = String(ext || '').toLowerCase();

  if (e === '.jpg' || e === '.jpeg') {
    return bytesRead >= 3 && headerBuf[0] === 0xff && headerBuf[1] === 0xd8 && headerBuf[2] === 0xff;
  }
  if (e === '.png') {
    return (
      bytesRead >= 8 &&
      headerBuf[0] === 0x89 && headerBuf[1] === 0x50 &&
      headerBuf[2] === 0x4e && headerBuf[3] === 0x47 &&
      headerBuf[4] === 0x0d && headerBuf[5] === 0x0a &&
      headerBuf[6] === 0x1a && headerBuf[7] === 0x0a
    );
  }
  if (e === '.gif') {
    if (bytesRead < 6) return false;
    const sig = headerBuf.subarray(0, 6).toString('ascii');
    return sig === 'GIF87a' || sig === 'GIF89a';
  }
  if (e === '.webp') {
    if (bytesRead < 12) return false;
    return (
      headerBuf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      headerBuf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (e === '.webm') {
    return (
      bytesRead >= 4 &&
      headerBuf[0] === 0x1a && headerBuf[1] === 0x45 &&
      headerBuf[2] === 0xdf && headerBuf[3] === 0xa3
    );
  }
  if (e === '.avif' || e === '.mp4') {
    if (bytesRead < 12) return false;
    if (headerBuf.subarray(4, 8).toString('ascii') !== 'ftyp') return false;
    const boxSize = headerBuf.readUInt32BE(0);
    if (boxSize === 1 || (boxSize >= 2 && boxSize < 16)) return false;
    const limit = boxSize === 0 ? bytesRead : Math.min(bytesRead, boxSize);
    const major = headerBuf.subarray(8, 12).toString('ascii');
    const compat = [];
    for (let off = 16; off + 4 <= limit; off += 4) {
      compat.push(headerBuf.subarray(off, off + 4).toString('ascii'));
    }
    if (e === '.avif') {
      return AVIF_BRANDS.has(major) || compat.some((b) => AVIF_BRANDS.has(b));
    }
    if (AVIF_BRANDS.has(major) && !compat.some((b) => MP4_BRANDS.has(b))) {
      return false;
    }
    return MP4_BRANDS.has(major) || compat.some((b) => MP4_BRANDS.has(b));
  }
  return false;
}

function resolveMediaMaxBytes(opts, mediaType) {
  const maxImg = Number.isFinite(Number(opts.maxImageBytes)) && Number(opts.maxImageBytes) > 0 ? Number(opts.maxImageBytes) : MAX_IMAGE_FILE_BYTES;
  const maxVid = Number.isFinite(Number(opts.maxVideoBytes)) && Number(opts.maxVideoBytes) > 0 ? Number(opts.maxVideoBytes) : MAX_VIDEO_FILE_BYTES;
  return mediaType === 'video' ? maxVid : maxImg;
}

function precheckMediaPathInput(rawPath, opts = {}) {
  if (typeof rawPath !== 'string') return { ok: false, code: 'invalid-path', error: 'Media path must be a non-empty string' };
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > 4096) return { ok: false, code: 'invalid-path', error: 'Media path is empty or too long' };
  if (CONTROL_CHAR_RE.test(trimmed)) return { ok: false, code: 'invalid-path', error: 'Media path contains illegal control characters' };
  if (URL_SCHEME_RE.test(trimmed)) return { ok: false, code: 'invalid-scheme', error: 'Only local file paths are allowed' };
  if (isUncOrDevicePath(trimmed)) return { ok: false, code: 'blocked-unc-or-device', error: 'UNC and NT device paths are not allowed' };
  const expanded = expandLeadingTilde(trimmed);
  if (isUncOrDevicePath(expanded)) return { ok: false, code: 'blocked-unc-or-device', error: 'UNC and NT device paths are not allowed' };
  const rawExt = path.extname(expanded).toLowerCase();
  const rawSpec = Object.prototype.hasOwnProperty.call(ALLOWED_MEDIA_EXTENSIONS, rawExt) ? ALLOWED_MEDIA_EXTENSIONS[rawExt] : null;
  if (!rawSpec) return { ok: false, code: 'unsupported-extension', error: `Unsupported wallpaper extension: ${rawExt || '(none)'}` };
  if (isSensitiveSystemOrCredentialPath(trimmed, opts) || isSensitiveSystemOrCredentialPath(expanded, opts)) {
    return { ok: false, code: 'blocked-sensitive-path', error: 'Access to sensitive system or credential directories is forbidden' };
  }
  const resolved = path.resolve(expanded);
  if (isUncOrDevicePath(resolved)) return { ok: false, code: 'blocked-unc-or-device', error: 'UNC and NT device paths are not allowed' };
  if (isSensitiveSystemOrCredentialPath(resolved, opts)) {
    return { ok: false, code: 'blocked-sensitive-path', error: 'Access to sensitive system or credential directories is forbidden' };
  }
  return { ok: true, resolved, rawExt, rawSpec };
}

function checkCanonicalMediaTarget(realPath, rawExt, opts = {}) {
  if (isUncOrDevicePath(realPath)) return { ok: false, code: 'blocked-unc-or-device', error: 'Resolved path points to UNC or device path' };
  if (hasWindowsShortNameSegment(realPath)) return { ok: false, code: 'blocked-sensitive-path', error: 'Unexpanded Windows 8.3 short path segment is not allowed' };
  if (isSensitiveSystemOrCredentialPath(realPath, opts)) return { ok: false, code: 'blocked-sensitive-path', error: 'Resolved path escapes into a sensitive system or credential directory' };
  if (opts.expectedRootDir && !isStrictlyWithinDir(realPath, opts.expectedRootDir)) {
    return { ok: false, code: 'path-outside-root', error: 'Resolved media path escapes authorized workshop root' };
  }
  const realExt = path.extname(realPath).toLowerCase();
  const realSpec = Object.prototype.hasOwnProperty.call(ALLOWED_MEDIA_EXTENSIONS, realExt) ? ALLOWED_MEDIA_EXTENSIONS[realExt] : null;
  if (!realSpec || realExt !== rawExt) return { ok: false, code: 'unsupported-extension', error: 'Canonical file extension does not match allowlist' };
  return { ok: true, realExt, realSpec, maxBytes: resolveMediaMaxBytes(opts, realSpec.mediaType) };
}

function checkOpenedMediaStat(lstat, stat, maxBytes) {
  if (!stat.isFile()) return { ok: false, code: 'not-a-regular-file', error: 'Canonical wallpaper target is not a regular file' };
  if (lstat.ino && stat.ino && (lstat.ino !== stat.ino || lstat.dev !== stat.dev)) {
    return { ok: false, code: 'file-unreadable', error: 'Wallpaper file inode changed during verification' };
  }
  const size = Number(stat.size);
  if (size <= 0) return { ok: false, code: 'empty-file', error: 'Wallpaper file is empty' };
  if (size > maxBytes) return { ok: false, code: 'file-too-large', error: `Wallpaper file exceeds max allowed size (${maxBytes} bytes)` };
  return { ok: true, size };
}

export function isSameStatIdentity(a, b) {
  if (!a || !b || a.size !== b.size || a.mtimeMs !== b.mtimeMs || a.ctimeMs !== b.ctimeMs) return false;
  if (a.mtimeNs !== undefined && b.mtimeNs !== undefined && a.mtimeNs !== b.mtimeNs) return false;
  if (a.ctimeNs !== undefined && b.ctimeNs !== undefined && a.ctimeNs !== b.ctimeNs) return false;
  return !(a.ino && b.ino && (a.ino !== b.ino || a.dev !== b.dev));
}

export function captureStatIdentity(st) {
  return { ino: st.ino, dev: st.dev, size: st.size, mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs, mtimeNs: st.mtimeNs, ctimeNs: st.ctimeNs };
}

export function validateWallpaperMediaPath(rawPath, opts = {}) {
  const pre = precheckMediaPathInput(rawPath, opts);
  if (!pre.ok) return pre;
  let lstat;
  try { lstat = fs.lstatSync(pre.resolved); } catch (err) {
    const code = err && err.code === 'ENOENT' ? 'file-not-found' : 'file-unreadable';
    return { ok: false, code, error: `Wallpaper file not accessible: ${code}` };
  }
  if (lstat.isSymbolicLink()) return { ok: false, code: 'symlink-not-allowed', error: 'Symbolic link wallpaper files are not allowed' };
  if (!lstat.isFile()) return { ok: false, code: 'not-a-regular-file', error: 'Wallpaper path must point to a regular file' };
  let realPath;
  try { realPath = realpathNativeCleanSync(pre.resolved); } catch {
    return { ok: false, code: 'file-unreadable', error: 'Failed to resolve canonical wallpaper path' };
  }
  const canon = checkCanonicalMediaTarget(realPath, pre.rawExt, opts);
  if (!canon.ok) return canon;
  const header = Buffer.alloc(64);
  let bytesRead = 0, stat = null, fd = null;
  try {
    fd = fs.openSync(realPath, 'r');
    stat = fs.fstatSync(fd);
    const sz = checkOpenedMediaStat(lstat, stat, canon.maxBytes);
    if (!sz.ok) return sz;
    bytesRead = fs.readSync(fd, header, 0, header.length, 0);
  } catch {
    return { ok: false, code: 'file-unreadable', error: 'Failed to read wallpaper file header' };
  } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch {} }
  }
  if (!verifyMediaMagicBytes(canon.realExt, header, bytesRead)) {
    return { ok: false, code: 'invalid-magic-bytes', error: `File signature does not match declared ${canon.realExt} media format` };
  }
  return { ok: true, realPath, ext: canon.realExt, mediaType: canon.realSpec.mediaType, mimeType: canon.realSpec.mimeType, size: stat.size };
}

export async function validateWallpaperMediaPathAsync(rawPath, opts = {}, verifyCache = null) {
  const pre = precheckMediaPathInput(rawPath, opts);
  if (!pre.ok) return pre;
  const { resolved, rawExt, rawSpec } = pre;
  const parentDir = path.dirname(resolved);
  let lstat, parentLstat = null;
  try {
    [lstat, parentLstat] = await Promise.all([
      fs.promises.lstat(resolved, { bigint: true }),
      verifyCache ? fs.promises.lstat(parentDir, { bigint: true }).catch(() => null) : Promise.resolve(null),
    ]);
  } catch (err) {
    verifyCache?.deletePath?.(resolved);
    const code = err && err.code === 'ENOENT' ? 'file-not-found' : 'file-unreadable';
    return { ok: false, code, error: `Wallpaper file not accessible: ${code}` };
  }
  if (lstat.isSymbolicLink()) { verifyCache?.deletePath?.(resolved); return { ok: false, code: 'symlink-not-allowed', error: 'Symbolic link wallpaper files are not allowed' }; }
  if (!lstat.isFile()) { verifyCache?.deletePath?.(resolved); return { ok: false, code: 'not-a-regular-file', error: 'Wallpaper path must point to a regular file' }; }
  const preSize = checkOpenedMediaStat(lstat, lstat, resolveMediaMaxBytes(opts, rawSpec.mediaType));
  if (!preSize.ok) { if (preSize.code === 'empty-file') verifyCache?.deletePath?.(resolved); return preSize; }
  if (verifyCache && parentLstat && !parentLstat.isSymbolicLink() && parentLstat.isDirectory()) {
    const cached = verifyCache.getPath?.(resolved, opts);
    if (
      cached && isSameStatIdentity(lstat, cached.stat) &&
      cached.parentIno === parentLstat.ino && cached.parentDev === parentLstat.dev &&
      cached.ext === rawExt && checkCanonicalMediaTarget(cached.realPath, rawExt, opts).ok
    ) {
      return { ok: true, realPath: cached.realPath, ext: cached.ext, mediaType: cached.mediaType, mimeType: cached.mimeType, size: preSize.size, _preverifiedStat: cached.stat };
    }
  }
  let realPath;
  try { realPath = await realpathNativeCleanAsync(resolved); } catch {
    verifyCache?.deletePath?.(resolved);
    return { ok: false, code: 'file-unreadable', error: 'Failed to resolve canonical wallpaper path' };
  }
  const canon = checkCanonicalMediaTarget(realPath, rawExt, opts);
  if (!canon.ok) return canon;
  const header = Buffer.alloc(64);
  let bytesRead = 0, stat = null, fh = null;
  try {
    fh = await fs.promises.open(realPath, OPEN_NOFOLLOW_RDONLY);
    stat = await fh.stat({ bigint: true });
    const sz = checkOpenedMediaStat(lstat, stat, canon.maxBytes);
    if (!sz.ok) return sz;
    bytesRead = (await fh.read(header, 0, header.length, 0)).bytesRead;
  } catch (err) {
    return { ok: false, code: err && err.code === 'ELOOP' ? 'symlink-not-allowed' : 'file-unreadable', error: 'Failed to read wallpaper file header' };
  } finally {
    if (fh) { try { await fh.close(); } catch {} }
  }
  if (!verifyMediaMagicBytes(canon.realExt, header, bytesRead)) {
    verifyCache?.deletePath?.(resolved);
    return { ok: false, code: 'invalid-magic-bytes', error: `File signature does not match declared ${canon.realExt} media format` };
  }
  const statId = captureStatIdentity(stat);
  if (verifyCache && parentLstat && !parentLstat.isSymbolicLink() && parentLstat.isDirectory()) {
    verifyCache.setPath?.(resolved, opts, { realPath, ext: canon.realExt, mediaType: canon.realSpec.mediaType, mimeType: canon.realSpec.mimeType, stat: statId, parentIno: parentLstat.ino, parentDev: parentLstat.dev });
  }
  return { ok: true, realPath, ext: canon.realExt, mediaType: canon.realSpec.mediaType, mimeType: canon.realSpec.mimeType, size: Number(stat.size), _preverifiedStat: statId };
}

export function findCompanionDepthAssets(mediaPath, opts = {}) {
  const empty = { fg: null, depth: null };
  if (typeof mediaPath !== 'string') return empty;
  const trimmed = mediaPath.trim();
  if (!trimmed || trimmed.length > 4096 || CONTROL_CHAR_RE.test(trimmed) || URL_SCHEME_RE.test(trimmed) || isUncOrDevicePath(trimmed)) {
    return empty;
  }
  let realMedia;
  try {
    const resolved = path.resolve(expandLeadingTilde(trimmed));
    if (isUncOrDevicePath(resolved) || isSensitiveSystemOrCredentialPath(resolved, opts)) return empty;
    const mst = fs.lstatSync(resolved);
    if (mst.isSymbolicLink() || !mst.isFile()) return empty;
    realMedia = realpathNativeCleanSync(resolved);
  } catch {
    return empty;
  }
  if (isUncOrDevicePath(realMedia) || hasWindowsShortNameSegment(realMedia) || isSensitiveSystemOrCredentialPath(realMedia, opts)) {
    return empty;
  }
  const mediaDir = path.dirname(realMedia);
  const ext = path.extname(realMedia);
  const stem = path.basename(realMedia, ext);
  if (!stem || stem === '.' || stem === '..' || stem.includes('/') || stem.includes('\\') || CONTROL_CHAR_RE.test(stem)) {
    return empty;
  }
  const limitBytes =
    Number.isFinite(Number(opts.maxCompanionBytes)) && Number(opts.maxCompanionBytes) > 0
      ? Math.min(Number(opts.maxCompanionBytes), MAX_COMPANION_DEPTH_BYTES)
      : MAX_COMPANION_DEPTH_BYTES;
  const expectedRootDir =
    typeof opts.expectedRootDir === 'string' && opts.expectedRootDir.trim()
      ? opts.expectedRootDir.trim()
      : mediaDir;

  const probeOne = (suffix) => {
    const fileName = `${stem}${suffix}`;
    const candPath = path.join(mediaDir, fileName);
    try {
      const lst = fs.lstatSync(candPath);
      if (lst.isSymbolicLink() || !lst.isFile() || lst.size <= 0 || lst.size > limitBytes) return null;
    } catch {
      return null;
    }
    const checked = validateWallpaperMediaPath(candPath, {
      ...opts,
      expectedRootDir,
      maxImageBytes: limitBytes,
    });
    if (!checked.ok || checked.ext !== '.png' || checked.mimeType !== 'image/png' || checked.size > limitBytes) {
      return null;
    }
    if (normalizeCmpPath(path.dirname(checked.realPath)) !== normalizeCmpPath(mediaDir)) return null;
    if (path.basename(checked.realPath).toLowerCase() !== fileName.toLowerCase()) return null;
    return { ...checked, expectedRootDir, maxBytes: limitBytes };
  };

  return {
    fg: probeOne('.fg.png'),
    depth: probeOne('.depth.png'),
  };
}

export function execFilePromise(file, args, options, execImpl = execFile, onSpawn = null) {
  return new Promise((resolve, reject) => {
    let child = null;
    let settled = false;
    const done = (err, stdout, stderr) => {
      if (settled) return;
      settled = true;
      if (typeof onSpawn === 'function') {
        try {
          onSpawn(null, child);
        } catch {}
      }
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
      } else {
        resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
      }
    };
    try {
      child = execImpl(file, args, options, done);
    } catch (err) {
      done(err, '', '');
      return;
    }
    if (!settled && child && typeof onSpawn === 'function') {
      try {
        onSpawn(child, null);
      } catch {}
    }
  });
}
