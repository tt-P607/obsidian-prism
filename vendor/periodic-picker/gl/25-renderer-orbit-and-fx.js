/* ============================================================================
 * 14. 对外公开方法契约实现（Apple 级 1:1 异步跟手旋转 + 0.88 动量滑停 + 100% 零泄漏销毁）
 * ============================================================================ */
function applyRubberBandOrbitStep(cur, delta, minVal, maxVal) {
  if (!Number.isFinite(delta) || Math.abs(delta) < 1e-8) return clamp(cur, minVal, maxVal);
  var softZone = 0.18;
  var atten = 1.0;
  if (delta > 0 && cur > maxVal - softZone) {
    var remHi = clamp((maxVal - cur) / softZone, 0.0, 1.0);
    atten = 0.16 + 0.84 * Math.pow(remHi, 1.35);
  } else if (delta < 0 && cur < minVal + softZone) {
    var remLo = clamp((cur - minVal) / softZone, 0.0, 1.0);
    atten = 0.16 + 0.84 * Math.pow(remLo, 1.35);
  }
  return clamp(cur + delta * atten, minVal, maxVal);
}

function setChassisOrbit(pitchRad, yawRad) {
  if (disposed) return;
  var nextP = clamp(Number(pitchRad) || 0, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX);
  var nextY = clamp(Number(yawRad) || 0, -ORBIT_YAW_LIMIT, ORBIT_YAW_LIMIT);
  var reducedNow = isMotionReduced();
  chassisInstVelPitch = reducedNow ? 0 : clamp((nextP - orbitPitchCur) * 28.0, -9.0, 9.0);
  chassisInstVelYaw = reducedNow ? 0 : clamp((nextY - orbitYawCur) * 28.0, -9.0, 9.0);
  orbitPitchCur = nextP;
  orbitYawCur = nextY;
  orbitTargetPitch = nextP;
  orbitTargetYaw = nextY;
  auxOrbitPitchCur = reducedNow
    ? nextP
    : clamp(nextP - chassisInstVelPitch * AUX_COORBIT_LAG_RATIO * 0.5, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX);
  auxOrbitYawCur = reducedNow
    ? nextY
    : clamp(nextY - chassisInstVelYaw * AUX_COORBIT_LAG_RATIO * 0.5, -ORBIT_YAW_LIMIT, ORBIT_YAW_LIMIT);
  orbitServoActive = false;
  orbitPitchVel = 0;
  orbitYawVel = 0;
  orbitMode = reducedNow ? 'idle' : 'direct';
  energizeZeroG(ZERO_G_DURATION);
  wakeAndRenderSync();
}

function addChassisOrbitDelta(dPitchRad, dYawRad) {
  if (disposed) return;
  var dp = Number(dPitchRad) || 0;
  var dy = Number(dYawRad) || 0;
  var nextP = applyRubberBandOrbitStep(orbitPitchCur, dp, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX);
  var nextY = applyRubberBandOrbitStep(orbitYawCur, dy, -ORBIT_YAW_LIMIT, ORBIT_YAW_LIMIT);
  var reducedNow = isMotionReduced();
  chassisInstVelPitch = reducedNow ? 0 : clamp((nextP - orbitPitchCur) * 42.0, -10.0, 10.0);
  chassisInstVelYaw = reducedNow ? 0 : clamp((nextY - orbitYawCur) * 42.0, -10.0, 10.0);
  orbitPitchCur = nextP;
  orbitYawCur = nextY;
  orbitTargetPitch = nextP;
  orbitTargetYaw = nextY;
  auxOrbitPitchCur = reducedNow
    ? nextP
    : clamp(nextP - chassisInstVelPitch * AUX_COORBIT_LAG_RATIO * 0.5, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX);
  auxOrbitYawCur = reducedNow
    ? nextY
    : clamp(nextY - chassisInstVelYaw * AUX_COORBIT_LAG_RATIO * 0.5, -ORBIT_YAW_LIMIT, ORBIT_YAW_LIMIT);
  orbitServoActive = false;
  orbitPitchVel = 0;
  orbitYawVel = 0;
  orbitMode = reducedNow ? 'idle' : 'direct';
  energizeZeroG(ZERO_G_DURATION);
  wakeAndRenderSync();
}

