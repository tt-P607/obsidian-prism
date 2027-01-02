// 新增扩展交互通道静态规格表（供 Phase 2 并入 channel-specs.cjs / registry.cjs）
'use strict';

const { defineSpec } = require('./channel-spec.cjs');
const { stdProbe } = require('./channel-specs-assets.cjs');

const ADDON_CHANNEL_SPECS = Object.freeze([
  defineSpec({
    id: 'convReorder',
    channelNumber: 31,
    order: 310,
    tier: 'addon',
    topLevelPack: true,
    label: 'Sidebar Conversation Drag-to-Reorder',
    configKeys: ['convReorder'],
    files: [
      'vendor/conv-reorder/conv-reorder-client.js',
    ],
    mountGlobal: '__agPrismConvReorder',
    respectSkippedByLiveCfg: true,
    tracksSkippedNonHost: true,
    budgetBytes: 32 * 1024,
    probeLines: stdProbe(
      'hasConvReorder',
      'convReorderCodeHash',
      '__agPrismConvReorder',
      "!$g.getDebugState?.()?.destroyed && $g.getStatus?.()?.status !== 'destroyed'"
    ),
    fieldOverrides: {
      skippedField: 'convReorderSkipped',
      cdpShouldFn: 'shouldEnableConvReorder',
      cdpBuildFn: 'buildConvReorderExpression',
      cdpRemoveConst: 'CONV_REORDER_REMOVE_EXPRESSION',
    },
    defaultShouldEnable: (cfg) => cfg?.convReorder !== 'off' && cfg?.convReorder !== false,
    cfgSig: (cfg) => (cfg?.convReorder === 'off' || cfg?.convReorder === false ? 'off' : 'on'),
  }),
  defineSpec({
    id: 'holidaySnow',
    channelNumber: 32,
    order: 320,
    tier: 'runtime',
    topLevelPack: true,
    label: 'Holiday Snow Enhancer',
    configKeys: ['themeId', 'motionLevel'],
    files: [
      'src/runtime/holiday-snow-shed-fx.js',
      'src/runtime/holiday-snow-enhancer.js',
    ],
    mountGlobal: '__agPrismSnowEnhancerFactory',
    respectSkippedByLiveCfg: true,
    tracksSkippedNonHost: true,
    budgetBytes: 24 * 1024,
    probeLines: stdProbe(
      'hasHolidaySnow',
      'holidaySnowCodeHash',
      '__agPrismSnowEnhancerFactory',
      'true'
    ),
    fieldOverrides: {
      skippedField: 'holidaySnowSkipped',
      cdpShouldFn: 'shouldEnableHolidaySnow',
      cdpBuildFn: 'buildHolidaySnowExpression',
      cdpRemoveConst: 'HOLIDAY_SNOW_REMOVE_EXPRESSION',
    },
    defaultShouldEnable: (cfg) => (!cfg?.themeId || cfg.themeId === 'classic') && cfg?.motionLevel !== 'off',
    cfgSig: (cfg) => ((!cfg?.themeId || cfg.themeId === 'classic') && cfg?.motionLevel !== 'off' ? 'on' : 'off'),
  }),
]);

module.exports = { ADDON_CHANNEL_SPECS };
