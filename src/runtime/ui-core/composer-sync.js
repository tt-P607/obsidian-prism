// Active pane resolution, model card sync, syncModelState, syncComposers & conv pin.
let actPane = null;
let activeConvView = null;
let lastNotifiedPaneCard = null;
let lastNotifiedConvView = null;
let lastNotifiedCid = '';
let latestPrimaryModelInfo = null;
let latestPaneModelMap = new Map();
let lastSyncedAwaitingDecision = null;
let lastSyncedHasError = false;
const lastModelByCard = new WeakMap();
// Active pane resolution, model card sync, lightweight syncModelState(), syncComposers & conv pin
const isLmCard = (c) => !isDis(c) && !cl(c, S_SUB) && !c.hidden && c.style?.display !== 'none';
const isLiveMainConv = (v) => isLmCard(v) && !cl(v, S_HM) && !qs(v, S_HM);
const pruneDeadConv = () => {
  if (activeConvView && !isLiveMainConv(activeConvView)) activeConvView = null;
};
const isTkInScope = (e, sc) => !cl(e, S_SUB) && !(sc && cl(e, S_CV) && cl(e, S_CV) !== sc);
const findCardForTarget = (t) => {
  if (!t?.closest) return null;
  const qCC = `${S_IBCC},${S_CC}`;
  const c0 = cl(t, S_CC) || qs(cl(t, S_IB), S_CC);
  if (isLmCard(c0)) return c0;
  for (const s of [S_CV, '[data-tiling-pane]', '[data-side-panel-body]']) {
    const h = cl(t, s);
    const c = h && (s !== S_CV || !cl(h, S_SUB)) ? qs(h, qCC) : null;
    if (isLmCard(c)) return c;
  }
  const tk = cl(t, TK_SEL);
  if (tk && !cl(tk, S_SUB)) {
    for (let p = tk[K_PE], d = 0; p && p !== D.body && d < 5; p = p[K_PE], d++) {
      const pt = tidOf(p);
      if (pt === 'aux-pane-split' || pt === 'sidebar-split') break;
      const c = qs(p, qCC);
      if (isLmCard(c)) return c;
    }
  }
  return null;
};
const findConvForTarget = (t, fb) => {
  const cv = cl(t, S_CV) || cl(fb, S_CV) || qs(cl(t, '[data-tiling-pane]'), S_CV) || null;
  return isLiveMainConv(cv) ? cv : null;
};
const canHopFocus = (target, targetCard, currentCard, cards) => {
  const fn = getMascotHop()?.shouldTransferMascotFocus;
  return !isFn(fn) || !!fn({ target, targetCard, currentCard, cards, doc: D })?.allow;
};
const setPbHost = (h) => safe(() => (pbInst || W.__agCsPulseBridgeInst)?.setActiveHost?.(h));
const notifyActivePaneModules = (card, cv, force) => {
  const nc = isLmCard(card) ? card : null;
  const nv = isLiveMainConv(cv) ? cv : findConvForTarget(nc, nc);
  const nextCid = (nv && (ga(nv, K_CID) || resolveCascadeId(nv))) || (nc && resolveCascadeId(nc)) || '';
  const cidChanged = nextCid !== lastNotifiedCid;
  if (!force && !cidChanged && nc === lastNotifiedPaneCard && nv === lastNotifiedConvView) return;
  lastNotifiedPaneCard = nc;
  lastNotifiedConvView = nv;
  lastNotifiedCid = nextCid;
  const anc = nv || nc;
  if (nv) safe(() => convAuraCtl.setActiveView?.(nv));
  if (anc && getTelemetryMode() !== 'off') {
    setPbHost(
      safe(() => {
        const tel = getTel();
        if (!tel) return null;
        const hit = tel.setActiveBar?.(anc) || tel.getBarForView?.(anc) || null;
        if (force || cidChanged) tel.refresh?.({ immediate: true, ...(nextCid ? { cascadeId: nextCid } : {}) });
        return hit;
      }) || anc
    );
  }
  if ((force || cidChanged) && isFn(pbInst?.sync)) safe(() => void pbInst.sync());
};
const trackActivePaneFromTarget = (t, sched = true) => {
  if (destroyed || !t?.closest || cl(t, S_IGN_DLG)) return false;
  const nc = findCardForTarget(t);
  const nv = findConvForTarget(t, nc);
  if ((!nc && !nv) || ((!nc || nc === actPane) && (!nv || nv === activeConvView))) return false;
  if (nc && isMascotEnabled() && !canHopFocus(t, nc, actPane || msAnc, AF(qaD(S_IBCC)).filter(isLmCard))) return false;
  if (nc) actPane = nc;
  if (nv) activeConvView = nv;
  notifyActivePaneModules(actPane, activeConvView);
  if (sched) qSync('c');
  return true;
};
const resolveActivePrimaryCard = (cards) => {
  if (!cards?.length) {
    actPane = null;
    pruneDeadConv();
    return null;
  }
  if (actPane && incS(cards, actPane) && isLmCard(actPane)) return actPane;
  const hop = getMascotHop();
  const ac = findCardForTarget(D.activeElement);
  const pick =
    (ac && incS(cards, ac) && canHopFocus(D.activeElement, ac, null, cards) && ac) ||
    cards.find((c) => !cl(c, S_SUB) && !hop?.isSidePanelElement?.(c)) ||
    cards.find((c) => !cl(c, S_SUB)) ||
    cards[0] ||
    null;
  actPane = pick && !cl(pick, S_SUB) ? pick : null;
  const cv = findConvForTarget(actPane, actPane);
  if (cv) activeConvView = cv;
  else pruneDeadConv();
  return pick;
};
const detDecTk = (m, sc, incAttr) => {
  if (sc && isLiveMainConv(sc))
    for (const el of findTkCards(sc)) if (!cl(el, S_SUB) && !isHidEl(el, false, m)) return true;
  for (const el of incAttr ? [...findTkCards(D), ...qaD(`[${A_TK}="1"]`)] : findTkCards(D))
    if (isTkInScope(el, sc) && !isHidEl(el, false, m)) return true;
  return false;
};
const measureComposerSnowTops = (cs, skipLay) => {
  if (skipLay || !cs?.length) return null;
  let out = null;
  const on = isCompOn();
  for (const c of cs) {
    const sh = cl(c, S_IBX);
    if (!sh || !qs(sh, _ts('holiday-snow-overlay'))) continue;
    const cr = on && !(isF(c.offsetTop) && (!c.offsetParent || c.offsetParent === sh)) && rc(c);
    const sr = cr && rc(sh);
    const top = !on ? 0 : cr && sr ? rd(mx(0, cr.top - sr.top)) : isF(c.offsetTop) ? rd(c.offsetTop) : 0;
    (out ||= []).push([sh, top > 0 ? top + 'px' : '']);
  }
  return out;
};
const measureCrabClearanceAll = (skipLay) => {
  if (isExtTheme()) return null;
  const mascotOn = isMascotEnabled();
  const cs = AF(qaD(S_IBCC));
  const pc = resolveActivePrimaryCard(cs);
  const pv = findConvForTarget(pc, pc);
  const m = new Map();
  const sn = measureComposerSnowTops(cs, skipLay);
  if (!mascotOn) return { cs, pc, pv, sn, ad: detDecTk(m, pv) };
  const wv = !skipLay ? isHostWinterVisible() : void 0;
  const pTk = new Set();
  const bc = new Map();
  for (const c of pc ? [pc, ...cs.filter((x) => x !== pc)] : cs)
    bc.set(c, measureCardClr(c, cl(c, S_IB), c === pc, m, pTk, skipLay));
  const ad = detDecTk(m, pv);
  return { cs, pc, pv, sn, bc, ad, awA: ad || detDecTk(m, pv, true), wv };
};
const syncConvAuraSemantics = (activeInfo, preAwaiting) => {
  if (!isFn(convAuraCtl.setSemanticState)) return;
  const aw = typeof preAwaiting === 'boolean' ? preAwaiting : detDecTk();
  const err = !!activeInfo?.e;
  const fErr = err && !lastSyncedHasError;
  lastSyncedHasError = err;
  if (aw !== lastSyncedAwaitingDecision || fErr) {
    lastSyncedAwaitingDecision = aw;
    convAuraCtl.setSemanticState({ awaitingDecision: aw || null, hasError: fErr });
  }
};
const syncCardModelInfo = (card, isPrimary, inSubCard, basePathCtx, paneModelMap) => {
  const mg = modelGlyphCtl;
  const modelBtn = qs(card, _ts('model-selector-trigger'));
  const mInfo = mg.syncModelGlyphOnButton?.(modelBtn);
  if (!mInfo || inSubCard) return { mInfo: null, shifted: 0 };
  const cardCv = cl(card, S_CV);
  const cardPane = cl(card, '[data-tiling-pane]');
  const paneBrand = mInfo.brand || 'gemini';
  if (cardCv) {
    paneModelMap.set(cardCv, mInfo);
    setAttrIfChanged(cardCv, 'data-ag-cs-pane-camp', paneBrand);
  }
  if (cardPane) setAttrIfChanged(cardPane, 'data-ag-cs-pane-camp', paneBrand);
  const cardCid = ga(cardCv, K_CID) || ga(cl(card, `[${K_CID}]`), K_CID) || '';
  if (cardCid) {
    const escCid =
      typeof CSS !== 'undefined' && isFn(CSS.escape) ? CSS.escape(cardCid) : cardCid.replace(/["\\]/g, '\\$&');
    qaE(D, `${S_SBR}[${K_CID}="${escCid}"],.ag-prism-part-conv-row[${K_CID}="${escCid}"]`, (row) =>
      setAttrIfChanged(row, 'data-ag-cs-row-camp', paneBrand)
    );
  }
  let shifted = 0;
  const cleanLbl = mg.readButtonLabelWithoutGlyph(modelBtn);
  if (cleanLbl) {
    const modelSig = `${mInfo.brand}:${lcw(mg.normalizeModelEffortLabel?.(cleanLbl) ?? cleanLbl)}`;
    const cardCtx = basePathCtx + (cardCid ? '#' + cardCid : '');
    const dd = ga(modelBtn, 'data-disabled');
    const prev = lastModelByCard.get(card);
    if (!prev || prev.ctx !== cardCtx || modelSig !== prev.sig) {
      lastModelByCard.set(card, { sig: modelSig, ctx: cardCtx });
      const dis =
        modelBtn.disabled ||
        ha(modelBtn, 'disabled') ||
        ga(modelBtn, 'aria-disabled') === 'true' ||
        (dd != null && dd !== 'false');
      if (prev && prev.ctx === cardCtx && !dis) {
        if (isPrimary) shifted = 1;
        if (isMotionUltra()) scCtl.triggerHeroDFiberPulse?.(card, modelBtn, mInfo.brand);
      }
    }
  }
  return { mInfo, shifted };
};
const syncModelState = () => {
  if (destroyed) return;
  runGuardedMut(() => {
    const mp = qsOpenMdl(D);
    hadModelPanelOpen = !!mp;
    syncModelMenuRootAttrs(mp);
    if (!isExtTheme()) {
      const cards = AF(qaD(S_IBCC));
      const pc = resolveActivePrimaryCard(cards);
      const basePathCtx = (qsD(S_HM) ? 'H:' : 'C:') + (W.location?.pathname || '');
      const paneModelMap = new Map();
      let primaryModelInfo = null;
      let modelShifted = 0;
      for (const card of cards) {
        const isPrimary = card === pc;
        const res = syncCardModelInfo(card, isPrimary, !!cl(card, S_SUB), basePathCtx, paneModelMap);
        if (res.mInfo && isPrimary) primaryModelInfo = res.mInfo;
        if (res.shifted) modelShifted = 1;
      }
      if (!primaryModelInfo && !cards.length) {
        const fbBtn = qsD(_ts('model-selector-trigger'));
        if (fbBtn) primaryModelInfo = modelGlyphCtl.syncModelGlyphOnButton?.(fbBtn) || null;
      }
      latestPrimaryModelInfo = primaryModelInfo;
      latestPaneModelMap = paneModelMap;
      if (primaryModelInfo && msRig) {
        const isOrch = !!primaryModelInfo.isOrchestrator;
        const curTier = lcw(primaryModelInfo.tier);
        const isHi = curTier === 'high' || curTier === 'xhigh';
        safe(() =>
          msRig.setState?.({
            camp: primaryModelInfo.mascotCamp || primaryModelInfo.camp || 'gemini',
            streamTier: isHi || isOrch ? 3 : 2,
            orchestrator: isOrch,
          })
        );
        if (msOrch !== null && msOrch !== isOrch) notifyMascot('orchestrator', { on: isOrch });
        if (msLastTier !== undefined && msLastTier !== curTier && isHi) notifyMascot('effort-tier', { tier: curTier });
        msOrch = isOrch;
        msLastTier = curTier;
      }
      if (modelShifted) notifyMascot('model-shift');
      syncMP(primaryModelInfo);
      scCtl.syncThinkingSparks?.(primaryModelInfo, paneModelMap);
    }
  });
  for (const k of ['PeriodicPicker', 'PeriodicStub']) safe(() => wp(k)?.onHostTriggerChanged?.());
};
function syncComposers(measured, skipSparks) {
  if (isExtTheme()) {
    if (hadCrabClearance) {
      hadCrabClearance = false;
      clearCrabClearance();
      ra(de(), A_TKO);
    }
    if (hadClassicComp) {
      hadClassicComp = false;
      qaE(D, `[${A_PB}="1"]`, clrPb);
      raAll('data-ag-cs-placeholder');
      syncQueuedPrismBoxes();
    }
    if (!measured || measured.sw || measured.cidSwitched || measured.full) {
      const pc = resolveActivePrimaryCard(AF(qaD(S_IBCC)));
      const tagFr = getTpGuard()?.tagNativeFooterRight;
      if (pc) notifyActivePaneModules(pc, findConvForTarget(pc, pc));
      if (tagFr) qaE(D, '.agy-composer-footer', tagFr);
    }
    return;
  }
  hadClassicComp = true;
  const cp = measured?.cp || measureCrabClearanceAll();
  const { cs: cards, pc, pv, bc, sn } = cp;
  const ui = uiText(getLang());
  const mascotOn = !!bc;
  const snCtl = wp('SnowEnhancer');
  if (sn) {
    let any = 0;
    let chg = 0;
    for (const [sh, v] of sn) {
      const cur = gp(sh, A_SN);
      if (v) {
        any = 1;
        if (cur !== v) {
          sp(sh, A_SN, v);
          chg = 1;
        }
      } else if (cur) {
        rp(sh, A_SN);
        chg = 1;
      }
      tA(sh, 'data-ag-cs-snow-off', !!v);
    }
    hasSnowOff = !!any;
    safe(() => {
      snCtl?.syncOverlays?.();
      if (chg) snCtl?.invalidateRects?.();
    });
  } else if (!measured?.cp) {
    hasSnowOff = false;
    safe(() => snCtl?.syncOverlays?.());
  }
  if (!bc && hadCrabClearance) {
    clearCrabClearance();
    ra(de(), A_TKO);
  }
  hadCrabClearance = mascotOn;
  if (!measured) syncModelMenuRootAttrs(qsOpenMdl(D));
  if (!pc || cl(pc, S_SUB)) tA(de(), A_TKO, false);

  const basePathCtx = (qsD(S_HM) ? 'H:' : 'C:') + (W.location?.pathname || '');
  const paneModelMap = new Map();
  let primaryModelInfo = null;
  let modelShifted = 0;
  for (const card of cards) {
    const inputBox = cl(card, S_IB);
    const zLayer = cl(inputBox, '.z-10');
    const isPrimary = card === pc;
    if (zLayer) setAttrIfChanged(zLayer, 'data-ag-cs-input-layer', '1');
    if (isPrismRimOn() && isLmCard(card)) {
      if (ga(card, A_PB) !== '1') {
        sa(card, A_PB, '1');
        markRim();
      }
    } else if (ha(card, A_PB)) {
      clrPb(card);
      invRim();
    }
    if (bc) syncCrabClearance(bc.get(card));
    tA(
      qs(card, 'div.relative.w-full p.pointer-events-none'),
      'data-ag-cs-placeholder',
      isCompOn() && cfg[K_PS] === 'studio',
      ui.studioPlaceholder || 'How can I help you today?'
    );
    const res = syncCardModelInfo(card, isPrimary, !!cl(card, S_SUB), basePathCtx, paneModelMap);
    if (res.mInfo && isPrimary) primaryModelInfo = res.mInfo;
    if (res.shifted) modelShifted = 1;
  }
  syncQueuedPrismBoxes();
  const tagFr = getTpGuard()?.tagNativeFooterRight;
  if (tagFr) qaE(D, '.agy-composer-footer', tagFr);
  latestPrimaryModelInfo = primaryModelInfo;
  latestPaneModelMap = paneModelMap;
  if (pc || pv) notifyActivePaneModules(pc, pv);

  const pPl = bc?.get(pc);
  const pO = readOpenPulseCardState();
  const pCov = !!(pO.o && (!pO.h || !pv || hasIn(pv, pO.h) || hasIn(pc, pO.h)));
  const onCardRoof = !pPl?.qa;
  const ttZ = onCardRoof && pPl?.ttZ ? pPl.ttZ : [0, 0, 0];
  hasTt = !!(mascotOn && onCardRoof && pPl?.tt);
  const mascotShouldPeek =
    cp.awA ||
    pPl?.tko ||
    pPl?.mo ||
    ttZ[2] ||
    pPl?.ops?.some(([, a, o]) => o && a !== A_TT) ||
    pCov ||
    ga(de(), 'data-ag-pp-open') === '1';
  const activeInfoForCrab = getLightweightActiveInfo(pc);
  queuedCrabAnchor = pPl?.qa || null;
  syncCrab(
    pc,
    activeInfoForCrab,
    primaryModelInfo,
    mascotShouldPeek ? 'peek' : 'none',
    pPl?.qh || 0,
    ttZ[0],
    ttZ[1],
    cp?.wv
  );
  syncConvAuraSemantics(activeInfoForCrab, cp.ad);
  if (modelShifted) notifyMascot('model-shift');
  syncMP(primaryModelInfo);
  if (!skipSparks) scCtl.syncThinkingSparks?.(primaryModelInfo, paneModelMap);
  if (measured && 'cl' in measured) smoothCaretCtl.applyMutations?.(measured.cl, false);
  else smoothCaretCtl.sync?.(false, false, false);
}

// Conversation outer scroll pin & Issue #545 takeover overflow exemption
const isConvOuterPinTarget = (e) =>
  isElementLike(e) &&
  tidOf(e) !== 'autoscroll-viewport' &&
  ga(e, 'data-has-browser-hole') !== 'true' &&
  (tidOf(e) === T_CV || ga(e, 'data-tiling-pane') === 'top');
const pinConvOuterScroll = (el) => {
  if (isConvOuterPinTarget(el) && typeof el.scrollTop === 'number' && el.scrollTop !== 0) el.scrollTop = 0;
};
const readConvPinCtx = (cv, cid) => {
  const st = stOf();
  const sum = cid ? sumOf(st, cid) : null;
  return {
    sp: (cid && st?.conversation?.scrollPositions?.[cid]) || null,
    running: isSumRun(sum) || !!qs(cv, S_ICB),
    curSteps: +(sum?.stepCount || sum?.numSteps || 0),
  };
};
const measureConvPin = (fc) => {
  if (isDis(fc)) return null;
  const ib = qs(fc, S_IB);
  let cw = ib;
  while (cw && cw[K_PE] !== fc) cw = cw[K_PE];
  if (!cw && ib && chOf(fc))
    for (const ch of chOf(fc))
      if (ch === ib || hasIn(ch, ib) || qs(ch, S_IB)) {
        cw = ch;
        break;
      }
  if (!cw || cw === fc) return { cw: null, ov: false, tk: false };
  const tk = !!qs(cw, S_TK_OV);
  const cvH = fc.clientHeight || rc(fc)?.height || 0;
  const cwSH = cw.scrollHeight || rc(cw)?.height || 0;
  const fcSH = fc.scrollHeight || 0;
  return {
    cw,
    ov: !tk && ((cvH > 160 && cwSH > M.floor(cvH * 0.62)) || (cvH > 0 && fcSH > cvH + 2 && cwSH > mx(120, cvH - 96))),
    tk,
  };
};
const syncConvPin = (fc, info) => {
  if (isDis(fc)) return;
  pinConvOuterScroll(fc);
  pinConvOuterScroll(cl(fc, '[data-tiling-pane="top"]'));
  const cw = info?.cw;
  if (cw) {
    tA(cw, A_CO, !!info.ov);
    tA(cw, A_CTK, !!info.tk);
  }
  for (const ch of chOf(fc) || [])
    if (ch !== cw) {
      if (ha(ch, A_CO)) ra(ch, A_CO);
      if (ha(ch, A_CTK)) ra(ch, A_CTK);
    }
};
const syncTakeoverNow = () => {
  if (destroyed || tkMicroQueued || isExtTheme()) return;
  tkMicroQueued = true;
  Promise.resolve()
    .then(() => {
      tkMicroQueued = false;
      if (destroyed || D.hidden || isExtTheme()) return;
      invCaretLay();
      const cp = measureCrabClearanceAll();
      const clList = isCaretOn() ? smoothCaretCtl.measureSnapshot?.(false, false) : null;
      runGuardedMut(() => syncComposers({ cp, cl: clList }, false));
      markRim();
    })
    .catch(() => undefined);
};

/* @ui-core:exports */
void [actPane, activeConvView, lastNotifiedPaneCard, lastNotifiedConvView, lastNotifiedCid];
void [latestPrimaryModelInfo, latestPaneModelMap, lastSyncedAwaitingDecision, lastSyncedHasError];
void [lastModelByCard, isLmCard, isLiveMainConv, pruneDeadConv, isTkInScope, findCardForTarget];
void [findConvForTarget, canHopFocus, setPbHost, notifyActivePaneModules, trackActivePaneFromTarget];
void [resolveActivePrimaryCard, detDecTk, measureComposerSnowTops, measureCrabClearanceAll];
void [syncConvAuraSemantics, syncCardModelInfo, syncModelState, syncComposers, isConvOuterPinTarget];
void [pinConvOuterScroll, readConvPinCtx, measureConvPin, syncConvPin, syncTakeoverNow];
void [(_v) => (actPane = _v), (_v) => (activeConvView = _v), (_v) => (lastNotifiedPaneCard = _v)];
void [(_v) => (lastNotifiedConvView = _v), (_v) => (lastNotifiedCid = _v)];
void [(_v) => (latestPrimaryModelInfo = _v), (_v) => (latestPaneModelMap = _v)];
void [(_v) => (lastSyncedAwaitingDecision = _v), (_v) => (lastSyncedHasError = _v)];
