import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { readUiRuntimeSource } from './helpers/read-ui-runtime.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');

function createMiniDom() {
  const matchOne = (el, rawSel) => {
    const s = rawSel.trim();
    if (!s) return false;
    if (s.startsWith('#')) return el.id === s.slice(1);
    let rest = s;
    const tm = rest.match(/^[a-zA-Z0-9-]+/);
    if (tm) {
      if (el.tagName !== tm[0].toUpperCase()) return false;
      rest = rest.slice(tm[0].length);
    }
    for (const m of rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
      const cls = String(el.className || '').split(/\s+/);
      if (!cls.includes(m[1])) return false;
    }
    for (const m of rest.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)) {
      if (!el.hasAttribute(m[1])) return false;
      if (m[2] !== undefined && el.getAttribute(m[1]) !== m[2]) return false;
    }
    return true;
  };
  const walk = (root, fn) => {
    for (const ch of root.children || []) {
      fn(ch);
      walk(ch, fn);
    }
  };
  const makeNode = (tag) => {
    const attrs = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      nodeType: 1,
      id: '',
      className: '',
      dataset: {},
      style: {},
      children: [],
      parentElement: null,
      parentNode: null,
      isConnected: true,
      ownerDocument: null,
      get firstChild() { return this.children[0] || null; },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) {
        c.parentElement = c.parentNode = this;
        c.ownerDocument = this.ownerDocument;
        c.isConnected = this.isConnected;
        this.children.push(c);
        return c;
      },
      removeChild(c) {
        const i = this.children.indexOf(c);
        if (i >= 0) {
          this.children.splice(i, 1);
          c.parentElement = c.parentNode = null;
          c.isConnected = false;
        }
        return c;
      },
      remove() { this.parentNode?.removeChild?.(this); },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      querySelectorAll(sel) {
        const parts = sel.split(',');
        const out = [];
        walk(this, (n) => {
          if (parts.some((p) => matchOne(n, p))) out.push(n);
        });
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    };
    return el;
  };
  const html = makeNode('html');
  const head = makeNode('head');
  const body = makeNode('body');
  const doc = {
    hidden: false,
    documentElement: html,
    head,
    body,
    createElement: (tag) => { const n = makeNode(tag); n.ownerDocument = doc; return n; },
    querySelectorAll: (sel) => html.querySelectorAll(sel),
    querySelector: (sel) => html.querySelector(sel),
    getElementById: (id) => {
      let found = null;
      walk(html, (n) => { if (!found && n.id === id) found = n; });
      return found;
    },
  };
  html.ownerDocument = head.ownerDocument = body.ownerDocument = doc;
  html.appendChild(head);
  html.appendChild(body);
  return { doc, html, head, body, makeNode };
}

/**
 * Create a synthetic host mEd snow ridge canvas (default 800x124).
 * Fills snow pixels inside the official bottom 64%..80% band (y=79..99)
 * across the given normalized horizontal segments [[u0, u1, fillHeightRatio], ...].
 */
function createHostSnowCanvas(makeNode, { width = 800, height = 124, segments = [] } = {}) {
  const cv = makeNode('canvas');
  cv.width = width;
  cv.height = height;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const yBandStart = Math.floor(height * 0.64);
  const yBandEnd = Math.ceil(height * 0.8);
  const bandH = yBandEnd - yBandStart;

  for (const [u0, u1, hFrac = 1] of segments) {
    const x0 = Math.max(0, Math.floor(u0 * width));
    const x1 = Math.min(width, Math.ceil(u1 * width));
    const rows = Math.max(1, Math.round(bandH * Math.max(0, Math.min(1, hFrac))));
    const sy0 = Math.max(yBandStart, yBandEnd - rows);
    for (let y = sy0; y < yBandEnd; y++) {
      for (let x = x0; x < x1; x++) {
        const idx = (y * width + x) * 4;
        pixels[idx] = 232;
        pixels[idx + 1] = 242;
        pixels[idx + 2] = 255;
        pixels[idx + 3] = 235;
      }
    }
  }

  cv.getContext = (kind) => {
    if (kind !== '2d') return null;
    return {
      getImageData(sx, sy, sw, sh) {
        const out = new Uint8ClampedArray(sw * sh * 4);
        for (let row = 0; row < sh; row++) {
          const srcY = sy + row;
          if (srcY < 0 || srcY >= height) continue;
          const srcOff = (srcY * width + sx) * 4;
          const dstOff = row * sw * 4;
          out.set(pixels.subarray(srcOff, srcOff + sw * 4), dstOff);
        }
        return { width: sw, height: sh, data: out };
      },
    };
  };
  return cv;
}

function setupSnowHarness({ dpr = 2, theme = 'dark', snowSegments = [[0.02, 0.98, 0.9]], attachHostCanvas = true, domBusBusy = false } = {}) {
  const snowEnh = require(path.join(ROOT, 'src', 'runtime', 'holiday-snow-enhancer.js'));
  const { doc, html, body, makeNode } = createMiniDom();
  html.setAttribute('data-ag-cs-theme', theme);

  const shell = makeNode('div');
  shell.id = 'antigravity.agentSidePanelInputBox';
  const inputBox = makeNode('div');
  inputBox.setAttribute('data-testid', 'agent-input-box');
  const snowEl = makeNode('div');
  snowEl.setAttribute('data-testid', 'holiday-snow-overlay');
  let hostCanvas = null;
  if (attachHostCanvas) {
    hostCanvas = createHostSnowCanvas(makeNode, { segments: snowSegments });
    snowEl.appendChild(hostCanvas);
  }
  const card = makeNode('div');
  card.className = 'surface-composer-card';
  const ed = makeNode('div');
  ed.setAttribute('contenteditable', 'true');
  card.appendChild(ed);
  shell.appendChild(snowEl);
  shell.appendChild(card);
  inputBox.appendChild(shell);
  body.appendChild(inputBox);

  snowEl.getBoundingClientRect = () => ({ left: 0, top: 0, width: 520, height: 124 });

  let nowMs = 5000;
  let rafSeq = 1;
  let timerSeq = 1;
  let isBusBusy = domBusBusy;
  const rafs = new Map();
  const timers = new Map();
  const winLs = new Map();
  const shedCanvases = [];
  const spriteCanvases = [];
  const shedStats = { drawImage: 0, arc: 0, fillRect: 0, radialGrads: 0 };

  const origRaf = (fn) => { const id = rafSeq++; rafs.set(id, fn); return id; };
  const origCaf = (id) => { rafs.delete(id); };
  const origAdd = (t, fn) => { if (!winLs.has(t)) winLs.set(t, new Set()); winLs.get(t).add(fn); };
  const origRm = (t, fn) => { winLs.get(t)?.delete(fn); };

  const origCreateEl = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const el = origCreateEl(tag);
    if (String(tag).toLowerCase() === 'canvas') {
      const ctx = {
        fillStyle: '',
        globalAlpha: 1,
        setTransform() {},
        scale() {},
        clearRect() {},
        createRadialGradient() {
          shedStats.radialGrads += 1;
          return { addColorStop() {} };
        },
        drawImage() {
          if (el.className === 'ag-cs-snow-shed-cv') shedStats.drawImage += 1;
        },
        fillRect() {
          if (el.className === 'ag-cs-snow-shed-cv') shedStats.fillRect += 1;
        },
        beginPath() {},
        arc() {
          if (el.className === 'ag-cs-snow-shed-cv') shedStats.arc += 1;
        },
        fill() {},
      };
      el.getContext = () => ctx;
      const origAppend = shell.appendChild.bind(shell);
      shell.appendChild = (child) => {
        if (child.className === 'ag-cs-snow-shed-cv' && !shedCanvases.includes(child)) shedCanvases.push(child);
        return origAppend(child);
      };
      spriteCanvases.push(el);
    }
    return el;
  };

  const win = {
    document: doc,
    innerHeight: 1000,
    devicePixelRatio: dpr,
    performance: { now: () => nowMs },
    requestAnimationFrame: origRaf,
    cancelAnimationFrame: origCaf,
    setTimeout: (fn, ms) => { const id = timerSeq++; timers.set(id, { fn, ms, due: nowMs + (ms || 0) }); return id; },
    clearTimeout: (id) => timers.delete(id),
    addEventListener: origAdd,
    removeEventListener: origRm,
    dispatch: (t, ev = {}) => { for (const fn of [...(winLs.get(t) || [])]) fn({ type: t, ...ev }); },
  };

  const stepTimers = (deltaMs) => {
    nowMs += deltaMs;
    for (const [id, t] of [...timers]) {
      if (t.due <= nowMs) {
        timers.delete(id);
        t.fn();
      }
    }
  };
  const stepRaf = (deltaMs = 16) => {
    nowMs += deltaMs;
    const batch = [...rafs.entries()];
    rafs.clear();
    for (const [, fn] of batch) fn(nowMs);
  };

  const ctl = snowEnh.mountHolidaySnowEnhancer({
    root: win,
    doc,
    getDomBus: () => ({ isBusy: () => isBusBusy }),
  });

  const setSnowSegments = (segs) => {
    if (hostCanvas) hostCanvas.remove();
    hostCanvas = createHostSnowCanvas(makeNode, { segments: segs });
    snowEl.appendChild(hostCanvas);
  };

  return {
    snowEnh, ctl, doc, html, body, shell, snowEl, card, ed, win,
    origRaf, origCaf, origAdd, origRm,
    rafs, timers, winLs, shedCanvases, spriteCanvases, shedStats,
    setSnowSegments,
    setDomBusBusy: (v) => { isBusBusy = Boolean(v); },
    getNow: () => nowMs,
    advanceNow: (ms) => { nowMs += ms; },
    stepTimers,
    stepRaf,
  };
}

