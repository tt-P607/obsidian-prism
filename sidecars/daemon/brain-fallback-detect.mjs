// Safe cold-start brain/ subagent fallback detector & Windows transient handle retry helper
import fs from 'node:fs';
import path from 'node:path';

const GUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const SUBAGENT_MARKER_FILE_RE = /^(?:subagent|swarm[-_]worker)(?:[-_.]|$)/i;
const BRAIN_FALLBACK_ALLOWED_TOP_ENTRIES = new Set(['.system_generated', '.tempmediastorage', 'scratch']);
const BRAIN_TRANSCRIPT_PROBE_BYTES = 4096;
const BRAIN_FALLBACK_ASYNC_CONCURRENCY = 16;
const BRAIN_FALLBACK_CACHE_MAX_ENTRIES = 4096;
const WIN_LOCK_RETRY_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);
const BRAIN_FALLBACK_CACHE_BY_FS = new WeakMap();

function getBrainFallbackCache(fsImpl) {
  const key = fsImpl && typeof fsImpl === 'object' ? fsImpl : fs;
  let cache = BRAIN_FALLBACK_CACHE_BY_FS.get(key);
  if (!cache) {
    cache = new Map();
    BRAIN_FALLBACK_CACHE_BY_FS.set(key, cache);
  }
  return cache;
}

function lruGet(cache, key) {
  if (!cache.has(key)) return undefined;
  const val = cache.get(key);
  cache.delete(key);
  cache.set(key, val);
  return val;
}

function lruSet(cache, key, val, maxEntries = BRAIN_FALLBACK_CACHE_MAX_ENTRIES) {
  const limit = Math.max(1, Number.isInteger(maxEntries) ? maxEntries : BRAIN_FALLBACK_CACHE_MAX_ENTRIES);
  if (cache.has(key)) cache.delete(key);
  cache.set(key, val);
  while (cache.size > limit) {
    cache.delete(cache.keys().next().value);
  }
}

export function clearBrainFallbackDetectCache(fsImpl = null) {
  if (fsImpl) {
    BRAIN_FALLBACK_CACHE_BY_FS.delete(fsImpl);
    return;
  }
  BRAIN_FALLBACK_CACHE_BY_FS.delete(fs);
}

function classifyTranscriptHead(text) {
  let hasMainMarker = false;
  let hasSubagentMarker = false;
  if (text) {
    if (/<USER_REQUEST>/i.test(text)) {
      hasMainMarker = true;
    } else if (
      /<swarm_worker>/i.test(text) ||
      /<subagent[\s>]/i.test(text) ||
      /"(?:isSubagent|subagent)"\s*:\s*true/i.test(text) ||
      /"(?:parentConversationId|parentCascadeId)"\s*:\s*"[a-f0-9-]{8,}"/i.test(text)
    ) {
      hasSubagentMarker = true;
    }
  }
  return { hasMainMarker, hasSubagentMarker };
}

function buildFallbackEntry(latestMtimeMs) {
  return {
    subagent: true,
    source: 'brain-fallback',
    status: '',
    stepCount: 0,
    title: '',
    lastModifiedMs: latestMtimeMs,
  };
}

export function runWithWinLockRetrySync(fn, { retries = 3, baseDelayMs = 80, sleepFn = null } = {}) {
  const maxRetries = Math.max(0, Number.isInteger(retries) ? retries : 3);
  const baseMs = Math.max(1, Number(baseDelayMs) || 80);
  const wait = typeof sleepFn === 'function' ? sleepFn : (ms) => {
    try {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(1, ms));
    } catch {
      const end = Date.now() + Math.max(1, ms);
      while (Date.now() < end) {}
    }
  };
  let lastErr = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return fn();
    } catch (err) {
      lastErr = err;
      if (!WIN_LOCK_RETRY_CODES.has(err?.code) || attempt >= maxRetries) throw err;
      wait(baseMs * Math.pow(2, attempt));
    }
  }
  throw lastErr;
}

function readTranscriptHeadSafeSync(filePath, fsImpl = fs) {
  let fd = null;
  try {
    const st = fsImpl.lstatSync(filePath);
    if (!st || st.isSymbolicLink() || !st.isFile() || st.size === 0) return { text: '', mtimeMs: st?.mtimeMs || 0 };
    const toRead = Math.min(BRAIN_TRANSCRIPT_PROBE_BYTES, st.size);
    const buf = Buffer.alloc(toRead);
    fd = fsImpl.openSync(filePath, 'r');
    const bytesRead = fsImpl.readSync(fd, buf, 0, toRead, 0);
    return { text: buf.subarray(0, bytesRead).toString('utf8'), mtimeMs: st.mtimeMs || 0 };
  } catch {
    return { text: '', mtimeMs: 0 };
  } finally {
    if (fd !== null) {
      try { fsImpl.closeSync(fd); } catch {}
    }
  }
}

