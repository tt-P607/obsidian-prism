// Obsidian Prism 遥测服务懒加载、闲置释放与 4MB LRU 磁盘缓存引擎（无原型 Mixin，供 TelemetrySubsystem 组合调用）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readUsageSnapshot, mergeRecoveredUsage } from './telemetry-cache-reader.mjs';
import {
  resolveUsageWalPath, computePayloadDigestHex, isUsageCacheEntryEqual,
  buildUsageDiskCachePayload, buildUsageDiskCacheSerialized,
  markUsageCacheDirtyKey, resetUsageDirtyTracking, restoreUsageDirtyKeys, takeUsageDirtyBatch,
  initUsageWalStats, ensureUsageWalStatsSync, buildUsageWalBatchBuffer, shouldUseWalAppend,
  recordUsageWalAppend, recordUsageSnapshotCompact,
  appendWalSync, appendWalAsync, clearWalAsync, writeSnapshotCompactSync, recoverLatestCompactAsync,
} from './telemetry-cache-wal.mjs';
import {
  GUID_RE, RPC_ROUTE_STORAGE, USAGE_CACHE_MAX_SCOPES, resolveUsageCachePath, discoverActivePort,
} from './constants.mjs';
export { buildUsageDiskCacheSerialized };
import { assertNotSymlinkSync, assertNotSymlinkAsync, writeFileAtomicSync, writeFileAtomicAsync } from './fs-atomic.mjs';
import { normalizeUsageScopeKey, resolveUsageScopeKey, sanitizeUsageRecord, hasRealUsageRecord } from './telemetry-scope.mjs';
import { hasAnyLocalConversationFile, resolveParentRefWorkspace, resolveLocalTranscriptPath, analyzeLocalTranscriptForUsage } from './telemetry-rollup-helpers.mjs';
import { clearTranscriptCursorCache } from './transcript-incremental-cursor.mjs';

const require = createRequire(import.meta.url);
const { resolveTrustedWindowsGeminiRootJunction } = require('../utils/fs-safe.cjs');
const ACTIVE_WINDOW_TELEMETRY_GRACE_MS = 300_000;
const LIVE_USAGE_COALESCE_MS = 3500;
const LIVE_USAGE_PENDING_CAP = 64;
let cachedUsageCore = null;

function loadUsageCore(tel) {
  if (tel?._usageCore && typeof tel._usageCore.analyzeTrajectoryForUsage === 'function') return tel._usageCore;
  if (tel?._rootDir) {
    try { return require(path.join(tel._rootDir, 'usage-core.js')); } catch {}
  }
  return (cachedUsageCore ||= require('../../usage-core.js'));
}

function toLiveEpochSec(v) {
  if (v === undefined || v === null || v === '') return 0;
  if (typeof v === 'number' || typeof v === 'bigint') {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.floor(n > 1e11 ? n / 1000 : n) : 0;
  }
  if (typeof v === 'string') {
    const ms = Date.parse(v);
    if (Number.isFinite(ms) && ms > 0) return Math.floor(ms / 1000);
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.floor(n > 1e11 ? n / 1000 : n) : 0;
  }
  if (typeof v === 'object' && v.seconds !== undefined) {
    const s = Number(v.seconds || 0);
    return Number.isFinite(s) && s > 0 ? Math.floor(s) : 0;
  }
  return 0;
}

function summarizeUsageDays(record) {
  let total = 0, calls = 0;
  const dayTotals = new Map();
  const days = record?.days;
  if (days && typeof days === 'object' && !Array.isArray(days)) {
    for (const dk of Object.keys(days)) {
      const d = days[dk];
      if (!d || typeof d !== 'object') continue;
      const dt = Number(d.total || d.tokens || 0) || 0;
      const dc = Number(d.calls || 0) || 0;
      if (dt > 0) dayTotals.set(dk, dt);
      total += dt;
      calls += dc;
    }
  }
  return { total, calls, dayTotals };
}

function buildLiveUsageSummary(raw, summary) {
  const steps = Array.isArray(raw?.trajectory?.steps) ? raw.trajectory.steps : [];
  const gms = Array.isArray(raw?.trajectory?.generatorMetadata) ? raw.trajectory.generatorMetadata : [];
  let firstStepSec = 0, lastStepSec = 0, lastGmSec = 0;
  for (let i = 0; i < steps.length; i += 1) {
    const sec = toLiveEpochSec(steps[i]?.metadata?.createdAt || steps[i]?.createdAt);
    if (sec > 0) { firstStepSec = sec; break; }
  }
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const m = steps[i]?.metadata;
    const sec = toLiveEpochSec(m?.completedAt || m?.createdAt || steps[i]?.createdAt);
    if (sec > 0) { lastStepSec = sec; break; }
  }
  for (let i = gms.length - 1; i >= 0; i -= 1) {
    const val = gms[i]?.metadata?.value || gms[i]?.chatModel;
    const sec = toLiveEpochSec(val?.chatStartMetadata?.createdAt);
    if (sec > 0) { lastGmSec = sec; break; }
  }
  const sumModSec = toLiveEpochSec(summary?.lastModifiedSec || summary?.lastModifiedTime || summary?.modifiedAt || summary?.updatedAt);
  const sumCreSec = toLiveEpochSec(summary?.createdSec || summary?.createdTime || summary?.createdAt);
  const isForkSliced = Boolean(raw?.trajectory?._forkSliced === true);
  const stepCount = isForkSliced
    ? Math.max(0, Number(raw?.numTotalSteps || 0), steps.length)
    : Math.max(0, Number(summary?.stepCount || 0), Number(raw?.numTotalSteps || 0), steps.length);
  const lastModifiedSec = Math.max(sumModSec, lastStepSec, lastGmSec) || Math.floor(Date.now() / 1000);
  const createdSec = firstStepSec || sumCreSec || toLiveEpochSec(raw?.trajectory?.metadata?.createdAt) || lastModifiedSec;
  const enrichedSummary = {
    ...(summary && typeof summary === 'object' ? summary : {}),
    stepCount,
    lastModifiedSec,
    lastModifiedTime: { seconds: lastModifiedSec },
    ...(createdSec > 0 ? { createdTime: { seconds: createdSec } } : {}),
  };
  return { enrichedSummary, stepCount, lastModifiedSec };
}

