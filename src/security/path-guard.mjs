// Obsidian Prism — Unified L1 Path Security Guard SSOT (0 external deps, pure Node built-ins)
// Centralizes extended Windows prefix stripping, UNC/NT-device blocking, 8.3 short-name checks,
// NTFS ADS non-drive colon checks, traversal (`..`) checks, realpath helpers, and `.gemini` trusted subpath rules.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ARCHIVE_TOPLEVEL_SCRIPT_EXTS = Object.freeze(new Set(['.mjs', '.js', '.cmd', '.sh', '.md']));
export const SCRATCH_DENIED_BASENAMES = Object.freeze(new Set(['settings.json', 'settings.local.json', 'config.toml']));
export const BLOCKED_GEMINI_PLUGIN_SEGMENTS = Object.freeze(
  new Set([
    'dlc',
    'wallpapers',
    'module-memory.json',
    'module-memory.json.tmp',
    'project-partitions.json',
    'project-partitions.json.tmp',
  ])
);

const WIN_RESERVED_DEVICE_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const SINGLE_SLASH_NT_PREFIX_RE = /^[\\/](?:[?.]+[\\/])+/;
const SINGLE_SLASH_GLOBALROOT_RE = /^[\\/]globalroot[\\/]/i;
const SINGLE_SLASH_DEVICE_RE =
  /^[\\/](?:global(?:root)?[\\/]+)*(?:unc|device[\\/]+(?:mup|lanmanredirector|webdavredirector|hgfs|vmhgfs|vboxsvr))(?:[\\/]|$)/i;

const LOOPBACK_UNC_HOSTS = new Set(['localhost', '127.0.0.1', 'wsl.localhost', 'wsl$']);
const LOOPBACK_FILE_URI_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', 'wsl.localhost', 'wsl$']);

/**
 * Strip Windows extended-length local drive prefix (`\\?\C:\...` -> `C:\...`).
 */
export function stripExtendedWinPrefix(rawPath) {
  const s = String(rawPath || '');
  if (/^\\\\\?\\[a-zA-Z]:\\/.test(s)) {
    return s.slice(4);
  }
  return s;
}

/**
 * Resolve realpath synchronously (preferring `fs.realpathSync.native`), stripping `\\?\` drive prefix.
 * Falls back to `path.resolve(targetPath)` when the target cannot be resolved.
 */
export function canonicalizeRealPathSync(targetPath) {
  const raw = String(targetPath || '');
  if (!raw) return raw;
  const fn = typeof fs.realpathSync.native === 'function' ? fs.realpathSync.native : fs.realpathSync;
  try {
    return stripExtendedWinPrefix(fn(raw));
  } catch {
    return path.resolve(raw);
  }
}

/**
 * Resolve realpath synchronously (throwing on error), stripping `\\?\` drive prefix.
 */
export function realpathNativeCleanSync(targetPath) {
  const fn = typeof fs.realpathSync.native === 'function' ? fs.realpathSync.native : fs.realpathSync;
  return stripExtendedWinPrefix(fn(targetPath));
}

/**
 * Resolve realpath asynchronously, stripping `\\?\` drive prefix.
 */
export async function realpathNativeCleanAsync(targetPath) {
  return stripExtendedWinPrefix(await fs.promises.realpath(targetPath));
}

/**
 * Check whether any path segment matches a Windows reserved DOS device name (CON, PRN, AUX, NUL, COM1-9, LPT1-9).
 */
export function hasWindowsReservedDeviceSegment(rawPath) {
  const s = String(rawPath || '');
  if (!s) return false;
  const parts = s.split(/[\\/]+/).filter(Boolean);
  for (let i = 0; i < parts.length; i += 1) {
    const base = parts[i].split('.')[0];
    if (WIN_RESERVED_DEVICE_RE.test(base)) return true;
  }
  return false;
}

function hasSingleSlashNtDevicePrefix(s) {
  return SINGLE_SLASH_NT_PREFIX_RE.test(s) || SINGLE_SLASH_GLOBALROOT_RE.test(s) || SINGLE_SLASH_DEVICE_RE.test(s);
}

function unwrapRawPathCandidate(rawInput) {
  let s = String(rawInput || '').trim();
  for (let i = 0; i < 4 && s; i += 1) {
    const prev = s;
    if (s.startsWith('@') && s.length > 1 && !s.startsWith('@/')) {
      s = s.slice(1).trim();
    }
    if (
      s.length >= 2 &&
      ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))
    ) {
      s = s.slice(1, -1).trim();
    }
    if (s === prev) break;
  }
  return s;
}

