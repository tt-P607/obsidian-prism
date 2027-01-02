// Obsidian Prism 遥测批量 Rollup 分段步骤函数（无原型 Mixin，由 telemetry-service.mjs 调度）
import { isEphemeralFork, resolveForkBase, sliceOwnGeneratorMetadata } from '../../vendor/pulse-dashboard/sidecars/panel/ephemeral-fork.mjs';
import { GUID_RE } from './constants.mjs';
import {
  sanitizeUsageRecord,
  hasRealUsageRecord,
  HEAVY_TRAJECTORY_DB_BYTES,
  isHeavyTrajectory,
  markHeavyTrajectory,
} from './telemetry-scope.mjs';
import { getUsageDiskCacheScope, putUsageDiskCache } from './telemetry-cache.mjs';
import { reconcileLocalTranscriptUsage } from './telemetry-transcript-reconcile.mjs';
import {
  recordDiscoveredSubagents,
  toSummarySec,
  resolveParentRefWorkspace,
  applyRecordMeta,
  buildRollupSummaryStub,
  resolveLocalTranscriptRollupRecord,
  fetchFullGeneratorMetadata,
  enrichLocalDiskSummaries,
} from './telemetry-rollup-helpers.mjs';

function buildCachedRecordEntry(id, diskHit, { isForkConv, effSubagent, effParentId, workspace }) {
  const cleanHitRec = sanitizeUsageRecord(id, diskHit.record);
  const outHitRec = diskHit.forkSliced && !cleanHitRec.forkSliced ? { ...cleanHitRec, forkSliced: 1 } : cleanHitRec;
  return {
    id,
    mode: 'full',
    subagent: isForkConv ? false : Boolean(outHitRec.subagent || effSubagent),
    ...(effParentId ? { parentId: effParentId } : {}),
    ...(workspace ? { workspace } : {}),
    record: outHitRec,
  };
}

export async function handleLocalHistoryOnlyRollup({ tel, action, rawItems, entry, scopeKey, usageCore = null }) {
  const isRemoteEntry = Boolean(entry?.remoteAuthority && /^(?:ssh|remote|wsl|dev-container):/i.test(String(entry.remoteAuthority)));
  if (scopeKey !== 'local' || isRemoteEntry) {
    return { ok: true, disabled: true, scopeKey, records: [], summaries: [] };
  }
  const diskCache = getUsageDiskCacheScope(tel, 'local', false);
  if (action === 'list-summaries') {
    const localList = [];
    const localById = new Map();
    await enrichLocalDiskSummaries(tel, 'local', null, localList, localById, getUsageDiskCacheScope);
    await reconcileLocalTranscriptUsage(tel, diskCache, { putUsageDiskCache, sanitizeUsageRecord, usageCore }).catch(() => {});
    const cachedRecords = [];
    const presentIds = new Set();
    for (const s of localList) {
      const sid = String(s?.id || '').trim();
      if (!sid) continue;
      const lowerId = sid.toLowerCase();
      presentIds.add(lowerId);
      const hit = diskCache.get(lowerId);
      if (hit?.record?.days && !(s.isFork && !hit.forkSliced)) {
        const clean = sanitizeUsageRecord(sid, hit.record);
        cachedRecords.push({ id: sid, mode: 'full', record: hit.forkSliced && !clean.forkSliced ? { ...clean, forkSliced: 1 } : clean });
      }
    }
    for (const [key, hit] of diskCache.entries()) {
      if (presentIds.has(key) || !hit?.record?.days || !hasRealUsageRecord(hit.record)) continue;
      const cleanArchived = sanitizeUsageRecord(hit.record.cascadeId || key, hit.record);
      cachedRecords.push({ id: cleanArchived.cascadeId || key, mode: 'full', archived: true, record: cleanArchived });
    }
    return { ok: true, scopeKey: 'local', records: cachedRecords, summaries: localList, incomplete: true, localHistoryOnly: true };
  }
  const list = Array.isArray(rawItems) ? rawItems.slice(0, 16) : [];
  const records = [];
  for (const item of list) {
    const id = String(item?.id || '');
    if (!GUID_RE.test(id)) continue;
    const lowId = id.toLowerCase();
    const isForkConv = Boolean(isEphemeralFork(item));
    const hit = diskCache.get(lowId);
    if (hit?.record?.days && hasRealUsageRecord(hit.record) && !(isForkConv && !hit.forkSliced)) {
      const clean = sanitizeUsageRecord(id, hit.record);
      records.push({ id, mode: 'full', record: hit.forkSliced && !clean.forkSliced ? { ...clean, forkSliced: 1 } : clean });
      continue;
    }
    const txRec = await resolveLocalTranscriptRollupRecord({
      tel, id, stepCount: Math.max(0, Number(item?.stepCount || 0)),
      lastModifiedSec: Math.max(0, Number(item?.lastModifiedSec || 0)),
      isForkConv, allowForkTranscript: isForkConv, effSubagent: Boolean(item?.subagent),
      effParentId: String(item?.parentId || ''), scopeKey: 'local',
      allowDiskCache: true, writeMeta: isForkConv ? { forkSliced: 1 } : null, putUsageDiskCache,
    }, false).catch(() => null);
    if (txRec) records.push(txRec);
  }
  return { ok: true, scopeKey: 'local', records, localHistoryOnly: true };
}

