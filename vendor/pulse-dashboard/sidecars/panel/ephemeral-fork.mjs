// Obsidian Prism — /btw (ephemeralFork) Trajectory Prefix Slicing & Metadata Helpers (0 external deps)
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isObj = (v) => Boolean(v && typeof v === 'object');
const isStr = (v) => typeof v === 'string';
const strOr = (v, fb = '') => (isStr(v) ? v : fb);

export const trimGuid = (v) => {
  const s = isStr(v) ? v.trim() : '';
  return GUID_RE.test(s) ? s.toLowerCase() : undefined;
};

export const optNonNegInt = (v) =>
  v != null && v !== '' && typeof v !== 'boolean' && Number.isSafeInteger(Number(v)) && Number(v) >= 0
    ? Number(v)
    : undefined;

export function protoTsSec(val) {
  if (val == null || val === '') return 0;
  if (typeof val === 'bigint' || typeof val === 'number') {
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? (n > 1e11 ? n / 1000 : n) : 0;
  }
  if (isStr(val)) {
    const ms = Date.parse(val);
    return Number.isFinite(ms) ? ms / 1000 : 0;
  }
  if (isObj(val) && val.seconds !== undefined) {
    const s = Number(val.seconds);
    const ns = Number(val.nanos ?? 0);
    return Number.isFinite(s) && s > 0 ? s + (Number.isFinite(ns) && ns > 0 ? ns / 1e9 : 0) : 0;
  }
  return 0;
}

export function isEphemeralFork(obj) {
  if (!isObj(obj)) return false;
  const tm = isObj(obj.trajectoryMetadata) ? obj.trajectoryMetadata : isObj(obj.metadata) ? obj.metadata : null;
  if (obj.ephemeralFork === true || obj._forkSliced === true) return true;
  if (optNonNegInt(obj.trajectoryType) === 22 || optNonNegInt(tm?.trajectoryType) === 22) return true;
  const refs = Array.isArray(obj.parentReferences)
    ? obj.parentReferences
    : Array.isArray(tm?.parentReferences)
      ? tm.parentReferences
      : null;
  return Boolean(refs && refs.some((r) => optNonNegInt(r?.referenceType) === 2));
}

export function normalizeTrajectoryMeta(rawMeta, protoTimestampToIso) {
  if (!isObj(rawMeta)) return undefined;
  const workspaces = [];
  if (Array.isArray(rawMeta.workspaces)) {
    const cap = Math.min(rawMeta.workspaces.length, 4);
    for (let i = 0; i < cap; i += 1) {
      const w = rawMeta.workspaces[i];
      const folder = strOr(w?.workspaceFolderAbsoluteUri).trim();
      const gitRoot = strOr(w?.gitRootAbsoluteUri).trim();
      if (folder || gitRoot) {
        workspaces.push({
          ...(folder ? { workspaceFolderAbsoluteUri: folder } : {}),
          ...(gitRoot ? { gitRootAbsoluteUri: gitRoot } : {}),
        });
      }
    }
  }
  const createdAt = typeof protoTimestampToIso === 'function' ? protoTimestampToIso(rawMeta.createdAt) : undefined;
  const pid = trimGuid(rawMeta.parentConversationId);
  const rid = trimGuid(rawMeta.rootConversationId);
  const nestingDepth = optNonNegInt(rawMeta.nestingDepth);
  if (!workspaces.length && !createdAt && !pid && !rid && nestingDepth === undefined) return undefined;
  return {
    ...(workspaces.length ? { workspaces } : {}),
    ...(createdAt ? { createdAt } : {}),
    ...(pid ? { parentConversationId: pid } : {}),
    ...(rid ? { rootConversationId: rid } : {}),
    ...(nestingDepth !== undefined ? { nestingDepth } : {}),
  };
}

