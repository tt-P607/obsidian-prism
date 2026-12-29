// Obsidian Prism 遥测磁盘缓存增量 WAL 日志、单遍 O(N log N) 字节预算裁剪与安全重放引擎（Tier 3）
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  GUID_RE,
  USAGE_CACHE_MAX_BYTES,
  USAGE_CACHE_MAX_PER_SCOPE,
  USAGE_CACHE_MAX_SCOPES,
  USAGE_CACHE_MAX_TOTAL_RECORDS,
} from './constants.mjs';
import { assertNotSymlinkSync, assertNotSymlinkAsync } from './fs-atomic.mjs';
import { normalizeUsageScopeKey, sanitizeUsageRecord, hasRealUsageRecord } from './telemetry-scope.mjs';

export const WAL_SUFFIX = '.wal.jsonl';
export const WAL_VERSION = 1;
export const WAL_COMPACT_MAX_BYTES = 512 * 1024;
export const WAL_COMPACT_MAX_OPS = 256;
export const WAL_MIN_SNAPSHOT_RECORDS = 16;
export const WAL_MIN_SNAPSHOT_BYTES = 16 * 1024;
export const WAL_MAX_INCREMENTAL_RATIO = 0.25;
export const WAL_MAX_READ_BYTES = 2 * 1024 * 1024;

const SKELETON_OVERHEAD_BYTES = 25; // {"version":2,"scopes":{}}
const O_NOFOLLOW = fs.constants.O_NOFOLLOW || 0;
const O_NONBLOCK = fs.constants.O_NONBLOCK || 0;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function resolveUsageWalPath(cacheFile) {
  return `${cacheFile}${WAL_SUFFIX}`;
}

export function utf8ByteLength(str) {
  const len = str.length;
  for (let i = 0; i < len; i += 1) {
    if (str.charCodeAt(i) >= 0x80) return Buffer.byteLength(str, 'utf8');
  }
  return len;
}

export function computePayloadDigestHex(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

function computeUsageRecordDigest(rec) {
  if (!rec || typeof rec !== 'object') return '';
  let dayCount = 0, totalTok = 0, totalCalls = 0;
  const days = rec.days;
  if (days && typeof days === 'object' && !Array.isArray(days)) {
    for (const k in days) {
      if (!Object.prototype.hasOwnProperty.call(days, k)) continue;
      const d = days[k];
      dayCount += 1;
      if (d && typeof d === 'object') {
        totalTok += Number(d.total || d.tokens || 0) || 0;
        totalCalls += Number(d.calls || 0) || 0;
      }
    }
  }
  return `${rec.cascadeId || ''}|${rec.stepCount || 0}|${rec.lastModifiedSec || 0}|${rec.dbMtimeSec || 0}|${rec.dbSize || 0}|${rec.calls || 0}|${rec.subagent ? 1 : 0}|${rec.parentId || ''}|${rec.title || ''}|${rec.workspace || ''}|${dayCount}:${totalTok}:${totalCalls}`;
}

function isPlainValueEqual(a, b, depth = 0) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return Number.isNaN(a) && Number.isNaN(b);
  if (depth > 12) return false;
  const isArrA = Array.isArray(a);
  if (isArrA !== Array.isArray(b)) return false;
  if (isArrA) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) if (!isPlainValueEqual(a[i], b[i], depth + 1)) return false;
    return true;
  }
  let countA = 0, countB = 0;
  for (const k in a) {
    if (!Object.prototype.hasOwnProperty.call(a, k) || a[k] === undefined) continue;
    countA += 1;
    if (!Object.prototype.hasOwnProperty.call(b, k) || b[k] === undefined || !isPlainValueEqual(a[k], b[k], depth + 1)) return false;
  }
  for (const k in b) if (Object.prototype.hasOwnProperty.call(b, k) && b[k] !== undefined) countB += 1;
  return countA === countB;
}

