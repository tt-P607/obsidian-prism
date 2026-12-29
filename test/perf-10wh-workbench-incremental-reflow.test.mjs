import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const enhancerMod = require(path.join(ROOT, 'host-workbench-enhancer.js'));

function parseSimple(sel) {
  const attrs = [];
  const rest = sel.replace(/\[([^\]=~|^$*]+)(?:([~|^$*]?=)"([^"]*)")?\]/g, (_, k, op, v) => {
    attrs.push([k.trim(), op || '', v]);
    return '';
  }).trim();
  let tag = null;
  let id = null;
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

function splitTop(str, delim) {
  const out = [];
  let p = 0;
  let sq = 0;
  let q = '';
  let st = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = ''; continue; }
    if (c === '"' || c === "'") { q = c; continue; }
    if (c === '(') p++;
    else if (c === ')') p--;
    else if (c === '[') sq++;
    else if (c === ']') sq--;
    else if (!p && !sq && c === delim) {
      const s = str.slice(st, i).trim();
      if (s) out.push(s);
      st = i + 1;
    }
  }
  const last = str.slice(st).trim();
  if (last) out.push(last);
  return out;
}

const _selCache = new Map();
function compSel(sel) {
  let c = _selCache.get(sel);
  if (c) return c;
  c = splitTop(sel, ',').map((br) => {
    const tks = [];
    let p = 0;
    let sq = 0;
    let q = '';
    let buf = '';
    const flush = () => { const t = buf.trim(); if (t) tks.push({ t: 's', v: t }); buf = ''; };
    for (let i = 0; i < br.length; i++) {
      const ch = br[i];
      if (q) { buf += ch; if (ch === '\\' && i + 1 < br.length) buf += br[++i]; else if (ch === q) q = ''; continue; }
      if (ch === '"' || ch === "'") { q = ch; buf += ch; continue; }
      if (ch === '(') { p++; buf += ch; continue; }
      if (ch === ')') { p--; buf += ch; continue; }
      if (ch === '[') { sq++; buf += ch; continue; }
      if (ch === ']') { sq--; buf += ch; continue; }
      if (!p && !sq && (ch === ' ' || ch === '>' || ch === '\t')) {
        flush();
        if (ch === '>') tks.push({ t: 'c', v: '>' });
        else if (tks.length && tks[tks.length - 1].t === 's') tks.push({ t: 'c', v: ' ' });
      } else buf += ch;
    }
    flush();
    const parts = [];
    let comb = null;
    for (const tk of tks) {
      if (tk.t === 'c') comb = tk.v === '>' ? '>' : (comb || ' ');
      else { parts.push({ comb, sp: parseSimple(tk.v) }); comb = null; }
    }
    return parts;
  });
  _selCache.set(sel, c);
  return c;
}

