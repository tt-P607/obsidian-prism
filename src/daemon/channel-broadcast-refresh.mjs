// Obsidian Prism 配置广播收敛主流程（从 channel-sync-engine.mjs 独立解耦，单向依赖 channel-sync-primitives.mjs）
import { resetAllChannelCircuits, recordChannelOff } from './session-fsm.mjs';
import { syncMediaOriginBinding } from './media-origin-rpc.mjs';
import { buildSidebarCleanupExpression } from './channel-coordinator.mjs';
import { dismissStorageGuardBanners } from './storage-guard-coordinator.mjs';
import {
  syncBundleForConfigRefresh,
  evalFireAndForgetSafe,
  evalChannelExpressionSafe,
} from './channel-refresh-fastpath.mjs';
import {
  BINDING_BY_CHANNEL,
  BINDING_MANAGED_SET,
  PERSISTENT_SPECS,
  isAlwaysOnTrackable,
  isReverseHostI18nOff,
  isPersistentChannelEnabled,
  resetEntryChannelState,
  ensureChannelBinding,
  buildEffectiveCleanupExpr,
  removeChannelBinding,
  buildCh1NewDocPlan,
  syncCh1NewDocScripts,
  syncPersistentNewDocScript,
  recordPersistentEvalOutcome,
} from './channel-sync-primitives.mjs';

function collectActiveEntriesAndAcks(orch) {
  const activeItems = [...orch.sessionRegistry.sessions.values()].filter((item) => item && !item.session.closed);
  const perEntryAck = new Map();
  for (const item of activeItems) {
    resetAllChannelCircuits(item);
    const entryAck = Number.isSafeInteger(item.pendingAckEpoch) && item.pendingAckEpoch > 0 ? item.pendingAckEpoch : 0;
    item.pendingAckEpoch = 0;
    perEntryAck.set(item, entryAck);
  }
  const restoreAllAcks = () => {
    for (const [item, ack] of perEntryAck.entries()) {
      if (ack > 0) item.pendingAckEpoch = Math.max(Number(item.pendingAckEpoch || 0), ack);
    }
  };
  return { activeItems, perEntryAck, restoreAllAcks };
}

async function syncBroadcastServices(orch, snapSeq, restoreAllAcks) {
  const isPreempted = () => {
    if (orch._configSeq === snapSeq) return false;
    restoreAllAcks();
    orch._broadcastPending = true;
    return true;
  };
  const cdpPre = orch.getCdp();
  const preCfg = typeof cdpPre?.readConfig === 'function' ? cdpPre.readConfig() : {};
  await orch.services.syncOptionalServices(preCfg || {});
  if (isPreempted()) return { preempted: true, preCfg };

  if (orch.isChannelEnabled(orch.getRegisteredChannel('omni'), preCfg)) {
    await orch.ensureOmniServer().catch(() => null);
    if (isPreempted()) return { preempted: true, preCfg };
  } else if (orch.services.omniServer) {
    orch.setChannelExpr('omni', '');
    await orch.services.stopOmniServer();
    if (isPreempted()) return { preempted: true, preCfg };
  }

  if (preCfg?.sidebarStudio === 'on') {
    await orch.ensureSidebarService().catch(() => null);
    if (isPreempted()) return { preempted: true, preCfg };
  }
  return { preempted: false, preCfg };
}

function buildBroadcastRefreshSnapshot(orch, preCfg) {
  const cdpForEpoch = orch.getCdp();
  const useBroadcastStatEpoch =
    typeof cdpForEpoch?.beginStatEpoch === 'function' && typeof cdpForEpoch?.endStatEpoch === 'function';
  if (useBroadcastStatEpoch) cdpForEpoch.beginStatEpoch();
  try {
    const { currentCfg } = syncBundleForConfigRefresh(orch, preCfg, PERSISTENT_SPECS, isPersistentChannelEnabled);
    const cdp = orch.getCdp();
    const injectSnap = orch.injectExpr;
    orch._configFingerprintTracker?.recordApplied(currentCfg);
    if (currentCfg?.telemetryModule === 'off') orch.onTelemetryDisabled?.();
    orch.onConfigRefreshed?.(currentCfg);

    const channelSnaps = PERSISTENT_SPECS.map((spec) => {
      const id = spec.id;
      const enabled = isPersistentChannelEnabled(orch, spec, currentCfg);
      let snap = orch.getChannelExpr(id);
      if (enabled && !snap && (id !== 'omni' || orch.services?.omniServer)) {
        snap = orch.buildChannelExpr(spec, currentCfg);
      }
      const hash = snap ? orch.getChannelExprHash(spec, snap) : '';
      const sig = enabled ? (id === 'omni' ? snap : orch.getChannelCfgSig(spec, currentCfg, snap)) : '';
      return { spec, enabled: spec.tracksSkippedNonHost ? Boolean(enabled && snap) : enabled, snap, hash, sig };
    });

    const canFastRefresh = typeof cdp?.buildConfigRefreshExpression === 'function';
    const baseRefreshExpr = canFastRefresh ? cdp.buildConfigRefreshExpression() : null;
    const ch1NewDocPlan = buildCh1NewDocPlan(cdp, injectSnap);
    return { currentCfg, cdp, injectSnap, channelSnaps, canFastRefresh, baseRefreshExpr, ch1NewDocPlan };
  } finally {
    if (useBroadcastStatEpoch) cdpForEpoch.endStatEpoch();
  }
}

