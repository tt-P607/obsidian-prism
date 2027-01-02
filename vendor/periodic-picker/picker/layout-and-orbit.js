/* ── Zero-Reflow Geometry Cache & Dock Compact Tier ────────────────── */

function readBoxRect(el, minW, minH, dw, dh) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return null;
  var r = el.getBoundingClientRect();
  return r && r.width > minW && r.height > minH ? { left: Number(r.left) || 0, top: Number(r.top) || 0, width: Number(r.width) || dw, height: Number(r.height) || dh } : null;
}
function isFn(v) { return typeof v === 'function'; }
function commitStageRect(r, drFb) {
  if (r && r.width > 80 && (r.height > 60 || drFb)) {
    cachedStageBounds = { left: Number(r.left) || 0, top: Number(r.top) || 0, width: Number(r.width), height: r.height > 60 ? Number(r.height) : drawerEstStageH, valid: true };
    if (activeRenderer && isFn(activeRenderer.syncCanvasBounds)) activeRenderer.syncCanvasBounds(cachedStageBounds);
    return true;
  }
  return (cachedStageBounds.valid = false);
}
function refreshCachedLayoutRects(force) {
  if (!overlayEl) return;
  var nowMs = readClockMs();
  var sFn = stageEl && isFn(stageEl.getBoundingClientRect) ? stageEl.getBoundingClientRect : null;
  var oFn = isFn(overlayEl.getBoundingClientRect) ? overlayEl.getBoundingClientRect : null;
  if (!force && cachedStageBounds.valid && rCache.el === overlayEl && lastStageRectFn === sFn && rCache.fn === oFn && rCache.m === stageMode && rCache.t > 0 && nowMs >= rCache.t && nowMs - rCache.t <= 16) return;
  try {
    if (oFn) {
      var or = overlayEl.getBoundingClientRect();
      if (or && or.width > 160) cachedOverlayWidth = Number(or.width) || 0;
    }
    var dr = readBoxRect(spatialDockEl || stageEl || overlayEl, 40, 40, 1280, 340);
    if (dr) { cachedDockBounds = dr; if (cachedOverlayWidth <= 160 && dr.width > 160) cachedOverlayWidth = dr.width; }
    if (cachedOverlayWidth <= 160 && overlayEl.parentElement) {
      var pw = Number(overlayEl.parentElement.clientWidth) || 0;
      if (pw > 160) cachedOverlayWidth = pw;
      else if (isFn(overlayEl.parentElement.getBoundingClientRect)) {
        var pr = overlayEl.parentElement.getBoundingClientRect();
        if (pr && pr.width > 160) cachedOverlayWidth = Number(pr.width) || 0;
      }
    }
    var hostBox = overlayEl.parentElement;
    var composerBox = (hostBox && isFn(hostBox.querySelector) && hostBox.querySelector('[data-testid="agent-input-box"]')) ||
      (doc && isFn(doc.querySelector) ? doc.querySelector('[data-testid="agent-input-box"]') : null);
    var compR = composerBox && isFn(composerBox.getBoundingClientRect) ? composerBox.getBoundingClientRect() : null;
    cachedComposerHeight = compR && compR.height > 28 ? Number(compR.height) : 0;
    var cr = bentoRefs ? readBoxRect(bentoRefs.grid, 20, 20, 300, 316) : null;
    if (cr) cachedCardBounds = cr;
    var rr = bentoRefs ? readBoxRect(bentoRefs.rightWing, 20, 20, 246, 316) : null;
    if (rr) cachedRightCardBounds = rr;
    if (sFn) {
      lastStageRectFn = sFn;
      commitStageRect(stageEl.getBoundingClientRect(), stageMode === 'drawer');
    }
    rCache.t = nowMs; rCache.el = overlayEl; rCache.fn = oFn; rCache.m = stageMode;
  } catch (e) {}
}

