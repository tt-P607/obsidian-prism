// Sync orchestrator: measure/write phases, host-enhancer scheduler & store subscription.
let lastFmCv = null;
let lastFormalCascadeId = '';
let lastStoreSnapKey = '';
let syncQueued = false;
let syncTimer = null;
let syncIsRaf = false;
let enhSyncT = 0;
let enhancerSyncRaf = 0;
let lastEnhancerSyncAt = 0;
let enhConv = null;
const ENH_KEYS = 'frlcbtsgo'.split('');
const enhancerDirty = {};
const enhRoots = new Set();

const resetEnhancerDirty = () => {
  for (const k of ENH_KEYS) enhancerDirty[k] = false;
  enhRoots.clear();
  enhConv = null;
};
resetEnhancerDirty();
const mergeEnhancerDirty = (src, roots, conv) => {
  if (!src) {
    enhancerDirty.f = true;
    enhRoots.clear();
    return;
  }
  for (const k of ENH_KEYS) if (src[k]) enhancerDirty[k] = true;
  if (!isDis(conv)) enhConv = conv;
  if (enhancerDirty.f) enhRoots.clear();
  else if (roots) for (const r of roots) if (!isDis(r) && enhRoots.size < 32) enhRoots.add(r);
};
const cancelHostEnhancerSync = () => {
  enhSyncT = cT(enhSyncT);
  enhancerSyncRaf = cAF(enhancerSyncRaf);
};
const flushHostEnhancerSync = () => {
  cancelHostEnhancerSync();
  if (destroyed) return;
  lastEnhancerSyncAt = dNow();
  const mask = { ...enhancerDirty };
  const ac = !isDis(enhConv) ? enhConv : !isDis(activeConvView) ? activeConvView : null;
  if (!mask.f && enhRoots.size) mask.dirtyAddedRoots = AF(enhRoots);
  if (!mask.f && ac) mask.activeConv = ac;
  resetEnhancerDirty();
  safe(() => hostEnhancerCtl.sync?.(mask.f ? undefined : mask));
  if (!destroyed) runGuardedMut(syncOffscreenRunningIo);
};
const queueHostEnhancerAsync = () => {
  if (destroyed || enhancerSyncRaf) return;
  if (
    !D.hidden &&
    (enhancerSyncRaf = rAF(() => {
      enhancerSyncRaf = 0;
      flushHostEnhancerSync();
    }))
  )
    return;
  if (!enhSyncT) enhSyncT = ST(flushHostEnhancerSync, 0);
};
const scheduleHostEnhancerSync = (immediate, srcFlags, roots, conv) => {
  if (destroyed) return;
  mergeEnhancerDirty(srcFlags, roots, conv);
  const elapsed = dNow() - lastEnhancerSyncAt;
  if (immediate || !isConvRunning(true) || elapsed >= 200) {
    enhSyncT = cT(enhSyncT);
    return queueHostEnhancerAsync();
  }
  if (!enhSyncT && !enhancerSyncRaf)
    enhSyncT = ST(
      () => {
        enhSyncT = 0;
        queueHostEnhancerAsync();
      },
      mx(32, 200 - elapsed)
    );
};
const scanTh = () => getThoughtTranslateMode() !== 'off' && safe(() => getTh()?.scan?.());