/**
 * V11 Apple 官网级 1:1 紧跟手旋转牵引：
 * - ORBIT_HYDRAULIC_COUPLE = 0.94 + wn = 38.0, zeta = 0.96 消除粘滞感，指哪转哪；
 * - 右侧副盘以 ~3.2% 优雅失重相位差共轨追随；
 * - 仅更新矩阵状态并调用异步 requestWake()，根除 pointermove 内同步 WebGL 重绘卡顿！
 */
function dragChassisOrbitDelta(dPitchRad, dYawRad) {
  if (disposed) return;
  var dp = Number(dPitchRad) || 0;
  var dy = Number(dYawRad) || 0;
  if (!orbitServoActive) {
    orbitTargetPitch = orbitPitchCur;
    orbitTargetYaw = orbitYawCur;
  }
  var prevTargetP = orbitTargetPitch;
  var prevTargetY = orbitTargetYaw;
  orbitTargetPitch = applyRubberBandOrbitStep(orbitTargetPitch, dp, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX);
  orbitTargetYaw = applyRubberBandOrbitStep(orbitTargetYaw, dy, -ORBIT_YAW_LIMIT, ORBIT_YAW_LIMIT);

  if (isMotionReduced()) {
    orbitPitchCur = orbitTargetPitch;
    orbitYawCur = orbitTargetYaw;
    auxOrbitPitchCur = orbitTargetPitch;
    auxOrbitYawCur = orbitTargetYaw;
    orbitServoActive = false;
    orbitPitchVel = 0;
    orbitYawVel = 0;
    orbitMode = 'idle';
    requestWake();
    return;
  }

  var effDp = orbitTargetPitch - prevTargetP;
  var effDy = orbitTargetYaw - prevTargetY;
  orbitPitchCur = clamp(orbitPitchCur + effDp * ORBIT_HYDRAULIC_COUPLE, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX);
  orbitYawCur = clamp(orbitYawCur + effDy * ORBIT_HYDRAULIC_COUPLE, -ORBIT_YAW_LIMIT, ORBIT_YAW_LIMIT);

  var auxCouple = ORBIT_HYDRAULIC_COUPLE * (1.0 - AUX_COORBIT_LAG_RATIO * 2.2);
  auxOrbitPitchCur = clamp(auxOrbitPitchCur + effDp * auxCouple, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX);
  auxOrbitYawCur = clamp(auxOrbitYawCur + effDy * auxCouple, -ORBIT_YAW_LIMIT, ORBIT_YAW_LIMIT);

  orbitPitchVel = clamp(orbitPitchVel * 0.42 + (effDp / 0.016) * 0.58, -5.2, 5.2);
  orbitYawVel = clamp(orbitYawVel * 0.42 + (effDy / 0.016) * 0.58, -5.2, 5.2);
  chassisInstVelPitch = clamp(orbitPitchVel, -5.5, 5.5);
  chassisInstVelYaw = clamp(orbitYawVel, -5.5, 5.5);
  auxPhaseLiftY = clamp(-chassisInstVelYaw * 0.015, -0.038, 0.038);

  orbitServoActive = true;
  orbitMode = 'servo';
  onlyZeroGActive = false;
  energizeZeroG(ZERO_G_DURATION);
  recomputePointerTargets();
  updateTransforms();
  requestWake();
}

/**
 * V11 松手 0.88 高权重动量惯性滑停（damping ≈ 6.0）：
 * 顺滑指数阻尼自然滑停，并严格保证在 < 160 帧内完全停稳收敛至 isIdle() === true！
 */
