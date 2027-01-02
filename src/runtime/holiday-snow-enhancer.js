// Ch32 Holiday Snow Enhancer (Antigravity 2.38.0+):
// Host overlay rect cache, VSync rAF pacing, canvas frame quiescing & pointermove guard.
// Pairs with src/runtime/holiday-snow-shed-fx.js for snow coverage sampling and mist/dust shed FX.
(function (globalScope) {
  'use strict';

  const shedFx =
    globalScope.__agPrismSnowShedFx ||
    (typeof require === 'function' ? require('./holiday-snow-shed-fx.js') : null);
  const { measureSnowCoverage, createSnowShedEngine } = shedFx;

  const isFn = (value) => typeof value === 'function';
  const isObj = (value) => Boolean(value && typeof value === 'object');
  const isFiniteNum = Number.isFinite;

  const INTERACTION_WINDOW_MS = 1200;
  const IDLE_QUIESCE_MS = 2500;
  const POINTER_ZONE_PX = 260;

  const overlaySelector = (kind) => `[data-testid="holiday-${kind}-overlay"]`;
  const HOST_CANVAS_SEL = `${overlaySelector('snow')} canvas:not(.ag-cs-snow-shed-cv),${overlaySelector('frost')} canvas`;
  const DRAW_METHODS = ['clearRect', 'fillRect', 'strokeRect', 'drawImage', 'putImageData', 'fill', 'stroke'];

  const OWN_CALLBACK_RE =
    /__agPrism|ag-cs-|convAura|smoothCaret|ripple|mascot|snow-shed|stepShed|__agSnowShed|wakeWinBlur|prismRimCtl/i;
  const SNOW_STRONG_RE = /\b(?:holidaySnow|snowOverlay|snowRidge|flakePuffs|snowPuffs)\b/i;
  const SNOW_TOKEN_A_RE = /\b(?:snowFlake|snowPuff|holidayFrost)\b/i;
  const SNOW_TOKEN_B_RE = /\b(?:stepAndDraw|hasActivePuffs|snowRidge|flakePuffs|snowOverlay)\b/i;
  const POINTER_MOVE_RE = /holiday-snow|holidaySnow|snowRidge|hasActivePuffs|stepAndDraw|ridgeHit/i;
  const POINTER_HEURISTIC_RE = /buttons\s*={2,3}\s*0|buttons\s*!={1,2}\s*0|pointerType|requestAnimationFrame/;

  function matchCachedCallback(callback, cache, predicate) {
    if (!isFn(callback)) return false;
    const cached = cache?.get(callback);
    if (cached !== undefined) return cached;
    let matched = false;
    try {
      const source = String(callback);
      matched = !OWN_CALLBACK_RE.test(source) && predicate(source);
    } catch {}
    cache?.set(callback, matched);
    return matched;
  }

  function isSnowRafCallback(callback, cache) {
    return matchCachedCallback(
      callback,
      cache,
      (src) =>
        (src.includes('hasActivePuffs') && src.includes('stepAndDraw')) ||
        SNOW_STRONG_RE.test(src) ||
        (SNOW_TOKEN_A_RE.test(src) && SNOW_TOKEN_B_RE.test(src))
    );
  }

  function isHostSnowPointerMove(listener, cache) {
    return matchCachedCallback(
      listener,
      cache,
      (src) =>
        POINTER_MOVE_RE.test(src) ||
        (src.includes('getBoundingClientRect') && src.includes('clientY') && POINTER_HEURISTIC_RE.test(src))
    );
  }

  function mountHolidaySnowEnhancer(opts = {}) {
    const win = opts.root || window;
    const doc = opts.doc || win.document;
    const rootEl = doc.documentElement;
    const clearTimer = win.clearTimeout || clearTimeout;
    const scheduleTimer = win.setTimeout || setTimeout;
    const nowMs = () => (win.performance || Date).now();
    const customSampler = isFn(opts.measureSnowCoverage) ? opts.measureSnowCoverage : null;
    const getDomBus = isFn(opts.getDomBus)
      ? opts.getDomBus
      : () => win.__agPrismDomBus || globalScope.__agPrismDomBus || null;
    const onVisibilityChange = isFn(opts.onVisibilityChange) ? opts.onVisibilityChange : null;

    const getAttr = (el, name) => el?.getAttribute?.(name);
    const safeRun = (fn) => {
      try {
        return fn();
      } catch {
        return undefined;
      }
    };
    const saveOwnDesc = (target, key) => [Object.hasOwn(target, key), Object.getOwnPropertyDescriptor(target, key)];
    const restoreOwnDesc = (target, key, saved) => {
      if (saved[0] && saved[1]) Object.defineProperty(target, key, saved[1]);
      else delete target[key];
    };

    const overlayRecords = new Map();
    const canvasRecords = new Map();
    const rafClassifyCache = new WeakMap();
    const pointerClassifyCache = new WeakMap();
    const observedRafCallbacks = new WeakSet();
    const rafSlots = new Map();
    const wrappedPointerListeners = new Map();

    const state = {
      mountedAtMs: nowMs(),
      destroyed: false,
      rectEpoch: 0,
      guardActive: false,
      winBlurred: false,
      busUnsubscribe: null,
      origRaf: null,
      origCaf: null,
      origAddListener: null,
      origRemoveListener: null,
      nextSlotId: 1e8,
      lastSnowRafTs: 0,
      lastInteractionMs: -1e9,
      lastResizeMs: -1e9,
      interceptedPointerMoves: 0,
      lastStreamProbeMs: -1e9,
      cachedSubtreeStreaming: false,
      rafTickSeq: 0,
      activeRafTick: 0,
      currentRafCallback: null,
      observedSnowRafCount: 0,
    };

    const getClampedDpr = () => Math.min(2, Math.max(1, Number(win.devicePixelRatio) || 1));
    const isHardSuspended = () => Boolean(doc.hidden || state.winBlurred || getAttr(rootEl, 'data-ag-cs-win-blur') === '1');
    const isSuspended = () =>
      isHardSuspended() ||
      getAttr(rootEl, 'data-ag-cs-motion') === 'off' ||
      getAttr(rootEl, 'data-ag-cs-perf-mode') === 'performance';
    const minInitialPaints = (record) => (record.kind === 'frost' ? 1 : 2);
    const isQuiesced = (now) => now - Math.max(state.mountedAtMs, state.lastInteractionMs, state.lastResizeMs) > IDLE_QUIESCE_MS;

    function canFreezeCanvases(now) {
      if (!canvasRecords.size || !isQuiesced(now)) return false;
      for (const rec of canvasRecords.values()) {
        const lastActivity = Math.max(state.mountedAtMs, state.lastInteractionMs, rec.attachedAt, rec.resizedAt);
        if (rec.paints < minInitialPaints(rec) || now - lastActivity <= IDLE_QUIESCE_MS) return false;
      }
      return true;
    }

    function isStreamingActive() {
      if (getAttr(rootEl, 'data-ag-cs-stream-active') === '1' || getAttr(rootEl, 'data-ag-cs-thought-streaming') === '1') {
        return true;
      }
      if (!overlayRecords.size || !isFn(doc.querySelector)) return false;
      const now = nowMs();
      if (now - state.lastStreamProbeMs >= 400) {
        state.lastStreamProbeMs = now;
        state.cachedSubtreeStreaming = Boolean(safeRun(() => doc.querySelector('[data-ag-cs-thought-streaming="1"]')));
      }
      return state.cachedSubtreeStreaming;
    }

    const isBusy = () =>
      isStreamingActive() ||
      getAttr(rootEl, 'data-ag-perf-busy') === '1' ||
      Boolean(safeRun(() => getDomBus()?.isBusy?.()));

    const getTargetGapMs = (now) => (isBusy() ? 110 : now - state.lastInteractionMs <= INTERACTION_WINDOW_MS ? 16 : 52);

    function runRawRaf(callback, ownerCallback = callback) {
      return state.origRaf.call(win, (ts) => {
        state.activeRafTick = ++state.rafTickSeq;
        const prevOwner = state.currentRafCallback;
        state.currentRafCallback = ownerCallback;
        try {
          return callback(ts);
        } finally {
          state.currentRafCallback = prevOwner;
          state.activeRafTick = 0;
        }
      });
    }

    const cancelRawRaf = (id) => state.origCaf.call(win, id);

    function scheduleSlotPreWake(slotId, slot, remainingMs) {
      slot.timerId = scheduleTimer(() => {
        slot.timerId = 0;
        if (!rafSlots.has(slotId)) return;
        if (isSuspended()) slot.held = 1;
        else scheduleSlotRaf(slotId, slot);
      }, Math.max(4, Math.round(remainingMs - 8)));
    }

    function scheduleSlotRaf(slotId, slot) {
      slot.held = 0;
      slot.timerId = 0;
      slot.rafId = runRawRaf((ts) => {
        slot.rafId = 0;
        if (!rafSlots.has(slotId)) return;
        if (isSuspended()) {
          slot.held = 1;
          return;
        }
        const curTs = isFiniteNum(ts) && ts > 0 ? ts : nowMs();
        const remaining = state.lastSnowRafTs > 0 ? getTargetGapMs(curTs) - (curTs - state.lastSnowRafTs) : 0;
        if (remaining > 3) {
          if (remaining >= 20) scheduleSlotPreWake(slotId, slot, remaining);
          else scheduleSlotRaf(slotId, slot);
          return;
        }
        rafSlots.delete(slotId);
        state.lastSnowRafTs = curTs;
        slot.callback(ts);
      }, slot.callback);
    }

    function wakeHeldSlots() {
      if (state.destroyed || isSuspended() || !state.origRaf) return;
      rafSlots.forEach((slot, slotId) => {
        if (slot.held) scheduleSlotRaf(slotId, slot);
      });
    }

    function markInteraction() {
      state.lastInteractionMs = nowMs();
      wakeHeldSlots();
    }

    function isOverlayVisible(el) {
      if (!el || el.isConnected === false) return false;
      const isStyleHidden = (styleObj, numericOpacity) =>
        Boolean(
          styleObj &&
            (styleObj.display === 'none' ||
              styleObj.visibility === 'hidden' ||
              (numericOpacity ? Number(styleObj.opacity) === 0 : String(styleObj.opacity) === '0'))
        );

      for (let node = el; node?.nodeType === 1; node = node.parentElement) {
        if (
          node.hidden ||
          getAttr(node, 'aria-hidden') === 'true' ||
          isStyleHidden(node.style, false) ||
          (isFn(win.getComputedStyle) && isStyleHidden(safeRun(() => win.getComputedStyle(node)), true))
        ) {
          return false;
        }
        if (node === doc.body || node === rootEl) break;
      }
      return true;
    }

    const shedEngine = createSnowShedEngine({
      doc,
      rootEl,
      nowMs,
      getClampedDpr,
      isDestroyed: () => state.destroyed,
      isSuspended,
      hasRawRaf: () => Boolean(state.origRaf && state.origCaf),
      runRawRaf,
      cancelRawRaf,
      markInteraction,
      customSampler,
      getOverlayKeys: () => overlayRecords.keys(),
      isOverlayVisible,
    });

    function invalidateRects() {
      state.rectEpoch += 1;
      state.lastResizeMs = nowMs();
      canvasRecords.forEach((rec) => {
        rec.resizedAt = state.lastResizeMs;
        rec.paints = 0;
      });
      wakeHeldSlots();
      shedEngine.handleResize();
    }

    function guardedRequestAnimationFrame(callback) {
      if (!isSnowRafCallback(callback, rafClassifyCache)) return runRawRaf(callback);
      const slotId = ++state.nextSlotId;
      const slot = { callback, held: isSuspended() ? 1 : 0, timerId: 0, rafId: 0 };
      rafSlots.set(slotId, slot);
      if (!slot.held) {
        const now = nowMs();
        const gap = getTargetGapMs(now);
        const remaining = state.lastSnowRafTs > 0 ? Math.max(0, gap - (now - state.lastSnowRafTs)) : gap;
        if (remaining >= 20) scheduleSlotPreWake(slotId, slot, remaining);
        else scheduleSlotRaf(slotId, slot);
      }
      return slotId;
    }

    function guardedCancelAnimationFrame(id) {
      const slot = rafSlots.get(id);
      if (!slot) return cancelRawRaf(id);
      rafSlots.delete(id);
      if (slot.timerId) clearTimer(slot.timerId);
      if (slot.rafId) cancelRawRaf(slot.rafId);
    }

    const handleWindowBlur = () => {
      state.winBlurred = true;
      syncState();
    };
    const handleWindowFocus = () => {
      state.winBlurred = false;
      syncState();
    };
    const handlePointerOrKey = () => {
      if (!state.destroyed) markInteraction();
    };
    const handleDocPointerMove = (ev) => {
      if (!state.destroyed && isFiniteNum(ev?.clientY) && ev.clientY >= (Number(win.innerHeight) || 900) - POINTER_ZONE_PX) {
        markInteraction();
      }
    };

    const captureKeyOf = (listenerOpts) =>
      typeof listenerOpts === 'boolean' ? (listenerOpts ? '1' : '0') : listenerOpts?.capture ? '1' : '0';
    const invokeListener = (listener, thisArg, ev) =>
      isFn(listener) ? listener.call(thisArg, ev) : listener?.handleEvent?.(ev);

    function dropWrappedPointerMove(listener, captureKey) {
      const byCapture = wrappedPointerListeners.get(listener);
      const entry = byCapture?.get(captureKey);
      if (!entry) return;
      byCapture.delete(captureKey);
      if (!byCapture.size) wrappedPointerListeners.delete(listener);
      if (entry.onAbort) entry.signal?.removeEventListener?.('abort', entry.onAbort);
    }

    function guardedAddEventListener(type, listener, listenerOpts) {
      if (type !== 'pointermove' || !isHostSnowPointerMove(listener, pointerClassifyCache)) {
        return state.origAddListener.call(win, type, listener, listenerOpts);
      }
      const signal = isObj(listenerOpts) ? listenerOpts.signal : null;
      if (signal?.aborted) return state.origAddListener.call(win, type, listener, listenerOpts);

      const captureKey = captureKeyOf(listenerOpts);
      let byCapture = wrappedPointerListeners.get(listener);
      if (!byCapture) {
        byCapture = new Map();
        wrappedPointerListeners.set(listener, byCapture);
      }
      if (byCapture.has(captureKey)) return;

      let wasNearZone = false;
      const isOnce = Boolean(isObj(listenerOpts) && listenerOpts.once);
      const wrapped = function (ev) {
        if (state.destroyed) return invokeListener(listener, this, ev);
        if (isSuspended()) {
          state.interceptedPointerMoves += 1;
          return;
        }
        const clientY = ev?.clientY;
        if (isFiniteNum(clientY) && clientY < (Number(win.innerHeight) || 900) - POINTER_ZONE_PX) {
          if (!wasNearZone) {
            state.interceptedPointerMoves += 1;
            return;
          }
          wasNearZone = false;
        } else {
          wasNearZone = true;
          markInteraction();
        }
        if (isOnce) dropWrappedPointerMove(listener, captureKey);
        return invokeListener(listener, this, ev);
      };

      const entry = { wrapped, options: listenerOpts, signal, onAbort: null };
      if (signal?.addEventListener) {
        entry.onAbort = () => {
          dropWrappedPointerMove(listener, captureKey);
          state.origRemoveListener?.call(win, type, wrapped, listenerOpts);
        };
        signal.addEventListener('abort', entry.onAbort, { once: true });
      }
      byCapture.set(captureKey, entry);
      return state.origAddListener.call(win, type, wrapped, listenerOpts);
    }

    function guardedRemoveEventListener(type, listener, listenerOpts) {
      if (type !== 'pointermove') return state.origRemoveListener.call(win, type, listener, listenerOpts);
      const byCapture = wrappedPointerListeners.get(listener);
      const captureKey = byCapture ? captureKeyOf(listenerOpts) : '';
      const entry = byCapture?.get(captureKey);
      if (!entry) return state.origRemoveListener.call(win, type, listener, listenerOpts);
      dropWrappedPointerMove(listener, captureKey);
      return state.origRemoveListener.call(win, type, entry.wrapped, listenerOpts);
    }

    function toggleGlobalListeners(winFn, docFn) {
      const passiveCapture = { capture: true, passive: true };
      if (winFn) {
        for (const evName of ['scroll', 'resize', 'ag-prism-composer-geom-dirty']) {
          winFn.call(win, evName, invalidateRects, passiveCapture);
        }
        winFn.call(win, 'blur', handleWindowBlur);
        winFn.call(win, 'focus', handleWindowFocus);
      }
      if (isFn(docFn)) {
        for (const evName of ['keydown', 'pointerdown']) {
          docFn.call(doc, evName, handlePointerOrKey, passiveCapture);
        }
        docFn.call(doc, 'pointermove', handleDocPointerMove, passiveCapture);
      }
    }

    function setGuardActive(enable) {
      const next = Boolean(enable);
      if (next === state.guardActive) return;
      state.guardActive = next;
      if (next) {
        if (isFn(win.addEventListener) && isFn(win.removeEventListener)) {
          state.origAddListener = win.addEventListener;
          state.origRemoveListener = win.removeEventListener;
          toggleGlobalListeners(state.origAddListener, doc.addEventListener);
          win.addEventListener = guardedAddEventListener;
          win.removeEventListener = guardedRemoveEventListener;
        }
        if (isFn(win.requestAnimationFrame) && isFn(win.cancelAnimationFrame)) {
          state.origRaf = win.requestAnimationFrame;
          state.origCaf = win.cancelAnimationFrame;
          win.requestAnimationFrame = guardedRequestAnimationFrame;
          win.cancelAnimationFrame = guardedCancelAnimationFrame;
        }
        return;
      }

      shedEngine.clear();
      if (state.origAddListener && state.origRemoveListener) {
        if (win.addEventListener === guardedAddEventListener) win.addEventListener = state.origAddListener;
        if (win.removeEventListener === guardedRemoveEventListener) win.removeEventListener = state.origRemoveListener;
        toggleGlobalListeners(state.origRemoveListener, doc.removeEventListener);
        wrappedPointerListeners.forEach((byCapture, listener) => {
          byCapture.forEach((entry) => {
            if (entry.onAbort) entry.signal?.removeEventListener?.('abort', entry.onAbort);
            state.origRemoveListener.call(win, 'pointermove', entry.wrapped, entry.options);
            if (!entry.signal?.aborted) state.origAddListener.call(win, 'pointermove', listener, entry.options);
          });
        });
        wrappedPointerListeners.clear();
        state.origAddListener = null;
        state.origRemoveListener = null;
      }
      if (state.origRaf) {
        if (win.requestAnimationFrame === guardedRequestAnimationFrame) win.requestAnimationFrame = state.origRaf;
        if (win.cancelAnimationFrame === guardedCancelAnimationFrame) win.cancelAnimationFrame = state.origCaf;
        rafSlots.forEach((slot) => {
          if (slot.timerId) clearTimer(slot.timerId);
          if (slot.rafId) cancelRawRaf(slot.rafId);
          runRawRaf(slot.callback);
        });
        rafSlots.clear();
        state.origRaf = null;
        state.origCaf = null;
        state.lastSnowRafTs = 0;
        state.winBlurred = false;
      }
    }

    function unwrapOverlay(el, rec) {
      rec.resizeObserver?.disconnect();
      rec.observedNodes?.clear();
      rec.mutationObserver?.disconnect();
      if (rec.hadOwnRect) el.getBoundingClientRect = rec.origGetBoundingClientRect;
      else delete el.getBoundingClientRect;
      overlayRecords.delete(el);
    }

    function detectCanvasKind(canvasEl) {
      for (let node = canvasEl, depth = 0; node && depth < 8; node = node.parentElement, depth += 1) {
        if (getAttr(node, 'data-testid') === 'holiday-frost-overlay') return 'frost';
      }
      return 'snow';
    }

    function shouldAllowCanvasPaint(rec, now) {
      if (state.destroyed) return true;
      if (isHardSuspended()) return false;
      if (isSuspended()) return rec.kind === 'frost' && rec.paints === 0;
      if (rec.paints < minInitialPaints(rec)) return true;
      const lastActivity = Math.max(state.mountedAtMs, state.lastInteractionMs, rec.attachedAt, rec.resizedAt);
      if (now - lastActivity > IDLE_QUIESCE_MS) return false;
      return !(rec.lastPaintAt > 0 && now - rec.lastPaintAt < getTargetGapMs(now) - 3);
    }

    function unwrapCanvasContext(rec) {
      if (!rec.ctx || !rec.origDescriptors) return;
      rec.origDescriptors.forEach((desc, methodName) => restoreOwnDesc(rec.ctx, methodName, desc));
      rec.ctx = null;
      rec.origDescriptors = null;
    }

    function wrapCanvasContext(rec, ctxObj) {
      if (!isObj(ctxObj) || rec.ctx === ctxObj) return;
      unwrapCanvasContext(rec);
      rec.ctx = ctxObj;
      rec.origDescriptors = new Map();
      for (const methodName of DRAW_METHODS) {
        const origMethod = ctxObj[methodName];
        if (!isFn(origMethod)) continue;
        rec.origDescriptors.set(methodName, saveOwnDesc(ctxObj, methodName));
        ctxObj[methodName] = function (...args) {
          if (state.destroyed || !state.activeRafTick) return origMethod.apply(this, args);
          if (state.currentRafCallback && !observedRafCallbacks.has(state.currentRafCallback)) {
            observedRafCallbacks.add(state.currentRafCallback);
            state.observedSnowRafCount += 1;
          }
          if (rec.lastTick !== state.activeRafTick) {
            const now = nowMs();
            rec.lastTick = state.activeRafTick;
            rec.skipTick = !shouldAllowCanvasPaint(rec, now);
            if (rec.skipTick) {
              rec.skippedFrames += 1;
            } else {
              rec.paints += 1;
              rec.lastPaintAt = now;
            }
          }
          if (!rec.skipTick) return origMethod.apply(this, args);
        };
      }
    }

    function unwrapHostCanvas(canvasEl, rec) {
      rec.resizeObserver?.disconnect();
      unwrapCanvasContext(rec);
      restoreOwnDesc(canvasEl, 'getContext', rec.getContextDesc);
      canvasRecords.delete(canvasEl);
    }

    function wrapHostCanvas(canvasEl) {
      if (!canvasEl || canvasEl.isConnected === false) return;
      const existing = canvasRecords.get(canvasEl);
      if (existing) {
        existing.kind = detectCanvasKind(canvasEl);
        if ((canvasEl.width | 0) !== existing.width || (canvasEl.height | 0) !== existing.height) {
          existing.width = canvasEl.width | 0;
          existing.height = canvasEl.height | 0;
          existing.paints = 0;
          existing.resizedAt = nowMs();
        }
        return;
      }

      const origGetContext = canvasEl.getContext;
      const rec = {
        kind: detectCanvasKind(canvasEl),
        ctx: null,
        origDescriptors: null,
        resizeObserver: null,
        getContextDesc: saveOwnDesc(canvasEl, 'getContext'),
        attachedAt: nowMs(),
        resizedAt: -1e9,
        lastPaintAt: 0,
        lastTick: -1,
        skipTick: false,
        paints: 0,
        skippedFrames: 0,
        width: canvasEl.width | 0,
        height: canvasEl.height | 0,
      };
      if (isFn(origGetContext)) {
        canvasEl.getContext = function (contextType) {
          const context = origGetContext.apply(this, arguments);
          if (contextType === '2d' && context && !state.destroyed) wrapCanvasContext(rec, context);
          return context;
        };
      }
      if (isFn(win.ResizeObserver)) {
        safeRun(() => {
          rec.resizeObserver = new win.ResizeObserver(() => {
            if (state.destroyed) return;
            rec.resizedAt = state.lastResizeMs = nowMs();
            rec.paints = 0;
            invalidateRects();
          });
          rec.resizeObserver.observe(canvasEl);
        });
      }
      canvasRecords.set(canvasEl, rec);
    }

    function syncHostCanvases() {
      const active = new Set((!state.destroyed && isFn(doc.querySelectorAll) && doc.querySelectorAll(HOST_CANVAS_SEL)) || []);
      for (const [canvasEl, rec] of canvasRecords) {
        if (!active.has(canvasEl) || canvasEl.isConnected === false) unwrapHostCanvas(canvasEl, rec);
      }
      active.forEach(wrapHostCanvas);
    }

    function observeOverlayContainers(overlayEl, rec) {
      if (!rec.resizeObserver) return;
      const layoutContainers =
        safeRun(() =>
          doc.querySelectorAll?.('[data-testid="sidebar-split"]>div:first-child,[data-testid="aux-pane-split"],.agy-sheet')
        ) || [];
      const nextTargets = new Set(
        [
          overlayEl,
          overlayEl.parentElement,
          safeRun(() => overlayEl.closest?.('[data-tiling-pane]')),
          safeRun(() => overlayEl.closest?.('[data-testid="conversation-view"]')),
          ...layoutContainers,
        ].filter((node) => node && node.isConnected !== false)
      );
      rec.observedNodes?.forEach((oldNode) => {
        if (!nextTargets.has(oldNode)) safeRun(() => rec.resizeObserver.unobserve?.(oldNode));
      });
      nextTargets.forEach((node) => {
        if (!rec.observedNodes?.has(node)) safeRun(() => rec.resizeObserver.observe(node));
      });
      rec.observedNodes = nextTargets;
    }

    function syncOverlays() {
      if (state.destroyed) return;
      const foundOverlays = doc.querySelectorAll?.(overlaySelector('snow'));
      if (foundOverlays) {
        const currentSet = new Set(foundOverlays);
        for (const [el, rec] of overlayRecords) {
          if (!currentSet.has(el) || el.isConnected === false) unwrapOverlay(el, rec);
        }
        for (const el of currentSet) {
          if (overlayRecords.has(el)) {
            observeOverlayContainers(el, overlayRecords.get(el));
            continue;
          }
          const origRectFn = el.getBoundingClientRect;
          if (!isFn(origRectFn)) continue;
          const rec = {
            origGetBoundingClientRect: origRectFn,
            hadOwnRect: Object.hasOwn(el, 'getBoundingClientRect'),
            cachedRect: null,
            cachedEpoch: -1,
            resizeObserver: null,
            mutationObserver: null,
            observedNodes: null,
          };
          el.getBoundingClientRect = function () {
            if (rec.cachedRect && rec.cachedEpoch === state.rectEpoch) return rec.cachedRect;
            rec.cachedEpoch = state.rectEpoch;
            rec.cachedRect = rec.origGetBoundingClientRect.call(this);
            return rec.cachedRect;
          };
          if (isFn(win.ResizeObserver)) {
            rec.resizeObserver = new win.ResizeObserver(invalidateRects);
            observeOverlayContainers(el, rec);
          }
          if (onVisibilityChange && isFn(win.MutationObserver)) {
            safeRun(() => {
              rec.mutationObserver = new win.MutationObserver(() => {
                if (!state.destroyed) onVisibilityChange();
              });
              rec.mutationObserver.observe(el, {
                attributes: true,
                attributeFilter: ['style', 'class', 'hidden', 'aria-hidden'],
              });
            });
          }
          overlayRecords.set(el, rec);
        }
      }
      syncHostCanvases();
      setGuardActive(overlayRecords.size > 0 || canvasRecords.size > 0);
    }

    function triggerShed(scopeNode, shedOpts = null) {
      return overlayRecords.size > 0 ? shedEngine.trigger(scopeNode, shedOpts) : false;
    }

    const triggerTypingShed = (scopeNode, shedOpts = null) =>
      triggerShed(scopeNode, { ...(shedOpts || {}), mode: 'type' });

    function syncState() {
      if (state.destroyed) return;
      state.lastStreamProbeMs = -1e9;
      syncHostCanvases();
      if (isSuspended()) shedEngine.clear();
      else wakeHeldSlots();
    }

    const domBus = getDomBus();
    if (isFn(domBus?.subscribe)) {
      safeRun(() => {
        state.busUnsubscribe = domBus.subscribe(
          'holiday-snow-enhancer',
          () => {
            if (!state.destroyed) syncOverlays();
          },
          {
            doc,
            win,
            priority: 'low',
            throttleMs: 120,
            observeOptions: { childList: true, subtree: true, attributes: true, attributeFilter: ['data-testid'] },
          }
        );
      });
    }
    syncOverlays();

    return {
      syncState,
      syncOverlays,
      invalidateRects,
      markInteraction,
      triggerShed,
      triggerTypingShed,
      getStatus() {
        let heldSlots = 0;
        let skippedCanvasFrames = 0;
        rafSlots.forEach((slot) => {
          heldSlots += slot.held;
        });
        canvasRecords.forEach((rec) => {
          skippedCanvasFrames += rec.skippedFrames;
        });
        const shedMetrics = shedEngine.getMetrics();
        return {
          status: state.destroyed ? 'destroyed' : 'active',
          wrappedOverlays: overlayRecords.size,
          wrappedCanvases: canvasRecords.size,
          rafGuarded: Boolean(state.origRaf),
          pointerGuarded: Boolean(state.origAddListener),
          heldSlots,
          shedActive: shedMetrics.shedActive,
          particleCount: shedMetrics.particleCount,
          snowLoad: shedMetrics.snowLoad,
          minGapMs: getTargetGapMs(nowMs()),
          streamingThrottled: isBusy(),
          interceptedPointerMoves: state.interceptedPointerMoves,
          idleQuiesced: canFreezeCanvases(nowMs()),
          observedSnowRafCount: state.observedSnowRafCount,
          skippedCanvasFrames,
        };
      },
      destroy() {
        if (state.destroyed) return;
        state.destroyed = true;
        shedEngine.dispose();
        safeRun(() => state.busUnsubscribe?.());
        state.busUnsubscribe = null;
        overlayRecords.forEach((rec, el) => unwrapOverlay(el, rec));
        [...canvasRecords.entries()].forEach(([canvasEl, rec]) => unwrapHostCanvas(canvasEl, rec));
        setGuardActive(false);
      },
    };
  }

  const api = { isSnowRafCallback, isHostSnowPointerMove, measureSnowCoverage, mountHolidaySnowEnhancer };
  if (typeof module !== 'undefined') module.exports = api;
  globalScope.__agPrismSnowEnhancerFactory = api;
})(globalThis);
