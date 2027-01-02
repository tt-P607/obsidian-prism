// Stage 2 & Stage 4: Full 100-key Settings Validity Matrix & SET-01..SET-06 Behavioral Regression Suite
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createSettingsMiniDom } from './helpers/mini-dom.mjs';
import { generateSettingsMatrix, renderMatrixMarkdown } from '../scripts/generate-settings-matrix.mjs';
import { getResetPreferenceKeys, importPreferences } from '../src/daemon/prism-dock-reset.mjs';
import { executePrismDockAction } from '../src/daemon/prism-dock-rpc.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const DOCK_DIR = path.join(ROOT, 'vendor', 'prism-dock');
const schema = require(path.join(ROOT, 'src', 'config', 'schema.cjs'));
const settingsMeta = require(path.join(ROOT, 'src', 'config', 'settings-meta.cjs'));
const themeCaps = require(path.join(ROOT, 'src', 'config', 'theme-capabilities.cjs'));
const storeMod = require(path.join(ROOT, 'src', 'config', 'store.cjs'));
const cdp = require(path.join(ROOT, 'cdp.js'));
const { CHANNEL_STATIC_SPECS } = require(path.join(ROOT, 'src', 'channels', 'channel-specs.cjs'));

function createDockVm(extraGlobals = {}, { includeMeta = true } = {}) {
  const { doc } = createSettingsMiniDom();
  const origCreate = doc.createElement.bind(doc);
  const patchEl = (node) => {
    if (!node || node.__agSvmDom) return node;
    node.__agSvmDom = true;
    const listeners = new Map();
    Object.defineProperty(node, 'childNodes', { get: () => node.children, configurable: true });
    node.focus = () => {};
    node.blur = () => {};
    node.scrollIntoView = () => {};
    node.getBoundingClientRect = () => ({ left: 0, top: 0, width: 420, height: 600, right: 420, bottom: 600 });
    const origAppend = node.appendChild.bind(node);
    node.appendChild = (ch) => {
      if (ch?.parentElement && ch.parentElement !== node) ch.parentElement.removeChild(ch);
      return origAppend(ch);
    };
    node.insertBefore = (ch, ref) => {
      if (ch?.parentElement) ch.parentElement.removeChild(ch);
      const idx = ref ? node.children.indexOf(ref) : -1;
      ch.parentElement = node;
      ch.parentNode = node;
      if (idx >= 0) node.children.splice(idx, 0, ch);
      else node.children.push(ch);
      return ch;
    };
    node.addEventListener = (ev, fn) => {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    };
    node.removeEventListener = (ev, fn) => {
      const list = listeners.get(ev);
      const i = list ? list.indexOf(fn) : -1;
      if (i >= 0) list.splice(i, 1);
    };
    node.dispatchEvent = (ev) => {
      const e = ev && typeof ev === 'object' ? ev : { type: String(ev || '') };
      if (!e.target) e.target = node;
      if (!e.preventDefault) e.preventDefault = () => {};
      if (!e.stopPropagation) e.stopPropagation = () => {};
      for (const fn of [...(listeners.get(e.type) || [])]) fn(e);
      return true;
    };
    node.click = () => {
      if (node.disabled) return;
      node.dispatchEvent({ type: 'click', target: node });
    };
    const origCl = node.classList;
    node.classList = {
      add(...cs) { for (const c of cs) if (c) origCl.add(String(c)); },
      remove(...cs) { for (const c of cs) if (c) origCl.remove(String(c)); },
      contains(c) { return origCl.contains(String(c)); },
      toggle(c, force) {
        const on = force === undefined ? !this.contains(c) : Boolean(force);
        if (on) this.add(c); else this.remove(c);
        return on;
      },
    };
    node.replaceChildren = (...next) => {
      while (node.children.length) node.removeChild(node.children[0]);
      for (const ch of next) {
        if (typeof ch === 'string') node.appendChild(doc.createTextNode(ch));
        else if (ch) node.appendChild(ch);
      }
    };
    const styleProps = new Map();
    node.style = {
      cssText: '',
      setProperty(k, v) { styleProps.set(String(k), String(v ?? '')); node.style[k] = String(v ?? ''); },
      removeProperty(k) { const prev = styleProps.get(String(k)) || ''; styleProps.delete(String(k)); delete node.style[k]; return prev; },
      getPropertyValue(k) { return styleProps.get(String(k)) || ''; },
    };
    node.attachShadow = ({ mode = 'open' } = {}) => {
      const sr = patchEl(origCreate('shadow-root'));
      sr.nodeType = 11;
      sr.mode = mode;
      sr.host = node;
      sr.activeElement = null;
      node.shadowRoot = sr;
      return sr;
    };
    return node;
  };
  doc.createElement = (tag) => patchEl(origCreate(tag));
  doc.createElementNS = (_ns, tag) => doc.createElement(tag);
  doc.createTextNode = (text) => ({
    nodeType: 3, tagName: '#TEXT', id: '', textContent: String(text ?? ''),
    children: [], parentElement: null, parentNode: null,
    classList: { contains: () => false }, hasAttribute: () => false, getAttribute: () => null,
    remove() { if (this.parentElement) this.parentElement.removeChild(this); },
  });
  patchEl(doc.documentElement);
  patchEl(doc.head);
  patchEl(doc.body);
  doc.title = 'Antigravity';
  doc.readyState = 'complete';
  doc.activeElement = null;
  doc.addEventListener = () => {};
  doc.removeEventListener = () => {};

  const toolbar = doc.createElement('div');
  toolbar.setAttribute('data-testid', 'pane-titlebar-toolbar');
  doc.body.appendChild(toolbar);

  const timers = new Set();
  const sandbox = {
    document: doc,
    console,
    navigator: { language: 'zh-CN', languages: ['zh-CN', 'en'] },
    innerWidth: 1440,
    innerHeight: 900,
    setTimeout: (fn, ms) => {
      const t = setTimeout(fn, Math.min(Number(ms) || 0, 30));
      timers.add(t);
      t.unref?.();
      return t;
    },
    clearTimeout: (t) => { timers.delete(t); clearTimeout(t); },
    requestAnimationFrame: (fn) => { const t = setTimeout(fn, 0); timers.add(t); t.unref?.(); return t; },
    cancelAnimationFrame: (t) => { timers.delete(t); clearTimeout(t); },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ backgroundColor: 'rgb(11, 11, 14)', getPropertyValue: () => '' }),
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    CustomEvent: class { constructor(type, opts = {}) { this.type = type; this.detail = opts.detail ?? null; } },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; },
    ...(includeMeta ? { __agPrismDockMeta: settingsMeta.buildDockMetaSlice() } : null),
    ...extraGlobals,
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  const files = [
    'dock-i18n-cjk.js', 'dock-i18n-latin.js',
    'dock-i18n-v2-cjk.js', 'dock-i18n-v2-latin.js',
    'dock-i18n-v3-cjk.js', 'dock-i18n-v3-latin.js',
    'dock-bridges.js', 'dock-store.js', 'dock-ui-kit.js',
    'dock-tab-appearance.js', 'dock-tab-themes.js', 'dock-tab-wallpaper.js',
    'dock-tab-workspace.js', 'dock-tab-mascot.js',
    'dock-tab-ai-profiles.js', 'dock-tab-ai.js',
    'dock-tab-system-modules.js', 'dock-tab-system-about.js', 'dock-tab-system.js',
    'dock-host-trigger.js', 'dock-shell.js',
  ];
  for (const name of files) {
    const fp = path.join(DOCK_DIR, name);
    vm.runInContext(fs.readFileSync(fp, 'utf8'), ctx, { filename: name });
  }
  const cleanup = () => {
    try { sandbox.__agPrismDock?.destroy?.(); } catch {}
    for (const t of timers) clearTimeout(t);
    timers.clear();
  };
  return { doc, sandbox, cleanup };
}

