/* ============================================================================
 * 1. V7 扎实楔形无螺丝 CNC 阳极机身尺寸与玉石重镇纸高阻尼弹簧物理常量（1U = 1.0 = 19.05mm）
 * ============================================================================ */
var KEY_PITCH = 1.0;
var ROW_Z_OFFSET = 0.44;

/* V10 重型 CNC 客制化铝坨坨加厚壁厚与双层 Step-Bezel 包络（G2 连续圆角 R = 0.56U） */
var CASE_HALF_W = 9.68;
var CASE_Z_MIN = -3.86;
var CASE_Z_MAX = 4.62;
var CASE_CORNER_R = 0.56;
var CASE_Y_BOT = -0.92;
var CASE_Y_TOP = 0.26;
var CASE_STEP_Y = 0.222;
var PLATE_Y = -0.18;

/* 第 1 行满配列硬件坐标：左 1U 金属棱镜键 (col=2,row=1) 与右 5U PVD 硬件控制舱 (col=13..17,row=1) */
var ROW1_Z = -2.56;
var ARTISAN_WAVE_X = -7.50;
var HW_DECK_X0 = 2.99;
var HW_DECK_X1 = 8.01;
var HW_DECK_Z0 = -3.03;
var HW_DECK_Z1 = -2.07;
var HW_DECK_Y_TOP = 0.395;
var CTRL_RESET_X = 5.36;
var CTRL_MUTE_X = 6.38;
var CTRL_CLOSE_X = 7.40;
var CONTROL_IDS = ['prism-wave', 'reset-view', 'mute', 'close'];

/* 键槽沉降内腔开口边界（V10 微米级 CNC 线切割严丝合缝公差收紧） */
var WELL_X_MIN = -9.01;
var WELL_X_MAX = 9.01;
var WELL_Z_MIN = -3.07;
var WELL_Z_MAX = 3.93;
var WELL_CORNER_R = 0.20;

/* V13.1 右侧紧贴磁吸对接真 3D「2×3 非元素模型扩展小键盘（AUX-06）」空间几何包络（经 0.28U CNC 磁吸导轨桥紧扣主盘） */
var AUX_SLOT_COUNT = 6;
var AUX_COLS = 2;
var AUX_ROWS = 3;
var AUX_CENTER_X = 11.21;
var AUX_COL0_X = 10.71;
var AUX_COL1_X = 11.71;
var AUX_ROW_ZS = [1.44, 2.44, 3.44];  /* 纵向精准对齐主键盘下半核心键区 Row 5..7 */
var AUX_CENTER_Z = 2.44;
var AUX_WELL_X_MIN = 10.20;
var AUX_WELL_X_MAX = 12.22;
var AUX_WELL_Z_MIN = 0.93;
var AUX_WELL_Z_MAX = 3.95;
var AUX_WELL_CORNER_R = 0.17;
var AUX_CASE_X_MIN = 9.96;            /* 距主盘右缘 +9.68U 仅 0.28U，由实体 CNC 磁吸导轨桥精密拼接 */
var AUX_CASE_X_MAX = 12.46;           /* 双外设紧致总包络覆盖 [-9.68, +12.46] */
var AUX_CASE_Z_MIN = 0.32;
var AUX_CASE_Z_MAX = 4.62;            /* 前手托楔形折边与主盘 +4.62U 100% 齐平共线 */
var AUX_CASE_CORNER_R = 0.36;

/* V13.1 去糖果化工业球帽几何、悬停 +0.08U 微升、四档思考算力阶梯悬浮高度与邻键失重共鸣参数 */
var CAP_Y_BASE = 0.015;
var CAP_HEIGHT = 0.58;
var CAP_BASE_HALF = 0.460;
var CAP_TOP_HALF = 0.354;
var CAP_PRESS_TRAVEL = 0.11;          /* 真实十字轴心扣回触底行程 -0.11U（与定位板保留精密止挡安全余量） */
var CAP_HOVER_LIFT = 0.080;           /* 悬停其他可选模型键轻盈微浮 +0.08U，配合顶部微光 LED 槽与左翼对比雷达 */
var CAP_SELECT_LIFT = 0.64;           /* 默认 Medium (Tier 1) 基准悬浮高度 0.64U */
var EFFORT_TIER_LIFTS = [0.40, 0.64, 0.88, 1.06]; /* Low: 0.40U -> Medium: 0.64U -> High: 0.88U -> Extra: 1.06U */
var NEIGHBOR_SYMPATHY_LIFTS = [0.0, 0.0, 0.042, 0.076]; /* High: ~0.042U, Extra: ~0.076U 邻键失重共鸣微浮 */
var NEIGHBOR_SYMPATHY_RADIUS = 1.65;  /* 同盘紧邻一圈中心距 <= 1.65U 反重力边缘牵引半径 */
var NEIGHBOR_SYMPATHY_TILT_MAX = 1.85 * DEG2RAD; /* Extra 档邻键朝向浮空中心的微弱向心倾角 */
var CAP_SELECT_SCALE = 1.14;          /* 协调精致微距放大 1.14x */
var CAP_MAGNETIC_DRIFT = 0.09;        /* 近场沉稳水平磁吸微移收敛至 ±0.09U (X / Z) */
var CAP_NORM_DRIFT_COMPAT = 0.12;     /* setPointerNorm 归一化兼容磁吸幅度 */
var CAP_TILT_MAX_RAD = 13.0 * DEG2RAD;/* 近场最大目标倾角收敛至 ±13° (≈ 0.227 rad) Pitch / Roll */
var CAP_YAW_MAX_RAD = 3.5 * DEG2RAD;  /* 近场 ±3.5° Yaw 沉稳微旋 */
var NEAR_PEAK_NORM_GAIN = 2.65;       /* 配合 C² smootherstep 使近场停留平滑抵达稳态 */
var INPUT_SMOOTH_TAU = 0.038;         /* 第一级重物惯性输入低通滤波时间常数（滤除路过微抖，呈现液压慢起感） */