export function detectConservativeBrainSubagentsSync({
  brainDir,
  items = [],
  now = Date.now(),
  minAgeMs = 2 * 3600000,
  fsImpl = fs,
  platform = process.platform,
  statRootFn = null,
} = {}) {
  const detected = {};
  if (!brainDir || !Array.isArray(items) || items.length === 0) return detected;
  const resolvedBrain = path.resolve(brainDir);
  let rootStat = null;
  try {
    rootStat = typeof statRootFn === 'function'
      ? statRootFn(resolvedBrain, { fsImpl, platform })
      : fsImpl.lstatSync(resolvedBrain);
  } catch {
    return detected;
  }
  if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) return detected;
  const thresholdMs = Math.max(0, Number(minAgeMs) || 0);

  for (const item of items) {
    const id = String(typeof item === 'string' ? item : item?.id || '').trim().toLowerCase();
    if (!GUID_RE.test(id)) continue;
    const convBrainDir = path.join(resolvedBrain, id);
    let convStat;
    try {
      convStat = fsImpl.lstatSync(convBrainDir);
    } catch {
      continue;
    }
    if (!convStat || convStat.isSymbolicLink() || !convStat.isDirectory()) continue;

    let topEntries;
    try {
      topEntries = fsImpl.readdirSync(convBrainDir, { withFileTypes: true });
    } catch {
      continue;
    }
    let hasSysGen = false;
    let hasMainTopEntry = false;
    for (const ent of topEntries) {
      const lower = String(ent?.name || '').toLowerCase();
      if (!lower) continue;
      if (lower === '.system_generated') {
        hasSysGen = !ent.isSymbolicLink() && ent.isDirectory();
        continue;
      }
      if (!BRAIN_FALLBACK_ALLOWED_TOP_ENTRIES.has(lower)) {
        hasMainTopEntry = true;
        break;
      }
    }
    if (!hasSysGen || hasMainTopEntry) continue;

    const sysGenDir = path.join(convBrainDir, '.system_generated');
    let sysGenStat;
    try {
      sysGenStat = fsImpl.lstatSync(sysGenDir);
    } catch {
      continue;
    }
    if (!sysGenStat || sysGenStat.isSymbolicLink() || !sysGenStat.isDirectory()) continue;

    let hasSubagentMarker = false;
    let hasMainMarker = false;
    let latestMtimeMs = Math.max(Number(item?.activityMs) || 0, convStat.mtimeMs || 0, sysGenStat.mtimeMs || 0);

    try {
      const sysEntries = fsImpl.readdirSync(sysGenDir, { withFileTypes: true }).slice(0, 64);
      for (const sent of sysEntries) {
        if (sent.isSymbolicLink()) continue;
        if (sent.isFile() && SUBAGENT_MARKER_FILE_RE.test(String(sent.name || ''))) {
          hasSubagentMarker = true;
        }
      }
    } catch {
      continue;
    }

    const logsDir = path.join(sysGenDir, 'logs');
    let logsStat = null;
    try {
      logsStat = fsImpl.lstatSync(logsDir);
    } catch {
      logsStat = null;
    }
    const transcriptPath = path.join(logsDir, 'transcript.jsonl');
    const head = (!logsStat || logsStat.isSymbolicLink() || !logsStat.isDirectory())
      ? { text: '', mtimeMs: 0 }
      : readTranscriptHeadSafeSync(transcriptPath, fsImpl);
    if (head.mtimeMs > latestMtimeMs) latestMtimeMs = head.mtimeMs;
    const classified = classifyTranscriptHead(head.text);
    if (classified.hasMainMarker) hasMainMarker = true;
    else if (classified.hasSubagentMarker) hasSubagentMarker = true;

    if (hasMainMarker || !hasSubagentMarker) continue;
    if (latestMtimeMs <= 0 || now - latestMtimeMs < thresholdMs) continue;

    detected[id] = buildFallbackEntry(latestMtimeMs);
  }
  return detected;
}

async function lstatOrNullAsync(pfs, targetPath) {
  try {
    return await pfs.lstat(targetPath);
  } catch {
    return null;
  }
}

