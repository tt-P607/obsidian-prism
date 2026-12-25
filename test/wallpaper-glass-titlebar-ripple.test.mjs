import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { assertCssHygiene, assertFileHygiene } from './helpers/mini-dom.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const WP_DIR = path.join(ROOT, 'vendor', 'wallpaper');

const colorMod = require(path.join(WP_DIR, 'optics-color.js'));
const dnaMod = require(path.join(WP_DIR, 'optics-dna.js'));
const tokensMod = require(path.join(WP_DIR, 'optics-tokens.js'));
const opticsCss = require(path.join(WP_DIR, 'optics-css.js'));
const opticsStages = require(path.join(WP_DIR, 'optics-css-stages.js'));
const opticsSurfaces = require(path.join(WP_DIR, 'optics-css-surfaces.js'));
const opticsTheater = require(path.join(WP_DIR, 'optics-css-theater.js'));
const micaMod = require(path.join(WP_DIR, 'mica-sampler.js'));
const livingStageMod = require(path.join(WP_DIR, 'living-stage.js'));
const runtimeDomMod = require(path.join(WP_DIR, 'runtime-dom.js'));
const homeRippleMod = require(path.join(ROOT, 'home-ripple-host.js'));
const { minifyCss, flattenNestedCss } = require(path.join(ROOT, 'src', 'compiler', 'css-flatten.cjs'));
const { minifyCss: packMinify } = require(path.join(ROOT, 'src', 'compiler', 'css-pack.cjs'));

function makeMiniDom() {
  const listeners = new Map();
  const observers = [];
  const notifyAttr = (target, attrName) => {
    for (const obs of observers) {
      if (!obs.active || obs.target !== target) continue;
      if (Array.isArray(obs.filter) && !obs.filter.includes(attrName)) continue;
      obs.cb([{ type: 'attributes', target, attributeName: attrName }]);
    }
  };
  const mk = (tag, init = {}) => {
    const attrs = new Map(Object.entries(init).map(([k, v]) => [k, String(v)]));
    const props = new Map();
    const cls = new Set(String(init.class || '').split(/\s+/).filter(Boolean));
    const elListeners = new Map();
    const children = [];
    const el = {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      parentElement: null,
      parentNode: null,
      ownerDocument: null,
      children,
      childNodes: children,
      hidden: false,
      width: 0,
      height: 0,
      clientWidth: 1280,
      clientHeight: 720,
      dataset: {},
      style: {
        display: '',
        setProperty(k, v) { props.set(String(k), String(v)); this[String(k)] = String(v); },
        getPropertyValue(k) { return props.get(String(k)) || ''; },
        removeProperty(k) { props.delete(String(k)); delete this[String(k)]; },
      },
      get firstChild() { return children[0] || null; },
      get firstElementChild() { return children[0] || null; },
      get lastElementChild() { return children[children.length - 1] || null; },
      get isConnected() { let c = this; while (c) { if (c === html) return true; c = c.parentNode; } return false; },
      get id() { return attrs.get('id') || ''; },
      set id(v) { if (v) attrs.set('id', String(v)); else attrs.delete('id'); },
      get className() { return [...cls].join(' '); },
      set className(v) {
        cls.clear();
        for (const c of String(v || '').split(/\s+/).filter(Boolean)) cls.add(c);
        if (cls.size) attrs.set('class', [...cls].join(' '));
        else attrs.delete('class');
      },
      classList: {
        add(...cs) { for (const c of cs) if (c) cls.add(c); attrs.set('class', [...cls].join(' ')); },
        remove(...cs) { for (const c of cs) cls.delete(c); attrs.set('class', [...cls].join(' ')); },
        contains: (c) => cls.has(c),
      },
      setAttribute(k, v) {
        const key = String(k), val = String(v);
        attrs.set(key, val);
        if (key === 'class') this.className = val;
        notifyAttr(this, key);
      },
      getAttribute: (k) => (attrs.has(String(k)) ? attrs.get(String(k)) : null),
      hasAttribute: (k) => attrs.has(String(k)),
      removeAttribute(k) { attrs.delete(String(k)); notifyAttr(this, String(k)); },
      appendChild(c) { if (c.parentNode) c.remove(); c.parentNode = c.parentElement = this; c.ownerDocument = doc; children.push(c); return c; },
      insertBefore(c, ref) {
        if (c.parentNode) c.remove();
        c.parentNode = c.parentElement = this; c.ownerDocument = doc;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, c); else children.unshift(c);
        return c;
      },
      removeChild(c) { const idx = children.indexOf(c); if (idx >= 0) children.splice(idx, 1); c.parentNode = c.parentElement = null; return c; },
      remove() { if (this.parentNode) this.parentNode.removeChild(this); },
      addEventListener(t, fn) { if (!elListeners.has(t)) elListeners.set(t, new Set()); elListeners.get(t).add(fn); },
      removeEventListener(t, fn) { elListeners.get(t)?.delete(fn); },
      dispatchEvent(ev) { const e = typeof ev === 'string' ? { type: ev } : { ...ev }; e.target = e.target || this; for (const fn of [...(elListeners.get(e.type) || [])]) fn(e); },
      contains(other) { let c = other; while (c) { if (c === this) return true; c = c.parentNode; } return false; },
      closest: () => null,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: el.clientWidth, height: el.clientHeight }),
      getContext(kind) {
        if (el.tagName !== 'CANVAS' || kind !== '2d') return null;
        return {
          imageSmoothingEnabled: true,
          clearRect() {},
          drawImage() {},
          getImageData: (_x, _y, w, h) => {
            const buf = new Uint8ClampedArray(w * h * 4);
            for (let i = 0; i < buf.length; i += 4) { buf[i] = 240; buf[i + 1] = 215; buf[i + 2] = 195; buf[i + 3] = 255; }
            return { width: w, height: h, data: buf };
          },
        };
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const matchOne = (n, s) => {
          const t = s.trim();
          if (t === '.agy-home') return n.classList.contains('agy-home');
          if (t === '.ag-cs-ripple-host') return n.classList.contains('ag-cs-ripple-host');
          if (t === '.surface-composer-card') return n.classList.contains('surface-composer-card');
          if (t === '.ag-cs-home-panel') return n.classList.contains('ag-cs-home-panel');
          if (t === '.agy-shell>div.shrink-0.flex') return n.parentElement?.classList.contains('agy-shell') && n.classList.contains('shrink-0') && n.classList.contains('flex');
          const tidM = /^\[data-testid="([^"]+)"\]$/.exec(t);
          if (tidM) return n.getAttribute('data-testid') === tidM[1];
          const attrM = /^\[([^\]=]+)="([^"]+)"\]$/.exec(t);
          if (attrM) return n.getAttribute(attrM[1]) === attrM[2];
          if (t === '[data-split-panes]') return n.hasAttribute('data-split-panes');
          if (t === '[data-main-content-body]') return n.hasAttribute('data-main-content-body');
          return false;
        };
        const parts = String(sel || '').split(',');
        const walk = (n) => {
          for (const c of n.children) {
            if (parts.some((p) => matchOne(c, p))) out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      },
    };
    return el;
  };
  const html = mk('html');
  const head = mk('head');
  const body = mk('body');
  const doc = {
    hidden: false,
    activeElement: null,
    documentElement: html,
    head,
    body,
    hasFocus: () => true,
    createElement: (t) => { const n = mk(t); n.ownerDocument = doc; return n; },
    getElementById: (id) => {
      const walk = (n) => { if (n.id === id) return n; for (const c of n.children) { const r = walk(c); if (r) return r; } return null; };
      return walk(html);
    },
    querySelector: (s) => html.querySelector(s),
    querySelectorAll: (s) => html.querySelectorAll(s),
    addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
    removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
  };
  html.appendChild(head);
  html.appendChild(body);
  class MockMO {
    constructor(cb) { this.cb = cb; this.active = false; this.target = null; this.filter = null; observers.push(this); }
    observe(target, cfg = {}) { this.active = true; this.target = target; this.filter = cfg.attributeFilter || null; }
    disconnect() { this.active = false; }
  }
  return { doc, html, head, body, mk, MockMO };
}

