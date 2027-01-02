// Obsidian Prism 只读脱敏配额快照落盘与后台保鲜引擎（Tier 3）
// 严格白名单投影：仅输出配额窗口业务字段，绝不落盘邮箱、账号哈希、Token、Cookie、CSRF、原始报错或本地路径。
import path from 'node:path';
import { writeFileAtomicAsync } from './fs-atomic.mjs';
import { isAutomatedTestRuntime } from './pid-lock.mjs';

export const QUOTA_SNAPSHOT_FILENAME = 'quota-snapshot.json';
export const QUOTA_SNAPSHOT_SCHEMA_VERSION = 1;
export const QUOTA_SNAPSHOT_RECOMMENDED_STALE_SEC = 300;
export const QUOTA_SNAPSHOT_MIN_WRITE_INTERVAL_MS = 30_000;
export const QUOTA_SNAPSHOT_INITIAL_DELAY_MS = 15_000;
export const QUOTA_SNAPSHOT_SYNC_INTERVAL_MS = 120_000;
export const QUOTA_SNAPSHOT_FRESH_THRESHOLD_MS = 95_000;
export const QUOTA_SNAPSHOT_EXPIRED_RETRY_MS = 65_000;

const ALLOWED_STATUSES = new Set(['live', 'degraded', 'stale', 'offline', 'disabled', 'local_api_key']);
const ALLOWED_PACE = new Set(['ok', 'low', 'warn', 'critical', 'idle']);
const ALLOWED_PACE_TREND = new Set(['slow', 'on_track', 'fast', 'idle']);
const MAX_POOLS = 16;
const MAX_ETA_MS = 365 * 24 * 60 * 60 * 1000;
const SENSITIVE_NAME_RE = /@|:\/\/|[\\]|bearer|token|cookie|csrf|authorization|secret|session/i;

export function resolveQuotaSnapshotPath(telemetryDir) {
  if (typeof telemetryDir !== 'string' || !telemetryDir.trim()) return '';
  return path.join(path.resolve(telemetryDir), QUOTA_SNAPSHOT_FILENAME);
}

function toSafeIsoUtc(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  let ms = NaN;
  if (typeof raw === 'string') {
    ms = Date.parse(raw);
  } else if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    ms = raw > 1e11 ? raw : raw * 1000;
  }
  if (!Number.isFinite(ms) || ms <= 0) return null;
  try {
    return new Date(ms).toISOString();
  } catch {
    return null;
  }
}

