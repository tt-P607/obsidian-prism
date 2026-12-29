// Ch25（Composer Draft Persistence 输入框草稿跨重启保存）按需独立通道编译器
// 关闭态严格 0 编译 / 0 注入 / 0 常驻内存（返回 ''），支持工厂装配与独立直调双模式
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { getFileSig, computeHash, serializeJsonForEval } = require('../utils/fs-safe.cjs');
const { DEFAULT_CONFIG, reconcileConfigAliases } = require('../config/schema.cjs');
const { unwrapConfigAndOpts, buildBootConfigSlice } = require('./channel-assets.cjs');
const { resolveBundleCachePathOption } = require('../compiler/cache-validate.cjs');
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
const { CHANNEL_MAIN_FRAME_HOST_GUARD } = require('./host-guard.cjs');
const { tagChannelExpressionHash } = require('./channel-spec.cjs');

const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..', '..');
const STANDALONE_MEM_CACHE = new Map();
const MAX_STANDALONE_CACHE_ENTRIES = 32;

const CH25_FILES = Object.freeze([
  'vendor/composer-drafts/composer-drafts-dom.js',
  'vendor/composer-drafts/composer-drafts-client.js',
]);

const CH25_CONFIG_KEYS = Object.freeze([
  'composerDrafts',
  'language',
  'lang',
]);

const COMPOSER_DRAFTS_CLEANUP_SNIPPET = `
      const host = typeof window !== 'undefined' ? window : globalThis;
      try { (host.__agPrismComposerDraftsPending || globalThis.__agPrismComposerDraftsPending)?.(); } catch {}
      try { (host.__agPrismComposerDrafts || globalThis.__agPrismComposerDrafts)?.destroy?.(); } catch {}
      try { (host.__agPrismComposerDraftsBridge || globalThis.__agPrismComposerDraftsBridge)?.dispose?.(); } catch {}
      for (const suffix of ['', 'Factory', 'Dom', 'Bridge', 'Resolve', 'Pending']) {
        const key = '__agPrismComposerDrafts' + suffix;
        try { delete host[key]; } catch {}
        try { delete globalThis[key]; } catch {}
      }`;

const COMPOSER_DRAFTS_REMOVE_EXPRESSION = `(() => {${COMPOSER_DRAFTS_CLEANUP_SNIPPET}
  return { ok: true, status: 'off' };
})()`;

function shouldEnableComposerDrafts(cfg) {
  if (!cfg || typeof cfg !== 'object') return false;
  return cfg.composerDrafts === 'on' || cfg.composerDrafts === true;
}

const WRAPPED_TEMPLATE_CACHE = new Map();

