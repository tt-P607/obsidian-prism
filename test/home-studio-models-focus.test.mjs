import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');

const usageCore = require(path.join(ROOT, 'usage-core.js'));
const homeStudioPanel = require(path.join(ROOT, 'home-studio-panel.js'));
const modelsChart = require(path.join(ROOT, 'src', 'runtime', 'home-studio-models-chart.js'));
const cdp = require(path.join(ROOT, 'cdp.js'));

function createStudioDom({ throwOnSvgClassName = true } = {}) {
  const storeMem = new Map();
  function makeNode(tag, ns = '') {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const styleProps = new Map();
    let cls = '';
    const node = {
      tagName: String(tag || 'div').toUpperCase(),
      namespaceURI: ns,
      id: '',
      value: '',
      title: '',
      type: '',
      hidden: false,
      disabled: false,
      clientWidth: 460,
      children,
      parentElement: null,
      parentNode: null,
      _text: '',
      style: {
        setProperty: (k, v) => styleProps.set(k, String(v)),
        getPropertyValue: (k) => styleProps.get(k) || '',
      },
      get isConnected() {
        let cur = this;
        while (cur) {
          if (cur === root) return true;
          cur = cur.parentElement || cur.parentNode;
        }
        return false;
      },
      get childElementCount() { return children.length; },
      get previousSibling() {
        const siblings = this.parentElement?.children || [];
        const i = siblings.indexOf(this);
        return i > 0 ? siblings[i - 1] : null;
      },
      get nextSibling() {
        const siblings = this.parentElement?.children || [];
        const i = siblings.indexOf(this);
        return i >= 0 && i + 1 < siblings.length ? siblings[i + 1] : null;
      },
      get textContent() {
        return children.length ? children.map((c) => c.textContent).join('') : this._text;
      },
      set textContent(v) {
        children.length = 0;
        this._text = String(v ?? '');
      },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch._isFrag) {
          for (const fc of [...ch.children]) node.appendChild(fc);
          return ch;
        }
        ch.parentElement = node;
        ch.parentNode = node;
        children.push(ch);
        return ch;
      },
      insertBefore(ch, ref) {
        if (!ch) return ch;
        const oldIdx = children.indexOf(ch);
        if (oldIdx >= 0) children.splice(oldIdx, 1);
        ch.parentElement = node;
        ch.parentNode = node;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, ch);
        else children.push(ch);
        return ch;
      },
      removeChild(ch) {
        const idx = children.indexOf(ch);
        if (idx >= 0) children.splice(idx, 1);
        if (ch) { ch.parentElement = null; ch.parentNode = null; }
        return ch;
      },
      replaceChildren(...next) {
        children.length = 0;
        this._text = '';
        for (const n of next) node.appendChild(n);
      },
      contains(t) {
        if (t === node) return true;
        return children.some((c) => typeof c.contains === 'function' && c.contains(t));
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id') this.id = String(v);
        if (k === 'class') cls = String(v);
      },
      getAttribute(k) {
        if (k === 'class') return cls || null;
        return attrs.has(k) ? attrs.get(k) : null;
      },
      hasAttribute: (k) => attrs.has(k),
      removeAttribute: (k) => { attrs.delete(k); if (k === 'class') cls = ''; },
      addEventListener(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev).add(fn);
      },
      removeEventListener(ev, fn) {
        listeners.get(ev)?.delete(fn);
      },
      listenerCount: (ev) => listeners.get(ev)?.size || 0,
      dispatchEvent(evObj) {
        const ev = typeof evObj === 'string' ? { type: evObj } : evObj;
        let stopped = false;
        const wrapEv = {
          ...ev,
          target: ev.target || node,
          stopPropagation() { stopped = true; },
        };
        let cur = node;
        while (cur && !stopped) {
          for (const fn of cur._getListeners?.(wrapEv.type) || []) fn(wrapEv);
          cur = cur.parentElement;
        }
      },
      _getListeners: (ev) => listeners.get(ev),
      click() { node.dispatchEvent({ type: 'click', target: node }); },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            if (matchesSelector(c, sel)) out.push(c);
            walk(c);
          }
        };
        walk(node);
        return out;
      },
    };
    if (ns === 'http://www.w3.org/2000/svg' && throwOnSvgClassName) {
      Object.defineProperty(node, 'className', {
        get() { return { baseVal: cls }; },
        set() { throw new TypeError('Cannot set property className of #<SVGElement> which has only a getter'); },
      });
    } else {
      Object.defineProperty(node, 'className', {
        get() { return cls; },
        set(v) { cls = String(v || ''); attrs.set('class', cls); },
      });
    }
    return node;
  }

  function matchesSelector(c, sel) {
    if (sel.startsWith('.')) {
      const m = sel.match(/^\.([a-zA-Z0-9_-]+)(?:\[([a-zA-Z0-9_-]+)="([^"]*)"\])?$/);
      if (!m) return false;
      const hasCls = String(c.getAttribute('class') || '').split(/\s+/).includes(m[1]);
      if (!hasCls) return false;
      return m[2] ? c.getAttribute(m[2]) === m[3] : true;
    }
    if (sel.startsWith('[')) {
      const m = sel.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
      if (!m) return false;
      return m[2] !== undefined ? c.getAttribute(m[1]) === m[2] : c.hasAttribute(m[1]);
    }
    return c.tagName === sel.toUpperCase();
  }

  const root = makeNode('html');
  const head = makeNode('head');
  const body = makeNode('body');
  const home = makeNode('div');
  home.className = 'agy-home';
  const greeting = makeNode('div');
  greeting.setAttribute('data-testid', 'home-greeting');
  home.appendChild(greeting);
  body.appendChild(home);
  root.appendChild(head);
  root.appendChild(body);
  const doc = {
    title: 'obsidian-prism - Antigravity',
    documentElement: root,
    head,
    body,
    createElement: (t) => makeNode(t),
    createElementNS: (ns, t) => makeNode(t, ns),
    createDocumentFragment: () => {
      const frag = { _isFrag: true, children: [], appendChild(ch) { frag.children.push(ch); return ch; } };
      return frag;
    },
    getElementById: (id) => root.querySelectorAll(`[id="${id}"]`)[0] || null,
    querySelector: (s) => root.querySelector(s),
    querySelectorAll: (s) => root.querySelectorAll(s),
    addEventListener: root.addEventListener.bind(root),
    removeEventListener: root.removeEventListener.bind(root),
    listenerCount: root.listenerCount.bind(root),
    dispatchEvent: root.dispatchEvent.bind(root),
  };
  return {
    doc, root, home,
    storage: { getItem: (k) => storeMem.get(k) ?? null, setItem: (k, v) => storeMem.set(k, String(v)) },
  };
}

