import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  QUOTA_SNAPSHOT_FILENAME,
  QUOTA_SNAPSHOT_SCHEMA_VERSION,
  QUOTA_SNAPSHOT_RECOMMENDED_STALE_SEC,
  resolveQuotaSnapshotPath,
  sanitizeQuotaSnapshot,
  persistQuotaSnapshot,
  hasExpiredPoolWindowPast,
  scheduleQuotaSnapshotSync,
} from '../src/daemon/quota-snapshot-store.mjs';
import { TelemetrySubsystem } from '../src/daemon/telemetry-subsystem.mjs';

function makeTempDir(prefix) {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

test('quota-snapshot 1: strict allowlist redaction strips email, account hash, tokens, cookies, CSRF, paths, and raw errors', () => {
  const now = Date.parse('2027-01-02T03:00:00.000Z');
  const rawSnap = {
    connection: 'live',
    error: 'Bearer secret-token-xyz failed at C:\\Users\\Alice\\.gemini\\config.json',
    sessionError: 'Cookie: SID=evil-cookie; csrf_token=abcd1234',
    persistenceError: '/Users/alice/private/state.db',
    quotaContext: '0c159234c54f3f4aa65a4e1ceea5ab19f23e605cb6320ead6ca99af420dd3055',
    email: 'alice@example.com',
    identity: 'alice@example.com',
    quotaUpdatedAt: '2027-01-02T02:59:30.000Z',
    source: 'Antigravity local API',
    transport: 'renderer-proxy',
    speed: { conversationId: '7cdc46a2-7b59-4169-a448-5088c4be84a8', tokens: { totalTokens: 123456 } },
    conversations: [{ id: '7cdc46a2-7b59-4169-a448-5088c4be84a8', title: 'Secret Chat' }],
    groups: [
      {
        id: 'gemini',
        name: 'Gemini alice@example.com',
        description: 'Bearer secret-token-xyz in C:\\Users\\Alice',
        windows: {
          '5h': {
            available: true,
            id: 'gemini-5h',
            remaining: 1.0016121,
            resetAt: '2027-01-02T07:00:32.000Z',
            expired: false,
            disabled: false,
            description: 'secret raw server description',
            pace: 'low',
            paceTrend: 'fast',
            etaMs: 2626158.4,
          },
          weekly: {
            available: true,
            id: 'gemini-weekly',
            remaining: 0.8630527,
            resetAt: '2027-01-02T21:51:25.000Z',
            expired: false,
            disabled: false,
            pace: 'ok',
            paceTrend: 'slow',
            etaMs: 3370377889,
          },
        },
      },
      {
        id: 'custom_pool',
        name: 'user@corp.com Bearer token',
        windows: {
          '5h': {
            available: true,
            remaining: 0.5,
            resetAt: '2027-01-02T02:55:00.000Z',
            expired: false,
            disabled: false,
            pace: 'not-a-valid-pace',
            paceTrend: 'evil-trend',
          },
        },
      },
    ],
  };

  const clean = sanitizeQuotaSnapshot(rawSnap, { now });
  const json = JSON.stringify(clean);

  assert.equal(clean.schemaVersion, QUOTA_SNAPSHOT_SCHEMA_VERSION);
  assert.equal(clean.status, 'live');
  assert.equal(clean.stale, false);
  assert.equal(clean.staleReason, null);
  assert.equal(clean.updatedAt, '2027-01-02T03:00:00.000Z');
  assert.equal(clean.quotaUpdatedAt, '2027-01-02T02:59:30.000Z');
  assert.equal(clean.recommendedStaleAfterSec, QUOTA_SNAPSHOT_RECOMMENDED_STALE_SEC);
  assert.equal(clean.pools.length, 2);

  assert.equal(clean.pools[0].id, 'gemini');
  assert.equal(clean.pools[0].name, 'Gemini');
  assert.equal(clean.pools[0].windows['5h'].remainingFraction, 1);
  assert.equal(clean.pools[0].windows['5h'].remainingPercent, 100);
  assert.equal(clean.pools[0].windows['5h'].etaMs, 2626158);
  assert.equal(clean.pools[0].windows.weekly.remainingFraction, 0.8631);
  assert.equal(clean.pools[0].windows.weekly.remainingPercent, 86.3);

  // Sensitive custom pool name falls back to sanitized id; past resetAt flips expired=true
  assert.equal(clean.pools[1].id, 'custom_pool');
  assert.equal(clean.pools[1].name, 'custom_pool');
  assert.equal(clean.pools[1].windows['5h'].expired, true);
  assert.equal(clean.pools[1].windows['5h'].pace, null);
  assert.equal(clean.pools[1].windows['5h'].paceTrend, null);
  assert.equal(clean.pools[1].windows.weekly, null);

  for (const forbidden of [
    'alice@example.com',
    'user@corp.com',
    '0c159234c54f3f4aa65a4e1ceea5ab19',
    'secret-token-xyz',
    'evil-cookie',
    'abcd1234',
    'C:\\Users\\Alice',
    '/Users/alice',
    'Secret Chat',
    '7cdc46a2-7b59-4169-a448-5088c4be84a8',
    'secret raw server description',
    'quotaContext',
    'Bearer',
  ]) {
    assert.equal(json.includes(forbidden), false, `Snapshot must never leak "${forbidden}"`);
  }
});

test('quota-snapshot 2: transient offline preserves last pools with refreshed expiry, while disabled/local_api_key clear pools', () => {
  const t1 = Date.parse('2027-01-02T03:00:00.000Z');
  const good = sanitizeQuotaSnapshot(
    {
      connection: 'live',
      quotaUpdatedAt: '2027-01-02T02:59:00.000Z',
      groups: [
        {
          id: 'gemini',
          name: 'Gemini',
          windows: {
            '5h': { available: true, remaining: 0.72, resetAt: '2027-01-02T03:05:00.000Z', expired: false, disabled: false },
            weekly: { available: true, remaining: 0.88, resetAt: '2027-01-04T00:00:00.000Z', expired: false, disabled: false },
          },
        },
      ],
    },
    { now: t1 },
  );

  // Offline past 5h resetAt carries pools, sets status=stale, and flips 5h expired=true
  const t2 = Date.parse('2027-01-02T03:10:00.000Z');
  const carried = sanitizeQuotaSnapshot(
    { connection: 'offline', error: 'timeout', groups: [] },
    { now: t2, previousPayload: good },
  );
  assert.equal(carried.status, 'stale');
  assert.equal(carried.stale, true);
  assert.equal(carried.staleReason, 'refresh_failed');
  assert.equal(carried.quotaUpdatedAt, '2027-01-02T02:59:00.000Z');
  assert.equal(carried.pools.length, 1);
  assert.equal(carried.pools[0].windows['5h'].expired, true);
  assert.equal(carried.pools[0].windows.weekly.expired, false);
  assert.equal(hasExpiredPoolWindowPast(carried, t2, 65_000), true);

  // Explicit disabled does not carry stale pools
  const disabled = sanitizeQuotaSnapshot(
    { connection: 'disabled', groups: [] },
    { now: t2, previousPayload: good },
  );
  assert.equal(disabled.status, 'disabled');
  assert.equal(disabled.stale, true);
  assert.equal(disabled.staleReason, 'telemetry_disabled');
  assert.deepEqual(disabled.pools, []);

  // Local Gemini API key mode reports clean status without carrying stale pools
  const apiKey = sanitizeQuotaSnapshot(
    { connection: 'live', isUsingLocalGeminiApiKey: true, groups: [] },
    { now: t2, previousPayload: good },
  );
  assert.equal(apiKey.status, 'local_api_key');
  assert.equal(apiKey.stale, false);
  assert.equal(apiKey.staleReason, 'local_gemini_api_key');
  assert.deepEqual(apiKey.pools, []);
});

test('quota-snapshot 3: persistQuotaSnapshot writes atomically, throttles identical digests, and ignores remote SSH scope', async () => {
  const dir = makeTempDir('ag-prism-quota-snap-');
  try {
    const tel = { resolveDataDir: () => dir };
    const snapPath = resolveQuotaSnapshotPath(dir);
    assert.equal(path.basename(snapPath), QUOTA_SNAPSHOT_FILENAME);

    const baseSnap = {
      connection: 'live',
      quotaUpdatedAt: '2027-01-02T03:00:00.000Z',
      groups: [
        {
          id: 'gemini',
          name: 'Gemini',
          windows: {
            '5h': { available: true, remaining: 0.75, resetAt: '2027-01-02T07:00:00.000Z', expired: false, disabled: false },
          },
        },
      ],
    };

    // Remote scope must never overwrite local snapshot
    const ignoredRemote = await persistQuotaSnapshot(tel, { ...baseSnap, scopeKey: 'ssh:prod-host' }, { now: 1_800_000_000_000 });
    assert.equal(ignoredRemote, false);
    assert.equal(fs.existsSync(snapPath), false);

    // First local write persists
    const w1 = await persistQuotaSnapshot(tel, baseSnap, { now: 1_800_000_000_000, minWriteIntervalMs: 30_000 });
    assert.equal(w1, true);
    const parsed1 = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
    assert.equal(parsed1.pools[0].windows['5h'].remainingPercent, 75);

    // Identical content within minWriteIntervalMs is deduped
    const w2 = await persistQuotaSnapshot(tel, baseSnap, { now: 1_800_000_010_000, minWriteIntervalMs: 30_000 });
    assert.equal(w2, false);

    // Changed remaining writes immediately even inside throttle window
    const updatedSnap = {
      ...baseSnap,
      groups: [
        {
          id: 'gemini',
          name: 'Gemini',
          windows: {
            '5h': { available: true, remaining: 0.62, resetAt: '2027-01-02T07:00:00.000Z', expired: false, disabled: false },
          },
        },
      ],
    };
    const w3 = await persistQuotaSnapshot(tel, updatedSnap, { now: 1_800_000_012_000, minWriteIntervalMs: 30_000 });
    assert.equal(w3, true);
    const parsed3 = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
    assert.equal(parsed3.pools[0].windows['5h'].remainingPercent, 62);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('quota-snapshot 4: TelemetrySubsystem.refreshQuotaSnapshotNow & scheduleQuotaSnapshotSync respect freshness and clean cancellation', async () => {
  const dir = makeTempDir('ag-prism-quota-sync-');
  try {
    let calls = 0;
    const receivedInputs = [];
    const tel = new TelemetrySubsystem({
      metricsProvider: async (input) => {
        calls += 1;
        receivedInputs.push(input);
        return {
          connection: 'live',
          quotaUpdatedAt: '2027-01-02T03:00:00.000Z',
          groups: [
            {
              id: 'claude',
              name: 'Claude / GPT',
              windows: {
                '5h': { available: true, remaining: 1, resetAt: '2027-01-02T08:00:00.000Z', expired: false, disabled: false },
                weekly: { available: true, remaining: 0.8, resetAt: '2027-01-08T06:00:00.000Z', expired: false, disabled: false },
              },
            },
          ],
        };
      },
      getCdp: () => ({ readConfig: () => ({ telemetryModule: 'auto' }) }),
    });
    tel._telemetryDataDir = dir;

    const ok = await tel.refreshQuotaSnapshotNow();
    assert.equal(ok, true);
    assert.equal(calls, 1);
    assert.equal(receivedInputs[0].selectLatest, false);
    assert.equal(receivedInputs[0].includeConversations, false);
    assert.equal(receivedInputs[0].quotaRefresh, true);

    const disk = JSON.parse(fs.readFileSync(resolveQuotaSnapshotPath(dir), 'utf8'));
    assert.equal(disk.status, 'live');
    assert.equal(disk.pools[0].id, 'claude');
    assert.equal(disk.pools[0].windows.weekly.remainingPercent, 80);

    // Background sync skips when snapshot was just written and still fresh
    const handle = scheduleQuotaSnapshotSync({
      telemetrySubsystem: tel,
      isRunning: () => true,
      initialDelayMs: 50,
      intervalMs: 500,
      freshThresholdMs: 60_000,
      enableInTests: true,
    });
    await new Promise((r) => setTimeout(r, 110));
    handle.cancel();
    assert.equal(calls, 1, 'Background sync must skip redundant RPC when snapshot is already fresh');

    await tel.disposeAll();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
