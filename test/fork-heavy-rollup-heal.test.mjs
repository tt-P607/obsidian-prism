import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

import {
  resolveHeavyTrajectoryRollupRecord,
  resolveLocalTranscriptRollupRecord,
} from '../src/daemon/telemetry-rollup-helpers.mjs';
import { fetchUsageRollupBatch } from '../src/daemon/telemetry-service.mjs';
import { HEAVY_TRAJECTORY_DB_BYTES } from '../src/daemon/telemetry-scope.mjs';
import { putUsageDiskCache } from '../src/daemon/telemetry-cache.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const usageCore = require(path.join(ROOT, 'usage-core.js'));

const FORK_ID = '55555555-aaaa-4555-8555-555555555555';
const PARENT_ID = '44444444-aaaa-4444-8444-444444444444';

function writeForkTranscript(homeDir, cid, lines) {
  const dir = path.join(homeDir, '.gemini', 'antigravity', 'brain', cid, '.system_generated', 'logs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'transcript.jsonl'), lines.join('\n') + '\n', 'utf8');
}

function makeTelWithCache(homeDir) {
  const scopeMap = new Map();
  return {
    scopeMap,
    tel: {
      _rootDir: ROOT,
      _localConversationHomeDir: homeDir,
      _disableHeavyDiskStat: true,
      _usageDiskCache: new Map([['local', scopeMap]]),
      _backendSummariesCache: new Map(),
      _heavyTrajectoryIds: new Set(),
      discoverLocalAppConversations: async () => ({ conversations: [] }),
    },
  };
}

test('#510: heavy fork (trajectoryType=22) prefers transcript.jsonl even when GM RPC returns parent history, and stamps forkSliced:1', async (t) => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-fork-510-'));
  t.after(() => fs.rmSync(tmpHome, { recursive: true, force: true }));

  const ts = '2026-12-22T10:15:00.000Z';
  const baseSec = Math.floor(Date.parse(ts) / 1000);
  writeForkTranscript(tmpHome, FORK_ID, [
    JSON.stringify({
      step_index: 17080,
      created_at: ts,
      model: 'gemini-4-hydrogen-high',
      input_tokens: 15_000_000,
      output_tokens: 700_000,
    }),
  ]);

  const { tel, scopeMap } = makeTelWithCache(tmpHome);
  // Seed polluted legacy cache entry (1.56B unsliced, no forkSliced)
  scopeMap.set(FORK_ID, {
    stepCount: 17184,
    lastModifiedSec: baseSec,
    dbSize: 308 * 1024 * 1024,
    dbMtimeSec: baseSec,
    record: {
      cascadeId: FORK_ID,
      stepCount: 17184,
      lastModifiedSec: baseSec,
      calls: 5104,
      days: { '2026-12-22': { calls: 5104, input: 1_560_000_000, output: 390_000, cacheRead: 0, cacheWrite: 0, total: 1_560_390_000, hours: { 10: 5104 }, models: {} } },
    },
  });

  const heavyRes = await resolveHeavyTrajectoryRollupRecord({
    id: FORK_ID,
    client: {
      call: async (method) => {
        if (method === 'PeekContextState') return { stepCount: 17184 };
        if (method === 'GetCascadeTrajectoryGeneratorMetadata') {
          // Simulate unsliced parent history of 1.56B tokens
          return {
            numTotalSteps: 17184,
            numTotalGeneratorMetadata: 1,
            trajectory: {
              generatorMetadata: [{
                stepIndices: [1],
                chatModel: { model: 'gemini-4-carbon-high', usage: { inputTokens: 1_560_000_000, outputTokens: 390_000 } },
              }],
            },
          };
        }
        return {};
      },
    },
    usageCore,
    diskHit: scopeMap.get(FORK_ID),
    sanitizeUsageRecord: (_id, r) => r,
    summaryStub: { stepCount: 17184 },
    stepCount: 17184,
    isForkConv: true,
    effSubagent: false,
    effParentId: PARENT_ID,
    workspace: 'demo',
    diskMeta: { dbSize: HEAVY_TRAJECTORY_DB_BYTES + 1024, dbMtimeSec: baseSec },
    tel,
    scopeKey: 'local',
    lastModifiedSec: baseSec,
    allowDiskCache: true,
    writeMeta: { dbSize: HEAVY_TRAJECTORY_DB_BYTES + 1024, dbMtimeSec: baseSec, wsResolved: 1 },
    putUsageDiskCache,
    homeDir: tmpHome,
  });

  assert.equal(heavyRes.mode, 'full');
  assert.equal(heavyRes.heavyCircuitOpen, true);
  assert.equal(heavyRes.subagent, false);
  assert.equal(heavyRes.record.forkSliced, 1);
  assert.equal(heavyRes.record.calls, 1);
  assert.equal(heavyRes.record.days['2026-12-22'].total, 15_700_000);
  const cached = scopeMap.get(FORK_ID);
  assert.equal(cached?.forkSliced, 1);
  assert.equal(cached?.record?.days['2026-12-22'].total, 15_700_000);
});

