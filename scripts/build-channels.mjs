#!/usr/bin/env node
// Build-time 33-channel dual-track precompilation engine (esbuild AST JS+CSS + RFC-1951 Deflate/Base91).
// Law 1 invariant: `esbuild` is an optional devDependency strictly for build-time use;
// when unavailable (pure `git clone` without `npm i`), falls back cleanly to the native zero-dep compiler.
// Zero `eval`, zero `new Function`, and preserves 300Hz V8 monomorphic `.prop` inline caches.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..');

const CH1_HARD_LIMIT = 512000;
const SOFT_WARN_RATIO = 0.8;
const DEFAULT_OUT_REL = 'dist/precompiled-channels';
const DEFAULT_BUILD_LOCALE = 'zh-CN';
const SAMPLE_EXT_THEME_CSS = ':root{--ag-sample-theme:1;}';
const ESBUILD_CSS_OPTS = { loader: 'css', minify: true, target: 'chrome120', legalComments: 'none', charset: 'utf8' };
const ESBUILD_JS_OPTS = { loader: 'js', minify: true, target: 'chrome120', legalComments: 'none', charset: 'utf8' };

const {
  DYNAMIC_SERVER_META_CHANNELS,
  DYNAMIC_USER_DATA_CHANNELS,
  FULL_CONFIG_SIGNATURE_CHANNELS,
  EXTRA_SIGNATURE_CONFIG_KEYS,
  EXTRA_SOURCE_DIGEST_FILES,
  detectForbiddenEvalConstructs: detectForbiddenEvalConstructsImpl,
  computeCompilerSelfDigest,
  computeChannelSourceDigest,
  computeManifestSourceHash,
  computeChannelRuntimeSignature,
} = require(path.join(DEFAULT_ROOT_DIR, 'src', 'compiler', 'precompiled-channels.cjs'));

function buildAllEnabledConfig(cdp, locale = DEFAULT_BUILD_LOCALE) {
  return {
    ...cdp.DEFAULT_CONFIG,
    language: String(locale || DEFAULT_BUILD_LOCALE),
    perfModeExplicit: true,
    themeId: 'classic',
    omniModule: 'on', sidebarStudio: 'on', hostLocalization: 'on', thoughtTranslate: 'ai',
    periodicModelPicker: 'on', mascot: 'crab', homeLayout: 'studio', telemetryModule: 'auto',
    effortSliderModule: 'on', contextMenu: true, sidebarNavFold: true, projectPartitions: 'on',
    userBubbleStyle: 'prism', permissionIconTone: 'duotone', scrollBottomMotion: 'on',
    sidebarRestyle: true, sidePanelVerticalTabs: 'on', customCss: 'on', promptEnhancer: 'on',
    contextGuard: 'on', composerDrafts: 'on', hostPerf: 'on', codexFlow: 'on',
    sideStage: 'on', nativeSkin: 'on', convReorder: 'on', holidaySnow: 'on',
  };
}

function buildSampleThemePackArgs(allEnabledCfg) {
  const cssDigest = crypto.createHash('sha256').update(SAMPLE_EXT_THEME_CSS, 'utf8').digest('hex');
  return {
    cfg: { ...allEnabledCfg, themeId: 'sample-ext' },
    opts: {
      externalTheme: {
        id: 'sample-ext',
        cssText: SAMPLE_EXT_THEME_CSS,
        manifest: {
          id: 'sample-ext',
          kind: 'theme',
          entry: 'theme.css',
          integrity: { algorithm: 'sha256', files: { 'theme.css': cssDigest } },
        },
      },
    },
  };
}

function buildSingleRawChannel(cdp, id, allEnabledCfg, buildOpts) {
  if (id === 'ch1') {
    return {
      id: 'ch1',
      channelNumber: 1,
      label: 'Core Optical Shell & Runtime Bundle',
      mountGlobal: '__agPrism',
      budgetBytes: CH1_HARD_LIMIT,
      expr: String(cdp.buildInjectExpression(allEnabledCfg, buildOpts) || ''),
    };
  }
  const ch = cdp.findChannel(id);
  if (!ch) throw new Error(`Unknown channel id: ${id}`);
  let expr = '';
  if (id === 'themePack') {
    const sample = buildSampleThemePackArgs(allEnabledCfg);
    expr = String(cdp.buildThemePackChannel(sample.cfg, { ...sample.opts, ...buildOpts }) || '');
  } else {
    expr = String(ch._buildForReport(allEnabledCfg, buildOpts) || '');
  }
  return {
    id: ch.id,
    channelNumber: ch.channelNumber,
    label: ch.label,
    mountGlobal: ch.mountGlobal,
    budgetBytes: ch.budgetBytes,
    expr,
  };
}