function resolveLiveSnapshotScope(tel, snap) {
  if (snap?.entry) {
    const entryScope = normalizeUsageScopeKey(tel.resolveEntryScopeKey?.(snap.entry) || snap.scopeKey || '');
    if (entryScope && entryScope !== 'local') return entryScope;
    return snap.entry._usageScopeVerified === true ? 'local' : '';
  }
  return normalizeUsageScopeKey(snap?.scopeKey || '') || 'local';
}

const HEAVY_TX_SIG_CAP = 128;

export async function refreshHeavyLocalTranscriptUsage(tel, id, safeScope, snap, isForkSliced = false) {
  if (!tel || safeScope !== 'local' || !GUID_RE.test(id) || tel.isDisabled?.()) return false;
  const lowId = id.toLowerCase(), epoch = (tel._heavyTxEpoch || 0);
  const alive = () => epoch === (tel._heavyTxEpoch || 0) && !tel.isDisabled?.();
  if (!(tel._heavyTxInFlight instanceof Set)) tel._heavyTxInFlight = new Set();
  if (!(tel._heavyTxSigMap instanceof Map)) tel._heavyTxSigMap = new Map();
  if (tel._heavyTxInFlight.has(lowId)) return false;
  tel._heavyTxInFlight.add(lowId);
  try {
    const homeDir = tel?._localConversationHomeDir || undefined;
    const tInfo = await resolveLocalTranscriptPath(id, homeDir);
    if (!alive() || !tInfo?.path) return false;
    const sig = `${tInfo.size}:${tInfo.mtimeMs}`;
    const scopeCache = getUsageDiskCacheScope(tel, 'local', false);
    const existing = scopeCache.get(lowId) || null;
    if (tel._heavyTxSigMap.get(lowId) === sig && existing?.record) return false;
    const isForkInit = Boolean(isForkSliced || snap?.raw?.isFork || snap?.summary?.isFork || existing?.forkSliced);
    const { stepCount, lastModifiedSec } = buildLiveUsageSummary(snap?.raw, snap?.summary);
    const txRec = sanitizeUsageRecord(id, await analyzeLocalTranscriptForUsage(id, {
      transcriptInfo: tInfo, stepCount, lastModifiedSec,
      subagent: isForkInit ? false : Boolean(existing?.record?.subagent || snap?.summary?.subagent),
      workspace: existing?.record?.workspace || resolveParentRefWorkspace(snap?.raw, lowId, null, scopeCache) || '',
      parentId: isForkInit ? '' : String(existing?.record?.parentId || ''),
      homeDir,
    }));
    if (!alive()) return false;
    tel._heavyTxSigMap.delete(lowId);
    tel._heavyTxSigMap.set(lowId, sig);
    while (tel._heavyTxSigMap.size > HEAVY_TX_SIG_CAP) tel._heavyTxSigMap.delete(tel._heavyTxSigMap.keys().next().value);
    if (!hasRealUsageRecord(txRec)) return false;
    const next = summarizeUsageDays(txRec);
    if (!(next.total > 0)) return false;
    const latest = getUsageDiskCacheScope(tel, 'local', false).get(lowId) || null;
    const isForkConv = Boolean(isForkInit || latest?.forkSliced);
    const prev = latest?.record ? summarizeUsageDays(latest.record) : null;
    if (prev && prev.total > 0 && !(isForkConv && !latest?.forkSliced)) {
      if (next.total < prev.total) return false;
      let hasDayDelta = false;
      for (const [dk, dt] of next.dayTotals) if (dt > (prev.dayTotals.get(dk) || 0)) { hasDayDelta = true; break; }
      if (!(next.total > prev.total || hasDayDelta || next.calls > prev.calls)) return false;
    }
    if (!txRec.workspace && latest?.record?.workspace) txRec.workspace = latest.record.workspace;
    if (isForkConv) txRec.forkSliced = 1;
    const finalSc = Math.max(stepCount, Number(txRec.stepCount || 0), isForkConv && !latest?.forkSliced ? 0 : Number(latest?.stepCount || 0));
    const finalLm = Math.max(lastModifiedSec, Number(txRec.lastModifiedSec || 0), Number(latest?.lastModifiedSec || 0));
    txRec.stepCount = finalSc;
    txRec.lastModifiedSec = finalLm;
    putUsageDiskCache(tel, id, finalSc, finalLm, txRec, 'local', {
      ...(txRec.workspace || latest?.wsResolved ? { wsResolved: 1 } : {}),
      ...(isForkConv ? { forkSliced: 1 } : {}),
    });
    return true;
  } catch { return false; } finally {
    if (epoch === (tel._heavyTxEpoch || 0)) tel._heavyTxInFlight?.delete?.(lowId);
  }
}

function scheduleHeavyTxFallback(tel, id, safeScope, snap, isForkSliced) {
  if (safeScope !== 'local') return;
  const gms = snap?.raw?.trajectory?.generatorMetadata;
  const isHeavy = snap?.raw?.heavyCircuitOpen === true || (snap?.raw?.trajectory?._metadataOnly === true && (!Array.isArray(gms) || gms.length === 0));
  if (isHeavy) void refreshHeavyLocalTranscriptUsage(tel, id, safeScope, snap, isForkSliced).catch(() => {});
}