/* 第二级大质量玉石重镇纸浓稠磁流体弹簧（wn = 11.0 rad/s, zeta = 0.765 -> 归位仅 ~2.4% <=3% 极微油润余韵，绝不乱颤） */
var TILT_SPRING_WN = 11.0;
var TILT_SPRING_ZETA = 0.765;
var DRIFT_SPRING_WN = 11.0;
var DRIFT_SPRING_ZETA = 0.765;

/* 确认时清脆扣回轴座（Bottom-Out Slam）快响应无回弹弹簧（~65ms 干脆扣死进十字轴心触底） */
var SLAM_SPRING_WN = 48.0;
var SLAM_SPRING_ZETA = 0.94;

/* V12 `#0 Orch` 机械下沉自锁开关行程与动态盲键熄灯过渡参数 */
var ORCH_LATCH_TRAVEL = 0.135;             /* `#0 Orch` 咔哒机械下沉自锁行程 -0.135U（绝不升空悬浮） */
var ORCH_LATCH_WN = 32.0;                  /* 机械自锁卡簧固有频率 32.0 rad/s */
var ORCH_LATCH_ZETA = 0.86;                /* 清脆到位高阻尼比 0.86 */
var AVAIL_DIM_RATE = 14.0;                 /* 不支持模型键平滑熄灯/点亮收敛速率 ~14/s */

/* V11 Apple 官网级 1:1 跟手旋转、动量惯性滑停（damping ≈ 6.0）与双外设磁吸共轨物理常量 */
var ORBIT_YAW_LIMIT = 0.78;                /* ±0.78 rad (~±44.7°) 大角度侧视检视限幅 */
var ORBIT_PITCH_MIN = -0.62;               /* -0.62 rad (~-35.5°) 仰视底壳大配重与侧腰腰线 */
var ORBIT_PITCH_MAX = 0.56;                /* +0.56 rad (~+32.1°) 俯视全配列与微晶力场 */
var ORBIT_PIVOT_SINGLE = [0.0, -0.22, 0.38];  /* 单主盘几何质心旋转枢轴 */
var ORBIT_PIVOT_SUITE = [1.26, -0.22, 0.42];  /* 主盘+紧贴磁吸 AUX-06 双外设共轨旋转枢轴 */
var ORBIT_SERVO_WN = 38.0;                 /* 38.0 rad/s 高带宽紧耦合伺服，消除粘滞拖泥带水感 */
var ORBIT_SERVO_ZETA = 0.96;               /* 近临界高阻尼 zeta = 0.96（1:1 指哪转哪、零果冻震荡） */
var ORBIT_HYDRAULIC_COUPLE = 0.94;         /* 0.94 高前馈直驱耦合，拖拽时紧贴鼠标零迟滞 */
var ORBIT_FLING_DAMP = 6.0;                /* 松手后顺滑指数阻尼惯性滑停 (damping = 6.0, <160 帧准时归入 0fps) */
var ORBIT_RESET_WN = 18.5;                 /* 视角复位柔顺弹簧固有频率 */
var ORBIT_RESET_ZETA = 0.88;               /* 视角复位高阻尼无震荡飞回正视角 */
var AUX_COORBIT_LAG_RATIO = 0.032;         /* 右侧 2×3 副盘共轨旋转 ~3.2% 优雅失重惯性相位差 */

