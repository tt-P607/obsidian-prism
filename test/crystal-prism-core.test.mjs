import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const crystalCore = require('../crystal-prism-core.js');

test('crystal-prism-core computeProximityFactor enforces small 105px reaction radius and smooth falloff', () => {
  assert.equal(crystalCore.PROXIMITY_RADIUS_PX, 105);
  assert.ok(crystalCore.PROXIMITY_RADIUS_PX < 220, 'Crystal prism radius must be much smaller than input box 220px');

  const w = 248;
  const h = 28;

  // Inside the capsule -> 1.0
  assert.equal(crystalCore.computeProximityFactor(124, 14, w, h), 1);

  // Far away -> 0.0
  assert.equal(crystalCore.computeProximityFactor(124, 300, w, h), 0);
  assert.equal(crystalCore.computeProximityFactor(-9999, -9999, w, h), 0);

  // Mid-range 60px outside top edge (< 105px) -> strictly in (0, 1) and monotonic
  const f60 = crystalCore.computeProximityFactor(124, -60, w, h);
  const f30 = crystalCore.computeProximityFactor(124, -30, w, h);
  assert.ok(f60 > 0 && f60 < 1, `Expected 60px distance proximity in (0,1), got ${f60}`);
  assert.ok(f30 > f60 && f30 < 1, `Expected 30px proximity (${f30}) > 60px (${f60})`);
});

test('crystal-prism-core evaluateDeterministicGlints emits sparse stochastic sparkles and respects reduceMotion', () => {
  const reduced = crystalCore.evaluateDeterministicGlints(12.34, true);
  const reducedLater = crystalCore.evaluateDeterministicGlints(45.67, true);
  assert.deepEqual(reduced, reducedLater, 'reduceMotion glints must stay static over time');

  let activeSlotsPeak = 0;
  for (let i = 0; i < 60; i++) {
    const glints = crystalCore.evaluateDeterministicGlints(i * 0.25, false);
    assert.equal(glints.length, 4);
    const activeCount = glints.filter((g) => g.intensity > 0.15).length;
    if (activeCount > activeSlotsPeak) activeSlotsPeak = activeCount;
    assert.ok(activeCount <= 3, `Glints should stay sparse, not uniform sweep (${activeCount} active at step ${i})`);
  }
  assert.ok(activeSlotsPeak >= 1, 'Expected at least 1 pinpoint crystal glint over 15s window');
});