function applyLiveUsageSnapshot(tel, snap) {
  const id = String(snap?.conversationId || '').trim();
  if (!tel || !GUID_RE.test(id) || !snap?.raw || typeof snap.raw !== 'object' || snap.raw.unchanged === true) return false;
  const safeScope = resolveLiveSnapshotScope(tel, snap);
  if (!safeScope) return false;
  const isForkSliced = Boolean(snap.raw?.trajectory?._forkSliced === true);
  scheduleHeavyTxFallback(tel, id, safeScope, snap, isForkSliced);
  const usageCore = loadUsageCore(tel);
  if (typeof usageCore?.analyzeTrajectoryForUsage !== 'function') return false;
  const { enrichedSummary, stepCount, lastModifiedSec } = buildLiveUsageSummary(snap.raw, snap.summary);
  const rec = sanitizeUsageRecord(id, usageCore.analyzeTrajectoryForUsage(snap.raw, enrichedSummary, id));
  if (!hasRealUsageRecord(rec)) return false;
  const next = summarizeUsageDays(rec);
  if (!(next.total > 0)) return false;
  const lowId = id.toLowerCase();
  const scopeCache = getUsageDiskCacheScope(tel, safeScope, false);
  const existing = scopeCache.get(lowId) || null;
  if (!rec.workspace) {
    const refWs = existing?.record?.workspace || resolveParentRefWorkspace(snap.raw, lowId, null, scopeCache) || (rec.parentId ? scopeCache.get(rec.parentId.toLowerCase())?.record?.workspace : '');
    if (refWs) rec.workspace = refWs;
  }
  if (existing?.record) {
    if (!rec.parentId && existing.record.parentId && existing.record.parentId.toLowerCase() !== lowId) {
      rec.parentId = existing.record.parentId;
      if (existing.record.subagent) rec.subagent = true;
    }
    const prev = summarizeUsageDays(existing.record);
    if (prev.total > 0 && !(isForkSliced && !existing.forkSliced)) {
      if (next.total < prev.total) return false;
      let hasDayDelta = false;
      for (const [dk, dt] of next.dayTotals) {
        if (dt > (prev.dayTotals.get(dk) || 0)) { hasDayDelta = true; break; }
      }
      if (!(next.total > prev.total || hasDayDelta || next.calls > prev.calls)) return false;
    }
  }
  const finalSc = Math.max(stepCount, Number(rec.stepCount || 0), isForkSliced && !existing?.forkSliced ? 0 : Number(existing?.stepCount || 0));
  const finalLm = Math.max(lastModifiedSec, Number(rec.lastModifiedSec || 0), Number(existing?.lastModifiedSec || 0));
  rec.stepCount = finalSc;
  rec.lastModifiedSec = finalLm;
  const wsResolved = Boolean(rec.workspace || existing?.wsResolved);
  putUsageDiskCache(tel, id, finalSc, finalLm, rec, safeScope, {
    ...(wsResolved ? { wsResolved: 1 } : {}),
    ...(isForkSliced ? { forkSliced: 1 } : {}),
  });
  return true;
}

export function enqueueLiveUsageSnapshot(tel, snap) {
  const id = String(snap?.conversationId || '').trim();
  if (!tel || !GUID_RE.test(id) || !snap?.raw || typeof snap.raw !== 'object' || snap.raw.unchanged === true) return false;
  const qScope = snap.entry ? `e:${snap.entry.pageId || '0'}` : (normalizeUsageScopeKey(snap.scopeKey || '') || 'local');
  const qKey = `${qScope}::${id.toLowerCase()}`;
  if (!(tel._liveUsagePending instanceof Map)) tel._liveUsagePending = new Map();
  tel._liveUsagePending.delete(qKey);
  tel._liveUsagePending.set(qKey, snap);
  while (tel._liveUsagePending.size > LIVE_USAGE_PENDING_CAP) {
    tel._liveUsagePending.delete(tel._liveUsagePending.keys().next().value);
  }
  if (!tel._liveUsageTimer) {
    const delayMs = Number.isFinite(tel._liveUsageCoalesceMs) && tel._liveUsageCoalesceMs >= 0 ? tel._liveUsageCoalesceMs : LIVE_USAGE_COALESCE_MS;
    tel._liveUsageTimer = setTimeout(() => {
      tel._liveUsageTimer = null;
      commitPendingLiveUsageSnapshots(tel);
    }, delayMs);
    tel._liveUsageTimer.unref?.();
  }
  return true;
}

export function commitPendingLiveUsageSnapshots(tel) {
  if (!tel) return 0;
  if (tel._liveUsageTimer) {
    clearTimeout(tel._liveUsageTimer);
    tel._liveUsageTimer = null;
  }
  if (!(tel._liveUsagePending instanceof Map) || tel._liveUsagePending.size === 0) return 0;
  const items = Array.from(tel._liveUsagePending.values());
  tel._liveUsagePending.clear();
  let applied = 0;
  for (const snap of items) {
    try { if (applyLiveUsageSnapshot(tel, snap)) applied += 1; } catch {}
  }
  return applied;
}

export function isTelemetryDisabled(tel, cfgOverride = null) {
  try {
    const cfg = cfgOverride || tel._getCdp?.()?.readConfig?.();
    return cfg?.telemetryModule === 'off';
  } catch {
    return false;
  }
}

