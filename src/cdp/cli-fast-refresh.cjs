// Inject Obsidian Prism CLI fast-refresh broadcaster & one-shot injector (L1 CJS, zero ESM require)
'use strict';

const {
  isReverseHostI18nOff: isLegacyHostI18nOff,
  isThoughtEnabledForConfig: _isThoughtEnabledBase,
  resolveInlineDiffHash,
  buildRuntimeChannelBundleMap,
  applyRuntimeChannelsOnce,
  probeEntryDisabledChannels,
  evalOptionalOnEntry,
  evalRuntimeChannelsOnEntry,
  runWithConcurrency,
  buildCh1NewDocPlanLocal,
  syncEntryNewDocScript,
  syncCh1NewDocOnEntry,
  syncRuntimeChannelScriptsOnEntry,
} = require('./inject-broadcast-helpers.cjs');

const FALLBACK_THOUGHT_REMOVE_EXPRESSION =
  "(() => { try { window.__agPrismThought?.destroy?.(); } catch {} try { document.querySelectorAll('[data-testid=\"prism-thought-ai-config\"],[data-testid=\"prism-thought-general-config\"]').forEach((n) => n.remove()); } catch {} try { delete window.__agPrismThought; } catch {} try { delete globalThis.__agPrismThought; } catch {} try { delete window.__agPrismThoughtSettingsUi; } catch {} try { delete globalThis.__agPrismThoughtSettingsUi; } catch {} return { ok: true, status: 'off' }; })()";
const FALLBACK_INLINE_DIFF_REMOVE_EXPRESSION =
  "(() => { try { window.__agPrismInlineDiff?.destroy?.(); } catch {} try { document.getElementById('ag-prism-inline-diff-css')?.remove(); } catch {} try { document.querySelectorAll('.ag-cs-inline-diff-box, .ag-cs-diff-ctx-menu').forEach((n) => n.remove()); } catch {} try { delete window.__agPrismInlineDiff; } catch {} try { delete globalThis.__agPrismInlineDiff; } catch {} try { delete window.__agPrismInlineDiffFactory; } catch {} try { delete globalThis.__agPrismInlineDiffFactory; } catch {} try { delete window.__agPrismInlineDiffResolve; } catch {} return { ok: true, status: 'off' }; })()";

async function syncIsolatedHostI18nOnEntry(cdpMod, entry, shouldPause) {
  if (!entry || !entry.session || entry.session.closed) return { pausedAny: false, newlyPaused: false };
  if (!(entry.contextFrames instanceof Map) || !entry.mainFrameId) return { pausedAny: false, newlyPaused: false };
  const expr = shouldPause ? cdpMod.ISOLATED_HOST_I18N_PAUSE_EXPRESSION : cdpMod.ISOLATED_HOST_I18N_RESUME_EXPRESSION;
  if (!expr) return { pausedAny: false, newlyPaused: false };
  if (!shouldPause && !entry.isolatedHostI18nPaused) return { pausedAny: false, newlyPaused: false };
  let pausedAny = false;
  let newlyPaused = false;
  for (const [ctxId, meta] of entry.contextFrames.entries()) {
    if (!meta || meta.frameId !== entry.mainFrameId || meta.isDefault === true || meta.type !== 'isolated') continue;
    const res = await entry.session
      .send('Runtime.evaluate', { contextId: ctxId, expression: expr, returnByValue: true })
      .catch(() => null);
    const val = res && res.result ? res.result.value : null;
    if (shouldPause && val && val.ok && val.paused) {
      pausedAny = true;
      if (!val.alreadyPaused) newlyPaused = true;
    }
  }
  if (shouldPause) {
    if (pausedAny) entry.isolatedHostI18nPaused = true;
  } else {
    entry.isolatedHostI18nPaused = false;
  }
  return { pausedAny, newlyPaused };
}

