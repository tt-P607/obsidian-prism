import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const hostBridgeMod = require(path.join(ROOT, 'src', 'runtime', 'host-bridge.js'));
const cdp = require(path.join(ROOT, 'cdp.js'));

const LOCALES_12 = ['auto', 'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR'];

function makeMockDom({ themeId = 'classic', pathname = '/', convView = null, sidebarSelected = null, rootEl = null, queryMap = {} } = {}) {
  const attrs = new Map();
  if (themeId) attrs.set('data-ag-theme-id', themeId);
  const docEl = {
    nodeType: 1,
    tagName: 'HTML',
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    setAttribute: (k, v) => attrs.set(k, String(v)),
    removeAttribute: (k) => attrs.delete(k),
    hasAttribute: (k) => attrs.has(k),
    firstElementChild: null,
  };
  const win = {
    location: { pathname, href: `http://127.0.0.1:1234${pathname}` },
    __agPrismBootCfg: null,
    __agPrism: null,
  };
  const doc = {
    documentElement: docEl,
    body: { firstElementChild: rootEl },
    defaultView: win,
    getElementById: (id) => (id === 'root' ? rootEl : null),
    querySelector: (sel) => {
      if (sel === '[data-testid="conversation-view"]') return convView;
      if (sel === '[data-testid="conversation-row-sidebar"][data-selected="true"]') return sidebarSelected;
      return queryMap[sel] || null;
    },
    querySelectorAll: (sel) => queryMap[`ALL:${sel}`] || [],
  };
  win.document = doc;
  return { win, doc, docEl, attrs };
}

function makeFiberTree(depth = 120, store = { getState: () => ({ conversation: { convoState: { cascadeId: 'store-cid' } } }) }) {
  const rootFiber = { memoizedProps: {}, child: null, sibling: null, return: null };
  let cur = rootFiber;
  for (let i = 0; i < depth; i++) {
    const next = { memoizedProps: { idx: i }, child: null, sibling: null, return: cur };
    cur.sibling = { memoizedProps: { leaf: i }, child: null, sibling: null, return: cur };
    cur.child = next;
    cur = next;
  }
  cur.memoizedProps = { value: { store } };
  const rootEl = {
    nodeType: 1,
    __reactContainer$abc123: { current: rootFiber },
    id: 'root',
  };
  return { rootEl, rootFiber, store };
}

test('__agHostBridge caches Fiber key prefix across 1,000 DOM nodes and supports container/legacy fallbacks', () => {
  hostBridgeMod.dispose();
  const nodes = Array.from({ length: 1000 }, (_, i) => ({
    nodeType: 1,
    a: i, b: i, c: i, d: i, e: i, f: i, g: i, h: i, j: i, k: i,
    __reactFiber$xyz99: { memoizedProps: { idx: i }, return: null },
  }));
  const hits = nodes.map((n) => hostBridgeMod.getFiber(n));
  assert.equal(hits.length, 1000);
  assert.equal(hits[0].memoizedProps.idx, 0);
  assert.equal(hits[999].memoizedProps.idx, 999);
  const st = hostBridgeMod.getStats();
  assert.equal(st.fiberKeyScans, 1);
  assert.equal(st.fiberKeyHits, 999);
  assert.equal(hostBridgeMod.getProps(nodes[42]).idx, 42);

  // Container & legacy internal instance fallback
  const containerEl = { __reactContainer$c1: { current: { memoizedProps: { root: 1 } } } };
  assert.equal(hostBridgeMod.getFiber(containerEl, '__reactContainer$').current.memoizedProps.root, 1);
  const legacyEl = { __reactInternalInstance$l1: { memoizedProps: { legacy: true } } };
  assert.equal(hostBridgeMod.getFiber(legacyEl).memoizedProps.legacy, true);

  // findFiberUp predicate return value
  const grand = { memoizedProps: { cascadeId: 'cid-up' }, return: null };
  const mid = { memoizedProps: {}, return: grand };
  const leaf = { __reactFiber$xyz99: { memoizedProps: {}, return: mid } };
  assert.equal(hostBridgeMod.findFiberUp(leaf, (f) => f.memoizedProps?.cascadeId || false), 'cid-up');
  hostBridgeMod.dispose();
});