function matchSp(el, sp) {
  if (!el || el.nodeType !== 1) return false;
  if (sp.tag && el.tagName !== sp.tag) return false;
  if (sp.id && el.id !== sp.id) return false;
  for (let i = 0; i < sp.classes.length; i++) if (!el._cs.has(sp.classes[i])) return false;
  for (let i = 0; i < sp.attrs.length; i++) {
    const [k, op, v] = sp.attrs[i];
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
}

function matchBr(el, parts) {
  let i = parts.length - 1;
  if (i < 0 || !matchSp(el, parts[i].sp)) return false;
  let cur = el;
  while (i > 0) {
    const comb = parts[i--].comb;
    const sp = parts[i].sp;
    if (comb === '>') {
      cur = cur.parentElement;
      if (!matchSp(cur, sp)) return false;
    } else {
      let p = cur.parentElement;
      while (p && !matchSp(p, sp)) p = p.parentElement;
      if (!p) return false;
      cur = p;
    }
  }
  return true;
}

function createInstrumentedEnv({ reflowPenaltyMs = 0 } = {}) {
  const stats = {
    docQsa: 0,
    elQsa: 0,
    docQs: 0,
    elQs: 0,
    vis: 0,
    reads: 0,
    writes: 0,
    forcedReflows: 0,
    trace: [],
  };
  let dirty = false;
  let nodeCount = 0;
  let fakeNow = 1000;
  let nextTid = 1;
  const timers = new Map();
  const byId = new Map();
  const computedVars = new Map([
    ['color-scheme', 'dark'],
    ['--background', '#0B0B0E'],
    ['--foreground', '#F2F2F5'],
    ['--primary', '#669DF6'],
  ]);

  const recordRead = (label) => {
    stats.reads += 1;
    stats.trace.push(`r:${label}`);
    if (dirty) {
      stats.forcedReflows += 1;
      dirty = false;
      if (reflowPenaltyMs > 0) {
        const end = performance.now() + reflowPenaltyMs;
        while (performance.now() < end) { /* simulate synchronous Blink layout stall */ }
      }
    }
  };
  const recordWrite = (label) => {
    stats.writes += 1;
    dirty = true;
    stats.trace.push(`w:${label}`);
  };
  const resetStats = () => {
    stats.docQsa = 0;
    stats.elQsa = 0;
    stats.docQs = 0;
    stats.elQs = 0;
    stats.vis = 0;
    stats.reads = 0;
    stats.writes = 0;
    stats.forcedReflows = 0;
    stats.trace.length = 0;
    dirty = false;
  };

  const mkTxt = (s) => ({
    nodeType: 3,
    data: String(s ?? ''),
    nodeValue: String(s ?? ''),
    parentElement: null,
    parentNode: null,
    isConnected: true,
  });

  const markConn = (n, val) => {
    n.isConnected = val;
    if (n.children) for (let i = 0; i < n.children.length; i++) markConn(n.children[i], val);
  };

  const mkEl = (tag = 'div', attrs = {}) => {
    nodeCount += 1;
    const _at = new Map();
    const _cs = new Set();
    const children = [];
    const childNodes = [];
    const listeners = new Map();
    const styleProps = new Map();
    let _mh = '';
    let _cls = '';
    const el = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      nodeName: String(tag || 'div').toUpperCase(),
      id: '',
      get className() { return _cls; },
      set className(v) {
        _cls = String(v ?? '');
        _at.set('class', _cls);
        _cs.clear();
        for (const c of _cls.split(/\s+/)) if (c) _cs.add(c);
      },
      hidden: false,
      isConnected: true,
      parentElement: null,
      parentNode: null,
      _at,
      _cs,
      children,
      childNodes,
      dataset: {},
      scrollTop: 0,
      _oh: 240,
      _ch: 600,
      _sh: 700,
      _rect: { left: 0, top: 0, right: 400, bottom: 200, width: 400, height: 200 },
      _listenerCount: 0,
      style: {
        display: '',
        visibility: '',
        opacity: '',
        get minHeight() { return _mh; },
        set minHeight(v) { _mh = String(v ?? ''); recordWrite(`mh:${_mh}`); },
        setProperty(k, v) { styleProps.set(k, String(v)); recordWrite(`sp:${k}`); },
        removeProperty(k) { styleProps.delete(k); },
        getPropertyValue(k) { return styleProps.get(k) || ''; },
      },
      classList: {
        add(...cs) { for (const c of cs) if (c) _cs.add(c); _cls = [..._cs].join(' '); _at.set('class', _cls); },
        remove(...cs) { for (const c of cs) _cs.delete(c); _cls = [..._cs].join(' '); _at.set('class', _cls); },
        contains(c) { return _cs.has(c); },
      },
      get firstChild() { return childNodes[0] || null; },
      get firstElementChild() { return children[0] || null; },
      get lastElementChild() { return children[children.length - 1] || null; },
      get nextElementSibling() {
        const p = this.parentElement;
        if (!p) return null;
        const i = p.children.indexOf(this);
        return i >= 0 ? p.children[i + 1] || null : null;
      },
      get previousElementSibling() {
        const p = this.parentElement;
        if (!p) return null;
        const i = p.children.indexOf(this);
        return i > 0 ? p.children[i - 1] || null : null;
      },
      get textContent() {
        if (this._t !== undefined) return this._t;
        let s = '';
        for (let i = 0; i < childNodes.length; i++) {
          const c = childNodes[i];
          s += c.nodeType === 3 ? c.data : c.textContent;
        }
        return s;
      },
      set textContent(v) {
        this._t = String(v ?? '');
        children.length = 0;
        childNodes.length = 0;
        if (this._t) {
          const tn = mkTxt(this._t);
          tn.parentElement = tn.parentNode = this;
          childNodes.push(tn);
        }
      },
      get clientHeight() { recordRead('ch'); return this._ch; },
      set clientHeight(v) { this._ch = v; },
      get offsetHeight() { recordRead('oh'); return this._oh; },
      set offsetHeight(v) { this._oh = v; },
      get scrollHeight() { recordRead('sh'); return this._sh; },
      set scrollHeight(v) { this._sh = v; },
      getBoundingClientRect() { recordRead('gbcr'); return { ...this._rect }; },
      getAttribute(k) { return _at.has(k) ? _at.get(k) : null; },
      hasAttribute(k) { return _at.has(k); },
      setAttribute(k, v) {
        const sv = String(v);
        if (_at.get(k) === sv) return;
        _at.set(k, sv);
        if (k === 'id') {
          if (this.id && byId.get(this.id) === this) byId.delete(this.id);
          this.id = sv;
          if (sv) byId.set(sv, this);
        } else if (k === 'class') {
          _cls = sv;
          _cs.clear();
          for (const c of sv.split(/\s+/)) if (c) _cs.add(c);
        }
        recordWrite(`attr:${k}`);
      },
      removeAttribute(k) {
        if (_at.delete(k)) {
          if (k === 'id' && byId.get(this.id) === this) { byId.delete(this.id); this.id = ''; }
          recordWrite(`rmAttr:${k}`);
        }
      },
      appendChild(c) {
        if (!c) return c;
        if (c.parentNode?.removeChild) c.parentNode.removeChild(c);
        c.parentElement = c.parentNode = this;
        markConn(c, this.isConnected);
        childNodes.push(c);
        if (c.nodeType === 1) children.push(c);
        if (c.id) byId.set(c.id, c);
        this._t = undefined;
        recordWrite(`app:${c.tagName || 'txt'}`);
        return c;
      },
      insertBefore(c, r) {
        if (!c) return c;
        if (c.parentNode?.removeChild) c.parentNode.removeChild(c);
        c.parentElement = c.parentNode = this;
        markConn(c, this.isConnected);
        const ni = r ? childNodes.indexOf(r) : -1;
        if (ni >= 0) childNodes.splice(ni, 0, c);
        else childNodes.push(c);
        if (c.nodeType === 1) {
          const ei = r ? children.indexOf(r) : -1;
          if (ei >= 0) children.splice(ei, 0, c);
          else children.push(c);
        }
        if (c.id) byId.set(c.id, c);
        this._t = undefined;
        recordWrite(`ins:${c.tagName || 'txt'}`);
        return c;
      },
      removeChild(c) {
        const ni = childNodes.indexOf(c);
        if (ni >= 0) childNodes.splice(ni, 1);
        const ei = children.indexOf(c);
        if (ei >= 0) children.splice(ei, 1);
        c.parentElement = c.parentNode = null;
        markConn(c, false);
        recordWrite('rm');
        return c;
      },
      remove() { this.parentNode?.removeChild?.(this); },
      contains(o) {
        for (let c = o; c; c = c.parentElement || c.parentNode) if (c === this) return true;
        return false;
      },
      matches(s) {
        const brs = compSel(s);
        for (let i = 0; i < brs.length; i++) if (matchBr(this, brs[i])) return true;
        return false;
      },
      closest(s) {
        const brs = compSel(s);
        for (let c = this; c && c.nodeType === 1; c = c.parentElement) {
          for (let i = 0; i < brs.length; i++) if (matchBr(c, brs[i])) return c;
        }
        return null;
      },
      querySelector(s) {
        stats.elQs += 1;
        const brs = compSel(s);
        const st = [];
        for (let i = this.children.length - 1; i >= 0; i--) st.push(this.children[i]);
        while (st.length) {
          const cur = st.pop();
          stats.vis += 1;
          for (let i = 0; i < brs.length; i++) if (matchBr(cur, brs[i])) return cur;
          for (let i = cur.children.length - 1; i >= 0; i--) st.push(cur.children[i]);
        }
        return null;
      },
      querySelectorAll(s) {
        stats.elQsa += 1;
        const brs = compSel(s);
        const out = [];
        const st = [];
        for (let i = this.children.length - 1; i >= 0; i--) st.push(this.children[i]);
        while (st.length) {
          const cur = st.pop();
          stats.vis += 1;
          for (let i = 0; i < brs.length; i++) {
            if (matchBr(cur, brs[i])) { out.push(cur); break; }
          }
          for (let i = cur.children.length - 1; i >= 0; i--) st.push(cur.children[i]);
        }
        return out;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        const set = listeners.get(type);
        if (!set.has(fn)) { set.add(fn); this._listenerCount += 1; }
      },
      removeEventListener(type, fn) {
        const set = listeners.get(type);
        if (set && set.delete(fn)) this._listenerCount -= 1;
      },
      dispatchEvent(ev) {
        const set = listeners.get(ev?.type);
        if (set) for (const fn of [...set]) fn(ev);
        return true;
      },
    };
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };

  const html = mkEl('html', { 'data-ag-cs-style': '1', 'data-ag-cs-theme': 'dark', 'data-ag-cs-lang': 'en' });
  const body = mkEl('body');
  html.appendChild(body);
  const doc = {
    documentElement: html,
    body,
    hidden: false,
    activeElement: body,
    createElement: (t) => mkEl(t),
    createElementNS: (_, t) => mkEl(t),
    createTextNode: mkTxt,
    getElementById: (id) => byId.get(id) || null,
    querySelector: (s) => { stats.docQs += 1; const r = html.querySelector(s); stats.elQs -= 1; return r; },
    querySelectorAll: (s) => { stats.docQsa += 1; const r = html.querySelectorAll(s); stats.elQsa -= 1; return r; },
    addEventListener() {},
    removeEventListener() {},
  };
  const roInstances = [];
  const win = {
    document: doc,
    getComputedStyle: () => ({ getPropertyValue: (k) => computedVars.get(k) || '' }),
    ResizeObserver: class MockRO {
      constructor(cb) { this.cb = cb; this.observed = new Set(); this.disconnected = false; roInstances.push(this); }
      observe(el) { this.observed.add(el); }
      unobserve(el) { this.observed.delete(el); }
      disconnect() { this.disconnected = true; this.observed.clear(); }
    },
    addEventListener() {},
    removeEventListener() {},
    __agPrismDomBus: { isStreaming: () => true, isBusy: () => true },
  };
  const origST = globalThis.setTimeout;
  const origCT = globalThis.clearTimeout;
  const withFakeTimers = (fn) => {
    globalThis.setTimeout = (cb, ms = 0) => {
      const id = nextTid++;
      timers.set(id, { cb, due: fakeNow + Math.max(0, ms) });
      return id;
    };
    globalThis.clearTimeout = (id) => { timers.delete(id); };
    try { return fn(); } finally {
      globalThis.setTimeout = origST;
      globalThis.clearTimeout = origCT;
    }
  };
  const advanceTimers = (ms) => {
    const target = fakeNow + ms;
    while (true) {
      let pickId = 0;
      let pick = null;
      for (const [id, rec] of timers.entries()) {
        if (rec.due <= target && (!pick || rec.due < pick.due)) { pickId = id; pick = rec; }
      }
      if (!pick) break;
      timers.delete(pickId);
      fakeNow = pick.due;
      pick.cb();
    }
    fakeNow = target;
  };
  const makeCodePre = (lines) => {
    const pre = mkEl('pre');
    const card = mkEl('div', { class: 'code-card' });
    const hdr = mkEl('div', { class: 'flex justify-between border-b' });
    hdr.appendChild(mkEl('span'));
    const bodyEl = mkEl('div', { class: 'code-body' });
    for (let i = 0; i < lines; i++) bodyEl.appendChild(mkEl('div', { class: 'code-line' }));
    card.appendChild(hdr);
    card.appendChild(bodyEl);
    pre.appendChild(card);
    return { pre, card, hdr, bodyEl };
  };
  const makeConvTree = ({ cid, turns = 500, pres = 300 }) => {
    const cv = mkEl('div', { 'data-testid': 'conversation-view', 'data-cascade-id': cid });
    const vp = mkEl('div', { 'data-testid': 'autoscroll-viewport' });
    const vpOuter = mkEl('div', { class: 'vp-outer' });
    const vpFloor = mkEl('div', { class: 'vp-floor' });
    const wrap = mkEl('div', { class: 'flex flex-col' });
    vpFloor.appendChild(wrap);
    vpOuter.appendChild(vpFloor);
    vp.appendChild(vpOuter);
    cv.appendChild(vp);
    let lastProse = null;
    let builtPres = 0;
    for (let t = 0; t < turns; t++) {
      const msg = mkEl('div', { 'data-testid': t % 2 === 0 ? 'user-message' : 'agent-response' });
      if (t % 2 === 1) {
        const prose = mkEl('div', { 'data-testid': 'planner-response-text', class: 'prose' });
        lastProse = prose;
        msg.appendChild(prose);
        const want = builtPres < pres ? Math.ceil((pres - builtPres) / Math.max(1, Math.ceil((turns - t) / 2))) : 0;
        for (let p = 0; p < want; p++) {
          const blk = makeCodePre(6);
          prose.appendChild(blk.pre);
          builtPres += 1;
        }
        for (let k = 0; k < 14; k++) {
          const pe = mkEl('p');
          pe.appendChild(mkEl('span'));
          pe.appendChild(mkEl('span'));
          prose.appendChild(pe);
        }
      } else {
        for (let k = 0; k < 8; k++) msg.appendChild(mkEl('span'));
      }
      wrap.appendChild(msg);
    }
    const ib = mkEl('div', { 'data-testid': 'agent-input-box' });
    ib.appendChild(mkEl('div', { class: 'surface-composer-card' }));
    cv.appendChild(ib);
    return { cv, vp, vpFloor, wrap, lastProse, presCount: builtPres };
  };

  return {
    doc, win, html, body, stats, roInstances,
    mkEl, mkTxt, makeCodePre, makeConvTree, resetStats,
    getNodeCount: () => nodeCount,
    getNow: () => fakeNow,
    setNow: (v) => { fakeNow = v; },
    withFakeTimers, advanceTimers,
  };
}

