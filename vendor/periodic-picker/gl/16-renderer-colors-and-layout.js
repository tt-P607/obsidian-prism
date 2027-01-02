/* ============================================================================
 * 9. 主题色散推导、三维轨迹球旋转、反重力陀螺仪抗倾与物理弹簧步进
 * ============================================================================ */
function getPalette() {
  var tp = state.themeProfile || {};
  var id = tp.id && THEME_PALETTES[tp.id]
    ? tp.id
    : tp.isLight
      ? 'crystal-light'
      : 'obsidian-dark';
  var base = THEME_PALETTES[id];
  return Object.assign({ id: id, isLight: Boolean(tp.isLight) }, base);
}

function resolveRimToneKey(palette) {
  var tp = state.themeProfile || {};
  if (tp.isMono || tp.rimTone === 'mono') return 'mono';
  var raw = typeof tp.rimTone === 'string' ? tp.rimTone.trim().toLowerCase() : '';
  if (raw && RIM_TONE_TO_INDEX[raw] !== undefined) return raw;
  return (palette && palette.defaultRimTone) || 'default';
}

function resolveRimToneIndex(palette) {
  var key = resolveRimToneKey(palette);
  return RIM_TONE_TO_INDEX[key] !== undefined ? RIM_TONE_TO_INDEX[key] : 0;
}

function isSlotAvailable(z) {
  var av = state.availableByZ;
  if (!av) return false;
  if (typeof av.has === 'function') return av.has(z);
  if (typeof av === 'object') return Boolean(av[z]);
  return false;
}

function resolveSlotHeroChroma(slotIndex, zVal, rawZ) {
  if (isSlotConfirmSlamming(zVal, rawZ)) return 1.0;
  var isSel = state.selectedZ === zVal || state.selectedZ === rawZ;
  if (state.reducedMotion) return isSel ? 1.0 : 0.0;
  var liftVal = slotIndex >= 0 && slotIndex < slotCount ? keyLiftCur[slotIndex] : (isSel ? 1.0 : 0.0);
  return clamp(liftVal, 0.0, 1.0);
}

/**
 * V14 半透磨砂琉璃宝石键帽（4 颗可选元素键）× 浮空清透光学玻璃帽 × GMK 盲键色阶解析：
 * - 3 颗未选中可选元素键 (heroChromaT = 0.0)：直接呈现各自官方光谱的半透磨砂琉璃/海玻璃色（1H 天青玉 / 6C 钴蓝晶 / 10Ne 珊瑚橙 / 18Ar 靛紫晶）；
 * - 当前唯一选中的浮空键 (heroChromaT > 0.0)：丝滑过渡为清透烟熏（Dark）或冰透（Light）磨砂光学玻璃帽，透出正下方双色水晶轴柱折射光！
 */
