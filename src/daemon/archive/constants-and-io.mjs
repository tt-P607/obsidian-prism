// Obsidian Prism — Archive constants, low-level symlink-safe file I/O, rollback, trace & empty-batch helpers

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import _fa from '../../utils/fs-atomic.cjs';
import _fsSafe from '../../utils/fs-safe.cjs';
import _sm from '../../utils/service-messages-storage.cjs';
import {
  getDefaultArchiveDir,
  withArchiveLockGuard,
} from '../../../sidecars/daemon/archive-lock-guard.mjs';
import { runWithWinLockRetrySync } from '../../../sidecars/daemon/brain-archive.mjs';

const {
  assertPathChainNoSymlinks,
  ensureSafeDir,
  atomicWriteJsonSync,
} = _fa;
const { getStorageMessage: sMsg } = _sm;
const { isTrustedWindowsGeminiRootJunction } = _fsSafe;

export const GUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const DB_FILE_RE = /^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\.db(?:-(wal|shm))?$/i;
export const BATCH_NAME_RE = /^batch-[0-9T-]+(?:-[a-f0-9]{8})?$/;
export const RUNNING_STATUS_RE = /RUNNING|IN_PROGRESS|GENERATING|ACTIVE/i;
export const INDEX_FILENAME = '.last-catalog-index.json';
export const LAST_ARCHIVE_RESULT_FILENAME = '.last-archive-result.json';
export const PENDING_ARCHIVE_TASK_FILENAME = '.archive-task-pending.json';
export const WARN_TOTAL_MB = 1536;
export const WARN_SUBAGENT_MB = 512;
export const WARN_LS_MEMORY_MB = 4096;
export const AUTO_ARCHIVE_SUBAGENT_MAX_AGE_HOURS = 2;
export const DEFAULT_SUBAGENT_MAX_AGE_HOURS = 6;
export const DEFAULT_MAIN_MAX_AGE_DAYS = 14;
export const DEFAULT_KEEP_RECENT_MAIN = 20;
export const MAX_CATALOG_ENTRIES = 8000;
export const ARCHIVE_TRACE_FILENAME = 'archive-trace.log';
export const MAX_ARCHIVE_TRACE_BYTES = 512 * 1024;
export const ASYNC_SCAN_LSTAT_CONCURRENCY = 24;
export const TOP_CONSUMERS_LIMIT = 5;

export async function safeBrainDirStatAsync(dir, { fsImpl = fs, platform = process.platform } = {}) {
  const lst = await fsImpl.promises.lstat(dir);
  if (!lst || !lst.isSymbolicLink()) return lst;
  if (isTrustedWindowsGeminiRootJunction(dir, { platform, fsImpl })) {
    return fsImpl.promises.stat(dir);
  }
  return lst;
}

export function isRunningTrajectoryStatus(status) {
  if (status === 2 || status === '2' || status === 'CASCADE_RUN_STATUS_2') return true;
  return RUNNING_STATUS_RE.test(String(status || ''));
}

