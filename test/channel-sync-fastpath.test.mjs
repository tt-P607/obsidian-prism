import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import {
  runBroadcastConfigRefresh,
  healSingleChannelOnEntry,
  applyAllChannelsToEntry,
  cleanupChannelOnEntry,
} from '../src/daemon/channel-sync-engine.mjs';
import { syncBundleForConfigRefresh } from '../src/daemon/channel-refresh-fastpath.mjs';
import { PERSISTENT_SPECS } from '../src/daemon/channel-sync-primitives.mjs';
import { verifyAndHealEntryUnlocked } from '../src/daemon/session-heal.mjs';
import { healSecondaryChannels } from '../src/daemon/session-heal-channels.mjs';

const require = createRequire(import.meta.url);
const cdp = require('../cdp.js');

test('OPT-06: pure config toggle skips rebuilding unrelated channels and skips unchanged 145KB sidebar re-eval', async () => {
  let cfg = { ...cdp.DEFAULT_CONFIG, sidebarStudio: 'on', compactThreshold: '80', language: 'en' };
  const builtIds = [];
  let rebuildBundleCalls = 0;
  const evals = [];
  const newDocScripts = [];

  const entry = {
    sidebarScriptId: 'sb-1',
    sidebarMounted: true,
    sidebarBindingAdded: true,
    lastSidebarSig: 'on:en',
    lastSidebarScriptSig: 'on:en',
    contextGuardScriptId: 'cg-1',
    contextGuardMounted: true,
    lastContextGuardSig: 'on:80:en',
    lastContextGuardScriptSig: 'on:80:en',
    channelStates: {},
    session: {
      closed: false,
      async evaluate(expr) {
        evals.push(String(expr));
        if (String(expr) === 'FAST_REFRESH') return { ok: true, refreshed: true };
        return { ok: true, status: 'mounted' };
      },
      async send(method, params) {
        if (method === 'Page.addScriptToEvaluateOnNewDocument') {
          newDocScripts.push(params.source);
          return { identifier: `doc-${newDocScripts.length}` };
        }
        return {};
      },
    },
  };

  const exprs = new Map([
    ['sidebar', 'SIDEBAR_145KB_EXPR'],
    ['contextGuard', 'CG_EXPR_80'],
    ['telemetry', 'TEL_EXPR'],
    ['inlineDiff', 'INLINE_DIFF_EXPR'],
    ['prismDock', 'PRISM_DOCK_EXPR'],
  ]);

  const orch = {
    _broadcastPending: false,
    _broadcastRunning: false,
    _broadcastWaiters: [],
    _configSeq: 2,
    _cdpFileSig: 'sig-1',
    _lastBroadcastCfg: { ...cfg },
    injectExpr: 'CH1_EXPR',
    codeHash: 'ch1-hash',
    readCdpFileSig: () => 'sig-1',
    getChannelCacheOpts: () => ({ deferCacheWrite: true }),
    scheduleBundleCacheFlush: () => {},
    isRunning: () => true,
    ensureOmniServer: async () => null,
    ensureSidebarService: async () => null,
    invokeRebuildBundle: () => { rebuildBundleCalls += 1; },
    getCdp: () => ({
      readConfig: () => ({ ...cfg }),
      buildInjectExpression: () => 'CH1_EXPR_2',
      buildConfigRefreshExpression: () => 'FAST_REFRESH',
    }),
    services: { syncOptionalServices: async () => {}, stopOmniServer: async () => {} },
    swarmManager: { syncSwarmSessionsForConfig: async () => {}, syncIsolatedHostI18n: async () => null, resetCompiledCache: () => {} },
    sessionRegistry: { sessions: new Map([['w1', entry]]), runExclusive: async (_e, fn) => fn() },
    getRegisteredChannel: (id) => cdp.findChannel(id),
    isChannelEnabled: (spec, c) => spec.id === 'sidebar' || spec.id === 'contextGuard',
    hasChannelFile: () => true,
    getChannelExpr: (id) => exprs.get(id) || '',
    setChannelExpr: (id, v) => { exprs.set(id, v); },
    buildChannelExpr: (spec, c) => {
      builtIds.push(spec.id);
      const next = `${spec.id.toUpperCase()}_${c.compactThreshold}_${c.language}`;
      exprs.set(spec.id, next);
      return next;
    },
    getChannelExprHash: (spec, expr) => `${spec.id}-hash-${expr}`,
    getChannelCfgSig: (spec, c) => {
      if (spec.id === 'sidebar') return `on:${c.language}`;
      if (spec.id === 'contextGuard') return `on:${c.compactThreshold}:${c.language}`;
      return 'on';
    },
  };

  // Toggle compactThreshold only: must NOT call invokeRebuildBundle, must ONLY rebuild contextGuard, and must NOT re-eval sidebar!
  cfg = { ...cfg, compactThreshold: '90' };
  await runBroadcastConfigRefresh(orch);
  assert.equal(rebuildBundleCalls, 0, 'Pure config toggle must take fastpath without full invokeRebuildBundle');
  assert.deepEqual(builtIds, ['contextGuard'], 'Only contextGuard whose configKeys intersect compactThreshold should rebuild');
  assert.equal(evals.includes('SIDEBAR_145KB_EXPR'), false, 'Unchanged sidebar must skip 145KB Runtime.evaluate');
  assert.equal(evals.some((e) => e.includes('CONTEXTGUARD_90_en')), true, 'Changed contextGuard must re-evaluate');

  // Toggle language: must rebuild & re-evaluate sidebar!
  builtIds.length = 0;
  evals.length = 0;
  cfg = { ...cfg, language: 'zh-CN' };
  await runBroadcastConfigRefresh(orch);
  assert.equal(evals.some((e) => e.includes('SIDEBAR_90_zh-CN')), true, 'Language change must re-evaluate sidebar');

  // Toggle storageGuard='off': must dispatch dismiss banner script once
  evals.length = 0;
  cfg = { ...cfg, storageGuard: 'off' };
  await runBroadcastConfigRefresh(orch);
  assert.equal(evals.some((e) => e.includes('ag-prism-storage-guard')), true, 'storageGuard=off must dismiss active banner');
});

