/* ============================================================================
 * 11. Canvas 2D 透视软光栅无损降级渲染（同步支持主/副双外设 3D 共轨投影与 90+6 键）
 * ============================================================================ */
function fillProjectedPoly(ctx, pts, fillStyle, strokeStyle, lineW) {
  for (var i = 0; i < pts.length; i++) {
    if (!pts[i]) return;
  }
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (var j = 1; j < pts.length; j++) {
    ctx.lineTo(pts[j][0], pts[j][1]);
  }
  ctx.closePath();
  if (fillStyle) {
    ctx.fillStyle = fillStyle;
    ctx.fill();
  }
  if (strokeStyle) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineW || 1;
    ctx.stroke();
  }
}

function renderCanvas2DFrame(palette, switchInfo) {
  if (!ctx2d || !canvas) return;
  var ctx = ctx2d;
  ctx.save();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  var s = dpr;

  var bLoop = sampleG2RectLoop(-CASE_HALF_W, CASE_Z_MIN, CASE_HALF_W, CASE_Z_MAX, CASE_CORNER_R, 6, 2.3);
  var botPoly = [];
  var topPoly = [];
  for (var li = 0; li < bLoop.length; li++) {
    botPoly.push(projectChassisPointToPx(bLoop[li].x, CASE_Y_BOT, bLoop[li].z, s));
    topPoly.push(projectChassisPointToPx(bLoop[li].x, CASE_Y_TOP, bLoop[li].z, s));
  }
  fillProjectedPoly(ctx, botPoly, palette.caseSide);
  fillProjectedPoly(ctx, topPoly, palette.caseBody, palette.caseChamfer, 1.4 * s);

  if (enableAuxPad) {
    var abLoop = sampleG2RectLoop(AUX_CASE_X_MIN, AUX_CASE_Z_MIN, AUX_CASE_X_MAX, AUX_CASE_Z_MAX, AUX_CASE_CORNER_R, 5, 2.3);
    var aBotPoly = [];
    var aTopPoly = [];
    for (var ali = 0; ali < abLoop.length; ali++) {
      aBotPoly.push(projectAuxChassisPointToPx(abLoop[ali].x, CASE_Y_BOT, abLoop[ali].z, s));
      aTopPoly.push(projectAuxChassisPointToPx(abLoop[ali].x, CASE_Y_TOP, abLoop[ali].z, s));
    }
    fillProjectedPoly(ctx, aBotPoly, palette.caseSide);
    fillProjectedPoly(ctx, aTopPoly, palette.caseBody, palette.caseChamfer, 1.3 * s);

    var ap0 = projectAuxChassisPointToPx(AUX_WELL_X_MIN, PLATE_Y, AUX_WELL_Z_MAX, s);
    var ap1 = projectAuxChassisPointToPx(AUX_WELL_X_MAX, PLATE_Y, AUX_WELL_Z_MAX, s);
    var ap2 = projectAuxChassisPointToPx(AUX_WELL_X_MAX, PLATE_Y, AUX_WELL_Z_MIN, s);
    var ap3 = projectAuxChassisPointToPx(AUX_WELL_X_MIN, PLATE_Y, AUX_WELL_Z_MIN, s);
    fillProjectedPoly(ctx, [ap0, ap1, ap2, ap3], palette.plate, palette.caseChamfer, 0.85 * s);
  }

  var p0 = projectChassisPointToPx(WELL_X_MIN, PLATE_Y, WELL_Z_MAX, s);
  var p1 = projectChassisPointToPx(WELL_X_MAX, PLATE_Y, WELL_Z_MAX, s);
  var p2 = projectChassisPointToPx(WELL_X_MAX, PLATE_Y, WELL_Z_MIN, s);
  var p3 = projectChassisPointToPx(WELL_X_MIN, PLATE_Y, WELL_Z_MIN, s);
  fillProjectedPoly(ctx, [p0, p1, p2, p3], palette.plate, palette.caseChamfer, 0.9 * s);

  /* Canvas2D 降级绘制左 1U 金属棱镜键与右 5U PVD 硬件控制铭牌舱 */
  var awY = CAP_Y_BASE + 0.58 - ctrlPressCur[0] * 0.10;
  var aw0 = projectChassisPointToPx(ARTISAN_WAVE_X - 0.36, awY, ROW1_Z + 0.36, s);
  var aw1 = projectChassisPointToPx(ARTISAN_WAVE_X + 0.36, awY, ROW1_Z + 0.36, s);
  var aw2 = projectChassisPointToPx(ARTISAN_WAVE_X + 0.36, awY, ROW1_Z - 0.36, s);
  var aw3 = projectChassisPointToPx(ARTISAN_WAVE_X - 0.36, awY, ROW1_Z - 0.36, s);
  fillProjectedPoly(ctx, [aw0, aw1, aw2, aw3], palette.artisanMetal || palette.caseChamfer, palette.artisanRim || palette.caseChamfer, 1.1 * s);

  var hd0 = projectChassisPointToPx(HW_DECK_X0, HW_DECK_Y_TOP, HW_DECK_Z1, s);
  var hd1 = projectChassisPointToPx(HW_DECK_X1, HW_DECK_Y_TOP, HW_DECK_Z1, s);
  var hd2 = projectChassisPointToPx(HW_DECK_X1, HW_DECK_Y_TOP, HW_DECK_Z0, s);
  var hd3 = projectChassisPointToPx(HW_DECK_X0, HW_DECK_Y_TOP, HW_DECK_Z0, s);
  fillProjectedPoly(ctx, [hd0, hd1, hd2, hd3], palette.hwDeckBody || palette.caseBody, palette.hwDeckRim || palette.caseChamfer, 1.0 * s);

  var ctrlCenters = [CTRL_RESET_X, CTRL_MUTE_X, CTRL_CLOSE_X];
  for (var c2i = 0; c2i < ctrlCenters.length; c2i++) {
    var cp2 = projectChassisPointToPx(ctrlCenters[c2i], HW_DECK_Y_TOP + 0.12, ROW1_Z, s);
    if (cp2) {
      ctx.beginPath();
      ctx.arc(cp2[0], cp2[1], 11 * s, 0, TWO_PI);
      ctx.fillStyle = palette.hwDeckPanel || palette.caseBody;
      ctx.fill();
      ctx.strokeStyle = palette.hwDeckRim || palette.caseChamfer;
      ctx.lineWidth = 1.1 * s;
      ctx.stroke();
    }
  }

  var dTL = projectChassisPointToPx(DECK_X_MIN, DECK_GLASS_Y, DECK_Z_MIN, s);
  var dTR = projectChassisPointToPx(DECK_X_MAX, DECK_GLASS_Y, DECK_Z_MIN, s);
  var dBR = projectChassisPointToPx(DECK_X_MAX, DECK_GLASS_Y, DECK_Z_MAX, s);
  var dBL = projectChassisPointToPx(DECK_X_MIN, DECK_GLASS_Y, DECK_Z_MAX, s);
  fillProjectedPoly(ctx, [dTL, dTR, dBR, dBL], palette.deckGlassBg, palette.deckLip, 1.2 * s);
  if (activeOledCanvas && dTL && dBR) {
    var dx = Math.min(dTL[0], dBL[0], dTR ? dTR[0] : Infinity, dBR[0]);
    var dy = Math.min(dTL[1], dTR ? dTR[1] : Infinity, dBL ? dBL[1] : Infinity, dBR[1]);
    var dw = Math.max(dTL[0], dTR ? dTR[0] : -Infinity, dBL ? dBL[0] : -Infinity, dBR[0]) - dx;
    var dh = Math.max(dTL[1], dTR ? dTR[1] : -Infinity, dBL ? dBL[1] : -Infinity, dBR[1]) - dy;
    if (dw > 4 && dh > 4) {
      ctx.drawImage(activeOledCanvas, dx, dy, dw, dh);
    }
  }

  if (switchInfo && switchInfo.lift > 0.04) {
    var sc = switchInfo.isAux
      ? projectAuxChassisPointToPx(switchInfo.x, PLATE_Y + 0.34, switchInfo.z, s)
      : projectChassisPointToPx(switchInfo.x, PLATE_Y + 0.34, switchInfo.z, s);
    if (sc) {
      ctx.strokeStyle = rgb01ToCss(switchInfo.ledRgb, 0.55);
      ctx.lineWidth = 1.6 * s;
      ctx.beginPath();
      ctx.arc(sc[0], sc[1], (11 + effortTierCur * 2.5) * s * switchInfo.lift, 0, TWO_PI);
      ctx.stroke();

      ctx.strokeStyle = rgb01ToCss(switchInfo.stemRgb);
      ctx.lineWidth = 2.8 * s;
      ctx.beginPath();
      ctx.moveTo(sc[0] - 6 * s, sc[1]); ctx.lineTo(sc[0] + 6 * s, sc[1]);
      ctx.moveTo(sc[0], sc[1] - 6 * s); ctx.lineTo(sc[0], sc[1] + 6 * s);
      ctx.stroke();
    }
  }

  var order = [];
  for (var ki = 0; ki < slotCount; ki++) order.push(ki);
  order.sort(function (a, b) {
    var la = keyLiftCur[a] > 0.1 ? 100 : slots[a].row;
    var lb = keyLiftCur[b] > 0.1 ? 100 : slots[b].row;
    return la - lb;
  });

  for (var oi = 0; oi < order.length; oi++) {
    var idx = order[oi];
    var sl = slots[idx];
    var zVal = sl.slotZ !== undefined ? sl.slotZ : sl.z;
    var availMix2 = clamp(slotAvailCur[idx], 0, 1);
    var isAvail = availMix2 > 0.5;
    var heroChroma = availMix2 > 0.001 ? resolveSlotHeroChroma(idx, zVal, sl.z) * availMix2 : 0.0;
    var kc = resolveBlendedKeyColors(idx, sl, palette, heroChroma);
    var lm = keyLocalMats[idx];

    var projCapPt = function (x, y, z) {
      var lp = transformPoint4(lm, x, y, z, 1.0);
      return projectChassisPointToPx(lp[0], lp[1], lp[2], s);
    };

    var cb0 = projCapPt(-CAP_BASE_HALF, 0, CAP_BASE_HALF);
    var cb1 = projCapPt(CAP_BASE_HALF, 0, CAP_BASE_HALF);
    var cb2 = projCapPt(CAP_BASE_HALF, 0, -CAP_BASE_HALF);
    var cb3 = projCapPt(-CAP_BASE_HALF, 0, -CAP_BASE_HALF);

    var ct0 = projCapPt(-CAP_TOP_HALF, CAP_HEIGHT, CAP_TOP_HALF);
    var ct1 = projCapPt(CAP_TOP_HALF, CAP_HEIGHT, CAP_TOP_HALF);
    var ct2 = projCapPt(CAP_TOP_HALF, CAP_HEIGHT, -CAP_TOP_HALF);
    var ct3 = projCapPt(-CAP_TOP_HALF, CAP_HEIGHT, -CAP_TOP_HALF);

    var sideRgb = shadeRgb(kc.capRgb || hexToRgb01(kc.cap), 0.74);
    fillProjectedPoly(ctx, [cb0, cb1, ct1, ct0], rgb01ToCss(sideRgb));
    fillProjectedPoly(ctx, [cb1, cb2, ct2, ct1], rgb01ToCss(shadeRgb(sideRgb, 0.88)));
    fillProjectedPoly(ctx, [cb3, cb0, ct0, ct3], rgb01ToCss(shadeRgb(sideRgb, 1.12)));
    fillProjectedPoly(ctx, [ct0, ct1, ct2, ct3], kc.cap);

    if (ct3 && ct1 && ct0 && ct2) {
      var centerX = (ct0[0] + ct1[0] + ct2[0] + ct3[0]) * 0.25;
      var centerY = (ct0[1] + ct1[1] + ct2[1] + ct3[1]) * 0.25;
      var capPxH = Math.max(14 * s, Math.hypot(ct0[0] - ct3[0], ct0[1] - ct3[1]));
      ctx.save();
      var baseStealthAlpha = palette.isLight ? 0.78 : 0.68;
      ctx.globalAlpha = mixScalar(Math.min(1.0, baseStealthAlpha + keyHoverCur[idx] * 0.22), 1.0, availMix2);
      ctx.fillStyle = kc.legend;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = (isAvail ? '600 ' : '500 ') + Math.max(6, Math.round(capPxH * (isAvail ? 0.19 : 0.15))) + 'px system-ui, sans-serif';
      ctx.fillText(String(sl.numLabel || sl.z || ''), ct3[0] + 3 * s, ct3[1] + 2 * s);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = (isAvail ? '700 ' : '500 ') + Math.max(9, Math.round(capPxH * (isAvail ? 0.44 : 0.35))) + 'px system-ui, sans-serif';
      ctx.fillText(sl.symbol, centerX, centerY + capPxH * 0.08);
      ctx.restore();
    }
  }

  if (enableAuxPad) {
    var aOrder = [0, 1, 2, 3, 4, 5];
    aOrder.sort(function (a, b) {
      var la = auxKeyLiftCur[a] > 0.1 ? 100 : auxSlotCoords[a].row;
      var lb = auxKeyLiftCur[b] > 0.1 ? 100 : auxSlotCoords[b].row;
      return la - lb;
    });
    for (var aoi = 0; aoi < aOrder.length; aoi++) {
      var aIdx = aOrder[aoi];
      var aSlot = state.auxModels[aIdx] || DEFAULT_AUX_MODELS[aIdx];
      var aAvMix2 = clamp(auxAvailCur[aIdx], 0, 1);
      var aAv = aAvMix2 > 0.5;
      var aHeroC = aAvMix2 > 0.001
        ? clamp(
            Math.max(
              auxKeyLiftCur[aIdx],
              aIdx === 0 ? orchLatchCur : 0,
              (state.selectedAuxIndex === aIdx && !(aIdx === 0 && state.orchLatched)) ? 1.0 : (aIdx === 0 ? 0.0 : 0.28)
            ) * aAvMix2,
            0,
            1
          )
        : 0.0;
      var akc2 = resolveAuxKeyColors(aSlot, aIdx, palette, aHeroC);
      var alm2 = auxKeyLocalMats[aIdx];

      var projAuxCapPt = function (x, y, z) {
        var lp2 = transformPoint4(alm2, x, y, z, 1.0);
        return projectAuxChassisPointToPx(lp2[0], lp2[1], lp2[2], s);
      };

      var acb0 = projAuxCapPt(-CAP_BASE_HALF, 0, CAP_BASE_HALF);
      var acb1 = projAuxCapPt(CAP_BASE_HALF, 0, CAP_BASE_HALF);
      var acb2 = projAuxCapPt(CAP_BASE_HALF, 0, -CAP_BASE_HALF);
      var acb3 = projAuxCapPt(-CAP_BASE_HALF, 0, -CAP_BASE_HALF);

      var act0 = projAuxCapPt(-CAP_TOP_HALF, CAP_HEIGHT, CAP_TOP_HALF);
      var act1 = projAuxCapPt(CAP_TOP_HALF, CAP_HEIGHT, CAP_TOP_HALF);
      var act2 = projAuxCapPt(CAP_TOP_HALF, CAP_HEIGHT, -CAP_TOP_HALF);
      var act3 = projAuxCapPt(-CAP_TOP_HALF, CAP_HEIGHT, -CAP_TOP_HALF);

      var aSideRgb = shadeRgb(akc2.capRgb || hexToRgb01(akc2.cap), 0.74);
      fillProjectedPoly(ctx, [acb0, acb1, act1, act0], rgb01ToCss(aSideRgb));
      fillProjectedPoly(ctx, [acb1, acb2, act2, act1], rgb01ToCss(shadeRgb(aSideRgb, 0.88)));
      fillProjectedPoly(ctx, [acb3, acb0, act0, act3], rgb01ToCss(shadeRgb(aSideRgb, 1.12)));
      fillProjectedPoly(ctx, [act0, act1, act2, act3], akc2.cap);

      if (act3 && act1 && act0 && act2) {
        var acx = (act0[0] + act1[0] + act2[0] + act3[0]) * 0.25;
        var acy = (act0[1] + act1[1] + act2[1] + act3[1]) * 0.25;
        var acapPxH = Math.max(14 * s, Math.hypot(act0[0] - act3[0], act0[1] - act3[1]));
        ctx.save();
        ctx.globalAlpha = aAv ? 1.0 : 0.65;
        ctx.fillStyle = akc2.legend;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = (aAv ? '700 ' : '500 ') + Math.max(8, Math.round(acapPxH * 0.34)) + 'px system-ui, sans-serif';
        ctx.fillText(String(aSlot.shortLabel || '—'), acx, acy + acapPxH * 0.06);
        ctx.restore();
      }
    }
  }

  ctx.restore();
}