// 合并 Ch25 wrapper + dom + client 统一做 mangle + 别名 + 成员属性/字符串池 LZ 压缩（0 eval / 0 解码器 overhead）
function compileCh25MergedTemplate(baseRootDir, bundleCache, opts) {
  const fileEntries = CH25_FILES
    .map((rel) => ({ rel, fullPath: path.join(baseRootDir, ...rel.split('/')) }))
    .filter((e) => fs.existsSync(e.fullPath));
  if (fileEntries.length !== CH25_FILES.length) return { minRuntime: '', codeHash: '' };
  const sig = `v3|${fileEntries.map((f) => `${f.rel}:${getFileSig(f.fullPath)}`).join('|')}`;
  const cachePath = resolveBundleCachePathOption(opts);
  const hasCache = Boolean(bundleCache && typeof bundleCache.getChannelMemCache === 'function' && typeof bundleCache.resolveChannelAssetsWithDiskCache === 'function');
  const curMem = hasCache ? bundleCache.getChannelMemCache('composerDrafts') : STANDALONE_MEM_CACHE.get(`${baseRootDir}\0${sig}`);
  if (!cachePath && curMem && curMem.sig === sig && curMem.codeHash) return curMem;

  const compileFn = () => {
    const raw = fileEntries.map((f) => fs.readFileSync(f.fullPath, 'utf8')).join(';\n');
    const codeHash = computeHash(raw);
    const wrap = getMinifiedCh25Wrapper({
      channelName: 'composerDrafts',
      globalKey: '__agPrismComposerDrafts',
      factoryKey: '__agPrismComposerDraftsFactory',
      pendingKey: '__agPrismComposerDraftsPending',
      liveCheckExpr: `(c)=>Boolean(c&&(c.composerDrafts==='on'||c.composerDrafts===!0))`,
      cleanupBody: COMPOSER_DRAFTS_CLEANUP_SNIPPET,
    });
    const full = wrap.replace('__RAW_BODY__', () => raw);
    const baseline = minifyJs(full);
    let minRuntime = baseline;
    try {
      const tokens = desugarInterpolatedTemplateTokens(mangleSafeLocals(foldStaticCssConstTokens(tokenizeJs(full))));
      const used = new Set(), prevSig = new Array(tokens.length).fill(null), nextSig = new Array(tokens.length).fill(null);
      let last = null;
      for (let i = 0; i < tokens.length; i++) {
        prevSig[i] = last;
        if (tokens[i].type !== 'ws' && tokens[i].type !== 'nl') { last = tokens[i]; used.add(tokens[i].val); }
      }
      last = null;
      for (let i = tokens.length - 1; i >= 0; i--) {
        nextSig[i] = last;
        if (tokens[i].type !== 'ws' && tokens[i].type !== 'nl') last = tokens[i];
      }
      const nA = !used.has('_N') ? '_N' : '', eA = !used.has('_E') ? '_E' : '', gA = !used.has('_G') ? '_G' : '';
      const nI = [], eI = [], gI = [];
      for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i], p = prevSig[i], nx = nextSig[i];
        if (nA && t.type === 'id' && t.val === 'null' && (!p || !'.?.{,'.includes(p.val)) && nx?.val !== ':') nI.push(i);
        else if (gA && t.type === 'id' && t.val === 'globalThis' && (!p || (p.val !== '.' && p.val !== '?.' && p.val !== 'typeof' && !['let', 'const', 'var', 'function', 'class', '{', ','].includes(p.val))) && (!nx || !':==>'.includes(nx.val))) gI.push(i);
        else if (eA && t.type === 'lit' && (t.val === "''" || t.val === '""') && nx?.val !== ':' && nx?.val !== '(' && !['import', 'from', 'get', 'set', 'async', 'case'].includes(p?.val)) eI.push(i);
      }
      if (nI.length > 2) for (const idx of nI) tokens[idx].val = nA;
      if (gI.length > 2) for (const idx of gI) tokens[idx].val = gA;
      if (eI.length > 6) for (const idx of eI) { tokens[idx].type = 'id'; tokens[idx].val = eA; }
      const occ = scanModulePoolCandidates(tokens, true), sel = [];
      for (const [strVal, rawList] of occ.entries()) {
        if (strVal === '__BC__' || strVal === '__TH__') continue;
        const list = rawList.filter((x) => x.origBytes > (x.kind === 'str' ? 2 : 4));
        const save = list.reduce((s, x) => s + x.origBytes - (x.kind === 'str' ? 2 : 4), 0);
        if (list.length && save > 3 + 0.7 * (Buffer.byteLength(strVal, 'utf8') + 1)) sel.push({ strVal, list, totalOrig: save });
      }
      if (sel.length > 0) {
        sel.sort((a, b) => b.list.length - a.list.length || b.totalOrig - a.totalOrig);
        const al = [];
        if (nI.length > 2) al.push(`${nA}=null`);
        if (gI.length > 2) al.push(`${gA}=globalThis`);
        if (eI.length > 6) al.push(`${eA}=""`);
        const packed = applyModulePoolReplacements(tokens, sel, (items, body) => {
          const sorted = [...items].sort((a, b) => (a.strVal < b.strVal ? -1 : a.strVal > b.strVal ? 1 : 0));
          const joined = sorted.map((x) => x.strVal).join('\x7f');
          return `{const[${sorted.map((x) => x.varName).join(',')}]=${packTextJsExpr(joined, 760)}.split("\\x7f")${al.length ? ',' + al.join(',') : ''};${body}}`;
        });
        if (packed && packed.includes('__BC__') && packed.includes('__TH__') && Buffer.byteLength(packed, 'utf8') + 20 < Buffer.byteLength(baseline, 'utf8')) {
          new vm.Script(packed.replace(/__BC__|__TH__/g, '0'), { filename: 'composer-drafts-bundle.js' });
          minRuntime = packed;
        }
      }
    } catch {}
    return { minRuntime, codeHash };
  };

  if (hasCache) {
    return bundleCache.resolveChannelAssetsWithDiskCache({
      channelName: 'composerDrafts', sig, fileEntries, extraTag: 'ch25-v3', opts, compileFn,
    });
  }
  const built = { sig, ...compileFn() };
  if (STANDALONE_MEM_CACHE.size >= MAX_STANDALONE_CACHE_ENTRIES) {
    STANDALONE_MEM_CACHE.delete(STANDALONE_MEM_CACHE.keys().next().value);
  }
  STANDALONE_MEM_CACHE.set(`${baseRootDir}\0${sig}`, built);
  return built;
}

