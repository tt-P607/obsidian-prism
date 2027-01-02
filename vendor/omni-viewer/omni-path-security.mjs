// Obsidian Prism — Omni Path Security, MIME/Kind Detection & Safe File Slice Helpers

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  stripExtendedWinPrefix,
  canonicalizeRealPathSync,
  realpathNativeCleanAsync,
  isBlockedUncPath,
  isWindowsShortNameSegment,
  hasWindowsShortNameSegment,
  hasUserShortNameOutsideOsTmp,
  hasNonDriveColonSegment,
  hasDotDotSegment,
  splitCleanPathSegments,
  isAllowedGeminiSubpath,
} from '../../src/security/path-guard.mjs';

export {
  stripExtendedWinPrefix,
  canonicalizeRealPathSync,
  realpathNativeCleanAsync,
  isBlockedUncPath,
  isWindowsShortNameSegment,
  hasWindowsShortNameSegment,
  hasUserShortNameOutsideOsTmp,
  hasNonDriveColonSegment,
};

export const MAX_TEXT_SLICE_BYTES = 2 * 1024 * 1024;
export const DEFAULT_HEAD_BYTES = 262144;

export const SUPPORTED_VIEWER_LANGS = Object.freeze(['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR', 'ru']);
export function normalizeViewerLang(raw) {
  const s = String(raw || '').trim();
  if (!s) return 'zh-CN';
  const lo = s.toLowerCase().replace(/_/g, '-');
  if (lo === 'yue' || lo.startsWith('yue-') || lo === 'zh-yue' || lo.includes('cantonese')) return 'zh-CN';
  if (lo === 'zh-hk' || lo === 'zh-mo' || lo === 'zh-tw' || lo.startsWith('zh-hant')) return 'zh-TW';
  if (lo === 'tr' || lo.startsWith('tr-') || lo === 'turkish' || lo === 'türkçe') return 'tr';
  if (lo === 'vi' || lo.startsWith('vi-') || lo === 'vietnamese' || lo === 'tiếng việt' || lo === 'tieng viet') return 'vi';
  if (lo === 'pt' || lo.startsWith('pt-') || lo === 'portuguese' || lo === 'português' || lo === 'portugues') return 'pt-BR';
  if (lo === 'ru' || lo.startsWith('ru-') || lo === 'russian' || lo === 'русский') return 'ru';
  return SUPPORTED_VIEWER_LANGS.includes(s) ? s : 'zh-CN';
}

export const MIME_BY_EXT = Object.freeze({
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.ogv': 'video/ogg',
  '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.pdf': 'application/pdf',
  '.csv': 'text/csv; charset=utf-8',
  '.tsv': 'text/tab-separated-values; charset=utf-8',
  '.jsonl': 'application/x-ndjson; charset=utf-8',
  '.ndjson': 'application/x-ndjson; charset=utf-8',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mmd': 'text/plain; charset=utf-8',
  '.mermaid': 'text/plain; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.xml': 'application/xml; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.mdx': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.jsonc': 'application/json; charset=utf-8',
});

export const KIND_BY_EXT = Object.freeze({
  '.mp4': 'video',
  '.m4v': 'video',
  '.mov': 'video',
  '.webm': 'video',
  '.mkv': 'video',
  '.ogv': 'video',
  '.avi': 'video',
  '.mp3': 'audio',
  '.wav': 'audio',
  '.ogg': 'audio',
  '.opus': 'audio',
  '.m4a': 'audio',
  '.aac': 'audio',
  '.flac': 'audio',
  '.svg': 'svg',
  '.png': 'image',
  '.jpg': 'image',
  '.jpeg': 'image',
  '.webp': 'image',
  '.gif': 'image',
  '.ico': 'image',
  '.avif': 'image',
  '.bmp': 'image',
  '.html': 'html',
  '.htm': 'html',
  '.pdf': 'pdf',
  '.csv': 'table',
  '.tsv': 'table',
  '.jsonl': 'table',
  '.ndjson': 'table',
  '.ttf': 'font',
  '.otf': 'font',
  '.woff': 'font',
  '.woff2': 'font',
  '.mmd': 'mermaid',
  '.mermaid': 'mermaid',
  '.md': 'markdown',
  '.mdx': 'markdown',
  '.json': 'data',
  '.jsonc': 'data',
  '.yaml': 'data',
  '.yml': 'data',
});

