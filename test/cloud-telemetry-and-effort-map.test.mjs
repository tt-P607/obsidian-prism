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

  // 4) thought-client gates static tool verbs & same-script/native-prefixed chrome under native non-en i18n, while allowing dynamic English summaries & step-plan items (#603), and recognizes ZH streaming/hours/breadcrumb
  const tcSrc = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../vendor/thought-translator/thought-client.js'), 'utf8');
  assert.match(tcSrc, /function isNativeNonEnI18n\(/);
  assert.match(tcSrc, /if \(isNativeNonEnI18n\(\) && \(isZh \|\| !\/\^\(\?:zh\|ja\|ko\|ru\)\/\.test\(tl\)\)\) return false;/);
  assert.match(tcSrc, /return isShortProseTranslatable\(norm, tl, isZh\);/);
  assert.match(tcSrc, /const staticTr = \(isNativeNonEnI18n\(\) \|\| \/\^\[\\u4e00-\\u9fff\]\/\.test\(trimmed\)\) \? null :/);
  assert.match(tcSrc, /\[data-testid="step-plan-item"\]/);
  assert.match(tcSrc, /思考过程\|思考過程\|思考了/);
  assert.match(tcSrc, /h\|hr\|小时\|小時/);
  assert.match(tcSrc, /breadcrumb\|面包屑\|麵包屑/);
});

test('Issue #587: Remote Control trajectorySlice fallback handles non-unimplemented LS errors, peer-keyed getAgentStates, empty LS shells, and transient local recovery', async () => {
  const remoteCid = '22222222-3333-4444-5555-666666666666';
  const localNewCid = '33333333-4444-5555-6666-777777777777';
  const emptyShellCid = '44444444-5555-6666-7777-888888888888';
  const createdAt = { seconds: 1766630000n, nanos: 0 };
  const viewableAt = { seconds: 1766630001n, nanos: 200_000_000 }; // TTFT = 1.2s
  const finishedAt = { seconds: 1766630003n, nanos: 200_000_000 }; // streaming = 2.0s

  let fakeNow = Date.parse('2026-12-29T10:00:00.000Z');
  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [fakeNow])); }
    static now() { return fakeNow; }
  }

  let remoteTrajCalls = 0;
  let localNewTrajCalls = 0;
  let localReady = false;

  const remoteState = {
    cascadeId: remoteCid,
    isRemote: true,
    remoteHostName: 'Mac mini',
    status: 3,
    trajectorySlice: {
      startIndex: 0,
      totalStepsLength: 2,
      stepsInSlice: [
        {
          type: 'CORTEX_STEP_TYPE_USER_INPUT',
          status: 3,
          step: { case: 'userInput', value: { text: 'REMOTE SECRET PROMPT' } },
          metadata: { createdAt },
        },
        {
          type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
          status: 3,
          step: { case: 'plannerResponse', value: { response: 'REMOTE SECRET REPLY', toolCalls: [] } },
          metadata: {
            createdAt,
            viewableAt,
            finishedGeneratingAt: finishedAt,
            completedAt: finishedAt,
            modelInfo: { apiProvider: 24, modelName: 'gemini-4-neon-high', displayName: 'Gemini Neon (High)', maxTokens: 1048576 },
            modelUsage: {
              apiProvider: 24,
              inputTokens: '10000',
              cacheReadTokens: '90000',
              cacheWriteTokens: '0',
              outputTokens: '500',
              thinkingOutputTokens: '100',
            },
          },
        },
      ],
      generatorMetadatasInSlice: [],
    },
  };
  const localNewState = {
    cascadeId: localNewCid,
    status: 2,
    trajectorySlice: {
      totalStepsLength: 1,
      stepsInSlice: [
        {
          type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
          status: 2,
          metadata: {
            createdAt,
            viewableAt,
            finishedGeneratingAt: finishedAt,
            modelInfo: { apiProvider: 24, modelName: 'gemini-4-neon-high', displayName: 'Gemini Neon (High)', maxTokens: 1048576 },
            modelUsage: { inputTokens: '5000', cacheReadTokens: '0', outputTokens: '100' },
          },
        },
      ],
    },
  };
  const emptyShellState = {
    cascadeId: emptyShellCid,
    isRemote: true,
    status: 1,
    contextWindowUsage: { estimatedTokensUsed: 256000, maxContextTokens: 1048576, estimatedAfterCompaction: false },
  };

  // Remote peer conversation is keyed under a peer prefix in getAgentStates() rather than raw cid in peek()
  const agentMgr = {
    peek(id) {
      const low = String(id || '').toLowerCase();
      if (low === localNewCid) return { getState: () => localNewState };
      if (low === emptyShellCid) return { getState: () => emptyShellState };
      return null;
    },
    getAgentStates() {
      return new Map([['peer:mac-mini:' + remoteCid, { getState: () => remoteState }]]);
    },
  };
  const ls = {
    async getUserStatus() { return { userStatus: {} }; },
    async getCascadeTrajectory({ cascadeId }) {
      const low = String(cascadeId || '').toLowerCase();
      if (low === remoteCid) {
        remoteTrajCalls += 1;
        throw new Error('conversation not found in local language server');
      }
      if (low === localNewCid) {
        localNewTrajCalls += 1;
        if (!localReady) throw new Error('trajectory not yet persisted');
        return {
          status: 3,
          numTotalSteps: 2,
          numTotalGeneratorMetadata: 1,
          trajectory: {
            cascadeId: localNewCid,
            steps: [{ metadata: { createdAt } }, { metadata: { completedAt: finishedAt } }],
            generatorMetadata: [{ stepIndices: [1], chatModel: { usage: { inputTokens: '5000', outputTokens: '200' } } }],
          },
        };
      }
      if (low === emptyShellCid) {
        return { status: 1, numTotalSteps: 0, trajectory: { cascadeId: emptyShellCid, steps: [], generatorMetadata: [] } };
      }
      throw new Error('unknown');
    },
  };
  const root = { '__reactContainer$rc': { child: { memoizedProps: { value: ls }, sibling: { memoizedProps: { value: agentMgr } } } } };
  const ctx = vm.createContext({
    document: { getElementById: () => root, querySelectorAll: () => [] },
    WeakRef: globalThis.WeakRef,
    Date: FakeDate,
    WeakMap, Map, Set, Object, Array, Number, String, Boolean, JSON, Promise, Math,
  });
  ctx.window = ctx;
  ctx.globalThis = ctx;

  // 1) Remote Control non-unimplemented error falls back via peer-keyed getAgentStates() and strips secret text
  const r1 = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: remoteCid }), ctx);
  assert.equal(r1.ok, true, r1.error);
  assert.equal(r1.data.cloudSliceFallback, true);
  assert.equal(remoteTrajCalls, 1);
  assert.equal(JSON.stringify(r1.data).includes('SECRET'), false);
  const m1 = trajectoryMetrics(normalizeRendererTrajectory(r1.data, remoteCid));
  assert.ok(Math.abs(m1.cache.hitRate - 0.9) < 1e-6);
  assert.ok(Math.abs(m1.ttftSeconds - 1.2) < 1e-3);
  assert.ok(Math.abs(m1.tps - 250) < 1e-2);
  assert.equal(m1.context?.maxTokens, 1048576);

  // Subsequent poll on remote peer conversation uses cached fallback with 0 extra failing LS RPCs
  const r2 = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', {
    cascadeId: remoteCid,
    lastStepCount: r1.data.numTotalSteps,
    lastStepSig: r1.data.lastStepSig,
  }), ctx);
  assert.equal(r2.ok, true);
  assert.equal(r2.data.unchanged, true);
  assert.equal(remoteTrajCalls, 1);

  // 2) Transient local conversation error uses short 15s cooldown and upgrades to full LS once DB lands
  const l1 = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: localNewCid }), ctx);
  assert.equal(l1.ok, true);
  assert.equal(l1.data.cloudSliceFallback, true);
  assert.equal(localNewTrajCalls, 1);
  localReady = true;
  fakeNow += 5000; // still inside 15s cooldown
  const l2 = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: localNewCid }), ctx);
  assert.equal(l2.ok, true);
  assert.equal(localNewTrajCalls, 1);
  fakeNow += 15000; // past cooldown -> retries LS and upgrades to full trajectory
  const l3 = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: localNewCid }), ctx);
  assert.equal(l3.ok, true);
  assert.equal(l3.data.cloudSliceFallback, undefined);
  assert.equal(localNewTrajCalls, 2);

  // 3) Empty LS shell falls back to top-level AgentManager contextWindowUsage (even without trajectorySlice)
  const e1 = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: emptyShellCid }), ctx);
  assert.equal(e1.ok, true);
  assert.equal(e1.data.cloudSliceFallback, true);
  assert.equal(e1.data.contextWindowUsage?.estimatedTokensUsed, 256000);
  assert.equal(e1.data.contextWindowUsage?.maxContextTokens, 1048576);
});

