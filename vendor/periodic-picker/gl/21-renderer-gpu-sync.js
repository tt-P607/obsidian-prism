/* ============================================================================
 * 10. WebGL2 多 Pass 硬件渲染（双外设合批阴影 + 主/副 CNC 铝壳 + 屏幕 + 90+6 键 + 折光微晶簇）
 * ============================================================================ */
function uploadSolidMesh(gpuTarget, mesh, usage) {
  var canSub = usage === gl.DYNAMIC_DRAW && typeof gl.bufferSubData === 'function';
  function uploadAttrBuf(target, buf, data, capKey) {
    gl.bindBuffer(target, buf);
    var bytes = data && typeof data.byteLength === 'number' ? data.byteLength : 0;
    if (canSub && bytes > 0 && gpuTarget[capKey] >= bytes) {
      gl.bufferSubData(target, 0, data);
    } else {
      gl.bufferData(target, data, usage);
      gpuTarget[capKey] = bytes;
    }
  }
  uploadAttrBuf(gl.ARRAY_BUFFER, gpuTarget.bPos, mesh.positions, 'capPos');
  uploadAttrBuf(gl.ARRAY_BUFFER, gpuTarget.bNorm, mesh.normals, 'capNorm');
  uploadAttrBuf(gl.ARRAY_BUFFER, gpuTarget.bCol, mesh.colors, 'capCol');
  uploadAttrBuf(gl.ARRAY_BUFFER, gpuTarget.bParam, mesh.params, 'capParam');
  uploadAttrBuf(gl.ARRAY_BUFFER, gpuTarget.bUv, mesh.uvs, 'capUv');
  uploadAttrBuf(gl.ELEMENT_ARRAY_BUFFER, gpuTarget.bIdx, mesh.indices, 'capIdx');
  gpuTarget.count = mesh.indexCount;
  gpuTarget.mainCount = mesh.mainIndexCount !== undefined ? mesh.mainIndexCount : mesh.indexCount;
  gpuTarget.auxCount = mesh.auxIndexCount || 0;
  gpuTarget.opaqueCount = mesh.opaqueIndexCount !== undefined ? mesh.opaqueIndexCount : mesh.indexCount;
  gpuTarget.mainOpaqueCount = mesh.mainOpaqueCount !== undefined ? mesh.mainOpaqueCount : gpuTarget.opaqueCount;
  gpuTarget.auxOpaqueCount = mesh.auxOpaqueCount || 0;
  gpuTarget.fluxCount = mesh.fluxIndexCount || 0;
  gpuTarget.mainFluxCount = mesh.mainFluxCount !== undefined ? mesh.mainFluxCount : gpuTarget.fluxCount;
  gpuTarget.auxFluxCount = mesh.auxFluxCount || 0;
}

