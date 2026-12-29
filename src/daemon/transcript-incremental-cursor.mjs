// 增量 transcript.jsonl 尾指针游标模块（有界 LRU + 首尾 4KB SHA-256 锚点 + Buffer 键名预筛，零外部依赖）
import path from 'node:path';
import { createHash } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { open } from 'node:fs/promises';

export const MAX_CURSOR_ENTRIES = 16;
export const ANCHOR_BYTES = 4096;
const DEFAULT_MAX_FILE_BYTES = 64 * 1024 * 1024;
const DEFAULT_MAX_LINE_BYTES = 512 * 1024;
const DEFAULT_READ_CHUNK_BYTES = 256 * 1024;
const KEY_INPUT_BUF = Buffer.from('"input_tokens"', 'utf8');
const KEY_OUTPUT_BUF = Buffer.from('"output_tokens"', 'utf8');
const OPEN_READ_FLAGS = (fsConstants.O_RDONLY || 0) | (fsConstants.O_NOFOLLOW || 0);

const pad2 = (v) => (v < 10 ? `0${v}` : String(v));
const toFinNum = (v) => ((typeof v === 'number' || typeof v === 'bigint' || typeof v === 'string') && Number.isFinite(Number(v)) ? Number(v) : 0);
const normalizeCacheKey = (fp) => (process.platform === 'win32' ? path.resolve(fp).toLowerCase() : path.resolve(fp));
const sha256Hex = (buf) => createHash('sha256').update(buf).digest('hex');
const emptyAcc = () => ({ calls: 0, maxStepIdx: -1, maxTsSec: 0, usedFallbackTs: false, days: {} });
const posNum = (v, fb) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : fb);

function cloneAcc(acc) {
  const days = {};
  for (const dk of Object.keys(acc.days)) {
    const src = acc.days[dk], models = {};
    for (const mk of Object.keys(src.models)) models[mk] = { ...src.models[mk] };
    days[dk] = { ...src, hours: src.hours.slice(), models };
  }
  return { ...acc, days };
}

function hasJsonKey(buf, needle) {
  for (let from = 0; from < buf.length;) {
    const idx = buf.indexOf(needle, from);
    if (idx === -1) return false;
    let bs = 0;
    for (let i = idx - 1; i >= 0 && buf[i] === 0x5c; i -= 1) bs += 1;
    if ((bs & 1) === 0) {
      let p = idx + needle.length;
      while (p < buf.length && (buf[p] === 0x20 || buf[p] === 0x09 || buf[p] === 0x0d || buf[p] === 0x0a)) p += 1;
      if (p < buf.length && buf[p] === 0x3a) return true;
    }
    from = idx + needle.length;
  }
  return false;
}

export function lineHasUsageTokenKey(buf) {
  return Boolean(buf && buf.length >= 16 && buf[0] === 0x7b && (hasJsonKey(buf, KEY_INPUT_BUF) || hasJsonKey(buf, KEY_OUTPUT_BUF)));
}

function applyLineToState(rawBuf, acc, fallbackTsMs) {
  const buf = rawBuf.length > 0 && rawBuf[rawBuf.length - 1] === 0x0d ? rawBuf.subarray(0, rawBuf.length - 1) : rawBuf;
  if (!lineHasUsageTokenKey(buf)) return;
  let o;
  try { o = JSON.parse(buf.toString('utf8')); } catch { return; }
  if (!o || typeof o !== 'object') return;
  const i0 = toFinNum(o.input_tokens), cr = toFinNum(o.cache_read_tokens), cw = toFinNum(o.cache_write_tokens), o0 = toFinNum(o.output_tokens);
  const tot = i0 + cr + cw + o0;
  if (tot <= 0 && !i0 && !o0) return;
  if (Number.isSafeInteger(o.step_index) && o.step_index >= 0 && o.step_index > acc.maxStepIdx) acc.maxStepIdx = o.step_index;
  const parsedTs = o.created_at ? Date.parse(o.created_at) : 0;
  const hasParsedTs = Number.isFinite(parsedTs) && parsedTs > 0;
  if (!hasParsedTs) acc.usedFallbackTs = true;
  const tsMs = hasParsedTs ? parsedTs : fallbackTsMs;
  if (!tsMs || !Number.isFinite(tsMs) || tsMs <= 0) return;
  const d = new Date(tsMs);
  const dk = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const model = o.model ? String(o.model).trim() || 'unknown' : 'unknown';
  const day = (acc.days[dk] ||= { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, calls: 0, hours: new Array(24).fill(0), models: {} });
  const mod = (day.models[model] ||= { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, calls: 0 });
  for (const b of [day, mod]) { b.calls += 1; b.input += i0; b.output += o0; b.cacheRead += cr; b.cacheWrite += cw; b.total += tot; }
  day.hours[d.getHours()] = (day.hours[d.getHours()] || 0) + 1;
  acc.calls += 1;
  const tsSecVal = Math.floor(tsMs / 1000);
  if (tsSecVal > acc.maxTsSec) acc.maxTsSec = tsSecVal;
}