function resolveKeyColors(slot, palette, isAvail, heroChromaOpt) {
  var tp = state.themeProfile || {};
  if (isAvail) {
    var chromaT = heroChromaOpt === undefined ? 1.0 : clamp(Number(heroChromaOpt) || 0.0, 0.0, 1.0);
    if (tp.isMono) {
      var monoRestCapHex = palette.availRestCap || (palette.isLight ? '#191E28' : '#EEF2F8');
      var monoRestLegHex = palette.availRestLegend || (palette.isLight ? '#F8FAFC' : '#0F141D');
      var monoRestCap = hexToRgb01(monoRestCapHex);
      var monoRestLeg = hexToRgb01(monoRestLegHex);
      var monoHeroCap = palette.isLight ? [0.945, 0.957, 0.976] : [0.118, 0.137, 0.176];
      var monoHeroLeg = palette.isLight ? [0.075, 0.094, 0.133] : [0.973, 0.980, 0.992];
      var mCap = mixRgb(monoRestCap, monoHeroCap, chromaT);
      var mLeg = mixRgb(monoRestLeg, monoHeroLeg, chromaT);
      return {
        capRgb: mCap,
        legendRgb: mLeg,
        cap: rgb01ToCss(mCap),
        legend: rgb01ToCss(mLeg),
        stem: palette.isLight ? '#334155' : '#CBD5E1',
        stemTop: palette.isLight ? '#64748B' : '#F1F5F9',
        led: palette.isLight ? '#94A3B8' : '#E2E8F0',
      };
    }

    var art = ARTISAN_BY_Z[slot.z] || GROUP_ARTISAN_FALLBACK[slot.group] || ARTISAN_BY_Z[6];
    var restCapHex = palette.isLight
      ? (art.restLightCap || palette.availRestCap || '#DBEAFE')
      : (art.restDarkCap || art.cap);
    var restLegHex = palette.isLight
      ? (art.restLightLegend || palette.availRestLegend || '#0F172A')
      : (art.restDarkLegend || art.legend || '#FAFCFF');
    var heroCapHex = palette.isLight ? (art.lightHeroCap || restCapHex) : art.cap;
    var heroLegHex = palette.isLight ? (art.lightHeroLegend || restLegHex) : art.legend;
    var stemTopHex = art.stemTop || art.led;

    var restCapRgb = hexToRgb01(restCapHex);
    var restLegRgb = hexToRgb01(restLegHex);
    var heroCapRgb = hexToRgb01(heroCapHex);
    var heroLegRgb = hexToRgb01(heroLegHex);

    if (chromaT >= 0.999) {
      return {
        capRgb: heroCapRgb,
        legendRgb: heroLegRgb,
        cap: heroCapHex,
        legend: heroLegHex,
        stem: art.stem,
        stemTop: stemTopHex,
        led: art.led,
      };
    }
    if (chromaT <= 0.001) {
      return {
        capRgb: restCapRgb,
        legendRgb: restLegRgb,
        cap: restCapHex,
        legend: restLegHex,
        stem: art.stem,
        stemTop: stemTopHex,
        led: art.led,
      };
    }
    var curCapRgb = mixRgb(restCapRgb, heroCapRgb, chromaT);
    var curLegRgb = mixRgb(restLegRgb, heroLegRgb, chromaT);
    return {
      capRgb: curCapRgb,
      legendRgb: curLegRgb,
      cap: rgb01ToCss(curCapRgb),
      legend: rgb01ToCss(curLegRgb),
      stem: art.stem,
      stemTop: stemTopHex,
      led: art.led,
    };
  }

  var colNum = Number(slot && slot.col) || 0;
  var rowNum = Number(slot && slot.row) || 0;
  var isDBlock = colNum >= 3 && colNum <= 12 && rowNum >= 4 && rowNum <= 7;
  var sCapHex = isDBlock
    ? (palette.stealthAlphaCap || palette.stealthCap)
    : (palette.stealthModCap || palette.stealthCap);
  var sLegHex = isDBlock
    ? (palette.stealthAlphaLegend || palette.stealthLegend)
    : (palette.stealthModLegend || palette.stealthLegend);
  return {
    capRgb: hexToRgb01(sCapHex),
    legendRgb: hexToRgb01(sLegHex),
    cap: sCapHex,
    legend: sLegHex,
    stem: '#5C6676',
    led: '#5C6676',
  };
}

function resolveDeckEffortEnergy(di) {
  if (!di) return 0.68;
  if (di.dragEffortProgress !== undefined && di.dragEffortProgress !== null && Number.isFinite(Number(di.dragEffortProgress))) {
    return clamp(0.25 + 0.75 * clamp(Number(di.dragEffortProgress), 0.0, 1.0), 0.25, 1.0);
  }
  var tier = resolveEffortTier(di);
  var tierEnergies = [0.28, 0.54, 0.80, 1.0];
  return tierEnergies[tier] || 0.68;
}

/**
 * 从 state.deckInfo（activeEffort 或 levels 激活项阶梯/名称 'low'|'medium'|'high'|'extra'/'xhigh'）解析 effortTier (0..3，默认 1)
 */
