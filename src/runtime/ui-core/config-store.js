// Config schema normalization, localStorage persistence, write-epoch/ACK wire, and runtime setting getters.
const ALIAS_PAIRS = [
  ['homeLayout', 'homeMode'],
  ['placeholderStyle', 'promptStyle'],
  ['language', 'lang'],
  ['homeRipple', 'ripple', 1],
  ['composerRestyle', 'composer', 1],
  ['sidebarRestyle', 'sidebar', 1],
];
const ONOFF_STR_KEYS = spB(
  'telemetryModule|effortSliderModule|effortMemory|omniModule|sidebarStudio|autoUpdate|sidebarNavFold|projectPartitions|batterySaver'
);
const BF_KEYS = spB('sidebarCompact|codeLigatures|autoArchiveOnExit|ignoreReducedMotion');
const BT_KEYS = ['homeGlow', 'smoothCaret', 'contextMenu', 'titlebarIconBlend'];
const K_SIF = 'strictInputFocus';
const K_AI = 'ambientIntensity';
const K_TM = 'telemetryMetrics';
const K_TSC = 'telemetrySpeedCard';
const K_PM = 'performanceMode';
const K_PP = 'periodicModelPicker';
const K_CS = 'compatSeeded';
const K_HL = 'homeLayout';
const K_CR = 'convRipple';
const K_SRST = 'sidebarRestyle';
const K_PS = 'placeholderStyle';
const K_FR = '__fromFile';

const PICK_SETS = new Map();
const pickOf = (v, s, d) => {
  let set = PICK_SETS.get(s);
  if (!set) {
    set = new Set(spB(s));
    PICK_SETS.set(s, set);
  }
  return set.has(v) ? v : d;
};
const normConvRipple = (v) =>
  v === true || v === 'true' || v === 'on' ? 'medium' : pickOf(v, 'subtle|medium|full', 'off');
const normPeriodicPicker = (v) =>
  v === false || v === 'false' || v === 'off' ? 'off' : v === 'keyboard3d' || v === '3d' ? 'keyboard3d' : 'standard';
const normPrismRim = (v) => {
  const s = isS(v) ? lcw(v.trim()) : '';
  return s === 'silver' ? 'silver' : v === false || s === 'false' || s === 'off' ? 'off' : 'on';
};
const normPerfMode = (v) =>
  v === 'eco' || v === 'performance' ? 'performance' : v === 'quality' ? 'quality' : 'balanced';
const isOn = (v) => v === true || v === 'on';
const isOff = (v) => v === false || v === 'off';
const toOnOff = (v) => (v ? 'on' : 'off');

const ENUM_FIELDS = spB(
  'palette:host|warm:obsidian;themeOverride:dark|light:auto;motionLevel:off|subtle|standard:ultra;targetFps:60|120|native:180;telemetryModule:on|off:auto;effortSliderModule:on|off:auto;hostLocalization:on|off:auto;thoughtTranslate:machine|ai:off;accentTone:cobalt|iris|amber|mono:follow;cornerStyle:sharp|soft:balanced;chatFont:system-sans|noto-sans|inter|harmony|custom:default;uiFontSize:12px|14px|16px|18px:default;codeFont:jetbrains|cascadia|sfmono|custom:default;ambientIntensity:0|35|70:100;darkAura:balanced|vivid:subtle',
  ';'
);
const BINARY_FIELDS = spB(
  'lightPreset:alabaster:crystal;darkAuraStyle:neon:prism;chatFontWeight:medium:standard;spinnerTone:camp:classic;thoughtTrigger:expand:preload;scrollBottomMotion:instant:smooth;thoughtView:bilingual:immersive;linkTarget:external:builtin;updateChannel:beta:stable;telemetryQuotaMode:both:compact;telemetryVialMode:bar:vial',
  ';'
);

