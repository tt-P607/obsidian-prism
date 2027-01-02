function open(anchorBtn) {
  if (isDestroyed || currentMode === 'off' || !doc || !doc.body) return false;
  var triggerEl =
    anchorBtn ||
    hostBridge.findFallbackModelTrigger(
      doc,
      activeAnchorBtn && isNodeConnectedToDoc(doc, activeAnchorBtn) ? activeAnchorBtn : null
    );
  if (isHostModelTriggerLocked(triggerEl)) {
    if (overlayEl) {
      close({ silent: true });
    }
    return false;
  }
  bentoUi.ensureStyles(doc);
  if (audioEngine && typeof audioEngine.rearm === 'function') audioEngine.rearm();
  lastStageCursor = '';
  rimGlowWasActive = false;
  rimDockWasActive = false;
  rimCardWasActive = false;
  rimRightWasActive = false;
  lastDockCompactSig = '';
  lastShadowPxStr = '';
  lastShadowPyStr = '';

  if (overlayEl) {
    close({ silent: true, preserveCaches: true });
  }

  activeAnchorBtn = triggerEl || null;
  activeHostCtx = hostBridge.readHostModelContext(triggerEl, root, doc);

  /* Suppress native Radix tooltip while open and prevent residual focus tooltip on trigger */
  if (typeof hostBridge.setHoldTooltipSuppression === 'function') {
    hostBridge.setHoldTooltipSuppression(doc, false, triggerEl);
  }
  if (typeof hostBridge.setOpenTooltipSuppression === 'function') {
    hostBridge.setOpenTooltipSuppression(doc, true);
  }
  try {
    if (triggerEl && typeof triggerEl.blur === 'function') triggerEl.blur();
  } catch (eBlur) {}

  cardFlipped = false; compactExpanded = false; activeAuxPage = 0;
  hoveredZ = null; hoveredAuxIndex = null; inspectedBlindZ = null; inspectedBlindAuxIndex = null;
  blindFlashZ = null; extNearRendererActive = false; pressedZ = null; pressedAuxIndex = null;
  hoveredEffort = null; pressedEffort = null; dragEffortProgress = null; hoveredBtn = null; pressedBtn = null;
  lockedShakeZ = null; lockedShakeAuxIndex = null; isConfirmClosing = false; isDrawerClosing = false;
  confirmSlamZ = null; confirmSlamAuxIndex = null; pointerDownOutside = false; isOrbitDragging = false;
  gestureState = null; pendingServoOrbit = null; suppressPostDragClickUntil = 0;
  clrDrawerTrans(); a11yKeysOk = false;
  lastPointerClient.x = -9999; lastPointerClient.y = -9999; lastPointerClient.active = false;
  lastFlushedPointer.x = NaN; lastFlushedPointer.y = NaN; lastFlushedPointer.target = null; lastFlushedPointer.inside = false;
  lastDomSelectedZ = undefined; lastDomHoveredZ = null; lastDomSelectedAuxLocal = undefined; lastDomOrchLatched = undefined;
  lastDomChromeSig = ''; lastDomHaloSig = ''; lastDomHudSig = ''; lastDomCtrlSig = ''; lastDomBannerSig = ''; lastDomAvailVersion = -1;
  resetUltraPerfCaches();

  syncSelectionStateFromHostCtx(activeHostCtx);
  lastSessionSig = computeSessionContextSignature(activeHostCtx, activeAnchorBtn);

  var langCode = resolveCurrentLang();
  var zh = langCode === 'zh-CN' || langCode === 'zh-TW';
  var pk = getPpI18nPack(langCode);
  var profile = bentoUi.resolvePrismThemeProfile(doc, root);
  var hudElements = bentoUi.selectHudIslandElements(fullAvailableEntries, fullAvailableByZ);
  var nextHudKey = computeHudElementsKey(hudElements);
  activeHudElementsKey = nextHudKey;

  var reusedShell = Boolean(cachedShell && cachedShell.doc === doc && cachedShell.overlayEl);
  if (reusedShell) {
    reuseOverlayShellDom(pk, hudElements, nextHudKey, profile);
  } else {
    buildOverlayDomStructure(langCode, zh, pk, hudElements, profile);
  }

  var oa = [
    ['aria-modal', stageMode === 'fullscreen' ? 'true' : 'false'], ['aria-label', pk.pickerAria],
    ['data-stage-mode', stageMode], ['data-theme', profile.theme], ['data-kit', profile.id],
    ['data-rim-tone', profile.rimTone || 'default'], ['data-corners', profile.corners],
    ['data-mono', profile.isMono ? '1' : '0'], ['data-card-flipped', '0'],
    ['data-orch-latched', orchLatched ? '1' : '0'], ['data-pointer-near', '0'], ['data-open', '0'],
  ];
  for (var oai = 0; oai < oa.length; oai += 1) overlayEl.setAttribute(oa[oai][0], oa[oai][1]);

  var pinnedScrollEl = null;
  if (stageMode === 'drawer') {
    var drawerMount = resolveDrawerMountHost(doc, triggerEl);
    var mountHost = drawerMount.host || doc.body;
    var preW = Number(mountHost && mountHost.clientWidth) || (root && Number(root.innerWidth) > 160 ? Number(root.innerWidth) : 0);
    if (preW > 160) cachedOverlayWidth = preW;
    syncDockCompactState();
    overlayEl.setAttribute('data-in-flow', drawerMount.inFlow ? '1' : '0');
    if (drawerMount.inFlow) pinnedScrollEl = findNearBottomScrollContainer(drawerMount.host);
    mountHost.appendChild(overlayEl);
  } else {
    doc.body.appendChild(overlayEl);
  }

  if (doc.documentElement && typeof doc.documentElement.setAttribute === 'function') {
    doc.documentElement.setAttribute('data-ag-pp-open', '1');
  }
  /* Notify host mascot/runtime immediately so desktop pet enters peek mode */
  syncPrismHostUi();

  var ResizeObsCtor = (root && root.ResizeObserver) || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
  if (ResizeObsCtor && overlayEl) {
    try {
      dockResizeObserver = new ResizeObsCtor(function (entries) {
        if (!overlayEl || isDestroyed || isDrawerClosing) return;
        if (drawerTrans && stageMode === 'drawer') {
          var wChg = false;
          if (entries && entries.length && drawerLockW > 0) {
            for (var ei = 0; ei < entries.length; ei += 1) {
              var ent = entries[ei];
              if (ent && ent.target === overlayEl && ent.contentRect && ent.contentRect.width > 80 && Math.abs(ent.contentRect.width - drawerLockW) > 2) { wChg = true; break; }
            }
          }
          if (!wChg) return;
          clrDrawerTrans();
        }
        if (dockResizeRafId) return;
        var flushRo = function () {
          dockResizeRafId = 0;
          if (!overlayEl || isDestroyed || isDrawerClosing || (drawerTrans && stageMode === 'drawer')) return;
          refreshCachedLayoutRects(true);
          resizeCanvasToStage(!syncDockCompactState(), !isConfirmClosing);
          if (!isOrbitDragging) syncHitLayerRects(true);
          if (!isConfirmClosing) syncSceneAndDom(true);
        };
        if (reqRaf) dockResizeRafId = reqRaf(flushRo); else flushRo();
      });
      dockResizeObserver.observe(overlayEl);
      if (spatialDockEl) dockResizeObserver.observe(spatialDockEl);
    } catch (e) { dockResizeObserver = null; }
  }

  if (!activeRenderer) {
    var kbFactory = resolveKeyboard3DFactory(root);
    if (kbFactory) {
      try {
        activeRenderer = kbFactory.createKeyboard3DRenderer({
          canvas: canvasEl, doc: doc, root: root, slots: ELEMENTS_90,
          auxModels: auxSlots, auxPage: activeAuxPage, auxPageCount: auxPageCount,
        });
      } catch (e) { activeRenderer = null; }
    }
  }

  var useGlStagePick = Boolean(activeRenderer && typeof activeRenderer.pick === 'function');
  overlayEl.setAttribute('data-gl-stage', useGlStagePick ? '1' : '0');

  clearStaleBlurIfActive();
  isHostPaused = computeHostPaused();
  refreshCachedLayoutRects(true);
  if (syncDockCompactState() && stageMode === 'drawer' && stageEl && isFn(stageEl.getBoundingClientRect)) {
    try { commitStageRect(stageEl.getBoundingClientRect(), true); } catch (ePost) {}
  }
  drawerTrans = Boolean(stageMode === 'drawer' && reqRaf && !bentoUi.isReducedMotion(doc, root));
  drawerLockW = drawerTrans ? (cachedOverlayWidth || cachedDockBounds.width || 0) : 0;
  resizeCanvasToStage(true, true, drawerTrans ? lockDrawerTransCanvasH() : 0);
  syncSceneAndDom(true, { deferTelemetryDomScan: Boolean(reqRaf) });
  if (isHostPaused) applyRendererPausedState(true);

  if (activeRenderer && !isHostPaused && !bentoUi.isReducedMotion(doc, root) && isFn(activeRenderer.triggerIntroWake)) {
    try {
      activeRenderer.triggerIntroWake();
      scheduleSettledRectSync();
    } catch (e) {}
  }
  if (!useGlStagePick || !reqRaf) {
    syncHitLayerRects(true);
  }

  attachOpenSessionSyncWatchers();

  if (!reusedShell) {
    bindOverlayStageInteractions();
  }

  if (reqRaf) {
    if (openRafId && cancelRaf) cancelRaf(openRafId);
    openRafId = reqRaf(function () {
      openRafId = 0;
      if (overlayEl && !isDrawerClosing) {
        /* 单帧内 Read-then-Write：先合并测量（16ms 内复用缓存），再统一写 data-open / canvas / scrollTop */
        refreshCachedLayoutRects();
        var pinnedScrollH = 0;
        if (pinnedScrollEl) {
          try { pinnedScrollH = pinnedScrollEl.scrollHeight; } catch (e0) {}
        }
        overlayEl.setAttribute('data-open', '1');
        if (drawerTrans) {
          if (drawerTransTmr) { clearTimer(drawerTransTmr); pendingTimers.delete(drawerTransTmr); }
          drawerTransTmr = scheduleTrackedTimer(endDrawerTrans, DOCK_OPEN_TRANSITION_MS + 32);
        }
        var rafTierChanged = syncDockCompactState();
        var rafW = cachedOverlayWidth || cachedDockBounds.width || 0;
        if (!drawerTrans || rafTierChanged || (drawerLockW > 0 && Math.abs(rafW - drawerLockW) > 2)) {
          if (drawerTrans) drawerLockW = rafW;
          if (rafTierChanged) refreshCachedLayoutRects(true);
          resizeCanvasToStage(true, true, drawerTrans ? lockDrawerTransCanvasH() : 0);
        }
        syncHitLayerRects(true);
        if (pinnedScrollEl) {
          try { pinnedScrollEl.scrollTop = pinnedScrollH; } catch (e) {}
          scheduleTrackedTimer(function () {
            if (overlayEl && !isDrawerClosing && pinnedScrollEl) {
              try { pinnedScrollEl.scrollTop = pinnedScrollEl.scrollHeight; } catch (e2) {}
            }
          }, DOCK_OPEN_TRANSITION_MS + 16);
        }
        if (cachedHostTelemetry && cachedHostTelemetry.domScanDeferred) {
          var fullTele = hostBridge.readHostContextTelemetry(doc, root, { anchorBtn: activeAnchorBtn });
          cachedHostTelemetry = fullTele;
          if (fullTele && (fullTele.available || fullTele.reason !== 'offline')) {
            syncSceneAndDom(true);
          }
        }
      }
    });
  } else {
    overlayEl.setAttribute('data-open', '1');
    if (pinnedScrollEl) {
      try { pinnedScrollEl.scrollTop = pinnedScrollEl.scrollHeight; } catch (e) {}
    }
  }

  playSound('chime');
  return true;
}