test('Fix 1: Mica never stamps data-ag-wp-mica before first frame, samples initial frame during streaming/sidecar focus, reapplies on remount, and keeps deep dark luminance', () => {
  const { doc, html, body, mk } = makeMiniDom();
  const shell = mk('div', { class: 'agy-shell' });
  const topBar = mk('div', { class: 'shrink-0 flex' });
  const sideSplit = mk('div', { 'data-testid': 'sidebar-split' });
  const sideChild = mk('div'); sideSplit.appendChild(sideChild);
  const auxSplit = mk('div', { 'data-testid': 'aux-pane-split' });
  const auxChild = mk('div'); auxSplit.appendChild(auxChild);
  const comp1 = mk('div', { class: 'surface-composer-card' });
  const seat = mk('div', { 'data-ag-cs-conv-seat': '1' });
  const dockIframe = mk('iframe', { 'data-testid': 'sidecar-iframe', src: 'plugin://obsidian-prism/dock' });
  shell.appendChild(topBar);
  shell.appendChild(sideSplit);
  shell.appendChild(auxSplit);
  shell.appendChild(comp1);
  shell.appendChild(seat);
  body.appendChild(shell);
  body.appendChild(dockIframe);

  const video = mk('video');
  video.readyState = 0; // not decoded yet
  video.paused = false;

  let streaming = true; // active stream right at wallpaper enable (Fig 1 trigger!)
  doc.hasFocus = () => false;
  doc.activeElement = dockIframe; // user clicked wallpaper inside Prism Dock sidecar iframe

  const ctl = micaMod.createMicaSamplerController({
    win: { document: doc }, doc,
    isDestroyed: () => false, isEnabled: () => true, isBrowserHoleActive: () => false,
    getActiveSlot: () => ({ vibe: 'ambient', advanced: {} }),
    getMediaEl: () => video, getMediaTag: () => 'VIDEO', getRenderMode: () => 'http',
    getIsLivePaused: () => false, isLiveSceneWorkerMica: () => false,
    isPeekOrSplitActive: () => false, isReducedMotion: () => false, isEcoMode: () => false,
    isStreamActive: () => streaming, getLastInputAt: () => ({ scrollAt: 0, keyAt: 0 }),
    ensureScrollListener: () => {}, scheduleRvfcFrame: () => {}, cancelRvfcLoop: () => {},
    isAmbilightActive: () => false, getRvfcHandle: () => 0, getRvfcVideoEl: () => null,
  });

  try {
    // 1) Before video frame 0 decodes (readyState=0): MUST NOT stamp data-ag-wp-mica="1" (prevents unblurred milky Fig 1!)
    ctl.syncMicaLoop();
    assert.equal(html.getAttribute('data-ag-wp-mica'), null, 'Must never stamp data-ag-wp-mica="1" before first Mica sample succeeds');

    // 2) Once readyState=2 arrives EVEN while streaming=true and Dock sidecar holds focus: first sample MUST succeed immediately!
    video.readyState = 2;
    ctl.syncMicaLoop();
    assert.equal(html.getAttribute('data-ag-wp-mica'), '1', 'Must stamp data-ag-wp-mica="1" once initial sample succeeds');
    assert.ok(topBar.style.getPropertyValue('--ag-wp-mica-top').includes('linear-gradient('), 'Full-width Antigravity 2.38 top bar must receive --ag-wp-mica-top');
    assert.ok(sideChild.style.getPropertyValue('--ag-wp-mica-side').includes('linear-gradient('), 'Sidebar must receive --ag-wp-mica-side');
    assert.ok(comp1.style.getPropertyValue('--ag-wp-mica-input').includes('linear-gradient('), 'Composer must receive --ag-wp-mica-input');

    // 3) Conversation switch remounts .surface-composer-card while streaming freeze is active -> syncMicaLoop reapplies cached var immediately!
    comp1.remove();
    const comp2 = mk('div', { class: 'surface-composer-card' });
    shell.appendChild(comp2);
    assert.equal(ctl.sampleMicaFrame(false), false, 'Subsequent frames during active streaming must remain frozen');
    ctl.syncMicaLoop();
    assert.ok(comp2.style.getPropertyValue('--ag-wp-mica-input').includes('linear-gradient('), 'Remounted composer must immediately receive cached --ag-wp-mica-input');

    // 4) Pure white sky softens to deep dark obsidian luminance (top strictly deeper than sidebar)
    const whiteTop = colorMod.rgbToOklch(micaMod.softenMicaRgb([255, 255, 255], true));
    const whiteSide = colorMod.rgbToOklch(micaMod.softenMicaRgb([255, 255, 255], false));
    assert.ok(whiteTop.L <= 0.17, `Topbar Mica L must stay deep obsidian <= 0.17 (got ${whiteTop.L})`);
    assert.ok(whiteSide.L <= 0.22, `Sidebar Mica L must stay dark obsidian <= 0.22 (got ${whiteSide.L})`);
    assert.ok(whiteTop.L < whiteSide.L, `Topbar Mica L (${whiteTop.L}) must stay strictly darker than sidebar Mica L (${whiteSide.L})`);
  } finally {
    ctl.stopMica(true);
  }
});

