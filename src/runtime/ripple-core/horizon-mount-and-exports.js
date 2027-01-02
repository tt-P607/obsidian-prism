// Horizon glow mount lifecycle, worker shaders, and public API return
  const expClamp = (v) => (v > 40 ? 0 : M.exp(-v));
  function parseAmbientScale(raw) {
    if (raw == null || raw === '') return 1;
    const n = Number(raw);
    return !isFin(n) ? 1 : _c01(n > 1 ? n / 100 : n);
  }

  function mountBrandHorizonGlow(canvas, opts = {}) {
    if (!canvas) {
      const N = () => {}, F0 = () => false, dA = () => ({ ...DEFAULT_HORIZON_AURA });
      return {
        mode: 'none', resize: N, invalidate: N, clear: N, draw: N, dispose: N,
        setAuraParams: dA, getAuraParams: dA,
        getExtendedState: () => ({ ...DEFAULT_HORIZON_AURA, spectrum: 'default', semantic: 'none', ambientIntensity: 1, sleeping: true }),
        drawStaticSnapshot: F0, isSleeping: () => true, isContextLost: F0,
      };
    }
    const extRen = opts.externalRenderer || null, cf = clampFinite, mx = M.max, mn = M.min;
    const ren = pickRen(canvas, opts, () => createBrandHorizonGLRenderer(canvas), () => createBrandHorizon2DRenderer(canvas));
    const MAX_GLOW_BACKING_PIXELS = 460800;
    const isConvGlow = opts.conv !== U ? !!opts.conv : /\bag-cs-conv-glow\b/.test(String(canvas.className || ''));
    let cssW = mx(0, Number(opts.width ?? canvas.clientWidth ?? 0)), cssH = mx(0, Number(opts.height ?? canvas.clientHeight ?? 0));
    const maxDpr = extRen ? 2 : 1.75;
    const capGlowDpr = (nw, nh, rawD) => {
      let nd = mx(0.5, mn(maxDpr, Number(rawD || 1)));
      if (!extRen && isConvGlow && ren?.mode === 'webgl2' && nw > 0 && nh > 0) {
        const area = nw * nd * nh * nd;
        if (area > MAX_GLOW_BACKING_PIXELS) nd = mx(0.5, M.floor(nd * M.sqrt(MAX_GLOW_BACKING_PIXELS / area) * 1000) / 1000);
      }
      return nd;
    };
    let dpr = capGlowDpr(cssW, cssH, opts.dpr || 1);
    const bAura = {
      reach: cf(opts.reach, DEFAULT_HORIZON_AURA.reach, .05, 1),
      prism: cf(opts.prism, DEFAULT_HORIZON_AURA.prism, 0, 1),
      surge: cf(opts.surge, DEFAULT_HORIZON_AURA.surge, -1, 1),
      speed: cf(opts.speed, DEFAULT_HORIZON_AURA.speed, 0, 3),
    };
    const aAura = { ...bAura };
    let bSpec = opts.spectrum !== U ? String(opts.spectrum) : (opts.accent !== U ? String(opts.accent) : null);
    let bSem = opts.semantic !== U ? String(opts.semantic) : 'none', bAmb = cf(opts.ambientIntensity, 1, 0, 1);
    let aSpec = bSpec || 'default', aSem = bSem, aAmb = bAmb;
    let hasCust = !!extRen || opts.reach !== U || opts.prism !== U || opts.surge !== U || opts.speed !== U;
    let startMs = null, lastClk = null, lastRaw = null, flowSec = 0, lastDraw = -Infinity;
    let lDark = null, lStr = -1, lReach = -1, lPrism = -1, lSurge = -9, lSpeed = -1, lConv = null;
    let lSpec = -1, lSem = -1, lPal = '', semMix = 0, holdSem = 0, clrZ = false, stale = true, slp = false;
    const unbindCtx = extRen ? null : bindCtxEv(canvas, (e) => { e?.preventDefault?.(); try { opts?.onContextLost?.(e); } catch {} }, () => { try { ren?.build?.(); } catch {} stale = true; });
    function syncSize(w, h, ndIn) {
      const nw = mx(0, M.round(Number(w || 0))), nh = mx(0, M.round(Number(h || 0)));
      const nd = capGlowDpr(nw, nh, ndIn || dpr || 1);
      if (extRen) {
        if (extRen.resize(nw, nh, nd)) { cssW = nw; cssH = nh; dpr = nd; clrZ = false; stale = true; }
        return;
      }
      const pw = mx(1, M.round(nw * nd)), ph = mx(1, M.round(nh * nd));
      if (nw !== cssW || nh !== cssH || nd !== dpr || canvas.width !== pw || canvas.height !== ph) {
        cssW = nw; cssH = nh; dpr = nd;
        if (nw > 0 && nh > 0) { canvas.width = pw; canvas.height = ph; }
        clrZ = false; stale = true;
      }
    }
    if (!extRen && cssW > 0 && cssH > 0 && (!canvas.width || !canvas.height)) syncSize(cssW, cssH, dpr);
    function setAuraParams(ex) {
      if (!ex || typeof ex !== 'object') {
        Object.assign(bAura, DEFAULT_HORIZON_AURA);
        bSpec = null; bSem = aSem = 'none'; bAmb = aAmb = 1; aSpec = 'default'; hasCust = !!extRen;
      } else {
        for (const k of ['reach', 'prism', 'surge', 'speed']) {
          if (ex[k] !== U) bAura[k] = cf(ex[k], bAura[k], k === 'surge' ? -1 : k === 'reach' ? .05 : 0, k === 'speed' ? 3 : 1);
        }
        if (ex.spectrum !== U || ex.accent !== U) bSpec = aSpec = String(ex.spectrum ?? ex.accent);
        if (ex.semantic !== U) bSem = aSem = String(ex.semantic);
        if (ex.ambientIntensity !== U) bAmb = aAmb = cf(ex.ambientIntensity, bAmb, 0, 1);
        hasCust = true;
      }
      Object.assign(aAura, bAura); stale = true;
      return { ...aAura };
    }
    const clearCv = () => { ren?.clear?.(); clrZ = true; slp = true; };
    function renderIn(nowIn, arg1 = {}, sArg, exArg, fStatic = false) {
      if (!ren) return false;
      if (extRen) { if (!extRen.canDraw()) return false; }
      else if (canvas.width <= 0 || canvas.height <= 0 || isCanvasDocHidden(canvas)) return false;
      if (fStatic && nowIn && typeof nowIn === 'object') { exArg = sArg; sArg = arg1; arg1 = nowIn; nowIn = 0; }
      const isObj = typeof arg1 === 'object' && arg1 !== null;
      let still = fStatic, dark = true, rawS = 1, ex = null;
      if (isObj) {
        still = fStatic || !!(arg1.still || arg1.staticSnapshot);
        dark = arg1.dark !== false; rawS = arg1.strength ?? arg1.prismStrength ?? 1;
        const nest = sArg && typeof sArg === 'object' ? sArg : (arg1.extra && typeof arg1.extra === 'object' ? arg1.extra : null);
        if (nest || 'reach,prism,surge,speed,spectrum,accent,semantic,ambientIntensity,continuous,wpPalette,conv'.split(',').some((k) => arg1[k] !== U)) {
          ex = nest ? { ...arg1, ...nest } : arg1;
        }
      } else {
        dark = arg1 !== false; rawS = sArg ?? 1; ex = exArg && typeof exArg === 'object' ? exArg : null;
        still = fStatic || !!(ex && (ex.still || ex.staticSnapshot));
      }
      const amb = ex && ex.ambientIntensity !== U ? cf(ex.ambientIntensity, bAmb, 0, 1) : bAmb;
      aAmb = amb;
      const str = cf(rawS, 1, 0, 1) * amb;
      if (amb <= 0 || (fStatic && str <= 0)) { if (!clrZ) clearCv(); else slp = true; return false; }
      const ga = (k, lo, hi) => (ex?.[k] !== U ? cf(ex[k], bAura[k], lo, hi) : bAura[k]);
      const reach = ga('reach', .05, 1), prism = ga('prism', 0, 1), surge = ga('surge', -1, 1), speed = ga('speed', 0, 3);
      const wp = _wpN(ex?.wpPalette), pk = wp ? String(ex.wpPaletteKey || (wp.m ? 'm' : wp.c[0])) : '';
      const rawSp = ex && (ex.spectrum !== U || ex.accent !== U) ? (ex.spectrum ?? ex.accent) : bSpec;
      const specC = wp?.m ? 5 : rawSp != null ? resolveHorizonSpectrumCode(rawSp) : detectHostSpectrumCode(canvas, dark);
      const rawSem = ex?.semantic !== U ? ex.semantic : bSem, semC = resolveHorizonSemanticCode(rawSem);
      aAura.reach = reach; aAura.prism = prism; aAura.surge = surge; aAura.speed = speed;
      aSpec = rawSp || (specC === 1 ? 'warm' : 'default'); aSem = String(rawSem || 'none');

      const rawNow = Number(nowIn || 0);
      const inSec = !extRen && (ex?.timeUnit === 'sec' || (!isObj && lastRaw !== null && rawNow > 0 && rawNow < 1e4 && M.abs(rawNow - lastRaw) > 0 && M.abs(rawNow - lastRaw) < .5));
      lastRaw = rawNow;
      const nowMs = inSec ? rawNow * 1000 : rawNow;
      if (startMs === null) startMs = nowMs;
      const ext = !!ex || hasCust, realSec = still ? 0 : mx(0, (nowMs - startMs) / 1000);
      const ramp = still || fStatic || ext ? 1 : -(M.cos(M.PI * _c01(realSec / 1.4)) - 1) * .5;
      const baseP = mx(.22, ramp);
      const isConv = ex?.conv !== U ? !!ex.conv : (opts.conv !== U ? !!opts.conv : /\bag-cs-conv-glow\b/.test(String(canvas.className || '')));
      const dirty = fStatic || dark !== lDark || isConv !== lConv || specC !== lSpec || semC !== lSem || pk !== lPal || M.abs((semC > 0 ? 1 : 0) - semMix) > .005 || M.abs(str - lStr) >= .005 || M.abs(reach - lReach) >= .002 || M.abs(prism - lPrism) >= .002 || M.abs(surge - lSurge) >= .001 || M.abs(speed - lSpeed) >= .005;
      const gap = ren.mode === 'webgl2' || extRen ? 0 : ext ? 14 : baseP < 1 ? 33 : 42;
      if (!extRen && !stale && !dirty && (still || (gap > 0 && M.abs(nowMs - lastDraw) < gap))) { if (fStatic) slp = true; return false; }
      let dt = 0;
      if (fStatic) { if (flowSec === 0) flowSec = 2.4; lastClk = nowMs; slp = true; }
      else if (still) { lastClk = nowMs; slp = true; }
      else {
        slp = false;
        if (lastClk === null || nowMs < lastClk) { if (lastClk === null && !extRen) flowSec = mn(2.4, realSec * speed); lastClk = nowMs; }
        else { dt = mn(.35, mx(0, (nowMs - lastClk) / 1000)); lastClk = nowMs; flowSec += dt * speed; }
      }
      if (semC > 0) holdSem = semC;
      if (fStatic || still) semMix = semC > 0 ? 1 : 0;
      else { const tgt = semC > 0 ? 1 : 0; semMix += (tgt - semMix) * mn(1, mx(.04, dt / .45)); if (M.abs(tgt - semMix) < .01) semMix = tgt; }
      const effSem = holdSem > 0 && semMix > .005 ? holdSem + (1 - semMix) * .98 : 0;
      const breath = fStatic ? .64 : still ? .58 : .46 + .24 * M.sin(flowSec * 1.15) + .06 * M.sin(flowSec * 2.05 + .9);
      const inten = !ext && str >= .999 ? breath * (.2 + .8 * str) : breath * (.55 + .45 * str);
      const pres = baseP * (str <= 0 ? 0 : str >= .999 ? 1 : M.pow(str, .78));
      const pWp = _wp, pCv = _convMode;
      _wp = wp; _convMode = isConv;
      try { ren.draw(canvas.width || 0, canvas.height || 0, dpr, 12 + flowSec, dark, inten, pres, reach, prism, surge, speed, specC, effSem, { still: !!still, continuous: !!ex?.continuous }); }
      finally { _wp = pWp; _convMode = pCv; }
      clrZ = stale = false;
      lastDraw = nowMs; lDark = dark; lConv = isConv; lStr = str; lReach = reach; lPrism = prism; lSurge = surge; lSpeed = speed; lSpec = specC; lSem = semC; lPal = pk;
      return true;
    }
    return {
      mode: ren ? ren.mode : 'none', isContextLost: () => !!(ren?.isContextLost?.()),
      getBufferSize: () => (ren?.getBufferSize ? ren.getBufferSize() : { width: canvas.width || 0, height: canvas.height || 0, dpr }),
      releaseBackingStore() { stale = true; slp = true; ren?.releaseBackingStore?.(); },
      resize: syncSize, invalidate() { stale = true; }, clear: clearCv, setAuraParams,
      getAuraParams: () => ({ ...aAura }),
      getExtendedState: () => ({ ...aAura, spectrum: aSpec, semantic: aSem, ambientIntensity: aAmb, sleeping: slp || !!(ren?.isSleeping?.()) }),
      isSleeping: () => slp || !!(ren?.isSleeping?.()),
      draw: (n, a = {}, s, e) => renderIn(n, a, s, e, false),
      drawStaticSnapshot: (n, a = {}, s, e) => { stale = true; return renderIn(n, a, s, e, true); },
      dispose(keep) {
        slp = true;
        unbindCtx?.();
        ren?.dispose(keep);
      },
    };
  }