var GYRO_COUNTER_RATIO = 0.40;             /* 浮空主角键 ~40% 反重力陀螺仪世界向上抗倾平衡比例 */
var GYRO_COUNTER_MAX_RAD = 20.5 * DEG2RAD; /* 防穿模抗倾软限幅 */
var ZERO_G_DURATION = 2.46;                /* 交互充能后 ~2.46s (≈154帧 <180帧) 驱动屏内光学流转与微晶升腾后准时归入 0fps */
var ZERO_G_FLING_CAP = 2.02;               /* 惯性滑停松手后窗口上限 (~126帧 <160帧)，严保 endChassisOrbitDrag <160帧停稳 */
var ZERO_G_BOB_AMP = 0.028;                /* 太空零重力慢呼吸垂直微浮 ±0.028U */
var ZERO_G_TILT_AMP = 1.1 * DEG2RAD;       /* 太空零重力慢呼吸微倾 ±1.1° */

var INTRO_WAKE_DURATION = 0.34;            /* triggerIntroWake: ~340ms 失重升空定格 + 从左至右棱镜扫光 */
var INTRO_SINK_Y = -0.28;                  /* 入场起始失重微沉 -0.28U */
var INTRO_PITCH_RAD = 8.0 * DEG2RAD;       /* 入场起始微俯仰 +8° */
var WAVE_RIPPLE_SPEED = 32.0;              /* triggerWaveRipple: ~32 U/s 贯穿主盘+副盘三维机械涟漪波速 */
var WAVE_RIPPLE_PEAK = 0.048;              /* 机械涟漪波峰值下沉 ~0.048U */
var WAVE_RIPPLE_DURATION = 0.56;           /* ~560ms 横跨主/副双盘自然散尽归入 0fps */
var AUX_PAGE_WAVE_DURATION = 0.28;         /* 副盘 2×3 分页切换轻巧波次下压回弹时长 (~280ms) */
var ENERGY_PULSE_DURATION = 0.32;          /* triggerEnergyPulse: ~320ms 切档流明共振脉冲 */

/* 对齐 prism-rim-canvas.js 的 6 套家族棱镜色散光谱枚举 */
var RIM_TONE_TO_INDEX = {
  default: 0,
  warm: 1,
  cobalt: 2,
  iris: 3,
  amber: 4,
  mono: 5,
};

/* R1~R4 真实客制化人体工学阶梯倾角与高度微调（Row 1..7） */
var ROW_SCULPT_PROFILE = [
  null,
  { pitch: 4.0 * DEG2RAD, scaleY: 1.06, yBias: 0.016 },  /* Row 1: R1 */
  { pitch: 2.3 * DEG2RAD, scaleY: 1.02, yBias: 0.007 },  /* Row 2: R1/R2 */
  { pitch: 0.8 * DEG2RAD, scaleY: 0.98, yBias: 0.000 },  /* Row 3: R2 */
  { pitch: -0.7 * DEG2RAD, scaleY: 0.95, yBias: -0.005 },/* Row 4: R3 核心基准行 */
  { pitch: -2.3 * DEG2RAD, scaleY: 0.98, yBias: 0.002 }, /* Row 5: R4 */
  { pitch: -3.6 * DEG2RAD, scaleY: 1.01, yBias: 0.009 }, /* Row 6: R4 镧系 */
  { pitch: -4.5 * DEG2RAD, scaleY: 1.03, yBias: 0.014 }, /* Row 7: R4 锕系 */
];

/* 第 3~12 族（Col 3..12, Row 1..3）圆角 CNC 斜切内凹边框 2.5D 熏黑蓝宝石 OLED 屏（逻辑 1600x480 -> 物理 800x240，3× 超采且上传体积 -75%） */
var DECK_X_MIN = -6.90;
var DECK_X_MAX = 2.90;
var DECK_Z_MIN = -3.02;
var DECK_Z_MAX = -0.14;
var DECK_CORNER_R = 0.16;
var DECK_GLASS_Y = 0.125;
var OLED_DESIGN_WIDTH = 1600;
var OLED_DESIGN_HEIGHT = 480;
var OLED_WIDTH = 800;
var OLED_HEIGHT = 240;

/* 71.5° 高俯视略露前侧楔形折角满画幅相机（自动适配单主盘、全屏双盘或横向紧凑三联底坞视觉中心） */
var CAM_FOV_Y = 18.0 * DEG2RAD;
var CAM_PITCH = 71.5 * DEG2RAD;
var CAM_TARGET_SINGLE = [0.0, -0.05, 0.36];
var CAM_TARGET_SUITE = [1.34, -0.05, 0.38];
var CAM_TARGET_SUITE_DRAWER = [1.39, -0.06, 0.39];

