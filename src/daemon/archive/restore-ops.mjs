// Obsidian Prism — Archive batch listing, fallback manifest recovery & fail-closed batch restore

import fs from 'node:fs';
import path from 'node:path';
import _fa from '../../utils/fs-atomic.cjs';
import _sl from '../../utils/service-locale.cjs';
import _sm from '../../utils/service-messages-storage.cjs';
import {
  getDefaultArchiveDir,
  getDefaultConversationsDir,
} from '../../../sidecars/daemon/archive-lock-guard.mjs';
import {
  createLoopRunningChecker,
  isLanguageServerRunning,
} from '../../../sidecars/daemon/archive-process-gate.mjs';
import {
  getDefaultBrainDir,
  hasBrainRestoreConflictSync,
  restoreBrainForItem,
} from '../../../sidecars/daemon/brain-archive.mjs';
import {
  ASYNC_SCAN_LSTAT_CONCURRENCY,
  BATCH_NAME_RE,
  DB_FILE_RE,
  addFallbackBatchFile,
  cleanupEmptyBatchDirSync,
  rollbackMovedFilesSync,
  safeMoveFileSync,
  withArchiveLock,
} from './constants-and-io.mjs';

const { assertPathChainNoSymlinks, assertPathChainNoSymlinksAsync, ensureSafeDir } = _fa;
const { resolveServiceLocale } = _sl;
const { getStorageMessage: sMsg } = _sm;

function buildBatchRecord(name, batchDir, parsed, fb) {
  if (parsed) {
    if (parsed.status === 'restored' || parsed.restoredAt) return null;
    return {
      batchName: name,
      batchDir,
      status: parsed.status || 'completed',
      createdAt: parsed.createdAt || '',
      mode: parsed.mode || 'subagents',
      movedCount: Number(parsed.movedCount || 0),
      movedMb: Number(parsed.movedMb || 0),
      rollbackFailed: Boolean(parsed.rollbackFailed),
    };
  }
  if (fb && fb.items.length > 0) {
    return {
      batchName: name,
      batchDir,
      status: 'recovered-no-manifest',
      createdAt: '',
      mode: 'unknown',
      movedCount: fb.items.length,
      movedMb: Number((fb.totalBytes / 1048576).toFixed(1)),
      rollbackFailed: false,
    };
  }
  return null;
}

function scanBatchDirForFallbackItems(batchDir) {
  const byId = new Map();
  let totalBytes = 0;
  for (const dirent of fs.readdirSync(batchDir, { withFileTypes: true })) {
    if (dirent.isSymbolicLink() || !dirent.isFile() || !DB_FILE_RE.test(dirent.name)) continue;
    const st = fs.lstatSync(path.join(batchDir, dirent.name));
    if (st.isSymbolicLink() || !st.isFile()) continue;
    totalBytes += addFallbackBatchFile(byId, dirent.name, st.size);
  }
  return { items: [...byId.values()], totalBytes };
}

async function scanBatchDirForFallbackItemsAsync(batchDir) {
  const byId = new Map();
  let totalBytes = 0;
  for (const dirent of await fs.promises.readdir(batchDir, { withFileTypes: true })) {
    if (dirent.isSymbolicLink() || !dirent.isFile() || !DB_FILE_RE.test(dirent.name)) continue;
    const st = await fs.promises.lstat(path.join(batchDir, dirent.name));
    if (st.isSymbolicLink() || !st.isFile()) continue;
    totalBytes += addFallbackBatchFile(byId, dirent.name, st.size);
  }
  return { items: [...byId.values()], totalBytes };
}

export function listArchiveBatches(archiveDir = getDefaultArchiveDir()) {
  const safeArchiveRoot = path.resolve(archiveDir);
  const st = assertPathChainNoSymlinks(safeArchiveRoot, 'archive directory');
  if (!st || !st.isDirectory()) return [];
  const batches = [];
  for (const dirent of fs.readdirSync(safeArchiveRoot, { withFileTypes: true })) {
    if (dirent.isSymbolicLink() || !dirent.isDirectory() || !BATCH_NAME_RE.test(dirent.name)) continue;
    const batchDir = path.join(safeArchiveRoot, dirent.name);
    const manifestPath = path.join(batchDir, 'manifest.json');
    let parsed = null;
    try {
      const mStat = assertPathChainNoSymlinks(manifestPath, 'batch manifest');
      if (mStat && mStat.isFile()) {
        const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        if (raw && raw.schema === 1) parsed = raw;
      }
    } catch {}
    let rec = buildBatchRecord(dirent.name, batchDir, parsed, null);
    if (!rec) {
      try {
        rec = buildBatchRecord(dirent.name, batchDir, null, scanBatchDirForFallbackItems(batchDir));
      } catch {}
    }
    if (rec) batches.push(rec);
  }
  batches.sort((a, b) => String(b.batchName).localeCompare(String(a.batchName)));
  return batches;
}

