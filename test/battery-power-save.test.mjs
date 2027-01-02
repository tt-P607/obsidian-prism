import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { readCommonCs, readCsEntries } from './helpers/read-cs-sources.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const cdp = require(path.join(ROOT, 'cdp.js'));
const rmGuard = require(path.join(ROOT, 'src', 'runtime', 'reduced-motion-guard.js'));
const domBusMod = require(path.join(ROOT, 'src', 'runtime', 'dom-bus.js'));
const batteryGuard = require(path.join(ROOT, 'src', 'runtime', 'battery-power-guard.js'));

function createMockDocAndWin(opts = {}) {
  const attrs = new Map(Object.entries(opts.initialAttrs || {}));
  const docEl = {
    tagName: 'HTML',
    nodeType: 1,
    dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); },
    removeAttribute(k) { attrs.delete(k); },
  };
  const bodyAttrs = new Map();
  const body = {
    tagName: 'BODY',
    nodeType: 1,
    dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    setAttribute(k, v) { bodyAttrs.set(k, String(v)); },
    getAttribute(k) { return bodyAttrs.has(k) ? bodyAttrs.get(k) : null; },
    hasAttribute(k) { return bodyAttrs.has(k); },
    removeAttribute(k) { bodyAttrs.delete(k); },
  };
  const winListeners = new Map();
  const docListeners = new Map();
  const addL = (map) => (ev, fn) => {
    if (!map.has(ev)) map.set(ev, new Set());
    map.get(ev).add(fn);
  };
  const remL = (map) => (ev, fn) => {
    map.get(ev)?.delete(fn);
  };
  const disp = (map) => (ev) => {
    const type = ev?.type;
    const set = map.get(type);
    if (set) for (const fn of [...set]) fn(ev);
    return true;
  };

  let getBatteryCalls = 0;
  let charging = opts.charging ?? true;
  const bmListeners = new Map();
  const batteryManager = {
    get charging() { return charging; },
    addEventListener: addL(bmListeners),
    removeEventListener: remL(bmListeners),
  };

  const nav = {
    language: 'en-US',
    languages: ['en-US'],
  };
  if (opts.hasBatteryApi !== false) {
    nav.getBattery = () => {
      getBatteryCalls += 1;
      if (opts.rejectBattery) return Promise.reject(new Error('battery_unavailable'));
      if (opts.deferBattery) return opts.deferBattery;
      return Promise.resolve(batteryManager);
    };
  }

  const win = {
    navigator: nav,
    CustomEvent: class CustomEvent {
      constructor(type, init) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
    Event: class Event {
      constructor(type) { this.type = type; }
    },
    matchMedia: () => ({ matches: Boolean(opts.systemReducedMotion), addEventListener() {}, removeEventListener() {} }),
    addEventListener: addL(winListeners),
    removeEventListener: remL(winListeners),
    dispatchEvent: disp(winListeners),
    __agPrismReducedMotionGuard: rmGuard,
    __agPrismReducedMotion: rmGuard.isReducedMotion,
    __agPrismDomBus: domBusMod,
  };
  const doc = {
    documentElement: docEl,
    body,
    head: { appendChild() {} },
    hidden: false,
    defaultView: win,
    createElement: (tag) => ({
      tagName: String(tag).toUpperCase(),
      nodeType: 1,
      id: '',
      className: '',
      textContent: '',
      style: { setProperty() {}, removeProperty() {} },
      classList: { add() {}, remove() {}, contains: () => false },
      setAttribute(k, v) { if (k === 'id') this.id = String(v); },
      getAttribute: () => null,
      hasAttribute: () => false,
      removeAttribute() {},
      appendChild(c) { return c; },
      remove() {},
    }),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: addL(docListeners),
    removeEventListener: remL(docListeners),
    dispatchEvent: disp(docListeners),
  };
  win.document = doc;

  return {
    win,
    doc,
    docEl,
    attrs,
    batteryManager,
    bmListeners,
    getGetBatteryCalls: () => getBatteryCalls,
    setCharging(next) {
      charging = Boolean(next);
      const set = bmListeners.get('chargingchange');
      if (set) for (const fn of [...set]) fn({ type: 'chargingchange' });
    },
    listenerCount: () => bmListeners.get('chargingchange')?.size || 0,
  };
}