export function normalizeParentReferences(rawRefs) {
  if (!Array.isArray(rawRefs) || !rawRefs.length) return undefined;
  const out = [];
  const cap = Math.min(rawRefs.length, 4);
  for (let i = 0; i < cap; i += 1) {
    const r = rawRefs[i];
    const cid = trimGuid(r?.conversationId);
    if (!cid) continue;
    const stepIndex = optNonNegInt(r.stepIndex);
    const referenceType = optNonNegInt(r.referenceType);
    out.push({
      conversationId: cid,
      ...(stepIndex !== undefined ? { stepIndex } : {}),
      ...(referenceType !== undefined ? { referenceType } : {}),
    });
  }
  return out.length ? out : undefined;
}

export function resolveForkBase(traj, selfId, rawStepsLen) {
  if (!traj || traj._forkSliced === true || !rawStepsLen) return 0;
  const tm = isObj(traj.trajectoryMetadata) ? traj.trajectoryMetadata : isObj(traj.metadata) ? traj.metadata : null;
  const refs = Array.isArray(traj.parentReferences)
    ? traj.parentReferences
    : Array.isArray(tm?.parentReferences)
      ? tm.parentReferences
      : null;
  if (!refs) return 0;
  const self = String(selfId || '').trim().toLowerCase();
  const isForkType = optNonNegInt(traj.trajectoryType) === 22 || optNonNegInt(tm?.trajectoryType) === 22;
  let forkStepIdx = -1;
  for (const r of refs) {
    const rCid = trimGuid(r?.conversationId);
    if (!rCid || rCid === self) continue;
    const si = optNonNegInt(r.stepIndex);
    if (si !== undefined && (isForkType || optNonNegInt(r.referenceType) === 2) && si > forkStepIdx) {
      forkStepIdx = si;
    }
  }
  return forkStepIdx >= 0 ? Math.min(rawStepsLen, forkStepIdx + 1) : 0;
}

function keepForkGeneratorMetadata(rawIdx, csm, forkBase, forkCreatedSec) {
  if (forkBase <= 0) return true;
  if (rawIdx.length > 0) return rawIdx.some((idx) => idx >= forkBase);
  return forkCreatedSec > 0 && protoTsSec(csm?.createdAt) >= forkCreatedSec;
}

export function sliceOwnGeneratorMetadata(rawGms, forkBase, forkCreatedSec = 0) {
  if (!Array.isArray(rawGms)) return [];
  const out = [];
  for (const g of rawGms) {
    if (!isObj(g)) continue;
    if (forkBase <= 0) {
      out.push(g);
      continue;
    }
    const cm = g.chatModel || (g.metadata?.case === 'chatModel' ? g.metadata.value : null);
    const csm = isObj(cm?.chatStartMetadata) ? cm.chatStartMetadata : null;
    const rawIdx = Array.isArray(g.stepIndices) ? g.stepIndices.map(Number).filter((idx) => Number.isInteger(idx) && idx >= 0) : [];
    if (!keepForkGeneratorMetadata(rawIdx, csm, forkBase, forkCreatedSec)) continue;
    const stepIndices = rawIdx.filter((idx) => idx >= forkBase).map((idx) => idx - forkBase);
    const rawStartIdx = optNonNegInt(csm?.startStepIndex);
    const rebasedStart = rawStartIdx !== undefined ? (rawStartIdx >= forkBase ? rawStartIdx - forkBase : 0) : undefined;
    if (rebasedStart !== undefined && cm && csm) {
      const nextCsm = { ...csm, startStepIndex: rebasedStart };
      const nextCm = { ...cm, chatStartMetadata: nextCsm };
      out.push(g.chatModel ? { ...g, stepIndices, chatModel: nextCm } : { ...g, stepIndices, metadata: { ...g.metadata, value: nextCm } });
    } else {
      out.push({ ...g, stepIndices });
    }
  }
  return out;
}