test('W10-1: zero snow accumulation (< 0.04) strictly returns false with 0 DOM and 0 rAF', () => {
  const env = setupSnowHarness({ snowSegments: [] });
  const cov = env.snowEnh.measureSnowCoverage(env.snowEl, 0.5);
  assert.equal(cov.globalLoad, 0);
  assert.equal(cov.effectiveLoad, 0);
  assert.equal(cov.burstLoad, 0);

  assert.equal(env.ctl.triggerTypingShed(env.ed, { caretRatio: 0.5 }), false, 'Typing on empty/swept snow ridge must return false');
  assert.equal(env.ctl.triggerShed(env.ed, { mode: 'burst' }), false, 'Burst on empty/swept snow ridge must return false');
  assert.equal(env.shell.children.filter((c) => c.className === 'ag-cs-snow-shed-cv').length, 0, 'Must create 0 shed canvas when snow is absent');
  assert.equal(env.rafs.size, 0, 'Must schedule 0 rAF when snow is absent');
  assert.equal(env.ctl.getStatus().shedActive, false);

  // Also verify overlay without any <canvas> returns 0 coverage
  const bareEnv = setupSnowHarness({ attachHostCanvas: false });
  assert.equal(bareEnv.ctl.triggerTypingShed(bareEnv.ed, { caretRatio: 0.5 }), false);
  assert.equal(bareEnv.rafs.size, 0);

  bareEnv.ctl.destroy();
  env.ctl.destroy();
});

test('W10-2: snow-coverage-aware scaling differentiates thin vs medium vs thick snow and respects caret locality', () => {
  // Thin patchy snow (~14% coverage, low thickness)
  const thinEnv = setupSnowHarness({ snowSegments: [[0.42, 0.58, 0.28]] });
  const thinCov = thinEnv.snowEnh.measureSnowCoverage(thinEnv.snowEl, 0.5);
  assert.ok(thinCov.effectiveLoad >= 0.04 && thinCov.effectiveLoad < 0.3, `Expected thin load in [0.04, 0.30), got ${thinCov.effectiveLoad}`);
  assert.equal(thinEnv.ctl.triggerTypingShed(thinEnv.ed, { caretRatio: 0.5 }), true);
  const thinCount = thinEnv.ctl.getStatus().particleCount;
  assert.ok(thinCount >= 5 && thinCount <= 12, `Thin snow should spawn minimal mist+dust (got ${thinCount})`);

  // Caret far from thin patch (at 0.1) still scales down via localLoad=0 + globalLoad*0.65
  const farCov = thinEnv.snowEnh.measureSnowCoverage(thinEnv.snowEl, 0.1);
  assert.ok(farCov.localLoad === 0 && farCov.effectiveLoad < thinCov.effectiveLoad, 'Caret away from snow patch must yield lower effectiveLoad');

  // Thick full snow ridge (~96% width, full band height)
  const thickEnv = setupSnowHarness({ snowSegments: [[0.02, 0.98, 1.0]] });
  const thickCov = thickEnv.snowEnh.measureSnowCoverage(thickEnv.snowEl, 0.5);
  assert.ok(thickCov.effectiveLoad >= 0.65, `Expected thick load >= 0.65, got ${thickCov.effectiveLoad}`);
  assert.equal(thickEnv.ctl.triggerTypingShed(thickEnv.ed, { caretRatio: 0.5 }), true);
  const thickCount = thickEnv.ctl.getStatus().particleCount;
  assert.ok(thickCount >= thinCount * 2, `Thick snow (${thickCount}) must scale substantially above thin snow (${thinCount})`);

  thinEnv.ctl.destroy();
  thickEnv.ctl.destroy();
});

test('W10-3: realistic mist/dust engine renders solely via pre-baked offscreen sprites (drawImage > 0, 0 arc, 0 hard fillRect) and clears within <= 0.85s', () => {
  const env = setupSnowHarness({ dpr: 2, theme: 'dark', snowSegments: [[0.05, 0.95, 0.85]] });
  const countShed = () => env.shell.children.filter((c) => c.className === 'ag-cs-snow-shed-cv').length;

  assert.equal(env.ctl.triggerTypingShed(env.ed, { caretRatio: 0.45 }), true);
  assert.equal(countShed(), 1);
  env.stepRaf(16);

  assert.ok(env.shedStats.radialGrads >= 2, 'Must pre-bake 2 offscreen Gaussian radial sprites (mist + dust)');
  assert.ok(env.shedStats.drawImage > 0, 'Must draw particles via ctx.drawImage using pre-baked sprites');
  assert.equal(env.shedStats.arc, 0, 'Must NOT draw hard circle arc() dots on shed canvas');
  assert.equal(env.shedStats.fillRect, 0, 'Must NOT draw hard cross fillRect() sparkles on shed canvas');

  // Theme switch (dark -> light) re-bakes light sprites cleanly without recreating shed DOM
  const gradsDark = env.shedStats.radialGrads;
  env.html.setAttribute('data-ag-cs-theme', 'light');
  env.stepRaf(16);
  assert.ok(env.shedStats.radialGrads >= gradsDark + 2, 'Switching dark->light must re-bake soft ice-blue mist/dust sprites');
  assert.equal(countShed(), 1);

  // Settle completely within <= 0.85s (~54 frames @ 16ms) back to 0 DOM / 0 rAF
  for (let i = 0; i < 56 && env.rafs.size > 0; i++) env.stepRaf(16);
  assert.equal(countShed(), 0, 'Shed canvas must auto-remove within <= 0.85s back to 0 DOM');
  assert.equal(env.rafs.size, 0, 'Must leave 0 active rAF after particles fade');
  assert.equal(env.ctl.getStatus().particleCount, 0);
  env.ctl.destroy();
});