// Read-only DOM measurement phase
const measureSyncPhase = (flags, isFullSync) => {
  const inHome = !!qsD(S_HM);
  const ih = inHome && !!qsD(`${S_HM} ${S_HG}`);
  const sc = scCtl;
  const hs = sc.heroState;
  const formalConv = !inHome ? (isLiveMainConv(activeConvView) ? activeConvView : sc.findFormalConvView?.()) : null;
  const ci = formalConv ? ga(formalConv, K_CID) || resolveCascadeId(qs(formalConv, S_IB) || formalConv) || '' : '';
  const prevDetached = lastFmCv?.[K_IC] === false;
  const sw = !!(
    formalConv &&
    ((lastFmCv && formalConv !== lastFmCv && prevDetached) ||
      (ci &&
        lastFormalCascadeId &&
        ci !== lastFormalCascadeId &&
        (!lastFmCv || formalConv === lastFmCv || prevDetached)))
  );
  const cidSwitched = !!(formalConv && ci !== lastFormalCascadeId && (ci || lastFormalCascadeId));
  const ae = !isFullSync && !inHome && !!formalConv && (!hs.wasInFormalConv || sw);
  const extTh = isExtTheme();
  const msu = isMotionStandardOrUltra();
  const homeComposerSampled =
    !extTh && inHome && (flags.f || flags.r || flags.c) ? (sc.sampleHomeComposerRect?.(), true) : false;
  const convInputRect =
    !extTh &&
    hs.routeInitialized &&
    hs.wasInHome &&
    !inHome &&
    formalConv &&
    isMotionUltra() &&
    !sc.isEntryMotionSuppressed?.()
      ? rc(qs(formalConv, S_IB) || qsD(S_IB))
      : null;
  const sidebarSnap =
    !extTh && cfg.sidebarRestyle !== false && (flags.f || flags.s || flags.r)
      ? sc.measureSidebarSelectionSnapshot()
      : null;
  const visibleChangedHeaders =
    msu && !ae && (flags.f || flags.cf || flags.r) ? sc.measureVisibleChangedHeaders?.() || [] : [];
  const lo = (flags.f || flags.o) && msu ? sc.measureNewLensOverlays?.() || [] : [];
  if (!ae && (flags.f || flags.c) && (flags.a || flags.s || flags.r || sw)) invCaretLay();
  const clList = !ae && (flags.f || flags.c) && isCaretOn() ? smoothCaretCtl.measureSnapshot?.(false, false) : null;
  const mp = isFullSync || flags.c || flags.o ? qsOpenMdl(D) : null;
  const mc = !!(flags.o && (mp || hadModelPanelOpen));
  const cp = isFullSync || flags.c ? measureCrabClearanceAll(sw) : null;
  if (!extTh && (flags.f || flags.r || flags.c || flags.t)) convAuraCtl.prime?.();
  return {
    inHome,
    ih,
    formalConv,
    ci,
    sw,
    cidSwitched,
    ae,
    full: isFullSync,
    homeComposerSampled,
    convInputRect,
    sidebarSnap,
    visibleChangedHeaders,
    lo,
    cl: clList,
    mp,
    mc,
    cp,
    checkCaustics: msu && !ae && !!(flags.f || flags.cf || flags.r),
  };
};

// Phase-decomposed write helpers replacing monolithic runSync
const applyCoreShellWrites = (
  flags,
  full,
  jumped,
  routeJumped,
  deferPost,
  inHome,
  fc,
  ci,
  pinCv,
  pinInfo,
  dhw,
  bgN,
  tbR,
  tblR,
  tblRem,
  frc
) => {
  if (!inHome && pinCv) syncConvPin(pinCv, pinInfo);
  syncStrictInputFocus(true);
  applyRootAttrs(full);
  if (full || flags.c) getTpGuard()?.syncThirdPartyMutex?.({ doc: D, win: W });
  if (jumped) {
    raCs('stage-glide|sonar|caustic');
    if (fc && !inHome) scCtl.armConvEntryBottomPin?.(fc, readConvPinCtx(fc, ci));
  }
  if (full || flags.m) stampBgCmdWrap(full ? D : bgN);
  if (!dhw && (frc || flags.l)) syncBleedTables(full || routeJumped || tblRem ? null : tblR);
  if (!deferPost && (full || tbR)) syncHostTurbo(full ? D : tbR);
  if (full || flags.r || flags.s || flags.a || isDis(axE)) syncAuxSplit();
};

const applyHomeAndAuraWrites = (flags, inHome, ih, prevHome, extNow, frc) => {
  if (isStudioHome() && (ih || inHome) && !hsMod()) reqHsCh();
  if (flags.f || flags.r || ih !== homeStudioCtl.wasHero()) {
    homeStudioCtl.syncGreeting(ih);
    let mr = 1;
    if (!isStudioHome()) homeStudioCtl.unmountPanelSeat();
    else if (ih) {
      homeStudioCtl.renderHomePanel();
      const hp = qsD('.ag-cs-home-panel');
      mr =
        hp && (ga(hp, A_PB) !== '1' || ga(hp, A_PM) !== '1')
          ? (sas(hp, [
              [A_PB, '1'],
              [A_PM, '1'],
            ]),
            1)
          : 0;
    } else homeStudioCtl.parkPanelSeat();
    if (mr && !extNow) markRim();
  }
  if (
    !extNow &&
    (flags.f || flags.t || (flags.r && (inHome || prevHome || cfg[K_CR] !== 'off' || rippleCtl.getMount?.())))
  )
    safe(() => rippleCtl.sync?.());
  if (!extNow && (frc || flags.t)) safe(() => convAuraCtl.sync?.(true));
};

