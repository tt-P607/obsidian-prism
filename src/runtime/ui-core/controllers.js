// Managed external module controllers & host-enhancer/visual delegates.
const mkDel = (res, ks, ext) => {
  const o = ext ? O.defineProperties({}, O.getOwnPropertyDescriptors(ext)) : {};
  for (const k of spB(ks)) {
    o[k] = (...a) => {
      const c = res();
      return isFn(c?.[k]) ? c[k].apply(c, a) : null;
    };
  }
  return o;
};
const HS_KS =
  'wasHero|getScopeKey|getUsageRecordsCount|hasConnectedPanel|syncGreeting|renderHomePanel|unmountPanelSeat|parkPanelSeat|scheduleUsageRollupRefresh|flushUsageCacheNow|restoreGreetings|dispose';
const homeStudioFallback = {
  wasHero: () => false,
  getScopeKey: () => 'local',
  getUsageRecordsCount: () => 0,
  hasConnectedPanel: () => false,
};
const lastChReq = {};
const resolveManagedCtl = (getMod, key, fb, st, disp, cmp, mk) => {
  const mod = getMod();
  const fn = mod?.[key];
  if (!isFn(fn)) {
    if (st.i) disp();
    return fb;
  }
  if (st.i && st.m === mod && (!cmp || cmp(st))) return st.i;
  if (st.i) disp();
  if (destroyed) return fb;
  st.m = mod;
  return (st.i = fn({ ...baseCtlOpts, ...mk(st) }));
};
const dispCtl = (st, fn) => {
  const p = st.i;
  st.i = st.m = null;
  if ('u' in st) st.u = null;
  if (p) {
    if (fn) fn(p);
    else dstr(p);
  }
};
const hsSt = { m: null, i: null, u: null };
const disposeActiveHomeStudio = () =>
  dispCtl(hsSt, (p) =>
    isFn(p.dispose)
      ? safe(() => p.dispose())
      : spB('flushUsageCacheNow|unmountPanelSeat|restoreGreetings').forEach((k) => safe(() => p[k]?.()))
  );
