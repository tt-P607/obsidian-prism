import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { open } from 'node:fs/promises';
import {
  MAX_CURSOR_ENTRIES,
  lineHasUsageTokenKey,
  createTranscriptIncrementalReader,
  clearTranscriptCursorCache,
  getTranscriptCursorCacheStats,
} from '../src/daemon/transcript-incremental-cursor.mjs';
import {
  analyzeLocalTranscriptForUsage,
  applyRecordMeta,
  MAX_TRANSCRIPT_BYTES,
} from '../src/daemon/telemetry-rollup-helpers.mjs';
import { releaseIdleTelemetry } from '../src/daemon/telemetry-cache.mjs';

const mkGuid = (n) => `11111111-2222-4333-8444-${String(n).padStart(12, '0')}`;

function ensureTranscriptFile(homeDir, cid, content) {
  const dir = path.join(homeDir, '.gemini', 'antigravity', 'brain', cid, '.system_generated', 'logs');
  fs.mkdirSync(dir, { recursive: true });
  const fp = path.join(dir, 'transcript.jsonl');
  fs.writeFileSync(fp, content, 'utf8');
  return fp;
}

function usageLine(step, tsIso, model, inp, cr, cw, out) {
  return JSON.stringify({
    step_index: step,
    created_at: tsIso,
    model,
    input_tokens: inp,
    cache_read_tokens: cr,
    cache_write_tokens: cw,
    output_tokens: out,
  });
}

test('lineHasUsageTokenKey rejects prose/escaped tool output keys and accepts real JSON keys', () => {
  assert.equal(lineHasUsageTokenKey(Buffer.from('not json "input_tokens":10')), false);
  assert.equal(lineHasUsageTokenKey(Buffer.from('{"type":"TOOL_OUTPUT","content":"input_tokens and output_tokens"}')), false);
  assert.equal(lineHasUsageTokenKey(Buffer.from('{"type":"TOOL_OUTPUT","content":"{\\"input_tokens\\":100,\\"output_tokens\\":50}"}')), false);
  assert.equal(lineHasUsageTokenKey(Buffer.from('{"step_index":1,"input_tokens":10}')), true);
  assert.equal(lineHasUsageTokenKey(Buffer.from('{"step_index":1,"output_tokens"  \t: 25}')), true);
  assert.equal(lineHasUsageTokenKey(Buffer.from('{"content":"{\\"input_tokens\\":1}","input_tokens":9}')), true);
  assert.equal(lineHasUsageTokenKey(Buffer.from('{"step_index":1,"content":"\\\\\\"input_tokens\\\\\\":1"}')), false);
});

test('incremental cursor matches cold full parse across appends, noise lines, and isolates caller mutations', async (t) => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-10wh-tx-'));
  t.after(() => {
    clearTranscriptCursorCache();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  });
  clearTranscriptCursorCache();

  const cid = mkGuid(1);
  const ts1 = '2026-12-01T08:00:00Z';
  const ts2 = '2026-12-02T09:30:00Z';
  const noiseLine = JSON.stringify({
    step_index: 1,
    type: 'TOOL_OUTPUT',
    content: 'grep hit: input_tokens output_tokens {"\\"input_tokens\\":999999"} ' + 'a'.repeat(4096),
  });
  const initLines = [
    usageLine(0, ts1, 'gemini-4-neon-high', 100, 200, 50, 25),
    noiseLine,
    usageLine(2, ts1, 'gemini-3.8-flash', 300, 400, 0, 60),
    // Padding > 4KB to test separate head/tail anchors
    noiseLine,
  ];
  const fp = ensureTranscriptFile(tmpHome, cid, initLines.join('\n') + '\n');

  const r1 = await analyzeLocalTranscriptForUsage(cid, { homeDir: tmpHome, workspace: 'ws-a' });
  assert.ok(r1);
  assert.equal(r1.calls, 2);

  // Mutate returned object heavily (simulating applyRecordMeta and external consumers)
  applyRecordMeta(r1, 'mutated-ws', 'mutated-parent', { dbSize: 12345, dbMtimeSec: 999 });
  const dKey = Object.keys(r1.days)[0];
  r1.days[dKey].total = -999999;
  r1.days[dKey].hours[0] = 777;
  r1.days[dKey].models['gemini-4-neon-high'].input = -1;

  // Append more valid lines + noise line
  const moreLines = [
    noiseLine,
    usageLine(5, ts2, 'gemini-4-neon-high', 500, 1000, 100, 120),
    JSON.stringify({ step_index: 6, created_at: ts2, model: 'gemini-4-neon-high', content: '\\"input_tokens\\":999', input_tokens: 40, output_tokens: 10 }),
  ];
  fs.appendFileSync(fp, moreLines.join('\n') + '\n', 'utf8');

  const incReader = createTranscriptIncrementalReader();
  const cold = await incReader.readUsage(cid, fp, { workspace: 'ws-a' });
  const inc = await analyzeLocalTranscriptForUsage(cid, { homeDir: tmpHome, workspace: 'ws-a' });
  assert.deepStrictEqual(inc, cold);
  assert.equal(inc.workspace, 'ws-a');
  assert.equal(inc.parentId, '');
  assert.equal(inc.calls, 4);

  // No-op re-read still returns identical unpolluted snapshot
  const incNoop = await analyzeLocalTranscriptForUsage(cid, { homeDir: tmpHome, workspace: 'ws-a' });
  assert.deepStrictEqual(incNoop, cold);
});

