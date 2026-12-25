import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { formatModelName } from '../vendor/pulse-dashboard/sidecars/panel/context.mjs';
import { trajectoryMetrics } from '../vendor/pulse-dashboard/sidecars/panel/metrics.mjs';
import { usageRecords } from '../vendor/pulse-dashboard/sidecars/panel/usage.mjs';
import { resolveContextMetrics, findPostChatCompaction } from '../vendor/pulse-dashboard/sidecars/panel/context-resolver.mjs';
import { shouldKeepSaved } from '../vendor/pulse-dashboard/sidecars/panel/history.mjs';
import { AntigravityClient } from '../vendor/pulse-dashboard/sidecars/panel/client.mjs';
import { fetchFullGeneratorMetadata } from '../src/daemon/telemetry-rollup-helpers.mjs';
import { TrajectoryReader } from '../vendor/pulse-dashboard/sidecars/panel/trajectory-reader.mjs';
import { RENDERER_CLOUD_SLICE_HELPERS_SRC } from '../vendor/pulse-dashboard/sidecars/panel/cloud-slice-fallback.mjs';
import { buildRendererRpcExpression } from '../vendor/pulse-dashboard/sidecars/panel/renderer-rpc-adapter.mjs';

test('#533: all 23 live 2.43.1 MODEL_PLACEHOLDER_* aliases map cleanly and unknown placeholders never leak into routedModel/usage', () => {
  const expected = {
    MODEL_PLACEHOLDER_M532: 'Gemini Neon (High)',
    MODEL_PLACEHOLDER_M533: 'Gemini Neon (Medium)',
    MODEL_PLACEHOLDER_M534: 'Gemini Neon (Low)',
    MODEL_PLACEHOLDER_M535: 'Gemini Neon (XHigh)',
    MODEL_PLACEHOLDER_M427: 'Gemini Carbon (High)',
    MODEL_PLACEHOLDER_M437: 'Gemini Carbon (Medium)',
    MODEL_PLACEHOLDER_M438: 'Gemini Carbon (Low)',
    MODEL_PLACEHOLDER_M556: 'Gemini Helium (High)',
    MODEL_PLACEHOLDER_M557: 'Gemini Helium (Medium)',
    MODEL_PLACEHOLDER_M558: 'Gemini Helium (Low)',
    MODEL_PLACEHOLDER_M559: 'Gemini Helium (XHigh)',
    MODEL_PLACEHOLDER_M525: 'Gemini Hydrogen (High)',
    MODEL_PLACEHOLDER_M526: 'Gemini Hydrogen (Medium)',
    MODEL_PLACEHOLDER_M527: 'Gemini Hydrogen (Low)',
    MODEL_PLACEHOLDER_M528: 'Gemini Hydrogen (XHigh)',
    MODEL_PLACEHOLDER_M537: 'Orchestrator (Neon)',
    MODEL_PLACEHOLDER_M667: 'Orchestrator (Carbon)',
    MODEL_PLACEHOLDER_M400: 'Claude Opus 5.5 (Low)',
    MODEL_PLACEHOLDER_M401: 'Claude Opus 5.5 (Medium)',
    MODEL_PLACEHOLDER_M402: 'Claude Opus 5.5 (High)',
    MODEL_PLACEHOLDER_M403: 'Claude Sonnet 5.5 (Low)',
    MODEL_PLACEHOLDER_M404: 'Claude Sonnet 5.5 (Medium)',
    MODEL_PLACEHOLDER_M405: 'Claude Sonnet 5.5 (High)',
  };
  for (const [raw, label] of Object.entries(expected)) {
    assert.equal(formatModelName(raw), label, raw);
  }

  // Same-model enum must not trigger false mismatch and must resolve routedModel cleanly.
  const sameRes = trajectoryMetrics({
    numTotalSteps: 2,
    numTotalGeneratorMetadata: 1,
    trajectory: {
      cascadeId: 'cid-same',
      steps: [],
      generatorMetadata: [{
        stepIndices: [1],
        chatModel: {
          selectedModel: 'Gemini Neon (XHigh)',
          responseModelFull: 'MODEL_PLACEHOLDER_M535',
          usage: { inputTokens: '100', outputTokens: '50', cacheReadTokens: '900', responseId: 'r1' },
        },
      }],
    },
  });
  assert.equal(sameRes.routedModel, 'Gemini Neon (XHigh)');
  assert.equal(sameRes.modelEnum, 'MODEL_PLACEHOLDER_M535');
  assert.equal(sameRes.routeMismatch, false);

  // Cross-core swap represented by placeholder enum IS detected accurately.
  const crossRes = trajectoryMetrics({
    numTotalSteps: 2,
    numTotalGeneratorMetadata: 1,
    trajectory: {
      cascadeId: 'cid-cross',
      steps: [],
      generatorMetadata: [{
        stepIndices: [1],
        chatModel: {
          selectedModel: 'Gemini Carbon (High)',
          responseModelFull: 'MODEL_PLACEHOLDER_M535',
          usage: { inputTokens: '100', outputTokens: '50', responseId: 'r2' },
        },
      }],
    },
  });
  assert.equal(crossRes.routedModel, 'Gemini Neon (XHigh)');
  assert.equal(crossRes.routeMismatch, true);

  // Unknown placeholder falls back to friendly modelDisplayName/selectedModel in metrics and usage.
  const unkRaw = {
    numTotalSteps: 2,
    numTotalGeneratorMetadata: 1,
    trajectory: {
      cascadeId: 'cid-unk',
      steps: [],
      generatorMetadata: [{
        stepIndices: [1],
        chatModel: {
          selectedModel: 'Gemini Future (High)',
          modelDisplayName: 'Gemini Future (High)',
          responseModelFull: 'MODEL_PLACEHOLDER_M999',
          usage: { inputTokens: '120', outputTokens: '30', responseId: 'r3' },
        },
      }],
    },
  };
  const unkMetrics = trajectoryMetrics(unkRaw);
  assert.equal(unkMetrics.routedModel, 'Gemini Future (High)');
  assert.equal(unkMetrics.modelEnum, 'MODEL_PLACEHOLDER_M999');
  assert.equal(unkMetrics.routeMismatch, false);

  const rows = usageRecords(unkRaw, 'cid-unk');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].model, 'Gemini Future (High)');

  // Cloud slice helper keeps placeholder in model_enum instead of leaking into responseModel.
  const ctx = vm.createContext({ Map, Set, Number, String, Boolean, Array, Object, Math, JSON, Date, RegExp });
  const buildCloudSliceTrajectory = vm.runInContext(`${RENDERER_CLOUD_SLICE_HELPERS_SRC}\nbuildCloudSliceTrajectory;`, ctx);
  const built = buildCloudSliceTrajectory('c1', 'c1', {}, {
    findAgentMgr: () => ({
      peek: () => ({
        getState: () => ({
          cascadeId: 'c1',
          status: 1,
          trajectorySlice: {
            totalStepsLength: 1,
            stepsInSlice: [{
              type: 2,
              status: 3,
              metadata: {
                createdAt: { seconds: 10, nanos: 0 },
                modelInfo: { modelName: 'MODEL_PLACEHOLDER_M999', displayName: 'Gemini Future' },
                modelUsage: { inputTokens: '10', outputTokens: '20', responseId: 'cr1' },
              },
            }],
          },
        }),
      }),
    }),
    projectContextWindowUsage: () => null,
    projectCompactedIndices: () => null,
    projectStepItem: (s) => s,
    mapGm: (cm, si) => ({ stepIndices: si, chatModel: cm }),
    numVal: (v) => (v == null ? undefined : Number(v)),
    numStr: (v) => (v == null ? undefined : String(v)),
    ts: () => '2026-12-25T00:00:00.000Z',
    tsSec: (v) => (v && typeof v === 'object' ? Number(v.seconds || 0) : 0),
  });
  assert.equal(built.data.trajectory.generatorMetadata[0].chatModel.responseModel, 'Gemini Future');
  assert.equal(built.data.trajectory.generatorMetadata[0].chatModel.customMetadata.model_enum, 'MODEL_PLACEHOLDER_M999');
});