test('Fix 1: fallback DNA is flagged, real DNA persists to localStorage, protective provisional alphas block milky flash, and runtime-dom setAD/setSD heal external clears', () => {
  const fb = dnaMod.buildFallbackDna([91, 137, 214], false);
  assert.equal(fb.isFallbackDna, true, 'buildFallbackDna must tag isFallbackDna:true');
  assert.equal(fb.pixelCount, 0);

  // localStorage DNA persistence across fresh module reload
  const store = new Map();
  const fakeLs = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const loadDnaInVm = () => {
    const sb = { localStorage: fakeLs, Float32Array, Uint8Array, Uint8ClampedArray, Math, Number, String, Boolean, Array, Object, Map, Set, JSON };
    sb.globalThis = sb.window = sb;
    vm.runInNewContext(fs.readFileSync(path.join(WP_DIR, 'optics-color.js'), 'utf8'), sb);
    vm.runInNewContext(fs.readFileSync(path.join(WP_DIR, 'optics-vision.js'), 'utf8'), sb);
    vm.runInNewContext(fs.readFileSync(path.join(WP_DIR, 'optics-dna.js'), 'utf8'), sb);
    return sb.__agPrismWpOpticsDna;
  };
  const dna1 = loadDnaInVm();
  const warmPx = new Uint8ClampedArray(64 * 36 * 4);
  for (let i = 0; i < warmPx.length; i += 4) { warmPx[i] = 228; warmPx[i + 1] = 166; warmPx[i + 2] = 112; warmPx[i + 3] = 255; }
  const sampled = dna1.analyzeArtworkDna(warmPx, 64, 36, { isLight: false });
  assert.ok(sampled.pixelCount >= 4 && !sampled.isFallbackDna);
  dna1.setCachedDna('steam:2113428103', 'dark', sampled);
  const dna2 = loadDnaInVm();
  const hydrated = dna2.getCachedDna('steam:2113428103', 'dark');
  assert.ok(hydrated && hydrated.pixelCount >= 4 && hydrated.archetype === sampled.archetype, 'Fresh reload must hydrate cached real DNA synchronously from localStorage');
  dna2.clearDnaCache();
  assert.equal(loadDnaInVm().getCachedDna('steam:2113428103', 'dark'), null, 'clearDnaCache must also clear localStorage entry');

  // runtime-dom setAD/setSD verify real DOM state (recover from external attribute/property removal)
  const { doc, html, body } = makeMiniDom();
  const rt = {
    destroyed: false, peekActive: false, splitPct: 50, focalPoint: { fx: 0.5, fy: 0.42 },
    rootEl: doc.createElement('div'), state: { enabled: true, _hasV2: true, adaptiveTint: true },
    mediaTag: 'VIDEO', dnaData: null, paletteData: null,
    layoutMetrics: { scene: 'conv', narrow: false, colLeft: 96, colRight: 864, colWidth: 768, seatWidth: 1180, apL: 0, apT: 0, apR: 0, apB: 0, apW: 0, apH: 0, sbApT: 0, sbApB: 0, sbApH: 0, plaqueLeft: 272 },
    curator: {
      getThemeProfile: () => colorMod.DEFAULT_THEME_PROFILES['obsidian-dark'],
      getActiveSlot: () => ({ stage: 'melt', directorMood: 'auto', exposure: 0.62, blurPx: 0, vibe: 'static', advanced: {} }),
      detectHostThemeMeta: () => ({ theme: 'dark', motion: 'standard' }),
      getCurrentMediaKey: () => 'steam:never-seen',
      isMediaCustomized: () => false,
    },
    homePlaque: { sync() {}, unmount() {} },
    livingStage: { syncTheaterAct() {}, syncMicaLoop() {}, stopMica() {}, teardownAll() {} },
  };
  body.appendChild(rt.rootEl);
  const dom = runtimeDomMod.createRuntimeDomHelpers({
    win: { innerWidth: 1920, innerHeight: 1080, dispatchEvent() {}, addEventListener() {}, removeEventListener() {} },
    doc, bridge: {}, rt, notify() {}, getProceduralMod: () => null, isBrowserHoleActive: () => false, shouldPauseDynamic: () => false,
  });
  dom.applyCssVars({ forceSync: true });
  // Protective neutral provisional dark-glass alphas prevent pale Fig 1 while video frame 0 decodes
  const sideA = parseFloat(html.style.getPropertyValue('--ag-wp-glass-side-a'));
  const topA = parseFloat(html.style.getPropertyValue('--ag-wp-glass-top-a'));
  assert.ok(sideA >= 0.58, `Provisional fallback video sidebarAlpha must stay protective dark glass >= 0.58 (got ${sideA})`);
  assert.ok(topA >= sideA, `Provisional topbarAlpha (${topA}) must stay >= sidebarAlpha (${sideA})`);

  // Externally clear attr & CSS var -> next applyCssVars must restore both instead of skipping on stale cache
  html.removeAttribute('data-ag-wp-live');
  html.style.removeProperty('--ag-wp-glass-side-a');
  dom.applyCssVars({ forceSync: true });
  assert.equal(html.getAttribute('data-ag-wp-live'), 'dark', 'setAD must heal externally cleared attribute');
  assert.ok(parseFloat(html.style.getPropertyValue('--ag-wp-glass-side-a')) >= 0.58, 'setSD must heal externally cleared CSS variable');
});

