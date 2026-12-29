// 第十三通道（Ch13 Telemetry 遥测状态栏与实体试管）按需独立构建器：纯静态合法压缩 + 数据池 Deflate/Base91 无损打包
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {
  getFileSig,
  computeHash,
  serializeJsonForEval,
} = require('../utils/fs-safe.cjs');
const { reconcileConfigAliases } = require('../config/schema.cjs');
const { resolveBundleCachePathOption } = require('../compiler/cache-validate.cjs');
const { tokenizeJs } = require('../compiler/js-tokenizer.cjs');
const { mangleSafeLocals } = require('../compiler/js-mangler.cjs');
const { minifyEmbeddedCssTemplate, serializeTokens, decodeSimpleJsString } = require('../compiler/js-serializer.cjs');
const {
  minifyEmbeddedGlslTemplates,
  desugarInterpolatedTemplateTokens,
  foldStaticCssConstTokens,
} = require('../compiler/part-preprocess.cjs');
const {
  minifyJs,
  minifySingleSource,
  scanModulePoolCandidates,
  applyModulePoolReplacements,
} = require('../compiler/js-string-pool.cjs');
const { packDeflateBase91Expr } = require('../compiler/pack-deflate-b91.cjs');
const { CHANNEL_MAIN_FRAME_HOST_GUARD } = require('./host-guard.cjs');
const { tagChannelExpressionHash } = require('./channel-spec.cjs');
const {
  buildExternalPulseShadowCleanupSnippet,
  buildHiddenExternalRestoreSnippet,
} = require('./external-telemetry-restore.cjs');
const { optimizePackedTelemetryCode } = require('./telemetry-post-opt.cjs');

const TELEMETRY_FILES = Object.freeze([
  'vial-core.js',
  'vendor/pulse-dashboard/capsule-skin.js',
  'vendor/pulse-dashboard/telemetry-popover-layout.js',
  'vendor/pulse-dashboard/telemetry-speed-card.js',
  'vendor/pulse-dashboard/side-question-cid.js',
  'vendor/pulse-dashboard/telemetry-shared-state.js',
  'vendor/pulse-dashboard/pulse-vial-runtime.js',
  'pulse-vial-bridge.js',
  'vendor/pulse-dashboard/inline-fallback.js',
]);

const TELEMETRY_CFG_KEYS = Object.freeze([
  'telemetryModule',
  'telemetryQuotaMode',
  'telemetryMetrics',
  'telemetrySpeedCard',
  'telemetryCardOrder',
  'telemetryVialMode',
  'language',
  'lang',
]);

const TELEMETRY_WRAPPER_TPL =
  "((bC,tH)=>{try{return(__RT__)(bC,tH)}catch(e){return{ok:!1,status:'error',channel:'telemetry',error:String(e&&e.message||e).slice(0,300),stack:String(e&&e.stack||'').slice(0,600)}}})(__BC__,__TH__)";

function unwrapConfigAndOpts(config, opts, cfgKeys) {
  let resolvedCfg = config;
  let resolvedOpts = opts;
  if (
    !resolvedOpts &&
    config &&
    typeof config === 'object' &&
    ('cachePath' in config || 'noDiskCache' in config || 'deferCacheWrite' in config) &&
    !cfgKeys.some((k) => k in config)
  ) {
    resolvedOpts = config;
    resolvedCfg = null;
  }
  return { resolvedCfg, resolvedOpts };
}

// 纯数据静态压缩：复用共享 L1 packDeflateBase91Expr，优先调用 Ch1 __agB91 并对比 LZSS 择优
function packDataPoolExpr(text) {
  return packDeflateBase91Expr(text, { lzThreshold: 760, sharedGlobal: true, vmTimeoutMs: 6000 });
}

function stripNamedFunction(src, name, replacement) {
  const re = new RegExp(`function\\s+${name}\\s*\\([^)]*\\)\\s*\\{`);
  const m = re.exec(src);
  if (!m) return src;
  let i = m.index + m[0].length - 1;
  let depth = 0;
  let quote = '';
  for (; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return src.slice(0, m.index) + replacement + src.slice(i + 1);
      }
    }
  }
  return src;
}

function rewriteLexicalAliases(src, aliasMap) {
  if (!aliasMap || !aliasMap.size) return src;
  const tokens = tokenizeJs(src);
  const prev = new Array(tokens.length).fill(null);
  const next = new Array(tokens.length).fill(null);
  let last = null;
  for (let i = 0; i < tokens.length; i++) {
    prev[i] = last;
    if (tokens[i].type !== 'ws' && tokens[i].type !== 'nl') last = tokens[i];
  }
  last = null;
  for (let i = tokens.length - 1; i >= 0; i--) {
    next[i] = last;
    if (tokens[i].type !== 'ws' && tokens[i].type !== 'nl') last = tokens[i];
  }
  // Track '(' vs '{' context so shorthand expansion only fires inside object literals
  const stack = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'ws' || t.type === 'nl') continue;
    const p = prev[i];
    const nx = next[i];
    if (t.val === '(' || t.val === '[') { stack.push(t.val); continue; }
    if (t.val === '{') {
      const isObj = !!(p && (p.val === '(' || p.val === '[' || p.val === ',' || p.val === '=' || p.val === ':' || p.val === '?' || p.val === 'return' || p.val === '&&' || p.val === '||' || p.val === '??' || p.val === '...'));
      stack.push(isObj ? 'obj' : 'blk');
      continue;
    }
    if (t.val === ')' || t.val === ']' || t.val === '}') { stack.pop(); continue; }
    if (t.type !== 'id' || !aliasMap.has(t.val)) continue;
    if (p && (p.val === '.' || p.val === '?.')) continue;
    const inObj = stack[stack.length - 1] === 'obj';
    if (inObj && nx && nx.val === ':' && p && (p.val === '{' || p.val === ',')) continue;
    const target = aliasMap.get(t.val);
    if (inObj && p && (p.val === '{' || p.val === ',') && nx && (nx.val === ',' || nx.val === '}')) {
      t.val = `${t.val}:${target}`;
    } else if (inObj && p && p.val === '...' && nx && (nx.val === ',' || nx.val === '}')) {
      t.val = target;
    } else {
      t.val = target;
    }
  }
  return serializeTokens(tokens);
}

