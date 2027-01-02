/* ── Clean Close / Confirm Actions (NO Host Model Rollback on Esc!) ── */

function shouldAnimateDrawerCollapse() {
  if (isDestroyed || !overlayEl || stageMode !== 'drawer' || bentoUi.isReducedMotion(doc, root)) return false;
  return Boolean(root && typeof root.HTMLElement === 'function');
}

function collapseDrawerAndClose(closeOpts) {
  var co = closeOpts && typeof closeOpts === 'object' ? closeOpts : {};
  if (!overlayEl || isDestroyed) return;
  if (!shouldAnimateDrawerCollapse()) {
    close(co);
    return;
  }
  if (isDrawerClosing) return;
  clearTransientAsync();
  isDrawerClosing = true;
  clearLocalRimGlow();
  forwardPointerToRenderer(-9999, -9999, false);
  overlayEl.setAttribute('data-closing', '1');
  overlayEl.setAttribute('data-open', '0');
  drawerClosingTimer = scheduleTrackedTimer(function () {
    drawerClosingTimer = 0;
    if (!isDestroyed && overlayEl) close({ silent: true, fromAnimatedCollapse: true });
  }, DOCK_CLOSE_TRANSITION_MS);
}

function resolveConfirmSlamDelayMs() {
  if (
    isDestroyed ||
    !overlayEl ||
    (selectedZ === null && selectedGlobalAuxIndex === null) ||
    bentoUi.isReducedMotion(doc, root) ||
    !activeRenderer ||
    typeof activeRenderer.setState !== 'function'
  ) {
    return 0;
  }
  if (explicitConfirmSlamMs !== null) return explicitConfirmSlamMs;
  var isBrowserRuntime = Boolean(
    root && (typeof root.HTMLElement === 'function' || typeof root.WebGL2RenderingContext === 'function')
  );
  if (!isBrowserRuntime) return 0;
  if (typeof activeRenderer.getRendererMode === 'function') {
    var rMode = activeRenderer.getRendererMode();
    if (rMode !== 'webgl2' && rMode !== 'canvas2d') return 0;
  }
  return CONFIRM_SLAM_DELAY_MS;
}

function confirmAndClose() {
  if (isDestroyed || !overlayEl || isConfirmClosing || isDrawerClosing) return;
  playSound('slam');
  var slamDelay = resolveConfirmSlamDelayMs();
  if (slamDelay <= 0) {
    collapseDrawerAndClose();
    return;
  }
  isConfirmClosing = true;
  confirmSlamZ = selectedZ;
  confirmSlamAuxIndex = getLocalAuxIndex(selectedGlobalAuxIndex);
  cancelBlindDwellTimer();
  cancelBlindFlashTimer();
  inspectedBlindZ = null;
  inspectedBlindAuxIndex = null;
  blindFlashZ = null;
  extNearRendererActive = false;
  hoveredZ = null;
  hoveredAuxIndex = null;
  pressedZ = selectedZ;
  pressedAuxIndex = confirmSlamAuxIndex;
  hoveredEffort = null;
  pressedEffort = null;
  hoveredBtn = null;
  pressedBtn = null;
  lockedShakeZ = null;
  lockedShakeAuxIndex = null;
  lastPointerClient.x = -9999;
  lastPointerClient.y = -9999;
  lastPointerClient.active = false;
  clearLocalRimGlow();
  forwardPointerToRenderer(-9999, -9999, false);
  overlayEl.setAttribute('data-confirm-slam', '1');
  syncSceneAndDom(true);

  confirmCloseTimer = scheduleTrackedTimer(function () {
    confirmCloseTimer = 0;
    if (isDestroyed || !overlayEl) return;
    isConfirmClosing = false;
    collapseDrawerAndClose({ silent: true });
  }, slamDelay);
}

/* ── Keycap, Aux Pad Pagination, Knob & Hardware Control Actions ────── */

