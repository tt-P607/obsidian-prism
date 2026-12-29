// Local usage ledger bounded file cache, parallel I/O pool, fast dateKey lookup,
// and prune hysteresis controller. Pure daemon-side helper (0 browser bundle cost).
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { classifyQuotaGroupId, dateKey, weekStart } from './usage-keys.mjs';

export const DEFAULT_IO_CONCURRENCY = 16;
export const MAX_CACHE_ENTRIES = 2048;
export const MAX_CACHE_BYTES = 16 * 1024 * 1024;
export const MAX_SINGLE_FILE_BYTES = 1024 * 1024;
const ROW_KEYS = ['uncached', 'cacheRead', 'cacheWrite', 'output'];
const DATE_SLOT_MS = 900000; // 15 min: every IANA offset & DST boundary is a multiple of 15 min.
const DATE_SLOT_CACHE_MAX = 4096;
const DATE_TZ_CACHE_MAX = 16;
const DATE_SLOT_CACHES = new Map();

const rowSum = (r) => (r.uncached ?? 0) + (r.cacheRead ?? 0) + (r.cacheWrite ?? 0) + (r.output ?? 0);
const estimateRowBytes = (r) => 192 + r.model.length * 2;
const normalizeRow = (r) => ({
  id: r.id,
  at: r.at,
  model: r.model,
  uncached: r.uncached,
  cacheRead: r.cacheRead,
  cacheWrite: r.cacheWrite,
  output: r.output,
  partial: Boolean(r.partial),
});
const sameFingerprint = (entry, st) => Boolean(
  entry &&
  st &&
  entry.mtimeMs === st.mtimeMs &&
  entry.size === st.size &&
  (entry.ctimeMs ?? -1) === (st.ctimeMs ?? -1) &&
  (entry.ino ?? -1) === (st.ino ?? -1)
);
const isDeterministicReadError = (err) => (
  err instanceof SyntaxError ||
  err?.code === 'USAGE_READ_BUDGET' ||
  err?.message === 'Invalid ledger'
);

export function fastDateKey(time, zone = 'Asia/Shanghai') {
  let slotMap = DATE_SLOT_CACHES.get(zone);
  if (!slotMap) {
    slotMap = new Map();
    if (DATE_SLOT_CACHES.size >= DATE_TZ_CACHE_MAX) {
      DATE_SLOT_CACHES.delete(DATE_SLOT_CACHES.keys().next().value);
    }
    DATE_SLOT_CACHES.set(zone, slotMap);
  }
  const slot = Math.floor(time / DATE_SLOT_MS);
  const hit = slotMap.get(slot);
  if (hit !== undefined) return hit;
  const formatted = dateKey(time, zone);
  if (slotMap.size >= DATE_SLOT_CACHE_MAX) {
    slotMap.delete(slotMap.keys().next().value);
  }
  slotMap.set(slot, formatted);
  return formatted;
}

export async function runBoundedPool(items, concurrency, worker, isCurrent = null) {
  const list = Array.isArray(items) ? items : [];
  const results = new Array(list.length);
  if (!list.length) return results;
  const limit = Math.max(1, Math.min(list.length, Number.isInteger(concurrency) && concurrency > 0 ? concurrency : DEFAULT_IO_CONCURRENCY));
  let cursor = 0;
  let aborted = false;
  const runWorker = async () => {
    while (!aborted) {
      if (isCurrent && !isCurrent()) {
        aborted = true;
        return;
      }
      const idx = cursor++;
      if (idx >= list.length) return;
      results[idx] = await worker(list[idx], idx);
    }
  };
  await Promise.all(Array.from({ length: limit }, runWorker));
  return results;
}

export class PruneHysteresis {
  constructor({
    maxFiles = 256,
    writeThreshold = 20,
    cooldownMs = 60000,
    minGapMs = 10000,
    hysteresis = null,
    now = Date.now,
  } = {}) {
    this.maxFiles = Number.isInteger(maxFiles) && maxFiles > 0 ? maxFiles : 256;
    this.writeThreshold = Number.isInteger(writeThreshold) && writeThreshold > 0 ? writeThreshold : 20;
    this.cooldownMs = Number.isFinite(cooldownMs) && cooldownMs >= 0 ? cooldownMs : 60000;
    this.minGapMs = Number.isFinite(minGapMs) && minGapMs >= 0 ? minGapMs : 10000;
    this.hysteresis = Number.isInteger(hysteresis) && hysteresis >= 0
      ? hysteresis
      : Math.max(16, Math.ceil(this.maxFiles * 0.1));
    this.now = now;
    this.knownFileCount = null;
    this.pruneWrites = 0;
    this.lastPruneAt = 0;
    this.stuck = false;
  }

