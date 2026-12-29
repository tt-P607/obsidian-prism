import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const { createWallpaperChannelBuilders, WALLPAPER_L1_RUNTIME_FILES } = require(path.join(ROOT_DIR, 'src', 'channels', 'builders-wallpaper.cjs'));
const { isValidChannelCacheEntry } = require(path.join(ROOT_DIR, 'src', 'compiler', 'cache-validate.cjs'));
const { createBundleCache } = require(path.join(ROOT_DIR, 'src', 'compiler', 'bundle-cache.cjs'));
const { createCh1Compiler } = require(path.join(ROOT_DIR, 'src', 'compiler', 'ch1-bundle.cjs'));
const { createCh1Templates } = require(path.join(ROOT_DIR, 'src', 'compiler', 'ch1-templates.cjs'));
const { buildSyncRootFiles } = require(path.join(ROOT_DIR, 'src', 'compiler', 'part-preprocess.cjs'));
const { sha256Text } = require(path.join(ROOT_DIR, 'src', 'utils', 'fs-safe.cjs'));

import { ChannelOrchestrator } from '../src/daemon/channel-orchestrator.mjs';
import { SessionRegistry } from '../src/daemon/session-registry.mjs';
import {
  buildCh1NewDocPlan,
  syncCh1NewDocScripts,
  replaceEntryNewDocScript,
} from '../src/daemon/channel-sync-primitives.mjs';
import { syncBundleForConfigRefresh } from '../src/daemon/channel-refresh-fastpath.mjs';
import { applyAllChannelsToEntry } from '../src/daemon/channel-sync-engine.mjs';

function freshRequireCdp() {
  const cdpPath = path.join(ROOT_DIR, 'cdp.js');
  for (const k of Object.keys(require.cache)) {
    if (k.startsWith(ROOT_DIR)) delete require.cache[k];
  }
  return require(cdpPath);
}

test('SYNC_ROOT_FILES is lazy on cold require(cdp.js) (0 lstatSync) and deepStrictEquals eager buildSyncRootFiles', () => {
  const origLstat = fs.lstatSync;
  let lstatCalls = 0;
  fs.lstatSync = function (...args) {
    lstatCalls += 1;
    return origLstat.apply(this, args);
  };
  let cdp;
  try {
    cdp = freshRequireCdp();
  } finally {
    fs.lstatSync = origLstat;
  }

  assert.equal(lstatCalls, 0, `cold require('./cdp.js') must perform 0 lstatSync, got ${lstatCalls}`);
  assert.ok(Object.keys(cdp).includes('SYNC_ROOT_FILES'), 'SYNC_ROOT_FILES must remain enumerable');

  const lazyList = cdp.SYNC_ROOT_FILES;
  assert.ok(Array.isArray(lazyList), 'SYNC_ROOT_FILES must evaluate to an Array');
  const eagerList = buildSyncRootFiles(ROOT_DIR);
  assert.deepStrictEqual(lazyList, eagerList);
});