async function readTranscriptHeadSafeAsync(filePath, pfs, preStat = undefined) {
  let fh = null;
  try {
    const st = preStat === undefined ? await pfs.lstat(filePath) : preStat;
    if (!st) return { exists: false, text: '', mtimeMs: 0, ctimeMs: 0, size: 0 };
    if (st.isSymbolicLink() || !st.isFile() || st.size === 0) {
      return { exists: true, text: '', mtimeMs: st.mtimeMs || 0, ctimeMs: st.ctimeMs || 0, size: st.size || 0 };
    }
    const toRead = Math.min(BRAIN_TRANSCRIPT_PROBE_BYTES, st.size);
    const buf = Buffer.alloc(toRead);
    fh = await pfs.open(filePath, 'r');
    const { bytesRead } = await fh.read(buf, 0, toRead, 0);
    return {
      exists: true,
      text: buf.subarray(0, bytesRead).toString('utf8'),
      mtimeMs: st.mtimeMs || 0,
      ctimeMs: st.ctimeMs || 0,
      size: st.size || 0,
    };
  } catch {
    return { exists: false, text: '', mtimeMs: 0, ctimeMs: 0, size: 0 };
  } finally {
    if (fh !== null) {
      try { await fh.close(); } catch {}
    }
  }
}

async function inspectBrainSubagentItemAsync({
  resolvedBrain,
  item,
  pfs,
  cache,
  maxCacheEntries,
  now,
  thresholdMs,
}) {
  const id = String(typeof item === 'string' ? item : item?.id || '').trim().toLowerCase();
  if (!GUID_RE.test(id)) return null;
  const convBrainDir = path.join(resolvedBrain, id);
  const cacheKey = `${resolvedBrain}\0${id}`;

  const convStat = await lstatOrNullAsync(pfs, convBrainDir);
  if (!convStat || convStat.isSymbolicLink() || !convStat.isDirectory()) {
    cache.delete(cacheKey);
    return null;
  }
  const convMtimeMs = convStat.mtimeMs || 0;
  const convCtimeMs = convStat.ctimeMs || 0;
  const convSize = convStat.size || 0;
  const sysGenDir = path.join(convBrainDir, '.system_generated');
  const logsDir = path.join(sysGenDir, 'logs');
  const transcriptPath = path.join(logsDir, 'transcript.jsonl');

  const cached = lruGet(cache, cacheKey);
  if (
    cached &&
    cached.convMtimeMs === convMtimeMs &&
    cached.convCtimeMs === convCtimeMs &&
    cached.convSize === convSize
  ) {
    if (cached.state === 'skip-top') return null;
    if (cached.state === 'checked') {
      const [sysGenStat, logsStat] = await Promise.all([
        lstatOrNullAsync(pfs, sysGenDir),
        lstatOrNullAsync(pfs, logsDir),
      ]);
      const validSysGen = Boolean(sysGenStat && !sysGenStat.isSymbolicLink() && sysGenStat.isDirectory());
      const validLogs = Boolean(logsStat && !logsStat.isSymbolicLink() && logsStat.isDirectory());
      if (
        validSysGen &&
        (sysGenStat.mtimeMs || 0) === cached.sysGenMtimeMs &&
        (sysGenStat.ctimeMs || 0) === cached.sysGenCtimeMs &&
        validLogs === cached.hasLogsDir &&
        (validLogs ? (logsStat.mtimeMs || 0) : 0) === cached.logsMtimeMs
      ) {
        let transcriptMatches = true;
        if (validLogs) {
          const tStat = await lstatOrNullAsync(pfs, transcriptPath);
          const hasT = Boolean(tStat);
          const tMtime = tStat ? (tStat.mtimeMs || 0) : 0;
          const tSize = tStat ? (tStat.size || 0) : 0;
          transcriptMatches = (
            hasT === cached.hasTranscript &&
            tMtime === cached.transcriptMtimeMs &&
            tSize === cached.transcriptSize
          );
        }
        if (transcriptMatches) {
          if (!cached.eligible) return null;
          const latestMtimeMs = Math.max(Number(item?.activityMs) || 0, cached.staticMaxMtimeMs);
          if (latestMtimeMs <= 0 || now - latestMtimeMs < thresholdMs) return null;
          return { id, entry: buildFallbackEntry(latestMtimeMs) };
        }
      }
    }
  }

  let topEntries;
  try {
    topEntries = await pfs.readdir(convBrainDir, { withFileTypes: true });
  } catch {
    return null;
  }
  let hasSysGen = false;
  let hasMainTopEntry = false;
  for (const ent of topEntries) {
    const lower = String(ent?.name || '').toLowerCase();
    if (!lower) continue;
    if (lower === '.system_generated') {
      hasSysGen = !ent.isSymbolicLink() && ent.isDirectory();
      continue;
    }
    if (!BRAIN_FALLBACK_ALLOWED_TOP_ENTRIES.has(lower)) {
      hasMainTopEntry = true;
      break;
    }
  }
  if (!hasSysGen || hasMainTopEntry) {
    lruSet(cache, cacheKey, {
      state: 'skip-top',
      convMtimeMs,
      convCtimeMs,
      convSize,
    }, maxCacheEntries);
    return null;
  }

  const sysGenStat = await lstatOrNullAsync(pfs, sysGenDir);
  if (!sysGenStat || sysGenStat.isSymbolicLink() || !sysGenStat.isDirectory()) {
    cache.delete(cacheKey);
    return null;
  }
  const sysGenMtimeMs = sysGenStat.mtimeMs || 0;
  const sysGenCtimeMs = sysGenStat.ctimeMs || 0;

  let sysEntries;
  try {
    sysEntries = (await pfs.readdir(sysGenDir, { withFileTypes: true })).slice(0, 64);
  } catch {
    return null;
  }

  let hasSubagentMarker = false;
  let hasMainMarker = false;
  for (const sent of sysEntries) {
    if (sent.isSymbolicLink()) continue;
    if (sent.isFile() && SUBAGENT_MARKER_FILE_RE.test(String(sent.name || ''))) {
      hasSubagentMarker = true;
    }
  }

  const logsStat = await lstatOrNullAsync(pfs, logsDir);
  const validLogs = Boolean(logsStat && !logsStat.isSymbolicLink() && logsStat.isDirectory());
  let head = { exists: false, text: '', mtimeMs: 0, ctimeMs: 0, size: 0 };
  if (validLogs) {
    const tStat = await lstatOrNullAsync(pfs, transcriptPath);
    head = await readTranscriptHeadSafeAsync(transcriptPath, pfs, tStat);
  }

  const classified = classifyTranscriptHead(head.text);
  if (classified.hasMainMarker) hasMainMarker = true;
  else if (classified.hasSubagentMarker) hasSubagentMarker = true;

  const staticMaxMtimeMs = Math.max(convMtimeMs, sysGenMtimeMs, head.mtimeMs || 0);
  const eligible = !hasMainMarker && hasSubagentMarker;
  lruSet(cache, cacheKey, {
    state: 'checked',
    convMtimeMs,
    convCtimeMs,
    convSize,
    sysGenMtimeMs,
    sysGenCtimeMs,
    hasLogsDir: validLogs,
    logsMtimeMs: validLogs ? (logsStat.mtimeMs || 0) : 0,
    hasTranscript: Boolean(head.exists),
    transcriptMtimeMs: head.mtimeMs || 0,
    transcriptSize: head.size || 0,
    staticMaxMtimeMs,
    eligible,
  }, maxCacheEntries);

  if (!eligible) return null;
  const latestMtimeMs = Math.max(Number(item?.activityMs) || 0, staticMaxMtimeMs);
  if (latestMtimeMs <= 0 || now - latestMtimeMs < thresholdMs) return null;
  return { id, entry: buildFallbackEntry(latestMtimeMs) };
}

