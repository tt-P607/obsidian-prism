// Obsidian Prism 存储动作分阶段步骤函数（由 storage-guard-actions.mjs 组合调度，严格单向无环依赖）
import path from 'node:path';
import { resolveUsageScopeKey, evalRendererRpcOnEntry } from './telemetry-scope.mjs';
import {
  shouldPreferOnlineFallbackWhenBusy,
  executeOnlineArchiveAndRefresh,
} from './online-archive-fallback.mjs';
import storageMessages from '../utils/service-messages-storage.cjs';

const { getStorageMessage } = storageMessages;

export function formatArchiveBatchChoices(list) {
  return list.map((b) => [
    b.batchName,
    `${b.batchName} (${b.movedCount || 0}/${Number(b.movedMb) >= 1024 ? `${(Number(b.movedMb) / 1024).toFixed(2)} GB` : `${Math.round(Number(b.movedMb) || 0)} MB`})`,
  ]);
}

function buildWorkbenchLabelsPayload(labels) {
  return labels
    ? { labels, wbL: [labels.summary, labels.archiveOldMain, labels.restoreBtn, labels.refreshBtn] }
    : {};
}

export function getCachedStorageHealthIfFresh(upd, { action, forceFresh, convDirMtimeMs, now }) {
  if (action !== 'storage-health' || forceFresh || !upd._storageHealthCache) return null;
  const sameConvDir =
    convDirMtimeMs > 0 &&
    upd._storageHealthConvMtimeMs === convDirMtimeMs &&
    !upd._storageHealthCache.warn;
  const idleStreak = sameConvDir ? Math.max(0, Number(upd._storageHealthIdleStreak) || 0) : 0;
  const effectiveTtlMs = sameConvDir
    ? Math.min(30 * 60 * 1000, 300000 * 2 ** Math.min(3, idleStreak))
    : 300000;
  return now - upd._storageHealthAt < effectiveTtlMs ? upd._storageHealthCache : null;
}

export function recordStorageHealthCache(upd, { base, convDirMtimeMs, now }) {
  const unchangedHealthy =
    convDirMtimeMs > 0 &&
    upd._storageHealthConvMtimeMs === convDirMtimeMs &&
    !base.warn;
  upd._storageHealthConvMtimeMs = convDirMtimeMs;
  upd._storageHealthIdleStreak = unchangedHealthy
    ? Math.min(3, (Number(upd._storageHealthIdleStreak) || 0) + 1)
    : 0;
  upd._storageHealthCache = base;
  upd._storageHealthAt = now;
  return base;
}

export async function runPrepareRestoreStep({
  upd,
  arch,
  action,
  archiveDir,
  rawInput,
  reqLang,
  labels,
  resolveValidatedArchiveBatch,
}) {
  const rawBatches =
    typeof arch.listArchiveBatchesAsync === 'function'
      ? await arch.listArchiveBatchesAsync(archiveDir)
      : arch.listArchiveBatches(archiveDir);
  const batches = rawBatches.slice(0, 12);
  const batchRes = resolveValidatedArchiveBatch(batches, rawInput, { reqLang, requireNonEmpty: false });
  if (!batchRes.ok) {
    return {
      ...batchRes.errorResult,
      action,
      ...(batchRes.errorResult.code === 'BATCH_NOT_FOUND' && labels ? { labels } : {}),
    };
  }
  const matched = batchRes.batch;
  const scriptPath = path.join(upd.rootDir, 'sidecars', 'daemon', 'conversation-archive.mjs');
  const helpers = arch.writeHelperScripts({
    scriptPath,
    archiveDir,
    restoreBatch: matched.batchName,
    writeArchiveScript: false,
    writeRestoreScript: true,
    lang: reqLang,
  });
  const chipText = labels?.restoreReadyTpl
    ? labels.restoreReadyTpl.replace('{0}', matched.batchName).replace('{1}', helpers.restoreScriptPath)
    : `${matched.batchName}: ${helpers.restoreScriptPath}`;
  return {
    ok: true,
    action,
    batchName: matched.batchName,
    batches,
    wbB: formatArchiveBatchChoices(batches),
    ...helpers,
    chipText,
    clipPath: helpers.restoreScriptPath,
    ...buildWorkbenchLabelsPayload(labels),
  };
}