export function isUsageCacheEntryEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if ((a.stepCount || 0) !== (b.stepCount || 0) || (a.lastModifiedSec || 0) !== (b.lastModifiedSec || 0) || (a.dbMtimeSec || 0) !== (b.dbMtimeSec || 0) || (a.dbSize || 0) !== (b.dbSize || 0) || Boolean(a.wsResolved) !== Boolean(b.wsResolved) || Boolean(a.forkSliced) !== Boolean(b.forkSliced)) return false;
  if (a.record === b.record) return true;
  if (!a.record || !b.record || typeof a.record !== 'object' || typeof b.record !== 'object') return false;
  if (computeUsageRecordDigest(a.record) !== computeUsageRecordDigest(b.record)) return false;
  return isPlainValueEqual(a.record, b.record, 0);
}

export function normalizeUsageCacheEntry(id, v) {
  const sc = Number(v?.stepCount || 0);
  const lm = Number(v?.lastModifiedSec || 0);
  const dbMtimeSec = Number(v?.dbMtimeSec || 0);
  const dbSize = Number(v?.dbSize || 0);
  if (
    !GUID_RE.test(id)
    || !v?.record?.days
    || !(lm > 0)
    || !(sc > 0 || (dbMtimeSec > 0 && dbSize > 0) || hasRealUsageRecord(v.record))
  ) {
    return null;
  }
  const clean = sanitizeUsageRecord(id, v.record);
  return {
    healed: clean !== v.record,
    entry: {
      stepCount: Math.max(0, sc),
      lastModifiedSec: lm,
      ...(dbMtimeSec > 0 ? { dbMtimeSec } : {}),
      ...(dbSize > 0 ? { dbSize } : {}),
      ...(v.wsResolved ? { wsResolved: 1 } : {}),
      ...(v.forkSliced ? { forkSliced: 1 } : {}),
      record: clean,
    },
  };
}

export function isUsageCacheSubagentEntry(key, val) {
  const rec = val?.record;
  if (!rec || typeof rec !== 'object') return 0;
  const self = String(key || rec.cascadeId || '').trim().toLowerCase();
  const pid = String(rec.parentId || '').trim().toLowerCase();
  const rid = String(rec.rootId || rec.rootConversationId || '').trim().toLowerCase();
  if ((pid && pid === self) || (!pid && rid && rid === self)) return 0;
  if ((pid && pid !== self) || (rid && rid !== self)) return 1;
  return rec.subagent ? 1 : 0;
}

export function compareUsageCacheEntryPriority(aKey, aVal, bKey, bVal) {
  const aSub = isUsageCacheSubagentEntry(aKey, aVal);
  const bSub = isUsageCacheSubagentEntry(bKey, bVal);
  return aSub !== bSub ? aSub - bSub : (bVal?.lastModifiedSec || 0) - (aVal?.lastModifiedSec || 0);
}

export function maxLastModifiedSec(entries) {
  let newest = 0;
  for (const [, v] of entries) {
    const lm = v?.lastModifiedSec || 0;
    if (lm > newest) newest = lm;
  }
  return newest;
}

function calcScopesTotalBytes(preparedScopes, counts) {
  let total = SKELETON_OVERHEAD_BYTES;
  let activeScopes = 0;
  for (let i = 0; i < preparedScopes.length; i += 1) {
    const k = counts[i];
    if (k <= 0) continue;
    if (activeScopes > 0) total += 1;
    total += preparedScopes[i].shellBytes + preparedScopes[i].prefixBytes[k];
    activeScopes += 1;
  }
  return total;
}