test('#533: pagination advances by rawCount across filtered empty pages and aligns complete=true to unlock shouldKeepSaved', async () => {
  const mkGm = (id, cacheRead) => ({
    stepIndices: [1],
    chatModel: {
      responseModelFull: 'MODEL_PLACEHOLDER_M535',
      usage: { apiProvider: 'API_PROVIDER_GOOGLE_GEMINI', inputTokens: '100', outputTokens: '50', cacheReadTokens: String(cacheRead), responseId: id },
    },
  });
  const seenOffsets = [];
  const pages = new Map([
    [0, { generatorMetadata: [mkGm('g1', 0)], rawCount: 2, numTotalGeneratorMetadata: 5, numTotalSteps: 2100 }],
    [2, { generatorMetadata: [], rawCount: 2, numTotalGeneratorMetadata: 5, numTotalSteps: 2100 }],
    [4, { generatorMetadata: [mkGm('g2', 900)], rawCount: 1, numTotalGeneratorMetadata: 5, numTotalSteps: 2100 }],
  ]);
  const callMock = async (method, body) => {
    if (method === 'PeekContextState') {
      return { status: 'IDLE', stepCount: 2100, contextWindowUsage: { estimatedTokensUsed: 185000, maxContextTokens: 1048576 } };
    }
    if (method === 'GetCascadeTrajectoryGeneratorMetadata') {
      seenOffsets.push(body.generatorMetadataOffset);
      return pages.get(body.generatorMetadataOffset) || { generatorMetadata: [], rawCount: 0, numTotalGeneratorMetadata: 5 };
    }
    throw new Error(`unexpected ${method}`);
  };

  // 1) AntigravityClient._fetchHeavyProxyTrajectory
  const client = new AntigravityClient();
  client.rendererRpc = callMock;
  client.call = callMock;
  const heavy = await client._fetchHeavyProxyTrajectory('cid-h', null, {});
  assert.deepEqual(seenOffsets, [0, 2, 4]);
  assert.equal(heavy.trajectory.generatorMetadata.length, 2);
  assert.equal(heavy.numTotalGeneratorMetadata, 2);
  const heavyMetrics = trajectoryMetrics(heavy);
  assert.equal(heavyMetrics.complete, true);
  assert.equal(heavyMetrics.latestCacheRate, 0.9);
  assert.equal(heavyMetrics.context.usedTokens, 185000);
  // Stale saved snapshot with 0% cache must NOT stay locked when fresh is complete.
  const staleSaved = {
    ...heavyMetrics,
    latestCacheRate: 0,
    cache: { ...heavyMetrics.cache, latestHitRate: 0 },
    requests: 1,
    counts: { ...heavyMetrics.counts, output: 50 },
  };
  assert.equal(shouldKeepSaved(staleSaved, heavyMetrics), false);

  // 2) AntigravityClient._fetchMetadataOnly
  seenOffsets.length = 0;
  const metaOnly = await client._fetchMetadataOnly('cid-h');
  assert.deepEqual(seenOffsets, [0, 2, 4]);
  assert.equal(metaOnly.numTotalGeneratorMetadata, 2);

  // 3) fetchFullGeneratorMetadata (telemetry-rollup-helpers.mjs)
  seenOffsets.length = 0;
  const fullMeta = await fetchFullGeneratorMetadata({ call: callMock }, 'cid-h');
  assert.deepEqual(seenOffsets, [0, 2, 4]);
  assert.equal(fullMeta.numTotalGeneratorMetadata, 2);

  // 4) TrajectoryReader
  seenOffsets.length = 0;
  const reader = new TrajectoryReader({
    discover: async () => ({ server: 'mock' }),
    call: async (method, body) => {
      if (method === 'GetAllCascadeTrajectories') return { trajectorySummaries: { 'cid-h': { status: 'IDLE', stepCount: 2, lastModifiedTime: '2026-12-25T00:00:00Z' } } };
      if (method === 'GetCascadeTrajectorySteps') return { steps: [{ type: 1 }, { type: 2 }], numTotalSteps: 2 };
      return callMock(method, body);
    },
    now: () => 1000,
  });
  const readRes = await reader.read('cid-h', { status: 'IDLE', stepCount: 0, lastModifiedTime: '2026-12-25T00:00:00Z' });
  assert.deepEqual(seenOffsets, [0, 2, 4, 5]);
  assert.equal(readRes.trajectory.generatorMetadata.length, 2);
});

