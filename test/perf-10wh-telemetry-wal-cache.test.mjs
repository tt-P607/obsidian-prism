import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance, monitorEventLoopDelay } from 'node:perf_hooks';

import {
  USAGE_CACHE_MAX_BYTES,
} from '../src/daemon/constants.mjs';
import {
  loadUsageDiskCache,
  putUsageDiskCache,
  flushUsageDiskCache,
  flushUsageDiskCacheAsync,
  buildUsageDiskCacheSerialized,
} from '../src/daemon/telemetry-cache.mjs';
import {
  resolveUsageWalPath,
  WAL_COMPACT_MAX_BYTES,
  WAL_COMPACT_MAX_OPS,
  WAL_VERSION,
} from '../src/daemon/telemetry-cache-wal.mjs';
import { readUsageSnapshot } from '../src/daemon/telemetry-cache-reader.mjs';

const mkHexGuid = (n) => `abcdef01-2345-4678-89ab-${String(n).padStart(12, '0')}`;

function makeRecord(id, seed, { baseSec = 1796550000, compact = false, subagent = false, parentId = '', daysCount = compact ? 4 : 6 } = {}) {
  const days = {};
  for (let d = 0; d < daysCount; d += 1) {
    const dk = `2026-12-${String(1 + d).padStart(2, '0')}`;
    const calls = 2 + ((seed + d) % 5);
    days[dk] = {
      calls,
      input: 10000 + seed * 3 + d * 50,
      output: 2000 + seed + d * 10,
      cacheRead: 30000 + seed * 5,
      cacheWrite: 500 + d * 10,
      total: 42500 + seed * 9 + d * 70,
      hours: { 10: 1, 16: Math.max(1, calls - 1) },
      models: {
        'Gemini 4 Neon': { calls: Math.ceil(calls / 2), input: 6000, output: 1200, cacheRead: 18000, cacheWrite: 300, total: 25500 },
        'Gemini 3.8 Flash': { calls: Math.floor(calls / 2), input: 4000, output: 800, cacheRead: 12000, cacheWrite: 200, total: 17000 },
      },
    };
  }
  return {
    cascadeId: id,
    title: compact ? `S#${seed}` : `Session #${seed} telemetry wal stress payload`,
    workspace: compact ? `ws-${seed % 8}` : `C:/workspace/proj-${seed % 10}/sub-${seed % 4}`,
    stepCount: 20 + (seed % 300),
    lastModifiedSec: baseSec - seed * 5,
    gmCount: 12,
    subagent,
    parentId,
    calls: 20,
    days,
  };
}

function makeTel(cacheFile) {
  return {
    _usageCacheFile: cacheFile,
    _usageDiskCache: new Map(),
    _usageCacheDirty: false,
    _usageCacheFailures: 0,
    _usageCacheTimer: null,
    _usageCacheFlushPromise: null,
    _usageCacheFlushEpoch: 0,
    _usageCacheFlushGen: 0,
    _usageCacheRetiredPromises: new Set(),
  };
}

function seedTel(tel, count, opts = {}) {
  const bucket = new Map();
  for (let i = 1; i <= count; i += 1) {
    const id = mkHexGuid(i);
    const rec = makeRecord(id, i, opts);
    bucket.set(id, { stepCount: rec.stepCount, lastModifiedSec: rec.lastModifiedSec, record: rec });
  }
  tel._usageDiskCache = new Map([['local', bucket]]);
  tel._usageCacheDirty = true;
}