  noteScanResult(totalBefore, removed) {
    const next = Math.max(0, totalBefore - removed);
    this.knownFileCount = next;
    this.pruneWrites = 0;
    this.lastPruneAt = this.now();
    this.stuck = next > this.maxFiles;
  }

  noteScanError() {
    this.pruneWrites = 0;
    this.lastPruneAt = this.now();
  }

  shouldPrune(isNewFile) {
    if (isNewFile && this.knownFileCount !== null) this.knownFileCount += 1;
    this.pruneWrites += 1;
    const ts = this.now();
    const sinceLast = this.lastPruneAt > 0 ? ts - this.lastPruneAt : Infinity;
    if (this.stuck) {
      return sinceLast >= this.cooldownMs || this.pruneWrites >= this.writeThreshold;
    }
    if (this.knownFileCount === null) return true;
    if (this.knownFileCount <= this.maxFiles) {
      return this.pruneWrites >= this.writeThreshold;
    }
    if (this.lastPruneAt > 0 && sinceLast < this.minGapMs && this.pruneWrites < this.writeThreshold) {
      return false;
    }
    if (this.knownFileCount < this.maxFiles + this.hysteresis && sinceLast < this.cooldownMs && this.pruneWrites < this.writeThreshold) {
      return false;
    }
    return true;
  }
}

function finalizeSummarySnapshot(agg, { accountKey, timeZone, today, now, source, allBuckets, hasSpecs }) {
  const days = [...agg.daily.values()].sort((a, b) => a.date.localeCompare(b.date));
  const sumDay = (day) => {
    let total = 0;
    for (const m of Object.values(day.models)) total += m.total;
    return total;
  };
  const weekFrom = weekStart(today);
  const monthPrefix = today.slice(0, 7);
  let todayTokens = 0;
  let weekTokens = 0;
  let monthTokens = 0;
  let daysTotal = 0;
  for (const d of days) {
    const dt = sumDay(d);
    daysTotal += dt;
    if (d.date === today) todayTokens += dt;
    if (d.date >= weekFrom && d.date <= today) weekTokens += dt;
    if (d.date.slice(0, 7) === monthPrefix && d.date <= today) monthTokens += dt;
  }
  const value = {
    accountKey,
    timeZone,
    today,
    days,
    models: [...agg.modelCounts.keys()].sort(),
    todayTokens,
    weekTokens,
    monthTokens,
    totalTokens: daysTotal + agg.unknownTokens,
    unknownTokens: agg.unknownTokens,
    unknownRequests: agg.unknownRequests,
    partialRequests: agg.partialRequests,
    unreadableFiles: agg.unreadable,
    requests: agg.requests,
    firstDate: days[0]?.date || null,
    updatedAt: new Date(now).toISOString(),
    source,
    ...(allBuckets ? { accountsCount: agg.activeAccountCounts.size } : {}),
  };
  if (hasSpecs) {
    const clonedCounts = {};
    for (const [k, v] of Object.entries(agg.windowCounts)) {
      clonedCounts[k] = { observedTokens: v.observedTokens, requests: v.requests };
    }
    Object.defineProperty(value, '_quotaWindowCounts', {
      value: clonedCounts,
      enumerable: false,
      configurable: true,
    });
  }
  return value;
}

