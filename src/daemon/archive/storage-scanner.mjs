// Obsidian Prism — Conversation storage scanner & Law 7b active/protectedMain archive eligibility classifier

import fs from 'node:fs';
import path from 'node:path';
import _fa from '../../utils/fs-atomic.cjs';
import {
  getDefaultArchiveDir,
  getDefaultConversationsDir,
} from '../../../sidecars/daemon/archive-lock-guard.mjs';
import { sanitizeTitleForReport } from '../../../sidecars/daemon/archive-workbench-i18n.mjs';
import {
  detectConservativeBrainSubagentsSync,
  getDefaultBrainDir,
} from '../../../sidecars/daemon/brain-archive.mjs';
import { detectConservativeBrainSubagentsAsync } from '../../../sidecars/daemon/brain-fallback-detect.mjs';
import {
  CATALOG_INFLIGHT_GUARDS,
  awaitCatalogIndexQueueAsync,
  extractCatalogIndexFromSummaries,
  loadCatalogIndex,
  loadCatalogIndexAsync,
  normalizeArchiveKey,
  overlayGuardEntries,
} from './catalog-index.mjs';
import {
  ASYNC_SCAN_LSTAT_CONCURRENCY,
  DB_FILE_RE,
  DEFAULT_KEEP_RECENT_MAIN,
  DEFAULT_MAIN_MAX_AGE_DAYS,
  DEFAULT_SUBAGENT_MAX_AGE_HOURS,
  TOP_CONSUMERS_LIMIT,
  WARN_LS_MEMORY_MB,
  WARN_SUBAGENT_MB,
  WARN_TOTAL_MB,
  isRunningTrajectoryStatus,
  normalizeNonNegativeThreshold,
  safeBrainDirStatAsync,
} from './constants-and-io.mjs';

const { assertPathChainNoSymlinks, assertPathChainNoSymlinksAsync } = _fa;