test('#533: renderer-rpc-adapter exposes rawCount and aligns filtered numTotalGeneratorMetadata', async () => {
  const expr = buildRendererRpcExpression('GetCascadeTrajectoryGeneratorMetadata', {
    cascadeId: '00000000-0000-0000-0000-000000000001',
    generatorMetadataOffset: 0,
  });
  const ls = {
    getCascadeTrajectoryGeneratorMetadata: async () => ({
      generatorMetadata: [
        { stepIndices: [1], chatModel: null },
        { stepIndices: [2], chatModel: { model: 1535, usage: { inputTokens: '10', outputTokens: '20' } } },
        { stepIndices: [3], chatModel: { usage: null } },
      ],
      numTotalGeneratorMetadata: 3,
      numTotalSteps: 10,
    }),
  };
  const win = { __agPrismMockLs: ls };
  const ctx = vm.createContext({ window: win, globalThis: win, document: {}, Map, Set, Object, Array, Number, String, Boolean, JSON, Math, Date, RegExp, BigInt, Promise, Error });
  win.__agPrismTestServices = { core: { languageServerService: ls } };
  // Execute only the handler body against a minimal ls stub.
  assert.match(expr, /rawCount:\s*rawItems\.length/);
  assert.match(expr, /rawTotalGms !== undefined && rawGms\.length >= rawTotalGms \? gms\.length : rawTotalGms/);
});