async function syncGlobalBroadcastState(orch, currentCfg, activeItems) {
  const storageGuardOffNow = currentCfg?.storageGuard === 'off' || currentCfg?.storageGuard === false;
  if (storageGuardOffNow) {
    if (orch._deps?.updateStorageSubsystem) {
      orch._deps.updateStorageSubsystem._storageGuardEpoch =
        Number(orch._deps.updateStorageSubsystem._storageGuardEpoch || 0) + 1;
    }
    if (!orch._storageGuardDismissedOnOff) {
      orch._storageGuardDismissedOnOff = true;
      await dismissStorageGuardBanners(activeItems);
    }
  } else {
    orch._storageGuardDismissedOnOff = false;
  }
  await orch.swarmManager.syncSwarmSessionsForConfig(currentCfg).catch(() => {});
}

async function applyCh1ConfigToEntry(entry, { cdp, injectSnap, canFastRefresh, baseRefreshExpr, entryAck, abortIfStale }) {
  const refreshExpr =
    canFastRefresh && entryAck > 0 ? cdp.buildConfigRefreshExpression(null, { __ackEpoch: entryAck }) : baseRefreshExpr;
  let refreshedFast = false;
  let skippedStale = false;
  if (refreshExpr) {
    if (abortIfStale()) return { aborted: true, refreshedFast, skippedStale };
    const fastRes = await entry.session.evaluate(refreshExpr).catch(() => null);
    if (fastRes && fastRes.refreshed) {
      refreshedFast = true;
      skippedStale = Boolean(fastRes.skippedStale);
      if (skippedStale) entry._configConvergenceDirty = true;
    }
  }
  if (abortIfStale()) return { aborted: true, refreshedFast, skippedStale };
  if (!refreshedFast && !entry.session.closed) {
    const mk = '"__fromFile":true';
    const idx = entryAck > 0 && typeof injectSnap === 'string' ? injectSnap.lastIndexOf(mk) : -1;
    const expr = idx >= 0 ? `${injectSnap.slice(0, idx)}"__ackEpoch":${entryAck},${injectSnap.slice(idx)}` : injectSnap;
    const injRes = await entry.session.evaluate(expr).catch(() => null);
    if (entryAck > 0 && (!injRes || injRes.status === 'deferred' || idx < 0)) {
      entry.pendingAckEpoch = Math.max(Number(entry.pendingAckEpoch || 0), entryAck);
    }
  }
  return { aborted: false, refreshedFast, skippedStale };
}

async function applySidebarChannelToEntry(orch, entry, cs, { forceFullConvergence, refreshedFast, skippedStale, hadBefore }) {
  const { spec, enabled, snap, hash, sig } = cs;
  const sidebarChanged = Boolean(
    enabled &&
      snap &&
      (forceFullConvergence || !refreshedFast || entry.lastSidebarSig !== sig || !entry.sidebarScriptId || !entry.sidebarMounted)
  );
  if (enabled) {
    if (!skippedStale && !entry.session.closed && sidebarChanged) {
      await ensureChannelBinding(orch, entry, 'sidebar');
      if (snap && !entry.session.closed) {
        const sbRes = await evalChannelExpressionSafe(entry.session, snap, 0);
        await recordPersistentEvalOutcome(orch, entry, spec, sbRes, {
          chHash: hash,
          chSig: sig,
          scriptId: entry.sidebarScriptId,
          stage: 'broadcast',
        });
      }
    }
    return;
  }
  if (!skippedStale) {
    await removeChannelBinding(orch, entry, 'sidebar');
    if (hadBefore && !entry.session.closed) {
      await evalFireAndForgetSafe(entry.session, buildSidebarCleanupExpression(true), 0);
    }
    entry.sidebarMounted = false;
    entry.lastSidebarSig = entry.lastSidebarScriptSig = '';
    recordChannelOff(entry, 'sidebar');
  }
}