const flushMicrotasks = () => new Promise((r) => setImmediate(r));

test('Issue #315 batterySaver: static redlines, 4-platform schema sync, and Dock 9-locale parity', () => {
  const srcPath = path.join(ROOT, 'src', 'runtime', 'battery-power-guard.js');
  const src = fs.readFileSync(srcPath, 'utf8');
  assert.ok(src.split(/\r?\n/).length <= 800 && Buffer.byteLength(src, 'utf8') <= 40960);
  assert.equal(/\b(?:require|child_process|powershell|wmic|Win32_Battery|Emulation\.)\b/i.test(src), false, 'Must use pure navigator.getBattery() with 0 external processes or Emulation.* CDP');
  assert.ok(cdp.RUNTIME_PARTS.includes('src/runtime/battery-power-guard.js'));

  // Schema & 4-platform alignment
  assert.equal(cdp.CONFIG_SCHEMA.batterySaver.default, 'off');
  assert.equal(cdp.CONFIG_SCHEMA.batterySaver.dockOnly, true);
  assert.equal(cdp.DEFAULT_CONFIG.batterySaver, 'off');
  assert.equal(cdp.reconcileConfigAliases({ batterySaver: true }).batterySaver, 'on');
  assert.equal(cdp.reconcileConfigAliases({ batterySaver: false }).batterySaver, 'off');

  const exampleCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.example.json'), 'utf8'));
  assert.equal(exampleCfg.batterySaver, 'off');

  const csText = readCommonCs();
  const csEntries = readCsEntries('common');
  const swiftBuf = fs.readFileSync(path.join(ROOT, 'installer', 'macos', 'Common', 'CdpClient.swift'));
  const swiftSsot = fs.readFileSync(path.join(ROOT, 'installer', 'macos', 'Common', 'GeneratedSsot.g.swift'), 'utf8');
  assert.ok(csText.includes('"batterySaver"'));
  assert.ok((swiftBuf.toString('utf8') + '\n' + swiftSsot).includes('"batterySaver"'));
  for (const e of csEntries) {
    assert.ok(e.buf.length <= 230283, `${e.rel} ${e.buf.length} B exceeds ratchet`);
  }
  assert.ok(swiftBuf.length <= 121111, `CdpClient.swift ${swiftBuf.length} B exceeds ratchet`);

  // Dock 9-locale i18n parity & 0 Hanzi in non-CJK
  const i18nBox = {};
  i18nBox.window = i18nBox.globalThis = i18nBox;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'vendor', 'prism-dock', 'dock-i18n-v2-cjk.js'), 'utf8'), i18nBox);
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'vendor', 'prism-dock', 'dock-i18n-v2-latin.js'), 'utf8'), i18nBox);
  const packs = i18nBox.__agPrismDockI18n.packs;
  for (const loc of ['zh-CN', 'zh-TW', 'ja', 'ko', 'en', 'es', 'fr', 'de', 'tr']) {
    assert.ok(typeof packs[loc]?.appBatterySaver === 'string' && packs[loc].appBatterySaver.trim(), `${loc} missing appBatterySaver`);
    assert.ok(typeof packs[loc]?.appBatterySaverDesc === 'string' && packs[loc].appBatterySaverDesc.trim(), `${loc} missing appBatterySaverDesc`);
  }
  for (const loc of ['en', 'es', 'fr', 'de', 'tr']) {
    assert.equal(/[\u4e00-\u9fff]/.test(packs[loc].appBatterySaver + packs[loc].appBatterySaverDesc), false, `${loc} must not contain CJK Hanzi`);
  }
});