function endChassisOrbitDrag(optVelPitch, optVelYaw) {
  if (disposed) return;
  var hadServo = orbitServoActive;
  orbitServoActive = false;

  if (isMotionReduced()) {
    orbitPitchVel = 0;
    orbitYawVel = 0;
    orbitTargetPitch = orbitPitchCur;
    orbitTargetYaw = orbitYawCur;
    auxOrbitPitchCur = orbitPitchCur;
    auxOrbitYawCur = orbitYawCur;
    orbitMode = 'idle';
    requestWake();
    return;
  }

  var remLagP = hadServo ? (orbitTargetPitch - orbitPitchCur) : 0;
  var remLagY = hadServo ? (orbitTargetYaw - orbitYawCur) : 0;
  var internalVelP = orbitPitchVel * 0.90 + remLagP * 6.0;
  var internalVelY = orbitYawVel * 0.90 + remLagY * 6.0;

  var carryVelP = (optVelPitch !== undefined && Number.isFinite(Number(optVelPitch)))
    ? (Number(optVelPitch) * 0.88 + internalVelP * 0.12)
    : internalVelP;
  var carryVelY = (optVelYaw !== undefined && Number.isFinite(Number(optVelYaw)))
    ? (Number(optVelYaw) * 0.88 + internalVelY * 0.12)
    : internalVelY;
  carryVelP = clamp(carryVelP, -4.8, 4.8);
  carryVelY = clamp(carryVelY, -4.8, 4.8);

  orbitTargetPitch = orbitPitchCur;
  orbitTargetYaw = orbitYawCur;

  /* 封顶失重余振窗口 <= ZERO_G_FLING_CAP (2.02s ≈ 126 帧)，100% 严保 < 160 帧内回到 isIdle() === true */
  if (zeroGRemainSec > ZERO_G_FLING_CAP) {
    zeroGRemainSec = ZERO_G_FLING_CAP;
  }

  if (Math.hypot(carryVelP, carryVelY) < 0.008) {
    orbitPitchVel = 0;
    orbitYawVel = 0;
    orbitMode = 'idle';
    energizeZeroG(Math.min(1.45, ZERO_G_FLING_CAP));
    if (zeroGRemainSec > ZERO_G_FLING_CAP) zeroGRemainSec = ZERO_G_FLING_CAP;
    requestWake();
    return;
  }

  orbitPitchVel = carryVelP;
  orbitYawVel = carryVelY;
  orbitMode = 'fling';
  energizeZeroG(ZERO_G_FLING_CAP);
  if (zeroGRemainSec > ZERO_G_FLING_CAP) zeroGRemainSec = ZERO_G_FLING_CAP;
  requestWake();
}

function flingChassisOrbit(velPitch, velYaw) {
  if (disposed) return;
  orbitServoActive = false;
  var vp = clamp(Number(velPitch) || 0, -4.8, 4.8);
  var vy = clamp(Number(velYaw) || 0, -4.8, 4.8);
  orbitTargetPitch = orbitPitchCur;
  orbitTargetYaw = orbitYawCur;
  if (isMotionReduced() || Math.hypot(vp, vy) < 0.010) {
    orbitPitchVel = 0;
    orbitYawVel = 0;
    orbitMode = 'idle';
    wakeAndRenderSync();
    return;
  }
  orbitPitchVel = vp;
  orbitYawVel = vy;
  orbitMode = 'fling';
  energizeZeroG(ZERO_G_FLING_CAP);
  if (zeroGRemainSec > ZERO_G_FLING_CAP) zeroGRemainSec = ZERO_G_FLING_CAP;
  wakeAndRenderSync();
}

