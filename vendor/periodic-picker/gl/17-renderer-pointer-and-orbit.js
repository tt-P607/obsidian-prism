function updatePrismFocusPosition() {
  var rotMag = Math.hypot(orbitPitchCur, orbitYawCur);
  var orbitRimWeight = smootherstepScalar(0.008, 0.24, rotMag) * 0.85;
  var hasClientRay = pointerMode === 'client' && lastClientInside && Number.isFinite(lastClientX) && Number.isFinite(lastClientY);

  if (hasClientRay) {
    var rect = readCanvasCssRect(false);
    var rw = rect.width > 1 ? rect.width : cssWidth;
    var rh = rect.height > 1 ? rect.height : cssHeight;
    var lx = lastClientX - rect.left;
    var ly = lastClientY - rect.top;
    var ndcX = (lx / rw) * 2.0 - 1.0;
    var ndcY = 1.0 - (ly / rh) * 2.0;

    var nearW = transformPoint4(invViewProjMat, ndcX, ndcY, -1.0, 1.0, _tmpVec4A);
    var farW = transformPoint4(invViewProjMat, ndcX, ndcY, 1.0, 1.0, _tmpVec4B);
    if (Math.abs(nearW[3]) > 1e-7 && Math.abs(farW[3]) > 1e-7) {
      var oxW = nearW[0] / nearW[3], oyW = nearW[1] / nearW[3], ozW = nearW[2] / nearW[3];
      var fxW = farW[0] / farW[3], fyW = farW[1] / farW[3], fzW = farW[2] / farW[3];
      var dxW = fxW - oxW, dyW = fyW - oyW, dzW = fzW - ozW;
      var lenW = Math.hypot(dxW, dyW, dzW) || 1;
      dxW /= lenW; dyW /= lenW; dzW /= lenW;

      var oCh = transformPoint4(invChassisMat, oxW, oyW, ozW, 1.0, _tmpVec4C);
      var dCh = transformDir3(invChassisMat, dxW, dyW, dzW, _tmpDir3A);
      var targetPlaneY = orbitPitchCur < -0.22 ? -0.35 : CASE_Y_TOP;
      if (Math.abs(dCh[1]) > 1e-4) {
        var tHit = (targetPlaneY - oCh[1]) / dCh[1];
        if (tHit > 0) {
          var hx = clamp(oCh[0] + dCh[0] * tHit, -12.8, 15.8);
          var hz = clamp(oCh[2] + dCh[2] * tHit, -6.5, 7.5);
          var mainD = Math.max(0.0, sdRoundedBox2D(hx, hz - 0.38, CASE_HALF_W, (CASE_Z_MAX - CASE_Z_MIN) * 0.5, CASE_CORNER_R));
          var boxD = mainD;
          if (enableAuxPad) {
            var auxD = Math.max(
              0.0,
              sdRoundedBox2D(
                hx - AUX_CENTER_X,
                hz - (AUX_CASE_Z_MIN + AUX_CASE_Z_MAX) * 0.5,
                (AUX_CASE_X_MAX - AUX_CASE_X_MIN) * 0.5,
                (AUX_CASE_Z_MAX - AUX_CASE_Z_MIN) * 0.5,
                AUX_CASE_CORNER_R
              )
            );
            boxD = Math.min(mainD, auxD);
          }
          var ptrWeight = Math.exp(-boxD * boxD * 0.32);
          prismFocusVec[0] = hx;
          prismFocusVec[1] = targetPlaneY;
          prismFocusVec[2] = hz;
          prismFocusVec[3] = clamp(Math.max(ptrWeight, orbitRimWeight), 0.0, 1.0);
          return;
        }
      }
    }
  }

  if (pointerMode === 'norm' && nearTrackingActive) {
    var focusMidX = enableAuxPad ? 1.56 : 0.0;
    var focusSpanX = enableAuxPad ? 11.34 : CASE_HALF_W;
    prismFocusVec[0] = clamp(focusMidX + pointerTargetX * focusSpanX, -CASE_HALF_W, enableAuxPad ? AUX_CASE_X_MAX : CASE_HALF_W);
    prismFocusVec[1] = CASE_Y_TOP;
    prismFocusVec[2] = clamp(pointerTargetY * 4.0 + 0.38, CASE_Z_MIN, CASE_Z_MAX);
    prismFocusVec[3] = 0.88;
    return;
  }

  if (orbitRimWeight > 0.01) {
    var orbBaseX = enableAuxPad ? 1.56 : 0.0;
    prismFocusVec[0] = orbBaseX + Math.sin(orbitYawCur * 1.35) * (CASE_HALF_W * 0.78);
    prismFocusVec[1] = orbitPitchCur < -0.15 ? -0.52 : CASE_Y_TOP * 0.5;
    prismFocusVec[2] = 0.38 - Math.sin(orbitPitchCur * 1.4) * 3.4;
    prismFocusVec[3] = orbitRimWeight;
    return;
  }

  prismFocusVec[3] = 0.0;
}

