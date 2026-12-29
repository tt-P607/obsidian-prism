import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const runtime = require(path.join(ROOT, 'vendor', 'host-i18n', 'host-i18n-runtime.js'));
const { createI18nChannelBuilders } = require(path.join(ROOT, 'src', 'channels', 'builders-i18n.cjs'));
const { DEFAULT_CONFIG } = require(path.join(ROOT, 'src', 'config', 'schema.cjs'));
const zhDict = JSON.parse(fs.readFileSync(path.join(ROOT, 'vendor', 'host-i18n', 'zh-CN.json'), 'utf8'));
const ptDict = JSON.parse(fs.readFileSync(path.join(ROOT, 'vendor', 'host-i18n', 'pt-BR.json'), 'utf8'));

function forceGc() {
  if (typeof globalThis.gc === 'function') {
    globalThis.gc();
    globalThis.gc();
  }
}

function heapKB() {
  forceGc();
  return process.memoryUsage().heapUsed / 1024;
}

function makeEnv({ htmlLang = 'en', navLang = 'en-US', readyState = 'complete', nodeCount = 0 } = {}) {
  const observers = [];
  const docListeners = new Map();

  function mkText(val) {
    return {
      nodeType: 3,
      nodeValue: String(val),
      parentElement: null,
      parentNode: null,
      isConnected: true,
      firstChild: null,
      nextSibling: null,
      previousSibling: null,
      get textContent() { return this.nodeValue; },
      set textContent(v) { this.nodeValue = String(v); },
    };
  }

  function mkEl(tag, attrs = {}, text = '') {
    const map = new Map(Object.entries(attrs));
    const el = {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      id: attrs.id || '',
      className: attrs.class || '',
      parentElement: null,
      parentNode: null,
      childNodes: [],
      isConnected: true,
      style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
      get lang() { return map.get('lang') || ''; },
      set lang(v) { this.setAttribute('lang', v); },
      getAttribute(k) { return map.has(k) ? map.get(k) : null; },
      hasAttribute(k) { return map.has(k); },
      setAttribute(k, v) {
        map.set(k, String(v));
        if (k === 'id') this.id = String(v);
        if (k === 'class') this.className = String(v);
        if (el === html) {
          for (const obs of observers) {
            if (obs.active && obs.opts?.attributes && (!obs.opts.attributeFilter || obs.opts.attributeFilter.includes(k))) {
              obs.cb([{ type: 'attributes', attributeName: k, target: html }]);
            }
          }
        }
      },
      removeAttribute(k) {
        map.delete(k);
        if (k === 'id') this.id = '';
        if (k === 'class') this.className = '';
      },
      get firstChild() { return this.childNodes[0] || null; },
      get firstElementChild() {
        for (let i = 0; i < this.childNodes.length; i++) if (this.childNodes[i].nodeType === 1) return this.childNodes[i];
        return null;
      },
      get lastElementChild() {
        for (let i = this.childNodes.length - 1; i >= 0; i--) if (this.childNodes[i].nodeType === 1) return this.childNodes[i];
        return null;
      },
      get childElementCount() {
        let c = 0;
        for (let i = 0; i < this.childNodes.length; i++) if (this.childNodes[i].nodeType === 1) c++;
        return c;
      },
      get children() { return this.childNodes.filter((n) => n.nodeType === 1); },
      get nextSibling() {
        if (!this.parentNode) return null;
        const i = this.parentNode.childNodes.indexOf(this);
        return i >= 0 && i + 1 < this.parentNode.childNodes.length ? this.parentNode.childNodes[i + 1] : null;
      },
      get previousSibling() {
        if (!this.parentNode) return null;
        const i = this.parentNode.childNodes.indexOf(this);
        return i > 0 ? this.parentNode.childNodes[i - 1] : null;
      },
      get textContent() { return this.childNodes.map((c) => c.textContent).join(''); },
      set textContent(v) { this.childNodes = []; if (v !== '') this.appendChild(mkText(v)); },
      appendChild(n) { n.parentNode = n.parentElement = el; this.childNodes.push(n); return n; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      closest() { return null; },
      matches() { return false; },
      addEventListener() {},
      removeEventListener() {},
    };
    if (text) el.appendChild(mkText(text));
    return el;
  }

  const html = mkEl('html', htmlLang ? { lang: htmlLang } : {});
  const head = mkEl('head');
  const body = mkEl('body');
  const btn = mkEl('button', {}, 'Settings');
  body.appendChild(btn);
  html.appendChild(head);
  html.appendChild(body);

  let totalNodes = 4;
  if (nodeCount > 0) {
    const labels = ['Settings', 'Save', 'Cancel', 'Search'];
    const groups = Math.ceil(nodeCount / 100);
    for (let g = 0; g < groups && totalNodes < nodeCount; g++) {
      const box = mkEl('div');
      for (let i = 0; i < 49 && totalNodes < nodeCount; i++) {
        box.appendChild(mkEl('span', {}, labels[(g + i) % labels.length]));
        totalNodes += 2;
      }
      body.appendChild(box);
      totalNodes++;
    }
  }

  class FakeMO {
    constructor(cb) { this.cb = cb; this.active = false; this.opts = null; observers.push(this); }
    observe(_t, opts) { this.active = true; this.opts = opts; }
    disconnect() { this.active = false; }
    takeRecords() { return []; }
  }

  const doc = {
    documentElement: html,
    head,
    body,
    readyState,
    hidden: false,
    title: 'Antigravity',
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, []);
      docListeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      const list = docListeners.get(ev);
      if (list) docListeners.set(ev, list.filter((f) => f !== fn));
    },
    createTreeWalker(root, what) {
      const list = [];
      const stack = [root];
      while (stack.length) {
        const n = stack.pop();
        if (what === 5 && (n.nodeType === 1 || n.nodeType === 3)) list.push(n);
        if (n.childNodes) for (let i = n.childNodes.length - 1; i >= 0; i--) stack.push(n.childNodes[i]);
      }
      let idx = 0;
      return {
        get currentNode() { return list[idx] || null; },
        nextNode() { idx++; return list[idx] || null; },
      };
    },
  };
  const win = {
    document: doc,
    navigator: { language: navLang, languages: [navLang] },
    MutationObserver: FakeMO,
    addEventListener() {},
    removeEventListener() {},
    setTimeout: () => 0,
    clearTimeout: () => {},
    Date, Object, Array, Map, Set, WeakMap, WeakSet, RegExp, Error, Math, Number, String, Boolean, JSON,
  };
  return {
    win, doc, html, body, btn, observers, totalNodes,
    fireReady() {
      doc.readyState = 'complete';
      const fns = (docListeners.get('DOMContentLoaded') || []).slice();
      docListeners.delete('DOMContentLoaded');
      for (const fn of fns) fn();
    },
  };
}