test('partial half-line, complete no-LF tail, truncation, overwrite, atomic replace, and effectiveStartIndex changes match full parse', async (t) => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-10wh-edge-'));
  t.after(() => {
    clearTranscriptCursorCache();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  });

  const cid = mkGuid(2);
  const ts = '2026-12-03T10:00:00Z';
  const base = [
    usageLine(0, ts, 'gemini-4-neon', 100, 0, 0, 50),
    JSON.stringify({ step_index: 1, type: 'TOOL_OUTPUT', content: 'p'.repeat(5000) }),
    usageLine(2, ts, 'gemini-4-neon', 200, 100, 0, 80),
  ].join('\n') + '\n';
  const fp = ensureTranscriptFile(tmpHome, cid, base);
  const reader = createTranscriptIncrementalReader();
  const coldCheck = async (opts = {}) => createTranscriptIncrementalReader().readUsage(cid, fp, opts);

  // 1) Initial full parse
  assert.deepStrictEqual(await reader.readUsage(cid, fp), await coldCheck());

  // 2) Truncated half-line JSON (no trailing newline) -> must not crash or advance past half-line
  const fullPendingLine = usageLine(3, ts, 'gemini-4-neon', 300, 0, 0, 90);
  const firstHalf = fullPendingLine.slice(0, 35);
  const secondHalf = fullPendingLine.slice(35);
  fs.appendFileSync(fp, firstHalf, 'utf8');
  assert.deepStrictEqual(await reader.readUsage(cid, fp), await coldCheck());

  // 3) Complete the half-line WITHOUT newline yet -> transient projection matches cold parse without committing cursor
  fs.appendFileSync(fp, secondHalf, 'utf8');
  assert.deepStrictEqual(await reader.readUsage(cid, fp), await coldCheck());

  // 4) Finally append newline -> must parse exactly once (no double count!)
  fs.appendFileSync(fp, '\n', 'utf8');
  const afterCommit = await reader.readUsage(cid, fp);
  assert.deepStrictEqual(afterCommit, await coldCheck());
  assert.equal(afterCommit.calls, 3);

  // 5) Overwrite head bytes in place while keeping same size -> SHA-256 head anchor invalidates cursor
  const contentBuf = fs.readFileSync(fp);
  const mutated = Buffer.from(contentBuf);
  const origStr = mutated.toString('utf8').replace('"input_tokens":100', '"input_tokens":777');
  assert.equal(Buffer.byteLength(origStr, 'utf8'), contentBuf.length);
  fs.writeFileSync(fp, origStr, 'utf8');
  const afterHeadEdit = await reader.readUsage(cid, fp);
  assert.deepStrictEqual(afterHeadEdit, await coldCheck());
  assert.equal(reader.getStats().fallbacks, 1);

  // 6) Truncate smaller -> fallback
  const shorter = usageLine(0, ts, 'gemini-4-neon', 42, 0, 0, 8) + '\n';
  fs.writeFileSync(fp, shorter, 'utf8');
  assert.deepStrictEqual(await reader.readUsage(cid, fp), await coldCheck());
  assert.equal(reader.getStats().fallbacks, 2);

  // 7) Atomic rename replacement -> fallback
  const tmpNew = `${fp}.tmp`;
  fs.writeFileSync(tmpNew, usageLine(0, ts, 'gemini-3.8-flash', 9, 0, 0, 1) + '\n', 'utf8');
  fs.renameSync(tmpNew, fp);
  assert.deepStrictEqual(await reader.readUsage(cid, fp), await coldCheck());
  assert.equal(reader.getStats().fallbacks, 3);

  // 8) effectiveStartIndex change -> fallback
  assert.deepStrictEqual(await reader.readUsage(cid, fp, { effectiveStartIndex: 1 }), await coldCheck({ effectiveStartIndex: 1 }));
  assert.equal(reader.getStats().fallbacks, 4);

  // 9) Fallback timestamp change when record lacked created_at -> fallback (#5 overwrite to noTsLine, #6 fallbackTsMs change)
  const noTsLine = JSON.stringify({ step_index: 0, model: 'gemini-4-neon', input_tokens: 55, output_tokens: 5 }) + '\n';
  fs.writeFileSync(fp, noTsLine, 'utf8');
  const dayA = await reader.readUsage(cid, fp, { lastModifiedSec: Math.floor(Date.parse('2026-12-01T12:00:00Z') / 1000) });
  const dayB = await reader.readUsage(cid, fp, { lastModifiedSec: Math.floor(Date.parse('2026-12-05T12:00:00Z') / 1000) });
  assert.deepStrictEqual(dayA, await coldCheck({ lastModifiedSec: Math.floor(Date.parse('2026-12-01T12:00:00Z') / 1000) }));
  assert.deepStrictEqual(dayB, await coldCheck({ lastModifiedSec: Math.floor(Date.parse('2026-12-05T12:00:00Z') / 1000) }));
  assert.notEqual(Object.keys(dayA.days)[0], Object.keys(dayB.days)[0]);
  assert.equal(reader.getStats().fallbacks, 6);
});