function applyRowToAgg(agg, r, sign, { timeZone, isQuotaAcct, specs, groupInfos, touchedDays }) {
  const tokens = rowSum(r);
  const nextModelCount = (agg.modelCounts.get(r.model) || 0) + sign;
  if (nextModelCount > 0) agg.modelCounts.set(r.model, nextModelCount);
  else agg.modelCounts.delete(r.model);
  if (r.partial) agg.partialRequests += sign;
  if (isQuotaAcct && specs.length && r.at !== null) {
    const gid = classifyQuotaGroupId(groupInfos, r.model);
    for (const spec of specs) {
      if (spec.groupId === gid && r.at >= spec.startAt && r.at <= spec.endAt) {
        const cur = agg.windowCounts[spec.id] || { observedTokens: 0, requests: 0 };
        cur.observedTokens += tokens * sign;
        cur.requests += sign;
        if (cur.requests > 0) agg.windowCounts[spec.id] = cur;
        else delete agg.windowCounts[spec.id];
      }
    }
  }
  if (r.at === null) {
    agg.unknownTokens += tokens * sign;
    agg.unknownRequests += sign;
    return;
  }
  const date = fastDateKey(r.at, timeZone);
  let day = agg.daily.get(date);
  if (touchedDays && !touchedDays.has(date)) {
    if (day) {
      day = { date, models: { ...day.models } };
      agg.daily.set(date, day);
    }
    touchedDays.add(date);
  }
  if (!day) {
    if (sign < 0) return;
    day = { date, models: {} };
    agg.daily.set(date, day);
  }
  let bucket = day.models[r.model];
  if (touchedDays && bucket) {
    bucket = { ...bucket };
    day.models[r.model] = bucket;
  }
  if (!bucket) {
    if (sign < 0) return;
    bucket = { uncached: 0, cacheRead: 0, cacheWrite: 0, output: 0, total: 0, requests: 0 };
    day.models[r.model] = bucket;
  }
  for (const key of ROW_KEYS) bucket[key] += (r[key] ?? 0) * sign;
  bucket.total += tokens * sign;
  bucket.requests += sign;
  if (bucket.requests <= 0) {
    delete day.models[r.model];
    if (!Object.keys(day.models).length) agg.daily.delete(date);
  }
}

export class UsageFileCache {
  constructor({
    maxEntries = MAX_CACHE_ENTRIES,
    maxBytes = MAX_CACHE_BYTES,
    maxSingleFileBytes = MAX_SINGLE_FILE_BYTES,
    concurrency = DEFAULT_IO_CONCURRENCY,
    statFn = stat,
    readdirFn = readdir,
  } = {}) {
    this.maxEntries = Number.isInteger(maxEntries) && maxEntries > 0 ? maxEntries : MAX_CACHE_ENTRIES;
    this.maxBytes = Number.isInteger(maxBytes) && maxBytes > 0 ? maxBytes : MAX_CACHE_BYTES;
    this.maxSingleFileBytes = Number.isInteger(maxSingleFileBytes) && maxSingleFileBytes > 0 ? maxSingleFileBytes : MAX_SINGLE_FILE_BYTES;
    this.concurrency = Number.isInteger(concurrency) && concurrency > 0 ? concurrency : DEFAULT_IO_CONCURRENCY;
    this.statFn = statFn;
    this.readdirFn = readdirFn;
    this.entries = new Map();
    this.totalBytes = 0;
    this.evictedSinceScan = false;
    this.aggStates = new Map();
    this.deltaUnsafe = false;
    this.scopeFiles = new Map();
    this.metrics = { statCalls: 0, cacheHits: 0, cacheMisses: 0, negativeHits: 0, evictions: 0, deltaUpdates: 0 };
  }

  get size() {
    return this.entries.size;
  }

  clear() {
    this.entries.clear();
    this.totalBytes = 0;
    this.evictedSinceScan = false;
    this.aggStates.clear();
    this.deltaUnsafe = false;
    this.scopeFiles.clear();
  }

  clearAggStates() {
    this.aggStates.clear();
    this.deltaUnsafe = false;
  }

  _deleteEntry(file) {
    const old = this.entries.get(file);
    if (!old) return null;
    this.entries.delete(file);
    this.totalBytes = Math.max(0, this.totalBytes - old.bytes);
    return old;
  }