function resolveActiveSwitchInfo(palette) {
  var bestIdx = -1;
  var bestIsAux = false;
  var bestLift = 0.02;
  for (var i = 0; i < slotCount; i++) {
    if (keyLiftCur[i] > bestLift) {
      bestLift = keyLiftCur[i];
      bestIdx = i;
      bestIsAux = false;
    }
  }
  if (enableAuxPad) {
    for (var ai = 0; ai < AUX_SLOT_COUNT; ai++) {
      if (auxKeyLiftCur[ai] > bestLift) {
        bestLift = auxKeyLiftCur[ai];
        bestIdx = ai;
        bestIsAux = true;
      }
    }
  }
  if (bestIdx < 0) return null;
  var lc = clamp(bestLift, 0, 1);

  if (bestIsAux) {
    var auxSlot = state.auxModels[bestIdx] || DEFAULT_AUX_MODELS[bestIdx] || DEFAULT_AUX_MODELS[0];
    var aCoord = auxSlotCoords[bestIdx];
    var akc = resolveAuxKeyColors(auxSlot, bestIdx, palette, lc);
    return {
      isAux: true,
      auxIndex: bestIdx,
      slotIndex: slotCount + bestIdx,
      x: aCoord.x,
      z: aCoord.z,
      capX: aCoord.x + liftMagXCur * lc,
      capZ: aCoord.z + liftMagZCur * lc,
      lift: lc,
      capRgb: akc.capRgb || hexToRgb01(akc.cap),
      stemRgb: hexToRgb01(akc.stem),
      stemTopRgb: hexToRgb01(akc.stemTop || akc.led),
      ledRgb: hexToRgb01(akc.led),
      secondaryRgb: akc.secondaryRgb || hexToRgb01(akc.led),
    };
  }

  var sl = slots[bestIdx];
  var coord = slotCoords[bestIdx];
  var zVal = sl.slotZ !== undefined ? sl.slotZ : sl.z;
  var isAvail = isSlotAvailable(zVal) || isSlotAvailable(sl.z);
  var kc = resolveKeyColors(sl, palette, isAvail);
  return {
    isAux: false,
    slotIndex: bestIdx,
    x: coord.x,
    z: coord.z,
    capX: coord.x + liftMagXCur * lc,
    capZ: coord.z + liftMagZCur * lc,
    lift: lc,
    capRgb: kc.capRgb || hexToRgb01(kc.cap),
    stemRgb: hexToRgb01(kc.stem),
    stemTopRgb: hexToRgb01(kc.stemTop || kc.led),
    ledRgb: hexToRgb01(kc.led),
  };
}

/**
 * 当 state.auxModels 变化时，在现有 2048×2048 u_atlasTex 底部第 9 行富余条带（y: 1844..2048）
 * 重绘 6 个副盘键位并通过 gl.texSubImage2D 局部刷新（0 新增纹理对象）
 */
function syncAuxAtlasTexture() {
  if (!enableAuxPad) return;
  var parts = [];
  for (var k = 0; k < AUX_SLOT_COUNT; k++) {
    var s = state.auxModels[k] || DEFAULT_AUX_MODELS[k];
    parts.push(
      s.id + ':' + s.shortLabel + ':' + s.subLabel + ':' + s.badgeCode + ':' + (s.available ? 1 : 0)
    );
  }
  var sig = parts.join('|');
  if (sig === lastAuxAtlasSig) return;
  lastAuxAtlasSig = sig;

  if (atlasSurf && atlasSurf.ctx) {
    renderAuxAtlasCellsToContext(atlasSurf.ctx, state.auxModels, false);
  }
  var useSubTex = Boolean(gl && glObjs && glObjs.atlasTex && typeof gl.texSubImage2D === 'function');
  var stripSurf = useSubTex ? ensureAuxStripSurf() : auxStripSurf;
  if (stripSurf && stripSurf.ctx) {
    renderAuxAtlasCellsToContext(stripSurf.ctx, state.auxModels, true);
  }
  if (gl && glObjs && glObjs.atlasTex) {
    gl.bindTexture(gl.TEXTURE_2D, glObjs.atlasTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (useSubTex && stripSurf && stripSurf.canvas) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, AUX_ATLAS_Y0, gl.RGBA, gl.UNSIGNED_BYTE, stripSurf.canvas);
    } else if (atlasSurf && atlasSurf.canvas) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasSurf.canvas);
    }
    if (typeof gl.generateMipmap === 'function') {
      gl.generateMipmap(gl.TEXTURE_2D);
    }
  }
}