test('Fix 2 & Fix 3: floating frosted session titlebar (with Overview open & Mica active) and anchored dark topmost menu bar hierarchy in both wallpaper and normal modes', () => {
  const { WALLPAPER_CSS } = opticsCss;
  const { STAGE_CSS_RULES } = opticsStages;
  const stageCss = STAGE_CSS_RULES.join('\n');

  // 1) Wallpaper mode: Overview open does NOT disable header bleed; Mica does NOT strip HDR::before blur
  assert.equal(WALLPAPER_CSS.includes('not([data-ag-wp-split-panes="1"],[data-ag-wp-overview="1"]'), false, 'WP_BLEED_CLEAR must NOT exclude open Overview panel');
  assert.equal(
    STAGE_CSS_RULES.some((r) => r.includes('[data-ag-wp-mica="1"]') && r.includes('[data-main-content-header="true"]::before')),
    false,
    'Mica mode must NEVER strip backdrop-filter from floating session titlebar ::before'
  );
  assert.ok(stageCss.includes('[data-testid="overview-panel-host-gutter"]{top:calc(40px + 0.75rem) !important;max-height:calc(100% - 94px) !important;}'));
  assert.ok(stageCss.includes('[data-testid="overview-panel-host-sibling"]{padding-top:40px !important;}'));
  assert.ok(stageCss.includes('[data-main-content-body] pre>div>:is([data-ag-cs-code-sticky="1"],div.border-b:first-child){top:40px !important;}'));

  // 2) Wallpaper mode: topmost 30px menu bar strictly deeper than sidebar across all 4 moods & bright/dark DNA, and custom window controls suppress native feather
  const brightDna = { meanLuma: 0.62, p85Luma: 0.86, topRowGlare: 0.74, gridLuma: [[0.72, 0.74, 0.76, 0.70], [0.58, 0.62, 0.60, 0.55], [0.46, 0.50, 0.48, 0.45]] };
  const darkDna = { meanLuma: 0.14, p85Luma: 0.24, topRowGlare: 0.16, gridLuma: [[0.14, 0.16, 0.15, 0.14], [0.12, 0.14, 0.13, 0.12], [0.10, 0.12, 0.11, 0.10]] };
  for (const dna of [brightDna, darkDna]) {
    for (const mood of ['immersive', 'editorial', 'auto', 'focus']) {
      const z = tokensMod.computeZonalSmokedGlassAlphas(dna, mood, 0.62, false, true);
      assert.ok(z.topbarAlpha >= z.sidebarAlpha + 0.015, `${mood}: topbarAlpha (${z.topbarAlpha}) must be strictly >= sidebarAlpha (${z.sidebarAlpha})`);
      assert.ok(z.topbarAlpha <= 0.85, `${mood}: topbarAlpha (${z.topbarAlpha}) must stay <= 0.85`);
    }
  }
  assert.ok(stageCss.includes(':is(.agy-shell,.agy-inset-shell)>div.shrink-0.flex'), 'TOP_ROW_CORE must cover full-width Antigravity 2.38 top menu bar');
  assert.ok(stageCss.includes('&[data-ag-custom-win-controls="1"]{--ag-wp-top-f:linear-gradient(#0000,#0000);}'), 'Custom HTML window controls must suppress native caption overlay feather');

  // 3) Normal dark mode style.css: topmost menu bar tonal-0 anchor + 0 :has( + 0 [class*=] + shimmer-text-track pair (#1819)
  const rawCss = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  assertFileHygiene([path.join(ROOT, 'style.css')]);
  const flatCss = packMinify(flattenNestedCss(packMinify(rawCss)));
  assertCssHygiene(rawCss, 'style.css');
  assertCssHygiene(flatCss, 'flattened style.css');
  assert.ok(flatCss.includes('--shell-canvas:var(--ag-cs-tonal-0,var(--sidebar))!important'), 'Normal dark mode must anchor .agy-shell --shell-canvas to deeper tonal-0');
  assert.equal(rawCss.includes('[class*='), false, 'style.css must contain 0 [class*=] selectors');
  assert.equal(rawCss.includes(':has('), false, 'style.css must contain 0 :has( selectors');

  // #1819: blur-p pause rule must pair .shimmer-text-mask with .shimmer-text-track so inner track cannot fly sideways on blur
  const blurPauseLine = rawCss.split('\n').find((l) => l.includes('data-ag-cs-blur-p="1"')) || '';
  assert.ok(
    blurPauseLine.includes('.shimmer-text-mask') && blurPauseLine.includes('.shimmer-text-track') && blurPauseLine.includes('.shimmer-text-content'),
    'style.css blur-p pause rule must include .shimmer-text-mask, .shimmer-text-track, and .shimmer-text-content as a matched pair'
  );
  assert.equal(WALLPAPER_CSS.includes('animate-shimmer-text'), false, 'Wallpaper CSS must never stamp a solid dark box onto .animate-shimmer-text');
});

