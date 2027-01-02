import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { buildSidebarCleanupExpression } from '../src/daemon/channel-coordinator.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const cdp = require(path.join(ROOT, 'cdp.js'));
const { createBundleCache } = require(path.join(ROOT, 'src', 'compiler', 'bundle-cache.cjs'));
const { createCh1Templates } = require(path.join(ROOT, 'src', 'compiler', 'ch1-templates.cjs'));
const { detectForbiddenEvalConstructs } = require(path.join(ROOT, 'src', 'compiler', 'precompiled-channels.cjs'));

const POISON_SENTINEL =
  'Inter __AG_REF_VER__ __AG_REF_HASH__ __TH__ __RT__ __MC__ __MS__ __RAW_BODY__ __ASSETS__ $& $\'';

test('R2-P1-2: buildConfigRefreshExpression and Ch1 fallback single-pass slot replacement preserve placeholder literals in user config', () => {
  const poisonedCfg = {
    ...cdp.DEFAULT_CONFIG,
    language: 'en',
    uiFontCustom: POISON_SENTINEL,
    chatFontCustom: '__AG_REF_VER__',
  };
  const refreshExpr = cdp.buildConfigRefreshExpression(poisonedCfg);
  assert.doesNotThrow(() => new vm.Script(refreshExpr, { filename: 'config-refresh-poison.js' }));

  let capturedCfg = null;
  const win = {
    __agPrism: {
      version: cdp.PLUGIN_VERSION,
      codeHash: cdp.resolveCurrentBundleCodeHash(),
      refreshConfig: (c) => {
        capturedCfg = c;
        return true;
      },
      getState: () => ({ cfg: capturedCfg }),
    },
  };
  const sb = {
    window: win,
    globalThis: win,
    document: { documentElement: { setAttribute() {}, removeAttribute() {} }, querySelectorAll: () => [] },
    navigator: { language: 'en-US', languages: ['en-US'] },
  };
  const res = vm.runInNewContext(refreshExpr, sb);
  assert.equal(res?.refreshed, true);
  assert.equal(capturedCfg?.uiFontCustom, POISON_SENTINEL);
  assert.equal(capturedCfg?.chatFontCustom, '__AG_REF_VER__');

  // Exercise bundle-cache.cjs non-split fallback path (basePrefix === null)
  const templates = createCh1Templates({
    rootDir: ROOT,
    pluginVersion: cdp.PLUGIN_VERSION,
    readConfig: () => poisonedCfg,
    resolveCurrentBundleCodeHash: () => 'h0',
    detectSystemUiLocale: () => 'en',
  });
  const fakeCompiler = {
    clearMemCaches() {},
    compileBaseInjectTemplate: () => ({
      codeHash: 'h0',
      basePrefix: null,
      baseSuffix: null,
      baseSha256: null,
      packedCss: '"/*css*/"',
      bundle: '/*bundle*/',
      cssHashJson: '"ch0"',
      codeHashJson: '"h0"',
    }),
    getCssSig: () => 'sig',
    hasCompiledUnifiedBundle: () => true,
  };
  const cache = createBundleCache({
    rootDir: ROOT,
    pluginVersion: cdp.PLUGIN_VERSION,
    compiler: fakeCompiler,
    templates,
    stats: {},
    readConfig: () => poisonedCfg,
  });
  const fallbackExpr = cache.buildInjectExpression(
    { ...poisonedCfg, uiFontCustom: 'X __AG_INJ_CODEHASH__ __AG_INJ_BUNDLE__();' },
    { noDiskCache: true }
  );
  assert.doesNotThrow(() => new vm.Script(fallbackExpr, { filename: 'ch1-fallback-poison.js' }));
  assert.ok(fallbackExpr.includes('X __AG_INJ_CODEHASH__ __AG_INJ_BUNDLE__();'));
});

