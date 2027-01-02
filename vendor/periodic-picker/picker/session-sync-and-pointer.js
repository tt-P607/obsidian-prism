/* ── Selection State Sync from Host Context (+ Auto Aux Page Locate) ─ */

function syncSelectionStateFromHostCtx(hostCtxObj) {
  var curOption = hostCtxObj && hostCtxObj.selectedModel ? hostCtxObj.selectedModel : null;
  fullAvailableEntries = hostCtxObj
    ? catalog.matchGoogleElementModels(hostCtxObj.modelOptions, hostCtxObj.effortIndex)
    : [];
  fullAvailableByZ = fullAvailableEntries.byZ || new Map();
  fullAuxSlots = catalog.matchHostAuxModels(
    hostCtxObj ? hostCtxObj.modelOptions : null,
    hostCtxObj ? hostCtxObj.effortIndex : null,
    hostCtxObj ? hostCtxObj.orchestratorPlanners : null,
    { zh: bentoUi.isZhLocale(doc, root) }
  );
  orchRegistry = buildOrchestratorRegistry(hostCtxObj);

  orchLatched = false;
  selectedZ = null;
  selectedGlobalAuxIndex = null;

  if (curOption) {
    var initParsed = catalog.parseElementModelLabel(curOption);
    if (initParsed && fullAvailableByZ.has(initParsed.slotZ)) {
      selectedZ = initParsed.slotZ;
      var initNormEff = normalizeEffortCode(initParsed.effort);
      if (initNormEff) {
        activeEffortByZ.set(initParsed.slotZ, initNormEff);
        var initElEntry = fullAvailableByZ.get(initParsed.slotZ);
        if (initElEntry && typeof hostBridge.writeSharedEffortMemory === 'function') {
          hostBridge.writeSharedEffortMemory(
            root,
            doc,
            initElEntry.baseName || initElEntry.name,
            initNormEff,
            false
          );
        }
      }
    } else {
      var initAuxCls = catalog.classifyNonElementOption(curOption, '');
      if (initAuxCls && initAuxCls.groupKey === 'orchestrator' && (!orchRegistry || orchRegistry.latchCapable)) {
        orchLatched = true;
      } else {
        for (var ai = 0; ai < fullAuxSlots.length; ai += 1) {
          var aCandidate = fullAuxSlots[ai];
          if (!aCandidate || !aCandidate.available) continue;
          var labelMatched = false;
          if (Array.isArray(aCandidate.allOptions)) {
            for (var oi = 0; oi < aCandidate.allOptions.length; oi += 1) {
              if (aCandidate.allOptions[oi] && aCandidate.allOptions[oi].label === curOption.label) {
                labelMatched = true;
                break;
              }
            }
          }
          if (labelMatched || (initAuxCls && aCandidate.id === initAuxCls.groupKey)) {
            selectedGlobalAuxIndex = ai;
            if (initAuxCls && initAuxCls.variantEffort) {
              var initAuxNormEff = normalizeEffortCode(initAuxCls.variantEffort);
              if (initAuxNormEff) {
                activeEffortByGlobalAux.set(ai, initAuxNormEff);
                if (aCandidate.id !== 'orchestrator' && typeof hostBridge.writeSharedEffortMemory === 'function') {
                  hostBridge.writeSharedEffortMemory(
                    root,
                    doc,
                    aCandidate.title || aCandidate.shortLabel,
                    initAuxNormEff,
                    false
                  );
                }
              }
            }
            break;
          }
        }
      }
    }
  }

  recomputeEffectiveAvailability();
  if (orchLatched) {
    ensureValidPlannerSelectedForOrch(curOption);
  }

  /* Auto-flip 2x3 Aux Pad page if active non-element model lives on page 2+ */
  if (selectedGlobalAuxIndex !== null && effectiveAuxAll[selectedGlobalAuxIndex]) {
    var selAuxObj = effectiveAuxAll[selectedGlobalAuxIndex];
    var targetPage =
      typeof catalog.findAuxPageForId === 'function'
        ? catalog.findAuxPageForId(effectiveAuxAll, selAuxObj.id)
        : Math.floor(selectedGlobalAuxIndex / AUX_PAGE_SIZE);
    if (targetPage >= 0 && targetPage !== activeAuxPage) {
      activeAuxPage = targetPage;
      rebuildAuxPageSlice();
      syncHitButtonsAvailabilityDom();
    }
  } else if (activeAuxPage >= auxPageCount) {
    activeAuxPage = 0;
    rebuildAuxPageSlice();
    syncHitButtonsAvailabilityDom();
  }
}

