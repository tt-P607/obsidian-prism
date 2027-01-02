// Declarative single source of truth for all 100 CONFIG_SCHEMA keys (+ nested features).
// Drives build-time Ch20 Dock constants, reset/export policies, honest external-theme yield UI,
// parent-child search/render dependencies, and automated validity matrix gates.
'use strict';

const { CONFIG_SCHEMA, DEFAULT_CONFIG, FRESH_INSTALL_CONFIG_VERSION } = require('./schema.cjs');

const SETTING_KINDS = Object.freeze([
  'user',
  'composite',
  'alias',
  'internal-state',
  'internal-map',
  'platform-only',
  'retired',
]);

const ui = (tab, subtab, section, fieldId, titleI18nKey) =>
  Object.freeze({ tab, subtab: subtab || '', section: section || '', fieldId: fieldId || '', titleI18nKey: titleI18nKey || '' });

const PASS = Object.freeze({ mode: 'pass', capability: '' });
const classicOnly = (capability) => Object.freeze({ mode: 'classic-only', capability });
const partialYield = (capability) => Object.freeze({ mode: 'partial', capability });

function defUser(tab, subtab, section, titleI18nKey, extra = {}) {
  return Object.freeze({
    kind: 'user',
    ui: ui(tab, subtab, section, extra.fieldId || '', titleI18nKey),
    deps: Object.freeze(extra.deps || []),
    themeYield: extra.themeYield || PASS,
    resetPolicy: extra.resetPolicy || 'reset',
    ...(Object.hasOwn(extra, 'resetValue') ? { resetValue: extra.resetValue } : null),
    showInModified: extra.showInModified !== false,
    ...(extra.embeddedWriters ? { embeddedWriters: Object.freeze(extra.embeddedWriters) } : null),
  });
}

function defComposite(compositeOf, tab, subtab, section, fieldId, titleI18nKey, extra = {}) {
  return Object.freeze({
    kind: 'composite',
    compositeOf,
    ui: ui(tab, subtab, section, fieldId, titleI18nKey),
    deps: Object.freeze([]),
    themeYield: extra.themeYield || PASS,
    resetPolicy: 'reset',
    showInModified: extra.showInModified !== false,
  });
}

function defAlias(aliasOf) {
  return Object.freeze({
    kind: 'alias',
    aliasOf,
    ui: null,
    deps: Object.freeze([]),
    themeYield: PASS,
    resetPolicy: 'reset',
    showInModified: false,
  });
}

function defNonUser(kind, extra = {}) {
  return Object.freeze({
    kind,
    ui: null,
    deps: Object.freeze([]),
    themeYield: extra.themeYield || PASS,
    resetPolicy: extra.resetPolicy || 'keep',
    showInModified: false,
    note: extra.note || '',
  });
}