export const BLOCKED_EXTERNAL_EXEC_EXTS = new Set([
  '.bat', '.cmd', '.ps1', '.psm1', '.psd1', '.vbs', '.vbe', '.wsf', '.wsh', '.ws', '.sct',
  '.hta', '.scr', '.pif', '.com', '.msi', '.msp', '.reg', '.lnk', '.url', '.scf', '.exe',
  '.dll', '.cpl', '.msc', '.jar', '.jse', '.js', '.cjs', '.mjs', '.appref-ms', '.search-ms',
  '.library-ms', '.app', '.command', '.terminal', '.chm', '.iso', '.img', '.vhd', '.vhdx', '.inf',
]);

const SENSITIVE_PATH_RULES = JSON.parse(
  fs.readFileSync(new URL('../../sidecars/daemon/sensitive-path-rules.json', import.meta.url), 'utf8')
);

const EXTRA_SENSITIVE_BASENAMES = [
  '.envrc',
  '.pgpass',
  '.bash_history',
  'consolehost_history.txt',
  'hosts.yml',
  'logins.json',
  'key4.db',
];

const SENSITIVE_BASENAMES = new Set([
  ...(Array.isArray(SENSITIVE_PATH_RULES.basenames) ? SENSITIVE_PATH_RULES.basenames : []),
  ...EXTRA_SENSITIVE_BASENAMES,
]);

const SENSITIVE_EXTS = new Set([
  '.env', '.pem', '.key', '.pfx', '.p12', '.kdbx', '.jks', '.keystore', '.ppk', '.ovpn',
  ...(Array.isArray(SENSITIVE_PATH_RULES.extensions) ? SENSITIVE_PATH_RULES.extensions : []),
]);

const SENSITIVE_DIR_SEGMENTS = new Set(
  Array.isArray(SENSITIVE_PATH_RULES.directories)
    ? SENSITIVE_PATH_RULES.directories
    : ['.ssh', '.aws', '.gnupg', '.kube', '.gemini', '.azure', '.claude', '.codex']
);
const SENSITIVE_SSH_KEYS = new Set(
  Array.isArray(SENSITIVE_PATH_RULES.sshKeyNames)
    ? SENSITIVE_PATH_RULES.sshKeyNames
    : ['id_rsa', 'id_ed25519', 'id_ecdsa', 'id_dsa', 'id_ed25519_sk', 'id_ecdsa_sk']
);
const SENSITIVE_SYS_PREFIX_RE = new RegExp(SENSITIVE_PATH_RULES.sysPrefixPattern);
const SENSITIVE_SUBPATH_RE = new RegExp(SENSITIVE_PATH_RULES.subpathPattern);
const SENSITIVE_SYS_SUFFIXES = Array.isArray(SENSITIVE_PATH_RULES.sysSuffixes)
  ? SENSITIVE_PATH_RULES.sysSuffixes
  : [];