/* 1024/512 分级实时阴影贴图（低中/性能档降采至 512 填充率 -75%，配合 4/6-tap IGN Vogel 柔和细腻）与左前上斜侧顶主光 */
var SHADOW_MAP_SIZE = 1024;
var SHADOW_MAP_SIZE_ULTRA = 1024;
var SHADOW_MAP_SIZE_REDUCED = 512;
var MAIN_LIGHT_DIR = (function () {
  var lx = -0.46, ly = 0.74, lz = 0.49;
  var l = Math.hypot(lx, ly, lz);
  return [lx / l, ly / l, lz / l];
})();

function normalizeTargetFps(raw) {
  if (raw === null || raw === undefined || raw === '') return 'native';
  var s = String(raw).trim().toLowerCase();
  if (s === '60' || s === '120' || s === '180' || s === 'native') return s;
  return 'native';
}

var _spOut = new Float64Array(3);
function fnvMixInt(h, v) { return Math.imul((h ^ (v | 0)) >>> 0, 16777619) >>> 0; }
function fnvMixStr(h, s) {
  var str = String(s || '');
  for (var i = 0; i < str.length; i++) h = Math.imul((h ^ str.charCodeAt(i)) >>> 0, 16777619) >>> 0;
  return Math.imul((h ^ 0xff) >>> 0, 16777619) >>> 0;
}
function resolveMinFrameGapMs(fpsKey, steadyZeroGOnly, perfMode) {
  if (perfMode) return 15.5;
  return fpsKey === '60' ? 15.5 : fpsKey === '120' ? 7.6 : fpsKey === '180' ? 4.9 : (steadyZeroGOnly ? 15.5 : 0);
}

function normalizeMotionLevel(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  var s = String(raw).trim().toLowerCase();
  if (s === 'ultra' || s === 'medium' || s === 'low' || s === 'subtle' || s === 'off') return s;
  if (s === 'standard') return 'medium';
  return null;
}

var _rmMqlCache = typeof WeakMap === 'function' ? new WeakMap() : null;
function checkPrefersReducedMotion(rt) {
  try {
    var host = (rt && typeof rt === 'object') ? rt : (typeof window !== 'undefined' && window ? window : null);
    if (host && typeof host.__agPrismReducedMotion === 'function') return Boolean(host.__agPrismReducedMotion(host.document, host));
    var d = (host && host.document) || (typeof document !== 'undefined' ? document : null), de = d && d.documentElement;
    if (de && de.getAttribute && de.getAttribute('data-ag-cs-motion') === 'off') return true;
    if (de && de.getAttribute && de.getAttribute('data-ag-cs-ignore-rm') === '1') return false;
    if (!host || typeof host.matchMedia !== 'function') return false;
    var mm = host.matchMedia, c = _rmMqlCache && _rmMqlCache.get(host);
    if (c && c.fn === mm && c.mq) return Boolean(c.mq.matches);
    var mq = mm.call(host, '(prefers-reduced-motion: reduce)');
    if (_rmMqlCache) _rmMqlCache.set(host, { fn: mm, mq: mq });
    return Boolean(mq && mq.matches);
  } catch (_e) {}
  return false;
}

