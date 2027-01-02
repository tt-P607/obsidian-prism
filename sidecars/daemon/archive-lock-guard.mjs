// 归档锁（.archive-task-active.json / .archive.lock）TTL 过期判定与 Windows PID 复用死锁清理守卫
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import _fa from '../../src/utils/fs-atomic.cjs';
import { isPidAlive, probeWindowsProcessImageNameSync, queryWindowsProcessImageNameSync } from '../../src/daemon/pid-lock.mjs';
import { acquireProcessFileLock } from '../../src/utils/process-file-lock.cjs';

const { assertPathChainNoSymlinks, ensureSafeDir, atomicWriteJsonSync } = _fa;
const ACTIVE_ARCHIVE_TASK_FILENAME = '.archive-task-active.json';

export function getDefaultAntigravityDir(homeDir = os.homedir()) {
  return path.join(homeDir, '.gemini', 'antigravity');
}

export function getDefaultConversationsDir(homeDir = os.homedir()) {
  return path.join(getDefaultAntigravityDir(homeDir), 'conversations');
}

export function getDefaultArchiveDir(homeDir = os.homedir()) {
  return path.join(getDefaultAntigravityDir(homeDir), 'conversations_archive');
}

export const ARCHIVE_LOCK_TTL_MS = 20 * 60 * 1000;
export const ARCHIVE_HANDOFF_TTL_MS = 30 * 1000;
export const WIN_ARCHIVE_OWNER_PROCESS_RE = /^(?:node|nodejs|antigravity|agy)(?:\.exe)?$/i;
const POSIX_ARCHIVE_OWNER_PROCESS_RE = /(?:^|\/)(?:node|nodejs|antigravity|antigravity-app|agy|electron)(?:\s|$)/i;

/**
 * 校验归档锁持有者 PID 是否存活且确为合法的归档宿主/Node 进程，防止 Windows PID 复用导致永久死锁。
 */
export function isArchiveOwnerProcessAlive(pid, opts = {}) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  const aliveFn = typeof opts.isPidAliveFn === 'function' ? opts.isPidAliveFn : isPidAlive;
  if (!aliveFn(n)) return false;
  const targetPlatform = opts.platform || process.platform;
  if (targetPlatform === 'win32') {
    if (typeof opts.queryImageNameFn === 'function') {
      try {
        const imgName = opts.queryImageNameFn(n);
        return Boolean(imgName && WIN_ARCHIVE_OWNER_PROCESS_RE.test(String(imgName).trim()));
      } catch {
        return true;
      }
    }
    const probe = probeWindowsProcessImageNameSync(n, opts.execFn || execFileSync);
    if (probe.status === 'unknown') return true;
    if (probe.status === 'exited') return false;
    return WIN_ARCHIVE_OWNER_PROCESS_RE.test(String(probe.imageName || '').trim());
  }
  if (typeof opts.queryPosixCommandFn === 'function') {
    const cmd = String(opts.queryPosixCommandFn(n) || '').trim();
    return Boolean(cmd && POSIX_ARCHIVE_OWNER_PROCESS_RE.test(cmd));
  }
  return true;
}

/**
 * 检查锁文件是否有效；若已损坏、超过 TTL 或进程已退出/被无关进程复用 PID，则自动清理死锁文件。
 */
export function tryCleanupStaleLockFile(filePath, opts = {}, isHandoffCapable = false, assertSafeChainFn = null) {
  let st = null;
  try {
    st = typeof assertSafeChainFn === 'function' ? assertSafeChainFn(filePath, 'archive lock file') : fs.lstatSync(filePath);
    if (st && st.isSymbolicLink && st.isSymbolicLink()) {
      return { active: true, reason: 'unsafe_symlink', cleaned: false, payload: null };
    }
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { active: false, reason: 'missing', cleaned: false, payload: null };
    }
    return { active: true, reason: 'unsafe_symlink', cleaned: false, payload: null };
  }
  if (!st || !st.isFile()) return { active: false, reason: 'missing', cleaned: false, payload: null };

  const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  const ttlMs = Number.isFinite(opts.ttlMs) && opts.ttlMs > 0 ? opts.ttlMs : ARCHIVE_LOCK_TTL_MS;
  const handoffTtlMs =
    Number.isFinite(opts.handoffTtlMs) && opts.handoffTtlMs > 0 ? opts.handoffTtlMs : ARCHIVE_HANDOFF_TTL_MS;

  let parsed = null;
  try {
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    try { fs.unlinkSync(filePath); } catch {}
    return { active: false, reason: 'invalid_json', cleaned: true, payload: null };
  }

  const parsedStartedMs = parsed.startedAt ? Date.parse(parsed.startedAt) : NaN;
  const startedMs = Number.isFinite(parsedStartedMs) ? parsedStartedMs : st.mtimeMs;
  const ageMs = nowMs - startedMs;
  if (ageMs < -60_000 || ageMs >= ttlMs) {
    try { fs.unlinkSync(filePath); } catch {}
    return { active: false, reason: 'ttl_expired', cleaned: true, payload: parsed };
  }

  const pid = Number(parsed.pid);
  const act = typeof parsed.action === 'string' ? parsed.action : '';
  const isConservativeHandoff =
    isHandoffCapable &&
    ageMs < handoffTtlMs &&
    (parsed.handoff === true || act === 'restore-and-restart' || act === 'restore');
  if (isConservativeHandoff && (!(Number.isInteger(pid) && pid > 0) || !isArchiveOwnerProcessAlive(pid, opts))) {
    return { active: true, reason: 'handoff_fresh', cleaned: false, payload: parsed };
  }
  if (Number.isInteger(pid) && pid > 0) {
    if (!isArchiveOwnerProcessAlive(pid, opts)) {
      try { fs.unlinkSync(filePath); } catch {}
      return { active: false, reason: 'pid_dead_or_reused', cleaned: true, payload: parsed };
    }
    return { active: true, reason: 'pid_alive', cleaned: false, payload: parsed };
  }

  try { fs.unlinkSync(filePath); } catch {}
  return { active: false, reason: 'handoff_expired', cleaned: true, payload: parsed };
}