test('1. Full 100-key validity matrix & SET-03 6-end SSOT alignment (case-insensitive booleans + strictOn + targetFps)', async () => {
  const report = await generateSettingsMatrix(ROOT);
  assert.equal(report.verification.scope, 'schema-and-metadata-alignment');
  assert.equal(report.verification.liveHostVerified, false);
  const s = report.summary;
  assert.equal(s.totalSchemaKeys, 100, `Expected 100 schema keys, got ${s.totalSchemaKeys}`);
  assert.equal(s.metaSchemaErrorCount, 0, `settings-meta validation errors: ${report.schemaValidationErrors.join('; ')}`);
  assert.equal(s.sixEndDriftCount, 0, `6-end drift count must be 0`);
  assert.equal(s.routeMismatchCount, 0, `UI route mismatch count must be 0`);
  assert.equal(s.rawTitleFallbackCount, 0, `Raw camelCase title fallback count must be 0`);
  assert.equal(s.resetMismatchCount, 0, `Reset policy mismatch count must be 0`);
  assert.equal(s.totalIssues, 0, `Expected 0 matrix issues, got: ${JSON.stringify(report.entries.filter((e) => e.issues.length))}`);
  assert.equal(s.status, 'pass');

  // Verify zero private paths in JSON & Markdown output
  const serialized = JSON.stringify(report) + renderMatrixMarkdown(report);
  assert.equal(/(?:[A-Z]:[\\/]Users[\\/]|\/(?:home|Users)\/)[\w.-]+[\\/]/i.test(serialized), false, 'Matrix output must never leak private host paths');

  // SET-03: telemetryPassiveQuotaOnly is strictOn everywhere & case-insensitive coercion works identically in schema + dock-store
  assert.equal(schema.CONFIG_SCHEMA.telemetryPassiveQuotaOnly.stringBoolMode, 'strictOn');
  assert.equal(schema.reconcileConfigAliases({ telemetryPassiveQuotaOnly: 'TRUE' }).telemetryPassiveQuotaOnly, true);
  assert.equal(schema.reconcileConfigAliases({ telemetryPassiveQuotaOnly: 'FALSE' }).telemetryPassiveQuotaOnly, false);
  assert.equal(schema.reconcileConfigAliases({ telemetryPassiveQuotaOnly: 'random_str' }).telemetryPassiveQuotaOnly, false);
  assert.equal(schema.reconcileConfigAliases({ homeGlow: 'FALSE' }).homeGlow, false);
  assert.equal(schema.reconcileConfigAliases({ homeGlow: 'OFF' }).homeGlow, false);

  const dockStore = require(path.join(DOCK_DIR, 'dock-store.js'));
  assert.equal(dockStore.normCfgVal('telemetryPassiveQuotaOnly', 'FALSE'), false);
  assert.equal(dockStore.normCfgVal('telemetryPassiveQuotaOnly', 'random_str'), false);
  assert.equal(dockStore.normCfgVal('homeGlow', 'FALSE'), false);
  assert.equal(dockStore.normCfgVal('homeGlow', 'OFF'), false);
  assert.equal(dockStore.normCfgVal('convReorder', false), 'off');
  assert.equal(dockStore.normCfgVal('convReorder', true), 'on');

  // config-store.js getTargetFps fallback must be '180' (not 'native')
  const configStoreSrc = fs.readFileSync(path.join(ROOT, 'src', 'runtime', 'ui-core', 'config-store.js'), 'utf8');
  assert.match(configStoreSrc, /getTargetFps\s*=\s*\(\)\s*=>[\s\S]*?'180'/);
});

