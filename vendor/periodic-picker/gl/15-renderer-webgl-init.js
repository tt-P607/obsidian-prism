function beginLinkProgram(vsSrc, fsSrc) {
  var vs = gl.createShader(gl.VERTEX_SHADER);
  var fs = gl.createShader(gl.FRAGMENT_SHADER);
  var prog = gl.createProgram();
  if (!vs || !fs || !prog) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (prog) gl.deleteProgram(prog);
    return null;
  }
  gl.shaderSource(vs, vsSrc);
  gl.compileShader(vs);
  gl.shaderSource(fs, fsSrc);
  gl.compileShader(fs);
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  return { vs: vs, fs: fs, prog: prog };
}

function finishLinkProgram(handle) {
  if (!handle || !handle.prog) return null;
  if (!gl.getProgramParameter(handle.prog, gl.LINK_STATUS)) {
    /* 仅在链接失败的极少数异常路径才读取 shader 状态并释放全部句柄 */
    if (handle.vs) gl.deleteShader(handle.vs);
    if (handle.fs) gl.deleteShader(handle.fs);
    gl.deleteProgram(handle.prog);
    return null;
  }
  glRes.shaders.push(handle.vs);
  glRes.shaders.push(handle.fs);
  glRes.programs.push(handle.prog);
  return handle.prog;
}

function discardPendingProgram(handle) {
  if (!handle) return;
  if (handle.vs) gl.deleteShader(handle.vs);
  if (handle.fs) gl.deleteShader(handle.fs);
  if (handle.prog) gl.deleteProgram(handle.prog);
}

function createGlBuffer(target, data, usage) {
  var buf = gl.createBuffer();
  gl.bindBuffer(target, buf);
  gl.bufferData(target, data, usage || gl.STATIC_DRAW);
  glRes.buffers.push(buf);
  return buf;
}

function initShadowMapResources(targetSize, deferLink) {
  if (
    !gl ||
    typeof gl.createFramebuffer !== 'function' ||
    typeof gl.bindFramebuffer !== 'function' ||
    typeof gl.framebufferTexture2D !== 'function' ||
    typeof gl.checkFramebufferStatus !== 'function'
  ) {
    return null;
  }

  var shadowSize = targetSize === SHADOW_MAP_SIZE_REDUCED ? SHADOW_MAP_SIZE_REDUCED : SHADOW_MAP_SIZE_ULTRA;
  var fbConst = gl.FRAMEBUFFER || 0x8d40;
  var depthAttachConst = gl.DEPTH_ATTACHMENT || 0x8d00;
  var fbCompleteConst = gl.FRAMEBUFFER_COMPLETE || 0x8cd5;
  var depthCompConst = gl.DEPTH_COMPONENT || 0x1902;
  var nearestConst = gl.NEAREST || 0x2600;
  var noneConst = gl.NONE !== undefined ? gl.NONE : 0;

  var fbo = gl.createFramebuffer();
  var tex = gl.createTexture();
  if (!fbo || !tex) {
    if (fbo && typeof gl.deleteFramebuffer === 'function') gl.deleteFramebuffer(fbo);
    if (tex) gl.deleteTexture(tex);
    return null;
  }

  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, nearestConst);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, nearestConst);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  var candidates = [
    { internalFmt: gl.DEPTH_COMPONENT24 || 0x81a6, type: gl.UNSIGNED_INT || 0x1405 },
    { internalFmt: gl.DEPTH_COMPONENT16 || 0x81a5, type: gl.UNSIGNED_SHORT },
  ];

  var complete = false;
  var chosenCand = candidates[0];
  gl.bindFramebuffer(fbConst, fbo);
  for (var ci = 0; ci < candidates.length; ci++) {
    try {
      gl.texImage2D(
        gl.TEXTURE_2D, 0, candidates[ci].internalFmt,
        shadowSize, shadowSize, 0,
        depthCompConst, candidates[ci].type, null
      );
      gl.framebufferTexture2D(fbConst, depthAttachConst, gl.TEXTURE_2D, tex, 0);
      if (typeof gl.drawBuffers === 'function') gl.drawBuffers([noneConst]);
      if (typeof gl.readBuffer === 'function') gl.readBuffer(noneConst);
      if (gl.checkFramebufferStatus(fbConst) === fbCompleteConst) {
        complete = true;
        chosenCand = candidates[ci];
        break;
      }
    } catch (_fboErr) {
      complete = false;
    }
  }
  gl.bindFramebuffer(fbConst, null);
  gl.bindTexture(gl.TEXTURE_2D, null);

  if (!complete) {
    if (typeof gl.deleteFramebuffer === 'function') gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);
    return null;
  }

  /* 若 deferLink 为 true，则仅提交编译链接不在此处同步阻塞，留待所有 VAO/纹理上传后与 3 个主 PBR 程序一并检查 */
  var hShadowSolid = beginLinkProgram(SHADOW_SOLID_VS, SHADOW_EMPTY_FS);
  var hShadowKeycap = beginLinkProgram(SHADOW_KEYCAP_VS, SHADOW_EMPTY_FS);
  if (!hShadowSolid || !hShadowKeycap) {
    discardPendingProgram(hShadowSolid);
    discardPendingProgram(hShadowKeycap);
    if (typeof gl.deleteFramebuffer === 'function') gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);
    return null;
  }

  var shadowObj = {
    fbo: fbo,
    tex: tex,
    size: shadowSize,
    fbConst: fbConst,
    depthAttachConst: depthAttachConst,
    fbCompleteConst: fbCompleteConst,
    depthCompConst: depthCompConst,
    nearestConst: nearestConst,
    noneConst: noneConst,
    internalFmt: chosenCand.internalFmt,
    type: chosenCand.type,
    _pendingSolid: hShadowSolid,
    _pendingKeycap: hShadowKeycap,
    progSolid: null,
    progKeycap: null,
    uSolid: null,
    uKeycap: null,
  };

  if (!deferLink) {
    return finalizeShadowMapPrograms(shadowObj);
  }
  return shadowObj;
}

