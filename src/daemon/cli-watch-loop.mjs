// Obsidian Prism CLI --watch daemon orchestrator: optional services, target attach, fs.watch reload & tick loop (L3 ESM)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  ensureSidebarBinding,
  createApplyEntry,
  createBindingCallHandler,
} from './cli-watch-bindings.mjs';

const require = createRequire(import.meta.url);
const broadcastHelpers = require('../cdp/inject-broadcast-helpers.cjs');
const {
  FALLBACK_THOUGHT_REMOVE_EXPRESSION,
  FALLBACK_INLINE_DIFF_REMOVE_EXPRESSION,
} = require('../cdp/cli-fast-refresh.cjs');

async function startOptionalServices({ rootDir, attached, log }) {
  let omniServer = null;
  try {
    const omniMod = await import('../../vendor/omni-viewer/omni-server.mjs');
    if (omniMod && typeof omniMod.OmniServer === 'function') {
      omniServer = new omniMod.OmniServer({ rootDir });
      await omniServer.start();
      process.on('exit', () => {
        try { void omniServer.stop(); } catch {}
      });
    }
  } catch (err) {
    log(`[!] Omni 流式网关启动跳过: ${err.message}`);
  }

  let sidebarService = null;
  try {
    const sidebarMod = await import('../../vendor/sidebar-studio/sidebar-service.mjs');
    const Ctor = sidebarMod && (sidebarMod.SidebarStudioService || sidebarMod.default);
    if (typeof Ctor === 'function') {
      let hostAdapter = null;
      try {
        const adapterMod = await import('../../vendor/sidebar-studio/live-host-adapter.mjs');
        if (typeof adapterMod?.createLiveHostAdapter === 'function') {
          hostAdapter = adapterMod.createLiveHostAdapter({
            logger: (m) => log(m),
            evaluateInHost: async (evalExpr, timeoutMs = 4500) => {
              for (const ent of attached.values()) {
                if (ent && ent.session && !ent.session.closed && ent.sidebarHostVerified === true) {
                  return ent.session.evaluate(evalExpr, true, timeoutMs);
                }
              }
              return { ok: false, error: 'no-verified-host-window' };
            },
          });
        }
      } catch {}
      sidebarService = new Ctor({ logger: (m) => log(m), hostAdapter });
      process.on('exit', () => {
        try {
          if (typeof sidebarService.dispose === 'function') sidebarService.dispose();
        } catch {}
      });
    }
  } catch (err) {
    log(`[!] Sidebar Studio 后端服务启动跳过: ${err.message}`);
  }

  return { omniServer, sidebarService };
}

function buildWatchExpressions(cdpSrc, { omniServer, sidebarService, periodicCacheOpts }) {
  const cfg = typeof cdpSrc.readConfig === 'function' ? cdpSrc.readConfig() : {};
  const thoughtRemoveExpr = cdpSrc.THOUGHT_REMOVE_EXPRESSION || FALLBACK_THOUGHT_REMOVE_EXPRESSION;
  const inlineDiffRemoveExpr = cdpSrc.INLINE_DIFF_REMOVE_EXPRESSION || FALLBACK_INLINE_DIFF_REMOVE_EXPRESSION;
  return {
    activeRuntimeCdp: cdpSrc,
    expr: cdpSrc.buildInjectExpression(),
    omniExpr:
      cfg?.omniModule !== 'off' && typeof cdpSrc.buildOmniClientExpression === 'function'
        ? cdpSrc.buildOmniClientExpression(omniServer ? omniServer.getServerInfo() : null)
        : '',
    sidebarExpr:
      cfg?.sidebarStudio === 'on' && typeof cdpSrc.buildSidebarStudioExpression === 'function'
        ? cdpSrc.buildSidebarStudioExpression({ binding: cdpSrc.SIDEBAR_BINDING, serviceReady: Boolean(sidebarService) })
        : '',
    hostI18nExpr: typeof cdpSrc.buildHostI18nExpression === 'function' ? cdpSrc.buildHostI18nExpression() : '',
    activeShouldEnableThought: cdpSrc.shouldEnableThought,
    activeBuildThoughtExpression: cdpSrc.buildThoughtExpression,
    activeThoughtRemoveExpression: thoughtRemoveExpr,
    thoughtExpr:
      broadcastHelpers.isThoughtEnabledForConfig(cfg, cdpSrc.shouldEnableThought) &&
      typeof cdpSrc.buildThoughtExpression === 'function'
        ? cdpSrc.buildThoughtExpression(cfg)
        : '',
    activeBuildInlineDiffExpression: cdpSrc.buildInlineDiffInjectExpression,
    activeInlineDiffRemoveExpression: inlineDiffRemoveExpr,
    inlineDiffExpr:
      typeof cdpSrc.buildInlineDiffInjectExpression === 'function'
        ? cdpSrc.buildInlineDiffInjectExpression(cfg)
        : '',
    periodicPickerExpr:
      typeof cdpSrc.buildPeriodicPickerExpression === 'function'
        ? cdpSrc.buildPeriodicPickerExpression(cfg, periodicCacheOpts)
        : '',
  };
}