async function applyHostI18nChannelToEntry(
  orch,
  entry,
  cs,
  { forceFullConvergence, refreshedFast, skippedStale, hadBefore, hostI18nOffNow, isoPauseRes }
) {
  if (entry.nativeHostI18nActive) return;
  const { spec, enabled, snap, hash, sig } = cs;
  const skippedSameSig = Boolean(entry.hostI18nSkippedByLiveCfg && entry.lastHostI18nSig === sig);
  const changed = Boolean(
    enabled &&
      snap &&
      !skippedSameSig &&
      (forceFullConvergence || entry.lastHostI18nSig !== sig || !entry.hostI18nScriptId || !entry.hostI18nMounted)
  );
  if (enabled && snap) {
    let evaluatedFresh = false;
    if (!skippedStale && !entry.session.closed && (!refreshedFast || changed)) {
      const evalRes = await evalChannelExpressionSafe(entry.session, snap, 0);
      evaluatedFresh = Boolean(evalRes && evalRes.ok && !evalRes.skippedByLiveCfg && !evalRes.reused);
      await recordPersistentEvalOutcome(orch, entry, spec, evalRes, {
        chHash: hash,
        chSig: sig,
        scriptId: entry.hostI18nScriptId,
        stage: 'broadcast',
      });
    }
    if (hostI18nOffNow && isoPauseRes && isoPauseRes.newlyPaused && !evaluatedFresh && !skippedStale && !entry.session.closed) {
      await orch.swarmManager.forceMainWorldHostI18nOffRescan(entry);
    }
  } else if (!enabled && hadBefore && !skippedStale && !entry.session.closed) {
    await evalFireAndForgetSafe(entry.session, buildEffectiveCleanupExpr(orch, spec), 0);
    resetEntryChannelState(entry, spec, false);
  }
  if (!hostI18nOffNow && entry.isolatedHostI18nPaused && !skippedStale && !entry.session.closed) {
    await orch.swarmManager.syncIsolatedHostI18n(entry, false);
  }
}

async function applyStandardChannelToEntry(
  orch,
  entry,
  cs,
  { currentCfg, forceFullConvergence, refreshedFast, skippedStale, hadBefore }
) {
  const { spec, enabled, snap, hash, sig } = cs;
  const id = spec.id;
  const f = spec.fields;
  const isSkipped = Boolean(spec.tracksSkippedNonHost && f.skippedField && entry[f.skippedField]);
  const changed = Boolean(
    enabled &&
      snap &&
      !isSkipped &&
      (forceFullConvergence ||
        (f.sigField && entry[f.sigField] !== sig) ||
        (f.scriptField && !entry[f.scriptField]) ||
        (f.mountedField && !entry[f.mountedField]))
  );
  if (enabled && snap) {
    if (!skippedStale && !entry.session.closed && !isSkipped && (!refreshedFast || changed)) {
      if (id === 'periodicPicker' && entry.lastPeriodicPickerSig && entry.lastPeriodicPickerSig !== sig) {
        const prevMode = String(entry.lastPeriodicPickerSig).split(':')[0];
        const nextMode = String(sig || '').split(':')[0];
        if ((prevMode && nextMode && prevMode !== nextMode) || (nextMode === 'keyboard3d' && entry.periodicPickerFullDelivered)) {
          await evalFireAndForgetSafe(entry.session, buildEffectiveCleanupExpr(orch, spec), 0);
          entry.periodicPickerFullDelivered = false;
        }
      }
      if (BINDING_BY_CHANNEL[id]) await ensureChannelBinding(orch, entry, id);
      const evalRes = await evalChannelExpressionSafe(entry.session, snap, 0);
      await recordPersistentEvalOutcome(orch, entry, spec, evalRes, {
        chHash: hash,
        chSig: sig,
        scriptId: entry[f.scriptField],
        stage: 'broadcast',
      });
    }
    return;
  }
  const shouldTeardown =
    !enabled &&
    (hadBefore || (!isAlwaysOnTrackable(spec) && id !== 'omni' && !orch.isChannelEnabled(spec, currentCfg))) &&
    !skippedStale &&
    !entry.session.closed;
  if (shouldTeardown) {
    if (BINDING_MANAGED_SET.has(id)) await removeChannelBinding(orch, entry, id);
    if (hadBefore) await evalFireAndForgetSafe(entry.session, buildEffectiveCleanupExpr(orch, spec), 0);
    resetEntryChannelState(entry, spec, false);
  }
}

function syncAllEntryNewDocScripts(entry, injectSnap, ch1NewDocPlan, channelSnaps) {
  return Promise.all([
    syncCh1NewDocScripts(entry, injectSnap, ch1NewDocPlan),
    ...channelSnaps.map((cs) => {
      const f = cs.spec.fields;
      if (!f.scriptField || (cs.enabled && !cs.snap)) return Promise.resolve();
      if (cs.spec.id === 'sidebar') {
        return syncPersistentNewDocScript(
          entry,
          Boolean(cs.enabled && cs.snap),
          cs.snap,
          'sidebarScriptId',
          'lastSidebarScriptSig',
          cs.sig
        );
      }
      return syncPersistentNewDocScript(
        entry,
        Boolean(cs.enabled && cs.snap),
        cs.snap,
        f.scriptField,
        f.scriptSigField,
        cs.spec.id === 'wallpaper' && cs.hash ? cs.hash : cs.sig
      );
    }),
  ]);
}

