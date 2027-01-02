/* Obsidian Prism — On-Demand 3D Periodic Model Picker Controller */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module && typeof module.exports === 'object') {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.__agPrismPeriodicPickerFactory = api;
  }
  if (typeof globalThis === 'object' && globalThis) {
    globalThis.__agPrismPeriodicPickerFactory = api;
  }
  if (typeof window === 'object' && window) {
    window.__agPrismPeriodicPickerFactory = api;
  }
})(
  typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this,
  function () {
    'use strict';

    /* @periodic-picker:top */

    /* Main Controller Factory */

    function mountPeriodicPicker(options) {
      var opts = options && typeof options === 'object' ? options : {};
      var root = opts.root || (typeof window !== 'undefined' ? window : globalThis);
      var doc = opts.doc || (root && root.document) || (typeof document !== 'undefined' ? document : null);
      var initialMode = opts.mode === 'off' ? 'off' : 'on';
      var requestedStageMode =
        opts.initialStageMode === 'fullscreen' || opts.stageMode === 'fullscreen' ? 'fullscreen' : 'drawer';

      var audioFx = resolveAudioFxModule(root) || defaultAudioFx;
      var catalog = resolveModelCatalogModule(root) || defaultCatalog;
      var hostBridge = resolveHostBridgeModule(root) || defaultHostBridge;
      var orchLiveBadge = resolveSiblingModule(root, ['__agPeriodicOrchLiveBadge'], './orch-live-badge.js');
      var bentoUi = resolveBentoUiModule(root) || defaultBentoUi;
      var i18n9Mod = resolvePeriodicI18n9Loc(root) || defaultI18n9;

      var ROOT_ID = bentoUi.ROOT_ID || 'ag-prism-periodic-picker-root';
      var ROOT_MARKER_ATTR = bentoUi.ROOT_MARKER_ATTR || 'data-ag-prism-periodic-picker';
      var ELEMENTS_90 = catalog.ELEMENTS_90 || [];
      var SLOT_BY_Z = catalog.SLOT_BY_Z || new Map();
      var GROUP_META = catalog.GROUP_META || {};
      var ELEMENT_LORE = catalog.ELEMENT_LORE || {};
      var ELEMENT_SPEC_PROFILES = catalog.ELEMENT_SPEC_PROFILES || {};
      var EFFORT_ORDER = catalog.EFFORT_ORDER || ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
      var EFFORT_NORM_MAP = catalog.EFFORT_NORM_MAP || {};
      var EFFORT_LABELS = catalog.EFFORT_LABELS || {};
      var AUX_PAGE_SIZE = catalog.AUX_PAGE_SIZE || 6;
      var EXCLUDED_FAMILY_RE = catalog.EXCLUDED_FAMILY_RE || hostBridge.EXCLUDED_FAMILY_RE;

      var mkEl = bentoUi.mkEl;
      var setStyleVar = bentoUi.setStyleVar;
      var safeRemove = bentoUi.safeRemove;
      var markPeriodicOwnedRoot =
        typeof bentoUi.markPeriodicOwnedRoot === 'function' ? bentoUi.markPeriodicOwnedRoot : function (el) { return el; };

      var setTimer = root && typeof root.setTimeout === 'function' ? root.setTimeout.bind(root) : setTimeout;
      var clearTimer = root && typeof root.clearTimeout === 'function' ? root.clearTimeout.bind(root) : clearTimeout;
      var setIntervalFn =
        root && typeof root.setInterval === 'function'
          ? root.setInterval.bind(root)
          : typeof setInterval === 'function'
          ? setInterval
          : null;
      var clearIntervalFn =
        root && typeof root.clearInterval === 'function'
          ? root.clearInterval.bind(root)
          : typeof clearInterval === 'function'
          ? clearInterval
          : null;
      function isHostModelTriggerLocked(triggerBtn) {
        if (typeof hostBridge.isModelTriggerLocked === 'function') {
          return Boolean(hostBridge.isModelTriggerLocked(triggerBtn, doc));
        }
        return false;
      }
      var reqRaf =
        root && typeof root.requestAnimationFrame === 'function'
          ? root.requestAnimationFrame.bind(root)
          : typeof requestAnimationFrame === 'function'
          ? requestAnimationFrame
          : null;
      var cancelRaf =
        root && typeof root.cancelAnimationFrame === 'function'
          ? root.cancelAnimationFrame.bind(root)
          : typeof cancelAnimationFrame === 'function'
          ? cancelAnimationFrame
          : null;

      /* Clean up any pre-existing singleton instance before mounting */
      if (root && root.__agPrismPeriodicPicker && typeof root.__agPrismPeriodicPicker.destroy === 'function') {
        try {
          root.__agPrismPeriodicPicker.destroy();
        } catch (e) {}
      }

      if (initialMode === 'off') {
        return buildOffController({
          root: root,
          doc: doc,
          bentoUi: bentoUi,
          hostBridge: hostBridge,
          requestedStageMode: requestedStageMode,
          mountPeriodicPicker: mountPeriodicPicker,
        });
      }

      /* @periodic-picker:mount */

      activate();
      finalizePeriodicPickerMount();
      return instanceApi;
    }

    return Object.assign(
      { mountPeriodicPicker: mountPeriodicPicker, createPeriodicModelPickerController: mountPeriodicPicker },
      defaultCatalog,
      defaultHostBridge,
      defaultBentoUi,
      defaultAudioFx
    );
  }
);