function createFastConfigRefreshBroadcasterFactory(cdpMod, periodicCacheOpts) {
  const rmPartBind = (...a) => (typeof cdpMod.removePartitionsBinding === 'function' ? cdpMod.removePartitionsBinding(...a) : Promise.resolve());
  const isThoughtEnabled = (cfg, checker = cdpMod.shouldEnableThought) => _isThoughtEnabledBase(cfg, checker);

  return function createFastConfigRefreshBroadcaster({
    attached,
    readConfig: readCfg = cdpMod.readConfig,
    buildInjectExpression: buildInj = cdpMod.buildInjectExpression,
    buildConfigRefreshExpression: buildRefresh = cdpMod.buildConfigRefreshExpression,
    buildOmniClientExpression: buildOmni = cdpMod.buildOmniClientExpression,
    buildSidebarStudioExpression: buildSidebar = cdpMod.buildSidebarStudioExpression,
    shouldEnableHostI18n: shouldHostI18n = cdpMod.shouldEnableHostI18n,
    buildHostI18nExpression: buildHostI18n = cdpMod.buildHostI18nExpression,
    hostI18nRemoveExpression = cdpMod.HOST_I18N_REMOVE_EXPRESSION,
    getThoughtHooks = () => ({
      shouldEnable: cdpMod.shouldEnableThought,
      buildExpression: cdpMod.buildThoughtExpression,
      removeExpression: cdpMod.THOUGHT_REMOVE_EXPRESSION || FALLBACK_THOUGHT_REMOVE_EXPRESSION,
    }),
    getInlineDiffHooks = () => ({
      buildExpression: cdpMod.buildInlineDiffInjectExpression,
      removeExpression: cdpMod.INLINE_DIFF_REMOVE_EXPRESSION || FALLBACK_INLINE_DIFF_REMOVE_EXPRESSION,
    }),
    shouldEnablePeriodicPicker: shouldPeriodicPicker = cdpMod.shouldEnablePeriodicPicker,
    buildPeriodicPickerExpression: buildPeriodicPicker = (cfg) =>
      cdpMod.buildPeriodicPickerExpression(cfg, periodicCacheOpts),
    periodicPickerRemoveExpression = cdpMod.PERIODIC_PICKER_REMOVE_EXPRESSION,
    shouldEnableMascot: shouldMascot = undefined,
    buildMascotChannelExpression: buildMascot = undefined,
    mascotRemoveExpression = cdpMod.MASCOT_REMOVE_EXPRESSION,
    getOmniServerInfo = () => null,
    getSidebarServiceReady = () => false,
    sidebarBinding = cdpMod.SIDEBAR_BINDING,
    ensureSidebarBinding = async () => false,
    partitionsBinding = cdpMod.PARTITIONS_BINDING,
    ensurePartitionsBinding = async () => false,
    getRuntimeChannelCdp = undefined,
    onExpressionsUpdated = null,
  } = {}) {
    const useDefaultMascot = buildInj === cdpMod.buildInjectExpression && shouldMascot === undefined && buildMascot === undefined;
    const resolveRuntimeCdp = typeof getRuntimeChannelCdp === 'function' ? getRuntimeChannelCdp : (buildInj === cdpMod.buildInjectExpression ? () => cdpMod : null);
    const resolveShouldMascot =
      typeof shouldMascot === 'function'
        ? shouldMascot
        : useDefaultMascot || typeof buildMascot === 'function'
          ? cdpMod.shouldEnableMascot
          : null;
    const resolveBuildMascot =
      typeof buildMascot === 'function'
        ? buildMascot
        : useDefaultMascot || typeof shouldMascot === 'function'
          ? (cfg) => cdpMod.buildMascotChannelExpression(cfg, periodicCacheOpts)
          : null;

    return async function broadcastFastConfigRefresh() {
      const perEntryAck = new Map();
      for (const entry of attached.values()) {
        if (!entry || entry.session.closed) continue;
        const ack = Number.isSafeInteger(entry.pendingAckEpoch) && entry.pendingAckEpoch > 0 ? entry.pendingAckEpoch : 0;
        entry.pendingAckEpoch = 0;
        perEntryAck.set(entry, ack);
      }
      const cfgNow = typeof readCfg === 'function' ? readCfg() : {};
      const omniEnabled = cfgNow?.omniModule !== 'off';
      const sidebarEnabled = cfgNow?.sidebarStudio === 'on';
      const expr = buildInj();
      const omniExpr = omniEnabled && typeof buildOmni === 'function' ? buildOmni(getOmniServerInfo()) : '';
      const sidebarExpr =
        sidebarEnabled && typeof buildSidebar === 'function'
          ? buildSidebar({ binding: sidebarBinding, serviceReady: Boolean(getSidebarServiceReady()) })
          : '';
      const hostI18nEnabled = typeof shouldHostI18n === 'function' ? shouldHostI18n(cfgNow) : false;
      const hostI18nExpr = hostI18nEnabled && typeof buildHostI18n === 'function' ? buildHostI18n(cfgNow) : '';
      const thoughtHooks = getThoughtHooks() || {};
      const thoughtEnabled = isThoughtEnabled(cfgNow, thoughtHooks.shouldEnable);
      const thoughtExpr = thoughtEnabled && typeof thoughtHooks.buildExpression === 'function' ? thoughtHooks.buildExpression(cfgNow) : '';
      const thoughtRemoveExpr = thoughtHooks.removeExpression || FALLBACK_THOUGHT_REMOVE_EXPRESSION;
      const inlineDiffHooks = getInlineDiffHooks() || {};
      const inlineDiffExpr = typeof inlineDiffHooks.buildExpression === 'function' ? inlineDiffHooks.buildExpression(cfgNow) : '';
      const inlineDiffHash = resolveInlineDiffHash(inlineDiffExpr);
      const inlineDiffRemoveExpr = inlineDiffHooks.removeExpression || FALLBACK_INLINE_DIFF_REMOVE_EXPRESSION;
      const periodicPickerEnabled = typeof shouldPeriodicPicker === 'function' ? shouldPeriodicPicker(cfgNow) : false;
      const periodicPickerExpr = periodicPickerEnabled && typeof buildPeriodicPicker === 'function' ? buildPeriodicPicker(cfgNow) : '';
      const mascotEnabled = typeof resolveShouldMascot === 'function' ? Boolean(resolveShouldMascot(cfgNow)) : false;
      const mascotExpr = mascotEnabled && typeof resolveBuildMascot === 'function' ? resolveBuildMascot(cfgNow) : '';
      const rtCdp = typeof resolveRuntimeCdp === 'function' ? resolveRuntimeCdp() : null;
      const runtimeChannelItems = rtCdp ? buildRuntimeChannelBundleMap(rtCdp, cfgNow, periodicCacheOpts) : [];
      if (typeof onExpressionsUpdated === 'function') {
        onExpressionsUpdated({ expr, omniExpr, sidebarExpr, hostI18nExpr, thoughtExpr, inlineDiffExpr, periodicPickerExpr, mascotExpr });
      }
      const canFastRefresh = typeof buildRefresh === 'function';
      const baseRefreshExpr = canFastRefresh ? buildRefresh() : null;
      const ch1NewDocPlan = buildCh1NewDocPlanLocal(rtCdp || cdpMod, expr);
      const activeEntries = [...attached.values()].filter((entry) => entry && !entry.session.closed);
      await runWithConcurrency(activeEntries, 8, async (entry) => {
        try {
          await ensureSidebarBinding(entry.session, entry, cfgNow);
          await ensurePartitionsBinding(entry.session, entry, cfgNow);
          const hostI18nOffNow = isLegacyHostI18nOff(cfgNow);
          const isoPauseRes = hostI18nOffNow ? await syncIsolatedHostI18nOnEntry(cdpMod, entry, true) : null;
          const entryAck = perEntryAck.get(entry) || 0;
          const refreshExpr = canFastRefresh && entryAck > 0 ? buildRefresh(null, { __ackEpoch: entryAck }) : baseRefreshExpr;
          let fast = null;
          if (refreshExpr) {
            fast = await entry.session.evaluate(refreshExpr).catch(() => null);
            const isRef = Boolean(fast && fast.refreshed);
            if (isRef) {
              if (!fast.skippedStale) {
                if (omniEnabled && omniExpr) await entry.session.evaluate(omniExpr).catch(() => {});
                if (sidebarEnabled && sidebarExpr) await entry.session.evaluate(sidebarExpr).catch(() => {});
                const hiRes = await evalOptionalOnEntry(entry, hostI18nEnabled, hostI18nExpr, hostI18nRemoveExpression, 'hostI18nScriptId', 'hostI18nMounted');
                if (hostI18nOffNow && isoPauseRes && isoPauseRes.newlyPaused && (!hiRes || hiRes.reused)) {
                  await entry.session.evaluate("(() => { try { window.__agPrismHostI18n?.setMode?.('off', true); (window.__agPrism || window.__agClaudeStyle)?.sync?.(); } catch {} return true; })()").catch(() => {});
                } else if (!hostI18nOffNow && entry.isolatedHostI18nPaused) {
                  await syncIsolatedHostI18nOnEntry(cdpMod, entry, false);
                }
              }
            } else {
              const reRes = await entry.session.evaluate(expr).catch(() => null);
              entry.sidebarHostVerified = Boolean(reRes && reRes.status === 'ok');
              if (reRes && reRes.status === 'skipped-non-host') {
                if (entry.sidebarBindingAdded && sidebarBinding) {
                  await entry.session.send('Runtime.removeBinding', { name: sidebarBinding }).catch(() => {});
                  entry.sidebarBindingAdded = false;
                }
                if (cdpMod.INLINE_DIFF_BINDING) {
                  await entry.session.send('Runtime.removeBinding', { name: cdpMod.INLINE_DIFF_BINDING }).catch(() => {});
                  entry.inlineDiffBindingAdded = false;
                }
                await rmPartBind(entry.session, entry, partitionsBinding);
                entry.inlineDiffMounted = false;
                entry.inlineDiffSkipped = true;
                return;
              }
              await ensurePartitionsBinding(entry.session, entry, cfgNow);
              if (omniEnabled && omniExpr) await entry.session.evaluate(omniExpr).catch(() => {});
              if (sidebarEnabled && sidebarExpr) await entry.session.evaluate(sidebarExpr).catch(() => {});
              await evalOptionalOnEntry(entry, hostI18nEnabled, hostI18nExpr, hostI18nRemoveExpression, 'hostI18nScriptId', 'hostI18nMounted');
              if (!hostI18nOffNow && entry.isolatedHostI18nPaused) await syncIsolatedHostI18nOnEntry(cdpMod, entry, false);
            }
            if (!isRef || !fast.skippedStale) {
              await evalOptionalOnEntry(entry, thoughtEnabled, thoughtExpr, thoughtRemoveExpr, 'thoughtScriptId', 'thoughtMounted');
              if (inlineDiffExpr) {
                if (!isRef || (!entry.inlineDiffSkipped && (!entry.inlineDiffMounted || !entry.inlineDiffScriptId || entry.lastInlineDiffHash !== inlineDiffHash))) {
                  const idRes = await entry.session.evaluate(inlineDiffExpr).catch(() => null);
                  const idSkipped = Boolean(idRes && typeof idRes.status === 'string' && idRes.status.startsWith('skipped-'));
                  if (idRes && idRes.ok) {
                    entry.inlineDiffMounted = true;
                    entry.inlineDiffSkipped = false;
                    entry.lastInlineDiffHash = inlineDiffHash;
                  } else if (idSkipped) {
                    entry.inlineDiffMounted = false;
                    entry.inlineDiffSkipped = true;
                    entry.lastInlineDiffHash = inlineDiffHash;
                    if (idRes.status === 'skipped-non-host' && cdpMod.INLINE_DIFF_BINDING) {
                      await entry.session.send('Runtime.removeBinding', { name: cdpMod.INLINE_DIFF_BINDING }).catch(() => {});
                      entry.inlineDiffBindingAdded = false;
                    }
                  }
                }
              } else if (entry.inlineDiffScriptId || entry.inlineDiffMounted) {
                if (inlineDiffRemoveExpr) await entry.session.evaluate(inlineDiffRemoveExpr).catch(() => {});
                entry.inlineDiffMounted = false;
                entry.inlineDiffSkipped = false;
                entry.lastInlineDiffHash = '';
              }
              const rtProbe = await probeEntryDisabledChannels(entry, runtimeChannelItems, [
                ['periodicPicker', '__agPrismPeriodicPicker', periodicPickerEnabled || entry.periodicPickerScriptId || entry.periodicPickerMounted],
                ['mascot', '__agDualMascotRig', mascotEnabled || entry.mascotScriptId || entry.mascotMounted],
              ]);
              await evalOptionalOnEntry(entry, periodicPickerEnabled, periodicPickerExpr, periodicPickerRemoveExpression, 'periodicPickerScriptId', 'periodicPickerMounted', !periodicPickerEnabled && Boolean(rtProbe && (!rtProbe.ok || rtProbe.active.periodicPicker)));
              await evalOptionalOnEntry(entry, mascotEnabled, mascotExpr, mascotRemoveExpression, 'mascotScriptId', 'mascotMounted', !mascotEnabled && Boolean(rtProbe && (!rtProbe.ok || rtProbe.active.mascot)));
              if (runtimeChannelItems.length) await evalRuntimeChannelsOnEntry(entry, runtimeChannelItems, rtProbe);
            }
          }
          if (!(fast && fast.refreshed && fast.skippedStale)) {
            await Promise.all([
              syncCh1NewDocOnEntry(entry, ch1NewDocPlan),
              ...[
                ['omniScriptId', omniEnabled && omniExpr ? omniExpr : ''],
                ['sidebarScriptId', sidebarEnabled && sidebarExpr ? sidebarExpr : ''],
                ['hostI18nScriptId', hostI18nExpr && hostI18nEnabled ? hostI18nExpr : ''],
                ['thoughtScriptId', thoughtExpr && thoughtEnabled ? thoughtExpr : ''],
                ['periodicPickerScriptId', periodicPickerExpr && periodicPickerEnabled ? periodicPickerExpr : ''],
                ['mascotScriptId', mascotExpr && mascotEnabled ? mascotExpr : ''],
              ].map(([k, s]) => syncEntryNewDocScript(entry, k, s)),
              syncEntryNewDocScript(entry, 'inlineDiffScriptId', inlineDiffExpr || '').then((id) => { if (id) entry.lastInlineDiffHash = inlineDiffHash; }),
              runtimeChannelItems.length ? syncRuntimeChannelScriptsOnEntry(entry, runtimeChannelItems) : Promise.resolve(),
            ]);
          }
        } catch {}
      });
    };
  };
}

