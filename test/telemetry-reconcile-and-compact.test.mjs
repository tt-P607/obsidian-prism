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
import { quotaMetrics } from '../vendor/pulse-dashboard/sidecars/panel/metrics.mjs';
import { fallbackQuotaFromUserStatus, pickQuotaWindow } from '../vendor/pulse-dashboard/sidecars/panel/quota-fallback.mjs';
import { MetricsStore } from '../vendor/pulse-dashboard/sidecars/panel/store.mjs';
import { buildRendererRpcExpression } from '../vendor/pulse-dashboard/sidecars/panel/renderer-rpc-adapter.mjs';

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

test('mergeEffort collapses thinking tiers while keeping internal breakdown, workspace/conversation model details, multi-model filter, and Codex heatmap', () => {
  const views = require(path.join(ROOT, 'src', 'runtime', 'home-studio-views.js'));
  const now = new Date('2026-12-29T12:00:00Z');
  const d0 = usageCore.homeDayKey(now);
  const d1 = usageCore.homeDayKey(new Date('2026-12-28T12:00:00Z'));

  const recs = [
    {
      cascadeId: 'conv-alpha',
      workspace: 'proj-a',
      subagent: false,
      calls: 4,
      days: {
        [d0]: {
          calls: 2, input: 1000, cacheRead: 9000, cacheWrite: 0, output: 1000, total: 11000,
          models: {
            'Gemini Hydrogen (High)': { calls: 1, input: 500, cacheRead: 4500, cacheWrite: 0, output: 500, total: 5500 },
            'Gemini Hydrogen (XHigh)': { calls: 1, input: 500, cacheRead: 4500, cacheWrite: 0, output: 500, total: 5500 },
          },
        },
        [d1]: {
          calls: 2, input: 800, cacheRead: 7200, cacheWrite: 0, output: 400, total: 8400,
          models: {
            'Gemini Neon (High)': { calls: 1, input: 600, cacheRead: 5400, cacheWrite: 0, output: 300, total: 6300 },
            'Claude Opus 4.6 (Thinking)': { calls: 1, input: 200, cacheRead: 1800, cacheWrite: 0, output: 100, total: 2100 },
          },
        },
      },
    },
    {
      cascadeId: 'conv-beta',
      workspace: 'proj-b',
      subagent: false,
      calls: 1,
      days: {
        [d0]: {
          calls: 1, input: 300, cacheRead: 2700, cacheWrite: 0, output: 200, total: 3200,
          models: {
            'Gemini Carbon (Medium)': { calls: 1, input: 300, cacheRead: 2700, cacheWrite: 0, output: 200, total: 3200 },
          },
        },
      },
    },
  ];

  // Without mergeEffort, effort tiers stay distinct for backwards compatibility
  const rawAgg = usageCore.aggregateUsageRollup(recs, 'all', 0, 'zh-CN', now, { metricMode: 'all' });
  assert.equal(rawAgg.models.length, 5);

  // With mergeEffort, effort tiers merge into base models while preserving efforts[], workspace models, conversation models, and streakDays
  const merged = usageCore.aggregateUsageRollup(recs, 'all', 0, 'zh-CN', now, { metricMode: 'all', mergeEffort: true });
  assert.equal(merged.models.length, 4);
  const hydro = merged.models.find((m) => m.id === 'Gemini Hydrogen');
  assert.ok(hydro, 'Gemini Hydrogen (High) + (XHigh) must merge into Gemini Hydrogen');
  assert.equal(hydro.tokens, 11000);
  assert.equal(hydro.efforts.length, 2);
  assert.deepEqual(hydro.efforts.map((e) => e.tier).sort(), ['High', 'XHigh']);
  assert.ok(merged.streakDays >= 2, 'consecutive active days must compute streakDays');
  assert.equal(merged.grid.cells.find((c) => c.date === d0)?.calls, 3);
  assert.equal(merged.workspaces.length, 2);
  assert.equal(merged.workspaces[0].id, 'proj-a');
  assert.equal(merged.workspaces[0].models[0].id, 'Gemini Hydrogen');
  assert.equal(merged.conversations.length, 2);
  assert.equal(merged.conversations[0].id, 'conv-alpha');
  assert.equal(merged.conversations[0].models.length, 3);

  // Verify zero CJK in English HS_UI_EXT & Codex heatmap / multi-model filter rendering
  const enRl = views.getHsExt('en');
  for (const s of enRl) assert.equal(/[\u3400-\u9FFF\uF900-\uFAFF]/.test(s), false, `en label leaked CJK: ${s}`);
  const mkEl = (tag) => {
    const attrs = new Map();
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      children,
      _t: '',
      style: { setProperty() {} },
      set className(v) { attrs.set('class', String(v || '')); },
      get className() { return attrs.get('class') || ''; },
      set textContent(v) { children.length = 0; this._t = String(v ?? ''); },
      get textContent() { return children.length ? children.map((c) => c.textContent).join('') : this._t; },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      appendChild(c) { if (c) children.push(c); return c; },
      addEventListener() {},
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            if (sel.startsWith('.') && c.className.split(/\s+/).includes(sel.slice(1))) out.push(c);
            else if (sel.startsWith('[') && sel.endsWith(']')) {
              const [k, v] = sel.slice(1, -1).split('=');
              if (v ? c.getAttribute(k) === v.replace(/^"|"$/g, '') : c.getAttribute(k) != null) out.push(c);
            }
            walk(c);
          }
        };
        walk(el);
        return out;
      },
    };
    return el;
  };
  const fakeDoc = { createElement: mkEl, documentElement: mkEl('html'), body: mkEl('body') };
  const selected = new Set(['Gemini Hydrogen', 'Gemini Neon']);
  const projTree = views.renderProjectsView({
    doc: fakeDoc,
    wsList: merged.workspaces,
    conversations: merged.conversations,
    sessionTitles: new Map([['conv-alpha', 'Alpha Task'], ['conv-beta', 'Beta Task']]),
    activeWorkspace: 'all',
    detectedCurrentWorkspace: 'proj-a',
    projectsSubTab: 'conversations',
    projectsExpanded: false,
    convsExpanded: false,
    selectedModels: selected,
    ui: {},
    rl: views.getHsExt('zh-CN'),
    fmtTok: (n) => usageCore.formatCompactTokens(n, 'zh-CN'),
    fmtCnt: usageCore.formatHomeCount,
    fmtD: usageCore.homeShortDate,
    fmt: usageCore.homeShortDateFormat('zh-CN'),
    resolveHomeModelColours: () => ({}),
    onSelectWorkspace: () => {},
    onResetWorkspace: () => {},
    onSubTabChange: () => {},
    onToggleProjectsExpand: () => {},
    onToggleConvsExpand: () => {},
    onToggleModel: () => {},
    onClearModels: () => {},
  });
  const summary = projTree.querySelectorAll('[data-ag-msel-summary="1"]');
  assert.equal(summary.length, 1, 'multi-model selection must render comparison summary card');
  assert.match(summary[0].textContent, /已选 2 个模型/);
  assert.match(summary[0].textContent, /1\.7万/);
  const rows = projTree.querySelectorAll('.ag-cs-conv-row');
  assert.equal(rows.length, 1, 'multi-model filter must keep only conversations using selected models');
  assert.equal(rows[0].getAttribute('data-conv-id'), 'conv-alpha');
  assert.match(rows[0].textContent, /Alpha Task/);
  assert.match(rows[0].textContent, /Hydrogen/);
  assert.match(rows[0].textContent, /Neon/);
  assert.match(rows[0].textContent, /其余/);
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