test('Fix 4: fullscreen ripple is 100% disabled on Home, Conv, and Wallpaper Theater while wallpaper is active (0 draw, 0 rAF, 0 overlay), and restores cleanly when wallpaper turns off', () => {
  const { doc, html, body, mk, MockMO } = makeMiniDom();
  const home = mk('div', { class: 'agy-home' });
  body.appendChild(home);

  let rafSeq = 1;
  const rafs = new Map();
  let fieldCreates = 0, fieldDraws = 0, fieldReleases = 0, glowCreates = 0, glowDraws = 0, glowReleases = 0, burstCalls = 0, swellCalls = 0;

  const prevDoc = globalThis.document, prevWin = globalThis.window, prevRaf = globalThis.requestAnimationFrame, prevCaf = globalThis.cancelAnimationFrame;
  const prevMO = globalThis.MutationObserver, prevRO = globalThis.ResizeObserver, prevPerf = globalThis.performance, prevGCS = globalThis.getComputedStyle;
  try {
    const fakeWin = {
      document: doc, devicePixelRatio: 1,
      addEventListener() {}, removeEventListener() {},
      getComputedStyle: () => ({ getPropertyValue: () => '' }),
    };
    globalThis.document = doc;
    globalThis.window = fakeWin;
    globalThis.requestAnimationFrame = (fn) => { const id = rafSeq++; rafs.set(id, fn); return id; };
    globalThis.cancelAnimationFrame = (id) => { rafs.delete(id); };
    globalThis.MutationObserver = MockMO;
    globalThis.ResizeObserver = class { observe() {} disconnect() {} };
    globalThis.performance = { now: () => 2000 };
    globalThis.getComputedStyle = fakeWin.getComputedStyle;

    const fakeRippleCore = {
      RIPPLE: { cellWidth: 16, cellHeight: 24 },
      parseCssColorToRgb: () => null,
      createWaveField: () => ({ advance() {}, active: () => false, disturb() {}, skimmer() {} }),
      createGlyphField: () => {
        fieldCreates += 1;
        return {
          mode: 'webgl2', busy: () => false, needsDraw: () => false,
          draw() { fieldDraws += 1; }, invalidate() {}, setCalmZones() {},
          releaseBackingStore() { fieldReleases += 1; },
          triggerLiftoffBurst() { burstCalls += 1; },
          triggerTideSwell() { swellCalls += 1; },
          dispose() {},
        };
      },
      mountBrandHorizonGlow: () => {
        glowCreates += 1;
        return {
          mode: 'webgl2', resize() {}, draw() { glowDraws += 1; }, clear() {}, invalidate() {},
          releaseBackingStore() { glowReleases += 1; }, dispose() {},
        };
      },
    };

    const ctl = homeRippleMod.createHomeRippleController({
      rippleCore: fakeRippleCore,
      isDestroyed: () => false, isAllowed: () => true, isGlowAllowed: () => true,
      isConvAllowed: () => true, getConvLevel: () => 'full', isConvRunning: () => false,
      isDarkTheme: () => true, motionReduced: () => false, getMinFrameGapMs: () => 0,
      getAmbientIntensity: () => 1, getAccentTone: () => 'cobalt',
      setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
      onPointerPressMascot: () => {},
    });

    // 1) Cold boot on Home while wallpaper is already ON -> 0 mount, 0 canvas, 0 rAF, 0 draw
    html.setAttribute('data-ag-wp-live', 'dark');
    ctl.sync();
    ctl.triggerLiftoffBurst({ left: 100, top: 200, width: 400, height: 80 });
    ctl.triggerTideSwell();
    assert.equal(ctl.getMount(), null, 'Home ripple must never mount while wallpaper is active');
    assert.equal(home.querySelector('.ag-cs-ripple-host'), null);
    assert.equal(fieldCreates, 0);
    assert.equal(glowCreates, 0);
    assert.equal(rafs.size, 0);
    assert.equal(fieldDraws + glowDraws, 0);

    // 2) Turn wallpaper OFF -> Home ripple mounts & draws cleanly
    html.removeAttribute('data-ag-wp-live');
    ctl.sync();
    assert.ok(ctl.getMount() && home.querySelector('.ag-cs-ripple-host'), 'Turning wallpaper OFF must restore Home ripple');
    for (const [, fn] of [...rafs.entries()]) { rafs.clear(); fn(2016); }
    assert.ok(fieldDraws >= 1 && glowDraws >= 1);

    // 3) Turn wallpaper ON via attribute mutation -> immediately parks, detaches DOM host, stops rAF, releases GPU backing store!
    const drawsBefore = fieldDraws + glowDraws;
    html.setAttribute('data-ag-prism-wallpaper', 'on');
    assert.equal(ctl.getMount().parked, true, 'Enabling wallpaper must immediately park Home ripple');
    assert.equal(home.querySelector('.ag-cs-ripple-host'), null, 'Enabling wallpaper must detach .ag-cs-ripple-host overlay');
    assert.equal(rafs.size, 0, 'Enabling wallpaper must cancel all pending rAF');
    assert.ok(fieldReleases >= 1 && glowReleases >= 1, 'Enabling wallpaper must release WebGL backing stores');
    ctl.triggerLiftoffBurst({ left: 100, top: 200, width: 400, height: 80 });
    ctl.triggerTideSwell();
    assert.equal(burstCalls + swellCalls, 0, 'Liftoff burst & tide swell must be blocked while wallpaper is active');
    assert.equal(fieldDraws + glowDraws, drawsBefore, '0 ripple draws allowed while wallpaper is active');

    // 4) Turn wallpaper OFF again via attribute mutation -> auto-restores Home ripple without manual sync()!
    html.removeAttribute('data-ag-prism-wallpaper');
    assert.equal(ctl.getMount().parked, false, 'Disabling wallpaper must automatically unpark Home ripple');
    assert.ok(home.querySelector('.ag-cs-ripple-host'), 'Disabling wallpaper must reattach .ag-cs-ripple-host');
    ctl.unmount();

    // 5) Wallpaper Living Stage completion ripple is permanently suppressed (0 overlay, 0 timers)
    const ls = livingStageMod.createLivingStageController({
      win: fakeWin, doc, markNoTrOwned: (e) => e,
      isDestroyed: () => false, isEnabled: () => true, isBrowserHoleActive: () => false,
      shouldPauseDynamic: () => false, getActiveSlot: () => ({ vibe: 'ambient', advanced: {} }),
      getThemeProfile: () => ({ isLight: false, accentRgb: [91, 137, 214] }),
      getLayoutMetrics: () => ({ scene: 'conv' }),
      getMediaEl: () => null, getMediaTag: () => 'IMG', getRenderMode: () => 'http',
      getRootEl: () => null, getAmbientEl: () => null, isPeekOrSplitActive: () => false,
      readAgentSignals: () => ({ phase: 'done', streaming: false }),
      onReapplyVars: () => {}, onCuratorSync: () => {},
    });
    ls.syncAgentBreathing({ phase: 'thinking', streaming: true });
    ls.syncAgentBreathing({ phase: 'done', streaming: false });
    assert.equal(ls.triggerCompletionRipple(600), false);
    assert.equal(doc.getElementById('ag-prism-wp-ripple-ring'), null);
    assert.equal(html.getAttribute('data-ag-wp-ripple'), null);
    assert.equal(ls.getStatus().rippleActive, false);
    assert.ok(opticsTheater.THEATER_CSS_RULES.includes('#ag-prism-wp-ripple-ring{display:none !important;'));
    ls.teardownAll(true);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = prevRaf;
    if (prevCaf === undefined) delete globalThis.cancelAnimationFrame; else globalThis.cancelAnimationFrame = prevCaf;
    if (prevMO === undefined) delete globalThis.MutationObserver; else globalThis.MutationObserver = prevMO;
    if (prevRO === undefined) delete globalThis.ResizeObserver; else globalThis.ResizeObserver = prevRO;
    if (prevPerf === undefined) delete globalThis.performance; else globalThis.performance = prevPerf;
    if (prevGCS === undefined) delete globalThis.getComputedStyle; else globalThis.getComputedStyle = prevGCS;
  }
});

