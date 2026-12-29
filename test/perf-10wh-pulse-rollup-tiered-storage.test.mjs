import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const usageCore = require(path.join(ROOT, 'usage-core.js'));
const homeStorage = require(path.join(ROOT, 'src', 'runtime', 'home-studio-storage.js'));

const FULL_MODEL_CASES = [
  ['model_placeholder_m535', 'Gemini Neon (XHigh)'],
  ['model_placeholder_m559', 'Gemini Helium (XHigh)'],
  ['model_placeholder_m528', 'Gemini Hydrogen (XHigh)'],
  ['model_placeholder_m437', 'Gemini Carbon (Medium)'],
  ['model_placeholder_m318', 'Gemini 3.8 Flash (High)'],
  ['model_openai_gpt_oss_120b_medium', 'GPT-OSS 120B (Medium)'],
  ['gemini-3.8-flash-high', 'Gemini 3.8 Flash (High)'],
  ['gemini-4-neon-xhigh-tiered', 'Gemini Neon (XHigh)'],
  ['gemini-4-helium-xhigh [256k-context]', 'Gemini Helium (XHigh)'],
  ['gemini-4-hydrogen-high [200k]', 'Gemini Hydrogen (High)'],
  ['gemini-4-carbon-medium', 'Gemini Carbon (Medium)'],
  ['gemini-pro-orchestrator-neon', 'Orchestrator (Neon)'],
  ['claude-sonnet-4-6-thinking-20260514', 'Claude Sonnet 4.6 (Thinking)'],
  ['claude-opus-5-5-high-20260901', 'Claude Opus 5.5 (High)'],
  ['gemini-2.5-pro-preview-high', 'Gemini 2.5 Pro-Preview (High)'],
  ['gemini-4-neon-s', 'Gemini Neon-S'],
  ['gemini-4-carbon-ultra', 'Gemini Carbon (Ultra)'],
  ['neon-s', 'neon-s'],
  ['carbon-ultra', 'carbon-ultra'],
  ['unknown-canary-xyz-high', 'unknown-canary-xyz-high'],
  ['   ', 'Unknown'],
  ['', 'Unknown'],
];

function makeDay(dateMs, modelNames, { callsPerModel = 2, inpBase = 1000, crBase = 4000, cwBase = 200, outBase = 500 } = {}) {
  const models = {};
  const hours = new Array(24).fill(0);
  let input = 0, output = 0, cacheRead = 0, cacheWrite = 0, total = 0, calls = 0;
  for (let i = 0; i < modelNames.length; i++) {
    const mk = modelNames[i];
    const inp = inpBase + i * 100;
    const cr = crBase + i * 200;
    const cw = cwBase;
    const out = outBase + i * 50;
    const tot = inp + cr + cw + out;
    models[mk] = { input: inp, output: out, cacheRead: cr, cacheWrite: cw, total: tot, calls: callsPerModel };
    input += inp;
    output += out;
    cacheRead += cr;
    cacheWrite += cw;
    total += tot;
    calls += callsPerModel;
    hours[(i * 3) % 24] += callsPerModel;
  }
  const dk = usageCore.homeDayKey(new Date(dateMs));
  return [dk, { input, output, cacheRead, cacheWrite, total, calls, hours, models }];
}

function makeRichDataset(nowDate) {
  const nowMs = nowDate.getTime();
  const names = FULL_MODEL_CASES.map(([raw]) => raw);
  const recs = [];
  for (let i = 0; i < 6; i++) {
    const days = {};
    const dayOffsets = [0, 3, 12, 45, 210];
    let calls = 0;
    for (const off of dayOffsets) {
      const slice = names.slice(i * 3, i * 3 + 4);
      if (!slice.length) continue;
      const [dk, dd] = makeDay(nowMs - off * 86400_000, slice);
      days[dk] = dd;
      calls += dd.calls;
    }
    const isSub = i === 3;
    recs.push({
      cascadeId: `c-${i}`,
      stepCount: calls * 2,
      lastModifiedSec: Math.floor(nowMs / 1000) - i * 3600,
      gmCount: calls,
      subagent: isSub,
      parentId: isSub ? 'c-2' : '',
      archived: i === 5,
      workspace: i % 2 === 0 ? 'obsidian-prism' : 'docs-site',
      dbMtimeSec: 0,
      dbSize: 0,
      calls,
      days,
    });
  }
  // Ensure empty-model & trailing-case models are exercised
  const [dkToday, ddTail] = makeDay(nowMs, names.slice(18));
  recs.push({
    cascadeId: 'c-tail',
    stepCount: 4,
    lastModifiedSec: Math.floor(nowMs / 1000),
    gmCount: 2,
    subagent: false,
    workspace: 'obsidian-prism',
    calls: ddTail.calls,
    days: { [dkToday]: ddTail },
  });
  return recs;
}

