// Obsidian Prism online lock-safe archive/restore fallback & watcher fast-fail monitor (Tier 1, Law 2 compliant).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GUID_RE } from './constants.mjs';
import { assertNotSymlinkSync } from './fs-atomic.mjs';

const ACTIVE_URL_UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const FAST_RETRY_OPTS = Object.freeze({ retries: 1, baseDelayMs: 25 });

const lazyMod = (load) => { let m, p; return () => m ? Promise.resolve(m) : (p ||= load().then((x) => (m = x), (e) => { p = null; throw e; })); };
const loadBrainArchive = lazyMod(() => import('../../sidecars/daemon/brain-archive.mjs'));
const loadGoMemLimitService = lazyMod(() => import('../../sidecars/daemon/gomemlimit-service.mjs'));

export function resolveLocalPrismFile(name, { platform = process.platform, env = process.env, homeDir = os.homedir() } = {}) {
  if (platform === 'win32') {
    const base = typeof env?.LOCALAPPDATA === 'string' && env.LOCALAPPDATA.trim() ? env.LOCALAPPDATA.trim() : path.join(homeDir, 'AppData', 'Local');
    return path.join(base, 'obsidian-prism', name);
  }
  return platform === 'darwin' && name === '.watch.pid' ? path.join(homeDir, 'Library', 'Application Support', 'obsidian-prism', name) : '';
}

export const resolveWatcherPidFilePath = (opts = {}) => resolveLocalPrismFile('.watch.pid', opts);
export const resolveWatcherExePath = (opts = {}) =>
  typeof opts?.watcherExePath === 'string' ? opts.watcherExePath.trim() : resolveLocalPrismFile('obsidian-prism-watcher.exe', opts);

export function resolveUsableOneShotWatcherExe(_testOverrides = null) {
  const platform = _testOverrides?.platform || process.platform;
  if (platform !== 'win32') return '';
  const exePath = resolveWatcherExePath({ platform, env: _testOverrides?.env || process.env, homeDir: _testOverrides?.homeDir || os.homedir(), watcherExePath: _testOverrides?.watcherExePath });
  if (!exePath) return '';
  if (_testOverrides?.watcherExeExists === true) return exePath;
  try {
    if (!fs.existsSync(exePath)) return '';
    const st = assertNotSymlinkSync(exePath, 'watcher exe');
    return st && st.isFile() && st.size > 0 ? exePath : '';
  } catch { return ''; }
}

export function isLocalWatcherAlive(_testOverrides = null) {
  if (typeof _testOverrides?.watcherAlive === 'boolean') return _testOverrides.watcherAlive;
  if (typeof _testOverrides?.watcherAlive === 'function') return Boolean(_testOverrides.watcherAlive());
  if (typeof _testOverrides?.spawnHook === 'function') return false;
  const pidFile = typeof _testOverrides?.watcherPidFile === 'string'
    ? _testOverrides.watcherPidFile.trim()
    : resolveWatcherPidFilePath({ platform: _testOverrides?.platform || process.platform, env: _testOverrides?.env || process.env, homeDir: _testOverrides?.homeDir || os.homedir() });
  if (!pidFile || !fs.existsSync(pidFile)) return false;
  try {
    const st = assertNotSymlinkSync(pidFile, 'watcher pid');
    if (!st || !st.isFile() || st.size > 64) return false;
    const raw = fs.readFileSync(pidFile, 'utf8').trim();
    if (!/^\d+$/.test(raw)) return false;
    const pid = parseInt(raw, 10);
    if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
    const killFn = typeof _testOverrides?.killFn === 'function' ? _testOverrides.killFn : process.kill;
    try { killFn(pid, 0); return true; } catch (err) { return err?.code === 'EPERM'; }
  } catch { return false; }
}

export function isWindowsHostSidecarJobObject(_testOverrides = null) {
  if ((_testOverrides?.platform || process.platform) !== 'win32') return false;
  if (typeof _testOverrides?.inHostJobObject === 'boolean') return _testOverrides.inHostJobObject;
  const argv = Array.isArray(_testOverrides?.execArgv) ? _testOverrides.execArgv : process.execArgv || [];
  if (argv.some((a) => /sidecar_sdk/i.test(String(a || '')))) return true;
  return /^(?:antigravity|agy)\.exe$/i.test(path.win32.basename(String(_testOverrides?.execPath || process.execPath || '')));
}

/**
 * True only when the host is running inside a Windows Antigravity sidecar Job Object
 * with no resident external watcher. In that path, busy sessions can safely use the
 * windowless online lock-safe fallback (excluding all active/running cascade IDs)
 * instead of being blocked by offline-era HOST_BUSY.
 */
export function shouldPreferOnlineFallbackWhenBusy(_testOverrides = null) {
  if (typeof _testOverrides?.spawnHook === 'function') return false;
  if (isLocalWatcherAlive(_testOverrides)) return false;
  return isWindowsHostSidecarJobObject(_testOverrides);
}