const RAW_META = {
  // === Appearance & Themes (37 keys) ===
  language: defUser('system', 'general', 'sys-general', 'dock.sys.language'),
  lang: defAlias('language'),
  themeId: defUser('themes', '', 'themes-pack', 'appThemeId'),
  themeAutoUpdate: defUser('themes', '', 'themes-pack', 'appThemeAutoUpdate'),
  borealisHomePreset: defUser('themes', 'borealis', 'themes-pack', 'appBorealisHomePreset'),
  themeOverride: defUser('appearance', '', 'appearance-theme', 'appThemeMode', { embeddedWriters: ['theme-toggle.js'] }),
  palette: defUser('themes', 'classic', 'classic-colors', 'appPalette'),
  preAstraPalette: defNonUser('internal-state', { resetPolicy: 'reset', note: 'Saved Classic palette for Ad Astra synergy restore' }),
  lightPreset: defUser('themes', 'classic', 'classic-colors', 'appLightPreset'),
  darkAura: defUser('themes', 'classic', 'classic-colors', 'appDarkAura'),
  darkAuraStyle: defUser('themes', 'classic', 'classic-colors', 'appDarkAuraStyle'),
  accentTone: defUser('themes', 'classic', 'classic-colors', 'appAccentTone'),
  cornerStyle: defUser('themes', 'classic', 'classic-colors', 'appCornerStyle'),
  logoInk: defUser('themes', 'classic', 'classic-colors', 'appLogoInk'),
  motionLevel: defUser('appearance', '', 'appearance-advanced', 'appMotionLevel'),
  performanceMode: defUser('appearance', '', 'appearance-advanced', 'appPerfMode'),
  ignoreReducedMotion: defUser('appearance', '', 'appearance-advanced', 'appIgnoreReducedMotion'),
  targetFps: defUser('appearance', '', 'appearance-advanced', 'appTargetFps'),
  batterySaver: defUser('appearance', '', 'appearance-advanced', 'appBatterySaver'),
  homeLayout: defUser('appearance', '', 'appearance-advanced', 'appHomeLayout', { themeYield: classicOnly('homeStudio') }),
  homeMode: defAlias('homeLayout'),
  homeRipple: defUser('appearance', '', 'appearance-advanced', 'appHomeRipple', { themeYield: classicOnly('homeEffects') }),
  homeGlow: defUser('appearance', '', 'appearance-advanced', 'appHomeGlow', { themeYield: classicOnly('homeEffects') }),
  convRipple: defUser('appearance', '', 'appearance-advanced', 'appConvRipple', { themeYield: classicOnly('convEffects') }),
  ripple: defAlias('homeRipple'),
  ambientIntensity: defUser('appearance', '', 'appearance-theme', 'appAmbient', { themeYield: classicOnly('convEffects') }),
  userBubbleStyle: defUser('appearance', '', 'appearance-atmosphere', 'appUserBubbleStyle', { themeYield: classicOnly('visualAccents') }),
  permissionIconTone: defUser('appearance', '', 'appearance-atmosphere', 'appPermissionIconTone', { themeYield: classicOnly('visualAccents') }),
  spinnerTone: defUser('appearance', '', 'appearance-atmosphere', 'appSpinnerTone'),
  titlebarIconBlend: defUser('appearance', '', 'appearance-atmosphere', 'appTitlebarIconBlend'),
  chatFont: defUser('appearance', '', 'appearance-typo', 'appChatFont'),
  chatFontCustom: defUser('appearance', '', 'appearance-typo', 'appChatFontCustom', { deps: [{ parent: 'chatFont', activeWhen: 'custom' }] }),
  chatFontWeight: defUser('appearance', '', 'appearance-typo', 'appChatFontWeight'),
  uiFontSize: defUser('appearance', '', 'appearance-typo', 'appUiFontSize'),
  uiFont: defUser('appearance', '', 'appearance-custom-assets', 'appUiFont'),
  uiFontCustom: defUser('appearance', '', 'appearance-custom-assets', 'appUiFontCustom', { deps: [{ parent: 'uiFont', activeWhen: 'custom' }] }),
  codeFont: defUser('appearance', '', 'appearance-typo', 'appCodeFont'),
  codeFontCustom: defUser('appearance', '', 'appearance-typo', 'appCodeFontCustom', { deps: [{ parent: 'codeFont', activeWhen: 'custom' }] }),
  codeLigatures: defUser('appearance', '', 'appearance-advanced', 'appCodeLigatures'),
  terminalFont: defUser('appearance', '', 'appearance-custom-assets', 'appTerminalFont'),
  terminalFontCustom: defUser('appearance', '', 'appearance-custom-assets', 'appTerminalFontCustom', { deps: [{ parent: 'terminalFont', activeWhen: 'custom' }] }),
  customCss: defUser('appearance', '', 'appearance-custom-assets', 'appCustomCss'),

  // === Workspace (30 keys incl. convReorder) ===
  telemetryModule: defUser('workspace', 'telemetry', 'telemetry', 'wsTelModule'),
  telemetryQuotaMode: defUser('workspace', 'telemetry', 'telemetry', 'wsTelQuota', { deps: [{ parent: 'telemetryModule', offWhen: 'off' }] }),
  telemetryVialMode: defUser('workspace', 'telemetry', 'telemetry', 'wsTelVialMode', { deps: [{ parent: 'telemetryModule', offWhen: 'off' }], embeddedWriters: ['pulse-vial-runtime.js'] }),
  telemetryPassiveQuotaOnly: defUser('workspace', 'telemetry', 'telemetry', 'wsTelPassiveQuota', { deps: [{ parent: 'telemetryModule', offWhen: 'off' }] }),
  telemetrySpeedCard: defUser('workspace', 'telemetry', 'telemetry', 'wsTelSpeedCard', { deps: [{ parent: 'telemetryModule', offWhen: 'off' }] }),
  telemetryMetrics: defUser('workspace', 'telemetry', 'telemetry', 'wsTelMetrics', { deps: [{ parent: 'telemetryModule', offWhen: 'off' }] }),
  telemetryCardOrder: defUser('workspace', 'telemetry', 'telemetry', 'wsTelCardOrder', { deps: [{ parent: 'telemetryModule', offWhen: 'off' }], embeddedWriters: ['pulse-vial-runtime.js'] }),
  contextGuard: defUser('workspace', 'telemetry', 'context-guard', 'wsContextGuard'),
  compactThreshold: defUser('workspace', 'telemetry', 'context-guard', 'wsCompactThreshold', { deps: [{ parent: 'contextGuard', offWhen: 'off' }], embeddedWriters: ['context-guard-client.js'] }),
  periodicModelPicker: defUser('workspace', 'models', 'models', 'wsPickerMode'),
  effortSliderModule: defUser('workspace', 'models', 'models', 'wsEffortModule', { themeYield: partialYield('effortCrystal') }),
  effortMemory: defUser('workspace', 'models', 'models', 'wsEffortMemory', { deps: [{ parents: ['effortSliderModule', 'periodicModelPicker'], offWhenAll: 'off' }] }),
  composerRestyle: defUser('workspace', 'models', 'composer', 'wsComposerRestyle', { themeYield: classicOnly('composerVisual') }),
  composer: defAlias('composerRestyle'),
  composerPrismRim: defUser('workspace', 'models', 'composer', 'wsComposerPrismRim', { deps: [{ parent: 'composerRestyle', offWhen: false }], themeYield: classicOnly('composerVisual') }),
  placeholderStyle: defUser('workspace', 'models', 'composer', 'wsPlaceholderStyle', { deps: [{ parent: 'composerRestyle', offWhen: false }], themeYield: classicOnly('composerVisual') }),
  promptStyle: defAlias('placeholderStyle'),
  smoothCaret: defUser('workspace', 'models', 'composer', 'wsSmoothCaret', { themeYield: classicOnly('composerVisual') }),
  composerDrafts: defUser('workspace', 'models', 'composer', 'wsComposerDrafts'),
  scrollBottomMotion: defUser('workspace', 'models', 'interact', 'wsScrollMotion'),
  contextMenu: defUser('workspace', 'models', 'interact', 'wsContextMenu'),
  inlineDiff: defUser('workspace', 'models', 'interact', 'wsInlineDiff'),
  strictInputFocus: defUser('workspace', 'models', 'interact', 'wsStrictInputFocus'),
  sidebarRestyle: defUser('workspace', 'sidebar', 'sidebar', 'wsSidebarRestyle', { themeYield: classicOnly('sidebarVisual') }),
  sidebar: defAlias('sidebarRestyle'),
  sidebarCompact: defUser('workspace', 'sidebar', 'sidebar', 'wsSidebarCompact', { deps: [{ parent: 'sidebarRestyle', offWhen: false }], themeYield: classicOnly('sidebarVisual') }),
  sidebarNavFold: defUser('workspace', 'sidebar', 'sidebar', 'wsSidebarNavFold', { deps: [{ parent: 'sidebarRestyle', offWhen: false }] }),
  convReorder: defUser('workspace', 'sidebar', 'sidebar', 'wsConvReorder'),
  projectPartitions: defUser('workspace', 'sidebar', 'sidebar', 'wsProjectPartitions'),
  omniModule: defUser('workspace', 'sidebar', 'sidebar', 'wsOmniModule'),
  linkTarget: defUser('workspace', 'sidebar', 'sidebar', 'wsLinkTarget', { deps: [{ parent: 'omniModule', offWhen: 'off' }] }),
  sidebarStudio: defUser('workspace', 'sidebar', 'sidebar', 'wsSidebarStudio'),
  sidePanelVerticalTabs: defUser('workspace', 'sidebar', 'sidebar', 'wsSidePanelVtabs'),

  // === Mascot, AI, System & Modules ===
  mascot: defUser('mascot', '', 'mascot-squad', 'masGrpRoster', { themeYield: classicOnly('supportsMascot') }),
  thoughtTranslate: defUser('ai', '', 'ai-bindings-section', 'dock.ai.thoughtTranslator'),
  thoughtTrigger: defUser('ai', '', 'ai-bindings-section', 'dock.ai.thoughtTrigger', { deps: [{ parent: 'thoughtTranslate', activeWhen: 'ai' }] }),
  thoughtView: defUser('ai', '', 'ai-bindings-section', 'dock.ai.thoughtView', { deps: [{ parent: 'thoughtTranslate', activeWhen: 'ai' }], embeddedWriters: ['thought-settings-ui.js'] }),
  promptEnhancer: defUser('ai', '', 'ai-bindings-section', 'dock.ai.promptEnhancer'),
  hostLocalization: defUser('system', 'general', 'sys-general', 'dock.sys.hostLocalization'),
  autoUpdate: defUser('system', 'general', 'sys-general', 'dock.sys.autoUpdate'),
  updateChannel: defUser('system', 'general', 'sys-general', 'dock.sys.updateChannel'),
  autoArchiveOnExit: defUser('system', 'general', 'sys-general', 'dock.sys.autoArchiveOnExit'),
  pollIntervalMs: defUser('system', 'general', 'sys-general', 'sysPollInterval'),
  storageGuard: defUser('system', 'general', 'sys-general', 'sysStorageGuard'),
  hostPerf: defUser('system', 'general', 'sys-general', 'sysHostPerf'),
  autoPromptCdpRelaunch: defUser('system', 'general', 'sys-general', 'dock.sys.autoPromptRelaunch', {
    resetPolicy: 'reset',
    resetValue: true,
    showInModified: true,
  }),
  showDownloadableContent: defUser('system', 'modules', 'dlc', 'sysShowDlcToggle'),
  hiddenDockTabs: defUser('system', 'modules', 'modules', 'sysModulesTitle'),
  prismDockPinned: defUser('system', 'general', 'dock-header', 'actPin'),

  // === Composite Module Suite (codexSuite) ===
  codexFlow: defComposite('codexSuite', 'system', 'modules', 'modules-suite', 'codexSuite', 'modTitleCodexSuite'),
  sideStage: defComposite('codexSuite', 'system', 'modules', 'modules-suite', 'codexSuite', 'modTitleSideStage'),
  nativeSkin: defComposite('codexSuite', 'system', 'modules', 'modules-suite', 'codexSuite', 'modTitleNativeSkin'),

  // === Non-UI Internal / Platform / Retired ===
  configVersion: defNonUser('internal-state', { resetPolicy: 'keep', note: 'Schema version marker (v1 legacy vs v2 fresh install)' }),
  compatSeeded: defNonUser('internal-state', { resetPolicy: 'keep', note: 'One-shot third-party plugin conflict detection marker' }),
  autoRelaunchOnBareLaunch: defNonUser('platform-only', { resetPolicy: 'keep', note: 'macOS-only bare-launch guard preference (LaunchGuard.swift)' }),
  effortMemoryMap: defNonUser('internal-map', { resetPolicy: 'keep', note: 'Per-model reasoning effort memory written by Ch8/Ch14' }),
  themePrefs: defNonUser('internal-map', { resetPolicy: 'keep', note: 'External theme private preferences written by Ch30 __agPrismThemePackSetPref' }),
  sideStageMiniPod: defNonUser('retired', { resetPolicy: 'keep', note: 'Retired in favor of native Antigravity 2.39.0 floating composer (side-stage-client.js:562)' }),
};

