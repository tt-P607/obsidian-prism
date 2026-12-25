import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import {
  buildRendererRpcExpression,
  normalizeRendererTrajectory,
} from '../vendor/pulse-dashboard/sidecars/panel/renderer-rpc-adapter.mjs';
import { trajectoryMetrics } from '../vendor/pulse-dashboard/sidecars/panel/metrics.mjs';
import {
  formatModelName,
  modelContextCapacity,
  modelContextReference,
} from '../vendor/pulse-dashboard/sidecars/panel/context.mjs';
import {
  fallbackQuotaFromUserStatus,
  MetricsStore,
} from '../vendor/pulse-dashboard/sidecars/panel/store.mjs';

const require = createRequire(import.meta.url);
const fs = require('node:fs');
const path = require('node:path');
const usageCore = require('../usage-core.js');
const upstreamLib = require('../vendor/effort-slider/upstream-client.js');
const sliderCoexist = require('../vendor/effort-slider/slider-coexist.js');
const modelCatalog = require('../vendor/periodic-picker/model-catalog.js');
const hostBridge = require('../vendor/periodic-picker/host-bridge.js');
const periodic2dSync = require('../vendor/periodic-picker/periodic-2d-sync.js');

function createFakeDom() {
  const attrs = (el) => el._attrs;
  const makeEl = (tag) => {
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      nodeType: 1,
      _attrs: new Map(),
      _listeners: new Map(),
      children: [],
      childNodes: [],
      parentElement: null,
      parentNode: null,
      isConnected: true,
      style: {},
      textContent: '',
      className: '',
      classList: {
        _set: new Set(),
        add(...cs) { cs.forEach((c) => this._set.add(c)); },
        remove(...cs) { cs.forEach((c) => this._set.delete(c)); },
        contains(c) { return this._set.has(c); },
        toggle(c, force) { const on = force !== undefined ? Boolean(force) : !this._set.has(c); on ? this._set.add(c) : this._set.delete(c); return on; },
      },
      getAttribute(k) { return attrs(this).has(k) ? attrs(this).get(k) : null; },
      setAttribute(k, v) { attrs(this).set(k, String(v)); },
      hasAttribute(k) { return attrs(this).has(k); },
      removeAttribute(k) { attrs(this).delete(k); },
      appendChild(c) { c.parentElement = this; c.parentNode = this; this.children.push(c); this.childNodes.push(c); return c; },
      addEventListener(t, fn) { if (!this._listeners.has(t)) this._listeners.set(t, []); this._listeners.get(t).push(fn); },
      removeEventListener(t, fn) { const arr = this._listeners.get(t); if (arr) this._listeners.set(t, arr.filter((x) => x !== fn)); },
      matches(sel) {
        return sel.split(',').some((part) => {
          const s = part.trim();
          const attrM = s.match(/^([a-zA-Z0-9_-]*)\[([^\]=^]+)(\^?=)"([^"]*)"\]$/);
          if (attrM) {
            if (attrM[1] && this.tagName !== attrM[1].toUpperCase()) return false;
            const v = this.getAttribute(attrM[2]);
            return attrM[3] === '^=' ? Boolean(v && v.startsWith(attrM[4])) : v === attrM[4];
          }
          if (s.startsWith('.')) return this.classList.contains(s.slice(1));
          return this.tagName === s.toUpperCase();
        });
      },
      closest(sel) {
        let cur = this;
        while (cur && cur.nodeType === 1) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (ch.matches && ch.matches(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      getBoundingClientRect() { return { left: 0, top: 0, right: 100, bottom: 24, width: 100, height: 24 }; },
      contains(node) {
        if (node === this) return true;
        return this.children.some((c) => c === node || (c.contains && c.contains(node)));
      },
    };
    return el;
  };
  const docEl = makeEl('html');
  const head = makeEl('head');
  const body = makeEl('body');
  docEl.appendChild(head);
  docEl.appendChild(body);
  const listeners = new Map();
  const doc = {
    documentElement: docEl,
    head,
    body,
    createElement: makeEl,
    createTextNode(t) { return { nodeType: 3, nodeValue: String(t), textContent: String(t) }; },
    getElementById(id) { return docEl.querySelectorAll('*').find((x) => x.getAttribute('id') === id) || null; },
    querySelector(sel) { return docEl.querySelector(sel); },
    querySelectorAll(sel) { return docEl.querySelectorAll(sel); },
    addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
    removeEventListener(t, fn) { const arr = listeners.get(t); if (arr) listeners.set(t, arr.filter((x) => x !== fn)); },
  };
  const lsMap = new Map();
  const win = {
    document: doc,
    localStorage: {
      getItem(k) { return lsMap.has(k) ? lsMap.get(k) : null; },
      setItem(k, v) { lsMap.set(k, String(v)); },
      removeItem(k) { lsMap.delete(k); },
    },
    MutationObserver: class {
      observe() {}
      disconnect() {}
      takeRecords() { return []; }
    },
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle() { return { display: 'block', visibility: 'visible', opacity: '1' }; },
  };
  doc.defaultView = win;
  return { doc, win, lsMap };
}

test('[TH-003] cloud trajectorySlice fallback lights up Cache%, TTFT, tok/s, routeMismatch, context% & checkpoint compaction with 0 extra RPCs', async () => {
  const cid = '11111111-2222-3333-4444-555555555555';
  let getTrajCalls = 0;
  const createdAt = { seconds: 1766620000n, nanos: 100_000_000 };
  const viewableAt = { seconds: 1766620001n, nanos: 600_000_000 }; // TTFT = 1.5s
  const finishedAt = { seconds: 1766620005n, nanos: 600_000_000 }; // streaming = 4.0s
  const sliceState = {
    cascadeId: cid,
    cloud: true,
    status: 3,
    trajectorySlice: {
      startIndex: 100,
      totalStepsLength: 102,
      stepsInSlice: [
        {
          type: 'CORTEX_STEP_TYPE_USER_INPUT',
          status: 3,
          step: { case: 'userInput', value: { text: 'SECRET PROMPT MUST NOT LEAK' } },
          metadata: { createdAt },
        },
        {
          type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
          status: 3,
          step: { case: 'plannerResponse', value: { response: 'SECRET REPLY', toolCalls: [] } },
          metadata: {
            createdAt,
            viewableAt,
            finishedGeneratingAt: finishedAt,
            completedAt: finishedAt,
            requestedModel: 'Gemini 4 Neon (XHigh)',
            modelInfo: {
              apiProvider: 24,
              modelName: 'gemini-4-carbon-high',
              displayName: 'Gemini Carbon (High)',
              maxTokens: 1048576,
            },
            modelUsage: {
              apiProvider: 0,
              inputTokens: '20000',
              cacheReadTokens: '80000',
              cacheWriteTokens: '0',
              outputTokens: '400',
              thinkingOutputTokens: '100',
              responseId: 'resp-cloud-1',
            },
          },
        },
      ],
      generatorMetadatasInSlice: [],
    },
  };
  const agentMgr = {
    peek(id) {
      return id.toLowerCase() === cid ? { getState: () => sliceState } : null;
    },
    getAgentStates() { return new Map(); },
  };
  const ls = {
    async getUserStatus() { return { userStatus: {} }; },
    async getCascadeTrajectory() {
      getTrajCalls += 1;
      throw new Error('cloudproxy: GetConversation: unimplemented');
    },
  };
  const fiber = {
    memoizedProps: { value: ls },
    sibling: { memoizedProps: { value: agentMgr } },
  };
  const root = { '__reactContainer$cloud': { child: fiber } };
  const ctx = vm.createContext({
    document: { getElementById: () => root, querySelectorAll: () => [] },
    WeakRef: globalThis.WeakRef,
    WeakMap, Map, Set, Date, Object, Array, Number, String, Boolean, JSON, Promise, Math,
  });
  ctx.window = ctx;
  ctx.globalThis = ctx;

  const r1 = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: cid }), ctx);
  assert.equal(r1.ok, true, r1.error);
  assert.equal(r1.data.cloudSliceFallback, true);
  assert.equal(getTrajCalls, 1, 'First call tries LS once then falls back in-memory');
  const serialized = JSON.stringify(r1.data);
  assert.equal(serialized.includes('SECRET'), false, 'Privacy redaction must strip prompt/reply text');

  const norm1 = normalizeRendererTrajectory(r1.data, cid);
  const m1 = trajectoryMetrics(norm1);
  assert.equal(m1.steps, 102);
  assert.ok(Math.abs(m1.cache.hitRate - 0.8) < 1e-6, `Expected 80% cache hit rate, got ${m1.cache.hitRate}`);
  assert.ok(Math.abs(m1.ttftSeconds - 1.5) < 1e-3, `Expected 1.5s TTFT, got ${m1.ttftSeconds}`);
  assert.ok(Math.abs(m1.tps - 100) < 1e-2, `Expected 100 tok/s (400/4s), got ${m1.tps}`);
  assert.equal(m1.selectedModel, 'Gemini 4 Neon (XHigh)');
  assert.equal(m1.routedModel, 'gemini-4-carbon-high');
  assert.equal(m1.routeMismatch, true);
  assert.equal(m1.context?.maxTokens, 1048576);
  assert.equal(m1.context?.usedTokens, 100300, 'input(20k) + cacheRead(80k) + nonThinkingOutput(300)');
  assert.ok(Math.abs(m1.context.usedFraction - 100300 / 1048576) < 1e-6);

  // Second poll hits cached cloud fallback map -> 0 extra RPCs
  const r2 = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', {
    cascadeId: cid,
    lastStepCount: r1.data.numTotalSteps,
    lastStepSig: r1.data.lastStepSig,
  }), ctx);
  assert.equal(r2.ok, true);
  assert.equal(r2.data.unchanged, true);
  assert.equal(getTrajCalls, 1, 'Second poll must NOT make extra getCascadeTrajectory RPC');

  // Append a numeric type=23 compaction step -> post-compaction estimate kicks in
  sliceState.trajectorySlice.totalStepsLength = 103;
  sliceState.trajectorySlice.stepsInSlice.push({
    type: 23,
    status: 3,
    checkpoint: { checkpointIndex: 2, sessionSummary: 'summary text here' },
    metadata: { createdAt: { seconds: 1766620010n, nanos: 0 }, completedAt: { seconds: 1766620011n, nanos: 0 } },
  });
  const r3 = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', {
    cascadeId: cid,
    lastStepCount: 102,
    lastStepSig: r1.data.lastStepSig,
  }), ctx);
  assert.equal(r3.ok, true);
  assert.equal(r3.data.unchanged, undefined);
  assert.equal(getTrajCalls, 1, 'Third poll still makes 0 extra RPCs');
  const norm3 = normalizeRendererTrajectory(r3.data, cid);
  assert.equal(norm3.trajectory.steps[2].type, 'CORTEX_STEP_TYPE_CHECKPOINT');
  const m3 = trajectoryMetrics(norm3);
  assert.equal(m3.context?.compacted, true);
  assert.equal(m3.context?.estimatedAfterCompaction, true);
});