// Worker thread entry for parallel cold compilation across CPU cores.
if (!isMainThread && workerData && workerData.__prismBuildChannelsWorker === true) {
  const { rootDir, ids, cachePath, noDiskCache, locale } = workerData;
  const cdp = require(path.join(rootDir, 'cdp.js'));
  const allEnabledCfg = buildAllEnabledConfig(cdp, locale);
  const buildOpts = noDiskCache ? { noDiskCache: true } : cachePath ? { cachePath, sharded: true } : {};
  const out = ids.map((id) => buildSingleRawChannel(cdp, id, allEnabledCfg, buildOpts));
  parentPort.postMessage(out);
}

function resolveAllowEsbuild(allowEsbuild = true) {
  if (!allowEsbuild) return false;
  if (process.env.PRISM_NO_ESBUILD === '1' || process.env.PRISM_NO_ESBUILD === 'true') return false;
  return true;
}

let _cachedEsbuildSync;

export function loadOptionalEsbuildSync(allowEsbuild = true) {
  if (!resolveAllowEsbuild(allowEsbuild)) return null;
  if (_cachedEsbuildSync !== undefined) return _cachedEsbuildSync;
  try {
    const mod = require('esbuild');
    _cachedEsbuildSync = mod?.default || mod || null;
  } catch {
    _cachedEsbuildSync = null;
  }
  return _cachedEsbuildSync;
}

export function isEsbuildAvailable(allowEsbuild = true) {
  return loadOptionalEsbuildSync(allowEsbuild) !== null;
}

async function loadOptionalEsbuild(allowEsbuild = true) {
  if (!resolveAllowEsbuild(allowEsbuild)) return null;
  const syncMod = loadOptionalEsbuildSync(true);
  if (syncMod) return syncMod;
  try {
    const mod = await import('esbuild');
    return mod?.default || mod || null;
  } catch {
    return null;
  }
}

export function minifyCssWithEsbuildSync(cssText, { useEsbuild = true } = {}) {
  const raw = String(cssText || '');
  const esbuild = loadOptionalEsbuildSync(useEsbuild);
  if (!esbuild || !raw) return { css: raw, usedEsbuild: false, savedBytes: 0 };
  try {
    const out = esbuild.transformSync(raw, ESBUILD_CSS_OPTS).code.trim();
    const rawBytes = Buffer.byteLength(raw, 'utf8');
    const outBytes = Buffer.byteLength(out, 'utf8');
    if (out && outBytes <= rawBytes) return { css: out, usedEsbuild: true, savedBytes: rawBytes - outBytes };
  } catch {
    // Fall back transparently to the original CSS on any transform failure.
  }
  return { css: raw, usedEsbuild: false, savedBytes: 0 };
}

export function minifyJsWithEsbuildSync(jsCode, { useEsbuild = true, fallback = null } = {}) {
  const raw = String(jsCode || '');
  const base = fallback != null ? String(fallback) : raw;
  const esbuild = loadOptionalEsbuildSync(useEsbuild);
  if (!esbuild || !raw) return { code: base, usedEsbuild: false, savedBytes: 0 };
  try {
    const out = esbuild.transformSync(raw, ESBUILD_JS_OPTS).code.trim();
    const baseBytes = Buffer.byteLength(base, 'utf8');
    const outBytes = Buffer.byteLength(out, 'utf8');
    if (out && outBytes <= baseBytes && detectForbiddenEvalConstructs(out).clean) {
      new vm.Script(out, { filename: 'esbuild-minify-js-check.js' });
      return { code: out, usedEsbuild: true, savedBytes: baseBytes - outBytes };
    }
  } catch {
    // Fall back transparently to native zero-dep output on any transform failure.
  }
  return { code: base, usedEsbuild: false, savedBytes: 0 };
}

// Lex JS via js-tokenizer (full regex + template ${...} awareness) to detect forbidden `eval(` / `new Function(`.
export function detectForbiddenEvalConstructs(jsCode) {
  return detectForbiddenEvalConstructsImpl(jsCode);
}

