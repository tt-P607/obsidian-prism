// Issue #612: Home Studio quota unavailable states (disabled / localApiKey / offline / error / pending), 12-locale copy, and monochrome Retry micro-button
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const usageCore = require(path.join(ROOT, 'usage-core.js'));
const homeExpand = require(path.join(ROOT, 'src', 'runtime', 'home-studio-expand.js'));
const homeStudio = require(path.join(ROOT, 'home-studio-panel.js'));
const cdp = require(path.join(ROOT, 'cdp.js'));

function makeNode(tag, attrs = {}) {
  const attrMap = new Map(Object.entries(attrs).map(([k, v]) => [k, String(v)]));
  const listeners = new Map();
  let ownText = '';
  const node = {
    tagName: String(tag || 'div').toUpperCase(),
    children: [],
    parentElement: null,
    title: '',
    type: '',
    value: '',
    disabled: false,
    isConnected: false,
    style: {},
    get className() { return attrMap.get('class') || ''; },
    set className(v) { attrMap.set('class', String(v || '')); },
    get id() { return attrMap.get('id') || ''; },
    set id(v) { attrMap.set('id', String(v || '')); },
    get textContent() { return this.children.length ? ownText + this.children.map((c) => c.textContent).join('') : ownText; },
    set textContent(v) { ownText = String(v ?? ''); this.children = []; },
    get firstChild() { return this.children[0] || null; },
    get childElementCount() { return this.children.length; },
    get nextSibling() {
      if (!this.parentElement) return null;
      const i = this.parentElement.children.indexOf(this);
      return i >= 0 ? (this.parentElement.children[i + 1] || null) : null;
    },
    get previousSibling() {
      if (!this.parentElement) return null;
      const i = this.parentElement.children.indexOf(this);
      return i > 0 ? this.parentElement.children[i - 1] : null;
    },
    setAttribute(k, v) { attrMap.set(k, String(v)); },
    getAttribute(k) { return attrMap.has(k) ? attrMap.get(k) : null; },
    hasAttribute(k) { return attrMap.has(k); },
    removeAttribute(k) { attrMap.delete(k); },
    appendChild(child) {
      if (!child) return child;
      if (child.tagName === '#FRAGMENT') {
        for (const sub of [...child.children]) this.appendChild(sub);
        child.children.length = 0;
        return child;
      }
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      this.children.push(child);
      setConnected(child, this.isConnected);
      return child;
    },
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentElement) child.parentElement.removeChild(child);
      const i = this.children.indexOf(ref);
      child.parentElement = this;
      if (i >= 0) this.children.splice(i, 0, child);
      else this.children.push(child);
      setConnected(child, this.isConnected);
      return child;
    },
    removeChild(child) {
      const i = this.children.indexOf(child);
      if (i >= 0) {
        this.children.splice(i, 1);
        child.parentElement = null;
        setConnected(child, false);
      }
      return child;
    },
    replaceChildren(...items) {
      for (const c of [...this.children]) this.removeChild(c);
      for (const it of items) this.appendChild(it);
    },
    remove() { if (this.parentElement) this.parentElement.removeChild(this); },
    contains(target) {
      for (let cur = target; cur; cur = cur.parentElement) if (cur === this) return true;
      return false;
    },
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    dispatchEvent(ev) {
      const e = ev || { type: 'click' };
      e.target ||= this;
      e.currentTarget ||= this;
      for (const fn of listeners.get(e.type) || []) fn(e);
    },
    click() { this.dispatchEvent({ type: 'click', isTrusted: true }); },
    matches(sel) {
      for (const part of String(sel || '').split(',')) {
        const s = part.trim();
        if (!s) continue;
        if (s.startsWith('#')) { if (this.id === s.slice(1)) return true; }
        else if (s.startsWith('.')) { if (this.className.split(/\s+/).includes(s.slice(1))) return true; }
        else {
          const m = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (m) {
            if (m[2] === undefined ? this.hasAttribute(m[1]) : this.getAttribute(m[1]) === m[2]) return true;
          } else if (/^[a-z][a-z0-9-]*$/i.test(s) && this.tagName === s.toUpperCase()) return true;
        }
      }
      return false;
    },
    closest(sel) {
      for (let cur = this; cur; cur = cur.parentElement) if (cur.matches?.(sel)) return cur;
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children) {
          if (c.matches(sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    },
    querySelector(sel) {
      const parts = String(sel || '').trim().split(/\s+/);
      if (parts.length > 1) {
        let cur = this;
        for (const p of parts) {
          cur = cur?.querySelector?.(p);
          if (!cur) return null;
        }
        return cur;
      }
      return this.querySelectorAll(sel)[0] || null;
    },
  };
  return node;
}

