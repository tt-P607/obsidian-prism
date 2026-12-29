// 第七通道（Background Wallpaper Studio v4）三级分层构建器：L0 轻壳（<=64KB 常驻）+ L1 光学策展按需包 + L2 悬浮 HUD 按需包
'use strict';

const fs = require('fs');
const path = require('path');
const {
  getFileSig,
  sha256Text,
  computeHash,
  serializeJsonForEval,
} = require('../utils/fs-safe.cjs');
const { resolveBundleCachePathOption } = require('../compiler/cache-validate.cjs');
const { minifySingleSource } = require('../compiler/js-string-pool.cjs');
const { CHANNEL_MAIN_FRAME_HOST_GUARD } = require('./host-guard.cjs');
const { tagChannelExpressionHash } = require('./channel-spec.cjs');
const { reconcileConfigAliases } = require('../config/schema.cjs');

const WALLPAPER_L0_FILES = Object.freeze([
  'vendor/wallpaper/wallpaper-client.js',
]);

const WALLPAPER_L1_RUNTIME_FILES = Object.freeze([
  'vendor/wallpaper/optics-color.js',
  'vendor/wallpaper/optics-vision.js',
  'vendor/wallpaper/optics-dna.js',
  'vendor/wallpaper/optics-tokens.js',
  'vendor/wallpaper/optics-css-stages.js',
  'vendor/wallpaper/optics-css-theater.js',
  'vendor/wallpaper/optics-css-surfaces.js',
  'vendor/wallpaper/optics-css-secondary.js',
  'vendor/wallpaper/optics-css.js',
  'vendor/wallpaper/optics-layout.js',
  'vendor/wallpaper/mica-sampler.js',
  'vendor/wallpaper/living-stage.js',
  'vendor/wallpaper/home-plaque.js',
  'vendor/wallpaper/webgl-stage.js',
  'vendor/wallpaper/master-shaders.js',
  'vendor/wallpaper/wallpaper-procedural.js',
  'vendor/wallpaper/runtime-curator.js',
  'vendor/wallpaper/stage-bridge.js',
  'vendor/wallpaper/optics-vars-applier.js',
  'vendor/wallpaper/runtime-dom.js',
  'vendor/wallpaper/live-scene-worker-src.js',
  'vendor/wallpaper/live-scene-stage.js',
  'vendor/wallpaper/wallpaper-admire.js',
  'vendor/wallpaper/wallpaper-runtime.js',
]);

const WALLPAPER_L2_HUD_FILES = Object.freeze([
  'vendor/wallpaper/hud-i18n.js',
  'vendor/wallpaper/hud-styles.js',
  'vendor/wallpaper/wallpaper-hud.js',
]);

function computeL1RuntimeBinding(sig, codeHash) {
  return sha256Text(`wp-l1\0${sig}\0${codeHash}`);
}

function isValidL1RuntimeMeta(meta) {
  return Boolean(
    meta &&
    typeof meta.sig === 'string' &&
    typeof meta.codeHash === 'string' &&
    meta.codeHash.length > 0 &&
    typeof meta.bindingSha256 === 'string' &&
    computeL1RuntimeBinding(meta.sig, meta.codeHash) === meta.bindingSha256
  );
}

function scanOrderedVendorGroup(rootDir, relList, statFn = fs.statSync) {
  const present = [];
  const sigParts = [];
  for (const rel of relList) {
    const abs = path.join(rootDir, ...rel.split('/'));
    try {
      const st = statFn(abs);
      if (st && st.isFile()) {
        present.push({ rel, abs });
        sigParts.push(`${rel}:${st.mtimeMs}:${st.size}:${st.ctimeMs}`);
      } else {
        sigParts.push(`${rel}:none`);
      }
    } catch {
      sigParts.push(`${rel}:none`);
    }
  }
  return { present, sig: present.length > 0 ? sigParts.join('|') : '' };
}

