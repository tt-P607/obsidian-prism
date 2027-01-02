// 第三方生态节点 O(1) 隔离守卫、底栏正向打标与方案 X 首次静默探测调度（L1 运行期模块，0 node:* 依赖）
(function (root, factory) {
  const api = factory(root);
  if (root) root.__agPrismThirdPartyGuard = api;
  if (typeof window !== 'undefined' && window && window !== root) window.__agPrismThirdPartyGuard = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function (G) {
  'use strict';

  const PROVIDERS = /* @ssot:providers-start */ (
    typeof G !== 'undefined' && G && Array.isArray(G.__agPrismCompatProviders)
      ? G.__agPrismCompatProviders
      : (typeof module === 'object' && typeof require === 'function'
        ? require('../compat/third-party-compat.cjs').buildGuardProvidersTable()
        : [])
  ) /* @ssot:providers-end */;

  const FOREIGN_IDS = new Set(['agy-theme-switcher', 'agy-theme-menu', 'antigravity-quota-widget']);
  const FOREIGN_TESTIDS = new Set();
  const FOREIGN_CLASSES = new Set(['agy-telemetry-bar']);
  const authenticAttrSet = new Set();
  const foreignSels = [];
  for (const [, , sels, sids] of PROVIDERS) {
    for (const sid of sids) FOREIGN_IDS.add(sid);
    for (const s of sels) {
      if (!s.startsWith('html')) foreignSels.push(s);
      if (s.startsWith('#')) FOREIGN_IDS.add(s.slice(1));
      else if (s.startsWith('.')) FOREIGN_CLASSES.add(s.slice(1));
      else if (s.startsWith('[data-testid="')) FOREIGN_TESTIDS.add(s.slice(14, -2));
      else if (s.startsWith('[')) {
        const eq = s.indexOf('=');
        const attrName = s.slice(1, eq > 0 ? eq : -1);
        if (attrName && attrName !== 'data-ag-ext-plugin') authenticAttrSet.add(attrName);
      }
    }
  }
  const FOREIGN_CLASS_LIST = Object.freeze([...FOREIGN_CLASSES]);
  const AUTHENTIC_FOREIGN_ATTRS = Object.freeze([...authenticAttrSet]);
  const FOREIGN_OBSERVE_ATTRS = Object.freeze([
    ...new Set(['id', 'data-testid', 'class', 'data-ag-ext-plugin', ...AUTHENTIC_FOREIGN_ATTRS]),
  ]);
  const FOREIGN_NODE_SEL = foreignSels.join(',');
  const NATIVE_RIGHT_SEL = '[data-testid="send-button"],[data-testid="input-send-button"],[data-testid="voice-live-pill"],[data-testid="voice-start-button"],[data-tooltip-id="input-send-button-record-tooltip"],[data-testid="input-cancel-button"],[data-testid="stop-button"]';
  const MAIN_ANCHOR_SEL = '.agy-composer-footer,[data-testid="agent-input-box"],[data-testid="home-greeting"],[data-testid="conversation-view"]';

  const _foreignCache = new WeakMap();
  const _prismStampedExt = new WeakSet();
  let _prismStampedCount = 0;
  let _cacheEpoch = 1;

  function invalidateForeignCache() {
    _cacheEpoch += 1;
    return _cacheEpoch;
  }

  function getCacheEpoch() {
    return _cacheEpoch;
  }

  function getActiveDomBus() {
    const winBus = typeof window !== 'undefined' && window ? window.__agPrismDomBus || window.__agDomBus : null;
    const bus = winBus || (G && (G.__agPrismDomBus || G.__agDomBus)) || null;
    return bus && typeof bus.isObserving === 'function' ? bus : null;
  }

  function isDomBusCacheTrusted(busArg) {
    const bus = busArg || getActiveDomBus();
    if (!bus) return false;
    if (typeof bus.isForeignCacheObserving === 'function') return bus.isForeignCacheObserving() === true;
    return bus.isObserving() === true;
  }

  const hasA = (el, k) => Boolean(el && (typeof el.hasAttribute === 'function' ? el.hasAttribute(k) : typeof el.getAttribute === 'function' && el.getAttribute(k) !== null));
  const getA = (el, k) => (el && typeof el.getAttribute === 'function' ? el.getAttribute(k) : null);
  const parentOf = (el) => (el && (el.parentElement || el.parentNode)) || null;
  const normEl = (n) => (n && n.nodeType === 3 ? parentOf(n) : n || null);
  const isEl = (n) => Boolean(n && (n.nodeType === 1 || (n.nodeType === undefined && typeof n.tagName === 'string')));
  const isPrismOwn = (el) => Boolean(el && (el.id === 'ag-prism-pulse-bar' || el.id === 'ag-claude-style-css' || hasA(el, 'data-ag-owned') || hasA(el, 'data-ag-prism-fallback') || hasA(el, 'data-ag-prism-pulse-bar')));
  const isPrismPulse = (el) => Boolean(el && (el.id === 'ag-prism-pulse-bar' || hasA(el, 'data-ag-prism-pulse-bar') || hasA(el, 'data-ag-prism-fallback')));

  function markPrismForeignStamp(el) {
    if (!isEl(el) || isPrismOwn(el)) return false;
    if (hasA(el, 'data-ag-ext-plugin')) return false;
    if (typeof el.setAttribute !== 'function') return false;
    el.setAttribute('data-ag-ext-plugin', '1');
    if (!_prismStampedExt.has(el)) {
      _prismStampedExt.add(el);
      _prismStampedCount += 1;
    }
    return true;
  }

  function clearPrismForeignStamp(el) {
    if (!isEl(el) || !_prismStampedExt.has(el)) return false;
    _prismStampedExt.delete(el);
    if (_prismStampedCount > 0) _prismStampedCount -= 1;
    if (getA(el, 'data-ag-ext-plugin') === '1') {
      el.removeAttribute?.('data-ag-ext-plugin');
    }
    return true;
  }

  function isPrismForeignStamped(el) {
    return Boolean(isEl(el) && _prismStampedExt.has(el));
  }

  const hasForeignClass = (el) => {
    const cl = el.classList;
    if (cl && typeof cl.contains === 'function') {
      for (let i = 0; i < FOREIGN_CLASS_LIST.length; i++) {
        if (cl.contains(FOREIGN_CLASS_LIST[i])) return true;
      }
    }
    const rawCls = typeof el.className === 'string' ? el.className : '';
    if (!rawCls) return false;
    for (let i = 0; i < FOREIGN_CLASS_LIST.length; i++) {
      if (!rawCls.includes(FOREIGN_CLASS_LIST[i])) continue;
      const tokens = rawCls.trim().split(/\s+/);
      for (let j = 0; j < tokens.length; j++) {
        if (FOREIGN_CLASSES.has(tokens[j])) return true;
      }
      return false;
    }
    return false;
  };

  const isSelfForeign = (el) => {
    const id = String(el.id || getA(el, 'id') || '');
    if (id && (FOREIGN_IDS.has(id) || id.startsWith('ag-pulse-status-bar-') || id.startsWith('gemini-neko-'))) return true;
    const tid = String(getA(el, 'data-testid') || '');
    if (tid && FOREIGN_TESTIDS.has(tid)) return true;
    if (hasForeignClass(el)) return true;
    if (hasA(el, 'data-ag-ext-plugin') && !_prismStampedExt.has(el)) return true;
    for (let i = 0; i < AUTHENTIC_FOREIGN_ATTRS.length; i++) {
      if (hasA(el, AUTHENTIC_FOREIGN_ATTRS[i])) return true;
    }
    return false;
  };

  function isForeignPluginNode(rawEl) {
    const el = normEl(rawEl);
    if (!isEl(el)) return false;
    if (isPrismOwn(el)) {
      if (_prismStampedExt.has(el)) clearPrismForeignStamp(el);
      return false;
    }
    const bus = getActiveDomBus();
    const canUseCache = Boolean(bus && isDomBusCacheTrusted(bus) && el.isConnected !== false);
    if (canUseCache) {
      bus.drainPendingForeignEpoch?.();
      const hit = _foreignCache.get(el);
      if (hit && hit.ep === _cacheEpoch) return hit.v;
    }
    let res = false;
    for (let cur = el, d = 0; cur && d < 16; d++) {
      const tag = String(cur.tagName || '').toUpperCase();
      if (tag === 'HTML' || tag === 'BODY') break;
      if (isPrismOwn(cur)) { res = false; break; }
      if (isSelfForeign(cur)) { res = true; break; }
      cur = parentOf(cur);
    }
    if (!res && _prismStampedExt.has(el)) {
      clearPrismForeignStamp(el);
    }
    if (canUseCache) {
      try { _foreignCache.set(el, { ep: _cacheEpoch, v: res }); } catch {}
    }
    return res;
  }

  const EXT_SUB_SEL = '[role="menu"],div[role="dialog"],.ces-ag-effort-row,.agy-overlay,.surface-glass,[data-testid="context-menu-popup"],[data-testid="context-menu-submenu-popup"]';
  const markExtSub = (el) => {
    markPrismForeignStamp(el);
    if (el.querySelectorAll && (el.firstElementChild || el.children?.length)) {
      const subs = el.querySelectorAll(EXT_SUB_SEL) || [];
      for (let i = 0; i < subs.length; i++) markPrismForeignStamp(subs[i]);
    }
  };
  const clearStalePrismStampsInSubtree = (rootEl) => {
    if (_prismStampedCount <= 0 || !isEl(rootEl) || !rootEl.querySelectorAll || !(rootEl.firstElementChild || rootEl.children?.length)) return;
    const tag = String(rootEl.tagName || '').toUpperCase();
    if (tag === 'HTML' || tag === 'BODY') return;
    const stamped = rootEl.querySelectorAll('[data-ag-ext-plugin="1"]') || [];
    for (let i = 0; i < stamped.length; i++) {
      if (_prismStampedExt.has(stamped[i])) isForeignPluginNode(stamped[i]);
    }
  };
  function stampForeignMutation(m) {
    if (!m) return;
    if (isEl(m.target)) {
      if (isForeignPluginNode(m.target)) {
        markPrismForeignStamp(m.target);
      } else if (_prismStampedCount > 0 && m.type !== 'childList') {
        clearStalePrismStampsInSubtree(m.target);
      }
    }
    const aN = m.addedNodes;
    if (!aN || !aN.length) return;
    const canWalk = FOREIGN_NODE_SEL && !m.target?.closest?.('[data-testid="agent-response"],[data-testid="planner-response-text"],[data-testid="user-message"]');
    for (let j = 0; j < aN.length; j++) {
      const nd = aN[j];
      if (!isEl(nd)) continue;
      if (isForeignPluginNode(nd)) markExtSub(nd);
      else {
        if (_prismStampedCount > 0) clearStalePrismStampsInSubtree(nd);
        if (canWalk && nd.querySelectorAll && (nd.firstElementChild || nd.children?.length)) {
          const hits = nd.querySelectorAll(FOREIGN_NODE_SEL) || [];
          for (let k = 0; k < hits.length; k++) if (isForeignPluginNode(hits[k])) markExtSub(hits[k]);
        }
      }
    }
  }

  function isForeignMutation(m) {
    if (!m) return false;
    if (isForeignPluginNode(m.target)) return true;
    const a = m.addedNodes, r = m.removedNodes, al = a ? a.length : 0, rl = r ? r.length : 0;
    if (!al && !rl) return false;
    for (let i = 0; i < al; i++) if (!isForeignPluginNode(a[i])) return false;
    for (let i = 0; i < rl; i++) if (!isForeignPluginNode(r[i])) return false;
    return true;
  }

  const NO_TR_ATTRS = Object.freeze([
    ['translate', 'no'],
    ['data-no-translate', 'true'],
    ['data-ag-localization-skip', 'true'],
    ['data-agy-no-translate', 'true'],
    ['data-antigravity-zh-skip', '1'],
    ['data-ag-no-i18n', ''],
    ['data-agi18n-ignore', 'true'],
  ]);
  function markNoTranslate(el, extra) {
    if (!el || typeof el.setAttribute !== 'function') return el;
    for (let i = 0; i < NO_TR_ATTRS.length; i++) {
      const [k, v] = NO_TR_ATTRS[i];
      if (getA(el, k) !== v) el.setAttribute(k, v);
    }
    if (extra && typeof extra === 'object') {
      for (const [k, v] of Object.entries(extra)) {
        if (v !== undefined && v !== null) {
          const sv = String(v);
          if (getA(el, k) !== sv) el.setAttribute(k, sv);
        }
      }
    }
    return el;
  }

  const isAcePanelOnly = (win) => { try { return Boolean(win && typeof win === 'object' && (win.__AGY_ZHCN_PANEL_ONLY__ === true || win.__AGY_ZHCN__?.strategy === 'panel-only')); } catch { return false; } };

  function matchProv(row, doc, win) {
    const [, id, sels, sids, globs, opts] = row;
    try {
      if (id === 'antigravity-desktop-zhcn' && isAcePanelOnly(win)) return false;
      if (win) {
        for (const g of globs) { try { if (g !== '__agClaudeStyle' && win[g] !== undefined && win[g] !== null && win[g] !== false) return true; } catch {} }
        if (opts?.hostGlobal) { try { const hv = win[opts.hostGlobal]; if (hv && !hv.__prismFallback) return true; } catch {} }
      }
      if (doc) {
        for (const sid of sids) { try { const el = (typeof doc.getElementById === 'function' ? doc.getElementById(sid) : null) || doc.querySelector?.('#' + sid); if (el && !isPrismOwn(el)) return true; } catch {} }
        for (const sel of sels) {
          try {
            const list = typeof doc.querySelectorAll === 'function' ? Array.from(doc.querySelectorAll(sel) || []) : (typeof doc.querySelector === 'function' ? [doc.querySelector(sel)].filter(Boolean) : []);
            if (list.some((el) => el && !isPrismOwn(el))) return true;
          } catch {}
        }
      }
    } catch {}
    return false;
  }

  function detectExternalPlugins(doc, win) {
    const out = { ctx: [], i18n: [], omni: [], coexistB: [], mutex: [], heavyThemes: [] };
    try {
      for (const row of PROVIDERS) {
        if (!matchProv(row, doc, win)) continue;
        const [grp, id, , , , opts] = row;
        const item = { id, ...(opts?.category ? { category: opts.category } : {}), ...(opts?.isRtl ? { isRtl: true } : {}), ...(opts?.isHeavyTheme ? { isHeavyTheme: true } : {}), ...(opts?.severity ? { severity: opts.severity } : {}) };
        out[grp].push(item);
        if (grp === 'mutex') {
          if (opts?.category === 'omni') out.omni.push(item);
          if (opts?.isHeavyTheme) out.heavyThemes.push(item);
        }
      }
    } catch {}
    return out;
  }

  function tagNativeFooterRight(ft) {
    if (!ft || !ft.children) return;
    for (let i = 0; i < ft.children.length; i++) {
      const ch = ft.children[i];
      if (!isEl(ch)) continue;
      const isRight = !isPrismPulse(ch) && !isForeignPluginNode(ch) && Boolean(ch.matches?.(NATIVE_RIGHT_SEL) || ch.querySelector?.(NATIVE_RIGHT_SEL));
      if (isRight) { if (getA(ch, 'data-ag-cs-native-footer-right') !== '1') ch.setAttribute?.('data-ag-cs-native-footer-right', '1'); }
      else if (hasA(ch, 'data-ag-cs-native-footer-right')) ch.removeAttribute?.('data-ag-cs-native-footer-right');
    }
  }

  let _seedScheduled = false, _seedTimer = null, _seedDoc = null, _seedDclFn = null, _seedGen = 0;
  function cancelCompatSeedProbe() {
    _seedGen += 1;
    if (_seedTimer !== null) { try { clearTimeout(_seedTimer); } catch {} _seedTimer = null; }
    if (_seedDoc && _seedDclFn) { try { _seedDoc.removeEventListener?.('DOMContentLoaded', _seedDclFn); } catch {} }
    _seedDoc = null; _seedDclFn = null; _seedScheduled = false;
  }

  function scheduleCompatSeedProbe({ doc, win, getCfg, isDestroyed, onApply, delayMs } = {}) {
    if (_seedScheduled || !doc || !win || isDestroyed?.() || win.__agPrismCompatSeededDone || getCfg?.()?.compatSeeded !== false) return false;
    _seedScheduled = true;
    const gen = ++_seedGen;
    const ms = Number.isFinite(delayMs) && delayMs >= 0 ? delayMs : 1500;
    const maxAttempts = 3;
    let attempts = 0;
    const stop = () => { if (_seedGen === gen) cancelCompatSeedProbe(); };
    const isSeedStale = () => _seedGen !== gen || isDestroyed?.() || win.__agPrismCompatSeededDone || getCfg?.()?.compatSeeded !== false;
    const runAttempt = async () => {
      if (isSeedStale()) return stop();
      attempts += 1;
      if (!doc.querySelector?.(MAIN_ANCHOR_SEL)) {
        if (attempts < maxAttempts) return scheduleNext();
        return stop();
      }
      const res = detectExternalPlugins(doc, win);
      let ack = false;
      try {
        ack = await onApply?.({ compatSeeded: true, telemetryModule: res.ctx.length > 0 ? 'off' : 'on', hostLocalization: res.i18n.some((x) => !x.isRtl) ? 'off' : 'on', omniModule: res.omni.length > 0 ? 'off' : 'on' });
      } catch { ack = false; }
      if (isSeedStale()) return stop();
      const ackOk = Boolean(ack && (typeof ack === 'object' ? ack.ok === true : true));
      if (ackOk) {
        win.__agPrismCompatSeededDone = true;
        return stop();
      }
      if (attempts < maxAttempts) return scheduleNext();
      return stop();
    };
    const scheduleNext = () => {
      if (isSeedStale() || attempts >= maxAttempts) return stop();
      _seedTimer = setTimeout(() => { _seedTimer = null; void runAttempt(); }, ms);
      _seedTimer?.unref?.();
    };
    if (doc.readyState === 'loading' && typeof doc.addEventListener === 'function') {
      _seedDoc = doc; _seedDclFn = () => { _seedDoc = null; _seedDclFn = null; if (_seedGen === gen) scheduleNext(); };
      doc.addEventListener('DOMContentLoaded', _seedDclFn, { once: true });
    } else scheduleNext();
    return true;
  }

  function clearThirdPartyMutex(doc) {
    try {
      const html = doc && doc.documentElement;
      if (html && typeof html.hasAttribute === 'function' && html.hasAttribute('data-ag-prism-mutex')) {
        html.removeAttribute('data-ag-prism-mutex');
      }
    } catch {}
  }

  function syncThirdPartyMutex({ doc, win, detected } = {}) {
    const res = detected || detectExternalPlugins(doc, win);
    try {
      const html = doc && doc.documentElement;
      if (html) {
        const hasClaudeStyle = Array.isArray(res.mutex) && res.mutex.some((m) => m && m.id === 'agy-claude-style');
        if (hasClaudeStyle) {
          if (typeof html.getAttribute !== 'function' || html.getAttribute('data-ag-prism-mutex') !== 'agy-claude-style') {
            html.setAttribute?.('data-ag-prism-mutex', 'agy-claude-style');
          }
        } else {
          clearThirdPartyMutex(doc);
        }
      }
    } catch {}
    return res;
  }

  function getThirdPartyDiagnostics(doc, win) {
    try {
      return detectExternalPlugins(doc, win);
    } catch {
      return { ctx: [], i18n: [], omni: [], coexistB: [], mutex: [], heavyThemes: [] };
    }
  }

  return {
    FOREIGN_NODE_SEL,
    AUTHENTIC_FOREIGN_ATTRS,
    FOREIGN_OBSERVE_ATTRS,
    markNoTranslate,
    markPrismForeignStamp,
    clearPrismForeignStamp,
    isPrismForeignStamped,
    invalidateForeignCache,
    getCacheEpoch,
    isForeignPluginNode,
    isForeignMutation,
    stampForeignMutation,
    isAcePanelOnly,
    detectExternalPlugins,
    tagNativeFooterRight,
    scheduleCompatSeedProbe,
    cancelCompatSeedProbe,
    clearThirdPartyMutex,
    syncThirdPartyMutex,
    getThirdPartyDiagnostics,
  };
});