function resolveEffortTier(di) {
  if (!di || typeof di !== 'object') return effortTierCur;
  if (
    (di.isAvailable === false || di.orchUnsupported || di.blindFlash) &&
    (!Array.isArray(di.levels) || di.levels.length === 0)
  ) {
    return effortTierCur;
  }
  var candKey = '';
  if (typeof di.activeEffort === 'string' && di.activeEffort.trim()) {
    candKey = di.activeEffort.trim().toLowerCase();
  }
  var levels = Array.isArray(di.levels) ? di.levels : [];
  var activeIdx = -1;
  for (var i = 0; i < levels.length; i++) {
    if (levels[i] && levels[i].active) {
      activeIdx = i;
      if (!candKey) {
        candKey = String(levels[i].effort || levels[i].label || '').trim().toLowerCase();
      }
      break;
    }
  }
  if (candKey) {
    if (candKey.indexOf('extra') >= 0 || candKey.indexOf('xhigh') >= 0 || candKey === 'max' || candKey === 'ultra') {
      return 3;
    }
    if (candKey.indexOf('low') >= 0 || candKey === 'minimal' || candKey === 'lite') {
      return 0;
    }
    if (candKey.indexOf('med') >= 0 || candKey === 'balanced' || candKey === 'normal') {
      return 1;
    }
    if (candKey.indexOf('high') >= 0) {
      return 2;
    }
  }
  if (activeIdx >= 0 && levels.length > 0) {
    if (levels.length === 1) return 1;
    if (levels.length === 2) return activeIdx === 0 ? 1 : 2;
    if (levels.length === 3) return clamp(activeIdx, 0, 2);
    return clamp(Math.round((activeIdx / (levels.length - 1)) * 3), 0, 3);
  }
  return 1;
}

function resolveBlendedKeyColors(slotIdx, slot, palette, heroChromaOpt) {
  var zVal = slot.slotZ !== undefined ? slot.slotZ : slot.z;
  var rawAvail = isSlotAvailable(zVal) || isSlotAvailable(slot.z);
  var availT = (slotIdx >= 0 && slotIdx < slotCount)
    ? clamp(slotAvailCur[slotIdx], 0.0, 1.0)
    : (rawAvail ? 1.0 : 0.0);
  if (availT <= 0.0005) {
    var blindOnly = resolveKeyColors(slot, palette, false, 0.0);
    blindOnly.availMix = 0.0;
    return blindOnly;
  }
  if (availT >= 0.9995) {
    var availOnly = resolveKeyColors(slot, palette, true, heroChromaOpt);
    availOnly.availMix = 1.0;
    return availOnly;
  }
  var blindKc = resolveKeyColors(slot, palette, false, 0.0);
  var availKc = resolveKeyColors(slot, palette, true, heroChromaOpt);
  var mixCap = mixRgb(blindKc.capRgb, availKc.capRgb, availT);
  var mixLeg = mixRgb(blindKc.legendRgb, availKc.legendRgb, availT);
  return {
    capRgb: mixCap,
    legendRgb: mixLeg,
    cap: rgb01ToCss(mixCap),
    legend: rgb01ToCss(mixLeg),
    stem: availKc.stem,
    led: availKc.led,
    availMix: availT,
  };
}

function resolveAuxSlotHeroChroma(auxIdx) {
  if (auxIdx === 0 && state.orchLatched) return clamp(orchLatchCur, 0.0, 1.0);
  if (isAuxSlotConfirmSlamming(auxIdx)) return 1.0;
  var isSel = state.selectedAuxIndex === auxIdx && !(auxIdx === 0 && state.orchLatched);
  if (state.reducedMotion) return isSel ? 1.0 : 0.0;
  var liftVal = auxIdx >= 0 && auxIdx < AUX_SLOT_COUNT ? auxKeyLiftCur[auxIdx] : (isSel ? 1.0 : 0.0);
  return clamp(liftVal, 0.0, 1.0);
}

/**
 * V12 右侧 2×3 副盘键帽材质配色解析：
 * - #0 Orchestrator：未锁存静息态为低调沉稳紫钛灰金；机械下沉锁存态（orchLatchCur -> 1）亮起高辨识度皇室紫金釉与暖金字符；
 * - #1..#5 模型键：支持 auxAvailCur (0..1) 动态平滑熄灯降暗为低对比暗哑盲键质感，恢复 available:true 时平滑重新点亮。
 */
