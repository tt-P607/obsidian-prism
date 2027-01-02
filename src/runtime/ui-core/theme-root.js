// Root theme attributes, CSS nesting flattener, absorbed modules & health poll.
let motionBinding = null;
// Standalone CSS nesting & :is() flattener (self-contained for legacy Chromium & VM tests)
function flattenMainStyleSheet() {
  if (typeof CSS !== 'undefined' && CSS.supports?.('selector(&)')) return;
  const el = document.getElementById?.('ag-prism-css');
  const rules = el?.sheet?.cssRules;
  const key = el?.getAttribute?.('data-ag-cs-css-hash') || CODE_HASH || '1';
  if (!rules?.length || el.getAttribute?.('data-ag-cs-flat') === key + ':' + (el.textContent || '').length) return;
  const scan = (s, start, fn) => {
    for (let i = start, q = ''; i <= s.length; i++) {
      const c = s[i];
      if (c === '\\') i++;
      else if (q) {
        if (c === q) q = '';
      } else if (c === '"' || c === "'") q = c;
      else if (fn(c, i)) return i;
    }
    return -1;
  };
  const splitC = (s) => {
    const o = [];
    let d = 0;
    let start = 0;
    scan(s, 0, (c, i) => {
      if (c === '(' || c === '[') d++;
      else if (c === ')' || c === ']') d--;
      else if ((!c || (c === ',' && !d)) && i >= start) {
        const t = s.slice(start, i).trim();
        if (t) o.push(t);
        start = i + 1;
      }
    });
    return o;
  };
  const expIs = (s) => {
    let br = 0;
    let nd = 0;
    const stk = [];
    const idx = scan(s, 0, (c, i) => {
      if (!c) return;
      if (c === '[') br++;
      else if (c === ']') br && br--;
      else if (!br) {
        if (c === '(') {
          const n = s.slice(i - 4, i) === ':not';
          if (n) nd++;
          stk.push(n);
        } else if (c === ')') {
          if (stk.pop()) nd--;
        } else if (!nd && c === ':' && s.slice(i, i + 4) === ':is(') return 1;
      }
    });
    if (idx < 0) return [s];
    let d = 0;
    const end = scan(s, idx + 3, (c) => (c === '(' ? (d++, 0) : c === ')' && !--d));
    const parts = end < 0 ? 0 : splitC(s.slice(idx + 4, end));
    if (!parts?.length || parts.length > 40 || (parts.length === 1 && /[\s>+~]/.test(parts[0]))) return [s];
    const pre = s.slice(0, idx);
    const post = s.slice(end + 1);
    const res = [];
    for (const p of parts) {
      for (const sub of expIs(pre + p + post)) if (res.push(sub) > 200) return [s];
    }
    return res;
  };
  const expSel = (s) => splitC(s).flatMap(expIs).join(',');
  const walk = (rs, ps) => {
    const out = [];
    for (const r of rs) {
      const tp = r.type;
      const sl = r.selectorText;
      const stCss = r.style?.cssText;
      const cr = r.cssRules;
      if (tp === 1) {
        const sel = ps
          ? splitC(ps)
              .flatMap((p) =>
                splitC(sl).map((c) => {
                  const fi = c.indexOf('&');
                  if (fi < 0) return p + ' ' + c;
                  if (!fi && c.indexOf('&', 1) < 0) return p + c.slice(1);
                  return c.replace(/&/g, ':is(' + p + ')');
                })
              )
              .join(',')
          : sl;
        if (stCss) out.push(expSel(sel) + '{' + stCss + '}');
        if (cr?.length) out.push(...walk(cr, sel));
      } else if (tp === 4 || tp === 12) {
        const inner = walk(cr || [], ps);
        if (inner.length)
          out.push((tp === 4 ? '@media ' : '@supports ') + r.conditionText + '{' + inner.join('\n') + '}');
      } else if (!sl && stCss && ps) {
        out.push(expSel(ps) + '{' + stCss + '}');
      } else if (r.cssText) {
        out.push(r.cssText);
      }
    }
    return out;
  };
  try {
    const flat = walk(rules, '').join('\n');
    if (flat)
      runGuardedMut(() => {
        el.textContent = flat;
        el.setAttribute?.('data-ag-cs-flat', key + ':' + flat.length);
      });
  } catch (_err) {
    return;
  }
}

