import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

import {
  buildRendererRpcExpression,
  normalizeRendererTrajectory,
} from '../vendor/pulse-dashboard/sidecars/panel/renderer-rpc-adapter.mjs';
import { trajectoryMetrics } from '../vendor/pulse-dashboard/sidecars/panel/metrics.mjs';
import { safeMetrics, shouldKeepSaved, reconcileMetrics } from '../vendor/pulse-dashboard/sidecars/panel/history.mjs';
import { AntigravityClient } from '../vendor/pulse-dashboard/sidecars/panel/client.mjs';
import { TrajectoryReader } from '../vendor/pulse-dashboard/sidecars/panel/trajectory-reader.mjs';
import { TrajectoryJson } from '../vendor/pulse-dashboard/sidecars/panel/trajectory-json.mjs';
import { invokeRendererLsRpc } from '../src/daemon/telemetry-scope.mjs';
import {
  fetchBackendTrajectorySummaries,
  fetchUsageRollupBatch,
} from '../src/daemon/telemetry-service.mjs';
import {
  loadUsageDiskCache,
  flushUsageDiskCache,
} from '../src/daemon/telemetry-cache.mjs';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const usageCore = require(path.join(ROOT, 'usage-core.js'));

const MAIN_CID = '11111111-aaaa-4111-8111-111111111111';
const BTW_CID_1 = '22222222-bbbb-4222-8222-222222222222';
const BTW_CID_2 = '33333333-cccc-4333-8333-333333333333';