function resolveAuxKeyColors(auxSlot, auxIdx, palette, heroChromaOpt) {
  var tp = state.themeProfile || {};
  var rawAvail = Boolean(auxSlot && auxSlot.available);
  var availT = (auxIdx >= 0 && auxIdx < AUX_SLOT_COUNT)
    ? clamp(auxAvailCur[auxIdx], 0.0, 1.0)
    : (rawAvail ? 1.0 : 0.0);

  var blindCapHex = palette.stealthModCap || palette.stealthCap;
  var blindLegHex = palette.stealthModLegend || palette.stealthLegend;
  var blindCapRgb = hexToRgb01(blindCapHex);
  var blindLegRgb = hexToRgb01(blindLegHex);

  if (availT <= 0.0005) {
    return {
      capRgb: blindCapRgb,
      legendRgb: blindLegRgb,
      cap: blindCapHex,
      legend: blindLegHex,
      stem: '#5C6676',
      led: '#5C6676',
      secondaryRgb: [0.40, 0.45, 0.52],
      availMix: 0.0,
    };
  }

  var chromaT = heroChromaOpt === undefined ? 1.0 : clamp(Number(heroChromaOpt) || 0.0, 0.0, 1.0);
  var isOrch = auxIdx === 0 || /orch/i.test(String((auxSlot && auxSlot.id) || '') + ' ' + String((auxSlot && auxSlot.shortLabel) || ''));
  var latchT = (auxIdx === 0) ? clamp(orchLatchCur, 0.0, 1.0) : 0.0;

  /* #0 Orch 采用 Gemini 星云紫蓝×暖金渐变阳极金属（Dark 锐白字 / Light 深靛墨字）；#1..#4 Aux 保持沉稳深炭/白瓷顶面以护字，品牌色集中在顶槽与透光底裙 */
  var restCapHex = isOrch
    ? (palette.isLight ? '#D6CFF5' : '#2C2352')
    : (palette.auxRestCap || palette.availRestCap || (palette.isLight ? '#E4E8F0' : '#222730'));
  var restLegHex = isOrch
    ? (palette.isLight ? '#1E1B4B' : '#FAF8FF')
    : (palette.auxRestLegend || palette.availRestLegend || (palette.isLight ? '#141B26' : '#EEF3FA'));
  var restCapRgb = hexToRgb01(restCapHex);
  var restLegRgb = hexToRgb01(restLegHex);

  var activeCapRgb;
  var activeLegRgb;
  var stemHex;
  var ledHex;
  var secRgb;

  if (tp.isMono) {
    var monoHeroCap = palette.isLight ? [0.945, 0.957, 0.976] : [0.118, 0.137, 0.176];
    var monoHeroLeg = palette.isLight ? [0.075, 0.094, 0.133] : [0.973, 0.980, 0.992];
    var monoBlend = isOrch ? Math.max(chromaT * 0.5, latchT) : chromaT;
    activeCapRgb = mixRgb(restCapRgb, monoHeroCap, monoBlend);
    activeLegRgb = mixRgb(restLegRgb, monoHeroLeg, monoBlend);
    stemHex = palette.isLight ? '#334155' : '#CBD5E1';
    ledHex = palette.isLight ? '#94A3B8' : '#E2E8F0';
    secRgb = palette.isLight ? [0.45, 0.50, 0.58] : [0.85, 0.88, 0.93];
  } else {
    var brandHex = (auxSlot && auxSlot.accentHex) || (isOrch ? '#7C5CFF' : '#00D4FF');
    var secHex = (auxSlot && auxSlot.secondaryHex) || (isOrch ? '#F0B85A' : brandHex);
    var brandRgb = hexToRgb01(brandHex);
    secRgb = hexToRgb01(secHex);
    var heroCapRgb = isOrch
      ? (palette.isLight ? [0.44, 0.36, 0.68] : [0.32, 0.25, 0.56])
      : (palette.isLight
          ? mixRgb([0.88, 0.91, 0.96], brandRgb, 0.24)
          : mixRgb([0.14, 0.17, 0.22], brandRgb, 0.28));
    var heroLegRgb = isOrch
      ? (palette.isLight ? [0.11, 0.08, 0.27] : [1.0, 0.97, 0.90])
      : (palette.isLight ? [0.08, 0.11, 0.17] : [0.98, 0.99, 1.0]);
    var colorT = isOrch ? Math.max(latchT, chromaT * 0.55) : chromaT;
    activeCapRgb = mixRgb(restCapRgb, heroCapRgb, colorT);
    activeLegRgb = mixRgb(restLegRgb, heroLegRgb, colorT);
    stemHex = brandHex;
    var stemTopAuxHex = isOrch ? '#F5B942' : secHex;
    ledHex = isOrch ? '#C4B5FD' : secHex;
  }

  if (availT < 0.9995) {
    activeCapRgb = mixRgb(blindCapRgb, activeCapRgb, availT);
    activeLegRgb = mixRgb(blindLegRgb, activeLegRgb, availT);
  }

  return {
    capRgb: activeCapRgb,
    legendRgb: activeLegRgb,
    cap: rgb01ToCss(activeCapRgb),
    legend: rgb01ToCss(activeLegRgb),
    stem: stemHex,
    stemTop: typeof stemTopAuxHex === 'string' ? stemTopAuxHex : ledHex,
    led: ledHex,
    secondaryRgb: secRgb,
    availMix: availT,
  };
}

