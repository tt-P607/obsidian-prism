import test from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import { UsageLedger, DesktopUsage, LOCAL_SCOPE } from '../vendor/pulse-dashboard/sidecars/panel/usage.mjs';
import { SessionHistory } from '../vendor/pulse-dashboard/sidecars/panel/history.mjs';
import { dateKey, weekStart, classifyQuotaGroupId } from '../vendor/pulse-dashboard/sidecars/panel/usage-keys.mjs';
import { fastDateKey } from '../vendor/pulse-dashboard/sidecars/panel/usage-file-cache.mjs';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const guid = (n) => `10000000-2000-4000-8000-${String(n).padStart(12, '0')}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROW_KEYS = ['uncached', 'cacheRead', 'cacheWrite', 'output'];
const rowSum = (r) => ROW_KEYS.reduce((n, k) => n + (r[k] ?? 0), 0);
const HASH = /^[a-f0-9]{64}$/;
const validRow = (r) =>
  r &&
  HASH.test(r.id) &&
  typeof r.model === 'string' &&
  r.model.length <= 120 &&
  (r.at === null || (Number.isSafeInteger(r.at) && r.at >= 0)) &&
  ROW_KEYS.every((k) => r[k] === null || (Number.isSafeInteger(r[k]) && r[k] >= 0));

// Exact serial reference implementation matching pre-10WH UsageLedger.summary() semantics.
async function referenceSummary(directory, scope, now, { timeZone = 'Asia/Shanghai', source = 'desktop-local', groups = null, quotaAccount = null } = {}) {
  const allBuckets = scope === 'all';
  const specs = [];
  const groupInfos = [];
  if (quotaAccount && Array.isArray(groups) && groups.length) {
    for (const g of groups) {
      if (!g || typeof g.id !== 'string') continue;
      groupInfos.push({ id: g.id, name: String(g.name || '') });
      for (const win of ['5h', 'weekly']) {
        const b = g.windows?.[win];
        if (!b?.available || b.disabled === true) continue;
        const endAt = typeof b.resetAt === 'string' ? Date.parse(b.resetAt) : NaN;
        if (!Number.isFinite(endAt)) continue;
        const dur = win === '5h' ? 18000000 : 604800000;
        const remaining = typeof b.remaining === 'number' && Number.isFinite(b.remaining) && b.remaining >= 0 && b.remaining <= 1 ? b.remaining : null;
        specs.push({ id: `${g.id}:${win}`, groupId: g.id, window: win, startAt: endAt - dur, endAt, remaining });
      }
    }
  }
  const today = dateKey(now, timeZone);
  let bucketNames = [scope];
  if (allBuckets) {
    try {
      const names = await fsp.readdir(directory);
      bucketNames = [];
      for (const name of names) {
        if (!HASH.test(name)) continue;
        try {
          const st = await fsp.lstat(path.join(directory, name));
          if (!st.isSymbolicLink() && st.isDirectory()) bucketNames.push(name);
        } catch {}
      }
    } catch {
      bucketNames = [];
    }
  }
  const daily = new Map();
  const models = new Set();
  const seen = new Map();
  const acctIds = new Set();
  const activeAccounts = new Set();
  let unreadable = 0;
  let unknownTokens = 0;
  let unknownRequests = 0;
  let partialRequests = 0;
  for (const b of bucketNames) {
    let files = [];
    try { files = await fsp.readdir(path.join(directory, b)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    for (const name of files.filter((n) => /^[a-f0-9]{64}\.json$/.test(n))) {
      try {
        const record = JSON.parse(await fsp.readFile(path.join(directory, b, name), 'utf8'));
        if (record.schema !== 1 || record.account !== b || !Array.isArray(record.records) || !record.records.every(validRow)) {
          throw new Error('Invalid ledger');
        }
        if (b !== LOCAL_SCOPE && record.records.length) activeAccounts.add(b);
        for (const r of record.records) {
          const prev = seen.get(r.id);
          if (!prev || rowSum(r) > rowSum(prev)) seen.set(r.id, r);
          if (b === quotaAccount) acctIds.add(r.id);
        }
      } catch {
        unreadable += 1;
      }
    }
  }
  const windowCounts = {};
  for (const r of seen.values()) {
    models.add(r.model);
    if (r.partial) partialRequests += 1;
    if (specs.length && r.at !== null && acctIds.has(r.id)) {
      const gid = classifyQuotaGroupId(groupInfos, r.model);
      for (const spec of specs) {
        if (spec.groupId === gid && r.at >= spec.startAt && r.at <= spec.endAt) {
          const item = windowCounts[spec.id] || { observedTokens: 0, requests: 0 };
          item.observedTokens += rowSum(r);
          item.requests += 1;
          windowCounts[spec.id] = item;
        }
      }
    }
    if (r.at === null) {
      unknownTokens += rowSum(r);
      unknownRequests += 1;
      continue;
    }
    const date = dateKey(r.at, timeZone);
    if (!daily.has(date)) daily.set(date, { date, models: {} });
    const day = daily.get(date);
    day.models[r.model] ||= { uncached: 0, cacheRead: 0, cacheWrite: 0, output: 0, total: 0, requests: 0 };
    const bucket = day.models[r.model];
    for (const k of ROW_KEYS) bucket[k] += r[k] ?? 0;
    bucket.total += rowSum(r);
    bucket.requests += 1;
  }
  const days = [...daily.values()].sort((a, b) => a.date.localeCompare(b.date));
  const totalDay = (d) => Object.values(d.models).reduce((n, m) => n + m.total, 0);
  const out = {
    accountKey: allBuckets ? 'all-local' : scope,
    timeZone,
    today,
    days,
    models: [...models].sort(),
    todayTokens: days.filter((d) => d.date === today).reduce((n, d) => n + totalDay(d), 0),
    weekTokens: days.filter((d) => d.date >= weekStart(today) && d.date <= today).reduce((n, d) => n + totalDay(d), 0),
    monthTokens: days.filter((d) => d.date.slice(0, 7) === today.slice(0, 7) && d.date <= today).reduce((n, d) => n + totalDay(d), 0),
    totalTokens: days.reduce((n, d) => n + totalDay(d), 0) + unknownTokens,
    unknownTokens,
    unknownRequests,
    partialRequests,
    unreadableFiles: unreadable,
    requests: seen.size,
    firstDate: days[0]?.date || null,
    updatedAt: new Date(now).toISOString(),
    source,
    ...(allBuckets ? { accountsCount: activeAccounts.size } : {}),
  };
  if (specs.length) {
    const quotaWindows = {};
    for (const spec of specs) {
      const c = windowCounts[spec.id];
      if (!c || !c.requests) continue;
      const usedFraction = typeof spec.remaining === 'number' ? Math.max(0, Math.min(1, 1 - spec.remaining)) : null;
      const estimatedFullTokens = c.observedTokens > 0 && usedFraction !== null && usedFraction >= 0.05 ? Math.round(c.observedTokens / usedFraction) : null;
      quotaWindows[spec.id] = { observedTokens: c.observedTokens, estimatedFullTokens, requests: c.requests, usedFraction };
    }
    out.quotaWindows = quotaWindows;
  }
  return out;
}

function makeRow(idSeed, at, model, uncached, cacheRead, cacheWrite, output, partial = false) {
  return { id: sha(idSeed), at, model, uncached, cacheRead, cacheWrite, output, partial, timeBasis: at === null ? 'unknown' : 'request-start' };
}

async function seedScope(dir, scope, fileCount, rowsPerFile, baseAt, { offset = 0 } = {}) {
  const scopeDir = path.join(dir, scope);
  await fsp.mkdir(scopeDir, { recursive: true });
  const ids = [];
  for (let i = 0; i < fileCount; i++) {
    const id = guid(offset + i + 1);
    ids.push(id);
    const records = Array.from({ length: rowsPerFile }, (_, j) =>
      makeRow(
        `${scope}:${offset + i}:${j}`,
        j === 0 && i % 25 === 0 ? null : baseAt - ((i % 30) * 86400_000) + j * 1000,
        j % 2 === 0 ? 'Gemini 4 Neon (XHigh)' : 'Claude Opus 4.6',
        500 + j,
        2000 + i,
        100,
        300 + j,
        j % 7 === 0
      )
    );
    await fsp.writeFile(path.join(scopeDir, sha(id.toLowerCase()) + '.json'), JSON.stringify({ schema: 1, account: scope, records }), 'utf8');
  }
  return ids;
}

test('10WH: fastDateKey matches native dateKey across DST, half-hour offsets, and midnight boundaries', () => {
  const zones = ['Asia/Shanghai', 'America/New_York', 'Asia/Kolkata', 'UTC'];
  const stamps = [
    Date.parse('2026-03-08T06:45:00Z'),
    Date.parse('2026-03-08T07:00:00Z'),
    Date.parse('2026-03-08T07:15:00Z'),
    Date.parse('2026-11-01T05:45:00Z'),
    Date.parse('2026-11-01T06:00:00Z'),
    Date.parse('2026-12-20T15:59:59Z'),
    Date.parse('2026-12-20T16:00:00Z'),
    Date.parse('2026-12-20T18:29:59Z'),
    Date.parse('2026-12-20T18:30:00Z'),
  ];
  for (const zone of zones) {
    for (const ts of stamps) {
      assert.equal(fastDateKey(ts, zone), dateKey(ts, zone), `Mismatch for ${zone} at ${new Date(ts).toISOString()}`);
    }
  }
});

test('10WH Scenario 1 (Regular 100 files) & Mega Account (1,000 files / 20,000 rows): exact deepStrictEqual parity & zero redundant warm reads', async (t) => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'prism-10wh-scale-'));
  t.after(() => fsp.rm(tmp, { recursive: true, force: true }));
  const scope = sha('scale-account');
  const now = Date.parse('2026-12-20T09:00:00Z');
  const groups = [
    { id: 'gemini', name: 'Gemini', windows: { '5h': { available: true, remaining: 0.7, resetAt: new Date(now + 3600_000).toISOString() } } },
    { id: '3p', name: 'Claude / GPT', windows: { weekly: { available: true, remaining: 0.5, resetAt: new Date(now + 86400_000).toISOString() } } },
  ];

  // Regular 100 files x 10 rows
  const regDir = path.join(tmp, 'reg');
  const regIds = await seedScope(regDir, scope, 100, 10, now - 3600_000);
  const regLedger = new UsageLedger(regDir, { maxFiles: 256 });
  let regReads = 0;
  const origRegRead = regLedger.readSummaryRecord.bind(regLedger);
  regLedger.readSummaryRecord = async (f) => { regReads += 1; return origRegRead(f); };

  const regCold = await regLedger.summary(scope, now, { groups, quotaAccount: scope });
  const regExpectedCold = await referenceSummary(regDir, scope, now, { groups, quotaAccount: scope });
  assert.deepStrictEqual(regCold, regExpectedCold);
  assert.equal(regReads, 100);

  regReads = 0;
  await regLedger.ingestRows(scope, regIds[0], [makeRow('reg-add-1', now - 1000, 'Gemini 4 Neon (XHigh)', 123, 456, 78, 90)]);
  const regWarm = await regLedger.summary(scope, now, { groups, quotaAccount: scope });
  const regExpectedWarm = await referenceSummary(regDir, scope, now, { groups, quotaAccount: scope });
  assert.deepStrictEqual(regWarm, regExpectedWarm);
  assert.equal(regReads, 0, 'Warm summary after single ingestRows must perform 0 readSummaryRecord calls');
  // Prior cold snapshot must remain immutable after incremental delta update.
  assert.equal(regCold.requests, regExpectedCold.requests);

  // Mega account: 1,000 files x 20 rows = 20,000 rows
  const bigDir = path.join(tmp, 'big');
  const bigIds = await seedScope(bigDir, scope, 1000, 20, now - 3600_000);
  const bigLedger = new UsageLedger(bigDir, { maxFiles: 2000 });
  let bigReads = 0;
  const origBigRead = bigLedger.readSummaryRecord.bind(bigLedger);
  bigLedger.readSummaryRecord = async (f) => { bigReads += 1; return origBigRead(f); };

  const coldStart = performance.now();
  const bigCold = await bigLedger.summary(scope, now, { groups, quotaAccount: scope });
  const coldMs = performance.now() - coldStart;
  assert.equal(bigReads, 1000);
  assert.equal(bigCold.requests, 20000);

  bigReads = 0;
  const statBefore = bigLedger._fileCache.metrics.statCalls;
  let warmSummaryMs = 0;
  for (let k = 0; k < 10; k++) {
    await bigLedger.ingestRows(scope, bigIds[k], [makeRow(`big-delta-${k}`, now - 2000 + k * 100, 'Gemini 4 Neon (XHigh)', 100 + k, 200, 0, 50)]);
    const ts = performance.now();
    const s = await bigLedger.summary(scope, now, { groups, quotaAccount: scope });
    warmSummaryMs += performance.now() - ts;
    assert.equal(s.requests, 20001 + k);
  }
  const bigFinal = await bigLedger.summary(scope, now, { groups, quotaAccount: scope });
  const bigExpected = await referenceSummary(bigDir, scope, now, { groups, quotaAccount: scope });
  assert.deepStrictEqual(bigFinal, bigExpected);
  assert.equal(bigReads, 0, '10 sequential single-file updates + summaries must perform 0 redundant summary reads');
  assert.equal(bigLedger._fileCache.metrics.statCalls, statBefore, 'O(delta) warm summaries must perform 0 extra stat calls');
  assert.equal(bigLedger._fileCache.metrics.deltaUpdates, 10);
  assert.ok(warmSummaryMs < coldMs, `Expected 10 incremental summaries (${warmSummaryMs.toFixed(1)}ms) faster than 1 cold read (${coldMs.toFixed(1)}ms)`);
});

test('10WH Scenario 2 (Slow disk 5ms injected latency): 16-way parallel cold scan & O(delta) warm summary', async (t) => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'prism-10wh-slow-'));
  t.after(() => fsp.rm(tmp, { recursive: true, force: true }));
  const scope = sha('slow-account');
  const now = Date.parse('2026-12-20T09:00:00Z');
  const ids = await seedScope(tmp, scope, 100, 5, now - 3600_000);

  const ledger = new UsageLedger(tmp, { maxFiles: 256 });
  let reads = 0;
  let inFlight = 0;
  let maxInFlight = 0;
  const origRead = ledger.readSummaryRecord.bind(ledger);
  ledger.readSummaryRecord = async (f) => {
    reads += 1;
    inFlight += 1;
    if (inFlight > maxInFlight) maxInFlight = inFlight;
    try {
      await sleep(5);
      return await origRead(f);
    } finally {
      inFlight -= 1;
    }
  };

  const t0 = performance.now();
  const cold = await ledger.summary(scope, now);
  const coldMs = performance.now() - t0;
  assert.equal(reads, 100);
  assert.ok(maxInFlight >= 8 && maxInFlight <= 16, `Expected 16-way bounded parallel cold scan (observed maxInFlight=${maxInFlight})`);
  assert.ok(coldMs < 1500, `16-way parallel cold scan of 100x5ms files should stay bounded even on jittery CI runners (got ${coldMs.toFixed(1)}ms)`);

  reads = 0;
  const tw = performance.now();
  await ledger.ingestRows(scope, ids[5], [makeRow('slow-add', now - 1000, 'Gemini 4 Neon (XHigh)', 50, 100, 0, 25)]);
  const warm = await ledger.summary(scope, now);
  const warmMs = performance.now() - tw;
  assert.equal(reads, 0);
  assert.ok(warmMs < 500, `Warm incremental path must avoid slow disk reads (got ${warmMs.toFixed(1)}ms)`);
  assert.deepStrictEqual(warm, await referenceSummary(tmp, scope, now));
  assert.equal(cold.requests, 500);
});

test('10WH Scenario 3 (Constrained device memory): bounded LRU eviction, oversized file skip, DesktopUsage.dispose cleanup & parity', async (t) => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'prism-10wh-mem-'));
  t.after(() => fsp.rm(tmp, { recursive: true, force: true }));
  const scope = sha('mem-account');
  const now = Date.parse('2026-12-20T09:00:00Z');
  await seedScope(tmp, scope, 90, 4, now - 3600_000);
  // Add one oversized ledger file (> maxSingleFileBytes=8192) to verify skip-caching while keeping exact summary.
  const bigId = guid(999);
  const bigRows = Array.from({ length: 80 }, (_, j) => makeRow(`huge:${j}`, now - j * 1000, 'Gemini 4 Neon (XHigh)', 10, 20, 0, 5));
  await fsp.writeFile(path.join(tmp, scope, sha(bigId) + '.json'), JSON.stringify({ schema: 1, account: scope, records: bigRows }), 'utf8');

  const ledger = new UsageLedger(tmp, {
    maxFiles: 256,
    cacheOptions: { maxEntries: 40, maxBytes: 48 * 1024, maxSingleFileBytes: 8 * 1024 },
  });
  const got = await ledger.summary(scope, now);
  assert.deepStrictEqual(got, await referenceSummary(tmp, scope, now));
  assert.ok(ledger._fileCache.size <= 40, `File cache entries must stay <= 40 (got ${ledger._fileCache.size})`);
  assert.ok(ledger._fileCache.totalBytes <= 48 * 1024, `File cache bytes must stay <= 48 KiB (got ${ledger._fileCache.totalBytes})`);
  assert.ok(ledger._fileCache.metrics.evictions > 0, 'Expected LRU evictions under tight memory cap');

  // Verify subsequent write after eviction safely falls back (no stale delta assumption) and matches reference.
  await ledger.ingestRows(scope, guid(1), [makeRow('post-evict', now - 500, 'Claude Opus 4.6', 77, 88, 0, 33)]);
  assert.deepStrictEqual(await ledger.summary(scope, now), await referenceSummary(tmp, scope, now));

  const du = new DesktopUsage({ epoch: 1, identity: null, client: { reader: {} }, listConversations: async () => [] }, ledger);
  du.dispose();
  assert.equal(ledger._fileCache.size, 0, 'DesktopUsage.dispose() must clear UsageLedger._fileCache');
});

test('10WH Scenario 4 (Corruption, duplicate row IDs across files, external edits/deletes, transient EBUSY, multi-account all)', async (t) => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'prism-10wh-edge-'));
  t.after(() => fsp.rm(tmp, { recursive: true, force: true }));
  const scopeA = sha('acct-a');
  const scopeB = sha('acct-b');
  const now = Date.parse('2026-12-20T09:00:00Z');
  const sharedId = sha('dup-shared-request');
  const idsA = await seedScope(tmp, scopeA, 5, 3, now - 3600_000, { offset: 10 });
  const idsB = await seedScope(tmp, scopeB, 3, 2, now - 3600_000, { offset: 50 });

  // Duplicate row ID across two files in scopeA and scopeB with token upgrade.
  const fileA0 = path.join(tmp, scopeA, sha(idsA[0]) + '.json');
  const fileB0 = path.join(tmp, scopeB, sha(idsB[0]) + '.json');
  const docA0 = JSON.parse(await fsp.readFile(fileA0, 'utf8'));
  const docB0 = JSON.parse(await fsp.readFile(fileB0, 'utf8'));
  docA0.records.push({ id: sharedId, at: now - 5000, model: 'Gemini 4 Neon (XHigh)', uncached: 100, cacheRead: 0, cacheWrite: 0, output: 10, partial: false, timeBasis: 'request-start' });
  docB0.records.push({ id: sharedId, at: now - 5000, model: 'Gemini 4 Neon (XHigh)', uncached: 100, cacheRead: 0, cacheWrite: 0, output: 500, partial: false, timeBasis: 'request-start' });
  await fsp.writeFile(fileA0, JSON.stringify(docA0), 'utf8');
  await fsp.writeFile(fileB0, JSON.stringify(docB0), 'utf8');

  // Corrupt, wrong-account, and bad-row files.
  const badJsonFile = path.join(tmp, scopeA, sha('bad-json') + '.json');
  const wrongAcctFile = path.join(tmp, scopeA, sha('wrong-acct') + '.json');
  const badRowFile = path.join(tmp, scopeA, sha('bad-row') + '.json');
  await fsp.writeFile(badJsonFile, '{not-json', 'utf8');
  await fsp.writeFile(wrongAcctFile, JSON.stringify({ schema: 1, account: scopeB, records: [] }), 'utf8');
  await fsp.writeFile(badRowFile, JSON.stringify({ schema: 1, account: scopeA, records: [{ id: 'nope' }] }), 'utf8');

  const ledger = new UsageLedger(tmp, { maxFiles: 256 });
  let reads = 0;
  const origRead = ledger.readSummaryRecord.bind(ledger);
  ledger.readSummaryRecord = async (f) => { reads += 1; return origRead(f); };

  const groups = [{ id: 'gemini', name: 'Gemini', windows: { '5h': { available: true, remaining: 0.5, resetAt: new Date(now + 3600_000).toISOString() } } }];
  assert.deepStrictEqual(
    await ledger.summary('all', now, { groups, quotaAccount: scopeA }),
    await referenceSummary(tmp, 'all', now, { groups, quotaAccount: scopeA })
  );
  assert.equal((await ledger.summary(scopeA, now)).unreadableFiles, 3);

  // Interleaved scopeA + all updates preserve deltas for both cache keys (and safely fall back when duplicates exist).
  await ledger.ingestRows(scopeA, idsA[1], [makeRow('interleave-a', now - 1200, 'Gemini 4 Neon (XHigh)', 30, 40, 0, 10)]);
  await ledger.summary(scopeA, now);
  assert.deepStrictEqual(
    await ledger.summary('all', now, { groups, quotaAccount: scopeA }),
    await referenceSummary(tmp, 'all', now, { groups, quotaAccount: scopeA })
  );

  // Re-verify negative cache hits skip rereading unchanged corrupt files on revision bump, and external repair is detected.
  await sleep(20);
  await fsp.writeFile(badJsonFile, JSON.stringify({ schema: 1, account: scopeA, records: [makeRow('repaired-1', now - 800, 'Claude Opus 4.6', 99, 0, 0, 11)] }), 'utf8');
  await fsp.unlink(wrongAcctFile);
  reads = 0;
  ledger.revision += 1;
  const afterRepair = await ledger.summary(scopeA, now);
  assert.deepStrictEqual(afterRepair, await referenceSummary(tmp, scopeA, now));
  assert.equal(afterRepair.unreadableFiles, 1, 'Repaired and deleted invalid files must update unreadableFiles');
  assert.equal(reads, 1, 'External repair of 1 file must re-read ONLY that 1 file (unchanged files stay cached)');

  // Transient EBUSY error must NOT be negatively cached.
  const transientTarget = path.join(tmp, scopeA, sha(idsA[2]) + '.json');
  await sleep(20);
  await fsp.writeFile(transientTarget, JSON.stringify({ schema: 1, account: scopeA, records: [makeRow('transient-ok', now - 700, 'Gemini 4 Neon (XHigh)', 55, 0, 0, 5)] }), 'utf8');
  let failOnce = true;
  ledger.readSummaryRecord = async (f) => {
    if (f === transientTarget && failOnce) {
      failOnce = false;
      throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    }
    return origRead(f);
  };
  ledger.caches.clear();
  const duringBusy = await ledger.summary(scopeA, now);
  assert.equal(duringBusy.unreadableFiles, 2);
  ledger.caches.clear();
  const afterBusy = await ledger.summary(scopeA, now);
  assert.deepStrictEqual(afterBusy, await referenceSummary(tmp, scopeA, now));
  assert.equal(afterBusy.unreadableFiles, 1, 'Transient EBUSY must not remain negatively cached');

  // Verify duplicate-free delta fallback when an ingestRows introduces a row ID that already exists in another file.
  const dupTarget = path.join(tmp, scopeA, sha(idsA[3]) + '.json');
  const existingRowInA4 = JSON.parse(await fsp.readFile(path.join(tmp, scopeA, sha(idsA[4]) + '.json'), 'utf8')).records[0];
  await ledger.ingestRows(scopeA, idsA[3], [{ ...existingRowInA4, output: existingRowInA4.output + 777 }]);
  assert.deepStrictEqual(await ledger.summary(scopeA, now), await referenceSummary(tmp, scopeA, now));
  assert.ok(await fsp.stat(dupTarget));
});

test('10WH Prune hysteresis: SessionHistory (400 files + 302 protected) & UsageLedger (302 protected) eliminate stat/readdir storms', async (t) => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'prism-10wh-prune-'));
  t.after(() => fsp.rm(tmp, { recursive: true, force: true }));
  const scope = sha('prune-account');
  const baseAt = Date.parse('2026-12-20T08:00:00Z');

  // A) SessionHistory with 400 files (> maxFiles=300), 20 consecutive new saves -> only 1 prune scan!
  const histDir = path.join(tmp, 'hist400');
  await fsp.mkdir(path.join(histDir, scope), { recursive: true });
  for (let i = 0; i < 400; i++) {
    const id = guid(2000 + i);
    await fsp.writeFile(
      path.join(histDir, scope, id + '.json'),
      JSON.stringify({ schema: 1, account: scope, conversationId: id, savedAt: new Date(baseAt + i * 1000).toISOString(), metrics: { requests: 2, complete: true, counts: { output: 100 } } }),
      'utf8'
    );
  }
  let hStats = 0;
  let hReaddirs = 0;
  const hist400 = new SessionHistory(histDir, {
    maxFiles: 300,
    io: {
      stat: (...a) => { hStats += 1; return fsp.stat(...a); },
      readdir: (...a) => { hReaddirs += 1; return fsp.readdir(...a); },
    },
  });
  for (let k = 0; k < 20; k++) {
    await hist400.save(scope, guid(3000 + k), { requests: 10 + k, complete: true, counts: { output: 500 + k } });
  }
  assert.equal(hReaddirs, 2, '400-file SessionHistory must run pruneOldFiles once (2 readdir calls), not 20 times');
  assert.ok(hStats < 500, `Expected < 500 stat calls with hysteresis, got ${hStats}`);

  // A2) SessionHistory recent cache skips redundant readFile on repeated saves and reflects external edits/unlinks.
  const rcDir = path.join(tmp, 'hist-recent');
  const rcHist = new SessionHistory(rcDir, { maxFiles: 50 });
  const rcId = guid(4100);
  await rcHist.save(scope, rcId, { requests: 1, complete: true, counts: { output: 10 } });
  await rcHist.save(scope, rcId, { requests: 2, complete: true, counts: { output: 20 } });
  const same = await rcHist.save(scope, rcId, { requests: 2, complete: true, counts: { output: 20 } });
  assert.equal(same.metrics.counts.output, 20);
  await sleep(20);
  await fsp.writeFile(
    rcHist.file(scope, rcId),
    JSON.stringify({ schema: 1, account: scope, conversationId: rcId, savedAt: new Date(baseAt + 99_000).toISOString(), metrics: { requests: 5, complete: true, counts: { output: 999 } } }),
    'utf8'
  );
  assert.equal((await rcHist.load(scope, rcId)).metrics.counts.output, 999, 'SessionHistory.load must detect external overwrite');
  await fsp.unlink(rcHist.file(scope, rcId));
  assert.equal(await rcHist.load(scope, rcId), null, 'SessionHistory.load must return null after external unlink');

  // B) SessionHistory with 302 protected pending files (> maxFiles=300), 10 saves -> only 1 prune scan!
  const stuckDir = path.join(tmp, 'hist-stuck');
  await fsp.mkdir(path.join(stuckDir, scope), { recursive: true });
  let sStats = 0;
  let sReaddirs = 0;
  const stuckHist = new SessionHistory(stuckDir, {
    maxFiles: 300,
    io: {
      stat: (...a) => { sStats += 1; return fsp.stat(...a); },
      readdir: (...a) => { sReaddirs += 1; return fsp.readdir(...a); },
    },
  });
  const stuckIds = [];
  for (let i = 0; i < 305; i++) {
    const id = guid(5000 + i);
    stuckIds.push(id);
    await fsp.writeFile(
      path.join(stuckDir, scope, id + '.json'),
      JSON.stringify({ schema: 1, account: scope, conversationId: id, savedAt: new Date(baseAt + i * 1000).toISOString(), metrics: { requests: 1, complete: true, counts: { output: 50 } } }),
      'utf8'
    );
    if (i < 302) stuckHist.pending.set(stuckHist.file(scope, id), Promise.resolve());
  }
  for (let k = 0; k < 10; k++) {
    await stuckHist.save(scope, stuckIds[302 + (k % 3)], { requests: 10 + k, complete: true, counts: { output: 100 + k } });
  }
  assert.equal(sReaddirs, 2, 'Protected-overflow SessionHistory must not re-scan on every save');
  assert.equal(sStats, 305, 'Protected-overflow SessionHistory must stat files only once during cooldown');

  // C) UsageLedger with 302 protected _files entries (> maxFiles=300), 10 writes -> only 1 pruneOldFiles call!
  const uDir = path.join(tmp, 'usage-stuck');
  const uIds = await seedScope(uDir, scope, 305, 1, baseAt, { offset: 7000 });
  const uLedger = new UsageLedger(uDir, { maxFiles: 300 });
  for (let i = 0; i < 302; i++) uLedger._files.set(uLedger.file(scope, uIds[i]), Promise.resolve());
  let pruneCalls = 0;
  const origPrune = uLedger.pruneOldFiles.bind(uLedger);
  uLedger.pruneOldFiles = async (...a) => { pruneCalls += 1; return origPrune(...a); };
  for (let k = 0; k < 10; k++) {
    await uLedger.ingestRows(scope, uIds[302 + (k % 3)], [makeRow(`u-stuck-${k}`, baseAt + 1000 + k, 'Gemini 4 Neon (XHigh)', 10 + k, 0, 0, 5)]);
  }
  assert.equal(pruneCalls, 1, 'Protected-overflow UsageLedger must debounce pruneOldFiles instead of scanning on every write');
});