// Extract positional tuple & object destructuring mappings targeting telemetry-shared-state.js
function buildSharedStateAliasMap(src, tupleMatchRe, objMatchRe, uNames, exportMap) {
  const map = new Map();
  let out = src;
  if (tupleMatchRe && uNames.length) {
    out = out.replace(tupleMatchRe, (_, body) => {
      body.split(',').forEach((raw, idx) => {
        const name = raw.trim();
        const target = uNames[idx];
        if (name && target && name !== target) map.set(name, target);
      });
      return '';
    });
  }
  if (objMatchRe) {
    out = out.replace(objMatchRe, (_, body) => {
      body.split(',').forEach((raw) => {
        const part = raw.trim();
        if (!part) return;
        const [k, v] = part.split(':').map((x) => x.trim());
        const local = v || k;
        const target = exportMap[k] || k;
        if (local && target && local !== target) map.set(local, target);
      });
      return '';
    });
  }
  return { src: out, map };
}

let _cachedTssMeta = null;
function getTssMeta(rootDir) {
  const fullPath = path.join(rootDir, 'vendor', 'pulse-dashboard', 'telemetry-shared-state.js');
  const sig = getFileSig(fullPath);
  if (_cachedTssMeta && _cachedTssMeta.sig === sig) return _cachedTssMeta;
  const raw = fs.readFileSync(fullPath, 'utf8');
  const uMatch = /const\s+_u\s*=\s*\[([^\]]+)\];/.exec(raw);
  const uNames = uMatch ? uMatch[1].split(',').map((s) => s.trim()).filter(Boolean) : [];
  const rMatch = /return\s*\{\s*_u\s*,([\s\S]*?)\};/.exec(raw);
  const exportMap = {};
  if (rMatch) {
    rMatch[1].split(',').forEach((rawPart) => {
      const p = rawPart.trim();
      if (!p) return;
      const [k, v] = p.split(':').map((x) => x.trim());
      if (k) exportMap[k] = v || k;
    });
  }
  _cachedTssMeta = { sig, uNames, exportMap };
  return _cachedTssMeta;
}