function setAuxPageAction(nextPage) {
  if (isDestroyed || isConfirmClosing || isDrawerClosing) return activeAuxPage;
  var clamped = Math.max(0, Math.min(Math.max(0, auxPageCount - 1), Math.floor(Number(nextPage) || 0)));
  if (clamped === activeAuxPage) return activeAuxPage;
  activeAuxPage = clamped;
  hoveredAuxIndex = null;
  pressedAuxIndex = null;
  inspectedBlindAuxIndex = null;
  lockedShakeAuxIndex = null;
  rebuildAuxPageSlice();
  syncHitButtonsAvailabilityDom();
  playSound('step', activeAuxPage % 6);
  syncSceneAndDom(true);
  scheduleSettledRectSync();
  return activeAuxPage;
}

function stepActiveEffortByDelta(deltaSteps) {
  if (isConfirmClosing || isDrawerClosing || !overlayEl) return false;
  var rawSteps = Math.trunc(Number(deltaSteps) || 0);
  if (rawSteps === 0) rawSteps = deltaSteps >= 0 ? 1 : -1;
  var dir = rawSteps >= 0 ? 1 : -1;
  var clampedDelta = Math.max(-4, Math.min(4, rawSteps));
  var curDeck = buildCurrentDeckPayload(resolveCurrentLang());
  var levels = curDeck && curDeck.bentoSpec && Array.isArray(curDeck.bentoSpec.levels) ? curDeck.bentoSpec.levels : [];
  if (levels.length < 2) {
    if (activeRenderer && typeof activeRenderer.rotateKnobStep === 'function') {
      try { activeRenderer.rotateKnobStep(dir); } catch (e) {}
    }
    playSound('ratchet', 1);
    return false;
  }
  var curIdx = 0;
  for (var i = 0; i < levels.length; i += 1) {
    if (levels[i].active) { curIdx = i; break; }
  }
  var nextIdx = Math.max(0, Math.min(levels.length - 1, curIdx + clampedDelta));
  if (activeRenderer && typeof activeRenderer.rotateKnobStep === 'function') {
    try { activeRenderer.rotateKnobStep(clampedDelta); } catch (e2) {}
  }
  if (nextIdx === curIdx) {
    playSound('ratchet', nextIdx);
    return false;
  }
  var targetEffort = levels[nextIdx].effort;
  if (curDeck.inspectKind === 'aux' && curDeck.globalAuxIndex !== null && curDeck.globalAuxIndex !== undefined) {
    handleAuxEffortSelect(curDeck.globalAuxIndex, targetEffort, 'ratchet');
  } else if (curDeck.slot) {
    handleEffortSelect(targetEffort, curDeck.slot.z, 'ratchet');
  } else {
    handleEffortSelect(targetEffort, null, 'ratchet');
  }
  return true;
}

function handleAvailableKeyClick(slotZ) {
  if (isConfirmClosing || isDrawerClosing) return;
  var entry = availableByZ.get(slotZ);
  if (!entry) {
    triggerBlindKeyFeedback(slotZ);
    return;
  }
  if (selectedZ === slotZ && selectedGlobalAuxIndex === null) {
    confirmAndClose();
    return;
  }
  cancelBlindDwellTimer();
  cancelBlindFlashTimer();
  inspectedBlindZ = null;
  inspectedBlindAuxIndex = null;
  blindFlashZ = null;
  extNearRendererActive = false;
  var chosen = resolveLevelForElementWithMemory(entry, '');
  selectedZ = slotZ;
  selectedGlobalAuxIndex = null;
  confirmSlamAuxIndex = null;
  if (chosen) activeEffortByZ.set(slotZ, chosen.effort);
  syncHostWithActiveState();
  playSound('lift');
  syncSceneAndDom(true);
  if (activeRenderer && !bentoUi.isReducedMotion(doc, root) && typeof activeRenderer.triggerWaveRipple === 'function') {
    try { activeRenderer.triggerWaveRipple(slotZ, 1.0); } catch (e) {}
  }
  if (lastPointerClient.active) forwardPointerToRenderer(lastPointerClient.x, lastPointerClient.y, true);
  scheduleSettledRectSync();
}