/**
 * 局部近场方位解算（同时支持主盘 selectedZ 浮空键与右侧 2×3 副盘 selectedAuxIndex 浮空键！）
 */
function recomputePointerTargets() {
  if (isConfirmSlamActiveGlobal()) {
    nearTrackingActive = false;
    tgtLiftPitch = 0;
    tgtLiftRoll = 0;
    tgtLiftYaw = 0;
    tgtLiftMagX = 0;
    tgtLiftMagZ = 0;
    return;
  }

  if (pointerMode === 'client') {
    var hasMainSel = state.selectedZ !== null && state.selectedZ !== undefined;
    var hasAuxSel = enableAuxPad && state.selectedAuxIndex !== null && state.selectedAuxIndex !== undefined;
    if (
      !lastClientInside ||
      !Number.isFinite(lastClientX) ||
      !Number.isFinite(lastClientY) ||
      (!hasMainSel && !hasAuxSel)
    ) {
      nearTrackingActive = false;
      lastNearDistPx = Infinity;
      tgtLiftPitch = 0;
      tgtLiftRoll = 0;
      tgtLiftYaw = 0;
      tgtLiftMagX = 0;
      tgtLiftMagZ = 0;
      return;
    }

    var coord = null;
    var useAuxProj = false;
    var curOrbYaw = orbitYawCur;
    if (hasAuxSel && !hasMainSel) {
      var aIdx = clamp(Math.round(Number(state.selectedAuxIndex)), 0, AUX_SLOT_COUNT - 1);
      coord = auxSlotCoords[aIdx];
      useAuxProj = true;
      curOrbYaw = auxOrbitYawCur;
    } else {
      var sIdx = slotIndexByZ.get(state.selectedZ);
      if (sIdx !== undefined) {
        coord = slotCoords[sIdx];
      }
    }

    if (!coord) {
      nearTrackingActive = false;
      lastNearDistPx = Infinity;
      tgtLiftPitch = 0;
      tgtLiftRoll = 0;
      tgtLiftYaw = 0;
      tgtLiftMagX = 0;
      tgtLiftMagZ = 0;
      return;
    }

    var rect = readCanvasCssRect(false);
    var rw = rect.width > 1 ? rect.width : cssWidth;
    var rh = rect.height > 1 ? rect.height : cssHeight;
    var scaleX = rw / Math.max(1, cssWidth);
    var scaleY = rh / Math.max(1, cssHeight);

    var capMidY = CAP_Y_BASE + coord.rowYBias + effortLiftHeightCur + CAP_HEIGHT * 0.48;
    var pCenter = useAuxProj
      ? projectAuxChassisPointToPx(coord.x, capMidY, coord.z, 1.0)
      : projectChassisPointToPx(coord.x, capMidY, coord.z, 1.0);
    var pRight = useAuxProj
      ? projectAuxChassisPointToPx(coord.x + KEY_PITCH, capMidY, coord.z, 1.0)
      : projectChassisPointToPx(coord.x + KEY_PITCH, capMidY, coord.z, 1.0);
    if (!pCenter) {
      nearTrackingActive = false;
      lastNearDistPx = Infinity;
      tgtLiftPitch = 0;
      tgtLiftRoll = 0;
      tgtLiftYaw = 0;
      tgtLiftMagX = 0;
      tgtLiftMagZ = 0;
      return;
    }

    var capCx = rect.left + pCenter[0] * scaleX;
    var capCy = rect.top + pCenter[1] * scaleY;
    var keyW = pRight
      ? Math.hypot((pRight[0] - pCenter[0]) * scaleX, (pRight[1] - pCenter[1]) * scaleY)
      : (rw * 0.94) / 22.6;
    var radiusPx = clamp(keyW * 3.45, 150, 172);
    var dx = lastClientX - capCx;
    var dy = lastClientY - capCy;
    var distPx = Math.hypot(dx, dy);
    lastCapCx = capCx;
    lastCapCy = capCy;
    lastNearRadiusPx = radiusPx;
    lastNearDistPx = distPx;

    if (!(distPx <= radiusPx)) {
      nearTrackingActive = false;
      tgtLiftPitch = 0;
      tgtLiftRoll = 0;
      tgtLiftYaw = 0;
      tgtLiftMagX = 0;
      tgtLiftMagZ = 0;
      return;
    }

    nearTrackingActive = true;
    var w = smootherstepScalar(1.0, 0.12, distPx / radiusPx);
    var dirX = (dx / radiusPx) * w * NEAR_PEAK_NORM_GAIN;
    var dirY = (dy / radiusPx) * w * NEAR_PEAK_NORM_GAIN;
    var dirLen = Math.hypot(dirX, dirY);
    if (dirLen > 1.0) {
      dirX /= dirLen;
      dirY /= dirLen;
    }

    /* 将屏幕平面方向映射到当前旋转底盘局部切平面，保证任意偏航角下牵引方向跟手自然 */
    var cyOrb = Math.cos(curOrbYaw);
    var syOrb = Math.sin(curOrbYaw);
    var localDirX = dirX * cyOrb - dirY * syOrb;
    var localDirZ = dirX * syOrb + dirY * cyOrb;

    tgtLiftPitch = localDirZ * CAP_TILT_MAX_RAD;
    tgtLiftRoll = -localDirX * CAP_TILT_MAX_RAD;
    tgtLiftYaw = localDirX * CAP_YAW_MAX_RAD;
    tgtLiftMagX = localDirX * CAP_MAGNETIC_DRIFT;
    tgtLiftMagZ = localDirZ * CAP_MAGNETIC_DRIFT;
    return;
  }

  if (pointerMode === 'norm') {
    var normX = clamp(pointerTargetX, -1.0, 1.0);
    var normY = clamp(pointerTargetY, -1.0, 1.0);
    nearTrackingActive = Math.hypot(normX, normY) > 1e-4;
    tgtLiftPitch = normY * CAP_TILT_MAX_RAD;
    tgtLiftRoll = -normX * CAP_TILT_MAX_RAD;
    tgtLiftYaw = normX * CAP_YAW_MAX_RAD;
    tgtLiftMagX = normX * CAP_NORM_DRIFT_COMPAT;
    tgtLiftMagZ = normY * CAP_NORM_DRIFT_COMPAT;
    return;
  }

  nearTrackingActive = false;
  tgtLiftPitch = 0;
  tgtLiftRoll = 0;
  tgtLiftYaw = 0;
  tgtLiftMagX = 0;
  tgtLiftMagZ = 0;
}