// 单遍 O(N log N) 字节预算裁剪：每条记录最多 JSON.stringify 一次，纯整数前缀和二分定位精确截断线
export function buildUsageDiskCachePayload(tel) {
  if (!(tel?._usageDiskCache instanceof Map)) return null;
  const normalizedScopes = [];
  let totalCount = 0;
  for (const [rawScope, bucket] of tel._usageDiskCache.entries()) {
    const sc = normalizeUsageScopeKey(rawScope);
    if (!sc || !(bucket instanceof Map) || bucket.size === 0) continue;
    let entries = Array.from(bucket.entries());
    entries.sort((a, b) => compareUsageCacheEntryPriority(a[0], a[1], b[0], b[1]));
    if (entries.length > USAGE_CACHE_MAX_PER_SCOPE) {
      entries = entries.slice(0, USAGE_CACHE_MAX_PER_SCOPE);
      tel._usageDiskCache.set(sc, new Map(entries));
    }
    normalizedScopes.push({ scope: sc, entries, newestSec: maxLastModifiedSec(entries) });
    totalCount += entries.length;
  }
  normalizedScopes.sort((a, b) => b.newestSec - a.newestSec);
  if (normalizedScopes.length > USAGE_CACHE_MAX_SCOPES) normalizedScopes.length = USAGE_CACHE_MAX_SCOPES;
  if (totalCount > USAGE_CACHE_MAX_TOTAL_RECORDS) {
    const allItems = [];
    for (const s of normalizedScopes) {
      for (const [k, v] of s.entries) allItems.push({ scope: s.scope, key: k, val: v });
    }
    allItems.sort((a, b) => compareUsageCacheEntryPriority(a.key, a.val, b.key, b.val));
    const byScope = new Map();
    for (const it of allItems.slice(0, USAGE_CACHE_MAX_TOTAL_RECORDS)) {
      let arr = byScope.get(it.scope);
      if (!arr) byScope.set(it.scope, (arr = []));
      arr.push([it.key, it.val]);
    }
    normalizedScopes.length = 0;
    for (const [sc, entries] of byScope.entries()) {
      normalizedScopes.push({ scope: sc, entries, newestSec: maxLastModifiedSec(entries) });
    }
  }
  normalizedScopes.sort((a, b) => (b.newestSec || 0) - (a.newestSec || 0));

  // 单 scope 快路径：边序列化边累加精确 UTF-8 字节预算，越界立刻停止（避免无用 JSON.stringify）
  if (normalizedScopes.length === 1) {
    const s = normalizedScopes[0];
    const scopeKeyJson = JSON.stringify(s.scope);
    const items = [];
    let curBytes = SKELETON_OVERHEAD_BYTES + utf8ByteLength(scopeKeyJson) + 3;
    for (let i = 0; i < s.entries.length; i += 1) {
      const [k, v] = s.entries[i];
      const valJson = JSON.stringify(v);
      if (valJson === undefined) continue;
      const entryJson = `${JSON.stringify(k)}:${valJson}`;
      const delta = utf8ByteLength(entryJson) + (items.length > 0 ? 1 : 0);
      if (curBytes + delta > USAGE_CACHE_MAX_BYTES) break;
      items.push(entryJson);
      curBytes += delta;
    }
    const serialized = `{"version":2,"scopes":{${scopeKeyJson}:{${items.join(',')}}}}`;
    return curBytes <= USAGE_CACHE_MAX_BYTES ? { serialized, bytes: curBytes, records: items.length } : null;
  }

  const prepared = [];
  for (const s of normalizedScopes) {
    const n = s.entries.length;
    if (n === 0) continue;
    const scopeKeyJson = JSON.stringify(s.scope);
    const items = new Array(n);
    const prefixBytes = new Float64Array(n + 1);
    let itemCount = 0;
    for (let i = 0; i < n; i += 1) {
      const [k, v] = s.entries[i];
      const valJson = JSON.stringify(v);
      if (valJson === undefined) continue;
      const entryJson = `${JSON.stringify(k)}:${valJson}`;
      const entryBytes = utf8ByteLength(entryJson);
      items[itemCount] = entryJson;
      prefixBytes[itemCount + 1] = prefixBytes[itemCount] + entryBytes + (itemCount > 0 ? 1 : 0);
      itemCount += 1;
    }
    if (itemCount === 0) continue;
    items.length = itemCount;
    prepared.push({
      scopeKeyJson,
      shellBytes: utf8ByteLength(scopeKeyJson) + 3, // "scope":{}
      items,
      prefixBytes: prefixBytes.subarray(0, itemCount + 1),
    });
  }

  const counts = prepared.map((p) => p.items.length);
  let totalBytes = calcScopesTotalBytes(prepared, counts);

  if (totalBytes > USAGE_CACHE_MAX_BYTES) {
    const minCounts = prepared.map(() => 1);
    if (calcScopesTotalBytes(prepared, minCounts) > USAGE_CACHE_MAX_BYTES) {
      for (let i = 0; i < counts.length; i += 1) counts[i] = 1;
      for (let i = counts.length - 1; i >= 0; i -= 1) {
        if (calcScopesTotalBytes(prepared, counts) <= USAGE_CACHE_MAX_BYTES) break;
        counts[i] = 0;
      }
    } else {
      let lo = 0;
      let hi = 1;
      let best = minCounts;
      const probe = new Array(prepared.length);
      for (let iter = 0; iter < 24; iter += 1) {
        const mid = (lo + hi) * 0.5;
        for (let i = 0; i < prepared.length; i += 1) {
          const len = prepared[i].items.length;
          probe[i] = Math.max(1, Math.min(len, Math.floor(len * mid)));
        }
        if (calcScopesTotalBytes(prepared, probe) <= USAGE_CACHE_MAX_BYTES) {
          best = probe.slice();
          lo = mid;
        } else {
          hi = mid;
        }
      }
      for (let i = 0; i < prepared.length; i += 1) counts[i] = best[i];
      // 顺次贴满剩余字节预算（保最新 scope 主会话优先）
      let curBytes = calcScopesTotalBytes(prepared, counts);
      for (let i = 0; i < prepared.length; i += 1) {
        const p = prepared[i];
        while (counts[i] < p.items.length) {
          const nextIdx = counts[i];
          const delta = p.prefixBytes[nextIdx + 1] - p.prefixBytes[nextIdx];
          if (curBytes + delta > USAGE_CACHE_MAX_BYTES) break;
          curBytes += delta;
          counts[i] = nextIdx + 1;
        }
      }
    }
    totalBytes = calcScopesTotalBytes(prepared, counts);
  }

  if (totalBytes > USAGE_CACHE_MAX_BYTES) return null;

  const scopeChunks = [];
  let keptRecords = 0;
  for (let i = 0; i < prepared.length; i += 1) {
    const k = counts[i];
    if (k <= 0) continue;
    const p = prepared[i];
    const body = k === p.items.length ? p.items.join(',') : p.items.slice(0, k).join(',');
    scopeChunks.push(`${p.scopeKeyJson}:{${body}}`);
    keptRecords += k;
  }
  const serialized = `{"version":2,"scopes":{${scopeChunks.join(',')}}}`;
  const exactBytes = utf8ByteLength(serialized);
  if (exactBytes > USAGE_CACHE_MAX_BYTES) return null;
  return { serialized, bytes: exactBytes, records: keptRecords };
}