/* Strictly zero getBoundingClientRect() calls — reads cached measurements only! */
function syncDockCompactState() {
  if (!overlayEl) return false;
  var sa = function (k, v) { overlayEl.setAttribute(k, v); };
  if (stageMode !== 'drawer') {
    if (lastDockCompactSig === 'fullscreen') return false;
    lastDockCompactSig = 'fullscreen';
    sa('data-dock-tier', 'wide'); sa('data-dock-compact', '0'); sa('data-spec-compact', '0'); sa('data-source-short', '0'); sa('data-compact-expanded', '0');
    overlayEl.removeAttribute('data-short-viewport');
    setStyleVar(overlayEl, '--ag-pp-short-dock-h', null);
    return true;
  }
  var winH = Number(root && root.innerHeight) || 800;
  var isShortVp = winH > 0 && winH < SHORT_VIEWPORT_HEIGHT_PX;
  var clampedShortH = 0;
  if (isShortVp) {
    var availShortH = winH - 180;
    if (cachedComposerHeight > 28 && cachedComposerHeight < winH * 0.7) {
      availShortH = Math.min(availShortH, winH - cachedComposerHeight - 84);
    }
    var minShortH = winH < 420 ? 172 : 196;
    clampedShortH = Math.max(minShortH, Math.min(268, Math.round(availShortH)));
  }

  var measuredW = cachedOverlayWidth > 160 ? cachedOverlayWidth : cachedDockBounds.width;
  if (measuredW <= 160 && root && Number(root.innerWidth) > 160) measuredW = Number(root.innerWidth);
  if (measuredW <= 160) measuredW = 1280;

  var tier = measuredW >= DOCK_WIDE_BREAKPOINT_PX ? 'wide' : measuredW >= DOCK_MEDIUM_BREAKPOINT_PX ? 'medium' : 'narrow';
  var isCompact = tier !== 'wide';
  var isSpecCompact = tier === 'medium' || (tier === 'wide' && measuredW < 1300);
  var useShortSource = tier !== 'wide' || measuredW < 1260;
  if (tier !== 'narrow' && compactExpanded) compactExpanded = false;
  var compExpFlag = tier === 'narrow' && compactExpanded ? '1' : '0';
  var clm = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  drawerEstStageH = Math.max(120, Math.round(Math.min(Math.max(120, winH - 176), isShortVp ? clampedShortH : tier === 'medium' ? clm(winH * 0.43, 368, 422) : clm(winH * 0.38, 336, 392)) - (isShortVp ? 13 : tier === 'medium' ? 64 : tier === 'narrow' ? 59 : 22)));
  drawerEstStageW = Math.max(160, Math.round(tier === 'wide' ? measuredW - clm(measuredW * 0.248, 284, 338) - clm(measuredW * 0.192, 218, 268) - (isShortVp ? 36 : 52) : tier === 'medium' ? measuredW - clm(measuredW * 0.275, 278, 328) - (isShortVp ? 28 : 34) : measuredW - 20));

  var nextSig = 'drawer|' + tier + '|' + (isCompact ? '1' : '0') + '|' + (isSpecCompact ? '1' : '0') + '|' + (useShortSource ? '1' : '0') + '|' + compExpFlag + '|' + (isShortVp ? clampedShortH : '0');
  if (lastDockCompactSig === nextSig) return false;
  lastDockCompactSig = nextSig;

  if (isShortVp) { sa('data-short-viewport', '1'); setStyleVar(overlayEl, '--ag-pp-short-dock-h', clampedShortH + 'px'); }
  else { overlayEl.removeAttribute('data-short-viewport'); setStyleVar(overlayEl, '--ag-pp-short-dock-h', null); }
  sa('data-dock-tier', tier); sa('data-dock-compact', isCompact ? '1' : '0'); sa('data-spec-compact', isSpecCompact ? '1' : '0'); sa('data-source-short', useShortSource ? '1' : '0'); sa('data-compact-expanded', compExpFlag);
  return true;
}

var lastBoundsSyncMs = 0;