export function buildCachedListSummariesResponse({ backendPack, diskCache, scopeKey }) {
  if (backendPack.failed) return { ok: false, scopeKey, records: [], summaries: [] };
  const cachedRecords = [];
  const presentIds = new Set();
  for (const s of backendPack.list) {
    const sid = String(s?.id || '').trim();
    if (!sid) continue;
    const lowerId = sid.toLowerCase();
    presentIds.add(lowerId);
    const hit = diskCache.get(lowerId);
    if (hit?.record?.days && !(s.isFork && !hit.forkSliced)) {
      const clean = sanitizeUsageRecord(sid, hit.record);
      cachedRecords.push({ id: sid, mode: 'full', record: hit.forkSliced && !clean.forkSliced ? { ...clean, forkSliced: 1 } : clean });
    }
  }
  for (const [key, hit] of diskCache.entries()) {
    if (backendPack.incomplete || presentIds.has(key)) continue;
    if (hit?.record?.days && hasRealUsageRecord(hit.record)) {
      const cleanArchived = sanitizeUsageRecord(hit.record.cascadeId || key, hit.record);
      cachedRecords.push({ id: cleanArchived.cascadeId || key, mode: 'full', archived: true, record: cleanArchived });
    }
  }
  return { ok: true, scopeKey, records: cachedRecords, summaries: backendPack.list, incomplete: backendPack.incomplete };
}

