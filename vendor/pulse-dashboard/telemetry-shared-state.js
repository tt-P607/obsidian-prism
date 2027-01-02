// Unified telemetry coordinator: shared DOM guards, observers, env events, CID stability & RPC core (Ch13)
(function (r, f) {
  const m = typeof module === 'object' && module.exports, a = f(r, m ? require('./telemetry-speed-card.js') : r?.__agCsTelemetrySpeedCard);
  if (r) r.__agPrismTelemetryState = a;
  if (typeof window < 'u' && window && window !== r) window.__agPrismTelemetryState = a;
  if (m) module.exports = a;
})(typeof globalThis < 'u' ? globalThis : typeof window < 'u' ? window : this, function (G, scD) {
  'use strict';
  const Z = (s) => s.split('|'), M = Math, mx = M.max, mn = M.min, rd = M.round, ab = M.abs, pF = parseFloat, nw = Date.now, fN = Number.isFinite;
  const iT = (v, t) => typeof v === t, iF = (v) => iT(v, 'function'), iS = (v) => iT(v, 'string'), iO = (v) => !!(v && iT(v, 'object')), iN = (v) => iT(v, 'number') && fN(v);
  const gA = (e, k) => e?.getAttribute?.(k), sA = (e, k, v) => e?.setAttribute?.(k, v), rA = (e, k) => e?.removeAttribute?.(k), hA = (e, k) => !!e?.hasAttribute?.(k);
  const setA = (e, m) => { if (e) for (const k in m) { const v = '' + m[k]; gA(e, k) !== v && sA(e, k, v); } }, rmA = (e, ...ks) => e && ks.forEach((k) => rA(e, k));
  const gp = (e, k) => e?.style?.getPropertyValue?.(k) || '', sp = (e, k, v) => e && gp(e, k) !== v && e.style.setProperty(k, v), rp = (e, ...ks) => e && ks.forEach((k) => e.style.removeProperty(k));
  const tx = (e, v) => (v === void 0 ? e?.textContent : e && e.textContent !== v && (e.textContent = v));
  const qs = (e, s) => e?.querySelector?.(s), qsa = (e, s) => e?.querySelectorAll?.(s), qa = (e, s) => [...(qsa(e, s) || [])], cl = (e, s) => e?.closest?.(s), cT = (f) => { try { return f(); } catch { return null; } };
  const qAll = (d, s) => { const r = qa(d, s), o = !r.length && qs(d, s); return o ? [o] : r; }, bI = (r, i) => r?.getElementById?.(i) || qs(r, '#' + i);
  const ap = (p, c) => p.appendChild(c), ib = (p, c, r) => p.insertBefore(c, r), c6 = (e) => { while (e?.firstChild) e.firstChild.remove(); }, s6 = (e) => { e.preventDefault(); e.stopPropagation(); }, sh = (n) => n?.shadowRoot;
  const clrT = (t) => (t !== null && clearTimeout(t), null), later = (f, ms, u = 1) => { const t = setTimeout(f, ms); u && t?.unref?.(); return t; };
  const on = (e, t, f, c) => (e?.addEventListener?.(t, f, c), () => e?.removeEventListener?.(t, f, c)), lru = (m, k, v, c = 32) => { m.delete(k); m.set(k, v); m.size > c && m.delete(m.keys().next().value); };
  const cp = (v, a, b) => mx(a, mn(b, v)), fx = (n, k = 1) => n.toFixed(k), okN = (v) => (iN(v) && v >= 0 ? v : null);
  const fK = (n) => (!iN(n) || n < 0 ? EM : n >= 1e6 ? +(n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? +(n / 1e3).toFixed(1) + 'k' : '' + rd(n));
  const fS = (s) => (iN(s) && s >= 0 ? s.toFixed(s < 10 ? 2 : 1) + 's' : EM), fR = (r) => (iN(r) && r >= 1e-6 ? r.toFixed(1) + ' tok/s' : EM);
  const tid = (s) => `[data-testid="${s}"]`, tids = (s) => Z(s).map(tid).join(',');
  const [SKB, LK, IFK, CK, RK, SKM, BK, EB, PLK] = Z('__agPrismTelemetryStateBag|__agPrismMetricsLast|__agPrismMetricsInflight|__agPrismMetricsCall|__agPrismMetricsResolve|agCs.pulseVialMode.v1|__agCsPulseBridgeInst|__agPulseExternalBridge|__agCsPulseCardLayout');
  const [BI, PI, PA, FA, HA, DA, AP, AC, CA, CX, QT, PV, MF, QC, LE, HC, EM] = Z('ag-pulse-status-bar|ag-prism-pulse-bar|data-ag-prism-pulse-bar|data-ag-prism-fallback|data-ag-prism-hidden|data-|data-ag-pulse-|data-ag-cs-|data-cascade-id|context-|quota-|pv-|data-pv-mf|quotaContext|local-estimate|data-hover-card-popup|—');
  const SA = AC + 'pulse-style', IA = AC + 'pulse-injected', S1 = `[${SA}="1"]`, CS = `[${CA}]`, GRE = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
  const SUBAGENT_TESTID_RE = /^(?:subagent-|swarm-(?:tab-|worker-|panel$))/i;
  const SWARM_TESTID_RE = /^swarm-(?:tab-|worker-|panel$)/i;
  const SUBAGENT_CONTAINER_SEL = '[data-testid^="subagent-"],[data-testid^="swarm-tab-"],[data-testid^="swarm-worker-"],[data-testid="swarm-panel"],[data-subagent-id],[data-swarm-worker-id]';
  const REMOTE_SCOPE_RE = /^(?:ssh|remote|wsl|dev-container):/i;
  const REMOTE_TITLE_RE = /\[(?:SSH|WSL|Dev Container|Tunnel|Codespaces)(?::|\]|\s)/i;
  const REMOTE_LOC_RE = /(?:remoteAuthority|ssh-remote|vscode-remote|dev-container)/i;
  const CV = tid('conversation-view'), IB = tid('agent-input-box'), MS = tid('model-selector-trigger'), FT = `.agy-composer-footer,${tid('input-box-bottom-toolbar')}`, FC = tid('aux-pane-floating-composer');
  const HS = `.agy-home,${tid('home-greeting')}`, HAS = `.agy-home,aside,${tids('conversation-list-sidebar|conversation-row-sidebar')},[hidden],[inert]`;
  const IGN = tids('autoscroll-viewport|planner-response-text|agent-response|background-task-command|running-items-card') + `,[data-markdown-root],aside,${tid('sidebar-split')}>div:first-child,${tids('conversation-row-sidebar|project-header')},[${HC}],[data-op-thought="1"],.ag-prism-thought-overlay,.ag-cs-conv-aura-host,.ag-cs-crab,.ag-cs-prism-rim-cv,.ag-anim-icon,.ag-cs-thinking-spark,[data-agy-hans-ui],#agy-theme-switcher,#agy-theme-menu,#antigravity-quota-widget,#antigravity-translation-audit,#ag-usage-monitor-capsule,#ag-usage-monitor-portal`;
  const SCS = `${tid('side-question-panel')},${tid('side-question-tab-content')},[data-side-panel-body],${FC},.agy-floating-composer-pill,${CV},${CS}`;
  const AF = [CA, 'data-tab-id', 'data-active-tab-id', 'data-side-panel-maximized', 'data-mode'];
  const KS = Z('motion|light-preset|telemetry|palette|accent|corners|code-font|target-fps|lang|ignore-rm|win-blur|theme|telemetry-speed-card|telemetry-card-order|telemetry-metrics|telemetry-vial-mode').map((k) => AC + k);
  const HPV = Z('mode|motion|light|preset|crit|pal|accent|corners|warn|wp').map((k) => DA + PV + k), HV = Z('g0|ac|em|sl|pv-tint|pv-pct').map((k) => '--' + k);
  const FW = ['five', 'week'], I0 = [CX + 'percent', 'tps', CX + 'tokens', CX + 'model', CX + 'summary', 'five-balance', 'week-balance'];
  const BA = `#${PI},[${PA}],[${FA}="1"]`, EDS = '[data-lexical-editor="true"],[contenteditable="true"],textarea', CSEL = `${S1},[${IA}="1"],.pv-btn,.pv-acts,.pv-cmp,.pv-rail,.pv-bw,.pv-cb,.pv-qt`;
  const HATTRS = Object.freeze({ [FA]: '1', [PA]: 'true', 'data-ag-owned': '1', 'data-ag-no-i18n': '', translate: 'no', 'data-no-translate': 'true', 'data-ag-localization-skip': 'true', 'data-agy-no-translate': 'true', 'data-antigravity-zh-skip': '1', 'data-agi18n-ignore': 'true' });

  const scOf = (w) => w?.__agCsTelemetrySpeedCard || G?.__agCsTelemetrySpeedCard || scD;
  const isSwarmContainer = (el) => {
    if (!el) return false;
    const t = gA(el, 'data-testid');
    return Boolean((t && SWARM_TESTID_RE.test(t)) || hA(el, 'data-swarm-worker-id'));
  };
  const isSubagentContainer = (el) => {
    if (!el) return false;
    const t = gA(el, 'data-testid');
    return Boolean((t && SUBAGENT_TESTID_RE.test(t)) || hA(el, 'data-subagent-id') || hA(el, 'data-swarm-worker-id'));
  };
  const findSubagentContainer = (node) => {
    const direct = cl(node, SUBAGENT_CONTAINER_SEL);
    if (isSubagentContainer(direct)) return direct;
    for (let cur = node, depth = 0; cur && depth < 128; cur = cur.parentElement, depth++) {
      if (isSubagentContainer(cur)) return cur;
    }
    return null;
  };
  const normScopeKey = (raw) => (iS(raw) ? raw.trim().toLowerCase() : '');
  const isRemoteHost = (win, doc, lastMetricsMap, lastSnap) => Boolean(
    lastMetricsMap?.remote ||
    win?.__agPrismRemoteAuthority ||
    REMOTE_SCOPE_RE.test(gA(doc?.documentElement, 'data-ag-prism-scope') || '') ||
    REMOTE_SCOPE_RE.test(lastSnap?.scopeKey || '') ||
    REMOTE_LOC_RE.test((win?.location?.href || '') + (win?.location?.search || '')) ||
    REMOTE_TITLE_RE.test(String(doc?.title || ''))
  );
  const resolveScopeKey = (win, doc, lastSnap) => {
    const attrScope = normScopeKey(gA(doc?.documentElement, 'data-ag-prism-scope'));
    if (attrScope) return attrScope;
    const auth = normScopeKey(win?.__agPrismRemoteAuthority);
    if (auth) return REMOTE_SCOPE_RE.test(auth) ? auth : `remote:${auth}`;
    const snapScope = normScopeKey(lastSnap?.scopeKey);
    if (isRemoteHost(win, doc, null, null)) return REMOTE_SCOPE_RE.test(snapScope) ? snapScope : 'remote:host';
    return snapScope;
  };
  const isCompatibleScopeKey = (scopeA, scopeB) => {
    const a = normScopeKey(scopeA), b = normScopeKey(scopeB);
    if (!a || !b) return true;
    if (a === 'remote:host') return REMOTE_SCOPE_RE.test(b);
    if (b === 'remote:host') return REMOTE_SCOPE_RE.test(a);
    if (REMOTE_SCOPE_RE.test(a) || REMOTE_SCOPE_RE.test(b)) return a === b;
    return true;
  };
  const stripSnapSpeed = (snap) => (snap?.speed ? { ...snap, speed: null } : snap);
  const classifyTelemetryScope = (node, win, doc, sqHelper, lastMetricsMap, lastSnap) => {
    const ownSub = findSubagentContainer(node);
    const scSubFn = scOf(win)?.findSubagentContainer;
    const extSub = !ownSub && iF(scSubFn) && !scSubFn.__prismStateDelegate ? cT(() => scSubFn(node)) : null;
    const subEl = ownSub || extSub || null;
    const isRemote = isRemoteHost(win, doc, lastMetricsMap, lastSnap);
    const scopeKey = resolveScopeKey(win, doc, lastSnap);
    if (subEl) {
      const kind = isSwarmContainer(subEl) ? 'swarm' : 'subagent';
      return { kind, isSide: true, isIsolated: true, isRemote, scopeKey, container: subEl };
    }
    if (cT(() => sqHelper?.isSidePanelNode?.(node))) {
      return { kind: 'side', isSide: true, isIsolated: true, isRemote, scopeKey, container: null };
    }
    return { kind: isRemote ? 'remote' : 'main', isSide: false, isIsolated: false, isRemote, scopeKey, container: null };
  };
  const canInheritMainSnapshot = (scope, multiMain) => Boolean(scope && !scope.isIsolated && !multiMain);
  const rTimeout = (p, ms) => new Promise((rs) => { const k = later(() => rs(0), ms, 0), dn = (v) => (clrT(k), rs(v || 0)); Promise.resolve(p).then(dn, () => dn(0)); });
  const uS = (r) => { const u = bI(r, 'usage-dashboard'); return u && sh(u.firstElementChild || u.firstChild); };
  const cSr = (r) => r && qa(uS(r), S1).concat(qa(r, CSEL)).forEach((e) => e.remove());
  const layers = (u, x, p) => { const t = cp(+u || 0, 0, 1); if (!t) return [0, 0, 0]; const s = mn(t * 0.34, cp(14e3 / (x > 0 ? x : 512e3), 0.02, 0.12)), r = t - s, m = +p?.modelSeconds || 0, w = +p?.toolSeconds || 0, l = r * (m + w > 0.05 ? cp(w / (m + w), 0.16, 0.42) : 0.24); return [s, r - l, l]; };
  const sTier = (c, w, ks) => { while (c < ks.length && w < ks[c]) c++; while (c > 0 && w >= ks[c - 1] + 12) c--; return c; };
  const isConn = (d, e) => !!(e && e.isConnected !== !1 && (e.isConnected === !0 || ((e.parentNode || e.parentElement) && (!d || !iF(d.getElementById) || !e.id || iF(d.querySelectorAll) || [0, e].includes(d.getElementById(e.id) || 0)))));
  const isVis = (e, cc) => { for (let x = e, i = 0; x && (x.nodeType == null || x.nodeType === 1) && i < 16; x = x.parentElement, i++) if (x.hidden || x.inert || hA(x, 'hidden') || hA(x, 'inert') || gA(x, 'aria-hidden') === 'true' || x.style?.display === 'none' || x.style?.visibility === 'hidden' || (cc && (x.classList?.contains?.('hidden') || ` ${x.className || ''} `.includes(' hidden ')))) return !1; return !!e; };
  const isConv = (d, w, a) => { if (!d || cl(a, '.agy-home')) return !1; const h = qs(d, HS); if (h && (isVis(h) || qa(d, HS).some((e) => e !== h && isVis(e)))) return !1; const p = w?.location?.pathname; return !(iS(p) && p && !/\/c\/[0-9a-f-]{8,}/i.test(p) && !cl(a, CS) && !qs(d, `${CV},${CS},${FC}`)); };
  const findExt = (d) => (!d ? [] : [d.getElementById?.(BI), ...qAll(d, `[data-ag-pulse-bar="true"],[id^="${BI}"]`)].filter((e, i, a) => e && a.indexOf(e) === i && (!i || ('' + (e.id || '')).startsWith(BI) || gA(e, 'data-ag-pulse-bar') === 'true')));
  const useExt = (d, b, ab0) => !!(b && gA(b, FA) !== '1' && isConn(d, b) && gA(b, HA) !== '1' && gA(b, 'data-layout') !== 'blocked' && b.hidden !== !0 && b.style?.display !== 'none' && (ab0 || !d?.body || (b.parentElement !== d.body && b.parentNode !== d.body)) && !cl(b, '.agy-home'));
  const hidAnc = (e) => !e || !isVis(e, !0) || !!cl(e, HAS);
  const findAnc = (d, w, kC, one) => {
    if (!d || (!kC && !isConv(d, w))) return [];
    const okF = (f) => f && !hidAnc(f) && (kC || isConv(d, w, f)), iF0 = (e) => /\bagy-composer-footer\b/.test('' + (e.className || ''));
    if (one && okF(qs(d, FT))) return [1];
    const o = [], sn = new Set(), bm = new Map();
    for (const ft of qAll(d, FT)) { if (sn.has(ft) || !okF(ft)) continue; if (one) return [ft]; const bx = cl(ft, IB), pv = bx && bm.get(bx); if (pv) { iF0(ft) && !iF0(pv) && (o[o.indexOf(pv)] = ft, sn.delete(pv), sn.add(ft), bm.set(bx, ft)); continue; } bx && bm.set(bx, ft); sn.add(ft); o.push(ft); }
    if (!o.length) for (const mb of qAll(d, MS)) { const a = mb?.parentElement, c = a && ('' + (a.className || '')).trim(); if (a && !hidAnc(mb) && !(c && /\bmin-w-0\b/.test(c) && !/\b(?:flex|inline-flex|agy-composer-footer)\b/.test(c)) && (kC || isConv(d, w, mb)) && !sn.has(a) && (sn.add(a), o.push(a), one)) break; }
    return o;
  };
  const insBar = (a, el) => { if (!a || !el) return !1; const k = a.children || [], l = /\bagy-composer-footer\b/.test('' + (a.className || '')) && k.length >= 2 && k[k.length - 1]; return l && l !== el && iF(a.insertBefore) ? (a.insertBefore(el, l), !0) : (ap(a, el), !0); };
  const ignNd = (n) => { const e = n?.nodeType === 1 ? n : n?.parentElement; if (!e || /^(BODY|HTML)$/.test(e.tagName)) return !1; const f = e.firstElementChild; return !!(hA(e, HC) || hA(f, HC) || hA(f?.firstElementChild, HC) || (hA(e, 'data-base-ui-portal') && qs(e, `[${HC}]`)) || (!cl(e, FT) && cl(e, IGN))); };
  const hasMax = (d) => !!(d && (qs(d, '[data-side-panel-maximized="true"],[data-side-panel-maximized="1"],[data-side-panel-maximized=""]') || (hA(d.documentElement, 'data-side-panel-maximized') && !/^(false|0)$/.test(gA(d.documentElement, 'data-side-panel-maximized')))));
  const subMo = (id, root, opt, fn, pri, w, d) => { const b = w?.__agDomBus || w?.__agPrismDomBus; if (b?.subscribe) return { disconnect: b.subscribe(id, fn, { doc: d, win: w, priority: pri, observeOptions: opt }) }; if (!iF(w?.MutationObserver) || !root) return null; const mo = new w.MutationObserver(fn); cT(() => mo.observe(root, opt)); return mo; };
  const syncZ = (h, o) => { const s = h?.style; o ? (sA(h, 'data-pv-open', '1'), s?.setProperty?.('z-index', '9999', 'important')) : (rA(h, 'data-pv-open'), s?.removeProperty?.('z-index')); };
  const isBlur = (d, wb) => !!(d?.hidden || gA(d?.documentElement, 'data-ag-cs-win-blur') === '1' || wb);
  const mkBag = () => ({ nav: { lHr: '', lUC: '', pNC: null, pNE: 0, pNA: 0, nEp: 0, pNS: new Set() }, qBox: { q: null }, snapByCid: new Map(), pending: new Map(), late: new Map(), infFb: new Map(), lastFb: new Map(), mainCidByHost: new WeakMap(), scopeKeyByHost: new WeakMap(), hostSnap: new WeakMap(), lastMainCid: null, lastUrlCid: '', pxMode: !1, reqSeq: 0, envOff: null, envSubs: new Set(), winBlur: !1 });
  const getBag = (w) => (!w ? mkBag() : (w[SKB] ||= mkBag())), getLast = (w, b) => (w ? (w[LK] ||= new Map()) : b.lastFb), getInf = (w, b) => (w ? (w[IFK] ||= new Map()) : b.infFb);
  const subEnv = (w, d, cb) => {
    if (!w || !d || !iF(cb)) return () => {};
    const b = getBag(w), es = (b.envSubs ||= new Set()); es.add(cb);
    if (!b.envOff && iF(w.addEventListener)) {
      const fire = (k, v) => [...es].forEach((f) => cT(() => f(k, v)));
      const os = [on(w, 'blur', () => (b.winBlur = !0, fire('blur', !0))), on(w, 'focus', () => (b.winBlur = !1, fire('focus', !1))), on(d, 'visibilitychange', () => (d.hidden || (b.winBlur = !1), fire('vis', !!d.hidden))), on(w, 'ag-prism-wp-vars-updated', () => (cT(() => w.__agPrismCapsuleSkin?.invalidateWpCache?.(d)), fire('wp', null)))];
      b.envOff = () => os.forEach(cT);
    }
    return () => { es.delete(cb); !es.size && b.envOff && (cT(b.envOff), b.envOff = null); };
  };
  const isLE = (w, s) => scOf(w)?.isLocalEst?.(s) ?? !!(s?.connection === LE || s?.source === LE);
  const isValidScopedSnap = (w, scopeOrCid, s, p) => {
    if (!iO(s)) return false;
    const isScopeObj = iO(scopeOrCid);
    const cid = isScopeObj ? (iS(scopeOrCid.cid) ? scopeOrCid.cid : null) : (iS(scopeOrCid) ? scopeOrCid : null);
    const snapCid = s.speed?.conversationId;
    if (snapCid && snapCid !== cid) return false;
    if (isScopeObj) {
      if (scopeOrCid.isIsolated && !cid && s.speed) return false;
      if (s.speed && !isCompatibleScopeKey(scopeOrCid.scopeKey, s.scopeKey)) return false;
    }
    const prevStaleScope = Boolean(isScopeObj && scopeOrCid.scopeKey && p?.scopeKey && !isCompatibleScopeKey(scopeOrCid.scopeKey, p.scopeKey));
    const effPrev = prevStaleScope ? null : p;
    if (effPrev && s.speed && effPrev.speed && !isCompatibleScopeKey(effPrev.scopeKey, s.scopeKey)) return false;
    return scOf(w)?.isValidSnap?.(cid, s, effPrev) ?? (!effPrev || !isLE(w, s) || isLE(w, effPrev));
  };
  const isValidSnap = (w, c, s, p) => isValidScopedSnap(w, c, s, p);
  const resolveScopedFallbackSnap = (scope, cid, opts) => {
    const o = opts || {};
    const validCid = iS(cid) && GRE.test(cid) ? cid : null;
    if (validCid) {
      const cached = o.snapByCid?.get?.(validCid) || null;
      if (cached && isValidScopedSnap(o.win, scope ? { ...scope, cid: validCid } : validCid, cached, null)) return cached;
      return o.estFn ? o.estFn(o.scopeNode, validCid) : null;
    }
    if (scope?.isIsolated) return null;
    if (canInheritMainSnapshot(scope, o.multiMain) && o.mainSnap) {
      const ms = o.mainSnap;
      if (!isCompatibleScopeKey(scope.scopeKey, ms.scopeKey) || ms.speed?.conversationId) {
        return ms.groups?.length ? stripSnapSpeed(ms) : (o.estFn ? o.estFn(o.scopeNode, cid) : null);
      }
      return ms;
    }
    return o.estFn ? o.estFn(o.scopeNode, cid) : null;
  };
  const eSn = (w, d, lsMap, n = null, cid = '') => {
    const sc = cl(n, SCS) || d, t0 = nw(), ck = cid || '', c = sc && lsMap?.get?.(sc);
    if (c && c.cid === ck && t0 - c.at < 5e3) return c.snap;
    let model = 'Gemini 4', ch = 0;
    cT(() => { const tr = qs(sc, MS) || qs(d, MS), ts = qsa(sc && sc !== d ? sc : qs(d, CV), tids('planner-response-text|agent-response|user-message-bubble')); model = gA(tr, 'aria-label') || tr?.textContent?.trim() || model; if (ts?.length) { const k = mn(4, ts.length); let s = 0; for (let i = ts.length - k; i < ts.length; i++) s += (ts[i].textContent || '').length; ch = rd((s / k) * ts.length); } });
    const u = mx(4200, rd(ch / 3.2) + 8400), snap = scOf(w)?.buildEstSnap?.(model, u, t0) || { connection: LE, speed: { model, totalTokens: u, context: { model, usedTokens: u, sampledAt: t0 } }, groups: [] };
    sc && lsMap?.set?.(sc, { cid: ck, at: t0, snap }); return snap;
  };
  const clearPend = (w, b) => { b.pending.forEach((p) => { clrT(p.timer); cT(() => p.onSettle?.()); cT(() => p.resolve(null)); }); b.pending.clear(); b.late.clear(); getInf(w, b).clear(); };
  const iBy = (o) => !!(o?.force || o?.freshContext || o?.quotaRefresh), pMax = (o) => (iN(o?.maxAgeMs) && o.maxAgeMs > 0 ? o.maxAgeMs : 0);
  const reqBr = (w, cid, inc, tMs) => {
    const br = w?.__agPrismMetricsBridge, inp = { conversationId: cid, force: !1, includeConversations: inc, ...(cid ? {} : { selectLatest: !1 }) };
    if (iF(br?.getMetrics)) return rTimeout(cT(() => br.getMetrics(inp)), tMs);
    if (!iF(w?.[CK])) return Promise.resolve(0);
    const id = 9e8 + ++getBag(w).reqSeq, oR = w[RK];
    return new Promise((rs) => {
      let d = 0, tm;
      const fin = (v) => d || ((d = 1), clrT(tm), w[RK] === wr && (oR ? (w[RK] = oR) : delete w[RK]), rs(v || 0));
      const wr = (xi, v) => (xi !== id ? oR?.call && oR(xi, v) : fin(v));
      tm = later(() => fin(0), tMs, 0); w[RK] = wr; try { w[CK](JSON.stringify({ id, input: inp })); } catch { fin(0); }
    });
  };
  const rSF = (w, bag, key, inp, scN, o) => {
    const sf = getInf(w, bag), lm = getLast(w, bag), cid = iS(inp?.conversationId) ? inp.conversationId : '', inc = inp?.includeConversations !== !1, k0 = cid + ':0', k1 = cid + ':1', rk = cid ? (inc ? k1 : k0) : `${key}:${+inc}`, by = iBy(inp), mA = pMax(inp);
    if (!by) {
      const lr = mA && lm.get(cid);
      if (lr?.snap && !isLE(w, lr.snap) && (!inc || lr.inc) && nw() - lr.at < mA) return Promise.resolve(scOf(w)?.syncQuotaGroups?.(lr.snap, bag.qBox, !1) || lr.snap);
      const hk = sf.has(k1) ? k1 : !inc && sf.has(k0) ? k0 : sf.has(rk) ? rk : '', h = hk && sf.get(hk);
      if (h) return new Promise((r) => { let d = 0, tm = later(() => f(0, 1), o.isCold(cid) && !mA ? 16500 : 4600, 0), f = (v, dl) => d || ((d = 1), clrT(tm), dl && sf.get(hk) === h && sf.delete(hk), r(v || o.fb(cid, scN))); Promise.resolve(h).then((v) => f(v, !v), () => f(0, 1)); });
    }
    let st = !1, p = null; const dn = () => !st && ((st = !0), p && sf.get(rk) === p && sf.delete(rk)), si = iO(inp) ? { ...inp } : {}, qCid = (delete si.usageSync, delete si.maxAgeMs, iS(si.conversationId) ? si.conversationId : null), fb = () => o.fb(qCid, scN);
    o.bindHook?.(); qCid || (si.selectLatest ??= !1);
    !iBy(si) && !si.includeUsage && !iS(si.lastSig) && ((lr) => (si.lastSig = lr?.sig && lr.snap && (!inc || lr.inc) ? lr.sig : '') && (si[QC] = lr.snap[QC]))(lm.get(qCid || ''));
    p = !w || !iF(w[CK]) ? (dn(), Promise.resolve(o.est(scN, qCid))) : new Promise((rs) => {
      if (bag.pending.size >= mx(8, (o.instN || 0) * 3)) return dn(), rs(fb());
      const id = ++bag.reqSeq; let tm = null;
      const fail = (lt) => (clrT(tm), lt && qCid && lru(bag.late, id, { cid: qCid, at: nw() }, 16), bag.pending.delete(id), dn(), rs(fb()));
      tm = later(() => fail(1), o.isCold(qCid) && !mA ? 16e3 : si.force || si.quotaRefresh ? 1e4 : 4500, 0);
      bag.pending.set(id, { resolve: rs, timer: tm, cid: qCid, context: lm[QC], onSettle: dn, syncUi: !!o.syncUi, inc, ne: bag.nav.nEp, side: !!o.side });
      try { w[CK](JSON.stringify({ id, input: si })); } catch { fail(0); }
    });
    st || (sf.set(rk, p), Promise.resolve(p).then(dn, dn)); return p;
  };
  const resCid = (h, w, d, nav, ml, sq, prevCid, hs, isSide, scopeOpt) => {
    const sc = scOf(w), b = getBag(w), uc = sc?.extractUrlCid?.(w) || '', c = sc?.resolveHostCid?.(h, w, d, nav, ml, sq) ?? null;
    const curScope = scopeOpt?.scopeKey || resolveScopeKey(w, d, null);
    const prevHostScope = h && b.scopeKeyByHost?.get?.(h);
    const scopeFlipped = Boolean(prevHostScope && !isCompatibleScopeKey(prevHostScope, curScope));
    if (h && b.scopeKeyByHost) b.scopeKeyByHost.set(h, curScope);
    if (scopeFlipped && h) b.mainCidByHost.delete(h);
    if (c && iS(c) && GRE.test(c)) {
      if (!isSide) { if (h) b.mainCidByHost.set(h, c); b.lastMainCid = c; b.lastUrlCid = uc; }
      return c;
    }
    if (c === null && !isSide && !scopeFlipped) {
      const keep = (prevCid && GRE.test(prevCid) && prevCid) || (h && b.mainCidByHost.get(h)) || null;
      if (keep) {
        const cvC = gA(cl(h, CV) || qs(d, CV), CA), left = !uc && b.lastUrlCid === keep; b.lastUrlCid = uc;
        if (!(uc && uc !== keep) && !left && !(cvC && GRE.test(cvC) && cvC !== keep) && (hasMax(d) || ml || hs || (uc && uc === keep))) return keep;
        if (h) b.mainCidByHost.delete(h);
      }
    }
    if (!isSide) b.lastUrlCid = uc;
    return null;
  };
  const resolveTelemetryScope = (h, w, d, nav, ml, sq, prevCid, hs, lastMetricsMap, lastSnap) => {
    const scope = classifyTelemetryScope(h, w, d, sq, lastMetricsMap, lastSnap);
    const cid = resCid(h, w, d, nav, ml || scope.isIsolated, sq, prevCid, hs, scope.isIsolated, scope);
    return { ...scope, cid };
  };
  const resetBag = (w) => {
    const b = w?.[SKB]; if (!b) return;
    clearPend(w, b); [b.snapByCid, b.lastFb, b.nav.pNS].forEach((m) => m.clear());
    b.qBox.q = b.lastMainCid = b.nav.pNC = null; b.lastUrlCid = b.nav.lHr = b.nav.lUC = ''; b.pxMode = !1; b.nav.pNE = b.nav.pNA = b.nav.nEp = 0; w[LK]?.clear?.();
  };
  const _u = [mx, mn, rd, ab, pF, nw, fN, gA, sA, rA, setA, rmA, gp, sp, rp, tx, qs, qa, cl, cT, bI, ap, ib, c6, s6, sh, cp, fx, okN, fK, fS, fR, uS, cSr, SKM, BK, EB, PLK, LK, CK, DA, AP, AC, SA, IA, S1, CA, CS, CV, IB, MS, HS, CX, QT, PV, MF, EM, FW, I0, BA, EDS, SCS, HPV, HV, KS, AF, on, clrT, later, hA, qsa, qAll, lru, tid, tids, iF, iS, iO, iN, BI, PI, PA, FA, HA, LE, FT, FC, GRE];
  return { _u,
    HOST_ATTRS: HATTRS, SUBAGENT_CONTAINER_SEL, REMOTE_SCOPE_RE,
    computeLayerRatios: layers, stepTier: sTier, isConnectedNode: isConn, isConversationView: isConv,
    findExtBars: findExt, usableExtBar: useExt, findComposerAnchors: findAnc, safeInsertBar: insBar,
    shouldIgnoreMutationNode: ignNd, hasSidePanelMaximized: hasMax, subMo, syncOpenHostZIndex: syncZ,
    isDocBlurred: isBlur, getBag, getLastMap: getLast, getInflightMap: getInf,
    isSwarmContainer, isSubagentContainer, findSubagentContainer, isRemoteHost, resolveScopeKey,
    isCompatibleScopeKey, stripSnapSpeed, classifyTelemetryScope, canInheritMainSnapshot,
    resolveScopedFallbackSnap, isValidScopedSnap, resolveTelemetryScope,
    resolveHostCidStable: resCid, resetBag, clearPending: clearPend, subscribeEnvEvents: subEnv,
    rTimeout, isLocalEst: isLE, isValidSnap, estimateSnap: eSn, requestBridgeMetrics: reqBr, fetchMetricShared: rSF,
  };
});
