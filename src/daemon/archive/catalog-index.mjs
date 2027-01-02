// Obsidian Prism — Conversation archive catalog index extraction, merge & atomic queue persistence

import fs from 'node:fs';
import path from 'node:path';
import _fa from '../../utils/fs-atomic.cjs';
import {
  getDefaultArchiveDir,
  readSafeJsonObjectSync,
} from '../../../sidecars/daemon/archive-lock-guard.mjs';
import {
  GUID_RE,
  INDEX_FILENAME,
  MAX_CATALOG_ENTRIES,
  isRunningTrajectoryStatus,
} from './constants-and-io.mjs';

const {
  writeFileAtomicAsync,
  assertPathChainNoSymlinksAsync,
  ensureSafeDir,
  ensureSafeDirAsync,
  atomicWriteJsonSync,
} = _fa;

function parseSummaryTimeMs(raw) {
  if (raw === null || raw === undefined || raw === '') return 0;
  const toMs = (n) => (!Number.isFinite(n) || n <= 0 ? 0 : Math.floor(n < 1e11 ? n * 1000 : n));
  if (typeof raw === 'number') return toMs(raw);
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (!s) return 0;
    if (/^\d+(?:\.\d+)?$/.test(s)) return toMs(Number(s));
    const parsed = Date.parse(s);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  if (typeof raw === 'object') {
    const sec = Number(raw.seconds ?? raw.sec);
    if (Number.isFinite(sec) && sec > 0) {
      const nanos = Number(raw.nanos || 0);
      return Math.floor(sec * 1000 + (Number.isFinite(nanos) ? nanos / 1e6 : 0));
    }
  }
  return 0;
}

function parseGuidSet(src) {
  const out = new Set();
  if (!src) return out;
  const iter = src instanceof Set || Array.isArray(src) ? src : Object.keys(src);
  for (const raw of iter) {
    const id = String(raw || '').trim().toLowerCase();
    if (GUID_RE.test(id)) out.add(id);
  }
  return out;
}