export function buildStorageScanReport({
  safeConvDir,
  safeArchiveDir,
  catalogEntries,
  catalogUpdatedAt,
  groups,
  totalBytes,
  walBytes,
  fileCount,
  subagentMaxAgeHours,
  mainMaxAgeDays,
  keepRecentMain,
  excluded,
  lsMemoryMb = null,
  now,
  hasConservativeFallback = false,
}) {
  const items = [];
  for (const g of groups.values()) {
    const info = catalogEntries ? catalogEntries[g.id] || null : null;
    const kind = info ? (info.subagent ? 'subagent' : 'main') : 'unknown';
    const fileMtimeMs = Math.max(g.dbMtimeMs || 0, g.walNonEmptyMtimeMs || 0) || g.mtimeMs || 0;
    const rpcMs = info && Number(info.lastModifiedMs) > 0 ? Number(info.lastModifiedMs) : 0;
    const activityMs = rpcMs > 0 ? rpcMs : fileMtimeMs;
    const ageMs = Math.max(0, now - activityMs);
    items.push({
      id: g.id,
      kind,
      subagent: kind === 'subagent',
      bytes: g.bytes,
      mb: Number((g.bytes / 1048576).toFixed(2)),
      mtimeMs: activityMs,
      ageHours: Number((ageMs / 3600000).toFixed(2)),
      ageDays: Number((ageMs / 86400000).toFixed(2)),
      status: info?.status || '',
      running: isRunningTrajectoryStatus(info?.status),
      stepCount: info?.stepCount || 0,
      title: info?.title || '',
      parentId: info?.parentId || '',
      protectedMain: Boolean(info?.protectedMain),
      files: g.files,
      excluded: excluded.has(g.id),
    });
  }

  const safeKeepRecentMain = normalizeNonNegativeThreshold(keepRecentMain, DEFAULT_KEEP_RECENT_MAIN, { integer: true });
  const safeSubagentMaxAgeHours = normalizeNonNegativeThreshold(subagentMaxAgeHours, DEFAULT_SUBAGENT_MAX_AGE_HOURS);
  const safeMainMaxAgeDays = normalizeNonNegativeThreshold(mainMaxAgeDays, DEFAULT_MAIN_MAX_AGE_DAYS);

  const mainItems = items.filter((it) => it.kind === 'main').sort((a, b) => b.mtimeMs - a.mtimeMs);
  const protectedMainIds = new Set(mainItems.slice(0, safeKeepRecentMain).map((it) => it.id));
  for (const it of mainItems) {
    if (it.protectedMain) protectedMainIds.add(it.id);
  }

  const subagentMinAgeMs = safeSubagentMaxAgeHours * 3600000;
  const mainMinAgeMs = safeMainMaxAgeDays * 86400000;
  const activeProtectedParentIds = new Set();
  for (const it of mainItems) {
    if (it.running || it.excluded || (it.protectedMain && now - it.mtimeMs < subagentMinAgeMs)) {
      activeProtectedParentIds.add(it.id);
    }
  }

  const archivableSubagents = [];
  const archivableOldMain = [];
  let subagentBytes = 0;
  let mainBytes = 0;
  let unknownBytes = 0;
  let subagentCount = 0;
  let mainCount = 0;
  let unknownCount = 0;

  for (const it of items) {
    if (it.kind === 'subagent') {
      subagentCount++;
      subagentBytes += it.bytes;
      const parentId = String(it.parentId || '').trim().toLowerCase();
      if (
        !it.excluded &&
        !it.running &&
        (!parentId || !activeProtectedParentIds.has(parentId)) &&
        now - it.mtimeMs >= subagentMinAgeMs
      ) {
        archivableSubagents.push(it);
      }
    } else if (it.kind === 'main') {
      mainCount++;
      mainBytes += it.bytes;
      if (!it.excluded && !it.running && !protectedMainIds.has(it.id) && now - it.mtimeMs >= mainMinAgeMs) {
        archivableOldMain.push(it);
      }
    } else {
      unknownCount++;
      unknownBytes += it.bytes;
    }
  }

  archivableSubagents.sort((a, b) => b.bytes - a.bytes);
  archivableOldMain.sort((a, b) => b.bytes - a.bytes);

  const topConsumers = [...items]
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, TOP_CONSUMERS_LIMIT)
    .map((it) => ({
      id: it.id,
      kind: it.kind,
      mb: it.mb,
      ageDays: it.ageDays,
      running: it.running,
      title: sanitizeTitleForReport(it.title),
    }));

  const mb1 = (b) => Number((b / 1048576).toFixed(1));
  const totalMb = mb1(totalBytes);
  const subagentMb = mb1(subagentBytes);
  const mainMb = mb1(mainBytes);
  const unknownMb = mb1(unknownBytes);
  const archivableSubagentBytes = archivableSubagents.reduce((s, x) => s + x.bytes, 0);
  const archivableOldMainBytes = archivableOldMain.reduce((s, x) => s + x.bytes, 0);
  const validLsMemMb =
    Number.isFinite(Number(lsMemoryMb)) && Number(lsMemoryMb) > 0 ? Number(Number(lsMemoryMb).toFixed(1)) : null;

  const warnReasons = [];
  if (totalMb >= WARN_TOTAL_MB) warnReasons.push('total');
  if (subagentMb >= WARN_SUBAGENT_MB) warnReasons.push('subagent');
  if (validLsMemMb !== null && validLsMemMb >= WARN_LS_MEMORY_MB) warnReasons.push('ls-memory');

  return {
    ok: true,
    convDir: safeConvDir,
    archiveDir: safeArchiveDir,
    hasCatalogIndex: Boolean(!hasConservativeFallback && catalogEntries && Object.keys(catalogEntries).length > 0),
    hasConservativeFallback: Boolean(hasConservativeFallback),
    catalogSource: hasConservativeFallback
      ? 'brain-fallback'
      : catalogEntries && Object.keys(catalogEntries).length > 0
        ? 'catalog'
        : 'none',
    catalogUpdatedAt,
    fileCount,
    conversationCount: items.length,
    totalBytes,
    totalMb,
    walMb: mb1(walBytes),
    mainCount,
    mainMb,
    subagentCount,
    subagentMb,
    unknownCount,
    unknownMb,
    archivableSubagentCount: archivableSubagents.length,
    archivableSubagentMb: mb1(archivableSubagentBytes),
    archivableOldMainCount: archivableOldMain.length,
    archivableOldMainMb: mb1(archivableOldMainBytes),
    lsMemoryMb: validLsMemMb,
    warn: warnReasons.length > 0,
    warnReasons,
    warnThresholds: { totalMb: WARN_TOTAL_MB, subagentMb: WARN_SUBAGENT_MB, lsMemoryMb: WARN_LS_MEMORY_MB },
    topConsumers,
    archivableSubagents,
    archivableOldMain,
  };
}

