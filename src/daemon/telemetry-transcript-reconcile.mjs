// 本地 transcript.jsonl 增量全量补漏对账模块（纯文件流式扫描，严格遵循 Law 7b 零宿主 SQLite 接触）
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

const makeReconcileSig = (size, mtimeMs, rec) => `${size}:${Math.trunc(mtimeMs)}:${toNonNeg(rec?.calls)}:${recordTokenTotal(rec)}`;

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

function findDominantNamedModel(daysObj, preferredDayKey = '') {
  const tryDay = (day) => {
    let best = '';
    let bestTok = -1;
    for (const [mk, mv] of Object.entries(day?.models || {})) {
      if (!isNamedModel(mk)) continue;
      const tot = toNonNeg(mv?.total) || (toNonNeg(mv?.input) + toNonNeg(mv?.cacheRead) + toNonNeg(mv?.cacheWrite) + toNonNeg(mv?.output));
      if (tot > bestTok) {
        bestTok = tot;
        best = mk;
      }
    }
    return best;
  };
  if (preferredDayKey && daysObj?.[preferredDayKey]) {
    const hit = tryDay(daysObj[preferredDayKey]);
    if (hit) return hit;
  }
  const totals = new Map();
  for (const day of Object.values(daysObj || {})) {
    for (const [mk, mv] of Object.entries(day?.models || {})) {
      if (!isNamedModel(mk)) continue;
      const tot = toNonNeg(mv?.total) || (toNonNeg(mv?.input) + toNonNeg(mv?.cacheRead) + toNonNeg(mv?.cacheWrite) + toNonNeg(mv?.output));
      totals.set(mk, (totals.get(mk) || 0) + tot);
    }
  }
  let best = '';
  let bestTok = -1;
  for (const [mk, tot] of totals.entries()) {
    if (tot > bestTok) {
      bestTok = tot;
      best = mk;
    }
  }
  return best;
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

// 仅在 transcript.jsonl 拥有更高单日用量或调用数时向上补齐缺口（含 CHECKPOINT 自动压缩步与重会话冻结差额），
// 同时保留 LS 已解析的精确模型名，避免被无模型标签的压缩步污染为 unknown。
export function mergeTranscriptDeficit(existingRec, txRec, normModelFn = null) {
  if (!txRec?.days || typeof txRec.days !== 'object') return { changed: false, record: existingRec };
  if (!existingRec?.days || typeof existingRec.days !== 'object' || Object.keys(existingRec.days).length === 0) {
    return { changed: true, record: txRec };
  }

  const norm = typeof normModelFn === 'function' ? (m) => normModelFn(m) : (m) => String(m || '').trim();
  const nextDays = {};
  for (const [dk, dv] of Object.entries(existingRec.days)) {
    if (dv && typeof dv === 'object') nextDays[dk] = cloneDay(dv);
  }

  let changed = false;
  for (const [dk, txDay] of Object.entries(txRec.days)) {
    if (!txDay || typeof txDay !== 'object') continue;
    const txIn = toNonNeg(txDay.input);
    const txCR = toNonNeg(txDay.cacheRead);
    const txCW = toNonNeg(txDay.cacheWrite);
    const txOut = toNonNeg(txDay.output);
    const txTot = toNonNeg(txDay.total) || (txIn + txCR + txCW + txOut);
    const txCalls = toNonNeg(txDay.calls);
    if (txTot <= 0 && txCalls <= 0) continue;

    if (!nextDays[dk]) {
      const cloned = cloneDay(txDay);
      const fallbackModel = findDominantNamedModel(nextDays);
      if (fallbackModel && cloned.models.unknown) {
        const unk = cloned.models.unknown;
        delete cloned.models.unknown;
        addModelBucket(cloned.models, fallbackModel, unk.input, unk.cacheRead, unk.cacheWrite, unk.output, unk.calls);
      }
      nextDays[dk] = cloned;
      changed = true;
      continue;
    }

    const day = nextDays[dk];
    const dIn = Math.max(0, txIn - day.input);
    const dCR = Math.max(0, txCR - day.cacheRead);
    const dCW = Math.max(0, txCW - day.cacheWrite);
    const dOut = Math.max(0, txOut - day.output);
    const dCalls = Math.max(0, txCalls - day.calls);
    const dTot = dIn + dCR + dCW + dOut;
    if (dTot <= 0 && dCalls <= 0) continue;

    day.input += dIn;
    day.cacheRead += dCR;
    day.cacheWrite += dCW;
    day.output += dOut;
    day.total += dTot;
    day.calls += dCalls;
    if (Array.isArray(txDay.hours)) {
      for (let h = 0; h < 24; h += 1) {
        const th = toNonNeg(txDay.hours[h]);
        if (th > day.hours[h]) day.hours[h] = th;
      }
    }

    // 优先把差额归因到具名模型，未具名压缩步差额归入当日/本会话主模型
    const existingByNorm = new Map();
    for (const [mk, mv] of Object.entries(day.models)) {
      if (!isNamedModel(mk)) continue;
      const nk = norm(mk);
      const prev = existingByNorm.get(nk) || { key: mk, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, calls: 0 };
      prev.input += toNonNeg(mv.input);
      prev.cacheRead += toNonNeg(mv.cacheRead);
      prev.cacheWrite += toNonNeg(mv.cacheWrite);
      prev.output += toNonNeg(mv.output);
      prev.calls += toNonNeg(mv.calls);
      existingByNorm.set(nk, prev);
    }

    let remIn = dIn;
    let remCR = dCR;
    let remCW = dCW;
    let remOut = dOut;
    let remCalls = dCalls;

    for (const [tmk, tmv] of Object.entries(txDay.models || {})) {
      if (!isNamedModel(tmk) || !tmv) continue;
      const nk = norm(tmk);
      const ex = existingByNorm.get(nk);
      const mIn = Math.min(remIn, Math.max(0, toNonNeg(tmv.input) - (ex?.input || 0)));
      const mCR = Math.min(remCR, Math.max(0, toNonNeg(tmv.cacheRead) - (ex?.cacheRead || 0)));
      const mCW = Math.min(remCW, Math.max(0, toNonNeg(tmv.cacheWrite) - (ex?.cacheWrite || 0)));
      const mOut = Math.min(remOut, Math.max(0, toNonNeg(tmv.output) - (ex?.output || 0)));
      const mCalls = Math.min(remCalls, Math.max(0, toNonNeg(tmv.calls) - (ex?.calls || 0)));
      if (mIn + mCR + mCW + mOut > 0 || mCalls > 0) {
        const targetKey = ex?.key || tmk;
        addModelBucket(day.models, targetKey, mIn, mCR, mCW, mOut, mCalls);
        remIn -= mIn;
        remCR -= mCR;
        remCW -= mCW;
        remOut -= mOut;
        remCalls -= mCalls;
      }
    }

    if (remIn + remCR + remCW + remOut > 0 || remCalls > 0) {
      const fallbackModel = findDominantNamedModel(nextDays, dk) || 'unknown';
      addModelBucket(day.models, fallbackModel, remIn, remCR, remCW, remOut, remCalls);
    }
    changed = true;
  }

  if (!changed) return { changed: false, record: existingRec };

  let totalCalls = 0;
  for (const d of Object.values(nextDays)) totalCalls += toNonNeg(d.calls);
  const merged = {
    ...existingRec,
    stepCount: Math.max(toNonNeg(existingRec.stepCount), toNonNeg(txRec.stepCount)),
    lastModifiedSec: Math.max(toNonNeg(existingRec.lastModifiedSec), toNonNeg(txRec.lastModifiedSec)),
    calls: Math.max(totalCalls, toNonNeg(existingRec.calls), toNonNeg(txRec.calls)),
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
    const normModelFn = typeof opts.usageCore?.normRollupModel === 'function' ? opts.usageCore.normRollupModel : null;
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
            sigMap.set(item.id, item.sig);
            if (!txRec?.days || Object.keys(txRec.days).length === 0) return;
            const { changed, record } = mergeTranscriptDeficit(exRec, txRec, normModelFn);
            if (!changed || !record) return;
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
