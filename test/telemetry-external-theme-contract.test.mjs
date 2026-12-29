import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');

const capsuleSkin = require(path.join(ROOT, 'vendor', 'pulse-dashboard', 'capsule-skin.js'));
const telemetryMod = require(path.join(ROOT, 'vendor', 'pulse-dashboard', 'inline-fallback.js'));
const speedCardMod = require(path.join(ROOT, 'vendor', 'pulse-dashboard', 'telemetry-speed-card.js'));
const teardownMod = require(path.join(ROOT, 'src', 'channels', 'teardown.cjs'));

function createMiniDom(initialPath = '/') {
  const mkNode = (tag) => {
    const attrs = new Map();
    const children = [];
    const listeners = new Map();
    const styleMap = new Map();
    const node = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      parentNode: null,
      parentElement: null,
      hidden: false,
      inert: false,
      textContent: '',
      className: '',
      shadowRoot: null,
      isConnected: true,
      children,
      childNodes: children,
      style: {
        setProperty: (k, v) => styleMap.set(k, String(v)),
        getPropertyValue: (k) => styleMap.get(k) || '',
        removeProperty: (k) => styleMap.delete(k),
      },
      classList: {
        contains: (c) => String(node.className || '').split(/\s+/).includes(c),
        add: (c) => { const s = new Set(String(node.className || '').split(/\s+/).filter(Boolean)); s.add(c); node.className = [...s].join(' '); },
        remove: (c) => { const s = new Set(String(node.className || '').split(/\s+/).filter(Boolean)); s.delete(c); node.className = [...s].join(' '); },
        toggle: (c, on) => (on ? node.classList.add(c) : node.classList.remove(c)),
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) { if (v) attrs.set('id', String(v)); else attrs.delete('id'); },
      setAttribute: (k, v) => attrs.set(String(k), String(v)),
      getAttribute: (k) => (attrs.has(String(k)) ? attrs.get(String(k)) : null),
      hasAttribute: (k) => attrs.has(String(k)),
      removeAttribute: (k) => attrs.delete(String(k)),
      get attributes() { return [...attrs.entries()].map(([name, value]) => ({ name, value })); },
      appendChild: (ch) => {
        if (!ch) return ch;
        if (ch.parentNode && ch.parentNode.children) {
          const idx = ch.parentNode.children.indexOf(ch);
          if (idx >= 0) ch.parentNode.children.splice(idx, 1);
        }
        ch.parentNode = node;
        ch.parentElement = node.nodeType === 1 ? node : null;
        children.push(ch);
        return ch;
      },
      insertBefore: (ch, ref) => {
        const idx = children.indexOf(ref);
        if (idx < 0) return node.appendChild(ch);
        ch.parentNode = node;
        ch.parentElement = node.nodeType === 1 ? node : null;
        children.splice(idx, 0, ch);
        return ch;
      },
      remove: () => {
        if (node.parentNode?.children) {
          const idx = node.parentNode.children.indexOf(node);
          if (idx >= 0) node.parentNode.children.splice(idx, 1);
        }
        node.parentNode = null;
        node.parentElement = null;
        node.isConnected = false;
      },
      contains: (other) => {
        if (other === node) return true;
        return children.some((c) => c === other || c.contains?.(other));
      },
      addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      removeEventListener: (t, fn) => { const arr = listeners.get(t); if (arr) { const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); } },
      getBoundingClientRect: () => ({ width: 800, height: 32, left: 0, right: 800, top: 0, bottom: 32 }),
      attachShadow: (init) => {
        const sr = mkNode('#shadow-root');
        sr.nodeType = 11;
        sr.mode = init?.mode || 'closed';
        sr.host = node;
        sr.getElementById = (id) => sr.querySelector(`#${id}`);
        node.shadowRoot = sr;
        return sr;
      },
      matches: (sel) => String(sel || '').split(',').some((part) => {
        let s = part.trim();
        if (!s) return false;
        const attrMatches = [...s.matchAll(/\[([a-z0-9-]+)(?:="([^"]*)")?\]/gi)];
        s = s.replace(/\[[^\]]*\]/g, '');
        const idMatches = [...s.matchAll(/#([a-z0-9_-]+)/gi)];
        s = s.replace(/#[a-z0-9_-]+/gi, '');
        const clsMatches = [...s.matchAll(/\.([a-z0-9_-]+)/gi)];
        s = s.replace(/\.[a-z0-9_-]+/gi, '').trim();
        if (s && s !== '*' && node.tagName.toLowerCase() !== s.toLowerCase()) return false;
        for (const [, id] of idMatches) if (node.id !== id) return false;
        for (const [, cls] of clsMatches) if (!node.classList.contains(cls)) return false;
        for (const [, k, v] of attrMatches) {
          if (!attrs.has(k)) return false;
          if (v !== undefined && attrs.get(k) !== v) return false;
        }
        return true;
      }),
      querySelectorAll: (sel) => {
        const out = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            if (c.matches?.(sel)) out.push(c);
            walk(c);
          }
        };
        walk(node);
        return out;
      },
      querySelector: (sel) => node.querySelectorAll(sel)[0] || null,
      getElementById: (id) => node.querySelector(`#${id}`),
      closest: (sel) => {
        let cur = node;
        while (cur && cur.nodeType === 1) {
          if (cur.matches?.(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
    };
    return node;
  };

  const docEl = mkNode('html');
  const head = mkNode('head');
  const body = mkNode('body');
  docEl.appendChild(head);
  docEl.appendChild(body);
  const doc = {
    documentElement: docEl,
    head,
    body,
    hidden: false,
    activeElement: null,
    createElement: mkNode,
    querySelector: (s) => docEl.querySelector(s),
    querySelectorAll: (s) => docEl.querySelectorAll(s),
    getElementById: (id) => docEl.getElementById(id),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const win = {
    document: doc,
    location: { pathname: initialPath, href: `http://127.0.0.1:9999${initialPath}`, search: '', hash: '' },
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: (fn) => { fn(); return 1; },
    cancelAnimationFrame: () => {},
    __agPrismCapsuleSkin: capsuleSkin,
    __agCsTelemetrySpeedCard: speedCardMod,
  };
  return { doc, win, docEl, body, mkNode };
}

test('Contract 1: <html> exposes all 7 data-ag-cs-telemetry* attrs including -vial-mode & mirror -vial, and teardown removes them', () => {
  const uiSrc = fs.readFileSync(path.join(ROOT, 'ui-runtime.js'), 'utf8');
  const expectedAttrs = [
    'data-ag-cs-telemetry',
    'data-ag-cs-telemetry-quota',
    'data-ag-cs-telemetry-metrics',
    'data-ag-cs-telemetry-speed-card',
    'data-ag-cs-telemetry-card-order',
    'data-ag-cs-telemetry-vial-mode',
    'data-ag-cs-telemetry-vial',
  ];
  const baseLine = uiSrc.match(/const CS_BASE_S = '([^']+)'/);
  assert.ok(baseLine, 'CS_BASE_S must exist in ui-runtime.js');
  const baseKeys = baseLine[1].split('|').map((k) => 'data-ag-cs-' + k);
  for (const attr of expectedAttrs) {
    assert.ok(baseKeys.includes(attr), `ui-runtime.js CS_BASE_S must mirror ${attr}`);
    assert.ok(teardownMod.REMOVE_EXPRESSION.includes(`'${attr}'`), `teardown.cjs must remove ${attr}`);
  }

  // Verify live vial-mode === vial parity by running ui-runtime.js directly
  const { doc, win, docEl } = createMiniDom('/c/11111111-1111-1111-1111-111111111111');
  const mod = { exports: {} };
  const sb = {
    module: mod,
    exports: mod.exports,
    window: win,
    globalThis: win,
    document: doc,
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Object,
    Array,
    Map,
    Set,
    WeakMap,
    Promise,
    JSON,
    RegExp,
    Error,
    performance: { now: () => 1000 },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
  };
  win.window = win;
  win.globalThis = win;
  vm.createContext(sb);
  vm.runInContext(uiSrc, sb, { filename: 'ui-runtime.js' });
  const uiMain = typeof mod.exports === 'function' ? mod.exports : win.__agCsUiMain;
  assert.equal(typeof uiMain, 'function', 'ui-runtime.js must expose mount function');
  uiMain({
    telemetryModule: 'auto',
    telemetryQuotaMode: 'both',
    telemetryMetrics: 'five,week,context',
    telemetrySpeedCard: true,
    telemetryCardOrder: 'context,five',
    telemetryVialMode: 'bar',
  });
  for (const attr of expectedAttrs) {
    assert.ok(docEl.hasAttribute(attr), `Live ui-runtime execution must stamp ${attr} onto <html>`);
  }
  assert.equal(docEl.getAttribute('data-ag-cs-telemetry-vial-mode'), 'bar');
  assert.equal(docEl.getAttribute('data-ag-cs-telemetry-vial'), 'bar', 'Mirror data-ag-cs-telemetry-vial must equal data-ag-cs-telemetry-vial-mode');
  win.__agPrism?.sync?.({ telemetryVialMode: 'vial' });
  assert.equal(docEl.getAttribute('data-ag-cs-telemetry-vial-mode'), 'vial');
  assert.equal(docEl.getAttribute('data-ag-cs-telemetry-vial'), 'vial');
  win.__agPrism?.destroy?.();
});

test('Contract 2-4: #ag-prism-pulse-bar uses open Shadow DOM, stable chips/cards, and preserves external theme <style>', () => {
  const { doc, win, body, mkNode } = createMiniDom('/c/11111111-1111-1111-1111-111111111111');
  const conv = mkNode('div');
  conv.setAttribute('data-testid', 'conversation-view');
  const footer = mkNode('div');
  footer.className = 'agy-composer-footer';
  conv.appendChild(footer);
  body.appendChild(conv);

  const ctl = telemetryMod.createTelemetryController({ window: win, document: doc });
  try {
    ctl.sync({ telemetryModule: 'on', telemetrySpeedCard: true, telemetryQuotaMode: 'both' });
    const bar = ctl.getPrimaryBar();
    assert.ok(bar, 'Primary pulse bar must mount');
    assert.equal(bar.id, 'ag-prism-pulse-bar');
    assert.ok(bar.shadowRoot && bar.shadowRoot.mode === 'open', '#ag-prism-pulse-bar must expose open shadowRoot');

    const sr = bar.shadowRoot;
    for (const card of ['five', 'week', 'speed', 'ttft', 'cache', 'context']) {
      const btn = sr.querySelector(`button.chip[data-card="${card}"]`);
      assert.ok(btn, `Expected stable chip button.chip[data-card="${card}"]`);
    }
    assert.ok(sr.getElementById('context-card'), 'Expected stable #context-card');
    assert.ok(sr.getElementById('speed-card'), 'Expected stable #speed-card');

    // Inject external theme <style> into shadowRoot, then trigger internal refreshes/repaints
    const extStyle = doc.createElement('style');
    extStyle.id = 'ext-borealis-pulse-skin';
    extStyle.textContent = '.chip{border-radius:99px}';
    sr.appendChild(extStyle);

    ctl.sync({ telemetryModule: 'on', telemetryQuotaMode: 'compact', telemetrySpeedCard: false });
    ctl.sync({ telemetryModule: 'on', telemetryQuotaMode: 'both', telemetrySpeedCard: true, telemetryMetrics: 'five,week,speed,ttft,cache,context' });
    const stillThere = sr.getElementById('ext-borealis-pulse-skin');
    assert.equal(stillThere, extStyle, 'Internal refresh/repaint must NEVER delete external theme <style> inside shadowRoot');
    assert.equal(stillThere.textContent, '.chip{border-radius:99px}', 'Internal refresh/repaint must NEVER overwrite external theme <style>');
  } finally {
    ctl.destroy();
  }
});

test('Contract 5: Home cold-start empty_quota_groups short-backoff self-heals to live quota & external refresh() works on Home', async () => {
  const { doc, win, body, mkNode } = createMiniDom('/');
  const home = mkNode('div');
  home.className = 'agy-home';
  body.appendChild(home);

  let callCount = 0;
  const renderedEvents = [];
  win.__agPulseExternalBridge = (ev) => renderedEvents.push(ev);
  win.__agPrismMetricsCall = (raw) => {
    const req = JSON.parse(raw);
    callCount += 1;
    const snap = callCount === 1
      ? { connection: 'live', quotaContext: 'acct-1', groups: [], sig: 'empty-1' }
      : {
          connection: 'live',
          quotaContext: 'acct-1',
          sig: 'ok-2',
          groups: [{ id: 'gemini', name: 'Gemini', windows: { '5h': { available: true, remaining: 0.88, resetAt: new Date(Date.now() + 3600000).toISOString() } } }],
        };
    setImmediate(() => win.__agPrismMetricsResolve?.(req.id, snap));
  };

  // Capture setTimeout delays to verify bounded short backoff without sleeping real seconds
  const scheduled = [];
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const pendingTimers = new Map();
  let fakeTid = 1000;
  globalThis.setTimeout = (fn, ms, ...args) => {
    if (ms === 1500 || ms === 4000 || ms === 10000) {
      const id = fakeTid++;
      scheduled.push(ms);
      pendingTimers.set(id, () => fn(...args));
      return { id, unref: () => {} };
    }
    return origSetTimeout(fn, ms, ...args);
  };
  globalThis.clearTimeout = (t) => {
    if (t && typeof t === 'object' && pendingTimers.has(t.id)) {
      pendingTimers.delete(t.id);
      return;
    }
    return origClearTimeout(t);
  };

  const waitUntil = async (pred, timeoutMs = 1000) => {
    const deadline = Date.now() + timeoutMs;
    while (!pred() && Date.now() < deadline) {
      await new Promise((r) => origSetTimeout(r, 5));
    }
  };
  const ctl = telemetryMod.createTelemetryController({ window: win, document: doc });
  try {
    ctl.sync({ telemetryModule: 'auto' });
    await waitUntil(() => callCount >= 1 && scheduled.length >= 1, 1000);
    assert.equal(callCount, 1, 'Home cold-start must fire an initial non-blocking quota fetch');
    assert.deepEqual(scheduled, [1500], 'Empty quota groups on Home must schedule 1.5s short backoff retry');

    // Fire the 1.5s backoff timer -> receives non-empty quota groups & clears timers
    const retryFn = [...pendingTimers.values()][0];
    pendingTimers.clear();
    assert.equal(typeof retryFn, 'function');
    retryFn();
    await waitUntil(() => callCount >= 2 && (ctl.getLatestSnapshot()?.groups?.length || 0) >= 1, 1000);

    assert.equal(callCount, 2, 'Retry probe must re-fetch quota bypassing early empty cooldown');
    assert.equal(ctl.getLatestSnapshot()?.groups?.length, 1, 'Latest snapshot must hold recovered Gemini quota group');
    assert.ok(win.__agPrismMetricsLast?.get?.('')?.snap?.groups?.length === 1, '__agPrismMetricsLast must be updated with recovered home snapshot');
    assert.ok(renderedEvents.some((e) => e?.event === 'render' && e?.data?.groups?.length === 1), 'External bridge must receive render event after recovery');
    assert.equal(pendingTimers.size, 0, 'All recovery timers must clear once non-empty quota snapshot arrives');

    // External theme calling refresh() on Home must resolve live snapshot immediately
    const extRes = await ctl.refresh({ force: true });
    assert.equal(callCount, 3);
    assert.equal(extRes?.groups?.length, 1, 'refresh() on Home must fetch and return non-empty quota snapshot');
  } finally {
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
    ctl.destroy();
  }
});

test('Contract 6 (PR #517 / #516): pulse-vial-bridge emits .pv-qmark[data-pace-trend="fast|on_track|slow"] with style.left="<pct>%"', () => {
  const pvbSrc = fs.readFileSync(path.join(ROOT, 'pulse-vial-bridge.js'), 'utf8');
  assert.ok(pvbSrc.includes("qPc=(r,m0,w"), 'pulse-vial-bridge.js must include linear pace calculator qPc');
  assert.ok(pvbSrc.includes("'fast':dl>=th?'slow':'on_track'"), 'pulse-vial-bridge.js must normalize neutral paceTrend to on_track (never steady)');
  assert.equal(pvbSrc.includes("'steady'"), false, 'pulse-vial-bridge.js must not emit legacy steady paceTrend');
  assert.ok(pvbSrc.includes("c:j+'qmark',[D+'pace-trend']:pc.tr"), 'pulse-vial-bridge.js must render .pv-qmark[data-pace-trend]');
  assert.ok(pvbSrc.includes("mk[ST].left=f0(pc.ex*100)+'%'"), 'pulse-vial-bridge.js must position .pv-qmark with style.left="<pct>%"');
  assert.ok(pvbSrc.includes('#context-card .pv-qrow .pv-qbar{overflow:visible!important}'), '.pv-qbar must allow .pv-qmark overflow:visible');
  assert.ok(pvbSrc.includes(':host([data-pv-light="1"]) .pv-qmark'), '.pv-qmark must support light polarity');

  // Execute qPc directly to verify all 3 trends + idle edge
  const fnMatch = pvbSrc.match(/qPc=(.*?)(?=,ML=)/);
  assert.ok(fnMatch, 'Extractable qPc function');
  const qPc = vm.runInNewContext(`const N=null,WW='weekly';(${fnMatch[1]})`);
  const span5h = 18e6;
  assert.equal(qPc(0.20, span5h * 0.5, '5h')?.tr, 'fast');
  assert.equal(qPc(0.51, span5h * 0.5, '5h')?.tr, 'on_track');
  assert.equal(qPc(0.80, span5h * 0.5, '5h')?.tr, 'slow');
  assert.equal(qPc(1.0, span5h * 0.99, '5h'), null);
});

test('Contract 9 (Q7): pulse-vial-bridge uses subgrid alignment, consumes backend pace/expPct/paceTrend, keeps .pv-qval clean and puts ~ETA in row title', () => {
  const pvbSrc = fs.readFileSync(path.join(ROOT, 'pulse-vial-bridge.js'), 'utf8');
  assert.ok(pvbSrc.includes("pK.indexOf(o?.pace)"), 'rQ must consume backend pace field');
  assert.ok(pvbSrc.includes("o?.expPct"), 'rQ must consume backend expPct field');
  assert.ok(pvbSrc.includes("o?.etaMs"), 'rQ must consume backend etaMs field');
  assert.ok(pvbSrc.includes("em<m0*.95?' ~'"), 'rQ must compute compact ~ETA when depleting before reset');
  assert.ok(pvbSrc.includes('grid-template-columns:subgrid!important'), 'QP_CSS must align .pv-qbar tracks via subgrid');
  const pvbMod = require(path.join(ROOT, 'pulse-vial-bridge.js'));
  const { doc, win, body, mkNode } = createMiniDom('/c/99999999-9999-4999-8999-999999999999');
  const origCE = doc.createElement;
  doc.createElement = (tag) => {
    const el = origCE(tag);
    const origSA = el.setAttribute;
    el.setAttribute = (k, v) => { if (k === 'class') el.className = String(v); return origSA(k, v); };
    return el;
  };
  const conv = mkNode('div'); conv.setAttribute('data-testid', 'conversation-view');
  const footer = mkNode('div'); footer.className = 'agy-composer-footer';
  conv.appendChild(footer); body.appendChild(conv);
  const ctl = telemetryMod.createTelemetryController({ window: win, document: doc });
  let bridge = null;
  try {
    ctl.sync({ telemetryModule: 'on', telemetrySpeedCard: true, telemetryQuotaMode: 'both' });
    const sr = ctl.getPrimaryBar()?.shadowRoot;
    const ctxCard = sr?.getElementById('context-card');
    if (ctxCard) ctxCard.hidden = false;
    bridge = pvbMod.mountPulseVialBridge({ win, doc, autoPoll: false });
    const now = Date.now();
    const resetAt = new Date(now + 4 * 3600 * 1000).toISOString();
    win.__agPulseExternalBridge?.({
      event: 'render',
      host: ctl.getPrimaryBar(),
      conversationId: '99999999-9999-4999-8999-999999999999',
      data: {
        quotaContext: 'local:test',
        groups: [{
          id: 'gemini',
          name: 'Gemini',
          windows: {
            '5h': { available: true, remaining: 0.45, resetAt, etaMs: 90 * 60 * 1000, expPct: 72.5, paceTrend: 'fast', pace: 'tight' },
          },
        }],
        speed: { context: { usedFraction: 0.25, usedTokens: 12000, maxTokens: 512000, model: 'Gemini 4 Neon (High)' } },
      },
    });
    const paceEl = sr?.querySelector('.pv-pace');
    assert.equal(paceEl?.getAttribute('data-pace'), 'tight');
    const qmark = sr?.querySelector('.pv-qmark');
    assert.equal(qmark?.getAttribute('data-pace-trend'), 'fast');
    assert.equal(qmark?.style?.left, '72.5%');
    const qval = sr?.querySelector('.pv-qval');
    assert.doesNotMatch(qval?.textContent || '', /~/, '.pv-qval surface text must never append ~ETA tail');
    assert.match(qval?.textContent || '', /^45% · \d+h\d*m$/);
    const qrow = sr?.querySelector('.pv-qrow');
    assert.match(qrow?.getAttribute('title') || '', / · ~1h30m$/, 'row title tooltip must preserve compact ~ETA');
  } finally {
    bridge?.destroy?.();
    ctl.destroy();
  }
});

test('Contract 7 (#511) & Contract 8 (#512): hover leave bridge guard & :host data-pv-open + z-index:9999!important', async () => {
  const { doc, win, body, mkNode } = createMiniDom('/c/11111111-1111-1111-1111-111111111111');
  // Patch mini DOM with event dispatch + priority tracking on style.setProperty
  const attachDispatch = (node) => {
    const map = new Map();
    const origAdd = node.addEventListener;
    node.addEventListener = (t, fn) => {
      if (!map.has(t)) map.set(t, []);
      map.get(t).push(fn);
      origAdd(t, fn);
    };
    node.dispatch = (t, ev = {}) => {
      for (const fn of map.get(t) || []) fn({ target: node, currentTarget: node, stopPropagation() {}, preventDefault() {}, ...ev });
    };
    const origSetProp = node.style.setProperty;
    const prioMap = new Map();
    node.style.setProperty = (k, v, p = '') => { prioMap.set(k, p); origSetProp(k, v); };
    node.style.getPropertyPriority = (k) => prioMap.get(k) || '';
    const origRm = node.style.removeProperty;
    node.style.removeProperty = (k) => { prioMap.delete(k); origRm(k); };
    const origCreate = node.appendChild;
    node.appendChild = (ch) => { if (ch && !ch.dispatch) attachDispatch(ch); return origCreate(ch); };
    return node;
  };
  const origDocCreate = doc.createElement;
  doc.createElement = (tag) => attachDispatch(origDocCreate(tag));
  const origAttachShadow = mkNode('div').attachShadow;
  const origCreateEl = doc.createElement;
  doc.createElement = (tag) => {
    const el = origCreateEl(tag);
    const oldAs = el.attachShadow;
    el.attachShadow = (init) => {
      const sr = oldAs.call(el, init);
      attachDispatch(sr);
      return sr;
    };
    return el;
  };
  void origAttachShadow;

  const conv = attachDispatch(mkNode('div'));
  conv.setAttribute('data-testid', 'conversation-view');
  const footer = attachDispatch(mkNode('div'));
  footer.className = 'agy-composer-footer';
  conv.appendChild(footer);
  body.appendChild(conv);

  const ctl = telemetryMod.createTelemetryController({ window: win, document: doc });
  try {
    ctl.sync({ telemetryModule: 'on', telemetrySpeedCard: true, telemetryQuotaMode: 'both' });
    const bar = ctl.getPrimaryBar();
    assert.ok(bar);
    const sr = bar.shadowRoot;
    const ctxChip = sr.querySelector('button.chip[data-card="context"]');
    const ctxCard = sr.getElementById('context-card');
    const ctxChild = sr.getElementById('context-tokens');
    assert.ok(ctxChip && ctxCard && ctxChild);

    // Initially closed: no data-pv-open and no z-index inline override
    assert.equal(bar.hasAttribute('data-pv-open'), false);
    assert.equal(bar.style.getPropertyValue('z-index'), '');

    // Hover chip to open card (180ms hover-open delay)
    ctxChip.dispatch('pointerenter');
    await new Promise((r) => setTimeout(r, 230));
    assert.equal(ctxCard.hidden, false, 'Card must open after hover delay');
    assert.equal(bar.getAttribute('data-pv-open'), '1', '#512: host must stamp data-pv-open="1" when card opens');
    assert.equal(bar.style.getPropertyValue('z-index'), '9999', '#512: host must lift z-index to 9999 when card opens');
    assert.equal(bar.style.getPropertyPriority('z-index'), 'important', '#512: z-index must use !important');

    // #511: pointerleave on card with relatedTarget === card (Chromium ::after bridge), child, or host must NOT close after 220ms
    for (const rt of [ctxCard, ctxChild, bar]) {
      ctxCard.dispatch('pointerleave', { relatedTarget: rt });
      await new Promise((r) => setTimeout(r, 260));
      assert.equal(ctxCard.hidden, false, '#511: leaving card toward self/descendant/host must keep card open past 220ms');
    }
    ctxChip.dispatch('pointerleave', { relatedTarget: ctxCard });
    await new Promise((r) => setTimeout(r, 260));
    assert.equal(ctxCard.hidden, false, '#511: leaving chip toward open card must keep card open past 220ms');

    // Leaving card toward external body MUST close after 220ms and clear #512 host styles
    ctxCard.dispatch('pointerleave', { relatedTarget: body });
    await new Promise((r) => setTimeout(r, 270));
    assert.equal(ctxCard.hidden, true, 'Leaving card toward body must close after 220ms');
    assert.equal(bar.hasAttribute('data-pv-open'), false, '#512: host must clear data-pv-open on close');
    assert.equal(bar.style.getPropertyValue('z-index'), '', '#512: host must clear inline z-index on close');
  } finally {
    ctl.destroy();
  }
});
