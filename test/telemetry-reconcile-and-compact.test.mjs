import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import {
  mergeTranscriptDeficit,
  reconcileLocalTranscriptUsage,
  RECONCILE_MAX_TRANSCRIPT_BYTES,
} from '../src/daemon/telemetry-transcript-reconcile.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const usageCore = require(path.join(ROOT, 'usage-core.js'));
const homeStudioPanel = require(path.join(ROOT, 'home-studio-panel.js'));

test('mergeTranscriptDeficit recovers missing CHECKPOINT/heavy-transcript tokens without polluting named models with unknown', () => {
  const existing = {
    cascadeId: '11111111-2222-3333-4444-555555555555',
    stepCount: 40,
    lastModifiedSec: 1700000100,
    gmCount: 10,
    subagent: false,
    workspace: 'demo-ws',
    parentId: '',
    calls: 10,
    days: {
      '2026-12-28': {
        calls: 10,
        input: 10000,
        cacheRead: 90000,
        cacheWrite: 0,
        output: 5000,
        total: 105000,
        hours: Array.from({ length: 24 }, (_, h) => (h === 10 ? 10 : 0)),
        models: {
          'Gemini 4 Neon': { calls: 10, input: 10000, cacheRead: 90000, cacheWrite: 0, output: 5000, total: 105000 },
        },
      },
    },
  };

  // Transcript has 12 calls (including 2 untagged CHECKPOINT compaction calls with +2000 in / +40000 cacheRead / +1000 out)
  const txRec = {
    cascadeId: existing.cascadeId,
    stepCount: 46,
    lastModifiedSec: 1700000200,
    gmCount: 12,
    subagent: false,
    workspace: '',
    parentId: '',
    calls: 12,
    days: {
      '2026-12-28': {
        calls: 12,
        input: 12000,
        cacheRead: 130000,
        cacheWrite: 0,
        output: 6000,
        total: 148000,
        hours: Array.from({ length: 24 }, (_, h) => (h === 10 ? 12 : 0)),
        models: {
          unknown: { calls: 12, input: 12000, cacheRead: 130000, cacheWrite: 0, output: 6000, total: 148000 },
        },
      },
    },
  };

  const { changed, record } = mergeTranscriptDeficit(existing, txRec);
  assert.equal(changed, true);
  assert.equal(record.calls, 12);
  assert.equal(record.days['2026-12-28'].total, 148000);
  assert.equal(record.days['2026-12-28'].cacheRead, 130000);
  assert.equal(record.days['2026-12-28'].models.unknown, undefined, 'untagged deficit must roll into dominant named model');
  assert.equal(record.days['2026-12-28'].models['Gemini 4 Neon'].total, 148000);
  assert.equal(record.days['2026-12-28'].models['Gemini 4 Neon'].calls, 12);
  assert.equal(record.workspace, 'demo-ws', 'existing workspace metadata must be preserved');

  // Re-running with equal transcript is a clean no-op
  const second = mergeTranscriptDeficit(record, txRec);
  assert.equal(second.changed, false);

  // Smeared multi-day LS cache (e.g. interpolated across 3 days) must be healed to exact transcript days with 0 double-counting
  const smearedExisting = {
    ...existing,
    calls: 12,
    days: {
      '2026-11-25': { calls: 4, input: 4000, cacheRead: 40000, cacheWrite: 0, output: 2000, total: 46000, hours: new Array(24).fill(0), models: { 'Gemini 4 Carbon': { calls: 4, input: 4000, cacheRead: 40000, cacheWrite: 0, output: 2000, total: 46000 } } },
      '2026-11-26': { calls: 4, input: 4000, cacheRead: 40000, cacheWrite: 0, output: 2000, total: 46000, hours: new Array(24).fill(0), models: { 'Gemini 4 Hydrogen': { calls: 4, input: 4000, cacheRead: 40000, cacheWrite: 0, output: 2000, total: 46000 } } },
      '2026-12-20': { calls: 4, input: 4000, cacheRead: 40000, cacheWrite: 0, output: 2000, total: 46000, hours: new Array(24).fill(0), models: { 'Gemini 4 Carbon': { calls: 4, input: 4000, cacheRead: 40000, cacheWrite: 0, output: 2000, total: 46000 } } },
    },
  };
  const exactTx = {
    ...txRec,
    calls: 12,
    days: {
      '2026-11-25': { calls: 12, input: 12000, cacheRead: 120000, cacheWrite: 0, output: 6000, total: 138000, hours: new Array(24).fill(0), models: { unknown: { calls: 12, input: 12000, cacheRead: 120000, cacheWrite: 0, output: 6000, total: 138000 } } },
    },
  };
  const healed = mergeTranscriptDeficit(smearedExisting, exactTx);
  assert.equal(healed.changed, true);
  assert.deepEqual(Object.keys(healed.record.days), ['2026-11-25'], 'smeared phantom days must be replaced by exact transcript dates');
  assert.equal(healed.record.days['2026-11-25'].total, 138000, 'must never double-count smeared tokens');
  assert.equal(healed.record.days['2026-11-25'].models.unknown, undefined, 'unknown-only legacy transcript must inherit existing LS model');
  assert.equal(healed.record.days['2026-11-25'].models['Gemini 4 Carbon'].total, 138000);
});