// Sensitive file path denylist (core path-guard primitives unified in src/security/path-guard.mjs)
export function isSensitiveFilePath(filePath) {
  if (!filePath || typeof filePath !== 'string') return false;
  let normalized = filePath.replace(/\\/g, '/');
  while (normalized.endsWith('/')) normalized = normalized.slice(0, -1);
  if (!normalized) return false;
  const lower = normalized.toLowerCase();
  const base = path.posix.basename(lower);
  if (!base) return false;
  // 防 Windows 末尾点/空格归一化绕过（例如 secrets.json. / .env ）
  const cleanBase = base.replace(/[. ]+$/, '');
  const basesToCheck = cleanBase && cleanBase !== base ? [base, cleanBase] : [base];
  for (const b of basesToCheck) {
    if (b.startsWith('.env')) return true;
    if (b.endsWith('_history')) return true;
    if (/^transcript.*\.jsonl$/.test(b)) return true;
    if (
      /^obsidian-prism-(?:thought|suggester|wallpaper|sidebar|storage-guard|usage-rollup).*\.json(?:\.tmp)?$/.test(b)
    ) {
      return true;
    }
    if (/^config\.backup(?:\.|$)/.test(b)) return true;
    if (SENSITIVE_BASENAMES.has(b)) return true;
    if (SENSITIVE_SSH_KEYS.has(b)) return true;
    if (/^id_(?:rsa|ed25519|ecdsa|dsa)(?:_sk)?(?:\.pem|\.key)?$/.test(b)) return true;
    const ext = path.posix.extname(b);
    if (ext && SENSITIVE_EXTS.has(ext)) return true;
  }
  const cleanLower = lower.replace(/[. ]+$/, '');
  if (
    SENSITIVE_SYS_PREFIX_RE.test(lower) ||
    SENSITIVE_SYS_PREFIX_RE.test(cleanLower) ||
    SENSITIVE_SUBPATH_RE.test(lower) ||
    SENSITIVE_SUBPATH_RE.test(cleanLower)
  ) {
    return true;
  }
  const {
    hasNonDotEmptyCleanSeg,
    hasNonDriveColon,
    segPairs,
    segs,
    cleanNorm: cleanRelPath,
  } = splitCleanPathSegments(normalized, { allowFileUriScheme: true });
  // 严禁静默丢弃纯点/纯空格段（如 ... / ....）与非盘符段冒号（NTFS ADS :stream），防绕过 .gemini 白名单与后缀检查
  if (hasNonDriveColon || hasNonDotEmptyCleanSeg) return true;
  if (
    cleanRelPath !== lower &&
    (SENSITIVE_SYS_PREFIX_RE.test(cleanRelPath) || SENSITIVE_SUBPATH_RE.test(cleanRelPath))
  ) {
    return true;
  }
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    if (seg === '.gemini') {
      if (segPairs[i].raw !== '.gemini' || i + 1 >= segPairs.length) return true;
      for (let k = i + 1; k < segPairs.length; k += 1) {
        if (!segPairs[k].clean || segPairs[k].raw !== segPairs[k].clean) return true;
      }
      if (!isAllowedGeminiSubpath(segs, i, segPairs)) {
        return true;
      }
      continue;
    }
    if (SENSITIVE_DIR_SEGMENTS.has(seg)) return true;
    if (seg === '.git') return true;
    if (seg === 'thought-translator' && basesToCheck.some((b) => b.endsWith('.json'))) return true;
  }
  for (const suffix of SENSITIVE_SYS_SUFFIXES) {
    if (
      lower === suffix ||
      lower.endsWith(suffix) ||
      cleanLower === suffix ||
      cleanLower.endsWith(suffix) ||
      cleanRelPath === suffix ||
      cleanRelPath.endsWith(suffix)
    ) {
      return true;
    }
  }
  return false;
}

export function detectPreviewKind(filePath, mime = '') {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  if (KIND_BY_EXT[ext]) return KIND_BY_EXT[ext];
  const lowMime = String(mime || '').toLowerCase();
  if (lowMime.startsWith('video/')) return 'video';
  if (lowMime.startsWith('audio/')) return 'audio';
  if (lowMime === 'image/svg+xml') return 'svg';
  if (lowMime.startsWith('image/')) return 'image';
  if (lowMime.startsWith('text/html')) return 'html';
  if (lowMime === 'application/pdf') return 'pdf';
  if (lowMime === 'text/markdown' || lowMime === 'text/x-markdown') return 'markdown';
  if (lowMime === 'application/json' || lowMime === 'text/yaml' || lowMime === 'application/yaml' || lowMime === 'application/x-yaml') return 'data';
  if (lowMime.startsWith('font/')) return 'font';
  return 'text';
}

export function lookupMimeType(filePath, isBinary = false) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  if (MIME_BY_EXT[ext]) return MIME_BY_EXT[ext];
  return isBinary ? 'application/octet-stream' : 'text/plain; charset=utf-8';
}

export const OMNI_CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
export const OMNI_OPEN_NOFOLLOW_RDONLY =
  fs.constants.O_RDONLY | (typeof fs.constants.O_NOFOLLOW === 'number' ? fs.constants.O_NOFOLLOW : 0);