const normCfg = (rawCfg) => {
  const out = { ...rawCfg };
  if (out.palette === 'claude') out.palette = 'warm';
  out[K_PM] = normPerfMode(out[K_PM]);
  out[K_HL] = out.homeMode = pickOf(out[K_HL] ?? out.homeMode, 'classic|off', 'studio');
  out[K_AI] = String(out[K_AI] ?? '100');
  for (const s of ENUM_FIELDS) {
    const [k, v, d] = spB(s, ':');
    out[k] = pickOf(out[k], v, d);
  }
  for (const [bKey, sKey, isB] of ALIAS_PAIRS) {
    if (!isB) continue;
    const on = !isOff(out[bKey] !== undefined ? out[bKey] : out[sKey]);
    out[bKey] = on;
    out[sKey] = toOnOff(on);
  }
  if (out.homeGlow === undefined && out.homeRipple === false) out.homeGlow = false;
  out[K_PS] = out.promptStyle = (out[K_PS] ?? out.promptStyle) === 'host' ? 'host' : 'studio';
  out.mascot = isOff(out.mascot)
    ? 'off'
    : /^(minis|quad(-minis)?|r:[ckdw0-4,+m]+)$/.test(out.mascot)
      ? out.mascot
      : 'crab';
  out[K_CR] = normConvRipple(out[K_CR]);
  for (const k of BF_KEYS) out[k] = isOn(out[k]);
  for (const k of ONOFF_STR_KEYS.slice(4)) out[k] = toOnOff(isOn(out[k]));
  for (const k of BT_KEYS) out[k] = !isOff(out[k]);
  for (const k of ['chatFontCustom', 'codeFontCustom'])
    out[k] = isS(out[k]) ? out[k].replace(/[\0\r\n]/g, '').slice(0, 160) : '';
  for (const k of [...ONOFF_STR_KEYS.slice(2, 4), K_SIF]) out[k] = toOnOff(!isOff(out[k]));
  out[K_PP] = normPeriodicPicker(out[K_PP]);
  out.composerPrismRim = normPrismRim(out.composerPrismRim);
  for (const s of BINARY_FIELDS) {
    const [k, a, b] = spB(s, ':');
    out[k] = out[k] === a ? a : b;
  }
  const rl = (x) => {
    const t = x !== 'auto' && isS(x) ? x.trim() : '';
    return t && /^yue|cantonese/i.test(t) ? 'zh-CN' : t;
  };
  const rawLang = rl(out.language) || rl(out.lang);
  if (rawLang) out.language = out.lang = rawLang;
  return out;
};

const expAlias = (rawPatch) => {
  const patch = { ...rawPatch };
  if (patch.palette === 'claude') patch.palette = 'warm';
  if (patch.mascot === 'dual') patch.mascot = 'crab';
  if (K_PM in patch) patch[K_PM] = normPerfMode(patch[K_PM]);
  for (const [a, b, isB] of ALIAS_PAIRS) {
    if (!isB) {
      if (a in patch) patch[b] = patch[a];
      else if (b in patch) patch[a] = patch[b];
    } else if (a in patch || b in patch) {
      const on = !isOff(a in patch ? patch[a] : patch[b]);
      patch[a] = on;
      patch[b] = toOnOff(on);
    }
  }
  if (K_CR in patch) patch[K_CR] = normConvRipple(patch[K_CR]);
  if (K_PP in patch) patch[K_PP] = normPeriodicPicker(patch[K_PP]);
  if ('composerPrismRim' in patch) patch.composerPrismRim = normPrismRim(patch.composerPrismRim);
  for (const k of BF_KEYS) if (isS(patch[k])) patch[k] = patch[k] === 'on' || patch[k] === 'true';
  for (const k of BT_KEYS) if (isS(patch[k])) patch[k] = patch[k] !== 'off' && patch[k] !== 'false';
  for (const k of [...ONOFF_STR_KEYS, K_SIF]) if (typeof patch[k] === 'boolean') patch[k] = toOnOff(patch[k]);
  return patch;
};