function makeTrackedDict(base) {
  const hits = { exact: 0, patterns: 0, rules: 0 };
  const dict = {};
  Object.defineProperty(dict, 'exact', { enumerable: true, get() { hits.exact++; return base.exact; } });
  Object.defineProperty(dict, 'patterns', { enumerable: true, get() { hits.patterns++; return base.patterns; } });
  Object.defineProperty(dict, 'rules', { enumerable: true, get() { hits.rules++; return base.rules; } });
  return { dict, hits };
}

test('10WH regular: native-host-i18n yield performs 0 dict reads, 0 regex compiles, 0 observers, and keeps pt-BR active & off contract intact', () => {
  for (const lang of ['zh-CN', 'ja']) {
    for (const mode of ['auto', 'on', 'off']) {
      const env = makeEnv({ htmlLang: lang });
      const tracked = makeTrackedDict(zhDict);
      const inst = runtime.mountHostI18n({ root: env.win, doc: env.doc, mode, dict: tracked.dict });
      const st = inst.getStatus();
      assert.equal(st.yielded, true);
      assert.equal(st.detectedProvider, 'native-host-i18n');
      assert.equal(st.active, false);
      assert.equal(env.observers.length, 0);
      assert.deepEqual(tracked.hits, { exact: 0, patterns: 0, rules: 0 }, `${lang}/${mode} must never read dict when yielding`);
      inst.setMode('on');
      inst.setMode('off');
      assert.deepEqual(tracked.hits, { exact: 0, patterns: 0, rules: 0 }, `${lang}/${mode} setMode while still native must remain zero-copy`);
      inst.destroy();
      assert.equal(inst.getStatus().status, 'off');
      assert.equal(env.html.getAttribute('data-ag-prism-host-i18n'), null);
    }
  }

  // Active pt-BR continues translating properly
  const ptEnv = makeEnv({ htmlLang: 'en' });
  const ptInst = runtime.mountHostI18n({ root: ptEnv.win, doc: ptEnv.doc, mode: 'on', locale: 'pt-BR', dict: ptDict });
  assert.equal(ptInst.getStatus().status, 'active');
  assert.equal(ptEnv.btn.textContent, 'Configurações');
  ptInst.destroy();
  assert.equal(ptEnv.btn.textContent, 'Settings');

  // Contract guard: builders-i18n keeps hostLocalization='off' + language='en' enabled for reverse restoration
  const i18nBuilders = createI18nChannelBuilders({
    rootDir: ROOT,
    readConfig: () => ({ ...DEFAULT_CONFIG, hostLocalization: 'off', language: 'en' }),
    detectSystemUiLocale: () => 'en-US',
    bundleCache: { getChannelMemCache: () => null, resolveChannelAssetsWithDiskCache: ({ compileFn }) => compileFn() },
  });
  assert.equal(i18nBuilders.shouldEnableHostI18n({ ...DEFAULT_CONFIG, hostLocalization: 'off', language: 'en' }), true);
});

