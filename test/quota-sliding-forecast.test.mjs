import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { QuotaPaceTracker } from '../vendor/pulse-dashboard/sidecars/panel/quota-pace-tracker.mjs';
import { MetricsStore } from '../vendor/pulse-dashboard/sidecars/panel/store.mjs';
import { fallbackQuotaFromUserStatus } from '../vendor/pulse-dashboard/sidecars/panel/quota-fallback.mjs';
import { normalizeRendererUserStatus } from '../vendor/pulse-dashboard/sidecars/panel/renderer-rpc-normalizers.mjs';

const require = createRequire(import.meta.url);
const usageCore = require('../usage-core.js');

const MIN = 60 * 1000;
const HR = 60 * MIN;

const mkGroup = (id, wk, remaining, resetAt) => [
  { id, name: id === 'gemini' ? 'Gemini' : 'Claude / GPT', windows: { [wk]: { available: true, remaining, resetAt: new Date(resetAt).toISOString() } } },
];

test('QuotaPaceTracker: cold-start single point uses smooth cycle fallback with no 6% cliff', () => {
  const tracker = new QuotaPaceTracker();
  const t0 = Date.parse('2026-12-26T10:00:00Z');
  const [g] = tracker.annotate('acct-a', mkGroup('gemini', '5h', 0.96, t0 + 4.5 * HR), t0);
  const w = g.windows['5h'];
  assert.equal(w.expPct, 90);
  assert.equal(w.paceTrend, 'slow');
  assert.ok(Number.isFinite(w.etaMs) && w.etaMs > 0);

  // Pure usage-core fallback matches weekly +-10% tolerance: 5.5% used stays on_track, 11% used triggers fast & smooth exhaustInMs (no 6% cliff)
  const fcMild = usageCore.quotaForecast({ remaining: 0.945, resetAt: t0 + 167.8 * HR }, 'weekly', t0);
  assert.equal(fcMild.paceTrend, 'on_track');
  assert.equal(fcMild.willExhaust, false);
  const fc = usageCore.quotaForecast({ remaining: 0.89, resetAt: t0 + 167.8 * HR }, 'weekly', t0);
  assert.equal(fc.paceTrend, 'fast');
  assert.equal(fc.willExhaust, true);
  assert.ok(Number.isFinite(fc.exhaustInMs) && fc.exhaustInMs > 0);
});

test('QuotaPaceTracker: weekly 80% remaining (ahead of 16% expected) ignores 3-min 0.4% micro-drop and stays ok', () => {
  const tracker = new QuotaPaceTracker();
  const t0 = Date.parse('2026-12-26T10:00:00Z');
  const resetAt = t0 + 27 * HR; // 1d3h remaining -> expPct ~16.1%
  tracker.annotate('acct-a', mkGroup('gemini', 'weekly', 0.804, resetAt), t0);
  const [g] = tracker.annotate('acct-a', mkGroup('gemini', 'weekly', 0.80, resetAt), t0 + 3 * MIN);
  const w = g.windows.weekly;
  assert.equal(w.paceTrend, 'slow');
  assert.equal(w.pace, 'ok', 'high weekly remaining ahead of expected mark must stay ok (never orange tight)');
  assert.ok(w.etaMs === null || w.etaMs > 27 * HR, `3-min 0.4% weekly dip must never extrapolate early empty ETA, got ${w.etaMs}`);

  // Even a 30-min 2% burst on a weekly pool gets duty-cycle damped and stays ok while far ahead of expected mark
  const [g2] = tracker.annotate('acct-a', mkGroup('gemini', 'weekly', 0.78, resetAt), t0 + 33 * MIN);
  assert.equal(g2.windows.weekly.pace, 'ok');
  assert.ok(g2.windows.weekly.etaMs > 27 * HR);

  // usage-core stays aligned with backend pace='ok'
  const fc = usageCore.quotaForecast(w, 'weekly', t0 + 3 * MIN);
  assert.equal(fc.status, 'ok');
});

