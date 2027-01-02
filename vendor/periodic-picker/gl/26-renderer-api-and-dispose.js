function normalizeOptionalIndex(val) {
  if (val === null || val === undefined || val === '') return null;
  var n = Number(val);
  if (!Number.isFinite(n)) return null;
  var idx = Math.round(n);
  return (idx >= 0 && idx < AUX_SLOT_COUNT) ? idx : null;
}

function setState(nextState, setOpts) {
  if (disposed || !nextState) return;
  var prevSelectedZ = state.selectedZ;
  var prevHoveredZ = state.hoveredZ;
  var prevSelectedAux = state.selectedAuxIndex;
  var prevHoveredAux = state.hoveredAuxIndex;
  var prevOrchLatched = Boolean(state.orchLatched);
  var prevAuxPage = state.auxPage;
  var prevEffortTier = resolveEffortTier(state.deckInfo);
  var wasSlamGlobal = isConfirmSlamActiveGlobal();

  if (nextState.targetFps !== undefined) {
    if (nextState.targetFps === null || nextState.targetFps === '') {
      explicitTargetFps = null;
    } else {
      explicitTargetFps = normalizeTargetFps(nextState.targetFps);
    }
    if (oledPainter && typeof oledPainter.setTargetFps === 'function') {
      oledPainter.setTargetFps(explicitTargetFps);
    }
  }
  if (nextState.motionLevel !== undefined) {
    if (nextState.motionLevel === null || nextState.motionLevel === '') {
      explicitMotionLevel = null;
    } else {
      explicitMotionLevel = normalizeMotionLevel(nextState.motionLevel);
    }
    if (oledPainter && typeof oledPainter.setMotionLevel === 'function') {
      oledPainter.setMotionLevel(explicitMotionLevel);
    }
    ensureShadowMapSize(resolveTargetShadowMapSize());
  }
  if (nextState.reducedMotion !== undefined) {
    state.reducedMotion = Boolean(nextState.reducedMotion);
    ensureShadowMapSize(resolveTargetShadowMapSize());
  }
  if (nextState.paused !== undefined) {
    setPaused(Boolean(nextState.paused));
  }

  var reducedNow = isMotionReduced();

  if (nextState.themeProfile) {
    state.themeProfile = Object.assign({}, state.themeProfile, nextState.themeProfile);
    keycapInstanceDirty = true;
  }
  if (nextState.orchLatched !== undefined) {
    state.orchLatched = Boolean(nextState.orchLatched);
  }
  if (nextState.availableByZ !== undefined) {
    state.availableByZ = nextState.availableByZ;
    keycapInstanceDirty = true;
    if (!hasSyncedInitialAvail || reducedNow) {
      hasSyncedInitialAvail = true;
      for (var initSi = 0; initSi < slotCount; initSi++) {
        var initSl = slots[initSi];
        var initZVal = initSl.slotZ !== undefined ? initSl.slotZ : initSl.z;
        slotAvailCur[initSi] = (isSlotAvailable(initZVal) || isSlotAvailable(initSl.z)) ? 1.0 : 0.0;
      }
    }
  }
  if (nextState.auxModels !== undefined) {
    state.auxModels = normalizeAuxModels(nextState.auxModels);
    keycapInstanceDirty = true;
    if ((!hasSyncedInitialAuxAvail && !state.orchLatched && !prevOrchLatched) || reducedNow) {
      hasSyncedInitialAuxAvail = true;
      for (var syncAi = 0; syncAi < AUX_SLOT_COUNT; syncAi++) {
        var syncASlot = state.auxModels[syncAi] || DEFAULT_AUX_MODELS[syncAi];
        auxAvailCur[syncAi] = syncASlot && syncASlot.available ? 1.0 : 0.0;
      }
    } else {
      hasSyncedInitialAuxAvail = true;
    }
  }
  if (nextState.auxPageCount !== undefined) {
    state.auxPageCount = Math.max(1, Math.floor(Number(nextState.auxPageCount) || 1));
  }
  if (nextState.auxPage !== undefined) {
    var nextPageNum = Math.max(0, Math.floor(Number(nextState.auxPage) || 0));
    if (nextState.auxPageCount !== undefined) {
      nextPageNum = clamp(nextPageNum, 0, Math.max(0, state.auxPageCount - 1));
    } else if (nextPageNum >= state.auxPageCount) {
      state.auxPageCount = nextPageNum + 1;
    }
    state.auxPage = nextPageNum;
  }
  if (state.auxPage !== prevAuxPage) {
    shadowDirty = true;
    lastAuxAtlasSig = '';
    keycapInstanceDirty = true;
    if (reducedNow) {
      auxPageWaveActive = false;
      auxPageWaveElapsed = 0;
    } else {
      auxPageWaveActive = true;
      auxPageWaveElapsed = 0;
      auxPageWaveDir = state.auxPage > prevAuxPage ? 1 : -1;
    }
  }
  if (nextState.stageMode !== undefined) {
    var nextStageModeVal = nextState.stageMode === 'drawer' ? 'drawer' : 'fullscreen';
    if (nextStageModeVal !== state.stageMode) {
      state.stageMode = nextStageModeVal;
      shadowDirty = true;
    }
  }
  if (nextState.selectedZ !== undefined) {
    state.selectedZ = nextState.selectedZ;
  }
  if (nextState.selectedAuxIndex !== undefined) {
    state.selectedAuxIndex = normalizeOptionalIndex(nextState.selectedAuxIndex);
  }

  /* V12 `#0 Orch` 机械自锁防升空铁律：锁存态下 #0 槽永不浮空，全场保持唯一主核键悬浮 */
  if (state.orchLatched && state.selectedAuxIndex === 0) {
    state.selectedAuxIndex = null;
    auxKeyLiftCur[0] = 0.0;
    auxKeyLiftVel[0] = 0.0;
  }

  /* 主盘元素键与右侧 2×3 副盘扩展键全局单选互锁契约 */
  if (
    nextState.selectedAuxIndex !== undefined &&
    state.selectedAuxIndex !== null &&
    !(nextState.selectedZ !== undefined && nextState.selectedZ !== null)
  ) {
    state.selectedZ = null;
  } else if (
    nextState.selectedZ !== undefined &&
    state.selectedZ !== null &&
    !(nextState.selectedAuxIndex !== undefined && normalizeOptionalIndex(nextState.selectedAuxIndex) !== null && !(state.orchLatched && normalizeOptionalIndex(nextState.selectedAuxIndex) === 0))
  ) {
    state.selectedAuxIndex = null;
  }

  if (nextState.hoveredZ !== undefined) {
    state.hoveredZ = nextState.hoveredZ;
  }
  if (nextState.pressedZ !== undefined) {
    state.pressedZ = nextState.pressedZ;
  }
  if (nextState.confirmSlamZ !== undefined) {
    state.confirmSlamZ = nextState.confirmSlamZ;
  }
  if (nextState.hoveredAuxIndex !== undefined) {
    state.hoveredAuxIndex = normalizeOptionalIndex(nextState.hoveredAuxIndex);
  }
  if (nextState.pressedAuxIndex !== undefined) {
    state.pressedAuxIndex = normalizeOptionalIndex(nextState.pressedAuxIndex);
  }
  if (nextState.confirmSlamAuxIndex !== undefined) {
    state.confirmSlamAuxIndex = normalizeOptionalIndex(nextState.confirmSlamAuxIndex);
  }
  if (nextState.confirmSlamActive !== undefined) {
    state.confirmSlamActive = Boolean(nextState.confirmSlamActive);
  }
  if (nextState.lockedShakeZ !== undefined) {
    state.lockedShakeZ = nextState.lockedShakeZ;
  }
  if (nextState.lockedShakeAuxIndex !== undefined) {
    var rawAuxShake = nextState.lockedShakeAuxIndex;
    if (rawAuxShake === null || rawAuxShake === undefined || rawAuxShake === '') {
      state.lockedShakeAuxIndex = null;
      auxShakeActiveIdx = -1;
      auxShakeProgress = 1.0;
    } else if (typeof rawAuxShake === 'object') {
      var objShakeIdx = normalizeOptionalIndex(
        rawAuxShake.auxIndex !== undefined ? rawAuxShake.auxIndex : rawAuxShake.index
      );
      if (objShakeIdx !== null) {
        state.lockedShakeAuxIndex = rawAuxShake;
        if (rawAuxShake.progress === undefined) {
          auxShakeActiveIdx = objShakeIdx;
          auxShakeProgress = reducedNow ? 1.0 : 0.14;
        }
      } else {
        state.lockedShakeAuxIndex = null;
      }
    } else {
      var numShakeIdx = normalizeOptionalIndex(rawAuxShake);
      state.lockedShakeAuxIndex = numShakeIdx;
      if (numShakeIdx !== null) {
        auxShakeActiveIdx = numShakeIdx;
        auxShakeProgress = reducedNow ? 1.0 : 0.14;
      } else {
        auxShakeActiveIdx = -1;
        auxShakeProgress = 1.0;
      }
    }
  }
  if (nextState.deckInfo !== undefined) {
    state.deckInfo = nextState.deckInfo;
  }
  if (nextState.topControls) {
    state.topControls = Object.assign({}, state.topControls, nextState.topControls);
    applyHardwareStatePatch(nextState.topControls);
  }
  if (nextState.hardwareState) {
    applyHardwareStatePatch(nextState.hardwareState);
  }

  /* V12 `#0 Orch` 机械自锁行程响应：按下瞬间越过机械咔哒触发点 (~78% 行程 < -0.10U)，随后二阶卡簧锁死至 -0.135U */
  if (prevOrchLatched !== state.orchLatched) {
    auxKeyLiftCur[0] = 0.0;
    auxKeyLiftVel[0] = 0.0;
    if (reducedNow) {
      orchLatchCur = state.orchLatched ? 1.0 : 0.0;
      orchLatchVel = 0.0;
    } else if (state.orchLatched) {
      if (orchLatchCur < 0.78) orchLatchCur = 0.78;
      orchLatchVel = 1.8;
      if (!isConfirmSlamActiveGlobal()) {
        energizeZeroG(1.80);
      }
    } else {
      if (orchLatchCur > 0.28) orchLatchCur = 0.28;
      orchLatchVel = -2.2;
      if (!isConfirmSlamActiveGlobal()) {
        energizeZeroG(1.65);
      }
    }
  } else if (reducedNow) {
    orchLatchCur = state.orchLatched ? 1.0 : 0.0;
    orchLatchVel = 0.0;
  }

  var nextEffortTier = resolveEffortTier(state.deckInfo);
  effortTierCur = nextEffortTier;
  if (reducedNow) {
    effortLiftHeightCur = EFFORT_TIER_LIFTS[nextEffortTier];
    effortLiftHeightVel = 0;
  }

  var selectionChanged = (prevSelectedZ !== state.selectedZ) || (prevSelectedAux !== state.selectedAuxIndex);
  if (selectionChanged) {
    fltLiftPitch = 0;
    fltLiftRoll = 0;
    fltLiftYaw = 0;
    fltLiftMagX = 0;
    fltLiftMagZ = 0;
    liftPitchCur *= 0.20;
    liftRollCur *= 0.20;
    liftYawCur *= 0.20;
    liftMagXCur *= 0.20;
    liftMagZCur *= 0.20;
    liftPitchVel = 0;
    liftRollVel = 0;
    liftYawVel = 0;
    liftMagXVel = 0;
    liftMagZVel = 0;
    if ((state.selectedZ !== null || state.selectedAuxIndex !== null) && !isConfirmSlamActiveGlobal()) {
      energizeZeroG(ZERO_G_DURATION);
    }
  } else if (prevEffortTier !== nextEffortTier && !isConfirmSlamActiveGlobal()) {
    energizeZeroG(ZERO_G_DURATION);
  } else if (
    ((prevHoveredZ !== state.hoveredZ && state.hoveredZ !== null) ||
     (prevHoveredAux !== state.hoveredAuxIndex && state.hoveredAuxIndex !== null)) &&
    !isConfirmSlamActiveGlobal()
  ) {
    energizeZeroG(0.85);
  }

  var nowSlamGlobal = isConfirmSlamActiveGlobal();
  if (!wasSlamGlobal && nowSlamGlobal) {
    fltLiftPitch = 0;
    fltLiftRoll = 0;
    fltLiftYaw = 0;
    fltLiftMagX = 0;
    fltLiftMagZ = 0;
    liftPitchCur *= 0.12;
    liftRollCur *= 0.12;
    liftYawCur *= 0.12;
    liftMagXCur *= 0.12;
    liftMagZCur *= 0.12;
    liftPitchVel = 0;
    liftRollVel = 0;
    liftYawVel = 0;
    liftMagXVel = 0;
    liftMagZVel = 0;
    zeroGRemainSec = 0;
    zeroGEnvCur = 0;

    var slamTargetZ = state.confirmSlamZ !== null && state.confirmSlamZ !== undefined
      ? state.confirmSlamZ
      : state.selectedZ;
    var slamIdx = slotIndexByZ.get(slamTargetZ);
    if (slamIdx !== undefined && !reducedNow) {
      if (keyLiftCur[slamIdx] > 0.05) {
        keyLiftVel[slamIdx] = -15.5;
      }
    }

    var slamTargetAux = state.confirmSlamAuxIndex !== null && state.confirmSlamAuxIndex !== undefined
      ? state.confirmSlamAuxIndex
      : state.selectedAuxIndex;
    if (slamTargetAux !== null && slamTargetAux !== undefined && slamTargetAux >= 0 && slamTargetAux < AUX_SLOT_COUNT && !reducedNow) {
      if (auxKeyLiftCur[slamTargetAux] > 0.05) {
        auxKeyLiftVel[slamTargetAux] = -15.5;
      }
    }
  }

  if (prevSelectedZ !== state.selectedZ && state.selectedZ !== null && !nowSlamGlobal) {
    var sIdx = slotIndexByZ.get(state.selectedZ);
    if (sIdx !== undefined && keyLiftCur[sIdx] === 0 && !reducedNow) {
      keyLiftCur[sIdx] = 0.32;
    }
  }
  if (enableAuxPad && prevSelectedAux !== state.selectedAuxIndex && state.selectedAuxIndex !== null && !nowSlamGlobal) {
    var saIdx = state.selectedAuxIndex;
    if (saIdx >= 0 && saIdx < AUX_SLOT_COUNT && auxKeyLiftCur[saIdx] === 0 && !reducedNow) {
      auxKeyLiftCur[saIdx] = 0.32;
    }
  }
  if (setOpts && setOpts.deferRender === true) {
    recomputePointerTargets();
    requestWake();
  } else {
    wakeAndRenderSync();
  }
}

