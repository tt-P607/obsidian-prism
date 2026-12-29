// 10WH Agent #7 regression & equivalence tests:
// Ch26 host-perf-accelerator delta turn WeakMap caching + conv-state-bridge Fiber TTL & dirty-row caching
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const cdp = require(path.join(ROOT, 'cdp.js'));

function parseSimple(sel) {
  const attrs = [];
  const rest = sel.replace(/\[([^\]=~|^$*]+)(?:([~|^$*]?=)"([^"]*)"(?:\s*i)?)?\]/g, (_, k, op, v) => {
    attrs.push([k.trim(), op || '', v]);
    return '';
  }).trim();
  let tag = null, id = null;
  const classes = [];
  const re = /([#.])?([a-zA-Z0-9_-]+)|(\*)/g;
  let m;
  while ((m = re.exec(rest))) {
    if (m[3] === '*') continue;
    if (m[1] === '#') id = m[2];
    else if (m[1] === '.') classes.push(m[2]);
    else if (m[2]) tag = m[2].toUpperCase();
  }
  return { tag, id, classes, attrs };
}
function splitTop(str, d) {
  const out = []; let p = 0, sq = 0, q = '', st = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = ''; continue; }
    if (c === '"' || c === "'") { q = c; continue; }
    if (c === '(') p++; else if (c === ')') p--;
    else if (c === '[') sq++; else if (c === ']') sq--;
    else if (!p && !sq && c === d) { const s = str.slice(st, i).trim(); if (s) out.push(s); st = i + 1; }
  }
  const s = str.slice(st).trim(); if (s) out.push(s); return out;
}
const selCache = new Map();
function compSel(s) {
  let c = selCache.get(s); if (c) return c;
  c = splitTop(s, ',').map((br) => {
    const tks = []; let p = 0, sq = 0, q = '', buf = '';
    const fl = () => { const t = buf.trim(); if (t) tks.push({ t: 's', v: t }); buf = ''; };
    for (let i = 0; i < br.length; i++) {
      const ch = br[i];
      if (q) { buf += ch; if (ch === '\\' && i + 1 < br.length) buf += br[++i]; else if (ch === q) q = ''; continue; }
      if (ch === '"' || ch === "'") { q = ch; buf += ch; continue; }
      if (ch === '(') { p++; buf += ch; continue; } if (ch === ')') { p--; buf += ch; continue; }
      if (ch === '[') { sq++; buf += ch; continue; } if (ch === ']') { sq--; buf += ch; continue; }
      if (!p && !sq && (ch === ' ' || ch === '>' || ch === '\t')) {
        fl(); if (ch === '>') tks.push({ t: 'c', v: '>' }); else if (tks.length && tks[tks.length - 1].t === 's') tks.push({ t: 'c', v: ' ' });
      } else buf += ch;
    }
    fl();
    const parts = []; let comb = null;
    for (const tk of tks) { if (tk.t === 'c') comb = tk.v === '>' ? '>' : (comb || ' '); else { parts.push({ comb, sp: parseSimple(tk.v) }); comb = null; } }
    return parts;
  });
  selCache.set(s, c); return c;
}
const matchSp = (el, sp) => {
  if (!el || el.nodeType !== 1) return false;
  if (sp.tag && el.tagName !== sp.tag) return false;
  if (sp.id && el.id !== sp.id) return false;
  for (const c of sp.classes) if (!el._cs.has(c)) return false;
  for (const [k, op, v] of sp.attrs) {
    if (!el._at.has(k)) return false;
    if (op) {
      const av = el._at.get(k);
      if (op === '=' && av !== v) return false;
      if (op === '^=' && !av.startsWith(v)) return false;
      if (op === '$=' && !av.endsWith(v)) return false;
      if (op === '*=' && !av.includes(v)) return false;
    }
  }
  return true;
};
const matchBr = (el, parts) => {
  let i = parts.length - 1; if (i < 0 || !matchSp(el, parts[i].sp)) return false;
  let cur = el;
  while (i > 0) {
    const c = parts[i--].comb, sp = parts[i].sp;
    if (c === '>') { cur = cur.parentElement; if (!matchSp(cur, sp)) return false; }
    else { let p = cur.parentElement; while (p && !matchSp(p, sp)) p = p.parentElement; if (!p) return false; cur = p; }
  }
  return true;
};