function writeCardRim(el, was, near, a, x, y, now, tk, pfx) {
  if (!el) return was;
  if (near) {
    if (!was || now - rimP[tk] >= 16) {
      rimP[tk] = now;
      setStyleVar(el, '--ag-pp-' + pfx + '-rim-alpha', a.toFixed(3));
      setStyleVar(el, '--ag-pp-' + pfx + '-px', Math.round(x) + 'px');
      setStyleVar(el, '--ag-pp-' + pfx + '-py', Math.round(y) + 'px');
    }
    return true;
  }
  if (was) {
    rimP[tk] = 0;
    setStyleVar(el, '--ag-pp-' + pfx + '-rim-alpha', '0');
    setStyleVar(el, '--ag-pp-' + pfx + '-px', '-999px');
    setStyleVar(el, '--ag-pp-' + pfx + '-py', '-999px');
  }
  return false;
}
function clearCardRimGlows() {
  rimCardWasActive = writeCardRim(bentoRefs && bentoRefs.specCardRim, rimCardWasActive, false, 0, 0, 0, 0, 'cT', 'card');
  rimRightWasActive = writeCardRim(bentoRefs && bentoRefs.telePodRim, rimRightWasActive, false, 0, 0, 0, 0, 'rT', 'right');
}
function clearLocalRimGlow() {
  if (!overlayEl) return;
  rimP.x = NaN; rimP.y = NaN; rimP.d = Infinity;
  if (rimGlowWasActive) { rimGlowWasActive = false; overlayEl.setAttribute('data-pointer-near', '0'); }
  if (rimDockWasActive && dockTopRimEl) {
    rimDockWasActive = false;
    setStyleVar(dockTopRimEl, '--ag-pp-dock-rim-alpha', '0');
    setStyleVar(dockTopRimEl, '--ag-pp-px', '-999px');
  }
  clearCardRimGlows();
}
function updateDynamicPrismCssVars(clientX, clientY, inOv) {
  if (!overlayEl) return { nearAny: false, extDockDist: Infinity };
  if (isOrbitDragging || (gestureState && (gestureState.isOrbitDragging || gestureState.scrubbing))) {
    if (rimCardWasActive || rimRightWasActive) clearCardRimGlows();
    return { nearAny: false, extDockDist: Infinity };
  }
  var cx = Number(clientX) || 0, cy = Number(clientY) || 0;
  if (Number.isFinite(rimP.x)) {
    var rdx = cx - rimP.x, rdy = cy - rimP.y;
    if (rdx * rdx + rdy * rdy < 4) return { nearAny: rimGlowWasActive, extDockDist: rimP.d };
  }
  var b = cachedDockBounds, cb = cachedCardBounds, rb = cachedRightCardBounds;
  var lx = cx - b.left, ly = cy - b.top, cardX = cx - cb.left, cardY = cy - cb.top, rx = cx - rb.left, ry = cy - rb.top;
  var dxD = Math.max(0, -lx, lx - b.width), extDockDist = Math.hypot(dxD, Math.max(0, -ly, ly - b.height));
  rimP.x = cx; rimP.y = cy; rimP.d = extDockDist;
  var dockA = smoothRimWeight(Math.hypot(dxD, ly < 0 ? -ly : ly * 0.78), EXT_RIM_PROXIMITY_PX);
  var cD = Math.hypot(Math.max(0, -cardX, cardX - cb.width), Math.max(0, -cardY, cardY - cb.height));
  var rD = Math.hypot(Math.max(0, -rx, rx - rb.width), Math.max(0, -ry, ry - rb.height));
  var cardA = (inOv !== true || cD <= 6) ? smoothRimWeight(cD, EXT_RIM_PROXIMITY_PX) : 0;
  var rightA = (inOv !== true || rD <= 6) ? smoothRimWeight(rD, EXT_RIM_PROXIMITY_PX) : 0;
  var dNear = dockA > 0.008, cNear = cardA > 0.008, rNear = rightA > 0.008, nearAny = dNear || cNear || rNear;
  if (!nearAny) { if (rimGlowWasActive) clearLocalRimGlow(); return { nearAny: false, extDockDist: extDockDist }; }
  if (!rimGlowWasActive) { rimGlowWasActive = true; overlayEl.setAttribute('data-pointer-near', '1'); }
  var now = readClockMs();
  if (dockTopRimEl) {
    if (dNear) { rimDockWasActive = true; setStyleVar(dockTopRimEl, '--ag-pp-dock-rim-alpha', dockA.toFixed(3)); setStyleVar(dockTopRimEl, '--ag-pp-px', Math.round(lx) + 'px'); }
    else if (rimDockWasActive) { rimDockWasActive = false; setStyleVar(dockTopRimEl, '--ag-pp-dock-rim-alpha', '0'); setStyleVar(dockTopRimEl, '--ag-pp-px', '-999px'); }
  }
  rimCardWasActive = writeCardRim(bentoRefs && bentoRefs.specCardRim, rimCardWasActive, cNear, cardA, cardX, cardY, now, 'cT', 'card');
  rimRightWasActive = writeCardRim(bentoRefs && bentoRefs.telePodRim, rimRightWasActive, rNear, rightA, rx, ry, now, 'rT', 'right');
  return { nearAny: nearAny, extDockDist: extDockDist };
}