test('battery-power-guard: off mode = 0 calls/listeners, missing/rejected API = no-op, AC = no-op', async () => {
  // 1) batterySaver === 'off' -> 0 getBattery calls, 0 listeners
  const offEnv = createMockDocAndWin({ charging: false, initialAttrs: { 'data-ag-cs-motion': 'ultra', 'data-ag-cs-perf-mode': 'balanced' } });
  const offCtl = batteryGuard.mountBatteryPowerGuard({ win: offEnv.win, doc: offEnv.doc, enabled: false });
  await flushMicrotasks();
  assert.equal(offEnv.getGetBatteryCalls(), 0, 'batterySaver=off must never call navigator.getBattery()');
  assert.equal(offEnv.listenerCount(), 0);
  assert.equal(offCtl.isSaving(), false);
  assert.equal(offEnv.docEl.getAttribute('data-ag-cs-motion'), 'ultra');
  assert.equal(offEnv.docEl.getAttribute('data-ag-cs-perf-mode'), 'balanced');
  offCtl.destroy();

  // 2) Missing getBattery (desktop) -> silent no-op
  const deskEnv = createMockDocAndWin({ hasBatteryApi: false, initialAttrs: { 'data-ag-cs-motion': 'ultra', 'data-ag-cs-perf-mode': 'balanced' } });
  const deskCtl = batteryGuard.mountBatteryPowerGuard({ win: deskEnv.win, doc: deskEnv.doc, enabled: 'on' });
  await flushMicrotasks();
  assert.equal(deskCtl.isSaving(), false);
  assert.equal(deskEnv.docEl.getAttribute('data-ag-cs-motion'), 'ultra');
  deskCtl.destroy();

  // 3) Rejected getBattery -> silent no-op
  const rejEnv = createMockDocAndWin({ rejectBattery: true, initialAttrs: { 'data-ag-cs-motion': 'ultra', 'data-ag-cs-perf-mode': 'balanced' } });
  const rejCtl = batteryGuard.mountBatteryPowerGuard({ win: rejEnv.win, doc: rejEnv.doc, enabled: true });
  await flushMicrotasks();
  assert.equal(rejCtl.isSaving(), false);
  rejCtl.destroy();

  // 4) Charging === true (AC) -> silent no-op
  const acEnv = createMockDocAndWin({ charging: true, initialAttrs: { 'data-ag-cs-motion': 'ultra', 'data-ag-cs-perf-mode': 'balanced' } });
  const acCtl = batteryGuard.mountBatteryPowerGuard({ win: acEnv.win, doc: acEnv.doc, enabled: true });
  await flushMicrotasks();
  assert.equal(acEnv.getGetBatteryCalls(), 1);
  assert.equal(acEnv.listenerCount(), 1);
  assert.equal(acCtl.isSaving(), false);
  assert.equal(acEnv.docEl.getAttribute('data-ag-cs-motion'), 'ultra');
  assert.equal(acEnv.docEl.getAttribute('data-ag-cs-perf-mode'), 'balanced');
  acCtl.destroy();
  assert.equal(acEnv.listenerCount(), 0);
});