const applyComposerAndChoreoWrites = (
  flags,
  measured,
  full,
  jumped,
  routeJumped,
  inHome,
  fc,
  sw,
  dhw,
  mp,
  mc,
  sbSnap,
  vh,
  lo,
  extNow,
  frc
) => {
  if (full || flags.c || flags.o) {
    hadModelPanelOpen = !!mp;
    syncModelMenuRootAttrs(mp);
  }
  if (flags.f || flags.c) {
    syncComposers(measured, dhw);
  } else {
    if (!dhw && !extNow && flags.tk) scCtl.syncThinkingSparks?.(latestPrimaryModelInfo, latestPaneModelMap);
    flags.mp ? modelGlyphCtl.syncModelSelectorPanel(latestPrimaryModelInfo) : mc && syncMP(latestPrimaryModelInfo);
    if (jumped && fc) notifyActivePaneModules(actPane, fc, true);
  }
  if (extNow) {
    scHs.routeInitialized = true;
    scHs.wasInHome = inHome;
    scHs.wasInFormalConv = !!(!inHome && fc);
  } else if (frc) scCtl.syncHeroRouteChoreography?.(measured);
  else {
    if (flags.s && sbSnap) scCtl.syncSidebarSelectionGlide?.(sbSnap);
    if (flags.cf) scCtl.syncHeroCCaustics?.(vh);
  }
  if (!dhw && (frc || flags.l)) syncDs();
  if (flags.f || flags.o) {
    if (!extNow) scCtl.syncLensOverlayOrigins?.(lo);
    syncPopupOverlayMirrors();
  }
  if (!extNow && (routeJumped || flags.r || flags.c || flags.o)) markRim(sw);
};

const applyHydrationWrites = (flags, full, routeJumped, deferPost, inHome, fc, ci, dhw, addedRoots, colScope, tbR) => {
  const { f, r, c, l, o, s, g, b } = flags;
  const needTh = !!(f || l || routeJumped || ((s || g || o) && W.__agPrismThought?.getTranslateTitles?.()));
  const jr = routeJumped ? [qsD(S_HM), fc, ...addedRoots].filter(Boolean) : addedRoots;
  if (dhw) {
    const outR = addedRoots.filter((x) => !isDis(x) && (!fc || !hasIn(fc, x)));
    if (outR.length) syncHostAnimatedIcons(outR);
    const expCid = ci || '';
    const verifyConv = () => {
      if (destroyed) return null;
      const cv = scCtl.findFormalConvView?.();
      const cid = cv && (ga(cv, K_CID) || resolveCascadeId(null) || '');
      if (!cv || cv !== fc || (expCid && cid && cid !== expCid)) {
        if (cv) qSync('r');
        return null;
      }
      return cv;
    };
    scCtl.scheduleDeferredConvEntry?.(
      () => {
        const cv = verifyConv();
        if (!cv) return false;
        const ex = isExtTheme();
        const cp = !ex && qs(cv, `${TK_SUB_SEL}, ${S_RP}`) ? measureCrabClearanceAll() : null;
        runGuardedMut(() => {
          if (cp) syncComposers({ cp }, false);
          stampBgCmdWrap(cv);
          syncBleedTables();
          if (!ex) {
            scCtl.syncThinkingSparks?.(latestPrimaryModelInfo, latestPaneModelMap);
            scCtl.syncHeroCCaustics?.();
          }
          syncDs();
        });
        scheduleHostEnhancerSync(false, { f: true });
        qCaret(false, false, false);
        return true;
      },
      140,
      () => {
        const cv = verifyConv();
        if (cv) {
          runGuardedMut(() => syncHostAnimatedIcons([cv]));
          syncWf();
          scanTh();
        }
      }
    );
  } else if (deferPost) {
    const expCi = ci || '';
    const expHome = inHome;
    const snapOff = !!(full || s || c || o || r);
    const snapWf = !!(f || routeJumped);
    getDomBus().scheduleTask(
      'ui:route-post-sync',
      () => {
        if (destroyed || scHs.wasInHome !== expHome || (expCi && lastFormalCascadeId && lastFormalCascadeId !== expCi))
          return;
        runGuardedMut(() => {
          if (tbR) syncHostTurbo(tbR);
          if (jr.length) syncHostAnimatedIcons(jr);
          if (needTh) scanTh();
          if (snapOff) syncOffscreenRunningIo();
        });
        if (snapWf) syncWf();
        else if (l) syncWf(colScope);
      },
      { priority: 'background' }
    );
  } else {
    if (f) syncHostAnimatedIcons(null);
    else if ((routeJumped || b) && jr.length) syncHostAnimatedIcons(jr);
    if (needTh) scanTh();
  }
};

