var opts = options || {};
var canvas = opts.canvas || null;
var doc = opts.doc || (typeof document !== 'undefined' ? document : null);
var root = opts.root || (typeof window !== 'undefined' ? window : globalThis);
var slots = Array.isArray(opts.slots) ? opts.slots : [];
var enableAuxPad = opts.enableAuxPad !== false;
var activeAuxCount = enableAuxPad ? AUX_SLOT_COUNT : 0;
var onWakeFrame = typeof opts.onWakeFrame === 'function' ? opts.onWakeFrame : null;

var grainAssets = loadMacroGrainAssets(root);

var slotCount = slots.length;
var totalInstanceCapacity = Math.max(1, slotCount + AUX_SLOT_COUNT);
var slotIndexByZ = new Map();
var slotCoords = new Array(slotCount);
var mainRowBucketMap = new Map();
for (var si = 0; si < slotCount; si++) {
  var sl = slots[si];
  var zKey = sl.slotZ !== undefined ? sl.slotZ : sl.z;
  slotIndexByZ.set(zKey, si);
  if (sl.z !== undefined) slotIndexByZ.set(sl.z, si);
  var rowNum = clamp(Math.round(Number(sl.row) || 4), 1, 7);
  var rProf = ROW_SCULPT_PROFILE[rowNum] || ROW_SCULPT_PROFILE[4];
  var scx = (sl.col - 9.5) * KEY_PITCH;
  var scz = (sl.row - 4.0) * KEY_PITCH + ROW_Z_OFFSET;
  slotCoords[si] = {
    x: scx,
    z: scz,
    row: rowNum,
    rowPitch: rProf.pitch,
    rowScaleY: rProf.scaleY,
    rowYBias: rProf.yBias,
  };
  var rb = mainRowBucketMap.get(rowNum);
  if (!rb) {
    rb = { minX: scx - 0.92, maxX: scx + 0.92, minZ: scz - 0.92, maxZ: scz + 0.92, indices: [] };
    mainRowBucketMap.set(rowNum, rb);
  } else {
    if (scx - 0.92 < rb.minX) rb.minX = scx - 0.92;
    if (scx + 0.92 > rb.maxX) rb.maxX = scx + 0.92;
    if (scz - 0.92 < rb.minZ) rb.minZ = scz - 0.92;
    if (scz + 0.92 > rb.maxZ) rb.maxZ = scz + 0.92;
  }
  rb.indices.push(si);
}
var mainRowBuckets = Array.from(mainRowBucketMap.values());

/* 右侧 2×3 副盘 6 颗雕塑球帽局部坐标（对齐主盘下半核心键区 Row 5..7 人体工学倾角） */
var auxSlotCoords = new Array(AUX_SLOT_COUNT);
for (var asi = 0; asi < AUX_SLOT_COUNT; asi++) {
  var aCol = asi % AUX_COLS;
  var aRow = Math.floor(asi / AUX_COLS);
  var mappedRowNum = clamp(5 + aRow, 5, 7);
  var aProf = ROW_SCULPT_PROFILE[mappedRowNum] || ROW_SCULPT_PROFILE[5];
  auxSlotCoords[asi] = {
    col: aCol,
    row: aRow,
    x: aCol === 0 ? AUX_COL0_X : AUX_COL1_X,
    z: AUX_ROW_ZS[aRow],
    rowPitch: aProf.pitch,
    rowScaleY: aProf.scaleY,
    rowYBias: aProf.yBias,
  };
}

/* 视口尺寸、亚像素 DPR 与零回流几何边界缓存 */
var cssWidth = 1040;
var cssHeight = 552;
var dpr = 1;
var cachedCanvasRect = null;
var lastCanvasRectFn = null;