// Locate pure-data UTF-16 LZSS / phrase-dict IIFEs emitted by the legacy packer and upgrade them
// to unified RFC-1951 Deflate + Safe-Base91 (0 eval, 0 new Function, self-contained fallback).
function upgradeLegacyDataPoolsToB91(code, packDeflateBase91Expr) {
  const spans = [];
  let pos = 0;
  const n = code.length;
  const needle = '(()=>{let ';

  while (pos < n) {
    const idx = code.indexOf(needle, pos);
    if (idx < 0) break;
    let i = idx + 5;
    let depth = 0;
    let end = -1;
    while (i < n) {
      const ch = code[i];
      if (ch === '"' || ch === "'") {
        const q = ch;
        i += 1;
        while (i < n) {
          if (code[i] === '\\') {
            i += 2;
            continue;
          }
          if (code[i] === q) {
            i += 1;
            break;
          }
          i += 1;
        }
        continue;
      }
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          if (code.slice(i + 1, i + 4) === ')()') end = i + 4;
          break;
        }
      }
      i += 1;
    }

    if (end > idx) {
      const snippet = code.slice(idx, end);
      const isLzss = snippet.includes('Uint16Array(') && snippet.includes('fromCharCode.apply(null,');
      const isDict = /\\u00a1-\\u/i.test(snippet) && snippet.includes('.charCodeAt(0)-161');
      if (isLzss || isDict) {
        try {
          const decoded = vm.runInNewContext(snippet, Object.create(null), { timeout: 2000 });
          if (typeof decoded === 'string' && decoded.length > 0) {
            spans.push({ start: idx, end, origBytes: Buffer.byteLength(snippet, 'utf8'), decoded });
            pos = end;
            continue;
          }
        } catch {
          // Leave snippet untouched on any decode error.
        }
      }
    }
    pos = idx + needle.length;
  }

  if (spans.length === 0) return { code, b91Upgraded: 0 };

  // Never merge an outer prologue pool (before the channel's first `try` / subframe guard)
  // with guarded inner data pools, or the outer prologue would eagerly unpack all heavy pools
  // on subframe/non-host/reused fast paths and outside the channel's try/catch contract.
  const firstTryIdx = code.search(/\btry\s*\{/);
  let targetSpans = spans;
  if (spans.length >= 2 && firstTryIdx > 0) {
    const guarded = spans.filter((sp) => sp.start > firstTryIdx);
    if (guarded.length > 0 && guarded.length < spans.length) {
      targetSpans = guarded;
    }
  }

  const sepCandidates = [
    { ch: '\x1e', lit: '"\\x1e"' }, { ch: '\x1f', lit: '"\\x1f"' }, { ch: '\x1c', lit: '"\\x1c"' },
    { ch: '\x1d', lit: '"\\x1d"' }, { ch: '\x01', lit: '"\\x01"' }, { ch: '\x02', lit: '"\\x02"' }, { ch: '\x03', lit: '"\\x03"' },
  ];
  const sep = sepCandidates.find((c) => targetSpans.every((sp) => !sp.decoded.includes(c.ch)));
  if (!sep) return { code, b91Upgraded: 0 };

  const joined = targetSpans.map((s) => s.decoded).join(sep.ch);
  const b91Expr = packDeflateBase91Expr(joined, { forceB91: true, sharedGlobal: true, memLevel: 6, verify: true });
  if (!b91Expr.startsWith('(globalThis.__agB91||')) return { code, b91Upgraded: 0 };
  const totalOrigBytes = targetSpans.reduce((acc, item) => acc + item.origBytes, 0);

  if (targetSpans.length === 1) {
    if (Buffer.byteLength(b91Expr, 'utf8') + 12 < totalOrigBytes) {
      const sp = targetSpans[0];
      return { code: code.slice(0, sp.start) + b91Expr + code.slice(sp.end), b91Upgraded: 1 };
    }
    return { code, b91Upgraded: 0 };
  }

  const sepLit = sep.lit;
  const poolVar = code.includes('__agP') ? '__agP_' : '__agP';
  const getterVar = code.includes('__gP') ? '__gP_' : '__gP';
  const chunks = [];
  let cursor = 0;
  for (let k = 0; k < targetSpans.length; k += 1) {
    chunks.push(code.slice(cursor, targetSpans[k].start), `${getterVar}(${k})`);
    cursor = targetSpans[k].end;
  }
  chunks.push(code.slice(cursor));
  const replaced = chunks.join('');
  const isBlock = replaced.trimStart().startsWith('{');
  const lazyDecl = `let ${poolVar};const ${getterVar}=i=>(${poolVar}||(${poolVar}=${b91Expr}.split(${sepLit})))[i];`;
  const wrapped = isBlock ? `{${lazyDecl}${replaced}}` : `(()=>{${lazyDecl}return ${replaced}})()`;

  if (Buffer.byteLength(wrapped, 'utf8') + 16 < Buffer.byteLength(code, 'utf8')) {
    try {
      new vm.Script(wrapped, { filename: 'b91-merged-pool-check.js' });
      return { code: wrapped, b91Upgraded: targetSpans.length };
    } catch {
      return { code, b91Upgraded: 0 };
    }
  }
  return { code, b91Upgraded: 0 };
}