export function extractCatalogIndexFromSummaries(rawSummaries, extraSignals = null) {
  const map = {};
  const protectedMainIds = parseGuidSet(extraSignals?.protectedMainIds);
  const chapterTitleIds = parseGuidSet(extraSignals?.chapterTitleIds);
  const discoveredSubs = new Map();
  if (extraSignals && extraSignals.discoveredSubagents) {
    const rawDisc = extraSignals.discoveredSubagents;
    const pairs =
      rawDisc instanceof Map
        ? [...rawDisc.entries()]
        : Array.isArray(rawDisc)
          ? rawDisc.map((x) => (typeof x === 'string' ? [x, {}] : [x?.id || x?.cascadeId || '', x || {}]))
          : typeof rawDisc === 'object'
            ? Object.entries(rawDisc)
            : [];
    for (const [rawId, info] of pairs) {
      const id = String(rawId || '').trim().toLowerCase();
      if (!GUID_RE.test(id)) continue;
      const pid = String(info?.parentId || info?.parentConversationId || '').trim().toLowerCase();
      discoveredSubs.set(id, {
        ...(GUID_RE.test(pid) && pid !== id ? { parentId: pid } : {}),
        ...(Number(info?.lastModifiedMs) > 0 ? { lastModifiedMs: Number(info.lastModifiedMs) } : {}),
      });
    }
  }

  const entries = Array.isArray(rawSummaries)
    ? rawSummaries.map((s) => [s?.id || s?.cascadeId || '', s])
    : Object.entries(rawSummaries || {});
  for (const [rawId, s] of entries) {
    const id = String(rawId || s?.id || s?.cascadeId || '').trim().toLowerCase();
    if (!GUID_RE.test(id) || !s || typeof s !== 'object') continue;
    const meta = s.trajectoryMetadata && typeof s.trajectoryMetadata === 'object' ? s.trajectoryMetadata : {};
    const rawParentId = String(
      s.parentConversationId ||
        meta.parentConversationId ||
        s.parentId ||
        s.parentCascadeId ||
        meta.parentCascadeId ||
        s.parentTrajectoryId ||
        meta.parentTrajectoryId ||
        ''
    )
      .trim()
      .toLowerCase();
    const parentId = rawParentId && rawParentId !== id ? rawParentId : '';
    const rawRootId = String(
      s.rootConversationId ||
        meta.rootConversationId ||
        s.rootId ||
        s.rootCascadeId ||
        meta.rootCascadeId ||
        ''
    )
      .trim()
      .toLowerCase();
    const rootId = rawRootId && rawRootId !== id ? rawRootId : '';
    const swarmId = String(s.swarmId || meta.swarmId || '').trim();
    const subagentName = String(s.subagentName || meta.subagentName || '').trim();
    const selfPoison = Boolean((rawParentId && rawParentId === id) || (!parentId && rawRootId && rawRootId === id));
    const explicitSubagent = Boolean(
      (s.subagent === true && !selfPoison) ||
        parentId ||
        rootId ||
        Number(meta.nestingDepth || s.nestingDepth || 0) > 0 ||
        s.isSubagent === true ||
        meta.isSubagent === true ||
        subagentName ||
        swarmId
    );
    const discInfo = discoveredSubs.get(id) || null;
    const isProtectedMain = protectedMainIds.has(id) && !explicitSubagent;
    const subagent = !isProtectedMain && (explicitSubagent || Boolean(discInfo && !chapterTitleIds.has(id)));
    const discParent =
      discInfo?.parentId && String(discInfo.parentId).trim().toLowerCase() !== id
        ? String(discInfo.parentId).trim().toLowerCase()
        : '';
    const resolvedParentId = parentId || discParent || '';
    const lastModifiedMs =
      parseSummaryTimeMs(s.lastModifiedTime) ||
      parseSummaryTimeMs(s.modifiedAt) ||
      parseSummaryTimeMs(s.updatedAt) ||
      parseSummaryTimeMs(s.createdTime) ||
      discInfo?.lastModifiedMs ||
      0;
    map[id] = {
      subagent,
      ...(isProtectedMain ? { protectedMain: true } : {}),
      ...(resolvedParentId ? { parentId: resolvedParentId } : {}),
      ...(rootId ? { rootId } : {}),
      status: String(s.status ?? ''),
      stepCount: Math.max(0, Number(s.stepCount ?? s.numTotalSteps ?? 0) || 0),
      title: String(s.summary || s.title || '').slice(0, 120),
      ...(lastModifiedMs > 0 ? { lastModifiedMs } : {}),
    };
  }

  // 补充写入通过主对话 invokeSubagent / delegatedConversations 发现但未出现在 Redux 摘要里的子代理
  for (const [id, discInfo] of discoveredSubs.entries()) {
    if (map[id]) continue;
    if (protectedMainIds.has(id) || chapterTitleIds.has(id)) continue;
    map[id] = {
      subagent: true,
      ...(discInfo.parentId ? { parentId: discInfo.parentId } : {}),
      status: '',
      stepCount: 0,
      title: '',
      source: 'discovered',
      ...(discInfo.lastModifiedMs > 0 ? { lastModifiedMs: discInfo.lastModifiedMs } : {}),
    };
  }

  // 将显式可见主对话白名单固化为 main，死守主对话
  for (const mainId of protectedMainIds) {
    if (!map[mainId]) {
      map[mainId] = {
        subagent: false,
        protectedMain: true,
        status: '',
        stepCount: 0,
        title: '',
      };
    }
  }
  return map;
}

const CATALOG_WRITE_QUEUES = new Map();
export const CATALOG_INFLIGHT_GUARDS = new Map();
const CATALOG_SYNC_EPOCHS = new Map();