function syncCanvasBounds(explicitRect) {
  if (explicitRect && typeof explicitRect === 'object') {
    var ew = Number(explicitRect.width) || 0;
    var eh = Number(explicitRect.height) || 0;
    if (ew > 80 && eh > 60) {
      cachedCanvasRect = {
        left: Number(explicitRect.left) || 0,
        top: Number(explicitRect.top) || 0,
        width: ew,
        height: eh,
      };
      if (canvas) lastCanvasRectFn = canvas.getBoundingClientRect;
      return cachedCanvasRect;
    }
  }
  if (canvas && typeof canvas.getBoundingClientRect === 'function') {
    try {
      var mr = canvas.getBoundingClientRect();
      lastCanvasRectFn = canvas.getBoundingClientRect;
      if (mr && mr.width > 1 && mr.height > 1) {
        cachedCanvasRect = {
          left: Number(mr.left) || 0,
          top: Number(mr.top) || 0,
          width: mr.width > 80 && mr.height > 60 ? Number(mr.width) : cssWidth,
          height: mr.width > 80 && mr.height > 60 ? Number(mr.height) : cssHeight,
        };
        return cachedCanvasRect;
      }
    } catch (_rErr) {}
  }
  cachedCanvasRect = { left: 0, top: 0, width: cssWidth, height: cssHeight };
  return cachedCanvasRect;
}

function readCanvasCssRect(forceMeasure) {
  if (
    forceMeasure ||
    !cachedCanvasRect ||
    (canvas && canvas.getBoundingClientRect !== lastCanvasRectFn)
  ) {
    return syncCanvasBounds(null);
  }
  return cachedCanvasRect;
}

if (canvas) {
  var initRect = typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : null;
  lastCanvasRectFn = canvas.getBoundingClientRect;
  if (initRect && initRect.width > 80 && initRect.height > 60) {
    cssWidth = initRect.width;
    cssHeight = initRect.height;
    cachedCanvasRect = {
      left: Number(initRect.left) || 0,
      top: Number(initRect.top) || 0,
      width: initRect.width,
      height: initRect.height,
    };
  } else if (canvas.width > 80 && canvas.height > 60) {
    cssWidth = canvas.width;
    cssHeight = canvas.height;
    cachedCanvasRect = {
      left: initRect ? Number(initRect.left) || 0 : 0,
      top: initRect ? Number(initRect.top) || 0 : 0,
      width: cssWidth,
      height: cssHeight,
    };
  } else if (initRect && initRect.width > 10 && initRect.height > 10) {
    cssWidth = initRect.width;
    cssHeight = initRect.height;
    cachedCanvasRect = {
      left: Number(initRect.left) || 0,
      top: Number(initRect.top) || 0,
      width: cssWidth,
      height: cssHeight,
    };
  }
}

/* 场景外部输入状态（V11 扩展支持 6 槽 auxModels 单选互锁与 stageMode 双空间舞台） */
var state = {
  themeProfile: {
    id: 'obsidian-dark',
    isLight: false,
    isMono: false,
    rimTone: null,
    ambientMul: 0.7,
    primaryHex: '#5694BD',
  },
  availableByZ: new Map(),
  selectedZ: 6,
  hoveredZ: null,
  pressedZ: null,
  confirmSlamZ: null,
  confirmSlamActive: false,
  lockedShakeZ: null,
  lockedShakeAuxIndex: null,
  orchLatched: Boolean(opts.orchLatched),
  auxModels: normalizeAuxModels(opts.auxModels),
  auxPage: Math.max(0, Math.floor(Number(opts.auxPage) || 0)),
  auxPageCount: Math.max(1, Math.floor(Number(opts.auxPageCount) || 1)),
  selectedAuxIndex: null,
  hoveredAuxIndex: null,
  pressedAuxIndex: null,
  confirmSlamAuxIndex: null,
  stageMode: opts.stageMode === 'drawer' ? 'drawer' : 'fullscreen',
  deckInfo: null,
  topControls: { muted: false, hoveredBtn: null, pressedBtn: null },
  hardwareState: { muted: false, hoveredControl: null, pressedControl: null },
  reducedMotion: Boolean(opts.reducedMotion),
};

