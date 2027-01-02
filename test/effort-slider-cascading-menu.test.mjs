// 模块域单测：Antigravity 2.38.0 级联二级思考子菜单适配、domBus Portal 自动挂载、Extra High 排版与防抢闭
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { readUiRuntimeSource } from './helpers/read-ui-runtime.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');

globalThis.__agCodexEffortSliderDisableAutoBoot = true;
const domBusMod = require(path.join(ROOT, 'src', 'runtime', 'dom-bus.js'));
const sliderCoexist = require(path.join(ROOT, 'vendor', 'effort-slider', 'slider-coexist.js'));
const upstreamLib = require(path.join(ROOT, 'vendor', 'effort-slider', 'upstream-client.js'));
const hostBridge = require(path.join(ROOT, 'vendor', 'periodic-picker', 'host-bridge.js'));

function createV238Env() {
  const listenersByNode = new WeakMap();
  const mos = [];
  let fakeNow = 1000;
  let rafSeq = 0;
  const rafQueue = [];

  function matchPart(el, raw) {
    if (!el || el.nodeType !== 1) return false;
    let rem = raw.trim();
    if (!rem) return false;
    const tagM = /^[a-zA-Z0-9-]+/.exec(rem);
    if (tagM) {
      if (el.tagName !== tagM[0].toUpperCase()) return false;
      rem = rem.slice(tagM[0].length);
    }
    while (rem.length) {
      if (rem[0] === '#') {
        const m = /^#([a-zA-Z0-9_:-]+)/.exec(rem);
        if (!m || el.id !== m[1]) return false;
        rem = rem.slice(m[0].length);
      } else if (rem[0] === '.') {
        const m = /^\.([a-zA-Z0-9_-]+)/.exec(rem);
        if (!m || !el.classList.contains(m[1])) return false;
        rem = rem.slice(m[0].length);
      } else if (rem[0] === '[') {
        const m = /^\[([a-zA-Z0-9_-]+)(?:(\^?=)["']?([^\]"']*)["']?)?\]/.exec(rem);
        if (!m) return false;
        const val = el.getAttribute(m[1]);
        if (val === null) return false;
        if (m[2] === '=' && val !== m[3]) return false;
        if (m[2] === '^=' && !val.startsWith(m[3])) return false;
        rem = rem.slice(m[0].length);
      } else {
        return false;
      }
    }
    return true;
  }

  function matchSingle(el, sel) {
    const parts = String(sel || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length || !matchPart(el, parts[parts.length - 1])) return false;
    let cur = el.parentElement;
    for (let i = parts.length - 2; i >= 0; i -= 1) {
      while (cur && !matchPart(cur, parts[i])) cur = cur.parentElement;
      if (!cur) return false;
      cur = cur.parentElement;
    }
    return true;
  }

  function matchesAny(el, selList) {
    return String(selList || '').split(',').some((s) => s.trim() && matchSingle(el, s));
  }

  function makeText(val) {
    return { nodeType: 3, nodeValue: String(val ?? ''), parentNode: null, parentElement: null };
  }

  function makeEl(tag, opts = {}) {
    const attrs = new Map();
    const styles = new Map();
    const classes = new Set();
    const listeners = { capture: new Map(), bubble: new Map() };
    const el = {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      childNodes: [],
      children: [],
      parentNode: null,
      parentElement: null,
      isConnected: false,
      hidden: false,
      disabled: false,
      dataset: {},
      _text: opts.text || '',
      style: {
        setProperty(k, v) { styles.set(k, String(v)); },
        getPropertyValue(k) { return styles.get(k) || ''; },
        removeProperty(k) { styles.delete(k); },
        get color() { return styles.get('color') || ''; },
        set color(v) { if (v) styles.set('color', String(v)); else styles.delete('color'); },
        get opacity() { return styles.get('opacity') || ''; },
        set opacity(v) { if (v) styles.set('opacity', String(v)); else styles.delete('opacity'); },
        get fontWeight() { return styles.get('fontWeight') || ''; },
        set fontWeight(v) { if (v) styles.set('fontWeight', String(v)); else styles.delete('fontWeight'); },
        get display() { return styles.get('display') || ''; },
        set display(v) { if (v) styles.set('display', String(v)); else styles.delete('display'); },
        get left() { return styles.get('left') || ''; },
        set left(v) { if (v) styles.set('left', String(v)); else styles.delete('left'); },
        get transform() { return styles.get('transform') || ''; },
        set transform(v) { if (v) styles.set('transform', String(v)); else styles.delete('transform'); },
        get width() { return styles.get('width') || ''; },
        set width(v) { if (v) styles.set('width', String(v)); else styles.delete('width'); },
        get height() { return styles.get('height') || ''; },
        set height(v) { if (v) styles.set('height', String(v)); else styles.delete('height'); },
      },
      classList: {
        add(...cs) { cs.forEach((c) => c && classes.add(c)); attrs.set('class', [...classes].join(' ')); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); attrs.set('class', [...classes].join(' ')); },
        contains: (c) => classes.has(c),
        toggle(c, force) {
          const on = force === undefined ? !classes.has(c) : Boolean(force);
          if (on) classes.add(c); else classes.delete(c);
          attrs.set('class', [...classes].join(' '));
          return on;
        },
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); },
      get className() { return [...classes].join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
        attrs.set('class', [...classes].join(' '));
      },
      get firstChild() { return el.childNodes[0] || null; },
      get firstElementChild() { return el.children[0] || null; },
      get lastElementChild() { return el.children[el.children.length - 1] || null; },
      get nextSibling() {
        if (!el.parentNode) return null;
        const i = el.parentNode.childNodes.indexOf(el);
        return i >= 0 ? el.parentNode.childNodes[i + 1] || null : null;
      },
      get nextElementSibling() {
        if (!el.parentNode) return null;
        const i = el.parentNode.children.indexOf(el);
        return i >= 0 ? el.parentNode.children[i + 1] || null : null;
      },
      get textContent() {
        if (!el.childNodes.length) return el._text;
        return el.childNodes.map((c) => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join('');
      },
      set textContent(v) {
        el._text = String(v ?? '');
        el.childNodes = [];
        el.children = [];
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'class') el.className = String(v);
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); if (k === 'class') el.className = ''; },
      appendChild(c) {
        if (c.parentNode) c.parentNode.removeChild(c);
        c.parentNode = c.parentElement = el;
        el.childNodes.push(c);
        if (c.nodeType === 1) el.children.push(c);
        const setConn = (n, val) => { n.isConnected = val; for (const ch of n.children || []) setConn(ch, val); };
        if (el.isConnected) setConn(c, true);
        return c;
      },
      insertBefore(c, ref) {
        if (!ref) return el.appendChild(c);
        if (c.parentNode) c.parentNode.removeChild(c);
        c.parentNode = c.parentElement = el;
        const idx = el.childNodes.indexOf(ref);
        if (idx >= 0) el.childNodes.splice(idx, 0, c); else el.childNodes.push(c);
        el.children = el.childNodes.filter((n) => n.nodeType === 1);
        const setConn = (n, val) => { n.isConnected = val; for (const ch of n.children || []) setConn(ch, val); };
        if (el.isConnected) setConn(c, true);
        return c;
      },
      removeChild(c) {
        const ci = el.childNodes.indexOf(c);
        if (ci >= 0) el.childNodes.splice(ci, 1);
        const ei = el.children.indexOf(c);
        if (ei >= 0) el.children.splice(ei, 1);
        c.parentNode = c.parentElement = null;
        const setConn = (n) => { n.isConnected = false; for (const ch of n.children || []) setConn(ch); };
        setConn(c);
        return c;
      },
      remove() { if (el.parentNode) el.parentNode.removeChild(el); },
      contains(other) {
        let cur = other;
        while (cur) { if (cur === el) return true; cur = cur.parentNode; }
        return false;
      },
      matches(sel) { return matchesAny(el, sel); },
      closest(sel) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (matchesAny(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            if (matchesAny(c, sel)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      getBoundingClientRect() { return { left: 0, top: 0, width: 280, height: 28, right: 280, bottom: 28 }; },
      getContext() {
        return {
          clearRect() {}, fillRect() {}, save() {}, restore() {}, setTransform() {}, beginPath() {}, rect() {}, clip() {},
          createLinearGradient() { return { addColorStop() {} }; },
        };
      },
      addEventListener(type, fn, cap) {
        const b = cap === true || cap?.capture ? listeners.capture : listeners.bubble;
        if (!b.has(type)) b.set(type, []);
        b.get(type).push(fn);
      },
      removeEventListener(type, fn, cap) {
        const b = cap === true || cap?.capture ? listeners.capture : listeners.bubble;
        const arr = b.get(type);
        if (!arr) return;
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
      },
      dispatchEvent(ev) {
        const pathNodes = [];
        let cur = el;
        while (cur) { pathNodes.unshift(cur); cur = cur.parentElement; }
        ev.target = ev.target || el;
        ev.defaultPrevented = false;
        ev._stopped = false;
        ev._imm = false;
        ev.preventDefault = () => { ev.defaultPrevented = true; };
        ev.stopPropagation = () => { ev._stopped = true; };
        ev.stopImmediatePropagation = () => { ev._stopped = true; ev._imm = true; };
        for (const node of pathNodes) {
          const ls = listenersByNode.get(node);
          for (const fn of [...(ls?.capture.get(ev.type) || [])]) {
            if (ev._imm) break;
            fn(ev);
          }
          if (ev._stopped) return !ev.defaultPrevented;
        }
        for (let i = pathNodes.length - 1; i >= 0; i -= 1) {
          const node = pathNodes[i];
          const ls = listenersByNode.get(node);
          for (const fn of [...(ls?.bubble.get(ev.type) || [])]) {
            if (ev._imm) break;
            fn(ev);
          }
          if (ev._stopped) return !ev.defaultPrevented;
        }
        return !ev.defaultPrevented;
      },
      focus() {},
      blur() {},
    };
    listenersByNode.set(el, listeners);
    if (opts.className) el.className = opts.className;
    if (opts.attrs) for (const [k, v] of Object.entries(opts.attrs)) el.setAttribute(k, v);
    return el;
  }

  const html = makeEl('html', { attrs: { 'data-ag-cs-theme': 'dark', 'data-ag-cs-lang': 'en', 'data-ag-cs-motion': 'ultra' } });
  html.isConnected = true;
  const head = makeEl('head');
  const body = makeEl('body');
  html.appendChild(head);
  html.appendChild(body);

  class MockMO {
    constructor(cb) { this.cb = cb; this.connected = false; this.target = null; this.opts = null; mos.push(this); }
    observe(target, opts) { this.connected = true; this.target = target; this.opts = opts; }
    disconnect() { this.connected = false; }
    takeRecords() { return []; }
    emit(recs) { if (this.connected) this.cb(recs, this); }
  }

  const store = new Map();
  const doc = {
    documentElement: html,
    head,
    body,
    hidden: false,
    activeElement: null,
    createElement: (t) => makeEl(t),
    createTextNode: (v) => makeText(v),
    getElementById: (id) => html.querySelector(`#${id}`),
    querySelector: (s) => html.querySelector(s),
    querySelectorAll: (s) => html.querySelectorAll(s),
    addEventListener(t, fn, c) { html.addEventListener(t, fn, c); },
    removeEventListener(t, fn, c) { html.removeEventListener(t, fn, c); },
  };
  const win = {
    document: doc,
    innerWidth: 1440,
    innerHeight: 900,
    MutationObserver: MockMO,
    performance: { now: () => fakeNow },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    },
    getComputedStyle: () => ({ backgroundColor: 'rgb(14, 14, 18)' }),
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame(cb) { const id = ++rafSeq; rafQueue.push({ id, cb }); return id; },
    cancelAnimationFrame(id) { const i = rafQueue.findIndex((r) => r.id === id); if (i >= 0) rafQueue.splice(i, 1); },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; },
    AntigravityCodexEffortSlider: upstreamLib,
    __agCodexEffortSliderDisableAutoBoot: true,
    setTimeout,
    clearTimeout,
  };
  doc.defaultView = win;

  const bus = domBusMod.createInstance(doc, win);
  win.__agDomBus = bus;
  win.__agPrismDomBus = bus;

  return {
    html, head, body, doc, win, bus, mos, makeEl, makeText,
    flushRafs() {
      fakeNow += 16.67;
      const batch = rafQueue.splice(0, rafQueue.length);
      for (const item of batch) item.cb(fakeNow);
    },
  };
}