function resetChassisOrbit() {
  if (disposed) return;
  orbitServoActive = false;
  orbitTargetPitch = 0;
  orbitTargetYaw = 0;
  if (
    isMotionReduced() ||
    (Math.hypot(orbitPitchCur, orbitYawCur) < 1e-5 && Math.hypot(auxOrbitPitchCur, auxOrbitYawCur) < 1e-5)
  ) {
    orbitPitchCur = 0;
    orbitYawCur = 0;
    orbitPitchVel = 0;
    orbitYawVel = 0;
    auxOrbitPitchCur = 0;
    auxOrbitYawCur = 0;
    auxOrbitPitchVel = 0;
    auxOrbitYawVel = 0;
    auxPhaseLiftY = 0;
    orbitMode = 'idle';
    updateTransforms();
    recomputePointerTargets();
    if (isEffectivelyPaused()) {
      pendingRenderWhilePaused = true;
    } else {
      renderFrame();
    }
    return;
  }
  orbitMode = 'reset';
  energizeZeroG(ZERO_G_FLING_CAP);
  wakeAndRenderSync();
}

function getChassisOrbit() {
  return {
    pitch: orbitPitchCur,
    yaw: orbitYawCur,
    auxPitch: auxOrbitPitchCur,
    auxYaw: auxOrbitYawCur,
    isRotated: Math.hypot(orbitPitchCur, orbitYawCur) > 0.008,
  };
}

function triggerIntroWake() {
  if (disposed) return;
  if (isMotionReduced()) {
    introActive = false;
    sweepWaveWeight = 0.0;
    if (isEffectivelyPaused()) {
      pendingRenderWhilePaused = true;
    } else {
      renderFrame();
    }
    return;
  }
  introActive = true;
  introElapsed = 0.0;
  sweepWaveX = -12.4;
  sweepWaveWeight = 0.05;
  shadowDirty = true;
  energizeZeroG(ZERO_G_DURATION);
  /* 异步合并至下一 VSync 帧启动入场动画，避免 open() 同毫秒内紧跟 setState() 再同步重绘第 4 遍整帧 */
  requestWake();
}

function triggerWaveRipple(originZ, strength) {
  if (disposed || isMotionReduced()) return;
  var ox = 0.0;
  var oz = 0.38;
  var resolved = false;
  if (originZ === 'prism-wave') {
    ox = ARTISAN_WAVE_X;
    oz = ROW1_Z;
    resolved = true;
  } else if (originZ && typeof originZ === 'object') {
    if (Number.isFinite(Number(originZ.x)) && Number.isFinite(Number(originZ.z))) {
      ox = Number(originZ.x);
      oz = Number(originZ.z);
      resolved = true;
    } else if (originZ.auxIndex !== undefined && originZ.auxIndex !== null) {
      var objAuxIdx = clamp(Math.round(Number(originZ.auxIndex)), 0, AUX_SLOT_COUNT - 1);
      if (Number.isFinite(objAuxIdx) && auxSlotCoords[objAuxIdx]) {
        ox = auxSlotCoords[objAuxIdx].x;
        oz = auxSlotCoords[objAuxIdx].z;
        resolved = true;
      }
    } else if (originZ.z !== undefined && originZ.z !== null) {
      var objZIdx = slotIndexByZ.get(Number(originZ.z));
      if (objZIdx !== undefined) {
        ox = slotCoords[objZIdx].x;
        oz = slotCoords[objZIdx].z;
        resolved = true;
      }
    }
  } else if (typeof originZ === 'string' && /^aux[-:]?\d+$/i.test(originZ)) {
    var mAux = parseInt(originZ.replace(/\D+/g, ''), 10);
    if (mAux >= 0 && mAux < AUX_SLOT_COUNT) {
      ox = auxSlotCoords[mAux].x;
      oz = auxSlotCoords[mAux].z;
      resolved = true;
    }
  } else if (typeof originZ === 'string' && originZ.trim()) {
    var lowOrigin = originZ.trim().toLowerCase();
    for (var amIdx = 0; amIdx < AUX_SLOT_COUNT; amIdx++) {
      var amSlot = state.auxModels[amIdx] || DEFAULT_AUX_MODELS[amIdx];
      if (amSlot && String(amSlot.id || '').toLowerCase() === lowOrigin) {
        ox = auxSlotCoords[amIdx].x;
        oz = auxSlotCoords[amIdx].z;
        resolved = true;
        break;
      }
    }
  }

  if (!resolved) {
    var targetZ = originZ !== undefined && originZ !== null ? originZ : state.selectedZ;
    var oIdx = slotIndexByZ.get(targetZ);
    if (oIdx === undefined && targetZ !== null && targetZ !== undefined) {
      oIdx = slotIndexByZ.get(Number(targetZ));
    }
    if (oIdx !== undefined) {
      ox = slotCoords[oIdx].x;
      oz = slotCoords[oIdx].z;
    } else if (enableAuxPad && state.selectedAuxIndex !== null && state.selectedAuxIndex !== undefined) {
      var selA = clamp(Math.round(Number(state.selectedAuxIndex)), 0, AUX_SLOT_COUNT - 1);
      ox = auxSlotCoords[selA].x;
      oz = auxSlotCoords[selA].z;
    }
  }

  var amp = clamp(strength === undefined ? 1.0 : Number(strength) || 1.0, 0.15, 1.6);
  if (waveRipples.length >= 2) {
    waveRipples.shift();
  }
  waveRipples.push({ ox: ox, oz: oz, elapsed: 0.0, strength: amp });
  shadowDirty = true;
  keycapInstanceDirty = true;
  energizeZeroG(ZERO_G_DURATION);
  wakeAndRenderSync();
}