test('2. SET-01 & SET-02: Declarative theme capabilities, channel gating (Classic vs Borealis vs synthetic theme), and honest Dock yield UI', () => {
  // Capability matrix works generically for ANY external theme ID without hardcoding 'borealis'
  const classicCaps = themeCaps.resolveThemeCapabilities('classic');
  const borealisCaps = themeCaps.resolveThemeCapabilities('borealis');
  const synthCaps = themeCaps.resolveThemeCapabilities('aurora-ext');
  const optInCaps = themeCaps.resolveThemeCapabilities('aurora-ext', {
    id: 'aurora-ext',
    capabilities: { supportsWallpaper: true, supportsMascot: true, homeStudio: true, visualAccents: true },
  });
  assert.equal(classicCaps.visualAccents, true);
  assert.equal(borealisCaps.visualAccents, false);
  assert.equal(synthCaps.visualAccents, false);
  assert.equal(synthCaps.homeStudio, false);
  assert.equal(synthCaps.supportsMascot, false);
  assert.equal(synthCaps.motionAndPerf, true);
  assert.equal(optInCaps.supportsWallpaper, true);
  assert.equal(optInCaps.supportsMascot, true);
  assert.equal(optInCaps.homeStudio, false, 'Classic-only Ch12 homeStudio stays locked false under external themes');
  assert.equal(optInCaps.visualAccents, false, 'Classic-only Ch22 visualAccents stays locked false under external themes');

  // Channel gating: Ch10 mascot, Ch10.5 mascotBond, Ch12 homeStudio, Ch22 visualAccents yield under borealis AND synthetic external theme
  const classicCfg = { ...schema.DEFAULT_CONFIG, themeId: 'classic', mascot: 'crab', homeLayout: 'studio', userBubbleStyle: 'prism' };
  const borealisCfg = { ...classicCfg, themeId: 'borealis' };
  const synthCfg = { ...classicCfg, themeId: 'aurora-ext' };
  assert.equal(cdp.shouldEnableMascot(classicCfg), true);
  assert.equal(cdp.shouldEnableMascot(borealisCfg), false);
  assert.equal(cdp.shouldEnableMascot(synthCfg), false);
  assert.equal(cdp.shouldEnableHomeStudio(classicCfg), true);
  assert.equal(cdp.shouldEnableHomeStudio(borealisCfg), false);
  assert.equal(cdp.shouldEnableHomeStudio(synthCfg), false);
  assert.equal(cdp.shouldEnableVisualAccents(classicCfg), true);
  assert.equal(cdp.shouldEnableVisualAccents(borealisCfg), false);
  assert.equal(cdp.shouldEnableVisualAccents(synthCfg), false);
  assert.equal(cdp.buildVisualAccentsExpression(borealisCfg), '');

  // Channel spec signatures: Ch30 tracks ignoreReducedMotion (SET-06-9), Ch28 drops retired sideStageMiniPod (SET-06-7), Ch13 tracks pulse-vial files
  const ch13 = CHANNEL_STATIC_SPECS.find((s) => s.id === 'telemetry');
  const ch28 = CHANNEL_STATIC_SPECS.find((s) => s.id === 'sideStage');
  const ch30 = CHANNEL_STATIC_SPECS.find((s) => s.id === 'themePack');
  assert.ok(ch13.files.includes('vendor/pulse-dashboard/telemetry-shared-state.js'));
  assert.ok(ch13.files.includes('vendor/pulse-dashboard/pulse-vial-runtime.js'));
  assert.equal(ch28.configKeys.includes('sideStageMiniPod'), false, 'Ch28 must not watch retired sideStageMiniPod');
  assert.equal(ch30.configKeys.includes('ignoreReducedMotion'), true, 'Ch30 must watch ignoreReducedMotion');
  assert.notEqual(
    ch30.cfgSig({ ...borealisCfg, ignoreReducedMotion: false }),
    ch30.cfgSig({ ...borealisCfg, ignoreReducedMotion: true }),
    'Ch30 cfgSig must change when ignoreReducedMotion flips'
  );

  // Live Dock UI: Borealis & synthetic external theme render calm 1-line yield banners + data-theme-yield="1" + jump to Themes tab
  const { doc, sandbox, cleanup } = createDockVm({
    __agPrismSetting: () => Promise.resolve({ ok: true }),
  });
  try {
    const dock = sandbox.__agPrismDock;
    const hostEl = doc.querySelector('[data-testid="ag-prism-dock-host"]');
    const mainEl = hostEl.shadowRoot.querySelector('.dock-main');

    dock.sync({ ...schema.DEFAULT_CONFIG, language: 'zh-CN', themeId: 'borealis' });
    dock.open({ tab: 'appearance', skipHydrate: true });

    const themeBanner = mainEl.querySelector('[data-testid="prism-app-yield-banner-theme"]');
    const accentsBanner = mainEl.querySelector('[data-testid="prism-app-yield-banner-accents"]');
    const motionBanner = mainEl.querySelector('[data-testid="prism-app-yield-banner-motion"]');
    assert.ok(themeBanner && accentsBanner && motionBanner, 'Appearance must render compact yield banners under Borealis');
    assert.ok(themeBanner.textContent.includes('Borealis'), 'Yield banner must name active external theme');

    for (const k of ['ambientIntensity', 'userBubbleStyle', 'permissionIconTone', 'scenePreset', 'homeLayout', 'homeGlow', 'homeRipple', 'convRipple']) {
      const ctrl = mainEl.querySelector(`[data-prism-control="${k}"]`);
      assert.ok(ctrl, `Appearance must still render ${k} so Classic values remain inspectable`);
      assert.equal(ctrl.getAttribute('data-theme-yield'), '1', `${k} must carry data-theme-yield="1" under Borealis`);
    }
    // Pass-through Appearance controls stay non-yielded
    for (const k of ['motionLevel', 'performanceMode', 'targetFps', 'spinnerTone', 'titlebarIconBlend']) {
      const ctrl = mainEl.querySelector(`[data-prism-control="${k}"]`);
      assert.ok(ctrl);
      assert.equal(ctrl.getAttribute('data-theme-yield'), null, `${k} must remain pass-through (no yield) under Borealis`);
    }

    // Workspace models & sidebar yield banners
    dock.switchTab('workspace', 'models');
    assert.ok(mainEl.querySelector('[data-testid="prism-ws-yield-banner-composer"]'), 'Workspace models must render Composer yield banner');
    for (const k of ['composerRestyle', 'composerPrismRim', 'placeholderStyle', 'smoothCaret']) {
      assert.equal(mainEl.querySelector(`[data-prism-key="${k}"]`)?.getAttribute('data-theme-yield'), '1', `${k} must be marked yielded`);
    }
    assert.equal(mainEl.querySelector('[data-prism-key="composerDrafts"]')?.getAttribute('data-theme-yield'), null);
    assert.equal(mainEl.querySelector('[data-prism-key="inlineDiff"]')?.getAttribute('data-theme-yield'), null);

    dock.switchTab('workspace', 'sidebar');
    assert.ok(mainEl.querySelector('[data-testid="prism-ws-yield-banner-sidebar"]'), 'Workspace sidebar must render Sidebar yield banner');
    assert.equal(mainEl.querySelector('[data-prism-key="sidebarRestyle"]')?.getAttribute('data-theme-yield'), '1');
    assert.equal(mainEl.querySelector('[data-prism-key="sidebarCompact"]')?.getAttribute('data-theme-yield'), '1');
    assert.equal(mainEl.querySelector('[data-prism-key="convReorder"]')?.getAttribute('data-theme-yield'), null, 'convReorder must remain pass-through');

    // Clicking CTA link inside yield banner switches straight to themes tab
    const ctaBtn = mainEl.querySelector('[data-dock-action="go-theme-settings"]');
    assert.ok(ctaBtn);
    ctaBtn.click();
    assert.equal(dock.getState().activeTab, 'themes');

    // Switching back to Classic clears ALL yield banners & markers cleanly
    dock.sync({ ...schema.DEFAULT_CONFIG, language: 'zh-CN', themeId: 'classic' });
    dock.switchTab('appearance');
    assert.equal(mainEl.querySelector('[data-theme-yield-banner="1"]'), null, 'Classic theme must show 0 yield banners');
    assert.equal(mainEl.querySelector('[data-theme-yield="1"]'), null, 'Classic theme must mark 0 yielded controls');
  } finally {
    cleanup();
  }
});

