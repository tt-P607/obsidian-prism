var DEG2RAD = Math.PI / 180;
var TWO_PI = Math.PI * 2;
var IDLE_EPS = 0.0008;

function smoothstepScalar(edge0, edge1, x) {
  var denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-9) return x >= edge1 ? 1.0 : 0.0;
  var t = (x - edge0) / denom;
  t = t < 0.0 ? 0.0 : t > 1.0 ? 1.0 : t;
  return t * t * (3.0 - 2.0 * t);
}

/**
 * C² 二阶导连续五次曲线（进出近场边界处斜率与曲率严格为 0，彻底消除进出圈跳变）
 */
function smootherstepScalar(edge0, edge1, x) {
  var denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-9) return x >= edge1 ? 1.0 : 0.0;
  var t = (x - edge0) / denom;
  t = t < 0.0 ? 0.0 : t > 1.0 ? 1.0 : t;
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

function readNowMs(rtRoot) {
  if (rtRoot && rtRoot.performance && typeof rtRoot.performance.now === 'function') {
    return rtRoot.performance.now();
  }
  if (rtRoot && rtRoot.Date && typeof rtRoot.Date.now === 'function') {
    return rtRoot.Date.now();
  }
  return Date.now();
}

/* ============================================================================
 * 0. 高定 PBR 丝绒微纹、128x64 摄影棚金属环境贴图与 NOVELTY_ICONS / OLED 模块接入
 * ============================================================================ */
function resolveGrainPackage(runtimeRoot) {
  return (
    (runtimeRoot && runtimeRoot.__agPrismGrainAssets) ||
    (moduleRoot && moduleRoot.__agPrismGrainAssets) ||
    (typeof globalThis !== 'undefined' && globalThis.__agPrismGrainAssets) ||
    (typeof window !== 'undefined' && window.__agPrismGrainAssets) ||
    (typeof require === 'function'
      ? (function () {
          try {
            return require('./pbr-grain-assets.js');
          } catch (_e) {
            return null;
          }
        })()
      : null)
  );
}

function resolveOledScreenModule(runtimeRoot) {
  return (
    (runtimeRoot && runtimeRoot.__agPrismOledScreen) ||
    (moduleRoot && moduleRoot.__agPrismOledScreen) ||
    (typeof globalThis !== 'undefined' && globalThis.__agPrismOledScreen) ||
    (typeof window !== 'undefined' && window.__agPrismOledScreen) ||
    (typeof require === 'function'
      ? (function () {
          try {
            return require('./oled-cyber-screen.js');
          } catch (_e) {
            return null;
          }
        })()
      : null)
  );
}

var _fallbackMetalEnvCache = null;
var _fallbackGrainCache = null;

/**
 * 程序化生成 128x64 (gl.RGB8) 戏剧化高对比摄影棚斜向柔光灯带环境贴图兜底：
 * 水平 u 周期无缝环绕，包含左前上斜向主柔光灯箱、右后冷钛轮廓高光条、
 * 右侧暖香槟补光反光板与高反差深空消光幕布，供阳极铝机身与顶部 PVD 镜面配重窄条实时采样
 */
