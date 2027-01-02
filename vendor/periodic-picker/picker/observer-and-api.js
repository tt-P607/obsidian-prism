/* Strictly documentElement attributes-only observer (ZERO document.body MutationObserver!) */
function setupThemeObserver() {
  var ObsCtor = (root && root.MutationObserver) || (typeof MutationObserver === 'function' ? MutationObserver : null);
  if (!ObsCtor || !doc || !doc.documentElement) return;
  if (themeObserver) {
    try { themeObserver.disconnect(); } catch (e) {}
  }
  themeObserver = new ObsCtor(function (mutations) {
    if (isDestroyed || currentMode === 'off') return;
    var sawBlurAttr = false;
    var sawThemeAttr = false;
    if (Array.isArray(mutations) && mutations.length > 0) {
      for (var i = 0; i < mutations.length; i += 1) {
        var attrName = mutations[i] && mutations[i].attributeName;
        if (attrName === 'data-ag-cs-win-blur') sawBlurAttr = true;
        else sawThemeAttr = true;
      }
    } else {
      sawBlurAttr = true;
      sawThemeAttr = true;
    }
    if (sawBlurAttr) {
      if (!isHostWinBlurAttrSet()) windowBlurred = false;
      syncHostPauseState();
    }
    if (sawThemeAttr) {
      bentoUi.invalidateComputedThemeCache(doc);
      syncMiniKeycapBadges();
      if (overlayEl && !isDrawerClosing) syncSceneAndDom(true);
    }
  });
  try {
    themeObserver.observe(doc.documentElement, {
      attributes: true,
      attributeFilter: [
        'data-ag-cs-palette',
        'data-ag-cs-theme',
        'data-theme',
        'data-ag-cs-light-preset',
        'data-ag-cs-accent',
        'data-ag-cs-corners',
        'data-ag-cs-ambient',
        'data-ag-cs-motion',
        'data-ag-cs-lang',
        'data-ag-cs-telemetry',
        'data-ag-cs-win-blur',
        'class',
      ],
    });
  } catch (e) {}
}

function disconnectObservers() {
  if (themeObserver) {
    try { themeObserver.disconnect(); } catch (e) {}
    themeObserver = null;
  }
  liveModelMgr && liveModelMgr.disconnect();
  detachOpenSessionSyncWatchers();
}

function activate() {
  if (!doc || !doc.documentElement) return;
  doc.documentElement.setAttribute(ROOT_MARKER_ATTR, '1');
  bentoUi.ensureStyles(doc);
  onDoc('pointerdown', onDocPointerDown, true);
  onDoc('mousedown', onDocMouseDown, true);
  onDoc('pointermove', onDocPointerMove, true);
  onDoc('pointerup', onDocPointerUp, true);
  onDoc('pointercancel', onDocPointerCancel, true);
  onDoc('contextmenu', onDocPointerCancel, true);
  onDoc('scroll', onDocScroll, true);
  onDoc('visibilitychange', onDocVisibilityChange, false);
  onDoc('mouseup', onDocSuppressClick, true);
  onDoc('click', onDocSuppressClick, true);
  onDoc('keydown', onDocKeyDown, true);
  onRoot('resize', onWindowResize, false);
  onRoot('blur', onWindowBlur, false);
  onRoot('focus', onWindowFocus, false);
  onRoot('mouseout', onWindowMouseOut, false);
  setupThemeObserver();
  syncMiniKeycapBadges();
}

function deactivate() {
  cancelHold(false);
  pendingLongPressReleaseBtn = null;
  isReplayingNativeTrigger = false;
  bentoUi.invalidateComputedThemeCache(doc);
  clearBadgeTimer();
  clearTransientAsync();
  disconnectObservers();
  if (suppressTimer) {
    clearTimer(suppressTimer);
    suppressTimer = 0;
  }
  suppressUntilMs = 0;
  suppressTargetBtn = null;
  suppressTrailingUntilMs = 0;
  suppressTrailingBtn = null;
  close({ silent: true, releaseHeavyCaches: true });
  releaseAllHeavyCaches();
  removeAllMiniKeycaps();
  removeAllListeners();
  if (typeof bentoUi.cleanupUiResiduals === 'function') bentoUi.cleanupUiResiduals(doc);
}