function finalizeShadowMapPrograms(shadowObj) {
  if (!shadowObj) return null;
  var progShadowSolid = finishLinkProgram(shadowObj._pendingSolid);
  var progShadowKeycap = finishLinkProgram(shadowObj._pendingKeycap);
  shadowObj._pendingSolid = null;
  shadowObj._pendingKeycap = null;
  if (!progShadowSolid || !progShadowKeycap) {
    if (typeof gl.deleteFramebuffer === 'function') gl.deleteFramebuffer(shadowObj.fbo);
    gl.deleteTexture(shadowObj.tex);
    return null;
  }
  glRes.framebuffers.push(shadowObj.fbo);
  glRes.textures.push(shadowObj.tex);
  activeShadowMapSize = shadowObj.size;
  shadowObj.progSolid = progShadowSolid;
  shadowObj.progKeycap = progShadowKeycap;
  shadowObj.uSolid = {
    lightViewProj: gl.getUniformLocation(progShadowSolid, 'u_lightViewProj'),
    model: gl.getUniformLocation(progShadowSolid, 'u_model'),
    hwDyn0: gl.getUniformLocation(progShadowSolid, 'u_hwDyn0'),
    hwDyn2: gl.getUniformLocation(progShadowSolid, 'u_hwDyn2'),
  };
  shadowObj.uKeycap = {
    lightViewProj: gl.getUniformLocation(progShadowKeycap, 'u_lightViewProj'),
    chassisMat: gl.getUniformLocation(progShadowKeycap, 'u_chassisMat'),
    auxChassisMat: gl.getUniformLocation(progShadowKeycap, 'u_auxChassisMat'),
  };
  return shadowObj;
}