/* 2. V13.1 CNC 6063 色卡 */
var THEME_PALETTES = {
  'obsidian-dark': {
    /* 深钛枪灰 CNC 6063 喷砂铝 + 45° 亮银高光倒角 + 深石墨微凹 PBT 盲键 + 暖瓷灰双色可选键（零荧光绿！） */
    caseBody: '#2B3038',
    caseStep: '#1F232A',
    caseSide: '#1C2026',
    caseUnder: '#13161B',
    caseChamfer: '#D2DBE8',
    hwDeckBody: '#252A32',
    hwDeckPanel: '#343A44',
    hwDeckRim: '#CFD8E6',
    artisanMetal: '#343A44',
    artisanRim: '#D8E0EC',
    statusLedOn: '#EEF4FC',
    backWeightBody: '#282E38',
    backWeightRim: '#B4C0D2',
    waistGroove: '#0E1116',
    footPad: '#08090C',
    innerWall: '#101318',
    plate: '#0C0F14',
    stealthCap: '#1E2127',
    stealthLegend: '#949DAB',
    stealthModCap: '#1B1E24',
    stealthModLegend: '#8C95A4',
    stealthAlphaCap: '#252930',
    stealthAlphaLegend: '#A2ABB9',
    availRestCap: '#CFC8BC',
    availRestLegend: '#14171D',
    auxRestCap: '#21252D',
    auxRestLegend: '#E8EEF6',
    deckFrame: '#161920',
    deckStep: '#0E1117',
    deckLip: '#3E4654',
    deckGlassBg: '#030509',
    deckGlassTint: [0.016, 0.020, 0.030],
    deckSub: '#94A3B8',
    deckMuted: '#64748B',
    rimTint: [0.88, 0.92, 0.98],
    defaultRimTone: 'mono',
    shadowAlpha: 0.56,
  },
  'warm-dark': {
    /* 深古铜黑钛 CNC 阳极铝 + 香槟金 45° 倒角 + 暖石墨 PBT 盲键 + 温润象牙瓷可选键 */
    caseBody: '#322922',
    caseStep: '#251E19',
    caseSide: '#201A15',
    caseUnder: '#16120F',
    caseChamfer: '#DEC197',
    hwDeckBody: '#2A221C',
    hwDeckPanel: '#3A2F27',
    hwDeckRim: '#DFC298',
    artisanMetal: '#3A2F27',
    artisanRim: '#E6CBA4',
    statusLedOn: '#F8E6C4',
    backWeightBody: '#332820',
    backWeightRim: '#C8A87C',
    waistGroove: '#110D0A',
    footPad: '#0A0806',
    innerWall: '#130F0C',
    plate: '#0E0B09',
    stealthCap: '#221E1B',
    stealthLegend: '#A2978B',
    stealthModCap: '#1E1B18',
    stealthModLegend: '#978C80',
    stealthAlphaCap: '#2A2521',
    stealthAlphaLegend: '#B2A79A',
    availRestCap: '#DFD6C7',
    availRestLegend: '#181410',
    auxRestCap: '#241E1A',
    auxRestLegend: '#F2EAE0',
    deckFrame: '#1A1511',
    deckStep: '#120E0B',
    deckLip: '#4A3C31',
    deckGlassBg: '#050404',
    deckGlassTint: [0.026, 0.021, 0.018],
    deckSub: '#A8A29E',
    deckMuted: '#78716C',
    rimTint: [0.98, 0.91, 0.80],
    defaultRimTone: 'warm',
    shadowAlpha: 0.58,
  },
  'crystal-light': {
    /* Apple Studio / Braun 银白喷砂阳极铝 + 抛光纯银 45° 倒角 + 冰雾浅灰 PBT 盲键 + 瓷白可选键 */
    caseBody: '#DCE1E8',
    caseStep: '#CBD2DC',
    caseSide: '#BEC6D2',
    caseUnder: '#ACB5C3',
    caseChamfer: '#FFFFFF',
    hwDeckBody: '#CFD5DF',
    hwDeckPanel: '#E0E5ED',
    hwDeckRim: '#FFFFFF',
    artisanMetal: '#D3D9E3',
    artisanRim: '#FFFFFF',
    statusLedOn: '#2563EB',
    backWeightBody: '#D1D9E6',
    backWeightRim: '#FFFFFF',
    waistGroove: '#EBF0F7',
    footPad: '#8F9AA9',
    innerWall: '#A6AFBE',
    plate: '#AEB7C4',
    stealthCap: '#C6CDD7',
    stealthLegend: '#2F3847',
    stealthModCap: '#BEC6D1',
    stealthModLegend: '#2F3847',
    stealthAlphaCap: '#D4DAE3',
    stealthAlphaLegend: '#2A3342',
    availRestCap: '#FAFBFD',
    availRestLegend: '#111620',
    auxRestCap: '#D6DCE5',
    auxRestLegend: '#171E2B',
    deckFrame: '#C2C9D4',
    deckStep: '#B0B8C5',
    deckLip: '#E0E5EE',
    deckGlassBg: '#F4F7FC',
    deckGlassTint: [0.950, 0.968, 0.992],
    deckSub: '#475569',
    deckMuted: '#64748B',
    rimTint: [0.95, 0.97, 1.00],
    defaultRimTone: 'mono',
    shadowAlpha: 0.24,
  },
  'alabaster-light': {
    /* Apple Studio / Braun 暖银白瓷喷砂阳极铝 + 抛光银 45° 倒角 + 浅雾灰 PBT 盲键 + 暖白瓷可选键 */
    caseBody: '#E2E0DA',
    caseStep: '#D1CEC6',
    caseSide: '#C5C2B9',
    caseUnder: '#B5B1A7',
    caseChamfer: '#FFFFFF',
    hwDeckBody: '#D5D2CA',
    hwDeckPanel: '#E6E4DD',
    hwDeckRim: '#FFFFFF',
    artisanMetal: '#D8D5CD',
    artisanRim: '#FFFFFF',
    statusLedOn: '#2563EB',
    backWeightBody: '#D7D3C9',
    backWeightRim: '#FFFFFF',
    waistGroove: '#EFEDE6',
    footPad: '#99948B',
    innerWall: '#ABA89F',
    plate: '#B4B1A8',
    stealthCap: '#C8C6BF',
    stealthLegend: '#2F3238',
    stealthModCap: '#C0BEB6',
    stealthModLegend: '#2F3238',
    stealthAlphaCap: '#D7D5CE',
    stealthAlphaLegend: '#292C32',
    availRestCap: '#FCFBF8',
    availRestLegend: '#12151B',
    auxRestCap: '#D8D6CF',
    auxRestLegend: '#191C22',
    deckFrame: '#C8C5BC',
    deckStep: '#B6B3A9',
    deckLip: '#E5E3DC',
    deckGlassBg: '#F8F6F2',
    deckGlassTint: [0.972, 0.962, 0.942],
    deckSub: '#57534E',
    deckMuted: '#78716C',
    rimTint: [0.98, 0.97, 0.95],
    defaultRimTone: 'mono',
    shadowAlpha: 0.24,
  },
};