/* ============================================================================
 * V11 物理引擎状态：
 * 1) 玉石重镇纸近场浓稠磁流体弹簧（主盘与 2×3 副盘浮空键共享）
 * 2) Apple 级 1:1 跟手旋转伺服 + 0.88 动量惯性滑停 + 主/副双盘 ~3.2% 失重惯性相位差共轨
 * 3) 四档思考阶梯悬浮高度（0.40U..1.06U）+ 三维八面体折光微晶场 + 邻键 <=1.65U 失重共鸣
 * ============================================================================ */
var pointerMode = 'none'; /* 'none' | 'client' | 'norm' */
var lastClientX = -9999;
var lastClientY = -9999;
var lastClientInside = false;
var lastNearRadiusPx = 160;
var lastNearDistPx = Infinity;
var lastCapCx = NaN;
var lastCapCy = NaN;
var lastStaticFocusMs = 0;

var pointerTargetX = 0;
var pointerTargetY = 0;

var tgtLiftPitch = 0;
var tgtLiftRoll = 0;
var tgtLiftYaw = 0;
var tgtLiftMagX = 0;
var tgtLiftMagZ = 0;
var nearTrackingActive = false;

/* 第一级沉稳重物惯性输入滤波器状态 */
var fltLiftPitch = 0;
var fltLiftRoll = 0;
var fltLiftYaw = 0;
var fltLiftMagX = 0;
var fltLiftMagZ = 0;

/* 主盘与副盘 3D 共轨旋转状态（主盘 orbitPitchCur/YawCur，副盘叠加 ~3.2% 失重惯性相位差并在静止/回正时 100% 严丝合缝归零） */
var orbitPitchCur = 0;
var orbitYawCur = 0;
var orbitTargetPitch = 0;
var orbitTargetYaw = 0;
var orbitServoActive = false;
var orbitPitchVel = 0;
var orbitYawVel = 0;
var orbitMode = 'idle'; /* 'idle' | 'direct' | 'servo' | 'fling' | 'reset' */
var chassisInstVelPitch = 0;
var chassisInstVelYaw = 0;

var auxOrbitPitchCur = 0;
var auxOrbitYawCur = 0;
var auxOrbitPitchVel = 0;
var auxOrbitYawVel = 0;
var auxPhaseLiftY = 0;

/* 浮空主角键反重力陀螺仪抗倾解耦状态与太空微失重慢漂浮状态 */
var gyroPitchCur = 0;
var gyroRollCur = 0;
var gyroYawCur = 0;
var gyroPitchVel = 0;
var gyroRollVel = 0;
var gyroYawVel = 0;

var zeroGRemainSec = 0;
var zeroGPhase = 0;
var zeroGEnvCur = 0;
var zeroGBobCur = 0;
var fluxPhase = 0;

/* 思考档位演化的阶梯悬浮高度与邻键失重共鸣弹簧状态 */
var effortTierCur = 1;
var effortLiftHeightCur = EFFORT_TIER_LIFTS[1];
var effortLiftHeightVel = 0;
var neighborSympathyCur = 0;
var neighborSympathyVel = 0;

/* 全局动效三件套状态 */
var introActive = false;
var introElapsed = 0;
var sweepWaveX = -16.0;
var sweepWaveWeight = 0.0;

var waveRipples = []; /* { ox, oz, elapsed, strength } */
var keyWaveDip = new Float32Array(slotCount);
var keyWaveGlow = new Float32Array(slotCount);
var keyWavePitch = new Float32Array(slotCount);
var keyWaveRoll = new Float32Array(slotCount);

var auxKeyWaveDip = new Float32Array(AUX_SLOT_COUNT);
var auxKeyWaveGlow = new Float32Array(AUX_SLOT_COUNT);
var auxKeyWavePitch = new Float32Array(AUX_SLOT_COUNT);
var auxKeyWaveRoll = new Float32Array(AUX_SLOT_COUNT);

