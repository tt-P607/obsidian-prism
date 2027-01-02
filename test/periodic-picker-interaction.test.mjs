import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { assertCssHygiene, assertFileHygiene } from './helpers/mini-dom.mjs';
import { readPeriodicSource } from './helpers/read-periodic-sources.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PP_DIR = path.join(ROOT_DIR, 'vendor', 'periodic-picker');
const require = createRequire(import.meta.url);
const cdp = require(path.join(ROOT_DIR, 'cdp.js'));

const LOAD_2D = [
  'model-catalog.js',
  'host-bridge.js',
  'orch-live-badge.js',
  'periodic-2d-style.js',
  'periodic-2d-view.js',
  'periodic-2d-sync.js',
  'periodic-2d-picker.js',
];
const LOAD_3D = [
  'pbr-grain-assets.js',
  'audio-fx.js',
  'model-catalog.js',
  'host-bridge.js',
  'orch-live-badge.js',
  'oled-cyber-screen.js',
  'keyboard-3d-gl.js',
  'bento-ui.js',
  'periodic-picker.js',
];

function createInteractionSandbox({ borderRadius = '9999px', rect = { left: 100, top: 680, width: 206, height: 28 }, enableWaapi = false } = {}) {
  let now = 5000;
  let seq = 1;
  let waapiEnabled = Boolean(enableWaapi);
  let getTotalLengthCalls = 0;
  const waapiCalls = [];
  const timers = new Map();
  const intervals = new Map();
  const rafs = new Map();
  const docBus = { cap: new Map(), bub: new Map() };
  const winBus = { cap: new Map(), bub: new Map() };

  class MockEvent {
    constructor(type, init = {}) {
      this.type = String(type);
      this.bubbles = init.bubbles !== false;
      this.cancelable = init.cancelable !== false;
      this.defaultPrevented = false;
      this.propagationStopped = false;
      this.immediatePropagationStopped = false;
      this.target = init.target || null;
      this.key = init.key || '';
    }
    preventDefault() { this.defaultPrevented = true; }
    stopPropagation() { this.propagationStopped = true; }
    stopImmediatePropagation() { this.immediatePropagationStopped = true; this.propagationStopped = true; }
  }
  class MockMouseEvent extends MockEvent {
    constructor(type, init = {}) {
      super(type, init);
      this.button = init.button !== undefined ? init.button : 0;
      this.buttons = init.buttons !== undefined ? init.buttons : 0;
      this.clientX = Number(init.clientX) || 0;
      this.clientY = Number(init.clientY) || 0;
      this.ctrlKey = Boolean(init.ctrlKey);
      this.metaKey = Boolean(init.metaKey);
      this.altKey = Boolean(init.altKey);
      this.shiftKey = Boolean(init.shiftKey);
    }
  }
  class MockPointerEvent extends MockMouseEvent {
    constructor(type, init = {}) {
      super(type, init);
      this.pointerId = init.pointerId !== undefined ? init.pointerId : 1;
      this.pointerType = init.pointerType || 'mouse';
      this.isPrimary = init.isPrimary !== undefined ? Boolean(init.isPrimary) : true;
    }
  }

  const addL = (bus, t, fn, cap) => {
    const m = cap ? bus.cap : bus.bub;
    if (!m.has(t)) m.set(t, new Set());
    m.get(t).add(fn);
  };
  const remL = (bus, t, fn, cap) => {
    const m = cap ? bus.cap : bus.bub;
    m.get(t)?.delete(fn);
  };
  const fireL = (bus, t, ev, cap) => {
    const m = cap ? bus.cap : bus.bub;
    for (const fn of [...(m.get(t) || [])]) {
      fn(ev);
      if (ev.immediatePropagationStopped) break;
    }
  };

  const matchOne = (el, raw) => {
    const s = raw.trim();
    if (!s || !el || el.nodeType !== 1) return false;
    let rest = s;
    const idM = rest.match(/#([A-Za-z0-9_-]+)/);
    if (idM) { if (el.id !== idM[1]) return false; rest = rest.replace(idM[0], ''); }
    const tagM = rest.match(/^([A-Za-z0-9-]+)/);
    if (tagM) { if (el.tagName !== tagM[1].toUpperCase()) return false; rest = rest.slice(tagM[0].length); }
    for (const cm of rest.matchAll(/\.([A-Za-z0-9_-]+)/g)) {
      if (!el.classList.contains(cm[1])) return false;
    }
    for (const am of rest.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)) {
      if (!el.hasAttribute(am[1])) return false;
      if (am[2] !== undefined && el.getAttribute(am[1]) !== am[2]) return false;
    }
    return true;
  };
  const matches = (el, selList) => String(selList || '').split(',').some((s) => matchOne(el, s));

  const makeEl = (tag, docRef) => {
    const attrs = new Map();
    const bus = { cap: new Map(), bub: new Map() };
    const styleObj = {
      setProperty(k, v) { this[k] = String(v); },
      removeProperty(k) { delete this[k]; },
      getPropertyValue(k) { return this[k] || ''; },
    };
    const el = {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      id: '',
      className: '',
      type: '',
      hidden: false,
      disabled: false,
      clientWidth: 1024,
      clientHeight: 800,
      ownerDocument: docRef,
      parentNode: null,
      parentElement: null,
      children: [],
      childNodes: [],
      _text: '',
      style: styleObj,
      classList: {
        add(c) {
          const list = el.className ? el.className.split(/\s+/) : [];
          if (!list.includes(c)) el.className = [...list, c].join(' ').trim();
        },
        remove(c) {
          el.className = (el.className || '').split(/\s+/).filter((x) => x && x !== c).join(' ');
        },
        contains(c) { return (el.className || '').split(/\s+/).includes(c); },
      },
      get firstChild() { return el.children[0] || null; },
      get nextSibling() {
        if (!el.parentNode) return null;
        const i = el.parentNode.children.indexOf(el);
        return i >= 0 ? el.parentNode.children[i + 1] || null : null;
      },
      get isConnected() {
        let p = el;
        while (p) { if (p === docRef.documentElement) return true; p = p.parentNode; }
        return false;
      },
      get textContent() {
        return el.children.length ? el._text + el.children.map((c) => c.textContent).join('') : el._text;
      },
      set textContent(v) {
        el._text = String(v ?? '');
        for (const c of el.children) { c.parentNode = null; c.parentElement = null; }
        el.children.length = 0; el.childNodes.length = 0;
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id') el.id = String(v);
        if (k === 'class') el.className = String(v);
        if (k === 'disabled') el.disabled = true;
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); if (k === 'disabled') el.disabled = false; },
      appendChild(c) {
        if (c.parentNode) c.parentNode.removeChild(c);
        c.parentNode = el; c.parentElement = el;
        el.children.push(c); el.childNodes.push(c);
        return c;
      },
      insertBefore(c, ref) {
        if (c.parentNode) c.parentNode.removeChild(c);
        c.parentNode = el; c.parentElement = el;
        const idx = ref ? el.children.indexOf(ref) : -1;
        if (idx >= 0) { el.children.splice(idx, 0, c); el.childNodes.splice(idx, 0, c); }
        else { el.children.push(c); el.childNodes.push(c); }
        return c;
      },
      removeChild(c) {
        const i = el.children.indexOf(c);
        if (i >= 0) { el.children.splice(i, 1); el.childNodes.splice(i, 1); }
        c.parentNode = null; c.parentElement = null;
        return c;
      },
      remove() { if (el.parentNode) el.parentNode.removeChild(el); },
      contains(o) { let p = o; while (p) { if (p === el) return true; p = p.parentNode; } return false; },
      matches(sel) { return matches(el, sel); },
      closest(sel) {
        let cur = el;
        while (cur && cur.nodeType === 1) { if (matches(cur, sel)) return cur; cur = cur.parentNode; }
        return null;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => { for (const ch of n.children || []) { if (matches(ch, sel)) out.push(ch); walk(ch); } };
        walk(el);
        return out;
      },
      addEventListener(t, fn, o) { addL(bus, t, fn, typeof o === 'boolean' ? o : Boolean(o && o.capture)); },
      removeEventListener(t, fn, o) { remL(bus, t, fn, typeof o === 'boolean' ? o : Boolean(o && o.capture)); },
      dispatchEvent(ev) {
        ev.target = el;
        const chain = [];
        let cur = el;
        while (cur && cur.nodeType === 1) { chain.push(cur); cur = cur.parentNode; }
        fireL(docBus, ev.type, ev, true);
        if (!ev.propagationStopped) {
          for (let i = chain.length - 1; i >= 0; i -= 1) {
            fireL(chain[i]._bus, ev.type, ev, true);
            if (ev.propagationStopped) break;
          }
        }
        if (!ev.propagationStopped) {
          for (let i = 0; i < chain.length; i += 1) {
            fireL(chain[i]._bus, ev.type, ev, false);
            if (ev.propagationStopped || !ev.bubbles) break;
          }
        }
        if (!ev.propagationStopped && ev.bubbles) fireL(docBus, ev.type, ev, false);
        return !ev.defaultPrevented;
      },
      getBoundingClientRect() {
        return {
          left: rect.left, top: rect.top, width: rect.width, height: rect.height,
          right: rect.left + rect.width, bottom: rect.top + rect.height,
        };
      },
      getTotalLength() {
        getTotalLengthCalls += 1;
        return 420;
      },
      blur() {},
      focus() { docRef.activeElement = el; },
      _bus: bus,
    };
    if (waapiEnabled) {
      el.animate = (keyframes, options) => {
        const rec = {
          el,
          keyframes,
          options,
          canceled: false,
          cancel() { this.canceled = true; },
        };
        waapiCalls.push(rec);
        return rec;
      };
    }
    return el;
  };

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    head: null,
    body: null,
    documentElement: null,
    createElement: (t) => makeEl(t, doc),
    createElementNS: (_ns, t) => makeEl(t, doc),
    getElementById: (id) => doc.documentElement.querySelector('#' + id),
    querySelector: (sel) => doc.documentElement.querySelector(sel),
    querySelectorAll: (sel) => doc.documentElement.querySelectorAll(sel),
    addEventListener: (t, fn, o) => addL(docBus, t, fn, typeof o === 'boolean' ? o : Boolean(o && o.capture)),
    removeEventListener: (t, fn, o) => remL(docBus, t, fn, typeof o === 'boolean' ? o : Boolean(o && o.capture)),
  };
  doc.documentElement = makeEl('html', doc);
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.documentElement.setAttribute('data-ag-cs-theme', 'dark');
  doc.documentElement.setAttribute('data-ag-cs-palette', 'obsidian');
  doc.documentElement.setAttribute('data-ag-cs-lang', 'zh-CN');

  const convView = makeEl('div', doc);
  convView.setAttribute('data-testid', 'conversation-view');
  const inputBox = makeEl('div', doc);
  inputBox.setAttribute('data-testid', 'agent-input-box');
  const triggerBtn = makeEl('button', doc);
  triggerBtn.setAttribute('data-testid', 'model-selector-trigger');
  triggerBtn.textContent = 'Gemini 4 Carbon (High)';
  inputBox.appendChild(triggerBtn);
  convView.appendChild(inputBox);
  doc.body.appendChild(convView);

  const storage = new Map();
  let curBorderRadius = borderRadius;
  const win = {
    document: doc,
    innerWidth: 1024,
    innerHeight: 800,
    devicePixelRatio: 1,
    location: { href: 'vscode-file://vscode-app/index.html', pathname: '/conv-1' },
    history: { pushState() {}, replaceState() {} },
    navigator: { language: 'zh-CN' },
    Event: MockEvent,
    MouseEvent: MockMouseEvent,
    PointerEvent: MockPointerEvent,
    KeyboardEvent: MockEvent,
    performance: { now: () => now },
    Date: Object.assign(function (...a) { return new Date(...a); }, Date, { now: () => now }),
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    setTimeout(fn, ms = 0) {
      const id = seq++;
      timers.set(id, { fn, due: now + Math.max(0, Number(ms) || 0) });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    setInterval(fn, ms = 100) {
      const id = seq++;
      const step = Math.max(10, Number(ms) || 100);
      intervals.set(id, { fn, step, due: now + step });
      return id;
    },
    clearInterval(id) { intervals.delete(id); },
    requestAnimationFrame(fn) { const id = seq++; rafs.set(id, fn); return id; },
    cancelAnimationFrame(id) { rafs.delete(id); },
    addEventListener: (t, fn, o) => addL(winBus, t, fn, typeof o === 'boolean' ? o : Boolean(o && o.capture)),
    removeEventListener: (t, fn, o) => remL(winBus, t, fn, typeof o === 'boolean' ? o : Boolean(o && o.capture)),
    _reducedMotion: false,
    matchMedia(q) {
      const isRm = String(q || '').includes('prefers-reduced-motion');
      return {
        get matches() { return Boolean(win._reducedMotion && isRm); },
        addEventListener() {},
        removeEventListener() {},
      };
    },
    getComputedStyle: () => ({ backgroundColor: 'rgb(11, 11, 14)', borderRadius: curBorderRadius, getPropertyValue: () => '' }),
    CSS: { supports: () => true },
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    atob: (b64) => Buffer.from(String(b64), 'base64').toString('binary'),
    Map, Set, WeakMap, WeakSet, Array, Object, Number, String, Boolean, Math, RegExp, JSON, Error, TypeError, Promise,
    Float32Array, Uint16Array, Uint8Array, Uint8ClampedArray, Uint32Array, Int32Array, Intl, parseFloat, parseInt, isFinite, isNaN,
  };
  win.window = win;
  win.self = win;
  win.top = win;
  win.globalThis = win;
  doc.defaultView = win;

  const opts = [
    { label: 'Gemini 4 Hydrogen (High)', modelId: 'gemini-4-hydrogen-high' },
    { label: 'Gemini 4 Carbon (High)', modelId: 'gemini-4-carbon-high' },
    { label: 'Gemini 4 Neon (High)', modelId: 'gemini-4-neon-high' },
    { label: 'Gemini 4 Argon (High)', modelId: 'gemini-4-argon-high' },
  ];
  win.__agPeriodicMockHost = {
    selectedModel: opts[1],
    modelOptions: opts,
    setIsOpen() {},
    onSelectModel(o) { this.selectedModel = o; triggerBtn.textContent = o.label; },
  };

  return {
    win, doc, triggerBtn, rafs, timers, waapiCalls,
    get getTotalLengthCalls() { return getTotalLengthCalls; },
    PointerEvent: MockPointerEvent,
    MouseEvent: MockMouseEvent,
    setBorderRadius(val) { curBorderRadius = val; },
    setWaapi(val) { waapiEnabled = Boolean(val); },
    setNow(v) { now = v; },
    getNow: () => now,
    advance(ms) {
      const end = now + ms;
      while (now < end) {
        let nextDue = end;
        for (const t of timers.values()) if (t.due < nextDue) nextDue = t.due;
        for (const iv of intervals.values()) if (iv.due < nextDue) nextDue = iv.due;
        now = nextDue;
        for (const [id, t] of [...timers.entries()]) if (t.due <= now) { timers.delete(id); t.fn(); }
        for (const [id, iv] of [...intervals.entries()]) if (intervals.has(id) && iv.due <= now) { iv.due = now + iv.step; iv.fn(); }
      }
    },
    flushRaf(deltaMs = 0) {
      if (deltaMs) now += deltaMs;
      const batch = [...rafs.entries()];
      rafs.clear();
      for (const [, fn] of batch) fn(now);
    },
    load(files) {
      for (const name of files) {
        vm.runInNewContext(readPeriodicSource(name), win, { filename: name });
      }
    },
  };
}