test('3. SET-04: convReorder full lifecycle (UI toggle -> isolated config persist -> reload -> Ch31 enable/disable -> Modified reset)', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-svm-conv-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const cfgPath = path.join(tmpDir, 'config.json');
  const store = storeMod.createConfigStore({ configFile: cfgPath });
  store.writeConfig({ ...schema.DEFAULT_CONFIG, language: 'zh-CN' });

  const { doc, sandbox, cleanup } = createDockVm({
    __agPrismSetting(raw) {
      const msg = JSON.parse(raw);
      const cur = store.readConfig();
      const next = msg.action === 'patch-batch' ? { ...cur, ...msg.entries } : { ...cur, [msg.key]: msg.value };
      const saved = store.writeConfig(next);
      return Promise.resolve({ ok: true, config: saved });
    },
  });
  try {
    const dock = sandbox.__agPrismDock;
    const ht = sandbox.__agPrismDockHostTrigger;
    const hostEl = doc.querySelector('[data-testid="ag-prism-dock-host"]');
    const mainEl = hostEl.shadowRoot.querySelector('.dock-main');

    dock.sync(store.readConfig());
    dock.open({ tab: 'workspace', subtab: 'sidebar', skipHydrate: true });

    const row = mainEl.querySelector('[data-prism-key="convReorder"]');
    const sw = row?.querySelector('[role="switch"]');
    assert.ok(row && sw, 'Workspace sidebar must render convReorder switch');
    assert.equal(sw.getAttribute('aria-checked'), 'true');
    assert.equal(cdp.shouldEnableConvReorder(store.readConfig()), true);

    // Toggle OFF -> persists to disk -> Ch31 disables cleanly (0 B)
    sw.click();
    await new Promise((r) => setTimeout(r, 15));
    const diskOff = store.readConfig();
    assert.equal(diskOff.convReorder, 'off');
    assert.equal(cdp.shouldEnableConvReorder(diskOff), false);
    assert.equal(cdp.buildConvReorderExpression(diskOff), '');

    // Modified list shows convReorder with localized title & routes to workspace/sidebar
    const mods = ht.collectMods(dock.getState(), sandbox.__agPrismDockStore.DEFAULT_CONFIG, new Set(), sandbox.__agPrismDockStore);
    const hit = mods.find((m) => m.key === 'convReorder');
    assert.ok(hit && hit.tab === 'workspace' && hit.subtab === 'sidebar');
    const title = ht.resolveModTitle(hit, sandbox.__agPrismDockModules, { state: dock.getState(), t: sandbox.__agPrismDockBridges.createTranslator(dock.getState()) }, sandbox.__agPrismDockBridges.createTranslator(dock.getState()));
    assert.notEqual(title, 'convReorder');

    // Reset button restores 'on' -> persists to disk -> Ch31 re-enables
    const resetBtn = row.querySelector('[data-testid="prism-dock-reset-convReorder"]');
    assert.ok(resetBtn && !resetBtn.hidden, 'Modified convReorder must expose reset button');
    resetBtn.click();
    await new Promise((r) => setTimeout(r, 15));
    const diskOn = store.readConfig();
    assert.equal(diskOn.convReorder, 'on');
    assert.equal(cdp.shouldEnableConvReorder(diskOn), true);
  } finally {
    cleanup();
  }
});

test('4. SET-05: Search disabled states, Modified routing/filtering, themeId without dlcState, and Mascot v1 vs v2 reset dot', () => {
  const { doc, sandbox, cleanup } = createDockVm({
    __agPrismSetting: () => Promise.resolve({ ok: true }),
  });
  try {
    const ht = sandbox.__agPrismDockHostTrigger;
    const dockStore = sandbox.__agPrismDockStore;
    const mods = sandbox.__agPrismDockModules;
    const bridges = sandbox.__agPrismDockBridges;

    // 1) Exact routing of previously misrouted & composite keys
    const routeOf = (k) => ({ ...ht.keyToRoute(k) });
    assert.deepEqual(routeOf('performanceMode'), { tab: 'appearance', subtab: '', fieldId: 'performanceMode' });
    assert.deepEqual(routeOf('targetFps'), { tab: 'appearance', subtab: '', fieldId: 'targetFps' });
    assert.deepEqual(routeOf('ignoreReducedMotion'), { tab: 'appearance', subtab: '', fieldId: 'ignoreReducedMotion' });
    assert.deepEqual(routeOf('inlineDiff'), { tab: 'workspace', subtab: 'models', fieldId: 'inlineDiff' });
    assert.deepEqual(routeOf('strictInputFocus'), { tab: 'workspace', subtab: 'models', fieldId: 'strictInputFocus' });
    assert.deepEqual(routeOf('themeAutoUpdate'), { tab: 'themes', subtab: '', fieldId: 'themeAutoUpdate' });
    assert.deepEqual(routeOf('convReorder'), { tab: 'workspace', subtab: 'sidebar', fieldId: 'convReorder' });
    for (const k of ['codexFlow', 'sideStage', 'nativeSkin']) {
      assert.deepEqual(routeOf(k), { tab: 'system', subtab: 'modules', fieldId: 'codexSuite' });
    }

    // 2) collectMods tracks themeId='borealis' even when dlcState===null, tracks autoPromptCdpRelaunch=false, and excludes internal/map/retired keys
    const customCfg = {
      ...dockStore.DEFAULT_CONFIG,
      themeId: 'borealis',
      autoPromptCdpRelaunch: false,
      effortMemoryMap: { 'claude-sonnet': 'high' },
      themePrefs: { borealis: { foo: 1 } },
      preAstraPalette: 'warm',
      sideStageMiniPod: 'on',
      compatSeeded: true,
      autoRelaunchOnBareLaunch: true,
    };
    const collected = ht.collectMods({ config: customCfg, dlcState: null }, dockStore.DEFAULT_CONFIG, new Set(), dockStore);
    const collectedKeys = collected.map((m) => m.key);
    assert.equal(collectedKeys.includes('themeId'), true, 'themeId=borealis must show in Modified even when dlcState is null');
    assert.equal(collectedKeys.includes('autoPromptCdpRelaunch'), true, 'autoPromptCdpRelaunch=false must show in Modified');
    for (const hiddenKey of ['effortMemoryMap', 'themePrefs', 'preAstraPalette', 'sideStageMiniPod', 'compatSeeded', 'autoRelaunchOnBareLaunch', 'configVersion']) {
      assert.equal(collectedKeys.includes(hiddenKey), false, `Internal/retired key ${hiddenKey} must never leak into Modified`);
    }

    // 3) Parent-child disabled flags in search results (Workspace telemetryPassiveQuotaOnly + AI sub-items)
    const wsOffItems = mods.workspace.getSearchItems({
      state: { lang: 'zh-CN', config: { ...dockStore.DEFAULT_CONFIG, telemetryModule: 'off' } },
      t: bridges.createTranslator({ lang: 'zh-CN' }),
      bridges,
    });
    assert.equal(wsOffItems.find((i) => i.key === 'telemetryPassiveQuotaOnly')?.disabled, true);

    const aiOffItems = mods.ai.getSearchItems({
      state: { lang: 'zh-CN', config: { ...dockStore.DEFAULT_CONFIG, thoughtTranslate: 'off', promptEnhancer: 'off' } },
      t: bridges.createTranslator({ lang: 'zh-CN' }),
      bridges,
    });
    for (const k of ['translateToolSummaries', 'translateTitles', 'stylePreset', 'customPrompt', 'defaultPreset', 'includeRecentContext']) {
      assert.equal(aiOffItems.find((i) => i.key === k)?.disabled, true, `AI search item ${k} must be marked disabled when parent is off`);
    }

    const themeSearchItems = mods.themes.getSearchItems({
      state: { lang: 'zh-CN', config: dockStore.DEFAULT_CONFIG },
      t: bridges.createTranslator({ lang: 'zh-CN' }),
      bridges,
    });
    assert.equal(themeSearchItems.some((i) => i.key === 'themeAutoUpdate'), true, 'themeAutoUpdate must be searchable');

    // 4) Mascot reset dot respects configVersion (v1 default='crab' vs v2 default='off')
    const mountV1 = doc.createElement('div');
    mods.mascot.render(mountV1, {
      doc, win: sandbox, uiKit: sandbox.__agPrismDockUiKit, bridges,
      state: { lang: 'zh-CN', config: { ...dockStore.DEFAULT_CONFIG, configVersion: 1, mascot: 'crab' } },
      t: bridges.createTranslator({ lang: 'zh-CN' }),
    });
    assert.equal(mountV1.querySelector('[data-testid="prism-dock-reset-mascot"]')?.hidden, true, 'v1 default mascot=crab must hide reset dot');

    const mountV1Off = doc.createElement('div');
    mods.mascot.render(mountV1Off, {
      doc, win: sandbox, uiKit: sandbox.__agPrismDockUiKit, bridges,
      state: { lang: 'zh-CN', config: { ...dockStore.DEFAULT_CONFIG, configVersion: 1, mascot: 'off' } },
      t: bridges.createTranslator({ lang: 'zh-CN' }),
    });
    assert.equal(mountV1Off.querySelector('[data-testid="prism-dock-reset-mascot"]')?.hidden, false, 'v1 mascot=off must show reset dot');

    const mountV2 = doc.createElement('div');
    mods.mascot.render(mountV2, {
      doc, win: sandbox, uiKit: sandbox.__agPrismDockUiKit, bridges,
      state: { lang: 'zh-CN', config: { ...dockStore.DEFAULT_CONFIG, configVersion: 2, mascot: 'off' } },
      t: bridges.createTranslator({ lang: 'zh-CN' }),
    });
    assert.equal(mountV2.querySelector('[data-testid="prism-dock-reset-mascot"]')?.hidden, true, 'v2 default mascot=off must hide reset dot');
  } finally {
    cleanup();
  }
});

