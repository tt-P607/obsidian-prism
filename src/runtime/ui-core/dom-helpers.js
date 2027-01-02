// Shared DOM primitives, selectors, isolation guards, React Fiber/store hooks, and guarded mutation replay.
const D = document;
const W = window;
const GT = globalThis;
const ST = setTimeout;
const CT = clearTimeout;
const O = Object;
const AF = Array.from;
const isA = Array.isArray;
const M = Math;
const mx = M.max;
const mn = M.min;
const rd = M.round;
const SJ = JSON.stringify;
const LS = typeof localStorage !== 'undefined' ? localStorage : null;
const isF = Number.isFinite;

const cT = (t) => {
  if (t) CT(t);
  return 0;
};
const dNow = () => Date.now();
const pNow = () => performance.now();
const isFn = (v) => typeof v === 'function';
const isS = (v) => typeof v === 'string';
const isO = (v) => !!(v && typeof v === 'object');
const strNe = (v) => (isS(v) && v ? v : '');
const rAF = (f) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(f) : 0);
const cAF = (id) => {
  if (id && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
  return 0;
};
const safe = (fn) => {
  try {
    return fn?.();
  } catch (_err) {
    return undefined;
  }
};
const dstr = (o) => safe(() => o?.destroy?.());
const spB = (s, d = '|') => s.split(d);
const dW = (s, p = '', d = 0) => {
  for (const k of spB(s)) {
    safe(() => {
      const fk = p + k;
      if (d) W[fk]?.destroy?.();
      delete W[fk];
      delete GT[fk];
    });
  }
};

const gMod = (k) => GT[k] || W[k] || null;
const wMod = (k) => W[k] || GT[k] || null;
const wp = (k) => W['__agPrism' + k];
const hostBr = () => W.__agHostBridge || GT.__agHostBridge || null;
const rippleCore = GT.__agCsRippleCore;
const i18nCore = GT.__agCsI18nCore;
const motionEngine = GT.__agMotionEngine;
const animatedIcons = GT.__agAnimatedIcons;
const convAuraMod = GT.__agPrismConvAura;
const smoothCaretMod = GT.__agPrismSmoothCaret;
const homeRippleMod = GT.__agPrismHomeRippleHost;
const modelGlyphMod = GT.__agPrismModelGlyphCrystal;
const streamChoreoMod = GT.__agPrismStreamChoreography;
const prismRimMod = GT.__agPrismRimCanvas;
const getLocalesMod = () => gMod('__agCsLocales');
const getTel = () => wp('Telemetry');
const getTh = () => wp('Thought');
const getCtx = () => wp('ContextMenu') || GT.__agPrismContextMenu || null;
const getTpGuard = () => gMod('__agPrismThirdPartyGuard');
const getDomBus = () => gMod('__agDomBus') || gMod('__agPrismDomBus');
const getMascotHop = () => gMod('__agPrismMascotHop');

// Lite UI locales shim (seeded from Ch1 __uiSlice before full i18n-locales arrives)
const runtimeSliceStore = { active: 'en', byLang: O.create(null) };
const sliceByLang = runtimeSliceStore.byLang;
const mergeRuntimeUiSlice = (p) => {
  if (!isO(p)) return;
  if (strNe(p.active)) runtimeSliceStore.active = p.active;
  if (isA(p.keys) && isO(p.vals)) {
    for (const [l, arr] of O.entries(p.vals)) {
      if (!isA(arr)) continue;
      const dst = { ...sliceByLang[l] };
      for (let i = 0; i < p.keys.length; i++) if (strNe(arr[i])) dst[p.keys[i]] = arr[i];
      sliceByLang[l] = dst;
    }
  }
  if (isO(p.byLang)) {
    for (const [k, v] of O.entries(p.byLang)) if (isO(v)) sliceByLang[k] = { ...sliceByLang[k], ...v };
  }
};
const ensureLiteLocalesShim = (slicePayload) => {
  mergeRuntimeUiSlice(slicePayload);
  const cur = getLocalesMod();
  if (cur && (cur.__isFullLocales || cur.UI_TABLE || cur.__isLiteShim)) return;
  GT.__agCsLocales = W.__agCsLocales = {
    __isLiteShim: true,
    getUiStrings(lang) {
      const key = strNe(lang) || runtimeSliceStore.active || 'en';
      const out = { ...(sliceByLang[key] || sliceByLang.en || sliceByLang[runtimeSliceStore.active]) };
      for (const [a, b] of [
        ['optThoughtImmersive', 'optViewImmersive'],
        ['optThoughtBilingual', 'optViewBilingual'],
      ]) {
        if (out[a] && !out[b]) out[b] = out[a];
      }
      return out;
    },
  };
};
if (initialConfig && initialConfig.__uiSlice) ensureLiteLocalesShim(initialConfig.__uiSlice);
let ownedCtxMenu = getCtx();

// DOM traversal & attribute utilities
const apCh = (p, c) => p?.appendChild?.(c);
const de = () => D.documentElement;
const byId = (id) => D.getElementById?.(id) || null;
const mkEl = (t) => D.createElement?.(t) || null;
const fe = (e) => e?.firstElementChild;
const lcw = (s) => String(s || '').toLowerCase();
const hasFoc = () => !isFn(D.hasFocus) || D.hasFocus();
const isDis = (e) => !e || e[K_IC] === false;
const ga = (e, k) => e?.getAttribute?.(k);
const sa = (e, k, v = '') => e?.setAttribute?.(k, String(v));
const sas = (e, a) => {
  for (const [k, v] of a) sa(e, k, v);
};
const ha = (e, k) => !!e?.hasAttribute?.(k);
const ra = (e, k) => e?.removeAttribute?.(k);
const qs = (e, s) => e?.querySelector?.(s) || null;
const qa = (e, s) => e?.querySelectorAll?.(s) || [];
const qsD = (s) => qs(D, s);
const qaD = (s) => qa(D, s);
const cl = (e, s) => e?.closest?.(s) || null;
const qaE = (r, s, f) => {
  for (const e of qa(r, s)) f(e);
};
const sp = (e, k, v, p) => e?.style?.setProperty?.(k, v, p);
const rp = (e, k) => e?.style?.removeProperty?.(k);
const gp = (e, p) => e?.style?.getPropertyValue?.(p) || e?.style?.[p] || '';
const clHas = (e, c) => !!e?.[K_CL]?.contains?.(c);
const clsOf = (e) => (isS(e?.className) ? e.className : '');
const chOf = (e) => e?.children;
const hasIn = (a, b) => !!a?.contains?.(b);
const incS = (a, b) => a.includes(b);
const rmAll = (s) => qaE(D, s, (e) => e.remove());
const raAll = (a, s = `[${a}]`) => qaE(D, s, (e) => ra(e, a));
const raCs = (s, h) => {
  for (const k of spB(s)) {
    if (h) ra(h, 'data-ag-cs-' + k);
    else raAll('data-ag-cs-' + k);
  }
};
const evOp = (t, add, ls) => {
  if (!t) return;
  for (const [e, f, o] of ls) safe(() => (add ? t.addEventListener(e, f, o) : t.removeEventListener(e, f, o)));
};
const rc = (e) => (isFn(e?.getBoundingClientRect) ? e.getBoundingClientRect() : null);
const tidOf = (e) => String(ga(e, 'data-testid') || '');
const tagU = (e) => String(e?.tagName || '').toUpperCase();
const isElementLike = (n) => !!(n && (n.nodeType === 1 || (n.nodeType === undefined && isS(n.tagName))));
const pj = (raw) => {
  if (!raw || !isS(raw)) return null;
  try {
    const p = JSON.parse(raw);
    return isO(p) && !isA(p) ? p : null;
  } catch (_err) {
    return null;
  }
};
const setAttrIfChanged = (el, name, val) => {
  if (el && ga(el, name) !== val) sa(el, name, val);
};
const tA = (e, k, on, v = '1') => {
  if (!e) return;
  if (on) setAttrIfChanged(e, k, v);
  else if (ha(e, k)) ra(e, k);
};
const hasCh = (e) => (fe(e) !== undefined ? !!fe(e) : !!(chOf(e)?.length > 0));
const getObsO = (af, sub) =>
  sub
    ? { childList: true, subtree: true, attributes: true, attributeFilter: af }
    : { attributes: true, attributeFilter: af };
const canMountRealCanvas = (node) => {
  try {
    const cv = node?.ownerDocument?.createElement?.('canvas');
    return !!(cv?.dataset && isFn(cv.getContext) && cv.getContext('2d'));
  } catch (_err) {
    return false;
  }
};
const csOf = (el, m) => {
  if (!el) return null;
  if (m?.has(el)) return m.get(el);
  let c = null;
  try {
    c = W.getComputedStyle?.(el) || null;
  } catch (_err) {
    c = null;
  }
  m?.set(el, c);
  return c;
};
const styV = (el, p, m) => gp(el, p) || csOf(el, m)?.[p] || '';
const isCt = (el, m) => {
  const d = styV(el, 'display', m);
  return d === 'contents' || (!d && clHas(el, 'contents'));
};
const isAttrHid = (e) => !!(e.hidden || ha(e, 'hidden') || ga(e, 'aria-hidden') === 'true');
const isHidSt = (s, z) =>
  s && (s.display === 'none' || s.visibility === 'hidden' || (z ? Number(s.opacity) === 0 : String(s.opacity) === '0'));
const isElHiddenByStyle = (el) =>
  !el ||
  el.hidden ||
  ga(el, 'aria-hidden') === 'true' ||
  isHidSt(el.style, 0) ||
  !!(isFn(W.getComputedStyle) && isHidSt(csOf(el), 1));
const isVisibleInTree = (el) => {
  if (!el || el.isConnected === false) return false;
  for (let c = el; c && c.nodeType === 1; c = c[K_PE]) {
    if (isElHiddenByStyle(c)) return false;
    if (c === D.body || c === de()) break;
  }
  const rs = isFn(el.getClientRects) && safe(() => el.getClientRects());
  const r = (!rs || rs.length > 0) && rc(el);
  return !(rs && !rs.length) && !(r && isF(r.width) && isF(r.height) && (r.width <= 0 || r.height <= 0));
};
const isHostWinterVisible = () => {
  for (const ov of qaD(_ts('holiday-snow-overlay')) || []) {
    if (!isVisibleInTree(ov)) continue;
    if ((ov.children?.length || 0) > 0) {
      const cv = qs(ov, 'canvas');
      if (cv ? !isVisibleInTree(cv) : qs(ov, _ts('holiday-frost-dismiss-button'))) continue;
    }
    return true;
  }
  return false;
};

// Shared runtime dirty flags, isolation predicates, guarded mutation replay, and React Fiber/Store hooks
let destroyed = false;
let internalDomMutating = false;
let pendHidS = false;
let mainObserver = null;
let lcStarted = false;
let dirtyTableRemoved = false;
const dirtyAddedRoots = new Set();
const dColTgt = new Set();
const dirtyBgCmds = new Set();
const dTbRts = new Set();
const dirtyTableRoots = new Set();
const DIRTY_KEYS = 'f|t|r|s|a|c|b|o|l|tk|cf|g|m|mp'.split('|');
const dirtyFlags = {};
const clrS = (ex) => {
  for (const s of [dirtyAddedRoots, dColTgt, dirtyBgCmds, dTbRts, dirtyTableRoots, ex]) s?.clear();
};
const setAllDirty = (v) => {
  for (const k of DIRTY_KEYS) dirtyFlags[k] = v;
};
setAllDirty(true);
const perfStats = { lastSyncMs: 0, syncCount: 0, iconIncrementalRuns: 0, iconFullRuns: 0 };
const qSync = (ks) => {
  for (const k of ks) dirtyFlags[k] = true;
  scheduleSync();
};
const markAllDirty = () => setAllDirty(true);

const THOUGHT_ISOLATED_SELECTOR = '.ag-prism-thought-overlay, .ag-prism-thought-raw-toggle, [data-prism-ignore]';
const isThoughtIsolatedNode = (node) => {
  const el = node ? (isElementLike(node) ? node : node[K_PE]) : null;
  return !!(
    el &&
    (clHas(el, 'ag-prism-thought-overlay') ||
      clHas(el, 'ag-prism-thought-raw-toggle') ||
      clHas(el, 'ag-prism-thought-body') ||
      ha(el, 'data-prism-ignore') ||
      cl(el, THOUGHT_ISOLATED_SELECTOR))
  );
};
const isMutAll = (m, fn) => {
  if (!m) return false;
  if (fn(m.target)) return true;
  const a = m.addedNodes;
  const r = m.removedNodes;
  const al = a ? a.length : 0;
  const rl = r ? r.length : 0;
  if (!al && !rl) return false;
  for (let i = 0; i < al; i++) if (!fn(a[i])) return false;
  for (let i = 0; i < rl; i++) if (!fn(r[i])) return false;
  return true;
};
const isThoughtMutationRecord = (m) => isMutAll(m, isThoughtIsolatedNode);
const isManagedThoughtPanel = (panel) =>
  !!(
    isElementLike(panel) &&
    (ha(panel, 'data-op-zh-ready') || ha(panel, 'data-op-zh-pending') || qs(panel, '.ag-prism-thought-overlay'))
  );

const takeMo = (b) =>
  b?.discardMutations ? b.discardMutations() : mainObserver?.takeRecords && mainObserver.takeRecords();
let pendingReplayRecs = [];
let replayMicroQueued = false;
let replayBusRef = null;
const flushCoalescedReplay = () => {
  replayMicroQueued = false;
  const batch = pendingReplayRecs;
  const b = replayBusRef;
  pendingReplayRecs = [];
  replayBusRef = null;
  if (!destroyed && batch.length) {
    if (b?.replayRecords) b.replayRecords(batch);
    else onRootMutations(batch);
  }
};
const runGuardedMut = (fn) => {
  const prev = internalDomMutating;
  let b;
  let pre;
  if (!prev) {
    b = getDomBus();
    pre = safe(() => takeMo(b));
  }
  internalDomMutating = true;
  try {
    return fn();
  } finally {
    if (!prev) safe(() => takeMo(b || (b = getDomBus())));
    internalDomMutating = prev;
    if (pre?.length) {
      for (let i = 0; i < pre.length; i++) pendingReplayRecs.push(pre[i]);
      if (b) replayBusRef = b;
      if (!replayMicroQueued) {
        replayMicroQueued = true;
        Promise.resolve()
          .then(flushCoalescedReplay)
          .catch(() => undefined);
      }
    }
  }
};

/* @ui-core:exports */
void [D, W, GT, ST, CT, O, AF, isA, M, mx, mn, rd, SJ, LS, isF, cT, dNow, pNow, isFn, isS, isO, strNe];
void [rAF, cAF, safe, dstr, spB, dW, gMod, wMod, wp, hostBr, rippleCore, i18nCore, motionEngine];
void [animatedIcons, convAuraMod, smoothCaretMod, homeRippleMod, modelGlyphMod, streamChoreoMod];
void [prismRimMod, getLocalesMod, getTel, getTh, getCtx, getTpGuard, getDomBus, getMascotHop];
void [runtimeSliceStore, sliceByLang, mergeRuntimeUiSlice, ensureLiteLocalesShim, ownedCtxMenu, apCh, de];
void [byId, mkEl, fe, lcw, hasFoc, isDis, ga, sa, sas, ha, ra, qs, qa, qsD, qaD, cl, qaE, sp, rp, gp];
void [clHas, clsOf, chOf, hasIn, incS, rmAll, raAll, raCs, evOp, rc, tidOf, tagU, isElementLike, pj];
void [setAttrIfChanged, tA, hasCh, getObsO, canMountRealCanvas, csOf, styV, isCt, isAttrHid, isHidSt];
void [isElHiddenByStyle, isVisibleInTree, isHostWinterVisible, destroyed, internalDomMutating, pendHidS];
void [mainObserver, lcStarted, dirtyTableRemoved, dirtyAddedRoots, dColTgt, dirtyBgCmds, dTbRts];
void [dirtyTableRoots, DIRTY_KEYS, dirtyFlags, clrS, setAllDirty, perfStats, qSync, markAllDirty];
void [THOUGHT_ISOLATED_SELECTOR, isThoughtIsolatedNode, isMutAll, isThoughtMutationRecord];
void [isManagedThoughtPanel, takeMo, pendingReplayRecs, replayMicroQueued, replayBusRef];
void [flushCoalescedReplay, runGuardedMut, (_v) => (ownedCtxMenu = _v), (_v) => (destroyed = _v)];
void [(_v) => (internalDomMutating = _v), (_v) => (pendHidS = _v), (_v) => (mainObserver = _v)];
void [(_v) => (lcStarted = _v), (_v) => (dirtyTableRemoved = _v), (_v) => (pendingReplayRecs = _v)];
void [(_v) => (replayMicroQueued = _v), (_v) => (replayBusRef = _v)];
