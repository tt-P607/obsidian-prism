import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const skinMod = require(path.join(ROOT, 'vendor', 'pulse-dashboard', 'capsule-skin.js'));
const speedMod = require(path.join(ROOT, 'vendor', 'pulse-dashboard', 'telemetry-speed-card.js'));
const sqMod = require(path.join(ROOT, 'vendor', 'pulse-dashboard', 'side-question-cid.js'));
const stateMod = require(path.join(ROOT, 'vendor', 'pulse-dashboard', 'telemetry-shared-state.js'));
const runtimeMod = require(path.join(ROOT, 'vendor', 'pulse-dashboard', 'pulse-vial-runtime.js'));
const inlineMod = require(path.join(ROOT, 'vendor', 'pulse-dashboard', 'inline-fallback.js'));
const bridgeMod = require(path.join(ROOT, 'pulse-vial-bridge.js'));

const MAIN_CID = '11111111-aaaa-4111-8111-111111111111';
const BTW_CID = '22222222-bbbb-4222-8222-222222222222';

function makeEnv({ withDomBus = false, href = `vscode-file://vscode-app/c/${MAIN_CID}` } = {}) {
  const timers = new Map();
  let timerSeq = 1;
  const mos = [];
  const ros = [];
  const busSubs = new Map();
  const winListeners = new Map();
  const docListeners = new Map();

  const matchSingle = (el, tok) => {
    let r = tok.trim();
    if (!r) return false;
    const tag = r.match(/^[a-zA-Z0-9-]+/);
    if (tag) {
      if (el.tagName !== tag[0].toUpperCase()) return false;
      r = r.slice(tag[0].length);
    }
    for (const m of r.matchAll(/#([a-zA-Z0-9_-]+)/g)) if (el.getAttribute('id') !== m[1]) return false;
    for (const m of r.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
      const cls = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
      if (!cls.includes(m[1])) return false;
    }
    for (const m of r.matchAll(/\[([a-zA-Z0-9_-]+)(?:(\^)?=["']?([^"'\]]*)["']?)?\]/g)) {
      if (!el.hasAttribute(m[1])) return false;
      const v = el.getAttribute(m[1]) || '';
      if (m[3] !== undefined) {
        if (m[2] === '^' ? !v.startsWith(m[3]) : v !== m[3]) return false;
      }
    }
    return true;
  };
  const matchChain = (el, sel) => {
    const parts = sel.trim().split(/\s+/).filter(Boolean);
    if (!parts.length || !matchSingle(el, parts[parts.length - 1])) return false;
    let cur = el.parentElement;
    for (let i = parts.length - 2; i >= 0; i--) {
      let ok = false;
      while (cur) {
        if (matchSingle(cur, parts[i])) { ok = true; cur = cur.parentElement; break; }
        cur = cur.parentElement;
      }
      if (!ok) return false;
    }
    return true;
  };
  const matches = (el, sel) => String(sel).split(',').some((s) => matchChain(el, s.trim()));
  const walk = (root, fn) => { for (const c of root.children || []) { fn(c); walk(c, fn); } };

  const mkEl = (tag, ownerDoc) => {
    const attrs = new Map();
    const props = new Map();
    const listeners = new Map();
    const style = {
      setProperty(k, v) { props.set(k, String(v)); this[k] = String(v); },
      getPropertyValue(k) { return props.get(k) || this[k] || ''; },
      removeProperty(k) { props.delete(k); delete this[k]; },
    };
    const el = {
      tagName: String(tag).toUpperCase(),
      nodeType: 1,
      children: [],
      childNodes: [],
      parentElement: null,
      parentNode: null,
      ownerDocument: ownerDoc,
      shadowRoot: null,
      hidden: false,
      style,
      get id() { return attrs.get('id') || ''; },
      set id(v) { v ? attrs.set('id', String(v)) : attrs.delete('id'); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v)); },
      textContent: '',
      classList: {
        contains: (c) => (attrs.get('class') || '').split(/\s+/).includes(c),
        add: (c) => { const s = new Set((attrs.get('class') || '').split(/\s+/).filter(Boolean)); s.add(c); attrs.set('class', [...s].join(' ')); },
        remove: (c) => { const s = new Set((attrs.get('class') || '').split(/\s+/).filter(Boolean)); s.delete(c); attrs.set('class', [...s].join(' ')); },
      },
      get isConnected() {
        let p = this;
        while (p.parentElement) p = p.parentElement;
        return p === ownerDoc.documentElement || p === this.ownerShadowRootHost;
      },
      get firstChild() { return this.children[0] || null; },
      get firstElementChild() { return this.children[0] || null; },
      get nextSibling() {
        const list = this.parentElement?.children || [];
        const i = list.indexOf(this);
        return i >= 0 ? list[i + 1] || null : null;
      },
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      setAttribute: (k, v) => { attrs.set(k, String(v)); if (k === 'hidden') el.hidden = true; },
      removeAttribute: (k) => { attrs.delete(k); if (k === 'hidden') el.hidden = false; },
      hasAttribute: (k) => attrs.has(k),
      appendChild(c) {
        if (c.parentElement) c.remove();
        c.parentElement = c.parentNode = this;
        if (this.ownerShadowRootHost) c.ownerShadowRootHost = this.ownerShadowRootHost;
        this.children.push(c);
        this.childNodes = this.children;
        return c;
      },
      insertBefore(c, ref) {
        if (c.parentElement) c.remove();
        c.parentElement = c.parentNode = this;
        if (this.ownerShadowRootHost) c.ownerShadowRootHost = this.ownerShadowRootHost;
        const i = ref ? this.children.indexOf(ref) : -1;
        if (i >= 0) this.children.splice(i, 0, c); else this.children.push(c);
        this.childNodes = this.children;
        return c;
      },
      remove() {
        if (!this.parentElement) return;
        const list = this.parentElement.children;
        const i = list.indexOf(this);
        if (i >= 0) list.splice(i, 1);
        this.parentElement.childNodes = list;
        this.parentElement = this.parentNode = null;
      },
      contains(t) { let ok = t === this; if (!ok) walk(this, (n) => { if (n === t) ok = true; }); return ok; },
      matches: (s) => matches(el, s),
      closest(s) { let cur = el; while (cur && cur.nodeType === 1) { if (matches(cur, s)) return cur; cur = cur.parentElement; } return null; },
      querySelector(s) { let hit = null; walk(this, (n) => { if (!hit && matches(n, s)) hit = n; }); return hit; },
      querySelectorAll(s) { const out = []; walk(this, (n) => { if (matches(n, s)) out.push(n); }); return out; },
      getElementById(id) { let hit = null; walk(this, (n) => { if (!hit && n.id === id) hit = n; }); return hit; },
      getBoundingClientRect: () => ({ left: 100, right: 640, top: 200, bottom: 240, width: 540, height: 40 }),
      addEventListener(t, f) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(f); },
      removeEventListener(t, f) { listeners.get(t)?.delete(f); },
      dispatchEvent(ev) { for (const f of [...(listeners.get(ev.type) || [])]) f({ target: el, ...ev }); },
      attachShadow(opt) {
        const sr = mkEl('shadow-root', ownerDoc);
        sr.mode = opt?.mode || 'open';
        sr.host = el;
        sr.ownerShadowRootHost = el;
        el.shadowRoot = sr;
        return sr;
      },
    };
    return el;
  };

  const doc = {
    title: 'Antigravity',
    hidden: false,
    activeElement: null,
    createElement: (t) => mkEl(t, doc),
    addEventListener(t, f) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(f); },
    removeEventListener(t, f) { docListeners.get(t)?.delete(f); },
    getElementById: (id) => doc.documentElement.getElementById(id),
    querySelector: (s) => doc.documentElement.querySelector(s),
    querySelectorAll: (s) => doc.documentElement.querySelectorAll(s),
  };
  doc.documentElement = mkEl('html', doc);
  doc.body = mkEl('body', doc);
  doc.documentElement.appendChild(doc.body);

  const mainView = mkEl('div', doc);
  mainView.setAttribute('data-testid', 'conversation-view');
  mainView.setAttribute('data-cascade-id', MAIN_CID);
  const mainBox = mkEl('div', doc);
  mainBox.setAttribute('data-testid', 'agent-input-box');
  const mainFooter = mkEl('div', doc);
  mainFooter.setAttribute('class', 'agy-composer-footer');
  const sendBtn = mkEl('button', doc);
  mainFooter.appendChild(sendBtn);
  mainBox.appendChild(mainFooter);
  mainView.appendChild(mainBox);
  doc.body.appendChild(mainView);

  const auxPane = mkEl('div', doc);
  auxPane.setAttribute('data-testid', 'aux-pane-split');
  const sideBody = mkEl('div', doc);
  sideBody.setAttribute('data-side-panel-body', 'true');
  sideBody.setAttribute('data-side-panel-maximized', 'true');
  const sqPanel = mkEl('div', doc);
  sqPanel.setAttribute('data-testid', 'side-question-panel');
  sqPanel.setAttribute('data-cascade-id', BTW_CID);
  const sqBox = mkEl('div', doc);
  sqBox.setAttribute('data-testid', 'agent-input-box');
  const sqFooter = mkEl('div', doc);
  sqFooter.setAttribute('class', 'agy-composer-footer');
  sqFooter.appendChild(mkEl('button', doc));
  sqBox.appendChild(sqFooter);
  sqPanel.appendChild(sqBox);
  sideBody.appendChild(sqPanel);
  auxPane.appendChild(sideBody);
  doc.body.appendChild(auxPane);

  const url = new URL(href);
  const win = {
    document: doc,
    location: { href: url.href, pathname: url.pathname, search: url.search, hash: url.hash },
    innerWidth: 1280,
    innerHeight: 800,
    navigator: { language: 'zh-CN', languages: ['zh-CN'] },
    __agPrismCapsuleSkin: skinMod,
    __agCsTelemetrySpeedCard: speedMod,
    __agCsSideQuestionCid: sqMod,
    __agPrismTelemetryState: stateMod,
    __agCsPulseVialRuntime: runtimeMod,
    __agCsPulseVialBridge: bridgeMod,
    setTimeout(fn, ms) {
      const id = timerSeq++;
      const t = setTimeout(() => { timers.delete(id); fn(); }, Math.min(ms, 5));
      t.unref?.();
      timers.set(id, t);
      return id;
    },
    clearTimeout(id) { const t = timers.get(id); if (t) { clearTimeout(t); timers.delete(id); } },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    addEventListener(t, f) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(f); },
    removeEventListener(t, f) { winListeners.get(t)?.delete(f); },
    MutationObserver: class {
      constructor(cb) { this.cb = cb; this.active = true; mos.push(this); }
      observe(target, opt) { this.target = target; this.opt = opt; }
      disconnect() { this.active = false; }
    },
    ResizeObserver: class {
      constructor(cb) { this.cb = cb; this.active = true; ros.push(this); }
      observe(target) { this.target = target; }
      disconnect() { this.active = false; }
    },
  };
  win.window = win;
  win.globalThis = win;

  if (withDomBus) {
    win.__agDomBus = {
      subscribe(id, cb) {
        busSubs.set(id, cb);
        return () => busSubs.delete(id);
      },
      observeSize() {
        const key = `ro-${Math.random()}`;
        busSubs.set(key, () => {});
        return () => busSubs.delete(key);
      },
    };
  }

  return {
    win, doc, mainView, mainFooter, sideBody, sqPanel, sqFooter,
    mos, ros, timers, busSubs,
    setLocation(nextHref) {
      const u = new URL(nextHref);
      win.location.href = u.href;
      win.location.pathname = u.pathname;
      win.location.search = u.search;
      win.location.hash = u.hash;
    },
    activeTimers: () => timers.size,
    activeMos: () => mos.filter((m) => m.active).length,
    activeRos: () => ros.filter((r) => r.active).length,
  };
}