export function buildUsageDiskCacheSerialized(tel) {
  return buildUsageDiskCachePayload(tel)?.serialized ?? null;
}

export function markUsageCacheDirtyKey(tel, scopeKey, entryKey) {
  tel._usageCacheMutationSeq = (tel._usageCacheMutationSeq || 0) + 1;
  if (tel._usageForceFullSnapshot) return;
  if (!(tel._usageDirtyKeys instanceof Set)) tel._usageDirtyKeys = new Set();
  tel._usageDirtyKeys.add(`${scopeKey}\0${entryKey}`);
  if (tel._usageDirtyKeys.size > WAL_COMPACT_MAX_OPS) {
    tel._usageDirtyKeys.clear();
    tel._usageForceFullSnapshot = true;
  }
}

export function resetUsageDirtyTracking(tel, { forceFull = false } = {}) {
  if (tel._usageDirtyKeys instanceof Set) tel._usageDirtyKeys.clear();
  tel._usageForceFullSnapshot = Boolean(forceFull);
}

export function restoreUsageDirtyKeys(tel, batchKeys) {
  if (tel._usageForceFullSnapshot) return;
  if (!(batchKeys instanceof Set) || batchKeys.size === 0) {
    tel._usageForceFullSnapshot = true;
    return;
  }
  if (!(tel._usageDirtyKeys instanceof Set)) tel._usageDirtyKeys = new Set();
  for (const dk of batchKeys) tel._usageDirtyKeys.add(dk);
  if (tel._usageDirtyKeys.size > WAL_COMPACT_MAX_OPS) {
    tel._usageDirtyKeys.clear();
    tel._usageForceFullSnapshot = true;
  }
}