const emitHostAction = (action) => {
  const fn = W[baseCfg?.binding || cfg?.binding || '__agPrismSetting'];
  if (isFn(fn)) {
    try {
      fn(SJ({ action }));
      return true;
    } catch (_err) {
      return false;
    }
  }
  return false;
};
const reqCh = (a, ok) => {
  const t = dNow();
  if (!destroyed && t - (lastChReq[a] || 0) >= 1000 && ok() && emitHostAction(a)) lastChReq[a] = t;
};
const reqHsCh = () => reqCh('request-home-studio-panel', () => isStudioHome() && qsD(S_HM));
const baseCtlOpts = {
  isDestroyed: () => destroyed,
  isDarkTheme,
  motionReduced,
  getMinFrameGapMs,
  canMountRealCanvas,
  setAttrIfChanged,
  runGuardedMut,
};
const mkCtl = (fn, opts, fb) => (isFn(fn) ? fn({ ...baseCtlOpts, ...opts }) : fb);
const hsMod = () => gMod('__agPrismHomeStudioPanel') || W.__agHomeStudioPanel || GT.__agHomeStudioPanel;
const resolveHomeStudioCtl = () => {
  const uc = gMod('__agCsUsageCore') || null;
  return resolveManagedCtl(
    hsMod,
    'createHomeStudioPanelController',
    homeStudioFallback,
    hsSt,
    disposeActiveHomeStudio,
    (s) => s.u === uc || (s.u && !uc),
    (s) => ({
      usageCore: (s.u = uc),
      storageUsageCacheKey: STORAGE_USAGE_CACHE_KEY,
      getHomeLayout: () => cfg[K_HL],
      getLang,
      uiText,
      getDisplayName,
      ensureHooks,
    })
  );
};
const homeStudioCtl = mkDel(resolveHomeStudioCtl, HS_KS);
const refUsage = () => homeStudioCtl.scheduleUsageRollupRefresh(1800);
function isConvRunning(s, v) {
  return !!(convAuraMod && isFn(convAuraMod.isConvRunning) && convAuraMod.isConvRunning(s, v));
}
const rippleCtl = mkCtl(
  homeRippleMod?.createHomeRippleController,
  {
    rippleCore,
    isAllowed: () => !isExtTheme() && cfg.homeRipple !== false && cfg[K_HL] !== 'off',
    isGlowAllowed: () => !isExtTheme() && cfg.homeGlow !== false && cfg[K_HL] !== 'off',
    isConvAllowed: () => !isExtTheme() && cfg[K_CR] !== 'off',
    getConvLevel: () => (isExtTheme() ? 'off' : cfg[K_CR]),
    isConvRunning,
    getAmbientIntensity: getAmbientFloat,
    getAccentTone,
    getEffPal,
    onPointerPressMascot: (x) => {
      if (msRig && msRoot) {
        safe(() => {
          const mr = rc(msRoot);
          if (mr) notifyMascot('ripple', { x: x - mr.left });
        });
      }
    },
  },
  {}
);
const convAuraCtl = mkCtl(
  convAuraMod?.createConvAuraController,
  {
    isHomeRippleEnabled: () => !isExtTheme() && getAmbientFloat() > 0,
    isMotionStandardOrUltra,
    getAmbientIntensity: getAmbientFloat,
    getSpectrumMode: resolveAuraSpectrumMode,
    isWindowFocused: () => (isFn(D.hasFocus) ? D.hasFocus() : !D.hidden),
    extPane: true,
    rippleCore,
  },
  { advancePhase: () => 'off' }
);
const HE_KS = 'sync|onThemeChange|destroy';
const hostEnhancerFallback = {};
const heSt = { m: null, i: null };
const disposeActiveHostEnhancer = () => dispCtl(heSt);
const resolveHostEnhancerCtl = () =>
  resolveManagedCtl(
    () => gMod('__agPrismHostEnhancer'),
    'createHostEnhancerController',
    hostEnhancerFallback,
    heSt,
    disposeActiveHostEnhancer,
    null,
    () => ({
      doc: D,
      win: W,
      getLang,
      t: (k) => (k ? uiText()[k] : uiText()),
      isConvRunning,
      getConfig: () => normCfg(cfg),
    })
  );
const hostEnhancerCtl = mkDel(resolveHostEnhancerCtl, HE_KS, {
  get getDebugState() {
    const c = resolveHostEnhancerCtl();
    return c !== hostEnhancerFallback && isFn(c?.getDebugState) ? () => c.getDebugState() : undefined;
  },
});

let prismRimCtl = null;
const NO_PT = { x: -9999, y: -9999 };
const modelGlyphCtl = mkCtl(
  modelGlyphMod?.createModelGlyphCrystalController,
  {
    animatedIcons,
    getCrystalPrismCore: () => gMod('__agCrystalPrismCore'),
    isComposerRestyleEnabled: isCompOn,
    isZh,
    getLastPointerPos: () => (prismRimCtl ? prismRimCtl.getLastPointerPos() : NO_PT),
  },
  { readButtonLabelWithoutGlyph: () => '', buildBrandMarkSvg: () => '', syncModelSelectorPanel: safe }
);
prismRimCtl = mkCtl(
  prismRimMod?.createPrismRimCanvasController,
  {
    isAllowed: () => !isExtTheme(),
    getActiveCrystalTrack: () => modelGlyphCtl.getActiveCrystalTrack?.(),
    setCrystalPointerClient: (x, y) => modelGlyphCtl.setCrystalPointerClient?.(x, y),
    onPointerActivity: (now) => {
      if (now - msActAt >= 2500) {
        msActAt = now;
        notifyMascot('activity', {});
      }
    },
    onComposerRimUpdate: (info) => safe(() => msRig?.setRimLight?.(info)),
  },
  { getLastPointerPos: () => NO_PT }
);
const smoothCaretCtl = mkCtl(smoothCaretMod?.createSmoothCaretController, { isEnabled: isCaretOn }, {});
const cloneSvg = (k, s) => modelGlyphCtl.cloneCachedSvgElement?.(k, s);
const hostIcons = mkCtl(
  animatedIcons?.createHostIconController,
  {
    doc: D,
    win: W,
    getAnimatedIcons: () => gMod('__agAnimatedIcons'),
    getTpGuard,
    isMotionStandardOrUltra,
    isThoughtIsolatedNode,
    perfStats,
    cloneCachedSvgElement: cloneSvg,
    enqueueDeferredIcons: (items) => scCtl.enqueueDeferredIcons?.(items),
    ignoredDialogSel: '#' + SETTINGS_SEC_ID + ',#ag-prism-periodic-picker-root,' + S_DLG,
    effortBarSel: _ts('orchestrator-effort-bar'),
    inputBoxSel: S_IB,
    composerCardSel: S_CC,
  },
  {}
);
const applySingleHostIcon = (btn, iconName, origSvg, size, eqSig) =>
  hostIcons.applySingle?.(btn, iconName, origSvg, size, eqSig);