test('Renderer RPC & normalizeRendererTrajectory preserve /btw metadata.workspaces & parentReferences, fetchUsageRollupBatch inherits workspace & self-heals legacy cache once', async () => {
  // 1) In-renderer RPC projection & normalizeRendererTrajectory
  const rawLsTrajectory = {
    status: 3,
    numTotalSteps: 2,
    numTotalGeneratorMetadata: 1,
    trajectory: {
      cascadeId: BTW_CID_1,
      metadata: {
        workspaces: [
          { workspaceFolderAbsoluteUri: 'file:///C:/Users/dev/workspace/demo-project', gitRootAbsoluteUri: 'file:///C:/Users/dev/workspace/demo-project', extraSecret: 'STRIP_ME' },
        ],
        createdAt: { seconds: 1796500000n, nanos: 0 },
        parentConversationId: '',
        rootConversationId: MAIN_CID,
        nestingDepth: 0,
        secretTitle: 'MUST_NOT_LEAK',
      },
      parentReferences: [
        { conversationId: MAIN_CID, snippet: 'PRIVATE_PROMPT_TEXT' },
        { conversationId: 'not-a-guid' },
      ],
      steps: [
        {
          type: 2,
          status: 3,
          step: { case: 'plannerResponse', value: { response: 'SECRET_ANSWER_BODY', toolCalls: [] } },
          metadata: { createdAt: { seconds: 1796500000, nanos: 0 }, completedAt: { seconds: 1796500005, nanos: 0 } },
        },
      ],
      generatorMetadata: [
        {
          stepIndices: [0],
          metadata: {
            case: 'chatModel',
            value: {
              model: 1001,
              modelDisplayName: 'Gemini 4',
              usage: { inputTokens: 1000n, outputTokens: 200n, cacheReadTokens: 8000n, cacheWriteTokens: 500n, apiProvider: 24 },
            },
          },
        },
      ],
    },
  };

  const sandbox = {
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    WeakRef,
    JSON,
    RegExp,
    document: {
      getElementById: () => ({
        __reactContainer$test: {
          memoizedProps: {
            value: {
              getUserStatus: async () => ({}),
              getCascadeTrajectory: async () => rawLsTrajectory,
            },
          },
          child: null,
          sibling: null,
        },
      }),
    },
    location: { href: 'http://localhost/' },
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;

  const fullExpr = buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: BTW_CID_1 });
  const rpcRes = await vm.runInNewContext(fullExpr, sandbox);
  assert.equal(rpcRes.ok, true);
  assert.equal(rpcRes.data.trajectory.metadata.workspaces.length, 1);
  assert.equal(rpcRes.data.trajectory.metadata.workspaces[0].workspaceFolderAbsoluteUri, 'file:///C:/Users/dev/workspace/demo-project');
  assert.equal(rpcRes.data.trajectory.metadata.workspaces[0].extraSecret, undefined);
  assert.equal(rpcRes.data.trajectory.metadata.secretTitle, undefined);
  assert.equal(rpcRes.data.trajectory.metadata.rootConversationId, MAIN_CID);
  assert.deepEqual(JSON.parse(JSON.stringify(rpcRes.data.trajectory.parentReferences)), [{ conversationId: MAIN_CID }]);
  assert.equal(JSON.stringify(rpcRes.data).includes('PRIVATE_PROMPT_TEXT'), false);
  assert.equal(JSON.stringify(rpcRes.data).includes('SECRET_ANSWER_BODY'), false);

  // Unchanged incremental path must remain lightweight
  const unchExpr = buildRendererRpcExpression('GetCascadeTrajectory', {
    cascadeId: BTW_CID_1,
    lastStepCount: 2,
    lastStepSig: rpcRes.data.lastStepSig,
  });
  const unchRes = await vm.runInNewContext(unchExpr, sandbox);
  assert.equal(unchRes.ok, true);
  assert.equal(unchRes.data.unchanged, true);
  assert.equal(unchRes.data.trajectory, undefined);

  // normalizeRendererTrajectory preserves metadata & parentReferences
  const norm = normalizeRendererTrajectory(rpcRes.data, BTW_CID_1);
  assert.equal(norm.trajectory.metadata.workspaces[0].workspaceFolderAbsoluteUri, 'file:///C:/Users/dev/workspace/demo-project');
  assert.deepEqual(norm.trajectory.parentReferences, [{ conversationId: MAIN_CID }]);

  // 2) fetchUsageRollupBatch: workspace via metadata.workspaces, parentReferences fallback, and one-time legacy diskCache self-heal
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-btw-cache-'));
  const cacheFile = path.join(tmpDir, 'usage-cache.json');
  try {
    const legacyRec = {
      cascadeId: BTW_CID_1,
      stepCount: 2,
      lastModifiedSec: 1796500005,
      dbMtimeSec: 1796500005,
      dbSize: 4096,
      gmCount: 1,
      subagent: false,
      workspace: '',
      parentId: '',
      calls: 1,
      days: {
        '2026-12-06': {
          calls: 1,
          input: 1000,
          output: 200,
          cacheRead: 8000,
          cacheWrite: 500,
          total: 9700,
          hours: { 10: 1 },
          models: { 'Gemini 4': { calls: 1, input: 1000, output: 200, cacheRead: 8000, cacheWrite: 500, total: 9700 } },
        },
      },
    };
    fs.writeFileSync(cacheFile, JSON.stringify({
      version: 2,
      scopes: {
        local: {
          [BTW_CID_1]: {
            stepCount: 2,
            lastModifiedSec: 1796500005,
            dbMtimeSec: 1796500005,
            dbSize: 4096,
            record: legacyRec,
          },
        },
      },
    }), 'utf8');

    const trajFetchCounts = new Map();
    const mockClient = {
      server: { mode: 'renderer-proxy', scopeKey: 'local' },
      call: async (method) => {
        if (method === 'GetAllCascadeTrajectories') {
          return {
            trajectorySummaries: {
              [MAIN_CID]: {
                summary: 'Main demo chat',
                stepCount: 4,
                lastModifiedTime: '2026-12-06T10:00:00.000Z',
                workspaces: [{ workspaceFolderAbsoluteUri: 'file:///C:/Users/dev/workspace/demo-project' }],
              },
            },
          };
        }
        return {};
      },
      trajectory: async (cid) => {
        const key = cid.toLowerCase();
        trajFetchCounts.set(key, (trajFetchCounts.get(key) || 0) + 1);
        if (key === BTW_CID_1) return norm;
        if (key === BTW_CID_2) {
          // No metadata.workspaces -> must inherit workspace from parentReferences -> MAIN_CID while keeping subagent: false
          return normalizeRendererTrajectory({
            ...rpcRes.data,
            trajectory: {
              ...rpcRes.data.trajectory,
              cascadeId: BTW_CID_2,
              metadata: { createdAt: { seconds: 1796500010, nanos: 0 }, nestingDepth: 0 },
              parentReferences: [{ conversationId: MAIN_CID }],
            },
          }, BTW_CID_2);
        }
        return norm;
      },
    };

    const tel = {
      _rootDir: ROOT,
      _usageCacheFile: cacheFile,
      ensureLsClient: async () => mockClient,
      discoverLocalAppConversations: async () => ({
        conversations: [
          { id: BTW_CID_1, dbMtimeMs: 1796500005 * 1000, dbSize: 4096 },
          { id: BTW_CID_2, dbMtimeMs: 1796500010 * 1000, dbSize: 2048 },
        ],
      }),
    };

    // First list-summaries: legacy BTW_CID_1 must NOT be marked diskUnchanged so Home Studio triggers fetch-batch
    const sumRes1 = await fetchUsageRollupBatch(tel, [], { action: 'list-summaries' });
    const btwSum1 = sumRes1.summaries.find((s) => s.id === BTW_CID_1);
    assert.ok(btwSum1, 'legacy /btw must appear in local summaries');
    assert.notEqual(btwSum1.diskUnchanged, true, 'legacy empty-workspace /btw must bypass diskUnchanged once');
    assert.ok(btwSum1.stepCount > 2, 'bumped stepCount forces Home Studio staleIds refresh');

    // First fetch-batch: self-heals BTW_CID_1 (metadata.workspaces) and resolves BTW_CID_2 (parentReferences)
    const batch1 = await fetchUsageRollupBatch(tel, [
      { id: BTW_CID_1, stepCount: btwSum1.stepCount, lastModifiedSec: 1796500005 },
      { id: BTW_CID_2, stepCount: 0, lastModifiedSec: 1796500010, dbMtimeSec: 1796500010, dbSize: 2048 },
    ]);
    const rec1 = batch1.records.find((r) => r.id === BTW_CID_1);
    const rec2 = batch1.records.find((r) => r.id === BTW_CID_2);
    assert.equal(rec1.workspace, 'demo-project');
    assert.equal(rec1.record.workspace, 'demo-project');
    assert.equal(rec1.record.subagent, false);
    assert.equal(rec1.record.parentId, '');
    assert.equal(rec1.record.dbMtimeSec, 1796500005);
    assert.equal(rec1.record.dbSize, 4096);

    assert.equal(rec2.workspace, 'demo-project', 'BTW_CID_2 must inherit workspace from parentReferences');
    assert.equal(rec2.record.workspace, 'demo-project');
    assert.equal(rec2.record.subagent, false, '/btw must stay subagent: false');
    assert.equal(rec2.record.parentId, '', '/btw must keep empty parentId');
    assert.equal(trajFetchCounts.get(BTW_CID_1), 1);
    assert.equal(trajFetchCounts.get(BTW_CID_2), 1);

    // Persist and verify disk cache stored wsResolved: 1
    flushUsageDiskCache(tel);
    const savedJson = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    assert.equal(savedJson.scopes.local[BTW_CID_1].wsResolved, 1);
    assert.equal(savedJson.scopes.local[BTW_CID_1].record.workspace, 'demo-project');
    assert.equal(savedJson.scopes.local[BTW_CID_2].wsResolved, 1);

    // Reload from disk and verify second list-summaries & fetch-batch hit cache with 0 RPC calls
    tel._usageDiskCache = null;
    loadUsageDiskCache(tel);
    const sumRes2 = await fetchUsageRollupBatch(tel, [], { action: 'list-summaries' });
    const btwSum2 = sumRes2.summaries.find((s) => s.id === BTW_CID_1);
    assert.equal(btwSum2.diskUnchanged, true, 'healed /btw must be diskUnchanged on subsequent runs');
    assert.equal(btwSum2.workspace, 'demo-project');

    const batch2 = await fetchUsageRollupBatch(tel, [
      { id: BTW_CID_1, stepCount: btwSum2.stepCount, lastModifiedSec: btwSum2.lastModifiedSec, dbMtimeSec: 1796500005, dbSize: 4096 },
      { id: BTW_CID_2, stepCount: 2, lastModifiedSec: 1796500010, dbMtimeSec: 1796500010, dbSize: 2048 },
    ]);
    assert.equal(batch2.records.length, 2);
    assert.equal(trajFetchCounts.get(BTW_CID_1), 1, 'healed /btw must not re-fetch on second run');
    assert.equal(trajFetchCounts.get(BTW_CID_2), 1, 'cached /btw must not re-fetch on second run');

    // Verify aggregateUsageRollup under workspace filter 'demo-project' includes /btw cache hit rate & tokens
    const agg = usageCore.aggregateUsageRollup([rec1.record, rec2.record], { workspace: 'demo-project', range: 'all' });
    assert.equal(agg.sessions, 2);
    assert.equal(agg.subagentSessions, 0);
    assert.equal(agg.calls, 2);
    assert.equal(agg.cacheReadTokens, 16000);
    assert.ok(agg.cacheHitRate > 0.8, `expected >80% cacheHitRate, got ${agg.cacheHitRate}`);
    assert.equal(agg.tokens, 19400);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ephemeralFork 13,776-step trajectory slicing, rebasing, inherited context, Home Studio zero double-billing, packed >=256 fast transfer & HTTP TrajectoryReader fallback', async () => {
  const FORK_IDX = 13772;
  const TOTAL_RAW_STEPS = 13776;
  const PARENT_GMS = 4000;
  const rawSteps = new Array(TOTAL_RAW_STEPS);
  for (let i = 0; i <= FORK_IDX; i += 1) {
    rawSteps[i] = {
      type: i % 10 === 0 ? 'CORTEX_STEP_TYPE_USER_INPUT' : 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
      status: 3,
      step: { case: i % 10 === 0 ? 'userInput' : 'plannerResponse', value: { response: 'parent', toolCalls: [] } },
      metadata: { createdAt: { seconds: 1796400000 + i, nanos: 0 }, completedAt: { seconds: 1796400001 + i, nanos: 0 } },
    };
  }
  rawSteps[13773] = {
    type: 'CORTEX_STEP_TYPE_USER_INPUT',
    status: 3,
    step: { case: 'userInput', value: {} },
    metadata: { createdAt: '2026-12-06T12:00:00.000Z', completedAt: '2026-12-06T12:00:00.500Z' },
  };
  rawSteps[13774] = {
    type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
    status: 3,
    step: { case: 'plannerResponse', value: { response: 'SECRET_BTW_REPLY', toolCalls: [] } },
    metadata: { createdAt: '2026-12-06T12:00:02.000Z', completedAt: '2026-12-06T12:00:05.000Z' },
  };
  rawSteps[13775] = {
    type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
    status: 3,
    step: { case: 'plannerResponse', value: { response: 'SECRET_BTW_TAIL', toolCalls: [] } },
    metadata: { createdAt: '2026-12-06T12:00:06.000Z', completedAt: '2026-12-06T12:00:08.000Z' },
  };

  const rawGms = new Array(PARENT_GMS + 1);
  for (let i = 0; i < PARENT_GMS; i += 1) {
    rawGms[i] = {
      stepIndices: [Math.min(FORK_IDX, i * 3 + 1)],
      metadata: {
        case: 'chatModel',
        value: {
          model: 1001,
          modelDisplayName: 'Gemini 4',
          usage: { inputTokens: 10000n, outputTokens: 2000n, cacheReadTokens: 80000n, cacheWriteTokens: 1000n, apiProvider: 24 },
          chatStartMetadata: {
            createdAt: { seconds: 1796400000 + i, nanos: 0 },
            startStepIndex: Math.min(FORK_IDX, i * 3),
            contextWindowMetadata: { estimatedTokensUsed: 150000, maxContextTokens: 512000 },
          },
        },
      },
    };
  }
  rawGms[PARENT_GMS] = {
    stepIndices: [13774, 13775],
    metadata: {
      case: 'chatModel',
      value: {
        model: 1001,
        modelDisplayName: 'Gemini 4',
        timeToFirstToken: { seconds: 0, nanos: 350000000 },
        streamingDuration: { seconds: 3, nanos: 0 },
        usage: { inputTokens: 1200n, outputTokens: 300n, cacheReadTokens: 18000n, cacheWriteTokens: 500n, apiProvider: 24 },
        chatStartMetadata: {
          createdAt: '2026-12-06T12:00:01.000Z',
          startStepIndex: 13773,
          contextWindowMetadata: { estimatedTokensUsed: 155000, maxContextTokens: 512000 },
        },
      },
    },
  };

  const forkedRawTraj = {
    status: 1,
    numTotalSteps: TOTAL_RAW_STEPS,
    numTotalGeneratorMetadata: PARENT_GMS + 1,
    contextWindowUsage: { estimatedTokensUsed: 156000, maxContextTokens: 512000, generatorMetadataIndex: PARENT_GMS, lastStepIndex: 13775, estimatedAfterCompaction: false },
    compactedAtStepIndices: [4000, 9000, 13775],
    trajectory: {
      cascadeId: BTW_CID_1,
      trajectoryType: 22,
      metadata: {
        createdAt: '2026-12-06T11:59:59.000Z',
        rootConversationId: MAIN_CID,
        nestingDepth: 0,
      },
      parentReferences: [
        { conversationId: MAIN_CID, stepIndex: FORK_IDX, referenceType: 2, snippet: 'PRIVATE_PARENT_SNIPPET' },
      ],
      steps: rawSteps,
      generatorMetadata: rawGms,
    },
  };

  let activeTraj = forkedRawTraj;
  const mkSandbox = () => {
    const sb = {
      Date, Math, Number, String, Boolean, Array, Object, Map, Set, WeakRef, JSON, RegExp, Promise,
      document: {
        getElementById: () => ({
          __reactContainer$test: {
            memoizedProps: {
              value: {
                getUserStatus: async () => ({}),
                getCascadeTrajectory: async () => activeTraj,
              },
            },
            child: null,
            sibling: null,
          },
        }),
      },
      location: { href: 'http://localhost/' },
    };
    sb.globalThis = sb;
    sb.window = sb;
    return sb;
  };

  // 1) Renderer RPC slices cloned prefix down to 3 own steps + 1 own gm (small -> .data, not .packed)
  const sb = mkSandbox();
  const rpcRes = await vm.runInNewContext(buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: BTW_CID_1 }), sb);
  assert.equal(rpcRes.ok, true);
  assert.equal(rpcRes.packed, undefined, 'sliced 3-step /btw must return lightweight .data');
  assert.equal(rpcRes.data.numTotalSteps, 3);
  assert.equal(rpcRes.data.numTotalGeneratorMetadata, 1);
  assert.equal(rpcRes.data.rawTotalSteps, TOTAL_RAW_STEPS);
  assert.equal(rpcRes.data.trajectory._forkSliced, true);
  assert.equal(rpcRes.data.trajectory.trajectoryType, 22);
  assert.equal(rpcRes.data.trajectory.steps.length, 3);
  assert.equal(rpcRes.data.trajectory.generatorMetadata.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(rpcRes.data.trajectory.generatorMetadata[0].stepIndices)), [1, 2]);
  assert.equal(rpcRes.data.trajectory.generatorMetadata[0].chatModel.chatStartMetadata.startStepIndex, 0);
  assert.equal(rpcRes.data.contextWindowUsage.lastStepIndex, 2);
  assert.equal(rpcRes.data.contextWindowUsage.generatorMetadataIndex, undefined, 'pre-fork generatorMetadataIndex must be stripped');
  assert.deepEqual(JSON.parse(JSON.stringify(rpcRes.data.compactedAtStepIndices)), [2]);
  assert.deepEqual(JSON.parse(JSON.stringify(rpcRes.data.trajectory.parentReferences)), [
    { conversationId: MAIN_CID, stepIndex: FORK_IDX, referenceType: 2 },
  ]);
  assert.equal(JSON.stringify(rpcRes.data).includes('PRIVATE_PARENT_SNIPPET'), false);

  // 2) unchanged fast-path matches BOTH rebased lastStepCount (3) and raw lastStepCount (13776)
  for (const countArg of [3, TOTAL_RAW_STEPS]) {
    const unch = await vm.runInNewContext(
      buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: BTW_CID_1, lastStepCount: countArg, lastStepSig: rpcRes.data.lastStepSig }),
      mkSandbox()
    );
    assert.equal(unch.ok, true);
    assert.equal(unch.data.unchanged, true);
    assert.equal(unch.data.numTotalSteps, 3);
    assert.equal(unch.data.numTotalGeneratorMetadata, 1);
    assert.equal(unch.data.rawTotalSteps, TOTAL_RAW_STEPS);
  }

  // 3) normalizeRendererTrajectory is idempotent on _forkSliced and also slices unsliced raw input identically
  const normFromSliced = normalizeRendererTrajectory(rpcRes.data, BTW_CID_1);
  const normFromRaw = normalizeRendererTrajectory(forkedRawTraj, BTW_CID_1);
  for (const norm of [normFromSliced, normFromRaw]) {
    assert.equal(norm.numTotalSteps, 3);
    assert.equal(norm.numTotalGeneratorMetadata, 1);
    assert.equal(norm.rawTotalSteps, TOTAL_RAW_STEPS);
    assert.equal(norm.trajectory._forkSliced, true);
    assert.equal(norm.trajectory.steps.length, 3);
    assert.equal(norm.trajectory.generatorMetadata.length, 1);
    assert.deepEqual(norm.trajectory.generatorMetadata[0].stepIndices, [1, 2]);
    assert.equal(norm.trajectory.generatorMetadata[0].chatModel.chatStartMetadata.startStepIndex, 0);
    assert.equal(norm.contextWindowUsage.lastStepIndex, 2);
    assert.equal(norm.contextWindowUsage.generatorMetadataIndex, undefined);
    assert.deepEqual(norm.compactedAtStepIndices, [2]);
  }

  // 4) trajectoryMetrics & Home Studio analyzeTrajectoryForUsage count ONLY /btw's own 1 round / 1 call & inherit parent workspace
  const met = trajectoryMetrics(normFromSliced);
  assert.equal(met.forkSliced, true, 'sliced /btw trajectoryMetrics must tag forkSliced: true');
  assert.equal(met.rounds, 1, 'must count only /btw own USER_INPUT round (not 1,378 parent rounds)');
  assert.equal(met.requests, 1, 'must count only /btw own model call (not 4,001)');
  assert.equal(met.cache.cachedTokens, 18000);
  assert.ok(met.cache.hitRate > 0.91 && met.cache.hitRate < 0.92);

  // 4b) history-v1 self-heal: forkSliced fresh metrics must supersede legacy unsliced saved record (requests=2846) and its cache
  const legacyUnslicedSaved = safeMetrics({
    ...met,
    forkSliced: undefined,
    requests: 2846,
    measuredRequests: 2846,
    counts: { input: 28460000, output: 5692000, responseOutput: 5692000, thinkingOutput: 0, cacheRead: 227680000, cacheWrite: 2846000 },
    cache: { ...met.cache, measuredRequests: 2846, cachedTokens: 227680000, inputTokens: 258986000, hitRate: 0.879 },
  }, BTW_CID_1);
  assert.equal(legacyUnslicedSaved.forkSliced, undefined);
  assert.equal(safeMetrics(met, BTW_CID_1).forkSliced, true, 'safeMetrics must persist forkSliced: true');
  assert.equal(shouldKeepSaved(legacyUnslicedSaved, met), false, 'forkSliced fresh must replace legacy unsliced history');
  const healed = reconcileMetrics(legacyUnslicedSaved, met, '2026-12-06T11:50:00.000Z');
  assert.equal(healed.forkSliced, true);
  assert.equal(healed.requests, 1, 'reconcileMetrics must overwrite legacy 2846 requests with 1 own request');
  assert.equal(healed.cache.measuredRequests, 1, 'reconcileMetrics must NOT backfill legacy 2846-request cache');
  assert.equal(healed.cache.cachedTokens, 18000);
  assert.equal(healed.restoredFromHistory, false);
  assert.equal(healed.cacheRestoredFromHistory, false);
  // Once both saved & fresh are forkSliced, normal monotonic guard remains intact
  const savedSlicedHigher = safeMetrics({ ...met, requests: 3, counts: { ...met.counts, output: 900 }, cache: { ...met.cache, measuredRequests: 3 } }, BTW_CID_1);
  assert.equal(shouldKeepSaved(savedSlicedHigher, met), true);

  const usageRec = usageCore.analyzeTrajectoryForUsage(normFromSliced, {}, BTW_CID_1);
  assert.equal(usageRec.calls, 1, 'Home Studio must bill only 1 own call, 0 parent double-billing');
  assert.equal(usageRec.days['2026-12-06'].total, 20000);
  assert.equal(usageRec.days['2026-12-06'].cacheRead, 18000);

  // Verify parent workspace inheritance via fetchUsageRollupBatch
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-fork-ws-'));
  try {
    const telMock = {
      _rootDir: ROOT,
      _usageCacheFile: path.join(tmpDir, 'usage-cache.json'),
      ensureLsClient: async () => ({
        server: { mode: 'renderer-proxy', scopeKey: 'local' },
        call: async (method) => (method === 'GetAllCascadeTrajectories' ? {
          trajectorySummaries: {
            [MAIN_CID]: { summary: 'Parent', stepCount: TOTAL_RAW_STEPS, lastModifiedTime: '2026-12-06T12:00:00Z', workspaces: [{ workspaceFolderAbsoluteUri: 'file:///C:/Users/dev/workspace/demo-project' }] },
          },
        } : {}),
        trajectory: async () => normFromSliced,
      }),
      discoverLocalAppConversations: async () => ({ conversations: [] }),
    };
    const batch = await fetchUsageRollupBatch(telMock, [{ id: BTW_CID_1, stepCount: 3, lastModifiedSec: 1796558408 }]);
    const rec = batch.records.find((r) => r.id === BTW_CID_1);
    assert.equal(rec.workspace, 'demo-project', 'sliced /btw must still inherit parent workspace via parentReferences');
    assert.equal(rec.record.calls, 1);
    assert.equal(rec.record.days['2026-12-06'].total, 20000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 5) Pre-fork inherited contextWindowUsage fallback when /btw has 0 own generatorMetadata & no contextWindowUsage
  const emptyForkTraj = {
    status: 1,
    numTotalSteps: FORK_IDX + 1,
    numTotalGeneratorMetadata: PARENT_GMS,
    trajectory: {
      cascadeId: BTW_CID_2,
      trajectoryType: 22,
      parentReferences: [{ conversationId: MAIN_CID, stepIndex: FORK_IDX, referenceType: 2 }],
      steps: rawSteps.slice(0, FORK_IDX + 1),
      generatorMetadata: rawGms.slice(0, PARENT_GMS),
    },
  };
  const normEmptyFork = normalizeRendererTrajectory(emptyForkTraj, BTW_CID_2);
  assert.equal(normEmptyFork.trajectory.steps.length, 0);
  assert.equal(normEmptyFork.trajectory.generatorMetadata.length, 0);
  assert.deepEqual(normEmptyFork.contextWindowUsage, { estimatedTokensUsed: 150000, maxContextTokens: 512000, lastStepIndex: 0 });
  const emptyMet = trajectoryMetrics(normEmptyFork);
  assert.equal(emptyMet.rounds, 0);
  assert.equal(emptyMet.requests, 0);
  assert.equal(emptyMet.context.usedTokens, 150000);

  // 6) client.mjs _proxyContextSig aligns with rawTotalSteps so PeekContextState never busts 20s cache
  const client = new AntigravityClient();
  try {
    assert.equal(client._proxyContextSig(normFromSliced).steps, TOTAL_RAW_STEPS);
  } finally {
    client.dispose();
  }

  // 7) Direct HTTP TrajectoryReader handles /btw absent from summaries (unbounded pagination; throws only when empty)
  {
    const httpReader = new TrajectoryReader({
      now: () => 1000,
      discover: async () => ({ pid: 1, port: 4321, csrf: 'tok' }),
      call: async (method, body) => {
        if (method === 'GetAllCascadeTrajectories') return { trajectorySummaries: {} };
        if (method === 'GetCascadeTrajectorySteps') {
          return body.stepOffset === 0 && body.cascadeId === BTW_CID_1
            ? { steps: [{ type: 'CORTEX_STEP_TYPE_USER_INPUT', metadata: { createdAt: '2026-12-06T12:00:00Z' } }] }
            : { steps: [] };
        }
        if (method === 'GetCascadeTrajectoryGeneratorMetadata') return { generatorMetadata: [] };
        return {};
      },
    });
    const btwHttp = await httpReader.read(BTW_CID_1);
    assert.equal(btwHttp.trajectory.steps.length, 1);
    await assert.rejects(() => httpReader.read(BTW_CID_2), /会话暂时没有可用统计/);
  }

  // 8) Long main conversation (>= 256 steps) returns packed JSON string and invokeRendererLsRpc unpacks transparently with 25000ms timeout
  const longMainSteps = Array.from({ length: 300 }, (_, i) => ({
    type: i === 0 ? 'CORTEX_STEP_TYPE_USER_INPUT' : 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
    status: 3,
    step: { case: i === 0 ? 'userInput' : 'plannerResponse', value: { response: `r-${i}`, toolCalls: [] } },
    metadata: { createdAt: '2026-12-06T12:00:00.000Z', completedAt: '2026-12-06T12:00:01.000Z' },
  }));
  activeTraj = {
    status: 1,
    numTotalSteps: 300,
    numTotalGeneratorMetadata: 1,
    trajectory: {
      cascadeId: MAIN_CID,
      steps: longMainSteps,
      generatorMetadata: [{ stepIndices: [1], chatModel: { model: 1001, usage: { inputTokens: 500n, outputTokens: 100n, apiProvider: 24 } } }],
    },
  };
  const longSb = mkSandbox();
  const packedRes = await vm.runInNewContext(buildRendererRpcExpression('GetCascadeTrajectory', { cascadeId: MAIN_CID }), longSb);
  assert.equal(packedRes.ok, true);
  assert.equal(typeof packedRes.packed, 'string', '>=256 steps must use packed JSON string');
  assert.equal(packedRes.data, undefined);

  const recordedTimeouts = [];
  const fakeEntry = {
    pageId: 'p1',
    url: 'vscode-file://vscode-app/index.html',
    sidebarDocument: 0,
    _rendererRpcInstalledDocGen: -1,
    session: {
      closed: false,
      evaluate: async (expr, _awaitP, timeoutMs) => {
        recordedTimeouts.push(timeoutMs);
        return vm.runInNewContext(expr, mkSandbox());
      },
    },
  };
  const fakeTel = {
    getRendererRpcCandidates: () => [fakeEntry],
    _rendererModelLabels: new Map(),
  };
  const unpacked = await invokeRendererLsRpc(fakeTel, 'GetCascadeTrajectory', { cascadeId: MAIN_CID });
  assert.equal(recordedTimeouts[0], 25000, 'GetCascadeTrajectory RPC timeout must be 25000ms');
  assert.equal(unpacked.numTotalSteps, 300);
  assert.equal(unpacked.trajectory.steps.length, 300);
});