function syncOffscreenTextures(palette, accentHex) {
  var tp = state.themeProfile || {};
  var di = state.deckInfo || {};
  var painter = ensureOledPainter();
  var rimToneKey = resolveRimToneKey(palette);

  var lvSig = '';
  if (Array.isArray(di.levels)) {
    var parts = [];
    for (var i = 0; i < di.levels.length && i < 8; i++) {
      var lv = di.levels[i];
      var qPrs = Math.round((effortPressCur[i] || 0) * 16);
      var qHov = Math.round((effortHoverCur[i] || 0) * 16);
      parts.push(lv.effort + ':' + lv.label + ':' + (lv.active ? 1 : 0) + ':' + qHov + ':' + qPrs);
    }
    lvSig = parts.join(',');
  }

  var reducedNow = isMotionReduced();
  var isPainterAnim = Boolean(
    !reducedNow &&
    painter &&
    typeof painter.isAnimating === 'function' &&
    painter.isAnimating(animClockMs)
  );
  /* V14 静态艺术为主：平时静止不重复重绘 1600x480 海报；仅在切模型/深浅叠化、切档滑块滑动或状态签名变化时刷新贴图 */
  var continuousZeroGOled = false;

  var oledSig = [
    painter ? 'cyber' : 'builtin',
    palette.id,
    Boolean(palette.isLight),
    Boolean(tp.isMono),
    rimToneKey,
    accentHex,
    Boolean(di.isAuxModel),
    di.auxId || '',
    di.auxKind || '',
    di.badgeText || '',
    di.z,
    di.numLabel,
    di.symbol,
    di.mass,
    di.groupCode,
    di.title,
    di.subtitle,
    di.chemLabel,
    di.sessionBanner,
    di.blindFlash ? 1 : 0,
    di.blindFlashBanner || '',
    di.isAvailable,
    di.unreleasedText,
    di.effortTitle,
    di.activeEffort || '',
    effortTierCur,
    di.hoveredEffort || '',
    di.pressedEffort || '',
    di.orchLatched ? 1 : 0,
    di.orchUnsupported ? 1 : 0,
    lvSig,
  ].join('|');

  var coreOledSig = [
    painter ? 'cyber' : 'builtin',
    palette.id,
    Boolean(palette.isLight),
    Boolean(tp.isMono),
    rimToneKey,
    state.selectedZ,
    state.selectedAuxIndex,
    di.activeEffort || '',
    effortTierCur,
    di.orchLatched ? 1 : 0,
    di.blindFlash ? 1 : 0,
    di.sessionBanner || '',
  ].join('|');

  var stateSwitched = oledSig !== lastOledDiscreteSig || lastOledSig === '';
  var coreChanged = coreOledSig !== lastOledCoreSig;
  var firstUpload = !oledTexAllocated || lastOledUploadMs < 0;
  var needOledWork = isPainterAnim || continuousZeroGOled || stateSwitched || oledPendingFlush || oledSig !== lastOledSig;

  if (needOledWork) {
    var elapsedSinceUpload = animClockMs >= lastOledUploadMs ? (animClockMs - lastOledUploadMs) : OLED_SWEEP_THROTTLE_MS;
    /* 高速扫键预览节流 36ms（且由 oledPendingFlush 保证尾帧必补刷落地）；主动点击切模型/盲键后的首步叠化在 >=15.5ms 立即呈现新图层，后续动画推进按 33ms 节流 */
    var minOledGap = (!coreChanged && stateSwitched)
      ? OLED_SWEEP_THROTTLE_MS
      : (oledCoreTransitionStep ? 15.5 : OLED_ANIM_THROTTLE_MS);
    if (
      !firstUpload &&
      !coreChanged &&
      !reducedNow &&
      (isPainterAnim || stateSwitched || oledPendingFlush) &&
      elapsedSinceUpload < minOledGap
    ) {
      oledPendingFlush = true;
      idle = false;
      return computeEffortButtonLayouts();
    }

    /* 高速连续扫键预览（非选定变更且间隔较短）瞬切海报避免拖出 200ms 双图叠化重绘风暴 */
    var isFastHoverSweep = Boolean(!firstUpload && !coreChanged && stateSwitched && elapsedSinceUpload < 120);

    var uploadCanvas = null;
    if (painter && typeof painter.render === 'function') {
      try {
        var painterTheme = {
          id: palette.id,
          isLight: Boolean(palette.isLight),
          isMono: Boolean(tp.isMono),
          rimTone: rimToneKey,
          ambientMul: tp.ambientMul,
          primaryHex: accentHex,
        };
        var blendState = {
          hoveredEffort: di.hoveredEffort || null,
          pressedEffort: di.pressedEffort || null,
          effortPress: effortPressCur,
          effortHover: effortHoverCur,
          orbitPitch: orbitPitchCur,
          orbitYaw: orbitYawCur,
          energyPulse: energyPulseVal,
          accentHex: accentHex,
          themeProfile: painterTheme,
          now: animClockMs,
          reducedMotion: reducedNow,
          motionLevel: resolveMotionLevel(),
          targetFps: resolveTargetFps(),
          paused: isEffectivelyPaused(),
          gpuSheenHandled: true,
          skipIdenticalStatic: true,
          forceOffscreenBlur: true,
          instantSwitch: isFastHoverSweep,
        };
        uploadCanvas =
          painter.render(di, painterTheme, blendState, animClockMs) ||
          painter.canvas ||
          (typeof painter.getCanvas === 'function' ? painter.getCanvas() : null);
        isPainterAnim = Boolean(
          !reducedNow &&
          typeof painter.isAnimating === 'function' &&
          painter.isAnimating(animClockMs)
        );
        if (isPainterAnim) {
          idle = false;
        }
      } catch (_paintErr) {
        uploadCanvas = null;
      }
    }

    if (!uploadCanvas) {
      var fallbackOledSurf = ensureOledSurf();
      if (fallbackOledSurf) {
        var builtinCaps = computeScreenEffortCapsules(di, effortPressCur, effortHoverCur);
        renderOledDeckCanvas(fallbackOledSurf, di, palette, accentHex, Boolean(tp.isMono), grainAssets, builtinCaps);
        uploadCanvas = fallbackOledSurf.canvas;
      }
    }

    lastOledUploadMs = animClockMs;
    lastOledDiscreteSig = oledSig;
    lastOledCoreSig = coreOledSig;
    oledPendingFlush = false;
    oledCoreTransitionStep = Boolean(coreChanged && isPainterAnim);
    lastOledSig = (isPainterAnim || continuousZeroGOled) ? '__anim__' : oledSig;

    if (uploadCanvas) {
      activeOledCanvas = uploadCanvas;
      if (gl && glObjs) {
        var upW = Number(uploadCanvas.width) || OLED_WIDTH;
        var upH = Number(uploadCanvas.height) || OLED_HEIGHT;
        gl.bindTexture(gl.TEXTURE_2D, glObjs.oledTex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        if (oledTexAllocated && oledTexW === upW && oledTexH === upH && typeof gl.texSubImage2D === 'function') {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, uploadCanvas);
        } else {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, uploadCanvas);
          oledTexAllocated = true;
          oledTexW = upW;
          oledTexH = upH;
        }
      }
    }
  }

  return computeEffortButtonLayouts();
}