/* ── Orbit Parallax, Hit Layer & Effort Slider Geometry ────────────── */

function getChassisOrbitSafe() {
  if (activeRenderer && typeof activeRenderer.getChassisOrbit === 'function') {
    try {
      var o = activeRenderer.getChassisOrbit();
      if (o && typeof o === 'object') {
        var p = Number(o.pitch) || 0;
        var y = Number(o.yaw) || 0;
        var rot = o.isRotated !== undefined ? Boolean(o.isRotated) : Math.hypot(p, y) > 0.008;
        if (!rot && pendingServoOrbit && Math.hypot(pendingServoOrbit.pitch, pendingServoOrbit.yaw) > 0.008) {
          return { pitch: pendingServoOrbit.pitch, yaw: pendingServoOrbit.yaw, isRotated: true };
        }
        return { pitch: p, yaw: y, isRotated: rot };
      }
    } catch (e) {}
  }
  return { pitch: 0, yaw: 0, isRotated: false };
}

function syncOrbitParallaxAndHud() {
  if (!overlayEl) return;
  var orbit = getChassisOrbitSafe();
  var reduced = bentoUi.isReducedMotion(doc, root);
  var nextShadowPx = (reduced ? 0 : orbit.yaw * 18).toFixed(2) + 'px';
  var nextShadowPy = (reduced ? 0 : orbit.pitch * 14).toFixed(2) + 'px';
  if (floorShadowEl && (nextShadowPx !== lastShadowPxStr || nextShadowPy !== lastShadowPyStr)) {
    lastShadowPxStr = nextShadowPx;
    lastShadowPyStr = nextShadowPy;
    setStyleVar(floorShadowEl, '--pp-shadow-px', nextShadowPx);
    setStyleVar(floorShadowEl, '--pp-shadow-py', nextShadowPy);
  }
  if (uiRefs && uiRefs.resetBtn) {
    var rotFlag = orbit.isRotated ? '1' : '0';
    if (uiRefs.lastRotatedFlag !== rotFlag) {
      uiRefs.lastRotatedFlag = rotFlag;
      uiRefs.resetBtn.setAttribute('data-rotated', rotFlag);
    }
  }
}

function startOrbitFollowSync() {
  if (!reqRaf || !overlayEl || isDestroyed || !activeRenderer || isHostPaused) return;
  if (orbitSyncRafId) return;
  var lastPitch = NaN;
  var lastYaw = NaN;
  var unchangedFrames = 0;
  var stepCount = 0;
  function tick() {
    orbitSyncRafId = 0;
    if (!overlayEl || isDestroyed || !activeRenderer || isHostPaused) return;
    if (typeof activeRenderer.getChassisOrbit === 'function') {
      try {
        var rawO = activeRenderer.getChassisOrbit();
        if (rawO && (Boolean(rawO.isRotated) || Math.hypot(Number(rawO.pitch) || 0, Number(rawO.yaw) || 0) > 0.008)) {
          pendingServoOrbit = null;
        }
      } catch (e) {}
    }
    var hasIdleApi = typeof activeRenderer.isIdle === 'function';
    var idleDone = hasIdleApi ? Boolean(activeRenderer.isIdle()) : false;
    if (idleDone && !isOrbitDragging) pendingServoOrbit = null;
    syncOrbitParallaxAndHud();
    var o = getChassisOrbitSafe();
    if (Math.abs(o.pitch - lastPitch) < 1e-5 && Math.abs(o.yaw - lastYaw) < 1e-5) {
      unchangedFrames += 1;
    } else {
      unchangedFrames = 0;
      lastPitch = o.pitch;
      lastYaw = o.yaw;
    }
    stepCount += 1;
    if (stepCount >= 240) {
      pendingServoOrbit = null;
      if (!isOrbitDragging) syncHitLayerRects();
      return;
    }
    if (hasIdleApi ? (idleDone && !isOrbitDragging) : (!isOrbitDragging && unchangedFrames >= 2)) {
      syncHitLayerRects();
      return;
    }
    orbitSyncRafId = reqRaf(tick);
  }
  orbitSyncRafId = reqRaf(tick);
}

