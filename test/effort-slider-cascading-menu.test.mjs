// 模块域单测：Antigravity 2.38.0 级联二级思考子菜单适配、domBus Portal 自动挂载、Extra High 排版与防抢闭
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');

globalThis.__agCodexEffortSliderDisableAutoBoot = true;
const domBusMod = require(path.join(ROOT, 'src', 'runtime', 'dom-bus.js'));
const sliderCoexist = require(path.join(ROOT, 'vendor', 'effort-slider', 'slider-coexist.js'));
const upstreamLib = require(path.join(ROOT, 'vendor', 'effort-slider', 'upstream-client.js'));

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
  const css = (upSrc.match(/var SLIDER_CSS = "([^\n]*)";/) || [])[1] || '';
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