const stripMeta = (obj) => {
  const { binding, codeHash, __fromFile, __ackEpoch, __uiSlice, ...clean } = obj || {};
  return clean;
};
const wCfg = (obj) =>
  LS.setItem(
    K_PR,
    SJ(obj, (k, v) => (k === K_CS ? undefined : v))
  );
const readLsObj = (k, ks) => {
  const o = pj(LS.getItem(k));
  if (!ks && o) delete o[K_CS];
  return o;
};

const loadSettings = (b, ov, fF, pL, ro) => {
  try {
    const isFile = !!(fF || b?.[K_FR]);
    const cb = expAlias(stripMeta(b));
    const bJ = SJ(cb);
    const pR = LS.getItem(K_FCFG);
    const pO = pj(pR);
    const sLC = readLsObj(K_LC);
    const sP = readLsObj(K_PR);
    const ms = { ...sLC, ...sP };
    const co = isO(ov) ? stripMeta(ov) : null;
    const ho = !!(co && O.keys(co).length);
    if (pL || ro) return normCfg({ ...cb, ...ms });
    if (sLC) LS.removeItem?.(K_LC);
    if (isFile && pR !== bJ) LS.setItem(K_FCFG, bJ);
    if (isFile && !ho) {
      const nx = { ...ms, ...cb };
      wCfg(nx);
      return normCfg(nx);
    }
    let mut = 0;
    if (pO) {
      for (const [k, v] of O.entries(cb)) {
        if (k !== K_CS && SJ(pO[k]) !== SJ(v)) {
          O.assign(ms, expAlias({ [k]: v }));
          mut = 1;
        }
      }
    }
    if (ho) {
      O.assign(ms, expAlias(co));
      mut = 1;
    }
    delete ms[K_CS];
    if (mut || (!sP && sLC)) wCfg(ms);
    return normCfg({ ...cb, ...ms });
  } catch (_err) {
    return normCfg({ ...stripMeta(b), ...stripMeta(ov) });
  }
};

let baseCfg = { ...initialConfig };
delete baseCfg[K_FR];
delete baseCfg.__ackEpoch;
const K_WE = '__agPrismWriteEpoch';
const hEs = isO(W.__agEp) && W.__agEp;
const iWe = +W[K_WE] || 0;
const iAe = +initialConfig?.__ackEpoch || 0;
const epS = hEs || (W.__agEp = { a: iAe, p: mx(iWe, iAe) });
if (iAe > epS.a) epS.a = iAe;
epS.p = mx(epS.p || 0, iWe, epS.a);
if (epS.p > iWe) W[K_WE] = epS.p;
let cfg = loadSettings(baseCfg, null, !!initialConfig?.[K_FR], !!(initialConfig?.[K_FR] && epS.p > epS.a));

const resolveWireSettingPair = (k, v) => {
  const base = baseCfg || {};
  for (const [a, b, s] of ALIAS_PAIRS) if (k === a && b in base && !(a in base)) return [b, s ? toOnOff(v) : v];
  if (incS(spB('sidebarCompact|smoothCaret|contextMenu'), k) && isS(base[k])) return [k, toOnOff(v)];
  if (k === K_PP) return [k, normPeriodicPicker(v)];
  if (k === 'composerPrismRim') return [k, normPrismRim(v)];
  if ((incS(ONOFF_STR_KEYS, k) || k === K_SIF) && typeof v === 'boolean') return [k, toOnOff(v)];
  if (k === 'palette' && v === 'claude') return [k, 'warm'];
  return [k, k === 'mascot' && v === 'dual' ? 'crab' : v];
};