/* 副盘 2×3 分页切换轻巧弹性波次下压回弹动效状态 */
var auxPageWaveActive = false;
var auxPageWaveElapsed = 0;
var auxPageWaveDir = 1;
var auxPageKeyDip = new Float32Array(AUX_SLOT_COUNT);
var auxPageKeyPitch = new Float32Array(AUX_SLOT_COUNT);

var energyPulseActive = false;
var energyPulseElapsed = 0;
var energyPulseAmp = 0;
var energyPulseVal = 0;

/* 鼠标在机身三维空间交点缓存 [x, y, z, activeWeight] */
var prismFocusVec = [0, CASE_Y_TOP, 0, 0];

var liftYawCur = 0;
var liftPitchCur = 0;
var liftRollCur = 0;
var liftMagXCur = 0;
var liftMagZCur = 0;

var liftYawVel = 0;
var liftPitchVel = 0;
var liftRollVel = 0;
var liftMagXVel = 0;
var liftMagZVel = 0;

var keyLiftCur = new Float32Array(slotCount);
var keyLiftVel = new Float32Array(slotCount);
var keyPressCur = new Float32Array(slotCount);
var keyHoverCur = new Float32Array(slotCount);

var auxKeyLiftCur = new Float32Array(AUX_SLOT_COUNT);
var auxKeyLiftVel = new Float32Array(AUX_SLOT_COUNT);
var auxKeyPressCur = new Float32Array(AUX_SLOT_COUNT);
var auxKeyHoverCur = new Float32Array(AUX_SLOT_COUNT);

/* V12 `#0 Orch` 机械下沉自锁开关弹簧 + 主/副盘不支持模型键平滑熄灯过渡 + 副盘锁定微震状态 */
var orchLatchCur = state.orchLatched ? 1.0 : 0.0;
var orchLatchVel = 0;
var slotAvailCur = new Float32Array(slotCount);
var auxAvailCur = new Float32Array(AUX_SLOT_COUNT);
var hasSyncedInitialAvail = false;
var hasSyncedInitialAuxAvail = Boolean(Array.isArray(opts.auxModels));
var auxShakeActiveIdx = -1;
var auxShakeProgress = 1.0;
for (var initAi = 0; initAi < AUX_SLOT_COUNT; initAi++) {
  var initASlot = state.auxModels[initAi] || DEFAULT_AUX_MODELS[initAi];
  auxAvailCur[initAi] = initASlot && initASlot.available ? 1.0 : 0.0;
}

var effortPressCur = new Float32Array(8);
var effortHoverCur = new Float32Array(8);

/* V10 第 1 行 4 枚 3D 物理硬件控件弹簧状态（0:'prism-wave', 1:'reset-view', 2:'mute', 3:'close'） */
var ctrlHoverCur = new Float32Array(4);
var ctrlPressCur = new Float32Array(4);
var ctrlPulseRemain = new Float32Array(4);
var CTRL_PULSE_DURATION = 0.19;
var knobAngleCur = -0.38;
var knobAngleVel = 0;
var knobAngleTarget = -0.38;
var knobSpinOffset = 0;
var blindTapIdx = -1;
var blindTapRemain = 0;
var BLIND_TAP_DURATION = 0.18;
var artisanWaveDipCur = 0;

