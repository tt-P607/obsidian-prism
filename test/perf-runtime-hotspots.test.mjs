import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { assertFileHygiene } from './helpers/mini-dom.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');

function makeClock(startNow = 1000) {
  let now = startNow;
  let seq = 1;
  let rafCallbacks = 0;
  const timers = new Map();
  const rafs = new Map();
  return {
    get now() { return now; },
    set now(v) { now = v; },
    get rafCallbacks() { return rafCallbacks; },
    set rafCallbacks(v) { rafCallbacks = v; },
    timers,
    rafs,
    performance: { now: () => now },
    setTimeout(fn, ms = 0) {
      const id = seq++;
      const delay = Math.max(0, Number(ms) || 0);
      timers.set(id, { fn, ms: delay, due: now + delay });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    requestAnimationFrame(fn) {
      const id = seq++;
      rafs.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) { rafs.delete(id); },
    flushRafs(stepMs = 16) {
      now += stepMs;
      const list = [...rafs.entries()];
      rafs.clear();
      for (const [, fn] of list) { rafCallbacks += 1; fn(now); }
      return list.length;
    },
    advance(deltaMs, tickMs = 16) {
      const end = now + deltaMs;
      while (now < end) {
        let nextTimer = null;
        for (const [id, t] of timers.entries()) {
          if (t.due <= end && (!nextTimer || t.due < nextTimer.t.due)) nextTimer = { id, t };
        }
        const nextRafTime = rafs.size > 0 ? Math.min(end, now + tickMs) : Infinity;
        if (nextTimer && nextTimer.t.due <= nextRafTime) {
          now = nextTimer.t.due;
          timers.delete(nextTimer.id);
          nextTimer.t.fn();
        } else if (nextRafTime < Infinity) {
          now = nextRafTime;
          const list = [...rafs.entries()];
          rafs.clear();
          for (const [, fn] of list) { rafCallbacks += 1; fn(now); }
        } else {
          now = end;
        }
      }
    },
  };
}

function makeBus() {
  const m = new Map();
  return {
    add(t, fn) { if (!m.has(t)) m.set(t, new Set()); m.get(t).add(fn); },
    remove(t, fn) { m.get(t)?.delete(fn); },
    dispatch(t, ev = {}) { for (const fn of [...(m.get(t) || [])]) fn(ev); },
  };
}

function makeEl(tag, docRef, { w = 1200, h = 720, testId = '' } = {}) {
  const attrs = new Map();
  if (testId) attrs.set('data-testid', testId);
  const kids = [];
  const bus = makeBus();
  const el = {
    nodeType: 1,
    tagName: String(tag).toUpperCase(),
    className: '',
    dataset: {},
    width: tag === 'canvas' ? 0 : undefined,
    height: tag === 'canvas' ? 0 : undefined,
    clientWidth: w,
    clientHeight: h,
    hidden: false,
    isConnected: true,
    parentNode: null,
    parentElement: null,
    ownerDocument: docRef,
    children: kids,
    style: { setProperty(k, v) { this[k] = String(v); }, removeProperty(k) { delete this[k]; } },
    get firstChild() { return kids[0] || null; },
    get firstElementChild() { return kids[0] || null; },
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === 'data-ag-cs-perf-mode') el.dataset.agCsPerfMode = String(v);
    },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); },
    removeAttribute(k) {
      attrs.delete(k);
      if (k === 'data-ag-cs-perf-mode') delete el.dataset.agCsPerfMode;
    },
    appendChild(c) { c.parentNode = c.parentElement = el; c.isConnected = true; kids.push(c); return c; },
    insertBefore(c, ref) {
      c.parentNode = c.parentElement = el; c.isConnected = true;
      const idx = ref ? kids.indexOf(ref) : -1;
      if (idx >= 0) kids.splice(idx, 0, c); else kids.unshift(c);
      return c;
    },
    replaceChild(next, old) {
      const idx = kids.indexOf(old);
      if (idx >= 0) kids.splice(idx, 1, next); else kids.push(next);
      old.parentNode = old.parentElement = null; old.isConnected = false;
      next.parentNode = next.parentElement = el; next.isConnected = true;
      return old;
    },
    replaceWith(next) { if (el.parentNode) el.parentNode.replaceChild(next, el); },
    remove() {
      if (el.parentNode) {
        const i = el.parentNode.children.indexOf(el);
        if (i >= 0) el.parentNode.children.splice(i, 1);
        el.parentNode = el.parentElement = null;
      }
      el.isConnected = false;
    },
    matches: (sel) => Boolean(el.getAttribute('data-testid') && sel.includes(`"${el.getAttribute('data-testid')}"`)),
    closest: () => null,
    contains: (other) => { let c = other; while (c) { if (c === el) return true; c = c.parentNode; } return false; },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => bus.add(t, fn),
    removeEventListener: (t, fn) => bus.remove(t, fn),
    getBoundingClientRect: () => ({ left: 0, top: 0, right: el.clientWidth, bottom: el.clientHeight, width: el.clientWidth, height: el.clientHeight }),
  };
  return el;
}

