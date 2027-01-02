// Obsidian Prism 存储健康体检、目录索引信号融合与离线归档调度引擎（Tier 1，无原型 Mixin，由 UpdateStorageSubsystem 组合调用）
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as conversationArchive from '../../sidecars/daemon/conversation-archive.mjs';
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import { GUID_RE, resolvePortFileCandidates, discoverActivePort } from './constants.mjs';
import { assertNotSymlinkSync, writeFileAtomicSync } from './fs-atomic.mjs';
import { resolveUsageScopeKey, hasRealUsageRecord, evalRendererRpcOnEntry } from './telemetry-scope.mjs';
import {
  resolveWatcherPidFilePath,
  resolveWatcherExePath,
  resolveUsableOneShotWatcherExe,
  isLocalWatcherAlive,
  isWindowsHostSidecarJobObject,
  attachWatcherFastFailMonitor,
} from './online-archive-fallback.mjs';
import {
  getCachedStorageHealthIfFresh,
  recordStorageHealthCache,
  runPrepareRestoreStep,
  syncCatalogIndexForStorageAction,
  collectStorageMemoryStats,
  runStorageDetailStep,
  runPrepareArchiveStep,
  runArchiveAndRestartStep,
} from './storage-guard-action-steps.mjs';
export {
  resolveWatcherPidFilePath,
  resolveWatcherExePath,
  resolveUsableOneShotWatcherExe,
  isLocalWatcherAlive,
  isWindowsHostSidecarJobObject,
};
import serviceLocale from '../utils/service-locale.cjs';
import storageMessages from '../utils/service-messages-storage.cjs';

const { resolveServiceLocale } = serviceLocale;
const { getStorageMessage } = storageMessages;

const lazyMod = (load) => { let m, p; return () => m ? Promise.resolve(m) : (p ||= load().then((x) => (m = x), (e) => { p = null; throw e; })); };
const loadRendererRpcAdapter = lazyMod(() => import('../../vendor/pulse-dashboard/sidecars/panel/renderer-rpc-adapter.mjs'));
const loadBrainArchive = lazyMod(() => import('../../sidecars/daemon/brain-archive.mjs'));
const loadGoMemLimitService = lazyMod(() => import('../../sidecars/daemon/gomemlimit-service.mjs'));

function resolveGuardActionLang(upd, rawInput = null) {
  return resolveServiceLocale({
    lang: rawInput && typeof rawInput === 'object' ? (rawInput.lang || rawInput.locale) : '',
    getConfig: () => upd?.getCdp?.()?.readConfig?.(),
  }, 'en');
}

export function getAutoArchiveOnExitSetting(upd) {
  try {
    const cfg = upd.getCdp()?.readConfig?.();
    return cfg?.autoArchiveOnExit === true;
  } catch {
    return false;
  }
}

export function readStorageGuardState(upd) {
  try {
    const file = upd._storageGuardStateFile;
    if (!file || !fs.existsSync(file)) return { snoozeUntilMs: 0, firstPromptShownAt: 0 };
    const st = assertNotSymlinkSync(file, 'storage guard state');
    if (!st || !st.isFile() || st.size > 65536) return { snoozeUntilMs: 0, firstPromptShownAt: 0 };
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      snoozeUntilMs: Math.max(0, Number(parsed?.snoozeUntilMs || 0) || 0),
      firstPromptShownAt: Math.max(0, Number(parsed?.firstPromptShownAt || 0) || 0),
    };
  } catch {
    return { snoozeUntilMs: 0, firstPromptShownAt: 0 };
  }
}