test('battery-power-guard: unplugged overrides motion/perf & ignoreReducedMotion, restores losslessly on AC/off/destroy', async () => {
  const env = createMockDocAndWin({
    charging: true,
    systemReducedMotion: false,
    initialAttrs: {
      'data-ag-cs-motion': 'ultra',
      'data-ag-cs-perf-mode': 'balanced',
      'data-ag-cs-ignore-rm': '1',
    },
  });
  const rmEvents = [];
  const perfEvents = [];
  env.win.addEventListener('ag-prism-rm-change', (e) => rmEvents.push(e.detail));
  env.win.addEventListener('ag-prism-perf-mode-change', (e) => perfEvents.push(e.detail));

  const ctl = batteryGuard.mountBatteryPowerGuard({ win: env.win, doc: env.doc, enabled: true });
  await flushMicrotasks();
  assert.equal(ctl.isSaving(), false);
  assert.equal(rmGuard.isReducedMotion(env.doc, env.win), false);

  // Unplug AC -> battery saving active, overrides ignoreReducedMotion
  env.setCharging(false);
  assert.equal(ctl.isSaving(), true);
  assert.equal(env.docEl.getAttribute('data-ag-cs-battery-saving'), '1');
  assert.equal(env.docEl.getAttribute('data-ag-cs-motion'), 'off');
  assert.equal(env.docEl.getAttribute('data-ag-cs-perf-mode'), 'performance');
  assert.equal(rmGuard.isReducedMotion(env.doc, env.win), true, 'Battery off-AC must override ignoreReducedMotion');
  assert.equal(rmEvents.at(-1)?.reduced, true);
  assert.equal(perfEvents.at(-1)?.mode, 'performance');

  // Plug AC back in -> lossless restore
  env.setCharging(true);
  assert.equal(ctl.isSaving(), false);
  assert.equal(env.docEl.hasAttribute('data-ag-cs-battery-saving'), false);
  assert.equal(env.docEl.getAttribute('data-ag-cs-motion'), 'ultra');
  assert.equal(env.docEl.getAttribute('data-ag-cs-perf-mode'), 'balanced');
  assert.equal(rmGuard.isReducedMotion(env.doc, env.win), false);
  assert.equal(perfEvents.at(-1)?.mode, 'balanced');

  // Unplug again -> active, then toggle batterySaver off -> restores & unbinds listeners
  env.setCharging(false);
  assert.equal(ctl.isSaving(), true);
  ctl.setEnabled(false);
  assert.equal(ctl.isSaving(), false);
  assert.equal(env.listenerCount(), 0);
  assert.equal(env.docEl.getAttribute('data-ag-cs-motion'), 'ultra');
  assert.equal(env.docEl.getAttribute('data-ag-cs-perf-mode'), 'balanced');

  // Manual motionLevel === 'off' keeps highest priority even after AC returns
  const manEnv = createMockDocAndWin({
    charging: false,
    initialAttrs: { 'data-ag-cs-motion': 'off', 'data-ag-cs-perf-mode': 'quality' },
  });
  const manCtl = batteryGuard.mountBatteryPowerGuard({
    win: manEnv.win,
    doc: manEnv.doc,
    enabled: true,
    baseline: { motionLevel: 'off', performanceMode: 'quality' },
  });
  await flushMicrotasks();
  assert.equal(manEnv.docEl.getAttribute('data-ag-cs-motion'), 'off');
  assert.equal(manEnv.docEl.getAttribute('data-ag-cs-perf-mode'), 'performance');
  manEnv.setCharging(true);
  assert.equal(manEnv.docEl.getAttribute('data-ag-cs-motion'), 'off');
  assert.equal(manEnv.docEl.getAttribute('data-ag-cs-perf-mode'), 'quality');
  manCtl.destroy();

  // Late getBattery() resolution after destroy() must remain a complete no-op
  let resolveLate;
  const latePromise = new Promise((r) => { resolveLate = r; });
  const lateEnv = createMockDocAndWin({
    deferBattery: latePromise,
    initialAttrs: { 'data-ag-cs-motion': 'standard', 'data-ag-cs-perf-mode': 'balanced' },
  });
  const lateCtl = batteryGuard.mountBatteryPowerGuard({ win: lateEnv.win, doc: lateEnv.doc, enabled: true });
  lateCtl.destroy();
  resolveLate({ charging: false, addEventListener() { throw new Error('must_not_attach'); }, removeEventListener() {} });
  await flushMicrotasks();
  assert.equal(lateEnv.docEl.getAttribute('data-ag-cs-motion'), 'standard');
  assert.equal(lateEnv.docEl.hasAttribute('data-ag-cs-battery-saving'), false);
});