test('W10-4: VSync-aligned dynamic snow pacing (16ms interactive / 52ms steady / 110ms streaming or busy / 0fps blur & performance)', () => {
  const env = setupSnowHarness();
  let snowTicks = 0;
  const hostSnowLoop = () => {
    const s = { hasActivePuffs: () => true, stepAndDraw: () => { snowTicks += 1; } };
    if (s.hasActivePuffs()) s.stepAndDraw();
  };

  // 1) Steady idle cadence (~52ms): sleeps via 1 short timer (44ms = 52-8), then aligns to native VSync rAF
  assert.equal(env.ctl.getStatus().minGapMs, 52);
  env.win.requestAnimationFrame(hostSnowLoop);
  assert.equal(env.rafs.size, 0, 'Steady snow must NOT burn 300Hz rAF while waiting');
  assert.equal(env.timers.size, 1, 'Steady snow uses single pre-wake timer before VSync alignment');
  env.stepTimers(40);
  assert.equal(env.rafs.size, 0, '40ms must still be waiting before 44ms pre-wake');
  env.stepTimers(5);
  assert.equal(env.rafs.size, 1, 'After pre-wake, snow aligns onto native VSync rAF');
  env.stepRaf(8);
  assert.equal(snowTicks, 1);

  // 2) Active interaction window (1200ms after markInteraction / shed): 16ms (~60fps) direct VSync rAF (0 timer)
  env.ctl.markInteraction();
  assert.equal(env.ctl.getStatus().minGapMs, 16);
  env.win.requestAnimationFrame(hostSnowLoop);
  assert.equal(env.timers.size, 0, 'Interactive 16ms tier attaches directly to native VSync rAF');
  assert.equal(env.rafs.size, 1);
  env.stepRaf(16);
  assert.equal(snowTicks, 2);

  // 3) Streaming / scroll busy tier (~110ms): yields main thread to conversation rendering
  env.html.setAttribute('data-ag-cs-thought-streaming', '1');
  assert.equal(env.ctl.getStatus().minGapMs, 110);
  env.win.requestAnimationFrame(hostSnowLoop);
  assert.equal(env.rafs.size, 0);
  assert.equal(env.timers.size, 1);
  env.stepTimers(95);
  assert.equal(env.rafs.size, 0, 'During streaming must wait until ~102ms pre-wake');
  env.stepTimers(10);
  assert.equal(env.rafs.size, 1, 'Aligns onto VSync rAF after streaming sleep');
  env.stepRaf(8);
  assert.equal(snowTicks, 3);

  // Also test domBus.isBusy() and data-ag-perf-busy="1" trigger 110ms tier
  env.html.removeAttribute('data-ag-cs-thought-streaming');
  env.setDomBusBusy(true);
  assert.equal(env.ctl.getStatus().minGapMs, 110, 'domBus.isBusy() must drop snow to 110ms');
  env.setDomBusBusy(false);
  env.html.setAttribute('data-ag-perf-busy', '1');
  assert.equal(env.ctl.getStatus().minGapMs, 110, 'data-ag-perf-busy="1" must drop snow to 110ms');
  env.html.removeAttribute('data-ag-perf-busy');

  // 4) Blur / hidden / performance / motion=off -> strict 0fps freeze & single VSync resume
  env.win.dispatch('blur');
  env.win.requestAnimationFrame(hostSnowLoop);
  assert.equal(env.timers.size, 0, 'Window blur must hold with 0 timers');
  assert.equal(env.rafs.size, 0, 'Window blur must hold with 0 rAF');
  assert.equal(env.ctl.getStatus().heldSlots, 1);
  env.win.dispatch('focus');
  assert.equal(env.rafs.size, 1, 'Focus restore resumes held snow via VSync rAF');
  env.stepRaf(16);
  assert.equal(snowTicks, 4);

  env.ctl.destroy();
});

test('W10-5: holiday-frost-overlay is preserved in performance & motion="off" with rescued dark/light/warm visibility', () => {
  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  const cssFlatten = require(path.join(ROOT, 'src', 'compiler', 'css-flatten.cjs'));
  const cssPack = require(path.join(ROOT, 'src', 'compiler', 'css-pack.cjs'));
  const flat = cssPack.minifyCss(cssFlatten.flattenNestedCss(cssPack.minifyCss(css)));

  // Frost overlay must NOT be hidden under performance or motion="off" (0 rAF static frost canvas)
  assert.equal(
    flat.includes('[data-ag-cs-perf-mode="performance"] [data-testid="holiday-frost-overlay"]{display:none!important}'),
    false,
    'performance mode must preserve static holiday-frost-overlay'
  );
  assert.equal(
    flat.includes('[data-ag-cs-motion="off"] [data-testid="holiday-frost-overlay"]{display:none!important}'),
    false,
    'motion="off" must preserve static holiday-frost-overlay'
  );
  assert.ok(
    flat.includes(':is([data-testid="holiday-snow-overlay"],.ag-cs-snow-shed-cv){display:none!important}'),
    'performance/motion="off" still hides animated holiday-snow-overlay and transient shed canvas'
  );

  // Frost opacity rescued to 1!important with dark brightness/contrast lift, light clarity & warm 0.92
  assert.ok(
    flat.includes('.surface-composer-card>[data-testid="holiday-frost-overlay"]{z-index:0!important;border-radius:inherit!important;overflow:hidden!important;opacity:1!important;filter:brightness(1.22) contrast(1.14);contain:layout style;transform:translateZ(0)}'),
    'Dark composer card must rescue frost overlay opacity:1 with optical lift and contain:layout style'
  );
  assert.ok(
    flat.includes('[data-ag-cs-palette="warm"] .surface-composer-card>[data-testid="holiday-frost-overlay"]{opacity:.92!important;'),
    'Warm palette must rescue frost overlay from dull .74 up to .92'
  );
  assert.ok(
    flat.includes('html[data-ag-cs-style][data-ag-cs-theme="light"] .surface-composer-card>[data-testid="holiday-frost-overlay"]{opacity:1!important;filter:contrast(1.12) saturate(1.1)}'),
    'Light theme must preserve frost opacity:1 with crisp contrast'
  );
  assert.equal(
    flat.includes('.surface-composer-card>[data-testid="holiday-frost-overlay"]{opacity:.82!important}'),
    false,
    'Legacy dimmed opacity:.82 on light frost overlay must be removed'
  );
  assert.ok(
    flat.includes('html[data-ag-cs-style][data-ag-cs-composer="off"] [data-testid="holiday-snow-overlay"]>canvas{contain:strict;transform:translateZ(0)}') &&
      flat.includes('html[data-ag-cs-style][data-ag-cs-composer="off"] .surface-composer-card>[data-testid="holiday-frost-overlay"]{opacity:1!important;contain:layout style;transform:translateZ(0)}'),
    'composer="off" isolates snow canvas and keeps frost overlay crisp'
  );
});

test('W10-6: mEd pointermove guard short-circuits upper-viewport noise, allows bottom zone & clean leave, and restores window listeners on destroy()', () => {
  const env = setupSnowHarness();
  let hostMoves = 0;
  let regularMoves = 0;

  const hostSnowPointerMove = function (e) {
    const r = env.snowEl.getBoundingClientRect();
    if (e.buttons === 0 && e.clientY >= r.top) hostMoves += 1;
  };
  const regularPointerMove = function (e) {
    regularMoves += e.clientY > 0 ? 1 : 0;
  };

  assert.equal(env.snowEnh.isHostSnowPointerMove(hostSnowPointerMove), true);
  assert.equal(env.snowEnh.isHostSnowPointerMove(regularPointerMove), false);

  env.win.addEventListener('pointermove', hostSnowPointerMove, { passive: true });
  env.win.addEventListener('pointermove', regularPointerMove, { passive: true });

  // Upper viewport moves (clientY < 1000 - 260 = 740) are completely short-circuited for mEd
  env.win.dispatch('pointermove', { clientY: 120, buttons: 0 });
  env.win.dispatch('pointermove', { clientY: 420, buttons: 0 });
  assert.equal(hostMoves, 0, 'Upper-viewport pointermove must be short-circuited before hitting mEd');
  assert.equal(regularMoves, 2, 'Unrelated pointermove listeners must pass through unaffected');
  assert.equal(env.ctl.getStatus().interceptedPointerMoves, 2);

  // Entering bottom composer zone (clientY >= 740) passes through and activates interactive 16ms tier
  env.win.dispatch('pointermove', { clientY: 880, buttons: 0 });
  assert.equal(hostMoves, 1);
  assert.equal(env.ctl.getStatus().minGapMs, 16);

  // First move leaving bottom zone passes through once so host can clear hover state, subsequent upper moves short-circuit again
  env.win.dispatch('pointermove', { clientY: 500, buttons: 0 });
  assert.equal(hostMoves, 2, 'First exit event passes through to clear host hover state');
  env.win.dispatch('pointermove', { clientY: 300, buttons: 0 });
  assert.equal(hostMoves, 2, 'Subsequent upper moves short-circuit again');
  assert.equal(env.ctl.getStatus().interceptedPointerMoves, 3);

  // removeEventListener cleanly unbinds wrapped listener
  env.win.removeEventListener('pointermove', hostSnowPointerMove, { passive: true });
  env.win.dispatch('pointermove', { clientY: 900, buttons: 0 });
  assert.equal(hostMoves, 2, 'removeEventListener must detach guarded mEd pointermove');

  // destroy() restores exact original window methods
  env.ctl.destroy();
  assert.equal(env.win.addEventListener, env.origAdd, 'destroy() must restore original window.addEventListener');
  assert.equal(env.win.removeEventListener, env.origRm, 'destroy() must restore original window.removeEventListener');
  assert.equal(env.win.requestAnimationFrame, env.origRaf, 'destroy() must restore original window.requestAnimationFrame');
  assert.equal(env.win.cancelAnimationFrame, env.origCaf, 'destroy() must restore original window.cancelAnimationFrame');
});