export function normalizeArchiveKey(dir) {
  const r = path.resolve(String(dir || ''));
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

function mergeCatalogEntry(prev, next) {
  if (!prev) return next;
  if (prev.subagent === true && !next.subagent && !next.protectedMain) {
    return {
      ...prev,
      ...(next.title && !prev.title ? { title: next.title } : {}),
      ...(next.status ? { status: next.status } : {}),
      ...(Number(next.stepCount) > Number(prev.stepCount || 0) ? { stepCount: next.stepCount } : {}),
      ...(Number(next.lastModifiedMs) > Number(prev.lastModifiedMs || 0) ? { lastModifiedMs: next.lastModifiedMs } : {}),
    };
  }
  const prevMs = Number(prev.lastModifiedMs || 0);
  if (prev.protectedMain === true && (!next.subagent || next.source === 'discovered')) {
    const base = next.subagent ? prev : next;
    const nextMs = Number(base.lastModifiedMs || 0);
    const keepRun =
      isRunningTrajectoryStatus(prev.status) &&
      !isRunningTrajectoryStatus(base.status) &&
      (!base.status || (prevMs > 0 && prevMs > nextMs));
    return {
      ...base,
      subagent: false,
      protectedMain: true,
      ...(keepRun ? { status: prev.status } : {}),
      ...(prevMs > nextMs ? { lastModifiedMs: prevMs } : {}),
      ...(!base.title && prev.title ? { title: prev.title } : {}),
    };
  }
  const nextMs = Number(next.lastModifiedMs || 0);
  const keepRun =
    isRunningTrajectoryStatus(prev.status) &&
    !isRunningTrajectoryStatus(next.status) &&
    (!next.status || (prevMs > 0 && prevMs > nextMs));
  if (keepRun) {
    return {
      ...next,
      status: prev.status,
      ...(prevMs > nextMs ? { lastModifiedMs: prevMs } : {}),
      ...(Number(prev.stepCount || 0) > Number(next.stepCount || 0) ? { stepCount: prev.stepCount } : {}),
    };
  }
  return prevMs > nextMs ? { ...next, lastModifiedMs: prevMs } : next;
}

export function overlayGuardEntries(existing, guardSet) {
  if (!guardSet || guardSet.size === 0) return existing;
  let entries = { ...(existing?.entries || {}) };
  for (const batch of guardSet) {
    if (!batch.mergeExisting) entries = { ...batch.fresh };
    else for (const [id, ent] of Object.entries(batch.fresh)) entries[id] = mergeCatalogEntry(entries[id], ent);
  }
  return { ...(existing || { schema: 1 }), entries };
}

function buildMergedCatalogPayload(fresh, existing, mergeExisting, maxEntries) {
  let merged = fresh;
  if (mergeExisting && existing && existing.entries && typeof existing.entries === 'object') {
    merged = Object.create(null);
    for (const [rawId, prev] of Object.entries(existing.entries)) {
      const id = String(rawId || '').trim().toLowerCase();
      if (GUID_RE.test(id) && prev && typeof prev === 'object') merged[id] = prev;
    }
    for (const [id, next] of Object.entries(fresh)) merged[id] = mergeCatalogEntry(merged[id], next);
    const keys = Object.keys(merged);
    if (keys.length > maxEntries) {
      keys.sort((a, b) => (Number(merged[b]?.lastModifiedMs) || 0) - (Number(merged[a]?.lastModifiedMs) || 0));
      const trimmed = Object.create(null);
      for (let i = 0; i < maxEntries; i += 1) trimmed[keys[i]] = merged[keys[i]];
      merged = trimmed;
    }
  }
  const plainEntries = {};
  for (const [k, v] of Object.entries(merged)) plainEntries[k] = v;
  return { schema: 1, updatedAt: new Date().toISOString(), count: Object.keys(plainEntries).length, entries: plainEntries };
}

function prepareCatalogSave(rawSummaries, opts) {
  return {
    mergeExisting: opts?.mergeExisting !== false,
    maxEntries: Number.isInteger(opts?.maxEntries) && opts.maxEntries > 0 ? opts.maxEntries : MAX_CATALOG_ENTRIES,
    fresh: extractCatalogIndexFromSummaries(rawSummaries, opts?.extraSignals || null),
  };
}

export async function awaitCatalogIndexQueueAsync(archiveDir = getDefaultArchiveDir()) {
  const key = normalizeArchiveKey(archiveDir);
  while (CATALOG_WRITE_QUEUES.has(key)) await CATALOG_WRITE_QUEUES.get(key);
}

export function saveCatalogIndex(archiveDir, rawSummaries, opts = {}) {
  const safeArchive = ensureSafeDir(archiveDir);
  const key = normalizeArchiveKey(safeArchive);
  CATALOG_SYNC_EPOCHS.set(key, (CATALOG_SYNC_EPOCHS.get(key) || 0) + 1);
  const { mergeExisting, maxEntries, fresh } = prepareCatalogSave(rawSummaries, opts);
  const guardSet = CATALOG_INFLIGHT_GUARDS.get(key);
  const existing = mergeExisting ? overlayGuardEntries(loadCatalogIndex(safeArchive), guardSet) : null;
  if (!mergeExisting && guardSet) guardSet.clear();
  const payload = buildMergedCatalogPayload(fresh, existing, mergeExisting, maxEntries);
  const indexPath = path.join(safeArchive, INDEX_FILENAME);
  atomicWriteJsonSync(indexPath, payload);
  return { indexPath, count: payload.count, entries: payload.entries };
}

export function saveCatalogIndexAsync(archiveDir, rawSummaries, opts = {}) {
  const key = normalizeArchiveKey(archiveDir);
  const { mergeExisting, maxEntries, fresh } = prepareCatalogSave(rawSummaries, opts);
  let guardSet = CATALOG_INFLIGHT_GUARDS.get(key);
  if (!guardSet) {
    guardSet = new Set();
    CATALOG_INFLIGHT_GUARDS.set(key, guardSet);
  }
  const batch = { fresh, mergeExisting };
  guardSet.add(batch);
  const tail = CATALOG_WRITE_QUEUES.get(key) || Promise.resolve();
  const job = tail
    .catch(() => {})
    .then(async () => {
      const safeArchive = await ensureSafeDirAsync(archiveDir);
      const build = async () => {
        const existing = mergeExisting ? overlayGuardEntries(await loadCatalogIndexAsync(safeArchive), guardSet) : null;
        return buildMergedCatalogPayload(fresh, existing, mergeExisting, maxEntries);
      };
      let epochAtBuild = CATALOG_SYNC_EPOCHS.get(key) || 0;
      let payload = await build();
      const indexPath = path.join(safeArchive, INDEX_FILENAME);
      await assertPathChainNoSymlinksAsync(indexPath, 'target file');
      if ((CATALOG_SYNC_EPOCHS.get(key) || 0) !== epochAtBuild) {
        epochAtBuild = CATALOG_SYNC_EPOCHS.get(key) || 0;
        payload = await build();
      }
      await writeFileAtomicAsync(indexPath, JSON.stringify(payload, null, 2) + '\n', { mode: 0o600 });
      return { indexPath, count: payload.count, entries: payload.entries };
    });
  const tracked = job
    .catch(() => {})
    .then(() => {
      guardSet.delete(batch);
      if (guardSet.size === 0 && CATALOG_INFLIGHT_GUARDS.get(key) === guardSet) CATALOG_INFLIGHT_GUARDS.delete(key);
      if (CATALOG_WRITE_QUEUES.get(key) === tracked) CATALOG_WRITE_QUEUES.delete(key);
    });
  CATALOG_WRITE_QUEUES.set(key, tracked);
  return job;
}

function isValidCatalog(p) {
  return Boolean(p && p.schema === 1 && p.entries && typeof p.entries === 'object');
}

export function loadCatalogIndex(archiveDir) {
  const parsed = readSafeJsonObjectSync(archiveDir, INDEX_FILENAME, 'catalog index', 64 * 1024 * 1024);
  return isValidCatalog(parsed) ? parsed : null;
}

export async function loadCatalogIndexAsync(archiveDir) {
  try {
    const indexPath = path.join(path.resolve(archiveDir), INDEX_FILENAME);
    const st = await assertPathChainNoSymlinksAsync(indexPath, 'catalog index');
    if (!st || !st.isFile()) return null;
    const parsed = JSON.parse(await fs.promises.readFile(indexPath, 'utf8'));
    return isValidCatalog(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