/* ── Pain Point #1: Open-Only Live Session Sync (80ms Debounce) ────── */

function showOledSessionSyncedBadge(label, durationMs) {
  var dur = Number(durationMs) || SESSION_BADGE_DURATION_MS;
  if (activeRenderer && typeof activeRenderer.showSessionSyncedBadge === 'function') {
    try { activeRenderer.showSessionSyncedBadge(label, dur); return true; } catch (e) {}
  }
  if (activeRenderer && activeRenderer.oledPainter && typeof activeRenderer.oledPainter.showSessionSyncedBadge === 'function') {
    try { activeRenderer.oledPainter.showSessionSyncedBadge(label, dur); return true; } catch (e2) {}
  }
  return false;
}

function attachLocalSessionTriggerObserver() {
  if (sessionTriggerObserver) {
    try { sessionTriggerObserver.disconnect(); } catch (e) {}
    sessionTriggerObserver = null;
  }
  if (!overlayEl || isDestroyed || !doc) return;
  var ObsCtor = (root && root.MutationObserver) || (typeof MutationObserver === 'function' ? MutationObserver : null);
  if (!ObsCtor) return;

  var targetNode = null;
  if (activeAnchorBtn && isNodeConnectedToDoc(doc, activeAnchorBtn)) {
    var inputAncestor =
      typeof activeAnchorBtn.closest === 'function'
        ? activeAnchorBtn.closest('[data-testid="agent-input-box"]')
        : null;
    targetNode = inputAncestor || activeAnchorBtn;
  } else {
    var liveOverlayHint = overlayEl && isNodeConnectedToDoc(doc, overlayEl) ? overlayEl : null;
    var fbTrig = hostBridge.findFallbackModelTrigger(doc, liveOverlayHint);
    targetNode =
      (fbTrig && typeof fbTrig.closest === 'function' && fbTrig.closest('[data-testid="agent-input-box"]')) ||
      fbTrig ||
      (typeof doc.querySelector === 'function'
        ? doc.querySelector('[data-testid="agent-input-box"]') ||
          doc.querySelector('[data-testid="model-selector-trigger"]')
        : null);
  }
  /* Strictly forbid observing document.body or documentElement here */
  if (!targetNode || targetNode === doc.body || targetNode === doc.documentElement) return;

  sessionTriggerObserver = new ObsCtor(function (mutations) {
    if (isMutatingBadge || isDestroyed || !overlayEl || isDrawerClosing) return;
    for (var i = 0; i < mutations.length; i += 1) {
      var m = mutations[i];
      if (!m || !m.target) continue;
      if (hostBridge.isOwnedDecorationNode(m.target)) continue;
      if (m.target.parentElement && hostBridge.isOwnedDecorationNode(m.target.parentElement)) continue;
      if (overlayEl && (m.target === overlayEl || (typeof overlayEl.contains === 'function' && overlayEl.contains(m.target)))) {
        continue;
      }
      var liveTrigger =
        (activeAnchorBtn && isNodeConnectedToDoc(doc, activeAnchorBtn) ? activeAnchorBtn : null) ||
        hostBridge.findFallbackModelTrigger(doc);
      if (isHostModelTriggerLocked(liveTrigger)) {
        cancelHold(false);
        collapseDrawerAndClose();
        return;
      }
      scheduleSessionSync(SESSION_SYNC_DEBOUNCE_MS);
      return;
    }
  });
  try {
    sessionTriggerObserver.observe(targetNode, {
      childList: true,
      characterData: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['disabled', 'aria-disabled', 'data-disabled', 'data-model-label'],
    });
  } catch (e2) {
    sessionTriggerObserver = null;
  }
}

