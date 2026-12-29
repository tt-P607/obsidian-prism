// 本地 transcript.jsonl 增量全量对账模块（纯文件流式扫描，严格遵循 Law 7b 零宿主 SQLite 接触）
import path from 'node:path';
import { readdir, lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import fsSafe from '../utils/fs-safe.cjs';
import { GUID_RE } from './constants.mjs';
import { isAutomatedTestRuntime } from './pid-lock.mjs';
import { analyzeLocalTranscriptForUsage } from './telemetry-rollup-helpers.mjs';

const { resolveTrustedWindowsGeminiRootJunction } = fsSafe;

export const RECONCILE_MAX_TRANSCRIPT_BYTES = 256 * 1024 * 1024;
export const RECONCILE_MAX_LINE_BYTES = 2 * 1024 * 1024;
const RECONCILE_COOLDOWN_MS = 15_000;
const RECONCILE_CONCURRENCY = 6;
const UNKNOWN_MODEL_RE = /^(?:unknown|model_unspecified|model_unknown|0|)$/i;

const toNonNeg = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

function recordTokenTotal(rec) {
  let sum = 0;
  for (const d of Object.values(rec?.days || {})) {
    if (d && typeof d === 'object') sum += toNonNeg(d.total);
  }
  return sum;
}

const makeReconcileSig = (size, mtimeMs, rec) =>
  `${size}:${Math.trunc(mtimeMs)}:${toNonNeg(rec?.calls)}:${recordTokenTotal(rec)}:${Object.keys(rec?.days || {}).length}`;

async function lstatDirSafe(dirPath) {
  try {
    const st = await lstat(dirPath);
    return !st.isSymbolicLink() && st.isDirectory();
  } catch {
    return false;
  }
}

function isNamedModel(name) {
  const s = String(name || '').trim();
  return Boolean(s && !UNKNOWN_MODEL_RE.test(s));
}

function cloneDay(src) {
  const models = {};
  for (const [mk, mv] of Object.entries(src?.models || {})) {
    if (!mv || typeof mv !== 'object') continue;
    models[mk] = {
      input: toNonNeg(mv.input),
      output: toNonNeg(mv.output),
      cacheRead: toNonNeg(mv.cacheRead),
      cacheWrite: toNonNeg(mv.cacheWrite),
      total: toNonNeg(mv.total),
      calls: toNonNeg(mv.calls),
    };
  }
  const hours = Array.isArray(src?.hours) && src.hours.length === 24
    ? src.hours.map((h) => toNonNeg(h))
    : new Array(24).fill(0);
  return {
    input: toNonNeg(src?.input),
    output: toNonNeg(src?.output),
    cacheRead: toNonNeg(src?.cacheRead),
    cacheWrite: toNonNeg(src?.cacheWrite),
    total: toNonNeg(src?.total),
    calls: toNonNeg(src?.calls),
    hours,
    models,
  };
}

function collectNamedModelWeights(daysObj, preferredDayKey = '') {
  const collect = (daysList) => {
    const weights = new Map();
    for (const day of daysList) {
      for (const [mk, mv] of Object.entries(day?.models || {})) {
        if (!isNamedModel(mk) || !mv) continue;
        const tok = toNonNeg(mv.total) || (toNonNeg(mv.input) + toNonNeg(mv.cacheRead) + toNonNeg(mv.cacheWrite) + toNonNeg(mv.output));
        if (tok > 0) weights.set(mk, (weights.get(mk) || 0) + tok);
      }
    }
    return [...weights.entries()].sort((a, b) => b[1] - a[1]);
  };
  if (preferredDayKey && daysObj?.[preferredDayKey]) {
    const dayWeights = collect([daysObj[preferredDayKey]]);
    if (dayWeights.length > 0) return dayWeights;
  }
  return collect(Object.values(daysObj || {}));
}

function addModelBucket(models, key, dIn, dCR, dCW, dOut, dCalls) {
  const dTot = dIn + dCR + dCW + dOut;
  if (dTot <= 0 && dCalls <= 0) return;
  const cur = (models[key] ||= { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, calls: 0 });
  cur.input += dIn;
  cur.cacheRead += dCR;
  cur.cacheWrite += dCW;
  cur.output += dOut;
  cur.total += dTot;
  cur.calls += dCalls;
}

function distributeUnknownToModels(models, unk, weights) {
  if (!unk || !weights.length) return;
  if (weights.length === 1) {
    addModelBucket(models, weights[0][0], unk.input, unk.cacheRead, unk.cacheWrite, unk.output, unk.calls);
    return;
  }
  const sumW = weights.reduce((acc, [, w]) => acc + w, 0);
  if (sumW <= 0) {
    addModelBucket(models, weights[0][0], unk.input, unk.cacheRead, unk.cacheWrite, unk.output, unk.calls);
    return;
  }
  const rem = { input: unk.input, cacheRead: unk.cacheRead, cacheWrite: unk.cacheWrite, output: unk.output, calls: unk.calls };
  for (let i = 1; i < weights.length; i += 1) {
    const [mk, w] = weights[i];
    const ratio = w / sumW;
    const pIn = Math.floor(unk.input * ratio);
    const pCR = Math.floor(unk.cacheRead * ratio);
    const pCW = Math.floor(unk.cacheWrite * ratio);
    const pOut = Math.floor(unk.output * ratio);
    const pCalls = Math.floor(unk.calls * ratio);
    rem.input -= pIn;
    rem.cacheRead -= pCR;
    rem.cacheWrite -= pCW;
    rem.output -= pOut;
    rem.calls -= pCalls;
    addModelBucket(models, mk, pIn, pCR, pCW, pOut, pCalls);
  }
  addModelBucket(models, weights[0][0], rem.input, rem.cacheRead, rem.cacheWrite, rem.output, rem.calls);
}

function daysStructEqual(a, b) {
  const ak = Object.keys(a || {}).sort();
  const bk = Object.keys(b || {}).sort();
  if (ak.length !== bk.length) return false;
  for (let i = 0; i < ak.length; i += 1) {
    if (ak[i] !== bk[i]) return false;
    const da = a[ak[i]];
    const db = b[bk[i]];
    if (!da || !db) return false;
    if (
      toNonNeg(da.input) !== toNonNeg(db.input) ||
      toNonNeg(da.output) !== toNonNeg(db.output) ||
      toNonNeg(da.cacheRead) !== toNonNeg(db.cacheRead) ||
      toNonNeg(da.cacheWrite) !== toNonNeg(db.cacheWrite) ||
      toNonNeg(da.total) !== toNonNeg(db.total) ||
      toNonNeg(da.calls) !== toNonNeg(db.calls)
    ) return false;
    const am = Object.keys(da.models || {}).sort();
    const bm = Object.keys(db.models || {}).sort();
    if (am.length !== bm.length) return false;
    for (let j = 0; j < am.length; j += 1) {
      if (am[j] !== bm[j]) return false;
      const ma = da.models[am[j]];
      const mb = db.models[bm[j]];
      if (
        toNonNeg(ma?.total) !== toNonNeg(mb?.total) ||
        toNonNeg(ma?.calls) !== toNonNeg(mb?.calls) ||
        toNonNeg(ma?.cacheRead) !== toNonNeg(mb?.cacheRead)
      ) return false;
    }
  }
  return true;
}

// 以本地 transcript.jsonl 的精确逐日时间戳与全量调用（含 CHECKPOINT 压缩步）为准，
// 避免与 LS 插值平摊日期按天叠加导致双算；同时将无模型标签步归因至当日/本会话具名模型或既有 LS 模型分布。
export function mergeTranscriptDeficit(existingRec, txRec) {
  if (!txRec?.days || typeof txRec.days !== 'object') return { changed: false, record: existingRec };
  const txDaysKeys = Object.keys(txRec.days);
  if (txDaysKeys.length === 0) return { changed: false, record: existingRec };

  const txSessionWeights = collectNamedModelWeights(txRec.days);
  const exSessionWeights = collectNamedModelWeights(existingRec?.days);
  const nextDays = {};
  let totalCalls = 0;
  let totalTokens = 0;

  for (const dk of txDaysKeys) {
    const rawDay = txRec.days[dk];
    if (!rawDay || typeof rawDay !== 'object') continue;
    const day = cloneDay(rawDay);
    const dayTot = day.total || (day.input + day.cacheRead + day.cacheWrite + day.output);
    if (dayTot <= 0 && day.calls <= 0) continue;
    day.total = dayTot;

    // 汇总该日所有未具名模型桶，优先归入当日具名主模型，其次本会话具名模型，再次 LS 既有模型分布
    const unk = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 };
    const unkKeys = [];
    for (const [mk, mv] of Object.entries(day.models)) {
      if (!isNamedModel(mk)) {
        unkKeys.push(mk);
        unk.input += toNonNeg(mv.input);
        unk.output += toNonNeg(mv.output);
        unk.cacheRead += toNonNeg(mv.cacheRead);
        unk.cacheWrite += toNonNeg(mv.cacheWrite);
        unk.calls += toNonNeg(mv.calls);
      }
    }
    if (unkKeys.length > 0) {
      const dayNamed = collectNamedModelWeights({ [dk]: day }, dk);
      const weights = dayNamed.length > 0
        ? [dayNamed[0]]
        : txSessionWeights.length > 0
          ? [txSessionWeights[0]]
          : collectNamedModelWeights(existingRec?.days, dk).length > 0
            ? collectNamedModelWeights(existingRec?.days, dk)
            : exSessionWeights;
      if (weights.length > 0) {
        for (const uk of unkKeys) delete day.models[uk];
        distributeUnknownToModels(day.models, unk, weights);
      }
    }

    nextDays[dk] = day;
    totalCalls += day.calls;
    totalTokens += day.total;
  }

  if (totalTokens <= 0 && totalCalls <= 0) return { changed: false, record: existingRec };

  if (
    existingRec?.days &&
    daysStructEqual(existingRec.days, nextDays) &&
    toNonNeg(existingRec.calls) === totalCalls
  ) {
    return { changed: false, record: existingRec };
  }

  const base = existingRec && typeof existingRec === 'object' ? existingRec : txRec;
  const merged = {
    ...base,
    cascadeId: String(base.cascadeId || txRec.cascadeId || ''),
    stepCount: Math.max(toNonNeg(base.stepCount), toNonNeg(txRec.stepCount)),
    lastModifiedSec: Math.max(toNonNeg(base.lastModifiedSec), toNonNeg(txRec.lastModifiedSec)),
    gmCount: Math.max(totalCalls, toNonNeg(txRec.gmCount)),
    subagent: Boolean(base.subagent ?? txRec.subagent),
    workspace: String(base.workspace || txRec.workspace || ''),
    parentId: String(base.parentId || txRec.parentId || ''),
    calls: totalCalls,
    days: nextDays,
  };
  return { changed: true, record: merged };
}