test('#510: fork with effForkBase <= 0 and no transcript.jsonl never stamps forkSliced:1 or caches unsliced parent history', async (t) => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-fork-noslice-'));
  t.after(() => fs.rmSync(tmpHome, { recursive: true, force: true }));

  const baseSec = Math.floor(Date.parse('2026-12-22T10:15:00.000Z') / 1000);
  const { tel, scopeMap } = makeTelWithCache(tmpHome);
  tel.ensureLsClient = async () => ({
    server: { mode: 'ls-rpc', scopeKey: 'local' },
    call: async (method) => {
      if (method === 'GetAllCascadeTrajectories') {
        return {
          trajectorySummaries: {
            [FORK_ID]: {
              stepCount: 17184,
              trajectoryType: 22,
              lastModifiedTime: { seconds: String(baseSec) },
            },
          },
        };
      }
      if (method === 'GetCascadeTrajectory') {
        // Return fork trajectory without parentReferences.stepIndex -> effForkBase === 0
        return {
          numTotalSteps: 17184,
          trajectory: {
            cascadeId: FORK_ID,
            trajectoryType: 22,
            steps: [],
            generatorMetadata: [{
              stepIndices: [1],
              chatModel: { model: 'gemini-4-carbon-high', usage: { inputTokens: 1_560_000_000, outputTokens: 0 } },
            }],
          },
        };
      }
      if (method === 'GetCascadeTrajectoryGeneratorMetadata') {
        return {
          numTotalSteps: 17184,
          numTotalGeneratorMetadata: 1,
          generatorMetadata: [{
            stepIndices: [1],
            chatModel: { model: 'gemini-4-carbon-high', usage: { inputTokens: 1_560_000_000, outputTokens: 0 } },
          }],
        };
      }
      return {};
    },
  });

  const batch = await fetchUsageRollupBatch(
    tel,
    [{ id: FORK_ID, stepCount: 17184, lastModifiedSec: baseSec, trajectoryType: 22 }],
    { scopeKey: 'local' }
  );
  assert.equal(batch.records[0].mode, 'error');
  assert.equal(batch.records[0].error, 'fork_slice_unavailable');
  assert.equal(scopeMap.has(FORK_ID), false, 'Unsliced parent history must NOT be written into disk cache');

  // Direct helper guard: without allowForkTranscript, isForkConv remains blocked (PR #462 compatibility)
  const blocked = await resolveLocalTranscriptRollupRecord({
    tel, id: FORK_ID, isForkConv: true, scopeKey: 'local',
  });
  assert.equal(blocked, null);
});

