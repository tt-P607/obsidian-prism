var currentMode = 'on';
var stageMode = requestedStageMode;
var isDestroyed = false;

var audioEngine =
  typeof audioFx.createAudioFxEngine === 'function'
    ? audioFx.createAudioFxEngine({ root: root, doc: doc })
    : null;
var muted = audioEngine
  ? audioEngine.isMuted()
  : typeof audioFx.readMutedPref === 'function'
  ? audioFx.readMutedPref(root)
  : false;

var explicitConfirmSlamMs =
  opts.confirmSlamMs !== undefined && Number.isFinite(Number(opts.confirmSlamMs))
    ? Math.max(0, Math.round(Number(opts.confirmSlamMs)))
    : opts.enableConfirmSlam === true
    ? CONFIRM_SLAM_DELAY_MS
    : opts.enableConfirmSlam === false
    ? 0
    : null;

function readClockMs() {
  if (root && root.performance && typeof root.performance.now === 'function') {
    return root.performance.now();
  }
  return Date.now();
}

function playSound(kind, stepIndex) {
  if (isDestroyed || muted || !audioEngine) return false;
  return audioEngine.playSound(kind, stepIndex);
}

function syncPrismHostUi() {
  try {
    if (root && root.__agPrism && typeof root.__agPrism.sync === 'function') {
      root.__agPrism.sync();
    }
  } catch (e) {}
}

/* ── Controller Runtime State ──────────────────────────────────────── */

var holdState = null, ringOn = false, isReplayingNativeTrigger = false, pendingLongPressReleaseBtn = null, suppressUntilMs = 0, suppressTargetBtn = null, suppressTrailingUntilMs = 0, suppressTrailingBtn = null, suppressTimer = 0;
var overlayEl = null, deskmatEl = null, dockTopRimEl = null, dockGripEl = null, spatialDockEl = null, bentoRefs = null, stageEl = null, floorShadowEl = null, canvasEl = null, hitLayerEl = null, hudPillEl = null, swatchesWrapEl = null, activeRenderer = null, standbyRenderer = null, standbyDisposeTimer = 0, dockResizeObserver = null, cachedShell = null, cachedHostTelemetry = null, activeHudElementsKey = '';
var cachedOverlayWidth = 1280, cachedComposerHeight = 0;
var cachedDockBounds = { left: 60, top: 220, width: 1280, height: 340 };
var cachedCardBounds = { left: 74, top: 232, width: 300, height: 316 };
var cachedRightCardBounds = { left: 1080, top: 232, width: 246, height: 316 };
var cachedStageBounds = { left: 320, top: 220, width: 760, height: 340, valid: false };
var lastStageRectFn = null, rCache = { t: 0, el: null, fn: null, m: '' };
var rimGlowWasActive = false, rimDockWasActive = false, rimCardWasActive = false, rimRightWasActive = false;
var rimP = { x: NaN, y: NaN, d: Infinity, cT: 0, rT: 0 }, bCache = { k: '', p: null };
var lastDockCompactSig = '', lastShadowPxStr = '', lastShadowPyStr = '', lastStageCursor = '';
function resetUltraPerfCaches() {
  rCache.t = 0; rCache.el = null; rCache.fn = null; rCache.m = '';
  rimP.x = NaN; rimP.y = NaN; rimP.d = Infinity; rimP.cT = 0; rimP.rT = 0;
  bCache.k = ''; bCache.p = null;
}

/* High-refresh (120-300Hz) single-frame pointermove coalescing state */
var lastPointerClient = { x: -9999, y: -9999, active: false };
var lastFlushedPointer = { x: NaN, y: NaN, target: null, inside: false };
var extNearRendererActive = false;
var pendingPointerMove = null;
var pointerMoveRafId = 0;
var lastAuxWheelMs = 0;

