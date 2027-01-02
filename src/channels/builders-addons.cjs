// 扩展功能独立通道构建器：通道 5（思维链转译）、通道 9（设置面板与全量词典）、通道 10（双桌宠）、通道 11（Prompt Suggester）
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {
  getFileSig,
  sha256Text,
  computeHash,
  serializeJsonForEval,
} = require('../utils/fs-safe.cjs');
const { VALIDATORS, PARTITIONS_BINDING, reconcileConfigAliases } = require('../config/schema.cjs');
const { isCapabilitySupported } = require('../config/theme-capabilities.cjs');
const { resolveBundleCachePathOption } = require('../compiler/cache-validate.cjs');
const { minifyCss } = require('../compiler/css-pack.cjs');
const { tokenizeJs } = require('../compiler/js-tokenizer.cjs');
const { mangleSafeLocals } = require('../compiler/js-mangler.cjs');
const { packTextJsExpr } = require('../compiler/js-serializer.cjs');
const { desugarInterpolatedTemplateTokens, foldStaticCssConstTokens } = require('../compiler/part-preprocess.cjs');
const {
  minifyJs,
  minifySingleSource,
  scanModulePoolCandidates,
  applyModulePoolReplacements,
} = require('../compiler/js-string-pool.cjs');
const { packDeflateBase91Expr } = require('../compiler/pack-deflate-b91.cjs');
const { packChannelSourceWithB91 } = require('../compiler/channel-b91-pack.cjs');
const { CHANNEL_STATIC_SPECS } = require('./channel-specs.cjs');
const PARTITION_BUDGET = CHANNEL_STATIC_SPECS.find(ch => ch.id === 'projectPartitions').budgetBytes;
const { CHANNEL_MAIN_FRAME_HOST_GUARD } = require('./host-guard.cjs');
const { tagChannelExpressionHash } = require('./channel-spec.cjs');
const { buildMascotStageBundleExpression } = require('./builders-prism-dock.cjs');
const { createVisualAccentsBuilder } = require('./builder-visual-accents.cjs');

const CONV_REORDER_REMOVE_EXPRESSION = `(() => {
  try { (window.__agPrismConvReorderPending || globalThis.__agPrismConvReorderPending)?.(); } catch {}
  try { (window.__agPrismConvReorder || globalThis.__agPrismConvReorder)?.destroy?.(); } catch {}
  try { document.getElementById?.('ag-prism-conv-reorder-css')?.remove?.(); } catch {}
  try { document.querySelectorAll?.('.ag-conv-drag-ghost, .ag-conv-drop-line, .ag-conv-sr-live')?.forEach?.((n) => n.remove?.()); } catch {}
  try {
    document.querySelectorAll?.('[data-ag-conv-dragging], [data-ag-conv-drop-before], [data-ag-conv-drop-after], [data-ag-conv-drop-target], [data-ag-conv-reordered], [data-ag-conv-order-managed], [data-ag-conv-flow-container]')?.forEach?.((n) => {
      n.classList?.remove?.('ag-conv-dragging');
      if (n.hasAttribute?.('data-ag-conv-reordered') || n.hasAttribute?.('data-ag-conv-order-managed')) { if (n.style) n.style.order = ''; }
      for (const a of ['data-ag-conv-dragging', 'data-ag-conv-drop-before', 'data-ag-conv-drop-after', 'data-ag-conv-drop-target', 'data-ag-conv-reordered', 'data-ag-conv-order-managed', 'data-ag-conv-flow-container']) n.removeAttribute?.(a);
    });
  } catch {}
  for (const k of ['__agPrismConvReorder', '__agPrismConvReorderFactory', '__agPrismConvReorderPending']) { try { delete window[k]; } catch {} try { delete globalThis[k]; } catch {} }
  return { ok: true, status: 'off' };
})()`;