const makeSnap = (cid, pct, tps = 80) => ({
  connection: 'live',
  quotaContext: 'acct-1',
  speed: {
    conversationId: cid,
    model: 'Gemini 4',
    tps,
    latestTps: tps,
    ttftSeconds: 0.35,
    rounds: 4,
    context: { model: 'Gemini 4', usedTokens: Math.round(512000 * pct), maxTokens: 512000, usedFraction: pct, sampledAt: Date.now() },
  },
  groups: [{ id: 'gemini', name: 'Gemini', windows: { '5h': { available: true, remaining: 0.8, resetAt: Date.now() + 3600000 } } }],
});

test('10WH-E1: dual-input + [data-side-panel-maximized] focus flip keeps main cid and non-zero snapshot, while real /workspace exit clears cid', async () => {
  const env = makeEnv({ withDomBus: true });
  env.win.__agPrismMetricsCall = (raw) => {
    const req = JSON.parse(raw);
    const cid = req?.input?.conversationId;
    const snap = cid === BTW_CID ? makeSnap(BTW_CID, 0.14, 95) : makeSnap(MAIN_CID, 0.42, 72);
    queueMicrotask(() => env.win.__agPrismMetricsResolve?.(req.id, snap));
  };

  const ctrl = inlineMod.createTelemetryController({ window: env.win, document: env.doc });
  const bridge = bridgeMod.mountPulseVialBridge({ win: env.win, doc: env.doc, autoPoll: false });
  try {
    ctrl.sync({ telemetryModule: 'on', telemetryMetrics: 'auto,speed,context' });
    await ctrl.refresh({ immediate: true });
    const mainBar = ctrl.getBarForView(env.mainFooter);
    const sideBar = ctrl.getBarForView(env.sqFooter);
    assert.ok(mainBar && sideBar, 'both main and side bars must mount');
    assert.equal(ctrl.getSnapshotForBar(mainBar)?.speed?.context?.usedFraction, 0.42);
    assert.equal(mainBar.shadowRoot.getElementById('context-percent')?.textContent, '42%');

    // Simulate focus flip to maximized /btw side panel while main view loses explicit [data-cascade-id] temporarily
    env.mainView.removeAttribute('data-cascade-id');
    env.doc.activeElement = env.sqFooter;
    bridge.setActiveHost(env.sqFooter);
    await ctrl.refresh({ immediate: true });

    // Main pane must retain its MAIN_CID snapshot and never flash 0% / null
    assert.equal(ctrl.getSnapshotForBar(mainBar)?.speed?.conversationId, MAIN_CID);
    assert.equal(ctrl.getSnapshotForBar(mainBar)?.speed?.context?.usedFraction, 0.42);
    assert.equal(mainBar.shadowRoot.getElementById('context-percent')?.textContent, '42%');
    // Side panel stays isolated to BTW_CID
    assert.equal(ctrl.getSnapshotForBar(sideBar)?.speed?.conversationId, BTW_CID);

    // Real navigation away to /workspace (no conversation UUID in URL and main DOM has no cid) must clear main cid
    env.setLocation('vscode-file://vscode-app/workspace');
    env.sideBody.removeAttribute('data-side-panel-maximized');
    env.sqPanel.remove();
    const resolvedAfterExit = stateMod.resolveHostCidStable(mainBar, env.win, env.doc, null, false, sqMod, MAIN_CID, true, false);
    assert.equal(resolvedAfterExit, null, 'exiting conversation route to /workspace must clear main cid');
  } finally {
    bridge.destroy();
    ctrl.destroy();
  }
});