test('8dae1be isSubSum sorting protection does not demote /btw under subagent flood and fetchBackendTrajectorySummaries keeps /btw non-subagent with inherited workspace', async () => {
  const SUB_COUNT = 1400;
  const subIds = Array.from({ length: SUB_COUNT }, (_, i) =>
    `55555555-0000-4000-8000-${String(i + 1).padStart(12, '0')}`
  );
  const rawSummaries = {
    [MAIN_CID]: {
      summary: 'Main parent chat',
      stepCount: 20,
      lastModifiedTime: { seconds: 1796500100, nanos: 0 },
      workspaces: [{ workspaceFolderAbsoluteUri: 'file:///C:/Users/dev/workspace/demo-project' }],
    },
    [BTW_CID_1]: {
      summary: 'BTW by trajectoryType',
      stepCount: 3,
      trajectoryType: 22,
      lastModifiedTime: { seconds: 1796500010, nanos: 0 },
      trajectoryMetadata: { rootConversationId: MAIN_CID },
    },
    [BTW_CID_2]: {
      summary: 'BTW by parentReferences referenceType=2',
      stepCount: 2,
      rootConversationId: MAIN_CID,
      lastModifiedTime: { seconds: 1796500005, nanos: 0 },
      parentReferences: [{ conversationId: MAIN_CID, stepIndex: 10, referenceType: 2 }],
    },
  };
  for (let i = 0; i < SUB_COUNT; i += 1) {
    rawSummaries[subIds[i]] = {
      summary: `Subagent ${i}`,
      stepCount: 5,
      parentConversationId: MAIN_CID,
      lastModifiedTime: { seconds: 1796600000 + i, nanos: 0 },
    };
  }

  // 1) RPC getAllCascadeTrajectories path under maxEntries=100
  const rpcSb = {
    Date, Math, Number, String, Boolean, Array, Object, Map, Set, WeakRef, JSON, RegExp, Promise,
    document: {
      getElementById: () => ({
        __reactContainer$test: {
          memoizedProps: {
            value: {
              getUserStatus: async () => ({}),
              getCascadeTrajectory: async () => ({}),
              getAllCascadeTrajectories: async () => ({ trajectorySummaries: rawSummaries }),
            },
          },
          child: null,
          sibling: null,
        },
      }),
    },
    location: { href: 'http://localhost/' },
  };
  rpcSb.globalThis = rpcSb;
  rpcSb.window = rpcSb;

  const rpcList = await vm.runInNewContext(
    buildRendererRpcExpression('GetAllCascadeTrajectories', { maxEntries: 100 }),
    rpcSb
  );
  assert.equal(rpcList.ok, true);
  const rpcMap = rpcList.data.trajectorySummaries;
  assert.equal(Object.keys(rpcMap).length, 100);
  assert.ok(rpcMap[MAIN_CID], 'MAIN_CID must survive subagent flood');
  assert.ok(rpcMap[BTW_CID_1], '/btw (trajectoryType=22) must NOT be demoted as subagent under flood');
  assert.ok(rpcMap[BTW_CID_2], '/btw (referenceType=2) must NOT be demoted as subagent under flood');
  assert.equal(rpcMap[BTW_CID_1].trajectoryType, 22);
  assert.deepEqual(JSON.parse(JSON.stringify(rpcMap[BTW_CID_2].parentReferences)), [
    { conversationId: MAIN_CID, stepIndex: 10, referenceType: 2 },
  ]);

  // 2) Redux fallback path under maxEntries=100
  const reduxStore = {
    getState: () => ({
      trajectorySummaries: {
        summaries: rawSummaries,
      },
    }),
  };
  const reduxConvNode = {
    __reactFiber$test: { memoizedProps: { store: reduxStore }, return: null },
  };
  const reduxSb = {
    Date, Math, Number, String, Boolean, Array, Object, Map, Set, WeakRef, JSON, RegExp, Promise,
    document: {
      getElementById: () => ({
        __reactContainer$test: {
          memoizedProps: {
            value: {
              getUserStatus: async () => ({}),
              getCascadeTrajectory: async () => ({}),
            },
          },
          child: null,
          sibling: null,
        },
      }),
      querySelectorAll: () => [reduxConvNode],
    },
    location: { href: 'http://localhost/' },
  };
  reduxSb.globalThis = reduxSb;
  reduxSb.window = reduxSb;

  const reduxList = await vm.runInNewContext(
    buildRendererRpcExpression('GetAllCascadeTrajectories', { maxEntries: 100 }),
    reduxSb
  );
  assert.equal(reduxList.ok, true);
  const reduxMap = reduxList.data.trajectorySummaries;
  assert.equal(Object.keys(reduxMap).length, 100);
  assert.ok(reduxMap[MAIN_CID], 'Redux fallback must keep MAIN_CID');
  assert.ok(reduxMap[BTW_CID_1], 'Redux fallback must not demote /btw (trajectoryType=22)');
  assert.ok(reduxMap[BTW_CID_2], 'Redux fallback must not demote /btw (referenceType=2)');

  // 3) fetchBackendTrajectorySummaries keeps /btw subagent:false + no parentId/rootId + inherits workspace
  const mockClient = {
    server: { mode: 'renderer-proxy', scopeKey: 'local' },
    call: async (method) => (method === 'GetAllCascadeTrajectories' ? { trajectorySummaries: rpcMap } : {}),
  };
  const tel = {
    _rootDir: ROOT,
    discoverLocalAppConversations: async () => ({ conversations: [] }),
  };
  const pack = await fetchBackendTrajectorySummaries(tel, mockClient, usageCore, true, { scopeKey: 'local' });
  const btw1 = pack.byId.get(BTW_CID_1);
  const btw2 = pack.byId.get(BTW_CID_2);
  const anySub = pack.list.find((it) => it.id.startsWith('55555555-'));
  assert.equal(btw1?.subagent, false, '/btw (trajectoryType=22) must stay subagent: false');
  assert.equal(btw1?.parentId, undefined);
  assert.equal(btw1?.rootId, undefined);
  assert.equal(btw1?.workspace, 'demo-project', '/btw (trajectoryType=22) must inherit parent workspace via rootConversationId');
  assert.equal(btw2?.subagent, false, '/btw (referenceType=2) must stay subagent: false');
  assert.equal(btw2?.parentId, undefined);
  assert.equal(btw2?.rootId, undefined);
  assert.equal(btw2?.workspace, 'demo-project', '/btw (referenceType=2) must inherit parent workspace via parentReferences');
  assert.equal(anySub?.subagent, true, 'real subagents must remain subagent: true');
  assert.equal(anySub?.parentId, MAIN_CID);
});

