// Obsidian Prism CLI watch mode: per-page channel application & Runtime.bindingCalled dispatch (L3 ESM)
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const broadcastHelpers = require('../cdp/inject-broadcast-helpers.cjs');
const { syncIsolatedHostI18nOnEntry } = require('../cdp/cli-fast-refresh.cjs');

const INLINE_DIFF_MAX_PAYLOAD_BYTES = 16384;
const INLINE_DIFF_MAX_URI_LENGTH = 2048;

export function isTrustedMainFrameContext(entry, executionContextId) {
  if (!entry || typeof executionContextId !== 'number') return false;
  if (!entry.hasFrameTree || !entry.mainFrameId || !entry.contextFrames || !entry.contextFrames.has(executionContextId)) {
    return false;
  }
  const meta = entry.contextFrames.get(executionContextId);
  if (!meta || !meta.isDefault || (meta.type && meta.type !== 'default')) return false;
  if (!meta.frameId || meta.frameId !== entry.mainFrameId) return false;
  return true;
}

export async function ensureSidebarBinding(cdpMod, session, entry, cfg = cdpMod.readConfig()) {
  if (!cdpMod.SIDEBAR_BINDING || !session || session.closed || !entry) return false;
  if (cfg?.sidebarStudio !== 'on') return false;
  if (entry.sidebarBindingAdded) return true;
  if (entry.sidebarBindingPending) return entry.sidebarBindingPending;
  const pending = session
    .send('Runtime.addBinding', { name: cdpMod.SIDEBAR_BINDING })
    .then(() => {
      entry.sidebarBindingAdded = true;
      return true;
    })
    .catch(() => false)
    .finally(() => {
      if (entry.sidebarBindingPending === pending) entry.sidebarBindingPending = null;
    });
  entry.sidebarBindingPending = pending;
  return pending;
}