/**
 * V14 按当前激活模型精准映射反重力微晶与磁通环官方双色光谱：
 * 1H 天青→冰白蓝、6C 皇家钴蓝→冰青虹彩、10Ne 珊瑚红橙→液态暖金、18Ar 皇家蓝→电光靛紫、Orchestrator 星云紫金
 */
function resolveFluxCrystalColors(switchInfo) {
  var tp = state.themeProfile || {};
  if (tp.isMono) {
    return { primary: [0.82, 0.86, 0.92], secondary: [0.64, 0.70, 0.78] };
  }
  if (switchInfo && switchInfo.isAux) {
    var auxSlot = state.auxModels[switchInfo.auxIndex] || DEFAULT_AUX_MODELS[switchInfo.auxIndex] || DEFAULT_AUX_MODELS[0];
    var isOrch = switchInfo.auxIndex === 0 || /orch/i.test(String(auxSlot.id || '') + ' ' + String(auxSlot.shortLabel || ''));
    if (isOrch) {
      return {
        primary: [0.58, 0.40, 0.99],   /* 星云紫蓝 */
        secondary: [0.98, 0.76, 0.30], /* 暖香槟金 */
      };
    }
    var pRgb = hexToRgb01(auxSlot.accentHex || '#00D4FF');
    var sRgb = hexToRgb01(auxSlot.secondaryHex || auxSlot.accentHex || '#67E8F9');
    return {
      primary: shadeRgb(pRgb, 1.12, 0.04),
      secondary: shadeRgb(sRgb, 1.10, 0.06),
    };
  }
  var zNum = switchInfo && switchInfo.z !== undefined ? Number(switchInfo.z) : Number(state.selectedZ);
  if (zNum === 1) return { primary: [0.22, 0.74, 0.98], secondary: [0.80, 0.95, 1.00] };  /* 1H 天青 -> 冰白蓝 */
  if (zNum === 2) return { primary: [0.16, 0.83, 0.74], secondary: [0.60, 0.96, 0.89] };  /* 2He 501.6nm 翡翠青碧 -> 极光薄荷青 */
  if (zNum === 6) return { primary: [0.20, 0.48, 0.98], secondary: [0.42, 0.91, 0.99] };  /* 6C 皇家钴蓝 -> 冰青虹彩 */
  if (zNum === 10) return { primary: [1.00, 0.38, 0.22], secondary: [1.00, 0.75, 0.28] }; /* 10Ne 珊瑚红橙 -> 液态暖金 */
  if (zNum === 18) return { primary: [0.26, 0.42, 0.98], secondary: [0.66, 0.38, 1.00] }; /* 18Ar 皇家蓝 -> 电光靛紫 */
  var baseLed = (switchInfo && switchInfo.ledRgb) || [0.45, 0.68, 0.98];
  return { primary: baseLed, secondary: shadeRgb(baseLed, 1.12, 0.08) };
}

