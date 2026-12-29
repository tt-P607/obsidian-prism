// Read a complete snapshot (plus optional append-only WAL) before touching pending usage. Only a missing file starts an empty cache.
import fs from 'node:fs';
import path from 'node:path';
import { USAGE_CACHE_MAX_BYTES, USAGE_CACHE_MAX_PER_SCOPE, USAGE_CACHE_MAX_SCOPES } from './constants.mjs';
import { normalizeUsageScopeKey, hasRealUsageRecord } from './telemetry-scope.mjs';
import { normalizeUsageCacheEntry, replayUsageWalIntoScopesSync } from './telemetry-cache-wal.mjs';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function readUsageSnapshot(cacheFile) {
  const scopesMap = new Map();
  const lst = fs.lstatSync(cacheFile, { throwIfNoEntry: false });
  if (!lst) {
    const dir = fs.lstatSync(path.dirname(cacheFile), { throwIfNoEntry: false });
    if (dir && dir.isDirectory() && !dir.isSymbolicLink()) {
      const walOnly = replayUsageWalIntoScopesSync(cacheFile, scopesMap);
      if (walOnly.walOps > 0 || walOnly.healedAny) {
        return {
          scopesMap,
          healedAny: true,
          snapshotRecords: 0,
          snapshotBytes: 0,
          snapshotExists: false,
          walBytes: walOnly.walBytes,
          walOps: walOnly.walOps,
        };
      }
    }
    return { scopesMap, healedAny: false, snapshotRecords: 0, snapshotBytes: 0, snapshotExists: false, walBytes: 0, walOps: 0 };
  }
  const dir = fs.lstatSync(path.dirname(cacheFile));
  if (!dir.isDirectory() || dir.isSymbolicLink() || !lst.isFile() || lst.isSymbolicLink() || !lst.size || lst.size > USAGE_CACHE_MAX_BYTES) return null;
  const raw = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  if (!isObject(raw)) return null;
  const legacy = raw.version === undefined && Object.keys(raw).every(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
  const scopes = legacy ? { local: raw } : raw.version === 2 && raw.scopes;
  if (!isObject(scopes)) return null;
  let healedAny = false;
  let snapshotRecords = 0;
  for (const [rawScope, bucketObj] of Object.entries(scopes)) {
    if (scopesMap.size >= USAGE_CACHE_MAX_SCOPES) break;
    const sc = normalizeUsageScopeKey(rawScope);
    if (!sc) continue;
    if (!isObject(bucketObj)) return null;
    const bucket = new Map();
    for (const [k, v] of Object.entries(bucketObj)) {
      if (bucket.size >= USAGE_CACHE_MAX_PER_SCOPE) break;
      const norm = normalizeUsageCacheEntry(k, v);
      if (!norm) continue;
      if (norm.healed) healedAny = true;
      bucket.set(k.toLowerCase(), norm.entry);
    }
    if (bucket.size) {
      scopesMap.set(sc, bucket);
      snapshotRecords += bucket.size;
    }
  }
  const wal = replayUsageWalIntoScopesSync(cacheFile, scopesMap);
  if (wal.healedAny) healedAny = true;
  return {
    scopesMap,
    healedAny,
    snapshotRecords,
    snapshotBytes: lst.size,
    snapshotExists: true,
    walBytes: wal.walBytes,
    walOps: wal.walOps,
  };
}

// Preserve bucket references held by active rollups. Never replace measured usage with a placeholder.
export function mergeRecoveredUsage(pending, disk) {
  for (const [scope, entries] of disk) {
    const bucket = pending.get(scope);
    if (!bucket) { pending.set(scope, entries); continue; }
    for (const [id, saved] of entries) {
      const edit = bucket.get(id);
      if (!edit) { bucket.set(id, saved); continue; }
      const placeholder = !edit.forkSliced && !hasRealUsageRecord(edit.record);
      if (hasRealUsageRecord(saved.record) && (placeholder || saved.lastModifiedSec > edit.lastModifiedSec)) bucket.set(id, saved);
    }
  }
}