test('5. SET-06: Cold-offline dock-shell fail-closed rollback, AI prefs/TTL/binding rollback, and asset-preserving resetPreferences', async (t) => {
  // 5A) Cold-offline dock-shell (NO __agPrismSetting, NO __agPrismDockCall) must roll back + show error toast (never fake-succeed)
  {
    const { doc, sandbox, cleanup } = createDockVm({});
    try {
      const dock = sandbox.__agPrismDock;
      const hostEl = doc.querySelector('[data-testid="ag-prism-dock-host"]');
      const shadow = hostEl.shadowRoot;
      const mainEl = shadow.querySelector('.dock-main');

      dock.sync({ ...schema.DEFAULT_CONFIG, language: 'auto' });
      dock.open({ tab: 'appearance', skipHydrate: true });

      const btn = mainEl.querySelector('[data-testid="prism-dock-ambientIntensity-35"]');
      assert.ok(btn);
      btn.click();

      assert.equal(dock.getState().config.ambientIntensity, '100', 'Cold-offline click must roll back S.config');
      assert.equal(dock.getState().modifiedCount, 0, 'Cold-offline rollback must keep modifiedCount=0');
      const errToast = shadow.querySelector('.dock-toast[data-tone="error"]');
      assert.ok(errToast, 'Cold-offline write failure must emit an honest error toast');
    } finally {
      cleanup();
    }
  }

  // 5B) AI Tab rollback on thought-prefs-save failure, suggester-prefs-save rejection, and llm-save-bindings failure
  {
    const liveOps = [];
    let failSaves = true;
    const { doc, sandbox, cleanup } = createDockVm({
      __agPrismThought: {
        setTranslateToolSummaries: (v) => liveOps.push(`tool:${v}`),
        setTranslateTitles: (v) => liveOps.push(`title:${v}`),
        reloadConfig: () => liveOps.push('reload'),
      },
      __agPrismSetting: () => Promise.resolve({ ok: true }),
      __agPrismDockCall(raw) {
        const req = JSON.parse(raw);
        const reply = (res) => sandbox.__agPrismDockResolve?.(req.id, res);
        if (req.action === 'llm-state') {
          reply({ ok: true, profiles: [{ id: 'p1', name: 'Main', protocol: 'openai', enabled: true }], bindings: { thought: { mode: 'llm', profileId: 'p1' }, promptEnhancer: { enabled: true, profileId: 'p1' } } });
        } else if (req.action === 'thought-prefs-get') {
          reply({ ok: true, translateToolSummaries: false, translateTitles: false, stylePreset: 'technical', customPrompt: '' });
        } else if (req.action === 'suggester-prefs-get') {
          reply({ ok: true, ttlMinutes: 15, cacheCount: 2 });
        } else if (req.action === 'prompt-enhancer-prefs-get') {
          reply({ ok: true, defaultPreset: 'concise', includeRecentContext: true, recentContextCount: 3 });
        } else if (req.action === 'thought-prefs-save' && failSaves) {
          reply({ ok: false, code: 'config_write_failed' });
        } else if (req.action === 'suggester-prefs-save' && failSaves) {
          return Promise.reject(new Error('bridge_offline'));
        } else if (req.action === 'llm-save-bindings' && failSaves) {
          reply({ ok: false, code: 'config_write_failed' });
        } else {
          reply({ ok: true });
        }
      },
    });
    try {
      const dock = sandbox.__agPrismDock;
      const hostEl = doc.querySelector('[data-testid="ag-prism-dock-host"]');
      const mainEl = hostEl.shadowRoot.querySelector('.dock-main');

      dock.sync({ ...schema.DEFAULT_CONFIG, language: 'zh-CN', thoughtTranslate: 'ai', promptEnhancer: 'on' });
      dock.open({ tab: 'ai', skipHydrate: true });
      await new Promise((r) => setTimeout(r, 25));

      // Failing thought-prefs-save rolls back switch aria-checked and reverts liveThought
      const toolSw = mainEl.querySelector('[data-dock-setting="translateToolSummaries"]');
      assert.equal(toolSw?.getAttribute('aria-checked'), 'false');
      toolSw.click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(toolSw.getAttribute('aria-checked'), 'false', 'Failed thought-prefs-save must roll back translateToolSummaries switch');
      assert.equal(liveOps.includes('tool:false'), true, 'Failed thought-prefs-save must revert live thought runtime state');

      // Rejected suggester-prefs-save rolls back active TTL pill to 15m without unhandled rejection
      const ttl30 = mainEl.querySelector('[data-testid="prism-ai-suggester-ttl-30"]');
      const ttl15 = mainEl.querySelector('[data-testid="prism-ai-suggester-ttl-15"]');
      assert.ok(ttl30 && ttl15);
      ttl30.click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(ttl15.getAttribute('aria-pressed'), 'true', 'Rejected suggester-prefs-save must roll back to 15m');
      assert.equal(ttl30.getAttribute('aria-pressed'), 'false');

      // Failing llm-save-bindings rolls back thoughtTranslate config back to 'ai'
      const offBtn = mainEl.querySelector('[data-testid="prism-dock-thoughtTranslate-off"]');
      assert.ok(offBtn);
      offBtn.click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(dock.getState().config.thoughtTranslate, 'ai', 'Failed llm-save-bindings must roll back thoughtTranslate config');
    } finally {
      cleanup();
    }
  }

  // 5C) resetPreferences resets all resetPolicy='reset' keys (including autoPromptCdpRelaunch) while protecting user assets
  {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-svm-reset-'));
    t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
    const cfgPath = path.join(tmpDir, 'config.json');
    const store = storeMod.createConfigStore({ configFile: cfgPath });
    const before = {
      ...schema.DEFAULT_CONFIG,
      configVersion: 2,
      palette: 'warm',
      convReorder: 'off',
      autoPromptCdpRelaunch: false,
      autoRelaunchOnBareLaunch: true,
      effortMemoryMap: { 'gpt-5': 'high' },
      themePrefs: { borealis: { accent: 'terracotta' } },
    };
    store.writeConfig(before);

    let memCfg = store.readConfig();
    const res = await executePrismDockAction('config-reset', {}, {
      baseDir: tmpDir,
      configDir: tmpDir,
      legacyConfigDir: tmpDir,
      readConfig: () => memCfg,
      writeConfig: (c) => { memCfg = store.writeConfig(c); return memCfg; },
      broadcastConfigRefresh: async () => {},
    });
    assert.equal(res.ok, true);
    assert.equal(getResetPreferenceKeys().includes('autoPromptCdpRelaunch'), true);
    const after = store.readConfig();
    assert.equal(after.palette, schema.DEFAULT_CONFIG.palette);
    assert.equal(after.convReorder, 'on');
    assert.equal(after.autoPromptCdpRelaunch, true, 'autoPromptCdpRelaunch must reset to true');
    assert.deepEqual(after.effortMemoryMap, { 'gpt-5': 'high' }, 'effortMemoryMap user asset must be preserved on reset');
    assert.deepEqual(after.themePrefs, { borealis: { accent: 'terracotta' } }, 'themePrefs user asset must be preserved on reset');
    assert.equal(after.configVersion, 2, 'configVersion must be preserved on reset');
    assert.equal(after.autoRelaunchOnBareLaunch, true, 'macOS autoRelaunchOnBareLaunch must be preserved on reset');
  }
});

