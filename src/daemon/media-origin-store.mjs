// 剪贴板粘贴原始媒体落盘存储与按天数（默认 7 天）自动过期清理（Tier 3）
// 严守符号链接隔离、路径边界校验、可控临时文件名白名单与原子写入规范。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { writeFileAtomicAsync } from './fs-atomic.mjs';

const require = createRequire(import.meta.url);
const fsSafe = require('../utils/fs-safe.cjs');

export const DEFAULT_MEDIA_ORIGIN_RETENTION_DAYS = 7;
export const MEDIA_ORIGIN_MAX_FILE_BYTES = 32 * 1024 * 1024;
export const MEDIA_ORIGIN_CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const MEDIA_ORIGIN_CLEANUP_DELAY_MS = 20_000;
export const MEDIA_ORIGIN_STAGING_TTL_MS = 5 * 60 * 1000;
export const MEDIA_ORIGIN_MAX_STAGED = 8;

const MANAGED_PASTE_FILE_RE = /^paste-\d{10,16}-[0-9a-f]{8}\.[a-z0-9]{1,8}$/i;
const DATE_DIR_RE = /^\d{4}-\d{2}-\d{2}$/;

const MIME_TO_EXT = Object.freeze({
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/svg+xml': 'svg',
  'image/tiff': 'tiff',
  'image/avif': 'avif',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/webm': 'weba',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
  'application/pdf': 'pdf',
});

export function resolveMediaOriginBaseDir(config = null, { homeDir = os.homedir() } = {}) {
  const raw = typeof config?.originalMediaDir === 'string' ? config.originalMediaDir.trim() : '';
  if (raw && !raw.includes('\0')) {
    return path.resolve(raw);
  }
  return path.join(homeDir, '.gemini', 'antigravity', 'pasted_media');
}

export function resolveMediaOriginRetentionDays(config = null) {
  const n = Number(config?.originalMediaRetentionDays);
  if (Number.isFinite(n) && n >= 1) {
    return Math.min(3650, Math.floor(n));
  }
  return DEFAULT_MEDIA_ORIGIN_RETENTION_DAYS;
}

export function resolveExtensionForMedia(mimeType = '', fileName = '') {
  const mime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (MIME_TO_EXT[mime]) return MIME_TO_EXT[mime];
  const extMatch = /\.([a-z0-9]{1,8})$/i.exec(String(fileName || '').trim());
  if (extMatch) return extMatch[1].toLowerCase();
  return 'bin';
}

