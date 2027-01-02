// Wave 2 regression tests: Issue #543 (silver glass composerPrismRim + camp spinnerTone) & Issue #552 (titlebarIconBlend) + Ch32 syncSnowEnh hook
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { readUiRuntimeSource } from './helpers/read-ui-runtime.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');

const ALL_11_LOCALES = ['zh-CN', 'zh-TW', 'ja', 'ko', 'en', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR'];
const NON_CJK_LOCALES = ['ko', 'en', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR'];
const CJK_RE = /[\u3400-\u9FFF\uF900-\uFAFF]/;

function makeSilverCanvasSandbox(htmlAttrs = {}) {
  const attrs = new Map(Object.entries(htmlAttrs));
  const gradients = [];
  const strokes = [];
  const makeGrad = () => {
    const stops = [];
    const g = {
      stops,
      addColorStop(o, c) { stops.push([o, c]); },
    };
    gradients.push(g);
    return g;
  };
  const fakeCtx = {
    globalAlpha: 1,
    lineWidth: 1,
    strokeStyle: null,
    clearRect() {},
    save() {},
    restore() {},
    translate() {},
    beginPath() {},
    roundRect() {},
    rect() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    closePath() {},
    clip() {},
    fillRect() {},
    createRadialGradient: () => makeGrad(),
    createLinearGradient: () => makeGrad(),
    stroke() {
      strokes.push({ alpha: this.globalAlpha, strokeStyle: this.strokeStyle });
    },
  };
  const boxAttrs = new Map([['data-ag-cs-prism-box', '1']]);
  let canvasNode = null;
  const box = {
    nodeType: 1,
    isConnected: true,
    scrollTop: 0,
    scrollHeight: 60,
    clientHeight: 60,
    className: 'surface-composer-card',
    classList: { contains: (c) => c === 'surface-composer-card' },
    style: { setProperty() {}, removeProperty() {} },
    getAttribute: (k) => (boxAttrs.has(k) ? boxAttrs.get(k) : null),
    setAttribute: (k, v) => boxAttrs.set(k, String(v)),
    removeAttribute: (k) => boxAttrs.delete(k),
    getBoundingClientRect: () => ({ left: 100, top: 100, right: 400, bottom: 180, width: 300, height: 80 }),
    querySelector: (s) => (s === ':scope > .ag-cs-prism-rim-cv' || s === '.ag-cs-prism-rim-cv' ? canvasNode : null),
    appendChild(el) {
      canvasNode = el;
      el.parentElement = box;
      el.isConnected = true;
      return el;
    },
  };
  const html = {
    style: { getPropertyValue: () => '' },
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    setAttribute: (k, v) => attrs.set(k, String(v)),
    removeAttribute: (k) => attrs.delete(k),
    addEventListener() {},
    removeEventListener() {},
  };
  let rafCb = null;
  const doc = {
    hidden: false,
    documentElement: html,
    body: { addEventListener() {}, removeEventListener() {} },
    createElement(tag) {
      if (tag === 'canvas') {
        return {
          tagName: 'CANVAS',
          className: '',
          width: 0,
          height: 0,
          style: {},
          isConnected: false,
          setAttribute() {},
          getContext: () => fakeCtx,
          remove() { this.isConnected = false; canvasNode = null; },
        };
      }
      return { style: {}, setAttribute() {}, remove() {} };
    },
    querySelectorAll(sel) {
      if (sel.includes('data-ag-cs-prism-box')) return [box];
      if (sel === '.ag-cs-prism-rim-cv') return canvasNode ? [canvasNode] : [];
      return [];
    },
    getElementById: () => null,
    addEventListener() {},
    removeEventListener() {},
  };
  const win = {
    document: doc,
    devicePixelRatio: 1,
    innerWidth: 1440,
    innerHeight: 900,
    performance: { now: () => 100 },
    requestAnimationFrame(fn) { rafCb = fn; return 1; },
    cancelAnimationFrame() { rafCb = null; },
    getComputedStyle: () => ({ borderTopLeftRadius: '14px', overflowY: 'visible', getPropertyValue: () => '' }),
    addEventListener() {},
    removeEventListener() {},
  };
  const sandbox = {
    ...win,
    window: null,
    globalThis: null,
    setTimeout,
    clearTimeout,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    WeakSet,
    WeakMap,
    RegExp,
    parseFloat,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'prism-rim-canvas.js'), 'utf8'), sandbox, { filename: 'prism-rim-canvas.js' });
  return { sandbox, html, gradients, strokes, flushRaf: () => { const f = rafCb; rafCb = null; if (f) f(120); } };
}