function detachOpenSessionSyncWatchers() {
  clearSessionSyncTimer();
  clearSessionSyncFollowupTimer();
  clearOpenLockGuardTimer();
  if (sessionTriggerObserver) {
    try { sessionTriggerObserver.disconnect(); } catch (e) {}
    sessionTriggerObserver = null;
  }
  if (doc && typeof doc.removeEventListener === 'function') {
    for (var di = 0; di < openSessionDocListeners.length; di += 1) {
      doc.removeEventListener(
        openSessionDocListeners[di][0],
        openSessionDocListeners[di][1],
        openSessionDocListeners[di][2]
      );
    }
  }
  openSessionDocListeners.length = 0;
  if (root && typeof root.removeEventListener === 'function') {
    for (var i = 0; i < openSessionWindowListeners.length; i += 1) {
      root.removeEventListener(openSessionWindowListeners[i][0], openSessionWindowListeners[i][1], false);
    }
  }
  openSessionWindowListeners.length = 0;

  if (sessionHistoryPatched && root && root.history) {
    try {
      if (wrappedHistoryPushState && root.history.pushState === wrappedHistoryPushState) {
        root.history.pushState = origHistoryPushState;
      }
    } catch (e2) {}
    try {
      if (wrappedHistoryReplaceState && root.history.replaceState === wrappedHistoryReplaceState) {
        root.history.replaceState = origHistoryReplaceState;
      }
    } catch (e3) {}
  }
  sessionHistoryPatched = false;
  origHistoryPushState = null;
  origHistoryReplaceState = null;
  wrappedHistoryPushState = null;
  wrappedHistoryReplaceState = null;
}

function attachOpenSessionSyncWatchers() {
  detachOpenSessionSyncWatchers();
  if (!overlayEl || isDestroyed) return;

  var onRouteSignal = function () {
    scheduleSessionSync(SESSION_SYNC_DEBOUNCE_MS);
    scheduleSessionSyncFollowup(SESSION_SYNC_ROUTE_FOLLOWUP_MS);
  };
  var onOpenExternalClick = function (ev) {
    if (!overlayEl || isDestroyed || isDrawerClosing || isConfirmClosing || currentMode === 'off') return;
    if (ev && isTargetWithinNode(overlayEl, ev.target)) return;
    scheduleSessionSync(SESSION_SYNC_DEBOUNCE_MS);
    scheduleSessionSyncFollowup(SESSION_SYNC_CLICK_FOLLOWUP_MS);
  };
  if (doc && typeof doc.addEventListener === 'function') {
    doc.addEventListener('click', onOpenExternalClick, true);
    openSessionDocListeners.push(['click', onOpenExternalClick, true]);
  }
  if (root && typeof root.addEventListener === 'function') {
    root.addEventListener('popstate', onRouteSignal, false);
    root.addEventListener('hashchange', onRouteSignal, false);
    openSessionWindowListeners.push(['popstate', onRouteSignal], ['hashchange', onRouteSignal]);
  }
  if (root && root.history && typeof root.history === 'object') {
    try {
      if (typeof root.history.pushState === 'function') {
        origHistoryPushState = root.history.pushState;
        wrappedHistoryPushState = function () {
          var ret = origHistoryPushState.apply(this, arguments);
          onRouteSignal();
          return ret;
        };
        root.history.pushState = wrappedHistoryPushState;
        sessionHistoryPatched = true;
      }
      if (typeof root.history.replaceState === 'function') {
        origHistoryReplaceState = root.history.replaceState;
        wrappedHistoryReplaceState = function () {
          var ret = origHistoryReplaceState.apply(this, arguments);
          onRouteSignal();
          return ret;
        };
        root.history.replaceState = wrappedHistoryReplaceState;
        sessionHistoryPatched = true;
      }
    } catch (e) {}
  }
  if (setIntervalFn) {
    openLockGuardTimer = setIntervalFn(function () {
      if (!overlayEl || isDestroyed || isDrawerClosing || isConfirmClosing || currentMode === 'off') {
        clearOpenLockGuardTimer();
        return;
      }
      var liveOv1 = overlayEl && isNodeConnectedToDoc(doc, overlayEl) ? overlayEl : null;
      var probeTrigger =
        (activeAnchorBtn && isNodeConnectedToDoc(doc, activeAnchorBtn) ? activeAnchorBtn : null) ||
        hostBridge.findFallbackModelTrigger(doc, liveOv1);
      if (isHostModelTriggerLocked(probeTrigger)) {
        clearOpenLockGuardTimer();
        cancelHold(false);
        collapseDrawerAndClose();
      }
    }, OPEN_LOCK_GUARD_INTERVAL_MS);
  }
  attachLocalSessionTriggerObserver();
}