const drainSyncDirtyBatch = (forceFull) => {
  if (forceFull) markAllDirty();
  const batch = {
    flags: { ...dirtyFlags },
    addedRoots: AF(dirtyAddedRoots),
    colScope: dColTgt.size ? new Set(dColTgt) : null,
    bgN: dirtyBgCmds.size ? AF(dirtyBgCmds) : null,
    tbR: dTbRts.size ? AF(dTbRts) : null,
    tblR: dirtyTableRoots.size ? AF(dirtyTableRoots) : [],
    tblRem: dirtyTableRemoved,
  };
  dirtyTableRemoved = false;
  clrS();
  setAllDirty(false);
  return batch;
};

const prepareRouteTransition = (inHome, prevHome, prevConv, fc, ci, sw, cidSwitched, full, dhw) => {
  const pinCv = fc || (!inHome ? findConvForTarget(qsD(S_CV)) : null);
  const pinInfo = !inHome && pinCv ? measureConvPin(pinCv) : null;
  if (inHome) {
    lastFmCv = null;
    lastFormalCascadeId = '';
  } else if (fc) {
    lastFmCv = fc;
    lastFormalCascadeId = ci;
  }
  if (sw || cidSwitched || (inHome && prevConv)) {
    scCtl.cancelDeferredHydration?.();
    getDomBus()?.cancelGroup?.('conv:');
  }
  const jumped = sw || cidSwitched || inHome !== prevHome || !!fc !== prevConv;
  const routeJumped = full || jumped;
  if (jumped && perfStats.syncCount) getDomBus()?.beginRouteTransition?.(240);
  const deferPost = !full && routeJumped && !dhw && perfStats.syncCount > 0 && isFn(getDomBus()?.scheduleTask);
  return { pinCv, pinInfo, jumped, routeJumped, deferPost };
};

const dispatchPostSyncHooks = (flags, full, routeJumped, deferPost, dhw, frc, fc, addedRoots, colScope) => {
  if (full || flags.c || flags.r || routeJumped)
    for (const k of ['PeriodicPicker', 'PeriodicStub']) safe(() => wp(k)?.onHostTriggerChanged?.());
  if (dhw) return;
  if (frc || flags.l || flags.b || flags.t || flags.s || flags.g || flags.o) {
    const ef = routeJumped ? { ...flags, f: true } : flags;
    const sr = !ef.f && (addedRoots.length || colScope) ? [...addedRoots, ...(colScope || [])] : null;
    scheduleHostEnhancerSync(
      !!(flags.f || (!deferPost && routeJumped) || flags.g || flags.o || (flags.t && !isConvRunning(true))),
      ef,
      sr,
      fc || activeConvView
    );
  }
  if (!deferPost) {
    if (flags.f || routeJumped) syncWf();
    else if (flags.l) syncWf(colScope);
  }
};

const runSync = (forceFull) => {
  if (destroyed) return;
  const t0 = pNow();
  const { flags, addedRoots, colScope, bgN, tbR, tblR, tblRem } = drainSyncDirtyBatch(forceFull);
  const prevHome = scHs.wasInHome;
  const prevConv = scHs.wasInFormalConv;
  const full = !!(forceFull || flags.f);
  const measured = measureSyncPhase(flags, full);
  const {
    inHome,
    ih,
    formalConv: fc,
    ci,
    sw,
    cidSwitched,
    ae: dhw,
    mp,
    mc,
    sidebarSnap: sbSnap,
    visibleChangedHeaders: vh,
    lo,
  } = measured;
  const { pinCv, pinInfo, jumped, routeJumped, deferPost } = prepareRouteTransition(
    inHome,
    prevHome,
    prevConv,
    fc,
    ci,
    sw,
    cidSwitched,
    full,
    dhw
  );
  const frc = !!(flags.f || flags.r || flags.c);

  runGuardedMut(() => {
    const extNow = isExtTheme();
    applyCoreShellWrites(
      flags,
      full,
      jumped,
      routeJumped,
      deferPost,
      inHome,
      fc,
      ci,
      pinCv,
      pinInfo,
      dhw,
      bgN,
      tbR,
      tblR,
      tblRem,
      frc
    );
    applyHomeAndAuraWrites(flags, inHome, ih, prevHome, extNow, frc);
    applyComposerAndChoreoWrites(
      flags,
      measured,
      full,
      jumped,
      routeJumped,
      inHome,
      fc,
      sw,
      dhw,
      mp,
      mc,
      sbSnap,
      vh,
      lo,
      extNow,
      frc
    );
    applyHydrationWrites(flags, full, routeJumped, deferPost, inHome, fc, ci, dhw, addedRoots, colScope, tbR);
    if (flags.f || flags.g) ensureSettingsSection();
    if (frc || flags.t || jumped) ensurePulseBridge(!!(flags.f || flags.t || jumped));
    if (!deferPost && (full || flags.s || flags.c || flags.o || flags.r)) syncOffscreenRunningIo();
  });

  dispatchPostSyncHooks(flags, full, routeJumped, deferPost, dhw, frc, fc, addedRoots, colScope);
  perfStats.lastSyncMs = +(pNow() - t0).toFixed(3);
  perfStats.syncCount += 1;
};

