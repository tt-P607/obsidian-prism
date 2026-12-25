// Cloud session passive in-memory telemetry projection (split from renderer-rpc-adapter.mjs for Law 2 size ratchet).
// Strictly read-only & privacy-redacted: extracts only numeric counts, timestamps, booleans, and model identifiers
// from AgentManager trajectorySlice without making any extra network requests.

export const RENDERER_CLOUD_SLICE_HELPERS_SRC = `
const isCloudUnimpErr = (err) => /cloudproxy.*unimplemented|getconversation.*unimplemented|\\bunimplemented\\b/i.test(String((err && err.message) || err || ''));
const getCloudFallbackMap = (g) => {
  if (!g) return null;
  if (g.__agPrismCloudFallbackCids instanceof Map) return g.__agPrismCloudFallbackCids;
  const m = new Map();
  try { Object.defineProperty(g, '__agPrismCloudFallbackCids', { value: m, configurable: true, writable: true, enumerable: false }); }
  catch { try { g.__agPrismCloudFallbackCids = m; } catch { return null; } }
  return m;
};
const diffProtoDur = (startTs, endTs, tsSec) => {
  if (startTs === undefined || startTs === null || endTs === undefined || endTs === null) return undefined;
  let diff = NaN;
  if (typeof startTs === 'object' && startTs.seconds !== undefined && typeof endTs === 'object' && endTs.seconds !== undefined) {
    diff = (Number(endTs.seconds) - Number(startTs.seconds)) + (Number(endTs.nanos ?? 0) - Number(startTs.nanos ?? 0)) / 1e9;
  } else {
    const a = tsSec(startTs), b = tsSec(endTs);
    if (a > 0 && b > 0) diff = b - a;
  }
  if (!Number.isFinite(diff) || diff < 0) return undefined;
  let sec = Math.floor(diff), ns = Math.round((diff - sec) * 1e9);
  if (ns >= 1e9) { sec += 1; ns -= 1e9; }
  return { seconds: sec, nanos: ns };
};
const mapProvVal = (v) => {
  if (typeof v === 'string' && /GOOGLE_GEMINI|OPENAI|ANTHROPIC/i.test(v)) return v;
  const n = Number(v);
  if (n === 24) return 'API_PROVIDER_GOOGLE_GEMINI';
  if (n === 26) return 'API_PROVIDER_ANTHROPIC';
  return '';
};
const resolveCloudProv = (mu, mi) => mapProvVal(mu && mu.apiProvider) || mapProvVal(mi && mi.apiProvider) || (typeof (mu && mu.apiProvider) === 'string' ? mu.apiProvider : '');
const pickStepCase = (s) => {
  const c = s && s.step && s.step.case;
  if (c) return c;
  if (s && s.checkpoint && typeof s.checkpoint === 'object') return 'checkpoint';
  if (Number(s && s.type) === 23) return 'checkpoint';
  if (s && s.plannerResponse) return 'plannerResponse';
  return '';
};
const buildCloudSliceTrajectory = (cid, lowerCid, params, h) => {
  const { findAgentMgr, projectContextWindowUsage, projectCompactedIndices, projectStepItem, mapGm, numVal, numStr, ts, tsSec } = h;
  try {
    const mgr = findAgentMgr();
    if (!mgr) return null;
    const prov = mgr.peek(cid) || mgr.peek(lowerCid);
    const st = prov && typeof prov.getState === 'function' ? prov.getState() : null;
    const slice = st && st.trajectorySlice;
    if (!st || !slice || typeof slice !== 'object') return null;
    const rawSteps = Array.isArray(slice.stepsInSlice) ? slice.stepsInSlice : Array.isArray(slice.steps) ? slice.steps : [];
    const rawGms = Array.isArray(slice.generatorMetadatasInSlice) ? slice.generatorMetadatasInSlice : Array.isArray(slice.generatorMetadata) ? slice.generatorMetadata : [];
    const cwu = projectContextWindowUsage(st.contextWindowUsage);
    if (!rawSteps.length && !rawGms.length && !cwu) return null;
    const totalSteps = numVal(slice.totalStepsLength) ?? rawSteps.length;
    const explicitStart = numVal(slice.startIndex);
    const sliceStart = explicitStart !== undefined && explicitStart >= 0 ? explicitStart : (totalSteps > rawSteps.length ? totalSteps - rawSteps.length : 0);
    const rawStatus = typeof st.status === 'bigint' ? Number(st.status) : st.status;
    const rawCmp = projectCompactedIndices(st.compactedAtStepIndices || st.compactionInfo);
    const compactedAtStepIndices = rawCmp && sliceStart > 0
      ? (() => { const r = rawCmp.filter((idx) => idx >= sliceStart).map((idx) => idx - sliceStart); return r.length ? r : undefined; })()
      : rawCmp;
    const steps = rawSteps.map(projectStepItem);
    const gms = [];
    const coveredSteps = new Set();
    const getSliceCm = (gm) => (gm && gm.chatModel) || (gm && gm.metadata && gm.metadata.case === 'chatModel' ? gm.metadata.value : null);
    for (let i = 0; i < rawGms.length; i += 1) {
      const g = rawGms[i], cm = getSliceCm(g);
      if (!cm || !cm.usage) continue;
      const rawIdx = Array.isArray(g.stepIndices) ? g.stepIndices.map(Number).filter((n) => Number.isInteger(n) && n >= 0) : [];
      const mappedIdx = rawIdx.map((n) => (sliceStart > 0 && n >= sliceStart ? n - sliceStart : n)).filter((n) => n >= 0 && n < steps.length);
      const si = mappedIdx.length ? mappedIdx : rawIdx.filter((n) => n < steps.length);
      for (let k = 0; k < si.length; k += 1) coveredSteps.add(si[k]);
      const u = cm.usage, provStr = resolveCloudProv(u, cm.modelInfo);
      gms.push(mapGm({ ...cm, usage: { ...u, apiProvider: provStr || u.apiProvider } }, si, 0));
    }
    for (let i = 0; i < rawSteps.length; i += 1) {
      if (coveredSteps.has(i)) continue;
      const s = rawSteps[i], m = (s && s.metadata) || {};
      const mu = m.modelUsage;
      if (!mu || typeof mu !== 'object') continue;
      const mi = m.modelInfo && typeof m.modelInfo === 'object' ? m.modelInfo : {};
      const req = m.requestedModel;
      const reqLabel = typeof req === 'string' && req.trim()
        ? req.trim()
        : req && typeof req === 'object'
          ? (typeof req.displayName === 'string' && req.displayName.trim()) || (typeof req.modelName === 'string' && req.modelName.trim()) || (typeof req.model === 'string' && req.model.trim()) || undefined
          : undefined;
      const reqModel = typeof req === 'string' || typeof req === 'number' ? req : req && typeof req === 'object' ? (req.model ?? req.modelName) : undefined;
      const maxTok = numVal(mi.maxTokens);
      const provStr = resolveCloudProv(mu, mi);
      const miName = typeof mi.modelName === 'string' && mi.modelName.trim() ? mi.modelName.trim() : undefined;
      const miDisp = typeof mi.displayName === 'string' && mi.displayName.trim() ? mi.displayName.trim() : undefined;
      const miPlaceholder = Boolean(miName && /^model_placeholder_/i.test(miName));
      const safeMiName = miName && !miPlaceholder ? miName : undefined;
      const routedSafe = safeMiName || miDisp || reqLabel || miName;
      gms.push({
        stepIndices: [i],
        chatModel: {
          model: typeof reqModel === 'string' && reqModel.trim() ? reqModel.trim() : numVal(reqModel ?? mu.model),
          modelDisplayName: miDisp || safeMiName,
          ...(miPlaceholder ? { customMetadata: { model_enum: miName } } : {}),
          ...(reqLabel ? { selectedModel: reqLabel } : {}),
          responseModel: routedSafe,
          responseModelFull: routedSafe,
          timeToFirstToken: diffProtoDur(m.createdAt, m.viewableAt, tsSec),
          streamingDuration: diffProtoDur(m.viewableAt, m.finishedGeneratingAt || m.lastCompletedChunkAt || m.completedAt, tsSec),
          usage: {
            model: numVal(mu.model),
            inputTokens: numStr(mu.inputTokens),
            outputTokens: numStr(mu.outputTokens),
            thinkingOutputTokens: numStr(mu.thinkingOutputTokens),
            responseOutputTokens: numStr(mu.responseOutputTokens),
            cacheWriteTokens: numStr(mu.cacheWriteTokens),
            cacheReadTokens: numStr(mu.cacheReadTokens),
            apiProvider: provStr,
            messageId: typeof mu.messageId === 'string' ? mu.messageId : undefined,
            responseId: typeof mu.responseId === 'string' ? mu.responseId : undefined,
          },
          retryInfos: [],
          chatStartMetadata: {
            createdAt: ts(m.createdAt),
            ...(maxTok !== undefined && maxTok > 0 ? { contextWindowMetadata: { maxContextTokens: maxTok } } : {}),
          },
        },
      });
    }
    const lRaw = rawSteps.length > 0 ? rawSteps[rawSteps.length - 1] : null, lM = (lRaw && lRaw.metadata) || {};
    const lGm = gms.length > 0 ? gms[gms.length - 1] : null, lU = lGm && lGm.chatModel && lGm.chatModel.usage;
    const lastStepSig = ['cloud', rawStatus ?? '', totalSteps, rawSteps.length, gms.length, tsSec(lM.completedAt) + ':' + tsSec(lM.startedAt) + ':' + tsSec(lM.createdAt), lU ? (lU.inputTokens || '') + ':' + (lU.outputTokens || '') : '', cwu ? cwu.estimatedTokensUsed + ':' + (cwu.maxContextTokens ?? '') + ':' + (cwu.estimatedAfterCompaction ? 1 : 0) : '', compactedAtStepIndices ? compactedAtStepIndices.length + ':' + compactedAtStepIndices[compactedAtStepIndices.length - 1] : ''].join('|');
    if (params.force !== true && typeof params.lastStepSig === 'string' && params.lastStepSig && params.lastStepSig === lastStepSig && (params.lastStepCount === totalSteps || params.lastStepCount === rawSteps.length)) {
      return { ok: true, data: { unchanged: true, status: rawStatus, numTotalSteps: totalSteps, numTotalGeneratorMetadata: gms.length, lastStepSig, cloudSliceFallback: true, ...(cwu ? { contextWindowUsage: cwu } : {}), ...(compactedAtStepIndices ? { compactedAtStepIndices } : {}) } };
    }
    const dataObj = {
      status: rawStatus,
      numTotalSteps: totalSteps,
      numTotalGeneratorMetadata: gms.length,
      lastStepSig,
      cloudSliceFallback: true,
      ...(cwu ? { contextWindowUsage: cwu } : {}),
      ...(compactedAtStepIndices ? { compactedAtStepIndices } : {}),
      trajectory: { cascadeId: st.cascadeId || cid, steps, generatorMetadata: gms },
    };
    return steps.length >= 256 || gms.length >= 128 ? { ok: true, packed: JSON.stringify(dataObj) } : { ok: true, data: dataObj };
  } catch {
    return null;
  }
};
`;