function compileOrderedVendorGroup(rootDir, relList, prevCache, hashOnly = false, statFn = fs.statSync, preScanned = null) {
  const { present, sig } = preScanned || scanOrderedVendorGroup(rootDir, relList, statFn);
  if (present.length === 0) {
    return { sig: '', minBundle: '', codeHash: '' };
  }
  if (prevCache && prevCache.sig === sig && prevCache.codeHash && (hashOnly || prevCache.minBundle)) {
    return prevCache;
  }
  const hasVarsApplier = present.some((item) => item.rel === 'vendor/wallpaper/optics-vars-applier.js');
  const rawSources = [];
  for (const item of present) {
    let src = fs.readFileSync(item.abs, 'utf8');
    if (hasVarsApplier && item.rel === 'vendor/wallpaper/runtime-dom.js') {
      src = src.replace(/\/\* WP_VARS_FALLBACK_START \*\/[\s\S]*?\/\* WP_VARS_FALLBACK_END \*\//g, 'null');
    }
    rawSources.push(src);
  }
  const codeHash = (prevCache && prevCache.sig === sig && prevCache.codeHash)
    ? prevCache.codeHash
    : computeHash(rawSources.join('\n'));
  if (hashOnly) {
    return { sig, minBundle: '', codeHash };
  }
  const chunks = [];
  for (const src of rawSources) {
    const minPart = minifySingleSource(src);
    if (minPart) chunks.push(minPart);
  }
  const minBundle = chunks.join(';\n');
  return { sig, minBundle, codeHash: minBundle ? codeHash : '' };
}

function createWallpaperChannelBuilders({ rootDir, readConfig, bundleCache }) {
  let _l1RuntimeCache = { sig: '', minBundle: '', codeHash: '' };
  let _l1RuntimeDiskMeta = null;
  let _l2HudCache = { sig: '', minBundle: '', codeHash: '' };
  const statFile = (p) => (typeof bundleCache?.statFileSync === 'function' ? bundleCache.statFileSync(p) : fs.statSync(p));

  function buildL1MetaRecord(sig, codeHash) {
    if (!sig || !codeHash) return null;
    return {
      l1RuntimeSig: sig,
      l1RuntimeHash: codeHash,
      l1RuntimeBindingSha256: computeL1RuntimeBinding(sig, codeHash),
    };
  }

  function resolveL1RuntimeHashInternal(opts = null) {
    const scan = scanOrderedVendorGroup(rootDir, WALLPAPER_L1_RUNTIME_FILES, statFile);
    if (!scan.sig) return '';
    if (_l1RuntimeCache.sig === scan.sig && _l1RuntimeCache.codeHash) {
      return _l1RuntimeCache.codeHash;
    }
    if (isValidL1RuntimeMeta(_l1RuntimeDiskMeta) && _l1RuntimeDiskMeta.sig === scan.sig) {
      _l1RuntimeCache = { sig: scan.sig, minBundle: '', codeHash: _l1RuntimeDiskMeta.codeHash };
      return _l1RuntimeDiskMeta.codeHash;
    }
    _l1RuntimeCache = compileOrderedVendorGroup(rootDir, WALLPAPER_L1_RUNTIME_FILES, _l1RuntimeCache, true, statFile, scan);
    const metaRec = buildL1MetaRecord(_l1RuntimeCache.sig, _l1RuntimeCache.codeHash);
    if (metaRec) {
      _l1RuntimeDiskMeta = {
        sig: metaRec.l1RuntimeSig,
        codeHash: metaRec.l1RuntimeHash,
        bindingSha256: metaRec.l1RuntimeBindingSha256,
      };
      const cachePath = resolveBundleCachePathOption(opts);
      if (cachePath && typeof bundleCache?.patchChannelDiskMeta === 'function') {
        try {
          bundleCache.patchChannelDiskMeta(cachePath, 'wallpaper', metaRec, opts);
        } catch {}
      }
    }
    return _l1RuntimeCache.codeHash;
  }

  function readCompiledWallpaperAssets(opts = null) {
    const includeLegacyUi = Boolean(opts && opts.legacySettingsUi === true);
    const clientPath = path.join(rootDir, 'vendor', 'wallpaper', 'wallpaper-client.js');
    const i18nPath = path.join(rootDir, 'vendor', 'wallpaper', 'settings-ui-i18n.js');
    const settingsUiPath = path.join(rootDir, 'vendor', 'wallpaper', 'wallpaper-settings-ui.js');
    let clientSig = '';
    try {
      clientSig = getFileSig(clientPath, statFile);
    } catch {
      return { sig: '', minClient: '', minSettingsUi: '', codeHash: '' };
    }
    let hasI18n = false;
    let i18nSig = 'no-i18n';
    let settingsUiSig = '';
    if (includeLegacyUi) {
      try {
        settingsUiSig = getFileSig(settingsUiPath, statFile);
      } catch {
        return { sig: '', minClient: '', minSettingsUi: '', codeHash: '' };
      }
      try {
        i18nSig = getFileSig(i18nPath, statFile);
        hasI18n = true;
      } catch {}
    }
    const sig = includeLegacyUi
      ? `legacy|${clientSig}|${i18nSig}|${settingsUiSig}`
      : `slim|${clientSig}`;
    const cachePath = resolveBundleCachePathOption(opts);
    const curMem = bundleCache.getChannelMemCache('wallpaper');
    if (!cachePath && curMem && curMem.sig === sig && curMem.codeHash) {
      return curMem;
    }
    const fileEntries = includeLegacyUi
      ? (hasI18n
        ? [
            { rel: 'vendor/wallpaper/wallpaper-client.js', fullPath: clientPath },
            { rel: 'vendor/wallpaper/settings-ui-i18n.js', fullPath: i18nPath },
            { rel: 'vendor/wallpaper/wallpaper-settings-ui.js', fullPath: settingsUiPath },
          ]
        : [
            { rel: 'vendor/wallpaper/wallpaper-client.js', fullPath: clientPath },
            { rel: 'vendor/wallpaper/wallpaper-settings-ui.js', fullPath: settingsUiPath },
          ])
      : [{ rel: 'vendor/wallpaper/wallpaper-client.js', fullPath: clientPath }];
    return bundleCache.resolveChannelAssetsWithDiskCache({
      channelName: 'wallpaper',
      sig,
      fileEntries,
      extraTag: includeLegacyUi ? (hasI18n ? 'l0-v4-i18n-9loc' : 'l0-v1') : 'l0-v5-slim',
      opts,
      compileFn: () => {
        const minClient = minifySingleSource(fs.readFileSync(clientPath, 'utf8'));
        let minSettingsUi = '';
        if (includeLegacyUi) {
          const minI18n = hasI18n ? minifySingleSource(fs.readFileSync(i18nPath, 'utf8')) : '';
          const minUiCore = minifySingleSource(fs.readFileSync(settingsUiPath, 'utf8'));
          minSettingsUi = minI18n && minUiCore ? `${minI18n};\n${minUiCore}` : minUiCore;
        }
        const uiHashPart = minSettingsUi || ' ';
        const codeHash = minClient && (!includeLegacyUi || minSettingsUi) ? computeHash(`${minClient}\n${uiHashPart}`) : '';
        return { minClient, minSettingsUi, codeHash };
      },
      toCacheEntry: (assets, sourceHash) => {
        const cachedUi = assets.minSettingsUi || ' ';
        const l1Hash = resolveL1RuntimeHashInternal(null);
        const l1Meta = _l1RuntimeCache.sig && l1Hash ? buildL1MetaRecord(_l1RuntimeCache.sig, l1Hash) : null;
        return {
          sourceHash,
          codeHash: assets.codeHash,
          minClient: assets.minClient,
          minSettingsUi: cachedUi,
          payloadSha256: sha256Text(`${assets.codeHash}\0${assets.minClient}\0${cachedUi}`),
          ...(l1Meta || {}),
          updatedAt: Date.now(),
        };
      },
      fromCacheEntry: (entry) => {
        if (
          typeof entry.l1RuntimeSig === 'string' &&
          typeof entry.l1RuntimeHash === 'string' &&
          typeof entry.l1RuntimeBindingSha256 === 'string'
        ) {
          const cand = {
            sig: entry.l1RuntimeSig,
            codeHash: entry.l1RuntimeHash,
            bindingSha256: entry.l1RuntimeBindingSha256,
          };
          if (isValidL1RuntimeMeta(cand)) {
            _l1RuntimeDiskMeta = cand;
          }
        }
        return {
          minClient: entry.minClient,
          minSettingsUi: typeof entry.minSettingsUi === 'string' && entry.minSettingsUi.trim() ? entry.minSettingsUi : '',
          codeHash: entry.codeHash,
        };
      },
    });
  }

  // Ch7 L0 常驻轻壳（桥接 + 最小挂载，默认剥离 legacy Settings UI 省 ~32 KB；显式传 legacySettingsUi/customSettingsUiSource 可按需回载）
  function shouldEnableWallpaper(config = null) {
    const cfg = config && typeof config === 'object' ? reconcileConfigAliases(config) : readConfig();
    return cfg?.features?.wallpaper !== false;
  }

  function buildWallpaperExpression(config = null, opts = null) {
    let cfg = config, buildOpts = opts;
    if (!buildOpts && cfg && typeof cfg === 'object' && ('cachePath' in cfg || 'noDiskCache' in cfg || 'deferCacheWrite' in cfg || 'legacySettingsUi' in cfg || 'customClientSource' in cfg || 'customSettingsUiSource' in cfg)) {
      buildOpts = cfg;
      cfg = null;
    }
    if (!shouldEnableWallpaper(cfg)) return '';
    const includeLegacyUi = Boolean(buildOpts && buildOpts.legacySettingsUi === true);
    let minClient = '';
    let minSettingsUi = '';
    let codeHash = '';
    if (buildOpts && typeof buildOpts.customClientSource === 'string') {
      minClient = buildOpts.customClientSource ? minifySingleSource(buildOpts.customClientSource) : '';
      const minI18nCustom =
        typeof buildOpts.customSettingsUiI18nSource === 'string' && buildOpts.customSettingsUiI18nSource
          ? minifySingleSource(buildOpts.customSettingsUiI18nSource)
          : '';
      const minUiCustom =
        typeof buildOpts.customSettingsUiSource === 'string' && buildOpts.customSettingsUiSource
          ? minifySingleSource(buildOpts.customSettingsUiSource)
          : '';
      minSettingsUi = minI18nCustom && minUiCustom ? `${minI18nCustom};\n${minUiCustom}` : minUiCustom;
      codeHash = minClient ? computeHash(`${minClient}\n${minSettingsUi || ' '}`) : '';
    } else if (buildOpts && typeof buildOpts.customSettingsUiSource === 'string') {
      const compiled = readCompiledWallpaperAssets({ ...buildOpts, legacySettingsUi: false });
      minClient = compiled.minClient;
      const minI18nCustom =
        typeof buildOpts.customSettingsUiI18nSource === 'string' && buildOpts.customSettingsUiI18nSource
          ? minifySingleSource(buildOpts.customSettingsUiI18nSource)
          : '';
      const minUiCustom = buildOpts.customSettingsUiSource ? minifySingleSource(buildOpts.customSettingsUiSource) : '';
      minSettingsUi = minI18nCustom && minUiCustom ? `${minI18nCustom};\n${minUiCustom}` : minUiCustom;
      codeHash = minClient ? computeHash(`${minClient}\n${minSettingsUi || ' '}`) : '';
    } else {
      const compiled = readCompiledWallpaperAssets(buildOpts);
      minClient = compiled.minClient;
      minSettingsUi = compiled.minSettingsUi;
      codeHash = compiled.codeHash;
    }
    if (!minClient || !codeHash || (includeLegacyUi && !minSettingsUi)) {
      return '';
    }
    const hasLegacyUi = Boolean(minSettingsUi);

    const hashJson = serializeJsonForEval(codeHash);
    const expectedRuntimeHash =
      (buildOpts && typeof buildOpts.customClientSource === 'string') ||
      (cfg && typeof cfg === 'object' && cfg.enabled === false)
        ? ''
        : getWallpaperRuntimeHash(buildOpts);
    const runtimeHashJson = serializeJsonForEval(expectedRuntimeHash);

    return tagChannelExpressionHash(`(() => {
  try {
${CHANNEL_MAIN_FRAME_HOST_GUARD}

    const mountSettingsSlot = () => {
      try {
        const sec = document.getElementById?.('ag-cs-settings-sec') || document.getElementById?.('ag-prism-settings-sec');
        if (sec && typeof sec.__prismMountWp === 'function') {
          sec.__prismMountWp();
          return;
        }
        const slot = document.querySelector?.('[data-testid="prism-wallpaper-slot"]');
        const fn = window.__prismMountWallpaperUi || globalThis.__prismMountWallpaperUi;
        if (slot && typeof fn === 'function') fn(slot, {});
      } catch {}
    };

    const cleanupWallpaper = () => {
      try {
        document.querySelectorAll?.('#ag-prism-wallpaper-root video')?.forEach?.((v) => {
          try { v.muted = true; v.volume = 0; } catch {}
          try { v.pause?.(); } catch {}
          try { v.removeAttribute?.('src'); } catch {}
          try { v.src = ''; } catch {}
          try { v.load?.(); } catch {}
          try { v.remove?.(); } catch {}
        });
        document.querySelectorAll?.('#ag-prism-wallpaper-root canvas, #ag-prism-wp-hud canvas')?.forEach?.((c) => {
          try { c.width = 0; c.height = 0; } catch {}
        });
      } catch {}
      try { (window.__agPrismWallpaperHud || globalThis.__agPrismWallpaperHud)?.destroy?.(); } catch {}
      try { window.__agPrismWallpaperHud = null; } catch {}
      try { globalThis.__agPrismWallpaperHud = null; } catch {}
      try { (window.__agPrismWallpaper || globalThis.__agPrismWallpaper)?.destroy?.(); } catch {}
      try { (window.__agPrismWallpaperBridge || globalThis.__agPrismWallpaperBridge)?.dispose?.(); } catch {}
      [
        'ag-prism-wallpaper-root',
        'ag-prism-wallpaper-css',
        'ag-prism-wallpaper-ui-css',
        'ag-prism-wp-optics-css',
        'ag-prism-wp-vars-css',
        'ag-prism-wp-hud',
        'ag-prism-wp-hud-css',
        'ag-prism-wp-plaque',
        'ag-prism-wp-plaque-css',
        'ag-prism-wp-fg-canvas',
        'ag-prism-wp-hitl-rim',
        'ag-prism-wp-ripple-ring',
      ].forEach((id) => {
        try { document.getElementById?.(id)?.remove?.(); } catch {}
      });
      try {
        const slot = document.querySelector?.('[data-testid="prism-wallpaper-slot"]');
        if (slot) {
          try { slot.__agPrismWpUiHandle?.destroy?.(); } catch {}
          slot.__agPrismWpUiHandle = null;
          while (slot.firstChild) slot.removeChild(slot.firstChild);
        }
      } catch {}
      [
        '__agPrismWallpaper',
        '__agPrismWallpaperFactory',
        '__agPrismWallpaperRuntimeFactory',
        '__agPrismWallpaperProcedural',
        '__agPrismWallpaperSettingsUi',
        '__agPrismWallpaperSettingsI18n',
        '__agPrismWpSettingsI18n',
        '__prismMountWallpaperUi',
        '__agPrismWallpaperBridge',
        '__agPrismWallpaperResolve',
      ].forEach((k) => {
        try { delete window[k]; } catch {}
        try { delete globalThis[k]; } catch {}
      });
    };

    const targetHash = ${hashJson};
    const mountOrReuse = () => {
      if (needDomMarkerOnReady && !hasDomMarker() && (isPlainHttpLocalhost || !/\\bantigravity\\b/i.test(String(document.title || '')))) {
        return { ok: false, status: 'skipped-non-host' };
      }
      const existing = window.__agPrismWallpaper || globalThis.__agPrismWallpaper;
      const existingUi = window.__agPrismWallpaperSettingsUi || globalThis.__agPrismWallpaperSettingsUi;
      if (
        existing &&
        !existing.getDebugState?.()?.destroyed &&
        existing.__prismCodeHash === targetHash &&
        ${hasLegacyUi ? '(existingUi && existingUi.__prismCodeHash === targetHash)' : 'true'}
      ) {
        try { existing.sync?.({ resetMutSeq: true }); } catch {}
        ${hasLegacyUi ? 'mountSettingsSlot();' : ''}
        return { ok: true, reused: true, codeHash: targetHash };
      }

      cleanupWallpaper();
      ;${minClient};
      ${hasLegacyUi ? `;${minSettingsUi};` : ''}

      let mounted = window.__agPrismWallpaper || globalThis.__agPrismWallpaper;
      const factory = window.__agPrismWallpaperFactory || globalThis.__agPrismWallpaperFactory;
      if (!mounted && typeof factory === 'function') {
        try {
          mounted = factory({ window, document });
        } catch {}
      }
      if (mounted && typeof mounted === 'object') {
        mounted.__prismCodeHash = targetHash;
        try { window.__agPrismWallpaper = mounted; } catch {}
        try { globalThis.__agPrismWallpaper = mounted; } catch {}
      }
      const mountedUi = window.__agPrismWallpaperSettingsUi || globalThis.__agPrismWallpaperSettingsUi;
      if (mountedUi && typeof mountedUi === 'object') {
        mountedUi.__prismCodeHash = targetHash;
        try { window.__agPrismWallpaperSettingsUi = mountedUi; } catch {}
        try { globalThis.__agPrismWallpaperSettingsUi = mountedUi; } catch {}
      }${hasLegacyUi ? '' : ` else {
        const slimUi = () => null;
        slimUi.__prismSlimShim = true;
        try { window.__prismMountWallpaperUi = slimUi; } catch {}
        try { globalThis.__prismMountWallpaperUi = slimUi; } catch {}
      }`}
      const procMod = window.__agPrismWallpaperProcedural || globalThis.__agPrismWallpaperProcedural;
      if (procMod && mounted && typeof mounted.attachProceduralEngine === 'function') {
        try { mounted.attachProceduralEngine(procMod); } catch {}
      }
      const expectedRtHash = ${runtimeHashJson};
      const rtFactory = window.__agPrismWallpaperRuntimeFactory || globalThis.__agPrismWallpaperRuntimeFactory;
      if (typeof rtFactory === 'function' && (rtFactory.__prismRuntimeHash === targetHash || (expectedRtHash && rtFactory.__prismRuntimeHash === expectedRtHash))) {
        try { mounted?.attachRuntimeModules?.(rtFactory); } catch {}
      }
      try { mounted?.sync?.(); } catch {}
      ${hasLegacyUi ? 'mountSettingsSlot();' : ''}
      return { ok: true, status: 'mounted', codeHash: targetHash };
    };

    if ((needDomMarkerOnReady || !document.documentElement) && typeof document.addEventListener === 'function') {
      document.addEventListener('DOMContentLoaded', () => { try { mountOrReuse(); } catch {} }, { once: true });
      return { ok: true, status: 'deferred', codeHash: targetHash };
    }
    return mountOrReuse();
  } catch (err) {
    return { ok: false, status: 'error', channel: 'wallpaper', error: String(err && err.message || err).slice(0, 300), stack: String(err && err.stack || '').slice(0, 600) };
  }
  })()`, codeHash);
  }

  function getWallpaperRuntimeHash(opts = null) {
    let l1Hash = '';
    if (opts && typeof opts.customRuntimeSource === 'string') {
      const minRuntime = opts.customRuntimeSource ? minifySingleSource(opts.customRuntimeSource) : '';
      l1Hash = minRuntime ? computeHash(minRuntime) : '';
    } else {
      l1Hash = resolveL1RuntimeHashInternal(opts);
    }
    if (!l1Hash) return '';
    const baseAssets = readCompiledWallpaperAssets(opts ? { ...opts, legacySettingsUi: false } : null);
    return computeHash(`${l1Hash}\n${baseAssets.codeHash || ''}`);
  }

  // Ch7 L1 光学策展与程序化场景按需合包（仅壁纸开启或请求 runtime bundle 时通过 RPC 下发）
  function buildWallpaperRuntimeExpression(_config = null, opts = null) {
    let minRuntime = '';
    let l1Hash = '';
    if (opts && typeof opts.customRuntimeSource === 'string') {
      minRuntime = opts.customRuntimeSource ? minifySingleSource(opts.customRuntimeSource) : '';
      l1Hash = minRuntime ? computeHash(minRuntime) : '';
    } else {
      _l1RuntimeCache = compileOrderedVendorGroup(rootDir, WALLPAPER_L1_RUNTIME_FILES, _l1RuntimeCache, false, statFile);
      minRuntime = _l1RuntimeCache.minBundle;
      l1Hash = _l1RuntimeCache.codeHash;
      const metaRec = buildL1MetaRecord(_l1RuntimeCache.sig, l1Hash);
      if (metaRec) {
        _l1RuntimeDiskMeta = {
          sig: metaRec.l1RuntimeSig,
          codeHash: metaRec.l1RuntimeHash,
          bindingSha256: metaRec.l1RuntimeBindingSha256,
        };
      }
    }
    if (!minRuntime || !l1Hash) {
      return '';
    }
    const baseAssets = readCompiledWallpaperAssets(opts ? { ...opts, legacySettingsUi: false } : null);
    const combinedHash = computeHash(`${l1Hash}\n${baseAssets.codeHash || ''}`);
    const hashJson = serializeJsonForEval(combinedHash);

    return tagChannelExpressionHash(`(() => {
  try {
${CHANNEL_MAIN_FRAME_HOST_GUARD}

    const targetHash = ${hashJson};
    const mountOrReuse = () => {
      if (needDomMarkerOnReady && !hasDomMarker() && (isPlainHttpLocalhost || !/\\bantigravity\\b/i.test(String(document.title || '')))) {
        return { ok: false, status: 'skipped-non-host' };
      }
      const existingRtFactory = window.__agPrismWallpaperRuntimeFactory || globalThis.__agPrismWallpaperRuntimeFactory;
      const existingProc = window.__agPrismWallpaperProcedural || globalThis.__agPrismWallpaperProcedural;
      let client = window.__agPrismWallpaper || globalThis.__agPrismWallpaper;
      const rtReady = (existingRtFactory && existingRtFactory.__prismRuntimeHash === targetHash) || (existingProc && existingProc.__prismRuntimeHash === targetHash);
      if (rtReady && client && !client.getDebugState?.()?.destroyed) {
        if (existingProc) { try { client.attachProceduralEngine?.(existingProc); } catch {} }
        const okReuse = typeof client.attachRuntimeModules === 'function' ? client.attachRuntimeModules(existingRtFactory) : true;
        if (okReuse === false) return { ok: false, status: 'runtime-attach-failed', codeHash: '' };
        return { ok: true, reused: true, codeHash: targetHash };
      }
      ;${minRuntime};
      const rtFactory = window.__agPrismWallpaperRuntimeFactory || globalThis.__agPrismWallpaperRuntimeFactory;
      if (rtFactory && (typeof rtFactory === 'function' || typeof rtFactory === 'object')) rtFactory.__prismRuntimeHash = targetHash;
      const procMod = window.__agPrismWallpaperProcedural || globalThis.__agPrismWallpaperProcedural;
      if (procMod && typeof procMod === 'object') procMod.__prismRuntimeHash = targetHash;

      client = window.__agPrismWallpaper || globalThis.__agPrismWallpaper;
      if ((!client || client.getDebugState?.()?.destroyed) && ${baseAssets.minClient ? 'true' : 'false'}) {
        ${baseAssets.minClient ? `;${baseAssets.minClient};` : ''}
        const factory = window.__agPrismWallpaperFactory || globalThis.__agPrismWallpaperFactory;
        if (typeof factory === 'function') {
          try {
            client = factory({ window, document });
            if (client && typeof client === 'object') {
              try { window.__agPrismWallpaper = client; } catch {}
              try { globalThis.__agPrismWallpaper = client; } catch {}
            }
          } catch {}
        }
      }
      if (procMod && client && typeof client.attachProceduralEngine === 'function') {
        try { client.attachProceduralEngine(procMod); } catch {}
      }
      if (!client || client.getDebugState?.()?.destroyed) return { ok: false, status: 'missing-client', codeHash: '' };
      const okAttach = typeof client.attachRuntimeModules === 'function' ? client.attachRuntimeModules(rtFactory) : true;
      if (okAttach === false) return { ok: false, status: 'runtime-attach-failed', codeHash: '' };
      return { ok: true, status: 'mounted-runtime', codeHash: targetHash };
    };

    if ((needDomMarkerOnReady || !document.documentElement) && typeof document.addEventListener === 'function') {
      document.addEventListener('DOMContentLoaded', () => { try { mountOrReuse(); } catch {} }, { once: true });
      return { ok: true, status: 'deferred', codeHash: targetHash };
    }
    return mountOrReuse();
  } catch (err) {
    return { ok: false, status: 'error', channel: 'wallpaperRuntime', error: String(err && err.message || err).slice(0, 300), stack: String(err && err.stack || '').slice(0, 600) };
  }
  })()`, combinedHash);
  }

  // Ch7 L2 悬浮 Optical HUD 按需合包（仅用户唤起悬浮调光或刀锋分屏时通过 RPC 下发）
  function buildWallpaperHudExpression(_config = null, opts = null) {
    let minHud = '';
    let hudHash = '';
    if (opts && typeof opts.customHudSource === 'string') {
      minHud = opts.customHudSource ? minifySingleSource(opts.customHudSource) : '';
      hudHash = minHud ? computeHash(minHud) : '';
    } else {
      _l2HudCache = compileOrderedVendorGroup(rootDir, WALLPAPER_L2_HUD_FILES, _l2HudCache);
      minHud = _l2HudCache.minBundle;
      hudHash = _l2HudCache.codeHash;
    }
    if (!minHud || !hudHash) {
      return '';
    }
    const hashJson = serializeJsonForEval(hudHash);
    const autoOpen = Boolean(opts && opts.autoOpen === true);

    return tagChannelExpressionHash(`(() => {
  try {
${CHANNEL_MAIN_FRAME_HOST_GUARD}

    const targetHash = ${hashJson};
    const mountOrReuse = () => {
      if (needDomMarkerOnReady && !hasDomMarker() && (isPlainHttpLocalhost || !/\\bantigravity\\b/i.test(String(document.title || '')))) {
        return { ok: false, status: 'skipped-non-host' };
      }
      const existingHud = window.__agPrismWallpaperHud || globalThis.__agPrismWallpaperHud;
      if (existingHud && existingHud.__prismHudHash === targetHash) {
        if (${autoOpen ? 'true' : 'false'}) { try { existingHud.open?.(); } catch {} }
        return { ok: true, reused: true, codeHash: targetHash };
      }
      try { existingHud?.destroy?.(); } catch {}
      ;${minHud};
      const clientRef = window.__agPrismWallpaper || globalThis.__agPrismWallpaper || null;
      const factory = window.__agPrismWallpaperHudFactory || globalThis.__agPrismWallpaperHudFactory;
      let hud = null;
      if (typeof factory === 'function') {
        try { hud = factory({ window, document, client: clientRef }); } catch {}
      } else {
        const cand = window.__agPrismWallpaperHud || globalThis.__agPrismWallpaperHud;
        if (cand && typeof cand.createWallpaperHud === 'function') {
          try { hud = cand.createWallpaperHud({ window, document, client: clientRef }); } catch {}
        } else if (cand && typeof cand === 'object') {
          hud = cand;
        }
      }
      if (hud && typeof hud === 'object') {
        hud.__prismHudHash = targetHash;
        try { window.__agPrismWallpaperHud = hud; } catch {}
        try { globalThis.__agPrismWallpaperHud = hud; } catch {}
        if (${autoOpen ? 'true' : 'false'}) { try { hud.open?.(); } catch {} }
      }
      return { ok: true, status: 'mounted-hud', codeHash: targetHash };
    };

    if ((needDomMarkerOnReady || !document.documentElement) && typeof document.addEventListener === 'function') {
      document.addEventListener('DOMContentLoaded', () => { try { mountOrReuse(); } catch {} }, { once: true });
      return { ok: true, status: 'deferred', codeHash: targetHash };
    }
    return mountOrReuse();
  } catch (err) {
    return { ok: false, status: 'error', channel: 'wallpaperHud', error: String(err && err.message || err).slice(0, 300), stack: String(err && err.stack || '').slice(0, 600) };
  }
  })()`, hudHash);
  }

  return {
    shouldEnableWallpaper,
    getWallpaperRuntimeHash,
    buildWallpaperExpression,
    buildWallpaperRuntimeExpression,
    buildWallpaperHudExpression,
  };
}

module.exports = {
  WALLPAPER_L0_FILES,
  WALLPAPER_L1_RUNTIME_FILES,
  WALLPAPER_L2_HUD_FILES,
  createWallpaperChannelBuilders,
};
