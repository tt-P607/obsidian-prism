/* ── Typing-Safe Keyboard Guard ────────────────────────────────────── */

function isNodeEditableInput(node) {
  if (!node || typeof node !== 'object') return false;
  if (overlayEl && typeof overlayEl.contains === 'function' && overlayEl.contains(node)) return false;
  var tag = typeof node.tagName === 'string' ? node.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (node.isContentEditable === true) return true;
  if (typeof node.getAttribute === 'function') {
    var ce = node.getAttribute('contenteditable');
    if (ce === 'true' || ce === '' || ce === 'plaintext-only') return true;
    var role = node.getAttribute('role');
    if (role === 'textbox' || role === 'searchbox' || role === 'combobox') return true;
  }
  if (typeof node.closest === 'function') {
    var anc = node.closest(
      'input, textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"], [role="textbox"]'
    );
    if (anc && (!overlayEl || typeof overlayEl.contains !== 'function' || !overlayEl.contains(anc))) return true;
  }
  return false;
}

function isEditableInputEvent(ev, docRef) {
  var t = ev && ev.target;
  if (isNodeEditableInput(t)) return true;
  if (!t || t === docRef || (docRef && (t === docRef.body || t === docRef.documentElement))) {
    if (docRef && isNodeEditableInput(docRef.activeElement)) return true;
  }
  return false;
}

/* ── Global Document & Window Handlers ─────────────────────────────── */

