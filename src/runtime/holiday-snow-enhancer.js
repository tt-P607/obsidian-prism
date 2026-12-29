// Ch1 Holiday Snow Enhancer (Antigravity 2.38.0): snow-coverage-aware mist/dust FX, VSync pacing & pointermove guard
(function (G) {
  'use strict';
  const fn = (v) => typeof v === 'function', fin = Number.isFinite, M = Math, mx = M.max, mn = M.min, R = M.random, obj = (v) => v && typeof v === 'object';
  const H = 112, RY = 16, MP = 128, TC = 85, BC = 260, IW = 1200, IQ = 2500, ML = 0.04, PZ = 260, SC = 64;
  const TD = (s) => `[data-testid="holiday-${s}-overlay"]`;
  const CV_SEL = `${TD('snow')} canvas:not(.ag-cs-snow-shed-cv),${TD('frost')} canvas`;
  const DM = ['clearRect', 'fillRect', 'strokeRect', 'drawImage', 'putImageData', 'fill', 'stroke'];
  const OWN_RE = /__agPrism|ag-cs-|convAura|smoothCaret|ripple|mascot|snow-shed|stepShed|__agSnowShed|wakeWinBlur|prismRimCtl/i;
  const S_ST = /\b(?:holidaySnow|snowOverlay|snowRidge|flakePuffs|snowPuffs)\b/i;
  const S_A = /\b(?:snowFlake|snowPuff|holidayFrost)\b/i, S_B = /\b(?:stepAndDraw|hasActivePuffs|snowRidge|flakePuffs|snowOverlay)\b/i;
  const PM_RE = /holiday-snow|holidaySnow|snowRidge|hasActivePuffs|stepAndDraw|ridgeHit/i;
  const c01 = (v) => (fin(v) ? mx(0, mn(1, v)) : 0);
  const ZERO = Object.freeze({ globalLoad: 0, localLoad: 0, heightFactor: 0, effectiveLoad: 0, burstLoad: 0, activeXs: Object.freeze([]) });
  const matchCached = (cb, cache, test) => {
    if (!fn(cb)) return false;
    const h = cache?.get(cb);
    if (h !== void 0) return h;
    let m = false;
    try { const s = '' + cb; m = !OWN_RE.test(s) && test(s); } catch {}
    cache?.set(cb, m);
    return m;
  };
  const isSnowRafCallback = (cb, c) => matchCached(cb, c, (s) => (s.includes('hasActivePuffs') && s.includes('stepAndDraw')) || S_ST.test(s) || (S_A.test(s) && S_B.test(s)));
  const isHostSnowPointerMove = (l, c) => matchCached(l, c, (s) => PM_RE.test(s) || (s.includes('getBoundingClientRect') && s.includes('clientY') && /buttons\s*={2,3}\s*0|buttons\s*!={1,2}\s*0|pointerType|requestAnimationFrame/.test(s)));
  const wt = (g, h) => c01(g * (0.15 + 0.85 * h));

  function measureSnowCoverage(ov, cr, cs) {
    if (fn(cs)) {
      const r = cs(ov, cr);
      if (!obj(r)) return ZERO;
      const g = c01(+r.globalLoad), h = c01(r.heightFactor !== void 0 ? +r.heightFactor : g), w = wt(g, h);
      const l = r.localLoad !== void 0 ? c01(+r.localLoad) : w;
      return { globalLoad: g, localLoad: l, heightFactor: h, effectiveLoad: r.effectiveLoad !== void 0 ? c01(+r.effectiveLoad) : mx(l * 0.55 + w * 0.45, w * 0.65), burstLoad: r.burstLoad !== void 0 ? c01(+r.burstLoad) : w, activeXs: Array.isArray(r.activeXs) ? r.activeXs : [] };
    }
    const hv = ov?.querySelector?.('canvas'), cw = hv?.width | 0, ch = hv?.height | 0, hc = cw >= 8 && ch >= 8 && hv.getContext?.('2d');
    if (!fn(hc?.getImageData)) return ZERO;
    const y0 = mx(0, M.floor(ch * 0.64)), y1 = mn(ch, mx(y0 + 1, M.ceil(ch * 0.8))), bh = y1 - y0;
    let d;
    try { d = hc.getImageData(0, y0, cw, bh)?.data; } catch { return ZERO; }
    if (!d || d.length < cw * bh * 4) return ZERO;
    const hasC = fin(cr), cc = hasC ? mx(0.05, mn(0.95, cr)) : 0.5, cols = mn(SC, cw), ys = bh > 12 ? 2 : 1, sr = mx(1, M.ceil(bh / ys));
    let cov = 0, hs = 0, lt = 0, lc = 0, lhs = 0;
    const xs = [];
    for (let c = 0; c < cols; c++) {
      const u = (c + 0.5) / cols, x = mn(cw - 1, M.floor(u * cw));
      let n = 0;
      for (let ry = 0; ry < bh; ry += ys) { const i = (ry * cw + x) * 4; if (d[i + 3] >= 28 && d[i] + d[i + 1] + d[i + 2] >= 420) n++; }
      const f = n / sr;
      if (f > 0) cov++, hs += f, xs.push(u);
      if (hasC && M.abs(u - cc) <= 0.12) { lt++; if (f > 0) lc++, lhs += f; }
    }
    if (!cov) return ZERO;
    const g = cov / cols, hf = c01(hs / cov), w = wt(g, hf), l = hasC && lt > 0 ? wt(lc / lt, lc > 0 ? c01(lhs / lc) : 0) : w;
    return { globalLoad: g, localLoad: l, heightFactor: hf, effectiveLoad: mx(l * 0.55 + w * 0.45, w * 0.65), burstLoad: w, activeXs: xs };
  }

  function mountHolidaySnowEnhancer(o = {}) {
    const W = o.root || window, D = o.doc || W.document, h = D.documentElement, cT = W.clearTimeout || clearTimeout, sT = W.setTimeout || setTimeout;
    const now = () => (W.performance || Date).now(), cs = fn(o.measureSnowCoverage) ? o.measureSnowCoverage : null;
    const busOf = fn(o.getDomBus) ? o.getDomBus : () => W.__agPrismDomBus || G.__agPrismDomBus || null;
    const ga = (e, k) => e?.getAttribute?.(k), cl = (s) => s.toLowerCase(), T = (f) => { try { return f(); } catch {} };
    const sn = new Map(), cvM = new Map(), cc = new WeakMap(), pmC = new WeakMap(), obsR = new WeakSet(), sl = new Map(), pmW = new Map(), pool = [];
    const mAt = now();
    let dead = 0, ep = 0, gOn = false, blur = 0, busOff = 0, oR = 0, oC = 0, oAdd = 0, oRm = 0, sq = 1e8;
    let lTs = 0, lInt = -1e9, lRz = -1e9, icPM = 0, lStrAt = -1e9, subStr = 0, tickSeq = 0, actTick = 0, curCb = null, obsCnt = 0;
    let cv = null, ctx = null, aSh = null, cw = 0, cd = 1, sR = 0, pTs = 0, lTy = 0, lBu = 0, lLoad = 0, wc = 0, spTh = '', spM = null, spD = null;
    const dpr = () => mn(2, mx(1, +W.devicePixelRatio || 1));
    const hard = () => !!(D.hidden || blur || ga(h, 'data-ag-cs-win-blur') === '1');
    const susp = () => hard() || ga(h, 'data-ag-cs-motion') === 'off' || ga(h, 'data-ag-cs-perf-mode') === 'performance';
    const minInit = (r) => (r.k === 'frost' ? 1 : 2);
    const quiesced = (t) => t - mx(mAt, lInt, lRz) > IQ;
    const canFreeze = (t) => {
      if (!cvM.size || !quiesced(t)) return false;
      for (const r of cvM.values()) if (r.p < minInit(r) || t - mx(mAt, lInt, r.a, r.r) <= IQ) return false;
      return true;
    };
    const isStr = () => {
      if (ga(h, 'data-ag-cs-stream-active') === '1' || ga(h, 'data-ag-cs-thought-streaming') === '1') return true;
      if (!sn.size || !fn(D.querySelector)) return false;
      const t = now();
      if (t - lStrAt >= 400) { lStrAt = t; subStr = !!T(() => D.querySelector('[data-ag-cs-thought-streaming="1"]')); }
      return !!subStr;
    };
    const busy = () => isStr() || ga(h, 'data-ag-perf-busy') === '1' || !!T(() => busOf()?.isBusy?.());
    const wakeHeld = () => { if (!dead && !susp() && oR) sl.forEach((s, k) => s.h && schRaf(k, s)); };
    const markInteraction = () => { lInt = now(); wakeHeld(); };
    const gapOf = (t) => (busy() ? 110 : t - lInt <= IW ? 16 : 52);
    const onVis = fn(o.onVisibilityChange) ? o.onVisibilityChange : null;
    const inv = () => {
      ep++; lRz = now();
      cvM.forEach((r) => { r.r = lRz; r.p = 0; });
      wakeHeld();
      if (!cv || !aSh) return;
      const td = dpr();
      for (const e of sn.keys()) if (e.parentElement === aSh) { const w = e.getBoundingClientRect().width | 0; if (w >= 80 && (w !== cw || td !== cd)) ensureCv(aSh, w); break; }
    };
    const rF = (f, ow = f) => oR.call(W, (ts) => { actTick = ++tickSeq; const pv = curCb; curCb = ow; try { return f(ts); } finally { curCb = pv; actTick = 0; } });
    const cF = (k) => oC.call(W, k);
    const preWake = (k, s, rem) => { s.t = sT(() => { s.t = 0; if (sl.has(k)) susp() ? (s.h = 1) : schRaf(k, s); }, mx(4, M.round(rem - 8))); };
    const schRaf = (k, s) => {
      s.h = s.t = 0;
      s.r = rF((ts) => {
        s.r = 0;
        if (!sl.has(k)) return;
        if (susp()) return void (s.h = 1);
        const ct = fin(ts) && ts > 0 ? ts : now(), rem = lTs > 0 ? gapOf(ct) - (ct - lTs) : 0;
        if (rem > 3) return rem >= 20 ? preWake(k, s, rem) : schRaf(k, s);
        sl.delete(k); lTs = ct; s.c(ts);
      }, s.c);
    };
    function wR(cb) {
      if (!isSnowRafCallback(cb, cc)) return rF(cb);
      const k = ++sq, s = { c: cb, h: +susp(), t: 0, r: 0 };
      sl.set(k, s);
      if (!s.h) { const t = now(), g = gapOf(t), rm = lTs > 0 ? mx(0, g - (t - lTs)) : g; rm >= 20 ? preWake(k, s, rm) : schRaf(k, s); }
      return k;
    }
    const wC = (k) => { const s = sl.get(k); if (!s) return cF(k); sl.delete(k); s.t && cT(s.t); s.r && cF(s.r); };
    const onBlur = () => { blur = 1; syncState(); }, onFoc = () => { blur = 0; syncState(); };
    const onPI = () => { if (!dead) markInteraction(); };
    const onPM = (ev) => { if (!dead && fin(ev?.clientY) && ev.clientY >= (+W.innerHeight || 900) - PZ) markInteraction(); };
    const ckOf = (op) => (typeof op === 'boolean' ? (op ? '1' : '0') : op?.capture ? '1' : '0');
    const callL = (l, ctx, ev) => (fn(l) ? l.call(ctx, ev) : l?.handleEvent?.(ev));
    const dropPM = (l, k) => {
      const m = pmW.get(l), e = m?.get(k);
      if (!e) return;
      m.delete(k); !m.size && pmW.delete(l); e.a && e.s?.removeEventListener?.('abort', e.a);
    };
const wAdd = (tp, l, op) => {
      if (tp !== 'pointermove' || !isHostSnowPointerMove(l, pmC)) return oAdd.call(W, tp, l, op);
      const sig = obj(op) ? op.signal : null;
      if (sig?.aborted) return oAdd.call(W, tp, l, op);
      const k = ckOf(op), m = pmW.get(l) || (pmW.set(l, new Map()), pmW.get(l));
      if (m.has(k)) return;
      let near = 0, once = !!(obj(op) && op.once);
      const wr = function (ev) {
        if (dead) return callL(l, this, ev);
        if (susp()) return void icPM++;
        const y = ev?.clientY;
        if (fin(y) && y < (+W.innerHeight || 900) - PZ) { if (!near) return void icPM++; near = 0; }
        else near = 1, markInteraction();
        once && dropPM(l, k);
        return callL(l, this, ev);
      };
      const en = { w: wr, o: op, s: sig, a: null };
      sig?.addEventListener && sig.addEventListener('abort', (en.a = () => { dropPM(l, k); oRm?.call(W, tp, wr, op); }), { once: true });
      m.set(k, en);
      return oAdd.call(W, tp, wr, op);
    };
    function wRm(tp, l, op) {
      if (tp !== 'pointermove') return oRm.call(W, tp, l, op);
      const m = pmW.get(l), k = m ? ckOf(op) : '', e = m?.get(k);
      if (!e) return oRm.call(W, tp, l, op);
      dropPM(l, k);
      return oRm.call(W, tp, e.w, op);
    }
    const bindG = (wf, df) => {
      const cap = { capture: true, passive: true };
      if (wf) { for (const t of ['scroll', 'resize', 'ag-prism-composer-geom-dirty']) wf.call(W, t, inv, cap); wf.call(W, 'blur', onBlur); wf.call(W, 'focus', onFoc); }
      if (fn(df)) { for (const t of ['keydown', 'pointerdown']) df.call(D, t, onPI, cap); df.call(D, 'pointermove', onPM, cap); }
    };
    const guard = (on) => {
      const next = !!on;
      if (next === gOn) return;
      gOn = next;
      if (next) {
        if (fn(W.addEventListener) && fn(W.removeEventListener)) { oAdd = W.addEventListener; oRm = W.removeEventListener; bindG(oAdd, D.addEventListener); W.addEventListener = wAdd; W.removeEventListener = wRm; }
        if (fn(W.requestAnimationFrame) && fn(W.cancelAnimationFrame)) { oR = W.requestAnimationFrame; oC = W.cancelAnimationFrame; W.requestAnimationFrame = wR; W.cancelAnimationFrame = wC; }
        return;
      }
      clr();
      if (oAdd && oRm) {
        if (W.addEventListener === wAdd) W.addEventListener = oAdd;
        if (W.removeEventListener === wRm) W.removeEventListener = oRm;
        bindG(oRm, D.removeEventListener);
        pmW.forEach((m, l) => m.forEach((e) => { e.a && e.s?.removeEventListener?.('abort', e.a); oRm.call(W, 'pointermove', e.w, e.o); !e.s?.aborted && oAdd.call(W, 'pointermove', l, e.o); }));
        pmW.clear(); oAdd = oRm = 0;
      }
      if (oR) {
        if (W.requestAnimationFrame === wR) W.requestAnimationFrame = oR;
        if (W.cancelAnimationFrame === wC) W.cancelAnimationFrame = oC;
        sl.forEach((s) => { s.t && cT(s.t); s.r && cF(s.r); rF(s.c); });
        sl.clear(); oR = oC = lTs = blur = 0;
      }
    };
    const isOvVis = (el) => {
      if (!el || el.isConnected === false) return false;
      const hd = (s, n) => s && (s.display === 'none' || s.visibility === 'hidden' || (n ? +s.opacity === 0 : String(s.opacity) === '0'));
      for (let c = el; c?.nodeType === 1; c = c.parentElement) {
        if (c.hidden || ga(c, 'aria-hidden') === 'true' || hd(c.style) || (fn(W.getComputedStyle) && hd(T(() => W.getComputedStyle(c)), 1))) return false;
        if (c === D.body || c === h) break;
      }
      return true;
    };
    const unw = (el, r) => { r.o?.disconnect(); r.ls?.clear(); r.mo?.disconnect(); r.w ? (el.getBoundingClientRect = r.f) : delete el.getBoundingClientRect; sn.delete(el); };
    const cvKind = (c) => { for (let x = c, i = 0; x && i < 8; x = x.parentElement, i++) if (ga(x, 'data-testid') === 'holiday-frost-overlay') return 'frost'; return 'snow'; };
    const allowPaint = (r, t) => !!(dead || (!hard() && (susp() ? r.k === 'frost' && !r.p : r.p < minInit(r) || (t - mx(mAt, lInt, r.a, r.r) <= IQ && !(r.lp > 0 && t - r.lp < gapOf(t) - 3)))));
    const oD = (t, k) => [Object.hasOwn(t, k), Object.getOwnPropertyDescriptor(t, k)], rD = (t, k, v) => (v[0] && v[1] ? Object.defineProperty(t, k, v[1]) : delete t[k]);
    const unwCtx = (r) => { r.c && r.m && (r.m.forEach((v, k) => rD(r.c, k, v)), (r.c = r.m = null)); };
    const wrapCtx = (r, co) => {
      if (!obj(co) || r.c === co) return;
      unwCtx(r); r.c = co; r.m = new Map();
      for (const k of DM) {
        const orig = co[k];
        if (!fn(orig)) continue;
        r.m.set(k, oD(co, k));
        co[k] = function (...a) {
          if (dead || !actTick) return orig.apply(this, a);
          if (curCb && !obsR.has(curCb)) obsR.add(curCb), obsCnt++;
          if (r.t !== actTick) {
            const t = now();
            r.t = actTick; r.sk = !allowPaint(r, t);
            r.sk ? r.sf++ : (r.p++, (r.lp = t));
          }
          if (!r.sk) return orig.apply(this, a);
        };
      }
    };
    const unwCv = (c, r) => { r.ro?.disconnect(); unwCtx(r); rD(c, 'getContext', r.gd); cvM.delete(c); };
    const wrapCv = (c) => {
      if (!c || c.isConnected === false) return;
      const ex = cvM.get(c);
      if (ex) {
        ex.k = cvKind(c);
        if ((c.width | 0) !== ex.w || (c.height | 0) !== ex.h) { ex.w = c.width | 0; ex.h = c.height | 0; ex.p = 0; ex.r = now(); }
        return;
      }
      const og = c.getContext, r = { k: cvKind(c), c: null, m: null, ro: null, gd: oD(c, 'getContext'), a: now(), r: -1e9, lp: 0, t: -1, sk: false, p: 0, sf: 0, w: c.width | 0, h: c.height | 0 };
      if (fn(og)) c.getContext = function (tp) { const out = og.apply(this, arguments); if (tp === '2d' && out && !dead) wrapCtx(r, out); return out; };
      if (fn(W.ResizeObserver)) T(() => { (r.ro = new W.ResizeObserver(() => { if (!dead) r.r = lRz = now(), r.p = 0, inv(); })).observe(c); });
      cvM.set(c, r);
    };
    const syncCvs = () => {
      const cur = new Set((!dead && fn(D.querySelectorAll) && D.querySelectorAll(CV_SEL)) || []);
      for (const [c, r] of cvM) if (!cur.has(c) || c.isConnected === false) unwCv(c, r);
      cur.forEach(wrapCv);
    };
    const obsLay = (el, r) => {
      if (!r.o) return;
      const nx = new Set([el, el.parentElement, T(() => el.closest?.('[data-tiling-pane]')), T(() => el.closest?.('[data-testid="conversation-view"]')), ...(T(() => D.querySelectorAll?.('[data-testid="sidebar-split"]>div:first-child,[data-testid="aux-pane-split"],.agy-sheet')) || [])].filter((c) => c && c.isConnected !== false));
      r.ls?.forEach((o0) => !nx.has(o0) && T(() => r.o.unobserve?.(o0)));
      nx.forEach((c) => !r.ls?.has(c) && T(() => r.o.observe(c)));
      r.ls = nx;
    };
    const syncOverlays = () => {
      if (dead) return;
      const nl = D.querySelectorAll?.(TD('snow'));
      if (nl) {
        const cur = new Set(nl);
        for (const [e, r] of sn) if (!cur.has(e) || e.isConnected === false) unw(e, r);
        for (const e of cur) {
          if (sn.has(e)) { obsLay(e, sn.get(e)); continue; }
          const g = e.getBoundingClientRect;
          if (!fn(g)) continue;
          const r = { f: g, w: Object.hasOwn(e, 'getBoundingClientRect'), o: null, mo: null, ls: null };
          e.getBoundingClientRect = function () { return r.b && r.e === ep ? r.b : ((r.e = ep), (r.b = r.f.call(this))); };
          if (fn(W.ResizeObserver)) { r.o = new W.ResizeObserver(inv); obsLay(e, r); }
          if (onVis && fn(W.MutationObserver)) T(() => { (r.mo = new W.MutationObserver(() => !dead && onVis())).observe(e, { attributes: true, attributeFilter: ['style', 'class', 'hidden', 'aria-hidden'] }); });
          sn.set(e, r);
        }
      }
      syncCvs();
      guard(sn.size > 0 || cvM.size > 0);
    };
    const clr = () => { sR && oC && cF(sR); sR = 0; cv?.remove?.(); cv = ctx = aSh = null; cw = pTs = wc = pool.length = 0; };
    const bake = (sz, rgb, st) => {
      const c = D.createElement?.('canvas');
      if (!c) return null;
      c.width = c.height = sz;
      const c2 = c.getContext?.('2d');
      if (c2 && fn(c2.createRadialGradient) && fn(c2.fillRect)) {
        const hf = sz / 2, g = c2.createRadialGradient(hf, hf, 0, hf, hf, hf);
        for (const [p, a] of st) g.addColorStop(p, `rgba(${rgb},${a})`);
        c2.fillStyle = g; c2.fillRect(0, 0, sz, sz);
      }
      return c;
    };
    const ensureSp = (lt) => {
      const k = lt ? 'l' : 'd';
      if (spTh === k && spM && spD) return;
      spTh = k;
      spM = bake(32, lt ? '164,196,228' : '220,236,255', [[0, .92], [.28, .6], [.58, .21], [.82, .05], [1, 0]]);
      spD = bake(12, lt ? '148,184,220' : '236,244,255', [[0, .95], [.45, .45], [1, 0]]);
    };
    const pushP = (p) => (pool.length < MP ? pool.push(p) : ((pool[wc] = p), (wc = (wc + 1) % MP)));
    const pickX = (w, isT, cr, xs) => {
      const cx = (x) => mx(12, mn(w - 12, x)), hc = isT && fin(cr), tu = hc ? mx(0.05, mn(0.95, cr)) : 0.5;
      if (xs?.length) {
        const near = hc && R() < 0.8 ? xs.filter((u) => M.abs(u - tu) <= 0.16) : null, cd0 = near?.length ? near : xs;
        return cx(cd0[(R() * cd0.length) | 0] * w + (R() - 0.5) * (w / SC) * 1.6);
      }
      return hc && R() < 0.78 ? cx(tu * w + (R() + R() - 1) * 90) : 12 + R() * mx(20, w - 24);
    };
    const spawn = (w, isT, cr, cov) => {
      const ld = isT ? cov.effectiveLoad : cov.burstLoad, nm = c01((ld - ML) / (1 - ML)), ss = 0.72 + nm * 0.55, zs = 0.8 + nm * 0.55, ma = 0.055 + nm * 0.115;
      let mc, dc, fc = 0;
      if (isT) {
        if (ld < 0.3) mc = 2 + M.round(nm * 5), dc = 3 + M.round(nm * 8);
        else if (ld < 0.65) { const md = (ld - 0.3) / 0.35; mc = 4 + M.round(md * 4); dc = 6 + M.round(md * 6); fc = 1 + +(md > 0.5); }
        else { const hi = mn(1, (ld - 0.65) / 0.35); mc = 7 + M.round(hi * 5); dc = 10 + M.round(hi * 6); fc = 2 + M.round(hi * 2); }
      } else mc = mx(6, M.round(6 + nm * 24)), dc = mx(10, M.round(10 + nm * 34)), fc = ld >= 0.3 ? M.round(3 + nm * 7) : 0;
      const em = (n, k, s) => { for (let i = 0; i < n; i++) pushP({ x: pickX(w, isT, cr, cov.activeXs), k, age: 0, ph: R() * 6.283, y: RY + (R() - .5) * (k === 2 ? 3 : 4), vx: (R() - .5) * s[0] * ss, vy: s[1] + R() * s[2], r: (s[3] + R() * s[4]) * (k ? 1 : zs), a: (k ? s[5] + nm * s[6] : ma * s[5]) + R() * s[7], lf: s[8] + R() * s[9], sw: s[10] + R() * s[11], fr: s[12] + R() * s[13], dr: s[14] + R() * s[15], g: s[16] + R() * s[17] }); };
      em(mc, 0, [34, -6, 20, 10, 10, .78, 0, ma * .42, .52, .28, 6, 8, 2.8, 2.2, 1.9, .7, 18, 24]);
      em(dc, 1, [58, -8, 26, .6, .8, .32, .34, .18, .46, .32, 8, 10, 4.2, 3.3, 2.2, 1.2, 35, 40]);
      em(fc, 2, [42, -12, 28, 1.4, .7, .45, .32, .12, .52, .3, 10, 10, 4, 2.6, 1.6, .7, 55, 40]);
    };
    const step = (ts) => {
      sR = 0;
      if (dead || susp() || !oR || !cv || !ctx || cv.isConnected === false) return clr();
      const dt = pTs ? mn(0.05, mx(0.004, (ts - pTs) / 1000)) : 0.016, lt = ga(h, 'data-ag-cs-theme') === 'light';
      pTs = ts; fn(ctx.setTransform) && ctx.setTransform(cd, 0, 0, cd, 0, 0); ctx.clearRect(0, 0, cw, H); ensureSp(lt);
      const di = fn(ctx.drawImage) && spM && spD;
      let wi = 0;
      for (let i = 0; i < pool.length; i++) {
        const p = pool[i];
        p.age += dt;
        if (p.age >= p.lf) continue;
        const dm = M.exp(-p.dr * dt);
        p.vx *= dm; p.vy = p.vy * dm + p.g * dt;
        p.x += (p.vx + (p.sw ? M.sin(p.age * p.fr + p.ph) * p.sw : 0)) * dt; p.y += p.vy * dt;
        if (p.y > H + 24 || p.x < -32 || p.x > cw + 32) continue;
        const pr = p.age / p.lf, rem = 1 - pr, a = p.a * (p.age < 0.06 ? p.age / 0.06 : 1) * rem * rem;
        if (a > 0.005) {
          ctx.globalAlpha = a;
          if (di) { const m0 = !p.k, rad = m0 ? p.r * (0.7 + 0.9 * pr) : p.r * (p.k === 2 ? 2.1 : 1.9); ctx.drawImage(m0 ? spM : spD, p.x - rad, p.y - rad, rad * 2, rad * 2); }
          else if (fn(ctx.beginPath) && fn(ctx.arc) && fn(ctx.fill)) { ctx.fillStyle = lt ? '#94b8dc' : '#dcecff'; ctx.beginPath(); ctx.arc(p.x, p.y, p.k ? p.r : p.r * 0.4, 0, 6.2832); ctx.fill(); }
        }
        pool[wi++] = p;
      }
      pool.length = wi; if (wc >= wi) wc = 0;
      return wi ? (sR = rF(step)) : clr();
    };
    const ensureCv = (sh, w) => {
      const nd = dpr();
      if (cv && ctx && aSh === sh && cv.isConnected !== false) {
        if (cw !== w || cd !== nd) { cw = w; cd = nd; cv.width = M.round(w * nd); cv.height = M.round(H * nd); !fn(ctx.setTransform) && nd !== 1 && ctx.scale?.(nd, nd); }
        return true;
      }
      cv?.remove?.(); cv = ctx = null;
      const c = D.createElement('canvas'), c2 = c?.getContext?.('2d');
      if (!c2) return false;
      c.className = 'ag-cs-snow-shed-cv'; c.width = M.round(w * nd); c.height = M.round(H * nd);
      !fn(c2.setTransform) && nd !== 1 && c2.scale?.(nd, nd);
      sh.appendChild(c); cv = c; ctx = c2; aSh = sh; cw = w; cd = nd;
      return true;
    };
    const has = (p, c) => { if (!p || !c) return false; if (fn(p.contains)) return p.contains(c); for (let x = c; x; x = x.parentElement || x.parentNode) if (x === p) return true; return false; };
    const triggerShed = (sc, op = null) => {
      const t = now(), isT = op?.mode === 'type';
      if (dead || susp() || !sn.size || !oR || (isT ? t - lTy < TC : t - lBu < BC)) return false;
      let el = null;
      for (const e of sn.keys()) if (isOvVis(e) && (!sc || has(e.parentElement, sc))) { el = e; break; }
      const sh = el?.parentElement;
      if (!sh) return false;
      const cov = measureSnowCoverage(el, op?.caretRatio, cs), ld = isT ? cov.effectiveLoad : cov.burstLoad;
      lLoad = ld;
      if (ld < ML) return false;
      const w = el.getBoundingClientRect().width | 0;
      if (w < 80 || !ensureCv(sh, w)) return false;
      markInteraction(); isT ? (lTy = t) : (lBu = t);
      spawn(w, isT, op?.caretRatio, cov);
      if (!sR) { pTs = 0; sR = rF(step); }
      return true;
    };
    const triggerTypingShed = (sc, op = null) => triggerShed(sc, { ...(op || {}), mode: 'type' });
    const syncState = () => !dead && ((lStrAt = -1e9), syncCvs(), susp() ? clr() : wakeHeld());
    const bus = busOf();
    fn(bus?.subscribe) && T(() => { busOff = bus.subscribe('holiday-snow-enhancer', () => !dead && syncOverlays(), { doc: D, win: W, priority: 'low', throttleMs: 120, observeOptions: { childList: true, subtree: true, attributes: true, attributeFilter: ['data-testid'] } }); });
    syncOverlays();
    return {
      syncState, syncOverlays, invalidateRects: inv, markInteraction, triggerShed, triggerTypingShed,
      getStatus: () => {
        let held = 0, sk = 0; sl.forEach((s) => (held += s.h)); cvM.forEach((r) => (sk += r.sf));
        return { status: dead ? 'destroyed' : 'active', wrappedOverlays: sn.size, wrappedCanvases: cvM.size, rafGuarded: !!oR, pointerGuarded: !!oAdd, heldSlots: held, shedActive: !!cv, particleCount: pool.length, snowLoad: lLoad, minGapMs: gapOf(now()), streamingThrottled: busy(), interceptedPointerMoves: icPM, idleQuiesced: canFreeze(now()), observedSnowRafCount: obsCnt, skippedCanvasFrames: sk };
      },
      destroy: () => {
        if (dead) return;
        dead = 1; clr(); T(() => busOff?.()); busOff = 0;
        sn.forEach((r, e) => unw(e, r)); [...cvM.entries()].forEach(([c, r]) => unwCv(c, r));
        guard(0); spM = spD = null;
      },
    };
  }
  const api = { isSnowRafCallback, isHostSnowPointerMove, measureSnowCoverage, mountHolidaySnowEnhancer };
  typeof module < 'u' && (module.exports = api);
  G.__agPrismSnowEnhancerFactory = api;
})(globalThis);