function readStageBoundsZeroReflow() {
  if (stageEl && stageEl.getBoundingClientRect !== lastStageRectFn && isFn(stageEl.getBoundingClientRect)) {
    try {
      var sr = stageEl.getBoundingClientRect();
      lastStageRectFn = stageEl.getBoundingClientRect;
      if (sr && sr.width > 80 && sr.height > 60) commitStageRect(sr, false);
    } catch (e) {}
  }
  return cachedStageBounds;
}

function applyBoxRect(el, rect) {
  if (!el || !rect) return;
  var l = Math.round(rect.left);
  var t = Math.round(rect.top);
  var w = Math.max(1, Math.round(rect.width));
  var h = Math.max(1, Math.round(rect.height));
  var rKey = l + ',' + t + ',' + w + ',' + h;
  if (el._ppRectKey === rKey) return;
  el._ppRectKey = rKey;
  setStyleVar(el, 'left', l + 'px');
  setStyleVar(el, 'top', t + 'px');
  setStyleVar(el, 'width', w + 'px');
  setStyleVar(el, 'height', h + 'px');
}

function applyEffortBtnRects(projEfforts, stageW, stageH) {
  if (!uiRefs.effortButtons || !uiRefs.effortButtons.length) return;
  for (var ei = 0; ei < uiRefs.effortButtons.length; ei += 1) {
    var eb = uiRefs.effortButtons[ei], effCode = eb.getAttribute('data-ag-pp-effort'), matchedRect = null;
    if (projEfforts) for (var pe = 0; pe < projEfforts.length; pe += 1) { if (projEfforts[pe].effort === effCode) { matchedRect = projEfforts[pe]; break; } }
    applyBoxRect(eb, matchedRect || { left: stageW * 0.42 + ei * 58, top: stageH * 0.34, width: 52, height: 24 });
  }
}

function syncHitLayerRects(skipBoundsMeasure, hitOpts) {
  if (!overlayEl || !stageEl || !uiRefs || isOrbitDragging) return;
  syncOrbitParallaxAndHud();
  if (!skipBoundsMeasure) refreshCachedLayoutRects();
  var stageRect = readStageBoundsZeroReflow();
  var stageW = stageRect && stageRect.valid && stageRect.width > 80 ? stageRect.width : 1280;
  var stageH = stageRect && stageRect.valid && stageRect.height > 60 ? stageRect.height : 680;
  var isGl = overlayEl.getAttribute('data-gl-stage') === '1';
  var wantKeys = !isGl || Boolean(hitOpts && hitOpts.includeKeys === true);
  var proj = null;
  if (activeRenderer && typeof activeRenderer.getInteractiveProjectedRects === 'function') {
    try { proj = activeRenderer.getInteractiveProjectedRects(wantKeys ? undefined : { includeKeys: false }); } catch (e) { proj = null; }
  }
  if (wantKeys) {
    if (isGl) a11yKeysOk = true;
    var keyRectMap = new Map();
    if (proj && Array.isArray(proj.availableKeys)) {
      for (var i = 0; i < proj.availableKeys.length; i += 1) {
        var pk = proj.availableKeys[i];
        keyRectMap.set(pk.slotZ || pk.z, { left: pk.left, top: pk.top, width: pk.width, height: pk.height });
      }
    } else if (proj && Array.isArray(proj.keys)) {
      for (var k = 0; k < proj.keys.length; k += 1) {
        var item = proj.keys[k];
        if (item.available) keyRectMap.set(item.slotZ || item.z, { left: item.left, top: item.top, width: item.width, height: item.height });
      }
    } else {
      availableByZ.forEach(function (_, z) { var slot = SLOT_BY_Z.get(z); if (slot) keyRectMap.set(z, fallbackKeyRect(slot, stageW, stageH)); });
    }
    keyRectMap.forEach(function (rUpper, zUpper) {
      if (zUpper === selectedZ) return;
      var sUpper = SLOT_BY_Z.get(zUpper); if (!sUpper) return;
      keyRectMap.forEach(function (rLower, zLower) {
        if (zUpper === zLower || zLower === selectedZ) return;
        var sLower = SLOT_BY_Z.get(zLower);
        if (!sLower || sLower.col !== sUpper.col || sLower.row <= sUpper.row) return;
        if (rUpper.top + rUpper.height > rLower.top - 1) rUpper.height = Math.max(12, rLower.top - rUpper.top - 1);
      });
    });
    keyRectMap.forEach(function (rectVal, zKey) { var btn = keyNodesByZ.get(zKey); if (btn) applyBoxRect(btn, rectVal); });
    if (auxKeyNodes.length > 0) {
      var projAux = proj && Array.isArray(proj.auxKeys) ? proj.auxKeys : null;
      for (var ai = 0; ai < auxKeyNodes.length; ai += 1) {
        var ab = auxKeyNodes[ai], aSlot = auxSlots[ai];
        if (!ab || !aSlot || !aSlot.available) continue;
        var matchedAuxRect = null;
        if (projAux) for (var pa = 0; pa < projAux.length; pa += 1) { var cand = projAux[pa]; if (cand && (cand.auxIndex === ai || cand.slotIndex === ai)) { matchedAuxRect = cand; break; } }
        applyBoxRect(ab, matchedAuxRect || fallbackAuxKeyRect(ai, stageW, stageH));
      }
    }
  }
  applyEffortBtnRects(proj && Array.isArray(proj.efforts) ? proj.efforts : null, stageW, stageH);
}

