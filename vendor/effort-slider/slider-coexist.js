// Channel 14 Effort Slider Coexistence Controller, Bilingual Label Normalizer & Throttled MutationObserver
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    try {
      root.__agPrismEffortSlider?.destroy?.();
    } catch {}
    if (typeof window !== 'undefined' && window !== root) {
      try {
        window.__agPrismEffortSlider?.destroy?.();
      } catch {}
    }
    const api = factory(root);
    root.__agPrismEffortSlider = api;
    if (typeof window !== 'undefined') window.__agPrismEffortSlider = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function (globalRoot) {
  'use strict';

  const SLIDER_STYLE_ID = 'ag-codex-effort-slider-styles';
  const HIDE_STYLE_ID = 'ag-prism-effort-slider-hide';
  const PRISM_OWNER_ATTR = 'data-ag-prism-slider';
  const THROTTLE_MS = 120;
  const MENU_THROTTLE_MS = 32;

  const getAttr = (el, key) => el?.getAttribute?.(key);
  const setAttr = (el, key, val) => el?.setAttribute?.(key, val);
  const removeAttr = (el, key) => el?.removeAttribute?.(key);
  const queryOne = (el, sel) => el?.querySelector?.(sel);
  const queryAll = (el, sel) => el?.querySelectorAll?.(sel) || [];

  function resolveUpstreamLib(win) {
    if (win?.AntigravityCodexEffortSlider) return win.AntigravityCodexEffortSlider;
    if (globalRoot?.AntigravityCodexEffortSlider) return globalRoot.AntigravityCodexEffortSlider;
    if (typeof require === 'function') {
      try {
        globalRoot.__agCodexEffortSliderDisableAutoBoot = true;
        if (win) win.__agCodexEffortSliderDisableAutoBoot = true;
        return require('./upstream-client.js');
      } catch {}
    }
    return null;
  }

  function findOpenPanel(doc) {
    resolveUpstreamLib(globalRoot);
    const modelSync = globalRoot?.__agPrismModelSync;
    if (modelSync?.findOpenPanel) {
      return modelSync.findOpenPanel(doc, '[data-testid="model-selector-panel"]');
    }
    return queryOne(doc, '[data-testid="model-selector-panel"]');
  }

  function isMenuOpen(doc) {
    return Boolean(
      findOpenPanel(doc) ||
        queryOne(doc, '.ces-menu-section, [data-ces-effort-row="true"], [role="dialog"] [data-ces-settings]')
    );
  }

  const HOVER_CARD_ATTR = 'data-hover-card-popup';
  const SIDEBAR_IGNORE_SEL =
    'aside,[data-testid="sidebar-split"]>div:first-child,[data-testid="conversation-row-sidebar"],[data-testid="project-header"],[data-hover-card-popup]';
  const IGNORED_CHAT_SEL =
    '[data-testid="autoscroll-viewport"],[data-testid="planner-response-text"],[data-testid="agent-response"],' +
    '[data-markdown-root],[data-testid="user-message-bubble"],' +
    SIDEBAR_IGNORE_SEL +
    ',[data-op-thought="1"],.ag-prism-thought-overlay,.ag-cs-crab,.ag-cs-conv-aura-host,' +
    '#ag-pulse-status-bar,#ag-prism-pulse-bar,[data-ag-prism-pulse-bar="true"],.ag-cs-panel-row-glyph,' +
    '.ces-ag-section,.ces-set,[data-ag-owned="1"],[data-testid="orchestrator-effort-bar"],' +
    '.ag-cs-smooth-caret,.ag-anim-icon,[data-agy-hans-ui],#agy-theme-switcher,#agy-theme-menu,' +
    '#antigravity-quota-widget,#antigravity-translation-audit,#ag-usage-monitor-capsule,#ag-usage-monitor-portal';

  const EFFORT_LABELS = {
    off: 'Off',
    minimal: 'Minimal',
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    xhigh: 'Extra',
    ultra: 'Ultra',
    max: 'Max',
    auto: 'Auto',
    adaptive: 'Adaptive',
    thinking: 'Thinking',
  };

  const TRIGGER_SEL =
    '[data-testid="model-selector-trigger"],button[aria-label^="Select model"],button[aria-label^="选择模型"],button[aria-label^="選擇模型"]';
  const SUBMENU_TEST_ID = 'context-menu-submenu-popup';
  const SUBMENU_SEL = `[data-testid="${SUBMENU_TEST_ID}"]`;
  const MODEL_UI_SEL = `[data-testid="model-selector-panel"],${TRIGGER_SEL},${SUBMENU_SEL},[role="menu"],[role="listbox"]`;

  const OWNED_CLEANUP_ATTRS = [
    'data-ces-model-selected',
    'data-ag-cs-model-submenu',
    'data-ag-cs-orch-l2',
    'data-ag-cs-orch-l3',
    'data-ces-orch-row',
    'data-ces-orch-b',
    'data-ces-orch-tunable',
    'data-ces-panel-host',
  ];

  const HIDE_CSS_TEXT =
    '.ces-ag-section,.ces-menu-section,[data-ces-effort-row="true"],.ces-set,.ces-settings-panel{display:none!important}' +
    '[data-testid="orchestrator-effort-bar"]{display:none!important}' +
    '[data-ces-part="trigger-effort"],[data-ces-part="orch-l2-effort"]{color:inherit!important;opacity:.7!important;font-weight:inherit!important}';

  function normalizeEffortToken(raw) {
    const token = resolveUpstreamLib(globalRoot)?.normalizeEffortToken?.(raw) || '';
    return token === 'fixed' ? '' : token;
  }

  function parseLocalizedModelLabel(raw) {
    const rx = resolveUpstreamLib(globalRoot)?._labelRx;
    const cleaned = rx ? rx.strip(raw) : String(raw || '').trim();
    if (!cleaned) return null;

    const parenMatch = rx?.pm.exec(cleaned);
    const match = parenMatch || rx?.bare.exec(cleaned);
    const effort = match ? normalizeEffortToken(match[2]) : '';
    const isAmbiguousBare =
      !parenMatch && (effort === 'thinking' || (effort === 'ultra' && rx?.brand.test(match[1].trim())));

    if (!match || !effort || isAmbiguousBare) {
      return { base: cleaned, rawBase: cleaned, effort: '', effortLabel: '', canonicalLabel: cleaned, isThinking: false };
    }

    const rawBase = match[1].trim();
    const isThinking = effort === 'thinking';
    const effortLabel = EFFORT_LABELS[effort] || match[2].trim();
    return {
      base: isThinking ? `${rawBase} (Thinking)` : rawBase,
      rawBase,
      effort,
      effortLabel,
      canonicalLabel: `${rawBase} (${effortLabel})`,
      isThinking,
    };
  }

  function markOwnedNoTranslate(doc) {
    const markNoTranslate = resolveUpstreamLib(doc?.defaultView)?.markNoTranslate;
    if (!markNoTranslate) return;
    for (const el of queryAll(doc, '.ces-ag-section,.ces-set,[data-testid="orchestrator-effort-bar"]')) {
      markNoTranslate(el);
      for (const child of queryAll(el, 'div,span')) {
        if (String(child.className || '').includes('ces-ag-effort-')) markNoTranslate(child);
      }
    }
  }

  function syncBilingualDom(doc) {
    const panel = findOpenPanel(doc);
    if (!panel) return;

    for (const groupEl of queryAll(panel, '[data-testid="model-selector-effort-group"]')) {
      if (!getAttr(groupEl, 'data-model-base')) {
        const parsed = parseLocalizedModelLabel(groupEl.textContent);
        if (parsed?.rawBase && parsed.effort && !parsed.isThinking) {
          setAttr(groupEl, 'data-model-base', parsed.rawBase);
        }
      }
      const sibling = groupEl.nextElementSibling;
      if (sibling?.tagName === 'SPAN') {
        const effKey = normalizeEffortToken(sibling.textContent);
        if (effKey && EFFORT_LABELS[effKey] && sibling.textContent.trim() !== EFFORT_LABELS[effKey]) {
          setAttr(sibling, 'data-ces-eff-key', effKey);
        }
      }
    }

    for (const itemEl of queryAll(panel, '[data-testid="model-selector-item"]')) {
      if (!getAttr(itemEl, 'data-model-label')) {
        const parsed = parseLocalizedModelLabel(itemEl.textContent);
        if (parsed?.effort) setAttr(itemEl, 'data-model-label', parsed.canonicalLabel);
      }
    }
  }

  function isIgnTarget(node, cache) {
    const el = node?.nodeType === 1 ? node : node?.parentElement;
    if (!el || el.tagName === 'BODY' || el.tagName === 'HTML') return false;
    const hit = cache?.get(el);
    if (hit !== undefined) return hit;

    let ignored = false;
    if (el.classList?.contains?.('ag-prism-thought-chunk') || el.classList?.contains?.('ag-prism-thought-overlay')) {
      ignored = true;
    } else {
      const hasAttr = (target, attr) => Boolean(target?.hasAttribute?.(attr));
      const firstChild = el.firstElementChild;
      if (
        hasAttr(el, HOVER_CARD_ATTR) ||
        hasAttr(firstChild, HOVER_CARD_ATTR) ||
        hasAttr(firstChild?.firstElementChild, HOVER_CARD_ATTR) ||
        (hasAttr(el, 'data-base-ui-portal') && Boolean(queryOne(el, '[data-hover-card-popup]')))
      ) {
        ignored = true;
      } else {
        ignored = Boolean(el.closest?.(IGNORED_CHAT_SEL));
      }
    }
    cache?.set(el, ignored);
    return ignored;
  }

  function isIgnoredMutationRecord(record, cache) {
    const t = record?.target;
    if (!t) return false;
    if (isIgnTarget(t, cache)) return true;

    const added = record.addedNodes;
    const removed = record.removedNodes;
    const total = (added?.length || 0) + (removed?.length || 0);
    if (!total) return false;

    for (const nodeList of [added, removed]) {
      if (!nodeList) continue;
      for (let i = 0; i < nodeList.length; i += 1) {
        if (!isIgnTarget(nodeList[i], cache)) return false;
      }
    }
    return true;
  }

  function touchesModelSelector(records, cache) {
    if (!Array.isArray(records) || !records.length) return true;
    const batchCache = cache || new Map();

    for (const rec of records) {
      if (isIgnoredMutationRecord(rec, batchCache)) continue;
      const target = rec?.target;
      const el = target && (target.nodeType === 1 ? target : target.parentElement);
      if (el?.getAttribute && ((getAttr(el, 'data-testid') || '').includes('model-selector') || el.closest?.(MODEL_UI_SEL))) {
        return true;
      }
      for (const addedNode of rec?.addedNodes || []) {
        if (!addedNode || addedNode.nodeType !== 1 || isIgnTarget(addedNode, batchCache)) continue;
        const role = getAttr(addedNode, 'role') || '';
        const testId = getAttr(addedNode, 'data-testid') || '';
        if (
          testId.includes('model-selector') ||
          testId === SUBMENU_TEST_ID ||
          role === 'menu' ||
          role === 'listbox' ||
          role === 'dialog' ||
          addedNode.classList?.contains?.('agy-overlay') ||
          ((addedNode.tagName === 'DIV' || addedNode.tagName === 'BUTTON') && queryOne(addedNode, MODEL_UI_SEL))
        ) {
          return true;
        }
      }
    }
    return false;
  }

  function hasAddedSubmenuNode(records) {
    if (!Array.isArray(records)) return false;
    const submenuDescendantSel = `[role="menu"],[role="listbox"],[role^="menuitem"],${SUBMENU_SEL},.agy-overlay`;
    for (const rec of records) {
      for (const node of rec?.addedNodes || []) {
        if (node?.nodeType !== 1) continue;
        const role = getAttr(node, 'role') || '';
        if (
          role === 'menu' ||
          role === 'listbox' ||
          getAttr(node, 'data-testid') === SUBMENU_TEST_ID ||
          node.classList?.contains('agy-overlay') ||
          queryOne(node, submenuDescendantSel)
        ) {
          return true;
        }
      }
    }
    return false;
  }

  let throttledObserverSeq = 0;

  function createThrottledMutationObserver(BaseMO, doc, stats) {
    if (typeof BaseMO !== 'function') return null;

    return function ThrottledMO(callback) {
      const subscriptionId = `effort-slider-${++throttledObserverSeq}`;
      let pendingTimer = null;
      let closeRescanTimer = null;
      let lastScanAt = 0;
      let queuedRecords = [];
      let disconnected = false;
      let wasMenuOpen = false;
      let unsubscribeDomBus = null;
      const observedTriggers = new Set();

      function syncTriggerObservers() {
        if (disconnected) return;
        observedTriggers.forEach((el) => {
          if (!el || el.isConnected === false) observedTriggers.delete(el);
        });
        for (const triggerEl of queryAll(doc, TRIGGER_SEL)) {
          if (!triggerEl || triggerEl.isConnected === false || observedTriggers.has(triggerEl)) continue;
          observedTriggers.add(triggerEl);
          try {
            innerObserver.observe(triggerEl, { characterData: true, subtree: true });
          } catch {}
        }
      }

      function flushQueue(forceSync) {
        pendingTimer = null;
        if (disconnected) return;
        const batch = queuedRecords;
        queuedRecords = [];

        const openNow = isMenuOpen(doc);
        const justClosed = wasMenuOpen && !openNow;
        if (!(forceSync || justClosed) && !touchesModelSelector(batch, new Map())) {
          wasMenuOpen = openNow;
          stats.skippedIrrelevant += 1;
          return;
        }

        wasMenuOpen = openNow;
        lastScanAt = Date.now();
        stats.executedScans += 1;
        syncBilingualDom(doc);
        callback(batch, wrapper);
        markOwnedNoTranslate(doc);
        syncTriggerObservers();

        if (justClosed) {
          if (closeRescanTimer !== null) clearTimeout(closeRescanTimer);
          closeRescanTimer = setTimeout(() => {
            closeRescanTimer = null;
            if (!disconnected) flushQueue(true);
          }, 48);
          closeRescanTimer?.unref?.();
        }
      }

      function handleMutations(records) {
        if (disconnected) return;
        stats.rawMutations += 1;

        const openNow = isMenuOpen(doc);
        const justClosed = wasMenuOpen && !openNow;
        if (!justClosed && !touchesModelSelector(records, new Map())) {
          stats.skippedIrrelevant += 1;
          return;
        }

        if (Array.isArray(records)) {
          for (let i = 0; i < records.length && queuedRecords.length < 48; i += 1) {
            queuedRecords.push(records[i]);
          }
        }

        const elapsed = Date.now() - lastScanAt;
        const throttleWindow = openNow ? MENU_THROTTLE_MS : THROTTLE_MS;
        const submenuAdded = openNow && hasAddedSubmenuNode(records);
        const shouldFlushNow =
          justClosed || submenuAdded || (openNow && !wasMenuOpen) || (elapsed >= throttleWindow && pendingTimer === null);

        if (shouldFlushNow) {
          if (pendingTimer !== null) {
            clearTimeout(pendingTimer);
            pendingTimer = null;
          }
          flushQueue(true);
        } else if (pendingTimer === null) {
          pendingTimer = setTimeout(() => flushQueue(true), Math.max(16, throttleWindow - elapsed));
          pendingTimer?.unref?.();
        }
      }

      const innerObserver = new BaseMO(handleMutations);
      const wrapper = {
        observe(target, options) {
          disconnected = false;
          const normOpts = target === doc?.body && options?.characterData ? { ...options, characterData: false } : options;
          const domBus = doc?.defaultView?.__agDomBus || doc?.defaultView?.__agPrismDomBus;

          if (target === doc?.body && typeof domBus?.subscribe === 'function') {
            if (unsubscribeDomBus) {
              try {
                unsubscribeDomBus();
              } catch {}
              unsubscribeDomBus = null;
            }
            try {
              const directBody = normOpts?.subtree === false;
              unsubscribeDomBus = domBus.subscribe(subscriptionId, handleMutations, {
                priority: directBody ? 'normal' : 'low',
                target,
                observeBody: true,
                observeOptions: {
                  childList: normOpts?.childList !== false,
                  subtree: !directBody,
                  attributes: Boolean(normOpts?.attributes),
                  attributeFilter: normOpts?.attributeFilter,
                },
              });
              syncTriggerObservers();
              return;
            } catch {
              unsubscribeDomBus = null;
            }
          }

          const res = innerObserver.observe(target, normOpts);
          syncTriggerObservers();
          return res;
        },

        disconnect() {
          disconnected = true;
          if (pendingTimer !== null) {
            clearTimeout(pendingTimer);
            pendingTimer = null;
          }
          if (closeRescanTimer !== null) {
            clearTimeout(closeRescanTimer);
            closeRescanTimer = null;
          }
          if (unsubscribeDomBus) {
            try {
              unsubscribeDomBus();
            } catch {}
            unsubscribeDomBus = null;
          }
          observedTriggers.clear();
          queuedRecords = [];
          return innerObserver.disconnect();
        },

        takeRecords: () => (innerObserver.takeRecords ? innerObserver.takeRecords() : []),
      };

      return wrapper;
    };
  }

  function createEffortSliderController(envOpts) {
    const getWin = () => (envOpts && envOpts.window) || (typeof window !== 'undefined' ? window : globalRoot);
    const getDoc = () => (envOpts && envOpts.document) || getWin()?.document || null;
    const getMutationObserverCtor = (win) =>
      win.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);

    let mode = 'auto';
    let rememberEffort = true;
    let prismInstance = null;
    let memoryGuard = null;
    let yielded = false;
    let mounting = false;
    const perfStats = { rawMutations: 0, executedScans: 0, skippedIrrelevant: 0 };

    function hasExternalInstance() {
      if (mounting) return false;
      const win = getWin();
      const doc = getDoc();
      if (!win) return false;
      if (win.__agCodexEffortSliderInstance && !win.__agCodexEffortSliderInstance.__prismOwned) return true;
      const styleEl = doc?.getElementById?.(SLIDER_STYLE_ID);
      return Boolean(styleEl && styleEl.getAttribute(PRISM_OWNER_ATTR) !== '1' && !prismInstance);
    }

    function clearTriggerTint(doc) {
      if (!doc) return;
      for (const span of queryAll(doc, '[data-ces-part="trigger-effort"], [data-testid="model-selector-trigger"] span[style]')) {
        if (span.style) {
          span.style.color = '';
          span.style.opacity = '';
          span.style.fontWeight = '';
        }
        removeAttr(span, 'data-ces-part');
      }
      for (const panelEl of queryAll(doc, '.ces-ag-panel-enhanced')) {
        panelEl.classList?.remove?.('ces-ag-panel-enhanced');
      }
      for (const attr of OWNED_CLEANUP_ATTRS) {
        for (const itemEl of queryAll(doc, `[${attr}]`)) removeAttr(itemEl, attr);
      }
      removeAttr(doc.documentElement, 'data-ces-slider-ready');
    }

    function setHideCss(hidden) {
      const doc = getDoc();
      if (!doc || typeof doc.getElementById !== 'function') return;
      const existing = doc.getElementById(HIDE_STYLE_ID);
      if (!hidden) {
        existing?.remove?.();
        return;
      }
      if (existing) {
        if (existing.textContent !== HIDE_CSS_TEXT) existing.textContent = HIDE_CSS_TEXT;
        return;
      }
      const parent = doc.head || doc.documentElement;
      if (parent) {
        const styleEl = doc.createElement('style');
        styleEl.id = HIDE_STYLE_ID;
        styleEl.textContent = HIDE_CSS_TEXT;
        parent.appendChild(styleEl);
      }
    }

    function stopPrismInstance() {
      const win = getWin();
      const doc = getDoc();
      if (prismInstance) {
        try {
          prismInstance.stop();
        } catch {}
        if (win && win.__agCodexEffortSliderInstance === prismInstance) delete win.__agCodexEffortSliderInstance;
        prismInstance = null;
      }
      if (win && win.__agCodexEffortSliderInstance && win.__agCodexEffortSliderInstance.__prismOwned) {
        try {
          win.__agCodexEffortSliderInstance.stop?.();
        } catch {}
        delete win.__agCodexEffortSliderInstance;
      }
      clearTriggerTint(doc);
      if (!hasExternalInstance()) {
        for (const el of queryAll(doc, '.ces-ag-section[data-ces-part="ag-section"]')) el.remove?.();
      }
      const styleEl = doc?.getElementById?.(SLIDER_STYLE_ID);
      if (styleEl && styleEl.getAttribute(PRISM_OWNER_ATTR) === '1') styleEl.remove();
    }

    function stopMemoryGuard() {
      if (!memoryGuard) return;
      try {
        memoryGuard.stop();
      } catch {}
      memoryGuard = null;
    }

    function mountMemoryGuard() {
      const win = getWin();
      const doc = getDoc();
      const lib = win && doc?.body ? resolveUpstreamLib(win) : null;
      if (!lib?.installEffortMemoryGuard) return false;
      stopMemoryGuard();
      memoryGuard = lib.installEffortMemoryGuard({
        document: doc,
        window: win,
        MutationObserver: createThrottledMutationObserver(getMutationObserverCtor(win), doc, perfStats) || undefined,
      });
      return Boolean(memoryGuard);
    }

    function mountBuiltIn() {
      if (mounting) return false;
      const win = getWin();
      const doc = getDoc();
      const lib = win && doc?.body ? resolveUpstreamLib(win) : null;
      if (!lib?.installCodexEffortSlider) return false;

      mounting = true;
      try {
        const nextInst = lib.installCodexEffortSlider({
          document: doc,
          window: win,
          MutationObserver: createThrottledMutationObserver(getMutationObserverCtor(win), doc, perfStats) || undefined,
          skipGenericMenuObserver: true,
          rememberEffort,
        });
        if (!nextInst) return false;
        nextInst.__prismOwned = true;
        prismInstance = nextInst;
        win.__agCodexEffortSliderInstance = nextInst;
        doc.getElementById?.(SLIDER_STYLE_ID)?.setAttribute(PRISM_OWNER_ATTR, '1');
        return true;
      } finally {
        mounting = false;
      }
    }

    function sync(cfg) {
      const rawMode = cfg && cfg.effortSliderModule;
      mode = rawMode === 'on' || rawMode === 'off' ? rawMode : 'auto';
      rememberEffort = !(cfg && (cfg.effortMemory === 'off' || cfg.effortMemory === false));
      if (mounting) return getState();

      if (mode === 'off') {
        yielded = false;
        stopPrismInstance();
        clearTriggerTint(getDoc());
        setHideCss(true);
        if (rememberEffort) {
          if (!memoryGuard) mountMemoryGuard();
          else {
            try {
              memoryGuard.rescan?.();
            } catch {}
          }
        } else {
          stopMemoryGuard();
        }
        return getState();
      }

      setHideCss(false);
      if (mode === 'auto' && hasExternalInstance()) {
        yielded = true;
        stopPrismInstance();
        stopMemoryGuard();
        try {
          getWin()?.__agCodexEffortSliderInstance?.rescan?.();
        } catch {}
        return getState();
      }

      yielded = false;
      stopMemoryGuard();
      syncBilingualDom(getDoc());
      if (!prismInstance || hasExternalInstance()) {
        if (prismInstance) stopPrismInstance();
        mountBuiltIn();
      } else {
        try {
          prismInstance.setRememberEffort?.(rememberEffort);
        } catch {}
        try {
          prismInstance.rescan?.();
        } catch {}
      }
      markOwnedNoTranslate(getDoc());
      return getState();
    }

    function destroy() {
      stopPrismInstance();
      stopMemoryGuard();
      setHideCss(false);
      yielded = false;
    }

    function getState() {
      return {
        mode,
        rememberEffort,
        mountedPrism: Boolean(prismInstance),
        memoryGuardActive: Boolean(memoryGuard),
        yieldedToExternal: Boolean(yielded || (mode === 'auto' && hasExternalInstance())),
        hasExternal: hasExternalInstance(),
        throttleMs: THROTTLE_MS,
        perfStats: { ...perfStats },
      };
    }

    return {
      THROTTLE_MS,
      normalizeEffortToken,
      parseLocalizedModelLabel,
      syncBilingualDom,
      sync,
      destroy,
      getState,
      createEffortSliderController,
    };
  }

  return createEffortSliderController();
});