test('2.38.0 cascading model selector: domBus auto-mounts slider on <div data-base-ui-portal> insert, displays full Extra High, switches Low/Medium/High/Extra High cleanly, and suppresses nested Thinking effort submenu without blocking Orchestrator L2', () => {
  const env = createV238Env();
  const neonLow = { label: 'Gemini 4 Neon (Low)', modelId: 'gemini-4-neon-low', value: 1534 };
  const neonMed = { label: 'Gemini 4 Neon (Medium)', modelId: 'gemini-4-neon-medium', value: 1533 };
  const neonHigh = { label: 'Gemini 4 Neon (High)', modelId: 'gemini-4-neon-high', value: 1532 };
  const neonXHigh = { label: 'Gemini 4 Neon (XHigh)', modelId: 'gemini-4-neon-xhigh', value: 1535 };
  const opusLow = { label: 'Claude Opus 5.5 (Low)', modelId: 'claude-opus-5-5-low', value: 1400 };
  const opusMed = { label: 'Claude Opus 5.5 (Medium)', modelId: 'claude-opus-5-5-medium', value: 1401 };
  const opusHigh = { label: 'Claude Opus 5.5 (High)', modelId: 'claude-opus-5-5-high', value: 1402 };
  const orchNeon = { label: 'Orchestrator (Neon)', modelId: 'gemini-pro-orchestrator-neon', value: 1537 };

  const modelOptions = [neonLow, neonMed, neonHigh, neonXHigh, opusLow, opusMed, opusHigh, orchNeon];
  const effortIndex = new Map([
    ['gemini-4-neon', new Map([['low', neonLow], ['medium', neonMed], ['high', neonHigh], ['xhigh', neonXHigh]])],
    ['claude-opus-5-5', new Map([['low', opusLow], ['medium', opusMed], ['high', opusHigh]])],
  ]);

  let selectedModel = neonXHigh;
  let menuOpen = false;
  const committed = [];
  const openCalls = [];

  // Antigravity 2.38.0 Fiber: no setModelConfigByLabelForConversation; uses unwrapped op.setSelectedModel + op.setIsOpen
  const scVal = {
    effortIndex,
    modelOptions,
    get selectedModel() { return selectedModel; },
    orchestratorPlanners: [neonLow, neonMed, neonHigh, neonXHigh, opusLow, opusMed, opusHigh],
    orchestratorPlannerIndex: effortIndex,
    orchestratorDefaultPlanner: neonHigh,
    orchestratorPick: { model: 0, select(v) { this.model = v; } },
    setSelectedModel(opt) { selectedModel = opt; menuOpen = false; },
  };
  const opProps = {
    get open() { return menuOpen; },
    modelOptions,
    get selectedModel() { return selectedModel; },
    setIsOpen(v) { menuOpen = Boolean(v); openCalls.push(menuOpen); },
    setSelectedModel(opt) {
      committed.push(opt.label);
      selectedModel = opt;
    },
  };
  const attachFiber = (el) => {
    const fConv = { memoizedProps: { conversationId: 'conv-238', placement: 'top-start' }, return: null };
    const fOp = { memoizedProps: opProps, return: fConv };
    const fSc = { memoizedProps: { value: scVal }, return: fOp };
    el.__reactFiber$v238 = fSc;
  };

  // Mount composer card (.surface-composer-card) so upstream-client:2346 uses observer.observe(doc.body, { childList: true, subtree: false })
  const composer = env.makeEl('div', { className: 'surface-composer-card' });
  const trigger = env.makeEl('button', {
    attrs: { 'data-testid': 'model-selector-trigger', 'aria-label': 'Select model, current: Gemini 4 Neon Extra High' },
  });
  const trigSpan = env.makeEl('span', { className: 'min-w-0' });
  trigSpan.appendChild(env.makeText('Gemini 4 Neon'));
  const trigEffSpan = env.makeEl('span', { className: 'opacity-70', text: ' Extra High' });
  trigSpan.appendChild(trigEffSpan);
  trigger.appendChild(trigSpan);
  attachFiber(trigger);
  composer.appendChild(trigger);
  env.body.appendChild(composer);

  // Add global subtree subscriber (mirrors live ui-runtime on domBus) AND simulate streaming active
  const unUi = env.bus.subscribe('ui-runtime-root', () => {}, {
    priority: 'high',
    observeOptions: { childList: true, subtree: true },
  });
  env.bus.setStreaming(true);

  const ctl = sliderCoexist.createEffortSliderController({ window: env.win, document: env.doc });
  ctl.sync({ effortSliderModule: 'auto', effortMemory: 'on' });

  const rootMo = env.mos.find((m) => m.connected && m.target === env.html && m.opts?.subtree === true);
  assert.ok(rootMo, 'Shared domBus rootMo on <html> must be active');

  // 1) Open 2.38.0 model menu: Base UI inserts <div data-base-ui-portal=""> into document.body
  menuOpen = true;
  const portal = env.makeEl('div', { attrs: { id: ':r2d1:', 'data-base-ui-portal': '' } });
  const pres = env.makeEl('div', { attrs: { role: 'presentation', 'data-open': '' } });
  const menuOverlay = env.makeEl('div', { attrs: { role: 'menu', id: ':rco:' }, className: 'agy-overlay' });
  const panel = env.makeEl('div', { attrs: { 'data-testid': 'model-selector-panel' } });
  attachFiber(panel);
  const scrollWrap = env.makeEl('div');
  const groupWrap = env.makeEl('div', { className: 'flex flex-col gap-px' });

  const make238Row = (baseName, effText, selected) => {
    const row = env.makeEl('div', {
      attrs: {
        role: 'menuitem',
        'data-testid': 'model-selector-effort-group-row',
        'data-model-base': baseName,
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
      },
      className: 'agy-overlay-item group',
    });
    const inner = env.makeEl('span', { className: 'flex items-center gap-1.5 min-w-0 flex-1 truncate' });
    inner.appendChild(env.makeEl('img', { attrs: { 'data-testid': 'model-selector-icon', 'data-icon': '' } }));
    inner.appendChild(env.makeEl('span', { attrs: { 'data-testid': 'model-selector-effort-group', 'data-model-base': baseName }, text: baseName }));
    const effSpan = env.makeEl('span', { className: 'shrink-0 opacity-70 text-sm', text: effText });
    inner.appendChild(effSpan);
    row.appendChild(inner);
    if (selected) {
      row.appendChild(env.makeEl('span', { className: 'ml-auto flex shrink-0 can-hover:group-hover:hidden' }));
    }
    row.appendChild(env.makeEl('span', { className: 'flex shrink-0 pl-1 opacity-50' }));
    return { row, effSpan };
  };

  const neonRow = make238Row('Gemini 4 Neon', 'Extra High', true);
  const opusRow = make238Row('Claude Opus 5.5', 'Medium', false);
  const orchRow = env.makeEl('div', {
    attrs: {
      role: 'menuitem',
      'data-testid': 'model-selector-orchestrator',
      'data-model-label': 'Orchestrator',
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
    },
    text: 'Orchestrator Gemini 4 Neon Extra High',
  });
  groupWrap.appendChild(neonRow.row);
  groupWrap.appendChild(opusRow.row);
  groupWrap.appendChild(orchRow);
  scrollWrap.appendChild(groupWrap);
  panel.appendChild(scrollWrap);
  menuOverlay.appendChild(panel);
  pres.appendChild(menuOverlay);
  portal.appendChild(pres);
  env.body.appendChild(portal);

  // Emit document.body childList mutation on shared rootMo (exact 2.38.0 runtime path!)
  rootMo.emit([{ type: 'childList', target: env.body, addedNodes: [portal], removedNodes: [] }]);

  const st = ctl.getState();
  assert.ok(st.perfStats.executedScans >= 1, `domBus must wake slider scan on body portal insert (got executedScans=${st.perfStats.executedScans})`);
  assert.equal(env.html.getAttribute('data-ces-slider-ready'), '1', 'data-ces-slider-ready must activate immediately');
  const section = panel.querySelector('.ces-ag-section');
  const valEl = panel.querySelector('.ces-ag-effort-value');
  const track = panel.querySelector('.ces-track');
  const sliderRoot = panel.querySelector('.ces-root');
  assert.ok(section && valEl && track && sliderRoot, 'Effort slider section must auto-mount on 2.38.0 portal open');
  assert.equal(valEl.textContent, 'Extra High', 'Slider right label must render full "Extra High" without truncating to "Extra"');
  assert.equal(sliderRoot.getAttribute('aria-valuenow'), '3');

  // 2) Verify hover / mousemove / ArrowRight on effort-group-row are intercepted before Base UI SubmenuTrigger,
  //    while Orchestrator row is NOT blocked
  let nativeEffortSubmenuTriggers = 0;
  for (const evType of ['pointerenter', 'mouseenter', 'pointerover', 'mouseover', 'pointermove', 'mousemove', 'keydown']) {
    neonRow.row.addEventListener(evType, () => { nativeEffortSubmenuTriggers += 1; }, false);
  }
  for (const evType of ['pointerenter', 'mouseenter', 'pointerover', 'mouseover', 'pointermove', 'mousemove']) {
    neonRow.row.dispatchEvent({ type: evType });
  }
  neonRow.row.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assert.equal(nativeEffortSubmenuTriggers, 0, 'Capture blockers must prevent Base UI SubmenuTrigger from opening native Thinking effort submenu');

  let orchTriggers = 0;
  orchRow.addEventListener('mouseover', () => { orchTriggers += 1; }, false);
  orchRow.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') orchTriggers += 1; }, false);
  orchRow.dispatchEvent({ type: 'mouseover' });
  orchRow.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assert.equal(orchTriggers, 2, 'Orchestrator row must keep hover & ArrowRight unblocked so L2 planner submenu opens');

  // 3) Defense-in-depth: if a 2.38.0 data-nested Thinking effort submenu exists in DOM AND Base UI marked .ces-ag-section inert,
  //    rescan hides both nested menu & presentation wrapper and strips data-base-ui-inert from .ces-ag-section
  const nestedPres = env.makeEl('div', { attrs: { role: 'presentation', 'data-nested': '', 'data-open': '' } });
  const nestedMenu = env.makeEl('div', { attrs: { role: 'menu', 'data-nested': '', id: ':r2gj:' } });
  const nestedHdr = env.makeEl('div', { attrs: { 'data-testid': 'model-selector-effort-header' }, text: 'Thinking effort' });
  const nestedOpt = env.makeEl('span', { attrs: { 'data-testid': 'model-selector-effort-option', 'data-effort': 'xhigh' }, text: 'Extra High' });
  nestedMenu.appendChild(nestedHdr);
  nestedMenu.appendChild(nestedOpt);
  nestedPres.appendChild(nestedMenu);
  groupWrap.appendChild(nestedPres);
  section.setAttribute('data-base-ui-inert', '');

  ctl.sync({ effortSliderModule: 'auto', effortMemory: 'on' });
  assert.equal(nestedMenu.getAttribute('data-ces-hide-panel'), '1', '2.38.0 data-nested Thinking effort menu must be tagged hidden');
  assert.equal(nestedPres.getAttribute('data-ces-hide-panel'), '1', '2.38.0 data-nested presentation wrapper must be tagged hidden');
  assert.equal(section.hasAttribute('data-base-ui-inert'), false, 'Stray data-base-ui-inert on .ces-ag-section must be cleared');

  // 4) Dragging & keyboard stepping across Low / Medium / High / Extra High commits exact models & keeps menu open
  committed.length = 0;
  openCalls.length = 0;
  // Drag to Low (x=14 on 280px track)
  track.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 14, pointerId: 1 });
  track.dispatchEvent({ type: 'pointerup', button: 0, clientX: 14, pointerId: 1 });
  assert.equal(selectedModel, neonLow);
  assert.equal(valEl.textContent, 'Low');
  assert.equal(neonRow.effSpan.textContent, 'Low');
  assert.equal(menuOpen, true, 'Dragging slider must keep 2.38.0 model panel open');

  // Step Medium -> High -> Extra High via keyboard
  sliderRoot.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assert.equal(selectedModel, neonMed);
  assert.equal(valEl.textContent, 'Medium');
  sliderRoot.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assert.equal(selectedModel, neonHigh);
  assert.equal(valEl.textContent, 'High');
  sliderRoot.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assert.equal(selectedModel, neonXHigh);
  assert.equal(valEl.textContent, 'Extra High');
  assert.equal(neonRow.effSpan.textContent, 'Extra High');
  assert.deepEqual(committed, [
    'Gemini 4 Neon (Low)',
    'Gemini 4 Neon (Medium)',
    'Gemini 4 Neon (High)',
    'Gemini 4 Neon (XHigh)',
  ]);
  assert.equal(menuOpen, true, 'All 4 effort switches must keep menu open without focus-close race');

  // 5) Clicking unselected 2.38.0 model row switches model, keeps menu open, and updates slider levels
  committed.length = 0;
  opusRow.row.dispatchEvent({ type: 'pointerdown', button: 0 });
  opusRow.row.dispatchEvent({ type: 'click', button: 0 });
  assert.equal(selectedModel, opusMed);
  assert.equal(sliderRoot.getAttribute('aria-valuemax'), '2', 'Switching to Claude Opus 5.5 must update slider to 3 tiers (0..2)');
  assert.equal(valEl.textContent, 'Medium');
  assert.equal(menuOpen, true);

  // 6) Verify SLIDER_CSS typography/layout protection for Extra High, 2.38.0 checkmark hover retention, 0 :has(), pure ASCII, smooth GPU animations
  const upSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'effort-slider', 'upstream-client.js'), 'utf8');
  const css = (upSrc.match(/var SLIDER_CSS =\s*([\s\S]*?");\r?\n/) || [])[1] || '';
  assert.ok(css.includes('.ces-ag-effort-head{display:flex;align-items:center;justify-content:space-between;gap:8px;'), 'Header must enforce gap:8px spacing');
  assert.ok(css.includes('.ces-ag-effort-value{position:relative;z-index:1;display:inline-block;flex-shrink:0;white-space:nowrap;text-align:right;'), 'Right effort value label must never shrink or wrap');
  assert.ok(css.includes('.can-hover\\\\:group-hover\\\\:hidden{display:flex!important}'), '2.38.0 selected row checkmark must remain visible on hover');
  assert.ok(
    css.includes(":is([role='menuitem'][data-ces-effort-group-item='1'],[data-testid='orchestrator-picker-row'][aria-haspopup='menu'])>span.shrink-0:last-child"),
    'Orchestrator L2 submenu rows with aria-haspopup="menu" must hide trailing chevron from frame 0'
  );
  assert.ok(
    css.includes(":is([role='menuitem'][data-ces-effort-group-item='1'],[data-ces-orch-row='1'],[data-testid='orchestrator-picker-row']) .can-hover\\\\:group-hover\\\\:hidden{display:flex!important}"),
    'Orchestrator L2 submenu rows must also keep selected checkmarks visible on hover'
  );
  assert.equal(/:has\(/.test(css), false, 'SLIDER_CSS must contain 0 :has()');
  assert.equal(/[^\x00-\x7F]/.test(css), false, 'SLIDER_CSS must stay pure ASCII');

  ctl.destroy();
  unUi();
  env.bus.dispose(env.doc, env.win);
});

test('effort-slider prevents re-entrant double mount when __agPrism.sync() calls effortSlider.sync() during initial mount', () => {
  const env = createV238Env();
  const neonMed = { label: 'Gemini 4 Neon (Medium)', value: 1533, modelId: 'gemini-4-neon-medium' };
  const neonHigh = { label: 'Gemini 4 Neon (High)', value: 1532, modelId: 'gemini-4-neon-high' };
  const orchOpt = { label: 'Orchestrator (Neon)', value: 1537, modelId: 'gemini-pro-orchestrator-neon' };
  const effortIndex = new Map([['gemini-4-neon', new Map([['medium', neonMed], ['high', neonHigh]])]]);
  const orchestratorPlannerIndex = new Map([['gemini-4-neon', new Map([['medium', neonMed], ['high', neonHigh]])]]);
  const ctxVal = {
    effortIndex,
    modelOptions: [neonMed, neonHigh, orchOpt],
    selectedModel: orchOpt,
    orchestratorPlanners: [neonMed, neonHigh],
    orchestratorPlannerIndex,
    orchestratorDefaultPlanner: neonHigh,
    orchestratorPick: { model: neonHigh, select() {} },
    groups: [],
  };

  // Pre-open the model selector panel before mounting the controller (reproduces hot-inject / live reload while menu is open)
  const portal = env.makeEl('div', { attrs: { id: ':rdup:', 'data-base-ui-portal': '' } });
  const panel = env.makeEl('div', { attrs: { 'data-testid': 'model-selector-panel' } });
  panel['__reactFiber$1'] = { memoizedProps: { value: ctxVal }, return: null };
  const listWrap = env.makeEl('div');
  const orchRow = env.makeEl('div', { attrs: { role: 'menuitem', 'data-testid': 'model-selector-orchestrator' }, text: 'Orchestrator Gemini 4 Neon High' });
  listWrap.appendChild(orchRow);
  panel.appendChild(listWrap);
  portal.appendChild(panel);
  env.body.appendChild(portal);

  let installCalls = 0;
  const origInstall = upstreamLib.installCodexEffortSlider;
  env.win.AntigravityCodexEffortSlider = Object.assign({}, upstreamLib, {
    installCodexEffortSlider(opts) {
      installCalls += 1;
      return origInstall.call(this, opts);
    },
  });

  const ctl = sliderCoexist.createEffortSliderController({ window: env.win, document: env.doc });
  let reentrantSyncs = 0;
  env.win.__agPrism = {
    sync() {
      reentrantSyncs += 1;
      if (reentrantSyncs <= 3) ctl.sync({ effortSliderModule: 'on', effortMemory: 'on' });
    },
  };

  ctl.sync({ effortSliderModule: 'on', effortMemory: 'on' });
  assert.equal(installCalls, 1, 'installCodexEffortSlider must only be called once despite synchronous __agPrism.sync() reentry');
  assert.ok(reentrantSyncs >= 1, 'Test must actually trigger synchronous __agPrism.sync() during Orchestrator mount');
  assert.equal(panel.querySelectorAll('.ces-ag-section').length, 1, 'Panel must contain strictly 1 .ces-ag-section on initial mount');

  // Close & reopen panel -> still strictly 1 .ces-ag-section (no leaked observer)
  env.body.removeChild(portal);
  ctl.sync({ effortSliderModule: 'on', effortMemory: 'on' });
  assert.equal(panel.querySelectorAll('.ces-ag-section').length, 0, 'Closing panel must remove .ces-ag-section');
  env.body.appendChild(portal);
  ctl.sync({ effortSliderModule: 'on', effortMemory: 'on' });
  assert.equal(panel.querySelectorAll('.ces-ag-section').length, 1, 'Reopening panel must mount strictly 1 .ces-ag-section');

  ctl.destroy();
  assert.equal(panel.querySelectorAll('.ces-ag-section').length, 0, 'destroy() must remove prism-owned .ces-ag-section');
  env.bus.dispose(env.doc, env.win);
});

test('effort-slider sweeps orphan .ces-ag-section on mount/rescan and preserves single section under nested _withMut', () => {
  const env = createV238Env();
  const neonMed = { label: 'Gemini 4 Neon (Medium)', value: 1533, modelId: 'gemini-4-neon-medium' };
  const neonHigh = { label: 'Gemini 4 Neon (High)', value: 1532, modelId: 'gemini-4-neon-high' };
  const effortIndex = new Map([['gemini-4-neon', new Map([['medium', neonMed], ['high', neonHigh]])]]);
  const portal = env.makeEl('div', { attrs: { id: ':rorph:', 'data-base-ui-portal': '' } });
  const panel = env.makeEl('div', { attrs: { 'data-testid': 'model-selector-panel' } });
  panel['__reactFiber$1'] = {
    memoizedProps: { value: { effortIndex, modelOptions: [neonMed, neonHigh], selectedModel: neonMed, groups: [] } },
    return: null,
  };
  const listWrap = env.makeEl('div');
  panel.appendChild(listWrap);

  // Pre-seed an orphan .ces-ag-section before mounting
  const orphanBefore = env.makeEl('div', { className: 'ces-ag-section', attrs: { 'data-ces-part': 'ag-section', 'data-orphan': '1' } });
  panel.appendChild(orphanBefore);
  portal.appendChild(panel);
  env.body.appendChild(portal);

  env.win.AntigravityCodexEffortSlider = upstreamLib;
  const ctl = sliderCoexist.createEffortSliderController({ window: env.win, document: env.doc });
  ctl.sync({ effortSliderModule: 'on', effortMemory: 'on' });

  const afterMount = panel.querySelectorAll('.ces-ag-section');
  assert.equal(afterMount.length, 1, 'Mount must sweep pre-existing orphan .ces-ag-section');
  assert.equal(afterMount[0].getAttribute('data-orphan'), null, 'Remaining section must be the live mounted one');

  // Inject a stray duplicate .ces-ag-section while mounted and rescan
  const orphanDuring = env.makeEl('div', { className: 'ces-ag-section', attrs: { 'data-ces-part': 'ag-section', 'data-orphan': '2' } });
  panel.appendChild(orphanDuring);
  assert.equal(panel.querySelectorAll('.ces-ag-section').length, 2);
  ctl.sync({ effortSliderModule: 'on', effortMemory: 'on' });

  const afterRescan = panel.querySelectorAll('.ces-ag-section');
  assert.equal(afterRescan.length, 1, 'Rescan reuse branch must remove stray duplicate .ces-ag-section');
  assert.equal(afterRescan[0].getAttribute('data-orphan'), null);

  ctl.destroy();
  env.bus.dispose(env.doc, env.win);
});

test('I#571 same-class regression: upstream-client _syncAgDom fallback without _MS does not throw on Orchestrator trigger', () => {
  const env = createV238Env();
  const neonMed = { label: 'Gemini 4 Neon (Medium)', value: 1533, modelId: 'gemini-4-neon-medium' };
  const neonHigh = { label: 'Gemini 4 Neon (High)', value: 1532, modelId: 'gemini-4-neon-high' };
  const orchOpt = { label: 'Orchestrator', value: 2001, modelId: 'orchestrator' };
  const effortIndex = new Map([['gemini-4-neon', new Map([['medium', neonMed], ['high', neonHigh]])]]);
  const orchestratorPlannerIndex = new Map([['gemini-4-neon', new Map([['medium', neonMed], ['high', neonHigh]])]]);
  const ctxVal = {
    effortIndex,
    modelOptions: [orchOpt, neonMed, neonHigh],
    selectedModel: orchOpt,
    orchestratorPlanners: [neonMed, neonHigh],
    orchestratorPlannerIndex,
    orchestratorDefaultPlanner: neonHigh,
    orchestratorPick: { model: neonHigh, select() {} },
    groups: [],
  };

  // Trigger button present so `trig` is truthy while `profile.isOrchestrator` is true
  const trig = env.makeEl('button', { attrs: { 'data-testid': 'model-selector-trigger', 'aria-expanded': 'true' } });
  const trigSpan = env.makeEl('span', { className: 'min-w-0', text: 'Orchestrator' });
  trig.appendChild(trigSpan);
  env.body.appendChild(trig);

  const portal = env.makeEl('div', { attrs: { id: ':rorchfb:', 'data-base-ui-portal': '' } });
  const panel = env.makeEl('div', { attrs: { 'data-testid': 'model-selector-panel' } });
  panel['__reactFiber$1'] = { memoizedProps: { value: ctxVal }, return: null };
  const orchRow = env.makeEl('div', { attrs: { role: 'menuitem', 'data-testid': 'model-selector-orchestrator' }, text: 'Orchestrator' });
  panel.appendChild(orchRow);
  portal.appendChild(panel);
  env.body.appendChild(portal);

  // Load upstream-client.js in an isolated VM context without require or __agPrismModelSync so _MS is undefined
  const src = fs.readFileSync(path.join(ROOT, 'vendor', 'effort-slider', 'upstream-client.js'), 'utf8');
  const sandbox = {
    window: env.win,
    document: env.doc,
    console,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Math,
    Date,
    RegExp,
    JSON,
    Promise,
    Error,
    TypeError,
    setTimeout: env.win.setTimeout,
    clearTimeout: env.win.clearTimeout,
    queueMicrotask: (fn) => fn(),
    __agCodexEffortSliderDisableAutoBoot: true,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(src, sandbox, { filename: 'upstream-client-no-ms.js' });
  const noMsLib = sandbox.AntigravityCodexEffortSlider;
  assert.ok(noMsLib && typeof noMsLib.installCodexEffortSlider === 'function', 'Isolated upstream-client must export installCodexEffortSlider');

  let inst = null;
  assert.doesNotThrow(() => {
    inst = noMsLib.installCodexEffortSlider({ document: env.doc, window: env.win, root: env.win });
  }, '_syncAgDom fallback without _MS must not throw TypeError (os?.querySelector) when profile.isOrchestrator is true');
  assert.ok(inst);
  inst.destroy?.();
  env.bus.dispose(env.doc, env.win);
});

test('Orchestrator L1 row and L2 submenu tint localized effort labels and restore cleanly on teardown', () => {
  const env = createV238Env();
  const neonLevels = ['Low', 'Medium', 'High', 'Extra High'].map((l, i) => ({ label: `Gemini Neon (${l})`, value: 100 + i }));
  const claudeLevels = ['Low', 'Medium', 'High'].map((l, i) => ({ label: `Claude Opus 5.5 (${l})`, value: 200 + i }));
  const orchOpt = { label: 'Orchestrator (Neon)', modelId: 'gemini-pro-orchestrator-neon', value: 999 };
  const scVal = {
    selectedModel: orchOpt,
    modelOptions: [...neonLevels, ...claudeLevels, orchOpt],
    effortIndex: new Map([
      ['Gemini Neon', new Map([['low', neonLevels[0]], ['medium', neonLevels[1]], ['high', neonLevels[2]], ['xhigh', neonLevels[3]]])],
      ['Claude Opus 5.5', new Map([['low', claudeLevels[0]], ['medium', claudeLevels[1]], ['high', claudeLevels[2]]])],
    ]),
    orchestratorPlanners: [...neonLevels, ...claudeLevels],
    orchestratorDefaultPlanner: neonLevels[3],
    orchestratorPick: { select() {} },
    isOpen: true,
    setSelectedModel() {},
  };
  const fiber = { memoizedProps: { value: scVal }, return: { memoizedProps: { conversationId: 'conv-orch-tint' }, return: null } };

  const panel = env.makeEl('div', { attrs: { 'data-testid': 'model-selector-panel', role: 'menu' } });
  panel.__reactFiber$t = fiber;
  const l1Row = env.makeEl('div', { attrs: { role: 'menuitem', 'data-testid': 'model-selector-orchestrator' } });
  const l1Model = env.makeEl('span', { attrs: { 'data-testid': 'model-selector-orchestrator-model' } });
  const l1Text = env.makeText('Gemini Neon 极高');
  l1Model.appendChild(l1Text);
  l1Row.appendChild(env.makeEl('span', { text: 'Orchestrator' }));
  l1Row.appendChild(l1Model);
  panel.appendChild(l1Row);

  const l2Menu = env.makeEl('div', { attrs: { role: 'menu', 'data-ag-cs-orch-l2': '1' } });
  const mkL2 = (base, effText) => {
    const row = env.makeEl('div', { attrs: { role: 'menuitem', 'data-testid': 'orchestrator-picker-row', 'data-model-base': base, 'data-ces-orch-row': '1' } });
    const wrap = env.makeEl('span');
    wrap.appendChild(env.makeEl('img', { attrs: { 'data-testid': 'model-selector-icon' } }));
    wrap.appendChild(env.makeEl('span', { text: base }));
    const eff = env.makeEl('span', { className: 'shrink-0 opacity-70', text: effText });
    wrap.appendChild(eff);
    const chevron = env.makeEl('span', { attrs: { 'data-ces-has-icon': '1' } });
    chevron.appendChild(env.makeEl('svg'));
    row.appendChild(wrap);
    row.appendChild(chevron);
    l2Menu.appendChild(row);
    return { row, eff };
  };
  const neon = mkL2('Gemini Neon', '中');
  const claude = mkL2('Claude Opus 5.5', 'High');
  Object.assign(claude.eff.style, { color: 'navy', opacity: '0.7', fontWeight: '400' });
  claude.eff.setAttribute('data-ces-part', 'original');

  env.body.appendChild(panel);
  env.body.appendChild(l2Menu);

  const ctl = sliderCoexist.createEffortSliderController({ window: env.win, document: env.doc });
  try {
    ctl.sync({ effortSliderModule: 'on' });
    const badge = l1Model.nextSibling;
    assert.equal(l1Model.firstChild, l1Text, 'React-owned text node must stay attached');
    assert.equal(l1Text.nodeValue, 'Gemini Neon');
    assert.equal(badge?.getAttribute?.('data-ces-part'), 'orch-effort');
    assert.equal(badge?.getAttribute?.('data-ag-owned'), '1');
    assert.equal(badge?.textContent, '极高');
    assert.equal(badge?.style.color, '#8b5cf6');
    assert.equal(badge?.style.fontWeight, '600');
    assert.equal(badge?.style.opacity, '1');

    assert.equal(neon.eff.getAttribute('data-ces-part'), 'orch-l2-effort');
    assert.equal(neon.eff.style.color, upstreamLib.valueColorFor('Medium', 1, 4, false, false, false));
    assert.equal(neon.eff.style.opacity, '1');
    assert.equal(neon.eff.style.fontWeight, '600');
    assert.equal(claude.eff.getAttribute('data-ces-part'), 'orch-l2-effort');
    assert.equal(claude.eff.style.color, upstreamLib.valueColorFor('High', 2, 3, true, false, false));

    env.doc.documentElement.setAttribute('data-ag-cs-accent', 'mono');
    ctl.sync({ effortSliderModule: 'on' });
    assert.equal(badge.style.color, '');
    assert.equal(neon.eff.style.color, '');

    env.doc.documentElement.setAttribute('data-ag-cs-accent', 'follow');
    l1Text.nodeValue = 'Gemini Neon Extra High';
    neon.eff.textContent = '极高';
    ctl.sync({ effortSliderModule: 'on' });
    assert.equal(l1Model.nextSibling.textContent, 'Extra High');
    assert.equal(l1Model.nextSibling.style.color, '#8b5cf6');
    assert.equal(neon.eff.style.color, '#8b5cf6');

    ctl.sync({ effortSliderModule: 'off' });
    assert.equal(l1Text.nodeValue, 'Gemini Neon Extra High', 'teardown must restore full host text');
    assert.equal(l1Row.querySelectorAll('[data-ces-part="orch-effort"]').length, 0);
    assert.equal(neon.eff.hasAttribute('data-ces-part'), false);
    assert.equal(neon.eff.style.color, '');
    assert.equal(claude.eff.style.color, 'navy');
    assert.equal(claude.eff.style.opacity, '0.7');
    assert.equal(claude.eff.style.fontWeight, '400');
    assert.equal(claude.eff.getAttribute('data-ces-part'), 'original');
  } finally {
    ctl.destroy();
    env.bus.dispose(env.doc, env.win);
  }
});

test('Model flicker Fix 2: _commitAgOpt & commitPeerOpt suppress ed.focus() and ed.__lexicalEditor.focus() without prototype mutation, restore descriptors, and recover prevFocus on bypass', () => {
  const modelSync = require(path.join(ROOT, 'vendor', 'effort-slider', 'model-sync-helper.js'));
  const env = createV238Env();
  const neonMed = { label: 'Gemini 4 Neon (Medium)', modelId: 'gemini-4-neon-medium', value: 1533 };
  const neonHigh = { label: 'Gemini 4 Neon (High)', modelId: 'gemini-4-neon-high', value: 1532 };
  const neonXHigh = { label: 'Gemini 4 Neon (XHigh)', modelId: 'gemini-4-neon-xhigh', value: 1535 };
  const effortIndex = new Map([['gemini-4-neon', new Map([['medium', neonMed], ['high', neonHigh], ['xhigh', neonXHigh]])]]);

  // Case A: Prototype-inherited focus on editor + LexicalEditor instance (mirrors real Chromium + Antigravity 2.43+)
  let edProtoFocusCalls = 0;
  let lexProtoFocusCalls = 0;
  const edProto = { focus() { edProtoFocusCalls += 1; env.doc.activeElement = this; this.dispatchEvent({ type: 'focus' }); } };
  const lexProto = { focus() { lexProtoFocusCalls += 1; } };
  const lexicalEditor = Object.create(lexProto);

  const inputBox = env.makeEl('div', { attrs: { 'data-testid': 'agent-input-box' } });
  const editor = Object.assign(Object.create(edProto), env.makeEl('div', { attrs: { contenteditable: 'true' } }));
  delete editor.focus; // Ensure focus is strictly inherited from edProto
  editor.__lexicalEditor = lexicalEditor;
  inputBox.appendChild(editor);

  const trigger = env.makeEl('button', { attrs: { 'data-testid': 'model-selector-trigger', 'aria-expanded': 'true' } });
  const trigSpan = env.makeEl('span', { className: 'min-w-0' });
  trigSpan.appendChild(env.makeText('Gemini 4 Neon'));
  trigSpan.appendChild(env.makeEl('span', { className: 'opacity-70', text: ' High' }));
  trigger.appendChild(trigSpan);
  inputBox.appendChild(trigger);
  env.body.appendChild(inputBox);

  // Linked peer pane with own-property focus descriptor
  let peerEdFocusCalls = 0;
  let peerLexFocusCalls = 0;
  const peerInputBox = env.makeEl('div', { attrs: { 'data-testid': 'agent-input-box' } });
  const peerEditor = env.makeEl('div', { attrs: { contenteditable: 'true' } });
  const peerOwnFocus = function peerFocusFn() { peerEdFocusCalls += 1; };
  Object.defineProperty(peerEditor, 'focus', { value: peerOwnFocus, writable: true, enumerable: false, configurable: true });
  peerEditor.__lexicalEditor = { focus() { peerLexFocusCalls += 1; } };
  const peerTrigger = env.makeEl('button', { attrs: { 'data-testid': 'model-selector-trigger' } });
  peerTrigger.appendChild(env.makeEl('span', { className: 'min-w-0', text: 'Gemini 4 Neon High' }));
  peerInputBox.appendChild(peerEditor);
  peerInputBox.appendChild(peerTrigger);
  env.body.appendChild(peerInputBox);

  let selectedModel = neonHigh;
  let peerSelectedModel = neonHigh;
  let focusEventsOnEd = 0;
  editor.addEventListener('focus', () => { focusEventsOnEd += 1; }, false);

  const scVal = {
    effortIndex,
    modelOptions: [neonMed, neonHigh, neonXHigh],
    get selectedModel() { return selectedModel; },
  };
  const opProps = {
    open: true,
    modelOptions: [neonMed, neonHigh, neonXHigh],
    get selectedModel() { return selectedModel; },
    setIsOpen() {},
    setSelectedModel(opt) {
      selectedModel = opt;
      // Mirrors Antigravity Zbe W(): calls LexicalEditor.focus() AND direct ed.focus()
      editor.__lexicalEditor.focus();
      editor.focus();
    },
  };
  const peerFiber = {
    memoizedProps: {
      value: {
        effortIndex,
        modelOptions: [neonMed, neonHigh, neonXHigh],
        get selectedModel() { return peerSelectedModel; },
      },
    },
    return: {
      memoizedProps: {
        open: false,
        modelOptions: [neonMed, neonHigh, neonXHigh],
        get selectedModel() { return peerSelectedModel; },
        setIsOpen() {},
        setSelectedModel(opt) {
          peerSelectedModel = opt;
          peerEditor.__lexicalEditor.focus();
          peerEditor.focus();
        },
      },
      return: { memoizedProps: { conversationId: 'conv-flicker-fix2', placement: 'top-start' }, return: null },
    },
  };
  const mainFiber = {
    memoizedProps: { value: scVal },
    return: { memoizedProps: opProps, return: { memoizedProps: { conversationId: 'conv-flicker-fix2', placement: 'top-start' }, return: null } },
  };
  trigger.__reactFiber$m = mainFiber;
  peerTrigger.__reactFiber$p = peerFiber;

  const panel = env.makeEl('div', { attrs: { 'data-testid': 'model-selector-panel', role: 'menu' } });
  panel.__reactFiber$pnl = mainFiber;
  const listWrap = env.makeEl('div');
  panel.appendChild(listWrap);
  env.body.appendChild(panel);

  let modelStateSyncs = 0;
  let heavySyncs = 0;
  env.win.__agPrism = {
    syncModelState() { modelStateSyncs += 1; },
    sync() { heavySyncs += 1; },
  };

  const obs = upstreamLib.installAntigravityObserver({ document: env.doc, window: env.win, MutationObserver: env.win.MutationObserver });
  const sliderRoot = panel.querySelector('.ces-root');
  assert.ok(sliderRoot, 'Slider must mount');
  env.doc.activeElement = sliderRoot;

  // Step High -> Extra High via keyboard on sliderRoot
  sliderRoot.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assert.equal(selectedModel, neonXHigh, 'Primary model must commit Extra High');
  assert.equal(peerSelectedModel, neonXHigh, 'Linked peer trigger must also commit Extra High');
  assert.equal(edProtoFocusCalls, 0, 'Primary ed.focus() must be suppressed at source');
  assert.equal(lexProtoFocusCalls, 0, 'Primary ed.__lexicalEditor.focus() must be suppressed at source');
  assert.equal(focusEventsOnEd, 0, '0 focus events must fire on editor during commit');
  assert.equal(env.doc.activeElement, sliderRoot, 'Focus must stay undisturbed on sliderRoot');
  assert.equal(peerEdFocusCalls, 0, 'Peer commitPeerOpt must suppress peerEditor.focus()');
  assert.equal(peerLexFocusCalls, 0, 'Peer commitPeerOpt must suppress peerEditor.__lexicalEditor.focus()');

  // Verify descriptors restored cleanly & prototypes untouched
  assert.equal(Object.prototype.hasOwnProperty.call(editor, 'focus'), false, 'Prototype-inherited editor.focus must not leave own property behind');
  assert.equal(Object.prototype.hasOwnProperty.call(lexicalEditor, 'focus'), false, 'Prototype-inherited lexicalEditor.focus must not leave own property behind');
  assert.equal(editor.focus, edProto.focus, 'editor.focus must resolve back to prototype method');
  assert.equal(lexicalEditor.focus, lexProto.focus, 'lexicalEditor.focus must resolve back to prototype method');
  const restoredPeerDesc = Object.getOwnPropertyDescriptor(peerEditor, 'focus');
  assert.equal(restoredPeerDesc?.value, peerOwnFocus, 'Peer own-property focus value must restore exactly');
  assert.equal(restoredPeerDesc?.enumerable, false, 'Peer own-property descriptor flags must restore exactly');

  // Verify Fix 3 in upstream-client: _syP() used lightweight syncModelState(), 0 calls to heavy sync()
  assert.ok(modelStateSyncs >= 1, 'Effort switch must call lightweight __agPrism.syncModelState()');
  assert.equal(heavySyncs, 0, 'Effort switch must NOT call heavy __agPrism.sync() when syncModelState is available');

  // Case B: Bypass fallback restores prevFocus even after capture blur (previously dead code)
  let prevFocusRestored = 0;
  let bypassBlurs = 0;
  const prevNode = { focus(opts) { prevFocusRestored += 1; prevNode._opts = opts; env.doc.activeElement = prevNode; } };
  const bypassEd = env.makeEl('div', { attrs: { contenteditable: 'true' } });
  bypassEd.blur = () => { bypassBlurs += 1; env.doc.activeElement = env.body; };
  env.doc.activeElement = prevNode;
  modelSync.runWithoutEditorFocus(bypassEd, () => {
    env.doc.activeElement = bypassEd;
    bypassEd.dispatchEvent({ type: 'focus' });
  }, env.doc);
  assert.ok(bypassBlurs >= 1, 'Bypass focus event must still blur editor');
  assert.equal(prevFocusRestored, 1, 'prevFocus.focus() must execute on bypass (no longer dead code)');
  assert.equal(env.doc.activeElement, prevNode);

  obs.stop();
  env.bus.dispose(env.doc, env.win);
});

test('Model flicker Fix 3: ui-runtime syncModelState() updates modelInfo, pane camp, Orchestrator crystal bar & PeriodicPicker with 0 markRim / 0 runSync / 0 iconFullRuns / 0 Dock.sync, and SLIDER_CSS drops filter:blur(8px)', () => {
  // 1) SLIDER_CSS .ces-ag-effort-value::after must use pure radial-gradient without filter:blur(...)
  const upSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'effort-slider', 'upstream-client.js'), 'utf8');
  const sliderRaw = (upSrc.match(/var SLIDER_CSS =\s*([\s\S]*?");\r?\n/) || [])[1] || '""';
  const sliderCss = (sliderRaw.match(/"(?:\\.|[^"\\])*"/g) || []).map((s) => JSON.parse(s)).join('');
  const afterRule = (sliderCss.match(/\}\.ces-ag-effort-value::after\{([^}]*)\}/) || [])[1] || '';
  assert.ok(afterRule.includes('radial-gradient('), '.ces-ag-effort-value::after must preserve soft radial-gradient glow');
  assert.equal(/filter\s*:/.test(afterRule), false, '.ces-ag-effort-value::after must not use filter:blur() over backdrop-filter overlay');

  // 2) Boot real ui-runtime.js in isolated VM sandbox with instrumented rim / icon / dock / picker mocks
  const env = createV238Env();
  const conv = env.makeEl('div', { attrs: { 'data-testid': 'conversation-view', 'data-cascade-id': 'cid-sync-light' } });
  const inputBox = env.makeEl('div', { attrs: { 'data-testid': 'agent-input-box' } });
  const card = env.makeEl('div', { className: 'surface-composer-card' });
  const trigger = env.makeEl('button', { attrs: { 'data-testid': 'model-selector-trigger' } });
  const trigSpan = env.makeEl('span', { className: 'min-w-0', text: 'Gemini 4 Neon High' });
  trigger.appendChild(trigSpan);
  card.appendChild(trigger);
  inputBox.appendChild(card);
  conv.appendChild(inputBox);
  env.body.appendChild(conv);

  const panelOverlay = env.makeEl('div', { className: 'agy-overlay', attrs: { role: 'menu' } });
  const panel = env.makeEl('div', { attrs: { 'data-testid': 'model-selector-panel' } });
  panelOverlay.appendChild(panel);
  env.body.appendChild(panelOverlay);

  let rimMarkDirtyCalls = 0;
  let hostIconSyncCalls = 0;
  let dockSyncCalls = 0;
  let pickerNotifyCalls = 0;
  let panelSyncCalls = 0;

  const sb = {
    document: env.doc,
    location: { pathname: '/conversation/cid-sync-light', href: 'http://127.0.0.1:8222/conversation/cid-sync-light' },
    navigator: { language: 'zh-CN' },
    performance: { now: () => 1000 },
    localStorage: env.win.localStorage,
    getComputedStyle: () => ({ getPropertyValue: () => '', backgroundColor: 'rgb(14,16,22)' }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval() {},
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    console,
    Map, Set, WeakMap, WeakSet, Math, Number, String, Boolean, Array, Object, Date, JSON, RegExp, Promise,
    __agPrismRimCanvas: {
      createPrismRimCanvasController() {
        return {
          getLastPointerPos: () => ({ x: -9999, y: -9999 }),
          markDirty() { rimMarkDirtyCalls += 1; },
          invalidateMetrics() {},
          invalidateGeometry() {},
          mountNewBoxes() {},
          cancelPendingRaf() {},
          teardown() {},
        };
      },
    },
    __agAnimatedIcons: {
      createHostIconController() {
        return {
          sync() { hostIconSyncCalls += 1; },
          restoreAll() {},
        };
      },
    },
    __agPrismDock: { sync() { dockSyncCalls += 1; } },
    __agPrismPeriodicPicker: { onHostTriggerChanged() { pickerNotifyCalls += 1; } },
  };
  sb.window = sb;
  sb.globalThis = sb;

  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'model-glyph-crystal.js'), 'utf8'), sb);
  const origFactory = sb.__agPrismModelGlyphCrystal.createModelGlyphCrystalController;
  sb.__agPrismModelGlyphCrystal = {
    ...sb.__agPrismModelGlyphCrystal,
    createModelGlyphCrystalController(opts) {
      const ctl = origFactory(opts);
      const origSyncPanel = ctl.syncModelSelectorPanel;
      return {
        ...ctl,
        syncModelSelectorPanel(prim) {
          panelSyncCalls += 1;
          return origSyncPanel(prim);
        },
      };
    },
  };
  vm.runInNewContext(readUiRuntimeSource(), sb);
  sb.__agCsUiMain({ motionLevel: 'ultra', themeId: 'classic' });

  const api = sb.__agPrism;
  assert.equal(typeof api?.syncModelState, 'function', 'ui-runtime must expose __agPrism.syncModelState()');

  try {
    const syncCountBefore = api.getState().perf.syncCount;
    const rimBefore = rimMarkDirtyCalls;
    const iconsBefore = hostIconSyncCalls;
    const dockBefore = dockSyncCalls;
    const pickerBefore = pickerNotifyCalls;
    const panelBefore = panelSyncCalls;

    // 1) Switch effort High -> Extra High
    trigSpan.textContent = 'Gemini 4 Neon Extra High';
    api.syncModelState();
    assert.equal(api.getState().modelInfo?.tier, 'xhigh', 'syncModelState must refresh modelInfo.tier');
    assert.equal(conv.getAttribute('data-ag-cs-pane-camp'), 'gemini');
    assert.equal(api.getState().perf.syncCount, syncCountBefore, 'syncModelState must NOT trigger full runSync');
    assert.equal(rimMarkDirtyCalls, rimBefore, 'syncModelState must NOT call prismRimCanvas.markDirty()');
    assert.equal(hostIconSyncCalls, iconsBefore, 'syncModelState must NOT trigger full hostIcons.sync()');
    assert.equal(dockSyncCalls, dockBefore, 'syncModelState must NOT call Dock.sync()');
    assert.equal(pickerNotifyCalls, pickerBefore + 1, 'syncModelState must notify PeriodicPicker');
    assert.equal(panelSyncCalls, panelBefore + 1, 'syncModelState must refresh model selector panel controller');

    // 2) Switch model brand Gemini -> Claude
    trigSpan.textContent = 'Claude Opus 5.5 High';
    api.syncModelState();
    assert.equal(api.getState().modelInfo?.brand, 'claude', 'syncModelState must refresh modelInfo.brand');
    assert.equal(conv.getAttribute('data-ag-cs-pane-camp'), 'claude', 'syncModelState must update pane camp attr');
    assert.equal(rimMarkDirtyCalls, rimBefore, 'Brand switch via syncModelState must still incur 0 markDirty calls');

    // 3) External theme (Borealis): syncModelState notifies PeriodicPicker without touching Classic rim/panel/dock
    env.html.setAttribute('data-ag-theme-id', 'borealis');
    const panelBeforeExt = panelSyncCalls;
    const pickerBeforeExt = pickerNotifyCalls;
    api.syncModelState();
    assert.equal(panelSyncCalls, panelBeforeExt, 'External theme must skip Classic modelGlyphCrystal panel sync');
    assert.equal(pickerNotifyCalls, pickerBeforeExt + 1, 'External theme must still notify PeriodicPicker');
    assert.equal(rimMarkDirtyCalls, rimBefore);
    assert.equal(dockSyncCalls, dockBefore);
  } finally {
    api.destroy?.();
    env.bus.dispose(env.doc, env.win);
  }
});