test('Scheme A unified deep obsidian frosted top chrome: excludes absolute left/right icon clusters from TOP_ROW/Mica, lifts sidebar sash clear to WP_4, and aligns HDR::before alpha with Row 1', () => {
  const { WALLPAPER_CSS } = opticsCss;
  const stageCss = opticsStages.STAGE_CSS_RULES.join('\n');
  const surfCss = opticsSurfaces.SURFACE_CSS_RULES.join('\n');

  // 1) TOP_ROW_CORE, WP_MICA_ALL, WP_ECO exclude .absolute floating clusters so top-left 5 icons & top-right [|] never get dead-black fills
  assert.ok(stageCss.includes(':is(.agy-shell,.agy-inset-shell)>div.shrink-0.flex:not(.absolute)'), 'TOP_ROW_CORE & WP_MICA_ALL must exclude .absolute clusters');
  assert.ok(stageCss.includes('div.shrink-0.flex.bg-sidebar:not(.absolute)'), 'TOP_ROW_CORE bg-sidebar fallback must exclude .absolute clusters');
  assert.ok(stageCss.includes('div.shrink-0.flex:not(.absolute),[data-testid="title-menu-bar"]'), 'Eco rule must exclude .absolute clusters');

  // 2) optics-css.js explicitly clears both left-0 and right-0 absolute icon clusters without adding any new [class*=] selector
  assert.ok(WALLPAPER_CSS.includes('.agy-inset-shell>div.absolute.left-0,.agy-inset-shell>div.absolute.left-0>div,.agy-inset-shell>div.absolute.left-0>*'));
  assert.equal(WALLPAPER_CSS.includes('.agy-inset-shell>div.absolute.left-0 [class*="shell-canvas"]'), false, 'Must not add new [class*=] selector for left-0 cluster');
  assert.ok(WALLPAPER_CSS.includes('.agy-inset-shell>div.absolute.right-0,.agy-inset-shell>div.absolute.right-0>div,.agy-inset-shell>div.absolute.right-0>*'));
  assert.ok(WALLPAPER_CSS.includes('background:transparent!important;background-image:none!important;backdrop-filter:none!important;box-shadow:none!important'));

  // 3) Sidebar split sash clear lifted to WP_4 (beats style.css (0,5,2)) to remove vertical bright white seam
  assert.ok(
    stageCss.includes('html[data-ag-wp-live][data-ag-wp-live][data-ag-wp-live][data-ag-wp-live] :is([data-testid="sidebar-split"],[data-testid="aux-pane-split"])>div:nth-child(2):not([data-sash-handle]){background:transparent !important;opacity:0 !important;}'),
    'Sidebar sash clear rule must live at WP_4 specificity to beat style.css'
  );

  // 4) Unified Row 1 -> Row 2 deep obsidian frosted glass alpha curve (eliminates washed-out milky-grey middle bar)
  assert.ok(stageCss.includes('min(0.88,calc(var(--ag-wp-glass-top-a,0.68)*0.96))) 0,rgba(var(--ag-wp-glass-rgb,22,26,36),min(0.78,calc(var(--ag-wp-glass-top-a,0.68)*0.82))) 58%'));
  assert.ok(surfCss.includes('min(0.88,calc(var(--ag-wp-glass-top-a,.68)*.96))) 0,rgba(var(--ag-sr),min(0.78,calc(var(--ag-wp-glass-top-a,.68)*.82))) 58%'));
  const cssBytes = Buffer.byteLength(WALLPAPER_CSS, 'utf8');
  assert.ok(cssBytes >= 85000 && cssBytes <= 94000, `WALLPAPER_CSS must stay within [85000, 94000] B budget (got ${cssBytes})`);

  // 5) Runtime Mica sampler skips .absolute floating top-left & top-right clusters while still painting true Row 1
  const { doc, mk } = makeMiniDom();
  const realTopRow = mk('div', { class: 'shrink-0 flex' });
  const absLeft = mk('div', { class: 'absolute left-0 top-0 flex items-center shrink-0 z-50' });
  const absRight = mk('div', { class: 'absolute right-0 z-50 flex items-center shrink-0' });
  const origQsa = doc.querySelectorAll.bind(doc);
  doc.querySelectorAll = (sel) => {
    if (String(sel).includes('.agy-shell>div.shrink-0.flex')) return [realTopRow];
    if (String(sel).includes('.agy-inset-shell>div.shrink-0.flex')) return [absLeft, absRight];
    return origQsa(sel);
  };
  const mica = micaMod.createMicaSamplerController({
    win: { document: doc }, doc,
    isDestroyed: () => false, isEnabled: () => true, isBrowserHoleActive: () => false,
    getActiveSlot: () => ({}), getMediaEl: () => ({ paused: false }), getMediaTag: () => 'VIDEO',
    getRenderMode: () => 'http', getIsLivePaused: () => false, isLiveSceneWorkerMica: () => false,
    isPeekOrSplitActive: () => false, isReducedMotion: () => false, isEcoMode: () => false,
    isStreamActive: () => false, getLastInputAt: () => ({ scrollAt: 0, keyAt: 0 }),
    ensureScrollListener() {}, scheduleRvfcFrame() {}, cancelRvfcLoop() {},
    isAmbilightActive: () => false, getRvfcHandle: () => 0, getRvfcVideoEl: () => null, clearTimer: () => null,
  });
  const frame = new Uint8ClampedArray(30 * 17 * 4);
  for (let i = 0; i < frame.length; i += 4) { frame[i] = 240; frame[i + 1] = 180; frame[i + 2] = 210; frame[i + 3] = 255; }
  assert.equal(mica.applyMicaRgba(frame, 30, 17), true);
  assert.ok(realTopRow.style.getPropertyValue('--ag-wp-mica-top').startsWith('linear-gradient('), 'Real Row 1 must receive --ag-wp-mica-top');
  assert.equal(absLeft.style.getPropertyValue('--ag-wp-mica-top'), '', 'Absolute top-left 5-icon cluster must NEVER receive --ag-wp-mica-top');
  assert.equal(absRight.style.getPropertyValue('--ag-wp-mica-top'), '', 'Absolute top-right [|] cluster must NEVER receive --ag-wp-mica-top');
  mica.stopMica(true);
});