test('6. scripts/generate-settings-matrix.mjs CLI handles flag order (--out before --root), writes clean artifacts, and fails closed on unknown flags', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-svm-cli-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const outJson = path.join(tmpDir, 'matrix.json');
  const outMd = path.join(tmpDir, 'matrix.md');
  const scriptPath = path.join(ROOT, 'scripts', 'generate-settings-matrix.mjs');

  const stdout = execFileSync(process.execPath, [scriptPath, '--out', outJson, '--markdown', outMd, '--root', ROOT], {
    encoding: 'utf8',
    timeout: 15000,
  });
  assert.ok(stdout.includes('status=pass') && stdout.includes('keys=100') && stdout.includes('issues=0'), `Unexpected CLI stdout: ${stdout}`);
  assert.equal(fs.existsSync(outJson), true, 'Explicit --out before --root must write JSON to --out');
  assert.equal(fs.existsSync(outMd), true, 'Explicit --markdown must write Markdown');
  const parsed = JSON.parse(fs.readFileSync(outJson, 'utf8'));
  assert.equal(parsed.summary.totalSchemaKeys, 100);
  assert.equal(parsed.summary.totalIssues, 0);

  let unknownFailed = false;
  try {
    execFileSync(process.execPath, [scriptPath, '--unknown-flag'], { stdio: 'pipe', timeout: 5000 });
  } catch (err) {
    unknownFailed = err.status !== 0;
  }
  assert.equal(unknownFailed, true, 'Unknown CLI flag must exit non-zero');
});

