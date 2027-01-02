// Symmetric runtime teardown matching src/channels/teardown.cjs (0 lingering observers, timers, or DOM attributes).
let coreTornDown = false;
const teardownCore = () => {
  if (coreTornDown) return;
  coreTornDown = destroyed = true;
  wPd.forEach((e) => {
    cT(e.t);
    e.res?.(false);
  });
  wPd.clear();
  safe(() => {
    if (W[K_SR] === onWRes) {
      if (pWR) W[K_SR] = pWR;
      else delete W[K_SR];
    }
  });
  actPane = activeConvView = lastNotifiedPaneCard = lastNotifiedConvView = lastCrystalPrismCore = null;
  lastNotifiedCid = '';
  latestPaneModelMap.clear();
  cancelScheduledSync();
  tbOvTm = cT(tbOvTm);
  scCtl.clearTransientTimers?.();
  blRaf = cAF(blRaf);
  pendBlVps.clear();
  clrS(bleedEls);
  dirtyTableRemoved = false;
  clearWinBlur();
  finishResizing(false);
  unmountCrab();
  safe(() => offIo?.disconnect?.());
  offIo = null;
  offObs.clear();
  pulseHealTimers.forEach(CT);
  pulseHealTimers.clear();
  syncMotionOffStyle(false);
  safe(() => {
    const g = getTpGuard();
    g?.cancelCompatSeedProbe?.();
    g?.clearThirdPartyMutex?.(D);
  });
  for (const a of [OFF_A, 'data-ag-cs-native-footer-right', 'data-ag-ext-plugin', A_CO, A_CTK]) raAll(a);
  scCtl.disconnectStreamObserver?.();
  cPoll();
  cancelHostEnhancerSync();
  resetEnhancerDirty();
  storeDebounce = cT(storeDebounce) || null;
  pendingReplayRecs = [];
  replayMicroQueued = false;
  replayBusRef = null;
  caretFrameRaf = cAF(caretFrameRaf);
  wpVarsRaf = wpVarsRaf > 1 ? cAF(wpVarsRaf) : 0;
  caretTypingFrame = 0;
  caretTypingEd = caretTypingNode = null;
  typingShedCtl?.dispose?.();
  lastRootSig = '';
  smoothCaretCtl.teardown?.();
  prismRimCtl.cancelPendingRaf?.();
  safe(() => {
    storeUnsub?.();
    hostThemeUnsub?.();
    rootObsHandle?.disconnect?.();
    motionBinding?.unbind?.();
  });
  hostThemeUnsub = null;
  hostThemeHealed = false;
  rstAx(true);
  syncCaretListeners(false);
  evOp(D, false, DOC_LISTENERS);
  if (isFn(W.removeEventListener)) evOp(W, false, WIN_LISTENERS);
  for (const inst of [pbInst, hostEnhancerCtl, strictFocusCtl, batteryPowerCtl]) dstr(inst);
  storeUnsub = rootObsHandle = mainObserver = motionBinding = pbInst = strictFocusCtl = batteryPowerCtl = null;
  modelGlyphCtl.teardownCrystalMount?.();
  const cln = gCln();
  if (isA(cln)) {
    const idx = cln.indexOf(teardownCore);
    if (idx >= 0) cln.splice(idx, 1);
  }
};
const _cln = gCln();
(isA(_cln) ? _cln : (GT.__agCsCleanups = [])).push(teardownCore);