let lastThemeKey = '';
let lastAppliedLang = '';
let lastAppliedMotion = '';
let lastAppliedTelemetry = '';
let lastMetricsKey = '';
let lastAbsorbedSyncKey = '';
let lastCrystalPrismCore = null;
let lastRootSig = '';
let lastExtTheme = false;
let tbOvTm = 0;
let strictFocusCtl = null;
let batteryPowerCtl = null;
let batterySyncDepth = 0;
let pollTimer = null;
let activePollMs = 0;
let hostThemeUnsub = null;
let hostThemeHealed = false;
const MOTION_OFF_STYLE_ID = 'ag-prism-motion-off-css';
const CS_BASE_S =
  'style|theme|theme-override|palette|light-preset|motion|perf-mode|target-fps|telemetry|telemetry-quota|effort-slider|effort-memory|thought-translate|accent|corners|scroll-bottom|code-font|ligatures|ambient|dark-aura|dark-aura-style|home|composer|prism-rim|spinner-tone|tb-icon-blend|logo-ink|sidebar|sidebar-compact|sb-fold|lang|telemetry-metrics|telemetry-speed-card|telemetry-card-order|telemetry-vial-mode|telemetry-vial';
const CS_BASE_K = spB(CS_BASE_S);

const syncOwnedStyle = (id, on, css) => {
  const el = byId(id);
  if (!on) {
    el?.remove?.();
    return;
  }
  if (!el && css) {
    const s = mkEl('style');
    s.id = id;
    sa(s, 'data-ag-owned', '1');
    s.textContent = css;
    (D.head || de())?.appendChild?.(s);
  }
};
const syncMotionOffStyle = (isOffFlag) =>
  syncOwnedStyle(MOTION_OFF_STYLE_ID, isOffFlag, getDomBus()?.MOTION_OFF_SCOPED_CSS);
const syncMotionSpringTokens = () => {
  const h = de();
  if (!isFn(h?.style?.setProperty) || !isFn(motionEngine?.springLinear)) return;
  safe(() => {
    const r = motionEngine.springLinear({ stiffness: 420, damping: 32, mass: 1 });
    const easing = isS(r) ? r : r?.easing;
    if (easing) {
      sp(h, '--ag-spring-sidebar-ease', easing);
      sp(h, '--ag-spring-sidebar-dur', `${rd((isO(r) && r.durationMs) || 300)}ms`);
    }
  });
};
const syncTitleBarOv = (td, defer) => {
  const run = () =>
    safe(() =>
      wMod('__agPrismTitleBarOverlay')?.syncTitleBarOverlay?.({
        win: W,
        doc: D,
        isDark: isDarkTheme(),
        palette: getEffPal(),
        lightPreset: getLightPreset(),
        teardown: td || isExtTheme(),
      })
    );
  if (defer && !td && isExtTheme()) {
    tbOvTm = cT(tbOvTm);
    tbOvTm = ST(() => {
      tbOvTm = 0;
      if (!destroyed) run();
    }, 420);
    return;
  }
  tbOvTm = cT(tbOvTm);
  run();
};
const syncStrictInputFocus = (active = !destroyed) =>
  safe(() => {
    const on = !!(active && !isOff(cfg[K_SIF]));
    if (strictFocusCtl) {
      if (strictFocusCtl.isEnabled?.() !== on) strictFocusCtl.setEnabled?.(on);
      return;
    }
    if (on)
      strictFocusCtl =
        wMod('__agPrismStrictInputFocus')?.mountStrictInputFocus?.({ win: W, doc: D, enabled: true }) || null;
  });