function makeWorkerEnv(clock) {
  let transferCalls = 0;
  let urlSeq = 1;
  const workers = [];
  class MockOffscreenCanvas {
    constructor(w, h) { this.width = w; this.height = h; }
  }
  class MockWorker {
    constructor(url) {
      this.url = url;
      this.terminated = false;
      this.sent = [];
      this.onmessage = null;
      this.onerror = null;
      workers.push(this);
    }
    postMessage(msg) {
      this.sent.push(msg);
      if (msg.type === 'probe') {
        queueMicrotask(() => { if (!this.terminated) this.onmessage?.({ data: { type: 'probe', ok: true, reason: 'ok' } }); });
      } else if (msg.type === 'init') {
        queueMicrotask(() => { if (!this.terminated) this.onmessage?.({ data: { type: 'ready' } }); });
      }
    }
    terminate() { this.terminated = true; }
  }
  return {
    workers,
    getTransferCalls: () => transferCalls,
    attachTransfer(cv) {
      let transferred = false;
      let w = cv.width || 0;
      let h = cv.height || 0;
      Object.defineProperty(cv, 'width', {
        configurable: true,
        get: () => w,
        set: (v) => { if (transferred) throw new Error('InvalidStateError: Cannot resize transferred placeholder canvas'); w = v; },
      });
      Object.defineProperty(cv, 'height', {
        configurable: true,
        get: () => h,
        set: (v) => { if (transferred) throw new Error('InvalidStateError: Cannot resize transferred placeholder canvas'); h = v; },
      });
      cv.getContext = () => {
        if (transferred) throw new Error('InvalidStateError: Cannot get context from transferred canvas');
        return null;
      };
      cv.transferControlToOffscreen = () => {
        if (transferred) throw new Error('InvalidStateError: Cannot transfer control twice');
        transferred = true;
        transferCalls += 1;
        return new MockOffscreenCanvas(w || 300, h || 150);
      };
      return cv;
    },
    globals: {
      OffscreenCanvas: MockOffscreenCanvas,
      Worker: MockWorker,
      Blob: class { constructor(parts) { this.parts = parts; } },
      URL: { createObjectURL: () => `blob:hotspot-${urlSeq++}`, revokeObjectURL() {} },
      setTimeout: clock ? clock.setTimeout : setTimeout,
      clearTimeout: clock ? clock.clearTimeout : clearTimeout,
      queueMicrotask,
      Promise,
    },
  };
}