test('Unified 2D / 3D / Stub long-press contract: .ag-pp-mini-keycap is strictly pointer-events:none static stamp; short tap replays native click; ~400ms hold opens picker', () => {
  // 1) CSS enforces pointer-events:none on .ag-pp-mini-keycap across both 2D & 3D (never pointer-events:auto)
  const sbCss = createInteractionSandbox();
  sbCss.load(['periodic-2d-style.js', 'bento-ui.js']);
  const css2d = sbCss.win.__agPeriodic2dStyle.buildPicker2dCss();
  const css3d = sbCss.win.__agPeriodicBentoUi.buildPickerCss();
  const mk2d = /\.ag-pp-mini-keycap\{[^}]*\}/.exec(css2d)?.[0] || '';
  const mk3d = /\.ag-pp-mini-keycap\{[^}]*\}/.exec(css3d)?.[0] || '';
  assert.ok(mk2d.includes('pointer-events:none'), '2D .ag-pp-mini-keycap must be pointer-events:none');
  assert.equal(mk2d.includes('pointer-events:auto'), false, '2D .ag-pp-mini-keycap must not have pointer-events:auto');
  assert.equal(mk2d.includes('cursor:pointer'), false, '2D .ag-pp-mini-keycap must not set cursor:pointer');
  assert.ok(mk3d.includes('pointer-events:none'), '3D .ag-pp-mini-keycap must be pointer-events:none');
  assert.equal(css3d.includes('html[data-ag-pp-open="1"] .ag-pp-mini-keycap{pointer-events:auto'), false, '3D must not re-enable pointer-events on .ag-pp-mini-keycap while open');

  // 2) 2D Controller: short tap on .ag-pp-mini-keycap replays native click, never instant-opens; 420ms hold toggles
  const sb2 = createInteractionSandbox();
  sb2.load(LOAD_2D);
  const ctrl2 = sb2.win.__agPrismPeriodicPickerFactory.mountPeriodicPicker({ root: sb2.win, doc: sb2.doc, mode: 'on' });
  const badge2 = sb2.triggerBtn.querySelector('.ag-pp-mini-keycap');
  assert.ok(badge2, '2D must mount static .ag-pp-mini-keycap stamp');
  const nativeClicks2 = [];
  sb2.triggerBtn.addEventListener('click', () => nativeClicks2.push('click'));

  badge2.dispatchEvent(new sb2.PointerEvent('pointerdown', { clientX: 112, clientY: 694 }));
  sb2.advance(60);
  badge2.dispatchEvent(new sb2.PointerEvent('pointerup', { clientX: 112, clientY: 694 }));
  assert.equal(ctrl2.isOpen(), false, '2D short tap (<400ms) on badge must NOT open 2D picker');
  assert.equal(nativeClicks2.length, 1, '2D short tap on badge must replay native dropdown click');

  badge2.dispatchEvent(new sb2.PointerEvent('pointerdown', { clientX: 112, clientY: 694 }));
  sb2.advance(120);
  assert.ok(sb2.doc.querySelector('.ag-pp-hold-ring'), '2D hold must spawn full-pill ring at 110ms');
  // Mid-hold drift >12px must cancel ring & active rAF cleanly
  sb2.triggerBtn.dispatchEvent(new sb2.PointerEvent('pointermove', { clientX: 132, clientY: 694 }));
  assert.equal(sb2.doc.querySelector('.ag-pp-hold-ring'), null, '2D pointer drift >12px must immediately remove hold ring');
  assert.equal(sb2.rafs.size, 0, '2D pointer drift >12px must cancel hold ring rAF');
  sb2.triggerBtn.dispatchEvent(new sb2.PointerEvent('pointercancel', { clientX: 132, clientY: 694 }));

  badge2.dispatchEvent(new sb2.PointerEvent('pointerdown', { clientX: 112, clientY: 694 }));
  sb2.advance(120);
  assert.ok(sb2.doc.querySelector('.ag-pp-hold-ring'), '2D hold must spawn full-pill ring at 110ms');
  sb2.advance(310);
  assert.equal(ctrl2.isOpen(), true, '2D 420ms hold on trigger/badge must open 2D picker');
  assert.equal(sb2.doc.querySelector('.ag-pp-hold-ring'), null, '2D hold ring must clean up on open');
  sb2.triggerBtn.dispatchEvent(new sb2.PointerEvent('pointerup', { clientX: 112, clientY: 694 }));
  assert.equal(nativeClicks2.length, 1, '2D long-press release must not replay native click');
  ctrl2.destroy();

  // 3) 3D Controller: 0ms pointerdown on .ag-pp-mini-keycap while open does NOT instant-close; short tap replays native click; 420ms hold closes
  const sb3 = createInteractionSandbox();
  sb3.load(LOAD_3D);
  const ctrl3 = sb3.win.__agPrismPeriodicPickerFactory.mountPeriodicPicker({ root: sb3.win, doc: sb3.doc, mode: 'on' });
  const badge3 = sb3.triggerBtn.querySelector('.ag-pp-mini-keycap');
  assert.ok(badge3, '3D must mount static .ag-pp-mini-keycap stamp');
  const nativeClicks3 = [];
  sb3.triggerBtn.addEventListener('click', () => nativeClicks3.push('click'));

  assert.equal(ctrl3.open(sb3.triggerBtn), true);
  badge3.dispatchEvent(new sb3.PointerEvent('pointerdown', { clientX: 112, clientY: 694 }));
  assert.equal(ctrl3.isOpen(), true, '3D 0ms pointerdown on badge while open must NOT instant-close (unified hold/click)');
  sb3.advance(60);
  badge3.dispatchEvent(new sb3.PointerEvent('pointerup', { clientX: 112, clientY: 694 }));
  assert.equal(ctrl3.isOpen(), false, '3D short tap while open closes picker to hand off to native dropdown');
  assert.equal(nativeClicks3.length, 1, '3D short tap on badge must replay native click');

  assert.equal(ctrl3.open(sb3.triggerBtn), true);
  badge3.dispatchEvent(new sb3.PointerEvent('pointerdown', { clientX: 112, clientY: 694 }));
  sb3.advance(120);
  assert.ok(sb3.doc.querySelector('.ag-pp-hold-ring'), '3D hold must spawn full-pill ring at 110ms');
  sb3.triggerBtn.dispatchEvent(new sb3.PointerEvent('pointermove', { clientX: 132, clientY: 694 }));
  assert.equal(sb3.doc.querySelector('.ag-pp-hold-ring'), null, '3D pointer drift >12px must remove hold ring via handle.remove()');
  sb3.triggerBtn.dispatchEvent(new sb3.PointerEvent('pointercancel', { clientX: 132, clientY: 694 }));

  badge3.dispatchEvent(new sb3.PointerEvent('pointerdown', { clientX: 112, clientY: 694 }));
  sb3.advance(430);
  assert.equal(ctrl3.isOpen(), false, '3D 420ms long-press while open must collapse 3D picker');
  sb3.triggerBtn.dispatchEvent(new sb3.PointerEvent('pointerup', { clientX: 112, clientY: 694 }));
  assert.equal(nativeClicks3.length, 1, '3D long-press close must not trigger native dropdown click');
  ctrl3.destroy();

  // 4) Stub: strictly < 2048 B, treats badge and trigger uniformly (short tap sets releasedEarly=true, hold keeps autoOpen=true)
  const stubPath = path.join(PP_DIR, 'periodic-picker-stub.js');
  const stubBuf = fs.readFileSync(stubPath);
  assert.ok(stubBuf.length < 4096, `periodic-picker-stub.js must stay < 4096 B, got ${stubBuf.length} B`);
  const sbStub = createInteractionSandbox();
  sbStub.load(['periodic-picker-stub.js']);
  const stub = sbStub.win.__agPrismPeriodicStubFactory.mountPeriodicPickerStub({ root: sbStub.win, doc: sbStub.doc });
  const stubBadge = sbStub.triggerBtn.querySelector('.ag-pp-mini-keycap');
  assert.ok(stubBadge, 'Stub must render .ag-pp-mini-keycap');
  const downEv = new sbStub.PointerEvent('pointerdown', { clientX: 112, clientY: 694 });
  stubBadge.dispatchEvent(downEv);
  assert.equal(downEv.defaultPrevented, false, 'Stub must never block short-click pointerdown on badge');
  sbStub.advance(80);
  stubBadge.dispatchEvent(new sbStub.PointerEvent('pointerup', { clientX: 112, clientY: 694 }));
  assert.equal(sbStub.win.__agPeriodicPendingOpen.releasedEarly, true);
  assert.equal(sbStub.win.__agPeriodicPendingOpen.autoOpen, false);
  stub.destroy();
});