test('Ch1 runtime integration: batterySaver=on transients never mutate config, survive configRefresh, restore on AC, and teardown cleanly', async () => {
  const ch1Expr = cdp.buildInjectExpression({ ...cdp.DEFAULT_CONFIG, language: 'auto', batterySaver: 'off' }, { noDiskCache: true });
  assert.ok(Buffer.byteLength(ch1Expr, 'utf8') < 512000);

  const env = createMockDocAndWin({ charging: false });
  const sb = {
    window: null,
    globalThis: null,
    self: null,
    document: env.doc,
    HTMLElement: class MockHTMLElement {},
    Event: env.win.Event,
    CustomEvent: env.win.CustomEvent,
    InputEvent: class InputEvent extends env.win.Event {},
    location: { href: 'vscode-file://antigravity/index.html', pathname: '/' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: env.win.navigator,
    performance: { now: () => Date.now() },
    addEventListener: env.win.addEventListener,
    removeEventListener: env.win.removeEventListener,
    dispatchEvent: env.win.dispatchEvent,
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    matchMedia: env.win.matchMedia,
    Map, Set, WeakMap, WeakSet, Array, Object, String, Number, Boolean, Math, Date, JSON, RegExp, Error, Promise, Intl,
    Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, TextEncoder, TextDecoder, URL, atob, btoa,
  };
  sb.window = sb.globalThis = sb.self = sb;
  env.doc.defaultView = sb;
  let wireWrites = 0;
  sb.__agPrismTestSetting = () => { wireWrites += 1; };

  try {
    const ch1Res = vm.runInNewContext(ch1Expr, sb);
    assert.equal(ch1Res.status, 'ok');
    assert.ok(sb.__agPrismBatteryPowerGuard, 'Ch1 must expose __agPrismBatteryPowerGuard');
    assert.equal(env.getGetBatteryCalls(), 0, 'Default batterySaver=off must do 0 getBattery() calls on boot');

    // Enable batterySaver='on' via refreshConfig while unplugged (charging=false)
    const userCfg = { ...cdp.DEFAULT_CONFIG, motionLevel: 'ultra', performanceMode: 'balanced', ignoreReducedMotion: true, batterySaver: 'on', binding: '__agPrismTestSetting' };
    sb.__agPrism.refreshConfig(userCfg);
    await flushMicrotasks();

    assert.equal(env.getGetBatteryCalls(), 1);
    assert.equal(env.docEl.getAttribute('data-ag-cs-battery-saving'), '1');
    assert.equal(env.docEl.getAttribute('data-ag-cs-motion'), 'off');
    assert.equal(env.docEl.getAttribute('data-ag-cs-perf-mode'), 'performance');
    assert.equal(sb.__agPrismReducedMotion(env.doc, sb), true, '__agPrismReducedMotion must override ignoreReducedMotion on battery');
    assert.equal(sb.__agPrism.getState().cfg.motionLevel, 'ultra', 'Persisted/user cfg.motionLevel must never be overwritten');
    assert.equal(sb.__agPrism.getState().cfg.performanceMode, 'balanced', 'Persisted/user cfg.performanceMode must never be overwritten');
    assert.equal(wireWrites, 0, 'Battery state transition must NEVER write config.json');

    // Incremental configRefresh must preserve battery-saving performance override
    const refExpr = cdp.buildConfigRefreshExpression(userCfg);
    vm.runInNewContext(refExpr, sb);
    assert.equal(env.docEl.getAttribute('data-ag-cs-perf-mode'), 'performance');
    assert.equal(env.docEl.getAttribute('data-ag-cs-motion'), 'off');

    // data-ag-pp-open during batterySaver must trigger data-ag-cs-blur-p="1" via syncEffBlurCss
    env.docEl.setAttribute('data-ag-pp-open', '1');
    sb.__agPrism.refreshConfig(userCfg);
    assert.equal(env.docEl.getAttribute('data-ag-cs-blur-p'), '1');
    env.docEl.removeAttribute('data-ag-pp-open');

    // Ch14 effortSlider stays strictly <= 147,456 B even with max-length custom font strings
    const ch14Expr = cdp.buildEffortSliderChannelExpression({
      ...cdp.DEFAULT_CONFIG,
      chatFontCustom: 'F'.repeat(160),
      codeFontCustom: 'C'.repeat(160),
      uiFontCustom: 'U'.repeat(160),
      terminalFontCustom: 'T'.repeat(160),
    });
    assert.ok(Buffer.byteLength(ch14Expr, 'utf8') <= 147456, `Ch14 must stay <= 147,456 B with custom fonts (got ${Buffer.byteLength(ch14Expr, 'utf8')})`);

    // Plug AC back in -> restores ultra & balanced cleanly
    env.setCharging(true);
    assert.equal(env.docEl.hasAttribute('data-ag-cs-battery-saving'), false);
    assert.equal(env.docEl.getAttribute('data-ag-cs-motion'), 'ultra');
    assert.equal(env.docEl.getAttribute('data-ag-cs-perf-mode'), 'balanced');
    assert.equal(sb.__agPrismReducedMotion(env.doc, sb), false);
    assert.equal(wireWrites, 0);

    // Teardown removes listener & all attrs
    sb.__agPrism.destroy();
    assert.equal(env.listenerCount(), 0);
    assert.equal(env.docEl.hasAttribute('data-ag-cs-battery-saving'), false);
  } finally {
    sb.__agPrism?.destroy?.();
  }
});