test('wallpaper L0 warm disk hit performs 0 readFileSync on 24 L1 files and invalidates immediately on any L1 edit or cache tamper', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-10wh-wp-'));
  const shardDir = path.join(tmpRoot, '.bundle-cache');
  const wpDir = path.join(tmpRoot, 'vendor', 'wallpaper');
  fs.mkdirSync(wpDir, { recursive: true });

  // Copy real wallpaper files into isolated temp root so we can safely mutate L1 source files
  const filesToCopy = ['vendor/wallpaper/wallpaper-client.js', ...WALLPAPER_L1_RUNTIME_FILES];
  for (const rel of filesToCopy) {
    const src = path.join(ROOT_DIR, ...rel.split('/'));
    const dst = path.join(tmpRoot, ...rel.split('/'));
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    if (fs.existsSync(src)) fs.copyFileSync(src, dst);
  }

  const makeWpEnv = () => {
    const tpl = createCh1Templates({
      rootDir: ROOT_DIR,
      pluginVersion: '1.1.3',
      readConfig: () => ({ features: { wallpaper: true } }),
      resolveCurrentBundleCodeHash: () => 'abc123',
      detectSystemUiLocale: () => 'en',
    });
    const comp = createCh1Compiler({ rootDir: ROOT_DIR, stats: {}, getInjectWrapperTemplate: () => tpl.getInjectWrapperTemplate() });
    const cache = createBundleCache({
      rootDir: ROOT_DIR,
      pluginVersion: '1.1.3',
      readConfig: () => ({ features: { wallpaper: true } }),
      compiler: comp,
      templates: tpl,
    });
    const wp = createWallpaperChannelBuilders({
      rootDir: tmpRoot,
      readConfig: () => ({ features: { wallpaper: true } }),
      bundleCache: cache,
    });
    return { cache, wp };
  };

  try {
    // 1) Cold build -> persist L0 + L1 stat/hash metadata to shard cache
    const env1 = makeWpEnv();
    const opts = { cachePath: shardDir, sharded: true, deferCacheWrite: false };
    const expr1 = env1.wp.buildWallpaperExpression({ features: { wallpaper: true } }, opts);
    assert.ok(expr1.length > 0);
    const hash1 = env1.wp.getWallpaperRuntimeHash(opts);
    assert.ok(hash1);

    const shardFile = path.join(shardDir, 'ch-wallpaper.json');
    const shardJson = JSON.parse(fs.readFileSync(shardFile, 'utf8'));
    assert.equal(isValidChannelCacheEntry('wallpaper', shardJson.entry), true);
    assert.equal(shardJson.entry.l1RuntimeHash.length > 0, true);
    assert.equal(typeof shardJson.entry.l1RuntimeSig, 'string');
    assert.equal(typeof shardJson.entry.l1RuntimeBindingSha256, 'string');

    // 2) Warm restart -> 0 readFileSync calls touching any L1 file
    const env2 = makeWpEnv();
    const origRead = fs.readFileSync;
    const l1Reads = [];
    fs.readFileSync = function (p, ...rest) {
      const s = String(p || '');
      if (s.startsWith(wpDir) && !s.endsWith('wallpaper-client.js')) l1Reads.push(path.basename(s));
      return origRead.call(this, p, ...rest);
    };
    let hash2 = '';
    try {
      const expr2 = env2.wp.buildWallpaperExpression({ features: { wallpaper: true } }, opts);
      assert.equal(expr2, expr1);
      hash2 = env2.wp.getWallpaperRuntimeHash(opts);
    } finally {
      fs.readFileSync = origRead;
    }
    assert.equal(l1Reads.length, 0, `warm L0 hit must read 0 L1 files, got: ${l1Reads.join(', ')}`);
    assert.equal(hash2, hash1);

    // 3) Mutate 1 L1 file -> must immediately detect change, re-read, and produce new runtime hash
    const targetL1 = path.join(tmpRoot, 'vendor', 'wallpaper', 'optics-color.js');
    fs.appendFileSync(targetL1, '\n/* 10wh-cache-invalidation-probe */\n', 'utf8');
    const env3 = makeWpEnv();
    const hash3 = env3.wp.getWallpaperRuntimeHash(opts);
    assert.notEqual(hash3, hash1, 'mutating any L1 file must invalidate L1 runtime hash immediately');

    // 4) Tampered l1RuntimeHash/binding in cache JSON must be rejected by cache-validate and safely recomputed
    const tampered = JSON.parse(fs.readFileSync(shardFile, 'utf8'));
    tampered.entry.l1RuntimeHash = 'deadbeef';
    assert.equal(isValidChannelCacheEntry('wallpaper', tampered.entry), false, 'tampered l1RuntimeHash must fail validation');
    tampered.entry.l1RuntimeBindingSha256 = sha256Text(`wp-l1\0${tampered.entry.l1RuntimeSig}\0deadbeef`);
    assert.equal(isValidChannelCacheEntry('wallpaper', tampered.entry), true, 'validly bound structure passes schema');
    // Reset tampered file with bogus binding -> builder must reject cache & recompute authentic hash
    tampered.entry.l1RuntimeBindingSha256 = '0'.repeat(64);
    fs.writeFileSync(shardFile, JSON.stringify(tampered), 'utf8');
    const env4 = makeWpEnv();
    const expr4 = env4.wp.buildWallpaperExpression({ features: { wallpaper: true } }, opts);
    assert.ok(expr4.length > 0);
    assert.equal(env4.wp.getWallpaperRuntimeHash(opts), hash3);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Ch1 dual-script newDoc skips 436KB Core resend on config changes while delivering latest bootCfg on reload, and resends Core on code change/new entry/reconnect', async () => {
  const cdp = freshRequireCdp();
  const baseCfg = { ...cdp.readConfig(), compactThreshold: '80', motionLevel: 'ultra', language: 'zh-CN' };
  const e1 = cdp.buildInjectExpression(baseCfg, { noDiskCache: true });
  const plan1 = buildCh1NewDocPlan(cdp, e1);
  assert.equal(plan1.split, true, 'real Ch1 expression must split cleanly');
  assert.ok(Buffer.byteLength(plan1.coreSource, 'utf8') > 350000);
  assert.ok(Buffer.byteLength(plan1.bootSource, 'utf8') < 8192);

  // Verify split Core+Boot executes cleanly in fresh VM (simulating F5 reload) with latest bootCfg
  const runReloadInVm = (coreSrc, bootSrc) => {
    const noop = () => {};
    const makeEl = () => ({
      id: '',
      textContent: '',
      className: '',
      style: { setProperty: noop, removeProperty: noop },
      classList: { contains: () => false, add: noop, remove: noop, toggle: noop },
      setAttribute: noop,
      getAttribute: () => null,
      hasAttribute: () => false,
      removeAttribute: noop,
      appendChild: noop,
      insertBefore: noop,
      remove: noop,
      children: [],
      childNodes: [],
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: noop,
      removeEventListener: noop,
    });
    const doc = {
      readyState: 'complete',
      title: 'Antigravity',
      documentElement: makeEl(),
      head: makeEl(),
      body: makeEl(),
      adoptedStyleSheets: [],
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => makeEl(),
      addEventListener: noop,
      removeEventListener: noop,
    };
    const sandbox = {
      console: { log: noop, warn: noop, error: noop },
      setTimeout,
      clearTimeout,
      setInterval: () => 0,
      clearInterval: noop,
      navigator: { userAgent: 'Antigravity/2.43.0', language: 'en-US', languages: ['en-US'] },
      location: { href: 'vscode-file://vscode-app/workbench.html' },
      document: doc,
      matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
      MutationObserver: class { observe() {} disconnect() {} },
      ResizeObserver: class { observe() {} disconnect() {} },
      requestAnimationFrame: () => 0,
      cancelAnimationFrame: noop,
      performance: { now: () => 0 },
      CSSStyleSheet: class { replaceSync() {} },
      Event: class {},
      CustomEvent: class {},
      URL,
      URLSearchParams,
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    sandbox.self = sandbox;
    sandbox.top = sandbox;
    sandbox.addEventListener = noop;
    sandbox.removeEventListener = noop;
    vm.createContext(sandbox);
    vm.runInContext(coreSrc, sandbox);
    vm.runInContext(bootSrc, sandbox);
    return sandbox;
  };

  const makeMockSession = (id) => {
    let seq = 0;
    const ops = [];
    const session = {
      closed: false,
      ops,
      async send(method, params = {}) {
        const src = params.source || '';
        ops.push({ method, identifier: params.identifier || '', bytes: Buffer.byteLength(src, 'utf8'), src });
        if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: `${id}-s-${++seq}` };
        return {};
      },
    };
    return session;
  };

  const entry = { session: makeMockSession('w1'), scriptId: null };
  await syncCh1NewDocScripts(entry, e1, plan1);
  assert.equal(entry.session.ops.filter((o) => o.method === 'Page.addScriptToEvaluateOnNewDocument').length, 2);
  assert.ok(entry.session.ops[0].bytes > 350000, 'Core must be registered first');
  assert.ok(entry.session.ops[1].bytes < 8192, 'BootCfg must be registered second');

  // Repeat identical broadcast -> 0 CDP calls
  entry.session.ops.length = 0;
  await syncCh1NewDocScripts(entry, e1, plan1);
  assert.equal(entry.session.ops.length, 0, 'identical config must trigger 0 newDoc RPCs');

  // Change compactThreshold, motionLevel, language -> 0 Core resends, only ~3KB BootCfg updated
  const cfg2 = { ...baseCfg, compactThreshold: '70', motionLevel: 'subtle', language: 'en' };
  const e2 = cdp.buildInjectExpression(cfg2, { noDiskCache: true });
  const plan2 = buildCh1NewDocPlan(cdp, e2);
  assert.equal(plan2.coreHash, plan1.coreHash, 'config change must keep Core hash identical');
  assert.notEqual(plan2.bootHash, plan1.bootHash, 'config change must change BootCfg hash');

  entry.session.ops.length = 0;
  await syncCh1NewDocScripts(entry, e2, plan2);
  const adds2 = entry.session.ops.filter((o) => o.method === 'Page.addScriptToEvaluateOnNewDocument');
  assert.equal(adds2.length, 1, 'config change must only resend BootCfg script');
  assert.ok(adds2[0].bytes < 8192, `BootCfg payload must be tiny, got ${adds2[0].bytes}`);

  // Simulate F5 reload using Core #1 + updated BootCfg #2 -> must boot with LATEST cfg2!
  const vmReload = runReloadInVm(plan1.coreSource, plan2.bootSource);
  assert.equal(vmReload.__agPrism?.getState?.()?.cfg?.compactThreshold, '70');
  assert.equal(vmReload.__agPrism?.getState?.()?.cfg?.motionLevel, 'subtle');
  assert.equal(vmReload.__agPrism?.getState?.()?.cfg?.language, 'en');

  // Mismatched Core/BootCfg __h guard must refuse to execute stale Core
  const badBoot = plan2.bootSource.replace(plan2.coreHash, '0'.repeat(64));
  const vmMismatch = runReloadInVm(plan1.coreSource, badBoot);
  assert.equal(vmMismatch.__agPrism, undefined, 'mismatched __h guard must refuse stale Core');

  // Core hash change must re-register Core FIRST, then BootCfg
  const planCoreChanged = { ...plan2, coreHash: 'f'.repeat(64), fullHash: `${'f'.repeat(64)}:${plan2.bootHash}` };
  entry.session.ops.length = 0;
  await syncCh1NewDocScripts(entry, e2, planCoreChanged);
  const addsCore = entry.session.ops.filter((o) => o.method === 'Page.addScriptToEvaluateOnNewDocument');
  assert.equal(addsCore.length, 2, 'Core change must resend Core + BootCfg');
  assert.ok(addsCore[0].bytes > 350000 && addsCore[1].bytes < 8192);

  // Reconnect with new session object on reused entry -> must resend Core + BootCfg
  entry.session = makeMockSession('w1-reconn');
  await syncCh1NewDocScripts(entry, e2, planCoreChanged);
  assert.equal(entry.session.ops.filter((o) => o.method === 'Page.addScriptToEvaluateOnNewDocument').length, 2);

  // replaceEntryNewDocScript('scriptId', '') must cascade-remove bootCfgScriptId and reset hashes
  entry.session.ops.length = 0;
  const oldBootId = entry.bootCfgScriptId;
  await replaceEntryNewDocScript(entry, 'scriptId', '');
  assert.equal(entry.scriptId, null);
  assert.equal(entry.bootCfgScriptId, null);
  assert.equal(entry.lastCh1NewDocCoreHash, '');
  assert.equal(entry.lastCh1NewDocBootHash, '');
  assert.ok(entry.session.ops.some((o) => o.method === 'Page.removeScriptToEvaluateOnNewDocument' && o.identifier === oldBootId));

  // Non-standard mock expression falls back cleanly to full SHA-256 dedupe
  const mockPlan = buildCh1NewDocPlan(cdp, 'window.__mockCh1 = 1;');
  assert.equal(mockPlan.split, false);
  await syncCh1NewDocScripts(entry, mockPlan.source, mockPlan);
  assert.equal(entry.bootCfgScriptId, null);
  entry.session.ops.length = 0;
  await syncCh1NewDocScripts(entry, mockPlan.source, mockPlan);
  assert.equal(entry.session.ops.length, 0);
});