function applyHardwareStatePatch(patch) {
  if (!patch || typeof patch !== 'object') return false;
  var cur = state.hardwareState;
  var changed = false;
  if (patch.muted !== undefined) {
    var nextMuted = Boolean(patch.muted);
    if (cur.muted !== nextMuted) {
      cur.muted = nextMuted;
      state.topControls.muted = nextMuted;
      knobAngleTarget = (nextMuted ? 0.48 : -0.38) + knobSpinOffset;
      changed = true;
    }
  }
  var rawHov = patch.hoveredControl !== undefined ? patch.hoveredControl : patch.hoveredBtn;
  if (rawHov !== undefined) {
    var nextHov = rawHov ? String(rawHov) : null;
    if (cur.hoveredControl !== nextHov) {
      cur.hoveredControl = nextHov;
      state.topControls.hoveredBtn = nextHov;
      changed = true;
    }
  }
  var rawPrs = patch.pressedControl !== undefined ? patch.pressedControl : patch.pressedBtn;
  if (rawPrs !== undefined) {
    var nextPrs = rawPrs ? String(rawPrs) : null;
    if (cur.pressedControl !== nextPrs) {
      cur.pressedControl = nextPrs;
      state.topControls.pressedBtn = nextPrs;
      changed = true;
    }
  }
  return changed;
}

function setHardwareState(patch, setOpts) {
  if (disposed) return;
  if (!applyHardwareStatePatch(patch)) return;
  if ((setOpts && setOpts.deferRender === true) || (patch && patch.deferRender === true)) {
    onlyZeroGActive = false;
    requestWake();
  } else {
    wakeAndRenderSync();
  }
}

function triggerControlPress(action) {
  if (disposed) return;
  var cIdx = resolveControlIndex(action);
  if (cIdx < 0) return;
  if (isMotionReduced()) {
    if (isEffectivelyPaused()) pendingRenderWhilePaused = true;
    else renderFrame();
    return;
  }
  ctrlPulseRemain[cIdx] = CTRL_PULSE_DURATION;
  if (cIdx === 2) {
    knobAngleVel += state.hardwareState.muted ? 2.4 : -2.4;
  }
  shadowDirty = true;
  wakeAndRenderSync();
}

