function buildDynamicWidgetsMesh(params) {
  var mb = createMeshBuilder();
  var palette = params.palette;
  var switchInfo = params.switchInfo;
  var ambientMul = params.ambientMul;
  var energyPulse = params.energyPulse || 0;
  var hwCtrl = params.hwCtrl || null;

  /* 1. 左 1U 金属棱镜个性键 + 右 5U PVD 硬件控制铭牌舱（静态主/副盘底壳 PVD 配重已拆入静态 chassisGpu，仅保留纯动态组件） */
  buildArtisanPrismKeyMesh(mb, palette, hwCtrl, ambientMul);
  buildHardwareControlDeckMesh(mb, palette, hwCtrl, ambientMul);

  /* 2. 主盘拔起主角键原位暴露的微距五脚弧面凸透镜聚光镜真轴体 */
  if (switchInfo && !switchInfo.isAux) {
    buildActiveSwitchMesh(mb, switchInfo, palette, ambientMul, energyPulse);
  }

  var mainOpaqueCount = mb.getIndexCount();

  /* 3. 副盘不透明动态部件（副盘浮空键原位透明晶柱真轴体 + #0 Orch 锁存缝隙背光，绑定 auxChassisMat 共轨） */
  if (params.includeAuxPad) {
    if (switchInfo && switchInfo.isAux) {
      buildActiveSwitchMesh(mb, switchInfo, palette, ambientMul, energyPulse);
    }

    /* V12 `#0 Orch` 机械下沉自锁开关基座缝隙紫金锁存背光（绝不升起浮空光柱，仅在沉降轴座缝隙透出克制紫金微光圈） */
    var orchLatchGlow = clamp(Number(params.orchLatchGlow) || 0.0, 0.0, 1.0);
    if (orchLatchGlow > 0.008 && ambientMul > 0.01) {
      var ocx = AUX_COL0_X;
      var ocz = AUX_ROW_ZS[0];
      var oyPlate = PLATE_Y + 0.008;
      var oyRim = PLATE_Y + 0.058 + orchLatchGlow * 0.016;
      var latchEmis = orchLatchGlow * (palette.isLight ? 0.56 : 0.84) * Math.max(0.28, ambientMul) * (1.0 + energyPulse * 0.25);
      var matLatchCollar = [0.09, 0.14, latchEmis, 2];
      var purpleCol = [0.64, 0.38, 0.99];
      var amberCol = [0.99, 0.75, 0.22];
      var collarDualMid = mixRgb(purpleCol, amberCol, 0.44);
      var loopCollarIn = sampleG2RectLoop(ocx - 0.418, ocz - 0.418, ocx + 0.418, ocz + 0.418, 0.062, 6, 2.2);
      var loopCollarMid = sampleG2RectLoop(ocx - 0.456, ocz - 0.456, ocx + 0.456, ocz + 0.456, 0.072, 6, 2.2);
      var loopCollarOut = sampleG2RectLoop(ocx - 0.486, ocz - 0.486, ocx + 0.486, ocz + 0.486, 0.082, 6, 2.2);
      mb.addSmoothFilletStrip(
        loopCollarIn, oyPlate, 0.52, purpleCol,
        loopCollarMid, oyRim, 0.90, collarDualMid,
        matLatchCollar, false, 0.0, 0.0
      );
      mb.addSmoothFilletStrip(
        loopCollarMid, oyRim, 0.90, collarDualMid,
        loopCollarOut, oyPlate + 0.004, 0.48, shadeRgb(amberCol, 0.88),
        matLatchCollar, false, 0.0, 0.0
      );
    }
  }

  var opaqueIndexCount = mb.getIndexCount();
  var auxOpaqueCount = opaqueIndexCount - mainOpaqueCount;

  /* 4. 拔起轴座气隙内的 V11 随思考档位演化的「反重力全息环 + 轴底聚光柱 + 三维八面体折光微晶簇 + 散景光尘」
   *    （复用 widgetsGpu + progSolid，严格 0 新增 Program/VAO/Texture，自动区分主盘 chassisMat 与副盘 auxChassisMat！） */
  if (params.fluxCfg && !params.fluxCfg.isAux) {
    appendAntigravFluxToMesh(mb, params.fluxCfg);
  }
  var afterMainFluxIdx = mb.getIndexCount();
  var mainFluxCount = afterMainFluxIdx - opaqueIndexCount;

  if (params.fluxCfg && params.fluxCfg.isAux) {
    appendAntigravFluxToMesh(mb, params.fluxCfg);
  }
  var totalIndexCount = mb.getIndexCount();
  var auxFluxCount = totalIndexCount - afterMainFluxIdx;

  return mb.build({
    opaqueIndexCount: opaqueIndexCount,
    mainOpaqueCount: mainOpaqueCount,
    auxOpaqueCount: auxOpaqueCount,
    fluxIndexCount: totalIndexCount - opaqueIndexCount,
    mainFluxCount: mainFluxCount,
    auxFluxCount: auxFluxCount,
  });
}