  _setEntry(file, entry) {
    const prev = this._deleteEntry(file);
    if (entry.bytes > this.maxSingleFileBytes) {
      this.evictedSinceScan = true;
      this.deltaUnsafe = true;
      return { prev, stored: false };
    }
    this.entries.set(file, entry);
    this.totalBytes += entry.bytes;
    while (this.entries.size > this.maxEntries || this.totalBytes > this.maxBytes) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      this._deleteEntry(oldestKey);
      this.evictedSinceScan = true;
      this.deltaUnsafe = true;
      this.metrics.evictions += 1;
    }
    return { prev, stored: true };
  }

  recordWrite(file, account, records, st) {
    const rows = Array.isArray(records) ? records.map(normalizeRow) : [];
    const bytes = 128 + rows.reduce((n, r) => n + estimateRowBytes(r), 0);
    const nextEntry = {
      file,
      account,
      mtimeMs: st?.mtimeMs ?? -1,
      size: st?.size ?? -1,
      ctimeMs: st?.ctimeMs ?? -1,
      ino: st?.ino ?? -1,
      invalid: false,
      rows,
      hasRecords: rows.length > 0,
      bytes,
    };
    const prevCached = this.entries.get(file) || null;
    const { stored } = this._setEntry(file, nextEntry);
    if (!stored || !st || !this.aggStates.size) {
      this.deltaUnsafe = true;
      for (const agg of this.aggStates.values()) agg.pendingDeltas.clear();
      return;
    }
    for (const agg of this.aggStates.values()) {
      if (!agg.allBuckets && agg.scope !== account) continue;
      if (!prevCached && agg.fileSet.has(file)) {
        agg.deltaUnsafe = true;
        agg.pendingDeltas.clear();
        continue;
      }
      const existingDelta = agg.pendingDeltas.get(file);
      if (!existingDelta) {
        agg.pendingDeltas.set(file, {
          file,
          account,
          prevRows: prevCached?.invalid ? null : (prevCached?.rows || null),
          prevInvalid: Boolean(prevCached?.invalid),
          prevKnown: Boolean(prevCached),
          nextRows: rows,
        });
      } else {
        existingDelta.nextRows = rows;
      }
    }
    const set = this.scopeFiles.get(account);
    if (set) set.add(file);
  }

  deleteFile(file, account = null) {
    this._deleteEntry(file);
    if (account && this.scopeFiles.has(account)) {
      this.scopeFiles.get(account).delete(file);
    }
    this.deltaUnsafe = true;
    this.aggStates.clear();
  }

  tryDelta(cacheKey, ctx) {
    if (this.deltaUnsafe || this.evictedSinceScan) return null;
    const agg = this.aggStates.get(cacheKey);
    if (!agg || agg.deltaUnsafe || !agg.pendingDeltas.size) return null;
    const { allBuckets, scope, localScope, quotaAccount, specs, groupInfos, timeZone, today, now, source } = ctx;
    if (agg.today !== today || agg.timeZone !== timeZone || agg.winSig !== ctx.winSig) return null;
    if (agg.hasDuplicates) return null;

    // Abort delta if any touched file lacks baseline or shares any row ID with another file.
    for (const d of agg.pendingDeltas.values()) {
      if (!allBuckets && d.account !== scope) continue;
      if (d.prevInvalid) return null;
      if (!d.prevKnown && agg.fileSet.has(d.file)) return null;
      const oldIds = new Set((d.prevRows || []).map((r) => r.id));
      for (const r of d.nextRows) {
        const owner = agg.idOwner.get(r.id);
        if (owner !== undefined && owner !== d.file) return null;
        if (!oldIds.has(r.id) && owner === d.file) return null;
      }
      for (const r of d.prevRows || []) {
        const owner = agg.idOwner.get(r.id);
        if (owner !== undefined && owner !== d.file) return null;
      }
    }

    const touchedDays = new Set();
    let applied = 0;
    for (const d of agg.pendingDeltas.values()) {
      if (!allBuckets && d.account !== scope) continue;
      applied += 1;
      const isQuotaAcct = d.account === quotaAccount;
      const prevRows = d.prevRows || [];
      const prevNonEmpty = prevRows.length > 0;
      const nextNonEmpty = d.nextRows.length > 0;
      if (d.account !== localScope) {
        if (prevNonEmpty && !nextNonEmpty) {
          const cnt = (agg.activeAccountCounts.get(d.account) || 1) - 1;
          if (cnt > 0) agg.activeAccountCounts.set(d.account, cnt);
          else agg.activeAccountCounts.delete(d.account);
        } else if (!prevNonEmpty && nextNonEmpty) {
          agg.activeAccountCounts.set(d.account, (agg.activeAccountCounts.get(d.account) || 0) + 1);
        }
      }
      for (const r of prevRows) {
        applyRowToAgg(agg, r, -1, { timeZone, isQuotaAcct, specs, groupInfos, touchedDays });
        agg.idOwner.delete(r.id);
      }
      for (const r of d.nextRows) {
        applyRowToAgg(agg, r, 1, { timeZone, isQuotaAcct, specs, groupInfos, touchedDays });
        agg.idOwner.set(r.id, d.file);
      }
      agg.requests += d.nextRows.length - prevRows.length;
      agg.fileSet.add(d.file);
    }

    agg.pendingDeltas.clear();
    if (!applied) return null;
    this.metrics.deltaUpdates += 1;
    return finalizeSummarySnapshot(agg, {
      accountKey: allBuckets ? 'all-local' : scope,
      timeZone,
      today,
      now,
      source,
      allBuckets,
      hasSpecs: specs.length > 0,
    });
  }

  _buildFromResolvedEntries(items, ctx, complete) {
    const { cacheKey, allBuckets, scope, localScope, quotaAccount, specs, groupInfos, timeZone, today, now, source, winSig } = ctx;
    const seen = new Map();
    const idOwner = new Map();
    const acctIds = new Set();
    const activeAccountCounts = new Map();
    const fileSet = new Set();
    let unreadable = 0;
    let hasDuplicates = false;
    const perFileHasRecords = new Map();

    for (const item of items) {
      if (!item) continue;
      fileSet.add(item.file);
      if (item.invalid) {
        unreadable += 1;
        continue;
      }
      if (item.account !== localScope && item.hasRecords) {
        perFileHasRecords.set(item.account, (perFileHasRecords.get(item.account) || 0) + 1);
      }
      const isQuotaAcct = item.account === quotaAccount;
      for (const r of item.rows) {
        const prevOwner = idOwner.get(r.id);
        if (prevOwner !== undefined && prevOwner !== item.file) hasDuplicates = true;
        else idOwner.set(r.id, item.file);
        const previous = seen.get(r.id);
        if (!previous || rowSum(r) > rowSum(previous)) seen.set(r.id, r);
        if (isQuotaAcct) acctIds.add(r.id);
      }
    }
    for (const [acct, count] of perFileHasRecords) activeAccountCounts.set(acct, count);

    const daily = new Map();
    const modelCounts = new Map();
    const windowCounts = {};
    let unknownTokens = 0;
    let unknownRequests = 0;
    let partialRequests = 0;

    for (const r of seen.values()) {
      modelCounts.set(r.model, (modelCounts.get(r.model) || 0) + 1);
      if (r.partial) partialRequests += 1;
      if (specs.length && r.at !== null && acctIds.has(r.id)) {
        const gid = classifyQuotaGroupId(groupInfos, r.model);
        for (const spec of specs) {
          if (spec.groupId === gid && r.at >= spec.startAt && r.at <= spec.endAt) {
            const cur = windowCounts[spec.id] || { observedTokens: 0, requests: 0 };
            cur.observedTokens += rowSum(r);
            cur.requests += 1;
            windowCounts[spec.id] = cur;
          }
        }
      }
      if (r.at === null) {
        unknownTokens += rowSum(r);
        unknownRequests += 1;
        continue;
      }
      const date = fastDateKey(r.at, timeZone);
      let day = daily.get(date);
      if (!day) {
        day = { date, models: {} };
        daily.set(date, day);
      }
      let bucket = day.models[r.model];
      if (!bucket) {
        bucket = { uncached: 0, cacheRead: 0, cacheWrite: 0, output: 0, total: 0, requests: 0 };
        day.models[r.model] = bucket;
      }
      for (const key of ROW_KEYS) bucket[key] += r[key] ?? 0;
      bucket.total += rowSum(r);
      bucket.requests += 1;
    }

    const agg = {
      allBuckets,
      scope,
      today,
      timeZone,
      winSig,
      daily,
      modelCounts,
      windowCounts,
      unknownTokens,
      unknownRequests,
      partialRequests,
      unreadable,
      requests: seen.size,
      activeAccountCounts,
      hasDuplicates,
      deltaUnsafe: false,
      pendingDeltas: new Map(),
      idOwner: complete && !hasDuplicates ? idOwner : new Map(),
      fileSet: complete ? fileSet : new Set(),
    };
    if (complete) {
      if (this.aggStates.size >= 16) this.aggStates.delete(this.aggStates.keys().next().value);
      this.aggStates.set(cacheKey, agg);
      this.deltaUnsafe = false;
      this.evictedSinceScan = false;
    }
    return finalizeSummarySnapshot(agg, {
      accountKey: allBuckets ? 'all-local' : scope,
      timeZone,
      today,
      now,
      source,
      allBuckets,
      hasSpecs: specs.length > 0,
    });
  }

  async summarize(bucketEntries, {
    directory,
    cacheKey,
    allBuckets,
    scope,
    localScope,
    quotaAccount,
    specs,
    groupInfos,
    winSig,
    timeZone,
    today,
    now,
    source,
    readRecord,
    validateRecord,
    isCurrent,
    allowDeltaFastPath,
  }) {
    const ctx = { cacheKey, allBuckets, scope, localScope, quotaAccount, specs, groupInfos, winSig, timeZone, today, now, source };
    if (allowDeltaFastPath) {
      const fast = this.tryDelta(cacheKey, ctx);
      if (fast) return fast;
    }

    // Drop any cached entries whose files disappeared from readdir for scanned buckets.
    const tasks = [];
    for (const entry of bucketEntries) {
      const present = new Set();
      for (const name of entry.files) {
        if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
        const full = join(directory, entry.dir, name);
        present.add(full);
        tasks.push({ dir: entry.dir, file: full });
      }
      const prevSet = this.scopeFiles.get(entry.dir);
      if (prevSet) {
        for (const oldFile of prevSet) {
          if (!present.has(oldFile)) this._deleteEntry(oldFile);
        }
      }
      this.scopeFiles.set(entry.dir, present);
    }

    let allCached = true;
    const resolved = await runBoundedPool(tasks, this.concurrency, async (task) => {
      let st = null;
      try {
        this.metrics.statCalls += 1;
        st = await this.statFn(task.file);
      } catch {
        this._deleteEntry(task.file);
        allCached = false;
        return { file: task.file, account: task.dir, invalid: true, rows: [], hasRecords: false };
      }
      const cached = this.entries.get(task.file);
      if (cached && cached.account === task.dir && sameFingerprint(cached, st)) {
        // Touch LRU order.
        this.entries.delete(task.file);
        this.entries.set(task.file, cached);
        if (cached.invalid) this.metrics.negativeHits += 1;
        else this.metrics.cacheHits += 1;
        return cached;
      }
      this.metrics.cacheMisses += 1;
      try {
        const text = await readRecord(task.file);
        const record = JSON.parse(text);
        if (!validateRecord(record, task.dir)) throw Error('Invalid ledger');
        const rows = record.records.map(normalizeRow);
        const bytes = 128 + rows.reduce((n, r) => n + estimateRowBytes(r), 0);
        const nextEntry = {
          file: task.file,
          account: task.dir,
          mtimeMs: st.mtimeMs,
          size: st.size,
          ctimeMs: st.ctimeMs ?? -1,
          ino: st.ino ?? -1,
          invalid: false,
          rows,
          hasRecords: rows.length > 0,
          bytes,
        };
        const { stored } = this._setEntry(task.file, nextEntry);
        if (!stored) allCached = false;
        return nextEntry;
      } catch (err) {
        if (isDeterministicReadError(err)) {
          const badEntry = {
            file: task.file,
            account: task.dir,
            mtimeMs: st.mtimeMs,
            size: st.size,
            ctimeMs: st.ctimeMs ?? -1,
            ino: st.ino ?? -1,
            invalid: true,
            rows: [],
            hasRecords: false,
            bytes: 128,
          };
          const { stored } = this._setEntry(task.file, badEntry);
          if (!stored) allCached = false;
          return badEntry;
        }
        this._deleteEntry(task.file);
        allCached = false;
        return { file: task.file, account: task.dir, invalid: true, rows: [], hasRecords: false };
      }
    }, isCurrent);

    if (isCurrent && !isCurrent()) return null;
    const canKeepAgg = allCached && !this.evictedSinceScan;
    return this._buildFromResolvedEntries(resolved, ctx, canKeepAgg);
  }
}