function decodeCh1EmbeddedCss(code, PACK_DEFLATE_B91_DEC) {
  const m = /G\.__agB91\("([^"]+)",(\d+)\)/.exec(code);
  if (!m) return null;
  const decFn = vm.runInNewContext(`(${PACK_DEFLATE_B91_DEC})`, { TextDecoder }, { timeout: 2000 });
  const rawCombined = decFn(m[1], Number(m[2]));
  const bar = rawCombined.indexOf('|');
  if (bar <= 0) return null;
  const cssLen = Number(rawCombined.slice(0, bar));
  return {
    match: m,
    origCss: rawCombined.slice(bar + 1, bar + 1 + cssLen),
    poolTail: rawCombined.slice(bar + 1 + cssLen),
  };
}

function applyRebuiltCh1Css(code, decoded, esCss, packDeflateBase91Expr) {
  const nextCombined = `${esCss.length}|${esCss}${decoded.poolTail}`;
  const nextCall = packDeflateBase91Expr(nextCombined, {
    forceB91: true,
    callee: 'G.__agB91',
    memLevel: 6,
    verify: true,
  });
  if (nextCall.startsWith('G.__agB91(') && Buffer.byteLength(nextCall, 'utf8') < Buffer.byteLength(decoded.match[0], 'utf8')) {
    return {
      code: code.slice(0, decoded.match.index) + nextCall + code.slice(decoded.match.index + decoded.match[0].length),
      cssSavedRawBytes: Buffer.byteLength(decoded.origCss, 'utf8') - Buffer.byteLength(esCss, 'utf8'),
      b91Upgraded: 1,
    };
  }
  return { code, cssSavedRawBytes: 0, b91Upgraded: 0 };
}

// Re-minify Ch1's embedded flat stylesheet via esbuild CSS AST minifier inside G.__agB91(...).
async function upgradeCh1EmbeddedCss(code, esbuild, packDeflateBase91Expr, PACK_DEFLATE_B91_DEC) {
  try {
    const decoded = decodeCh1EmbeddedCss(code, PACK_DEFLATE_B91_DEC);
    if (!decoded) return { code, cssSavedRawBytes: 0, b91Upgraded: 0 };
    const cssRes = await esbuild.transform(decoded.origCss, ESBUILD_CSS_OPTS);
    return applyRebuiltCh1Css(code, decoded, cssRes.code.trim(), packDeflateBase91Expr);
  } catch {
    return { code, cssSavedRawBytes: 0, b91Upgraded: 0 };
  }
}

function upgradeCh1EmbeddedCssSync(code, esbuild, packDeflateBase91Expr, PACK_DEFLATE_B91_DEC) {
  try {
    const decoded = decodeCh1EmbeddedCss(code, PACK_DEFLATE_B91_DEC);
    if (!decoded) return { code, cssSavedRawBytes: 0, b91Upgraded: 0 };
    const cssRes = esbuild.transformSync(decoded.origCss, ESBUILD_CSS_OPTS);
    return applyRebuiltCh1Css(code, decoded, cssRes.code.trim(), packDeflateBase91Expr);
  } catch {
    return { code, cssSavedRawBytes: 0, b91Upgraded: 0 };
  }
}

function loadUpgradeDeps(rootDir) {
  const { extractTaggedChannelHash, tagChannelExpressionHash } = require(
    path.join(rootDir, 'src', 'channels', 'channel-spec.cjs')
  );
  const { packDeflateBase91Expr, PACK_DEFLATE_B91_DEC } = require(
    path.join(rootDir, 'src', 'compiler', 'pack-deflate-b91.cjs')
  );
  return { extractTaggedChannelHash, tagChannelExpressionHash, packDeflateBase91Expr, PACK_DEFLATE_B91_DEC };
}

function finalizeChannelUpgrade(id, legacyExpr, hash, minBody, b91Upgraded, cssSavedRawBytes, tagChannelExpressionHash) {
  const candidate = hash ? tagChannelExpressionHash(minBody, hash) : minBody;
  const legacyBytes = Buffer.byteLength(legacyExpr, 'utf8');
  const candidateBytes = Buffer.byteLength(candidate, 'utf8');

  // Strict non-regression guarantee: only adopt precompiled payload if non-empty, valid, eval-free, and <= legacy size.
  if (minBody && candidateBytes <= legacyBytes && detectForbiddenEvalConstructs(candidate).clean) {
    new vm.Script(candidate, { filename: `${id}-esbuild.js` });
    return {
      expr: candidate,
      codeHash: hash,
      b91Upgraded,
      cssSavedRawBytes,
      usedEsbuild: true,
      savedBytes: legacyBytes - candidateBytes,
    };
  }

  return buildNativeFallbackResult(id, legacyExpr, hash, 'fallback');
}

function buildNativeFallbackResult(id, legacyExpr, hash, label = 'fallback') {
  new vm.Script(legacyExpr, { filename: `${id}-${label}.js` });
  return { expr: legacyExpr, codeHash: hash, b91Upgraded: 0, cssSavedRawBytes: 0, usedEsbuild: false, savedBytes: 0 };
}