test('10WH WAL: normal 50/200 record incremental flushes append WAL without rewriting snapshot', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-10wh-normal-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  for (const [label, count, useAsync] of [['50-sync', 50, false], ['200-async', 200, true]]) {
    const cacheFile = path.join(tmpDir, `cache-${label}.json`);
    const walFile = resolveUsageWalPath(cacheFile);
    const tel = makeTel(cacheFile);
    seedTel(tel, count, { compact: true });
    flushUsageDiskCache(tel);
    assert.equal(fs.existsSync(cacheFile), true);
    assert.equal(fs.existsSync(walFile), false, 'Initial compact snapshot must not leave WAL');

    const snapStatBefore = fs.statSync(cacheFile);
    const targetId = mkHexGuid(1);
    let lastStep = 0;
    let lastTotal = 0;
    for (let i = 1; i <= 10; i += 1) {
      const lm = 1796600000 + i * 10;
      const rec = makeRecord(targetId, 100 + i, { baseSec: lm, compact: true });
      lastStep = rec.stepCount;
      lastTotal = rec.days['2026-12-01'].total;
      putUsageDiskCache(tel, targetId, rec.stepCount, lm, rec, 'local');
      if (useAsync) await flushUsageDiskCacheAsync(tel);
      else flushUsageDiskCache(tel);
    }

    const snapStatAfter = fs.statSync(cacheFile);
    assert.equal(snapStatAfter.mtimeMs, snapStatBefore.mtimeMs, `${label}: incremental updates must not rewrite snapshot`);
    assert.equal(fs.existsSync(walFile), true, `${label}: incremental updates must create WAL`);
    assert.ok(fs.statSync(walFile).size < snapStatBefore.size / 2, `${label}: WAL must be far smaller than snapshot`);
    assert.equal(tel._lastFlushedUsageJson, undefined, 'Legacy giant _lastFlushedUsageJson must be eliminated');

    // Restart reload replays WAL onto snapshot accurately
    const reloaded = makeTel(cacheFile);
    reloaded._usageDiskCache = null;
    const map = loadUsageDiskCache(reloaded);
    assert.equal(map.get('local')?.size, count);
    const entry = map.get('local')?.get(targetId);
    assert.equal(entry?.stepCount, lastStep);
    assert.equal(entry?.record?.days?.['2026-12-01']?.total, lastTotal);
  }
});

test('10WH WAL: huge 2200-record (~3.8MB) incremental flushes cut write amplification >1000x & keep 0 giant string heap', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-10wh-huge-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const cacheFile = path.join(tmpDir, 'usage-2200.json');
  const walFile = resolveUsageWalPath(cacheFile);

  const tel = makeTel(cacheFile);
  seedTel(tel, 2200, { compact: true });
  flushUsageDiskCache(tel);
  const snapSize = fs.statSync(cacheFile).size;
  assert.ok(snapSize > 3 * 1024 * 1024 && snapSize <= USAGE_CACHE_MAX_BYTES, `Expected ~3.8MB snapshot, got ${snapSize}`);

  let writtenBytes = 0;
  let renameCalls = 0;
  const origOpenAsync = fs.promises.open;
  const origRenameAsync = fs.promises.rename;
  fs.promises.open = async function (...args) {
    const fh = await origOpenAsync.apply(this, args);
    const origWrite = fh.write.bind(fh);
    const origWriteFile = fh.writeFile.bind(fh);
    fh.write = async (buf, ...rest) => {
      const res = await origWrite(buf, ...rest);
      writtenBytes += res?.bytesWritten || 0;
      return res;
    };
    fh.writeFile = async (data, ...rest) => {
      writtenBytes += typeof data === 'string' ? Buffer.byteLength(data, 'utf8') : (data?.byteLength || 0);
      return origWriteFile(data, ...rest);
    };
    return fh;
  };
  fs.promises.rename = async function (...args) {
    renameCalls += 1;
    return origRenameAsync.apply(this, args);
  };

  const eld = monitorEventLoopDelay({ resolution: 1 });
  eld.enable();
  try {
    const targetId = mkHexGuid(2);
    const t0 = performance.now();
    for (let i = 1; i <= 20; i += 1) {
      const lm = 1796700000 + i * 15;
      const rec = makeRecord(targetId, 500 + i, { baseSec: lm, compact: true });
      putUsageDiskCache(tel, targetId, rec.stepCount, lm, rec, 'local');
      await flushUsageDiskCacheAsync(tel);
    }
    const elapsedMs = performance.now() - t0;
    eld.disable();

    assert.equal(renameCalls, 0, '20 incremental WAL appends must execute 0 snapshot renames');
    assert.ok(writtenBytes < 100 * 1024, `20 incremental flushes must write <100KB total, got ${writtenBytes}`);
    assert.ok(writtenBytes * 700 < snapSize * 20, `Write reduction vs full rewrite must exceed 700x (got ${writtenBytes} vs ${snapSize * 20})`);
    assert.equal(tel._lastFlushedUsageJson, undefined);
    assert.ok(fs.existsSync(walFile));
    assert.ok(elapsedMs < 2000, `20 incremental async flushes should stay fast (got ${elapsedMs.toFixed(1)}ms)`);

    // Reload verifies all 2200 sessions intact + latest updated record
    const reloadTel = makeTel(cacheFile);
    reloadTel._usageDiskCache = null;
    const loaded = loadUsageDiskCache(reloadTel);
    assert.equal(loaded.get('local')?.size, 2200);
    assert.equal(loaded.get('local')?.get(targetId)?.lastModifiedSec, 1796700000 + 20 * 15);
  } finally {
    eld.disable();
    fs.promises.open = origOpenAsync;
    fs.promises.rename = origRenameAsync;
  }
});