function populateKeycapInstanceBuffer(palette, _ambientMul) {
  if (!glObjs || slotCount <= 0) return;
  var inst = glObjs.instanceFloats;
  var cellUw = 1.0 / ATLAS_COLS;
  var cellVh = 0.90 / ATLAS_ROWS;

  for (var i = 0; i < slotCount; i++) {
    var sl = slots[i];
    var zVal = sl.slotZ !== undefined ? sl.slotZ : sl.z;
    var availMix = clamp(slotAvailCur[i], 0, 1);
    var heroChroma = availMix > 0.001 ? resolveSlotHeroChroma(i, zVal, sl.z) * availMix : 0.0;
    var kc = resolveBlendedKeyColors(i, sl, palette, heroChroma);
    var capRgb = kc.capRgb || hexToRgb01(kc.cap);
    var legRgb = kc.legendRgb || hexToRgb01(kc.legend);

    var hoverBoost = keyHoverCur[i] * mixScalar(0.018, 0.036, availMix);
    var lm = keyLocalMats[i];
    var base = i * 32;
    for (var m = 0; m < 16; m++) inst[base + m] = lm[m];

    inst[base + 16] = clamp(capRgb[0] + hoverBoost, 0, 1);
    inst[base + 17] = clamp(capRgb[1] + hoverBoost, 0, 1);
    inst[base + 18] = clamp(capRgb[2] + hoverBoost, 0, 1);
    inst[base + 19] = availMix;

    inst[base + 20] = legRgb[0];
    inst[base + 21] = legRgb[1];
    inst[base + 22] = legRgb[2];
    inst[base + 23] = clamp(keyLiftCur[i], 0, 1);

    var ac = i % ATLAS_COLS;
    var ar = Math.floor(i / ATLAS_COLS);
    inst[base + 24] = ac * cellUw;
    inst[base + 25] = ar * cellVh;
    inst[base + 26] = cellUw;
    inst[base + 27] = cellVh;

    inst[base + 28] = keyHoverCur[i];
    var tapGleam = (blindTapIdx === i && blindTapRemain > 0)
      ? Math.sin(clamp(1.0 - blindTapRemain / BLIND_TAP_DURATION, 0, 1) * Math.PI) * 0.65
      : 0.0;
    inst[base + 29] = Math.min(1.0, keyWaveGlow[i] + tapGleam);
    inst[base + 30] = heroChroma;
    inst[base + 31] = zVal;
  }

  if (enableAuxPad) {
    var auxV0 = AUX_ATLAS_Y0 / ATLAS_SIZE;
    var auxVh = AUX_ATLAS_H / ATLAS_SIZE;
    for (var ai = 0; ai < AUX_SLOT_COUNT; ai++) {
      var aSlot = state.auxModels[ai] || DEFAULT_AUX_MODELS[ai];
      var aAvailMix = clamp(auxAvailCur[ai], 0, 1);
      var aIsOrch = ai === 0;
      var aLatchT = aIsOrch ? clamp(orchLatchCur, 0, 1) : 0.0;
      var aSel = state.selectedAuxIndex === ai && !(aIsOrch && state.orchLatched);
      var aHeroChroma = aAvailMix > 0.001
        ? clamp(
            Math.max(
              auxKeyLiftCur[ai],
              aLatchT,
              auxKeyHoverCur[ai] * (aIsOrch ? 0.35 : 0.14),
              aSel ? 1.0 : 0.0
            ) * aAvailMix,
            0,
            1
          )
        : 0.0;
      var akc = resolveAuxKeyColors(aSlot, ai, palette, aHeroChroma);
      var aCapRgb = akc.capRgb || hexToRgb01(akc.cap);
      var aLegRgb = akc.legendRgb || hexToRgb01(akc.legend);
      var aHovBoost = auxKeyHoverCur[ai] * mixScalar(0.018, 0.040, aAvailMix);
      var alm = auxKeyLocalMats[ai];
      var aBase = (slotCount + ai) * 32;
      for (var am = 0; am < 16; am++) inst[aBase + am] = alm[am];

      inst[aBase + 16] = clamp(aCapRgb[0] + aHovBoost, 0, 1);
      inst[aBase + 17] = clamp(aCapRgb[1] + aHovBoost, 0, 1);
      inst[aBase + 18] = clamp(aCapRgb[2] + aHovBoost, 0, 1);
      inst[aBase + 19] = aAvailMix;

      inst[aBase + 20] = aLegRgb[0];
      inst[aBase + 21] = aLegRgb[1];
      inst[aBase + 22] = aLegRgb[2];
      /* 对 #0 Orch：机械下沉锁存时在 v_legColor.a 编码负值 -orchLatchCur，由 KEYCAP_FS 解码点亮顶面字符与边缘紫金微光圈 */
      inst[aBase + 23] = (aIsOrch && aLatchT > 0.001 && auxKeyLiftCur[0] <= 0.002)
        ? -aLatchT
        : clamp(auxKeyLiftCur[ai], 0, 1);

      inst[aBase + 24] = ai * cellUw;
      inst[aBase + 25] = auxV0;
      inst[aBase + 26] = cellUw;
      inst[aBase + 27] = auxVh;

      inst[aBase + 28] = auxKeyHoverCur[ai];
      inst[aBase + 29] = auxKeyWaveGlow[ai];
      inst[aBase + 30] = aHeroChroma;
      inst[aBase + 31] = -(100 + ai); /* 负值专色种子：-(100+ai) 在 KEYCAP_FS 中映射高定紫金双核或副盘微标 */
    }
  }

  /* 将唯一浮空磁悬浮键交换至 instance 0（KEYCAP_VS/FS 不依赖 gl_InstanceID，主 Pass 仅对 instance 0 补绘 1 次微距立体底腔，strict 4 VAO 零新增） */
  var bestLiftVal = 0.015;
  var liftedInstIdx = -1;
  for (var li = 0; li < slotCount; li++) {
    if (keyLiftCur[li] > bestLiftVal) {
      bestLiftVal = keyLiftCur[li];
      liftedInstIdx = li;
    }
  }
  if (enableAuxPad) {
    for (var ali = 0; ali < AUX_SLOT_COUNT; ali++) {
      if (auxKeyLiftCur[ali] > bestLiftVal) {
        bestLiftVal = auxKeyLiftCur[ali];
        liftedInstIdx = slotCount + ali;
      }
    }
  }
  hasLiftedKeycapCavity = liftedInstIdx >= 0;
  if (liftedInstIdx > 0) {
    var lOff = liftedInstIdx * 32;
    for (var si = 0; si < 32; si++) {
      _tmpInstSwap32[si] = inst[si];
      inst[si] = inst[lOff + si];
      inst[lOff + si] = _tmpInstSwap32[si];
    }
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, glObjs.instanceBuf);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst);
}