test('crystal-prism-core mountCrystalPrismBar renders zero-copy single WebGL2 pass with shader-etched lock and skips idle frames', () => {
  const prevDoc = globalThis.document;
  let extraCanvasesCreated = 0;
  let glDraws = 0;
  let twoDContextCalls = 0;
  const shaderSources = [];
  const uniforms = new Map();

  globalThis.document = {
    createElement() {
      extraCanvasesCreated++;
      throw new Error('Must not allocate offscreen glCanvas for cross-context blit');
    },
  };

  const mockGl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88e4,
    FLOAT: 0x1406,
    COLOR_BUFFER_BIT: 0x4000,
    TRIANGLE_STRIP: 0x0005,
    createShader(type) { return { type, source: '' }; },
    shaderSource(sh, src) { sh.source = src; shaderSources.push(src); },
    compileShader() {},
    getShaderParameter() { return true; },
    getShaderInfoLog() { return ''; },
    deleteShader() {},
    createProgram() { return { id: 'crystal-prog' }; },
    attachShader() {},
    linkProgram() {},
    getProgramParameter() { return true; },
    getProgramInfoLog() { return ''; },
    deleteProgram() {},
    createBuffer() { return { id: 'quad-buf' }; },
    bindBuffer() {},
    bufferData() {},
    deleteBuffer() {},
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    getUniformLocation(_p, name) { return { name }; },
    viewport() {},
    clearColor() {},
    clear() {},
    useProgram() {},
    uniform1f(loc, v) { if (loc) uniforms.set(loc.name, v); },
    uniform2f(loc, x, y) { if (loc) uniforms.set(loc.name, [x, y]); },
    uniform4f(loc, a, b, c, d) { if (loc) uniforms.set(loc.name, [a, b, c, d]); },
    drawArrays() { glDraws++; },
    getExtension() { return { loseContext() {} }; },
  };

  const canvas = {
    width: 0,
    height: 0,
    getBoundingClientRect() {
      return { left: 100, top: 200, width: 248, height: 28 };
    },
    addEventListener() {},
    removeEventListener() {},
    getContext(type) {
      if (type === 'webgl2') return mockGl;
      if (type === '2d') {
        twoDContextCalls++;
        return null;
      }
      return null;
    },
  };

  try {
    const bar = crystalCore.mountCrystalPrismBar(canvas, {
      reduceMotion: false,
      getState: () => ({ isDark: true, prismStrength: 1 }),
    });
    assert.ok(bar);
    assert.equal(extraCanvasesCreated, 0, 'Zero offscreen canvases should be created');
    assert.equal(twoDContextCalls, 0, '2D context must not be requested when WebGL2 succeeds');

    const fsSrc = shaderSources.find((s) => s.includes('etchedLockMask'));
    assert.ok(fsSrc, 'WebGL2 fragment shader must embed etchedLockMask SDF');

    // Initial step renders base crystal frame
    assert.equal(bar.step(0.016), true);
    assert.equal(glDraws, 1);

    // Advance across 300 steps at 300Hz (1.0s) with pointer far away -> skips >85% of GPU draws via empty-glint & ~30fps glint cap
    for (let i = 0; i < 300; i++) {
      bar.step(1 / 300);
    }
    const dbgIdle = bar.getDebugState();
    assert.equal(dbgIdle.rendererMode, 'webgl2');
    assert.equal(dbgIdle.zeroCopy, true);
    assert.ok(dbgIdle.skippedCount >= 260, `Expected >=260 skipped frames out of 300 on 300Hz idle bar, got ${dbgIdle.skippedCount}`);

    // Moving pointer near capsule wakes dispersion draws immediately
    const drawsBeforeHover = glDraws;
    bar.setPointerClient(220, 214);
    assert.equal(bar.step(0.016), true);
    assert.equal(glDraws, drawsBeforeHover + 1);
    assert.equal(bar.isIdle(), false);

    // Optical wake sweep forces draw even after pointer leaves
    bar.setPointerClient(-9999, -9999);
    for (let i = 0; i < 40; i++) bar.step(0.05);
    bar.wake();
    assert.equal(bar.getDebugState().waking, true);
    const drawsBeforeWakeStep = glDraws;
    assert.equal(bar.step(0.05), true);
    assert.equal(glDraws, drawsBeforeWakeStep + 1);

    bar.dispose();
  } finally {
    globalThis.document = prevDoc;
  }
});

test('crystal-prism-core 2D fallback with reduceMotion draws once and skips 100% of subsequent static frames', () => {
  let clears = 0;
  const ctx2d = {
    save() {},
    restore() {},
    beginPath() {},
    roundRect() {},
    clip() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    fillRect() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() {},
    stroke() {},
    arc() {},
    setTransform() {},
    clearRect() { clears++; },
  };
  const canvas = {
    width: 0,
    height: 0,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 220, height: 28 }),
    getContext: (type) => (type === '2d' ? ctx2d : null),
  };

  const bar = crystalCore.mountCrystalPrismBar(canvas, {
    reduceMotion: true,
    force2D: true,
    getState: () => ({ isDark: false, prismStrength: 1 }),
  });
  assert.equal(bar.step(0.016), true);
  assert.equal(clears, 1);
  assert.equal(bar.isIdle(), true);

  for (let i = 0; i < 20; i++) {
    assert.equal(bar.step(0.016), false);
  }
  assert.equal(clears, 1, 'Static reduced-motion bar must draw 0 extra frames');
  assert.equal(bar.getDebugState().skippedCount, 20);
  bar.dispose();
});