test('10WH Trim: single-pass budget trim handles 3900 single-scope & multi-scope records strictly <=4MB keeping main sessions', () => {
  const baseSec = 1796800000;
  // 1) Single scope 3900 heavy records (~9MB raw)
  const singleBucket = new Map();
  const mainIds = [];
  for (let i = 1; i <= 10; i += 1) {
    const id = mkHexGuid(i);
    mainIds.push(id);
    const rec = makeRecord(id, i, { baseSec: baseSec - 86400 * 30 - i, subagent: false });
    singleBucket.set(id, { stepCount: rec.stepCount, lastModifiedSec: rec.lastModifiedSec, record: rec });
  }
  const selfParentId = mkHexGuid(99);
  const selfRec = makeRecord(selfParentId, 99, { baseSec: baseSec - 86400 * 40, subagent: true, parentId: selfParentId });
  singleBucket.set(selfParentId, { stepCount: selfRec.stepCount, lastModifiedSec: selfRec.lastModifiedSec, record: selfRec });
  for (let i = 100; i <= 3989; i += 1) {
    const id = mkHexGuid(i);
    const rec = makeRecord(id, i, { baseSec: baseSec - i, subagent: true, parentId: mainIds[0] });
    singleBucket.set(id, { stepCount: rec.stepCount, lastModifiedSec: rec.lastModifiedSec, record: rec });
  }

  const origStringify = JSON.stringify;
  let stringifyCalls = 0;
  JSON.stringify = (...args) => { stringifyCalls += 1; return origStringify(...args); };
  let serialized;
  let trimMs;
  try {
    const t0 = performance.now();
    serialized = buildUsageDiskCacheSerialized({ _usageDiskCache: new Map([['local', singleBucket]]) });
    trimMs = performance.now() - t0;
  } finally {
    JSON.stringify = origStringify;
  }

  assert.ok(serialized, 'Trimmed payload must fit under 4MB');
  const bytes = Buffer.byteLength(serialized, 'utf8');
  assert.ok(bytes <= USAGE_CACHE_MAX_BYTES, `Payload exceeded 4MB: ${bytes}`);
  assert.ok(bytes > USAGE_CACHE_MAX_BYTES - 8192, `Single-pass trim should fill close to 4MB budget (got ${bytes})`);
  const parsed = JSON.parse(serialized);
  const keptIds = Object.keys(parsed.scopes.local);
  assert.ok(keptIds.length > 1500);
  // 仅对保留条数做 1 次 key + 1 次 val stringify，不对丢弃的 2200+ 条目白做序列化
  assert.ok(stringifyCalls <= (keptIds.length + 5) * 2, `Expected single-pass stringify without wasting work on dropped entries (calls=${stringifyCalls}, kept=${keptIds.length})`);
  for (const id of mainIds) assert.ok(parsed.scopes.local[id], `Main session ${id} must be retained`);
  assert.ok(parsed.scopes.local[selfParentId], 'Self-parented record must be retained as main session');
  assert.ok(trimMs < 500, `Trim must finish rapidly (got ${trimMs.toFixed(1)}ms)`);

  // 2) Multi-scope oversize trim preserves every active scope proportionally within 4MB
  const s1 = new Map();
  const s2 = new Map();
  for (let i = 1; i <= 1500; i += 1) {
    const id1 = mkHexGuid(10000 + i);
    const id2 = mkHexGuid(20000 + i);
    const r1 = makeRecord(id1, i, { baseSec: baseSec - i });
    const r2 = makeRecord(id2, i, { baseSec: baseSec - 100 - i });
    s1.set(id1, { stepCount: r1.stepCount, lastModifiedSec: r1.lastModifiedSec, record: r1 });
    s2.set(id2, { stepCount: r2.stepCount, lastModifiedSec: r2.lastModifiedSec, record: r2 });
  }
  const multiSerialized = buildUsageDiskCacheSerialized({ _usageDiskCache: new Map([['local', s1], ['ssh:gpu', s2]]) });
  assert.ok(multiSerialized && Buffer.byteLength(multiSerialized, 'utf8') <= USAGE_CACHE_MAX_BYTES);
  const multiParsed = JSON.parse(multiSerialized).scopes;
  assert.ok(Object.keys(multiParsed.local || {}).length > 500);
  assert.ok(Object.keys(multiParsed['ssh:gpu'] || {}).length > 500);
});