function getMinifiedCh25Wrapper({ channelName, globalKey, factoryKey, pendingKey, liveCheckExpr, cleanupBody }) {
  const cacheKey = `${channelName}\0${globalKey}\0${factoryKey}\0${pendingKey}\0${liveCheckExpr}\0${cleanupBody}`;
  const cached = WRAPPED_TEMPLATE_CACHE.get(cacheKey);
  if (cached) return cached;
  const wrapperTemplate = `(()=>{try{${CHANNEL_MAIN_FRAME_HOST_GUARD}const w=typeof window!=='undefined'?window:globalThis,g=globalThis,isOn=${liveCheckExpr},clr=()=>{${cleanupBody}},gL=()=>{try{const s=(w.__agPrism||w.__agClaudeStyle||g.__agPrism||g.__agClaudeStyle)?.getState?.();return s?.cfg&&typeof s.cfg==='object'?s.cfg:null}catch{return null}},bC=__BC__,tH=__TH__,m=()=>{if(needDomMarkerOnReady&&!hasDomMarker()&&(isPlainHttpLocalhost||!/\\bantigravity\\b/i.test(String(document.title||''))))return{ok:!1,status:'skipped-non-host'};const lC=gL(),eC=lC?Object.assign({},bC,lC):bC;if(lC&&!isOn(eC)){clr();return{ok:!0,status:'off',skippedByLiveCfg:!0}}const lg=eC.language||eC.lang||'auto',sO=Object.assign({},eC,{enabled:!0,lang:lg,language:lg}),ex=w.${globalKey}||g.${globalKey};if(ex&&!ex.getDebugState?.()?.destroyed&&ex.getStatus?.()?.status!=='destroyed'&&ex.__prismCodeHash===tH){try{ex.sync?.(sO)}catch{return{ok:!1,status:'reuse-sync-failed',codeHash:tH}}try{ex.retryPendingLoad?.()}catch{}return{ok:!0,reused:!0,codeHash:tH}}clr();__RAW_BODY__;let md=w.${globalKey}||g.${globalKey};const fa=w.${factoryKey}||g.${factoryKey};if(!md&&typeof fa==='function')try{md=fa({window:w,document,config:sO})}catch{md=null}if(!md||typeof md!=='object'){clr();return{ok:!1,status:'mount-failed',codeHash:tH}}md.__prismCodeHash=tH;try{w.${globalKey}=md}catch{}try{g.${globalKey}=md}catch{}try{md.sync?.(sO)}catch{clr();return{ok:!1,status:'sync-failed',codeHash:tH}}return{ok:!0,status:'mounted',codeHash:tH}};if((needDomMarkerOnReady||!document.documentElement)&&typeof document.addEventListener==='function'){let cx=0;const cp=()=>{cx=1;try{document.removeEventListener?.('DOMContentLoaded',rd)}catch{}try{if(w.${pendingKey}===cp)delete w.${pendingKey}}catch{}try{if(g.${pendingKey}===cp)delete g.${pendingKey}}catch{}},rd=()=>{if(cx)return;cp();try{m()}catch{}};try{(w.${pendingKey}||g.${pendingKey})?.()}catch{}try{w.${pendingKey}=cp}catch{}try{g.${pendingKey}=cp}catch{}document.addEventListener('DOMContentLoaded',rd,{once:!0});return{ok:!0,status:'deferred',codeHash:tH}}return m()}catch(e){return{ok:!1,status:'error',channel:'${channelName}',error:String(e&&e.message||e).slice(0,300),stack:String(e&&e.stack||'').slice(0,600)}}})()`;
  const minWrap = minifyJs(wrapperTemplate);
  WRAPPED_TEMPLATE_CACHE.set(cacheKey, minWrap);
  return minWrap;
}