function hasRecentlyVisitedOpenWindow(tel, now) {
  const sessions = tel._getSessions?.();
  if (!sessions || typeof sessions.values !== 'function') return false;
  for (const entry of sessions.values()) {
    if (!entry || entry.session?.closed) continue;
    const touchedAt = entry._lastTelemetryTouchAt || 0;
    if (touchedAt > 0 && now - touchedAt < ACTIVE_WINDOW_TELEMETRY_GRACE_MS) return true;
  }
  return false;
}

export function releaseIdleTelemetry(tel, force = false) {
  const hasAny = tel._entryStores.size || tel._lazyStore || tel._lazyUsage || tel._lazyLsClient || tel._backendSummariesCache || tel._scopedTrajCache?.size || tel._usageDiskCache || tel._liveUsagePending?.size;
  if (!hasAny) return false;
  if ((tel._telemetryInFlight || 0) > 0 || tel._lazyUsage?.syncing || tel._lazyUsage?.ledger?.diskWrites > 0 || tel._lazyUsage?.ledger?.diskSummaryPending || tel._lazyStore?.background?.active) {
    return false;
  }
  if (!force) {
    const now = Date.now();
    const idleMs = now - (tel._lastTelemetryActivityAt || 0);
    if (idleMs < 60000 || tel._usageCacheFlushPromise) return false;
    for (const [entry, slot] of [...tel._entryStores.entries()]) {
      const closed = Boolean(entry?.session?.closed);
      const lastUsedAt = slot?.lastUsedAt || entry?._lastTelemetryTouchAt || 0;
      if (closed || !lastUsedAt || now - lastUsedAt >= ACTIVE_WINDOW_TELEMETRY_GRACE_MS) disposeEntryMetrics(tel, entry);
    }
    if (tel._entryStores.size > 0 || hasRecentlyVisitedOpenWindow(tel, now)) return false;
  }
  flushUsageDiskCache(tel);
  if (tel._usageCacheDirty && !force) return false;
  for (const entry of [...tel._entryStores.keys()]) disposeEntryMetrics(tel, entry);
  const storeClient = tel._lazyStore?.client || null;
  const lsClient = tel._lazyLsClient && tel._lazyLsClient !== storeClient ? tel._lazyLsClient : null;
  const targets = [tel._lazyUsage, tel._lazyStore, lsClient];
  tel._lazyUsage = null;
  tel._lazyStore = null;
  tel._lazyLsClient = null;
  tel._backendSummariesCache = null;
  tel._backendSummariesAt = 0;
  tel._scopedTrajCache?.clear?.();
  tel._scopedTrajInFlight?.clear?.();
  tel._heavyTxEpoch = (tel._heavyTxEpoch || 0) + 1;
  tel._heavyTxSigMap?.clear?.();
  tel._heavyTxInFlight?.clear?.();
  // 无论内存缓存是否已为空，均再次确保飞行中异步刷盘代数失效并解除引用，杜绝释后晚到覆盖
  if (tel._usageCacheFlushPromise || tel._usageCacheTimer) {
    if (tel._usageCacheTimer) { clearTimeout(tel._usageCacheTimer); tel._usageCacheTimer = null; }
    invalidateInFlightUsageFlush(tel);
  }
  tel._usageDiskCache = null;
  tel._usageDirtyKeys = null;
  tel._usageForceFullSnapshot = false;
  tel._usageWalStats = null;
  tel._usageLastFlushedHash = '';
  clearTranscriptCursorCache();
  for (const svc of targets) {
    if (!svc) continue;
    try {
      if (typeof svc.dispose === 'function') svc.dispose();
      else if (typeof svc.close === 'function') svc.close();
    } catch {}
  }
  return true;
}

export function resolveTelemetryDataDir(tel) {
  if (tel._telemetryDataDir) return tel._telemetryDataDir;
  const dir = path.join(os.homedir(), '.gemini', 'antigravity', 'sidecar_data', 'obsidian-prism', 'telemetry');
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch {}
  return (tel._telemetryDataDir = dir);
}

export function syncClientCdpPort(tel, clientOrStore) {
  if (!clientOrStore) return null;
  const activePort = discoverActivePort(tel._overridePort, tel._portFile);
  if (activePort) {
    if (typeof clientOrStore.setCdpPort === 'function') clientOrStore.setCdpPort(activePort);
    else { clientOrStore.cdpPort = activePort; if (clientOrStore.client) clientOrStore.client.cdpPort = activePort; }
  }
  return activePort;
}

export async function ensureLazyDesktopUsage(tel) {
  if (tel._lazyUsage || !tel._lazyStore) return tel._lazyUsage;
  const { DesktopUsage } = await import(new URL('../../vendor/pulse-dashboard/sidecars/panel/usage.mjs', import.meta.url).href);
  tel._lazyUsage = new DesktopUsage(tel._lazyStore, { dataDir: resolveTelemetryDataDir(tel) });
  tel._lazyStore.onTrajectory = (scope, id, raw, options) =>
    typeof tel._lazyUsage.ingestLive === 'function' ? tel._lazyUsage.ingestLive(scope, id, raw, options) : tel._lazyUsage.ingest(scope, id, raw);
  tel._lazyStore.onBackgroundResult = (scope, id, jobDb, options) =>
    typeof tel._lazyUsage.ingestDisk === 'function' ? tel._lazyUsage.ingestDisk(scope, id, jobDb, options) : undefined;
  return tel._lazyUsage;
}

function createRendererHistory() {
  const records = new Map();
  return {
    load(scope, id) { return records.get(scope + '/' + id); },
    save(scope, id, metrics, { isCurrent }) {
      if (!isCurrent()) return null;
      const key = scope + '/' + id, record = { metrics, savedAt: new Date().toISOString() };
      records.delete(key); records.set(key, record);
      if (records.size > 32) records.delete(records.keys().next().value);
      return record;
    },
    clear() { records.clear(); },
  };
}