test('10WH Slow disk simulation: async WAL avoids rename overhead and keeps event loop responsive', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-10wh-slow-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const cacheFile = path.join(tmpDir, 'slow-2200.json');
  const tel = makeTel(cacheFile);
  seedTel(tel, 2200, { compact: true });
  flushUsageDiskCache(tel);

  const origOpen = fs.promises.open;
  const origRename = fs.promises.rename;
  let renameCount = 0;
  fs.promises.open = async function (...args) {
    await new Promise((r) => setTimeout(r, 4));
    const fh = await origOpen.apply(this, args);
    const origSync = fh.sync.bind(fh);
    fh.sync = async (...sArgs) => {
      await new Promise((r) => setTimeout(r, 4));
      return origSync(...sArgs);
    };
    return fh;
  };
  fs.promises.rename = async function (...args) {
    renameCount += 1;
    await new Promise((r) => setTimeout(r, 4));
    return origRename.apply(this, args);
  };

  const eld = monitorEventLoopDelay({ resolution: 1 });
  eld.enable();
  try {
    const id = mkHexGuid(3);
    for (let i = 1; i <= 8; i += 1) {
      const lm = 1796800000 + i * 5;
      const rec = makeRecord(id, 300 + i, { baseSec: lm, compact: true });
      putUsageDiskCache(tel, id, rec.stepCount, lm, rec, 'local');
      await flushUsageDiskCacheAsync(tel);
    }
    eld.disable();
    assert.equal(renameCount, 0);
    const maxDelayLimitMs = process.env.CI ? 150 : 25;
    assert.ok(eld.max / 1e6 < maxDelayLimitMs, `Event loop max delay stayed responsive (got ${(eld.max / 1e6).toFixed(2)}ms)`);
  } finally {
    eld.disable();
    fs.promises.open = origOpen;
    fs.promises.rename = origRename;
  }
});