test('Issue #593: upstream-client & host-bridge defer effortMemoryMap config persistence while panel/picker is open and flush on close/stop/pagehide', () => {
  const env = createV238Env();
  const winListeners = new Map();
  env.win.addEventListener = (t, fn) => {
    if (!winListeners.has(t)) winListeners.set(t, new Set());
    winListeners.get(t).add(fn);
  };
  env.win.removeEventListener = (t, fn) => {
    winListeners.get(t)?.delete(fn);
  };
  const emitWin = (type) => {
    for (const fn of [...(winListeners.get(type) || [])]) fn({ type });
  };

  const savedPatches = [];
  const cfgObj = { effortMemoryMap: { 'Gemini 4 Neon': 'high' } };
  env.win.__agPrism = {
    getState: () => ({ cfg: cfgObj }),
    saveSettingsBatch(patch) {
      savedPatches.push(patch);
      if (patch?.effortMemoryMap) cfgObj.effortMemoryMap = patch.effortMemoryMap;
    },
  };

  const neonLow = { label: 'Gemini 4 Neon (Low)', value: 1530, modelId: 'gemini-4-neon-low' };
  const neonMed = { label: 'Gemini 4 Neon (Medium)', value: 1531, modelId: 'gemini-4-neon-medium' };
  const neonHigh = { label: 'Gemini 4 Neon (High)', value: 1532, modelId: 'gemini-4-neon-high' };
  const neonXHigh = { label: 'Gemini 4 Neon (Extra High)', value: 1535, modelId: 'gemini-4-neon-xhigh' };
  const effortIndex = new Map([
    ['gemini-4-neon', new Map([['low', neonLow], ['medium', neonMed], ['high', neonHigh], ['xhigh', neonXHigh]])],
  ]);
  const ctxVal = {
    effortIndex,
    modelOptions: [neonLow, neonMed, neonHigh, neonXHigh],
    selectedModel: neonHigh,
    groups: [],
    setModelConfigByLabelForConversation(lbl) {
      const hit = ctxVal.modelOptions.find((o) => o.label === lbl);
      if (hit) ctxVal.selectedModel = hit;
    },
  };

  const portal = env.makeEl('div', { attrs: { id: ':r593:', 'data-base-ui-portal': '' } });
  const panel = env.makeEl('div', { attrs: { 'data-testid': 'model-selector-panel' } });
  panel['__reactFiber$1'] = { memoizedProps: { value: ctxVal }, return: null };
  panel.appendChild(env.makeEl('div'));
  portal.appendChild(panel);
  env.body.appendChild(portal);

  const obs = upstreamLib.installAntigravityObserver({
    document: env.doc,
    window: env.win,
    MutationObserver: env.win.MutationObserver,
    rememberEffort: true,
    effortMemoryMap: cfgObj.effortMemoryMap,
  });

  // 1) Drag/step effort while panel is open: localStorage updates immediately, 0 saveSettingsBatch calls
  const sliderTrack = panel.querySelector('[role="slider"]');
  assert.ok(sliderTrack, 'Slider track must mount inside open model-selector-panel');
  sliderTrack.dispatchEvent({ type: 'keydown', key: 'ArrowRight' }); // high -> xhigh
  assert.equal(JSON.parse(env.win.localStorage.getItem('ag.prism.effortMemory.v1')).models['Gemini 4 Neon'], 'xhigh');
  assert.equal(savedPatches.length, 0, 'Must emit 0 saveSettingsBatch calls while model-selector-panel stays open');

  sliderTrack.dispatchEvent({ type: 'keydown', key: 'ArrowLeft' }); // xhigh -> high
  sliderTrack.dispatchEvent({ type: 'keydown', key: 'ArrowLeft' }); // high -> medium
  assert.equal(JSON.parse(env.win.localStorage.getItem('ag.prism.effortMemory.v1')).models['Gemini 4 Neon'], 'medium');
  assert.equal(savedPatches.length, 0, 'Repeated effort changes while panel open must still emit 0 saveSettingsBatch calls');

  // 2) Close panel -> rescan flushes once with final settled value
  portal.remove();
  obs.rescan();
  assert.equal(savedPatches.length, 1, 'Closing model-selector-panel must flush effortMemoryMap once');
  assert.deepEqual(savedPatches[0].effortMemoryMap, { 'Gemini 4 Neon': 'medium' });

  // 3) Reopen panel, drag away and back to identical value -> 0 redundant flush on close
  env.body.appendChild(portal);
  obs.rescan();
  const track2 = panel.querySelector('[role="slider"]');
  track2.dispatchEvent({ type: 'keydown', key: 'ArrowRight' }); // medium -> high
  track2.dispatchEvent({ type: 'keydown', key: 'ArrowLeft' }); // high -> medium (unchanged vs saved)
  assert.equal(savedPatches.length, 1);
  portal.remove();
  obs.rescan();
  assert.equal(savedPatches.length, 1, 'Returning to already-persisted effort before close must emit 0 redundant saves');

  // 4) Reopen panel, change to low, fire pagehide while panel still open -> flushes immediately
  env.body.appendChild(portal);
  obs.rescan();
  panel.querySelector('[role="slider"]').dispatchEvent({ type: 'keydown', key: 'ArrowLeft' }); // medium -> low
  assert.equal(savedPatches.length, 1);
  emitWin('pagehide');
  assert.equal(savedPatches.length, 2, 'pagehide must flush pending effortMemoryMap while panel is open');
  assert.deepEqual(savedPatches[1].effortMemoryMap, { 'Gemini 4 Neon': 'low' });

  // 5) Change to high while open, call stop() -> flushes once and unregisters pagehide listener (0 leaks)
  panel.querySelector('[role="slider"]').dispatchEvent({ type: 'keydown', key: 'ArrowRight' }); // low -> medium
  panel.querySelector('[role="slider"]').dispatchEvent({ type: 'keydown', key: 'ArrowRight' }); // medium -> high
  assert.equal(savedPatches.length, 2);
  obs.stop();
  assert.equal(savedPatches.length, 3, 'stop() must flush pending effortMemoryMap');
  assert.deepEqual(savedPatches[2].effortMemoryMap, { 'Gemini 4 Neon': 'high' });
  assert.equal(winListeners.get('pagehide')?.size || 0, 0, 'stop() must remove pagehide listener with 0 leaks');

  // 6) Same-source host-bridge.js: defers while periodic picker (data-ag-pp-open="1") is open, flushes on close/pagehide
  portal.remove();
  const hbSaves = [];
  const hbCfg = { effortMemoryMap: { 'Gemini 4 Carbon': 'medium' } };
  const hbWin = {
    document: env.doc,
    localStorage: env.win.localStorage,
    __agPrism: {
      getState: () => ({ cfg: hbCfg }),
      saveSettingsBatch(patch) {
        hbSaves.push(patch);
        if (patch?.effortMemoryMap) hbCfg.effortMemoryMap = patch.effortMemoryMap;
      },
    },
    _ls: new Set(),
    addEventListener(t, fn) { if (t === 'pagehide') this._ls.add(fn); },
    removeEventListener(t, fn) { if (t === 'pagehide') this._ls.delete(fn); },
  };
  hostBridge.setOpenTooltipSuppression(env.doc, true);
  assert.equal(hostBridge.writeSharedEffortMemory(hbWin, env.doc, 'Gemini 4 Carbon (High)', 'xhigh', false), true);
  assert.equal(JSON.parse(env.win.localStorage.getItem('ag.prism.effortMemory.v1')).models['Gemini 4 Carbon'], 'xhigh');
  assert.equal(hbSaves.length, 0, 'host-bridge must defer saveSettingsBatch while periodic picker is open');

  hostBridge.setOpenTooltipSuppression(env.doc, false);
  assert.equal(hbSaves.length, 1, 'Closing periodic picker (setOpenTooltipSuppression false) must flush effortMemoryMap once');
  assert.equal(hbSaves[0].effortMemoryMap['Gemini 4 Carbon'], 'xhigh');
  assert.equal(hbWin._ls.size, 0, 'Flushing on picker close must remove pagehide listener with 0 leaks');

  // 7) host-bridge.js pagehide flush while periodic picker is still open
  hostBridge.setOpenTooltipSuppression(env.doc, true);
  assert.equal(hostBridge.writeSharedEffortMemory(hbWin, env.doc, 'Gemini 4 Carbon (High)', 'low', false), true);
  assert.equal(hbSaves.length, 1);
  assert.equal(hbWin._ls.size, 1);
  for (const fn of [...hbWin._ls]) fn({ type: 'pagehide' });
  assert.equal(hbSaves.length, 2, 'host-bridge pagehide must flush deferred effortMemoryMap');
  assert.equal(hbSaves[1].effortMemoryMap['Gemini 4 Carbon'], 'low');
  assert.equal(hbWin._ls.size, 0, 'pagehide flush must clean up listener with 0 leaks');
  hostBridge.setOpenTooltipSuppression(env.doc, false);

  env.bus.dispose(env.doc, env.win);
});