const cancelScheduledSync = () => {
  if (syncTimer === null) return;
  safe(() => (syncIsRaf ? cAF(syncTimer) : CT(syncTimer)));
  syncTimer = null;
  syncQueued = false;
};
function scheduleSync() {
  if (destroyed) return;
  const highPri = !!(
    dirtyFlags.f ||
    dirtyFlags.r ||
    dirtyFlags.t ||
    dirtyFlags.s ||
    dirtyFlags.c ||
    dirtyFlags.o ||
    dirtyFlags.g ||
    dirtyFlags.mp
  );
  if (syncQueued) {
    if (highPri && !syncIsRaf && !D.hidden && syncTimer) {
      CT(syncTimer);
      syncTimer = null;
      syncQueued = false;
    } else return;
  }
  syncQueued = true;
  const run = () => {
    syncTimer = null;
    syncQueued = false;
    runSync(false);
  };
  if (!D.hidden && (highPri || !isConvRunning(true)) && (syncTimer = rAF(run))) syncIsRaf = true;
  else {
    syncIsRaf = false;
    syncTimer = ST(run, D.hidden ? 50 : 96);
  }
}

const onStoreChanged = () => {
  const st = cachedStore?.getState?.();
  const em = st?.userStatus?.email;
  if (em !== quotaEmail) {
    quotaEmail = em;
    hsSt.i?.clearQuota?.(W.__agPrismMetricsLast?.quotaContext);
  }
  if (qsD(S_HM) && isStudioHome()) refUsage();
  if (D.hidden) {
    pendHidS = true;
    return;
  }
  if (st) {
    const cs = st.conversation?.convoState;
    const cid = cidOfCs(cs);
    const sum = sumOf(st, cid);
    const sk = [
      location.pathname || '',
      cs?.type || '',
      cid,
      sum.status ?? '',
      +!!sum.notFullyIdle,
      +!!sum.hasError,
      +!!sum.hasRunningSubagents,
      st.userStatus?.name || '',
    ].join('|');
    if (sk === lastStoreSnapKey) return;
    lastStoreSnapKey = sk;
  }
  qSync('cr');
};

/* @ui-core:exports */
void [lastFmCv, lastFormalCascadeId, lastStoreSnapKey, syncQueued, syncTimer, syncIsRaf, enhSyncT];
void [enhancerSyncRaf, lastEnhancerSyncAt, enhConv, ENH_KEYS, enhancerDirty, enhRoots, resetEnhancerDirty];
void [mergeEnhancerDirty, cancelHostEnhancerSync, flushHostEnhancerSync, queueHostEnhancerAsync];
void [scheduleHostEnhancerSync, scanTh, measureSyncPhase, applyCoreShellWrites, applyHomeAndAuraWrites];
void [applyComposerAndChoreoWrites, applyHydrationWrites, runSync, cancelScheduledSync, scheduleSync];
void [onStoreChanged, (_v) => (lastFmCv = _v), (_v) => (lastFormalCascadeId = _v)];
void [(_v) => (lastStoreSnapKey = _v), (_v) => (syncQueued = _v), (_v) => (syncTimer = _v)];
void [(_v) => (syncIsRaf = _v), (_v) => (enhSyncT = _v), (_v) => (enhancerSyncRaf = _v)];
void [(_v) => (lastEnhancerSyncAt = _v), (_v) => (enhConv = _v)];