test('7. Red-team regressions (P1-1..P2-3): svBind out-of-order guard, 4-end bool coercion, importPreferences fast-path, --root matrix isolation & manifest parity', async (t) => {
  // P1-1: svBind / svBindCfg per-feature seq guard blocks stale out-of-order failure & runPref rolls back on null response
  {
    const pendingBind = [];
    const pendingPref = [];
    const { doc, sandbox, cleanup } = createDockVm();
    try {
      const aiMod = sandbox.__agPrismDockModules.ai;
      const aiCt = doc.createElement('div');
      const aiCfg = { ...schema.DEFAULT_CONFIG, thoughtTranslate: 'off', promptEnhancer: 'off' };
      const aiCtx = {
        doc,
        win: sandbox,
        lang: 'en',
        state: { lang: 'en', config: aiCfg },
        t: sandbox.__agPrismDockBridges.createTranslator({ lang: 'en' }),
        bridges: sandbox.__agPrismDockBridges,
        uiKit: sandbox.__agPrismDockUiKit,
        patchConfig: (p) => { Object.assign(aiCfg, p); return Promise.resolve({ ok: true }); },
        showHumanError: () => {},
        callDock: (action, payload) => {
          if (action === 'llm-state') {
            return Promise.resolve({
              ok: true,
              profiles: [{ id: 'p1', name: 'Test LLM', enabled: true, defaultModel: 'gpt-x', hasApiKey: true }],
              bindings: {
                thought: { mode: 'off', profileId: 'p1', modelOverride: '' },
                suggester: { enabled: false, profileId: 'p1', modelOverride: '' },
                promptEnhancer: { enabled: false, profileId: 'p1', modelOverride: '' },
              },
            });
          }
          if (action === 'host-bridge-probe') return Promise.resolve({ ok: true, found: false });
          if (action === 'thought-prefs-get') return Promise.resolve({ ok: true, translateToolSummaries: false, translateTitles: false, stylePreset: 'technical', customPrompt: '' });
          if (action === 'thought-cache-stats') return Promise.resolve({ ok: true, entries: 0, diskBytes: 0 });
          if (action === 'suggester-prefs-get') return Promise.resolve({ ok: true, ttlMinutes: 15, cacheCount: 0 });
          if (action === 'prompt-enhancer-prefs-get') return Promise.resolve({ ok: true, defaultPreset: 'concise', includeRecentContext: true, recentContextCount: 3 });
          if (action === 'llm-save-bindings') return new Promise((resolve, reject) => pendingBind.push({ payload, resolve, reject }));
          if (action === 'suggester-prefs-save') return new Promise((resolve, reject) => pendingPref.push({ payload, resolve, reject }));
          return Promise.resolve({ ok: true });
        },
      };
      aiMod.render(aiCt, aiCtx);
      await new Promise((r) => setTimeout(r, 25));

      const getThoughtSeg = () => aiCt.querySelector('[data-dock-setting="thoughtTranslate"]');
      getThoughtSeg().querySelector('[data-value="machine"]').click();
      getThoughtSeg().querySelector('[data-value="ai"]').click();
      assert.equal(pendingBind.length, 2);
      pendingBind[1].resolve({
        ok: true,
        state: {
          profiles: [{ id: 'p1', name: 'Test LLM', enabled: true, defaultModel: 'gpt-x', hasApiKey: true }],
          bindings: {
            thought: { mode: 'llm', profileId: 'p1', modelOverride: '' },
            suggester: { enabled: false, profileId: 'p1', modelOverride: '' },
            promptEnhancer: { enabled: false, profileId: 'p1', modelOverride: '' },
          },
        },
      });
      await new Promise((r) => setTimeout(r, 15));
      pendingBind[0].resolve({ ok: false, error: 'stale_timeout' });
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(aiCfg.thoughtTranslate, 'ai', 'stale Call #1 failure must not clobber newer succeeded ai binding');

      // runPref null response rolls back cleanly
      aiCt.querySelector('[data-testid="prism-ai-suggester-ttl-30"]').click();
      assert.equal(pendingPref.length, 1);
      pendingPref[0].resolve(null);
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(
        aiCt.querySelector('[data-testid="prism-ai-suggester-ttl-15"]')?.getAttribute('aria-pressed'),
        'true',
        'null RPC response must trigger runPref rollback to 15m'
      );
      assert.equal(
        aiCt.querySelector('[data-testid="prism-ai-suggester-ttl-30"]')?.getAttribute('aria-pressed'),
        'false',
        'null RPC response must clear optimistic 30m state'
      );
    } finally {
      cleanup();
    }
  }

  // P1-2: 4-end boolean coercion parity across schema.cjs, dock-store.js, ConfigStore.cs, and CdpClient.swift
  {
    const dockStore = require(path.join(DOCK_DIR, 'dock-store.js'));
    const strictOnKeys = Object.entries(schema.CONFIG_SCHEMA).filter(([, s]) => s.stringBoolMode === 'strictOn').map(([k]) => k);
    const notOffKeys = Object.entries(schema.CONFIG_SCHEMA).filter(([, s]) => s.type === 'boolean' && !s.strictBoolean && s.stringBoolMode !== 'strictOn').map(([k]) => k);
    const probes = ['FALSE', 'OFF', ' false ', ' off ', 'ON', 'TRUE', ' on ', '0', '1', '', '   '];
    for (const k of [...strictOnKeys, ...notOffKeys]) {
      for (const raw of probes) {
        const sv = schema.reconcileConfigAliases({ [k]: raw })[k];
        const dv = dockStore.normCfgVal(k, raw);
        assert.equal(sv, dv, `Boolean coercion mismatch on ${k}(${JSON.stringify(raw)}): schema=${sv} vs dock-store=${dv}`);
      }
    }
    const csSrc = fs.readFileSync(path.join(ROOT, 'installer', 'common', 'ConfigStore.cs'), 'utf8');
    const swiftSrc = fs.readFileSync(path.join(ROOT, 'installer', 'macos', 'Common', 'CdpClient.swift'), 'utf8');
    assert.match(csSrc, /private static bool ToBoolOnOff[\s\S]*?\.Trim\(\)[\s\S]*?"0"/);
    assert.match(csSrc, /private static bool ToStrictOnBool[\s\S]*?\.Trim\(\)[\s\S]*?"1"/);
    assert.match(swiftSrc, /private static func toBoolOnOff[\s\S]*?trim\(\$0\)[\s\S]*?"0"/);
    assert.match(swiftSrc, /private static func toStrictOnBool[\s\S]*?trim\(\$0\)[\s\S]*?"1"/);
  }

  // P2-1: importPreferences reset fast-path matches optional autoPromptCdpRelaunch resetValue & preserves v2 mascot='off'
  {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-svm-imp-'));
    t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
    let disk = { ...schema.createFreshInstallConfig(), language: 'de', mascot: 'crab' };
    const env = {
      baseDir: tmpDir,
      ctx: {},
      readConfig: () => ({ ...disk }),
      markConfig: (c) => { disk = { ...c }; },
      refresh: async () => true,
    };
    const keys = getResetPreferenceKeys();
    const payload = Object.fromEntries(
      keys.map((k) => [k, Object.hasOwn(schema.DEFAULT_CONFIG, k) ? schema.DEFAULT_CONFIG[k] : settingsMeta.SETTINGS_META[k]?.resetValue])
    );
    const res = await importPreferences(env, { config: payload }, { writeConfig: (_e, next) => { disk = { ...next }; } });
    assert.equal(res.ok, true);
    assert.ok(res.snapshotId, 'Full default import must take resetPreferences fast-path and create snapshot');
    assert.equal(disk.mascot, 'off', 'Reset fast-path must preserve v2 fresh-install mascot=off');
  }

  // P2-2: generate-settings-matrix.mjs --root loads target repo's prism-dock-reset.mjs
  {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-svm-root-'));
    t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
    for (const rel of ['package.json', 'config.example.json', 'src/config', 'src/channels', 'src/utils', 'src/compiler', 'src/daemon', 'vendor/prism-dock', 'installer/common/GeneratedSsot.g.cs', 'installer/macos/Common/GeneratedSsot.g.swift', 'installer/macos/Common/CdpClient.swift']) {
      const dst = path.join(tmpDir, ...rel.split('/'));
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.cpSync(path.join(ROOT, ...rel.split('/')), dst, { recursive: true });
    }
    const mutReset = path.join(tmpDir, 'src', 'daemon', 'prism-dock-reset.mjs');
    fs.writeFileSync(
      mutReset,
      fs.readFileSync(mutReset, 'utf8').replace('export function getResetPreferenceKeys() {', 'export function getResetPreferenceKeys() { return [];'),
      'utf8'
    );
    const mutReport = await generateSettingsMatrix(tmpDir);
    assert.equal(mutReport.summary.status, 'fail', 'Sabotaging target --root prism-dock-reset.mjs must fail matrix');
    assert.ok(mutReport.summary.resetMismatchCount > 0);
  }

  // P2-3: Borealis honors matching state.themeManifest & external opt-in stays 100% aligned between UI, capabilities & channels
  {
    const { sandbox, cleanup } = createDockVm();
    try {
      const uiKit = sandbox.__agPrismDockUiKit;
      const brOptIn = { id: 'borealis', name: 'Borealis Custom', capabilities: { supportsWallpaper: true, supportsMascot: true, visualAccents: true } };
      const capRes = themeCaps.resolveThemeCapabilities('borealis', brOptIn);
      const uiRes = uiKit.themeCaps({ state: { config: { themeId: 'borealis' }, themeManifest: brOptIn } });
      assert.equal(uiRes.wp, capRes.supportsWallpaper);
      assert.equal(uiRes.mas, capRes.supportsMascot);
      assert.equal(uiRes.visualAccents, capRes.visualAccents);
      assert.equal(uiRes.wp, true);
      assert.equal(uiRes.visualAccents, false);

      const nebMf = { id: 'nebula', name: 'Nebula', capabilities: { visualAccents: true, supportsMascot: true, homeStudio: true } };
      const nebUi = uiKit.themeCaps({ state: { config: { themeId: 'nebula' }, themeManifest: nebMf } });
      const nebCh22 = cdp.shouldEnableVisualAccents({ ...schema.DEFAULT_CONFIG, themeId: 'nebula', userBubbleStyle: 'prism' });
      const nebCh10 = cdp.shouldEnableMascot({ ...schema.DEFAULT_CONFIG, themeId: 'nebula', mascot: 'crab', themeManifest: nebMf });
      assert.equal(nebUi.visualAccents, nebCh22);
      assert.equal(nebUi.mas, nebCh10);
    } finally {
      cleanup();
    }
  }
});

