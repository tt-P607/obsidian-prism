function renderWebGL2Frame(palette, switchInfo) {
  if (!gl || !glObjs || contextLost) return;

  ensureShadowMapSize(resolveTargetShadowMapSize());

  var chassisThemeKey = palette.id + ':' + (enableAuxPad ? 1 : 0);
  if (lastChassisThemeId !== chassisThemeKey) {
    var prevEmptyChassis = lastChassisThemeId === '';
    var auxLayoutChanged = lastChassisAuxFlag !== (enableAuxPad ? 1 : 0);
    lastChassisThemeId = chassisThemeKey;
    lastChassisAuxFlag = enableAuxPad ? 1 : 0;
    var chMesh = buildChassisMesh(palette, enableAuxPad);
    uploadSolidMesh(glObjs.chassisGpu, chMesh, gl.STATIC_DRAW);
    /* 仅在首次建底盘或副盘结构切换时重算阴影，纯切换主题配色不改变几何深度，避免热开冗余 ShadowPass */
    if (prevEmptyChassis || auxLayoutChanged) {
      shadowDirty = true;
      lastShadowGeomSig = -1;
    }
    keycapInstanceDirty = true;
  }
  syncAuxAtlasTexture();

  var tp = state.themeProfile || {};
  var ambientMul = clamp(tp.ambientMul === undefined ? 0.7 : Number(tp.ambientMul), 0, 1);
  var rimToneIdx = resolveRimToneIndex(palette);
  _framePrismCfg4[0] = rimToneIdx;
  _framePrismCfg4[1] = sweepWaveX;
  _framePrismCfg4[2] = sweepWaveWeight;
  _framePrismCfg4[3] = energyPulseVal;
  var prismCfgVec = _framePrismCfg4;

  var fluxCfg = null;
  var activeSwitchForMesh = switchInfo && switchInfo.lift > 0.04 ? switchInfo : null;
  if (activeSwitchForMesh && ambientMul > 0.01) {
    var slamActive = isConfirmSlamActiveGlobal();
    var slamCollapse = slamActive ? clamp(1.0 - activeSwitchForMesh.lift, 0.0, 1.0) : 0.0;
    var airGapBaseY = PLATE_Y + 0.245;
    var tierLiftTarget = EFFORT_TIER_LIFTS[effortTierCur] !== undefined ? EFFORT_TIER_LIFTS[effortTierCur] : effortLiftHeightCur;
    var capUnderY = CAP_Y_BASE + tierLiftTarget;
    var airGapH = Math.max(0.035, capUnderY - airGapBaseY);
    var fluxVis = clamp(ambientMul * 1.24, 0.0, 1.0) * (1.0 - slamCollapse * 0.76);
    var crystalCols = resolveFluxCrystalColors(activeSwitchForMesh);
    fluxCfg = {
      isAux: Boolean(activeSwitchForMesh.isAux),
      effortTier: effortTierCur,
      originX: activeSwitchForMesh.x,
      originY: airGapBaseY,
      originZ: activeSwitchForMesh.z,
      gapH: airGapH,
      phaseT: 0,
      visAlpha: fluxVis,
      energyPulse: 0,
      slamCollapse: slamCollapse,
      gyroPitch: 0,
      gyroRoll: 0,
      elemRgb: crystalCols.primary,
      secondaryRgb: crystalCols.secondary,
      orchBlend: clamp(orchLatchCur, 0.0, 1.0),
    };
  }

  var hwCtrlParams = buildHardwareCtrlParams();
  _frameHwDyn0[0] = hwCtrlParams.prismHover * 0.030 - hwCtrlParams.prismPress * 0.105 + hwCtrlParams.prismWaveDip;
  _frameHwDyn0[1] = hwCtrlParams.resetHover * 0.016 - hwCtrlParams.resetPress * 0.062;
  _frameHwDyn0[2] = hwCtrlParams.muteHover * 0.016 - hwCtrlParams.mutePress * 0.052;
  _frameHwDyn0[3] = hwCtrlParams.knobAngle;
  _frameHwDyn1[0] = hwCtrlParams.prismHover; _frameHwDyn1[1] = hwCtrlParams.resetHover;
  _frameHwDyn1[2] = hwCtrlParams.muteHover; _frameHwDyn1[3] = smootherstepScalar(0.015, 0.065, hwCtrlParams.orbitMag);
  _frameHwDyn2[0] = hwCtrlParams.closeHover * 0.016 - hwCtrlParams.closePress * 0.062;
  _frameHwDyn2[1] = hwCtrlParams.closeHover; _frameHwDyn2[2] = 0; _frameHwDyn2[3] = 0;

  var dynMeshSig = computeDynMeshSignature(palette, activeSwitchForMesh, ambientMul, hwCtrlParams, fluxCfg);
  if (dynMeshSig !== lastDynMeshSig || glObjs.widgetsGpu.count <= 0) {
    var steadySwitchForMesh = activeSwitchForMesh
      ? Object.assign({}, activeSwitchForMesh, { lift: 1.0 })
      : null;
    var dynMesh = buildDynamicWidgetsMesh({
      palette: palette,
      includeAuxPad: enableAuxPad,
      switchInfo: steadySwitchForMesh,
      orchLatchGlow: clamp(orchLatchCur, 0.0, 1.0),
      ambientMul: ambientMul,
      energyPulse: 0,
      hwCtrl: hwCtrlParams,
      fluxCfg: fluxCfg,
    });
    uploadSolidMesh(glObjs.widgetsGpu, dynMesh, gl.DYNAMIC_DRAW);
    lastDynMeshSig = dynMeshSig;
    perfStats.dynMeshRebuilds++;
  }

  var shPass = glObjs.shadowPass;
  var shMapSize = shPass && shPass.size ? shPass.size : activeShadowMapSize;
  var curShadowSig = computeShadowGeomSignature(palette, shMapSize);
  var curInstSig = computeKeycapInstanceSignature(palette, curShadowSig);
  if (keycapInstanceDirty || curInstSig !== lastKeycapInstSig) {
    populateKeycapInstanceBuffer(palette, ambientMul);
    lastKeycapInstSig = curInstSig;
    keycapInstanceDirty = false;
  }

  var totalKeyInstances = slotCount + activeAuxCount;
  var texUnit1 = gl.TEXTURE0 + 1;
  var texUnit2 = gl.TEXTURE0 + 2;
  var texUnit3 = gl.TEXTURE0 + 3;
  var useUltraPcf = !isPerformanceMode() && resolveMotionLevel() === 'ultra' && (canvas ? canvas.width <= 1800 : true);
  var shadowEnabled = shPass ? (useUltraPcf ? 2.0 : 1.0) : 0.0;

  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.CULL_FACE);
  gl.cullFace(gl.BACK);

  if (shPass) {
    var isDrag = Boolean(orbitServoActive || orbitMode === 'servo' || orbitMode === 'direct' || orbitMode === 'dragging');
    var shGap = isDrag ? SHADOW_DRAG_THROTTLE_MS : SHADOW_THROTTLE_MS;
    var shadowChanged = curShadowSig !== lastShadowGeomSig;
    var needDragSettleFlush = Boolean(!isDrag && shadowDeferredByDrag && (idle || (animClockMs - lastShadowDrawClockMs) >= SHADOW_THROTTLE_MS));
    var shadowThrottleReady = lastShadowDrawClockMs < 0 || animClockMs < lastShadowDrawClockMs || (animClockMs - lastShadowDrawClockMs) >= shGap || idle || isConfirmSlamActiveGlobal();
    if (shadowDirty || needDragSettleFlush || (shadowChanged && shadowThrottleReady)) {
      gl.activeTexture(texUnit1);
      gl.bindTexture(gl.TEXTURE_2D, null);

      gl.bindFramebuffer(shPass.fbConst, shPass.fbo);
      gl.viewport(0, 0, shMapSize, shMapSize);
      gl.clear(gl.DEPTH_BUFFER_BIT);

      var polyOffsetConst = gl.POLYGON_OFFSET_FILL || 0x8037;
      if (typeof gl.polygonOffset === 'function') {
        gl.enable(polyOffsetConst);
        gl.polygonOffset(1.5, 2.4);
      }

      gl.useProgram(shPass.progSolid);
      gl.uniformMatrix4fv(shPass.uSolid.lightViewProj, false, lightViewProjMat);
      gl.uniform4fv(shPass.uSolid.hwDyn0, _frameHwDyn0);
      gl.uniform4fv(shPass.uSolid.hwDyn2, _frameHwDyn2);

      gl.uniformMatrix4fv(shPass.uSolid.model, false, chassisMat);
      gl.bindVertexArray(glObjs.chassisGpu.vao);
      gl.drawElements(gl.TRIANGLES, glObjs.chassisGpu.mainCount, gl.UNSIGNED_SHORT, 0);
      if (glObjs.widgetsGpu.mainOpaqueCount > 0) {
        gl.bindVertexArray(glObjs.widgetsGpu.vao);
        gl.drawElements(gl.TRIANGLES, glObjs.widgetsGpu.mainOpaqueCount, gl.UNSIGNED_SHORT, 0);
      }

      if (enableAuxPad && glObjs.chassisGpu.auxCount > 0) {
        gl.uniformMatrix4fv(shPass.uSolid.model, false, auxChassisMat);
        gl.bindVertexArray(glObjs.chassisGpu.vao);
        gl.drawElements(gl.TRIANGLES, glObjs.chassisGpu.auxCount, gl.UNSIGNED_SHORT, glObjs.chassisGpu.mainCount * 2);
        if (glObjs.widgetsGpu.auxOpaqueCount > 0) {
          gl.bindVertexArray(glObjs.widgetsGpu.vao);
          gl.drawElements(
            gl.TRIANGLES,
            glObjs.widgetsGpu.auxOpaqueCount,
            gl.UNSIGNED_SHORT,
            glObjs.widgetsGpu.mainOpaqueCount * 2
          );
        }
      }

      if (totalKeyInstances > 0) {
        gl.useProgram(shPass.progKeycap);
        gl.uniformMatrix4fv(shPass.uKeycap.lightViewProj, false, lightViewProjMat);
        gl.uniformMatrix4fv(shPass.uKeycap.chassisMat, false, chassisMat);
        gl.uniformMatrix4fv(shPass.uKeycap.auxChassisMat, false, auxChassisMat);
        gl.bindVertexArray(glObjs.capVao);
        /* 阴影 Pass 仅绘制轻量高质量键帽外壳（440 tris/键），彻底剔除内部不可见底腔，三角面直降 71.5% */
        gl.drawElementsInstanced(gl.TRIANGLES, glObjs.capOuterIndexCount, gl.UNSIGNED_SHORT, 0, totalKeyInstances);
      }

      gl.bindVertexArray(null);
      if (typeof gl.disable === 'function' && typeof gl.polygonOffset === 'function') {
        gl.disable(polyOffsetConst);
      }
      gl.bindFramebuffer(shPass.fbConst, null);

      shadowDirty = false;
      shadowDeferredByDrag = false;
      lastShadowGeomSig = curShadowSig;
      lastShadowDrawClockMs = animClockMs;
      perfStats.shadowDraws++;
    } else {
      if (shadowChanged && isDrag) shadowDeferredByDrag = true;
      perfStats.shadowSkips++;
    }
  }

  /* ================= Stage B: Early-Z Front-to-Back 渲染（先键帽写满深度 -> 再底盘/定位板剔除 ~2× Overdraw -> 再 OLED 屏与半透明微晶） ================= */
  _frameEnvVec4[0] = palette.isLight ? 1.0 : 0.0;
  _frameEnvVec4[1] = shadowEnabled;
  _frameEnvVec4[2] = ambientMul;
  _frameEnvVec4[3] = fluxPhase;
  var envVec = _frameEnvVec4;
  var rimTintVec = palette.rimTint || _fallbackRimTint3;
  var liftShadowVec;
  if (switchInfo && switchInfo.lift > 0.04) {
    _frameLiftShadow4[0] = switchInfo.capX;
    _frameLiftShadow4[1] = CAP_Y_BASE + switchInfo.lift * effortLiftHeightCur;
    _frameLiftShadow4[2] = switchInfo.capZ;
    _frameLiftShadow4[3] = switchInfo.lift;
    liftShadowVec = _frameLiftShadow4;
  } else {
    liftShadowVec = _zeroVec4;
  }

  /* 单次 std140 UBO 上传替代三套着色器重复 uniform 提交（rimTint 在 CPU 预转线性空间） */
  _frameUboFloats.set(viewProjMat, 0);
  _frameUboFloats.set(lightViewProjMat, 16);
  _frameUboFloats[32] = camEye[0];
  _frameUboFloats[33] = camEye[1];
  _frameUboFloats[34] = camEye[2];
  _frameUboFloats[35] = 0;
  _frameUboFloats[36] = MAIN_LIGHT_DIR[0];
  _frameUboFloats[37] = MAIN_LIGHT_DIR[1];
  _frameUboFloats[38] = MAIN_LIGHT_DIR[2];
  _frameUboFloats[39] = 0;
  _frameUboFloats[40] = Math.pow(Math.max(0, rimTintVec[0]), 2.2);
  _frameUboFloats[41] = Math.pow(Math.max(0, rimTintVec[1]), 2.2);
  _frameUboFloats[42] = Math.pow(Math.max(0, rimTintVec[2]), 2.2);
  _frameUboFloats[43] = 0;
  _frameUboFloats[44] = envVec[0];
  _frameUboFloats[45] = envVec[1];
  _frameUboFloats[46] = envVec[2];
  _frameUboFloats[47] = envVec[3];
  _frameUboFloats[48] = prismCfgVec[0];
  _frameUboFloats[49] = prismCfgVec[1];
  _frameUboFloats[50] = prismCfgVec[2];
  _frameUboFloats[51] = prismCfgVec[3];
  var frameUboTarget = gl.UNIFORM_BUFFER || 0x8a11;
  gl.bindBuffer(frameUboTarget, glObjs.frameGlobalsUbo);
  gl.bufferSubData(frameUboTarget, 0, _frameUboFloats);
  gl.bindBuffer(frameUboTarget, null);

  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  if (typeof gl.disable === 'function') {
    gl.disable(gl.BLEND);
  }

  gl.activeTexture(texUnit1);
  gl.bindTexture(gl.TEXTURE_2D, shPass ? shPass.tex : glObjs.atlasTex);
  gl.activeTexture(texUnit2);
  gl.bindTexture(gl.TEXTURE_2D, glObjs.grainTex);
  gl.activeTexture(texUnit3);
  gl.bindTexture(gl.TEXTURE_2D, glObjs.metalEnvTex);

  if (totalKeyInstances > 0) {
    gl.useProgram(glObjs.progKeycap);
    gl.uniformMatrix4fv(glObjs.uKeycap.chassisMat, false, chassisMat);
    gl.uniformMatrix4fv(glObjs.uKeycap.auxChassisMat, false, auxChassisMat);
    gl.uniform4fv(glObjs.uKeycap.liftCapShadow, liftShadowVec);

    if (switchInfo && ambientMul > 0.01 && switchInfo.lift > 0.03) {
      gl.uniform4f(
        glObjs.uKeycap.switchLightPos,
        switchInfo.x,
        PLATE_Y + 0.28,
        switchInfo.z + 0.22,
        ambientMul * switchInfo.lift * 1.05
      );
      gl.uniform3fv(glObjs.uKeycap.switchLightColor, switchInfo.ledRgb);
    } else {
      gl.uniform4f(glObjs.uKeycap.switchLightPos, 0, 0, 0, 0);
      gl.uniform3f(glObjs.uKeycap.switchLightColor, 0, 0, 0);
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, glObjs.atlasTex);

    gl.bindVertexArray(glObjs.capVao);
    gl.drawElementsInstanced(gl.TRIANGLES, glObjs.capOuterIndexCount, gl.UNSIGNED_SHORT, 0, totalKeyInstances);
    if (hasLiftedKeycapCavity && glObjs.capCavityIndexCount > 0) {
      gl.drawElementsInstanced(
        gl.TRIANGLES,
        glObjs.capCavityIndexCount,
        gl.UNSIGNED_SHORT,
        glObjs.capOuterIndexCount * 2,
        1
      );
    }
    gl.bindVertexArray(null);
  }

  gl.useProgram(glObjs.progSolid);
  gl.uniformMatrix4fv(glObjs.uSolid.model, false, chassisMat);
  gl.uniform4fv(glObjs.uSolid.hwDyn0, _frameHwDyn0);
  gl.uniform4fv(glObjs.uSolid.hwDyn1, _frameHwDyn1);
  gl.uniform4fv(glObjs.uSolid.hwDyn2, _frameHwDyn2);
  gl.uniform4fv(glObjs.uSolid.liftCapShadow, switchInfo && !switchInfo.isAux ? liftShadowVec : _zeroVec4);
  gl.uniform4fv(glObjs.uSolid.prismFocusPos, prismFocusVec);

  if (switchInfo && !switchInfo.isAux && ambientMul > 0.01 && switchInfo.lift > 0.03) {
    gl.uniform4f(
      glObjs.uSolid.switchLightPos,
      switchInfo.x,
      PLATE_Y + 0.25,
      switchInfo.z + 0.22,
      ambientMul * switchInfo.lift * (1.0 + energyPulseVal * 0.42)
    );
    gl.uniform3fv(glObjs.uSolid.switchLightColor, switchInfo.ledRgb);
  } else {
    gl.uniform4f(glObjs.uSolid.switchLightPos, 0, 0, 0, 0);
    gl.uniform3f(glObjs.uSolid.switchLightColor, 0, 0, 0);
  }

  gl.bindVertexArray(glObjs.chassisGpu.vao);
  gl.drawElements(gl.TRIANGLES, glObjs.chassisGpu.mainCount, gl.UNSIGNED_SHORT, 0);

  if (glObjs.widgetsGpu.mainOpaqueCount > 0) {
    gl.bindVertexArray(glObjs.widgetsGpu.vao);
    gl.drawElements(gl.TRIANGLES, glObjs.widgetsGpu.mainOpaqueCount, gl.UNSIGNED_SHORT, 0);
  }

  if (enableAuxPad && glObjs.chassisGpu.auxCount > 0) {
    gl.uniformMatrix4fv(glObjs.uSolid.model, false, auxChassisMat);
    gl.uniform4fv(glObjs.uSolid.liftCapShadow, switchInfo && switchInfo.isAux ? liftShadowVec : _zeroVec4);
    if (switchInfo && switchInfo.isAux && ambientMul > 0.01 && switchInfo.lift > 0.03) {
      gl.uniform4f(
        glObjs.uSolid.switchLightPos,
        switchInfo.x,
        PLATE_Y + 0.25,
        switchInfo.z + 0.22,
        ambientMul * switchInfo.lift * (1.0 + energyPulseVal * 0.42)
      );
      gl.uniform3fv(glObjs.uSolid.switchLightColor, switchInfo.ledRgb);
    } else {
      gl.uniform4f(glObjs.uSolid.switchLightPos, 0, 0, 0, 0);
      gl.uniform3f(glObjs.uSolid.switchLightColor, 0, 0, 0);
    }
    gl.bindVertexArray(glObjs.chassisGpu.vao);
    gl.drawElements(gl.TRIANGLES, glObjs.chassisGpu.auxCount, gl.UNSIGNED_SHORT, glObjs.chassisGpu.mainCount * 2);

    if (glObjs.widgetsGpu.auxOpaqueCount > 0) {
      gl.bindVertexArray(glObjs.widgetsGpu.vao);
      gl.drawElements(
        gl.TRIANGLES,
        glObjs.widgetsGpu.auxOpaqueCount,
        gl.UNSIGNED_SHORT,
        glObjs.widgetsGpu.mainOpaqueCount * 2
      );
    }
  }

  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  var diScreen = state.deckInfo || null;
  var screenZ = Number(
    diScreen && diScreen.z !== undefined && diScreen.z !== null
      ? diScreen.z
      : (state.hoveredZ !== null && state.hoveredZ !== undefined ? state.hoveredZ : (state.selectedZ || 6))
  ) || 6;
  var screenAvailVal = (diScreen && diScreen.isAvailable !== undefined)
    ? (diScreen.isAvailable ? 1.0 : 0.0)
    : (isSlotAvailable(screenZ) ? 1.0 : 0.0);
  var screenEnergy = resolveDeckEffortEnergy(diScreen);
  var screenElemRgb = (diScreen && diScreen.isAuxModel && diScreen.accentHex && !(state.themeProfile && state.themeProfile.isMono))
    ? hexToRgb01(diScreen.accentHex)
    : resolveScreenElementRgb(screenZ, palette);

  gl.useProgram(glObjs.progScreen);
  gl.uniformMatrix4fv(glObjs.uScreen.model, false, chassisMat);
  gl.uniform3fv(glObjs.uScreen.glassTint, palette.deckGlassTint);
  gl.uniform4fv(glObjs.uScreen.prismFocusPos, prismFocusVec);
  gl.uniform4f(glObjs.uScreen.screenOptics, screenZ, screenEnergy, orbitYawCur, orbitPitchCur);
  gl.uniform3fv(glObjs.uScreen.screenElemRgb, screenElemRgb);
  if (typeof gl.uniform1f === 'function') {
    gl.uniform1f(glObjs.uScreen.screenAvail, screenAvailVal);
  }

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, glObjs.oledTex);

  gl.bindVertexArray(glObjs.scrVao);
  gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
  gl.bindVertexArray(null);

  /* Pass 4: Antigravity 轴座气隙「磁通全息环 + 光柱 + 6..28 颗三维八面体折光微晶 + 散景光尘」（复用 progSolid + widgetsGpu） */
  if (glObjs.widgetsGpu.fluxCount > 0) {
    if (typeof gl.disable === 'function') {
      gl.disable(gl.CULL_FACE);
    }
    if (typeof gl.depthMask === 'function') {
      gl.depthMask(false);
    }
    gl.blendFuncSeparate(
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA
    );

    gl.useProgram(glObjs.progSolid);
    gl.uniform4fv(glObjs.uSolid.liftCapShadow, liftShadowVec);
    gl.bindVertexArray(glObjs.widgetsGpu.vao);
    if (glObjs.widgetsGpu.mainFluxCount > 0) {
      gl.uniformMatrix4fv(glObjs.uSolid.model, false, chassisMat);
      gl.drawElements(
        gl.TRIANGLES,
        glObjs.widgetsGpu.mainFluxCount,
        gl.UNSIGNED_SHORT,
        glObjs.widgetsGpu.opaqueCount * 2
      );
    }
    if (enableAuxPad && glObjs.widgetsGpu.auxFluxCount > 0) {
      gl.uniformMatrix4fv(glObjs.uSolid.model, false, auxChassisMat);
      gl.drawElements(
        gl.TRIANGLES,
        glObjs.widgetsGpu.auxFluxCount,
        gl.UNSIGNED_SHORT,
        (glObjs.widgetsGpu.opaqueCount + glObjs.widgetsGpu.mainFluxCount) * 2
      );
    }
    gl.bindVertexArray(null);

    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (typeof gl.depthMask === 'function') {
      gl.depthMask(true);
    }
    gl.enable(gl.CULL_FACE);
  }

  if (shPass) {
    gl.activeTexture(texUnit1);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
  gl.activeTexture(texUnit2);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.activeTexture(texUnit3);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.activeTexture(gl.TEXTURE0);
}