/* Incremental DOM diff caches (0 full 90-key scans on hover!) */
var lastDomSelectedZ = undefined;
var lastDomHoveredZ = null;
var lastDomSelectedAuxLocal = undefined;
var lastDomOrchLatched = undefined;
var lastDomChromeSig = '';
var lastDomHaloSig = '';
var lastDomHudSig = '';
var lastDomCtrlSig = '';
var lastDomBannerSig = '';
var availabilityDomVersion = 0;
var lastDomAvailVersion = -1;

/* Active host session, pagination & selection state */
var activeAnchorBtn = null;
var activeHostCtx = null;
var fullAvailableEntries = [];
var fullAvailableByZ = new Map();
var fullAuxSlots = [];
var effectiveAuxAll = [];
var orchRegistry = null;
var orchLatched = false;
var availableEntries = [];
var availableByZ = new Map();
var activeAuxPage = 0;
var auxPageCount = 1;
var auxSlots = []; /* Current 6-slot 2x3 page slice */
var selectedZ = null;
var selectedGlobalAuxIndex = null;
var hoveredZ = null;
var hoveredAuxIndex = null; /* Page-local 0..5 */
var inspectedBlindZ = null;
var inspectedBlindAuxIndex = null; /* Page-local 0..5 */
var blindFlashZ = null;
var pressedZ = null;
var pressedAuxIndex = null; /* Page-local 0..5 */
var hoveredEffort = null;
var pressedEffort = null;
var dragEffortProgress = null;
var hoveredBtn = null;
var pressedBtn = null;
var lockedShakeZ = null;
var lockedShakeAuxIndex = null; /* Page-local { auxIndex, progress } */
var cardFlipped = false;
var compactExpanded = false;
var isConfirmClosing = false;
var isDrawerClosing = false;
var confirmSlamZ = null;
var confirmSlamAuxIndex = null; /* Page-local 0..5 */
var pointerDownOutside = false;
var isOrbitDragging = false;
var gestureState = null;
var pendingServoOrbit = null;
var suppressPostDragClickUntil = 0;
var activeEffortByZ = new Map();
var activeEffortByGlobalAux = new Map();
var activeCommittedAuxBadge = null;
var activeCommittedElementZ = null;

/* Open-only session sync state (80ms debounce + zero-redraw identical signature) */
var lastSessionSig = { fullSig: '', modelSig: '', convId: '' };
var sessionSyncTimer = 0;
var sessionSyncFollowupTimer = 0;
var openLockGuardTimer = 0;
var sessionTriggerObserver = null;
var sessionHistoryPatched = false;
var origHistoryPushState = null;
var origHistoryReplaceState = null;
var wrappedHistoryPushState = null;
var wrappedHistoryReplaceState = null;
var openSessionWindowListeners = [];
var openSessionDocListeners = [];

/* Focus / visibility 0fps sleep state */
var windowBlurred = false;
var isHostPaused = false;

var keyNodesByZ = new Map();
var auxKeyNodes = [];
var hudChipByZ = new Map();
var uiRefs = null;

var openRafId = 0, modeLayoutRafId = 0, orbitSyncRafId = 0, dockResizeRafId = 0;
var badgeSyncTimer = 0, blindDwellTimer = 0, blindFlashTimer = 0, confirmCloseTimer = 0, drawerClosingTimer = 0, drawerTransTmr = 0;
var drawerTrans = false, drawerLockW = 0, drawerEstStageW = 760, drawerEstStageH = 314, a11yKeysOk = false;
var pendingTimers = new Set();

/* Lightweight documentElement-only attribute observer (NEVER observes document.body!) */
var themeObserver = null;
var liveModelMgr = null;
var isMutatingBadge = false;
function getLiveOrch(b) {
  return orchLiveBadge && orchLiveBadge.resolveLiveOrchBadge(b, { doc: doc, root: root, catalog: catalog, hostBridge: hostBridge, slotByZ: SLOT_BY_Z });
}

var docListeners = [];
var rootListeners = [];

function onDoc(type, fn, capture) {
  if (!doc || typeof doc.addEventListener !== 'function') return;
  doc.addEventListener(type, fn, Boolean(capture));
  docListeners.push([type, fn, Boolean(capture)]);
}

