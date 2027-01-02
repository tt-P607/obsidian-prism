// Mascot rig stage, composer geometry dirty notifications & clearance measurement.
let msRoot = null;
let msRig = null;
let msAnc = null;
let msOrch = null;
let msLastTier;
let msLastHostSleep = false;
let msActAt = 0;
let crabRmT = 0;
let queuedCrabAnchor = null;
let lastQueuedRoofH = 48;
let prevRoofKind = '';
let hasTt = false;
let hasSnowOff = false;
let hadCrabClearance = true;
let hadClassicComp = true;
let geomDirtyQueued = false;
let geomDirtyReason = '';
let tkMicroQueued = false;
const seenClrWraps = new WeakSet();

const notifyMascot = (eventName, payload) => safe(() => msRig?.notify?.(eventName, payload || {}));
const syncRigPwr = () => safe(() => msRig?.syncPowerState?.());

const notifyComposerGeomDirty = (reason = 'layout') => {
  if (destroyed) return;
  geomDirtyReason = reason || 'layout';
  if (geomDirtyQueued) return;
  geomDirtyQueued = true;
  const flush = () => {
    geomDirtyQueued = false;
    if (destroyed) return;
    const why = geomDirtyReason;
    safe(() => prismRimCtl.invalidateGeometry?.(why));
    safe(() => smoothCaretCtl.invalidateLayout?.());
    safe(() => smoothCaretCtl.queue?.(false, false, false, true));
    safe(() => wp('SnowEnhancer')?.invalidateRects?.());
    const E_GD = 'ag-prism-composer-geom-dirty';
    const d = { detail: { reason: why } };
    safe(() => W?.dispatchEvent?.(isFn(W.CustomEvent) ? new W.CustomEvent(E_GD, d) : { type: E_GD, ...d }));
  };
  if (isFn(GT.queueMicrotask)) queueMicrotask(flush);
  else Promise.resolve().then(flush);
};

const unmountCrab = () => {
  crabRmT = cT(crabRmT);
  safe(() => getMascotHop()?.cancelForStage?.(msRoot));
  safe(() => msRig?.dispose?.());
  msRoot?.[K_PE]?.removeChild(msRoot);
  const hadCrabAttr = ha(de(), A_HC);
  ra(msAnc, A_CA);
  tA(de(), A_HC, false);
  msRoot = msRig = msAnc = msOrch = queuedCrabAnchor = null;
  msLastTier = undefined;
  msLastHostSleep = hasTt = false;
  lastQueuedRoofH = 48;
  prevRoofKind = '';
  if (hadCrabAttr) notifyComposerGeomDirty('mascot-unmount');
};

