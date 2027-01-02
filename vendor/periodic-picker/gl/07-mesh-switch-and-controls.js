/**
 * 精雕 V8 拔起键槽内的微距五脚聚光镜客制化机械轴（buildActiveSwitchMesh）：
 * 支持切档位能量共振脉冲（energyPulse）温润增亮南向弧面凸透镜聚光镜
 */
function buildActiveSwitchMesh(mb, switchInfo, palette, ambientMul, energyPulse) {
  var sx = switchInfo.x;
  var sz = switchInfo.z;
  var stemRgb = switchInfo.stemRgb;
  var ledRgb = switchInfo.ledRgb;
  var lift = clamp(switchInfo.lift, 0, 1);
  var pulseBoost = 1.0 + clamp(Number(energyPulse) || 0, 0, 1.5) * 0.72;

  var botHousingRgb = palette.isLight ? [0.16, 0.18, 0.22] : [0.10, 0.12, 0.15];
  var pcBaseRgb = palette.isLight ? [0.40, 0.45, 0.54] : [0.26, 0.31, 0.39];
  var goldRgb = [0.92, 0.74, 0.30];
  var matHousingBase = [0.50, 0.14, 0.0, 6];
  var matGoldLeaf = [0.14, 0.96, 0.02, 1];
  var matPomStem = [0.22, 0.06, 0.02, 6];
  var matFrostedPc = [0.18, 0.06, 0.0, 5];

  var ledActive = ambientMul > 0.01 && lift > 0.03;
  var glowStrength = ledActive ? ambientMul * smoothstepScalar(0.02, 0.45, lift) * pulseBoost : 0.0;
  var litPcRgb = ledActive ? mixRgb(pcBaseRgb, ledRgb, clamp(0.22 * glowStrength, 0, 0.52)) : pcBaseRgb;
  var pcEdgeRgb = mixRgb(litPcRgb, [0.88, 0.93, 0.99], 0.38);

  /* 1. 五脚轴底壳定位法兰底座 + 左右两侧 PCB 防呆塑料侧柱凸耳 + 北侧金属簧片内透细节 */
  mb.addBox(
    sx - 0.382, PLATE_Y, sz - 0.382,
    sx + 0.382, PLATE_Y + 0.068, sz + 0.382,
    botHousingRgb, shadeRgb(botHousingRgb, 0.78), matHousingBase, null, true
  );
  var lugRgb = shadeRgb(botHousingRgb, 1.32, 0.03);
  mb.addChamferedBlock(
    sx - 0.412, PLATE_Y + 0.015, sz - 0.145,
    sx - 0.346, PLATE_Y + 0.156, sz + 0.145,
    0.016, lugRgb, shadeRgb(lugRgb, 1.25), shadeRgb(lugRgb, 0.85),
    matHousingBase, matHousingBase, true
  );
  mb.addChamferedBlock(
    sx + 0.346, PLATE_Y + 0.015, sz - 0.145,
    sx + 0.412, PLATE_Y + 0.156, sz + 0.145,
    0.016, lugRgb, shadeRgb(lugRgb, 1.25), shadeRgb(lugRgb, 0.85),
    matHousingBase, matHousingBase, true
  );
  mb.addBox(sx - 0.315, PLATE_Y, sz - 0.048, sx - 0.235, PLATE_Y + 0.092, sz + 0.048, shadeRgb(lugRgb, 1.15), null, matHousingBase, null, true);
  mb.addBox(sx + 0.235, PLATE_Y, sz - 0.048, sx + 0.315, PLATE_Y + 0.092, sz + 0.048, shadeRgb(lugRgb, 1.15), null, matHousingBase, null, true);

  mb.addChamferedBlock(
    sx - 0.155, PLATE_Y + 0.070, sz - 0.295,
    sx + 0.165, PLATE_Y + 0.228, sz - 0.192,
    0.020, goldRgb, [1.0, 0.92, 0.62], shadeRgb(goldRgb, 0.80),
    matGoldLeaf, matGoldLeaf, true
  );

  /* 2. 半透雾面轴体上盖（梯形斜切四棱台翼面 + 左右微距卡扣翼台阶） */
  var hy0 = PLATE_Y + 0.068;
  var hyMid = PLATE_Y + 0.168;
  var hyTop = PLATE_Y + 0.252;
  mb.addChamferedBlock(
    sx - 0.352, hy0, sz - 0.348,
    sx - 0.194, hyTop, sz + 0.342,
    0.036, litPcRgb, pcEdgeRgb, shadeRgb(litPcRgb, 0.86),
    matFrostedPc, matFrostedPc, true
  );
  mb.addChamferedBlock(
    sx + 0.194, hy0, sz - 0.348,
    sx + 0.352, hyTop, sz + 0.342,
    0.036, litPcRgb, pcEdgeRgb, shadeRgb(litPcRgb, 0.86),
    matFrostedPc, matFrostedPc, true
  );
  mb.addChamferedBlock(
    sx - 0.396, hy0 + 0.012, sz - 0.112,
    sx - 0.342, hyMid + 0.028, sz + 0.112,
    0.015, shadeRgb(litPcRgb, 1.06), pcEdgeRgb, shadeRgb(litPcRgb, 0.84),
    matFrostedPc, matFrostedPc, true
  );
  mb.addChamferedBlock(
    sx + 0.342, hy0 + 0.012, sz - 0.112,
    sx + 0.396, hyMid + 0.028, sz + 0.112,
    0.015, shadeRgb(litPcRgb, 1.06), pcEdgeRgb, shadeRgb(litPcRgb, 0.84),
    matFrostedPc, matFrostedPc, true
  );
  mb.addChamferedBlock(
    sx - 0.206, hy0, sz - 0.352,
    sx + 0.206, hyTop - 0.014, sz - 0.196,
    0.028, litPcRgb, pcEdgeRgb, shadeRgb(litPcRgb, 0.86),
    matFrostedPc, matFrostedPc, true
  );
  mb.addChamferedBlock(
    sx - 0.206, hy0, sz + 0.180,
    sx + 0.206, PLATE_Y + 0.202, sz + 0.348,
    0.020, litPcRgb, pcEdgeRgb, shadeRgb(litPcRgb, 0.86),
    matFrostedPc, matFrostedPc, true
  );

  mb.addBox(
    sx - 0.194, PLATE_Y + 0.070, sz - 0.196,
    sx + 0.194, PLATE_Y + 0.238, sz + 0.182,
    [0.06, 0.07, 0.09], [0.05, 0.06, 0.08], [0.52, 0.10, 0, 6], null, true
  );

  /* 3. 南向高透弧面凸透镜 LED 聚光镜（Convex Condenser Lens，8x5 连续球冠网格） */
  var lensXHalf = 0.148;
  var lensZHalf = 0.062;
  var lensCz = sz + 0.252;
  var lensBaseY = PLATE_Y + 0.198;
  var lensCrownH = 0.078;
  var lensCols = 8;
  var lensRows = 5;
  var lensCoreCol = ledActive ? mixRgb(ledRgb, [1.0, 0.99, 0.97], 0.34) : shadeRgb(pcBaseRgb, 1.15);
  var lensRimCol = ledActive ? shadeRgb(ledRgb, 0.92, 0.04) : pcBaseRgb;

  mb.addChamferedBlock(
    sx - lensXHalf - 0.014, PLATE_Y + 0.176, lensCz - lensZHalf - 0.014,
    sx + lensXHalf + 0.014, lensBaseY + 0.008, lensCz + lensZHalf + 0.014,
    0.012, litPcRgb, pcEdgeRgb, shadeRgb(litPcRgb, 0.85),
    matFrostedPc, matFrostedPc, true
  );

  for (var lr2 = 0; lr2 < lensRows; lr2++) {
    for (var lc2 = 0; lc2 < lensCols; lc2++) {
      var ux0 = (lc2 / lensCols) * 2.0 - 1.0;
      var ux1 = ((lc2 + 1) / lensCols) * 2.0 - 1.0;
      var vz0 = (lr2 / lensRows) * 2.0 - 1.0;
      var vz1 = ((lr2 + 1) / lensRows) * 2.0 - 1.0;
      var uMid = (ux0 + ux1) * 0.5;
      var vMid = (vz0 + vz1) * 0.5;

      var evalLensPt = function (uVal, vVal) {
        var rq = Math.min(1.0, uVal * uVal * 0.86 + vVal * vVal * 0.86 + uVal * uVal * vVal * vVal * 0.14);
        var dp = (Math.sqrt(Math.max(0.0, 1.0 - rq * 0.88)) - Math.sqrt(0.12)) / (1.0 - Math.sqrt(0.12));
        return [
          sx + uVal * lensXHalf * (1.0 - 0.08 * vVal * vVal),
          lensBaseY + dp * lensCrownH,
          lensCz + vVal * lensZHalf * (1.0 - 0.08 * uVal * uVal),
          dp,
        ];
      };
      var lp00 = evalLensPt(ux0, vz0);
      var lp10 = evalLensPt(ux1, vz0);
      var lp11 = evalLensPt(ux1, vz1);
      var lp01 = evalLensPt(ux0, vz1);
      var dpAvg = (lp00[3] + lp10[3] + lp11[3] + lp01[3]) * 0.25;
      var focusT = Math.pow(clamp(dpAvg, 0, 1), 1.6);
      var patchCol = mixRgb(lensRimCol, lensCoreCol, focusT);
      var patchEmis = ledActive ? (0.16 + 0.66 * focusT) * glowStrength : 0.0;
      mb.addQuad(
        [lp00[0], lp00[1], lp00[2]],
        [lp01[0], lp01[1], lp01[2]],
        [lp11[0], lp11[1], lp11[2]],
        [lp10[0], lp10[1], lp10[2]],
        [uMid * 0.64, 1.0, vMid * 0.76],
        patchCol,
        [0.06, 0.08, patchEmis, 2]
      );
    }
  }

  /* 4. 顶部中央精雕 V14 官方双色光谱透明切割棱镜水晶轴柱（Dual-Tone Faceted Crystal Switch Stem + Box Shroud + Cross [+]，色度保护防冲白） */
  var stemTopSpec = switchInfo.stemTopRgb || ledRgb;
  var stemBot = PLATE_Y + 0.236;
  var boxWallTop = PLATE_Y + 0.456;
  var crossTop = PLATE_Y + 0.514;
  var crystalEmis = ledActive ? clamp((0.36 + 0.42 * glowStrength), 0.18, 0.94) : 0.04;
  var matCrystalStem = [0.04, 0.10, crystalEmis, 2];
  var matCrystalFacet = [0.06, 0.12, crystalEmis * 0.84, 2];
  var stemBaseCol = mixRgb(stemRgb, [0.92, 0.96, 1.0], 0.04);
  var stemMidCol = mixRgb(mixRgb(stemRgb, stemTopSpec, 0.52), [1.0, 1.0, 1.0], 0.08);
  var stemTopCol = mixRgb(stemTopSpec, [1.0, 1.0, 1.0], 0.14);
  var stemChamferCol = mixRgb(stemTopSpec, [1.0, 1.0, 1.0], 0.26);
  var stemSideCol = mixRgb(stemBaseCol, stemMidCol, 0.46);
  var stemWallCol = mixRgb(stemMidCol, stemTopCol, 0.54);

  /* 透明多棱切割晶体底座裙领（12 切面斜切棱镜晶冠，自下而上绽放官方双色光谱内部折射） */
  var crBaseLoop = sampleCircleLoop(sx, sz, 0.285, 12, Math.PI / 12);
  var crMidLoop = sampleCircleLoop(sx, sz, 0.232, 12, Math.PI / 12);
  var crCrownLoop = sampleCircleLoop(sx, sz, 0.194, 12, Math.PI / 12);
  mb.addSmoothFilletStrip(
    crBaseLoop, PLATE_Y + 0.215, 0.34, stemBaseCol,
    crMidLoop, PLATE_Y + 0.330, 0.62, stemMidCol,
    matCrystalFacet, false, 0.68, 0.96
  );
  mb.addSmoothFilletStrip(
    crMidLoop, PLATE_Y + 0.330, 0.66, stemWallCol,
    crCrownLoop, PLATE_Y + 0.415, 0.88, stemTopCol,
    matCrystalStem, false, 0.82, 0.98
  );

  var bwOuter = 0.178;
  var bwThick = 0.028;
  mb.addChamferedBlock(
    sx - bwOuter, stemBot, sz + bwOuter - bwThick,
    sx + bwOuter, boxWallTop, sz + bwOuter,
    0.009, stemWallCol, stemChamferCol, stemSideCol, matCrystalFacet, matCrystalStem, true
  );
  mb.addChamferedBlock(
    sx - bwOuter, stemBot, sz - bwOuter,
    sx + bwOuter, boxWallTop, sz - bwOuter + bwThick,
    0.009, stemWallCol, stemChamferCol, stemSideCol, matCrystalFacet, matCrystalStem, true
  );
  mb.addChamferedBlock(
    sx - bwOuter, stemBot, sz - bwOuter + bwThick,
    sx - bwOuter + bwThick, boxWallTop, sz + bwOuter - bwThick,
    0.009, stemWallCol, stemChamferCol, stemSideCol, matCrystalFacet, matCrystalStem, true
  );
  mb.addChamferedBlock(
    sx + bwOuter - bwThick, stemBot, sz - bwOuter + bwThick,
    sx + bwOuter, boxWallTop, sz + bwOuter - bwThick,
    0.009, stemWallCol, stemChamferCol, stemSideCol, matCrystalFacet, matCrystalStem, true
  );

  mb.addChamferedBlock(
    sx - 0.130, stemBot, sz - 0.038,
    sx + 0.130, crossTop, sz + 0.038,
    0.012, stemTopCol, stemChamferCol, stemSideCol, matCrystalStem, matCrystalStem, true
  );
  mb.addChamferedBlock(
    sx - 0.038, stemBot, sz - 0.130,
    sx + 0.038, crossTop, sz + 0.130,
    0.012, stemTopCol, stemChamferCol, stemSideCol, matCrystalStem, matCrystalStem, true
  );
}