function runSessionSyncFromHost() {
  sessionSyncTimer = 0;
  if (!overlayEl || isDestroyed || isDrawerClosing || isConfirmClosing || currentMode === 'off') return false;

  /* Prefer current pane's activeAnchorBtn when still connected; re-discover within same pane or fallback after React session re-render */
  var connectedAnchor = activeAnchorBtn && isNodeConnectedToDoc(doc, activeAnchorBtn) ? activeAnchorBtn : null;
  var liveOv2 = overlayEl && isNodeConnectedToDoc(doc, overlayEl) ? overlayEl : null;
  var latestTrigger =
    connectedAnchor ||
    hostBridge.findFallbackModelTrigger(doc, liveOv2) ||
    hostBridge.findFallbackModelTrigger(doc);

  var triggerReplaced = Boolean(latestTrigger && latestTrigger !== activeAnchorBtn);
  if (latestTrigger) activeAnchorBtn = latestTrigger;

  /* Lock guard MUST run before re-docking or same-signature early return (e.g. switching to a running session with the same model) */
  if (isHostModelTriggerLocked(latestTrigger)) {
    cancelHold(false);
    collapseDrawerAndClose();
    return true;
  }

  /* Seamlessly re-dock in-flow drawer if conversation-view container was swapped */
  if (stageMode === 'drawer') {
    var mountDest = resolveDrawerMountHost(doc, latestTrigger);
    var overlayConnected = isNodeConnectedToDoc(doc, overlayEl);
    if (!overlayConnected || (mountDest.host && overlayEl.parentNode !== mountDest.host)) {
      overlayEl.setAttribute('data-in-flow', mountDest.inFlow ? '1' : '0');
      if (mountDest.host && typeof mountDest.host.appendChild === 'function') {
        mountDest.host.appendChild(overlayEl);
      }
      refreshCachedLayoutRects();
      syncDockCompactState();
      resizeCanvasToStage();
    }
  }
  if (triggerReplaced) {
    attachLocalSessionTriggerObserver();
  }

  var nextCtx = hostBridge.readHostModelContext(latestTrigger, root, doc);
  var nextSig = computeSessionContextSignature(nextCtx, latestTrigger);

  /* Same model / effort / planner -> ZERO redraw, ZERO wave ripple, ZERO OLED badge flash! */
  if (nextSig.fullSig === lastSessionSig.fullSig) {
    return false;
  }
  if (nextSig.modelSig === lastSessionSig.modelSig) {
    activeHostCtx = nextCtx;
    lastSessionSig = nextSig;
    return false;
  }

  /* Model / effort / planner changed on session switch -> smooth animated transition */
  activeHostCtx = nextCtx;
  lastSessionSig = nextSig;
  activeCommittedAuxBadge = null;
  activeCommittedElementZ = null;
  hoveredZ = null;
  hoveredAuxIndex = null;
  inspectedBlindZ = null;
  inspectedBlindAuxIndex = null;
  blindFlashZ = null;
  pressedZ = null;
  pressedAuxIndex = null;
  hoveredEffort = null;
  pressedEffort = null;
  lockedShakeZ = null;
  lockedShakeAuxIndex = null;

  syncSelectionStateFromHostCtx(activeHostCtx);
  overlayEl.setAttribute('data-orch-latched', orchLatched ? '1' : '0');
  syncSceneAndDom(true, { deferRender: true });
  syncMiniKeycapBadges();

  var langCode = resolveCurrentLang();
  var pk = getPpI18nPack(langCode);
  var localSelAux = getLocalAuxIndex(selectedGlobalAuxIndex);
  var rippleOrigin = selectedZ !== null ? selectedZ : localSelAux !== null ? 'aux:' + localSelAux : 'prism-wave';
  if (activeRenderer && !bentoUi.isReducedMotion(doc, root) && typeof activeRenderer.triggerWaveRipple === 'function') {
    try { activeRenderer.triggerWaveRipple(rippleOrigin, 0.92); } catch (e) {}
  }
  if (typeof bentoUi.triggerBentoSessionSwitchFade === 'function') {
    bentoUi.triggerBentoSessionSwitchFade(bentoRefs, doc, root);
  }
  showOledSessionSyncedBadge(pk.synced, SESSION_BADGE_DURATION_MS);
  scheduleSettledRectSync();
  return true;
}