test('Blind-review [P1-10] & [P2-4]: live __agPrism effortMemoryMap overrides baked opts.effortMemoryMap (including late mount) and native panel close cross-flushes hostBridge pending effort', () => {
  const env = createV238Env();
  const neonLow = { label: 'Gemini 4 Neon (Low)', value: 1530, modelId: 'gemini-4-neon-low' };
  const neonMed = { label: 'Gemini 4 Neon (Medium)', value: 1531, modelId: 'gemini-4-neon-medium' };
  const neonHigh = { label: 'Gemini 4 Neon (High)', value: 1532, modelId: 'gemini-4-neon-high' };
  const neonXHigh = { label: 'Gemini 4 Neon (Extra High)', value: 1535, modelId: 'gemini-4-neon-xhigh' };
  const neonUltra = { label: 'Gemini 4 Neon (Ultra)', value: 1536, modelId: 'gemini-4-neon-ultra' };
  const effortIndex = new Map([
    ['gemini-4-neon', new Map([['low', neonLow], ['medium', neonMed], ['high', neonHigh], ['xhigh', neonXHigh], ['ultra', neonUltra]])],
  ]);
  const ctxVal = {
    effortIndex,
    modelOptions: [neonLow, neonMed, neonHigh, neonXHigh, neonUltra],
    selectedModel: neonHigh,
    groups: [],
  };
  const trig = env.makeEl('button', { attrs: { 'data-testid': 'model-selector-trigger' } });
  trig['__reactFiber$1'] = { memoizedProps: { value: ctxVal }, return: null };
  env.body.appendChild(trig);

  // 1) Live __agPrism cfg.effortMemoryMap MUST beat stale/empty baked opts.effortMemoryMap:{}
  const liveCfg = { effortMemoryMap: { 'Gemini 4 Neon': 'xhigh' } };
  const savedPatches = [];
  env.win.__agPrism = {
    getState: () => ({ cfg: liveCfg }),
    saveSettingsBatch(patch) {
      savedPatches.push(patch);
      if (patch?.effortMemoryMap) liveCfg.effortMemoryMap = patch.effortMemoryMap;
    },
  };
  const obs1 = upstreamLib.installEffortMemoryGuard({
    document: env.doc,
    window: env.win,
    MutationObserver: env.win.MutationObserver,
    effortMemoryMap: {},
  });
  assert.equal(obs1.getMemory().models['Gemini 4 Neon'], 'xhigh', 'Live runtime effortMemoryMap must take precedence over empty baked {}');
  obs1.stop();

  // 2) Late-mounted __agPrism: baked {} at init must NOT lock out _lateC when __agPrism mounts later
  env.win.localStorage.removeItem('ag.prism.effortMemory.v1');
  delete env.win.__agPrism;
  const obsLate = upstreamLib.installEffortMemoryGuard({
    document: env.doc,
    window: env.win,
    MutationObserver: env.win.MutationObserver,
    effortMemoryMap: {},
  });
  env.win.__agPrism = {
    getState: () => ({ cfg: { effortMemoryMap: { 'Gemini 4 Carbon': 'ultra' } } }),
    saveSettingsBatch(patch) { savedPatches.push(patch); },
  };
  obsLate.rescan();
  assert.equal(obsLate.getMemory().models['Gemini 4 Carbon'], 'ultra', 'Late-mounted live __agPrism effortMemoryMap must merge even when baked opts had {}');
  obsLate.stop();

  // 3) Fallback to explicit opts.effortMemoryMap when live runtime is absent
  env.win.localStorage.removeItem('ag.prism.effortMemory.v1');
  delete env.win.__agPrism;
  const obsFb = upstreamLib.installEffortMemoryGuard({
    document: env.doc,
    window: env.win,
    MutationObserver: env.win.MutationObserver,
    effortMemoryMap: { 'Gemini 4 Neon': 'medium' },
  });
  assert.equal(obsFb.getMemory().models['Gemini 4 Neon'], 'medium', 'Explicit opts.effortMemoryMap must remain fallback when live runtime is absent');
  obsFb.stop();

  // 4) [P2-4]: Closing native model-selector-panel cross-flushes pending hostBridge.writeSharedEffortMemory
  env.win.localStorage.removeItem('ag.prism.effortMemory.v1');
  const hbSaves = [];
  const hbCfg = { effortMemoryMap: { 'Gemini 4 Carbon': 'medium', 'Gemini 4 Neon': 'high' } };
  env.win.__agPrism = {
    getState: () => ({ cfg: hbCfg }),
    saveSettingsBatch(patch) {
      hbSaves.push(patch);
      if (patch?.effortMemoryMap) hbCfg.effortMemoryMap = patch.effortMemoryMap;
    },
  };
  env.win.__agPeriodicHostBridge = hostBridge;

  const portal = env.makeEl('div', { attrs: { id: ':rp24:', 'data-base-ui-portal': '' } });
  const panel = env.makeEl('div', { attrs: { 'data-testid': 'model-selector-panel' } });
  panel['__reactFiber$1'] = { memoizedProps: { value: ctxVal }, return: null };
  panel.appendChild(env.makeEl('div'));
  portal.appendChild(panel);
  env.body.appendChild(portal);

  const obsPanel = upstreamLib.installAntigravityObserver({
    document: env.doc,
    window: env.win,
    MutationObserver: env.win.MutationObserver,
    rememberEffort: true,
    effortMemoryMap: {},
  });
  assert.equal(hostBridge.writeSharedEffortMemory(env.win, env.doc, 'Gemini 4 Carbon (High)', 'max', false), true);
  assert.equal(hbSaves.length, 0, 'hostBridge write must defer while native model-selector-panel is open');

  portal.remove();
  obsPanel.rescan();
  assert.equal(hbSaves.length, 1, 'Closing native model-selector-panel must cross-flush pending hostBridge effortMemoryMap');
  assert.equal(hbSaves[0].effortMemoryMap['Gemini 4 Carbon'], 'max');
  obsPanel.stop();
  env.bus.dispose(env.doc, env.win);
});