async function listLocalBrainTranscripts(homeDir) {
  const geminiRoot = path.join(homeDir, '.gemini');
  const rawBase = path.join(geminiRoot, 'antigravity');
  const base = resolveTrustedWindowsGeminiRootJunction(rawBase, { homeDir }) || rawBase;
  const brainDir = path.join(base, 'brain');
  if (!(await lstatDirSafe(geminiRoot)) || !(await lstatDirSafe(base)) || !(await lstatDirSafe(brainDir))) {
    return [];
  }
  let entries;
  try {
    entries = await readdir(brainDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const found = [];
  for (const ent of entries) {
    if (!ent.isDirectory() || ent.isSymbolicLink()) continue;
    const id = ent.name.toLowerCase();
    if (!GUID_RE.test(id)) continue;
    const convDir = path.join(brainDir, ent.name);
    const sysDir = path.join(convDir, '.system_generated');
    const logsDir = path.join(sysDir, 'logs');
    const filePath = path.join(logsDir, 'transcript.jsonl');
    try {
      const st = await lstat(filePath);
      if (st.isSymbolicLink() || !st.isFile() || !(st.size > 0) || st.size > RECONCILE_MAX_TRANSCRIPT_BYTES) continue;
      found.push({ id, path: filePath, size: Number(st.size), mtimeMs: Number(st.mtimeMs || 0) });
    } catch {}
  }
  return found;
}

export async function reconcileLocalTranscriptUsage(tel, diskCache, opts = {}) {
  if (!tel || !(diskCache instanceof Map)) return { scanned: 0, updated: 0 };
  if (opts.skipInTests !== false && isAutomatedTestRuntime()) return { scanned: 0, updated: 0 };
  const now = Date.now();
  if (!opts.force && tel._txReconcileAt > 0 && now - tel._txReconcileAt < RECONCILE_COOLDOWN_MS) {
    return { scanned: 0, updated: 0, skipped: 'cooldown' };
  }
  if (tel._txReconcilePromise) return tel._txReconcilePromise;

  const task = (async () => {
    const homeDir = opts.homeDir || tel._localConversationHomeDir || homedir();
    const sigMap = (tel._txReconcileSigMap instanceof Map) ? tel._txReconcileSigMap : (tel._txReconcileSigMap = new Map());
    const files = await listLocalBrainTranscripts(homeDir);
    const pending = [];
    for (const f of files) {
      const existingWrap = diskCache.get(f.id);
      const sig = makeReconcileSig(f.size, f.mtimeMs, existingWrap?.record);
      if (!opts.force && sigMap.get(f.id) === sig) continue;
      if (existingWrap?.forkSliced && !opts.reconcileForks) {
        sigMap.set(f.id, sig);
        continue;
      }
      pending.push({ ...f, sig, existingWrap });
    }

    let updated = 0;
    for (let i = 0; i < pending.length; i += RECONCILE_CONCURRENCY) {
      const batch = pending.slice(i, i + RECONCILE_CONCURRENCY);
      await Promise.all(
        batch.map(async (item) => {
          try {
            const exRec = item.existingWrap?.record || null;
            const txRec = await analyzeLocalTranscriptForUsage(item.id, {
              transcriptInfo: { path: item.path, size: item.size, mtimeMs: item.mtimeMs },
              stepCount: toNonNeg(exRec?.stepCount),
              lastModifiedSec: toNonNeg(exRec?.lastModifiedSec) || Math.floor(item.mtimeMs / 1000),
              subagent: Boolean(exRec?.subagent),
              workspace: String(exRec?.workspace || ''),
              parentId: String(exRec?.parentId || ''),
              homeDir,
              maxFileBytes: RECONCILE_MAX_TRANSCRIPT_BYTES,
              maxLineBytes: RECONCILE_MAX_LINE_BYTES,
            });
            if (!txRec?.days || Object.keys(txRec.days).length === 0) {
              sigMap.set(item.id, item.sig);
              return;
            }
            const { changed, record } = mergeTranscriptDeficit(exRec, txRec);
            if (!changed || !record) {
              sigMap.set(item.id, item.sig);
              return;
            }
            const clean = typeof opts.sanitizeUsageRecord === 'function' ? opts.sanitizeUsageRecord(item.id, record) : record;
            const finalSc = Math.max(toNonNeg(item.existingWrap?.stepCount), toNonNeg(clean.stepCount));
            const finalLm = Math.max(toNonNeg(item.existingWrap?.lastModifiedSec), toNonNeg(clean.lastModifiedSec));
            if (typeof opts.putUsageDiskCache === 'function') {
              opts.putUsageDiskCache(tel, item.id, finalSc, finalLm, clean, 'local', {
                ...(item.existingWrap?.dbMtimeSec > 0 ? { dbMtimeSec: item.existingWrap.dbMtimeSec } : {}),
                ...(item.existingWrap?.dbSize > 0 ? { dbSize: item.existingWrap.dbSize } : {}),
                ...(clean.workspace || item.existingWrap?.wsResolved ? { wsResolved: 1 } : {}),
              });
            }
            sigMap.set(item.id, makeReconcileSig(item.size, item.mtimeMs, clean));
            updated += 1;
          } catch {}
        })
      );
    }
    tel._txReconcileAt = Date.now();
    return { scanned: pending.length, updated };
  })().finally(() => {
    if (tel._txReconcilePromise === task) tel._txReconcilePromise = null;
  });

  tel._txReconcilePromise = task;
  return task;
}