function createInitialEntry(session) {
  return {
    session,
    scriptId: null,
    omniScriptId: null,
    sidebarScriptId: null,
    sidebarBindingAdded: false,
    sidebarBindingPending: null,
    hostI18nScriptId: null,
    hostI18nMounted: false,
    thoughtScriptId: null,
    thoughtMounted: false,
    inlineDiffScriptId: null,
    inlineDiffBindingAdded: false,
    inlineDiffMounted: false,
    inlineDiffSkipped: false,
    lastInlineDiffHash: '',
    periodicPickerScriptId: null,
    periodicPickerMounted: false,
    mascotScriptId: null,
    mascotMounted: false,
    projectPartitionsScriptId: null,
    projectPartitionsMounted: false,
    projectPartitionsBindingAdded: false,
    projectPartitionsBindingPending: null,
    visualAccentsScriptId: null,
    visualAccentsMounted: false,
    probedDocGen: -1,
    docGen: 0,
    mainFrameId: null,
    hasFrameTree: false,
    sidebarHostVerified: false,
    contextFrames: new Map(),
    pendingAckEpoch: 0,
  };
}

export async function startWatchLoop({
  rootDir,
  cdpMod,
  logFile,
  isWatchFlag,
  periodicCacheOpts,
  acquireLock,
  log,
  shortTitle,
  sanitizeSecretText,
  formatJsonArgForEval,
  updateConfigBatch,
  updateConfigSetting,
  createFastConfigRefreshBroadcaster,
  fsImpl = fs,
  processObj = process,
  setIntervalFn = setInterval,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  cdpRequire = require,
  onCdpReloaded = null,
}) {
  acquireLock();
  try { fsImpl.writeFileSync(logFile, '', { mode: 0o600 }); } catch {}
  log(`[*] Obsidian Prism 守护模式启动 (PID ${processObj.pid})，每 2 秒检查一次窗口`);

  let activeCdp = cdpMod;
  const attached = new Map();
  const { omniServer, sidebarService } =
    processObj === process
      ? await startOptionalServices({ rootDir, attached, log })
      : { omniServer: null, sidebarService: null };
  const state = {
    ...buildWatchExpressions(activeCdp, { omniServer, sidebarService, periodicCacheOpts }),
    selfConfigWriteUntil: 0,
  };

  let lazyReadSafeInlineDiff = null;
  async function loadReadSafeInlineDiff() {
    if (typeof lazyReadSafeInlineDiff === 'function') return lazyReadSafeInlineDiff;
    try {
      const daemonMod = await import('../../sidecars/daemon/main.mjs');
      if (typeof daemonMod?.readSafeInlineDiff === 'function') {
        lazyReadSafeInlineDiff = daemonMod.readSafeInlineDiff;
        return lazyReadSafeInlineDiff;
      }
    } catch {}
    return null;
  }

  const ensurePartitionsBinding = (session, entry, cfg = activeCdp.readConfig()) =>
    (typeof activeCdp.ensurePartitionsBinding === 'function'
      ? activeCdp.ensurePartitionsBinding(session, entry, cfg, activeCdp.PARTITIONS_BINDING)
      : Promise.resolve(false));

  function buildBroadcaster(curCdp) {
    return createFastConfigRefreshBroadcaster(
      {
        attached,
        readConfig: curCdp.readConfig,
        buildInjectExpression: curCdp.buildInjectExpression,
        buildConfigRefreshExpression: curCdp.buildConfigRefreshExpression,
        buildOmniClientExpression: curCdp.buildOmniClientExpression,
        buildSidebarStudioExpression: curCdp.buildSidebarStudioExpression,
        shouldEnableHostI18n: curCdp.shouldEnableHostI18n,
        buildHostI18nExpression: curCdp.buildHostI18nExpression,
        hostI18nRemoveExpression: curCdp.HOST_I18N_REMOVE_EXPRESSION,
        getThoughtHooks: () => ({
          shouldEnable: state.activeShouldEnableThought,
          buildExpression: state.activeBuildThoughtExpression,
          removeExpression: state.activeThoughtRemoveExpression,
        }),
        getInlineDiffHooks: () => ({
          buildExpression: state.activeBuildInlineDiffExpression,
          removeExpression: state.activeInlineDiffRemoveExpression,
        }),
        shouldEnablePeriodicPicker: curCdp.shouldEnablePeriodicPicker,
        buildPeriodicPickerExpression: (cfg) => curCdp.buildPeriodicPickerExpression(cfg, periodicCacheOpts),
        periodicPickerRemoveExpression: curCdp.PERIODIC_PICKER_REMOVE_EXPRESSION,
        shouldEnableMascot: curCdp.shouldEnableMascot,
        buildMascotChannelExpression: (cfg) => curCdp.buildMascotChannelExpression(cfg, periodicCacheOpts),
        mascotRemoveExpression: curCdp.MASCOT_REMOVE_EXPRESSION,
        getOmniServerInfo: () => (omniServer ? omniServer.getServerInfo() : null),
        getSidebarServiceReady: () => Boolean(sidebarService),
        sidebarBinding: curCdp.SIDEBAR_BINDING,
        ensureSidebarBinding: (s, e, cfg) => ensureSidebarBinding(curCdp, s, e, cfg),
        partitionsBinding: curCdp.PARTITIONS_BINDING,
        ensurePartitionsBinding,
        getRuntimeChannelCdp: () => state.activeRuntimeCdp,
        onExpressionsUpdated: (next) => {
          state.expr = next.expr;
          state.omniExpr = next.omniExpr;
          state.sidebarExpr = next.sidebarExpr;
          state.hostI18nExpr = next.hostI18nExpr;
          state.thoughtExpr = next.thoughtExpr;
          state.inlineDiffExpr = next.inlineDiffExpr;
          state.periodicPickerExpr = next.periodicPickerExpr;
        },
      },
      curCdp
    );
  }

  let broadcastFastConfigRefresh = buildBroadcaster(activeCdp);
  const invokeFastConfigRefresh = () => broadcastFastConfigRefresh();

  const apply = createApplyEntry({
    cdpMod: activeCdp,
    getCdpMod: () => activeCdp,
    state,
    periodicCacheOpts,
    ensurePartitionsBinding,
  });

  async function attach(page) {
    const curCdp = activeCdp;
    if (!curCdp.isEligibleTarget(page)) return;
    attached.set(page.id, null);
    try {
      const session = await curCdp.CdpSession.connect(page.webSocketDebuggerUrl);
      const entry = createInitialEntry(session);
      attached.set(page.id, entry);
      session.onClose = () => {
        attached.delete(page.id);
        log(`[-] 窗口已关闭: ${shortTitle(page)}`);
      };
      session.on('Runtime.executionContextCreated', (params) => {
        const ctx = params?.context;
        if (!ctx || typeof ctx.id !== 'number') return;
        const aux = ctx.auxData && typeof ctx.auxData === 'object' ? ctx.auxData : {};
        entry.contextFrames.set(ctx.id, {
          frameId: typeof aux.frameId === 'string' ? aux.frameId : '',
          isDefault: aux.isDefault === true,
          type: typeof aux.type === 'string' ? aux.type : 'default',
          docGen: entry.docGen,
        });
      });
      session.on('Runtime.executionContextDestroyed', (params) => {
        if (typeof params?.executionContextId === 'number') entry.contextFrames.delete(params.executionContextId);
      });
      const resetDocEntryState = () => {
        entry.docGen += 1;
        entry.probedDocGen = -1;
        entry.pendingAckEpoch = 0;
        entry.sidebarHostVerified = false;
        entry.inlineDiffSkipped = false;
      };
      session.on('Runtime.executionContextsCleared', () => {
        entry.contextFrames.clear();
        resetDocEntryState();
      });
      session.on('Page.frameNavigated', (params) => {
        const frame = params?.frame;
        if (frame && !frame.parentId && typeof frame.id === 'string' && frame.id) {
          entry.mainFrameId = frame.id;
          entry.hasFrameTree = true;
          resetDocEntryState();
        }
      });
      await session.send('Page.enable');
      const ft = await session.send('Page.getFrameTree', {}, 2000).catch(() => null);
      const topFrameId = ft?.frameTree?.frame?.id;
      if (typeof topFrameId === 'string' && topFrameId) {
        entry.mainFrameId = topFrameId;
        entry.hasFrameTree = true;
      }
      session.on(
        'Runtime.bindingCalled',
        createBindingCallHandler({
          cdpMod: curCdp,
          getCdpMod: () => activeCdp,
          session,
          entry,
          attached,
          state,
          omniServer,
          sidebarService,
          periodicCacheOpts,
          loadReadSafeInlineDiff,
          formatJsonArgForEval,
          sanitizeSecretText,
          updateConfigBatch,
          updateConfigSetting,
          broadcastFastConfigRefresh: invokeFastConfigRefresh,
          log,
        })
      );
      await session.send('Runtime.enable');
      await session.send('Runtime.addBinding', { name: curCdp.SETTING_BINDING });
      await session.send('Runtime.addBinding', { name: curCdp.LEGACY_SETTING_BINDING }).catch(() => {});
      if (curCdp.OMNI_BINDING) await session.send('Runtime.addBinding', { name: curCdp.OMNI_BINDING }).catch(() => {});
      if (curCdp.INLINE_DIFF_BINDING) {
        await session.send('Runtime.addBinding', { name: curCdp.INLINE_DIFF_BINDING }).catch(() => {});
        entry.inlineDiffBindingAdded = true;
      }
      await ensureSidebarBinding(curCdp, session, entry, curCdp.readConfig());
      const res = await apply(entry);
      log(`[✓] 已注入 obsidian-prism: ${shortTitle(page)} (${res.status})`);
    } catch (err) {
      const entry = attached.get(page.id);
      if (entry) {
        try { await broadcastHelpers.clearAllEntryScripts(entry, activeCdp); } catch {}
        entry.session.close();
      }
      attached.delete(page.id);
      log(`[!] 注入失败，稍后重试: ${shortTitle(page)} — ${err.message}`);
    }
  }

  let busy = false;
  let lastPort = null;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const curCdp = activeCdp;
      const port = curCdp.readPort();
      if (!port) return;
      let pages;
      try { pages = await curCdp.listPages(port); } catch { return; }
      if (port !== lastPort) {
        log(`[+] 连接到调试端口 ${port}`);
        lastPort = port;
      }
      await Promise.all(pages.filter((p) => !attached.has(p.id)).map(attach));
    } finally {
      busy = false;
    }
  }

  let reloadTimer = null;
  const cdpSpec = cdpRequire === require ? path.join(rootDir, 'cdp.js') : './cdp';
  const srcDirPrefix = path.resolve(rootDir, 'src') + path.sep;
  const srcDirPrefixLower = srcDirPrefix.toLowerCase();
  fsImpl.watch(rootDir, { recursive: true }, (_, filename) => {
    const base = filename ? path.basename(filename) : '';
    if (!base || !/\.(css|c?js|mjs|json)$/i.test(base) || base.startsWith('.')) return;
    if (base === 'watch.log' || base === 'daemon.log') return;
    if (base === 'config.json' && Date.now() < state.selfConfigWriteUntil) return;
    clearTimeoutFn(reloadTimer);
    reloadTimer = setTimeoutFn(async () => {
      try {
        delete cdpRequire.cache[cdpRequire.resolve(cdpSpec)];
        for (const cacheKey of Object.keys(cdpRequire.cache || {})) {
          if (!cacheKey.endsWith('.cjs')) continue;
          const normKey = path.resolve(cacheKey);
          const isUnderSrc =
            process.platform === 'win32'
              ? normKey.toLowerCase().startsWith(srcDirPrefixLower)
              : normKey.startsWith(srcDirPrefix);
          if (isUnderSrc) {
            delete cdpRequire.cache[cacheKey];
          }
        }
        const freshCdp = cdpRequire(cdpSpec);
        const nextStatePatch = buildWatchExpressions(freshCdp, { omniServer, sidebarService, periodicCacheOpts });
        const nextBroadcaster = buildBroadcaster(freshCdp);
        activeCdp = freshCdp;
        Object.assign(state, nextStatePatch);
        broadcastFastConfigRefresh = nextBroadcaster;
        if (typeof onCdpReloaded === 'function') onCdpReloaded(freshCdp);
      } catch (err) {
        log(`[!] 读取文件失败: ${err.message}`);
        return;
      }
      const reloadRes = await broadcastHelpers.runWithConcurrency([...attached.values()].filter(Boolean), 8, (entry) => apply(entry));
      const n = reloadRes.filter((r) => r.status === 'fulfilled').length;
      log(`[↻] ${filename} 已变更，已热更新 ${n} 个窗口`);
    }, 180);
  });

  if (isWatchFlag) {
    processObj.on('uncaughtException', (err) => {
      log(`[!] 未捕获异常: ${err && err.stack ? err.stack : err}`);
    });
    processObj.on('unhandledRejection', (err) => {
      log(`[!] 未处理 Promise 拒绝: ${err && err.stack ? err.stack : err}`);
    });
  }

  await tick();
  setIntervalFn(tick, 2000);
}