/**
 * 在动态部件网格末尾追加 V11 随思考档位阶梯演化的「反重力场 + 三维八面体切面折光微晶托举 + 轴底光柱 + 散景星尘」：
 * - Low    (tier=0): 1 圈纤细聚光基环 + 6 颗三维八面体折光微晶 + 4 粒微散景光尘
 * - Medium (tier=1): 2 圈反向双磁通环 + 12 颗三维八面体折光微晶 + 8 粒散景光尘
 * - High   (tier=2): 2 圈双磁通环 + 高亮轴底垂直聚光光柱 + 20 颗高升腾八面体微晶 + 12 粒散景光尘
 * - Extra  (tier=3): 3 层全息交织磁通环 + 高亮轴底聚光光柱 + 28 颗螺旋升腾八面体微晶 + 16 粒散景光尘
 * - 支持双色棱镜折射（如 #0 Orchestrator 皇室紫晶 × 璀璨琥珀金双色微晶交替辉映），0 新增 Program/VAO/Texture！
 */
function appendAntigravFluxToMesh(mb, cfg) {
  var ox = cfg.originX;
  var oy = cfg.originY;
  var oz = cfg.originZ;
  var slamCollapse = clamp(cfg.slamCollapse || 0, 0, 1);
  var collapseScale = Math.max(0.0, 1.0 - slamCollapse * 0.94);
  if (collapseScale <= 0.002 || cfg.visAlpha <= 0.003) return;

  var tier = clamp(Math.round(Number(cfg.effortTier !== undefined ? cfg.effortTier : 1)), 0, 3);
  var effGapH = Math.max(0.025, cfg.gapH) * collapseScale;
  var phaseT = cfg.phaseT || 0;
  var ePulse = cfg.energyPulse || 0;
  var visAlpha = cfg.visAlpha;
  var elemRgb = cfg.elemRgb || [0.45, 0.72, 1.0];
  var secRgb = cfg.secondaryRgb || elemRgb;
  var orchBlend = clamp(cfg.orchBlend || 0, 0, 1);
  var orchPurpleRgb = [0.70, 0.44, 1.00];
  var orchGoldRgb = [1.00, 0.78, 0.22];
  var ringSecRgb = orchBlend > 0.01
    ? mixRgb(secRgb, mixRgb(orchPurpleRgb, orchGoldRgb, 0.46), 0.38 * orchBlend)
    : secRgb;

  /* 1. 随 effortTier 演化的全息磁通环（kind = 7.0）：Low 1 环 -> Medium/High 双磁通环 -> Extra 三层全息环 */
  var RING_SEGS = 48;
  var rings;
  if (tier === 0) {
    rings = [
      { rMid: 0.348, halfW: 0.028, yNorm: 0.22, slopeY: 0.010, ringIdx: 0.0, col: elemRgb },
    ];
  } else if (tier === 1) {
    rings = [
      { rMid: 0.382, halfW: 0.036, yNorm: 0.18, slopeY: 0.012, ringIdx: 0.0, col: elemRgb },
      { rMid: 0.276, halfW: 0.028, yNorm: 0.58, slopeY: -0.010, ringIdx: 1.0, col: ringSecRgb },
    ];
  } else if (tier === 2) {
    rings = [
      { rMid: 0.402, halfW: 0.038, yNorm: 0.16, slopeY: 0.014, ringIdx: 0.0, col: elemRgb },
      { rMid: 0.292, halfW: 0.031, yNorm: 0.58, slopeY: -0.011, ringIdx: 1.0, col: ringSecRgb },
    ];
  } else {
    rings = [
      { rMid: 0.422, halfW: 0.040, yNorm: 0.14, slopeY: 0.015, ringIdx: 0.0, col: elemRgb },
      { rMid: 0.324, halfW: 0.032, yNorm: 0.46, slopeY: -0.012, ringIdx: 1.0, col: ringSecRgb },
      { rMid: 0.232, halfW: 0.026, yNorm: 0.78, slopeY: 0.010, ringIdx: 2.0, col: mixRgb(elemRgb, ringSecRgb, 0.5) },
    ];
  }

  for (var ri = 0; ri < rings.length; ri++) {
    var rg = rings[ri];
    var rc = rg.col;
    var rIn = (rg.rMid - rg.halfW) * collapseScale;
    var rOut = (rg.rMid + rg.halfW) * collapseScale;
    var yInBase = (rg.yNorm - rg.slopeY) * effGapH;
    var yOutBase = (rg.yNorm + rg.slopeY) * effGapH;

    var ringVerts = [];
    for (var s = 0; s <= RING_SEGS; s++) {
      var u = s / RING_SEGS;
      var ang = u * TWO_PI;
      var ca = Math.cos(ang);
      var sa = Math.sin(ang);
      var lxIn = ca * rIn;
      var lzIn = sa * rIn;
      var lxOut = ca * rOut;
      var lzOut = sa * rOut;

      /* 将真实局部径向偏移原样写入 a_normal(lx, 0, lz)（不做归一化！），由 SOLID_VS 按 u_envParams.w 在 GPU 实时驱动呼吸脉动与空间摇摆 */
      var vIn = mb.pushVertexRawNormal(
        ox + lxIn, oy + yInBase, oz + lzIn,
        lxIn, 0, lzIn,
        rc[0], rc[1], rc[2],
        rg.ringIdx, visAlpha, slamCollapse, 7.0,
        u, -1.0
      );
      var vOut = mb.pushVertexRawNormal(
        ox + lxOut, oy + yOutBase, oz + lzOut,
        lxOut, 0, lzOut,
        rc[0], rc[1], rc[2],
        rg.ringIdx, visAlpha, slamCollapse, 7.0,
        u, 1.0
      );
      ringVerts.push(vIn, vOut);
    }
    for (var k = 0; k < RING_SEGS; k++) {
      var i0 = ringVerts[k * 2];
      var i1 = ringVerts[k * 2 + 1];
      var i2 = ringVerts[k * 2 + 2];
      var i3 = ringVerts[k * 2 + 3];
      mb.pushTri(i0, i1, i3);
      mb.pushTri(i0, i3, i2);
    }
  }

  /* 2. High (tier=2) & Extra (tier=3) 专属：高亮轴底垂直聚光能量光柱（Condenser Light Pillar, kind = 7.3） */
  if (tier >= 2) {
    var PILLAR_SEGS = 20;
    var pillarVis = visAlpha * (tier === 3 ? 0.96 : 0.78);
    var pRadBot = (tier === 3 ? 0.168 : 0.142) * collapseScale;
    var pRadTop = (tier === 3 ? 0.245 : 0.205) * collapseScale;
    var pY0 = oy - 0.015;
    var pY1 = oy + effGapH * 0.94;
    var pColBot = elemRgb;
    var pColTop = secRgb;
    var pVerts = [];
    for (var ps = 0; ps <= PILLAR_SEGS; ps++) {
      var pu = ps / PILLAR_SEGS;
      var pang = pu * TWO_PI;
      var pca = Math.cos(pang);
      var psa = Math.sin(pang);
      var pvBot = mb.pushVertex(
        ox + pca * pRadBot, pY0, oz + psa * pRadBot,
        pca, 0.15, psa,
        pColBot[0], pColBot[1], pColBot[2],
        tier, pillarVis, slamCollapse, 7.3,
        pu, 0.0
      );
      var pvTop = mb.pushVertex(
        ox + pca * pRadTop, pY1, oz + psa * pRadTop,
        pca, 0.25, psa,
        pColTop[0], pColTop[1], pColTop[2],
        tier, pillarVis, slamCollapse, 7.3,
        pu, 1.0
      );
      pVerts.push(pvBot, pvTop);
    }
    for (var pk = 0; pk < PILLAR_SEGS; pk++) {
      var pi0 = pVerts[pk * 2];
      var pi1 = pVerts[pk * 2 + 1];
      var pi2 = pVerts[pk * 2 + 2];
      var pi3 = pVerts[pk * 2 + 3];
      mb.pushTri(pi0, pi2, pi3);
      mb.pushTri(pi0, pi3, pi1);
    }
  }

  /* 3. 三维八面体/菱形切面折光微晶簇（Faceted Octahedral Micro-Crystals, kind = 7.6）：
   *    数量严格随 effortTier 阶梯倍增：Low: 6 颗 -> Medium: 12 颗 -> High: 20 颗 -> Extra: 28 颗 */
  var CRYSTAL_COUNTS_BY_TIER = [6, 12, 20, 28];
  var crystalCount = CRYSTAL_COUNTS_BY_TIER[tier];
  var spiralHeightBoost = 0.84 + tier * 0.085;
  var spreadBoost = 0.92 + tier * 0.095;

  for (var ci = 0; ci < crystalCount; ci++) {
    var cSeed = ((ci * 0.1379) + 0.09) % 1.0;
    var cLife = 0.14 + 0.68 * ((ci + 0.5) / crystalCount);
    var cFade =
      smoothstepScalar(0.0, 0.15, cLife) *
      (1.0 - smoothstepScalar(0.78, 1.0, cLife)) *
      collapseScale;
    if (cFade <= 0.005) continue;

    /* 奇偶交替映射主/辅双色棱镜晶体；当 orchLatched 开启时，~35% (7/20) 微晶混入紫晶×琥珀金双色编排微晶 */
    var baseCCol = (ci % 2 === 0) ? elemRgb : mixRgb(elemRgb, secRgb, 0.85);
    var isOrchShard = ((ci * 7 + 3) % 20) < 7;
    var orchShardRgb = (((ci * 3) % 2) === 0) ? orchPurpleRgb : orchGoldRgb;
    var cCol = (orchBlend > 0.01 && isOrchShard) ? mixRgb(baseCCol, orchShardRgb, orchBlend) : baseCCol;
    var cr = cCol[0], cg = cCol[1], cb = cCol[2];

    var cBaseAng = ci * 2.39996323;
    var ringBand = 0.215 + ((ci * 5) % 9) * 0.028;
    var cAng = cBaseAng + cLife * (1.35 + tier * 0.22);
    var cRad = ringBand * spreadBoost * (1.0 - cLife * 0.10) * collapseScale;
    var ccx = ox + Math.cos(cAng) * cRad;
    var ccy = oy + (0.06 + cLife * spiralHeightBoost) * effGapH;
    var ccz = oz + Math.sin(cAng) * cRad;

    var baseHalfW = (0.024 + (ci % 3) * 0.0065 + tier * 0.0025) * (0.76 + 0.24 * cFade);
    var halfH = baseHalfW * (1.58 + (ci % 2) * 0.24);
    var cVis = visAlpha * cFade * (0.90 + tier * 0.05);

    /* 每个八面体微晶独立慢速三维自旋姿态正交基 (eX, eY, eZ) */
    var spinYaw = ci * 1.13;
    var spinTilt = (ci % 3 - 1) * 0.24;
    var csY = Math.cos(spinYaw), snY = Math.sin(spinYaw);
    var csT = Math.cos(spinTilt), snT = Math.sin(spinTilt);

    var eXx = csY,          eXy = snT * snY,  eXz = snY * csT;
    var eYx = 0.0,          eYy = csT,        eYz = -snT;
    var eZx = -snY,         eZy = snT * csY,  eZz = csY * csT;

    var topPt = [ccx + eYx * halfH, ccy + eYy * halfH, ccz + eYz * halfH];
    var botPt = [ccx - eYx * halfH, ccy - eYy * halfH, ccz - eYz * halfH];
    var eqPts = [
      [ccx + eXx * baseHalfW, ccy + eXy * baseHalfW, ccz + eXz * baseHalfW],
      [ccx + eZx * baseHalfW, ccy + eZy * baseHalfW, ccz + eZz * baseHalfW],
      [ccx - eXx * baseHalfW, ccy - eXy * baseHalfW, ccz - eXz * baseHalfW],
      [ccx - eZx * baseHalfW, ccy - eZy * baseHalfW, ccz - eZz * baseHalfW],
    ];

    for (var f = 0; f < 4; f++) {
      var fNext = (f + 1) % 4;
      var pA = eqPts[f];
      var pB = eqPts[fNext];

      /* 上半锥切面 (topPt, pB, pA) */
      var u1x = pB[0] - topPt[0], u1y = pB[1] - topPt[1], u1z = pB[2] - topPt[2];
      var v1x = pA[0] - topPt[0], v1y = pA[1] - topPt[1], v1z = pA[2] - topPt[2];
      var fn1x = u1y * v1z - u1z * v1y;
      var fn1y = u1z * v1x - u1x * v1z;
      var fn1z = u1x * v1y - u1y * v1x;
      var vt0 = mb.pushVertex(topPt[0], topPt[1], topPt[2], fn1x, fn1y, fn1z, cr, cg, cb, cSeed + f * 0.13, cVis, slamCollapse, 7.6, 0.5, 1.0);
      var vt1 = mb.pushVertex(pB[0], pB[1], pB[2], fn1x, fn1y, fn1z, cr, cg, cb, cSeed + f * 0.13, cVis, slamCollapse, 7.6, 1.0, 0.0);
      var vt2 = mb.pushVertex(pA[0], pA[1], pA[2], fn1x, fn1y, fn1z, cr, cg, cb, cSeed + f * 0.13, cVis, slamCollapse, 7.6, 0.0, 0.0);
      mb.pushTri(vt0, vt1, vt2);

      /* 下半锥切面 (botPt, pA, pB) */
      var u2x = pA[0] - botPt[0], u2y = pA[1] - botPt[1], u2z = pA[2] - botPt[2];
      var v2x = pB[0] - botPt[0], v2y = pB[1] - botPt[1], v2z = pB[2] - botPt[2];
      var fn2x = u2y * v2z - u2z * v2y;
      var fn2y = u2z * v2x - u2x * v2z;
      var fn2z = u2x * v2y - u2y * v2x;
      var vb0 = mb.pushVertex(botPt[0], botPt[1], botPt[2], fn2x, fn2y, fn2z, cr, cg, cb, cSeed + f * 0.13 + 0.07, cVis, slamCollapse, 7.6, 0.5, -1.0);
      var vb1 = mb.pushVertex(pA[0], pA[1], pA[2], fn2x, fn2y, fn2z, cr, cg, cb, cSeed + f * 0.13 + 0.07, cVis, slamCollapse, 7.6, 0.0, 0.0);
      var vb2 = mb.pushVertex(pB[0], pB[1], pB[2], fn2x, fn2y, fn2z, cr, cg, cb, cSeed + f * 0.13 + 0.07, cVis, slamCollapse, 7.6, 1.0, 0.0);
      mb.pushTri(vb0, vb1, vb2);
    }
  }

  /* 4. 柔焦光学散景微星尘（Bokeh Motes, kind = 8.0，由 SOLID_VS 按 u_camPos 与 u_envParams.w 动态正对相机 Billboard 展开） */
  var MOTE_COUNTS_BY_TIER = [4, 8, 12, 16];
  var moteCount = MOTE_COUNTS_BY_TIER[tier];
  for (var mi = 0; mi < moteCount; mi++) {
    var seed = ((mi * 0.074) + 0.18) % 1.0;
    var life = 0.16 + 0.68 * ((mi + 0.5) / moteCount);
    var fade =
      smoothstepScalar(0.0, 0.18, life) *
      (1.0 - smoothstepScalar(0.74, 1.0, life)) *
      collapseScale;
    if (fade <= 0.004) continue;

    var baseMCol = (mi % 2 === 1) ? secRgb : elemRgb;
    var isOrchMote = ((mi * 7 + 2) % 20) < 7;
    var mCol = (orchBlend > 0.01 && isOrchMote)
      ? mixRgb(baseMCol, (mi % 2 === 0) ? orchPurpleRgb : orchGoldRgb, orchBlend)
      : baseMCol;
    var baseAng = mi * 2.39996323 + 0.8;
    var baseRad = 0.145 + ((mi * 7) % 10) * 0.028;
    var moteScale = 0.028 + (mi % 3) * 0.007;
    var spiralAng = baseAng + life * 1.65;
    var rad = baseRad * spreadBoost * (1.0 - life * 0.16) * collapseScale;
    var mcx = ox + Math.cos(spiralAng) * rad;
    var mcy = oy + (0.08 + life * 0.88) * effGapH;
    var mcz = oz + Math.sin(spiralAng) * rad;
    var rSize = moteScale * (0.82 + 0.48 * Math.sin(seed * 19.1) * 0.5) * (0.72 + 0.28 * fade);
    var mVis = visAlpha * fade;

    var q0 = mb.pushVertexRawNormal(
      mcx, mcy, mcz,
      rSize, 0, 0, mCol[0], mCol[1], mCol[2], seed, mVis, slamCollapse, 8.0, -1.0, -1.0
    );
    var q1 = mb.pushVertexRawNormal(
      mcx, mcy, mcz,
      rSize, 0, 0, mCol[0], mCol[1], mCol[2], seed, mVis, slamCollapse, 8.0, 1.0, -1.0
    );
    var q2 = mb.pushVertexRawNormal(
      mcx, mcy, mcz,
      rSize, 0, 0, mCol[0], mCol[1], mCol[2], seed, mVis, slamCollapse, 8.0, 1.0, 1.0
    );
    var q3 = mb.pushVertexRawNormal(
      mcx, mcy, mcz,
      rSize, 0, 0, mCol[0], mCol[1], mCol[2], seed, mVis, slamCollapse, 8.0, -1.0, 1.0
    );
    mb.pushTri(q0, q1, q2);
    mb.pushTri(q0, q2, q3);
  }
}