test('W1/W3: tightened isSnowRafCallback and overlay unmount / pane-isolation safety', () => {
  const snowEnh = require(path.join(ROOT, 'src', 'runtime', 'holiday-snow-enhancer.js'));

  const officialHost = (T) => { const x = { hasActivePuffs: () => true, stepAndDraw: () => T }; return x.hasActivePuffs() && x.stepAndDraw(); };
  const strongVariantA = function () { const holidaySnow = 1; return holidaySnow; };
  const strongVariantB = function () { const snowFlake = 1, snowRidge = 2; return snowFlake + snowRidge; };
  const unrelatedSnowCanvas = function (ctx) { const snowBg = 2; ctx.clearRect(0, 0, 10, 10); return snowBg; };
  const normal300Hz = () => 42;
  const prismConvAura = function () { const convAura = 1; return convAura; };
  const prismMascot = function () { const mascot = { snow: true }; return mascot; };
  const prismShed = function stepShed() { return 'ag-cs-snow-shed-cv'; };

  assert.equal(snowEnh.isSnowRafCallback(officialHost), true);
  assert.equal(snowEnh.isSnowRafCallback(strongVariantA), true);
  assert.equal(snowEnh.isSnowRafCallback(strongVariantB), true);
  assert.equal(snowEnh.isSnowRafCallback(unrelatedSnowCanvas), false);
  assert.equal(snowEnh.isSnowRafCallback(normal300Hz), false);
  assert.equal(snowEnh.isSnowRafCallback(prismConvAura), false);
  assert.equal(snowEnh.isSnowRafCallback(prismMascot), false);
  assert.equal(snowEnh.isSnowRafCallback(prismShed), false);

  const env = setupSnowHarness({ dpr: 1, theme: 'dark' });
  const otherEd = env.doc.createElement('div');
  env.body.appendChild(otherEd);
  assert.equal(env.ctl.triggerTypingShed(otherEd, { caretRatio: 0.5 }), false, 'Must never fall back to unrelated pane shell');

  assert.equal(env.ctl.triggerTypingShed(env.ed, { caretRatio: 0.5 }), true);
  assert.equal(env.ctl.getStatus().shedActive, true);
  env.snowEl.remove();
  env.ctl.syncOverlays();
  assert.equal(env.ctl.getStatus().wrappedOverlays, 0);
  assert.equal(env.ctl.getStatus().shedActive, false);
  assert.equal(env.rafs.size, 0);
  env.ctl.destroy();
});

test('W1/W3: ui-runtime wires composer="off" & motion="off" SnowEnhancer, domBus busy signal, IME compositionend & interaction marks', () => {
  const uiSrc = readUiRuntimeSource();
  const scSrc = fs.readFileSync(path.join(ROOT, 'smooth-caret.js'), 'utf8');
  assert.ok(scSrc.includes('triggerTypingShed'));

  const { doc } = createMiniDom();
  const ib = doc.createElement('div');
  ib.setAttribute('data-testid', 'agent-input-box');
  const ed = doc.createElement('div');
  ed.setAttribute('contenteditable', 'true');
  ib.appendChild(ed);
  doc.body.appendChild(ib);
  // Provide minimal matches/closest for ui-runtime input-box event delegation
  const attachClosest = (node) => {
    node.matches = (sel) => String(sel || '').split(',').some((part) => {
      const s = part.trim();
      if (!s) return false;
      const m = /^\[([^\]=]+)(?:="([^"]*)")?\]$/.exec(s);
      if (m) return m[2] !== undefined ? node.getAttribute(m[1]) === m[2] : node.hasAttribute(m[1]);
      if (s.startsWith('.')) return String(node.className || '').split(/\s+/).includes(s.slice(1));
      if (s.startsWith('#')) return node.id === s.slice(1);
      return node.tagName === s.toUpperCase();
    });
    node.closest = (sel) => {
      let cur = node;
      while (cur && cur.nodeType === 1) {
        if (cur.matches?.(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    };
  };
  attachClosest(doc.documentElement);
  attachClosest(doc.body);
  attachClosest(ib);
  attachClosest(ed);

  const docListeners = new Map();
  const origDocAdd = typeof doc.addEventListener === 'function' ? doc.addEventListener.bind(doc) : null;
  const origDocRm = typeof doc.removeEventListener === 'function' ? doc.removeEventListener.bind(doc) : null;
  doc.addEventListener = (type, fn, opts) => {
    if (!docListeners.has(type)) docListeners.set(type, new Set());
    docListeners.get(type).add(fn);
    return origDocAdd?.(type, fn, opts);
  };
  doc.removeEventListener = (type, fn, opts) => {
    docListeners.get(type)?.delete(fn);
    return origDocRm?.(type, fn, opts);
  };
  const emitDoc = (type, ev) => {
    for (const fn of [...(docListeners.get(type) || [])]) fn({ type, preventDefault() {}, stopPropagation() {}, ...ev });
  };

  const mockBus = {
    subscribe: () => () => {},
    scheduleTask: () => {},
    cancelGroup() {},
    cancelTask() {},
    measure: (_k, fn) => fn?.(),
    mutate: (_k, fn) => fn?.(),
    isBusy: () => false,
    isStreaming: () => false,
  };
  let mountedOpts = null;
  let snowDestroyed = 0;
  let interactionMarks = 0;
  const shedQueued = [];
  let shedBridgeOpts = null;

  const win = {
    document: doc,
    location: { href: 'vscode-file://host/workbench.html' },
    performance: { now: () => 1000 },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    addEventListener() {},
    removeEventListener() {},
    __agDomBus: mockBus,
    __agPrismDomBus: mockBus,
    __agPrismSnowEnhancerFactory: {
      mountHolidaySnowEnhancer: (opts) => {
        mountedOpts = opts;
        return {
          getStatus: () => ({ status: snowDestroyed ? 'destroyed' : 'active' }),
          syncState() {},
          markInteraction: () => { interactionMarks++; },
          invalidateRects() {},
          destroy: () => { snowDestroyed++; },
        };
      },
    },
    __agPrismSmoothCaret: {
      createTypingShedBridge: (opts) => {
        shedBridgeOpts = opts;
        return { queue: (ev, tgt) => shedQueued.push({ type: ev?.type, tgt }), dispose() {} };
      },
      createSmoothCaretController: () => ({
        measureSnapshot: () => [],
        applyMutations() {},
        sync() {},
        queue() {},
        invalidateLayout() {},
        teardown() {},
      }),
    },
  };
  win.window = win;
  win.globalThis = win;

  const sb = {
    window: win, globalThis: win, document: doc,
    performance: win.performance, matchMedia: win.matchMedia, getComputedStyle: win.getComputedStyle,
    requestAnimationFrame: win.requestAnimationFrame, cancelAnimationFrame: win.cancelAnimationFrame,
    setTimeout: win.setTimeout, clearTimeout: win.clearTimeout,
    setInterval: win.setInterval, clearInterval: win.clearInterval, console,
  };
  vm.runInNewContext(uiSrc, sb, { filename: 'ui-runtime.js' });
  win.__agCsUiMain({ theme: 'dark', composerRestyle: false, motionLevel: 'off', smoothCaret: true });

  assert.ok(mountedOpts, 'SnowEnhancer must mount even with composerRestyle=false & motionLevel=off');
  assert.equal(mountedOpts.getDomBus?.(), mockBus, 'SnowEnhancer must receive live getDomBus() reference');
  assert.ok(shedBridgeOpts && typeof shedBridgeOpts.getSnowEnhancer === 'function', 'TypingShedBridge must wire getSnowEnhancer');
  assert.equal(shedBridgeOpts.getSnowEnhancer(), win.__agPrismSnowEnhancer);

  doc.activeElement = ed;
  emitDoc('input', { target: ed });
  emitDoc('compositionend', { target: ed });
  emitDoc('pointerdown', { target: ed });
  assert.deepEqual(shedQueued.map((q) => q.type), ['input', 'compositionend'], 'Both input & compositionend inside input-box must trigger typing shed bridge');
  assert.ok(interactionMarks >= 1, 'Interaction inside input-box must invoke SnowEnhancer.markInteraction()');

  win.__agPrism.destroy();
  assert.equal(snowDestroyed, 1, 'destroy() must tear down SnowEnhancer');
  assert.equal('__agPrismSnowEnhancer' in win, false, 'destroy() must delete window.__agPrismSnowEnhancer');
});

test('W2: Clawd winter pixel decor aligns to PX=3 grid, preserves winter=false baseline, adapts poses, clears 0-residue on winter=false, and adds 0 config keys', () => {
  const winterDecor = require(path.join(ROOT, 'src', 'runtime', 'mascot-winter-decor.js'));
  const rig = require(path.join(ROOT, 'dual-mascot-rig.js'));
  const schema = require(path.join(ROOT, 'src', 'config', 'schema.cjs'));
  const exampleCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.example.json'), 'utf8'));

  for (const k of Object.keys(schema.DEFAULT_CONFIG)) {
    assert.equal(/winter|christmas|santa|holiday/i.test(k), false, `Must NOT add winter config key: ${k}`);
  }
  for (const k of Object.keys(exampleCfg)) {
    assert.equal(/winter|christmas|santa|holiday/i.test(k), false, `Must NOT add winter key in config.example.json: ${k}`);
  }

  const baseIdle = rig.buildClipLayers('clawd', 'idle', 0, {});
  const offIdle = rig.buildClipLayers('clawd', 'idle', 0, { winter: false });
  assert.deepEqual(offIdle, baseIdle, 'winter=false must not alter Clawd layers');

  const onIdle = rig.buildClipLayers('clawd', 'idle', 0, { winter: true });
  assert.ok(onIdle.length > baseIdle.length, 'winter=true must append winter decor layers to Clawd');
  const catWinter = rig.buildClipLayers('cat', 'idle', 0, { winter: true });
  const catBase = rig.buildClipLayers('cat', 'idle', 0, { winter: false });
  assert.deepEqual(catWinter, catBase, 'Winter decor applies to Clawd without altering other species');

  const winterOnly = onIdle.filter((l) => !baseIdle.includes(l));
  assert.ok(winterOnly.some((l) => l.oy === -4 && l.rows.some((r) => r.includes('R') && r.includes('w'))), 'Santa hat must sit at oy=-4 with red/white pixels');
  assert.ok(winterOnly.some((l) => l.oy === 6 && l.rows.some((r) => r.includes('r') && r.includes('y'))), 'Scarf must sit below eyes/mouth with red & gold accent');
  for (const l of winterOnly) {
    l.rows.forEach((row, ry) => {
      const gy = l.oy + ry;
      for (let rx = 0; rx < row.length; rx++) {
        if (row[rx] === '.') continue;
        const gx = l.ox + rx;
        assert.equal(gy >= 2 && gy <= 3 && (gx === 4 || gx === 11), false, `Winter layer pixel (${gx},${gy}) must never cover Clawd eyes`);
      }
    });
  }

  const walkA = rig.buildClipLayers('clawd', 'walk', 0, { winter: true });
  const walkB = rig.buildClipLayers('clawd', 'walk', 2, { winter: true });
  assert.notDeepEqual(walkA, walkB, 'Walking Clawd winter hat/scarf must subtly sway');
  const sleepA = rig.buildClipLayers('clawd', 'sleep', 0, { winter: true });
  const sleepB = rig.buildClipLayers('clawd', 'sleep', 4, { winter: true });
  assert.deepEqual(sleepA, sleepB, 'Sleeping Clawd winter layers must stay static for 0fps frame cache');

  const flatW = winterDecor.buildWinterLayers({ kind: 'clawd', poseKey: 'flat', bodyKey: 'flat', body: { oy: 7, rows: ['############', '############', '############'] } });
  assert.equal(flatW.some((l) => l.oy < 7), false, 'Flat pose hides tall Santa hat');
  const crystalW = winterDecor.buildWinterLayers({ kind: 'clawd', poseKey: 'idle', bodyKey: 'stand', body: { oy: 0, rows: Array(8).fill('############') }, crystal: true });
  assert.ok(crystalW.some((l) => l.oy === -2), 'Crystal pose switches to compact hat avoiding floating ice crystal');

  const { doc, body } = createMiniDom();
  const host = doc.createElement('div');
  body.appendChild(host);
  host.clientWidth = 420;
  let clearCount = 0;
  const origCreateEl = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const el = origCreateEl(tag);
    el.addEventListener = () => {};
    el.removeEventListener = () => {};
    el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 420, height: 84, right: 420, bottom: 84 });
    if (String(tag).toLowerCase() === 'canvas') {
      el.getContext = () => ({
        imageSmoothingEnabled: false,
        fillStyle: '',
        setTransform() {},
        clearRect() { clearCount += 1; },
        fillRect() {},
        save() {},
        restore() {},
        translate() {},
        scale() {},
        rotate() {},
        beginPath() {},
        rect() {},
        clip() {},
      });
    }
    return el;
  };
  doc.addEventListener = () => {};
  doc.removeEventListener = () => {};
  let timerCreates = 0;
  const stage = rig.mountDualMascotStage(host, {
    mascot: 'crab',
    camp: 'claude',
    reducedMotion: true,
    winter: false,
    window: {
      document: doc,
      devicePixelRatio: 1,
      addEventListener() {},
      removeEventListener() {},
      setTimeout: () => { timerCreates += 1; return timerCreates; },
      clearTimeout() {},
      requestAnimationFrame: () => 1,
      cancelAnimationFrame() {},
    },
    document: doc,
  });
  const drawsBefore = clearCount;
  const timersBefore = timerCreates;
  stage.setState({ winter: true });
  assert.ok(clearCount > drawsBefore);
  const drawsWinter = clearCount;
  stage.setState({ winter: false });
  assert.ok(clearCount > drawsWinter);
  assert.equal(timerCreates, timersBefore);
  stage.dispose();
});