const syncCrab = (activeCard, activeInfo, modelInfo, yieldMode, roofH = 0, lRes, rRes, preWinter) => {
  if (!isMascotEnabled() || isExtTheme()) return unmountCrab();
  const html = de();
  const hop = getMascotHop();
  if (!activeCard) {
    safe(() => hop?.cancelForStage?.(msRoot));
    msRoot?.[K_PE]?.removeChild(msRoot);
    syncRigPwr();
    if (msAnc) {
      ra(msAnc, A_CA);
      msAnc = null;
    }
    prevRoofKind = '';
    if (ha(html, A_HC)) {
      if (!destroyed) {
        if (!crabRmT)
          crabRmT = ST(() => {
            crabRmT = 0;
            if (!destroyed && !msAnc) runGuardedMut(() => ra(html, A_HC));
          }, 220);
      } else ra(html, A_HC);
    }
    return;
  }
  const winterNow = typeof preWinter === 'boolean' ? preWinter : isHostWinterVisible();
  crabRmT = cT(crabRmT);
  if (!msRoot) {
    msRoot = mkEl('div');
    msRoot.className = 'ag-cs-crab ag-cs-dual-stage';
    sas(msRoot, [['data-mascot-stage', 'true'], ['aria-hidden', 'true'], ...OWN_A]);
  }
  const hc = queuedCrabAnchor || activeCard;
  const ak = queuedCrabAnchor ? 'queued' : 'composer';
  const prevP = msRoot[K_PE];
  const prevAk = (prevP && ga(prevP, A_CA)) || prevRoofKind;
  const commitAnc = () => {
    if (msRoot[K_PE] !== hc) {
      ra(msAnc, A_CA);
      sa(hc, A_CA, ak);
      apCh(hc, msRoot);
      msAnc = hc;
      return true;
    }
    setAttrIfChanged(hc, A_CA, ak);
    return false;
  };
  let reattached = false;
  const pIb = prevP && cl(prevP, S_IB);
  const hIb = cl(hc, S_IB);
  const sameIb = !!(pIb && hIb && pIb === hIb);
  const hopBase = { stageEl: msRoot, motionLevel: getMotLvl(), reducedMotion: motionReduced(), doc: D, win: W };
  const runVert = (fromAnchor, toAnchor, dir, deltaPx) =>
    hop?.runVerticalRoofTransition?.({
      ...hopBase,
      fromAnchor,
      toAnchor,
      direction: dir,
      deltaPx,
      onComplete: () => !destroyed && dir === 'gravity-land' && notifyMascot('roof-land', {}),
    });
  const isVertRoof =
    prevP &&
    prevP !== hc &&
    ((prevAk === 'composer' && ak === 'queued' && sameIb) ||
      (prevAk === 'queued' && ak === 'composer' && (sameIb || prevP[K_IC] === false || prevP.hidden)));
  const runHop = hop?.runMascotHopTransition;
  const dirOf = (up) => (up ? 'hop-up' : 'gravity-land');

  if (isVertRoof && isFn(hop?.runVerticalRoofTransition)) {
    reattached = commitAnc();
    runVert(prevP, hc, dirOf(ak === 'queued'), roofH > 0 ? roofH : lastQueuedRoofH || 48);
  } else if (prevP && prevP !== hc && isFn(runHop)) {
    const hopRes = runHop.call(hop, {
      ...hopBase,
      fromAnchor: prevP,
      toAnchor: hc,
      anchorKind: ak,
      onCommitAnchor: () => {
        if (destroyed || !msRoot || isDis(hc)) return false;
        runGuardedMut(commitAnc);
        syncRigPwr();
        return true;
      },
    });
    if (!hopRes?.animated) reattached = commitAnc();
  } else {
    const ts = prevP === hc && hop?.getTransitionState?.();
    if (ts?.active && !incS(['hop-up', 'gravity-land'], ts.phase) && isFn(runHop))
      safe(() => runHop.call(hop, { ...hopBase, fromAnchor: prevP, toAnchor: hc }));
    reattached = commitAnc();
    const dh = M.abs(roofH - lastQueuedRoofH);
    if (prevP === hc && ak === 'queued' && roofH > 0 && lastQueuedRoofH > 0 && dh >= 12)
      runVert(hc, hc, dirOf(roofH > lastQueuedRoofH), dh);
  }
  if (ak === 'queued' && roofH > 0) lastQueuedRoofH = roofH;
  prevRoofKind = ak;
  if (html) {
    if (!ha(html, A_HC)) {
      setAttrIfChanged(html, A_HC, '1');
      notifyComposerGeomDirty('mascot-mount');
    } else setAttrIfChanged(html, A_HC, '1');
  }
  const nextYield = yieldMode === 'peek' || yieldMode === 'leap' ? yieldMode : 'none';
  tA(msRoot, 'data-ag-mascot-peek', nextYield === 'peek');
  const isOrch = !!modelInfo?.isOrchestrator;
  const curTier = lcw(modelInfo?.tier);
  const isHi = curTier === 'high' || curTier === 'xhigh';
  const nextState = {
    camp: modelInfo?.mascotCamp || modelInfo?.camp || 'gemini',
    mascot: cfg.mascot,
    streaming: !!activeInfo?.r,
    streamTier: isHi || isOrch ? 3 : 2,
    hasError: !!activeInfo?.e,
    yieldMode: nextYield,
    leapOffsetY: 0,
    popoverRightWidth: 0,
    leftReserveWidth: lRes || 0,
    rightReserveWidth: rRes || 0,
    miniPileEnabled: /minis$|\+m$/.test(cfg.mascot),
    orchestrator: isOrch,
    reducedMotion: motionReduced(),
    winter: winterNow,
  };
  const rigMod = gMod('__agDualMascotRig');
  const mountFn = rigMod && (rigMod.mountDualMascotStage || rigMod.createDualMascotRig);
  const rigHash = rigMod?.__prismCodeHash || '';
  if (msRig && rigMod && (msRig.__r !== rigMod || (rigHash && msRig.__h !== rigHash))) {
    safe(() => (msRig.dispose || msRig.destroy)?.call(msRig));
    msRig = null;
    msRoot[K_TC] = '';
  }
  if (!msRig && mountFn && canMountRealCanvas(msRoot)) {
    msRig =
      safe(() => {
        const r = mountFn(msRoot, nextState);
        if (r) {
          r.__r = rigMod;
          r.__h = rigHash;
        }
        return r;
      }) || null;
  } else {
    safe(() => msRig?.setState?.(nextState));
    if (reattached) syncRigPwr();
  }
  if (!reattached) {
    if (msOrch !== null && msOrch !== isOrch) notifyMascot('orchestrator', { on: isOrch });
    if (msLastTier !== undefined && msLastTier !== curTier && isHi) notifyMascot('effort-tier', { tier: curTier });
  }
  msOrch = isOrch;
  msLastTier = curTier;
  const chatSleep = ga(html, 'data-ag-prism-mode') === 'chat';
  if (msLastHostSleep !== chatSleep) {
    msLastHostSleep = chatSleep;
    notifyMascot('host-sleep', { sleep: chatSleep });
  }
};

