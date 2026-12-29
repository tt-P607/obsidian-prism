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
  const WM = 1500, GM = 3500, SWM = 30, HOM = 180, HCM = 220, LMX = 32;
  const TA = 'data-t', TVS = ['0', '1', '1 2', '1 2 3', '1 2 3 4', '1 2 3 4 5'], FVS = ['0', '1', '1 2'];
  const AE_A = 'aria-expanded', SPB = '[data-side-panel-body]', RP = 'renderer-proxy', CK = 'conversationId', IK = 'includeConversations', QC = 'quotaContext';
  const FTC = [440, 360], BRC = [680, 620, 530, 440, 360], BRB = [720, 650, 560, 440, 360], WDC = 1080;
  const BST = [450, 700, 900, 1100, 1400, 1800, 2200, 2500], UM_S = '[data-agy-capsule-main],[data-agy-telemetry-bar],[data-agy-quota-badge]', CMP_RE = /^\/compact(?:\s|$)/i;
  const T0 = { ro: null, raf: 0, fT: 0, bT: 0, pW: 0, hW: !1, lW: 0, lF: '', lB: '', lD: !1 };
  const mkTier = (anc, host) => ({ anc, host, ...T0 }), inN = (n, t) => !!(n && (t === n || n.contains?.(t)));
  const isArr = Array.isArray, readEntryW = (e) => (isArr(e?.borderBoxSize) ? e.borderBoxSize[0] : e?.borderBoxSize)?.inlineSize ?? (isArr(e?.contentBoxSize) ? e.contentBoxSize[0] : e?.contentBoxSize)?.inlineSize ?? e?.contentRect?.width;
  const depOf = (w, k, fb, own = !1) => (own && w && Object.hasOwn(w, k) ? w[k] : w?.[k] || globalRoot?.[k] || (typeof window < 'u' ? window[k] : null) || fb || null);
  const skinOf = (w) => depOf(w, '__agPrismCapsuleSkin', skinDep, !0), hasSkin = (w, s = skinOf(w)) => !!(s?.TIER_CSS && typeof s.createFallbackDom === 'function' && typeof s.paintFallbackDom === 'function');
  const speedCardOf = (w) => depOf(w, '__agCsTelemetrySpeedCard', speedCardDep), qKind = (g) => skinOf()?.qKind?.(g) || 'other', chooseQuotaGroupFallback = (gs, m) => skinOf()?.chooseQuotaGroupFallback?.(gs, m) || null;
  const normLang = (raw, win) => speedCardOf(win)?.normalizeLang?.(raw, win) || 'en', defWin = () => (typeof window < 'u' ? window : globalRoot);

  /*@st-fb-s*/
  const _makeFallbackState = (W) => {
    const GRE = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
    const Z = (s) => s.split('|'), mx = Math.max, mn = Math.min, rd = Math.round, now = Date.now;
    const iF = (v) => typeof v === 'function', iS = (v) => typeof v === 'string', iO = (v) => !!(v && typeof v === 'object'), iN = (v) => typeof v === 'number' && Number.isFinite(v);
    const gA = (e, k) => e?.getAttribute?.(k), sA = (e, k, v) => e?.setAttribute?.(k, v), rA = (e, k) => e?.removeAttribute?.(k), hA = (e, k) => !!e?.hasAttribute?.(k);
    const qs = (e, s) => e?.querySelector?.(s), qsa = (e, s) => e?.querySelectorAll?.(s), qa = (e, s) => [...(qsa(e, s) || [])], cl = (e, s) => e?.closest?.(s), cT = (f) => { try { return f(); } catch { return null; } };
    const qAll = (d, s) => { const r = qa(d, s), o = !r.length && qs(d, s); return o ? [o] : r; };
    const clrT = (t) => (t !== null && clearTimeout(t), null), later = (fn, ms) => { const t = setTimeout(fn, ms); t?.unref?.(); return t; };
    const on = (e, t, f, c) => (e?.addEventListener?.(t, f, c), () => e?.removeEventListener?.(t, f, c));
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
    const _isConn = (d, e) => !!(e && e.isConnected !== !1 && (e.isConnected === !0 || ((e.parentNode || e.parentElement) && (!d || !iF(d.getElementById) || !e.id || iF(d.querySelectorAll) || ((b) => !b || b === e)(d.getElementById(e.id))))));
    const _isVis = (e, c = !1) => { for (let x = e, i = 0; x && (x.nodeType == null || x.nodeType === 1) && i < 16; x = x.parentElement, i++) if (x.hidden || x.inert || hA(x, 'hidden') || hA(x, 'inert') || gA(x, 'aria-hidden') === 'true' || x.style?.display === 'none' || x.style?.visibility === 'hidden' || (c && (x.classList?.contains?.('hidden') || ` ${x.className || ''} `.includes(' hidden ')))) return !1; return !!e; };
    const _isConv = (d, w, anc) => { if (!d || cl(anc, '.agy-home')) return !1; const h = qs(d, HS); if (h && (_isVis(h) || qa(d, HS).some((e) => e !== h && _isVis(e)))) return !1; const pn = w?.location?.pathname; return !(iS(pn) && pn && !/\/c\/[0-9a-f-]{8,}/i.test(pn) && !cl(anc, CS) && !qs(d, `${CV},${CS},${FC}`)); };
    const _findExtBars = (d) => { if (!d) return []; const b0 = d.getElementById?.(BI), out = b0 ? [b0] : []; for (const e of qAll(d, `[data-ag-pulse-bar="true"],[id^="${BI}"]`)) if (e && e !== b0 && (String(e.id || '').startsWith(BI) || gA(e, 'data-ag-pulse-bar') === 'true')) out.push(e); return out; };
    const _usableExt = (d, b, ab = !1) => !!(b && gA(b, FA) !== '1' && _isConn(d, b) && gA(b, HA) !== '1' && gA(b, 'data-layout') !== 'blocked' && b.hidden !== !0 && b.style?.display !== 'none' && (ab || !d?.body || (b.parentElement !== d.body && b.parentNode !== d.body)) && !cl(b, '.agy-home'));
    const _isHid = (e) => !e || !_isVis(e, !0) || !!cl(e, HAS);
    const _findAnchors = (d, w, kC = !1, one = !1) => {
      if (!d || (!kC && !_isConv(d, w))) return [];
      const okF = (f) => f && !_isHid(f) && (kC || _isConv(d, w, f)), out = [], sn = new Set(), bm = new Map(), iF0 = (e) => /\bagy-composer-footer\b/.test('' + (e.className || ''));
      if (one && okF(qs(d, FT))) return [1];
      for (const ft of qAll(d, FT)) if (!sn.has(ft) && okF(ft)) { if (one) return [ft]; const bx = cl(ft, IB), pv = bx && bm.get(bx); if (pv) { iF0(ft) && !iF0(pv) && (out[out.indexOf(pv)] = ft, sn.delete(pv), sn.add(ft), bm.set(bx, ft)); continue; } bx && bm.set(bx, ft); sn.add(ft); out.push(ft); }
      if (!out.length) for (const mb of qAll(d, MS)) { const a = mb?.parentElement, c = a && String(a.className || '').trim(); if (a && !_isHid(mb) && !(c && /\bmin-w-0\b/.test(c) && !/\b(?:flex|inline-flex|agy-composer-footer)\b/.test(c)) && (kC || _isConv(d, w, mb)) && !sn.has(a) && (sn.add(a), out.push(a), one)) break; }
      return out;
    };
    const _safeIns = (anc, el) => { if (!anc || !el) return !1; const k = anc.children || []; if (/\bagy-composer-footer\b/.test(String(anc.className || '')) && k.length >= 2 && iF(anc.insertBefore)) { const l = k[k.length - 1]; if (l && l !== el) return anc.insertBefore(el, l), !0; } anc.appendChild(el); return !0; };
    const _ignNd = (t) => { const e = t?.nodeType === 1 ? t : t?.parentElement; if (!e || e.tagName === 'BODY' || e.tagName === 'HTML') return !1; const f = e.firstElementChild; return !!(hA(e, 'data-hover-card-popup') || hA(f, 'data-hover-card-popup') || hA(f?.firstElementChild, 'data-hover-card-popup') || (hA(e, 'data-base-ui-portal') && qs(e, '[data-hover-card-popup]')) || (!cl(e, FT) && cl(e, IGN))); };
    const _hasMax = (d) => !!(d && qs(d, '[data-side-panel-maximized="true"],[data-side-panel-maximized="1"],[data-side-panel-maximized=""]'));
    const _mkBag = () => ({ nav: { lHr: '', lUC: '', pNC: null, pNE: 0, pNA: 0, nEp: 0, pNS: new Set() }, qBox: { q: null }, snapByCid: new Map(), pending: new Map(), late: new Map(), infFb: new Map(), lastFb: new Map(), mainCidByHost: new WeakMap(), hostSnap: new WeakMap(), lastMainCid: null, lastMainSnap: null, lastUrlCid: '', pxMode: !1, reqSeq: 0, winBlur: !1 });
    const _getLast = (w, b) => (w ? (w.__agPrismMetricsLast ||= new Map()) : b.lastFb), _getInf = (w, b) => (w ? (w.__agPrismMetricsInflight ||= new Map()) : b.infFb);
    const _iLE = (w, s) => speedCardOf(w)?.isLocalEst?.(s) ?? !!(s?.connection === LE || s?.source === LE);
    const _iVS = (w, c, s, p) => speedCardOf(w)?.isValidSnap?.(c, s, p) ?? !!(s && iO(s) && (!s.speed?.[CK] || s.speed[CK] === c) && (!p || !_iLE(w, s) || _iLE(w, p)));
    const _eSn = (w, d, lsMap, n = null, cid = '') => {
      const sc = cl(n, SCS) || d, nw = now(), ck = cid || '', c = sc && lsMap?.get?.(sc);
      if (c && c.cid === ck && nw - c.at < 5000) return c.snap;
      let model = 'Gemini 4', ch = 0;
      cT(() => { const tr = qs(sc, MS) || qs(d, MS), ts = qsa(sc && sc !== d ? sc : qs(d, CV), tids('planner-response-text|agent-response|user-message-bubble')); model = gA(tr, 'aria-label') || tr?.textContent?.trim() || model; if (ts?.length) { const k = mn(4, ts.length); let s = 0; for (let i = ts.length - k; i < ts.length; i++) s += (ts[i].textContent || '').length; ch = rd((s / k) * ts.length); } });
      const usedTokens = mx(4200, rd(ch / 3.2) + 8400), snap = speedCardOf(w)?.buildEstSnap?.(model, usedTokens, nw) || { connection: LE, speed: { model, totalTokens: usedTokens, context: { model, usedTokens, sampledAt: nw } }, groups: [] };
      sc && lsMap?.set?.(sc, { cid: ck, at: nw, snap }); return snap;
    };
    const _iBy = (o) => !!(o?.force || o?.freshContext || o?.quotaRefresh), _pMax = (o) => (iN(o?.maxAgeMs) && o.maxAgeMs > 0 ? o.maxAgeMs : 0);
    const _rSF = (w, bag, key, inp, scN, o) => {
      const by = _iBy(inp), sf = _getInf(w, bag), cid = iS(inp?.[CK]) ? inp[CK] : '', inc = inp?.[IK] !== !1, k0 = cid + ':0', k1 = cid + ':1', rk = cid ? (inc ? k1 : k0) : `${key}:${+inc}`;
      if (!by) {
        const mA = _pMax(inp), lr = mA && _getLast(w, bag).get(cid || '');
        if (lr?.snap && !_iLE(w, lr.snap) && (!inc || lr.inc) && now() - lr.at < mA) return Promise.resolve(speedCardOf(w)?.syncQuotaGroups?.(lr.snap, bag.qBox, !1) || lr.snap);
        const hk = sf.has(k1) ? k1 : !inc && sf.has(k0) ? k0 : sf.has(rk) ? rk : '', h = hk && sf.get(hk);
        if (h) return new Promise((r) => { let d = 0, tm = later(() => f(0, 1), o.isCold(cid) && !mA ? 16500 : 4600), f = (v, dl) => { d || (d = 1, clrT(tm), dl && sf.get(hk) === h && sf.delete(hk), r(v || o.fb(cid, scN))); }; Promise.resolve(h).then((v) => f(v, !v), () => f(0, 1)); });
      }
      let st = !1, p = null; const dn = () => !st && (st = !0, p && sf.get(rk) === p && sf.delete(rk));
      o.bindHook?.();
      const si = iO(inp) ? { ...inp } : {}, isPoll = !!_pMax(inp), qCid = (delete si.usageSync, delete si.maxAgeMs, iS(si[CK]) ? si[CK] : null), fb = () => o.fb(qCid, scN), lm = _getLast(w, bag);
      qCid || (si.selectLatest ??= !1);
      if (!_iBy(si) && !si.includeUsage && !iS(si.lastSig)) { const lr = lm.get(qCid || ''); (si.lastSig = lr?.sig && lr.snap && (!inc || lr.inc) ? lr.sig : '') && (si[QC] = lr.snap[QC]); }
      p = !w || !iF(w[CK0]) ? (dn(), Promise.resolve(o.est(scN, qCid))) : new Promise((rs) => {
        if (bag.pending.size >= mx(8, (o.instN || 0) * 3)) return dn(), rs(fb());
        const id = ++bag.reqSeq, cold = o.isCold(qCid) && !isPoll;
        let tm = null; const fail = (lt) => (clrT(tm), lt && qCid && lru(bag.late, id, { cid: qCid, at: now() }, 16), bag.pending.delete(id), dn(), rs(fb()));
        tm = later(() => fail(1), cold ? 16e3 : si.force || si.quotaRefresh ? 1e4 : 4500);
        bag.pending.set(id, { resolve: rs, timer: tm, cid: qCid, context: lm[QC], onSettle: dn, syncUi: !!o.syncUi, inc, ne: bag.nav.nEp, side: !!o.side });
        try { w[CK0](JSON.stringify({ id, input: si })); } catch { fail(0); }
      });
      st || (sf.set(rk, p), Promise.resolve(p).then(dn, dn));
      return p;
    };
    const _u = [mx, mn, rd, Math.abs, parseFloat, now, Number.isFinite, gA, sA, rA, null, null, null, null, null, null, qs, qa, cl, cT, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, CK0, 'data-', 'data-ag-pulse-', AC, null, null, null, CA, CS, CV, IB, MS, HS, null, null, null, null, null, null, null, null, null, SCS, null, null, KS, AF, on, clrT, later, hA, qsa, qAll, lru, tid, tids, iF, iS, iO, iN, BI, PI, PA, FA, HA, LE, FT, FC, GRE];
    return {
      _u, HOST_ATTRS: _HATTRS, isConnectedNode: _isConn, isConversationView: _isConv, findExtBars: _findExtBars, usableExtBar: _usableExt, findComposerAnchors: _findAnchors, safeInsertBar: _safeIns, shouldIgnoreMutationNode: _ignNd, hasSidePanelMaximized: _hasMax,
      stepTier: (cur, w, cuts) => { let t = cur; while (t < cuts.length && w < cuts[t]) t++; while (t > 0 && w >= cuts[t - 1] + 12) t--; return t; },
      syncOpenHostZIndex: (h, o) => { const st = h?.style; o ? (sA(h, 'data-pv-open', '1'), st?.setProperty?.('z-index', '9999', 'important')) : (rA(h, 'data-pv-open'), st?.removeProperty?.('z-index')); },
      subMo: (id, root, opt, fn, pri, w, d) => { const b = w?.__agDomBus || w?.__agPrismDomBus; if (b?.subscribe) return { disconnect: b.subscribe(id, fn, { doc: d, win: w, priority: pri, observeOptions: opt }) }; if (!iF(w?.MutationObserver) || !root) return null; const mo = new w.MutationObserver(fn); cT(() => mo.observe(root, opt)); return mo; },
      isDocBlurred: (d, wb = !1) => !!(d?.hidden || gA(d?.documentElement, AC + 'win-blur') === '1' || wb),
      getBag: (w) => (!w ? _mkBag() : (w.__agPrismTelemetryStateBag ||= _mkBag())), getLastMap: _getLast, getInflightMap: _getInf, isLocalEst: _iLE, isValidSnap: _iVS, estimateSnap: _eSn,
      clearPending: (w, bag) => { for (const p of bag.pending.values()) { clrT(p.timer); cT(() => p.onSettle?.()); cT(() => p.resolve(null)); } bag.pending.clear(); bag.late.clear(); _getInf(w, bag).clear(); },
      fetchMetricShared: _rSF,
      resetBag: (w) => { const b = w?.__agPrismTelemetryStateBag; if (!b) return; for (const p of b.pending.values()) { clrT(p.timer); cT(() => p.resolve(null)); } [b.pending, b.late, b.snapByCid, b.lastFb, b.nav.pNS].forEach((m) => m.clear()); b.qBox.q = b.lastMainCid = b.lastMainSnap = b.nav.pNC = null; w.__agPrismMetricsLast?.clear?.(); w.__agPrismMetricsInflight?.clear?.(); },
      resolveHostCidStable: (h, w, d, nav, ml, sq, prevCid, _hs, isSide) => { const sc = speedCardOf(w), c = sc?.resolveHostCid?.(h, w, d, nav, ml, sq) ?? null; if (c && GRE.test(c)) return c; if (c === null && !isSide && prevCid && GRE.test(prevCid) && (_hasMax(d) || ml)) return prevCid; return null; },
      subscribeEnvEvents: (w, d, cb) => { const os = [on(w, 'blur', () => cb('blur', !0)), on(w, 'focus', () => cb('focus', !1)), on(d, 'visibilitychange', () => cb('vis', !!d?.hidden)), on(w, 'ag-prism-wp-vars-updated', () => cb('wp', null))]; return () => os.forEach(cT); },
    };
  };
  /*@st-fb-e*/

  function createTelemetryController(envOpts) {
    const W = envOpts?.window || defWin();
    let D = envOpts?.document || W?.document || null;
    const syncD = () => (D ||= envOpts?.document || W?.document || null), DE = () => D?.documentElement;
    const ST = depOf(W, '__agPrismTelemetryState', stateDep) /*@st-fb-s*/|| _makeFallbackState(W)/*@st-fb-e*/;
    const [mx, mn, rd, , , now, , gA, sA, rA, , , , , , , qs, qa, cl, cTry, , , , , , , , , , , , , , , , , , , , MB, , , AG, , , , CID_A, CID_S, CV_S, IB_S, MS_S, , , , , , , , , , , , , , KS, AF, on, clrT, later, hA, qsa, qAll, lruSet, tid, tids, isFn, isStr, isObj, isNum, BI, PI, PA, FA, HA, LE, FT_S, FC_S, GRE] = ST._u;
    const SQ_S = tids('side-question-panel|side-question-tab-content');
    const BSY_S = tids('input-cancel-button|stop-button|cancel-button|stop-generation-button'), SND_S = tids('input-send-button|send-button') + ',' + IB_S + ' button[type="submit"]';
    const SLO_S = '[id^="typeahead-item-"][role="option"],' + tid('slash-command-menu') + ' [role="option"],[role="listbox"] [role="option"]', PT_S = tids('agy-context-ring-trigger|agy-speed-stats-trigger');
    const HQR_S = tids('holiday-hat-button|holiday-hat-celebrate-button|banked-reset-confirm-button|banked-resets-use-button'), QMA = AG + 'telemetry-quota', MET_ATTR = KS[14], SC_ATTR = KS[12], ORD_ATTR = KS[13];
    const syncA = (e, k, v) => { if (gA(e, k) !== v) sA(e, k, v); }, togA = (e, k, o) => (o ? sA(e, k, '1') : rA(e, k)), onM = (e, vs, f) => { const fs = vs.map((v) => on(e, v, f)); return () => fs.forEach(cTry); };
    const { HOST_ATTRS, isConnectedNode: isConn, isConversationView: isConv, findExtBars, usableExtBar, findComposerAnchors: findAnchors, safeInsertBar, shouldIgnoreMutationNode: ignNd, hasSidePanelMaximized, stepTier, syncOpenHostZIndex: sOpen, isDocBlurred, getBag, getLastMap, isLocalEst: chkLE, isValidSnap: chkSnap, estimateSnap, clearPending: clrPend, fetchMetricShared, resetBag, resolveHostCidStable, subscribeEnvEvents } = ST;
    const hasSideMax = () => hasSidePanelMaximized(D), mkSubMo = (id, root, opt, fn, pri) => ST.subMo(id, root, opt, fn, pri, W, D);

    const gSC = () => speedCardOf(W), gSQ = () => depOf(W, '__agCsSideQuestionCid', sqDep), iC = (e) => isConn(D, e), emit = (p) => cTry(() => W?.__agPulseExternalBridge?.(p)), skW = () => skinOf(W);
    const iSP = (n) => !!gSQ()?.isSidePanelNode?.(n), parseMet = (s) => gSC()?.parseMetrics?.(s) || null, mainViews = () => lvI().filter((x) => !iSP(x.host)), isMultiMain = () => mainViews().length > 1, mlFor = (n) => iSP(n) || isMultiMain();
    const vSnap = (c, s, p) => chkSnap(W, c, s, p), isLocE = (s) => chkLE(W, s), bag = getBag(W), { nav, qBox, snapByCid: SC, pending: PD, late: LT } = bag;

    let md = 'auto', qm = 'compact', mStr = '', scOn = !1, ordStr = '', wTm = null, rTm = null, pTm = null, swTm = null, bTm = null, bIdx = 0, bGen = 0, bBase = null, bCid = null, cOff = null, pCmAt = 0, wBsy = !1;
    let hqTm = null, hqIdx = 0, hqGen = 0, hqRun = !1, qT1 = null, qT2 = null, qAt = 0, hHost = !1, yld = !1, lSg = '', dAt = 0, lHlAt = 0, dOff = null, pOff = null, wrOff = null, lS = null, mApi = null, mRes = null, sObs = null, hTm = null;
    let eLng = '', aH = null, wBl = !1, pSp = !1, bOff = null, bObs = null, eGH = !1;
    const off = () => md === 'off', IS = new Map(), IH = new WeakMap(), ET = new Map(), LS = new WeakMap();

    const cPN = () => gSC()?.clearNavPend?.(nav), syQG = (s, fr = !1) => gSC()?.syncQuotaGroups?.(s, qBox, fr) || s;
    const pCS = (c, s) => { if (!c || !isObj(s)) return; s = syQG(s, !1); const p = SC.get(c); if (p && !vSnap(c, s, p)) return; lruSet(SC, c, s, LMX); };
    const gCS = (c) => { if (!c || !SC.has(c)) return null; const v = syQG(SC.get(c), !1); lruSet(SC, c, v, LMX); return v; };

  const iV = () => IS.values(), lvI = () => [...iV()].filter((x) => iC(x.host)), gPI = () => ((ls) => ls.find((x) => x.host.id === PI) || ls[0] || null)(lvI());
    const iCO = (it) => !!(it && ((it.xD && !it.xD.hidden) || (it.sD && !it.sD.hidden)));
    const actIn = () => {
      const ls = lvI(), open = ls.find(iCO); if (open) return open;
      if (aH && iC(aH)) { const h = IH.get(aH); if (h) return h; }
      const cv = cl(D?.activeElement, `${CV_S},${IB_S},${SQ_S},${SPB},${FC_S},.agy-floating-composer-pill`);
      return (cv && ls.find((it) => cv === it.anc || cv.contains?.(it.anc))) || gPI();
    };
    const syPI = () => { const ls = lvI(), p = ls.find((it) => it.host.id === PI) || ls[0] || null; for (const it of iV()) it === p ? (it.host.id !== PI && sA(it.host, 'id', PI)) : it.host.id && (rA(it.host, 'id'), it.host.id && (it.host.id = '')); };
    const syH = (h) => skW()?.syncHostSkin?.(h, D, W), syAH = () => { for (const it of iV()) syH(it.host); }, fitC = (it, c) => skW()?.fitCardPopup?.(it, c, W, CV_S);
    const pRA = (t) => { const r = t?.sr?.getElementById?.('context-ring'); r && (t.ringTm = clrT(t.ringTm), syncA(r, 'data-anim', '1'), t.ringTm = later(() => ((t.ringTm = null), rA(r, 'data-anim')), 320)); };
    const apT = (t, f = !1) => {
      const ft = (t.raf = 0, !off() && t.anc && iC(t.anc) ? t.anc : null), w = t.hW ? t.pW : ft?.getBoundingClientRect?.()?.width;
      if (((t.pW = 0), (t.hW = !1), !ft || !isNum(w) || w <= 0)) return;
      const pB = (t.lW = w, t.lB), fT = FVS[(t.fT = stepTier(t.fT, w, FTC))] || '0', bT = TVS[(t.bT = stepTier(t.bT, w, qm === 'both' ? BRB : BRC))] || '0', iW = w >= WDC, fO = () => [t.xD, t.sD].forEach((d) => d && !d.hidden && fitC(t, d));
      if (!f && fT === t.lF && gA(ft, TA) === fT && bT === pB && iW === t.lD) return t.host && gA(t.host, HA) !== '1' && fO();
      t.lF = fT; t.lB = bT; t.lD = iW; syncA(ft, TA, fT); t.host && gA(t.host, HA) !== '1' && (syncA(t.host, TA, bT), pB && pB.includes('5') !== bT.includes('5') && pRA(t), togA(t.host, 'data-wide', iW), fO());
    };
    const scT = (t, es) => {
      if (es && isNum(es.length)) for (let i = es.length - 1; i >= 0; i--) { const w0 = readEntryW(es[i]); if (isNum(w0) && w0 >= 0) { t.pW = w0; t.hW = !0; break; } } else t.hW = !1;
      !t.raf && !off() && (W?.requestAnimationFrame ? ((rn) => ((id) => (t.raf = rn ? 0 : id))(W.requestAnimationFrame(() => ((rn = !0), apT(t, !1)))))(!1) : apT(t, !1));
    };
    const eWR = () => (wrOff ||= W && isFn(W.addEventListener) && on(W, 'resize', () => [...iV(), ...ET.values()].forEach((t) => scT(t, null)), { passive: !0 }));
    const atT = (t) => {
      if (!W || !t?.anc || off()) return;
      if (!t.ro) { const b = W.__agDomBus || W.__agPrismDomBus; b?.observeSize ? cTry(() => (t.ro = { disconnect: b.observeSize(t.anc, (sz, en) => scT(t, [en || { borderBoxSize: [{ inlineSize: sz.width }] }])) })) : isFn(W.ResizeObserver) && cTry(() => ((t.ro = new W.ResizeObserver((es) => scT(t, es))).observe(t.anc))); }
      eWR(); (!t.lB || !t.ro) && apT(t, !0);
    };
    const dtT = (t) => t && (cTry(() => (t.raf && W?.cancelAnimationFrame?.(t.raf), (t.ringTm = clrT(t.ringTm)), t.ro?.disconnect?.(), rA(t.anc, TA), t.host && rA(t.host, 'data-wide'))), Object.assign(t, T0));
    const reT = () => [...iV(), ...ET.values()].forEach((r) => { r.bT = 0; r.lW > 0 && ((r.pW = r.lW), (r.hW = !0)); apT(r, !0); });
    const cET = () => (ET.forEach(dtT), ET.clear()), cTr = () => { [...iV()].forEach(dtT); cET(); wrOff && (wrOff = cTry(wrOff)); qa(D, `#${PI},[${PA}]`).forEach((b) => cTry(() => (rA(b, TA), rA(b, 'data-wide')))); };
    const eTO = () => {
      if (!D || off()) return; if (IS.size) return cET(), [...iV()].forEach(atT);
      const fs = findAnchors(D, W, !0), st = new Set(fs); ET.forEach((et, a) => (!st.has(a) || !iC(a)) && (dtT(et), ET.delete(a))); fs.forEach((ft) => { let et = ET.get(ft); if (!et) ET.set(ft, (et = mkTier(ft, null))); atT(et); });
    };

    const gLm = () => getLastMap(W, bag), iCd = (c) => !!(c && !SC.has(c) && !gLm().get(c)?.snap), iRm = () => !!gSC()?.isRemoteHost?.(W, D, gLm(), lS);
    const pLm = (cid, sn, inc, sig, tr) => { const res = gSC()?.recordLastMetrics?.(gLm(), qBox, cid, sn, inc, sig, tr); if (!res) return; res.px !== null && (bag.pxMode = res.px); res.resched && pTm !== null && sPl(); };
    const mResFn = (id, pl) => {
      const it = PD.get(id), ca = gLm(), cx = pl?.[QC];
      if (!it) {
        const lt = LT.get(id); if (!lt) return; LT.delete(id);
        if (now() - lt.at > 3e4 || !pl || isLocE(pl) || pl.unchanged || !vSnap(lt.cid, pl, null) || (cx && ca[QC] && cx !== ca[QC])) return;
        pLm(lt.cid, pl, !0, pl.sig, pl.transport); pCS(lt.cid, pl); lvI().forEach((x) => x.cid === lt.cid && apSn(x, pl)); return;
      }
      clrT(it.timer); PD.delete(id);
      const fin = (v) => (it.onSettle?.(), it.resolve(v)), pv0 = ca.get(it.cid || '')?.snap, gPv = () => (it.cid && SC.get(it.cid)) || (!it.cid ? lS : null);
      const stG = (s) => {
        let hS = !1, hM = !1, ac = actIn();
        it.cid && (pCS(it.cid, s), lvI().forEach((x) => x.cid === it.cid && (iSP(x.host) ? (hS = !0) : (hM = !0))));
        !it.side && !(hS && !hM) && (it.cid && (!bag.lastMainCid || bag.lastMainCid === it.cid || !hasSideMax()) && (bag.lastMainCid = it.cid), (!lS || ((!ac || !iSP(ac.host)) && (!it.cid || ac?.cid === it.cid))) && (lS = s));
      };
      if (!vSnap(it.cid, pl, pv0?.[QC] === cx ? pv0 : null)) return fin(pv0?.[QC] === cx && vSnap(it.cid, pv0, null) ? pv0 : null);
      if (cx && cx !== ca[QC]) { if (it.context !== ca[QC]) return fin(estSn()); ca.clear(); ca[QC] = cx; qBox.q = null; }
      cx && cx !== lS?.[QC] && (SC.clear(), (lS = qBox.q = null), [...iV()].forEach((n) => n.snap && n.snap[QC] !== cx && apSn(n, { [QC]: cx, groups: [] })));
      let sy = pl, uc = !1;
      if (pl?.unchanged === !0) {
        pl.transport === RP && (bag.pxMode = !0);
        const rc = ca.get(it.cid || ''), pv = rc?.snap || gPv();
        pv && pv[QC] === cx && (!rc || rc.sig === pl.sig) ? ((uc = !0), (sy = syQG(pv, !1)), rc ? ((rc.snap = sy), (rc.at = now()), isStr(pl.sig) && pl.sig && (rc.sig = pl.sig)) : pLm(it.cid, sy, it.inc, pl.sig, pl.transport), stG(sy)) : (sy = estSn());
      }
      !uc && sy && !isLocE(sy) && ((sy[QC] || sy.groups?.length) && ((sy = gSC()?.mergeCarrySnap?.(sy, gPv(), cx, qBox) || syQG(sy, !0)), stG(sy)), pLm(it.cid, sy, it.inc, pl?.sig, pl?.transport));
      if ((it.syncUi || uc) && sy && !isLocE(sy) && sy.speed?.context && IS.size) {
        const mm = isMultiMain(); syPN(mm);
        for (const n of iV()) if (iC(n.host) && n.snap !== sy) {
          const sd = iSP(n.host), ml = sd || mm, lc = dCd(n.host, ml, n);
          (it.cid ? n.cid === it.cid && lc === it.cid && (ml || !it.ne || it.ne === nav.nEp) : !sd && !mm && !n.cid && !it.side) && apSn(n, sy);
        }
      }
      fin(sy);
    };
    const bHk = () => { if (!W) return; mRes ||= mResFn; W.__agPrismMetricsResolve !== mRes && (W.__agPrismMetricsResolve = mRes); };
    const cWt = () => { wTm = clrT(wTm); rTm = clrT(rTm); }, cSw = () => { swTm = clrT(swTm); }, cBs = () => { bGen++; bTm = clrT(bTm); bIdx = 0; bBase = bCid = null; }, cPl = () => { pTm = clrT(pTm); };
    const clCW = () => { cOff && (cOff = cTry(cOff)); pCmAt = 0; wBsy = !1; }, cQR = () => { qT1 = clrT(qT1); qT2 = clrT(qT2); };
    const runQR = () => { !off() && D && W && !iBl() && (qAt = now(), void refresh({ immediate: !0, force: !0, quotaRefresh: !0 })); };
    const armQR = () => { if (off() || !D || !W) return; cQR(); const d = mx(450, qAt ? qAt + 1200 - now() : 450); qT1 = later(() => { qT1 = null; runQR(); }, d); qT2 = later(() => { qT2 = null; runQR(); }, mx(2200, d + 1200)); };
    const iBl = () => isDocBlurred(D, wBl || bag.winBlur);
    const syncDocCfg = (cfg, de = DE()) => {
      const ho = (k) => cfg && Object.hasOwn(cfg, k), rd0 = (k, ak) => (ho(k) ? cfg[k] : gA(de, ak)), g = (v) => (isArr(v) ? v.join(',') : '' + (v || '')).trim();
      let chg = 0, q = rd0('telemetryQuotaMode', QMA), ms, sa, or;
      ho('telemetryQuotaMode') && (q = q === 'both' ? 'both' : 'compact'); (q === 'both' || q === 'compact') && q !== qm && ((qm = q), (chg = 1));
      (ms = rd0('telemetryMetrics', MET_ATTR)) != null && (ms = g(ms)) !== mStr && ((mStr = ms), (chg = 1));
      (sa = rd0('telemetrySpeedCard', SC_ATTR)) != null && (sa = sa === !0 || sa === '1') !== scOn && ((scOn = sa), (chg = 1), !scOn && [...iV()].forEach((it) => it.sD && !it.sD.hidden && clC(it, !0)));
      (or = rd0('telemetryCardOrder', ORD_ATTR)) != null && (or = g(or)) !== ordStr && ((ordStr = or), (chg = 1));
      return chg;
    };
    const cBl = () => { cTry(() => (bOff?.(), bObs?.disconnect?.())); bOff = bObs = null; wBl = pSp = !1; };
    const hasBs = (d = D) => !!gSC()?.hasBusyButton?.(d, BSY_S), hasAct = () => lvI().some(iCO) || hasBs(D);
    const gPM = () => (iRm() ? (hasAct() ? 15e3 : 2e4) : (hasAct() ? 2800 : bag.pxMode ? 6e3 : 5e3));
    const rPoll = () => IS.size && !off() && !iBl() && sPl(), chkPoll = (c0) => (!IS.size || off() ? (cPl(), c0 && cBs(), (pSp = !1), 0) : iBl() ? ((pSp = !0), cPl(), c0 && cBs(), 0) : 1);
    const sPl = () => { cPl(); chkPoll(0) && ((pSp = !1), (pTm = later(() => ((pTm = null), chkPoll(0) && void refresh({ poll: !0 }).finally(() => pTm === null && rPoll())), gPM()))); };
    const syBl = (r) => { if (!chkPoll(1)) return; const w = pSp; pSp = !1; pTm === null && sPl(); w && r && void refresh(); };
    const eBl = () => {
      if (!W || !D) return;
      bOff ||= subscribeEnvEvents(W, D, (k, v) => (k === 'wp' ? syAH() : ((wBl = k === 'blur' ? !0 : k === 'focus' ? !1 : !!v && wBl), k === 'vis' && !v && (wBl = !1), syBl(k === 'focus' || (k === 'vis' && !v)))));
      !bObs && DE() && cTry(() => (bObs = mkSubMo('pulse-blur', DE(), { childList: !1, subtree: !1, attributes: !0, attributeFilter: [...'win-blur|theme|resizing|ignore-rm'.split('|').map((x) => AG + x), QMA, MET_ATTR, SC_ATTR, ORD_ATTR, 'data-ag-wp-live', 'data-ag-wp-tint'] }, () => { const de = DE(), b = gA(de, AG + 'win-blur') === '1'; b || (wBl = !1); syBl(!b); syAH(); syncDocCfg(null, de) && (rePaintAll(!0, !1), reT()); }, 'high')));
    };

    const cSt = () => { cSw(); cQR(); hTm = clrT(hTm); cTry(() => { sObs?.disconnect?.(); pOff?.(); }); sObs = pOff = null; cTr(); };
    const pOr = (d = D) => { const lv = new Set([...iV()].map((it) => it.host)); for (const e of qsa(d, `[${FA}="1"],#${PI},[${PA}]`) || []) lv.has(e) || cTry(() => e.remove()); };
    const hEx = (bs, kC = !1) => {
      if (!W || !D || (!kC && !isConv(D, W))) return !1;
      let sD = !1;
      for (const b of bs || findExtBars(D)) { if (!b || gA(b, FA) === '1' || !iC(b) || gA(b, HA) === '1') continue; if (usableExtBar(D, b)) return !(dAt = 0); sD = !0; }
      if (isFn(D.getElementById) && 'ag-usage-monitor-capsule|ag-context-meter|ag-om-main-capsule-host|ag-session-status-pill-host|agy-capsule-host|acm-cdp-composer-host|acm-cdp-topbar-host'.split('|').some((id) => usableExtBar(D, D.getElementById(id), !0))) return !(dAt = 0);
      if ([[PT_S, !1], [UM_S, !0]].some(([s, ab]) => qAll(D, s).some((el) => usableExtBar(D, el, ab)))) return !(dAt = 0);
      if (sD) return !1;
      const sg = [W.__agPulseRuntimeOwner || '', ...'__agPulseRuntimeBridge|__AGContextMeter|__AGUsageMonitorOverlay|__agyCapsuleDeck|__ACM_CDP_OVERLAY_V1__'.split('|').map((k) => +!!W[k]), +(!!W.__agPulseInlineInstalled && !eGH), +!!(W.agPulseHost && !W.agPulseHost.__prismFallback)].join('|');
      return sg === '|0|0|0|0|0|0|0' ? ((lSg = ''), (dAt = 0), !1) : (sg !== lSg && ((lSg = sg), (dAt = now())), (dAt ||= now()), now() - dAt < GM);
    };
    const setExt = (hide, dE = !1) => {
      if (hide && off()) return;
      const sk = skW();
      hide && dE && W ? (W.__agPulseInlineInstalled = !0, eGH = !0) : !hide && eGH && (eGH = !1, W && !W.__agPulseDispose && (W.__agPulseInlineInstalled = !1));
      for (const b of findExtBars(D)) (!b || (hide ? gA(b, FA) === '1' : gA(b, HA) !== '1')) || (sk?.syncExtBarHide ? sk.syncExtBarHide(b, hide) : hide || rA(b, HA));
    };
    const eBr = () => W && (bHk(), (W.__agPrismMetricsBridge = mApi ||= { __prismOwned: !0, getMetrics: (i) => reqSF(i?.[CK] || '__bridge', i, null, !0), getLatestSnapshot: () => lS }));
    const eHs = () => W && (eBr(), (!W.agPulseHost || !isFn(W.agPulseHost.getMetrics)) && ((W.agPulseHost = { __prismFallback: !0, getMetrics: (i) => reqSF(i?.[CK] || '__host', i, null, !0), getLatestSnapshot: mApi.getLatestSnapshot, getPreferences: () => Promise.resolve({ language: rCL() }), setPreferences: (v) => Promise.resolve(v || {}), report: () => {} }), (hHost = !0)));

    const cHv = (it) => it && ((it.hO = clrT(it.hO)), (it.hC = clrT(it.hC)), (it.hT = null));
    const dIn = (it, nb = !0) => it && (cHv(it), (it.pn = null), (it.hV = !1), dtT(it), sOpen(it.host, 0), cTry(() => (it.xD && (it.xD.hidden = !0), it.sD && (it.sD.hidden = !0), nb && emit({ event: 'dispose', host: it.host }))), cTry(() => it.host.remove()), aH === it.host && (aH = null), IH.delete(it.host), IS.delete(it.anc));
    const uFb = (kB = !1) => { cWt(); cSw(); cBs(); cPl(); clCW(); cBl(); dOff && (dOff = cTry(dOff)); kB || (cSt(), clrPend(W, bag), hHost && W?.agPulseHost?.__prismFallback && delete W.agPulseHost, (hHost = !1)); const n = IS.size; [...iV()].forEach((it) => dIn(it, !1)); n && emit({ event: 'dispose' }); pOr(); aH = null; };

    const syPN = (ml = !1) => gSC()?.syncNavPending?.(nav, W, mainViews(), D, ml) || { uC: !1, cU: '', uU: !1 };
    const dCd = (n, ml = !1, it = null) => resolveHostCidStable(n, W, D, nav, ml, gSQ(), it?.cid || null, !!ownSnap(it), iSP(n));
    const estSn = (n = null, cid = '') => estimateSnap(W, D, LS, n, cid), gFb = (c, sc) => (c && SC.get(c)) || (!c && lS) || estSn(sc, c);
    const swIt = (it, nC) => ((it.cid = nC), it.rG++, ((c) => (c ? apSn(it, c) : ((it.snap = it.snapCid = null), (it.pAt = 0), apSn(it, null, 1))))(nC && gCS(nC)));
    const reqSF = (key, inp, scN, sUi = !1) => fetchMetricShared(W, bag, key, inp, scN, { bindHook: bHk, fb: gFb, est: estSn, isCold: iCd, instN: IS.size, syncUi: sUi, side: iSP(scN) });

    const rCL = () => { const a = gA(DE(), AG + 'lang'); return normLang(a && a !== 'auto' ? a : eLng, W); };
    const gStr = () => ((d) => d?.[rCL()] || d?.en || {})(skW()?.FB_I18N), sLb = (sr) => skW()?.applyFbLabels?.(sr, gStr());
    const ownSnap = (it) => (it && it.snapCid === it.cid ? it.snap : null), fSn = (it) => ownSnap(it) || (it?.cid ? SC.get(it.cid) || null : (iSP(it?.host) || isMultiMain()) ? null : lS);
    const apM = (it, m, s5, sW) => {
      const h = it.host, m0 = m === void 0 ? parseMet(mStr) : m, hs = (k) => !!m0?.has(k), sK = hs('tokens'), sC = !m0 || hs('cache');
      it.sC && (it.sC.hidden = !(!m0 || hs('speed'))); it.tC && (it.tC.hidden = !hs('ttft')); it.cC && (it.cC.hidden = !sC && !sK); it.xC && (it.xC.hidden = !(!m0 || hs('context')));
      togA(h, 'data-show-speed', hs('speed')); togA(h, 'data-show-tok', sK); togA(h, 'data-hide-cache', m0 && !sC); s5 !== void 0 && togA(h, 'data-no-q', !s5 && !sW);
    };
    const sySC = (it, sn) => { const h = scOn && it?.sD && gSC(), l = h && { ...gStr(), lang: rCL() }; h && cTry(() => (h.ensureSpeedCardRows?.(D, it.sD, l), sn && h.syncSpeedCard?.(it.sr, sn, l, { doc: D }))); };
    const rePaintAll = (em, lb) => { for (const it of iV()) { lb && sLb(it.sr); const sn = fSn(it); sn ? apSn(it, sn) : apM(it); em && emit({ event: 'render', data: sn || lS, host: it.host }); } };
    const apSn = (it, sn, clr = 0) => {
      if (!it?.sr || !it.host || (!clr && (!sn || !vSnap(it.cid, sn, ownSnap(it))))) return;
      const str = gStr();
      if (clr) sn = { groups: [] };
      else {
        sn = syQG(sn, !1); it.pAt = now(); it.snap = sn; it.snapCid = it.cid; it.cid && pCS(it.cid, sn);
        const side = iSP(it.host), act = actIn();
        if (!side) { it.cid && (bag.mainCidByHost.set(it.host, it.cid), (bag.lastMainCid = it.cid)); (!lS || !act || act === it || (iSP(act.host) && !isMultiMain())) && (lS = sn); }
      }
      const mSet = parseMet(mStr), qRes = skW()?.paintFallbackDom?.(it, sn, clr, { win: W, str, mSet, qm, isLe: isLocE(sn), cardOpen: iCO(it) });
      apM(it, mSet, qRes?.s5 ?? !1, qRes?.sW ?? !1); sySC(it, clr ? null : sn);
      clr || emit({ event: 'render', data: sn, host: it.host, [CK]: it.cid });
    };

    const tCd = (it, c) => { const k = gA(c, 'data-card') || (c === it.sC ? 'speed' : c === it.tC ? 'ttft' : ''); return gSC()?.resolveChipTargetCard?.(k, scOn, it.sD, it.xD) || it.xD; };
    const aCh = (it) => [it.fC, it.wC, it.sC, it.tC, it.cC, it.xC].filter(Boolean), untip = (it) => { it.nT = !0; rA(it.fC, 'title'); rA(it.wC, 'title'); };
    const rstPop = (it, clr = !1) => { const sk = clr && skW(); [it.xD, it.sD].forEach((cd) => cd && (cd.hidden = !0, sk?.clearCardFit?.(cd))); aCh(it).forEach((c) => sA(c, AE_A, 'false')); sOpen(it.host, 0); };
    const clC = (it, nt = !1) => !!(it && (cHv(it), it.pn = null, it.hV = !1, iCO(it)) && (rstPop(it, !0), nt && emit({ event: 'card', host: it.host, open: !1 }), pTm !== null && sPl(), 1));
    const opC = (it, cd, b, pn) => {
      if (!it || !cd) return; cd === it.sD && !scOn && (cd = it.xD); cHv(it); aH = it.host; untip(it);
      for (const o of iV()) o !== it && clC(o, !1);
      rstPop(it); cd === it.sD && scOn && sySC(it, ownSnap(it)); cd.hidden = !1; sOpen(it.host, 1); b && sA(b, AE_A, 'true');
      it.pn = pn ? cd : null; it.hV = !pn; void rIn(it); emit({ event: 'card', host: it.host, open: !0, [CK]: it.cid, data: ownSnap(it) });
      const rf = W?.requestAnimationFrame, fc = () => fitC(it, cd); isFn(rf) ? rf(fc) : (fc(), later(fc, 0)); pTm !== null && sPl();
    };
    const eDC = () => !dOff && D && isFn(D.addEventListener) && (dOff = on(D, 'click', (ev) => { const t = ev?.target; for (const it of iV()) t !== it.host && !it.host.contains?.(t) && clC(it, !0); cl(t, '[data-side-panel-strip]') && !chkSw() && swTm === null && (swTm = later(() => { swTm = null; off() || chkSw(); }, 60)); }));
    const iSR = (it, rC, rG, nE) => IS.get(it.anc) !== it || !iC(it.host) || rG !== it.rG || (nE !== void 0 && nE !== nav.nEp) || it.cid !== rC || dCd(it.host, mlFor(it.host), it) !== rC;
    const apF = (it, sn) => !(sn && sn === it.snap && it.pAt && now() - it.pAt < 3e4) && apSn(it, sn);
    const rIn = async (it) => {
      if (!it || !D || !iC(it.host) || off()) return null;
      const mm = isMultiMain(); syPN(mm); const nE = nav.nEp, cid = dCd(it.host, iSP(it.host) || mm, it);
      cid !== it.cid && (it.cid = cid, it.rG++); const rg = it.rG, sn = await reqSF(cid || `__inst_${rg}`, { [CK]: cid, force: !1, [IK]: iCO(it) }, it.host);
      return iSR(it, cid, rg, nE) || apF(it, sn), sn;
    };

    const cBI = (anc) => {
      const p = (hasSkin(W) ? skW() : null)?.createFallbackDom?.(D, HOST_ATTRS, gStr());
      if (!p?.host || !p.sr || !(p.sr.children || p.sr.childNodes)?.length) return null;
      const { host, sr, fC, wC, xD, sD } = p, it = { ...mkTier(anc, host), ...p, pn: null, hV: !1, hO: null, hC: null, hT: null, nT: !1, cid: null, snap: null, lG: null, rG: 0 };
      const oE = (b) => { (b === fC || b === wC) && untip(it); it.hC = clrT(it.hC); const cd = tCd(it, b); cd && !it.pn && cd.hidden && !off() && (it.hO === null || it.hT !== cd) && ((it.hO = clrT(it.hO)), (it.hT = cd), (it.hO = later(() => { it.hO = it.hT = null; const tc = tCd(it, b); tc && !off() && iC(it.host) && !it.pn && tc.hidden && opC(it, tc, b, !1); }, HOM))); };
      const oL = (ev, el) => { const rt = ev?.relatedTarget; if (rt && (rt === host || inN(el, rt) || inN(xD?.hidden ? 0 : xD, rt) || inN(sD?.hidden ? 0 : sD, rt))) return; it.hO = clrT(it.hO); it.hT = null; !it.pn && it.hV && iCO(it) && it.hC === null && (it.hC = later(() => ((it.hC = null), !it.pn && it.hV && iCO(it) && clC(it, !0)), HCM)); };
      const EV = ['pointerenter', 'mouseenter'], LV = ['pointerleave', 'mouseleave'];
      ['pointerdown', 'focusin'].forEach((e) => on(host, e, () => (aH = host)));
      aCh(it).forEach((c) => { onM(c, EV, () => oE(c)); onM(c, LV, (e) => oL(e, c)); on(c, 'click', (e) => { e?.stopPropagation?.(); const cd = tCd(it, c); cd && !cd.hidden && it.pn === cd ? clC(it, !0) : opC(it, cd, c, !0); }); });
      [xD, sD].forEach((cd) => cd && (onM(cd, EV, () => (it.hC = clrT(it.hC))), onM(cd, LV, (e) => oL(e, cd)), on(cd, 'pointerdown', () => it.hV && !cd.hidden && (cHv(it), (it.pn = cd), (it.hV = !1))), on(cd, 'click', () => later(() => fitC(it, cd), 0))));
      safeInsertBar(anc, host); IS.set(anc, it); IH.set(host, it); syH(host); apM(it); atT(it);
      const iCid = dCd(host, mlFor(host), it); iCid && ((it.cid = iCid), ((c) => c && apSn(it, c))(gCS(iCid))); return it;
    };
    const recB = () => {
      if (!D || !W) return { mounted: !1, added: [], reseated: [] };
      const ancs = findAnchors(D, W, !0), aS = new Set(ancs), added = [], reseated = [];
      [...IS].forEach(([a, it]) => (!aS.has(a) || !iC(a)) && dIn(it, !0));
      ancs.forEach((a) => { const ex = IS.get(a); ex ? ((!iC(ex.host) || ex.host.parentElement !== a) && cTry(() => (safeInsertBar(a, ex.host), reseated.push(ex))), atT(ex)) : ((cr) => cr && added.push(cr))(cBI(a)); });
      syPI(); pOr(); IS.size ? (cET(), eDC(), enCW(), (yld = !1)) : (dOff && (dOff = cTry(dOff)), clCW(), cBs(), cPl());
      [...added, ...reseated].forEach((x) => emit({ event: 'mount', host: x.host })); return { mounted: IS.size > 0, added, reseated };
    };
    const aChg = () => { const a = findAnchors(D, W, !0); return a.length !== IS.size || a.some((x) => ((it) => !it || !iC(it.host) || it.host.parentElement !== x)(IS.get(x))); };
    const armB = (sc = null, cH = null, ds = null) => {
      if (off() || iBl() || !IS.size) return !1;
      const ins = (sc && IH.get(gBV(sc))) || actIn(), cid = (isStr(cH) && GRE.test(cH) ? cH : null) || dCd(sc || ins?.host, mlFor(sc || ins?.host), ins) || ins?.cid || null, sq = ds?.length ? ds : BST;
      cBs(); const gn = bGen; bCid = cid; bBase = gSC()?.readCtxState?.(ins?.snap?.speed?.context || (cid && SC.get(cid)?.speed?.context) || lS?.speed?.context) || null;
      const tk = () => { if (gn !== bGen) return; if (((bTm = null), off() || iBl() || !IS.size)) return cBs(); const tg = bCid; void refresh({ immediate: !0, freshContext: !0, cascadeId: tg }).then((s) => gn === bGen && bCid === tg && (gSC()?.isCompactDrop?.(bBase, s) || bIdx >= sq.length ? cBs() : (bTm = later(tk, sq[bIdx++])))).catch(() => gn === bGen && cBs()); };
      return (bTm = later(tk, sq[bIdx++])), !0;
    };
    const enCW = () => {
      if (cOff || !D || off()) return;
      wBsy = hasBs(); const hP = () => pCmAt && now() - pCmAt < 4e3, rdIn = (n) => gSC()?.readInputText?.(n, IB_S) || '';
      const us = [
        on(D, 'keydown', (ev) => !off() && ev?.key === 'Enter' && !ev.shiftKey && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.isComposing && cl(ev.target, IB_S + ',[contenteditable="true"],textarea') && ((x) => (CMP_RE.test(x) || (hP() && (!x || CMP_RE.test(x)))) && ((pCmAt = 0), armB(ev.target)))(rdIn(ev.target)), !0),
        on(D, 'click', (ev) => { const t = ev?.target, o = !off() && t?.closest?.(SLO_S); if (o && /^\s*\/?compact(?:\s|$)/i.test('' + (o.textContent || ''))) return (pCmAt = now()), armB(t, null, [700, 1100, 1500, 2000]); const b = !off() && t?.closest?.(SND_S); b && (CMP_RE.test(rdIn(b)) || hP()) && ((pCmAt = 0), armB(b)); }, !0),
        on(W, 'ag-prism:compact', (ev) => !off() && armB(null, ev?.detail?.conversationId || null, ev?.detail?.delays || null)),
      ];
      cOff = () => us.forEach(cTry);
    };
    const sSR = (tC) => { cPl(); cSw(); cBs(); swTm = later(() => { swTm = null; !off() && IS.size && refresh({ immediate: !0, cascadeId: tC }).finally(rPoll); }, SWM); };
    const stepBarCid = (it, mm, uSt, fR, hC) => {
      const side = iSP(it.host), ml = side || mm, nC = hC ? (!side ? hC : dCd(it.host, ml, it)) : (!ml && (fR || uSt.uU) && uSt.cU ? uSt.cU : dCd(it.host, ml, it));
      const ch = nC !== it.cid; ch ? swIt(it, nC) : fR && it.rG++; return ch;
    };
    const chkSw = (fR = !1) => { const mm = isMultiMain(), uSt = syPN(mm); if (!IS.size) return !1; let sw = !1, tC = null; for (const it of lvI()) (stepBarCid(it, mm, uSt, fR, null) || (fR && uSt.uC)) && (sw = !0, tC = it.cid); sw && sSR(tC); return sw; };
    const yldSet = (v, u) => { yld = v; (u || IS.size) && uFb(!0); }, clrH = (f, u) => { yldSet(!1, u); setExt(md === 'on', f); }, doYield = (u = !0) => { yldSet(!0, u); eTO(); };
    const handleExtMode = (u = !0) => (md === 'on' ? (setExt(!0, !0), !1) : (setExt(!1, !1), hEx(null, !0) ? (doYield(u), !0) : !1));
    const eSO = () => {
      syncD(); if (!W || !D || off()) return; lHrSync();
      const rH = () => { hTm = null; lHlAt = now(); if (off() || !D || !W) return; if (!isConv(D, W)) return clrH(!1, 0); if (handleExtMode(!1)) return; IS.size ? ((r, sw) => (r.added.length && !sw ? refresh() : eTO()))(recB(), chkSw()) : (md === 'on' || wTm === null) && findAnchors(D, W, !0, !0).length && mFb(); };
      const sH = (f = !1) => !off() && hTm === null && (hTm = later(rH, f || now() - lHlAt >= 180 ? 45 : 180));
      if (!sObs && (D.body || DE())) {
        sObs = mkSubMo('pulse-seat', D.body || DE(), { childList: !0, subtree: !0, attributes: !0, attributeFilter: AF }, (rs) => {
          if (off()) return; let hasMx = !1;
          if (isArr(rs) && rs.length) {
            const iA0 = (l) => !l || [...l].every(ignNd); let rl = !1;
            for (const r of rs) {
              if (r?.type === 'attributes' && AF.includes(r.attributeName)) { rl = !0; hasMx = r.attributeName === 'data-side-panel-maximized' || r.attributeName === 'data-mode'; break; }
              if (!ignNd(r?.target) && !(((r?.addedNodes?.length || 0) + (r?.removedNodes?.length || 0)) && iA0(r.addedNodes) && iA0(r.removedNodes))) { rl = !0; break; }
            }
            if (!rl) return;
          }
          const inC = isConv(D, W); let bs = null; const gB = () => bs ||= findExtBars(D), vB = (b) => b && gA(b, HA) !== '1';
          if (!inC) return (IS.size || gB().some(md === 'auto' ? (b) => b && gA(b, HA) === '1' : vB)) && sH(!0);
          if (IS.size) {
            if (md === 'auto' && hEx(gB(), !0)) return sH(!0);
            const nB = hasBs(), sw = chkSw(); wBsy && !nB && armB(null, null, [180, 650, 1100]); wBsy = nB;
            if (hasMx || aChg()) return sH(sw || hasMx); if (sw) return;
          } else if (wTm === null && !hEx(gB(), !0) && findAnchors(D, W, !0, !0).length) return sH(!0);
          if (hTm !== null) return; for (const a of ET.keys()) if (!iC(a)) return sH(!1);
          md === 'on' && gB().some((b) => vB(b) && gA(b, FA) !== '1') && sH(!1);
        }, 'low');
      }
      if (!pOff) {
        const oR = () => !off() && D && W && (!isConv(D, W) || !IS.size ? sH(!0) : (chkSw(!0), aChg() && sH(!0)));
        const os = [isFn(W.addEventListener) && onM(W, ['popstate', 'hashchange'], oR), skW()?.hookHistory?.(W, oR), isFn(D.addEventListener) && on(D, 'click', (ev) => { const t = ev?.target; !off() && cl(t?.closest ? t : t?.parentElement, HQR_S) && armQR(); }, !0)].filter(Boolean);
        os.length && (pOff = () => os.forEach(cTry));
      }
    };
    const HQ_DELAYS = [1500, 4e3, 1e4], hasQGroups = (sn) => !!(isArr(sn?.groups) && sn.groups.some((g) => g && isObj(g) && (g.windows?.['5h'] || g.windows?.weekly || g.fiveHour || g.weekly || g.available !== !1)));
    const cHq = () => { hqGen++; hqTm = clrT(hqTm); hqIdx = 0; hqRun = !1; };
    const homeFetch = async (opts) => {
      if (off() || !W || !D || badHost() || isConv(D, W)) return cHq(), null;
      if (hqRun && !opts?.force) return lS;
      const gn = hqGen, retry = opts?.retry !== !1, bypass = !!(opts?.force || opts?.quotaRefresh || (retry && hqIdx > 0));
      hqRun = !0; let sn = null;
      try { sn = await reqSF('__home_quota', { force: !!opts?.force, quotaRefresh: bypass, [IK]: !1 }, null, !1); } catch {} finally { gn === hqGen && (hqRun = !1); }
      if (gn !== hqGen || off() || isConv(D, W)) return lS;
      if (sn && !isLocE(sn) && hasQGroups(sn)) { lS = sn; pLm(null, sn, !1, sn.sig, sn.transport); emit({ event: 'render', data: sn, host: null }); cHq(); return sn; }
      retry && hqIdx < HQ_DELAYS.length && hqTm === null && (hqTm = later(() => { hqTm = null; gn === hqGen && !off() && !isConv(D, W) && void homeFetch({ retry: !0, quotaRefresh: !0 }); }, HQ_DELAYS[hqIdx++]));
      return sn || lS;
    };
    const lHrSync = (f = !1, sc = gSC()) => { (f || !nav.lHr) && sc?.routeKey && (nav.lHr = sc.routeKey(W)); (f || !nav.lUC) && sc?.extractUrlCid && (nav.lUC = sc.extractUrlCid(W) || ''); };
    const badHost = () => !envOpts && W?.__agPrismTelemetry && W.__agPrismTelemetry !== api && (uFb(), !0);

    async function refresh(opts) {
      syncD(); if (badHost()) return null;
      if (!isConv(D, W)) { clrH(!1, 1); if (off()) { cHq(); return null; } eHs(); return homeFetch({ force: !!opts?.force, quotaRefresh: !!opts?.quotaRefresh, retry: !opts?.noRetry }); }
      cHq(); if (handleExtMode(!0)) return null;
      !off() && (IS.size || ((md === 'on' || !hEx(null, !0)) && wTm === null && findAnchors(D, W, !0, !0).length)) && recB();
      if (!IS.size) return null; opts?.immediate && cSw(); eTO();
      const lv = lvI(); if (!lv.length) return null; wBsy = hasBs();
      const mm = isMultiMain(), uSt = syPN(mm), nE = nav.nEp, fc0 = !!opts?.force, fc = !!opts?.freshContext, qr = !!opts?.quotaRefresh, iP = !!opts?.poll;
      const hC = !mm && isStr(opts?.cascadeId) && GRE.test(opts.cascadeId) ? opts.cascadeId : null, rBK = new Map(), pl = [];
      for (let i = 0; i < lv.length; i++) {
        const it = lv[i], op = iCO(it), key = (stepBarCid(it, mm, uSt, fc, hC), it.cid || `__pane_${i}`);
        pl.push({ it, rC: it.cid, rG: it.rG, nE, key });
        rBK.has(key) || rBK.set(key, reqSF(key, { [CK]: it.cid, force: fc0, ...(qr && { quotaRefresh: !0 }), [IK]: op, ...(fc && { freshContext: !0 }), ...(iP && !fc0 && !fc && !qr && { maxAgeMs: iRm() ? (op || wBsy ? 14e3 : 18e3) : (op || wBsy ? 2400 : bag.pxMode ? 5500 : 4500) }) }, it.host));
      }
      const sns = new Map(await Promise.all([...rBK].map(async ([k, p]) => [k, await p])));
      let aS = null; const act = actIn();
      for (let i = 0; i < pl.length; i++) { const { it, rC, rG, nE: rE, key } = pl[i], sn = sns.get(key) || null; if (iSR(it, rC, rG, rE)) continue; apF(it, sn); (it === act || (!act && i === 0)) && (aS = sn); }
      return aS ?? lS;
    }

    function mFb() {
      syncD(); if (!W || !D || (typeof D.attachShadow > 'u' && !isFn(D.createElement)) || badHost()) return !1;
      if (off() || !hasSkin(W)) return hasSkin(W) || uFb(), !1;
      if (!isConv(D, W)) return clrH(!1, 1), eSO(), !1;
      cHq(); if (md === 'on') setExt(!0, !0); else if (hEx(null, !0)) return yld = !0, uFb(!0), eSO(), !1;
      const r = recB(); eSO(); return r.mounted ? (eHs(), eTO(), eBl(), lHrSync(!0), (r.added.length || pTm === null) && (refresh(), sPl()), !0) : !1;
    }

    const getBars = () => lvI().map((it) => it.host);
    const gBV = (n) => {
      if (!n || !D) return null; const x = IH.get(n); if (x && iC(x.host)) return x.host;
      const s = CV_S + ',' + SQ_S + ',' + IB_S + ',' + SPB + ',.agy-composer-footer', cv = n.matches?.(s) ? n : cl(n, s);
      if (!cv) return null;
      const hit = lvI().find((it) => cv === it.anc || cv.contains?.(it.anc) || it.anc.contains?.(cv));
      if (hit) return hit.host;
      const ex = qs(cv, `#${BI},[data-ag-pulse-bar="true"]`); return ex && usableExtBar(D, ex) ? ex : null;
    };
    const setActiveBar = (t) => { if (!t) { aH = null; return null; } const h = IH.has(t) ? t : gBV(t); if (!h || !iC(h)) return null; const it = IH.get(h); aH = h; emit({ event: 'focus', host: h, [CK]: it?.cid, data: ownSnap(it) }); return h; };
    const getSnapshotForBar = (x) => (!x ? (actIn()?.snap || lS) : isStr(x) ? (SC.get(x) || (lS && vSnap(x, lS, null) && lS.speed?.[CK] === x ? lS : null)) : fSn(IH.get(x) || IH.get(gBV(x))));
    const getState = () => { const n = lvI().length, m = n > 0 && hasSkin(W), bl = iBl(), hx = hEx(); m && bl && pTm !== null && (pSp = !0, cPl()); return { mode: md, quotaMode: qm, telemetryMetrics: mStr, telemetrySpeedCard: scOn, telemetryCardOrder: ordStr, mountedFallback: m, mountedCount: n, waitingForExternal: wTm !== null, yieldedToExternal: !!(md === 'auto' && (yld || hx)), hasExternal: hx, pollSuspended: !!(m && (pSp || bl)), pollIntervalMs: m && pTm !== null ? gPM() : 0 }; };
    const wTD = () => { wTm = null; if (md !== 'auto') return; if (!isConv(D, W)) return clrH(!1, 1); if (hEx()) { doYield(); eHs(); return; } mFb(); };
    const sync = (cfg) => {
      syncD(); cfg && isStr(cfg.language) && cfg.language && (eLng = cfg.language.trim().toLowerCase() === 'auto' ? '' : normLang(cfg.language, W));
      const pQm = qm, pMs = mStr, pOr = ordStr; syncDocCfg(cfg); const raw = cfg?.telemetryModule; md = raw === 'on' || raw === 'off' ? raw : 'auto';
      IS.size && !off() && rePaintAll(ordStr !== pOr, !0); (qm !== pQm || mStr !== pMs) && !off() && (IS.size || ET.size) && reT();
      if (off()) yld = !1, cHq(), uFb(), setExt(!1);
      else if (eBr(), eSO(), !isConv(D, W)) clrH(!1, 1), eHs(), !hasQGroups(lS) && !hqRun && hqTm === null && void homeFetch({ retry: !0 });
      else if (cHq(), md === 'on') yld = !1, cWt(), hasSkin(W) ? (setExt(!0, !0), eHs(), mFb()) : (uFb(), setExt(!1));
      else if (setExt(!1), hEx()) doYield(), eHs(), dAt > 0 && rTm === null && (rTm = later(() => { rTm = null; !off() && !hEx() && mFb(); }, GM + 60));
      else if (IS.size && recB(), !IS.size) findExtBars(D).some((b) => b && gA(b, FA) !== '1' && iC(b) && !usableExtBar(D, b)) ? (cWt(), mFb()) : wTm === null && (wTm = later(wTD, isNum(cfg?.__fallbackDelayMs) && cfg.__fallbackDelayMs >= 0 ? cfg.__fallbackDelayMs : WM));
      return getState();
    };
    const destroy = () => {
      cHq(); uFb(); setExt(!1); resetBag(W);
      W && (mApi && W.__agPrismMetricsBridge === mApi && delete W.__agPrismMetricsBridge, mRes && W.__agPrismMetricsResolve === mRes && delete W.__agPrismMetricsResolve);
      yld = bag.pxMode = !1; lSg = nav.lHr = nav.lUC = ''; dAt = nav.nEp = qAt = 0; lS = qBox.q = bag.lastMainCid = null; cPN();
    };
    const api = { BAR_ID: BI, PRISM_BAR_ID: PI, PRISM_BAR_ATTR: PA, FALLBACK_ATTR: FA, METRICS_BINDING: MB, sync, destroy, refresh, notifyCompact: (cid = null, delays = null) => armB(null, cid, delays), qKind, chooseQuotaGroupFallback, getLatestSnapshot: () => actIn()?.snap || lS, getSnapshotForBar, getBars, getPrimaryBar: () => gPI()?.host || null, getActiveBar: () => actIn()?.host || null, setActiveBar, getBarForView: gBV, getState, createTelemetryController };
    return api;
  }

  return createTelemetryController();
});