function recordScannedDbFile(groups, name, id, suffix, st) {
  let g = groups.get(id);
  if (!g) {
    g = { id, files: [], bytes: 0, mtimeMs: 0, dbMtimeMs: 0, walNonEmptyMtimeMs: 0, hasDb: false };
    groups.set(id, g);
  }
  g.files.push({ name, bytes: st.size, suffix });
  g.bytes += st.size;
  if (suffix === 'db') {
    g.hasDb = true;
    if (st.mtimeMs > g.dbMtimeMs) g.dbMtimeMs = st.mtimeMs;
  } else if (suffix === 'wal' && st.size > 0 && st.mtimeMs > g.walNonEmptyMtimeMs) {
    g.walNonEmptyMtimeMs = st.mtimeMs;
  }
  if (suffix !== 'shm' && st.mtimeMs > g.mtimeMs) g.mtimeMs = st.mtimeMs;
}

export function scanConversationStorage({
  convDir = getDefaultConversationsDir(),
  archiveDir = getDefaultArchiveDir(),
  brainDir = '',
  summaries = null,
  extraSignals = null,
  subagentMaxAgeHours = DEFAULT_SUBAGENT_MAX_AGE_HOURS,
  mainMaxAgeDays = DEFAULT_MAIN_MAX_AGE_DAYS,
  keepRecentMain = DEFAULT_KEEP_RECENT_MAIN,
  excludeIds = [],
  lsMemoryMb = null,
  now = Date.now(),
} = {}) {
  const safeConvDir = path.resolve(convDir);
  const safeArchiveDir = path.resolve(archiveDir);
  const convStat = assertPathChainNoSymlinks(safeConvDir, 'conversations directory');
  const excluded = new Set((excludeIds || []).map((x) => String(x || '').trim().toLowerCase()).filter(Boolean));
  let catalogEntries = null;
  let catalogUpdatedAt = null;
  if (summaries && typeof summaries === 'object') {
    catalogEntries = extractCatalogIndexFromSummaries(summaries, extraSignals);
    catalogUpdatedAt = new Date(now).toISOString();
  } else {
    const loaded = overlayGuardEntries(
      loadCatalogIndex(safeArchiveDir),
      CATALOG_INFLIGHT_GUARDS.get(normalizeArchiveKey(safeArchiveDir))
    );
    if (loaded) {
      catalogEntries = loaded.entries;
      catalogUpdatedAt = loaded.updatedAt || null;
    }
  }
  const groups = new Map();
  let totalBytes = 0;
  let walBytes = 0;
  let fileCount = 0;
  if (convStat && convStat.isDirectory()) {
    for (const dirent of fs.readdirSync(safeConvDir, { withFileTypes: true })) {
      if (dirent.isSymbolicLink() || !dirent.isFile()) continue;
      const m = DB_FILE_RE.exec(dirent.name);
      if (!m) continue;
      const id = m[1].toLowerCase();
      const suffix = m[2] ? m[2].toLowerCase() : 'db';
      let st;
      try {
        st = fs.lstatSync(path.join(safeConvDir, dirent.name));
        if (st.isSymbolicLink() || !st.isFile()) continue;
      } catch {
        continue;
      }
      fileCount++;
      totalBytes += st.size;
      if (suffix === 'wal' || suffix === 'shm') walBytes += st.size;
      recordScannedDbFile(groups, dirent.name, id, suffix, st);
    }
  }
  let hasConservativeFallback = false;
  if ((!catalogEntries || Object.keys(catalogEntries).length === 0) && groups.size > 0) {
    const resolvedBrainDir = getDefaultBrainDir({ convDir: safeConvDir, brainDir });
    const safeSubHours = normalizeNonNegativeThreshold(subagentMaxAgeHours, DEFAULT_SUBAGENT_MAX_AGE_HOURS);
    const fbItems = [...groups.values()].map((g) => ({
      id: g.id,
      activityMs: Math.max(g.dbMtimeMs || 0, g.walNonEmptyMtimeMs || 0) || g.mtimeMs || 0,
    }));
    const fbEntries = detectConservativeBrainSubagentsSync({
      brainDir: resolvedBrainDir,
      items: fbItems,
      now,
      minAgeMs: safeSubHours * 3600000,
    });
    if (Object.keys(fbEntries).length > 0) {
      catalogEntries = fbEntries;
      hasConservativeFallback = true;
    }
  }
  return buildStorageScanReport({
    safeConvDir,
    safeArchiveDir,
    catalogEntries,
    catalogUpdatedAt,
    groups,
    totalBytes,
    walBytes,
    fileCount,
    subagentMaxAgeHours,
    mainMaxAgeDays,
    keepRecentMain,
    excluded,
    lsMemoryMb,
    now,
    hasConservativeFallback,
  });
}