/* 仅在 motionLevel 跨级切换（ultra 2048 <-> medium/low/subtle/off 1024）时按需重建 FBO 深度纹理 */
function ensureShadowMapSize(desiredSize) {
  var nextSize = desiredSize === SHADOW_MAP_SIZE_REDUCED ? SHADOW_MAP_SIZE_REDUCED : SHADOW_MAP_SIZE_ULTRA;
  activeShadowMapSize = nextSize;
  if (!gl || !glObjs || !glObjs.shadowPass || contextLost) {
    return;
  }
  var shPass = glObjs.shadowPass;
  if (shPass.size === nextSize) {
    return;
  }
  var rebuilt = false;
  try {
    gl.activeTexture(gl.TEXTURE0 + 1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindTexture(gl.TEXTURE_2D, shPass.tex);
    gl.texImage2D(
      gl.TEXTURE_2D, 0, shPass.internalFmt,
      nextSize, nextSize, 0,
      shPass.depthCompConst, shPass.type, null
    );
    gl.bindFramebuffer(shPass.fbConst, shPass.fbo);
    gl.framebufferTexture2D(shPass.fbConst, shPass.depthAttachConst, gl.TEXTURE_2D, shPass.tex, 0);
    if (typeof gl.drawBuffers === 'function') gl.drawBuffers([shPass.noneConst]);
    if (typeof gl.readBuffer === 'function') gl.readBuffer(shPass.noneConst);
    if (gl.checkFramebufferStatus(shPass.fbConst) === shPass.fbCompleteConst) {
      rebuilt = true;
    }
    gl.bindFramebuffer(shPass.fbConst, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } catch (_resizeShErr) {
    rebuilt = false;
  }

  if (!rebuilt) {
    try {
      var freshTex = gl.createTexture();
      if (freshTex) {
        gl.bindTexture(gl.TEXTURE_2D, freshTex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, shPass.nearestConst);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, shPass.nearestConst);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(
          gl.TEXTURE_2D, 0, shPass.internalFmt,
          nextSize, nextSize, 0,
          shPass.depthCompConst, shPass.type, null
        );
        gl.bindFramebuffer(shPass.fbConst, shPass.fbo);
        gl.framebufferTexture2D(shPass.fbConst, shPass.depthAttachConst, gl.TEXTURE_2D, freshTex, 0);
        if (gl.checkFramebufferStatus(shPass.fbConst) === shPass.fbCompleteConst) {
          var oldTex = shPass.tex;
          shPass.tex = freshTex;
          var oldIdx = glRes.textures.indexOf(oldTex);
          if (oldIdx >= 0) glRes.textures[oldIdx] = freshTex;
          else glRes.textures.push(freshTex);
          if (oldTex) gl.deleteTexture(oldTex);
          rebuilt = true;
        } else {
          gl.deleteTexture(freshTex);
        }
        gl.bindFramebuffer(shPass.fbConst, null);
        gl.bindTexture(gl.TEXTURE_2D, null);
      }
    } catch (_rebuildShErr) {
      rebuilt = false;
    }
  }

  if (rebuilt) {
    shPass.size = nextSize;
    shadowDirty = true;
    lastShadowGeomSig = -1;
  }
}

function initWebGLPipeline() {
  if (!gl) return false;
  /* 阶段 1：第一时间并发提交全部 5 个着色器程序（3 主 PBR + 2 阴影 Pass）给 GPU 后台并行编译，与后续 CPU VAO/Buffer/纹理上传 100% 重叠 */
  var hSolid = beginLinkProgram(SOLID_VS, SOLID_FS);
  var hKeycap = beginLinkProgram(KEYCAP_VS, KEYCAP_FS);
  var hScreen = beginLinkProgram(SCREEN_VS, SCREEN_FS);
  if (!hSolid || !hKeycap || !hScreen) {
    discardPendingProgram(hSolid);
    discardPendingProgram(hKeycap);
    discardPendingProgram(hScreen);
    return false;
  }
  /* 1024×1024 实时软阴影 FBO 提前建好并延迟检查链接状态，确保 5 程序并行编译零中途 stall */
  var pendingShadowPass = initShadowMapResources(resolveTargetShadowMapSize(), true);

  /* 1. 雕塑球帽 VAO + (90 主盘 + 6 副盘) 合批实例缓冲区（每实例 32 floats = 128 bytes，0 新增 VAO/Buffer） */
  var capGeom = buildSculptedKeycapGeometry();
  var capVao = gl.createVertexArray();
  glRes.vaos.push(capVao);
  gl.bindVertexArray(capVao);

  var capPosBuf = createGlBuffer(gl.ARRAY_BUFFER, capGeom.positions, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

  var capNormBuf = createGlBuffer(gl.ARRAY_BUFFER, capGeom.normals, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

  var capUvBuf = createGlBuffer(gl.ARRAY_BUFFER, capGeom.uvs, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);

  var capPartBuf = createGlBuffer(gl.ARRAY_BUFFER, capGeom.partFlags, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);

  var capIdxBuf = createGlBuffer(gl.ELEMENT_ARRAY_BUFFER, capGeom.indices, gl.STATIC_DRAW);

  var instanceFloats = new Float32Array(totalInstanceCapacity * 32);
  var instanceBuf = createGlBuffer(gl.ARRAY_BUFFER, instanceFloats, gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuf);
  var instStride = 32 * 4;
  for (var attr = 0; attr < 8; attr++) {
    var loc = 4 + attr;
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, instStride, attr * 16);
    gl.vertexAttribDivisor(loc, 1);
  }
  gl.bindVertexArray(null);
  void capPosBuf; void capNormBuf; void capUvBuf; void capPartBuf; void capIdxBuf;

  /* 2. 机身静态 VAO 与顶/底嵌入式 PVD 镜面大配重/动态机械轴体 VAO */
  function createSolidVao(usage) {
    var vao = gl.createVertexArray();
    glRes.vaos.push(vao);
    gl.bindVertexArray(vao);
    var bPos = createGlBuffer(gl.ARRAY_BUFFER, new Float32Array(12), usage);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    var bNorm = createGlBuffer(gl.ARRAY_BUFFER, new Float32Array(12), usage);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    var bCol = createGlBuffer(gl.ARRAY_BUFFER, new Float32Array(12), usage);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);
    var bParam = createGlBuffer(gl.ARRAY_BUFFER, new Float32Array(16), usage);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);
    var bUv = createGlBuffer(gl.ARRAY_BUFFER, new Float32Array(8), usage);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 2, gl.FLOAT, false, 0, 0);
    var bIdx = createGlBuffer(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(6), usage);
    gl.bindVertexArray(null);
    return { vao: vao, bPos: bPos, bNorm: bNorm, bCol: bCol, bParam: bParam, bUv: bUv, bIdx: bIdx, count: 0 };
  }

  var chassisGpu = createSolidVao(gl.STATIC_DRAW);
  var widgetsGpu = createSolidVao(gl.DYNAMIC_DRAW);

  /* 3. 一体极窄单内唇 AR 镀膜昼夜玻璃大屏 VAO */
  var scrVao = gl.createVertexArray();
  glRes.vaos.push(scrVao);
  gl.bindVertexArray(scrVao);
  var scrVerts = new Float32Array([
    DECK_X_MIN, DECK_GLASS_Y, DECK_Z_MAX,
    DECK_X_MAX, DECK_GLASS_Y, DECK_Z_MAX,
    DECK_X_MAX, DECK_GLASS_Y, DECK_Z_MIN,
    DECK_X_MIN, DECK_GLASS_Y, DECK_Z_MIN,
  ]);
  var scrUvs = new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]);
  var scrIdx = new Uint16Array([0, 1, 2, 0, 2, 3]);
  createGlBuffer(gl.ARRAY_BUFFER, scrVerts, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  createGlBuffer(gl.ARRAY_BUFFER, scrUvs, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
  createGlBuffer(gl.ELEMENT_ARRAY_BUFFER, scrIdx, gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  /* 4. 2048x2048 主盘 90 键 + 第 9 行副盘 6 槽动态图集纹理 (#1/5) */
  var anisoExt =
    gl.getExtension('EXT_texture_filter_anisotropic') ||
    gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
  var maxAniso = anisoExt ? Math.min(4, gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1) : 1;

  var atlasTex = gl.createTexture();
  glRes.textures.push(atlasTex);
  gl.bindTexture(gl.TEXTURE_2D, atlasTex);
  atlasSurf = renderLegendAtlasCanvas(doc, slots, grainAssets, state.auxModels, 'shared');
  lastAuxAtlasSig = computeAuxListSigQuick(state.auxModels);
  if (atlasSurf && atlasSurf.canvas) {
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasSurf.canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (anisoExt && maxAniso > 1) {
      gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
    }
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 0, 255, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  /* 5. RG8 细腻丝绒微纹高度场无缝平铺纹理 128x128 (#2/5) */
  var grainTex = gl.createTexture();
  glRes.textures.push(grainTex);
  gl.bindTexture(gl.TEXTURE_2D, grainTex);
  var rg8Internal = gl.RG8 || 0x822b;
  var rgFormat = gl.RG || 0x8227;
  var repeatWrap = gl.REPEAT || 0x2901;
  var unpackAlign = gl.UNPACK_ALIGNMENT || 0x0cf5;
  gl.pixelStorei(unpackAlign, 1);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(
    gl.TEXTURE_2D, 0, rg8Internal,
    grainAssets.size, grainAssets.size, 0,
    rgFormat, gl.UNSIGNED_BYTE, grainAssets.combinedRG
  );
  gl.pixelStorei(unpackAlign, 4);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeatWrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeatWrap);
  if (anisoExt && maxAniso > 1) {
    gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
  }

  /* 6. 64x32 RGB8 戏剧光摄影棚金属环境反射贴图 (#3/5) */
  var metalEnvTex = gl.createTexture();
  glRes.textures.push(metalEnvTex);
  gl.bindTexture(gl.TEXTURE_2D, metalEnvTex);
  var rgb8Internal = gl.RGB8 || 0x8051;
  var rgbFormat = gl.RGB || 0x1907;
  gl.pixelStorei(unpackAlign, 1);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(
    gl.TEXTURE_2D, 0, rgb8Internal,
    grainAssets.envW || 64, grainAssets.envH || 32, 0,
    rgbFormat, gl.UNSIGNED_BYTE, grainAssets.metalEnvRGB
  );
  gl.pixelStorei(unpackAlign, 4);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeatWrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  /* 7. 1600x480 昼夜双生动态屏幕纹理 (#4/5) */
  var oledTex = gl.createTexture();
  glRes.textures.push(oledTex);
  gl.bindTexture(gl.TEXTURE_2D, oledTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([7, 10, 17, 255]));
  oledTexAllocated = false;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (anisoExt && maxAniso > 1) {
    gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, maxAniso));
  }

  /* 8. 阶段 2：全部几何/纹理/阴影 FBO 已准备就绪后统一检验全部 5 个程序 LINK_STATUS（GPU 后台已完成并行编译） */
  var progSolid = finishLinkProgram(hSolid);
  var progKeycap = finishLinkProgram(hKeycap);
  var progScreen = finishLinkProgram(hScreen);
  var shadowPass = finalizeShadowMapPrograms(pendingShadowPass);
  if (!progSolid || !progKeycap || !progScreen) {
    return false;
  }
  shadowDirty = true;
  lastShadowGeomSig = -1;
  lastShadowDrawClockMs = -1000;
  shadowDeferredByDrag = false;
  lastDynMeshSig = -1;
  keycapInstanceDirty = true;

  var uboTarget = gl.UNIFORM_BUFFER || 0x8a11;
  var frameGlobalsUbo = createGlBuffer(uboTarget, _frameUboFloats, gl.DYNAMIC_DRAW);
  if (
    typeof gl.getUniformBlockIndex === 'function' &&
    typeof gl.uniformBlockBinding === 'function' &&
    typeof gl.bindBufferBase === 'function'
  ) {
    var uboProgs = [progSolid, progKeycap, progScreen];
    for (var ui = 0; ui < uboProgs.length; ui++) {
      var blockIdx = gl.getUniformBlockIndex(uboProgs[ui], 'FrameGlobals');
      if (blockIdx !== undefined && blockIdx !== null && blockIdx !== 0xffffffff && blockIdx >= 0) {
        gl.uniformBlockBinding(uboProgs[ui], blockIdx, 0);
      }
    }
    gl.bindBufferBase(uboTarget, 0, frameGlobalsUbo);
  }

  var uSolid = {
    model: gl.getUniformLocation(progSolid, 'u_model'),
    hwDyn0: gl.getUniformLocation(progSolid, 'u_hwDyn0'),
    hwDyn1: gl.getUniformLocation(progSolid, 'u_hwDyn1'),
    hwDyn2: gl.getUniformLocation(progSolid, 'u_hwDyn2'),
    liftCapShadow: gl.getUniformLocation(progSolid, 'u_liftCapShadow'),
    switchLightPos: gl.getUniformLocation(progSolid, 'u_switchLightPos'),
    switchLightColor: gl.getUniformLocation(progSolid, 'u_switchLightColor'),
    prismFocusPos: gl.getUniformLocation(progSolid, 'u_prismFocusPos'),
  };
  var uKeycap = {
    chassisMat: gl.getUniformLocation(progKeycap, 'u_chassisMat'),
    auxChassisMat: gl.getUniformLocation(progKeycap, 'u_auxChassisMat'),
    switchLightPos: gl.getUniformLocation(progKeycap, 'u_switchLightPos'),
    switchLightColor: gl.getUniformLocation(progKeycap, 'u_switchLightColor'),
    liftCapShadow: gl.getUniformLocation(progKeycap, 'u_liftCapShadow'),
  };
  var uScreen = {
    model: gl.getUniformLocation(progScreen, 'u_model'),
    glassTint: gl.getUniformLocation(progScreen, 'u_glassTint'),
    prismFocusPos: gl.getUniformLocation(progScreen, 'u_prismFocusPos'),
    screenOptics: gl.getUniformLocation(progScreen, 'u_screenOptics'),
    screenElemRgb: gl.getUniformLocation(progScreen, 'u_screenElemRgb'),
    screenAvail: gl.getUniformLocation(progScreen, 'u_screenAvail'),
  };

  /* 静态采样器单元初始化绑定一次即可，避免每帧重复 uniform1i */
  gl.useProgram(progSolid);
  gl.uniform1i(gl.getUniformLocation(progSolid, 'u_shadowTex'), 1);
  gl.uniform1i(gl.getUniformLocation(progSolid, 'u_grainTex'), 2);
  gl.uniform1i(gl.getUniformLocation(progSolid, 'u_metalEnvTex'), 3);
  gl.useProgram(progKeycap);
  gl.uniform1i(gl.getUniformLocation(progKeycap, 'u_atlasTex'), 0);
  gl.uniform1i(gl.getUniformLocation(progKeycap, 'u_shadowTex'), 1);
  gl.uniform1i(gl.getUniformLocation(progKeycap, 'u_grainTex'), 2);
  gl.uniform1i(gl.getUniformLocation(progKeycap, 'u_metalEnvTex'), 3);
  gl.useProgram(progScreen);
  gl.uniform1i(gl.getUniformLocation(progScreen, 'u_oledTex'), 0);
  gl.uniform1i(gl.getUniformLocation(progScreen, 'u_shadowTex'), 1);
  gl.useProgram(null);

  glObjs = {
    progSolid: progSolid,
    progKeycap: progKeycap,
    progScreen: progScreen,
    shadowPass: shadowPass,
    frameGlobalsUbo: frameGlobalsUbo,
    uSolid: uSolid,
    uKeycap: uKeycap,
    uScreen: uScreen,
    capVao: capVao,
    capIndexCount: capGeom.indexCount,
    capOuterIndexCount: capGeom.outerIndexCount !== undefined ? capGeom.outerIndexCount : capGeom.indexCount,
    capCavityIndexCount: capGeom.cavityIndexCount || 0,
    instanceFloats: instanceFloats,
    instanceBuf: instanceBuf,
    chassisGpu: chassisGpu,
    widgetsGpu: widgetsGpu,
    scrVao: scrVao,
    atlasTex: atlasTex,
    grainTex: grainTex,
    metalEnvTex: metalEnvTex,
    oledTex: oledTex,
  };
  return true;
}