export function normalizeRollupItemContext({ tel, item, backendPack, diskCache, scopeKey, allowDiskCache }) {
  const id = String(item?.id || '');
  if (!GUID_RE.test(id)) return null;
  const lowId = id.toLowerCase();
  const backendSum = backendPack.byId.get(lowId) || null;
  const hasRpcSum = Boolean(backendSum && !backendSum._localDisk);
  const stepCount = Math.max(0, Number(item.stepCount || backendSum?.stepCount || 0));
  const lastModifiedSec = Math.max(0, Number(item.lastModifiedSec || backendSum?.lastModifiedSec || 0));
  const createdSec = Math.max(0, Number(item.createdSec || backendSum?.createdSec || lastModifiedSec || 0));
  const itemDbMtimeSec = Math.max(0, Number(item.dbMtimeSec || backendSum?.dbMtimeSec || backendSum?._localDisk?.dbMtimeSec || 0));
  const itemDbSize = Math.max(0, Number(item.dbSize || backendSum?.dbSize || backendSum?._localDisk?.dbSize || 0));
  if (itemDbSize > HEAVY_TRAJECTORY_DB_BYTES) {
    markHeavyTrajectory(tel, lowId, `db=${Math.round(itemDbSize / 1048576)}MB`);
  }
  const rawItemPid = String(item.parentId || '').trim();
  const rawItemRid = String(item.rootId || '').trim();
  const itemSelfPoison = Boolean(
    (rawItemPid && rawItemPid.toLowerCase() === lowId) || (!rawItemPid && rawItemRid && rawItemRid.toLowerCase() === lowId)
  );
  const isForkConv = Boolean(isEphemeralFork(item) || backendSum?.isFork);
  const forkBase = Math.max(0, Number(backendSum?.forkBase || item?.forkBase || 0));
  const rawPid = String((itemSelfPoison ? '' : rawItemPid) || backendSum?.parentId || '').trim();
  const parentId = rawPid && rawPid.toLowerCase() !== lowId ? rawPid : '';
  const rawRid = String((itemSelfPoison ? '' : rawItemRid) || backendSum?.rootId || '').trim();
  const rootId = rawRid && rawRid.toLowerCase() !== lowId ? rawRid : '';
  const subagent = Boolean((itemSelfPoison ? false : item.subagent) || backendSum?.subagent || parentId || rootId);
  const effParentId = isForkConv ? '' : parentId;
  const effRootId = isForkConv ? '' : rootId;
  const effSubagent = isForkConv ? false : subagent;
  const workspace = String(item.workspace || backendSum?.workspace || '');
  const workspaces =
    Array.isArray(item.workspaces) && item.workspaces.length ? item.workspaces : backendSum?.workspaces || [];
  const gmOffset = Math.max(0, Math.floor(Number(item.gmOffset || 0)));
  const diskHit = diskCache.get(lowId) || null;
  const needsWsHeal = Boolean(
    !hasRpcSum && diskHit && !diskHit.wsResolved && hasRealUsageRecord(diskHit.record) &&
      !String(diskHit.record?.workspace || '').trim() && !workspace
  );
  const needsForkHeal = Boolean(isForkConv && diskHit && !diskHit.forkSliced);
  const writeDbMtime = itemDbMtimeSec || (needsWsHeal ? Number(diskHit?.dbMtimeSec || 0) : 0);
  const writeDbSize = itemDbSize || (needsWsHeal ? Number(diskHit?.dbSize || 0) : 0);
  const diskMeta = writeDbMtime > 0 || writeDbSize > 0 ? { dbMtimeSec: writeDbMtime, dbSize: writeDbSize } : null;
  const writeMeta = { ...(diskMeta || {}), wsResolved: 1 };
  const { wsMeta, summaryStub } = buildRollupSummaryStub({
    stepCount, lastModifiedSec, createdSec, effParentId, effRootId, effSubagent, workspaces,
  });
  const txCtx = {
    tel, id, stepCount, lastModifiedSec, isForkConv, effSubagent, effParentId, workspace,
    diskMeta, scopeKey, allowDiskCache, writeMeta, putUsageDiskCache,
  };
  return {
    id, lowId, stepCount, lastModifiedSec, createdSec, itemDbMtimeSec, itemDbSize,
    isForkConv, forkBase, parentId, subagent, effParentId, effSubagent,
    workspace, gmOffset, diskHit, needsWsHeal, needsForkHeal, diskMeta, writeMeta,
    wsMeta, summaryStub, txCtx,
  };
}

export function tryResolveCachedRollupItem(ctx, opts) {
  const { id, stepCount, lastModifiedSec, itemDbMtimeSec, itemDbSize, isForkConv, effSubagent, effParentId, workspace, diskHit, needsWsHeal, needsForkHeal } = ctx;
  if (opts?.cachedOnly === true) {
    if (diskHit?.record?.days && !(isForkConv && !diskHit.forkSliced)) {
      return { handled: true, record: buildCachedRecordEntry(id, diskHit, ctx) };
    }
    return { handled: true, record: null };
  }
  if (!opts?.force && !needsWsHeal && !needsForkHeal && diskHit && diskHit.record?.days) {
    const hasReal = hasRealUsageRecord(diskHit.record);
    const hitByStepAndMtime =
      stepCount > 0 && lastModifiedSec > 0 && diskHit.stepCount === stepCount && diskHit.lastModifiedSec === lastModifiedSec && hasReal;
    const hitByDbFingerprint =
      itemDbMtimeSec > 0 && itemDbSize > 0 && diskHit.dbMtimeSec === itemDbMtimeSec && diskHit.dbSize === itemDbSize && (stepCount === 0 || hasReal);
    const hitByLegacyZeroStep =
      stepCount === 0 && lastModifiedSec > 0 && diskHit.lastModifiedSec === lastModifiedSec && (diskHit.stepCount > 0 || hasReal);
    if (hitByStepAndMtime || hitByDbFingerprint || hitByLegacyZeroStep) {
      return { handled: true, record: buildCachedRecordEntry(id, diskHit, { isForkConv, effSubagent, effParentId, workspace }) };
    }
  }
  return { handled: false, record: null };
}