function stripTrailingSemi(code) {
  const out = String(code || '').trim();
  return out.endsWith(';') ? out.slice(0, -1) : out;
}

export function upgradeChannelPayloadSync(
  id,
  legacyExpr,
  { esbuild = undefined, useEsbuild = true, rootDir = DEFAULT_ROOT_DIR } = {}
) {
  const { extractTaggedChannelHash, tagChannelExpressionHash, packDeflateBase91Expr, PACK_DEFLATE_B91_DEC } =
    loadUpgradeDeps(rootDir);
  const activeEsbuild = esbuild !== undefined ? esbuild : loadOptionalEsbuildSync(useEsbuild);
  const hash = extractTaggedChannelHash(legacyExpr);
  if (!activeEsbuild) return buildNativeFallbackResult(id, legacyExpr, hash, 'native');

  try {
    let body = hash ? legacyExpr.replace(/^\/\*#h:[A-Za-z0-9._-]+\*\//, '') : legacyExpr;
    const origBody = body;
    let b91Upgraded = 0;
    let cssSavedRawBytes = 0;
    if (id === 'ch1') {
      const ch1Up = upgradeCh1EmbeddedCssSync(body, activeEsbuild, packDeflateBase91Expr, PACK_DEFLATE_B91_DEC);
      body = ch1Up.code;
      b91Upgraded = ch1Up.b91Upgraded;
      cssSavedRawBytes = ch1Up.cssSavedRawBytes;
    } else {
      const dataUp = upgradeLegacyDataPoolsToB91(body, packDeflateBase91Expr);
      body = dataUp.code;
      b91Upgraded = dataUp.b91Upgraded;
    }

    const transformBodySync = (src) => stripTrailingSemi(activeEsbuild.transformSync(src, ESBUILD_JS_OPTS).code);

    let minBody = transformBodySync(body);
    if (b91Upgraded > 0 && id !== 'ch1') {
      const plainEsBody = transformBodySync(origBody);
      if (Buffer.byteLength(plainEsBody, 'utf8') <= Buffer.byteLength(minBody, 'utf8')) {
        minBody = plainEsBody;
        b91Upgraded = 0;
      }
    }

    return finalizeChannelUpgrade(id, legacyExpr, hash, minBody, b91Upgraded, cssSavedRawBytes, tagChannelExpressionHash);
  } catch {
    return buildNativeFallbackResult(id, legacyExpr, hash, 'fallback');
  }
}

export async function upgradeChannelPayloadWithEsbuild(id, legacyExpr, { esbuild, rootDir = DEFAULT_ROOT_DIR } = {}) {
  const { extractTaggedChannelHash, tagChannelExpressionHash, packDeflateBase91Expr, PACK_DEFLATE_B91_DEC } =
    loadUpgradeDeps(rootDir);
  const hash = extractTaggedChannelHash(legacyExpr);
  if (!esbuild) return buildNativeFallbackResult(id, legacyExpr, hash, 'native');

  try {
    let body = hash ? legacyExpr.replace(/^\/\*#h:[A-Za-z0-9._-]+\*\//, '') : legacyExpr;
    const origBody = body;
    let b91Upgraded = 0;
    let cssSavedRawBytes = 0;
    if (id === 'ch1') {
      const ch1Up = await upgradeCh1EmbeddedCss(body, esbuild, packDeflateBase91Expr, PACK_DEFLATE_B91_DEC);
      body = ch1Up.code;
      b91Upgraded = ch1Up.b91Upgraded;
      cssSavedRawBytes = ch1Up.cssSavedRawBytes;
    } else {
      const dataUp = upgradeLegacyDataPoolsToB91(body, packDeflateBase91Expr);
      body = dataUp.code;
      b91Upgraded = dataUp.b91Upgraded;
    }

    const transformBody = async (src) => stripTrailingSemi((await esbuild.transform(src, ESBUILD_JS_OPTS)).code);

    let minBody = await transformBody(body);
    if (b91Upgraded > 0 && id !== 'ch1') {
      const plainEsBody = await transformBody(origBody);
      if (Buffer.byteLength(plainEsBody, 'utf8') <= Buffer.byteLength(minBody, 'utf8')) {
        minBody = plainEsBody;
        b91Upgraded = 0;
      }
    }

    return finalizeChannelUpgrade(id, legacyExpr, hash, minBody, b91Upgraded, cssSavedRawBytes, tagChannelExpressionHash);
  } catch {
    return buildNativeFallbackResult(id, legacyExpr, hash, 'fallback');
  }
}

async function collectRawChannels(
  rootDir,
  cdp,
  { cold = false, cachePath = null, parallelWorkers = 0, locale = DEFAULT_BUILD_LOCALE } = {}
) {
  const allIds = ['ch1', ...cdp.CHANNEL_REGISTRY.map((ch) => ch.id)];
  const allEnabledCfg = buildAllEnabledConfig(cdp, locale);
  const buildOpts = cold ? { noDiskCache: true } : cachePath ? { cachePath, sharded: true } : {};

  if (parallelWorkers > 1 && allIds.length >= 8) {
    // Round-robin stripe assignment balances heavy channels (ch1/hostI18n/telemetry/prismDock) across workers.
    const buckets = Array.from({ length: parallelWorkers }, () => []);
    allIds.forEach((id, idx) => buckets[idx % parallelWorkers].push(id));
    const chunks = await Promise.all(
      buckets
        .filter((b) => b.length > 0)
        .map(
          (ids) =>
            new Promise((resolve, reject) => {
              const worker = new Worker(__filename, {
                workerData: {
                  __prismBuildChannelsWorker: true,
                  rootDir,
                  ids,
                  cachePath,
                  noDiskCache: cold,
                  locale,
                },
              });
              worker.once('message', resolve);
              worker.once('error', reject);
              worker.once('exit', (code) => {
                if (code !== 0) reject(new Error(`build-channels worker exited with code ${code}`));
              });
            })
        )
    );
    const byId = new Map(chunks.flat().map((item) => [item.id, item]));
    return { allEnabledCfg, items: allIds.map((id) => byId.get(id)) };
  }

  return { allEnabledCfg, items: allIds.map((id) => buildSingleRawChannel(cdp, id, allEnabledCfg, buildOpts)) };
}

export async function buildAllChannels({
  rootDir = DEFAULT_ROOT_DIR,
  outDir = path.join(DEFAULT_ROOT_DIR, DEFAULT_OUT_REL),
  useEsbuild = true,
  write = true,
  cold = false,
  workers = null,
  locale = DEFAULT_BUILD_LOCALE,
} = {}) {
  const tTotal0 = performance.now();
  const buildLocale = String(locale || DEFAULT_BUILD_LOCALE);
  const cdp = require(path.join(rootDir, 'cdp.js'));
  const esbuild = await loadOptionalEsbuild(useEsbuild);
  const resolvedOutDir = path.resolve(outDir);
  const cachePath = cold ? null : path.join(resolvedOutDir, '.bundle-cache');
  const hasWarmCache = Boolean(cachePath && fs.existsSync(path.join(cachePath, 'ch1.json')));

  // Use multi-core worker fan-out on cold builds so all 33 channels stay snappy.
  const cpuCount = typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length;
  const effectiveWorkers =
    Number.isInteger(workers) && workers >= 0 ? workers : !hasWarmCache && cpuCount >= 4 ? Math.min(4, cpuCount) : 0;

  if (cachePath && write) {
    fs.mkdirSync(cachePath, { recursive: true });
  }

  const tCollect0 = performance.now();
  const { allEnabledCfg, items: rawItems } = await collectRawChannels(rootDir, cdp, {
    cold: cold || !write,
    cachePath: write ? cachePath : null,
    parallelWorkers: effectiveWorkers,
    locale: buildLocale,
  });
  const collectMs = performance.now() - tCollect0;

  const pluginVersion = String(cdp.PLUGIN_VERSION || '');
  const selfDigest = computeCompilerSelfDigest(rootDir);
  const ch1SourceHash = cdp.computeBundleSourceHash();
  const allFullConfigKeys = Object.keys(allEnabledCfg).sort();
  const sampleThemeCfg = buildSampleThemePackArgs(allEnabledCfg).cfg;
  const ch1SigConfig = { ...allEnabledCfg, __pmAuto: 0 };

  const tTransform0 = performance.now();
  const compiled = await Promise.all(
    rawItems.map(async (item) => {
      const legacyBytes = Buffer.byteLength(item.expr, 'utf8');
      const res = await upgradeChannelPayloadWithEsbuild(item.id, item.expr, { esbuild, rootDir });
      const bytes = Buffer.byteLength(res.expr, 'utf8');
      const evalAudit = detectForbiddenEvalConstructs(res.expr);
      if (!evalAudit.clean) {
        throw new Error(`Forbidden eval/new Function detected in precompiled channel "${item.id}"`);
      }
      const sha256 = crypto.createHash('sha256').update(res.expr, 'utf8').digest('hex');
      const usagePct = item.budgetBytes > 0 ? Number(((bytes / item.budgetBytes) * 100).toFixed(1)) : 0;
      const withinBudget = bytes <= item.budgetBytes;
      const softWarn = withinBudget && item.budgetBytes > 0 && bytes >= item.budgetBytes * SOFT_WARN_RATIO;

      const regCh = item.id === 'ch1' ? null : cdp.findChannel(item.id);
      const baseConfigKeys = FULL_CONFIG_SIGNATURE_CHANNELS.has(item.id)
        ? allFullConfigKeys
        : [...(regCh?.configKeys || [])];
      const configKeys = [...new Set([...baseConfigKeys, ...(EXTRA_SIGNATURE_CONFIG_KEYS[item.id] || [])])].sort();
      const requiresDynamicServerMeta = DYNAMIC_SERVER_META_CHANNELS.has(item.id);
      const requiresDynamicUserData = DYNAMIC_USER_DATA_CHANNELS.has(item.id);
      const staticCompatible =
        item.id !== 'ch1' && configKeys.length === 0 && !requiresDynamicServerMeta && !requiresDynamicUserData;
      const digestFiles = [...new Set([...(regCh?.files || []), ...(EXTRA_SOURCE_DIGEST_FILES[item.id] || [])])];
      const sourceHash =
        item.id === 'ch1'
          ? ch1SourceHash
          : computeChannelSourceDigest(rootDir, pluginVersion, item.id, digestFiles, selfDigest);
      const sigConfig = item.id === 'themePack' ? sampleThemeCfg : item.id === 'ch1' ? ch1SigConfig : allEnabledCfg;
      const runtimeSignature = computeChannelRuntimeSignature({
        id: item.id,
        locale: buildLocale,
        configKeys,
        config: sigConfig,
        staticCompatible,
        requiresDynamicServerMeta,
        requiresDynamicUserData,
      });

      return {
        id: item.id,
        channelNumber: item.channelNumber,
        label: item.label,
        mountGlobal: item.mountGlobal,
        file: `${item.id}.js`,
        codeHash: res.codeHash,
        sourceHash,
        sha256,
        buildLocale,
        staticCompatible,
        requiresDynamicServerMeta,
        requiresDynamicUserData,
        configKeys,
        runtimeSignature,
        legacyBytes,
        bytes,
        savedBytes: legacyBytes - bytes,
        budgetBytes: item.budgetBytes,
        headroomBytes: item.budgetBytes - bytes,
        usagePct,
        withinBudget,
        softWarn,
        b91Upgraded: res.b91Upgraded,
        cssSavedRawBytes: res.cssSavedRawBytes,
        hasEval: !evalAudit.clean,
        syntaxValid: true,
        legacyExpr: item.expr,
        expr: res.expr,
      };
    })
  );
  const transformMs = performance.now() - tTransform0;

  const manifestSourceHash = computeManifestSourceHash(compiled);

  const totalLegacyBytes = compiled.reduce((s, c) => s + c.legacyBytes, 0);
  const totalBytes = compiled.reduce((s, c) => s + c.bytes, 0);
  const totalSavedBytes = totalLegacyBytes - totalBytes;
  const overBudgetChannels = compiled.filter((c) => !c.withinBudget).map((c) => c.id);
  const softWarnChannels = compiled.filter((c) => c.softWarn).map((c) => `${c.id}(${c.usagePct}%)`);

  if (write) {
    fs.mkdirSync(resolvedOutDir, { recursive: true });
    for (const ch of compiled) {
      fs.writeFileSync(path.join(resolvedOutDir, ch.file), ch.expr, 'utf8');
    }
  }

  const totalMs = performance.now() - tTotal0;
  const manifest = {
    schemaVersion: 1,
    compiler: esbuild ? 'esbuild+deflateB91' : 'native-fallback',
    esbuildVersion: esbuild ? String(esbuild.version || '') : null,
    pluginVersion,
    buildLocale,
    sourceHash: manifestSourceHash,
    channelCount: compiled.length,
    warmCache: hasWarmCache,
    timingsMs: {
      collect: Number(collectMs.toFixed(1)),
      transform: Number(transformMs.toFixed(1)),
      total: Number(totalMs.toFixed(1)),
    },
    totals: {
      legacyBytes: totalLegacyBytes,
      precompiledBytes: totalBytes,
      savedBytes: totalSavedBytes,
      savedKiB: Number((totalSavedBytes / 1024).toFixed(2)),
      savedPct: totalLegacyBytes > 0 ? Number(((totalSavedBytes / totalLegacyBytes) * 100).toFixed(2)) : 0,
      overBudgetCount: overBudgetChannels.length,
      softWarnCount: softWarnChannels.length,
      softWarnChannels,
      syntaxErrors: 0,
      evalViolations: 0,
    },
    channels: compiled.map(({ legacyExpr: _le, expr: _e, ...meta }) => meta),
  };

  if (write) {
    fs.writeFileSync(path.join(resolvedOutDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }

  return { manifest, channels: compiled, outDir: resolvedOutDir };
}

function parseCliArgs(argv) {
  const opts = {
    outDir: path.join(DEFAULT_ROOT_DIR, DEFAULT_OUT_REL),
    useEsbuild: true,
    write: true,
    cold: false,
    compare: false,
    json: false,
    workers: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out' && argv[i + 1]) {
      opts.outDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg === '--no-esbuild') {
      opts.useEsbuild = false;
    } else if (arg === '--no-write') {
      opts.write = false;
    } else if (arg === '--cold') {
      opts.cold = true;
    } else if (arg === '--compare') {
      opts.compare = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--workers' && argv[i + 1]) {
      opts.workers = Number.parseInt(argv[i + 1], 10);
      i += 1;
    } else if (arg === '--locale' && argv[i + 1]) {
      opts.locale = String(argv[i + 1]);
      i += 1;
    }
  }
  return opts;
}

function formatComparisonTable(manifest) {
  const lines = [];
  lines.push(
    `[build:channels] compiler=${manifest.compiler}${manifest.esbuildVersion ? `@${manifest.esbuildVersion}` : ''} | channels=${manifest.channelCount} | collect=${manifest.timingsMs.collect}ms | transform=${manifest.timingsMs.transform}ms | total=${manifest.timingsMs.total}ms`
  );
  const warnSuffix =
    manifest.totals.softWarnCount > 0
      ? ` | softWarn>=80%=${manifest.totals.softWarnCount} [${manifest.totals.softWarnChannels.join(', ')}]`
      : ' | softWarn>=80%=0';
  lines.push(
    `[build:channels] total: legacy=${manifest.totals.legacyBytes} B -> precompiled=${manifest.totals.precompiledBytes} B | saved=${manifest.totals.savedBytes} B (${manifest.totals.savedKiB} KiB, ${manifest.totals.savedPct}%) | overBudget=${manifest.totals.overBudgetCount}${warnSuffix}`
  );
  lines.push('');
  lines.push(
    `${'Ch'.padEnd(6)} ${'Channel'.padEnd(20)} ${'Legacy'.padStart(8)} ${'Esbuild'.padStart(8)} ${'Saved'.padStart(8)} ${'Pct'.padStart(7)} ${'Headroom'.padStart(9)} ${'Use%'.padStart(6)} ${'B91'.padStart(4)}`
  );
  lines.push('-'.repeat(85));
  for (const ch of manifest.channels) {
    const pct = ch.legacyBytes > 0 ? `${((ch.savedBytes / ch.legacyBytes) * 100).toFixed(1)}%` : '0.0%';
    const useStr = `${Number(ch.usagePct || 0).toFixed(1)}%`;
    const flag = !ch.withinBudget ? ' [OVER]' : ch.softWarn ? ' [WARN >=80%]' : '';
    lines.push(
      `Ch${String(ch.channelNumber).padEnd(4)} ${ch.id.padEnd(20)} ${String(ch.legacyBytes).padStart(8)} ${String(ch.bytes).padStart(8)} ${String(ch.savedBytes).padStart(8)} ${pct.padStart(7)} ${String(ch.headroomBytes).padStart(9)} ${useStr.padStart(6)} ${String(ch.b91Upgraded).padStart(4)}${flag}`
    );
  }
  return lines.join('\n');
}

const isCliEntry =
  isMainThread &&
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() === path.resolve(__filename).toLowerCase();

if (isCliEntry) {
  const cliOpts = parseCliArgs(process.argv.slice(2));
  buildAllChannels(cliOpts)
    .then(({ manifest, outDir }) => {
      if (cliOpts.json) {
        process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
      } else if (cliOpts.compare) {
        process.stdout.write(`${formatComparisonTable(manifest)}\n`);
      } else {
        const warnNote =
          manifest.totals.softWarnCount > 0
            ? `, ${manifest.totals.softWarnCount} soft-warn >=80% [${manifest.totals.softWarnChannels.join(', ')}]`
            : '';
        process.stdout.write(
          `[build:channels] ${manifest.compiler}${manifest.esbuildVersion ? `@${manifest.esbuildVersion}` : ''}: ${manifest.channelCount} channels built in ${manifest.timingsMs.total}ms (transform ${manifest.timingsMs.transform}ms) -> saved ${manifest.totals.savedBytes} B (${manifest.totals.savedKiB} KiB, ${manifest.totals.savedPct}%), ${manifest.totals.overBudgetCount} over-budget${warnNote} -> ${path.relative(DEFAULT_ROOT_DIR, outDir)}\n`
        );
      }
      if (manifest.totals.overBudgetCount > 0) process.exit(1);
    })
    .catch((err) => {
      process.stderr.write(`[build:channels] ERROR: ${err?.stack || err}\n`);
      process.exit(1);
    });
}
