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
    budgetBytes: 24 * 1024,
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
]);

module.exports = { ADDON_CHANNEL_SPECS };