/* V14 Google DeepMind 官方四大元素光谱：半透磨砂琉璃宝石键帽 + 清透烟熏/冰透浮空帽 + 双色光谱水晶轴柱 */
var ARTISAN_BY_Z = {
  1: {
    restDarkCap: '#134763',
    restDarkLegend: '#F4FBFF',
    restLightCap: '#92E1FA',
    restLightLegend: '#072436',
    cap: '#203647',
    lightHeroCap: '#B6ECFD',
    legend: '#F7FDFF',
    lightHeroLegend: '#071E2E',
    stem: '#0284C7',
    stemTop: '#BAE6FD',
    led: '#38BDF8',
  }, /* 1 H  · 清透天青冰蓝 */
  2: {
    restDarkCap: '#0E4E4A',
    restDarkLegend: '#F2FFFC',
    restLightCap: '#8BE7D8',
    restLightLegend: '#062B28',
    cap: '#163836',
    lightHeroCap: '#B4F3E8',
    legend: '#F5FFFD',
    lightHeroLegend: '#062422',
    stem: '#0F766E',
    stemTop: '#99F6E4',
    led: '#2DD4BF',
  }, /* 2 He · 501.6nm 翡翠青碧/极光薄荷青 */
  6: {
    restDarkCap: '#1E469E',
    restDarkLegend: '#F6FAFF',
    restLightCap: '#82ADFA',
    restLightLegend: '#081838',
    cap: '#1C2434',
    lightHeroCap: '#B4CEFC',
    legend: '#FAFCFF',
    lightHeroLegend: '#081634',
    stem: '#1D4ED8',
    stemTop: '#67E8F9',
    led: '#3B82F6',
  }, /* 6 C  · Google 官方皇家钴蓝 × 多面冰青虹彩棱镜 */
  10: {
    restDarkCap: '#962E1E',
    restDarkLegend: '#FFF8F5',
    restLightCap: '#FBA080',
    restLightLegend: '#2B0C05',
    cap: '#3E1F1A',
    lightHeroCap: '#FEC4AE',
    legend: '#FFF8F5',
    lightHeroLegend: '#260B05',
    stem: '#F04424',
    stemTop: '#FFC247',
    led: '#FF7849',
  }, /* 10 Ne · 高能纯净珊瑚红橙 -> 液态暖金（零泥棕！） */
  18: {
    restDarkCap: '#2E1C76',
    restDarkLegend: '#F7F5FF',
    restLightCap: '#B29DFC',
    restLightLegend: '#180B38',
    cap: '#261E46',
    lightHeroCap: '#CAC0FE',
    legend: '#F8F6FF',
    lightHeroLegend: '#160A33',
    stem: '#3749E8',
    stemTop: '#C084FC',
    led: '#7C5CFF',
  }, /* 18 Ar · 高贵电光靛紫 × 皇家蓝宝石玻璃 */
};

/* 其余族系低饱和工业金属/矿石色（严禁高饱和糖果色与荧光绿） */
var GROUP_ARTISAN_FALLBACK = {
  alkali: { cap: '#6E3F34', legend: '#FFF8F6', stem: '#C98A72', led: '#E2AC96' },
  alkaline: { cap: '#685132', legend: '#FFFBF5', stem: '#C9A46E', led: '#E2C496' },
  transition: { cap: '#39546B', legend: '#F6FAFD', stem: '#94BCD8', led: '#BAD8EE' },
  'post-transition': { cap: '#3A4654', legend: '#F5F8FC', stem: '#B4C4D4', led: '#D4E0EC' },
  metalloid: { cap: '#3A4C58', legend: '#F6FCFD', stem: '#A8C4D4', led: '#CCE0EC' },
  nonmetal: { cap: '#283654', legend: '#F8FAFC', stem: '#3B82F6', led: '#67E8F9' },
  halogen: { cap: '#4E3F64', legend: '#FBF8FF', stem: '#B49ED4', led: '#D4C4EC' },
  noble: { cap: '#382B78', legend: '#F7F8FD', stem: '#6366F1', led: '#A78BFA' },
  lanthanoid: { cap: '#5E3E4B', legend: '#FFF7F9', stem: '#C494A6', led: '#E0B8C6' },
  actinoid: { cap: '#543C4E', legend: '#FFF7FB', stem: '#B894AE', led: '#D8B8CE' },
};