test('QuotaPaceTracker: active 10~90 min sliding slope computes accurate etaMs and pace', () => {
  const tracker = new QuotaPaceTracker();
  const t0 = Date.parse('2026-12-26T10:00:00Z');
  const resetAt = t0 + 4 * HR;
  tracker.annotate('acct-a', mkGroup('gemini', '5h', 0.80, resetAt), t0);
  const [g] = tracker.annotate('acct-a', mkGroup('gemini', '5h', 0.60, resetAt), t0 + 30 * MIN);
  const w = g.windows['5h'];
  // 0.20 drop over 30 min -> 0.60 remaining empties in 90 min
  assert.ok(Math.abs(w.etaMs - 90 * MIN) <= 2000, `expected ~90m ETA, got ${w.etaMs}`);
  assert.equal(w.pace, 'tight');
  assert.equal(w.paceTrend, 'fast');

  // usage-core consumes precomputed backend fields directly
  const fc = usageCore.quotaForecast(w, '5h', t0 + 30 * MIN);
  assert.equal(fc.willExhaust, true);
  assert.ok(Math.abs(fc.exhaustInMs - 90 * MIN) <= 2000);
  assert.equal(fc.expectedRemaining, w.expPct / 100);
});

test('QuotaPaceTracker: 5h pool rejects tiny 3-min 0.5% noise and accepts extreme 8% drop in 3 min', () => {
  const tracker = new QuotaPaceTracker();
  const t0 = Date.parse('2026-12-26T10:00:00Z');
  const resetAt = t0 + 2.5 * HR;
  tracker.annotate('acct-a', mkGroup('gemini', '5h', 0.80, resetAt), t0);
  const [gSmall] = tracker.annotate('acct-a', mkGroup('gemini', '5h', 0.795, resetAt), t0 + 3 * MIN);
  assert.equal(gSmall.windows['5h'].pace, 'ok', 'small 3-min 5h dip ahead of 50% mark must stay ok');

  const [gBig] = tracker.annotate('acct-a', mkGroup('gemini', '5h', 0.71, resetAt), t0 + 3 * MIN + 5000);
  assert.ok(gBig.windows['5h'].etaMs !== null && gBig.windows['5h'].etaMs < 60 * MIN);
  assert.equal(gBig.windows['5h'].pace, 'low');
});

test('QuotaPaceTracker: mid-cycle +1% rise and holiday resetMs +5min reset cycleStartMs/startRem', () => {
  const tracker = new QuotaPaceTracker();
  const t0 = Date.parse('2026-12-26T10:00:00Z');
  tracker.annotate('acct-a', mkGroup('gemini', '5h', 0.20, t0 + 4 * HR), t0);
  // Holiday reset jumps rem to 0.90 and resetMs forward to +3h (from +4h -> wait: forward > +5min!)
  const t1 = t0 + 10 * MIN;
  tracker.annotate('acct-a', mkGroup('gemini', '5h', 0.90, t1 + 3 * HR), t1);
  // 1h into observed 3h cycle -> expected remaining = 0.90 * (2/3) = 0.60 (60%)
  const t2 = t1 + 1 * HR;
  const [g] = tracker.annotate('acct-a', mkGroup('gemini', '5h', 0.60, t1 + 3 * HR), t2);
  const w = g.windows['5h'];
  assert.equal(w.expPct, 60);
  assert.equal(w.paceTrend, 'on_track');

  // Now simulate resetMs jumping forward > 5 min even with flat rem
  const t3 = t2 + 10 * MIN;
  const [g2] = tracker.annotate('acct-a', mkGroup('gemini', '5h', 0.60, t3 + 5 * HR), t3);
  assert.equal(tracker.pools.get('acct-a|gemini|5h').samples.length, 1);
  assert.equal(g2.windows['5h'].expPct, 60);
});