export function disposeEntryMetrics(tel, entry) {
  commitPendingLiveUsageSnapshots(tel);
  const slot = tel._entryStores.get(entry);
  if (!slot) return;
  tel._entryStores.delete(entry);
  return slot.storePromise.then(store => { store.history.clear(); store.dispose(); }, () => {});
}

async function ensureLazySharedMetricsStore(tel) {
  if (!tel._lazyStore) {
    const { MetricsStore } = await import('../../vendor/pulse-dashboard/sidecars/panel/store.mjs');
    const activePort = discoverActivePort(tel._overridePort, tel._portFile);
    tel._lazyStore ??= new MetricsStore({
      dataDir: resolveTelemetryDataDir(tel),
      rendererRpc: (m, b) => {
        const ctx = RPC_ROUTE_STORAGE.getStore();
        return tel.invokeRendererLsRpc(m, b, ctx && ctx.owner === tel ? { ...ctx, scopeKey: ctx.scopeKey || 'local' } : { scopeKey: 'local' });
      },
      quotaGuard: tel._quotaForceRefreshGuard,
      onLiveUsageSnapshot: ({ conversationId, raw, fresh, summary }) => {
        const ctx = RPC_ROUTE_STORAGE.getStore();
        const scopeKey = normalizeUsageScopeKey(ctx?.owner === tel ? ctx.scopeKey : '') || 'local';
        enqueueLiveUsageSnapshot(tel, { conversationId, raw, fresh, summary, scopeKey });
      },
      ...(activePort ? { cdpPort: activePort } : {}),
    });
  }
  return tel._lazyStore;
}

export async function ensureMetricsCollector(tel, entry = null) {
  const now = Date.now();
  tel._lastTelemetryActivityAt = now;
  if (entry) entry._lastTelemetryTouchAt = now;
  if (tel._customMetricsProvider) return tel._customMetricsProvider;
  const scopeKey = entry && tel.resolveEntryScopeKey(entry);
  const isolated = entry && (scopeKey !== 'local' || entry._usageScopeVerified !== true);
  let store, isolatedSlot = null;
  if (isolated) {
    const documentGeneration = entry.sidebarDocument;
    let slot = tel._entryStores.get(entry);
    if (slot?.documentGeneration !== documentGeneration || slot?.scopeKey !== scopeKey) {
      disposeEntryMetrics(tel, entry);
      const owns = () => tel._entryStores.get(entry) === slot && entry.sidebarDocument === documentGeneration && !entry.session.closed;
      const storePromise = import('../../vendor/pulse-dashboard/sidecars/panel/store.mjs').then(({ MetricsStore }) => {
        if (!owns()) throw new Error('renderer_document_replaced');
        const client = tel.createScopedRendererClient(entry, scopeKey, { strictEntry: true, metricsStore: true });
        return new MetricsStore(client, {
          owns, quotaScopeKey: scopeKey === 'local' ? 'unverified' : scopeKey, quotaGuard: tel._quotaForceRefreshGuard,
          background: null, transcripts: null, history: createRendererHistory(),
          onLiveUsageSnapshot: ({ conversationId, raw, fresh, summary }) => enqueueLiveUsageSnapshot(tel, { conversationId, raw, fresh, summary, scopeKey, entry }),
        });
      });
      slot = { documentGeneration, scopeKey, storePromise, lastUsedAt: now };
      tel._entryStores.set(entry, slot);
    } else slot.lastUsedAt = now;
    isolatedSlot = slot;
    store = await slot.storePromise;
  } else {
    if (entry) disposeEntryMetrics(tel, entry);
    store = await ensureLazySharedMetricsStore(tel);
  }
  return async (input) => {
    const callNow = Date.now();
    tel._lastTelemetryActivityAt = callNow;
    if (entry) entry._lastTelemetryTouchAt = callNow;
    if (isolatedSlot) isolatedSlot.lastUsedAt = callNow;
    let isIsolatedCall = Boolean(isolated);
    let activeStore = store;
    const safeId = input?.conversationId && GUID_RE.test(input.conversationId) ? input.conversationId : null;
    if (isIsolatedCall && scopeKey === 'local' && entry && resolveUsageScopeKey({ entry }) === 'local') {
      const alreadyVerified = entry._usageScopeVerified === true;
      const verifiedByDisk = !alreadyVerified && Boolean(safeId) &&
        (await hasAnyLocalConversationFile([safeId], tel._localConversationHomeDir || os.homedir()));
      if (alreadyVerified || verifiedByDisk) {
        if (verifiedByDisk) entry._usageScopeVerified = true;
        isIsolatedCall = false;
        disposeEntryMetrics(tel, entry);
        activeStore = await ensureLazySharedMetricsStore(tel);
      }
    }
    if (!isIsolatedCall) syncClientCdpPort(tel, activeStore);
    const snapParams = {
      conversationId: safeId,
      force: Boolean(input?.force),
      freshContext: Boolean(input?.freshContext),
      quotaRefresh: Boolean(input?.quotaRefresh),
      manualQuotaForceRefresh: Boolean(input?.manualQuotaForceRefresh),
      selectLatest: input?.selectLatest === false ? false : true,
      includeConversations: input?.includeConversations !== false,
    };
    const base = !isIsolatedCall && entry
      ? await RPC_ROUTE_STORAGE.run({ owner: tel, preferredEntry: entry, scopeKey: 'local' }, () => activeStore.snapshot(snapParams))
      : await activeStore.snapshot(snapParams);
    if (isIsolatedCall && !activeStore.owned()) throw new Error('renderer_document_replaced');
    if (isIsolatedCall && scopeKey === 'local' && entry && entry._usageScopeVerified !== true && (base?.connection === 'live' || base?.connection === 'degraded') && resolveUsageScopeKey({ entry }) === 'local') {
      const ids = [safeId, ...(Array.isArray(base?.conversations) ? base.conversations.slice(0, 8).map((c) => c?.id) : [])];
      if (await hasAnyLocalConversationFile(ids, tel._localConversationHomeDir || os.homedir())) {
        entry._usageScopeVerified = true;
        disposeEntryMetrics(tel, entry);
        if (base?.connection === 'degraded') {
          const localMetrics = await ensureMetricsCollector(tel, entry).catch(() => null);
          if (localMetrics) {
            const upgraded = await localMetrics(input).catch(() => null);
            if (upgraded && upgraded.connection === 'live') return upgraded;
          }
        }
      }
    }
    let usageSnap = null;
    if (!isIsolatedCall && input?.includeUsage === true) {
      if (!tel._lazyUsage) {
        await ensureLazyDesktopUsage(tel).catch(() => null);
      }
      if (tel._lazyUsage) {
        if (input?.force) void tel._lazyUsage.sync(true);
        usageSnap = await tel._lazyUsage
          .snapshot({ groups: Array.isArray(base?.groups) ? base.groups : null })
          .catch(() => null);
      }
    }
    const transportMode = activeStore.client?.server?.mode === 'renderer-proxy' ? 'renderer-proxy' : '';
    const scopeTag = isIsolatedCall && scopeKey && scopeKey !== 'local' ? { scopeKey } : {};
    return { ...base, ...(transportMode ? { transport: transportMode } : {}), ...scopeTag, usage: usageSnap };
  };
}