/* 矩阵缓存（主盘 chassisMat 与右侧 2×3 副盘 auxChassisMat 共轨双矩阵） */
var projMat = mat4Identity();
var viewMat = mat4Identity();
var viewProjMat = mat4Identity();
var invViewProjMat = mat4Identity();
var chassisMat = mat4Identity();
var invChassisMat = mat4Identity();
var auxChassisMat = mat4Identity();
var invAuxChassisMat = mat4Identity();
var lightProjMat = mat4Identity();
var lightViewMat = mat4Identity();
var lightViewProjMat = mat4Identity();
var camEye = [0, 32, 11];
var camRightVec = [1, 0, 0];
var camUpVec = [0, 1, 0];
var keyLocalMats = new Array(slotCount);
var keyLocalInvMats = new Array(slotCount);
var keyLocalInvValid = new Uint8Array(slotCount);
var keyTrsCache = new Float32Array(slotCount * 8);
keyTrsCache.fill(NaN);
var auxKeyLocalMats = new Array(AUX_SLOT_COUNT);
var auxKeyLocalInvMats = new Array(AUX_SLOT_COUNT);
var auxKeyLocalInvValid = new Uint8Array(AUX_SLOT_COUNT);
var auxKeyTrsCache = new Float32Array(AUX_SLOT_COUNT * 8);
auxKeyTrsCache.fill(NaN);
var lastPickKind = null;
var lastPickIdx = -1;
var invLiftCapMat = mat4Identity();
for (var mi = 0; mi < slotCount; mi++) {
  keyLocalMats[mi] = mat4Identity();
  keyLocalInvMats[mi] = mat4Identity();
}
for (var ami = 0; ami < AUX_SLOT_COUNT; ami++) {
  auxKeyLocalMats[ami] = mat4Identity();
  auxKeyLocalInvMats[ami] = mat4Identity();
}

/* 预计算左前上斜侧顶主光正交阴影视图矩阵（覆盖主盘 -9.68 至右侧 2×3 副盘 +12.90 及全旋转包络） */
var shadowCenterX = enableAuxPad ? 1.56 : 0.0;
var shadowHalfSpanX = enableAuxPad ? 13.85 : 11.80;
mat4Ortho(lightProjMat, -shadowHalfSpanX, shadowHalfSpanX, -8.85, 8.85, 3.0, 42.0);
mat4LookAt(
  lightViewMat,
  [
    shadowCenterX + MAIN_LIGHT_DIR[0] * 21.0,
    MAIN_LIGHT_DIR[1] * 21.0,
    0.38 + MAIN_LIGHT_DIR[2] * 21.0,
  ],
  [shadowCenterX, 0.0, 0.38],
  [0.0, 1.0, 0.0]
);
mat4Multiply(lightViewProjMat, lightProjMat, lightViewMat);

/* 2x HiDPI 离屏动态画布按需懒初始化（避免 oledPainter 就绪时额外创建冗余 1600x480 2D 画布） */
var oledSurf = null;
var activeOledCanvas = null;
var oledTexAllocated = false;
var oledTexW = 0;
var oledTexH = 0;
var atlasSurf = null;
var auxStripSurf = null;
var lastAuxAtlasSig = '';
var oledPainter = null;
var oledPainterProbed = false;
var animClockMs = 10000;
var lastOledSig = '';
var lastOledDiscreteSig = '';
var lastOledCoreSig = '';
var lastOledUploadMs = -1;
var oledPendingFlush = false;
var oledCoreTransitionStep = false;
var OLED_SWEEP_THROTTLE_MS = 36.0;
var OLED_ANIM_THROTTLE_MS = 33.0;
var lastChassisThemeId = '';
var lastChassisAuxFlag = enableAuxPad ? 1 : 0;
var hasLiftedKeycapCavity = false;
/* Zero-GC 帧级预分配缓冲：消除每帧数组字面量与实例换槽临时对象分配 */
var _tmpInstSwap32 = new Float32Array(32);
var _framePrismCfg4 = new Float32Array(4);
var _frameEnvVec4 = new Float32Array(4);
var _frameLiftShadow4 = new Float32Array(4);
var _frameUboFloats = new Float32Array(52);
var _frameHwDyn0 = new Float32Array(4);
var _frameHwDyn1 = new Float32Array(4);
var _frameHwDyn2 = new Float32Array(4);
var _zeroVec4 = new Float32Array([0, 0, 0, 0]);
var _fallbackRimTint3 = new Float32Array([0.74, 0.84, 1.0]);