function createAddonChannelBuilders({ rootDir, readConfig, readProjectPartitionsData = null, bundleCache }) {
  function shouldEnableThought(config = null) {
    const cfg = config && typeof config === 'object' ? reconcileConfigAliases(config) : readConfig();
    if (cfg.features && cfg.features.ai === false) return false;
    const raw = typeof cfg.thoughtTranslate === 'string' ? cfg.thoughtTranslate.trim().toLowerCase() : '';
    if (!raw || raw === 'off' || raw === 'false' || raw === '0' || raw === 'none') {
      return false;
    }
    return VALIDATORS.thoughtTranslate.includes(raw) || raw === 'on' || raw === 'auto';
  }

  function readCompiledThoughtAssets(opts = null) {
    const thDir = path.join(rootDir, 'vendor', 'thought-translator');
    const thFile = (name) => path.join(thDir, name);
    const clientPath = thFile('thought-client.js');
    const settingsUiPath = thFile('thought-settings-ui.js');
    if (!fs.existsSync(clientPath) || !fs.existsSync(settingsUiPath)) {
      return { sig: '', minClient: '', minSettingsUi: '', codeHash: '' };
    }
    const clientParts = ['tool-step-verbs.js', 'thought-markdown-pills.js', 'thought-stream-dom.js', 'thought-client.js', 'thought-settings-i18n-ru.js']
      .map((name) => ({ rel: `vendor/thought-translator/${name}`, fullPath: thFile(name) }))
      .filter((entry) => entry.fullPath === clientPath || fs.existsSync(entry.fullPath));
    const sig = `v2|${clientParts.map((f) => getFileSig(f.fullPath)).join('|')}|${getFileSig(settingsUiPath)}`;
    const cachePath = resolveBundleCachePathOption(opts);
    const curMem = bundleCache.getChannelMemCache('thought');
    if (!cachePath && curMem && curMem.sig === sig && curMem.codeHash) {
      return curMem;
    }
    const fileEntries = [
      ...clientParts,
      { rel: 'vendor/thought-translator/thought-settings-ui.js', fullPath: settingsUiPath },
    ];
    return bundleCache.resolveChannelAssetsWithDiskCache({
      channelName: 'thought',
      sig,
      fileEntries,
      opts,
      compileFn: () => {
        const rawCl = clientParts.map((f) => fs.readFileSync(f.fullPath, 'utf8')).join(';\n');
        const rawUi = fs.readFileSync(settingsUiPath, 'utf8');
        const minClient = minifySingleSource(rawCl, { allowMemberProps: false });
        const minSettingsUi = minifySingleSource(rawUi, { allowMemberProps: true });
        try {
          const all = `${rawCl};\n${rawUi}`.replace(/(?:^|[;\n])\s*(['"])use strict\1\s*;?/g, '\n');
          const tks = desugarInterpolatedTemplateTokens(mangleSafeLocals(foldStaticCssConstTokens(tokenizeJs(all))));
          const occ = scanModulePoolCandidates(tks, true), sel = [];
          for (const [strVal, rawList] of occ.entries()) {
            const list = rawList.filter((x) => x.origBytes > (x.kind === 'str' ? 2 : 4));
            const sv = list.reduce((s, x) => s + x.origBytes - (x.kind === 'str' ? 2 : 4), 0);
            const hc = 3 + 0.52 * (Buffer.byteLength(strVal, 'utf8') + 1);
            if (list.length && sv > hc) sel.push({ strVal, list, totalOrig: sv - hc });
          }
          if (sel.length) {
            sel.sort((a, b) => b.list.length - a.list.length || b.totalOrig - a.totalOrig);
            const pk = applyModulePoolReplacements(tks, sel, (its, body) => {
              const srt = [...its].sort((a, b) => (a.strVal < b.strVal ? -1 : a.strVal > b.strVal ? 1 : 0));
              return `{const[${srt.map((x) => x.varName).join(',')}]=${packDeflateBase91Expr(srt.map((x) => x.strVal).join('\x7f'), { forceB91: true, sharedGlobal: false })}.split("\\x7f");${body}}`;
            });
            if (pk && Buffer.byteLength(pk, 'utf8') + 20 < Buffer.byteLength(minClient, 'utf8') + Buffer.byteLength(minSettingsUi, 'utf8')) {
              new vm.Script(pk, { filename: 'thought-bundle.js' });
              return { minClient: pk, minSettingsUi: '0', codeHash: computeHash(`${pk}\n0`) };
            }
          }
        } catch {}
        return { minClient, minSettingsUi, codeHash: computeHash(`${minClient}\n${minSettingsUi}`) };
      },
      toCacheEntry: (assets, sourceHash) => ({
        sourceHash,
        codeHash: assets.codeHash,
        minClient: assets.minClient,
        minSettingsUi: assets.minSettingsUi,
        payloadSha256: sha256Text(`${assets.codeHash}\0${assets.minClient}\0${assets.minSettingsUi}`),
        updatedAt: Date.now(),
      }),
      fromCacheEntry: (entry) => ({
        minClient: entry.minClient,
        minSettingsUi: entry.minSettingsUi,
        codeHash: entry.codeHash,
      }),
    });
  }

  let cachedMinThoughtWrap = '';
  // 第五通道独立注入（思维链实时转译 + AI 渠道工作台 UI）：默认 off 态 0 B Fail-Closed，支持零刷新热插拔与无损卸载
  function buildThoughtExpression(config = null, opts = null) {
    const cfg = config && typeof config === 'object' ? reconcileConfigAliases(config) : readConfig();
    if (!shouldEnableThought(cfg)) {
      return '';
    }
    const { minClient, minSettingsUi, codeHash } = readCompiledThoughtAssets(opts);
    if (!minClient || !minSettingsUi) {
      return '';
    }
    const rawMode = String(cfg.thoughtTranslate || '').trim().toLowerCase();
    const normalizedBootMode = rawMode === 'machine' ? 'machine' : 'ai';
    const bootCfg = {
      thoughtTranslate: normalizedBootMode,
      ...(cfg.thoughtTrigger !== undefined ? { thoughtTrigger: cfg.thoughtTrigger } : {}),
      ...(cfg.thoughtView !== undefined ? { thoughtView: cfg.thoughtView } : {}),
      ...(cfg.thoughtViewMode !== undefined ? { thoughtViewMode: cfg.thoughtViewMode } : {}),
      ...(cfg.translateTitles !== undefined ? { translateTitles: cfg.translateTitles } : {}),
      ...(cfg.translateToolSummaries !== undefined ? { translateToolSummaries: cfg.translateToolSummaries } : {}),
      ...(cfg.proxyMode !== undefined ? { proxyMode: cfg.proxyMode } : {}),
      language: cfg.language || cfg.lang || 'auto',
      lang: cfg.lang || cfg.language || 'auto',
    };
    const bootCfgJson = serializeJsonForEval(bootCfg);
    const hashJson = serializeJsonForEval(codeHash);

    if (!cachedMinThoughtWrap) {
      const wTpl = `(()=>{try{${CHANNEL_MAIN_FRAME_HOST_GUARD}const gS=()=>{try{return document.getElementById?.('ag-cs-settings-sec')||document.getElementById?.('ag-prism-settings-sec')||null}catch{return null}},cT=()=>{try{window.__agPrismThought?.destroy?.()}catch{}try{document.getElementById?.('ag-prism-thought-css')?.remove?.()}catch{}try{document.querySelectorAll?.('[data-testid="prism-thought-ai-config"],[data-testid="prism-thought-general-config"]')?.forEach?.(e=>e.remove())}catch{}for(const k of['__agPrismThought','__agPrismToolStepVerbs','__agPrismThoughtSettingsUi']){try{delete window[k]}catch{}try{delete globalThis[k]}catch{}}try{const s=gS();if(s){s.__prismThoughtUiHandle=null;s.__prismMountThoughtUi?.()}}catch{}},gL=()=>{try{const s=window.__agPrism?.getState?.();return s?.cfg&&typeof s.cfg==='object'?s.cfg:null}catch{return null}},bC=__BC__,iL=gL();if(iL&&iL.thoughtTranslate==='off'){cT();return{ok:!0,status:'off',skippedByLiveCfg:!0}}const tH=__TH__,m=()=>{if(needDomMarkerOnReady&&!hasDomMarker()&&(isPlainHttpLocalhost||!/\\bantigravity\\b/i.test(String(document.title||''))))return{ok:!1,status:'skipped-non-host'};const lC=gL();if(lC&&lC.thoughtTranslate==='off'){cT();return{ok:!0,status:'off',skippedByLiveCfg:!0}}const eC=lC||bC,eT=window.__agPrismThought,eU=window.__agPrismThoughtSettingsUi||globalThis.__agPrismThoughtSettingsUi;if(eT&&eT.__prismCodeHash===tH&&eU&&eU.__prismCodeHash===tH){try{eT.sync?.(eC)}catch{}try{window.__agPrism?.syncAbsorbed?.()}catch{}try{gS()?.__prismMountThoughtUi?.()}catch{}return{ok:!0,reused:!0,codeHash:tH}}cT();;__MC__;;__MS__;const mT=window.__agPrismThought||globalThis.__agPrismThought,mU=window.__agPrismThoughtSettingsUi||globalThis.__agPrismThoughtSettingsUi;if(mT&&typeof mT==='object'){mT.__prismCodeHash=tH;try{window.__agPrismThought=mT}catch{}try{globalThis.__agPrismThought=mT}catch{}}if(mU&&typeof mU==='object'){mU.__prismCodeHash=tH;try{window.__agPrismThoughtSettingsUi=mU}catch{}try{globalThis.__agPrismThoughtSettingsUi=mU}catch{}}try{mT?.sync?.(eC)}catch{}try{window.__agPrism?.syncAbsorbed?.()}catch{}try{gS()?.__prismMountThoughtUi?.()}catch{}return{ok:!0,status:'mounted',codeHash:tH}};if((needDomMarkerOnReady||!document.documentElement)&&typeof document.addEventListener==='function'){document.addEventListener('DOMContentLoaded',()=>{try{m()}catch{}},{once:!0});return{ok:!0,status:'deferred',codeHash:tH}}return m()}catch(e){return{ok:!1,status:'error',channel:'thought',error:String(e&&e.message||e).slice(0,300),stack:String(e&&e.stack||'').slice(0,600)}}})()`;
      cachedMinThoughtWrap = minifyJs(wTpl);
    }
    const tplMap = { __BC__: bootCfgJson, __TH__: hashJson, __MC__: minClient, __MS__: minSettingsUi };
    const expr = cachedMinThoughtWrap.replace(/__BC__|__TH__|__MC__|__MS__/g, (m) => tplMap[m]);
    return tagChannelExpressionHash(expr, codeHash);
  }

  function readCompiledSettingsChannelAssets(opts = null) {
    const setPath = path.join(rootDir, 'settings-panel.js');
    if (!fs.existsSync(setPath)) {
      return { sig: '', minRuntime: '', codeHash: '' };
    }
    const sig = getFileSig(setPath);
    const cachePath = resolveBundleCachePathOption(opts);
    const curMem = bundleCache.getChannelMemCache('settings');
    if (!cachePath && curMem && curMem.sig === sig && curMem.codeHash) {
      return curMem;
    }
    return bundleCache.resolveChannelAssetsWithDiskCache({
      channelName: 'settings',
      sig,
      fileEntries: [{ rel: 'settings-panel.js', fullPath: setPath }],
      opts,
      compileFn: () => {
        const minRuntime = minifySingleSource(fs.readFileSync(setPath, 'utf8'), { allowMemberProps: false });
        const codeHash = computeHash(minRuntime);
        return { minRuntime, codeHash };
      },
    });
  }

  // 第九通道：原生 Settings → Prism Dock 极轻量引导桥按需独立注入
  function buildSettingsChannelExpression(config = null, opts = null) {
    let resolvedOpts = opts;
    if (config && typeof config === 'object' && ('cachePath' in config || 'noDiskCache' in config || 'deferCacheWrite' in config) && !resolvedOpts) {
      resolvedOpts = config;
    }
    const { minRuntime, codeHash } = readCompiledSettingsChannelAssets(resolvedOpts);
    if (!minRuntime || !codeHash) {
      return '';
    }
    const hashJson = serializeJsonForEval(codeHash);
    return tagChannelExpressionHash(`(() => {try{let sub=0;try{sub=window.self!==window.top;}catch{sub=1;}if(sub)return{ok:false,status:'skipped-subframe'};const targetHash = ${hashJson},w=window,ep=w.__agPrismSettingsPanel||globalThis.__agPrismSettingsPanel;if(ep&&ep.__prismCodeHash===targetHash&&(w.__agSettingsReady||globalThis.__agSettingsReady)){const s=document.getElementById?.('ag-cs-settings-sec');if(!s||s.getAttribute?.('data-ag-prism-settings-bridge')!=='1')try{s?.remove?.();(w.__agPrism||w.__agClaudeStyle)?.sync?.();}catch{}return{ok:true,reused:true,codeHash:targetHash};}try{document.getElementById?.('ag-cs-settings-sec')?.__agMascotStageApi?.dispose?.();}catch{}${minRuntime};try{const p=w.__agPrismSettingsPanel||globalThis.__agPrismSettingsPanel;if(p&&typeof p==='object')p.__prismCodeHash=targetHash,w.__agPrismSettingsPanel=p;(w.__agPrism||w.__agClaudeStyle)?.sync?.();}catch{}return{ok:true,codeHash:targetHash};}catch(err){return{ok:false,status: 'error', channel: 'settings',error:String(err?.message||err).slice(0,300),stack:String(err?.stack||'').slice(0,600)};}})()`, codeHash);
  }

  function shouldEnableMascot(config = null) {
    const cfg = config && typeof config === 'object' ? reconcileConfigAliases(config) : readConfig();
    if (!isCapabilitySupported(cfg?.themeId, 'supportsMascot', cfg?.themeManifest || null)) return false;
    if (cfg.features && cfg.features.mascot === false) return false;
    return cfg.mascot !== 'off' && cfg.mascot !== false;
  }

  const REQUIRED_MASCOT_RIG_PARTS = Object.freeze([
    '01-palettes-and-habitat.js',
    '02-sprite-atlas.js',
    '03-pixel-renderer.js',
    '04-pose-and-physics.js',
    '05-stage-dom-and-habitat.js',
    '06-stage-layout-and-stack.js',
    '07-stage-crabs-and-render.js',
    '08-stage-theater-and-physics.js',
    '09-stage-interaction-and-api.js',
  ]);

  function readCompiledMascotAssets(opts = null) {
    const hopPath = path.join(rootDir, 'src', 'runtime', 'mascot-hop-transition.js');
    const winterPath = path.join(rootDir, 'src', 'runtime', 'mascot-winter-decor.js');
    const rigDir = path.join(rootDir, 'vendor', 'clawd-mascot', 'rig');
    const mascotPath = path.join(rootDir, 'dual-mascot-rig.js');
    if (!fs.existsSync(mascotPath)) {
      return { sig: '', minRuntime: '', codeHash: '' };
    }
    const missingParts = REQUIRED_MASCOT_RIG_PARTS.filter((name) => {
      try {
        return !fs.statSync(path.join(rigDir, name)).isFile();
      } catch {
        return true;
      }
    });
    if (missingParts.length > 0) {
      return { sig: '', minRuntime: '', codeHash: '', missingParts };
    }
    const rigFiles = REQUIRED_MASCOT_RIG_PARTS.map((n) => ({
      rel: `vendor/clawd-mascot/rig/${n}`,
      fullPath: path.join(rigDir, n),
    }));
    const hasHop = fs.existsSync(hopPath);
    const hasWinter = fs.existsSync(winterPath);
    const rigSig = rigFiles.map((f) => getFileSig(f.fullPath)).join('|');
    const sig = `${hasHop ? getFileSig(hopPath) : '0'}|${hasWinter ? getFileSig(winterPath) : '0'}|${rigSig}|${getFileSig(mascotPath)}`;
    const cachePath = resolveBundleCachePathOption(opts);
    const curMem = bundleCache.getChannelMemCache('mascot');
    if (!cachePath && curMem && curMem.sig === sig && curMem.codeHash) {
      return curMem;
    }
    const fileEntries = [];
    if (hasHop) fileEntries.push({ rel: 'src/runtime/mascot-hop-transition.js', fullPath: hopPath });
    if (hasWinter) fileEntries.push({ rel: 'src/runtime/mascot-winter-decor.js', fullPath: winterPath });
    fileEntries.push(...rigFiles);
    fileEntries.push({ rel: 'dual-mascot-rig.js', fullPath: mascotPath });
    return bundleCache.resolveChannelAssetsWithDiskCache({
      channelName: 'mascot',
      sig,
      fileEntries,
      opts,
      compileFn: () => {
        const parts = [];
        if (hasHop) {
          let hopRaw = fs.readFileSync(hopPath, 'utf8');
          hopRaw = hopRaw.replace(/const HOP_CSS\s*=\s*(\[[\s\S]*?\]\.join\(''\));/, (m, expr) => {
            try {
              const val = vm.runInNewContext(expr, {}, { timeout: 500 });
              if (typeof val === 'string') return `const HOP_CSS = ${JSON.stringify(minifyCss(val))};`;
            } catch {}
            return m;
          });
          parts.push(hopRaw);
        }
        if (hasWinter) parts.push(fs.readFileSync(winterPath, 'utf8'));
        for (const f of rigFiles) parts.push(fs.readFileSync(f.fullPath, 'utf8'));
        parts.push(fs.readFileSync(mascotPath, 'utf8'));
        const baseline = parts.map((p) => minifySingleSource(p, { allowMemberProps: false })).join(';\n');
        let minRuntime = baseline;
        try {
          const combined = parts.join(';\n');
          const tokens = desugarInterpolatedTemplateTokens(mangleSafeLocals(foldStaticCssConstTokens(tokenizeJs(combined))));
          const occurrences = scanModulePoolCandidates(tokens, false);
          const selected = [];
          for (const [strVal, list] of occurrences.entries()) {
            const valBytes = Buffer.byteLength(strVal, 'utf8');
            const totalOrig = list.reduce((s, x) => s + x.origBytes, 0);
            const hasStrLit = list.some((x) => x.kind === 'str');
            if ((list.length >= 2 && totalOrig > valBytes * 0.35 + 4 + list.length * 2) || (hasStrLit && valBytes >= 8)) {
              selected.push({ strVal, list, totalOrig });
            }
          }
          if (selected.length > 0) {
            selected.sort((a, b) => b.list.length - a.list.length || b.totalOrig - a.totalOrig);
            const packed = applyModulePoolReplacements(tokens, selected, (activeItems, bodyCode) => {
              const varNames = activeItems.map((x) => x.varName);
              const joined = activeItems.map((x) => x.strVal).join('\x7f');
              const poolExpr = packDeflateBase91Expr(joined, { lzThreshold: 760, sharedGlobal: true });
              return `{const[${varNames.join(',')}]=${poolExpr}.split("\\x7f");${bodyCode}}`;
            });
            if (packed && Buffer.byteLength(packed, 'utf8') + 20 < Buffer.byteLength(baseline, 'utf8')) {
              new vm.Script(packed, { filename: 'mascot-channel-bundle.js' });
              minRuntime = packed;
            }
          }
        } catch {}
        const codeHash = computeHash(minRuntime);
        return { minRuntime, codeHash };
      },
    });
  }

  const MASCOT_WRAPPER_TPL = (
    '(()=>{' +
    minifySingleSource(
      `try{const w=window,g=globalThis,d=document,p=()=>w.__agPrism||w.__agClaudeStyle;try{if(w.self!==w.top)return{ok:!1,status:'skipped-subframe'}}catch{return{ok:!1,status:'skipped-subframe'}}try{const c=p()?.getState?.()?.cfg,th=d.documentElement?.getAttribute?.('data-ag-theme-id');if(th==='borealis'||(c&&(c.themeId==='borealis'||c.mascot==='off'||c.mascot===!1||c.features?.mascot===!1))){try{(w.__agPrismMascotHop||g.__agPrismMascotHop)?.dispose?.()}catch{}try{w.__agDualMascotRig?.dispose?.()}catch{}try{p()?.sync?.()}catch{}try{d.getElementById?.('ag-prism-mascot-hop-style')?.remove?.()}catch{}try{d.querySelectorAll?.('.ag-cs-crab, .ag-cs-dual-stage, .ag-cs-crab-stage, .ag-cs-mascot-stage, .ag-v2-mascot-stage, .ag-v2-habitat-prop, .ag-prism-mascot-hop-layer').forEach(n=>{try{n.__agMascotApi?.dispose?.()}catch{}n.remove?.()})}catch{}try{d.querySelectorAll?.('[data-ag-cs-crab-anchor]').forEach(n=>n.removeAttribute?.('data-ag-cs-crab-anchor'))}catch{}try{d.documentElement?.removeAttribute?.('data-ag-cs-has-crab');d.documentElement?.removeAttribute?.('data-ag-cs-mascot-drag')}catch{}try{delete w.__agDualMascotRig;delete g.__agDualMascotRig;delete w.__agDualMascotRigParts;delete g.__agDualMascotRigParts;delete w.__agPrismMascotArt;delete g.__agPrismMascotArt;delete w.__agPrismMascotHop;delete g.__agPrismMascotHop}catch{}return{ok:!0,status:'off',skippedByLiveCfg:!0}}}catch{}const tH=__TH__,ex=g.__agDualMascotRig||w.__agDualMascotRig;if(ex&&ex.__prismCodeHash===tH)return{ok:!0,reused:!0,codeHash:tH};__RT__;try{const m=g.__agDualMascotRig||w.__agDualMascotRig;if(m&&typeof m==='object'){m.__prismCodeHash=tH;w.__agDualMascotRig=m}}catch{}try{p()?.sync?.()}catch{}return{ok:!0,codeHash:tH}}catch(err){return __ERR__(err)}`,
      { allowMemberProps: false }
    ).replace(
      /__ERR__\(([^)]+)\)/,
      (_, v) => `{ok:!1,status: 'error', channel: 'mascot',error:String(${v}&&${v}.message||${v}).slice(0,300),stack:String(${v}&&${v}.stack||'').slice(0,600)}`
    ) +
    '})()'
  );

  // 第十通道：双桌宠（mascot-hop-transition.js + dual-mascot-rig.js）配置门控独立注入（mascot === 'off' 时 0 B）
  function buildMascotChannelExpression(config = null, opts = null) {
    const cfg = config && typeof config === 'object' ? reconcileConfigAliases(config) : readConfig();
    if (!shouldEnableMascot(cfg)) {
      return '';
    }
    const compiled = readCompiledMascotAssets(opts);
    if (compiled.missingParts && compiled.missingParts.length > 0) {
      const errJson = serializeJsonForEval(`missing_mascot_rig_parts: ${compiled.missingParts.join(', ')}`);
      return `(() => ({ ok: false, status: 'error', channel: 'mascot', error: ${errJson} }))()`;
    }
    const { minRuntime, codeHash } = compiled;
    if (!minRuntime || !codeHash) {
      return '';
    }
    const hashJson = serializeJsonForEval(codeHash);
    const tplMap = { __TH__: hashJson, __RT__: minRuntime };
    return tagChannelExpressionHash(MASCOT_WRAPPER_TPL.replace(/__TH__|__RT__/g, (m) => tplMap[m]), codeHash);
  }

  function readCompiledSuggesterAssets(opts = null) {
    const clientPath = path.join(rootDir, 'vendor', 'prompt-suggester', 'suggester-client.js');
    if (!fs.existsSync(clientPath)) {
      return { sig: '', minRuntime: '', codeHash: '' };
    }
    const sig = getFileSig(clientPath);
    const cachePath = resolveBundleCachePathOption(opts);
    const curMem = bundleCache.getChannelMemCache('suggester');
    if (!cachePath && curMem && curMem.sig === sig && curMem.codeHash) {
      return curMem;
    }
    return bundleCache.resolveChannelAssetsWithDiskCache({
      channelName: 'suggester',
      sig,
      fileEntries: [
        { rel: 'vendor/prompt-suggester/suggester-client.js', fullPath: clientPath },
      ],
      opts,
      compileFn: () => {
        const minRuntime = minifySingleSource(fs.readFileSync(clientPath, 'utf8'), { allowMemberProps: false });
        const codeHash = computeHash(minRuntime);
        return { minRuntime, codeHash };
      },
    });
  }

  function shouldEnableSuggesterCfg(cfg) {
    const hidden = Array.isArray(cfg?.hiddenDockTabs)
      ? cfg.hiddenDockTabs
      : String(cfg?.hiddenDockTabs || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
    return cfg?.features?.ai !== false && !hidden.includes('ai');
  }

  // 第十一通道独立注入（末轮追问卡片）
  function buildSuggesterExpression(config = null, opts = null) {
    let resolvedCfg = config;
    let resolvedOpts = opts;
    if (
      !resolvedOpts &&
      config &&
      typeof config === 'object' &&
      ('cachePath' in config || 'noDiskCache' in config || 'deferCacheWrite' in config || 'customClientSource' in config) &&
      !('features' in config) &&
      !('hiddenDockTabs' in config)
    ) {
      resolvedOpts = config;
      resolvedCfg = null;
    }
    const hasCustomSource = Boolean(resolvedOpts && typeof resolvedOpts.customClientSource === 'string');
    const cfg = resolvedCfg && typeof resolvedCfg === 'object' ? reconcileConfigAliases(resolvedCfg) : readConfig();
    if (!hasCustomSource && !shouldEnableSuggesterCfg(cfg)) {
      return '';
    }
    let minRuntime = '';
    let codeHash = '';
    if (hasCustomSource) {
      minRuntime = resolvedOpts.customClientSource ? minifySingleSource(resolvedOpts.customClientSource, { allowMemberProps: false }) : '';
      codeHash = minRuntime ? computeHash(minRuntime) : '';
    } else {
      const compiled = readCompiledSuggesterAssets(resolvedOpts);
      minRuntime = compiled.minRuntime;
      codeHash = compiled.codeHash;
    }
    if (!minRuntime || !codeHash) {
      return '';
    }

    const hashJson = serializeJsonForEval(codeHash);

    return tagChannelExpressionHash(`(() => {
  try {
${CHANNEL_MAIN_FRAME_HOST_GUARD}

    const cleanupSuggester = () => {
      try { (window.__agPrismSuggester || globalThis.__agPrismSuggester)?.destroy?.(); } catch {}
      try { (window.__agPrismSuggesterBridge || globalThis.__agPrismSuggesterBridge)?.dispose?.(); } catch {}
      try { document.getElementById?.('ag-prism-suggester-css')?.remove?.(); } catch {}
      try { document.getElementById?.('ag-prism-model-dd-css')?.remove?.(); } catch {}
      try { document.querySelectorAll?.('[data-testid="prism-followup-cards"], [data-testid="prism-suggest-trigger"], [data-testid="prism-ghost-overlay"]')?.forEach?.((n) => n.remove()); } catch {}
      try {
        document.querySelectorAll?.('[data-ag-prism-ghost-active]')?.forEach?.((el) => {
          el.removeAttribute('data-ag-prism-ghost-active');
          el.style?.removeProperty?.('--ag-prism-ghost-min-h');
        });
      } catch {}
      try {
        const slot = document.querySelector?.('[data-testid="prism-suggester-slot"]');
        if (slot) {
          try { slot.__agPrismSgUiHandle?.destroy?.(); } catch {}
          slot.__agPrismSgUiHandle = null;
          while (slot.firstChild) slot.removeChild(slot.firstChild);
        }
      } catch {}
      try { delete window.__agPrismSuggester; } catch {}
      try { delete globalThis.__agPrismSuggester; } catch {}
      try { delete window.__agPrismSuggesterFactory; } catch {}
      try { delete globalThis.__agPrismSuggesterFactory; } catch {}
      try { delete window.__agPrismSuggesterSettingsUi; } catch {}
      try { delete globalThis.__agPrismSuggesterSettingsUi; } catch {}
      try { delete window.__prismMountSuggesterUi; } catch {}
      try { delete globalThis.__prismMountSuggesterUi; } catch {}
      try { delete window.__agPrismSuggesterBridge; } catch {}
      try { delete globalThis.__agPrismSuggesterBridge; } catch {}
      try { delete window.__agPrismSuggesterResolve; } catch {}
      try { delete globalThis.__agPrismSuggesterResolve; } catch {}
    };

    const targetHash = ${hashJson};
    const mountOrReuse = () => {
      if (needDomMarkerOnReady && !hasDomMarker() && (isPlainHttpLocalhost || !/\\bantigravity\\b/i.test(String(document.title || '')))) {
        return { ok: false, status: 'skipped-non-host' };
      }
      const existing = window.__agPrismSuggester || globalThis.__agPrismSuggester;
      if (
        existing &&
        !existing.getDebugState?.()?.destroyed &&
        existing.__prismCodeHash === targetHash
      ) {
        try { existing.sync?.(); } catch {}
        return { ok: true, reused: true, codeHash: targetHash };
      }

      cleanupSuggester();
      ;${minRuntime};

      let mounted = window.__agPrismSuggester || globalThis.__agPrismSuggester;
      const factory = window.__agPrismSuggesterFactory || globalThis.__agPrismSuggesterFactory;
      if (!mounted && typeof factory === 'function') {
        try {
          mounted = factory({ window, document });
        } catch {}
      }
      if (mounted && typeof mounted === 'object') {
        mounted.__prismCodeHash = targetHash;
        try { window.__agPrismSuggester = mounted; } catch {}
        try { globalThis.__agPrismSuggester = mounted; } catch {}
      }
      try { mounted?.sync?.(); } catch {}
      return { ok: true, status: 'mounted', codeHash: targetHash };
    };

    if ((needDomMarkerOnReady || !document.documentElement) && typeof document.addEventListener === 'function') {
      document.addEventListener('DOMContentLoaded', () => { try { mountOrReuse(); } catch {} }, { once: true });
      return { ok: true, status: 'deferred', codeHash: targetHash };
    }
    return mountOrReuse();
  } catch (err) {
    return { ok: false, status: 'error', channel: 'suggester', error: String(err && err.message || err).slice(0, 300), stack: String(err && err.stack || '').slice(0, 600) };
  }
  })()`, codeHash);
  }

  function shouldEnableProjectPartitions(config = null) {
    const cfg = config && typeof config === 'object' ? reconcileConfigAliases(config) : readConfig();
    return cfg.projectPartitions === 'on' || cfg.projectPartitions === true;
  }

  function readCompiledProjectPartitionsAssets(opts = null) {
    const rels = [
      'vendor/project-partitions/partitions-i18n.js',
      'vendor/project-partitions/partitions-ui.js',
      'vendor/project-partitions/partitions-host.js',
      'vendor/project-partitions/partitions-dnd.js',
      'vendor/project-partitions/partitions-client.js',
    ];
    const absPaths = rels.map((rel) => path.join(rootDir, ...rel.split('/')));
    if (absPaths.some((p) => !fs.existsSync(p))) return { sig: '', minRuntime: '', codeHash: '' };
    const sig = `v3|${absPaths.map((p) => getFileSig(p)).join('|')}`;
    const cachePath = resolveBundleCachePathOption(opts);
    const curMem = bundleCache.getChannelMemCache('projectPartitions');
    if (!cachePath && curMem && curMem.sig === sig && curMem.codeHash) return curMem;
    const fileEntries = rels.map((rel, i) => ({ rel, fullPath: absPaths[i] }));
    return bundleCache.resolveChannelAssetsWithDiskCache({
      channelName: 'projectPartitions',
      sig,
      fileEntries,
      opts,
      compileFn: () => {
        const rawBody = absPaths.map((p) => fs.readFileSync(p, 'utf8')).join(';\n');
        const baselineBody = minifySingleSource(rawBody, { allowMemberProps: true });
        const minBody = packChannelSourceWithB91(rawBody, {
          baseline: baselineBody,
          allowMemberProps: true,
          sharedGlobal: true,
          memLevel: 6,
          filename: 'project-partitions-bundle.js',
        });
        const wTpl = `(() => {'use strict';try{${CHANNEL_MAIN_FRAME_HOST_GUARD}
const D=document,W=window,T=(f)=>{try{return f();}catch{}},gP=(k)=>W[k]||globalThis[k],P='__agPrismProjectPartitions',PK=P+'Pending';
const clr=()=>{T(()=>gP(PK)?.());T(()=>gP(P)?.destroy?.());T(()=>D.documentElement?.removeAttribute?.('data-ag-prism-project-partitions'));for(const id of['ag-prism-project-partitions-css','ag-prism-part-hide-css','ag-prism-partitions-dnd-css'])T(()=>D.getElementById?.(id)?.remove?.());T(()=>D.querySelectorAll?.('.ag-prism-part-locate-btn,.ag-pp-drop-line,.ag-pp-drag-ghost,.ag-pp-sec-expall,.ag-pp-sec-addproj')?.forEach?.((n)=>n.remove?.()));for(const k of[P,P+'Factory',P+'Ui',P+'Host',P+'I18n',P+'Icons','__agPrismPartitionsDnd',PK]){T(()=>{delete W[k];});T(()=>{delete globalThis[k];});}};
const bootCfg=__BC__,th=__TH__,bp=__BP__,bpe=__BPE__,pb=__PB__;
const mnt=()=>{if(needDomMarkerOnReady&&!hasDomMarker()&&(isPlainHttpLocalhost||!/\\bantigravity\\b/i.test(String(D.title||''))))return{ok:false,status:'skipped-non-host'};const bx={liveCfg:null};T(()=>{const st=gP('__agPrism')?.getState?.()||gP('__agClaudeStyle')?.getState?.();if(st&&st.cfg&&typeof st.cfg==='object')bx.liveCfg=st.cfg;});if(bx.liveCfg&&bx.liveCfg.projectPartitions!==undefined&&bx.liveCfg.projectPartitions!=='on'&&bx.liveCfg.projectPartitions!=='true'&&bx.liveCfg.projectPartitions!==true){clr();return{ok:true,status:'off',skippedByLiveCfg:true};}const ec=bx.liveCfg||bootCfg,ex=gP(P);if(ex&&ex.__prismCodeHash===th&&ex.getStatus?.()?.status!=='destroyed'){T(()=>ex.sync?.(ec));return{ok:true,reused:true,codeHash:th};}clr();
__RAW_BODY__;
const fa=gP(P+'Factory');let md=null;if(fa&&typeof fa.mountProjectPartitions==='function')md=fa.mountProjectPartitions({root:W,doc:D,config:ec,initialState:bp,hasPersistedState:bpe,persistBinding:pb});if(md&&typeof md==='object'){md.__prismCodeHash=th;T(()=>{W[P]=md;});T(()=>{globalThis[P]=md;});}return{ok:true,status:'mounted',codeHash:th};};
if((needDomMarkerOnReady||!D.documentElement)&&typeof D.addEventListener==='function'){let cx=0;const cp=()=>{cx=1;T(()=>D.removeEventListener?.('DOMContentLoaded',rd));T(()=>{if(W[PK]===cp)delete W[PK];});T(()=>{if(globalThis[PK]===cp)delete globalThis[PK];});};const rd=()=>{if(cx)return;cp();T(mnt);};T(()=>{gP(PK)?.();W[PK]=cp;globalThis[PK]=cp;});D.addEventListener('DOMContentLoaded',rd,{once:true});return{ok:true,status:'deferred',codeHash:th};}return mnt();}catch(err){return __ERR_BND__(err);}})()`;
        const minWrap = minifySingleSource(wTpl, { allowMemberProps: false })
          .replace(/liveCfg\.projectPartitions!==void 0/g, 'liveCfg.projectPartitions!==undefined')
          .replace(/__ERR_BND__\(([^)]+)\)/, (_, v) => `{ ok: false, status: 'error', channel: 'projectPartitions', error: String(${v} && ${v}.message || ${v}).slice(0, 300), stack: String(${v} && ${v}.stack || '').slice(0, 600) }`);
        const minRuntime = minWrap.replace('__RAW_BODY__', () => minBody);
        return { minRuntime, codeHash: computeHash(minRuntime) };
      },
    });
  }

  // 第十七通道独立注入（侧边栏项目三级分区目录）：默认 off 态 0 B，零 Ch1 负担，支持热插拔与无损卸载
  function buildProjectPartitionsExpression(config = null, opts = null) {
    let resolvedCfg = config;
    let resolvedOpts = opts;
    if (
      !resolvedOpts &&
      config &&
      typeof config === 'object' &&
      ('cachePath' in config || 'noDiskCache' in config || 'deferCacheWrite' in config) &&
      !('projectPartitions' in config)
    ) {
      resolvedOpts = config;
      resolvedCfg = null;
    }
    const cfg = resolvedCfg && typeof resolvedCfg === 'object' ? reconcileConfigAliases(resolvedCfg) : readConfig();
    if (!shouldEnableProjectPartitions(cfg)) return '';
    const { minRuntime, codeHash } = readCompiledProjectPartitionsAssets(resolvedOpts);
    if (!minRuntime || !codeHash) return '';

    const bootCfgJson = serializeJsonForEval({ projectPartitions: cfg.projectPartitions, language: cfg.language || cfg.lang || 'auto' });
    const hashJson = serializeJsonForEval(codeHash);
    const persisted = typeof readProjectPartitionsData === 'function' ? readProjectPartitionsData() : { exists: false, data: null };
    const boot = {
      __BC__: bootCfgJson, __TH__: hashJson, __PB__: serializeJsonForEval(PARTITIONS_BINDING),
      __BP__: 'null', __BPE__: 'false',
    };
    const render = () => minRuntime.replace(/__BC__|__TH__|__BP__|__BPE__|__PB__/g, key => boot[key]);
    if (persisted?.exists) {
      // A binding load always follows mount. Keep oversized user state off the wire at boot.
      boot.__BP__ = serializeJsonForEval(persisted.data);
      boot.__BPE__ = 'true';
      const inline = tagChannelExpressionHash(render(), codeHash);
      if (Buffer.byteLength(inline) <= PARTITION_BUDGET) return inline;
      boot.__BP__ = 'null';
      boot.__BPE__ = 'false';
    }
    return tagChannelExpressionHash(render(), codeHash);
  }

  function shouldEnableConvReorder(config = null) {
    const cfg = config && typeof config === 'object' ? reconcileConfigAliases(config) : readConfig();
    return cfg.convReorder !== 'off' && cfg.convReorder !== false;
  }

  function readCompiledConvReorderAssets(opts = null) {
    const rel = 'vendor/conv-reorder/conv-reorder-client.js';
    const absPath = path.join(rootDir, ...rel.split('/'));
    if (!fs.existsSync(absPath)) return { sig: '', minRuntime: '', codeHash: '' };
    const sig = getFileSig(absPath);
    const cachePath = resolveBundleCachePathOption(opts);
    const curMem = bundleCache.getChannelMemCache('convReorder');
    if (!cachePath && curMem && curMem.sig === sig && curMem.codeHash) return curMem;
    return bundleCache.resolveChannelAssetsWithDiskCache({
      channelName: 'convReorder',
      sig,
      fileEntries: [{ rel, fullPath: absPath }],
      opts,
      compileFn: () => {
        const minBody = minifySingleSource(fs.readFileSync(absPath, 'utf8'), { allowMemberProps: true });
        const wTpl = `(() => {try{${CHANNEL_MAIN_FRAME_HOST_GUARD}
const D=document,W=window,T=(f)=>{try{return f();}catch{}},gP=(k)=>W[k]||globalThis[k],P='__agPrismConvReorder',PK=P+'Pending';
const clr=()=>{T(()=>gP(PK)?.());T(()=>gP(P)?.destroy?.());T(()=>D.getElementById?.('ag-prism-conv-reorder-css')?.remove?.());T(()=>D.querySelectorAll?.('.ag-conv-drag-ghost,.ag-conv-drop-line,.ag-conv-sr-live')?.forEach?.((n)=>n.remove?.()));T(()=>D.querySelectorAll?.('[data-ag-conv-dragging],[data-ag-conv-drop-before],[data-ag-conv-drop-after],[data-ag-conv-drop-target],[data-ag-conv-reordered],[data-ag-conv-order-managed],[data-ag-conv-flow-container]')?.forEach?.((n)=>{n.classList?.remove?.('ag-conv-dragging');if(n.hasAttribute?.('data-ag-conv-reordered')||n.hasAttribute?.('data-ag-conv-order-managed')){if(n.style)n.style.order='';}for(const a of['data-ag-conv-dragging','data-ag-conv-drop-before','data-ag-conv-drop-after','data-ag-conv-drop-target','data-ag-conv-reordered','data-ag-conv-order-managed','data-ag-conv-flow-container'])n.removeAttribute?.(a);}));for(const k of[P,P+'Factory',PK]){T(()=>{delete W[k];});T(()=>{delete globalThis[k];});}};
const bootCfg=__BC__,th=__TH__;
const mnt=()=>{if(needDomMarkerOnReady&&!hasDomMarker()&&(isPlainHttpLocalhost||!/\\bantigravity\\b/i.test(String(D.title||''))))return{ok:false,status:'skipped-non-host'};const bx={liveCfg:null};T(()=>{const st=gP('__agPrism')?.getState?.()||gP('__agClaudeStyle')?.getState?.();if(st&&st.cfg&&typeof st.cfg==='object')bx.liveCfg=st.cfg;});if(bx.liveCfg&&(bx.liveCfg.convReorder==='off'||bx.liveCfg.convReorder===false)){clr();return{ok:true,status:'off',skippedByLiveCfg:true};}const ec=bx.liveCfg||bootCfg,ex=gP(P);if(ex&&ex.__prismCodeHash===th&&!ex.getDebugState?.()?.destroyed&&ex.getStatus?.()?.status!=='destroyed'){T(()=>ex.sync?.(ec));return{ok:true,reused:true,codeHash:th};}clr();
__RAW_BODY__;
const fa=gP(P+'Factory');let md=null;if(fa&&typeof fa.mountConvReorder==='function')md=fa.mountConvReorder({root:W,doc:D,config:ec});if(md&&typeof md==='object'){md.__prismCodeHash=th;T(()=>{W[P]=md;});T(()=>{globalThis[P]=md;});}return{ok:true,status:'mounted',codeHash:th};};
if((needDomMarkerOnReady||!D.documentElement)&&typeof D.addEventListener==='function'){let cx=0;const cp=()=>{cx=1;T(()=>D.removeEventListener?.('DOMContentLoaded',rd));T(()=>{if(W[PK]===cp)delete W[PK];});T(()=>{if(globalThis[PK]===cp)delete globalThis[PK];});};const rd=()=>{if(cx)return;cp();T(mnt);};T(()=>{gP(PK)?.();W[PK]=cp;globalThis[PK]=cp;});D.addEventListener('DOMContentLoaded',rd,{once:true});return{ok:true,status:'deferred',codeHash:th};}return mnt();}catch(err){return __ERR_BND__(err);}})()`;
        const minWrap = minifySingleSource(wTpl, { allowMemberProps: false })
          .replace(/__ERR_BND__\(([^)]+)\)/, (_, v) => `{ ok: false, status: 'error', channel: 'convReorder', error: String(${v} && ${v}.message || ${v}).slice(0, 300), stack: String(${v} && ${v}.stack || '').slice(0, 600) }`);
        const minRuntime = minWrap.replace('__RAW_BODY__', () => minBody);
        return { minRuntime, codeHash: computeHash(minRuntime) };
      },
    });
  }

  // 第三十一通道独立注入（侧边栏同组会话拖拽排序）：关态 0 B，双模无损重排，全主题通用
  function buildConvReorderExpression(config = null, opts = null) {
    let resolvedCfg = config;
    let resolvedOpts = opts;
    if (
      !resolvedOpts &&
      config &&
      typeof config === 'object' &&
      ('cachePath' in config || 'noDiskCache' in config || 'deferCacheWrite' in config) &&
      !('convReorder' in config)
    ) {
      resolvedOpts = config;
      resolvedCfg = null;
    }
    const cfg = resolvedCfg && typeof resolvedCfg === 'object' ? reconcileConfigAliases(resolvedCfg) : readConfig();
    if (!shouldEnableConvReorder(cfg)) return '';
    const { minRuntime, codeHash } = readCompiledConvReorderAssets(resolvedOpts);
    if (!minRuntime || !codeHash) return '';
    const bootCfgJson = serializeJsonForEval({ convReorder: cfg.convReorder === undefined ? 'on' : cfg.convReorder });
    const hashJson = serializeJsonForEval(codeHash);
    const tplMap = { __BC__: bootCfgJson, __TH__: hashJson };
    return tagChannelExpressionHash(minRuntime.replace(/__BC__|__TH__/g, (m) => tplMap[m]), codeHash);
  }

  const visualAccentsBuilder = createVisualAccentsBuilder({ rootDir, readConfig, bundleCache });

  return {
    shouldEnableThought,
    buildThoughtExpression,
    buildSettingsChannelExpression,
    buildMascotStageBundleExpression: (o = null) => buildMascotStageBundleExpression({ rootDir, ...(o && typeof o === 'object' ? o : {}) }),
    shouldEnableMascot,
    buildMascotChannelExpression,
    buildSuggesterExpression,
    shouldEnableProjectPartitions,
    buildProjectPartitionsExpression,
    shouldEnableConvReorder,
    buildConvReorderExpression,
    ...visualAccentsBuilder,
  };
}

module.exports = {
  createAddonChannelBuilders,
  buildMascotStageBundleExpression,
  CONV_REORDER_REMOVE_EXPRESSION,
};