export function rebaseForkContext({ forkBase, contextWindowUsage, compactedAtStepIndices, hasOwnGms, preForkCw }) {
  let cwu = contextWindowUsage;
  let cmp = compactedAtStepIndices;
  if (forkBase > 0) {
    if (cwu) {
      cwu = {
        estimatedTokensUsed: cwu.estimatedTokensUsed,
        ...(cwu.maxContextTokens ? { maxContextTokens: cwu.maxContextTokens } : {}),
        ...(cwu.lastStepIndex !== undefined ? { lastStepIndex: Math.max(0, cwu.lastStepIndex - forkBase) } : {}),
        estimatedAfterCompaction: cwu.estimatedAfterCompaction === true,
      };
    } else if (!hasOwnGms && preForkCw) {
      cwu = {
        estimatedTokensUsed: preForkCw.est,
        ...(preForkCw.mx ? { maxContextTokens: preForkCw.mx } : {}),
        lastStepIndex: 0,
      };
    }
    if (cmp) {
      const rb = cmp.filter((n) => n >= forkBase).map((n) => n - forkBase);
      cmp = rb.length ? rb : undefined;
    }
  }
  return { contextWindowUsage: cwu, compactedAtStepIndices: cmp };
}

export function normalizeStepList(rawSteps, forkBase, { protoTimestampToIso, camelToUpperSnake, normalizeStepStatus, estimateSummaryTextTokens }) {
  return (forkBase > 0 ? rawSteps.slice(forkBase) : rawSteps).map((s) => {
    const stepCase = isStr(s?.stepCase) ? s.stepCase : isStr(s?.step?.case) ? s.step.case : '';
    let typeStr = isStr(s?.type) && s.type ? s.type : '';
    if (!typeStr && stepCase) typeStr = `CORTEX_STEP_TYPE_${camelToUpperSnake(stepCase)}`;
    if (!typeStr && s?.type !== undefined) typeStr = `CORTEX_STEP_TYPE_${String(s.type)}`;
    const meta = isObj(s?.metadata) ? s.metadata : {};
    const normMeta = {};
    const createdAt = protoTimestampToIso(meta.createdAt);
    const startedAt = protoTimestampToIso(meta.startedAt);
    const completedAt = protoTimestampToIso(meta.completedAt);
    if (createdAt) normMeta.createdAt = createdAt;
    if (startedAt) normMeta.startedAt = startedAt;
    if (completedAt) normMeta.completedAt = completedAt;
    if (meta.hasToolCall || meta.toolCall) normMeta.toolCall = { id: '1' };

    const stepOut = { type: typeStr, metadata: normMeta };
    const normStatus = normalizeStepStatus(s?.status);
    if (normStatus) stepOut.status = normStatus;
    if (stepCase === 'plannerResponse' || s?.hasToolCalls || s?.plannerResponse) {
      const hasCalls = Boolean(s?.hasToolCalls || s?.plannerResponse?.toolCalls?.length);
      const hasResp = Boolean(s?.hasResponseText || (isStr(s?.plannerResponse?.response) && s.plannerResponse.response.trim()));
      if (hasCalls || hasResp) stepOut.plannerResponse = { toolCalls: hasCalls ? [{}] : [], response: hasResp ? 'x' : '' };
    }
    const inv = s?.invokeSubagent || (stepCase === 'invokeSubagent' ? s?.step?.value : null);
    if (isObj(inv)) {
      const cid = trimGuid(inv.conversationId) || null;
      const resIds = Array.isArray(inv.results)
        ? inv.results.map((r) => { const id = trimGuid(r?.conversationId); return id ? { conversationId: id } : null; }).filter(Boolean)
        : [];
      if (cid || resIds.length) stepOut.invokeSubagent = { ...(cid ? { conversationId: cid } : {}), ...(resIds.length ? { results: resIds } : {}) };
    }
    const cp = s?.checkpoint || (stepCase === 'checkpoint' ? s?.step?.value : null);
    if (isObj(cp)) {
      const cpIndex = optNonNegInt(cp.checkpointIndex);
      const incStart = optNonNegInt(cp.includedStepIndexStart);
      const incEnd = optNonNegInt(cp.includedStepIndexEnd);
      const explicitSumTok = optNonNegInt(cp.summaryTokens);
      const computedSumTok =
        estimateSummaryTextTokens(cp.userIntent) +
        estimateSummaryTextTokens(cp.sessionSummary) +
        estimateSummaryTextTokens(cp.codeChangeSummary) +
        estimateSummaryTextTokens(cp.memorySummary);
      const summaryTokens = explicitSumTok > 0 ? explicitSumTok : computedSumTok > 0 ? computedSumTok : undefined;
      const cpCw = isObj(cp.contextWindowMetadata) ? cp.contextWindowMetadata : null;
      const cpCwEst = cpCw ? optNonNegInt(cpCw.estimatedTokensUsed ?? cpCw.tokenBreakdown?.totalTokens) : undefined;
      const cpCwMax = cpCw ? optNonNegInt(cpCw.maxContextTokens) : undefined;
      stepOut.checkpoint = {
        ...(cpIndex !== undefined ? { checkpointIndex: cpIndex } : {}),
        intentOnly: cp.intentOnly === true,
        ...(incStart !== undefined ? { includedStepIndexStart: incStart } : {}),
        ...(incEnd !== undefined ? { includedStepIndexEnd: incEnd } : {}),
        ...(cp.renderLatestCheckpoint !== undefined ? { renderLatestCheckpoint: Boolean(cp.renderLatestCheckpoint) } : {}),
        ...(cp.modelSummarizationFailed !== undefined ? { modelSummarizationFailed: Boolean(cp.modelSummarizationFailed) } : {}),
        ...(cp.usedFallbackSummary !== undefined ? { usedFallbackSummary: Boolean(cp.usedFallbackSummary) } : {}),
        ...(summaryTokens !== undefined ? { summaryTokens } : {}),
        ...(cpCwEst !== undefined
          ? { contextWindowMetadata: { estimatedTokensUsed: cpCwEst, ...(cpCwMax > 0 ? { maxContextTokens: cpCwMax } : {}) } }
          : {}),
      };
    }
    return stepOut;
  });
}