test('Issue #587: Remote Control composer remount, cid=null / sessionError / local-estimate preserve 5h & weekly quota chips without cross-conversation speed poisoning', async () => {
  const speedCardMod = require('../vendor/pulse-dashboard/telemetry-speed-card.js');
  const inlineMod = require('../vendor/pulse-dashboard/inline-fallback.js');

  const LOCAL_CID = 'aaaaaaaa-1111-2222-3333-444444444444';
  const REMOTE_CID = 'bbbbbbbb-1111-2222-3333-444444444444';
  const future5h = new Date(Date.now() + 3 * 3600_000).toISOString();
  const futureWeek = new Date(Date.now() + 5 * 86400_000).toISOString();
  const quotaGroups = [
    {
      id: 'gemini',
      name: 'Gemini',
      windows: {
        '5h': { available: true, remaining: 0.93, resetAt: future5h },
        weekly: { available: true, remaining: 0.95, resetAt: futureWeek },
      },
    },
  ];
  const localSnap = {
    connection: 'live',
    quotaContext: 'local:acct1',
    quotaUpdatedAt: new Date().toISOString(),
    groups: quotaGroups,
    speed: {
      conversationId: LOCAL_CID,
      model: 'Gemini Neon (High)',
      tps: 274.8,
      latestTps: 274.8,
      cacheHitRate: 0.994,
      context: { model: 'Gemini Neon (High)', usedTokens: 960000, maxTokens: 1000000, usedFraction: 0.96, sampledAt: new Date().toISOString() },
    },
  };

  // 1) Unit contract: mergeCarrySnap never leaks LOCAL_CID speed onto cid=null or REMOTE_CID snapshots
  const qBoxUnit = { q: null };
  const mergedNull = speedCardMod.mergeCarrySnap(
    { connection: 'live', quotaContext: 'local:acct1', groups: quotaGroups, speed: null },
    localSnap,
    'local:acct1',
    qBoxUnit,
    null
  );
  assert.equal(mergedNull.speed, null, 'cid=null snapshot must NOT inherit LOCAL_CID speed');
  assert.equal(speedCardMod.isValidSnap(null, mergedNull, null), true, 'cid=null quota-only snapshot must pass isValidSnap');
  assert.equal(mergedNull.groups.length, 1);

  const mergedSame = speedCardMod.mergeCarrySnap(
    { connection: 'live', quotaContext: 'local:acct1', groups: quotaGroups, speed: null },
    localSnap,
    'local:acct1',
    qBoxUnit,
    LOCAL_CID
  );
  assert.equal(mergedSame.speed?.conversationId, LOCAL_CID, 'Same conversationId still carries previous speed');

  // 2) End-to-end controller: local conv -> remounted Remote Control composer (cid=null & cid=REMOTE_CID) -> local-estimate -> account switch
  const makeMiniDom = (initialCid) => {
    const mkEl = (tag) => {
      const attrs = new Map();
      const listeners = new Map();
      const styleMap = new Map();
      const el = {
        tagName: String(tag || 'DIV').toUpperCase(),
        nodeType: 1,
        children: [],
        childNodes: [],
        parentElement: null,
        parentNode: null,
        isConnected: true,
        hidden: false,
        textContent: '',
        className: '',
        style: {
          setProperty(k, v) { styleMap.set(k, String(v)); },
          getPropertyValue(k) { return styleMap.get(k) || ''; },
          removeProperty(k) { styleMap.delete(k); },
        },
        get id() { return attrs.get('id') || ''; },
        set id(v) { v ? attrs.set('id', String(v)) : attrs.delete('id'); },
        getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
        setAttribute(k, v) { attrs.set(k, String(v)); },
        hasAttribute(k) { return attrs.has(k); },
        removeAttribute(k) { attrs.delete(k); },
        appendChild(c) { c.parentElement = this; c.parentNode = this; this.children.push(c); this.childNodes.push(c); return c; },
        insertBefore(c, ref) {
          c.parentElement = this; c.parentNode = this;
          const idx = this.children.indexOf(ref);
          if (idx >= 0) { this.children.splice(idx, 0, c); this.childNodes.splice(idx, 0, c); }
          else { this.children.push(c); this.childNodes.push(c); }
          return c;
        },
        remove() {
          if (this.parentElement) {
            this.parentElement.children = this.parentElement.children.filter((x) => x !== this);
            this.parentElement.childNodes = this.parentElement.childNodes.filter((x) => x !== this);
            this.parentElement = null; this.parentNode = null;
          }
          this.isConnected = false;
        },
        addEventListener(t, f) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(f); },
        removeEventListener(t, f) { if (listeners.has(t)) listeners.set(t, listeners.get(t).filter((x) => x !== f)); },
        attachShadow() {
          const sr = mkEl('shadow-root');
          sr.host = this;
          this.shadowRoot = sr;
          return sr;
        },
        getBoundingClientRect() { return { left: 0, top: 0, right: 900, bottom: 32, width: 900, height: 32 }; },
        matches(sel) {
          return sel.split(',').some((raw) => {
            const s = raw.trim();
            if (!s) return false;
            if (s.startsWith('#')) return this.id === s.slice(1);
            if (s.startsWith('.')) return (' ' + this.className + ' ').includes(' ' + s.slice(1) + ' ');
            const m = s.match(/^([a-z0-9_-]*)\[([^\]=]+)(?:="([^"]*)")?\]$/i);
            if (m) {
              if (m[1] && this.tagName !== m[1].toUpperCase()) return false;
              return m[3] !== undefined ? this.getAttribute(m[2]) === m[3] : this.hasAttribute(m[2]);
            }
            return this.tagName === s.toUpperCase();
          });
        },
        closest(sel) { let c = this; while (c && c.nodeType === 1) { if (c.matches(sel)) return c; c = c.parentElement; } return null; },
        getElementById(id) { return this.querySelectorAll('*').find((x) => x.id === id) || null; },
        querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
        querySelectorAll(sel) {
          const out = [];
          const walk = (n) => {
            for (const ch of n.children || []) {
              if (sel === '*' || ch.matches?.(sel)) out.push(ch);
              walk(ch);
            }
          };
          walk(this);
          return out;
        },
        contains(n) { return n === this || this.children.some((c) => c === n || c.contains?.(n)); },
      };
      return el;
    };
    const documentElement = mkEl('html');
    const body = mkEl('body');
    documentElement.appendChild(body);
    const mountComposer = (cid) => {
      body.children = []; body.childNodes = [];
      const conv = mkEl('div');
      conv.setAttribute('data-testid', 'conversation-view');
      if (cid) conv.setAttribute('data-cascade-id', cid);
      const box = mkEl('div'); box.setAttribute('data-testid', 'agent-input-box');
      const footer = mkEl('div'); footer.className = 'agy-composer-footer';
      const sendBtn = mkEl('button'); sendBtn.setAttribute('data-testid', 'input-send-button');
      footer.appendChild(sendBtn); box.appendChild(footer); conv.appendChild(box); body.appendChild(conv);
      return { conv, footer };
    };
    mountComposer(initialCid);
    const doc = {
      hidden: false, documentElement, body, createElement: mkEl,
      querySelector: (s) => documentElement.querySelector(s),
      querySelectorAll: (s) => documentElement.querySelectorAll(s),
      getElementById: (id) => documentElement.getElementById(id),
      addEventListener() {}, removeEventListener() {},
    };
    const win = {
      document: doc,
      location: { href: `https://local/c/${initialCid}`, pathname: `/c/${initialCid}`, hash: '' },
      history: { pushState() {}, replaceState() {} },
      navigator: { language: 'zh-CN', languages: ['zh-CN'] },
      requestAnimationFrame: (cb) => { cb(); return 1; },
      cancelAnimationFrame() {},
      addEventListener() {}, removeEventListener() {},
    };
    return { win, doc, mountComposer };
  };

  const env = makeMiniDom(LOCAL_CID);
  let nextReply = localSnap;
  env.win.__agPrismMetricsCall = (raw) => {
    const { id } = JSON.parse(raw);
    const reply = typeof nextReply === 'function' ? nextReply(JSON.parse(raw).input) : nextReply;
    if (reply) queueMicrotask(() => env.win.__agPrismMetricsResolve(id, reply));
  };

  const ctl = inlineMod.createTelemetryController({ window: env.win, document: env.doc });
  try {
    ctl.sync({ telemetryModule: 'on', telemetryQuotaMode: 'both', language: 'zh-CN' });
    await new Promise((r) => setTimeout(r, 30));
    const localBar = ctl.getPrimaryBar();
    assert.equal(localBar.shadowRoot.getElementById('five-balance').textContent, '93%');
    assert.equal(localBar.shadowRoot.getElementById('week-balance').textContent, '95%');
    assert.equal(localBar.shadowRoot.getElementById('tps').textContent, '274.8');

    // Switch to a remounted Remote Control conversation where URL/DOM has NO GUID (cid=null) and RPC returns speed:null
    env.win.location.pathname = '/remote/mac-mini';
    env.win.location.href = 'https://local/remote/mac-mini';
    env.mountComposer(null);
    nextReply = {
      connection: 'live',
      quotaContext: 'local:acct1',
      quotaUpdatedAt: new Date().toISOString(),
      groups: quotaGroups,
      speed: null,
      sessionError: 'conversation not found on local host',
    };
    ctl.sync({ telemetryModule: 'on', telemetryQuotaMode: 'both', language: 'zh-CN' });
    // Even BEFORE async RPC settles, newly mounted bar immediately inherits 5h/weekly quota chips from qBox
    const remoteBarNullCid = ctl.getPrimaryBar();
    assert.equal(remoteBarNullCid.shadowRoot.getElementById('five-balance').textContent, '93%');
    assert.equal(remoteBarNullCid.shadowRoot.getElementById('week-balance').textContent, '95%');
    assert.equal(remoteBarNullCid.shadowRoot.querySelector('[data-card="five"]').hidden, false);
    assert.equal(remoteBarNullCid.shadowRoot.querySelector('[data-card="week"]').hidden, false);

    await new Promise((r) => setTimeout(r, 30));
    assert.equal(remoteBarNullCid.shadowRoot.getElementById('five-balance').textContent, '93%');
    assert.equal(remoteBarNullCid.shadowRoot.getElementById('week-balance').textContent, '95%');
    assert.equal(remoteBarNullCid.shadowRoot.getElementById('tps').textContent, '—', 'Must not display stale LOCAL_CID speed');

    // Switch to a remounted Remote Control conversation with REMOTE_CID and local-estimate fallback
    env.win.location.pathname = `/c/${REMOTE_CID}`;
    env.win.location.href = `https://local/c/${REMOTE_CID}`;
    env.mountComposer(REMOTE_CID);
    nextReply = {
      connection: 'local-estimate',
      speed: { model: 'Gemini 4', tps: null, context: { usedTokens: 8400, maxTokens: null, usedFraction: null } },
      groups: [],
    };
    ctl.sync({ telemetryModule: 'on', telemetryQuotaMode: 'both', language: 'zh-CN' });
    await new Promise((r) => setTimeout(r, 30));
    const remoteBarEst = ctl.getPrimaryBar();
    assert.equal(remoteBarEst.shadowRoot.getElementById('five-balance').textContent, '93%', 'local-estimate must retain 5h quota chip');
    assert.equal(remoteBarEst.shadowRoot.getElementById('week-balance').textContent, '95%', 'local-estimate must retain weekly quota chip');
    assert.equal(remoteBarEst.shadowRoot.querySelector('[data-card="five"]').hidden, false);
    assert.equal(remoteBarEst.shadowRoot.querySelector('[data-card="week"]').hidden, false);

    // Account switch clears stale quota chips cleanly
    nextReply = { connection: 'live', quotaContext: 'local:acct2', groups: [], speed: null };
    await ctl.refresh({ immediate: true, force: true });
    assert.equal(remoteBarEst.shadowRoot.querySelector('[data-card="five"]').hidden, true, 'Account switch must clear old account 5h chip');
    assert.equal(remoteBarEst.shadowRoot.querySelector('[data-card="week"]').hidden, true, 'Account switch must clear old account weekly chip');
  } finally {
    ctl.destroy();
  }
});

