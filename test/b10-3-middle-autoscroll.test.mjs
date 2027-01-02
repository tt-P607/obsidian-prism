import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { readSidebarClientSource } from './helpers/read-bundle-sources.mjs';
import { createRequire } from 'node:module';
import { readPeriodicSource } from './helpers/read-periodic-sources.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const { createMiddleAutoscrollController } = require('../src/runtime/middle-autoscroll.js');
const { engageScrollShield } = require('../vendor/context-guard/context-guard-shield.js');
const cdp = require('../cdp.js');

function createHarness() {
  let now = 1000;
  let rafSeq = 0;
  const rafs = new Map();
  const docLs = new Map();
  const winLs = new Map();
  const bodyChildren = [];

  const addL = (map, t, fn) => {
    if (!map.has(t)) map.set(t, new Set());
    map.get(t).add(fn);
  };
  const rmL = (map, t, fn) => { map.get(t)?.delete(fn); };
  const emit = (map, type, ev = {}) => {
    const e = { type, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...ev };
    for (const fn of [...(map.get(type) || [])]) fn(e);
    return e;
  };

  const mkNode = (tag, opts = {}) => {
    const attrs = { ...(opts.attrs || {}) };
    const node = {
      tagName: tag.toUpperCase(),
      nodeType: 1,
      isConnected: true,
      parentElement: opts.parentElement || null,
      children: [],
      style: {},
      className: '',
      scrollTop: opts.scrollTop ?? 0,
      scrollHeight: opts.scrollHeight ?? 0,
      clientHeight: opts.clientHeight ?? 0,
      scrollWidth: opts.scrollWidth ?? 0,
      clientWidth: opts.clientWidth ?? 0,
      overflowY: opts.overflowY || 'visible',
      isContentEditable: Boolean(opts.isContentEditable),
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k] ?? null; },
      hasAttribute(k) { return k in attrs; },
      appendChild(c) { c.parentElement = this; this.children.push(c); return c; },
      remove() {
        const idx = bodyChildren.indexOf(this);
        if (idx >= 0) bodyChildren.splice(idx, 1);
        this.isConnected = false;
      },
      closest(sel) {
        for (let cur = this; cur; cur = cur.parentElement) {
          const tagL = cur.tagName.toLowerCase();
          if (sel.includes('a[href]') && tagL === 'a' && cur.hasAttribute('href')) return cur;
          if (sel.includes('button') && tagL === 'button') return cur;
          if (sel.includes('[role="tab"]') && cur.getAttribute('role') === 'tab') return cur;
          if (sel.includes('input') && tagL === 'input') return cur;
          if (sel.includes('[contenteditable="true"]') && cur.getAttribute('contenteditable') === 'true') return cur;
        }
        return null;
      },
    };
    return node;
  };

  const html = mkNode('html', { attrs: { 'data-ag-cs-theme': 'dark' } });
  const body = mkNode('body', { parentElement: html });
  body.appendChild = (c) => { c.parentElement = body; bodyChildren.push(c); return c; };

  const win = {
    addEventListener: (t, fn) => addL(winLs, t, fn),
    removeEventListener: (t, fn) => rmL(winLs, t, fn),
    getComputedStyle: (el) => ({ overflowY: el.overflowY || 'visible' }),
    requestAnimationFrame: (fn) => { const id = ++rafSeq; rafs.set(id, fn); return id; },
    cancelAnimationFrame: (id) => { rafs.delete(id); },
  };
  const doc = {
    hidden: false,
    documentElement: html,
    body,
    defaultView: win,
    addEventListener: (t, fn) => addL(docLs, t, fn),
    removeEventListener: (t, fn) => rmL(docLs, t, fn),
    createElement: (t) => mkNode(t),
  };

  return {
    doc,
    win,
    bodyChildren,
    rafs,
    docLs,
    winLs,
    mkNode,
    getNow: () => now,
    advance: (ms) => { now += ms; },
    emitDoc: (type, ev) => emit(docLs, type, ev),
    emitWin: (type, ev) => emit(winLs, type, ev),
    flushRaf: (stepMs = 16) => {
      now += stepMs;
      const entries = [...rafs.entries()];
      rafs.clear();
      for (const [, fn] of entries) fn(now);
    },
  };
}