function evaluateUncOrDevicePath(
  rawInput,
  { allowLoopbackUnc = false, allowExtendedLocalDrive = false, blockReservedDeviceNames = true } = {}
) {
  if (typeof rawInput !== 'string' || !rawInput) return false;
  const s = unwrapRawPathCandidate(rawInput);
  if (!s) return false;

  let candidate = s;
  if (/^file:\/\//i.test(candidate)) {
    const afterScheme = candidate.slice(7);
    if (!afterScheme.startsWith('/')) {
      const host = afterScheme.split(/[/?#\\]/)[0].toLowerCase();
      if (host && !/^[a-z]:$/i.test(host)) {
        if (!LOOPBACK_FILE_URI_HOSTS.has(host)) return true;
        if (!allowLoopbackUnc) return true;
      }
    }
    try {
      candidate = decodeURIComponent(afterScheme);
    } catch {
      candidate = afterScheme;
    }
  }

  if (/^[\\/]{2}/.test(candidate)) {
    const rest = candidate.replace(/^[\\/]+/, '');
    if (/^[?.][\\/]/.test(rest)) {
      const inner = rest.slice(2).replace(/^[\\/]+/, '');
      if (/^[A-Za-z]:(?:[\\/]|$)/.test(inner)) {
        if (!allowExtendedLocalDrive) return true;
      } else {
        const uncMatch = inner.match(/^(?:global[\\/]+)*unc[\\/]+(.+)$/i);
        if (uncMatch) {
          if (!allowLoopbackUnc) return true;
          const uncHost = uncMatch[1].split(/[\\/]/)[0].toLowerCase();
          if (!LOOPBACK_UNC_HOSTS.has(uncHost)) return true;
        } else {
          // Block all other NT device paths (e.g. GLOBALROOT\Device\LanmanRedirector / WebDavRedirector / Mup)
          return true;
        }
      }
    } else {
      if (!allowLoopbackUnc) return true;
      const host = rest.split(/[\\/]/)[0].toLowerCase();
      if (!LOOPBACK_UNC_HOSTS.has(host)) return true;
    }
  }

  if (hasSingleSlashNtDevicePrefix(candidate)) return true;
  if (blockReservedDeviceNames && hasWindowsReservedDeviceSegment(candidate)) return true;
  return false;
}

/**
 * Block remote Windows UNC / SMB shares and NT object-manager/device prefixes (preventing NetNTLMv2 leaks).
 * Permits local drive paths and explicitly allowlisted loopback/WSL hosts (`localhost`, `127.0.0.1`, `wsl.localhost`, `wsl$`).
 */
export function isBlockedUncPath(rawInput) {
  return evaluateUncOrDevicePath(rawInput, {
    allowLoopbackUnc: true,
    allowExtendedLocalDrive: true,
    blockReservedDeviceNames: false,
  });
}

/**
 * Strict UNC / NT device / optional DOS reserved device-name blocker.
 * Default mode rejects ALL double/mixed leading slashes (`\\`, `//`, `\/`, `/\`),
 * wrapped `@`/quoted UNC & extended-drive paths, loopback/remote `file://host/...` URIs,
 * single-slash NT device prefixes (`/?/`, `\??\`, `/GLOBALROOT/`, `/Device/...`),
 * and Windows reserved device names (`CON`, `NUL`, `COM1`, etc.).
 */
export function isBlockedUncOrDevicePath(
  rawInput,
  { allowLoopbackUnc = false, allowExtendedLocalDrive = false, blockReservedDeviceNames = true } = {}
) {
  return evaluateUncOrDevicePath(rawInput, {
    allowLoopbackUnc,
    allowExtendedLocalDrive,
    blockReservedDeviceNames,
  });
}

/**
 * Check whether a single path segment looks like a Windows 8.3 short name,
 * with or without a 1-3 char extension (e.g. `PROGRA~1`, `ADMINI~1`, `SETTIN~1.JSO`, `CONFIG~1.TOM`).
 */
export function isWindowsShortNameSegment(seg) {
  const s = String(seg || '').replace(/[. ]+$/, '');
  const idx = s.lastIndexOf('~');
  if (idx < 1 || idx === s.length - 1) return false;
  let i = idx + 1;
  let digits = 0;
  while (i < s.length) {
    const code = s.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      digits += 1;
      i += 1;
    } else {
      break;
    }
  }
  if (digits < 1) return false;
  if (i === s.length) return true;
  if (s.charCodeAt(i) !== 46) return false;
  const ext = s.slice(i + 1);
  return ext.length >= 1 && ext.length <= 3 && !ext.includes('.') && !ext.includes('~');
}

/**
 * Check whether a candidate path contains any Windows 8.3 short-name segment.
 * On non-Windows hosts, still inspects explicit Windows drive paths (`C:\...` / `/C:/...`).
 */
export function hasWindowsShortNameSegment(candidatePath) {
  const s = String(candidatePath || '');
  if (process.platform !== 'win32' && !/^\/?[a-zA-Z]:[\\/]/.test(s)) {
    return false;
  }
  const segs = s.replace(/\\/g, '/').toLowerCase().split('/');
  for (let i = 0; i < segs.length; i += 1) {
    if (segs[i] && isWindowsShortNameSegment(segs[i])) {
      return true;
    }
  }
  return false;
}

export const isWindowsShortName = hasWindowsShortNameSegment;

/**
 * Check whether a path contains a Windows 8.3 short-name segment outside `os.tmpdir()`'s own system prefix.
 */
export function hasUserShortNameOutsideOsTmp(candidatePath) {
  const s = String(candidatePath || '');
  if (!hasWindowsShortNameSegment(s)) return false;
  if (process.platform === 'win32') {
    try {
      const tmp = path.resolve(os.tmpdir()).replace(/[\\/]+$/, '');
      const resolved = path.resolve(s);
      if (
        tmp &&
        hasWindowsShortNameSegment(tmp) &&
        (resolved.toLowerCase() === tmp.toLowerCase() ||
          resolved.toLowerCase().startsWith(tmp.toLowerCase() + path.sep))
      ) {
        return hasWindowsShortNameSegment(resolved.slice(tmp.length));
      }
    } catch {}
  }
  return true;
}

/**
 * Detect non-drive colon characters in path segments (NTFS Alternate Data Streams such as `file.txt::$DATA`).
 * Accepts either a pre-split segment array or a raw path string.
 */
export function hasNonDriveColonSegment(rawPathOrSegs) {
  const segs = Array.isArray(rawPathOrSegs)
    ? rawPathOrSegs
    : String(rawPathOrSegs || '')
        .replace(/\\/g, '/')
        .toLowerCase()
        .split('/')
        .filter(Boolean);
  return segs.some((seg, idx) => seg.includes(':') && !(idx === 0 && /^[a-z]:$/.test(seg)));
}

/**
 * Detect `..` parent traversal segments across both POSIX and Windows separators.
 * Fail-closed (`true`) for non-string inputs.
 */
export function hasDotDotSegment(rawPath) {
  if (typeof rawPath !== 'string') return true;
  return rawPath.split(/[\\/]+/).some((seg) => seg === '..');
}

/**
 * Normalize and split a path into lowercase segments while tracking trailing dot/space anomalies
 * (Windows trailing-dot/space normalization bypass) and NTFS ADS colons.
 */
export function splitCleanPathSegments(rawPath, { allowFileUriScheme = false } = {}) {
  const norm = String(rawPath || '')
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .toLowerCase();
  const rawSegs = norm.split('/').filter(Boolean);
  const segPairs = rawSegs.map((raw) => ({ raw, clean: raw.replace(/[. ]+$/, '') }));
  const hasEmptyCleanSeg = segPairs.some((pair) => !pair.clean);
  const hasNonDotEmptyCleanSeg = segPairs.some((pair) => !pair.clean && pair.raw !== '.');
  const colonInput =
    allowFileUriScheme && norm.startsWith('file:///') ? norm.slice(8).split('/').filter(Boolean) : rawSegs;
  const hasNonDriveColon = hasNonDriveColonSegment(colonInput);
  const segs = segPairs.map((pair) => pair.clean || pair.raw);
  const cleanNorm = (norm.startsWith('/') ? '/' : '') + segs.join('/');
  const rawBase = rawSegs.length ? rawSegs[rawSegs.length - 1] : '';
  const cleanBase = segPairs.length ? segPairs[segPairs.length - 1].clean : '';
  return {
    norm,
    cleanNorm,
    rawBase,
    cleanBase,
    hasEmptyCleanSeg,
    hasNonDotEmptyCleanSeg,
    hasNonDriveColon,
    rawSegs,
    segPairs,
    segs,
  };
}

/**
 * Verify every tail segment from `startIdx` is non-empty and free of trailing dots/spaces.
 */
export function hasCleanTailSegments(segs, segPairs, startIdx) {
  if (startIdx >= segs.length) return false;
  for (let k = startIdx; k < segs.length; k += 1) {
    if (!segPairs[k].clean || segPairs[k].raw !== segPairs[k].clean) return false;
  }
  return true;
}

/**
 * Verify every tail segment from `startIdx` is non-empty, free of trailing dots/spaces,
 * non-hidden (no leading `.`), and free of colons (`:`).
 */
export function hasCleanNonHiddenTail(segs, segPairs, startIdx) {
  if (startIdx >= segs.length) return false;
  for (let k = startIdx; k < segs.length; k += 1) {
    if (
      !segPairs[k].clean ||
      segPairs[k].raw !== segPairs[k].clean ||
      segs[k].startsWith('.') ||
      segPairs[k].raw.includes(':') ||
      isWindowsShortNameSegment(segs[k])
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Check whether a `.gemini/config/plugins/...` subpath targets blocked internal storage/backups.
 */
export function isBlockedGeminiPluginSubpath(segs, geminiIdx) {
  const relSegs = segs.slice(geminiIdx + 3).map((seg) => String(seg || '').replace(/[. ]+$/, ''));
  for (let i = 0; i < relSegs.length; i += 1) {
    const cur = relSegs[i];
    if (BLOCKED_GEMINI_PLUGIN_SEGMENTS.has(cur)) return true;
    if (cur === 'backups' && relSegs[i + 1] === 'snapshots') return true;
  }
  return false;
}

/**
 * Check whether a `.gemini/antigravity/...` workspace subpath is allowed for media/workspace reads
 * (`worktrees`, `workspace`, or clean non-hidden `scratch` excluding config files).
 */
export function isAllowedGeminiWorkspaceSubdir(segs, segPairs, geminiIdx) {
  const s1 = segs[geminiIdx + 1];
  const s2 = segs[geminiIdx + 2];
  if (s1 !== 'antigravity') return false;
  if (s2 === 'worktrees' || s2 === 'workspace') return true;
  if (s2 !== 'scratch' || geminiIdx + 3 >= segs.length) return false;
  return (
    hasCleanNonHiddenTail(segs, segPairs, geminiIdx + 3) && !SCRATCH_DENIED_BASENAMES.has(segs[segs.length - 1])
  );
}

/**
 * Unified `.gemini` allowlist predicate shared across Omni Viewer and Inline Diff.
 * Set `allowRootDoc: true` / `allowPlans: true` for agent doc contexts (Inline Diff).
 */
export function isAllowedGeminiSubpath(segs, geminiIdx, segPairs, { allowRootDoc = false, allowPlans = false } = {}) {
  const s1 = segs[geminiIdx + 1];
  if (!s1) return false;
  if (allowRootDoc && s1 === 'gemini.md' && segs.length === geminiIdx + 2) {
    return true;
  }
  if (allowPlans && s1 === 'plans') {
    return (
      hasCleanNonHiddenTail(segs, segPairs, geminiIdx + 2) && !SCRATCH_DENIED_BASENAMES.has(segs[segs.length - 1])
    );
  }
  if (geminiIdx + 3 >= segs.length) return false;
  const s2 = segs[geminiIdx + 2];
  if (s1 === 'config' && s2 === 'plugins') {
    return !isBlockedGeminiPluginSubpath(segs, geminiIdx);
  }
  if (s1 === 'config' && (s2 === 'skills' || s2 === 'rules')) return true;
  if (s1 === 'antigravity' && (s2 === 'worktrees' || s2 === 'workspace' || s2 === 'brain')) return true;
  if (s1 === 'antigravity' && s2 === 'scratch') {
    return (
      hasCleanNonHiddenTail(segs, segPairs, geminiIdx + 3) && !SCRATCH_DENIED_BASENAMES.has(segs[segs.length - 1])
    );
  }
  if (s1 === 'antigravity' && s2 === 'conversations_archive' && segs.length === geminiIdx + 4) {
    const leaf = String(segs[geminiIdx + 3] || '').replace(/[. ]+$/, '');
    const ext = path.posix.extname(leaf);
    if (ext && ARCHIVE_TOPLEVEL_SCRIPT_EXTS.has(ext)) return true;
  }
  return false;
}