export async function listArchiveBatchesAsync(archiveDir = getDefaultArchiveDir()) {
  const safeArchiveRoot = path.resolve(archiveDir);
  const st = await assertPathChainNoSymlinksAsync(safeArchiveRoot, 'archive directory');
  if (!st || !st.isDirectory()) return [];
  const dirents = await fs.promises.readdir(safeArchiveRoot, { withFileTypes: true });
  const candidates = dirents.filter((d) => !d.isSymbolicLink() && d.isDirectory() && BATCH_NAME_RE.test(d.name));
  const batches = [];
  for (let i = 0; i < candidates.length; i += ASYNC_SCAN_LSTAT_CONCURRENCY) {
    const chunk = await Promise.all(
      candidates.slice(i, i + ASYNC_SCAN_LSTAT_CONCURRENCY).map(async (dirent) => {
        const batchDir = path.join(safeArchiveRoot, dirent.name);
        const manifestPath = path.join(batchDir, 'manifest.json');
        let parsed = null;
        try {
          const mStat = await assertPathChainNoSymlinksAsync(manifestPath, 'batch manifest');
          if (mStat && mStat.isFile()) {
            const raw = JSON.parse(await fs.promises.readFile(manifestPath, 'utf8'));
            if (raw && raw.schema === 1) parsed = raw;
          }
        } catch {}
        let rec = buildBatchRecord(dirent.name, batchDir, parsed, null);
        if (!rec) {
          try {
            rec = buildBatchRecord(dirent.name, batchDir, null, await scanBatchDirForFallbackItemsAsync(batchDir));
          } catch {}
        }
        return rec;
      })
    );
    for (const rec of chunk) {
      if (rec) batches.push(rec);
    }
  }
  batches.sort((a, b) => String(b.batchName).localeCompare(String(a.batchName)));
  return batches;
}