function setConnected(node, connected) {
  node.isConnected = !!connected;
  for (const c of node.children || []) setConnected(c, connected);
}

function createQuotaTestEnv({ lang = 'zh-CN', htmlAttrs = {}, getMetricsImpl = null, omitBridge = false } = {}) {
  const html = makeNode('html', htmlAttrs);
  html.isConnected = true;
  const head = makeNode('head');
  const body = makeNode('body');
  const home = makeNode('div', { class: 'agy-home' });
  const greeting = makeNode('div', { 'data-testid': 'home-greeting' });
  home.appendChild(greeting);
  body.appendChild(home);
  html.appendChild(head);
  html.appendChild(body);

  const doc = {
    documentElement: html,
    head,
    body,
    title: 'obsidian-prism',
    activeElement: null,
    createElement: (t) => makeNode(t),
    createElementNS: (_ns, t) => makeNode(t),
    createDocumentFragment: () => makeNode('#FRAGMENT'),
    getElementById: (id) => html.querySelector(`#${id}`),
    querySelector: (s) => html.querySelector(s),
    querySelectorAll: (s) => html.querySelectorAll(s),
  };

  const store = new Map([[homeExpand.EXPAND_STORAGE_KEY, '1']]);
  const ls = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };

  const calls = [];
  let intervalCalls = 0;
  const fakeWin = {
    document: doc,
    location: { href: 'vscode-file://vscode-app/index.html' },
    setInterval: () => { intervalCalls += 1; return intervalCalls; },
    clearInterval: () => {},
  };
  if (!omitBridge) {
    fakeWin.__agPrismMetricsBridge = {
      getMetrics: async (req) => {
        calls.push(req);
        return getMetricsImpl ? getMetricsImpl(req, calls.length) : { connection: 'live', groups: [] };
      },
    };
  }

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevLs = globalThis.localStorage;
  globalThis.document = doc;
  globalThis.window = fakeWin;
  globalThis.localStorage = ls;

  const ctl = homeStudio.createHomeStudioPanelController({
    usageCore,
    isDestroyed: () => false,
    getHomeLayout: () => 'studio',
    getLang: () => lang,
    uiText: () => ({}),
    getDisplayName: () => 'Dev',
    ensureHooks: () => null,
    canMountRealCanvas: () => false,
    setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
    runGuardedMut: (fn) => fn(),
  });

  const restore = () => {
    ctl.dispose();
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevLs === undefined) delete globalThis.localStorage; else globalThis.localStorage = prevLs;
  };

  return { ctl, doc, html, home, fakeWin, calls, getIntervalCalls: () => intervalCalls, restore };
}