function renderFrame() {
  if (disposed) return;
  if (rendererMode === 'webgl2' && (!gl || !glObjs || contextLost)) return;
  var palette = getPalette();
  var tp = state.themeProfile || {};
  var di = state.deckInfo;
  var accentHex = tp.primaryHex || '#5694BD';
  if (!tp.isMono) {
    if (di && di.isAuxModel && di.accentHex) {
      accentHex = di.accentHex;
    } else if (enableAuxPad && state.selectedAuxIndex !== null && state.selectedAuxIndex !== undefined) {
      var selAux = state.auxModels[state.selectedAuxIndex] || DEFAULT_AUX_MODELS[state.selectedAuxIndex];
      if (selAux && selAux.accentHex) accentHex = selAux.accentHex;
    } else {
      var activeElemZ = (di && di.isAvailable && di.z) ? Number(di.z) : state.selectedZ;
      if (activeElemZ && ARTISAN_BY_Z[activeElemZ]) {
        accentHex = ARTISAN_BY_Z[activeElemZ].cap;
      }
    }
  }
  syncOffscreenTextures(palette, accentHex);

  var switchInfo = resolveActiveSwitchInfo(palette);

  if (rendererMode === 'webgl2') {
    renderWebGL2Frame(palette, switchInfo);
  } else {
    activeShadowMapSize = resolveTargetShadowMapSize();
    renderCanvas2DFrame(palette, switchInfo);
  }
  hasInitialRender = true;
  perfStats.frameDraws++;
}