export function takeUsageDirtyBatch(tel) {
  if (tel._usageForceFullSnapshot) {
    tel._usageForceFullSnapshot = false;
    if (tel._usageDirtyKeys instanceof Set) tel._usageDirtyKeys.clear();
    return { forceFull: true, keys: null };
  }
  if (!(tel._usageDirtyKeys instanceof Set) || tel._usageDirtyKeys.size === 0) {
    return { forceFull: true, keys: null };
  }
  const keys = new Set(tel._usageDirtyKeys);
  tel._usageDirtyKeys.clear();
  return { forceFull: false, keys };
}

export function countUsageDiskCacheRecords(scopesMap) {
  if (!(scopesMap instanceof Map)) return 0;
  let total = 0;
  for (const bucket of scopesMap.values()) {
    if (bucket instanceof Map) total += bucket.size;
  }
  return total;
}

export function initUsageWalStats(tel, cacheFile, snap) {
  tel._usageWalStats = {
    path: cacheFile,
    bytes: Number(snap?.walBytes || 0),
    ops: Number(snap?.walOps || 0),
    snapshotRecords: Number(snap?.snapshotRecords || 0),
    snapshotBytes: Number(snap?.snapshotBytes || 0),
    snapshotExists: Boolean(snap?.snapshotExists),
    compactGen: tel._usageWalStats?.compactGen || 0,
  };
}

export function ensureUsageWalStatsSync(tel, cacheFile) {
  const cur = tel._usageWalStats;
  if (cur && cur.path === cacheFile) return cur;
  let snapshotExists = false;
  let snapshotBytes = 0;
  let walBytes = 0;
  try {
    const sst = fs.lstatSync(cacheFile, { throwIfNoEntry: false });
    if (sst && !sst.isSymbolicLink() && sst.isFile() && sst.size > 0) {
      snapshotExists = true;
      snapshotBytes = sst.size;
    }
  } catch {}
  try {
    const wst = fs.lstatSync(resolveUsageWalPath(cacheFile), { throwIfNoEntry: false });
    if (wst && !wst.isSymbolicLink() && wst.isFile()) walBytes = wst.size;
  } catch {}
  const next = {
    path: cacheFile,
    bytes: walBytes,
    ops: walBytes > 0 ? 1 : 0,
    snapshotRecords: snapshotExists ? countUsageDiskCacheRecords(tel._usageDiskCache) : 0,
    snapshotBytes,
    snapshotExists,
    compactGen: cur?.compactGen || 0,
  };
  tel._usageWalStats = next;
  return next;
}

export function buildUsageWalBatchBuffer(tel, batchKeys) {
  if (!(batchKeys instanceof Set) || batchKeys.size === 0 || !(tel._usageDiskCache instanceof Map)) return null;
  const seq = (tel._usageWalSeq = (tel._usageWalSeq || 0) + 1);
  const lines = [];
  for (const dk of batchKeys) {
    const sep = dk.indexOf('\0');
    if (sep <= 0) return null;
    const scope = dk.slice(0, sep);
    const key = dk.slice(sep + 1);
    const entry = tel._usageDiskCache.get(scope)?.get(key);
    if (!entry) return null; // 记录已被裁剪/删除，回退全量 Compact 保证一致性
    lines.push(`{"v":${WAL_VERSION},"op":"put","q":${seq},"s":${JSON.stringify(scope)},"k":${JSON.stringify(key)},"e":${JSON.stringify(entry)}}\n`);
  }
  if (lines.length === 0) return null;
  return { buf: Buffer.from(lines.join(''), 'utf8'), ops: lines.length, seq };
}