function triggerBlindAuxKeyFeedback(localAuxIdx) {
  if (isConfirmClosing || isDrawerClosing) return;
  cancelBlindDwellTimer();
  cancelBlindFlashTimer();
  blindFlashZ = null;
  hoveredAuxIndex = localAuxIdx;
  inspectedBlindAuxIndex = localAuxIdx;
  playSound('lock');
  var btn = auxKeyNodes[localAuxIdx];
  if (btn) btn.classList.remove('is-locked-shake');

  lockedShakeAuxIndex = { auxIndex: localAuxIdx, progress: 0.25 };
  syncSceneAndDom(true);

  scheduleTrackedTimer(function () {
    if (isDestroyed || !overlayEl || isConfirmClosing || isDrawerClosing) return;
    if (btn) btn.classList.add('is-locked-shake');
    lockedShakeAuxIndex = { auxIndex: localAuxIdx, progress: 0.65 };
    syncSceneAndDom(true);
  }, 45);

  scheduleTrackedTimer(function () {
    if (btn) btn.classList.remove('is-locked-shake');
    lockedShakeAuxIndex = null;
    if (!isDestroyed && overlayEl && !isConfirmClosing && !isDrawerClosing) syncSceneAndDom(true);
  }, 155);
}

function handleAuxKeyClick(localAuxIdx) {
  if (isConfirmClosing || isDrawerClosing) return;
  var slot = auxSlots[localAuxIdx];
  if (!slot) return;
  var globalIdx = slot._globalAuxIndex;

  if (isGlobalOrchToggleSlot(globalIdx, slot)) {
    if (!slot.available) {
      triggerBlindAuxKeyFeedback(localAuxIdx);
      return;
    }
    cancelBlindDwellTimer();
    cancelBlindFlashTimer();
    blindFlashZ = null;
    inspectedBlindZ = null;
    inspectedBlindAuxIndex = null;
    lockedShakeZ = null;
    lockedShakeAuxIndex = null;

    orchLatched = !orchLatched;
    recomputeEffectiveAvailability();
    if (orchLatched) {
      ensureValidPlannerSelectedForOrch();
      syncHostWithActiveState();
      playSound('orch-latch');
      if (activeRenderer && !bentoUi.isReducedMotion(doc, root)) {
        if (typeof activeRenderer.triggerWaveRipple === 'function') {
          try { activeRenderer.triggerWaveRipple('aux:0', 0.9); } catch (e) {}
        }
        if (typeof activeRenderer.triggerEnergyPulse === 'function') {
          try { activeRenderer.triggerEnergyPulse(1.0); } catch (e2) {}
        }
      }
    } else {
      syncHostWithActiveState();
      playSound('orch-unlatch');
      if (activeRenderer && !bentoUi.isReducedMotion(doc, root) && typeof activeRenderer.triggerWaveRipple === 'function') {
        try { activeRenderer.triggerWaveRipple('aux:0', 0.65); } catch (e3) {}
      }
    }
    syncSceneAndDom(true);
    if (lastPointerClient.active) forwardPointerToRenderer(lastPointerClient.x, lastPointerClient.y, true);
    scheduleSettledRectSync();
    return;
  }

  if (!slot.available || globalIdx < 0) {
    triggerBlindAuxKeyFeedback(localAuxIdx);
    return;
  }
  if (selectedGlobalAuxIndex === globalIdx && selectedZ === null) {
    confirmAndClose();
    return;
  }
  cancelBlindDwellTimer();
  cancelBlindFlashTimer();
  inspectedBlindZ = null;
  inspectedBlindAuxIndex = null;
  blindFlashZ = null;
  extNearRendererActive = false;
  selectedZ = null;
  confirmSlamZ = null;
  selectedGlobalAuxIndex = globalIdx;
  var chosenAux = resolveLevelForAuxWithMemory(slot, globalIdx, '');
  if (chosenAux) activeEffortByGlobalAux.set(globalIdx, chosenAux.effort);
  syncHostWithActiveState();
  playSound('lift');
  syncSceneAndDom(true);
  if (activeRenderer && !bentoUi.isReducedMotion(doc, root) && typeof activeRenderer.triggerEnergyPulse === 'function') {
    try { activeRenderer.triggerEnergyPulse(0.82); } catch (e4) {}
  }
  if (lastPointerClient.active) forwardPointerToRenderer(lastPointerClient.x, lastPointerClient.y, true);
  scheduleSettledRectSync();
}

