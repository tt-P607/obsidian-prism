// Minimal standalone fallback helper builder used only in VM tests without telemetry-shared-state.js
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      root,
      require('./capsule-skin.js'),
      require('./telemetry-speed-card.js'),
      require('./side-question-cid.js'),
      require('./telemetry-shared-state.js')
    );
  } else {
    try { root.__agPrismTelemetry?.destroy?.(); } catch {}
    if (typeof window !== 'undefined' && window !== root) {
      try { window.__agPrismTelemetry?.destroy?.(); } catch {}
    }
    const api = factory(
      root,
      root.__agPrismCapsuleSkin,
      root.__agCsTelemetrySpeedCard,
      root.__agCsSideQuestionCid,
      root.__agPrismTelemetryState
    );
    root.__agPrismTelemetry = api;
    if (typeof window !== 'undefined') window.__agPrismTelemetry = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function (globalRoot, skinDep, speedCardDep, sqDep, stateDep) {
  'use strict';

  // Keep exemption literal contract for usage-monitor capsule/portal
  const IGN_FB_EXT = ',#ag-usage-monitor-capsule,#ag-usage-monitor-portal';
  void IGN_FB_EXT;

  const WAIT_FOR_EXT_MS = 1500, EXT_GRACE_MS = 3500, SWITCH_REFRESH_MS = 30, HOVER_OPEN_MS = 180, HOVER_CLOSE_MS = 220, SNAP_CACHE_MAX = 32;
  const TIER_ATTR = 'data-t', BAR_TIER_VALS = ['0', '1', '1 2', '1 2 3', '1 2 3 4', '1 2 3 4 5'], FOOTER_TIER_VALS = ['0', '1', '1 2'];
  const ARIA_EXPANDED = 'aria-expanded', SIDE_PANEL_BODY_SEL = '[data-side-panel-body]', RENDERER_PROXY = 'renderer-proxy';
  const CONV_ID_KEY = 'conversationId', INCLUDE_CONVS_KEY = 'includeConversations', QUOTA_CTX_KEY = 'quotaContext';
  const FOOTER_CUTS = [440, 360], BAR_CUTS_COMPACT = [680, 620, 530, 440, 360], BAR_CUTS_BOTH = [720, 650, 560, 440, 360], WIDE_CUT = 1080;
  const BURST_DELAYS = [450, 700, 900, 1100, 1400, 1800, 2200, 2500];
  const EXT_CAPSULE_SEL = '[data-agy-capsule-main],[data-agy-telemetry-bar],[data-agy-quota-badge]', COMPACT_CMD_RE = /^\/compact(?:\s|$)/i;
  const EMPTY_TIER_STATE = { ro: null, raf: 0, fT: 0, bT: 0, pW: 0, hW: false, lW: 0, lF: '', lB: '', lD: false };
  const makeTierState = (anc, host) => ({ anc, host, ...EMPTY_TIER_STATE });
  const isInsideNode = (container, target) => Boolean(container && (target === container || container.contains?.(target)));
  const isArr = Array.isArray;
  const readEntryWidth = (e) => (isArr(e?.borderBoxSize) ? e.borderBoxSize[0] : e?.borderBoxSize)?.inlineSize ?? (isArr(e?.contentBoxSize) ? e.contentBoxSize[0] : e?.contentBoxSize)?.inlineSize ?? e?.contentRect?.width;
  const depOf = (w, k, fb, own = false) => (own && w && Object.hasOwn(w, k) ? w[k] : w?.[k] || globalRoot?.[k] || (typeof window !== 'undefined' ? window[k] : null) || fb || null);
  const skinOf = (w) => depOf(w, '__agPrismCapsuleSkin', skinDep, true);
  const hasSkin = (w, skin = skinOf(w)) => Boolean(skin?.TIER_CSS && typeof skin.createFallbackDom === 'function' && typeof skin.paintFallbackDom === 'function');
  const speedCardOf = (w) => depOf(w, '__agCsTelemetrySpeedCard', speedCardDep);
  const qKind = (g) => skinOf()?.qKind?.(g) || 'other';
  const chooseQuotaGroupFallback = (groups, mode) => skinOf()?.chooseQuotaGroupFallback?.(groups, mode) || null;
  const normLang = (raw, win) => speedCardOf(win)?.normalizeLang?.(raw, win) || 'en';
  const defWin = () => (typeof window !== 'undefined' ? window : globalRoot);

  /*@st-fb-s*/
  const _makeFallbackState = (W) => {
    const GRE = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
    const Z = (s) => s.split('|'), mx = Math.max, mn = Math.min, rd = Math.round, now = Date.now;
    const iF = (v) => typeof v === 'function', iS = (v) => typeof v === 'string', iO = (v) => Boolean(v && typeof v === 'object'), iN = (v) => typeof v === 'number' && Number.isFinite(v);
    const gA = (e, k) => e?.getAttribute?.(k), sA = (e, k, v) => e?.setAttribute?.(k, v), rA = (e, k) => e?.removeAttribute?.(k), hA = (e, k) => Boolean(e?.hasAttribute?.(k));
    const qs = (e, s) => e?.querySelector?.(s), qsa = (e, s) => e?.querySelectorAll?.(s), qa = (e, s) => [...(qsa(e, s) || [])], cl = (e, s) => e?.closest?.(s), cT = (f) => { try { return f(); } catch { return null; } };
    const qAll = (d, s) => { const r = qa(d, s), o = !r.length && qs(d, s); return o ? [o] : r; };
    const clrT = (t) => { if (t !== null) clearTimeout(t); return null; };
    const later = (fn, ms) => { const t = setTimeout(fn, ms); t?.unref?.(); return t; };
    const on = (e, t, f, c) => { e?.addEventListener?.(t, f, c); return () => e?.removeEventListener?.(t, f, c); };
    const lru = (m, k, v, c = 32) => { m.delete(k); m.set(k, v); if (m.size > c) m.delete(m.keys().next().value); };
    const tid = (s) => `[data-testid="${s}"]`, tids = (s) => Z(s).map(tid).join(',');
    const [BI, PI, PA, FA, HA, CA, CK0, LE] = Z('ag-pulse-status-bar|ag-prism-pulse-bar|data-ag-prism-pulse-bar|data-ag-prism-fallback|data-ag-prism-hidden|data-cascade-id|__agPrismMetricsCall|local-estimate');
    const CS = `[${CA}]`, AC = 'data-ag-cs-', CV = tid('conversation-view'), IB = tid('agent-input-box'), MS = tid('model-selector-trigger'), FC = tid('aux-pane-floating-composer');
    const HS = '.agy-home,' + tid('home-greeting'), HAS = '.agy-home,aside,' + tids('conversation-list-sidebar|conversation-row-sidebar') + ',[hidden],[inert]';
    const IGN = tids('autoscroll-viewport|planner-response-text|agent-response|background-task-command|running-items-card') + ',[data-markdown-root],aside,' + tid('sidebar-split') + '>div:first-child,' + tids('conversation-row-sidebar|project-header') + ',[data-hover-card-popup],[data-op-thought="1"],.ag-prism-thought-overlay,.ag-cs-conv-aura-host,.ag-cs-crab,.ag-cs-prism-rim-cv,.ag-anim-icon,.ag-cs-thinking-spark,[data-agy-hans-ui],#agy-theme-switcher,#agy-theme-menu,#antigravity-quota-widget,#antigravity-translation-audit,#ag-usage-monitor-capsule,#ag-usage-monitor-portal';
    const FT = '.agy-composer-footer,' + tid('input-box-bottom-toolbar'), AF = [CA, 'data-tab-id', 'data-active-tab-id', 'data-side-panel-maximized', 'data-mode'];
    const SCS = `${tid('side-question-panel')},${tid('side-question-tab-content')},[data-side-panel-body],${FC},.agy-floating-composer-pill,${CV},${CS}`;
    const KS = Z('motion|light-preset|telemetry|palette|accent|corners|code-font|target-fps|lang|ignore-rm|win-blur|theme|telemetry-speed-card|telemetry-card-order|telemetry-metrics|telemetry-vial-mode').map((k) => AC + k);
    const _HATTRS = Object.freeze({ [FA]: '1', [PA]: 'true', 'data-ag-owned': '1', 'data-ag-no-i18n': '', translate: 'no', 'data-no-translate': 'true', 'data-ag-localization-skip': 'true', 'data-agy-no-translate': 'true', 'data-antigravity-zh-skip': '1', 'data-agi18n-ignore': 'true' });
    const _isConn = (d, e) => Boolean(e && e.isConnected !== false && (e.isConnected === true || ((e.parentNode || e.parentElement) && (!d || !iF(d.getElementById) || !e.id || iF(d.querySelectorAll) || ((b) => !b || b === e)(d.getElementById(e.id))))));
    const _isVis = (e, c = false) => { for (let x = e, i = 0; x && (x.nodeType == null || x.nodeType === 1) && i < 16; x = x.parentElement, i++) if (x.hidden || x.inert || hA(x, 'hidden') || hA(x, 'inert') || gA(x, 'aria-hidden') === 'true' || x.style?.display === 'none' || x.style?.visibility === 'hidden' || (c && (x.classList?.contains?.('hidden') || ` ${x.className || ''} `.includes(' hidden ')))) return false; return Boolean(e); };
    const _isConv = (d, w, anc) => { if (!d || cl(anc, '.agy-home')) return false; const h = qs(d, HS); if (h && (_isVis(h) || qa(d, HS).some((e) => e !== h && _isVis(e)))) return false; const pn = w?.location?.pathname; return !(iS(pn) && pn && !/\/c\/[0-9a-f-]{8,}/i.test(pn) && !cl(anc, CS) && !qs(d, `${CV},${CS},${FC}`)); };
    const _findExtBars = (d) => { if (!d) return []; const b0 = d.getElementById?.(BI), out = b0 ? [b0] : []; for (const e of qAll(d, `[data-ag-pulse-bar="true"],[id^="${BI}"]`)) if (e && e !== b0 && (String(e.id || '').startsWith(BI) || gA(e, 'data-ag-pulse-bar') === 'true')) out.push(e); return out; };
    const _usableExt = (d, b, ab = false) => Boolean(b && gA(b, FA) !== '1' && _isConn(d, b) && gA(b, HA) !== '1' && gA(b, 'data-layout') !== 'blocked' && b.hidden !== true && b.style?.display !== 'none' && (ab || !d?.body || (b.parentElement !== d.body && b.parentNode !== d.body)) && !cl(b, '.agy-home'));
    const _isHid = (e) => !e || !_isVis(e, true) || Boolean(cl(e, HAS));
    const _findAnchors = (d, w, kC = false, one = false) => {
      if (!d || (!kC && !_isConv(d, w))) return [];
      const okF = (f) => f && !_isHid(f) && (kC || _isConv(d, w, f)), out = [], sn = new Set(), bm = new Map(), iF0 = (e) => /\bagy-composer-footer\b/.test(String(e.className || ''));
      if (one && okF(qs(d, FT))) return [1];
      for (const ft of qAll(d, FT)) if (!sn.has(ft) && okF(ft)) { if (one) return [ft]; const bx = cl(ft, IB), pv = bx && bm.get(bx); if (pv) { if (iF0(ft) && !iF0(pv)) { out[out.indexOf(pv)] = ft; sn.delete(pv); sn.add(ft); bm.set(bx, ft); } continue; } if (bx) bm.set(bx, ft); sn.add(ft); out.push(ft); }
      if (!out.length) for (const mb of qAll(d, MS)) { const a = mb?.parentElement, c = a && String(a.className || '').trim(); if (a && !_isHid(mb) && !(c && /\bmin-w-0\b/.test(c) && !/\b(?:flex|inline-flex|agy-composer-footer)\b/.test(c)) && (kC || _isConv(d, w, mb)) && !sn.has(a)) { sn.add(a); out.push(a); if (one) break; } }
      return out;
    };
    const _safeIns = (anc, el) => { if (!anc || !el) return false; const k = anc.children || []; if (/\bagy-composer-footer\b/.test(String(anc.className || '')) && k.length >= 2 && iF(anc.insertBefore)) { const l = k[k.length - 1]; if (l && l !== el) { anc.insertBefore(el, l); return true; } } anc.appendChild(el); return true; };
    const _ignNd = (t) => { const e = t?.nodeType === 1 ? t : t?.parentElement; if (!e || e.tagName === 'BODY' || e.tagName === 'HTML') return false; const f = e.firstElementChild; return Boolean(hA(e, 'data-hover-card-popup') || hA(f, 'data-hover-card-popup') || hA(f?.firstElementChild, 'data-hover-card-popup') || (hA(e, 'data-base-ui-portal') && qs(e, '[data-hover-card-popup]')) || (!cl(e, FT) && cl(e, IGN))); };
    const _hasMax = (d) => Boolean(d && qs(d, '[data-side-panel-maximized="true"],[data-side-panel-maximized="1"],[data-side-panel-maximized=""]'));
    const _mkBag = () => ({ nav: { lHr: '', lUC: '', pNC: null, pNE: 0, pNA: 0, nEp: 0, pNS: new Set() }, qBox: { q: null }, snapByCid: new Map(), pending: new Map(), late: new Map(), infFb: new Map(), lastFb: new Map(), mainCidByHost: new WeakMap(), hostSnap: new WeakMap(), lastMainCid: null, lastMainSnap: null, lastUrlCid: '', pxMode: false, reqSeq: 0, winBlur: false });
    const _getLast = (w, b) => (w ? (w.__agPrismMetricsLast ||= new Map()) : b.lastFb), _getInf = (w, b) => (w ? (w.__agPrismMetricsInflight ||= new Map()) : b.infFb);
    const _iLE = (w, s) => speedCardOf(w)?.isLocalEst?.(s) ?? Boolean(s?.connection === LE || s?.source === LE);
    const _RSR = /^(?:ssh|remote|wsl|dev-container):/i;
    const _stripSp = (s) => (s?.speed ? { ...s, speed: null } : s);
    const _rScope = (w, d, ls) => {
      const a = String(gA(d?.documentElement, 'data-ag-prism-scope') || '').trim().toLowerCase(), au = String(w?.__agPrismRemoteAuthority || '').trim().toLowerCase();
      if (a || au) return a || (_RSR.test(au) ? au : `remote:${au}`);
      const ss = String(ls?.scopeKey || '').trim().toLowerCase();
      return speedCardOf(w)?.isRemoteHost?.(w, d, null, null) ? (_RSR.test(ss) ? ss : 'remote:host') : ss;
    };
    const _compatSc = (a, b) => { const x = String(a || '').trim().toLowerCase(), y = String(b || '').trim().toLowerCase(); if (!x || !y) return true; if (x === 'remote:host') return _RSR.test(y); if (y === 'remote:host') return _RSR.test(x); return (!_RSR.test(x) && !_RSR.test(y)) || x === y; };
    const _iVS = (w, sc, s, p) => {
      if (!iO(s)) return false;
      const isObjSc = iO(sc), c = isObjSc ? (iS(sc.cid) ? sc.cid : null) : (iS(sc) ? sc : null);
      if (s.speed?.[CONV_ID_KEY] && s.speed[CONV_ID_KEY] !== c) return false;
      if (isObjSc && ((sc.isIsolated && !c && s.speed) || (s.speed && !_compatSc(sc.scopeKey, s.scopeKey)))) return false;
      const ep = isObjSc && sc.scopeKey && p?.scopeKey && !_compatSc(sc.scopeKey, p.scopeKey) ? null : p;
      return speedCardOf(w)?.isValidSnap?.(c, s, ep) ?? (!ep || !_iLE(w, s) || _iLE(w, ep));
    };
    const _isRem = (w, d, lm, ls) => Boolean(speedCardOf(w)?.isRemoteHost?.(w, d, lm, ls) || _RSR.test(_rScope(w, d, ls)));
    const _clsSc = (n, w, d, sq, lm, ls) => {
      const sub = cT(() => speedCardOf(w)?.findSubagentContainer?.(n)), isSw = Boolean(sub && (/^swarm-/i.test(gA(sub, 'data-testid') || '') || hA(sub, 'data-swarm-worker-id')));
      const isSide = Boolean(sub || cT(() => sq?.isSidePanelNode?.(n))), isRemote = _isRem(w, d, lm, ls), scopeKey = _rScope(w, d, ls);
      return { kind: sub ? (isSw ? 'swarm' : 'subagent') : isSide ? 'side' : isRemote ? 'remote' : 'main', isSide, isIsolated: isSide, isRemote, scopeKey, container: sub || null };
    };
    const _resFb = (sc, c, o = {}) => {
      if (c && GRE.test(c)) { const hit = o.snapByCid?.get?.(c) || null; return hit && _iVS(o.win, sc ? { ...sc, cid: c } : c, hit, null) ? hit : (o.estFn ? o.estFn(o.scopeNode, c) : null); }
      if (sc?.isIsolated) return null;
      if (sc && !o.multiMain && o.mainSnap) return !_compatSc(sc.scopeKey, o.mainSnap.scopeKey) || o.mainSnap.speed?.[CONV_ID_KEY] ? (o.mainSnap.groups?.length ? _stripSp(o.mainSnap) : (o.estFn ? o.estFn(o.scopeNode, c) : null)) : o.mainSnap;
      return o.estFn ? o.estFn(o.scopeNode, c) : null;
    };
    const _eSn = (w, d, lsMap, n = null, cid = '') => {
      const sc = cl(n, SCS) || d, nw = now(), ck = cid || '', c = sc && lsMap?.get?.(sc);
      if (c && c.cid === ck && nw - c.at < 5000) return c.snap;
      let model = 'Gemini 4', ch = 0;
      cT(() => { const tr = qs(sc, MS) || qs(d, MS), ts = qsa(sc && sc !== d ? sc : qs(d, CV), tids('planner-response-text|agent-response|user-message-bubble')); model = gA(tr, 'aria-label') || tr?.textContent?.trim() || model; if (ts?.length) { const k = mn(4, ts.length); let s = 0; for (let i = ts.length - k; i < ts.length; i++) s += (ts[i].textContent || '').length; ch = rd((s / k) * ts.length); } });
      const usedTokens = mx(4200, rd(ch / 3.2) + 8400), snap = speedCardOf(w)?.buildEstSnap?.(model, usedTokens, nw) || { connection: LE, speed: { model, totalTokens: usedTokens, context: { model, usedTokens, sampledAt: nw } }, groups: [] };
      if (sc) lsMap?.set?.(sc, { cid: ck, at: nw, snap });
      return snap;
    };
    const _iBy = (o) => Boolean(o?.force || o?.freshContext || o?.quotaRefresh), _pMax = (o) => (iN(o?.maxAgeMs) && o.maxAgeMs > 0 ? o.maxAgeMs : 0);
    const _rSF = (w, bag, key, inp, scN, o) => {
      const by = _iBy(inp), sf = _getInf(w, bag), cid = iS(inp?.[CONV_ID_KEY]) ? inp[CONV_ID_KEY] : '', inc = inp?.[INCLUDE_CONVS_KEY] !== false, k0 = cid + ':0', k1 = cid + ':1', rk = cid ? (inc ? k1 : k0) : `${key}:${Number(inc)}`;
      if (!by) {
        const mA = _pMax(inp), lr = mA && _getLast(w, bag).get(cid || '');
        if (lr?.snap && !_iLE(w, lr.snap) && (!inc || lr.inc) && now() - lr.at < mA) return Promise.resolve(speedCardOf(w)?.syncQuotaGroups?.(lr.snap, bag.qBox, false) || lr.snap);
        const hk = sf.has(k1) ? k1 : !inc && sf.has(k0) ? k0 : sf.has(rk) ? rk : '', h = hk && sf.get(hk);
        if (h) return new Promise((r) => { let d = 0; const f = (v, dl) => { if (d) return; d = 1; clrT(tm); if (dl && sf.get(hk) === h) sf.delete(hk); r(v || o.fb(cid, scN)); }; const tm = later(() => f(0, 1), o.isCold(cid) && !mA ? 16500 : 4600); Promise.resolve(h).then((v) => f(v, !v), () => f(0, 1)); });
      }
      let st = false, p = null;
      const dn = () => { if (st) return; st = true; if (p && sf.get(rk) === p) sf.delete(rk); };
      o.bindHook?.();
      const si = iO(inp) ? { ...inp } : {}, isPoll = Boolean(_pMax(inp));
      delete si.usageSync; delete si.maxAgeMs;
      const qCid = iS(si[CONV_ID_KEY]) ? si[CONV_ID_KEY] : null, fb = () => o.fb(qCid, scN), lm = _getLast(w, bag);
      if (!qCid) si.selectLatest ??= false;
      if (!_iBy(si) && !si.includeUsage && !iS(si.lastSig)) { const lr = lm.get(qCid || ''); si.lastSig = lr?.sig && lr.snap && (!inc || lr.inc) ? lr.sig : ''; if (si.lastSig) si[QUOTA_CTX_KEY] = lr.snap[QUOTA_CTX_KEY]; }
      p = !w || !iF(w[CK0]) ? (dn(), Promise.resolve(o.est(scN, qCid))) : new Promise((rs) => {
        if (bag.pending.size >= mx(8, (o.instN || 0) * 3)) { dn(); rs(fb()); return; }
        const id = ++bag.reqSeq, cold = o.isCold(qCid) && !isPoll;
        let tm = null;
        const fail = (lt) => { clrT(tm); if (lt && qCid) lru(bag.late, id, { cid: qCid, at: now() }, 16); bag.pending.delete(id); dn(); rs(fb()); };
        tm = later(() => fail(1), cold ? 16e3 : si.force || si.quotaRefresh ? 1e4 : 4500);
        bag.pending.set(id, { resolve: rs, timer: tm, cid: qCid, context: lm[QUOTA_CTX_KEY], onSettle: dn, syncUi: Boolean(o.syncUi), inc, ne: bag.nav.nEp, side: Boolean(o.side) });
        try { w[CK0](JSON.stringify({ id, input: si })); } catch { fail(0); }
      });
      if (!st) { sf.set(rk, p); Promise.resolve(p).then(dn, dn); }
      return p;
    };
    const _u = [mx, mn, rd, Math.abs, parseFloat, now, Number.isFinite, gA, sA, rA, null, null, null, null, null, null, qs, qa, cl, cT, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, CK0, 'data-', 'data-ag-pulse-', AC, null, null, null, CA, CS, CV, IB, MS, HS, null, null, null, null, null, null, null, null, null, SCS, null, null, KS, AF, on, clrT, later, hA, qsa, qAll, lru, tid, tids, iF, iS, iO, iN, BI, PI, PA, FA, HA, LE, FT, FC, GRE];
    return {
      _u, HOST_ATTRS: _HATTRS, isConnectedNode: _isConn, isConversationView: _isConv, findExtBars: _findExtBars, usableExtBar: _usableExt, findComposerAnchors: _findAnchors, safeInsertBar: _safeIns, shouldIgnoreMutationNode: _ignNd, hasSidePanelMaximized: _hasMax,
      stepTier: (cur, w, cuts) => { let t = cur; while (t < cuts.length && w < cuts[t]) t++; while (t > 0 && w >= cuts[t - 1] + 12) t--; return t; },
      syncOpenHostZIndex: (h, o) => { const st = h?.style; if (o) { sA(h, 'data-pv-open', '1'); st?.setProperty?.('z-index', '9999', 'important'); } else { rA(h, 'data-pv-open'); st?.removeProperty?.('z-index'); } },
      subMo: (id, root, opt, fn, pri, w, d) => { const b = w?.__agDomBus || w?.__agPrismDomBus; if (b?.subscribe) return { disconnect: b.subscribe(id, fn, { doc: d, win: w, priority: pri, observeOptions: opt }) }; if (!iF(w?.MutationObserver) || !root) return null; const mo = new w.MutationObserver(fn); cT(() => mo.observe(root, opt)); return mo; },
      isDocBlurred: (d, wb = false) => Boolean(d?.hidden || gA(d?.documentElement, AC + 'win-blur') === '1' || wb),
      getBag: (w) => (!w ? _mkBag() : (w.__agPrismTelemetryStateBag ||= _mkBag())), getLastMap: _getLast, getInflightMap: _getInf, isLocalEst: _iLE, isValidSnap: _iVS, isValidScopedSnap: _iVS, estimateSnap: _eSn,
      isRemoteHost: _isRem, resolveScopeKey: _rScope, isCompatibleScopeKey: _compatSc, stripSnapSpeed: _stripSp, classifyTelemetryScope: _clsSc, resolveScopedFallbackSnap: _resFb,
      clearPending: (w, bag) => { for (const p of bag.pending.values()) { clrT(p.timer); cT(() => p.onSettle?.()); cT(() => p.resolve(null)); } bag.pending.clear(); bag.late.clear(); _getInf(w, bag).clear(); },
      fetchMetricShared: _rSF,
      resetBag: (w) => { const b = w?.__agPrismTelemetryStateBag; if (!b) return; for (const p of b.pending.values()) { clrT(p.timer); cT(() => p.resolve(null)); } [b.pending, b.late, b.snapByCid, b.lastFb, b.nav.pNS].forEach((m) => m.clear()); b.qBox.q = b.lastMainCid = b.lastMainSnap = b.nav.pNC = null; w.__agPrismMetricsLast?.clear?.(); w.__agPrismMetricsInflight?.clear?.(); },
      resolveHostCidStable: (h, w, d, nav, ml, sq, prevCid, _hs, isSide) => { const sc = speedCardOf(w), c = sc?.resolveHostCid?.(h, w, d, nav, ml, sq) ?? null; if (c && GRE.test(c)) return c; if (c === null && !isSide && prevCid && GRE.test(prevCid) && (_hasMax(d) || ml)) return prevCid; return null; },
      resolveTelemetryScope: (h, w, d, nav, ml, sq, prevCid, hs, lm, ls) => { const sc = _clsSc(h, w, d, sq, lm, ls); const c = speedCardOf(w)?.resolveHostCid?.(h, w, d, nav, ml || sc.isIsolated, sq) ?? null; const cid = c && GRE.test(c) ? c : (c === null && !sc.isIsolated && prevCid && GRE.test(prevCid) && (_hasMax(d) || ml || hs) ? prevCid : null); return { ...sc, cid }; },
      subscribeEnvEvents: (w, d, cb) => { const os = [on(w, 'blur', () => cb('blur', true)), on(w, 'focus', () => cb('focus', false)), on(d, 'visibilitychange', () => cb('vis', Boolean(d?.hidden))), on(w, 'ag-prism-wp-vars-updated', () => cb('wp', null))]; return () => os.forEach(cT); },
    };
  };
  /*@st-fb-e*/

  function createTelemetryController(envOpts) {
    const W = envOpts?.window || defWin();
    let D = envOpts?.document || W?.document || null;
    const syncDoc = () => (D ||= envOpts?.document || W?.document || null), getDocEl = () => D?.documentElement;

    const ST = depOf(W, '__agPrismTelemetryState', stateDep) /*@st-fb-s*/|| _makeFallbackState(W)/*@st-fb-e*/;
    const [mx, mn, rd, , , now, , gA, sA, rA, , , , , , , qs, qa, cl, cTry, , , , , , , , , , , , , , , , , , , , MB, , , AG, , , , CID_A, CID_S, CV_S, IB_S, MS_S, , , , , , , , , , , , , , KS, AF, on, clrT, later, hA, qsa, qAll, lruSet, tid, tids, isFn, isStr, isObj, isNum, BI, PI, PA, FA, HA, LE, FT_S, FC_S, GRE] = ST._u;
    const { HOST_ATTRS, isConnectedNode: isConn, isConversationView: isConv, findExtBars, usableExtBar, findComposerAnchors: findAnchors, safeInsertBar, shouldIgnoreMutationNode: ignNd, hasSidePanelMaximized, stepTier, syncOpenHostZIndex: sOpen, isDocBlurred, getBag, getLastMap, isLocalEst: chkLE, isValidScopedSnap: chkScopedSnap, isValidSnap: chkSnap, estimateSnap, clearPending: clrPend, fetchMetricShared, resetBag, resolveTelemetryScope, resolveHostCidStable, isRemoteHost: chkRemote, resolveScopeKey: resScopeKey, isCompatibleScopeKey: compatScope, stripSnapSpeed: stripSp, classifyTelemetryScope: clsScope, resolveScopedFallbackSnap: resScopedFb, subscribeEnvEvents } = ST;

    const SIDE_Q_SEL = tids('side-question-panel|side-question-tab-content');
    const BUSY_BTN_SEL = tids('input-cancel-button|stop-button|cancel-button|stop-generation-button');
    const SEND_BTN_SEL = `${tids('input-send-button|send-button')},${IB_S} button[type="submit"]`;
    const SLASH_OPT_SEL = `[id^="typeahead-item-"][role="option"],${tid('slash-command-menu')} [role="option"],[role="listbox"] [role="option"]`;
    const PROBE_TRIG_SEL = tids('agy-context-ring-trigger|agy-speed-stats-trigger');
    const HOLIDAY_QUOTA_SEL = tids('holiday-hat-button|holiday-hat-celebrate-button|banked-reset-confirm-button|banked-resets-use-button');
    const QUOTA_MODE_ATTR = `${AG}telemetry-quota`, METRICS_ATTR = KS[14], SPEED_CARD_ATTR = KS[12], ORDER_ATTR = KS[13];
    const EXT_BAR_IDS = ['ag-usage-monitor-capsule', 'ag-context-meter', 'ag-om-main-capsule-host', 'ag-session-status-pill-host', 'agy-capsule-host', 'acm-cdp-composer-host', 'acm-cdp-topbar-host', 'agy-telemetry-popover'];
    const EXT_WIN_GLOBALS = ['__agPulseRuntimeBridge', '__AGContextMeter', '__AGUsageMonitorOverlay', '__agyCapsuleDeck', '__ACM_CDP_OVERLAY_V1__', '__agy_telemetry_dispose', '__agy_quota_badge_dispose'];
    const EXT_EMPTY_SIG = `|${Array(EXT_WIN_GLOBALS.length + 2).fill('0').join('|')}`;
    const HOME_QUOTA_DELAYS = [1500, 4e3, 1e4];

    const syncAttr = (el, k, v) => { if (gA(el, k) !== v) sA(el, k, v); };
    const toggleAttr = (el, k, active) => { if (active) sA(el, k, '1'); else rA(el, k); };
    const listenMany = (el, evs, fn) => { const offs = evs.map((ev) => on(el, ev, fn)); return () => offs.forEach(cTry); };
    const hasSideMax = () => hasSidePanelMaximized(D);
    const subscribeMo = (id, root, opt, fn, pri) => ST.subMo(id, root, opt, fn, pri, W, D);
    const getSpeedCard = () => speedCardOf(W);
    const getSideHelper = () => depOf(W, '__agCsSideQuestionCid', sqDep);
    const isConnected = (el) => isConn(D, el);
    const emitBridge = (payload) => cTry(() => W?.__agPulseExternalBridge?.(payload));
    const getSkin = () => skinOf(W);
    const getScope = (node) => (clsScope ? clsScope(node, W, D, getSideHelper(), getLastMetrics(), lastMainSnap) : { kind: 'main', isSide: false, isIsolated: false, isRemote: false, scopeKey: '', container: null });
    const isSideNode = (node) => Boolean(getScope(node).isIsolated);
    const parseMetrics = (spec) => getSpeedCard()?.parseMetrics?.(spec) || null;
    const getMainViews = () => getLiveInstances().filter((inst) => !isSideNode(inst.host));
    const isMultiMain = () => getMainViews().length > 1;
    const isMultiLayoutFor = (node) => isSideNode(node) || isMultiMain();
    const isValidForCid = (cid, snap, prev, scopeNode = null) => (chkScopedSnap ? chkScopedSnap(W, scopeNode ? { ...getScope(scopeNode), cid } : cid, snap, prev) : chkSnap(W, cid, snap, prev));
    const isEstSnap = (snap) => chkLE(W, snap);

    const bag = getBag(W);
    const { nav, qBox, snapByCid, pending: pendingReqs, late: lateReqs } = bag;

    let mode = 'auto', quotaMode = 'compact', metricsSpec = '', speedCardEnabled = false, cardOrderSpec = '', explicitLang = '';
    let waitTimer = null, retryExtTimer = null, pollTimer = null, switchTimer = null, healTimer = null;
    let burstTimer = null, burstIdx = 0, burstGen = 0, burstBaseCtx = null, burstCid = null, compactWatchOff = null, pendingCompactAt = 0, wasBusy = false;
    let homeQuotaTimer = null, homeQuotaIdx = 0, homeQuotaGen = 0, homeQuotaRunning = false, quotaRefreshTimer1 = null, quotaRefreshTimer2 = null, lastQuotaRefreshAt = 0;
    let hasFallbackHost = false, yielded = false, lastExtSig = '', extDetectedAt = 0, lastHealAt = 0, extGlobalHidden = false;
    let docClickOff = null, popstateOff = null, winResizeOff = null, blurEnvOff = null, blurAttrObs = null, seatObserver = null;
    let lastMainSnap = null, lastMainSnapRoute = '', lastMainSnapScope = '', lastMainSnapEp = 0, metricsApi = null, metricsResolveHook = null, activeHostEl = null, winBlurred = false, pollSuspended = false;

    const getCurRoute = () => getSpeedCard()?.routeKey?.(W) || '';
    const stripSnapSpeed = (snap) => (stripSp ? stripSp(snap) : (snap?.speed ? { ...snap, speed: null } : snap));
    const setLastMainSnap = (snap) => { lastMainSnap = snap; lastMainSnapRoute = snap ? getCurRoute() : ''; lastMainSnapScope = snap && resScopeKey ? resScopeKey(W, D, snap) : ''; lastMainSnapEp = nav.nEp; };
    const getCurrentMainSnap = () => (!lastMainSnap ? null : lastMainSnapRoute === getCurRoute() && lastMainSnapEp === nav.nEp && (!compatScope || compatScope(resScopeKey?.(W, D, null), lastMainSnapScope || lastMainSnap.scopeKey)) ? lastMainSnap : stripSnapSpeed(lastMainSnap));

    const isOff = () => mode === 'off';
    const barsByAnchor = new Map(), barsByHost = new WeakMap(), extTiersByAnchor = new Map(), localEstCache = new WeakMap();
    const clearNavPending = () => getSpeedCard()?.clearNavPend?.(nav);
    const syncQuotaSnap = (snap, forceReplace = false) => getSpeedCard()?.syncQuotaGroups?.(snap, qBox, forceReplace) || snap;

    function putCachedSnap(cid, snap) {
      if (!cid || !isObj(snap)) return;
      const synced = syncQuotaSnap(snap, false), prev = snapByCid.get(cid);
      if (prev && !isValidForCid(cid, synced, prev)) return;
      lruSet(snapByCid, cid, synced, SNAP_CACHE_MAX);
    }
    function getCachedSnap(cid) {
      if (!cid || !snapByCid.has(cid)) return null;
      const synced = syncQuotaSnap(snapByCid.get(cid), false);
      lruSet(snapByCid, cid, synced, SNAP_CACHE_MAX);
      return synced;
    }

    const allInstances = () => barsByAnchor.values();
    const getLiveInstances = () => [...allInstances()].filter((inst) => isConnected(inst.host));
    const getPrimaryInstance = () => { const live = getLiveInstances(); return live.find((inst) => inst.host.id === PI) || live[0] || null; };
    const isCardOpen = (inst) => Boolean(inst && ((inst.xD && !inst.xD.hidden) || (inst.sD && !inst.sD.hidden)));

    function getActiveInstance() {
      const live = getLiveInstances(), open = live.find(isCardOpen);
      if (open) return open;
      if (activeHostEl && isConnected(activeHostEl)) {
        const hit = barsByHost.get(activeHostEl);
        if (hit) return hit;
      }
      const container = cl(D?.activeElement, `${CV_S},${IB_S},${SIDE_Q_SEL},${SIDE_PANEL_BODY_SEL},${FC_S},.agy-floating-composer-pill`);
      return (container && live.find((inst) => container === inst.anc || container.contains?.(inst.anc))) || getPrimaryInstance();
    }

    function syncPrimaryId() {
      const live = getLiveInstances(), primary = live.find((inst) => inst.host.id === PI) || live[0] || null;
      for (const inst of allInstances()) {
        if (inst === primary) {
          if (inst.host.id !== PI) sA(inst.host, 'id', PI);
        } else if (inst.host.id) {
          rA(inst.host, 'id');
          if (inst.host.id) inst.host.id = '';
        }
      }
    }

    const syncHostSkin = (host) => getSkin()?.syncHostSkin?.(host, D, W);
    const syncAllHostSkins = () => { for (const inst of allInstances()) syncHostSkin(inst.host); };
    const fitCardPopup = (inst, card) => getSkin()?.fitCardPopup?.(inst, card, W, CV_S);

    function pulseRingAnim(tier) {
      const ring = tier?.sr?.getElementById?.('context-ring');
      if (!ring) return;
      tier.ringTm = clrT(tier.ringTm);
      syncAttr(ring, 'data-anim', '1');
      tier.ringTm = later(() => { tier.ringTm = null; rA(ring, 'data-anim'); }, 320);
    }

    function applyTier(tier, force = false) {
      tier.raf = 0;
      const footer = !isOff() && tier.anc && isConnected(tier.anc) ? tier.anc : null;
      const width = tier.hW ? tier.pW : footer?.getBoundingClientRect?.()?.width;
      tier.pW = 0;
      tier.hW = false;
      if (!footer || !isNum(width) || width <= 0) return;

      tier.lW = width;
      const prevBarTier = tier.lB;
      tier.fT = stepTier(tier.fT, width, FOOTER_CUTS);
      tier.bT = stepTier(tier.bT, width, quotaMode === 'both' ? BAR_CUTS_BOTH : BAR_CUTS_COMPACT);
      const footerTier = FOOTER_TIER_VALS[tier.fT] || '0', barTier = BAR_TIER_VALS[tier.bT] || '0', isWide = width >= WIDE_CUT;
      const refitOpenCards = () => { for (const card of [tier.xD, tier.sD]) if (card && !card.hidden) fitCardPopup(tier, card); };

      if (!force && footerTier === tier.lF && gA(footer, TIER_ATTR) === footerTier && barTier === prevBarTier && isWide === tier.lD) {
        if (tier.host && gA(tier.host, HA) !== '1') refitOpenCards();
        return;
      }
      tier.lF = footerTier; tier.lB = barTier; tier.lD = isWide;
      syncAttr(footer, TIER_ATTR, footerTier);
      if (tier.host && gA(tier.host, HA) !== '1') {
        syncAttr(tier.host, TIER_ATTR, barTier);
        if (prevBarTier && prevBarTier.includes('5') !== barTier.includes('5')) pulseRingAnim(tier);
        toggleAttr(tier.host, 'data-wide', isWide);
        refitOpenCards();
      }
    }

    function scheduleTier(tier, entries) {
      if (entries && isNum(entries.length)) {
        for (let i = entries.length - 1; i >= 0; i--) {
          const width = readEntryWidth(entries[i]);
          if (isNum(width) && width >= 0) { tier.pW = width; tier.hW = true; break; }
        }
      } else {
        tier.hW = false;
      }
      if (tier.raf || isOff()) return;
      if (W?.requestAnimationFrame) {
        let ranSync = false;
        const rafId = W.requestAnimationFrame(() => { ranSync = true; applyTier(tier, false); });
        tier.raf = ranSync ? 0 : rafId;
      } else {
        applyTier(tier, false);
      }
    }

    function ensureWinResize() {
      if (!winResizeOff && W && isFn(W.addEventListener)) {
        winResizeOff = on(W, 'resize', () => {
          for (const tier of [...allInstances(), ...extTiersByAnchor.values()]) scheduleTier(tier, null);
        }, { passive: true });
      }
    }

    function attachTierObserver(tier) {
      if (!W || !tier?.anc || isOff()) return;
      if (!tier.ro) {
        const bus = W.__agDomBus || W.__agPrismDomBus;
        if (bus?.observeSize) {
          cTry(() => {
            tier.ro = { disconnect: bus.observeSize(tier.anc, (sz, entry) => scheduleTier(tier, [entry || { borderBoxSize: [{ inlineSize: sz.width }] }])) };
          });
        } else if (isFn(W.ResizeObserver)) {
          cTry(() => { tier.ro = new W.ResizeObserver((entries) => scheduleTier(tier, entries)); tier.ro.observe(tier.anc); });
        }
      }
      ensureWinResize();
      if (!tier.lB || !tier.ro) applyTier(tier, true);
    }

    function detachTierObserver(tier) {
      if (!tier) return;
      cTry(() => {
        if (tier.raf) W?.cancelAnimationFrame?.(tier.raf);
        tier.ringTm = clrT(tier.ringTm);
        tier.ro?.disconnect?.();
        rA(tier.anc, TIER_ATTR);
        if (tier.host) rA(tier.host, 'data-wide');
      });
      Object.assign(tier, EMPTY_TIER_STATE);
    }

    function retierAll() {
      for (const tier of [...allInstances(), ...extTiersByAnchor.values()]) {
        tier.bT = 0;
        if (tier.lW > 0) { tier.pW = tier.lW; tier.hW = true; }
        applyTier(tier, true);
      }
    }

    const clearExtTiers = () => { extTiersByAnchor.forEach(detachTierObserver); extTiersByAnchor.clear(); };
    function clearAllTiers() {
      for (const inst of allInstances()) detachTierObserver(inst);
      clearExtTiers();
      if (winResizeOff) winResizeOff = cTry(winResizeOff);
      for (const bar of qa(D, `#${PI},[${PA}]`)) cTry(() => { rA(bar, TIER_ATTR); rA(bar, 'data-wide'); });
    }

    function ensureTierObservers() {
      if (!D || isOff()) return;
      if (barsByAnchor.size) {
        clearExtTiers();
        for (const inst of allInstances()) attachTierObserver(inst);
        return;
      }
      const footers = findAnchors(D, W, true), footerSet = new Set(footers);
      extTiersByAnchor.forEach((tier, anc) => {
        if (!footerSet.has(anc) || !isConnected(anc)) { detachTierObserver(tier); extTiersByAnchor.delete(anc); }
      });
      for (const footer of footers) {
        let tier = extTiersByAnchor.get(footer);
        if (!tier) { tier = makeTierState(footer, null); extTiersByAnchor.set(footer, tier); }
        attachTierObserver(tier);
      }
    }

    const getLastMetrics = () => getLastMap(W, bag);
    const isColdCid = (cid) => Boolean(cid && !snapByCid.has(cid) && !getLastMetrics().get(cid)?.snap);
    const isRemote = () => Boolean(chkRemote ? chkRemote(W, D, getLastMetrics(), lastMainSnap) : getSpeedCard()?.isRemoteHost?.(W, D, getLastMetrics(), lastMainSnap));

    function recordLastMetrics(cid, snap, inc, sig, transport) {
      const res = getSpeedCard()?.recordLastMetrics?.(getLastMetrics(), qBox, cid, snap, inc, sig, transport);
      if (!res) return;
      if (res.px !== null) bag.pxMode = res.px;
      if (res.resched && pollTimer !== null) schedulePoll();
    }

    function handleMetricsResolve(id, payload) {
      const req = pendingReqs.get(id), cacheMap = getLastMetrics(), quotaCtx = payload?.[QUOTA_CTX_KEY];
      if (!req) {
        const late = lateReqs.get(id);
        if (!late) return;
        lateReqs.delete(id);
        if (now() - late.at > 3e4 || !payload || isEstSnap(payload) || payload.unchanged || !isValidForCid(late.cid, payload, null) || (quotaCtx && cacheMap[QUOTA_CTX_KEY] && quotaCtx !== cacheMap[QUOTA_CTX_KEY])) return;
        recordLastMetrics(late.cid, payload, true, payload.sig, payload.transport);
        putCachedSnap(late.cid, payload);
        for (const inst of getLiveInstances()) if (inst.cid === late.cid) applySnapshot(inst, payload);
        return;
      }

      clrT(req.timer);
      pendingReqs.delete(id);
      const finish = (val) => { req.onSettle?.(); req.resolve(val); };
      const prevCached = cacheMap.get(req.cid || '')?.snap;
      const mainRouteChanged = !req.cid && Boolean(lastMainSnapRoute && (lastMainSnapRoute !== getCurRoute() || lastMainSnapEp !== nav.nEp || (compatScope && !compatScope(resScopeKey?.(W, D, payload), lastMainSnapScope || lastMainSnap?.scopeKey))));
      const getPrevSnap = () => {
        if (req.cid || req.side) return req.cid ? snapByCid.get(req.cid) || null : null;
        const cur = getCurrentMainSnap();
        return cur?.speed?.[CONV_ID_KEY] ? stripSnapSpeed(cur) : cur;
      };
      const storeGlobal = (snap) => {
        let hasSide = false, hasMain = false;
        const active = getActiveInstance();
        if (req.cid) {
          putCachedSnap(req.cid, snap);
          for (const inst of getLiveInstances()) if (inst.cid === req.cid) { if (isSideNode(inst.host)) hasSide = true; else hasMain = true; }
        }
        if (!req.side && !(hasSide && !hasMain)) {
          if (req.cid && (!bag.lastMainCid || bag.lastMainCid === req.cid || !hasSideMax())) bag.lastMainCid = req.cid;
          if (!lastMainSnap || ((!active || !isSideNode(active.host)) && (!req.cid || active?.cid === req.cid))) setLastMainSnap(snap);
        }
      };
      const curWinScope = resScopeKey ? resScopeKey(W, D, null) : '', reqScopeObj = { cid: req.cid, isIsolated: Boolean(req.side), scopeKey: curWinScope };
      const prevBase = prevCached?.[QUOTA_CTX_KEY] === quotaCtx && (!compatScope || !curWinScope || compatScope(curWinScope, prevCached?.scopeKey)) ? prevCached : null;
      const chkReqSnap = (s, p) => (chkScopedSnap ? chkScopedSnap(W, reqScopeObj, s, p) : isValidForCid(req.cid, s, p));
      if (!chkReqSnap(payload, prevBase)) { finish(prevBase && chkReqSnap(prevBase, null) ? (mainRouteChanged ? stripSnapSpeed(prevBase) : prevBase) : null); return; }
      if (quotaCtx && quotaCtx !== cacheMap[QUOTA_CTX_KEY]) {
        if (req.context !== cacheMap[QUOTA_CTX_KEY]) { finish(estimateFallbackSnap()); return; }
        cacheMap.clear(); cacheMap[QUOTA_CTX_KEY] = quotaCtx; qBox.q = null;
      }
      if (quotaCtx && quotaCtx !== lastMainSnap?.[QUOTA_CTX_KEY]) {
        snapByCid.clear(); setLastMainSnap(null); qBox.q = null;
        for (const inst of allInstances()) {
          if (inst.snap && inst.snap[QUOTA_CTX_KEY] !== quotaCtx) applySnapshot(inst, { [QUOTA_CTX_KEY]: quotaCtx, groups: [] });
        }
      }

      let synced = payload, unchanged = false;
      if (payload?.unchanged === true) {
        if (payload.transport === RENDERER_PROXY) bag.pxMode = true;
        const rec = mainRouteChanged ? null : cacheMap.get(req.cid || ''), prev = rec?.snap || getPrevSnap();
        if (prev && prev[QUOTA_CTX_KEY] === quotaCtx && (!rec || rec.sig === payload.sig)) {
          unchanged = true;
          synced = syncQuotaSnap(prev, false);
          if (rec) {
            rec.snap = synced; rec.at = now();
            if (isStr(payload.sig) && payload.sig) rec.sig = payload.sig;
          } else {
            recordLastMetrics(req.cid, synced, req.inc, payload.sig, payload.transport);
          }
          storeGlobal(synced);
        } else {
          synced = estimateFallbackSnap();
        }
      }

      if (!unchanged && synced && !isEstSnap(synced)) {
        if (synced[QUOTA_CTX_KEY] || synced.groups?.length) {
          synced = getSpeedCard()?.mergeCarrySnap?.(synced, getPrevSnap(), quotaCtx, qBox, req.cid) || syncQuotaSnap(synced, true);
          storeGlobal(synced);
        }
        recordLastMetrics(req.cid, synced, req.inc, payload?.sig, payload?.transport);
      }

      if ((req.syncUi || unchanged) && synced && !isEstSnap(synced) && (synced.speed?.context || synced.groups?.length) && barsByAnchor.size) {
        const multiMain = isMultiMain();
        syncNav(multiMain);
        for (const inst of allInstances()) {
          if (!isConnected(inst.host) || inst.snap === synced) continue;
          const side = isSideNode(inst.host), multi = side || multiMain, liveCid = detectCid(inst.host, multi, inst);
          const matches = req.cid
            ? inst.cid === req.cid && liveCid === req.cid && (multi || !req.ne || req.ne === nav.nEp)
            : !side && !multiMain && !inst.cid && !req.side;
          if (matches) applySnapshot(inst, synced);
        }
      }
      finish(synced);
    }

    const bindResolveHook = () => {
      if (!W) return;
      metricsResolveHook ||= handleMetricsResolve;
      if (W.__agPrismMetricsResolve !== metricsResolveHook) W.__agPrismMetricsResolve = metricsResolveHook;
    };
    const clearWaitTimers = () => { waitTimer = clrT(waitTimer); retryExtTimer = clrT(retryExtTimer); };
    const clearSwitchTimer = () => { switchTimer = clrT(switchTimer); };
    const clearBurst = () => { burstGen += 1; burstTimer = clrT(burstTimer); burstIdx = 0; burstBaseCtx = null; burstCid = null; };
    const clearPoll = () => { pollTimer = clrT(pollTimer); };
    const clearCompactWatch = () => { if (compactWatchOff) compactWatchOff = cTry(compactWatchOff); pendingCompactAt = 0; wasBusy = false; };
    const clearQuotaRefresh = () => { quotaRefreshTimer1 = clrT(quotaRefreshTimer1); quotaRefreshTimer2 = clrT(quotaRefreshTimer2); };
    const isBlurred = () => isDocBlurred(D, winBlurred || bag.winBlur);

    function runQuotaRefresh() {
      if (isOff() || !D || !W || isBlurred()) return;
      lastQuotaRefreshAt = now();
      void refresh({ immediate: true, force: true, quotaRefresh: true });
    }
    function armQuotaRefresh() {
      if (isOff() || !D || !W) return;
      clearQuotaRefresh();
      const delayMs = mx(450, lastQuotaRefreshAt ? lastQuotaRefreshAt + 1200 - now() : 450);
      quotaRefreshTimer1 = later(() => { quotaRefreshTimer1 = null; runQuotaRefresh(); }, delayMs);
      quotaRefreshTimer2 = later(() => { quotaRefreshTimer2 = null; runQuotaRefresh(); }, mx(2200, delayMs + 1200));
    }

    function syncDocCfg(cfg, docEl = getDocEl()) {
      const hasOwn = (k) => cfg && Object.hasOwn(cfg, k);
      const readOpt = (k, attrKey) => (hasOwn(k) ? cfg[k] : gA(docEl, attrKey));
      const toCsv = (v) => (isArr(v) ? v.join(',') : String(v || '')).trim();
      let changed = false;

      let nextQm = readOpt('telemetryQuotaMode', QUOTA_MODE_ATTR);
      if (hasOwn('telemetryQuotaMode')) nextQm = nextQm === 'both' ? 'both' : 'compact';
      if ((nextQm === 'both' || nextQm === 'compact') && nextQm !== quotaMode) { quotaMode = nextQm; changed = true; }

      const rawMetrics = readOpt('telemetryMetrics', METRICS_ATTR);
      if (rawMetrics != null) {
        const nextMetrics = toCsv(rawMetrics);
        if (nextMetrics !== metricsSpec) { metricsSpec = nextMetrics; changed = true; }
      }
      const rawSpeedCard = readOpt('telemetrySpeedCard', SPEED_CARD_ATTR);
      if (rawSpeedCard != null) {
        const nextSc = rawSpeedCard === true || rawSpeedCard === '1';
        if (nextSc !== speedCardEnabled) {
          speedCardEnabled = nextSc; changed = true;
          if (!speedCardEnabled) for (const inst of allInstances()) if (inst.sD && !inst.sD.hidden) closeCard(inst, true);
        }
      }
      const rawOrder = readOpt('telemetryCardOrder', ORDER_ATTR);
      if (rawOrder != null) {
        const nextOrder = toCsv(rawOrder);
        if (nextOrder !== cardOrderSpec) { cardOrderSpec = nextOrder; changed = true; }
      }
      return changed;
    }

    function clearBlurListeners() {
      cTry(() => { blurEnvOff?.(); blurAttrObs?.disconnect?.(); });
      blurEnvOff = null; blurAttrObs = null; winBlurred = false; pollSuspended = false;
    }

    const hasBusy = (doc = D) => Boolean(getSpeedCard()?.hasBusyButton?.(doc, BUSY_BTN_SEL));
    const hasActiveActivity = () => getLiveInstances().some(isCardOpen) || hasBusy(D);
    const getPollIntervalMs = () => (isRemote() ? (hasActiveActivity() ? 15e3 : 2e4) : hasActiveActivity() ? 2800 : bag.pxMode ? 6e3 : 5e3);
    const resumePollIfNeeded = () => { if (barsByAnchor.size && !isOff() && !isBlurred()) schedulePoll(); };

    function checkPollAllowed(clearBurstOnStop) {
      if (!barsByAnchor.size || isOff()) { clearPoll(); if (clearBurstOnStop) clearBurst(); pollSuspended = false; return false; }
      if (isBlurred()) { pollSuspended = true; clearPoll(); if (clearBurstOnStop) clearBurst(); return false; }
      return true;
    }
    function schedulePoll() {
      clearPoll();
      if (!checkPollAllowed(false)) return;
      pollSuspended = false;
      pollTimer = later(() => {
        pollTimer = null;
        if (!checkPollAllowed(false)) return;
        void refresh({ poll: true }).finally(() => { if (pollTimer === null) resumePollIfNeeded(); });
      }, getPollIntervalMs());
    }
    function syncBlurState(allowRefresh) {
      if (!checkPollAllowed(true)) return;
      const wasSuspended = pollSuspended;
      pollSuspended = false;
      if (pollTimer === null) schedulePoll();
      if (wasSuspended && allowRefresh) void refresh();
    }

    function ensureBlurListeners() {
      if (!W || !D) return;
      blurEnvOff ||= subscribeEnvEvents(W, D, (kind, val) => {
        if (kind === 'wp') { syncAllHostSkins(); return; }
        winBlurred = kind === 'blur' ? true : kind === 'focus' ? false : Boolean(val) && winBlurred;
        if (kind === 'vis' && !val) winBlurred = false;
        syncBlurState(kind === 'focus' || (kind === 'vis' && !val));
      });
      if (!blurAttrObs && getDocEl()) {
        cTry(() => {
          blurAttrObs = subscribeMo('pulse-blur', getDocEl(), {
            childList: false, subtree: false, attributes: true,
            attributeFilter: [...['win-blur', 'theme', 'resizing', 'ignore-rm'].map((k) => AG + k), QUOTA_MODE_ATTR, METRICS_ATTR, SPEED_CARD_ATTR, ORDER_ATTR, 'data-ag-wp-live', 'data-ag-wp-tint'],
          }, () => {
            const docEl = getDocEl(), blurredAttr = gA(docEl, `${AG}win-blur`) === '1';
            if (!blurredAttr) winBlurred = false;
            syncBlurState(!blurredAttr);
            syncAllHostSkins();
            if (syncDocCfg(null, docEl)) { rePaintAll(true, false); retierAll(); }
          }, 'high');
        });
      }
    }

    function clearSeatListeners() {
      clearSwitchTimer(); clearQuotaRefresh(); healTimer = clrT(healTimer);
      cTry(() => { seatObserver?.disconnect?.(); popstateOff?.(); });
      seatObserver = null; popstateOff = null; clearAllTiers();
    }
    function purgeOrphanBars(doc = D) {
      const liveSet = new Set([...allInstances()].map((inst) => inst.host));
      for (const el of qsa(doc, `[${FA}="1"],#${PI},[${PA}]`) || []) if (!liveSet.has(el)) cTry(() => el.remove());
    }

    function hasExternalBar(bars, knownConv = false) {
      if (!W || !D || (!knownConv && !isConv(D, W))) return false;
      let sawDead = false;
      for (const bar of bars || findExtBars(D)) {
        if (!bar || gA(bar, FA) === '1' || !isConnected(bar) || gA(bar, HA) === '1') continue;
        if (usableExtBar(D, bar)) { extDetectedAt = 0; return true; }
        sawDead = true;
      }
      if (isFn(D.getElementById) && EXT_BAR_IDS.some((id) => usableExtBar(D, D.getElementById(id), true))) { extDetectedAt = 0; return true; }
      if ([[PROBE_TRIG_SEL, false], [EXT_CAPSULE_SEL, true]].some(([sel, allowBody]) => qAll(D, sel).some((el) => usableExtBar(D, el, allowBody)))) { extDetectedAt = 0; return true; }
      if (sawDead) return false;
      const sig = [W.__agPulseRuntimeOwner || '', ...EXT_WIN_GLOBALS.map((k) => Number(Boolean(W[k]))), Number(Boolean(W.__agPulseInlineInstalled) && !extGlobalHidden), Number(Boolean(W.agPulseHost && !W.agPulseHost.__prismFallback))].join('|');
      if (sig === EXT_EMPTY_SIG) { lastExtSig = ''; extDetectedAt = 0; return false; }
      if (sig !== lastExtSig) { lastExtSig = sig; extDetectedAt = now(); }
      extDetectedAt ||= now();
      return now() - extDetectedAt < EXT_GRACE_MS;
    }

    function setExtHidden(hide, disableExtGlobal = false) {
      if (hide && isOff()) return;
      const skin = getSkin();
      if (hide && disableExtGlobal && W) { W.__agPulseInlineInstalled = true; extGlobalHidden = true; }
      else if (!hide && extGlobalHidden) { extGlobalHidden = false; if (W && !W.__agPulseDispose) W.__agPulseInlineInstalled = false; }
      for (const bar of findExtBars(D)) {
        if (!bar || (hide ? gA(bar, FA) === '1' : gA(bar, HA) !== '1')) continue;
        if (skin?.syncExtBarHide) skin.syncExtBarHide(bar, hide);
        else if (!hide) rA(bar, HA);
      }
    }

    function ensureBridge() {
      if (!W) return;
      bindResolveHook();
      metricsApi ||= { __prismOwned: true, getMetrics: (inp) => requestShared(inp?.[CONV_ID_KEY] || '__bridge', inp, null, true), getLatestSnapshot: () => lastMainSnap };
      W.__agPrismMetricsBridge = metricsApi;
    }
    function ensureHostFallback() {
      if (!W) return;
      ensureBridge();
      if (!W.agPulseHost || !isFn(W.agPulseHost.getMetrics)) {
        W.agPulseHost = {
          __prismFallback: true,
          getMetrics: (inp) => requestShared(inp?.[CONV_ID_KEY] || '__host', inp, null, true),
          getLatestSnapshot: metricsApi.getLatestSnapshot,
          getPreferences: () => Promise.resolve({ language: resolveCurrentLang() }),
          setPreferences: (v) => Promise.resolve(v || {}),
          report: () => {},
        };
        hasFallbackHost = true;
      }
    }

    const clearHoverTimers = (inst) => { if (!inst) return; inst.hO = clrT(inst.hO); inst.hC = clrT(inst.hC); inst.hT = null; };
    function destroyInstance(inst, notifyBridge = true) {
      if (!inst) return;
      clearHoverTimers(inst); inst.pn = null; inst.hV = false;
      detachTierObserver(inst); sOpen(inst.host, 0);
      cTry(() => { if (inst.xD) inst.xD.hidden = true; if (inst.sD) inst.sD.hidden = true; if (notifyBridge) emitBridge({ event: 'dispose', host: inst.host }); });
      cTry(() => inst.host.remove());
      if (activeHostEl === inst.host) activeHostEl = null;
      barsByHost.delete(inst.host); barsByAnchor.delete(inst.anc);
    }
    function unmountFallback(keepBoot = false) {
      clearWaitTimers(); clearSwitchTimer(); clearBurst(); clearPoll(); clearCompactWatch(); clearBlurListeners();
      if (docClickOff) docClickOff = cTry(docClickOff);
      if (!keepBoot) {
        clearSeatListeners(); clrPend(W, bag);
        if (hasFallbackHost && W?.agPulseHost?.__prismFallback) delete W.agPulseHost;
        hasFallbackHost = false;
      }
      const hadBars = barsByAnchor.size > 0;
      for (const inst of [...allInstances()]) destroyInstance(inst, false);
      if (hadBars) emitBridge({ event: 'dispose' });
      purgeOrphanBars(); activeHostEl = null;
    }

    const syncNav = (multi = false) => {
      const prevEp = nav.nEp, prevHr = nav.lHr;
      const res = getSpeedCard()?.syncNavPending?.(nav, W, getMainViews(), D, multi) || { uC: false, cU: '', uU: false };
      const scopeChanged = Boolean(lastMainSnapScope && compatScope && !compatScope(resScopeKey?.(W, D, null), lastMainSnapScope));
      if ((prevHr && res.uC) || nav.nEp !== prevEp || scopeChanged) {
        if (lastMainSnap) setLastMainSnap(stripSnapSpeed(lastMainSnap));
        getLastMetrics().delete('');
        for (const inst of getMainViews()) if (inst.snap && (scopeChanged || !inst.cid)) { inst.snap = scopeChanged ? null : stripSnapSpeed(inst.snap); inst.pAt = 0; }
      }
      return res;
    };
    const detectCid = (node, multi = false, inst = null) => (resolveTelemetryScope ? resolveTelemetryScope(node, W, D, nav, multi, getSideHelper(), inst?.cid || null, Boolean(getOwnSnap(inst)), getLastMetrics(), lastMainSnap).cid : resolveHostCidStable(node, W, D, nav, multi, getSideHelper(), inst?.cid || null, Boolean(getOwnSnap(inst)), isSideNode(node)));
    const estimateFallbackSnap = (node = null, cid = '') => estimateSnap(W, D, localEstCache, node, cid);
    const getFallbackSnap = (cid, scopeNode) => (resScopedFb ? resScopedFb(getScope(scopeNode), cid, { win: W, snapByCid, mainSnap: getCurrentMainSnap(), multiMain: isMultiMain(), estFn: estimateFallbackSnap, scopeNode }) : ((cid && snapByCid.get(cid)) || (!cid && !isSideNode(scopeNode) && getCurrentMainSnap()) || (isSideNode(scopeNode) && !cid ? null : estimateFallbackSnap(scopeNode, cid))));

    function switchInstanceCid(inst, nextCid) {
      inst.cid = nextCid; inst.rG += 1;
      const cached = nextCid ? getCachedSnap(nextCid) : null;
      if (cached) { applySnapshot(inst, cached); return; }
      inst.snap = null; inst.snapCid = null; inst.pAt = 0;
      applySnapshot(inst, null, 1);
    }
    const requestShared = (key, inp, scopeNode, syncUi = false) => fetchMetricShared(W, bag, key, inp, scopeNode, {
      bindHook: bindResolveHook, fb: getFallbackSnap, est: estimateFallbackSnap, isCold: isColdCid, instN: barsByAnchor.size, syncUi, side: isSideNode(scopeNode),
    });

    const resolveCurrentLang = () => { const attrLang = gA(getDocEl(), `${AG}lang`); return normLang(attrLang && attrLang !== 'auto' ? attrLang : explicitLang, W); };
    const getLabelsMap = () => { const dict = getSkin()?.FB_I18N; return dict?.[resolveCurrentLang()] || dict?.en || {}; };
    const syncBarLabels = (sr) => getSkin()?.applyFbLabels?.(sr, getLabelsMap());
    const getOwnSnap = (inst) => {
      if (!inst || inst.snapCid !== inst.cid || !inst.snap) return null;
      return !inst.snap.scopeKey || !compatScope || compatScope(resScopeKey?.(W, D, null), inst.snap.scopeKey) ? inst.snap : null;
    };
    const findSnapForInstance = (inst) => getOwnSnap(inst) || (inst?.cid ? snapByCid.get(inst.cid) || null : resScopedFb ? resScopedFb(getScope(inst?.host), null, { win: W, snapByCid, mainSnap: getCurrentMainSnap(), multiMain: isMultiMain() }) : (isSideNode(inst?.host) || isMultiMain() ? null : getCurrentMainSnap()));

    function applyMetricsVisibility(inst, mSetArg, show5h, showWeek) {
      const host = inst.host, mSet = mSetArg === undefined ? parseMetrics(metricsSpec) : mSetArg;
      const hasMet = (k) => Boolean(mSet?.has(k)), showTokens = hasMet('tokens'), showCache = !mSet || hasMet('cache');
      if (inst.sC) inst.sC.hidden = !(!mSet || hasMet('speed'));
      if (inst.tC) inst.tC.hidden = !hasMet('ttft');
      if (inst.cC) inst.cC.hidden = !showCache && !showTokens;
      if (inst.xC) inst.xC.hidden = !(!mSet || hasMet('context'));
      toggleAttr(host, 'data-show-speed', hasMet('speed'));
      toggleAttr(host, 'data-show-tok', showTokens);
      toggleAttr(host, 'data-hide-cache', Boolean(mSet && !showCache));
      if (show5h !== undefined) toggleAttr(host, 'data-no-q', !show5h && !showWeek);
    }

    function syncSpeedCardForInst(inst, snap) {
      const helper = speedCardEnabled && inst?.sD ? getSpeedCard() : null;
      if (!helper) return;
      const labels = { ...getLabelsMap(), lang: resolveCurrentLang() };
      cTry(() => { helper.ensureSpeedCardRows?.(D, inst.sD, labels); if (snap) helper.syncSpeedCard?.(inst.sr, snap, labels, { doc: D }); });
    }
    function rePaintAll(emitEvent, updateLabels) {
      for (const inst of allInstances()) {
        if (updateLabels) syncBarLabels(inst.sr);
        const snap = findSnapForInstance(inst);
        if (snap) applySnapshot(inst, snap); else applyMetricsVisibility(inst);
        if (emitEvent) emitBridge({ event: 'render', data: snap || (!isSideNode(inst.host) ? lastMainSnap : null), host: inst.host });
      }
    }

    function applySnapshot(inst, snapArg, clearMode = 0) {
      if (!inst?.sr || !inst.host) return;
      if (!clearMode && (!snapArg || !isValidForCid(inst.cid, snapArg, getOwnSnap(inst), inst.host))) return;
      const str = getLabelsMap(), isLe = !clearMode && isEstSnap(snapArg), cachedGroups = qBox.q?.gs;
      let snap = snapArg;
      if (clearMode) {
        snap = { groups: cachedGroups || [] };
      } else {
        snap = syncQuotaSnap(snapArg, false);
        inst.pAt = now(); inst.snap = snap; inst.snapCid = inst.cid;
        if (inst.cid) putCachedSnap(inst.cid, snap);
        const side = isSideNode(inst.host), active = getActiveInstance();
        if (!side) {
          if (inst.cid) { bag.mainCidByHost.set(inst.host, inst.cid); bag.lastMainCid = inst.cid; }
          if (!lastMainSnap || !active || active === inst || (isSideNode(active.host) && !isMultiMain())) setLastMainSnap(snap);
        }
      }
      if (isLe && cachedGroups?.length) inst.lG = cachedGroups;
      const mSet = parseMetrics(metricsSpec);
      const qRes = getSkin()?.paintFallbackDom?.(inst, snap, clearMode, { win: W, str, mSet, qm: quotaMode, isLe, cardOpen: isCardOpen(inst) });
      applyMetricsVisibility(inst, mSet, qRes?.s5 ?? false, qRes?.sW ?? false);
      syncSpeedCardForInst(inst, clearMode ? null : snap);
      if (!clearMode) emitBridge({ event: 'render', data: snap, host: inst.host, [CONV_ID_KEY]: inst.cid });
    }

    const resolveTargetCard = (inst, chip) => {
      const kind = gA(chip, 'data-card') || (chip === inst.sC ? 'speed' : chip === inst.tC ? 'ttft' : '');
      return getSpeedCard()?.resolveChipTargetCard?.(kind, speedCardEnabled, inst.sD, inst.xD) || inst.xD;
    };
    const getAllChips = (inst) => [inst.fC, inst.wC, inst.sC, inst.tC, inst.cC, inst.xC].filter(Boolean);
    const clearQuotaTitles = (inst) => { inst.nT = true; rA(inst.fC, 'title'); rA(inst.wC, 'title'); };

    function resetPopovers(inst, clearFit = false) {
      const skin = clearFit ? getSkin() : null;
      for (const card of [inst.xD, inst.sD]) { if (card) { card.hidden = true; skin?.clearCardFit?.(card); } }
      for (const chip of getAllChips(inst)) sA(chip, ARIA_EXPANDED, 'false');
      sOpen(inst.host, 0);
    }
    function closeCard(inst, notify = false) {
      if (!inst) return false;
      clearHoverTimers(inst); inst.pn = null; inst.hV = false;
      if (!isCardOpen(inst)) return false;
      resetPopovers(inst, true);
      if (notify) emitBridge({ event: 'card', host: inst.host, open: false });
      if (pollTimer !== null) schedulePoll();
      return true;
    }
    function openCard(inst, cardArg, triggerChip, pinned) {
      if (!inst || !cardArg) return;
      const card = cardArg === inst.sD && !speedCardEnabled ? inst.xD : cardArg;
      clearHoverTimers(inst); activeHostEl = inst.host; clearQuotaTitles(inst);
      for (const other of allInstances()) if (other !== inst) closeCard(other, false);
      resetPopovers(inst, false);
      if (card === inst.sD && speedCardEnabled) syncSpeedCardForInst(inst, getOwnSnap(inst));
      card.hidden = false; sOpen(inst.host, 1);
      if (triggerChip) sA(triggerChip, ARIA_EXPANDED, 'true');
      inst.pn = pinned ? card : null; inst.hV = !pinned;
      void refreshInstance(inst);
      emitBridge({ event: 'card', host: inst.host, open: true, [CONV_ID_KEY]: inst.cid, data: getOwnSnap(inst) });
      const raf = W?.requestAnimationFrame, runFit = () => fitCardPopup(inst, card);
      if (isFn(raf)) raf(runFit); else { runFit(); later(runFit, 0); }
      if (pollTimer !== null) schedulePoll();
    }

    function ensureDocClick() {
      if (docClickOff || !D || !isFn(D.addEventListener)) return;
      docClickOff = on(D, 'click', (ev) => {
        const target = ev?.target;
        for (const inst of allInstances()) if (target !== inst.host && !inst.host.contains?.(target)) closeCard(inst, true);
        if (cl(target, '[data-side-panel-strip]') && !checkSwitch() && switchTimer === null) {
          switchTimer = later(() => { switchTimer = null; if (!isOff()) checkSwitch(); }, 60);
        }
      });
    }

    const isStaleResult = (inst, reqCid, reqGen, navEpoch) =>
      barsByAnchor.get(inst.anc) !== inst || !isConnected(inst.host) || reqGen !== inst.rG ||
      (navEpoch !== undefined && navEpoch !== nav.nEp) || inst.cid !== reqCid || detectCid(inst.host, isMultiLayoutFor(inst.host), inst) !== reqCid;
    const applyIfFresh = (inst, snap) => { if (!(snap && snap === inst.snap && inst.pAt && now() - inst.pAt < 3e4)) applySnapshot(inst, snap); };

    async function refreshInstance(inst) {
      if (!inst || !D || !isConnected(inst.host) || isOff()) return null;
      const multiMain = isMultiMain();
      syncNav(multiMain);
      const navEpoch = nav.nEp, cid = detectCid(inst.host, isSideNode(inst.host) || multiMain, inst);
      if (cid !== inst.cid) { inst.cid = cid; inst.rG += 1; }
      const reqGen = inst.rG;
      const snap = await requestShared(cid || `__inst_${reqGen}`, { [CONV_ID_KEY]: cid, force: false, [INCLUDE_CONVS_KEY]: isCardOpen(inst) }, inst.host);
      if (!isStaleResult(inst, cid, reqGen, navEpoch)) applyIfFresh(inst, snap);
      return snap;
    }

    function createBarInstance(anc) {
      const dom = (hasSkin(W) ? getSkin() : null)?.createFallbackDom?.(D, HOST_ATTRS, getLabelsMap());
      if (!dom?.host || !dom.sr || !(dom.sr.children || dom.sr.childNodes)?.length) return null;
      const { host, fC, wC, xD, sD } = dom;
      const inst = { ...makeTierState(anc, host), ...dom, pn: null, hV: false, hO: null, hC: null, hT: null, nT: false, cid: null, snap: null, lG: null, rG: 0 };

      const onEnter = (chip) => {
        if (chip === fC || chip === wC) clearQuotaTitles(inst);
        inst.hC = clrT(inst.hC);
        const card = resolveTargetCard(inst, chip);
        if (!card || inst.pn || !card.hidden || isOff() || (inst.hO !== null && inst.hT === card)) return;
        inst.hO = clrT(inst.hO); inst.hT = card;
        inst.hO = later(() => {
          inst.hO = null; inst.hT = null;
          const targetCard = resolveTargetCard(inst, chip);
          if (targetCard && !isOff() && isConnected(inst.host) && !inst.pn && targetCard.hidden) openCard(inst, targetCard, chip, false);
        }, HOVER_OPEN_MS);
      };
      const onLeave = (ev, el) => {
        const rel = ev?.relatedTarget;
        if (rel && (rel === host || isInsideNode(el, rel) || isInsideNode(xD?.hidden ? null : xD, rel) || isInsideNode(sD?.hidden ? null : sD, rel))) return;
        inst.hO = clrT(inst.hO); inst.hT = null;
        if (!inst.pn && inst.hV && isCardOpen(inst) && inst.hC === null) {
          inst.hC = later(() => { inst.hC = null; if (!inst.pn && inst.hV && isCardOpen(inst)) closeCard(inst, true); }, HOVER_CLOSE_MS);
        }
      };

      const enterEvs = ['pointerenter', 'mouseenter'], leaveEvs = ['pointerleave', 'mouseleave'];
      for (const evName of ['pointerdown', 'focusin']) on(host, evName, () => { activeHostEl = host; });
      for (const chip of getAllChips(inst)) {
        listenMany(chip, enterEvs, () => onEnter(chip));
        listenMany(chip, leaveEvs, (ev) => onLeave(ev, chip));
        on(chip, 'click', (ev) => {
          ev?.stopPropagation?.();
          const card = resolveTargetCard(inst, chip);
          if (card && !card.hidden && inst.pn === card) closeCard(inst, true); else openCard(inst, card, chip, true);
        });
      }
      for (const card of [xD, sD]) {
        if (!card) continue;
        listenMany(card, enterEvs, () => { inst.hC = clrT(inst.hC); });
        listenMany(card, leaveEvs, (ev) => onLeave(ev, card));
        on(card, 'pointerdown', () => { if (inst.hV && !card.hidden) { clearHoverTimers(inst); inst.pn = card; inst.hV = false; } });
        on(card, 'click', () => later(() => fitCardPopup(inst, card), 0));
      }

      safeInsertBar(anc, host); barsByAnchor.set(anc, inst); barsByHost.set(host, inst);
      syncHostSkin(host); applyMetricsVisibility(inst); attachTierObserver(inst);
      const initCid = detectCid(host, isMultiLayoutFor(host), inst);
      let cachedInit = null;
      if (initCid) { inst.cid = initCid; cachedInit = getCachedSnap(initCid); }
      if (cachedInit || qBox.q?.gs?.length) applySnapshot(inst, cachedInit, !cachedInit);
      return inst;
    }

    function reconcileBars() {
      if (!D || !W) return { mounted: false, added: [], reseated: [] };
      const anchors = findAnchors(D, W, true), anchorSet = new Set(anchors), added = [], reseated = [];
      for (const [anc, inst] of [...barsByAnchor]) if (!anchorSet.has(anc) || !isConnected(anc)) destroyInstance(inst, true);
      for (const anc of anchors) {
        const existing = barsByAnchor.get(anc);
        if (existing) {
          if (!isConnected(existing.host) || existing.host.parentElement !== anc) {
            cTry(() => { safeInsertBar(anc, existing.host); reseated.push(existing); });
          }
          attachTierObserver(existing);
        } else {
          const created = createBarInstance(anc);
          if (created) added.push(created);
        }
      }
      syncPrimaryId(); purgeOrphanBars();
      if (barsByAnchor.size) { clearExtTiers(); ensureDocClick(); enableCompactWatch(); yielded = false; }
      else { if (docClickOff) docClickOff = cTry(docClickOff); clearCompactWatch(); clearBurst(); clearPoll(); }
      for (const inst of [...added, ...reseated]) emitBridge({ event: 'mount', host: inst.host });
      return { mounted: barsByAnchor.size > 0, added, reseated };
    }

    function anchorsChanged() {
      const anchors = findAnchors(D, W, true);
      if (anchors.length !== barsByAnchor.size) return true;
      return anchors.some((anc) => { const inst = barsByAnchor.get(anc); return !inst || !isConnected(inst.host) || inst.host.parentElement !== anc; });
    }

    function armCompactBurst(scopeNode = null, cidHint = null, delays = null) {
      if (isOff() || isBlurred() || !barsByAnchor.size) return false;
      const inst = (scopeNode && barsByHost.get(getBarForView(scopeNode))) || getActiveInstance();
      const cid = (isStr(cidHint) && GRE.test(cidHint) ? cidHint : null) || detectCid(scopeNode || inst?.host, isMultiLayoutFor(scopeNode || inst?.host), inst) || inst?.cid || null;
      const seq = delays?.length ? delays : BURST_DELAYS;
      clearBurst();
      const gen = burstGen;
      burstCid = cid;
      const burstMainCtx = !isSideNode(scopeNode || inst?.host) && !lastMainSnap?.speed?.[CONV_ID_KEY] ? getCurrentMainSnap()?.speed?.context : null;
      burstBaseCtx = getSpeedCard()?.readCtxState?.(inst?.snap?.speed?.context || (cid && snapByCid.get(cid)?.speed?.context) || burstMainCtx) || null;
      const tick = () => {
        if (gen !== burstGen) return;
        burstTimer = null;
        if (isOff() || isBlurred() || !barsByAnchor.size) { clearBurst(); return; }
        const targetCid = burstCid;
        void refresh({ immediate: true, freshContext: true, cascadeId: targetCid }).then((snap) => {
          if (gen !== burstGen || burstCid !== targetCid) return;
          if (getSpeedCard()?.isCompactDrop?.(burstBaseCtx, snap) || burstIdx >= seq.length) clearBurst();
          else burstTimer = later(tick, seq[burstIdx++]);
        }).catch(() => { if (gen === burstGen) clearBurst(); });
      };
      burstTimer = later(tick, seq[burstIdx++]);
      return true;
    }

    function enableCompactWatch() {
      if (compactWatchOff || !D || isOff()) return;
      wasBusy = hasBusy();
      const hasPendingCompact = () => Boolean(pendingCompactAt && now() - pendingCompactAt < 4e3);
      const readInput = (node) => getSpeedCard()?.readInputText?.(node, IB_S) || '';
      const offs = [
        on(D, 'keydown', (ev) => {
          if (isOff() || ev?.key !== 'Enter' || ev.shiftKey || ev.ctrlKey || ev.altKey || ev.metaKey || ev.isComposing) return;
          if (!cl(ev.target, `${IB_S},[contenteditable="true"],textarea`)) return;
          const text = readInput(ev.target);
          if (COMPACT_CMD_RE.test(text) || (hasPendingCompact() && (!text || COMPACT_CMD_RE.test(text)))) { pendingCompactAt = 0; armCompactBurst(ev.target); }
        }, true),
        on(D, 'click', (ev) => {
          if (isOff()) return;
          const target = ev?.target, opt = target?.closest?.(SLASH_OPT_SEL);
          if (opt && /^\s*\/?compact(?:\s|$)/i.test(String(opt.textContent || ''))) { pendingCompactAt = now(); armCompactBurst(target, null, [700, 1100, 1500, 2000]); return; }
          const sendBtn = target?.closest?.(SEND_BTN_SEL);
          if (sendBtn && (COMPACT_CMD_RE.test(readInput(sendBtn)) || hasPendingCompact())) { pendingCompactAt = 0; armCompactBurst(sendBtn); }
        }, true),
        on(W, 'ag-prism:compact', (ev) => { if (!isOff()) armCompactBurst(null, ev?.detail?.conversationId || null, ev?.detail?.delays || null); }),
      ];
      compactWatchOff = () => offs.forEach(cTry);
    }

    function scheduleSwitchRefresh(targetCid) {
      clearPoll(); clearSwitchTimer(); clearBurst();
      switchTimer = later(() => {
        switchTimer = null;
        if (!isOff() && barsByAnchor.size) void refresh({ immediate: true, cascadeId: targetCid }).finally(resumePollIfNeeded);
      }, SWITCH_REFRESH_MS);
    }
    function stepBarCid(inst, multiMain, navState, forceRefresh, hintCid) {
      const side = isSideNode(inst.host), multi = side || multiMain;
      const nextCid = hintCid ? (!side ? hintCid : detectCid(inst.host, multi, inst)) : (!multi && (forceRefresh || navState.uU) && navState.cU ? navState.cU : detectCid(inst.host, multi, inst));
      const changed = nextCid !== inst.cid;
      if (changed) switchInstanceCid(inst, nextCid);
      else if (forceRefresh) inst.rG += 1;
      return changed;
    }
    function checkSwitch(forceRefresh = false) {
      const multiMain = isMultiMain(), navState = syncNav(multiMain);
      if (!barsByAnchor.size) return false;
      let switched = false, targetCid = null;
      for (const inst of getLiveInstances()) {
        if (stepBarCid(inst, multiMain, navState, forceRefresh, null) || (forceRefresh && navState.uC)) { switched = true; targetCid = inst.cid; }
      }
      if (switched) scheduleSwitchRefresh(targetCid);
      return switched;
    }

    const setYieldState = (val, unmount) => { yielded = val; if (unmount || barsByAnchor.size) unmountFallback(true); };
    const clearHomeMode = (disableExt, unmount) => { setYieldState(false, unmount); setExtHidden(mode === 'on', disableExt); };
    const doYield = (unmount = true) => { setYieldState(true, unmount); ensureTierObservers(); };
    function handleExtMode(unmount = true) {
      if (mode === 'on') { setExtHidden(true, true); return false; }
      setExtHidden(false, false);
      if (hasExternalBar(null, true)) { doYield(unmount); return true; }
      return false;
    }

    function ensureSeatObserver() {
      syncDoc();
      if (!W || !D || isOff()) return;
      syncRouteState();
      const runHeal = () => {
        healTimer = null; lastHealAt = now();
        if (isOff() || !D || !W) return;
        if (!isConv(D, W)) { clearHomeMode(false, false); return; }
        if (handleExtMode(false)) return;
        if (barsByAnchor.size) {
          const rec = reconcileBars(), sw = checkSwitch();
          if (rec.added.length && !sw) void refresh(); else ensureTierObservers();
        } else if ((mode === 'on' || waitTimer === null) && findAnchors(D, W, true, true).length) {
          mountFallback();
        }
      };
      const scheduleHeal = (fast = false) => { if (!isOff() && healTimer === null) healTimer = later(runHeal, fast || now() - lastHealAt >= 180 ? 45 : 180); };

      if (!seatObserver && (D.body || getDocEl())) {
        seatObserver = subscribeMo('pulse-seat', D.body || getDocEl(), { childList: true, subtree: true, attributes: true, attributeFilter: AF }, (recs) => {
          if (isOff()) return;
          let hasMaxAttr = false;
          if (isArr(recs) && recs.length) {
            const allIgnored = (list) => !list || [...list].every(ignNd);
            let relevant = false;
            for (const rec of recs) {
              if (rec?.type === 'attributes' && AF.includes(rec.attributeName)) {
                relevant = true; hasMaxAttr = rec.attributeName === 'data-side-panel-maximized' || rec.attributeName === 'data-mode'; break;
              }
              const hasNodes = (rec?.addedNodes?.length || 0) + (rec?.removedNodes?.length || 0);
              if (!ignNd(rec?.target) && !(hasNodes && allIgnored(rec.addedNodes) && allIgnored(rec.removedNodes))) { relevant = true; break; }
            }
            if (!relevant) return;
          }
          const inConv = isConv(D, W);
          let cachedExtBars = null;
          const getExtBars = () => (cachedExtBars ||= findExtBars(D)), isVisibleExt = (b) => b && gA(b, HA) !== '1';
          if (!inConv) {
            if (barsByAnchor.size || getExtBars().some(mode === 'auto' ? (b) => b && gA(b, HA) === '1' : isVisibleExt)) scheduleHeal(true);
            return;
          }
          if (barsByAnchor.size) {
            if (mode === 'auto' && hasExternalBar(getExtBars(), true)) { scheduleHeal(true); return; }
            const nowBusy = hasBusy(), sw = checkSwitch();
            if (wasBusy && !nowBusy) armCompactBurst(null, null, [180, 650, 1100]);
            wasBusy = nowBusy;
            if (hasMaxAttr || anchorsChanged()) { scheduleHeal(sw || hasMaxAttr); return; }
            if (sw) return;
          } else if (waitTimer === null && !hasExternalBar(getExtBars(), true) && findAnchors(D, W, true, true).length) {
            scheduleHeal(true); return;
          }
          if (healTimer !== null) return;
          for (const anc of extTiersByAnchor.keys()) if (!isConnected(anc)) { scheduleHeal(false); return; }
          if (mode === 'on' && getExtBars().some((b) => isVisibleExt(b) && gA(b, FA) !== '1')) scheduleHeal(false);
        }, 'low');
      }
      if (!popstateOff) {
        const onRoute = () => {
          if (isOff() || !D || !W) return;
          if (!isConv(D, W) || !barsByAnchor.size) scheduleHeal(true);
          else { checkSwitch(true); if (anchorsChanged()) scheduleHeal(true); }
        };
        const offs = [
          isFn(W.addEventListener) && listenMany(W, ['popstate', 'hashchange'], onRoute),
          getSkin()?.hookHistory?.(W, onRoute),
          isFn(D.addEventListener) && on(D, 'click', (ev) => { const t = ev?.target; if (!isOff() && cl(t?.closest ? t : t?.parentElement, HOLIDAY_QUOTA_SEL)) armQuotaRefresh(); }, true),
        ].filter(Boolean);
        if (offs.length) popstateOff = () => offs.forEach(cTry);
      }
    }

    const hasQuotaGroups = (snap) => Boolean(isArr(snap?.groups) && snap.groups.some((g) => g && isObj(g) && (g.windows?.['5h'] || g.windows?.weekly || g.fiveHour || g.weekly || g.available !== false)));
    const clearHomeQuota = () => { homeQuotaGen += 1; homeQuotaTimer = clrT(homeQuotaTimer); homeQuotaIdx = 0; homeQuotaRunning = false; };

    async function homeFetch(opts) {
      if (isOff() || !W || !D || isStaleController() || isConv(D, W)) { clearHomeQuota(); return null; }
      if (homeQuotaRunning && !opts?.force) return lastMainSnap;
      const gen = homeQuotaGen, retry = opts?.retry !== false, bypass = Boolean(opts?.force || opts?.quotaRefresh || (retry && homeQuotaIdx > 0));
      homeQuotaRunning = true;
      let snap = null;
      try { snap = await requestShared('__home_quota', { force: Boolean(opts?.force), quotaRefresh: bypass, [INCLUDE_CONVS_KEY]: false }, null, false); } catch {} finally { if (gen === homeQuotaGen) homeQuotaRunning = false; }
      if (gen !== homeQuotaGen || isOff() || isConv(D, W)) return lastMainSnap;
      if (snap && !isEstSnap(snap) && hasQuotaGroups(snap)) {
        setLastMainSnap(snap); recordLastMetrics(null, snap, false, snap.sig, snap.transport);
        emitBridge({ event: 'render', data: snap, host: null }); clearHomeQuota(); return snap;
      }
      if (retry && homeQuotaIdx < HOME_QUOTA_DELAYS.length && homeQuotaTimer === null) {
        homeQuotaTimer = later(() => { homeQuotaTimer = null; if (gen === homeQuotaGen && !isOff() && !isConv(D, W)) void homeFetch({ retry: true, quotaRefresh: true }); }, HOME_QUOTA_DELAYS[homeQuotaIdx++]);
      }
      return snap || lastMainSnap;
    }

    function syncRouteState(force = false, sc = getSpeedCard()) {
      if ((force || !nav.lHr) && sc?.routeKey) nav.lHr = sc.routeKey(W);
      if ((force || !nav.lUC) && sc?.extractUrlCid) nav.lUC = sc.extractUrlCid(W) || '';
    }
    function isStaleController() {
      if (!envOpts && W?.__agPrismTelemetry && W.__agPrismTelemetry !== api) { unmountFallback(); return true; }
      return false;
    }

    async function refresh(opts) {
      syncDoc();
      if (isStaleController()) return null;
      if (!isConv(D, W)) {
        clearHomeMode(false, true);
        if (isOff()) { clearHomeQuota(); return null; }
        ensureHostFallback();
        return homeFetch({ force: Boolean(opts?.force), quotaRefresh: Boolean(opts?.quotaRefresh), retry: !opts?.noRetry });
      }
      clearHomeQuota();
      if (handleExtMode(true)) return null;
      if (!isOff() && (barsByAnchor.size || ((mode === 'on' || !hasExternalBar(null, true)) && waitTimer === null && findAnchors(D, W, true, true).length))) reconcileBars();
      if (!barsByAnchor.size) return null;
      if (opts?.immediate) clearSwitchTimer();
      ensureTierObservers();

      const live = getLiveInstances();
      if (!live.length) return null;
      wasBusy = hasBusy();

      const multiMain = isMultiMain(), navState = syncNav(multiMain), navEpoch = nav.nEp;
      const forceFlag = Boolean(opts?.force), freshCtx = Boolean(opts?.freshContext), quotaRef = Boolean(opts?.quotaRefresh), isPoll = Boolean(opts?.poll);
      const hintCid = !multiMain && isStr(opts?.cascadeId) && GRE.test(opts.cascadeId) ? opts.cascadeId : null;
      const reqByKey = new Map(), plan = [];
      for (let i = 0; i < live.length; i++) {
        const inst = live[i], cardOpen = isCardOpen(inst);
        stepBarCid(inst, multiMain, navState, freshCtx, hintCid);
        const key = inst.cid || `__pane_${i}`;
        plan.push({ inst, reqCid: inst.cid, reqGen: inst.rG, navEpoch, key });
        if (!reqByKey.has(key)) {
          const maxAgeMs = isPoll && !forceFlag && !freshCtx && !quotaRef ? (isRemote() ? (cardOpen || wasBusy ? 14e3 : 18e3) : cardOpen || wasBusy ? 2400 : bag.pxMode ? 5500 : 4500) : 0;
          reqByKey.set(key, requestShared(key, { [CONV_ID_KEY]: inst.cid, force: forceFlag, ...(quotaRef && { quotaRefresh: true }), [INCLUDE_CONVS_KEY]: cardOpen, ...(freshCtx && { freshContext: true }), ...(maxAgeMs ? { maxAgeMs } : {}) }, inst.host));
        }
      }
      const snaps = new Map(await Promise.all([...reqByKey].map(async ([k, p]) => [k, await p])));
      let activeSnap = null;
      const activeInst = getActiveInstance();
      for (let i = 0; i < plan.length; i++) {
        const { inst, reqCid, reqGen, navEpoch: reqEp, key } = plan[i], snap = snaps.get(key) || null;
        if (isStaleResult(inst, reqCid, reqGen, reqEp)) continue;
        applyIfFresh(inst, snap);
        if (inst === activeInst || (!activeInst && i === 0)) activeSnap = snap;
      }
      return activeSnap ?? lastMainSnap;
    }

    function mountFallback() {
      syncDoc();
      if (!W || !D || (typeof D.attachShadow === 'undefined' && !isFn(D.createElement)) || isStaleController()) return false;
      if (isOff() || !hasSkin(W)) { if (!hasSkin(W)) unmountFallback(); return false; }
      if (!isConv(D, W)) { clearHomeMode(false, true); ensureSeatObserver(); return false; }
      clearHomeQuota();
      if (mode === 'on') setExtHidden(true, true);
      else if (hasExternalBar(null, true)) { yielded = true; unmountFallback(true); ensureSeatObserver(); return false; }
      const rec = reconcileBars();
      ensureSeatObserver();
      if (!rec.mounted) return false;
      ensureHostFallback(); ensureTierObservers(); ensureBlurListeners(); syncRouteState(true);
      if (rec.added.length || pollTimer === null) { void refresh(); schedulePoll(); }
      return true;
    }

    const getBars = () => getLiveInstances().map((inst) => inst.host);
    function getBarForView(node) {
      if (!node || !D) return null;
      const direct = barsByHost.get(node);
      if (direct && isConnected(direct.host)) return direct.host;
      const scopeSel = `${CV_S},${SIDE_Q_SEL},${IB_S},${SIDE_PANEL_BODY_SEL},.agy-composer-footer`;
      const container = node.matches?.(scopeSel) ? node : cl(node, scopeSel);
      if (!container) return null;
      const hit = getLiveInstances().find((inst) => container === inst.anc || container.contains?.(inst.anc) || inst.anc.contains?.(container));
      if (hit) return hit.host;
      const extBar = qs(container, `#${BI},[data-ag-pulse-bar="true"]`);
      return extBar && usableExtBar(D, extBar) ? extBar : null;
    }
    function setActiveBar(target) {
      if (!target) { activeHostEl = null; return null; }
      const host = barsByHost.has(target) ? target : getBarForView(target);
      if (!host || !isConnected(host)) return null;
      const inst = barsByHost.get(host);
      activeHostEl = host;
      emitBridge({ event: 'focus', host, [CONV_ID_KEY]: inst?.cid, data: getOwnSnap(inst) });
      return host;
    }
    function getSnapshotForBar(barOrCid) {
      if (!barOrCid) return getActiveInstance()?.snap || lastMainSnap;
      if (isStr(barOrCid)) return snapByCid.get(barOrCid) || (lastMainSnap && isValidForCid(barOrCid, lastMainSnap, null) && lastMainSnap.speed?.[CONV_ID_KEY] === barOrCid ? lastMainSnap : null);
      return findSnapForInstance(barsByHost.get(barOrCid) || barsByHost.get(getBarForView(barOrCid)));
    }
    function getState() {
      const count = getLiveInstances().length, mountedFallback = count > 0 && hasSkin(W), blurred = isBlurred(), hasExt = hasExternalBar();
      if (mountedFallback && blurred && pollTimer !== null) { pollSuspended = true; clearPoll(); }
      return {
        mode, quotaMode, telemetryMetrics: metricsSpec, telemetrySpeedCard: speedCardEnabled, telemetryCardOrder: cardOrderSpec,
        mountedFallback, mountedCount: count, waitingForExternal: waitTimer !== null, yieldedToExternal: Boolean(mode === 'auto' && (yielded || hasExt)),
        hasExternal: hasExt, pollSuspended: Boolean(mountedFallback && (pollSuspended || blurred)), pollIntervalMs: mountedFallback && pollTimer !== null ? getPollIntervalMs() : 0,
      };
    }
    function onWaitExternalDone() {
      waitTimer = null;
      if (mode !== 'auto') return;
      if (!isConv(D, W)) { clearHomeMode(false, true); return; }
      if (hasExternalBar()) { doYield(); ensureHostFallback(); return; }
      mountFallback();
    }

    function sync(cfg) {
      syncDoc();
      if (cfg && isStr(cfg.language) && cfg.language) explicitLang = cfg.language.trim().toLowerCase() === 'auto' ? '' : normLang(cfg.language, W);
      const prevQm = quotaMode, prevMetrics = metricsSpec, prevOrder = cardOrderSpec;
      syncDocCfg(cfg);
      const rawMode = cfg?.telemetryModule;
      mode = rawMode === 'on' || rawMode === 'off' ? rawMode : 'auto';
      if (barsByAnchor.size && !isOff()) rePaintAll(cardOrderSpec !== prevOrder, true);
      if ((quotaMode !== prevQm || metricsSpec !== prevMetrics) && !isOff() && (barsByAnchor.size || extTiersByAnchor.size)) retierAll();

      if (isOff()) {
        yielded = false; clearHomeQuota(); unmountFallback(); setExtHidden(false);
      } else {
        ensureBridge(); ensureSeatObserver();
        if (!isConv(D, W)) {
          clearHomeMode(false, true); ensureHostFallback();
          if (!hasQuotaGroups(lastMainSnap) && !homeQuotaRunning && homeQuotaTimer === null) void homeFetch({ retry: true });
        } else {
          clearHomeQuota();
          if (mode === 'on') {
            yielded = false; clearWaitTimers();
            if (hasSkin(W)) { setExtHidden(true, true); ensureHostFallback(); mountFallback(); }
            else { unmountFallback(); setExtHidden(false); }
          } else {
            setExtHidden(false);
            if (hasExternalBar()) {
              doYield(); ensureHostFallback();
              if (extDetectedAt > 0 && retryExtTimer === null) {
                retryExtTimer = later(() => { retryExtTimer = null; if (!isOff() && !hasExternalBar()) mountFallback(); }, EXT_GRACE_MS + 60);
              }
            } else {
              if (barsByAnchor.size) reconcileBars();
              if (!barsByAnchor.size) {
                if (findExtBars(D).some((b) => b && gA(b, FA) !== '1' && isConnected(b) && !usableExtBar(D, b))) { clearWaitTimers(); mountFallback(); }
                else if (waitTimer === null) waitTimer = later(onWaitExternalDone, isNum(cfg?.__fallbackDelayMs) && cfg.__fallbackDelayMs >= 0 ? cfg.__fallbackDelayMs : WAIT_FOR_EXT_MS);
              }
            }
          }
        }
      }
      return getState();
    }

    function destroy() {
      clearHomeQuota(); unmountFallback(); setExtHidden(false); resetBag(W);
      if (W) {
        if (metricsApi && W.__agPrismMetricsBridge === metricsApi) delete W.__agPrismMetricsBridge;
        if (metricsResolveHook && W.__agPrismMetricsResolve === metricsResolveHook) delete W.__agPrismMetricsResolve;
      }
      yielded = false; bag.pxMode = false; lastExtSig = ''; nav.lHr = ''; nav.lUC = '';
      extDetectedAt = 0; nav.nEp = 0; lastQuotaRefreshAt = 0; setLastMainSnap(null); qBox.q = null; bag.lastMainCid = null;
      clearNavPending();
    }

    const api = {
      BAR_ID: BI, PRISM_BAR_ID: PI, PRISM_BAR_ATTR: PA, FALLBACK_ATTR: FA, METRICS_BINDING: MB,
      sync, destroy, refresh, notifyCompact: (cid = null, delays = null) => armCompactBurst(null, cid, delays),
      qKind, chooseQuotaGroupFallback, getLatestSnapshot: () => getActiveInstance()?.snap || lastMainSnap,
      getSnapshotForBar, getBars, getPrimaryBar: () => getPrimaryInstance()?.host || null,
      getActiveBar: () => getActiveInstance()?.host || null, setActiveBar, getBarForView, getState, createTelemetryController,
    };
    return api;
  }

  return createTelemetryController();
});