// Enrich every metadata record directly from CONFIG_SCHEMA so defaults & boolMode never diverge.
const SETTINGS_META = Object.freeze(
  Object.fromEntries(
    Object.keys(CONFIG_SCHEMA).map((key) => {
      const schemaSpec = CONFIG_SCHEMA[key];
      const base = RAW_META[key];
      if (!base) {
        throw new Error(`settings-meta.cjs missing metadata entry for CONFIG_SCHEMA key "${key}"`);
      }
      const boolMode = schemaSpec.strictBoolean
        ? 'strictBoolean'
        : schemaSpec.stringBoolMode || (schemaSpec.type === 'boolean' ? 'notOff' : null);
      const effectiveUi = base.ui
        ? Object.freeze({
            ...base.ui,
            fieldId: base.ui.fieldId || key,
          })
        : null;
      return [
        key,
        Object.freeze({
          key,
          type: schemaSpec.type,
          optional: Boolean(schemaSpec.optional),
          dockOnly: Boolean(schemaSpec.dockOnly),
          defaultValue: Object.hasOwn(DEFAULT_CONFIG, key) ? DEFAULT_CONFIG[key] : (Object.hasOwn(base, 'resetValue') ? base.resetValue : undefined),
          boolMode,
          ...base,
          ui: effectiveUi,
        }),
      ];
    })
  )
);