test('#532 weekly quota <6h from reset stays weekly via known anchors & period fields and never overwrites real 5h', async (t) => {
  const now = Date.parse('2026-12-25T00:00:00.000Z');
  const atH = (h) => new Date(now + h * 3600 * 1000).toISOString();

  // Direct unit check with explicit period/windowDuration & anchor match
  const direct = fallbackQuotaFromUserStatus({
    userStatus: {
      cascadeModelConfigData: {
        clientModelConfigs: [
          { label: 'Gemini 4 Neon', quotaInfo: { remainingFraction: 0.12, resetTime: atH(2) } }, // weekly <6h!
          { label: 'Gemini 4 Carbon', quotaInfo: { remainingFraction: 0.85, resetTime: atH(4) } }, // real 5h!
          { label: 'Claude Sonnet 4.6', quotaInfo: { remainingFraction: 0.30, resetTime: atH(1.5), windowDuration: '604800s' } },
        ],
      },
    },
  }, now, { gemini: { '5h': [Date.parse(atH(4))], weekly: [Date.parse(atH(2))] } });
  const gem = direct.find((g) => g.id === 'gemini');
  const cl = direct.find((g) => g.id === 'claude');
  assert.equal(gem.windows.weekly.remaining, 0.12);
  assert.equal(gem.windows.weekly.resetAt, atH(2));
  assert.equal(gem.windows['5h'].remaining, 0.85);
  assert.equal(gem.windows['5h'].resetAt, atH(4));
  assert.equal(cl.windows.weekly.remaining, 0.30);

  // MetricsStore end-to-end: first poll has cached quotaSummary, second poll is userStatus-only
  let withSummary = true;
  const origNow = Date.now;
  Date.now = () => now;
  t.after(() => { Date.now = origNow; });
  const store = new MetricsStore({
    async discover() { return { pid: 1, mode: 'renderer-proxy' }; },
    async call() {
      return {
        userStatus: {
          email: 'q532@example.com',
          cascadeModelConfigData: {
            clientModelConfigs: [
              { label: 'Gemini 4 Neon', quotaInfo: { remainingFraction: 0.10, resetTime: atH(2) } },
              { label: 'Gemini 4 Carbon', quotaInfo: { remainingFraction: 0.82, resetTime: atH(4) } },
            ],
          },
        },
        ...(withSummary ? {
          quotaSummaryAt: now - 60000,
          quotaSummary: {
            groups: [{
              displayName: 'Gemini',
              buckets: [
                { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.15, resetTime: atH(2) },
                { bucketId: 'gemini-5h', window: '5h', remainingFraction: 0.88, resetTime: atH(4) },
              ],
            }],
          },
        } : {}),
      };
    },
  }, { background: null, transcripts: null });
  t.after(() => store.dispose());

  await store.refreshQuota(true);
  assert.equal(store.quota[0].windows.weekly.remaining, 0.10);
  assert.equal(store.quota[0].windows['5h'].remaining, 0.82);

  withSummary = false;
  await store.refreshQuota(true);
  assert.equal(store.quota[0].windows.weekly.remaining, 0.10, 'this.quota weekly anchor keeps <6h item in weekly');
  assert.equal(store.quota[0].windows['5h'].remaining, 0.82, 'real 5h window must not be overwritten');
});