test('Blind-review [P1-9] & [P2-5]: cloud sliding-window stepIndices drops evicted <sliceStart history, tags unchanged _remoteHint, and mergeCarrySnap blocks unattributed speed', async () => {
  const slideCid = '77777777-8888-4999-aaaa-bbbbbbbbbbbb';
  const createdAt = { seconds: 1766640000n, nanos: 0 };
  const viewableAt = { seconds: 1766640001n, nanos: 0 };
  const finishedAt = { seconds: 1766640002n, nanos: 0 };

  // Repro: totalSteps=100, startIndex=70, rawSteps.length=30; top-level st.generatorMetadata contains evicted stepIndices:[5]
  // while rawSteps[5] (global step 75) carries the real current Gemini model in metadata.modelUsage.
  const stepsInSlice = Array.from({ length: 30 }, (_, idx) => (
    idx === 5
      ? {
          type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
          metadata: {
            createdAt,
            viewableAt,
            finishedGeneratingAt: finishedAt,
            modelInfo: { modelName: 'Step-75-RealModel', displayName: 'Step-75-RealModel', apiProvider: 24 },
            modelUsage: { inputTokens: '1200', outputTokens: '340', apiProvider: 24 },
          },
        }
      : { type: 'CORTEX_STEP_TYPE_USER_INPUT', metadata: { createdAt } }
  ));

  const slidingState = {
    cascadeId: slideCid,
    isRemote: true,
    status: 3,
    trajectorySlice: {
      startIndex: 70,
      totalStepsLength: 100,
      stepsInSlice,
    },
    generatorMetadata: [
      {
        stepIndices: [5],
        chatModel: {
          modelDisplayName: 'OLD-EVICTED-STEP-5-MODEL',
          responseModel: 'OLD-EVICTED-STEP-5-MODEL',
          usage: { inputTokens: '999999', outputTokens: '88888', apiProvider: 'API_PROVIDER_ANTHROPIC' },
        },
      },
      {
        stepIndices: [72],
        chatModel: {
          modelDisplayName: 'Step-72-InWindow',
          responseModel: 'Step-72-InWindow',
          usage: { inputTokens: '400', outputTokens: '100', apiProvider: 'API_PROVIDER_GOOGLE_GEMINI' },
        },
      },
    ],
  };

  const agentMgr = {
    peek: (id) => (String(id || '').toLowerCase() === slideCid ? { getState: () => slidingState } : null),
    getAgentStates: () => new Map(),
  };
  const ls = {
    async getUserStatus() { return { userStatus: {} }; },
    async getCascadeTrajectory() { throw new Error('conversation not found in local language server'); },
  };
  const root = { '__reactContainer$slide': { child: { memoizedProps: { value: ls }, sibling: { memoizedProps: { value: agentMgr } } } } };
  const ctx = vm.createContext({
    document: { getElementById: () => root, querySelectorAll: () => [] },
    WeakRef: globalThis.WeakRef,
    Date, WeakMap, Map, Set, Object, Array, Number, String, Boolean, JSON, Promise, Math,
  });
  ctx.window = ctx;
  ctx.globalThis = ctx;

  const r1 = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: slideCid }), ctx);
  assert.equal(r1.ok, true, r1.error);
  assert.equal(r1.data.cloudSliceFallback, true);
  assert.equal(r1._remoteHint, true, 'Initial remote slice result must carry _remoteHint');
  const gms = r1.data.trajectory.generatorMetadata;
  assert.equal(
    gms.some((g) => g.chatModel?.responseModel === 'OLD-EVICTED-STEP-5-MODEL' || g.chatModel?.usage?.inputTokens === '999999'),
    false,
    'Evicted historical stepIndices:[5] (< sliceStart 70) must be dropped, never mapped to local index 5'
  );
  const gmStep72 = gms.find((g) => g.chatModel?.responseModel === 'Step-72-InWindow');
  assert.deepEqual(Array.from(gmStep72?.stepIndices || []), [2], 'Global step 72 in slice starting at 70 must map to local index 2');
  const gmStep75 = gms.find((g) => g.chatModel?.responseModel === 'Step-75-RealModel');
  assert.deepEqual(Array.from(gmStep75?.stepIndices || []), [5], 'Local index 5 (global step 75) must remain uncovered by evicted step 5 and project real modelUsage');

  // Slice-level generatorMetadatasInSlice mixing evicted global [5] and in-window global [74] must drop [5] and map [74] -> [4]
  const sliceGlobalState = {
    ...slidingState,
    generatorMetadata: undefined,
    trajectorySlice: {
      startIndex: 70,
      totalStepsLength: 100,
      stepsInSlice,
      generatorMetadatasInSlice: [
        { stepIndices: [5], chatModel: { responseModel: 'OLD-EVICTED', usage: { inputTokens: '777777', outputTokens: '1' } } },
        { stepIndices: [74], chatModel: { responseModel: 'Step-74-Global', usage: { inputTokens: '300', outputTokens: '50' } } },
      ],
    },
  };
  agentMgr.peek = (id) => (String(id || '').toLowerCase() === slideCid ? { getState: () => sliceGlobalState } : null);
  const rGlobalSlice = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: slideCid, force: true }), ctx);
  assert.equal(rGlobalSlice.ok, true);
  assert.equal(rGlobalSlice.data.trajectory.generatorMetadata.some((g) => g.chatModel?.responseModel === 'OLD-EVICTED'), false);
  assert.deepEqual(
    Array.from(rGlobalSlice.data.trajectory.generatorMetadata.find((g) => g.chatModel?.responseModel === 'Step-74-Global')?.stepIndices || []),
    [4]
  );

  // [P2-5]: unchanged:true branch on remote slice must still attach _remoteHint:true
  const rUnchanged = await vm.runInContext(
    buildRendererRpcExpression('GetCascadeTrajectory', {
      cascadeId: slideCid,
      lastStepSig: rGlobalSlice.data.lastStepSig,
      lastStepCount: rGlobalSlice.data.numTotalSteps,
    }),
    ctx
  );
  assert.equal(rUnchanged.ok, true);
  assert.equal(rUnchanged.data.unchanged, true);
  assert.equal(rUnchanged._remoteHint, true, 'unchanged:true branch must still tag _remoteHint on remote slice');

  // [P2-5]: mergeCarrySnap must NOT inherit previous speed when prevSnap.speed lacks conversationId
  const speedCardMod = require('../vendor/pulse-dashboard/telemetry-speed-card.js');
  const prevNoCid = {
    connection: 'live',
    quotaContext: 'local:acct1',
    groups: [],
    speed: { tps: 140.5, context: { usedTokens: 50000 } },
  };
  const merged = speedCardMod.mergeCarrySnap(
    { connection: 'live', quotaContext: 'local:acct1', groups: [], speed: null },
    prevNoCid,
    'local:acct1',
    { q: null },
    slideCid
  );
  assert.equal(merged.speed, null, 'mergeCarrySnap must refuse inheriting speed lacking speed.conversationId');

  // [R2-P2-4]: sliceStart=20, steps.length=30, slice.generatorMetadatasInSlice idx=[25] must stay local [25] (NOT falsely shifted to [5])
  const localSliceState = {
    ...slidingState,
    generatorMetadata: undefined,
    trajectorySlice: {
      startIndex: 20,
      totalStepsLength: 50,
      stepsInSlice,
      generatorMetadatasInSlice: [
        { stepIndices: [25], chatModel: { responseModel: 'Local-Idx-25', usage: { inputTokens: '500', outputTokens: '80' } } },
      ],
    },
  };
  agentMgr.peek = (id) => (String(id || '').toLowerCase() === slideCid ? { getState: () => localSliceState } : null);
  const rLocalSlice = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: slideCid, force: true }), ctx);
  assert.equal(rLocalSlice.ok, true);
  assert.deepEqual(
    Array.from(rLocalSlice.data.trajectory.generatorMetadata.find((g) => g.chatModel?.responseModel === 'Local-Idx-25')?.stepIndices || []),
    [25],
    'slice.generatorMetadatasInSlice idx=[25] with sliceStart=20, len=30 must stay local [25], never shifted to [5]'
  );

  // Explicit protocol marker stepIndicesAreGlobal:true maps [25] -> [5] cleanly when sliceStart=20, len=30
  const explicitGlobalSlice = {
    ...localSliceState,
    trajectorySlice: {
      ...localSliceState.trajectorySlice,
      stepIndicesAreGlobal: true,
    },
  };
  agentMgr.peek = (id) => (String(id || '').toLowerCase() === slideCid ? { getState: () => explicitGlobalSlice } : null);
  const rExplicitGlobal = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: slideCid, force: true }), ctx);
  assert.equal(rExplicitGlobal.ok, true);
  assert.deepEqual(
    Array.from(rExplicitGlobal.data.trajectory.generatorMetadata.find((g) => g.chatModel?.responseModel === 'Local-Idx-25')?.stepIndices || []),
    [5],
    'Explicit stepIndicesAreGlobal:true must offset [25] - 20 -> [5]'
  );
});