test('B10-3: interactive controls & horizontal-only containers are never hijacked by middle-click autoscroll', () => {
  const h = createHarness();
  const scroller = h.mkNode('div', { parentElement: h.doc.body, scrollHeight: 2000, clientHeight: 500, overflowY: 'auto' });
  const link = h.mkNode('a', { parentElement: scroller, attrs: { href: 'https://example.com' } });
  const tab = h.mkNode('div', { parentElement: scroller, attrs: { role: 'tab' } });
  const btn = h.mkNode('button', { parentElement: scroller });
  const horizOnly = h.mkNode('div', { parentElement: h.doc.body, scrollHeight: 400, clientHeight: 400, scrollWidth: 2000, clientWidth: 500, overflowY: 'hidden' });

  const ctl = createMiddleAutoscrollController({ doc: h.doc, win: h.win, now: h.getNow });

  for (const target of [link, tab, btn, horizOnly]) {
    const ev = h.emitWin('mousedown', { button: 1, clientX: 200, clientY: 200, target });
    assert.equal(ev.defaultPrevented, false, `middle click on ${target.tagName} must NOT preventDefault`);
    assert.equal(ctl.isActive(), false);
  }
  ctl.destroy();
});

test('B10-3: hold-and-drag autoscroll scrolls smoothly and exits in 1ms when (buttons & 4) === 0', () => {
  const h = createHarness();
  const scroller = h.mkNode('div', { parentElement: h.doc.body, scrollTop: 100, scrollHeight: 2400, clientHeight: 600, overflowY: 'auto' });
  const leaf = h.mkNode('p', { parentElement: scroller });

  const ctl = createMiddleAutoscrollController({ doc: h.doc, win: h.win, now: h.getNow });
  const down = h.emitWin('mousedown', { button: 1, buttons: 4, clientX: 300, clientY: 300, target: leaf });
  assert.equal(down.defaultPrevented, true);
  assert.equal(ctl.isActive(), true);
  assert.equal(h.win.__agPrismMiddleScrollActive, true);
  assert.equal(h.bodyChildren.length, 1, 'optical reticle must mount');

  // Inside 8px deadzone: 0 rAF scheduled
  h.emitWin('pointermove', { buttons: 4, clientX: 302, clientY: 305 });
  assert.equal(h.rafs.size, 0, 'deadzone must schedule 0 rAF');

  // Drag down 60px -> enters hold mode and scrolls down smoothly
  h.emitWin('pointermove', { buttons: 4, clientX: 300, clientY: 360 });
  assert.equal(ctl.getState().mode, 'hold');
  assert.equal(h.rafs.size, 1);
  h.flushRaf(16);
  h.flushRaf(16);
  assert.ok(scroller.scrollTop > 100, `expected scrollTop > 100, got ${scroller.scrollTop}`);

  // Simulate missed mouseup (Electron focus/edge loss): next pointermove with (buttons & 4) === 0 must instantly exit!
  h.emitWin('pointermove', { buttons: 0, clientX: 300, clientY: 380 });
  assert.equal(ctl.isActive(), false, '(buttons & 4) === 0 must immediately exit hold mode');
  assert.equal(h.win.__agPrismMiddleScrollActive, false);
  assert.equal(h.bodyChildren.length, 0, 'reticle must unmount on exit');
  assert.equal(h.rafs.size, 0);
  ctl.destroy();
});

test('B10-3: click-release cruise mode scrolls hands-free and exits cleanly on Escape, wheel, mousedown, blur, hidden', () => {
  const h = createHarness();
  const scroller = h.mkNode('div', { parentElement: h.doc.body, scrollTop: 300, scrollHeight: 3000, clientHeight: 600, overflowY: 'auto' });
  const ctl = createMiddleAutoscrollController({ doc: h.doc, win: h.win, now: h.getNow });

  const enterCruise = () => {
    h.emitWin('mousedown', { button: 1, buttons: 4, clientX: 400, clientY: 400, target: scroller });
    h.advance(60);
    h.emitWin('mouseup', { button: 1, buttons: 0, clientX: 400, clientY: 400 });
    assert.equal(ctl.isActive(), true);
    assert.equal(ctl.getState().mode, 'cruise');
  };

  enterCruise();
  h.emitWin('pointermove', { buttons: 0, clientX: 400, clientY: 310 }); // move up -> scroll up
  h.flushRaf(16);
  h.flushRaf(16);
  assert.ok(scroller.scrollTop < 300, 'cruise moving up must decrease scrollTop');
  h.emitWin('keydown', { key: 'Escape' });
  assert.equal(ctl.isActive(), false, 'Escape must exit cruise');

  enterCruise();
  h.emitWin('wheel', { deltaY: 20 });
  assert.equal(ctl.isActive(), false, 'wheel must exit cruise');

  enterCruise();
  h.emitWin('mousedown', { button: 0, clientX: 100, clientY: 100, target: scroller });
  assert.equal(ctl.isActive(), false, 'left mousedown must exit cruise');

  enterCruise();
  h.emitWin('blur');
  assert.equal(ctl.isActive(), false, 'window blur must exit cruise');

  enterCruise();
  h.doc.hidden = true;
  h.emitDoc('visibilitychange');
  assert.equal(ctl.isActive(), false, 'document hidden must exit cruise');

  ctl.destroy();
});