const DIRTY_ROUTES = spB(
  'tcr:performanceMode|batterySaver|themeId;tc:accentTone|composerPrismRim;cr:motionLevel|ignoreReducedMotion|language;t:themeOverride|palette|lightPreset|ambientIntensity|darkAura|darkAuraStyle|cornerStyle|chatFont|chatFontCustom|chatFontWeight|uiFontSize|uiFont|uiFontCustom|codeFont|codeFontCustom|codeLigatures|spinnerTone|titlebarIconBlend;c:composerRestyle|placeholderStyle|mascot|smoothCaret|telemetryModule;r:homeLayout|homeRipple|homeGlow|convRipple;s:sidebarRestyle|sidebarCompact|sidebarNavFold;l,tk:thoughtTranslate|thoughtTrigger|thoughtView',
  ';'
);
const routeConfigDirtyFlags = (prevCfg, nextCfg, patch) => {
  dirtyFlags.g = true;
  for (const e of DIRTY_ROUTES) {
    const [fs, ks] = spB(e, ':');
    if (spB(ks).some((k) => prevCfg[k] !== nextCfg[k] || O.hasOwn(patch, k))) {
      for (const f of incS(fs, ',') ? spB(fs, ',') : fs) dirtyFlags[f] = true;
    }
  }
};

const writeLsPatch = (p) =>
  safe(() => {
    const s = readLsObj(K_PR) || {};
    O.assign(s, p);
    wCfg(s);
    LS.removeItem?.(K_LC);
  });
const getWriteEp = () => mx(+W[K_WE] || 0, epS.p);
const nextWriteEpoch = () => (W[K_WE] = epS.p = getWriteEp() + 1);
const wPd = new Map();
const K_SR = '__agPrismSettingResolve';
let wSq = 1e6;
const finW = (id, ok, ack = 0) => {
  const e = wPd.get(id);
  if (!e) return;
  wPd.delete(id);
  cT(e.t);
  const nx = ok ? mx(e.ep, +ack || 0) : wPd.size ? 0 : epS.p;
  if (nx > epS.a) epS.a = nx;
  e.res?.(!!ok);
};
const pWR = isFn(W[K_SR]) && W[K_SR];
const onWRes = (a, b) => {
  const o = isO(a) && a;
  const id = +(o ? o.id : a);
  const r = o || b;
  if (wPd.has(id)) {
    finW(id, r?.ok !== false, r?.epoch);
    return true;
  }
  return pWR ? pWR(a, b) : false;
};
safe(() => {
  W[K_SR] = onWRes;
});
const syncDock = () => safe(() => wp('Dock')?.sync?.(normCfg(cfg)));
const sendWire = (obj) =>
  new Promise((res) => {
    let id = 0;
    try {
      const send = W[cfg.binding] || wp('Setting') || W.__agClaudeStyleSetting;
      if (!isFn(send)) return res(false);
      const ep = nextWriteEpoch();
      id = ++wSq;
      wPd.set(id, { ep, res, t: ST(() => finW(id, 0), 15e3) });
      const x = send(SJ({ id, ...obj, clientEpoch: ep }));
      if (isFn(x?.then))
        x.then(
          (r) => finW(id, r !== false && r?.ok !== false, r?.epoch),
          () => finW(id, 0)
        );
    } catch (_err) {
      if (id && wPd.has(id)) finW(id, 0);
      else res(false);
    }
  });
const emitWire = (key, value) => {
  const [wk, wv] = resolveWireSettingPair(key, value);
  return sendWire({ key: wk, value: wv });
};
const applyLocalPatch = (r) => {
  const p = { ...cfg };
  const c = expAlias(r);
  O.assign(baseCfg, stripMeta(c));
  cfg = normCfg({ ...cfg, ...c });
  writeLsPatch(c);
  routeConfigDirtyFlags(p, cfg, c);
  if (lcStarted && !destroyed) syncBatteryPowerGuard(true);
  applyRootAttrs();
  syncDock();
};
const persistAndApplyConfigPatch = (r, e = null) => {
  const hs = e === null && isO(r) && O.hasOwn(r, K_CS);
  if (!hs) applyLocalPatch(r);
  let p;
  if (e !== null) p = emitWire(e, r[e]);
  else {
    const m = {};
    for (const [k, v] of O.entries(r || {})) {
      const [wk, wv] = resolveWireSettingPair(k, v);
      m[wk] = wv;
    }
    p = O.keys(m).length ? sendWire({ action: 'patch-batch', entries: m }) : Promise.resolve(false);
  }
  if (hs) {
    return p.then((ok) => {
      if (ok && !destroyed && cfg[K_CS] === false) {
        applyLocalPatch(r);
        scheduleSync();
      }
      return ok;
    });
  }
  scheduleSync();
  return p;
};
const saveSetting = (key, value) => persistAndApplyConfigPatch({ [key]: value }, key);
const saveSettingsBatch = (patchObj) =>
  isO(patchObj) ? persistAndApplyConfigPatch(patchObj, null) : Promise.resolve(false);