const restoreAllHostAnimatedIcons = () => hostIcons.restoreAll?.();
const syncHostAnimatedIcons = (roots) => (!isExtTheme() ? hostIcons.sync?.(roots) : undefined);

const scCtl = mkCtl(
  streamChoreoMod?.createStreamChoreographyController,
  {
    motionEngine,
    isMotionStandardOrUltra,
    isMotionUltra,
    isConvRunning,
    isThoughtIsolatedNode,
    isThoughtMutationRecord,
    isManagedThoughtPanel,
    cloneCachedSvgElement: cloneSvg,
    buildBrandMarkSvg: (b, sz, tr, m) => modelGlyphCtl.buildBrandMarkSvg(b, sz, tr, m),
    applySingleHostIcon,
    rippleCtl,
    convAuraCtl,
    notifyMascot: (e, p) => notifyMascot(e, p),
    onComposerGeomChange: (r) => notifyComposerGeomDirty(r),
  },
  {
    heroState: { wasInHome: false, wasInFormalConv: false, lastTriggerOrigin: null },
    scheduleTransient: (fn, ms) => ST(fn, ms),
    measureSidebarSelectionSnapshot: safe,
  }
);
const scHs = scCtl.heroState;
const syncMP = (m) => safe(() => modelGlyphCtl.syncModelSelectorPanel?.(m));
const syncWf = (s) => scCtl.syncWorkedForAutoUnfold?.(s);
const syncDs = () => scCtl.syncDualStreamEngine?.();
const stSbRun = (r) => (!isExtTheme() ? scCtl.stampSidebarRowRunningImmediate?.(r) : false);
const trigLift = () => scCtl.triggerHomeLiftoffRippleBurst?.();
const qCaret = (a, b, c, d) => smoothCaretCtl.queue?.(a, b, c, d);
const invCaretLay = () => {
  smoothCaretCtl.invalidateSelection?.();
  (smoothCaretCtl.invalidateLayout || smoothCaretCtl.invalidateRects)?.();
};
const markRim = (d) => prismRimCtl.markDirty?.(d);
const invRim = () => {
  prismRimCtl.invalidateMetrics?.();
  markRim();
};

/* @ui-core:exports */
void [mkDel, HS_KS, homeStudioFallback, lastChReq, resolveManagedCtl, dispCtl, hsSt];
void [disposeActiveHomeStudio, emitHostAction, reqCh, reqHsCh, baseCtlOpts, mkCtl, hsMod];
void [resolveHomeStudioCtl, homeStudioCtl, refUsage, isConvRunning, rippleCtl, convAuraCtl, HE_KS];
void [hostEnhancerFallback, heSt, disposeActiveHostEnhancer, resolveHostEnhancerCtl, hostEnhancerCtl];
void [prismRimCtl, NO_PT, modelGlyphCtl, smoothCaretCtl, cloneSvg, hostIcons, applySingleHostIcon];
void [restoreAllHostAnimatedIcons, syncHostAnimatedIcons, scCtl, scHs, syncMP, syncWf, syncDs, stSbRun];
void [trigLift, qCaret, invCaretLay, markRim, invRim, (_v) => (prismRimCtl = _v)];