test('#587 Layer 1: empty peek() shell does not short-circuit fallback; scans >128 Map entries & peerId:cid composite keys cleanly', async () => {
  const cid = '58758758-aaaa-bbbb-cccc-1234567890ab';
  const createdAt = { seconds: 1766700000n, nanos: 0 };
  const viewableAt = { seconds: 1766700002n, nanos: 0 }; // TTFT = 2.0s
  const finishedAt = { seconds: 1766700007n, nanos: 0 }; // streaming = 5.0s

  // Build >128 entries: 135 unrelated entries, a decoy substring key, a child-suffix key,
  // a poisoned throwing provider, an empty-shell exact key, and finally the real remote slice at index >138
  // keyed by composite peerId:cid with NO st.cascadeId and NO st.cloud flag.
  const statesMap = new Map();
  for (let i = 0; i < 135; i += 1) {
    statesMap.set(`local-session-${i}`, {
      getState: () => ({ cascadeId: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`, status: 3, steps: [{ type: 1 }] }),
    });
  }
  // Substring collision without delimiter must NOT match
  statesMap.set(`evilprefix${cid}`, {
    getState: () => ({
      steps: [{ type: 2, metadata: { modelUsage: { inputTokens: '999999', outputTokens: '999' } } }],
    }),
  });
  // Child conversation keyed with cid as prefix must NOT match
  statesMap.set(`${cid}:child-999`, {
    getState: () => ({
      steps: [{ type: 2, metadata: { modelUsage: { inputTokens: '888888', outputTokens: '888' } } }],
    }),
  });
  // Entry with matching composite key whose explicit cascadeId belongs to a different session must NOT match
  statesMap.set(`mac-mini:${cid}`, {
    getState: () => ({
      cascadeId: '99999999-9999-9999-9999-999999999999',
      steps: [{ type: 2, metadata: { modelUsage: { inputTokens: '777777', outputTokens: '777' } } }],
    }),
  });
  // Poisoned provider throwing in getState() must NOT abort scan
  statesMap.set('broken-provider', {
    getState: () => { throw new Error('boom'); },
  });
  // Empty shell under exact key inside Map must NOT shadow the populated remote entry below
  statesMap.set(cid, {
    getState: () => ({ cascadeId: cid, status: 1, trajectorySlice: { stepsInSlice: [] }, contextWindowUsage: {} }),
  });
  // Real populated remote entry past index 140, keyed by peer:mac-mini:<cid> with no st.cascadeId
  statesMap.set(`peer:mac-mini:${cid.toUpperCase()}`, {
    getState: () => ({
      status: 3,
      trajectorySlice: {
        startIndex: 10,
        totalStepsLength: 12,
        stepsInSlice: [
          {
            type: 'CORTEX_STEP_TYPE_USER_INPUT',
            status: 3,
            step: { case: 'userInput', value: { text: 'REMOTE PROMPT REDACTED' } },
            metadata: { createdAt },
          },
          {
            type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
            status: 3,
            step: { case: 'plannerResponse', value: { response: 'REMOTE REPLY REDACTED', toolCalls: [] } },
            metadata: {
              createdAt,
              viewableAt,
              finishedGeneratingAt: finishedAt,
              completedAt: finishedAt,
              requestedModel: 'Gemini 4 Neon (XHigh)',
              modelInfo: {
                apiProvider: 24,
                modelName: 'gemini-4-neon-xhigh',
                displayName: 'Gemini 4 Neon (XHigh)',
                maxTokens: 1048576,
              },
              modelUsage: {
                apiProvider: 24,
                inputTokens: '10000',
                cacheReadTokens: '90000',
                cacheWriteTokens: '0',
                outputTokens: '500',
                thinkingOutputTokens: '100',
                responseId: 'resp-remote-587',
              },
            },
          },
        ],
        generatorMetadatasInSlice: [],
      },
    }),
  });

  let rpcCalls = 0;
  const agentMgr = {
    // peek() returns an empty shell (with empty trajectorySlice & empty contextWindowUsage object)
    peek(id) {
      return String(id || '').toLowerCase() === cid
        ? { getState: () => ({ cascadeId: cid, status: 1, trajectorySlice: { stepsInSlice: [] }, contextWindowUsage: {} }) }
        : null;
    },
    getAgentStates() {
      return statesMap;
    },
  };
  const ls = {
    async getUserStatus() { return { userStatus: {} }; },
    async getCascadeTrajectory() {
      rpcCalls += 1;
      return { trajectory: { steps: [], generatorMetadata: [] } };
    },
  };
  const fiber = {
    memoizedProps: { value: ls },
    sibling: { memoizedProps: { value: agentMgr } },
  };
  const root = { '__reactContainer$remote587': { child: fiber } };
  const ctx = vm.createContext({
    document: { getElementById: () => root, querySelectorAll: () => [] },
    WeakRef: globalThis.WeakRef,
    WeakMap, Map, Set, Date, Object, Array, Number, String, Boolean, JSON, Promise, Math,
  });
  ctx.window = ctx;
  ctx.globalThis = ctx;

  // 1) Empty LS trajectory triggers cloud-slice fallback -> skips empty peek() shell -> finds index >140 peer:mac-mini:<cid>
  const r1 = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: cid }), ctx);
  assert.equal(r1.ok, true, r1.error);
  assert.equal(r1.data.cloudSliceFallback, true);
  assert.equal(r1._remoteHint, true, 'Composite peerId:cid Map key must mark _remoteHint:true even without st.cloud');
  assert.equal(r1.data.trajectory.cascadeId, cid);
  assert.equal(JSON.stringify(r1.data).includes('REDACTED'), false);

  const norm1 = normalizeRendererTrajectory(r1.data, cid);
  const m1 = trajectoryMetrics(norm1);
  assert.equal(m1.steps, 12);
  assert.ok(Math.abs(m1.cache.hitRate - 0.9) < 1e-6, `Expected 90% cache hit rate, got ${m1.cache.hitRate}`);
  assert.ok(Math.abs(m1.ttftSeconds - 2.0) < 1e-3, `Expected 2.0s TTFT, got ${m1.ttftSeconds}`);
  assert.ok(Math.abs(m1.tps - 100) < 1e-2, `Expected 100 tok/s (500/5s), got ${m1.tps}`);
  assert.equal(m1.context?.usedTokens, 100400, 'input(10k) + cacheRead(90k) + nonThinkingOutput(400)');
  assert.equal(rpcCalls, 1);

  // 2) Also verify when getCascadeTrajectory throws AND plain-object getAgentStates() holds composite peer/cid key
  const plainMgr = {
    peek: () => ({ getState: () => ({ status: 1 }) }),
    getAgentStates: () => ({
      'ssh://mac-mini/other': { getState: () => ({ steps: [{ type: 1 }] }) },
      [`ssh://mac-mini/${cid}`]: {
        getState: () => ({
          cascadeId: `ssh://mac-mini/${cid}`,
          contextWindowUsage: { estimatedTokensUsed: 42000, maxContextTokens: 200000 },
        }),
      },
    }),
  };
  let throwCalls = 0;
  const lsThrow = {
    async getUserStatus() { return { userStatus: {} }; },
    async getCascadeTrajectory() {
      throwCalls += 1;
      throw new Error('remote peer unavailable');
    },
  };
  const fiber2 = {
    memoizedProps: { value: lsThrow },
    sibling: { memoizedProps: { value: plainMgr } },
  };
  const root2 = { '__reactContainer$remote587b': { child: fiber2 } };
  const ctx2 = vm.createContext({
    document: { getElementById: () => root2, querySelectorAll: () => [] },
    WeakRef: globalThis.WeakRef,
    WeakMap, Map, Set, Date, Object, Array, Number, String, Boolean, JSON, Promise, Math,
  });
  ctx2.window = ctx2;
  ctx2.globalThis = ctx2;

  const r2 = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: cid }), ctx2);
  assert.equal(r2.ok, true, r2.error);
  assert.equal(r2.data.cloudSliceFallback, true);
  assert.equal(r2._remoteHint, true);
  assert.equal(r2.data.trajectory.cascadeId, cid, 'Composite st.cascadeId must normalize back to canonical cid');
  assert.equal(r2.data.contextWindowUsage?.estimatedTokensUsed, 42000);
  assert.equal(throwCalls, 1);

  // Subsequent poll hits latched cloudMap (via _remoteHint:true) with 0 extra RPCs
  const r3 = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', {
    cascadeId: cid,
    lastStepCount: r2.data.numTotalSteps,
    lastStepSig: r2.data.lastStepSig,
  }), ctx2);
  assert.equal(r3.ok, true);
  assert.equal(r3.data.unchanged, true);
  assert.equal(throwCalls, 1, 'Latched _remoteHint from composite peer key must prevent repeat failed RPCs');
});

