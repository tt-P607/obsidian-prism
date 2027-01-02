// Quota window classification & userStatus fallback helpers (split from store.mjs for Law 2 size ratchet).
import { quotaMetrics } from './metrics.mjs';
import { ELEMENTS_90_SRC } from './context.mjs';

export function toIsoResetTime(raw) {
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(raw)) return raw;
  if (raw && typeof raw === 'object' && raw.seconds !== undefined) {
    const sec = Number(raw.seconds), nanos = Number(raw.nanos ?? 0);
    if (Number.isFinite(sec) && sec > 0) return new Date(sec * 1000 + Math.floor((Number.isFinite(nanos) ? nanos : 0) / 1e6)).toISOString();
  }
  if (typeof raw === 'number' || typeof raw === 'bigint') {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) return new Date(n > 1e11 ? n : n * 1000).toISOString();
  }
  return null;
}

export const QUOTA_CLAUDE_RE = /claude|anthropic|sonnet|opus|haiku|gpt|openai|\bo[134]\b|(?:^|[-_\s])3p(?:$|[-_\s])|third[-_\s]?party/i;
export const QUOTA_GEMINI_RE = new RegExp(`gemini|google|orchestrator|wtu|(?:^|[^a-z])(?:pro|flash|${ELEMENTS_90_SRC})(?:$|[^a-z])`, 'i');
export const parseResetMs = (w) => { const ms = typeof w?.resetAt === 'string' ? Date.parse(w.resetAt) : NaN; return Number.isFinite(ms) ? ms : NaN; };
export const isUsableWin = (w) => Boolean(w && w.available === true && w.disabled !== true && (w.remaining != null || w.amount != null));

export function liveWeekly(group, now) {
  const win = group?.windows?.weekly;
  return isUsableWin(win) && !win.expired && (!win.resetAt || parseResetMs(win) > now);
}

// Only inherit an absent window with a known, still-future reset. An explicit
// disabled/expired window is authoritative even if the previous one looked live.
export function carryWeekly(previous, incoming, now) {
  if (!previous?.length) return incoming;
  const byId = new Map(previous.filter(g => g?.id).map(g => [g.id, g]));
  return incoming.map(group => {
    const win = group?.windows?.weekly;
    const prev = byId.get(group?.id);
    if (win?.disabled || win?.expired || isUsableWin(win) || !liveWeekly(prev, now)) return group;
    const weekly = prev.windows.weekly;
    if (!(parseResetMs(weekly) > now)) return group;
    return { ...group, windows: { ...group.windows, weekly } };
  });
}

export const canonicalQuotaPoolKey = (g) => {
  if (!g || typeof g !== 'object') return '';
  const m = (s) => (QUOTA_CLAUDE_RE.test(s) ? 'claude' : QUOTA_GEMINI_RE.test(s) ? 'gemini' : '');
  return m([g.id, g.groupId, g.name, g.label, g.displayName, g.windows?.['5h']?.id, g.windows?.weekly?.id].filter(Boolean).join(' ')) || (g.description ? m(g.description) : '') || String(g.id || '').trim();
};

const canonicalPoolName = (key, fallback) => (key === 'claude' ? 'Claude / GPT' : key === 'gemini' ? 'Gemini' : fallback);

export const pickQuotaWindow = (sgWin, lgWin, rollingFallback) => {
  if (!isUsableWin(lgWin)) return sgWin || lgWin;
  if (!isUsableWin(sgWin)) return lgWin;
  const lgReset = parseResetMs(lgWin), sgReset = parseResetMs(sgWin);
  if (rollingFallback && Number.isFinite(lgReset) && Number.isFinite(sgReset)) {
    if (!sgWin.expired && lgReset > sgReset && sgWin.remaining !== null && lgWin.remaining >= 0.995 && lgWin.remaining >= sgWin.remaining) return sgWin;
    if (!lgWin.expired && sgReset > lgReset && lgWin.remaining !== null && sgWin.remaining >= 0.995 && sgWin.remaining >= lgWin.remaining) return lgWin;
  }
  if (Number.isFinite(lgReset) && Number.isFinite(sgReset) && lgReset !== sgReset) return lgReset > sgReset ? lgWin : sgWin;
  return lgWin.remaining !== null && (sgWin.remaining === null || lgWin.remaining <= sgWin.remaining) ? lgWin : sgWin;
};