function resolveScreenElementRgb(zNum, palette) {
  var tp = state.themeProfile || {};
  if (tp.isMono) {
    return palette.isLight ? [0.24, 0.28, 0.35] : [0.76, 0.81, 0.88];
  }
  if (ARTISAN_BY_Z[zNum]) {
    return hexToRgb01(ARTISAN_BY_Z[zNum].cap);
  }
  var sIdx = slotIndexByZ.get(zNum);
  if (sIdx !== undefined && slots[sIdx]) {
    var grp = slots[sIdx].group;
    if (grp && GROUP_ARTISAN_FALLBACK[grp]) {
      return hexToRgb01(GROUP_ARTISAN_FALLBACK[grp].cap);
    }
  }
  return hexToRgb01(tp.primaryHex || '#94A3B8');
}

function computeEffortButtonLayouts() {
  var info = state.deckInfo;
  var levels = info && info.isAvailable !== false && Array.isArray(info.levels) ? info.levels : [];
  if (!levels.length) return [];

  var painter = ensureOledPainter();
  if (painter && typeof painter.getEffortUvRects === 'function') {
    try {
      var extItems = painter.getEffortUvRects(levels);
      if (Array.isArray(extItems) && extItems.length > 0) {
        var spanX = DECK_X_MAX - DECK_X_MIN;
        var spanZ = DECK_Z_MAX - DECK_Z_MIN;
        var mapped = [];
        for (var i = 0; i < extItems.length; i++) {
          var r = extItems[i];
          var u0 = clamp(Number(r.u0 !== undefined ? r.u0 : r.x / OLED_WIDTH), 0, 1);
          var v0 = clamp(Number(r.v0 !== undefined ? r.v0 : r.y / OLED_HEIGHT), 0, 1);
          var u1 = clamp(Number(r.u1 !== undefined ? r.u1 : (r.x + r.w) / OLED_WIDTH), 0, 1);
          var v1 = clamp(Number(r.v1 !== undefined ? r.v1 : (r.y + r.h) / OLED_HEIGHT), 0, 1);
          var effStr = String(r.effort || '');
          mapped.push({
            index: i,
            effort: effStr,
            label: String(r.label || effStr),
            active: Boolean(r.active),
            u0: u0,
            v0: v0,
            u1: u1,
            v1: v1,
            x0: DECK_X_MIN + u0 * spanX,
            x1: DECK_X_MIN + u1 * spanX,
            z0: DECK_Z_MIN + v0 * spanZ,
            z1: DECK_Z_MIN + v1 * spanZ,
            press: effortPressCur[i] || 0,
            hover: effortHoverCur[i] || 0,
          });
        }
        return mapped;
      }
    } catch (_uvErr) {
      /* fallback to built-in capsule geometry */
    }
  }

  return computeScreenEffortCapsules(info, effortPressCur, effortHoverCur).items;
}

function resolveControlIndex(rawId) {
  if (!rawId) return -1;
  var s = String(rawId).trim();
  if (s === 'prism-wave') return 0;
  if (s === 'reset-view' || s === 'reset') return 1;
  if (s === 'mute') return 2;
  if (s === 'close') return 3;
  return -1;
}

/* 预分配硬件控件参数对象与射线/投影临时向量，消除每帧高频 GC 对象分配 */
var _hwCtrlCache = {
  muted: false,
  effortTier: 0,
  orbitMag: 0,
  prismHover: 0,
  prismPress: 0,
  prismWaveDip: 0,
  resetHover: 0,
  resetPress: 0,
  muteHover: 0,
  mutePress: 0,
  knobAngle: 0,
  closeHover: 0,
  closePress: 0,
};
var _tmpVec4A = new Float32Array(4);
var _tmpVec4B = new Float32Array(4);
var _tmpVec4C = new Float32Array(4);
var _tmpDir3A = new Float32Array(3);