const saveSettingsBatchWithAck = saveSettingsBatch;

// Language detection and runtime setting getters
let natT = -1e9;
let natV = '';
const N_EN = /^en(?:$|[-_])/i;
const trS = (v) => (isS(v) ? v.trim() : '');
const readNatI18n = () => {
  const h = de();
  if (!h) return '';
  for (const x of [
    !ha(h, 'data-ag-prism-lang-owned') && (ga(h, 'lang') || h.lang),
    safe(() => W.chrome.i18n.getUILanguage()),
  ]) {
    const s = trS(x);
    if (s && !N_EN.test(s)) return s;
  }
  if (dNow() - natT >= 5e3) {
    natT = dNow();
    natV =
      safe(() => {
        const r = byId('root');
        const hb = hostBr();
        const c = hb?.getFiber
          ? hb.getFiber(r, '__reactContainer$')
          : r && r[O.keys(r).find((x) => x.startsWith('__reactContainer$'))];
        const q = [c].filter(Boolean);
        for (let i = 0; q.length && i < 120; i++) {
          const f = q.shift();
          const v = f?.memoizedProps?.value;
          const z = v?.enabled === true && isA(v.supportedLocales) && trS(v.locale);
          if (z) return z;
          if (f?.child) q.push(f.child);
          if (f?.sibling) q.push(f.sibling);
        }
        return '';
      }) || '';
  }
  return natV && !(cfg.hostLocalization === 'on' && N_EN.test(natV)) ? natV : '';
};
const getLang = () => {
  let raw = '';
  for (const v of [cfg.language, cfg.lang, baseCfg?.language, baseCfg?.lang]) {
    const t = trS(v);
    if (t && lcw(t) !== 'auto') {
      raw = t;
      break;
    }
  }
  if (!raw)
    raw =
      readNatI18n() || (typeof navigator !== 'undefined' && (navigator.language || navigator.languages?.[0])) || 'en';
  if (isFn(i18nCore?.normalizeLanguage)) return i18nCore.normalizeLanguage(raw, 'en');
  const low = lcw(raw).trim().replace(/_/g, '-');
  if (low.startsWith('zh')) return /tw|hk|mo|hant/.test(low) ? 'zh-TW' : 'zh-CN';
  if (/^pt(?:-|$)/.test(low)) return 'pt-BR';
  return low.match(/^(en|ja|ko|es|fr|de|tr|vi|ru)(?:-|$)/)?.[1] || 'en';
};
const uiText = (lang = getLang()) => getLocalesMod()?.getUiStrings?.(lang) || {};
const isZh = () => {
  const l = getLang();
  return l === 'zh-CN' || l === 'zh-TW';
};

const getEffPal = () => pickOf(cfg.palette === 'claude' ? 'warm' : cfg.palette, 'obsidian|warm|host', 'obsidian');
const getLightPreset = () => (cfg.lightPreset === 'alabaster' ? 'alabaster' : 'crystal');
const getBaseMotLvl = () => pickOf(cfg.motionLevel, 'off|subtle|standard|ultra', 'ultra');
const getMotLvl = () => (isBatterySavingActive() ? 'off' : getBaseMotLvl());
const curPm = () => normPerfMode(cfg[K_PM]);
const effPm = () => (isBatterySavingActive() ? 'performance' : curPm());
const syncEffBlurCss = (h) =>
  h && tA(h, 'data-ag-cs-blur-p', effPm() === 'performance' && (ha(h, BLUR_ATTR) || ha(h, 'data-ag-pp-open')));