async function readExact(fh, position, length, stats) {
  if (length <= 0) return Buffer.alloc(0);
  const buf = Buffer.allocUnsafe(length);
  let got = 0;
  while (got < length) {
    const { bytesRead } = await fh.read(buf, got, length - got, position + got);
    if (!bytesRead) break;
    got += bytesRead;
    stats.bytesRead += bytesRead;
  }
  return got === length ? buf : buf.subarray(0, got);
}

async function readAnchors(fh, committedOffset, stats, reusedHead = null) {
  const headAnchorLen = Math.min(ANCHOR_BYTES, committedOffset);
  const tailAnchorOffset = Math.max(0, committedOffset - ANCHOR_BYTES);
  const tailAnchorLen = committedOffset - tailAnchorOffset;
  let headAnchorHash = reusedHead && reusedHead.headAnchorLen === headAnchorLen ? reusedHead.headAnchorHash : '';
  if (!headAnchorHash) {
    const headBuf = await readExact(fh, 0, headAnchorLen, stats);
    if (headBuf.length !== headAnchorLen) return null;
    headAnchorHash = sha256Hex(headBuf);
  }
  if (tailAnchorOffset === 0 && tailAnchorLen === headAnchorLen) {
    return { headAnchorLen, headAnchorHash, tailAnchorOffset, tailAnchorLen, tailAnchorHash: headAnchorHash };
  }
  const tailBuf = await readExact(fh, tailAnchorOffset, tailAnchorLen, stats);
  return tailBuf.length === tailAnchorLen ? { headAnchorLen, headAnchorHash, tailAnchorOffset, tailAnchorLen, tailAnchorHash: sha256Hex(tailBuf) } : null;
}

async function isCursorValid(fh, cursor, meta, stats) {
  if (!cursor || cursor.offset <= 0 || meta.size < cursor.offset) return false;
  if (cursor.effectiveStartIndex !== meta.effectiveStartIndex || cursor.maxLineBytes !== meta.maxLineBytes) return false;
  if (cursor.accumulatorState.usedFallbackTs && cursor.fallbackTsMs !== meta.fallbackTsMs) return false;
  if (cursor.ino !== 0n && meta.ino !== 0n && cursor.ino !== meta.ino) return false;
  if (cursor.birthtimeMs > 0 && meta.birthtimeMs > 0 && cursor.birthtimeMs !== meta.birthtimeMs) return false;
  const headBuf = await readExact(fh, 0, cursor.headAnchorLen, stats);
  if (headBuf.length !== cursor.headAnchorLen || sha256Hex(headBuf) !== cursor.headAnchorHash) return false;
  if (cursor.tailAnchorOffset === 0 && cursor.tailAnchorLen === cursor.headAnchorLen) return true;
  const tailBuf = await readExact(fh, cursor.tailAnchorOffset, cursor.tailAnchorLen, stats);
  return tailBuf.length === cursor.tailAnchorLen && sha256Hex(tailBuf) === cursor.tailAnchorHash;
}

async function scanFromOffset(fh, startOffset, fileSize, maxLineBytes, acc, fallbackTsMs, chunkSize, stats) {
  let pos = startOffset, committedOffset = startOffset, pendingParts = [], pendingBytes = 0, skippingLongLine = false;
  const readBuf = fileSize > startOffset ? Buffer.allocUnsafe(Math.min(chunkSize, fileSize - startOffset)) : null;
  while (pos < fileSize && readBuf) {
    const { bytesRead } = await fh.read(readBuf, 0, Math.min(readBuf.length, fileSize - pos), pos);
    if (!bytesRead) break;
    stats.bytesRead += bytesRead;
    const chunk = readBuf.subarray(0, bytesRead);
    for (let start = 0; start < chunk.length;) {
      const nl = chunk.indexOf(0x0a, start);
      if (nl === -1) {
        if (!skippingLongLine) {
          const tailLen = chunk.length - start;
          if (pendingBytes + tailLen > maxLineBytes) { pendingParts = []; pendingBytes = 0; skippingLongLine = true; }
          else { pendingParts.push(Buffer.from(chunk.subarray(start))); pendingBytes += tailLen; }
        }
        break;
      }
      const seg = chunk.subarray(start, nl);
      committedOffset = pos + nl + 1;
      start = nl + 1;
      if (skippingLongLine) { skippingLongLine = false; continue; }
      if (pendingBytes + seg.length > maxLineBytes) { pendingParts = []; pendingBytes = 0; continue; }
      const fullBuf = pendingParts.length ? (pendingParts.push(seg), Buffer.concat(pendingParts, pendingBytes + seg.length)) : seg;
      pendingParts = [];
      pendingBytes = 0;
      applyLineToState(fullBuf, acc, fallbackTsMs);
    }
    pos += bytesRead;
  }
  const trailingBuf = !skippingLongLine && pendingBytes > 0 && pendingBytes <= maxLineBytes
    ? (pendingParts.length > 1 ? Buffer.concat(pendingParts, pendingBytes) : pendingParts[0]) : null;
  return { committedOffset, trailingBuf };
}

