// 10WH Wave 2 — 斩断 constants.mjs -> cdp.js 反向耦合、守护进程懒加载与共享薄运行器专项回归单测
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const runner = require(path.join(ROOT, 'src', 'channels', 'channel-runtime-runner.cjs'));
const injectMod = require(path.join(ROOT, 'inject.js'));

function runFreshSubprocess(targetRel, extraCode = '') {
  const targetUrl = pathToFileURL(path.join(ROOT, targetRel)).href;
  const code = `
    import { performance } from 'node:perf_hooks';
    import { createRequire } from 'node:module';
    const req = createRequire(import.meta.url);
    const m0 = process.memoryUsage();
    const t0 = performance.now();
    const mod = await import(${JSON.stringify(targetUrl)});
    const t1 = performance.now();
    const m1 = process.memoryUsage();
    if (global.gc) global.gc();
    const m2 = process.memoryUsage();
    const cjsKeys = Object.keys(req.cache || {});
    const cdpLoaded = cjsKeys.some((k) => k.endsWith('cdp.js'));
    let extra = null;
    ${extraCode}
    console.log(JSON.stringify({
      rel: ${JSON.stringify(targetRel)},
      loadMs: +(t1 - t0).toFixed(2),
      rssDeltaMB: +((m1.rss - m0.rss) / 1048576).toFixed(2),
      heapDeltaMB: +((m1.heapUsed - m0.heapUsed) / 1048576).toFixed(2),
      heapPostGcMB: +(m2.heapUsed / 1048576).toFixed(2),
      cjsCount: cjsKeys.length,
      cdpLoaded,
      extra,
    }));
  `;
  const out = execFileSync(process.execPath, ['--expose-gc', '--input-type=module', '-e', code], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  return JSON.parse(out.trim().split('\n').pop());
}

test('W2-D1: constants.mjs / session-fsm.mjs / index.mjs cold import NEVER eagerly loads cdp.js', () => {
  const cRes = runFreshSubprocess('src/daemon/constants.mjs');
  const fRes = runFreshSubprocess('src/daemon/session-fsm.mjs');
  const iRes = runFreshSubprocess('src/daemon/index.mjs');

  assert.equal(cRes.cdpLoaded, false, 'Importing constants.mjs must NOT load cdp.js');
  assert.equal(fRes.cdpLoaded, false, 'Importing session-fsm.mjs must NOT load cdp.js');
  assert.equal(iRes.cdpLoaded, false, 'Importing src/daemon/index.mjs must NOT load cdp.js');
  assert.equal(cRes.cjsCount, 0, 'Importing constants.mjs must load 0 CJS modules');

  const maxConstMs = process.env.CI ? 150 : 60;
  const maxConstRssMB = process.env.CI ? 10 : 5;
  assert.ok(cRes.loadMs < maxConstMs, `constants.mjs loadMs too high: ${cRes.loadMs}ms`);
  assert.ok(cRes.rssDeltaMB < maxConstRssMB, `constants.mjs rssDeltaMB too high: ${cRes.rssDeltaMB}MB`);
});

test('W2-D2: defaultCdp lazy Proxy preserves 100% export parity, reference equality, and Proxy invariants', () => {
  const res = runFreshSubprocess(
    'src/daemon/constants.mjs',
    `
      const before = Object.keys(req.cache || {}).some((k) => k.endsWith('cdp.js'));
      const hasSetting = 'SETTING_BINDING' in mod.defaultCdp;
      const afterHas = Object.keys(req.cache || {}).some((k) => k.endsWith('cdp.js'));
      const realCdp = req(${JSON.stringify(path.join(ROOT, 'cdp.js'))});
      const proxyKeys = Object.keys(mod.defaultCdp).sort();
      const realKeys = Object.keys(realCdp).sort();
      const sameRef = mod.defaultCdp.isExpectedDaemonProcess === realCdp.isExpectedDaemonProcess;
      const sameGet = mod.getDefaultCdp() === realCdp;
      const descsOk = realKeys.every((k) => {
        const pd = Object.getOwnPropertyDescriptor(mod.defaultCdp, k);
        return Boolean(pd && pd.enumerable === Object.getOwnPropertyDescriptor(realCdp, k)?.enumerable);
      });
      const eligMatch =
        mod.isEligibleTarget({ type: 'page', url: 'vscode-file://vscode-app/index.html' }) ===
        realCdp.isEligibleTarget({ type: 'page', url: 'vscode-file://vscode-app/index.html' });
      extra = {
        before,
        hasSetting,
        afterHas,
        keysEqual: JSON.stringify(proxyKeys) === JSON.stringify(realKeys),
        sameRef,
        sameGet,
        descsOk,
        eligMatch,
        omniBinding: mod.OMNI_BINDING,
      };
    `
  );
  assert.equal(res.extra.before, false, 'defaultCdp must stay unloaded before first property access');
  assert.equal(res.extra.hasSetting, true);
  assert.equal(res.extra.afterHas, true, 'First Proxy trap must load cdp.js on demand');
  assert.equal(res.extra.keysEqual, true, 'Object.keys(defaultCdp) must match cdp.js 100%');
  assert.equal(res.extra.sameRef, true, 'Function references on defaultCdp must stay strictly identical (pid-lock check)');
  assert.equal(res.extra.sameGet, true, 'getDefaultCdp() must return the cached real cdp module');
  assert.equal(res.extra.descsOk, true, 'getOwnPropertyDescriptor must satisfy Proxy invariants for all cdp keys');
  assert.equal(res.extra.eligMatch, true, 'isEligibleTarget must delegate faithfully');

  // Verify OMNI_BINDING constant matches vendor/omni-viewer/omni-server.mjs SSOT
  assert.equal(res.extra.omniBinding, '__agPrismOmniCall');
});

test('W2-D3: lazy RPC bindings (all 8 + OMNI), concurrency idempotency (20 parallel), and closed-session recovery', async () => {
  const {
    OMNI_BINDING,
    INLINE_DIFF_BINDING,
    PROMPT_ENHANCER_BINDING,
    COMPOSER_DRAFTS_BINDING,
    CODEX_MEDIA_BINDING,
    PARTITIONS_BINDING,
    VISUAL_CAPTURE_BINDING,
    THEME_ASSET_BINDING,
    PRISM_DOCK_BINDING,
    defaultCdp,
  } = await import('../src/daemon/constants.mjs');
  const { OMNI_BINDING: VENDOR_OMNI_BINDING } = await import('../vendor/omni-viewer/omni-server.mjs');
  assert.equal(OMNI_BINDING, VENDOR_OMNI_BINDING);

  const { RpcDispatcher } = await import('../src/daemon/rpc-dispatcher.mjs');
  const { ChannelServiceManager } = await import('../src/daemon/channel-services.mjs');

  const evalLog = [];
  const makeEntry = (closed = false) => ({
    mainFrameId: 'MAIN',
    hasFrameTree: true,
    sidebarHostVerified: true,
    sidebarVerifiedDocument: 1,
    sidebarDocument: 1,
    sidebarHostContextId: 7,
    contextFrames: new Map([[7, { frameId: 'MAIN', isDefault: true, type: 'default', docGen: 1 }]]),
    session: {
      closed,
      async send(method, params) {
        if (method === 'Runtime.evaluate') evalLog.push(params.expression);
        return {};
      },
    },
  });

  const svcMgr = new ChannelServiceManager({ rootDir: ROOT, getCdp: () => defaultCdp });
  const rpc = new RpcDispatcher({
    getCdp: () => defaultCdp,
    sessionRegistry: { sessions: new Map() },
    channelOrchestrator: {
      _rootDir: ROOT,
      services: svcMgr,
      isChannelEnabled: (id) => id === 'omni',
      ensureOmniServer: () => svcMgr.ensureOmniServer(),
      ensurePromptEnhancerService: async () => null,
      ensureCodexMediaService: async () => null,
      log() {},
    },
  });

  const entry = makeEntry(false);

  // 20 concurrent calls across all 8 lazy bindings + OMNI (idempotent single load & no race errors)
  const bindings = [
    [INLINE_DIFF_BINDING, { id: 1, action: 'checkPath', path: path.join(ROOT, 'package.json') }],
    [PARTITIONS_BINDING, { id: 2, action: 'get-all' }],
    [PROMPT_ENHANCER_BINDING, { id: 3, action: 'get-config' }],
    [COMPOSER_DRAFTS_BINDING, { id: 4, action: 'drafts-load' }],
    [CODEX_MEDIA_BINDING, { id: 5, action: 'revoke', token: 'nonexistent' }],
    [VISUAL_CAPTURE_BINDING, { id: 6, action: 'status' }],
    [THEME_ASSET_BINDING, { id: 7, action: 'list' }],
    [PRISM_DOCK_BINDING, { id: 8, action: 'get-overview' }],
    [OMNI_BINDING, { id: 9, action: 'getServerInfo' }],
  ];
  const burst = Array.from({ length: 20 }, (_, i) => {
    const [name, payload] = bindings[i % bindings.length];
    return rpc.handleBindingCall(entry, {
      name,
      payload: JSON.stringify({ ...payload, id: 100 + i }),
      executionContextId: 7,
    });
  });
  await Promise.all(burst);
  assert.ok(evalLog.length >= 2, 'Lazy RPC handlers must resolve back into renderer');

  // Verify OmniServer started exactly ONCE under concurrent burst & stops cleanly
  const omniRuns = await Promise.all(Array.from({ length: 20 }, () => svcMgr.ensureOmniServer()));
  const firstSrv = omniRuns[0];
  assert.ok(firstSrv && firstSrv.running, 'ensureOmniServer must lazily load and start OmniServer');
  assert.ok(omniRuns.every((s) => s === firstSrv), '20 concurrent ensureOmniServer() calls must return the same singleton');
  await svcMgr.stopOmniServer();
  assert.equal(svcMgr.omniServer, null);

  // Stop-race resilience: concurrent stopOmniServer() during ensureOmniServer() must cancel & leave no leaked server
  const racingStart = svcMgr.ensureOmniServer();
  await svcMgr.stopOmniServer();
  const racedRes = await racingStart;
  assert.equal(racedRes, null, 'Concurrent stopOmniServer() must abort in-flight ensureOmniServer()');
  assert.equal(svcMgr.omniServer, null, 'No OmniServer may remain attached after stop-race');

  // Closed-session / untrusted context resilience
  const closedEntry = makeEntry(true);
  await assert.doesNotReject(() =>
    rpc.handleBindingCall(closedEntry, {
      name: INLINE_DIFF_BINDING,
      payload: JSON.stringify({ id: 999, action: 'checkPath', path: 'package.json' }),
      executionContextId: 7,
    })
  );
  const untrustedRes = await rpc.handleBindingCall(entry, {
    name: OMNI_BINDING,
    payload: JSON.stringify({ id: 998, action: 'getServerInfo' }),
    executionContextId: 9999,
  });
  assert.equal(untrustedRes, undefined, 'Untrusted executionContextId must be dropped');
});

test('W2-D4: lazy storage-guard actions/coordinator & UpdateStorageSubsystem.addonRegistry lazy getter', async () => {
  const { handleStorageAction } = await import('../src/daemon/storage-guard-actions.mjs');
  const {
    handleGoMemLimitAction,
    handleAddonsAction,
    dismissStorageGuardBanners,
  } = await import('../src/daemon/storage-guard-coordinator.mjs');
  const { UpdateStorageSubsystem } = await import('../src/daemon/update-storage-subsystem.mjs');
  const { defaultCdp } = await import('../src/daemon/constants.mjs');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-w2-lazy-storage-'));
  try {
    const convDir = path.join(tmp, 'conversations');
    const archiveDir = path.join(tmp, 'archive');
    fs.mkdirSync(convDir, { recursive: true });
    fs.mkdirSync(archiveDir, { recursive: true });

    const updMock = {
      rootDir: ROOT,
      _storageGuardStateFile: path.join(tmp, 'guard.json'),
      getCdp: () => defaultCdp,
      getSessions: () => new Map(),
      telemetry: {
        getWarmReaderSummaries: () => ({}),
        ensureLsClient: async () => ({ call: async () => ({}) }),
        beginActivity() {},
        endActivity() {},
        getDiscoveredSubagents: () => new Map(),
        getStoreSessions: () => new Map(),
      },
      invalidateStorageHealthCache() { this._storageHealthCache = null; this._storageHealthAt = 0; },
    };

    const health = await handleStorageAction(updMock, 'storage-health', { convDir, archiveDir, lsMemoryMb: 100 });
    assert.equal(health.ok, true);
    assert.equal(health.warn, false);

    const gml = await handleGoMemLimitAction('gomemlimit-status', { _testOverrides: { platform: 'linux', env: {} } });
    assert.equal(gml.action, 'gomemlimit-status');

    const addonsOff = await handleAddonsAction(updMock, 'addons-list', { _testOverrides: { env: {} } });
    assert.equal(addonsOff.ok, false);
    assert.equal(addonsOff.error, 'addons_lab_disabled');

    const dismissed = await dismissStorageGuardBanners(new Map());
    assert.equal(dismissed, 0);

    // Lazy addonRegistry getter on UpdateStorageSubsystem
    const uss = new UpdateStorageSubsystem({
      rootDir: ROOT,
      getCdp: () => defaultCdp,
      enableAutoUpdateTimer: false,
      enableStorageGuardTimer: false,
    });
    assert.equal(uss._addonRegistryInstance, null, 'addonRegistry must NOT be instantiated eagerly in constructor');
    const reg = uss.addonRegistry;
    assert.ok(reg && typeof reg.listAddons === 'function', 'First access to addonRegistry must instantiate AddonRegistry');
    assert.equal(uss.addonRegistry, reg, 'Subsequent accesses must reuse cached instance');
    uss.stopTimers();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('W2-D5: shared channel-runtime-runner.cjs single-track convergence & inject.js headroom/parity', async () => {
  // 1) inject.js size headroom (> 5 KB below 63,566 B legacy ratchet)
  const injectBytes = fs.statSync(path.join(ROOT, 'inject.js')).size;
  assert.ok(injectBytes < 58566, `inject.js should stay < 58,566 B (>5 KB headroom), got ${injectBytes} B`);

  // 2) buildCh1NewDocPlan + evaluateCh1NewDocSyncStep branches
  assert.equal(runner.buildCh1NewDocPlan(null, '').empty, true);
  assert.equal(runner.evaluateCh1NewDocSyncStep({}, { empty: true }, {}).action, 'empty');

  const splitMod = {
    splitCh1InjectExpression: () => ({
      coreSource: '/*CORE*/',
      bootSource: '/*BOOT*/',
      coreHash: 'ch1',
      bootHash: 'bh1',
    }),
  };
  const splitPlan = runner.buildCh1NewDocPlan(splitMod, '/*FULL*/');
  assert.equal(splitPlan.split, true);
  assert.equal(splitPlan.fullHash, 'ch1:bh1');

  const sessA = { closed: false };
  const entry = { scriptId: null, bootCfgScriptId: null, lastCh1NewDocCoreHash: '', lastCh1NewDocBootHash: '', lastCh1NewDocHash: '', _ch1NewDocSession: null };
  assert.equal(runner.evaluateCh1NewDocSyncStep(entry, splitPlan, sessA).action, 'split-core-and-boot');

  entry.scriptId = 'c1';
  entry.bootCfgScriptId = 'b1';
  entry.lastCh1NewDocCoreHash = 'ch1';
  entry.lastCh1NewDocBootHash = 'bh1';
  entry._ch1NewDocSession = sessA;
  assert.equal(runner.evaluateCh1NewDocSyncStep(entry, splitPlan, sessA).action, 'skip');

  entry.lastCh1NewDocBootHash = 'old-boot';
  assert.equal(runner.evaluateCh1NewDocSyncStep(entry, splitPlan, sessA).action, 'split-boot-only');

  const fullPlan = runner.buildCh1NewDocPlan(null, '/*FULL_ONLY*/');
  assert.equal(fullPlan.split, false);
  const fullStep = runner.evaluateCh1NewDocSyncStep(entry, fullPlan, sessA);
  assert.equal(fullStep.action, 'full');
  assert.equal(fullStep.clearBoot, true);

  // 3) Helper parity
  assert.equal(runner.isReverseHostI18nOff({ hostLocalization: 'off', compatSeeded: false }), true);
  assert.equal(runner.isReverseHostI18nOff({ hostLocalization: 'off', compatSeeded: true }), false);
  assert.equal(runner.resolveInlineDiffHash('const targetHash = "abc123";'), 'abc123');
  assert.equal(runner.hashScriptSource('hello', 24).length, 24);

  // 4) inject.js runtime runner parity: mount -> fast refresh -> teardown via shared helpers
  const cdp = require(path.join(ROOT, 'cdp.js'));
  const win = { document: { documentElement: { removeAttribute() {} }, getElementById: () => null, querySelectorAll: () => [] } };
  win.window = win;
  win.globalThis = win;
  const evals = [];
  const sess = {
    closed: false,
    async evaluate(expr) {
      evals.push(expr);
      if (expr === '__REF__') return { refreshed: true, skippedStale: false };
      return vm.runInNewContext(expr, win);
    },
    async send() { return { identifier: 'id-1' }; },
  };
  const defaultOffCfg = { ...cdp.DEFAULT_CONFIG, userBubbleStyle: 'classic', permissionIconTone: 'off', projectPartitions: 'off' };
  await injectMod._applyRuntimeChannelsOnce(sess, cdp, defaultOffCfg, { noDiskCache: true });
  assert.ok(evals.some((e) => e.includes('__probe:true')), 'applyRuntimeChannelsOnce must probe via shared runner');

  const broadcast = injectMod._createFastConfigRefreshBroadcaster({
    attached: new Map([['w1', { session: sess, pendingAckEpoch: 0, docGen: 0, probedDocGen: -1 }]]),
    readConfig: () => defaultOffCfg,
    buildInjectExpression: () => '__MAIN__',
    buildConfigRefreshExpression: () => '__REF__',
    shouldEnableHostI18n: () => false,
    getThoughtHooks: () => ({ shouldEnable: () => false, buildExpression: () => '', removeExpression: '' }),
    getInlineDiffHooks: () => ({ buildExpression: () => '', removeExpression: '' }),
    shouldEnablePeriodicPicker: () => false,
    shouldEnableMascot: () => false,
    getRuntimeChannelCdp: () => cdp,
  });
  await broadcast();
  assert.ok(evals.includes('__REF__'), 'broadcastFastConfigRefresh must execute fast refresh');
});