/* ============================================================================
 * 12. 自管 rAF 动画循环（动态高刷限帧 60/120/180/native + 失焦/隐藏真 0fps 休眠 + 残差 < IDLE_EPS 自动归零）
 * ============================================================================ */
function cancelAnimLoop() {
  if (rafId && root && typeof root.cancelAnimationFrame === 'function') {
    root.cancelAnimationFrame(rafId);
  }
  rafId = 0;
  lastFrameMs = 0;
  lastDrawAt = 0;
}

function onAnimFrame(now) {
  rafId = 0;
  if (disposed || contextLost) return;
  if (isEffectivelyPaused()) {
    pendingRenderWhilePaused = Boolean(pendingRenderWhilePaused || !idle);
    lastFrameMs = 0;
    lastDrawAt = 0;
    return;
  }
  var ts = typeof now === 'number' && Number.isFinite(now) ? now : readNowMs(root);
  var steadyZeroG = Boolean(zeroGRemainSec > 0 && onlyZeroGActive && isMagneticSpringAtRest());
  var minFrameGapMs = resolveMinFrameGapMs(resolveTargetFps(), steadyZeroG, isPerformanceMode());
  if (minFrameGapMs > 0 && lastDrawAt > 0 && ts >= lastDrawAt && (ts - lastDrawAt) < minFrameGapMs) {
    if (!idle || pendingRenderWhilePaused) {
      scheduleAnimLoop(pendingRenderWhilePaused);
    }
    return;
  }

  var dt = lastFrameMs > 0 && ts > lastFrameMs ? clamp((ts - lastFrameMs) / 1000, 0.001, 0.05) : 1 / 60;
  lastFrameMs = ts;
  lastDrawAt = ts;
  pendingRenderWhilePaused = false;

  advanceSprings(dt);
  renderFrame();

  if (!idle && !isEffectivelyPaused()) {
    scheduleAnimLoop(false);
  } else {
    lastFrameMs = 0;
    lastDrawAt = 0;
  }
}