var instanceApi = {
  destroy: function () {
    if (isDestroyed) return;
    isDestroyed = true;
    currentMode = 'off';
    deactivate();
    if (root && root.__agPrismPeriodicPicker === instanceApi) {
      try { delete root.__agPrismPeriodicPicker; } catch (e) { root.__agPrismPeriodicPicker = undefined; }
    }
  },
  getStatus: function () {
    var grainMod = resolveGrainAssets(root);
    var oledMod = resolveOledScreenModule(root);
    return {
      status: isDestroyed ? 'destroyed' : currentMode === 'on' ? 'active' : 'off',
      mode: currentMode,
      stageMode: stageMode,
      paused: Boolean(isHostPaused),
      orchLatched: Boolean(orchLatched),
      cardFlipped: Boolean(cardFlipped),
      open: Boolean(overlayEl && !isDrawerClosing),
      standbyActive: Boolean(standbyRenderer),
      selectedZ: selectedZ,
      selectedAuxIndex: selectedGlobalAuxIndex,
      auxPage: activeAuxPage,
      auxPageCount: auxPageCount,
      confirmClosing: isConfirmClosing,
      confirmSlamZ: confirmSlamZ,
      confirmSlamAuxIndex: confirmSlamAuxIndex,
      availableCount: availableEntries.length,
      grainDecoded: Boolean(
        grainMod && typeof grainMod.hasDecodedGrainTextures === 'function' && grainMod.hasDecodedGrainTextures()
      ),
      cachedWallpapers:
        oledMod && typeof oledMod.getCachedOledWallpaperCount === 'function'
          ? oledMod.getCachedOledWallpaperCount(root)
          : 0,
      audioState: audioEngine && typeof audioEngine.getAudioState === 'function' ? audioEngine.getAudioState() : 'none',
      rendererMode:
        activeRenderer && typeof activeRenderer.getRendererMode === 'function'
          ? activeRenderer.getRendererMode()
          : 'headless',
    };
  },
  setMode: function (nextMode) {
    if (isDestroyed) return instanceApi;
    var normalized = nextMode === 'off' ? 'off' : 'on';
    if (normalized === currentMode) return instanceApi;
    currentMode = normalized;
    if (currentMode === 'off') deactivate();
    else activate();
    return instanceApi;
  },
  open: open,
  close: close,
  isOpen: isOpen,
  getStageMode: getStageModeAction,
  setStageMode: setStageModeAction,
  toggleStageMode: toggleStageModeAction,
  toggleCardFlip: toggleCardFlipAction,
  getAuxPage: function () { return activeAuxPage; },
  setAuxPage: setAuxPageAction,
  getAuxPageCount: function () { return auxPageCount; },
  setPointerNorm: setPointerNormExternal,
  setPointerClient: setPointerClientExternal,
  getProjectedRects: getProjectedRectsExternal,
  getChassisOrbit: getChassisOrbitSafe,
  setChassisOrbit: setChassisOrbitExternal,
  resetChassisOrbit: resetOrbitViewAction,
  syncBadges: syncMiniKeycapBadges,
  onHostTriggerChanged: onHostTriggerChanged,
};

function finalizePeriodicPickerMount() {
  if (root && typeof root === 'object') {
    root.__agPrismPeriodicPicker = instanceApi;
    root.__agPeriodicFullLoaded = true;
    var po = root.__agPeriodicPendingOpen;
    if (po && typeof po === 'object') {
      try { delete root.__agPeriodicPendingOpen; } catch (_d) { root.__agPeriodicPendingOpen = null; }
      var downAt = Number(po.pointerDownAt) || 0;
      var pa = Date.now() - downAt;
      if (po.autoOpen && !po.releasedEarly && Number.isFinite(pa) && pa >= 0 && pa < 2500) {
        var setT = root && typeof root.setTimeout === 'function' ? root.setTimeout.bind(root) : (typeof setTimeout === 'function' ? setTimeout : null);
        var clrT = root && typeof root.clearTimeout === 'function' ? root.clearTimeout.bind(root) : (typeof clearTimeout === 'function' ? clearTimeout : null);
        if (po.releasedAt) {
          if (Number(po.releasedAt) - downAt >= 260) { try { open(po.trigger || null); } catch (_e) {} }
        } else if (!po.trigger || pa >= 260 || !doc || typeof doc.addEventListener !== 'function' || !setT) {
          try { open(po.trigger || null); } catch (_e) {}
        } else {
          var pendingDone = false;
          var pendingTm = 0;
          var cancelPending = function () {
            if (pendingDone) return;
            pendingDone = true;
            if (pendingTm && clrT) { try { clrT(pendingTm); } catch (_c) {} pendingTm = 0; }
            try { doc.removeEventListener('pointerup', cancelPending, true); doc.removeEventListener('pointercancel', cancelPending, true); } catch (_r) {}
          };
          doc.addEventListener('pointerup', cancelPending, true);
          doc.addEventListener('pointercancel', cancelPending, true);
          pendingTm = setT(function () {
            if (pendingDone) return;
            cancelPending();
            if (!isDestroyed && currentMode === 'on') { try { open(po.trigger || null); } catch (_e) {} }
          }, Math.max(16, 260 - pa));
        }
      }
    }
  }
}