test('#510: Home Studio hasUsageUpgrade allows smaller forkSliced:1 record to overwrite polluted 1.6B archived cache', async () => {
  const hsSrc = fs.readFileSync(path.join(ROOT, 'home-studio-panel.js'), 'utf8');
  const storageSrc = fs.readFileSync(path.join(ROOT, 'src', 'runtime', 'home-studio-storage.js'), 'utf8');
  const lsMap = new Map();
  const dirtyRec = {
    cascadeId: FORK_ID,
    stepCount: 17184,
    lastModifiedSec: 1766398500,
    calls: 5104,
    archived: true,
    subagent: false,
    days: { '2026-12-22': { calls: 5104, input: 1_560_000_000, output: 390_000, cacheRead: 0, cacheWrite: 0, total: 1_560_390_000, hours: { 10: 5104 }, models: {} } },
  };
  lsMap.set('ag-prism:trajRollup.v1', JSON.stringify({ [FORK_ID]: dirtyRec }));

  const healedRec = {
    cascadeId: FORK_ID,
    stepCount: 105,
    lastModifiedSec: 1766398500,
    calls: 34,
    archived: true,
    subagent: false,
    forkSliced: 1,
    days: { '2026-12-22': { calls: 34, input: 15_000_000, output: 700_000, cacheRead: 0, cacheWrite: 0, total: 15_700_000, hours: { 10: 34 }, models: {} } },
  };

  let bridgeCalls = 0;
  const fakeLs = {
    getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
    setItem: (k, v) => lsMap.set(k, String(v)),
    removeItem: (k) => lsMap.delete(k),
  };
  const win = {
    location: { href: 'http://localhost/' },
    __agPrismUsageBridge: {
      isOnline: () => true,
      listSummaries: async () => {
        bridgeCalls += 1;
        if (bridgeCalls === 1) {
          return { ok: true, scopeKey: 'local', summaries: [], records: [{ id: FORK_ID, archived: true, record: healedRec }] };
        }
        // Second call attempts a smaller non-upgrade record once BOTH are forkSliced:1 -> must NOT downgrade
        return {
          ok: true, scopeKey: 'local', summaries: [],
          records: [{ id: FORK_ID, archived: true, record: { ...healedRec, calls: 1, days: { '2026-12-22': { calls: 1, input: 100, output: 0, cacheRead: 0, cacheWrite: 0, total: 100, hours: { 10: 1 }, models: {} } } } }],
        };
      },
    },
  };
  const doc = {
    title: 'Antigravity',
    documentElement: { setAttribute() {}, getAttribute: () => null, removeAttribute() {} },
    querySelector: () => null,
    head: null,
    body: null,
  };
  const sb = {
    window: win, document: doc, localStorage: fakeLs, globalThis: win,
    Date, Math, Number, String, Boolean, Object, Array, Map, Set, WeakMap, Promise, JSON, RegExp, Error,
    setTimeout, clearTimeout, console,
  };
  win.window = win;
  win.globalThis = win;
  win.document = doc;
  win.localStorage = fakeLs;
  vm.createContext(sb);
  vm.runInContext(storageSrc, sb, { filename: 'home-studio-storage.js' });
  vm.runInContext(hsSrc, sb, { filename: 'home-studio-panel.js' });

  const OTHER_ID = '66666666-aaaa-4666-8666-666666666666';
  const ctl = win.__agPrismHomeStudioPanel.createHomeStudioPanelController({
    usageCore,
    getHomeLayout: () => 'studio',
    getLang: () => 'en',
    uiText: () => ({}),
    getDisplayName: () => '',
    ensureHooks: () => ({ store: { getState: () => ({ trajectorySummaries: { summaries: { [OTHER_ID]: { stepCount: 1, lastModifiedSec: 1766398500 } } } }) } }),
    canMountRealCanvas: () => false,
    setAttrIfChanged: () => {},
    runGuardedMut: (fn) => fn(),
  });
  await ctl.refreshUsageRollup(true);
  const afterHeal = JSON.parse(lsMap.get('ag-prism:trajRollup.v1'));
  assert.equal(afterHeal[FORK_ID].forkSliced, 1);
  assert.equal(afterHeal[FORK_ID].days['2026-12-22'].total, 15_700_000, 'Healed smaller forkSliced:1 record must overwrite dirty 1.6B cache');
  assert.equal(afterHeal[FORK_ID].calls, 34);

  await ctl.refreshUsageRollup(true);
  const afterSecond = JSON.parse(lsMap.get('ag-prism:trajRollup.v1'));
  assert.equal(afterSecond[FORK_ID].days['2026-12-22'].total, 15_700_000, 'Monotonic guard must stay intact once both records have forkSliced:1');
});

test('#510: renderer-proxy fork with _forkSliced !== true and allGms.length > 0 avoids allGms TDZ and skips unsliced disk cache', async (t) => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-fork-tdz-'));
  t.after(() => fs.rmSync(tmpHome, { recursive: true, force: true }));

  const ts = '2026-12-22T10:20:00.000Z';
  const baseSec = Math.floor(Date.parse(ts) / 1000);
  const { tel, scopeMap } = makeTelWithCache(tmpHome);
  tel.ensureLsClient = async () => ({
    server: { mode: 'renderer-proxy', scopeKey: 'local' },
    call: async (method) => {
      if (method === 'GetAllCascadeTrajectories') {
        return {
          trajectorySummaries: {
            [FORK_ID]: {
              stepCount: 120,
              trajectoryType: 22,
              lastModifiedTime: { seconds: String(baseSec) },
            },
          },
        };
      }
      return {};
    },
    trajectory: async () => ({
      numTotalSteps: 120,
      numTotalGeneratorMetadata: 1,
      trajectory: {
        cascadeId: FORK_ID,
        trajectoryType: 22,
        _forkSliced: false,
        steps: [{ metadata: { createdAt: ts, completedAt: ts } }],
        generatorMetadata: [{
          stepIndices: [1],
          chatModel: { model: 'gemini-4-carbon-high', usage: { inputTokens: 1_560_000_000, outputTokens: 0 } },
        }],
      },
    }),
  });

  const batch = await fetchUsageRollupBatch(
    tel,
    [{ id: FORK_ID, stepCount: 120, lastModifiedSec: baseSec, trajectoryType: 22 }],
    { scopeKey: 'local' }
  );
  assert.equal(batch.records[0].mode, 'full');
  assert.equal(batch.records[0].record.forkSliced, undefined, 'Unsliced renderer-proxy fork must not stamp forkSliced:1');
  assert.equal(scopeMap.has(FORK_ID), false, 'Unsliced renderer-proxy fork must not persist parent history into disk cache');
});