// 解析本地路径、file:// URI 以及 #L10-L20 / :10:5 / (10,5) 行号定位
export function parseRawPathInput(rawInput, workspaceHint = '') {
  let raw = String(rawInput || '').trim();
  if (!raw || OMNI_CONTROL_CHAR_RE.test(raw) || /%00/i.test(raw)) {
    return { cleanPath: '', blockedUnc: false, lineStart: null, lineEnd: null, col: null };
  }
  if (isBlockedUncPath(raw)) {
    return { cleanPath: '', blockedUnc: true, lineStart: null, lineEnd: null, col: null };
  }
  if (raw.startsWith('@') && raw.length > 1 && !raw.startsWith('@/')) {
    raw = raw.slice(1).trim();
  }
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    raw = raw.slice(1, -1).trim();
  }

  let lineStart = null;
  let lineEnd = null;
  const hashMatch = /#L?(\d+)(?:-(?:L)?(\d+))?$/i.exec(raw);
  if (hashMatch) {
    lineStart = parseInt(hashMatch[1], 10);
    lineEnd = hashMatch[2] ? parseInt(hashMatch[2], 10) : lineStart;
    raw = raw.slice(0, hashMatch.index);
  }

  if (/^file:\/\//i.test(raw)) {
    const afterScheme = raw.slice(7);
    const rawPathPart = afterScheme.split(/[?#]/, 1)[0];
    if (hasDotDotSegment(rawPathPart)) {
      return { cleanPath: '', blockedUnc: false, lineStart, lineEnd, col: null };
    }
    let decodedPart;
    try {
      decodedPart = decodeURIComponent(rawPathPart);
    } catch {
      return { cleanPath: '', blockedUnc: false, lineStart, lineEnd, col: null };
    }
    if (!decodedPart || OMNI_CONTROL_CHAR_RE.test(decodedPart) || hasDotDotSegment(decodedPart)) {
      return { cleanPath: '', blockedUnc: false, lineStart, lineEnd, col: null };
    }
    if (isBlockedUncPath(decodedPart) || (decodedPart.startsWith('/') && isBlockedUncPath(decodedPart.slice(1)))) {
      return { cleanPath: '', blockedUnc: true, lineStart, lineEnd, col: null };
    }
    try {
      const u = new URL(raw);
      raw = fileURLToPath(u);
    } catch {
      raw = decodedPart;
      if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(raw)) {
        raw = raw.slice(1);
      }
    }
  } else {
    if (hasDotDotSegment(raw)) {
      return { cleanPath: '', blockedUnc: false, lineStart, lineEnd, col: null };
    }
    // Native paths arrive already decoded by the caller. Preserve literal percent
    // sequences in filenames while still rejecting ambiguous structural escapes.
    if (/%(?:2f|5c|0[0-9a-f]|1[0-9a-f]|7f)/i.test(raw) || hasDotDotSegment(raw.replace(/%2e/ig, '.'))) {
      return { cleanPath: '', blockedUnc: false, lineStart, lineEnd, col: null };
    }
  }

  if (!raw || OMNI_CONTROL_CHAR_RE.test(raw) || hasDotDotSegment(raw)) {
    return { cleanPath: '', blockedUnc: false, lineStart, lineEnd, col: null };
  }
  if (isBlockedUncPath(raw)) {
    return { cleanPath: '', blockedUnc: true, lineStart, lineEnd, col: null };
  }

  let col = null;
  if (lineStart === null) {
    const parenMatch = /\((\d+)(?:,\s*(\d+))?\)$/.exec(raw);
    if (parenMatch) {
      lineStart = parseInt(parenMatch[1], 10);
      lineEnd = lineStart;
      if (parenMatch[2]) col = parseInt(parenMatch[2], 10);
      raw = raw.slice(0, parenMatch.index);
    } else {
      const colonMatch = /^(.*?):(\d+)(?:(?:-(\d+))|(?::(\d+)))?$/.exec(raw);
      if (colonMatch && colonMatch[1] && !/^[A-Za-z]$/.test(colonMatch[1])) {
        raw = colonMatch[1];
        lineStart = parseInt(colonMatch[2], 10);
        lineEnd = colonMatch[3] ? parseInt(colonMatch[3], 10) : lineStart;
        if (colonMatch[4]) col = parseInt(colonMatch[4], 10);
      }
    }
  }

  raw = raw.trim();
  if (!raw || OMNI_CONTROL_CHAR_RE.test(raw) || hasDotDotSegment(raw)) {
    return { cleanPath: '', blockedUnc: false, lineStart, lineEnd, col };
  }
  if (isBlockedUncPath(raw)) {
    return { cleanPath: '', blockedUnc: true, lineStart, lineEnd, col };
  }

  let wsRoot = '';
  if (workspaceHint && typeof workspaceHint === 'string' && !isBlockedUncPath(workspaceHint)) {
    const parsedWs = /^file:\/\//i.test(workspaceHint.trim())
      ? parseRawPathInput(workspaceHint.trim(), '').cleanPath
      : workspaceHint.trim();
    if (parsedWs && !OMNI_CONTROL_CHAR_RE.test(parsedWs) && !hasDotDotSegment(parsedWs) && !isBlockedUncPath(parsedWs)) {
      wsRoot = path.resolve(parsedWs);
    }
  }

  let absPath;
  if (path.isAbsolute(raw) || (process.platform === 'win32' && /^[A-Za-z]:[\\/]/.test(raw))) {
    absPath = path.resolve(raw);
  } else if (wsRoot) {
    absPath = path.resolve(wsRoot, raw);
  } else {
    absPath = path.resolve(raw);
  }

  if (isBlockedUncPath(absPath)) {
    return { cleanPath: '', blockedUnc: true, lineStart, lineEnd, col };
  }

  let relPath = '';
  if (wsRoot) {
    const rel = path.relative(wsRoot, absPath);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
      relPath = rel.replace(/\\/g, '/');
    }
  }

  return { cleanPath: absPath, blockedUnc: false, wsRoot, relPath, lineStart, lineEnd, col };
}