// Takeover & queued clearance measurement
const findTkCards = (sc) => {
  if (!sc) return [];
  const out = [];
  const seen = new Set();
  const add = (e) => {
    if (e && !seen.has(e)) {
      seen.add(e);
      out.push(e);
    }
  };
  for (const e of qa(sc, TK_SEL)) if (!e[K_PE] || !cl(e[K_PE], TK_SEL)) add(e);
  for (const o of qa(sc, S_AQO)) {
    const h = cl(o, TK_SEL) || cl(o, '.agy-takeover-card') || o[K_PE];
    if (h && h !== sc && h !== D.body && !qs(h, S_IB)) add(h);
  }
  return out;
};
const setClr = (el, a, on, gap = '46px') => {
  if (!el) return false;
  if (on) {
    seenClrWraps.add(el);
    const c1 = ga(el, a) !== '1' && (setAttrIfChanged(el, a, '1'), true);
    const mb = gp(el, 'margin-bottom');
    const c2 = gap
      ? mb !== gap && (sp(el, 'margin-bottom', gap, 'important'), true)
      : mb && (rp(el, 'margin-bottom'), true);
    return !!(c1 || c2);
  }
  if (!ha(el, a)) return false;
  ra(el, a);
  rp(el, 'margin-bottom');
  return true;
};
const isRunOpen = (el) => tidOf(el) === T_RP && incS(clsOf(el), 'grid-rows-[1fr]');
const isHidEl = (el, lay, m) => {
  if (
    !isElementLike(el) ||
    isAttrHid(el) ||
    /(?:^|\s)(?:hidden|sr-only|grid-rows-\[0fr\]|h-0|max-h-0)(?:\s|$)/.test(clsOf(el))
  )
    return true;
  const sd = gp(el, 'display');
  if (sd === 'none') return true;
  const sv = gp(el, 'visibility');
  if (sv === 'hidden') return true;
  const cs = (!sd || !sv) && csOf(el, m);
  const dp = sd || cs?.display || '';
  const vs = sv || cs?.visibility || '';
  if (dp === 'none' || vs === 'hidden') return true;
  if (dp === 'contents' || (!dp && clHas(el, 'contents')) || !lay || isRunOpen(el)) return false;
  if (isFn(el.checkVisibility) && !el.checkVisibility()) return true;
  const r = rc(el);
  return !!(r && (r.height <= 1 || r.width <= 1));
};
const hasVisQ = (el, lay, d = 0, m = null) => {
  if (!el || d > 4 || /(?:^|\s)ag-(?:cs|v2|prism|omni|pulse)-/.test(clsOf(el) + ' ' + (el.id || ''))) return false;
  if (isHidEl(el, lay, m)) {
    const p = lay && !isHidEl(el, false, m) && qs(el, S_RP);
    if (!p || !isRunOpen(p)) return false;
    for (let c = p; c && c !== el; c = c[K_PE]) if (isHidEl(c, false, m)) return false;
    return true;
  }
  const t = tidOf(el);
  if (t === T_RP) return incS(clsOf(el), 'grid-rows-[1fr]');
  if (t === T_QM) return true;
  const ch = chOf(el);
  const clen = ch ? ch.length : 0;
  if (!clen) return !!(el[K_TC] || '').trim() || /^(?:IMG|SVG|CANVAS|INPUT|TEXTAREA|BUTTON)$/.test(tagU(el));
  if (el.childNodes)
    for (let i = 0; i < el.childNodes.length; i++)
      if (el.childNodes[i]?.nodeType === 3 && String(el.childNodes[i].nodeValue || '').trim()) return true;
  for (let i = 0; i < clen; i++) if (hasVisQ(ch[i], lay, d + 1, m)) return true;
  return false;
};
const findVisQueuedCard = (el, lay, m) => {
  if (!el || isHidEl(el, lay, m)) return null;
  const q = tidOf(el) === T_QM ? el : qs(el, _ts(T_QM));
  if (!q || isHidEl(q, lay, m)) return null;
  for (let c = q[K_PE]; c && c !== el; c = c[K_PE]) if (isHidEl(c, lay, m)) return null;
  return q;
};
const measureTopToolbarZone = (tb, card, ib, m) => {
  const cr = rc(card) || rc(ib);
  const sw = rd(cr?.width || card?.offsetWidth || 0);
  const spans = [];
  if (!tb || !cr || sw <= 0) return [0, 0, 0];
  for (const b of qa(tb, 'button,[role="button"],a')) {
    const r = !isHidEl(b, false, m) && rc(b);
    if (r && r.width > 1 && r.height > 1) {
      const l = mx(0, r.left - cr.left);
      const u = mn(sw, r.right - cr.left);
      if (u > l + 1) spans.push([mx(0, l - 6), mn(sw, u + 8)]);
    }
  }
  if (!spans.length) return [0, 0, 0];
  spans.sort((a, b) => a[0] - b[0]);
  let b0 = 0;
  let b1 = 0;
  let bw = 0;
  let cur = 0;
  for (const [l, u] of spans) {
    if (l - cur > bw) {
      b0 = cur;
      b1 = l;
      bw = l - cur;
    }
    if (u > cur) cur = u;
  }
  if (sw - cur > bw) {
    b0 = cur;
    b1 = sw;
    bw = sw - cur;
  }
  return bw < 104 ? [0, 0, 1] : [rd(b0), rd(sw - b1), 0];
};
const measureCardClr = (card, ib, isPrimary, m, pTk, skipLay) => {
  if (!ib) return null;
  const inSub = !!cl(ib, S_SUB);
  const og = !inSub && isPrimary;
  const ea = og && isMascotEnabled() && ga(de(), 'data-ag-prism-mode') !== 'chat';
  const mo = !!(ea && qs(ib, '[role="listbox"],[role="option"],' + _ts('slash-command-menu')));
  let _lay = skipLay || isExtTheme() ? false : void 0;
  let low = 0;
  let visTk = 0;
  let queuedAnchor = null;
  let queuedRoofH = 0;
  let ttZ = [0, 0, 0];
  let seenTt = 0;
  const getLay = () => (_lay ??= (card?.offsetHeight || rc(card)?.height || 0) > 0);
  const sh = cl(card, S_IBX) || card[K_PE];
  const ops = [];
  const pushOp = (el, a, on, g = '46px') => ops.push([el, a, on, g]);
  const pq = (el, ok) => {
    const on = !!(ea && ok && !low);
    pushOp(el, A_Q, on);
    if (on) low = 1;
  };

  if (sh && sh !== ib) {
    for (const ch of chOf(sh) || []) {
      if (ch === card) break;
      const p = tidOf(ch) === T_RP ? ch : qs(ch, S_RP);
      if (p) pq(ch, isRunOpen(p) && !isHidEl(ch, false, m) && !isHidEl(p, false, m));
      else {
        const tb = tidOf(ch) === 'input-box-bottom-toolbar' ? ch : qs(ch, S_TB);
        const ly = tb ? getLay() : false;
        const ttOn = !!(ea && !seenTt && tb && !isHidEl(ch, ly, m) && !isHidEl(tb, ly, m));
        if (ttOn) {
          seenTt = 1;
          if (!skipLay) ttZ = measureTopToolbarZone(tb, card, ib, m);
        }
        pushOp(ch, A_TT, ttOn, '');
      }
    }
    for (const oldTt of qa(sh, '[' + A_TT + ']'))
      if (!ops.some(([el, a]) => a === A_TT && el === oldTt)) pushOp(oldTt, A_TT, false, '');
  }
  let stop = sh && sh !== ib ? sh : card;
  while (stop?.[K_PE] && stop[K_PE] !== ib) stop = stop[K_PE];
  const ibC = chOf(ib);
  let stopIdx = -1;
  if (ibC)
    for (let i = 0; i < ibC.length; i++)
      if (ibC[i] === stop) {
        stopIdx = i;
        break;
      }
  for (let i = stopIdx - 1; i >= 0; i--) {
    const ch = ibC[i];
    if (clHas(ch, 'hidden-if-empty') && ch.childNodes?.length === 0) {
      pq(ch, 0);
      continue;
    }
    const qCard = ea && !low && !queuedAnchor ? findVisQueuedCard(ch, getLay(), m) : null;
    if (qCard) {
      queuedAnchor = qCard;
      if (getLay()) queuedRoofH = rd(qCard.offsetHeight || rc(qCard)?.height || 0);
      pushOp(ch, A_Q, false);
      continue;
    }
    pq(ch, hasVisQ(ch, getLay(), 0, m));
  }
  const slot = clHas(ib[K_PE], 'contents') ? ib[K_PE] : ib;
  const wrap = slot[K_PE];
  const scope = og ? cl(ib, S_CV) || D : wrap;
  if (scope) {
    const seen = new Set();
    let all = findTkCards(scope);
    if (og && !all.length && scope !== D) all = findTkCards(D).filter((c) => isTkInScope(c, scope));
    for (let i = all.length - 1; i >= 0; i--) {
      const c = all[i];
      if (!inSub && cl(c, S_SUB)) continue;
      let tgt = c;
      let hid = 0;
      for (let cur = c, d = 0; cur && cur !== scope && cur !== D.body && d < 5; cur = cur[K_PE], d++) {
        if (isHidEl(cur, false, m)) hid = 1;
        if (wrap && cur[K_PE] === wrap && cur !== slot && !isCt(cur, m) && !qs(cur, S_IB)) tgt = cur;
      }
      if (tgt === c) {
        const p = c[K_PE];
        const pos = styV(p, 'position', m);
        const isAbsFix = pos
          ? pos === 'absolute' || pos === 'fixed'
          : /(?:^|\s)(?:absolute|fixed)(?:\s|$)/.test(clsOf(p));
        if (
          p &&
          p !== scope &&
          p !== wrap &&
          p !== D.body &&
          p !== ib &&
          !tidOf(p) &&
          chOf(p)?.length === 1 &&
          !isCt(p, m) &&
          !qs(p, S_IB) &&
          !isAbsFix
        )
          tgt = p;
      }
      if (!hid) visTk = 1;
      if (seen.has(tgt)) continue;
      const on = !!(ea && !hid && !low);
      if (og && on) pTk?.add(tgt);
      if (og || !pTk?.has(tgt))
        pushOp(tgt, A_TK, on, tgt === c && (tidOf(c) === T_TK || clHas(c, 'agy-takeover-frame')) ? '52px' : '46px');
      if (on) low = 1;
      seen.add(tgt);
    }
    for (const s of qa(scope, '[' + A_TK + ']'))
      if (!seen.has(s) && (inSub || !cl(s, S_SUB)) && (og || !pTk?.has(s))) pushOp(s, A_TK, false);
  }
  return { ib, mo, ops, og, tko: !!(og && ea && visTk), qa: queuedAnchor, qh: queuedRoofH, tt: !!seenTt, ttZ };
};
const syncCrabClearance = (p) => {
  if (!p) return;
  tA(p.ib, 'data-ag-cs-menu-open', p.mo);
  let chg = 0;
  for (const [el, a, on, g] of p.ops) if (setClr(el, a, on, g)) chg = 1;
  if (p.og) tA(de(), A_TKO, p.tko);
  if (chg) notifyComposerGeomDirty('mascot-clearance');
};
const clearCrabClearance = () => {
  let chg = false;
  for (const a of [A_Q, A_TK, A_TT])
    qaE(D, `[${a}]`, (e) => {
      if (setClr(e, a, false)) chg = true;
    });
  raAll('data-ag-cs-menu-open');
  if (chg) notifyComposerGeomDirty('mascot-clearance-clear');
};