test('Issue #543 prism-rim-canvas renders crisp silver glass palette in dark & light modes without mono 0.58 dimming or wallpaper tint override', () => {
  // 1) Dark silver overrides wallpaper tint and keeps full alpha (1.0)
  const dk = makeSilverCanvasSandbox({
    'data-ag-cs-prism-rim': 'silver',
    'data-ag-cs-accent': 'follow',
    'data-ag-cs-ambient': '100',
    'data-ag-prism-wallpaper': 'on',
    'data-ag-wp-tint': '1',
  });
  const rimUpdates = [];
  const ctlDk = dk.sandbox.__agPrismRimCanvas.createPrismRimCanvasController({
    isDestroyed: () => false,
    isAllowed: () => true,
    isDarkTheme: () => true,
    motionReduced: () => false,
    getAmbientIntensity: () => 100,
    getAccentTone: () => 'follow',
    canMountRealCanvas: () => true,
    setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
    runGuardedMut: (fn) => fn(),
    onComposerRimUpdate: (info) => rimUpdates.push(info),
  });
  ctlDk.onPointerMove({ clientX: 250, clientY: 110, target: {} });
  dk.flushRaf();
  assert.ok(dk.strokes.length > 0, 'silver rim must draw canvas strokes');
  assert.equal(dk.strokes[0].alpha, 1, 'silver rim must NOT be dimmed by mono 0.58 factor');
  const stopColorsDk = dk.strokes[0].strokeStyle.stops.map((s) => s[1]);
  assert.deepEqual(stopColorsDk, [
    'rgba(255,255,255,.98)',
    '#F1F5F9',
    '#CBD5E1',
    'rgba(203,213,225,.28)',
    'rgba(203,213,225,0)',
  ]);
  assert.equal(rimUpdates[rimUpdates.length - 1]?.toneKey, 'silver');
  ctlDk.teardown();

  // 2) Light silver renders translucent silver-slate cut light
  const lt = makeSilverCanvasSandbox({
    'data-ag-cs-prism-rim': 'silver',
    'data-ag-cs-theme': 'light',
    'data-ag-cs-ambient': '100',
  });
  const ctlLt = lt.sandbox.__agPrismRimCanvas.createPrismRimCanvasController({
    isDestroyed: () => false,
    isAllowed: () => true,
    isDarkTheme: () => false,
    motionReduced: () => false,
    getAmbientIntensity: () => 100,
    getAccentTone: () => 'follow',
    canMountRealCanvas: () => true,
    setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
    runGuardedMut: (fn) => fn(),
  });
  ctlLt.onPointerMove({ clientX: 250, clientY: 110, target: {} });
  lt.flushRaf();
  assert.ok(lt.strokes.length > 0, 'light silver rim must draw canvas strokes');
  const stopColorsLt = lt.strokes[0].strokeStyle.stops.map((s) => s[1]);
  assert.deepEqual(stopColorsLt, [
    'rgba(255,255,255,.98)',
    '#E2E8F0',
    '#94A3B8',
    '#64748B',
    '#64748B00',
  ]);
  ctlLt.teardown();
});

test('Issue #543 + #552 style.css rules, ui-runtime.js attrs/row-camp/Ch32 hook, and teardown.cjs zero-residue cleanup', () => {
  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  assert.equal(css.includes(':has('), false, 'style.css must maintain 0 :has(');
  assert.equal(/[^\x00-\x7F]/.test(css), false, 'style.css must stay 100% ASCII');

  // Silver liftoff ring & silver fallback rim
  assert.ok(css.includes('html[data-ag-cs-style][data-ag-cs-prism-rim="silver"]{--_ps:'));
  assert.ok(css.includes('[data-ag-cs-prism-rim="silver"]{& .ag-cs-liftoff-ring'));
  assert.ok(css.includes('html[data-ag-cs-style][data-ag-cs-theme="light"][data-ag-cs-prism-rim="silver"]'));

  // Camp-colored spinner & cancel-button across all 5 camps in both dark and light
  assert.ok(css.includes('html[data-ag-cs-style][data-ag-cs-spinner-tone="camp"] :is([data-ag-cs-pane-camp],[data-ag-cs-row-camp])'));
  assert.ok(css.includes('html[data-ag-cs-style][data-ag-cs-theme="light"][data-ag-cs-spinner-tone="camp"]'));
  for (const camp of ['gemini', 'claude', 'openai', 'antigravity', 'deepseek']) {
    assert.ok(
      css.includes(`[data-ag-cs-pane-camp="${camp}"],[data-ag-cs-row-camp="${camp}"]`),
      `Missing camp spinner rule for ${camp}`
    );
  }

  // Titlebar third-party extension icon blend dark & light + 160ms hover/focus-visible restore
  assert.ok(css.includes('html[data-ag-cs-style][data-ag-cs-tb-icon-blend="on"] [data-testid="pane-titlebar-toolbar"] [data-testid="titlebar-extension-shortcut"]'));
  assert.ok(css.includes('transition:filter 160ms ease,opacity 160ms ease'));
  assert.ok(css.includes('[data-testid="titlebar-extension-shortcut"]:is(:hover,:focus-visible) :is(img,svg){filter:none;opacity:1}'));
  assert.ok(css.includes('html[data-ag-cs-style][data-ag-cs-theme="light"][data-ag-cs-tb-icon-blend="on"]'));

  // ui-runtime.js contracts
  const rt = readUiRuntimeSource();
  assert.ok(rt.includes('W.__agPrismSyncSnowEnh = syncSnowEnh;'), 'ui-runtime.js must expose W.__agPrismSyncSnowEnh for Ch32');
  assert.ok(rt.includes('PrismSyncSnowEnh'), 'ui-runtime.js destroy() must delete __agPrismSyncSnowEnh');
  assert.ok(rt.includes('prism-rim|spinner-tone|tb-icon-blend'), 'CS_BASE_S must sync prism-rim, spinner-tone, tb-icon-blend');
  assert.ok(rt.includes("setAttrIfChanged(row, 'data-ag-cs-row-camp', paneBrand)"), 'ui-runtime.js must mirror open pane camp onto sidebar/partition rows');
  assert.ok(rt.includes('row-camp'), 'ui-runtime.js destroy/extTheme must clear data-ag-cs-row-camp');

  // teardown.cjs cleanup coverage
  const td = fs.readFileSync(path.join(ROOT, 'src', 'channels', 'teardown.cjs'), 'utf8');
  for (const sym of [
    '__agPrismSyncSnowEnh',
    'data-ag-cs-prism-rim',
    'data-ag-cs-spinner-tone',
    'data-ag-cs-tb-icon-blend',
    'data-ag-cs-row-camp',
    'data-ag-cs-pane-camp',
  ]) {
    assert.ok(td.includes(sym), `teardown.cjs missing cleanup for ${sym}`);
  }
});