function convergeEntryForBroadcast(orch, entry, { snapSeq, entryAck, snapshot }) {
  const { currentCfg, cdp, injectSnap, channelSnaps, canFastRefresh, baseRefreshExpr, ch1NewDocPlan } = snapshot;
  return orch.sessionRegistry.runExclusive(entry, async () => {
    if (!entry || entry.session.closed) return;
    const forceFullConvergence = Boolean(entry._configConvergenceDirty);
    const abortIfStale = () => {
      if (orch._configSeq !== snapSeq) {
        if (entryAck > 0) entry.pendingAckEpoch = Math.max(Number(entry.pendingAckEpoch || 0), entryAck);
        entry._configConvergenceDirty = true;
        orch._broadcastPending = true;
        return true;
      }
      return entry.session.closed;
    };
    if (abortIfStale()) return;

    const hostI18nOffNow = !entry.nativeHostI18nActive && isReverseHostI18nOff(currentCfg);
    let isoPauseRes = null;
    if (hostI18nOffNow && !entry.session.closed) {
      isoPauseRes = await orch.swarmManager.syncIsolatedHostI18n(entry, true);
    }
    if (abortIfStale()) return;

    await syncMediaOriginBinding(entry, currentCfg?.originalMediaPaths === true);
    const ch1Res = await applyCh1ConfigToEntry(entry, {
      cdp,
      injectSnap,
      canFastRefresh,
      baseRefreshExpr,
      entryAck,
      abortIfStale,
    });
    if (ch1Res.aborted) return;

    const { refreshedFast, skippedStale } = ch1Res;
    for (const cs of channelSnaps) {
      if (abortIfStale()) return;
      const { spec } = cs;
      const f = spec.fields;
      const hadBefore = Boolean(
        (f.scriptField && entry[f.scriptField]) ||
          (f.mountedField && entry[f.mountedField]) ||
          (spec.id === 'omni' && entry.lastOmniExpr) ||
          (spec.id === 'sidebar' && entry.sidebarBindingAdded)
      );
      if (spec.id === 'sidebar') {
        await applySidebarChannelToEntry(orch, entry, cs, { forceFullConvergence, refreshedFast, skippedStale, hadBefore });
      } else if (spec.id === 'hostI18n') {
        await applyHostI18nChannelToEntry(orch, entry, cs, {
          forceFullConvergence,
          refreshedFast,
          skippedStale,
          hadBefore,
          hostI18nOffNow,
          isoPauseRes,
        });
      } else {
        await applyStandardChannelToEntry(orch, entry, cs, {
          currentCfg,
          forceFullConvergence,
          refreshedFast,
          skippedStale,
          hadBefore,
        });
      }
    }

    if (orch._broadcastPending || orch._configSeq !== snapSeq || entry.session.closed) {
      entry._configConvergenceDirty = true;
      orch._broadcastPending = true;
      return;
    }

    await syncAllEntryNewDocScripts(entry, injectSnap, ch1NewDocPlan, channelSnaps);
    entry._configConvergenceDirty = Boolean(skippedStale);
    if (!skippedStale) entry.appliedConfigSeq = snapSeq;
  });
}

export async function runBroadcastConfigRefresh(orch) {
  orch._broadcastPending = true;
  if (orch._broadcastRunning) {
    return new Promise((resolve) => { orch._broadcastWaiters.push(resolve); });
  }

  orch._broadcastRunning = true;
  try {
    while (orch._broadcastPending) {
      orch._broadcastPending = false;
      const snapSeq = orch._configSeq;
      const { activeItems, perEntryAck, restoreAllAcks } = collectActiveEntriesAndAcks(orch);
      const svcRes = await syncBroadcastServices(orch, snapSeq, restoreAllAcks);
      if (svcRes.preempted) continue;

      const snapshot = buildBroadcastRefreshSnapshot(orch, svcRes.preCfg);
      await syncGlobalBroadcastState(orch, snapshot.currentCfg, activeItems);
      if (activeItems.length === 0) continue;

      await Promise.allSettled(
        activeItems.map((entry) =>
          convergeEntryForBroadcast(orch, entry, {
            snapSeq,
            entryAck: perEntryAck.get(entry) || 0,
            snapshot,
          })
        )
      );
    }
  } finally {
    orch._broadcastRunning = false;
    const waiters = orch._broadcastWaiters.splice(0);
    for (const resolve of waiters) try { resolve(); } catch {}
  }
}