const isBatterySaverOn = () => isOn(cfg.batterySaver);
const isBatterySavingActive = () => !!(!destroyed && isBatterySaverOn() && batteryPowerCtl?.isSaving?.());
const onBatterySaverStateChange = () => {
  if (destroyed || batterySyncDepth > 0) return;
  lastRootSig = '';
  markAllDirty();
  applyRootAttrs(true);
  syncDock();
  runSync(true);
};
const syncBatteryPowerGuard = (active = !destroyed) =>
  safe(() => {
    const on = !!(active && isBatterySaverOn());
    const baseline = { motionLevel: getBaseMotLvl(), performanceMode: curPm() };
    batterySyncDepth++;
    try {
      if (batteryPowerCtl) {
        batteryPowerCtl.updateBaseline?.(baseline);
        batteryPowerCtl.setEnabled?.(on);
      } else if (on) {
        batteryPowerCtl =
          wMod('__agPrismBatteryPowerGuard')?.mountBatteryPowerGuard?.({
            win: W,
            doc: D,
            enabled: true,
            baseline,
            onStateChange: onBatterySaverStateChange,
          }) || null;
      }
    } finally {
      batterySyncDepth--;
    }
  });
const syncSnowEnh = () => {
  const cur = wp('SnowEnhancer');
  if (isExtTheme() || destroyed) {
    if (cur) {
      dstr(cur);
      delete W.__agPrismSnowEnhancer;
    }
    return;
  }
  if (cur && cur.getStatus?.().status !== 'destroyed') cur.syncState?.();
  else {
    W.__agPrismSnowEnhancer = gMod('__agPrismSnowEnhancerFactory')?.mountHolidaySnowEnhancer?.({
      root: W,
      doc: D,
      getDomBus: () => getDomBus(),
      onVisibilityChange: () => {
        if (!destroyed) qSync('c');
      },
    });
  }
};
W.__agPrismSyncSnowEnh = syncSnowEnh;

function syncAbsorbedModules(force) {
  const tel = getTel();
  const eff = wp('EffortSlider');
  const cp = gMod('__agCrystalPrismCore');
  const th = getTh();
  const thUi = wp('ThoughtSettingsUi');
  const omni = wp('Omni');
  const meta = wp('OmniServerMeta') || null;
  const sb = wp('Sidebar');
  const sbMeta = wp('SidebarMeta') || null;
  const ctxMenu = getCtx();
  const hiInst = wp('HostI18n');
  ownedCtxMenu = ctxMenu || null;

  const motionLv = getMotLvl();
  const ctxEnabled = !isOff(cfg.contextMenu) && !destroyed;
  const hiMode = aoMode('hostLocalization');
  const curLang = getLang();
  const key = [
    VERSION,
    curLang,
    motionLv,
    getTelemetryMode(),
    ...telCfg(),
    vmOf(),
    aoMode('effortSliderModule'),
    onOffMode('effortMemory'),
    hiMode,
    +(cfg.compatSeeded === true),
    getThoughtTranslateMode(),
    cfg.thoughtTrigger === 'expand' ? 'expand' : 'preload',
    tvOf(),
    onOffMode('omniModule'),
    ltOf(),
    +(cfg.sidebarStudio === 'on'),
    +ctxEnabled,
    meta?.baseUrl || '',
    sbMeta?.version || '',
    ...[sbMeta?.serviceReady, tel, eff, cp, hiInst, th, thUi, omni, sb, ctxMenu].map((x) => +!!x),
  ].join('|');
  if (!force && key === lastAbsorbedSyncKey) return;
  const crystalArrived = !!(cp && cp !== lastCrystalPrismCore);
  lastCrystalPrismCore = cp || null;
  lastAbsorbedSyncKey = key;

  for (const x of [tel, eff, th]) safe(() => x?.sync?.(cfg));
  if (crystalArrived) syncMP(latestPrimaryModelInfo);
  safe(() => {
    if (
      (hiMode !== 'off' && !/^(?:zh-(?:CN|TW)|tr|vi|pt-BR|ru)$/.test(curLang)) ||
      (cfg[K_CS] === true && hiMode === 'off')
    ) {
      dstr(hiInst);
      ra(de(), 'data-ag-prism-host-i18n');
    } else hiInst?.setMode?.(hiMode);
  });
  safe(() => (onOffMode('omniModule') === 'off' ? dstr(omni) : omni?.sync?.(cfg, meta)));
  safe(() => sb?.sync?.(cfg, sbMeta));
  safe(() => ctxMenu?.sync?.({ enabled: ctxEnabled, lang: curLang, motionLevel: motionLv }));
  safe(() => byId(SETTINGS_SEC_ID)?.__prismMountThoughtUi?.());
}

