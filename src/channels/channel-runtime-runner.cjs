// 共享运行期通道与 newDoc 同步原语（L1 纯 CJS，供 inject.js、inject-broadcast-helpers.cjs 与 src/daemon/channel-sync-*.mjs 单轨复用）
'use strict';

const crypto = require('crypto');

const FALLBACK_MANAGED_SCRIPT_KEYS = Object.freeze([
  'omniScriptId',
  'sidebarScriptId',
  'hostI18nScriptId',
  'thoughtScriptId',
  'inlineDiffScriptId',
  'periodicPickerScriptId',
  'mascotScriptId',
]);

const INLINE_DIFF_HASH_RE = /const targetHash = "([^"]+)"/;

const serializeJsonForEval = (v) =>
  String(JSON.stringify(v === undefined ? null : v)).replace(/[<>/\u2028\u2029]/g, (c) =>
    `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
  );

function hashScriptSource(src, length = 24) {
  const s = typeof src === 'string' ? src : '';
  if (!s) return '';
  const full = crypto.createHash('sha256').update(s, 'utf8').digest('hex');
  return Number.isInteger(length) && length > 0 && length < full.length ? full.slice(0, length) : full;
}

function buildCh1NewDocPlan(mod, source) {
  const s = typeof source === 'string' ? source : '';
  if (!s) return { empty: true, split: false, source: '', fullHash: '' };
  const parts = typeof mod?.splitCh1InjectExpression === 'function' ? mod.splitCh1InjectExpression(s) : null;
  if (parts && parts.coreSource && parts.bootSource && parts.coreHash && parts.bootHash) {
    return {
      empty: false,
      split: true,
      source: s,
      coreSource: parts.coreSource,
      bootSource: parts.bootSource,
      coreHash: parts.coreHash,
      bootHash: parts.bootHash,
      fullHash: `${parts.coreHash}:${parts.bootHash}`,
    };
  }
  return {
    empty: false,
    split: false,
    source: s,
    fullHash: hashScriptSource(s, 64),
  };
}

function evaluateCh1NewDocSyncStep(entry, plan, session) {
  if (!plan || plan.empty || !session || session.closed) {
    return { action: 'empty', clearBoot: false };
  }
  const sessionChanged = Boolean(entry._ch1NewDocSession && entry._ch1NewDocSession !== session);
  if (plan.split) {
    const needCore = Boolean(sessionChanged || !entry.scriptId || entry.lastCh1NewDocCoreHash !== plan.coreHash);
    const needBoot = Boolean(needCore || !entry.bootCfgScriptId || entry.lastCh1NewDocBootHash !== plan.bootHash);
    if (!needCore && !needBoot) return { action: 'skip', clearBoot: false };
    return { action: needCore ? 'split-core-and-boot' : 'split-boot-only', clearBoot: false };
  }
  const clearBoot = Boolean(entry.bootCfgScriptId);
  const needFull = Boolean(sessionChanged || !entry.scriptId || entry.lastCh1NewDocHash !== plan.fullHash);
  return { action: needFull ? 'full' : 'skip', clearBoot };
}

function isReverseHostI18nOff(cfg) {
  return cfg?.hostLocalization === 'off' && cfg?.compatSeeded !== true;
}

function isThoughtEnabledForConfig(cfg, checker) {
  try {
    if (typeof checker === 'function') return Boolean(checker(cfg));
    const m = typeof cfg?.thoughtTranslate === 'string' ? cfg.thoughtTranslate.trim().toLowerCase() : 'off';
    return Boolean(m && m !== 'off');
  } catch {
    return false;
  }
}

function resolveInlineDiffHash(expr) {
  if (!expr) return '';
  const m = INLINE_DIFF_HASH_RE.exec(expr);
  return m ? m[1] : expr;
}

// 全部运行期下沉通道与清理句柄均直接从传入的 mod.CHANNEL_REGISTRY 唯一真相源派生
function getRuntimeRegistryChannels(mod) {
  return Array.isArray(mod?.CHANNEL_REGISTRY)
    ? mod.CHANNEL_REGISTRY.filter((ch) => ch && (ch.tier === 'runtime' || ch.id === 'projectPartitions' || ch.id === 'visualAccents'))
    : [];
}

function resolveManagedChannelScriptKeys(mod) {
  const regKeys = Array.isArray(mod?.CHANNEL_REGISTRY)
    ? mod.CHANNEL_REGISTRY.map((c) => c?.fields?.scriptField).filter(Boolean)
    : FALLBACK_MANAGED_SCRIPT_KEYS;
  return ['scriptId', 'bootCfgScriptId', ...regKeys];
}

function buildRuntimeChannelBundleMap(mod, cfg, cacheOpts = null) {
  return getRuntimeRegistryChannels(mod).map((ch) => {
    const f = ch.fields || {};
    const enabled = typeof ch.shouldEnable === 'function' ? Boolean(ch.shouldEnable(cfg)) : false;
    const expr = enabled && typeof ch.build === 'function' ? (cacheOpts ? ch.build(cfg, cacheOpts) : ch.build(cfg)) : '';
    const mountGlobal = typeof ch.mountGlobal === 'string' ? ch.mountGlobal : '';
    return {
      id: ch.id,
      scriptKey: f.scriptField,
      mountedKey: f.mountedField,
      mountGlobal,
      enabled,
      expr: expr || '',
      removeExpr: ch.teardown || '',
    };
  });
}

function buildChannelProbeCheck(id, mg) {
  const c = [];
  if (mg && /^[A-Za-z_$][\w$]*$/.test(mg)) c.push(`w.${mg}||g.${mg}`);
  if (id === 'visualAccents') {
    c.push('w.__agPrismVisualAccentsPending||g.__agPrismVisualAccentsPending||d?.getElementById?.("ag-prism-visual-accents-css")');
  } else if (id === 'projectPartitions') {
    c.push('d?.getElementById?.("ag-prism-project-partitions-css")||d?.getElementById?.("ag-prism-partitions-css")');
  } else if (id === 'periodicPicker') {
    c.push('w.__agPrismPeriodicStub||g.__agPrismPeriodicStub');
  }
  return c.length ? `Boolean(${c.join('||')})` : 'true';
}

function buildDisabledChannelProbeExpr(checks) {
  const body = checks.map(([id, mg]) => `${serializeJsonForEval(id)}:${buildChannelProbeCheck(id, mg)}`).join(',');
  return `(()=>{const w=typeof window!=="undefined"?window:{},g=typeof globalThis!=="undefined"?globalThis:{},d=typeof document!=="undefined"?document:null;return{__probe:true,active:{${body}}};})()`;
}

async function evalBatchProbe(session, checks) {
  if (!Array.isArray(checks) || !checks.length) return null;
  const p = await session.evaluate(buildDisabledChannelProbeExpr(checks)).catch(() => null);
  return p && p.__probe === true && p.active && typeof p.active === 'object' ? p.active : null;
}

async function applyRuntimeChannelsOnce(session, mod, cfg, cacheOpts = null, extraChecks = null) {
  const disabled = [];
  for (const item of buildRuntimeChannelBundleMap(mod, cfg, cacheOpts)) {
    if (item.expr) await session.evaluate(item.expr).catch(() => {});
    else if (!item.enabled && item.removeExpr) disabled.push(item);
  }
  const checks = disabled.map((it) => [it.id, it.mountGlobal]);
  if (Array.isArray(extraChecks)) {
    for (const x of extraChecks) checks.push(x);
  }
  const active = await evalBatchProbe(session, checks);
  for (const item of disabled) {
    if (!active || active[item.id] === true) await session.evaluate(item.removeExpr).catch(() => {});
  }
  return active;
}

async function probeEntryDisabledChannels(entry, items, extras) {
  const g = entry.docGen || 0;
  if (!Number.isInteger(entry.probedDocGen) || entry.probedDocGen === g) return null;
  const checks = [];
  for (const it of items) {
    if (!it.enabled && !entry[it.scriptKey] && !entry[it.mountedKey]) checks.push([it.id, it.mountGlobal]);
  }
  if (Array.isArray(extras)) {
    for (const [id, mg, had] of extras) {
      if (!had) checks.push([id, mg]);
    }
  }
  if (!checks.length) {
    entry.probedDocGen = g;
    return null;
  }
  const active = await evalBatchProbe(entry.session, checks);
  if (active) entry.probedDocGen = g;
  return { ok: Boolean(active), active: active || {} };
}

async function evalOptionalOnEntry(entry, enabled, expr, removeExpr, scriptKey, mountedKey, forceRemove = false) {
  if (expr && enabled) {
    const r = await entry.session.evaluate(expr).catch(() => null);
    if (r && r.ok) entry[mountedKey] = true;
    return r;
  }
  if (!enabled && (entry[scriptKey] || entry[mountedKey] || forceRemove)) {
    const rm = removeExpr ? await entry.session.evaluate(removeExpr).catch(() => null) : { ok: true };
    if (rm) entry[mountedKey] = false;
  }
  return null;
}

async function evalRuntimeChannelsOnEntry(entry, items, probe = null) {
  for (const item of items) {
    if (item.expr && item.enabled) {
      const res = await entry.session.evaluate(item.expr).catch(() => null);
      if (res && res.ok) entry[item.mountedKey] = !res.skippedByLiveCfg;
    } else if (!item.enabled && (entry[item.scriptKey] || entry[item.mountedKey] || (probe && (!probe.ok || probe.active[item.id] === true)))) {
      const rm = item.removeExpr ? await entry.session.evaluate(item.removeExpr).catch(() => null) : { ok: true };
      if (rm) entry[item.mountedKey] = false;
    }
  }
}

async function clearAllEntryScripts(entry, mod) {
  for (const key of resolveManagedChannelScriptKeys(mod)) {
    if (entry[key]) {
      await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry[key] }).catch(() => {});
      entry[key] = null;
    }
    if (Object.prototype.hasOwnProperty.call(entry, `${key}__h`)) entry[`${key}__h`] = '';
  }
  entry.lastCh1NewDocCoreHash = entry.lastCh1NewDocBootHash = entry.lastCh1NewDocHash = '';
  entry._ch1NewDocSession = null;
  entry.hostI18nMounted = false;
  for (const ch of getRuntimeRegistryChannels(mod)) {
    if (ch.fields?.mountedField) entry[ch.fields.mountedField] = false;
  }
}

module.exports = {
  serializeJsonForEval,
  hashScriptSource,
  buildCh1NewDocPlan,
  evaluateCh1NewDocSyncStep,
  isReverseHostI18nOff,
  isThoughtEnabledForConfig,
  resolveInlineDiffHash,
  getRuntimeRegistryChannels,
  resolveManagedChannelScriptKeys,
  buildRuntimeChannelBundleMap,
  buildChannelProbeCheck,
  buildDisabledChannelProbeExpr,
  evalBatchProbe,
  applyRuntimeChannelsOnce,
  probeEntryDisabledChannels,
  evalOptionalOnEntry,
  evalRuntimeChannelsOnEntry,
  clearAllEntryScripts,
};