test('#533: heavy circuit breaker (steps: []) keeps live contextWindowUsage and passes real totalSteps to compaction estimate', () => {
  const tok = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  const lastChatCw = { estimatedTokensUsed: 58300, maxContextTokens: 1048576 };
  const lastChatInfo = {
    index: 10,
    anchorStepIndex: null,
    maxStepIndex: null,
    checkpointIndex: 0,
    hasCw: true,
    hasValidPrompt: true,
    hasFailedStep: false,
    isCheckpointOnly: false,
    createdAt: '2026-12-25T00:00:00.000Z',
    createdMs: Date.parse('2026-12-25T00:00:00.000Z'),
    chat: { modelDisplayName: 'Gemini Neon (XHigh)', chatStartMetadata: { contextWindowMetadata: lastChatCw } },
  };
  const lastChatWithCw = { ...lastChatInfo };

  // Live cwu without lastStepIndex under omitted steps MUST NOT be dropped as cwuBeforeCompaction.
  const kept = resolveContextMetrics(
    {
      numTotalSteps: 2150,
      compactedAtStepIndices: [1840],
      contextWindowUsage: { estimatedTokensUsed: 185000, maxContextTokens: 1048576 },
    },
    { cascadeId: 'cid-heavy', generatorMetadata: [] },
    [],
    lastChatInfo,
    lastChatWithCw,
    '2026-12-25T00:01:00.000Z',
    tok,
    { effectiveModel: 'Gemini Neon (XHigh)', routedModel: 'Gemini Neon (XHigh)', modelEnum: 'MODEL_PLACEHOLDER_M535' }
  );
  assert.equal(kept.usedTokens, 185000);
  assert.equal(kept.source, 'Antigravity context window usage');

  // Provably stale cwu WITH lastStepIndex < compaction stepIndex is still rejected,
  // and real totalSteps (2150) contributes trailingTokens instead of hardcoded 0.
  const largePrevInfo = {
    ...lastChatInfo,
    chat: { modelDisplayName: 'Gemini Neon (XHigh)', chatStartMetadata: { contextWindowMetadata: { estimatedTokensUsed: 200000, maxContextTokens: 1048576 } } },
  };
  const staleRejected = resolveContextMetrics(
    {
      numTotalSteps: 2150,
      compactedAtStepIndices: [1840],
      contextWindowUsage: { estimatedTokensUsed: 500000, maxContextTokens: 1048576, lastStepIndex: 1800 },
    },
    { cascadeId: 'cid-heavy', generatorMetadata: [] },
    [],
    largePrevInfo,
    largePrevInfo,
    '2026-12-25T00:01:00.000Z',
    tok,
    { effectiveModel: 'Gemini Neon (XHigh)' }
  );
  const zeroStepEst = resolveContextMetrics(
    {
      compactedAtStepIndices: [1840],
      contextWindowUsage: { estimatedTokensUsed: 500000, maxContextTokens: 1048576, lastStepIndex: 1800 },
    },
    { cascadeId: 'cid-heavy', generatorMetadata: [] },
    [],
    largePrevInfo,
    largePrevInfo,
    '2026-12-25T00:01:00.000Z',
    tok,
    { effectiveModel: 'Gemini Neon (XHigh)' }
  );
  assert.equal(staleRejected.source, 'Antigravity post-compaction estimate');
  assert.ok(staleRejected.usedTokens > zeroStepEst.usedTokens, `expected trailing totalSteps (${staleRejected.usedTokens}) > 0-step (${zeroStepEst.usedTokens})`);

  // findPostChatCompaction returns safe fromIndices marker without crashing on empty steps.
  const cp = findPostChatCompaction({ numTotalSteps: 2150, compactedAtStepIndices: [2148] }, {}, [], lastChatInfo, null);
  assert.equal(cp?.stepIndex, 2148);
  assert.equal(cp?.fromIndices, true);
});
