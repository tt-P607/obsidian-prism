// Channel 1 运行时语种切片、增量 configRefresh 模板与主注入壳模板生成器
'use strict';

const fs = require('fs');
const path = require('path');
const { getFileSig } = require('../utils/fs-safe.cjs');
const {
  STYLE_ID,
  LEGACY_STYLE_ID,
  SETTING_BINDING,
  DEFAULT_CONFIG,
  isPerformanceModeExplicit,
  wasPerformanceModeAuto,
  reconcileConfigAliases,
} = require('../config/schema.cjs');
const { minifySingleSource } = require('./js-string-pool.cjs');
const { stripBrowserRuntimeCjsWrappers } = require('./part-preprocess.cjs');
const { buildCompactMediaRefreshSource } = require('./compact-media-hook.cjs');
const { buildOriginalMediaRefreshSource } = require('./original-media-hook.cjs');

// Channel 1 自身实际消费的最小运行时 key 集（Home Studio / Omni / InlineDiff 各自通道内自带所需词条，无需打入 Ch1 bootCfg）
const CH1_RUNTIME_UI_KEYS = Object.freeze([
  'optHost', 'optLightAlabaster', 'optLightCrystal', 'optMotionOff', 'optMotionStandard', 'optMotionSubtle',
  'optMotionUltra', 'optObsidian', 'optThoughtBilingual', 'optThoughtImmersive', 'optWarm',
  'showLess', 'sidebarLessLabel', 'sidebarMoreLabel', 'studioPlaceholder', 'thinkingEllipsis',
]);

function normalizeLangIdNode(rawLang, fallback = 'en') {
  const raw = typeof rawLang === 'string' ? rawLang.trim().toLowerCase().replace(/_/g, '-') : '';
  if (!raw || raw === 'auto') return fallback;
  if (raw === 'en' || raw.startsWith('en-') || raw === 'english') return 'en';
  if (raw === 'ja' || raw.startsWith('ja-') || raw === 'jp' || raw === 'japanese') return 'ja';
  if (raw === 'ko' || raw.startsWith('ko-') || raw === 'kr' || raw === 'korean') return 'ko';
  if (raw === 'es' || raw.startsWith('es-') || raw === 'spanish') return 'es';
  if (raw === 'fr' || raw.startsWith('fr-') || raw === 'french') return 'fr';
  if (raw === 'de' || raw.startsWith('de-') || raw === 'german') return 'de';
  if (raw === 'tr' || raw.startsWith('tr-') || raw === 'turkish' || raw === 'türkçe' || raw === 'turkce') return 'tr';
  if (raw === 'vi' || raw.startsWith('vi-') || raw === 'vietnamese' || raw === 'tiếng việt' || raw === 'tieng viet') return 'vi';
  if (raw === 'pt' || raw.startsWith('pt-') || raw === 'portuguese' || raw === 'português' || raw === 'portugues') return 'pt-BR';
  if (raw === 'ru' || raw.startsWith('ru-') || raw === 'russian' || raw === 'русский' || raw === 'russkiy') return 'ru';
  if (raw === 'yue' || raw.startsWith('yue-') || raw === 'zh-yue' || raw.includes('cantonese')) return 'zh-CN';
  if (raw === 'zh-tw' || raw === 'zh-hk' || raw.startsWith('zh-hk-') || raw === 'zh-mo' || raw === 'zh-hant' || raw.startsWith('zh-hant-') || raw === 'tw' || raw === 'hant') return 'zh-TW';
  if (raw === 'zh' || raw === 'zh-cn' || raw === 'zh-hans' || raw.startsWith('zh-')) return 'zh-CN';
  return fallback;
}

function extractSingleLangRuntimeSlice(mod, langId) {
  if (!mod) return {};
  const src =
    typeof mod.getRuntimeUiSlice === 'function'
      ? mod.getRuntimeUiSlice(langId)?.strings
      : typeof mod.getUiStrings === 'function'
        ? mod.getUiStrings(langId)
        : null;
  if (!src || typeof src !== 'object') return {};
  const out = {};
  for (let i = 0; i < CH1_RUNTIME_UI_KEYS.length; i++) {
    const k = CH1_RUNTIME_UI_KEYS[i];
    if (typeof src[k] === 'string') out[k] = src[k];
  }
  return out;
}

