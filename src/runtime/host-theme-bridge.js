// Obsidian Prism — Unified Host Theme Mode Bridge (Antigravity 2.43.1+ themeModeProvider SSOT)
(function (root, factory) {
  try {
    root?.__agPrismHostThemeBridge?.dispose?.();
  } catch {}
  const api = factory(root);
  if (root) root.__agPrismHostThemeBridge = api;
  if (typeof window !== 'undefined' && window && window !== root) window.__agPrismHostThemeBridge = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function (G) {
  'use strict';

  const RAW_MODE = Object.freeze({ auto: 1, light: 2, dark: 3 });
  const MODE_FROM_RAW = Object.freeze({ 1: 'auto', 2: 'light', 3: 'dark' });
  const MISS_COOLDOWN_MS = 400;
  const ECHO_WINDOW_MS = 180;
  const MAX_BFS_NODES = 4000;
  const FALLBACK_SEL = '[data-testid="conversation-view"],[data-testid="agent-input-box"],[data-testid="home-greeting"]';

  const safe = (fn) => {
    try {
      return fn();
    } catch {
      return undefined;
    }
  };
  const isFn = (v) => typeof v === 'function';
  const isValidRaw = (v) => v === 1 || v === 2 || v === 3;
  const getDoc = (d) => d || G?.document || (typeof document !== 'undefined' ? document : null);
  const getWin = (d, w) => w || d?.defaultView || G?.window || (typeof window !== 'undefined' ? window : G);
  const modeToRaw = (m) => (isValidRaw(m) ? m : m === 'auto' || m === 'system' ? 1 : m === 'light' ? 2 : m === 'dark' ? 3 : null);
  const rawToMode = (r) => (isValidRaw(r) ? MODE_FROM_RAW[r] : null);

  function isThemeModeProvider(candidate) {
    if (!candidate || typeof candidate !== 'object') return false;
    if (!isFn(candidate.getState) || !isFn(candidate.onDidChange) || !isFn(candidate.pushUpdate)) return false;
    return isValidRaw(safe(() => candidate.getState()));
  }

  function pickProvider(obj) {
    if (!obj || typeof obj !== 'object') return null;
    if (isThemeModeProvider(obj.themeModeProvider)) return obj.themeModeProvider;
    return isThemeModeProvider(obj) ? obj : null;
  }

  function extractProviderFromFiber(fiber) {
    if (!fiber || typeof fiber !== 'object') return null;
    const props = fiber.memoizedProps || fiber.pendingProps;
    const direct = pickProvider(props?.value) || pickProvider(props);
    if (direct) return direct;
    for (let dep = fiber.dependencies?.firstContext; dep; dep = dep.next) {
      const hit = pickProvider(dep.memoizedValue);
      if (hit) return hit;
    }
    return null;
  }

  function getFiberOnElement(el, win) {
    if (!el || typeof el !== 'object') return null;
    const hb = win?.__agHostBridge || G?.__agHostBridge;
    if (isFn(hb?.getFiber)) return safe(() => hb.getFiber(el, '__reactContainer$') || hb.getFiber(el, '__reactFiber$')) || null;
    for (const k of safe(() => Object.keys(el)) || []) {
      if (/^__react(?:Container|Fiber|InternalInstance)\$/.test(k) && el[k]) return el[k];
    }
    return null;
  }

  let cachedProvider = null;
  let cachedDoc = null;
  let cachedRootEl = null;
  let lastMissAt = -1e12;
  let attachedProvider = null;
  let providerUnsub = null;
  let mql = null;
  let mqlHandler = null;
  let subDoc = null;
  let subWin = null;
  let pluginPushDepth = 0;
  let echoConsumed = false;
  let lastPluginRaw = null;
  let lastPluginPushAt = -1e12;
  let lastSystemDark = null;
  const listeners = new Set();

  function getSystemDark(win, doc) {
    const d = getDoc(doc);
    const w = getWin(d, win);
    if (isFn(w?.matchMedia)) {
      const darkMatch = safe(() => w.matchMedia('(prefers-color-scheme: dark)')?.matches);
      if (darkMatch === true) return true;
      if (safe(() => w.matchMedia('(prefers-color-scheme: light)')?.matches) === true) return false;
      if (typeof darkMatch === 'boolean') return darkMatch;
    }
    const cls = d?.body?.classList;
    if (isFn(cls?.contains)) {
      if (cls.contains('theme-light') || cls.contains('light-theme') || cls.contains('light')) return false;
      if (cls.contains('theme-dark') || cls.contains('dark-theme') || cls.contains('dark')) return true;
    }
    return true;
  }

  function cacheHit(provider, d, w, rootEl) {
    cachedProvider = provider;
    cachedDoc = d;
    cachedRootEl = rootEl;
    lastMissAt = -1e12;
    if (listeners.size && provider !== attachedProvider) ensureAttached(d, w, provider);
    return provider;
  }

  function cacheMiss(d, now) {
    cachedProvider = cachedRootEl = null;
    cachedDoc = d;
    lastMissAt = now;
    return null;
  }

  function findProvider(doc, win, opts) {
    const d = getDoc(doc);
    const w = getWin(d, win);
    const now = Date.now();
    if (!opts?.force && cachedDoc === d) {
      if (cachedProvider && (!cachedRootEl || cachedRootEl.isConnected !== false) && isThemeModeProvider(cachedProvider)) {
        return cachedProvider;
      }
      if (now - lastMissAt < MISS_COOLDOWN_MS) return null;
    }
    if (!d) return cacheMiss(d, now);

    const rootEl = safe(() => d.getElementById?.('root')) || d.body?.firstElementChild || d.documentElement?.firstElementChild || null;
    const rawFiber = getFiberOnElement(rootEl, w);
    const start = rawFiber?.current || rawFiber?.stateNode?.current || rawFiber;
    if (start && typeof start === 'object') {
      const seen = new Set();
      const queue = [start];
      for (let i = 0; i < queue.length && i < MAX_BFS_NODES; i++) {
        const fiber = queue[i];
        if (!fiber || typeof fiber !== 'object' || seen.has(fiber)) continue;
        seen.add(fiber);
        const hit = extractProviderFromFiber(fiber);
        if (hit) return cacheHit(hit, d, w, rootEl);
        if (fiber.child) queue.push(fiber.child);
        if (fiber.sibling) queue.push(fiber.sibling);
      }
    }

    const hb = w?.__agHostBridge || G?.__agHostBridge;
    for (const node of safe(() => d.querySelectorAll?.(FALLBACK_SEL)) || []) {
      const hit = isFn(hb?.findFiberUp)
        ? safe(() => hb.findFiberUp(node, extractProviderFromFiber, 48))
        : (() => {
            for (let f = getFiberOnElement(node, w), hop = 0; f && hop < 48; hop++, f = f.return) {
              const p = extractProviderFromFiber(f);
              if (p) return p;
            }
            return null;
          })();
      if (hit) return cacheHit(hit, d, w, rootEl);
    }

    return cacheMiss(d, now);
  }

  const getRawMode = (doc, win) => {
    const provider = findProvider(doc, win);
    const raw = provider ? safe(() => provider.getState()) : null;
    return isValidRaw(raw) ? raw : null;
  };
  const getMode = (doc, win) => rawToMode(getRawMode(doc, win));
  const resolveDark = (raw, doc, win) => (raw === 3 ? true : raw === 2 ? false : raw === 1 ? getSystemDark(win, doc) : null);
  const getResolvedDark = (doc, win) => resolveDark(getRawMode(doc, win), doc, win);
  const buildSnapshot = (raw, dark, extra) => ({
    rawMode: raw,
    mode: MODE_FROM_RAW[raw],
    resolvedDark: dark,
    resolvedTheme: dark ? 'dark' : 'light',
    ...extra,
  });

  function emitChange(rawMode, resolvedDark, source) {
    if (!isValidRaw(rawMode) || typeof resolvedDark !== 'boolean' || !listeners.size) return;
    const payload = buildSnapshot(rawMode, resolvedDark, { source });
    for (const fn of [...listeners]) safe(() => fn(payload));
  }

  function detachProviderSub() {
    const u = providerUnsub;
    providerUnsub = attachedProvider = null;
    if (u) safe(() => (isFn(u) ? u() : isFn(u.dispose) ? u.dispose() : u.unsubscribe?.()));
  }

  function detachMediaSub() {
    if (mql && mqlHandler) {
      safe(() => (isFn(mql.removeEventListener) ? mql.removeEventListener('change', mqlHandler) : mql.removeListener?.(mqlHandler)));
    }
    mql = mqlHandler = lastSystemDark = null;
  }

  function ensureAttached(doc, win, known) {
    const d = getDoc(doc || subDoc);
    const w = getWin(d, win || subWin);
    if (d) subDoc = d;
    if (w) subWin = w;
    if (!listeners.size) return false;

    const provider = known || findProvider(d, w);
    if (provider && provider !== attachedProvider) {
      detachProviderSub();
      attachedProvider = provider;
      providerUnsub =
        safe(() =>
          provider.onDidChange((nextArg) => {
            const raw = isValidRaw(nextArg) ? nextArg : safe(() => provider.getState());
            const dark = resolveDark(raw, subDoc, subWin);
            if (typeof dark !== 'boolean') return;
            let source = 'host';
            if (pluginPushDepth > 0) {
              source = 'plugin';
              echoConsumed = true;
            } else if (lastPluginRaw === raw && Date.now() - lastPluginPushAt <= ECHO_WINDOW_MS) {
              source = 'plugin';
              lastPluginRaw = null;
            } else {
              lastPluginRaw = null;
            }
            emitChange(raw, dark, source);
          })
        ) || null;
    }

    if (!mql && isFn(w?.matchMedia)) {
      const query = safe(() => w.matchMedia('(prefers-color-scheme: dark)'));
      if (query && (isFn(query.addEventListener) || isFn(query.addListener))) {
        mql = query;
        lastSystemDark = Boolean(query.matches);
        mqlHandler = (ev) => {
          const nextDark = typeof ev?.matches === 'boolean' ? ev.matches : Boolean(query.matches);
          if (nextDark === lastSystemDark) return;
          lastSystemDark = nextDark;
          if (getRawMode(subDoc, subWin) === 1) emitChange(1, nextDark, 'system');
        };
        safe(() => (isFn(query.addEventListener) ? query.addEventListener('change', mqlHandler) : query.addListener(mqlHandler)));
      }
    }
    return Boolean(attachedProvider);
  }

  function setMode(mode, opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const targetRaw = modeToRaw(mode);
    if (!targetRaw) return { ok: false, available: false, reason: 'invalid_mode' };
    const d = getDoc(o.doc);
    const w = getWin(d, o.win);
    const provider = findProvider(d, w, { force: Boolean(o.force) });
    if (!provider) return { ok: false, available: false, reason: 'provider_unavailable' };
    if (listeners.size) ensureAttached(d, w, provider);

    const prevRaw = safe(() => provider.getState());
    if (prevRaw === targetRaw && !o.force) {
      return buildSnapshot(targetRaw, resolveDark(targetRaw, d, w), { ok: true, available: true, changed: false });
    }

    pluginPushDepth += 1;
    echoConsumed = false;
    lastPluginRaw = targetRaw;
    lastPluginPushAt = Date.now();
    try {
      provider.pushUpdate(targetRaw);
    } catch (err) {
      lastPluginRaw = null;
      return { ok: false, available: true, error: String(err?.message || err) };
    } finally {
      pluginPushDepth = Math.max(0, pluginPushDepth - 1);
    }

    const afterRaw = safe(() => provider.getState());
    const finalRaw = isValidRaw(afterRaw) ? afterRaw : targetRaw;
    const finalDark = resolveDark(finalRaw, d, w);
    if (!echoConsumed && listeners.size) emitChange(finalRaw, finalDark, 'plugin');
    return buildSnapshot(finalRaw, finalDark, { ok: true, available: true, changed: true });
  }

  function subscribe(listener, opts) {
    if (!isFn(listener)) return () => {};
    listeners.add(listener);
    ensureAttached(opts?.doc, opts?.win);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) {
        detachProviderSub();
        detachMediaSub();
      }
    };
  }

  function cleanHtmlLegacyClasses(doc) {
    const cls = getDoc(doc)?.documentElement?.classList;
    let removed = false;
    for (const name of ['theme-dark', 'theme-light']) {
      if (safe(() => cls?.contains(name))) {
        safe(() => cls.remove(name));
        removed = true;
      }
    }
    return removed;
  }

  function invalidate() {
    cachedProvider = cachedDoc = cachedRootEl = null;
    lastMissAt = -1e12;
  }

  function dispose() {
    listeners.clear();
    detachProviderSub();
    detachMediaSub();
    invalidate();
    subDoc = subWin = lastPluginRaw = null;
    pluginPushDepth = 0;
    echoConsumed = false;
    lastPluginPushAt = -1e12;
  }

  return {
    __v: 1,
    RAW_MODE,
    MODE_FROM_RAW,
    isThemeModeProvider,
    modeToRaw,
    rawToMode,
    findProvider,
    isAvailable: (doc, win) => Boolean(findProvider(doc, win)),
    getRawMode,
    getMode,
    getSystemDark,
    getResolvedDark,
    setMode,
    subscribe,
    ensureAttached,
    cleanHtmlLegacyClasses,
    invalidate,
    dispose,
    getDebugState: () => ({
      available: Boolean(cachedProvider && isThemeModeProvider(cachedProvider)),
      attached: Boolean(attachedProvider),
      listenerCount: listeners.size,
      rawMode: cachedProvider ? safe(() => cachedProvider.getState()) ?? null : null,
      pluginPushDepth,
    }),
  };
});