test('10WH workbench-enhancer: functional parity across full mount, streaming code block, permission menu, navigator, sidecar & throttled flags.o', () => {
  const env = createInstrumentedEnv();
  env.withFakeTimers(() => {
    const conv = env.makeConvTree({ cid: 'conv-1', turns: 8, pres: 2 });
    const donePre = env.makeCodePre(52);
    conv.lastProse.appendChild(donePre.pre);
    conv.lastProse.appendChild(env.mkEl('p'));
    conv.vpFloor.style.minHeight = '1200px';
    env.body.appendChild(conv.cv);

    let ambCalls = 0;
    const origQsa = env.doc.querySelectorAll;
    env.doc.querySelectorAll = (sel) => {
      if (String(sel).includes('subagent-node')) ambCalls += 1;
      return origQsa(sel);
    };

    const sub = env.mkEl('div', { 'data-testid': 'subagent-node' });
    sub.appendChild(env.mkEl('span', { 'data-testid': 'status-loading-spinner' }));
    env.body.appendChild(sub);

    const ctl = enhancerMod.createHostEnhancerController({
      doc: env.doc, win: env.win, getLang: () => 'en', now: env.getNow, isConvRunning: () => true,
    });
    try {
      // Initial full mount
      ctl.sync();
      assert.equal(donePre.hdr.getAttribute('data-ag-cs-code-sticky'), '1');
      assert.ok(donePre.hdr.querySelector('.ag-cs-code-fold-btn'), 'Completed >=48L block gets fold button');
      assert.equal(conv.vpFloor.style.minHeight, '', 'Runaway scroll floor heals on full mount');
      assert.equal(sub.getAttribute('data-ag-sub-running'), '1');

      // Streaming added code block via dirtyAddedRoots
      const streamPre = env.makeCodePre(50);
      conv.lastProse.appendChild(streamPre.pre);
      ctl.sync({ c: true, l: true, b: true, dirtyAddedRoots: [streamPre.pre], activeConv: conv.cv });
      assert.equal(streamPre.pre.getAttribute('data-ag-cs-rich-pre'), '1');

      // Dynamic sidecar iframe added via dirtyAddedRoots
      const slot = env.mkEl('div', { 'data-testid': 'sidecar-iframe-slot' });
      const frame = env.mkEl('iframe', { 'data-testid': 'sidecar-iframe', src: 'plugin://test--panel/' });
      const posted = [];
      frame.contentWindow = { postMessage: (msg) => posted.push(msg) };
      slot.appendChild(frame);
      env.body.appendChild(slot);
      ctl.sync({ l: true, dirtyAddedRoots: [slot], activeConv: conv.cv });
      assert.equal(posted.length, 1, 'Sidecar iframe mounted via dirtyAddedRoots receives theme-change');

      // Dynamic conversation-navigator added via dirtyAddedRoots (>= 4 turns to mount outline trigger)
      const nav = env.mkEl('nav', { 'data-testid': 'conversation-navigator' });
      for (let d = 1; d <= 4; d++) nav.appendChild(env.mkEl('button', { 'data-testid': 'conversation-navigator-turn', 'aria-label': `Turn ${d} of 4` }));
      env.body.appendChild(nav);
      ctl.sync({ l: true, dirtyAddedRoots: [nav], activeConv: conv.cv });
      assert.ok(nav.querySelector('.ag-cs-nav-outline-trigger'), 'Navigator rail gets outline trigger');

      // Dynamic permissions-menu added via dirtyAddedRoots
      const menu = env.mkEl('div', { 'data-testid': 'permissions-menu' });
      const opt = env.mkEl('div', { 'data-testid': 'permissions-preset-option-safe', 'aria-checked': 'true' });
      menu.appendChild(opt);
      env.body.appendChild(menu);
      ctl.sync({ c: true, dirtyAddedRoots: [menu], activeConv: conv.cv });
      assert.equal(opt.getAttribute('data-ag-perm-selected'), '1');

      // High-frequency flags.o obeys 250ms streaming throttle with trailing flush consistency
      env.advanceTimers(300);
      ambCalls = 0;
      ctl.sync({ o: true, activeConv: conv.cv });
      assert.equal(ambCalls, 1, 'First explicit {o:true} after cooldown runs synchronously');

      const sub2 = env.mkEl('div', { 'data-testid': 'subagent-node' });
      sub2.appendChild(env.mkEl('span', { 'data-testid': 'status-loading-spinner' }));
      env.body.appendChild(sub2);
      for (let i = 0; i < 9; i++) {
        env.advanceTimers(20);
        ctl.sync({ o: true, activeConv: conv.cv });
      }
      assert.equal(ambCalls, 1, 'Rapid streaming {o:true} burst inside 250ms must throttle');
      assert.equal(sub2.getAttribute('data-ag-sub-running'), null, 'Pending trailing flush has not fired yet');

      env.advanceTimers(100);
      assert.equal(ambCalls, 2, 'Trailing throttle timer flushes final ambient state');
      assert.equal(sub2.getAttribute('data-ag-sub-running'), '1', 'Final state matches 100% after trailing flush');
    } finally {
      ctl.destroy();
    }
  });
});