function hasActiveBootOrHealSession(upd, now) {
  const bootSessions = upd?.getSessions?.();
  if (!bootSessions) return false;
  return Array.from(bootSessions.values()).some(
    (s) =>
      s &&
      !s.session?.closed &&
      (s.sidebarHostVerified === false ||
        s._healing === true ||
        s._applyingChannels === true ||
        Number(s._coldBootUntilMs || 0) > now)
  );
}

async function persistCatalogIndexSafe(upd, arch, archiveDir, summaries, extraSignals, now) {
  try {
    if (typeof arch.saveCatalogIndexAsync === 'function') {
      await arch.saveCatalogIndexAsync(archiveDir, summaries, { mergeExisting: true, extraSignals });
    } else {
      arch.saveCatalogIndex(archiveDir, summaries, { mergeExisting: true, extraSignals });
    }
    upd._lastStorageIndexRefreshAt = now;
  } catch {}
}

async function probeLocalRendererSignals(upd, { rememberVisibleMainIds, loadRendererRpcAdapter }) {
  let visibleMainIds = [];
  let pageSubagents = [];
  try {
    const sessions = upd.getSessions();
    if (!sessions || typeof sessions.values !== 'function') return { visibleMainIds, pageSubagents };
    let localEntry = null;
    for (const entry of sessions.values()) {
      if (!entry || entry.session?.closed || typeof entry.session?.send !== 'function') continue;
      if (resolveUsageScopeKey({ entry }) === 'local') {
        localEntry = entry;
        break;
      }
    }
    if (!localEntry) return { visibleMainIds, pageSubagents };
    const val = await evalRendererRpcOnEntry(
      localEntry,
      'GetAllCascadeTrajectories',
      { includeVisibleMainIds: true, signalsOnly: true },
      2500,
      { useSend: true }
    ).catch(() => null);
    if (val?.ok && val.data) {
      const { normalizeRendererSummaries } = await loadRendererRpcAdapter();
      const normSig = normalizeRendererSummaries(val.data);
      if (Array.isArray(normSig?.visibleMainIds) && normSig.visibleMainIds.length > 0) {
        visibleMainIds = normSig.visibleMainIds;
        rememberVisibleMainIds(upd, visibleMainIds);
      }
      if (Array.isArray(normSig?.discoveredSubagentIds) && normSig.discoveredSubagentIds.length > 0) {
        pageSubagents = normSig.discoveredSubagentIds;
        upd.telemetry.rememberDiscoveredSubagentList(pageSubagents, 'local');
      }
    }
  } catch {}
  return { visibleMainIds, pageSubagents };
}

function hasUnsavedCatalogDelta(prevEntries, extraSignals) {
  for (const cid of extraSignals.discoveredSubagents.keys()) {
    if (extraSignals.protectedMainIds.has(cid) || extraSignals.chapterTitleIds.has(cid)) continue;
    if (!prevEntries[cid] || prevEntries[cid].subagent !== true) return true;
  }
  for (const mid of extraSignals.protectedMainIds) {
    if (!prevEntries[mid] || prevEntries[mid].protectedMain !== true) return true;
  }
  return false;
}