/**
 * 辅助环路采样：生成与 sampleG2RectLoop 绕向严格一致的圆环 / 钻石滚花多棱环顶点序列
 */
function sampleCircleLoop(cx, cz, radiusOrFn, segs, phaseOffset) {
  var pts = [];
  var ph = phaseOffset || 0;
  for (var i = 0; i < segs; i++) {
    var ang = ph + (i / segs) * TWO_PI;
    var ca = Math.cos(ang);
    var sa = Math.sin(ang);
    var r = typeof radiusOrFn === 'function' ? radiusOrFn(i, ang) : radiusOrFn;
    pts.push({
      x: cx + ca * r,
      z: cz + sa * r,
      nx: ca,
      nz: sa,
    });
  }
  return pts;
}

/**
 * 辅助刚体旋转微雕亮条（用于旋钮刻度槽、`×` 立体十字亮纹、准星与双平行棱镜蚀刻脊）
 */
function addRotatedChamferBar(mb, cx, cz, y0, y1, halfLen, halfWid, angleRad, bevel, colTop, colChamfer, colSide, matBody, matChamfer, rimMask) {
  var ca = Math.cos(angleRad);
  var sa = Math.sin(angleRad);
  var rm = rimMask || 0;
  function rotPt(lx, y, lz) {
    return [cx + lx * ca - lz * sa, y, cz + lx * sa + lz * ca];
  }
  function rotN(nx, ny, nz) {
    return [nx * ca - nz * sa, ny, nx * sa + nz * ca];
  }
  var bx = Math.max(0.002, halfLen - bevel);
  var bz = Math.max(0.002, halfWid - bevel);
  var yb = y1 - bevel * 0.82;
  var uvTop = [rm * 0.35, 0.25];
  var uvBev = [rm, 0.50];

  mb.addQuad(
    rotPt(-bx, y1, bz), rotPt(bx, y1, bz), rotPt(bx, y1, -bz), rotPt(-bx, y1, -bz),
    [0, 1, 0], colTop, matBody, uvTop, uvTop, uvTop, uvTop
  );
  mb.addQuad(
    rotPt(-halfLen, yb, halfWid), rotPt(halfLen, yb, halfWid), rotPt(bx, y1, bz), rotPt(-bx, y1, bz),
    rotN(0, 0.72, 0.70), colChamfer, matChamfer, uvBev, uvBev, uvBev, uvBev
  );
  mb.addQuad(
    rotPt(halfLen, yb, -halfWid), rotPt(-halfLen, yb, -halfWid), rotPt(-bx, y1, -bz), rotPt(bx, y1, -bz),
    rotN(0, 0.72, -0.70), colChamfer, matChamfer, uvBev, uvBev, uvBev, uvBev
  );
  mb.addQuad(
    rotPt(halfLen, yb, halfWid), rotPt(halfLen, yb, -halfWid), rotPt(bx, y1, -bz), rotPt(bx, y1, bz),
    rotN(0.70, 0.72, 0), colChamfer, matChamfer, uvBev, uvBev, uvBev, uvBev
  );
  mb.addQuad(
    rotPt(-halfLen, yb, -halfWid), rotPt(-halfLen, yb, halfWid), rotPt(-bx, y1, bz), rotPt(-bx, y1, -bz),
    rotN(-0.70, 0.72, 0), colChamfer, matChamfer, uvBev, uvBev, uvBev, uvBev
  );
  mb.addQuad(
    rotPt(-halfLen, y0, halfWid), rotPt(halfLen, y0, halfWid), rotPt(halfLen, yb, halfWid), rotPt(-halfLen, yb, halfWid),
    rotN(0, 0, 1), colSide, matBody
  );
  mb.addQuad(
    rotPt(halfLen, y0, -halfWid), rotPt(-halfLen, y0, -halfWid), rotPt(-halfLen, yb, -halfWid), rotPt(halfLen, yb, -halfWid),
    rotN(0, 0, -1), colSide, matBody
  );
  mb.addQuad(
    rotPt(halfLen, y0, halfWid), rotPt(halfLen, y0, -halfWid), rotPt(halfLen, yb, -halfWid), rotPt(halfLen, yb, halfWid),
    rotN(1, 0, 0), colSide, matBody
  );
  mb.addQuad(
    rotPt(-halfLen, y0, -halfWid), rotPt(-halfLen, y0, halfWid), rotPt(-halfLen, yb, halfWid), rotPt(-halfLen, yb, -halfWid),
    rotN(-1, 0, 0), colSide, matBody
  );
}

