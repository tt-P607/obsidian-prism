import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const cdp = require(path.join(ROOT, 'cdp.js'));
const usageCore = require(path.join(ROOT, 'usage-core.js'));
const homeExpand = require(path.join(ROOT, 'src', 'runtime', 'home-studio-expand.js'));
const homeStudio = require(path.join(ROOT, 'home-studio-panel.js'));

function makeNode(tag, attrs = {}) {
  const attrMap = new Map(Object.entries(attrs).map(([k, v]) => [k, String(v)]));
  const styleProps = new Map();
  const listeners = new Map();
  const node = {
    nodeType: 1,
    tagName: String(tag || 'div').toUpperCase(),
    children: [],
    parentElement: null,
    parentNode: null,
    textContent: '',
    title: '',
    type: '',
    hidden: false,
    disabled: false,
    isConnected: false,
    style: {
      width: '',
      left: '',
      setProperty(k, v) { styleProps.set(k, String(v)); },
      getPropertyValue(k) { return styleProps.get(k) || ''; },
      removeProperty(k) { styleProps.delete(k); },
    },
    get className() { return attrMap.get('class') || ''; },
    set className(v) { attrMap.set('class', String(v || '')); },
    get id() { return attrMap.get('id') || ''; },
    set id(v) { attrMap.set('id', String(v || '')); },
    get firstChild() { return this.children[0] || null; },
    get previousSibling() {
      if (!this.parentElement) return null;
      const i = this.parentElement.children.indexOf(this);
      return i > 0 ? this.parentElement.children[i - 1] : null;
    },
    get nextSibling() {
      if (!this.parentElement) return null;
      const i = this.parentElement.children.indexOf(this);
      return i >= 0 ? (this.parentElement.children[i + 1] || null) : null;
    },
    setAttribute(k, v) { attrMap.set(String(k), String(v)); },
    getAttribute(k) { return attrMap.has(String(k)) ? attrMap.get(String(k)) : null; },
    hasAttribute(k) { return attrMap.has(String(k)); },
    removeAttribute(k) { attrMap.delete(String(k)); },
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      child.parentNode = this;
      child.isConnected = this.isConnected;
      this.children.push(child);
      const syncConn = (n, v) => { n.isConnected = v; for (const c of n.children || []) syncConn(c, v); };
      if (this.isConnected) syncConn(child, true);
      return child;
    },
    insertBefore(child, ref) {
      if (child.parentElement) child.parentElement.removeChild(child);
      const idx = this.children.indexOf(ref);
      child.parentElement = this;
      child.parentNode = this;
      child.isConnected = this.isConnected;
      if (idx < 0) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      child.parentElement = null;
      child.parentNode = null;
      child.isConnected = false;
      return child;
    },
    addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
    click() { for (const fn of listeners.get('click') || []) fn({ isTrusted: true, stopPropagation() {}, preventDefault() {} }); },
    querySelectorAll(sel) {
      const out = [];
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      const matchesOne = (n, s) => {
        const attrMatches = [...s.matchAll(/\[([a-z0-9-]+)(?:="([^"]*)")?\]/gi)];
        let r = s.replace(/\[[^\]]*\]/g, '');
        const clsMatches = [...r.matchAll(/\.([a-z0-9_-]+)/gi)];
        r = r.replace(/\.[a-z0-9_-]+/gi, '').trim();
        if (r && r !== '*' && n.tagName.toLowerCase() !== r.toLowerCase()) return false;
        for (const [, c] of clsMatches) if (!n.className.split(/\s+/).includes(c)) return false;
        for (const [, k, v] of attrMatches) {
          if (!n.hasAttribute(k)) return false;
          if (v !== undefined && n.getAttribute(k) !== v) return false;
        }
        return true;
      };
      const walk = (n) => {
        for (const c of n.children || []) {
          if (parts.some((p) => matchesOne(c, p))) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
  };
  return node;
}

test('usageCore.quotaForecast & quotaPaceMeta compute linear expectedRemaining and normalize trend to fast|on_track|slow', () => {
  const now = Date.parse('2026-12-22T12:00:00Z');
  const fiveH = 5 * 3600 * 1000;

  // Half window left (50% expectedRemaining)
  const fastFc = usageCore.quotaForecast({ remaining: 0.25, resetAt: now + fiveH * 0.5 }, '5h', now);
  assert.equal(fastFc.expectedRemaining, 0.5);
  assert.equal(fastFc.paceDelta, -0.25);
  assert.equal(fastFc.paceTrend, 'fast');

  const onTrackFc = usageCore.quotaForecast({ remaining: 0.52, resetAt: now + fiveH * 0.5 }, '5h', now);
  assert.equal(onTrackFc.paceTrend, 'on_track');

  const slowFc = usageCore.quotaForecast({ remaining: 0.80, resetAt: now + fiveH * 0.5 }, '5h', now);
  assert.equal(slowFc.paceTrend, 'slow');

  // Untouched near-full fresh window -> idle/null expectedRemaining
  const freshFc = usageCore.quotaForecast({ remaining: 1.0, resetAt: now + fiveH * 0.99 }, '5h', now);
  assert.equal(freshFc.expectedRemaining, null);
  assert.equal(freshFc.paceTrend, 'idle');

  const fastMetaZh = usageCore.quotaPaceMeta(fastFc, 'zh-CN');
  assert.equal(fastMetaZh.trend, 'fast');
  assert.equal(fastMetaZh.expectedPct, 50);
  assert.match(fastMetaZh.full, /应余 50%/);
  assert.match(fastMetaZh.full, /偏快/);

  // Legacy 'steady' input passed into quotaPaceMeta normalizes to 'on_track'
  const normMeta = usageCore.quotaPaceMeta({ remaining: 0.5, expectedRemaining: 0.5, paceTrend: 'steady' }, 'en');
  assert.equal(normMeta.trend, 'on_track');
  assert.match(normMeta.full, /Exp 50%/);
  assert.match(normMeta.full, /On pace/);
  // Weekly window uses +-10% tolerance aligned with QuotaPaceTracker & pulse-vial-bridge
  const wkOnTrack = usageCore.quotaForecast({ remaining: 0.8197, resetAt: now + 146.3 * 3600000 }, 'weekly', now);
  assert.equal(wkOnTrack.paceTrend, 'on_track');
  assert.equal(wkOnTrack.status, 'ok');
  assert.equal(usageCore.quotaForecast({ remaining: 0.75, resetAt: now + 146.3 * 3600000 }, 'weekly', now).paceTrend, 'fast');
  assert.equal(usageCore.quotaForecast({ remaining: 0.98, resetAt: now + 146.3 * 3600000 }, 'weekly', now).paceTrend, 'slow');
});

test('Ch12 builders-studio preserves L8_T pace rows (i >= 9) & gates Home Studio on classic themeId', () => {
  assert.equal(cdp.shouldEnableHomeStudio({ homeLayout: 'studio' }), true);
  assert.equal(cdp.shouldEnableHomeStudio({ homeLayout: 'studio', themeId: 'classic' }), true);
  assert.equal(cdp.shouldEnableHomeStudio({ homeLayout: 'studio', themeId: 'borealis' }), false);
  assert.equal(cdp.shouldEnableHomeStudio({ homeLayout: 'default', themeId: 'classic' }), false);

  const ch12Expr = cdp.buildHomeStudioChannelExpression({ homeLayout: 'studio', themeId: 'classic' }, { noDiskCache: true });
  assert.ok(ch12Expr.length > 0, 'Ch12 expression must compile for classic themeId');
  const buildersSrc = fs.readFileSync(path.join(ROOT, 'src', 'channels', 'builders-studio.cjs'), 'utf8');
  assert.ok(/i\s*>=\s*9\s*\?/.test(buildersSrc), 'stripTelemetryOnlyUsageCoreForCh12 must keep L8_T rows i >= 9');
  // Verify Ch12 compiled output actually retains L8_T pace labels for active locale (even under LZ string packing)
  const ch12ZhExpr = cdp.buildHomeStudioChannelExpression({ homeLayout: 'studio', themeId: 'classic', language: 'zh-CN' }, { noDiskCache: true });
  assert.ok(ch12ZhExpr.includes('应余 {p}%') && ch12ZhExpr.includes('偏快') && ch12ZhExpr.includes('正常'), 'compiled Ch12 zh-CN bundle must retain L8_T pace rows (i >= 9)');
  const ch12EnExpr = cdp.buildHomeStudioChannelExpression({ homeLayout: 'studio', themeId: 'classic', language: 'en' }, { noDiskCache: true });
  assert.ok(ch12EnExpr.includes('Exp {p}%') && ch12EnExpr.includes('Fast') && ch12EnExpr.includes('Slow'), 'compiled Ch12 en bundle must retain L8_T pace rows (i >= 9)');
});

test('home-studio-expand.js renders .ag-cs-hs-mark[data-pace-trend] & light-polarity overflow:visible CSS', () => {
  assert.ok(homeExpand.EXPAND_CSS.includes('.ag-cs-quota-bar{position:relative;height:6px;background:var(--_k1);box-shadow:var(--_kw);overflow:visible}'));
  assert.ok(homeExpand.EXPAND_CSS.includes('.ag-cs-hs-bar{position:relative;height:5px;border-radius:999px;background:var(--_k1);box-shadow:var(--_kw);overflow:visible}'));
  assert.ok(homeExpand.EXPAND_CSS.includes('.ag-cs-qbar-mark,.ag-cs-hs-mark'));
  assert.ok(homeExpand.EXPAND_CSS.includes('& :is(.ag-cs-qbar-mark,.ag-cs-hs-mark){background:#0F172AC7'));

  const now = Date.now();
  const fiveH = 5 * 3600 * 1000;
  const grp = {
    id: 'gemini',
    name: 'Gemini',
    windows: { '5h': { available: true, remaining: 0.2, resetAt: now + fiveH * 0.6 } },
  };
  const tracks = homeExpand.resolvePoolTracks(usageCore, grp, now);
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].paceTrend, 'fast');
  assert.ok(Math.abs(tracks[0].expectedRemaining - 0.6) < 0.02);

  const doc = { createElement: (t) => makeNode(t), createElementNS: (_ns, t) => makeNode(t) };
  const panel = makeNode('div');
  homeExpand.renderExpandedOverview({
    panel, doc, mainNodes: [], lang: 'en', ui: {}, fb: [],
    liveQuotaSnap: { groups: [grp] }, quotaPending: false, usageCore,
    onSyncQuota: () => {}, onInspectQuotas: () => {},
  });
  const mark = panel.querySelector('.ag-cs-hs-mark');
  assert.ok(mark, 'Expanded overview must render .ag-cs-hs-mark');
  assert.equal(mark.getAttribute('data-pace-trend'), 'fast');
  assert.match(mark.style.left, /^60\.\d%$|^59\.\d%$/);
});

test('home-studio-panel.js Quotas view renders .ag-cs-qbar-mark with style.left and data-pace-trend', async () => {
  const head = makeNode('head');
  const body = makeNode('body');
  body.isConnected = true;
  const home = makeNode('div', { class: 'agy-home' });
  const greetingWrap = makeNode('div');
  const greeting = makeNode('div', { 'data-testid': 'home-greeting' });
  greetingWrap.appendChild(greeting);
  home.appendChild(greetingWrap);
  body.appendChild(home);

  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const now = Date.now();
  const wkMs = 7 * 24 * 3600 * 1000;
  const doc = {
    head, body,
    documentElement: makeNode('html'),
    title: 'Antigravity',
    createElement: (t) => makeNode(t),
    createElementNS: (_ns, t) => makeNode(t),
    getElementById: (id) => head.children.find((c) => c.id === id) || null,
    querySelector: (sel) => body.querySelector(sel),
    addEventListener() {}, removeEventListener() {},
  };
  const win = {
    document: doc,
    location: { href: 'http://localhost/' },
    __agPrismHomeExpand: homeExpand,
    __agPrismMetricsBridge: {
      getMetrics: async () => ({
        connection: 'live',
        quotaContext: 'acct-pace',
        groups: [{
          id: 'gemini',
          name: 'Gemini',
          windows: {
            '5h': { available: true, remaining: 0.51, resetAt: now + 5 * 3600 * 1000 * 0.5 },
            weekly: { available: true, remaining: 0.85, resetAt: now + wkMs * 0.5 },
          },
        }],
      }),
    },
  };
  globalThis.document = doc;
  globalThis.window = win;
  const ctl = homeStudio.createHomeStudioPanelController({
    usageCore,
    getHomeLayout: () => 'studio',
    getLang: () => 'en',
    uiText: () => ({}),
    getDisplayName: () => '',
    ensureHooks: () => ({ store: { getState: () => ({ trajectorySummaries: { summaries: {} } }) } }),
    canMountRealCanvas: () => false,
    setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
    runGuardedMut: (fn) => fn(),
  });
  try {
    await ctl.refreshLiveTelemetrySnapshot(true);
    ctl.renderHomePanel(true);
    const quotasBtn = body.querySelectorAll('button').find((b) => b.getAttribute('data-tab') === 'quotas');
    assert.ok(quotasBtn, 'Quotas tab button must exist');
    quotasBtn.click();
    const marks = body.querySelectorAll('.ag-cs-qbar-mark');
    assert.equal(marks.length, 2, 'Quotas view must render a pace tick for both 5h and weekly windows');
    assert.equal(marks[0].getAttribute('data-pace-trend'), 'on_track');
    assert.equal(marks[1].getAttribute('data-pace-trend'), 'slow');
    assert.match(marks[0].style.left, /^50\.\d%$|^49\.\d%$/);
    assert.match(marks[1].style.left, /^50\.\d%$|^49\.\d%$/);
  } finally {
    ctl.dispose();
    globalThis.document = origDoc;
    globalThis.window = origWin;
  }
});

test('pulse-vial-bridge.js emits .pv-qmark[data-pace-trend] and strictly avoids legacy steady', () => {
  const src = fs.readFileSync(path.join(ROOT, 'pulse-vial-bridge.js'), 'utf8');
  assert.ok(src.includes('on_track'));
  assert.equal(src.includes("'steady'"), false);
  const bridgeMod = require(path.join(ROOT, 'pulse-vial-bridge.js'));
  const qPc = bridgeMod.computeQuotaPace;
  assert.equal(typeof qPc, 'function', 'pulse-vial-bridge.js must expose computeQuotaPace');
  assert.equal(qPc(0.10, 9e6, '5h').tr, 'fast');
  assert.equal(qPc(0.50, 9e6, '5h').tr, 'on_track');
  assert.equal(qPc(0.85, 9e6, '5h').tr, 'slow');
  // Weekly window uses +-10% tolerance matching QuotaPaceTracker
  assert.equal(qPc(0.8197, 146.3 * 3600000, 'weekly').tr, 'on_track');
  assert.equal(qPc(0.75, 146.3 * 3600000, 'weekly').tr, 'fast');
  assert.equal(qPc(0.98, 146.3 * 3600000, 'weekly').tr, 'slow');
});