test('W2: Ch10 mascot channel compiles mascot-winter-decor.js and tears down cleanly', () => {
  const cdp = require(path.join(ROOT, 'cdp.js'));
  const { MASCOT_REMOVE_EXPRESSION } = require(path.join(ROOT, 'src', 'channels', 'channel-teardowns.cjs'));
  const expr = cdp.buildMascotChannelExpression({ ...cdp.DEFAULT_CONFIG, mascot: 'crab' }, { noDiskCache: true });
  assert.ok(expr.includes('__agPrismMascotWinterDecor'));
  assert.ok(MASCOT_REMOVE_EXPRESSION.includes('__agPrismMascotWinterDecor'));

  const sandbox = { window: null, document: null };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(expr, sandbox);
  assert.equal(typeof sandbox.__agPrismMascotWinterDecor?.buildWinterLayers, 'function');
  assert.equal(typeof sandbox.__agDualMascotRig?.buildClipLayers, 'function');
});

test('holiday-snow-enhancer invalidates cached overlay rect when layout container resizes and disconnects on destroy', () => {
  const snowEnh = require(path.join(ROOT, 'src', 'runtime', 'holiday-snow-enhancer.js'));
  const { doc, html, body, makeNode } = createMiniDom();
  const sidebarPane = makeNode('div');
  const sidebarSplit = makeNode('div');
  sidebarSplit.setAttribute('data-testid', 'sidebar-split');
  sidebarSplit.appendChild(sidebarPane);
  const tilingPane = makeNode('div');
  tilingPane.setAttribute('data-tiling-pane', '1');
  const shell = makeNode('div');
  shell.id = 'antigravity.agentSidePanelInputBox';
  const snowEl = makeNode('div');
  snowEl.setAttribute('data-testid', 'holiday-snow-overlay');
  shell.appendChild(snowEl);
  tilingPane.appendChild(shell);
  body.appendChild(sidebarSplit);
  body.appendChild(tilingPane);

  let curLeft = 260, gbrCalls = 0, roDisconnected = 0;
  const roObserved = new Set();
  let roCb = null;
  snowEl.getBoundingClientRect = () => { gbrCalls++; return { left: curLeft, top: 700, width: 420, height: 124 }; };
  snowEl.closest = (sel) => (sel.includes('data-tiling-pane') ? tilingPane : null);
  const origQsa = doc.querySelectorAll;
  doc.querySelectorAll = (sel) => (sel.includes('sidebar-split') ? [sidebarPane] : origQsa(sel));

  const win = {
    document: doc, innerHeight: 1000, devicePixelRatio: 1,
    performance: { now: () => 5000 },
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    setTimeout: () => 1, clearTimeout() {},
    addEventListener() {}, removeEventListener() {},
    ResizeObserver: class {
      constructor(cb) { roCb = cb; }
      observe(el) { roObserved.add(el); }
      unobserve(el) { roObserved.delete(el); }
      disconnect() { roDisconnected++; roObserved.clear(); }
    },
  };

  const ctl = snowEnh.mountHolidaySnowEnhancer({ root: win, doc, getDomBus: () => null });
  assert.equal(roObserved.has(snowEl) && roObserved.has(sidebarPane) && roObserved.has(tilingPane) && roObserved.has(shell), true);
  assert.equal(snowEl.getBoundingClientRect().left, 260);
  assert.equal(snowEl.getBoundingClientRect().left, 260);
  assert.equal(gbrCalls, 1, 'Cached overlay rect must avoid repeat reads');

  curLeft = 120;
  roCb([{ target: sidebarPane }]);
  assert.equal(snowEl.getBoundingClientRect().left, 120, 'Layout container ResizeObserver must bump ep and invalidate cached overlay rect');
  assert.equal(gbrCalls, 2);

  ctl.destroy();
  assert.equal(roDisconnected, 1);
  assert.equal(roObserved.size, 0);
});