function ensureOledSurf() {
  if (!oledSurf && !disposed) {
    oledSurf = createOffscreenCanvas(doc, OLED_WIDTH, OLED_HEIGHT);
    if (!activeOledCanvas && oledSurf) {
      activeOledCanvas = oledSurf.canvas;
    }
  }
  return oledSurf;
}

function ensureAuxStripSurf() {
  if (!auxStripSurf && !disposed) {
    auxStripSurf = createOffscreenCanvas(doc, ATLAS_SIZE, AUX_ATLAS_H);
  }
  return auxStripSurf;
}

/* WebGL2 或 Canvas 2D 初始化探测 */
var gl = null;
var ctx2d = null;
var rendererMode = 'canvas2d';
var disposed = false;
var contextLost = false;
var rafId = 0;
var lastFrameMs = 0;
var lastDrawAt = 0;
var idle = true;
var hasInitialRender = false;
var camDistCur = 32;

/* 动态高刷限帧、动效分级、静态阴影缓存、失焦 0fps 休眠与遥测统计 */
var explicitTargetFps = (opts.targetFps !== undefined && opts.targetFps !== null && opts.targetFps !== '')
  ? normalizeTargetFps(opts.targetFps)
  : null;
var explicitMotionLevel = (opts.motionLevel !== undefined && opts.motionLevel !== null && opts.motionLevel !== '')
  ? normalizeMotionLevel(opts.motionLevel)
  : null;
var explicitPaused = Boolean(opts.paused);
var pendingRenderWhilePaused = false;
var shadowDirty = true;
var lastShadowGeomSig = -1;
var lastShadowDrawClockMs = -1000;
var SHADOW_THROTTLE_MS = 33.0;
var SHADOW_DRAG_THROTTLE_MS = 66.0;
var shadowDeferredByDrag = false;
var onlyZeroGActive = false;
var lastDynMeshSig = -1;
var keycapInstanceDirty = true;
var perfStats = {
  shadowDraws: 0,
  shadowSkips: 0,
  frameDraws: 0,
  dynMeshRebuilds: 0,
};
var attrMutationObserver = null;
var visibilityListenerBound = false;

function readDocAttr(attrName) {
  try {
    var de = doc && doc.documentElement;
    if (de && typeof de.getAttribute === 'function') {
      return de.getAttribute(attrName);
    }
  } catch (_aErr) {}
  return null;
}

function resolveTargetFps() {
  if (explicitTargetFps !== null) return explicitTargetFps;
  return normalizeTargetFps(readDocAttr('data-ag-cs-target-fps'));
}

function resolveMotionLevel() {
  if (state.reducedMotion || checkPrefersReducedMotion(root)) {
    return 'off';
  }
  if (explicitMotionLevel !== null) {
    return explicitMotionLevel;
  }
  var domLv = normalizeMotionLevel(readDocAttr('data-ag-cs-motion'));
  return domLv || 'ultra';
}

function isMotionReduced() {
  return Boolean(state.reducedMotion || resolveMotionLevel() === 'off');
}

function isPerformanceMode() {
  var pm = String(readDocAttr('data-ag-cs-perf-mode') || '').trim().toLowerCase();
  return pm === 'performance' || pm === 'eco';
}

function resolveTargetShadowMapSize() {
  return (!isPerformanceMode() && resolveMotionLevel() === 'ultra') ? SHADOW_MAP_SIZE_ULTRA : SHADOW_MAP_SIZE_REDUCED;
}

var activeShadowMapSize = resolveTargetShadowMapSize();

function isDocHidden() {
  try {
    return Boolean(doc && (doc.hidden === true || doc.visibilityState === 'hidden'));
  } catch (_dhErr) {
    return false;
  }
}