test('2.43.1 bare model enum alias model_placeholder_m381 & MODEL_GEMINI_4_NEON_* fallback', () => {
  assert.equal(formatModelName('model_placeholder_m381'), 'Gemini Flash Next');
  assert.equal(formatModelName('MODEL_PLACEHOLDER_M381'), 'Gemini Flash Next');
  assert.equal(modelContextCapacity('model_placeholder_m381'), 1048576);
  assert.equal(modelContextReference('MODEL_PLACEHOLDER_M381')?.tokens, 1048576);
  assert.equal(formatModelName('MODEL_GEMINI_4_NEON_XHIGH'), 'Gemini Neon (XHigh)');

  const ts = Math.floor(new Date('2026-12-24T10:00:00Z').getTime() / 1000);
  const rec = usageCore.analyzeTrajectoryForUsage({
    trajectory: {
      steps: [{ metadata: { createdAt: { seconds: String(ts) } } }],
      generatorMetadata: [{ stepIndices: [0], chatModel: { model: 'model_placeholder_m381', usage: { inputTokens: '500', outputTokens: '50' } } }],
    },
  }, { stepCount: 1 }, 'u-m381');
  const roll = usageCore.aggregateUsageRollup([rec], { range: 'all', now: new Date('2026-12-25T00:00:00Z') });
  assert.ok(roll.models.some((m) => m.id === 'Gemini Flash Next'), `Expected Gemini Flash Next in rollup, got ${JSON.stringify(roll.models.map((m) => m.id))}`);
});