const getTargetFps = () => cfg.targetFps || '180';
const getMinFrameGapMs = () => {
  const userGap = { native: 0, 60: 15.2, 120: 7.5 }[getTargetFps()] ?? 4.8;
  const capGap = Number(gMod('__agPrismPerfCaps')?.()?.minFrameGapMs || 0);
  return mx(capGap, userGap);
};
const telCfg = () => [
  cfg.telemetryQuotaMode,
  String(cfg[K_TM] || ''),
  cfg[K_TSC] === true ? '1' : '0',
  String(cfg.telemetryCardOrder || ''),
];
const aoMode = (k) => pickOf(cfg[k], 'on|off', 'auto');
const onOffMode = (k) => toOnOff(!isOff(cfg[k]));
const vmOf = () => (cfg.telemetryVialMode === 'bar' ? 'bar' : 'vial');
const tvOf = () => (cfg.thoughtView === 'bilingual' ? 'bilingual' : 'immersive');
const ltOf = () => (cfg.linkTarget === 'external' ? 'external' : 'builtin');
const getTelemetryMode = () => cfg.telemetryModule || 'auto';
const getThoughtTranslateMode = () => cfg.thoughtTranslate || 'off';
const getAccentTone = () => cfg.accentTone || 'follow';
const getCornerStyle = () => cfg.cornerStyle || 'balanced';
const getAmbientFloat = () => Number(cfg[K_AI] || '100') / 100;
const hostThBr = () => wMod('__agPrismHostThemeBridge');
const thOv = () => cfg.themeOverride || 'auto';
const isDarkTheme = () => {
  const htb = hostThBr();
  if (htb?.isAvailable?.(D, W)) {
    const resolved = htb.getResolvedDark?.(D, W);
    if (typeof resolved === 'boolean') return resolved;
  }
  const ov = thOv();
  if (ov !== 'auto') return ov === 'dark';
  const hasC = (el, s) => !!el && spB(s).some((c) => clHas(el, c));
  if (hasC(D.body, 'theme-light|light-theme|light')) return false;
  if (hasC(D.body, 'theme-dark|dark-theme|dark')) return true;
  if (hasC(de(), 'theme-light|light-theme|light')) return false;
  if (hasC(de(), 'theme-dark|dark-theme|dark')) return true;
  const es = [D.body, de()];
  const ss = es.map((e) => csOf(e));
  const cs = es
    .map((e, i) => lcw(e?.style?.colorScheme || gp(e, 'color-scheme') || ss[i]?.getPropertyValue?.('color-scheme')))
    .join(' ');
  if (incS(cs, 'light') !== incS(cs, 'dark')) return incS(cs, 'dark');
  const mm = (t) => safe(() => W.matchMedia?.(`(prefers-color-scheme: ${t})`))?.matches;
  const md = mm('dark');
  if (mm('light') === true && md !== true) return false;
  for (const stObj of ss) {
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(stObj?.backgroundColor || '');
    if (m && (m[4] === undefined || +m[4] > 0.05)) return 0.299 * m[1] + 0.587 * m[2] + 0.114 * m[3] < 140;
  }
  return md ?? true;
};
const resolveAuraSpectrumMode = () => {
  const acc = getAccentTone();
  const pal = getEffPal();
  return acc !== 'follow'
    ? acc
    : pal === 'warm' || (pal === 'obsidian' && !isDarkTheme() && getLightPreset() === 'alabaster')
      ? 'warm'
      : 'default';
};
const _extT = (v) => !!(v && v !== 'classic');
const isExtTheme = () =>
  ga(de(), 'data-ag-theme-id') === 'borealis' ||
  _extT(hostBr()?.getThemeId ? hostBr().getThemeId(D) : ga(de(), 'data-ag-theme-id')) ||
  _extT(cfg.themeId);