/**
 * 检查 `.archive-task-active.json` 是否处于真实有效归档中（过期或 PID 复用自动清理）。
 */
export function inspectActiveArchiveTaskFile(archiveDir, opts = {}, assertSafeChainFn = null) {
  const filePath = path.join(path.resolve(archiveDir), ACTIVE_ARCHIVE_TASK_FILENAME);
  return tryCleanupStaleLockFile(filePath, opts, true, assertSafeChainFn);
}

export function inspectActiveArchiveTask(archiveDir = getDefaultArchiveDir(), opts = {}) {
  return inspectActiveArchiveTaskFile(archiveDir, opts, assertPathChainNoSymlinks);
}

export function readSafeJsonObjectSync(archiveDir, fileName, label, maxBytes) {
  try {
    const filePath = path.join(path.resolve(archiveDir), fileName);
    const st = assertPathChainNoSymlinks(filePath, label);
    if (!st || !st.isFile() || st.size > maxBytes) return null;
    const p = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return p && typeof p === 'object' && !Array.isArray(p) ? p : null;
  } catch {
    return null;
  }
}

export function clearTaskFileIfMatches(archiveDir, fileName, label, shouldAbortFn) {
  try {
    const filePath = path.join(path.resolve(archiveDir), fileName);
    const st = assertPathChainNoSymlinks(filePath, label);
    if (!st || !st.isFile()) return false;
    if (shouldAbortFn) {
      try { if (shouldAbortFn(JSON.parse(fs.readFileSync(filePath, 'utf8')))) return false; } catch {}
    }
    fs.unlinkSync(filePath);
    return true;
  } catch {
    return false;
  }
}

export function writeActiveArchiveTask(archiveDir = getDefaultArchiveDir(), info = {}) {
  try {
    const safeArchive = ensureSafeDir(archiveDir);
    const filePath = path.join(safeArchive, ACTIVE_ARCHIVE_TASK_FILENAME);
    const pidNum = Number(info.pid);
    const payload = {
      schema: 1,
      action: String(info.action || 'archive-and-restart'),
      pid: Number.isInteger(pidNum) && pidNum > 0 ? pidNum : 0,
      ...(info.handoff ? { handoff: true } : {}),
      ...(info.claimed ? { claimed: true } : {}),
      ...(info.id ? { id: String(info.id) } : {}),
      startedAt: new Date().toISOString(),
    };
    atomicWriteJsonSync(filePath, payload);
    return payload;
  } catch {
    return null;
  }
}

export function clearActiveArchiveTask(archiveDir = getDefaultArchiveDir(), expectedPid = 0) {
  return clearTaskFileIfMatches(
    archiveDir,
    ACTIVE_ARCHIVE_TASK_FILENAME,
    'active archive task',
    Number.isInteger(expectedPid) && expectedPid > 0
      ? (cur) => cur && Number.isInteger(cur.pid) && cur.pid > 0 && cur.pid !== expectedPid
      : null
  );
}

/**
 * 排他获取 `.archive.lock` 并执行回调；若旧锁已过期或持有者 PID 已退出/被无关进程复用则自动清理后重取。
 */
export function withArchiveLockGuard(archiveDir, fn, opts = {}, deps = {}) {
  const { ensureSafeDirFn, assertSafeChainFn, formatLockedError } = deps;
  const safeRoot = ensureSafeDirFn(archiveDir);
  const lockPath = path.join(safeRoot, '.archive.lock');
  assertSafeChainFn(lockPath, 'archive lock');
  const release = acquireProcessFileLock(lockPath, 0, {
    isOwnerAlive: (pid) => isArchiveOwnerProcessAlive(pid, opts),
  });
  if (!release) {
    return {
      ok: false,
      code: 'ARCHIVE_LOCKED',
      error: typeof formatLockedError === 'function' ? formatLockedError(lockPath) : `Archive locked: ${lockPath}`,
    };
  }
  try {
    return fn();
  } finally {
    release();
  }
}