test('B10-3: context-guard-shield honors middle-click cruise intent without snapping scrollTop back', () => {
  const docLs = new Map();
  const vpLs = new Map();
  const addL = (m) => (t, fn) => { if (!m.has(t)) m.set(t, new Set()); m.get(t).add(fn); };
  const rmL = (m) => (t, fn) => { m.get(t)?.delete(fn); };
  const vp = {
    isConnected: true,
    scrollTop: 500,
    scrollHeight: 4000,
    clientHeight: 600,
    contains: () => true,
    addEventListener: addL(vpLs),
    removeEventListener: rmL(vpLs),
  };
  const win = { __agPrismMiddleScrollActive: true };
  const doc = {
    defaultView: win,
    querySelector: (sel) => (sel === '[data-testid="autoscroll-viewport"]' ? vp : null),
    addEventListener: addL(docLs),
    removeEventListener: rmL(docLs),
  };
  let activeHandle = null;

  const handle = engageScrollShield({
    doc,
    win,
    nowFn: () => 2000,
    shieldMs: 2000,
    maxMs: 6000,
    getStartCid: () => 'cid-1',
    detectCascadeId: () => 'cid-1',
    isStreaming: () => false,
    isDestroyed: () => false,
    getActiveShield: () => activeHandle,
    setActiveShield: (h) => { activeHandle = h; },
    onUserScrollAt: () => {},
    findConvView: () => null,
  });

  assert.equal(handle.active, true);
  vp.scrollTop = 780;
  for (const fn of vpLs.get('scroll') || []) fn();
  assert.equal(vp.scrollTop, 780, 'scroll shield must allow middle-click cruise scrollTop updates without snapping back');

  // Non-cruise programmatic write from host must still be blocked
  win.__agPrismMiddleScrollActive = false;
  vp.scrollTop = 120;
  assert.equal(vp.scrollTop, 780, 'scroll shield must still block non-cruise programmatic scrollTop jumps');
  handle.release();
});

test('B10-3: all 6 button guards block non-left clicks from hijacking middle click & Ch15 stays under 72KB budget', () => {
  const checks = [
    ['vendor/sidebar-studio/sidebar-client.js', /onDocModelPointerCapture\s*=\s*\(e\)\s*=>\s*\{\s*if\s*\(!e\s*\|\|\s*\(e\.button\s*!==\s*undefined\s*&&\s*e\.button\s*!==\s*0\)\)\s*return;/],
    ['vendor/periodic-picker/periodic-picker.js', /function onDocPointerUp\(ev\)\s*\{\s*if\s*\([^\n]*ev\.button\s*!==\s*0\)\)\s*return;/],
    ['vendor/periodic-picker/periodic-2d-picker.js', /function onUp\(ev\)\s*\{\s*if\s*\([^\n]*ev\.button\s*!==\s*0\)\)\s*return;/],
    ['vendor/effort-slider/upstream-client.js', /var swallowEvent\s*=\s*\(ev\)\s*=>\s*\{\s*if\s*\(ev\s*&&\s*ev\.button\s*===\s*1\)\s*return;/],
    ['vendor/wallpaper/runtime-dom.js', /knob\.addEventListener\('pointerdown',\s*\(ev\)\s*=>\s*\{\s*if\s*\(ev\s*&&\s*ev\.button\s*!==\s*undefined\s*&&\s*ev\.button\s*!==\s*0\)\s*return;/],
    ['vendor/wallpaper/wallpaper-hud.js', /hEl\.addEventListener\('pointerdown',\s*\(ev\)\s*=>\s*\{\s*if\s*\(ev\s*&&\s*ev\.button\s*!==\s*undefined\s*&&\s*ev\.button\s*!==\s*0\)\s*return;/],
  ];
  for (const [rel, re] of checks) {
    const src = rel === 'vendor/sidebar-studio/sidebar-client.js'
      ? readSidebarClientSource(ROOT)
      : rel === 'vendor/periodic-picker/periodic-picker.js'
        ? readPeriodicSource('periodic-picker.js')
        : fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(src, re, `${rel} must guard non-left button events`);
  }
  const ch15Expr = cdp.buildWorkbenchEnhancerChannelExpression({});
  const bytes = Buffer.byteLength(ch15Expr, 'utf8');
  assert.ok(bytes < 72 * 1024, `Ch15 bundle (${bytes} B) must remain below 72 KB budget`);
});