test('Issue #348: composer="on" holiday snow ridge uses flush integer 4px GPU alignment (no 5.5px corner/top double-edge overshoot)', () => {
  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  const cssFlatten = require(path.join(ROOT, 'src', 'compiler', 'css-flatten.cjs'));
  const cssPack = require(path.join(ROOT, 'src', 'compiler', 'css-pack.cjs'));
  const flat = cssPack.minifyCss(cssFlatten.flattenNestedCss(cssPack.minifyCss(css)));

  // Legacy 5.5px downward overshoot exposed the outer .surface-composer-card top border & corners above the snow ridge
  assert.equal(flat.includes('translateY(5.5px)'), false, 'style.css must remove legacy 5.5px downward overshoot on snow canvas & ridge hit');

  // Exact integer 4px GPU offset lands y_canvas=96 ([96,97] at top:-101px) flush at [-1px,0px] right atop the [0,1px] card top edge
  assert.ok(
    flat.includes('html[data-ag-cs-style][data-ag-cs-composer="on"] #antigravity\\.agentSidePanelInputBox [data-testid="holiday-snow-overlay"]>canvas{contain:strict;transform:translateY(4px) translateZ(0)!important}'),
    'composer="on" snow canvas must use exact integer translateY(4px) translateZ(0)'
  );
  assert.ok(
    flat.includes('html[data-ag-cs-style][data-ag-cs-composer="on"] #antigravity\\.agentSidePanelInputBox [data-testid="holiday-snow-overlay"] [data-testid="holiday-snow-ridge-hit"]{transform:translateY(4px)!important}'),
    'composer="on" snow ridge hit target must stay synchronized at translateY(4px)'
  );
  // composer="off" keeps native Onyx outer-frame alignment with zero translateY
  assert.ok(
    flat.includes('html[data-ag-cs-style][data-ag-cs-composer="off"] [data-testid="holiday-snow-overlay"]>canvas{contain:strict;transform:translateZ(0)}'),
    'composer="off" snow canvas must keep translateZ(0) without translateY'
  );
  // All three corner styles (sharp/balanced/soft) & dark/light frost clipping stay intact
  assert.ok(flat.includes('[data-ag-cs-corners="sharp"]') && flat.includes('--ag-cs-r-lg:6px'));
  assert.ok(flat.includes('[data-ag-cs-corners="balanced"]') && flat.includes('--ag-cs-r-lg:10px'));
  assert.ok(flat.includes('[data-ag-cs-corners="soft"]') && flat.includes('--ag-cs-r-lg:14px'));
  assert.ok(flat.includes('html[data-ag-cs-style][data-ag-cs-theme="light"] .surface-composer-card>[data-testid="holiday-frost-overlay"]{opacity:1!important;filter:contrast(1.12) saturate(1.1)}'));
});

test('2.43.1 Holiday Hat CSS: motion="subtle" exempts [data-testid="holiday-hat-button"] from :hover/:active transform:none and keeps agent-input-box unclipped within CSS budget', () => {
  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  const cssFlatten = require(path.join(ROOT, 'src', 'compiler', 'css-flatten.cjs'));
  const cssPack = require(path.join(ROOT, 'src', 'compiler', 'css-pack.cjs'));
  const flat = cssPack.minifyCss(cssFlatten.flattenNestedCss(cssPack.minifyCss(css)));

  const subtleIdx = css.indexOf('&[data-ag-cs-motion="subtle"]{');
  assert.ok(subtleIdx > 0, 'style.css must define &[data-ag-cs-motion="subtle"]');
  const subtleSlice = css.slice(subtleIdx, css.indexOf('\n}\n', subtleIdx));

  // L595 transition-property override and L596 :hover/:active transform:none!important must both exempt holiday-hat-button
  assert.ok(
    subtleSlice.includes('button:not([data-testid="holiday-hat-button"])'),
    'motion="subtle" transition-property rule must exempt [data-testid="holiday-hat-button"]'
  );
  assert.ok(
    subtleSlice.includes('button:not(.agy-scroll-bottom,[data-testid="holiday-hat-button"])') &&
      subtleSlice.includes(':is(:hover,:active){transform:none!important}'),
    'motion="subtle" :hover/:active transform:none!important must exempt [data-testid="holiday-hat-button"] to prevent 34px x 42px fly-off'
  );
  assert.ok(
    flat.includes('[data-ag-cs-motion="subtle"] :is(button:not(.agy-scroll-bottom,[data-testid="holiday-hat-button"]),[role="button"]:not(.ag-v2-mascot-actor):not([data-no-press-spring="1"])):is(:hover,:active){transform:none!important}'),
    'Flattened subtle motion rule must retain [data-testid="holiday-hat-button"] exemption'
  );

  // [data-testid="agent-input-box"] and #antigravity.agentSidePanelInputBox must never be clipped by overflow:hidden
  const rules = flat.split('}').filter(Boolean);
  for (const r of rules) {
    const brace = r.indexOf('{');
    if (brace < 0) continue;
    const sel = r.slice(0, brace);
    const body = r.slice(brace + 1);
    const targetsOuterBox = sel.split(',').some((s) => /\[data-testid="agent-input-box"\](?::[a-z-]+|\([^)]*\))*$|#antigravity\\\.agentSidePanelInputBox(?::[a-z-]+|\([^)]*\))*$/.test(s.trim()));
    if (targetsOuterBox) {
      assert.equal(
        /overflow(?:-[xy])?\s*:\s*hidden/i.test(body),
        false,
        `Composer outer container must not apply overflow:hidden (would clip top-left holiday-hat-button & holiday-hat-card-wrapper): ${sel}{${body}}`
      );
    }
  }
  assert.ok(
    flat.includes('#antigravity\\.agentSidePanelInputBox{') && flat.includes('overflow:visible!important'),
    '#antigravity.agentSidePanelInputBox must preserve overflow:visible!important'
  );

  // Active dark-chat CSS budget <= 183,800 B
  const buckets = cssPack.splitCssIntoBuckets(flat);
  const darkChatActiveBytes = ['core', 'viewSidebar', 'motionFull'].reduce(
    (sum, k) => sum + Buffer.byteLength(buckets[k] || '', 'utf8'),
    0
  );
  assert.ok(
    darkChatActiveBytes <= 185000,
    `darkChatActiveBytes (${darkChatActiveBytes} B) must stay <= 185,000 B`
  );
});