test('quotaMetrics and fallbackQuotaFromUserStatus clamp slight >1.0 remainingFraction overshoot to 1 while rejecting percentages', () => {
  const now = Date.parse('2027-01-02T01:28:00.000Z');
  const reset5h = '2027-01-02T02:00:32.000Z';
  const resetWk = '2027-01-02T21:51:25.000Z';

  const qm = quotaMetrics({
    groups: [
      {
        displayName: 'Gemini',
        buckets: [
          { bucketId: 'gemini-5h', window: '5h', remainingFraction: 1.0016121, resetTime: reset5h },
          { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.9996035, resetTime: resetWk },
        ],
      },
      {
        displayName: 'BadPercent',
        buckets: [
          { bucketId: 'bad-5h', window: '5h', remainingFraction: 85, resetTime: reset5h },
        ],
      },
    ],
  }, now);
  assert.equal(qm[0].windows['5h'].remaining, 1, '1.0016121 overshoot must clamp to 1 instead of dropping to null');
  assert.equal(qm[0].windows.weekly.remaining, 0.9996035);
  assert.equal(qm[1].windows['5h'].remaining, null, 'out-of-range percentage 85 must still be rejected');

  const fb = fallbackQuotaFromUserStatus({
    userStatus: {
      cascadeModelConfigData: {
        clientModelConfigs: [
          { label: 'Gemini Neon (High)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M532' }, quotaInfo: { remainingFraction: 1.0016121, resetTime: reset5h } },
          { label: 'Bad Model', modelOrAlias: { model: 'MODEL_BAD' }, quotaInfo: { remainingFraction: 100, resetTime: reset5h } },
        ],
      },
    },
  }, now);
  const gem = fb.find((g) => g.id === 'gemini');
  assert.ok(gem, 'fallbackQuotaFromUserStatus must keep Gemini group when remainingFraction slightly exceeds 1.0');
  assert.equal(gem.windows['5h'].remaining, 1);
  assert.equal(fb.find((g) => g.id === 'model-bad'), undefined, 'fallback must still reject percentage 100');
});