function buildOrbitMatrixAroundPivot(outMat, outInvMat, pitchRad, yawRad, liftY, pivot) {
  if (Math.abs(pitchRad) < 1e-7 && Math.abs(yawRad) < 1e-7 && Math.abs(liftY) < 1e-7) {
    mat4Identity(outMat);
    mat4Identity(outInvMat);
    return;
  }
  var cpx = Math.cos(pitchRad), spx = Math.sin(pitchRad);
  var cyy = Math.cos(yawRad), syy = Math.sin(yawRad);
  outMat[0] = cyy;            outMat[1] = spx * syy;   outMat[2] = -cpx * syy;  outMat[3] = 0;
  outMat[4] = 0;              outMat[5] = cpx;         outMat[6] = spx;         outMat[7] = 0;
  outMat[8] = syy;            outMat[9] = -spx * cyy;  outMat[10] = cpx * cyy;  outMat[11] = 0;
  outMat[12] = pivot[0] - (outMat[0] * pivot[0] + outMat[4] * pivot[1] + outMat[8] * pivot[2]);
  outMat[13] = (pivot[1] + liftY) - (outMat[1] * pivot[0] + outMat[5] * pivot[1] + outMat[9] * pivot[2]);
  outMat[14] = pivot[2] - (outMat[2] * pivot[0] + outMat[6] * pivot[1] + outMat[10] * pivot[2]);
  outMat[15] = 1;
  if (!mat4Invert(outInvMat, outMat)) {
    mat4Identity(outInvMat);
  }
}

/**
 * V11 双外设全角度视锥安全包络求解器（computeOrbitSafetyZoom）：
 * 精确覆盖主盘左缘 -9.68 至右侧副盘右缘 +12.90（以及最高 1.06U Extra 悬浮键帽顶冠），
 * 确保任意宽高比与任意 3D 旋转角下双盘 100% 零裁切！
 */