function getFallbackStudioMetalEnvRGB(envW, envH) {
  var W = envW || 128;
  var H = envH || 64;
  if (_fallbackMetalEnvCache && _fallbackMetalEnvCache.w === W && _fallbackMetalEnvCache.h === H) {
    return _fallbackMetalEnvCache.data;
  }
  var rgb = new Uint8Array(W * H * 3);
  for (var y = 0; y < H; y++) {
    var v = (y + 0.5) / H;
    var theta = v * Math.PI;
    var sinT = Math.sin(theta);
    var dy = Math.cos(theta);
    for (var x = 0; x < W; x++) {
      var u = x / W;
      var phi = (u - 0.5) * TWO_PI;
      var dx = Math.cos(phi) * sinT;
      var dz = Math.sin(phi) * sinT;

      /* 深邃摄影棚消光幕布底色（拉开阳极金属与镜面 PVD 高反差） */
      var skyMix = smoothstepScalar(-0.22, 0.86, dy);
      var r = 0.036 + 0.125 * skyMix;
      var g = 0.042 + 0.140 * skyMix;
      var b = 0.056 + 0.172 * skyMix;

      /* 1. 左前上柔化大面积摄影棚主漫射柔光箱（使用 C² 平滑过渡，杜绝任何水平扫描色带） */
      var diagCoord = dx * -0.56 + dz * 0.52 + (1.0 - dy) * 0.28;
      var stripMain = smootherstepScalar(0.58, 0.04, Math.abs(diagCoord - 0.06)) * smootherstepScalar(-0.12, 0.45, dy);
      r += 0.90 * stripMain;
      g += 0.92 * stripMain;
      b += 0.96 * stripMain;

      /* 2. 右后上冷钛银蓝轮廓逆光柔带 */
      var rimDot = Math.max(0.0, dx * 0.64 + dy * 0.48 + dz * -0.60);
      var rimBand = Math.pow(rimDot, 6.0) * 0.88 + smootherstepScalar(0.28, 0.03, Math.abs(dy - 0.34 - 0.14 * Math.sin(phi * 2.0))) * 0.36;
      r += 0.62 * rimBand;
      g += 0.74 * rimBand;
      b += 0.94 * rimBand;

      /* 3. 右前侧暖香槟金反光板 */
      var fillDot = Math.max(0.0, dx * 0.54 + dy * 0.40 + dz * 0.74);
      var fillCard = Math.pow(fillDot, 5.2) * 0.64;
      r += 0.78 * fillCard;
      g += 0.70 * fillCard;
      b += 0.60 * fillCard;

      var idx = (y * W + x) * 3;
      rgb[idx] = Math.round(Math.max(0, Math.min(1, r)) * 255);
      rgb[idx + 1] = Math.round(Math.max(0, Math.min(1, g)) * 255);
      rgb[idx + 2] = Math.round(Math.max(0, Math.min(1, b)) * 255);
    }
  }
  _fallbackMetalEnvCache = { w: W, h: H, data: rgb };
  return rgb;
}

/**
 * 当沙盒未注入 pbr-grain-assets.js 时，生成 128x128 无缝周期平铺的细腻丝绒微纹高度场 (RG8)
 * 与 128x64 摄影棚金属环境反射图 (RGB8) 兜底
 */
function getFallbackVelvetGrainData() {
  if (_fallbackGrainCache) return _fallbackGrainCache;
  var size = 128;
  var combined = new Uint8Array(size * size * 2);
  var cells = 24;

  function cellHash(cx, cy, seed) {
    var x = ((cx % cells) + cells) % cells;
    var y = ((cy % cells) + cells) % cells;
    var n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
    return n - Math.floor(n);
  }

  function worleyTile(u, v, seed) {
    var gx = u * cells;
    var gy = v * cells;
    var ix = Math.floor(gx);
    var iy = Math.floor(gy);
    var fx = gx - ix;
    var fy = gy - iy;
    var d1 = 8.0;
    var d2 = 8.0;
    for (var dy = -1; dy <= 1; dy++) {
      for (var dx = -1; dx <= 1; dx++) {
        var jx = dx + cellHash(ix + dx, iy + dy, seed) - fx;
        var jy = dy + cellHash(ix + dx, iy + dy, seed + 19.3) - fy;
        var d = Math.hypot(jx, jy);
        if (d < d1) {
          d2 = d1;
          d1 = d;
        } else if (d < d2) {
          d2 = d;
        }
      }
    }
    return [d1, d2];
  }

  for (var y = 0; y < size; y++) {
    var v = y / size;
    for (var x = 0; x < size; x++) {
      var u = x / size;
      var wPbt = worleyTile(u, v, 1.7);
      var wPbtFine = worleyTile((u * 2.0) % 1.0, (v * 2.0) % 1.0, 9.2);
      var pbtDome = Math.max(0, 1.0 - wPbt[0] * 1.15);
      var pbtVal = pbtDome * 0.58 + (1.0 - Math.min(1.0, wPbtFine[0] * 1.18)) * 0.42;
      pbtVal = Math.max(0, Math.min(1, 0.15 + pbtVal * 0.72));

      var wAlu = worleyTile((u * 3.0) % 1.0, (v * 3.0) % 1.0, 23.4);
      var aluBead = 0.5 + (0.45 - Math.min(0.9, wAlu[0])) * 0.55;
      aluBead = Math.max(0, Math.min(1, aluBead));

      var idx = (y * size + x) * 2;
      combined[idx] = Math.round(pbtVal * 255);
      combined[idx + 1] = Math.round(aluBead * 255);
    }
  }

  _fallbackGrainCache = {
    size: size,
    combinedRG: combined,
    envW: 64,
    envH: 32,
    metalEnvRGB: getFallbackStudioMetalEnvRGB(64, 32),
    emblemViewBox: 2048,
    emblemPaths: [],
    noveltyIcons: null,
  };
  return _fallbackGrainCache;
}

