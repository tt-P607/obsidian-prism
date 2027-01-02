// 回归测试：桌宠避让「一键到底部(.agy-scroll-bottom)」与中段历史滚动防跳动守卫
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readUiRuntimeSource } from './helpers/read-ui-runtime.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rig = require(path.join(ROOT, 'dual-mascot-rig.js'));
const enhancerMod = require(path.join(ROOT, 'host-workbench-enhancer.js'));

function makeTestDomEnv() {
  const docListeners = new Map();
  const winListeners = new Map();
  let scrollBottomBtn = null;

  function makeEl(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    let cls = '';
    const style = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      nodeType: 1,
      get ownerDocument() { return mockDoc; },
      parentElement: null,
      parentNode: null,
      children,
      clientWidth: 680,
      clientHeight: 84,
      offsetWidth: 0,
      offsetHeight: 0,
      scrollWidth: 0,
      scrollHeight: 0,
      scrollTop: 0,
      width: 0,
      height: 0,
      hidden: false,
      _rect: { left: 0, top: 200, right: 680, bottom: 284, width: 680, height: 84 },
      get className() { return cls; },
      set className(v) { cls = String(v || ''); },
      get firstChild() { return children[0] || null; },
      get firstElementChild() { return children[0] || null; },
      get isConnected() { return true; },
      classList: {
        contains: (c) => cls.split(/\s+/).filter(Boolean).includes(c),
        add: (...cs) => { const s = new Set(cls.split(/\s+/).filter(Boolean)); cs.forEach((c) => s.add(c)); cls = [...s].join(' '); },
        remove: (...cs) => { const s = new Set(cls.split(/\s+/).filter(Boolean)); cs.forEach((c) => s.delete(c)); cls = [...s].join(' '); },
      },
      style: {
        get display() { return style.get('display') || ''; },
        set display(v) { if (v) style.set('display', String(v)); else style.delete('display'); },
        get visibility() { return style.get('visibility') || ''; },
        set visibility(v) { if (v) style.set('visibility', String(v)); else style.delete('visibility'); },
        get pointerEvents() { return style.get('pointerEvents') || ''; },
        set pointerEvents(v) { if (v) style.set('pointerEvents', String(v)); else style.delete('pointerEvents'); },
        get opacity() { return style.get('opacity') || ''; },
        set opacity(v) { if (v) style.set('opacity', String(v)); else style.delete('opacity'); },
        get minHeight() { return style.get('minHeight') || ''; },
        set minHeight(v) { if (v) style.set('minHeight', String(v)); else style.delete('minHeight'); },
        setProperty(k, v) { style.set(String(k), String(v)); },
        getPropertyValue: (k) => style.get(String(k)) || '',
        removeProperty(k) { style.delete(String(k)); },
      },
      setAttribute(k, v) { attrs.set(String(k), String(v)); },
      getAttribute: (k) => (attrs.has(String(k)) ? attrs.get(String(k)) : null),
      hasAttribute: (k) => attrs.has(String(k)),
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(c) { c.parentElement = c.parentNode = this; children.push(c); return c; },
      removeChild(c) { const i = children.indexOf(c); if (i >= 0) children.splice(i, 1); c.parentElement = c.parentNode = null; return c; },
      remove() { this.parentElement?.removeChild?.(this); },
      closest(sel) {
        for (let c = this; c; c = c.parentElement) {
          if (c.matches?.(sel)) return c;
        }
        return null;
      },
      matches(sel) {
        return String(sel).split(',').some((s) => {
          const t = s.trim();
          if (t.startsWith('.')) return el.classList.contains(t.slice(1));
          const m = t.match(/^\[data-testid="([^"]+)"\]$/);
          return m ? el.getAttribute('data-testid') === m[1] : false;
        });
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if (ch.matches?.(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      getBoundingClientRect: () => el._rect,
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      dispatch(type, evt = {}) {
        for (const fn of [...(listeners.get(type) || [])]) fn({ type, button: 0, preventDefault() {}, stopPropagation() {}, ...evt });
      },
      getContext(kind) {
        if (kind !== '2d') return null;
        return { save() {}, restore() {}, setTransform() {}, clearRect() {}, beginPath() {}, rect() {}, clip() {}, translate() {}, scale() {}, rotate() {}, fillRect() {}, drawImage() {} };
      },
    };
    return el;
  }

  const conv = makeEl('div');
  conv.setAttribute('data-testid', 'conversation-view');
  scrollBottomBtn = makeEl('button');
  scrollBottomBtn.className = 'agy-scroll-bottom';
  scrollBottomBtn._rect = { left: 310, top: 184, right: 346, bottom: 220, width: 36, height: 36 };
  conv.appendChild(scrollBottomBtn);

  const mockWin = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
    getComputedStyle: (el) => ({
      display: el?.style?.display || 'flex',
      visibility: el?.style?.visibility || 'visible',
      pointerEvents: el?.style?.pointerEvents || 'auto',
      opacity: el?.style?.opacity || '1',
    }),
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, new Set()); winListeners.get(type).add(fn); },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatch(type, evt = {}) { for (const fn of [...(winListeners.get(type) || [])]) fn({ type, ...evt }); },
  };
  const mockDoc = {
    hidden: false,
    documentElement: null,
    body: null,
    defaultView: mockWin,
    createElement: (t) => makeEl(t),
    querySelectorAll: (sel) => mockDoc.body.querySelectorAll(sel),
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, new Set()); docListeners.get(type).add(fn); },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatch(type, evt = {}) { for (const fn of [...(docListeners.get(type) || [])]) fn({ type, ...evt }); },
  };
  mockDoc.documentElement = makeEl('html');
  mockDoc.body = makeEl('body');
  mockDoc.documentElement.appendChild(mockDoc.body);
  mockDoc.body.appendChild(conv);

  return { makeEl, conv, scrollBottomBtn, mockWin, mockDoc, docListeners, winListeners };
}