export async function resolveRendererProxyRollupItem({ ctx, tel, client, usageCore, opts, backendPack, diskCache, scopeKey, allowDiskCache }) {
  const {
    id, lowId, stepCount, lastModifiedSec, createdSec, isForkConv, effSubagent, effParentId,
    workspace, gmOffset, diskHit, needsWsHeal, needsForkHeal, diskMeta, writeMeta, wsMeta, summaryStub,
  } = ctx;
  let fullTraj = await client.trajectory(id, { force: Boolean(opts?.force), summary: summaryStub, requireFull: true });
  if (fullTraj?.unchanged === true && !fullTraj?.trajectory) {
    fullTraj = await client.trajectory(id, { force: true, summary: summaryStub, requireFull: true });
  }
  if (fullTraj?.unchanged === true && !fullTraj?.trajectory) {
    throw new Error('trajectory_body_missing');
  }
  recordDiscoveredSubagents(tel, id, fullTraj, workspace, scopeKey);
  const isForkTraj = isEphemeralFork(fullTraj?.trajectory);
  const effFork = isForkConv || isForkTraj;
  const effSub = effFork ? false : effSubagent;
  const effPid = effFork ? '' : effParentId;
  const forkSliceNeeded = Boolean(effFork && diskHit && !diskHit.forkSliced);
  const allSteps = Array.isArray(fullTraj?.trajectory?.steps) ? fullTraj.trajectory.steps : [];
  const allGms = Array.isArray(fullTraj?.trajectory?.generatorMetadata) ? fullTraj.trajectory.generatorMetadata : [];
  const forkWriteMeta = effFork && (fullTraj?.trajectory?._forkSliced === true || !allGms.length) ? { ...writeMeta, forkSliced: 1 } : writeMeta;
  const baseStepCount = needsWsHeal || needsForkHeal || forkSliceNeeded ? 0 : stepCount;
  const realStepCount =
    isForkTraj && fullTraj?.trajectory?._forkSliced === true
      ? Math.max(0, Number(fullTraj?.numTotalSteps ?? allSteps.length), allSteps.length)
      : Math.max(baseStepCount, Number(fullTraj?.numTotalSteps || 0), allSteps.length);
  const totalGm = Math.max(Number(fullTraj?.numTotalGeneratorMetadata || 0), allGms.length);
  const firstStepTs = allSteps.find((s) => s?.metadata?.createdAt)?.metadata?.createdAt;
  let lastStepTs = null;
  for (let si = allSteps.length - 1; si >= 0; si -= 1) {
    const stepMeta = allSteps[si]?.metadata;
    if (stepMeta && (stepMeta.completedAt || stepMeta.createdAt)) {
      lastStepTs = allSteps[si];
      break;
    }
  }
  const realLastModSec =
    lastModifiedSec ||
    (lastStepTs ? Math.floor((Date.parse(lastStepTs.metadata.completedAt || lastStepTs.metadata.createdAt) || 0) / 1000) : 0);
  const realCreatedSec =
    (firstStepTs ? Math.floor((Date.parse(firstStepTs) || 0) / 1000) : 0) || createdSec || realLastModSec;
  const baseStub = effFork
    ? {
        ...(wsMeta.length ? { workspaces: wsMeta } : {}),
        trajectoryMetadata: wsMeta.length ? { workspaces: wsMeta } : {},
      }
    : summaryStub;
  const enrichedStub = {
    ...baseStub,
    stepCount: realStepCount,
    ...(realLastModSec > 0 ? { lastModifiedTime: { seconds: realLastModSec } } : {}),
    ...(realCreatedSec > 0 ? { createdTime: { seconds: realCreatedSec } } : {}),
  };
  if (!needsWsHeal && !needsForkHeal && !forkSliceNeeded && gmOffset > 0 && totalGm >= gmOffset) {
    const deltaItems = allGms.slice(gmOffset);
    const deltaRec = usageCore.analyzeTrajectoryForUsage(
      {
        numTotalSteps: realStepCount,
        numTotalGeneratorMetadata: totalGm,
        trajectory: {
          cascadeId: id, steps: allSteps, generatorMetadata: deltaItems,
          ...(fullTraj?.trajectory?.metadata ? { metadata: fullTraj.trajectory.metadata } : {}),
          ...(fullTraj?.trajectory?.parentReferences ? { parentReferences: fullTraj.trajectory.parentReferences } : {}),
        },
      },
      enrichedStub,
      id
    );
    const recWs = String(deltaRec?.workspace || '').trim() || workspace || resolveParentRefWorkspace(fullTraj, lowId, backendPack, diskCache);
    if (recWs && deltaRec && typeof deltaRec === 'object' && !deltaRec.workspace) deltaRec.workspace = recWs;
    if (effPid && deltaRec && typeof deltaRec === 'object' && !deltaRec.parentId) deltaRec.parentId = effPid;
    if (allowDiskCache && diskHit?.record?.days && typeof usageCore.mergeUsageRecordDelta === 'function') {
      const effSteps = Math.max(baseStepCount, realStepCount);
      const effModSec = Math.max(lastModifiedSec, realLastModSec);
      const merged = usageCore.mergeUsageRecordDelta(sanitizeUsageRecord(id, diskHit.record), deltaRec, {
        cascadeId: id, stepCount: effSteps, lastModifiedSec: effModSec, gmCount: totalGm, subagent: effSub,
        ...(recWs ? { workspace: recWs } : {}), parentId: effPid,
      });
      putUsageDiskCache(tel, id, effSteps, effModSec, merged, scopeKey, forkWriteMeta);
    }
    return {
      healedWs: false,
      record: {
        id, mode: 'delta', gmCount: totalGm, stepCount: realStepCount, lastModifiedSec: realLastModSec, subagent: effSub,
        ...(effPid ? { parentId: effPid } : {}), ...(recWs ? { workspace: recWs } : {}), delta: deltaRec,
      },
    };
  }
  const fullRec = usageCore.analyzeTrajectoryForUsage(fullTraj, enrichedStub, id);
  const recWs = String(fullRec?.workspace || '').trim() || workspace || resolveParentRefWorkspace(fullTraj, lowId, backendPack, diskCache);
  applyRecordMeta(fullRec, recWs, effPid, diskMeta);
  if (effFork && forkWriteMeta.forkSliced) fullRec.forkSliced = 1;
  let healedWs = false;
  if (allowDiskCache && (!effFork || forkWriteMeta.forkSliced)) {
    putUsageDiskCache(tel, id, Math.max(baseStepCount, realStepCount), Math.max(lastModifiedSec, realLastModSec), fullRec, scopeKey, forkWriteMeta);
    if (needsWsHeal) healedWs = true;
  }
  return {
    healedWs,
    record: {
      id, mode: 'full', subagent: effSub, ...(effPid ? { parentId: effPid } : {}), ...(recWs ? { workspace: recWs } : {}), record: fullRec,
    },
  };
}

