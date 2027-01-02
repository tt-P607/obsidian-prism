// Obsidian Prism Dock -- Unified State Bus
(function (R, F) {
  'use strict';
  const a = F(R);
  if (R) R.__agPrismDockStore = a;
  if (typeof globalThis !== 'undefined' && globalThis && globalThis !== R) globalThis.__agPrismDockStore = a;
  if (typeof window !== 'undefined' && window && window !== R) window.__agPrismDockStore = a;
  if (typeof module === 'object' && module && module.exports) module.exports = a;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (G) {
  'use strict';

  const isObj = (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v));
  const isFn = (v) => typeof v === 'function';
  const isTheme = (v) => v === 'dark' || v === 'light';
  const isOv = (v) => v === 'auto' || isTheme(v);
  const F = Object.freeze;
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const fill = (v, ks) => Object.fromEntries(ks.split(' ').map((k) => [k, v]));
  const META = (isObj(G?.__agPrismDockMeta) ? G.__agPrismDockMeta : null)
    || (typeof window !== 'undefined' && isObj(window.__agPrismDockMeta) ? window.__agPrismDockMeta : null) || null;

  const NON_ENUM = F({
    features: F({ wallpaper: true, mascot: true, ai: true }),
    lang: 'auto', homeMode: 'studio', ripple: 'on', composer: 'on', promptStyle: 'studio', sidebar: 'on',
  });

  const DEF = (() => {
    const o = {};
    if (isObj(META?.defaults)) {
      for (const [k, v] of Object.entries(META.defaults)) if (!own(NON_ENUM, k)) o[k] = isObj(v) ? F({ ...v }) : v;
    } else {
      Object.assign(
        o,
        /* CH20_ELIDE_START */
        {
          ...fill('auto', 'language themeOverride telemetryModule effortSliderModule hostLocalization'),
          ...fill('off', 'thoughtTranslate convRipple sidebarNavFold projectPartitions sidebarStudio autoUpdate sidePanelVerticalTabs customCss promptEnhancer contextGuard composerDrafts batterySaver sideStageMiniPod'),
          ...fill(true, 'homeRipple homeGlow composerRestyle sidebarRestyle smoothCaret contextMenu showDownloadableContent titlebarIconBlend themeAutoUpdate'),
          ...fill(false, 'ignoreReducedMotion sidebarCompact codeLigatures autoArchiveOnExit prismDockPinned telemetrySpeedCard telemetryPassiveQuotaOnly'),
          ...fill('', 'chatFontCustom codeFontCustom hiddenDockTabs uiFontCustom terminalFontCustom telemetryMetrics telemetryCardOrder'),
          ...fill('default', 'chatFont codeFont uiFontSize uiFont terminalFont'),
          ...fill('studio', 'homeLayout placeholderStyle'),
          ...fill('balanced', 'performanceMode cornerStyle'),
          ...fill('on', 'composerPrismRim effortMemory omniModule storageGuard hostPerf inlineDiff strictInputFocus codexFlow sideStage nativeSkin convReorder'),
          palette: 'obsidian', preAstraPalette: '', lightPreset: 'crystal', darkAura: 'subtle', darkAuraStyle: 'prism',
          motionLevel: 'ultra', targetFps: '180', telemetryQuotaMode: 'compact', telemetryVialMode: 'vial',
          periodicModelPicker: 'standard', thoughtTrigger: 'preload', thoughtView: 'immersive', mascot: 'crab',
          logoInk: 'accent', scrollBottomMotion: 'smooth', accentTone: 'follow', ambientIntensity: '100',
          linkTarget: 'builtin', updateChannel: 'stable', pollIntervalMs: 2500, configVersion: 1, themeId: 'classic',
          borealisHomePreset: 'terracotta', userBubbleStyle: 'classic', permissionIconTone: 'off',
          chatFontWeight: 'standard', spinnerTone: 'classic', compactThreshold: '80',
          effortMemoryMap: F({}), themePrefs: F({}),
        }
        /* CH20_ELIDE_END */
      );
    }
    for (const [k, v] of Object.entries(NON_ENUM)) Object.defineProperty(o, k, { value: v, enumerable: false });
    return F(o);
  })();

  const OPT_DEF = F(isObj(META?.optionalDefaults) ? { ...META.optionalDefaults } : { autoPromptCdpRelaunch: true });
  const FRESH_OVR = F({
    configVersion: 2, homeRipple: false, ripple: 'off', homeGlow: false,
    hiddenDockTabs: 'wallpaper,mascot,ai', mascot: 'off', convRipple: 'off',
    features: F({ wallpaper: false, mascot: false, ai: false }),
  });
  const WDF = F({
    enabled: false, preWallpaperTheme: '', preWallpaperHostMode: 0, syncLightDarkSlot: false,
    directorMood: 'auto', stage: 'melt', opacity: 0.36, exposure: 0.36, blurPx: 0, fit: 'cover',
    pauseOnBlur: true, adaptiveTint: true, bottomAura: true,
  });
  const WSD = F({ dark: F({ opacity: 0.36, exposure: 0.36 }) });
  const SB = new Set(Array.isArray(META?.strictOnBoolKeys) ? META.strictOnBoolKeys
    : (/* CH20_ELIDE_START */ 'ignoreReducedMotion sidebarCompact codeLigatures autoArchiveOnExit prismDockPinned telemetrySpeedCard telemetryPassiveQuotaOnly'.split(' ') /* CH20_ELIDE_END */ || []));
  const OB = new Set(Array.isArray(META?.onOffEnumKeys) ? META.onOffEnumKeys
    : (/* CH20_ELIDE_START */ 'telemetryModule effortSliderModule effortMemory sidebarNavFold projectPartitions omniModule sidebarStudio autoUpdate sidePanelVerticalTabs customCss promptEnhancer contextGuard storageGuard hostPerf composerDrafts inlineDiff strictInputFocus batterySaver codexFlow sideStage sideStageMiniPod nativeSkin convReorder'.split(' ') /* CH20_ELIDE_END */ || []));
  const LEG = F({
    palette: F({ claude: 'warm' }),
    preAstraPalette: F({ claude: 'warm' }),
    performanceMode: F({ auto: 'balanced', eco: 'performance' }),
    mascot: F({ dual: 'crab', 'r:c1,k1': 'crab', 'r:c1,k1+m': 'minis', 'r:c1,k1,d1,w1': 'quad', 'r:c1,k1,d1,w1+m': 'quad-minis' }),
    periodicModelPicker: F({ true: 'standard', on: 'standard', '2d': 'standard', lowpower: 'standard', '3d': 'keyboard3d', false: 'off' }),
    convRipple: F({ true: 'medium', on: 'medium', false: 'off' }),
    composerPrismRim: F({ true: 'on', rainbow: 'on', false: 'off' }),
  });

  function normCfgVal(k, r) {
    if (r === undefined || r === null) return r;
    if ((k === 'telemetryMetrics' || k === 'telemetryCardOrder') && Array.isArray(r)) return r.join(',');
    const d = own(DEF, k) ? DEF[k] : OPT_DEF[k];
    const sl = (typeof r === 'string' ? r : String(r)).trim().toLowerCase();
    if (typeof d === 'boolean') {
      if (typeof r === 'boolean') return r;
      if (sl === 'on' || sl === 'true' || sl === '1') return true;
      if (sl === '' || sl === 'off' || sl === 'false' || sl === '0') return false;
      return SB.has(k) ? false : Boolean(sl);
    }
    if (OB.has(k) && (typeof r === 'boolean' || sl === 'true' || sl === 'false')) return r === true || sl === 'true' ? 'on' : 'off';
    if (k === 'language' && typeof r === 'string' && /^(?:yue(?:-|$)|zh-yue$)|cantonese/.test(sl.replace(/_/g, '-'))) return 'zh-CN';
    const m = LEG[k];
    const key = k === 'periodicModelPicker' || k === 'convRipple' || k === 'composerPrismRim' ? sl : String(r);
    if (m && own(m, key)) return m[key];
    if (k === 'convRipple' && (sl === 'subtle' || sl === 'medium' || sl === 'full')) return sl;
    if (k === 'periodicModelPicker' && sl === 'standard') return sl;
    if (k === 'composerPrismRim' && (sl === 'on' || sl === 'silver' || sl === 'off')) return sl;
    return typeof d === 'number' && (typeof r === 'number' || (typeof r === 'string' && r.trim() !== '')) && Number.isFinite(+r) ? +r : r;
  }

  const nPre = (r, fb = '') => (isOv(r) ? r : (isOv(fb) ? fb : ''));
  const nHost = (v, fb = 0) => {
    const n = typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
    return n === 0 || n === 1 || n === 2 || n === 3 ? n : (fb === 1 || fb === 2 || fb === 3 ? fb : 0);
  };
  const cSlot = (o) => (isObj(o) ? { ...o, ...(isObj(o.source) ? { source: { ...o.source } } : null) } : {});
  const cMap = (r, fb) => Array.isArray(r) ? r.map((x) => (isObj(x) ? { ...x } : x))
    : isObj(r) ? Object.fromEntries(Object.entries(r).map(([k, v]) => [k, isObj(v) ? { ...v } : v]))
      : (fb !== undefined ? cMap(fb, {}) : {});
  const cSteam = (s) => (isObj(s) ? { ...s, ...(Array.isArray(s.items) ? { items: s.items.map((x) => (isObj(x) ? { ...x } : x)) } : null) } : null);
  const WP_O = ['diagnostics', 'masterAssets', 'slotMediaUrls', 'slotMediaTypes', 'slotMediaMeta'];

  function copyWp(o, a, b, p) {
    const st = cSteam(a?.steam) || p?.steam;
    if (st) o.steam = st;
    for (const k of WP_O) {
      const v = isObj(a?.[k]) ? a[k] : (isObj(b?.[k]) ? b[k] : (isObj(p?.[k]) ? p[k] : null));
      if (v) o[k] = { ...v };
    }
    for (const k of ['studioBaseUrl', 'studioToken']) {
      const v = (typeof a?.[k] === 'string' && a[k]) || (typeof b?.[k] === 'string' && b[k]) || (typeof p?.[k] === 'string' && p[k]) || '';
      if (v) o[k] = v;
    }
    for (const k of ['mediaUrl', 'mediaPath', 'mediaType']) {
      if (a && own(a, k) && typeof a[k] === 'string') o[k] = a[k];
      else if (b && own(b, k) && typeof b[k] === 'string') o[k] = b[k];
      else if (typeof p?.[k] === 'string' && p[k]) o[k] = p[k];
    }
    const sp = +(a?.studioPort || b?.studioPort || p?.studioPort || 0);
    if (Number.isInteger(sp) && sp > 0) o.studioPort = sp;
    if (a && a.serverRunning !== undefined) o.serverRunning = Boolean(a.serverRunning);
    else if (p && p.serverRunning !== undefined) o.serverRunning = p.serverRunning;
    return o;
  }

  const cloneWp = (w) => {
    const slots = { dark: cSlot(w.slots?.dark), light: cSlot(w.slots?.light) };
    const cfg = isObj(w.config) ? { ...w.config } : {};
    cfg.slots = { dark: cSlot(slots.dark), light: cSlot(slots.light) };
    return copyWp({
      effectiveSlotKey: 'dark', activeSlotKey: 'dark', syncLightDarkSlot: false,
      preWallpaperTheme: nPre(w.preWallpaperTheme),
      preWallpaperHostMode: nHost(w.preWallpaperHostMode, w.config?.preWallpaperHostMode),
      slots, mediaPresets: cMap(w.mediaPresets, {}), config: cfg,
    }, w, null, null);
  };

  /* CH20_ELIDE_START */
  const bV = (v) => (v === true || v === 'true' || v === 'on' ? true : (v === false || v === 'false' || v === 'off' ? false : null));
  const nNum = (v) => (typeof v === 'number' ? (Number.isFinite(v) ? v : NaN) : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN));
  const eqO = (a, b, d = 0) => a === b || (d <= 4 && isObj(a) && isObj(b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => own(b, k) && eqO(a[k], b[k], d + 1)));
  const eqFb = (a, b) => {
    if (a == null || b == null) return a === b;
    if ((typeof a === 'number' && !Number.isFinite(a)) || (typeof b === 'number' && !Number.isFinite(b))) return false;
    if (a === b) return true;
    if (isObj(a) && isObj(b)) return eqO(a, b);
    const ba = bV(a), bb = bV(b);
    if (typeof a === 'boolean' || typeof b === 'boolean' || (ba !== null && bb !== null)) return ba !== null && ba === bb;
    if (typeof a === 'number' || typeof b === 'number') {
      const na = nNum(a), nb = nNum(b);
      return Number.isFinite(na) && Number.isFinite(nb) && Math.abs(na - nb) <= 1e-6;
    }
    return false;
  };
  /* CH20_ELIDE_END */

  const eqVal = (a, b) => {
    const f = G?.__agPrismDockBridges?.eqVal || (typeof window !== 'undefined' ? window.__agPrismDockBridges?.eqVal : null);
    return isFn(f) ? f(a, b) : (typeof eqFb === 'function' ? eqFb(a, b) : a === b);
  };
  const dTheme = (x) => {
    try {
      const a = (x?.doc || x?.win?.document || (typeof document !== 'undefined' ? document : null))?.documentElement?.getAttribute?.('data-ag-cs-theme');
      if (isTheme(a)) return a;
    } catch {}
    return 'dark';
  };

  function createDockStore(init = {}) {
    const o = isObj(init) ? init : {};
    const ls = new Set();
    const c0 = {
      ...DEF, features: { ...DEF.features },
      lang: 'auto', homeMode: 'studio', ripple: 'on', composer: 'on', promptStyle: 'studio', sidebar: 'on',
      ...(isObj(o.config) ? o.config : null),
    };
    const ov0 = isOv(o.themeOverride) ? o.themeOverride : (isOv(c0.themeOverride) ? c0.themeOverride : 'auto');
    c0.themeOverride = ov0;
    const w0 = isObj(o.wallpaper) ? o.wallpaper : {};
    const st = {
      config: c0, themeOverride: ov0,
      resolvedTheme: isTheme(o.resolvedTheme) ? o.resolvedTheme : (isTheme(ov0) ? ov0 : 'dark'),
      lang: typeof o.lang === 'string' && o.lang ? o.lang : (c0.language || 'auto'),
      wallpaper: {
        effectiveSlotKey: 'dark', activeSlotKey: 'dark', syncLightDarkSlot: false,
        preWallpaperTheme: nPre(w0.preWallpaperTheme, w0.config?.preWallpaperTheme),
        preWallpaperHostMode: nHost(w0.preWallpaperHostMode, w0.config?.preWallpaperHostMode),
        slots: { dark: cSlot(w0.slots?.dark), light: cSlot(w0.slots?.light) },
        mediaPresets: cMap(w0.mediaPresets, {}),
        config: isObj(w0.config) ? { ...w0.config } : {},
      },
    };

    const getState = () => ({
      config: { ...st.config }, themeOverride: st.themeOverride,
      resolvedTheme: st.resolvedTheme, lang: st.lang, wallpaper: cloneWp(st.wallpaper),
    });
    const notify = (m) => {
      if (!ls.size) return;
      const sn = getState();
      for (const fn of [...ls]) try { fn(sn, m || {}); } catch {}
    };
    const subscribe = (fn) => (isFn(fn) ? (ls.add(fn), () => { ls.delete(fn); }) : () => {});

    const applyWp = (ws, si) => {
      if (!isObj(ws)) return getState().wallpaper;
      const src = isObj(ws.config) ? ws.config : (isObj(ws.cfg) ? ws.cfg : ws), cw = st.wallpaper;
      const ss = isObj(ws.slots) ? ws.slots : (isObj(src.slots) ? src.slots : null);
      const nD = ss && isObj(ss.dark) ? { ...cw.slots.dark, ...cSlot(ss.dark) } : { ...cw.slots.dark };
      const nL = ss && isObj(ss.light) ? { ...cw.slots.light, ...cSlot(ss.light) } : { ...cw.slots.light };
      if (isObj(ws.slotCfg)) Object.assign(nD, cSlot(ws.slotCfg));
      const pre = nPre(ws.preWallpaperTheme !== undefined ? ws.preWallpaperTheme : src.preWallpaperTheme, cw.preWallpaperTheme);
      const preH = nHost(ws.preWallpaperHostMode !== undefined ? ws.preWallpaperHostMode : src.preWallpaperHostMode, cw.preWallpaperHostMode);
      const pr = Array.isArray(ws.mediaPresets) || isObj(ws.mediaPresets) ? ws.mediaPresets : (Array.isArray(src.mediaPresets) || isObj(src.mediaPresets) ? src.mediaPresets : null);
      const mc = { ...cw.config };
      for (const [k, v] of Object.entries(src)) if (!/^(?:slots|mediaPresets|config|cfg|slotCfg)$/.test(k)) mc[k] = v;
      mc.syncLightDarkSlot = false;
      mc.activeSlotKey = mc.effectiveSlotKey = 'dark';
      mc.slots = { dark: cSlot(nD), light: cSlot(nL) };
      if (pre) mc.preWallpaperTheme = pre;
      mc.preWallpaperHostMode = preH;
      st.wallpaper = copyWp({
        effectiveSlotKey: 'dark', activeSlotKey: 'dark', syncLightDarkSlot: false,
        preWallpaperTheme: pre, preWallpaperHostMode: preH, slots: { dark: nD, light: nL },
        mediaPresets: pr !== null ? cMap(pr) : cMap(cw.mediaPresets, {}), config: mc,
      }, ws, src, cw);
      if (!si) notify({ type: 'wallpaper' });
      return getState().wallpaper;
    };

    const setWallpaperState = (ws) => applyWp(ws, false);
    const syncFromShell = (sn) => {
      if (!isObj(sn)) return getState();
      if (isObj(sn.config)) st.config = { ...st.config, ...sn.config };
      const nO = isOv(sn.themeOverride) ? sn.themeOverride : (isOv(st.config.themeOverride) ? st.config.themeOverride : st.themeOverride);
      st.themeOverride = st.config.themeOverride = nO;
      const cd = sn.resolvedTheme || sn.effectiveTheme || sn.theme;
      if (isTheme(cd)) st.resolvedTheme = cd; else if (isTheme(nO)) st.resolvedTheme = nO;
      if (typeof sn.lang === 'string' && sn.lang.trim()) st.lang = sn.lang.trim();
      else if (typeof st.config.language === 'string' && st.config.language.trim()) st.lang = st.config.language.trim();
      const ws = isObj(sn.wallpaper) ? sn.wallpaper : (isObj(sn.wallpaperState) ? sn.wallpaperState : null);
      if (ws) applyWp(ws, true);
      notify({ type: 'sync' });
      return getState();
    };

    const getDefaultValue = (k) => {
      if (typeof k !== 'string' || !k) return undefined;
      if (k.startsWith('wp.')) {
        const f = k.slice(3);
        return own(WSD.dark, f) ? WSD.dark[f] : (own(WDF, f) ? WDF[f] : undefined);
      }
      if (Number(st.config?.configVersion) >= 2 && own(FRESH_OVR, k)) return FRESH_OVR[k];
      return own(DEF, k) ? DEF[k] : (own(OPT_DEF, k) ? OPT_DEF[k] : undefined);
    };

    const rWp = (f) => {
      const w = st.wallpaper, sl = w.slots?.dark || {}, c = w.config || {};
      if (f === 'opacity' || f === 'exposure') return sl.exposure ?? sl.opacity ?? c.exposure ?? c.opacity;
      if (f === 'syncLightDarkSlot') return false;
      if (f === 'preWallpaperTheme') return w.preWallpaperTheme || c.preWallpaperTheme || '';
      if (f === 'preWallpaperHostMode') return w.preWallpaperHostMode || c.preWallpaperHostMode || 0;
      if (f === 'adaptiveTint') return c.adaptiveTint;
      if (f === 'bottomAura') return sl.advanced?.bottomAura ?? c.advanced?.bottomAura ?? sl.bottomAura ?? c.bottomAura;
      return sl[f] !== undefined ? sl[f] : c[f];
    };

    const isModified = (k) => {
      if (typeof k !== 'string' || !k) return false;
      const d = getDefaultValue(k);
      if (d === undefined) return false;
      if (k.startsWith('wp.')) { const v = rWp(k.slice(3)); return v != null && !eqVal(v, d); }
      const r = st.config[k];
      if (k === 'features' && isObj(r) && isObj(d)) return ['wallpaper', 'mascot', 'ai'].some((f) => Boolean(r[f]) !== Boolean(d[f]));
      if (isObj(r) && isObj(d)) return JSON.stringify(r) !== JSON.stringify(d);
      return r != null && !eqVal(normCfgVal(k, r), d);
    };

    const setConfigKey = (k, v, x) => {
      if (typeof k !== 'string' || !k) return Promise.resolve(null);
      if (k.startsWith('wp.')) {
        const f = k.slice(3);
        const p = f === 'opacity' ? { opacity: v, exposure: v }
          : f === 'bottomAura' ? { advanced: { ...(isObj(st.wallpaper.slots?.dark?.advanced) ? st.wallpaper.slots.dark.advanced : null), bottomAura: Boolean(v) } }
            : { [f]: v };
        applyWp({ slots: { dark: p }, config: p }, false);
        return isFn(x?.callWallpaper) ? Promise.resolve(x.callWallpaper('save-config', { activeSlotKey: 'dark', slot: 'dark', ...p })) : Promise.resolve({ ok: true });
      }
      st.config[k] = v;
      if (k === 'themeOverride' && isOv(v)) { st.themeOverride = v; st.resolvedTheme = isTheme(v) ? v : dTheme(x); }
      if ((k === 'language' || k === 'lang') && typeof v === 'string') st.lang = v;
      notify({ type: 'config', key: k, value: v });
      if (isFn(x?.patchConfig)) return Promise.resolve(x.patchConfig({ [k]: v }));
      if (isFn(x?.setSetting)) return Promise.resolve(x.setSetting(k, v));
      const w = x?.win || (typeof window !== 'undefined' ? window : G);
      if (isFn(w?.__agPrismSetting)) try { w.__agPrismSetting(JSON.stringify({ key: k, value: v })); } catch {}
      return Promise.resolve({ ok: true });
    };

    const setThemeMode = (m, x) => {
      const tg = isOv(m) ? m : (st.resolvedTheme === 'dark' ? 'light' : 'dark');
      const w = x?.win || (typeof window !== 'undefined' ? window : G);
      const fn = isFn(w?.__agPrismToggleTheme) ? w.__agPrismToggleTheme : (isFn(G?.__agPrismToggleTheme) ? G.__agPrismToggleTheme : null);
      if (fn) {
        let r = null;
        try { r = fn(tg); } catch {}
        const nO = isOv(r?.themeOverride) ? r.themeOverride : tg;
        const nE = isTheme(r?.effectiveTheme) ? r.effectiveTheme : (isTheme(nO) ? nO : dTheme(x));
        st.themeOverride = st.config.themeOverride = nO;
        st.resolvedTheme = nE;
        notify({ type: 'theme', themeOverride: nO, resolvedTheme: nE });
        return Promise.resolve(r || { ok: true, themeOverride: nO, effectiveTheme: nE });
      }
      return setConfigKey('themeOverride', tg, x);
    };

    return { getState, subscribe, syncFromShell, setConfigKey, setThemeMode, setWallpaperState, getDefaultValue, isModified };
  }

  const sg = createDockStore();
  return F({ DEFAULT_CONFIG: DEF, OPTIONAL_DEFAULTS: OPT_DEF, WALLPAPER_DEFAULTS: WDF, FRESH_OVR, createDockStore, normCfgVal, eqVal, ...sg });
});