function buildHardwareCtrlParams() {
  _hwCtrlCache.muted = Boolean(state.hardwareState && state.hardwareState.muted);
  _hwCtrlCache.effortTier = effortTierCur;
  _hwCtrlCache.orbitMag = Math.hypot(orbitPitchCur, orbitYawCur);
  _hwCtrlCache.prismHover = ctrlHoverCur[0];
  _hwCtrlCache.prismPress = ctrlPressCur[0];
  _hwCtrlCache.prismWaveDip = artisanWaveDipCur;
  _hwCtrlCache.resetHover = ctrlHoverCur[1];
  _hwCtrlCache.resetPress = ctrlPressCur[1];
  _hwCtrlCache.muteHover = ctrlHoverCur[2];
  _hwCtrlCache.mutePress = ctrlPressCur[2];
  _hwCtrlCache.knobAngle = knobAngleCur;
  _hwCtrlCache.closeHover = ctrlHoverCur[3];
  _hwCtrlCache.closePress = ctrlPressCur[3];
  return _hwCtrlCache;
}

var _ctrlPickBoundsCache = [
  { id: 'prism-wave', action: 'prism-wave', shape: 'box', radius: 0, minX: ARTISAN_WAVE_X - 0.458, maxX: ARTISAN_WAVE_X + 0.458, minY: 0.01, maxY: 0, minZ: ROW1_Z - 0.458, maxZ: ROW1_Z + 0.458, cx3d: ARTISAN_WAVE_X, cy3d: 0, cz3d: ROW1_Z },
  { id: 'reset-view', action: 'reset-view', shape: 'disc', radius: 0.36, minX: CTRL_RESET_X - 0.35, maxX: CTRL_RESET_X + 0.35, minY: HW_DECK_Y_TOP - 0.02, maxY: 0, minZ: ROW1_Z - 0.35, maxZ: ROW1_Z + 0.35, cx3d: CTRL_RESET_X, cy3d: 0, cz3d: ROW1_Z },
  { id: 'mute', action: 'mute', shape: 'knob', radius: 0, minX: CTRL_MUTE_X - 0.36, maxX: 6.91, minY: HW_DECK_Y_TOP - 0.02, maxY: 0, minZ: ROW1_Z - 0.36, maxZ: ROW1_Z + 0.36, cx3d: CTRL_MUTE_X, cy3d: 0, cz3d: ROW1_Z },
  { id: 'close', action: 'close', shape: 'box', radius: 0, minX: CTRL_CLOSE_X - 0.345, maxX: CTRL_CLOSE_X + 0.345, minY: HW_DECK_Y_TOP - 0.02, maxY: 0, minZ: ROW1_Z - 0.345, maxZ: ROW1_Z + 0.345, cx3d: CTRL_CLOSE_X, cy3d: 0, cz3d: ROW1_Z },
];

function computeControlPickBounds() {
  var pWaveY = CAP_Y_BASE + 0.018 + ctrlHoverCur[0] * 0.030 - ctrlPressCur[0] * 0.105 + artisanWaveDipCur;
  var rTopY = HW_DECK_Y_TOP + 0.125 + ctrlHoverCur[1] * 0.016 - ctrlPressCur[1] * 0.062;
  var mTopY = HW_DECK_Y_TOP + 0.245 + ctrlHoverCur[2] * 0.016 - ctrlPressCur[2] * 0.052;
  var cTopY = HW_DECK_Y_TOP + 0.125 + ctrlHoverCur[3] * 0.016 - ctrlPressCur[3] * 0.062;
  _ctrlPickBoundsCache[0].maxY = pWaveY + 0.655;
  _ctrlPickBoundsCache[0].cy3d = pWaveY + 0.58;
  _ctrlPickBoundsCache[1].maxY = rTopY + 0.02;
  _ctrlPickBoundsCache[1].cy3d = rTopY;
  _ctrlPickBoundsCache[2].maxY = mTopY + 0.02;
  _ctrlPickBoundsCache[2].cy3d = mTopY;
  _ctrlPickBoundsCache[3].maxY = cTopY + 0.02;
  _ctrlPickBoundsCache[3].cy3d = cTopY;
  return _ctrlPickBoundsCache;
}