test('10WH workbench-enhancer: strict read-before-write eliminates forced synchronous reflow on sync({c,l,b})', () => {
  const env = createInstrumentedEnv();
  const conv = env.makeConvTree({ cid: 'conv-reflow', turns: 20, pres: 4 });
  env.body.appendChild(conv.cv);

  const ctl = enhancerMod.createHostEnhancerController({
    doc: env.doc, win: env.win, getLang: () => 'en', isConvRunning: () => true,
  });
  try {
    ctl.sync();
    // Arm both a runaway scroll floor and a brand-new code block write in the same tick
    conv.vpFloor.style.minHeight = '1400px';
    const newPre = env.makeCodePre(60);
    conv.lastProse.appendChild(newPre.pre);
    env.resetStats();

    ctl.sync({ c: true, l: true, b: true, dirtyAddedRoots: [newPre.pre], activeConv: conv.cv });

    assert.equal(env.stats.forcedReflows, 0, 'Same-tick sync must trigger 0 forced synchronous reflows');
    const lastReadIdx = env.stats.trace.reduce((acc, e, i) => (e.startsWith('r:') ? i : acc), -1);
    const firstWriteIdx = env.stats.trace.findIndex((e) => e.startsWith('w:'));
    assert.ok(lastReadIdx >= 0 && firstWriteIdx > lastReadIdx, `All layout reads must precede writes (trace=${env.stats.trace.join(',')})`);
    assert.equal(conv.vpFloor.style.minHeight, '', 'Runaway scroll floor still heals cleanly');
    assert.equal(newPre.pre.getAttribute('data-ag-cs-rich-pre'), '1', 'New code block still enhances cleanly');
  } finally {
    ctl.destroy();
  }
});