test('OPT-07: healSecondaryChannels runs concurrently and healSingleChannelOnEntry skips redundant force addBinding', async () => {
  const bindingCalls = [];
  let maxHealParallel = 0;
  let healInflight = 0;

  const entry = {
    omniBindingAdded: true,
    sidebarBindingAdded: true,
    thoughtBindingAdded: true,
    inlineDiffBindingAdded: true,
    channelStates: {},
    session: {
      closed: false,
      async evaluate() {
        healInflight += 1;
        maxHealParallel = Math.max(maxHealParallel, healInflight);
        await new Promise((r) => setTimeout(r, 15));
        healInflight -= 1;
        return { ok: true, status: 'mounted' };
      },
      async send(method, params) {
        if (method === 'Runtime.addBinding') bindingCalls.push(params.name);
        if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: 'id-1' };
        return {};
      },
    },
  };

  const orch = {
    ensureOmniServer: async () => ({}),
    ensureSidebarService: async () => ({}),
    ensureChannelExpr: (spec) => `${spec.id}_EXPR`,
    getChannelExprHash: (spec) => `${spec.id}_HASH`,
    getChannelCfgSig: () => 'on',
    getCdp: () => ({}),
    swarmManager: { syncIsolatedHostI18n: async () => null },
    cleanupChannelOnEntry: async () => {},
    deliverSettingsChannelToEntry: async () => true,
    healSingleChannelOnEntry: (e, spec, cfg, probe, opts) => healSingleChannelOnEntry(orch, e, spec, cfg, probe, opts),
  };

  const plan = {
    items: [
      { spec: cdp.findChannel('inlineDiff'), enabled: true, hasOnDisk: true, needsHeal: true, needsCleanup: false, hashMismatch: false },
      { spec: cdp.findChannel('telemetry'), enabled: true, hasOnDisk: true, needsHeal: true, needsCleanup: false, hashMismatch: false },
      { spec: cdp.findChannel('homeStudio'), enabled: true, hasOnDisk: true, needsHeal: true, needsCleanup: false, hashMismatch: false },
    ],
  };

  const healed = await healSecondaryChannels(orch, entry, cdp.DEFAULT_CONFIG, { ready: true }, plan, { afterCh1Heal: false, now: Date.now() });
  assert.equal(healed, true);
  assert.ok(maxHealParallel >= 2, `Expected concurrent healSecondaryChannels, got max concurrency=${maxHealParallel}`);
  assert.equal(bindingCalls.length, 0, 'Already-bound channels must skip redundant Runtime.addBinding');

  // Verify applyAllChannelsToEntry keeps Ch1 before Tier 2 while running NewDoc+eval concurrently
  let ch1Done = false;
  let sawCh1BeforeSecondary = true;
  const applyEntry = {
    channelStates: {},
    session: {
      closed: false,
      async evaluate(expr) {
        if (expr === 'CH1') { ch1Done = true; return { status: 'ok' }; }
        if (!ch1Done) sawCh1BeforeSecondary = false;
        return { ok: true, status: 'mounted' };
      },
      async send(method) {
        if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: 's1' };
        return {};
      },
    },
  };
  await applyAllChannelsToEntry({
    _configSeq: 1,
    injectExpr: 'CH1',
    codeHash: 'h1',
    getCdp: () => ({ readConfig: () => ({ ...cdp.DEFAULT_CONFIG, mascot: 'off', homeLayout: 'off' }) }),
    getRegisteredChannel: (id) => cdp.findChannel(id),
    isChannelEnabled: (spec) => spec.id === 'telemetry',
    hasChannelFile: () => true,
    getChannelExpr: (id) => (id === 'telemetry' ? 'TEL' : ''),
    setChannelExpr: () => {},
    buildChannelExpr: () => '',
    getChannelExprHash: () => 'th',
    getChannelCfgSig: () => 'on',
    getChannelCacheOpts: () => null,
    ensureOmniServer: async () => null,
    ensureSidebarService: async () => null,
    services: {},
    swarmManager: { syncIsolatedHostI18n: async () => null },
    sessionRegistry: {
      runExclusive: (_e, fn) => fn(),
      markSidebarHostVerified: () => {},
    },
  }, applyEntry);
  assert.equal(sawCh1BeforeSecondary, true, 'Ch1 must finish before Tier 2 channels execute');
});

