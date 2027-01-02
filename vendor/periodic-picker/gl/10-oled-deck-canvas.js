function drawRoundRectPath(ctx, x, y, w, h, r) {
  var rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function truncateText(ctx, text, maxW) {
  var str = String(text || '');
  if (!str || ctx.measureText(str).width <= maxW) return str;
  var lo = 0, hi = str.length;
  while (lo < hi) {
    var mid = Math.ceil((lo + hi) * 0.5);
    if (ctx.measureText(str.slice(0, mid) + '…').width <= maxW) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return str.slice(0, Math.max(1, lo)) + '…';
}

/**
 * 计算 OLED 1600x480 屏幕内右下舒展分段胶囊触控栏的共享几何布局（内置无外部模块时兜底）
 */
function computeScreenEffortCapsules(deckInfo, effortPressArr, effortHoverArr) {
  var info = deckInfo;
  var levels = info && info.isAvailable !== false && Array.isArray(info.levels) ? info.levels : [];
  if (!levels.length) return { track: null, items: [] };

  var n = Math.min(levels.length, 6);
  var trackX = 560;
  var trackW = 960;
  var trackH = 106;
  var trackY = 294;
  var trackPad = 8;
  var pillGap = 10;
  var pillH = trackH - trackPad * 2;
  var pillW = Math.floor((trackW - trackPad * 2 - pillGap * (n - 1)) / n);

  var items = [];
  var spanX = DECK_X_MAX - DECK_X_MIN;
  var spanZ = DECK_Z_MAX - DECK_Z_MIN;

  for (var i = 0; i < n; i++) {
    var lv = levels[i];
    var px = trackX + trackPad + i * (pillW + pillGap);
    var py = trackY + trackPad;
    var u0 = clamp((px - 3) / OLED_DESIGN_WIDTH, 0, 1);
    var u1 = clamp((px + pillW + 3) / OLED_DESIGN_WIDTH, 0, 1);
    var v0 = clamp((py - 4) / OLED_DESIGN_HEIGHT, 0, 1);
    var v1 = clamp((py + pillH + 4) / OLED_DESIGN_HEIGHT, 0, 1);
    var effStr = String(lv.effort || '');
    var isHov = Boolean(info && info.hoveredEffort === effStr);
    var isPrs = Boolean(info && info.pressedEffort === effStr);
    items.push({
      index: i,
      effort: effStr,
      label: String(lv.label || lv.effort || ''),
      active: Boolean(lv.active),
      px: px,
      py: py,
      pw: pillW,
      ph: pillH,
      u0: u0,
      v0: v0,
      u1: u1,
      v1: v1,
      x0: DECK_X_MIN + u0 * spanX,
      x1: DECK_X_MIN + u1 * spanX,
      z0: DECK_Z_MIN + v0 * spanZ,
      z1: DECK_Z_MIN + v1 * spanZ,
      press: Math.max(isPrs ? 1.0 : 0.0, effortPressArr ? effortPressArr[i] || 0 : 0),
      hover: Math.max(isHov ? 1.0 : 0.0, effortHoverArr ? effortHoverArr[i] || 0 : 0),
    });
  }

  return {
    track: { x: trackX, y: trackY, w: trackW, h: trackH },
    items: items,
  };
}

/**
 * V9 内置 1600x480 昼夜双生兜底屏幕渲染器（无外部 oled-cyber-screen.js 时启用）：
 * - 左区开启半透光学透景视窗（透出 SCREEN_FS 逐像素丝绸焦散光翼）+ 雕塑感巨幅元素主符号
 * - 右下采用一体内嵌磨砂石英凹槽 + 微凸高光玻璃滑块
 */
function renderOledDeckCanvas(surf, deckInfo, palette, accentHex, isMono, _grainAssets, capsuleLayout) {
  if (!surf) return;
  var ctx = surf.ctx;
  var physW = surf.canvas.width || OLED_WIDTH;
  var physH = surf.canvas.height || OLED_HEIGHT;
  var W = OLED_DESIGN_WIDTH;
  var H = OLED_DESIGN_HEIGHT;
  ctx.save();
  if (physW !== W || physH !== H) {
    ctx.scale(physW / W, physH / H);
  }
  var isLight = Boolean(palette && palette.isLight);
  var isAlabaster = palette && palette.id === 'alabaster-light';
  var isWarmDark = palette && palette.id === 'warm-dark';
  var sansStack = '"Inter", "SF Pro Display", "Helvetica Neue", "Segoe UI", system-ui, sans-serif';
  var monoStack = '"JetBrains Mono", "SF Mono", "Cascadia Code", Consolas, monospace';

  var info = deckInfo || {
    z: 6,
    numLabel: '6',
    groupCode: 'G14',
    symbol: 'C',
    mass: '12.011',
    title: 'Gemini 4 Carbon',
    subtitle: 'Balanced flagship element model',
    chemLabel: '6 C · Carbon',
    sessionBanner: null,
    isAvailable: true,
    unreleasedText: 'Unreleased · Locked Stealth Keycap',
    effortTitle: 'Thinking Level',
    levels: [],
  };

  var bgHex = isLight
    ? (isAlabaster ? '#F8F6F2' : '#F4F8FD')
    : (isWarmDark ? '#060505' : '#04060B');
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, W, H);

  var accentRgb = hexToRgb01(accentHex);
  if (isMono) {
    accentRgb = isLight ? [0.20, 0.24, 0.32] : [0.84, 0.87, 0.92];
  }
  var brightAccent = isLight ? shadeRgb(accentRgb, 0.88, 0.0) : shadeRgb(accentRgb, 1.20, 0.10);

  /* 纯 2D 无外部模块兜底时的深/浅流体微雾晕 */
  if (info.isAvailable) {
    var mist = ctx.createRadialGradient(256, 240, 16, 280, 240, 380);
    mist.addColorStop(0, rgb01ToCss(accentRgb, isLight ? 0.12 : 0.16));
    mist.addColorStop(1, rgb01ToCss(accentRgb, 0.0));
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, 720, H);
  }

  var fgPrimary = isLight ? '#0F172A' : '#F8FAFC';
  var fgSub = isLight ? '#334155' : '#94A3B8';
  var fgMuted = isLight ? '#64748B' : '#64748B';

  /* 1. 左区黄金焦点（cx = 246, cy = 244）：大留白雕塑感巨幅元素排版图腾 */
  var rawNum = String(info.numLabel !== undefined && info.numLabel !== '' ? info.numLabel : info.z || '6').trim();
  var padNum = rawNum.length === 1 ? '0' + rawNum : rawNum;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '600 20px ' + monoStack;
  ctx.fillStyle = info.isAvailable ? rgb01ToCss(brightAccent, 0.86) : fgMuted;
  ctx.fillText(padNum, 152, 132);

  var symStr = String(info.symbol || 'C');
  var symPx = symStr.length >= 3 ? 92 : symStr.length === 2 ? 122 : 146;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 ' + symPx + 'px ' + sansStack;
  ctx.fillStyle = isLight ? fgPrimary : 'rgba(248, 250, 252, 0.94)';
  ctx.fillText(symStr, 246, 250);

  /* 2. 右区（x: 556..1504）：Editorial 呼吸感标题与电子排布微标 */
  var mainX = 556;
  var rightEdge = 1504;
  var contentMaxW = rightEdge - mainX;

  var rawMass = String(info.mass || '12.011').trim();
  var massStr = /u$/i.test(rawMass) ? rawMass : rawMass + ' u';
  var eConfig = formatElectronConfiguration(info.z, info.numLabel);
  var opticPrefix = isLight ? 'DAYLIGHT PRISM' : 'NIGHT OPTICS';
  var eyebrow = opticPrefix + ' · #' + padNum + ' ' + String(info.chemLabel || symStr).toUpperCase() + ' · ' + massStr + ' · ' + eConfig;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '600 18px ' + monoStack;
  ctx.fillStyle = info.isAvailable ? fgMuted : fgMuted;
  ctx.fillText(truncateText(ctx, eyebrow, info.sessionBanner ? contentMaxW - 320 : contentMaxW), mainX, 64);

  if (info.sessionBanner) {
    ctx.font = '600 18px ' + sansStack;
    var bannerStr = truncateText(ctx, info.sessionBanner, 280);
    var bPillW = Math.min(308, ctx.measureText(bannerStr).width + 30);
    var bPillX = rightEdge - bPillW;
    drawRoundRectPath(ctx, bPillX, 46, bPillW, 36, 12);
    ctx.fillStyle = isLight ? 'rgba(217, 119, 6, 0.12)' : 'rgba(234, 168, 58, 0.15)';
    ctx.fill();
    ctx.fillStyle = isLight ? '#B45309' : '#FDE098';
    ctx.textAlign = 'center';
    ctx.fillText(bannerStr, bPillX + bPillW * 0.5, 64);
  }

  var mainTitle = String(info.title || info.symbol || '');
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = fgPrimary;
  ctx.font = '700 ' + (mainTitle.length > 26 ? '50px ' : '62px ') + sansStack;
  ctx.fillText(truncateText(ctx, mainTitle, contentMaxW), mainX, 102);

  var subText = info.isAvailable
    ? String(info.subtitle || '')
    : String(info.unreleasedText || info.subtitle || '');
  ctx.fillStyle = fgSub;
  ctx.font = '500 24px ' + sansStack;
  ctx.fillText(truncateText(ctx, subText, contentMaxW), mainX, 188);

  /* 3. 一体内嵌磨砂石英凹槽 + 微凸高光光学玻璃块（x: 556..1504, y: 296..388） */
  var caps = capsuleLayout || computeScreenEffortCapsules(info, null, null);
  if (caps.track && caps.items.length > 0) {
    var trX = 556, trY = 296, trW = 948, trH = 92, trR = 20;
    drawRoundRectPath(ctx, trX, trY, trW, trH, trR);
    ctx.fillStyle = '#0C1018';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.stroke();

    for (var ci = 0; ci < caps.items.length; ci++) {
      var item = caps.items[ci];
      var shrink = clamp(item.press, 0, 1) * 2.5;
      var bx = item.px + shrink;
      var by = trY + 6 + shrink * 0.6;
      var bw = item.pw - shrink * 2.0;
      var bh = trH - 12 - shrink * 1.2;
      var cxPill = bx + bw * 0.5;
      var cyPill = by + bh * 0.5;

      if (item.active) {
        var blockRgb = mixRgb([0.102, 0.125, 0.173], accentRgb, 0.20);
        drawRoundRectPath(ctx, bx, by, bw, bh, 15);
        ctx.fillStyle = rgb01ToCss(blockRgb, 0.95);
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
        ctx.stroke();

        ctx.fillStyle = rgb01ToCss(brightAccent, 1.0);
        ctx.beginPath();
        ctx.arc(cxPill - ctx.measureText(item.label).width * 0.5 - 14, cyPill + 1, 3.8, 0, TWO_PI);
        ctx.fill();

        ctx.fillStyle = '#F8FAFC';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '600 24px ' + sansStack;
        ctx.fillText(item.label, cxPill + 4, cyPill + 1);
      } else {
        ctx.fillStyle = item.hover > 0.2 ? fgPrimary : fgMuted;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '500 24px ' + sansStack;
        ctx.fillText(item.label, cxPill, cyPill + 1);
      }
    }
  } else {
    drawRoundRectPath(ctx, mainX, 296, contentMaxW, 92, 20);
    ctx.fillStyle = 'rgba(12, 16, 24, 0.82)';
    ctx.fill();
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.stroke();

    var effTitleStr = String(info.effortTitle || 'Thinking Level');
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '500 22px ' + sansStack;
    ctx.fillStyle = fgMuted;
    ctx.fillText(
      info.isAvailable
        ? effTitleStr + ' · Direct Profile'
        : effTitleStr + ' · Locked Stealth Keycap',
      mainX + 32,
      342
    );
  }
  ctx.restore();
}