test('10WH harsh condition 1-3: 15k+ node / 300-pre giant session, slow fragmented stream + perm popup, and 25ms reflow penalty device', () => {
  // Condition 1: 15,000+ DOM nodes + 300 <pre> blocks, 100 streaming ticks
  const env1 = createInstrumentedEnv();
  const giant = env1.makeConvTree({ cid: 'giant-1', turns: 500, pres: 300 });
  env1.body.appendChild(giant.cv);
  assert.ok(env1.getNodeCount() >= 15000, `Expected >=15,000 nodes, got ${env1.getNodeCount()}`);
  assert.equal(giant.presCount, 300);

  const perfTickLimitMs = process.env.CI ? 20 : 5;
  const ctl1 = enhancerMod.createHostEnhancerController({
    doc: env1.doc, win: env1.win, getLang: () => 'en', now: env1.getNow, isConvRunning: () => true,
  });
  try {
    ctl1.sync();
    env1.resetStats();
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) {
      env1.setNow(env1.getNow() + 16);
      ctl1.sync({ c: true, l: true, b: true, activeConv: giant.cv });
    }
    const dt1 = performance.now() - t0;
    const perTick1 = dt1 / 100;
    assert.equal(env1.stats.docQsa, 0, 'Streaming incremental ticks must perform 0 full-document querySelectorAll scans');
    assert.ok(perTick1 < perfTickLimitMs, `Expected <${perfTickLimitMs} ms/call on 15k+ DOM, got ${perTick1.toFixed(3)} ms/call`);
    console.log(`[10WH-C1] 15k+ nodes (${env1.getNodeCount()}) / 300 pres × 100 ticks: ${dt1.toFixed(2)} ms (${perTick1.toFixed(4)} ms/call) | docQsa=${env1.stats.docQsa} vis=${env1.stats.vis}`);

    // Condition 2: Slow fragmented stream (every 50ms) interleaved with dynamic permissions-menu popup
    env1.resetStats();
    let popupDone = false;
    const t2 = performance.now();
    for (let i = 0; i < 20; i++) {
      env1.setNow(env1.getNow() + 50);
      const tok = env1.mkEl('span');
      tok.appendChild(env1.mkTxt(`tok-${i}`));
      giant.lastProse.appendChild(tok);
      const roots = [tok];
      if (i === 10) {
        const menu = env1.mkEl('div', { 'data-testid': 'permissions-menu' });
        const opt = env1.mkEl('div', { 'data-testid': 'permissions-preset-option-turbo', 'aria-selected': 'true' });
        menu.appendChild(opt);
        env1.body.appendChild(menu);
        roots.push(menu);
      }
      ctl1.sync({ c: true, l: true, b: true, dirtyAddedRoots: roots, activeConv: giant.cv });
      if (i === 10) {
        const optEl = env1.doc.querySelector('[data-testid="permissions-preset-option-turbo"]');
        popupDone = optEl?.getAttribute('data-ag-perm-selected') === '1';
      }
    }
    const dt2 = performance.now() - t2;
    assert.equal(popupDone, true, 'Interleaved permissions-menu must enhance immediately');
    assert.equal(env1.stats.docQsa, 0, 'Fragmented stream with popup in dirtyAddedRoots must perform 0 doc.querySelectorAll');
    assert.ok(dt2 / 20 < perfTickLimitMs, `Expected <${perfTickLimitMs} ms/call on fragmented stream, got ${(dt2 / 20).toFixed(3)} ms/call`);
    console.log(`[10WH-C2] fragmented stream × 20 (50ms/tok + perm popup): ${dt2.toFixed(2)} ms (${(dt2 / 20).toFixed(4)} ms/call) | docQsa=${env1.stats.docQsa} vis=${env1.stats.vis}`);
  } finally {
    ctl1.destroy();
  }

  // Condition 3: Constrained legacy device with 25ms penalty per forced synchronous reflow
  const env3 = createInstrumentedEnv({ reflowPenaltyMs: 25 });
  const conv3 = env3.makeConvTree({ cid: 'legacy-1', turns: 40, pres: 10 });
  env3.body.appendChild(conv3.cv);
  const ctl3 = enhancerMod.createHostEnhancerController({
    doc: env3.doc, win: env3.win, getLang: () => 'en', now: env3.getNow, isConvRunning: () => true,
  });
  try {
    ctl3.sync();
    let c3Dt = 0;
    for (let i = 0; i < 20; i++) {
      conv3.vpFloor.style.minHeight = `${1100 + i * 20}px`;
      const pre = env3.makeCodePre(50);
      conv3.lastProse.appendChild(pre.pre);
      env3.resetStats();
      const s = performance.now();
      ctl3.sync({ c: true, l: true, b: true, dirtyAddedRoots: [pre.pre], activeConv: conv3.cv });
      c3Dt += performance.now() - s;
      assert.equal(env3.stats.forcedReflows, 0);
    }
    const perFrame3 = c3Dt / 20;
    assert.ok(perFrame3 < perfTickLimitMs, `Expected <${perfTickLimitMs} ms/frame under 25ms reflow penalty, got ${perFrame3.toFixed(3)} ms/frame`);
    console.log(`[10WH-C3] 25ms reflow-penalty device × 20 frames: ${c3Dt.toFixed(2)} ms (${perFrame3.toFixed(4)} ms/frame) | forcedReflows=0`);
  } finally {
    ctl3.destroy();
  }
});

