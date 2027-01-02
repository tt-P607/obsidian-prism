/* ============================================================================
 * 6. 2x HiDPI 纹理生成器：
 *    - 2048x2048 图集：4 颗主角键 700 Bold 大字 + NOVELTY_ICONS 徽标 vs 86 颗静默键 500 字重微雕暗刻
 *    - 1600x480 昼夜自适应屏幕内置兜底（支持 palette.isLight 雾白/白玉底深炭黑字）
 * ============================================================================ */
var ATLAS_COLS = 10;
var ATLAS_ROWS = 9;
/* 1024x1024 物理键帽字模图集（单键 102x102 px ≈ 2.7× 超采，逻辑 2048 坐标系等比缩放；热开上传与 Mipmap 耗时直降 75%） */
var ATLAS_DESIGN_SIZE = 2048;
var ATLAS_SIZE = 1024;
var ATLAS_SCALE = ATLAS_SIZE / ATLAS_DESIGN_SIZE;

function createOffscreenCanvas(doc, w, h) {
  if (doc && typeof doc.createElement === 'function') {
    try {
      var c = doc.createElement('canvas');
      if (c && typeof c.getContext === 'function') {
        c.width = w;
        c.height = h;
        var ctx = c.getContext('2d');
        if (ctx) return { canvas: c, ctx: ctx };
      }
    } catch (_e) {
      /* Node VM 沙盒无真实 Canvas 时静默回退 */
    }
  }
  return null;
}

/**
 * 在无 Path2D 或未注入 NOVELTY_ICONS 时，为 4 颗主角元素（1H / 6C / 10Ne / 18Ar）绘制几何微雕副刻兜底
 */
function drawFallbackNoveltyGlyph(ctx, z, cx, cy, r) {
  ctx.save();
  ctx.translate(cx, cy);
  /* R+G 双通道 (#FFFF00) 独立标识右上角元素专色微标，与主字 (#FF0000) 100% 无损分离 */
  ctx.strokeStyle = '#FFFF00';
  ctx.fillStyle = '#FFFF00';
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (z === 1) {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, TWO_PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.24, 0, TWO_PI);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.55, -r * 0.55, r * 0.19, 0, TWO_PI);
    ctx.fill();
  } else if (z === 2) {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, TWO_PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.24, 0, TWO_PI);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.56, -r * 0.56, r * 0.18, 0, TWO_PI);
    ctx.arc(-r * 0.56, r * 0.56, r * 0.18, 0, TWO_PI);
    ctx.fill();
  } else if (z === 6) {
    ctx.beginPath();
    for (var k = 0; k < 6; k++) {
      var a = (k / 6) * TWO_PI - Math.PI * 0.5;
      var px = Math.cos(a) * r * 0.84;
      var py = Math.sin(a) * r * 0.84;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.26, 0, TWO_PI);
    ctx.fill();
  } else if (z === 10) {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.82, 0, TWO_PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.42, 0, TWO_PI);
    ctx.stroke();
  } else if (z === 18) {
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.90);
    ctx.lineTo(r * 0.82, 0);
    ctx.lineTo(0, r * 0.90);
    ctx.lineTo(-r * 0.82, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.24, 0, TWO_PI);
    ctx.fill();
  }
  ctx.restore();
}

var _legendAtlasCache = new Map();
var MAX_LEGEND_ATLAS_CACHE = 4;

function computeLegendAtlasCacheKey(slots, noveltyMap, themeKey) {
  var sLen = Array.isArray(slots) ? Math.min(slots.length, 90) : 0;
  var slotParts = [String(sLen)];
  for (var i = 0; i < sLen; i++) {
    var sl = slots[i];
    slotParts.push((sl && sl.z !== undefined ? sl.z : '') + ':' + (sl && sl.symbol ? sl.symbol : ''));
  }
  var novParts = [];
  if (noveltyMap) {
    var novKeys = ['1', '2', '6', '10', '18'];
    for (var ni = 0; ni < novKeys.length; ni++) {
      var nk = novKeys[ni];
      var ne = noveltyMap[nk];
      novParts.push(ne && Array.isArray(ne.paths) ? String(ne.paths.length) : '0');
    }
  }
  return (themeKey ? String(themeKey) : 'shared') + '|' + novParts.join(',') + '|' + slotParts.join(',');
}