test('beginStatEpoch/endStatEpoch always unwinds via try/finally on exceptions in syncBundleForConfigRefresh and applyAllChannelsToEntry', async () => {
  let depth = 0;
  let maxDepth = 0;
  const events = [];
  const fakeCdp = {
    readConfig: () => ({ cornerStyle: 'sharp' }),
    beginStatEpoch: () => { depth += 1; maxDepth = Math.max(maxDepth, depth); events.push('begin'); },
    endStatEpoch: () => { depth -= 1; events.push('end'); },
    buildInjectExpression: () => { throw new Error('boom-compile'); },
  };
  const fakeOrch = {
    injectExpr: 'OLD_EXPR',
    _cdpFileSig: 'sig-1',
    _lastBroadcastCfg: { cornerStyle: 'balanced' },
    readCdpFileSig: () => 'sig-1',
    getChannelCacheOpts: () => ({ cachePath: 'x', deferCacheWrite: true }),
    getCdp: () => fakeCdp,
    buildChannelExpr: () => '',
    isChannelEnabled: () => true,
    getChannelExpr: () => '',
  };

  assert.throws(() => syncBundleForConfigRefresh(fakeOrch, {}, [], () => true), /boom-compile/);
  assert.equal(depth, 0, 'epoch depth must return to 0 after syncBundleForConfigRefresh throws');
  assert.equal(maxDepth, 1);

  // applyAllChannelsToEntry throwing during ensureChannelExpr must also unwind epoch depth to 0
  let applyDepth = 0;
  const reg = new SessionRegistry({
    getCdp: () => ({ readConfig: () => ({}), beginStatEpoch: () => { applyDepth += 1; }, endStatEpoch: () => { applyDepth -= 1; } }),
    isRunning: () => true,
    log: () => {},
    redact: (s) => String(s || ''),
    onDisposeEntryMetrics: () => {},
  });
  const orch2 = new ChannelOrchestrator({
    rootDir: ROOT_DIR,
    bundleCachePath: null,
    sessionRegistry: reg,
    getCdp: () => ({
      readConfig: () => ({}),
      PLUGIN_VERSION: '1.1.3',
      CHANNEL_REGISTRY: [],
      beginStatEpoch: () => { applyDepth += 1; },
      endStatEpoch: () => { applyDepth -= 1; },
    }),
    isRunning: () => true,
    log: () => {},
    redact: (s) => String(s || ''),
    ensureOmniServer: async () => null,
    ensureSidebarService: async () => null,
  });
  orch2.injectExpr = 'MOCK_CH1';
  orch2.ensureChannelExpr = () => { throw new Error('boom-channel'); };
  const e = {
    wsUrl: 'ws://127.0.0.1/x',
    pageId: 'p1',
    sidebarDocument: 0,
    channelStates: Object.create(null),
    _opChain: Promise.resolve(),
    session: {
      closed: false,
      async send() { return { identifier: 'id-1' }; },
      async evaluate() { return { ok: true, status: 'ok' }; },
    },
  };
  await applyAllChannelsToEntry(orch2, e);
  assert.equal(applyDepth, 0, 'applyAllChannelsToEntry must unwind statEpoch even when ensureChannelExpr throws');
});