test('#523 effortMemoryMap cross-port restore & cold-start overwrite guard across upstream-client and host-bridge', () => {
  // 1) upstream-client memOnly cold-start: empty localStorage + effortMemoryMap xhigh + host default High
  const e1 = createFakeDom();
  const savedPatches = [];
  const cfgObj = { effortMemoryMap: { 'Gemini 4 Neon': 'xhigh', 'orch:Gemini 4 Carbon': 'low' } };
  e1.win.__agPrism = {
    getState: () => ({ cfg: cfgObj }),
    saveSettingsBatch(patch) { savedPatches.push(patch); if (patch?.effortMemoryMap) cfgObj.effortMemoryMap = patch.effortMemoryMap; },
  };
  const neonHigh = { label: 'Gemini 4 Neon (High)', value: 1532 };
  const neonMed = { label: 'Gemini 4 Neon (Medium)', value: 1531 };
  const neonXHigh = { label: 'Gemini 4 Neon (Extra High)', value: 1535 };
  const fiberProps = {
    selectedModel: neonHigh,
    modelOptions: [neonMed, neonHigh, neonXHigh],
    effortIndex: new Map([['gemini-4-neon', new Map([['medium', neonMed], ['high', neonHigh], ['xhigh', neonXHigh]])]]),
  };
  const trig = e1.doc.createElement('button');
  trig.setAttribute('data-testid', 'model-selector-trigger');
  trig.__reactFiber$test = { memoizedProps: { value: fiberProps }, return: null };
  e1.doc.body.appendChild(trig);

  const guard = upstreamLib.installEffortMemoryGuard({ document: e1.doc, window: e1.win, MutationObserver: e1.win.MutationObserver });
  assert.equal(guard.getMemory().models['Gemini 4 Neon'], 'xhigh', 'Cold-start default High must NOT overwrite memorized xhigh');
  assert.equal(guard.getMemory().orch['Gemini 4 Carbon'], 'low');
  assert.equal(savedPatches.length, 0, 'Cold-start scan must emit 0 saveSettingsBatch calls');

  // Genuine host change high -> medium MUST persist to both localStorage and effortMemoryMap
  fiberProps.selectedModel = neonMed;
  guard.rescan();
  assert.equal(guard.getMemory().models['Gemini 4 Neon'], 'medium');
  assert.equal(savedPatches.length, 1);
  assert.deepEqual(savedPatches[0].effortMemoryMap, { 'Gemini 4 Neon': 'medium', 'orch:Gemini 4 Carbon': 'low' });
  assert.equal(JSON.parse(e1.lsMap.get('ag.prism.effortMemory.v1')).models['Gemini 4 Neon'], 'medium');
  guard.stop();

  // 2) host-bridge cross-port read & write (sanitizes forbidden keys, filters off/minimal from config map, caps at 32)
  const e2 = createFakeDom();
  const hbSaves = [];
  const hbCfg = { effortMemoryMap: { 'Gemini 4 Neon': 'xhigh', 'orch:Gemini 4 Argon': 'medium', __proto__: 'low' } };
  e2.win.__agPrism = {
    getState: () => ({ cfg: hbCfg }),
    saveSettingsBatch(patch) { hbSaves.push(patch); },
  };
  const loaded = hostBridge.readSharedEffortMemory(e2.win, e2.doc);
  assert.equal(loaded.models['Gemini 4 Neon'], 'xhigh');
  assert.equal(loaded.orch['Gemini 4 Argon'], 'medium');
  assert.equal(Object.hasOwn(loaded.models, '__proto__'), false);

  assert.equal(hostBridge.writeSharedEffortMemory(e2.win, e2.doc, 'Gemini 4 Carbon (High)', 'max', false), true);
  assert.equal(hbSaves.length, 1);
  assert.equal(hbSaves[0].effortMemoryMap['Gemini 4 Carbon'], 'max');
  assert.equal(hbSaves[0].effortMemoryMap['Gemini 4 Neon'], 'xhigh');
  assert.equal(hbSaves[0].effortMemoryMap['orch:Gemini 4 Argon'], 'medium');

  // Writing 'off' keeps in localStorage but excludes from schema.cjs effortMemoryMap
  assert.equal(hostBridge.writeSharedEffortMemory(e2.win, e2.doc, 'Gemini 4 Hydrogen', 'off', false), true);
  assert.equal(JSON.parse(e2.lsMap.get('ag.prism.effortMemory.v1')).models['Gemini 4 Hydrogen'], 'off');
  assert.equal(hbSaves.length, 1, 'Excluding off from effortMemoryMap leaves flat map unchanged -> 0 redundant IPC');
});