/* V14 右侧 2×3 AUX-06 品牌光谱 6 槽契约（#0 ORCH 星云紫蓝×暖金渐变阳极金属 + 品牌灯槽与微距透光底裙） */
var DEFAULT_AUX_MODELS = [
  {
    slotIndex: 0,
    id: 'orchestrator',
    shortLabel: 'ORCH',
    subLabel: 'DUAL',
    badgeCode: 'OR',
    accentHex: '#7C5CFF',
    secondaryHex: '#F0B85A',
    available: true,
  },
  {
    slotIndex: 1,
    id: 'flash',
    shortLabel: 'Flash',
    subLabel: 'FAST',
    badgeCode: 'FL',
    accentHex: '#00D4FF',
    secondaryHex: '#67E8F9',
    available: true,
  },
  {
    slotIndex: 2,
    id: 'claude-opus',
    shortLabel: 'Opus',
    subLabel: 'CLD',
    badgeCode: 'OP',
    accentHex: '#E07A48',
    secondaryHex: '#F6B27A',
    available: true,
  },
  {
    slotIndex: 3,
    id: 'claude-sonnet',
    shortLabel: 'Sonnet',
    subLabel: 'CLD',
    badgeCode: 'SN',
    accentHex: '#D97742',
    secondaryHex: '#F4B872',
    available: true,
  },
  {
    slotIndex: 4,
    id: 'gpt-oss',
    shortLabel: 'GPT',
    subLabel: 'OSS',
    badgeCode: 'GP',
    accentHex: '#4FD1C5',
    secondaryHex: '#99F6E4',
    available: true,
  },
  {
    slotIndex: 5,
    id: 'blind',
    shortLabel: '—',
    subLabel: '',
    badgeCode: '06',
    accentHex: '#475569',
    secondaryHex: '#64748B',
    available: false,
  },
];

function normalizeAuxModels(rawList) {
  var result = new Array(AUX_SLOT_COUNT);
  for (var d = 0; d < AUX_SLOT_COUNT; d++) {
    var def = DEFAULT_AUX_MODELS[d];
    result[d] = {
      slotIndex: d,
      id: def.id,
      shortLabel: def.shortLabel,
      subLabel: def.subLabel,
      badgeCode: def.badgeCode,
      accentHex: def.accentHex,
      secondaryHex: def.secondaryHex,
      available: def.available,
    };
  }
  if (!Array.isArray(rawList)) return result;

  /* 若外部显式传入 auxModels 数组，则未覆盖槽位自动降级为精致暗刻金属盲键 */
  for (var k = 0; k < AUX_SLOT_COUNT; k++) {
    result[k] = {
      slotIndex: k,
      id: 'blind-' + k,
      shortLabel: '—',
      subLabel: '',
      badgeCode: '0' + (k + 1),
      accentHex: '#475569',
      secondaryHex: '#64748B',
      available: false,
    };
  }
  for (var i = 0; i < rawList.length && i < 12; i++) {
    var item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    var idx = Number.isFinite(Number(item.slotIndex))
      ? clamp(Math.round(Number(item.slotIndex)), 0, AUX_SLOT_COUNT - 1)
      : (i < AUX_SLOT_COUNT ? i : -1);
    if (idx < 0 || idx >= AUX_SLOT_COUNT) continue;
    var defRef = DEFAULT_AUX_MODELS[idx] || DEFAULT_AUX_MODELS[0];
    var idStr = String(item.id || defRef.id || ('aux-' + idx)).trim();
    var isOrch = idx === 0 && /orch/i.test(idStr + ' ' + String(item.shortLabel || ''));
    var avail = item.available !== undefined ? Boolean(item.available) : true;
    var isPureBlind = /^blind(?:-\d+)?$/i.test(idStr);
    result[idx] = {
      slotIndex: idx,
      id: idStr,
      shortLabel: String(item.shortLabel !== undefined ? item.shortLabel : (isPureBlind ? '—' : defRef.shortLabel)).trim(),
      subLabel: String(item.subLabel !== undefined ? item.subLabel : (isPureBlind ? '' : defRef.subLabel)).trim(),
      badgeCode: String(item.badgeCode !== undefined ? item.badgeCode : (isOrch ? 'OR' : defRef.badgeCode)).trim(),
      accentHex: String(item.accentHex || (isOrch ? '#7C4DFF' : defRef.accentHex)).trim(),
      secondaryHex: String(item.secondaryHex || (isOrch ? '#F59E0B' : defRef.secondaryHex)).trim(),
      available: avail,
    };
  }
  return result;
}