const isMascotEnabled = () =>
  !isExtTheme() && cfg.features?.mascot !== false && cfg.mascot !== 'off' && cfg.mascot !== false;
const isStudioHome = () => !isExtTheme() && cfg.homeLayout === 'studio';
const isCompOn = () => !isExtTheme() && cfg.composerRestyle !== false;
const getPrismRimMode = () => (!isCompOn() ? 'off' : normPrismRim(cfg.composerPrismRim));
const isPrismRimOn = () => getPrismRimMode() !== 'off';
const isCaretOn = () => !isExtTheme() && cfg.smoothCaret !== false;

let _rmFn = null;
let _rmMql = null;
const motionReduced = () => {
  if (getMotLvl() === 'off' || isBatterySavingActive()) return true;
  if (isFn(wp('ReducedMotion'))) return !!wp('ReducedMotion')(D, W);
  if (cfg.ignoreReducedMotion || ga(de(), 'data-ag-cs-ignore-rm') === '1') return false;
  if (typeof matchMedia !== 'function') return false;
  if (_rmFn !== matchMedia || !_rmMql) {
    _rmFn = matchMedia;
    _rmMql = matchMedia('(prefers-reduced-motion: reduce)');
  }
  return !!_rmMql?.matches;
};
const isMotionStandardOrUltra = () => !isExtTheme() && !motionReduced() && incS(['standard', 'ultra'], getMotLvl());
const isMotionUltra = () => !isExtTheme() && !motionReduced() && getMotLvl() === 'ultra';
const getThemeKey = () =>
  `${getEffPal()}|${getLightPreset()}|${isDarkTheme() ? 'd' : 'l'}|${thOv()}|${getAccentTone()}|${cfg[K_AI] || '100'}|${cfg.darkAura}|${cfg.darkAuraStyle}|${getCornerStyle()}|${getPrismRimMode()}`;

/* @ui-core:exports */
void [ALIAS_PAIRS, ONOFF_STR_KEYS, BF_KEYS, BT_KEYS, K_SIF, K_AI, K_TM, K_TSC, K_PM, K_PP, K_CS, K_HL];
void [K_CR, K_SRST, K_PS, K_FR, PICK_SETS, pickOf, normConvRipple, normPeriodicPicker, normPrismRim];
void [normPerfMode, isOn, isOff, toOnOff, ENUM_FIELDS, BINARY_FIELDS, normCfg, expAlias, stripMeta, wCfg];
void [readLsObj, loadSettings, baseCfg, K_WE, hEs, iWe, iAe, epS, cfg, resolveWireSettingPair];
void [DIRTY_ROUTES, routeConfigDirtyFlags, writeLsPatch, getWriteEp, nextWriteEpoch, wPd, K_SR, wSq, finW];
void [pWR, onWRes, syncDock, sendWire, emitWire, applyLocalPatch, persistAndApplyConfigPatch, saveSetting];
void [saveSettingsBatch, saveSettingsBatchWithAck, natT, natV, N_EN, trS, readNatI18n, getLang, uiText];
void [isZh, getEffPal, getLightPreset, getBaseMotLvl, getMotLvl, curPm, effPm, syncEffBlurCss];
void [getTargetFps, getMinFrameGapMs, telCfg, aoMode, onOffMode, vmOf, tvOf, ltOf, getTelemetryMode];
void [getThoughtTranslateMode, getAccentTone, getCornerStyle, getAmbientFloat, hostThBr, thOv, isDarkTheme];
void [resolveAuraSpectrumMode, _extT, isExtTheme, isMascotEnabled, isStudioHome, isCompOn];
void [getPrismRimMode, isPrismRimOn, isCaretOn, _rmFn, _rmMql, motionReduced, isMotionStandardOrUltra];
void [isMotionUltra, getThemeKey, (_v) => (cfg = _v), (_v) => (wSq = _v), (_v) => (natT = _v)];
void [(_v) => (baseCfg = _v), (_v) => (natV = _v), (_v) => (_rmFn = _v), (_v) => (_rmMql = _v)];
