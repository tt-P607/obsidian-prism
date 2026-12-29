import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { AntigravityClient } from '../vendor/pulse-dashboard/sidecars/panel/client.mjs';
import {
  refreshHeavyLocalTranscriptUsage,
  commitPendingLiveUsageSnapshots,
  enqueueLiveUsageSnapshot,
  getUsageDiskCacheScope,
  flushUsageDiskCache,
  releaseIdleTelemetry,
} from '../src/daemon/telemetry-cache.mjs';
import { clearTranscriptCursorCache } from '../src/daemon/transcript-incremental-cursor.mjs';

const require = createRequire(import.meta.url);
const usageCore = require('../usage-core.js');
const CID_A = '11111111-2222-3333-4444-555555555555';

function makeTranscriptLine(stepIdx, createdAt, model, inp, out, cacheRead = 0) {
  return JSON.stringify({
    step_index: stepIdx,
    created_at: createdAt,
    model,
    input_tokens: inp,
    output_tokens: out,
    cache_read_tokens: cacheRead,
  }) + '\n';
}

test('Issue #546: _fetchHeavyProxyTrajectory rebases fork stepCount and preserves _forkSliced only when reusing baseGms', async () => {
  const client = new AntigravityClient({
    rendererRpc: async (method) => {
      if (method === 'PeekContextState') {
        return { status: 'CASCADE_RUN_STATUS_IDLE', stepCount: 7745 };
      }
      if (method === 'GetCascadeTrajectoryGeneratorMetadata') {
        throw new Error('renderer_gm_unavailable');
      }
      return null;
    },
  });

  const cached = {
    data: {
      numTotalSteps: 2150,
      numTotalGeneratorMetadata: 1,
      trajectory: {
        cascadeId: CID_A,
        _forkSliced: true,
        _forkBase: 5554,
        steps: [],
        generatorMetadata: [
          {
            stepIndices: [2132],
            metadata: {
              value: {
                model: 'gemini-4-carbon',
                usage: { inputTokens: 1000, outputTokens: 200 },
              },
            },
          },
        ],
      },
    },
  };

  const out = await client._fetchHeavyProxyTrajectory(CID_A, cached, { summary: { stepCount: 7745, forkBase: 5554 } });
  assert.equal(out.heavyCircuitOpen, true);
  assert.equal(out.numTotalSteps, 7745 - 5554, 'must rebase raw PeekContextState.stepCount by forkBase');
  assert.equal(out.trajectory._forkSliced, true);
  assert.equal(out.trajectory._forkBase, 5554);

  // Without forkBase, must NOT overwrite sliced numTotalSteps with raw peek.stepCount
  const noBaseCached = {
    data: {
      ...cached.data,
      trajectory: { ...cached.data.trajectory, _forkBase: undefined },
    },
  };
  const outNoBase = await client._fetchHeavyProxyTrajectory(CID_A, noBaseCached, { summary: { stepCount: 7745 } });
  assert.equal(outNoBase.numTotalSteps, 2150);
  assert.equal(outNoBase.trajectory._forkSliced, true);

  // When fresh heavyGms arrive, _forkSliced must be cleared so downstream slices raw indices
  const clientFresh = new AntigravityClient({
    rendererRpc: async (method) => {
      if (method === 'PeekContextState') return { status: 'CASCADE_RUN_STATUS_IDLE', stepCount: 7745 };
      if (method === 'GetCascadeTrajectoryGeneratorMetadata') {
        return {
          numTotalGeneratorMetadata: 1,
          numTotalSteps: 7745,
          rawCount: 1,
          generatorMetadata: [{ stepIndices: [7700], metadata: { value: { usage: { inputTokens: 500, outputTokens: 50 } } } }],
        };
      }
      return null;
    },
  });
  const outFresh = await clientFresh._fetchHeavyProxyTrajectory(CID_A, cached, { summary: { stepCount: 7745, forkBase: 5554 } });
  assert.equal(outFresh.numTotalSteps, 7745);
  assert.equal(outFresh.trajectory._forkSliced, undefined);
});