test('R2-P1-2: all channel builders using single-pass replacement survive placeholder literals in user config & theme CSS', () => {
  const poisonedBase = {
    ...cdp.DEFAULT_CONFIG,
    language: 'en',
    thoughtTranslate: 'ai',
    thoughtTrigger: '__TH__ __MC__ __MS__',
    thoughtView: 'bilingual',
    promptEnhancer: 'on',
    contextGuard: 'on',
    hostPerf: 'on',
    codexFlow: 'on',
    sideStage: 'on',
    nativeSkin: 'on',
    convReorder: 'on',
    userBubbleStyle: 'prism',
    permissionIconTone: 'duotone',
    holidaySnow: 'on',
    motionLevel: 'ultra',
    themeId: 'classic',
    uiFontCustom: POISON_SENTINEL,
    effortMemoryMap: { [POISON_SENTINEL]: 'high' },
    themePrefs: { 'sample-ext': { customLabel: '__TH__ __ASSETS__' } },
  };

  const channelIds = [
    'thought',
    'prismDock',
    'visualAccents',
    'promptEnhancer',
    'contextGuard',
    'hostPerf',
    'codexFlow',
    'sideStage',
    'nativeSkin',
    'convReorder',
    'holidaySnow',
    'mascotBond',
  ];
  for (const id of channelIds) {
    const ch = cdp.findChannel(id);
    assert.ok(ch, `Missing channel ${id}`);
    const expr = ch._buildForReport(poisonedBase, { noDiskCache: true });
    assert.ok(expr.length > 0, `Channel ${id} must produce non-empty expression`);
    assert.doesNotThrow(
      () => new vm.Script(expr, { filename: `poison-${id}.js` }),
      `Channel ${id} must produce syntactically valid JS when config contains placeholder literals`
    );
  }

  // Ch30 themePack (R3-P2-2): short uncompressed external CSS containing __BC__ __TH__ __ASSETS__ must survive Stage 1 + Stage 2 verbatim
  const shortCss = ':root{--ag-x:"__BC__ __TH__ __ASSETS__";}';
  const cssSha = crypto.createHash('sha256').update(shortCss, 'utf8').digest('hex');
  const themeExpr = cdp.buildThemePackChannel(
    { ...poisonedBase, themeId: 'sample-ext' },
    {
      noDiskCache: true,
      externalTheme: {
        id: 'sample-ext',
        cssText: shortCss,
        assets: [{ path: 'a.png', sha256: cssSha }],
        manifest: {
          id: 'sample-ext',
          kind: 'theme',
          entry: 'theme.css',
          integrity: { algorithm: 'sha256', files: { 'theme.css': cssSha } },
        },
      },
    }
  );
  assert.ok(themeExpr.length > 0, 'themePack must compile sample-ext');
  assert.doesNotThrow(() => new vm.Script(themeExpr, { filename: 'poison-themePack.js' }));
  assert.ok(themeExpr.includes('__TH__ __ASSETS__'), 'themePrefs literal must survive intact');
  const appendedStyles = [];
  const tWin = {
    location: { href: 'http://127.0.0.1:5173/', protocol: 'http:', hostname: '127.0.0.1' },
  };
  tWin.self = tWin;
  tWin.top = tWin;
  const tDoc = {
    readyState: 'complete',
    title: 'Antigravity',
    documentElement: { setAttribute() {}, removeAttribute() {} },
    body: { classList: { contains: (c) => c === 'theme-standalone' } },
    head: { appendChild: (el) => { appendedStyles.push(el); return el; } },
    createElement: (tag) => ({ tagName: tag, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, remove() {} }),
    getElementById: () => null,
    querySelector: () => null,
  };
  const mountRes = vm.runInNewContext(themeExpr, {
    window: tWin,
    globalThis: tWin,
    document: tDoc,
    location: tWin.location,
    Promise,
    Object,
    Array,
    JSON,
    TextEncoder,
  });
  assert.equal(mountRes?.ok, true, 'short external theme containing __BC__/__TH__ must mount cleanly');
  assert.equal(
    appendedStyles[0]?.textContent,
    ':root{--ag-x:"__BC__ __TH__ __ASSETS__"}',
    'short external CSS literal __BC__/__TH__/__ASSETS__ must reach DOM verbatim'
  );
});

