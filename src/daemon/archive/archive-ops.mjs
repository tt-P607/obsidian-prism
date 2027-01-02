// Obsidian Prism — Fail-closed conversation archival executor with atomic rollback & brain pairing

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
  archiveBrainForItems,
  getDefaultBrainDir,
} from '../../../sidecars/daemon/brain-archive.mjs';
import {
  GUID_RE,
  cleanupEmptyBatchDirSync,
  collectLiveCompanionFiles,
  createExclusiveBatchDir,
  rollbackMovedFilesSync,
  safeMoveFileSync,
  withArchiveLock,
} from './constants-and-io.mjs';
import { scanConversationStorage } from './storage-scanner.mjs';

const { assertPathChainNoSymlinks, atomicWriteJsonSync } = _fa;
const { resolveServiceLocale } = _sl;
const { getStorageMessage: sMsg } = _sm;

export function archiveConversations({
  convDir = getDefaultConversationsDir(),
  archiveDir = getDefaultArchiveDir(),
  brainDir = '',
  includeBrain = true,
  activeAllowlist = [],
  summaries = null,
  mode = 'subagents',
  subagentMaxAgeHours = 6,
  mainMaxAgeDays = 14,
  keepRecentMain = 20,
  excludeIds = [],
  dryRun = false,
  now = Date.now(),
  checkRunning = isLanguageServerRunning,
  lang = 'en',
  lockOpts = {},
  retryOpts = null,
  moveBrainDirFn = undefined,
  onlineMode = false,
} = {}) {
  const winLockCodes = new Set(['EBUSY', 'EPERM', 'EACCES']);
  const msgLang = resolveServiceLocale(lang, 'en');
  const normalizedAllowlist = Array.from(
    new Set(
      [...(Array.isArray(excludeIds) ? excludeIds : []), ...(Array.isArray(activeAllowlist) ? activeAllowlist : [])]
        .map((x) => String(x || '').trim().toLowerCase())
        .filter((x) => GUID_RE.test(x))
    )
  );
  const scan = scanConversationStorage({
    convDir,
    archiveDir,
    brainDir,
    summaries,
    subagentMaxAgeHours,
    mainMaxAgeDays,
    keepRecentMain,
    excludeIds: normalizedAllowlist,
    now,
  });

  if (!scan.hasCatalogIndex && !scan.hasConservativeFallback) {
    return {
      ok: false,
      code: 'NO_CATALOG_INDEX',
      error: sMsg('noCatalogIndex', msgLang),
      scan,
    };
  }
  const effectiveMode = scan.hasConservativeFallback ? 'subagents' : mode;

  const targets =
    effectiveMode === 'subagents+old-main'
      ? [...scan.archivableSubagents, ...scan.archivableOldMain]
      : [...scan.archivableSubagents];

  const targetBytes = targets.reduce((s, x) => s + x.bytes, 0);
  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      mode: effectiveMode,
      ...(scan.hasConservativeFallback ? { catalogFallbackUsed: true } : {}),
      candidateCount: targets.length,
      candidateMb: Number((targetBytes / 1048576).toFixed(1)),
      remainingEstimatedMb: Number(Math.max(0, (scan.totalBytes - targetBytes) / 1048576).toFixed(1)),
      targets: targets.map((t) => ({ id: t.id, kind: t.kind, mb: t.mb, ageHours: t.ageHours, title: t.title })),
      scan,
    };
  }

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
      error: sMsg('lsRunningArchive', msgLang),
      candidateCount: targets.length,
      candidateMb: Number((targetBytes / 1048576).toFixed(1)),
    };
  }

  if (targets.length === 0) {
    return {
      ok: true,
      dryRun: false,
      mode: effectiveMode,
      ...(onlineMode ? { onlineArchive: true, skippedLockedCount: 0 } : {}),
      ...(scan.hasConservativeFallback ? { catalogFallbackUsed: true } : {}),
      movedCount: 0,
      movedBytes: 0,
      movedMb: 0,
      movedBrainCount: 0,
      movedBrainMb: 0,
      batchName: null,
      batchDir: null,
      message: sMsg('noArchivableItems', msgLang),
    };
  }

  return withArchiveLock(
    scan.archiveDir,
    () => {
      const { batchName, batchDir } = createExclusiveBatchDir(scan.archiveDir, now);
      const manifestPath = path.join(batchDir, 'manifest.json');
      const movedItems = [];
      const failedItems = [];
      const skippedLockedItems = [];
      const partialSplits = [];
      let movedBytes = 0;
      let movedBrainCount = 0;
      let movedBrainBytes = 0;
      let abortedByHostRestart = false;

      const persistManifest = (status) => {
        const m = {
          schema: 1,
          status,
          batchName,
          createdAt: new Date(now).toISOString(),
          updatedAt: new Date().toISOString(),
          mode: effectiveMode,
          ...(scan.hasConservativeFallback ? { catalogFallbackUsed: true } : {}),
          sourceConvDir: scan.convDir,
          movedCount: movedItems.length,
          movedBytes,
          movedMb: Number((movedBytes / 1048576).toFixed(1)),
          movedBrainCount,
          movedBrainBytes,
          movedBrainMb: Number((movedBrainBytes / 1048576).toFixed(1)),
          failedCount: failedItems.length,
          rollbackFailed: partialSplits.length > 0,
          abortedByHostRestart,
          partialSplits,
          items: movedItems,
        };
        atomicWriteJsonSync(manifestPath, m);
        return m;
      };

      assertPathChainNoSymlinks(scan.convDir, 'conversations directory');
      assertPathChainNoSymlinks(batchDir, 'batch directory');
      persistManifest('in-progress');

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
      const abortIfHostRestartedBeforeCommit = () => {
        if (onlineMode) return;
        if (isRunning()) {
          const abortErr = new Error('LANGUAGE_SERVER_STARTED_MID_ARCHIVE');
          abortErr.code = 'LANGUAGE_SERVER_RUNNING';
          throw abortErr;
        }
      };

      for (const item of targets) {
        if (isRunningInLoop()) {
          abortedByHostRestart = true;
          failedItems.push({ id: item.id, error: 'LANGUAGE_SERVER_STARTED_MID_ARCHIVE' });
          break;
        }
        let liveFiles;
        try {
          liveFiles = collectLiveCompanionFiles(scan.convDir, item.id, { trustedParentDir: true });
        } catch (err) {
          failedItems.push({ id: item.id, error: err?.message || String(err) });
          continue;
        }
        if (liveFiles.length === 0) continue;

        const movedFiles = [];
        let itemFailed = null;
        let itemLocked = false;
        for (const f of liveFiles) {
          const src = path.join(scan.convDir, f.name);
          const dst = path.join(batchDir, f.name);
          try {
            safeMoveFileSync(src, dst, {
              trustedParentDirs: true,
              onBeforeCommit: abortIfHostRestartedBeforeCommit,
              retryOpts,
            });
            movedFiles.push(f.name);
          } catch (err) {
            if (!onlineMode && err?.code === 'LANGUAGE_SERVER_RUNNING') abortedByHostRestart = true;
            itemLocked = onlineMode && winLockCodes.has(err?.code);
            itemFailed = err?.message || String(err);
            rollbackMovedFilesSync({
              fromDir: batchDir,
              toDir: scan.convDir,
              fileNames: movedFiles,
              partialSplits,
              itemId: item.id,
              originalError: itemFailed,
              retryOpts,
            });
            break;
          }
        }
        if (itemFailed) {
          if (itemLocked) skippedLockedItems.push({ id: item.id, reason: 'locked', error: itemFailed });
          else failedItems.push({ id: item.id, error: itemFailed });
          if (partialSplits.length > 0) {
            persistManifest('in-progress');
          }
          if (abortedByHostRestart) break;
        } else {
          const bundleBytes = liveFiles.reduce((s, f) => s + f.bytes, 0);
          movedBytes += bundleBytes;
          movedItems.push({
            id: item.id,
            kind: item.kind,
            bytes: bundleBytes,
            mb: Number((bundleBytes / 1048576).toFixed(2)),
            title: item.title,
            parentId: item.parentId,
            files: movedFiles,
          });
          // Checkpoint manifest periodically without triggering N hardware fsyncs on Windows Defender/NTFS;
          // crash recovery already scans batchDir directly for any in-progress manifest.
          if (movedItems.length % 25 === 0) {
            persistManifest('in-progress');
          }
        }
      }

      const shouldRunFinalGuard =
        !abortedByHostRestart &&
        ((includeBrain !== false && movedItems.length > 0) ||
          (Boolean(checkRunning?.__supportsForceFull) && (movedItems.length > 0 || targets.length > 0)));
      if (shouldRunFinalGuard && isRunningFinal()) {
        abortedByHostRestart = true;
        failedItems.push({ id: movedItems[0]?.id || targets[0]?.id || '', error: 'LANGUAGE_SERVER_STARTED_MID_ARCHIVE' });
      }

      if (includeBrain !== false && !abortedByHostRestart && movedItems.length > 0) {
        const resolvedBrainDir = getDefaultBrainDir({ convDir: scan.convDir, brainDir });
        const brainRes = archiveBrainForItems({
          movedItems,
          brainDir: resolvedBrainDir,
          batchDir,
          activeAllowlist: normalizedAllowlist,
          retryOpts,
          onlineMode,
          ...(typeof moveBrainDirFn === 'function' ? { moveDirFn: moveBrainDirFn } : {}),
        });
        movedBrainCount = brainRes.movedBrainCount || 0;
        movedBrainBytes = brainRes.movedBrainBytes || 0;
        for (const fb of brainRes.failedBrain || []) {
          const idx = movedItems.findIndex((x) => x.id === fb.id);
          if (idx >= 0) {
            const rolled = movedItems[idx];
            rollbackMovedFilesSync({
              fromDir: batchDir,
              toDir: scan.convDir,
              fileNames: rolled.files || [],
              partialSplits,
              itemId: rolled.id,
              originalError: fb.error,
              retryOpts,
            });
            movedBytes = Math.max(0, movedBytes - (Number(rolled.bytes) || 0));
            movedItems.splice(idx, 1);
          }
          if (onlineMode && fb.isLockErr) skippedLockedItems.push({ id: fb.id, reason: 'brain-locked', error: fb.error });
          else failedItems.push(fb);
        }
      }

      if (movedItems.length === 0 && partialSplits.length === 0 && !abortedByHostRestart) {
        cleanupEmptyBatchDirSync(batchDir, { markRestoredFallback: false });
      }
      const hasPartialSplits = partialSplits.length > 0;
      const finalManifest =
        movedItems.length === 0 && !hasPartialSplits && !abortedByHostRestart
          ? { movedMb: 0, movedBrainMb: 0 }
          : persistManifest(
              abortedByHostRestart ? 'aborted' : hasPartialSplits ? 'partial_rollback_failed' : 'completed'
            );

      return {
        ok: failedItems.length === 0 && partialSplits.length === 0 && !abortedByHostRestart,
        ...(onlineMode ? { onlineArchive: true, skippedLockedCount: skippedLockedItems.length } : {}),
        ...(partialSplits.length > 0 ? { code: 'ROLLBACK_FAILED', error: sMsg('rollbackFailed', msgLang) } : {}),
        ...(abortedByHostRestart ? { code: 'LANGUAGE_SERVER_RUNNING', error: sMsg('abortedHostRestart', msgLang) } : {}),
        ...(scan.hasConservativeFallback ? { catalogFallbackUsed: true } : {}),
        dryRun: false,
        mode: effectiveMode,
        batchName: movedItems.length === 0 && partialSplits.length === 0 && !abortedByHostRestart ? null : batchName,
        batchDir: movedItems.length === 0 && partialSplits.length === 0 && !abortedByHostRestart ? null : batchDir,
        movedCount: movedItems.length,
        movedBytes,
        movedMb: finalManifest.movedMb,
        movedBrainCount,
        movedBrainBytes,
        movedBrainMb: finalManifest.movedBrainMb,
        failedItems,
        partialSplits,
        remainingEstimatedMb: Number(Math.max(0, (scan.totalBytes - movedBytes) / 1048576).toFixed(1)),
      };
    },
    msgLang,
    lockOpts
  );
}