function triggerBlindKeyFeedback(slotZ) {
  if (isConfirmClosing || isDrawerClosing) return;
  cancelBlindDwellTimer();
  cancelBlindFlashTimer();

  if (orchLatched && fullAvailableByZ.has(slotZ)) {
    blindFlashZ = null;
    hoveredZ = slotZ;
    inspectedBlindZ = slotZ;
    playSound('lock');
    var lockBtn = keyNodesByZ.get(slotZ);
    if (lockBtn) lockBtn.classList.remove('is-locked-shake');
    lockedShakeZ = { z: slotZ, progress: 0.25 };
    syncSceneAndDom(true);
    scheduleTrackedTimer(function () {
      if (isDestroyed || !overlayEl || isConfirmClosing || isDrawerClosing) return;
      if (lockBtn) lockBtn.classList.add('is-locked-shake');
      lockedShakeZ = { z: slotZ, progress: 0.65 };
      syncSceneAndDom(true);
    }, 45);
    scheduleTrackedTimer(function () {
      if (lockBtn) lockBtn.classList.remove('is-locked-shake');
      lockedShakeZ = null;
      if (!isDestroyed && overlayEl && !isConfirmClosing && !isDrawerClosing) syncSceneAndDom(true);
    }, 155);
    return;
  }

  blindFlashZ = slotZ;
  playSound('fidget');
  if (activeRenderer && typeof activeRenderer.triggerBlindKeyPress === 'function') {
    try { activeRenderer.triggerBlindKeyPress(slotZ); } catch (e) {}
  }
  syncSceneAndDom(true);
  var flashedZ = slotZ;
  blindFlashTimer = scheduleTrackedTimer(function () {
    blindFlashTimer = 0;
    if (blindFlashZ === flashedZ) blindFlashZ = null;
    if (!isDestroyed && overlayEl && !isConfirmClosing && !isDrawerClosing) syncSceneAndDom(true);
  }, BLIND_FLASH_DURATION_MS);
}

function resetOrbitViewAction(fromHardwareControl) {
  if (isConfirmClosing || isDrawerClosing || !overlayEl) return false;
  var beforeOrbit = getChassisOrbitSafe();
  pendingServoOrbit = null;
  var didReset = false;
  if (activeRenderer) {
    if (bentoUi.isReducedMotion(doc, root) && typeof activeRenderer.setChassisOrbit === 'function') {
      try { activeRenderer.setChassisOrbit(0, 0); didReset = true; } catch (e) {}
    } else if (typeof activeRenderer.resetChassisOrbit === 'function') {
      try { activeRenderer.resetChassisOrbit(); didReset = true; } catch (e2) {}
    } else if (typeof activeRenderer.setChassisOrbit === 'function') {
      try { activeRenderer.setChassisOrbit(0, 0); didReset = true; } catch (e3) {}
    }
  }
  if (beforeOrbit.isRotated || didReset || fromHardwareControl) playSound('reset');
  a11yKeysOk = false;
  syncHitLayerRects(true);
  if (didReset && !bentoUi.isReducedMotion(doc, root)) {
    stopOrbitFollowSync();
    startOrbitFollowSync();
  }
  return didReset;
}

function isFlexColumnContainer(el) {
  if (!el || typeof el !== 'object') return false;
  if (el.classList && typeof el.classList.contains === 'function' && el.classList.contains('flex-col')) return true;
  if (typeof el.className === 'string' && /\bflex-col\b/.test(el.className)) return true;
  if (el.style && el.style.flexDirection === 'column') return true;
  try {
    if (root && typeof root.getComputedStyle === 'function') {
      var cs = root.getComputedStyle(el);
      if (cs && String(cs.display).indexOf('flex') !== -1 && cs.flexDirection === 'column') return true;
    }
  } catch (e) {}
  return false;
}

