/* 3. V11 并排同源真 3D「2×3 非元素模型扩展小键盘（Aux Macro Pad）」Step-Bezel CNC 铝壳合批进同一 chassisGpu VAO */
function appendAuxPadChassisToMesh(c) {
  var mb = c.mb, palette = c.palette, colBody = c.colBody, colStep = c.colStep, colSide = c.colSide;
  var colUnder = c.colUnder, colChamfer = c.colChamfer, colInner = c.colInner, colPlate = c.colPlate;
  var colWaist = c.colWaist, colFootPad = c.colFootPad, matAnodized = c.matAnodized;
  var matDiamondChamfer = c.matDiamondChamfer, matStepChamfer = c.matStepChamfer;
  var matUnderSlope = c.matUnderSlope, matWaistCrystal = c.matWaistCrystal, matWellEdge = c.matWellEdge;
  var matPlate = c.matPlate, matFootPad = c.matFootPad, diamondChamferCol = c.diamondChamferCol;
  var stepBevelCol = c.stepBevelCol, wellBevelCol = c.wellBevelCol, waistLipCol = c.waistLipCol;
  var underBevelY = c.underBevelY, waistLowerLipY = c.waistLowerLipY, waistGrooveBotY = c.waistGrooveBotY;
  var waistGrooveTopY = c.waistGrooveTopY, waistUpperLipY = c.waistUpperLipY;
  var wedgeShoulderLowY = c.wedgeShoulderLowY, wedgeShoulderMid1Y = c.wedgeShoulderMid1Y;
  var wedgeShoulderMid2Y = c.wedgeShoulderMid2Y, addMicroStealthFoot = c.addMicroStealthFoot;
  var yWellBevelBot = c.yWellBevelBot, addLaserEtchedText = c.addLaserEtchedText;
  var laserInkCol = c.laserInkCol, matLaserEtch = c.matLaserEtch, matPvdFacet = c.matPvdFacet;
  var matPvdCrown = c.matPvdCrown, bwBevelSouth = c.bwBevelSouth, bwBevelNorth = c.bwBevelNorth;
  var bwBevelLeft = c.bwBevelLeft, bwBevelRight = c.bwBevelRight, bwFacetS = c.bwFacetS;
  var bwFacetN = c.bwFacetN, bwFacetW = c.bwFacetW, bwFacetE = c.bwFacetE;
  var bySeat = c.bySeat, byEdge = c.byEdge, byApex = c.byApex;
    var AUX_SEGS = 12;
    var auxUnderFootLoop = sampleG2RectLoop(
      AUX_CASE_X_MIN + 0.30, AUX_CASE_Z_MIN + 0.32,
      AUX_CASE_X_MAX - 0.30, AUX_CASE_Z_MAX - 0.40,
      AUX_CASE_CORNER_R - 0.14, AUX_SEGS, 2.28
    );
    var auxUnderBevelLoop = sampleG2RectLoop(
      AUX_CASE_X_MIN + 0.22, AUX_CASE_Z_MIN + 0.24,
      AUX_CASE_X_MAX - 0.22, AUX_CASE_Z_MAX - 0.30,
      AUX_CASE_CORNER_R - 0.11, AUX_SEGS, 2.28
    );
    var auxWaistLowerLip = sampleG2RectLoop(
      AUX_CASE_X_MIN + 0.018, AUX_CASE_Z_MIN + 0.018,
      AUX_CASE_X_MAX - 0.018, AUX_CASE_Z_MAX - 0.030,
      AUX_CASE_CORNER_R - 0.010, AUX_SEGS, 2.28
    );
    var auxWaistGrooveLoop = sampleG2RectLoop(
      AUX_CASE_X_MIN + 0.052, AUX_CASE_Z_MIN + 0.050,
      AUX_CASE_X_MAX - 0.052, AUX_CASE_Z_MAX - 0.064,
      AUX_CASE_CORNER_R - 0.028, AUX_SEGS, 2.28
    );
    var auxWaistUpperLip = sampleG2RectLoop(
      AUX_CASE_X_MIN + 0.008, AUX_CASE_Z_MIN + 0.008,
      AUX_CASE_X_MAX - 0.008, AUX_CASE_Z_MAX - 0.014,
      AUX_CASE_CORNER_R - 0.006, AUX_SEGS, 2.28
    );
    var auxOuterWallHigh = sampleG2RectLoop(
      AUX_CASE_X_MIN, AUX_CASE_Z_MIN,
      AUX_CASE_X_MAX, AUX_CASE_Z_MAX,
      AUX_CASE_CORNER_R, AUX_SEGS, 2.28
    );
    var auxFilletMid1 = sampleG2RectLoop(
      AUX_CASE_X_MIN + 0.014, AUX_CASE_Z_MIN + 0.014,
      AUX_CASE_X_MAX - 0.014, AUX_CASE_Z_MAX - 0.018,
      AUX_CASE_CORNER_R - 0.012, AUX_SEGS, 2.28
    );
    var auxFilletMid2 = sampleG2RectLoop(
      AUX_CASE_X_MIN + 0.036, AUX_CASE_Z_MIN + 0.036,
      AUX_CASE_X_MAX - 0.036, AUX_CASE_Z_MAX - 0.044,
      AUX_CASE_CORNER_R - 0.028, AUX_SEGS, 2.28
    );
    var auxOuterTopLoop = sampleG2RectLoop(
      AUX_CASE_X_MIN + 0.058, AUX_CASE_Z_MIN + 0.058,
      AUX_CASE_X_MAX - 0.058, AUX_CASE_Z_MAX - 0.068,
      AUX_CASE_CORNER_R - 0.046, AUX_SEGS, 2.28
    );

    var auxStepBevelOuterLoop = sampleG2RectLoop(
      AUX_WELL_X_MIN - 0.116, AUX_WELL_Z_MIN - 0.240,
      AUX_WELL_X_MAX + 0.116, AUX_WELL_Z_MAX + 0.180,
      AUX_WELL_CORNER_R + 0.095, AUX_SEGS, 2.22
    );
    var auxStepShelfInnerLoop = sampleG2RectLoop(
      AUX_WELL_X_MIN - 0.082, AUX_WELL_Z_MIN - 0.185,
      AUX_WELL_X_MAX + 0.082, AUX_WELL_Z_MAX + 0.138,
      AUX_WELL_CORNER_R + 0.068, AUX_SEGS, 2.22
    );
    var auxWellOuterLoop = sampleG2RectLoop(
      AUX_WELL_X_MIN - 0.026, AUX_WELL_Z_MIN - 0.026,
      AUX_WELL_X_MAX + 0.026, AUX_WELL_Z_MAX + 0.026,
      AUX_WELL_CORNER_R + 0.022, AUX_SEGS, 2.18
    );
    var auxWellInnerLoop = sampleG2RectLoop(
      AUX_WELL_X_MIN, AUX_WELL_Z_MIN,
      AUX_WELL_X_MAX, AUX_WELL_Z_MAX,
      AUX_WELL_CORNER_R, AUX_SEGS, 2.18
    );

    /* 3A. 副盘立体底壳主平面 + 中央镜面棱镜小配重暗槽 + 四角微距消光防滑脚垫 */
    var auxBackSlotOuter = sampleG2RectLoop(10.58, 1.42, 11.84, 3.46, 0.16, AUX_SEGS, 2.20);
    var auxBackSlotInner = sampleG2RectLoop(10.61, 1.45, 11.81, 3.43, 0.14, AUX_SEGS, 2.20);
    mb.addPlanarAnnulus(auxUnderFootLoop, CASE_Y_BOT, auxBackSlotOuter, CASE_Y_BOT, colUnder, matAnodized, true);
    mb.addLoopWallStrip(
      auxBackSlotOuter, CASE_Y_BOT,
      auxBackSlotInner, CASE_Y_BOT + 0.022,
      -0.46, shadeRgb(colInner, 0.56), matAnodized, true, 0.36
    );
    mb.addLoopCap(auxBackSlotInner, CASE_Y_BOT + 0.022, shadeRgb(colInner, 0.42), matAnodized, true);

    addMicroStealthFoot(10.36, 0.80, 10.80, 0.98);
    addMicroStealthFoot(11.62, 0.80, 12.06, 0.98);
    addMicroStealthFoot(10.36, 3.88, 10.80, 4.06);
    addMicroStealthFoot(11.62, 3.88, 12.06, 4.06);

    /* 3B. 副盘二段式楔形底壳斜面 + 360° 环绕侧腰隐藏式极细匀光棱镜导光腰线（与主盘同高度水平贯通！） */
    mb.addSmoothFilletStrip(
      auxUnderFootLoop, CASE_Y_BOT, -0.84, colUnder,
      auxUnderBevelLoop, underBevelY, -0.58, mixRgb(colUnder, waistLipCol, 0.42),
      matUnderSlope, false, 0.24, 0.68
    );
    mb.addSmoothFilletStrip(
      auxUnderBevelLoop, underBevelY, -0.56, mixRgb(colUnder, colSide, 0.55),
      auxWaistLowerLip, waistLowerLipY, -0.44, colSide,
      matUnderSlope, false, 0.28, 0.56
    );
    mb.addSmoothFilletStrip(
      auxWaistLowerLip, waistLowerLipY, 0.66, waistLipCol,
      auxWaistGrooveLoop, waistGrooveBotY, 0.46, colWaist,
      matDiamondChamfer, false, 0.38, 0.54
    );
    mb.addSmoothFilletStrip(
      auxWaistGrooveLoop, waistGrooveBotY, -0.05, colWaist,
      auxWaistGrooveLoop, waistGrooveTopY, 0.05, colWaist,
      matWaistCrystal, false, 0.56, 0.56
    );
    mb.addSmoothFilletStrip(
      auxWaistGrooveLoop, waistGrooveTopY, -0.46, colWaist,
      auxWaistUpperLip, waistUpperLipY, -0.66, waistLipCol,
      matDiamondChamfer, false, 0.54, 0.38
    );

    /* 3C. 副盘重型阳极侧壁 + 外缘 45° 钻石亮边 + 双层内沉 Step-Bezel 顶框 + 2×3 消光定位板 */
    mb.addSmoothFilletStrip(
      auxWaistUpperLip, waistUpperLipY, 0.05, colSide,
      auxOuterWallHigh, wedgeShoulderLowY, 0.12, colSide,
      matAnodized, false, 0.00, 0.00
    );
    mb.addSmoothFilletStrip(
      auxOuterWallHigh, wedgeShoulderLowY, 0.24, mixRgb(colSide, diamondChamferCol, 0.28),
      auxFilletMid1, wedgeShoulderMid1Y, 0.68, diamondChamferCol,
      matDiamondChamfer, false, 0.00, 0.98
    );
    mb.addSmoothFilletStrip(
      auxFilletMid1, wedgeShoulderMid1Y, 0.71, diamondChamferCol,
      auxFilletMid2, wedgeShoulderMid2Y, 0.75, diamondChamferCol,
      matDiamondChamfer, false, 0.99, 0.97
    );
    mb.addSmoothFilletStrip(
      auxFilletMid2, wedgeShoulderMid2Y, 0.86, mixRgb(colBody, diamondChamferCol, 0.34),
      auxOuterTopLoop, CASE_Y_TOP, 0.996, colBody,
      matAnodized, false, 0.34, 0.00
    );

    mb.addPlanarAnnulus(auxOuterTopLoop, CASE_Y_TOP, auxStepBevelOuterLoop, CASE_Y_TOP, colBody, matAnodized, false);
    mb.addSmoothFilletStrip(
      auxStepShelfInnerLoop, CASE_STEP_Y, 0.62, mixRgb(colStep, stepBevelCol, 0.58),
      auxStepBevelOuterLoop, CASE_Y_TOP, 0.74, stepBevelCol,
      matStepChamfer, true, 0.76, 0.84
    );
    mb.addPlanarAnnulus(auxStepShelfInnerLoop, CASE_STEP_Y, auxWellOuterLoop, CASE_STEP_Y, colStep, matAnodized, false);
    mb.addSmoothFilletStrip(
      auxWellInnerLoop, yWellBevelBot, 0.42, mixRgb(colInner, wellBevelCol, 0.45),
      auxWellOuterLoop, CASE_STEP_Y, 0.82, wellBevelCol,
      matWellEdge, true, 0.00, 0.32
    );
    mb.addLoopWallStrip(auxWellInnerLoop, PLATE_Y, auxWellInnerLoop, yWellBevelBot, 0.04, colInner, matAnodized, true, 0.0);
    mb.addLoopCap(auxWellInnerLoop, PLATE_Y, colPlate, matPlate, false);

    /* 3D. 副盘顶额精致 CNC 激光蚀刻微铭牌：AUX-06（随副盘共轨旋转，与主盘 PRISM-118 // CNC-6063 呼应） */
    addLaserEtchedText(
      'AUX-06',
      AUX_CENTER_X + 0.43, 0.535, CASE_Y_TOP + 0.0032,
      0.102, 0.130, 0.046, 0.024,
      laserInkCol, matLaserEtch
    );

    /* 3E. 副盘底壳静态镶嵌式 PVD 镜面棱镜小配重铭牌（并入静态 chassisGpu 一次上传复用） */
    var abx0 = 10.62, abx1 = 11.80;
    var abz0 = 1.46, abz1 = 3.42;
    var abBev = 0.09;
    var abix0 = abx0 + abBev, abix1 = abx1 - abBev;
    var abiz0 = abz0 + abBev, abiz1 = abz1 - abBev;
    var abySeat = CASE_Y_BOT + 0.016;
    var abyEdge = CASE_Y_BOT - 0.012;
    var abyApex = CASE_Y_BOT - 0.026;
    var abcx = (abx0 + abx1) * 0.5;
    var abcz0 = 2.02, abcz1 = 2.86;

    mb.addQuad(
      [abx0, abySeat, abz1], [abix0, abyEdge, abiz1], [abix1, abyEdge, abiz1], [abx1, abySeat, abz1],
      [0.0, -0.71, 0.70], bwBevelSouth, matPvdFacet,
      [0.96, 0.05], [0.96, 0.10], [0.96, 0.25], [0.96, 0.30]
    );
    mb.addQuad(
      [abx1, abySeat, abz0], [abix1, abyEdge, abiz0], [abix0, abyEdge, abiz0], [abx0, abySeat, abz0],
      [0.0, -0.71, -0.70], bwBevelNorth, matPvdFacet,
      [0.96, 0.55], [0.96, 0.60], [0.96, 0.75], [0.96, 0.80]
    );
    mb.addQuad(
      [abx0, abySeat, abz0], [abix0, abyEdge, abiz0], [abix0, abyEdge, abiz1], [abx0, abySeat, abz1],
      [-0.70, -0.71, 0.0], bwBevelLeft, matPvdFacet,
      [0.96, 0.80], [0.96, 0.85], [0.96, 0.95], [0.96, 1.00]
    );
    mb.addQuad(
      [abx1, abySeat, abz1], [abix1, abyEdge, abiz1], [abix1, abyEdge, abiz0], [abx1, abySeat, abz0],
      [0.70, -0.71, 0.0], bwBevelRight, matPvdFacet,
      [0.96, 0.30], [0.96, 0.35], [0.96, 0.45], [0.96, 0.50]
    );
    mb.addQuad(
      [abix0, abyEdge, abiz1], [abcx, abyApex, abcz1], [abcx, abyApex, abcz1], [abix1, abyEdge, abiz1],
      [0.0, -0.985, 0.17], bwFacetS, matPvdCrown,
      [0.24, 0.10], [0.58, 0.50], [0.58, 0.50], [0.24, 0.30]
    );
    mb.addQuad(
      [abix1, abyEdge, abiz0], [abcx, abyApex, abcz0], [abcx, abyApex, abcz0], [abix0, abyEdge, abiz0],
      [0.0, -0.985, -0.17], bwFacetN, matPvdCrown,
      [0.24, 0.60], [0.58, 0.50], [0.58, 0.50], [0.24, 0.80]
    );
    mb.addQuad(
      [abix0, abyEdge, abiz0], [abcx, abyApex, abcz0], [abcx, abyApex, abcz1], [abix0, abyEdge, abiz1],
      [-0.17, -0.985, 0.0], bwFacetW, matPvdCrown,
      [0.24, 0.75], [0.58, 0.35], [0.58, 0.65], [0.24, 0.95]
    );
    mb.addQuad(
      [abix1, abyEdge, abiz1], [abcx, abyApex, abcz1], [abcx, abyApex, abcz0], [abix1, abyEdge, abiz0],
      [0.17, -0.985, 0.0], bwFacetE, matPvdCrown,
      [0.24, 0.25], [0.58, 0.65], [0.58, 0.35], [0.24, 0.45]
    );
}
