/* ============================================================================
 * 4. 零分配 4x4 矩阵与三维几何射线工具库（Column-Major）
 * ============================================================================ */
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/* Zero-GC 十六进制色值只读缓存（封顶 256 条），消除 96 键逐帧正则解析与临时 RGB 数组分配 */
var _hexRgbCache = new Map();
var _HEX_FALLBACK_RGB = [0.23, 0.60, 0.88];
function hexToRgb01(hex, fallback) {
  var s = String(hex || '').trim();
  var cached = _hexRgbCache.get(s);
  if (cached !== undefined) {
    return cached || fallback || _HEX_FALLBACK_RGB;
  }
  var rgb = null;
  var m3 = /^#([0-9a-f]{3})$/i.exec(s);
  if (m3) {
    var h3 = m3[1];
    rgb = [
      parseInt(h3[0] + h3[0], 16) / 255,
      parseInt(h3[1] + h3[1], 16) / 255,
      parseInt(h3[2] + h3[2], 16) / 255,
    ];
  } else {
    var m6 = /^#([0-9a-f]{6})$/i.exec(s);
    if (m6) {
      var n = parseInt(m6[1], 16);
      rgb = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    }
  }
  if (_hexRgbCache.size < 256) {
    _hexRgbCache.set(s, rgb);
  }
  return rgb || fallback || _HEX_FALLBACK_RGB;
}

function rgb01ToCss(rgb, alpha) {
  var r = Math.round(clamp(rgb[0], 0, 1) * 255);
  var g = Math.round(clamp(rgb[1], 0, 1) * 255);
  var b = Math.round(clamp(rgb[2], 0, 1) * 255);
  if (alpha !== undefined && alpha < 1) {
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha.toFixed(3) + ')';
  }
  return 'rgb(' + r + ',' + g + ',' + b + ')';
}

function shadeRgb(rgb, mul, add) {
  var a = add || 0;
  return [
    clamp(rgb[0] * mul + a, 0, 1),
    clamp(rgb[1] * mul + a, 0, 1),
    clamp(rgb[2] * mul + a, 0, 1),
  ];
}