test('10WH harsh condition 4: container teardown & remount invalidates stale caches and enhances replacement DOM cleanly', () => {
  const env = createInstrumentedEnv();
  const convA = env.makeConvTree({ cid: 'cid-old', turns: 6, pres: 1 });
  convA.vpFloor.style.minHeight = '1300px';
  const frameA = env.mkEl('iframe', { 'data-testid': 'sidecar-iframe', src: 'plugin://old/' });
  frameA.contentWindow = { postMessage() {} };
  const navA = env.mkEl('nav', { 'data-testid': 'conversation-navigator' });
  const menuA = env.mkEl('div', { 'data-testid': 'permissions-menu' });
  env.body.appendChild(convA.cv);
  env.body.appendChild(frameA);
  env.body.appendChild(navA);
  env.body.appendChild(menuA);

  const ctl = enhancerMod.createHostEnhancerController({
    doc: env.doc, win: env.win, getLang: () => 'en', isConvRunning: () => false,
  });
  try {
    ctl.sync();
    assert.ok(frameA._listenerCount > 0, 'Old iframe must have bound load listener');
    assert.ok(navA._listenerCount > 0, 'Old nav rail must have bound pointer listeners');
    const ro = env.roInstances[0];
    assert.ok(ro.observed.has(convA.vpFloor) && ro.observed.has(frameA));

    // Tear down entire old session DOM
    convA.cv.remove();
    frameA.remove();
    navA.remove();
    menuA.remove();
    assert.equal(convA.cv.isConnected, false);
    assert.equal(frameA.isConnected, false);

    // Mount brand-new replacement session containers
    const convB = env.makeConvTree({ cid: 'cid-new', turns: 6, pres: 0 });
    const preB = env.makeCodePre(55);
    convB.lastProse.appendChild(preB.pre);
    convB.vpFloor.style.minHeight = '1500px';
    const frameB = env.mkEl('iframe', { 'data-testid': 'sidecar-iframe', src: 'plugin://new/' });
    const postedB = [];
    frameB.contentWindow = { postMessage: (msg) => postedB.push(msg) };
    const navB = env.mkEl('nav', { 'data-testid': 'conversation-navigator' });
    for (let d = 1; d <= 4; d++) navB.appendChild(env.mkEl('button', { 'data-testid': 'conversation-navigator-turn', 'aria-label': `Turn ${d} of 4` }));
    const menuB = env.mkEl('div', { 'data-testid': 'permissions-menu' });
    const optB = env.mkEl('div', { 'data-testid': 'permissions-preset-option-new', 'aria-checked': 'true' });
    menuB.appendChild(optB);
    env.body.appendChild(convB.cv);
    env.body.appendChild(frameB);
    env.body.appendChild(navB);
    env.body.appendChild(menuB);

    // Trigger incremental sync carrying replacement roots
    ctl.sync({
      c: true,
      l: true,
      b: true,
      dirtyAddedRoots: [convB.cv, frameB, navB, menuB],
      activeConv: convB.cv,
    });

    assert.equal(frameA._listenerCount, 0, 'Detached old iframe listeners must be pruned');
    assert.equal(navA._listenerCount, 0, 'Detached old navRail listeners must be pruned');
    assert.equal(ro.observed.has(frameA), false, 'Old iframe must be unobserved');
    assert.equal(ro.observed.has(convA.vpFloor), false, 'Old floor box must be unobserved');

    assert.equal(postedB.length, 1, 'Replacement iframe must receive theme-change');
    assert.ok(navB.querySelector('.ag-cs-nav-outline-trigger'), 'Replacement nav rail must mount trigger');
    assert.equal(optB.getAttribute('data-ag-perm-selected'), '1', 'Replacement permissions-menu must enhance');
    assert.equal(convB.vpFloor.style.minHeight, '', 'Replacement scroll floor must heal');
    assert.ok(preB.hdr.querySelector('.ag-cs-code-fold-btn'), 'Replacement >=48L code block must mount fold button');
    assert.equal(ctl.getDebugState().lastCascadeId, 'cid-new', 'Cascade id cache must advance to replacement session');
  } finally {
    ctl.destroy();
  }
});