export const mergeQuotaPair = (base, incoming, fromStatus = false) => {
  const windows = { ...(base.windows || {}) };
  for (const k of ['5h', 'weekly']) {
    const p = pickQuotaWindow(base.windows?.[k], incoming.windows?.[k], fromStatus && k === '5h');
    if (p) windows[k] = p;
  }
  return { ...base, name: canonicalPoolName(base.id, base.name || incoming.name), description: base.description || incoming.description || '', windows };
};

export const normalizeQuotaList = (groups) => {
  const byKey = new Map(), unnamed = [];
  for (const raw of groups) {
    if (!raw || typeof raw !== 'object') continue;
    const key = canonicalQuotaPoolKey(raw), name = canonicalPoolName(key, raw.name);
    const norm = key && (raw.id !== key || raw.name !== name) ? { ...raw, id: key, name } : raw;
    if (!key) { unnamed.push(norm); continue; }
    const prev = byKey.get(key);
    byKey.set(key, prev ? mergeQuotaPair(prev, norm) : norm);
  }
  return [...byKey.values(), ...unnamed];
};

const QUOTA_WIN_WEEK_RE = /(?:^|[-_\s])(?:week(?:ly)?|1w|7d|7[_-]?days?)(?:$|[-_\s])/i;
const QUOTA_WIN_5H_RE = /(?:^|[-_\s])(?:5h|5hr|5[_-]?hours?|five[_-]?hours?)(?:$|[-_\s])/i;
const QUOTA_ANCHOR_TOL_MS = 120000;

const spanDurationSec = (v) => {
  if (typeof v === 'number' || (typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v.trim()))) { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : NaN; }
  if (typeof v === 'string') { const m = v.trim().match(/^(\d+(?:\.\d+)?)s$/i); return m ? Number(m[1]) : NaN; }
  if (v && typeof v === 'object' && v.seconds !== undefined) { const s = Number(v.seconds); return Number.isFinite(s) && s > 0 ? s : NaN; }
  return NaN;
};

export const collectQuotaAnchors = (...lists) => {
  const anchors = Object.create(null);
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const g of list) {
      const fam = canonicalQuotaPoolKey(g);
      if (!fam) continue;
      let entry = anchors[fam];
      for (const k of ['5h', 'weekly']) {
        const ms = parseResetMs(g?.windows?.[k]);
        if (!Number.isFinite(ms)) continue;
        if (!entry) entry = anchors[fam] = { '5h': [], weekly: [] };
        if (!entry[k].includes(ms)) entry[k].push(ms);
      }
    }
  }
  return anchors;
};

const matchQuotaAnchorWindow = (anchors, family, resetMs) => {
  const entry = anchors && family && anchors[family];
  if (!entry || !Number.isFinite(resetMs)) return null;
  let best5 = Infinity, bestW = Infinity;
  for (const ms of entry['5h'] || []) { const d = Math.abs(resetMs - ms); if (d < best5) best5 = d; }
  for (const ms of entry.weekly || []) { const d = Math.abs(resetMs - ms); if (d < bestW) bestW = d; }
  if (bestW <= QUOTA_ANCHOR_TOL_MS && bestW < best5) return 'weekly';
  if (best5 <= QUOTA_ANCHOR_TOL_MS && best5 < bestW) return '5h';
  return null;
};