function scheduleSessionSync(delayMs) {
  if (!overlayEl || isDestroyed || isDrawerClosing || isConfirmClosing || currentMode === 'off') return;
  clearSessionSyncTimer();
  sessionSyncTimer = setTimer(runSessionSyncFromHost, Math.max(0, Number(delayMs) || SESSION_SYNC_DEBOUNCE_MS));
}

function scheduleSessionSyncFollowup(delayMs) {
  if (!overlayEl || isDestroyed || isDrawerClosing || isConfirmClosing || currentMode === 'off') return;
  clearSessionSyncFollowupTimer();
  sessionSyncFollowupTimer = setTimer(function () {
    sessionSyncFollowupTimer = 0;
    runSessionSyncFromHost();
  }, Math.max(0, Number(delayMs) || SESSION_SYNC_CLICK_FOLLOWUP_MS));
}

/* Public host callback wired by ui-runtime.js: closed -> sync mini keycap, open -> 80ms debounced sync */
function onHostTriggerChanged() {
  if (isDestroyed || currentMode === 'off') return;
  if (overlayEl && !isDrawerClosing) {
    var liveOv3 = overlayEl && isNodeConnectedToDoc(doc, overlayEl) ? overlayEl : null;
    var liveTrigger =
      (activeAnchorBtn && isNodeConnectedToDoc(doc, activeAnchorBtn) ? activeAnchorBtn : null) ||
      hostBridge.findFallbackModelTrigger(doc, liveOv3);
    if (isHostModelTriggerLocked(liveTrigger)) {
      cancelHold(false);
      collapseDrawerAndClose();
      return;
    }
    scheduleSessionSync(SESSION_SYNC_DEBOUNCE_MS);
    return;
  }
  if (activeAnchorBtn && !isNodeConnectedToDoc(doc, activeAnchorBtn)) {
    activeAnchorBtn = null;
    activeCommittedElementZ = null;
    activeCommittedAuxBadge = null;
  }
  scheduleBadgeSync(24);
}

/* ── High-Refresh Single-Frame rAF Pointer Move Coalescing ─────────── */