export async function syncCatalogIndexForStorageAction({
  upd,
  arch,
  convDir,
  archiveDir,
  action,
  forceFresh,
  rawInput,
  now,
  collectArchiveExtraSignalsAsync,
  rememberVisibleMainIds,
  loadRendererRpcAdapter,
}) {
  if (typeof arch.awaitCatalogIndexQueueAsync === 'function') {
    await arch.awaitCatalogIndexQueueAsync(archiveDir);
  }
  const existingIdx =
    typeof arch.loadCatalogIndexAsync === 'function'
      ? await arch.loadCatalogIndexAsync(archiveDir)
      : arch.loadCatalogIndex(archiveDir);
  const parsedUpdatedAt = existingIdx?.updatedAt ? Date.parse(existingIdx.updatedAt) : NaN;
  const idxAgeMs = Number.isFinite(parsedUpdatedAt) ? Math.max(0, now - parsedUpdatedAt) : Infinity;
  const inColdBootDefer =
    action === 'storage-health' &&
    !forceFresh &&
    !rawInput?.bypassColdDefer &&
    (rawInput?.deferColdStart === true || hasActiveBootOrHealSession(upd, now));
  const mustRefreshIndex =
    !inColdBootDefer &&
    (action === 'prepare-archive' ||
      action === 'archive-and-restart' ||
      forceFresh ||
      !existingIdx ||
      idxAgeMs > 1800000 ||
      (action === 'storage-health' && !upd._lastStorageIndexRefreshAt));

  if (mustRefreshIndex) {
    let liveSummaries = null;
    let visibleMainIds = [];
    let pageSubagents = [];
    const warmReaderSums = upd.telemetry?.getWarmReaderSummaries?.();
    upd.telemetry?.beginActivity?.();
    try {
      const client = await upd.telemetry.ensureLsClient();
      const raw = await client.call('GetAllCascadeTrajectories', {
        excludeSubtrajectories: false,
        maxEntries: 4096,
        includeVisibleMainIds: true,
      });
      if (raw?.trajectorySummaries && Object.keys(raw.trajectorySummaries).length > 0) {
        liveSummaries = raw.trajectorySummaries;
      }
      if (Array.isArray(raw?.visibleMainIds) && raw.visibleMainIds.length > 0) {
        visibleMainIds = raw.visibleMainIds;
        rememberVisibleMainIds(upd, visibleMainIds);
      }
      if (Array.isArray(raw?.discoveredSubagentIds) && raw.discoveredSubagentIds.length > 0) {
        pageSubagents = raw.discoveredSubagentIds;
        upd.telemetry.rememberDiscoveredSubagentList(pageSubagents, 'local');
      }
    } catch {
    } finally {
      upd.telemetry?.endActivity?.();
    }
    if (!liveSummaries && warmReaderSums && Object.keys(warmReaderSums).length > 0) {
      liveSummaries = warmReaderSums;
    }
    const extraSignals = await collectArchiveExtraSignalsAsync(upd, convDir, visibleMainIds, pageSubagents);
    const hasSignalData =
      Boolean(liveSummaries && Object.keys(liveSummaries).length > 0) ||
      extraSignals.protectedMainIds.size > 0 ||
      extraSignals.discoveredSubagents.size > 0;
    if (hasSignalData) {
      await persistCatalogIndexSafe(upd, arch, archiveDir, liveSummaries || {}, extraSignals, now);
    }
    return;
  }

  const probed = inColdBootDefer
    ? { visibleMainIds: [], pageSubagents: [] }
    : await probeLocalRendererSignals(upd, { rememberVisibleMainIds, loadRendererRpcAdapter });
  const extraSignals = await collectArchiveExtraSignalsAsync(
    upd,
    convDir,
    probed.visibleMainIds,
    probed.pageSubagents
  );
  if (hasUnsavedCatalogDelta(existingIdx?.entries || {}, extraSignals)) {
    await persistCatalogIndexSafe(upd, arch, archiveDir, {}, extraSignals, now);
  }
}

export async function collectStorageMemoryStats({ arch, _testOverrides }) {
  let lsMemoryMb = null;
  let prefetchedAgyFamilyStats = null;
  if (Number.isFinite(_testOverrides?.lsMemoryMb)) {
    lsMemoryMb = Number(_testOverrides.lsMemoryMb);
  } else if (typeof _testOverrides?.getMemoryStats === 'function') {
    const mem = await _testOverrides.getMemoryStats();
    if (mem?.ok && Number.isFinite(mem.totalMb)) lsMemoryMb = mem.totalMb;
  } else if (!_testOverrides?.convDir) {
    const canUseCombined =
      !Number.isFinite(Number(_testOverrides?.agyFamilyMb)) &&
      typeof _testOverrides?.getAgyFamilyMemoryStats !== 'function' &&
      typeof arch.getCombinedMemoryStatsAsync === 'function';
    if (canUseCombined) {
      const combined = await arch.getCombinedMemoryStatsAsync();
      if (combined?.ls?.ok && Number.isFinite(combined.ls.totalMb) && combined.ls.totalMb > 0) {
        lsMemoryMb = combined.ls.totalMb;
      }
      if (combined?.agyFamily) prefetchedAgyFamilyStats = combined.agyFamily;
    } else {
      const mem = await arch.getLanguageServerMemoryStatsAsync();
      if (mem?.ok && Number.isFinite(mem.totalMb) && mem.totalMb > 0) lsMemoryMb = mem.totalMb;
    }
  }
  return { lsMemoryMb, prefetchedAgyFamilyStats };
}