function close(closeOpts) {
  var co = closeOpts && typeof closeOpts === 'object' ? closeOpts : {};

  detachOpenSessionSyncWatchers();
  clearTransientAsync();
  a11yKeysOk = false;

  hoveredZ = null; hoveredAuxIndex = null; inspectedBlindZ = null; inspectedBlindAuxIndex = null;
  blindFlashZ = null; extNearRendererActive = false; pressedZ = null; pressedAuxIndex = null;
  hoveredEffort = null; pressedEffort = null; hoveredBtn = null; pressedBtn = null;
  lockedShakeZ = null; lockedShakeAuxIndex = null; pointerDownOutside = false;
  lastPointerClient.x = -9999; lastPointerClient.y = -9999; lastPointerClient.active = false;

  if (dockResizeObserver) {
    try { dockResizeObserver.disconnect(); } catch (e) {}
    dockResizeObserver = null;
  }

  /* Clean up tooltip suppression & prevent focus bounce back onto trigger button */
  try {
    if (activeAnchorBtn && doc && doc.activeElement === activeAnchorBtn && typeof activeAnchorBtn.blur === 'function') {
      activeAnchorBtn.blur();
    }
  } catch (eBlur) {}
  if (typeof hostBridge.setHoldTooltipSuppression === 'function') {
    hostBridge.setHoldTooltipSuppression(doc, false, activeAnchorBtn);
  }
  if (typeof hostBridge.suppressNativeTooltip === 'function') {
    hostBridge.suppressNativeTooltip(doc, activeAnchorBtn, false);
  }
  if (typeof hostBridge.setOpenTooltipSuppression === 'function') {
    hostBridge.setOpenTooltipSuppression(doc, false);
  } else if (doc && doc.documentElement && typeof doc.documentElement.removeAttribute === 'function') {
    try { doc.documentElement.removeAttribute('data-ag-pp-open'); } catch (eAttr) {}
  }

  var hadOverlay = Boolean(overlayEl), keepWarmStandby = Boolean(!co.releaseHeavyCaches && !isDestroyed && currentMode !== 'off' && hadOverlay);
  clearStandbyTimer();
  if (activeRenderer) {
    if (keepWarmStandby) {
      try { if (typeof activeRenderer.setPaused === 'function') activeRenderer.setPaused(true); } catch (eP) {}
      try { if (typeof activeRenderer.cancelAnimLoop === 'function') activeRenderer.cancelAnimLoop(); } catch (eC) {}
      try { if (activeRenderer.oledPainter && typeof activeRenderer.oledPainter.setPaused === 'function') activeRenderer.oledPainter.setPaused(true); } catch (eOp) {}
      if (standbyRenderer && standbyRenderer !== activeRenderer) { try { if (typeof standbyRenderer.dispose === 'function') standbyRenderer.dispose(); } catch (ePrev) {} }
      standbyRenderer = activeRenderer; activeRenderer = null;
    } else {
      if (co.releaseHeavyCaches) {
        try { if (typeof activeRenderer.releaseCaches === 'function') activeRenderer.releaseCaches(); } catch (eRc) {}
        try { if (activeRenderer.oledPainter && typeof activeRenderer.oledPainter.releaseCaches === 'function') activeRenderer.oledPainter.releaseCaches(); } catch (eRc2) {}
      }
      try { if (typeof activeRenderer.dispose === 'function') activeRenderer.dispose(); } catch (eDisp) {}
      activeRenderer = null; disposeStandbyRenderer(Boolean(co.releaseHeavyCaches));
    }
  } else if (!keepWarmStandby) { disposeStandbyRenderer(Boolean(co.releaseHeavyCaches)); }
  try { if (audioEngine && typeof audioEngine.dispose === 'function') audioEngine.dispose(); } catch (eAud) {}
  if (co.releaseHeavyCaches) releaseAllHeavyCaches(false);

  if (bentoRefs) {
    if (typeof bentoUi.clearBentoSessionSwitchFade === 'function') {
      bentoUi.clearBentoSessionSwitchFade(bentoRefs, root);
    } else {
      if (bentoRefs._sessionFadeRaf && cancelRaf) {
        try { cancelRaf(bentoRefs._sessionFadeRaf); } catch (eRaf) {}
        bentoRefs._sessionFadeRaf = 0;
      }
      if (bentoRefs._sessionFadeTimer) {
        var clearFadeT = (root && typeof root.clearTimeout === 'function' ? root.clearTimeout : clearTimeout);
        try { clearFadeT(bentoRefs._sessionFadeTimer); } catch (e) {}
        bentoRefs._sessionFadeTimer = 0;
      }
    }
  }
  if (hadOverlay) {
    var toRemove = overlayEl;
    cachedShell = (!co.releaseHeavyCaches && !isDestroyed && currentMode !== 'off') ? {
      doc: doc, overlayEl: overlayEl, deskmatEl: deskmatEl, dockTopRimEl: dockTopRimEl, dockGripEl: dockGripEl,
      spatialDockEl: spatialDockEl, bentoRefs: bentoRefs, stageEl: stageEl, floorShadowEl: floorShadowEl,
      canvasEl: canvasEl, hitLayerEl: hitLayerEl, hudPillEl: hudPillEl, swatchesWrapEl: swatchesWrapEl,
      uiRefs: uiRefs, hudElementsKey: activeHudElementsKey, keyNodesByZ: new Map(keyNodesByZ),
      auxKeyNodes: auxKeyNodes.slice(), hudChipByZ: new Map(hudChipByZ),
    } : null;
    cachedHostTelemetry = null; overlayEl = null; deskmatEl = null; dockTopRimEl = null; dockGripEl = null;
    spatialDockEl = null; bentoRefs = null; stageEl = null; floorShadowEl = null; canvasEl = null;
    hitLayerEl = null; hudPillEl = null; swatchesWrapEl = null; uiRefs = null; lastStageRectFn = null;
    cachedStageBounds.valid = false; rimGlowWasActive = false; rimDockWasActive = false; rimCardWasActive = false; rimRightWasActive = false;
    lastDockCompactSig = ''; lastShadowPxStr = ''; lastShadowPyStr = ''; lastStageCursor = '';
    lastFlushedPointer.x = NaN; lastFlushedPointer.y = NaN; lastFlushedPointer.target = null; lastFlushedPointer.inside = false;
    lastDomSelectedZ = undefined; lastDomHoveredZ = null; lastDomSelectedAuxLocal = undefined; lastDomOrchLatched = undefined;
    lastDomChromeSig = ''; lastDomHaloSig = ''; lastDomHudSig = ''; lastDomCtrlSig = ''; lastDomBannerSig = ''; lastDomAvailVersion = -1;
  resetUltraPerfCaches();
    keyNodesByZ.clear(); auxKeyNodes.length = 0; hudChipByZ.clear();
    safeRemove(toRemove); syncMiniKeycapBadges();
    if (keepWarmStandby && standbyRenderer) scheduleStandbyReclaim(isDocHiddenNow() ? STANDBY_HIDDEN_MS : STANDBY_RECLAIM_MS);
  }

  /* Restore host desktop pet immediately out of peek mode */
  syncPrismHostUi();
}