function wrapChannelRuntimeIife({
  channelName,
  globalKey,
  factoryKey,
  pendingKey,
  liveCheckExpr,
  cleanupBody,
  bootCfgJson,
  codeHash,
  hashJson,
  minRuntime,
}) {
  const minWrap = getMinifiedCh25Wrapper({
    channelName,
    globalKey,
    factoryKey,
    pendingKey,
    liveCheckExpr,
    cleanupBody,
  });
  const slots = { __BC__: bootCfgJson, __TH__: hashJson, __RAW_BODY__: minRuntime };
  return tagChannelExpressionHash(
    minWrap.replace(/__BC__|__TH__|__RAW_BODY__/g, (tok) => slots[tok]),
    codeHash
  );
}

function createComposerDraftsBuilders({ rootDir = DEFAULT_ROOT_DIR, readConfig = null, bundleCache = null } = {}) {
  const resolveCfg = (rawConfig) => {
    if (rawConfig && typeof rawConfig === 'object') {
      return reconcileConfigAliases(rawConfig);
    }
    if (typeof readConfig === 'function') {
      return reconcileConfigAliases(readConfig());
    }
    return reconcileConfigAliases(DEFAULT_CONFIG);
  };

  function shouldEnableComposerDraftsBound(config = null) {
    return shouldEnableComposerDrafts(resolveCfg(config));
  }

  function buildComposerDraftsChannelBound(config = null, opts = null) {
    const { resolvedCfg, resolvedOpts } = unwrapConfigAndOpts(config, opts, CH25_CONFIG_KEYS);
    const cfg = resolveCfg(resolvedCfg);
    if (!shouldEnableComposerDrafts(cfg)) return '';

    const { minRuntime, codeHash } = compileCh25MergedTemplate(rootDir, bundleCache, resolvedOpts);
    if (!minRuntime || !codeHash) return '';

    const lang = cfg.language || cfg.lang || 'auto';
    const bootCfg = buildBootConfigSlice(cfg, 'composerDrafts', {
      composerDrafts: cfg.composerDrafts,
      language: lang,
      lang,
    });
    const slots = { __BC__: serializeJsonForEval(bootCfg), __TH__: serializeJsonForEval(codeHash) };
    return tagChannelExpressionHash(
      minRuntime.replace(/__BC__|__TH__/g, (tok) => slots[tok]),
      codeHash
    );
  }

  function clearComposerDraftsMemCacheBound() {
    STANDALONE_MEM_CACHE.clear();
    try { bundleCache?.setChannelMemCache?.('composerDrafts', null); } catch {}
  }

  return {
    shouldEnableComposerDrafts: shouldEnableComposerDraftsBound,
    buildComposerDraftsChannel: buildComposerDraftsChannelBound,
    clearComposerDraftsMemCache: clearComposerDraftsMemCacheBound,
    COMPOSER_DRAFTS_REMOVE_EXPRESSION,
  };
}

const defaultBuilders = createComposerDraftsBuilders();

function buildComposerDraftsChannel(config = null, opts = null) {
  return defaultBuilders.buildComposerDraftsChannel(config, opts);
}

function clearComposerDraftsMemCache() {
  return defaultBuilders.clearComposerDraftsMemCache();
}

module.exports = {
  COMPOSER_DRAFTS_REMOVE_EXPRESSION,
  buildComposerDraftsChannel,
  clearComposerDraftsMemCache,
  shouldEnableComposerDrafts,
  createComposerDraftsBuilders,
};