if (gl && !initWebGLPipeline()) {
  gl = null;
  rendererMode = 'canvas2d';
  if (canvas && typeof canvas.getContext === 'function') {
    try {
      ctx2d = canvas.getContext('2d');
    } catch (_e2) {
      ctx2d = null;
    }
  }
}

/* WebGL Context Lost 对称保护 */
function onWebglContextLost(ev) {
  if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
  contextLost = true;
  cancelAnimLoop();
}
function onWebglContextRestored() {
  if (disposed || !gl) return;
  contextLost = false;
  lastOledSig = '';
  lastOledDiscreteSig = '';
  lastOledCoreSig = '';
  lastOledUploadMs = -1;
  oledPendingFlush = false;
  oledCoreTransitionStep = false;
  lastAuxAtlasSig = '';
  lastChassisThemeId = '';
  lastShadowGeomSig = -1;
  lastDynMeshSig = -1;
  lastKeycapInstSig = -1;
  shadowDeferredByDrag = false;
  shadowDirty = true;
  keycapInstanceDirty = true;
  oledTexAllocated = false;
  glRes = { programs: [], shaders: [], buffers: [], vaos: [], textures: [], framebuffers: [] };
  if (initWebGLPipeline()) {
    if (isEffectivelyPaused()) {
      pendingRenderWhilePaused = true;
    } else {
      renderFrame();
    }
  }
}
if (gl && canvas && typeof canvas.addEventListener === 'function') {
  canvas.addEventListener('webglcontextlost', onWebglContextLost, false);
  canvas.addEventListener('webglcontextrestored', onWebglContextRestored, false);
}