test('crystal-prism-core & model-glyph-crystal honor accentTone (mono/cobalt/iris/amber/warm), ambientIntensity=0 0fps sleep, and dynamic motionLevel', () => {
  const modelGlyphMod = require('../model-glyph-crystal.js');
  assert.equal(crystalCore.resolveCrystalAccentCode('mono'), 5);
  assert.equal(crystalCore.resolveCrystalAccentCode('amber'), 4);
  assert.equal(crystalCore.resolveCrystalAccentCode('iris'), 3);
  assert.equal(crystalCore.resolveCrystalAccentCode('cobalt'), 2);
  assert.equal(crystalCore.resolveCrystalAccentCode('warm'), 1);
  assert.equal(crystalCore.resolveCrystalAccentCode('follow'), 0);

  let accent = 'mono';
  let ambient = 1;
  const fillStyles = [];
  const ctx2d = {
    globalAlpha: 1,
    set fillStyle(v) { fillStyles.push(String(v)); },
    get fillStyle() { return '#000'; },
    strokeStyle: '#000',
    lineWidth: 1,
    save() {},
    restore() {},
    beginPath() {},
    roundRect() {},
    clip() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    fillRect() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() {},
    stroke() {},
    arc() {},
    setTransform() {},
    clearRect() {},
  };
  const canvas = {
    width: 0,
    height: 0,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 220, height: 28 }),
    getContext: (type) => (type === '2d' ? ctx2d : null),
  };

  const bar = crystalCore.mountCrystalPrismBar(canvas, {
    reduceMotion: false,
    force2D: true,
    getState: () => ({ isDark: true, prismStrength: 1, accentTone: accent, ambientIntensity: ambient }),
  });
  bar.setPointerClient(110, 14);
  assert.equal(bar.step(0.05), true);
  assert.equal(bar.getDebugState().accentCode, 5);
  assert.equal(bar.getDebugState().dispersionActive, false, 'mono accent must disable 4-color dispersion');
  assert.ok(!fillStyles.includes('#ea4335') && !fillStyles.includes('#d96570'), 'mono fallback must not paint coral/red spectrum');

  // Switch ambientIntensity -> 0: immediately converges to 0fps idle and suppresses subsequent draws
  ambient = 0;
  assert.equal(bar.step(0.016), true, 'Transition to ambient=0 redraws clean static crystal');
  assert.equal(bar.isIdle(), true, 'ambient=0 must report idle immediately');
  for (let i = 0; i < 15; i++) {
    assert.equal(bar.step(0.016), false, 'ambient=0 must skip 100% of subsequent animation steps');
  }

  // Dynamic setReduceMotion toggle
  ambient = 1;
  accent = 'iris';
  bar.setReduceMotion(true);
  assert.equal(bar.step(0.016), true);
  assert.equal(bar.getDebugState().accentCode, 3);
  assert.equal(bar.getDebugState().reduceMotion, true);
  assert.equal(bar.isIdle(), true);
  bar.dispose();

  // Verify model-glyph-crystal monochrome SVG switch on data-ag-cs-accent="mono"
  const prevDoc = globalThis.document;
  const htmlAttrs = new Map([['data-ag-cs-accent', 'follow'], ['data-ag-cs-ambient', '1']]);
  globalThis.document = {
    hidden: false,
    documentElement: {
      getAttribute: (k) => (htmlAttrs.has(k) ? htmlAttrs.get(k) : null),
    },
    createElement(tag) {
      const attrs = new Map();
      const children = [];
      return {
        tagName: tag.toUpperCase(),
        className: '',
        innerHTML: '',
        style: { setProperty() {} },
        children,
        get firstChild() { return children[0] || null; },
        get firstElementChild() { return children[0] || null; },
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
        hasAttribute(k) { return attrs.has(k); },
        removeAttribute(k) { attrs.delete(k); },
        insertBefore(n) { children.unshift(n); return n; },
        appendChild(n) { children.push(n); return n; },
        querySelector(sel) {
          if (sel === '.ag-cs-model-glyph') return children.find((c) => c.className.includes('ag-cs-model-glyph')) || null;
          return null;
        },
        querySelectorAll() { return []; },
        classList: { contains: (c) => false, remove() {}, add() {} },
      };
    },
  };
  try {
    const ctl = modelGlyphMod.createModelGlyphCrystalController({
      animatedIcons: null,
      crystalPrismCore: crystalCore,
      isDestroyed: () => false,
      isComposerRestyleEnabled: () => true,
      isZh: () => true,
      isDarkTheme: () => true,
      motionReduced: () => false,
      getMinFrameGapMs: () => 0,
      canMountRealCanvas: () => false,
      getLastPointerPos: () => ({ x: -9999, y: -9999 }),
      setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
    });
    const btn = globalThis.document.createElement('button');
    btn.setAttribute('aria-label', 'Antigravity Orchestrator');
    const info = ctl.syncModelGlyphOnButton(btn);
    assert.equal(btn.querySelector('.ag-cs-model-glyph'), null, 'Legacy trigger glyph injection must stay retired');
    assert.equal(info.brand, 'antigravity');
    assert.equal(info.tier, 'auto');
    assert.ok(ctl.buildBrandMarkSvg('antigravity', 13, 'auto', false).includes('fill="#669DF6"'), 'Default Orchestrator spark uses accent fill');

    htmlAttrs.set('data-ag-cs-accent', 'mono');
    assert.ok(ctl.buildBrandMarkSvg('antigravity', 13, 'auto', false).includes('fill="currentColor"'), 'mono accent switches Orchestrator spark to monochrome currentColor');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('syncModelSelectorPanel mounts Orchestrator crystal bar when composerRestyle is false while keeping row glyphs gated', () => {
  const modelGlyphMod = require('../model-glyph-crystal.js');
  const prevDoc = globalThis.document;
  const htmlAttrs = new Map([
    ['data-ag-cs-accent', 'follow'],
    ['data-ag-cs-ambient', '1'],
    ['data-ag-cs-effort-slider', 'auto'],
  ]);

  function makeFakeEl(tag, initialAttrs = {}, initialClasses = [], text = '') {
    const attrs = new Map(Object.entries(initialAttrs));
    const classes = new Set(initialClasses);
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      isConnected: true,
      parentElement: null,
      children,
      textContent: text,
      style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' },
      get className() { return Array.from(classes).join(' '); },
      set className(val) {
        classes.clear();
        for (const c of String(val || '').split(/\s+/).filter(Boolean)) classes.add(c);
      },
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        contains: (c) => classes.has(c),
      },
      get firstChild() { return children[0] || null; },
      get firstElementChild() { return children[0] || null; },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(n) {
        if (n.parentElement && n.parentElement !== el) n.parentElement.removeChild?.(n);
        n.parentElement = el;
        children.push(n);
        return n;
      },
      insertBefore(n, ref) {
        if (n.parentElement && n.parentElement !== el) n.parentElement.removeChild?.(n);
        n.parentElement = el;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, n);
        else children.unshift(n);
        return n;
      },
      removeChild(n) {
        const idx = children.indexOf(n);
        if (idx >= 0) {
          children.splice(idx, 1);
          n.parentElement = null;
        }
      },
      remove() {
        el.parentElement?.removeChild?.(el);
        el.isConnected = false;
      },
      addEventListener() {},
      removeEventListener() {},
      closest(sel) {
        const parts = sel.split(',').map((s) => s.trim()).filter(Boolean);
        for (let cur = el; cur; cur = cur.parentElement) {
          if (parts.some((p) => matchesSimple(cur, p))) return cur;
        }
        return null;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const parts = sel.split(',').map((s) => s.trim()).filter(Boolean);
        const out = [];
        const walk = (node) => {
          for (const ch of node.children) {
            if (parts.some((p) => matchesSimple(ch, p))) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
    };
    return el;
  }

  function matchesSimple(el, sel) {
    if (!el || !sel) return false;
    if (sel === 'button') return el.tagName === 'BUTTON';
    if (sel === '[role="menuitem"]' || sel === '[role="option"]') {
      return `[role="${el.getAttribute('role')}"]` === sel;
    }
    if (sel === '.ces-ag-section') return el.classList.contains('ces-ag-section');
    if (sel === '.ces-track') return el.classList.contains('ces-track');
    if (sel === '.ces-knob') return el.classList.contains('ces-knob');
    if (sel === '.agy-overlay') return el.classList.contains('agy-overlay');
    if (sel === '.ag-cs-orch-track') return el.classList.contains('ag-cs-orch-track');
    if (sel === '.ag-cs-model-glyph' || sel === '.ag-cs-panel-row-glyph') {
      return el.classList.contains(sel.slice(1));
    }
    if (sel === '[data-ag-cs-model-overlay]') return el.hasAttribute('data-ag-cs-model-overlay');
    if (sel === '[data-testid="model-selector-panel"]') return el.getAttribute('data-testid') === 'model-selector-panel';
    if (sel === '[data-testid="orchestrator-effort-bar"]') return el.getAttribute('data-testid') === 'orchestrator-effort-bar';
    if (sel === '[data-ces-model-selected="true"]') return el.getAttribute('data-ces-model-selected') === 'true';
    if (sel === 'canvas[data-orch-crystal-canvas="true"]') {
      return el.tagName === 'CANVAS' && el.getAttribute('data-orch-crystal-canvas') === 'true';
    }
    if (sel === '.ces-ag-effort-row:not([data-testid="orchestrator-effort-bar"])') {
      return el.classList.contains('ces-ag-effort-row') && el.getAttribute('data-testid') !== 'orchestrator-effort-bar';
    }
    if (sel === '.ces-ag-effort-row[data-ag-orch-p]') {
      return el.classList.contains('ces-ag-effort-row') && el.hasAttribute('data-ag-orch-p');
    }
    return false;
  }

  const root = makeFakeEl('html');
  root.setAttribute = (k, v) => htmlAttrs.set(k, String(v));
  root.getAttribute = (k) => (htmlAttrs.has(k) ? htmlAttrs.get(k) : null);
  root.hasAttribute = (k) => htmlAttrs.has(k);
  root.removeAttribute = (k) => htmlAttrs.delete(k);

  const overlay = makeFakeEl('div', {}, ['agy-overlay']);
  const panel = makeFakeEl('div', { 'data-testid': 'model-selector-panel', 'data-ces-orch-tunable': 'true' });
  const orchRow = makeFakeEl('div', {
    role: 'menuitem',
    'data-testid': 'model-selector-orchestrator',
    'data-ces-model-selected': 'true',
  }, [], 'Orchestrator Gemini 4 Neon');
  const section = makeFakeEl('div', {}, ['ces-ag-section']);
  const effortRow = makeFakeEl('div', {}, ['ces-ag-effort-row']);
  const track = makeFakeEl('div', {}, ['ces-track']);
  const knob = makeFakeEl('div', {}, ['ces-knob']);
  track.appendChild(knob);
  effortRow.appendChild(track);
  section.appendChild(effortRow);
  panel.appendChild(orchRow);
  panel.appendChild(section);
  overlay.appendChild(panel);
  root.appendChild(overlay);

  globalThis.document = {
    hidden: false,
    documentElement: root,
    createElement: (tag) => makeFakeEl(tag),
    querySelector: (sel) => root.querySelector(sel),
    querySelectorAll: (sel) => root.querySelectorAll(sel),
  };

  try {
    let composerRestyle = true;
    const ctl = modelGlyphMod.createModelGlyphCrystalController({
      animatedIcons: null,
      crystalPrismCore: crystalCore,
      isDestroyed: () => false,
      isComposerRestyleEnabled: () => composerRestyle,
      isZh: () => true,
      isDarkTheme: () => true,
      motionReduced: () => false,
      getMinFrameGapMs: () => 0,
      canMountRealCanvas: () => false,
      getLastPointerPos: () => ({ x: -9999, y: -9999 }),
      setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
    });

    // When composerRestyle is enabled, crystal bar mounts while retired panel row glyphs stay absent
    ctl.syncModelSelectorPanel({ isOrchestrator: true, tier: 'high' });
    assert.equal(orchRow.querySelector('.ag-cs-panel-row-glyph'), null, 'Legacy panel row glyph must stay retired in 2.38.0+');
    assert.equal(effortRow.getAttribute('data-ag-orch-p'), '1');

    // Disabling composerRestyle clears row glyphs while keeping the Orchestrator crystal bar mounted
    composerRestyle = false;
    ctl.syncModelSelectorPanel({ isOrchestrator: true, tier: 'high' });
    assert.equal(orchRow.querySelector('.ag-cs-panel-row-glyph'), null, 'Row glyphs stay disabled and clear when composerRestyle is false');
    assert.equal(effortRow.getAttribute('data-ag-orch-p'), '1', 'Orchestrator slider still receives crystal prism overlay when composerRestyle is false');
    assert.equal(track.classList.contains('ag-cs-orch-track'), true);
    assert.ok(track.querySelector('canvas[data-orch-crystal-canvas="true"]'), 'Crystal prism canvas mounts on Orchestrator slider track');
    assert.equal(ctl.getActiveCrystalTrack(), track);

    // Turning effortSliderModule off tears down the crystal overlay cleanly
    htmlAttrs.set('data-ag-cs-effort-slider', 'off');
    ctl.syncModelSelectorPanel({ isOrchestrator: true, tier: 'high' });
    assert.equal(effortRow.hasAttribute('data-ag-orch-p'), false);
    assert.equal(track.classList.contains('ag-cs-orch-track'), false);
    assert.equal(track.querySelector('canvas[data-orch-crystal-canvas="true"]'), null);
    assert.equal(panel.querySelector('[data-testid="orchestrator-effort-bar"]'), null);
    assert.equal(ctl.getActiveCrystalTrack(), null);

    // Re-enabling effortSliderModule while composerRestyle remains false remounts cleanly, and teardownCrystalMount (destroy) leaves zero residue
    htmlAttrs.set('data-ag-cs-effort-slider', 'auto');
    ctl.syncModelSelectorPanel({ isOrchestrator: true, tier: 'high' });
    assert.equal(orchRow.querySelector('.ag-cs-panel-row-glyph'), null);
    assert.equal(effortRow.getAttribute('data-ag-orch-p'), '1');
    assert.equal(ctl.getActiveCrystalTrack(), track);

    ctl.teardownCrystalMount();
    assert.equal(effortRow.hasAttribute('data-ag-orch-p'), false);
    assert.equal(track.classList.contains('ag-cs-orch-track'), false);
    assert.equal(track.querySelector('canvas[data-orch-crystal-canvas="true"]'), null);
    assert.equal(panel.querySelector('[data-testid="orchestrator-effort-bar"]'), null);
    assert.equal(root.hasAttribute('data-ag-cs-model-menu'), false);
    assert.equal(overlay.hasAttribute('data-ag-cs-model-overlay'), false);
    assert.equal(ctl.getActiveCrystalTrack(), null);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('crystal-prism-core observes layout containers for horizontal translation (preserving cached size) and recalibrates within 0.35s', () => {
  const prevDoc = globalThis.document;
  const prevRo = globalThis.ResizeObserver;
  const roObserved = new Set();
  let roCb = null, roDisconnected = 0, rectLeft = 260, rectCalls = 0;

  const sidebarPane = { nodeType: 1 };
  const tilingPane = { nodeType: 1 };
  const parentEl = { nodeType: 1 };
  globalThis.document = {
    querySelectorAll: (sel) => (sel.includes('sidebar-split') ? [sidebarPane] : []),
  };
  globalThis.ResizeObserver = class {
    constructor(cb) { roCb = cb; }
    observe(el) { roObserved.add(el); }
    disconnect() { roDisconnected++; roObserved.clear(); }
  };

  const uniforms = new Map();
  const mockGl = {
    VERTEX_SHADER: 0x8b31, FRAGMENT_SHADER: 0x8b30, COMPILE_STATUS: 0x8b81, LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892, STATIC_DRAW: 0x88e4, FLOAT: 0x1406, COLOR_BUFFER_BIT: 0x4000, TRIANGLE_STRIP: 0x0005,
    createShader: (type) => ({ type }), shaderSource() {}, compileShader() {},
    getShaderParameter: () => true, getShaderInfoLog: () => '', deleteShader() {},
    createProgram: () => ({}), attachShader() {}, linkProgram() {},
    getProgramParameter: () => true, getProgramInfoLog: () => '', deleteProgram() {},
    createBuffer: () => ({}), bindBuffer() {}, bufferData() {}, deleteBuffer() {},
    enableVertexAttribArray() {}, vertexAttribPointer() {},
    getUniformLocation: (_p, name) => ({ name }),
    viewport() {}, clearColor() {}, clear() {}, useProgram() {},
    uniform1f(loc, v) { if (loc) uniforms.set(loc.name, v); },
    uniform2f(loc, x, y) { if (loc) uniforms.set(loc.name, [x, y]); },
    uniform3f() {},
    uniform4f(loc, a, b, c, d) { if (loc) uniforms.set(loc.name, [a, b, c, d]); },
    drawArrays() {}, getExtension: () => ({ loseContext() {} }),
  };

  const canvas = {
    width: 0, height: 0, parentElement: parentEl,
    closest: (sel) => (sel.includes('data-tiling-pane') ? tilingPane : null),
    getBoundingClientRect: () => { rectCalls++; return { left: rectLeft, top: 200, width: 240, height: 28 }; },
    addEventListener() {}, removeEventListener() {},
    getContext: (t) => (t === 'webgl2' ? mockGl : null),
  };

  try {
    const bar = crystalCore.mountCrystalPrismBar(canvas, { reduceMotion: false, getState: () => ({ isDark: true, prismStrength: 1 }) });
    assert.equal(roObserved.has(canvas) && roObserved.has(sidebarPane) && roObserved.has(tilingPane) && roObserved.has(parentEl), true);
    bar.setPointerClient(380, 214); // localX = 380 - 260 = 120 -> centered u_pointer.x = 0
    bar.step(0.016);
    assert.equal(uniforms.get('u_pointer')[0], 0);

    // Container resize shifts canvas left 260->120 while container contentRect is 900x700 -> must NOT overwrite cached 240x28!
    rectLeft = 120;
    roCb([{ target: sidebarPane, contentRect: { width: 900, height: 700 } }]);
    bar.setPointerClient(300, 214); // localX = 300 - 120 = 180 -> u_pointer.x = 180 - 120 = 60
    bar.step(0.016);
    assert.deepEqual(uniforms.get('u_res'), [240, 28], 'Non-canvas container resize must not overwrite cached canvas width/height');
    assert.equal(uniforms.get('u_pointer')[0], 60, 'Container resize must invalidate hasRect so pointer local x recalibrates to shifted rect.left=120');

    // Unobserved 400ms (>0.35s) stationary recalibration
    rectLeft = 200;
    const rectBefore = rectCalls;
    for (let i = 0; i < 8; i++) bar.step(0.05); // 0.40s > 0.35s
    assert.ok(rectCalls > rectBefore, '>0.35s stationary recalibration must refresh rect');
    assert.equal(uniforms.get('u_pointer')[0], -20, '0.35s recalibration must align u_pointer.x = (300 - 200) - 120 = -20');

    bar.dispose();
    assert.equal(roDisconnected, 1);
    assert.equal(roObserved.size, 0);
  } finally {
    globalThis.document = prevDoc;
    globalThis.ResizeObserver = prevRo;
  }
});

test('Issue #369: Orchestrator slider initial mount invokes _syP() on tunable mount and sizes .ces-knob to 26px', () => {
  const fs = require('node:fs');
  const upstreamSrc = fs.readFileSync(new URL('../vendor/effort-slider/upstream-client.js', import.meta.url), 'utf8');
  const cssSrc = fs.readFileSync(new URL('../style.css', import.meta.url), 'utf8');

  assert.match(
    upstreamSrc,
    /if\s*\(\(didMount \|\| !wasOt\) && activeSection && panel\.getAttribute\(_A_OT\) === "true"\)\s*_syP\(\);/,
    'scan() must invoke _syP() when mounting or entering data-ces-orch-tunable="true" so crystal styling applies immediately'
  );
  assert.match(
    cssSrc,
    /\.ces-ag-effort-row\[data-ag-orch-p\][^\n]*& \.ces-knob\{z-index:5;width:26px!important;height:26px!important;margin:-13px 0 0 -13px!important;/,
    'Orchestrator .ces-knob must be 26px x 26px with -13px centering margin inside the 28px track'
  );
});

test('Orchestrator crystal bar stays visible under ambient=0 and tracks --ces-fill mutations while idle', () => {
  const fs = require('node:fs');
  const cssSrc = fs.readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  const orchPanelMod = require('../src/runtime/orch-crystal-panel.js');

  for (const val of ['0', '0.35', '0.7']) {
    const line = cssSrc.split('\n').find((l) => l.includes(`[data-ag-cs-ambient="${val}"]`));
    assert.ok(line, `style.css must define ambient="${val}" rule`);
    assert.equal(line.includes('.ag-cs-orch-canvas'), false, `ambient="${val}" must not hide or dim interactive .ag-cs-orch-canvas`);
  }

  const prevDoc = globalThis.document;
  const prevMo = globalThis.MutationObserver;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;
  const observed = [];
  let disconnected = 0;
  const rafs = [];
  let stepCalls = 0;
  let lastFillRatio = null;

  globalThis.MutationObserver = class FakeMO {
    constructor(cb) { this.cb = cb; }
    observe(target, opts) { observed.push({ target, opts, cb: this.cb }); }
    disconnect() { disconnected += 1; }
  };
  globalThis.requestAnimationFrame = (fn) => { rafs.push(fn); return rafs.length; };
  globalThis.cancelAnimationFrame = () => {};

  const makeEl = (tag, attrs = {}, cls = []) => {
    const a = new Map(Object.entries(attrs));
    const c = new Set(cls);
    const props = new Map();
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      isConnected: true,
      parentElement: null,
      children,
      clientWidth: 240,
      style: {
        setProperty(k, v) { props.set(k, String(v)); },
        getPropertyValue(k) { return props.get(k) || ''; },
        removeProperty(k) { props.delete(k); },
      },
      get className() { return [...c].join(' '); },
      set className(v) { c.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((x) => c.add(x)); },
      classList: { add: (...xs) => xs.forEach((x) => c.add(x)), remove: (...xs) => xs.forEach((x) => c.delete(x)), contains: (x) => c.has(x) },
      get firstChild() { return children[0] || null; },
      setAttribute(k, v) { a.set(k, String(v)); },
      getAttribute(k) { return a.has(k) ? a.get(k) : null; },
      hasAttribute(k) { return a.has(k); },
      removeAttribute(k) { a.delete(k); },
      appendChild(n) { n.parentElement = el; children.push(n); return n; },
      insertBefore(n, ref) { n.parentElement = el; const i = ref ? children.indexOf(ref) : -1; if (i >= 0) children.splice(i, 0, n); else children.unshift(n); return n; },
      remove() { el.isConnected = false; },
      addEventListener() {},
      removeEventListener() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 240, height: 28 }),
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const match = (n, s) => s.split(',').some((p) => {
          p = p.trim();
          if (p.includes(':not([data-testid="orchestrator-effort-bar"])')) return n.classList.contains('ces-ag-effort-row') && n.getAttribute('data-testid') !== 'orchestrator-effort-bar';
          if (p.startsWith('.')) return n.classList.contains(p.slice(1));
          const am = /^([a-z]*)\[([^\]=]+)(?:="([^"]*)")?\]$/i.exec(p);
          if (am) return (!am[1] || n.tagName === am[1].toUpperCase()) && n.hasAttribute(am[2]) && (am[3] === undefined || n.getAttribute(am[2]) === am[3]);
          return false;
        });
        const walk = (node) => { for (const ch of node.children) { if (match(ch, sel)) out.push(ch); walk(ch); } };
        walk(el);
        return out;
      },
    };
    return el;
  };

  try {
    const panel = makeEl('div', { 'data-testid': 'model-selector-panel', 'data-ces-orch-tunable': 'true' });
    const orchRow = makeEl('div', { 'data-testid': 'model-selector-orchestrator', 'data-ces-model-selected': 'true' });
    const sec = makeEl('div', { class: 'ces-ag-section' }, ['ces-ag-section']);
    const effRow = makeEl('div', {}, ['ces-ag-effort-row']);
    const trk = makeEl('div', {}, ['ces-track']);
    trk.style.setProperty('--ces-fill', '80px');
    effRow.appendChild(trk);
    sec.appendChild(effRow);
    panel.appendChild(orchRow);
    panel.appendChild(sec);

    const htmlEl = makeEl('html', { 'data-ag-cs-ambient': '0', 'data-ag-cs-effort-slider': 'on' });
    globalThis.document = {
      hidden: false,
      documentElement: htmlEl,
      createElement: (tag) => makeEl(tag),
      querySelector: (s) => (s === '[data-testid="model-selector-panel"]' ? panel : null),
      querySelectorAll: (s) => (s === '[data-testid="model-selector-panel"]' ? [panel] : []),
    };

    const fakeCore = {
      mountCrystalPrismBar(_cv, opts) {
        return {
          step() { stepCalls += 1; lastFillRatio = opts.getState().fillRatio; return true; },
          isIdle: () => true,
          isMotionHot: () => false,
          isContextLost: () => false,
          setReduceMotion() {},
          invalidate() {},
          wake() {},
          dispose() {},
        };
      },
    };

    const ctl = orchPanelMod.createOrchCrystalPanelController({
      crystalPrismCore: fakeCore,
      isDestroyed: () => false,
      isZh: () => false,
      isDarkTheme: () => true,
      motionReduced: () => false,
      getMinFrameGapMs: () => 0,
      canMountRealCanvas: () => true,
      getLastPointerPos: () => null,
      setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
      getCfg: () => ({ effortSliderModule: 'on' }),
      readButtonLabelWithoutGlyph: () => 'Orchestrator',
      stripTranslatedEffortSuffix: (s) => s,
      syncModelMenuAttrs: () => {},
      clearPanelRowGlyphs: () => {},
    });

    const drainRafs = () => {
      let frameNow = performance.now() + 64;
      for (let i = 0; rafs.length && i < 16; i += 1) {
        frameNow += 64;
        rafs.shift()(frameNow);
      }
      assert.equal(rafs.length, 0, 'rAF queue must drain cleanly without spinning');
    };

    ctl.syncModelSelectorPanel({ isOrchestrator: true });
    drainRafs();
    assert.equal(observed.length, 1, 'Tunable Orchestrator track must attach a style MutationObserver for --ces-fill');
    assert.deepEqual(observed[0].opts, { attributes: true, attributeFilter: ['style'] });
    const stepsBefore = stepCalls;

    // Simulate keyboard / slow drag updating --ces-fill while idle at ambient=0
    trk.style.setProperty('--ces-fill', '180px');
    observed[0].cb();
    assert.ok(rafs.length > 0, '--ces-fill change while idle must schedule a redraw frame');
    drainRafs();
    assert.ok(stepCalls > stepsBefore, 'Scheduled frame must redraw crystal bar with new fillRatio');
    assert.equal(lastFillRatio, 180 / 240);

    ctl.teardownCrystalMount();
    assert.equal(disconnected, 1, 'Teardown must disconnect the --ces-fill MutationObserver');
  } finally {
    globalThis.document = prevDoc;
    globalThis.MutationObserver = prevMo;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCaf;
  }
});

test('Ch14 mixed B91 parts preserve literal accesses in the WebGL frame loop', () => {
  const cdp = require('../cdp.js');
  const expression = cdp.buildEffortSliderChannelExpression({ effortSliderModule: 'on' }, { noDiskCache: true });
  assert.match(expression, /__agB91/);
  assert.match(expression, /use strict/);
  for (const name of ['uniform1f', 'uniform2f']) {
    const calls = expression.split('.' + name + '(').length - 1;
    assert.equal(calls, name === 'uniform1f' ? 7 : 4);
  }
});