test('__agHostBridge shares single Store BFS across 10 callers, enforces 500ms miss cooldown, and recovers on mount', () => {
  hostBridgeMod.dispose();
  assert.equal(hostBridgeMod.MISS_COOLDOWN_MS, 500);

  // Storm guard when host Store is not mounted yet
  const empty = makeMockDom({ rootEl: { nodeType: 1, __reactContainer$e1: { current: { memoizedProps: {}, child: null, sibling: null } } } });
  const missResults = Array.from({ length: 10 }, () => hostBridgeMod.getStore(empty.doc));
  assert.ok(missResults.every((r) => r === null));
  let st = hostBridgeMod.getStats();
  assert.equal(st.storeBfsScans, 1, 'must scan once and cool down repeated misses');
  assert.equal(st.storeMissCooldownSkips, 9);

  // After invalidation (or cooldown expiry), mounting store recovers immediately
  const { rootEl, store } = makeFiberTree(60);
  empty.doc.body.firstElementChild = rootEl;
  empty.doc.getElementById = (id) => (id === 'root' ? rootEl : null);
  assert.equal(hostBridgeMod.getStore(empty.doc), null, 'still within 500ms cooldown without invalidate/force');
  hostBridgeMod.invalidate('store');
  const firstHit = hostBridgeMod.getStore(empty.doc);
  assert.equal(firstHit, store);
  const restHits = Array.from({ length: 9 }, () => hostBridgeMod.getStore(empty.doc));
  assert.ok(restHits.every((r) => r === store));
  st = hostBridgeMod.getStats();
  assert.equal(st.storeBfsScans, 2);
  assert.equal(st.storeHits, 9);
  assert.equal(st.hasStoreRef, true);

  // setStore backfill works cleanly
  hostBridgeMod.dispose();
  const store2 = { getState: () => ({ ok: 2 }) };
  const dom2 = makeMockDom();
  hostBridgeMod.setStore(store2, dom2.doc);
  assert.equal(hostBridgeMod.getStore(dom2.doc), store2);
  assert.equal(hostBridgeMod.getStats().storeBfsScans, 0);
  hostBridgeMod.dispose();
});

test('__agHostBridge tracks Borealis/Classic theme hot-switches, activeCascadeId priority, domBus invalidation & zero-leak dispose', () => {
  hostBridgeMod.dispose();
  let busCb = null;
  let unsubCount = 0;
  const fakeBus = {
    subscribe: (_name, cb) => {
      busCb = cb;
      return () => { unsubCount += 1; busCb = null; };
    },
  };
  assert.equal(hostBridgeMod.attachDomBus(fakeBus), true);

  const convView = {
    getAttribute: (k) => (k === 'data-cascade-id' ? 'dom-cid' : null),
  };
  const sbRow = {
    getAttribute: (k) => (k === 'data-cascade-id' ? 'row-cid' : null),
  };
  const dom = makeMockDom({ themeId: 'borealis', pathname: '/c/url-cid-123', convView, sidebarSelected: sbRow });
  assert.equal(hostBridgeMod.getThemeId(dom.doc), 'borealis');
  assert.equal(hostBridgeMod.isExternalTheme(dom.doc), true);
  assert.equal(hostBridgeMod.getActiveCascadeId(dom.doc), 'url-cid-123');
  assert.equal(hostBridgeMod.getActiveCascadeId(dom.doc), 'url-cid-123');
  assert.equal(hostBridgeMod.getStats().activeCidHits, 1);

  // Theme hot-switch via attribute & domBus notification
  dom.attrs.set('data-ag-theme-id', 'classic');
  busCb?.([{ attributeName: 'data-ag-theme-id' }]);
  assert.equal(hostBridgeMod.getThemeId(dom.doc), 'classic');
  assert.equal(hostBridgeMod.isExternalTheme(dom.doc), false);

  // Pathname changes to home; DOM conversation-view takes priority over sidebar row
  dom.win.location.pathname = '/';
  assert.equal(hostBridgeMod.getActiveCascadeId(dom.doc), 'dom-cid');

  // Remove convView -> falls back to selected sidebar row
  dom.doc.querySelector = (sel) => (sel.includes('data-selected="true"') ? sbRow : null);
  busCb?.([{ attributeName: 'data-cascade-id' }]);
  assert.equal(hostBridgeMod.getActiveCascadeId(dom.doc), 'row-cid');

  // BootCfg fallback when attribute is missing
  dom.attrs.delete('data-ag-theme-id');
  dom.win.__agPrismBootCfg = { themeId: 'borealis' };
  assert.equal(hostBridgeMod.isExternalTheme(dom.doc), true);

  hostBridgeMod.dispose();
  assert.equal(unsubCount, 1, 'dispose must unsubscribe domBus listener');
  const cleared = hostBridgeMod.getStats();
  assert.equal(cleared.hasStoreRef, false);
  assert.equal(cleared.fiberKeyHits, 0);
  assert.equal(cleared.storeBfsScans, 0);
  assert.deepEqual(cleared.cachedPrefixes, []);
});