export function normalizeGeneratorMetadataList(rawGms, forkBase, forkCreatedSec, modelLabelMap, { protoTimestampToIso, protoDurationToObject, normalizeApiProvider }) {
  const generatorMetadata = [];
  let preForkCw = null;
  for (const g of rawGms) {
    if (!isObj(g)) continue;
    const cm = g.chatModel || (g.metadata?.case === 'chatModel' ? g.metadata.value : null);
    const csm = isObj(cm?.chatStartMetadata) ? cm.chatStartMetadata : null;
    const cw = isObj(csm?.contextWindowMetadata) ? csm.contextWindowMetadata : null;
    const rawIdx = Array.isArray(g.stepIndices) ? g.stepIndices.map(Number).filter((idx) => Number.isInteger(idx) && idx >= 0) : [];
    let stepIndices = rawIdx;
    if (forkBase > 0) {
      if (!keepForkGeneratorMetadata(rawIdx, csm, forkBase, forkCreatedSec)) {
        const est = cw ? optNonNegInt(cw.estimatedTokensUsed ?? cw.tokenBreakdown?.totalTokens) : undefined;
        const mx = cw ? optNonNegInt(cw.maxContextTokens) : undefined;
        if (est !== undefined) preForkCw = { est, mx: mx > 0 ? mx : undefined };
        continue;
      }
      stepIndices = rawIdx.filter((idx) => idx >= forkBase).map((idx) => idx - forkBase);
    }
    const u = isObj(cm) && isObj(cm.usage) ? cm.usage : null;
    if (!u) continue;
    const modelKey = cm.model != null ? String(cm.model) : u.model != null ? String(u.model) : '';
    const rawDisplayName = isStr(cm.modelDisplayName) ? cm.modelDisplayName.trim() : '';
    const selectedFromMap =
      (modelLabelMap && modelKey && modelLabelMap.get(modelKey)) ||
      (modelLabelMap && isStr(cm.responseModel) && modelLabelMap.get(cm.responseModel)) ||
      '';
    const selectedModel = (isStr(cm.selectedModel) && cm.selectedModel.trim()) || rawDisplayName || selectedFromMap || '';
    const providerHint = rawDisplayName || selectedFromMap;
    const provider = normalizeApiProvider(u.apiProvider, {
      modelDisplayName: providerHint,
      responseModel: cm.responseModel,
      responseModelFull: cm.responseModelFull,
      customMetadata: cm.customMetadata,
    });
    const normUsage = {
      model: u.model, inputTokens: u.inputTokens, outputTokens: u.outputTokens, apiProvider: provider,
      ...(u.thinkingOutputTokens !== undefined ? { thinkingOutputTokens: u.thinkingOutputTokens } : {}),
      ...(u.responseOutputTokens !== undefined ? { responseOutputTokens: u.responseOutputTokens } : {}),
      ...(u.cacheWriteTokens !== undefined ? { cacheWriteTokens: u.cacheWriteTokens } : {}),
      ...(u.cacheReadTokens !== undefined ? { cacheReadTokens: u.cacheReadTokens } : {}),
      ...(isStr(u.messageId) && u.messageId ? { messageId: u.messageId } : {}),
      ...(isStr(u.responseId) && u.responseId ? { responseId: u.responseId } : {}),
    };
    const rawMetaSrc = isObj(cm.customMetadata) ? cm.customMetadata : null;
    const customMetadata = rawMetaSrc
      ? {
          ...(rawMetaSrc.used_claude !== undefined ? { used_claude: rawMetaSrc.used_claude } : {}),
          ...(rawMetaSrc.used_non_gemini_model !== undefined ? { used_non_gemini_model: rawMetaSrc.used_non_gemini_model } : {}),
          ...(isStr(rawMetaSrc.model_enum) && rawMetaSrc.model_enum ? { model_enum: rawMetaSrc.model_enum } : {}),
        }
      : null;
    const retryInfos = Array.isArray(cm.retryInfos)
      ? cm.retryInfos.filter((ri) => isObj(ri?.usage)).map((ri) => ({
          usage: {
            outputTokens: ri.usage.outputTokens,
            ...(ri.usage.responseOutputTokens !== undefined ? { responseOutputTokens: ri.usage.responseOutputTokens } : {}),
            ...(ri.usage.thinkingOutputTokens !== undefined ? { thinkingOutputTokens: ri.usage.thinkingOutputTokens } : {}),
          },
        }))
      : [];
    const csmCreated = protoTimestampToIso(csm?.createdAt);
    const rawStartIdx = optNonNegInt(csm?.startStepIndex);
    const csmStartIdx = rawStartIdx !== undefined ? (forkBase > 0 ? (rawStartIdx >= forkBase ? rawStartIdx - forkBase : 0) : rawStartIdx) : undefined;
    const csmCpIdx = optNonNegInt(csm?.checkpointIndex);
    const csmStepsCov = optNonNegInt(csm?.stepsCoveredByCheckpoint);
    const chatStartMetadata = csm
      ? {
          ...(csmCreated ? { createdAt: csmCreated } : {}),
          ...(csmStartIdx !== undefined ? { startStepIndex: csmStartIdx } : {}),
          ...(csmCpIdx !== undefined ? { checkpointIndex: csmCpIdx } : {}),
          ...(csmStepsCov !== undefined ? { stepsCoveredByCheckpoint: csmStepsCov } : {}),
          ...(cw ? { contextWindowMetadata: { estimatedTokensUsed: cw.estimatedTokensUsed ?? cw.tokenBreakdown?.totalTokens, maxContextTokens: cw.maxContextTokens } } : {}),
        }
      : undefined;
    const ttft = protoDurationToObject(cm.timeToFirstToken);
    const streamDur = protoDurationToObject(cm.streamingDuration);
    generatorMetadata.push({
      stepIndices,
      chatModel: {
        model: cm.model, usage: normUsage,
        ...(rawDisplayName ? { modelDisplayName: rawDisplayName } : {}),
        ...(selectedModel ? { selectedModel } : {}),
        ...(isStr(cm.responseModel) && cm.responseModel ? { responseModel: cm.responseModel } : {}),
        ...(isStr(cm.responseModelFull) && cm.responseModelFull ? { responseModelFull: cm.responseModelFull } : {}),
        ...(customMetadata && Object.keys(customMetadata).length ? { customMetadata } : {}),
        ...(retryInfos.length ? { retryInfos } : {}),
        ...(chatStartMetadata ? { chatStartMetadata } : {}),
        ...(ttft !== undefined ? { timeToFirstToken: ttft } : {}),
        ...(streamDur !== undefined ? { streamingDuration: streamDur } : {}),
      },
    });
  }
  return { generatorMetadata, preForkCw };
}