test('Atomic cold-OFF -> first hot-ON enable: skips duplicate L1 teardown on hash stamp, preloads video frame 0, writes vars before html attr, and suppresses cobalt flash before real DNA', () => {
  const clientMod = require(path.join(WP_DIR, 'wallpaper-client.js'));
  const runtimeMod = require(path.join(WP_DIR, 'wallpaper-runtime.js'));
  const { createSettingsMiniDom } = require('./helpers/mini-dom.mjs');

  // 1) attachRuntimeModules stamps hash onto existing same-factory L1 without destroy/recreate thrash
  const { doc: d1 } = createSettingsMiniDom();
  const win1 = { document: d1, location: { href: 'http://127.0.0.1/' }, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
  const cli = clientMod.createWallpaperClient({ window: win1, document: d1 });
  let mounts = 0, destroys = 0;
  const fakeFactory = () => {
    mounts += 1;
    return {
      applyConfig: () => ({ enabled: true, runtimeMounted: true }),
      previewVisualVars() {}, handleCommand: () => ({ ok: true }), setLastError() {},
      syncHoleAvoidance: () => false, syncVideoPlayback() {}, shouldPauseVideo: () => false,
      setPeek: () => false, setSplit: () => false, attachProceduralEngine() {},
      getEnvironmentTone: () => ({ active: true }),
      getState: () => ({ enabled: true, runtimeMounted: true }),
      getDebugState: () => ({ destroyed: false, runtimeMounted: true }),
      destroy() { destroys += 1; },
    };
  };
  // Simulates wallpaper-runtime.js auto-registering before builders-wallpaper stamps __prismRuntimeHash
  assert.equal(cli.attachRuntimeModules(fakeFactory), true);
  fakeFactory.__prismRuntimeHash = 'cold-hot-hash-1';
  assert.equal(cli.attachRuntimeModules(fakeFactory), true);
  assert.equal(mounts, 1, 'Same factory receiving initial hash stamp must not mount twice');
  assert.equal(destroys, 0, 'Same factory receiving initial hash stamp must not destroy & recreate L1');
  cli.destroy();

  // 2) Cold-OFF -> first hot-ON video: preload="auto", CSS vars written BEFORE data-ag-prism-wallpaper="on",
  //    cobalt brand flash suppressed while decoding frame 0, then revealed atomically with fresh event on loadeddata
  const { doc: d2 } = createSettingsMiniDom();
  const patchStyle = (el) => {
    const map = new Map();
    if (!el.style) el.style = {};
    el.style.setProperty = (p, v) => { map.set(String(p), String(v)); el.style[p] = String(v); };
    el.style.getPropertyValue = (p) => map.get(String(p)) || '';
    el.style.removeProperty = (p) => { map.delete(String(p)); delete el.style[p]; };
    return el;
  };
  const html = patchStyle(d2.documentElement);
  patchStyle(d2.body);
  const origCreate2 = d2.createElement.bind(d2);
  d2.createElement = (tag) => patchStyle(origCreate2(tag));
  const origSetAttr = html.setAttribute.bind(html);
  let varsCssPresentWhenWallpaperOn = false;
  html.setAttribute = (k, v) => {
    if (k === 'data-ag-prism-wallpaper' && v === 'on') {
      varsCssPresentWhenWallpaperOn = Boolean(d2.getElementById('ag-prism-wp-vars-css')?.textContent) && Boolean(html.style.getPropertyValue('--ag-wp-glass-top-a'));
    }
    return origSetAttr(k, v);
  };
  const varsEvents = [];
  const win2 = {
    document: d2, innerWidth: 1920, innerHeight: 1080,
    location: { href: 'http://127.0.0.1/' },
    addEventListener() {}, removeEventListener() {},
    dispatchEvent(ev) { if (ev?.type === 'ag-prism-wp-vars-updated') varsEvents.push(ev.detail); },
  };
  const rt = runtimeMod.createWallpaperRuntime({
    window: win2, document: d2,
    bridge: { isOnline: () => false, call: async () => ({ ok: false }) },
    normalizeWallpaperConfig: clientMod.normalizeWallpaperConfig,
    initialState: clientMod.normalizeWallpaperConfig({ enabled: false }),
  });

  try {
    rt.applyConfig({
      enabled: true,
      schemaVersion: 2,
      adaptiveTint: true,
      slots: { dark: { source: { kind: 'local', path: 'E:/Videos/pink-anime.mp4' }, mediaType: 'video', exposure: 0.4, blurPx: 0 } },
      slotMediaUrls: { dark: 'http://127.0.0.1:52002/wallpaper/tok/1?slot=dark' },
      slotMediaTypes: { dark: 'video' },
    });

    assert.equal(varsCssPresentWhenWallpaperOn, true, 'renderMedia must populate CSS vars & vars-style tag BEFORE stamping data-ag-prism-wallpaper="on"');
    assert.equal(html.getAttribute('data-ag-prism-wallpaper'), 'on');
    assert.equal(html.getAttribute('data-ag-wp-live'), 'dark');
    assert.equal(html.getAttribute('data-ag-prism-wp-brand'), null, 'Cold-start external video waiting for frame 0 must suppress fallback cobalt brand flash');
    const vid = d2.getElementById('ag-prism-wallpaper-root')?.querySelector?.('video');
    assert.ok(vid, 'Video element must be mounted');
    assert.equal(vid.getAttribute('preload'), 'auto', 'Active wallpaper video must use preload="auto" so frame 0 decodes immediately');
    assert.equal(vid.style.opacity, '0', 'Undecoded cold video must stay hidden until frame 0 decodes');
    assert.ok(varsEvents.length >= 1, 'Cold enable must emit fresh ag-prism-wp-vars-updated event');

    // Frame 0 decodes -> reveals cleanly
    vid.readyState = 2;
    vid.dispatchEvent({ type: 'loadeddata' });
    assert.equal(vid.style.opacity, '', 'Video must reveal cleanly once loadeddata fires');
  } finally {
    rt.destroy();
  }

  // 3) wallpaper-hud.js: closing/destroying HUD mid-drag unbinds all window pointer listeners (0 leak)
  const hudMod = require(path.join(WP_DIR, 'wallpaper-hud.js'));
  const { doc: d3 } = createSettingsMiniDom();
  const winPtr = new Map();
  const win3 = {
    document: d3, innerWidth: 1280, innerHeight: 720,
    addEventListener(ev, fn) { if (!winPtr.has(ev)) winPtr.set(ev, new Set()); winPtr.get(ev).add(fn); },
    removeEventListener(ev, fn) { winPtr.get(ev)?.delete(fn); },
  };
  const hud = hudMod.createWallpaperHud({
    window: win3, document: d3,
    client: {
      getState: () => ({ enabled: true, activeSlotKey: 'dark', slots: { dark: { stage: 'melt', directorMood: 'auto', exposure: 0.4, blurPx: 0 } } }),
      subscribe: () => () => {},
      previewVisualVars() {},
      handleCommand: () => ({ ok: true }),
    },
    bridge: { isOnline: () => false },
  });
  hud.open();
  const hudRoot = d3.getElementById(hudMod.HUD_ROOT_ID);
  const dragBar = hudRoot?.querySelector?.('.hud-fresnel-pill');
  assert.ok(dragBar, 'HUD drag pill bar must exist when open');
  dragBar.dispatchEvent({ type: 'pointerdown', clientX: 900, clientY: 660, target: dragBar });
  assert.equal(winPtr.get('pointermove')?.size || 0, 1, 'Drag start must bind window pointermove');
  assert.equal(winPtr.get('pointerup')?.size || 0, 1, 'Drag start must bind window pointerup');
  assert.equal(winPtr.get('pointercancel')?.size || 0, 1, 'Drag start must bind window pointercancel');
  hud.close();
  assert.equal(winPtr.get('pointermove')?.size || 0, 0, 'HUD close mid-drag must unbind window pointermove');
  assert.equal(winPtr.get('pointerup')?.size || 0, 0, 'HUD close mid-drag must unbind window pointerup');
  assert.equal(winPtr.get('pointercancel')?.size || 0, 0, 'HUD close mid-drag must unbind window pointercancel');
  hud.destroy();
});

test('Topbar dropdown stacking & surface regression: TOP_ROW_SEL lifts z-index above inset-shell z-50 clusters while yielding to dialogs/controls, clears inner title-menu-bar blur, attaches ECO_GATE to html, and styles occluder dropdown', () => {
  const { WALLPAPER_CSS } = opticsCss;
  const { STAGE_CSS_RULES } = opticsStages;
  const { SURFACE_CSS_RULES } = opticsSurfaces;
  const stageCss = STAGE_CSS_RULES.join('\n');

  // 1) TOP_ROW_SEL establishes z-index: 55 (> sidebar auto, > header 40, > inset-shell z-50 clusters) & overflow: visible, while < z-60/z-[5000]/z-[9000]
  const topRowGlassRule = STAGE_CSS_RULES.find((r) => r.includes('var(--ag-wp-glass-top-a,0.68)*1.08') && r.includes('backdrop-filter:blur(12px)'));
  assert.ok(topRowGlassRule, 'Must find TOP_ROW_SEL dark glass rule');
  assert.ok(
    topRowGlassRule.includes('position:relative!important;z-index:55!important;overflow:visible!important;'),
    'TOP_ROW_SEL must lift Row 1 stacking context above .agy-inset-shell z-50 clusters without occluding dialogs/window controls'
  );

  // 2) Inner [data-testid="title-menu-bar"] strip rule strictly beats TOP_ROW_SEL(WP_D7) specificity (0,13,3) via >= (0,14,2)
  const innerStripRule = STAGE_CSS_RULES.find((r) => r.includes('.agy-shell div.shrink-0.flex.flex [data-testid="title-menu-bar"]') && r.includes('backdrop-filter:none !important;'));
  assert.ok(innerStripRule, 'Inner [data-testid="title-menu-bar"] blur-strip rule must repeat .flex to strictly beat TOP_ROW_SEL(WP_D7) specificity');

  // 2b) ECO guard for inner title-menu-bar must attach ECO_GATE directly to html (WP_9 + ECO_GATE), NEVER to div.shrink-0.flex.flex
  const innerEcoRule = STAGE_CSS_RULES.find(
    (r) => r.includes('.agy-shell div.shrink-0.flex.flex [data-testid="title-menu-bar"]{background:transparent !important}') && r.includes(':is([data-ag-cs-perf-mode="performance"],[data-ag-cs-motion="off"])')
  );
  assert.ok(innerEcoRule, 'ECO guard for inner title-menu-bar must attach ECO_GATE on html before .agy-shell div.shrink-0.flex.flex');
  assert.match(
    innerEcoRule,
    /^html(?:\[data-ag-wp-live\]){9}:is\(\[data-ag-cs-perf-mode="performance"\],\[data-ag-cs-motion="off"\]\) \.agy-shell div\.shrink-0\.flex\.flex \[data-testid="title-menu-bar"\]/,
    'ECO_GATE must be attached to html root, never to descendant div.shrink-0.flex.flex'
  );
  assert.equal(
    stageCss.includes('div.shrink-0.flex.flex:is('),
    false,
    'ECO_GATE must NEVER be attached to div.shrink-0.flex.flex'
  );

  // 3) WP_D2 div.bg-sidebar glass rule must exclude .surface-opaque menus; SURFACE_CSS_RULES styles & Eco-guards [data-browser-occluder="true"] dropdown
  assert.ok(WALLPAPER_CSS.includes('.agy-shell div.bg-sidebar:not(.shrink-0,.surface-opaque)'), 'WP_D2 div.bg-sidebar rule must exclude .surface-opaque popups');
  const surfMenuRule = SURFACE_CSS_RULES.find((r) => r.includes('[data-testid="title-menu-bar"] [data-browser-occluder="true"]') && r.includes('backdrop-filter:blur('));
  const ecoMenuRule = SURFACE_CSS_RULES.find((r) => r.includes('[data-testid="title-menu-bar"] [data-browser-occluder="true"]') && r.includes('backdrop-filter:none !important;'));
  assert.ok(surfMenuRule, 'SURFACE_CSS_RULES must style title-menu-bar [data-browser-occluder="true"] dropdown with frosted glass');
  assert.ok(ecoMenuRule, 'SURFACE_CSS_RULES must disable backdrop-filter on title-menu-bar dropdown in Eco/reduced-motion mode');
  assert.ok(stageCss.includes('position:relative!important;z-index:55!important;overflow:visible!important;'));
});