test('#587 L5 Antigravity 2.43.1 holder wrapper: unwrapAgentState unwraps { provider, underlyingProvider, link, holds, cancelled, gcTimer } across cloud-slice, CheckHostIdleState, and collectVisibleSubagentIds', async () => {
  const mainCid = '24312431-aaaa-4bbb-8ccc-111111111111';
  const fallbackCid = '24312431-aaaa-4bbb-8ccc-222222222222';
  const delegatedSubCid = '24312431-dddd-4eee-8fff-333333333333';
  const invokedSubCid = '24312431-dddd-4eee-8fff-444444444444';
  const directSubCid = '24312431-dddd-4eee-8fff-555555555555';

  const make243Holder = (provider, underlyingProvider = null) => ({
    provider,
    underlyingProvider,
    link: { connected: true },
    holds: 1,
    cancelled: false,
    gcTimer: null,
  });

  const statesMap = new Map();
  // 1) Poisoned holder where both provider & underlyingProvider throw must NOT abort scan or spoof plain state
  statesMap.set('broken-holder', make243Holder(
    { getState: () => { throw new Error('provider boom'); } },
    { getState: () => { throw new Error('underlying boom'); } }
  ));
  // 2) Exact Antigravity 2.43.1 holder wrapping .provider.getState() with trajectorySlice + contextWindowUsage + delegated/invoked subagents
  statesMap.set(`peer:remote-box:${mainCid}`, make243Holder({
    getState: () => ({
      cascadeId: mainCid,
      status: 1,
      contextWindowUsage: { estimatedTokensUsed: 64000, maxContextTokens: 200000 },
      delegatedConversations: [delegatedSubCid],
      trajectorySlice: {
        startIndex: 0,
        totalStepsLength: 2,
        stepsInSlice: [
          { type: 'CORTEX_STEP_TYPE_USER_INPUT', status: 3, metadata: {} },
          {
            type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
            status: 3,
            step: { case: 'invokeSubagent', value: { conversationId: invokedSubCid } },
            metadata: {
              modelInfo: { apiProvider: 24, modelName: 'gemini-4-neon-xhigh', displayName: 'Gemini 4 Neon (XHigh)' },
              modelUsage: { apiProvider: 24, inputTokens: '5000', outputTokens: '250' },
            },
          },
        ],
        steps: [
          { step: { case: 'invokeSubagent', value: { conversationId: invokedSubCid } } },
        ],
      },
    }),
  }));
  // 3) Holder where provider.getState() returns null/throws and underlyingProvider.getState() supplies running state + subagent metadata
  statesMap.set(fallbackCid, make243Holder(
    { getState: () => null },
    {
      getState: () => ({
        cascadeId: fallbackCid,
        status: 2, // CASCADE_RUN_STATUS_RUNNING
        contextWindowUsage: { estimatedTokensUsed: 12000, maxContextTokens: 200000 },
        trajectorySlice: { startIndex: 0, totalStepsLength: 1, stepsInSlice: [{ type: 1, status: 2, metadata: {} }] },
      }),
    }
  ));
  statesMap.set(directSubCid, make243Holder({
    getState: () => ({
      cascadeId: directSubCid,
      isSubagent: true,
      parentConversationId: mainCid,
      status: 1,
    }),
  }));

  const agentMgr = {
    // peek() returns empty shell (as on remote peer miss), forcing getAgentStates() scan
    peek: () => ({ getState: () => ({ status: 1, trajectorySlice: { stepsInSlice: [] } }) }),
    getAgentStates: () => statesMap,
  };
  const ls = {
    async getUserStatus() { return { userStatus: {} }; },
    async getAllCascadeTrajectories() { return { trajectorySummaries: {} }; },
    async getCascadeTrajectory() { return { trajectory: { steps: [], generatorMetadata: [] } }; },
  };
  const root = { '__reactContainer$v243holder': { child: { memoizedProps: { value: ls }, sibling: { memoizedProps: { value: agentMgr } } } } };
  const ctx = vm.createContext({
    document: { getElementById: () => root, querySelectorAll: () => [], querySelector: () => null },
    WeakRef: globalThis.WeakRef,
    WeakMap, Map, Set, Date, Object, Array, Number, String, Boolean, JSON, Promise, Math,
  });
  ctx.window = ctx;
  ctx.globalThis = ctx;

  // Site 1: cloud-slice-fallback.mjs unwraps .provider.getState() and .underlyingProvider.getState()
  const rMain = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: mainCid }), ctx);
  assert.equal(rMain.ok, true, rMain.error);
  assert.equal(rMain.data.cloudSliceFallback, true);
  assert.equal(rMain._remoteHint, true);
  assert.equal(rMain.data.contextWindowUsage?.estimatedTokensUsed, 64000);
  assert.equal(rMain.data.trajectory.steps.length, 2);

  const rFallback = await vm.runInContext(buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: fallbackCid }), ctx);
  assert.equal(rFallback.ok, true, rFallback.error);
  assert.equal(rFallback.data.cloudSliceFallback, true);
  assert.equal(rFallback.data.contextWindowUsage?.estimatedTokensUsed, 12000);
  assert.equal(rFallback.data.status, 2);

  // Site 2: CheckHostIdleState unwraps holder and detects status=2 running inside underlyingProvider.getState()
  const rIdle = await vm.runInContext(buildRendererRpcExpression('CheckHostIdleState', {}), ctx);
  assert.equal(rIdle.ok, true, rIdle.error);
  assert.equal(rIdle.data.idle, false, 'CheckHostIdleState must detect running status inside wrapped 2.43.1 holder');
  assert.equal(rIdle.data.runningCount, 1);
  assert.equal(rIdle.data.reason, 'agent-mgr-running');

  // Site 3: collectVisibleSubagentIds unwraps holder and discovers delegated, invoked, and isSubagent entries
  const rAll = await vm.runInContext(buildRendererRpcExpression('GetAllCascadeTrajectories', { includeVisibleMainIds: true }), ctx);
  assert.equal(rAll.ok, true, rAll.error);
  const subs = (rAll.data.discoveredSubagentIds || []).map((x) => `${x.id}:${x.parentId || ''}`);
  assert.ok(subs.includes(`${delegatedSubCid}:${mainCid}`), `Missing delegated subagent in ${JSON.stringify(subs)}`);
  assert.ok(subs.includes(`${invokedSubCid}:${mainCid}`), `Missing invoked subagent in ${JSON.stringify(subs)}`);
  assert.ok(subs.includes(`${directSubCid}:${mainCid}`), `Missing isSubagent entry in ${JSON.stringify(subs)}`);
});
