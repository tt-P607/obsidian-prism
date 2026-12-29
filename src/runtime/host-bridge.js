// Obsidian Prism — Unified read-only host bridge (window.__agHostBridge)
(function (G, f) {
  try { G?.__agHostBridge?.dispose?.(); } catch {}
  const a = f(G);
  if (G) G.__agHostBridge = a;
  if (typeof window < 'u' && window !== G) window.__agHostBridge = a;
  if (typeof module == 'object' && module.exports) module.exports = a;
})(typeof globalThis < 'u' ? globalThis : typeof window < 'u' ? window : this, function (G, S = String, T = (f) => { try { return f(); } catch {} }, isF = (v) => typeof v == 'function') {
  /*__HB_BODY_START__*/
  const MC = 500, RK = '__agPrismStoreRef', FK = '__reactFiber$', CK = '__reactContainer$', LK = '__reactInternalInstance$', NI = -1e12,
    D_ = (d) => d || G.document, W_ = (d) => d?.defaultView || G.window || G, ga = (e, k) => e?.getAttribute?.(k),
    gs = (x) => (isF(x?.getState) ? x : 0), tr = (x) => S(x || '').trim(), kc = Object.create(null),
    ST_A = '[data-testid="conversation-view"]', ST_B = '[data-testid="conversation-row-sidebar"]',
    ST_SEL = ST_A + ',[data-testid="agent-input-box"],' + ST_B + ',[data-testid="new-conversation-button"],[data-testid="home-greeting"]';
  let ma = NI, cd, cp = '', cv = '', ca = NI, bo = 0, lt = '', fkH = 0, fkS = 0, stH = 0, stB = 0, stC = 0, cH = 0, cR = 0;
  const rd = (w) => { const r = w?.[RK] || G[RK]; return gs(r) || gs(T(() => r?.deref?.())) || null; },
    wr = (w, s) => {
      if (!gs(s)) return null;
      const v = (G.WeakRef && T(() => new G.WeakRef(s))) || s;
      return T(() => { if (w) w[RK] = v; G[RK] = v; }), (ma = NI), s;
    },
    getFiber = (el, pf) => {
      if (!el || typeof el != 'object') return null;
      const p = pf || FK, al = p === FK ? LK : p === CK ? FK : '', k = kc[p] || (al && kc[al]);
      if (k && el[k] !== void 0) return fkH++, el[k] || null;
      fkS++;
      for (const c of T(() => Object.keys(el)) || []) if (c.startsWith(p) || (al && c.startsWith(al))) return (kc[c.startsWith(p) ? p : al] = c), el[c] || null;
      return null;
    },
    findFiberUp = (el, fn, md = 24) => {
      for (let f = getFiber(el), d = 0, r; f && d < md && isF(fn); f = f.return, d++) if ((r = fn(f, d))) return r === !0 ? f : r;
      return null;
    },
    pk = (f) => {
      const p = f.memoizedProps;
      let h = gs(p?.store) || gs(p?.value?.store);
      for (let d = !h && f.dependencies?.firstContext; d && !h; d = d.next) h = gs(d.memoizedValue?.store);
      return h || null;
    },
    getStore = (rx, o) => {
      const d = D_(rx), w = W_(d), n = Date.now();
      if (!o?.force) { const h = rd(w); if (h) return stH++, h; if (n - ma < MC) return stC++, null; }
      if (!d) return (ma = n), null;
      stB++;
      const rt = d.getElementById?.('root') || d.body?.firstElementChild || d.documentElement?.firstElementChild,
        rf = getFiber(rt, CK) || getFiber(rt), s0 = rf?.current || rf?.stateNode?.current || rf;
      if (s0) for (let sn = new Set(), q = [s0], i = 0, f, h; i < q.length && i < 6e3; i++) {
        if (!(f = q[i]) || typeof f != 'object' || sn.has(f)) continue;
        sn.add(f);
        if ((h = pk(f))) return wr(w, h);
        f.child && q.push(f.child); f.sibling && q.push(f.sibling);
      }
      for (const a of T(() => d.querySelectorAll?.(ST_SEL)) || []) {
        const h = findFiberUp(a, pk, 48);
        if (h) return wr(w, h);
      }
      return (ma = n), null;
    },
    getThemeId = (rx) => {
      const d = D_(rx), w = W_(d);
      return tr(ga(d?.documentElement, 'data-ag-theme-id') || (w.__agPrismBootCfg || G.__agPrismBootCfg)?.themeId || T(() => (w.__agPrism || G.__agPrism)?.getState?.()?.cfg?.themeId)).toLowerCase() || 'classic';
    },
    getActiveCascadeId = (rx, o) => {
      const d = D_(rx), w = W_(d), pn = S(w.location?.pathname || ''), n = Date.now();
      if (!o?.force && d === cd && pn === cp && n - ca < 32) return cH++, cv;
      cR++;
      const m = /\/c\/([^/?#]+)/i.exec(pn), q = (s) => T(() => d.querySelector?.(s));
      let c = (m && (T(() => decodeURIComponent(m[1])) || m[1])) || '';
      if (!c && d) {
        const v = q(ST_A), x = tr(v && ga(v, 'data-cascade-id'));
        c = (x !== 'conversation' && x) || (v && findFiberUp(v, (f) => { const p = f.memoizedProps || f.pendingProps, id = p?.cascadeId || p?.conversationId; return typeof id == 'string' && tr(id); }, 36)) || tr(ga(q(ST_B + '[data-selected="true"]'), 'data-cascade-id')) || tr(T(() => rd(w)?.getState?.()?.conversation?.convoState?.cascadeId));
      }
      return (cd = d), (cp = pn), (cv = c), (ca = n), c;
    },
    invalidate = (s) => {
      const a = !s || s === 'all';
      if (a || s === 'store') ma = NI, s && T(() => { delete W_()[RK]; delete G[RK]; });
      if (a || s === 'cid') ca = NI, cv = '';
      if (a || s === 'fiber') for (const k in kc) delete kc[k];
    },
    attachDomBus = (b) => {
      bo && T(bo); bo = 0;
      const t = b || G.__agPrismDomBus || G.__agDomBus;
      return !!(bo = isF(t?.subscribe) && T(() => t.subscribe('host-bridge', (rs) => {
        for (const { attributeName: x } of rs) if (x === 'data-ag-theme-id') { const nx = getThemeId(); if (nx !== lt) lt = nx, ca = NI; } else if (x === 'data-cascade-id' || x === 'data-selected') ca = NI;
      }, { attributes: !0, attributeFilter: ['data-ag-theme-id', 'data-cascade-id', 'data-selected'], childList: !1, priority: 'high' })));
    };
  return {
    __v: 1, MISS_COOLDOWN_MS: MC, getFiber, findFiberUp, getStore, getThemeId, getActiveCascadeId, attachDomBus, invalidate,
    getProps: (el) => { const f = getFiber(el); return f?.memoizedProps || f?.pendingProps || null; },
    setStore: (s, d) => wr(W_(D_(d)), s),
    isExternalTheme: (rx) => getThemeId(rx) !== 'classic',
    clearCaches: () => (invalidate('all'), (lt = '')),
    dispose: () => (bo && T(bo), (bo = 0), invalidate('all'), (lt = ''), (fkH = fkS = stH = stB = stC = cH = cR = 0)),
    getStats: () => ({ fiberKeyHits: fkH, fiberKeyScans: fkS, storeHits: stH, storeBfsScans: stB, storeMissCooldownSkips: stC, activeCidHits: cH, activeCidReads: cR, hasStoreRef: !!rd(W_()), cachedPrefixes: Object.keys(kc) }),
  };
  /*__HB_BODY_END__*/
});