function setPointerClient(clientX, clientY, inside) {
  if (disposed) return;
  var cx = Number(clientX);
  var cy = Number(clientY);
  var isInside = inside !== false && Number.isFinite(cx) && Number.isFinite(cy);
  var wasIdle = idle;
  var pointerDeltaPx = (Number.isFinite(lastClientX) && Number.isFinite(lastClientY) && lastClientX > -9000)
    ? Math.hypot(cx - lastClientX, cy - lastClientY)
    : Infinity;
  if (isInside && lastClientInside && pointerMode === 'client' && pointerDeltaPx <= 2.5) return;

  pointerMode = 'client';
  lastClientInside = isInside;
  lastClientX = cx;
  lastClientY = cy;
  updatePrismFocusPosition();
  recomputePointerTargets();

  /* 鼠标明确离开画布 (inside=false) 且无全局大动效时，收束微浮剩余时间使重镇纸干净归位 0fps */
  if (!isInside && !introActive && !energyPulseActive && waveRipples.length === 0 && !auxPageWaveActive && orbitMode === 'idle' && !orbitServoActive) {
    zeroGRemainSec = 0;
    zeroGEnvCur = 0;
  }

  /* 远处 (> radiusPx，如 >300px) 指针移动且弹簧已静止：
   * 100% 保持 0 rAF、idle === true 休眠（零同步 WebGL 重绘阻塞 pointermove）！ */
  if (!nearTrackingActive && isMagneticSpringAtRest() && idle) {
    return;
  }

  if (isMotionReduced()) {
    if (isEffectivelyPaused()) {
      pendingRenderWhilePaused = true;
      cancelAnimLoop();
      return;
    }
    advanceSprings(0.016);
    renderFrame();
    cancelAnimLoop();
    return;
  }

  if (isInside && nearTrackingActive && (wasIdle || pointerDeltaPx > 2.5)) {
    onlyZeroGActive = false;
    energizeZeroG(ZERO_G_DURATION);
  }

  if (wasIdle && nearTrackingActive) {
    fltLiftPitch = tgtLiftPitch * 0.90;
    fltLiftRoll = tgtLiftRoll * 0.90;
    fltLiftYaw = tgtLiftYaw * 0.90;
    fltLiftMagX = tgtLiftMagX * 0.90;
    fltLiftMagZ = tgtLiftMagZ * 0.90;

    liftPitchCur += (tgtLiftPitch - liftPitchCur) * 0.28;
    liftRollCur += (tgtLiftRoll - liftRollCur) * 0.28;
    liftYawCur += (tgtLiftYaw - liftYawCur) * 0.28;
    liftMagXCur += (tgtLiftMagX - liftMagXCur) * 0.28;
    liftMagZCur += (tgtLiftMagZ - liftMagZCur) * 0.28;

    liftPitchVel = (tgtLiftPitch - liftPitchCur) * 9.5;
    liftRollVel = (tgtLiftRoll - liftRollCur) * 9.5;
    liftYawVel = (tgtLiftYaw - liftYawCur) * 9.5;
    liftMagXVel = (tgtLiftMagX - liftMagXCur) * 10.0;
    liftMagZVel = (tgtLiftMagZ - liftMagZCur) * 10.0;
    updateTransforms();
  }

  requestWake();
}