test('357b1f5 TrajectoryReader subagent includeSubtrajectories retry coexists with /btw unbounded pagination fallback', async () => {
  const SUB_CID = '66666666-ffff-4666-8666-666666666666';
  const summaryCalls = [];
  const stepCalls = [];
  let fakeNow = 2000;
  const subSteps = [
    { type: 'CORTEX_STEP_TYPE_USER_INPUT', metadata: { createdAt: '2026-12-07T01:00:00Z' } },
    { type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', metadata: { createdAt: '2026-12-07T01:00:02Z' } },
  ];
  const btwSteps = [
    { type: 'CORTEX_STEP_TYPE_USER_INPUT', metadata: { createdAt: '2026-12-07T01:05:00Z' } },
  ];
  const reader = new TrajectoryReader({
    now: () => fakeNow,
    discover: async () => ({ pid: 2, port: 4322, csrf: 'tok2' }),
    call: async (method, body) => {
      if (method === 'GetAllCascadeTrajectories') {
        const wantSub = body?.excludeSubtrajectories === false;
        summaryCalls.push(wantSub);
        if (wantSub) {
          return {
            trajectorySummaries: {
              [MAIN_CID]: { stepCount: 10 },
              [SUB_CID]: { stepCount: 2, parentConversationId: MAIN_CID },
            },
          };
        }
        return { trajectorySummaries: { [MAIN_CID]: { stepCount: 10 } } };
      }
      if (method === 'GetCascadeTrajectorySteps') {
        stepCalls.push({ cid: body.cascadeId, offset: body.stepOffset });
        if (body.cascadeId === SUB_CID) return { steps: subSteps.slice(body.stepOffset) };
        if (body.cascadeId === BTW_CID_1) return { steps: btwSteps.slice(body.stepOffset) };
        return { steps: [] };
      }
      if (method === 'GetCascadeTrajectoryGeneratorMetadata') return { generatorMetadata: [] };
      return {};
    },
  });

  // 1) Subagent missing from default summary triggers includeSubtrajectories:true retry and caches in subOnlyIds
  const subRes = await reader.read(SUB_CID);
  assert.equal(subRes.trajectory.steps.length, 2);
  assert.equal(reader.subOnlyIds.has(SUB_CID), true, 'subagent resolved via retry must be remembered in subOnlyIds');
  assert.deepEqual(summaryCalls, [false, true]);
  // Bounded by summary.stepCount=2 -> only 1 steps page needed (no extra empty probe)
  assert.deepEqual(stepCalls.filter((c) => c.cid === SUB_CID), [{ cid: SUB_CID, offset: 0 }]);

  // Advance clock past 6s summary cache TTL: second read of SUB_CID goes straight to includeSubtrajectories:true (no wasted false summary call)
  fakeNow += 7000;
  summaryCalls.length = 0;
  const subRes2 = await reader.read(SUB_CID);
  assert.equal(subRes2.trajectory.steps.length, 2);
  assert.deepEqual(summaryCalls, [true]);

  // 2) /btw absent from BOTH default & includeSubtrajectories summaries falls back to unbounded pagination without polluting subOnlyIds
  fakeNow += 7000;
  summaryCalls.length = 0;
  const btwRes = await reader.read(BTW_CID_1);
  assert.equal(btwRes.trajectory.steps.length, 1);
  assert.deepEqual(summaryCalls, [false, true], '/btw must attempt subtrajectory retry before unbounded fallback');
  assert.equal(reader.subOnlyIds.has(BTW_CID_1), false, '/btw absent from sub summaries must NOT be added to subOnlyIds');
  assert.deepEqual(stepCalls.filter((c) => c.cid === BTW_CID_1), [
    { cid: BTW_CID_1, offset: 0 },
    { cid: BTW_CID_1, offset: 1 },
  ]);

  // 3) Truly empty / nonexistent conversation still throws after retry + unbounded fallback
  await assert.rejects(() => reader.read(BTW_CID_2), /会话暂时没有可用统计/);
});

test('ephemeralFork baseline pre-flight early return keeps own step counts + rawTotalSteps, accepts own/raw caller counts, and force:true bypasses it', async () => {
  const FORK_IDX = 4, RAW_STEPS = 8;
  let lsCalls = 0;
  const forkTraj = {
    status: 'CASCADE_RUN_STATUS_IDLE',
    numTotalSteps: RAW_STEPS,
    numTotalGeneratorMetadata: 2,
    trajectory: {
      cascadeId: BTW_CID_1,
      trajectoryType: 22,
      parentReferences: [{ conversationId: MAIN_CID, stepIndex: FORK_IDX, referenceType: 2, snippet: 'PRIVATE_PARENT_SNIPPET' }],
      steps: Array.from({ length: RAW_STEPS }, (_, idx) => ({ type: 2, status: 3, metadata: { completedAt: { seconds: String(1796500000 + idx), nanos: 0 } } })),
      generatorMetadata: [
        { stepIndices: [2], chatModel: { model: 1, usage: { inputTokens: '9000', outputTokens: '900' } } },
        { stepIndices: [6, 7], chatModel: { model: 1, usage: { inputTokens: '1200', outputTokens: '300' } } },
      ],
    },
  };
  const lsObj = { getUserStatus: async () => ({}), getCascadeTrajectory: async () => { lsCalls += 1; return forkTraj; } };
  const agentMgr = {
    peek: () => ({ getState: () => ({ status: 1, trajectorySlice: { totalStepsLength: RAW_STEPS } }) }),
    getAgentStates: () => new Map(),
  };
  const summaries = { [BTW_CID_1]: { stepCount: RAW_STEPS, status: 'CASCADE_RUN_STATUS_IDLE', lastModifiedTime: { seconds: '1796500100', nanos: 0 } } };
  const reduxStore = { getState: () => ({ trajectorySummaries: { summaries } }) };
  const rootFiber = { memoizedProps: { value: lsObj }, child: { memoizedProps: { value: agentMgr, store: reduxStore }, child: null, sibling: null }, sibling: null };
  const rootEl = { __reactContainer$test: rootFiber };
  const doc = {
    title: 'Antigravity',
    documentElement: { getAttribute: () => 'local' },
    body: rootEl,
    getElementById: (id) => (id === 'root' ? rootEl : null),
    querySelectorAll: (sel) => (String(sel).includes('new-conversation-button') || String(sel).includes('conversation-view') ? [rootEl] : []),
    querySelector: () => rootEl,
  };
  const sandbox = { document: doc, location: { href: 'file:///C:/repo' }, Set, Map, WeakRef, Date, Object, Array, Number, String, Boolean, JSON, Math, RegExp, Promise };
  sandbox.globalThis = sandbox;
  const runRpc = (body) => vm.runInNewContext(buildRendererRpcExpression('GetCascadeTrajectory', body), sandbox);

  // 1) Full fetch slices to own 3 steps / 1 gm and seeds the pre-flight baseline with own + raw counts
  const r1 = await runRpc({ cascadeId: BTW_CID_1 });
  assert.equal(r1.ok, true);
  assert.equal(lsCalls, 1);
  assert.equal(r1.data.numTotalSteps, 3);
  assert.equal(r1.data.numTotalGeneratorMetadata, 1);
  assert.equal(r1.data.rawTotalSteps, RAW_STEPS);
  assert.equal(JSON.stringify(r1.data).includes('PRIVATE_PARENT_SNIPPET'), false);
  const preMap = sandbox.__agPrismTrajPreCheck;
  assert.ok(preMap instanceof Map, 'pre-flight baseline map must be seeded');
  const base = preMap.get(BTW_CID_1);
  assert.equal(base.ownStepCount, 3);
  assert.equal(base.ownGmCount, 1);
  assert.equal(base.rawTotalSteps, RAW_STEPS);

  // 2) Pre-flight early return (0 LS RPC) accepts own (3) and raw (8) caller counts and never leaks parent step counts
  for (const countArg of [3, RAW_STEPS]) {
    const hit = await runRpc({ cascadeId: BTW_CID_1, lastStepCount: countArg, lastStepSig: r1.data.lastStepSig });
    assert.equal(hit.ok, true);
    assert.equal(hit.data.unchanged, true);
    assert.equal(hit.data.numTotalSteps, 3);
    assert.equal(hit.data.numTotalGeneratorMetadata, 1);
    assert.equal(hit.data.rawTotalSteps, RAW_STEPS);
    assert.equal(lsCalls, 1, `pre-flight must short-circuit getCascadeTrajectory for lastStepCount=${countArg}`);
    const norm = normalizeRendererTrajectory(hit.data, BTW_CID_1);
    assert.equal(norm.unchanged, true);
    assert.equal(norm.numTotalSteps, 3);
    assert.equal(norm.rawTotalSteps, RAW_STEPS);
  }

  // 3) Mismatched caller count does not hit pre-flight, but the post-fetch fork-aware compare still answers unchanged
  const miss = await runRpc({ cascadeId: BTW_CID_1, lastStepCount: 5, lastStepSig: r1.data.lastStepSig });
  assert.equal(lsCalls, 2);
  assert.equal(miss.data.unchanged, undefined);
  assert.equal(miss.data.numTotalSteps, 3);

  // 4) force:true bypasses both pre-flight and post-fetch unchanged even with a matching baseline
  const forced = await runRpc({ cascadeId: BTW_CID_1, lastStepCount: 3, lastStepSig: r1.data.lastStepSig, force: true });
  assert.equal(forced.ok, true);
  assert.equal(lsCalls, 3);
  assert.equal(forced.data.unchanged, undefined);
  assert.equal(forced.data.numTotalSteps, 3);
  assert.equal(forced.data.rawTotalSteps, RAW_STEPS);
  assert.equal(forced.data.trajectory.steps.length, 3);
  assert.equal(forced.data.trajectory._forkSliced, true);
});

test('HTTP direct daemon-json slices /btw ephemeralFork via TrajectoryJson, aligns gmOffset across transports, and heals stale un-sliced disk cache', async (t) => {
  // 1) TrajectoryJson incremental parser preserves trajectoryType, ephemeralFork, and parentReferences on summaries & trajectory
  const parseJson = (obj) => {
    const parser = new TrajectoryJson();
    parser.write(JSON.stringify(obj));
    return parser.end();
  };
  const parsedSummaries = parseJson({
    trajectorySummaries: {
      [BTW_CID_1]: {
        stepCount: 12,
        lastModifiedTime: { seconds: 1796500100, nanos: 0 },
        trajectoryType: 22,
        ephemeralFork: true,
        parentReferences: [{ conversationId: MAIN_CID, stepIndex: 9, referenceType: 2, snippet: 'MUST_DROP' }],
        trajectoryMetadata: {
          rootConversationId: MAIN_CID,
          trajectoryType: 22,
          parentReferences: [{ conversationId: MAIN_CID, stepIndex: 9, referenceType: 2 }],
          workspaces: [{ workspaceFolderAbsoluteUri: 'file:///C:/repo/demo' }],
        },
      },
    },
  });
  const parsedForkSum = parsedSummaries.trajectorySummaries[BTW_CID_1];
  assert.equal(parsedForkSum.trajectoryType, 22);
  assert.equal(parsedForkSum.ephemeralFork, true);
  assert.equal(parsedForkSum.parentReferences.length, 1);
  assert.equal(parsedForkSum.parentReferences[0].stepIndex, 9);
  assert.equal(parsedForkSum.parentReferences[0].snippet, undefined);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-btw-daemon-json-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const gmOffsetsSeen = [];
  let ownSecondTurn = false;
  const buildDaemonClient = () => ({
    server: { mode: 'daemon-json', port: 19999 },
    async call(method, body) {
      if (method === 'GetAllCascadeTrajectories') {
        return {
          trajectorySummaries: {
            [MAIN_CID]: {
              stepCount: 10,
              lastModifiedTime: { seconds: 1796500050, nanos: 0 },
              workspaces: [{ workspaceFolderAbsoluteUri: 'file:///C:/repo/demo' }],
            },
            [BTW_CID_1]: {
              stepCount: ownSecondTurn ? 13 : 12,
              lastModifiedTime: { seconds: ownSecondTurn ? 1796500200 : 1796500100, nanos: 0 },
              createdTime: { seconds: 1796500080, nanos: 0 },
              trajectoryType: 22,
              ephemeralFork: true,
              parentReferences: [{ conversationId: MAIN_CID, stepIndex: 9, referenceType: 2 }],
              trajectoryMetadata: {
                rootConversationId: MAIN_CID,
                workspaces: [{ workspaceFolderAbsoluteUri: 'file:///C:/repo/demo' }],
              },
            },
          },
        };
      }
      if (method === 'GetCascadeTrajectoryGeneratorMetadata') {
        gmOffsetsSeen.push(Number(body?.generatorMetadataOffset || 0));
        const gms = [
          // 2 parent prefix GMs (steps 0..9, must NEVER be billed into fork)
          { stepIndices: [1], chatModel: { model: 1001, modelDisplayName: 'Gemini 4', usage: { inputTokens: '50000', outputTokens: '5000', apiProvider: 24 } } },
          { stepIndices: [8], chatModel: { model: 1001, modelDisplayName: 'Gemini 4', usage: { inputTokens: '40000', outputTokens: '4000', apiProvider: 24 } } },
          // 1st own fork GM (step 10)
          { stepIndices: [10], chatModel: { model: 1001, modelDisplayName: 'Gemini 4', usage: { inputTokens: '1200', outputTokens: '200', apiProvider: 24 } } },
        ];
        if (ownSecondTurn) {
          gms.push({ stepIndices: [12], chatModel: { model: 1001, modelDisplayName: 'Gemini 4', usage: { inputTokens: '800', outputTokens: '150', apiProvider: 24 } } });
        }
        return {
          numTotalSteps: ownSecondTurn ? 13 : 12,
          numTotalGeneratorMetadata: gms.length,
          generatorMetadata: gms.slice(Number(body?.generatorMetadataOffset || 0)),
        };
      }
      return {};
    },
  });

  const cacheFile = path.join(tmpDir, 'usage-cache.json');
  const makeTel = () => {
    const tel = {
      _rootDir: ROOT,
      _usageCacheFile: cacheFile,
      _backendSummariesCache: new Map(),
      _usageDiskCache: null,
      _discoveredSubagents: new Map(),
      _getSessions: () => new Map(),
      ensureLsClient: async () => buildDaemonClient(),
    };
    loadUsageDiskCache(tel);
    return tel;
  };

  // Seed a stale pre-fix un-sliced disk cache entry (polluted with 20 parent calls & no forkSliced flag)
  const telSeed = makeTel();
  const scopeBucket = telSeed._usageDiskCache.get('local') || new Map();
  scopeBucket.set(BTW_CID_1.toLowerCase(), {
    stepCount: 2,
    lastModifiedSec: 1796500100,
    wsResolved: 1,
    record: {
      cascadeId: BTW_CID_1,
      stepCount: 2,
      lastModifiedSec: 1796500100,
      calls: 20,
      subagent: true,
      parentId: MAIN_CID,
      days: { '2026-12-09': { calls: 20, input: 90000, output: 9000, cacheRead: 0, cacheWrite: 0, total: 99000, hours: {}, models: {} } },
    },
  });
  telSeed._usageDiskCache.set('local', scopeBucket);
  telSeed._usageCacheDirty = true;
  flushUsageDiskCache(telSeed);

  // 2) list-summaries must withhold the un-sliced poisoned cache entry, and fetch-batch must self-heal once on daemon-json
  const tel = makeTel();
  const listRes = await fetchUsageRollupBatch(tel, [], { action: 'list-summaries', scopeKey: 'local' });
  assert.equal(listRes.records.some((r) => r.id === BTW_CID_1), false, 'stale un-sliced fork cache entry must not flash in list-summaries');
  const forkSummary = listRes.summaries.find((s) => s.id === BTW_CID_1);
  assert.equal(forkSummary.isFork, true);
  assert.equal(forkSummary.forkBase, 10);
  assert.equal(forkSummary.stepCount, 2);
  assert.equal(forkSummary.subagent, false);

  const batch1 = await fetchUsageRollupBatch(tel, [{ id: BTW_CID_1, gmOffset: 1 }], { scopeKey: 'local' });
  assert.equal(batch1.records.length, 1);
  const rec1 = batch1.records[0];
  assert.equal(rec1.mode, 'full', 'stale un-sliced fork cache must trigger full recompute even when gmOffset > 0');
  assert.equal(rec1.subagent, false);
  assert.equal(rec1.parentId, undefined);
  assert.equal(rec1.record.calls, 1, 'parent prefix GMs must be excluded on HTTP direct daemon-json');
  assert.equal(rec1.record.gmCount, 1, 'gmCount must track own sliced GM count for cross-transport gmOffset parity');
  assert.equal(rec1.record.stepCount, 2);
  assert.equal(gmOffsetsSeen[0], 0, 'daemon-json fork recompute must start at offset 0');
  flushUsageDiskCache(tel);

  // Subsequent reload sees forkSliced: 1 cache entry and hits without re-fetching
  const telReload = makeTel();
  const cacheHitRes = await fetchUsageRollupBatch(telReload, [{ id: BTW_CID_1, stepCount: 2, lastModifiedSec: 1796500100 }], { scopeKey: 'local' });
  assert.equal(cacheHitRes.records[0].mode, 'full');
  assert.equal(cacheHitRes.records[0].record.calls, 1);
  assert.equal(gmOffsetsSeen.length, 1, 'healed fork cache must satisfy matching reload cleanly');

  // 3) Transport switch with canonical gmOffset=1 (from renderer-proxy) fetches from offset 0 internally & returns only 2nd own GM delta
  ownSecondTurn = true;
  telReload._backendSummariesCache.clear();
  const deltaRes = await fetchUsageRollupBatch(telReload, [{ id: BTW_CID_1, gmOffset: 1 }], { scopeKey: 'local' });
  assert.equal(deltaRes.records[0].mode, 'delta');
  assert.equal(deltaRes.records[0].gmCount, 2);
  assert.equal(deltaRes.records[0].stepCount, 3);
  assert.equal(deltaRes.records[0].subagent, false);
  assert.equal(deltaRes.records[0].delta.calls, 1, 'delta must only include the 2nd own fork GM');
  assert.equal(deltaRes.records[0].delta.days['2026-12-06']?.total || Object.values(deltaRes.records[0].delta.days)[0].total, 950);
  const mergedCached = telReload._usageDiskCache.get('local').get(BTW_CID_1.toLowerCase());
  assert.equal(mergedCached.forkSliced, 1);
  assert.equal(mergedCached.record.calls, 2);
});