/* ============================================================================
 * 3. 量子化学基态电子排布生成器（覆盖 Z = 1..103 及真实洪特半满/全满特例）
 * ============================================================================ */
var SUPERSCRIPT_DIGITS = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];
var SUBSHELL_SEQUENCE = [
  ['1s', 2], ['2s', 2], ['2p', 6], ['3s', 2], ['3p', 6],
  ['4s', 2], ['3d', 10], ['4p', 6], ['5s', 2], ['4d', 10],
  ['5p', 6], ['6s', 2], ['4f', 14], ['5d', 10], ['6p', 6],
  ['7s', 2], ['5f', 14], ['6d', 10], ['7p', 6],
];
var SHELL_SPECTRO_ORDER = { s: 0, f: 1, d: 2, p: 3 };
var ELECTRON_ANOMALIES = {
  24: '[Ar] 3d⁵ 4s¹',
  29: '[Ar] 3d¹⁰ 4s¹',
  41: '[Kr] 4d⁴ 5s¹',
  42: '[Kr] 4d⁵ 5s¹',
  44: '[Kr] 4d⁷ 5s¹',
  45: '[Kr] 4d⁸ 5s¹',
  46: '[Kr] 4d¹⁰',
  47: '[Kr] 4d¹⁰ 5s¹',
  57: '[Xe] 5d¹ 6s²',
  58: '[Xe] 4f¹ 5d¹ 6s²',
  64: '[Xe] 4f⁷ 5d¹ 6s²',
  78: '[Xe] 4f¹⁴ 5d⁹ 6s¹',
  79: '[Xe] 4f¹⁴ 5d¹⁰ 6s¹',
  89: '[Rn] 6d¹ 7s²',
  90: '[Rn] 6d² 7s²',
  91: '[Rn] 5f² 6d¹ 7s²',
  92: '[Rn] 5f³ 6d¹ 7s²',
  93: '[Rn] 5f⁴ 6d¹ 7s²',
  96: '[Rn] 5f⁷ 6d¹ 7s²',
};

function toSuperscript(num) {
  var s = String(Math.max(0, Math.floor(num)));
  var out = '';
  for (var i = 0; i < s.length; i++) {
    var code = s.charCodeAt(i) - 48;
    out += code >= 0 && code <= 9 ? SUPERSCRIPT_DIGITS[code] : s[i];
  }
  return out;
}

function formatElectronConfiguration(z, numLabel) {
  var nl = String(numLabel || '');
  if (nl === '57-71' || nl === '57–71') return '[Xe] 4f¹⁻¹⁴ 5d⁰⁻¹ 6s²';
  if (nl === '89-103' || nl === '89–103') return '[Rn] 5f⁰⁻¹⁴ 6d⁰⁻² 7s²';
  var zInt = Math.max(1, Math.min(118, Math.round(Number(z) || 6)));
  if (ELECTRON_ANOMALIES[zInt]) return ELECTRON_ANOMALIES[zInt];

  var cores = [
    { z: 86, tag: '[Rn]', skip: 15 },
    { z: 54, tag: '[Xe]', skip: 11 },
    { z: 36, tag: '[Kr]', skip: 8 },
    { z: 18, tag: '[Ar]', skip: 5 },
    { z: 10, tag: '[Ne]', skip: 3 },
    { z: 2, tag: '[He]', skip: 1 },
  ];
  var core = null;
  for (var ci = 0; ci < cores.length; ci++) {
    if (zInt > cores[ci].z) {
      core = cores[ci];
      break;
    }
  }

  var rem = zInt - (core ? core.z : 0);
  var startIdx = core ? core.skip : 0;
  var terms = [];
  for (var si = startIdx; si < SUBSHELL_SEQUENCE.length && rem > 0; si++) {
    var sub = SUBSHELL_SEQUENCE[si];
    var take = Math.min(rem, sub[1]);
    rem -= take;
    terms.push({
      orb: sub[0],
      n: parseInt(sub[0][0], 10),
      lOrder: SHELL_SPECTRO_ORDER[sub[0][1]] || 0,
      count: take,
    });
  }
  terms.sort(function (a, b) {
    return a.n !== b.n ? a.n - b.n : a.lOrder - b.lOrder;
  });
  var parts = core ? [core.tag] : [];
  for (var ti = 0; ti < terms.length; ti++) {
    parts.push(terms[ti].orb + toSuperscript(terms[ti].count));
  }
  return parts.join(' ');
}
