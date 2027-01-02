/* ============================================================================
 * 5. 高精度程序化 G2 CNC 极简无螺丝机身与 R1~R4 雕塑球帽网格生成器（CCW 法线）
 * ============================================================================ */
function sampleG2RectLoop(x0, z0, x1, z1, radius, cornerSegs, superExp) {
  var cx = (x0 + x1) * 0.5;
  var cz = (z0 + z1) * 0.5;
  var hw = (x1 - x0) * 0.5;
  var hd = (z1 - z0) * 0.5;
  var r = Math.min(Math.max(0.005, radius), hw * 0.94, hd * 0.94);
  var ix = hw - r;
  var iz = hd - r;
  var pExp = superExp || 2.28;
  var invP = 2.0 / pExp;

  var quads = [
    { ox: ix, oz: iz, sx: 1, sz: 1, flip: false },
    { ox: -ix, oz: iz, sx: -1, sz: 1, flip: true },
    { ox: -ix, oz: -iz, sx: -1, sz: -1, flip: false },
    { ox: ix, oz: -iz, sx: 1, sz: -1, flip: true },
  ];

  var pts = [];
  for (var q = 0; q < 4; q++) {
    var qd = quads[q];
    for (var s = 0; s < cornerSegs; s++) {
      var t = cornerSegs > 1 ? s / (cornerSegs - 1) : 0.5;
      var u = 0.022 + t * 0.956;
      var ang = (qd.flip ? 1.0 - u : u) * (Math.PI * 0.5);
      var ca = Math.cos(ang);
      var sa = Math.sin(ang);
      var g2c = Math.pow(Math.max(1e-6, ca), invP);
      var g2s = Math.pow(Math.max(1e-6, sa), invP);
      var nxRaw = qd.sx * Math.pow(Math.max(1e-6, ca), 2.0 - invP);
      var nzRaw = qd.sz * Math.pow(Math.max(1e-6, sa), 2.0 - invP);
      var nLen = Math.hypot(nxRaw, nzRaw) || 1;
      pts.push({
        x: cx + qd.ox + qd.sx * r * g2c,
        z: cz + qd.oz + qd.sz * r * g2s,
        nx: nxRaw / nLen,
        nz: nzRaw / nLen,
      });
    }
  }
  return pts;
}