test('style.css preserves z-index:24 contract and adds pure-ASCII pointer-events yield rule for data-ag-mascot-sb-yield', () => {
  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  assert.equal(/[^\x00-\x7F]/.test(css), false, 'style.css must stay strictly pure-ASCII');
  const sbRule = css.split('\n').find((l) => l.includes('& .agy-scroll-bottom{')) || '';
  assert.ok(sbRule.includes('z-index:24!important;'), '.agy-scroll-bottom must keep z-index:24!important contract');
  assert.ok(
    css.includes('.ag-cs-crab[data-ag-mascot-sb-yield="1"]{z-index:8!important;pointer-events:none!important;opacity:.34!important;'),
    'style.css must define ghost yield rule lowering stage z-index and disabling pointer-events on children'
  );
});

test('dual-mascot-rig yields pointer-events & ghosts over visible .agy-scroll-bottom button and cleans up on dispose', () => {
  const env = makeTestDomEnv();
  const host = env.makeEl('div');
  host._rect = { left: 0, top: 200, right: 680, bottom: 284, width: 680, height: 84 };
  env.conv.appendChild(host);

  const stage = rig.mountDualMascotStage(host, { camp: 'gemini', reducedMotion: true });
  try {
    assert.equal(host.hasAttribute('data-ag-mascot-sb-yield'), false, 'Initially mascot stage must not be in scroll-bottom yield');

    env.mockDoc.dispatch('pointermove', { clientX: 328, clientY: 202 });
    assert.equal(host.getAttribute('data-ag-mascot-sb-yield'), '1', 'Hovering over visible .agy-scroll-bottom must enable yield attribute');

    const actor = host.children.find((c) => c.classList?.contains?.('ag-v2-mascot-actor'));
    assert.ok(actor, 'Expected mounted main mascot actor element');
    let prevented = false;
    actor.dispatch('pointerdown', {
      clientX: 328,
      clientY: 202,
      button: 0,
      preventDefault() { prevented = true; },
      stopPropagation() {},
    });
    assert.equal(prevented, false, 'Mascot actor pointerdown must yield cleanly without preventDefault when over .agy-scroll-bottom');

    env.mockDoc.dispatch('pointermove', { clientX: 480, clientY: 240 });
    assert.equal(host.hasAttribute('data-ag-mascot-sb-yield'), false, 'Moving pointer away must restore mascot interactivity');

    env.scrollBottomBtn.style.opacity = '0';
    env.mockDoc.dispatch('pointermove', { clientX: 328, clientY: 202 });
    assert.equal(host.hasAttribute('data-ag-mascot-sb-yield'), false, 'Hidden .agy-scroll-bottom (opacity:0) must not trigger mascot yield');
  } finally {
    stage.dispose();
  }

  assert.equal(host.hasAttribute('data-ag-mascot-sb-yield'), false, 'dispose() must remove data-ag-mascot-sb-yield');
  const sbDocListeners = ['pointermove', 'pointerdown', 'pointerleave'].reduce((n, k) => n + (env.docListeners.get(k)?.size || 0), 0);
  assert.equal(sbDocListeners, 0, 'dispose() must detach all document scroll-bottom listeners');
  assert.equal(env.winListeners.get('blur')?.size || 0, 0, 'dispose() must detach window blur listener');
});

test('host-workbench-enhancer healViewportScrollFloor skips active smooth-glide and mid-history truncation while still healing at bottom', () => {
  const env = makeTestDomEnv();
  const vp = env.makeEl('div');
  vp.setAttribute('data-testid', 'autoscroll-viewport');
  vp.clientHeight = 600;
  vp.scrollHeight = 2000;
  vp.scrollTop = 400;

  const wrap = env.makeEl('div');
  const q = env.makeEl('div');
  q.style.minHeight = '1400px';
  const inner = env.makeEl('div');
  inner.offsetHeight = 500;
  q.appendChild(inner);
  wrap.appendChild(q);
  vp.appendChild(wrap);
  env.conv.appendChild(vp);

  const ctl = enhancerMod.createHostEnhancerController({
    doc: env.mockDoc,
    win: env.mockWin,
    getLang: () => 'zh-CN',
  });
  try {
    ctl.sync();
    assert.equal(q.style.minHeight, '1400px', 'Must NOT truncate minHeight while browsing mid-history where ih < scrollTop + clientHeight');

    vp.scrollTop = 1380;
    ctl.sync();
    assert.equal(q.style.minHeight, '', 'Must still heal runaway minHeight once back near bottom');
  } finally {
    ctl.destroy();
  }
});