test('usage-core memoized normRollupModel preserves 100% canary/alias/blank parity across 24h/7d/30d/all and billable modes', () => {
  const nowDate = new Date(Date.UTC(2026, 11, 26, 12, 0, 0));
  const recs = makeRichDataset(nowDate);

  // Verify every single model normalization case
  const allNames = FULL_MODEL_CASES.map(([raw]) => raw);
  const [dk0, dd0] = makeDay(nowDate.getTime(), allNames, { callsPerModel: 1, inpBase: 10, crBase: 20, cwBase: 5, outBase: 5 });
  const single = [{ cascadeId: 'm-all', calls: dd0.calls, days: { [dk0]: dd0 } }];
  const resModels = usageCore.aggregateUsageRollup(single, 'all', 0.25, 'zh-CN', nowDate);
  const expectedByNorm = new Map();
  for (let i = 0; i < FULL_MODEL_CASES.length; i++) {
    const [, norm] = FULL_MODEL_CASES[i];
    const tok = (10 + i * 100) + (20 + i * 200) + 5 + (5 + i * 50);
    expectedByNorm.set(norm, (expectedByNorm.get(norm) || 0) + tok);
  }
  assert.equal(resModels.models.length, expectedByNorm.size);
  for (const m of resModels.models) {
    assert.equal(m.tokens, expectedByNorm.get(m.id), `Normalized model ${m.id} token mismatch`);
  }

  // Verify range filters (24h falls back to HOME_RANGES[0] = all by contract, 7d, 30d, all) + billable mode
  const r24 = usageCore.aggregateUsageRollup(recs, '24h', 0.25, 'zh-CN', nowDate, { includeArchived: true });
  const rAll = usageCore.aggregateUsageRollup(recs, 'all', 0.25, 'zh-CN', nowDate, { includeArchived: true });
  const r30 = usageCore.aggregateUsageRollup(recs, '30d', 0.25, 'zh-CN', nowDate, { includeArchived: true });
  const r7 = usageCore.aggregateUsageRollup(recs, '7d', 0.25, 'zh-CN', nowDate, { includeArchived: true });
  const rBil = usageCore.aggregateUsageRollup(recs, 'all', 0.25, 'zh-CN', nowDate, { includeArchived: true, metricMode: 'billable' });
  const rActive = usageCore.aggregateUsageRollup(recs, 'all', 0.25, 'zh-CN', nowDate, { includeArchived: false });

  assert.deepStrictEqual(r24, rAll);
  assert.ok(rAll.tokens > r30.tokens && r30.tokens > r7.tokens && r7.tokens > 0);
  assert.equal(rAll.sessions, 6); // 7 records total minus subagent c-3, includes archived c-5 and c-tail
  assert.equal(rAll.archivedSessions, 1);
  assert.equal(rAll.subagentSessions, 1);
  assert.equal(rActive.sessions, 5);
  assert.ok(rBil.tokens < rAll.tokens && rBil.tokens === rAll.tokens - rAll.cacheReadTokens);
  assert.equal(rAll.modelDays.length, 3); // cSt = 30d window keeps only offsets 0, 3, 12

  // Verify billable mode does not emit empty modelDays objects when all model tokens are 0 (cacheRead-only)
  const zeroBilRec = [{
    cascadeId: 'zb',
    calls: 1,
    days: { [dk0]: { calls: 1, input: 0, output: 0, cacheRead: 1000, cacheWrite: 0, total: 1000, hours: [1], models: { 'neon-s': { calls: 1, input: 0, output: 0, cacheRead: 1000, cacheWrite: 0, total: 1000 } } } },
  }];
  const zbRes = usageCore.aggregateUsageRollup(zeroBilRec, 'all', 0.25, 'zh-CN', nowDate, { metricMode: 'billable' });
  assert.equal(zbRes.modelDays.length, 0);

  // Verify BigInt safety in fast toNum path
  const bigRec = [{
    cascadeId: 'bi',
    calls: 2n,
    days: { [dk0]: { calls: 2n, input: 100n, output: 50n, cacheRead: 0n, cacheWrite: 0n, total: 150n, hours: [2n], models: { 'gemini-4-neon-s': { calls: 2n, input: 100n, output: 50n, cacheRead: 0n, cacheWrite: 0n, total: 150n } } } },
  }];
  const biRes = usageCore.aggregateUsageRollup(bigRec, 'all', 0.25, 'zh-CN', nowDate);
  assert.equal(biRes.tokens, 150);
  assert.equal(biRes.calls, 2);
  assert.equal(biRes.model, 'Gemini Neon-S');
});