export function constantTimeTokenMatch(expectedHex, providedStr) {
  if (typeof expectedHex !== 'string' || typeof providedStr !== 'string') return false;
  if (expectedHex.length === 0 || expectedHex.length !== providedStr.length) return false;
  const a = Buffer.from(expectedHex, 'utf8');
  const b = Buffer.from(providedStr, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// 回退切片尾部未闭合的 UTF-8 多字节序列（1~3 字节），避免跨分片拼接出现 \uFFFD 乱码
export function trimIncompleteUtf8Tail(buf) {
  const len = buf.length;
  if (len < 4) return len;
  let contCount = 0;
  let idx = len - 1;
  while (idx >= 0 && contCount < 3 && (buf[idx] & 0xc0) === 0x80) {
    contCount++;
    idx--;
  }
  if (idx < 0) return len;
  const lead = buf[idx];
  if (lead < 0x80) {
    // 若最后几个是孤立延续字节，保留原长；正常 ASCII 结尾无需截断
    return len;
  }
  let expectedTotal = 0;
  if (lead >= 0xc2 && lead <= 0xdf) expectedTotal = 2;
  else if (lead >= 0xe0 && lead <= 0xef) expectedTotal = 3;
  else if (lead >= 0xf0 && lead <= 0xf4) expectedTotal = 4;
  else return len;

  const actualBytes = 1 + contCount;
  if (actualBytes < expectedTotal && idx > 0) {
    return idx;
  }
  return len;
}

export function etagMatchesHeader(ifNoneMatch, etag) {
  if (!ifNoneMatch || !etag) return false;
  const raw = String(ifNoneMatch).trim();
  if (!raw) return false;
  if (raw === '*') return true;
  if (raw === etag) return true;
  const normTarget = etag.startsWith('W/') ? etag.slice(2) : etag;
  for (const part of raw.split(',')) {
    const tok = part.trim();
    if (!tok) continue;
    const normTok = tok.startsWith('W/') ? tok.slice(2) : tok;
    if (normTok === normTarget) return true;
  }
  return false;
}

function makeHttpError(statusCode, message, code = '') {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

export async function resolveSafeFileRealPath(absPath, { allowDir = false } = {}) {
  if (!absPath || isBlockedUncPath(absPath)) throw makeHttpError(403, 'Blocked unsafe or remote UNC path');
  if (hasUserShortNameOutsideOsTmp(absPath) || hasNonDriveColonSegment(absPath) || isSensitiveFilePath(absPath)) throw makeHttpError(403, 'Access to sensitive file blocked');
  let leafLstat;
  try {
    leafLstat = await fs.promises.lstat(absPath);
  } catch (e) {
    throw makeHttpError(404, 'Target file not found', e?.code || 'ENOENT');
  }
  if (leafLstat.isSymbolicLink()) throw makeHttpError(403, 'Access to symbolic link blocked');
  let realTarget;
  try {
    realTarget = await realpathNativeCleanAsync(absPath);
  } catch (e) {
    throw makeHttpError(404, 'Target file not found', e?.code || 'ENOENT');
  }
  if (isBlockedUncPath(realTarget) || hasWindowsShortNameSegment(realTarget) || hasNonDriveColonSegment(realTarget) || isSensitiveFilePath(realTarget)) {
    throw makeHttpError(403, 'Access to sensitive target blocked');
  }
  const st = await fs.promises.lstat(realTarget);
  if (st.isSymbolicLink()) throw makeHttpError(403, 'Access to symbolic link blocked');
  if (!st.isFile() && !(allowDir && st.isDirectory())) throw makeHttpError(400, 'Target is not a regular file');
  return { realTarget, stat: st };
}

export async function readSafeFileSlice(absPath, offset = 0, maxBytes = DEFAULT_HEAD_BYTES) {
  const { realTarget, stat: st } = await resolveSafeFileRealPath(absPath, { allowDir: false });
  const rawOff = Math.floor(Number(offset) || 0);
  const safeOffset = rawOff > 0 ? (rawOff < st.size ? rawOff : st.size) : 0;
  const rawMax = Math.floor(Number(maxBytes) || DEFAULT_HEAD_BYTES);
  const clampedMax = rawMax > 0 && rawMax <= MAX_TEXT_SLICE_BYTES ? rawMax : DEFAULT_HEAD_BYTES;
  const avail = st.size > safeOffset ? st.size - safeOffset : 0;
  const toRead = avail < clampedMax ? avail : clampedMax;
  if (!(toRead >= 0 && toRead <= MAX_TEXT_SLICE_BYTES)) {
    throw new RangeError('Slice size out of bounds');
  }

  const buf = Buffer.alloc(toRead);
  let fh = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      fh = await fs.promises.open(realTarget, OMNI_OPEN_NOFOLLOW_RDONLY);
      break;
    } catch (e) {
      if (attempt < 2 && (e?.code === 'EBUSY' || e?.code === 'EPERM')) {
        await new Promise((r) => setTimeout(r, 15));
        continue;
      }
      throw e;
    }
  }
  let bytesRead = 0;
  try {
    const fdStat = await fh.stat();
    if (!fdStat.isFile() || (st.ino && fdStat.ino && (fdStat.ino !== st.ino || fdStat.dev !== st.dev))) {
      const err = new Error('Target changed during read');
      err.statusCode = 403;
      throw err;
    }
    if (toRead > 0) {
      const res = await fh.read(buf, 0, toRead, safeOffset);
      bytesRead = res.bytesRead;
    }
  } finally {
    await fh.close();
  }

  let sliceBuf = buf.subarray(0, bytesRead);
  let hasNullByte = false;
  const probeLen = Math.min(sliceBuf.length, 4096);
  for (let i = 0; i < probeLen; i++) {
    if (sliceBuf[i] === 0) {
      hasNullByte = true;
      break;
    }
  }

  const rawTruncated = safeOffset + bytesRead < st.size;
  if (!hasNullByte && rawTruncated) {
    const cleanLen = trimIncompleteUtf8Tail(sliceBuf);
    if (cleanLen > 0 && cleanLen < sliceBuf.length) {
      sliceBuf = sliceBuf.subarray(0, cleanLen);
      bytesRead = cleanLen;
    }
  }

  const nextOffset = safeOffset + bytesRead;
  const truncated = nextOffset < st.size;
  return {
    realTarget,
    stat: st,
    buffer: sliceBuf,
    hasNullByte,
    offset: safeOffset,
    bytesRead,
    truncated,
    nextOffset: truncated ? nextOffset : null,
  };
}

export function parseHttpByteRange(rangeHeader, totalSize) {
  if (!rangeHeader || typeof rangeHeader !== 'string' || !rangeHeader.startsWith('bytes=')) {
    return null;
  }
  if (totalSize <= 0) return { unsatisfiable: true };
  const spec = rangeHeader.slice('bytes='.length).split(',')[0].trim();
  const m = /^(\d*)-(\d*)$/.exec(spec);
  if (!m || (m[1] === '' && m[2] === '')) return { unsatisfiable: true };

  let start;
  let end;
  if (m[1] === '') {
    const suffixLen = parseInt(m[2], 10);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return { unsatisfiable: true };
    start = Math.max(0, totalSize - suffixLen);
    end = totalSize - 1;
  } else {
    start = parseInt(m[1], 10);
    end = m[2] !== '' ? parseInt(m[2], 10) : totalSize - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalSize || end < start) {
      return { unsatisfiable: true };
    }
    end = Math.min(end, totalSize - 1);
  }
  return { start, end, length: end - start + 1 };
}

export function buildFallbackViewerHtml(ctx) {
  const esc = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  return `<!doctype html><html lang="${esc(ctx.lang || 'zh-CN')}" data-theme="${esc(ctx.theme || 'dark')}" data-ag-cs-corners="${esc(ctx.corners || 'balanced')}"><head><meta charset="utf-8"><title>${esc(ctx.name || 'Omni Workbench')}</title></head><body><main data-kind="${esc(ctx.kind)}" data-stream="${esc(ctx.streamUrl || '')}">${esc(ctx.name || ctx.kind)}</main></body></html>`;
}