function rotateKnobStep(deltaSteps) {
  if (disposed) return;
  var stepNum = Number(deltaSteps);
  if (!Number.isFinite(stepNum) || stepNum === 0) return;
  knobSpinOffset += stepNum * (Math.PI / 6);
  knobAngleTarget = (state.hardwareState && state.hardwareState.muted ? 0.48 : -0.38) + knobSpinOffset;
  shadowDirty = true;
  if (isMotionReduced()) {
    knobAngleCur = knobAngleTarget;
    knobAngleVel = 0;
    if (isEffectivelyPaused()) pendingRenderWhilePaused = true;
    else renderFrame();
    return;
  }
  knobAngleVel += stepNum * 4.2;
  wakeAndRenderSync();
}

function triggerBlindKeyPress(slotZ) {
  if (disposed) return;
  var idx = slotIndexByZ.get(Number(slotZ));
  if (idx === undefined) return;
  if (isMotionReduced()) {
    if (isEffectivelyPaused()) pendingRenderWhilePaused = true;
    else renderFrame();
    return;
  }
  blindTapIdx = idx;
  blindTapRemain = BLIND_TAP_DURATION;
  shadowDirty = true;
  wakeAndRenderSync();
}

function triggerEnergyPulse(levelNorm) {
  if (disposed || isMotionReduced()) return;
  var lv = levelNorm === undefined ? 0.78 : clamp(Number(levelNorm) || 0.5, 0.0, 1.0);
  energyPulseActive = true;
  energyPulseElapsed = 0.0;
  energyPulseAmp = 0.58 + 0.42 * lv;
  energyPulseVal = 0.18 * energyPulseAmp;
  energizeZeroG(ZERO_G_DURATION);
  wakeAndRenderSync();
}

function resize(nextCssW, nextCssH, nextDpr, optBoundsRect, resizeOpts) {
  if (disposed) return;
  var prevCssW = cssWidth, prevCssH = cssHeight, prevDpr = dpr;
  cssWidth = Math.max(64, Number(nextCssW) || cssWidth || 1040);
  cssHeight = Math.max(48, Number(nextCssH) || cssHeight || 552);
  var rawDpr = Math.min(1.5, Math.max(1, Number(nextDpr) || 1));
  var effDpr = (cssWidth * rawDpr > 1800) ? Math.min(rawDpr, 1.35) : rawDpr;
  var maxPixels = 2200000;
  var rawPixels = cssWidth * cssHeight * effDpr * effDpr;
  if (rawPixels > maxPixels) effDpr *= Math.sqrt(maxPixels / rawPixels);
  dpr = effDpr;
  if (optBoundsRect && typeof optBoundsRect === 'object') {
    cachedCanvasRect = { left: Number(optBoundsRect.left) || 0, top: Number(optBoundsRect.top) || 0, width: cssWidth, height: cssHeight };
    if (canvas) lastCanvasRectFn = canvas.getBoundingClientRect;
  } else if (cachedCanvasRect) {
    cachedCanvasRect.width = cssWidth; cachedCanvasRect.height = cssHeight;
  } else {
    readCanvasCssRect(true);
    if (cachedCanvasRect) { cachedCanvasRect.width = cssWidth; cachedCanvasRect.height = cssHeight; }
  }
  var targetW = Math.max(1, Math.round(cssWidth * dpr)), targetH = Math.max(1, Math.round(cssHeight * dpr)), canvasResized = false;
  if (canvas) {
    if (canvas.width !== targetW) { canvas.width = targetW; canvasResized = true; }
    if (canvas.height !== targetH) { canvas.height = targetH; canvasResized = true; }
  }
  if (hasInitialRender && !canvasResized && prevCssW === cssWidth && prevCssH === cssHeight && prevDpr === dpr) return;
  updateTransforms(); recomputePointerTargets();
  if (hasInitialRender && isEffectivelyPaused()) { pendingRenderWhilePaused = true; }
  else if (hasInitialRender && root && typeof root.requestAnimationFrame === 'function' && ((resizeOpts && resizeOpts.deferRender === true) || !canvasResized)) {
    pendingRenderWhilePaused = true; scheduleAnimLoop(true);
  } else { renderFrame(); }
}