test('1. conv-aura.js 148-300Hz sAct paces via timer without rAF spin, preserves 60Hz native rAF, and park() disposes only worker-webgl2 + swapCv restore', async () => {
  const convAuraSrc = fs.readFileSync(path.join(ROOT, 'conv-aura.js'), 'utf8');
  const workerSrc = fs.readFileSync(path.join(ROOT, 'src', 'runtime', 'ripple-worker.js'), 'utf8');
  const rippleCore = require(path.join(ROOT, 'ripple-core.js'));

  // 1a) High-Hz rAF spin reduction (148Hz / 160Hz / 300Hz) vs 60Hz native rAF
  {
    const clock = makeClock(1000);
    const doc = { hidden: false, hasFocus: () => true };
    const html = makeEl('html', doc);
    const seat = makeEl('div', doc, { w: 900, h: 600 });
    const convView = makeEl('div', doc, { w: 900, h: 600, testId: 'conversation-view' });
    const stopBtn = makeEl('button', doc, { testId: 'stop-button' });
    seat.appendChild(convView);
    convView.appendChild(stopBtn);
    doc.documentElement = html;
    doc.createElement = (tag) => makeEl(tag, doc);
    doc.querySelector = () => null;
    doc.querySelectorAll = (sel) => (sel.includes('conversation-view') ? [convView] : sel.includes('stop-button') ? [stopBtn] : []);
    doc.addEventListener = () => {};
    doc.removeEventListener = () => {};

    const sb = {
      document: doc,
      devicePixelRatio: 2,
      performance: clock.performance,
      requestAnimationFrame: clock.requestAnimationFrame,
      cancelAnimationFrame: clock.cancelAnimationFrame,
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
      ResizeObserver: class { observe() {} disconnect() {} },
      MutationObserver: class { observe() {} disconnect() {} },
      addEventListener() {},
      removeEventListener() {},
      WeakSet, Set, Map, Array, Object, Math, Number, String, Boolean, Date, Promise,
    };
    sb.window = sb.globalThis = sb;
    vm.runInNewContext(workerSrc, sb);
    vm.runInNewContext(convAuraSrc, sb);

    let glowDraws = 0;
    let disposeCalls = 0;
    let releaseCalls = 0;
    let onHome = false;
    doc.querySelector = (sel) => (sel === '.agy-home' && onHome ? makeEl('div', doc) : null);
    doc.querySelectorAll = (sel) => {
      if (sel.includes('conversation-view')) return onHome ? [] : [convView];
      if (sel.includes('stop-button')) return [stopBtn];
      return [];
    };

    const ctl = sb.__agPrismConvAura.createConvAuraController({
      isDestroyed: () => false,
      isHomeRippleEnabled: () => true,
      isMotionStandardOrUltra: () => true,
      isDarkTheme: () => true,
      getMinFrameGapMs: () => 0,
      getAmbientIntensity: () => 1,
      getSpectrumMode: () => 'default',
      isWindowFocused: () => true,
      rippleCore: {
        resolveHorizonDpr: (raw, sc) => Math.min(raw, 2) * sc,
        mountBrandHorizonGlow: (cv) => ({
          mode: 'webgl2',
          resize(w, h, dpr) { cv.width = Math.max(1, Math.round(w * dpr)); cv.height = Math.max(1, Math.round(h * dpr)); },
          releaseBackingStore() { releaseCalls += 1; cv.width = cv.height = 0; },
          invalidate() {},
          clear() {},
          draw() { glowDraws += 1; },
          drawStaticSnapshot() { glowDraws += 1; },
          dispose() { disposeCalls += 1; },
        }),
      },
      setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
      runGuardedMut: (fn) => fn(),
    });

    ctl.sync();
    // Settle into 'running'
    clock.advance(1250, 16.6);
    assert.equal(ctl.getInstance().phase, 'running');

    // 60Hz (16.6ms tick) keeps native VSync rAF without timer jitter
    clock.rafCallbacks = 0;
    const draws60Before = glowDraws;
    clock.advance(500, 16.6);
    assert.ok(glowDraws - draws60Before >= 28 && clock.rafs.size <= 1 && clock.timers.size === 0, '60Hz running phase must pace via native rAF without timer jitter');

    // 148Hz (6.75ms tick) avoids spinning 148 rAFs/s
    clock.rafCallbacks = 0;
    const draws148Before = glowDraws;
    clock.advance(1000, 6.75);
    const fps148 = glowDraws - draws148Before;
    assert.ok(fps148 >= 44 && fps148 <= 58, `148Hz balanced running expected ~49fps, got ${fps148}`);
    assert.ok(clock.rafCallbacks <= 80, `148Hz sAct must drastically reduce rAF callbacks (<=80 vs 148), got ${clock.rafCallbacks}`);

    // 160Hz (6.25ms tick) keeps 50..64fps and avoids 160 rAF spin
    clock.rafCallbacks = 0;
    const draws160Before = glowDraws;
    clock.advance(1000, 6.25);
    const fps160 = glowDraws - draws160Before;
    assert.ok(fps160 >= 50 && fps160 <= 64, `160Hz running expected 50..64 fps, got ${fps160}`);
    assert.ok(clock.rafCallbacks <= 72, `160Hz sAct must avoid 160 rAF spin (<=72), got ${clock.rafCallbacks}`);

    // 300Hz performance mode caps <=60fps & <=65 rAF callbacks
    html.setAttribute('data-ag-cs-perf-mode', 'performance');
    clock.rafCallbacks = 0;
    const draws300Before = glowDraws;
    clock.advance(1000, 3.333);
    const fps300 = glowDraws - draws300Before;
    assert.ok(fps300 <= 60, `300Hz performance mode must stay <=60fps, got ${fps300}`);
    assert.ok(clock.rafCallbacks <= 65, `300Hz performance mode must avoid 300 rAF spin (<=65), got ${clock.rafCallbacks}`);

    // Non-worker webgl2 park() must ONLY releaseBackingStore(), NOT dispose glow
    onHome = true;
    ctl.sync();
    assert.equal(releaseCalls, 1);
    assert.equal(disposeCalls, 0, 'park() must NOT dispose non-worker webgl2 glow');
    ctl.unmount();
  }

  // 1b) worker-webgl2 park() disposes Worker & swapCv seamlessly rebuilds on return
  {
    const clock = makeClock(1000);
    const wEnv = makeWorkerEnv(clock);
    const doc = { hidden: false, hasFocus: () => true };
    const html = makeEl('html', doc);
    const seat = makeEl('div', doc, { w: 900, h: 600 });
    const convView = makeEl('div', doc, { w: 900, h: 600, testId: 'conversation-view' });
    const stopBtn = makeEl('button', doc, { testId: 'stop-button' });
    seat.appendChild(convView);
    convView.appendChild(stopBtn);
    let onHome = false;
    doc.documentElement = html;
    doc.createElement = (tag) => {
      const el = makeEl(tag, doc);
      return tag === 'canvas' ? wEnv.attachTransfer(el) : el;
    };
    doc.querySelector = (sel) => (sel === '.agy-home' && onHome ? makeEl('div', doc) : null);
    doc.querySelectorAll = (sel) => {
      if (sel.includes('conversation-view')) return onHome ? [] : [convView];
      if (sel.includes('stop-button')) return [stopBtn];
      return [];
    };
    doc.addEventListener = () => {};
    doc.removeEventListener = () => {};

    const sb = {
      document: doc,
      devicePixelRatio: 2,
      performance: clock.performance,
      requestAnimationFrame: clock.requestAnimationFrame,
      cancelAnimationFrame: clock.cancelAnimationFrame,
      ...wEnv.globals,
      ResizeObserver: class { observe() {} disconnect() {} },
      MutationObserver: class { observe() {} disconnect() {} },
      addEventListener() {},
      removeEventListener() {},
      WeakSet, Set, Map, Array, Object, Math, Number, String, Boolean, Date,
    };
    sb.window = sb.globalThis = sb;
    vm.runInNewContext(workerSrc, sb);
    vm.runInNewContext(convAuraSrc, sb);

    await sb.__agPrismRippleWorker.probeWorkerWebGL2({ timeoutMs: 50 });
    assert.equal(sb.__agPrismRippleWorker.getActiveWorkerCount(), 0);

    const ctl = sb.__agPrismConvAura.createConvAuraController({
      isDestroyed: () => false,
      isHomeRippleEnabled: () => true,
      isMotionStandardOrUltra: () => true,
      isDarkTheme: () => true,
      getMinFrameGapMs: () => 0,
      getAmbientIntensity: () => 1,
      getSpectrumMode: () => 'default',
      isWindowFocused: () => true,
      rippleCore,
      setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
      runGuardedMut: (fn) => fn(),
    });

    ctl.sync();
    await new Promise((r) => setTimeout(r, 5));
    const inst = ctl.getInstance();
    const firstCanvas = inst.canvas;
    assert.equal(inst.glow.mode, 'worker-webgl2');
    assert.equal(sb.__agPrismRippleWorker.getActiveWorkerCount(), 1);
    assert.equal(wEnv.getTransferCalls(), 1);

    // park() must terminate worker-webgl2 immediately
    onHome = true;
    ctl.sync();
    assert.equal(inst.parked, true);
    assert.equal(sb.__agPrismRippleWorker.getActiveWorkerCount(), 0, 'park() must terminate conv-aura worker to 0 activeWorkers');
    assert.equal(wEnv.workers[wEnv.workers.length - 1].terminated, true);

    // Return to conv -> swapCv replaces transferred canvas and mounts fresh worker
    onHome = false;
    const drawsBefore = inst.drawCount;
    ctl.sync();
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(inst.parked, false);
    assert.notEqual(inst.canvas, firstCanvas, 'Returning from park() must swap transferred <canvas> via swapCv()');
    assert.equal(inst.glow.mode, 'worker-webgl2');
    assert.equal(sb.__agPrismRippleWorker.getActiveWorkerCount(), 1);
    assert.equal(wEnv.getTransferCalls(), 2);
    assert.ok(inst.drawCount > drawsBefore);

    ctl.unmount();
    assert.equal(sb.__agPrismRippleWorker.getActiveWorkerCount(), 0);
  }
});