export function runStorageDetailStep({ arch, base, scan, subagentHours, recentBatches, labels, reqLang }) {
  const topConsumers = Array.isArray(scan.topConsumers) ? scan.topConsumers : [];
  const detailObj = { ...base, subagentMaxAgeHours: subagentHours, topConsumers, batches: recentBatches };
  const detailText =
    typeof arch.formatStorageDetailReport === 'function' ? arch.formatStorageDetailReport(detailObj, reqLang) : '';
  return {
    ...detailObj,
    detailText,
    wbB: formatArchiveBatchChoices(recentBatches),
    ...buildWorkbenchLabelsPayload(labels),
  };
}

export async function runPrepareArchiveStep({
  upd,
  arch,
  action,
  base,
  scan,
  archiveDir,
  subagentHours,
  recentBatches,
  rawInput,
  reqLang,
  labels,
  _testOverrides,
  snapshotUsageBeforeArchive,
}) {
  const mode =
    rawInput?.mode === 'subagents+old-main' || rawInput?.oldMain === true ? 'subagents+old-main' : 'subagents';
  if (mode === 'subagents+old-main' && rawInput?.confirm !== true) {
    return { ok: false, action, error: 'confirmation_required', mode };
  }
  const snapshotTargets =
    mode === 'subagents+old-main'
      ? [...(scan.archivableSubagents || []), ...(scan.archivableOldMain || [])]
      : [...(scan.archivableSubagents || [])];
  if (snapshotTargets.length > 0 && !_testOverrides?.skipUsageSnapshot) {
    await snapshotUsageBeforeArchive(upd, snapshotTargets).catch(() => {});
  }
  const scriptPath = path.join(upd.rootDir, 'sidecars', 'daemon', 'conversation-archive.mjs');
  const helpers = arch.writeHelperScripts({
    scriptPath,
    archiveDir,
    mode,
    subagentMaxAgeHours: subagentHours,
    writeArchiveScript: true,
    writeRestoreScript: mode !== 'subagents+old-main',
    lang: reqLang,
  });
  upd.invalidateStorageHealthCache();
  const fmtMbChip = (v) =>
    Number(v) >= 1024 ? `${(Number(v) / 1024).toFixed(2)} GB` : `${Math.round(Number(v) || 0)} MB`;
  const totalArchCount = (base.archivableSubagentCount || 0) + (base.archivableOldMainCount || 0);
  const totalArchMb = (Number(base.archivableSubagentMb) || 0) + (Number(base.archivableOldMainMb) || 0);
  const extraChip =
    mode === 'subagents+old-main'
      ? labels?.oldMainReadyTpl
        ? labels.oldMainReadyTpl
            .replace('{0}', String(totalArchCount))
            .replace('{1}', fmtMbChip(totalArchMb))
            .replace('{2}', helpers.archiveScriptPath)
        : `${totalArchCount} (${fmtMbChip(totalArchMb)}) · ${helpers.archiveScriptPath}`
      : undefined;
  return {
    ...base,
    ...helpers,
    wbB: formatArchiveBatchChoices(recentBatches),
    ...(extraChip ? { chipText: extraChip, clipPath: helpers.archiveScriptPath } : {}),
    ...buildWorkbenchLabelsPayload(labels),
  };
}