export function shouldUseWalAppend(tel, cacheFile, batchKeys, bufBytes = 0) {
  if (!batchKeys || batchKeys.size === 0) return false;
  const stats = ensureUsageWalStatsSync(tel, cacheFile);
  if (!stats.snapshotExists) return false;
  if (stats.snapshotBytes < WAL_MIN_SNAPSHOT_BYTES && stats.snapshotRecords < WAL_MIN_SNAPSHOT_RECORDS) {
    return false;
  }
  const baseCount = Math.max(stats.snapshotRecords, countUsageDiskCacheRecords(tel._usageDiskCache));
  const maxBatch = Math.max(8, Math.floor(baseCount * WAL_MAX_INCREMENTAL_RATIO));
  if (batchKeys.size > maxBatch) return false;
  if (stats.bytes >= WAL_COMPACT_MAX_BYTES || stats.ops >= WAL_COMPACT_MAX_OPS) return false;
  if (stats.bytes + bufBytes > WAL_COMPACT_MAX_BYTES || stats.ops + batchKeys.size > WAL_COMPACT_MAX_OPS) {
    return false;
  }
  return true;
}

export function recordUsageWalAppend(tel, cacheFile, byteLen, ops) {
  const stats = ensureUsageWalStatsSync(tel, cacheFile);
  stats.bytes += byteLen;
  stats.ops += ops;
}

export function recordUsageSnapshotCompact(tel, cacheFile, payloadBytes, payloadRecords, flushGen = 0) {
  tel._usageWalStats = {
    path: cacheFile,
    bytes: 0,
    ops: 0,
    snapshotRecords: payloadRecords,
    snapshotBytes: payloadBytes,
    snapshotExists: true,
    compactGen: Math.max(tel._usageWalStats?.compactGen || 0, flushGen),
  };
}

export function appendWalSync(walFile, dir, buf) {
  assertNotSymlinkSync(dir, 'usage cache directory');
  assertNotSymlinkSync(walFile, 'usage cache WAL file');
  const flags = fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_CREAT | O_NOFOLLOW;
  let fd = null;
  try {
    fd = fs.openSync(walFile, flags, 0o600);
    const st = fs.fstatSync(fd);
    if (!st.isFile()) throw new Error(`Usage cache WAL is not a regular file: ${walFile}`);
    let offset = 0;
    while (offset < buf.length) {
      const wrote = fs.writeSync(fd, buf, offset, buf.length - offset);
      if (wrote <= 0) throw new Error('Short write while appending usage cache WAL');
      offset += wrote;
    }
    try { fs.fsyncSync(fd); } catch {}
    fs.closeSync(fd);
    fd = null;
    try { fs.chmodSync(walFile, 0o600); } catch {}
  } catch (err) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
    throw err;
  }
}

export async function appendWalAsync(walFile, dir, buf, { shouldAbort = null } = {}) {
  const aborted = () => typeof shouldAbort === 'function' && Boolean(shouldAbort());
  if (aborted()) return false;
  await assertNotSymlinkAsync(dir, 'usage cache directory');
  await assertNotSymlinkAsync(walFile, 'usage cache WAL file');
  if (aborted()) return false;
  const flags = fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_CREAT | O_NOFOLLOW;
  let fh = null;
  try {
    fh = await fs.promises.open(walFile, flags, 0o600);
    const st = await fh.stat();
    if (!st.isFile()) throw new Error(`Usage cache WAL is not a regular file: ${walFile}`);
    if (aborted()) {
      await fh.close();
      fh = null;
      return false;
    }
    let offset = 0;
    while (offset < buf.length) {
      const { bytesWritten } = await fh.write(buf, offset, buf.length - offset);
      if (bytesWritten <= 0) throw new Error('Short write while appending usage cache WAL');
      offset += bytesWritten;
    }
    try { await fh.sync(); } catch {}
    await fh.close();
    fh = null;
    try { await fs.promises.chmod(walFile, 0o600); } catch {}
    return true;
  } catch (err) {
    if (fh !== null) {
      try { await fh.close(); } catch {}
    }
    throw err;
  }
}