function computeShadowGeomSignature(palette, shSize) {
  void palette;
  var m = fnvMixInt, q = Math.round, h = 2166136261;
  h = m(m(m(m(h, shSize | 0), enableAuxPad ? 1 : 0), q(orbitPitchCur * 120)), q(orbitYawCur * 120));
  h = m(m(m(m(h, q(auxOrbitPitchCur * 120)), q(auxOrbitYawCur * 120)), q(auxPhaseLiftY * 120)), introActive ? q(introElapsed * 500) : 0);
  h = m(m(m(h, q(effortLiftHeightCur * 500)), q(neighborSympathyCur * 12)), q(orchLatchCur * 500));
  h = m(m(m(m(h, q(liftPitchCur * 4)), q(liftRollCur * 4)), q(liftYawCur * 4)), q(liftMagXCur * 4));
  h = m(m(m(m(h, q(liftMagZCur * 4)), q(gyroPitchCur * 4)), q(gyroRollCur * 4)), q(gyroYawCur * 4));
  h = m(m(m(m(h, q(ctrlPressCur[0] * 60)), q(ctrlPressCur[1] * 60)), q(ctrlPressCur[2] * 60)), q(ctrlPressCur[3] * 60));
  h = m(m(m(m(h, q(knobAngleCur * 30)), q(artisanWaveDipCur * 120)), blindTapIdx), q(blindTapRemain * 120));
  h = m(m(h, auxPageWaveActive ? ((state.auxPage << 12) ^ q(auxPageWaveElapsed * 500)) : 0), waveRipples.length);
  for (var wi = 0; wi < waveRipples.length; wi++) {
    var wv = waveRipples[wi];
    h = m(m(m(m(h, q(wv.ox * 250)), q(wv.oz * 250)), q(wv.elapsed * 500)), q(wv.strength * 250));
  }
  var sz = state.lockedShakeZ, sa = state.lockedShakeAuxIndex;
  if (sz && sz.progress > 0 && sz.progress < 1) h = m(m(m(h, 0x535a), sz.z | 0), q(sz.progress * 500));
  if (sa && typeof sa === 'object' && sa.progress > 0 && sa.progress < 1) h = m(m(m(h, 0x5341), sa.auxIndex | 0), q(sa.progress * 500));
  else if (auxShakeActiveIdx >= 0 && auxShakeProgress < 1) h = m(m(m(h, 0x5342), auxShakeActiveIdx), q(auxShakeProgress * 500));
  for (var i = 0; i < slotCount; i++) {
    var kl = keyLiftCur[i], kp = keyPressCur[i];
    if (kl > 0.0005 || kp > 0.0005) h = m(m(m(h, (i + 1) * 131), q(kl * 500)), q(kp * 250));
  }
  if (enableAuxPad) for (var ai = 0; ai < AUX_SLOT_COUNT; ai++) {
    var akl = auxKeyLiftCur[ai], akp = auxKeyPressCur[ai];
    if (akl > 0.0005 || akp > 0.0005) h = m(m(m(h, (ai + 101) * 131), q(akl * 500)), q(akp * 250));
  }
  return h >>> 0;
}