export async function detectConservativeBrainSubagentsAsync({
  brainDir,
  items = [],
  now = Date.now(),
  minAgeMs = 2 * 3600000,
  fsImpl = fs,
  platform = process.platform,
  statRootFn = null,
  concurrency = BRAIN_FALLBACK_ASYNC_CONCURRENCY,
  maxCacheEntries = BRAIN_FALLBACK_CACHE_MAX_ENTRIES,
} = {}) {
  const detected = {};
  if (!brainDir || !Array.isArray(items) || items.length === 0) return detected;
  const pfs = fsImpl?.promises;
  if (!pfs || typeof pfs.lstat !== 'function' || typeof pfs.readdir !== 'function' || typeof pfs.open !== 'function') {
    return detectConservativeBrainSubagentsSync({ brainDir, items, now, minAgeMs, fsImpl, platform, statRootFn });
  }
  const resolvedBrain = path.resolve(brainDir);
  let rootStat = null;
  try {
    rootStat = typeof statRootFn === 'function'
      ? await statRootFn(resolvedBrain, { fsImpl, platform, isAsync: true })
      : await pfs.lstat(resolvedBrain);
  } catch {
    return detected;
  }
  if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) return detected;
  const thresholdMs = Math.max(0, Number(minAgeMs) || 0);
  const cache = getBrainFallbackCache(fsImpl);
  const maxEntries = Math.max(1, Number.isInteger(maxCacheEntries) ? maxCacheEntries : BRAIN_FALLBACK_CACHE_MAX_ENTRIES);
  while (cache.size > maxEntries) cache.delete(cache.keys().next().value);
  const maxWorkers = Math.max(1, Math.min(Number(concurrency) || BRAIN_FALLBACK_ASYNC_CONCURRENCY, items.length));

  const results = new Array(items.length).fill(null);
  let cursor = 0;
  const worker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      results[idx] = await inspectBrainSubagentItemAsync({
        resolvedBrain,
        item: items[idx],
        pfs,
        cache,
        maxCacheEntries: maxEntries,
        now,
        thresholdMs,
      });
    }
  };
  await Promise.all(Array.from({ length: maxWorkers }, () => worker()));
  for (let i = 0; i < results.length; i += 1) {
    const res = results[i];
    if (res) detected[res.id] = res.entry;
  }
  return detected;
}