function syncEffortButtonRectsOnly() {
  if (!overlayEl || !stageEl || !uiRefs || isOrbitDragging) return;
  var stageRect = readStageBoundsZeroReflow();
  applyEffortBtnRects(getProjectedEffortsSafe(), stageRect && stageRect.valid && stageRect.width > 80 ? stageRect.width : 1280, stageRect && stageRect.valid && stageRect.height > 60 ? stageRect.height : 680);
}

function resizeCanvasToStage(skipRectRefresh, deferRender, overrideH) {
  if (!stageEl || !canvasEl) return;
  if (!skipRectRefresh || !cachedStageBounds.valid) refreshCachedLayoutRects();
  var sBounds = readStageBoundsZeroReflow(), isDr = stageMode === 'drawer';
  var cssW = sBounds.valid ? sBounds.width : (isDr ? drawerEstStageW : 1280);
  var cssH = overrideH > 60 ? overrideH : (sBounds.valid ? sBounds.height : (isDr ? drawerEstStageH : 680));
  var bArg = (overrideH > 60 || (!sBounds.valid && isDr)) ? { left: sBounds.valid ? sBounds.left : 0, top: sBounds.valid ? sBounds.top : 0, width: cssW, height: cssH, valid: true } : (sBounds.valid ? sBounds : null);
  var dpr = Math.min(2, Math.max(1, Number(root && root.devicePixelRatio) || 1));
  if (activeRenderer && isFn(activeRenderer.resize)) {
    try { activeRenderer.resize(cssW, cssH, dpr, bArg, deferRender ? { deferRender: true } : undefined); } catch (e) {}
  }
}

function resolveStageLocalPoint(clientX, clientY) {
  var sRect = readStageBoundsZeroReflow();
  return { x: (Number(clientX) || 0) - (sRect.valid ? sRect.left : 0), y: (Number(clientY) || 0) - (sRect.valid ? sRect.top : 0) };
}

function getProjectedEffortsSafe() {
  if (!activeRenderer || typeof activeRenderer.getInteractiveProjectedRects !== 'function') return null;
  try {
    var proj = activeRenderer.getInteractiveProjectedRects({ includeKeys: false });
    if (proj && Array.isArray(proj.efforts) && proj.efforts.length > 0) return proj.efforts;
  } catch (e) {}
  return null;
}

function isPointInEffortSliderBand(clientX, clientY) {
  var efforts = getProjectedEffortsSafe();
  if (!efforts || efforts.length === 0) return false;
  var pt = resolveStageLocalPoint(clientX, clientY);
  var minL = Infinity;
  var minT = Infinity;
  var maxR = -Infinity;
  var maxB = -Infinity;
  for (var i = 0; i < efforts.length; i += 1) {
    var er = efforts[i];
    if (!er) continue;
    var l = Number(er.left) || 0;
    var t = Number(er.top) || 0;
    var r = l + Math.max(1, Number(er.width) || 0);
    var b = t + Math.max(1, Number(er.height) || 0);
    if (l < minL) minL = l;
    if (t < minT) minT = t;
    if (r > maxR) maxR = r;
    if (b > maxB) maxB = b;
  }
  return Number.isFinite(minL) && pt.x >= minL - 10 && pt.x <= maxR + 10 && pt.y >= minT - 7 && pt.y <= maxB + 7;
}