/* @ui-core:exports */
void [msRoot, msRig, msAnc, msOrch, msLastTier, msLastHostSleep, msActAt, crabRmT, queuedCrabAnchor];
void [lastQueuedRoofH, prevRoofKind, hasTt, hasSnowOff, hadCrabClearance, hadClassicComp, geomDirtyQueued];
void [geomDirtyReason, tkMicroQueued, seenClrWraps, notifyMascot, syncRigPwr, notifyComposerGeomDirty];
void [unmountCrab, syncCrab, findTkCards, setClr, isRunOpen, isHidEl, hasVisQ, findVisQueuedCard];
void [measureTopToolbarZone, measureCardClr, syncCrabClearance, clearCrabClearance, (_v) => (msRoot = _v)];
void [(_v) => (msRig = _v), (_v) => (msAnc = _v), (_v) => (msOrch = _v), (_v) => (msLastTier = _v)];
void [(_v) => (msLastHostSleep = _v), (_v) => (msActAt = _v), (_v) => (crabRmT = _v)];
void [(_v) => (queuedCrabAnchor = _v), (_v) => (lastQueuedRoofH = _v), (_v) => (prevRoofKind = _v)];
void [(_v) => (hasTt = _v), (_v) => (hasSnowOff = _v), (_v) => (hadCrabClearance = _v)];
void [(_v) => (hadClassicComp = _v), (_v) => (geomDirtyQueued = _v), (_v) => (geomDirtyReason = _v)];
void [(_v) => (tkMicroQueued = _v)];