export function clearWalSync(walFile) {
  let st = null;
  try { st = fs.lstatSync(walFile, { throwIfNoEntry: false }); } catch { return false; }
  if (!st) return true;
  if (st.isSymbolicLink() || !st.isFile()) return false;
  try {
    fs.unlinkSync(walFile);
    return true;
  } catch (err) {
    if (process.platform === 'win32' && ['EBUSY', 'EPERM', 'EACCES'].includes(err?.code)) {
      let fd = null;
      try {
        fd = fs.openSync(walFile, fs.constants.O_WRONLY | fs.constants.O_TRUNC | O_NOFOLLOW, 0o600);
        try { fs.fsyncSync(fd); } catch {}
        fs.closeSync(fd);
        return true;
      } catch {
        if (fd !== null) {
          try { fs.closeSync(fd); } catch {}
        }
      }
    }
    return false;
  }
}

export async function clearWalAsync(walFile) {
  let st = null;
  try { st = await fs.promises.lstat(walFile); } catch (err) { return err?.code === 'ENOENT'; }
  if (!st || st.isSymbolicLink() || !st.isFile()) return false;
  try {
    await fs.promises.unlink(walFile);
    return true;
  } catch (err) {
    if (process.platform === 'win32' && ['EBUSY', 'EPERM', 'EACCES'].includes(err?.code)) {
      let fh = null;
      try {
        fh = await fs.promises.open(walFile, fs.constants.O_WRONLY | fs.constants.O_TRUNC | O_NOFOLLOW, 0o600);
        try { await fh.sync(); } catch {}
        await fh.close();
        return true;
      } catch {
        if (fh !== null) {
          try { await fh.close(); } catch {}
        }
      }
    }
    return false;
  }
}