const refreshOpenUiForLanguage = () => {
  const inHero = !!qsD(`.agy-home ${S_HG}`);
  if (inHero && isStudioHome() && !hsMod()) reqHsCh();
  homeStudioCtl.syncGreeting(inHero);
  if (inHero && isStudioHome()) {
    homeStudioCtl.renderHomePanel(true);
    const hp = qsD('.ag-cs-home-panel');
    if (hp)
      sas(hp, [
        [A_PB, '1'],
        [A_PM, '1'],
      ]);
  }
  syncComposers(null);
  ensureSettingsSection();
  safe(() => {
    hostEnhancerCtl.onThemeChange?.(false);
    hostEnhancerCtl.sync?.();
  });
  syncAbsorbedModules();
  syncMP(latestPrimaryModelInfo);
  ensurePulseBridge(true);
};

const bindMot = () => safe(() => motionEngine?.bindMicroInteractions?.(W)) || null;
const isWallpaperForcedDark = (htb) => {
  const h = de();
  if (!h || thOv() !== 'dark' || (htb && htb.getRawMode?.(D, W) !== 3)) return false;
  const wpLive = ga(h, 'data-ag-wp-live');
  return ga(h, 'data-ag-prism-wallpaper') === 'on' || wpLive === '1' || wpLive === 'dark';
};
const unlockStickyThemeOverride = () => {
  if (thOv() === 'auto') return false;
  baseCfg.themeOverride = 'auto';
  cfg.themeOverride = 'auto';
  writeLsPatch({ themeOverride: 'auto' });
  emitWire('themeOverride', 'auto');
  return true;
};
const healLegacyHostTheme = () => {
  const htb = hostThBr();
  if (!htb) return false;
  safe(() => htb.cleanHtmlLegacyClasses?.(D));
  if (hostThemeHealed || !htb.isAvailable?.(D, W)) return false;
  hostThemeHealed = true;
  safe(() => htb.ensureAttached?.(D, W));
  if (!isWallpaperForcedDark(htb)) unlockStickyThemeOverride();
  return true;
};
const onHostThemeBridgeChange = (info) => {
  if (destroyed || !info) return;
  const htb = hostThBr();
  safe(() => htb?.cleanHtmlLegacyClasses?.(D));
  const wantDark = typeof info.resolvedDark === 'boolean' ? info.resolvedDark : isDarkTheme();
  const resolvedTheme = wantDark ? 'dark' : 'light';
  if (info.source === 'plugin') {
    if ((ga(de(), 'data-ag-cs-theme') === 'dark') !== wantDark) {
      lastRootSig = '';
      applyRootAttrs(true);
    }
    return;
  }
  unlockStickyThemeOverride();
  lastRootSig = '';
  applyRootAttrs(true);
  syncDock();
  safe(() => wp('VisualAccents')?.sync?.(cfg));
  safe(() => wp('NativeSkin')?.sync?.(cfg));
  for (const k of ['PeriodicPicker', 'PeriodicStub']) safe(() => wp(k)?.onHostTriggerChanged?.());
  safe(() => notifyMascot('theme-change', { theme: resolvedTheme }));
  if (typeof W.CustomEvent === 'function') {
    safe(() =>
      W.dispatchEvent?.(
        new W.CustomEvent('ag-prism-theme-switch', {
          detail: {
            mode: info.mode || 'auto',
            resolvedTheme,
            themeOverride: 'auto',
            effectiveTheme: resolvedTheme,
            hostMode: info.mode || 'auto',
            source: info.source || 'host',
            unifiedHostTheme: true,
            forceSlotSync: true,
          },
        })
      )
    );
  }
  qSync('t');
};
const initHostThemeSync = () => {
  const htb = hostThBr();
  if (!htb) return;
  healLegacyHostTheme();
  if (!hostThemeUnsub && isFn(htb.subscribe)) {
    hostThemeUnsub = safe(() => htb.subscribe(onHostThemeBridgeChange, { doc: D, win: W })) || null;
  }
};
function applyRootAttrs(forceAbsorbed) {
  const html = de();
  if (!html) return;
  if (!hostThemeHealed) healLegacyHostTheme();
  const lang = getLang();
  const natL = readNatI18n();
  const mLv = getMotLvl();
  const pm = effPm();
  const themeOv = thOv();
  const thStr = isDarkTheme() ? 'dark' : 'light';
  const tel = getTelemetryMode();
  const cn = getCornerStyle();
  const cf = cfg.codeFont || 'default';
  const lig = isOn(cfg.codeLigatures) ? '1' : '0';
  const igRm = !!cfg.ignoreReducedMotion;
  const tvOn = getThoughtTranslateMode() !== 'off';
  const tv = tvOf();
  const scOn = isCaretOn();
  const om = onOffMode('omniModule');
  const lt = ltOf();
  const vm = vmOf();
  const tc = telCfg();
  const csV = [
    '1',
    thStr,
    themeOv,
    getEffPal(),
    getLightPreset(),
    mLv,
    pm,
    getTargetFps(),
    tel,
    tc[0],
    aoMode('effortSliderModule'),
    onOffMode('effortMemory'),
    getThoughtTranslateMode(),
    getAccentTone(),
    cn,
    cfg.scrollBottomMotion,
    cf,
    lig,
    String(getAmbientFloat()),
    cfg.darkAura,
    cfg.darkAuraStyle,
    cfg[K_HL],
    cfg.composer,
    getPrismRimMode(),
    cfg.spinnerTone === 'camp' ? 'camp' : 'classic',
    toOnOff(cfg.titlebarIconBlend !== false),
    cfg.logoInk === 'foreground' ? 'foreground' : 'accent',
    cfg.sidebar,
    toOnOff(cfg.sidebarCompact),
    cfg.sidebarNavFold,
    lang,
    tc[1],
    tc[2],
    tc[3],
    vm,
    vm,
  ];
  const mtKey = [
    lang,
    cfg.chatFont,
    cfg.chatFontCustom,
    cfg.chatFontWeight,
    cfg.uiFontSize,
    cfg.uiFont,
    cfg.uiFontCustom,
    cf,
    cfg.codeFontCustom,
    lig,
    cn,
    +isCompOn(),
    pm,
  ].join('|');
  const rootSig = [
    csV,
    mtKey,
    natL,
    om,
    lt,
    cfg.sidebarStudio,
    +igRm,
    +isBatterySavingActive(),
    +tvOn,
    tv,
    +scOn,
    +isExtTheme(),
    +(cfg[K_SRST] !== false),
    +ha(html, BLUR_ATTR),
    +ha(html, 'data-ag-pp-open'),
    +!!D.hidden,
    cfg.customCss || '',
  ].join('|');
  if (!forceAbsorbed && rootSig === lastRootSig && ga(html, 'data-ag-cs-style') === '1') {
    syncAbsorbedModules(false);
    return;
  }
  lastRootSig = rootSig;

  runGuardedMut(() => {
    const extThNow = isExtTheme();
    for (let i = 0; i < CS_BASE_K.length; i++)
      if (!(extThNow && CS_BASE_K[i] === 'theme-override'))
        setAttrIfChanged(html, 'data-ag-cs-' + CS_BASE_K[i], csV[i]);
    tA(html, 'data-ag-native-i18n', !!natL, natL);
    if (D.body) {
      setAttrIfChanged(D.body, 'data-ag-cs-theme', thStr);
      if (extThNow) ra(D.body, 'data-ag-cs-theme-override');
      else setAttrIfChanged(D.body, 'data-ag-cs-theme-override', themeOv);
    }
    for (const [k, v] of [
      ['', VERSION],
      ['-omni', om],
      ['-link-target', lt],
      ['-sidebar-studio', cfg.sidebarStudio],
    ])
      setAttrIfChanged(html, 'data-ag-prism' + k, v);
    if (cfg[K_SRST] === false) {
      tA(html, 'data-ag-cs-sidebar-collapsed', false);
      rmAll('.ag-cs-sidebar-glide-pill');
    }
    tA(html, 'data-ag-cs-cjk', isFn(i18nCore?.isCjkLanguage) ? i18nCore.isCjkLanguage(lang) : isZh());
    tA(html, 'data-ag-cs-battery-saving', isBatterySavingActive());
    tA(html, 'data-ag-cs-doc-hidden', !!D.hidden);
    syncMotionOffStyle(mLv === 'off');
    syncEffBlurCss(html);
    if (D.hidden) setAttrIfChanged(html, 'data-ag-cs-blur-p', '1');
    getDomBus()?.applyPerformanceMode?.(pm, D, W);
    const igFn = wp('ApplyIgnoreReducedMotion');
    if (isFn(igFn)) igFn(igRm, D, W);
    else tA(html, 'data-ag-cs-ignore-rm', igRm);
    safe(() => wMod('__agPrismFontCustomizer')?.applyCustomFonts?.(cfg, D));
    safe(() => wMod('__agPrismCssMgr')?.sync?.(cfg));
    syncSnowEnh();
    syncAbsorbedModules(forceAbsorbed);
    tA(html, 'data-ag-prism-thought-view', tvOn, tv);
    syncCaretListeners(scOn);
    const extTh = isExtTheme();
    if (extTh !== lastExtTheme) {
      lastExtTheme = extTh;
      safe(() => {
        rippleCtl.sync?.();
        convAuraCtl.sync?.();
        if (extTh) {
          motionBinding?.unbind?.();
          motionBinding = null;
          rmAll('.ag-cs-sidebar-glide-pill');
          raCs('sidebar-collapsed|theme-override', html);
          if (D.body) raCs('theme-override', D.body);
          raAll('data-ag-cs-row-running');
          raAll('data-ag-cs-row-camp');
          scCtl.flushAllStreamArtifacts?.(true);
          restoreAllHostAnimatedIcons();
          unmountCrab();
          homeStudioCtl.unmountPanelSeat?.();
          syncTitleBarOv(true);
        } else {
          if (lcStarted && !motionBinding && isFn(W.addEventListener)) motionBinding = bindMot();
          dirtyFlags.f = true;
        }
        invRim();
      });
    }
    if (tel !== lastAppliedTelemetry) {
      const p = lastAppliedTelemetry;
      lastAppliedTelemetry = tel;
      if (p) ensurePulseBridge(tel !== 'off');
    }
    const rfO = () => {
      rippleCtl.refreshTheme?.();
      convAuraCtl.sync?.();
      convAuraCtl.refreshTheme?.();
      invRim();
    };
    const mKey = `${mLv}|${+igRm}|${pm}`;
    if (mKey !== lastAppliedMotion) {
      const p = lastAppliedMotion;
      lastAppliedMotion = mKey;
      if (p) safe(() => rippleCtl.sync?.());
      rfO();
      if (p) {
        dirtyFlags.c = true;
        syncHostAnimatedIcons(null);
        syncDs();
        syncMP(latestPrimaryModelInfo);
      }
    }
    if (lang !== lastAppliedLang) {
      const p = lastAppliedLang;
      lastAppliedLang = lang;
      if (p) refreshOpenUiForLanguage();
    }
    const tKey = getThemeKey();
    if (tKey !== lastThemeKey) {
      lastThemeKey = tKey;
      rfO();
      safe(() => hostEnhancerCtl.onThemeChange?.());
      syncTitleBarOv(false, extTh);
    } else if (forceAbsorbed) syncTitleBarOv(false);
    if (mtKey !== lastMetricsKey) {
      const had = lastMetricsKey !== '';
      lastMetricsKey = mtKey;
      if (had) {
        invRim();
        smoothCaretCtl.bumpMetricsEpoch?.();
        qCaret(false, true, true);
      }
    }
  });
}