test('LRU caps at maxEntries=16, crossing maxFileBytes allows bounded incremental resume, and releaseIdleTelemetry clears cache', async (t) => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-10wh-lru-'));
  t.after(() => {
    clearTranscriptCursorCache();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  });

  // 1) LRU maxEntries = 16
  clearTranscriptCursorCache();
  const ts = '2026-12-04T08:00:00Z';
  for (let i = 1; i <= 20; i += 1) {
    const cid = mkGuid(100 + i);
    ensureTranscriptFile(tmpHome, cid, usageLine(0, ts, 'gemini-4-neon', i, 0, 0, 1) + '\n');
    await analyzeLocalTranscriptForUsage(cid, { homeDir: tmpHome });
  }
  assert.equal(MAX_CURSOR_ENTRIES, 16);
  assert.equal(getTranscriptCursorCacheStats().entries, 16);

  // 2) releaseIdleTelemetry clears global cursor cache
  const fakeTel = {
    _entryStores: new Map(),
    _backendSummariesCache: new Map(),
    _lastTelemetryActivityAt: 0,
    _telemetryInFlight: 0,
  };
  assert.equal(releaseIdleTelemetry(fakeTel, true), true);
  assert.equal(getTranscriptCursorCacheStats().entries, 0);

  // 3) File crossing maxFileBytes with valid cursor continues incrementally as long as delta <= maxFileBytes
  const capCid = mkGuid(200);
  const line1 = usageLine(0, ts, 'gemini-4-neon', 100, 0, 0, 20) + '\n';
  const line2 = usageLine(1, ts, 'gemini-4-neon', 50, 0, 0, 10) + '\n';
  const capLimit = Buffer.byteLength(line1, 'utf8') + 10;
  const fp = ensureTranscriptFile(tmpHome, capCid, line1);
  const reader = createTranscriptIncrementalReader();
  const r1 = await reader.readUsage(capCid, fp, { maxFileBytes: capLimit });
  assert.ok(r1);
  assert.equal(r1.calls, 1);

  fs.appendFileSync(fp, line2, 'utf8');
  assert.ok(fs.statSync(fp).size > capLimit);
  // Cold read exceeding cap returns null (preserves PR #462 invariant)
  assert.equal(await createTranscriptIncrementalReader().readUsage(capCid, fp, { maxFileBytes: capLimit }), null);
  // Warm incremental cursor with delta <= capLimit resumes seamlessly
  const r2 = await reader.readUsage(capCid, fp, { maxFileBytes: capLimit });
  assert.ok(r2);
  assert.equal(r2.calls, 2);
  // Delta exceeding capLimit stops cleanly and returns null
  fs.appendFileSync(fp, 'x'.repeat(capLimit + 20) + '\n', 'utf8');
  assert.equal(await reader.readUsage(capCid, fp, { maxFileBytes: capLimit }), null);
  assert.equal(MAX_TRANSCRIPT_BYTES, 64 * 1024 * 1024);
});

test('slow chunked 16KB reads still produce identical results', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-10wh-chunk-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const fp = path.join(tmpDir, 'transcript.jsonl');
  const ts = '2026-12-05T11:00:00Z';
  const lines = [];
  for (let i = 0; i < 12; i += 1) {
    lines.push(JSON.stringify({ step_index: i * 2, type: 'TOOL_OUTPUT', content: 'z'.repeat(8192) }));
    lines.push(usageLine(i * 2 + 1, ts, 'gemini-4-neon', 100 + i, 50, 0, 20));
  }
  fs.writeFileSync(fp, lines.join('\n') + '\n', 'utf8');

  const slowOpen = async (p) => {
    const real = await open(p, 'r');
    return {
      stat: (o) => real.stat(o),
      close: () => real.close(),
      read: async (buf, offset, length, position) => {
        const capped = Math.min(length, 4096);
        return real.read(buf, offset, capped, position);
      },
    };
  };
  const slowReader = createTranscriptIncrementalReader({ openFile: slowOpen, readChunkBytes: 4096 });
  const refReader = createTranscriptIncrementalReader();
  assert.deepStrictEqual(await slowReader.readUsage(mkGuid(300), fp), await refReader.readUsage(mkGuid(300), fp));

  fs.appendFileSync(fp, usageLine(99, ts, 'gemini-3.8-flash', 250, 100, 10, 40) + '\n', 'utf8');
  assert.deepStrictEqual(await slowReader.readUsage(mkGuid(300), fp), await refReader.readUsage(mkGuid(300), fp));
  assert.equal(slowReader.getStats().hits, 1);
});
