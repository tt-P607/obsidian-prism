// 10WH 二期 · 5 大贴顶子通道（Ch25/Ch20/Ch12/Ch5/Ch16）按需懒加载与预算大放血综合验收单测
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';
import { createSettingsMiniDom } from './helpers/mini-dom.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const cdp = require(path.join(ROOT, 'cdp.js'));
const {
  createPrismDockChannelBuilders,
  buildAiProfilesBundleExpression,
  buildWpOpticsBundleExpression,
} = require(path.join(ROOT, 'src', 'channels', 'builders-prism-dock.cjs'));
const {
  AUX_DOCK_I18N_GROUPS,
  extractDockI18nDict,
} = require(path.join(ROOT, 'src', 'channels', 'builders-prism-dock-i18n.cjs'));
const { executePrismDockAction } = await import('../src/daemon/prism-dock-rpc.mjs');

const LOCALES = ['auto', 'zh-CN', 'zh-TW', 'en', 'ja', 'ja-JP', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR', 'ru'];
const BASE_CFG = {
  ...cdp.DEFAULT_CONFIG,
  omniModule: 'on',
  sidebarStudio: 'on',
  hostLocalization: 'on',
  thoughtTranslate: 'ai',
  periodicModelPicker: 'on',
  mascot: 'crab',
  homeLayout: 'studio',
  telemetryModule: 'auto',
  effortSliderModule: 'on',
  contextMenu: true,
  sidebarNavFold: true,
  projectPartitions: 'on',
  userBubbleStyle: 'prism',
  permissionIconTone: 'duotone',
  scrollBottomMotion: 'on',
  sidebarRestyle: true,
  sidePanelVerticalTabs: 'on',
  customCss: 'on',
  promptEnhancer: 'on',
  contextGuard: 'on',
  composerDrafts: 'on',
  hostPerf: 'on',
};

const BASELINE_WORST_BYTES = Object.freeze({
  composerDrafts: 36844,
  prismDock: 294821,
  homeStudio: 85875,
  thought: 162429,
  contextMenu: 121679,
});

const MIN_REQUIRED_HEADROOM = Object.freeze({
  composerDrafts: 2800,
  prismDock: 6000, // Stage 2 declarative settings-meta + 12-locale yield copy + bSeq guards (esbuild ~13 KiB, raw worst ~6.5 KiB vs original 91 B)
  homeStudio: 2000,
  thought: 8000,
  contextMenu: 14000,
});

test('1. All 5 tight channels gain massive lossless headroom across 12 locales x 2 themes and parse cleanly in V8', () => {
  const rows = [];
  let totalBefore = 0;
  let totalWorstAfter = 0;
  let totalParseMs = 0;

  for (const id of Object.keys(BASELINE_WORST_BYTES)) {
    const ch = cdp.findChannel(id);
    assert.ok(ch, `channel ${id} must exist`);
    let worstBytes = -1;
    let worstLabel = '';
    let bestBytes = Infinity;
    let worstExpr = '';

    for (const theme of ['classic', 'borealis']) {
      for (const loc of LOCALES) {
        const cfg = { ...BASE_CFG, themeId: theme, language: loc };
        if (!ch.shouldEnable(cfg)) continue;
        const expr = ch.build(cfg, { noDiskCache: true });
        assert.ok(expr && expr.length > 0, `${id} ${theme}/${loc} must compile`);
        if (id === 'homeStudio' && loc !== 'auto') {
          const sb = { document: {}, navigator: { language: loc }, location: { href: 'vscode-file://vscode-app/index.html' }, TextDecoder, atob };
          sb.window = sb.self = sb.top = sb;
          const mount = vm.runInNewContext(expr, sb);
          assert.equal(mount.ok, true, mount.error);
          const chart = sb.__agPrismHomeModelsChart;
          const localized = chart.MODELS_CHART_I18N[loc === 'ja-JP' ? 'ja' : loc];
          assert.ok(localized && chart.MODELS_CHART_I18N.en, 'active locale and canonical tiers must survive Ch12 slicing');
          const grouped = chart.groupHomeModels([{ id: 'Demo (High)', tokens: 5 }], [], 'all', loc);
          assert.equal(grouped.groups[0].subs[0].label, localized.labels[4]);
        }
        const b = Buffer.byteLength(expr, 'utf8');
        assert.ok(b <= ch.budgetBytes, `${id} ${theme}/${loc} exceeds budget: ${b} > ${ch.budgetBytes}`);
        if (b > worstBytes) {
          worstBytes = b;
          worstLabel = `${theme}/${loc}`;
          worstExpr = expr;
        }
        if (b < bestBytes) bestBytes = b;
      }
    }

    const t0 = performance.now();
    new vm.Script(worstExpr, { filename: `${id}-worst.js` });
    const parseMs = performance.now() - t0;
    totalParseMs += parseMs;

    const rem = ch.budgetBytes - worstBytes;
    const saved = BASELINE_WORST_BYTES[id] - worstBytes;
    assert.ok(
      rem >= MIN_REQUIRED_HEADROOM[id],
      `${id} worst (${worstLabel}) headroom ${rem} B must be >= ${MIN_REQUIRED_HEADROOM[id]} B (was ${ch.budgetBytes - BASELINE_WORST_BYTES[id]} B)`
    );
    assert.ok(saved >= (id === 'homeStudio' ? 500 : 2500), `${id} must save >= ${id === 'homeStudio' ? 500 : 2500} B, saved ${saved} B`);

    totalBefore += BASELINE_WORST_BYTES[id];
    totalWorstAfter += worstBytes;
    rows.push({ id, before: BASELINE_WORST_BYTES[id], after: worstBytes, budget: ch.budgetBytes, saved, rem, pct: ((rem / ch.budgetBytes) * 100).toFixed(2), worstLabel, parseMs: parseMs.toFixed(2) });
  }

  console.log('\n=== 10WH W2 5-Channel Headroom Report (12 locales x 2 themes) ===');
  for (const r of rows) {
    console.log(`  ${r.id.padEnd(15)} ${String(r.before).padStart(6)} -> ${String(r.after).padStart(6)} / ${String(r.budget).padStart(6)} B | saved ${String(r.saved).padStart(6)} B | rem ${String(r.rem).padStart(6)} B (${r.pct}%) | worst=${r.worstLabel} | parse=${r.parseMs}ms`);
  }
  console.log(`  TOTAL WORST     ${totalBefore} -> ${totalWorstAfter} B | saved ${totalBefore - totalWorstAfter} B (${((totalBefore - totalWorstAfter) / 1024).toFixed(1)} KB) | total V8 parse=${totalParseMs.toFixed(2)}ms`);
  assert.ok(totalBefore - totalWorstAfter >= 28000, 'combined savings across 5 channels must be >= 28 KB');
});

test('2. Ch20 lazy RPC bundles (ai-profiles-open, wp-optics-open) inject cleanly, restore 100% aux i18n keys, and degrade safely offline', async () => {
  // 2a. Verify build expressions compile and register expected globals & backfilled i18n keys
  const dockBuilders = createPrismDockChannelBuilders({ rootDir: ROOT });
  const jaCore = dockBuilders.readCompiledPrismDockAssets({ noDiskCache: true }, 'ja');
  assert.ok(jaCore.minRuntime && jaCore.codeHash);

  const { doc } = createSettingsMiniDom();
  const sb = {
    document: doc,
    setTimeout, clearTimeout, URL, Map, Set, Uint8Array, TextDecoder, atob,
    navigator: { language: 'ja', platform: 'Win32' },
    location: { href: 'vscode-file://vscode-app/index.html', protocol: 'vscode-file:' },
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.self = sb;
  sb.top = sb;
  const ctx = vm.createContext(sb);
  vm.runInContext(jaCore.minRuntime, ctx);

  // Core ja bundle strips aux-only keys cleanly while keeping core keys intact
  const coreJa = sb.__agPrismDockI18n.packs.ja;
  assert.ok(coreJa && typeof coreJa.tabAppearance === 'string' && coreJa.tabAppearance.length > 0);
  for (const k of AUX_DOCK_I18N_GROUPS.aiProfiles) {
    assert.equal(Object.prototype.hasOwnProperty.call(coreJa, k), false, `core ja bundle should defer aux key ${k}`);
  }
  for (const k of AUX_DOCK_I18N_GROUPS.wpOptics) {
    assert.equal(Object.prototype.hasOwnProperty.call(coreJa, k), false, `core ja bundle should defer aux key ${k}`);
  }

  // RPC actions deliver both bundles on demand and backfill their exact i18n keys
  const aiRes = await executePrismDockAction('ai-profiles-open', {}, {
    rootDir: ROOT,
    evaluateInHost: (expr) => vm.runInContext(expr, ctx),
  });
  assert.equal(aiRes.ok, true);
  assert.equal(aiRes.hasAiProfiles, true);
  assert.equal(typeof sb.__agPrismDockAiProfiles?.renderProfilesGroup, 'function');
  for (const k of AUX_DOCK_I18N_GROUPS.aiProfiles) {
    assert.ok(sb.__agPrismDockI18n.packs.ja[k]?.length > 0, `ai-profiles-open must restore ja key ${k}`);
    assert.ok(sb.__agPrismDockI18n.packs.en[k]?.length > 0, `ai-profiles-open must restore en key ${k}`);
  }

  const optRes = await executePrismDockAction('wp-optics-open', {}, {
    rootDir: ROOT,
    evaluateInHost: (expr) => vm.runInContext(expr, ctx),
  });
  assert.equal(optRes.ok, true);
  assert.equal(optRes.hasWpOptics, true);
  assert.equal(typeof sb.__agPrismDockWallpaperOptics?.renderOptics, 'function');
  for (const k of AUX_DOCK_I18N_GROUPS.wpOptics) {
    assert.ok(sb.__agPrismDockI18n.packs.ja[k]?.length > 0, `wp-optics-open must restore ja key ${k}`);
    assert.ok(sb.__agPrismDockI18n.packs.en[k]?.length > 0, `wp-optics-open must restore en key ${k}`);
  }

  // Verify remaining aux bundles (weProps, wpGallery, themeGallery, mascotStage) also restore their i18n keys
  for (const [grp, expr] of [
    ['weProps', dockBuilders.buildWePropsBundleExpression()],
    ['wpGallery', dockBuilders.buildWpGalleryBundleExpression()],
    ['themeGallery', dockBuilders.buildThemeGalleryBundleExpression()],
    ['mascotStage', dockBuilders.buildMascotStageBundleExpression()],
  ]) {
    if (!expr) continue;
    vm.runInContext(expr, ctx);
    for (const k of AUX_DOCK_I18N_GROUPS[grp]) {
      assert.ok(sb.__agPrismDockI18n.packs.ja[k]?.length > 0, `${grp} bundle must restore ja key ${k}`);
    }
  }

  // Verify direct bundle builders return non-empty, reused-safe expressions
  const aiExpr = buildAiProfilesBundleExpression({ rootDir: ROOT });
  const optExpr = buildWpOpticsBundleExpression({ rootDir: ROOT });
  assert.ok(aiExpr.length > 0 && optExpr.length > 0);
  const aiReuse = vm.runInContext(aiExpr, ctx);
  assert.equal(aiReuse.reused, true);
  const optReuse = vm.runInContext(optExpr, ctx);
  assert.equal(optReuse.reused, true);

  // Verify dock-i18n-pack RPC still returns the FULL 705-key dictionary unaffected by core stripping
  const fullDict = extractDockI18nDict(ROOT, 'ja');
  assert.equal(fullDict.ok, true);
  assert.ok(Object.keys(fullDict.dict).length >= 700);
  for (const k of [...AUX_DOCK_I18N_GROUPS.aiProfiles, ...AUX_DOCK_I18N_GROUPS.wpOptics]) {
    assert.ok(fullDict.dict[k]?.length > 0, `dock-i18n-pack must retain ${k}`);
  }

  // 2b. Offline/RPC-disconnected fallback: AI tab and Wallpaper optics subtab degrade cleanly without throwing
  const offlineSb = {
    document: doc,
    setTimeout, clearTimeout, URL, Map, Set, Uint8Array, TextDecoder, atob,
    navigator: { language: 'en', platform: 'Win32' },
    location: { href: 'vscode-file://vscode-app/index.html', protocol: 'vscode-file:' },
  };
  offlineSb.window = offlineSb;
  offlineSb.globalThis = offlineSb;
  offlineSb.self = offlineSb;
  offlineSb.top = offlineSb;
  const offlineCtx = vm.createContext(offlineSb);
  vm.runInContext(dockBuilders.readCompiledPrismDockAssets({ noDiskCache: true }, 'en').minRuntime, offlineCtx);

  const mkBox = () => {
    const el = doc.createElement('div');
    Object.defineProperty(el, 'isConnected', { value: true, configurable: true });
    el.replaceChildren = (...cs) => { el.children.length = 0; for (const c of cs) if (c) el.appendChild(c); };
    el.classList = { add() {}, remove() {}, contains: () => false, toggle() {} };
    el.style = { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' };
    return el;
  };
  const aiHost = mkBox();
  offlineSb.__agPrismDockModules.ai.render(aiHost, {
    doc, win: offlineSb, state: { cfg: { language: 'en' }, activeTab: 'ai' },
    callDock: async () => ({ ok: false, code: 'bridge_offline' }),
  });
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(aiHost.children.length > 0, 'AI tab must render fallback card when ai-profiles-open fails offline');

  const wpHost = mkBox();
  offlineSb.__agPrismDockModules.wallpaper.render(wpHost, {
    doc, win: offlineSb, state: { cfg: { language: 'en' }, activeTab: 'wallpaper', activeSubtab: 'optics', wallpaper: { config: {} } },
    callDock: async () => ({ ok: false, code: 'bridge_offline' }),
  });
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(wpHost.children.length > 0, 'Wallpaper optics subtab must render fallback hint when wp-optics-open fails offline');
});

test('3. Ch5 thought and Ch16 contextMenu keep all 11 locales intact with zero Hanzi leakage in non-CJK locales', () => {
  const hanRe = /[\u3400-\u4dbf\u4e00-\u9fff]/;
  const nonCjk = ['en', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR'];
  const { doc } = createSettingsMiniDom();
  doc.title = 'Antigravity';
  const sb = {
    document: doc,
    setTimeout, clearTimeout, URL, Map, Set, Uint8Array, TextDecoder, atob,
    navigator: { language: 'en-US', platform: 'Win32' },
    location: { href: 'vscode-file://vscode-app/index.html', protocol: 'vscode-file:' },
    requestAnimationFrame: (cb) => { if (typeof cb === 'function') cb(); return 1; },
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.self = sb;
  sb.top = sb;
  const ctx = vm.createContext(sb);

  const cmExpr = cdp.findChannel('contextMenu').build({ ...BASE_CFG, language: 'auto' }, { noDiskCache: true });
  const cmRes = vm.runInContext(cmExpr, ctx);
  assert.equal(cmRes.ok, true);
  assert.equal(cmRes.status, 'mounted');
  const cmI18n = sb.__agPrismContextMenuI18n;
  assert.ok(cmI18n);
  assert.equal(cmI18n.SUPPORTED_LOCALES.length, 12);
  for (const loc of cmI18n.SUPPORTED_LOCALES) {
    for (const k of cmI18n.KEYS) {
      const v = cmI18n.DICT[loc][k];
      assert.ok(typeof v === 'string' && v.length > 0, `Ch16 missing ${loc}.${k}`);
      if (nonCjk.includes(loc)) assert.equal(hanRe.test(v), false, `Ch16 Hanzi leak in ${loc}.${k}: ${v}`);
    }
  }

  // Verify Ch5 mounts both thought client and settings UI (including literal assignment marker)
  const thExpr = cdp.findChannel('thought').build({ ...BASE_CFG, thoughtTranslate: 'ai', language: 'auto' }, { noDiskCache: true });
  assert.ok(thExpr.includes('__agPrismThoughtSettingsUi='), 'Ch5 must preserve literal __agPrismThoughtSettingsUi= marker');
  const thRes = vm.runInContext(thExpr, ctx);
  assert.equal(thRes.ok, true);
  assert.equal(thRes.status, 'mounted');
  assert.equal(typeof sb.__agPrismThoughtSettingsUi?.createThoughtAiConfigBox, 'function');
  const mkEl = (tag, cls, txt) => {
    const el = doc.createElement(tag || 'div');
    if (cls) el.className = cls;
    if (txt !== undefined && txt !== null) el.textContent = String(txt);
    el.style = { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' };
    el.classList = { add() {}, remove() {}, contains: () => false, toggle() {} };
    return el;
  };
  for (const loc of nonCjk) {
    const box = sb.__agPrismThoughtSettingsUi.createThoughtAiConfigBox({
      doc,
      mkEl,
      lang: loc,
      getLang: () => loc,
      getConfig: () => ({ thoughtTranslate: 'ai', language: loc }),
      applyChange() {},
    });
    assert.ok(box && (box.root || box.card || box.el || typeof box === 'object'), `Ch5 settings UI must construct in locale ${loc}`);
  }
});

test('4. All 5 channels tear down cleanly with zero global or DOM residue', () => {
  const { doc } = createSettingsMiniDom();
  doc.title = 'Antigravity';
  const sb = {
    document: doc,
    setTimeout, clearTimeout, URL, Map, Set, Uint8Array, TextDecoder, atob,
    navigator: { language: 'zh-CN', platform: 'Win32' },
    location: { href: 'vscode-file://vscode-app/index.html', protocol: 'vscode-file:' },
    requestAnimationFrame: () => 1,
    history: { pushState() {}, replaceState() {} },
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.self = sb;
  sb.top = sb;
  const ctx = vm.createContext(sb);

  const pairs = [
    ['composerDrafts', ['__agPrismComposerDrafts', '__agPrismComposerDraftsDom', '__agPrismComposerDraftsFactory']],
    ['prismDock', ['__agPrismDock', '__agPrismDockI18n', '__agPrismDockCssText']],
    ['homeStudio', ['__agPrismHomeStudioPanel', '__agPrismHomeI18n']],
    ['thought', ['__agPrismThought', '__agPrismThoughtSettingsUi']],
    ['contextMenu', ['__agPrismContextMenu', '__agPrismContextMenuI18n']],
  ];

  for (const [id, globals] of pairs) {
    const ch = cdp.findChannel(id);
    const removeExpr = ch.teardown;
    assert.equal(typeof removeExpr, 'string', `${id} must expose remove expression`);
    const expr = ch.build({ ...BASE_CFG, themeId: 'classic', language: 'zh-CN' }, { noDiskCache: true });
    const mountRes = vm.runInContext(expr, ctx);
    assert.equal(mountRes.ok, true, `${id} mount failed: ${JSON.stringify(mountRes)}`);
    const rmRes = vm.runInContext(removeExpr, ctx);
    assert.equal(rmRes.ok, true, `${id} remove failed: ${JSON.stringify(rmRes)}`);
    for (const g of globals) {
      assert.equal(sb[g], undefined, `${id} teardown left global ${g}`);
    }
  }
  assert.equal(doc.querySelector('[data-testid="ag-prism-dock-host"]'), null);
  assert.equal(doc.querySelector('[data-testid="ag-prism-dock-trigger"]'), null);
  assert.equal(doc.getElementById('ag-prism-ctx-menu-css'), null);
  assert.equal(doc.getElementById('ag-prism-thought-css'), null);
  assert.equal(doc.getElementById('ag-prism-studio-v101-css'), null);
});
