// Sidebar Studio Channel 3 Client (Code native + Chat workspace) — modular assembly entry
(function (root) {
  'use strict';

  const W = root || (typeof window !== 'undefined' ? window : globalThis);
  if (!W || typeof document === 'undefined') return;

  const SIDEBAR_STUDIO_CLIENT_V2 = '2.4.0';
  const STYLE_ID = 'ag-prism-sidebar-studio-css';
  const ROOT_ATTR = 'data-ag-prism-sidebar-owned';
  const NO_TR_ATTRS = [['translate', 'no'], ['data-no-translate', 'true'], ['data-ag-localization-skip', 'true'], ['data-agy-no-translate', 'true'], ['data-antigravity-zh-skip', '1'], ['data-agi18n-ignore', 'true']];
  function markOwnedRoot(n) {
    if (n && n.setAttribute) { n.setAttribute(ROOT_ATTR, '1'); for (const [k, v] of NO_TR_ATTRS) n.setAttribute(k, v); }
    return n;
  }

  function createSidebarStudioV2() {
    let P = null;
    let sbState = null;
    try {
      P = W.__agPrismSidebarParts;
      if (!P || !P.assets || typeof P.createHelpers !== 'function') {
        throw new Error('Sidebar Studio modules missing');
      }
      const assets = P.assets;
      const helpers = P.createHelpers(assets);
      const {
        DEFAULT_GEMINI_MODELS,
      } = assets;
      const { runGuarded } = helpers;

      const S = {
        destroyed: false,
        currentCfg: {},
        currentMeta: null,
        reqSeq: 1,
        rpcQueue: Promise.resolve(),
        snapshot: null,
        catalogItems: [],
        codeWorkspacePaths: [],
        liveGeminiModels: DEFAULT_GEMINI_MODELS.slice(),
        searchOpen: false,
        searchQuery: '',
        searchComposing: false,
        inlineFolderOpen: false,
        inlineBoxOpen: false,
        archivedOpen: false,
        multiSelectMode: false,
        draggingCid: null,
        pendingAttachments: [],
        composerText: '',
        sendingFirst: false,
        lastSyncCatalogSig: '',
        lastRenderedMode: 'code',
        lastNavigatedRoute: '',
        selectedModel: 'Gemini 4 Neon',
        selectedEffort: 'High',
        greetingSeed: Math.floor(Math.random() * 100),
        activePopover: null,
        activeModal: null,
        toastTimer: null,
        canvasFadeTimer: null,
        composerChipTimer: null,
        syncTimer: null,
        probeTimer: null,
        probeAttempts: 0,
        cachedStartCascadeStage: null,
        activePopoverAnchor: null,
        lastChatListRenderSig: '',
      };

      const selectedBatchIds = new Set();
      const MAX_BOUNDED_MAP_ENTRIES = 256;
      function setBoundedMapEntry(map, key, value) {
        if (!map || key == null) return;
        if (map.has(key)) map.delete(key);
        map.set(key, value);
        if (map.size > MAX_BOUNDED_MAP_ENTRIES) {
          const oldestKey = map.keys().next().value;
          if (oldestKey !== undefined) map.delete(oldestKey);
        }
      }
      const sessionModelOverrides = new Map();
      const hostCapabilities = { plugins: [], mcps: [], loaded: false, loading: null, lastLoadedAt: 0 };
      const host = { store: null, psp: null, services: null, lsWrapper: null, origWrapperSend: null, origRawSend: null, patchedWrapper: null, patchedRawLs: null, router: null, windowConfig: null, agentMgr: null, unsubStore: null, unsubRouter: null, navEl: null, nativeListEl: null, parkedNativeNodes: [], modeDockEl: null, modeDockRefs: null, chatPaneEl: null, chatPaneRefs: null, chatHomeEl: null, chatHomeHostEl: null, chatHomeHostPrevPos: null, composerChipEl: null, topbarActsEl: null, pendingFirstAttachments: [], engaged: false, circuitTripped: false, reservedMap: new Map(), deliveredMap: new Map() };
      const F = Object.create(null);

      const ctx = {
        W, S, F, SIDEBAR_STUDIO_CLIENT_V2, markOwnedRoot, STYLE_ID, ROOT_ATTR, NO_TR_ATTRS,
        host, hostCapabilities, selectedBatchIds, sessionModelOverrides,
        MAX_BOUNDED_MAP_ENTRIES, setBoundedMapEntry,
        ...assets,
        ...helpers,
      };

      P.registerUiI18nModels(ctx);
      P.registerChatIsolation(ctx);
      P.registerHostRpcOps(ctx);
      P.registerSlotsAndChrome(ctx);
      P.registerPolicyAndAttachments(ctx);
      P.registerPaneDock(ctx);
      P.registerModalsAndMenus(ctx);
      P.registerListRenderer(ctx);
      P.registerHomeRenderer(ctx);
      sbState = { S, F, host, hostCapabilities, selectedBatchIds, sessionModelOverrides, runGuarded };
    } finally {
      try { delete W.__agPrismSidebarParts; } catch {}
    }
    const { S, F, host, hostCapabilities, selectedBatchIds, sessionModelOverrides, runGuarded } = sbState;

    const onDocClick = () => F.closePopover();
    const matchChatRunningModelTrigger = (e) => {
      if (S.destroyed || !S.snapshot || S.snapshot.activeMode !== 'chat') return null;
      const curView = S.snapshot.currentView || '/';
      const mCid = curView.match(/^\/c\/([^/?#]+)/);
      if (!mCid) return null;
      const target = e && e.target;
      const trig = target && typeof target.closest === 'function'
        ? target.closest('#antigravity\\.agentSidePanelInputBox [data-testid="model-selector-trigger"]')
        : null;
      if (!trig) return null;
      return { trig, cid: decodeURIComponent(mCid[1]) };
    };
    const stopHostEvt = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    };
    const onDocModelPointerCapture = (e) => {
      if (!e || (e.button !== undefined && e.button !== 0)) return;
      const hit = matchChatRunningModelTrigger(e);
      if (!hit) return;
      stopHostEvt(e);
    };
    const onDocModelTriggerCapture = (e) => {
      if (!e || (e.button !== undefined && e.button !== 0)) return;
      const hit = matchChatRunningModelTrigger(e);
      if (!hit) return;
      stopHostEvt(e);
      F.openModelMenu(hit.trig, { runningSession: true, cascadeId: hit.cid });
    };
    const onDocModelKeyCapture = (e) => {
      if (!e || (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'ArrowDown')) return;
      const hit = matchChatRunningModelTrigger(e);
      if (!hit) return;
      stopHostEvt(e);
      F.openModelMenu(hit.trig, { runningSession: true, cascadeId: hit.cid });
    };
    const onDocKeydown = (e) => {
      if (e && e.key === 'Escape') {
        if (S.activeModal) F.closeModal();
        else if (S.activePopover) F.closePopover();
        else if (S.multiSelectMode) {
          S.multiSelectMode = false;
          selectedBatchIds.clear();
          if (host.chatPaneRefs && host.chatPaneRefs.batchBtn) host.chatPaneRefs.batchBtn.style.color = '';
          F.renderChatSidebarList();
        }
      }
    };
    const onVisChange = () => {
      if (host.chatHomeEl && host.chatHomeEl._refs) {
        const isHidden = document.hidden || S.currentCfg.motionLevel === 'off' || host.chatHomeEl.getAttribute('data-visible') !== '1';
        runGuarded(() => {
          host.chatHomeEl._refs.aura.setAttribute('data-paused', isHidden ? '1' : '0');
        });
      }
      if (!document.hidden && !S.destroyed && S.currentCfg.sidebarStudio === 'on') {
        F.scheduleCatalogSync();
      }
    };
    const onConvStateChange = () => {
      if (S.destroyed) return;
      F.scheduleCatalogSync();
      F.renderChatSidebarList();
    };
    let globalListenersBound = false;
    function bindGlobalListeners() {
      if (S.destroyed || globalListenersBound) return;
      globalListenersBound = true;
      document.addEventListener('pointerdown', onDocModelPointerCapture, true);
      document.addEventListener('mousedown', onDocModelPointerCapture, true);
      document.addEventListener('pointerup', onDocModelPointerCapture, true);
      document.addEventListener('click', onDocModelTriggerCapture, true);
      document.addEventListener('keydown', onDocModelKeyCapture, true);
      document.addEventListener('click', onDocClick);
      document.addEventListener('keydown', onDocKeydown);
      document.addEventListener('visibilitychange', onVisChange);
      if (typeof W.addEventListener === 'function') {
        W.addEventListener('resize', F.invalidateSidebarSlotsCache, { passive: true });
        W.addEventListener('ag-prism:conv-state-change', onConvStateChange);
      }
    }

    function unbindGlobalListeners() {
      if (!globalListenersBound) return;
      globalListenersBound = false;
      document.removeEventListener('pointerdown', onDocModelPointerCapture, true);
      document.removeEventListener('mousedown', onDocModelPointerCapture, true);
      document.removeEventListener('pointerup', onDocModelPointerCapture, true);
      document.removeEventListener('click', onDocModelTriggerCapture, true);
      document.removeEventListener('keydown', onDocModelKeyCapture, true);
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onDocKeydown);
      document.removeEventListener('visibilitychange', onVisChange);
      if (typeof W.removeEventListener === 'function') {
        W.removeEventListener('resize', F.invalidateSidebarSlotsCache);
        W.removeEventListener('ag-prism:conv-state-change', onConvStateChange);
      }
    }

    function activateRuntime() {
      if (S.destroyed || S.currentCfg.sidebarStudio !== 'on') return;
      try {
        bindGlobalListeners();
        F.registerHostOps();
        F.scheduleDiscovery();
      } catch (err) {
        try { deactivateRuntime(); } catch {}
        throw err;
      }
    }

    function deactivateRuntime() {
      F.closePopover();
      F.closeModal();
      F.uninstallChatSendGuard();
      if (S.syncTimer) {
        clearTimeout(S.syncTimer);
        S.syncTimer = null;
      }
      if (S.probeTimer) {
        clearTimeout(S.probeTimer);
        S.probeTimer = null;
      }
      S.probeAttempts = 0;
      if (S.toastTimer) {
        clearTimeout(S.toastTimer);
        S.toastTimer = null;
      }
      if (S.canvasFadeTimer) {
        clearTimeout(S.canvasFadeTimer);
        S.canvasFadeTimer = null;
      }
      if (S.composerChipTimer) {
        clearTimeout(S.composerChipTimer);
        S.composerChipTimer = null;
      }
      F.clearPendingAttachments();
      host.pendingFirstAttachments = [];
      sessionModelOverrides.clear();
      S.cachedStartCascadeStage = null;
      host.reservedMap.clear();
      host.deliveredMap.clear();
      unbindGlobalListeners();
      F.invalidateSidebarSlotsCache();
      S.lastChatListRenderSig = '';
      S.lastSyncCatalogSig = '';
      S.catalogItems = [];
      F.catalogByCid.clear();
      if (typeof host.unsubStore === 'function') {
        try { host.unsubStore(); } catch {}
        host.unsubStore = null;
      }
      if (typeof host.unsubRouter === 'function') {
        try { host.unsubRouter(); } catch {}
        host.unsubRouter = null;
      }
      host.store = host.psp = host.services = host.lsWrapper = host.router = host.windowConfig = host.agentMgr = null;
      F.disengageStudioSidebar();
      try { delete W.__agPrismSidebarHostOps; } catch {}
    }

    function sync(cfg, meta) {
      if (S.destroyed) return;
      if (cfg && typeof cfg === 'object') S.currentCfg = { ...cfg };
      if (meta && typeof meta === 'object') S.currentMeta = { ...meta };
      if (S.currentCfg.sidebarStudio !== 'on') {
        if (S.snapshot && S.snapshot.activeMode === 'chat') {
          F.navigateHostRoute('/');
        }
        deactivateRuntime();
        return;
      }
      activateRuntime();
      F.ensureStyleSheet();
      if (!S.snapshot) {
        void F.callDaemonRpc('get-state', {});
      } else {
        F.renderAll();
      }
    }

    function destroy() {
      if (S.destroyed) return;
      S.destroyed = true;
      deactivateRuntime();
      runGuarded(() => {
        if (host.chatHomeEl) {
          host.chatHomeEl.remove();
          host.chatHomeEl = null;
        }
        if (host.chatHomeHostEl && host.chatHomeHostPrevPos !== null) {
          host.chatHomeHostEl.style.position = host.chatHomeHostPrevPos;
          host.chatHomeHostPrevPos = null;
        }
        host.chatHomeHostEl = null;
        const stEl = document.getElementById(STYLE_ID);
        if (stEl) stEl.remove();
        const filterStEl = document.getElementById('ag-prism-chat-row-filter-css');
        if (filterStEl) filterStEl.remove();
      });
      try {
        if (W.__agPrismSidebar && W.__agPrismSidebar.destroy === destroy) {
          W.__agPrismSidebar.destroyed = true;
          delete W.__agPrismSidebar;
        }
      } catch {}
    }

    try {
      const bootPrism = W.__agPrism || W.__agClaudeStyle;
      const bootCfg = bootPrism && typeof bootPrism.getState === 'function' ? bootPrism.getState()?.cfg : null;
      if (bootCfg && typeof bootCfg === 'object') {
        S.currentCfg = { ...bootCfg };
      }
    } catch {}
    if (S.currentCfg.sidebarStudio === 'on') {
      try {
        activateRuntime();
        void F.callDaemonRpc('get-state', {});
      } catch (err) {
        try { destroy(); } catch {}
        throw err;
      }
    }

    return {
      version: SIDEBAR_STUDIO_CLIENT_V2,
      clientMarker: 'SIDEBAR_STUDIO_CLIENT_V2',
      schemaVersion: 2,
      sync,
      destroy,
      getState: () => ({
        engaged: host.engaged,
        circuitTripped: host.circuitTripped,
        activeMode: S.snapshot ? S.snapshot.activeMode : 'code',
        hasPsp: Boolean(host.psp),
        hasLsClient: Boolean(F.getHostLsClient()),
        hasSendGuard: Boolean(host.patchedWrapper || host.patchedRawLs),
        listenersBound: globalListenersBound,
        perCascadeIsolation: Boolean(F.getLiveCapabilities().perCascadeIsolation),
        catalogCount: S.catalogItems.length,
        mapSizes: {
          modelOverrides: sessionModelOverrides.size,
          reserved: host.reservedMap.size,
          delivered: host.deliveredMap.size,
        },
        models: S.liveGeminiModels.map((m) => m.id),
        chatPolicy: F.getEffectiveChatPolicy(),
        hostCapabilitiesCount: {
          plugins: hostCapabilities.plugins.length,
          mcps: hostCapabilities.mcps.length,
          loaded: hostCapabilities.loaded,
        },
      }),
    };
  }

  try {
    W.__agPrismSidebar?.destroy?.();
  } catch {}
  const instance = createSidebarStudioV2();
  W.__agPrismSidebar = instance;
  if (typeof globalThis !== 'undefined' && globalThis !== W) {
    globalThis.__agPrismSidebar = instance;
  }
})(typeof window !== 'undefined' ? window : globalThis);