test('reconcileLocalTranscriptUsage scans brain transcripts >64MB-capable path, is idempotent, and respects forkSliced guard', async () => {
  assert.ok(RECONCILE_MAX_TRANSCRIPT_BYTES >= 256 * 1024 * 1024, 'reconciler cap must support >64MB local transcripts');
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-tx-reconcile-'));
  const cid = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const forkCid = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
  try {
    const mkTx = (id, lines) => {
      const dir = path.join(tmpHome, '.gemini', 'antigravity', 'brain', id, '.system_generated', 'logs');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'transcript.jsonl'), lines.map((o) => JSON.stringify(o)).join('\n') + '\n', 'utf8');
    };
    const mkStep = (idx, ts, model, inp, cacheRead, out) => ({
      step_index: idx,
      created_at: ts,
      model,
      input_tokens: inp,
      cache_read_tokens: cacheRead,
      output_tokens: out,
    });
    mkTx(cid, [
      mkStep(1, '2026-12-28T09:00:00.000Z', 'MODEL_PLACEHOLDER_M47', 1200, 18000, 800),
      mkStep(2, '2026-12-28T09:05:00.000Z', '', 500, 25000, 300),
    ]);
    mkTx(forkCid, [
      mkStep(1, '2026-12-28T10:00:00.000Z', 'MODEL_PLACEHOLDER_M47', 9000, 90000, 1000),
    ]);

    const tel = {};
    const diskCache = new Map([
      [forkCid, { forkSliced: 1, stepCount: 1, lastModifiedSec: 1700000000, record: { cascadeId: forkCid, calls: 1, days: {} } }],
    ]);
    const written = [];
    const putUsageDiskCache = (_tel, id, sc, lm, rec) => {
      diskCache.set(id, { stepCount: sc, lastModifiedSec: lm, record: rec });
      written.push({ id, rec });
    };

    const r1 = await reconcileLocalTranscriptUsage(tel, diskCache, {
      homeDir: tmpHome,
      skipInTests: false,
      force: true,
      usageCore,
      putUsageDiskCache,
    });
    assert.equal(r1.scanned, 1, 'forkSliced session must be skipped by default');
    assert.equal(r1.updated, 1);
    assert.equal(written.length, 1);
    assert.equal(written[0].id, cid);
    const day = written[0].rec.days['2026-12-28'];
    assert.equal(day.input, 1700);
    assert.equal(day.cacheRead, 43000);
    assert.equal(day.output, 1100);
    assert.equal(day.total, 45800);
    assert.equal(day.calls, 2);

    // Second pass with unchanged size/mtime and cache skips cleanly
    tel._txReconcileAt = 0;
    const r2 = await reconcileLocalTranscriptUsage(tel, diskCache, {
      homeDir: tmpHome,
      skipInTests: false,
      usageCore,
      putUsageDiskCache,
    });
    assert.equal(r2.scanned, 0);
    assert.equal(r2.updated, 0);

    // If LS batch fetch overwrites cache with a lower record (omitting CHECKPOINT), next reconcile self-heals automatically
    diskCache.set(cid, {
      stepCount: 2,
      lastModifiedSec: 1700000000,
      record: {
        cascadeId: cid,
        calls: 1,
        days: {
          '2026-12-28': {
            calls: 1, input: 1200, cacheRead: 18000, cacheWrite: 0, output: 800, total: 20000,
            hours: new Array(24).fill(0),
            models: { 'Gemini 4 Neon': { calls: 1, input: 1200, cacheRead: 18000, cacheWrite: 0, output: 800, total: 20000 } },
          },
        },
      },
    });
    tel._txReconcileAt = 0;
    const r3 = await reconcileLocalTranscriptUsage(tel, diskCache, {
      homeDir: tmpHome,
      skipInTests: false,
      usageCore,
      putUsageDiskCache,
    });
    assert.equal(r3.scanned, 1);
    assert.equal(r3.updated, 1);
    assert.equal(diskCache.get(cid).record.days['2026-12-28'].total, 45800);
    assert.equal(diskCache.get(cid).record.days['2026-12-28'].models.unknown, undefined);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('usage-core exposes uncachedInput/outputTokens and Home Studio shows cache-inclusive sub-label with 0 CJK leak in en', () => {
  const now = new Date('2026-12-28T12:00:00Z');
  const dToday = usageCore.homeDayKey(now);
  const rec = {
    cascadeId: 'conv-cache-display',
    stepCount: 4,
    lastModifiedSec: Math.floor(now.getTime() / 1000),
    gmCount: 2,
    subagent: false,
    workspace: 'demo',
    calls: 2,
    days: {
      [dToday]: {
        calls: 2,
        input: 3000,
        cacheRead: 45000,
        cacheWrite: 0,
        output: 2000,
        total: 50000,
        hours: { 12: 2 },
        models: {
          'Gemini 4 Neon': { calls: 2, input: 3000, cacheRead: 45000, cacheWrite: 0, output: 2000, total: 50000 },
        },
      },
    },
  };
  const agg = usageCore.aggregateUsageRollup([rec], 'all', 0, 'zh-CN', now, { metricMode: 'all' });
  assert.equal(agg.tokens, 50000);
  assert.equal(agg.uncachedInput, 3000);
  assert.equal(agg.cacheReadTokens, 45000);
  assert.equal(agg.outputTokens, 2000);
  assert.equal(usageCore.formatCompactTokens(19596585070, 'zh-CN'), '196亿');
  assert.equal(usageCore.formatCompactTokens(17877324743, 'zh-CN'), '178.8亿');
  assert.equal(usageCore.formatCompactTokens(45200, 'zh-CN'), '4.5万');
  assert.equal(usageCore.formatCompactTokens(19596585070, 'zh-TW'), '196億');
  assert.equal(usageCore.formatCompactTokens(19596585070, 'en'), '19.6B');
  assert.equal(usageCore.formatCompactTokens(19596585070), '19.6B');
  assert.equal(agg.todayTokens, 50000);
  assert.equal(agg.todayCalls, 2);
  assert.ok(usageCore.HOME_RANGES.some((r) => r.id === '1d' && r.labels['zh-CN'] === '今日'));
  const dayAgg = usageCore.aggregateUsageRollup([rec], '1d', 0, 'zh-CN', now, { metricMode: 'all' });
  assert.equal(dayAgg.tokens, 50000);

  // Verify panel & views module render custom glass project picker, hero breakdown bar, and Projects tab with 0 native <select>
  const panelSrc = fs.readFileSync(path.join(ROOT, 'home-studio-panel.js'), 'utf8');
  const viewsSrc = fs.readFileSync(path.join(ROOT, 'src', 'runtime', 'home-studio-views.js'), 'utf8');
  assert.equal(panelSrc.includes("mk('select', HC + 'ws-select'"), false, 'must replace native <select> with custom glass picker');
  assert.match(viewsSrc, /ag-cs-ws-pop/);
  assert.match(viewsSrc, /ag-cs-hero-segbar/);
  assert.match(viewsSrc, /renderProjectsView/);
  assert.equal(typeof homeStudioPanel.createHomeStudioPanelController, 'function');
});

test('composer right-click menu restores direct /compact shortcut and inserts /compact into editor', async () => {
  const sb = { console, setTimeout, clearTimeout, URL };
  sb.globalThis = sb;
  sb.window = sb;
  for (const rel of [
    ['vendor', 'context-menu', 'context-menu-i18n.js'],
    ['vendor', 'context-menu', 'context-menu-share-card.js'],
    ['vendor', 'context-menu', 'context-menu-actions.js'],
    ['vendor', 'context-menu', 'context-menu-zones.js'],
    ['vendor', 'context-menu', 'context-menu-styles.js'],
  ]) {
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, ...rel), 'utf8'), sb);
  }
  const zones = sb.__agPrismContextMenuZones;
  const { ICONS, inferIcon } = { ICONS: sb.__agPrismContextMenuIcons, inferIcon: sb.__agPrismContextMenuInferIcon };

  const makeEd = () => ({
    tagName: 'TEXTAREA',
    value: '',
    selectionStart: 0,
    selectionEnd: 0,
    focus() {},
    setRangeText(s, a, b) { this.value = this.value.slice(0, a) + s + this.value.slice(b); },
    dispatchEvent() {},
  });
  const edZh = makeEd();
  let zhPicked = 0;
  const zhOptLabel = { textContent: 'compact', click() { zhPicked += 1; edZh.value = '[pill:compact] '; } };
  const zhOpt = {
    getAttribute: () => null,
    querySelector: (s) => (s.includes('menu-option-label') ? zhOptLabel : null),
    textContent: 'compact Compact the conversation now',
  };
  const mkDoc = (lang, opts = []) => ({
    documentElement: { lang, getAttribute: () => lang },
    body: {},
    querySelector: () => null,
    querySelectorAll: (s) => (s.includes('typeahead-item') ? opts : []),
  });

  const zhSpec = zones.buildMenuSpec(
    { zone: 'composer', kind: 'composer', editor: edZh, hasSelection: false, hasText: false, target: edZh },
    { doc: mkDoc('zh-CN', [zhOpt]), cfg: { language: 'zh-CN' }, slashPollMs: 1, slashMaxTries: 3 }
  );
  const zhCompact = zhSpec.items.find((it) => it.id === 'cmdCompact');
  assert.ok(zhCompact, 'zh-CN composer menu must include cmdCompact');
  assert.equal(zhCompact.label, '压缩上下文');
  assert.equal(inferIcon(zhCompact.id, zhCompact.icon, ICONS), 'slash');
  assert.equal(await zhCompact.run(), true);
  assert.equal(zhPicked, 1, 'cmdCompact must select native /compact typeahead option');
  assert.equal(edZh.value, '[pill:compact] ');

  const edEn = makeEd();
  const enSpec = zones.buildMenuSpec(
    { zone: 'composer', kind: 'composer', editor: edEn, hasSelection: false, hasText: false, target: edEn },
    { doc: mkDoc('en'), cfg: { language: 'en' }, slashPollMs: 1, slashMaxTries: 2 }
  );
  const enCompact = enSpec.items.find((it) => it.id === 'cmdCompact');
  assert.ok(enCompact, 'en composer menu must include cmdCompact');
  assert.equal(enCompact.label, 'Compress context');
  assert.equal(/[\u3400-\u9FFF\uF900-\uFAFF]/.test(enCompact.label), false, 'en cmdCompact label must have 0 CJK');
  assert.equal(await enCompact.run(), true);
  assert.equal(edEn.value, '/compact');

  // Plain right-click in conversation area also exposes cmdCompact at top and selects native /compact pill
  const edConv = makeEd();
  let convPicked = 0;
  const convOptLabel = { textContent: 'compact', click() { convPicked += 1; edConv.value = '[pill:compact] '; } };
  const convOpt = {
    getAttribute: () => null,
    querySelector: (s) => (s.includes('menu-option-label') ? convOptLabel : null),
  };
  const convDoc = {
    documentElement: { lang: 'zh-CN', getAttribute: () => 'zh-CN' },
    body: {},
    querySelector: (sel) => (sel.includes('agent-input-box') ? edConv : null),
    querySelectorAll: (sel) => (sel.includes('typeahead-item') ? [convOpt] : []),
  };
  const convSpec = zones.buildMenuSpec(
    { zone: 'conversation', kind: 'message-bubble', selectedText: '', messageText: 'hi', turns: [{ role: 'assistant', text: 'hi' }], target: convDoc.body },
    { doc: convDoc, cfg: { language: 'zh-CN' }, slashPollMs: 1, slashMaxTries: 3 }
  );
  assert.equal(convSpec.items[0]?.id, 'cmdCompact');
  assert.equal(convSpec.items[0]?.label, '压缩上下文');
  assert.equal(await convSpec.items[0].run(), true);
  assert.equal(convPicked, 1);
  assert.equal(edConv.value, '[pill:compact] ');
});