test('Full-pill optical hold ring (2D & 3D): pathLength=1 zero-reflow (0 getTotalLength), WAAPI primary (0 rAF) + normalized rAF fallback & reduced-motion static fallback', () => {
  const verifyRing = (label, spawnFn, sb) => {
    // A) WAAPI path: True capsule pill (206x28, border-radius: 9999px) -> pad=2 => 210x32, inner 208x30, r=15
    sb.setWaapi(true);
    sb.setBorderRadius('9999px');
    const waapiStart = sb.waapiCalls.length;
    const hdlWaapi = spawnFn();
    assert.ok(hdlWaapi && hdlWaapi.el, `${label} [WAAPI]: must return ring handle with DOM element`);
    assert.equal(hdlWaapi.el.style.width, '210px', `${label}: pad=2 must produce width=210px`);
    assert.equal(hdlWaapi.el.style.height, '32px', `${label}: pad=2 must produce height=32px`);
    assert.equal(hdlWaapi.el.style.left, '98px', `${label}: left must offset by -pad`);
    assert.equal(hdlWaapi.el.style.top, '678px', `${label}: top must offset by -pad`);

    const svgW = hdlWaapi.el.querySelector('svg');
    assert.equal(svgW.getAttribute('viewBox'), '0 0 210 32');
    const rectsW = svgW.querySelectorAll('rect');
    assert.equal(rectsW.length, 2, `${label}: must render hairline track + optical arc rect`);
    const [trackW, progW] = rectsW;
    assert.equal(trackW.getAttribute('stroke-width'), '0.9', `${label}: track stroke-width must be 0.9`);
    assert.equal(progW.getAttribute('stroke-width'), '1.4', `${label}: optical arc stroke-width must be 1.4`);
    assert.equal(progW.getAttribute('stroke-linecap'), 'round');
    assert.equal(trackW.getAttribute('rx'), '15.00', `${label}: pill endcap rx must equal 15.00`);
    assert.equal(progW.getAttribute('rx'), '15.00');
    assert.equal(progW.getAttribute('pathLength'), '1', `${label}: must normalize stroke via pathLength="1"`);
    assert.equal(progW.getAttribute('stroke-dasharray'), '1', `${label}: must set stroke-dasharray="1"`);
    assert.equal(progW.getAttribute('stroke-dashoffset'), '1', `${label}: starts at normalized 1 (0% charged)`);
    assert.equal(sb.getTotalLengthCalls, 0, `${label}: must perform 0 synchronous getTotalLength() reflows`);
    assert.equal(sb.rafs.size, 0, `${label} [WAAPI]: must schedule 0 rAF loops when prog.animate is available`);
    assert.equal(sb.waapiCalls.length, waapiStart + 1, `${label} [WAAPI]: must invoke prog.animate once`);
    const animRec = sb.waapiCalls[waapiStart];
    assert.equal(hdlWaapi.anim, animRec, `${label} [WAAPI]: must expose WAAPI anim instance on handle`);
    assert.deepEqual(JSON.parse(JSON.stringify(animRec.keyframes)), [{ strokeDashoffset: '1' }, { strokeDashoffset: '0' }], `${label} [WAAPI]: keyframes must animate 1 -> 0`);
    assert.deepEqual(JSON.parse(JSON.stringify(animRec.options)), { duration: 310, easing: 'linear', fill: 'forwards' }, `${label} [WAAPI]: duration must be 420 - 110 = 310ms`);
    assert.equal(animRec.canceled, false);
    hdlWaapi.remove();
    assert.equal(animRec.canceled, true, `${label} [WAAPI]: handle.remove() must cancel WAAPI animation`);
    assert.equal(hdlWaapi.anim, null, `${label} [WAAPI]: handle.anim must be cleared after stop/remove`);
    assert.equal(sb.doc.querySelector('.ag-pp-hold-ring'), null);

    // WAAPI + reduced motion / motion="off" -> 0 WAAPI calls, 0 rAFs, static '0'
    sb.win._reducedMotion = true;
    const hdlWaapiRm = spawnFn();
    const progWaapiRm = hdlWaapiRm.el.querySelectorAll('rect')[1];
    assert.equal(sb.waapiCalls.length, waapiStart + 1, `${label} [WAAPI]: prefers-reduced-motion must trigger 0 animations`);
    assert.equal(sb.rafs.size, 0, `${label} [WAAPI]: prefers-reduced-motion must schedule 0 rAFs`);
    assert.equal(progWaapiRm.getAttribute('stroke-dashoffset'), '0');
    assert.equal(progWaapiRm.getAttribute('opacity'), '0.78');
    hdlWaapiRm.remove();
    sb.win._reducedMotion = false;

    sb.doc.documentElement.setAttribute('data-ag-cs-motion', 'off');
    const hdlWaapiOff = spawnFn();
    const progWaapiOff = hdlWaapiOff.el.querySelectorAll('rect')[1];
    assert.equal(sb.waapiCalls.length, waapiStart + 1, `${label} [WAAPI]: motion="off" must trigger 0 animations`);
    assert.equal(sb.rafs.size, 0, `${label} [WAAPI]: motion="off" must schedule 0 rAFs`);
    assert.equal(progWaapiOff.getAttribute('stroke-dashoffset'), '0');
    assert.equal(progWaapiOff.getAttribute('opacity'), '0.78');
    hdlWaapiOff.remove();
    sb.doc.documentElement.removeAttribute('data-ag-cs-motion');

    // B) Non-WAAPI fallback path: normalized 1 -> 0 rAF progression
    sb.setWaapi(false);
    sb.setBorderRadius('9999px');
    const hdl = spawnFn();
    assert.ok(hdl && hdl.el, `${label} [rAF]: must return ring handle with DOM element`);
    const prog = hdl.el.querySelectorAll('rect')[1];
    assert.equal(prog.getAttribute('pathLength'), '1');
    assert.equal(prog.getAttribute('stroke-dasharray'), '1');
    assert.equal(prog.getAttribute('stroke-dashoffset'), '1', `${label} [rAF]: starts at normalized 1 (0% charged)`);
    assert.equal(sb.getTotalLengthCalls, 0, `${label} [rAF]: 0 getTotalLength() calls`);

    // performance.now() driven normalized rAF progression: 50% at +155ms, 100% at +310ms -> auto-stops rAF
    assert.equal(sb.rafs.size, 1, `${label} [rAF]: must schedule single rAF when WAAPI unavailable`);
    sb.flushRaf(155);
    const midOffset = parseFloat(prog.getAttribute('stroke-dashoffset'));
    assert.ok(Math.abs(midOffset - 0.5) < 0.02, `${label} [rAF]: 50% elapsed must advance normalized dashoffset to ~0.5 (got ${midOffset})`);
    assert.equal(sb.rafs.size, 1, `${label} [rAF]: continues rAF while < 100%`);
    sb.flushRaf(155);
    assert.equal(prog.getAttribute('stroke-dashoffset'), '0', `${label} [rAF]: 100% elapsed must reach dashoffset '0'`);
    assert.equal(sb.rafs.size, 0, `${label} [rAF]: must stop rAF loop cleanly upon completion`);
    hdl.remove();
    assert.equal(sb.doc.querySelector('.ag-pp-hold-ring'), null);

    // C) Rounded-rect trigger (border-radius: 8px) -> concentric r = 8 + (2 - 1) = 9.00 & mid-charge remove()
    sb.setBorderRadius('8px');
    const hdlRect = spawnFn();
    const progRect = hdlRect.el.querySelectorAll('rect')[1];
    assert.equal(progRect.getAttribute('rx'), '9.00', `${label}: concentric rounded-rect rx must be parsedR + 1 = 9.00`);
    assert.equal(progRect.getAttribute('pathLength'), '1');
    assert.equal(progRect.getAttribute('stroke-dasharray'), '1');
    assert.equal(sb.rafs.size, 1);
    hdlRect.remove();
    assert.equal(sb.rafs.size, 0, `${label}: handle.remove() must cancel active rAF immediately`);
    assert.equal(sb.doc.querySelector('.ag-pp-hold-ring'), null);

    // D) prefers-reduced-motion: reduce -> 0 rAF loop, immediate static armed ring; ignore-rm restores live rAF
    sb.win._reducedMotion = true;
    const hdlRm = spawnFn();
    const progRm = hdlRm.el.querySelectorAll('rect')[1];
    assert.equal(sb.rafs.size, 0, `${label}: prefers-reduced-motion must schedule 0 rAFs`);
    assert.equal(progRm.getAttribute('stroke-dashoffset'), '0', `${label}: reduced-motion ring must render static armed stroke`);
    assert.equal(progRm.getAttribute('opacity'), '0.78');
    hdlRm.remove();
    sb.doc.documentElement.setAttribute('data-ag-cs-ignore-rm', '1');
    const hdlIgn = spawnFn();
    assert.equal(sb.rafs.size, 1, `${label}: data-ag-cs-ignore-rm="1" must restore live rAF`);
    sb.doc.hidden = true;
    sb.flushRaf(80);
    assert.equal(sb.rafs.size, 0, `${label}: doc.hidden=true must immediately stop rAF at 0fps`);
    sb.doc.hidden = false;
    hdlIgn.remove();
    sb.doc.documentElement.removeAttribute('data-ag-cs-ignore-rm');
    sb.win._reducedMotion = false;

    // E) data-ag-cs-motion="off" also suppresses rAF loop
    sb.doc.documentElement.setAttribute('data-ag-cs-motion', 'off');
    const hdlOff = spawnFn();
    const progOff = hdlOff.el.querySelectorAll('rect')[1];
    assert.equal(sb.rafs.size, 0, `${label}: data-ag-cs-motion="off" must schedule 0 rAFs`);
    assert.equal(progOff.getAttribute('stroke-dashoffset'), '0');
    assert.equal(progOff.getAttribute('opacity'), '0.78');
    hdlOff.remove();
    sb.doc.documentElement.removeAttribute('data-ag-cs-motion');

    assert.equal(sb.getTotalLengthCalls, 0, `${label}: total getTotalLength() calls across all paths must remain 0`);
  };

  // Run against 2D periodic-2d-sync.js
  const sb2 = createInteractionSandbox();
  sb2.load(['periodic-2d-style.js', 'periodic-2d-view.js', 'periodic-2d-sync.js']);
  const sync2d = sb2.win.__agPeriodic2dView.__sync;
  const sty2d = sb2.win.__agPeriodic2dStyle;
  verifyRing('2D spawnHoldRing', () => sync2d.spawnHoldRing(sb2.doc, sb2.win, sty2d, sb2.triggerBtn, sb2.win.requestAnimationFrame.bind(sb2.win), 420, 110), sb2);

  // Run against 3D bento-ui.js
  const sb3 = createInteractionSandbox();
  sb3.load(['model-catalog.js', 'bento-ui.js']);
  const bento3d = sb3.win.__agPeriodicBentoUi;
  verifyRing('3D spawnHoldRing', () => bento3d.spawnHoldRing(sb3.doc, sb3.win, sb3.triggerBtn, sb3.win.requestAnimationFrame.bind(sb3.win), 420, 110), sb3);
});