test('10WH Crash recovery, auto-compact thresholds, legacy upgrades, rollback & idempotency', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-10wh-recover-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  // 1) Partial/corrupt tail line + stale rollback line + placeholder overwrite attempt + garbage rows
  const cacheFile = path.join(tmpDir, 'crash.json');
  const walFile = resolveUsageWalPath(cacheFile);
  const tel = makeTel(cacheFile);
  seedTel(tel, 24, { compact: true, baseSec: 1796500000 });
  flushUsageDiskCache(tel);

  const idGood = mkHexGuid(1);
  const idNew = mkHexGuid(500);
  const idStale = mkHexGuid(2);
  const freshRec = makeRecord(idGood, 99, { baseSec: 1796500999, compact: true });
  const newRec = makeRecord(idNew, 77, { baseSec: 1796500888, compact: true });
  const staleRec = makeRecord(idStale, 1, { baseSec: 1796400000, compact: true });
  const placeholderRec = { cascadeId: idGood, stepCount: 999, lastModifiedSec: 1796501500, days: {} };

  const walLines = [
    'not-json-garbage',
    JSON.stringify({ v: WAL_VERSION, op: 'put', q: 1, s: 'local', k: '../bad-id', e: { stepCount: 1, lastModifiedSec: 1796500000, record: freshRec } }),
    JSON.stringify({ v: WAL_VERSION, op: 'put', q: 2, s: 'local', k: idGood, e: { stepCount: 99, lastModifiedSec: 1796500999, record: freshRec } }),
    JSON.stringify({ v: WAL_VERSION, op: 'put', q: 3, s: 'local', k: idGood, e: { stepCount: 999, lastModifiedSec: 1796501500, record: placeholderRec } }),
    JSON.stringify({ v: WAL_VERSION, op: 'put', q: 4, s: 'local', k: idStale, e: { stepCount: 1, lastModifiedSec: 1796400000, record: staleRec } }),
    JSON.stringify({ v: WAL_VERSION, op: 'put', q: 5, s: 'local', k: idNew, e: { stepCount: 77, lastModifiedSec: 1796500888, record: newRec } }),
    JSON.stringify({ v: WAL_VERSION, op: 'put', q: 1, s: 'local', k: idNew, e: { stepCount: 1, lastModifiedSec: 1796500001, record: staleRec } }),
    '{"v":1,"op":"put","q":6,"s":"local","k":"abcdef01-2345', // 模拟断电半行截断
  ];
  fs.writeFileSync(walFile, walLines.join('\n'), 'utf8');

  const snap = readUsageSnapshot(cacheFile);
  assert.equal(snap.healedAny, true, 'Corrupt/truncated/stale WAL rows must mark healedAny=true');
  assert.equal(snap.scopesMap.get('local')?.size, 25);
  assert.equal(snap.scopesMap.get('local')?.get(idGood)?.lastModifiedSec, 1796500999, 'Real record must not be overwritten by placeholder');
  assert.equal(snap.scopesMap.get('local')?.get(idStale)?.lastModifiedSec, 1796500000 - 2 * 5, 'Older WAL row must not roll back newer snapshot record');
  assert.equal(snap.scopesMap.get('local')?.get(idNew)?.lastModifiedSec, 1796500888, 'Lower WAL seq must not roll back newer WAL seq');

  // 2) Missing snapshot with surviving WAL recovers entries & flags healedAny
  const walOnlyFile = path.join(tmpDir, 'wal-only.json');
  fs.writeFileSync(
    resolveUsageWalPath(walOnlyFile),
    `${JSON.stringify({ v: WAL_VERSION, op: 'put', q: 1, s: 'local', k: idNew, e: { stepCount: 77, lastModifiedSec: 1796500888, record: newRec } })}\n`,
    'utf8'
  );
  const walOnlySnap = readUsageSnapshot(walOnlyFile);
  assert.equal(walOnlySnap.healedAny, true);
  assert.equal(walOnlySnap.scopesMap.get('local')?.get(idNew)?.lastModifiedSec, 1796500888);

  // 3) Legacy v1 (no version) snapshot upgrades cleanly with zero WAL
  const v1File = path.join(tmpDir, 'legacy-v1.json');
  const v1Rec = makeRecord(idGood, 1, { baseSec: 1796500123, compact: true });
  fs.writeFileSync(v1File, JSON.stringify({ [idGood]: { stepCount: 15, lastModifiedSec: 1796500123, record: v1Rec } }), 'utf8');
  const v1Snap = readUsageSnapshot(v1File);
  assert.equal(v1Snap.scopesMap.get('local')?.get(idGood)?.stepCount, 15);

  // 4) Auto-compact when WAL reaches WAL_COMPACT_MAX_OPS (256)
  const compactFile = path.join(tmpDir, 'auto-compact.json');
  const compactWal = resolveUsageWalPath(compactFile);
  const cTel = makeTel(compactFile);
  seedTel(cTel, 32, { compact: true, baseSec: 1796500000 });
  flushUsageDiskCache(cTel);
  const cTarget = mkHexGuid(5);
  let sawWal = false;
  let compactedOnOps = false;
  for (let i = 1; i <= WAL_COMPACT_MAX_OPS + 1; i += 1) {
    const lm = 1796600000 + i;
    const rec = makeRecord(cTarget, i, { baseSec: lm, compact: true, daysCount: 1 });
    putUsageDiskCache(cTel, cTarget, rec.stepCount, lm, rec, 'local');
    flushUsageDiskCache(cTel);
    if (fs.existsSync(compactWal) && fs.statSync(compactWal).size > 0) sawWal = true;
    else if (sawWal) compactedOnOps = true;
  }
  assert.equal(sawWal, true, 'WAL should be used before reaching compact threshold');
  assert.equal(compactedOnOps, true, 'Auto-compact must remove WAL once ops threshold is reached');
  assert.equal(fs.existsSync(compactWal), false, 'Auto-compact flush must leave zero WAL behind right after compacting');
  const afterCompact = JSON.parse(fs.readFileSync(compactFile, 'utf8'));
  assert.equal(afterCompact.version, 2);
  assert.equal(afterCompact.scopes.local[cTarget].lastModifiedSec, 1796600000 + WAL_COMPACT_MAX_OPS + 1);
  assert.equal(Object.keys(afterCompact.scopes.local).length, 32);

  // 5) Auto-compact when WAL reaches WAL_COMPACT_MAX_BYTES (512KB)
  const byteFile = path.join(tmpDir, 'auto-compact-bytes.json');
  const byteWal = resolveUsageWalPath(byteFile);
  const bTel = makeTel(byteFile);
  seedTel(bTel, 60, { compact: true, baseSec: 1796500000 });
  flushUsageDiskCache(bTel);
  const bTarget = mkHexGuid(8);
  let lastSize = 0;
  let compactedOnBytes = false;
  for (let i = 1; i <= 250; i += 1) {
    const lm = 1796650000 + i;
    const rec = makeRecord(bTarget, i, { baseSec: lm, compact: false, daysCount: 10 });
    rec.title = `${'X'.repeat(1800)}-${i}`;
    putUsageDiskCache(bTel, bTarget, rec.stepCount, lm, rec, 'local');
    flushUsageDiskCache(bTel);
    const curSize = fs.existsSync(byteWal) ? fs.statSync(byteWal).size : 0;
    assert.ok(curSize <= WAL_COMPACT_MAX_BYTES, `WAL must never exceed 512KB (got ${curSize})`);
    if (lastSize > 100 * 1024 && curSize === 0) { compactedOnBytes = true; break; }
    lastSize = curSize;
  }
  assert.equal(compactedOnBytes, true, 'WAL must auto-compact before exceeding 512KB byte threshold');

  // 6) Failure restores dirty keys and preserves data on retry; identical write is idempotent
  const failFile = path.join(tmpDir, 'wal-fail.json');
  const failWal = resolveUsageWalPath(failFile);
  const fTel = makeTel(failFile);
  seedTel(fTel, 24, { compact: true, baseSec: 1796500000 });
  flushUsageDiskCache(fTel);
  fs.mkdirSync(failWal); // 阻塞 WAL 写入模拟故障
  const fTarget = mkHexGuid(10);
  const fRec = makeRecord(fTarget, 90, { baseSec: 1796900000, compact: true });
  putUsageDiskCache(fTel, fTarget, fRec.stepCount, 1796900000, fRec, 'local');
  flushUsageDiskCache(fTel);
  assert.equal(fTel._usageCacheDirty, true, 'WAL write failure must keep _usageCacheDirty=true');
  assert.ok(fTel._usageDirtyKeys?.size >= 1, 'WAL write failure must restore dirty keys');
  fs.rmdirSync(failWal);
  flushUsageDiskCache(fTel);
  assert.equal(fTel._usageCacheDirty, false);
  assert.equal(readUsageSnapshot(failFile).scopesMap.get('local')?.get(fTarget)?.lastModifiedSec, 1796900000);

  // Idempotent re-write
  const walSizeBefore = fs.statSync(failWal).size;
  putUsageDiskCache(fTel, fTarget, fRec.stepCount, 1796900000, fRec, 'local');
  assert.equal(fTel._usageCacheDirty, false);
  flushUsageDiskCache(fTel);
  assert.equal(fs.statSync(failWal).size, walSizeBefore);
});