const SETTINGS_META_KEYS = Object.freeze(Object.keys(SETTINGS_META));

function getSettingMeta(key) {
  return Object.hasOwn(SETTINGS_META, key) ? SETTINGS_META[key] : null;
}

function getResettableKeys() {
  return SETTINGS_META_KEYS.filter((key) => SETTINGS_META[key].resetPolicy === 'reset');
}

function getProtectedAssetKeys() {
  return SETTINGS_META_KEYS.filter((key) => SETTINGS_META[key].resetPolicy === 'keep');
}

function getSkipModifiedKeys() {
  return SETTINGS_META_KEYS.filter((key) => !SETTINGS_META[key].showInModified);
}

/**
 * Build a minimal, serializable metadata slice injected into Ch20 Prism Dock at build time.
 * Keeps Ch20 well within dual-track budget while eliminating duplicated tables across dock-*.js.
 */
function buildDockMetaSlice() {
  const defaults = {};
  const optionalDefaults = {};
  const strictOnBoolKeys = [];
  const onOffEnumKeys = [];
  const skipModifiedKeys = [];
  const routesByDest = {};
  const titleI18n = {};

  for (const key of SETTINGS_META_KEYS) {
    const meta = SETTINGS_META[key];
    const schemaSpec = CONFIG_SCHEMA[key];
    if (Object.hasOwn(DEFAULT_CONFIG, key)) {
      defaults[key] = DEFAULT_CONFIG[key];
    } else if (Object.hasOwn(meta, 'resetValue')) {
      optionalDefaults[key] = meta.resetValue;
    }
    if (schemaSpec.stringBoolMode === 'strictOn') {
      strictOnBoolKeys.push(key);
    }
    if (schemaSpec.coerceBoolToOnOff) {
      onOffEnumKeys.push(key);
    }
    if (!meta.showInModified) {
      skipModifiedKeys.push(key);
    }
    if (meta.ui) {
      const dest =
        meta.ui.fieldId && meta.ui.fieldId !== key
          ? `${meta.ui.tab}/${meta.ui.subtab || ''}/${meta.ui.fieldId}`
          : meta.ui.subtab
            ? `${meta.ui.tab}/${meta.ui.subtab}`
            : meta.ui.tab;
      routesByDest[dest] = routesByDest[dest] ? `${routesByDest[dest]} ${key}` : key;
      if (meta.ui.titleI18nKey) {
        titleI18n[key] = meta.ui.titleI18nKey;
      }
    }
  }

  return {
    v: FRESH_INSTALL_CONFIG_VERSION,
    defaults,
    optionalDefaults,
    strictOnBoolKeys,
    onOffEnumKeys,
    skipModifiedKeys,
    routesByDest,
    titleI18n,
  };
}