test('QuotaPaceTracker: 30-min idle decay suppresses burst depletion alarm back to gentle cycle pace', () => {
  const tracker = new QuotaPaceTracker();
  const t0 = Date.parse('2026-12-26T10:00:00Z');
  const resetAt = t0 + 6 * 24 * HR;
  tracker.annotate('acct-a', mkGroup('gemini', 'weekly', 1.0, resetAt), t0);
  tracker.annotate('acct-a', mkGroup('gemini', 'weekly', 0.70, resetAt), t0 + 15 * MIN);
  // Idle for 35 min (0 drop)
  const [g] = tracker.annotate('acct-a', mkGroup('gemini', 'weekly', 0.70, resetAt), t0 + 50 * MIN);
  const w = g.windows.weekly;
  assert.equal(w.etaMs, null, 'idle decay must clear burst depletion etaMs');
  assert.equal(w.pace, 'ok', 'idle decay must drop gentle cycle pace back to ok for 70% remaining');

  const fc = usageCore.quotaForecast(w, 'weekly', t0 + 50 * MIN);
  assert.equal(fc.willExhaust, false);
  assert.equal(fc.status, 'ok');
});

test('MetricsStore preserves zero-risk GetUserStatus TTL/{} contract and clears paceTracker on account switch', async (t) => {
  const calls = [];
  let email = 'alice@example.com';
  let rem = 0.80;
  const resetAt = new Date(Date.now() + 4 * HR).toISOString();
  const store = new MetricsStore({
    async discover() { return { pid: 1, mode: 'renderer-proxy' }; },
    async call(method, params) {
      calls.push({ method, params });
      return {
        userStatus: {
          email,
          cascadeModelConfigData: {
            clientModelConfigs: [
              { label: 'Krypton (High)', modelId: 'krypton-high', quotaInfo: { remainingFraction: rem, resetTime: resetAt, window: '5h' } },
            ],
          },
        },
      };
    },
  }, { background: null, transcripts: null });
  t.after(() => store.dispose());

  await store.refreshQuota(false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'GetUserStatus');
  assert.deepEqual(calls[0].params, {});
  assert.equal(store.quota[0].id, 'gemini');
  assert.ok('pace' in store.quota[0].windows['5h']);
  assert.ok('expPct' in store.quota[0].windows['5h']);

  // Second non-forced refresh within 60s TTL MUST NOT hit RPC
  await store.refreshQuota(false);
  assert.equal(calls.length, 1);

  // Account switch clears previous account's sliding samples
  assert.ok(store.paceTracker.pools.size > 0);
  const prevKeys = [...store.paceTracker.pools.keys()];
  email = 'bob@example.com';
  rem = 0.90;
  await store.refreshQuota(true);
  assert.equal(calls[1].method, 'GetUserStatus');
  assert.deepEqual(calls[1].params, {});
  const nextKeys = [...store.paceTracker.pools.keys()];
  assert.equal(nextKeys.some((k) => prevKeys.includes(k)), false);
});

test('quota-fallback & usage-core route Google provider and 90-element codenames without gemini prefix into gemini pool', () => {
  const now = Date.parse('2026-12-26T12:00:00Z');
  const resetTime = new Date(now + 3 * HR).toISOString();
  const normalized = normalizeRendererUserStatus({
    userStatus: {
      email: 'dev@example.com',
      cascadeModelConfigData: {
        clientModelConfigs: [
          { label: 'Project Aurora', modelId: 'aurora-v1', apiProvider: 'API_PROVIDER_GOOGLE_GEMINI', quotaInfo: { remainingFraction: 0.72, resetTime, window: '5h' } },
          { label: 'Xenon-S', modelId: 'xenon-s', quotaInfo: { remainingFraction: 0.65, resetTime, window: '5h' } },
          { label: 'Claude Opus 5.5', modelId: 'claude-opus-5-5', apiProvider: 'API_PROVIDER_ANTHROPIC', quotaInfo: { remainingFraction: 0.90, resetTime, window: '5h' } },
        ],
      },
    },
  });
  const pools = fallbackQuotaFromUserStatus(normalized, now);
  const ids = pools.map((g) => g.id).sort();
  assert.deepEqual(ids, ['claude', 'gemini']);
  const gem = pools.find((g) => g.id === 'gemini');
  assert.equal(gem.windows['5h'].remaining, 0.65);

  assert.equal(usageCore.quotaGroupKind({ id: 'xenon-s-pool', name: 'Xenon-S' }), 'gemini');
  assert.equal(usageCore.quotaGroupKind({ id: 'krypton-weekly', name: 'Krypton' }), 'gemini');
  assert.equal(usageCore.chooseQuotaGroup([gem, { id: 'claude', name: 'Claude / GPT', windows: { '5h': { available: true, remaining: 0.9, resetAt: resetTime } } }], 'Krypton (High)')?.id, 'gemini');
});