test('1. home-studio-models-chart hygiene: <=450 lines, <=40KB, 0 BOM/CRLF/innerHTML/:has, 11-locale 0 CJK in non-CJK', () => {
  const rel = 'src/runtime/home-studio-models-chart.js';
  const buf = fs.readFileSync(path.join(ROOT, rel));
  assert.equal(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf, false, '0 UTF-8 BOM');
  assert.ok(buf.length <= 40960, `Must stay <= 40,960 B, got ${buf.length}`);
  const txt = buf.toString('utf8');
  assert.equal(txt.includes('\r\n'), false, 'LF only');
  assert.ok(txt.split('\n').length <= 450, `Must stay <= 450 lines, got ${txt.split('\n').length}`);
  assert.equal(/DOMParser|XMLSerializer|insertAdjacentHTML|\.innerHTML\s*=|\.outerHTML\s*=/.test(txt), false, '0 unsafe DOM sinks');
  assert.equal(txt.includes(':has('), false, '0 :has(');
  assert.equal(modelsChart.MODELS_CHART_CSS.includes(':has('), false, 'CSS 0 :has(');

  const locales = ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR'];
  const nonCjk = new Set(['en', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR']);
  const hanRe = /[\u3400-\u9FFF\uF900-\uFAFF]/;
  for (const l of locales) {
    const row = modelsChart.MODELS_CHART_I18N[l];
    assert.ok(row, `Missing locale ${l}`);
    for (const k of ['focusLabel', 'resetAll']) {
      assert.ok(typeof row[k] === 'string' && row[k].length > 0, `Missing ${l}.${k}`);
      if (nonCjk.has(l)) assert.equal(hanRe.test(row[k]), false, `${l}.${k} must have 0 CJK: ${row[k]}`);
    }
    assert.equal(row.clickHint, undefined, `Removed tutorial clickHint must not exist in ${l}`);
  }
  assert.equal(modelsChart.normalizeChartLang('yue'), 'zh-CN');
  assert.equal(modelsChart.normalizeChartLang('zh-HK'), 'zh-TW');
});

test('2. PR #367 Models click-to-focus: stacked bar, SVG trend dot & legend row bi-directional focus + toggle/blank/ESC reset', async () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevLs = globalThis.localStorage;
  const prevRaf = globalThis.requestAnimationFrame;
  const env = createStudioDom({ throwOnSvgClassName: true });
  globalThis.document = env.doc;
  globalThis.window = { localStorage: env.storage, setTimeout, clearTimeout, requestAnimationFrame: (fn) => fn() };
  globalThis.localStorage = env.storage;
  globalThis.requestAnimationFrame = (fn) => fn();

  try {
    const day0 = usageCore.homeDayKey(new Date(Date.now() - 86400000 * 2));
    const day1 = usageCore.homeDayKey(new Date(Date.now() - 86400000));
    const day2 = usageCore.homeDayKey(new Date());
    const focusUsageCore = {
      ...usageCore,
      aggregateUsageRollup: () => ({
        workspaces: [],
        sessions: 3,
        activeSessions: 3,
        archivedSessions: 0,
        calls: 4,
        tokens: 6500,
        subagentTokens: 0,
        cacheHitRate: 0.5,
        activeDays: 3,
        model: 'claude-sonnet-4',
        grid: { cells: [] },
        models: [
          { id: 'claude-sonnet-4', tokens: 2900, sessions: 2, input: 1900, output: 1000, cacheHitRate: 0.5 },
          { id: 'gemini-2.5-pro', tokens: 2600, sessions: 2, input: 1800, output: 800, cacheHitRate: 0.5 },
          { id: 'gpt-5', tokens: 1000, sessions: 2, input: 600, output: 400, cacheHitRate: 0.5 },
        ],
        modelDays: [
          { date: day0, models: { 'gemini-2.5-pro': 1000, 'claude-sonnet-4': 500 } },
          { date: day1, models: { 'claude-sonnet-4': 2400, 'gpt-5': 600 } },
          { date: day2, models: { 'gemini-2.5-pro': 1600, 'gpt-5': 400 } },
        ],
      }),
    };
    const ctl = homeStudioPanel.createHomeStudioPanelController({
      usageCore: focusUsageCore,
      isDestroyed: () => false,
      getHomeLayout: () => 'studio',
      getLang: () => 'zh-CN',
      uiText: () => ({}),
      getDisplayName: () => '',
      ensureHooks: () => null,
      canMountRealCanvas: () => false,
      setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
      runGuardedMut: (fn) => fn(),
    });

    ctl.renderHomePanel(true);
    env.home.querySelector('[data-tab="models"]').click();

    const wrap = env.home.querySelector('.ag-cs-home-models-wrap');
    const focusBar = env.home.querySelector('.ag-cs-home-focus-bar');
    const linePath = env.home.querySelector('.ag-cs-home-chart-line');
    const allSegs = env.home.querySelectorAll('.ag-cs-home-chart-seg');
    const allDots = env.home.querySelectorAll('.ag-cs-home-chart-dot');
    const allRows = env.home.querySelectorAll('.ag-cs-home-model');
    assert.ok(wrap && focusBar && linePath && allSegs.length >= 6 && allDots.length === 3 && allRows.length === 3);
    assert.equal(wrap.getAttribute('data-has-focus'), '0');
    assert.equal(focusBar.hidden, true);
    const overviewLineD = linePath.getAttribute('d');

    // A) Click stacked bar segment -> focuses claude-sonnet-4 across bars, SVG dots & rows, updates trend path
    const claudeSeg = env.home.querySelector('.ag-cs-home-chart-seg[data-model-id="claude-sonnet-4"]');
    claudeSeg.click();
    assert.equal(wrap.getAttribute('data-has-focus'), '1');
    assert.equal(wrap.getAttribute('data-focused-model'), 'claude-sonnet-4');
    assert.equal(focusBar.hidden, false);
    assert.match(focusBar.textContent, /claude-sonnet-4/);
    assert.notEqual(linePath.getAttribute('d'), overviewLineD, 'Focused single model must update SVG trend path');
    for (const el of [...allSegs, ...allDots, ...allRows]) {
      const expected = el.getAttribute('data-model-id') === 'claude-sonnet-4' ? 'active' : 'dim';
      assert.equal(el.getAttribute('data-focus'), expected);
    }
    assert.equal(env.doc.listenerCount('keydown'), 1, 'ESC listener attaches only when focused');

    // B) Re-clicking same model (via legend row) restores full overview
    env.home.querySelector('.ag-cs-home-model[data-model-id="claude-sonnet-4"]').click();
    assert.equal(wrap.getAttribute('data-has-focus'), '0');
    assert.equal(focusBar.hidden, true);
    assert.equal(linePath.getAttribute('d'), overviewLineD);
    assert.equal(env.doc.listenerCount('keydown'), 0, 'ESC listener detaches cleanly on reset');

    // C) Click SVG trend dot -> focus gemini-2.5-pro -> click Reset button
    const gemDot = env.home.querySelector('.ag-cs-home-chart-dot[data-model-id="gemini-2.5-pro"]');
    assert.ok(gemDot);
    gemDot.click();
    assert.equal(wrap.getAttribute('data-focused-model'), 'gemini-2.5-pro');
    env.home.querySelector('[data-ag-hs-focus-reset="1"]').click();
    assert.equal(wrap.getAttribute('data-has-focus'), '0');

    // D) Focus gpt-5 -> press Escape restores overview
    env.home.querySelector('.ag-cs-home-model[data-model-id="gpt-5"]').click();
    assert.equal(wrap.getAttribute('data-focused-model'), 'gpt-5');
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(wrap.getAttribute('data-has-focus'), '0');
    assert.equal(env.doc.listenerCount('keydown'), 0);

    // E) Focus -> blank click resets overview; dispose removes any leftover listener
    env.home.querySelector('.ag-cs-home-model[data-model-id="gpt-5"]').click();
    wrap.click();
    assert.equal(wrap.getAttribute('data-has-focus'), '0');
    env.home.querySelector('.ag-cs-home-model[data-model-id="gpt-5"]').click();
    ctl.dispose();
    assert.equal(env.doc.listenerCount('keydown'), 0);
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.localStorage = prevLs;
    globalThis.requestAnimationFrame = prevRaf;
  }
});

test('3. Ch12 bundle builds with home-studio-models-chart.js within budget, keeps panel < 63,268 B, and tears down cleanly', () => {
  const panelBytes = fs.statSync(path.join(ROOT, 'home-studio-panel.js')).size;
  assert.ok(panelBytes < 59000, `home-studio-panel.js should shrink well below 63,268 B ratchet, got ${panelBytes} B`);

  const ch12Spec = cdp.findChannel('homeStudio');
  assert.ok(ch12Spec.files.includes('src/runtime/home-studio-models-chart.js'));
  const expr = cdp.buildHomeStudioChannelExpression({ homeLayout: 'studio' }, { noDiskCache: true });
  const exprBytes = Buffer.byteLength(expr, 'utf8');
  assert.ok(exprBytes > 20000 && exprBytes <= ch12Spec.budgetBytes, `Ch12 ${exprBytes} B must fit budget ${ch12Spec.budgetBytes} B`);

  const ctx = {
    setTimeout, clearTimeout,
    document: { documentElement: { removeAttribute() {} }, getElementById: () => null, querySelectorAll: () => [] },
    location: { href: 'vscode-file://vscode-app/index.html' },
    console,
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx; ctx.top = ctx;
  const res = vm.runInNewContext(expr, ctx);
  assert.equal(res.ok, true);
  assert.equal(typeof ctx.__agPrismHomeModelsChart?.renderModelsView, 'function');

  const teardown = require(path.join(ROOT, 'src', 'channels', 'channel-teardowns.cjs')).HOME_STUDIO_REMOVE_EXPRESSION;
  vm.runInNewContext(teardown, ctx);
  assert.equal(ctx.__agPrismHomeModelsChart, undefined, 'HOME_STUDIO_REMOVE_EXPRESSION must clean __agPrismHomeModelsChart');
});

test('Groups preserve metric totals, combine aliases and keep unknown, missing and prototype-shaped names distinct', () => {
  const models = [
    { id: 'Neon (Extra High)', tokens: 7, input: 1, output: 2, cacheRead: 4, sessions: 1 },
    { id: 'Neon (XHigh)', tokens: 3, cacheWrite: 3, sessions: 2 },
    { id: 'Neon (extra)', tokens: 2, output: 2, subagentTokens: 2 },
    { id: 'Neon', tokens: 1, output: 1 },
    { id: 'Neon (Ultra)', tokens: 3, output: 3 },
    { id: 'Orchestrator (Neon)', tokens: 2 },
    { id: 'Orchestrator (Carbon)', tokens: 3 },
    { id: '__proto__', tokens: 4 },
  ];
  const days = [{ date: '2026-12-10', models: Object.fromEntries(models.map(m => [m.id, m.tokens])) }];
  const before = structuredClone({ models, days });
  const { groups: [neon, planner, plain], cols: [day] } = modelsChart.groupHomeModels(models, days, 'all');
  assert.deepEqual([neon.id, neon.tokens, neon.inp, neon.output, neon.cacheHitRate], ['Neon', 16, 8, 8, .5]);
  assert.deepEqual(neon.subs.map(s => [s.tier, s.step, s.tokens]), [['Ultra', 1, 3], ['XHigh', .5, 12], ['', 0, 1]]);
  const extra = neon.subs[1];
  assert.deepEqual([extra.input, extra.cacheWrite, extra.cacheRead, extra.subagentTokens, extra.sessions], [1, 3, 4, 2, 3]);
  assert.deepEqual(planner.subs.map(s => s.tier), ['Carbon', 'Neon']);
  assert.deepEqual([plain.id, plain.multi, plain.subs[0].step], ['__proto__', false, 1]);
  assert.deepEqual([day.total, day.by.get(neon.id), day.by.get(extra.id), day.by.get(plain.id)], [25, 16, 12, 4]);
  assert.equal(Object.hasOwn(modelsChart.resolveHomeModelColours([plain.id]), plain.id), true);
  assert.deepEqual({ models, days }, before);
});

test('Tier labels and focus controls cover 12 languages without Han leakage', () => {
  const tiers = ['Thinking', 'Max', 'Ultra', 'XHigh', 'High', 'Medium', 'Low', 'Minimal', ''];
  const { groups: [group] } = modelsChart.groupHomeModels(tiers.toReversed().map(tier => ({
    id: tier ? 'Test (' + tier + ')' : 'Test', tokens: 1,
  })), []);
  assert.deepEqual(group.subs.map(s => s.tier), tiers);
  for (const lang of ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR', 'ru']) {
    const { focusLabel, resetAll, labels } = modelsChart.MODELS_CHART_I18N[lang];
    assert.equal(new Set(labels).size, 9, lang);
    for (const text of [focusLabel, resetAll, ...labels]) {
      assert.ok(text.trim(), lang);
      if (!['zh-CN', 'zh-TW', 'ja'].includes(lang)) assert.doesNotMatch(text, /\p{Script=Han}/u, lang);
    }
  }
});

test('Stored usage drives grouped favorite, stable stacks, tier focus, Show more and billable redraw', (t) => {
  const { doc, storage, home } = createStudioDom();
  for (const [key, value] of Object.entries({ document: doc, window: { localStorage: storage }, localStorage: storage })) {
    const old = globalThis[key];
    globalThis[key] = value;
    t.after(() => { if (old === undefined) delete globalThis[key]; else globalThis[key] = old; });
  }
  const day = (high, low, other) => ({
    total: high + low + other, calls: 3, input: low + other, cacheRead: high - 100, output: 100,
    models: {
      'Gemini Neon (High)': { total: high, cacheRead: high - 100, output: 100 },
      'Gemini Neon (Low)': { total: low, input: low },
      'Claude Opus 4.6 (Thinking)': { total: other, input: other },
    },
  });
  storage.setItem('usage', JSON.stringify({ a: {
    cascadeId: 'a', stepCount: 6, gmCount: 6, lastModifiedSec: Math.floor(Date.now() / 1000),
    days: {
      [usageCore.homeDayKey(new Date(Date.now() - 86400000))]: day(500, 200, 900),
      [usageCore.homeDayKey(new Date())]: day(400, 400, 100),
    },
  } }));
  const ctl = homeStudioPanel.createHomeStudioPanelController({
    usageCore: { ...usageCore, HOME_MODEL_ROWS: 1 }, storageUsageCacheKey: 'usage',
    isDestroyed: () => false, getHomeLayout: () => 'studio', getLang: () => 'en',
    uiText: () => ({}), getDisplayName: () => '', ensureHooks: () => null, canMountRealCanvas: () => false,
    setAttrIfChanged: (el, k, v) => el.setAttribute(k, v), runGuardedMut: fn => fn(),
  });
  t.after(() => ctl.dispose());
  ctl.renderHomePanel(true);
  const favorite = home.querySelector('[data-stat="model"]');
  assert.equal(favorite.querySelector('.ag-cs-home-stat-value').textContent, 'Gemini Neon');
  assert.equal(favorite.querySelector('.ag-cs-home-stat-sub').textContent, 'High 60%');
  home.querySelector('[data-tab="models"]').click();
  const get = suffix => home.querySelector('.ag-cs-home-' + suffix);
  const columns = home.querySelectorAll('.ag-cs-home-chart-col');
  for (const col of columns) {
    assert.deepEqual(col.children.map(c => c.getAttribute('data-model-id')), ['Claude Opus 4.6', 'Gemini Neon', 'Gemini Neon']);
  }
  const [other, high, low] = columns[0].children;
  const parent = get('model'), box = get('models').querySelector('[role="group"]');
  const [highRow, lowRow] = box.children;
  assert.equal(parent.getAttribute('aria-expanded'), 'false');
  assert.equal(box.hidden, true);
  parent.dispatchEvent('mouseenter');
  assert.equal(other.getAttribute('data-focus'), 'dim');
  assert.equal(high.hasAttribute('data-ag-ramp'), false);
  parent.dispatchEvent('mouseleave');
  high.click();
  assert.equal(box.hidden, false);
  assert.equal(parent.getAttribute('aria-expanded'), 'true');
  assert.equal(other.hasAttribute('data-ag-ramp'), false);
  assert.deepEqual([high, low].map(el => el.style.getPropertyValue('--ag-mc-s')), ['1', '0']);
  assert.equal(high.getAttribute('data-ag-ramp'), '1');
  assert.match(highRow.textContent, /High.*36\.0%/);
  assert.equal(highRow.querySelector('[data-ag-ramp="1"]').style.width, '60%');
  const line = get('chart-line').getAttribute('d');
  low.click();
  assert.equal(lowRow.getAttribute('aria-pressed'), 'true');
  assert.equal(high.getAttribute('data-focus'), 'dim');
  assert.notEqual(get('chart-line').getAttribute('d'), line);
  lowRow.click();
  assert.equal(get('chart-line').getAttribute('d'), line);
  highRow.click();
  parent.click();
  assert.equal(box.hidden, true);
  assert.equal(high.hasAttribute('data-ag-ramp'), false);
  parent.click();
  highRow.click();
  doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(highRow.getAttribute('aria-pressed'), 'false');
  assert.equal(box.hidden, false);
  doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(box.hidden, true);
  assert.equal(doc.listenerCount('keydown'), 0);
  other.click();
  assert.match(get('models').textContent, /Claude Opus 4.6 · Thinking/);
  assert.equal(get('models-more').textContent, 'Show less');
  high.click();
  home.querySelector('[data-metric-mode="billable"]').click();
  const neon = home.querySelector('.ag-cs-home-model[data-model-id="Gemini Neon"]');
  assert.equal(neon.getAttribute('aria-expanded'), 'true');
  assert.match(neon.textContent, /600 in · 200 out · 54% Cache/);
  assert.match(get('focus-bar').textContent, /800 · 44\.4%/);
  neon.nextSibling.children[0].click();
  ctl.renderHomePanel(true);
  assert.match(get('focus-bar').textContent, /Gemini Neon · High/);
  const restoredNeon = home.querySelector('.ag-cs-home-model[data-model-id="Gemini Neon"]');
  get('models-wrap').click();
  assert.equal(doc.listenerCount('keydown'), 0);
  get('models-more').click();
  assert.equal(restoredNeon.hidden, true);
  const hiddenSegment = home.querySelector('.ag-cs-home-chart-seg[data-model-id="Gemini Neon"]');
  hiddenSegment.click();
  assert.equal(restoredNeon.hidden, false);
  assert.equal(restoredNeon.getAttribute('aria-expanded'), 'true');
  assert.equal(hiddenSegment.getAttribute('data-ag-ramp'), '1');
  get('focus-reset').click();
  assert.equal(restoredNeon.getAttribute('aria-expanded'), 'false');
  assert.equal(doc.listenerCount('keydown'), 0);
});

test('A literal model ID cannot collide with a tier, even when it looks like a compound key', () => {
  const models = [{ id: 'Test (High)', tokens: 5 }, { id: 'Test|High', tokens: 3 }];
  const { groups, cols: [day] } = modelsChart.groupHomeModels(models, [
    { models: { 'Test (High)': 5, 'Test|High': 3 } },
  ]);
  assert.equal(day.by.get(groups[0].subs[0].id), 5);
  assert.equal(day.by.get('Test|High'), 3);
});

test('A bridge refresh redistributes tiers without changing session, model or token totals', async (t) => {
  const { doc, home, storage } = createStudioDom();
  let revision = 1, high = 60;
  const day = usageCore.homeDayKey(new Date());
  const bridge = {
    isOnline: () => true,
    listSummaries: async () => ({
      ok: true, summaries: [{ id: 'a', stepCount: revision }],
      records: [{ id: 'a', record: {
        cascadeId: 'a', stepCount: revision, calls: 2, lastModifiedSec: Math.floor(Date.now() / 1000),
        days: { [day]: { calls: 2, total: 100, input: 100, models: {
          'Gemini Neon (High)': { input: high, total: high },
          'Gemini Neon (Low)': { input: 100 - high, total: 100 - high },
        } } },
      } }],
    }),
  };
  const win = { localStorage: storage, __agPrismUsageBridge: bridge };
  for (const [key, value] of Object.entries({ document: doc, window: win, localStorage: storage })) {
    const old = globalThis[key];
    globalThis[key] = value;
    t.after(() => { if (old === undefined) delete globalThis[key]; else globalThis[key] = old; });
  }
  const ctl = homeStudioPanel.createHomeStudioPanelController({
    usageCore, getHomeLayout: () => 'studio', getLang: () => 'en', uiText: () => ({}),
    getDisplayName: () => '', ensureHooks: () => ({}), canMountRealCanvas: () => false,
    setAttrIfChanged: (el, k, v) => el.setAttribute(k, v), runGuardedMut: fn => fn(),
  });
  t.after(() => ctl.dispose());
  const subtitle = () => home.querySelector('[data-stat="model"]').querySelector('.ag-cs-home-stat-sub').textContent;
  await ctl.refreshUsageRollup(true);
  assert.equal(subtitle(), 'High 60%');
  revision++;
  high = 30;
  await ctl.refreshUsageRollup(true);
  assert.equal(subtitle(), 'Low 70%');
  home.querySelector('[data-tab="models"]').click();
  home.querySelector('.ag-cs-home-model').click();
  assert.equal(home.querySelector('.ag-cs-home-chart-seg').style.height, '30%');
  revision++;
  high = 25;
  await ctl.refreshUsageRollup(true);
  assert.equal(home.querySelector('.ag-cs-home-chart-seg').style.height, '25%');
  assert.equal(home.querySelector('.ag-cs-home-model').getAttribute('aria-expanded'), 'true');
});
