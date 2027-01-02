// Obsidian Prism 遥测账本汇总引擎（UsageService：轨迹摘要、子代理发现与批量增量 Rollup，无原型 Mixin，供 TelemetrySubsystem 调用）
import path from 'node:path';
import { createRequire } from 'node:module';
import { discoverLocalConversations } from '../../vendor/pulse-dashboard/sidecars/panel/local-conversations.mjs';
import { isEphemeralFork, resolveForkBase } from '../../vendor/pulse-dashboard/sidecars/panel/ephemeral-fork.mjs';
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import { GUID_RE, RPC_ROUTE_STORAGE } from './constants.mjs';
import {
  normalizeUsageScopeKey,
  resolveUsageScopeKey,
  sanitizeUsageRecord,
  createScopedRendererClient,
  isHeavyTrajectory,
} from './telemetry-scope.mjs';
import { getUsageDiskCacheScope, putUsageDiskCache } from './telemetry-cache.mjs';
import { reconcileLocalTranscriptUsage } from './telemetry-transcript-reconcile.mjs';
import {
  hasAnyLocalConversationFile,
  getDiscoveredSubagents,
  recordDiscoveredSubagents,
  rememberDiscoveredSubagentList,
  isSessionBootOrHeal,
  toSummarySec,
  extractSummaryWorkspaces,
  resolveParentRefWorkspace,
  applyRecordMeta,
  resolveHeavyTrajectoryRollupRecord,
  resolveLocalTranscriptRollupRecord,
  fetchFullGeneratorMetadata,
  enrichLocalDiskSummaries,
} from './telemetry-rollup-helpers.mjs';
import {
  handleLocalHistoryOnlyRollup,
  buildCachedListSummariesResponse,
  normalizeRollupItemContext,
  tryResolveCachedRollupItem,
  resolveRendererProxyRollupItem,
  resolveForkLsRollupItem,
} from './telemetry-rollup-steps.mjs';

export {
  hasAnyLocalConversationFile,
  getDiscoveredSubagents,
  recordDiscoveredSubagents,
  rememberDiscoveredSubagentList,
  fetchFullGeneratorMetadata,
};

const require = createRequire(import.meta.url);

export function discoverLocalAppConversations() {
  return discoverLocalConversations({ host: 'app' });
}