function createMeshBuilder() {
  var positions = [];
  var normals = [];
  var colors = [];
  var params = []; /* [roughness, metallic, emissive, matKind] */
  var uvs = [];    /* [chamferRimMask (0..1), edgeTangentPhase (0..1)] */
  var indices = [];

  function pushVertex(px, py, pz, nx, ny, nz, r, g, b, rough, metal, emis, kind, u, v) {
    var idx = positions.length / 3;
    positions.push(px, py, pz);
    var nlen = Math.hypot(nx, ny, nz) || 1;
    normals.push(nx / nlen, ny / nlen, nz / nlen);
    colors.push(r, g, b);
    params.push(rough, metal, emis, kind || 0);
    uvs.push(u || 0, v || 0);
    return idx;
  }

  /* 专用于 GPU 顶点着色器驱动的磁通环径向偏移 (kind=7.0) 与散景星尘半径 (kind=8.0)：严禁对 a_normal 做单位归一化！ */
  function pushVertexRawNormal(px, py, pz, nx, ny, nz, r, g, b, rough, metal, emis, kind, u, v) {
    var idx = positions.length / 3;
    positions.push(px, py, pz);
    normals.push(nx, ny, nz);
    colors.push(r, g, b);
    params.push(rough, metal, emis, kind || 0);
    uvs.push(u || 0, v || 0);
    return idx;
  }

  function addQuad(p0, p1, p2, p3, n, col, mat, uv0, uv1, uv2, uv3) {
    var nx = n[0], ny = n[1], nz = n[2];
    if (nx === 0 && ny === 0 && nz === 0) {
      var ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
      var vx = p3[0] - p0[0], vy = p3[1] - p0[1], vz = p3[2] - p0[2];
      nx = uy * vz - uz * vy;
      ny = uz * vx - ux * vz;
      nz = ux * vy - uy * vx;
    }
    var i0 = pushVertex(
      p0[0], p0[1], p0[2], nx, ny, nz,
      col[0], col[1], col[2], mat[0], mat[1], mat[2], mat[3],
      uv0 ? uv0[0] : 0, uv0 ? uv0[1] : 0
    );
    var i1 = pushVertex(
      p1[0], p1[1], p1[2], nx, ny, nz,
      col[0], col[1], col[2], mat[0], mat[1], mat[2], mat[3],
      uv1 ? uv1[0] : 0, uv1 ? uv1[1] : 0
    );
    var i2 = pushVertex(
      p2[0], p2[1], p2[2], nx, ny, nz,
      col[0], col[1], col[2], mat[0], mat[1], mat[2], mat[3],
      uv2 ? uv2[0] : 0, uv2 ? uv2[1] : 0
    );
    var i3 = pushVertex(
      p3[0], p3[1], p3[2], nx, ny, nz,
      col[0], col[1], col[2], mat[0], mat[1], mat[2], mat[3],
      uv3 ? uv3[0] : 0, uv3 ? uv3[1] : 0
    );
    indices.push(i0, i1, i2, i0, i2, i3);
  }

  function addBox(x0, y0, z0, x1, y1, z1, colTop, colSide, matTop, matSide, skipBottom) {
    var cSide = colSide || colTop;
    var mSide = matSide || matTop;
    addQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], colTop, matTop);
    if (!skipBottom) {
      addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], cSide, mSide);
    }
    addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], cSide, mSide);
    addQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], cSide, mSide);
    addQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], cSide, mSide);
    addQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], cSide, mSide);
  }

  function addChamferedBlock(x0, y0, z0, x1, y1, z1, bevel, colTop, colChamfer, colSide, matBody, matChamfer, skipBottom) {
    var bx0 = x0 + bevel, bx1 = x1 - bevel;
    var bz0 = z0 + bevel, bz1 = z1 - bevel;
    var yb = y1 - bevel * 0.85;
    addQuad([bx0, y1, bz1], [bx1, y1, bz1], [bx1, y1, bz0], [bx0, y1, bz0], [0, 1, 0], colTop, matBody);
    addQuad([x0, yb, z1], [x1, yb, z1], [bx1, y1, bz1], [bx0, y1, bz1], [0, 0.72, 0.70], colChamfer, matChamfer);
    addQuad([x1, yb, z0], [x0, yb, z0], [bx0, y1, bz0], [bx1, y1, bz0], [0, 0.72, -0.70], colChamfer, matChamfer);
    addQuad([x1, yb, z1], [x1, yb, z0], [bx1, y1, bz0], [bx1, y1, bz1], [0.70, 0.72, 0], colChamfer, matChamfer);
    addQuad([x0, yb, z0], [x0, yb, z1], [bx0, y1, bz1], [bx0, y1, bz0], [-0.70, 0.72, 0], colChamfer, matChamfer);
    addQuad([x0, y0, z1], [x1, y0, z1], [x1, yb, z1], [x0, yb, z1], [0, 0, 1], colSide, matBody);
    addQuad([x1, y0, z0], [x0, y0, z0], [x0, yb, z0], [x1, yb, z0], [0, 0, -1], colSide, matBody);
    addQuad([x1, y0, z1], [x1, y0, z0], [x1, yb, z0], [x1, yb, z1], [1, 0, 0], colSide, matBody);
    addQuad([x0, y0, z0], [x0, y0, z1], [x0, yb, z1], [x0, yb, z0], [-1, 0, 0], colSide, matBody);
    if (!skipBottom) {
      addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], colSide, matBody);
    }
  }

  function addLoopWallStrip(loopLow, yLow, loopHigh, yHigh, nyVal, col, mat, inward, rimMask) {
    var n = loopLow.length;
    var radialSign = inward ? -1.0 : 1.0;
    var rm = rimMask || 0;
    var baseLow = positions.length / 3;
    for (var i = 0; i < n; i++) {
      var pl = loopLow[i];
      var yl = typeof yLow === 'function' ? yLow(pl) : yLow;
      pushVertex(
        pl.x, yl, pl.z,
        pl.nx * radialSign, nyVal, pl.nz * radialSign,
        col[0], col[1], col[2], mat[0], mat[1], mat[2], mat[3], rm, i / n
      );
    }
    var baseHigh = positions.length / 3;
    for (var j = 0; j < n; j++) {
      var ph = loopHigh[j];
      var yh = typeof yHigh === 'function' ? yHigh(ph) : yHigh;
      pushVertex(
        ph.x, yh, ph.z,
        ph.nx * radialSign, nyVal, ph.nz * radialSign,
        col[0], col[1], col[2], mat[0], mat[1], mat[2], mat[3], rm, j / n
      );
    }
    for (var s = 0; s < n; s++) {
      var s1 = (s + 1) % n;
      var a0 = baseLow + s;
      var a1 = baseLow + s1;
      var b0 = baseHigh + s;
      var b1 = baseHigh + s1;
      if (inward) {
        indices.push(a0, b1, b0, a0, a1, b1);
      } else {
        indices.push(a0, b0, b1, a0, b1, a1);
      }
    }
  }

  /**
   * 连续曲面圆角过渡环带（上下环各自承载平滑连续法线、色彩插值与 3D 倒角棱镜掩码 [rimLow, rimHigh]）
   */
  function addSmoothFilletStrip(loopLow, yLowFn, nyLow, colLow, loopHigh, yHighFn, nyHigh, colHigh, mat, inward, rimLow, rimHigh) {
    var n = loopLow.length;
    var radialSign = inward ? -1.0 : 1.0;
    var rL = rimLow || 0;
    var rH = rimHigh === undefined ? rL : rimHigh;
    var rScaleLow = Math.sqrt(Math.max(0.0, 1.0 - Math.min(0.999, nyLow * nyLow)));
    var rScaleHigh = Math.sqrt(Math.max(0.0, 1.0 - Math.min(0.999, nyHigh * nyHigh)));
    var baseLow = positions.length / 3;
    for (var i = 0; i < n; i++) {
      var pl = loopLow[i];
      var yl = typeof yLowFn === 'function' ? yLowFn(pl) : yLowFn;
      pushVertex(
        pl.x, yl, pl.z,
        pl.nx * radialSign * rScaleLow, nyLow, pl.nz * radialSign * rScaleLow,
        colLow[0], colLow[1], colLow[2], mat[0], mat[1], mat[2], mat[3], rL, i / n
      );
    }
    var baseHigh = positions.length / 3;
    for (var j = 0; j < n; j++) {
      var ph = loopHigh[j];
      var yh = typeof yHighFn === 'function' ? yHighFn(ph) : yHighFn;
      pushVertex(
        ph.x, yh, ph.z,
        ph.nx * radialSign * rScaleHigh, nyHigh, ph.nz * radialSign * rScaleHigh,
        colHigh[0], colHigh[1], colHigh[2], mat[0], mat[1], mat[2], mat[3], rH, j / n
      );
    }
    for (var s = 0; s < n; s++) {
      var s1 = (s + 1) % n;
      var a0 = baseLow + s;
      var a1 = baseLow + s1;
      var b0 = baseHigh + s;
      var b1 = baseHigh + s1;
      if (inward) {
        indices.push(a0, b1, b0, a0, a1, b1);
      } else {
        indices.push(a0, b0, b1, a0, b1, a1);
      }
    }
  }

  function addPlanarAnnulus(outerLoop, yOuter, innerLoop, yInner, col, mat, faceDown) {
    var n = outerLoop.length;
    var ny = faceDown ? -1.0 : 1.0;
    var baseIn = positions.length / 3;
    for (var i = 0; i < n; i++) {
      var pi = innerLoop[i];
      pushVertex(pi.x, yInner, pi.z, 0, ny, 0, col[0], col[1], col[2], mat[0], mat[1], mat[2], mat[3], 0, 0);
    }
    var baseOut = positions.length / 3;
    for (var j = 0; j < n; j++) {
      var po = outerLoop[j];
      pushVertex(po.x, yOuter, po.z, 0, ny, 0, col[0], col[1], col[2], mat[0], mat[1], mat[2], mat[3], 0, 0);
    }
    for (var s = 0; s < n; s++) {
      var s1 = (s + 1) % n;
      var i0 = baseIn + s;
      var i1 = baseIn + s1;
      var o0 = baseOut + s;
      var o1 = baseOut + s1;
      if (faceDown) {
        indices.push(i0, o1, i1, i0, o0, o1);
      } else {
        indices.push(i0, i1, o1, i0, o1, o0);
      }
    }
  }

  function addLoopCap(loop, y, col, mat, faceDown) {
    var n = loop.length;
    var cx = 0, cz = 0;
    for (var k = 0; k < n; k++) {
      cx += loop[k].x;
      cz += loop[k].z;
    }
    cx /= n;
    cz /= n;
    var ny = faceDown ? -1.0 : 1.0;
    var cIdx = pushVertex(cx, y, cz, 0, ny, 0, col[0], col[1], col[2], mat[0], mat[1], mat[2], mat[3], 0, 0);
    var base = positions.length / 3;
    for (var i = 0; i < n; i++) {
      pushVertex(loop[i].x, y, loop[i].z, 0, ny, 0, col[0], col[1], col[2], mat[0], mat[1], mat[2], mat[3], 0, 0);
    }
    for (var s = 0; s < n; s++) {
      var s1 = (s + 1) % n;
      if (faceDown) {
        indices.push(cIdx, base + s, base + s1);
      } else {
        indices.push(cIdx, base + s1, base + s);
      }
    }
  }

  function pushTri(i0, i1, i2) {
    indices.push(i0, i1, i2);
  }

  function getIndexCount() {
    return indices.length;
  }

  function build(extraMeta) {
    var out = {
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      colors: new Float32Array(colors),
      params: new Float32Array(params),
      uvs: new Float32Array(uvs),
      indices: new Uint16Array(indices),
      indexCount: indices.length,
    };
    if (extraMeta) {
      var keys = Object.keys(extraMeta);
      for (var ki = 0; ki < keys.length; ki++) {
        var k = keys[ki];
        if (extraMeta[k] !== undefined) out[k] = extraMeta[k];
      }
    }
    return out;
  }

  return {
    pushVertex: pushVertex,
    pushVertexRawNormal: pushVertexRawNormal,
    pushTri: pushTri,
    getIndexCount: getIndexCount,
    addQuad: addQuad,
    addBox: addBox,
    addChamferedBlock: addChamferedBlock,
    addLoopWallStrip: addLoopWallStrip,
    addSmoothFilletStrip: addSmoothFilletStrip,
    addPlanarAnnulus: addPlanarAnnulus,
    addLoopCap: addLoopCap,
    build: build,
  };
}