export const RENDERER_FORK_HELPERS_SRC = `
const nnInt = (v) => { if (v == null || v === '' || typeof v === 'boolean') return undefined; const n = Number(v); return Number.isSafeInteger(n) && n >= 0 ? n : undefined; };
const trimGuid = (v) => { const s = typeof v === 'string' ? v.trim() : ''; return guidRe.test(s) ? s.toLowerCase() : ''; };
const projectParentRefs = (rawRefs) => {
  if (!Array.isArray(rawRefs) || !rawRefs.length) return [];
  const out = [];
  for (let i = 0; i < rawRefs.length && out.length < 4; i += 1) {
    const r = rawRefs[i], rc = trimGuid(r && r.conversationId);
    if (!rc) continue;
    const si = nnInt(r.stepIndex), rt = nnInt(r.referenceType);
    out.push({ conversationId: rc, ...(si !== undefined ? { stepIndex: si } : {}), ...(rt !== undefined ? { referenceType: rt } : {}) });
  }
  return out;
};
const projectTrajMeta = (rawTm) => {
  if (!rawTm || typeof rawTm !== 'object') return undefined;
  const tmWs = Array.isArray(rawTm.workspaces) ? rawTm.workspaces.slice(0, 4).map((w) => {
    const f = typeof (w && w.workspaceFolderAbsoluteUri) === 'string' ? w.workspaceFolderAbsoluteUri.trim() : '';
    const gr = typeof (w && w.gitRootAbsoluteUri) === 'string' ? w.gitRootAbsoluteUri.trim() : '';
    return f || gr ? { ...(f ? { workspaceFolderAbsoluteUri: f } : {}), ...(gr ? { gitRootAbsoluteUri: gr } : {}) } : null;
  }).filter(Boolean) : [];
  const createdAt = ts(rawTm.createdAt), pid = trimGuid(rawTm.parentConversationId) || undefined, rid = trimGuid(rawTm.rootConversationId) || undefined, depth = nnInt(rawTm.nestingDepth);
  if (!tmWs.length && !createdAt && !pid && !rid && depth === undefined) return undefined;
  return { ...(tmWs.length ? { workspaces: tmWs } : {}), ...(createdAt ? { createdAt } : {}), ...(pid ? { parentConversationId: pid } : {}), ...(rid ? { rootConversationId: rid } : {}), ...(depth !== undefined ? { nestingDepth: depth } : {}) };
};
const isForkSum = (v) => {
  if (!v || typeof v !== 'object') return false;
  const tm = v.trajectoryMetadata;
  if (v.ephemeralFork === true || nnInt(v.trajectoryType) === 22 || nnInt(tm && tm.trajectoryType) === 22) return true;
  const refs = Array.isArray(v.parentReferences) ? v.parentReferences : Array.isArray(tm && tm.parentReferences) ? tm.parentReferences : null;
  return Boolean(refs && refs.some((r) => nnInt(r && r.referenceType) === 2));
};
const sliceForkRenderer = (traj, selfId, rawSteps, rawGms, contextWindowUsage, compactedAtStepIndices) => {
  const rawRefs = Array.isArray(traj.parentReferences) ? traj.parentReferences : [];
  const trajectoryType = nnInt(traj.trajectoryType);
  let forkStepIdx = -1;
  if (!traj._forkSliced && rawSteps.length) {
    for (let i = 0; i < rawRefs.length; i += 1) {
      const r = rawRefs[i], rc = trimGuid(r && r.conversationId);
      if (!rc || rc === selfId) continue;
      const si = nnInt(r.stepIndex);
      if (si !== undefined && (trajectoryType === 22 || nnInt(r.referenceType) === 2) && si > forkStepIdx) forkStepIdx = si;
    }
  }
  const forkBase = forkStepIdx >= 0 ? Math.min(rawSteps.length, forkStepIdx + 1) : 0;
  const rawTm = traj.metadata && typeof traj.metadata === 'object' ? traj.metadata : null;
  const forkCreatedSec = forkBase > 0 && rawTm ? tsSec(rawTm.createdAt) : 0;
  const getCm = (g) => g && ((g.metadata && g.metadata.case === 'chatModel' && g.metadata.value) || g.chatModel);
  let cwu = contextWindowUsage, cmp = compactedAtStepIndices, postGms = null, preForkCw = null;
  if (forkBase > 0) {
    if (cwu) cwu = { estimatedTokensUsed: cwu.estimatedTokensUsed, ...(cwu.maxContextTokens ? { maxContextTokens: cwu.maxContextTokens } : {}), ...(cwu.lastStepIndex !== undefined ? { lastStepIndex: Math.max(0, cwu.lastStepIndex - forkBase) } : {}), estimatedAfterCompaction: Boolean(cwu.estimatedAfterCompaction) };
    if (Array.isArray(cmp)) { const rb = cmp.filter((n) => n >= forkBase).map((n) => n - forkBase); cmp = rb.length ? rb : undefined; }
    postGms = [];
    for (let i = 0; i < rawGms.length; i += 1) {
      const g = rawGms[i], cm = getCm(g), csm = cm && cm.chatStartMetadata, cw = csm && csm.contextWindowMetadata;
      const rawIdx = Array.isArray(g && g.stepIndices) ? g.stepIndices.map(Number).filter((idx) => Number.isInteger(idx) && idx >= 0) : [];
      const keep = rawIdx.length > 0 ? rawIdx.some((idx) => idx >= forkBase) : forkCreatedSec > 0 && tsSec(csm && csm.createdAt) >= forkCreatedSec;
      if (!keep) {
        const est = cw ? nnInt(cw.estimatedTokensUsed ?? (cw.tokenBreakdown && cw.tokenBreakdown.totalTokens)) : undefined;
        const mx = cw ? nnInt(cw.maxContextTokens) : undefined;
        if (est !== undefined) preForkCw = { est, mx: mx > 0 ? mx : undefined };
        continue;
      }
      if (cm && cm.usage) postGms.push({ cm, si: rawIdx.filter((idx) => idx >= forkBase).map((idx) => idx - forkBase) });
    }
    if (!postGms.length && !cwu && preForkCw) cwu = { estimatedTokensUsed: preForkCw.est, ...(preForkCw.mx ? { maxContextTokens: preForkCw.mx } : {}), lastStepIndex: 0 };
  }
  return { forkBase, trajectoryType, rawTm, rawRefs, cwu, cmp, postGms, getCm };
};`;
