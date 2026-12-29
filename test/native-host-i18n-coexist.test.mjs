import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const hostI18nRuntime = require(path.join(ROOT, 'vendor', 'host-i18n', 'host-i18n-runtime.js'));
const hostI18nDetect = require(path.join(ROOT, 'vendor', 'host-i18n', 'host-i18n-detect.js'));
const { buildPageHealthProbeExpression } = require(path.join(ROOT, 'src', 'channels', 'channel-health-probe.cjs'));
const { createI18nChannelBuilders } = require(path.join(ROOT, 'src', 'channels', 'builders-i18n.cjs'));
const { DEFAULT_CONFIG } = require(path.join(ROOT, 'src', 'config', 'schema.cjs'));
const { planChannelsForHeal } = await import('../src/daemon/session-heal-channels.mjs');
const { applySinglePersistentChannel } = await import('../src/daemon/channel-sync-engine.mjs');

function createDomStub({
  htmlLang = 'en',
  navLang = 'zh-CN',
  chromeUiLang = '',
  fiberProvider = null,
  butterBar = false,
  prismOwnedLang = false,
} = {}) {
  const listeners = new Map();
  const observers = [];
  const docAttrs = new Map();
  if (htmlLang !== null && htmlLang !== undefined) docAttrs.set('lang', htmlLang);
  if (prismOwnedLang) docAttrs.set('data-ag-prism-lang-owned', '1');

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

  function mkEl(tag, { id = '', attrs = {}, text = '' } = {}) {
    const attrMap = new Map(Object.entries(attrs));
    const el = {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      id,
      parentElement: null,
      parentNode: null,
      childNodes: [],
      isConnected: true,
      style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
      className: '',
      classList: {
        _set: new Set(),
        contains(c) { return this._set.has(c); },
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        toggle(c, f) { const on = f === undefined ? !this._set.has(c) : Boolean(f); if (on) this._set.add(c); else this._set.delete(c); return on; },
      },
      getAttribute(k) { return attrMap.has(k) ? attrMap.get(k) : null; },
      hasAttribute(k) { return attrMap.has(k); },
      setAttribute(k, v) { attrMap.set(k, String(v)); },
      removeAttribute(k) { attrMap.delete(k); },
      get lang() { return attrMap.get('lang') || ''; },
      set lang(v) { attrMap.set('lang', String(v)); },
      get firstChild() { return this.childNodes[0] || null; },
      get firstElementChild() { return this.childNodes.find((c) => c.nodeType === 1) || null; },
      get childElementCount() { return this.childNodes.filter((c) => c.nodeType === 1).length; },
      get children() { return this.childNodes.filter((c) => c.nodeType === 1); },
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
      set textContent(v) { this.childNodes = []; if (v !== '') this.append(mkText(v)); },
      append(...nodes) {
        for (const n of nodes) {
          n.parentNode = this;
          n.parentElement = this;
          this.childNodes.push(n);
        }
      },
      appendChild(n) { this.append(n); return n; },
      removeChild(n) { this.childNodes = this.childNodes.filter((c) => c !== n); n.parentNode = n.parentElement = null; return n; },
      remove() { if (this.parentNode) this.parentNode.removeChild(this); },
      contains(target) {
        let cur = target;
        while (cur) { if (cur === this) return true; cur = cur.parentNode; }
        return false;
      },
      closest() { return null; },
      matches() { return false; },
      querySelector(sel) {
        if (sel === '[data-testid="auto-locale-butter-bar"]') {
          return findRec(this, (n) => n.nodeType === 1 && n.getAttribute('data-testid') === 'auto-locale-butter-bar');
        }
        return null;
      },
      querySelectorAll() { return []; },
      addEventListener() {},
      removeEventListener() {},
    };
    if (text) el.append(mkText(text));
    return el;
  }

  function findRec(node, pred) {
    if (pred(node)) return node;
    for (const c of node.childNodes || []) {
      const hit = findRec(c, pred);
      if (hit) return hit;
    }
    return null;
  }

  const documentElement = mkEl('html');
  for (const [k, v] of docAttrs) documentElement.setAttribute(k, v);
  const origSetAttr = documentElement.setAttribute.bind(documentElement);
  const origRemAttr = documentElement.removeAttribute.bind(documentElement);
  const notifyAttr = (name) => {
    for (const obs of observers) {
      if (obs.active && obs.opts?.attributes && (!obs.opts.attributeFilter || obs.opts.attributeFilter.includes(name))) {
        obs.cb([{ type: 'attributes', attributeName: name, target: documentElement }]);
      }
    }
  };
  documentElement.setAttribute = (k, v) => { origSetAttr(k, v); notifyAttr(k); };
  documentElement.removeAttribute = (k) => { origRemAttr(k); notifyAttr(k); };

  const head = mkEl('head');
  const body = mkEl('body');
  const rootEl = mkEl('div', { id: 'root' });
  if (fiberProvider) {
    rootEl.__reactContainer$test = {
      child: {
        child: {
          memoizedProps: { value: fiberProvider },
        },
      },
    };
  }
  body.append(rootEl);
  if (butterBar) body.append(mkEl('div', { attrs: { 'data-testid': 'auto-locale-butter-bar' } }));
  documentElement.append(head, body);

  class FakeMO {
    constructor(cb) { this.cb = cb; this.active = false; this.opts = null; observers.push(this); }
    observe(_t, opts) { this.active = true; this.opts = opts; }
    disconnect() { this.active = false; }
    takeRecords() { return []; }
  }

  const ls = new Map();
  const doc = {
    documentElement,
    head,
    body,
    readyState: 'complete',
    hidden: false,
    title: 'Antigravity',
    createElement: (t) => mkEl(t),
    createTextNode: (t) => mkText(t),
    getElementById: (id) => findRec(documentElement, (n) => n.nodeType === 1 && n.id === id),
    querySelector: (s) => documentElement.querySelector(s),
    querySelectorAll: (s) => documentElement.querySelectorAll(s),
    addEventListener: (ev, fn) => { const arr = listeners.get(ev) || []; arr.push(fn); listeners.set(ev, arr); },
    removeEventListener: () => {},
    hasFocus: () => true,
  };
  const win = {
    document: doc,
    location: { href: 'https://antigravity.local/', protocol: 'https:', hostname: 'antigravity.local' },
    navigator: { language: navLang, languages: [navLang] },
    MutationObserver: FakeMO,
    localStorage: {
      getItem: (k) => (ls.has(k) ? ls.get(k) : null),
      setItem: (k, v) => ls.set(k, String(v)),
      removeItem: (k) => ls.delete(k),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    performance: { now: () => 100 },
    Date,
    Object,
    Array,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Promise,
    JSON,
    Math,
    Number,
    String,
    Boolean,
    RegExp,
    Error,
  };
  if (chromeUiLang) {
    win.chrome = { i18n: { getUILanguage: () => chromeUiLang } };
  }
  return { win, doc, rootEl, body, documentElement, observers, mkEl, FakeMO };
}

test('un-enrolled static html[lang="en"] with i18nProvider.enabled=false does NOT falsely yield Ch4', () => {
  const env = createDomStub({
    htmlLang: 'en',
    navLang: 'zh-CN',
    fiberProvider: { enabled: false, locale: 'en', supportedLocales: ['en', 'zh-CN'] },
  });
  const btn = env.mkEl('button', { text: 'Settings' });
  env.body.append(btn);
  const inst = hostI18nRuntime.mountHostI18n({
    root: env.win,
    doc: env.doc,
    mode: 'auto',
    nowFn: () => 100,
    perfNowFn: () => 100,
    dict: { exact: { Settings: '设置' }, patterns: [] },
  });
  try {
    assert.equal(inst.getStatus().active, true);
    assert.equal(inst.getStatus().yielded, false);
    assert.equal(inst.getStatus().detectedProvider, null);
    assert.equal(btn.textContent, '设置');
  } finally {
    inst.destroy();
  }
});

test('enrolled i18nProvider.enabled=true yields Ch4 across auto, on, and off (including official en)', () => {
  for (const locale of ['en', 'zh-CN', 'ja']) {
    for (const mode of ['auto', 'on', 'off']) {
      const env = createDomStub({
        htmlLang: locale,
        navLang: 'zh-CN',
        fiberProvider: { enabled: true, locale, supportedLocales: ['en', 'zh-CN', 'ja'] },
      });
      const text = locale === 'zh-CN' ? '设置' : 'Settings';
      const btn = env.mkEl('button', { text });
      env.body.append(btn);
      const inst = hostI18nRuntime.mountHostI18n({
        root: env.win,
        doc: env.doc,
        mode,
        dict: { exact: { Settings: '设置' }, patterns: [] },
      });
      try {
        assert.equal(inst.getStatus().yielded, true, `${locale}/${mode}`);
        assert.equal(inst.getStatus().detectedProvider, 'native-host-i18n', `${locale}/${mode}`);
        assert.equal(inst.getStatus().active, false, `${locale}/${mode}`);
        assert.equal(btn.textContent, text, `${locale}/${mode} must never hijack or reverse official UI`);
        assert.equal(env.observers.length, 0, `${locale}/${mode} must attach 0 observers`);
      } finally {
        inst.destroy();
      }
    }
  }
});

test('chrome.i18n non-English yields, ownedLang is forwarded to L1, and data-ag-prism-lang-owned tracks tr/vi/pt-BR ownership', () => {
  const det = hostI18nDetect.createHostI18nDetect(
    /[a-zA-Z]/,
    /[\u4e00-\u9fa5]/,
    Object.prototype.hasOwnProperty,
    (v) => typeof v === 'function',
    (s) => Object.fromEntries(s.split('|').map((k) => [k, 1])),
    (el, k) => el.getAttribute(k),
    (el, k) => el.hasAttribute(k),
    (el) => el.getAttribute('data-testid'),
    () => [],
    (el) => el.tagName,
    () => false,
    () => false,
    () => false,
    () => false
  );
  const detectExternal = det[4];

  const envChrome = createDomStub({ htmlLang: 'en', chromeUiLang: 'ja' });
  const chromeRes = detectExternal(envChrome.win, envChrome.doc, {});
  assert.equal(chromeRes.detected, true);
  assert.equal(chromeRes.provider, 'native-host-i18n');

  const envOwned = createDomStub({ htmlLang: 'tr' });
  const ownedRes = detectExternal(envOwned.win, envOwned.doc, { ownedLang: 'tr' });
  assert.equal(ownedRes.detected, false, 'detectExternalLocalization must forward ownedLang to L1');

  const envTr = createDomStub({ htmlLang: 'en' });
  const inst = hostI18nRuntime.mountHostI18n({
    root: envTr.win,
    doc: envTr.doc,
    mode: 'auto',
    locale: 'tr',
    dict: { exact: { Settings: 'Ayarlar' }, patterns: [] },
  });
  assert.equal(envTr.documentElement.getAttribute('lang'), 'tr');
  assert.equal(envTr.documentElement.getAttribute('data-ag-prism-lang-owned'), '1');
  inst.destroy();
  assert.equal(envTr.documentElement.getAttribute('lang'), 'en');
  assert.equal(envTr.documentElement.getAttribute('data-ag-prism-lang-owned'), null);
});

test('channel-health-probe reports nativeHostI18nActive accurately and never triggers on static en or owned lang', () => {
  const expr = buildPageHealthProbeExpression([{ probeExpr: 'hasHostI18n: false' }]);
  const evalProbe = (opts) => {
    const env = createDomStub(opts);
    if (opts.nativeAttr) env.documentElement.setAttribute('data-ag-native-i18n', opts.nativeAttr);
    return vm.runInNewContext(expr, {
      window: env.win,
      document: env.doc,
      location: env.win.location,
    });
  };
  assert.equal(evalProbe({ htmlLang: 'en' }).nativeHostI18nActive, false);
  assert.equal(evalProbe({ htmlLang: 'tr', prismOwnedLang: true }).nativeHostI18nActive, false);
  assert.equal(evalProbe({ htmlLang: 'zh-CN' }).nativeHostI18nActive, true);
  assert.equal(evalProbe({ htmlLang: 'en', nativeAttr: 'en' }).nativeHostI18nActive, true);
  assert.equal(evalProbe({ htmlLang: 'en', chromeUiLang: 'ko' }).nativeHostI18nActive, true);
  assert.equal(evalProbe({ htmlLang: 'en', butterBar: true }).nativeHostI18nActive, true);
});

test('builders-i18n reuses yielded native-host-i18n in off mode and keeps Ch4.5 swarmI18n independent', () => {
  const i18nBuilders = createI18nChannelBuilders({
    rootDir: ROOT,
    readConfig: () => ({ ...DEFAULT_CONFIG, hostLocalization: 'auto', language: 'zh-CN' }),
    detectSystemUiLocale: () => 'zh-CN',
    bundleCache: {
      getChannelMemCache: () => null,
      resolveChannelAssetsWithDiskCache: ({ compileFn }) => compileFn(),
    },
  });
  assert.equal(i18nBuilders.shouldEnableSwarmI18n({ ...DEFAULT_CONFIG, hostLocalization: 'auto', language: 'zh-CN' }), true);
  assert.equal(i18nBuilders.shouldEnableSwarmI18n({ ...DEFAULT_CONFIG, hostLocalization: 'on', language: 'zh-CN' }), true);
  assert.equal(i18nBuilders.shouldEnableSwarmI18n({ ...DEFAULT_CONFIG, hostLocalization: 'off', language: 'zh-CN' }), false);

  const offExpr = i18nBuilders.buildHostI18nExpression({ ...DEFAULT_CONFIG, hostLocalization: 'off', language: 'zh-CN' });
  const hashMatch = offExpr.match(/const targetHash = ("[^"]+");/);
  assert.ok(hashMatch, 'buildHostI18nExpression must emit targetHash');
  const codeHash = JSON.parse(hashMatch[1]);

  let destroyed = 0;
  const env = createDomStub({ htmlLang: 'zh-CN' });
  env.win.location = { href: 'http://127.0.0.1:5173/', protocol: 'http:', hostname: '127.0.0.1' };
  env.body.classList.add('theme-standalone');
  env.win.__agPrism = { getState: () => ({ cfg: { hostLocalization: 'off', language: 'zh-CN' } }) };
  env.win.__agPrismHostI18n = {
    __prismCodeHash: codeHash,
    getStatus: () => ({ active: false, mode: 'off', status: 'yielded', detectedProvider: 'native-host-i18n', yielded: true }),
    destroy() { destroyed++; },
  };
  const res = vm.runInNewContext(offExpr, { window: env.win, document: env.doc, navigator: env.win.navigator, location: env.win.location });
  assert.equal(res.ok, true);
  assert.equal(res.reused, true);
  assert.equal(res.detectedProvider, 'native-host-i18n');
  assert.equal(destroyed, 0);
});

test('daemon skips Ch4 hostI18n when nativeHostI18nActive is true and clears skip flag on fallback', async () => {
  const hostSpec = { id: 'hostI18n', tier: 'i18n', fields: { scriptField: 'hostI18nScriptId', mountedField: 'hostI18nMounted' } };
  const orch = {
    isChannelEnabled: () => true,
    hasChannelFile: () => true,
    getChannelCfgSig: () => 'auto:zh-CN',
    getChannelExpr: () => '',
    buildChannelExpr: () => '',
    swarmManager: { getMainFrameIsolatedContextIds: () => [] },
  };
  const entry = { session: { closed: false, evaluate: async () => { throw new Error('must not send Ch4 payload'); } } };
  const cfg = { ...DEFAULT_CONFIG, hostLocalization: 'off', language: 'zh-CN' };

  const planNative = planChannelsForHeal(orch, entry, cfg, { nativeHostI18nActive: true }, 1000);
  assert.equal(entry.nativeHostI18nActive, true);
  assert.equal(entry.hostI18nSkippedByNativeI18n, true);
  assert.equal(entry.hostI18nSkippedByLiveCfg, true);
  const hiItem = planNative.items.find((it) => it.spec.id === 'hostI18n');
  assert.equal(hiItem.needsHeal, false);
  assert.equal(planNative.hostI18nMeta.shouldPauseIso, false);

  await applySinglePersistentChannel(orch, entry, hostSpec, () => cfg);

  const planNonNative = planChannelsForHeal(orch, entry, cfg, { nativeHostI18nActive: false }, 2000);
  assert.equal(entry.nativeHostI18nActive, false);
  assert.equal(entry.hostI18nSkippedByNativeI18n, false);
  assert.equal(entry.hostI18nSkippedByLiveCfg, false);
  assert.equal(planNonNative.items.find((it) => it.spec.id === 'hostI18n').needsHeal, true);
});

test('ui-runtime auto language follows official native locale live and ignores un-enrolled static html[lang="en"]', () => {
  const uiSrc = fs.readFileSync(path.join(ROOT, 'ui-runtime.js'), 'utf8');
  const env = createDomStub({
    htmlLang: 'en',
    navLang: 'zh-CN',
    fiberProvider: { enabled: false, locale: 'en', supportedLocales: ['en', 'zh-CN'] },
  });
  const ctx = vm.createContext({
    window: env.win,
    globalThis: env.win,
    document: env.doc,
    navigator: env.win.navigator,
    localStorage: env.win.localStorage,
    MutationObserver: env.FakeMO,
    setTimeout: env.win.setTimeout,
    clearTimeout: env.win.clearTimeout,
    setInterval: env.win.setInterval,
    clearInterval: env.win.clearInterval,
    requestAnimationFrame: env.win.requestAnimationFrame,
    cancelAnimationFrame: env.win.cancelAnimationFrame,
    performance: env.win.performance,
    Date,
    Object,
    Array,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Promise,
    JSON,
    Math,
    Number,
    String,
    Boolean,
    RegExp,
    Error,
    console,
  });
  vm.runInContext(uiSrc, ctx);
  const api = env.win.__agCsUiMain({ ...DEFAULT_CONFIG, language: 'auto', telemetryModule: 'off', effortSliderModule: 'off' });
  try {
    assert.equal(env.documentElement.getAttribute('data-ag-native-i18n'), null);
    assert.equal(env.documentElement.getAttribute('data-ag-cs-lang'), 'zh-CN');

    env.documentElement.setAttribute('lang', 'ja');
    assert.equal(env.documentElement.getAttribute('data-ag-native-i18n'), 'ja');
    assert.equal(env.documentElement.getAttribute('data-ag-cs-lang'), 'ja');

    env.rootEl.__reactContainer$test.child.child.memoizedProps.value = {
      enabled: true,
      locale: 'en',
      supportedLocales: ['en', 'zh-CN', 'ja'],
    };
    env.documentElement.setAttribute('lang', 'en');
    assert.equal(env.documentElement.getAttribute('data-ag-native-i18n'), 'en');
    assert.equal(env.documentElement.getAttribute('data-ag-cs-lang'), 'en');

    env.rootEl.__reactContainer$test.child.child.memoizedProps.value = {
      enabled: false,
      locale: 'en',
      supportedLocales: ['en', 'zh-CN', 'ja'],
    };
    env.documentElement.setAttribute('lang', 'en');
    assert.equal(env.documentElement.getAttribute('data-ag-native-i18n'), null);
    assert.equal(env.documentElement.getAttribute('data-ag-cs-lang'), 'zh-CN');
  } finally {
    api?.destroy?.();
  }
});