const ACTIVE_CATALOG_STATUS_RE = /^(?:2|3|CASCADE_RUN_STATUS_(?:2|3))$|(?:RUNNING|CANCELING)/i;

/**
 * Monitor a spawned one-shot watcher process so restricted nested-job exits (code !== 0 / error)
 * abort claim polling immediately instead of stalling 6.5s.
 */
export function attachWatcherFastFailMonitor(child) {
  let exitCode = typeof child?.exitCode === 'number' ? child.exitCode : null;
  let failed = Boolean((exitCode !== null && exitCode !== 0) || child?.signalCode);
  let errorMessage = '';
  const onExit = (code, signal) => {
    exitCode = typeof code === 'number' ? code : null;
    if ((code !== 0 && code !== null) || Boolean(signal)) failed = true;
  };
  const onError = (err) => {
    errorMessage = String(err?.message || err || 'spawn-error');
    failed = true;
  };
  if (!failed && child && typeof child.once === 'function') {
    child.once('exit', onExit);
    child.once('error', onError);
  }
  return {
    shouldAbort: () => failed,
    getState: () => ({ failed, exitCode, errorMessage }),
    cleanup: () => {
      if (child && typeof child.removeListener === 'function') {
        try { child.removeListener('exit', onExit); } catch {}
        try { child.removeListener('error', onError); } catch {}
      }
    },
  };
}

function addUuidMatches(set, raw) {
  if (!raw) return;
  const str = String(raw);
  for (const m of str.matchAll(ACTIVE_URL_UUID_RE)) {
    const id = m[0].toLowerCase();
    if (GUID_RE.test(id)) set.add(id);
  }
}

const OPEN_PANES_PROBE_EXPR = `(() => {
  try {
    const out = { ok: true, href: typeof location !== 'undefined' ? String(location.href || '') : '', ids: [] };
    const seen = new Set();
    const add = (v) => { if (typeof v === 'string' && v && !seen.has(v)) { seen.add(v); out.ids.push(v); } };
    if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
      const nodes = document.querySelectorAll('[data-cascade-id]');
      for (let i = 0; i < nodes.length; i++) {
        const el = nodes[i];
        if (!el || typeof el.getAttribute !== 'function') continue;
        const inSb = typeof el.closest === 'function' && el.closest('[data-testid="conversation-list-sidebar"]');
        if (inSb && el.getAttribute('data-selected') !== 'true') continue;
        add(el.getAttribute('data-cascade-id'));
      }
    }
    return out;
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
})()`;

/**
 * Collect cascade/conversation UUIDs currently active or open in any connected pane/window,
 * along with whether every live window was successfully probed (fail-closed when unverifiable).
 */
export async function collectActiveWindowProtection(upd, _testOverrides = null, { arch = null, archiveDir = '' } = {}) {
  const ids = new Set();
  let verified = true;
  let failedWindows = 0;
  const shouldProbe = !_testOverrides || _testOverrides?.probeOpenPanes === true;
  const extra = _testOverrides?.activeCascadeIds;
  if (Array.isArray(extra) || extra instanceof Set) {
    for (const raw of extra) addUuidMatches(ids, raw);
  }
  try {
    const sessions = upd?.getSessions?.();
    if (sessions && typeof sessions.values === 'function') {
      for (const entry of sessions.values()) {
        if (!entry || entry.session?.closed) continue;
        addUuidMatches(ids, entry.activeCascadeId);
        addUuidMatches(ids, entry.cascadeId);
        addUuidMatches(ids, entry.lastCascadeId);
        addUuidMatches(ids, entry.url);
        addUuidMatches(ids, entry.targetUrl);
        if (shouldProbe) {
          if (typeof entry.session?.evaluate !== 'function') {
            verified = false;
            failedWindows += 1;
            continue;
          }
          try {
            const probeTimedOut = Symbol('timeout');
            let timer = null;
            const res = await Promise.race([
              Promise.resolve().then(() => entry.session.evaluate(OPEN_PANES_PROBE_EXPR)),
              new Promise((r) => { timer = setTimeout(() => r(probeTimedOut), 1200); timer?.unref?.(); }),
            ]).finally(() => { if (timer) clearTimeout(timer); });
            if (res === probeTimedOut || !res || res === false) {
              verified = false;
              failedWindows += 1;
            } else if (typeof res === 'string') {
              addUuidMatches(ids, res);
            } else if (typeof res === 'object') {
              if (res.ok === false) {
                verified = false;
                failedWindows += 1;
              } else {
                addUuidMatches(ids, res.href);
                if (Array.isArray(res.ids)) {
                  for (const raw of res.ids) addUuidMatches(ids, raw);
                }
              }
            } else {
              verified = false;
              failedWindows += 1;
            }
          } catch {
            verified = false;
            failedWindows += 1;
          }
        }
      }
    }
  } catch {
    if (shouldProbe) {
      verified = false;
      failedWindows += 1;
    }
  }
  try {
    const telActive = upd?.telemetry?.getActiveCascadeId?.();
    addUuidMatches(ids, telActive);
  } catch {}
  if (arch && typeof arch.loadCatalogIndex === 'function' && archiveDir) {
    try {
      const cat = arch.loadCatalogIndex(archiveDir);
      for (const [rawId, info] of Object.entries(cat?.entries || {})) {
        if (ACTIVE_CATALOG_STATUS_RE.test(String(info?.status || ''))) {
          addUuidMatches(ids, rawId);
          addUuidMatches(ids, info?.parentId);
        }
      }
    } catch {}
  }
  return { ids, verified, failedWindows };
}