export function replayUsageWalIntoScopesSync(cacheFile, scopesMap) {
  const walFile = resolveUsageWalPath(cacheFile);
  let lst = null;
  try { lst = fs.lstatSync(walFile, { throwIfNoEntry: false }); } catch { return { walBytes: 0, walOps: 0, healedAny: false }; }
  if (!lst || lst.isSymbolicLink() || !lst.isFile()) return { walBytes: 0, walOps: 0, healedAny: false };
  if (lst.size === 0) return { walBytes: 0, walOps: 0, healedAny: false };
  if (lst.size > WAL_MAX_READ_BYTES) return { walBytes: lst.size, walOps: 0, healedAny: true };

  let text = '';
  let fd = null;
  try {
    fd = fs.openSync(walFile, fs.constants.O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size > WAL_MAX_READ_BYTES) return { walBytes: lst.size, walOps: 0, healedAny: true };
    const buf = Buffer.allocUnsafe(st.size);
    let offset = 0;
    while (offset < st.size) {
      const n = fs.readSync(fd, buf, offset, st.size - offset, offset);
      if (n <= 0) break;
      offset += n;
    }
    text = buf.toString('utf8', 0, offset);
  } catch {
    return { walBytes: 0, walOps: 0, healedAny: false };
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
  }

  let healedAny = false;
  let walOps = 0;
  const walSeqByKey = new Map();
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    let row = null;
    try { row = JSON.parse(line); } catch {
      healedAny = true;
      continue;
    }
    if (!isObject(row) || row.v !== WAL_VERSION || row.op !== 'put') {
      healedAny = true;
      continue;
    }
    const sc = normalizeUsageScopeKey(row.s);
    const rawId = typeof row.k === 'string' ? row.k : '';
    const norm = sc && GUID_RE.test(rawId) ? normalizeUsageCacheEntry(rawId, row.e) : null;
    if (!norm) {
      healedAny = true;
      continue;
    }
    if (norm.healed) healedAny = true;
    const idLow = rawId.toLowerCase();
    const rowSeq = Number.isFinite(Number(row.q)) ? Number(row.q) : 0;
    const dk = `${sc}\0${idLow}`;
    const prevWalSeq = walSeqByKey.get(dk);

    let bucket = scopesMap.get(sc);
    if (!bucket) {
      if (scopesMap.size >= USAGE_CACHE_MAX_SCOPES) {
        healedAny = true;
        continue;
      }
      bucket = new Map();
      scopesMap.set(sc, bucket);
    }
    const existing = bucket.get(idLow);
    if (existing) {
      const prevHasReal = hasRealUsageRecord(existing.record);
      const walHasReal = hasRealUsageRecord(norm.entry.record);
      const forkUpgrade = Boolean(norm.entry.forkSliced && !existing.forkSliced);
      if (prevHasReal && !walHasReal && !forkUpgrade) { healedAny = true; continue; }
      if (prevWalSeq !== undefined) {
        if (rowSeq < prevWalSeq) { healedAny = true; continue; }
      } else {
        if (norm.entry.lastModifiedSec < existing.lastModifiedSec) { healedAny = true; continue; }
        if (
          norm.entry.lastModifiedSec === existing.lastModifiedSec
          && norm.entry.stepCount < existing.stepCount
          && !forkUpgrade
        ) {
          healedAny = true;
          continue;
        }
      }
    } else if (bucket.size >= USAGE_CACHE_MAX_PER_SCOPE) {
      healedAny = true;
      continue;
    }
    bucket.set(idLow, norm.entry);
    walSeqByKey.set(dk, rowSeq);
    walOps += 1;
  }

  if (lst.size >= WAL_COMPACT_MAX_BYTES || walOps >= WAL_COMPACT_MAX_OPS) healedAny = true;
  return { walBytes: lst.size, walOps, healedAny };
}

export function writeSnapshotCompactSync(tel, cacheFile, writeFileAtomicSyncFn, flushGen) {
  const payload = buildUsageDiskCachePayload(tel);
  if (!payload) { tel._usageCacheDirty = true; tel._usageForceFullSnapshot = true; return false; }
  const digest = computePayloadDigestHex(payload.serialized);
  const stats = ensureUsageWalStatsSync(tel, cacheFile);
  if (tel._usageLastFlushedHash === digest && fs.existsSync(cacheFile) && !(stats.bytes > 0)) return true;
  writeFileAtomicSyncFn(cacheFile, payload.serialized, { mode: 0o600 });
  clearWalSync(resolveUsageWalPath(cacheFile));
  tel._usageLastFlushedHash = digest;
  recordUsageSnapshotCompact(tel, cacheFile, payload.bytes, payload.records, flushGen);
  return true;
}

export async function recoverLatestCompactAsync(tel, cacheFile, walFile, writeFileAtomicAsyncFn) {
  if (!(tel._usageDiskCache instanceof Map)) return;
  const latestGen = tel._usageCacheFlushGen;
  const latestPayload = buildUsageDiskCachePayload(tel);
  if (!latestPayload) return;
  const latestWrote = await writeFileAtomicAsyncFn(cacheFile, latestPayload.serialized, {
    mode: 0o600,
    shouldAbort: () => latestGen !== tel._usageCacheFlushGen || latestGen !== tel._usageCacheFlushEpoch,
  });
  if (latestWrote && latestGen === tel._usageCacheFlushGen) {
    await clearWalAsync(walFile);
    tel._usageLastFlushedHash = computePayloadDigestHex(latestPayload.serialized);
    recordUsageSnapshotCompact(tel, cacheFile, latestPayload.bytes, latestPayload.records, latestGen);
  }
}