/**
 * 左 1U 缺口 (col=2, row=1 => x=-7.5, z=-2.56)：
 * 构建 1U CNC 拉丝钛/黑钛磁吸棱镜个性键（Artisan Metal Prism Keycap, action: 'prism-wave'）
 * - 底部精密阳极磁吸护座封死定位板黑坑
 * - 四斜面 CNC 钛金属键裙 + 顶面内沉八角盘 + 立体八面体金字塔棱镜浮雕切面高光
 */
function buildArtisanPrismKeyMesh(mb, palette, hwCtrl, ambientMul) {
  var cx = ARTISAN_WAVE_X;
  var cz = ROW1_Z;
  void hwCtrl;

  var baseCol = hexToRgb01(palette.artisanMetal || palette.hwDeckPanel || palette.caseChamfer);
  var rimCol = hexToRgb01(palette.artisanRim || palette.caseChamfer);
  var collarCol = hexToRgb01(palette.hwDeckBody || palette.caseStep || palette.caseBody);
  var tiBody = baseCol;
  var tiChamfer = mixRgb(tiBody, rimCol, palette.isLight ? 0.56 : 0.62);
  var tiDark = shadeRgb(tiBody, 0.72);

  var matCollar = [palette.isLight ? 0.22 : 0.25, 0.90, 0.0, 0];
  /* wid=1 (11.0 / 11.25): 1U 棱镜键浮沉与悬停提亮交由 SOLID_VS / SHADOW_SOLID_VS GPU Uniform 实时驱动 */
  var matTiSkirt = [palette.isLight ? 0.14 : 0.15, 0.95, 0.0, 11.0];
  var matTiFacet = [palette.isLight ? 0.075 : 0.085, 0.98, 0.02 * ambientMul, 11.25];

  /* 1. 底部 CNC 磁吸金属底座护圈（严丝合缝封住 col=2, row=1 槽底） */
  var collarBot = sampleG2RectLoop(cx - 0.485, cz - 0.485, cx + 0.485, cz + 0.485, 0.085, 6, 2.2);
  var collarTop = sampleG2RectLoop(cx - 0.472, cz - 0.472, cx + 0.472, cz + 0.472, 0.078, 6, 2.2);
  mb.addSmoothFilletStrip(
    collarBot, PLATE_Y, 0.15, shadeRgb(collarCol, 0.75),
    collarTop, 0.032, 0.65, collarCol,
    matCollar, false, 0.0, 0.28
  );
  mb.addLoopCap(collarTop, 0.032, shadeRgb(collarCol, 0.68), matCollar, false);

  /* 2. 1U 钛金属个性键主体（静态基准位构建，Y 行程与悬停高光走 GPU Uniform） */
  var y0 = CAP_Y_BASE + 0.018;
  var yMid = y0 + 0.48;
  var yShoulder = y0 + 0.565;
  var yWell = y0 + 0.538;

  var loopBase = sampleG2RectLoop(cx - 0.458, cz - 0.458, cx + 0.458, cz + 0.458, 0.066, 8, 2.22);
  var loopMid = sampleG2RectLoop(cx - 0.382, cz - 0.390, cx + 0.382, cz + 0.374, 0.068, 8, 2.22);
  var loopTopOut = sampleG2RectLoop(cx - 0.354, cz - 0.362, cx + 0.354, cz + 0.346, 0.068, 8, 2.22);
  var loopTopIn = sampleG2RectLoop(cx - 0.288, cz - 0.296, cx + 0.288, cz + 0.280, 0.056, 8, 2.18);

  mb.addSmoothFilletStrip(
    loopBase, y0, 0.19, tiDark,
    loopMid, yMid, 0.22, tiBody,
    matTiSkirt, false, 0.08, 0.24
  );
  mb.addSmoothFilletStrip(
    loopMid, yMid, 0.58, mixRgb(tiBody, tiChamfer, 0.55),
    loopTopOut, yShoulder, 0.82, tiChamfer,
    matTiFacet, false, 0.78, 0.94
  );
  mb.addSmoothFilletStrip(
    loopTopIn, yWell, 0.62, tiDark,
    loopTopOut, yShoulder, 0.84, tiChamfer,
    matTiFacet, true, 0.42, 0.88
  );
  mb.addLoopCap(loopTopIn, yWell, shadeRgb(tiBody, 0.82), matTiSkirt, false);

  /* 3. 顶面正中央：立体八面体金字塔棱镜浮雕切面冠（8 独立平面法线切面汇聚中央尖峰，流转冷冽光谱火彩） */
  var pCz = cz - 0.008;
  var octR = 0.228;
  var octBaseY = yWell - 0.002;
  var octApexY = y0 + 0.652;
  var octRimMask = 0.68;
  for (var fi = 0; fi < 8; fi++) {
    var a0 = (fi / 8) * TWO_PI + Math.PI * 0.125;
    var a1 = ((fi + 1) / 8) * TWO_PI + Math.PI * 0.125;
    var aMid = (a0 + a1) * 0.5;
    var xA = cx + Math.cos(a0) * octR;
    var zA = pCz + Math.sin(a0) * octR;
    var xB = cx + Math.cos(a1) * octR;
    var zB = pCz + Math.sin(a1) * octR;

    var fnx = Math.cos(aMid) * 0.54;
    var fny = 0.84;
    var fnz = Math.sin(aMid) * 0.54;
    var lightBias = clamp(fnx * -0.45 + fnz * 0.48, -1.0, 1.0);
    var facetCol = lightBias >= 0
      ? mixRgb(tiBody, rimCol, 0.30 + lightBias * 0.48)
      : shadeRgb(tiBody, 0.72 + (1.0 + lightBias) * 0.22);

    var vApex = mb.pushVertex(
      cx, octApexY, pCz,
      fnx * 0.65, 0.92, fnz * 0.65,
      rimCol[0], rimCol[1], rimCol[2],
      matTiFacet[0], matTiFacet[1], matTiFacet[2], matTiFacet[3],
      0.96, fi / 8
    );
    var vB = mb.pushVertex(
      xB, octBaseY, zB,
      fnx, fny, fnz,
      facetCol[0], facetCol[1], facetCol[2],
      matTiFacet[0], matTiFacet[1], matTiFacet[2], matTiFacet[3],
      octRimMask, (fi + 1) / 8
    );
    var vA = mb.pushVertex(
      xA, octBaseY, zA,
      fnx, fny, fnz,
      facetCol[0], facetCol[1], facetCol[2],
      matTiFacet[0], matTiFacet[1], matTiFacet[2], matTiFacet[3],
      octRimMask, fi / 8
    );
    mb.pushTri(vApex, vB, vA);
  }
}

