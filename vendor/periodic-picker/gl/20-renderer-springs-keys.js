function advanceSprings(dtRaw) {
  var dt = clamp(Number(dtRaw) || 0.016, 0.001, 0.05);
  animClockMs += dt * 1000.0;
  var reduced = isMotionReduced();
  var slamGlobal = isConfirmSlamActiveGlobal();
  advanceOrbitAndMagneticSprings(dt, reduced, slamGlobal, _springStep);
  var maxErr = _springStep.maxErr;
  var zeroGKeepAlive = _springStep.zeroGKeepAlive;
  var effortLiftTarget = _springStep.effortLiftTarget;
  var symTarget = _springStep.symTarget;
  var tgtGyroPitch = _springStep.tgtGyroPitch;
  var tgtGyroRoll = _springStep.tgtGyroRoll;
  var tgtGyroYaw = _springStep.tgtGyroYaw;
  var expFast = reduced ? 1.0 : 1.0 - Math.exp(-28.0 * dt);
  var expSlamPress = reduced ? 1.0 : 1.0 - Math.exp(-52.0 * dt);
  var expHover = reduced ? 1.0 : 1.0 - Math.exp(-20.0 * dt);
  var expAvailDim = reduced ? 1.0 : 1.0 - Math.exp(-AVAIL_DIM_RATE * dt);

  /* 4.0 V12 `#0 Orch` 机械下沉自锁开关二阶卡簧物理推进 */
  var wantOrchLatch = state.orchLatched ? 1.0 : 0.0;
  if (reduced) {
    orchLatchCur = wantOrchLatch;
    orchLatchVel = 0;
  } else {
    var sLatch = stepExactSecondOrderSpring(orchLatchCur, orchLatchVel, wantOrchLatch, ORCH_LATCH_WN, ORCH_LATCH_ZETA, dt);
    orchLatchCur = clamp(sLatch[0], 0.0, 1.04);
    orchLatchVel = sLatch[1];
    if (sLatch[2] < IDLE_EPS) {
      orchLatchCur = wantOrchLatch;
      orchLatchVel = 0;
    } else {
      maxErr = Math.max(maxErr, sLatch[2]);
    }
  }

  /* 4a. 主盘 90 颗球帽升降/下压/悬停弹簧 + ~14/s 动态可用度熄灯/点亮过渡 + 114 颗盲键物理按压解压行程 */
  var blindTapPulse = 0;
  if (blindTapIdx >= 0 && blindTapRemain > 0) {
    if (reduced) {
      blindTapRemain = 0;
      blindTapIdx = -1;
    } else {
      blindTapRemain = Math.max(0, blindTapRemain - dt);
      var btNorm = 1.0 - blindTapRemain / BLIND_TAP_DURATION;
      blindTapPulse = Math.sin(clamp(btNorm, 0, 1) * Math.PI);
      if (blindTapRemain > 0) {
        maxErr = Math.max(maxErr, 0.03);
      } else {
        blindTapIdx = -1;
      }
    }
  }
  for (var i = 0; i < slotCount; i++) {
    var sl = slots[i];
    var zVal = sl.slotZ !== undefined ? sl.slotZ : sl.z;
    var isAvail = isSlotAvailable(zVal) || isSlotAvailable(sl.z);
    var wantSlotAvail = isAvail ? 1.0 : 0.0;
    var isSlam = isSlotConfirmSlamming(zVal, sl.z);
    var isSelected = state.selectedZ === zVal || state.selectedZ === sl.z;
    var wantLift = (isSelected && !isSlam) ? 1.0 : 0.0;
    var tapAdd = (blindTapIdx === i && !isAvail) ? blindTapPulse * 0.72 : 0.0;
    var wantPress = isSlam
      ? 1.0
      : Math.max(
          (state.pressedZ === zVal || state.pressedZ === sl.z) ? (isAvail ? 1.0 : 0.72) : 0.0,
          tapAdd
        );
    var wantHover = (!isSlam && (state.hoveredZ === zVal || state.hoveredZ === sl.z)) ? 1.0 : 0.0;

    if (reduced) {
      slotAvailCur[i] = wantSlotAvail;
      keyLiftCur[i] = wantLift;
      keyLiftVel[i] = 0;
      keyPressCur[i] = wantPress;
      keyHoverCur[i] = wantHover;
    } else {
      slotAvailCur[i] += (wantSlotAvail - slotAvailCur[i]) * expAvailDim;
      var avDiff = Math.abs(wantSlotAvail - slotAvailCur[i]);
      if (avDiff < 0.0018) {
        slotAvailCur[i] = wantSlotAvail;
      } else {
        maxErr = Math.max(maxErr, avDiff);
      }

      if (isSlam) {
        var slStep = stepExactSecondOrderSpring(keyLiftCur[i], keyLiftVel[i], 0.0, SLAM_SPRING_WN, SLAM_SPRING_ZETA, dt);
        if (slStep[0] <= 0.002) {
          keyLiftCur[i] = 0.0;
          keyLiftVel[i] = 0.0;
        } else {
          keyLiftCur[i] = slStep[0];
          keyLiftVel[i] = slStep[1];
          maxErr = Math.max(maxErr, slStep[2]);
        }
        keyPressCur[i] += (1.0 - keyPressCur[i]) * expSlamPress;
        maxErr = Math.max(maxErr, Math.abs(1.0 - keyPressCur[i]));
        keyHoverCur[i] += (0.0 - keyHoverCur[i]) * expFast;
      } else {
        var kl = stepDampedSpring(keyLiftCur[i], keyLiftVel[i], wantLift, 210, 24, dt);
        keyLiftCur[i] = clamp(kl[0], 0, 1.06);
        keyLiftVel[i] = kl[1];
        maxErr = Math.max(maxErr, kl[2]);

        keyPressCur[i] += (wantPress - keyPressCur[i]) * expFast;
        maxErr = Math.max(maxErr, Math.abs(wantPress - keyPressCur[i]));

        keyHoverCur[i] += (wantHover - keyHoverCur[i]) * expHover;
        maxErr = Math.max(maxErr, Math.abs(wantHover - keyHoverCur[i]));
      }
    }
  }

  /* 4b. 右侧 2×3 副盘 6 颗雕塑球帽升降/自锁不升空/动态熄灯过渡弹簧 */
  if (enableAuxPad) {
    for (var ai = 0; ai < AUX_SLOT_COUNT; ai++) {
      var aSlot = state.auxModels[ai] || DEFAULT_AUX_MODELS[ai];
      var aAvail = Boolean(aSlot && aSlot.available);
      var aWantAvail = aAvail ? 1.0 : 0.0;
      var aSlam = isAuxSlotConfirmSlamming(ai);
      var aSel = state.selectedAuxIndex === ai && !(ai === 0 && state.orchLatched);
      var aWantLift = (aSel && !aSlam) ? 1.0 : 0.0;
      var aWantPress = aSlam
        ? 1.0
        : (state.pressedAuxIndex === ai ? (aAvail ? 1.0 : 0.28) : 0.0);
      var aWantHover = (!aSlam && state.hoveredAuxIndex === ai) ? 1.0 : 0.0;

      if (reduced) {
        auxAvailCur[ai] = aWantAvail;
        auxKeyLiftCur[ai] = aWantLift;
        auxKeyLiftVel[ai] = 0;
        auxKeyPressCur[ai] = aWantPress;
        auxKeyHoverCur[ai] = aWantHover;
      } else {
        auxAvailCur[ai] += (aWantAvail - auxAvailCur[ai]) * expAvailDim;
        var aAvDiff = Math.abs(aWantAvail - auxAvailCur[ai]);
        if (aAvDiff < 0.0018) {
          auxAvailCur[ai] = aWantAvail;
        } else {
          maxErr = Math.max(maxErr, aAvDiff);
        }

        if (aSlam) {
          var aSlStep = stepExactSecondOrderSpring(auxKeyLiftCur[ai], auxKeyLiftVel[ai], 0.0, SLAM_SPRING_WN, SLAM_SPRING_ZETA, dt);
          if (aSlStep[0] <= 0.002) {
            auxKeyLiftCur[ai] = 0.0;
            auxKeyLiftVel[ai] = 0.0;
          } else {
            auxKeyLiftCur[ai] = aSlStep[0];
            auxKeyLiftVel[ai] = aSlStep[1];
            maxErr = Math.max(maxErr, aSlStep[2]);
          }
          auxKeyPressCur[ai] += (1.0 - auxKeyPressCur[ai]) * expSlamPress;
          maxErr = Math.max(maxErr, Math.abs(1.0 - auxKeyPressCur[ai]));
          auxKeyHoverCur[ai] += (0.0 - auxKeyHoverCur[ai]) * expFast;
        } else {
          var akl = stepDampedSpring(auxKeyLiftCur[ai], auxKeyLiftVel[ai], aWantLift, 210, 24, dt);
          auxKeyLiftCur[ai] = clamp(akl[0], 0, 1.06);
          auxKeyLiftVel[ai] = akl[1];
          maxErr = Math.max(maxErr, akl[2]);

          auxKeyPressCur[ai] += (aWantPress - auxKeyPressCur[ai]) * expFast;
          maxErr = Math.max(maxErr, Math.abs(aWantPress - auxKeyPressCur[ai]));

          auxKeyHoverCur[ai] += (aWantHover - auxKeyHoverCur[ai]) * expHover;
          maxErr = Math.max(maxErr, Math.abs(aWantHover - auxKeyHoverCur[ai]));
        }
      }
    }
  }

  var info = state.deckInfo;
  var levels = info && Array.isArray(info.levels) ? info.levels : [];
  for (var ei = 0; ei < 8; ei++) {
    var lv = levels[ei];
    var wEp = lv && info.pressedEffort === lv.effort ? 1.0 : 0.0;
    var wEh = lv && info.hoveredEffort === lv.effort ? 1.0 : 0.0;
    effortPressCur[ei] += (wEp - effortPressCur[ei]) * expFast;
    effortHoverCur[ei] += (wEh - effortHoverCur[ei]) * expHover;
    maxErr = Math.max(maxErr, Math.abs(wEp - effortPressCur[ei]), Math.abs(wEh - effortHoverCur[ei]));
  }

  /* 5. 推进第 1 行 4 枚 3D 硬件控件微动下压/悬停脉冲与滚花金属音效旋钮角度弹簧 */
  var hwSt = state.hardwareState || {};
  var hovCtrlIdx = resolveControlIndex(hwSt.hoveredControl);
  var prsCtrlIdx = resolveControlIndex(hwSt.pressedControl);
  for (var ci = 0; ci < 4; ci++) {
    var wantCHov = hovCtrlIdx === ci ? 1.0 : 0.0;
    var pulseAdd = 0.0;
    if (ctrlPulseRemain[ci] > 0) {
      if (reduced) {
        ctrlPulseRemain[ci] = 0;
      } else {
        ctrlPulseRemain[ci] = Math.max(0, ctrlPulseRemain[ci] - dt);
        var pNorm = 1.0 - ctrlPulseRemain[ci] / CTRL_PULSE_DURATION;
        pulseAdd = Math.sin(clamp(pNorm, 0, 1) * Math.PI);
        if (ctrlPulseRemain[ci] > 0) {
          maxErr = Math.max(maxErr, 0.03);
        }
      }
    }
    var wantCPrs = Math.max(prsCtrlIdx === ci ? 1.0 : 0.0, pulseAdd);
    if (reduced) {
      ctrlHoverCur[ci] = wantCHov;
      ctrlPressCur[ci] = prsCtrlIdx === ci ? 1.0 : 0.0;
    } else {
      ctrlHoverCur[ci] += (wantCHov - ctrlHoverCur[ci]) * expHover;
      ctrlPressCur[ci] += (wantCPrs - ctrlPressCur[ci]) * expFast;
      maxErr = Math.max(
        maxErr,
        Math.abs(wantCHov - ctrlHoverCur[ci]),
        Math.abs(wantCPrs - ctrlPressCur[ci])
      );
    }
  }

  knobAngleTarget = (hwSt.muted ? 0.48 : -0.38) + knobSpinOffset;
  if (reduced) {
    knobAngleCur = knobAngleTarget;
    knobAngleVel = 0;
  } else {
    var sKnob = stepExactSecondOrderSpring(knobAngleCur, knobAngleVel, knobAngleTarget, 24.0, 0.82, dt);
    knobAngleCur = sKnob[0];
    knobAngleVel = sKnob[1];
    maxErr = Math.max(maxErr, sKnob[2]);
  }

  if (state.lockedShakeZ && state.lockedShakeZ.progress > 0 && state.lockedShakeZ.progress < 1) {
    maxErr = Math.max(maxErr, 0.02);
  }
  if (
    state.lockedShakeAuxIndex &&
    typeof state.lockedShakeAuxIndex === 'object' &&
    state.lockedShakeAuxIndex.progress > 0 &&
    state.lockedShakeAuxIndex.progress < 1
  ) {
    maxErr = Math.max(maxErr, 0.02);
  }
  if (auxShakeActiveIdx >= 0 && auxShakeProgress < 1.0) {
    if (reduced) {
      auxShakeProgress = 1.0;
      auxShakeActiveIdx = -1;
    } else {
      auxShakeProgress += dt * 6.4;
      if (auxShakeProgress >= 1.0) {
        auxShakeProgress = 1.0;
        auxShakeActiveIdx = -1;
      } else {
        maxErr = Math.max(maxErr, 0.02);
      }
    }
  }

  var painter = ensureOledPainter();
  var oledAnimating = Boolean(
    !reduced &&
    painter &&
    typeof painter.isAnimating === 'function' &&
    painter.isAnimating(animClockMs)
  );
  if (oledAnimating || oledPendingFlush) {
    maxErr = Math.max(maxErr, 0.01);
  }
  onlyZeroGActive = Boolean(zeroGKeepAlive && maxErr < IDLE_EPS && isMagneticSpringAtRest());
  if (zeroGKeepAlive && maxErr < 0.005) {
    maxErr = 0.005;
  }

  if (maxErr < IDLE_EPS) {
    fltLiftYaw = tgtLiftYaw;
    fltLiftPitch = tgtLiftPitch;
    fltLiftRoll = tgtLiftRoll;
    fltLiftMagX = tgtLiftMagX;
    fltLiftMagZ = tgtLiftMagZ;
    liftYawCur = tgtLiftYaw;
    liftPitchCur = tgtLiftPitch;
    liftRollCur = tgtLiftRoll;
    liftMagXCur = tgtLiftMagX;
    liftMagZCur = tgtLiftMagZ;
    liftYawVel = 0;
    liftPitchVel = 0;
    liftRollVel = 0;
    liftMagXVel = 0;
    liftMagZVel = 0;

    gyroPitchCur = tgtGyroPitch;
    gyroRollCur = tgtGyroRoll;
    gyroYawCur = tgtGyroYaw;
    gyroPitchVel = 0;
    gyroRollVel = 0;
    gyroYawVel = 0;
    zeroGRemainSec = 0;
    zeroGEnvCur = 0;
    chassisInstVelPitch = 0;
    chassisInstVelYaw = 0;

    auxOrbitPitchCur = orbitPitchCur;
    auxOrbitYawCur = orbitYawCur;
    auxOrbitPitchVel = 0;
    auxOrbitYawVel = 0;
    auxPhaseLiftY = 0;

    effortLiftHeightCur = effortLiftTarget;
    effortLiftHeightVel = 0;
    neighborSympathyCur = symTarget;
    neighborSympathyVel = 0;
    orchLatchCur = wantOrchLatch;
    orchLatchVel = 0;
    auxShakeProgress = 1.0;
    auxShakeActiveIdx = -1;

    for (var k = 0; k < slotCount; k++) {
      var slk = slots[k];
      var zk = slk.slotZ !== undefined ? slk.slotZ : slk.z;
      var avk = isSlotAvailable(zk) || isSlotAvailable(slk.z);
      var slamK = isSlotConfirmSlamming(zk, slk.z);
      var selK = state.selectedZ === zk || state.selectedZ === slk.z;
      slotAvailCur[k] = avk ? 1.0 : 0.0;
      keyLiftCur[k] = (selK && !slamK) ? 1.0 : 0.0;
      keyLiftVel[k] = 0;
      keyPressCur[k] = slamK
        ? 1.0
        : ((state.pressedZ === zk || state.pressedZ === slk.z) ? (avk ? 1.0 : 0.28) : 0.0);
      keyHoverCur[k] = (!slamK && (state.hoveredZ === zk || state.hoveredZ === slk.z)) ? 1.0 : 0.0;
    }
    if (enableAuxPad) {
      for (var ak = 0; ak < AUX_SLOT_COUNT; ak++) {
        var aSlk = state.auxModels[ak] || DEFAULT_AUX_MODELS[ak];
        var aAvk = Boolean(aSlk && aSlk.available);
        var aSlamK = isAuxSlotConfirmSlamming(ak);
        var aSelK = state.selectedAuxIndex === ak && !(ak === 0 && state.orchLatched);
        auxAvailCur[ak] = aAvk ? 1.0 : 0.0;
        auxKeyLiftCur[ak] = (aSelK && !aSlamK) ? 1.0 : 0.0;
        auxKeyLiftVel[ak] = 0;
        auxKeyPressCur[ak] = aSlamK
          ? 1.0
          : (state.pressedAuxIndex === ak ? (aAvk ? 1.0 : 0.28) : 0.0);
        auxKeyHoverCur[ak] = (!aSlamK && state.hoveredAuxIndex === ak) ? 1.0 : 0.0;
      }
    }
    for (var ek = 0; ek < 8; ek++) {
      var lvk = levels[ek];
      effortPressCur[ek] = lvk && info.pressedEffort === lvk.effort ? 1.0 : 0.0;
      effortHoverCur[ek] = lvk && info.hoveredEffort === lvk.effort ? 1.0 : 0.0;
    }
    for (var ck = 0; ck < 4; ck++) {
      ctrlHoverCur[ck] = hovCtrlIdx === ck ? 1.0 : 0.0;
      ctrlPressCur[ck] = prsCtrlIdx === ck ? 1.0 : 0.0;
      ctrlPulseRemain[ck] = 0;
    }
    knobAngleCur = knobAngleTarget;
    knobAngleVel = 0;
    auxPageWaveActive = false;
    auxPageWaveElapsed = 0;
    onlyZeroGActive = false;
    idle = true;
  } else {
    idle = false;
  }

  updateTransforms();
}