function setPointerNorm(nx, ny, inside) {
  if (disposed) return;
  pointerMode = 'norm';
  if (inside === false) {
    pointerTargetX = 0;
    pointerTargetY = 0;
  } else {
    pointerTargetX = clamp(Number(nx) || 0, -1.6, 1.6);
    pointerTargetY = clamp(Number(ny) || 0, -1.6, 1.6);
    energizeZeroG(ZERO_G_DURATION);
  }
  recomputePointerTargets();
  requestWake();
}

function showSessionSyncedBadge(label, durationMs) {
  if (disposed) return;
  var painter = ensureOledPainter();
  if (painter && typeof painter.showSessionSyncedBadge === 'function') {
    painter.showSessionSyncedBadge(label, durationMs, animClockMs);
    lastOledSig = '';
    lastOledDiscreteSig = '';
    lastOledCoreSig = '';
    lastOledUploadMs = -1;
    oledPendingFlush = false;
    wakeAndRenderSync();
  }
}

function releaseCaches() {
  if (oledPainter && typeof oledPainter.releaseCaches === 'function') {
    try {
      oledPainter.releaseCaches();
    } catch (_rcErr) {}
  }
}

function getPerfStats() {
  var curMotion = resolveMotionLevel();
  var curFps = resolveTargetFps();
  var curShadowSize = (glObjs && glObjs.shadowPass && glObjs.shadowPass.size)
    ? glObjs.shadowPass.size
    : activeShadowMapSize;
  return {
    shadowDraws: perfStats.shadowDraws,
    shadowSkips: perfStats.shadowSkips,
    frameDraws: perfStats.frameDraws,
    dynMeshRebuilds: perfStats.dynMeshRebuilds,
    dpr: dpr,
    shadowMapSize: curShadowSize,
    targetFps: curFps,
    motionLevel: curMotion,
    paused: isEffectivelyPaused(),
    idle: Boolean(idle || disposed),
  };
}