test('native host i18n: bare ZH/EN model labels, chrome prefixes, orchestrator badges & thought-client tool-step guard', () => {
  // 1) slider-coexist parseLocalizedModelLabel
  const scZh = sliderCoexist.parseLocalizedModelLabel('选择模型，当前：Gemini Carbon 高. 适用于 /btw...');
  assert.equal(scZh.rawBase, 'Gemini Carbon');
  assert.equal(scZh.effort, 'high');
  assert.equal(scZh.canonicalLabel, 'Gemini Carbon (High)');

  const scTw = sliderCoexist.parseLocalizedModelLabel('選擇模型，目前：Gemini 4 Neon 超高。適用於 /btw');
  assert.equal(scTw.rawBase, 'Gemini 4 Neon');
  assert.equal(scTw.effort, 'xhigh');

  const scMin = sliderCoexist.parseLocalizedModelLabel('Gemini 3.8 Flash 极简');
  assert.equal(scMin.rawBase, 'Gemini 3.8 Flash');
  assert.equal(scMin.effort, 'minimal');

  const scEn = sliderCoexist.parseLocalizedModelLabel('Select model, current: Gemini 4 Neon Extra High. Applies to /btw');
  assert.equal(scEn.rawBase, 'Gemini 4 Neon');
  assert.equal(scEn.effort, 'xhigh');

  const scBare = sliderCoexist.parseLocalizedModelLabel('Gemini 4 Neon');
  assert.equal(scBare.base, 'Gemini 4 Neon');
  assert.equal(scBare.effort, '');

  const scThink = sliderCoexist.parseLocalizedModelLabel('Claude Sonnet 4.6 (Thinking)');
  assert.equal(scThink.effort, 'thinking');
  assert.equal(scThink.isThinking, true);

  // 2) upstream-client trigger fallback + resolveModelEffortProfile on bare ZH label
  const { doc, win } = createFakeDom();
  const carbLow = { label: 'Gemini Carbon (Low)', value: 1421 };
  const carbHigh = { label: 'Gemini Carbon (High)', value: 1427 };
  const carbXHigh = { label: 'Gemini Carbon (Extra High)', value: 1429 };
  const fp = {
    selectedModel: { label: 'Gemini Carbon 高' },
    effortIndex: new Map([['gemini-carbon', new Map([['low', carbLow], ['high', carbHigh], ['xhigh', carbXHigh]])]]),
  };
  const zhBtn = doc.createElement('button');
  zhBtn.setAttribute('aria-label', '选择模型，当前：Gemini Carbon 高. 适用于 /btw...');
  zhBtn.__reactFiber$zh = { memoizedProps: { value: fp }, return: null };
  doc.body.appendChild(zhBtn);
  const found = upstreamLib.findAntigravityTrigger(doc);
  assert.equal(found, zhBtn, 'findAntigravityTrigger must match official ZH button[aria-label^="选择模型"]');
  const prof = upstreamLib.resolveModelEffortProfile(fp, '选择模型，当前：Gemini Carbon 高. 适用于 /btw...');
  assert.equal(prof.baseName, 'Gemini Carbon');
  assert.equal(prof.currentEffort, 'high');
  assert.equal(prof.locked, false);
  const lockedThink = upstreamLib.resolveModelEffortProfile(fp, 'Claude Sonnet 4.6 (Thinking)');
  assert.equal(lockedThink.locked, true, '(Thinking) must remain locked');

  // 3) model-catalog, host-bridge & periodic-2d-sync inferOrchBadge
  const mc = modelCatalog.stripEffortSuffixFromLabel('选择模型，当前：Gemini Carbon 高. 适用于 /btw...');
  assert.equal(mc.baseName, 'Gemini Carbon');
  assert.equal(mc.effort, 'high');
  assert.equal(modelCatalog.normalizeZhEffortWord('極簡'), 'minimal');
  assert.equal(modelCatalog.normalizeZhEffortWord('极限'), 'max');
  assert.equal(modelCatalog.normalizeZhEffortWord('特高'), 'xhigh');
  assert.equal(hostBridge.writeSharedEffortMemory(win, doc, '选择模型，当前：Gemini Carbon 极高. 适用于 /btw...', 'xhigh', false), true);
  assert.equal(hostBridge.readSharedEffortMemory(win, doc).models['Gemini Carbon'], 'xhigh');

  const slotByZ = new Map(modelCatalog.ELEMENTS_90.map((s) => [s.z, s]));
  assert.equal(periodic2dSync.inferOrchBadge({}, '编排 Gemini Carbon 高', modelCatalog, hostBridge, slotByZ, null), '0\u00b76C');
  assert.equal(periodic2dSync.inferOrchBadge({}, 'Orchestrator （Neon）', modelCatalog, hostBridge, slotByZ, null), '0\u00b710Ne');

  // 4) thought-client skips native non-en & CJK-prefixed tool summaries, recognizes ZH streaming/hours/breadcrumb
  const tcSrc = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../vendor/thought-translator/thought-client.js'), 'utf8');
  assert.match(tcSrc, /function isNativeNonEnI18n\(/);
  assert.match(tcSrc, /if \(isNativeNonEnI18n\(\)\) return false;/);
  assert.match(tcSrc, /return isShortProseTranslatable\(norm, targetLang, \/\^\[\\u4e00-\\u9fff\]\/\.test\(norm\)\);/);
  assert.match(tcSrc, /if \(!trimmed \|\| isNativeNonEnI18n\(\)\) return;/);
  assert.match(tcSrc, /思考过程\|思考過程\|思考了/);
  assert.match(tcSrc, /h\|hr\|小时\|小時/);
  assert.match(tcSrc, /breadcrumb\|面包屑\|麵包屑/);
});