const destroyRuntime = () => {
  teardownCore();
  hostBr()?.invalidate?.('cid');
  for (const k of spB(
    'Telemetry|EffortSlider|Thought|Omni|Sidebar|PeriodicStub|PeriodicPicker|ProjectPartitions|HostI18n|Wallpaper|Suggester|SnowEnhancer'
  ))
    dstr(wp(k));
  dW(
    'PrismSnowEnhancer|PrismSyncSnowEnh|PrismPeriodicStub|PrismPeriodicStubFactory|PeriodicPendingOpen|PeriodicFullLoaded|PeriodicStubHash',
    '__ag'
  );
  safe(() => wp('InlineDiff')?.unbindHooks?.());
  dstr(ownedCtxMenu || getCtx());
  const sc = scCtl;
  for (const k of spB('cancelDeferredHydration|flushAllStreamArtifacts|clearWorkedForAutoUnfoldAttrs'))
    safe(() => sc[k]?.());
  for (const f of [
    disposeActiveHomeStudio,
    restoreAllHostAnimatedIcons,
    unmountCrab,
    restoreHostTurbo,
    () => smoothCaretCtl.teardown?.(),
    () => prismRimCtl.teardown?.(),
    () => rippleCtl.unmount?.(),
    () => convAuraCtl.unmount?.(),
  ])
    safe(f);
  qaE(D, `[${A_PB}]`, clrPb);
  qaE(D, '[data-ag-cs-effort]', (e) => e[K_CL].remove('ag-cs-effort-badge'));
  clearCrabClearance();
  qaE(D, S_IBX, (e) => rp(e, A_SN));
  hasSnowOff = false;
  qaE(D, '[data-ag-row-stagger]', (e) => {
    ra(e, 'data-ag-row-stagger');
    rp(e, '--ag-row-i');
  });
  qaE(
    D,
    `${S_OVL},.agy-fastpick,${_ts('context-menu-popup')},${_ts('context-menu-submenu-popup')},[data-ag-cs-overview-shell]`,
    (e) => {
      rp(e, '--ag-origin-x');
      rp(e, '--ag-origin-y');
    }
  );
  raCs(
    'effort|snow-off|placeholder|orch-active|model-overlay|aux-dual|overview-shell|prism-mirror|prism-reflect|settings-dlg|settings-nav|nav-active|conv-seat|conv-ripple-host|vp-wrap|swapping|vp-live|home-sheet|row-running|row-camp|menu-open|auto-unfolded|outer-open|caustic|fiber-camp|pane-camp|sonar|stage-glide|liftoff-bubble|thought-streaming|spark-streaming|prism-cv|code-folded|bg-cmd-wrap|input-layer|hdr-open|rich-pre|glide-item|crab-anchor|bleed|rz'
  );
  for (const a of spB('has-sep|pv-warn|ag-sp-running|ag-no-thead')) raAll('data-' + a);
  for (const m of [
    getDomBus(),
    getMascotHop(),
    ...spB('FontCustomizer|ReducedMotionGuard|StrictInputFocus|BatteryPowerGuard|HostThemeBridge').map((k) =>
      wMod('__agPrism' + k)
    ),
  ])
    safe(() => m?.dispose?.(D, W));
  safe(() => {
    gMod('__agPrismSettingsPanel')?.destroy?.(D);
    dW('SettingsReady|OpenSettings|ToggleSettings', '__ag');
  });
  rmAll(
    pfx(
      '#ag-prism-',
      'theme-toggle,overlay-portal,mascot-hop-style,periodic-picker-css,periodic-picker-root,custom-fonts-style,settings-bridge-css,settings-ext-beta4-css,settings-v101-css,studio-v101-css,omni-css,motion-off-css,periodic-stub-css,project-partitions-css,part-hide-css,wallpaper-root,wallpaper-css,suggester-css'
    ) +
      ',.ag-prism-theme-toast,[data-ag-prism-partitions="1"],.ag-prism-mascot-hop-layer,.ag-pp-hold-ring,.ag-pp-mini-keycap,' +
      pfx('.ag-', 'omni-dock,omni-menu,prism-omni-menu,prism-omni-pane') +
      ',[data-ag-prism-omni-owned="1"],' +
      pfx(
        '.ag-cs-',
        'ctx-menu,ctx-toast,sb-more-wrap,code-fold-btn,nav-outline-popover,panel-row-glyph,orbital-backdrop,home-panel,home-panel-seat,liftoff-veil,sidebar-glide-pill,pill-glide,conv-aura-host,conv-glow,prism-rim-cv,snow-shed-cv,model-glyph,thinking-spark,perf-backdrop'
      ) +
      ',' +
      S_OEB +
      ',.ag-v2-habitat-prop,#' +
      SETTINGS_SEC_ID
  );
  if (D.body) raCs('theme|theme-override', D.body);
  const html = de();
  if (html) {
    for (const a of spB('perf-busy|prism-mutex|native-i18n')) ra(html, 'data-ag-' + a);
    raCs(
      CS_BASE_S +
        '|battery-saving|ignore-rm|stream-active|sidebar-collapsed|has-crab|model-menu|takeover-open|cjk|chat-font|win-blur|blur-p|doc-hidden|resizing|mascot-drag|conv-ripple',
      html
    );
    for (const s of spB('|thought-view|omni|link-target|sidebar-studio|sidebar-host-sync|project-partitions'))
      ra(html, 'data-ag-prism' + (s ? '-' + s : ''));
    rp(html, '--ag-spring-sidebar-ease');
    rp(html, '--ag-spring-sidebar-dur');
  }
  syncTitleBarOv(true);
};

/* @ui-core:exports */
void [coreTornDown, teardownCore, _cln, destroyRuntime, (_v) => (coreTornDown = _v)];