function resolveDrawerMountHost(docRef, triggerEl) {
  if (!docRef) return { host: null, inFlow: false };
  try {
    var effectiveTrigger =
      (triggerEl && isNodeConnectedToDoc(docRef, triggerEl) ? triggerEl : null) ||
      hostBridge.findFallbackModelTrigger(docRef, triggerEl);
    var convEl =
      (effectiveTrigger && typeof effectiveTrigger.closest === 'function' && effectiveTrigger.closest('[data-testid="conversation-view"]')) ||
      (typeof docRef.querySelector === 'function' ? docRef.querySelector('[data-testid="conversation-view"]') : null);
    if (convEl && typeof convEl.appendChild === 'function') return { host: convEl, inFlow: true };
    var inputBox =
      (effectiveTrigger && typeof effectiveTrigger.closest === 'function' && effectiveTrigger.closest('[data-testid="agent-input-box"]')) ||
      (typeof docRef.querySelector === 'function' ? docRef.querySelector('[data-testid="agent-input-box"]') : null);
    if (inputBox) {
      var cur = inputBox.parentElement;
      var guard = 0;
      while (cur && cur !== docRef.body && cur !== docRef.documentElement && guard < 12) {
        if (isFlexColumnContainer(cur) && typeof cur.appendChild === 'function') return { host: cur, inFlow: true };
        cur = cur.parentElement;
        guard += 1;
      }
    }
  } catch (e) {}
  return { host: docRef.body, inFlow: false };
}

function findNearBottomScrollContainer(hostEl) {
  if (!hostEl || typeof hostEl.querySelectorAll !== 'function') return null;
  try {
    /* Strictly query explicit scroll containers only — never scan every <div> in a long chat thread */
    var candidates = hostEl.querySelectorAll(
      '.ag-chat-stream, [data-testid*="scroll"], [role="log"], [class*="overflow-y-auto"], [class*="overflow-auto"], [class*="overflow-y-scroll"]'
    );
    var limit = Math.min(candidates.length, 24);
    for (var i = 0; i < limit; i += 1) {
      var el = candidates[i];
      if (!el || (overlayEl && (el === overlayEl || (typeof overlayEl.contains === 'function' && overlayEl.contains(el))))) continue;
      var sh = Number(el.scrollHeight) || 0;
      var ch = Number(el.clientHeight) || 0;
      var st = Number(el.scrollTop) || 0;
      if (sh > ch + 4 && sh - st - ch <= 72) return el;
    }
  } catch (e) {}
  return null;
}

function getStageModeAction() { return stageMode; }

function setStageModeAction(nextStageMode) {
  if (isDestroyed || isDrawerClosing) return stageMode;
  var prevMode = stageMode;
  stageMode = nextStageMode === 'fullscreen' ? 'fullscreen' : 'drawer';
  if (!overlayEl) return stageMode;

  overlayEl.setAttribute('data-stage-mode', stageMode);
  if (stageMode === 'fullscreen') {
    overlayEl.setAttribute('aria-modal', 'true');
    overlayEl.removeAttribute('data-in-flow');
    overlayEl.setAttribute('data-dock-compact', '0');
    overlayEl.setAttribute('data-compact-expanded', '0');
    if (doc && doc.body && overlayEl.parentNode !== doc.body) doc.body.appendChild(overlayEl);
    overlayEl.setAttribute('data-open', '1');
  } else if (prevMode === 'fullscreen' && stageMode === 'drawer') {
    if (isOrbitDragging) {
      isOrbitDragging = false;
      gestureState = null;
      overlayEl.removeAttribute('data-orbit-dragging');
      if (activeRenderer && typeof activeRenderer.endChassisOrbitDrag === 'function') {
        try { activeRenderer.endChassisOrbitDrag(0, 0); } catch (e) {}
      }
    }
    if (getChassisOrbitSafe().isRotated || pendingServoOrbit) resetOrbitViewAction(false);
    overlayEl.setAttribute('aria-modal', 'false');
    var mountDest = resolveDrawerMountHost(doc, activeAnchorBtn);
    overlayEl.setAttribute('data-in-flow', mountDest.inFlow ? '1' : '0');
    if (mountDest.host && overlayEl.parentNode !== mountDest.host) mountDest.host.appendChild(overlayEl);
    overlayEl.setAttribute('data-open', '1');
  }

  if (prevMode !== stageMode) playSound('step', stageMode === 'fullscreen' ? 3 : 1);
  clrDrawerTrans(); a11yKeysOk = false;
  refreshCachedLayoutRects();
  syncDockCompactState();
  resizeCanvasToStage(false, true);
  syncSceneAndDom(true);
  if (!isOrbitDragging) syncHitLayerRects(true);

  if (reqRaf) {
    if (modeLayoutRafId && cancelRaf) cancelRaf(modeLayoutRafId);
    modeLayoutRafId = reqRaf(function () {
      modeLayoutRafId = 0;
      if (overlayEl && !isDestroyed) {
        refreshCachedLayoutRects();
        syncDockCompactState();
        resizeCanvasToStage(false, true);
        if (!isOrbitDragging) syncHitLayerRects(true);
      }
    });
  }
  return stageMode;
}