function onRoot(type, fn, capture) {
  if (!root || typeof root.addEventListener !== 'function') return;
  root.addEventListener(type, fn, Boolean(capture));
  rootListeners.push([type, fn, Boolean(capture)]);
}

function removeAllListeners() {
  if (doc && typeof doc.removeEventListener === 'function') {
    for (var i = 0; i < docListeners.length; i += 1) {
      doc.removeEventListener(docListeners[i][0], docListeners[i][1], docListeners[i][2]);
    }
  }
  docListeners.length = 0;
  if (root && typeof root.removeEventListener === 'function') {
    for (var j = 0; j < rootListeners.length; j += 1) {
      root.removeEventListener(rootListeners[j][0], rootListeners[j][1], rootListeners[j][2]);
    }
  }
  rootListeners.length = 0;
}

function scheduleTrackedTimer(fn, delayMs) {
  var tid = setTimer(function () {
    pendingTimers.delete(tid);
    fn();
  }, delayMs);
  pendingTimers.add(tid);
  return tid;
}

function cancelBlindDwellTimer() {
  if (blindDwellTimer) {
    clearTimer(blindDwellTimer);
    pendingTimers.delete(blindDwellTimer);
    blindDwellTimer = 0;
  }
}

function cancelBlindFlashTimer() {
  if (blindFlashTimer) {
    clearTimer(blindFlashTimer);
    pendingTimers.delete(blindFlashTimer);
    blindFlashTimer = 0;
  }
  blindFlashZ = null;
}

function stopOrbitFollowSync() {
  if (orbitSyncRafId && cancelRaf) cancelRaf(orbitSyncRafId);
  orbitSyncRafId = 0;
}

function cancelPendingPointerMoveRaf() {
  if (pointerMoveRafId && cancelRaf) cancelRaf(pointerMoveRafId);
  pointerMoveRafId = 0;
  pendingPointerMove = null;
}

function clearBadgeTimer() {
  if (badgeSyncTimer) {
    clearTimer(badgeSyncTimer);
    badgeSyncTimer = 0;
  }
}

function clearSessionSyncTimer() {
  if (sessionSyncTimer) {
    clearTimer(sessionSyncTimer);
    sessionSyncTimer = 0;
  }
}

function clearSessionSyncFollowupTimer() {
  if (sessionSyncFollowupTimer) {
    clearTimer(sessionSyncFollowupTimer);
    sessionSyncFollowupTimer = 0;
  }
}

function clearOpenLockGuardTimer() {
  if (openLockGuardTimer) {
    if (clearIntervalFn) {
      try { clearIntervalFn(openLockGuardTimer); } catch (e) {}
    }
    openLockGuardTimer = 0;
  }
}

function clrDrawerTrans() {
  if (drawerTransTmr) { clearTimer(drawerTransTmr); pendingTimers.delete(drawerTransTmr); drawerTransTmr = 0; }
  drawerTrans = false; drawerLockW = 0;
  if (canvasEl) setStyleVar(canvasEl, 'height', null);
}
function lockDrawerTransCanvasH() {
  var cur = cachedStageBounds.valid ? cachedStageBounds.height : 0, th = cur >= drawerEstStageH * 0.85 ? cur : drawerEstStageH;
  if (canvasEl && th > 60) setStyleVar(canvasEl, 'height', Math.round(th) + 'px');
  return th;
}
function endDrawerTrans() {
  var was = drawerTrans; clrDrawerTrans();
  if (!was || !overlayEl || isDestroyed || isConfirmClosing || isDrawerClosing) return;
  if (dockResizeRafId && cancelRaf) cancelRaf(dockResizeRafId);
  dockResizeRafId = 0; lastBoundsSyncMs = readClockMs();
  refreshCachedLayoutRects(true);
  resizeCanvasToStage(!syncDockCompactState(), true);
  if (!isOrbitDragging) syncHitLayerRects(true);
  syncSceneAndDom(true);
}
function clearTransientAsync() {
  if (openRafId && cancelRaf) cancelRaf(openRafId);
  if (modeLayoutRafId && cancelRaf) cancelRaf(modeLayoutRafId);
  if (dockResizeRafId && cancelRaf) cancelRaf(dockResizeRafId);
  openRafId = 0; modeLayoutRafId = 0; dockResizeRafId = 0;
  drawerTrans = false; drawerTransTmr = 0; drawerLockW = 0;
  if (canvasEl) setStyleVar(canvasEl, 'height', null);
  stopOrbitFollowSync(); cancelPendingPointerMoveRaf();
  clearSessionSyncTimer(); clearSessionSyncFollowupTimer(); clearOpenLockGuardTimer();
  blindDwellTimer = 0; blindFlashTimer = 0; blindFlashZ = null; extNearRendererActive = false;
  confirmCloseTimer = 0; drawerClosingTimer = 0; isConfirmClosing = false; isDrawerClosing = false;
  confirmSlamZ = null; confirmSlamAuxIndex = null; lockedShakeAuxIndex = null;
  isOrbitDragging = false; gestureState = null; pendingServoOrbit = null; dragEffortProgress = null; suppressPostDragClickUntil = 0;
  pendingTimers.forEach(function (tid) { clearTimer(tid); }); pendingTimers.clear();
}