test('R3-P2-3: detectForbiddenEvalConstructs ignores condition-header parens (if/while/for/with) while blocking real grouped eval/Function calls', () => {
  for (const safeSnippet of [
    'if (x instanceof Function) (cb)();',
    'while (fn === Function) (cb)();',
    'for (const f of [Function]) (cb)();',
    'with (Function) (cb)();',
    'if (typeof eval === "function") (cb)();',
  ]) {
    assert.deepEqual(
      detectForbiddenEvalConstructs(safeSnippet),
      { hasEvalCall: false, hasNewFunction: false, clean: true },
      `statement condition header must not false-positive: ${safeSnippet}`
    );
  }
  for (const blockedSnippet of [
    'if ((eval)("1")) {}',
    'if ((0, Function)("return 1")()) {}',
    'while ((Function)("return 0")()) {}',
    'return (eval)("1");',
    'const f = new (Function)("return 1");',
  ]) {
    assert.equal(
      detectForbiddenEvalConstructs(blockedSnippet).clean,
      false,
      `real grouped eval/Function invocation must still be blocked: ${blockedSnippet}`
    );
  }
});

test('R2-P2-2: MASCOT_WRAPPER_TPL off/borealis branch deletes __agDualMascotRigParts and buildSidebarCleanupExpression(false) detects orphan __agPrismSidebarParts', () => {
  // 1) Mascot channel live-off / borealis branch deletes __agDualMascotRigParts on both window and globalThis
  const mascotExpr = cdp.buildMascotChannelExpression({ ...cdp.DEFAULT_CONFIG, mascot: 'crab', themeId: 'classic' }, { noDiskCache: true });
  assert.ok(mascotExpr.length > 0);
  for (const mode of ['off', 'borealis']) {
    const win = {
      __agPrism: { getState: () => ({ cfg: { mascot: mode === 'off' ? 'off' : 'crab', themeId: mode === 'borealis' ? 'borealis' : 'classic' } }) },
      __agDualMascotRigParts: { base: () => {} },
    };
    win.self = win;
    win.top = win;
    const gObj = { __agDualMascotRigParts: { base: () => {} } };
    const sb = {
      window: win,
      globalThis: gObj,
      document: {
        documentElement: {
          getAttribute: (k) => (k === 'data-ag-theme-id' && mode === 'borealis' ? 'borealis' : null),
          removeAttribute() {},
        },
        getElementById: () => null,
        querySelectorAll: () => [],
      },
    };
    const res = vm.runInNewContext(mascotExpr, sb);
    assert.equal(res?.status, 'off', `Mascot wrapper must short-circuit to off under mode=${mode}`);
    assert.equal('__agDualMascotRigParts' in win, false, `window.__agDualMascotRigParts must be deleted under mode=${mode}`);
    assert.equal('__agDualMascotRigParts' in gObj, false, `globalThis.__agDualMascotRigParts must be deleted under mode=${mode}`);
  }

  // 2) buildSidebarCleanupExpression(false) detects orphan __agPrismSidebarParts even when __agPrismSidebar & DOM are absent
  const cleanupExpr = buildSidebarCleanupExpression(false);
  const sWin = { __agPrismSidebarParts: { partial: true } };
  const sGlobal = { __agPrismSidebarParts: { partial: true } };
  const sSb = {
    window: sWin,
    globalThis: sGlobal,
    document: {
      documentElement: { setAttribute() {}, removeAttribute() {} },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
    },
  };
  const cleanRes = vm.runInNewContext(cleanupExpr, sSb);
  assert.equal(cleanRes?.status, 'cleaned', 'Orphan __agPrismSidebarParts must trigger residue cleanup');
  assert.equal('__agPrismSidebarParts' in sWin, false, 'window.__agPrismSidebarParts must be deleted');
  assert.equal('__agPrismSidebarParts' in sGlobal, false, 'globalThis.__agPrismSidebarParts must be deleted');

  // When completely clean, buildSidebarCleanupExpression(false) still fast-paths to status: 'clean'
  const noopRes = vm.runInNewContext(cleanupExpr, sSb);
  assert.equal(noopRes?.status, 'clean');
});