function isOpen() { return Boolean(overlayEl && !isDrawerClosing); }

/* ── External Inspection / Sandbox Helpers ─────────────────────────── */

function setPointerNormExternal(nx, ny, inside) {
  if (isConfirmClosing || isDrawerClosing || !activeRenderer || typeof activeRenderer.setPointerNorm !== 'function') return false;
  activeRenderer.setPointerNorm(Number(nx) || 0, Number(ny) || 0, inside !== false);
  scheduleSettledRectSync();
  return true;
}

function setPointerClientExternal(clientX, clientY, inside) {
  if (isConfirmClosing || isDrawerClosing) return false;
  var isInside = inside !== false;
  lastPointerClient.x = isInside ? Number(clientX) || 0 : -9999;
  lastPointerClient.y = isInside ? Number(clientY) || 0 : -9999;
  lastPointerClient.active = isInside;
  if (isInside) updateDynamicPrismCssVars(clientX, clientY, true);
  else clearLocalRimGlow();
  if (!forwardPointerToRenderer(clientX, clientY, isInside)) return false;
  scheduleSettledRectSync();
  return true;
}

function getProjectedRectsExternal() {
  if (!activeRenderer || typeof activeRenderer.getInteractiveProjectedRects !== 'function') return null;
  try { return activeRenderer.getInteractiveProjectedRects(); } catch (e) { return null; }
}

function setChassisOrbitExternal(pitchRad, yawRad) {
  if (isConfirmClosing || isDrawerClosing || !activeRenderer || typeof activeRenderer.setChassisOrbit !== 'function') return false;
  try {
    pendingServoOrbit = null;
    stopOrbitFollowSync();
    activeRenderer.setChassisOrbit(Number(pitchRad) || 0, Number(yawRad) || 0);
    a11yKeysOk = false;
    syncHitLayerRects(true);
    return true;
  } catch (e) {
    return false;
  }
}