export function createTranscriptIncrementalReader({ maxEntries = MAX_CURSOR_ENTRIES, openFile = (p) => open(p, OPEN_READ_FLAGS), readChunkBytes = DEFAULT_READ_CHUNK_BYTES } = {}) {
  const cache = new Map();
  const stats = { hits: 0, misses: 0, fallbacks: 0, bytesRead: 0, bytesSkipped: 0 };
  const putCursor = (key, entry) => {
    cache.delete(key);
    cache.set(key, entry);
    while (cache.size > maxEntries) cache.delete(cache.keys().next().value);
  };
  return {
    clear() { cache.clear(); },
    resetStats() { stats.hits = stats.misses = stats.fallbacks = stats.bytesRead = stats.bytesSkipped = 0; },
    getStats() { return { entries: cache.size, ...stats }; },
    async readUsage(id, filePath, opts = {}) {
      const { stepCount = 0, lastModifiedSec = 0, subagent = false, workspace = '', parentId = '', fallbackMtimeMs = 0, effectiveStartIndex = 0 } = opts;
      const maxFileBytes = posNum(opts.maxFileBytes, DEFAULT_MAX_FILE_BYTES);
      const maxLineBytes = posNum(opts.maxLineBytes, DEFAULT_MAX_LINE_BYTES);
      const chunkBytes = posNum(opts.readChunkBytes, readChunkBytes);
      const key = normalizeCacheKey(filePath), cached = cache.get(key) || null;
      const fh = await openFile(filePath).catch(() => null);
      if (!fh) { cache.delete(key); return null; }
      try {
        const st = await fh.stat({ bigint: true });
        if (!st.isFile()) { cache.delete(key); return null; }
        const size = Number(st.size), ino = typeof st.ino === 'bigint' ? st.ino : BigInt(st.ino || 0);
        const birthtimeMs = Number(st.birthtimeMs || 0), mtimeMs = Number(st.mtimeMs || fallbackMtimeMs || 0);
        const fallbackTsMs = lastModifiedSec > 0 ? lastModifiedSec * 1000 : mtimeMs;
        const meta = { size, ino, birthtimeMs, fallbackTsMs, effectiveStartIndex, maxLineBytes };
        let acc = emptyAcc(), startOffset = 0, reused = false;
        if (cached && await isCursorValid(fh, cached, meta, stats)) {
          if (size - cached.offset > maxFileBytes) { cache.delete(key); return null; }
          acc = cloneAcc(cached.accumulatorState); startOffset = cached.offset; reused = true;
          stats.hits += 1; stats.bytesSkipped += startOffset;
        } else {
          if (cached) { cache.delete(key); stats.fallbacks += 1; } else stats.misses += 1;
          if (size > maxFileBytes) return null;
        }
        const { committedOffset, trailingBuf } = await scanFromOffset(fh, startOffset, size, maxLineBytes, acc, fallbackTsMs, chunkBytes, stats);
        if (committedOffset > 0) {
          if (reused && committedOffset === cached.offset) putCursor(key, { ...cached, size, mtimeMs });
          else {
            const anchors = await readAnchors(fh, committedOffset, stats, reused ? cached : null);
            if (anchors) putCursor(key, { size, ino, birthtimeMs, offset: committedOffset, fallbackTsMs, effectiveStartIndex, maxLineBytes, ...anchors, accumulatorState: acc });
          }
        } else cache.delete(key);
        const outAcc = cloneAcc(acc);
        if (trailingBuf) applyLineToState(trailingBuf, outAcc, fallbackTsMs);
        if (outAcc.calls === 0) return null;
        return {
          cascadeId: String(id), stepCount: Math.max(Number(stepCount || 0), outAcc.maxStepIdx + 1),
          lastModifiedSec: Math.max(Number(lastModifiedSec || 0), outAcc.maxTsSec, Math.floor(mtimeMs / 1000)),
          gmCount: outAcc.calls, subagent: Boolean(subagent), workspace: String(workspace || ''),
          parentId: String(parentId || ''), calls: outAcc.calls, days: outAcc.days,
        };
      } catch { cache.delete(key); return null; } finally { await fh.close().catch(() => {}); }
    },
  };
}

const defaultReader = createTranscriptIncrementalReader();
export const clearTranscriptCursorCache = () => defaultReader.clear();
export const getTranscriptCursorCacheStats = () => defaultReader.getStats();
export const readTranscriptUsageIncremental = (id, filePath, opts) => defaultReader.readUsage(id, filePath, opts);