function scheduleAnimLoop(allowSinglePendingFrame) {
  if (disposed || contextLost || isEffectivelyPaused()) return;
  if (idle && !allowSinglePendingFrame) return;
  if (!rafId && root && typeof root.requestAnimationFrame === 'function') {
    rafId = root.requestAnimationFrame(onAnimFrame);
  }
  if (onWakeFrame) {
    try {
      onWakeFrame();
    } catch (_e) {
      /* ignore external hook error */
    }
  }
}

function syncHostPauseState(wasPausedBefore) {
  if (disposed) return;
  var nowPaused = isEffectivelyPaused();
  if (oledPainter && typeof oledPainter.setPaused === 'function') {
    oledPainter.setPaused(nowPaused);
  }
  if (nowPaused) {
    if (!idle) {
      pendingRenderWhilePaused = true;
    }
    cancelAnimLoop();
    cancelAsyncOledCoalesce();
    return;
  }
  if (wasPausedBefore && (!idle || pendingRenderWhilePaused)) {
    if (isMotionReduced()) {
      pendingRenderWhilePaused = false;
      advanceSprings(0.016);
      renderFrame();
      cancelAnimLoop();
    } else if (root && typeof root.requestAnimationFrame === 'function') {
      scheduleAnimLoop(pendingRenderWhilePaused);
    } else {
      pendingRenderWhilePaused = false;
      advanceSprings(0.016);
      renderFrame();
    }
  }
}