test('Issue #612: all 12 locales carry plain-language quota status strings & Retry label with 0 CJK in non-CJK and 0 developer jargon', () => {
  const ALL_12 = ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR', 'ru'];
  const NON_CJK = new Set(['en', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR', 'ru']);
  const CJK_RE = /[\u4e00-\u9fff\u3040-\u30ff]/;
  const JARGON_RE = /\b(?:daemon|cdp|rpc|getuserstatus|renderer_ls_unavailable|telemetrymodule|localhost)\b/i;

  for (const loc of ALL_12) {
    const entry = homeExpand.EXPAND_I18N[loc];
    assert.ok(entry, `Missing EXPAND_I18N locale ${loc}`);
    for (const key of ['disabled', 'localApiKey', 'offline', 'error', 'retry', 'loading', 'empty']) {
      const val = entry[key];
      assert.equal(typeof val, 'string', `Missing ${loc}.${key}`);
      assert.ok(val.trim().length > 0, `Empty ${loc}.${key}`);
      if (NON_CJK.has(loc)) {
        assert.equal(CJK_RE.test(val), false, `Non-CJK locale ${loc}.${key} leaked CJK: ${val}`);
      }
      assert.equal(JARGON_RE.test(val), false, `User-facing copy ${loc}.${key} must avoid developer jargon: ${val}`);
    }
  }
});

test('Issue #612: expanded Overview right pane & Quotas tab distinguish pending, disabled, localApiKey, offline, error, and empty consistently', async () => {
  const zh = homeExpand.getExpandStrings('zh-CN');

  // 1) Pending: genuine first snapshot wait shows loading copy with NO Retry button
  {
    let resolveFirst;
    const h = createQuotaTestEnv({
      getMetricsImpl: () => new Promise((res) => { resolveFirst = res; }),
    });
    try {
      h.ctl.renderHomePanel(true);
      const pendingProm = h.ctl.refreshLiveTelemetrySnapshot(true);
      const emptySide = h.home.querySelector('.ag-cs-hs-side .ag-cs-hs-empty');
      assert.ok(emptySide, 'Expanded side pane must render empty/loading container');
      assert.equal(emptySide.getAttribute('data-quota-state'), 'pending');
      assert.equal(emptySide.textContent, zh.loading);
      assert.equal(h.home.querySelector('[data-ag-hs-retry]'), null, 'Initial pending state must not show Retry button');

      // Quotas tab matches pending state
      h.home.querySelector('[data-tab="quotas"]').click();
      const emptyTab = h.home.querySelector('.ag-cs-quota-wrap .ag-cs-hs-empty');
      assert.equal(emptyTab?.getAttribute('data-quota-state'), 'pending');
      assert.equal(emptyTab?.textContent, zh.loading);

      // Resolve with empty live response -> transitions to genuine empty state
      await new Promise((r) => setTimeout(r, 10));
      resolveFirst({ connection: 'live', quotaContext: 'local:acct1', groups: [] });
      await pendingProm;
      assert.equal(h.home.querySelector('.ag-cs-quota-wrap .ag-cs-hs-empty')?.getAttribute('data-quota-state'), 'empty');
      assert.equal(h.home.querySelector('.ag-cs-quota-wrap .ag-cs-hs-empty')?.textContent, zh.empty);
      assert.equal(h.home.querySelector('[data-ag-hs-retry]'), null);
    } finally {
      h.restore();
    }
  }

  // 2) Disabled: data-ag-cs-telemetry="off" and backend { connection: 'disabled' } both render disabled copy without Retry
  for (const scenario of [
    { name: 'attr-off', htmlAttrs: { 'data-ag-cs-telemetry': 'off' }, resp: { connection: 'live', groups: [] } },
    { name: 'backend-disabled', htmlAttrs: {}, resp: { connection: 'disabled', speed: null, groups: [] } },
  ]) {
    const h = createQuotaTestEnv({
      htmlAttrs: scenario.htmlAttrs,
      getMetricsImpl: async () => scenario.resp,
    });
    try {
      h.ctl.renderHomePanel(true);
      await h.ctl.refreshLiveTelemetrySnapshot(true);
      const sideBox = h.home.querySelector('.ag-cs-hs-side .ag-cs-hs-empty');
      assert.equal(sideBox?.getAttribute('data-quota-state'), 'disabled', `${scenario.name}: expanded side must report disabled`);
      assert.equal(sideBox?.textContent, zh.disabled);
      assert.equal(h.home.querySelector('[data-ag-hs-retry]'), null, `${scenario.name}: disabled state must not render Retry`);

      h.home.querySelector('[data-tab="quotas"]').click();
      const tabBox = h.home.querySelector('.ag-cs-quota-wrap .ag-cs-hs-empty');
      assert.equal(tabBox?.getAttribute('data-quota-state'), 'disabled', `${scenario.name}: Quotas tab must match disabled state`);
      assert.equal(tabBox?.textContent, zh.disabled);
    } finally {
      h.restore();
    }
  }

  // 3) Local Gemini API key: both expanded right pane AND Quotas tab surface local API key copy without Retry
  {
    const h = createQuotaTestEnv({
      lang: 'en',
      getMetricsImpl: async () => ({ connection: 'live', isUsingLocalGeminiApiKey: true, groups: [] }),
    });
    try {
      h.ctl.renderHomePanel(true);
      await h.ctl.refreshLiveTelemetrySnapshot(true);
      const sideBox = h.home.querySelector('.ag-cs-hs-side .ag-cs-hs-empty');
      assert.equal(sideBox?.getAttribute('data-quota-state'), 'local-api-key');
      assert.equal(sideBox?.textContent, homeExpand.getExpandStrings('en').localApiKey);
      assert.equal(h.home.querySelector('[data-ag-hs-retry]'), null);

      h.home.querySelector('[data-tab="quotas"]').click();
      const apiNote = h.home.querySelector('.ag-cs-quota-apikey-note');
      assert.ok(apiNote, 'Quotas tab must preserve .ag-cs-quota-apikey-note');
      assert.equal(apiNote.getAttribute('data-local-api-key'), '1');
      assert.equal(apiNote.getAttribute('data-quota-state'), 'local-api-key');
    } finally {
      h.restore();
    }
  }

  // 4) Offline (backend connection:'offline' AND missing bridge): plain-language offline copy + Retry micro-button, zero raw error leakage
  for (const omitBridge of [false, true]) {
    const h = createQuotaTestEnv({
      omitBridge,
      getMetricsImpl: async () => ({ connection: 'offline', error: 'Metrics unavailable', speed: null, groups: [] }),
    });
    try {
      h.ctl.renderHomePanel(true);
      await h.ctl.refreshLiveTelemetrySnapshot(true);
      const sideBox = h.home.querySelector('.ag-cs-hs-side .ag-cs-hs-empty');
      assert.equal(sideBox?.getAttribute('data-quota-state'), 'offline');
      assert.equal(sideBox?.querySelector('.ag-cs-hs-empty-msg')?.textContent, zh.offline);
      assert.equal(sideBox?.textContent.includes('Metrics unavailable'), false, 'Must not leak raw backend error text');
      const retryBtn = sideBox?.querySelector('[data-ag-hs-retry="1"]');
      assert.ok(retryBtn, 'Offline state must render Retry micro-button');
      assert.equal(retryBtn.textContent, zh.retry);
      assert.equal(retryBtn.disabled, false);

      h.home.querySelector('[data-tab="quotas"]').click();
      const tabBox = h.home.querySelector('.ag-cs-quota-wrap .ag-cs-hs-empty');
      assert.equal(tabBox?.getAttribute('data-quota-state'), 'offline');
      assert.ok(tabBox?.querySelector('[data-ag-hs-retry="1"]'), 'Quotas tab offline state must also render Retry micro-button');
    } finally {
      h.restore();
    }
  }

  // 5) Error (quotaError or null/rejected response): plain-language error copy + Retry micro-button, zero raw code leakage
  {
    const h = createQuotaTestEnv({
      getMetricsImpl: async () => ({ connection: 'live', quotaContext: 'local:acct1', groups: [], quotaError: 'renderer_ls_unavailable' }),
    });
    try {
      h.ctl.renderHomePanel(true);
      await h.ctl.refreshLiveTelemetrySnapshot(true);
      const sideBox = h.home.querySelector('.ag-cs-hs-side .ag-cs-hs-empty');
      assert.equal(sideBox?.getAttribute('data-quota-state'), 'error');
      assert.equal(sideBox?.querySelector('.ag-cs-hs-empty-msg')?.textContent, zh.error);
      assert.equal(sideBox?.textContent.includes('renderer_ls_unavailable'), false, 'Must not leak internal RPC error code');
      assert.ok(sideBox?.querySelector('[data-ag-hs-retry="1"]'));
    } finally {
      h.restore();
    }
  }
});

test('Issue #612: Retry micro-button triggers single forced getMetrics, blocks rapid double-clicks & untrusted events, recovers cleanly, and adds 0 background polling', async () => {
  let mode = 'offline';
  let releaseRetry = null;
  const healthyGroup = {
    id: 'gemini',
    name: 'Gemini',
    windows: { '5h': { remainingFraction: 0.85, resetAt: Date.now() + 3600_000 } },
  };
  const h = createQuotaTestEnv({
    getMetricsImpl: () => {
      if (mode === 'offline') return Promise.resolve({ connection: 'offline', error: 'down', groups: [] });
      if (mode === 'hold-fail') return new Promise((res) => { releaseRetry = () => res({ connection: 'offline', error: 'still down', groups: [] }); });
      return Promise.resolve({ connection: 'live', quotaContext: 'local:acct1', groups: [healthyGroup] });
    },
  });

  try {
    h.ctl.renderHomePanel(true);
    await h.ctl.refreshLiveTelemetrySnapshot(true);
    assert.equal(h.calls.length, 1);

    // Untrusted synthetic click must be ignored
    const retryBtn0 = h.home.querySelector('[data-ag-hs-retry="1"]');
    assert.ok(retryBtn0);
    retryBtn0.dispatchEvent({ type: 'click', isTrusted: false });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(h.calls.length, 1, 'Untrusted click must not invoke getMetrics');

    // Trusted click triggers exactly ONE forced fetch with exact payload
    mode = 'hold-fail';
    retryBtn0.click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.calls.length, 2, 'First Retry click must trigger one forced getMetrics call');
    assert.deepEqual(h.calls[1], {
      conversationId: null,
      force: true,
      quotaRefresh: true,
      selectLatest: false,
    });

    // While in-flight: keeps offline state (never regresses to first-snapshot "waiting..."), button is disabled, 2nd click blocked
    const busyBox = h.home.querySelector('.ag-cs-hs-side .ag-cs-hs-empty');
    assert.equal(busyBox?.getAttribute('data-quota-state'), 'offline');
    const busyBtn = busyBox?.querySelector('[data-ag-hs-retry="1"]');
    assert.equal(busyBtn?.disabled, true);
    assert.equal(busyBtn?.getAttribute('data-quota-retrying'), '1');
    busyBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.calls.length, 2, 'In-flight Retry click must be debounced');

    // Finish retry with another failure -> enters anti-spam cooldown (disabled + data-retry-cooldown="1"), rapid clicks blocked
    releaseRetry();
    await new Promise((r) => setTimeout(r, 20));
    const coolBtn = h.home.querySelector('[data-ag-hs-retry="1"]');
    assert.ok(coolBtn);
    assert.equal(coolBtn.disabled, true, 'Failed retry must enter anti-spam cooldown');
    assert.equal(coolBtn.getAttribute('data-retry-cooldown'), '1');
    coolBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.calls.length, 2, 'Rapid click during cooldown must not fire extra getMetrics');

    // After cooldown clears (simulated via clearQuota + fresh offline), Retry succeeds and renders live quota pools
    h.ctl.clearQuota();
    mode = 'offline';
    await h.ctl.refreshLiveTelemetrySnapshot(true);
    assert.equal(h.calls.length, 3);
    mode = 'healthy';
    h.home.querySelector('[data-ag-hs-retry="1"]').click();
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(h.calls.length, 4);
    assert.equal(h.home.querySelectorAll('.ag-cs-hs-pool').length, 1, 'Successful retry must render live quota pools');
    assert.equal(h.home.querySelector('[data-ag-hs-retry="1"]'), null, 'Healthy pools must clear empty/retry box');

    // Risk #0 guard: strictly zero setInterval background polling
    assert.equal(h.getIntervalCalls(), 0, 'Must never register any background setInterval polling');
  } finally {
    h.restore();
  }
});

test('Issue #612: Ch12 homeStudio stays well below 104 KiB (and <= 86,016 B across all 12 locales + auto) with 0 Ch1 growth', () => {
  assert.equal(cdp.RUNTIME_PARTS.includes('home-studio-panel.js'), false, 'Ch1 must never bundle home-studio-panel.js');
  assert.equal(cdp.RUNTIME_PARTS.includes('src/runtime/home-studio-expand.js'), false, 'Ch1 must never bundle home-studio-expand.js');
  const panelBytes = fs.statSync(path.join(ROOT, 'home-studio-panel.js')).size;
  assert.ok(panelBytes < 59000, `home-studio-panel.js must stay < 59,000 B (got ${panelBytes} B)`);
  for (const loc of ['auto', 'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR', 'ru']) {
    const expr = cdp.buildHomeStudioChannelExpression({ ...cdp.DEFAULT_CONFIG, homeLayout: 'studio', language: loc }, { noDiskCache: true });
    const bytes = Buffer.byteLength(expr, 'utf8');
    assert.ok(bytes > 0 && bytes <= 86016, `Ch12 homeStudio (${loc}) must be <= 86,016 B (got ${bytes} B)`);
  }
});