test('Ch1 consumer modules remain runnable in isolated sandboxes without __agHostBridge', () => {
  const ctx = vm.createContext({
    console, setTimeout, clearTimeout, Date, Math, Object, Array, Set, Map, WeakMap, RegExp, JSON, String, Number, Boolean, Promise, Symbol,
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  for (const rel of [
    'src/runtime/conv-state-bridge.js',
    'vendor/project-partitions/partitions-host.js',
    'vendor/conv-reorder/conv-reorder-client.js',
  ]) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const mod = { exports: {} };
    ctx.module = mod;
    ctx.exports = mod.exports;
    vm.runInContext(code, ctx, { filename: rel, timeout: 2000 });
    assert.ok(mod.exports || ctx.__agPrismConvStateBridgeFactory || ctx.__agPrismProjectPartitionsHost || ctx.__agPrismConvReorder, `${rel} should load without __agHostBridge`);
  }
  assert.equal(ctx.__agHostBridge, undefined);
});

test('Ch1 (all 12 locales with full readConfig) and Ch15/Ch17/Ch26/Ch31 stay strictly within hard byte budgets', () => {
  const baseCfg = { ...cdp.DEFAULT_CONFIG };
  const sizes = {};
  for (const lang of LOCALES_12) {
    const expr = cdp.buildInjectExpression({ ...baseCfg, language: lang, lang });
    const bytes = Buffer.byteLength(expr, 'utf8');
    sizes[lang] = bytes;
    assert.ok(bytes < 512000, `Ch1[${lang}] = ${bytes} B exceeds 512,000 B`);
  }

  const byId = new Map(cdp.CHANNEL_REGISTRY.map((s) => [s.id, s]));
  const chBudgets = [
    ['workbenchEnhancer', 73728, baseCfg],
    ['projectPartitions', 110592, { ...baseCfg, projectPartitions: 'on' }],
    ['hostPerf', 57344, baseCfg],
    ['convReorder', 32768, baseCfg],
  ];
  const chSizes = {};
  for (const [id, maxBytes, cfgArg] of chBudgets) {
    const spec = byId.get(id);
    assert.ok(spec, `missing channel spec ${id}`);
    const expr = spec.build(cfgArg);
    const bytes = Buffer.byteLength(expr, 'utf8');
    chSizes[id] = bytes;
    assert.ok(bytes > 0 && bytes <= maxBytes, `${id} = ${bytes} B out of (0, ${maxBytes}] B`);
  }
  console.log('[10WH-W2] Ch1 12-locale bytes (full config):', JSON.stringify(sizes));
  console.log('[10WH-W2] Key channel bytes:', JSON.stringify(chSizes));
});

test('10WH benchmarks: getFiber prefix cache, shared getStore BFS, and fresh V8 Ch1 parse/exec', () => {
  // 1) 1,000 DOM nodes getFiber vs Object.keys scan
  const nodes = Array.from({ length: 1000 }, (_, i) => {
    const n = {};
    for (let k = 0; k < 24; k++) n[`prop_${k}`] = k;
    n.__reactFiber$bench = { memoizedProps: { i }, return: null };
    return n;
  });
  const medianOf = (fn, rounds = 5) => {
    fn(); // warm-up to reduce JIT/shared-runner scheduling jitter
    const samples = [];
    for (let s = 0; s < rounds; s++) {
      const t0 = performance.now();
      fn();
      samples.push(performance.now() - t0);
    }
    samples.sort((a, b) => a - b);
    return samples[Math.floor(samples.length / 2)];
  };

  let sumKeys = 0;
  const msKeys = medianOf(() => {
    sumKeys = 0;
    for (let r = 0; r < 20; r++) {
      for (const n of nodes) {
        const k = Object.keys(n).find((x) => x.startsWith('__reactFiber$'));
        sumKeys += n[k].memoizedProps.i;
      }
    }
  });

  let sumCache = 0;
  const msCache = medianOf(() => {
    hostBridgeMod.dispose();
    sumCache = 0;
    for (let r = 0; r < 20; r++) {
      for (const n of nodes) sumCache += hostBridgeMod.getFiber(n).memoizedProps.i;
    }
  });
  assert.equal(sumCache, sumKeys);

  // 2) 10 channels concurrent getStore: 10x independent BFS vs 1x shared BFS
  const { rootEl, store } = makeFiberTree(150);
  const { doc } = makeMockDom({ rootEl });
  const naiveBfs = (d) => {
    const rt = d.getElementById('root');
    const rf = rt[Object.keys(rt).find((k) => k.startsWith('__reactContainer$'))].current;
    const seen = new Set(), q = [rf];
    for (let i = 0; i < q.length && i < 6000; i++) {
      const f = q[i];
      if (!f || seen.has(f)) continue;
      seen.add(f);
      if (f.memoizedProps?.value?.store?.getState) return f.memoizedProps.value.store;
      if (f.child) q.push(f.child);
      if (f.sibling) q.push(f.sibling);
    }
    return null;
  };
  const msNaiveBfs = medianOf(() => {
    for (let r = 0; r < 30; r++) for (let ch = 0; ch < 10; ch++) assert.equal(naiveBfs(doc), store);
  });

  const msSharedBfs = medianOf(() => {
    hostBridgeMod.dispose();
    delete doc.defaultView?.__agPrismStoreRef;
    for (let r = 0; r < 30; r++) for (let ch = 0; ch < 10; ch++) assert.equal(hostBridgeMod.getStore(doc), store);
    assert.equal(hostBridgeMod.getStats().storeBfsScans, 1);
  });

  // 3) Fresh V8 Context Ch1[auto] compile+exec timing (5 rounds median)
  const baseCfg = { ...cdp.DEFAULT_CONFIG };
  const curExpr = cdp.buildInjectExpression({ ...baseCfg, language: 'auto', lang: 'auto' });
  const runFresh = (expr) => {
    const times = [];
    for (let i = 0; i < 5; i++) {
      const htmlAttrs = new Map();
      const docEl = { nodeType: 1, tagName: 'HTML', className: '', style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' }, getAttribute: (k) => htmlAttrs.get(k) ?? null, setAttribute: (k, v) => htmlAttrs.set(k, String(v)), removeAttribute: (k) => htmlAttrs.delete(k), hasAttribute: (k) => htmlAttrs.has(k), appendChild() {}, querySelector: () => null, querySelectorAll: () => [] };
      const head = { children: [], childNodes: [], appendChild(n) { n.parentNode = this; this.children.push(n); return n; }, insertBefore(n) { n.parentNode = this; this.children.unshift(n); return n; } };
  const ctx = vm.createContext({
        console: { error() {}, warn() {}, log() {} },
        setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
        performance: { now: () => performance.now() },
        location: { href: 'http://127.0.0.1:49999/', pathname: '/' },
        navigator: { userAgent: 'Antigravity/2.43.1', language: 'en', languages: ['en'] },
        document: { readyState: 'complete', title: 'Antigravity', documentElement: docEl, head, body: { className: 'monaco-workbench', classList: { contains: (c) => c === 'monaco-workbench' }, children: [], appendChild() {} }, getElementById: () => null, querySelector: (s) => (s && s.includes('.agy-shell') ? {} : null), querySelectorAll: () => [], createElement: (t) => ({ tagName: t.toUpperCase(), style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' }, getAttribute: () => null, setAttribute() {}, removeAttribute() {}, hasAttribute: () => false, appendChild() {}, remove() {} }), addEventListener() {}, removeEventListener() {} },
        addEventListener() {}, removeEventListener() {},
        Event: class Event { constructor(t) { this.type = t; } },
        CustomEvent: class CustomEvent { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
        Date, Math, Object, Array, Set, Map, WeakMap, WeakSet, WeakRef, RegExp, JSON, String, Number, Boolean, Promise, Symbol, Error, Uint8Array, Int32Array, Float32Array, DataView, ArrayBuffer,
      });
      ctx.window = ctx;
      ctx.globalThis = ctx;
      const t0 = performance.now();
      const res = vm.runInContext(expr, ctx, { timeout: 5000 });
      times.push(performance.now() - t0);
      assert.equal(res.status, 'ok');
      assert.equal(typeof ctx.__agHostBridge?.getFiber, 'function');
    }
    times.sort((a, b) => a - b);
    return times[2];
  };
  const medianMs = runFresh(curExpr);
  const hbExpr = execFileSync(process.execPath, ['-e', "const f=require('./src/compiler/ch1-templates.cjs');const t=f.createCh1Templates({rootDir:process.cwd(),pluginVersion:'1.0.8',readConfig:()=>({}),resolveCurrentBundleCodeHash:()=>'x',detectSystemUiLocale:()=>'en'});console.log(t.getInjectWrapperTemplate().length);"], { cwd: ROOT, encoding: 'utf8' }).trim();
  console.log(`[10WH-W2] getFiber 20k calls: Object.keys=${msKeys.toFixed(2)}ms vs cached=${msCache.toFixed(2)}ms (${(msKeys / Math.max(0.01, msCache)).toFixed(1)}x)`);
  console.log(`[10WH-W2] getStore 300 calls (10ch x 30): naiveBFS=${msNaiveBfs.toFixed(2)}ms vs shared=${msSharedBfs.toFixed(2)}ms (${(msNaiveBfs / Math.max(0.01, msSharedBfs)).toFixed(1)}x)`);
  console.log(`[10WH-W2] Fresh V8 Ch1[auto] (${Buffer.byteLength(curExpr)} B, wrapper=${hbExpr} B) median=${medianMs.toFixed(2)}ms`);
  assert.ok(msCache < msKeys, 'cached getFiber must beat Object.keys scan');
  assert.ok(msSharedBfs < msNaiveBfs, 'shared getStore BFS must beat naive 10x BFS');
  hostBridgeMod.dispose();
});

test('REMOVE_EXPRESSION disposes __agHostBridge and deletes __agHostBridge & __agPrismStoreRef from window/globalThis', () => {
  const { REMOVE_EXPRESSION } = require(path.join(ROOT, 'src', 'channels', 'teardown.cjs'));
  let disposed = 0;
  const fakeBridge = { dispose: () => { disposed += 1; } };
  const fakeStore = { getState: () => ({}) };
  const doc = {
    documentElement: { attributes: [], removeAttribute() {}, getAttribute: () => null, style: { removeProperty() {} } },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const win = {
    __agHostBridge: fakeBridge,
    __agPrismStoreRef: fakeStore,
    document: doc,
    localStorage: { removeItem() {} },
    sessionStorage: { removeItem() {} },
  };
  const ctx = vm.createContext({
    window: win,
    document: doc,
    console,
    Array, Object, Set, Map, WeakMap, RegExp, JSON, String, Number, Boolean, Symbol, Date, Math,
  });
  ctx.globalThis = ctx;
  ctx.__agHostBridge = fakeBridge;
  ctx.__agPrismStoreRef = fakeStore;
  vm.runInContext(REMOVE_EXPRESSION, ctx, { filename: 'REMOVE_EXPRESSION', timeout: 3000 });
  assert.equal(disposed, 1, 'REMOVE_EXPRESSION must call __agHostBridge.dispose() once');
  assert.equal(win.__agHostBridge, undefined);
  assert.equal(ctx.__agHostBridge, undefined);
  assert.equal(win.__agPrismStoreRef, undefined);
  assert.equal(ctx.__agPrismStoreRef, undefined);
});