function formatDateDir(ms) {
  const d = new Date(ms);
  const y = String(d.getFullYear());
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isSubPathStrict(baseReal, candidateReal) {
  const rel = path.relative(fsSafe.normalizeFsComparePath(baseReal), fsSafe.normalizeFsComparePath(candidateReal));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

async function assertNoSymlinkChainFromExistingRoot(targetDir) {
  const abs = path.resolve(targetDir);
  const parts = [];
  let cur = abs;
  while (cur) {
    try {
      const lst = await fs.promises.lstat(cur);
      if (lst.isSymbolicLink() || !lst.isDirectory()) {
        return { ok: false, reason: lst.isSymbolicLink() ? 'symlink-dir' : 'not-directory' };
      }
      break;
    } catch (err) {
      if (err?.code !== 'ENOENT') return { ok: false, reason: 'lstat-failed' };
      const parent = path.dirname(cur);
      if (parent === cur) break;
      parts.push(path.basename(cur));
      cur = parent;
    }
  }
  await fs.promises.mkdir(abs, { recursive: true });
  const lst = await fs.promises.lstat(abs);
  if (lst.isSymbolicLink() || !lst.isDirectory()) {
    return { ok: false, reason: 'symlink-root' };
  }
  const real = await fs.promises.realpath(abs);
  return { ok: true, absDir: abs, realDir: real };
}

export async function savePastedMediaBuffer({
  baseDir,
  buffer,
  mimeType = '',
  fileName = '',
  now = Date.now,
} = {}) {
  if (typeof baseDir !== 'string' || !baseDir.trim() || baseDir.includes('\0')) {
    return { ok: false, error: 'invalid_base_dir' };
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > MEDIA_ORIGIN_MAX_FILE_BYTES) {
    return { ok: false, error: 'invalid_media_size' };
  }
  const rootCheck = await assertNoSymlinkChainFromExistingRoot(baseDir);
  if (!rootCheck.ok) {
    return { ok: false, error: rootCheck.reason };
  }

  const ts = Math.max(0, Math.floor(typeof now === 'function' ? now() : Date.now()));
  const dateFolder = formatDateDir(ts);
  const dayDir = path.join(rootCheck.absDir, dateFolder);
  try {
    const dayStat = await fs.promises.lstat(dayDir);
    if (dayStat.isSymbolicLink() || !dayStat.isDirectory()) {
      return { ok: false, error: 'symlink_day_dir' };
    }
  } catch (err) {
    if (err?.code !== 'ENOENT') return { ok: false, error: 'day_dir_stat_failed' };
    await fs.promises.mkdir(dayDir, { recursive: true });
  }
  const dayReal = await fs.promises.realpath(dayDir);
  if (!isSubPathStrict(rootCheck.realDir, dayReal)) {
    return { ok: false, error: 'day_dir_escaped_root' };
  }

  const ext = resolveExtensionForMedia(mimeType, fileName);
  const rand = crypto.randomBytes(4).toString('hex');
  const destName = `paste-${ts}-${rand}.${ext}`;
  const destPath = path.join(dayDir, destName);
  await writeFileAtomicAsync(destPath, buffer);
  return {
    ok: true,
    path: destPath,
    bytes: buffer.length,
    createdAtMs: ts,
  };
}

export async function deleteManagedPastedMedia({ baseDir, filePath } = {}) {
  if (typeof baseDir !== 'string' || !baseDir.trim() || typeof filePath !== 'string' || !filePath.trim()) {
    return { ok: false, error: 'invalid_args' };
  }
  if (filePath.includes('\0') || baseDir.includes('\0')) {
    return { ok: false, error: 'nul_byte' };
  }
  const absBase = path.resolve(baseDir);
  const absTarget = path.resolve(filePath);
  const baseName = path.basename(absTarget);
  if (!MANAGED_PASTE_FILE_RE.test(baseName)) {
    return { ok: false, error: 'unmanaged_filename' };
  }

  let realBase;
  try {
    const baseLst = await fs.promises.lstat(absBase);
    if (baseLst.isSymbolicLink() || !baseLst.isDirectory()) return { ok: false, error: 'invalid_base_dir' };
    realBase = await fs.promises.realpath(absBase);
  } catch (err) {
    if (err?.code === 'ENOENT') return { ok: true, deleted: false };
    return { ok: false, error: 'base_stat_failed' };
  }

  let targetLst;
  try {
    targetLst = await fs.promises.lstat(absTarget);
  } catch (err) {
    if (err?.code === 'ENOENT') return { ok: true, deleted: false };
    return { ok: false, error: 'target_stat_failed' };
  }
  if (targetLst.isSymbolicLink() || !targetLst.isFile()) {
    return { ok: false, error: 'refuse_non_regular_target' };
  }

  const parentDir = path.dirname(absTarget);
  try {
    const parentLst = await fs.promises.lstat(parentDir);
    if (parentLst.isSymbolicLink() || !parentLst.isDirectory()) {
      return { ok: false, error: 'refuse_symlink_parent' };
    }
    const realTarget = await fs.promises.realpath(absTarget);
    if (!isSubPathStrict(realBase, realTarget)) {
      return { ok: false, error: 'path_outside_base' };
    }
  } catch {
    return { ok: false, error: 'realpath_check_failed' };
  }

  try {
    await fs.promises.unlink(absTarget);
  } catch (err) {
    if (err?.code === 'ENOENT') return { ok: true, deleted: false };
    return { ok: false, error: err?.code || 'unlink_failed' };
  }

  const parentBase = path.basename(parentDir);
  if (DATE_DIR_RE.test(parentBase)) {
    try {
      const rem = await fs.promises.readdir(parentDir);
      if (rem.length === 0) await fs.promises.rmdir(parentDir);
    } catch {}
  }
  return { ok: true, deleted: true };
}

export async function pruneExpiredPastedMediaAsync({
  baseDir,
  retentionDays = DEFAULT_MEDIA_ORIGIN_RETENTION_DAYS,
  now = () => Date.now(),
  shouldAbort = () => false,
} = {}) {
  if (typeof baseDir !== 'string' || !baseDir.trim() || baseDir.includes('\0')) {
    return { ok: false, deleted: 0, error: 'invalid_base_dir' };
  }
  const days = resolveMediaOriginRetentionDays({ originalMediaRetentionDays: retentionDays });
  const absBase = path.resolve(baseDir);
  let realBase;
  try {
    const lst = await fs.promises.lstat(absBase);
    if (lst.isSymbolicLink() || !lst.isDirectory()) {
      return { ok: false, deleted: 0, error: lst.isSymbolicLink() ? 'symlink_root' : 'not_directory' };
    }
    realBase = await fs.promises.realpath(absBase);
  } catch (err) {
    if (err?.code === 'ENOENT') return { ok: true, skipped: true, reason: 'not-found', deleted: 0 };
    return { ok: false, deleted: 0, error: err?.code || 'stat_failed' };
  }

  const cutoffMs = (typeof now === 'function' ? now() : Date.now()) - days * 86_400_000;
  let deleted = 0;

  const pruneDir = async (dirPath, isDateSubdir) => {
    let entries;
    try {
      entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (shouldAbort()) return;
      if (ent.isSymbolicLink()) continue;
      const childPath = path.join(dirPath, ent.name);
      if (ent.isDirectory()) {
        if (!isDateSubdir && DATE_DIR_RE.test(ent.name)) {
          try {
            const subReal = await fs.promises.realpath(childPath);
            if (!isSubPathStrict(realBase, subReal)) continue;
            await pruneDir(childPath, true);
            const after = await fs.promises.readdir(childPath).catch(() => null);
            if (Array.isArray(after) && after.length === 0) {
              await fs.promises.rmdir(childPath).catch(() => {});
            }
          } catch {}
        }
        continue;
      }
      if (!ent.isFile() || !MANAGED_PASTE_FILE_RE.test(ent.name)) continue;
      try {
        const lst = await fs.promises.lstat(childPath);
        if (lst.isSymbolicLink() || !lst.isFile()) continue;
        const realChild = await fs.promises.realpath(childPath);
        if (!isSubPathStrict(realBase, realChild)) continue;
        if (lst.mtimeMs < cutoffMs) {
          await fs.promises.unlink(childPath);
          deleted += 1;
        }
      } catch {}
    }
  };

  await pruneDir(absBase, false);
  return { ok: true, deleted, retentionDays: days };
}

export function createPastedStagingStore({
  maxTransfers = MEDIA_ORIGIN_MAX_STAGED,
  maxBytesPerTransfer = MEDIA_ORIGIN_MAX_FILE_BYTES,
  ttlMs = MEDIA_ORIGIN_STAGING_TTL_MS,
  now = () => Date.now(),
} = {}) {
  const entries = new Map();
  const sweep = () => {
    const cutoff = now() - ttlMs;
    for (const [k, v] of entries.entries()) {
      if (v.updatedAt < cutoff) entries.delete(k);
    }
  };
  return {
    begin({ uploadId, mimeType, fileName, expectedBytes }) {
      sweep();
      const id = typeof uploadId === 'string' && /^[A-Za-z0-9_-]{4,64}$/.test(uploadId) ? uploadId : '';
      const bytes = Number(expectedBytes);
      if (!id || !Number.isInteger(bytes) || bytes <= 0 || bytes > maxBytesPerTransfer) {
        return { ok: false, error: 'invalid_stage_begin' };
      }
      if (!entries.has(id) && entries.size >= maxTransfers) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
      entries.set(id, {
        mimeType: String(mimeType || ''),
        fileName: String(fileName || ''),
        expectedBytes: bytes,
        totalBytes: 0,
        nextSeq: 0,
        chunks: [],
        updatedAt: now(),
      });
      return { ok: true };
    },
    chunk({ uploadId, seq, buffer }) {
      sweep();
      const rec = entries.get(uploadId);
      if (!rec || !Buffer.isBuffer(buffer) || buffer.length === 0 || seq !== rec.nextSeq) {
        return { ok: false, error: 'invalid_stage_chunk' };
      }
      if (rec.totalBytes + buffer.length > rec.expectedBytes || rec.totalBytes + buffer.length > maxBytesPerTransfer) {
        entries.delete(uploadId);
        return { ok: false, error: 'stage_size_exceeded' };
      }
      rec.chunks.push(buffer);
      rec.totalBytes += buffer.length;
      rec.nextSeq += 1;
      rec.updatedAt = now();
      return { ok: true };
    },
    commit(uploadId) {
      const rec = entries.get(uploadId);
      entries.delete(uploadId);
      if (!rec || rec.totalBytes <= 0 || rec.totalBytes !== rec.expectedBytes) {
        return { ok: false, error: 'invalid_stage_commit' };
      }
      return {
        ok: true,
        mimeType: rec.mimeType,
        fileName: rec.fileName,
        buffer: Buffer.concat(rec.chunks, rec.totalBytes),
      };
    },
    abort(uploadId) {
      entries.delete(uploadId);
      return { ok: true };
    },
    get size() {
      return entries.size;
    },
  };
}

export function scheduleMediaOriginMaintenance({
  getConfig,
  isRunning = () => true,
  delayMs = MEDIA_ORIGIN_CLEANUP_DELAY_MS,
  intervalMs = MEDIA_ORIGIN_CLEANUP_INTERVAL_MS,
  log = null,
} = {}) {
  let cancelled = false;
  let timer = null;

  const scheduleNext = (waitMs) => {
    if (cancelled || !isRunning()) return;
    timer = setTimeout(() => {
      timer = null;
      void runPass();
    }, Math.max(500, Number(waitMs) || MEDIA_ORIGIN_CLEANUP_DELAY_MS));
    timer?.unref?.();
  };

  const runPass = async () => {
    if (cancelled || !isRunning()) return;
    try {
      const cfg = typeof getConfig === 'function' ? getConfig() : null;
      if (cfg?.originalMediaPaths === true) {
        const res = await pruneExpiredPastedMediaAsync({
          baseDir: resolveMediaOriginBaseDir(cfg),
          retentionDays: resolveMediaOriginRetentionDays(cfg),
          shouldAbort: () => cancelled || !isRunning(),
        });
        if (res?.ok && res.deleted > 0) {
          log?.(`[media-origin] Pruned ${res.deleted} expired pasted media file(s) (retention=${res.retentionDays}d)`);
        }
      }
    } catch {}
    scheduleNext(intervalMs);
  };

  scheduleNext(delayMs);

  return {
    cancel() {
      cancelled = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}