test('Issue #543 + #552 Dock controls, keyToTab/formatModVal, and 11-locale i18n zero-CJK gate', () => {
  const v3Cjk = require('../vendor/prism-dock/dock-i18n-v3-cjk.js');
  const v3Latin = require('../vendor/prism-dock/dock-i18n-v3-latin.js');
  const allPacks = { ...v3Cjk.packs, ...v3Latin.packs };
  const keys = [
    'wsPrismRimOn',
    'wsPrismRimSilver',
    'appSpinnerTone',
    'appSpinnerToneDesc',
    'ao.camp',
    'appTitlebarIconBlend',
    'appTitlebarIconBlendDesc',
  ];
  for (const loc of ALL_11_LOCALES) {
    for (const k of keys) {
      const val = allPacks[loc]?.[k];
      assert.ok(typeof val === 'string' && val.length > 0, `Missing ${k} for ${loc}`);
      if (NON_CJK_LOCALES.includes(loc)) {
        assert.equal(CJK_RE.test(val), false, `CJK leak in ${loc}.${k}: ${val}`);
      }
    }
  }

  // dock-host-trigger keyToTab + formatModVal routing
  const ht = require('../vendor/prism-dock/dock-host-trigger.js');
  assert.equal(ht.keyToTab('spinnerTone'), 'appearance');
  assert.equal(ht.keyToTab('titlebarIconBlend'), 'appearance');
  assert.equal(ht.keyToTab('chatFontWeight'), 'appearance');
  assert.equal(ht.keyToTab('composerPrismRim'), 'workspace');
  const fakeT = (k) => allPacks.en[k] || k;
  assert.equal(ht.formatModVal(fakeT, 'en', (x) => x, 'composerPrismRim', 'on'), 'Rainbow');
  assert.equal(ht.formatModVal(fakeT, 'en', (x) => x, 'composerPrismRim', 'silver'), 'Silver Glass');
  assert.equal(ht.formatModVal(fakeT, 'en', (x) => x, 'spinnerTone', 'camp'), 'Model Family');
  assert.equal(ht.formatModVal(fakeT, 'en', (x) => x, 'chatFontWeight', 'medium'), 'Medium');

  // dock-tab-appearance search items: titlebarIconBlend & spinnerTone are NOT collapsed when Ch22 visualAccents is off
  const appTab = require('../vendor/prism-dock/dock-tab-appearance.js');
  const items = appTab.getSearchItems({
    state: { config: { userBubbleStyle: 'classic', permissionIconTone: 'off', titlebarIconBlend: true, spinnerTone: 'classic' } },
    t: fakeT,
  });
  const byKey = Object.fromEntries(items.map((it) => [it.key, it]));
  assert.equal(byKey.userBubbleStyle.collapsed, true);
  assert.equal(byKey.permissionIconTone.collapsed, true);
  assert.equal(byKey.titlebarIconBlend.collapsed, false, 'titlebarIconBlend must not be collapsed by Ch22 vaOff');
  assert.equal(byKey.spinnerTone.collapsed, false, 'spinnerTone must not be collapsed by Ch22 vaOff');
  assert.equal(byKey.chatFontWeight.collapsed, false);
});