export async function ensureLsClient(tel) {
  if (tel._lazyLsClient) {
    syncClientCdpPort(tel, tel._lazyLsClient);
    return tel._lazyLsClient;
  }
  if (tel._lazyStore && tel._lazyStore.client) {
    tel._lazyLsClient = tel._lazyStore.client;
    tel._lazyLsClient.setScopeResolver?.(() => tel.resolveActiveRpcScope());
    syncClientCdpPort(tel, tel._lazyLsClient);
    return tel._lazyLsClient;
  }
  const activePort = discoverActivePort(tel._overridePort, tel._portFile);
  const clientModUrl = new URL('../../vendor/pulse-dashboard/sidecars/panel/client.mjs', import.meta.url);
  const { AntigravityClient } = await import(clientModUrl.href);
  tel._lazyLsClient = new AntigravityClient({
    rendererRpc: (m, b) => tel.invokeRendererLsRpc(m, b),
    scopeResolver: () => tel.resolveActiveRpcScope(),
    quotaGuard: tel._quotaForceRefreshGuard,
    ...(activePort ? { cdpPort: activePort } : {}),
  });
  return tel._lazyLsClient;
}

export function resolveActiveUsageCachePath(tel) {
  if (typeof tel._usageCacheFile === 'string' && tel._usageCacheFile.trim()) {
    return path.resolve(tel._usageCacheFile.trim());
  }
  return resolveUsageCachePath(tel._usageCachePathOpt);
}
const resolveSafeUsageCacheFile = (tel, file = resolveActiveUsageCachePath(tel)) => {
  const home = tel?._localConversationHomeDir, dir = path.dirname(file);
  const trusted = resolveTrustedWindowsGeminiRootJunction(dir, home ? { homeDir: home } : undefined);
  return trusted ? path.join(trusted, path.basename(file)) : file;
};

export function loadUsageDiskCache(tel, beforeWrite = false) {
  const pending = tel._usageDiskCache;
  if (pending instanceof Map && (!tel._usageReadRetryAt || (!beforeWrite && Date.now() < tel._usageReadRetryAt))) return pending;
  let snapshot;
  try { snapshot = readUsageSnapshot(resolveSafeUsageCacheFile(tel)); }
  catch { /* Busy or malformed: keep pending records separate until the original can be read. */ }
  if (!snapshot) {
    tel._usageReadRetryAt = Date.now() + 1500;
    return tel._usageDiskCache ??= new Map();
  }
  tel._usageReadRetryAt = 0;
  initUsageWalStats(tel, resolveSafeUsageCacheFile(tel), snapshot);
  if (pending instanceof Map) {
    mergeRecoveredUsage(pending, snapshot.scopesMap);
    // 保留合并后的内存脏状态（待写入时若已存在增量未落盘走全量，避免漏写）
    if (pending.size > 0 && tel._usageCacheDirty) tel._usageForceFullSnapshot = true;
  } else tel._usageDiskCache = snapshot.scopesMap;
  if (!beforeWrite && (snapshot.healedAny || tel._usageCacheDirty)) {
    if (snapshot.healedAny) tel._usageForceFullSnapshot = true;
    scheduleUsageFlush(tel);
  }
  return tel._usageDiskCache;
}

export function getUsageDiskCacheScope(tel, scopeKey = 'local', create = false) {
  const safeScope = normalizeUsageScopeKey(scopeKey) || 'local';
  const scopesMap = loadUsageDiskCache(tel);
  let bucket = scopesMap.get(safeScope);
  if (!bucket && create) {
    bucket = new Map();
    scopesMap.set(safeScope, bucket);
    while (scopesMap.size > USAGE_CACHE_MAX_SCOPES) {
      const oldestKey = scopesMap.keys().next().value;
      if (oldestKey === safeScope) break;
      scopesMap.delete(oldestKey);
      tel._usageForceFullSnapshot = true;
    }
  }
  return bucket || new Map();
}