// 编译期将各模块静态 CSS/i18n 表展开为纯字面量（便于跨模块统一字符串池与 Deflate 高倍率压缩）
function preprocessTelemetryEntry(rel, rawSrc, tssMeta) {
  let src = minifyEmbeddedCssTemplate(minifyEmbeddedGlslTemplates(rawSrc));

  if (rel === 'vendor/pulse-dashboard/capsule-skin.js') {
    src = src.replace(/const (WD|DIAG)\s*=[\s\S]*?const WCAP\s*=[^;]+;\s*\n/, (m) => {
      try {
        const ctx = {};
        vm.runInNewContext(`${m};globalThis.__W=wpCss;globalThis.__C=CAP;globalThis.__WC=WCAP;`, ctx, { timeout: 2500 });
        if (typeof ctx.__W === 'string' && typeof ctx.__C === 'string' && typeof ctx.__WC === 'string') {
          return `const wpCss=${serializeJsonForEval(ctx.__W)},CAP=${serializeJsonForEval(ctx.__C)},WCAP=${serializeJsonForEval(ctx.__WC)};\n`;
        }
      } catch {}
      return m;
    });
    src = src.replace(/const (TIER_CSS|SHADOW_BASE_CSS)\s*=\s*\[([\s\S]*?)\]\.join\(''\);/g, (m, name, body) => {
      try {
        const joined = vm.runInNewContext(`[${body}].join('')`, {}, { timeout: 2500 });
        return typeof joined === 'string' ? `const ${name}=${serializeJsonForEval(joined)};` : m;
      } catch { return m; }
    });
    src = src.replace(/const FB_ROWS\s*=\s*\{([\s\S]*?)\};/, (m, body) => {
      try {
        const obj = vm.runInNewContext(`({${body}})`, {}, { timeout: 2500 });
        const rows = Object.entries(obj).map(([k, v]) => `${k}=${v}`);
        if (rows.length && rows.every((r) => !r.includes('\n'))) {
          return `const FB_ROWS=Object.fromEntries(${serializeJsonForEval(rows.join('\n'))}.split("\\n").map(r=>{const i=r.indexOf("=");return[r.slice(0,i),r.slice(i+1)]}));`;
        }
      } catch {}
      return m;
    });
  } else if (rel === 'vendor/pulse-dashboard/inline-fallback.js') {
    src = src.replace(/try\s*\{\s*root\.__agPrismTelemetry\?\.destroy\?\.\(\);\s*\}\s*catch\s*\{\}\s*if\s*\([^)]+\)\s*\{\s*try\s*\{\s*window\.__agPrismTelemetry\?\.destroy\?\.\(\);\s*\}\s*catch\s*\{\}\s*\}/, '');
    src = src.replace(/\/\*@st-fb-s\*\/[\s\S]*?\/\*@st-fb-e\*\//g, '');
    src = src
      .replace(/const\s+IGN_FB_EXT\s*=[^;]+;\s*void\s+IGN_FB_EXT;\s*/, '')
      .replace(/const\s+depOf\s*=[^;]+;/, 'const depOf=(w,k,fb,own)=>(own&&w&&Object.hasOwn(w,k)?w[k]:w?.[k]||globalRoot[k]||fb||null);')
      .replace(/const\s+defWin\s*=\s*\(\)\s*=>[^;]+;/, 'const defWin=()=>globalRoot;')
      .replace(/const\s+ST\s*=\s*depOf\([^)]+\)\s*;/, 'const ST=globalRoot.__agPrismTelemetryState;')
      .replace(/\bST\.subMo\b/g, 'subMo');
    if (tssMeta) {
      const r = buildSharedStateAliasMap(
        src,
        /const\s+\[([^\]]+)\]\s*=\s*ST\._u;\s*/,
        /const\s+\{([^}]+)\}\s*=\s*ST;\s*/,
        tssMeta.uNames,
        tssMeta.exportMap
      );
      src = rewriteLexicalAliases(r.src, r.map);
    }
  } else if (rel === 'vendor/pulse-dashboard/telemetry-shared-state.js') {
    return '__PRISM_TSS__';
  } else if (rel === 'vendor/pulse-dashboard/pulse-vial-runtime.js') {
    src = src
      .replace(
        /\(function\s*\(\s*r\s*,\s*f\s*\)\s*\{[\s\S]*?\}\)\(typeof globalThis[^,]+,/,
        '(function(r,f){r.__agCsPulseVialRuntime=f(r,r.__agPrismTelemetryState)})(globalThis,'
      )
      .replace(/const\s+S\s*=\s*ST\s*\|\|[^;]+;/, 'const S=G.__agPrismTelemetryState;')
      .replace(/\|\|\s*BN\.K0/, '')
      .replace(/,\s*\[c6,\s*ap,\s*setA,\s*tx,\s*s6,\s*fK\]\]\);/, ']);');
    if (tssMeta) {
      Object.entries(tssMeta.exportMap).forEach(([k, v]) => {
        src = src.replace(new RegExp(`\\bS\\.${k}\\b`, 'g'), v);
      });
      const r = buildSharedStateAliasMap(
        src,
        /const\s+\[([^\]]+)\]\s*=\s*S\._u;\s*/,
        null,
        tssMeta.uNames,
        tssMeta.exportMap
      );
      src = rewriteLexicalAliases(r.src, r.map);
    }
  } else if (rel === 'pulse-vial-bridge.js') {
    const iN = src.indexOf('let N=null');
    const iCut = src.indexOf(',PV=');
    const iL0 = src.indexOf(',L0=Z(');
    if (iN >= 0 && iCut > iN && iL0 > iCut) {
      try {
        const ctx = { G: {} };
        vm.runInNewContext(`${src.slice(iN, iL0)};globalThis.__C=CSS;globalThis.__U=U0;`, ctx, { timeout: 2500 });
        if (typeof ctx.__C === 'string' && typeof ctx.__U === 'string') {
          src = `${src.slice(0, iCut)},CSS=${serializeJsonForEval(ctx.__C)},U0=${serializeJsonForEval(ctx.__U)}${src.slice(iL0)}`;
        }
      } catch {}
    }
    src = stripNamedFunction(src, 'mountStandaloneFallback', '');
    src = src.replace(/return mountStandaloneFallback\(opts\);/, 'return null;');
    src = src.replace(/,L0=Z\('([^']+)'\.replace\([^)]+\)\.replace\([^)]+\)\)\.map\(r=>\{let p='';return r\.split\(','\)\.map\(c=>\(p=c\|\|p\)\)\}\)/, (m) => {
      try {
        const val = vm.runInNewContext(`const Z=s=>s.split('|'),CP='/compact';(${m.slice(4)})`, {}, { timeout: 2000 });
        if (Array.isArray(val)) return `,L0=${serializeJsonForEval(val.map((r) => r.join('\t')).join('\n'))}.split("\\n").map(r=>r.split("\\t"))`;
      } catch {}
      return m;
    });
    src = src.replace(/,LP0=Z\('([^']+)'\)\.map\(r=>\{let p='';return r\.split\(','\)\.map\(c=>\(p=c\|\|p\)\)\}\)/, (m) => {
      try {
        const val = vm.runInNewContext(`const Z=s=>s.split('|');(${m.slice(5)})`, {}, { timeout: 2000 });
        if (Array.isArray(val)) return `,LP0=${serializeJsonForEval(val.map((r) => r.join('\t')).join('\n'))}.split("\\n").map(r=>r.split("\\t"))`;
      } catch {}
      return m;
    });
    // Reuse shared Ch13 constants/helpers inside pulse-vial-bridge & strip dead destructuring aliases (0 eval)
    const iPvbLet = src.indexOf('let N=null');
    const iPvbCss = src.indexOf(',CSS=');
    if (iPvbLet >= 0 && iPvbCss > iPvbLet) {
      src = `${src.slice(0, iPvbLet)}const N=null,Z=s=>s.split('|'),T1='true',GM='gemini',C5='claude',ST='style',j='pv-',D='data-',HD='hidden',CL='click',WW='weekly',SK='agCs.pulseVialMode.v1',A1='aria-',A2=A1+'pressed',DW='data-warn',P='data-ag-pulse-'${src.slice(iPvbCss)}`;
      src = src
        .replace(/,\s*M\s*=\s*Math,[\s\S]*?cp\s*=\s*\(v,\s*a,\s*b\)\s*=>\s*x0\(a,\s*n0\(b,\s*v\)\),/, ',x0=mx,n0=mn,r0=rd,a0=ab,fn=fN,f0=fx,F=nw,')
        .replace(/,ML=MK\+'Last'/, '')
        .replace(/\[W,\s*sk,\s*st,\s*qS,\s*qT,\s*qP,\s*qB,\s*qR,\s*tk,\s*qK,\s*setK,\s*gs,\s*tu,\s*sN,\s*fb,\s*T,\s*TP,\s*mBtn,\s*mEl,\s*mDiv,\s*mSp,\s*ev,\s*u\]\s*=\s*a,\s*\[clr,\s*ap,\s*sA0,\s*tx,\s*stp,\s*fK\]\s*=\s*u;/, '[W,sk,st,qS,qT,qP,qB,qR,tk,qK,setK,gs,tu,sN,fb,T,TP,mBtn,mEl,mDiv,mSp,ev]=a,clr=c6,sA0=setA,stp=s6;');
    }
    src = src
      .replace(/cR\s*=\s*\(u,\s*x,\s*p,\s*rt\s*=\s*G\.__agPrismTelemetryState\s*\|\|\s*RT0\)\s*=>\s*rt\?\.computeLayerRatios\?\.\(u,\s*x,\s*p\)\s*\|\|\s*\[0,\s*0,\s*0\],/, 'cR=layers,')
      .replace(/const\s+BUNDLE\s*=\s*\{\s*K0,\s*/, 'const BUNDLE={')
      .replace(/const M1 = \(opts = \{\}\) => \{[\s\S]*?return null;\s*\};/, 'const M1=(opts={})=>RT0.createBridge(opts,BUNDLE);')
      .replace(/\(function\s*\(\s*r\s*,\s*f\s*\)\s*\{[\s\S]*?\}\)\(globalThis,/, '(function(r,f){r.__agCsPulseVialBridge=f(r,r.__agPrismCapsuleSkin,r.__agCsSideQuestionCid,r.__agCsTelemetrySpeedCard,r.__agCsPulseVialRuntime)})(globalThis,');
  }

  src = src
    .replace(/(?:^|[;\n])\s*(['"])use strict\1\s*;?/g, '')
    .replace(/'use strict';|"use strict";/g, '')
    .replace(/\bif\s*\(\s*typeof\s+window\s*(?:<|!==)\s*['"]u(?:ndefined)?['"]\s*&&\s*window\s*&&\s*window\s*!==\s*(?:r|R|root)\s*\)\s*window\.__ag[A-Za-z0-9_]+\s*=\s*[A-Za-z0-9_]+\s*;?/g, '')
    .replace(/\bif\s*\(\s*typeof\s+module\s*={2,3}\s*['"]object['"]\s*(?:&&\s*module\s*)?&&\s*module\.exports\s*\)\s*\{\s*module\.exports\s*=\s*[^}]+\}\s*else\s*\{/g, '{')
    .replace(/\bif\s*\(\s*typeof\s+module\s*={2,3}\s*['"]object['"]\s*(?:&&\s*module\s*)?&&\s*module\.exports\s*\)\s*module\.exports\s*=\s*[^;]+;\s*else\b/g, '')
    .replace(/\bif\s*\(\s*typeof\s+module\s*={2,3}\s*['"]object['"]\s*(?:&&\s*module\s*)?&&\s*module\.exports\s*\)\s*module\.exports\s*=\s*[^;}\n]+;?(?!\s*else\b)/g, '')
    .replace(/if\s*\(\s*typeof\s+module\s*===\s*['"]object['"]\s*&&\s*module\.exports\s*\)\s*module\.exports\s*=\s*A\s*;?/g, '')
    .replace(/typeof\s+globalThis\s*(?:!==|<)\s*['"]u(?:ndefined)?['"]\s*\?\s*globalThis\s*:\s*\(\s*typeof\s+window\s*(?:!==|<)\s*['"]u(?:ndefined)?['"]\s*\?\s*window\s*:\s*(?:this|null|\{\})\s*\)/g, 'globalThis')
    .replace(/typeof\s+globalThis\s*(?:!==|<)\s*['"]u(?:ndefined)?['"]\s*\?\s*globalThis\s*:\s*typeof\s+window\s*(?:!==|<)\s*['"]u(?:ndefined)?['"]\s*\?\s*window\s*:\s*(?:this|null|\{\})/g, 'globalThis')
    .replace(/typeof\s+globalThis\s*(?:!==|<)\s*['"]u(?:ndefined)?['"]\s*\?\s*globalThis\s*:\s*window\b/g, 'globalThis');

  return minifyJs(src);
}

// 单层合并 + 宿卫/挂载器统一入池 + 静态纯数据/成员属性池 Deflate/Base91 打包（0 eval, 0 new Function）
function compileMergedTelemetryPayload(entries, rootDir) {
  const tssMeta = getTssMeta(rootDir);
  const bodies = entries.map((e) => preprocessTelemetryEntry(e.rel, fs.readFileSync(e.fullPath, 'utf8'), tssMeta)).filter(Boolean);
  if (!bodies.length) return '';
  // Share telemetry-shared-state lexical helpers directly across pulse-vial-runtime & inline-fallback in Ch13 (0 eval, 0 new Function)
  const stIdx = entries.findIndex((e) => e.rel === 'vendor/pulse-dashboard/telemetry-shared-state.js');
  let combinedInner = bodies.join(';');
  if (stIdx >= 0 && bodies[stIdx] === '__PRISM_TSS__') {
    const rawSt = fs.readFileSync(entries[stIdx].fullPath, 'utf8');
    const iFn = rawSt.indexOf('function (G, scD) {');
    const iU = rawSt.lastIndexOf('const _u =');
    const iRet = rawSt.lastIndexOf('return { _u,');
    if (iFn >= 0 && iU > iFn && iRet > iU) {
      const stripRaw = (s) => s.replace(/'use strict';|"use strict";/g, '').trim();
      let innerSt = stripRaw(rawSt.slice(iFn + 'function (G, scD) {'.length, iU));
      // In Ch13, inline-fallback.js always mounts __agPrismMetricsBridge during sync(); drop unreachable standalone w[CK] fallback inside reqBr (0 eval)
      innerSt = innerSt.replace(
        /const reqBr = \(w, cid, inc, tMs\) => \{[\s\S]*?\n  \};/,
        'const reqBr=(w,cid,inc,tMs)=>{const br=w?.__agPrismMetricsBridge;return iF(br?.getMetrics)?rTimeout(cT(()=>br.getMetrics({conversationId:cid,force:!1,includeConversations:inc,...(cid?{}:{selectLatest:!1})})),tMs):Promise.resolve(0)};'
      );
      // In Ch13, inline-fallback.js always clears wallpaper cache via subEnv on 'ag-prism-wp-vars-updated'; keep single invalidation point
      innerSt = innerSt.replace(/w\.__agPrismCapsuleSkin\?\.invalidateWpCache\?\.\(d\)/, 'G.__agPrismCapsuleSkin?.invalidateWpCache?.(d)');
      const before = bodies.slice(0, stIdx).join(';');
      const after = bodies.slice(stIdx + 1).join(';');
      // Minimal external surface for Ch13 (full exports remain on standalone telemetry-shared-state.js)
      const ch13Ret = '{HOST_ATTRS:HATTRS,getBag,resolveHostCidStable:resCid,resetBag}';
      combinedInner = `${before};(()=>{const G=globalThis,scD=G.__agCsTelemetrySpeedCard;${innerSt};G.__agPrismTelemetryState=${ch13Ret};${after}})()`;
    }
  }
  // Pool repeated internal __ag* global property accesses via local key aliases (100% dynamic lookup, 0 eval)
  const agKeys = [
    '__agCsTelemetrySpeedCard', '__agPrismCapsuleSkin', '__agCsSideQuestionCid',
    '__agPrismTelemetryState', '__agCsPulseVialRuntime', '__agPrismMetricsBridge',
    '__agPrismMetricsResolve', '__agPrismTelemetry', '__agPulseInlineInstalled',
    '__agPrismDock', '__agVialCore', '__agDomBus', '__agPrismDomBus',
    '__agPrismMetricsLast', '__agPrismMetricsInflight', '__agPrismMetricsCall',
    '__agCsPulseCardLayout', '__agCsPulseVialBridge', '__agCsPulseBridgeInst',
    '__agPulseExternalBridge', '__agPrismTelemetryStateBag', '__agPrismSetting',
    '__agPrismWriteEpoch', '__agPrismReducedMotion', '__agPrismStoreRef',
    '__agPrismSqStoreRef', '__agCsUsageCore', '__agCsI18nCore', 'agPulseHost',
    '__prismFallback', '__prismOwned', '__agPulseRuntimeOwner', '__agPulseDispose',
    '__agPrism', '__agClaudeStyle', '__agPrismRemoteAuthority',
  ];
  const agDecls = [];
  agKeys.forEach((k, i) => {
    const re = new RegExp(`(\\.|\\?\\.)\\b${k}\\b(?!\\s*[:=]\\s*\\{|\\s*:)`, 'g');
    const hits = combinedInner.match(re);
    if (hits && hits.length >= 2) {
      const v = `__gk${i}`;
      agDecls.push(`${v}='${k}'`);
      combinedInner = combinedInner.replace(re, (_, dot) => (dot === '?.' ? `?.[${v}]` : `[${v}]`));
    }
  });
  // Hoist repeated regex literals to outer const aliases (pure static dedup, 0 eval)
    const rxList = [
    ['/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i', '__rx0'],
    ['/\\bagy-composer-footer\\b/', '__rx1'],
    ['/^model_placeholder_/i', '__rx2'],
    ['/claude|anthropic/i', '__rx3'],
    ['/(\\d+(?:\\.\\d+)?)\\s*%/', '__rx4'],
    ['/^draft$/i', '__rx5'],
    ['/\\/c\\/[0-9a-f-]{8,}/i', '__rx6'],
    ['/side[_-]?question__([0-9a-f-]{36})/i', '__rx7'],
    ['/^(?:ssh|remote|wsl|dev-container):/i', '__rx8'],
    ['/\\b(?:flex|inline-flex|agy-composer-footer)\\b/', '__rx9'],
    ['/\\bantigravity\\b/i', '__rx10'],
  ];
  for (const [pat, name] of rxList) {
    const parts = combinedInner.split(pat);
    if (parts.length >= 3) {
      agDecls.push(`${name}=${pat}`);
      combinedInner = parts.join(name);
    }
  }
  if (agDecls.length) combinedInner = `const ${agDecls.join(',')};${combinedInner}`;
  // Drop redundant 'const Q_CL = ...' regex copy / unused fallback labels inside Ch13
  combinedInner = combinedInner
    .replace(/if\(typeof module={2,3}['"]object['"]&&module\.exports\)module\.exports=[^;}]+;?/g, '')
    .replace(/\(function\(R,F\)\{const A=F\(R\);if\(R\)R\.(__ag[A-Za-z0-9_]+)=A\s*;?\}\)\(globalThis,/g, '(function(R,F){R.$1=F(R)})(globalThis,')
    .replace(/if\(typeof window(?:<|!==)['"]u(?:ndefined)?['"]\)window\.__agPrismTelemetry=api;?/g, '');
  // 仅对惰性挂载体执行全局别名提升，防止 SAFE_ALIAS_GLOBALS（如 clearTimeout/setTimeout）越过轻量守卫提前求值
  const mangledBodies = serializeTokens(mangleSafeLocals(foldStaticCssConstTokens(tokenizeJs(`(()=>{${combinedInner}})()`))));
  const cleanupDomSnippet =
    buildExternalPulseShadowCleanupSnippet({ docRef: 'doc', queryAllFn: 'queryAll', includePrismHostAttrs: false, fallbackSelector: '[data-ag-prism-fallback="1"]', wrapTry: false }) +
    buildHiddenExternalRestoreSnippet({ docRef: 'doc', queryAllFn: 'queryAll', hiddenPropsVar: 'hiddenProps', camelFallback: false, wrapTry: false });
  const rawShell = `'use strict';const winRef=typeof window!=='undefined'?window:null,docRef=typeof document!=='undefined'?document:null;${CHANNEL_MAIN_FRAME_HOST_GUARD}
const globalRoot=globalThis,win=winRef||globalRoot,doc=docRef||document,globalKeys='__agPrismTelemetry __agVialCore __agPrismCapsuleSkin __agCsPulseCardLayout __agCsTelemetrySpeedCard __agCsPulseVialBridge __agCsPulseBridgeInst __agCsSideQuestionCid __agPrismSqStoreRef __agPrismTelemetryState __agPrismTelemetryStateBag __agCsPulseVialRuntime'.split(' '),hiddenProps='display position left top width height opacity pointer-events visibility overflow'.split(' '),getPrismApi=()=>win.__agPrism||win.__agClaudeStyle,queryAll=(node,sel)=>node?.querySelectorAll?.(sel)||[],getGlobal=idx=>win[globalKeys[idx]]||globalRoot[globalKeys[idx]];
const saveGlobal=(key,val)=>{if(val)try{win[key]=globalRoot[key]=val}catch{}};
const cleanupTelemetry=()=>{try{getPrismApi()?.detachTelemetry?.()}catch{}for(const idx of[6,0])try{getGlobal(idx)?.destroy?.()}catch{}try{${cleanupDomSnippet}}catch{}for(const key of globalKeys)try{delete win[key];delete globalRoot[key]}catch{}};
const mountTelemetry=()=>{if(needDomMarkerOnReady&&!hasDomMarker()&&(isPlainHttpLocalhost||!/\\bantigravity\\b/i.test(''+(doc.title||''))))return{ok:!1,status:'skipped-non-host'};let liveCfg=null;try{const s=getPrismApi()?.getState?.();s?.cfg&&typeof s.cfg==='object'&&(liveCfg=s.cfg)}catch{}const tm=liveCfg?.telemetryModule;if(tm==='off'||tm===!1)return cleanupTelemetry(),{ok:!0,status:'off',skippedByLiveCfg:!0};const ec=liveCfg||bC,ex=getGlobal(0);if(ex&&ex.__prismCodeHash===tH&&[1,2,5,7,9,11].every(getGlobal)){try{ex.sync?.(ec)}catch{}try{getPrismApi()?.syncTelemetry?.()}catch{}return{ok:!0,reused:!0,codeHash:tH}}cleanupTelemetry();globalThis.__PRISM_TEL_BODY__;const mt=getGlobal(0);mt&&typeof mt==='object'&&((mt.__prismCodeHash=tH),saveGlobal(globalKeys[0],mt));for(const i of[1,2,3,4,5,7,9,11])saveGlobal(globalKeys[i],getGlobal(i));try{mt?.sync?.(ec)}catch{}try{const p=getPrismApi();p?.syncTelemetry?.();p?.syncAbsorbed?.()}catch{}return{ok:!0,status:'mounted',codeHash:tH}};
if((needDomMarkerOnReady||!doc.documentElement)&&doc.addEventListener)return doc.addEventListener('DOMContentLoaded',()=>{try{mountTelemetry()}catch{}},{once:!0}),{ok:!0,status:'deferred',codeHash:tH};return mountTelemetry()`;
  const mangledShell = serializeTokens(mangleSafeLocals(tokenizeJs(`((bC,tH)=>{${rawShell}})`))).replace(/^\(\(bC,tH\)=>\{/, '').replace(/\}\)$/, '');
  const buildCombined = (bodyExpr) => mangledShell.replace('globalThis.__PRISM_TEL_BODY__', () => bodyExpr);
  const combined = buildCombined(mangledBodies);
  const baseBodies = minifySingleSource(`(()=>{${bodies.join(';')}})()`, { allowMemberProps: false });
  const baseline = '(bC,tH)=>{__BODY__}'.replace('__BODY__', () => minifyJs(buildCombined(baseBodies)));

  try {
    const tokens = desugarInterpolatedTemplateTokens(foldStaticCssConstTokens(tokenizeJs(combined)));
    const prevSig = new Array(tokens.length).fill(null);
    const nextSig = new Array(tokens.length).fill(null);
    let last = null;
    for (let i = 0; i < tokens.length; i++) { prevSig[i] = last; if (tokens[i].type !== 'ws' && tokens[i].type !== 'nl') last = tokens[i]; }
    last = null;
    for (let i = tokens.length - 1; i >= 0; i--) { nextSig[i] = last; if (tokens[i].type !== 'ws' && tokens[i].type !== 'nl') last = tokens[i]; }
    let wVar = null, dVar = null, gVar = null, guardEndIdx = 0;
    for (let i = 2; i < tokens.length; i++) {
      if (tokens[i].type === 'id' && tokens[i].val === 'typeof' && prevSig[i]?.val === '=') {
        let eq = i - 1; while (eq > 0 && tokens[eq] !== prevSig[i]) eq--;
        const vName = prevSig[eq]?.val;
        if (!wVar && vName && nextSig[i]?.val === 'window') wVar = vName;
        if (!dVar && vName && nextSig[i]?.val === 'document') dVar = vName;
      }
      if (dVar && tokens[i].type === 'id' && tokens[i].val === 'globalThis' && prevSig[i]?.val === '=') {
        let eq = i - 1; while (eq > 0 && tokens[eq] !== prevSig[i]) eq--;
        gVar = prevSig[eq]?.val || null;
        guardEndIdx = i;
        break;
      }
    }
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i], p = prevSig[i], nx = nextSig[i];
      if (gVar && i > guardEndIdx && t.type === 'id' && t.val === 'globalThis' && (!p || (p.val !== '.' && p.val !== '?.' && p.val !== 'typeof' && p.val !== 'let' && p.val !== 'const' && p.val !== 'var' && p.val !== 'function' && p.val !== 'class')) && (!nx || (nx.val !== ':' && nx.val !== '=' && nx.val !== '=>'))) {
        t.val = gVar;
      }
      if (i > guardEndIdx && t.type === 'id' && t.val === 'typeof' && (nx?.val === 'window' || nx?.val === 'document')) {
        const rep = nx.val === 'window' ? wVar : dVar;
        let k = i + 1; while (k < tokens.length && tokens[k] !== nx) k++;
        const op = nextSig[k];
        if (rep && op && (op.val === '!==' || op.val === '!=' || op.val === '===' || op.val === '==' || op.val === '<')) {
          let m = k + 1; while (m < tokens.length && tokens[m] !== op) m++;
          const rhs = nextSig[m];
          if (rhs && ((op.val !== '<' && rhs.type === 'lit' && /^['"]undefined['"]$/.test(rhs.val)) || (op.val === '<' && rhs.type === 'lit' && /^['"]u['"]$/.test(rhs.val)))) {
            let endR = m + 1; while (endR < tokens.length && tokens[endR] !== rhs) endR++;
            if (endR >= i + 4) {
              const isNeg = op.val === '===' || op.val === '==';
              for (let z = i; z <= endR; z++) tokens[z] = { type: 'ws', val: '' };
              tokens[i] = { type: 'punc', val: '(' };
              tokens[i + 1] = { type: 'punc', val: '!' };
              if (!isNeg) tokens[i + 2] = { type: 'punc', val: '!' };
              tokens[endR - 1] = { type: 'id', val: rep };
              tokens[endR] = { type: 'punc', val: ')' };
            }
          }
        }
      }
    }
    const reTokens = tokenizeJs(serializeTokens(tokens));
    const prev2 = new Array(reTokens.length).fill(null);
    const next2 = new Array(reTokens.length).fill(null);
    last = null;
    for (let i = 0; i < reTokens.length; i++) { prev2[i] = last; if (reTokens[i].type !== 'ws' && reTokens[i].type !== 'nl') last = reTokens[i]; }
    last = null;
    for (let i = reTokens.length - 1; i >= 0; i--) { next2[i] = last; if (reTokens[i].type !== 'ws' && reTokens[i].type !== 'nl') last = reTokens[i]; }
    const occurrences = scanModulePoolCandidates(reTokens, true);
    for (let i = 0; i < reTokens.length; i++) {
      const t = reTokens[i], p = prev2[i], nx = next2[i];
      if (t.type === 'id' && (t.val === 'window' || t.val === 'document') && (!p || (p.val !== '.' && p.val !== '?.' && p.val !== 'typeof' && p.val !== 'let' && p.val !== 'const' && p.val !== 'var' && p.val !== 'function' && p.val !== 'class' && p.val !== '{' && p.val !== ',')) && (!nx || (nx.val !== ':' && nx.val !== '=' && nx.val !== '=>'))) {
        const rep = t.val === 'window' ? wVar : dVar;
        if (rep && nx && (nx.val === '.' || nx.val === '?.')) t.val = rep;
      }
      if (t.type !== 'lit' || (t.val[0] !== "'" && t.val[0] !== '"')) continue;
      if (p?.val === '?' && nx?.val === ':') {
        const s = decodeSimpleJsString(t.val);
        if (s && !s.includes('\x7f') && Buffer.byteLength(s, 'utf8') >= 10) {
          if (!occurrences.has(s)) occurrences.set(s, []);
          occurrences.get(s).push({ kind: 'str', startIdx: i, endIdx: i, origBytes: Buffer.byteLength(t.val, 'utf8') });
        }
      } else if (nx?.val !== ':' && (!p || !['case', 'import', 'export', 'from'].includes(p.val))) {
        const s = decodeSimpleJsString(t.val);
        if (s && !s.includes('\x7f') && Buffer.byteLength(s, 'utf8') >= 12) {
          const list = occurrences.get(s) || [];
          if (!list.some((x) => x.startIdx === i)) {
            list.push({ kind: 'str', startIdx: i, endIdx: i, origBytes: Buffer.byteLength(t.val, 'utf8') });
            occurrences.set(s, list);
          }
        }
      }
    }
    const selected = [];
    for (const [strVal, list] of occurrences.entries()) {
      const valBytes = Buffer.byteLength(strVal, 'utf8');
      const count = list.length;
      const totalOrig = list.reduce((s, x) => s + x.origBytes, 0);
      const hasStrLit = list.some((x) => x.kind === 'str');
      const replEst = list.reduce((s, x) => s + (x.kind === 'str' ? 2 : 4), 0);
      const netGain = totalOrig - replEst;
      if ((count >= 2 && netGain > valBytes * 0.72 + 3) || (hasStrLit && valBytes >= 8)) {
        selected.push({ strVal, list, totalOrig, netGain });
      }
    }
    if (selected.length > 0) {
      selected.sort((a, b) => (a.strVal < b.strVal ? -1 : a.strVal > b.strVal ? 1 : 0));
      const usedIds = new Set();
      for (const tk of reTokens) if (tk.type === 'id') usedIds.add(tk.val);
      const nullAlias = ['_0', '_1', '_N', '__'].find((cand) => !usedIds.has(cand)) || '';
      const nullIdxs = [];
      if (nullAlias) {
        for (let i = 0; i < reTokens.length; i++) {
          const tk = reTokens[i], p = prev2[i], nx = next2[i];
          if (tk.type === 'id' && tk.val === 'null' && (!p || (p.val !== '.' && p.val !== '?.' && p.val !== 'function' && p.val !== 'class')) && (!nx || nx.val !== ':')) {
            nullIdxs.push(i);
          }
        }
        if (nullIdxs.length >= 6) for (const idx of nullIdxs) reTokens[idx].val = nullAlias;
      }
      const nullCount = nullIdxs.length;
      const packedRaw = applyModulePoolReplacements(reTokens, selected, (activeItems, bodyCode) => {
        const varNames = activeItems.map((x) => x.varName);
        const joined = activeItems.map((x) => x.strVal).join('\x7f');
        const poolExpr = packDataPoolExpr(joined);
        const iStrict = bodyCode.indexOf("'use strict';");
        const safeBody = iStrict > 0
          ? bodyCode.slice(0, iStrict).replace(/=(setTimeout|clearTimeout|setInterval|clearInterval|performance)(?=[,;])/g, (_, gn) => `=(typeof ${gn}<'u'?${gn}:void 0)`) + bodyCode.slice(iStrict)
          : bodyCode;
        const nullDecl = nullCount >= 6 ? `,${nullAlias}=null` : '';
        return '(bC,tH)=>{\'use strict\';const[__VARS__]=__POOL__.split("\\x7f")__NULL__;__BODY__}'
          .replace('__VARS__', () => varNames.join(','))
          .replace('__POOL__', () => poolExpr)
          .replace('__NULL__', () => nullDecl)
          .replace('__BODY__', () => safeBody);
      });
      let packed = packedRaw ? minifyJs(packedRaw) : '';
      // Assign 1-char alias '_' to ultra-frequent null alias (skip member accesses and object literal keys!)
      if (packed && nullCount >= 6 && nullAlias === '_0') {
        const pToks = tokenizeJs(packed);
        let cU = 0, badU = 0;
        const prevSig = new Array(pToks.length).fill(null);
        const nextSig = new Array(pToks.length).fill(null);
        let last = null;
        for (let i = 0; i < pToks.length; i++) { prevSig[i] = last; if (pToks[i].type !== 'ws' && pToks[i].type !== 'nl') last = pToks[i]; }
        last = null;
        for (let i = pToks.length - 1; i >= 0; i--) { nextSig[i] = last; if (pToks[i].type !== 'ws' && pToks[i].type !== 'nl') last = pToks[i]; }
        for (let i = 0; i < pToks.length; i++) {
          const tk = pToks[i];
          if (tk.type === 'id' && tk.val === '_') {
            const p = prevSig[i], nx = nextSig[i];
            if (p && (p.val === '.' || p.val === '?.')) { badU++; continue; }
            if (nx && nx.val === ':' && p && (p.val === '{' || p.val === ',')) continue;
            cU++;
          }
        }
        if (badU === 0 && cU < nullCount) {
          for (let i = 0; i < pToks.length; i++) {
            const tk = pToks[i];
            if (tk.type !== 'id') continue;
            const p = prevSig[i], nx = nextSig[i];
            if (p && (p.val === '.' || p.val === '?.')) continue;
            if (nx && nx.val === ':' && p && (p.val === '{' || p.val === ',')) continue;
            if (tk.val === '_') tk.val = '_0';
            else if (tk.val === '_0') tk.val = '_';
          }
          const swapped = serializeTokens(pToks);
          if (Buffer.byteLength(swapped, 'utf8') < Buffer.byteLength(packed, 'utf8')) {
            new vm.Script(swapped, { filename: 'telemetry-channel-bundle.js' });
            packed = swapped;
          }
        }
      }
      if (packed && Buffer.byteLength(packed, 'utf8') + 20 < Buffer.byteLength(baseline, 'utf8')) {
        packed = optimizePackedTelemetryCode(packed);
        new vm.Script(packed, { filename: 'telemetry-channel-bundle.js' });
        return packed;
      }
    }
  } catch {}

  return baseline;
}

function createTelemetryChannelBuilders({ rootDir, readConfig, bundleCache }) {
  function resolveCfg(config) {
    if (config && typeof config === 'object') return reconcileConfigAliases(config);
    return typeof readConfig === 'function' ? readConfig() : {};
  }

  function shouldEnableTelemetry(config = null) {
    const cfg = resolveCfg(config);
    return cfg.telemetryModule !== 'off' && cfg.telemetryModule !== false;
  }

  function readCompiledTelemetryAssets(opts = null) {
    const sigParts = [];
    const fileEntries = [];
    for (const rel of TELEMETRY_FILES) {
      const fullPath = path.join(rootDir, ...rel.split('/'));
      if (fs.existsSync(fullPath)) {
        fileEntries.push({ rel, fullPath });
        sigParts.push(`${rel}:${getFileSig(fullPath)}`);
      } else {
        sigParts.push(`${rel}:none`);
      }
    }
    if (
      !fileEntries.some((e) => e.rel === 'vial-core.js') ||
      !fileEntries.some((e) => e.rel === 'vendor/pulse-dashboard/capsule-skin.js') ||
      !fileEntries.some((e) => e.rel === 'pulse-vial-bridge.js') ||
      !fileEntries.some((e) => e.rel === 'vendor/pulse-dashboard/inline-fallback.js')
    ) {
      return { sig: '', minRuntime: '', codeHash: '' };
    }

    const sig = `v2|${sigParts.join('|')}`;
    const cachePath = resolveBundleCachePathOption(opts);
    const hasCache = Boolean(
      bundleCache &&
      typeof bundleCache.getChannelMemCache === 'function' &&
      typeof bundleCache.resolveChannelAssetsWithDiskCache === 'function'
    );
    const curMem = hasCache ? bundleCache.getChannelMemCache('telemetry') : null;
    if (!cachePath && curMem && curMem.sig === sig && curMem.codeHash) return curMem;

    const compileFn = () => {
      const minRuntime = compileMergedTelemetryPayload(fileEntries, rootDir);
      const codeHash = minRuntime ? computeHash(minRuntime) : '';
      return { minRuntime, codeHash };
    };
    if (!hasCache) return { sig, ...compileFn() };

    return bundleCache.resolveChannelAssetsWithDiskCache({
      channelName: 'telemetry',
      sig,
      fileEntries,
      opts,
      compileFn,
    });
  }

  function buildTelemetryChannelExpression(config = null, opts = null) {
    const { resolvedCfg, resolvedOpts } = unwrapConfigAndOpts(config, opts, TELEMETRY_CFG_KEYS);
    const cfg = resolveCfg(resolvedCfg);
    if (!shouldEnableTelemetry(cfg)) return '';
    const { minRuntime, codeHash } = readCompiledTelemetryAssets(resolvedOpts);
    if (!minRuntime || !codeHash) return '';

    const bootCfgJson = serializeJsonForEval({
      telemetryModule: cfg.telemetryModule,
      telemetryQuotaMode: cfg.telemetryQuotaMode,
      ...(typeof cfg.telemetryMetrics === 'string' && cfg.telemetryMetrics ? { telemetryMetrics: cfg.telemetryMetrics } : {}),
      ...(cfg.telemetrySpeedCard === true ? { telemetrySpeedCard: true } : {}),
      ...(cfg.telemetryCardOrder !== undefined ? { telemetryCardOrder: cfg.telemetryCardOrder } : {}),
      ...(cfg.telemetryVialMode !== undefined ? { telemetryVialMode: cfg.telemetryVialMode } : {}),
      language: cfg.language,
      ...(cfg.__fallbackDelayMs !== undefined ? { __fallbackDelayMs: cfg.__fallbackDelayMs } : {}),
    });
    const hashJson = serializeJsonForEval(codeHash);
    const tplMap = { __BC__: bootCfgJson, __TH__: hashJson, __RT__: minRuntime };

    return tagChannelExpressionHash(
      TELEMETRY_WRAPPER_TPL.replace(/__BC__|__TH__|__RT__/g, (m) => tplMap[m]),
      codeHash
    );
  }

  return {
    shouldEnableTelemetry,
    readCompiledTelemetryAssets,
    buildTelemetryChannelExpression,
  };
}

module.exports = {
  TELEMETRY_FILES,
  createTelemetryChannelBuilders,
};