export async function runArchiveAndRestartStep({
  upd,
  arch,
  action,
  base,
  scan,
  convDir,
  archiveDir,
  subagentHours,
  rawInput,
  reqLang,
  _testOverrides,
  checkActiveHostIdleState,
  snapshotUsageBeforeArchive,
  readStorageGuardState,
  getAutoArchiveOnExitSetting,
  resolveCdpQuitTarget,
  scheduleOfflineArchiveTaskAndAwaitClaim,
}) {
  let forceOnlineDueToBusy = false;
  if (_testOverrides?.forceBusy !== true) {
    const idleState = await checkActiveHostIdleState(upd, _testOverrides);
    if (!idleState?.idle) {
      if (shouldPreferOnlineFallbackWhenBusy(_testOverrides)) {
        forceOnlineDueToBusy = true;
      } else {
        return {
          ok: false,
          action,
          code: 'HOST_BUSY',
          error: getStorageMessage('hostBusyArchive', reqLang),
          idleState,
        };
      }
    }
  }

  const snapRes =
    scan.archivableSubagents?.length > 0 && !_testOverrides?.skipUsageSnapshot
      ? await snapshotUsageBeforeArchive(upd, scan.archivableSubagents, { maxFetch: 24, timeoutMs: 6000 }).catch(
          () => ({ fetched: 0, flushed: false })
        )
      : { fetched: 0, flushed: true };
  upd.telemetry.flushUsageDiskCache();

  const buildOnlineFallbackArgs = () => ({
    upd,
    arch,
    convDir,
    archiveDir,
    includeBrain: rawInput?.includeBrain !== false,
    mode: 'subagents',
    subagentMaxAgeHours: subagentHours,
    lang: reqLang,
    guardState: readStorageGuardState(upd),
    autoArchiveOnExit: getAutoArchiveOnExitSetting(upd),
    snapshottedUsageCount: snapRes.fetched || 0,
    _testOverrides,
  });

  if (forceOnlineDueToBusy) {
    return executeOnlineArchiveAndRefresh(buildOnlineFallbackArgs());
  }

  const cdp = upd.getCdp();
  let host = null;
  if (typeof _testOverrides?.detectHost === 'function') {
    host = await _testOverrides.detectHost();
  } else if (typeof cdp?.detectRunningAntigravityHost === 'function') {
    try { host = await cdp.detectRunningAntigravityHost(); } catch {}
  }

  const cdpTarget = resolveCdpQuitTarget(upd, _testOverrides);
  const spawnRes = await scheduleOfflineArchiveTaskAndAwaitClaim(
    upd,
    arch,
    {
      action: 'archive-and-restart',
      convDir,
      archiveDir,
      hostPid: host?.pid || 0,
      ownDaemonPid: process.pid,
      cdpPort: cdpTarget.cdpPort,
      cdpBrowserWsPath: cdpTarget.cdpBrowserWsPath,
      exePath: host?.exePath || '',
      gracefulQuit: true,
      relaunch: true,
      includeBrain: rawInput?.includeBrain !== false,
      mode: 'subagents',
      subagentMaxAgeHours: subagentHours,
      settleMs: 4000,
      lang: reqLang,
    },
    _testOverrides
  );

  if (spawnRes?.fallbackOnline) {
    return executeOnlineArchiveAndRefresh(buildOnlineFallbackArgs());
  }
  if (spawnRes?.spawned) {
    upd._autoArchiveExitRan = true;
    if (!_testOverrides) upd._archiveScheduledAt = Date.now();
  }
  upd.invalidateStorageHealthCache();
  return {
    ...base,
    ok: Boolean(spawnRes?.spawned),
    ...(spawnRes?.spawned
      ? {}
      : {
          code: spawnRes?.code || 'SPAWN_FAILED',
          error: spawnRes?.error || 'Failed to launch detached archive task',
          ...(spawnRes?.watcherRequired ? { watcherRequired: true } : {}),
        }),
    scheduled: Boolean(spawnRes?.spawned),
    method: spawnRes?.method || 'custom',
    snapshottedUsageCount: snapRes.fetched || 0,
  };
}