test('ui-runtime syncBleedTables skips scrollTop jump when newly marked wide table is strictly below viewport midpoint', () => {
  const scSrc = fs.readFileSync(path.join(ROOT, 'stream-choreography.js'), 'utf8');
  const uiSrc = readUiRuntimeSource();
  const rafQueue = [];

  function mkNode(tag, cls = '') {
    const attrs = new Map();
    const children = [];
    const node = {
      tagName: tag.toUpperCase(),
      nodeType: 1,
      className: cls,
      parentElement: null,
      parentNode: null,
      children,
      _rect: null,
      scrollHeight: 0,
      clientHeight: 0,
      scrollTop: 0,
      style: {},
      classList: { contains: (c) => String(node.className || '').split(/\s+/).includes(c), add() {}, remove() {} },
      get firstElementChild() { return children[0] || null; },
      get previousElementSibling() { return null; },
      get isConnected() { return true; },
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      setAttribute(k, v) { attrs.set(k, String(v)); },
      hasAttribute: (k) => attrs.has(k),
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { c.parentElement = c.parentNode = this; children.push(c); return c; },
      getBoundingClientRect() { return node._rect; },
      addEventListener() {},
      removeEventListener() {},
      matches: (sel) => String(sel).split(',').some((s) => {
        const t = s.trim();
        if (t.startsWith('.')) return node.classList.contains(t.slice(1));
        const m = t.match(/^\[data-testid="([^"]+)"\]$/);
        return m ? node.getAttribute('data-testid') === m[1] : false;
      }),
      closest(sel) { let c = this; while (c) { if (c.matches(sel)) return c; c = c.parentElement; } return null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => { for (const ch of n.children) { if (ch.matches(sel)) out.push(ch); walk(ch); } };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    };
    return node;
  }

  const html = mkNode('html');
  const body = mkNode('body');
  const conv = mkNode('div');
  conv.setAttribute('data-testid', 'conversation-view');
  const vp = mkNode('div');
  vp.setAttribute('data-testid', 'autoscroll-viewport');
  vp.clientHeight = 600;
  let vpScrollHeight = 4000;
  Object.defineProperty(vp, 'scrollHeight', { get: () => vpScrollHeight });
  vp.scrollTop = 1200;
  vp._rect = { top: 0, bottom: 600, height: 600 };

  const belowWrap = mkNode('div', 'flex items-start');
  const origSet = belowWrap.setAttribute.bind(belowWrap);
  belowWrap.setAttribute = (k, v) => {
    const first = !belowWrap.hasAttribute(k);
    origSet(k, v);
    if (k === 'data-ag-cs-bleed' && first) vpScrollHeight += 280;
  };
  const belowTable = mkNode('div', 'md-table-host');
  belowTable._rect = { top: 720, bottom: 920, height: 200 };
  belowWrap.appendChild(belowTable);
  vp.appendChild(belowWrap);
  conv.appendChild(vp);
  body.appendChild(conv);
  html.appendChild(body);

  const doc = {
    documentElement: html,
    body,
    hidden: false,
    hasFocus: () => true,
    activeElement: null,
    createElement: (t) => mkNode(t),
    getElementById: () => null,
    querySelector: (s) => html.querySelector(s),
    querySelectorAll: (s) => html.querySelectorAll(s),
    getElementsByClassName: (c) => html.querySelectorAll('.' + c),
    addEventListener() {},
    removeEventListener() {},
  };
  const sb = {
    document: doc,
    window: {},
    location: { pathname: '/conv' },
    navigator: { language: 'en-US' },
    performance: { now: () => 1000 },
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame() {},
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    addEventListener() {},
    removeEventListener() {},
    Map, Set, WeakMap, WeakSet, Array, Object, Math, Number, String, Boolean, Date, RegExp, JSON,
  };
  sb.window = sb;
  sb.globalThis = sb;
  vm.runInNewContext(scSrc, sb);
  vm.runInNewContext(uiSrc, sb);

  sb.__agCsUiMain({ motionLevel: 'standard', homeLayout: 'off', telemetryModule: 'off' });
  while (rafQueue.length) rafQueue.shift()(1016);
  assert.equal(vp.scrollTop, 1200, 'Wide bleed table strictly below viewport midpoint must NOT push scrollTop downward');
  sb.window.__agPrism.destroy();
});