test('Surgery 1 & 2: thought binding teardown, staggered Tier 2/3 batches, skippedStale dirty preservation, and probeCh1Intact zero-eval heal', async () => {
  // 1) thought tears down its CDP binding via cleanupChannelOnEntry (BINDING_MANAGED_SET includes 'thought')
  const removedBindings = [];
  const tdEntry = {
    thoughtBindingAdded: true,
    thoughtMounted: true,
    channelStates: { thought: { mounted: true } },
    session: {
      closed: false,
      async evaluate() { return { status: 'removed' }; },
      async send(method, params) {
        if (method === 'Runtime.removeBinding') removedBindings.push(params?.name);
        return {};
      },
    },
  };
  await cleanupChannelOnEntry({
    services: {},
    getCdp: () => cdp,
    getChannelCleanupExpression: () => '(() => {})()',
    getChannelExpr: () => '',
    setChannelExpr: () => {},
    getChannelCacheOpts: () => null,
  }, tdEntry, cdp.findChannel('thought'));
  assert.ok(removedBindings.includes('__agPrismThoughtCall'), 'cleanupChannelOnEntry(thought) must invoke Runtime.removeBinding');

  // 2) Staggered boot injection: Ch1 first, then enabled channels in batches of 2 with timer yields
  const evalLog = [];
  const enabledIds = new Set(['telemetry', 'inlineDiff', 'thought', 'homeStudio', 'projectPartitions']);
  const staggerEntry = {
    channelStates: {},
    session: {
      closed: false,
      async evaluate(expr) {
        evalLog.push(expr);
        if (expr === 'CH1') return { status: 'ok' };
        return { ok: true, status: 'mounted' };
      },
      async send(method) {
        if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: 's1' };
        return {};
      },
    },
  };
  await applyAllChannelsToEntry({
    _configSeq: 1,
    injectExpr: 'CH1',
    codeHash: 'h1',
    getCdp: () => ({ readConfig: () => ({ ...cdp.DEFAULT_CONFIG, mascot: 'off', homeLayout: 'off' }) }),
    getRegisteredChannel: (id) => cdp.findChannel(id),
    isChannelEnabled: (spec) => enabledIds.has(spec.id),
    hasChannelFile: () => true,
    getChannelExpr: (id) => `EXPR:${id}`,
    ensureChannelExpr: (spec) => `EXPR:${spec.id}`,
    setChannelExpr: () => {},
    buildChannelExpr: () => '',
    getChannelExprHash: (id) => `h:${id}`,
    getChannelCfgSig: () => 'on',
    getChannelCacheOpts: () => null,
    ensureOmniServer: async () => null,
    ensureSidebarService: async () => null,
    services: {},
    swarmManager: { syncIsolatedHostI18n: async () => null },
    sessionRegistry: {
      runExclusive: (_e, fn) => fn(),
      markSidebarHostVerified: () => {},
    },
  }, staggerEntry);
  assert.equal(evalLog[0], 'CH1');
  for (const id of enabledIds) {
    assert.ok(evalLog.includes(`EXPR:${id}`), `Expected enabled channel ${id} to be evaluated`);
  }

  // 3) skippedStale preserves _configConvergenceDirty = true instead of clearing it
  const staleEntry = {
    _configConvergenceDirty: false,
    telemetryScriptId: 'tel-s1',
    telemetryMounted: true,
    lastTelemetrySig: 'on',
    channelStates: { telemetry: { mounted: true } },
    session: {
      closed: false,
      async evaluate(expr) {
        if (expr === 'FAST_REFRESH') return { refreshed: true, skippedStale: true };
        return { status: 'ok' };
      },
      async send() { return {}; },
    },
  };
  const staleOrch = {
    _broadcastPending: false,
    _broadcastRunning: false,
    _broadcastWaiters: [],
    _configSeq: 1,
    _cdpFileSig: 'sig-1',
    _lastBroadcastCfg: { ...cdp.DEFAULT_CONFIG, language: 'zh-CN' },
    injectExpr: 'CH1',
    codeHash: 'h1',
    readCdpFileSig: () => 'sig-1',
    scheduleBundleCacheFlush: () => {},
    isRunning: () => true,
    invokeRebuildBundle: () => {},
    getCdp: () => ({
      readConfig: () => ({ ...cdp.DEFAULT_CONFIG }),
      buildInjectExpression: () => 'CH1',
      buildConfigRefreshExpression: () => 'FAST_REFRESH',
    }),
    getSessions: () => new Map([['ws://1', staleEntry]]),
    getRegisteredChannel: (id) => cdp.findChannel(id),
    isChannelEnabled: (spec) => spec.id === 'telemetry',
    hasChannelFile: () => true,
    getChannelExpr: () => 'TEL_EXPR',
    ensureChannelExpr: () => 'TEL_EXPR',
    setChannelExpr: () => {},
    buildChannelExpr: () => 'TEL_EXPR',
    getChannelExprHash: () => 'h',
    getChannelCfgSig: () => 'on',
    getChannelCacheOpts: () => ({ deferCacheWrite: true }),
    ensureOmniServer: async () => null,
    ensureSidebarService: async () => null,
    services: { syncOptionalServices: async () => {}, stopOmniServer: async () => {} },
    swarmManager: { syncSwarmSessionsForConfig: async () => {}, syncIsolatedHostI18n: async () => null, resetCompiledCache: () => {} },
    sessionRegistry: {
      sessions: new Map([['ws://1', staleEntry]]),
      runExclusive: (_e, fn) => fn(),
    },
  };
  await runBroadcastConfigRefresh(staleOrch);
  assert.equal(staleEntry._configConvergenceDirty, true, 'skippedStale broadcast must mark entry._configConvergenceDirty=true');

  // 4) verifyAndHealEntryUnlocked restores sidebarHostVerified=true via probeCh1Intact without re-evaluating Ch1
  const healEvals = [];
  let verifiedCount = 0;
  const healEntry = {
    wsUrl: 'ws://heal/1',
    mainFrameId: 'frame-1',
    sidebarHostVerified: false,
    sidebarHostContextId: 7,
    sidebarDocument: 1,
    sidebarVerifiedDocument: 1,
    verifyDirty: true,
    channelStates: {},
    session: {
      closed: false,
      close() { this.closed = true; },
      async evaluate(expr) {
        healEvals.push(expr);
        if (expr.includes('__agPrism') && expr.includes('hasPrism')) {
          return {
            ready: true,
            isHostDom: true,
            hasPrism: true,
            hasRepoBridge: true,
            hasThoughtBridge: true,
            hasUsageBridge: true,
            prismAttr: cdp.PLUGIN_VERSION,
            hasLegacyCss: false,
            codeHash: 'ch1-hash-ok',
          };
        }
        return { status: 'ok' };
      },
      async send() { return {}; },
    },
  };
  await verifyAndHealEntryUnlocked({
    injectExpr: 'CH1_SHOULD_NOT_RUN',
    codeHash: 'ch1-hash-ok',
    getCdp: () => ({ PLUGIN_VERSION: cdp.PLUGIN_VERSION, readConfig: () => ({ ...cdp.DEFAULT_CONFIG }) }),
    getChannelStatesSignature: () => 'sig',
    getRegisteredChannel: () => null,
    getChannelExpr: () => '',
    getChannelCacheOpts: () => null,
    hasChannelFile: () => false,
    isChannelEnabled: () => false,
    services: {},
    swarmManager: { syncIsolatedHostI18n: async () => null },
    redact: (s) => String(s || ''),
    log: () => {},
    sessionRegistry: {
      sessions: new Map(),
      markSidebarHostVerified(e) {
        e.sidebarHostVerified = true;
        verifiedCount += 1;
      },
      recordEntryCh1Outcome() {},
    },
  }, healEntry, true);
  assert.equal(healEntry.sidebarHostVerified, true, 'probeCh1Intact must restore sidebarHostVerified=true');
  assert.equal(verifiedCount, 1);
  assert.equal(healEvals.includes('CH1_SHOULD_NOT_RUN'), false, 'Intact Ch1 probe must NOT re-evaluate 388KB Ch1');
});

