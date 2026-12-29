// Physical vial & quota popover runtime controller sharing telemetry-shared-state.js (Ch13)
(function (r, f) {
  const m = typeof module === 'object' && module.exports, a = f(r, m ? require('./telemetry-shared-state.js') : r?.__agPrismTelemetryState);
  if (r) r.__agCsPulseVialRuntime = a;
  if (typeof window < 'u' && window && window !== r) window.__agCsPulseVialRuntime = a;
  if (m) module.exports = a;
})(typeof globalThis < 'u' ? globalThis : typeof window < 'u' ? window : this, function (G, ST) {
  'use strict';
  let cur = null;
  function createBridge(opts = {}, BN = {}) {
    const W = opts.win || G, allowM = opts.allowMultiple, Q = opts.doc || W.document, noP = opts.autoPoll === !1;
    const S = ST || W.__agPrismTelemetryState || G.__agPrismTelemetryState;
    const [mx, mn, rd, ab, pF, nw, fN, gA, sA, rA, setA, rmA, gp, sp, rp, tx, qs, qa, cl, cT, bI, ap, ib, c6, s6, sh, cp, fx, okN, fK, fS, fR, uS, cSr, SKM, BK, EB, PLK, LK, CK, DA, AP, , SA, IA, S1, CA, CS, CV, IB, MS, HS, CX, QT, PV, MF, EM, FW, I0, BA, EDS, SCS, HPV, HV, KS, AF, on0, clrT, later] = S._u;
    const [AH, AM, AL, APP, AR, AK, AA, AO, AW, AV] = HPV, [MO, LP, TL, PL, AT, CN, , TF, LG, IR, WB] = KS;
    if (!allowM) { if (cur) return cur.sync(), cur; [W, G].forEach((x) => cT(() => x?.[BK]?.destroy?.())); }
    const de = () => Q?.documentElement, ra = (i) => gA(de(), KS[i]), rA0 = (k) => gA(de(), k), bag = S.getBag(W), ms = mx(250, +opts.pollIntervalMs || 2e3), rAF = W.requestAnimationFrame?.bind(W);
    const dp = (k, f) => f || W[k] || G[k], skM = () => dp('__agPrismCapsuleSkin', opts.skin) || BN.K0, scM = () => dp('__agCsTelemetrySpeedCard'), sqM = () => dp('__agCsSideQuestionCid');
    const stg = () => opts.storage || W.localStorage, lay = () => dp(PLK, opts.cardLayout), pM = () => scM()?.parseMetrics?.(ra(14)) || null;
    const lI = () => scM()?.localeIndex?.(rA0(LG), W) ?? 2, T = (i) => BN.L0[i][lI()] ?? BN.L0[i][2], TP = (i) => BN.LP0[i][lI()] ?? BN.LP0[i][2];
    const rVm = (v) => (/^(bar|vial)$/.test(v) ? v : ''), gE = (k, s, d) => (v => (s.split('|').includes(v) ? v : d))(rA0(k));
    const gM = () => (cT(() => W.__agPrismReducedMotion?.() ?? (rA0(IR) !== '1' && W.matchMedia?.('(prefers-reduced-motion:reduce)')?.matches)) ? 'off' : gE(MO, 'off|subtle|standard', 'ultra'));
    const g1 = () => gE(PL, 'warm', 'obsidian'), gP = () => (!z.d && g1() === 'warm' ? 'alabaster' : gE(LP, 'alabaster', 'crystal')), g2 = () => gE(AT, 'cobalt|iris|amber|mono', 'follow'), g4 = () => gE(TF, '60|120|native', '180');
    const tZ = () => rA0(TL) === 'off', dead = () => t || tZ(), iBl = () => S.isDocBlurred(Q, wb), cW = () => lay()?.getCardWidth?.(R, J) ?? (J === 'vial' ? 396 : 304);
    const wS = (k, v, a) => { a && setA(de(), { [a]: v }); W.__agPrismSetting?.call && cT(() => W.__agPrismSetting(JSON.stringify({ key: k, value: v, clientEpoch: (W.__agPrismWriteEpoch = (+W.__agPrismWriteEpoch || 0) + 1) }))); };
    const mk = (t0, a, k) => { const e = Q.createElement(t0); for (const p in a) { const v = a[p]; v != null && (p === '_' ? tx(e, '' + v) : p === 'hidden' ? (e.hidden = !!v) : sA(e, p === 'c' ? 'class' : p, v)); } k?.forEach((c) => c && ap(e, c)); return e; };
    const mD = (c, k, a) => mk('div', { c: PV + c, ...a }, k), mI = (c, k, a) => ({ c: PV + c, [AP + k]: 1, [IA]: 1, ...a }), mP = (tg, k, a) => mk(tg, { [AP + k]: 1, ...a });
    const fr = () => ({ d: !0, p: 'crystal', c: 'gemini', cr: 0, sr: 0, wp: 0, ak: 0, f: 0, u: null, mx: null, m: '', rm: '', sm: '', me: '', mm: 0, t: null, l: null, tf: null, hr: null, cb: 0, rt: [0, 0, 0], hs: -1, gs: [], tu: null, g: '' });
    const sk = skM()?.createStaticSkins?.(Q, g1, g2) || new Proxy({}, { get: () => cT });
    let lVm = rVm(ra(15)), J = lVm || rVm(cT(() => stg()?.getItem(SKM))) || (opts.defaultMode === 'bar' ? 'bar' : 'vial');
    let t = !1, wb = !1, dg = !1, pxM = !1, U = null, q = 0, uTs = 0, pTm = null, cTm = null, pMs = 0, lDt = 0, pPt = 0, E = null, pf = null, R = null, C0 = null, Y = null, bt = null, cm = null, pE = null, rE = null, sl = null, bw = null, tL = null, tR = null, qE = null, qT = null, qP = null, qB = null, qR = null, qK = null;
    let sg = [], ob = null, tO = null, o1 = [], o2 = [], sQ = '', w = null, ci = null, kGen = 0, rq = 0, vP = null, vSq = 0, vCid = null, vGn = 0, lS = '', lPS = '', lQS = '', lCS = '', cUR = null, cUV = null, z = fr();
    const iV = (c0, s0, p0) => S.isValidSnap(W, c0, s0, p0), iLE = (s0) => S.isLocalEst(W, s0), hSM = bag.hostSnap, hCM = bag.mainCidByHost, vO = () => !!U?.isSettled?.(), vS = () => cT(() => U?.step(0.016)), vI = (x) => cT(() => U?.impulse(x));
    const iRm = () => !!scM()?.isRemoteHost?.(W, Q, W[LK], w), iSP = (n) => !!sqM()?.isSidePanelNode?.(n), bs = () => qa(Q, BA), mu = () => bs().filter((b) => !iSP(b)).length > 1;
    const cV = (n) => cl(n, SCS), bS = () => cV(E) || Q, bk = (n) => gA(n, 'data-layout') === 'blocked', cO = (h, c) => !!(c && !c.hidden && !bk(h) && (gA(c, 'popover') == null || cT(() => c.matches?.(':popover-open')) !== !1)), O = () => cO(E, C0), cN = () => !dead() && J === 'vial' && U && O() && !iBl();
    const B = (i) => bI(R, i), lb = (i) => tx(B(i)) || '', dS = () => I0.map(lb).join('|'), syQG = (s, f0 = !1) => scM()?.syncQuotaGroups?.(s, bag.qBox, f0) || s;
    const adE = (e, ev, f0, c, a = o1) => e?.addEventListener && a.push(on0(e, ev, f0, c)), runO = (a) => { while (a.length) cT(a.pop()); };
    const xR = () => { q && W.cancelAnimationFrame?.(q); q = uTs = 0; }, xP = () => { pTm = clrT(pTm); pMs = 0; }, xC = () => { cTm = clrT(cTm); };
    const rv = (h) => S.resolveHostCidStable(h, W, Q, null, mu(), sqM(), hCM.get(h) || ci, !!w?.speed?.context, iSP(h)), rs = (c) => { ci = c; kGen++; rq++; vP = w = vCid = null; z = fr(); sQ = lPS = lQS = ''; };
    const sf = () => {
      const c = rv(E); if (ci !== c) { ci && E && w && hSM.set(E, { cid: ci, snap: w }); rs(c); c && (hCM.set(E, c), ((mm) => mm?.cid === c && mm.snap && ig(mm.snap))(hSM.get(E))); pt(!0); } return c;
    };
    const sU = () => { if (cUR !== R) { cUR = R; cUV = uS(R); } cUV && !qs(cUV, S1) && ap(cUV, mk('style', { [SA]: 1, _: BN.U0 })); };
    const y0 = () => { if (!E) return; setA(E, { [AH]: J, [AM]: gM(), [AL]: +!z.d, [APP]: gP(), [AR]: +z.cr, [AK]: g1(), [AA]: g2(), [AO]: gE(CN, 'sharp|soft', 'balanced'), [AV]: +z.wp, ...(z.wn ? { [AW]: 1 } : {}) }); z.wn || rmA(E, AW); bk(E) || E.classList?.contains?.('icons-only') ? rp(E, 'flex-shrink') : sp(E, 'flex-shrink', '0'); sU(); };
    const k0 = (ts) => {
      q = 0; if (!cN()) return (uTs = 0);
      let fi = ({ 60: 15.2, 120: 7.5, native: 0 })[g4()] ?? 4.8;
      if (z.sr && !dg && z.hs < 0 && nw() - pPt > 650) { const vd = U?.getDebugState?.(); (fN(vd?.waveEnergy) ? !vd.fallingCount && vd.waveEnergy < 0.35 : fi < 15 && nw() - lDt > 1500) && (fi = mx(fi, 33)); }
      if (!(uTs > 0 && fi > 0 && ts - uTs < fi)) { const d0 = uTs > 0 ? cp((ts - uTs) / 1e3, 0.004, 0.05) : 0.016; uTs = ts; cT(() => U.step(d0)); }
      (q = rAF && !vO() ? rAF(k0) : 0) || (uTs = 0);
    };
    const I = (fc) => (!cN() ? xR() : (fc && U.wake?.(), !q && rAF && (fc || !vO()) && (q = rAF(k0))));
    const s0 = () => { xP(); if (dead() || noP || iBl()) return; pMs = iRm() ? (O() ? 15e3 : 20e3) : (pxM || W.agPulseHost?.__prismFallback) ? mx(ms, O() ? 2500 : z.sr ? 3e3 : 6e3) : O() ? ms : mx(ms, 3e3); pTm = later(async () => ((pTm = null), !dead() && !iBl() && (await m(1)), s0()), pMs); };
    const d0 = () => { xR(); U && (cT(() => U.dispose()), U = null); c6(sl); };
    const m0 = () => {
      if (t || J !== 'vial' || !sl) return d0(); if (U && qs(sl, 'canvas[data-vial-canvas]')) return I(0); d0();
      const cv = mk('canvas', { c: PV + 'cv', 'data-vial-canvas': 'true', width: 96, height: 220 }), bs0 = (f) => ({ isDark: z.d, streaming: z.sr, fill: cp(z.f || f, 0.06, 0.95) });
      ap(sl, cv); U = (opts.vialCore || W.__agVialCore)?.mountPhysicalWaterVial?.(cv, { doc: Q, win: W, ...bs0(0.08), reduceMotion: gM() === 'off', onWake: () => I(0), getState: () => ({ ...bs0(0.06), lightPreset: z.p, accentTone: g2(), palette: g1(), camp: z.c, critical: z.cr, maxTokens: z.mx, hoveredSlice: z.hs, ratios: z.rt }) }) || null; I(0);
    };
    const c9 = () => C0 && rp(C0, '--pv-cx'), rH = (cw = cW(), vw = W.innerWidth) => O() && cT(() => {
      const gm = { cw, dx: null, cl: 0 };
      if (vw > 0) {
        let tw = mn(cw, vw - 24), pv = gp(C0, '--pv-cx'), cu = pF(pv) || 0, cr = cl(E, '.surface-composer-card,' + IB)?.getBoundingClientRect?.(), mR = cr?.right > 0 ? mn(vw - 12, cr.right) : vw - 12, lx = pF(C0.style.left);
        if (!fN(lx)) { const rx = pF(C0.style.right); if (fN(rx)) lx = vw - rx - tw; else { const rc = C0.getBoundingClientRect?.(); rc?.width > 0 && (rc.left || rc.top) && (tw = rc.width, lx = rc.left - cu); } }
        if (fN(lx)) { const dx = rd(cp(lx, 12, mx(12, mR - tw)) - lx); dx ? ab(dx - cu) > 1 && (gm.dx = dx) : pv && (gm.cl = 1); }
      }
      return gm;
    }) || null;
    const wH = (gm) => (gm ? (setA(C0, { [AP + 'card-width']: gm.cw }), gm.dx !== null ? sp(C0, '--pv-cx', gm.dx + 'px') : gm.cl && c9()) : c9()), h = () => wH(rH());
    const lA = (cs, s = pM()) => ({ sr: R, cd: C0, hd: Y, bw, qE, doc: Q, win: W, storage: stg(), lang: ra(8), st: z, rE, qK, kS: fK, fS, T, cs, cfgOrder: ra(13) ?? '', cfgItems: s ? { speed: s.has('speed'), ttft: s.has('ttft'), cache: s.has('cache') || s.has('tokens') } : null, onOrderChange: (o) => wS('telemetryCardOrder', '' + (o ?? ''), KS[13]), onRelayout: h, onOpenDock: () => (W.__agPrismDock || G.__agPrismDock)?.open?.({ tab: 'workspace', subtab: 'telemetry' }) });
    const fC = () => {
      const ed = qs(bS(), EDS) || qs(Q, EDS); let k = 0;
      ed && cT(() => { ed.focus?.(); k = /TEXT|INP/.test(ed.tagName) ? (ed.value = '/compact', ed.dispatchEvent?.(new (W.Event || Event)('input', { bubbles: !0 })), 1) : Q.execCommand?.('insertText', !1, '/compact') || (ed.textContent = '/compact'); });
      cT(() => W.navigator?.clipboard?.writeText?.('/compact'));
      cm && (xC(), tx(cm, '\u2713 ' + T(k ? 8 : 9)), cTm = later(() => { cTm = null; cm && !t && tx(cm, '/compact'); }, 1400));
    };
    const u0 = () => { const { hs: hi, mx: m0, l, t: t0, f, rt, u, tf } = z, r = rt[hi] || 0; tx(tL, hi >= 0 ? `${T(2 + hi)} · ~${fK(rd(r * m0))} (${fx(r * 100)}%)` : `TTFT ${fS(tf)} · TPS ${fR(l ?? t0)}`); tx(tR, m0 > 0 ? (u !== null ? fK(u) : rd(cp(f, 0, 9.99) * 100) + '%') + ' / ' + fK(m0) : u !== null ? fK(u) : EM); };
    const rQ = () => {
      if (!qE || !R) return;
      const [a, b] = FW.map((k) => B(k + '-balance')), ex = !(a && tx(a) === EM && (!b || tx(b) === EM)) && (FW.some((k) => B(k + '-' + QT + 'section')) || qs(R, `.${QT}details,.${QT}bar-head,[data-${QT}section="1"]`) || B(QT + 'siblings'));
      const gs = z.gs.filter((g) => BN.qW(g).length), tu = z.tu, sN = +(tu?.subagents || 0);
      if (ex || (!gs.length && sN <= 0)) { qE.hidden = !0; lQS = ''; return; }
      const qSg = [sQ, gs.map((g) => g.id + ':' + BN.qW(g).map(([k, x, o]) => k + '=' + fx(x.r, 3) + (x.t || '') + (o?.pace || '') + (o?.expPct ?? '')).join(',')).join(';'), sN, tu?.own?.totalTokens, tu?.total?.totalTokens, rA0(LG)].join('#');
      if (qSg === lQS) return; lQS = qSg;
      BN.renderQuotaSection([W, skM(), z, qE, qT, qP, qB, qR, qK, sQ, (d) => { sQ = d; lQS = ''; rQ(); }, gs, tu, sN, [T(5), T(6)], T, TP, (a, k) => mk('button', { type: 'button', ...a }, k), mk, mD, (c, x, k) => mk('span', { c: PV + c, _: x }, k), adE, [c6, ap, setA, tx, s6, fK]]);
    };
    const xF = (s = pM()) => { if (!R || gA(E, DA + 'ag-prism-fallback')) return; const g = ra(14) || ''; if (g === lCS) return; lCS = g; qa(R, '.bar>.chip[data-card]').forEach((e) => { const k = gA(e, 'data-card'); s && !(s.has(k) || (k === 'cache' ? s.has('tokens') : FW.includes(k) && s.has('auto'))) ? (setA(e, { [MF]: 1 }), (e.hidden = !0)) : gA(e, MF) && (rmA(e, MF), (e.hidden = !1)); }); };
    const syncHQ = () => C0 && (qs(C0, '.' + QT + 'details') ? setA(C0, { 'data-has-quota': 1 }) : rmA(C0, 'data-has-quota'));
    const pt = (fc = !1) => {
      if (t || !E || !R || !C0) return;
      const vM = rVm(ra(15)); vM && vM !== lVm && (lVm = vM, J !== vM && (J = vM, cT(() => stg()?.setItem(SKM, J))));
      const op = O(), { f, cr } = z, pc = rd(cp(f, 0, 9.99) * 100), pSg = [+op, J, pc, +cr, z.wn, z.mm, z.ak, z.c, g1(), g2(), gM(), ra(8), ra(13), ra(14), ra(10), +z.d].join('|');
      syncHQ(); if (!op && !fc && pSg === lPS) return; lPS = pSg;
      const cw = op ? cW() : 0, gm = op ? rH(cw) : null, sk0 = skM(), K1 = ['#1b49b2', '#3186ff', '#5cc6fc'];
      z.d = sk0?.isDark?.(E, Q) ?? !0; z.p = gP();
      const [cs, hv, wp] = sk0?.hostPal?.(z.d, g1(), g2(), cr, f, Q, W) || [K1, [...K1, K1[1] + '29', K1[1], '0%'], 0];
      z.wp = !!wp; y0(); xF(); hv.forEach((v, i) => sp(E, HV[i], v)); op && setA(C0, { [AP + 'vial-mode']: J, [AP + 'card-width']: cw });
      const p2 = qs(R, '[data-card="context"]'), rT0 = (z.mm && sk0?.routeTip?.(z.rm, z.sm, z.me, z.m || EM)) || '';
      let mE = B(CX + 'route-mm'); !mE && p2 && z.mm && ap(p2, (mE = mk('span', { c: 'route-mm', id: CX + 'route-mm', [IA]: 1, 'aria-hidden': 'true', _: '\u26a1' })));
      const sTi = (e, v) => (v ? setA(e, { title: v }) : rmA(e, 'title'));
      (z.mm || z.g || !gA(E, DA + 'ag-prism-fallback')) && (mE && (mE.hidden = !z.mm, sTi(mE, rT0)), p2 && (z.mm ? (setA(p2, { 'data-route-mismatch': 1 }), sTi(p2, !op && rT0)) : rmA(p2, 'data-route-mismatch', 'title')));
      const nE = B(CX + 'note'); nE && (nE.hidden = !z.ak, tx(nE, z.ak ? sk0?.FB_I18N?.[scM()?.normalizeLang?.(ra(8), W) || 'en']?.apiKeyHint || 'Using local Gemini API Key' : ''), z.ak ? setA(nE, { 'data-ag-ak': 1 }) : rmA(nE, 'data-ag-ak'));
      if (!op) { xR(); c9(); return; }
      const vb = J === 'vial'; bt && (tx(bt, T(+!vb)), setA(bt, { 'data-mode': J, 'aria-pressed': vb })); cm && (cm.hidden = f < 0.8, setA(cm, { title: T(10) }));
      tx(pE, z.u !== null || z.mx > 0 || f > 0 || fN(w?.speed?.context?.usedFraction) ? pc + '%' : EM); setA(pE, { 'data-warn': +cr }); tx(rE, fR(z.l ?? z.t));
      bw && (bw.hidden = !1, setA(bw, { 'data-warn': +cr, 'data-camp': z.c }));
      sg.forEach((s, i) => { const r = z.rt[i] || 0; s.style.width = fx(r * 100, 2) + '%'; sp(s, '--sc', cs[i]); setA(s, { 'data-active': +(r > 0.002), 'data-hover': +(z.hs === i) }); });
      u0(); rQ(); m0(); lay()?.sync?.(lA(cs)); U && !q && !vO() && vS(); I(0); wH(gm);
    };
    const ig = (pl) => {
      const wP = pxM, sv = () => E && ci && pl && !iLE(pl) && hSM.set(E, { cid: ci, snap: pl });
      pl && (pl = syQG(pl), pl.quotaContext !== w?.quotaContext && (z.gs = [], z.tu = null, sQ = lQS = ''), w = pl, (pl.transport || pl.connection) === 'renderer-proxy' ? (pxM = !0) : pl.connection === 'live' && !pl.transport && (pxM = !1));
      const x = pl || w, sp0 = x?.speed, c = sp0?.context, op = O(), stp = c?.sampledAt || sp0?.savedAt || null, uF = c?.usedFraction, isUF = fN(uF);
      const g0 = [stp || '', c?.usedTokens ?? '', sp0?.rounds ?? '', isUF ? fx(uF, 4) : '', sp0?.tps ?? '', sp0?.latestTps ?? '', x?.groups?.length || 0].join('|');
      if (pl && !op) {
        const sFl = !(sp0?.routeMismatch || c?.routeMismatch) === !z.mm && !!x?.isUsingLocalGeminiApiKey === !z.ak;
        if (sFl && z.g === g0) return syncHQ();
        const nf = isUF ? uF : z.f;
        if (sFl && z.g && rd(cp(nf, 0, 1) * 100) === rd(cp(z.f, 0, 1) * 100) && (nf >= 0.85) === !!z.cr && (z.wn ? nf > 0.78 : nf >= 0.8) === !!z.wn && (!c?.model || c.model === z.m) && (x?.groups?.length ?? z.gs.length) === z.gs.length) {
          z.g = g0; lDt = nw(); isUF && (z.f = uF);
          [['u', c?.usedTokens], ['t', sp0?.tps], ['l', sp0?.latestTps], ['tf', sp0?.ttftSeconds]].forEach(([k, v]) => okN(v) !== null && (z[k] = v));
          x?.groups && (z.gs = x.groups); sv(); return syncHQ();
        }
      }
      const wC = z.cr, wS0 = z.sr, sc = op ? bS() : Q, okS = (v) => (typeof v === 'string' && (v = v.trim()) && v !== EM ? v : '');
      const pm = !op && isUF ? null : (lb(CX + 'percent').match(/(\d+(?:\.\d+)?)\s*%/) || (B(CX + 'fill')?.style?.width || '').match(/(\d+(?:\.\d+)?)\s*%/));
      const dP = pm ? +pm[1] / 100 : null, uf = (pl ? okN(uF) ?? dP : dP ?? okN(uF)) ?? z.f, okR = (k) => okS(c?.[k]) || okS(sp0?.[k]);
      const rm = okR('routedModel'), sm = okR('selectedModel'), me = okR('modelEnum'), mm = !!(c?.routeMismatch === !0 || sp0?.routeMismatch === !0);
      const mb = op || (!c?.model && !sp0?.model && !z.m) ? (qs(sc, MS) || qs(Q, MS)) : null, ml = okS(c?.model) || okS(sp0?.model) || (op ? okS(lb(CX + 'model')) : '') || gA(mb, 'aria-label') || tx(mb)?.trim() || sm || rm || z.m;
      const mx0 = c?.maxTokens > 0 ? c.maxTokens : (!pl && dP !== null ? (z.mx > 0 ? z.mx : 512e3) : null), uR = okN(c?.usedTokens), u = pl && uR !== null ? uR : ((pl ? okN(uF) : dP) != null && mx0 > 0 ? rd(uf * mx0) : uR);
      const pN = (v, i) => { const a = okN(v); if (pl && a !== null) return a; if (!op) return a; const b = ((m0) => (m0 ? +m0[0] : null))(lb(i).match(/\d+(?:\.\d+)?/)); return pl ? (a ?? b) : (b ?? a); };
      const t0 = pN(sp0?.tps, 'tps'), l = pN(sp0?.latestTps, 'latest-rate') ?? t0, tf = pN(sp0?.latestTtftSeconds ?? sp0?.ttftSeconds, 'ttft'), ca = sp0?.cache;
      const lcr = okN(sp0?.latestCacheRate ?? ca?.latestHitRate), acr = okN(sp0?.avgCacheRate ?? ca?.hitRate), chr = acr ?? okN(sp0?.cacheHitRate), hr = lcr ?? chr, cb = ca?.latestBreak ? (hr != null && hr < 0.45 ? 2 : 1) : 0;
      const cg = !!(z.g && z.g !== g0); z.g = g0; cg && (lDt = nw());
      const ts = stp ? +stp || Date.parse(stp) : NaN, rc = fN(ts) && ab(nw() - ts) <= 12e3, s9 = op && ['stop', 'cancel', 'input-cancel'].some((k) => qs(sc, `[data-testid="${k}-button"]`));
      Object.assign(z, { f: uf, u, mx: mx0, m: ml, rm, sm, me, mm, ak: !!x?.isUsingLocalGeminiApiKey, lcr, acr, c: /claude|anthropic/i.test(ml || '') ? 'claude' : 'gemini', cr: uf >= 0.85, wn: z.wn ? uf > 0.78 : uf >= 0.8, t: t0, l, tf, hr, cb, chr, cache: ca || null, cacheWarn: cb, cacheHitRate: chr, gs: x?.groups ?? z.gs, tu: sp0?.taskUsage || z.tu, sr: !!((l > 0 && (rc || cg)) || s9), rt: S.computeLayerRatios(uf, mx0, sp0) });
      sv(); pt(op); pTm !== null && (wP !== pxM || wS0 !== z.sr) && s0();
      U && (z.sr && cg ? (vI(0.22), I(0)) : !wC && z.cr ? (vI(0.85), I(0)) : cg && I(1));
    };
    const oH = (n) => sh(n) && S.isConnectedNode(Q, n) && !/^ag-pulse-status-bar(?:-|$)/.test(n.id || '') && !n.hasAttribute?.('data-ag-pulse-bar') && gA(n, DA + 'ag-prism-hidden') !== '1' && !bk(n) && n.style?.display !== 'none';
    const rB = (el) => { const h0 = el && (el.matches?.(BA) ? el : cl(el, BA)); if (oH(h0)) return h0; const v = cV(el); return v ? bs().find((n) => oH(n) && cV(n) === v) || null : null; };
    const fH = () => {
      if (!S.isConversationView(Q, W)) return null;
      const a = bs(), v = a.filter(oH), p0 = v.includes(pf) ? pf : rB(Q.activeElement) || v.find((n) => cO(n, bI(sh(n), CX + 'card'))) || (v.includes(E) && !iSP(E) && E) || v.find((n) => !iSP(n) && n.matches?.(BA)) || (v.includes(E) && E) || v.find((n) => n.matches?.(BA)) || v.find((n) => gA(n, 'data-scope') === 'main') || v[0] || a.find(sh);
      sk.reconcile(a, p0, E, oH); return p0;
    };
    const dt = () => {
      d0(); !dead() && oH(E) && sk.paint(E, z.f, z.wn); R && !gA(E, DA + 'ag-prism-fallback') && qa(R, `.bar>.chip[data-card][${MF}]`).forEach((e) => (rmA(e, MF), (e.hidden = !1)));
      xC(); ob?.disconnect(); tO?.disconnect(); ob = tO = null; runO(o1); lay()?.detach?.(R); cSr(R);
      rmA(Y, 'data-dragging'); rmA(C0, AP + 'vial-mode', AP + 'card-width', 'data-has-quota'); c9(); rmA(E, ...HPV); rp(E, ...HV, 'flex-shrink');
      cUR = cUV = E = R = C0 = Y = bt = cm = pE = rE = sl = bw = tL = tR = qE = qT = qP = qB = qR = qK = null; lCS = ''; dg = !1; sg = []; rs(null);
    };
    const p = (tg) => {
      if (dead() || !Q) return !1; const f = oH(tg) ? tg : fH(), r = sh(f); if (!r) return E && dt(), !1;
      if (f === E && R === r && S.isConnectedNode(Q, C0)) return sU(), !0; dt(); const c = bI(r, CX + 'card'); if (!c) return !1;
      const pr = sk.remove(f), H1 = { 'aria-hidden': 'true' }, ins = (n, x, a) => (x?.parentNode === c ? ib(c, n, a ? x.nextSibling : x) : ap(c, n)), sk0 = skM();
      cSr(r); E = f; ci = rv(f); R = r; C0 = c; ((mm) => ci && mm?.cid === ci && mm.snap && (w = mm.snap))(hSM.get(f));
      z.f = pr?.fraction ?? pr?.f ?? (pF(lb(CX + 'percent')) || 0) / 100; z.wn = pr?.warn ?? pr?.w ?? z.f >= 0.8; z.cr = z.f >= 0.85; Y = qs(c, '.heading');
      ap(r, mk('style', { [SA]: 1, _: BN.CSS + BN.QP_CSS + (sk0?.wpCss || '') + (sk0?.rmCss || '') })); sU();
      adE(c, 'pointerenter', () => { pPt = nw(); U && O() && (vI(0.08), I(1)); }); adE(c, 'pointermove', () => (pPt = nw()));
      adE(c, 'toggle', () => { O() ? (pt(!0), lDt = nw(), I(1), m()) : (y0(), xR(), c9()); s0(); });
      const p2 = qs(r, '[data-card="context"]'); p2 && (ib(p2, mk('span', mI('cb', 'chip-minibar', H1), [mk('i')]), B(CX + 'ring')?.nextSibling || p2.firstChild), ['pointerenter', 'click'].forEach((k) => adE(p2, k, () => { lDt = nw(); m(); })));
      if (Y) {
        cm = mk('button', { type: 'button', ...mI('cmp', 'compact', { hidden: !0, title: T(10), _: '/compact' }) }); adE(cm, 'click', (e) => { s6(e); fC(); });
        bt = mk('button', { type: 'button', ...mI('btn', 'vial-toggle', { 'data-mode': J, 'aria-pressed': J === 'vial', _: T(+(J !== 'vial')) }) }); adE(bt, 'click', (e) => { s6(e); sV(J !== 'vial'); });
        ap(Y, mk('span', { c: PV + 'acts', [IA]: 1 }, [cm, bt])); let lx = 0;
        adE(Y, 'pointerdown', (e) => { pPt = nw(); J === 'vial' && !cl(e.target, 'button,a,select,input') && (dg = !0, lx = +e.clientX || 0, setA(Y, { 'data-dragging': 1 }), I(1)); });
        adE(W, 'pointermove', (e) => { if (!dg) return; const x = +e.clientX || 0, d = x - lx; lx = x; ab(d) >= 1 && U && (vI(cp(d * 0.16, -3.2, 3.2)), !q && vS(), I(0)); }, !0);
        ['up', 'cancel'].forEach((k) => adE(W, 'pointer' + k, () => dg && (dg = !1, rmA(Y, 'data-dragging')), !0));
      }
      pE = mP('strong', 'vial-pct'); sl = mD('slot'); rE = mP('div', 'vial-rate', { c: PV + 'ft' });
      ib(c, mk('aside', mI('rail', 'vial-rail'), [mD('well', [mD('hd', [mk('span', { _: 'CTX' }), pE]), sl, rE])]), c.firstChild);
      const hS = (v) => { z.hs !== v && (z.hs = v, sg.forEach((x, k) => setA(x, { 'data-hover': +(k === v) })), u0(), O() && lay()?.sync?.(lA()), U && O() && (vS(), I(0))); };
      sg = [0, 1, 2].map((i) => { const s = mk('span', { c: PV + 'seg', 'data-layer-slice': i }); adE(s, 'pointerenter', () => hS(i)); adE(s, 'pointerleave', () => z.hs === i && hS(-1)); return s; });
      tL = mP('span', 'telemetry'); tR = mP('span', 'capacity'); bw = mk('div', mI('bw', 'minibar'), [mD('trk', [...sg, mk('i', { c: PV + 'th', [AP + 'threshold']: 85, ...H1 })]), mD('tl', [tL, tR])]); ins(bw, B(CX + 'track'), 1);
      const HQ = (k, h0) => mP('div', k, { c: PV + k, hidden: h0 }); qT = mP('span', QT + 'title'); qP = mP('span', 'pace', { c: PV + 'pace' });
      [qB, qR, qK] = [HQ('qtabs', !0), HQ('qrows'), HQ('qtask', !0)];
      qE = mk('section', mI('qt', 'quotas', { hidden: !0 }), [mD('qh', [mk('span', { c: PV + 'qtitle' }, [qT, qP]), qB]), qR, qK]); ins(qE, qs(c, '.card-language') || B(CX + 'note')); lay()?.attach?.(lA());
      const M0 = W.MutationObserver;
      if (M0) {
        let ws = O(), wO = tZ(), lk = 0;
        const cb = () => { if (lk) return; lk = 1; cT(() => { sU(); !dead() && E && ((n) => (n && n !== E || sf() !== ci) && m())(fH()); rA0(WB) !== '1' && (wb = !1); const tz = tZ(); tz ? (sk.clear(), d0()) : sk.refresh(); if (tz || iBl()) { xR(); xP(); wO = !0; return; } pt(!0); const nO = O(); (nO && !ws) || wO ? (lDt = nw(), I(1), m()) : I(0); ws = nO; wO = !1; s0(); }); lk = 0; };
        const kT = [...KS, ...(sk0?.WP_ATTRS || []), ...(lay()?.ATTRS || [])];
        if (W.__agDomBus?.subscribe || W.__agPrismDomBus?.subscribe) {
          o1.push(S.subMo('pv-attr', de(), { childList: !1, subtree: !1, attributes: !0, attributeFilter: kT }, cb, 'low', W, Q).disconnect);
          o1.push(S.subMo('pv-cid', Q.body || de(), { childList: !1, subtree: !0, attributes: !0, attributeFilter: AF }, (rs) => rs?.some?.((mt) => mt?.type === 'attributes' && AF.includes(mt.attributeName)) && !dead() && E && ((nh) => ((nh && nh !== E) || sf() !== ci) && m())(fH()), 'high', W, Q).disconnect);
        } else {
          ob = new M0(cb); const oA = (t0, u, h0) => t0 && cT(() => ob.observe(t0, u ? { attributes: !0, attributeFilter: u, childList: !!h0 } : { childList: !0 }));
          oA(c, ['hidden'], 1); oA(cV(E), [CA]); oA(f, [DA + 'pulse-theme', 'data-layout', 'data-collection', 'class']); oA(r); oA(de(), [...kT, 'class']);
        }
        tO = new M0(() => { if (!dead() && E) { sf(); const n = dS(); n !== lS && (lS = n, ig(null)); } });
        I0.forEach((i) => { const el = B(i); el && cT(() => tO.observe(el, { childList: !0, characterData: !0, subtree: !0 })); });
      }
      pt(!0); lS = dS(); return !0;
    };
    const m = async (bg) => {
      if (dead()) return sk.clear(), d0(), xP(), dG(); if (!p()) return dG();
      const c = sf(), ho = E, gn = kGen, a = W.agPulseHost, op = O(), lMap = W[LK], hC = bg === 1 && c && lMap?.get(c);
      if (hC?.snap && (!op || hC.inc) && nw() - hC.at < (iRm() ? (op || z.sr ? 14e3 : 18e3) : (op || z.sr ? 2500 : 4800))) { const hs = syQG(hC.snap); hs !== w && iV(c, hs, w) && ig(hs); return dG(); }
      if (vP && vCid === c && vGn === gn) return vP;
      const mySeq = ++rq, deadQ = () => mySeq !== rq || gn !== kGen, cold = c && !lMap?.get(c)?.snap; vSq = mySeq; vCid = c; vGn = gn;
      const inp = { conversationId: c, force: !1, includeConversations: op, ...(c ? {} : { selectLatest: !1 }) };
      return (vP = (async () => {
        let r, er = 0;
        try {
          if (a?.__prismFallback && a.getMetrics) r = await cT(() => a.getMetrics(inp));
          else if (a?.getMetrics) { const g0 = () => cT(() => a.getMetrics(inp)); r = await S.rTimeout((async () => g0())().catch(() => (er = 1, 0)), !W.__agPrismMetricsBridge && !W[CK] && cold ? 16e3 : 1800); if (!r && er && !mu() && !deadQ()) r = await S.rTimeout(g0(), 600); }
          if (deadQ()) return dG();
          if (!r?.quotaContext && !a?.__prismFallback) { const b = await S.requestBridgeMetrics(W, c, op, cold ? 16e3 : 2e3); if (deadQ()) return dG(); b && iV(c, b, w) && (r = r?.speed && iV(c, r, b) && r.quotaContext === b.quotaContext ? { ...b, speed: { ...b.speed, ...r.speed, taskUsage: r.speed.taskUsage || b.speed?.taskUsage } } : b); }
          if (!deadQ() && !dead() && E === ho && S.isConnectedNode(Q, ho) && sf() === c && (c || !mu())) (!r || iV(c, r, w)) && (r && (r = syQG(r, !0), scM()?.recordLastMetrics?.(S.getLastMap(W, bag), null, c, r, op)), (r || !w) && ig(r));
          return dG();
        } finally { vSq === mySeq && (vP = null); }
      })());
    };
    const sV = (v) => { if (t) return; J = v ? 'vial' : 'bar'; lVm = J; cT(() => stg()?.setItem(SKM, J)); wS('telemetryVialMode', J, KS[15]); p(); pt(!0); v && I(1); opts.onModeChange?.(J); };
    const sA0 = (el) => { const h0 = !dead() && rB(el); h0 && (pf = h0, (h0 !== E || ci !== rv(h0)) && m()); return E || null; };
    const dG = () => ({ attached: !!(E && R && S.isConnectedNode(Q, E)), mode: J, motionTier: gM(), targetFps: g4(), lightPreset: gP(), vialMounted: !!U, vialSettled: vO(), rafActive: !!q, pollSuspended: !!(iBl() || tZ() || noP), pollIntervalMs: pMs, cardOpen: O(), camp: z.c, critical: !!z.cr, streaming: !!z.sr, usedFraction: z.f, usedTokens: z.u, maxTokens: z.mx, model: z.m, routedModel: z.rm || null, selectedModel: z.sm || null, routeMismatch: !!z.mm, tps: z.t, latestTps: z.l, ttftSeconds: z.tf, hoveredSlice: z.hs, ratios: [...z.rt], quotaGroups: z.gs.length, vialDebug: U?.getDebugState?.() || null });
    const oV = () => !t && (iBl() ? (xR(), xP()) : !tZ() && ((lDt = nw()), O() && I(1), m(), s0()));
    o2.push(S.subscribeEnvEvents(W, Q, (k, v) => (k === 'wp' ? !dead() && (sk.refresh(), pt(!0), O() && U && (vS(), I(1))) : ((wb = k === 'blur' ? !0 : k === 'focus' ? !1 : !!v), oV()))));
    ['pointerdown', 'focusin'].forEach((ev) => adE(Q, ev, (e) => sA0(e.target), !0, o2)); adE(Q, 'keydown', () => { wb = !1; lDt = nw(); }, !0, o2);
    const onNav = () => !dead() && E && sf() !== ci && m(); ['popstate', 'hashchange'].forEach((ev) => adE(W, ev, onNav, !1, o2)); ((hk) => hk && o2.push(hk))(skM()?.hookHistory?.(W, onNav));
    const pH = W[EB], xH = (e) => {
      cT(() => pH?.(e)); if (dead() || !e) return; const { host: h0, event: v, data: s } = e, d = h0 && h0 !== E;
      if (v === 'dispose') return d ? (sk.remove(h0), pf === h0 && (pf = null)) : (dt(), p());
      if (h0 && !oH(h0)) return;
      if (/focus|card/.test(v)) pf = h0 || pf; else if (/mount|render/.test(v)) { if (d && E && S.isConnectedNode(Q, E)) return S.isValidSnap(W, rv(h0), s) && sk.paint(h0, s?.speed?.context?.usedFraction); lDt = nw(); } else return;
      if (!p(h0)) return; const c = sf(); s && (h0 || s.speed?.conversationId || !mu()) && (!('conversationId' in e) || e.conversationId === c) && S.isValidSnap(W, c, s, w) && (ig(s), lS = dS());
      v === 'card' && (pt(!0), I(O()), s0());
    };
    cT(() => { xH.__agPrismOwned = 1; W[EB] = xH; });
    const destroy = () => { if (t) return; t = !0; xP(); runO(o2); cT(() => { W[EB] === xH && (pH ? (W[EB] = pH) : delete W[EB]); [W, G].forEach((x) => { x?.[BK] === A && delete x[BK]; }); }); dt(); sk.clear(); pf = null; pxM = !1; cur === A && (cur = null); };
    const A = { sync: m, setVialEnabled: sV, setActiveHost: sA0, getActiveHost: () => E || null, getDebugState: dG, destroy };
    allowM || (cur = A, cT(() => { W[BK] = G[BK] = A; })); tZ() || m(); s0(); return A;
  }
  return { createBridge };
});