test('2. home-ripple-host.js parkRipple() disposes worker-webgl2 (activeWorkers -> 0) and sync() rebuilds via swapCv()', async () => {
  const workerSrc = fs.readFileSync(path.join(ROOT, 'src', 'runtime', 'ripple-worker.js'), 'utf8');
  const coreSrc = require(path.join(ROOT, 'src', 'utils', 'ripple-core-assembler.cjs')).assembleRippleCoreSource(ROOT);
  const hostSrc = fs.readFileSync(path.join(ROOT, 'home-ripple-host.js'), 'utf8');

  const clock = makeClock(1000);
  const wEnv = makeWorkerEnv(clock);
  const doc = { hidden: false };
  const html = makeEl('html', doc);
  html.setAttribute('data-ag-cs-palette', 'obsidian');
  html.setAttribute('data-ag-cs-ambient', '1');
  const body = makeEl('body', doc);
  const home = makeEl('div', doc, { w: 1200, h: 720 });
  let homeMounted = true;
  doc.documentElement = html;
  doc.body = body;
  doc.createElement = (tag) => {
    const el = makeEl(tag, doc);
    return tag === 'canvas' ? wEnv.attachTransfer(el) : el;
  };
  doc.querySelector = (sel) => (sel === '.agy-home' && homeMounted ? home : null);
  doc.querySelectorAll = () => [];
  doc.addEventListener = () => {};
  doc.removeEventListener = () => {};

  const sb = {
    document: doc,
    devicePixelRatio: 2,
    performance: clock.performance,
    requestAnimationFrame: clock.requestAnimationFrame,
    cancelAnimationFrame: clock.cancelAnimationFrame,
    ...wEnv.globals,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    ResizeObserver: class { observe() {} disconnect() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    addEventListener() {},
    removeEventListener() {},
    Float32Array, Uint8Array, Uint32Array, Uint8ClampedArray, Map, Set, WeakMap, WeakSet,
    Math, Number, String, Boolean, Array, Object, Date, RegExp, Error,
  };
  sb.window = sb.globalThis = sb;
  vm.runInNewContext(workerSrc, sb);
  vm.runInNewContext(coreSrc, sb);
  vm.runInNewContext(hostSrc, sb);

  await sb.__agPrismRippleWorker.probeWorkerWebGL2({ timeoutMs: 50 });
  assert.equal(sb.__agPrismRippleWorker.getActiveWorkerCount(), 0);

  const ctl = sb.__agPrismHomeRippleHost.createHomeRippleController({
    rippleCore: sb.__agCsRippleCore,
    isDestroyed: () => false,
    isAllowed: () => true,
    isGlowAllowed: () => true,
    isConvAllowed: () => false,
    isDarkTheme: () => true,
    motionReduced: () => false,
    getMinFrameGapMs: () => 0,
    getAmbientIntensity: () => 1,
    getAccentTone: () => 'follow',
    setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
  });

  ctl.sync();
  await new Promise((r) => setTimeout(r, 5));
  const m = ctl.getMount();
  assert.equal(m.field.mode, 'worker-webgl2');
  assert.equal(m.glow.mode, 'worker-webgl2');
  assert.equal(sb.__agPrismRippleWorker.getActiveWorkerCount(), 2, 'Home mount runs 2 workers (field + glow)');
  const firstCanvas = m.canvas;
  const firstGlowCanvas = m.glowCanvas;

  // Navigate to conversation (convRipple='off') -> parkRipple() must terminate BOTH Home workers
  homeMounted = false;
  ctl.sync();
  assert.equal(m.parked, true);
  assert.equal(m.sleeping, true);
  assert.equal(sb.__agPrismRippleWorker.getActiveWorkerCount(), 0, 'parkRipple() must drop Home workers to 0 activeWorkers');
  assert.equal(clock.timers.size, 0);
  assert.equal(clock.rafs.size, 0);

  // Navigate back to Home -> swapCv replaces both canvases and mounts 2 fresh workers
  homeMounted = true;
  ctl.sync();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(m.parked, false);
  assert.notEqual(m.canvas, firstCanvas, 'Reattach must swap transferred field <canvas>');
  assert.notEqual(m.glowCanvas, firstGlowCanvas, 'Reattach must swap transferred glow <canvas>');
  assert.equal(m.field.mode, 'worker-webgl2');
  assert.equal(m.glow.mode, 'worker-webgl2');
  assert.equal(sb.__agPrismRippleWorker.getActiveWorkerCount(), 2, 'Returning to Home must restore 2 active workers cleanly');
  clock.flushRafs(16);

  ctl.unmount();
  assert.equal(sb.__agPrismRippleWorker.getActiveWorkerCount(), 0);
});

test('3. profile-live-perf.mjs reports rippleSleeping/auraSleeping=true when hosts are absent (parked/off)', async () => {
  const { buildPerfSampleExpression } = await import('../scripts/profile-live-perf.mjs');
  const expr = buildPerfSampleExpression(1);

  async function runSample({ rippleHost = null, auraHost = null } = {}) {
    let now = 1000;
    const doc = {
      documentElement: { dataset: { agCsPerfMode: 'balanced' }, getAttribute: () => null },
      querySelector(sel) {
        if (sel === '[data-testid="conversation-view"]') return {};
        if (sel === '.ag-cs-ripple-host') return rippleHost;
        if (sel === '.ag-cs-conv-aura-host') return auraHost;
        return null;
      },
      querySelectorAll: () => [],
    };
    const sb = {
      document: doc,
      performance: { now: () => (now += 10) },
      setTimeout,
      clearTimeout,
      Promise,
      Math,
      Number,
      Boolean,
      Array,
      Object,
    };
    sb.window = sb.globalThis = sb;
    return await vm.runInNewContext(expr, sb);
  }

  const parkedSample = await runSample({ rippleHost: null, auraHost: null });
  assert.equal(parkedSample.dom.rippleSleeping, true, 'Missing .ag-cs-ripple-host (parked/off) must report rippleSleeping=true');
  assert.equal(parkedSample.dom.auraSleeping, true, 'Missing .ag-cs-conv-aura-host must report auraSleeping=true');

  const awakeRipple = { getAttribute: () => null };
  const sleepingAura = { getAttribute: (k) => (k === 'data-aura-sleep' ? '1' : null) };
  const mixedSample = await runSample({ rippleHost: awakeRipple, auraHost: sleepingAura });
  assert.equal(mixedSample.dom.rippleSleeping, false, 'Mounted awake .ag-cs-ripple-host must report rippleSleeping=false');
  assert.equal(mixedSample.dom.auraSleeping, true, 'Sleeping .ag-cs-conv-aura-host must report auraSleeping=true');
});

test('4. prism-rim-canvas.js sets display:none on clrEnt & 241..280px outer zone (0 empty layers), skips far() rAF, and guards onAnimEnd', () => {
  const rimSrc = fs.readFileSync(path.join(ROOT, 'prism-rim-canvas.js'), 'utf8');
  const clock = makeClock(1000);
  let strokeCalls = 0;

  const makeRimEl = (tag, rect) => {
    const attrs = new Map();
    const kids = [];
    const el = {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      className: '',
      width: 0,
      height: 0,
      isConnected: true,
      parentElement: null,
      children: kids,
      style: {
        display: '',
        visibility: '',
        opacity: '',
        setProperty(k, v) { this[k] = String(v); },
      },
      classList: { contains: (c) => el.className.split(/\s+/).includes(c) },
      get firstElementChild() { return kids[0] || null; },
      get nextElementSibling() { return null; },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { c.parentElement = el; kids.push(c); return c; },
      remove() { el.isConnected = false; },
      closest: () => null,
      contains: (o) => o === el || kids.includes(o),
      getBoundingClientRect: () => rect,
      getContext: (t) => (t === '2d' ? {
        globalAlpha: 1, lineWidth: 1, strokeStyle: null,
        save() {}, restore() {}, translate() {}, clearRect() {},
        beginPath() {}, roundRect() {}, moveTo() {}, arcTo() {}, closePath() {},
        stroke() { strokeCalls += 1; },
        createRadialGradient: () => ({ addColorStop() {} }),
      } : null),
    };
    return el;
  };

  const docBus = makeBus();
  const winBus = makeBus();
  const rootBus = makeBus();
  const doc = {
    hidden: false,
    documentElement: makeRimEl('html', { left: 0, top: 0, right: 1200, bottom: 900, width: 1200, height: 900 }),
    querySelectorAll: (s) => (s.includes('data-ag-cs-prism-box') ? [box1] : []),
    createElement: (t) => makeRimEl(t, { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }),
    addEventListener: (t, fn) => docBus.add(t, fn),
    removeEventListener: (t, fn) => docBus.remove(t, fn),
  };
  doc.documentElement.addEventListener = (t, fn) => rootBus.add(t, fn);
  doc.documentElement.removeEventListener = (t, fn) => rootBus.remove(t, fn);

  const box1 = makeRimEl('div', { left: 500, top: 300, right: 820, bottom: 695, width: 320, height: 395 });
  box1.setAttribute('data-ag-cs-prism-box', '1');

  const sb = {
    document: doc,
    devicePixelRatio: 1,
    performance: clock.performance,
    requestAnimationFrame: clock.requestAnimationFrame,
    cancelAnimationFrame: clock.cancelAnimationFrame,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    getComputedStyle: () => ({ borderTopLeftRadius: '10px', getPropertyValue: () => '' }),
    addEventListener: (t, fn) => winBus.add(t, fn),
    removeEventListener: (t, fn) => winBus.remove(t, fn),
    Set, Map, Array, Math, Number, String, Boolean, Object,
  };
  sb.window = sb.globalThis = sb;
  vm.runInNewContext(rimSrc, sb);

  const ctl = sb.__agPrismRimCanvas.createPrismRimCanvasController({
    isDestroyed: () => false,
    isDarkTheme: () => true,
    motionReduced: () => false,
    getMinFrameGapMs: () => 0,
    getAmbientIntensity: () => 1,
    getAccentTone: () => 'follow',
    canMountRealCanvas: () => true,
    setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
    runGuardedMut: (fn) => fn(),
  });

  // 4a) First move into 241..280px dead zone (y = 300 - 255 = 45): never allocates or shows empty 320x395 layer
  ctl.onPointerMove({ clientX: 650, clientY: 45, target: doc.documentElement });
  clock.flushRafs(16);
  const cv = box1.firstElementChild;
  assert.ok(cv);
  assert.equal(cv.width, 0, '241..280px outer zone must exit before allocating 320x395 backing buffer');
  assert.equal(cv.style.display, 'none', '241..280px outer zone must keep display:none (0 empty compositor layer)');
  assert.equal(strokeCalls, 0);

  // 4b) Hover inside box -> allocates & paints, display=""
  ctl.onPointerMove({ clientX: 650, clientY: 320, target: box1 });
  clock.flushRafs(16);
  assert.equal(cv.width, 322);
  assert.equal(cv.height, 397);
  assert.equal(cv.style.display, '');
  assert.equal(strokeCalls, 1);

  // 4c) Move into 241..280px outer zone (y = 45) -> clears & drops display:none immediately, 0 extra strokes
  ctl.onPointerMove({ clientX: 650, clientY: 45, target: doc.documentElement });
  clock.flushRafs(16);
  assert.equal(strokeCalls, 1, '241..280px outer zone must skip painting when dEdge >= maxDrawR');
  assert.equal(cv.style.display, 'none', 'clrEnt must immediately set display:none to eliminate empty GPU compositor layer');

  // 4d) Subsequent far() pointer moves & non-transform far-idle transitionend schedule 0 rAFs; transform wakes 1 frame to refresh rects
  ctl.onPointerMove({ clientX: 10, clientY: 10, target: doc.documentElement });
  assert.equal(clock.rafs.size, 0, 'far() pointer move after cleared 241..280px zone must schedule 0 rAF');
  docBus.dispatch('transitionend', { type: 'transitionend', target: box1, propertyName: 'width' });
  assert.equal(clock.rafs.size, 0, 'Non-transform onAnimEnd with rectAt>0 and far-idle cleared box must schedule 0 empty rAF');
  docBus.dispatch('transitionend', { type: 'transitionend', target: box1, propertyName: 'transform' });
  assert.equal(clock.rafs.size, 1, 'Transform transitionend while pointer in window wakes 1 frame to recheck rects');
  clock.flushRafs(16);

  // When pointer is inside range, geometric transitionend wakes cleanly
  ctl.onPointerMove({ clientX: 650, clientY: 320, target: box1 });
  clock.flushRafs(16);
  docBus.dispatch('transitionend', { type: 'transitionend', target: box1, propertyName: 'transform' });
  assert.equal(clock.rafs.size, 1, 'In-range geometric transitionend must still wake immediately');

  ctl.teardown();
});

test('5. ripple-worker.js & ripple-core.js cap conv-glow backing pixels <= 460800 (>70% drop at 1663x308 @2x) while preserving 600x200 @1x', async () => {
  const workerSrc = fs.readFileSync(path.join(ROOT, 'src', 'runtime', 'ripple-worker.js'), 'utf8');
  const rippleCore = require(path.join(ROOT, 'ripple-core.js'));

  // 5a) Worker glow cap
  {
    const wEnv = makeWorkerEnv(null);
    const doc = { hidden: false, documentElement: { dataset: {}, getAttribute: () => null } };
    const sb = {
      document: doc,
      ...wEnv.globals,
      Math, Number, String, Boolean, Array, Object, Date, Set, Map, Error,
    };
    sb.window = sb.globalThis = sb;
    vm.runInNewContext(workerSrc, sb);

    await sb.__agPrismRippleWorker.probeWorkerWebGL2({ timeoutMs: 50 });
    const cv = wEnv.attachTransfer({ ownerDocument: doc, className: 'ag-cs-conv-glow', style: {} });
    const sess = sb.__agPrismRippleWorker.mountGlowWorker(cv, { rippleCore, doc, width: 600, height: 200, dpr: 1 });
    try {
      await new Promise((r) => setTimeout(r, 5));
      assert.deepEqual({ ...sess.getBufferSize() }, { width: 600, height: 200, dpr: 1 }, '600x200 @1x must stay untouched');

      sess.resize(1663, 308, 2);
      const big = sess.getBufferSize();
      const rawPixels = 1663 * 2 * 308 * 2;
      const cappedPixels = big.width * big.height;
      assert.ok(cappedPixels <= 460800, `Worker conv-glow backing pixels must be <= 460800, got ${cappedPixels}`);
      assert.ok(1 - cappedPixels / rawPixels > 0.7, `Expected >70% pixel reduction from ${rawPixels} -> ${cappedPixels}`);
      assert.ok(big.dpr >= 0.5 && big.dpr < 1);
      const lastMsg = wEnv.workers[wEnv.workers.length - 1].sent.findLast((m) => m.type === 'resize');
      assert.equal(lastMsg.pw, big.width);
      assert.equal(lastMsg.ph, big.height);
      assert.equal(lastMsg.dpr, big.dpr);
    } finally {
      sess.dispose();
    }
  }

  // 5b) ripple-core.js WebGL2 conv-glow cap (and unchanged non-conv brand glow / 600x200 @1x)
  {
    const uniformValues = new Map();
    const viewports = [];
    const mkGl = () => ({
      VERTEX_SHADER: 0x8b31, FRAGMENT_SHADER: 0x8b30, COMPILE_STATUS: 0x8b81, LINK_STATUS: 0x8b82,
      COLOR_BUFFER_BIT: 0x4000, TRIANGLES: 0x0004,
      isContextLost: () => false,
      createShader: () => ({}), shaderSource() {}, compileShader() {}, getShaderParameter: () => true, getShaderInfoLog: () => '', deleteShader() {},
      createProgram: () => ({}), attachShader() {}, linkProgram() {}, getProgramParameter: () => true, getProgramInfoLog: () => '', useProgram() {}, deleteProgram() {},
      getUniformLocation: (_p, name) => name,
      uniform1f: (loc, v) => uniformValues.set(loc, v),
      uniform2f: (loc, x, y) => uniformValues.set(loc, [x, y]),
      uniform3f() {}, uniform4f() {},
      viewport: (_x, _y, w, h) => viewports.push([w, h]),
      clearColor() {}, clear() {}, drawArrays() {},
      getExtension: () => null,
    });

    const convCv = {
      className: 'ag-cs-conv-glow',
      width: 0,
      height: 0,
      ownerDocument: { hidden: false },
      getContext: (t) => (t === 'webgl2' ? mkGl() : null),
      addEventListener() {},
      removeEventListener() {},
    };
    const sess = rippleCore.mountBrandHorizonGlow(convCv, { conv: true, width: 600, height: 200, dpr: 1 });
    assert.equal(sess.mode, 'webgl2');
    assert.equal(convCv.width, 600);
    assert.equal(convCv.height, 200);
    assert.equal(sess.getBufferSize().dpr, 1);

    sess.resize(1663, 308, 2);
    const rawPixels = 1663 * 2 * 308 * 2;
    const cappedPixels = convCv.width * convCv.height;
    assert.ok(cappedPixels <= 460800, `ripple-core conv-glow backing pixels must be <= 460800, got ${cappedPixels}`);
    assert.ok(1 - cappedPixels / rawPixels > 0.7, `Expected >70% pixel reduction from ${rawPixels} -> ${cappedPixels}`);
    sess.draw(1000, { dark: true, strength: 1 });
    assert.deepEqual(viewports.at(-1), [convCv.width, convCv.height]);
    assert.equal(uniformValues.get('uDpr'), sess.getBufferSize().dpr, 'uDpr uniform must match capped backing DPR');
    sess.dispose();

    // Non-conv glow (conv=false) stays uncapped up to 1.75x
    const brandCv = {
      className: 'ag-cs-brand-glow',
      width: 0,
      height: 0,
      ownerDocument: { hidden: false },
      getContext: (t) => (t === 'webgl2' ? mkGl() : null),
      addEventListener() {},
      removeEventListener() {},
    };
    const brandSess = rippleCore.mountBrandHorizonGlow(brandCv, { conv: false, width: 1000, height: 600, dpr: 1.5 });
    assert.equal(brandCv.width, 1500);
    assert.equal(brandCv.height, 900);
    brandSess.dispose();
  }
});

test('6. Modified files keep 0 UTF-8 BOM and 0 CRLF line endings', () => {
  assertFileHygiene([
    path.join(ROOT, 'conv-aura.js'),
    path.join(ROOT, 'home-ripple-host.js'),
    path.join(ROOT, 'prism-rim-canvas.js'),
    path.join(ROOT, 'ripple-core.js'),
    path.join(ROOT, 'src', 'runtime', 'ripple-worker.js'),
    path.join(ROOT, 'scripts', 'profile-live-perf.mjs'),
    path.join(ROOT, 'test', 'prism-rim-canvas.test.mjs'),
    path.join(ROOT, 'test', 'perf-runtime-hotspots.test.mjs'),
  ]);
});