test('Issue #546: heavy local circuit refreshes usage from transcript.jsonl with exact timestamps and short-circuits unchanged files', async () => {
  clearTranscriptCursorCache();
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-prism-546-'));
  const cacheFile = path.join(tmpHome, 'usage-cache.json');
  const logDir = path.join(tmpHome, '.gemini', 'antigravity', 'brain', CID_A, '.system_generated', 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  const txPath = path.join(logDir, 'transcript.jsonl');

  const today = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const todayKey = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const todayIso = `${todayKey}T10:00:00Z`;
  const earlierDate = new Date(today.getTime() - 6 * 86400_000);
  const earlierKey = `${earlierDate.getFullYear()}-${pad(earlierDate.getMonth() + 1)}-${pad(earlierDate.getDate())}`;
  const earlierIso = `${earlierKey}T08:00:00Z`;

  fs.writeFileSync(
    txPath,
    makeTranscriptLine(10, earlierIso, 'gemini-4-carbon', 1000, 200, 500) +
    makeTranscriptLine(2132, todayIso, 'gemini-4-carbon', 2000, 400, 1000),
    'utf8'
  );

  const tel = {
    _usageCore: usageCore,
    _usageCachePath: cacheFile,
    _localConversationHomeDir: tmpHome,
    _entryStores: new Map(),
    _usageDiskCache: new Map(),
    _liveUsageCoalesceMs: 0,
  };
  try {
    // Seed a frozen heavy fork snapshot with wrong interpolated stepCount=7745
    const snap = {
      conversationId: CID_A,
      scopeKey: 'local',
      summary: { stepCount: 7745, createdTime: { seconds: Math.floor(earlierDate.getTime() / 1000) }, lastModifiedTime: { seconds: Math.floor(today.getTime() / 1000) } },
      raw: {
        heavyCircuitOpen: true,
        numTotalSteps: 2150,
        trajectory: {
          cascadeId: CID_A,
          _forkSliced: true,
          _forkBase: 5554,
          steps: [],
          generatorMetadata: [
            { stepIndices: [10], metadata: { value: { model: 'gemini-4-carbon', usage: { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 500 } } } },
          ],
        },
      },
    };
    enqueueLiveUsageSnapshot(tel, snap);
    commitPendingLiveUsageSnapshots(tel);

    // Bounded poll for heavy transcript refresh instead of fixed 80ms sleep (avoids loaded CI runner races)
    const scope = getUsageDiskCacheScope(tel, 'local', false);
    const pollDeadline = Date.now() + 600;
    let entry = scope.get(CID_A.toLowerCase());
    while ((entry?.record?.calls || 0) < 2 && Date.now() < pollDeadline) {
      await new Promise((r) => setTimeout(r, 20));
      entry = scope.get(CID_A.toLowerCase());
    }
    assert.ok(entry?.record, 'disk cache must hold refreshed record');
    assert.equal(entry.forkSliced, 1);
    assert.equal(entry.record.calls, 2);
    assert.ok(entry.record.days[todayKey]?.total > 0, `expected today ${todayKey} tokens from transcript.jsonl, got days=${JSON.stringify(Object.keys(entry.record.days))}`);
    assert.equal(entry.record.days[todayKey].total, 3400);

    // Unchanged size:mtimeMs short-circuits cleanly
    const skipped = await refreshHeavyLocalTranscriptUsage(tel, CID_A, 'local', snap, true);
    assert.equal(skipped, false);

    // Appending a new turn unfreezes immediately
    fs.appendFileSync(txPath, makeTranscriptLine(2140, todayIso, 'gemini-4-carbon', 3000, 600, 0), 'utf8');
    const updated = await refreshHeavyLocalTranscriptUsage(tel, CID_A, 'local', snap, true);
    assert.equal(updated, true);
    const entry2 = scope.get(CID_A.toLowerCase());
    assert.equal(entry2.record.calls, 3);
    assert.equal(entry2.record.days[todayKey].total, 7000);
    flushUsageDiskCache(tel);
  } finally {
    clearTranscriptCursorCache();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('Issue #546 P1: releaseIdleTelemetry(true) during in-flight refreshHeavyLocalTranscriptUsage never resurrects cache or clobbers new lock', async () => {
  clearTranscriptCursorCache();
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-prism-546-epoch-'));
  const cacheFile = path.join(tmpHome, 'usage-cache.json');
  const logDir = path.join(tmpHome, '.gemini', 'antigravity', 'brain', CID_A, '.system_generated', 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(path.join(logDir, 'transcript.jsonl'), makeTranscriptLine(5, '2026-12-26T10:00:00Z', 'gemini-4-carbon', 1000, 200), 'utf8');

  const tel = {
    _usageCore: usageCore,
    _usageCachePath: cacheFile,
    _localConversationHomeDir: tmpHome,
    _entryStores: new Map(),
    _usageDiskCache: new Map(),
  };
  const snap = { conversationId: CID_A, scopeKey: 'local', summary: { stepCount: 10 }, raw: { heavyCircuitOpen: true, numTotalSteps: 10, trajectory: { cascadeId: CID_A, steps: [], generatorMetadata: [] } } };
  try {
    const p = refreshHeavyLocalTranscriptUsage(tel, CID_A, 'local', snap, false);
    releaseIdleTelemetry(tel, true);
    const reentrantSentinel = new Set([CID_A.toLowerCase()]);
    tel._heavyTxInFlight = reentrantSentinel;
    const res = await p;
    assert.equal(res, false);
    assert.equal(tel._usageDiskCache, null, 'stale async refresh must NOT resurrect _usageDiskCache');
    assert.equal(tel._heavyTxSigMap?.size || 0, 0, 'stale async refresh must NOT repopulate _heavyTxSigMap');
    assert.equal(tel._usageCacheTimer || null, null, 'stale async refresh must NOT restart flush timer');
    assert.equal(tel._heavyTxInFlight.has(CID_A.toLowerCase()), true, 'stale finally must NOT delete new epoch lock');
  } finally {
    clearTranscriptCursorCache();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});