test('QuotaPaceTracker: weekly 10% tolerance & high-remaining guard keep day-1 81.97% ok while preserving tight/low alerts', () => {
  const tracker = new QuotaPaceTracker();
  const t0 = Date.parse('2026-12-27T19:36:19Z');
  // Live repro: gemini-weekly rem=81.97%, leftMs=146.3h (expPct=87.1%, delta=-0.0511, etaMs~98.5h)
  const [gLive] = tracker.annotate('acct-live', mkGroup('gemini', 'weekly', 0.81969196, t0 + 146.3 * HR), t0);
  const wLive = gLive.windows.weekly;
  assert.equal(wLive.expPct, 87.1);
  assert.equal(wLive.paceTrend, 'on_track');
  assert.equal(wLive.pace, 'ok');

  // Weekly 20.66% remaining (expPct~60.7%) stays fast + tight
  const [gTight] = tracker.annotate('acct-tight', mkGroup('claude', 'weekly', 0.2066016, t0 + 102 * HR), t0);
  assert.equal(gTight.windows.weekly.paceTrend, 'fast');
  assert.equal(gTight.windows.weekly.pace, 'tight');

  // Weekly <= 50% burning fast with tight ETA (<= min(0.6*left, 24h)) triggers tight
  const [gMid] = tracker.annotate('acct-mid', mkGroup('gemini', 'weekly', 0.45, t0 + 100 * HR), t0);
  // expRem = 100/168 = 0.5952 -> delta=-0.1452 (fast); cycleBurn = 0.55/68h -> etaMs ~55.6h > 24h -> ok
  assert.equal(gMid.windows.weekly.paceTrend, 'fast');
  assert.equal(gMid.windows.weekly.pace, 'ok');
  tracker.annotate('acct-mid2', mkGroup('gemini', 'weekly', 0.49, t0 + 100 * HR), t0);
  const [gMidBurn] = tracker.annotate('acct-mid2', mkGroup('gemini', 'weekly', 0.39, t0 + 100 * HR), t0 + 40 * MIN);
  assert.equal(gMidBurn.windows.weekly.paceTrend, 'fast');
  assert.ok(gMidBurn.windows.weekly.etaMs <= 24 * HR, `expected <=24h ETA, got ${gMidBurn.windows.weekly.etaMs}`);
  assert.equal(gMidBurn.windows.weekly.pace, 'tight');

  // Low remaining (<= 15%) stays low
  const [gLow] = tracker.annotate('acct-low', mkGroup('gemini', 'weekly', 0.14, t0 + 80 * HR), t0);
  assert.equal(gLow.windows.weekly.pace, 'low');

  // 5h high remaining (60%) burning fast (etaMs <= 2h) stays tight
  tracker.annotate('acct-5h', mkGroup('gemini', '5h', 0.80, t0 + 4 * HR), t0);
  const [g5h] = tracker.annotate('acct-5h', mkGroup('gemini', '5h', 0.60, t0 + 4 * HR), t0 + 30 * MIN);
  assert.ok(g5h.windows['5h'].etaMs <= 2 * HR);
  assert.equal(g5h.windows['5h'].pace, 'tight');
});