function sanitizePoolId(rawId) {
  const clean = String(rawId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || '';
}

function sanitizePoolName(poolId, rawName) {
  if (poolId === 'gemini') return 'Gemini';
  if (poolId === 'claude') return 'Claude / GPT';
  const text = String(rawName || '').replace(/\s+/g, ' ').trim().slice(0, 48);
  if (!text || SENSITIVE_NAME_RE.test(text) || /[^a-zA-Z0-9 _/+().-]/.test(text)) {
    return poolId;
  }
  return text;
}

function sanitizeQuotaWindow(rawWin, nowMs) {
  if (!rawWin || typeof rawWin !== 'object') return null;
  const available = rawWin.available === true;
  const disabled = rawWin.disabled === true;

  let remainingFraction = null;
  let remainingPercent = null;
  const rawRem = rawWin.remaining ?? rawWin.remainingFraction;
  if (rawRem !== null && rawRem !== undefined && String(rawRem).trim() !== '') {
    const n = Number(rawRem);
    if (Number.isFinite(n) && n >= 0 && n <= 1.2) {
      const clamped = n > 1 ? 1 : n;
      remainingFraction = Math.round(clamped * 10000) / 10000;
      remainingPercent = Math.round(clamped * 1000) / 10;
    }
  }

  let remainingAmount = null;
  if (remainingFraction === null && rawWin.amount !== null && rawWin.amount !== undefined) {
    const amt = Number(rawWin.amount);
    if (Number.isFinite(amt) && amt >= 0) {
      remainingAmount = Math.round(amt * 100) / 100;
    }
  }

  const resetAt = toSafeIsoUtc(rawWin.resetAt);
  const resetMs = resetAt ? Date.parse(resetAt) : NaN;
  const expired = Boolean(rawWin.expired === true || (Number.isFinite(resetMs) && resetMs <= nowMs));

  const rawPace = typeof rawWin.pace === 'string' ? rawWin.pace.trim().toLowerCase() : '';
  const pace = ALLOWED_PACE.has(rawPace) ? rawPace : null;

  const rawTrend = typeof rawWin.paceTrend === 'string' ? rawWin.paceTrend.trim().toLowerCase() : '';
  const paceTrend = ALLOWED_PACE_TREND.has(rawTrend) ? rawTrend : null;

  const rawEta = rawWin.etaMs !== null && rawWin.etaMs !== undefined ? Number(rawWin.etaMs) : NaN;
  const etaMs = Number.isFinite(rawEta) && rawEta >= 0 && rawEta <= MAX_ETA_MS ? Math.round(rawEta) : null;

  return {
    available,
    remainingFraction,
    remainingPercent,
    ...(remainingAmount !== null ? { remainingAmount } : {}),
    resetAt,
    expired,
    disabled,
    pace,
    paceTrend,
    etaMs,
  };
}

function refreshCarriedPoolsExpiry(prevPools, nowMs) {
  if (!Array.isArray(prevPools) || prevPools.length === 0) return [];
  return prevPools.map((pool) => {
    const nextWindows = {};
    for (const key of ['5h', 'weekly']) {
      const win = pool?.windows?.[key];
      if (!win || typeof win !== 'object') {
        nextWindows[key] = null;
        continue;
      }
      const resetMs = win.resetAt ? Date.parse(win.resetAt) : NaN;
      const expired = Boolean(win.expired === true || (Number.isFinite(resetMs) && resetMs <= nowMs));
      nextWindows[key] = { ...win, expired };
    }
    return {
      id: pool.id,
      name: pool.name,
      windows: nextWindows,
    };
  });
}

function resolveSnapshotStatus(rawSnap) {
  if (rawSnap?.isUsingLocalGeminiApiKey === true) return 'local_api_key';
  const conn = typeof rawSnap?.connection === 'string' ? rawSnap.connection.trim().toLowerCase() : '';
  return ALLOWED_STATUSES.has(conn) ? conn : 'offline';
}

function resolveStaleReason(status, rawSnap) {
  if (status === 'local_api_key') return 'local_gemini_api_key';
  if (status === 'disabled') return 'telemetry_disabled';
  if (status === 'live') return null;
  if (rawSnap?.quotaError === 'empty_quota_groups') return 'empty_quota_groups';
  return 'refresh_failed';
}

export function sanitizeQuotaSnapshot(rawSnap, { now = Date.now(), previousPayload = null } = {}) {
  const nowMs = Number.isFinite(Number(now)) && Number(now) > 0 ? Math.floor(Number(now)) : Date.now();
  const updatedAt = new Date(nowMs).toISOString();
  let status = resolveSnapshotStatus(rawSnap);

  const pools = [];
  const seenIds = new Set();
  const rawGroups = Array.isArray(rawSnap?.groups) ? rawSnap.groups.slice(0, MAX_POOLS) : [];
  for (const group of rawGroups) {
    if (!group || typeof group !== 'object') continue;
    const id = sanitizePoolId(group.id);
    if (!id || seenIds.has(id)) continue;
    const win5h = sanitizeQuotaWindow(group.windows?.['5h'], nowMs);
    const winWeekly = sanitizeQuotaWindow(group.windows?.weekly, nowMs);
    if (!win5h && !winWeekly) continue;
    seenIds.add(id);
    pools.push({
      id,
      name: sanitizePoolName(id, group.name),
      windows: {
        '5h': win5h,
        weekly: winWeekly,
      },
    });
  }

  let quotaUpdatedAt = toSafeIsoUtc(rawSnap?.quotaUpdatedAt);
  let finalPools = pools;

  const canCarryPrevious =
    finalPools.length === 0 &&
    (status === 'offline' || status === 'stale' || status === 'degraded') &&
    Array.isArray(previousPayload?.pools) &&
    previousPayload.pools.length > 0;

  if (canCarryPrevious) {
    finalPools = refreshCarriedPoolsExpiry(previousPayload.pools, nowMs);
    quotaUpdatedAt = quotaUpdatedAt || toSafeIsoUtc(previousPayload.quotaUpdatedAt);
    status = 'stale';
  } else if (finalPools.length === 0 && status === 'live') {
    status = 'degraded';
  } else if (finalPools.length > 0 && status === 'live' && !quotaUpdatedAt) {
    quotaUpdatedAt = updatedAt;
  }

  const stale = status !== 'live' && status !== 'local_api_key';
  const staleReason =
    status === 'degraded' && finalPools.length === 0
      ? 'empty_quota_groups'
      : resolveStaleReason(status, rawSnap);

  return {
    schemaVersion: QUOTA_SNAPSHOT_SCHEMA_VERSION,
    status,
    stale,
    staleReason,
    updatedAt,
    quotaUpdatedAt,
    recommendedStaleAfterSec: QUOTA_SNAPSHOT_RECOMMENDED_STALE_SEC,
    pools: finalPools,
  };
}

export function hasExpiredPoolWindowPast(payload, nowMs, graceMs = QUOTA_SNAPSHOT_EXPIRED_RETRY_MS) {
  if (!payload || !Array.isArray(payload.pools)) return false;
  for (const pool of payload.pools) {
    for (const key of ['5h', 'weekly']) {
      const win = pool?.windows?.[key];
      if (!win || win.available !== true || win.disabled === true || !win.resetAt) continue;
      const resetMs = Date.parse(win.resetAt);
      if (Number.isFinite(resetMs) && resetMs <= nowMs - graceMs) return true;
    }
  }
  return false;
}

function getQuotaSnapshotState(tel) {
  if (!tel._quotaSnapshotState || typeof tel._quotaSnapshotState !== 'object') {
    tel._quotaSnapshotState = {
      lastDigest: '',
      lastWrittenAt: 0,
      lastPayload: null,
      writeChain: Promise.resolve(),
    };
  }
  return tel._quotaSnapshotState;
}

export function persistQuotaSnapshot(tel, rawSnap, opts = {}) {
  if (!tel || !rawSnap || typeof rawSnap !== 'object') return Promise.resolve(false);
  if (typeof rawSnap.scopeKey === 'string' && rawSnap.scopeKey && rawSnap.scopeKey !== 'local') {
    return Promise.resolve(false);
  }
  const telemetryDir = typeof opts.telemetryDir === 'string' && opts.telemetryDir
    ? opts.telemetryDir
    : (typeof tel.resolveDataDir === 'function' ? tel.resolveDataDir() : '');
  const targetPath = resolveQuotaSnapshotPath(telemetryDir);
  if (!targetPath) return Promise.resolve(false);

  const nowMs = Number.isFinite(Number(opts.now)) && Number(opts.now) > 0 ? Math.floor(Number(opts.now)) : Date.now();
  const minIntervalMs = Number.isFinite(Number(opts.minWriteIntervalMs))
    ? Math.max(0, Number(opts.minWriteIntervalMs))
    : QUOTA_SNAPSHOT_MIN_WRITE_INTERVAL_MS;

  const state = getQuotaSnapshotState(tel);
  const nextWrite = state.writeChain
    .catch(() => {})
    .then(async () => {
      const payload = sanitizeQuotaSnapshot(rawSnap, { now: nowMs, previousPayload: state.lastPayload });
      const digest = JSON.stringify({ ...payload, updatedAt: '' });
      if (opts.force !== true && digest === state.lastDigest && nowMs - state.lastWrittenAt < minIntervalMs) {
        return false;
      }
      const serialized = `${JSON.stringify(payload, null, 2)}\n`;
      await writeFileAtomicAsync(targetPath, serialized, { mode: 0o600 });
      state.lastDigest = digest;
      state.lastWrittenAt = nowMs;
      state.lastPayload = payload;
      return true;
    })
    .catch(() => false);
  state.writeChain = nextWrite;
  return nextWrite;
}

export function scheduleQuotaSnapshotSync({
  telemetrySubsystem,
  isRunning = () => true,
  initialDelayMs = QUOTA_SNAPSHOT_INITIAL_DELAY_MS,
  intervalMs = QUOTA_SNAPSHOT_SYNC_INTERVAL_MS,
  freshThresholdMs = QUOTA_SNAPSHOT_FRESH_THRESHOLD_MS,
  expiredRetryMs = QUOTA_SNAPSHOT_EXPIRED_RETRY_MS,
  now = () => Date.now(),
  enableInTests = false,
} = {}) {
  if (!telemetrySubsystem || (!enableInTests && isAutomatedTestRuntime())) {
    return { cancel() {} };
  }

  let cancelled = false;
  let timer = null;
  let inFlight = false;

  const scheduleNext = (delayMs) => {
    if (cancelled) return;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    timer = setTimeout(() => {
      timer = null;
      void runOnce();
    }, Math.max(50, Number(delayMs) || intervalMs));
    timer?.unref?.();
  };

  const runOnce = async () => {
    if (cancelled || !isRunning()) return;
    if (inFlight) {
      scheduleNext(intervalMs);
      return;
    }
    try {
      if (telemetrySubsystem.isDisabled?.() || (telemetrySubsystem._telemetryInFlight || 0) > 0) {
        return;
      }
      const nowMs = now();
      const state = telemetrySubsystem._quotaSnapshotState;
      const lastWrittenAt = Number(state?.lastWrittenAt || 0);
      const lastPayload = state?.lastPayload || null;
      const recentlyFresh =
        lastPayload?.status === 'live' &&
        lastWrittenAt > 0 &&
        nowMs - lastWrittenAt < freshThresholdMs &&
        !hasExpiredPoolWindowPast(lastPayload, nowMs, expiredRetryMs);
      if (recentlyFresh) return;

      inFlight = true;
      await telemetrySubsystem.refreshQuotaSnapshotNow?.();
    } catch {
      // 保鲜同步静默容错，避免干扰主守护进程循环
    } finally {
      inFlight = false;
      if (!cancelled && isRunning()) {
        scheduleNext(intervalMs);
      }
    }
  };

  scheduleNext(initialDelayMs);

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