function setPaused(paused) {
  if (disposed) return;
  var wasPaused = isEffectivelyPaused();
  explicitPaused = Boolean(paused);
  syncHostPauseState(wasPaused);
}

function onVisibilityChange() {
  if (disposed) return;
  syncHostPauseState(!isEffectivelyPaused());
}

function onHostRootAttrMutated() {
  if (disposed) return;
  if (oledPainter) {
    if (typeof oledPainter.setTargetFps === 'function' && explicitTargetFps === null) {
      oledPainter.setTargetFps(null);
    }
    if (typeof oledPainter.setMotionLevel === 'function' && explicitMotionLevel === null) {
      oledPainter.setMotionLevel(null);
    }
  }
  var desiredShSize = resolveTargetShadowMapSize();
  var shChanged = desiredShSize !== activeShadowMapSize;
  if (shChanged) {
    ensureShadowMapSize(desiredShSize);
  }
  var nowPaused = isEffectivelyPaused();
  if (oledPainter && typeof oledPainter.setPaused === 'function') {
    oledPainter.setPaused(nowPaused);
  }
  if (nowPaused) {
    if (!idle) pendingRenderWhilePaused = true;
    cancelAnimLoop();
    cancelAsyncOledCoalesce();
    return;
  }
  if (isMotionReduced()) {
    if (!idle || pendingRenderWhilePaused || shChanged) {
      pendingRenderWhilePaused = false;
      advanceSprings(0.016);
      renderFrame();
      cancelAnimLoop();
    }
    return;
  }
  if (!idle || pendingRenderWhilePaused || shChanged) {
    pendingRenderWhilePaused = true;
    if (root && typeof root.requestAnimationFrame === 'function') {
      scheduleAnimLoop(true);
    } else {
      pendingRenderWhilePaused = false;
      renderFrame();
    }
  }
}