export function createApplyEntry({ cdpMod, getCdpMod, state, periodicCacheOpts, ensurePartitionsBinding }) {
  const getCdp = typeof getCdpMod === 'function' ? getCdpMod : () => cdpMod;
  const {
    isReverseHostI18nOff: isLegacyHostI18nOff,
    isThoughtEnabledForConfig,
    resolveInlineDiffHash,
    buildRuntimeChannelBundleMap,
    probeEntryDisabledChannels,
    evalRuntimeChannelsOnEntry,
    clearAllEntryScripts,
    syncEntryNewDocScript,
    syncRuntimeChannelScriptsOnEntry,
  } = broadcastHelpers;

  return async function apply(entry) {
    const curCdp = getCdp();
    const rmPartBind = (...a) =>
      (typeof curCdp.removePartitionsBinding === 'function' ? curCdp.removePartitionsBinding(...a) : Promise.resolve());
    if (entry.scriptId) {
      await entry.session
        .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId })
        .catch(() => {});
      entry.scriptId = null;
    }
    const { identifier } = await entry.session.send('Page.addScriptToEvaluateOnNewDocument', {
      source: state.expr,
    });
    entry.scriptId = identifier;
    const res = await entry.session.evaluate(state.expr);
    entry.sidebarHostVerified = Boolean(res && res.status === 'ok');
    if (res && res.status === 'skipped-non-host') {
      await clearAllEntryScripts(entry, curCdp);
      if (entry.sidebarBindingAdded && curCdp.SIDEBAR_BINDING) {
        await entry.session.send('Runtime.removeBinding', { name: curCdp.SIDEBAR_BINDING }).catch(() => {});
        entry.sidebarBindingAdded = false;
      }
      if (curCdp.INLINE_DIFF_BINDING) {
        await entry.session.send('Runtime.removeBinding', { name: curCdp.INLINE_DIFF_BINDING }).catch(() => {});
        entry.inlineDiffBindingAdded = false;
      }
      await rmPartBind(entry.session, entry, curCdp.PARTITIONS_BINDING);
      entry.thoughtMounted = false;
      entry.inlineDiffMounted = false;
      entry.inlineDiffSkipped = true;
      entry.lastInlineDiffHash = '';
      return res;
    }

    const cfgNow = curCdp.readConfig();
    const omniEnabled = cfgNow?.omniModule !== 'off';
    const sidebarEnabled = cfgNow?.sidebarStudio === 'on';
    await syncEntryNewDocScript(entry, 'omniScriptId', omniEnabled && state.omniExpr ? state.omniExpr : '');
    if (omniEnabled && state.omniExpr) await entry.session.evaluate(state.omniExpr).catch(() => {});

    await ensureSidebarBinding(curCdp, entry.session, entry, cfgNow);
    await syncEntryNewDocScript(entry, 'sidebarScriptId', sidebarEnabled && state.sidebarExpr ? state.sidebarExpr : '');
    if (sidebarEnabled && state.sidebarExpr) await entry.session.evaluate(state.sidebarExpr).catch(() => {});

    const hostI18nOffNow = isLegacyHostI18nOff(cfgNow);
    if (hostI18nOffNow) await syncIsolatedHostI18nOnEntry(curCdp, entry, true);
    const hadHostI18n = Boolean(entry.hostI18nScriptId || entry.hostI18nMounted);
    const hostI18nEnabledNow =
      typeof curCdp.shouldEnableHostI18n === 'function' ? curCdp.shouldEnableHostI18n(cfgNow) : Boolean(state.hostI18nExpr);
    await syncEntryNewDocScript(entry, 'hostI18nScriptId', state.hostI18nExpr && hostI18nEnabledNow ? state.hostI18nExpr : '');
    if (state.hostI18nExpr && hostI18nEnabledNow) {
      const hiRes = await entry.session.evaluate(state.hostI18nExpr).catch(() => null);
      if (hiRes && hiRes.ok) entry.hostI18nMounted = true;
    } else if (!hostI18nEnabledNow && hadHostI18n) {
      if (curCdp.HOST_I18N_REMOVE_EXPRESSION) await entry.session.evaluate(curCdp.HOST_I18N_REMOVE_EXPRESSION).catch(() => {});
      entry.hostI18nMounted = false;
    }
    if (!hostI18nOffNow && entry.isolatedHostI18nPaused) await syncIsolatedHostI18nOnEntry(curCdp, entry, false);

    const hadThought = Boolean(entry.thoughtScriptId || entry.thoughtMounted);
    const thoughtEnabledNow = isThoughtEnabledForConfig(curCdp.readConfig(), state.activeShouldEnableThought);
    await syncEntryNewDocScript(entry, 'thoughtScriptId', state.thoughtExpr && thoughtEnabledNow ? state.thoughtExpr : '');
    if (state.thoughtExpr && thoughtEnabledNow) {
      const thRes = await entry.session.evaluate(state.thoughtExpr).catch(() => null);
      entry.thoughtMounted = Boolean(thRes && thRes.ok);
    } else {
      if (hadThought && state.activeThoughtRemoveExpression) {
        await entry.session.evaluate(state.activeThoughtRemoveExpression).catch(() => {});
      }
      entry.thoughtMounted = false;
    }

    const hadInlineDiff = Boolean(entry.inlineDiffScriptId || entry.inlineDiffMounted);
    await syncEntryNewDocScript(entry, 'inlineDiffScriptId', state.inlineDiffExpr || '');
    if (state.inlineDiffExpr) {
      if (curCdp.INLINE_DIFF_BINDING) {
        await entry.session.send('Runtime.addBinding', { name: curCdp.INLINE_DIFF_BINDING }).catch(() => {});
        entry.inlineDiffBindingAdded = true;
      }
      const idRes = await entry.session.evaluate(state.inlineDiffExpr).catch(() => null);
      const idHash = resolveInlineDiffHash(state.inlineDiffExpr);
      const idSkipped = Boolean(idRes && typeof idRes.status === 'string' && idRes.status.startsWith('skipped-'));
      if (idRes && idRes.ok) {
        entry.inlineDiffMounted = true;
        entry.inlineDiffSkipped = false;
        entry.lastInlineDiffHash = idHash;
      } else if (idSkipped) {
        entry.inlineDiffMounted = false;
        entry.inlineDiffSkipped = true;
        entry.lastInlineDiffHash = idHash;
        if (idRes.status === 'skipped-non-host' && curCdp.INLINE_DIFF_BINDING) {
          await entry.session.send('Runtime.removeBinding', { name: curCdp.INLINE_DIFF_BINDING }).catch(() => {});
          entry.inlineDiffBindingAdded = false;
        }
      } else {
        entry.inlineDiffMounted = false;
        entry.inlineDiffSkipped = false;
        entry.lastInlineDiffHash = '';
      }
    } else {
      if (hadInlineDiff && state.activeInlineDiffRemoveExpression) {
        await entry.session.evaluate(state.activeInlineDiffRemoveExpression).catch(() => {});
      }
      entry.inlineDiffMounted = false;
      entry.inlineDiffSkipped = false;
      entry.lastInlineDiffHash = '';
    }

    const hadPeriodicPicker = Boolean(entry.periodicPickerScriptId || entry.periodicPickerMounted);
    const ppEnabledNow = typeof curCdp.shouldEnablePeriodicPicker === 'function' && curCdp.shouldEnablePeriodicPicker(cfgNow);
    const hadMascot = Boolean(entry.mascotScriptId || entry.mascotMounted);
    const mascotEnabledNow = typeof curCdp.shouldEnableMascot === 'function' ? curCdp.shouldEnableMascot(cfgNow) : cfgNow?.mascot !== 'off';
    const mascotExprNow =
      mascotEnabledNow && typeof curCdp.buildMascotChannelExpression === 'function'
        ? curCdp.buildMascotChannelExpression(cfgNow, periodicCacheOpts)
        : '';
    await ensurePartitionsBinding(entry.session, entry, cfgNow);
    const rtItems = buildRuntimeChannelBundleMap(state.activeRuntimeCdp, cfgNow, periodicCacheOpts);
    const rtProbe = await probeEntryDisabledChannels(entry, rtItems, [
      ['periodicPicker', '__agPrismPeriodicPicker', ppEnabledNow || hadPeriodicPicker],
      ['mascot', '__agDualMascotRig', mascotEnabledNow || hadMascot],
    ]);

    await syncEntryNewDocScript(entry, 'periodicPickerScriptId', state.periodicPickerExpr || '');
    if (state.periodicPickerExpr) {
      const ppEvalRes = await entry.session.evaluate(state.periodicPickerExpr).catch(() => null);
      if (ppEvalRes && ppEvalRes.ok) entry.periodicPickerMounted = true;
    } else if (!ppEnabledNow && (hadPeriodicPicker || (rtProbe && (!rtProbe.ok || rtProbe.active.periodicPicker))) && curCdp.PERIODIC_PICKER_REMOVE_EXPRESSION) {
      const rmPp = await entry.session.evaluate(curCdp.PERIODIC_PICKER_REMOVE_EXPRESSION).catch(() => null);
      if (rmPp) entry.periodicPickerMounted = false;
    } else if (!state.periodicPickerExpr && hadPeriodicPicker) {
      entry.periodicPickerMounted = false;
    }

    await syncEntryNewDocScript(entry, 'mascotScriptId', mascotExprNow || '');
    if (mascotExprNow) {
      const mEval = await entry.session.evaluate(mascotExprNow).catch(() => null);
      if (mEval && mEval.ok) entry.mascotMounted = true;
    } else if (!mascotEnabledNow && (hadMascot || (rtProbe && (!rtProbe.ok || rtProbe.active.mascot))) && curCdp.MASCOT_REMOVE_EXPRESSION) {
      const rmMc = await entry.session.evaluate(curCdp.MASCOT_REMOVE_EXPRESSION).catch(() => null);
      if (rmMc) entry.mascotMounted = false;
    }
    await syncRuntimeChannelScriptsOnEntry(entry, rtItems);
    await evalRuntimeChannelsOnEntry(entry, rtItems, rtProbe);
    return res;
  };
}