export async function resolveForkLsRollupItem({ ctx, tel, client, usageCore, backendPack, diskCache, scopeKey, allowDiskCache }) {
  const {
    id, lowId, stepCount, lastModifiedSec, createdSec, itemDbSize, forkBase,
    workspace, gmOffset, diskHit, needsWsHeal, needsForkHeal, diskMeta, writeMeta, summaryStub, txCtx,
  } = ctx;
  let effForkBase = forkBase;
  let effCreatedSec = createdSec;
  let rawStepsLen = 0;
  let trajRes = null;
  let rawMetaRes = null;
  if (effForkBase <= 0 && !isHeavyTrajectory(tel, id, { dbSize: itemDbSize })) {
    trajRes = await client.call('GetCascadeTrajectory', { cascadeId: id }).catch(() => null);
    const trajObj = trajRes?.trajectory;
    if (trajObj && typeof trajObj === 'object') {
      rawStepsLen = Math.max(Number(trajRes.numTotalSteps || 0), Array.isArray(trajObj.steps) ? trajObj.steps.length : 0);
      effForkBase = resolveForkBase(trajObj, id, rawStepsLen || stepCount);
      if (!effCreatedSec) {
        effCreatedSec = toSummarySec(usageCore, trajObj.metadata?.createdAt || trajObj.createdTime) || createdSec;
      }
      if (Array.isArray(trajObj.generatorMetadata) && trajObj.generatorMetadata.length > 0) {
        rawMetaRes = trajRes;
      }
    }
  }
  if (!rawMetaRes) {
    if (effForkBase <= 0) {
      const txForkRec = await resolveLocalTranscriptRollupRecord({ ...txCtx, allowForkTranscript: true, writeMeta: { ...writeMeta, forkSliced: 1 } }, false);
      if (txForkRec) return { healedWs: needsWsHeal, record: txForkRec };
    }
    rawMetaRes = await fetchFullGeneratorMetadata(client, id);
  }
  const allRawGms = Array.isArray(rawMetaRes?.trajectory?.generatorMetadata) ? rawMetaRes.trajectory.generatorMetadata : [];
  if (effForkBase <= 0) {
    if (allRawGms.length > 0) {
      const txForkRec = await resolveLocalTranscriptRollupRecord({ ...txCtx, allowForkTranscript: true, writeMeta: { ...writeMeta, forkSliced: 1 } }, false);
      if (txForkRec) return { healedWs: needsWsHeal, record: txForkRec };
      return { healedWs: false, record: { id, mode: 'error', error: 'fork_slice_unavailable' } };
    }
    const emptyRec = usageCore.analyzeTrajectoryForUsage(
      { numTotalSteps: 0, numTotalGeneratorMetadata: 0, trajectory: { cascadeId: id, steps: [], generatorMetadata: [] } },
      { ...summaryStub, stepCount: 0, ...(effCreatedSec > 0 ? { createdTime: { seconds: effCreatedSec } } : {}) },
      id
    );
    applyRecordMeta(emptyRec, workspace || resolveParentRefWorkspace(trajRes || rawMetaRes, lowId, backendPack, diskCache), '', diskMeta);
    return { healedWs: false, record: { id, mode: 'full', subagent: false, ...(emptyRec.workspace ? { workspace: emptyRec.workspace } : {}), record: emptyRec } };
  }
  const forkWriteMeta = { ...writeMeta, forkSliced: 1 };
  const ownGms = sliceOwnGeneratorMetadata(allRawGms, effForkBase, effCreatedSec);
  const lsTotalSteps = Math.max(rawStepsLen, Number(rawMetaRes?.numTotalSteps || 0));
  const ownLsSteps = effForkBase > 0 && lsTotalSteps > 0 ? Math.max(0, lsTotalSteps - effForkBase) : lsTotalSteps;
  const realStepCount = Math.max(needsWsHeal || needsForkHeal ? 0 : stepCount, ownLsSteps);
  const totalOwnGm = ownGms.length;
  const forkSummaryStub = {
    ...summaryStub,
    stepCount: realStepCount,
    ...(effCreatedSec > 0 ? { createdTime: { seconds: effCreatedSec } } : {}),
  };
  if (!needsWsHeal && !needsForkHeal && gmOffset > 0 && totalOwnGm >= gmOffset) {
    const deltaItems = ownGms.slice(gmOffset);
    const deltaSummary = {
      ...forkSummaryStub,
      lastModifiedTime: lastModifiedSec > 0 ? { seconds: lastModifiedSec } : { seconds: Math.floor(Date.now() / 1000) },
    };
    const deltaRec = usageCore.analyzeTrajectoryForUsage(
      { numTotalSteps: realStepCount, numTotalGeneratorMetadata: totalOwnGm, trajectory: { cascadeId: id, steps: [], generatorMetadata: deltaItems } },
      deltaSummary,
      id
    );
    const recWs = String(deltaRec?.workspace || '').trim() || workspace || resolveParentRefWorkspace(trajRes || rawMetaRes, lowId, backendPack, diskCache);
    applyRecordMeta(deltaRec, recWs, '', null);
    if (allowDiskCache && diskHit?.record?.days && typeof usageCore.mergeUsageRecordDelta === 'function') {
      const merged = usageCore.mergeUsageRecordDelta(sanitizeUsageRecord(id, diskHit.record), deltaRec, {
        cascadeId: id, stepCount: realStepCount, lastModifiedSec, gmCount: totalOwnGm, subagent: false,
        ...(recWs ? { workspace: recWs } : {}), parentId: '',
      });
      merged.forkSliced = 1;
      putUsageDiskCache(tel, id, realStepCount, lastModifiedSec, merged, scopeKey, forkWriteMeta);
    }
    return {
      healedWs: false,
      record: {
        id, mode: 'delta', gmCount: totalOwnGm, stepCount: realStepCount, lastModifiedSec, subagent: false,
        ...(recWs ? { workspace: recWs } : {}), delta: deltaRec,
      },
    };
  }
  const fullRec = usageCore.analyzeTrajectoryForUsage(
    { numTotalSteps: realStepCount, numTotalGeneratorMetadata: totalOwnGm, trajectory: { cascadeId: id, steps: [], generatorMetadata: ownGms } },
    forkSummaryStub,
    id
  );
  const recWs = String(fullRec?.workspace || '').trim() || workspace || resolveParentRefWorkspace(trajRes || rawMetaRes, lowId, backendPack, diskCache);
  applyRecordMeta(fullRec, recWs, '', diskMeta);
  fullRec.forkSliced = 1;
  let healedWs = false;
  if (allowDiskCache) {
    putUsageDiskCache(tel, id, realStepCount, lastModifiedSec, fullRec, scopeKey, forkWriteMeta);
    if (needsWsHeal) healedWs = true;
  }
  return {
    healedWs,
    record: { id, mode: 'full', subagent: false, ...(recWs ? { workspace: recWs } : {}), record: fullRec },
  };
}