function applyStageCursor(c) {
  if (lastStageCursor === c) return;
  lastStageCursor = c;
  if (canvasEl) setStyleVar(canvasEl, 'cursor', c);
}

function clearStageHoverAndPress() {
  if (isConfirmClosing || isDrawerClosing) return;
  cancelBlindDwellTimer();
  applyStageCursor('default');
  var hadHoverOrPress =
    hoveredZ !== null ||
    hoveredAuxIndex !== null ||
    inspectedBlindZ !== null ||
    inspectedBlindAuxIndex !== null ||
    pressedZ !== null ||
    pressedAuxIndex !== null ||
    hoveredEffort !== null ||
    pressedEffort !== null ||
    hoveredBtn !== null ||
    pressedBtn !== null;
  hoveredZ = null;
  hoveredAuxIndex = null;
  inspectedBlindZ = null;
  inspectedBlindAuxIndex = null;
  pressedZ = null;
  pressedAuxIndex = null;
  hoveredEffort = null;
  pressedEffort = null;
  hoveredBtn = null;
  pressedBtn = null;
  if (hadHoverOrPress) syncSceneAndDom(true, { hoverOnly: true, deferRender: true });
}

function isTargetInBentoOrHud(target) {
  if (!target) return false;
  return Boolean(
    (hudPillEl && typeof hudPillEl.contains === 'function' && hudPillEl.contains(target)) ||
      (bentoRefs && bentoRefs.rightWing && typeof bentoRefs.rightWing.contains === 'function' && bentoRefs.rightWing.contains(target)) ||
      (bentoRefs && bentoRefs.compactBar && typeof bentoRefs.compactBar.contains === 'function' && bentoRefs.compactBar.contains(target)) ||
      (bentoRefs && bentoRefs.grid && typeof bentoRefs.grid.contains === 'function' && bentoRefs.grid.contains(target))
  );
}

