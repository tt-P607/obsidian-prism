// Obsidian Prism 扩展底座路径沙箱与符号链接防逃逸校验模块

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveTrustedWindowsGeminiRootJunction as resWinJunc } from '../../../src/utils/fs-safe.cjs';
import {
  ADDONS_DIR_ENV_VAR,
  REDLINE_DIR_SET,
  RESERVED_ADDON_FILE_NAMES,
  WINDOWS_INVALID_SEG_CHARS_RE,
  WINDOWS_RESERVED_DEVICE_RE,
} from './constants.mjs';

export function normalizeCmpPath(p) {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function normalizeMacosPrefix(rawPath) {
  const resolved = path.resolve(rawPath);
  if (process.platform === 'darwin') {
    if (resolved === '/tmp') return '/private/tmp';
    if (resolved.startsWith('/tmp/')) return `/private${resolved}`;
    if (resolved === '/var') return '/private/var';
    if (resolved.startsWith('/var/')) return `/private${resolved}`;
  }
  return resolved;
}

export function isWithinDir(candidatePath, rootDir, allowEqual = false) {
  if (!candidatePath || !rootDir) return false;
  const c = normalizeCmpPath(normalizeMacosPrefix(candidatePath));
  const r = normalizeCmpPath(normalizeMacosPrefix(rootDir));
  if (c === r) return allowEqual;
  const prefix = r.endsWith(path.sep) ? r : r + path.sep;
  return c.startsWith(prefix);
}

export function hasRedlineSegment(targetPath) {
  if (typeof targetPath !== 'string' || !targetPath.trim()) return true;
  if (targetPath.includes('\0')) return true;
  const parts = path
    .resolve(targetPath)
    .split(/[\\/]+/)
    .filter(Boolean);
  return parts.some((seg) => REDLINE_DIR_SET.has(seg.toLowerCase()));
}

function expandAllowedRoots({ homeDir = os.homedir(), tmpDir = os.tmpdir(), extraAllowedRoots = [] } = {}) {
  const rawRoots = [];
  if (typeof homeDir === 'string' && homeDir.trim()) {
    const g = path.join(path.resolve(homeDir), '.gemini');
    rawRoots.push(
      g,
      ...['config', 'antigravity', 'antigravity-cli']
        .map((s) => resWinJunc(path.join(g, s), { homeDir }))
        .filter(Boolean)
    );
  }
  if (typeof tmpDir === 'string' && tmpDir.trim()) {
    rawRoots.push(path.resolve(tmpDir));
  }
  if (process.platform === 'darwin') {
    rawRoots.push('/tmp', '/private/tmp');
  }
  if (Array.isArray(extraAllowedRoots)) {
    for (const r of extraAllowedRoots) {
      if (typeof r === 'string' && r.trim()) rawRoots.push(path.resolve(r));
    }
  }
  const expanded = [];
  const seen = new Set();
  const pushUnique = (dir) => {
    const norm = normalizeMacosPrefix(dir);
    const key = normalizeCmpPath(norm);
    if (!seen.has(key)) {
      seen.add(key);
      expanded.push(norm);
    }
  };
  for (const r of rawRoots) {
    pushUnique(r);
    try {
      const real = fs.realpathSync(r);
      pushUnique(real);
    } catch {}
  }
  return expanded;
}

function isProtectedRootSelf(resolvedPath, homeDir = os.homedir()) {
  const parsed = path.parse(resolvedPath);
  if (normalizeCmpPath(resolvedPath) === normalizeCmpPath(parsed.root)) return true;
  const home = path.resolve(homeDir);
  const protectedSelf = [
    home,
    path.join(home, '.gemini'),
    path.join(home, '.gemini', 'config'),
    path.join(home, '.gemini', 'antigravity'),
    os.tmpdir(),
  ];
  const cmp = normalizeCmpPath(normalizeMacosPrefix(resolvedPath));
  return protectedSelf.some((p) => normalizeCmpPath(normalizeMacosPrefix(p)) === cmp);
}

/**
 * 检查 targetPath 到 stopRoot 路径链上是否存在任何符号链接或 NTFS Junction。
 * 返回 true 表示存在符号链接/联接点或未能安全到达 stopRoot（Fail-Closed）。
 */
export function hasSymlinkInChain(targetPath, stopRoot, lstatSyncFn = fs.lstatSync) {
  if (!targetPath || !stopRoot) return true;
  let cur = normalizeMacosPrefix(targetPath);
  const stopNorm = normalizeMacosPrefix(stopRoot);
  const stopCmp = normalizeCmpPath(stopNorm);
  let reachedStop = false;

  for (let depth = 0; depth < 64; depth++) {
    try {
      const st = lstatSyncFn(cur);
      if (st && typeof st.isSymbolicLink === 'function' && st.isSymbolicLink()) {
        return true;
      }
    } catch (err) {
      if (!err || err.code !== 'ENOENT') {
        return true;
      }
    }
    if (normalizeCmpPath(cur) === stopCmp) {
      reachedStop = true;
      break;
    }
    const parent = path.dirname(cur);
    if (!parent || parent === cur) break;
    cur = parent;
  }
  return !reachedStop;
}

export function getDefaultAddonsDir(homeDir = os.homedir()) {
  const agy = path.join(path.resolve(homeDir), '.gemini', 'antigravity');
  return path.join(resWinJunc(agy, { homeDir }) || agy, 'sidecar_data', 'obsidian-prism', 'addons');
}

/**
 * 校验候选 addonsDir 是否合法：
 * - 必须严格位于 ~/.gemini 或 os.tmpdir() 之下（不得等于根目录或受保护父目录）
 * - 严禁命中红线目录段
 * - requireOwnedSegment=true（用于环境变量覆盖）时，路径段必须包含 addons 或 obsidian-prism
 * - 父链与目标本身不得包含符号链接/联接点
 */
export function validateAddonsDir(
  candidatePath,
  {
    homeDir = os.homedir(),
    tmpDir = os.tmpdir(),
    extraAllowedRoots = [],
    requireOwnedSegment = false,
    lstatSyncFn = fs.lstatSync,
  } = {}
) {
  if (typeof candidatePath !== 'string') {
    return { ok: false, error: 'invalid_addons_dir' };
  }
  const trimmed = candidatePath.trim();
  if (!trimmed || trimmed.includes('\0')) {
    return { ok: false, error: 'invalid_addons_dir' };
  }
  const resolved = normalizeMacosPrefix(trimmed);
  if (hasRedlineSegment(resolved)) {
    return { ok: false, error: 'redline_addons_dir' };
  }
  if (isProtectedRootSelf(resolved, homeDir)) {
    return { ok: false, error: 'protected_addons_dir' };
  }

  const allowedRoots = expandAllowedRoots({ homeDir, tmpDir, extraAllowedRoots });
  const matchedRoot = allowedRoots.find((root) => isWithinDir(resolved, root, false));
  if (!matchedRoot) {
    return { ok: false, error: 'untrusted_addons_dir' };
  }

  if (requireOwnedSegment) {
    const segs = resolved
      .split(/[\\/]+/)
      .filter(Boolean)
      .map((s) => s.toLowerCase());
    if (!segs.includes('addons') && !segs.includes('obsidian-prism')) {
      return { ok: false, error: 'unowned_addons_dir' };
    }
  }

  if (hasSymlinkInChain(resolved, matchedRoot, lstatSyncFn)) {
    return { ok: false, error: 'refused_symlink_addons_dir' };
  }

  return { ok: true, dir: resolved, stopRoot: matchedRoot };
}

/**
 * 解析安全的 addons 目录；非法覆盖路径返回 null。
 */
export function resolveSafeAddonsDir({
  addonsDir = null,
  env = process.env,
  homeDir = os.homedir(),
  tmpDir = os.tmpdir(),
  extraAllowedRoots = [],
  lstatSyncFn = fs.lstatSync,
} = {}) {
  if (addonsDir !== null && addonsDir !== undefined) {
    const res = validateAddonsDir(addonsDir, {
      homeDir,
      tmpDir,
      extraAllowedRoots,
      requireOwnedSegment: false,
      lstatSyncFn,
    });
    return res.ok ? res.dir : null;
  }
  const rawEnv = typeof env?.[ADDONS_DIR_ENV_VAR] === 'string' ? env[ADDONS_DIR_ENV_VAR].trim() : '';
  if (rawEnv) {
    const res = validateAddonsDir(rawEnv, {
      homeDir,
      tmpDir,
      extraAllowedRoots,
      requireOwnedSegment: true,
      lstatSyncFn,
    });
    return res.ok ? res.dir : null;
  }
  const def = getDefaultAddonsDir(homeDir);
  const res = validateAddonsDir(def, {
    homeDir,
    tmpDir,
    extraAllowedRoots,
    requireOwnedSegment: false,
    lstatSyncFn,
  });
  return res.ok ? res.dir : null;
}

/**
 * 校验扩展内部文件相对路径：
 * 100% 拒绝 ..、绝对路径、\0、\、盘符、NTFS ADS、Windows 非法字符与保留文件名。
 */
export function validateSafeRelativePath(relPath) {
  if (typeof relPath !== 'string') return { ok: false, error: 'invalid_relative_path' };
  const raw = relPath;
  if (!raw || raw.length > 256) return { ok: false, error: 'invalid_relative_path' };
  if (raw !== raw.trim()) return { ok: false, error: 'invalid_relative_path' };
  if (/[\x00-\x1f\x7f]/.test(raw)) return { ok: false, error: 'invalid_relative_path' };
  if (raw.includes('\\')) return { ok: false, error: 'backslash_not_allowed' };
  if (/^[a-zA-Z]:/.test(raw) || raw.includes(':')) return { ok: false, error: 'drive_or_colon_not_allowed' };
  if (raw.startsWith('/') || raw.endsWith('/')) return { ok: false, error: 'absolute_or_trailing_slash' };
  if (path.isAbsolute(raw) || path.posix.isAbsolute(raw) || path.win32.isAbsolute(raw)) {
    return { ok: false, error: 'absolute_path_not_allowed' };
  }

  const segments = raw.split('/');
  if (segments.length === 0 || segments.length > 16) return { ok: false, error: 'invalid_relative_path' };
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      return { ok: false, error: 'path_traversal_detected' };
    }
    if (WINDOWS_INVALID_SEG_CHARS_RE.test(seg)) {
      return { ok: false, error: 'invalid_path_characters' };
    }
    if (seg.endsWith('.') || seg.endsWith(' ')) {
      return { ok: false, error: 'invalid_trailing_dot_or_space' };
    }
    if (WINDOWS_RESERVED_DEVICE_RE.test(seg)) {
      return { ok: false, error: 'reserved_device_filename' };
    }
    const lower = seg.toLowerCase();
    if (REDLINE_DIR_SET.has(lower) || lower === '.git') {
      return { ok: false, error: 'forbidden_path_segment' };
    }
  }

  const lowerNorm = segments.join('/').toLowerCase();
  if (RESERVED_ADDON_FILE_NAMES.has(lowerNorm)) {
    return { ok: false, error: 'reserved_manifest_filename' };
  }

  return { ok: true, normalized: segments.join('/'), segments };
}
