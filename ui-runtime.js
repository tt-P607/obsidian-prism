(function (root, factory) {
  if (typeof module === 'object' && module.exports)
    module.exports = require('./src/utils/ui-runtime-assembler.cjs').compileUiRuntimeFactory();
  else root.__agCsUiMain = factory;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (initialConfig) {
  const VERSION = '1.1.7-beta.6';
  const CODE_HASH = initialConfig?.codeHash || '';
  const existingRuntime = window.__agPrism || window.__agClaudeStyle;
  if (
    existingRuntime &&
    existingRuntime.version === VERSION &&
    (!CODE_HASH || existingRuntime.codeHash === CODE_HASH)
  ) {
    existingRuntime.refreshConfig(initialConfig);
    return;
  }
  const gCln = () => globalThis.__agCsCleanups;
  while (gCln()?.length) {
    try {
      gCln().pop()?.();
    } catch (_err) {
      // Ignore cleanup error during prior runtime teardown.
    }
  }
  for (const fk of ['__agPrism', '__agClaudeStyle', '__agCsI18n']) {
    try {
      window[fk]?.destroy?.();
      delete window[fk];
      delete globalThis[fk];
    } catch (_err) {
      // Ignore stale global deletion failure.
    }
  }

  /* @ui-core:inject */

  const isCssLive = () => lcStarted && ga(de(), 'data-ag-cs-style') === '1';
  const prismRuntimeApi = {
    brand: 'Obsidian Prism',
    version: VERSION,
    codeHash: CODE_HASH,
    flattenCss: flattenMainStyleSheet,
    saveSettingsBatch,
    saveSettingsBatchWithAck,
    refreshConfig(n) {
      const prevCfg = { ...cfg };
      if (isO(n)) {
        if (n.__uiSlice) ensureLiteLocalesShim(n.__uiSlice);
        const ff = !!n[K_FR];
        const ae = +n.__ackEpoch || 0;
        const ce = getWriteEp();
        if (ff && ae > 0 && ae < ce) return false;
        if (ae > epS.a) epS.a = ae;
        if (ae > ce) W[K_WE] = epS.p = ae;
        const pL = ff && !ae && ce > epS.a;
        const cn = expAlias(stripMeta(n));
        if (!pL) {
          baseCfg = { ...baseCfg, ...cn };
          if (n.binding !== undefined) baseCfg.binding = n.binding;
        }
        cfg = loadSettings(baseCfg, ff ? null : cn, ff, pL);
      } else {
        cfg = loadSettings(baseCfg);
      }
      if (lcStarted && !destroyed) restartPollTimer();
      if (!destroyed) {
        syncStrictInputFocus(true);
        syncBatteryPowerGuard(true);
      }
      if (cfg[K_CS] !== false) getTpGuard()?.cancelCompatSeedProbe?.();
      if (isCssLive()) {
        const ch = [...new Set([...O.keys(prevCfg), ...O.keys(cfg)])].filter(
          (k) => prevCfg[k] !== cfg[k] && SJ(prevCfg[k]) !== SJ(cfg[k])
        );
        if (!ch.length && n?.[K_FR]) {
          applyRootAttrs(false);
          return true;
        }
        if (ch.length === 1 && ch[0] === 'themeOverride') {
          dirtyFlags.t = true;
          applyRootAttrs(false);
          scheduleSync();
          return true;
        }
      }
      markAllDirty();
      lastAbsorbedSyncKey = '';
      applyRootAttrs(true);
      runSync(true);
      return true;
    },
    sync(n) {
      if (destroyed) return;
      const thOnly = isO(n) && O.keys(n).length && O.keys(n).every((k) => k === 'themeOverride');
      if (isO(n)) applyLocalPatch(n);
      if (thOnly && isCssLive()) return scheduleSync();
      lastAbsorbedSyncKey = '';
      runSync(true);
      syncDock();
    },
    syncModelState,
    syncHomeStudio() {
      if (destroyed) return;
      resolveHomeStudioCtl();
      if (lcStarted) {
        markAllDirty();
        runSync(true);
      }
    },
    detachHomeStudio: disposeActiveHomeStudio,
    syncTelemetry() {
      if (!destroyed) {
        ensurePulseBridge(true);
        syncAbsorbedModules(true);
      }
    },
    detachTelemetry: detachPulseBridge,
    syncHostEnhancer() {
      if (!destroyed) {
        safe(() => {
          const c = resolveHostEnhancerCtl();
          c.onThemeChange?.(false);
          c.sync?.();
        });
      }
    },
    detachHostEnhancer: disposeActiveHostEnhancer,
    syncAbsorbed: () => syncAbsorbedModules(true),
    getState() {
      const ca = convAuraCtl.getInstance?.();
      const ac = !!ca?.host?.[K_IC];
      const rm = rippleCtl.getMount?.();
      const rmOn = !!rm?.canvas?.[K_IC];
      const tp = getTpGuard();
      return {
        brand: 'Obsidian Prism',
        version: VERSION,
        cfg: normCfg(cfg),
        motionLevel: getMotLvl(),
        lightPreset: getLightPreset(),
        hasThoughtModule: !!getTh(),
        hasOmniModule: !!wp('Omni'),
        hasSidebarStudio: !!wp('Sidebar'),
        hasContextMenu: !!getCtx(),
        hasHostEnhancer: isFn(hostEnhancerCtl?.getDebugState),
        usageRecordsCount: homeStudioCtl.getUsageRecordsCount(),
        hasPanel: homeStudioCtl.hasConnectedPanel(),
        hasRipple: rmOn,
        rippleMode: rmOn ? rm.mode || 'home' : 'off',
        rippleSleeping: !rm || !!rm.sleeping,
        rippleAura: rm ? { ...rm.aura } : null,
        hasConvAura: ac,
        convAuraPhase: ac ? convAuraCtl.advancePhase(pNow()) : 'off',
        convAuraSleeping: !ca || !!ca.sleeping,
        convAuraDrawCount: ca ? ca.drawCount : 0,
        convAuraCanvasSize: ca ? { width: ca.width, height: ca.height } : null,
        convAuraOptics: ca?.lastOptics ? { ...ca.lastOptics } : null,
        hasCrab: !!(msRoot && msRoot[K_IC]),
        hasDualRig: !!msRig,
        hasSmoothCaret: !!qsD('.ag-cs-smooth-caret'),
        hasPulseBridge: !!pbInst?.getDebugState?.()?.attached,
        hasStreamObserver: !!scCtl.hasStreamObserver?.(),
        titleBarOverlay: wMod('__agPrismTitleBarOverlay')?.getLastOverlay?.() || null,
        modelInfo: latestPrimaryModelInfo ? { ...latestPrimaryModelInfo } : null,
        perf: { ...perfStats },
        thirdPartyDiagnostics: tp?.getThirdPartyDiagnostics?.(D, W) ||
          tp?.detectExternalPlugins?.(D, W) || {
            ctx: [],
            i18n: [],
            omni: [],
            coexistB: [],
            mutex: [],
            heavyThemes: [],
          },
      };
    },
    suppressEntryMotion(ms) {
      scCtl.suppressEntryMotion?.(ms);
    },
    destroy: destroyRuntime,
  };
  W.__agPrism = W.__agClaudeStyle = prismRuntimeApi;
  if (de()) {
    startLifecycle();
  } else if (isFn(D.addEventListener)) {
    const onReady = () => {
      if (de()) {
        evOp(D, false, rEv);
        startLifecycle();
      }
    };
    const rEv = [
      ['readystatechange', onReady],
      ['DOMContentLoaded', onReady],
    ];
    evOp(D, true, rEv);
  }
});