export function putUsageDiskCache(tel, id, stepCount, lastModifiedSec, record, scopeKey = 'local', diskMeta = null) {
  if (!id || !GUID_RE.test(id) || !record?.days) return;
  const cleanRec = sanitizeUsageRecord(id, record);
  const sc = Math.max(0, Number(stepCount || cleanRec.stepCount || 0));
  const lm = Math.max(0, Number(lastModifiedSec || cleanRec.lastModifiedSec || 0));
  const dbMtimeSec = Math.max(0, Number(diskMeta?.dbMtimeSec || cleanRec.dbMtimeSec || 0));
  const dbSize = Math.max(0, Number(diskMeta?.dbSize || cleanRec.dbSize || 0));
  if (lm <= 0) return;
  const safeScope = normalizeUsageScopeKey(scopeKey) || 'local';
  const key = id.toLowerCase();
  const existing = getUsageDiskCacheScope(tel, safeScope, false).get(key);
  if (sc <= 0 && !(dbMtimeSec > 0 && dbSize > 0) && !hasRealUsageRecord(cleanRec) && !(diskMeta?.forkSliced && existing)) return;
  const bucket = getUsageDiskCacheScope(tel, safeScope, true);
  const wsResolved = Boolean(diskMeta?.wsResolved || existing?.wsResolved);
  const forkSliced = Boolean(diskMeta?.forkSliced || existing?.forkSliced);
  if (existing && !(diskMeta?.forkSliced && !existing.forkSliced) && hasRealUsageRecord(existing.record) && !hasRealUsageRecord(cleanRec)) {
    const nextReal = {
      ...existing,
      ...(dbMtimeSec > 0 ? { dbMtimeSec } : {}), ...(dbSize > 0 ? { dbSize } : {}),
      ...(wsResolved ? { wsResolved: 1 } : {}), ...(forkSliced ? { forkSliced: 1 } : {}),
      record: sanitizeUsageRecord(id, existing.record),
    };
    if (!isUsageCacheEntryEqual(existing, nextReal)) {
      bucket.set(key, nextReal);
      markUsageCacheDirtyKey(tel, safeScope, key);
      scheduleUsageFlush(tel);
    }
    return;
  }
  const nextRecord = dbMtimeSec > 0 || dbSize > 0
    ? { ...cleanRec, ...(dbMtimeSec > 0 ? { dbMtimeSec } : {}), ...(dbSize > 0 ? { dbSize } : {}) }
    : cleanRec;
  const nextEntry = {
    stepCount: sc, lastModifiedSec: lm,
    ...(dbMtimeSec > 0 ? { dbMtimeSec } : existing?.dbMtimeSec > 0 ? { dbMtimeSec: existing.dbMtimeSec } : {}),
    ...(dbSize > 0 ? { dbSize } : existing?.dbSize > 0 ? { dbSize: existing.dbSize } : {}),
    ...(wsResolved ? { wsResolved: 1 } : {}), ...(forkSliced ? { forkSliced: 1 } : {}), record: nextRecord,
  };
  // 字段等值 dirty diff 守卫：无变化严禁设 _usageCacheDirty 与触发 fsync 写盘
  if (existing && isUsageCacheEntryEqual(existing, nextEntry)) return;
  bucket.set(key, nextEntry);
  markUsageCacheDirtyKey(tel, safeScope, key);
  scheduleUsageFlush(tel);
}

function scheduleUsageFlush(tel, failures = 0) {
  tel._usageCacheDirty = true;
  tel._usageCacheFailures = failures;
  if (failures > 3 || tel._usageCacheTimer) return;
  tel._usageCacheTimer = setTimeout(() => {
    tel._usageCacheTimer = null;
    void flushUsageDiskCacheAsync(tel);
  }, 1500 * 2 ** failures);
  tel._usageCacheTimer.unref?.();
}

function bumpUsageFlushGen(tel) {
  const next = Math.max(tel._usageCacheFlushGen || 0, tel._usageCacheFlushEpoch || 0) + 1;
  tel._usageCacheFlushGen = next;
  tel._usageCacheFlushEpoch = next;
  return next;
}

function invalidateInFlightUsageFlush(tel) {
  const gen = bumpUsageFlushGen(tel);
  if (tel._usageCacheFlushPromise) {
    if (!(tel._usageCacheRetiredPromises instanceof Set)) tel._usageCacheRetiredPromises = new Set();
    const stale = tel._usageCacheFlushPromise;
    tel._usageCacheRetiredPromises.add(stale);
    stale.finally(() => { tel._usageCacheRetiredPromises?.delete?.(stale); }).catch(() => {});
    tel._usageCacheFlushPromise = null;
  }
  return gen;
}