function createCh1Templates({
  rootDir = path.resolve(__dirname, '..', '..'),
  pluginVersion,
  readConfig,
  resolveCurrentBundleCodeHash,
  detectSystemUiLocale,
}) {
  let _localesFreshCache = { sig: '', mod: null };
  let _diskPerfCache = { sig: '', exists: false, explicit: false, isAuto: false };
  let _configRefreshTemplate = '';
  let _injectWrapperTemplate = null;
  let _hostBridgeCache = { sig: '', minCode: '' };
  let _injectWrapperHbSig = '';
  const DEFAULT_KEY_COUNT = Object.keys(DEFAULT_CONFIG).length;

  function getHostBridgeSig() {
    const hbPath = path.join(rootDir, 'src', 'runtime', 'host-bridge.js');
    try { return fs.existsSync(hbPath) ? getFileSig(hbPath) : 'none'; } catch { return 'none'; }
  }

  function getHostBridgeBody() {
    const hbPath = path.join(rootDir, 'src', 'runtime', 'host-bridge.js');
    const sig = getHostBridgeSig();
    if (sig === 'none') return '';
    if (_hostBridgeCache.sig === sig) return _hostBridgeCache.minCode;
    const raw = fs.readFileSync(hbPath, 'utf8');
    const sIdx = raw.indexOf('/*__HB_BODY_START__*/'), eIdx = raw.indexOf('/*__HB_BODY_END__*/');
    const body = sIdx >= 0 && eIdx > sIdx
      ? raw.slice(sIdx + 21, eIdx)
      : stripBrowserRuntimeCjsWrappers(raw);
    _hostBridgeCache = { sig, minCode: sIdx >= 0 && eIdx > sIdx ? `W.__agHostBridge=G.__agHostBridge=((G,S,T,isF)=>{${body}})(G,String,T,f);` : minifySingleSource(body, { allowMemberProps: false }) };
    return _hostBridgeCache.minCode;
  }

  function readDiskPerfExplicitState() {
    const cfgPath = path.join(rootDir, 'config.json');
    try {
      const st = fs.statSync(cfgPath);
      if (!st.isFile()) {
        _diskPerfCache = { sig: '', exists: false, explicit: false, isAuto: false };
        return _diskPerfCache;
      }
      const sig = `${st.mtimeMs}:${st.size}:${st.ctimeMs}`;
      if (_diskPerfCache.sig === sig) return _diskPerfCache;
      const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      const explicit = isPerformanceModeExplicit(raw);
      const isAuto = Boolean(
        raw &&
          typeof raw === 'object' &&
          !Array.isArray(raw) &&
          typeof raw.performanceMode === 'string' &&
          raw.performanceMode.trim().toLowerCase() === 'auto'
      );
      _diskPerfCache = { sig, exists: true, explicit, isAuto };
      return _diskPerfCache;
    } catch {
      _diskPerfCache = { sig: '', exists: false, explicit: false, isAuto: false };
      return _diskPerfCache;
    }
  }

  // 返回 0=显式锁定，1=缺省未设置（低配机自动默认 performance，但尊重用户手动偏好），2=显式设为 auto
  function resolvePerfModeAutoTag(config, rawInput = undefined) {
    if (rawInput !== undefined) {
      if (rawInput === null) {
        const disk = readDiskPerfExplicitState();
        return disk.explicit ? 0 : disk.isAuto ? 2 : 1;
      }
      if (typeof rawInput === 'object' && !Array.isArray(rawInput)) {
        if (rawInput.perfModeExplicit === true || rawInput.perfModeAuto === false) return 0;
        if (rawInput.perfModeAuto === true) return 1;
        if (!Object.prototype.hasOwnProperty.call(rawInput, 'performanceMode')) return 0;
        if (isPerformanceModeExplicit(rawInput)) return 0;
        const rv = typeof rawInput.performanceMode === 'string' ? rawInput.performanceMode.trim().toLowerCase() : '';
        return rv === 'auto' ? 2 : 1;
      }
      return 0;
    }
    if (!config || typeof config !== 'object') {
      const disk = readDiskPerfExplicitState();
      return disk.explicit ? 0 : disk.isAuto ? 2 : 1;
    }
    if (config.perfModeExplicit === true || config.perfModeAuto === false) return 0;
    if (config.perfModeAuto === true) return 1;
    if (wasPerformanceModeAuto(config)) return 2;
    if (!Object.prototype.hasOwnProperty.call(config, 'performanceMode')) return 1;
    const raw = typeof config.performanceMode === 'string' ? config.performanceMode.trim().toLowerCase() : '';
    if (!raw) return 1;
    if (raw === 'auto') return 2;
    if (raw !== 'balanced') return 0;
    // performanceMode === 'balanced'：区分「磁盘无显式配置由 readConfig() 补全的全量默认对象」与「调用方显式指定 balanced」
    const keyCount = Object.keys(config).length;
    if (keyCount < DEFAULT_KEY_COUNT) return 0;
    const disk = readDiskPerfExplicitState();
    return disk.explicit ? 0 : disk.isAuto ? 2 : 1;
  }

  function loadLocalesModuleFresh() {
    const locPath = path.join(rootDir, 'i18n-locales.js');
    const packPaths = ['i18n-tr-locale.js', 'i18n-vi-locale.js', 'i18n-pt-br-locale.js', 'i18n-ru-locale.js'].map((f) => path.join(rootDir, 'src', 'runtime', f));
    try {
      const sigParts = [];
      for (const p of [locPath, ...packPaths]) {
        try {
          sigParts.push(getFileSig(p));
        } catch (err) {
          if (p === locPath) return null;
          sigParts.push('none');
        }
      }
      const sig = sigParts.join('|');
      if (_localesFreshCache.sig === sig && _localesFreshCache.mod) {
        return _localesFreshCache.mod;
      }
      for (const p of [locPath, ...packPaths]) {
        try { delete require.cache[require.resolve(p)]; } catch {}
      }
      const mod = require(locPath);
      _localesFreshCache = { sig, mod };
      return mod;
    } catch {
      return null;
    }
  }

  function resolveSystemLangNode(hostLocaleHint = null) {
    const sysLocale = hostLocaleHint || detectSystemUiLocale();
    const stripped = String(sysLocale || '').trim().split(/[.@]/)[0];
    return normalizeLangIdNode(stripped, 'en');
  }

  // 为 Channel 1 bootCfg 生成当前活跃语言（及 auto 模式下的 en 兜底）迷你运行时词典（列式编码消除双语重复键名）
  function buildRuntimeUiSlicePayload(config) {
    const mod = loadLocalesModuleFresh();
    if (!mod) return null;
    const rawLang = (config && (config.language || config.lang)) || 'auto';
    const isAuto = String(rawLang).trim().toLowerCase() === 'auto';
    const primary = isAuto ? resolveSystemLangNode() : normalizeLangIdNode(rawLang, 'en');
    const pObj = extractSingleLangRuntimeSlice(mod, primary);
    const enObj = isAuto && primary !== 'en' ? extractSingleLangRuntimeSlice(mod, 'en') : null;
    const keys = CH1_RUNTIME_UI_KEYS.filter((k) => typeof pObj[k] === 'string' || typeof enObj?.[k] === 'string');
    const vals = { [primary]: keys.map((k) => pObj[k] ?? '') };
    if (enObj) vals.en = keys.map((k) => enObj[k] ?? '');
    const pmAuto = resolvePerfModeAutoTag(config);
    return pmAuto ? { active: primary, keys, vals, pmAuto } : { active: primary, keys, vals };
  }

  function getConfigRefreshTemplate() {
    if (_configRefreshTemplate) return _configRefreshTemplate;
    const rawTpl = `(() => {
      const cfg = __AG_REF_CFG__, W = window, D = document, G = globalThis;
      const api = W.__agPrism || W.__agClaudeStyle;
      if (api && api.version === __AG_REF_VER__ && api.codeHash === __AG_REF_HASH__ && typeof api.refreshConfig === 'function') {
        const off = (v) => v === 'off' || v === false, T = (f) => { try { f(); } catch {} };
        if (cfg.__pmAuto) T(() => (W.__agDomBus || G.__agDomBus)?.resolveAutoBootPerfMode?.(cfg, W));
        if (api.refreshConfig(cfg) === false) return { refreshed: true, skippedStale: true, version: api.version };
        __AG_REF_COMPACT_MEDIA__
        __AG_REF_ORIGINAL_MEDIA__
        const e = api.getState?.()?.cfg || cfg, de = D.documentElement;
        const qa = (s) => D.querySelectorAll?.(s) || [];
        const rm = (s) => qa(s).forEach((n) => n.remove?.());
        const ra = (s) => de && s.split(',').forEach((a) => de.removeAttribute?.(a));
        const P = (k) => W['__agPrism' + k], sy = (k, on, ...a) => T(() => P(k)?.[on ? 'sync' : 'destroy']?.(...a));
        const dw = (s, p = '') => s.split(',').forEach((k) => { T(() => delete W[p + k]); T(() => delete G[p + k]); });
        T(() => P('CssMgr')?.sync?.(e));
        T(() => (off(e?.telemetryModule) ? (api.detachTelemetry?.(), P('Telemetry')?.destroy?.()) : (P('Telemetry')?.sync?.(e), api.syncTelemetry?.())));
        sy('EffortSlider', !off(e?.effortSliderModule), e);
        if (off(e?.contextMenu)) sy('ContextMenu', 0);
        sy('InlineDiff', !off(e?.inlineDiff), e);
        for (const k of 'Thought|VisualAccents|Dock'.split('|')) sy(k, 1, e);
        sy('Omni', e?.omniModule !== 'off', e, P('OmniServerMeta') || null);
        sy('Sidebar', 1, e, P('SidebarMeta') || null);
        if (e?.sidebarStudio !== 'on') { sy('Sidebar', 0); dw('__agPrismSidebar,__agPrismSidebarParts'); ra('data-ag-prism-mode,data-ag-prism-chat-kind,data-ag-prism-chat-telemetry,data-ag-cs-space,data-ag-cs-space-palette,data-ag-cs-space-accent'); }
        T(() => {
          const m = e?.hostLocalization, l = e?.language, hi = W.__agPrismHostI18n;
          const navL = String((typeof navigator !== 'undefined' && (navigator.languages?.[0] || navigator.language)) || '').trim();
          if (m === 'off' || m === 'on') hi?.setMode?.(m);
          else if ((l && l !== 'zh-CN' && l !== 'zh-TW' && l !== 'tr' && l !== 'vi' && l !== 'pt-BR' && l !== 'ru' && l !== 'auto') || ((!l || l === 'auto') && navL && !/^(?:zh(?:$|-(?:cn|hans|sg|tw|hk|mo|hant)(?:-|$))|(?:tr|vi|pt|ru)(?:$|-))/i.test(navL))) hi?.destroy?.();
          else hi?.setMode?.('auto');
        });
        if (off(e?.mascot)) {
          T(() => { W.__agDualMascotRig?.dispose?.(); P('MascotHop')?.dispose?.(); api.sync?.(); });
          T(() => qa('.ag-cs-crab,.ag-cs-dual-stage,.ag-cs-crab-stage,.ag-cs-mascot-stage,.ag-v2-mascot-stage,.ag-v2-habitat-prop').forEach((n) => { T(() => n.__agMascotApi?.dispose?.()); n.remove?.(); }));
          T(() => qa('[data-ag-cs-crab-anchor]').forEach((n) => n.removeAttribute?.('data-ag-cs-crab-anchor')));
          rm('#ag-prism-mascot-hop-style'); ra('data-ag-cs-has-crab,data-ag-cs-mascot-drag');
          dw('__agDualMascotRig,__agDualMascotRigParts,__agPrismMascotArt,__agPrismMascotHop');
        }
        if (e?.homeLayout && e.homeLayout !== 'studio') T(() => { api.detachHomeStudio?.(); rm('#ag-prism-studio-v101-css,.ag-cs-home-panel-seat,.ag-cs-home-panel'); ra('data-ag-prism-scope'); dw('__agPrismHomeStudioPanel,__agHomeStudioPanel'); });
        if (off(e?.periodicModelPicker)) {
          T(() => {
            sy('PeriodicStub', 0); sy('PeriodicPicker', 0);
            ra('data-ag-prism-periodic-picker,data-ag-pp-open,data-ag-pp-holding');
            rm('#ag-prism-periodic-stub-css,#ag-prism-periodic-picker-css,#ag-prism-periodic-picker-root,.ag-pp-hold-ring,.ag-pp-mini-keycap');
            dw('PeriodicStub,PeriodicStubFactory,PeriodicPicker,PeriodicPickerFactory,Keyboard3D,PeriodicKeyboard3D,OledScreen,GrainAssets', '__agPrism');
            dw('PendingOpen,FullLoaded,StubHash,AudioFx,ModelCatalog,HostBridge,BentoUi,PbrGrainAssets,OledScreen,Keyboard3D', '__agPeriodic');
          });
        }
        sy('ProjectPartitions', e?.projectPartitions === 'on' || e?.projectPartitions === true, e);
        de && (e?.thoughtTranslate && e.thoughtTranslate !== 'off' ? de.setAttribute('data-ag-prism-thought-view', e.thoughtView === 'bilingual' ? 'bilingual' : 'immersive') : ra('data-ag-prism-thought-view'), de.setAttribute('data-ag-prism-sidebar-studio', e?.sidebarStudio === 'on' ? 'on' : 'off'));
        T(() => {
          const pm = P('BatteryPowerGuard')?.isBatterySaving?.(D) ? 'performance' : e?.performanceMode;
          if (P('DomBus')?.applyPerformanceMode) P('DomBus').applyPerformanceMode(pm, D, W);
          else if (de && pm) de.setAttribute('data-ag-cs-perf-mode', pm === 'eco' ? 'performance' : pm === 'auto' ? 'balanced' : pm);
          P('ApplyIgnoreReducedMotion')?.(!!e?.ignoreReducedMotion);
          P('FontCustomizer')?.applyCustomFonts?.(e, D);
        });
        return { refreshed: true, version: api.version };
      }
      return { refreshed: false };
    })()`;
    _configRefreshTemplate = minifySingleSource(rawTpl);
    return _configRefreshTemplate;
  }

  function buildConfigRefreshExpression(customConfig, extraMeta = null) {
    const config = customConfig ? reconcileConfigAliases(customConfig) : readConfig();
    const codeHash = resolveCurrentBundleCodeHash();
    const hasExplicitLang = !customConfig || Object.prototype.hasOwnProperty.call(config, 'language') || Object.prototype.hasOwnProperty.call(config, 'lang');
    const uiSlice = hasExplicitLang ? buildRuntimeUiSlicePayload(config) : null;
    const pmAuto = resolvePerfModeAutoTag(config, customConfig ? customConfig : null);
    const bootCfg = {
      ...config,
      ...(uiSlice ? { __uiSlice: uiSlice } : {}),
      ...(pmAuto ? { __pmAuto: pmAuto } : {}),
      ...(extraMeta && typeof extraMeta === 'object' ? extraMeta : {}),
      binding: SETTING_BINDING,
      codeHash,
      __fromFile: true,
    };
    const tplMap = {
      __AG_REF_CFG__: JSON.stringify(bootCfg),
      __AG_REF_VER__: JSON.stringify(pluginVersion),
      __AG_REF_HASH__: JSON.stringify(codeHash),
      __AG_REF_COMPACT_MEDIA__: buildCompactMediaRefreshSource(rootDir, config),
      __AG_REF_ORIGINAL_MEDIA__: buildOriginalMediaRefreshSource(rootDir, config),
    };
    return getConfigRefreshTemplate().replace(
      /__AG_REF_CFG__|__AG_REF_VER__|__AG_REF_HASH__|__AG_REF_COMPACT_MEDIA__|__AG_REF_ORIGINAL_MEDIA__/g,
      (m) => tplMap[m]
    );
  }

  function getInjectWrapperTemplate() {
    const hbSig = getHostBridgeSig();
    if (_injectWrapperTemplate && _injectWrapperHbSig === hbSig) return _injectWrapperTemplate;
    const hbCode = getHostBridgeBody();
    // 主注入壳模板：含加载期一次性顶层 subject :is(...) 展开器（Refs: #151，带上限与 fail-open）、
    // adoptedStyleSheets 管理器、Repo/Thought/Usage 侧车桥接及宿主窗口守卫
    const rawTpl = `(() => {
      const W = window, D = document, G = globalThis;
      const f = (v) => typeof v == 'function', S = (v) => typeof v == 'string', O = (v) => !!(v && typeof v == 'object');
      const T = (x) => { try { return x(); } catch {} }, p = (s) => s.split(','), j = (s, h) => p(s).map(h);
      const g = (i) => D.getElementById?.(i), Q = (s) => D.querySelectorAll?.(s) || [], q = (s) => T(() => D.querySelector(s));
      const aE = 'addEventListener', rA = 'removeAttribute', sA = 'setAttribute', gA = 'getAttribute', hA = 'hasAttribute';
      const V = ${JSON.stringify(pluginVersion)}, I = ${JSON.stringify(STYLE_ID)}, L = ${JSON.stringify(LEGACY_STYLE_ID)}, U = 'Sidecar daemon offline';
      const boot = __AG_INJ_BOOTCFG__, dE = () => D.documentElement;
      // Antigravity 2.43+ sets singleTilde:false in all three Markdown pipelines.
      const nativeTilde = /\\bAntigravity\\/(?:2\\.(?:4[3-9]|[5-9]\\d|\\d{3,})|(?:[3-9]|\\d{2,})\\.\\d+)\\b/i;
      if (!G.__agStGfm && T(() => W.top == W) && (boot.__forceSingleTilde === true ||
          !T(() => nativeTilde.test(G.navigator?.userAgent) || nativeTilde.test('Antigravity/' + W.__APP_CONFIG__?.appVersion)))) {
        const k = 'remark-gfm', Z = Object, d = T(() => Z.getOwnPropertyDescriptor(G, k)), w = (v) => {
          const o = O(v) && f(v.default) && !v.default.__agSt && v.default;
          if (!o) return v;
          const n = function (x, ...r) { return o.call(this, x?.singleTilde != null ? x : { ...x, singleTilde: !1 }, ...r); };
          n.__agSt = 1;
          return { ...v, __esModule: !0, default: n };
        };
        let c = d ? w(d.get ? T(() => d.get.call(G)) : d.value) : void 0;
        if (!d || d.configurable) T(() => Z.defineProperty(G, k, { configurable: !0, enumerable: !0, get: () => c, set: (v) => { const b = !c && !d; c = w(v); if (b && c?.default?.__agSt) G.__agStGfm = 2; } }));
        G.__agStGfm = 1;
      }
      const X = (s) => {
        if (!S(s) || !s.includes(':is(')) return s;
        try {
          const C = ' >+~', R = (t, h) => {
            for (let i = 0, d = 0, k = '', c; i < t.length; i++)
              if ((c = t[i]) == '\\\\') i++;
              else if (k) c == k && (k = '');
              else if (c == '"' || c == "'") k = c;
              else if (h(c, i, d += '(['.includes(c) ? 1 : ')]'.includes(c) && d ? -1 : 0) === 0) return 0;
            return 1;
          };
          const K = (t) => { const o = []; let a = 0; R(t + ',', (c, i, d) => { !d && c == ',' && ((c = t.slice(a, i).trim()) && o.push(c), a = i + 1); }); return o; };
          const Y = (z, h) => { const o = []; for (const v of z) for (const y of h(v)) if (o.push(y) > 400) return; return o; };
          const E = (t, i0, n) => {
            if (n > 9 || !t.includes(':is(', i0)) return [t];
            let b = '', a = -1, e = -1, u = 0;
            R(t, (c, i, d) => {
              if (!d && C.includes(c)) b = '', a = e = -1, u = 0;
              else if (a >= 0 && e < 0) !d && c == ')' && (e = i);
              else if (c == '[' && d == 1) u = 1;
              else if (a < 0 && i >= i0 && c == '(' && d == 1 && t.slice(i - 3, i) == ':is' && t[i - 4] != ':') a = i - 3;
              else !d && !')]'.includes(c) && (b += c);
            });
            if (u || a < 0 || e < 0 || /[#.]|^[a-z]/i.test(b.replace(/::?[\\w-]+/g, ''))) return [t];
            const l = t.slice(0, a), r = t.slice(e + 1), z = K(t.slice(a + 4, e));
            if (!z.length || z.length > 48 || z.some((v) => /:-(?:moz|ms|o)-/i.test(v) || (r && r[0] != ':' && /::|:(?:before|after|first-l)/i.test(v)) || (!R(v, (c, _, d) => d || !C.includes(c)) ? (l.trim() && (!/\\s$/.test(l) || /^(?:html|:root|body)(?![\\w-])/i.test(v))) || (r && !' >+~.:[#'.includes(r[0])) : l && !/[\\s>+~(,]$/.test(l) && /^[\\w*-]/.test(v)))) return E(t, e + 1, n);
            return Y(z, (v) => E(l + v + r, 0, n + 1)) || [t];
          };
          let o = '', a = 0, k = 0, m = 0, w = (i) => { o += s.slice(a, i + 1); a = i + 1; };
          R(s, (c, i, d) => {
            if (d) return;
            if (k) return c == '{' ? k++ : c == '}' && !--k && w(i);
            if (c == ';' || c == '}') return w(i);
            if (c == '{') {
              let h = s.slice(a, i), t = h.trim(), x;
              if (!/^@(?:media|sup|con|lay|st|sc)/i.test(t) && (k = 1) && t[0] != '@' && m < 4e3 && h.includes(':is(') && (x = Y(K(h), (u) => E(u, 0, 0)))) m += x.length, h = x.join(',');
              o += h + '{', a = i + 1;
            }
          });
          return o + s.slice(a);
        } catch { return s; }
      };
      let _ = null, __P = null, _c = null;
      const T_ = (v) => !!(S(v) && v && v != 'classic');
      const _U = () => { if (!__P) { const r = __AG_INJ_CSS__, i = r.indexOf('|'); if (i > 0 && /^\\d+$/.test(r.slice(0, i))) { const n = +r.slice(0, i); __P = [r.slice(i + 1, i + 1 + n), r.slice(i + 1 + n)]; } else __P = [r, '']; } return __P; };
      const H = () => (_ ??= X((() => { const p = _U(), c = p[0]; p[0] = ''; return c; })())), A = () => W.__agPrism || W.__agClaudeStyle, M = () => W.__agPrismCssMgr;
      const K = () => {
        T(() => g(L)?.remove());
        T(() => { const o = W.__agClaudeStyle; if (o && (!W.__agPrism || Number(o.version) <= 2)) { f(o.destroy) && o.destroy(); delete W.__agClaudeStyle; } });
      };
      const E = () => {
        const k = __AG_INJ_CSSHASH__, v = M();
        if (v && v.cssHash == k && !v._disposed) return v;
        T(() => v?.destroy?.());
        let c = null, h = null;
        const C = W.CSSStyleSheet || (f(G.CSSStyleSheet) && G.CSSStyleSheet), B2 = 'data-ag-cs-adopted',
          u = () => f(D.adoptedStyleSheets?.[Symbol.iterator]), a = () => !!T(() => C && f(C.prototype?.replaceSync) && u()),
          l = () => [...D.adoptedStyleSheets], d = () => h && u() && T(() => { D.adoptedStyleSheets = l().filter((s) => s != h); }),
          y = (t, z) => {
            const r = D.head || dE(); if (!r) return;
            let s = g(I) || Object.assign(D.createElement('style'), { id: I }), w = (x, v) => s[gA]?.(x) != v && s[sA]?.(x, v);
            z ? (s.textContent = '', w(B2, '1')) : (s[hA]?.(B2) && s[rA]?.(B2), s.textContent != t && (s.textContent = t));
            w('data-ag-cs-css-hash', k); w('data-ag-cs-flat', k + ':' + (z ? 0 : t.length));
            const ch = [...(r.children || r.childNodes || [])], n = ch.find((q) => /^ag-prism-(?:wallpaper|wp-vars|project-partitions|visual-accents)-css$/.test(q?.id));
            n && f(r.insertBefore) ? (s.parentNode != r || (!z && ch.indexOf(s) > ch.indexOf(n))) && r.insertBefore(s, n) : (s.parentNode != r || (!z && r.lastElementChild != s)) && r.appendChild(s);
          },
          m = {
            cssHash: k, singlePack: !0, _disposed: !1,
            sync(o) {
              if (m._disposed) return m;
              if (O(o) && 'themeId' in o) _c = o;
              if (T_(_c?.themeId)) return d(), h = null, m.mode = 'bypass', m.activeKeys = [], m.activeBytes = 0, T(() => g(I)?.remove()), m;
              c ??= H();
              const z = a(); m.mode = z ? 'adopted' : 'style'; m.activeKeys = ['all']; m.activeBytes = c.length;
              if (z) {
                h || (h = new C()).replaceSync(c);
                const x = l(), wi = x.findIndex((q) => q?.__agWpSheet), hi = x.indexOf(h);
                if (hi < 0 || (wi >= 0 && wi < hi)) { const nx = x.filter((q) => q != h); wi < 0 ? nx.push(h) : nx.splice(wi, 0, h); D.adoptedStyleSheets = nx; }
                y('', !0);
              } else d(), y(c, !1);
              return m;
            },
            destroy(o) {
              if (m._disposed) return;
              m._disposed = !0; d(); h = null; m.activeKeys = []; m.activeBytes = 0;
              T(() => { const s = g(I); s && (o?.keepStyleNode ? s.textContent = '' : s.remove?.()); });
            },
          };
        return (W.__agPrismCssMgr = G.__agPrismCssMgr = m);
      };
      const N = () => { (D.head || dE()) && (K(), E().sync(_c), T(() => { const md = M()?.mode; md != 'adopted' && md != 'bypass' && W.__agPrism?.flattenCss?.(); })); };
      const J = (a) => {
        if (!a || a.__agCssMgrHooked) return;
        a.__agCssMgrHooked = !0;
        const o = M(), d = f(a.destroy) && a.destroy.bind(a);
        if (d) a.destroy = (...x) => { T(() => { const m = M(); m && !m._hold && (!o || m == o) && m.destroy?.(); }); return d(...x); };
      };
      const F = (x) => ({ ok: !1, ...x }), P = (v) => Promise.resolve(v), Z = F({ disposed: !0 }), Y = (e) => F({ error: e });
      const R = (k, n, t, e = Y, z = Z) => {
        const d = new Map(); let i = 0;
        const s = (m, w, x, b) => new Promise((r) => {
          if (!b && d.size >= n) return r(e('busy', 1));
          const c = ++i, v = { r, t: 0, ...x };
          v.a = (u = w) => (clearTimeout(v.t), v.t = setTimeout(() => (d.delete(c), r(t())), u));
          v.a(); d.set(c, v);
          try { W[k](JSON.stringify(m(c))); } catch (u) { clearTimeout(v.t); d.delete(c); r(e(String(u?.message || u), 0)); }
        });
        const resolve = (c, r) => { const v = d.get(c); v && (clearTimeout(v.t), d.delete(c), v.r(r)); };
        return { d, s, resolve, b: { __prismBridgeReady: !0, resolve, dispose: () => { d.forEach((v) => (clearTimeout(v.t), v.r(z))); d.clear(); } } };
      };
      const B = () => {
const w = (x, b, r) => { W['__agPrism' + x + 'Bridge'] = b; W['__agPrism' + x + 'Resolve'] = r; };
        const reg = (x, chk, lim, to, e, z, mk) => T(() => {
          const u = W['__agPrism' + x + 'Bridge'];
          if (u?.__prismBridgeReady && (!chk || f(u[chk]))) return;
          T(() => u?.dispose?.());
          const k = '__agPrism' + x + 'Call', c = R(k, lim, to, e, z);
          w(x, mk(k, c), c.resolve);
        });
        reg('Repo', '', 8, () => F({ timeout: !0, noRemote: !0, hasRemote: !1 }), Y, Z, (k, c) => {
          const n = (v) => {
            const o = S(v) ? { action: v } : O(v) ? { ...v } : { action: 'status' }, a = o.action || 'status';
            return f(W[k]) ? c.s((i) => ({ id: i, action: a, input: o }), a == 'apply-update' ? 125000 : a == 'check-update' ? 45000 : 16000).then((r) => (r && !r.action ? { ...r, action: a } : r)) : P(F({ offline: !0, action: a, isGitRepo: !1, noRemote: !0, hasRemote: !1, branch: 'local', commit: V, shortHash: V, remoteUrl: '', hasUpdates: !1, upToDate: !0, updated: !1, message: U }));
          };
          const l = () => n({ action: 'pull' });
          return Object.assign(n, c.b, { call: n, request: n, status: () => n({ action: 'status' }), pull: l, sync: l });
        });
        reg('Thought', 'cacheStats', 64, () => F({ timeout: !0, error: 'Request timed out' }), Y, Z, (k, c) => {
          const l = p('cancel-translate,cache-stats,clear-cache');
          const r = (o, h, d = 48000) => {
            const a = o?.action || 'get-config';
            return f(W[k]) ? c.s((i) => ({ id: i, action: a, input: o }), d, h ? { h, b: '' } : null, l.includes(a)).then((x) => (x && !x.action && !x.ok ? { ...x, action: a } : x)) : P(F({ offline: !0, action: a, error: U }));
          };
          const e = (o) => r(o, null, 8000), b = {
            ...c.b,
            call: (i) => r(O(i) ? { ...i } : { action: String(i || '') }, null, 25000),
            translateStream: (o, h) => r({ ...(O(o) ? o : {}), action: 'translate-stream', text: o?.text || '', mode: o?.mode || 'ai' }, h, Math.min(180000, 90000 + Math.max(0, c.d.size - 2) * 30000)),
            cancelTranslate: (v) => e(O(v) ? { ...v, action: l[0] } : { action: l[0], requestId: v, key: v }),
            cacheStats: () => e({ action: l[1] }),
            clearCache: () => e({ action: l[2] }),
            onChunk: (i, h) => {
              const t = c.d.get(i); if (!t || !f(t.h)) return;
              let x = null;
              if (S(h)) t.b = x = h;
              else if (O(h) && S(h.a)) { const s = S(t.b) ? t.b : ''; if ((h.o | 0) == s.length) t.b = x = s + h.a; }
              x !== null && (T(() => t.a?.(60000)), T(() => t.h(x)));
            },
          };
          return (W.__agPrismThoughtOnChunk = b.onChunk), b;
        });
        const zU = (x) => F({ records: [], summaries: [], ...x });
        reg('Usage', 'listSummaries', 12, () => zU({ timeout: !0 }), (e, b) => zU(b ? { busy: !0 } : { error: e }), zU({ disposed: !0 }), (k, c) => {
          const r = (o, d = 18000) => (f(W[k]) ? c.s((i) => ({ id: i, ...o }), d) : P(zU({ offline: !0 }))), y = Array.isArray;
          return {
            ...c.b, isOnline: () => f(W[k]),
            fetchBatch: (o, d = 18000) => { const q = O(o) && !y(o), a = q ? o.items : o; return r({ action: (q && o.action) || 'fetch-batch', items: y(a) ? a : [], ...(q ? { includeSummaries: !!o.includeSummaries } : {}) }, d); },
            listSummaries: (d = 12000) => r({ action: 'list-summaries', items: [], includeSummaries: !0 }, d),
          };
        });
      };
      const m = (e) => {
        T(() => W.__agPrismRippleWorker?.disposeAll?.());
        p('__agPrismTelemetry,__agPrismEffortSlider,__agPrismThought,__agPrismOmni,__agPrismContextMenu,__agPrismStGuard' + (e ? ',' + e : '')).forEach((k) => T(() => W[k]?.destroy?.()));
      };
      const s = () => {
        m('__agPrism,__agPrismInlineDiff,__agPrismHostI18n,__agPrismPeriodicStub,__agPrismPeriodicPicker,__agPrismProjectPartitions,__agPrismCssMgr');
        T(() => {
          const e = dE();
          p('data-ag-prism-host-i18n,data-ag-prism-periodic-picker,data-ag-pp-open,data-ag-cs-model-menu').forEach((a) => e?.[rA]?.(a));
          p('data-ag-cs-aux-dual,data-ag-cs-model-overlay').forEach((a) => Q('[' + a + ']').forEach((n) => n[rA](a)));
          Q('[data-testid="prism-thought-ai-config"],[data-testid="prism-thought-general-config"],.ag-cs-ctx-menu,.ag-cs-ctx-toast,.ag-cs-inline-diff-box,.ag-cs-diff-ctx-menu,.ag-pp-hold-ring,.ag-pp-mini-keycap').forEach((n) => n.remove());
        });
        j('Repo,Thought,Usage,Omni', (x) => T(() => W['__agPrism' + x + 'Bridge']?.dispose?.()));
        T(() => W.__agHostBridge?.dispose?.());
        T(() => W.__agPrismHostThemeBridge?.dispose?.());
        [I, L, ...j('st,settings-v101,studio-v101,omni,inline-diff,periodic-stub,periodic-picker', (x) => 'ag-prism-' + x + '-css')].forEach((i) => T(() => g(i)?.remove()));
        [...j('CssMgr,StGuard,PeriodicStub,PeriodicStubFactory,Thought,ThoughtSettingsUi,InlineDiff,InlineDiffFactory,InlineDiffResolve,Omni,ContextMenu,SidebarParts,HostThemeBridge', (x) => '__agPrism' + x), ...j('PeriodicPendingOpen,PeriodicFullLoaded,PeriodicStubHash,Prism,ClaudeStyle,B91,HostBridge,PrismStoreRef,PrismBootCfg,DualMascotRigParts', (x) => '__ag' + x), ...j(',Factory,Ui,Host', (x) => '__agPrismProjectPartitions' + x)].forEach((k) => { delete W[k]; delete G[k]; });
      };
      const r = () => String(D.readyState || '');
      const h = () => T(() => {
        const a = S(W.location?.href) ? W.location.href : ''; if (!a) return 'ok';
        const l = a.toLowerCase(), t = String(D.title || ''), x = 'reject', k = 'ok';
        if (/^(?:devtools:\\/\\/|(?:data|chrome(?:-extension)?|edge|blob|plugin|agy-(?:mcp-app|browser-stream|favicon)):)/.test(l)) return x;
        if (/^(?:vscode-file|app):\\/\\/|^about:/.test(l)) return /^(?:untitled|launchpad)$/i.test(t.trim()) || /\\/launchpad(?:\\.html)?(?:[?#]|$)/.test(l) ? x : k;
        const z = /^(https?):\\/\\/(?:127\\.0\\.0\\.1|localhost|\\[::1\\])(?::\\d+)?(\\/[^?#]*)?(?:[?#]|$)/.exec(l);
        if (!z) return /^https?:/.test(l) ? x : k;
        if (/^\\/(?:viewer|sandbox|stream|api)(?:\\/|$)/.test(z[2] || '/')) return x;
        const c = D.body?.classList;
        if (T(() => c?.contains('theme-standalone') || c?.contains('monaco-workbench') || q('.agy-shell,.agy-home,[data-testid="aux-pane-split"],[data-testid="conversation-view"],[data-testid="agent-input-box"],[data-testid="model-selector-trigger"],.monaco-workbench'))) return k;
        const y = r();
        return z[1].length < 5 ? (y == 'loading' ? 'defer' : x) : (/\\bantigravity\\b/i.test(t) || y != 'complete' ? k : x);
      }) || 'ok';
      let t = 'ok', n = 0;
      const e = (a, b, c) => D[aE](a, b, c), d = 'DOMContentLoaded', o = { once: !0 };
      const u = () => {
        const a = dE();
        if (n || !a) return;
        const v = h();
        if (v == 'reject') { t = 'skipped-non-host'; s(); return; }
        if (v == 'defer') { t = 'deferred'; e(d, u, o); return; }
        n = 1;
        r() != 'complete' && W[aE]?.('load', () => { h() == 'reject' && s(); }, o);
        try {
          K(); B();
          const b = boot;
          _c = b;
          W.__agPrismBootCfg = G.__agPrismBootCfg = b;
          if (!W.__agHostBridge) { __AG_INJ_HB__ }
          if (T_(b?.themeId)) {
            a[sA]('data-ag-theme-id', b.themeId);
            if (b.themeId == 'borealis') {
              b.borealisHomePreset && a[sA]('data-ag-borealis-preset', b.borealisHomePreset);
              const po = b.themeOverride;
              a[sA]('data-ag-borealis-polarity', po == 'light' || po == 'dark' ? po : /(?:^|\\s)(?:theme-light|light-theme|light|vs)(?:\\s|$)/.test(String(a.className || '') + ' ' + String(D.body?.className || '')) ? 'light' : 'dark');
            }
          }
          D.head ? N() : e(d, N, o);
          const w = A(), y = () => T(() => (W.__agDomBus || G.__agDomBus)?.resolveAutoBootPerfMode?.(b, W));
          if (w && w.version == V && w.codeHash == __AG_INJ_CODEHASH__) { y(); w.refreshConfig(b); }
          else {
            m(); T(() => Q('[data-ag-prism-fallback="1"]').forEach((x) => x.remove()));
            __AG_INJ_BUNDLE__(); y();
            const k = M(); if (k) k._hold = 1;
            try { f(G.__agCsUiMain) && G.__agCsUiMain(b); } finally { if (k) k._hold = 0; }
            const i = M(); (i?._disposed || (D.head && !i)) && N();
          }
          let z = W.__agPrism;
          z ? (W.__agClaudeStyle = z) : W.__agClaudeStyle && (z = W.__agPrism = W.__agClaudeStyle);
          J(z);
          const c = (f(z?.getState) ? z.getState()?.cfg : null) || b;
          T(() => M()?.sync?.());
          T(() => G.__agPrismStGuard?.start?.(D, { force: b.__forceSingleTilde }));
          const x = W.__agPrismOmni;
          T(() => (c?.omniModule == 'off' ? x?.destroy?.() : x?.sync?.(c, W.__agPrismOmniServerMeta || null)));
          a[hA]('data-ag-prism') || a[sA]('data-ag-prism', V);
          c?.thoughtTranslate && c.thoughtTranslate != 'off' ? a[sA]('data-ag-prism-thought-view', c.thoughtView == 'bilingual' ? 'bilingual' : 'immersive') : a[rA]('data-ag-prism-thought-view');
        } catch (x) {
          t = 'error: ' + (x?.message || String(x));
          T(() => console.error('[obsidian-prism] init error:', x));
        }
      };
      if (dE()) u();
      else {
        t = 'deferred';
        const c = 'readystatechange', x = () => { if (dE()) { D.removeEventListener(c, x); D.removeEventListener(d, x); u(); } };
        e(c, x); e(d, x);
      }
      return { version: V, status: t, codeHash: A()?.codeHash || __AG_INJ_CODEHASH__ };
    })()`;
    _injectWrapperTemplate = minifySingleSource(rawTpl.replace('__AG_INJ_HB__', () => hbCode));
    _injectWrapperHbSig = hbSig;
    return _injectWrapperTemplate;
  }

  return {
    CH1_RUNTIME_UI_KEYS,
    normalizeLangIdNode,
    resolveSystemLangNode,
    loadLocalesModuleFresh,
    resolvePerfModeAutoTag,
    buildRuntimeUiSlicePayload,
    getConfigRefreshTemplate,
    buildConfigRefreshExpression,
    getHostBridgeSig,
    getInjectWrapperTemplate,
  };
}

module.exports = {
  CH1_RUNTIME_UI_KEYS,
  normalizeLangIdNode,
  extractSingleLangRuntimeSlice,
  createCh1Templates,
};