function computeDynMeshSignature(palette, sw, amb, hwCtrl, fc) {
  var m = fnvMixInt, q = Math.round, h = fnvMixStr(2166136261, palette.id);
  h = m(m(m(m(m(h, enableAuxPad ? 1 : 0), q(clamp(orchLatchCur, 0, 1) * 20)), q((Number(amb) || 0) * 100)), hwCtrl.muted ? 1 : 0), hwCtrl.effortTier | 0);
  if (sw) {
    h = m(m(m(m(m(h, 0x5301), sw.isAux ? 1 : 0), sw.slotIndex | 0), q((sw.x || 0) * 500)), q((sw.z || 0) * 500));
    if (sw.stemRgb) h = m(m(m(h, q(sw.stemRgb[0] * 500)), q(sw.stemRgb[1] * 500)), q(sw.stemRgb[2] * 500));
    if (sw.ledRgb) h = m(m(m(h, q(sw.ledRgb[0] * 500)), q(sw.ledRgb[1] * 500)), q(sw.ledRgb[2] * 500));
  } else h = m(h, 0x5300);
  if (fc) {
    h = m(m(m(m(m(m(h, 0x4601), fc.isAux ? 1 : 0), fc.effortTier | 0), q((fc.originX || 0) * 500)), q((fc.originY || 0) * 500)), q((fc.originZ || 0) * 500));
    h = m(m(m(m(h, q((fc.gapH || 0) * 500)), q((fc.visAlpha || 0) * 100)), q(clamp(fc.slamCollapse || 0, 0, 1) * 20)), q(clamp(fc.orchBlend || 0, 0, 1) * 20));
    h = m(m(m(h, q(fc.elemRgb[0] * 500)), q(fc.elemRgb[1] * 500)), q(fc.elemRgb[2] * 500));
    h = m(m(m(h, q(fc.secondaryRgb[0] * 500)), q(fc.secondaryRgb[1] * 500)), q(fc.secondaryRgb[2] * 500));
  } else h = m(h, 0x4600);
  return h >>> 0;
}