function hasNonZeroBytes(arr) {
  if (!arr || !arr.length) return false;
  var step = Math.max(1, Math.floor(arr.length / 96));
  for (var i = 0; i < arr.length; i += step) {
    if (arr[i] !== 0) return true;
  }
  return false;
}

function loadMacroGrainAssets(runtimeRoot) {
  var pkg = resolveGrainPackage(runtimeRoot);
  var noveltyIcons = (pkg && pkg.NOVELTY_ICONS) || null;
  if (pkg && typeof pkg.getGrainTextures === 'function') {
    try {
      var data = pkg.getGrainTextures();
      if (data) {
        var fb = null;
        var size = Number(data.size) > 0 ? Number(data.size) : 128;
        var combinedRG = data.combinedRG;
        if (!combinedRG || combinedRG.length < size * size * 2 || !hasNonZeroBytes(combinedRG)) {
          fb = getFallbackVelvetGrainData();
          size = fb.size;
          combinedRG = fb.combinedRG;
        }
        var envW = Number(data.envW || data.METAL_ENV_WIDTH || pkg.METAL_ENV_WIDTH) || 64;
        var envH = Number(data.envH || data.METAL_ENV_HEIGHT || pkg.METAL_ENV_HEIGHT) || 32;
        var metalEnvRGB = data.metalEnvRGB;
        if (!metalEnvRGB || metalEnvRGB.length < envW * envH * 3 || !hasNonZeroBytes(metalEnvRGB)) {
          envW = 64;
          envH = 32;
          metalEnvRGB = getFallbackStudioMetalEnvRGB(64, 32);
        }
        return {
          size: size,
          combinedRG: combinedRG,
          envW: envW,
          envH: envH,
          metalEnvRGB: metalEnvRGB,
          emblemViewBox: data.emblemViewBox || 2048,
          emblemPaths: Array.isArray(data.emblemPaths) ? data.emblemPaths : [],
          noveltyIcons: noveltyIcons,
        };
      }
    } catch (_err) {
      /* fallback to procedural velvet grain & studio metal env */
    }
  }
  var fallback = getFallbackVelvetGrainData();
  if (noveltyIcons) {
    return Object.assign({}, fallback, { noveltyIcons: noveltyIcons });
  }
  return fallback;
}

var _compiledEmblemCache = { rawRef: null, path2dList: null };
function getCompiledEmblemPath2Ds(paths) {
  if (!Array.isArray(paths) || !paths.length || typeof Path2D !== 'function') {
    return null;
  }
  if (_compiledEmblemCache.rawRef === paths && _compiledEmblemCache.path2dList) {
    return _compiledEmblemCache.path2dList;
  }
  try {
    var list = [];
    for (var i = 0; i < paths.length; i++) {
      if (paths[i]) list.push(new Path2D(paths[i]));
    }
    _compiledEmblemCache.rawRef = paths;
    _compiledEmblemCache.path2dList = list;
    return list;
  } catch (_e) {
    return null;
  }
}

var _novP2D = new Map();
function getCompiledNoveltyPath2Ds(k, paths) {
  if (!Array.isArray(paths) || !paths.length || typeof Path2D !== 'function') return null;
  var hit = _novP2D.get(k);
  if (hit && hit.c === Path2D && hit.r === paths) return hit.l;
  var l = [];
  for (var i = 0; i < paths.length; i++) if (paths[i]) l.push(new Path2D(paths[i]));
  _novP2D.set(k, { c: Path2D, r: paths, l: l });
  return l;
}