/**
 * 右 5U 空沟 (col=13..17, row=1 => x∈[3.0, 8.0], cx=5.5, z=-2.56)：
 * 构建严丝合缝镶嵌的 5U PVD 重金属硬件控制铭牌舱（Hardware Control Deck）：
 *   1) x ∈ [3.08, 4.84]：PVD 黑钛/银钛铭牌蚀刻区（双平行棱镜刻槽 + 菱形微徽）
 *   2) (cx=5.36, z=-2.56)：视角回正物理微动圆键（reset-view，旋转态亮青白指示光环）
 *   3) (cx=6.38, z=-2.56)：24 齿 CNC 滚花金属音效旋钮（mute，平滑旋转刻度 + 右侧翡翠/琥珀指示灯珠）
 *   4) (cx=7.40, z=-2.56)：触底收合关闭物理微动键（close，圆角金属方键 + 立体微雕 × 亮纹）
 */
function buildHardwareControlDeckMesh(mb, palette, hwCtrl, ambientMul) {
  var deckCol = hexToRgb01(palette.hwDeckBody || palette.caseStep || palette.caseBody);
  var panelCol = hexToRgb01(palette.hwDeckPanel || palette.artisanMetal || palette.caseBody);
  var rimCol = hexToRgb01(palette.hwDeckRim || palette.caseChamfer);
  var grooveDark = shadeRgb(deckCol, palette.isLight ? 0.58 : 0.42);
  var deckChamferCol = mixRgb(deckCol, rimCol, palette.isLight ? 0.48 : 0.54);
  var btnChamferCol = mixRgb(panelCol, rimCol, palette.isLight ? 0.56 : 0.64);
  var etchInkCol = palette.isLight ? [0.24, 0.28, 0.35] : rimCol;
  var etchBevelCol = palette.isLight ? [0.42, 0.47, 0.55] : rimCol;

  var matDeckAnod = [palette.isLight ? 0.20 : 0.22, 0.91, 0.0, 0];
  var matDeckPvd = [palette.isLight ? 0.09 : 0.11, 0.96, 0.0, 1];
  /* wid=4 (41.0): 32 齿滚花旋钮旋转与微动由 GPU Uniform 驱动，彻底消除 CPU 帧级重建 */
  var matKnobKnurl = [palette.isLight ? 0.11 : 0.12, 0.97, 0.0, 41.0];
  var isMuted = Boolean(hwCtrl && hwCtrl.muted);

  /* 0. 5U 控制舱一体重金属底座（严丝合缝填满 x∈[2.99, 8.01], z∈[-3.03, -2.07]，消除黑洞沟壑） */
  var yDeckShoulder = HW_DECK_Y_TOP - 0.026;
  var deckLoopBot = sampleG2RectLoop(HW_DECK_X0, HW_DECK_Z0, HW_DECK_X1, HW_DECK_Z1, 0.125, 10, 2.18);
  var deckLoopMid = sampleG2RectLoop(HW_DECK_X0 + 0.008, HW_DECK_Z0 + 0.008, HW_DECK_X1 - 0.008, HW_DECK_Z1 - 0.008, 0.120, 10, 2.18);
  var deckLoopTop = sampleG2RectLoop(HW_DECK_X0 + 0.036, HW_DECK_Z0 + 0.036, HW_DECK_X1 - 0.036, HW_DECK_Z1 - 0.036, 0.104, 10, 2.18);

  mb.addSmoothFilletStrip(
    deckLoopBot, PLATE_Y, 0.12, shadeRgb(deckCol, 0.74),
    deckLoopMid, yDeckShoulder, 0.24, deckCol,
    matDeckAnod, false, 0.0, 0.18
  );
  mb.addSmoothFilletStrip(
    deckLoopMid, yDeckShoulder, 0.66, deckChamferCol,
    deckLoopTop, HW_DECK_Y_TOP, 0.84, deckChamferCol,
    matDeckPvd, false, 0.82, 0.88
  );
  mb.addLoopCap(deckLoopTop, HW_DECK_Y_TOP, deckCol, matDeckAnod, false);

  /* 1. 左段 x ∈ [3.08, 4.84]：PVD 黑钛/银钛铭牌蚀刻区（微雕双平行棱镜刻槽 + 立体菱形棱镜徽记） */
  var badgeY = HW_DECK_Y_TOP + 0.020;
  mb.addChamferedBlock(
    3.09, HW_DECK_Y_TOP - 0.002, -2.90,
    4.84, badgeY, -2.22,
    0.022, panelCol, btnChamferCol, shadeRgb(panelCol, 0.82),
    matDeckPvd, matDeckPvd, true
  );
  /* 双平行精雕 V 型棱镜导光刻槽（一暗一亮形成真实金属蚀刻阴刻反差） */
  var grooveZList = [-2.635, -2.485];
  for (var gi = 0; gi < grooveZList.length; gi++) {
    var gz = grooveZList[gi];
    var gx0 = 3.50, gx1 = 4.68;
    var gw = 0.022;
    var gyTop = badgeY + 0.0015;
    var gyBot = badgeY - 0.012;
    mb.addQuad(
      [gx0, gyTop, gz - gw], [gx0, gyBot, gz], [gx1, gyBot, gz], [gx1, gyTop, gz - gw],
      [0, 0.62, 0.78], mixRgb(panelCol, rimCol, 0.62), matDeckPvd,
      [0.86, 0.15], [0.86, 0.15], [0.86, 0.45], [0.86, 0.45]
    );
    mb.addQuad(
      [gx0, gyBot, gz], [gx0, gyTop, gz + gw], [gx1, gyTop, gz + gw], [gx1, gyBot, gz],
      [0, 0.62, -0.78], grooveDark, matDeckPvd,
      [0.24, 0.55], [0.24, 0.55], [0.24, 0.85], [0.24, 0.85]
    );
  }
  /* 铭牌左侧立体微雕菱形棱镜徽记 (cx = 3.30, cz = -2.56) */
  addRotatedChamferBar(
    mb, 3.30, ROW1_Z, badgeY - 0.001, badgeY + 0.022,
    0.084, 0.084, Math.PI * 0.25, 0.018,
    palette.isLight ? etchInkCol : mixRgb(panelCol, rimCol, 0.48), etchBevelCol, shadeRgb(panelCol, 0.76),
    matDeckPvd, matDeckPvd, 0.90
  );

  /* 2. (cx = 5.36, z = -2.56)：视角回正物理微动圆键（wid=3 光环 / wid=2 键帽+准星，由 GPU Uniform 驱动） */
  var rSegs = 24;
  var haloIdleCol = shadeRgb(grooveDark, 0.85);
  var matResetHalo = [0.08, 0.16, 0.0, 32.0];

  var rOuterWell = sampleCircleLoop(CTRL_RESET_X, ROW1_Z, 0.348, rSegs, 0);
  var rHaloOut = sampleCircleLoop(CTRL_RESET_X, ROW1_Z, 0.324, rSegs, 0);
  var rHaloIn = sampleCircleLoop(CTRL_RESET_X, ROW1_Z, 0.284, rSegs, 0);
  mb.addSmoothFilletStrip(
    rHaloOut, HW_DECK_Y_TOP - 0.012, 0.48, grooveDark,
    rOuterWell, HW_DECK_Y_TOP + 0.004, 0.80, deckChamferCol,
    matDeckPvd, true, 0.32, 0.72
  );
  mb.addPlanarAnnulus(rHaloOut, HW_DECK_Y_TOP - 0.008, rHaloIn, HW_DECK_Y_TOP - 0.008, haloIdleCol, matResetHalo, false);

  var yResetTop = HW_DECK_Y_TOP + 0.125;
  var yResetDish = yResetTop - 0.018;
  var resetCol = panelCol;
  var matResetBtn = [palette.isLight ? 0.12 : 0.14, 0.95, 0.0, 21.0];
  var rBtnBase = sampleCircleLoop(CTRL_RESET_X, ROW1_Z, 0.276, rSegs, 0);
  var rBtnRim = sampleCircleLoop(CTRL_RESET_X, ROW1_Z, 0.252, rSegs, 0);
  var rBtnDish = sampleCircleLoop(CTRL_RESET_X, ROW1_Z, 0.175, rSegs, 0);

  mb.addSmoothFilletStrip(
    rBtnBase, HW_DECK_Y_TOP - 0.030, 0.22, shadeRgb(resetCol, 0.76),
    rBtnRim, yResetTop, 0.74, mixRgb(resetCol, rimCol, 0.58),
    matResetBtn, false, 0.25, 0.88
  );
  mb.addSmoothFilletStrip(
    rBtnDish, yResetDish, 0.88, shadeRgb(resetCol, 0.88),
    rBtnRim, yResetTop, 0.96, mixRgb(resetCol, rimCol, 0.42),
    matResetBtn, true, 0.22, 0.74
  );
  mb.addLoopCap(rBtnDish, yResetDish, shadeRgb(resetCol, 0.90), matResetBtn, false);

  /* 回正键顶面微雕准星十字刻度（wid=2, subFlag=0.25） */
  var reticleCol = palette.isLight ? etchInkCol : mixRgb(resetCol, rimCol, 0.74);
  var matReticle = [0.09, 0.96, 0.0, 21.25];
  addRotatedChamferBar(mb, CTRL_RESET_X, ROW1_Z, yResetDish - 0.002, yResetDish + 0.013, 0.115, 0.017, 0.0, 0.006, reticleCol, etchBevelCol, resetCol, matReticle, matReticle, 0.82);
  addRotatedChamferBar(mb, CTRL_RESET_X, ROW1_Z, yResetDish - 0.002, yResetDish + 0.013, 0.017, 0.115, 0.0, 0.006, reticleCol, etchBevelCol, resetCol, matReticle, matReticle, 0.82);

  /* 3. (cx = 6.38, z = -2.56)：V13.1 双层交错 32 齿菱形滚花 CNC 编码器旋钮（静态基准角 0，GPU 实旋） */
  var kSegs = 64; /* 32 齿双层错相菱形滚花（64 段高密波峰波谷） */
  var yKnobBase = HW_DECK_Y_TOP - 0.004;
  var yKnobTop = HW_DECK_Y_TOP + 0.258;
  var yKnobShoulder = yKnobTop - 0.026;
  var yKnobMid = (HW_DECK_Y_TOP + 0.018 + yKnobShoulder) * 0.5;
  var yKnobWell = yKnobTop - 0.008;
  var knobCol = shadeRgb(panelCol, 1.08);
  var knobToothBright = mixRgb(knobCol, rimCol, palette.isLight ? 0.58 : 0.62);
  var matKnobTop = [palette.isLight ? 0.09 : 0.10, 0.98, 0.0, 41.0];

  var kSkirtCollar = sampleCircleLoop(CTRL_MUTE_X, ROW1_Z, 0.366, 28, 0);
  var kSkirtInner = sampleCircleLoop(CTRL_MUTE_X, ROW1_Z, 0.334, 28, 0);
  mb.addSmoothFilletStrip(
    kSkirtCollar, HW_DECK_Y_TOP - 0.002, 0.35, shadeRgb(deckCol, 0.78),
    kSkirtInner, HW_DECK_Y_TOP + 0.024, 0.76, deckChamferCol,
    matDeckPvd, false, 0.24, 0.74
  );
  mb.addLoopCap(kSkirtInner, HW_DECK_Y_TOP + 0.024, grooveDark, matDeckAnod, false);

  var knurlRadiusFn = function (idx) {
    return idx % 2 === 0 ? 0.332 : 0.308;
  };
  var halfToothPhase = TWO_PI / kSegs;
  var kKnurlBot = sampleCircleLoop(CTRL_MUTE_X, ROW1_Z, knurlRadiusFn, kSegs, 0);
  var kKnurlMid = sampleCircleLoop(CTRL_MUTE_X, ROW1_Z, knurlRadiusFn, kSegs, halfToothPhase);
  var kKnurlTop = sampleCircleLoop(CTRL_MUTE_X, ROW1_Z, knurlRadiusFn, kSegs, 0);
  var kCapRim = sampleCircleLoop(CTRL_MUTE_X, ROW1_Z, 0.288, kSegs, 0);
  var kCapInner = sampleCircleLoop(CTRL_MUTE_X, ROW1_Z, 0.240, 28, 0);

  /* 双层反向错相 32 齿菱形滚花侧壁（呈现微距图 4 的精密交错钻石滚花切面高光） */
  for (var ki = 0; ki < kSegs; ki++) {
    var kiNext = (ki + 1) % kSegs;
    var pB0 = kKnurlBot[ki];
    var pB1 = kKnurlBot[kiNext];
    var pM1 = kKnurlMid[kiNext];
    var pM0 = kKnurlMid[ki];
    var pT1 = kKnurlTop[kiNext];
    var pT0 = kKnurlTop[ki];
    var dxK = pB1.x - pB0.x;
    var dzK = pB1.z - pB0.z;
    var fnxK = dzK;
    var fnzK = -dxK;
    var isLeading = ki % 2 === 0;
    var toothColLo = isLeading ? knobToothBright : shadeRgb(knobCol, 0.62);
    var toothColHi = isLeading ? shadeRgb(knobCol, 0.66) : knobToothBright;
    mb.addQuad(
      [pB0.x, yKnobBase, pB0.z],
      [pB1.x, yKnobBase, pB1.z],
      [pM1.x, yKnobMid, pM1.z],
      [pM0.x, yKnobMid, pM0.z],
      [fnxK, -0.18, fnzK],
      toothColLo,
      matKnobKnurl,
      [0.52, ki / kSegs], [0.52, kiNext / kSegs], [0.80, kiNext / kSegs], [0.80, ki / kSegs]
    );
    mb.addQuad(
      [pM0.x, yKnobMid, pM0.z],
      [pM1.x, yKnobMid, pM1.z],
      [pT1.x, yKnobShoulder, pT1.z],
      [pT0.x, yKnobShoulder, pT0.z],
      [fnxK, 0.22, fnzK],
      toothColHi,
      matKnobKnurl,
      [0.80, ki / kSegs], [0.80, kiNext / kSegs], [0.56, kiNext / kSegs], [0.56, ki / kSegs]
    );
  }
  mb.addSmoothFilletStrip(
    kKnurlTop, yKnobShoulder, 0.64, knobToothBright,
    kCapRim, yKnobTop, 0.90, mixRgb(knobCol, rimCol, 0.72),
    matKnobTop, false, 0.84, 0.98
  );
  mb.addLoopCap(kCapRim, yKnobTop, mixRgb(knobCol, rimCol, 0.28), matKnobTop, false);
  mb.addLoopCap(kCapInner, yKnobWell + 0.010, mixRgb(knobCol, rimCol, 0.16), matKnobTop, false);

  /* 旋钮顶面金属刻度槽亮条（静态基准位 0 rad，GPU 与滚花同步刚体旋转） */
  var notchR = 0.140;
  var notchCol = palette.isLight
    ? (isMuted ? [0.46, 0.50, 0.57] : etchInkCol)
    : (isMuted ? shadeRgb(rimCol, 0.64) : mixRgb(rimCol, [1.0, 1.0, 1.0], 0.55));
  addRotatedChamferBar(
    mb, CTRL_MUTE_X, ROW1_Z - notchR, yKnobTop - 0.002, yKnobTop + 0.015,
    0.022, 0.098, 0.0, 0.007,
    notchCol, palette.isLight ? etchBevelCol : [1.0, 1.0, 1.0], knobCol,
    matKnobTop, matKnobTop, 0.94
  );

  /* V13.1 旋钮旁 3 颗精密微型针孔指示 LED（按思考档位 Low=1 / Med=2 / High=3 / XHigh=3强光，静音时熄暗） */
  var effTierLed = hwCtrl && Number.isFinite(Number(hwCtrl.effortTier)) ? clamp(Math.round(Number(hwCtrl.effortTier)), 0, 3) : 2;
  var litPinholeCount = isMuted ? 0 : Math.min(3, effTierLed + 1);
  var ledOnRgb = hexToRgb01(palette.statusLedOn || '#EEF4FC');
  var ledOffRgb = palette.isLight ? [0.46, 0.50, 0.56] : [0.15, 0.17, 0.21];
  var pinholeZs = [ROW1_Z - 0.155, ROW1_Z, ROW1_Z + 0.155];
  var pinholeX = 6.845;
  for (var pli = 0; pli < 3; pli++) {
    var phLit = pli < litPinholeCount;
    var phRgb = phLit ? ledOnRgb : ledOffRgb;
    var phBoost = effTierLed >= 3 ? 1.18 : 1.0;
    var phEmis = phLit ? (palette.isLight ? 0.68 : 0.96) * phBoost * Math.max(0.32, ambientMul) : 0.0;
    var matPhLens = phLit ? [0.05, 0.08, phEmis, 2] : [0.28, 0.72, 0.0, 1];
    var phZ = pinholeZs[pli];
    var phBezelOut = sampleCircleLoop(pinholeX, phZ, 0.044, 12, 0);
    var phBezelIn = sampleCircleLoop(pinholeX, phZ, 0.030, 12, 0);
    var phCrown = sampleCircleLoop(pinholeX, phZ, 0.015, 12, 0);
    mb.addSmoothFilletStrip(
      phBezelOut, HW_DECK_Y_TOP, 0.45, deckCol,
      phBezelIn, HW_DECK_Y_TOP + 0.010, 0.78, deckChamferCol,
      matDeckPvd, false, 0.20, 0.62
    );
    mb.addSmoothFilletStrip(
      phBezelIn, HW_DECK_Y_TOP + 0.008, 0.58, shadeRgb(phRgb, 0.85),
      phCrown, HW_DECK_Y_TOP + 0.024, 0.90, mixRgb(phRgb, [1.0, 1.0, 1.0], phLit ? 0.42 : 0.04),
      matPhLens, false, 0.0, 0.0
    );
    mb.addLoopCap(phCrown, HW_DECK_Y_TOP + 0.027, mixRgb(phRgb, [1.0, 1.0, 1.0], phLit ? 0.50 : 0.04), matPhLens, false);
  }

  /* 4. (cx = 7.40, z = -2.56)：触底收合关闭物理微动键（action: 'close'，阳极圆角方键 + 顶面立体微雕 × 亮纹） */
  var clWellOut = sampleG2RectLoop(CTRL_CLOSE_X - 0.345, ROW1_Z - 0.345, CTRL_CLOSE_X + 0.345, ROW1_Z + 0.345, 0.115, 6, 2.2);
  var clWellIn = sampleG2RectLoop(CTRL_CLOSE_X - 0.315, ROW1_Z - 0.315, CTRL_CLOSE_X + 0.315, ROW1_Z + 0.315, 0.102, 6, 2.2);
  mb.addSmoothFilletStrip(
    clWellIn, HW_DECK_Y_TOP - 0.014, 0.45, grooveDark,
    clWellOut, HW_DECK_Y_TOP + 0.004, 0.80, deckChamferCol,
    matDeckPvd, true, 0.30, 0.72
  );
  mb.addLoopCap(clWellIn, HW_DECK_Y_TOP - 0.014, grooveDark, matDeckAnod, false);

  var yCloseTop = HW_DECK_Y_TOP + 0.125;
  var yCloseWell = yCloseTop - 0.014;
  var closeCol = panelCol;
  /* wid=5 (51.0 / 51.25): 关闭微动键下沉与悬停微红由 GPU Uniform 驱动 */
  var matCloseBtn = [palette.isLight ? 0.12 : 0.14, 0.95, 0.0, 51.0];

  var clBase = sampleG2RectLoop(CTRL_CLOSE_X - 0.302, ROW1_Z - 0.302, CTRL_CLOSE_X + 0.302, ROW1_Z + 0.302, 0.096, 6, 2.2);
  var clRim = sampleG2RectLoop(CTRL_CLOSE_X - 0.274, ROW1_Z - 0.274, CTRL_CLOSE_X + 0.274, ROW1_Z + 0.274, 0.086, 6, 2.2);
  var clDish = sampleG2RectLoop(CTRL_CLOSE_X - 0.220, ROW1_Z - 0.220, CTRL_CLOSE_X + 0.220, ROW1_Z + 0.220, 0.068, 6, 2.2);

  mb.addSmoothFilletStrip(
    clBase, HW_DECK_Y_TOP - 0.030, 0.22, shadeRgb(closeCol, 0.76),
    clRim, yCloseTop, 0.76, mixRgb(closeCol, rimCol, 0.60),
    matCloseBtn, false, 0.24, 0.90
  );
  mb.addSmoothFilletStrip(
    clDish, yCloseWell, 0.85, shadeRgb(closeCol, 0.88),
    clRim, yCloseTop, 0.95, mixRgb(closeCol, rimCol, 0.45),
    matCloseBtn, true, 0.20, 0.76
  );
  mb.addLoopCap(clDish, yCloseWell, shadeRgb(closeCol, 0.90), matCloseBtn, false);

  /* 顶面立体微雕 `×` 十字金属亮纹（wid=5, subFlag=0.25） */
  var xGlyphCol = palette.isLight ? etchInkCol : mixRgb(closeCol, rimCol, 0.78);
  var matXGlyph = [0.08, 0.97, 0.0, 51.25];
  addRotatedChamferBar(
    mb, CTRL_CLOSE_X, ROW1_Z, yCloseWell - 0.002, yCloseWell + 0.014,
    0.132, 0.020, Math.PI * 0.25, 0.006,
    xGlyphCol, etchBevelCol, closeCol, matXGlyph, matXGlyph, 0.88
  );
  addRotatedChamferBar(
    mb, CTRL_CLOSE_X, ROW1_Z, yCloseWell - 0.002, yCloseWell + 0.014,
    0.132, 0.020, -Math.PI * 0.25, 0.006,
    xGlyphCol, etchBevelCol, closeCol, matXGlyph, matXGlyph, 0.88
  );
}

/**
 * 生成 V10 动态高定部件网格（widgetsGpu，严格 0 新增 Program/VAO/Texture/FBO）：
 * 1. 左 1U CNC 拉丝钛/黑钛磁吸棱镜个性键 (col=2, row=1 => action: 'prism-wave')
 * 2. 右 5U PVD 重金属硬件控制铭牌舱 (col=13..17, row=1 => badge + 'reset-view' + 'mute' + 'close')
 * 3. 底壳背面中央大面积镶嵌式 PVD 镜面棱镜大配重铭牌 + 前后二段式楔形斜坡背配重折翼（移除旧版顶部错位配重长条！）
 * 4. 拔键空槽内的微距五脚弧面凸透镜聚光镜真轴体 + 反重力棱镜力场双环与星尘
 */