export function normalizeNonNegativeThreshold(value, fallback, { integer = false } = {}) {
  if (value === null || value === undefined || typeof value === 'boolean') return fallback;
  if (typeof value === 'string' && value.trim() === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return integer ? Math.floor(n) : n;
}

export function createExclusiveBatchDir(archiveRoot, now = Date.now()) {
  const safeRoot = ensureSafeDir(archiveRoot);
  const stamp = new Date(now).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  for (let attempt = 0; attempt < 5; attempt++) {
    const suffix = crypto.randomBytes(4).toString('hex');
    const batchName = `batch-${stamp}-${suffix}`;
    const batchDir = path.join(safeRoot, batchName);
    try {
      fs.mkdirSync(batchDir, { mode: 0o700 });
      assertPathChainNoSymlinks(batchDir, 'batch directory');
      return { batchName, batchDir };
    } catch (err) {
      if (err && err.code === 'EEXIST') continue;
      throw err;
    }
  }
  throw new Error('Unable to allocate unique batch directory');
}

export function withArchiveLock(archiveDir, fn, lang = 'en', opts = {}) {
  return withArchiveLockGuard(archiveDir, fn, opts, {
    ensureSafeDirFn: ensureSafeDir,
    assertSafeChainFn: assertPathChainNoSymlinks,
    formatLockedError: (lockPath) => sMsg('archiveLocked', lang, { lockPath }),
  });
}

export function statCheckedFileSync(filePath, label, trustedParentDirs) {
  if (!trustedParentDirs) return assertPathChainNoSymlinks(filePath, label);
  let st = null;
  try {
    st = fs.lstatSync(filePath);
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }
  if (st && st.isSymbolicLink()) throw new Error(`Refusing symbolic link in ${label}: ${filePath}`);
  return st;
}

export function safeMoveFileSync(src, dst, { trustedParentDirs = false, onBeforeCommit = null, retryOpts = null } = {}) {
  const srcStat = statCheckedFileSync(src, 'source file', trustedParentDirs);
  if (!srcStat || !srcStat.isFile()) throw new Error(`Source is not a regular file: ${src}`);
  const dstStat = statCheckedFileSync(dst, 'destination file', trustedParentDirs);
  if (dstStat) throw new Error(`Destination already exists: ${dst}`);
  if (!trustedParentDirs) ensureSafeDir(path.dirname(dst));
  try {
    runWithWinLockRetrySync(() => fs.renameSync(src, dst), retryOpts || undefined);
  } catch (err) {
    if (err && err.code === 'EXDEV') {
      const tmp = `${dst}.copy.${crypto.randomBytes(8).toString('hex')}`;
      try {
        fs.copyFileSync(src, tmp, fs.constants.COPYFILE_EXCL);
        const copied = fs.lstatSync(tmp);
        if (copied.isSymbolicLink() || !copied.isFile() || copied.size !== srcStat.size) {
          throw new Error(`Cross-device copy verification failed for ${path.basename(src)}`);
        }
        if (typeof onBeforeCommit === 'function') onBeforeCommit();
        runWithWinLockRetrySync(() => fs.renameSync(tmp, dst), retryOpts || undefined);
        fs.unlinkSync(src);
      } catch (copyErr) {
        try {
          fs.unlinkSync(tmp);
        } catch {}
        throw copyErr;
      }
      return;
    }
    throw err;
  }
}

export function appendArchiveTrace(archiveDir, event, detail = {}) {
  try {
    const safeDir = ensureSafeDir(archiveDir || getDefaultArchiveDir());
    const logPath = path.join(safeDir, ARCHIVE_TRACE_FILENAME);
    assertPathChainNoSymlinks(logPath, 'archive trace log');
    try {
      const st = fs.existsSync(logPath) ? fs.lstatSync(logPath) : null;
      if (st && st.isFile() && st.size > MAX_ARCHIVE_TRACE_BYTES) {
        const raw = fs.readFileSync(logPath, 'utf8');
        const keepChars = Math.floor(MAX_ARCHIVE_TRACE_BYTES / 2);
        const cut = Math.max(0, raw.length - keepChars);
        let tail;
        if (cut > 0 && raw[cut - 1] !== '\n') {
          const nl = raw.indexOf('\n', cut);
          tail = nl >= 0 ? raw.slice(nl + 1) : '';
        } else {
          tail = raw.slice(cut);
        }
        fs.writeFileSync(logPath, tail, { encoding: 'utf8', mode: 0o600 });
        try {
          fs.chmodSync(logPath, 0o600);
        } catch {}
      }
    } catch {}
    const line =
      JSON.stringify({
        ts: new Date().toISOString(),
        pid: process.pid,
        event,
        ...detail,
      }) + '\n';
    fs.appendFileSync(logPath, line, { encoding: 'utf8', mode: 0o600 });
    try {
      fs.chmodSync(logPath, 0o600);
    } catch {}
  } catch {}
}

export function collectLiveCompanionFiles(convDir, id, { trustedParentDir = false } = {}) {
  const suffixes = ['.db', '.db-wal', '.db-shm'];
  const found = [];
  for (const sfx of suffixes) {
    const name = `${id}${sfx}`;
    const full = path.join(convDir, name);
    const st = statCheckedFileSync(full, 'conversation file', trustedParentDir);
    if (st && st.isFile()) {
      found.push({ name, bytes: st.size });
    }
  }
  return found;
}

export function rollbackMovedFilesSync({
  fromDir,
  toDir,
  fileNames,
  onRolledBack = null,
  partialSplits,
  itemId,
  originalError,
  retryOpts = null,
}) {
  const rollbackErrors = [];
  for (const fileName of [...fileNames].reverse()) {
    const stuckAt = path.join(fromDir, fileName);
    const expectedAt = path.join(toDir, fileName);
    try {
      safeMoveFileSync(stuckAt, expectedAt, { trustedParentDirs: true, retryOpts });
      if (typeof onRolledBack === 'function') {
        try {
          onRolledBack(fileName);
        } catch {}
      }
    } catch (rbErr) {
      rollbackErrors.push({
        file: fileName,
        stuckAt,
        expectedAt,
        error: rbErr?.message || String(rbErr),
      });
    }
  }
  if (rollbackErrors.length > 0) {
    partialSplits.push({ id: itemId, originalError, rollbackErrors });
  }
}

export function addFallbackBatchFile(byId, name, size) {
  const m = DB_FILE_RE.exec(name);
  if (!m) return 0;
  const id = m[1].toLowerCase();
  let rec = byId.get(id);
  if (!rec) {
    rec = { id, files: [], bytes: 0 };
    byId.set(id, rec);
  }
  rec.files.push(name);
  rec.bytes += size;
  return size;
}

export function hasRemainingBatchArtifactsSync(batchDir) {
  try {
    for (const dirent of fs.readdirSync(batchDir, { withFileTypes: true })) {
      if (dirent.isFile() && DB_FILE_RE.test(dirent.name)) return true;
      if (dirent.isDirectory() && dirent.name === 'brain') {
        const bEntries = fs.readdirSync(path.join(batchDir, 'brain'), { withFileTypes: true });
        if (bEntries.some((e) => GUID_RE.test(e.name))) return true;
      }
    }
  } catch {
    return true;
  }
  return false;
}

export function cleanupEmptyBatchDirSync(batchDir, { markRestoredFallback = true } = {}) {
  if (hasRemainingBatchArtifactsSync(batchDir)) return { cleaned: false, markedRestored: false };
  const manifestPath = path.join(batchDir, 'manifest.json');
  const brainSub = path.join(batchDir, 'brain');
  try {
    if (fs.existsSync(brainSub)) {
      const bSt = fs.lstatSync(brainSub);
      if (!bSt.isSymbolicLink() && bSt.isDirectory() && fs.readdirSync(brainSub).length === 0) {
        fs.rmdirSync(brainSub);
      }
    }
    if (fs.existsSync(manifestPath)) {
      const mSt = fs.lstatSync(manifestPath);
      if (!mSt.isSymbolicLink() && mSt.isFile()) fs.unlinkSync(manifestPath);
    }
    fs.rmdirSync(batchDir);
    return { cleaned: true, markedRestored: false };
  } catch {
    if (markRestoredFallback) {
      try {
        let prev = { schema: 1, batchName: path.basename(batchDir), items: [] };
        if (fs.existsSync(manifestPath)) {
          const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
          if (parsed && typeof parsed === 'object') prev = parsed;
        }
        atomicWriteJsonSync(manifestPath, { ...prev, status: 'restored', restoredAt: new Date().toISOString() });
        return { cleaned: false, markedRestored: true };
      } catch {}
    }
    return { cleaned: false, markedRestored: false };
  }
}