function mixRgb(a, b, t) {
  var k = clamp(t, 0, 1);
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

function relativeLuminance(rgb) {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function mat4Identity(out) {
  var m = out || new Float32Array(16);
  m.fill(0);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  return m;
}

function mat4Multiply(out, a, b) {
  var a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  var a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  var a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  var a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
  for (var c = 0; c < 4; c++) {
    var idx = c * 4;
    var b0 = b[idx], b1 = b[idx + 1], b2 = b[idx + 2], b3 = b[idx + 3];
    out[idx] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[idx + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[idx + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[idx + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
  }
  return out;
}

function mat4Perspective(out, fovy, aspect, near, far) {
  var f = 1.0 / Math.tan(fovy * 0.5);
  var nf = 1.0 / (near - far);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function mat4Ortho(out, left, right, bottom, top, near, far) {
  var lr = 1.0 / (left - right);
  var bt = 1.0 / (bottom - top);
  var nf = 1.0 / (near - far);
  out.fill(0);
  out[0] = -2.0 * lr;
  out[5] = -2.0 * bt;
  out[10] = 2.0 * nf;
  out[12] = (left + right) * lr;
  out[13] = (top + bottom) * bt;
  out[14] = (far + near) * nf;
  out[15] = 1.0;
  return out;
}

function mat4LookAt(out, eye, center, up) {
  var zx = eye[0] - center[0];
  var zy = eye[1] - center[1];
  var zz = eye[2] - center[2];
  var len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;

  var xx = up[1] * zz - up[2] * zy;
  var xy = up[2] * zx - up[0] * zz;
  var xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;

  var yx = zy * xz - zz * xy;
  var yy = zz * xx - zx * xz;
  var yz = zx * xy - zy * xx;

  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

function mat4FromTRS(out, tx, ty, tz, pitchX, yawY, rollZ, sx, sy, sz) {
  var cx = Math.cos(pitchX), sxr = Math.sin(pitchX);
  var cy = Math.cos(yawY), syr = Math.sin(yawY);
  var cz = Math.cos(rollZ), szr = Math.sin(rollZ);
  var scx = sx === undefined ? 1 : sx;
  var scy = sy === undefined ? 1 : sy;
  var scz = sz === undefined ? 1 : sz;

  var r00 = cy * cz + syr * sxr * szr;
  var r01 = cx * szr;
  var r02 = -syr * cz + cy * sxr * szr;

  var r10 = -cy * szr + syr * sxr * cz;
  var r11 = cx * cz;
  var r12 = syr * szr + cy * sxr * cz;

  var r20 = syr * cx;
  var r21 = -sxr;
  var r22 = cy * cx;

  out[0] = r00 * scx; out[1] = r01 * scx; out[2] = r02 * scx; out[3] = 0;
  out[4] = r10 * scy; out[5] = r11 * scy; out[6] = r12 * scy; out[7] = 0;
  out[8] = r20 * scz; out[9] = r21 * scz; out[10] = r22 * scz; out[11] = 0;
  out[12] = tx; out[13] = ty; out[14] = tz; out[15] = 1;
  return out;
}

function mat4Invert(out, m) {
  var a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  var a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  var a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  var a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

  var b00 = a00 * a11 - a01 * a10;
  var b01 = a00 * a12 - a02 * a10;
  var b02 = a00 * a13 - a03 * a10;
  var b03 = a01 * a12 - a02 * a11;
  var b04 = a01 * a13 - a03 * a11;
  var b05 = a02 * a13 - a03 * a12;
  var b06 = a20 * a31 - a21 * a30;
  var b07 = a20 * a32 - a22 * a30;
  var b08 = a20 * a33 - a23 * a30;
  var b09 = a21 * a32 - a22 * a31;
  var b10 = a21 * a33 - a23 * a31;
  var b11 = a22 * a33 - a23 * a32;

  var det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det || Math.abs(det) < 1e-11) return null;
  det = 1.0 / det;

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

/* 支持可选 out 预分配 Float32Array 复用写入，零 GC 分配并保持未传 out 时向后兼容 */
function transformPoint4(m, x, y, z, w, out) {
  var ww = w === undefined ? 1.0 : w;
  var dst = out || [0, 0, 0, 0];
  dst[0] = m[0] * x + m[4] * y + m[8] * z + m[12] * ww;
  dst[1] = m[1] * x + m[5] * y + m[9] * z + m[13] * ww;
  dst[2] = m[2] * x + m[6] * y + m[10] * z + m[14] * ww;
  dst[3] = m[3] * x + m[7] * y + m[11] * z + m[15] * ww;
  return dst;
}

function transformDir3(m, dx, dy, dz, out) {
  var rx = m[0] * dx + m[4] * dy + m[8] * dz;
  var ry = m[1] * dx + m[5] * dy + m[9] * dz;
  var rz = m[2] * dx + m[6] * dy + m[10] * dz;
  var len = Math.hypot(rx, ry, rz) || 1;
  var dst = out || [0, 0, 0];
  dst[0] = rx / len;
  dst[1] = ry / len;
  dst[2] = rz / len;
  return dst;
}

function intersectRayAABB(ox, oy, oz, dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ) {
  var tmin = -Infinity;
  var tmax = Infinity;
  var invD, t1, t2, tmp;

  if (Math.abs(dx) < 1e-8) {
    if (ox < minX || ox > maxX) return -1;
  } else {
    invD = 1.0 / dx;
    t1 = (minX - ox) * invD;
    t2 = (maxX - ox) * invD;
    if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }

  if (Math.abs(dy) < 1e-8) {
    if (oy < minY || oy > maxY) return -1;
  } else {
    invD = 1.0 / dy;
    t1 = (minY - oy) * invD;
    t2 = (maxY - oy) * invD;
    if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }

  if (Math.abs(dz) < 1e-8) {
    if (oz < minZ || oz > maxZ) return -1;
  } else {
    invD = 1.0 / dz;
    t1 = (minZ - oz) * invD;
    t2 = (maxZ - oz) * invD;
    if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }

  if (tmax < 0) return -1;
  return tmin >= 0 ? tmin : tmax;
}

function sdRoundedBox2D(px, pz, halfW, halfD, r) {
  var qx = Math.abs(px) - halfW + r;
  var qz = Math.abs(pz) - halfD + r;
  var outLen = Math.hypot(Math.max(qx, 0), Math.max(qz, 0));
  var inLen = Math.min(Math.max(qx, qz), 0);
  return outLen + inLen - r;
}