export function writeStorageGuardState(upd, patch = {}) {
  try {
    const file = upd._storageGuardStateFile;
    if (!file) return null;
    const cur = readStorageGuardState(upd);
    const next = {
      schema: 1,
      snoozeUntilMs: patch.snoozeUntilMs !== undefined ? Math.max(0, Number(patch.snoozeUntilMs) || 0) : cur.snoozeUntilMs,
      firstPromptShownAt: patch.firstPromptShownAt !== undefined ? Math.max(0, Number(patch.firstPromptShownAt) || 0) : cur.firstPromptShownAt,
      updatedAt: new Date().toISOString(),
    };
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeFileAtomicSync(file, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
    return next;
  } catch {
    return null;
  }
}

export function rememberVisibleMainIds(upd, ids = []) {
  if (!Array.isArray(ids) || ids.length === 0) return;
  if (!upd._lastVisibleMainIds) upd._lastVisibleMainIds = new Set();
  for (const raw of ids) {
    const id = String(raw || '').trim().toLowerCase();
    if (!GUID_RE.test(id)) continue;
    upd._lastVisibleMainIds.delete(id);
    upd._lastVisibleMainIds.add(id);
    while (upd._lastVisibleMainIds.size > 512) {
      upd._lastVisibleMainIds.delete(upd._lastVisibleMainIds.values().next().value);
    }
  }
}

function collectBaseArchiveExtraSignals(upd, visibleMainIds = [], extraSubagents = null) {
  const discoveredSubagents = new Map();
  const localSubs = upd.telemetry?.getDiscoveredSubagents?.('local');
  if (localSubs instanceof Map) {
    for (const [cid, info] of localSubs.entries()) {
      if (GUID_RE.test(cid)) discoveredSubagents.set(cid.toLowerCase(), info || {});
    }
  }
  if (Array.isArray(extraSubagents)) {
    for (const raw of extraSubagents) {
      const cid = String(typeof raw === 'string' ? raw : raw?.id || raw?.cascadeId || '').trim().toLowerCase();
      if (!GUID_RE.test(cid)) continue;
      const pid = String(typeof raw === 'object' && raw ? raw.parentId || raw.parentConversationId || '' : '').trim().toLowerCase();
      if (!discoveredSubagents.has(cid)) {
        discoveredSubagents.set(cid, GUID_RE.test(pid) && pid !== cid ? { parentId: pid } : {});
      } else if (GUID_RE.test(pid) && pid !== cid && !discoveredSubagents.get(cid)?.parentId) {
        discoveredSubagents.set(cid, { ...discoveredSubagents.get(cid), parentId: pid });
      }
    }
  }
  try {
    const storeSessions = upd.telemetry?.getStoreSessions?.();
    if (storeSessions instanceof Map) {
      for (const [parentId, ent] of storeSessions.entries()) {
        const delegated = Array.isArray(ent?.data?.delegatedConversations)
          ? ent.data.delegatedConversations
          : Array.isArray(ent?.delegatedConversations) ? ent.delegatedConversations : null;
        if (!delegated) continue;
        for (const rawChild of delegated) {
          const cid = String(typeof rawChild === 'string' ? rawChild : rawChild?.id || rawChild?.cascadeId || '').trim().toLowerCase();
          if (GUID_RE.test(cid) && cid !== String(parentId || '').toLowerCase() && !discoveredSubagents.has(cid)) {
            discoveredSubagents.set(cid, { parentId: String(parentId || '').toLowerCase() });
          }
        }
      }
    }
  } catch {}
  const protectedMainIds = new Set();
  if (upd._lastVisibleMainIds instanceof Set) {
    for (const id of upd._lastVisibleMainIds) { if (GUID_RE.test(id)) protectedMainIds.add(id); }
  }
  for (const raw of Array.isArray(visibleMainIds) ? visibleMainIds : []) {
    const id = String(raw || '').trim().toLowerCase();
    if (GUID_RE.test(id)) protectedMainIds.add(id);
  }
  return { discoveredSubagents, protectedMainIds };
}

function readChapterTitleIdsSync(convDir) {
  const chapterTitleIds = new Set();
  try {
    const chapDir = path.join(path.dirname(path.resolve(convDir)), 'chapter_titles');
    if (fs.existsSync(chapDir)) {
      const st = fs.lstatSync(chapDir);
      if (!st.isSymbolicLink() && st.isDirectory()) {
        for (const d of fs.readdirSync(chapDir, { withFileTypes: true })) {
          if (d.isSymbolicLink() || !d.isFile()) continue;
          const stem = d.name.replace(/\.[^.]+$/, '').toLowerCase();
          if (GUID_RE.test(stem)) chapterTitleIds.add(stem);
        }
      }
    }
  } catch {}
  return chapterTitleIds;
}

async function readChapterTitleIdsAsync(upd, convDir) {
  const chapDir = path.join(path.dirname(path.resolve(convDir)), 'chapter_titles');
  try {
    const st = await fs.promises.lstat(chapDir);
    if (st.isSymbolicLink() || !st.isDirectory()) return new Set();
    if (upd?._chapCache?.dir === chapDir && upd._chapCache.mtimeMs === st.mtimeMs) return upd._chapCache.ids;
    const run = async () => {
      const ids = new Set();
      for (const d of await fs.promises.readdir(chapDir, { withFileTypes: true })) {
        if (d.isSymbolicLink() || !d.isFile()) continue;
        const stem = d.name.replace(/\.[^.]+$/, '').toLowerCase();
        if (GUID_RE.test(stem)) ids.add(stem);
      }
      if (upd && typeof upd === 'object') upd._chapCache = { dir: chapDir, mtimeMs: st.mtimeMs, ids };
      return ids;
    };
    if (!upd || typeof upd !== 'object') return await run();
    if (!upd._chapInFlight) {
      upd._chapInFlight = run().finally(() => { upd._chapInFlight = null; });
    }
    return await upd._chapInFlight;
  } catch { return new Set(); }
}

export function collectArchiveExtraSignals(upd, convDir, visibleMainIds = [], extraSubagents = null) {
  return { ...collectBaseArchiveExtraSignals(upd, visibleMainIds, extraSubagents), chapterTitleIds: readChapterTitleIdsSync(convDir) };
}

async function collectArchiveExtraSignalsAsync(upd, convDir, visibleMainIds = [], extraSubagents = null) {
  return { ...collectBaseArchiveExtraSignals(upd, visibleMainIds, extraSubagents), chapterTitleIds: await readChapterTitleIdsAsync(upd, convDir) };
}

export function flushCatalogIndexFromMemory(upd, arch, convDir, archiveDir) {
  try {
    const mod = arch || conversationArchive;
    const warmSums = upd.telemetry?.getWarmReaderSummaries?.() || {};
    const extraSignals = collectArchiveExtraSignals(upd, convDir, []);
    const hasWarm =
      Object.keys(warmSums).length > 0 ||
      extraSignals.discoveredSubagents.size > 0 ||
      extraSignals.protectedMainIds.size > 0;
    if (hasWarm) {
      mod.saveCatalogIndex(archiveDir, warmSums, { mergeExisting: true, extraSignals });
      return true;
    }
  } catch {}
  return false;
}

export async function checkActiveHostIdleState(upd, _testOverrides = null) {
  if (typeof _testOverrides?.checkIdle === 'function') {
    return _testOverrides.checkIdle();
  }
  const localEntries = [];
  for (const entry of upd.getSessions().values()) {
    if (!entry || entry.session?.closed) continue;
    if (resolveUsageScopeKey({ entry }) === 'local') localEntries.push(entry);
  }
  if (localEntries.length === 0) {
    return { idle: true, runningCount: 0, domBusy: false, reason: 'no-active-local-window' };
  }
  for (const entry of localEntries) {
    try {
      const val = await evalRendererRpcOnEntry(entry, 'CheckHostIdleState', {}, 4000, { useSend: true });
      if (val && val.ok === true && val.data && typeof val.data.idle === 'boolean') {
        if (val.data.idle === false) {
          return val.data;
        }
        continue;
      }
      return { idle: false, runningCount: 0, domBusy: false, reason: 'probe-unverified' };
    } catch {
      return { idle: false, runningCount: 0, domBusy: false, reason: 'probe-failed' };
    }
  }
  return { idle: true, runningCount: 0, domBusy: false, reason: 'idle' };
}

export async function snapshotUsageBeforeArchive(upd, candidateItems = [], { maxFetch = 24, timeoutMs = 8000 } = {}) {
  if (!Array.isArray(candidateItems) || candidateItems.length === 0) return { fetched: 0, flushed: false };
  const tel = upd.telemetry;
  const diskCache = tel.getUsageDiskCacheScope('local', false);
  const missing = [];
  for (const it of candidateItems) {
    const id = String(typeof it === 'string' ? it : it?.id || '').trim().toLowerCase();
    if (!GUID_RE.test(id)) continue;
    const hit = diskCache.get(id);
    if (hit?.record && hasRealUsageRecord(hit.record)) continue;
    const dbEntry = Array.isArray(it?.files) ? it.files.find((f) => f && f.suffix === 'db') : null;
    const lmSec = Number(it?.mtimeMs || 0) > 0 ? Math.floor(Number(it.mtimeMs) / 1000) : 0;
    const dbMtimeSec = Number(it?.dbMtimeMs || 0) > 0 ? Math.floor(Number(it.dbMtimeMs) / 1000) : lmSec;
    const dbSize = Math.max(0, Number(dbEntry?.bytes || 0) || 0);
    missing.push({
      id,
      stepCount: Number(it?.stepCount || 0) || 0,
      lastModifiedSec: lmSec,
      ...(dbMtimeSec > 0 ? { dbMtimeSec } : {}),
      ...(dbSize > 0 ? { dbSize } : {}),
      subagent: true,
      ...(it?.parentId ? { parentId: it.parentId } : {}),
    });
    if (missing.length >= maxFetch) break;
  }
  if (missing.length === 0) {
    tel.flushUsageDiskCache();
    return { fetched: 0, flushed: true };
  }
  let fetched = 0;
  const deadline = Date.now() + Math.max(1000, timeoutMs);
  for (let i = 0; i < missing.length && Date.now() < deadline; i += 6) {
    const slice = missing.slice(i, i + 6);
    try {
      const res = await tel.fetchUsageRollupBatch(slice, { action: 'fetch-batch', scopeKey: 'local' });
      if (res?.ok && Array.isArray(res.records)) {
        fetched += res.records.filter((r) => r && r.mode !== 'error').length;
      }
    } catch {
      break;
    }
  }
  await tel.waitPendingUsageFlush?.();
  tel.flushUsageDiskCache();
  return { fetched, flushed: true };
}

export function scheduleOfflineArchiveTask(upd, arch, taskPayload, _testOverrides = null) {
  const payload = {
    ...taskPayload,
    ownDaemonPid: Number.isInteger(Number(taskPayload?.ownDaemonPid)) && Number(taskPayload.ownDaemonPid) > 0 ? Number(taskPayload.ownDaemonPid) : process.pid,
    ...(upd?.rootDir ? { pluginDir: upd.rootDir } : {}),
  };
  if (isLocalWatcherAlive(_testOverrides)) {
    try {
      const handed = arch.writePendingArchiveTask(payload.archiveDir, payload);
      arch.writeActiveArchiveTask(payload.archiveDir, { action: payload.action, pid: 0, handoff: true, id: handed.payload.id });
      return { spawned: true, method: 'watcher-handoff', taskId: handed.payload.id, pendingFile: handed.filePath };
    } catch (err) {
      return { spawned: false, code: 'WATCHER_HANDOFF_FAILED', error: sanitizeSecretText(err?.message || err), method: 'watcher-handoff' };
    }
  }
  if (payload.gracefulQuit && typeof _testOverrides?.spawnHook !== 'function' && isWindowsHostSidecarJobObject(_testOverrides)) {
    const watcherExe = resolveUsableOneShotWatcherExe(_testOverrides);
    if (watcherExe) {
      let handed = null;
      try {
        handed = arch.writePendingArchiveTask(payload.archiveDir, payload);
        arch.writeActiveArchiveTask(payload.archiveDir, { action: payload.action, pid: 0, handoff: true, id: handed.payload.id });
        const args = ['--once-archive', '--archive-dir', path.resolve(payload.archiveDir)];
        if (payload.pluginDir) args.push('--plugin-dir', path.resolve(payload.pluginDir));
        const spawnFn = typeof _testOverrides?.spawnFn === 'function' ? _testOverrides.spawnFn : spawn;
        const child = spawnFn(watcherExe, args, { cwd: path.dirname(watcherExe), detached: true, stdio: 'ignore', windowsHide: true });
        if (!child) throw new Error('spawn returned null');
        if (typeof child.on === 'function') child.on('error', () => {});
        if (typeof child.unref === 'function') child.unref();
        const resObj = { spawned: true, method: 'watcher-oneshot-handoff', taskId: handed.payload.id, pendingFile: handed.filePath, watcherExe, pid: child.pid || null };
        Object.defineProperty(resObj, '_child', { value: child, enumerable: false });
        return resObj;
      } catch {
        try { if (handed?.filePath && fs.existsSync(handed.filePath)) fs.unlinkSync(handed.filePath); } catch {}
        if (handed) try { arch.clearActiveArchiveTask?.(payload.archiveDir); } catch {}
      }
    }
    const reqLang = resolveGuardActionLang(upd, { lang: payload.lang });
    return { spawned: false, code: 'WATCHER_REQUIRED_WIN32_SIDECAR', method: 'watcher-required', watcherRequired: true, error: getStorageMessage('watcherRequiredWin32Sidecar', reqLang) };
  }
  const scriptPath = path.join(upd.rootDir, 'sidecars', 'daemon', 'conversation-archive.mjs');
  return arch.spawnDetachedArchiveTask(payload, { scriptPath, spawnHook: _testOverrides?.spawnHook, disableWmiBreakaway: Boolean(_testOverrides?.disableWmiBreakaway) });
}

export async function scheduleOfflineArchiveTaskAndAwaitClaim(upd, arch, taskPayload, _testOverrides = null) {
  const res = scheduleOfflineArchiveTask(upd, arch, taskPayload, _testOverrides);
  if (!res?.spawned) return res?.code === 'WATCHER_REQUIRED_WIN32_SIDECAR' ? { ...res, fallbackOnline: true } : res;
  if (res.method !== 'watcher-handoff' && res.method !== 'watcher-oneshot-handoff') return res;
  const shouldVerifyClaim = res.method === 'watcher-oneshot-handoff' && Boolean(res._child) || !_testOverrides || _testOverrides.verifyWatcherClaim === true || Number.isFinite(_testOverrides.watcherClaimTimeoutMs) || typeof _testOverrides.onPendingWritten === 'function';
  if (!shouldVerifyClaim || _testOverrides?.verifyWatcherClaim === false) return res;
  const mon = res.method === 'watcher-oneshot-handoff' && res._child ? attachWatcherFastFailMonitor(res._child) : null;
  try {
    const { awaitWatcherHandoffClaim } = await loadBrainArchive();
    const claim = await awaitWatcherHandoffClaim({
      arch, archiveDir: taskPayload.archiveDir, taskId: res.taskId, pendingFile: res.pendingFile,
      timeoutMs: _testOverrides?.watcherClaimTimeoutMs ?? 6500, pollMs: _testOverrides?.watcherClaimPollMs ?? 100,
      lang: resolveGuardActionLang(upd, { lang: taskPayload.lang }), onPendingWritten: _testOverrides?.onPendingWritten || null,
      shouldAbort: mon?.shouldAbort || null,
    });
    if (claim.claimed) return { ...res, claimed: true };
    return { ...res, spawned: false, ok: false, claimed: false, code: claim.code, error: claim.error, ...(claim.aborted ? { fallbackOnline: true, fastFailed: true } : {}) };
  } finally { mon?.cleanup?.(); }
}

export function resolveCdpQuitTarget(upd, _testOverrides = null) {
  if (_testOverrides?.cdpPort !== undefined) {
    return {
      cdpPort: Number(_testOverrides.cdpPort) || 0,
      cdpBrowserWsPath: String(_testOverrides.cdpBrowserWsPath || '').trim(),
    };
  }
  if (_testOverrides) {
    return { cdpPort: 0, cdpBrowserWsPath: '' };
  }
  const verifiedPort = Number(upd.getBrowserPort()) || 0;
  const overridePort = upd.getOverridePort();
  const portFile = upd.getPortFile();
  const rawPort = overridePort || verifiedPort || discoverActivePort(overridePort, portFile) || 0;
  const cdpPort = Number.isInteger(Number(rawPort)) && Number(rawPort) > 0 && Number(rawPort) <= 65535 ? Number(rawPort) : 0;
  let cdpBrowserWsPath = '';
  if (cdpPort > 0 && !overridePort) {
    const files = portFile ? [portFile] : resolvePortFileCandidates();
    for (const file of files) {
      try {
        const st = fs.lstatSync(file);
        if (st.isSymbolicLink() || !st.isFile() || st.size > 2048) continue;
        const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
        const filePort = parseInt(String(lines[0] || '').trim(), 10);
        const wsPath = String(lines[1] || '').trim();
        if (filePort === cdpPort && wsPath.startsWith('/devtools/browser/') && !/[\r\n\s]/.test(wsPath)) {
          cdpBrowserWsPath = wsPath;
          break;
        }
      } catch {}
    }
  }
  return { cdpPort, cdpBrowserWsPath };
}

export function tryClaimArchiveInFlight(upd, archiveDir, reqLang = 'en', _testOverrides = null) {
  const diskActiveLock =
    typeof conversationArchive.inspectActiveArchiveTask === 'function'
      ? conversationArchive.inspectActiveArchiveTask(archiveDir, _testOverrides?.activeLockCheckOpts || _testOverrides || {})
      : { active: false };
  if (
    upd._archiveActionInFlight ||
    diskActiveLock.active ||
    (!_testOverrides && upd._archiveScheduledAt > 0 && Date.now() - upd._archiveScheduledAt < 15000)
  ) {
    return { claimed: false, errorResult: { ok: false, code: 'ARCHIVE_IN_PROGRESS', error: getStorageMessage('archiveInProgress', reqLang) } };
  }
  upd._archiveActionInFlight = true;
  return { claimed: true, errorResult: null };
}

export function resolveValidatedArchiveBatch(batches, rawInput, { reqLang = 'en', requireNonEmpty = false } = {}) {
  const list = Array.isArray(batches) ? batches : [];
  if (requireNonEmpty && list.length === 0) {
    return { ok: false, batch: null, errorResult: { ok: false, code: 'NO_BATCH', error: getStorageMessage('noArchiveBatch', reqLang), batches: [] } };
  }
  const rawBatch =
    typeof rawInput?.batchName === 'string' && rawInput.batchName.trim()
      ? rawInput.batchName.trim()
      : typeof rawInput?.batch === 'string' && rawInput.batch.trim() ? rawInput.batch.trim() : 'latest';
  let validatedBatch = 'latest';
  try {
    validatedBatch = conversationArchive.validateBatchSelector(rawBatch || 'latest');
  } catch (err) {
    return { ok: false, batch: null, errorResult: { ok: false, code: 'INVALID_BATCH', error: sanitizeSecretText(err?.message || 'invalid_batch'), batches: list } };
  }
  const matched = validatedBatch === 'latest' ? list[0] || null : list.find((b) => b.batchName === validatedBatch) || null;
  if (!matched) {
    return { ok: false, batch: null, errorResult: { ok: false, code: 'BATCH_NOT_FOUND', error: 'batch_not_found', batches: list } };
  }
  return { ok: true, batch: matched, errorResult: null };
}

export async function handleStorageAction(upd, action, _testOverrides = null, rawInput = {}) {
  let acquiredArchiveLock = false;
  const reqLang = resolveGuardActionLang(upd, rawInput);
  if (action === 'archive-and-restart') {
    if (rawInput?.confirm !== true) {
      return { ok: false, action, error: 'confirmation_required' };
    }
    const lockCheckArchiveDir = _testOverrides?.archiveDir || conversationArchive.getDefaultArchiveDir();
    const lockClaim = tryClaimArchiveInFlight(upd, lockCheckArchiveDir, reqLang, _testOverrides);
    if (!lockClaim.claimed) {
      return { ...lockClaim.errorResult, action };
    }
    acquiredArchiveLock = true;
  }

  try {
    const arch = conversationArchive;
    const now = Number.isFinite(_testOverrides?.now) ? _testOverrides.now : Date.now();
    const forceFresh = Boolean(rawInput?.force);
    const labels = typeof arch.getStorageWorkbenchLabels === 'function' ? arch.getStorageWorkbenchLabels(reqLang) : null;
    const convDir = _testOverrides?.convDir || arch.getDefaultConversationsDir();
    const archiveDir = _testOverrides?.archiveDir || arch.getDefaultArchiveDir();

    let convDirMtimeMs = 0;
    try { convDirMtimeMs = (await fs.promises.stat(convDir)).mtimeMs || 0; } catch {}

    const cachedHealth = getCachedStorageHealthIfFresh(upd, { action, forceFresh, convDirMtimeMs, now });
    if (cachedHealth) return cachedHealth;

    if (action === 'prepare-restore') {
      const stepRes = await runPrepareRestoreStep({
        upd, arch, action, archiveDir, rawInput, reqLang, labels, resolveValidatedArchiveBatch,
      });
      return stepRes;
    }

    await syncCatalogIndexForStorageAction({
      upd, arch, convDir, archiveDir, action, forceFresh, rawInput, now,
      collectArchiveExtraSignalsAsync, rememberVisibleMainIds, loadRendererRpcAdapter,
    });

    const { lsMemoryMb, prefetchedAgyFamilyStats } = await collectStorageMemoryStats({ arch, _testOverrides });
    const subagentHours = Number.isFinite(Number(rawInput?.subagentMaxAgeHours))
      ? Number(rawInput.subagentMaxAgeHours)
      : arch.AUTO_ARCHIVE_SUBAGENT_MAX_AGE_HOURS;
    const scanArgs = { convDir, archiveDir, summaries: null, subagentMaxAgeHours: subagentHours, lsMemoryMb, now };
    const scan = typeof arch.scanConversationStorageAsync === 'function'
      ? await arch.scanConversationStorageAsync(scanArgs)
      : (await arch.awaitCatalogIndexQueueAsync?.(archiveDir), arch.scanConversationStorage(scanArgs));
    const batches = typeof arch.listArchiveBatchesAsync === 'function'
      ? await arch.listArchiveBatchesAsync(archiveDir)
      : arch.listArchiveBatches(archiveDir);
    const recentBatches = batches.slice(0, 12);

    const cachedBrain =
      action === 'archive-and-restart' && !forceFresh && upd._storageHealthCache && now - (upd._storageHealthAt || 0) < 120000
        ? { brainMb: upd._storageHealthCache.brainMb, brainCount: upd._storageHealthCache.brainCount }
        : null;
    const [{ collectStorageHealthExtrasAsync, buildStorageHealthBase }, { getGoMemLimitStatus }] = await Promise.all([
      loadBrainArchive(),
      loadGoMemLimitService(),
    ]);
    const extras = await collectStorageHealthExtrasAsync({
      convDir, scanTotalMb: scan.totalMb, lsMemoryMb: scan.lsMemoryMb, _testOverrides, cachedBrain,
      getAgyFamilyMemoryStats: prefetchedAgyFamilyStats ? async () => prefetchedAgyFamilyStats : arch.getAgyFamilyMemoryStatsAsync,
      getGoMemLimitStatusFn: getGoMemLimitStatus,
    });
    const base = buildStorageHealthBase({
      action, scan, extras, batches, recentBatches,
      lastArchiveResult: arch.readLastArchiveResult(archiveDir),
      guardState: readStorageGuardState(upd),
      autoArchiveOnExit: getAutoArchiveOnExitSetting(upd),
    });

    if (action === 'storage-detail') {
      return runStorageDetailStep({ arch, base, scan, subagentHours, recentBatches, labels, reqLang });
    }
    if (action === 'prepare-archive') {
      const stepRes = await runPrepareArchiveStep({
        upd, arch, action, base, scan, archiveDir, subagentHours, recentBatches, rawInput, reqLang, labels,
        _testOverrides, snapshotUsageBeforeArchive,
      });
      return stepRes;
    }
    if (action === 'archive-and-restart') {
      const stepRes = await runArchiveAndRestartStep({
        upd, arch, action, base, scan, convDir, archiveDir, subagentHours, rawInput, reqLang, _testOverrides,
        checkActiveHostIdleState, snapshotUsageBeforeArchive, readStorageGuardState, getAutoArchiveOnExitSetting,
        resolveCdpQuitTarget, scheduleOfflineArchiveTaskAndAwaitClaim,
      });
      return stepRes;
    }
    return recordStorageHealthCache(upd, { base, convDirMtimeMs, now });
  } catch (err) {
    return { ok: false, action, error: sanitizeSecretText(err?.message || err) };
  } finally {
    if (acquiredArchiveLock) {
      upd._archiveActionInFlight = false;
    }
  }
}
