// Ch32 holidaySnow (Holiday Snow Enhancer) 独立按需通道构建器：关闭态或外置主题态严格 0 B / 0 编译 / 0 注入
'use strict';

const fs = require('fs');
const path = require('path');
const {
  getFileSig,
  computeHash,
  serializeJsonForEval,
} = require('../utils/fs-safe.cjs');
const { reconcileConfigAliases } = require('../config/schema.cjs');
const { minifySingleSource } = require('../compiler/js-string-pool.cjs');
const { resolveBundleCachePathOption } = require('../compiler/cache-validate.cjs');
const { CHANNEL_MAIN_FRAME_HOST_GUARD } = require('./host-guard.cjs');
const { tagChannelExpressionHash } = require('./channel-spec.cjs');

const HOLIDAY_SNOW_FILES = Object.freeze([
  'src/runtime/holiday-snow-shed-fx.js',
  'src/runtime/holiday-snow-enhancer.js',
]);

const HOLIDAY_SNOW_CLEANUP_SNIPPET = `
  try { (window.__agPrismSnowEnhancerPending || globalThis.__agPrismSnowEnhancerPending)?.(); } catch {}
  try { (window.__agPrismSnowEnhancer || globalThis.__agPrismSnowEnhancer)?.destroy?.(); } catch {}
  try { document.querySelectorAll?.('.ag-cs-snow-shed-cv')?.forEach?.((n) => n.remove?.()); } catch {}
  for (const k of ['__agPrismSnowEnhancer', '__agPrismSnowEnhancerFactory', '__agPrismSnowShedFx', '__agPrismSnowEnhancerPending']) {
    try { delete window[k]; } catch {}
    try { delete globalThis[k]; } catch {}
  }`;

const HOLIDAY_SNOW_REMOVE_EXPRESSION = `(() => {${HOLIDAY_SNOW_CLEANUP_SNIPPET}
  return { ok: true, status: 'off' };
})()`;