function computeAuxListSigQuick(auxList) {
  var list = Array.isArray(auxList) ? auxList : DEFAULT_AUX_MODELS;
  var parts = [];
  for (var k = 0; k < AUX_SLOT_COUNT; k++) {
    var s = list[k] || DEFAULT_AUX_MODELS[k];
    parts.push(
      (s ? s.id : '') + ':' + (s ? s.shortLabel : '') + ':' + (s ? s.subLabel : '') + ':' + (s ? s.badgeCode : '') + ':' + (s && s.available ? 1 : 0)
    );
  }
  return parts.join('|');
}

function evictLegendAtlasCache(targetDoc) {
  var evicted = 0;
  _legendAtlasCache.forEach(function (entry, key) {
    if (targetDoc && entry && entry.doc !== targetDoc) return;
    evicted++;
    if (entry && entry.surf && entry.surf.canvas) {
      try {
        entry.surf.canvas.width = 0;
        entry.surf.canvas.height = 0;
      } catch (_evErr) {}
      entry.surf.ctx = null;
      entry.surf.canvas = null;
    }
    _legendAtlasCache.delete(key);
  });
  if (!targetDoc) {
    _cachedChassisMeshMap.clear();
  }
  return evicted;
}

/**
 * V9 图集烘焙（2048x2048，R/G 通道分离驱动“高对比主字 + 元素色右上微标”）：
 * - 4 颗核心可用键（1H / 6C / 10Ne / 18Ar）：
 *   大号 700 Bold 符号 + 左上 600 序数写入 R=1.0, G=0.0；右上 NOVELTY_ICONS 矢量微标写入 R=1.0, G=1.0 (#FFFF00)
 * - 86 颗静默底座盲键：
 *   字号缩小 ~20%、字重 500 Medium 极低对比度丝绒微雕暗刻（R 通道 0.22 + B 通道抗锯齿微雕轮廓）
 * - 模块级按主题/槽位签名复用缓存：同主题二次 open() 0ms 复用，支持 evictLegendAtlasCache() 清理释放
 */