test('Ch6 inlineDiff live toggle on -> off -> on tears down binding/script/DOM symmetrically and re-mounts cleanly', async () => {
  let cfg = { ...cdp.DEFAULT_CONFIG, inlineDiff: 'on' };
  const evals = [];
  const addedBindings = [];
  const removedBindings = [];
  const addedScripts = [];
  const removedScripts = [];

  const entry = {
    inlineDiffScriptId: 'diff-doc-1',
    inlineDiffMounted: true,
    inlineDiffBindingAdded: true,
    inlineDiffSkipped: false,
    lastInlineDiffHash: 'diff-hash-1',
    lastInlineDiffScriptHash: 'diff-hash-1',
    channelStates: { inlineDiff: { status: 'mounted' } },
    session: {
      closed: false,
      async evaluate(expr) {
        evals.push(String(expr));
        if (String(expr) === 'FAST_REFRESH') return { ok: true, refreshed: true };
        return { ok: true, status: 'mounted', codeHash: 'diff-hash-2' };
      },
      async send(method, params) {
        if (method === 'Runtime.addBinding') addedBindings.push(params?.name);
        if (method === 'Runtime.removeBinding') removedBindings.push(params?.name);
        if (method === 'Page.addScriptToEvaluateOnNewDocument') {
          addedScripts.push(params?.source);
          return { identifier: `diff-doc-${addedScripts.length + 1}` };
        }
        if (method === 'Page.removeScriptToEvaluateOnNewDocument') removedScripts.push(params?.identifier);
        return {};
      },
    },
  };

  const exprs = new Map([['inlineDiff', 'INLINE_DIFF_EXPR_ON']]);
  const orch = {
    _broadcastPending: false,
    _broadcastRunning: false,
    _broadcastWaiters: [],
    _configSeq: 2,
    _cdpFileSig: 'sig-1',
    _lastBroadcastCfg: { ...cfg },
    injectExpr: 'CH1_EXPR',
    codeHash: 'ch1-hash',
    readCdpFileSig: () => 'sig-1',
    getChannelCacheOpts: () => ({ deferCacheWrite: true }),
    scheduleBundleCacheFlush: () => {},
    isRunning: () => true,
    ensureOmniServer: async () => null,
    ensureSidebarService: async () => null,
    invokeRebuildBundle: () => {},
    getCdp: () => ({
      ...cdp,
      readConfig: () => ({ ...cfg }),
      buildInjectExpression: () => 'CH1_EXPR_2',
      buildConfigRefreshExpression: () => 'FAST_REFRESH',
    }),
    getChannelCleanupExpression: (spec) => (spec?.id === 'inlineDiff' ? cdp.INLINE_DIFF_REMOVE_EXPRESSION : ''),
    services: { syncOptionalServices: async () => {}, stopOmniServer: async () => {} },
    swarmManager: { syncSwarmSessionsForConfig: async () => {}, syncIsolatedHostI18n: async () => null, resetCompiledCache: () => {} },
    sessionRegistry: { sessions: new Map([['w1', entry]]), runExclusive: async (_e, fn) => fn() },
    getRegisteredChannel: (id) => cdp.findChannel(id),
    isChannelEnabled: (spec, c) => spec.id === 'inlineDiff' && c.inlineDiff !== 'off',
    hasChannelFile: (spec) => spec.id === 'inlineDiff',
    getChannelExpr: (id) => exprs.get(id) || '',
    setChannelExpr: (id, v) => { exprs.set(id, v); return v; },
    buildChannelExpr: (spec, c) => {
      const next = spec.id === 'inlineDiff' && c.inlineDiff !== 'off' ? 'INLINE_DIFF_EXPR_REMOUNT' : '';
      exprs.set(spec.id, next);
      return next;
    },
    ensureChannelExpr: (spec, c) => exprs.get(spec.id) || orch.buildChannelExpr(spec, c),
    getChannelExprHash: (spec, expr) => (expr ? `${spec.id}-hash-2` : ''),
    getChannelCfgSig: (spec, c, expr) => (expr && c.inlineDiff !== 'off' ? `${spec.id}-hash-2` : ''),
  };

  // 1) Toggle inlineDiff -> 'off': symmetric teardown
  cfg = { ...cfg, inlineDiff: 'off' };
  await runBroadcastConfigRefresh(orch);
  assert.equal(exprs.get('inlineDiff'), '', 'Disabled inlineDiff must clear channel expr to 0 B');
  assert.ok(removedBindings.includes('__agPrismInlineDiffCall'), 'Disabling inlineDiff must remove CDP binding');
  assert.ok(evals.some((e) => e.includes('ag-prism-inline-diff-css') && e.includes('delete window.__agPrismInlineDiff')), 'Disabling inlineDiff must evaluate INLINE_DIFF_REMOVE_EXPRESSION');
  assert.ok(removedScripts.includes('diff-doc-1'), 'Disabling inlineDiff must remove NewDocument script');
  assert.equal(entry.inlineDiffMounted, false);
  assert.equal(entry.inlineDiffScriptId, null);
  assert.equal(entry.inlineDiffBindingAdded, false);

  // 2) Toggle inlineDiff -> 'on': clean re-mount
  evals.length = 0;
  cfg = { ...cfg, inlineDiff: 'on' };
  await runBroadcastConfigRefresh(orch);
  assert.equal(exprs.get('inlineDiff'), 'INLINE_DIFF_EXPR_REMOUNT');
  assert.ok(addedBindings.includes('__agPrismInlineDiffCall'), 'Re-enabling inlineDiff must re-add CDP binding');
  assert.ok(evals.includes('INLINE_DIFF_EXPR_REMOUNT'), 'Re-enabling inlineDiff must evaluate Ch6 payload');
  assert.ok(addedScripts.includes('INLINE_DIFF_EXPR_REMOUNT'), 'Re-enabling inlineDiff must register NewDocument script');
  assert.equal(entry.inlineDiffMounted, true);
  assert.equal(entry.inlineDiffBindingAdded, true);
});