test('10WH-E2: Borealis external theme <style> inside #ag-prism-pulse-bar open Shadow DOM survives sync/refresh/mode toggle', async () => {
  const env = makeEnv({ withDomBus: true });
  env.win.__agPrismMetricsCall = (raw) => {
    const req = JSON.parse(raw);
    queueMicrotask(() => env.win.__agPrismMetricsResolve?.(req.id, makeSnap(MAIN_CID, 0.36, 88)));
  };
  const ctrl = inlineMod.createTelemetryController({ window: env.win, document: env.doc });
  const bridge = bridgeMod.mountPulseVialBridge({ win: env.win, doc: env.doc, autoPoll: false });
  try {
    ctrl.sync({ telemetryModule: 'on', telemetryMetrics: 'auto,speed,ttft,cache,context' });
    await ctrl.refresh({ immediate: true });
    const bar = ctrl.getPrimaryBar();
    assert.equal(bar?.shadowRoot?.mode, 'open');

    const extStyle = env.doc.createElement('style');
    extStyle.setAttribute('data-borealis-theme', '1');
    extStyle.textContent = '.bar{border-radius:12px}';
    bar.shadowRoot.appendChild(extStyle);

    await bridge.sync();
    bridge.setVialEnabled(false);
    bridge.setVialEnabled(true);
    await ctrl.refresh({ immediate: true });

    const kept = bar.shadowRoot.querySelector('style[data-borealis-theme="1"]');
    assert.ok(kept, 'external theme <style> must survive pulse-vial-bridge sync & mode toggle');
    assert.equal(kept.textContent, '.bar{border-radius:12px}');
  } finally {
    bridge.destroy();
    ctrl.destroy();
  }
});