function validateSettingsMetaAgainstSchema(schemaModule = null) {
  const targetSchema = schemaModule?.CONFIG_SCHEMA || CONFIG_SCHEMA;
  const errors = [];
  const schemaKeys = Object.keys(targetSchema);
  const metaKeys = Object.keys(RAW_META);

  for (const k of schemaKeys) {
    if (!Object.hasOwn(RAW_META, k)) errors.push(`Missing settings-meta entry for schema key "${k}"`);
  }
  for (const k of metaKeys) {
    if (!Object.hasOwn(targetSchema, k)) errors.push(`Extra settings-meta entry "${k}" not in CONFIG_SCHEMA`);
  }
  for (const k of SETTINGS_META_KEYS) {
    const m = SETTINGS_META[k];
    if (!SETTING_KINDS.includes(m.kind)) errors.push(`Invalid kind "${m.kind}" for "${k}"`);
    if (m.kind === 'user' || m.kind === 'composite') {
      if (!m.ui || !m.ui.tab || !m.ui.titleI18nKey) {
        errors.push(`User/composite setting "${k}" must declare ui.tab and ui.titleI18nKey`);
      }
    }
    if (m.kind === 'alias' && (!m.aliasOf || !Object.hasOwn(targetSchema, m.aliasOf))) {
      errors.push(`Alias "${k}" references unknown primary key "${m.aliasOf}"`);
    }
  }
  return { ok: errors.length === 0, errors };
}

module.exports = {
  SETTING_KINDS,
  SETTINGS_META,
  SETTINGS_META_KEYS,
  getSettingMeta,
  getResettableKeys,
  getProtectedAssetKeys,
  getSkipModifiedKeys,
  buildDockMetaSlice,
  validateSettingsMetaAgainstSchema,
};