export function createBindingCallHandler({
  cdpMod,
  getCdpMod,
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
  broadcastFastConfigRefresh,
  log,
}) {
  const getCdp = typeof getCdpMod === 'function' ? getCdpMod : () => cdpMod;
  const { serializeJsonForEval } = broadcastHelpers;
  const handlePartitionsBindingCall = (...a) => {
    const curCdp = getCdp();
    return typeof curCdp.handlePartitionsBindingCall === 'function'
      ? curCdp.handlePartitionsBindingCall(...a)
      : Promise.resolve(false);
  };

  const resolveChannelRpc = (bridgeName, legacyName, reqId, result, executionContextId) => {
    const resolveExpr = `(() => { const r = ${formatJsonArgForEval(result)}; const b = window.${bridgeName}; if (b && typeof b.resolve === 'function') b.resolve(${reqId}, r); if (typeof window.${legacyName} === 'function' && (!b || window.${legacyName} !== b.resolve)) window.${legacyName}(${reqId}, r); })()`;
    const evalParams = { expression: resolveExpr, returnByValue: true };
    if (executionContextId) evalParams.contextId = executionContextId;
    return session.send('Runtime.evaluate', evalParams).catch(() => {});
  };

  async function handleOmni(payload, executionContextId) {
    if (typeof payload !== 'string' || payload.length > 65536) return;
    let parsed;
    try { parsed = JSON.parse(payload); } catch { return; }
    const reqId = parsed && Number.isSafeInteger(parsed.id) ? parsed.id : null;
    if (reqId === null) return;
    const action = typeof parsed.action === 'string' ? parsed.action : '';
    const mergedParams = {
      ...parsed,
      ...(parsed.params && typeof parsed.params === 'object' ? parsed.params : {}),
      ...(parsed.input && typeof parsed.input === 'object' ? parsed.input : {}),
      ...(parsed.payload && typeof parsed.payload === 'object' ? parsed.payload : {}),
    };
    let result;
    try {
      result = await omniServer.handleRpcAction(action, mergedParams);
    } catch (err) {
      result = { ok: false, error: sanitizeSecretText(err && err.message ? err.message : err) };
    }
    if (!session.closed) {
      await resolveChannelRpc('__agPrismOmniBridge', '__agPrismOmniResolve', Number(reqId) | 0, result, executionContextId);
    }
  }

  async function handleSidebar(payload, executionContextId) {
    const context = entry.contextFrames?.get(executionContextId);
    const isCurrentHost = () =>
      !session.closed &&
      entry.sidebarHostVerified === true &&
      context?.isDefault === true &&
      context.type === 'default' &&
      Boolean(entry.mainFrameId) &&
      context.frameId === entry.mainFrameId &&
      entry.contextFrames.get(executionContextId) === context;
    const MAX_RPC_BYTES = 131072;
    const MAX_SPARK_IMPORT_BYTES = 12 * 1024 * 1024;
    const payloadBytes = typeof payload === 'string' ? Buffer.byteLength(payload, 'utf8') : Infinity;
    if (!isCurrentHost() || typeof payload !== 'string' || payloadBytes > MAX_SPARK_IMPORT_BYTES) return;
    let parsed;
    try { parsed = JSON.parse(payload); } catch { return; }
    const reqId = parsed && Number.isSafeInteger(parsed.id) && parsed.id >= 1 ? parsed.id : null;
    if (reqId === null) return;
    if (parsed.action !== 'import-spark-file' && payloadBytes > MAX_RPC_BYTES) return;
    const { id: _transportId, input: _transportCopy, ...request } = parsed;
    let result;
    if (getCdp().readConfig()?.sidebarStudio !== 'on') {
      result = { ok: false, error: 'Chat Beta is disabled' };
    } else {
      try {
        if (!sidebarService) {
          result = { ok: false, error: { code: 'CAPABILITY_UNAVAILABLE', message: 'SidebarStudioService unavailable', retryable: true } };
        } else if (typeof sidebarService.handleRpc === 'function') {
          result = await sidebarService.handleRpc(request);
        } else {
          result = { ok: false, error: { code: 'CAPABILITY_UNAVAILABLE', message: 'SidebarStudioService missing v2 handleRpc' } };
        }
      } catch {
        result = { ok: false, error: { code: 'CAPABILITY_UNAVAILABLE', message: 'Sidebar Studio service unavailable', retryable: true } };
      }
    }
    if (isCurrentHost()) {
      await resolveChannelRpc('__agPrismSidebarBridge', '__agPrismSidebarResolve', reqId, result, executionContextId);
    }
  }

  async function handleInlineDiff(payload, executionContextId) {
    const context = typeof executionContextId === 'number' ? entry.contextFrames?.get(executionContextId) : undefined;
    const expectedDocGen = entry.docGen;
    const isCurrentContext = () =>
      !session.closed &&
      entry.sidebarHostVerified === true &&
      isTrustedMainFrameContext(entry, executionContextId) &&
      Boolean(context) &&
      entry.contextFrames.get(executionContextId) === context &&
      entry.docGen === expectedDocGen &&
      context.docGen === entry.docGen;
    if (!isCurrentContext() || typeof payload !== 'string') return;
    if (payload.length > INLINE_DIFF_MAX_PAYLOAD_BYTES || Buffer.byteLength(payload, 'utf8') > INLINE_DIFF_MAX_PAYLOAD_BYTES) return;
    let parsed;
    try { parsed = JSON.parse(payload); } catch { return; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    if (!Number.isSafeInteger(parsed.id) || parsed.id < 0 || parsed.action !== 'readInlineDiff') return;
    if (typeof parsed.uri !== 'string' || parsed.uri.length > INLINE_DIFF_MAX_URI_LENGTH) return;
    const reqId = serializeJsonForEval(Math.trunc(Number(parsed.id)));
    const hints =
      parsed.hints && typeof parsed.hints === 'object' && !Array.isArray(parsed.hints)
        ? {
            additions: Number.isSafeInteger(parsed.hints.additions) && parsed.hints.additions >= 0 ? parsed.hints.additions : 0,
            deletions: Number.isSafeInteger(parsed.hints.deletions) && parsed.hints.deletions >= 0 ? parsed.hints.deletions : 0,
          }
        : undefined;
    let resp;
    try {
      const reader = await loadReadSafeInlineDiff();
      resp = reader ? await reader(parsed.uri, hints ? { hints } : {}) : { ok: false, error: 'unavailable' };
    } catch {
      resp = { ok: false, error: 'internal_error' };
    }
    if (isCurrentContext()) {
      const resolveExpr = `window.__agPrismInlineDiffResolve?.(${reqId}, ${formatJsonArgForEval(resp)})`;
      await session.send('Runtime.evaluate', { expression: resolveExpr, contextId: executionContextId, returnByValue: true }).catch(() => {});
    }
  }

  async function handleSetting(payload, executionContextId) {
    try {
      const curCdp = getCdp();
      const parsed = JSON.parse(payload);
      if (parsed && parsed.action === 'request-settings-panel') {
        if (typeof curCdp.buildSettingsChannelExpression === 'function') {
          const sExpr = curCdp.buildSettingsChannelExpression(null, periodicCacheOpts);
          if (sExpr) {
            const evalParams = { expression: sExpr, returnByValue: true };
            if (typeof executionContextId === 'number' && executionContextId > 0) evalParams.contextId = executionContextId;
            await entry.session.send('Runtime.evaluate', evalParams).catch(() => {});
          }
        }
        return;
      }
      let changed = false;
      if (parsed && parsed.action === 'patch-batch' && parsed.entries && typeof parsed.entries === 'object') {
        state.selfConfigWriteUntil = Date.now() + 650;
        if (updateConfigBatch(parsed.entries)) {
          changed = true;
          log(`[⚙] 批量设置已保存: ${Object.keys(parsed.entries).join(', ')}`);
        }
      } else if (parsed) {
        state.selfConfigWriteUntil = Date.now() + 650;
        if (updateConfigSetting(parsed.key, parsed.value)) {
          changed = true;
          log(`[⚙] 设置已保存: ${parsed.key} = ${JSON.stringify(parsed.value)}`);
        }
      }
      if (changed) {
        if (parsed && Number.isSafeInteger(parsed.clientEpoch) && parsed.clientEpoch > 0) {
          entry.pendingAckEpoch = parsed.clientEpoch;
        }
        await broadcastFastConfigRefresh();
      }
    } catch {}
  }

  return async function onBindingCalled({ name, payload, executionContextId }) {
    if (!isTrustedMainFrameContext(entry, executionContextId)) return;
    const curCdp = getCdp();
    if (name === curCdp.OMNI_BINDING && omniServer) return handleOmni(payload, executionContextId);
    if (name === curCdp.SIDEBAR_BINDING) return handleSidebar(payload, executionContextId);
    if (name === curCdp.INLINE_DIFF_BINDING) return handleInlineDiff(payload, executionContextId);
    if (curCdp.PARTITIONS_BINDING && name === curCdp.PARTITIONS_BINDING) {
      await handlePartitionsBindingCall({
        session,
        entry,
        payload,
        executionContextId,
        attached,
        isTrustedMainFrameContext,
        readConfig: curCdp.readConfig,
        readProjectPartitionsData: curCdp.readProjectPartitionsData,
        writeProjectPartitionsData: curCdp.writeProjectPartitionsData,
      });
      return;
    }
    if (name === curCdp.SETTING_BINDING || name === curCdp.LEGACY_SETTING_BINDING) {
      await handleSetting(payload, executionContextId);
    }
  };
}