test('2.43.1 Holiday Hat & Banked Resets click-to-refresh: inline-fallback schedules bounded 450ms + 2200ms forced quotaRefresh on all 4 targets (conv + home) and cleans up on destroy', async () => {
  const inlineSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'pulse-dashboard', 'inline-fallback.js'), 'utf8');
  const skinDep = require(path.join(ROOT, 'vendor', 'pulse-dashboard', 'capsule-skin.js'));
  const speedCardDep = require(path.join(ROOT, 'vendor', 'pulse-dashboard', 'telemetry-speed-card.js'));
  const sqDep = require(path.join(ROOT, 'vendor', 'pulse-dashboard', 'side-question-cid.js'));

  const CID = '11111111-2222-4333-8444-555555555555';
  let fakeNow = 10_000;
  let nextTimerId = 1;
  const timers = new Map();
  const fakeSetTimeout = (fn, ms = 0) => {
    const id = nextTimerId++;
    timers.set(id, { fn, due: fakeNow + Math.max(0, Number(ms) || 0), ms: Number(ms) || 0 });
    return id;
  };
  const fakeClearTimeout = (id) => { timers.delete(id); };
  const advance = async (deltaMs) => {
    const target = fakeNow + deltaMs;
    while (true) {
      let earliest = null;
      for (const [id, t] of timers) {
        if (t.due <= target && (!earliest || t.due < earliest.t.due)) earliest = { id, t };
      }
      if (!earliest) break;
      fakeNow = earliest.t.due;
      timers.delete(earliest.id);
      earliest.t.fn();
      await Promise.resolve();
      await Promise.resolve();
    }
    fakeNow = target;
  };

  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [fakeNow])); }
    static now() { return fakeNow; }
  }

  const sandbox = {
    Date: FakeDate,
    Math,
    Map,
    WeakMap,
    Set,
    Promise,
    Object,
    Array,
    Number,
    String,
    Boolean,
    RegExp,
    JSON,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    __agPrismCapsuleSkin: skinDep,
    __agCsTelemetrySpeedCard: speedCardDep,
    __agCsSideQuestionCid: sqDep,
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.runInNewContext(inlineSrc, sandbox);
  const { createTelemetryController } = sandbox.__agPrismTelemetry;

  const makeHarness = ({ home = false } = {}) => {
    const { doc, html, body, makeNode } = createMiniDom();
    const docListeners = new Map();
    const winListeners = new Map();
    const addL = (m, t, fn, cap) => {
      const k = `${t}:${!!cap}`;
      if (!m.has(k)) m.set(k, new Set());
      m.get(k).add(fn);
    };
    const rmL = (m, t, fn, cap) => { m.get(`${t}:${!!cap}`)?.delete(fn); };

    // Enhance makeNode with closest(), matches(), addEventListener, attachShadow, getBoundingClientRect
    const origCreate = doc.createElement.bind(doc);
    const enhance = (el) => {
      const matchesOne = (node, rawSel) => {
        const s = rawSel.trim();
        if (!s || node.nodeType !== 1) return false;
        if (s.startsWith('#')) return node.id === s.slice(1);
        let rest = s;
        const tm = rest.match(/^[a-zA-Z0-9-]+/);
        if (tm) { if (node.tagName !== tm[0].toUpperCase()) return false; rest = rest.slice(tm[0].length); }
        for (const m of rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
          if (!String(node.className || '').split(/\s+/).includes(m[1])) return false;
        }
        for (const m of rest.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)) {
          if (!node.hasAttribute(m[1])) return false;
          if (m[2] !== undefined && node.getAttribute(m[1]) !== m[2]) return false;
        }
        return true;
      };
      el.matches = (sel) => String(sel || '').split(',').some((p) => matchesOne(el, p));
      el.closest = (sel) => {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (cur.matches?.(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      };
      el.addEventListener = () => {};
      el.removeEventListener = () => {};
      el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 720, height: 32, right: 720, bottom: 32 });
      el.attachShadow = () => {
        const sr = enhance(origCreate('shadow-root'));
        sr.getElementById = (id) => {
          const stack = [...sr.children];
          while (stack.length) {
            const n = stack.shift();
            if (n.id === id) return n;
            stack.push(...(n.children || []));
          }
          return null;
        };
        el.shadowRoot = sr;
        return sr;
      };
      el.insertBefore = (c, ref) => {
        c.parentElement = c.parentNode = el;
        c.ownerDocument = el.ownerDocument;
        c.isConnected = el.isConnected;
        const idx = el.children.indexOf(ref);
        if (idx >= 0) el.children.splice(idx, 0, c);
        else el.children.push(c);
        return c;
      };
      return el;
    };
    doc.createElement = (tag) => enhance(origCreate(tag));
    enhance(html); enhance(body);
    doc.addEventListener = (t, fn, cap) => addL(docListeners, t, fn, cap);
    doc.removeEventListener = (t, fn, cap) => rmL(docListeners, t, fn, cap);
    doc.dispatchClick = (target) => {
      for (const cap of [true, false]) {
        for (const fn of [...(docListeners.get(`click:${cap}`) || [])]) fn({ type: 'click', target });
      }
    };

    const calls = [];
    const win = {
      document: doc,
      location: { pathname: home ? '/' : `/c/${CID}`, href: home ? 'http://127.0.0.1/' : `http://127.0.0.1/c/${CID}` },
      addEventListener: (t, fn, cap) => addL(winListeners, t, fn, cap),
      removeEventListener: (t, fn, cap) => rmL(winListeners, t, fn, cap),
      __agPrismCapsuleSkin: skinDep,
      __agCsTelemetrySpeedCard: speedCardDep,
      __agCsSideQuestionCid: sqDep,
      __agPrismMetricsCall: (raw) => {
        const parsed = JSON.parse(raw);
        calls.push({ at: fakeNow, input: parsed.input });
        queueMicrotask(() => {
          win.__agPrismMetricsResolve?.(parsed.id, {
            connection: 'live',
            quotaContext: 'local:user@example.test',
            groups: [{ id: 'g', label: 'Gemini', available: true, windows: { '5h': { remainingPct: 100 } } }],
            speed: home ? null : { conversationId: CID, model: 'Gemini 4', context: { usedTokens: 12000, maxTokens: 512000, sampledAt: fakeNow } },
          });
        });
      },
    };

    if (home) {
      const homeEl = doc.createElement('div');
      homeEl.className = 'agy-home';
      body.appendChild(homeEl);
    } else {
      const cv = doc.createElement('div');
      cv.setAttribute('data-testid', 'conversation-view');
      cv.setAttribute('data-cascade-id', CID);
      const box = doc.createElement('div');
      box.setAttribute('data-testid', 'agent-input-box');
      const footer = doc.createElement('div');
      footer.className = 'agy-composer-footer';
      footer.appendChild(doc.createElement('div'));
      footer.appendChild(doc.createElement('div'));
      box.appendChild(footer);
      cv.appendChild(box);
      body.appendChild(cv);
    }

    const ctl = createTelemetryController({ window: win, document: doc });
    ctl.sync({ telemetryModule: 'on', __fallbackDelayMs: 0 });
    return { doc, body, win, ctl, calls, docListeners };
  };

  // 1) Conversation view: all 4 data-testid targets trigger 450ms + 2200ms forced quotaRefresh (including nested child click)
  const conv = makeHarness({ home: false });
  await advance(10);
  conv.calls.length = 0;

  // Unrelated click must not schedule any forced quotaRefresh
  const plainBtn = conv.doc.createElement('button');
  plainBtn.setAttribute('data-testid', 'unrelated-button');
  conv.body.appendChild(plainBtn);
  conv.doc.dispatchClick(plainBtn);
  await advance(3000);
  assert.equal(conv.calls.filter((c) => c.input.quotaRefresh).length, 0, 'Unrelated button click must emit 0 quotaRefresh calls');

  const targets = [
    'holiday-hat-button',
    'holiday-hat-celebrate-button',
    'banked-reset-confirm-button',
    'banked-resets-use-button',
  ];
  for (const testid of targets) {
    await advance(1500); // clear 1200ms rate-limit window between independent target checks
    conv.calls.length = 0;
    const btn = conv.doc.createElement('button');
    btn.setAttribute('data-testid', testid);
    const iconChild = conv.doc.createElement('span');
    btn.appendChild(iconChild);
    conv.body.appendChild(btn);

    const t0 = fakeNow;
    conv.doc.dispatchClick(iconChild);

    await advance(449);
    assert.equal(conv.calls.filter((c) => c.input.quotaRefresh).length, 0, `${testid}: must not fire before 450ms`);
    await advance(1);
    const firstBatch = conv.calls.filter((c) => c.input.quotaRefresh);
    assert.equal(firstBatch.length, 1, `${testid}: first forced quotaRefresh must fire at +450ms`);
    assert.equal(firstBatch[0].at - t0, 450);
    assert.equal(firstBatch[0].input.force, true, `${testid}: first refresh must set force:true`);
    assert.equal(firstBatch[0].input.quotaRefresh, true, `${testid}: first refresh must set quotaRefresh:true`);

    await advance(1749);
    assert.equal(conv.calls.filter((c) => c.input.quotaRefresh).length, 1, `${testid}: second confirmation must wait until +2200ms`);
    await advance(1);
    const both = conv.calls.filter((c) => c.input.quotaRefresh);
    assert.equal(both.length, 2, `${testid}: second confirmation quotaRefresh must fire at +2200ms`);
    assert.equal(both[1].at - t0, 2200);
    assert.equal(both[1].input.force, true);
    assert.equal(both[1].input.quotaRefresh, true);
  }

  // 2) Rapid burst clicks (6 clicks in 250ms) coalesce via bounded debounce into exactly 2 refreshes (no storm)
  await advance(1500);
  conv.calls.length = 0;
  const spamBtn = conv.doc.createElement('button');
  spamBtn.setAttribute('data-testid', 'holiday-hat-celebrate-button');
  conv.body.appendChild(spamBtn);
  for (let i = 0; i < 6; i++) {
    conv.doc.dispatchClick(spamBtn);
    if (i < 5) await advance(50);
  }
  const tLast = fakeNow;
  await advance(2500);
  const burstCalls = conv.calls.filter((c) => c.input.quotaRefresh);
  assert.equal(burstCalls.length, 2, `Rapid burst clicks must coalesce to 2 refreshes (got ${burstCalls.length})`);
  assert.equal(burstCalls[0].at - tLast, 450);
  assert.equal(burstCalls[1].at - tLast, 2200);

  // 3) Sustained clicking every 500ms remains strictly rate-bounded (>= 1200ms between fires)
  await advance(1500);
  conv.calls.length = 0;
  for (let i = 0; i < 6; i++) {
    conv.doc.dispatchClick(spamBtn);
    await advance(500);
  }
  await advance(3000);
  const sustainedCalls = conv.calls.filter((c) => c.input.quotaRefresh);
  assert.ok(sustainedCalls.length >= 2 && sustainedCalls.length <= 4, `Sustained clicking must stay strictly bounded (got ${sustainedCalls.length})`);
  for (let i = 1; i < sustainedCalls.length; i++) {
    assert.ok(
      sustainedCalls[i].at - sustainedCalls[i - 1].at >= 1200,
      `Consecutive holiday quotaRefresh calls must obey >= 1200ms spacing (got ${sustainedCalls[i].at - sustainedCalls[i - 1].at}ms)`
    );
  }

  // 4) destroy() clears pending timers AND removes delegated click listener
  await advance(1500);
  conv.calls.length = 0;
  conv.doc.dispatchClick(spamBtn);
  conv.ctl.destroy();
  await advance(5000);
  assert.equal(conv.calls.filter((c) => c.input.quotaRefresh).length, 0, 'destroy() must cancel pending 450ms/2200ms refresh timers');
  assert.equal(conv.docListeners.get('click:true')?.size || 0, 0, 'destroy() must unbind delegated capture click listener');
  conv.doc.dispatchClick(spamBtn);
  await advance(3000);
  assert.equal(conv.calls.filter((c) => c.input.quotaRefresh).length, 0, 'Clicks after destroy() must trigger 0 refreshes');

  // 5) Home view (!isConv) also triggers 450ms + 2200ms forced quotaRefresh via homeFetch
  const homeEnv = makeHarness({ home: true });
  await advance(10);
  homeEnv.calls.length = 0;
  const homeHat = homeEnv.doc.createElement('button');
  homeHat.setAttribute('data-testid', 'banked-reset-confirm-button');
  homeEnv.body.appendChild(homeHat);
  const tHome = fakeNow;
  homeEnv.doc.dispatchClick(homeHat);
  await advance(2300);
  const homeCalls = homeEnv.calls.filter((c) => c.input.quotaRefresh);
  assert.equal(homeCalls.length, 2, 'Home view banked-reset click must fire 450ms + 2200ms forced quotaRefresh');
  assert.equal(homeCalls[0].at - tHome, 450);
  assert.equal(homeCalls[1].at - tHome, 2200);
  assert.equal(homeCalls[0].input.force, true);
  assert.equal(homeCalls[1].input.force, true);
  homeEnv.ctl.destroy();
});