test('proactive quota reset adopts new resetAt in pickQuotaWindow, retries expired resetDue in store, and refreshes cloud summary after 30s', async (t) => {
  // 1) pickQuotaWindow adopts active new reset cycle (0.966 @ new reset) over stale cached summary (0.72 @ old reset) while keeping 1.0 idle guard
  const stale = { available: true, remaining: 0.72, resetAt: '2027-01-02T02:00:32.000Z', expired: false };
  const activeNew = { available: true, remaining: 0.966, resetAt: '2027-01-02T07:00:32.000Z', expired: false };
  const idleFull = { available: true, remaining: 1, resetAt: '2027-01-02T07:00:32.000Z', expired: false };
  assert.equal(pickQuotaWindow(stale, activeNew, true).resetAt, activeNew.resetAt, 'active new cycle must replace stale resetAt');
  assert.equal(pickQuotaWindow(stale, idleFull, true).resetAt, stale.resetAt, 'untouched 100% idle rolling fallback still yields to active summary');

  // 2) MetricsStore.refreshQuota continues retrying every 60s when window stays expired even after quotaAt >= resetMs
  const realNow = Date.now;
  let clock = Date.parse('2027-01-02T02:00:35.000Z');
  Date.now = () => clock;
  t.after(() => { Date.now = realNow; });
  let step = 0;
  const store = new MetricsStore({
    async discover() { return { pid: 1, mode: 'renderer-proxy' }; },
    async call(method) {
      if (method !== 'GetUserStatus') return {};
      step += 1;
      if (step <= 2) {
        return {
          userStatus: { email: 'reset@example.test', cascadeModelConfigData: { clientModelConfigs: [
            { label: 'Gemini Neon', quotaInfo: { remainingFraction: 0.72, resetTime: '2027-01-02T02:00:32.000Z' } },
          ] } },
        };
      }
      return {
        userStatus: { email: 'reset@example.test', cascadeModelConfigData: { clientModelConfigs: [
          { label: 'Gemini Neon', quotaInfo: { remainingFraction: 0.97, resetTime: '2027-01-02T07:00:32.000Z' } },
        ] } },
      };
    },
  }, { background: null, transcripts: null });
  t.after(() => store.dispose());
  await store.refreshQuota(false);
  assert.equal(store.quota[0].windows['5h'].expired, true);
  clock += 61_000;
  await store.refreshQuota(false);
  assert.equal(step, 2, 'must retry expired window after 60s even though quotaAt > resetMs');
  clock += 61_000;
  await store.refreshQuota(false);
  assert.equal(step, 3);
  assert.equal(store.quota[0].windows['5h'].resetAt, '2027-01-02T07:00:32.000Z');
  assert.equal(store.quota[0].windows['5h'].expired, false);

  // 3) renderer-rpc-adapter triggers cloud retrieveUserQuotaSummary after 30s (not 300s) when Google proactively resets remainingFraction up
  let cloudCalls = 0;
  let lsFrac = 0.72;
  let lsReset = '2027-01-02T02:00:32.000Z';
  let cloudReset = '2027-01-02T02:00:32.000Z';
  let cloudFrac = 0.72;
  const fakeFiber = {
    memoizedProps: {
      value: {
        getCascadeTrajectory: async () => ({}),
        getUserStatus: async () => ({
          userStatus: {
            email: 'proactive@example.test',
            cascadeModelConfigData: { clientModelConfigs: [{ label: 'Gemini Neon', modelId: 'gemini-neon', quotaInfo: { remainingFraction: lsFrac, resetTime: lsReset } }] },
          },
        }),
        core: {
          cloudCodeService: {
            retrieveUserQuotaSummary: async () => {
              cloudCalls += 1;
              return {
                groups: [{
                  displayName: 'Gemini',
                  buckets: [
                    { bucketId: 'gemini-5h', window: '5h', remainingFraction: cloudFrac, resetTime: cloudReset },
                    { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.9, resetTime: '2027-01-08T00:00:00.000Z' },
                  ],
                }],
              };
            },
          },
        },
      },
    },
    return: null,
  };
  const fakeNode = { __reactFiber$test: fakeFiber, __reactContainer$test: fakeFiber };
  const fakeDoc = {
    visibilityState: 'visible',
    body: fakeNode,
    getElementById: () => fakeNode,
    querySelectorAll: () => [fakeNode],
  };
  let simNow = Date.parse('2027-01-02T01:30:00.000Z');
  const sb = {
    Date: class extends Date { static now() { return simNow; } },
    document: fakeDoc,
    location: { href: 'vscode-file://vscode-app/index.html' },
    Map, Set, WeakRef, Object, Array, Number, String, Boolean, Math, JSON, Promise, RegExp, BigInt,
  };
  sb.globalThis = sb;
  sb.window = sb;
  const runGetStatus = () => vm.runInNewContext(buildRendererRpcExpression('GetUserStatus', {}), sb);
  const r1 = await runGetStatus();
  assert.equal(r1.ok, true);
  assert.equal(cloudCalls, 1);

  // 35s later: Google proactively resets 5h quota early (0.72 -> 1.0, reset jumps +5h) -> refreshes cloud summary without waiting 300s!
  simNow += 35_000;
  lsFrac = 1.0;
  lsReset = '2027-01-02T06:30:35.000Z';
  cloudFrac = 1.0;
  cloudReset = '2027-01-02T06:30:35.000Z';
  const r2 = await runGetStatus();
  assert.equal(r2.ok, true);
  assert.equal(cloudCalls, 2, 'proactive reset shift must refresh cloud quota summary after 30s instead of waiting 300s');
  assert.equal(r2.data.quotaSummary.groups[0].buckets[0].resetTime, '2027-01-02T06:30:35.000Z');
});