if (doc && typeof doc.addEventListener === 'function') {
  try {
    doc.addEventListener('visibilitychange', onVisibilityChange, false);
    visibilityListenerBound = true;
  } catch (_visErr) {
    visibilityListenerBound = false;
  }
}
var MutObsCtor = (root && typeof root.MutationObserver === 'function')
  ? root.MutationObserver
  : (typeof MutationObserver === 'function' ? MutationObserver : null);
if (MutObsCtor && doc && doc.documentElement) {
  try {
    attrMutationObserver = new MutObsCtor(onHostRootAttrMutated);
    attrMutationObserver.observe(doc.documentElement, {
      attributes: true,
      attributeFilter: ['data-ag-cs-win-blur', 'data-ag-cs-target-fps', 'data-ag-cs-motion', 'data-ag-cs-perf-mode'],
    });
  } catch (_moErr) {
    attrMutationObserver = null;
  }
}

function wakeAndRenderSync() {
  if (disposed) return;
  if (isEffectivelyPaused()) {
    pendingRenderWhilePaused = true;
    cancelAnimLoop();
    return;
  }
  if (isMotionReduced()) {
    advanceSprings(0.016);
    renderFrame();
    cancelAnimLoop();
    return;
  }
  idle = false;
  onlyZeroGActive = false;
  recomputePointerTargets();
  updateTransforms();
  renderFrame();
  scheduleAnimLoop(false);
}

/**
 * 异步单次 rAF 唤醒：用于高频输入事件（pointermove 拖拽旋转 / 指针跟随），
 * 仅挂载单次 rAF 在下一垂直同步帧统一渲染，根除输入事件内同步 WebGL 重绘卡顿。
 */
function requestWake() {
  if (disposed) return;
  if (isEffectivelyPaused()) {
    pendingRenderWhilePaused = true;
    cancelAnimLoop();
    return;
  }
  if (isMotionReduced()) {
    advanceSprings(0.016);
    renderFrame();
    cancelAnimLoop();
    return;
  }
  idle = false;
  scheduleAnimLoop(false);
}