function clearStandbyTimer() { if (standbyDisposeTimer) { clearTimer(standbyDisposeTimer); standbyDisposeTimer = 0; } }
function disposeStandbyRenderer(releaseHeavy) {
  clearStandbyTimer();
  if (standbyRenderer) {
    if (releaseHeavy) {
      try { if (typeof standbyRenderer.releaseCaches === 'function') standbyRenderer.releaseCaches(); } catch (e) {}
      try { if (standbyRenderer.oledPainter && typeof standbyRenderer.oledPainter.releaseCaches === 'function') standbyRenderer.oledPainter.releaseCaches(); } catch (e2) {}
    }
    try { if (typeof standbyRenderer.dispose === 'function') standbyRenderer.dispose(); } catch (e3) {}
    standbyRenderer = null;
  }
  if (!overlayEl) cachedShell = null;
}
function scheduleStandbyReclaim(delayMs) {
  clearStandbyTimer();
  if (!standbyRenderer || isDestroyed || currentMode === 'off') return;
  standbyDisposeTimer = setTimer(function () { standbyDisposeTimer = 0; disposeStandbyRenderer(false); }, Math.max(0, Number(delayMs) || STANDBY_RECLAIM_MS));
}
function releaseAllHeavyCaches(preserveStandbyShell) {
  if (!preserveStandbyShell) { disposeStandbyRenderer(false); cachedShell = null; }
  cachedHostTelemetry = null;
  if (activeRenderer) {
    if (typeof activeRenderer.releaseCaches === 'function') {
      try { activeRenderer.releaseCaches(); } catch (e) {}
    }
    if (activeRenderer.oledPainter && typeof activeRenderer.oledPainter.releaseCaches === 'function') {
      try { activeRenderer.oledPainter.releaseCaches(); } catch (e2) {}
    }
  }
  var oledMod = resolveOledScreenModule(root);
  if (oledMod) {
    if (typeof oledMod.releaseCaches === 'function') {
      try { oledMod.releaseCaches(root); } catch (e3) {}
    }
    if (typeof oledMod.evictIdleOledWallpapers === 'function') {
      try { oledMod.evictIdleOledWallpapers(root); } catch (e4) {}
    }
  }
  var grainMod = resolveGrainAssets(root);
  if (grainMod && typeof grainMod.evictGrainTextures === 'function') {
    try { grainMod.evictGrainTextures(); } catch (e5) {}
  }
  var kbMod = resolveKeyboard3DFactory(root);
  if (kbMod && typeof kbMod.evictLegendAtlasCache === 'function') {
    try { kbMod.evictLegendAtlasCache(); } catch (eKb) {}
  }
  if (audioEngine && typeof audioEngine.dispose === 'function') {
    try { audioEngine.dispose(); } catch (e6) {}
  }
}