test('usage-core bounded normRollupModel cache handles 10,000 distinct canary names without throwing or corrupting outputs', () => {
  const nowDate = new Date(Date.UTC(2026, 11, 26, 12, 0, 0));
  const dk = usageCore.homeDayKey(nowDate);
  const models = {};
  for (let i = 0; i < 10000; i++) {
    models[`canary-x${i}-high`] = { calls: 1, input: 1, output: 1, cacheRead: 0, cacheWrite: 0, total: 2 };
  }
  const res = usageCore.aggregateUsageRollup([{ cascadeId: 'many', calls: 10000, days: { [dk]: { calls: 10000, input: 10000, output: 10000, cacheRead: 0, cacheWrite: 0, total: 20000, hours: [1], models } } }], 'all', 0.25, 'zh-CN', nowDate);
  assert.equal(res.models.length, 10000);
  assert.equal(res.tokens, 20000);
  // Cached alias still resolves cleanly after cache wrap/clear cycles
  const aliasRes = usageCore.aggregateUsageRollup([{ cascadeId: 'a', calls: 1, days: { [dk]: { calls: 1, input: 10, output: 0, cacheRead: 0, cacheWrite: 0, total: 10, hours: [1], models: { model_placeholder_m535: { calls: 1, input: 10, output: 0, cacheRead: 0, cacheWrite: 0, total: 10 } } } } }], 'all', 0.25, 'zh-CN', nowDate);
  assert.equal(aliasRes.model, 'Gemini Neon (XHigh)');
});