const cPoll = () => {
  if (pollTimer !== null) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
};
const checkThemeAndHomeHealth = () => {
  if (destroyed || D.hidden) return;
  if (!hostThemeHealed) healLegacyHostTheme();
  if (getThemeKey() !== lastThemeKey || !ha(de(), 'data-ag-prism')) applyRootAttrs();
  else if (
    (W.electronNative?.customWindowControls === true || qsD(_ts('custom-window-controls'))) &&
    !ha(de(), 'data-ag-custom-win-controls')
  )
    syncTitleBarOv(false);
  if (isStudioHome()) {
    if (homeStudioCtl.wasHero()) refUsage();
    else if (!hsMod() && qsD(S_HM)) reqHsCh();
  }
};
const restartPollTimer = () => {
  if (destroyed || D.hidden) return cPoll();
  const nextMs = Math.max(30000, Number(cfg.pollIntervalMs || baseCfg.pollIntervalMs) || 30000);
  if (pollTimer !== null && activePollMs === nextMs) return;
  cPoll();
  activePollMs = nextMs;
  pollTimer = setInterval(checkThemeAndHomeHealth, nextMs);
};

/* @ui-core:exports */
void [motionBinding, flattenMainStyleSheet, lastThemeKey, lastAppliedLang, lastAppliedMotion];
void [lastAppliedTelemetry, lastMetricsKey, lastAbsorbedSyncKey, lastCrystalPrismCore, lastRootSig];
void [lastExtTheme, tbOvTm, strictFocusCtl, batteryPowerCtl, batterySyncDepth, pollTimer, activePollMs];
void [hostThemeUnsub, hostThemeHealed, isWallpaperForcedDark, unlockStickyThemeOverride, healLegacyHostTheme];
void [onHostThemeBridgeChange, initHostThemeSync];
void [MOTION_OFF_STYLE_ID, CS_BASE_S, CS_BASE_K, syncOwnedStyle, syncMotionOffStyle];
void [syncMotionSpringTokens, syncTitleBarOv, syncStrictInputFocus, isBatterySaverOn];
void [isBatterySavingActive, onBatterySaverStateChange, syncBatteryPowerGuard, syncSnowEnh];
void [syncAbsorbedModules, refreshOpenUiForLanguage, bindMot, applyRootAttrs, cPoll];
void [checkThemeAndHomeHealth, restartPollTimer, (_v) => (motionBinding = _v)];
void [(_v) => (lastThemeKey = _v), (_v) => (lastAppliedLang = _v), (_v) => (lastAppliedMotion = _v)];
void [(_v) => (lastAppliedTelemetry = _v), (_v) => (lastMetricsKey = _v)];
void [(_v) => (lastAbsorbedSyncKey = _v), (_v) => (lastCrystalPrismCore = _v), (_v) => (lastRootSig = _v)];
void [(_v) => (lastExtTheme = _v), (_v) => (tbOvTm = _v), (_v) => (strictFocusCtl = _v)];
void [(_v) => (batteryPowerCtl = _v), (_v) => (batterySyncDepth = _v), (_v) => (pollTimer = _v)];
void [(_v) => (activePollMs = _v), (_v) => (hostThemeUnsub = _v), (_v) => (hostThemeHealed = _v)];
