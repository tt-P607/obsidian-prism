import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');

const cacheValidate = require(path.join(ROOT, 'src', 'compiler', 'cache-validate.cjs'));
const { createBundleCache } = require(path.join(ROOT, 'src', 'compiler', 'bundle-cache.cjs'));
const { createCh1Compiler } = require(path.join(ROOT, 'src', 'compiler', 'ch1-bundle.cjs'));
const { createCh1Templates } = require(path.join(ROOT, 'src', 'compiler', 'ch1-templates.cjs'));
const { createBundleCacheIo } = require(path.join(ROOT, 'src', 'compiler', 'bundle-cache-io.cjs'));
const { listSelfFingerprintFiles } = require(path.join(ROOT, 'src', 'compiler', 'bundle-source-stats.cjs'));
const { compileUiRuntimeFactory } = require(path.join(ROOT, 'src', 'utils', 'ui-runtime-assembler.cjs'));
const { compileRippleCoreApi } = require(path.join(ROOT, 'src', 'utils', 'ripple-core-assembler.cjs'));
const { DEFAULT_CONFIG } = require(path.join(ROOT, 'src', 'config', 'schema.cjs'));
const cdp = require(path.join(ROOT, 'cdp.js'));
const { PLUGIN_VERSION } = cdp;

test('OPT-04: isShardedCachePath detects custom sharded directories and mascotBondCore shard slot resolves cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-shard-custom-'));
  const customSub = path.join(tmpDir, 'my-custom-cache-dir');
  fs.mkdirSync(customSub, { recursive: true });
  try {
    assert.equal(cacheValidate.isShardedCachePath(customSub), false);
    assert.equal(cacheValidate.isShardedCachePath(customSub, { sharded: true }), true);
    fs.writeFileSync(path.join(customSub, 'ch1.json'), '{}', 'utf8');
    assert.equal(cacheValidate.isShardedCachePath(customSub), true);
    assert.equal(cacheValidate.isShardedCachePath(customSub, { sharded: false }), false);
    assert.equal(cacheValidate.isShardedCachePath(path.join(tmpDir, 'nonexistent.json')), false);
    assert.equal(cacheValidate.resolveChannelShardFilename('mascotBondCore'), 'ch-mascotBond-core.json');
    assert.equal(cacheValidate.resolveChannelCacheFormat('mascotBondCore'), 'minRuntime');
    assert.equal(cacheValidate.resolveChannelStatsKey('mascotBondCore'), 'mascotBond');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('OPT-04: noDiskCache compile followed by cachePath reuses curMem without recompiling, and warm curMem skips disk statSync', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-mem-reuse-'));
  const cacheDir = path.join(tmpDir, 'custom-shards');
  fs.mkdirSync(cacheDir, { recursive: true });
  try {
    const stats = {
      cssMinifyRuns: 0,
      mangledUnitRuns: 0,
      compileUnifiedRuns: 0,
      diskHits: 0,
      diskBaseHits: 0,
      diskMisses: 0,
      diskWrites: 0,
      diskWriteFailures: 0,
      channelDiskHits: 0,
      channelFastStatHits: 0,
      channelDiskMisses: 0,
      channelCompileRuns: 0,
      channelHitsByName: {},
    };
    const templates = createCh1Templates({
      rootDir: ROOT,
      pluginVersion: PLUGIN_VERSION,
      readConfig: () => ({ ...DEFAULT_CONFIG }),
      resolveCurrentBundleCodeHash: () => 'test',
      detectSystemUiLocale: () => 'en',
    });
    const compiler = createCh1Compiler({
      rootDir: ROOT,
      stats,
      getInjectWrapperTemplate: templates.getInjectWrapperTemplate,
    });
    const cache = createBundleCache({
      rootDir: ROOT,
      pluginVersion: PLUGIN_VERSION,
      compiler,
      templates,
      stats,
      readConfig: () => ({ ...DEFAULT_CONFIG }),
    });

    const { computeHash, sha256Text } = require(path.join(ROOT, 'src', 'utils', 'fs-safe.cjs'));
    let compileCalls = 0;
    const fileEntries = [{ rel: 'context-menu-btw.js', fullPath: path.join(ROOT, 'context-menu-btw.js') }];
    const expectedCode = '(()=>{})()';
    const expectedHash = computeHash(expectedCode);
    const compileFn = () => {
      compileCalls += 1;
      return { minRuntime: expectedCode, codeHash: expectedHash };
    };
    const toCacheEntry = (a, sourceHash) => ({
      sourceHash,
      codeHash: a.codeHash,
      minRuntime: a.minRuntime,
      payloadSha256: sha256Text(`${a.codeHash}\0${a.minRuntime}`),
      updatedAt: Date.now(),
    });
    const fromCacheEntry = (e) => ({ minRuntime: e.minRuntime, codeHash: e.codeHash });

    // 1) noDiskCache compile
    const r1 = cache.resolveChannelAssetsWithDiskCache({
      channelName: 'contextMenu',
      sig: 'sig-1',
      fileEntries,
      opts: { noDiskCache: true },
      compileFn,
      toCacheEntry,
      fromCacheEntry,
    });
    assert.equal(compileCalls, 1);
    assert.equal(r1.codeHash, expectedHash);

    // 2) Follow-up with cachePath must persist curMem without running compileFn a second time
    const r2 = cache.resolveChannelAssetsWithDiskCache({
      channelName: 'contextMenu',
      sig: 'sig-1',
      fileEntries,
      opts: { cachePath: cacheDir, sharded: true },
      compileFn,
      toCacheEntry,
      fromCacheEntry,
    });
    assert.equal(compileCalls, 1, 'Must NOT recompile when curMem already matches sig');
    assert.equal(stats.diskWriteFailures, 0);
    assert.equal(fs.existsSync(path.join(cacheDir, 'ch-contextMenu.json')), true);
    assert.equal(r2.codeHash, expectedHash);

    // 3) Warm re-entry with same cachePath must return curMem with 0 disk I/O
    const origStatSync = fs.statSync;
    let statCount = 0;
    fs.statSync = (...args) => {
      statCount += 1;
      return origStatSync(...args);
    };
    try {
      const r3 = cache.resolveChannelAssetsWithDiskCache({
        channelName: 'contextMenu',
        sig: 'sig-1',
        fileEntries,
        opts: { cachePath: cacheDir },
        compileFn,
        toCacheEntry,
        fromCacheEntry,
      });
      assert.equal(r3.codeHash, expectedHash);
      assert.equal(statCount, 0, 'Warm curMem + cachedPaths hit must perform 0 statSync calls');
    } finally {
      fs.statSync = origStatSync;
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('OPT-05: bundle-cache-io memoizes shared compiler and channel file stats across multi-channel fast-stat checks', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-stat-memo-'));
  const cacheDir = path.join(tmpDir, '.bundle-cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  try {
    const enabledCfg = {
      ...cdp.DEFAULT_CONFIG,
      omniModule: 'on',
      sidebarStudio: 'on',
      thoughtTranslate: 'ai',
      periodicModelPicker: 'standard',
      mascot: 'crab',
      homeLayout: 'studio',
      telemetryModule: 'auto',
      effortSliderModule: 'on',
      contextMenu: true,
      projectPartitions: 'on',
      sidePanelVerticalTabs: 'on',
      customCss: 'on',
      promptEnhancer: 'on',
      contextGuard: 'on',
    };
    // Warm up sharded cache on disk first
    cdp.resetBundleCacheStats();
    cdp.getChannelBudgetReport(enabledCfg, { cachePath: cacheDir });
    cdp.flushPendingBundleCache(cacheDir);

    // Cold io instance simulating daemon restart reading all 16+ shards
    const templates = createCh1Templates({
      rootDir: ROOT,
      pluginVersion: PLUGIN_VERSION,
      readConfig: () => enabledCfg,
      resolveCurrentBundleCodeHash: () => 'test',
      detectSystemUiLocale: () => 'en',
    });
    const io = createBundleCacheIo({ rootDir: ROOT, pluginVersion: PLUGIN_VERSION, templates });
    const channels = cdp.CHANNEL_REGISTRY.filter((ch) => ch.shouldEnable(enabledCfg));

    const origStatSync = fs.statSync;
    let statCalls = 0, hits = 0, sharedReads = 0;
    fs.statSync = (...args) => {
      statCalls += 1;
      if (args[0] === path.join(ROOT, 'cdp.js')) sharedReads++;
      return origStatSync(...args);
    };
    try {
      io.beginStatEpoch();
      try {
        for (const ch of channels) {
          const fileEntries = ch.files.map((rel) => ({ rel, fullPath: path.join(ROOT, ...rel.split('/')) }));
          const lookup = io.tryReadChannelCacheHitSync(cacheDir, ch.id, () => '', { fileEntries, opts: { sharded: true } });
          if (lookup.hit && lookup.usedFastStat) hits++;
        }
      } finally {
        io.endStatEpoch();
      }
    } finally {
      fs.statSync = origStatSync;
    }

    assert.ok(hits > 1, 'must verify real disk hits, not just count failed lookups');
    assert.equal(sharedReads, 1, 'a shard miss must not evict the shared source snapshot');
    assert.ok(statCalls < 150, `Expected < 150 statSync calls across ${channels.length} channels, got ${statCalls}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('P1-1: getBundleSourceFiles includes host-bridge.js, invalidates disk & _warmBaseCache on edit, and listSelfFingerprintFiles covers compiler deps', () => {
  const selfRels = new Set(listSelfFingerprintFiles(ROOT).map((f) => f.rel));
  for (const dep of [
    'src/config/dlc-trust-roots.cjs',
    'src/utils/custom-css-io.cjs',
    'src/compat/host-selectors.cjs',
    'src/utils/sync-manifest.cjs',
  ]) {
    assert.ok(selfRels.has(dep), `listSelfFingerprintFiles must include ${dep}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-p1-1-hb-'));
  const hbDir = path.join(tmpDir, 'src', 'runtime');
  const cacheDir = path.join(tmpDir, 'shards');
  fs.mkdirSync(hbDir, { recursive: true });
  fs.mkdirSync(cacheDir, { recursive: true });
  try {
    // Copy minimal files needed to compile Ch1 from an isolated rootDir
    const copyFile = (rel) => {
      const src = path.join(ROOT, ...rel.split('/'));
      if (!fs.existsSync(src)) return;
      const dst = path.join(tmpDir, ...rel.split('/'));
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    };
    const templatesForList = createCh1Templates({
      rootDir: ROOT,
      pluginVersion: PLUGIN_VERSION,
      readConfig: () => ({ ...DEFAULT_CONFIG }),
      resolveCurrentBundleCodeHash: () => 'test',
      detectSystemUiLocale: () => 'en',
    });
    const ioList = createBundleCacheIo({ rootDir: ROOT, pluginVersion: PLUGIN_VERSION, templates: templatesForList });
    const bundleFiles = ioList.getBundleSourceFiles();
    assert.ok(
      bundleFiles.some((f) => f.rel === 'src/runtime/host-bridge.js'),
      'getBundleSourceFiles must include src/runtime/host-bridge.js'
    );
    for (const f of bundleFiles) copyFile(f.rel);

    const makeStack = () => {
      const stats = {
        cssMinifyRuns: 0,
        mangledUnitRuns: 0,
        compileUnifiedRuns: 0,
        diskHits: 0,
        diskFastStatHits: 0,
        diskBaseHits: 0,
        diskMisses: 0,
        diskReadFallbacks: 0,
        diskWrites: 0,
        diskWriteFailures: 0,
        channelDiskHits: 0,
        channelFastStatHits: 0,
        channelDiskMisses: 0,
        channelCompileRuns: 0,
        channelHitsByName: {},
        lastOutcome: 'init',
        lastCachePath: '',
      };
      const templates = createCh1Templates({
        rootDir: tmpDir,
        pluginVersion: PLUGIN_VERSION,
        readConfig: () => ({ ...DEFAULT_CONFIG }),
        resolveCurrentBundleCodeHash: () => 'test',
        detectSystemUiLocale: () => 'en',
      });
      const compiler = createCh1Compiler({
        rootDir: tmpDir,
        stats,
        getInjectWrapperTemplate: templates.getInjectWrapperTemplate,
      });
      const cache = createBundleCache({
        rootDir: tmpDir,
        pluginVersion: PLUGIN_VERSION,
        compiler,
        templates,
        stats,
        readConfig: () => ({ ...DEFAULT_CONFIG }),
      });
      return { cache, stats };
    };

    const hbPath = path.join(tmpDir, 'src', 'runtime', 'host-bridge.js');
    const origHb = fs.readFileSync(hbPath, 'utf8');
    const v1Marker = '/*HB_V1_SENTINEL*/';
    const v2Marker = '/*HB_V2_SENTINEL*/';
    assert.ok(origHb.includes('/*__HB_BODY_START__*/'), 'host-bridge.js must have body markers');
    fs.writeFileSync(hbPath, origHb.replace('/*__HB_BODY_START__*/', `/*__HB_BODY_START__*/const __hbVer="${v1Marker}";`), 'utf8');

    const s1 = makeStack();
    const expr1 = s1.cache.buildInjectExpression({ ...DEFAULT_CONFIG, language: 'en' }, { cachePath: cacheDir, sharded: true });
    assert.ok(expr1.includes(v1Marker), 'V1 bundle must embed V1 host-bridge');
    assert.equal(fs.existsSync(path.join(cacheDir, 'ch1.json')), true, 'ch1.json must be persisted on disk');

    // Warm base cache via deferCacheWrite + hot edit of host-bridge.js in same process
    fs.writeFileSync(hbPath, origHb.replace('/*__HB_BODY_START__*/', `/*__HB_BODY_START__*/const __hbVer="${v2Marker}";`), 'utf8');
    const tFuture = new Date(Date.now() + 2000);
    fs.utimesSync(hbPath, tFuture, tFuture);

    // Same-process warm-base path must miss BOTH _warmBaseCache and disk cache, recompiling V2
    const expr2 = s1.cache.buildInjectExpression(
      { ...DEFAULT_CONFIG, language: 'en', palette: 'warm' },
      { cachePath: cacheDir, sharded: true, deferCacheWrite: true }
    );
    assert.ok(expr2.includes(v2Marker), 'same-process host-bridge edit must recompile V2 instead of reusing V1 disk cache');
    assert.ok(!expr2.includes(v1Marker), 'V2 bundle must not contain stale V1 host-bridge');
    s1.cache.flushPendingBundleCache(cacheDir);

    // Cold process must also miss stale disk cache when host-bridge.js changes again
    const v3Marker = '/*HB_V3_SENTINEL*/';
    fs.writeFileSync(hbPath, origHb.replace('/*__HB_BODY_START__*/', `/*__HB_BODY_START__*/const __hbVer="${v3Marker}";`), 'utf8');
    const tFuture2 = new Date(Date.now() + 4000);
    fs.utimesSync(hbPath, tFuture2, tFuture2);

    const s2 = makeStack();
    const expr3 = s2.cache.buildInjectExpression({ ...DEFAULT_CONFIG, language: 'en' }, { cachePath: cacheDir, sharded: true });
    assert.ok(expr3.includes(v3Marker), 'cold process must invalidate disk ch1.json on host-bridge.js edit');
    assert.equal(s2.stats.diskHits, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('P1-2: computeBundleFastConfigKey distinguishes pmAuto=1 (implicit default) vs explicit balanced (pmAuto=0)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-p1-2-pmauto-'));
  try {
    const templates = createCh1Templates({
      rootDir: tmpDir,
      pluginVersion: PLUGIN_VERSION,
      readConfig: () => ({ ...DEFAULT_CONFIG }),
      resolveCurrentBundleCodeHash: () => 'test',
      detectSystemUiLocale: () => 'en',
    });
    const io = createBundleCacheIo({ rootDir: tmpDir, pluginVersion: PLUGIN_VERSION, templates });
    const fullDefaultCfg = { ...DEFAULT_CONFIG, performanceMode: 'balanced', language: 'en' };

    // 1) No config.json on disk -> pmAuto === 1
    assert.equal(templates.resolvePerfModeAutoTag(fullDefaultCfg), 1);
    const fkAuto = io.computeBundleFastConfigKey(fullDefaultCfg);

    // 2) User explicitly saves balanced to disk config.json -> pmAuto === 0
    fs.writeFileSync(
      path.join(tmpDir, 'config.json'),
      JSON.stringify({ performanceMode: 'balanced', perfModeExplicit: true }),
      'utf8'
    );
    assert.equal(templates.resolvePerfModeAutoTag(fullDefaultCfg), 0);
    const fkExplicit = io.computeBundleFastConfigKey(fullDefaultCfg);

    assert.notEqual(fkAuto, fkExplicit, 'pmAuto=1 and explicit balanced (pmAuto=0) must never collide on fastConfigKey');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('P1-3: prepareRuntimePart(ripple-core.js) assembles and GLSL-minifies non-disk-identical rawSource', () => {
  const stats = { cssMinifyRuns: 0, mangledUnitRuns: 0, compileUnifiedRuns: 0 };
  const templates = createCh1Templates({
    rootDir: ROOT,
    pluginVersion: PLUGIN_VERSION,
    readConfig: () => ({ ...DEFAULT_CONFIG }),
    resolveCurrentBundleCodeHash: () => 'test',
    detectSystemUiLocale: () => 'en',
  });
  const compiler = createCh1Compiler({
    rootDir: ROOT,
    stats,
    getInjectWrapperTemplate: templates.getInjectWrapperTemplate,
  });
  const diskRaw = fs.readFileSync(path.join(ROOT, 'ripple-core.js'), 'utf8');
  const modifiedRaw = `${diskRaw}\n/* 1-byte non-disk diff */\n`;
  const out = compiler.prepareRuntimePart('ripple-core.js', modifiedRaw);
  assert.ok(Buffer.byteLength(out, 'utf8') > 15_000, `expected assembled ripple-core output (>15KB), got ${Buffer.byteLength(out, 'utf8')} B`);
  assert.ok(!out.includes('/* @ripple-core:inject */'), 'inject marker must be expanded');
  assert.ok(!out.includes('ripple-core-assembler.cjs'), 'CJS assembler require must be stripped');
  // Execute compiled output in VM to verify zero ReferenceError (e.g. freeze is not defined)
  const sandbox = { window: {}, document: {}, globalThis: null, Math, Object, Array, Float32Array, Uint16Array, Set, Map, Number, String, Boolean, Error, TypeError, performance: { now: () => 0 }, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, setTimeout, clearTimeout };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.runInNewContext(out, sandbox);
  assert.equal(typeof sandbox.__agCsRippleCore?.createWaveField, 'function', 'compiled ripple-core must expose __agCsRippleCore API');
});

test('P1-12 & P2-3: configRefresh invokes __agPrismCssMgr.sync (no P TDZ) and cleans __agPrismSidebarParts / __agDualMascotRigParts', () => {
  const codeHash = 'test-hash-123';
  const templates = createCh1Templates({
    rootDir: ROOT,
    pluginVersion: PLUGIN_VERSION,
    readConfig: () => ({ ...DEFAULT_CONFIG }),
    resolveCurrentBundleCodeHash: () => codeHash,
    detectSystemUiLocale: () => 'en',
  });
  const refreshExpr = templates.buildConfigRefreshExpression({
    ...DEFAULT_CONFIG,
    sidebarStudio: 'off',
    mascot: 'off',
  });

  let cssSyncCalledWith = null;
  let sidebarDestroyed = false;
  let mascotDisposed = false;
  const attrs = new Map();
  const docEl = {
    setAttribute(k, v) { attrs.set(k, v); },
    removeAttribute(k) { attrs.delete(k); },
  };
  const win = {
    __agPrism: {
      version: PLUGIN_VERSION,
      codeHash,
      refreshConfig: () => true,
      getState: () => ({ cfg: { ...DEFAULT_CONFIG, sidebarStudio: 'off', mascot: 'off' } }),
      sync: () => {},
    },
    __agPrismCssMgr: {
      sync: (cfg) => { cssSyncCalledWith = cfg; },
    },
    __agPrismSidebar: { destroy: () => { sidebarDestroyed = true; } },
    __agPrismSidebarParts: { partial: true },
    __agDualMascotRig: { dispose: () => { mascotDisposed = true; } },
    __agDualMascotRigParts: { partial: true },
  };
  const globalObj = {
    __agPrismSidebar: win.__agPrismSidebar,
    __agPrismSidebarParts: { partial: true },
    __agDualMascotRig: win.__agDualMascotRig,
    __agDualMascotRigParts: { partial: true },
  };
  const sandbox = {
    window: win,
    globalThis: globalObj,
    document: { documentElement: docEl, querySelectorAll: () => [] },
    navigator: { language: 'en-US', languages: ['en-US'] },
  };
  const res = vm.runInNewContext(refreshExpr, sandbox);
  assert.equal(res.refreshed, true);
  assert.ok(cssSyncCalledWith && typeof cssSyncCalledWith === 'object', 'CssMgr.sync(e) must execute without TDZ ReferenceError');
  assert.equal(sidebarDestroyed, true);
  assert.equal(mascotDisposed, true);
  assert.equal('__agPrismSidebarParts' in win, false, 'window.__agPrismSidebarParts must be deleted');
  assert.equal('__agPrismSidebarParts' in globalObj, false, 'globalThis.__agPrismSidebarParts must be deleted');
  assert.equal('__agDualMascotRigParts' in win, false, 'window.__agDualMascotRigParts must be deleted');
  assert.equal('__agDualMascotRigParts' in globalObj, false, 'globalThis.__agDualMascotRigParts must be deleted');
});

test('P2-9: assemblers isolate cachedSig by rootDir, statFileWithSelfMemo drops 200ms outside-epoch memo, and _warmBaseCache persists fastConfigKey', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-p2-9-'));
  try {
    // 1) Two isolated rootDirs with identical file sizes/mtimes must not share assembler cache
    const rootA = path.join(tmpDir, 'rootA');
    const rootB = path.join(tmpDir, 'rootB');
    const copyTree = (dstRoot, marker) => {
      const files = [
        'ui-runtime.js',
        ...require(path.join(ROOT, 'src', 'utils', 'ui-runtime-assembler.cjs')).UI_CORE_PARTS,
        'ripple-core.js',
        ...require(path.join(ROOT, 'src', 'utils', 'ripple-core-assembler.cjs')).RIPPLE_CORE_PARTS,
      ];
      for (const rel of files) {
        const src = path.join(ROOT, ...rel.split('/'));
        const dst = path.join(dstRoot, ...rel.split('/'));
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        let body = fs.readFileSync(src, 'utf8');
        if (rel === 'ui-runtime.js') body = body.replace("'use strict';", `'use strict';/*${marker}*/`);
        if (rel === 'ripple-core.js') body = body.replace("'use strict';", `'use strict';/*${marker}*/`);
        fs.writeFileSync(dst, body, 'utf8');
        const fixedTime = new Date(1700000000000);
        fs.utimesSync(dst, fixedTime, fixedTime);
      }
    };
    copyTree(rootA, 'ROOT_A_TAG');
    copyTree(rootB, 'ROOT_B_TAG');
    const uiA = compileUiRuntimeFactory(rootA);
    const uiB = compileUiRuntimeFactory(rootB);
    assert.notEqual(uiA, uiB, 'compileUiRuntimeFactory must key cache by rootDir even when mtime/size match');
    const ripA = compileRippleCoreApi(rootA);
    const ripB = compileRippleCoreApi(rootB);
    assert.notEqual(ripA, ripB, 'compileRippleCoreApi must key cache by rootDir even when mtime/size match');

    // 2) statFileWithSelfMemo must observe immediate edits outside beginStatEpoch (no 200ms stale window)
    const selfRoot = path.join(tmpDir, 'self-stat-root');
    fs.mkdirSync(path.join(selfRoot, 'src', 'compiler'), { recursive: true });
    fs.mkdirSync(path.join(selfRoot, 'src', 'channels'), { recursive: true });
    const cdpFile = path.join(selfRoot, 'cdp.js');
    fs.writeFileSync(cdpFile, '// v1\n', 'utf8');
    const templates = createCh1Templates({
      rootDir: selfRoot,
      pluginVersion: PLUGIN_VERSION,
      readConfig: () => ({ ...DEFAULT_CONFIG }),
      resolveCurrentBundleCodeHash: () => 'test',
      detectSystemUiLocale: () => 'en',
    });
    const io = createBundleCacheIo({ rootDir: selfRoot, pluginVersion: PLUGIN_VERSION, templates });
    // Prime self file list
    io.getBundleSourceFiles();
    const st1 = io.statFileSync(cdpFile);
    fs.writeFileSync(cdpFile, '// v2 longer content immediately written\n', 'utf8');
    const st2 = io.statFileSync(cdpFile);
    assert.notEqual(st1.size, st2.size, 'statFileSync outside statEpoch must immediately reflect self-file edits');

    // 3) _warmBaseCache hit branch persists fastConfigKey on flush
    const cacheDir = path.join(tmpDir, 'warm-shards');
    fs.mkdirSync(cacheDir, { recursive: true });
    const stats = {
      cssMinifyRuns: 0,
      mangledUnitRuns: 0,
      compileUnifiedRuns: 0,
      diskHits: 0,
      diskFastStatHits: 0,
      diskBaseHits: 0,
      diskMisses: 0,
      diskReadFallbacks: 0,
      diskWrites: 0,
      diskWriteFailures: 0,
      channelDiskHits: 0,
      channelFastStatHits: 0,
      channelDiskMisses: 0,
      channelCompileRuns: 0,
      channelHitsByName: {},
      lastOutcome: 'init',
      lastCachePath: '',
    };
    const tReal = createCh1Templates({
      rootDir: ROOT,
      pluginVersion: PLUGIN_VERSION,
      readConfig: () => ({ ...DEFAULT_CONFIG }),
      resolveCurrentBundleCodeHash: () => 'test',
      detectSystemUiLocale: () => 'en',
    });
    const compReal = createCh1Compiler({
      rootDir: ROOT,
      stats,
      getInjectWrapperTemplate: tReal.getInjectWrapperTemplate,
    });
    const bCache = createBundleCache({
      rootDir: ROOT,
      pluginVersion: PLUGIN_VERSION,
      compiler: compReal,
      templates: tReal,
      stats,
      readConfig: () => ({ ...DEFAULT_CONFIG }),
    });
    bCache.buildInjectExpression({ ...DEFAULT_CONFIG, language: 'en' }, { cachePath: cacheDir, sharded: true });
    const cfgWarm = { ...DEFAULT_CONFIG, language: 'en', palette: 'warm' };
    bCache.buildInjectExpression(cfgWarm, { cachePath: cacheDir, sharded: true, deferCacheWrite: true });
    assert.equal(stats.lastOutcome, 'warm-base-hit');
    bCache.flushPendingBundleCache(cacheDir);
    const ch1Disk = JSON.parse(fs.readFileSync(path.join(cacheDir, 'ch1.json'), 'utf8'));
    const warmEntry = ch1Disk.entries.find((ent) => ent.bootCfgJson && ent.bootCfgJson.includes('"palette":"warm"'));
    assert.ok(warmEntry, 'warm-base-hit entry must be written to ch1.json');
    assert.match(String(warmEntry.fastConfigKey || ''), /^[a-f0-9]{64}$/, 'warm-base-hit entry must persist valid fastConfigKey');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