test('10WH harsh #1: 20 concurrent native-yield windows mount fast with near-zero heap overhead', () => {
  const envs = Array.from({ length: 20 }, () => makeEnv({ htmlLang: 'zh-CN' }));
  // Warm up
  const warm = makeEnv({ htmlLang: 'zh-CN' });
  runtime.mountHostI18n({ root: warm.win, doc: warm.doc, mode: 'auto', dict: zhDict }).destroy();

  const tracked = makeTrackedDict(zhDict);
  const insts = [];
  const h0 = heapKB();
  const t0 = performance.now();
  for (const env of envs) {
    insts.push(runtime.mountHostI18n({ root: env.win, doc: env.doc, mode: 'auto', dict: tracked.dict }));
  }
  const dt = performance.now() - t0;
  const h1 = heapKB();
  assert.deepEqual(tracked.hits, { exact: 0, patterns: 0, rules: 0 });
  assert.equal(envs.reduce((sum, e) => sum + e.observers.length, 0), 0);
  assert.ok(dt < 10, `Expected 20 yielded mounts < 10ms, got ${dt.toFixed(3)}ms`);
  if (typeof globalThis.gc === 'function') {
    assert.ok(h1 - h0 < 512, `Expected 20 yielded windows heap delta < 512 KB, got ${(h1 - h0).toFixed(1)} KB`);
  }
  for (const inst of insts) inst.destroy();
});

test('10WH harsh #2: delayed hydration, yielded->active proxy upgrade (preserving __prismCodeHash), and readyState=loading defer', () => {
  // en -> late zh-CN yields cleanly and restores DOM
  const e1 = makeEnv({ htmlLang: 'en' });
  const i1 = runtime.mountHostI18n({ root: e1.win, doc: e1.doc, mode: 'auto', dict: zhDict });
  assert.equal(e1.btn.textContent, '设置');
  e1.html.setAttribute('lang', 'zh-CN');
  assert.equal(i1.getStatus().status, 'yielded');
  assert.equal(i1.getStatus().detectedProvider, 'native-host-i18n');
  assert.equal(e1.btn.textContent, 'Settings');
  i1.destroy();

  // zh-CN yielded -> lang switches to en -> setMode('auto', true) upgrades proxy in place & keeps __prismCodeHash
  const e2 = makeEnv({ htmlLang: 'zh-CN' });
  const tracked = makeTrackedDict(zhDict);
  const i2 = runtime.mountHostI18n({ root: e2.win, doc: e2.doc, mode: 'auto', dict: tracked.dict });
  i2.__prismCodeHash = 'hash-keep-123';
  assert.equal(i2.getStatus().yielded, true);
  assert.deepEqual(tracked.hits, { exact: 0, patterns: 0, rules: 0 });
  e2.html.setAttribute('lang', 'en');
  const wakeSt = i2.setMode('auto', true);
  assert.equal(wakeSt.status, 'active');
  assert.equal(e2.btn.textContent, '设置');
  assert.equal(e2.win.__agPrismHostI18n, i2);
  assert.equal(e2.win.__agPrismHostI18n.__prismCodeHash, 'hash-keep-123');
  i2.destroy();
  assert.equal(e2.btn.textContent, 'Settings');

  // External plugin yield -> explicit setMode('on') upgrades proxy immediately
  const e3 = makeEnv({ htmlLang: 'en' });
  e3.win.__antigravityZhPatchInstalled = true;
  const t3 = makeTrackedDict(zhDict);
  const i3 = runtime.mountHostI18n({ root: e3.win, doc: e3.doc, mode: 'auto', dict: t3.dict });
  assert.equal(i3.getStatus().status, 'yielded');
  assert.deepEqual(t3.hits, { exact: 0, patterns: 0, rules: 0 });
  const onSt = i3.setMode('on');
  assert.equal(onSt.status, 'active');
  assert.equal(e3.btn.textContent, '设置');
  i3.destroy();

  // readyState=loading defers engine compile until DOMContentLoaded; yields with 0 reads if native arrives first
  const e4 = makeEnv({ htmlLang: 'en', readyState: 'loading' });
  const t4 = makeTrackedDict(zhDict);
  const i4 = runtime.mountHostI18n({ root: e4.win, doc: e4.doc, mode: 'auto', dict: t4.dict });
  assert.deepEqual(t4.hits, { exact: 0, patterns: 0, rules: 0 });
  e4.html.setAttribute('lang', 'zh-CN');
  e4.fireReady();
  assert.equal(i4.getStatus().status, 'yielded');
  assert.deepEqual(t4.hits, { exact: 0, patterns: 0, rules: 0 });
  i4.destroy();
});

