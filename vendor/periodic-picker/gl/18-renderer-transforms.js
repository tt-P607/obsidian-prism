function updateTransforms() {
  var aspect = Math.max(0.45, cssWidth / Math.max(1, cssHeight));
  var tanHalfFov = Math.tan(CAM_FOV_Y * 0.5);
  var isDrawerMode = state.stageMode === 'drawer';
  var activeTarget = enableAuxPad
    ? (isDrawerMode ? CAM_TARGET_SUITE_DRAWER : CAM_TARGET_SUITE)
    : CAM_TARGET_SINGLE;
  var activePivot = enableAuxPad ? ORBIT_PIVOT_SUITE : ORBIT_PIVOT_SINGLE;
  var suiteHalfSpanX = enableAuxPad
    ? Math.max(activeTarget[0] - (-CASE_HALF_W), AUX_CASE_X_MAX - activeTarget[0])
    : CASE_HALF_W;
  var widthFillTarget = isDrawerMode ? 0.968 : (enableAuxPad ? 0.938 : 0.950);
  var heightHalfSpan = isDrawerMode ? 3.92 : 4.86;
  var frontDepthShift = Math.sin(CAM_PITCH) * 0.30 + Math.cos(CAM_PITCH) * (CASE_Z_MAX - activeTarget[2]);
  var distForWidth = frontDepthShift + (suiteHalfSpanX / widthFillTarget) / (tanHalfFov * aspect);
  var distForHeight = heightHalfSpan / tanHalfFov;
  var baseDist = Math.max(distForWidth, distForHeight);

  /* 1. 构建主盘 chassisMat 与共轨 ~3.2% 失重惯性相位差副盘 auxChassisMat（围绕同一舞台枢轴 activePivot 旋转） */
  var introLiftY = 0.0;
  var introPitchAdd = 0.0;
  if (introActive && introElapsed < INTRO_WAKE_DURATION) {
    var ip = clamp(introElapsed / INTRO_WAKE_DURATION, 0, 1);
    var iEase = 1.0 - Math.pow(1.0 - ip, 3.6);
    introLiftY = INTRO_SINK_Y * (1.0 - iEase);
    introPitchAdd = INTRO_PITCH_RAD * (1.0 - iEase);
  }

  var effPitch = orbitPitchCur + introPitchAdd;
  var effYaw = orbitYawCur;
  buildOrbitMatrixAroundPivot(chassisMat, invChassisMat, effPitch, effYaw, introLiftY, activePivot);

  var auxEffPitch = auxOrbitPitchCur + introPitchAdd * (1.0 + AUX_COORBIT_LAG_RATIO);
  var auxEffYaw = auxOrbitYawCur;
  var auxEffLiftY = introLiftY * (1.0 + AUX_COORBIT_LAG_RATIO) + auxPhaseLiftY;
  buildOrbitMatrixAroundPivot(auxChassisMat, invAuxChassisMat, auxEffPitch, auxEffYaw, auxEffLiftY, activePivot);

  /* 2. 计算视锥零裁边安全相机距离 */
  var rotNorm = Math.hypot(Math.abs(orbitPitchCur), Math.abs(orbitYawCur));
  var sinCam = Math.sin(CAM_PITCH);
  var cosCam = Math.cos(CAM_PITCH);
  var dist = computeOrbitSafetyZoom(baseDist, aspect, tanHalfFov, activeTarget, sinCam, cosCam, isDrawerMode, rotNorm);
  camDistCur = dist;

  camEye[0] = activeTarget[0];
  camEye[1] = activeTarget[1] + sinCam * dist;
  camEye[2] = activeTarget[2] + cosCam * dist;

  var nearClip = Math.max(3.0, dist - 26.0);
  var farClip = dist + 28.0;
  mat4Perspective(projMat, CAM_FOV_Y, aspect, nearClip, farClip);
  mat4LookAt(viewMat, camEye, activeTarget, [0, 1, 0]);
  camRightVec[0] = viewMat[0]; camRightVec[1] = viewMat[4]; camRightVec[2] = viewMat[8];
  camUpVec[0] = viewMat[1]; camUpVec[1] = viewMat[5]; camUpVec[2] = viewMat[9];
  mat4Multiply(viewProjMat, projMat, viewMat);
  mat4Invert(invViewProjMat, viewProjMat);

  updatePrismFocusPosition();

  /* 3. 预计算主盘 90 键 + 副盘 6 键三维机械涟漪波 */
  keyWaveDip.fill(0);
  keyWaveGlow.fill(0);
  keyWavePitch.fill(0);
  keyWaveRoll.fill(0);
  auxKeyWaveDip.fill(0);
  auxKeyWaveGlow.fill(0);
  auxKeyWavePitch.fill(0);
  auxKeyWaveRoll.fill(0);
  auxPageKeyDip.fill(0);
  auxPageKeyPitch.fill(0);
  artisanWaveDipCur = 0;
  var reducedNow = isMotionReduced();
  if (waveRipples.length > 0 && !reducedNow) {
    for (var wi = 0; wi < waveRipples.length; wi++) {
      var wv = waveRipples[wi];
      var frontR = wv.elapsed * WAVE_RIPPLE_SPEED;
      var timeFade = 1.0 - smootherstepScalar(0.16, WAVE_RIPPLE_DURATION, wv.elapsed);
      if (timeFade <= 0.001) continue;
      var dArtU = Math.hypot(ARTISAN_WAVE_X - wv.ox, ROW1_Z - wv.oz);
      var deltaArtR = dArtU - frontR;
      if (Math.abs(deltaArtR) <= 3.2) {
        var ampArt = Math.exp(-(deltaArtR * deltaArtR) / 1.75) * timeFade * (1.0 / (1.0 + dArtU * 0.045)) * wv.strength;
        artisanWaveDipCur += -WAVE_RIPPLE_PEAK * ampArt * Math.cos(deltaArtR * 1.18);
      }
      for (var ki = 0; ki < slotCount; ki++) {
        var kc = slotCoords[ki];
        var wx = kc.x - wv.ox;
        var wz = kc.z - wv.oz;
        var distU = Math.hypot(wx, wz);
        var deltaR = distU - frontR;
        if (Math.abs(deltaR) > 3.2) continue;
        var gauss = Math.exp(-(deltaR * deltaR) / 1.75);
        var distFade = 1.0 / (1.0 + distU * 0.045);
        var amp = gauss * timeFade * distFade * wv.strength;
        var osc = Math.cos(deltaR * 1.18);
        keyWaveDip[ki] += -WAVE_RIPPLE_PEAK * amp * osc;
        keyWaveGlow[ki] = Math.min(1.0, keyWaveGlow[ki] + amp * 0.92);
        if (distU > 0.05) {
          var tiltAmp = amp * Math.sin(deltaR * 1.18) * (1.25 * DEG2RAD);
          keyWavePitch[ki] += (wz / distU) * tiltAmp;
          keyWaveRoll[ki] += -(wx / distU) * tiltAmp;
        }
      }
      if (enableAuxPad) {
        for (var aki = 0; aki < AUX_SLOT_COUNT; aki++) {
          var akc = auxSlotCoords[aki];
          var awx = akc.x - wv.ox;
          var awz = akc.z - wv.oz;
          var adistU = Math.hypot(awx, awz);
          var adeltaR = adistU - frontR;
          if (Math.abs(adeltaR) > 3.2) continue;
          var agauss = Math.exp(-(adeltaR * adeltaR) / 1.75);
          var adistFade = 1.0 / (1.0 + adistU * 0.042);
          var aamp = agauss * timeFade * adistFade * wv.strength;
          var aosc = Math.cos(adeltaR * 1.18);
          auxKeyWaveDip[aki] += -WAVE_RIPPLE_PEAK * aamp * aosc;
          auxKeyWaveGlow[aki] = Math.min(1.0, auxKeyWaveGlow[aki] + aamp * 0.92);
          if (adistU > 0.05) {
            var atiltAmp = aamp * Math.sin(adeltaR * 1.18) * (1.25 * DEG2RAD);
            auxKeyWavePitch[aki] += (awz / adistU) * atiltAmp;
            auxKeyWaveRoll[aki] += -(awx / adistU) * atiltAmp;
          }
        }
      }
    }
  }

  /* 3b. 副盘 2×3 分页切换轻巧弹性波次下压回弹（保持 2×3 = 6 颗实体键帽物理工业比例不变） */
  if (auxPageWaveActive && enableAuxPad && !reducedNow) {
    var staggerStep = 0.026;
    var keyDur = Math.max(0.14, AUX_PAGE_WAVE_DURATION - staggerStep * 3.5);
    for (var pai = 0; pai < AUX_SLOT_COUNT; pai++) {
      var pRow = auxSlotCoords[pai].row; /* 0..2 */
      var pCol = auxSlotCoords[pai].col; /* 0..1 */
      var orderIdx = auxPageWaveDir >= 0 ? (pRow + pCol * 0.45) : ((AUX_ROWS - 1 - pRow) + (1 - pCol) * 0.45);
      var localT = (auxPageWaveElapsed - orderIdx * staggerStep) / keyDur;
      if (localT > 0 && localT < 1) {
        var pulse = Math.sin(localT * Math.PI) * (1.0 - localT * 0.16);
        auxPageKeyDip[pai] = -0.092 * pulse;
        auxPageKeyPitch[pai] = (auxPageWaveDir >= 0 ? 1 : -1) * Math.sin(localT * Math.PI * 2.0) * (2.2 * DEG2RAD) * (1.0 - localT * 0.35);
      }
    }
  }

  /* 4. 计算浮空键微失重慢漂浮、四档思考悬浮高度 effortLiftHeightCur 与 High/Extra 邻键失重共鸣 */
  var springBusy = Math.hypot(liftMagXCur, liftRollCur) + Math.hypot(liftMagXVel, liftRollVel) * 0.08;
  var quietGate = smootherstepScalar(0.16, 0.008, springBusy);
  var effZeroG = zeroGEnvCur * quietGate;
  zeroGBobCur = Math.sin(zeroGPhase * 3.5) * ZERO_G_BOB_AMP * effZeroG;
  var zeroGPitchAdd = Math.sin(zeroGPhase * 2.6 + 0.85) * ZERO_G_TILT_AMP * effZeroG;
  var zeroGYawAdd = Math.cos(zeroGPhase * 2.1) * (0.65 * DEG2RAD) * effZeroG;
  var gyroClearanceY = clamp(rotNorm, 0, 1) * 0.064;

  var activeMainHeroIdx = (state.selectedZ !== null && state.selectedZ !== undefined)
    ? slotIndexByZ.get(state.selectedZ)
    : undefined;
  var mainHeroCoord = (activeMainHeroIdx !== undefined && keyLiftCur[activeMainHeroIdx] > 0.02)
    ? slotCoords[activeMainHeroIdx]
    : null;
  var mainHeroLiftScale = mainHeroCoord ? clamp(keyLiftCur[activeMainHeroIdx], 0, 1) : 0.0;

  var shake = state.lockedShakeZ;
  for (var i = 0; i < slotCount; i++) {
    var sl = slots[i];
    var zVal = sl.slotZ !== undefined ? sl.slotZ : sl.z;
    var isAvail = isSlotAvailable(zVal) || isSlotAvailable(sl.z);
    var coord = slotCoords[i];
    var lift = keyLiftCur[i];
    var liftClamped = clamp(lift, 0, 1);
    var unliftedFactor = 1.0 - liftClamped * 0.88;
    var press = keyPressCur[i];
    var hover = keyHoverCur[i];

    var shakeX = 0;
    if (shake && (shake.z === zVal || shake.z === sl.z)) {
      var p = clamp(Number(shake.progress) || 0, 0, 1);
      shakeX = Math.sin(p * Math.PI * 5.0) * (1.0 - p) * 0.082;
    }

    /* High / Extra 档邻键失重共鸣（距离浮空中心 <= 1.65U 的非选中同盘邻键受反重力边缘牵引微浮与向心微倾） */
    var symLiftY = 0.0;
    var symPitch = 0.0;
    var symRoll = 0.0;
    if (mainHeroCoord && i !== activeMainHeroIdx && neighborSympathyCur > 0.0004 && liftClamped < 0.15) {
      var dxHero = mainHeroCoord.x - coord.x;
      var dzHero = mainHeroCoord.z - coord.z;
      var dHero = Math.hypot(dxHero, dzHero);
      if (dHero > 0.05 && dHero <= NEIGHBOR_SYMPATHY_RADIUS) {
        var symW = smootherstepScalar(NEIGHBOR_SYMPATHY_RADIUS, 0.92, dHero) * mainHeroLiftScale * (1.0 - liftClamped);
        var symBreath = 1.0 + 0.12 * Math.sin(zeroGPhase * 3.1 - dHero * 1.4) * effZeroG;
        symLiftY = neighborSympathyCur * symW * symBreath;
        var tiltRatio = clamp((neighborSympathyCur - 0.030) / 0.046, 0.0, 1.0);
        var inwardRad = NEIGHBOR_SYMPATHY_TILT_MAX * tiltRatio * symW;
        symPitch = -(dzHero / dHero) * inwardRad;
        symRoll = -(dxHero / dHero) * inwardRad;
      }
    }

    var magX = liftMagXCur * liftClamped;
    var magZ = liftMagZCur * liftClamped;
    var hoverLiftAmt = isAvail ? CAP_HOVER_LIFT : CAP_HOVER_LIFT * 0.16;
    var waveY = keyWaveDip[i] * unliftedFactor;

    var tx = coord.x + shakeX + magX;
    var ty =
      CAP_Y_BASE +
      coord.rowYBias +
      lift * effortLiftHeightCur +
      symLiftY +
      (zeroGBobCur + gyroClearanceY) * liftClamped +
      waveY -
      press * CAP_PRESS_TRAVEL +
      hover * hoverLiftAmt * (1.0 - liftClamped * 0.7);
    var tz = coord.z + magZ;

    var basePitch = coord.rowPitch * (1.0 - liftClamped * 0.92) + keyWavePitch[i] * unliftedFactor + symPitch;
    var baseRoll = keyWaveRoll[i] * unliftedFactor + symRoll;
    var sUniform = mixScalar(1.0, CAP_SELECT_SCALE, liftClamped);
    var sy = mixScalar(coord.rowScaleY, CAP_SELECT_SCALE, liftClamped);

    var trsRx = basePitch;
    var trsRy = 0;
    var trsRz = baseRoll;
    var trsSx = 1;
    var trsPivot = 0;
    if (lift > 0.005) {
      trsPivot = CAP_HEIGHT * 0.20;
      trsRx = clamp(
        basePitch + (liftPitchCur + gyroPitchCur + zeroGPitchAdd) * liftClamped,
        -26.0 * DEG2RAD,
        26.0 * DEG2RAD
      );
      trsRy = (liftYawCur + gyroYawCur + zeroGYawAdd) * liftClamped;
      trsRz = clamp(
        baseRoll + (liftRollCur + gyroRollCur) * liftClamped,
        -26.0 * DEG2RAD,
        26.0 * DEG2RAD
      );
      trsSx = sUniform;
    }
    var tBase = i * 8;
    var trsChanged =
      keyTrsCache[tBase] !== tx ||
      keyTrsCache[tBase + 1] !== ty ||
      keyTrsCache[tBase + 2] !== tz ||
      keyTrsCache[tBase + 3] !== trsRx ||
      keyTrsCache[tBase + 4] !== trsRy ||
      keyTrsCache[tBase + 5] !== trsRz ||
      keyTrsCache[tBase + 6] !== trsSx ||
      keyTrsCache[tBase + 7] !== sy;
    if (trsChanged) {
      keyTrsCache[tBase] = tx;
      keyTrsCache[tBase + 1] = ty;
      keyTrsCache[tBase + 2] = tz;
      keyTrsCache[tBase + 3] = trsRx;
      keyTrsCache[tBase + 4] = trsRy;
      keyTrsCache[tBase + 5] = trsRz;
      keyTrsCache[tBase + 6] = trsSx;
      keyTrsCache[tBase + 7] = sy;
      if (trsPivot > 0) {
        var rotM = mat4FromTRS(keyLocalMats[i], tx, ty + trsPivot * sy, tz, trsRx, trsRy, trsRz, trsSx, sy, trsSx);
        rotM[12] -= rotM[4] * trsPivot;
        rotM[13] -= rotM[5] * trsPivot;
        rotM[14] -= rotM[6] * trsPivot;
      } else {
        mat4FromTRS(keyLocalMats[i], tx, ty, tz, trsRx, trsRy, trsRz, trsSx, sy, trsSx);
      }
      keyLocalInvValid[i] = 0;
    }
    if (lift > 0.005 && (state.selectedZ === zVal || state.selectedZ === sl.z)) {
      if (!keyLocalInvValid[i]) {
        if (mat4Invert(keyLocalInvMats[i], keyLocalMats[i])) {
          keyLocalInvValid[i] = 1;
        }
      }
      if (keyLocalInvValid[i]) {
        invLiftCapMat.set(keyLocalInvMats[i]);
      }
    }
  }

  /* 5. 计算右侧 2×3 副盘 6 颗雕塑球帽局部矩阵（共享反重力阶梯悬浮、陀螺仪抗倾、近场磁吸与邻键失重共鸣！） */
  if (enableAuxPad) {
    var activeAuxHeroIdx = (state.selectedAuxIndex !== null && state.selectedAuxIndex !== undefined)
      ? clamp(Math.round(Number(state.selectedAuxIndex)), 0, AUX_SLOT_COUNT - 1)
      : -1;
    var auxHeroCoord = (activeAuxHeroIdx >= 0 && auxKeyLiftCur[activeAuxHeroIdx] > 0.02)
      ? auxSlotCoords[activeAuxHeroIdx]
      : null;
    var auxHeroLiftScale = auxHeroCoord ? clamp(auxKeyLiftCur[activeAuxHeroIdx], 0, 1) : 0.0;

    for (var ai = 0; ai < AUX_SLOT_COUNT; ai++) {
      var aSlot = state.auxModels[ai] || DEFAULT_AUX_MODELS[ai];
      var aAvail = Boolean(aSlot && aSlot.available);
      var aCoord = auxSlotCoords[ai];
      var aLift = auxKeyLiftCur[ai];
      var aLiftClamped = clamp(aLift, 0, 1);
      var aLatchAmt = ai === 0 ? clamp(orchLatchCur, 0, 1) : 0.0;
      var aUnlifted = (1.0 - aLiftClamped * 0.88) * (1.0 - aLatchAmt * 0.72);
      var aPress = auxKeyPressCur[ai];
      var aHover = auxKeyHoverCur[ai];

      var aShakeX = 0;
      if (
        state.lockedShakeAuxIndex &&
        typeof state.lockedShakeAuxIndex === 'object' &&
        (state.lockedShakeAuxIndex.auxIndex === ai || state.lockedShakeAuxIndex.index === ai)
      ) {
        var apObj = clamp(Number(state.lockedShakeAuxIndex.progress) || 0, 0, 1);
        aShakeX = Math.sin(apObj * Math.PI * 5.0) * (1.0 - apObj) * 0.082;
      } else if (auxShakeActiveIdx === ai && auxShakeProgress > 0 && auxShakeProgress < 1) {
        aShakeX = Math.sin(auxShakeProgress * Math.PI * 5.0) * (1.0 - auxShakeProgress) * 0.082;
      }

      var aSymLiftY = 0.0;
      var aSymPitch = 0.0;
      var aSymRoll = 0.0;
      if (auxHeroCoord && ai !== activeAuxHeroIdx && neighborSympathyCur > 0.0004 && aLiftClamped < 0.15 && aLatchAmt < 0.05) {
        var adxH = auxHeroCoord.x - aCoord.x;
        var adzH = auxHeroCoord.z - aCoord.z;
        var adH = Math.hypot(adxH, adzH);
        if (adH > 0.05 && adH <= NEIGHBOR_SYMPATHY_RADIUS) {
          var aSymW = smootherstepScalar(NEIGHBOR_SYMPATHY_RADIUS, 0.92, adH) * auxHeroLiftScale * (1.0 - aLiftClamped);
          var aSymBreath = 1.0 + 0.12 * Math.sin(zeroGPhase * 3.1 - adH * 1.4) * effZeroG;
          aSymLiftY = neighborSympathyCur * aSymW * aSymBreath;
          var aTiltRatio = clamp((neighborSympathyCur - 0.030) / 0.046, 0.0, 1.0);
          var aInwardRad = NEIGHBOR_SYMPATHY_TILT_MAX * aTiltRatio * aSymW;
          aSymPitch = -(adzH / adH) * aInwardRad;
          aSymRoll = -(adxH / adH) * aInwardRad;
        }
      }

      var aMagX = liftMagXCur * aLiftClamped;
      var aMagZ = liftMagZCur * aLiftClamped;
      var aHoverAmt = (aAvail ? CAP_HOVER_LIFT : CAP_HOVER_LIFT * 0.16) * (1.0 - aLatchAmt * 0.92);
      var aPressTravel = CAP_PRESS_TRAVEL * (1.0 - aLatchAmt * 0.80);
      var aLatchSinkY = -aLatchAmt * ORCH_LATCH_TRAVEL;
      var aWaveY = (auxKeyWaveDip[ai] + auxPageKeyDip[ai]) * aUnlifted;

      var atx = aCoord.x + aShakeX + aMagX;
      var aty =
        CAP_Y_BASE +
        aCoord.rowYBias +
        aLift * effortLiftHeightCur +
        aLatchSinkY +
        aSymLiftY +
        (zeroGBobCur + gyroClearanceY) * aLiftClamped +
        aWaveY -
        aPress * aPressTravel +
        aHover * aHoverAmt * (1.0 - aLiftClamped * 0.7);
      var atz = aCoord.z + aMagZ;

      var aBasePitch = aCoord.rowPitch * (1.0 - aLiftClamped * 0.92) + (auxKeyWavePitch[ai] + auxPageKeyPitch[ai]) * aUnlifted + aSymPitch;
      var aBaseRoll = auxKeyWaveRoll[ai] * aUnlifted + aSymRoll;
      var asUni = mixScalar(1.0, CAP_SELECT_SCALE, aLiftClamped);
      var asy = mixScalar(aCoord.rowScaleY, CAP_SELECT_SCALE, aLiftClamped);

      var aTrsRx = aBasePitch;
      var aTrsRy = 0;
      var aTrsRz = aBaseRoll;
      var aTrsSx = 1;
      var aTrsPivot = 0;
      if (aLift > 0.005) {
        aTrsPivot = CAP_HEIGHT * 0.20;
        aTrsRx = clamp(
          aBasePitch + (liftPitchCur + gyroPitchCur + zeroGPitchAdd) * aLiftClamped,
          -26.0 * DEG2RAD,
          26.0 * DEG2RAD
        );
        aTrsRy = (liftYawCur + gyroYawCur + zeroGYawAdd) * aLiftClamped;
        aTrsRz = clamp(
          aBaseRoll + (liftRollCur + gyroRollCur) * aLiftClamped,
          -26.0 * DEG2RAD,
          26.0 * DEG2RAD
        );
        aTrsSx = asUni;
      }
      var atBase = ai * 8;
      var aTrsChanged =
        auxKeyTrsCache[atBase] !== atx ||
        auxKeyTrsCache[atBase + 1] !== aty ||
        auxKeyTrsCache[atBase + 2] !== atz ||
        auxKeyTrsCache[atBase + 3] !== aTrsRx ||
        auxKeyTrsCache[atBase + 4] !== aTrsRy ||
        auxKeyTrsCache[atBase + 5] !== aTrsRz ||
        auxKeyTrsCache[atBase + 6] !== aTrsSx ||
        auxKeyTrsCache[atBase + 7] !== asy;
      if (aTrsChanged) {
        auxKeyTrsCache[atBase] = atx;
        auxKeyTrsCache[atBase + 1] = aty;
        auxKeyTrsCache[atBase + 2] = atz;
        auxKeyTrsCache[atBase + 3] = aTrsRx;
        auxKeyTrsCache[atBase + 4] = aTrsRy;
        auxKeyTrsCache[atBase + 5] = aTrsRz;
        auxKeyTrsCache[atBase + 6] = aTrsSx;
        auxKeyTrsCache[atBase + 7] = asy;
        if (aTrsPivot > 0) {
          var aRotM = mat4FromTRS(auxKeyLocalMats[ai], atx, aty + aTrsPivot * asy, atz, aTrsRx, aTrsRy, aTrsRz, aTrsSx, asy, aTrsSx);
          aRotM[12] -= aRotM[4] * aTrsPivot;
          aRotM[13] -= aRotM[5] * aTrsPivot;
          aRotM[14] -= aRotM[6] * aTrsPivot;
        } else {
          mat4FromTRS(auxKeyLocalMats[ai], atx, aty, atz, aTrsRx, aTrsRy, aTrsRz, aTrsSx, asy, aTrsSx);
        }
        auxKeyLocalInvValid[ai] = 0;
      }
      if (aLift > 0.005 && state.selectedAuxIndex === ai) {
        if (!auxKeyLocalInvValid[ai]) {
          if (mat4Invert(auxKeyLocalInvMats[ai], auxKeyLocalMats[ai])) {
            auxKeyLocalInvValid[ai] = 1;
          }
        }
        if (auxKeyLocalInvValid[ai]) {
          invLiftCapMat.set(auxKeyLocalInvMats[ai]);
        }
      }
    }
  }
}