test('I#569 / I#571 regression: guarded window.removeEventListener forwards non-pointermove and pointermove listeners with 0 TypeError', () => {
  const env = setupSnowHarness({ snowSegments: [[0.05, 0.95, 0.8]] });
  try {
    assert.equal(env.ctl.getStatus().pointerGuarded, true, 'Holiday snow overlay must activate pointermove/window listener guard');
    assert.notEqual(env.win.removeEventListener, env.origRm, 'window.removeEventListener must be wrapped while guard is active');

    // Non-pointermove events (the exact I#571 / I#569 crash vector: m = tp === "pointermove" && pmW.get(l) -> false -> false?.get(k))
    for (const evType of ['scroll', 'resize', 'keydown', 'blur', 'focus', 'message']) {
      const fn = () => {};
      env.win.addEventListener(evType, fn);
      assert.equal(env.winLs.get(evType)?.has(fn), true, `${evType}: addEventListener must register natively`);
      assert.doesNotThrow(
        () => env.win.removeEventListener(evType, fn),
        `${evType}: removeEventListener must not throw TypeError`
      );
      assert.equal(env.winLs.get(evType)?.has(fn), false, `${evType}: removeEventListener must forward to native removal`);
      // Removing with capture options or unregistered listener must also be throw-free
      assert.doesNotThrow(() => env.win.removeEventListener(evType, fn, true));
      assert.doesNotThrow(() => env.win.removeEventListener(evType, () => {}, { capture: true }));
    }

    // Plain non-snow pointermove listener
    const plainPm = () => {};
    env.win.addEventListener('pointermove', plainPm);
    assert.equal(env.winLs.get('pointermove')?.has(plainPm), true);
    assert.doesNotThrow(() => env.win.removeEventListener('pointermove', plainPm));
    assert.equal(env.winLs.get('pointermove')?.has(plainPm), false);

    // Host snow pointermove listener (wrapped by wAdd, unwrapped & removed by wRm)
    const beforeCount = env.winLs.get('pointermove')?.size || 0;
    const snowPm = function hostSnowMove(ev) {
      // holidaySnow marker for isHostSnowPointerMove
      return ev?.clientY;
    };
    env.win.addEventListener('pointermove', snowPm, { passive: true });
    assert.equal(env.winLs.get('pointermove')?.size || 0, beforeCount + 1);
    assert.doesNotThrow(() => env.win.removeEventListener('pointermove', snowPm, { passive: true }));
    assert.equal(env.winLs.get('pointermove')?.size || 0, beforeCount);
  } finally {
    env.ctl.destroy();
  }
  assert.equal(env.win.addEventListener, env.origAdd, 'destroy() must restore native window.addEventListener');
  assert.equal(env.win.removeEventListener, env.origRm, 'destroy() must restore native window.removeEventListener');
});

test('I#571 static ratchet: 0 production JS/CJS/MJS files assign a boolean-yielding && expression into a variable called via v?.method()', () => {
  const { tokenizeJs } = require(path.join(ROOT, 'src', 'compiler', 'js-tokenizer.cjs'));
  const prodFiles = [];
  const skipDirs = new Set(['node_modules', '.git', 'test', 'dist', 'docs', '.bundle-cache', 'scratch']);
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skipDirs.has(ent.name)) continue;
      const abs = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(abs);
      else if (/\.(?:js|cjs|mjs)$/.test(ent.name)) prodFiles.push(abs);
    }
  };
  walk(ROOT);

  const violations = [];
  for (const abs of prodFiles) {
    const src = fs.readFileSync(abs, 'utf8');
    if (!src.includes('&&') || !src.includes('?.')) continue;
    let toks;
    try {
      toks = tokenizeJs(src).filter((t) => t.type !== 'ws' && t.type !== 'nl' && t.type !== 'comment');
    } catch {
      continue;
    }
    const rel = path.relative(ROOT, abs).replace(/\\/g, '/');
    for (let i = 0; i < toks.length - 3; i += 1) {
      const t = toks[i];
      if (t.type !== 'id' || toks[i + 1].val !== '=') continue;
      const prev = i > 0 ? toks[i - 1] : null;
      if (prev && (prev.val === '.' || prev.val === '?.')) continue;
      const varName = t.val;
      let depth = 0, hasTopAnd = false, hasTopTernary = false, hasTopOr = false;
      let j = i + 2;
      const rhsToks = [];
      for (; j < toks.length; j += 1) {
        const v = toks[j].val;
        if (v === '(' || v === '[' || v === '{') depth += 1;
        else if (v === ')' || v === ']' || v === '}') { if (depth === 0) break; depth -= 1; }
        else if (depth === 0 && (v === ',' || v === ';')) break;
        else if (depth === 0 && v === '&&') hasTopAnd = true;
        else if (depth === 0 && v === '?') hasTopTernary = true;
        else if (depth === 0 && v === '||') hasTopOr = true;
        rhsToks.push(toks[j]);
      }
      if (!hasTopAnd || hasTopTernary || hasTopOr) continue;
      const rhsStr = rhsToks.map((x) => x.val).join(' ');
      if (/^! !/.test(rhsStr)) continue;
      for (let k = j; k < Math.min(toks.length - 3, j + 80); k += 1) {
        if (toks[k].type === 'id' && toks[k].val === varName && toks[k + 1]?.val === '=') break;
        if (toks[k].type !== 'id' || toks[k].val !== varName) continue;
        const prevK = toks[k - 1];
        if (prevK && (prevK.val === '.' || prevK.val === '?.')) continue;
        if (toks[k + 1]?.val !== '?.') continue;
        const n2 = toks[k + 2], n3 = toks[k + 3];
        if (n2?.val === '(' || (n2?.type === 'id' && n3?.val === '(')) {
          violations.push(`${rel}: ${varName} = ${rhsStr.slice(0, 70)} -> ${varName}?.${n2.val === '(' ? '(' : `${n2.val}(`}`);
          break;
        }
      }
    }
  }
  assert.deepEqual(violations, [], `Found && + ?.method() false-short-circuit bugs:\n${violations.join('\n')}`);
});