function renderLegendAtlasCanvas(doc, slots, grainAssets, optAuxModels, optThemeKey) {
  var pkg = resolveGrainPackage(moduleRoot);
  var noveltyMap = (grainAssets && grainAssets.noveltyIcons) || (pkg && pkg.NOVELTY_ICONS) || null;
  var cacheKey = computeLegendAtlasCacheKey(slots, noveltyMap, optThemeKey);
  var targetAuxList = Array.isArray(optAuxModels) ? optAuxModels : DEFAULT_AUX_MODELS;
  var targetAuxSig = computeAuxListSigQuick(targetAuxList);

  var cached = _legendAtlasCache.get(cacheKey);
  if (
    cached &&
    cached.doc === doc &&
    cached.surf &&
    cached.surf.canvas &&
    cached.surf.ctx &&
    cached.surf.canvas.width === ATLAS_SIZE &&
    cached.surf.canvas.height === ATLAS_SIZE
  ) {
    _legendAtlasCache.delete(cacheKey);
    _legendAtlasCache.set(cacheKey, cached);
    if (cached.auxSig !== targetAuxSig) {
      renderAuxAtlasCellsToContext(cached.surf.ctx, targetAuxList, false);
      cached.auxSig = targetAuxSig;
    }
    return cached.surf;
  }

  var surf = createOffscreenCanvas(doc, ATLAS_SIZE, ATLAS_SIZE);
  if (!surf) return null;
  var ctx = surf.ctx;
  var cellW = ATLAS_DESIGN_SIZE / ATLAS_COLS;
  var cellH = (ATLAS_DESIGN_SIZE * 0.90) / ATLAS_ROWS;
  var hasPath2D = typeof Path2D === 'function';

  ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
  ctx.save();
  if (ATLAS_SCALE !== 1) {
    ctx.scale(ATLAS_SCALE, ATLAS_SCALE);
  }
  var sansStack = '"Inter", "SF Pro Display", "Helvetica Neue", "Segoe UI", system-ui, sans-serif';

  var stealthDraws = [];
  var curFont = '';

  for (var i = 0; i < slots.length && i < 90; i++) {
    var slot = slots[i];
    var col = i % ATLAS_COLS;
    var row = Math.floor(i / ATLAS_COLS);
    var x0 = col * cellW;
    var y0 = row * cellH;
    var zNum = Number(slot.z) || 0;
    var isCoreHero = zNum === 1 || zNum === 2 || zNum === 6 || zNum === 10 || zNum === 18;
    var numStr = String(slot.numLabel !== undefined && slot.numLabel !== '' ? slot.numLabel : slot.z || '').trim();
    var isRange = numStr.length > 3;
    var sym = String(slot.symbol || '');

    if (isCoreHero) {
      /* 主角键：左上 600 SemiBold 序数 + 居中 700 Bold 醒目大字 (#FF0000) + 右上 NOVELTY_ICONS 精致徽标 (#FFFF00) */
      var heroNumPx = isRange ? 27 : numStr.length === 3 ? 32 : 37;
      ctx.fillStyle = '#FF0000';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      var heroNumFont = '600 ' + heroNumPx + 'px ' + sansStack;
      if (curFont !== heroNumFont) { ctx.font = heroNumFont; curFont = heroNumFont; }
      ctx.fillText(numStr, x0 + 25, y0 + 20);

      var heroSymPx = sym.length >= 3 ? 64 : sym.length === 2 ? 88 : 96;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      var heroSymFont = '700 ' + heroSymPx + 'px ' + sansStack;
      if (curFont !== heroSymFont) { ctx.font = heroSymFont; curFont = heroSymFont; }
      ctx.fillText(sym, x0 + cellW * 0.50, y0 + cellH * 0.62);

      var noveltyEntry = noveltyMap ? (noveltyMap[zNum] || noveltyMap[String(zNum)]) : null;
      if (noveltyEntry && Array.isArray(noveltyEntry.paths) && noveltyEntry.paths.length > 0 && hasPath2D) {
        var iconBox = 40;
        var iconX = x0 + cellW - 22 - iconBox;
        var iconY = y0 + 17;
        var vb = Number(noveltyEntry.viewBox) || 2048;
        var sc = iconBox / vb;
        try {
          var compiledNovelty = getCompiledNoveltyPath2Ds(String(zNum), noveltyEntry.paths) || [];
          if (compiledNovelty.length > 0) {
            ctx.save();
            ctx.translate(iconX, iconY);
            ctx.scale(sc, sc);
            ctx.fillStyle = '#FFFF00';
            ctx.strokeStyle = '#FFFF00';
            ctx.lineWidth = vb * 0.005;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            for (var ci0 = 0; ci0 < compiledNovelty.length; ci0++) {
              ctx.fill(compiledNovelty[ci0]);
              ctx.stroke(compiledNovelty[ci0]);
            }
            ctx.restore();
          }
        } catch (_novErr) {
          drawFallbackNoveltyGlyph(ctx, zNum, x0 + cellW - 40, y0 + 36, 17);
        }
      } else {
        drawFallbackNoveltyGlyph(ctx, zNum, x0 + cellW - 40, y0 + 36, 17);
      }
    } else {
      /* 收集 86 颗静默盲键，批处理合并 Canvas 状态切换 */
      var stealthNumPx = isRange ? 21 : numStr.length === 3 ? 25 : 29;
      var stealthSymPx = sym.length >= 3 ? 51 : sym.length === 2 ? 70 : 76;
      stealthDraws.push({
        numStr: numStr,
        sym: sym,
        nx: x0 + 28,
        ny: y0 + 24,
        sx: x0 + cellW * 0.50,
        sy: y0 + cellH * 0.61,
        numFont: '500 ' + stealthNumPx + 'px ' + sansStack,
        symFont: '500 ' + stealthSymPx + 'px ' + sansStack,
      });
    }
  }

  if (stealthDraws.length > 0) {
    ctx.save();
    for (var pass = 0; pass < 2; pass++) {
      if (pass === 0) {
        ctx.fillStyle = 'rgba(255, 0, 0, 0.22)';
      } else {
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = '#0000FF';
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      for (var si1 = 0; si1 < stealthDraws.length; si1++) {
        var sd1 = stealthDraws[si1];
        if (curFont !== sd1.numFont) { ctx.font = sd1.numFont; curFont = sd1.numFont; }
        ctx.fillText(sd1.numStr, sd1.nx, sd1.ny);
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (var si2 = 0; si2 < stealthDraws.length; si2++) {
        var sd2 = stealthDraws[si2];
        if (curFont !== sd2.symFont) { ctx.font = sd2.symFont; curFont = sd2.symFont; }
        ctx.fillText(sd2.sym, sd2.sx, sd2.sy);
      }
    }
    ctx.restore();
  }

  ctx.restore();

  /* 初始化同步烘焙底部富余第 9 行（物理 y ∈ [922, 1024], v ∈ [0.9004, 1.00]）的 6 槽副盘键帽印字与定制棱镜符号 */
  renderAuxAtlasCellsToContext(ctx, targetAuxList, false);

  surf.sharedCached = true;
  if (_legendAtlasCache.size >= MAX_LEGEND_ATLAS_CACHE) {
    var oldAtlasKey = _legendAtlasCache.keys().next().value;
    var oldAtlasEnt = _legendAtlasCache.get(oldAtlasKey);
    if (oldAtlasEnt && oldAtlasEnt.surf && oldAtlasEnt.surf.canvas) {
      try {
        oldAtlasEnt.surf.canvas.width = 0;
        oldAtlasEnt.surf.canvas.height = 0;
      } catch (_oldAtlasErr) {}
      oldAtlasEnt.surf.ctx = null;
      oldAtlasEnt.surf.canvas = null;
    }
    _legendAtlasCache.delete(oldAtlasKey);
  }
  _legendAtlasCache.set(cacheKey, {
    doc: doc,
    surf: surf,
    auxSig: targetAuxSig,
  });

  return surf;
}

var AUX_ATLAS_DESIGN_Y0 = 1844;
var AUX_ATLAS_DESIGN_H = ATLAS_DESIGN_SIZE - AUX_ATLAS_DESIGN_Y0; /* 204 逻辑 px */
var AUX_ATLAS_Y0 = Math.round(AUX_ATLAS_DESIGN_Y0 * ATLAS_SCALE); /* 922 物理 px */
var AUX_ATLAS_H = ATLAS_SIZE - AUX_ATLAS_Y0; /* 102 物理 px */

/**
 * 为右侧 2×3 副盘非元素模型绘制高辨识度定制右上几何棱镜微标（写入 #FFFF00 R+G 双通道）：
 * - #0 Orchestrator：紫金双核交织轨道环 + 八面体双金字塔中心棱镜核
 * - Flash：超导高速折光流光梭
 * - Claude (Opus / Sonnet)：八芒日冕多面几何晶体
 * - GPT：六边全息拓扑矩阵核
 */
function drawAuxNoveltyGlyph(ctx, idStr, slotIdx, cx, cy, r) {
  var lowId = String(idStr || '').toLowerCase();
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = '#FFFF00';
  ctx.fillStyle = '#FFFF00';
  ctx.lineWidth = 3.1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (slotIdx === 0 || lowId.indexOf('orch') >= 0) {
    /* 双核交叉椭圆星轨 + 中央高定八面棱镜钻核 */
    if (typeof ctx.ellipse === 'function') {
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.96, r * 0.42, Math.PI * 0.25, 0, TWO_PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.96, r * 0.42, -Math.PI * 0.25, 0, TWO_PI);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.80, 0, TWO_PI);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.46);
    ctx.lineTo(r * 0.40, 0);
    ctx.lineTo(0, r * 0.46);
    ctx.lineTo(-r * 0.40, 0);
    ctx.closePath();
    ctx.fill();
  } else if (lowId.indexOf('flash') >= 0 || lowId.indexOf('fast') >= 0) {
    ctx.beginPath();
    ctx.moveTo(r * 0.18, -r * 0.92);
    ctx.lineTo(-r * 0.52, r * 0.06);
    ctx.lineTo(r * 0.06, r * 0.06);
    ctx.lineTo(-r * 0.18, r * 0.92);
    ctx.lineTo(r * 0.56, -r * 0.08);
    ctx.lineTo(-r * 0.04, -r * 0.08);
    ctx.closePath();
    ctx.fill();
  } else if (lowId.indexOf('claude') >= 0 || lowId.indexOf('opus') >= 0 || lowId.indexOf('sonnet') >= 0) {
    for (var sp = 0; sp < 4; sp++) {
      var ang = (sp / 4) * Math.PI;
      var ca = Math.cos(ang) * r * 0.86;
      var sa = Math.sin(ang) * r * 0.86;
      ctx.beginPath();
      ctx.moveTo(-ca, -sa);
      ctx.lineTo(ca, sa);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.30, 0, TWO_PI);
    ctx.fill();
  } else if (lowId.indexOf('gpt') >= 0 || lowId.indexOf('oss') >= 0 || lowId.indexOf('o3') >= 0 || lowId.indexOf('o4') >= 0) {
    ctx.beginPath();
    for (var h = 0; h < 6; h++) {
      var ha = (h / 6) * TWO_PI - Math.PI * 0.5;
      var hx = Math.cos(ha) * r * 0.84;
      var hy = Math.sin(ha) * r * 0.84;
      if (h === 0) ctx.moveTo(hx, hy);
      else ctx.lineTo(hx, hy);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.28, 0, TWO_PI);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.85);
    ctx.lineTo(r * 0.85, 0);
    ctx.lineTo(0, r * 0.85);
    ctx.lineTo(-r * 0.85, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.24, 0, TWO_PI);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 将 6 个副盘模型槽位渲染至全图集第 9 行（物理 y = AUX_ATLAS_Y0）或独立 1024×102 局部刷新条带画布（localStrip = true => y0 = 0）
 */
function renderAuxAtlasCellsToContext(ctx, auxList, localStripFlag) {
  if (!ctx) return;
  var cellW = ATLAS_DESIGN_SIZE / ATLAS_COLS;
  var cellH = AUX_ATLAS_DESIGN_H;
  var yBase = localStripFlag ? 0 : AUX_ATLAS_DESIGN_Y0;
  var physYBase = localStripFlag ? 0 : AUX_ATLAS_Y0;
  var sansStack = '"Inter", "SF Pro Display", "Helvetica Neue", "Segoe UI", system-ui, sans-serif';
  var monoStack = '"JetBrains Mono", "SF Mono", Consolas, monospace';

  ctx.clearRect(0, physYBase, ATLAS_SIZE, AUX_ATLAS_H);
  ctx.save();
  if (ATLAS_SCALE !== 1) {
    ctx.scale(ATLAS_SCALE, ATLAS_SCALE);
  }

  var list = Array.isArray(auxList) ? auxList : DEFAULT_AUX_MODELS;
  for (var k = 0; k < AUX_SLOT_COUNT; k++) {
    var slot = list[k] || DEFAULT_AUX_MODELS[k];
    var x0 = k * cellW;
    var y0 = yBase;
    var isAvail = Boolean(slot && slot.available);
    var shortLbl = String((slot && slot.shortLabel) || '').trim();
    var subLbl = String((slot && slot.subLabel) || '').trim();
    var badgeStr = String((slot && slot.badgeCode) || ('0' + (k + 1))).trim();
    var hasModelGlyph = Boolean(
      shortLbl &&
      shortLbl !== '—' &&
      !/^blind(?:-\d+)?$/i.test(String((slot && slot.id) || ''))
    );

    if (isAvail || hasModelGlyph) {
      /* V13.1 极简去噪工业排版：移除 2-3px 模糊微小子标，清爽 SemiBold 字重与舒展字距避免 mipmap 粘连，确保 ORCH/Flash/Opus/Sonnet/GPT 100% 锐利完整居中 */
      ctx.save();
      ctx.fillStyle = '#FF0000';
      var rawMainTxt = shortLbl || 'Aux';
      var mainTxt = (k === 0 && /^orch$/i.test(rawMainTxt)) ? 'ORCH' : rawMainTxt;
      var isAllCaps = mainTxt === mainTxt.toUpperCase() && /[A-Z]/.test(mainTxt);
      var auxWeight = isAllCaps ? '700 ' : '600 ';
      var mainPx = mainTxt.length <= 3
        ? 64
        : mainTxt.length <= 4
          ? (isAllCaps ? 50 : 54)
          : mainTxt.length <= 5
            ? 48
            : 43;
      var maxLabelW = cellW - 22;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if ('letterSpacing' in ctx) {
        ctx.letterSpacing = mainTxt.length >= 5 ? '1.6px' : '2.2px';
      }
      ctx.font = auxWeight + mainPx + 'px ' + sansStack;
      var measuredW = ctx.measureText(mainTxt).width;
      if (measuredW > maxLabelW && measuredW > 1) {
        mainPx = Math.max(28, Math.floor(mainPx * (maxLabelW / measuredW)));
        ctx.font = auxWeight + mainPx + 'px ' + sansStack;
      }
      ctx.fillText(truncateText(ctx, mainTxt, maxLabelW + 6), x0 + cellW * 0.50, y0 + cellH * 0.60);
      ctx.restore();
    } else {
      /* 空槽 available: false -> 精致暗刻金属盲键（R=0.22 + B=1.0 微雕几何菱形纹，零杂乱文字） */
      ctx.save();
      var cxB = x0 + cellW * 0.50;
      var cyB = y0 + cellH * 0.54;
      var rB = 18;
      ctx.strokeStyle = 'rgba(255, 0, 0, 0.24)';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(cxB, cyB - rB);
      ctx.lineTo(cxB + rB, cyB);
      ctx.lineTo(cxB, cyB + rB);
      ctx.lineTo(cxB - rB, cyB);
      ctx.closePath();
      ctx.stroke();

      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = '#0000FF';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(cxB, cyB - rB);
      ctx.lineTo(cxB + rB, cyB);
      ctx.lineTo(cxB, cyB + rB);
      ctx.lineTo(cxB - rB, cyB);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();
}