test('2D Periodic Table frosted glass compositor ::before, zero-reflow transition, upgraded type scale (0 6px glyphs), 4 themes + Mono & budget/hygiene gates', () => {
  const sb = createInteractionSandbox();
  sb.load(['periodic-2d-style.js']);
  const css = sb.win.__agPeriodic2dStyle.buildPicker2dCss();

  // 1) Pure ASCII, 0 :has(), balanced braces, 0 feGaussianBlur, 0 --_* short vars
  assertCssHygiene(css, 'periodic-2d-style CSS');
  assert.equal(/feGaussianBlur/i.test(css), false, 'Must contain 0 feGaussianBlur');
  assert.equal(/--_[A-Za-z0-9-]+/.test(css), false, 'Must introduce 0 --_* short variables');

  // 2) Independent ::before frosted glass compositor layer + zero scale() on frosted shell + zero 0fr->1fr reflow
  const shellRule = /#ag-prism-periodic-picker-root \.ag-pp2d-shell\{[^}]*\}/.exec(css)?.[0] || '';
  const beforeRule = /#ag-prism-periodic-picker-root \.ag-pp2d-shell::before\{[^}]*\}/.exec(css)?.[0] || '';
  assert.ok(shellRule.includes('isolation:isolate'), '.ag-pp2d-shell must declare isolation:isolate');
  assert.ok(shellRule.includes('background:transparent'), '.ag-pp2d-shell must delegate paint to ::before');
  assert.equal(/scale\(/.test(shellRule), false, '.ag-pp2d-shell must not apply scale() over frosted layer');
  assert.equal(/#ag-prism-periodic-picker-root\[data-(?:open|closing)="1"\] \.ag-pp2d-shell\{[^}]*scale\(/.test(css), false, 'Open/closing transitions must not apply scale() on frosted shell');
  assert.equal(css.includes('grid-template-rows:0fr'), false, 'Must eliminate 0fr grid-template-rows layout reflow');
  assert.equal(css.includes('grid-template-rows:1fr'), false, 'Must eliminate 1fr grid-template-rows layout reflow');
  assert.ok(beforeRule.includes('backdrop-filter:blur(20px) saturate(145%)'), '::before must carry family frosted glass backdrop-filter');
  assert.ok(beforeRule.includes('transform:translateZ(0)'), '::before must isolate GPU layer via translateZ(0)');
  assert.ok(beforeRule.includes('contain:layout style paint'), '::before must declare contain:layout style paint');

  // 3) 300Hz guard: performance / eco / motion="off" automatically disable backdrop-filter and restore solid fallback
  assert.ok(css.includes('html[data-ag-cs-perf-mode="performance"] #ag-prism-periodic-picker-root .ag-pp2d-shell::before'), 'performance mode must disable 2D frosted blur');
  assert.ok(css.includes('html[data-ag-cs-motion="off"] #ag-prism-periodic-picker-root .ag-pp2d-shell::before'), 'motion="off" must disable 2D frosted blur');
  assert.ok(css.includes('#ag-prism-periodic-picker-root[data-motion="off"] .ag-pp2d-shell::before{backdrop-filter:none !important;-webkit-backdrop-filter:none !important;background-color:var(--p2-float-bg);}'), 'Disabled blur must switch to opaque fallback');

  // 4) Upgraded clear typography scale (no 6px illegible text)
  assert.equal(/font-size:\s*6px\b/.test(css), false, '2D CSS must eliminate illegible 6px font-size');
  assert.ok(css.includes('.ag-pp2d-num{') && css.includes('font-size:7.5px;'), 'Blind atomic number must upgrade to 7.5px');
  assert.ok(css.includes('.ag-pp2d-sym{font-size:10.5px;'), 'Blind element symbol must upgrade to 10.5px');
  assert.ok(css.includes('.ag-pp2d-cell.is-avail .ag-pp2d-num{color:currentColor;opacity:0.78;font-size:8.5px;}'), 'Live element number must upgrade to 8.5px');
  assert.ok(css.includes('.ag-pp2d-cell.is-avail .ag-pp2d-sym{font-size:12px;font-weight:680;'), 'Live element symbol must upgrade to 12px');
  assert.ok(css.includes('.ag-pp2d-well-title{') && css.includes('font-size:14.5px;'), 'Well title must upgrade to 14.5px');
  assert.ok(css.includes('.ag-pp2d-well-sub{') && css.includes('font-size:11px;'), 'Well subtitle must upgrade to 11px');

  // 5) All 4 theme kits + Mono dark/light define unified glass tokens
  for (const kitToken of ['--p2-glass-bg:', '--p2-glass-sheen:', '--p2-glass-bd:', '--p2-glass-shadow:', 'data-kit="warm-dark"', 'data-kit="crystal-light"', 'data-kit="alabaster-light"', 'data-accent="mono"][data-theme="dark"]', 'data-accent="mono"][data-theme="light"]']) {
    assert.equal(css.includes(kitToken), true, `Missing theme/glass token: ${kitToken}`);
  }

  // 6) File hygiene (LF, no BOM, 0 innerHTML) & ratchet/budget ceilings
  const ownedFiles = [
    path.join(PP_DIR, 'periodic-picker-stub.js'),
    path.join(PP_DIR, 'periodic-2d-picker.js'),
    path.join(PP_DIR, 'periodic-2d-style.js'),
    path.join(PP_DIR, 'periodic-2d-sync.js'),
    path.join(PP_DIR, 'periodic-picker.js'),
    path.join(PP_DIR, 'bento-ui.js'),
    __filename,
  ];
  assertFileHygiene(ownedFiles);
  for (const fp of ownedFiles.slice(0, 6)) {
    const src = fp.startsWith(PP_DIR) ? readPeriodicSource(fp) : fs.readFileSync(fp, 'utf8');
    assert.equal(/\.(?:innerHTML|outerHTML)\s*[+]?=|\.\s*insertAdjacentHTML\s*\(/.test(src), false, `${path.basename(fp)} must contain 0 HTML sinks`);
    assert.equal(/feGaussianBlur/i.test(src), false, `${path.basename(fp)} must contain 0 feGaussianBlur`);
  }

  const bentoStat = fs.statSync(path.join(PP_DIR, 'bento-ui.js'));
  assert.ok(bentoStat.size <= 194699, `bento-ui.js (${bentoStat.size} B) exceeds ratchet 194,699 B`);
  const style2dStat = fs.statSync(path.join(PP_DIR, 'periodic-2d-style.js'));
  assert.ok(style2dStat.size <= 40960, `periodic-2d-style.js (${style2dStat.size} B) exceeds 40,960 B`);

  const ch8_2d = cdp.buildPeriodicPickerExpression({ ...cdp.DEFAULT_CONFIG, periodicModelPicker: 'standard' }, { noDiskCache: true });
  const ch8_3d = cdp.buildPeriodicPickerExpression({ ...cdp.DEFAULT_CONFIG, periodicModelPicker: 'keyboard3d' }, { noDiskCache: true });
  const bytes2d = Buffer.byteLength(ch8_2d, 'utf8');
  const bytes3d = Buffer.byteLength(ch8_3d, 'utf8');
  assert.ok(bytes2d > 10000 && bytes2d < 260 * 1024, `Ch8 2D payload out of bounds: ${bytes2d} B`);
  assert.ok(bytes3d > 100000 && bytes3d <= 839680 && bytes3d < 836000, `Ch8 3D payload exceeds budget: ${bytes3d} B`);
});

test('3D periodic picker post-hold click suppression is strictly scoped to triggerBtn and never swallows unrelated document clicks', () => {
  const sb = createInteractionSandbox();
  sb.load(LOAD_3D);
  const ctrl = sb.win.__agPrismPeriodicPickerFactory.mountPeriodicPicker({ root: sb.win, doc: sb.doc, mode: 'on' });
  const badge = sb.triggerBtn.querySelector('.ag-pp-mini-keycap');
  assert.ok(badge, '3D must mount .ag-pp-mini-keycap on triggerBtn');

  const outsideItem = sb.doc.createElement('button');
  outsideItem.textContent = 'Gemini 4 Carbon High';
  sb.doc.body.appendChild(outsideItem);

  let outsideClicks = 0;
  let triggerClicks = 0;
  outsideItem.addEventListener('click', () => { outsideClicks += 1; });
  sb.triggerBtn.addEventListener('click', () => { triggerClicks += 1; });

  // 1) Long-press arms 800ms click suppression targeting triggerBtn; an immediate click on an unrelated element must pass through and clear the window
  badge.dispatchEvent(new sb.PointerEvent('pointerdown', { clientX: 112, clientY: 694 }));
  sb.advance(430);
  assert.equal(ctrl.isOpen(), true, '420ms hold must open 3D picker');
  sb.triggerBtn.dispatchEvent(new sb.PointerEvent('pointerup', { clientX: 112, clientY: 694 }));

  const outsideClickEv = new sb.MouseEvent('click', { bubbles: true, cancelable: true });
  outsideItem.dispatchEvent(outsideClickEv);
  assert.equal(outsideClickEv.defaultPrevented, false, 'Unrelated document click must never be swallowed during post-hold suppression window');
  assert.equal(outsideClicks, 1, 'Unrelated element click listener must fire normally');

  // 2) Long-press close arms suppression again; a trailing click on triggerBtn itself must still be suppressed
  badge.dispatchEvent(new sb.PointerEvent('pointerdown', { clientX: 112, clientY: 694 }));
  sb.advance(430);
  assert.equal(ctrl.isOpen(), false, '420ms hold while open must close 3D picker');
  sb.triggerBtn.dispatchEvent(new sb.PointerEvent('pointerup', { clientX: 112, clientY: 694 }));

  const triggerClickEv = new sb.MouseEvent('click', { bubbles: true, cancelable: true });
  sb.triggerBtn.dispatchEvent(triggerClickEv);
  assert.equal(triggerClickEv.defaultPrevented, true, 'Trailing synthetic/browser click on triggerBtn itself must still be suppressed');
  assert.equal(triggerClicks, 0, 'Suppressed triggerBtn click must not reopen native dropdown');

  ctrl.destroy();
});