export function flushUsageDiskCache(tel) {
  commitPendingLiveUsageSnapshots(tel);
  if (tel._usageCacheTimer) { clearTimeout(tel._usageCacheTimer); tel._usageCacheTimer = null; }
  const hadInFlight = Boolean(tel._usageCacheFlushPromise);
  if (!tel._usageCacheDirty && !hadInFlight) return;
  // 先行递增 flushGen/epoch 并解绑飞行中异步刷盘，确保旧异步写在 rename/append 前中止
  const flushGen = invalidateInFlightUsageFlush(tel);
  tel._usageCacheFailures = 0;
  if (!(tel._usageDiskCache instanceof Map)) {
    tel._usageCacheDirty = false;
    resetUsageDirtyTracking(tel);
    return;
  }
  if (tel._usageReadRetryAt) {
    loadUsageDiskCache(tel, true);
    if (tel._usageReadRetryAt) return;
  }
  const batch = takeUsageDirtyBatch(tel);
  tel._usageCacheDirty = false;
  try {
    const cacheFile = resolveSafeUsageCacheFile(tel), dir = path.dirname(cacheFile);
    assertNotSymlinkSync(cacheFile, 'usage cache file');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    assertNotSymlinkSync(dir, 'usage cache directory');
    // 若抢占了飞行中异步刷盘，强制走原子主快照 Compact 杜绝并发写同一个 WAL 文件
    if (!hadInFlight && !batch.forceFull && batch.keys) {
      const walBatch = buildUsageWalBatchBuffer(tel, batch.keys);
      if (walBatch && shouldUseWalAppend(tel, cacheFile, batch.keys, walBatch.buf.length)) {
        appendWalSync(resolveUsageWalPath(cacheFile), dir, walBatch.buf);
        recordUsageWalAppend(tel, cacheFile, walBatch.buf.length, walBatch.ops);
        return;
      }
    }
    writeSnapshotCompactSync(tel, cacheFile, writeFileAtomicSync, flushGen);
  } catch {
    tel._usageCacheDirty = true;
    restoreUsageDirtyKeys(tel, batch.keys);
  }
}

export function flushUsageDiskCacheAsync(tel, readRetries = 0) {
  commitPendingLiveUsageSnapshots(tel);
  if (tel._usageCacheTimer) { clearTimeout(tel._usageCacheTimer); tel._usageCacheTimer = null; }
  if (tel._usageCacheFlushPromise) return tel._usageCacheFlushPromise;
  if (!tel._usageCacheDirty || !(tel._usageDiskCache instanceof Map)) return Promise.resolve();
  if (tel._usageReadRetryAt) {
    loadUsageDiskCache(tel, true);
    if (tel._usageReadRetryAt) {
      if (readRetries < 3) {
        tel._usageCacheTimer = setTimeout(() => {
          tel._usageCacheTimer = null;
          void flushUsageDiskCacheAsync(tel, readRetries + 1);
        }, 3000 * 2 ** readRetries);
        tel._usageCacheTimer.unref?.();
      }
      return Promise.resolve();
    }
  }
  const batch = takeUsageDirtyBatch(tel);
  tel._usageCacheDirty = false;
  const flushGen = bumpUsageFlushGen(tel);
  const isStale = () => flushGen !== tel._usageCacheFlushGen || flushGen !== tel._usageCacheFlushEpoch;
  const cacheFile = resolveSafeUsageCacheFile(tel), dir = path.dirname(cacheFile), walFile = resolveUsageWalPath(cacheFile);
  const task = (async () => {
    let failed = false;
    try {
      await assertNotSymlinkAsync(cacheFile, 'usage cache file');
      if (isStale()) return;
      await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
      await assertNotSymlinkAsync(dir, 'usage cache directory');
      if (isStale()) return;

      if (!batch.forceFull && batch.keys) {
        const walBatch = buildUsageWalBatchBuffer(tel, batch.keys);
        if (walBatch && shouldUseWalAppend(tel, cacheFile, batch.keys, walBatch.buf.length)) {
          const appended = await appendWalAsync(walFile, dir, walBatch.buf, { shouldAbort: isStale });
          if (!appended) return;
          if (!isStale()) {
            recordUsageWalAppend(tel, cacheFile, walBatch.buf.length, walBatch.ops);
            return;
          }
          // 极端 libuv 竞态兜底：旧 WAL 追加在同步抢占后完成，补齐最新快照或清理孤立 WAL
          if (tel._usageDiskCache instanceof Map) {
            await recoverLatestCompactAsync(tel, cacheFile, walFile, writeFileAtomicAsync);
          } else if ((tel._usageWalStats?.compactGen || 0) > flushGen && (tel._usageWalStats?.ops || 0) === 0) {
            await clearWalAsync(walFile);
          }
          return;
        }
      }

      const payload = buildUsageDiskCachePayload(tel);
      if (!payload) throw new Error('usage cache serialization failed');
      const digest = computePayloadDigestHex(payload.serialized);
      const stats = ensureUsageWalStatsSync(tel, cacheFile);
      if (isStale()) return;
      if (tel._usageLastFlushedHash === digest && !(stats.bytes > 0)) {
        try { await fs.promises.access(cacheFile); return; } catch {}
      }
      if (isStale()) return;
      const wrote = await writeFileAtomicAsync(cacheFile, payload.serialized, { mode: 0o600, shouldAbort: isStale });
      if (wrote) {
        if (!isStale()) {
          await clearWalAsync(walFile);
          tel._usageLastFlushedHash = digest;
          recordUsageSnapshotCompact(tel, cacheFile, payload.bytes, payload.records, flushGen);
        } else if (tel._usageDiskCache instanceof Map && tel._usageLastFlushedHash && tel._usageLastFlushedHash !== digest) {
          await recoverLatestCompactAsync(tel, cacheFile, walFile, writeFileAtomicAsync);
        }
      }
    } catch {
      failed = true;
    } finally {
      if (tel._usageCacheFlushPromise === task) {
        tel._usageCacheFlushPromise = null;
        if (failed) {
          restoreUsageDirtyKeys(tel, batch.keys);
          scheduleUsageFlush(tel, (tel._usageCacheFailures || 0) + 1);
        } else {
          tel._usageCacheFailures = 0;
          if (tel._usageCacheDirty && tel._usageDiskCache instanceof Map) void flushUsageDiskCacheAsync(tel);
        }
      }
    }
  })();
  tel._usageCacheFlushPromise = task;
  return task;
}