test('Dock and channel gates ignore mismatched capabilities and late replies across theme changes', async () => {
  const { doc, sandbox, cleanup } = createDockVm();
  const active = { themeId: 'nebula', id: 'theme-nebula', capabilities: { supportsMascot: true } };
  const stale = { id: 'amber', capabilities: { supportsMascot: true } };
  const pending = new Map();
  const ctx = {
    doc, win: sandbox, state: { config: { ...schema.DEFAULT_CONFIG, themeId: 'amber' } },
    uiKit: sandbox.__agPrismDockUiKit, bridges: sandbox.__agPrismDockBridges, t: key => key,
    callDock: (_, { themeId }) => new Promise(resolve => pending.set(themeId, resolve)),
  };
  try {
    const mount = doc.createElement('div');
    const { appearance, mascot } = sandbox.__agPrismDockModules;
    appearance.render(mount, ctx);
    ctx.state.config.themeId = 'nebula';
    appearance.render(mount, ctx);
    pending.get('nebula')({ ok: true, manifest: active });
    await new Promise(resolve => setImmediate(resolve));
    pending.get('amber')({ ok: true, manifest: stale });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(ctx.state.themeManifest, active);
    assert.equal(ctx.uiKit.themeCaps(ctx).mas, true);
    assert.equal(themeCaps.resolveThemeCapabilities('nebula', stale).supportsMascot, false);
    assert.equal(cdp.shouldEnableMascot({ themeId: 'nebula', mascot: 'crab', themeManifest: stale }), false);
    mascot.render(mount, ctx);
    assert.ok(mount.querySelector('[data-testid="prism-mascot-yield-banner"]'));
    assert.equal(mount.querySelector('[data-testid="prism-mascot-unsupported-scrim"]'), null);
    ctx.state.config.themeId = 'classic';
    mascot.render(mount, ctx);
    assert.equal(mount.querySelector('[data-testid="prism-mascot-yield-banner"]'), null);
  } finally { cleanup(); }
});

test('Theme selection waits for ACK, ignores stale responses and rolls back on failure', async () => {
  const sent = [];
  const { sandbox, cleanup } = createDockVm({ __agPrismSetting: raw => { sent.push(JSON.parse(raw)); } });
  try {
    const dock = sandbox.__agPrismDock;
    let ctx;
    sandbox.__agPrismDockModules.themes = { render: (_, context) => { ctx = context; } };
    dock.sync({ ...schema.DEFAULT_CONFIG, themeId: 'classic' });
    dock.open({ tab: 'themes', skipHydrate: true });
    const first = ctx.patchConfig({ themeId: 'amber' });
    const second = ctx.patchConfig({ themeId: 'nebula' });
    assert.equal(typeof second.then, 'function');
    sandbox.__agPrismSettingResolve(sent[1].id, { ok: true, config: { themeId: 'nebula' } });
    sandbox.__agPrismSettingResolve(sent[0].id, { ok: true, config: { themeId: 'amber' } });
    assert.equal((await second).ok, true);
    assert.equal((await first).ok, false);
    assert.equal(dock.getState().config.themeId, 'nebula');
    const failed = ctx.patchConfig({ themeId: 'classic' });
    sandbox.__agPrismSettingResolve(sent[2].id, { ok: false, code: 'config_write_failed' });
    assert.equal((await failed).ok, false);
    assert.equal(dock.getState().config.themeId, 'nebula');
    const closing = ctx.patchConfig({ themeId: 'classic' });
    dock.destroy();
    assert.equal((await closing).ok, false);
  } finally { cleanup(); }
});

test('Every user and composite preference survives Dock RPC, disk reload and reversal', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-dock-roundtrip-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const configFile = path.join(dir, 'config.json');
  const newStore = () => storeMod.createConfigStore({ configFile });
  const store = newStore();
  let refreshes = 0;
  const ctx = {
    baseDir: dir, configDir: dir, legacyConfigDir: dir,
    readConfig: store.readConfig, writeConfig: store.writeConfig,
    broadcastConfigRefresh: async () => { refreshes++; },
  };
  const samples = {
    themeId: 'borealis', hiddenDockTabs: 'wallpaper,ai', telemetryMetrics: 'week,speed',
    telemetryCardOrder: 'perf,quota,ctx', chatFontCustom: 'Atlas', codeFontCustom: 'Mono',
    terminalFontCustom: 'Console', uiFontCustom: 'Sans',
  };
  let cases = 0;
  const controls = Object.values(settingsMeta.SETTINGS_META).filter(m => ['user', 'composite'].includes(m.kind));
  for (const { key, defaultValue } of controls) {
    const spec = schema.CONFIG_SCHEMA[key];
    const values = spec.values || (spec.type === 'boolean' ? [false, true] :
      spec.type === 'integer' ? [spec.min, spec.max] : [samples[key]]);
    assert.ok(values.length && !values.includes(undefined), 'Missing sample for ' + key);
    store.writeConfig({ ...schema.DEFAULT_CONFIG, futureField: 'keep' });
    for (const value of [...values, defaultValue]) {
      const label = key + ' = ' + JSON.stringify(value);
      const expected = schema.reconcileConfigAliases({ [key]: value })[key];
      const result = await executePrismDockAction('config-patch', { key, value }, ctx);
      assert.equal(result.ok, true, label + ' rejected: ' + result.code);
      assert.equal(result.config[key], expected, label + ' ACK');
      const disk = newStore().readConfig();
      assert.equal(disk[key], expected, label + ' reload');
      assert.equal(disk.futureField, 'keep', label + ' dropped unknown data');
      cases++;
    }
  }
  assert.equal(refreshes, cases);
  t.diagnostic(controls.length + ' keys, ' + cases + ' writes with reload');
});

test('The full Ultra effort map crosses Dock validation, survives reload and stays aligned with native validators', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-memory-validation-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const configFile = path.join(dir, 'config.json');
  const store = storeMod.createConfigStore({ configFile });
  const ctx = { baseDir: dir, configDir: dir, readConfig: store.readConfig, writeConfig: store.writeConfig };
  const value = { alpha: 'ultra', 'orch:alpha': 'xhigh', beta: 'max' };
  const reply = await executePrismDockAction('config-patch', { key: 'effortMemoryMap', value }, ctx);
  assert.equal(reply.ok, true);
  assert.deepEqual(storeMod.createConfigStore({ configFile }).readConfig().effortMemoryMap, value);
  for (const [file, marker] of [['installer/common/ConfigStore.cs', 'bool TryNormalizeEffortMemoryMap'],
    ['installer/macos/Common/ConfigMapValidators.swift', 'func validateEffortMemoryMap']]) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const body = source.slice(source.indexOf(marker), source.indexOf(marker) + 1100);
    for (const level of ['low', 'medium', 'high', 'xhigh', 'ultra', 'max']) {
      assert.ok(body.includes('"' + level + '"'), file + ' missing ' + level);
    }
  }
});