export async function fetchBackendTrajectorySummaries(tel, client, usageCore, force = false, ctx = null) {
  const now = Date.now();
  const entry = ctx?.entry || null;
  let scopeKey = resolveUsageScopeKey({ explicitScopeKey: ctx?.scopeKey, entry });
  const makeBucketKey = (sc) => (entry?.pageId ? `${sc}::${entry.pageId}` : sc);
  const initialBucketKey = makeBucketKey(scopeKey);
  if (!force && tel._backendSummariesCache instanceof Map) {
    const hit = tel._backendSummariesCache.get(initialBucketKey);
    if (hit && now - hit.at < 15000) {
      return hit.pack;
    }
  }
  const sessions = typeof tel?._getSessions === 'function' ? tel._getSessions() : null;
  let hasActiveBootOrHealSession = isSessionBootOrHeal(entry, now);
  if (!hasActiveBootOrHealSession && sessions && typeof sessions.values === 'function') {
    for (const s of sessions.values()) {
      if (isSessionBootOrHeal(s, now)) {
        hasActiveBootOrHealSession = true;
        break;
      }
    }
  }
  if (!force && (ctx?.deferColdStart === true || hasActiveBootOrHealSession)) {
    if (tel._backendSummariesCache instanceof Map) {
      const staleHit = tel._backendSummariesCache.get(initialBucketKey);
      if (staleHit && now - staleHit.at < 120000) {
        return staleHit.pack;
      }
    }
    return { list: [], byId: new Map(), rawMap: {}, deferred: true };
  }
  try {
    const listBody = client?.server?.mode === 'renderer-proxy' ? { maxEntries: 4096 } : {};
    // Cold boot can replace the renderer document while list-summaries is in flight.
    let raw;
    for (let attempt = 1; ; attempt += 1) {
      try {
        raw = await client.call('GetAllCascadeTrajectories', listBody);
        break;
      } catch (err) {
        if (!force || attempt >= 3 || entry?.session?.closed || !/renderer_(?:context|document)_replaced/.test(err?.message)) throw err;
        await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
        if (entry?.session?.closed) throw err;
      }
    }
    const mapOrList = raw?.trajectorySummaries;
    if (!mapOrList || typeof mapOrList !== 'object') throw new Error('missing summaries');
    const entries = Array.isArray(mapOrList)
      ? mapOrList.map((sum) => [sum?.cascadeId || sum?.id || '', sum])
      : Object.entries(mapOrList);
    let incomplete = entries.length >= (listBody.maxEntries ?? Infinity) || !!raw.truncated;
    const list = [];
    const byId = new Map();
    const forkParentCandidates = [];
    for (const [rawId, sum] of entries) {
      const id = String(rawId || sum?.cascadeId || sum?.id || '').trim();
      if (!GUID_RE.test(id) || !sum || typeof sum !== 'object') { incomplete = true; continue; }
      const meta = sum.trajectoryMetadata && typeof sum.trajectoryMetadata === 'object' ? sum.trajectoryMetadata : {};
      const isFork = isEphemeralFork(sum);
      const rawParentId = isFork
        ? ''
        : String(
            sum.parentConversationId ||
              meta.parentConversationId ||
              sum.parentId ||
              sum.parentCascadeId ||
              sum.parentTrajectoryId ||
              meta.parentCascadeId ||
              meta.parentTrajectoryId ||
              ''
          ).trim();
      const lowId = id.toLowerCase();
      const parentId = rawParentId && rawParentId.toLowerCase() !== lowId ? rawParentId : '';
      const rawRootId = isFork
        ? ''
        : String(
            sum.rootConversationId || meta.rootConversationId || sum.rootId || sum.rootCascadeId || meta.rootCascadeId || ''
          ).trim();
      const rootId = rawRootId && rawRootId.toLowerCase() !== lowId ? rawRootId : '';
      const selfPoisonSum = Boolean(
        (rawParentId && rawParentId.toLowerCase() === lowId) ||
          (!parentId && rawRootId && rawRootId.toLowerCase() === lowId)
      );
      const subagent = isFork
        ? false
        : Boolean(
            (typeof usageCore?.isSubagentSummary === 'function' && usageCore.isSubagentSummary(sum, id)) ||
              parentId ||
              rootId ||
              Number(meta.nestingDepth || sum.nestingDepth || 0) > 0 ||
              (!selfPoisonSum && sum.subagent === true) ||
              sum.isSubagent === true ||
              meta.isSubagent === true ||
              sum.subagentName ||
              meta.subagentName ||
              sum.swarmId ||
              meta.swarmId
          );
      const rawStepCount = Math.max(0, Number(sum.stepCount ?? sum.numTotalSteps ?? 0) || 0);
      const forkBase = isFork
        ? resolveForkBase(
            {
              ...sum,
              trajectoryType: sum.trajectoryType ?? meta.trajectoryType,
              parentReferences: sum.parentReferences || meta.parentReferences,
            },
            id,
            rawStepCount
          )
        : 0;
      const stepCount = forkBase > 0 ? Math.max(0, rawStepCount - forkBase) : rawStepCount;
      const lastModifiedSec = toSummarySec(usageCore, sum.lastModifiedTime || sum.modifiedAt || sum.updatedAt);
      const createdSec = toSummarySec(usageCore, sum.createdTime || sum.createdAt) || lastModifiedSec;
      const { workspace, workspaces } = extractSummaryWorkspaces(sum);
      const item = {
        id,
        stepCount,
        lastModifiedSec,
        createdSec,
        subagent,
        ...(isFork ? { isFork: true, ...(forkBase > 0 ? { forkBase } : {}) } : {}),
        ...(parentId ? { parentId } : {}),
        ...(rootId ? { rootId } : {}),
        ...(workspace ? { workspace } : {}),
        ...(workspaces.length ? { workspaces } : {}),
        title: String(sum.summary || sum.title || '').slice(0, 140),
        status: String(sum.status || ''),
      };
      if (isFork && !workspace) {
        const refIds = [];
        const refs = Array.isArray(sum.parentReferences) ? sum.parentReferences : Array.isArray(meta.parentReferences) ? meta.parentReferences : [];
        for (const r of refs) {
          const pid = String(r?.conversationId || '').trim().toLowerCase();
          if (GUID_RE.test(pid) && pid !== lowId) refIds.push(pid);
        }
        const forkRid = String(sum.rootConversationId || meta.rootConversationId || '').trim().toLowerCase();
        if (GUID_RE.test(forkRid) && forkRid !== lowId && !refIds.includes(forkRid)) refIds.push(forkRid);
        if (refIds.length) forkParentCandidates.push({ item, refIds });
      }
      list.push(item);
      byId.set(lowId, item);
    }
    for (const { item, refIds } of forkParentCandidates) {
      if (item.workspace) continue;
      for (const pid of refIds) {
        const parentItem = byId.get(pid);
        if (parentItem?.workspace) {
          item.workspace = parentItem.workspace;
          if (!item.workspaces?.length && parentItem.workspaces?.length) item.workspaces = [...parentItem.workspaces];
          break;
        }
      }
    }

    if (scopeKey === 'local') {
      const inferredScope = resolveUsageScopeKey({
        explicitScopeKey: raw?._scopeHint || entry?.detectedScopeKey || '',
        entry,
        summaries: list,
      });
      if (inferredScope && inferredScope !== 'local') {
        scopeKey = inferredScope;
        if (entry && typeof entry === 'object') {
          entry.detectedScopeKey = scopeKey;
          entry._usageScopeVerified = true;
        }
      } else if (entry && typeof entry === 'object') {
        const hasExplicitLocalHint = normalizeUsageScopeKey(raw?._scopeHint || '') === 'local';
        const hasLocalFileWs = list.some(
          (it) =>
            Array.isArray(it.workspaces) &&
            it.workspaces.some((u) => /^file:\/\//i.test(String(u || '')) || /^[a-z]:[\\/]/i.test(String(u || '')))
        );
        if (hasExplicitLocalHint || hasLocalFileWs) {
          entry._usageScopeVerified = true;
        } else if (client?.server?.mode === 'renderer-proxy' && list.length > 0 && entry._usageScopeVerified !== true) {
          // Workspace-less ("Outside of Project") local windows have no file:// URIs and strip data-ag-prism-scope;
          // prove locality via targeted lstat of up to 16 UUIDs without enumerating local directories.
          try {
            const candidateIds = list.slice(0, 16).map((it) => it.id);
            if (await hasAnyLocalConversationFile(candidateIds, tel._localConversationHomeDir || undefined)) {
              entry._usageScopeVerified = true;
            }
          } catch {}
        }
      }
    } else if (entry && typeof entry === 'object') {
      entry._usageScopeVerified = true;
    }

    if (client?.server?.mode === 'renderer-proxy') {
      if (await enrichLocalDiskSummaries(tel, scopeKey, entry, list, byId, getUsageDiskCacheScope)) incomplete = true;
    }

    const pack = { list, byId, scopeKey, incomplete };
    if (!(tel._backendSummariesCache instanceof Map)) {
      tel._backendSummariesCache = new Map();
    }
    const finalBucketKey = makeBucketKey(scopeKey);
    tel._backendSummariesCache.delete(finalBucketKey);
    tel._backendSummariesCache.set(finalBucketKey, { pack, at: now });
    while (tel._backendSummariesCache.size > 32) {
      tel._backendSummariesCache.delete(tel._backendSummariesCache.keys().next().value);
    }
    tel._backendSummariesAt = now;
    return pack;
  } catch {
    return { list: [], byId: new Map(), scopeKey, failed: true };
  }
}

async function resolveDeltaLsRollupItem({ ctx, tel, client, usageCore, scopeKey, allowDiskCache }) {
  const { id, stepCount, lastModifiedSec, parentId, subagent, workspace, gmOffset, diskHit, diskMeta, writeMeta, summaryStub } = ctx;
  const deltaItems = [];
  let curOffset = gmOffset;
  let totalGm = null;
  while (true) {
    const page = await client.call('GetCascadeTrajectoryGeneratorMetadata', {
      cascadeId: id,
      generatorMetadataOffset: curOffset,
      includeMessages: false,
    });
    const chunk = page?.generatorMetadata || page?.generatorMetadatas || [];
    if (page?.numTotalGeneratorMetadata !== undefined && page?.numTotalGeneratorMetadata !== null) {
      totalGm = Number(page.numTotalGeneratorMetadata);
    }
    const rawStep = page?.rawCount !== undefined && page?.rawCount !== null ? Number(page.rawCount) : chunk.length;
    if (!Number.isFinite(rawStep) || rawStep <= 0) break;
    if (chunk.length) deltaItems.push(...chunk);
    curOffset += rawStep;
    if (totalGm !== null && curOffset >= totalGm) break;
  }
  if (totalGm !== null && totalGm < gmOffset) {
    const fullMeta = await fetchFullGeneratorMetadata(client, id);
    const realStepCount = Math.max(stepCount, Number(fullMeta?.numTotalSteps || 0));
    const fullRec = usageCore.analyzeTrajectoryForUsage(fullMeta, { ...summaryStub, stepCount: realStepCount }, id);
    applyRecordMeta(fullRec, workspace, parentId, diskMeta);
    if (allowDiskCache) putUsageDiskCache(tel, id, realStepCount, lastModifiedSec, fullRec, scopeKey, writeMeta);
    return {
      healedWs: false,
      record: { id, mode: 'full', subagent, ...(parentId ? { parentId } : {}), ...(workspace ? { workspace } : {}), record: fullRec },
    };
  }
  const nextGmCount = totalGm !== null ? Math.max(curOffset, totalGm) : curOffset;
  const deltaSummary = {
    ...summaryStub,
    lastModifiedTime: lastModifiedSec > 0 ? { seconds: lastModifiedSec } : { seconds: Math.floor(Date.now() / 1000) },
    createdTime: lastModifiedSec > 0 ? { seconds: lastModifiedSec } : undefined,
  };
  const deltaRec = usageCore.analyzeTrajectoryForUsage(
    { numTotalSteps: stepCount, numTotalGeneratorMetadata: nextGmCount, trajectory: { cascadeId: id, steps: [], generatorMetadata: deltaItems } },
    deltaSummary,
    id
  );
  applyRecordMeta(deltaRec, workspace, parentId, null);
  if (allowDiskCache && diskHit?.record?.days && typeof usageCore.mergeUsageRecordDelta === 'function') {
    const merged = usageCore.mergeUsageRecordDelta(sanitizeUsageRecord(id, diskHit.record), deltaRec, {
      cascadeId: id, stepCount, lastModifiedSec, gmCount: nextGmCount, subagent, workspace, parentId,
    });
    putUsageDiskCache(tel, id, stepCount, lastModifiedSec, merged, scopeKey, diskMeta);
  }
  return {
    healedWs: false,
    record: {
      id, mode: 'delta', gmCount: nextGmCount, stepCount, lastModifiedSec, subagent,
      ...(parentId ? { parentId } : {}), ...(workspace ? { workspace } : {}), delta: deltaRec,
    },
  };
}

async function resolveFullLsRollupItem({ ctx, tel, client, usageCore, backendPack, diskCache, scopeKey, allowDiskCache }) {
  const { id, lowId, stepCount, lastModifiedSec, parentId, subagent, workspace, needsWsHeal, diskMeta, writeMeta, summaryStub } = ctx;
  const fullMeta = await fetchFullGeneratorMetadata(client, id);
  const realStepCount = Math.max(needsWsHeal ? 0 : stepCount, Number(fullMeta?.numTotalSteps || 0));
  const fullRec = usageCore.analyzeTrajectoryForUsage(fullMeta, { ...summaryStub, stepCount: realStepCount }, id);
  const recWs = String(fullRec?.workspace || '').trim() || workspace || resolveParentRefWorkspace(fullMeta, lowId, backendPack, diskCache);
  applyRecordMeta(fullRec, recWs, parentId, diskMeta);
  let healedWs = false;
  if (allowDiskCache) {
    putUsageDiskCache(tel, id, realStepCount, lastModifiedSec, fullRec, scopeKey, writeMeta);
    if (needsWsHeal) healedWs = true;
  }
  return {
    healedWs,
    record: { id, mode: 'full', subagent, ...(parentId ? { parentId } : {}), ...(recWs ? { workspace: recWs } : {}), record: fullRec },
  };
}

async function resolveSingleRollupItem({ ctx, tel, client, usageCore, opts, backendPack, diskCache, scopeKey, allowDiskCache }) {
  try {
    if (client?.server?.mode === 'renderer-proxy') {
      const localTxRec = await resolveLocalTranscriptRollupRecord(ctx.txCtx, true);
      if (localTxRec) return { healedWs: ctx.needsWsHeal, record: localTxRec };
    }
    if (isHeavyTrajectory(tel, ctx.id, { dbSize: ctx.itemDbSize })) {
      const heavyRec = await resolveHeavyTrajectoryRollupRecord({
        ...ctx.txCtx, client, usageCore, diskHit: ctx.diskHit, sanitizeUsageRecord, summaryStub: ctx.summaryStub,
      });
      return { healedWs: false, record: heavyRec };
    }
    if (client?.server?.mode === 'renderer-proxy' && typeof client.trajectory === 'function') {
      return await resolveRendererProxyRollupItem({ ctx, tel, client, usageCore, opts, backendPack, diskCache, scopeKey, allowDiskCache });
    }
    if (ctx.isForkConv) {
      return await resolveForkLsRollupItem({ ctx, tel, client, usageCore, backendPack, diskCache, scopeKey, allowDiskCache });
    }
    if (!ctx.needsWsHeal && ctx.gmOffset > 0) {
      return await resolveDeltaLsRollupItem({ ctx, tel, client, usageCore, scopeKey, allowDiskCache });
    }
    return await resolveFullLsRollupItem({ ctx, tel, client, usageCore, backendPack, diskCache, scopeKey, allowDiskCache });
  } catch (err) {
    const fallbackRec = await resolveLocalTranscriptRollupRecord(ctx.txCtx).catch(() => null);
    if (fallbackRec) return { healedWs: ctx.needsWsHeal, record: fallbackRec };
    return { healedWs: false, record: { id: ctx.id, mode: 'error', error: sanitizeSecretText(err?.message || 'fetch failed') } };
  }
}

export async function fetchUsageRollupBatch(tel, rawItems, opts = {}) {
  const usageCore = require(path.join(tel._rootDir, 'usage-core.js'));
  const entry = opts?.entry || null;
  const action = opts?.action || 'fetch-batch';
  const wantSummaries = action === 'list-summaries' || Boolean(opts?.includeSummaries);
  let scopeKey = resolveUsageScopeKey({
    explicitScopeKey: opts?.scopeKey || '',
    entry,
    items: Array.isArray(rawItems) ? rawItems : null,
  });
  const routeState = { owner: tel, preferredEntry: entry, scopeKey };

  return RPC_ROUTE_STORAGE.run(routeState, async () => {
    // Issue #548: when telemetryModule === 'off', allow read-only local disk cache & transcript.jsonl history with zero remote/quota RPC.
    if (opts?.localHistoryOnly === true) {
      return handleLocalHistoryOnlyRollup({ tel, action, rawItems, entry, scopeKey, usageCore });
    }
    const hasEntrySession = Boolean(entry && entry.session && !entry.session.closed);
    const entryScopeVerified = Boolean(entry && entry._usageScopeVerified === true);
    let client =
      hasEntrySession && (scopeKey !== 'local' || !entryScopeVerified)
        ? createScopedRendererClient(tel, entry, scopeKey, { strictEntry: !entryScopeVerified })
        : await tel.ensureLsClient();

    const backendPack = await fetchBackendTrajectorySummaries(tel, client, usageCore, action === 'list-summaries', {
      entry,
      scopeKey,
    });
    const resolvedScope = normalizeUsageScopeKey(backendPack?.scopeKey || '') || scopeKey;
    if (resolvedScope !== scopeKey) {
      scopeKey = resolvedScope;
      routeState.scopeKey = scopeKey;
      if (scopeKey !== 'local' && hasEntrySession && client?.server?.scopeKey !== scopeKey) {
        client = createScopedRendererClient(tel, entry, scopeKey);
      }
    }
    const allowDiskCache = !(hasEntrySession && scopeKey === 'local' && entry?._usageScopeVerified !== true);
    const diskCache = allowDiskCache ? getUsageDiskCacheScope(tel, scopeKey, false) : new Map();

    if (action === 'list-summaries') {
      if (!backendPack.failed && scopeKey === 'local' && allowDiskCache) {
        await reconcileLocalTranscriptUsage(tel, diskCache, { putUsageDiskCache, sanitizeUsageRecord, usageCore }).catch(() => {});
      }
      return buildCachedListSummariesResponse({ backendPack, diskCache, scopeKey });
    }

    const list = Array.isArray(rawItems) ? rawItems.slice(0, 16) : [];
    if (list.length === 0) {
      return wantSummaries
        ? { ok: true, scopeKey, records: [], summaries: backendPack.list }
        : { ok: true, scopeKey, records: [] };
    }

    const records = [];
    let healedAnyWs = false;
    for (const item of list) {
      const ctx = normalizeRollupItemContext({ tel, item, backendPack, diskCache, scopeKey, allowDiskCache });
      if (!ctx) continue;
      const cached = tryResolveCachedRollupItem(ctx, opts);
      if (cached.handled) {
        if (cached.record) records.push(cached.record);
        continue;
      }
      const res = await resolveSingleRollupItem({ ctx, tel, client, usageCore, opts, backendPack, diskCache, scopeKey, allowDiskCache });
      if (res.healedWs) healedAnyWs = true;
      if (res.record) records.push(res.record);
    }
    if (healedAnyWs && tel._backendSummariesCache instanceof Map) tel._backendSummariesCache.clear();
    return wantSummaries ? { ok: true, scopeKey, records, summaries: backendPack.list } : { ok: true, scopeKey, records };
  });
}