export function fallbackQuotaFromUserStatus(user, now = Date.now(), knownAnchors = null) {
  const configs = user?.userStatus?.cascadeModelConfigData?.clientModelConfigs;
  if (!Array.isArray(configs) || !configs.length) return [];
  const groups = new Map();
  for (const cfg of configs) {
    const qi = cfg?.quotaInfo;
    if (!qi || typeof qi !== 'object') continue;
    const resetTime = toIsoResetTime(qi.resetTime ?? qi.resetAt);
    const resetMs = resetTime ? Date.parse(resetTime) : NaN;
    const rawFrac = qi.remainingFraction ?? qi.remaining?.remainingFraction ?? qi.remaining;
    let fracNum = typeof rawFrac === 'number' || (typeof rawFrac === 'string' && rawFrac.trim() !== '') ? Number(rawFrac) : NaN;
    if (rawFrac == null && Number.isFinite(resetMs) && resetMs > now) fracNum = 0;
    if (!Number.isFinite(fracNum) || fracNum < 0 || fracNum > 1.2) continue;
    if (fracNum > 1) fracNum = 1;
    if (fracNum === 0 && !resetTime && qi.remainingAmount === undefined) continue;
    const label = String(cfg.label || cfg.displayName || cfg.modelId || cfg.modelOrAlias?.model || cfg.model || cfg.id || '').trim();
    const modelId = String(cfg.modelId || cfg.modelOrAlias?.choice?.value || cfg.modelOrAlias?.model || cfg.model || cfg.id || '').trim();
    const rawProv = cfg.apiProvider ?? cfg.provider;
    const provStr = typeof rawProv === 'string' ? rawProv : '';
    const isGoogleProv = /GOOGLE_GEMINI|GOOGLE/i.test(provStr) || Number(rawProv) === 24;
    const isNonGoogleProv = /ANTHROPIC|CLAUDE|OPENAI|GPT/i.test(provStr) || Number(rawProv) === 26;
    const hay = `${label} ${modelId}`.toLowerCase();
    let family = 'model';
    let displayName = label || modelId || 'Quota Pool';
    if (QUOTA_CLAUDE_RE.test(hay) || isNonGoogleProv) { family = 'claude'; displayName = 'Claude / GPT'; }
    else if (isGoogleProv || QUOTA_GEMINI_RE.test(hay)) { family = 'gemini'; displayName = 'Gemini'; }
    else if (modelId || label) { family = (modelId || label).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'model'; }
    let winKey = '';
    for (const rawId of [qi.window, qi.windowType, qi.windowName, qi.period, qi.cadence, qi.bucketId]) {
      if (typeof rawId !== 'string' || !rawId.trim()) continue;
      if (QUOTA_WIN_WEEK_RE.test(rawId)) { winKey = 'weekly'; break; }
      if (QUOTA_WIN_5H_RE.test(rawId)) { winKey = '5h'; break; }
    }
    if (!winKey) {
      for (const rawSpan of [qi.windowDuration, qi.duration, qi.durationSeconds, qi.periodSeconds]) {
        const sec = spanDurationSec(rawSpan);
        if (Number.isFinite(sec)) { winKey = sec >= 24 * 3600 ? 'weekly' : sec <= 12 * 3600 ? '5h' : ''; if (winKey) break; }
      }
    }
    if (!winKey && Number.isFinite(resetMs)) {
      winKey = matchQuotaAnchorWindow(knownAnchors, family, resetMs) || (resetMs - now > 6 * 3600 * 1000 ? 'weekly' : '5h');
    }
    if (!winKey) winKey = '5h';
    const bucket = {
      bucketId: `${family}-${winKey}`,
      window: winKey,
      remainingFraction: fracNum,
      ...(qi.remainingAmount !== undefined ? { remainingAmount: qi.remainingAmount } : {}),
      ...(resetTime ? { resetTime } : {}),
      disabled: qi.disabled === true,
      description: displayName,
    };
    let g = groups.get(family);
    if (!g) groups.set(family, g = { displayName, description: '', buckets: new Map() });
    const prev = g.buckets.get(winKey), exp = Number.isFinite(resetMs) && resetMs <= now, pExp = prev && Number.isFinite(prev._rm) && prev._rm <= now;
    if (!prev || (pExp && !exp) || (pExp === exp && fracNum < prev.remainingFraction)) { bucket._rm = resetMs; g.buckets.set(winKey, bucket); }
  }
  if (!groups.size) return [];
  return quotaMetrics({ groups: [...groups.values()].map((g) => ({ displayName: g.displayName, description: g.description, buckets: [...g.buckets.values()] })) }, now);
}