function flushPendingPointerMove() {
  pointerMoveRafId = 0;
  var pm = pendingPointerMove;
  pendingPointerMove = null;
  if (!pm || !overlayEl || isDestroyed || isConfirmClosing || isDrawerClosing || isHostPaused) return;

  var cx = pm.cx;
  var cy = pm.cy;
  if (
    cx === lastFlushedPointer.x &&
    cy === lastFlushedPointer.y &&
    pm.target === lastFlushedPointer.target &&
    pm.insideOverlay === lastFlushedPointer.inside
  ) {
    return;
  }
  lastFlushedPointer.x = cx;
  lastFlushedPointer.y = cy;
  lastFlushedPointer.target = pm.target;
  lastFlushedPointer.inside = pm.insideOverlay;

  if (!pm.insideOverlay) {
    var prox = updateDynamicPrismCssVars(cx, cy, false);
    if (prox && prox.extDockDist <= EXT_RIM_PROXIMITY_PX) {
      extNearRendererActive = true;
      forwardPointerToRenderer(cx, cy, true);
    } else if (extNearRendererActive) {
      extNearRendererActive = false;
      forwardPointerToRenderer(-9999, -9999, false);
    }
    return;
  }

  var coordsMoved = cx !== lastPointerClient.x || cy !== lastPointerClient.y || !lastPointerClient.active;
  lastPointerClient.x = cx;
  lastPointerClient.y = cy;
  lastPointerClient.active = true;
  extNearRendererActive = false;

  if (coordsMoved) {
    updateDynamicPrismCssVars(cx, cy, true);
    forwardPointerToRenderer(cx, cy, true);
  }

  if (isTargetInBentoOrHud(pm.target)) {
    clearStageHoverAndPress();
    return;
  }

  if (activeRenderer && typeof activeRenderer.pick === 'function') {
    var hitMove = activeRenderer.pick(cx, cy);
    var nextHovZ = hitMove && hitMove.kind === 'key' ? hitMove.slotZ || hitMove.z : null;
    var nextHovAux =
      hitMove && hitMove.kind === 'aux-key'
        ? (hitMove.auxIndex !== undefined ? hitMove.auxIndex : hitMove.slotIndex)
        : null;
    var nextHovEff = hitMove && hitMove.kind === 'effort' ? hitMove.effort : null;
    var nextHovBtn = resolvePickedControlAction(hitMove);

    var interactiveCursor =
      (hitMove && hitMove.kind === 'key' && availableByZ.has(nextHovZ)) ||
      (hitMove && hitMove.kind === 'aux-key' && Boolean(auxSlots[nextHovAux] && auxSlots[nextHovAux].available)) ||
      (hitMove && (hitMove.kind === 'effort' || hitMove.kind === 'control'));
    applyStageCursor(interactiveCursor ? 'pointer' : 'default');

    if (
      nextHovZ !== hoveredZ ||
      nextHovAux !== hoveredAuxIndex ||
      nextHovEff !== hoveredEffort ||
      nextHovBtn !== hoveredBtn
    ) {
      var zChanged = nextHovZ !== hoveredZ;
      var auxChanged = nextHovAux !== hoveredAuxIndex;
      hoveredZ = nextHovZ;
      hoveredAuxIndex = nextHovAux;
      hoveredEffort = nextHovEff;
      hoveredBtn = nextHovBtn;

      if (zChanged || auxChanged) {
        cancelBlindDwellTimer();
        inspectedBlindZ = null;
        inspectedBlindAuxIndex = null;
        if (nextHovZ !== null && !availableByZ.has(nextHovZ)) {
          var targetBlindZ = nextHovZ;
          if (orchLatched && fullAvailableByZ.has(targetBlindZ)) {
            inspectedBlindZ = targetBlindZ;
          } else if (blindFlashZ === null) {
            blindDwellTimer = scheduleTrackedTimer(function () {
              blindDwellTimer = 0;
              if (isDestroyed || !overlayEl || isConfirmClosing || isDrawerClosing || blindFlashZ !== null || hoveredZ !== targetBlindZ) return;
              inspectedBlindZ = targetBlindZ;
              syncSceneAndDom(true, { hoverOnly: true, deferRender: true });
            }, BLIND_HOVER_DWELL_MS);
          }
        } else if (nextHovAux !== null && auxSlots[nextHovAux] && !auxSlots[nextHovAux].available) {
          var targetBlindAux = nextHovAux;
          var targetBlindGlobal = auxSlots[targetBlindAux]._globalAuxIndex;
          var isOrchNonPlannerAux = Boolean(
            orchLatched && targetBlindGlobal >= 0 && fullAuxSlots[targetBlindGlobal] && fullAuxSlots[targetBlindGlobal].available
          );
          if (isOrchNonPlannerAux) {
            inspectedBlindAuxIndex = targetBlindAux;
          } else {
            blindDwellTimer = scheduleTrackedTimer(function () {
              blindDwellTimer = 0;
              if (isDestroyed || !overlayEl || isConfirmClosing || isDrawerClosing || hoveredAuxIndex !== targetBlindAux) return;
              inspectedBlindAuxIndex = targetBlindAux;
              syncSceneAndDom(true, { hoverOnly: true, deferRender: true });
            }, BLIND_HOVER_DWELL_MS);
          }
        }
      }
      syncSceneAndDom(true, { hoverOnly: true, deferRender: true });
    }
  }
}

function queueCoalescedPointerMove(cx, cy, target, insideOverlay) {
  pendingPointerMove = { cx: cx, cy: cy, target: target, insideOverlay: Boolean(insideOverlay) };
  if (!reqRaf) {
    flushPendingPointerMove();
    return;
  }
  if (!pointerMoveRafId) {
    pointerMoveRafId = reqRaf(flushPendingPointerMove);
  }
}