test('Issue #593: syncBundleForConfigRefresh refreshes injectExpr in memory but skips scheduleBundleCacheFlush for effortMemoryMap-only changes', () => {
  let cfg = { ...cdp.DEFAULT_CONFIG, palette: 'obsidian', effortMemoryMap: { 'Gemini 4 Neon': 'high' } };
  let flushCalls = 0;
  let buildInjectCalls = 0;
  const builtChannelIds = [];

  const orch = {
    _cdpFileSig: 'sig-593',
    _lastBroadcastCfg: { ...cfg, effortMemoryMap: { ...cfg.effortMemoryMap } },
    injectExpr: 'CH1_INITIAL',
    codeHash: 'hash-init',
    readCdpFileSig: () => 'sig-593',
    getChannelCacheOpts: () => ({ cachePath: 'C:/tmp/.bundle-cache.json', deferCacheWrite: true }),
    scheduleBundleCacheFlush: () => { flushCalls += 1; },
    isRunning: () => true,
    isChannelEnabled: () => false,
    getChannelExpr: () => 'CACHED_EXPR',
    setChannelExpr: () => {},
    buildChannelExpr: (spec) => { builtChannelIds.push(spec.id); return 'REBUILT'; },
    getCdp: () => ({
      readConfig: () => ({ ...cfg, effortMemoryMap: { ...cfg.effortMemoryMap } }),
      buildInjectExpression: (nextCfg, opts) => {
        buildInjectCalls += 1;
        assert.equal(opts?.deferCacheWrite, true, 'Fastpath must always pass deferCacheWrite: true');
        return `CH1_EXPR_${JSON.stringify(nextCfg.effortMemoryMap)}_"codeHash":"hash-${buildInjectCalls}"`;
      },
    }),
  };

  // 1) effortMemoryMap-only change: refreshes injectExpr in memory, 0 channel rebuilds, 0 scheduleBundleCacheFlush
  cfg = { ...cfg, effortMemoryMap: { 'Gemini 4 Neon': 'xhigh' } };
  const r1 = syncBundleForConfigRefresh(orch, cfg, PERSISTENT_SPECS, () => false);
  assert.equal(r1.fastPath, true);
  assert.deepEqual([...r1.changedKeys], ['effortMemoryMap']);
  assert.equal(buildInjectCalls, 1, 'In-memory injectExpr must still refresh for new windows');
  assert.ok(orch.injectExpr.includes('"Gemini 4 Neon":"xhigh"'));
  assert.equal(orch.codeHash, 'hash-1');
  assert.deepEqual(builtChannelIds, []);
  assert.equal(flushCalls, 0, 'effortMemoryMap-only update must NOT schedule .bundle-cache/ch1.json disk flush');

  // 2) Real Ch1 setting change (palette) MUST still schedule bundle cache flush
  cfg = { ...cfg, palette: 'warm' };
  const r2 = syncBundleForConfigRefresh(orch, cfg, PERSISTENT_SPECS, () => false);
  assert.equal(r2.fastPath, true);
  assert.equal(flushCalls, 1, 'Non-effortMemoryMap config change must still call scheduleBundleCacheFlush');

  // 3) Mixed change (effortMemoryMap + accentTone) MUST still schedule bundle cache flush
  cfg = { ...cfg, effortMemoryMap: { 'Gemini 4 Neon': 'low' }, accentTone: 'amber' };
  const r3 = syncBundleForConfigRefresh(orch, cfg, PERSISTENT_SPECS, () => false);
  assert.equal(r3.fastPath, true);
  assert.equal(flushCalls, 2, 'Mixed change including another key must still call scheduleBundleCacheFlush');

  // 4) [P2-4]: effortMemoryMap-only refresh passes noDiskCache:true so real cdp._pendingDiskCachePersist is never dirtied
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-p2-4-effmap-'));
  const cachePath = path.join(tmpDir, '.bundle-cache');
  try {
    let realCfg = { ...cdp.DEFAULT_CONFIG, effortMemoryMap: { 'Gemini 4 Neon': 'high' } };
    const initialExpr = cdp.buildInjectExpression(realCfg, { cachePath, deferCacheWrite: false });
    assert.ok(fs.existsSync(path.join(cachePath, 'ch1.json')), 'Initial warm build must create ch1.json');
    cdp.flushPendingBundleCache();
    const writesBefore = cdp.getBundleCacheStats().diskWrites;
    const ch1Before = fs.readFileSync(path.join(cachePath, 'ch1.json'), 'utf8');

    const realOrch = {
      _cdpFileSig: 'sig-real-p24',
      _lastBroadcastCfg: { ...realCfg, effortMemoryMap: { ...realCfg.effortMemoryMap } },
      injectExpr: initialExpr,
      codeHash: 'init',
      readCdpFileSig: () => 'sig-real-p24',
      getChannelCacheOpts: () => ({ cachePath, deferCacheWrite: true }),
      scheduleBundleCacheFlush: () => { throw new Error('effortMemoryMap-only must not schedule flush'); },
      isRunning: () => true,
      isChannelEnabled: () => false,
      getChannelExpr: () => 'CACHED',
      setChannelExpr: () => {},
      buildChannelExpr: () => 'REBUILT',
      getCdp: () => ({
        ...cdp,
        readConfig: () => ({ ...realCfg, effortMemoryMap: { ...realCfg.effortMemoryMap } }),
      }),
    };
    realCfg = { ...realCfg, effortMemoryMap: { 'Gemini 4 Neon': 'xhigh' } };
    const r4 = syncBundleForConfigRefresh(realOrch, realCfg, PERSISTENT_SPECS, () => false);
    assert.equal(r4.fastPath, true);
    assert.ok(realOrch.injectExpr.includes('"Gemini 4 Neon":"xhigh"'), 'In-memory injectExpr must include updated effortMemoryMap');

    // Even if another unrelated caller subsequently flushes pending bundle cache, ch1.json must NOT be rewritten
    const flushed = cdp.flushPendingBundleCache();
    assert.equal(flushed, false, 'effortMemoryMap-only refresh must leave _pendingDiskCachePersist clean (not dirty)');
    assert.equal(cdp.getBundleCacheStats().diskWrites, writesBefore, 'diskWrites must not increase after effortMemoryMap-only refresh');
    assert.equal(fs.readFileSync(path.join(cachePath, 'ch1.json'), 'utf8'), ch1Before, 'ch1.json bytes on disk must remain untouched');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