function computeControlLayouts() {
  var specs = computeControlPickBounds();
  var isMuted = Boolean(state.hardwareState && state.hardwareState.muted);
  var isRot = Math.hypot(orbitPitchCur, orbitYawCur) > 0.015;

  var list = [];
  for (var i = 0; i < specs.length; i++) {
    var sp = specs[i];
    var r = projectBoxToCssRect(sp.minX, sp.minY, sp.minZ, sp.maxX, sp.maxY, sp.maxZ, null);
    var topPt = projectChassisPointToPx(sp.cx3d, sp.cy3d, sp.cz3d, 1.0);
    var cx = topPt ? Math.round(topPt[0] * 10) / 10 : Math.round((r.left + r.width * 0.5) * 10) / 10;
    var cy = topPt ? Math.round(topPt[1] * 10) / 10 : Math.round((r.top + r.height * 0.5) * 10) / 10;
    list.push({
      id: sp.id,
      action: sp.id,
      shape: sp.shape,
      radius: sp.radius || 0,
      minX: sp.minX, maxX: sp.maxX,
      minY: sp.minY, maxY: sp.maxY,
      minZ: sp.minZ, maxZ: sp.maxZ,
      cx3d: sp.cx3d, cy3d: sp.cy3d, cz3d: sp.cz3d,
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
      cx: cx,
      cy: cy,
      muted: isMuted,
      isRotated: isRot,
    });
  }
  return list;
}

function mixScalar(a, b, t) {
  return a + (b - a) * clamp(t, 0, 1);
}

function projectChassisPointToPx(lx, ly, lz, scaleMul) {
  var wp = transformPoint4(chassisMat, lx, ly, lz, 1.0, _tmpVec4A);
  var cp = transformPoint4(viewProjMat, wp[0], wp[1], wp[2], 1.0, _tmpVec4B);
  var w = cp[3];
  if (w <= 0.01) return null;
  var ndcX = cp[0] / w;
  var ndcY = cp[1] / w;
  var sm = scaleMul || 1;
  return [
    (ndcX * 0.5 + 0.5) * cssWidth * sm,
    (0.5 - ndcY * 0.5) * cssHeight * sm,
    w,
  ];
}

function projectAuxChassisPointToPx(lx, ly, lz, scaleMul) {
  var wp = transformPoint4(auxChassisMat, lx, ly, lz, 1.0, _tmpVec4A);
  var cp = transformPoint4(viewProjMat, wp[0], wp[1], wp[2], 1.0, _tmpVec4B);
  var w = cp[3];
  if (w <= 0.01) return null;
  var ndcX = cp[0] / w;
  var ndcY = cp[1] / w;
  var sm = scaleMul || 1;
  return [
    (ndcX * 0.5 + 0.5) * cssWidth * sm,
    (0.5 - ndcY * 0.5) * cssHeight * sm,
    w,
  ];
}

function isConfirmSlamActiveGlobal() {
  return Boolean(
    state.confirmSlamActive ||
    (state.confirmSlamZ !== null && state.confirmSlamZ !== undefined) ||
    (state.confirmSlamAuxIndex !== null && state.confirmSlamAuxIndex !== undefined)
  );
}

function isSlotConfirmSlamming(zVal, rawZ) {
  if (state.confirmSlamZ !== null && state.confirmSlamZ !== undefined) {
    return state.confirmSlamZ === zVal || state.confirmSlamZ === rawZ;
  }
  if (state.confirmSlamActive && state.selectedZ !== null && state.selectedZ !== undefined) {
    return state.selectedZ === zVal || state.selectedZ === rawZ;
  }
  return false;
}

function isAuxSlotConfirmSlamming(auxIdx) {
  if (state.confirmSlamAuxIndex !== null && state.confirmSlamAuxIndex !== undefined) {
    return state.confirmSlamAuxIndex === auxIdx;
  }
  if (state.confirmSlamActive && state.selectedAuxIndex !== null && state.selectedAuxIndex !== undefined) {
    return state.selectedAuxIndex === auxIdx;
  }
  return false;
}

/**
 * 计算鼠标射线在机身局部空间的三维棱镜焦点交点 u_prismFocusPos = vec4(x, y, z, activeWeight)
 * 同时覆盖主盘 [-9.68, +9.68] 与右侧 2×3 副盘 [+10.40, +12.90] 真 3D 法线色散棱镜边实时流转！
 */