function createHolidaySnowBuilder({ rootDir, readConfig, bundleCache }) {
  function shouldEnableHolidaySnow(config = null) {
    const cfg = config && typeof config === 'object' ? reconcileConfigAliases(config) : readConfig();
    const isClassic = !cfg?.themeId || cfg.themeId === 'classic';
    return isClassic && cfg?.motionLevel !== 'off';
  }

  function readCompiledHolidaySnowAssets(opts = null) {
    const fileEntries = [];
    const sigParts = [];
    for (const rel of HOLIDAY_SNOW_FILES) {
      const fullPath = path.join(rootDir, ...rel.split('/'));
      if (!fs.existsSync(fullPath)) return { sig: '', minRuntime: '', codeHash: '' };
      fileEntries.push({ rel, fullPath });
      sigParts.push(`${rel}:${getFileSig(fullPath)}`);
    }
    const sig = sigParts.join('|');
    const cachePath = resolveBundleCachePathOption(opts);
    const curMem = bundleCache.getChannelMemCache('holidaySnow');
    if (!cachePath && curMem && curMem.sig === sig && curMem.codeHash) return curMem;
    return bundleCache.resolveChannelAssetsWithDiskCache({
      channelName: 'holidaySnow',
      sig,
      fileEntries,
      opts,
      compileFn: () => {
        const rawCombined = fileEntries.map((e) => fs.readFileSync(e.fullPath, 'utf8')).join('\n');
        const minBody = minifySingleSource(rawCombined, { allowMemberProps: true });
        const wTpl = `(() => {try{${CHANNEL_MAIN_FRAME_HOST_GUARD}
const D=document,W=window,G=globalThis,T=(f)=>{try{return f();}catch{}},F='__agPrismSnowEnhancerFactory',S='__agPrismSnowShedFx',I='__agPrismSnowEnhancer',PK='__agPrismSnowEnhancerPending';
const clr=()=>{T(()=>((W[PK]||G[PK])?.()));T(()=>((W[I]||G[I])?.destroy?.()));T(()=>D.querySelectorAll?.('.ag-cs-snow-shed-cv')?.forEach?.((n)=>n.remove?.()));for(const k of[I,F,S,PK]){T(()=>{delete W[k];});T(()=>{delete G[k];});}};
const bootCfg=__BC__,th=__TH__;
const mnt=()=>{if(needDomMarkerOnReady&&!hasDomMarker()&&(isPlainHttpLocalhost||!/\\bantigravity\\b/i.test(String(D.title||''))))return{ok:false,status:'skipped-non-host'};const bx={liveCfg:null};T(()=>{const st=(W.__agPrism||G.__agPrism||W.__agClaudeStyle)?.getState?.();if(st&&st.cfg&&typeof st.cfg==='object')bx.liveCfg=st.cfg;});const lc=bx.liveCfg||bootCfg,tid=(lc&&lc.themeId)||D.documentElement?.getAttribute?.('data-ag-theme-id')||'classic';if((tid&&tid!=='classic')||lc?.motionLevel==='off'||D.documentElement?.getAttribute?.('data-ag-prism')==='off'){clr();return{ok:true,status:'off',skippedByLiveCfg:true};}const ex=W[F]||G[F];if(ex&&ex.__prismCodeHash===th){T(()=>W.__agPrismSyncSnowEnh?.());return{ok:true,reused:true,codeHash:th};}clr();
__RAW_BODY__;
const fa=G[F]||W[F];if(fa&&typeof fa==='object'){fa.__prismCodeHash=th;T(()=>{W[F]=fa;});T(()=>{G[F]=fa;});}T(()=>W.__agPrismSyncSnowEnh?.());return{ok:true,status:'mounted',codeHash:th};};
if((needDomMarkerOnReady||!D.documentElement)&&typeof D.addEventListener==='function'){let cx=0;const cp=()=>{cx=1;T(()=>D.removeEventListener?.('DOMContentLoaded',rd));T(()=>{if(W[PK]===cp)delete W[PK];});T(()=>{if(G[PK]===cp)delete G[PK];});};const rd=()=>{if(cx)return;cp();T(mnt);};T(()=>((W[PK]||G[PK])?.()));W[PK]=cp;G[PK]=cp;D.addEventListener('DOMContentLoaded',rd,{once:true});return{ok:true,status:'deferred',codeHash:th};}return mnt();}catch(err){return __ERR_BND__(err);}})()`;
        const minWrap = minifySingleSource(wTpl, { allowMemberProps: false })
          .replace(/__ERR_BND__\(([^)]+)\)/, (_, v) => `{ ok: false, status: 'error', channel: 'holidaySnow', error: String(${v} && ${v}.message || ${v}).slice(0, 300), stack: String(${v} && ${v}.stack || '').slice(0, 600) }`);
        const minRuntime = minWrap.replace('__RAW_BODY__', () => minBody);
        return { minRuntime, codeHash: computeHash(minRuntime) };
      },
    });
  }

  function buildHolidaySnowExpression(config = null, opts = null) {
    let resolvedCfg = config;
    let resolvedOpts = opts;
    if (
      !resolvedOpts &&
      config &&
      typeof config === 'object' &&
      ('cachePath' in config || 'noDiskCache' in config || 'deferCacheWrite' in config) &&
      !('themeId' in config) &&
      !('motionLevel' in config)
    ) {
      resolvedOpts = config;
      resolvedCfg = null;
    }
    const cfg = resolvedCfg && typeof resolvedCfg === 'object' ? reconcileConfigAliases(resolvedCfg) : readConfig();
    if (!shouldEnableHolidaySnow(cfg)) return '';
    const { minRuntime, codeHash } = readCompiledHolidaySnowAssets(resolvedOpts);
    if (!minRuntime || !codeHash) return '';
    const bootCfgJson = serializeJsonForEval({
      themeId: cfg.themeId || 'classic',
      motionLevel: cfg.motionLevel || 'ultra',
    });
    const hashJson = serializeJsonForEval(codeHash);
    const tplMap = { __BC__: bootCfgJson, __TH__: hashJson };
    return tagChannelExpressionHash(minRuntime.replace(/__BC__|__TH__/g, (m) => tplMap[m]), codeHash);
  }

  return {
    shouldEnableHolidaySnow,
    buildHolidaySnowExpression,
  };
}

module.exports = {
  createHolidaySnowBuilder,
  HOLIDAY_SNOW_REMOVE_EXPRESSION,
};