test('8-window broadcast with 2 failing/half-open windows isolates faults via Promise.allSettled, skips 436KB Core resend, and reconnects cleanly', async () => {
  const cdp = freshRequireCdp();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-10wh-bcast-'));
  const shardDir = path.join(tmpDir, '.bundle-cache');
  const cfgRef = { current: { ...cdp.readConfig(), compactThreshold: '80', periodicModelPicker: 'standard' } };

  try {
    cdp.buildInjectExpression(cfgRef.current, { cachePath: shardDir, sharded: true, deferCacheWrite: true });
    for (const ch of cdp.CHANNEL_REGISTRY) {
      if (ch.shouldEnable(cfgRef.current)) ch._buildForReport(cfgRef.current, { cachePath: shardDir, sharded: true, deferCacheWrite: true });
    }
    cdp.flushPendingBundleCache();

    const cdpMock = {
      ...cdp,
      readConfig: () => ({ ...cfgRef.current }),
      invalidateConfigCache: () => {},
    };
    const reg = new SessionRegistry({
      getCdp: () => cdpMock,
      isRunning: () => true,
      log: () => {},
      redact: (t) => String(t || ''),
      onDisposeEntryMetrics: () => {},
    });
    const orch = new ChannelOrchestrator({
      rootDir: ROOT_DIR,
      bundleCachePath: shardDir,
      sessionRegistry: reg,
      getCdp: () => cdpMock,
      isRunning: () => true,
      log: () => {},
      redact: (t) => String(t || ''),
      ensureOmniServer: async () => null,
      ensureSidebarService: async () => null,
    });

    const mkSess = (id, { failBroadcast = false } = {}) => {
      let seq = 0;
      const stats = { addCore: 0, addBoot: 0, bytes: 0, refreshed: 0, addCalls: 0 };
      const sess = {
        closed: false,
        failBroadcast,
        stats,
        on() {},
        close() { sess.closed = true; },
        async send(m, p = {}) {
          if (sess.failBroadcast && m === 'Page.addScriptToEvaluateOnNewDocument') {
            throw new Error('ECONNRESET half-open socket');
          }
          const src = p.source || p.expression || '';
          stats.bytes += Buffer.byteLength(src, 'utf8');
          if (m === 'Page.addScriptToEvaluateOnNewDocument') {
            stats.addCalls += 1;
            if (Buffer.byteLength(src, 'utf8') > 350000) stats.addCore += 1;
            else if (src.includes('__agPrismBootCore')) stats.addBoot += 1;
            return { identifier: `${id}-${++seq}` };
          }
          return {};
        },
        async evaluate(expr) {
          if (sess.failBroadcast) throw new Error('ECONNRESET evaluate');
          stats.bytes += Buffer.byteLength(String(expr || ''), 'utf8');
          if (String(expr || '').includes('refreshConfig')) {
            stats.refreshed += 1;
            return { refreshed: true, skippedStale: false, version: cdp.PLUGIN_VERSION };
          }
          return { ok: true, status: 'ok', version: cdp.PLUGIN_VERSION, codeHash: orch.codeHash };
        },
      };
      return sess;
    };

    const entries = [];
    for (let i = 0; i < 8; i++) {
      const wsUrl = `ws://127.0.0.1:9222/p/${i}`;
      const e = {
        wsUrl,
        pageId: `p${i}`,
        url: 'vscode-file://vscode-app/workbench.html',
        title: `W${i}`,
        session: mkSess(`w${i}`),
        scriptId: null,
        sidebarDocument: 0,
        sidebarHostVerified: false,
        contextFrames: new Map([[1, { frameId: `f${i}`, isDefault: true, type: 'default', docGen: 0 }]]),
        mainFrameId: `f${i}`,
        hasFrameTree: true,
        swarmSubFrames: new Map(),
        isolatedHostI18nNoExtCtxs: new Set(),
        _isoPauseTimers: new Set(),
        _opChain: Promise.resolve(),
        channelStates: Object.create(null),
        healthyStreak: 0,
        lastVerifyAt: 0,
        verifyDirty: true,
      };
      reg.sessions.set(wsUrl, e);
      entries.push(e);
    }

    orch.rebuildBundle({ ch1Only: false });
    await Promise.all(entries.map((e) => orch.applyToEntry(e)));

    // Simulate 2 windows dropping / throwing half-open errors during broadcast
    entries[2].session.failBroadcast = true;
    entries[6].session.failBroadcast = true;
    for (const e of entries) Object.assign(e.session.stats, { addCore: 0, addBoot: 0, bytes: 0, refreshed: 0, addCalls: 0 });

    cfgRef.current = { ...cfgRef.current, compactThreshold: '70', periodicModelPicker: 'off' };
    await orch.broadcastConfigRefresh();

    for (let i = 0; i < 8; i++) {
      if (i === 2 || i === 6) continue;
      const st = entries[i].session.stats;
      assert.equal(st.addCore, 0, `healthy window ${i} must NOT resend 436KB Ch1 Core`);
      assert.equal(st.addBoot, 1, `healthy window ${i} must update tiny BootCfg newDoc`);
      assert.equal(st.refreshed, 1, `healthy window ${i} must receive fast refresh`);
      assert.ok(st.bytes < 20 * 1024, `healthy window ${i} bytes must stay < 20KB, got ${st.bytes}`);
    }

    // Reconnect window 2 with a brand-new session -> must re-register full Ch1 Core + BootCfg
    const reconnEntry = {
      ...entries[2],
      session: mkSess('w2-reconn'),
      scriptId: null,
      bootCfgScriptId: null,
      lastCh1NewDocCoreHash: '',
      lastCh1NewDocBootHash: '',
      lastCh1NewDocHash: '',
      _ch1NewDocSession: null,
      channelStates: Object.create(null),
      _opChain: Promise.resolve(),
    };
    await orch.applyToEntry(reconnEntry);
    assert.equal(reconnEntry.session.stats.addCore, 1, 'reconnected entry must resend Ch1 Core');
    assert.equal(reconnEntry.session.stats.addBoot, 1, 'reconnected entry must resend Ch1 BootCfg');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('REMOVE_EXPRESSION deletes __agPrismBootCore from both window and globalThis', () => {
  const cdp = freshRequireCdp();
  const noopEl = {
    style: { removeProperty() {} },
    attributes: [],
    classList: { remove() {}, length: 0 },
    removeAttribute() {},
    remove() {},
    getAttribute: () => null,
    hasAttribute: () => false,
    querySelectorAll: () => [],
  };
  const ctx = {
    document: {
      documentElement: noopEl,
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    __agPrismBootCore: () => {},
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.runInNewContext(cdp.REMOVE_EXPRESSION, ctx);
  assert.equal('__agPrismBootCore' in ctx, false, 'REMOVE_EXPRESSION must delete globalThis/window.__agPrismBootCore');
});