function isPointInAuxPadRegion(clientX, clientY) {
  if (!activeRenderer || typeof activeRenderer.getInteractiveProjectedRects !== 'function') return false;
  try {
    var proj = activeRenderer.getInteractiveProjectedRects();
    if (!proj || !Array.isArray(proj.auxKeys) || proj.auxKeys.length === 0) return false;
    var pt = resolveStageLocalPoint(clientX, clientY);
    var minL = Infinity;
    var minT = Infinity;
    var maxR = -Infinity;
    var maxB = -Infinity;
    for (var i = 0; i < proj.auxKeys.length; i += 1) {
      var ar = proj.auxKeys[i];
      if (!ar) continue;
      var l = Number(ar.left) || 0;
      var t = Number(ar.top) || 0;
      var r = l + Math.max(1, Number(ar.width) || 0);
      var b = t + Math.max(1, Number(ar.height) || 0);
      if (l < minL) minL = l;
      if (t < minT) minT = t;
      if (r > maxR) maxR = r;
      if (b > maxB) maxB = b;
    }
    return Number.isFinite(minL) && pt.x >= minL - 18 && pt.x <= maxR + 18 && pt.y >= minT - 18 && pt.y <= maxB + 18;
  } catch (e) {
    return false;
  }
}

function resolveEffortAlongSlider(clientX, clientY) {
  var directEffort = null;
  if (activeRenderer && typeof activeRenderer.pick === 'function') {
    try {
      var picked = activeRenderer.pick(Number(clientX) || 0, Number(clientY) || 0);
      if (picked && picked.kind === 'effort' && picked.effort) directEffort = picked.effort;
    } catch (e) {}
  }
  var efforts = getProjectedEffortsSafe();
  if (!efforts || efforts.length === 0) return { effort: directEffort, progress: null };
  var pt = resolveStageLocalPoint(clientX, clientY);
  var centers = [];
  for (var i = 0; i < efforts.length; i += 1) {
    var er = efforts[i];
    centers.push({
      effort: er.effort,
      cx: (Number(er.left) || 0) + (Number(er.width) || 0) * 0.5,
      cy: (Number(er.top) || 0) + (Number(er.height) || 0) * 0.5,
    });
  }
  if (centers.length === 1) return { effort: directEffort || centers[0].effort, progress: 1 };
  var vx = centers[centers.length - 1].cx - centers[0].cx;
  var vy = centers[centers.length - 1].cy - centers[0].cy;
  var lenSq = vx * vx + vy * vy;
  var progress =
    lenSq > 4 ? Math.max(0, Math.min(1, ((pt.x - centers[0].cx) * vx + (pt.y - centers[0].cy) * vy) / lenSq)) : 0;
  var bestEffort = centers[0].effort;
  var bestDist = Infinity;
  for (var j = 0; j < centers.length; j += 1) {
    var ti = j / (centers.length - 1);
    var dAxis = lenSq > 4 ? Math.abs(progress - ti) : Math.hypot(pt.x - centers[j].cx, pt.y - centers[j].cy);
    if (dAxis < bestDist) {
      bestDist = dAxis;
      bestEffort = centers[j].effort;
    }
  }
  return { effort: directEffort || bestEffort, progress: progress };
}

function getActiveEffortForElement(slotZ) {
  if (slotZ === null || !availableByZ.has(slotZ)) return '';
  if (selectedZ === slotZ && activeEffortByZ.has(slotZ)) return activeEffortByZ.get(slotZ) || '';
  var entry = availableByZ.get(slotZ);
  var defLvl = resolveLevelForElementWithMemory(entry, '');
  return defLvl ? defLvl.effort : '';
}

function resolveEffortLevelNorm(entry, chosenLvl, chosenIdx) {
  if (chosenLvl && EFFORT_NORM_MAP[chosenLvl.effort] !== undefined) return EFFORT_NORM_MAP[chosenLvl.effort];
  var count = entry && Array.isArray(entry.levels) ? entry.levels.length : 1;
  return count <= 1 ? 0.78 : Math.max(0.2, Math.min(1, 0.25 + (chosenIdx / (count - 1)) * 0.75));
}
