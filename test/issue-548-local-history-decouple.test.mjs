import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fetchUsageRollupBatch } from '../src/daemon/telemetry-service.mjs';
import { putUsageDiskCache, flushUsageDiskCache } from '../src/daemon/telemetry-cache.mjs';
import { RpcDispatcher } from '../src/daemon/rpc-dispatcher.mjs';
import { clearTranscriptCursorCache } from '../src/daemon/transcript-incremental-cursor.mjs';

const require = createRequire(import.meta.url);
const cdp = require('../cdp.js');
const CID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

test('Issue #548: telemetryModule="off" keeps Ch13 0B and allows local-only Home history with zero remote/quota RPC', async () => {
  clearTranscriptCursorCache();
  assert.equal(cdp.buildTelemetryChannelExpression({ ...cdp.DEFAULT_CONFIG, telemetryModule: 'off' }), '');

  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-prism-548-'));
  const cacheFile = path.join(tmpHome, 'usage-cache.json');
  const logDir = path.join(tmpHome, '.gemini', 'antigravity', 'brain', CID, '.system_generated', 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(
    path.join(logDir, 'transcript.jsonl'),
    JSON.stringify({ step_index: 1, created_at: '2026-12-26T09:00:00Z', model: 'gemini-4-carbon', input_tokens: 1200, output_tokens: 300 }) + '\n',
    'utf8'
  );

  let rpcCalls = 0;
  const tel = {
    _rootDir: process.cwd(),
    _usageCachePath: cacheFile,
    _localConversationHomeDir: tmpHome,
    _entryStores: new Map(),
    _usageDiskCache: new Map(),
    discoverLocalAppConversations: async () => ({ conversations: [{ id: CID, dbSize: 1024, mtimeMs: Date.now() }] }),
    ensureLsClient: async () => { rpcCalls += 1; throw new Error('must not call LS client in localHistoryOnly mode'); },
    beginActivity() {},
    endActivity() {},
    isDisabled: (cfg) => cfg?.telemetryModule === 'off',
    fetchUsageRollupBatch: (items, opts) => fetchUsageRollupBatch(tel, items, opts),
  };

  try {
    // 1) localHistoryOnly fetch-batch reads transcript.jsonl locally with 0 RPC
    const batchRes = await fetchUsageRollupBatch(tel, [{ id: CID, stepCount: 2 }], { action: 'fetch-batch', scopeKey: 'local', localHistoryOnly: true });
    assert.equal(batchRes.ok, true);
    assert.equal(batchRes.localHistoryOnly, true);
    assert.equal(batchRes.records.length, 1);
    assert.equal(batchRes.records[0].record.calls, 1);
    assert.equal(rpcCalls, 0);

    // 2) localHistoryOnly list-summaries returns cached records with 0 RPC
    const sumRes = await fetchUsageRollupBatch(tel, [], { action: 'list-summaries', scopeKey: 'local', localHistoryOnly: true });
    assert.equal(sumRes.ok, true);
    assert.equal(sumRes.localHistoryOnly, true);
    assert.ok(sumRes.records.some((r) => r.id.toLowerCase() === CID));
    assert.equal(rpcCalls, 0);

    // 3) Remote scope fails closed
    const remoteRes = await fetchUsageRollupBatch(tel, [{ id: CID }], {
      action: 'list-summaries',
      localHistoryOnly: true,
      entry: { remoteAuthority: 'ssh:remote-box', session: { closed: false } },
    });
    assert.equal(remoteRes.disabled, true);
    assert.deepEqual(remoteRes.records, []);
    assert.equal(rpcCalls, 0);

    // 4) RpcDispatcher gating: off + studio allows localHistoryOnly; off + homeLayout=off + classic stays disabled
    let lastResolved = null;
    const fakeEntry = {
      mainFrameId: 'mf-1',
      contextFrames: new Map([[1, { frameId: 'mf-1', isDefault: true, type: 'default' }]]),
      session: {
        closed: false,
        send: async (_method, params) => {
          const m = /__agPrismUsageResolve\(\d+, ([\s\S]*)\);void 0$/.exec(params?.expression || '');
          if (m) lastResolved = m[1].startsWith('JSON.parse(') ? JSON.parse(JSON.parse(m[1].slice(11, -1))) : JSON.parse(m[1]);
          return { result: { value: true } };
        },
      },
    };
    let curCfg = { telemetryModule: 'off', homeLayout: 'off', themeId: 'classic' };
    const rpc = new RpcDispatcher({
      getCdp: () => ({ readConfig: () => curCfg }),
      telemetrySubsystem: tel,
      sessionRegistry: { sessions: new Map() },
      channelOrchestrator: {},
      updateStorageSubsystem: {},
      daemonLoop: {},
    });
    // Ensure disk cache has CID seeded
    putUsageDiskCache(tel, CID, 2, Math.floor(Date.now() / 1000), batchRes.records[0].record, 'local');
    await rpc.handleBindingCall(fakeEntry, { name: '__agPrismUsageCall', payload: JSON.stringify({ id: 1, action: 'list-summaries' }), executionContextId: 1 });
    assert.equal(lastResolved?.disabled, true);

    curCfg = { telemetryModule: 'off', homeLayout: 'studio', themeId: 'classic' };
    await rpc.handleBindingCall(fakeEntry, { name: '__agPrismUsageCall', payload: JSON.stringify({ id: 2, action: 'list-summaries' }), executionContextId: 1 });
    assert.equal(lastResolved?.ok, true);
    assert.equal(lastResolved?.localHistoryOnly, true);
    assert.ok(lastResolved?.records?.some((r) => r.id.toLowerCase() === CID));

    curCfg = { telemetryModule: 'off', homeLayout: 'off', themeId: 'borealis' };
    await rpc.handleBindingCall(fakeEntry, { name: '__agPrismUsageCall', payload: JSON.stringify({ id: 3, action: 'list-summaries' }), executionContextId: 1 });
    assert.equal(lastResolved?.ok, true);
    assert.equal(lastResolved?.localHistoryOnly, true);
    assert.equal(rpcCalls, 0);

    flushUsageDiskCache(tel);
  } finally {
    clearTranscriptCursorCache();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});