async function rebuildFreshStorageHealth({
  upd,
  arch,
  convDir,
  archiveDir,
  brainDir = '',
  subagentMaxAgeHours,
  guardState,
  autoArchiveOnExit,
  action,
  _testOverrides,
}) {
  const { collectStorageHealthExtrasAsync, buildStorageHealthBase, clearBrainScanCache } = await loadBrainArchive();
  const { getGoMemLimitStatus } = await loadGoMemLimitService();
  try { clearBrainScanCache?.(); } catch {}
  try { upd?.invalidateStorageHealthCache?.(); } catch {}
  const scanArgs = {
    convDir,
    archiveDir,
    summaries: null,
    subagentMaxAgeHours,
    lsMemoryMb: Number.isFinite(_testOverrides?.lsMemoryMb) ? Number(_testOverrides.lsMemoryMb) : null,
    now: Number.isFinite(_testOverrides?.now) ? _testOverrides.now : Date.now(),
  };
  const scan = typeof arch.scanConversationStorageAsync === 'function'
    ? await arch.scanConversationStorageAsync(scanArgs)
    : arch.scanConversationStorage(scanArgs);
  const batches = typeof arch.listArchiveBatchesAsync === 'function'
    ? await arch.listArchiveBatchesAsync(archiveDir)
    : arch.listArchiveBatches(archiveDir);
  const recentBatches = batches.slice(0, 12);
  const extrasOverrides = brainDir && !_testOverrides?.brainDir ? { ...(_testOverrides || {}), brainDir } : _testOverrides;
  const extras = await collectStorageHealthExtrasAsync({
    convDir,
    scanTotalMb: scan.totalMb,
    lsMemoryMb: scan.lsMemoryMb,
    _testOverrides: extrasOverrides,
    getAgyFamilyMemoryStats: arch.getAgyFamilyMemoryStatsAsync,
    getGoMemLimitStatusFn: getGoMemLimitStatus,
  });
  return buildStorageHealthBase({
    action,
    scan,
    extras,
    batches,
    recentBatches,
    lastArchiveResult: arch.readLastArchiveResult(archiveDir),
    guardState: guardState || { snoozeUntilMs: 0, firstPromptShownAt: 0 },
    autoArchiveOnExit: Boolean(autoArchiveOnExit),
  });
}