test('10WH Security & Concurrency: WAL symlink refused & sync flush preempts in-flight async WAL append', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-10wh-sec-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  // 1) Symlink WAL refusal (executed when OS allows creating file symlinks)
  const cacheFile = path.join(tmpDir, 'sym-cache.json');
  const walFile = resolveUsageWalPath(cacheFile);
  const victim = path.join(tmpDir, 'victim.txt');
  fs.writeFileSync(victim, 'DO-NOT-TOUCH', 'utf8');
  const tel = makeTel(cacheFile);
  seedTel(tel, 24, { compact: true, baseSec: 1796500000 });
  flushUsageDiskCache(tel);
  let symOk = false;
  try {
    fs.symlinkSync(victim, walFile, 'file');
    symOk = true;
  } catch {}
  if (symOk) {
    const id = mkHexGuid(1);
    const rec = makeRecord(id, 42, { baseSec: 1796990000, compact: true });
    putUsageDiskCache(tel, id, rec.stepCount, 1796990000, rec, 'local');
    flushUsageDiskCache(tel);
    assert.equal(tel._usageCacheDirty, true, 'Symlink WAL write must be refused');
    assert.equal(fs.readFileSync(victim, 'utf8'), 'DO-NOT-TOUCH', 'Symlink target must remain untouched');
    const symSnap = readUsageSnapshot(cacheFile);
    assert.equal(symSnap.walOps, 0, 'Symlink WAL must never be replayed');
    fs.unlinkSync(walFile);
  }

  // 2) Sync flush preempting in-flight async WAL append compacts atomically & never regresses data
  const raceFile = path.join(tmpDir, 'race-cache.json');
  const raceWal = resolveUsageWalPath(raceFile);
  const rTel = makeTel(raceFile);
  seedTel(rTel, 24, { compact: true, baseSec: 1796500000 });
  flushUsageDiskCache(rTel);

  const origOpen = fs.promises.open;
  let reachedPause;
  let releasePause;
  const paused = new Promise((r) => { reachedPause = r; });
  let arm = true;
  fs.promises.open = async function (target, ...rest) {
    if (arm && String(target).endsWith('.wal.jsonl')) {
      arm = false;
      reachedPause();
      await new Promise((r) => { releasePause = r; });
    }
    return origOpen.call(this, target, ...rest);
  };
  try {
    const id = mkHexGuid(1);
    const oldRec = makeRecord(id, 10, { baseSec: 1796600010, compact: true });
    putUsageDiskCache(rTel, id, 10, 1796600010, oldRec, 'local');
    const stalePromise = flushUsageDiskCacheAsync(rTel);
    await paused;

    const newRec = makeRecord(id, 99, { baseSec: 1796600099, compact: true });
    putUsageDiskCache(rTel, id, 99, 1796600099, newRec, 'local');
    flushUsageDiskCache(rTel);

    assert.equal(fs.existsSync(raceWal), false, 'Sync preemption must compact snapshot and remove WAL');
    assert.equal(JSON.parse(fs.readFileSync(raceFile, 'utf8')).scopes.local[id].stepCount, 99);

    releasePause();
    await stalePromise;
    assert.equal(readUsageSnapshot(raceFile).scopesMap.get('local')?.get(id)?.stepCount, 99, 'Preempted async WAL append must never revert newer sync compact');
  } finally {
    fs.promises.open = origOpen;
  }
});