function isWinBlurred() {
  return readDocAttr('data-ag-cs-win-blur') === '1';
}

function isEffectivelyPaused() {
  return Boolean(explicitPaused || isDocHidden() || isWinBlurred());
}

function energizeZeroG(durationSec) {
  if (isMotionReduced() || isConfirmSlamActiveGlobal()) return;
  var dur = durationSec === undefined ? ZERO_G_DURATION : Number(durationSec) || ZERO_G_DURATION;
  if (dur > zeroGRemainSec) {
    zeroGRemainSec = Math.min(ZERO_G_DURATION, dur);
  }
}

var asyncOledCoalesceRaf = 0;

function cancelAsyncOledCoalesce() {
  if (asyncOledCoalesceRaf && root && typeof root.cancelAnimationFrame === 'function') {
    root.cancelAnimationFrame(asyncOledCoalesceRaf);
  }
  asyncOledCoalesceRaf = 0;
}

function ensureOledPainter() {
  if (disposed) return null;
  if (oledPainter) return oledPainter;
  if (oledPainterProbed) return null;
  var oledMod = resolveOledScreenModule(root);
  if (!oledMod || typeof oledMod.createOledScreenPainter !== 'function') {
    return null;
  }
  oledPainterProbed = true;
  var constructingPainter = true;
  try {
    oledPainter = oledMod.createOledScreenPainter({
      width: OLED_WIDTH,
      height: OLED_HEIGHT,
      doc: doc,
      root: root,
      lazyWallpapers: true,
      preferOffscreenBlur: true,
      targetFps: explicitTargetFps !== null ? explicitTargetFps : undefined,
      motionLevel: explicitMotionLevel !== null ? explicitMotionLevel : undefined,
      paused: isEffectivelyPaused(),
      onAsyncAssetReady: function () {
        if (disposed || contextLost) return;
        lastOledSig = '';
        lastOledDiscreteSig = '';
        lastOledCoreSig = '';
        lastOledUploadMs = -1;
        oledPendingFlush = false;
        if (constructingPainter) return;
        if (isEffectivelyPaused()) {
          pendingRenderWhilePaused = true;
          return;
        }
        if (root && typeof root.requestAnimationFrame === 'function') {
          if (!asyncOledCoalesceRaf) {
            asyncOledCoalesceRaf = root.requestAnimationFrame(function () {
              asyncOledCoalesceRaf = 0;
              if (disposed || contextLost) return;
              if (isEffectivelyPaused()) {
                pendingRenderWhilePaused = true;
                return;
              }
              renderFrame();
              if (
                !isMotionReduced() &&
                oledPainter &&
                typeof oledPainter.isAnimating === 'function' &&
                oledPainter.isAnimating(animClockMs)
              ) {
                idle = false;
                scheduleAnimLoop();
              }
            });
          }
        } else {
          renderFrame();
        }
      },
    });
  } catch (_oledInitErr) {
    oledPainter = null;
  } finally {
    constructingPainter = false;
  }
  return oledPainter;
}

var glRes = {
  programs: [],
  shaders: [],
  buffers: [],
  vaos: [],
  textures: [],
  framebuffers: [],
};
var glObjs = null;

if (canvas && typeof canvas.getContext === 'function') {
  try {
    var candGl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      depth: true,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    if (candGl && typeof candGl.createProgram === 'function' && typeof candGl.createVertexArray === 'function') {
      gl = candGl;
      rendererMode = 'webgl2';
    }
  } catch (_glErr) {
    gl = null;
  }
  if (!gl) {
    try {
      ctx2d = canvas.getContext('2d');
    } catch (_c2dErr) {
      ctx2d = null;
    }
    rendererMode = 'canvas2d';
  }
}

/* Khronos WebGL2 最佳实践：分离提交与检查阶段，使 GPU 后台并行编译全部着色器且成功路径零 getShaderParameter IPC 阻塞 */