function step(dtSec) {
  if (disposed) return true;
  advanceSprings(dtSec);
  renderFrame();
  if (idle) {
    cancelAnimLoop();
  }
  return idle;
}

function isIdle() {
  return Boolean(idle || disposed);
}

function getRendererMode() {
  return rendererMode;
}

function dispose() {
  if (disposed) return;
  disposed = true;
  idle = true;
  pendingRenderWhilePaused = false;
  cancelAnimLoop();

  if (visibilityListenerBound && doc && typeof doc.removeEventListener === 'function') {
    try {
      doc.removeEventListener('visibilitychange', onVisibilityChange, false);
    } catch (_visRemErr) {}
    visibilityListenerBound = false;
  }
  if (attrMutationObserver && typeof attrMutationObserver.disconnect === 'function') {
    try {
      attrMutationObserver.disconnect();
    } catch (_moDiscErr) {}
    attrMutationObserver = null;
  }

  fltLiftPitch = 0;
  fltLiftRoll = 0;
  fltLiftYaw = 0;
  fltLiftMagX = 0;
  fltLiftMagZ = 0;
  liftPitchVel = 0;
  liftRollVel = 0;
  liftYawVel = 0;
  liftMagXVel = 0;
  liftMagZVel = 0;
  orbitServoActive = false;
  orbitPitchVel = 0;
  orbitYawVel = 0;
  auxOrbitPitchVel = 0;
  auxOrbitYawVel = 0;
  gyroPitchVel = 0;
  gyroRollVel = 0;
  gyroYawVel = 0;
  effortLiftHeightVel = 0;
  neighborSympathyVel = 0;
  waveRipples.length = 0;
  auxPageWaveActive = false;
  auxPageWaveElapsed = 0;
  shadowDirty = true;
  shadowDeferredByDrag = false;
  onlyZeroGActive = false;
  lastShadowGeomSig = -1;
  lastShadowDrawClockMs = -1000;
  lastDynMeshSig = -1;
  lastKeycapInstSig = -1;

  cancelAsyncOledCoalesce();
  if (oledPainter && typeof oledPainter.dispose === 'function') {
    try {
      oledPainter.dispose();
    } catch (_oledDisposeErr) {
      /* ignore */
    }
  }
  oledPainter = null;

  if (canvas && typeof canvas.removeEventListener === 'function') {
    canvas.removeEventListener('webglcontextlost', onWebglContextLost, false);
    canvas.removeEventListener('webglcontextrestored', onWebglContextRestored, false);
  }

  if (gl) {
    try {
      if (typeof gl.bindFramebuffer === 'function') {
        gl.bindFramebuffer(gl.FRAMEBUFFER || 0x8d40, null);
      }
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
      if (gl.UNIFORM_BUFFER) gl.bindBuffer(gl.UNIFORM_BUFFER, null);
      gl.activeTexture(gl.TEXTURE0 + 3);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0 + 2);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0 + 1);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.useProgram(null);

      if (typeof gl.deleteFramebuffer === 'function') {
        for (var fbi = 0; fbi < glRes.framebuffers.length; fbi++) {
          gl.deleteFramebuffer(glRes.framebuffers[fbi]);
        }
      }
      for (var ti = 0; ti < glRes.textures.length; ti++) {
        gl.deleteTexture(glRes.textures[ti]);
      }
      for (var bi = 0; bi < glRes.buffers.length; bi++) {
        gl.deleteBuffer(glRes.buffers[bi]);
      }
      for (var vi = 0; vi < glRes.vaos.length; vi++) {
        gl.deleteVertexArray(glRes.vaos[vi]);
      }
      for (var pi = 0; pi < glRes.programs.length; pi++) {
        gl.deleteProgram(glRes.programs[pi]);
      }
      for (var shi = 0; shi < glRes.shaders.length; shi++) {
        gl.deleteShader(glRes.shaders[shi]);
      }
      var loseExt = gl.getExtension('WEBGL_lose_context');
      if (loseExt && typeof loseExt.loseContext === 'function') {
        loseExt.loseContext();
      }
    } catch (_disposeErr) {
      /* ignore context already lost */
    }
  }

  var offSurfs = [oledSurf, atlasSurf, auxStripSurf];
  for (var osi = 0; osi < offSurfs.length; osi++) {
    if (offSurfs[osi] && offSurfs[osi].canvas && !offSurfs[osi].sharedCached) {
      try {
        offSurfs[osi].canvas.width = 0;
        offSurfs[osi].canvas.height = 0;
      } catch (_surfErr) {}
      offSurfs[osi].ctx = null;
      offSurfs[osi].canvas = null;
    }
  }

  glRes = { programs: [], shaders: [], buffers: [], vaos: [], textures: [], framebuffers: [] };
  glObjs = null;
  gl = null;
  ctx2d = null;
  oledSurf = null;
  atlasSurf = null;
  auxStripSurf = null;
  activeOledCanvas = null;
  lastOledDiscreteSig = '';
  lastOledCoreSig = '';
  lastOledUploadMs = -1;
  oledPendingFlush = false;
  oledCoreTransitionStep = false;
  hasLiftedKeycapCavity = false;
  lastPickKind = null;
  lastPickIdx = -1;
  keyLocalInvValid.fill(0);
  auxKeyLocalInvValid.fill(0);
}

/* 首帧静态同步收敛（零残留 rAF） */
effortTierCur = resolveEffortTier(state.deckInfo);
effortLiftHeightCur = EFFORT_TIER_LIFTS[effortTierCur];
if (state.selectedAuxIndex !== null && state.selectedAuxIndex !== undefined && enableAuxPad) {
  auxKeyLiftCur[state.selectedAuxIndex] = 1.0;
} else {
  var initIdx = slotIndexByZ.get(state.selectedZ);
  if (initIdx !== undefined) {
    keyLiftCur[initIdx] = 1.0;
  }
}
neighborSympathyCur = (
  (state.selectedZ !== null && state.selectedZ !== undefined) ||
  (enableAuxPad && state.selectedAuxIndex !== null && state.selectedAuxIndex !== undefined)
) ? NEIGHBOR_SYMPATHY_LIFTS[effortTierCur] : 0.0;
resize(cssWidth, cssHeight, (root && root.devicePixelRatio) || 1);
cancelAnimLoop();
idle = true;

function isContextLost() {
  return Boolean(contextLost || disposed || (gl && typeof gl.isContextLost === 'function' && gl.isContextLost()));
}