test('home-studio-storage tiered compaction covers hot-only, multi-tier cold fold, coldIn merge, prototype pollution & BigInt guards', () => {
  const nowDate = new Date(Date.UTC(2026, 11, 26, 12, 0, 0));
  const nowMs = nowDate.getTime();
  const baseSec = Math.floor(nowMs / 1000);

  // 1) Normal un-pressured hot-only payload (no cold buckets)
  const smallMap = new Map();
  for (let i = 0; i < 5; i++) {
    const [dk, dd] = makeDay(nowMs - i * 86400_000, ['gemini-4-neon-s']);
    smallMap.set(`s-${i}`, { cascadeId: `s-${i}`, lastModifiedSec: baseSec - i * 60, dbMtimeSec: 0, dbSize: 0, calls: dd.calls, workspace: 'ws-a', days: { [dk]: dd } });
  }
  const smallRes = homeStorage.buildTieredLocalPayload(smallMap);
  assert.equal(smallRes.hotCount, 5);
  assert.equal(smallRes.coldCount, 0);
  assert.equal(smallRes.hasColdBuckets, false);
  const smallParsed = JSON.parse(smallRes.json);
  assert.equal(Object.hasOwn(smallParsed['s-0'], 'dbMtimeSec'), false);
  assert.equal(Object.hasOwn(smallParsed['s-0'], 'dbSize'), false);
  assert.equal(Array.isArray(smallParsed['s-0'].days[usageCore.homeDayKey(nowDate)].hours), false);

  // 2) Extreme 3,500-session multi-tier compaction stays <= 72,000 chars with 100% lossless rollup totals
  const hugeMap = new Map();
  const ws = ['ws-0', 'ws-1', 'ws-2', 'ws-3', 'ws-4', 'ws-5'];
  for (let i = 0; i < 3500; i++) {
    const days = {};
    let calls = 0;
    for (let d = 0; d < 12; d++) {
      const [dk, dd] = makeDay(nowMs - ((i + d) % 360) * 86400_000, ['gemini-4-neon-s', 'gemini-4-carbon-ultra', 'model_placeholder_m535']);
      days[dk] = dd;
      calls += dd.calls;
    }
    hugeMap.set(`h-${i}`, {
      cascadeId: `h-${i}`,
      lastModifiedSec: baseSec - i * 60,
      subagent: i % 5 === 0,
      archived: i % 11 === 0,
      workspace: ws[i % ws.length],
      dbMtimeSec: 0,
      dbSize: 0,
      calls,
      days,
    });
  }
  const expectedAgg = usageCore.aggregateUsageRollup([...hugeMap.values()], 'all', 0.25, 'zh-CN', nowDate, { includeArchived: true });
  const tiered = homeStorage.buildTieredLocalPayload(hugeMap);
  assert.ok(tiered.json.length <= homeStorage.LS_CHAR_BUDGET);
  assert.equal(tiered.fullEntries.length, 3500);
  assert.equal(tiered.hasColdBuckets, true);
  const recoveredAgg = usageCore.aggregateUsageRollup(Object.values(JSON.parse(tiered.json)), 'all', 0.25, 'zh-CN', nowDate, { includeArchived: true });
  assert.equal(recoveredAgg.tokens, expectedAgg.tokens);
  assert.equal(recoveredAgg.calls, expectedAgg.calls);
  assert.equal(recoveredAgg.sessions, expectedAgg.sessions);
  assert.equal(recoveredAgg.archivedSessions, expectedAgg.archivedSessions);
  assert.equal(recoveredAgg.subagentSessions, expectedAgg.subagentSessions);
  assert.equal(recoveredAgg.subagentTokens, expectedAgg.subagentTokens);

  // 3) Prototype pollution & nested BigInt in cold-tail records are scrubbed before leaving fullEntries / JSON
  const malJson = '{"days":{"__proto__":{"calls":9,"total":99},"constructor":{"calls":2,"total":22},"2026-12-20":{"calls":1,"total":10,"models":{"__proto__":{"calls":3,"total":33},"prototype":{"calls":4,"total":44},"neon-s":{"calls":1,"total":10}}}}}';
  const malMap = new Map();
  for (let i = 0; i < 130; i++) {
    malMap.set(`ok-${i}`, { cascadeId: `ok-${i}`, lastModifiedSec: baseSec - i, calls: 1, days: { '2026-12-20': { calls: 1, total: 10, models: { 'neon-s': { calls: 1, total: 10 } } } } });
  }
  malMap.set('__proto__', JSON.parse(malJson));
  malMap.set('cold-evil', JSON.parse(malJson));
  malMap.set('cold-big', { cascadeId: 'cold-big', lastModifiedSec: 10n, calls: 1n, days: { '2026-12-20': { calls: 1n, total: 10n, hours: { 1: 1n }, models: { 'neon-s': { calls: 1n, total: 10n } } } } });
  const malRes = homeStorage.buildTieredLocalPayload(malMap);
  assert.equal(({}).calls, undefined);
  assert.equal(({}).total, undefined);
  assert.equal(malRes.fullEntries.some(([id]) => id === '__proto__'), false);
  const evilEntry = malRes.fullEntries.find(([id]) => id === 'cold-evil')?.[1];
  assert.ok(evilEntry);
  assert.equal(Object.hasOwn(evilEntry.days, '__proto__'), false);
  assert.equal(Object.hasOwn(evilEntry.days, 'constructor'), false);
  assert.equal(Object.hasOwn(evilEntry.days['2026-12-20'].models, '__proto__'), false);
  assert.equal(Object.hasOwn(evilEntry.days['2026-12-20'].models, 'prototype'), false);
  const bigEntry = malRes.fullEntries.find(([id]) => id === 'cold-big')?.[1];
  assert.equal(typeof bigEntry.lastModifiedSec, 'number');
  assert.doesNotThrow(() => JSON.stringify(bigEntry));
});

test('home-studio-storage recovers cleanly from corrupt JSON and QuotaExceededError without dropping in-memory hot data', () => {
  const prevLs = globalThis.localStorage;
  let setCalls = 0;
  globalThis.localStorage = {
    getItem: () => '{"partial":{"days":',
    setItem: () => {
      setCalls += 1;
      const err = new Error('Storage quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    },
  };
  try {
    const recs = new Map();
    const store = homeStorage.createScopeCacheStore(recs, (sc) => `ag-test:${sc}`, (_id, r) => r, () => true, () => false);
    assert.equal(store.l('local', () => 'local'), false);
    recs.set('hot-1', { cascadeId: 'hot-1', lastModifiedSec: 1000, calls: 1, days: { '2026-12-25': { calls: 1, total: 50 } } });
    store.m();
    assert.equal(store.f('local', false, false), false);
    assert.equal(setCalls, 1);
    assert.equal(recs.size, 1);
    assert.equal(store.d(), true);
  } finally {
    if (prevLs === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevLs;
  }
});