export async function executeOnlineArchiveAndRefresh({
  upd,
  arch,
  convDir,
  archiveDir,
  brainDir = '',
  includeBrain = true,
  mode = 'subagents',
  subagentMaxAgeHours,
  lang = 'en',
  guardState = null,
  autoArchiveOnExit = false,
  snapshottedUsageCount = 0,
  _testOverrides = null,
}) {
  const protection = await collectActiveWindowProtection(upd, _testOverrides, { arch, archiveDir });
  if (!protection.verified) {
    const freshBase = await rebuildFreshStorageHealth({
      upd,
      arch,
      convDir,
      archiveDir,
      brainDir,
      subagentMaxAgeHours,
      guardState,
      autoArchiveOnExit,
      action: 'archive-and-restart',
      _testOverrides,
    });
    return {
      ...freshBase,
      ok: false,
      code: 'OPEN_PANES_UNVERIFIED',
      error: `Unable to verify open panes in ${protection.failedWindows} live window(s); online archive skipped`,
      scheduled: false,
      onlineArchive: true,
      relaunched: false,
      method: 'online-lock-safe',
      movedCount: 0,
      movedMb: 0,
      brainMovedCount: 0,
      brainMovedMb: 0,
      skippedLockedCount: 0,
      batchName: null,
      snapshottedUsageCount,
    };
  }
  const activeIds = protection.ids;
  const archRes = arch.archiveConversations({
    convDir,
    archiveDir,
    brainDir: brainDir || _testOverrides?.brainDir || '',
    includeBrain: includeBrain !== false,
    mode,
    subagentMaxAgeHours,
    excludeIds: [...activeIds],
    summaries: _testOverrides?.summaries || null,
    now: Number.isFinite(_testOverrides?.now) ? _testOverrides.now : Date.now(),
    checkRunning: () => false,
    onlineMode: true,
    retryOpts: _testOverrides?.retryOpts || FAST_RETRY_OPTS,
    ...(typeof _testOverrides?.moveBrainDirFn === 'function' ? { moveBrainDirFn: _testOverrides.moveBrainDirFn } : {}),
    lang,
  });
  const movedCount = Number(archRes?.movedCount) || 0;
  const movedMb = Number(archRes?.movedMb) || 0;
  const brainMovedCount = Number(archRes?.movedBrainCount) || 0;
  const brainMovedMb = Number(archRes?.movedBrainMb) || 0;
  const skippedLockedCount = Number(archRes?.skippedLockedCount) || 0;
  const batchName = archRes?.batchName || null;
  try {
    arch.writeLastArchiveResult?.(archiveDir, {
      action: 'archive-and-restart',
      ok: Boolean(archRes?.ok),
      code: archRes?.code || '',
      error: archRes?.error || '',
      onlineArchive: true,
      relaunched: false,
      movedCount,
      movedBytes: Number(archRes?.movedBytes) || 0,
      movedMb,
      brainMovedCount,
      brainMovedMb,
      skippedLockedCount,
      batchName,
    });
  } catch {}
  const freshBase = await rebuildFreshStorageHealth({
    upd,
    arch,
    convDir,
    archiveDir,
    brainDir,
    subagentMaxAgeHours,
    guardState,
    autoArchiveOnExit,
    action: 'archive-and-restart',
    _testOverrides,
  });
  return {
    ...freshBase,
    ok: Boolean(archRes?.ok),
    ...(archRes?.ok ? {} : { code: archRes?.code || 'ONLINE_ARCHIVE_FAILED', error: archRes?.error || 'Online archive failed' }),
    scheduled: false,
    onlineArchive: true,
    relaunched: false,
    method: 'online-lock-safe',
    movedCount,
    movedMb,
    brainMovedCount,
    brainMovedMb,
    skippedLockedCount,
    batchName,
    snapshottedUsageCount,
  };
}

export async function executeOnlineRestoreAndRefresh({
  upd,
  arch,
  convDir,
  archiveDir,
  brainDir = '',
  includeBrain = true,
  batchName = 'latest',
  subagentMaxAgeHours,
  guardState = null,
  autoArchiveOnExit = false,
  lang = 'en',
  _testOverrides = null,
}) {
  const restRes = arch.restoreArchiveBatch({
    convDir,
    archiveDir,
    brainDir: brainDir || _testOverrides?.brainDir || '',
    includeBrain: includeBrain !== false,
    batchName,
    checkRunning: () => false,
    onlineMode: true,
    retryOpts: _testOverrides?.retryOpts || FAST_RETRY_OPTS,
    ...(typeof _testOverrides?.moveBrainDirFn === 'function' ? { moveBrainDirFn: _testOverrides.moveBrainDirFn } : {}),
    lang,
  });
  const restoredCount = Number(restRes?.restoredCount) || 0;
  const restoredBrainCount = Number(restRes?.restoredBrainCount) || 0;
  const skippedCount = Number(restRes?.skippedCount) || 0;
  const skippedLockedCount = Number(restRes?.skippedLockedCount) || 0;
  const resolvedBatchName = restRes?.batchName || batchName;
  try {
    arch.writeLastArchiveResult?.(archiveDir, {
      action: 'restore-and-restart',
      ok: Boolean(restRes?.ok),
      code: restRes?.code || '',
      error: restRes?.error || '',
      onlineRestore: true,
      relaunched: false,
      restoredCount,
      restoredBrainCount,
      skippedCount,
      skippedLockedCount,
      batchName: resolvedBatchName,
    });
  } catch {}
  const freshBase = await rebuildFreshStorageHealth({
    upd,
    arch,
    convDir,
    archiveDir,
    brainDir,
    subagentMaxAgeHours: subagentMaxAgeHours ?? arch.AUTO_ARCHIVE_SUBAGENT_MAX_AGE_HOURS,
    guardState,
    autoArchiveOnExit,
    action: 'restore-archive',
    _testOverrides,
  });
  return {
    ...freshBase,
    ok: Boolean(restRes?.ok),
    ...(restRes?.ok ? {} : { code: restRes?.code || 'ONLINE_RESTORE_FAILED', error: restRes?.error || 'Online restore failed' }),
    action: 'restore-archive',
    scheduled: false,
    onlineRestore: true,
    relaunched: false,
    method: 'online-lock-safe',
    batchName: resolvedBatchName,
    restoredCount,
    restoredBrainCount,
    skippedCount,
    skippedLockedCount,
  };
}