export function restoreArchiveBatch({
  convDir = getDefaultConversationsDir(),
  archiveDir = getDefaultArchiveDir(),
  brainDir = '',
  includeBrain = true,
  batchName = 'latest',
  checkRunning = isLanguageServerRunning,
  onFileRestored = null,
  lang = 'en',
  lockOpts = {},
  retryOpts = null,
  moveBrainDirFn = undefined,
  onlineMode = false,
} = {}) {
  const winLockCodes = new Set(['EBUSY', 'EPERM', 'EACCES']);
  const msgLang = resolveServiceLocale(lang, 'en');
  const isRunning = () => {
    try {
      return typeof checkRunning === 'function' ? Boolean(checkRunning()) : isLanguageServerRunning();
    } catch {
      return true; // fail-closed
    }
  };
  if (!onlineMode && isRunning()) {
    return {
      ok: false,
      code: 'LANGUAGE_SERVER_RUNNING',
      error: sMsg('lsRunningRestore', msgLang),
    };
  }
  const safeConvDir = ensureSafeDir(convDir);
  const safeArchiveRoot = path.resolve(archiveDir);
  return withArchiveLock(
    safeArchiveRoot,
    () => {
      const batches = listArchiveBatches(safeArchiveRoot);
      if (batches.length === 0) {
        return { ok: false, code: 'NO_BATCH', error: sMsg('noArchiveBatch', msgLang) };
      }
      const chosen =
        batchName === 'latest'
          ? batches[0]
          : BATCH_NAME_RE.test(String(batchName || ''))
            ? batches.find((b) => b.batchName === batchName)
            : null;
      if (!chosen) {
        return { ok: false, code: 'BATCH_NOT_FOUND', error: sMsg('batchNotFound', msgLang, { batchName }) };
      }
      const manifestPath = path.join(chosen.batchDir, 'manifest.json');
      let restoreItems = [];
      const manifestPartialIds = new Set();
      let manifestPartialSplits = [];
      try {
        const mStat = assertPathChainNoSymlinks(manifestPath, 'batch manifest');
        if (mStat && mStat.isFile()) {
          const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
          if (Array.isArray(manifest?.partialSplits)) {
            manifestPartialSplits = manifest.partialSplits;
            for (const ps of manifest.partialSplits) {
              const pid = String(ps?.id || '').toLowerCase();
              if (pid) manifestPartialIds.add(pid);
            }
          }
          const manifestHasSplit =
            manifest?.status === 'partial_rollback_failed' ||
            manifest?.rollbackFailed === true ||
            manifestPartialIds.size > 0;
          if (
            manifest &&
            Array.isArray(manifest.items) &&
            manifest.items.length > 0 &&
            manifest.status === 'completed' &&
            !manifestHasSplit
          ) {
            restoreItems = manifest.items;
          } else if (manifest && Array.isArray(manifest.items) && manifest.items.length > 0 && manifestHasSplit) {
            const merged = new Map();
            for (const it of [...manifest.items, ...scanBatchDirForFallbackItems(chosen.batchDir).items]) {
              const key = String(it?.id || '').toLowerCase();
              if (!key) continue;
              const prev = merged.get(key);
              if (!prev) {
                merged.set(key, { ...it, files: [...new Set(Array.isArray(it.files) ? it.files : [])] });
              } else {
                prev.files = [...new Set([...(prev.files || []), ...(Array.isArray(it.files) ? it.files : [])])];
              }
            }
            restoreItems = [...merged.values()];
          }
        }
      } catch {}
      // For missing/corrupt/in-progress manifests, synthesize directly from live files inside batchDir
      if (restoreItems.length === 0) {
        restoreItems = scanBatchDirForFallbackItems(chosen.batchDir).items;
      }

      const restored = [];
      const skipped = [];
      const skippedLocked = [];
      const failed = [];
      const partialSplits = [];
      const resolvedBrainDir = getDefaultBrainDir({ convDir: safeConvDir, brainDir });
      let restoredBrainCount = 0;

      assertPathChainNoSymlinks(chosen.batchDir, 'batch directory');
      assertPathChainNoSymlinks(safeConvDir, 'conversations directory');
      const isRunningInLoop = onlineMode ? () => false : createLoopRunningChecker(isRunning, checkRunning, 250);
      const isRunningFinal = () => {
        if (onlineMode) return false;
        try {
          if (typeof checkRunning === 'function') {
            return Boolean(checkRunning.__supportsForceFull ? checkRunning({ forceFullCheck: true }) : checkRunning());
          }
          return isLanguageServerRunning();
        } catch {
          return true; // fail-closed
        }
      };
      let abortedByHostRestart = false;
      const abortIfHostRestartedBeforeCommit = () => {
        if (onlineMode) return;
        if (isRunning()) {
          const abortErr = new Error('LANGUAGE_SERVER_STARTED_MID_RESTORE');
          abortErr.code = 'LANGUAGE_SERVER_RUNNING';
          throw abortErr;
        }
      };

      for (const item of restoreItems) {
        if (isRunningInLoop()) {
          abortedByHostRestart = true;
          failed.push({ id: item.id, error: 'LANGUAGE_SERVER_STARTED_MID_RESTORE' });
          break;
        }
        const files = (Array.isArray(item.files) ? item.files : []).filter(
          (fn) => typeof fn === 'string' && DB_FILE_RE.test(fn)
        );
        if (files.length === 0) continue;
        const dbConflict = files.some((fn) => fs.existsSync(path.join(safeConvDir, fn)));
        const brainConflict =
          includeBrain !== false &&
          hasBrainRestoreConflictSync({ id: item.id, batchDir: chosen.batchDir, brainDir: resolvedBrainDir });
        if (dbConflict || brainConflict) {
          if (manifestPartialIds.has(String(item.id || '').toLowerCase())) {
            failed.push({
              id: item.id,
              reason: 'partial-split-conflict',
              error: 'Destination conflict while recovering split conversation',
            });
          } else {
            skipped.push({ id: item.id, reason: 'destination-exists', conflict: true });
          }
          continue;
        }
        const doneFiles = [];
        let errMsg = null;
        let errLocked = false;
        const onRolledBack = typeof onFileRestored === 'function' ? (bfn) => onFileRestored(bfn, 'remove') : null;
        for (const fn of files) {
          const src = path.join(chosen.batchDir, fn);
          const dst = path.join(safeConvDir, fn);
          if (!fs.existsSync(src)) continue;
          try {
            safeMoveFileSync(src, dst, {
              trustedParentDirs: true,
              onBeforeCommit: abortIfHostRestartedBeforeCommit,
              retryOpts,
            });
            doneFiles.push(fn);
            if (typeof onFileRestored === 'function') {
              try {
                onFileRestored(fn, 'add');
              } catch {}
            }
          } catch (err) {
            if (!onlineMode && err?.code === 'LANGUAGE_SERVER_RUNNING') abortedByHostRestart = true;
            errLocked = onlineMode && winLockCodes.has(err?.code);
            errMsg = err?.message || String(err);
            rollbackMovedFilesSync({
              fromDir: safeConvDir,
              toDir: chosen.batchDir,
              fileNames: doneFiles,
              onRolledBack,
              partialSplits,
              itemId: item.id,
              originalError: errMsg,
              retryOpts,
            });
            break;
          }
        }
        let brainMoved = null;
        if (!errMsg && doneFiles.length > 0 && includeBrain !== false) {
          try {
            const bRes = restoreBrainForItem({
              id: item.id,
              batchDir: chosen.batchDir,
              brainDir: resolvedBrainDir,
              retryOpts,
              ...(typeof moveBrainDirFn === 'function' ? { moveDirFn: moveBrainDirFn } : {}),
            });
            if (bRes?.moved) {
              brainMoved = bRes;
              restoredBrainCount += 1;
            }
          } catch (bErr) {
            errLocked = onlineMode && winLockCodes.has(bErr?.code);
            errMsg = bErr?.message || String(bErr);
            rollbackMovedFilesSync({
              fromDir: safeConvDir,
              toDir: chosen.batchDir,
              fileNames: doneFiles,
              onRolledBack,
              partialSplits,
              itemId: item.id,
              originalError: errMsg,
              retryOpts,
            });
          }
        }
        if (errMsg) {
          if (errLocked) skippedLocked.push({ id: item.id, reason: 'locked', error: errMsg });
          else failed.push({ id: item.id, error: errMsg });
          if (abortedByHostRestart) break;
        } else if (doneFiles.length > 0 || brainMoved) {
          restored.push(item.id);
        }
      }

      if (
        !abortedByHostRestart &&
        Boolean(checkRunning?.__supportsForceFull) &&
        (restored.length > 0 || restoreItems.length > 0)
      ) {
        if (isRunningFinal()) {
          abortedByHostRestart = true;
          failed.push({ id: restored[0] || restoreItems[0]?.id || '', error: 'LANGUAGE_SERVER_STARTED_MID_RESTORE' });
        }
      }

      if (manifestPartialIds.size > 0) {
        const restoredSet = new Set(restored.map((id) => String(id || '').toLowerCase()));
        const failedSet = new Set(failed.map((f) => String(f?.id || '').toLowerCase()));
        const skippedLockedSet = new Set(skippedLocked.map((s) => String(s?.id || '').toLowerCase()));
        const remainingInBatch = new Set(
          scanBatchDirForFallbackItems(chosen.batchDir).items.map((it) => String(it?.id || '').toLowerCase())
        );
        for (const ps of manifestPartialSplits) {
          const pid = String(ps?.id || '').toLowerCase();
          if (!pid) continue;
          if (remainingInBatch.has(pid) || (!restoredSet.has(pid) && !skippedLockedSet.has(pid))) {
            if (!failedSet.has(pid)) {
              failed.push({
                id: ps.id || pid,
                reason: 'partial-split-pending-recovery',
                error: ps?.originalError || 'Split conversation could not be verified as fully restored',
              });
              failedSet.add(pid);
            }
          }
        }
      }

      let batchCleaned = false;
      if (failed.length === 0 && skippedLocked.length === 0 && partialSplits.length === 0 && !abortedByHostRestart) {
        batchCleaned = cleanupEmptyBatchDirSync(chosen.batchDir, { markRestoredFallback: true }).cleaned;
      }

      const hasUnrecoveredSplit = failed.some(
        (f) => f?.reason === 'partial-split-pending-recovery' || f?.reason === 'partial-split-conflict'
      );
      return {
        ok: failed.length === 0 && partialSplits.length === 0 && !abortedByHostRestart,
        ...(onlineMode ? { onlineRestore: true, skippedLockedCount: skippedLocked.length } : {}),
        ...(hasUnrecoveredSplit ? { code: 'PARTIAL_RECOVERY_INCOMPLETE', error: sMsg('rollbackFailed', msgLang) } : {}),
        ...(abortedByHostRestart ? { code: 'LANGUAGE_SERVER_RUNNING', error: sMsg('abortedHostRestart', msgLang) } : {}),
        batchName: chosen.batchName,
        restoredCount: restored.length,
        restoredBrainCount,
        skippedCount: skipped.length,
        ...(batchCleaned ? { batchCleaned: true } : {}),
        failed,
        partialSplits,
      };
    },
    msgLang,
    lockOpts
  );
}