test('10WH harsh #3: 15,000-node DOM mount, setMode off/on roundtrip, and lossless destroy', () => {
  const env = makeEnv({ htmlLang: 'en', nodeCount: 15000 });
  assert.ok(env.totalNodes >= 14800);
  const inst = runtime.mountHostI18n({ root: env.win, doc: env.doc, mode: 'on', dict: zhDict });
  assert.equal(env.btn.textContent, '设置');
  inst.setMode('off');
  assert.equal(env.btn.textContent, 'Settings');
  inst.setMode('on');
  assert.equal(env.btn.textContent, '设置');
  inst.destroy();
  assert.equal(env.btn.textContent, 'Settings');
  assert.equal(env.observers.filter((o) => o.active).length, 0);
});

test('10WH harsh #4: 50x hot re-inject stability, malformed/frozen dicts, and post-destroy setMode safety', () => {
  const warm = makeEnv({ htmlLang: 'zh-CN' });
  runtime.mountHostI18n({ root: warm.win, doc: warm.doc, mode: 'auto', dict: zhDict }).destroy();

  const h0 = heapKB();
  for (let i = 0; i < 50; i++) {
    const e = makeEnv({ htmlLang: 'zh-CN' });
    const inst = runtime.mountHostI18n({ root: e.win, doc: e.doc, mode: 'auto', dict: zhDict });
    inst.destroy();
  }
  const h1 = heapKB();
  if (typeof globalThis.gc === 'function') {
    assert.ok(h1 - h0 < 512, `50x yielded re-inject leaked ${(h1 - h0).toFixed(1)} KB`);
  }

  for (let i = 0; i < 10; i++) {
    const e = makeEnv({ htmlLang: 'en' });
    const inst = runtime.mountHostI18n({ root: e.win, doc: e.doc, mode: 'on', dict: zhDict });
    inst.destroy();
  }
  const h2 = heapKB();
  if (typeof globalThis.gc === 'function') {
    assert.ok(h2 - h1 < 2048, `10x active re-inject leaked ${(h2 - h1).toFixed(1)} KB`);
  }

  // Malformed & frozen dicts never throw
  const badDicts = [
    null,
    undefined,
    42,
    'invalid',
    {},
    { exact: null, patterns: 'bad', rules: {} },
    { exact: ['a', 'b'], patterns: null, rules: 9 },
    Object.freeze({ exact: Object.freeze({ Settings: '设置' }), patterns: Object.freeze([]), rules: Object.freeze([]) }),
  ];
  for (let i = 0; i < badDicts.length; i++) {
    const e = makeEnv({ htmlLang: 'en' });
    const inst = runtime.mountHostI18n({ root: e.win, doc: e.doc, mode: 'on', dict: badDicts[i] });
    if (i === badDicts.length - 1) assert.equal(e.btn.textContent, '设置');
    inst.destroy();
  }

  // Post-destroy setMode on yielded handle does not resurrect
  const ye = makeEnv({ htmlLang: 'zh-CN' });
  const yi = runtime.mountHostI18n({ root: ye.win, doc: ye.doc, mode: 'auto', dict: zhDict });
  yi.destroy();
  ye.html.setAttribute('lang', 'en');
  assert.equal(yi.setMode('on').status, 'off');
  assert.equal(ye.btn.textContent, 'Settings');
});