function createInjectOnceFactory({ cdpMod, periodicCacheOpts, log, shortTitle }) {
  const isThoughtEnabled = (cfg, checker = cdpMod.shouldEnableThought) => _isThoughtEnabledBase(cfg, checker);
  return async function injectOnce() {
    const port = cdpMod.readPort();
    if (!port) {
      throw new Error(`未找到调试端口文件，Antigravity 可能未运行: ${cdpMod.PORT_FILE}`);
    }
    let pages;
    try {
      pages = await cdpMod.listPages(port);
    } catch {
      throw new Error(`端口 ${port} 无响应：请确认 Antigravity 正在运行`);
    }
    const targets = pages.filter(cdpMod.isEligibleTarget);
    if (targets.length === 0) throw new Error('未找到 Antigravity 窗口页面');

    log(`[+] 调试端口 ${port}，发现 ${targets.length} 个窗口`);
    const cfgNow = typeof cdpMod.readConfig === 'function' ? cdpMod.readConfig() : {};
    const omniEnabled = cfgNow?.omniModule !== 'off';
    const sidebarEnabled = cfgNow?.sidebarStudio === 'on';
    const expr = cdpMod.buildInjectExpression();
    const omniExpr = omniEnabled && typeof cdpMod.buildOmniClientExpression === 'function' ? cdpMod.buildOmniClientExpression(null) : '';
    const sidebarExpr =
      sidebarEnabled && typeof cdpMod.buildSidebarStudioExpression === 'function'
        ? cdpMod.buildSidebarStudioExpression({ binding: cdpMod.SIDEBAR_BINDING })
        : '';
    const hostI18nExpr = typeof cdpMod.buildHostI18nExpression === 'function' ? cdpMod.buildHostI18nExpression() : '';
    const thoughtExpr =
      isThoughtEnabled(cfgNow) && typeof cdpMod.buildThoughtExpression === 'function'
        ? cdpMod.buildThoughtExpression(cfgNow)
        : '';
    const inlineDiffExpr = typeof cdpMod.buildInlineDiffInjectExpression === 'function' ? cdpMod.buildInlineDiffInjectExpression(cfgNow) : '';
    const periodicPickerEnabled =
      typeof cdpMod.shouldEnablePeriodicPicker === 'function' ? cdpMod.shouldEnablePeriodicPicker(cfgNow) : true;
    const periodicPickerExpr =
      periodicPickerEnabled && typeof cdpMod.buildPeriodicPickerExpression === 'function'
        ? cdpMod.buildPeriodicPickerExpression(cfgNow, periodicCacheOpts)
        : '';
    const settingsExpr =
      typeof cdpMod.buildSettingsChannelExpression === 'function'
        ? cdpMod.buildSettingsChannelExpression(cfgNow, periodicCacheOpts)
        : '';
    const mascotEnabled = typeof cdpMod.shouldEnableMascot === 'function' ? cdpMod.shouldEnableMascot(cfgNow) : cfgNow?.mascot !== 'off';
    const mascotExpr =
      mascotEnabled && typeof cdpMod.buildMascotChannelExpression === 'function'
        ? cdpMod.buildMascotChannelExpression(cfgNow, periodicCacheOpts)
        : '';

    await runWithConcurrency(targets, 8, async (page) => {
      let session = null;
      try {
        session = await cdpMod.CdpSession.connect(page.webSocketDebuggerUrl);
        const res = await session.evaluate(expr);
        const extraChecks = [];
        if (!mascotExpr && !mascotEnabled && cdpMod.MASCOT_REMOVE_EXPRESSION) extraChecks.push(['mascot', '__agDualMascotRig']);
        if (!periodicPickerExpr && !periodicPickerEnabled && cdpMod.PERIODIC_PICKER_REMOVE_EXPRESSION) extraChecks.push(['periodicPicker', '__agPrismPeriodicPicker']);
        const [probedActive] = await Promise.all([
          applyRuntimeChannelsOnce(session, cdpMod, cfgNow, periodicCacheOpts, extraChecks),
          ...[
            settingsExpr,
            mascotExpr,
            omniExpr,
            sidebarExpr,
            hostI18nExpr || cdpMod.HOST_I18N_REMOVE_EXPRESSION,
            thoughtExpr || cdpMod.THOUGHT_REMOVE_EXPRESSION,
            inlineDiffExpr,
            periodicPickerExpr,
          ]
            .filter(Boolean)
            .map((e) => session.evaluate(e).catch(() => {})),
        ]);
        const cleanups = [];
        if (!mascotExpr && !mascotEnabled && cdpMod.MASCOT_REMOVE_EXPRESSION && (!probedActive || probedActive.mascot)) {
          cleanups.push(session.evaluate(cdpMod.MASCOT_REMOVE_EXPRESSION).catch(() => {}));
        }
        if (!periodicPickerExpr && !periodicPickerEnabled && cdpMod.PERIODIC_PICKER_REMOVE_EXPRESSION && (!probedActive || probedActive.periodicPicker)) {
          cleanups.push(session.evaluate(cdpMod.PERIODIC_PICKER_REMOVE_EXPRESSION).catch(() => {}));
        }
        if (cleanups.length) await Promise.all(cleanups);
        log(`[✓] ${shortTitle(page)} (obsidian-prism ${res.version} · 状态: ${res.status})`);
      } catch (err) {
        log(`[!] 跳过异常窗口 ${shortTitle(page)}: ${err.message}`);
      } finally {
        if (session) session.close();
      }
    });
  };
}

module.exports = {
  FALLBACK_THOUGHT_REMOVE_EXPRESSION,
  FALLBACK_INLINE_DIFF_REMOVE_EXPRESSION,
  syncIsolatedHostI18nOnEntry,
  createFastConfigRefreshBroadcasterFactory,
  createInjectOnceFactory,
};