test('10WH-E3: root pulse-vial-bridge.js is readable multi-line source (>100 && <=780 lines, <36,864B, clean hygiene)', () => {
  const p = path.join(ROOT, 'pulse-vial-bridge.js');
  const buf = fs.readFileSync(p);
  const src = buf.toString('utf8');
  const lines = src.split('\n').length;
  assert.ok(lines > 100 && lines <= 780, `pulse-vial-bridge.js line count must be in (100, 780], got ${lines}`);
  assert.ok(buf.length < 36864, `pulse-vial-bridge.js must stay < 36,864 B, got ${buf.length}`);
  assert.equal(src.includes('\r'), false, 'must use LF line endings');
  assert.equal(src.includes('innerHTML'), false, 'must not contain innerHTML');
  assert.equal(src.includes(':has('), false, 'must not contain :has(');
  assert.ok(src.includes('grid-template-columns:subgrid!important'), 'must preserve subgrid quota alignment');
});

test('10WH-E4: __agDomBus deduplication and hot teardown leave 0 lingering timers, MO, RO, or bus subscriptions', async () => {
  const env = makeEnv({ withDomBus: true });
  env.win.__agPrismMetricsCall = (raw) => {
    const req = JSON.parse(raw);
    queueMicrotask(() => env.win.__agPrismMetricsResolve?.(req.id, makeSnap(MAIN_CID, 0.28, 66)));
  };
  const ctrl = inlineMod.createTelemetryController({ window: env.win, document: env.doc });
  const bridge = bridgeMod.mountPulseVialBridge({ win: env.win, doc: env.doc, autoPoll: false });
  ctrl.sync({ telemetryModule: 'on', telemetryMetrics: 'auto,speed,context' });
  await ctrl.refresh({ immediate: true });
  await bridge.sync();

  // With __agDomBus active, global seat/blur/pv-attr/pv-cid observers reuse the shared bus instead of spawning redundant native MOs
  assert.ok(env.busSubs.size >= 2, 'should subscribe via __agDomBus');
  assert.ok(env.activeRos() === 0, 'size observation should route through __agDomBus.observeSize');

  bridge.destroy();
  ctrl.destroy();
  assert.equal(env.activeTimers(), 0, '0 lingering timers after teardown');
  assert.equal(env.activeMos(), 0, '0 lingering MutationObservers after teardown');
  assert.equal(env.activeRos(), 0, '0 lingering ResizeObservers after teardown');
  assert.equal(env.busSubs.size, 0, '0 lingering __agDomBus subscriptions after teardown');
});