function computeOrbitSafetyZoom(baseDist, aspect, tanHalfFov, camTarget, sinCam, cosCam, isDrawerMode, rotNorm) {
  var safeNdcX = isDrawerMode ? 0.968 : (rotNorm > 1e-4 ? 0.892 : 0.960);
  var safeNdcY = isDrawerMode ? 0.952 : (rotNorm > 1e-4 ? 0.876 : 0.945);
  var frustumReq = baseDist;

  function accumBoxCorners(modelM, x0, x1, y0, y1, z0, z1) {
    /* Zero-GC 8 角点投影计算：直接复用 _tmpVec4A，消灭每帧 16~48 次临时数组分配 */
    for (var xi = 0; xi < 2; xi++) {
      var vx = xi === 0 ? x0 : x1;
      for (var yi = 0; yi < 2; yi++) {
        var vy = yi === 0 ? y0 : y1;
        for (var zi = 0; zi < 2; zi++) {
          var vz = zi === 0 ? z0 : z1;
          var wpB = transformPoint4(modelM, vx, vy, vz, 1.0, _tmpVec4A);
          var dxT = wpB[0] - camTarget[0];
          var dyT = wpB[1] - camTarget[1];
          var dzT = wpB[2] - camTarget[2];
          var camUpProj = dyT * cosCam - dzT * sinCam;
          var camDepthProj = dyT * sinCam + dzT * cosCam;
          var reqW = camDepthProj + Math.abs(dxT) / (safeNdcX * tanHalfFov * aspect);
          var reqH = camDepthProj + Math.abs(camUpProj) / (safeNdcY * tanHalfFov);
          if (reqW > frustumReq) frustumReq = reqW;
          if (reqH > frustumReq) frustumReq = reqH;
        }
      }
    }
  }

  var maxCapCrownY = CASE_Y_TOP + 1.18;
  if (isDrawerMode && rotNorm <= 1e-4) {
    /* V12 横向紧凑三联坞精准分段楔形包络：消除虚构膨胀角点造成的上下空旷留白，同时严保任意宽高比双盘 0 裁边 */
    accumBoxCorners(
      chassisMat,
      -CASE_HALF_W - 0.04, CASE_HALF_W + 0.04,
      -0.36, CASE_Y_TOP + 0.04,
      CASE_Z_MIN - 0.04, CASE_Z_MAX + 0.04
    );
    accumBoxCorners(
      chassisMat,
      -CASE_HALF_W + 0.44, CASE_HALF_W - 0.44,
      CASE_Y_BOT - 0.04, -0.32,
      CASE_Z_MIN + 0.38, CASE_Z_MAX - 0.48
    );
    accumBoxCorners(
      chassisMat,
      WELL_X_MIN, WELL_X_MAX,
      0.0, CASE_Y_TOP + 1.14,
      -2.04, WELL_Z_MAX
    );
    accumBoxCorners(
      chassisMat,
      WELL_X_MIN, WELL_X_MAX,
      0.0, 0.72,
      ROW1_Z - 0.48, -2.04
    );
    if (enableAuxPad) {
      accumBoxCorners(
        auxChassisMat,
        AUX_CASE_X_MIN - 0.04, AUX_CASE_X_MAX + 0.04,
        -0.36, CASE_Y_TOP + 1.14,
        AUX_CASE_Z_MIN - 0.04, AUX_CASE_Z_MAX + 0.04
      );
      accumBoxCorners(
        auxChassisMat,
        AUX_CASE_X_MIN + 0.20, AUX_CASE_X_MAX - 0.20,
        CASE_Y_BOT - 0.04, -0.32,
        AUX_CASE_Z_MIN + 0.24, AUX_CASE_Z_MAX - 0.32
      );
    }
    return Math.max(baseDist, frustumReq);
  }

  accumBoxCorners(
    chassisMat,
    -CASE_HALF_W - 0.10, CASE_HALF_W + 0.10,
    CASE_Y_BOT - 0.10, maxCapCrownY,
    CASE_Z_MIN - 0.10, CASE_Z_MAX + 0.10
  );
  if (enableAuxPad) {
    accumBoxCorners(
      auxChassisMat,
      AUX_CASE_X_MIN - 0.08, AUX_CASE_X_MAX + 0.10,
      CASE_Y_BOT - 0.10, maxCapCrownY,
      AUX_CASE_Z_MIN - 0.08, AUX_CASE_Z_MAX + 0.10
    );
  }

  if (rotNorm <= 1e-4) {
    return Math.max(baseDist, frustumReq);
  }
  var smoothOrbit = smootherstepScalar(0.0, 0.055, rotNorm);
  var absYaw = Math.abs(orbitYawCur);
  var absPitch = Math.abs(orbitPitchCur);
  var analyticZoom = 1.0 + (0.64 * Math.abs(Math.sin(absYaw)) + 0.25 * Math.abs(Math.sin(absPitch))) * smoothOrbit;
  var blendedFrustumDist = baseDist + Math.max(0.0, frustumReq - baseDist) * smoothOrbit;
  return Math.max(baseDist * analyticZoom, blendedFrustumDist);
}