test('Blind-review [R2-P1-1]: Effort Slider and Periodic Picker cross-module writes merge latest effortMemoryMap without clobbering other models', () => {
  const env = createV238Env();
  const neonLow = { label: 'Gemini 4 Neon (Low)', value: 1530, modelId: 'gemini-4-neon-low' };
  const neonMed = { label: 'Gemini 4 Neon (Medium)', value: 1531, modelId: 'gemini-4-neon-medium' };
  const neonHigh = { label: 'Gemini 4 Neon (High)', value: 1532, modelId: 'gemini-4-neon-high' };
  const carbonLow = { label: 'Gemini 4 Carbon (Low)', value: 1540, modelId: 'gemini-4-carbon-low' };
  const carbonXHigh = { label: 'Gemini 4 Carbon (Extra High)', value: 1545, modelId: 'gemini-4-carbon-xhigh' };
  const effortIndex = new Map([
    ['gemini-4-neon', new Map([['low', neonLow], ['medium', neonMed], ['high', neonHigh]])],
    ['gemini-4-carbon', new Map([['low', carbonLow], ['xhigh', carbonXHigh]])],
  ]);
  const ctxVal = {
    effortIndex,
    modelOptions: [neonLow, neonMed, neonHigh, carbonLow, carbonXHigh],
    selectedModel: neonMed,
    setSelectedModel(opt) { ctxVal.selectedModel = opt; },
    groups: [],
  };
  const trig = env.makeEl('button', { attrs: { 'data-testid': 'model-selector-trigger' } });
  trig.textContent = neonMed.label;
  trig['__reactFiber$1'] = { memoizedProps: { value: ctxVal }, return: null };
  env.body.appendChild(trig);

  const liveCfg = { effortMemoryMap: { 'Gemini 4 Neon': 'medium' } };
  const savedPatches = [];
  env.win.__agPrism = {
    getState: () => ({ cfg: liveCfg }),
    saveSettingsBatch(patch) {
      savedPatches.push(patch);
      if (patch?.effortMemoryMap) liveCfg.effortMemoryMap = { ...patch.effortMemoryMap };
    },
  };
  env.win.__agPeriodicHostBridge = hostBridge;

  // 1) Initialize Effort Slider observer (loads Neon=medium)
  const obs = upstreamLib.installEffortMemoryGuard({
    document: env.doc,
    window: env.win,
    MutationObserver: env.win.MutationObserver,
    rememberEffort: true,
    effortMemoryMap: {},
  });
  assert.equal(obs.getMemory().models['Gemini 4 Neon'], 'medium');

  // 2) Periodic Picker writes Carbon=xhigh directly via hostBridge while Effort Slider stays mounted
  assert.equal(hostBridge.writeSharedEffortMemory(env.win, env.doc, 'Gemini 4 Carbon (High)', 'xhigh', false), true);
  assert.equal(liveCfg.effortMemoryMap['Gemini 4 Carbon'], 'xhigh');

  // 3) Host switches Neon from Medium -> High via Effort Slider (_syncHostEff -> _recEff)
  ctxVal.selectedModel = neonHigh;
  trig.textContent = neonHigh.label;
  obs.rescan();

  const storedAfterNeon = JSON.parse(env.win.localStorage.getItem('ag.prism.effortMemory.v1') || '{}');
  assert.equal(storedAfterNeon.models?.['Gemini 4 Neon'], 'high', 'Effort Slider must persist edited model B (Neon=high)');
  assert.equal(storedAfterNeon.models?.['Gemini 4 Carbon'], 'xhigh', 'Effort Slider write must NEVER clobber Periodic Picker model A (Carbon=xhigh) in localStorage');
  assert.equal(liveCfg.effortMemoryMap['Gemini 4 Neon'], 'high', 'saveSettingsBatch must persist Neon=high');
  assert.equal(liveCfg.effortMemoryMap['Gemini 4 Carbon'], 'xhigh', 'saveSettingsBatch must preserve Periodic Picker Carbon=xhigh');

  // 4) First sight of Carbon in _syncHostEff with host label Low must NOT overwrite Periodic Picker Carbon=xhigh
  ctxVal.selectedModel = carbonLow;
  trig.textContent = carbonLow.label;
  obs.rescan();
  assert.equal(liveCfg.effortMemoryMap['Gemini 4 Carbon'], 'xhigh', 'First-seen _syncHostEff must merge latest memory before seeding default');

  // 5) Reverse deferred flush: Periodic Picker defers Carbon=ultra while open, Effort Slider edits Neon=low, then Periodic Picker flushes -> BOTH survive
  env.doc.documentElement.setAttribute('data-ag-pp-open', '1');
  assert.equal(hostBridge.writeSharedEffortMemory(env.win, env.doc, 'Gemini 4 Carbon (High)', 'ultra', false), true);
  ctxVal.selectedModel = neonLow;
  trig.textContent = neonLow.label;
  obs.rescan();
  hostBridge.setOpenTooltipSuppression(env.doc, false);
  assert.equal(liveCfg.effortMemoryMap['Gemini 4 Carbon'], 'ultra', 'Deferred hostBridge flush must persist Carbon=ultra');
  assert.equal(liveCfg.effortMemoryMap['Gemini 4 Neon'], 'low', 'Deferred hostBridge flush must preserve Effort Slider Neon=low');

  obs.stop();
  env.bus.dispose(env.doc, env.win);
});