function onDocPointerDown(ev) {
  if (isDestroyed || currentMode === 'off' || !ev || isReplayingNativeTrigger) return;
  if (ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;

  if (overlayEl && isTargetWithinNode(overlayEl, ev.target)) return;

  var triggerBtn = hostBridge.matchModelTriggerButton(ev.target, root, doc);
  if (!triggerBtn) return;

  if (isHostModelTriggerLocked(triggerBtn)) {
    pendingLongPressReleaseBtn = null;
    cancelHold(false);
    if (overlayEl && !isDrawerClosing) {
      collapseDrawerAndClose();
    }
    return;
  }

  /* User is actively pressing trigger inside this window -> clear any stale blur flag */
  clearStaleBlurIfActive();
  if (isHostPaused) syncHostPauseState();

  /* 0ms capture interception: prevent Radix/Base UI from opening native dropdown on pointerdown */
  if (typeof ev.preventDefault === 'function') ev.preventDefault();
  if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
  if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();

  pendingLongPressReleaseBtn = null;
  suppressTrailingUntilMs = 0;
  suppressTrailingBtn = null;
  cancelHold(false);

  if (typeof hostBridge.setHoldTooltipSuppression === 'function') {
    hostBridge.setHoldTooltipSuppression(doc, true, triggerBtn);
  }
  if (typeof hostBridge.suppressNativeTooltip === 'function') {
    hostBridge.suppressNativeTooltip(doc, triggerBtn, true);
  }

  var wasOpenAtDown = Boolean(overlayEl && !isDrawerClosing);
  var wasNativeOpenAtDown = isNativeHostMenuOpen(doc, triggerBtn);
  var startX = Number(ev.clientX) || 0;
  var startY = Number(ev.clientY) || 0;
  var state = {
    btn: triggerBtn,
    wasOpen: wasOpenAtDown,
    wasNativeMenuOpen: wasNativeOpenAtDown,
    pointerId: ev.pointerId !== undefined ? ev.pointerId : 1,
    pointerType: typeof ev.pointerType === 'string' && ev.pointerType ? ev.pointerType : 'mouse',
    startX: startX,
    startY: startY,
    lastX: startX,
    lastY: startY,
    drifted: false,
    triggeredLongPress: false,
    ring: null,
    ringTimer: 0,
    prewarmTimer: 0,
    openTimer: 0,
    didPrewarm: false,
  };
  holdState = state;

  state.ringTimer = setTimer(function () {
    var lockedNow = isHostModelTriggerLocked(triggerBtn);
    if (holdState !== state || isDestroyed || !isNodeConnectedToDoc(doc, triggerBtn) || lockedNow) {
      cancelHold(false);
      if (lockedNow && overlayEl && !isDrawerClosing) collapseDrawerAndClose();
      return;
    }
    state.ringTimer = 0;
    state.ring = bentoUi.spawnHoldRing(doc, root, triggerBtn, reqRaf, HOLD_OPEN_DELAY_MS, HOLD_RING_DELAY_MS);
    if (state.ring) ringOn = true;
    if (state.ring && state.ring.el) markPeriodicOwnedRoot(state.ring.el);
  }, HOLD_RING_DELAY_MS);

  if (!wasOpenAtDown) {
    state.prewarmTimer = setTimer(function () {
      var lockedNow = isHostModelTriggerLocked(triggerBtn);
      if (holdState !== state || isDestroyed || !isNodeConnectedToDoc(doc, triggerBtn) || lockedNow) {
        if (lockedNow) {
          cancelHold(false);
          if (overlayEl && !isDrawerClosing) collapseDrawerAndClose();
        }
        return;
      }
      state.prewarmTimer = 0;
      state.didPrewarm = true;
      prewarmActiveModelAssets(triggerBtn);
    }, HOLD_PREWARM_DELAY_MS);
  }

  state.openTimer = setTimer(function () {
    var lockedNow = isHostModelTriggerLocked(triggerBtn);
    if (holdState !== state || isDestroyed || !isNodeConnectedToDoc(doc, triggerBtn) || lockedNow) {
      cancelHold(false);
      if (lockedNow && overlayEl && !isDrawerClosing) collapseDrawerAndClose();
      return;
    }
    state.triggeredLongPress = true;
    pendingLongPressReleaseBtn = triggerBtn;
    cancelHold(true);
    armSuppressNextClick(triggerBtn);
    if (state.wasOpen) {
      collapseDrawerAndClose();
    } else {
      var ctx = hostBridge.readHostModelContext(triggerBtn, root, doc);
      hostBridge.dismissNativeHostMenu(ctx, doc);
      open(triggerBtn);
    }
  }, HOLD_OPEN_DELAY_MS);
}

function onDocMouseDown(ev) {
  if (isDestroyed || currentMode === 'off' || !ev || isReplayingNativeTrigger) return;
  if (ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;
  if (overlayEl && isTargetWithinNode(overlayEl, ev.target)) return;

  var matchedTrigger = hostBridge.matchModelTriggerButton(ev.target, root, doc);
  var lockProbeBtn = matchedTrigger || (holdState && isTargetWithinNode(holdState.btn, ev.target) ? holdState.btn : null);
  if (lockProbeBtn && isHostModelTriggerLocked(lockProbeBtn)) {
    cancelHold(false);
    if (overlayEl && !isDrawerClosing) {
      collapseDrawerAndClose();
    }
    return;
  }

  var shouldBlock = false;
  if (holdState && isTargetWithinNode(holdState.btn, ev.target)) {
    shouldBlock = true;
  } else if (
    suppressUntilMs &&
    Date.now() <= suppressUntilMs &&
    (!suppressTargetBtn || isTargetWithinNode(suppressTargetBtn, ev.target))
  ) {
    shouldBlock = true;
  } else if (matchedTrigger) {
    shouldBlock = true;
  }

  if (shouldBlock) {
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
  }
}

function onDocPointerMove(ev) {
  if (!holdState && (!overlayEl || isConfirmClosing || isDrawerClosing || isHostPaused)) return;
  if (!ev || isDestroyed) return;
  if (holdState) {
    if (!isNodeConnectedToDoc(doc, holdState.btn) || isHostModelTriggerLocked(holdState.btn)) {
      var lockedInMove = isHostModelTriggerLocked(holdState.btn);
      cancelHold(false);
      if (lockedInMove && overlayEl && !isDrawerClosing) collapseDrawerAndClose();
    } else {
      var mx = Number(ev.clientX) || 0;
      var my = Number(ev.clientY) || 0;
      holdState.lastX = mx;
      holdState.lastY = my;
      var dx = mx - holdState.startX;
      var dy = my - holdState.startY;
      if (!holdState.drifted && dx * dx + dy * dy >= HOLD_MAX_DRIFT_PX * HOLD_MAX_DRIFT_PX) {
        /* Cancel long-press timers/ring immediately, but keep holdState until pointerup so quick clicks inside triggerBtn still replay cleanly */
        holdState.drifted = true;
        if (holdState.ringTimer) { clearTimer(holdState.ringTimer); holdState.ringTimer = 0; }
        if (holdState.prewarmTimer) { clearTimer(holdState.prewarmTimer); holdState.prewarmTimer = 0; }
        if (holdState.openTimer) { clearTimer(holdState.openTimer); holdState.openTimer = 0; }
        if (holdState.ring) {
          try { holdState.ring.remove(); } catch (eRing) {}
          holdState.ring = null;
        }
        if (typeof hostBridge.setHoldTooltipSuppression === 'function') {
          hostBridge.setHoldTooltipSuppression(doc, false, holdState.btn);
        }
        if (typeof hostBridge.suppressNativeTooltip === 'function') {
          hostBridge.suppressNativeTooltip(doc, holdState.btn, false);
        }
      }
    }
  }
  if (overlayEl && !isDestroyed && !isConfirmClosing && !isDrawerClosing && !isHostPaused) {
    var insideDock = Boolean(ev.target && typeof overlayEl.contains === 'function' && overlayEl.contains(ev.target));
    if (!insideDock) {
      queueCoalescedPointerMove(Number(ev.clientX) || 0, Number(ev.clientY) || 0, ev.target, false);
    }
  }
}

function onDocPointerUp(ev) {
  if (isDestroyed || currentMode === 'off' || !ev || isReplayingNativeTrigger || (ev.button !== undefined && ev.button !== 0)) return;
  if (pendingLongPressReleaseBtn) {
    var lpBtn = pendingLongPressReleaseBtn;
    pendingLongPressReleaseBtn = null;
    armSuppressNextClick(lpBtn);
    if (!overlayEl || !isTargetWithinNode(overlayEl, ev.target)) {
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
    }
    return;
  }
  if (!holdState) return;

  var st = holdState;
  var btn = st.btn;
  if (isHostModelTriggerLocked(btn)) {
    cancelHold(false);
    armSuppressTrailingNativeRelease(btn);
    if (overlayEl && !isDrawerClosing) {
      collapseDrawerAndClose();
    }
    return;
  }
  var upX = ev.clientX !== undefined ? Number(ev.clientX) || st.startX : st.lastX;
  var upY = ev.clientY !== undefined ? Number(ev.clientY) || st.startY : st.lastY;
  var dx = upX - st.startX;
  var dy = upY - st.startY;
  var driftedNow = st.drifted || dx * dx + dy * dy >= HOLD_MAX_DRIFT_PX * HOLD_MAX_DRIFT_PX;

  if (typeof ev.preventDefault === 'function') ev.preventDefault();
  if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
  if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();

  cancelHold(false);

  var releasedInsideBtn = isTargetWithinNode(btn, ev.target);
  if ((!driftedNow || releasedInsideBtn) && !st.triggeredLongPress && isNodeConnectedToDoc(doc, btn)) {
    if (overlayEl) {
      close({ silent: true });
    }
    replayNativeTriggerClick(btn, {
      clientX: upX,
      clientY: upY,
      pointerId: ev.pointerId !== undefined ? ev.pointerId : st.pointerId,
      pointerType: typeof ev.pointerType === 'string' && ev.pointerType ? ev.pointerType : st.pointerType,
      wasNativeMenuOpen: st.wasNativeMenuOpen,
    });
  } else {
    armSuppressTrailingNativeRelease(btn);
  }
}

function onDocPointerCancel() {
  pendingLongPressReleaseBtn = null;
  if (holdState) {
    var cancelBtn = holdState.btn;
    cancelHold(false);
    armSuppressTrailingNativeRelease(cancelBtn);
  }
}

function onDocScroll() {
  if (holdState) {
    var scrollBtn = holdState.btn;
    cancelHold(false);
    armSuppressTrailingNativeRelease(scrollBtn);
  }
  if (overlayEl && !isDestroyed && !isConfirmClosing && !isDrawerClosing && !isOrbitDragging) {
    var nowScrollMs = readClockMs();
    if (nowScrollMs - lastBoundsSyncMs > 120) {
      lastBoundsSyncMs = nowScrollMs;
      refreshCachedLayoutRects();
    }
  }
}

function onDocVisibilityChange() {
  if (isDocHiddenNow()) {
    pendingLongPressReleaseBtn = null; if (holdState) cancelHold(false); clearDragAndPointerOnBlur();
    var hasWarm = Boolean(standbyRenderer && !overlayEl);
    releaseAllHeavyCaches(hasWarm);
    if (hasWarm) scheduleStandbyReclaim(STANDBY_HIDDEN_MS);
  } else {
    clearStaleBlurIfActive();
    if (standbyRenderer && !overlayEl && standbyDisposeTimer) scheduleStandbyReclaim(STANDBY_RECLAIM_MS);
  }
  syncHostPauseState();
}

function onDocSuppressClick(ev) {
  if (isReplayingNativeTrigger) return;

  if (suppressTrailingUntilMs) {
    if (Date.now() > suppressTrailingUntilMs) {
      suppressTrailingUntilMs = 0;
      suppressTrailingBtn = null;
    } else if (ev && isTargetWithinNode(suppressTrailingBtn, ev.target)) {
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
      if (ev.type === 'click') {
        suppressTrailingUntilMs = 0;
        suppressTrailingBtn = null;
      }
      return;
    }
  }

  if (!suppressUntilMs) {
    if (ev && ev.type === 'click' && !overlayEl) scheduleBadgeSync(60);
    return;
  }
  if (Date.now() > suppressUntilMs) {
    suppressUntilMs = 0;
    suppressTargetBtn = null;
    return;
  }
  if (ev && overlayEl && typeof overlayEl.contains === 'function' && overlayEl.contains(ev.target)) return;
  if (suppressTargetBtn && ev && !isTargetWithinNode(suppressTargetBtn, ev.target)) {
    suppressUntilMs = 0;
    suppressTargetBtn = null;
    if (suppressTimer) {
      clearTimer(suppressTimer);
      suppressTimer = 0;
    }
    return;
  }
  if (ev) {
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
  }
  if (ev && ev.type === 'click') {
    suppressUntilMs = 0;
    suppressTargetBtn = null;
    if (suppressTimer) {
      clearTimer(suppressTimer);
      suppressTimer = 0;
    }
  }
}

function onDocKeyDown(ev) {
  if (holdState) cancelHold(false);
  if (!overlayEl || isDrawerClosing || !ev) return;

  if (ev.key === 'Tab') {
    if (!a11yKeysOk && overlayEl.getAttribute('data-gl-stage') === '1') syncHitLayerRects(true, { includeKeys: true });
    return;
  }
  /* Esc cleanly closes the dock WITHOUT rolling back any selected host model */
  if (ev.key === 'Escape') {
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
    collapseDrawerAndClose();
    return;
  }
  if (isEditableInputEvent(ev, doc)) return;

  if ((ev.key === 'f' || ev.key === 'F') && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.shiftKey && !isConfirmClosing) {
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
    toggleStageModeAction();
  } else if ((ev.key === 'r' || ev.key === 'R') && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.shiftKey && !isConfirmClosing) {
    if (getChassisOrbitSafe().isRotated) {
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      resetOrbitViewAction();
    }
  } else if (ev.key === 'Enter') {
    if (isConfirmClosing) {
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      return;
    }
    var actEl = doc && doc.activeElement;
    if (actEl && typeof actEl.getAttribute === 'function') {
      var actKind = actEl.getAttribute('data-ag-pp-action');
      var actTestId = actEl.getAttribute('data-testid');
      if (
        actEl.getAttribute('data-ag-pp-effort') ||
        actEl.getAttribute('data-bento-effort') ||
        actKind === 'mute' ||
        actKind === 'reset-view' ||
        actTestId === 'ag-pp-stage-mode-btn' ||
        actTestId === 'ag-pp-card-flip-btn' ||
        actTestId === 'ag-pp-compact-summary' ||
        actTestId === 'ag-pp-aux-prev' ||
        actTestId === 'ag-pp-aux-next' ||
        actEl.getAttribute('data-page-index') !== null ||
        actEl.getAttribute('data-hud-z')
      ) {
        return;
      }
    }
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
    confirmAndClose();
  }
}

function onWindowResize() {
  if (holdState) cancelHold(false);
  if (overlayEl && !isDrawerClosing) {
    clrDrawerTrans();
    refreshCachedLayoutRects(true);
    resizeCanvasToStage(!syncDockCompactState(), !isConfirmClosing);
    syncHitLayerRects(true, { includeKeys: true });
    if (!isConfirmClosing) syncSceneAndDom(true);
  }
}

function clearDragAndPointerOnBlur() {
  cancelPendingPointerMoveRaf();
  stopOrbitFollowSync();
  if (!overlayEl) return;
  var wasDragging = isOrbitDragging;
  isOrbitDragging = false;
  gestureState = null;
  pendingServoOrbit = null;
  dragEffortProgress = null;
  overlayEl.removeAttribute('data-orbit-dragging');
  overlayEl.removeAttribute('data-effort-dragging');
  if (wasDragging && activeRenderer && typeof activeRenderer.endChassisOrbitDrag === 'function') {
    try { activeRenderer.endChassisOrbitDrag(0, 0); } catch (e) {}
  }
  if (!isConfirmClosing && !isDrawerClosing) {
    lastPointerClient.x = -9999;
    lastPointerClient.y = -9999;
    lastPointerClient.active = false;
    clearLocalRimGlow();
    forwardPointerToRenderer(-9999, -9999, false);
  }
}

function onWindowBlur(ev) {
  if (ev && ev.target && root && ev.target !== root) return;
  windowBlurred = true;
  pendingLongPressReleaseBtn = null;
  if (holdState) cancelHold(false);
  clearDragAndPointerOnBlur();
  syncHostPauseState();
}

function onWindowFocus() {
  windowBlurred = false;
  syncHostPauseState();
  scheduleBadgeSync(60);
}

function onWindowMouseOut(ev) {
  if (isDestroyed || !ev) return;
  if (!ev.relatedTarget && !ev.toElement) {
    if (holdState) cancelHold(false);
    if (!overlayEl || isConfirmClosing || isDrawerClosing) return;
    cancelPendingPointerMoveRaf();
    lastPointerClient.x = -9999;
    lastPointerClient.y = -9999;
    lastPointerClient.active = false;
    clearLocalRimGlow();
    forwardPointerToRenderer(-9999, -9999, false);
  }
}