var lastKeycapInstSig = -1;
function computeKeycapInstanceSignature(palette, shSig) {
  var m = fnvMixInt, q = Math.round, h = fnvMixStr(fnvMixStr(2166136261, palette.id), lastAuxAtlasSig);
  h = m(m(m(m(h, state.selectedZ == null ? -999 : (state.selectedZ | 0)), state.selectedAuxIndex == null ? -999 : (state.selectedAuxIndex | 0)), state.orchLatched ? 1 : 0), shSig | 0);
  for (var i = 0; i < slotCount; i++) {
    h = m(h, q(slotAvailCur[i] * 255));
    var kh = keyHoverCur[i], kw = keyWaveGlow[i];
    if (kh > 0.0005 || kw > 0.0005) h = m(m(m(h, (i + 1) * 97), q(kh * 500)), q(kw * 500));
  }
  if (enableAuxPad) for (var ai = 0; ai < AUX_SLOT_COUNT; ai++) {
    h = m(h, q(auxAvailCur[ai] * 255));
    var akh = auxKeyHoverCur[ai], akw = auxKeyWaveGlow[ai];
    if (akh > 0.0005 || akw > 0.0005) h = m(m(m(h, (ai + 201) * 97), q(akh * 500)), q(akw * 500));
  }
  return h >>> 0;
}