function createInstrumentedDom({ themeId = 'classic' } = {}) {
  const stats = { qs: 0, qsa: 0, vis: 0, cl: 0 };
  const byId = new Map();
  const mkTxt = (s) => ({ nodeType: 3, data: s, nodeValue: s, parentElement: null, parentNode: null, isConnected: true });
  const mkEl = (tag = 'div', attrs = {}) => {
    const _at = new Map(), _cs = new Set(), children = [], childNodes = [];
    let _cls = '';
    const el = {
      nodeType: 1, tagName: tag.toUpperCase(), nodeName: tag.toUpperCase(), id: '', hidden: false, isConnected: true,
      get className() { return _cls; },
      set className(v) { _cls = String(v ?? ''); _at.set('class', _cls); _cs.clear(); for (const c of _cls.split(/\s+/)) if (c) _cs.add(c); },
      parentElement: null, parentNode: null, _at, _cs, children, childNodes, dataset: {},
      style: { display: '', visibility: '', setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
      classList: {
        add(...cs) { for (const c of cs) if (c) _cs.add(c); el.className = [..._cs].join(' '); _at.set('class', el.className); },
        remove(...cs) { for (const c of cs) _cs.delete(c); el.className = [..._cs].join(' '); _at.set('class', el.className); },
        contains(c) { return _cs.has(c); },
      },
      get firstChild() { return childNodes[0] || null; },
      get firstElementChild() { return children[0] || null; },
      get lastElementChild() { return children[children.length - 1] || null; },
      get textContent() { if (this._t !== undefined) return this._t; let s = ''; for (const c of childNodes) s += c.nodeType === 3 ? c.data : c.textContent; return s; },
      set textContent(v) { this._t = String(v ?? ''); children.length = 0; childNodes.length = 0; if (this._t) { const tn = mkTxt(this._t); tn.parentElement = tn.parentNode = this; childNodes.push(tn); } },
      getAttribute(k) { return _at.has(k) ? _at.get(k) : null; },
      hasAttribute(k) { return _at.has(k); },
      setAttribute(k, v) {
        const sv = String(v);
        _at.set(k, sv);
        if (k === 'id') { if (this.id && byId.get(this.id) === this) byId.delete(this.id); this.id = sv; if (sv) byId.set(sv, this); }
        else if (k === 'class') { this.className = sv; _cs.clear(); for (const c of sv.split(/\s+/)) if (c) _cs.add(c); }
      },
      removeAttribute(k) { _at.delete(k); if (k === 'id' && byId.get(this.id) === this) { byId.delete(this.id); this.id = ''; } },
      appendChild(c) { if (!c) return c; if (c.parentNode?.removeChild) c.parentNode.removeChild(c); c.parentElement = c.parentNode = this; childNodes.push(c); if (c.nodeType === 1) children.push(c); if (c.id) byId.set(c.id, c); this._t = undefined; c.isConnected = true; return c; },
      removeChild(c) { const ni = childNodes.indexOf(c); if (ni >= 0) childNodes.splice(ni, 1); const ei = children.indexOf(c); if (ei >= 0) children.splice(ei, 1); c.parentElement = c.parentNode = null; c.isConnected = false; return c; },
      remove() { this.parentNode?.removeChild?.(this); },
      contains(o) { for (let c = o; c; c = c.parentElement || c.parentNode) if (c === this) return true; return false; },
      closest(s) { stats.cl++; const brs = compSel(s); for (let c = this; c && c.nodeType === 1; c = c.parentElement) for (const b of brs) if (matchBr(c, b)) return c; return null; },
      querySelector(s) {
        stats.qs++; const brs = compSel(s), st = [];
        for (let i = this.children.length - 1; i >= 0; i--) st.push(this.children[i]);
        while (st.length) {
          const cur = st.pop(); stats.vis++;
          for (const b of brs) if (matchBr(cur, b)) return cur;
          for (let i = cur.children.length - 1; i >= 0; i--) st.push(cur.children[i]);
        }
        return null;
      },
      querySelectorAll(s) {
        stats.qsa++; const brs = compSel(s), out = [], st = [];
        for (let i = this.children.length - 1; i >= 0; i--) st.push(this.children[i]);
        while (st.length) {
          const cur = st.pop(); stats.vis++;
          for (const b of brs) if (matchBr(cur, b)) { out.push(cur); break; }
          for (let i = cur.children.length - 1; i >= 0; i--) st.push(cur.children[i]);
        }
        return out;
      },
      addEventListener() {}, removeEventListener() {},
    };
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };
  const html = mkEl('html', { 'data-ag-cs-style': '1', 'data-ag-theme-id': themeId, 'data-ag-cs-host-perf': '1', 'data-ag-cs-stream-active': '1', 'data-ag-cs-perf-mode': 'balanced' });
  const head = mkEl('head'), body = mkEl('body'); html.appendChild(head); html.appendChild(body);
  const doc = {
    documentElement: html, head, body, hidden: false, readyState: 'complete',
    createElement: (t) => mkEl(t), createElementNS: (_, t) => mkEl(t), createTextNode: mkTxt,
    getElementById: (id) => byId.get(id) || null,
    querySelector: (s) => html.querySelector(s), querySelectorAll: (s) => html.querySelectorAll(s),
    addEventListener() {}, removeEventListener() {},
  };
  const reset = () => { stats.qs = stats.qsa = stats.vis = stats.cl = 0; };
  return { doc, html, head, body, mkEl, mkTxt, stats, reset };
}

function loadWithClock(rel, doc, clock, extras = {}) {
  const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const ctx = {
    console,
    setTimeout: (fn) => clock.push(fn),
    clearTimeout: (id) => clock.del(id),
    requestAnimationFrame: (fn) => clock.push(() => fn(clock.now())),
    cancelAnimationFrame: (id) => clock.del(id),
    Date: Object.assign(function (...a) { return new Date(...a); }, Date, { now: () => clock.now() }),
    Math, Object, Array, Set, Map, WeakMap, WeakSet, RegExp, JSON, String, Number, Boolean, Promise, Error, Infinity, NaN, isFinite, parseInt, parseFloat,
    performance: { now: () => clock.now() },
    MutationObserver: class { constructor(cb) { this.cb = cb; } observe() {} disconnect() {} takeRecords() { return []; } },
    IntersectionObserver: class { constructor(cb) { this.cb = cb; } observe() {} unobserve() {} disconnect() {} },
    ResizeObserver: class { constructor(cb) { this.cb = cb; } observe() {} unobserve() {} disconnect() {} },
    document: doc,
    CustomEvent: class CustomEvent { constructor(t, i = {}) { this.type = t; this.detail = i.detail; } },
    ...extras,
  };
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.runInNewContext(code, ctx, { filename: rel });
  return ctx;
}

function makeClock(start = 10000) {
  let t = start, seq = 1;
  const q = new Map();
  return {
    now: () => t,
    tick: (ms) => { t += ms; },
    push: (fn) => { const id = seq++; q.set(id, fn); return id; },
    del: (id) => q.delete(id),
    flush: () => { const ls = [...q.entries()]; q.clear(); for (const [, fn] of ls) fn(); },
  };
}

test('10WH host-perf: 500-turn streaming skips stable historical turns via WeakMap cache & tracks dirty/new/tail/running transitions', () => {
  const dom = createInstrumentedDom();
  const root = dom.mkEl('div', { id: 'root' }); dom.body.appendChild(root);
  const cv = dom.mkEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': 'c-0' });
  const vp = dom.mkEl('div', { 'data-testid': 'autoscroll-viewport' });
  const wrap = dom.mkEl('div', { class: 'flex flex-col' });
  vp.appendChild(wrap); cv.appendChild(vp); root.appendChild(cv);
  for (let i = 0; i < 500; i++) {
    const outer = dom.mkEl('div', { class: 'turn-wrap' });
    const msg = dom.mkEl('div', { 'data-testid': i % 2 ? 'agent-response' : 'user-message' });
    const body = dom.mkEl('div');
    for (let k = 0; k < 6; k++) body.appendChild(dom.mkEl('span'));
    msg.appendChild(body); outer.appendChild(msg); wrap.appendChild(outer);
  }
  const clock = makeClock();
  const busCtx = loadWithClock('src/runtime/dom-bus.js', dom.doc, clock);
  const domBus = busCtx.__agPrismDomBus; domBus.attach(dom.doc, busCtx);
  const hpCtx = loadWithClock('src/runtime/host-perf-accelerator.js', dom.doc, clock, { __agPrismDomBus: domBus });
  const hp = hpCtx.__agPrismHostPerfFactory.mountHostPerfAccelerator({ root: hpCtx, doc: dom.doc, config: { hostPerf: 'on', performanceMode: 'balanced', motionLevel: 'ultra' } });
  try {
    assert.equal(hp.getStatus().histTurnsCount, 498);
    assert.equal(wrap.children[0].getAttribute('data-ag-hp-hist'), '1');
    assert.equal(wrap.children[497].getAttribute('data-ag-hp-hist'), '1');
    assert.equal(wrap.children[498].getAttribute('data-ag-hp-hist'), null);
    assert.equal(wrap.children[499].getAttribute('data-ag-hp-hist'), null);

    // 20 streaming ticks into the tail turn visit far fewer than 500 turns' worth of nodes
    dom.reset();
    for (let i = 0; i < 20; i++) {
      clock.tick(65);
      const chunk = dom.mkEl('div', { class: 'stream-chunk' });
      chunk.appendChild(dom.mkEl('span'));
      wrap.lastElementChild.appendChild(chunk);
      domBus.replayRecords([{ type: 'childList', target: wrap, addedNodes: [chunk], removedNodes: [] }]);
      clock.flush();
    }
    assert.ok(dom.stats.vis < 200, `Expected < 200 visited nodes across 20 streaming ticks, got ${dom.stats.vis}`);

    // Inserting status-task-running into historical turn #100 immediately lifts data-ag-hp-hist
    const runBadge = dom.mkEl('div', { 'data-testid': 'status-task-running' });
    wrap.children[100].appendChild(runBadge);
    domBus.replayRecords([{ type: 'childList', target: wrap.children[100], addedNodes: [runBadge], removedNodes: [] }]);
    clock.tick(65); clock.flush();
    assert.equal(wrap.children[100].getAttribute('data-ag-hp-hist'), null, 'Dirty historical turn with running indicator must un-offload');
    assert.equal(hp.getStatus().histTurnsCount, 497);

    // Removing status-task-running re-marks historical turn #100
    runBadge.remove();
    domBus.replayRecords([{ type: 'childList', target: wrap.children[100], addedNodes: [], removedNodes: [runBadge] }]);
    clock.tick(65); clock.flush();
    assert.equal(wrap.children[100].getAttribute('data-ag-hp-hist'), '1');
    assert.equal(hp.getStatus().histTurnsCount, 498);

    // Appending a new turn demotes old #498 into hist and leaves new last 2 un-offloaded
    const newTurn = dom.mkEl('div', { class: 'turn-wrap' });
    newTurn.appendChild(dom.mkEl('div', { 'data-testid': 'user-message' }));
    wrap.appendChild(newTurn);
    domBus.replayRecords([{ type: 'childList', target: wrap, addedNodes: [newTurn], removedNodes: [] }]);
    clock.tick(65); clock.flush();
    assert.equal(wrap.children[498].getAttribute('data-ag-hp-hist'), '1');
    assert.equal(wrap.children[499].getAttribute('data-ag-hp-hist'), null);
    assert.equal(wrap.children[500].getAttribute('data-ag-hp-hist'), null);
    assert.equal(hp.getStatus().histTurnsCount, 499);
  } finally {
    hp.destroy(); domBus.dispose();
  }
});

test('10WH conv-state-bridge: TTL Fiber gating, zero-DOM steady-state row cache, external attr wipe self-heal, React row replacement & Borealis guard', () => {
  const dom = createInstrumentedDom({ themeId: 'classic' });
  const root = dom.mkEl('div', { id: 'root' }); dom.body.appendChild(root);
  const sb = dom.mkEl('aside', { 'data-testid': 'conversation-list-sidebar' });
  const summaries = {};
  const makeRow = (cid) => {
    const r = dom.mkEl('div', { 'data-testid': 'conversation-row-sidebar', 'data-cascade-id': cid });
    for (let k = 0; k < 8; k++) r.appendChild(dom.mkEl('span'));
    const slot = dom.mkEl('div', { class: 'agy-row-status' });
    slot.appendChild(dom.mkEl('span', { 'data-status': 'done', 'aria-label': 'Idle' }));
    r.appendChild(slot);
    return r;
  };
  for (let i = 0; i < 600; i++) {
    const cid = `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`;
    summaries[cid] = { status: i === 0 ? 2 : 1, lastModifiedTime: 1700000000000 - i * 1000, notFullyIdle: i === 0, waitingSteps: [] };
    sb.appendChild(makeRow(cid));
  }
  root.appendChild(sb);
  const cv = dom.mkEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': '00000000-0000-0000-0000-000000000000' });
  cv.__reactFiber$t = { memoizedProps: { steps: [{ status: 8 }] } };
  root.appendChild(cv);

  const storeSubs = new Set();
  const store = {
    getState: () => ({ trajectorySummaries: { summaries, indexes: {} }, conversation: { convoState: { cascadeId: '00000000-0000-0000-0000-000000000000' } } }),
    subscribe: (fn) => { storeSubs.add(fn); return () => storeSubs.delete(fn); },
  };
  const clock = makeClock(20000);
  const busCtx = loadWithClock('src/runtime/dom-bus.js', dom.doc, clock);
  const domBus = busCtx.__agPrismDomBus; domBus.attach(dom.doc, busCtx);
  const csbCtx = loadWithClock('src/runtime/conv-state-bridge.js', dom.doc, clock, { __agPrismDomBus: domBus });
  const csb = csbCtx.__agPrismConvStateBridgeFactory.mountConvStateBridge({ root: csbCtx, doc: dom.doc, hostStore: store, hostAgentMgr: { peek: () => null } });

  try {
    // 1. High-frequency store streaming respects OPEN_VIEW_TTL_MS=200 & performs 0 sidebar DOM queries
    const fw0 = csb.getDebugState().fiberWalkCount;
    dom.reset();
    for (let i = 0; i < 40; i++) {
      clock.tick(45);
      summaries['00000000-0000-0000-0000-000000000000'].lastModifiedTime += 45;
      for (const fn of storeSubs) fn();
      clock.flush();
    }
    const fwDelta = csb.getDebugState().fiberWalkCount - fw0;
    assert.ok(fwDelta <= 10, `Expected <= 10 Fiber walks across 40 ticks @ 45ms (1.8s), got ${fwDelta}`);
    assert.equal(dom.stats.vis, 0, `Steady-state streaming must visit 0 sidebar DOM nodes, got ${dom.stats.vis}`);

    // 2. Lifecycle transition (status 2 -> 1) immediately re-walks Fiber without waiting for TTL
    const fwBeforeFlip = csb.getDebugState().fiberWalkCount;
    summaries['00000000-0000-0000-0000-000000000000'].status = 1;
    summaries['00000000-0000-0000-0000-000000000000'].notFullyIdle = false;
    clock.tick(10);
    for (const fn of storeSubs) fn();
    clock.flush();
    assert.equal(csb.getDebugState().fiberWalkCount, fwBeforeFlip + 1, 'Status transition 2->1 must bypass TTL immediately');
    assert.equal(sb.children[0].getAttribute('data-ag-conv-state'), 'idle');

    // 3. External wipe of data-ag-conv-state self-heals on next pass & waiting badge mounts accurately
    summaries['00000000-0000-0000-0000-000000000007'].waitingSteps = [{ requestedInteraction: { interaction: { case: 'permission' } } }];
    csb.scanNow();
    assert.equal(sb.children[7].getAttribute('data-ag-conv-state'), 'approval');
    assert.ok(sb.children[7].querySelector('.ag-cs-conv-state-badge[data-state="approval"]'));
    sb.children[7].removeAttribute('data-ag-conv-state');
    csb.scanNow();
    assert.equal(sb.children[7].getAttribute('data-ag-conv-state'), 'approval', 'Wiped attribute must self-heal immediately');

    // 4. Switching to external theme (Borealis) strips Classic badge while preserving data-ag-conv-* contract
    dom.html.setAttribute('data-ag-theme-id', 'borealis');
    domBus.replayRecords([{ type: 'attributes', target: dom.html, attributeName: 'data-ag-theme-id' }]);
    clock.flush();
    assert.equal(dom.doc.querySelectorAll('.ag-cs-conv-state-badge').length, 0);
    assert.equal(sb.children[7].getAttribute('data-ag-conv-state'), 'approval');
    assert.equal(sb.children[7].getAttribute('data-ag-conv-waiting-kind'), 'approval');

    // 5. Full React sidebar row replacement creates fresh nodes -> WeakMap misses cleanly and re-tags all new nodes
    dom.html.setAttribute('data-ag-theme-id', 'classic');
    for (const old of [...sb.children]) old.remove();
    const freshNodes = [];
    for (let i = 0; i < 12; i++) {
      const cid = `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`;
      const nr = makeRow(cid);
      sb.appendChild(nr);
      freshNodes.push(nr);
    }
    summaries['00000000-0000-0000-0000-000000000002'].latestExecutorTerminationReason = 1;
    csb.scanNow();
    assert.equal(freshNodes[2].getAttribute('data-ag-conv-state'), 'error');
    assert.equal(freshNodes[7].getAttribute('data-ag-conv-state'), 'approval');
    assert.ok(freshNodes[7].querySelector('.ag-cs-conv-state-badge[data-state="approval"]'));
    assert.equal(freshNodes[1].getAttribute('data-ag-conv-state'), 'idle');
  } finally {
    csb.destroy(); domBus.dispose();
  }
});

test('10WH hard budgets: conv-state-bridge.js <= 40,960 B, host-perf-accelerator.js <= 24,576 B & Ch26 <= 57,344 B', () => {
  const csbPath = path.join(ROOT, 'src', 'runtime', 'conv-state-bridge.js');
  const hpPath = path.join(ROOT, 'src', 'runtime', 'host-perf-accelerator.js');
  const csbBytes = fs.statSync(csbPath).size;
  const hpBytes = fs.statSync(hpPath).size;
  assert.ok(csbBytes <= 40960, `conv-state-bridge.js (${csbBytes} B) must be <= 40,960 B`);
  assert.ok(hpBytes <= 24576, `host-perf-accelerator.js (${hpBytes} B) must be <= 24,576 B`);
  assert.ok(fs.readFileSync(hpPath, 'utf8').split('\n').length <= 500, 'host-perf-accelerator.js must be <= 500 lines');
  assert.ok(fs.readFileSync(csbPath, 'utf8').split('\n').length <= 800, 'conv-state-bridge.js must be <= 800 lines');
  const rep = cdp.getChannelBudgetReport(cdp.DEFAULT_CONFIG, { noDiskCache: true });
  const ch26 = rep.channels.find((c) => c.id === 'hostPerf');
  assert.ok(ch26 && ch26.withinBudget && ch26.bytes <= 57344, `Ch26 (${ch26?.bytes} B) must be <= 57,344 B`);
});