function toggleStageModeAction() { return setStageModeAction(stageMode === 'drawer' ? 'fullscreen' : 'drawer'); }

function toggleCardFlipAction() {
  if (isConfirmClosing || isDrawerClosing || !overlayEl) return false;
  cardFlipped = !cardFlipped;
  playSound('step', cardFlipped ? 3 : 1);
  syncSceneAndDom(true);
  return cardFlipped;
}

function toggleCompactExpandAction() {
  if (isConfirmClosing || isDrawerClosing || !overlayEl) return false;
  compactExpanded = !compactExpanded;
  playSound('step', compactExpanded ? 2 : 0);
  syncSceneAndDom(true);
  return compactExpanded;
}

function toggleMuteAction() {
  if (isConfirmClosing || isDrawerClosing) return;
  muted = audioEngine ? audioEngine.toggleMuted(true) : !muted;
  if (!audioEngine && typeof audioFx.writeMutedPref === 'function') audioFx.writeMutedPref(root, muted);
  if (!muted) playSound('step', 2);
  syncSceneAndDom(true);
}

function triggerPrismWaveAction() {
  if (isConfirmClosing || isDrawerClosing || !overlayEl) return false;
  playSound('prism-wave');
  if (activeRenderer) {
    if (typeof activeRenderer.triggerControlPress === 'function') {
      try { activeRenderer.triggerControlPress('prism-wave'); } catch (e) {}
    }
    if (!bentoUi.isReducedMotion(doc, root) && typeof activeRenderer.triggerWaveRipple === 'function') {
      try { activeRenderer.triggerWaveRipple('prism-wave', 1.15); } catch (e2) {}
    }
  }
  syncHitLayerRects(true);
  return true;
}

function dispatchPickedTarget(picked) {
  if (isConfirmClosing || isDrawerClosing) return;
  if (!picked) {
    if (stageMode === 'fullscreen') confirmAndClose();
    return;
  }
  if (picked.kind === 'chassis') return;
  if (picked.kind === 'aux-key') {
    var auxIdx = picked.auxIndex !== undefined ? picked.auxIndex : picked.slotIndex;
    if (Number.isFinite(auxIdx)) handleAuxKeyClick(auxIdx);
    return;
  }
  if (picked.kind === 'key') {
    var kz = picked.slotZ || picked.z;
    if (availableByZ.has(kz)) handleAvailableKeyClick(kz);
    else triggerBlindKeyFeedback(kz);
    return;
  }
  if (picked.kind === 'effort') {
    var curDeck = buildCurrentDeckPayload(resolveCurrentLang());
    if (curDeck.inspectKind === 'aux' && curDeck.globalAuxIndex !== null && curDeck.globalAuxIndex !== undefined) {
      handleAuxEffortSelect(curDeck.globalAuxIndex, picked.effort);
    } else {
      handleEffortSelect(picked.effort);
    }
    return;
  }
  if (picked.kind === 'control') {
    var ctrlAction = resolvePickedControlAction(picked);
    if (ctrlAction === 'prism-wave') {
      triggerPrismWaveAction();
    } else if (ctrlAction === 'reset-view' || ctrlAction === 'reset') {
      if (activeRenderer && typeof activeRenderer.triggerControlPress === 'function') {
        try { activeRenderer.triggerControlPress('reset-view'); } catch (e) {}
      }
      resetOrbitViewAction(true);
    } else if (ctrlAction === 'mute') {
      toggleMuteAction();
      if (activeRenderer && typeof activeRenderer.triggerControlPress === 'function') {
        try { activeRenderer.triggerControlPress('mute'); } catch (e2) {}
      }
    } else if (ctrlAction === 'close') {
      if (activeRenderer && typeof activeRenderer.triggerControlPress === 'function') {
        try { activeRenderer.triggerControlPress('close'); } catch (e3) {}
      }
      confirmAndClose();
    }
  }
}