/**
 * 生成 V10 经典 GMK / Cherry 原厂雕塑键帽模板网格：
 * - 干净利落的四斜面梯形收腰侧壁（40 段顺滑方圆角 R=0.068U）+ 极窄注塑微圆角肩棱转折
 * - 16x16 原厂 Cherry 横向圆柱微凹指肚顶面（彻底移除外缘反常 +0.34 外翻法线，消除顶面外圈泛白塑料描边！）
 * - 真实微距底腔内构：0.065U 厚壁外裙底沿 + 深凹双色注塑内胆台阶 + 四向加强筋 + 中央 [+] 十字菊花母座
 */
var _cachedSculptedKeycapGeom = null;
function buildSculptedKeycapGeometry() {
  if (_cachedSculptedKeycapGeom) return _cachedSculptedKeycapGeom;
  var positions = [];
  var normals = [];
  var uvs = [];
  var partFlags = [];
  var indices = [];

  function emitV(px, py, pz, nx, ny, nz, u, v, flag) {
    var idx = positions.length / 3;
    positions.push(px, py, pz);
    var l = Math.hypot(nx, ny, nz) || 1;
    normals.push(nx / l, ny / l, nz / l);
    uvs.push(u, v);
    partFlags.push(flag);
    return idx;
  }

  function emitCapQuad(p0, p1, p2, p3, nx, ny, nz, flag) {
    var q0 = emitV(p0[0], p0[1], p0[2], nx, ny, nz, 0, 0, flag);
    var q1 = emitV(p1[0], p1[1], p1[2], nx, ny, nz, 0, 0, flag);
    var q2 = emitV(p2[0], p2[1], p2[2], nx, ny, nz, 0, 0, flag);
    var q3 = emitV(p3[0], p3[1], p3[2], nx, ny, nz, 0, 0, flag);
    indices.push(q0, q1, q2, q0, q2, q3);
  }

  function emitCapSubBox(x0, y0, z0, x1, y1, z1, flag, includeBottom, includeTop) {
    if (includeTop) {
      emitCapQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], 0, 1, 0, flag);
    }
    if (includeBottom) {
      emitCapQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], 0, -1, 0, flag);
    }
    emitCapQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, 1, flag);
    emitCapQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], 0, 0, -1, flag);
    emitCapQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], 1, 0, 0, flag);
    emitCapQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], -1, 0, 0, flag);
  }

  /* 轻量化高精度外观分段：每角 6 段 G2 超椭圆（24 段周长）+ 10×10 圆柱微凹指肚顶面 = 440 tris/键（-71.5%），视觉零折角 */
  var SEG_CORNER = 6;
  var RING_COUNT = SEG_CORNER * 4;

  function sampleCapRing(halfW, halfD, radius, zShift) {
    return sampleG2RectLoop(-halfW, -halfD + zShift, halfW, halfD + zShift, radius, SEG_CORNER, 2.24);
  }

  /* 原厂 Cherry 经典横向圆柱微凹指肚曲面（X 向柔和圆柱凹弧 + Z 向极微工学弧） */
  function dishHeight(nx, nz) {
    var cylX = Math.max(0.0, 1.0 - nx * nx * 0.96);
    var subtleZ = Math.max(0.0, 1.0 - nz * nz * 0.85);
    return -0.038 * cylX - 0.006 * subtleZ;
  }

  var topHalfW = CAP_TOP_HALF;
  var topHalfD = 0.352;
  var topZShift = -0.013;
  var topCornerR = 0.068;

  /* GMK / Cherry 干净利落四斜面梯形侧壁 + 极窄微圆角肩棱过渡环（精简中段冗余环，100% 保留外轮廓与肩棱受光） */
  var profileRings = [
    { hw: CAP_BASE_HALF, hd: CAP_BASE_HALF, r: 0.064, y: 0.000, zS: 0.000, ny: 0.19, flag: 0.0 },
    { hw: 0.414, hd: 0.413, r: 0.067, y: 0.265, zS: -0.006, ny: 0.198, flag: 0.0 },
    { hw: 0.370, hd: 0.367, r: 0.069, y: 0.525, zS: -0.012, ny: 0.22, flag: 0.0 },
    { hw: 0.362, hd: 0.359, r: 0.069, y: 0.556, zS: -0.0128, ny: 0.46, flag: 0.5 },
    { hw: 0.357, hd: 0.354, r: 0.068, y: 0.571, zS: -0.0130, ny: 0.72, flag: 0.5 },
    { hw: topHalfW + 0.0012, hd: topHalfD + 0.0012, r: topCornerR, y: CAP_HEIGHT - 0.0025, zS: topZShift, ny: 0.90, flag: 0.5 },
  ];

  var ringVertStart = [];
  for (var ri = 0; ri < profileRings.length; ri++) {
    var pr = profileRings[ri];
    var pts = sampleCapRing(pr.hw, pr.hd, pr.r, pr.zS);
    var startIdx = positions.length / 3;
    ringVertStart.push(startIdx);
    for (var pi = 0; pi < RING_COUNT; pi++) {
      var p = pts[pi];
      var py = pr.y;
      var rScale = Math.sqrt(Math.max(0.0, 1.0 - Math.min(0.999, pr.ny * pr.ny)));
      var nxOut = p.nx * rScale;
      var nzOut = p.nz * rScale;
      emitV(p.x, py, p.z, nxOut, pr.ny, nzOut, 0.5, 0.5, pr.flag);
    }
  }

  for (var rj = 0; rj < profileRings.length - 1; rj++) {
    var aBase = ringVertStart[rj];
    var bBase = ringVertStart[rj + 1];
    for (var s = 0; s < RING_COUNT; s++) {
      var sNext = (s + 1) % RING_COUNT;
      var i0 = aBase + s;
      var i1 = aBase + sNext;
      var i2 = bBase + sNext;
      var i3 = bBase + s;
      indices.push(i0, i3, i2, i0, i2, i1);
    }
  }

  var DISH_GRID = 10;
  var dishStart = positions.length / 3;

  function clampToRoundedTop(ux, uz) {
    var hwCap = topHalfW + 0.0018;
    var hdCap = topHalfD + 0.0018;
    var x = ux * hwCap;
    var z = uz * hdCap;
    var ix = hwCap - topCornerR;
    var iz = hdCap - topCornerR;
    var dx = Math.max(0, Math.abs(x) - ix);
    var dz = Math.max(0, Math.abs(z) - iz);
    var dist = Math.hypot(dx, dz);
    if (dist > topCornerR && dist > 1e-6) {
      var scale = topCornerR / dist;
      x = Math.sign(x) * (ix + dx * scale);
      z = Math.sign(z) * (iz + dz * scale);
    }
    return [x, z];
  }

  for (var gz = 0; gz <= DISH_GRID; gz++) {
    var vz = gz / DISH_GRID;
    var uz = vz * 2 - 1;
    for (var gx = 0; gx <= DISH_GRID; gx++) {
      var vx = gx / DISH_GRID;
      var ux = vx * 2 - 1;
      var xz = clampToRoundedTop(ux, uz);
      var px = xz[0];
      var pzLocal = xz[1];
      var d = dishHeight(px / topHalfW, pzLocal / topHalfD);
      var edgeZFlatten = smootherstepScalar(0.84, 1.0, Math.abs(uz));
      var edgeXFlatten = smootherstepScalar(0.90, 1.0, Math.abs(ux));
      var rimFlatten = Math.max(edgeXFlatten * 0.55, edgeZFlatten * 0.45);
      var pyTop = CAP_HEIGHT - 0.0022 * rimFlatten + d * (1.0 - rimFlatten * 0.65);

      /* 纯正原厂圆柱微凹顶面法线（0 外翻泛白塑料圈！左倾微朝右、右倾微朝左，与四斜面侧壁干净转折） */
      var dnx = -(px / topHalfW) * 0.148 * (1.0 - edgeXFlatten * 0.35);
      var dnz = -(pzLocal / topHalfD) * 0.032 * (1.0 - edgeZFlatten * 0.45);
      var u = clamp(0.5 + px / (topHalfW * 2.02), 0.015, 0.985);
      var v = clamp(0.5 + pzLocal / (topHalfD * 2.02), 0.015, 0.985);
      emitV(px, pyTop, pzLocal + topZShift, dnx, 1.0, dnz, u, v, 1.0);
    }
  }

  var stride = DISH_GRID + 1;
  for (var dzIdx = 0; dzIdx < DISH_GRID; dzIdx++) {
    for (var dxIdx = 0; dxIdx < DISH_GRID; dxIdx++) {
      var d0 = dishStart + dzIdx * stride + dxIdx;
      var d1 = d0 + 1;
      var d2 = d0 + stride + 1;
      var d3 = d0 + stride;
      indices.push(d0, d3, d2, d0, d2, d1);
    }
  }

  /* 段 0 结束：全部 96 颗键帽仅需绘制轻量高质量外壳（440 tris/键），彻底剔除 95 颗落地键不可见底腔废面 */
  var outerIndexCount = indices.length;

  /* ======================================================================
   * 段 1（仅对 1 颗浮空磁悬浮键按需绘制，复用同一 keycapVao 零新增 VAO）：
   * 1) 精确 0.065U 厚壁外裙底端面（hw: 0.460 -> 0.395, y = 0.0）
   * 2) 深凹双阶梯形内腔壁（y = 0.0 -> 0.064 台阶 -> 0.276 深腔顶）+ 四向微距加强筋
   * 3) 正中央凸出圆柱形 [+] 十字菊花套筒母座（Cross Stem Mount, r = 0.122, 含深凹十字插孔）
   * ====================================================================== */
  var wallThick = 0.065;
  var outerBotPts = sampleCapRing(CAP_BASE_HALF, CAP_BASE_HALF, 0.064, 0.0);
  var wallBotPts = sampleCapRing(CAP_BASE_HALF - wallThick, CAP_BASE_HALF - wallThick, 0.050, 0.0);
  var stepInPts = sampleCapRing(CAP_BASE_HALF - wallThick - 0.026, CAP_BASE_HALF - wallThick - 0.026, 0.044, 0.0);
  var cavTopPts = sampleCapRing(0.332, 0.332, 0.040, 0.0);
  var stepY = 0.064;
  var cavityDepth = 0.276;

  /* (a) 0.065U 厚壁外裙底端环（朝下） */
  var botOuterStart = positions.length / 3;
  for (var bi0 = 0; bi0 < RING_COUNT; bi0++) {
    emitV(outerBotPts[bi0].x, 0.0, outerBotPts[bi0].z, 0, -1, 0, 0, 0, 0.18);
  }
  var botWallInStart = positions.length / 3;
  for (var bi1 = 0; bi1 < RING_COUNT; bi1++) {
    emitV(wallBotPts[bi1].x, 0.0, wallBotPts[bi1].z, 0, -1, 0, 0, 0, 0.18);
  }

  /* (b) 第一阶内壁下口 -> y=0.064 双色内胆台阶 */
  var wallStepBotStart = positions.length / 3;
  for (var bi2 = 0; bi2 < RING_COUNT; bi2++) {
    emitV(wallBotPts[bi2].x, 0.0, wallBotPts[bi2].z, -wallBotPts[bi2].nx, -0.22, -wallBotPts[bi2].nz, 0, 0, 0.34);
  }
  var wallStepTopStart = positions.length / 3;
  for (var bi3 = 0; bi3 < RING_COUNT; bi3++) {
    emitV(wallBotPts[bi3].x, stepY, wallBotPts[bi3].z, -wallBotPts[bi3].nx, -0.22, -wallBotPts[bi3].nz, 0, 0, 0.34);
  }

  /* (c) y=0.064 双色注塑内胆台阶环（朝下） */
  var stepOutStart = positions.length / 3;
  for (var bi4 = 0; bi4 < RING_COUNT; bi4++) {
    emitV(wallBotPts[bi4].x, stepY, wallBotPts[bi4].z, 0, -1, 0, 0, 0, 0.38);
  }
  var stepInStart = positions.length / 3;
  for (var bi5 = 0; bi5 < RING_COUNT; bi5++) {
    emitV(stepInPts[bi5].x, stepY, stepInPts[bi5].z, 0, -1, 0, 0, 0, 0.38);
  }

  /* (d) 深腔主内壁 y=0.064 -> y=0.276 与深腔顶盖 */
  var cavWallBotStart = positions.length / 3;
  for (var bi6 = 0; bi6 < RING_COUNT; bi6++) {
    emitV(stepInPts[bi6].x, stepY, stepInPts[bi6].z, -stepInPts[bi6].nx, -0.28, -stepInPts[bi6].nz, 0, 0, 0.34);
  }
  var cavWallTopStart = positions.length / 3;
  for (var bi7 = 0; bi7 < RING_COUNT; bi7++) {
    emitV(cavTopPts[bi7].x, cavityDepth, cavTopPts[bi7].z, -cavTopPts[bi7].nx, -0.36, -cavTopPts[bi7].nz, 0, 0, 0.34);
  }
  var cavRoofStart = positions.length / 3;
  for (var bi8 = 0; bi8 < RING_COUNT; bi8++) {
    emitV(cavTopPts[bi8].x, cavityDepth, cavTopPts[bi8].z, 0, -1, 0, 0, 0, 0.34);
  }
  var cavRoofCenter = emitV(0, cavityDepth, 0, 0, -1, 0, 0, 0, 0.34);

  for (var bs = 0; bs < RING_COUNT; bs++) {
    var bsNext = (bs + 1) % RING_COUNT;
    indices.push(
      botWallInStart + bs, botOuterStart + bs, botOuterStart + bsNext,
      botWallInStart + bs, botOuterStart + bsNext, botWallInStart + bsNext
    );
    indices.push(
      wallStepBotStart + bs, wallStepBotStart + bsNext, wallStepTopStart + bsNext,
      wallStepBotStart + bs, wallStepTopStart + bsNext, wallStepTopStart + bs
    );
    indices.push(
      stepInStart + bs, stepOutStart + bs, stepOutStart + bsNext,
      stepInStart + bs, stepOutStart + bsNext, stepInStart + bsNext
    );
    indices.push(
      cavWallBotStart + bs, cavWallBotStart + bsNext, cavWallTopStart + bsNext,
      cavWallBotStart + bs, cavWallTopStart + bsNext, cavWallTopStart + bs
    );
    indices.push(cavRoofCenter, cavRoofStart + bs, cavRoofStart + bsNext);
  }

  /* (e) 内腔四向微距加强筋（连接中心菊花母座外壁与四向陶瓷内壁） */
  var ribHalfT = 0.015;
  var ribY0 = 0.115;
  var ribY1 = cavityDepth - 0.002;
  emitCapSubBox(0.116, ribY0, -ribHalfT, 0.336, ribY1, ribHalfT, 0.38, true, false);
  emitCapSubBox(-0.336, ribY0, -ribHalfT, -0.116, ribY1, ribHalfT, 0.38, true, false);
  emitCapSubBox(-ribHalfT, ribY0, 0.116, ribHalfT, ribY1, 0.336, 0.38, true, false);
  emitCapSubBox(-ribHalfT, ribY0, -0.336, ribHalfT, ribY1, -0.116, 0.38, true, false);

  /* (f) 正中央凸出圆柱形十字菊花套筒母座（12 段圆柱筒 + 底端护环 + 立体深凹 [+] 十字母口） */
  var bossSegs = 12;
  var bossOuterR = 0.122;
  var bossInnerR = 0.084;
  var bossBotY = 0.012;
  var bossTopY = cavityDepth - 0.001;
  var slotDepthY = 0.168;
  var crossHalfT = 0.020;

  var bossCylBot = positions.length / 3;
  for (var cs0 = 0; cs0 < bossSegs; cs0++) {
    var ang0 = (cs0 / bossSegs) * TWO_PI;
    emitV(Math.cos(ang0) * bossOuterR, bossBotY, Math.sin(ang0) * bossOuterR, Math.cos(ang0), -0.12, Math.sin(ang0), 0, 0, 0.44);
  }
  var bossCylTop = positions.length / 3;
  for (var cs1 = 0; cs1 < bossSegs; cs1++) {
    var ang1 = (cs1 / bossSegs) * TWO_PI;
    emitV(Math.cos(ang1) * bossOuterR, bossTopY, Math.sin(ang1) * bossOuterR, Math.cos(ang1), -0.12, Math.sin(ang1), 0, 0, 0.44);
  }

  /* 套筒底端圆环（r: 0.084 .. 0.122, y = 0.012）与内孔筒壁 */
  var bossRimOut = positions.length / 3;
  for (var cs2 = 0; cs2 < bossSegs; cs2++) {
    var ang2 = (cs2 / bossSegs) * TWO_PI;
    emitV(Math.cos(ang2) * bossOuterR, bossBotY, Math.sin(ang2) * bossOuterR, 0, -1, 0, 0, 0, 0.44);
  }
  var bossRimIn = positions.length / 3;
  for (var cs3 = 0; cs3 < bossSegs; cs3++) {
    var ang3 = (cs3 / bossSegs) * TWO_PI;
    emitV(Math.cos(ang3) * bossInnerR, bossBotY, Math.sin(ang3) * bossInnerR, 0, -1, 0, 0, 0, 0.44);
  }
  var boreWallBot = positions.length / 3;
  for (var cs4 = 0; cs4 < bossSegs; cs4++) {
    var ang4 = (cs4 / bossSegs) * TWO_PI;
    emitV(Math.cos(ang4) * bossInnerR, bossBotY, Math.sin(ang4) * bossInnerR, -Math.cos(ang4), -0.18, -Math.sin(ang4), 0, 0, 0.30);
  }
  var boreWallTop = positions.length / 3;
  for (var cs5 = 0; cs5 < bossSegs; cs5++) {
    var ang5 = (cs5 / bossSegs) * TWO_PI;
    emitV(Math.cos(ang5) * bossInnerR, slotDepthY, Math.sin(ang5) * bossInnerR, -Math.cos(ang5), -0.18, -Math.sin(ang5), 0, 0, 0.30);
  }
  var boreRoofCenter = emitV(0, slotDepthY, 0, 0, -1, 0, 0, 0, 0.28);

  for (var csi = 0; csi < bossSegs; csi++) {
    var csiNext = (csi + 1) % bossSegs;
    indices.push(
      bossCylBot + csi, bossCylTop + csi, bossCylTop + csiNext,
      bossCylBot + csi, bossCylTop + csiNext, bossCylBot + csiNext
    );
    indices.push(
      bossRimIn + csi, bossRimOut + csi, bossRimOut + csiNext,
      bossRimIn + csi, bossRimOut + csiNext, bossRimIn + csiNext
    );
    indices.push(
      boreWallBot + csi, boreWallBot + csiNext, boreWallTop + csiNext,
      boreWallBot + csi, boreWallTop + csiNext, boreWallTop + csi
    );
    indices.push(boreRoofCenter, boreWallTop + csi, boreWallTop + csiNext);
  }

  /* 菊花套筒内部四象限夹持凸齿：恰好在正中央围出清晰的立体深凹 [+] 十字插孔！ */
  var qSpan = 0.066;
  emitCapSubBox(crossHalfT, bossBotY, crossHalfT, qSpan, slotDepthY, qSpan, 0.44, true, false);
  emitCapSubBox(-qSpan, bossBotY, crossHalfT, -crossHalfT, slotDepthY, qSpan, 0.44, true, false);
  emitCapSubBox(-qSpan, bossBotY, -qSpan, -crossHalfT, slotDepthY, -crossHalfT, 0.44, true, false);
  emitCapSubBox(crossHalfT, bossBotY, -qSpan, qSpan, slotDepthY, -crossHalfT, 0.44, true, false);

  _cachedSculptedKeycapGeom = {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    partFlags: new Float32Array(partFlags),
    indices: new Uint16Array(indices),
    indexCount: indices.length,
    outerIndexCount: outerIndexCount,
    cavityIndexCount: indices.length - outerIndexCount,
  };
  return _cachedSculptedKeycapGeom;
}

var _cachedChassisMeshMap = new Map();
/**
 * 生成 V10 重型 CNC 客制化铝坨坨外壳网格（buildChassisMesh）：
 * - 加厚阳极氧化铝壁厚（±9.68U × [-3.86, 4.62]）+ Mode/Keycult 标志性双层内沉阶梯倒角（Step-Bezel）
 * - 侧腰隐藏式极细匀光棱镜导光腰线（呼应 Obsidian Prism 主题，克制深嵌）
 * - 彻底移除顶部错位银灰长条暗槽，顶额呈完整纯粹重型阳极铝面
 * - 第 3~12 列、第 1~3 行升级为 R=0.16U 圆角 CNC 内凹斜面金属屏幕外框（随视角与鼠标流转冷冽微光谱高光，零直角生硬白线）
 */