export async function scanConversationStorageAsync({
  convDir = getDefaultConversationsDir(),
  archiveDir = getDefaultArchiveDir(),
  brainDir = '',
  summaries = null,
  extraSignals = null,
  subagentMaxAgeHours = DEFAULT_SUBAGENT_MAX_AGE_HOURS,
  mainMaxAgeDays = DEFAULT_MAIN_MAX_AGE_DAYS,
  keepRecentMain = DEFAULT_KEEP_RECENT_MAIN,
  excludeIds = [],
  lsMemoryMb = null,
  now = Date.now(),
  concurrency = ASYNC_SCAN_LSTAT_CONCURRENCY,
} = {}) {
  const safeConvDir = path.resolve(convDir);
  const safeArchiveDir = path.resolve(archiveDir);
  const convStat = await assertPathChainNoSymlinksAsync(safeConvDir, 'conversations directory');
  const excluded = new Set((excludeIds || []).map((x) => String(x || '').trim().toLowerCase()).filter(Boolean));
  let catalogEntries = null;
  let catalogUpdatedAt = null;
  if (summaries && typeof summaries === 'object') {
    catalogEntries = extractCatalogIndexFromSummaries(summaries, extraSignals);
    catalogUpdatedAt = new Date(now).toISOString();
  } else {
    await awaitCatalogIndexQueueAsync(safeArchiveDir);
    const loaded = await loadCatalogIndexAsync(safeArchiveDir);
    if (loaded) {
      catalogEntries = loaded.entries;
      catalogUpdatedAt = loaded.updatedAt || null;
    }
  }
  const groups = new Map();
  let totalBytes = 0;
  let walBytes = 0;
  let fileCount = 0;
  if (convStat && convStat.isDirectory()) {
    const dirents = await fs.promises.readdir(safeConvDir, { withFileTypes: true });
    const candidates = [];
    for (const dirent of dirents) {
      if (dirent.isSymbolicLink() || !dirent.isFile()) continue;
      const m = DB_FILE_RE.exec(dirent.name);
      if (!m) continue;
      candidates.push({
        name: dirent.name,
        id: m[1].toLowerCase(),
        suffix: m[2] ? m[2].toLowerCase() : 'db',
        fullPath: path.join(safeConvDir, dirent.name),
      });
    }
    const stats = new Array(candidates.length).fill(null);
    const maxWorkers = Math.max(1, Math.min(Number(concurrency) || ASYNC_SCAN_LSTAT_CONCURRENCY, candidates.length));
    let cursor = 0;
    const worker = async () => {
      while (true) {
        const idx = cursor++;
        if (idx >= candidates.length) return;
        try {
          const st = await fs.promises.lstat(candidates[idx].fullPath);
          if (!st.isSymbolicLink() && st.isFile()) stats[idx] = st;
        } catch {}
      }
    };
    if (candidates.length > 0) await Promise.all(Array.from({ length: maxWorkers }, () => worker()));
    for (let i = 0; i < candidates.length; i++) {
      const st = stats[i];
      if (!st) continue;
      const { name, id, suffix } = candidates[i];
      fileCount++;
      totalBytes += st.size;
      if (suffix === 'wal' || suffix === 'shm') walBytes += st.size;
      recordScannedDbFile(groups, name, id, suffix, st);
    }
  }
  let hasConservativeFallback = false;
  if ((!catalogEntries || Object.keys(catalogEntries).length === 0) && groups.size > 0) {
    const resolvedBrainDir = getDefaultBrainDir({ convDir: safeConvDir, brainDir });
    const safeSubHours = normalizeNonNegativeThreshold(subagentMaxAgeHours, DEFAULT_SUBAGENT_MAX_AGE_HOURS);
    const fbItems = [...groups.values()].map((g) => ({
      id: g.id,
      activityMs: Math.max(g.dbMtimeMs || 0, g.walNonEmptyMtimeMs || 0) || g.mtimeMs || 0,
    }));
    const fbEntries = await detectConservativeBrainSubagentsAsync({
      brainDir: resolvedBrainDir,
      items: fbItems,
      now,
      minAgeMs: safeSubHours * 3600000,
      statRootFn: safeBrainDirStatAsync,
    });
    if (Object.keys(fbEntries).length > 0) {
      catalogEntries = fbEntries;
      hasConservativeFallback = true;
    }
  }
  return buildStorageScanReport({
    safeConvDir,
    safeArchiveDir,
    catalogEntries,
    catalogUpdatedAt,
    groups,
    totalBytes,
    walBytes,
    fileCount,
    subagentMaxAgeHours,
    mainMaxAgeDays,
    keepRecentMain,
    excluded,
    lsMemoryMb,
    now,
    hasConservativeFallback,
  });
}
