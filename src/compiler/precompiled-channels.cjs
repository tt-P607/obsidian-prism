// Zero-dependency read-only consumer and integrity verifier for precompiled channel bundles
// emitted by scripts/build-channels.mjs (dist/precompiled-channels/manifest.json + <id>.js).
// Law 1 invariant: never imports esbuild or any external package; gracefully reports cache miss
// whenever precompiled outputs are absent, stale, version-mismatched, or tampered.
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { extractTaggedChannelHash } = require('../channels/channel-spec.cjs');
const { listSelfFingerprintFiles } = require('./bundle-source-stats.cjs');
const { decodeSimpleJsString, decodeSimpleTemplateBody } = require('./js-serializer.cjs');
const { tokenizeJs } = require('./js-tokenizer.cjs');

const DEFAULT_PRECOMPILED_REL = path.join('dist', 'precompiled-channels');
const SAFE_CHANNEL_FILE_RE = /^[A-Za-z0-9._-]+\.js$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

const DYNAMIC_SERVER_META_CHANNELS = Object.freeze(new Set(['omni', 'sidebar']));
const DYNAMIC_USER_DATA_CHANNELS = Object.freeze(new Set(['projectPartitions', 'themePack', 'customAssets']));
const FULL_CONFIG_SIGNATURE_CHANNELS = Object.freeze(new Set(['ch1', 'inlineDiff', 'prismDock', 'themePack']));
const EXTRA_SIGNATURE_CONFIG_KEYS = Object.freeze({
  ch1: ['perfModeExplicit', 'perfModeAuto', '__pmAuto'],
  thought: ['thoughtViewMode', 'translateTitles', 'translateToolSummaries', 'proxyMode', 'language', 'lang'],
  contextMenu: ['codexFlow', 'lang'],
  effortSlider: ['effortSlider', 'effortMemoryMap'],
  promptEnhancer: ['features', 'lang'],
  contextGuard: ['features', 'hiddenDockTabs', 'lang'],
  periodicPicker: ['effortMemoryMap', 'lang'],
  sidebar: ['lang'],
  hostI18n: ['lang'],
  swarmI18n: ['lang'],
  settings: ['lang'],
  homeStudio: ['lang'],
  telemetry: ['lang'],
  projectPartitions: ['lang'],
  customAssets: ['lang'],
  composerDrafts: ['lang'],
  codexFlow: ['lang'],
  sideStage: ['lang'],
});
const EXTRA_SOURCE_DIGEST_FILES = Object.freeze({
  thought: ['vendor/thought-translator/thought-settings-i18n-ru.js'],
  workbenchEnhancer: ['vendor/workbench/overlay-scrollbar-clip.js'],
  hostI18n: ['vendor/host-i18n/zh-TW.json'],
  swarmI18n: ['vendor/host-i18n/swarm-zh-TW.json'],
  homeStudio: ['i18n-locales.js'],
});

function resolvePrecompiledDir(rootDir, overrideDir = null) {
  if (typeof overrideDir === 'string' && overrideDir.trim()) {
    return path.resolve(overrideDir.trim());
  }
  const base = typeof rootDir === 'string' && rootDir.trim() ? path.resolve(rootDir.trim()) : path.resolve(__dirname, '..', '..');
  return path.join(base, DEFAULT_PRECOMPILED_REL);
}

function readPrecompiledManifest(precompiledDir) {
  if (!precompiledDir || typeof precompiledDir !== 'string') return null;
  const manifestPath = path.join(precompiledDir, 'manifest.json');
  try {
    if (!fs.existsSync(manifestPath)) return null;
    const raw = fs.readFileSync(manifestPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.schemaVersion !== 1 || !Array.isArray(parsed.channels)) return null;
    return parsed;
  } catch {
    return null;
  }
}

const NON_CALL_PAREN_PREV_KW = new Set([
  'return', 'throw', 'case', 'delete', 'void', 'typeof', 'instanceof', 'in', 'of',
  'new', 'yield', 'await', 'else', 'do',
]);

function decodeStaticPropertyKeyAt(sig, idx) {
  const tk = sig[idx];
  if (!tk || tk.type !== 'lit') return null;
  if (tk.val[0] === "'" || tk.val[0] === '"') {
    const val = decodeSimpleJsString(tk.val);
    return val === null ? null : { value: val, endIdx: idx };
  }
  if (tk.val === '`') {
    const bodyTk = sig[idx + 1];
    if (bodyTk && bodyTk.type === 'lit' && bodyTk.val.endsWith('`') && !bodyTk.val.endsWith('${')) {
      const val = decodeSimpleTemplateBody(bodyTk.val.slice(0, -1));
      return val === null ? null : { value: val, endIdx: idx + 1 };
    }
  }
  return null;
}

function isCallOrTaggedStart(sig, idx) {
  const tk = sig[idx];
  if (!tk) return false;
  if (tk.type === 'punc' && tk.val === '(') return true;
  if (tk.type === 'punc' && tk.val === '?.' && sig[idx + 1]?.type === 'punc' && sig[idx + 1]?.val === '(') return true;
  if (tk.type === 'lit' && tk.val === '`') return true;
  return false;
}

function findMatchingOpenParen(sig, closeIdx) {
  let depth = 0;
  for (let i = closeIdx; i >= 0; i -= 1) {
    const tk = sig[i];
    if (tk.type === 'punc' && tk.val === ')') depth += 1;
    else if (tk.type === 'punc' && tk.val === '(') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function isGroupingParen(sig, openIdx) {
  if (openIdx <= 0) return true;
  const prev = sig[openIdx - 1];
  if (!prev) return true;
  if (prev.type === 'id') return NON_CALL_PAREN_PREV_KW.has(prev.val);
  if (prev.type === 'punc') {
    return prev.val !== ')' && prev.val !== ']';
  }
  // Literals ending in `${` open an interpolation expression, so `(` immediately after is grouping.
  if (prev.type === 'lit') return prev.val.endsWith('${');
  return true;
}

function isInvokedAfterExpr(sig, endIdx) {
  let nextIdx = endIdx + 1;
  if (isCallOrTaggedStart(sig, nextIdx)) return true;
  while (sig[nextIdx]?.type === 'punc' && sig[nextIdx]?.val === ')') {
    const openIdx = findMatchingOpenParen(sig, nextIdx);
    if (openIdx < 0 || !isGroupingParen(sig, openIdx)) return false;
    nextIdx += 1;
    if (isCallOrTaggedStart(sig, nextIdx)) return true;
  }
  return false;
}

function hasPrecedingNewOperator(sig, memberStartIdx) {
  let k = memberStartIdx - 1;
  let depth = 0;
  while (k >= 0) {
    const tk = sig[k];
    if (tk.type === 'punc' && (tk.val === ')' || tk.val === ']')) {
      depth += 1;
      k -= 1;
      continue;
    }
    if (tk.type === 'punc' && (tk.val === '(' || tk.val === '[')) {
      if (depth === 0) {
        if (tk.val === '(' && isGroupingParen(sig, k)) {
          k -= 1;
          continue;
        }
        return false;
      }
      depth -= 1;
      k -= 1;
      continue;
    }
    if (depth > 0) {
      k -= 1;
      continue;
    }
    if (tk.type === 'id' && tk.val === 'new') return true;
    if (tk.type === 'id' || (tk.type === 'punc' && (tk.val === '.' || tk.val === '?.'))) {
      k -= 1;
      continue;
    }
    return false;
  }
  return false;
}

function detectForbiddenEvalConstructs(jsCode) {
  const src = String(jsCode || '');
  const sig = tokenizeJs(src).filter((tk) => tk.type !== 'ws' && tk.type !== 'nl');
  let hasEvalCall = false;
  let hasNewFunction = false;

  for (let i = 0; i < sig.length; i += 1) {
    const tk = sig[i];

    // 1) Identifier `eval` invoked directly, optionally, via tagged template, or via grouping/comma parens
    if (tk.type === 'id' && tk.val === 'eval') {
      if (isInvokedAfterExpr(sig, i)) {
        hasEvalCall = true;
      }
    }

    // 2) Identifier `Function` invoked (with or without `new`, member chains, grouping parens, or tagged templates)
    //    or constructed via `new ... Function`
    if (tk.type === 'id' && tk.val === 'Function') {
      if (isInvokedAfterExpr(sig, i) || hasPrecedingNewOperator(sig, i)) {
        hasNewFunction = true;
      }
    }

    // 3) Bracket property access `['eval']` / `["eval"]` / ``[`eval`]`` / `['Function']` / `["Function"]` / ``[`Function`]``
    if (tk.type === 'punc' && tk.val === '[') {
      const decoded = decodeStaticPropertyKeyAt(sig, i + 1);
      const closeBracketIdx = decoded ? decoded.endIdx + 1 : -1;
      if (
        decoded &&
        sig[closeBracketIdx]?.type === 'punc' &&
        sig[closeBracketIdx]?.val === ']'
      ) {
        if (decoded.value === 'eval') {
          if (isInvokedAfterExpr(sig, closeBracketIdx) || hasPrecedingNewOperator(sig, i)) {
            hasEvalCall = true;
          }
        } else if (decoded.value === 'Function') {
          if (isInvokedAfterExpr(sig, closeBracketIdx) || hasPrecedingNewOperator(sig, i)) {
            hasNewFunction = true;
          }
        }
      }
    }

    if (hasEvalCall && hasNewFunction) break;
  }

  return { hasEvalCall, hasNewFunction, clean: !hasEvalCall && !hasNewFunction };
}

function computeCompilerSelfDigest(rootDir) {
  const h = crypto.createHash('sha256');
  for (const item of listSelfFingerprintFiles(rootDir)) {
    h.update(`self:${item.rel}\0`);
    if (!fs.existsSync(item.fullPath)) {
      h.update('MISSING\0');
      continue;
    }
    const buf = fs.readFileSync(item.fullPath);
    h.update(`len:${buf.length}\0`);
    h.update(buf);
    h.update('\0');
  }
  return h.digest('hex');
}

function computeChannelSourceDigest(rootDir, pluginVersion, id, fileRels, selfDigest) {
  const h = crypto.createHash('sha256');
  h.update(`precompiled-src:v1\0${pluginVersion}\0${id}\0${selfDigest}\0`);
  for (const rel of fileRels || []) {
    const abs = path.join(rootDir, ...String(rel).split('/'));
    h.update(`file:${rel}\0`);
    if (!fs.existsSync(abs)) {
      h.update('MISSING\0');
      continue;
    }
    const buf = fs.readFileSync(abs);
    h.update(`len:${buf.length}\0`);
    h.update(buf);
    h.update('\0');
  }
  return h.digest('hex');
}

function normalizeRuntimeConfigSlice(configKeys, config) {
  const keys = Array.isArray(configKeys) ? [...new Set(configKeys.map((k) => String(k)))].sort() : [];
  const slice = {};
  if (config && typeof config === 'object' && !Array.isArray(config)) {
    for (const k of keys) {
      if (Object.prototype.hasOwnProperty.call(config, k)) {
        slice[k] = config[k];
      }
    }
  }
  return slice;
}

function computeChannelRuntimeSignature({
  id = '',
  locale = '',
  configKeys = [],
  config = null,
  staticCompatible = false,
  requiresDynamicServerMeta = false,
  requiresDynamicUserData = false,
} = {}) {
  const payload = {
    id: String(id || ''),
    locale: String(locale || ''),
    staticCompatible: Boolean(staticCompatible),
    requiresDynamicServerMeta: Boolean(requiresDynamicServerMeta),
    requiresDynamicUserData: Boolean(requiresDynamicUserData),
    configSlice: staticCompatible ? {} : normalizeRuntimeConfigSlice(configKeys, config),
  };
  return crypto
    .createHash('sha256')
    .update('precompiled-rt:v1\0')
    .update(JSON.stringify(payload))
    .digest('hex');
}

function computeManifestSourceHash(channels) {
  return crypto
    .createHash('sha256')
    .update(
      (Array.isArray(channels) ? channels : [])
        .map((c) => `${c && c.id ? String(c.id) : ''}:${String((c && c.sourceHash) || '').toLowerCase()}`)
        .join('\n'),
      'utf8'
    )
    .digest('hex');
}

function loadVerifiedPrecompiledChannel(
  channelId,
  {
    rootDir = null,
    precompiledDir = null,
    expectedCodeHash = '',
    expectedSourceHash = '',
    expectedSha256 = '',
    expectedPluginVersion = '',
    expectedLocale = '',
    expectedRuntimeSignature = '',
    expectedConfig = null,
    requireStaticCompatible = false,
    _allowIntegrityOnly = false,
  } = {}
) {
  const id = String(channelId || '').trim();
  if (!id) return { hit: false, reason: 'empty_channel_id' };

  const dir = resolvePrecompiledDir(rootDir, precompiledDir);
  const manifest = readPrecompiledManifest(dir);
  if (!manifest) return { hit: false, reason: 'manifest_missing_or_invalid' };

  if (expectedPluginVersion && String(manifest.pluginVersion || '') !== String(expectedPluginVersion)) {
    return { hit: false, reason: 'plugin_version_mismatch' };
  }

  const matchingEntries = manifest.channels.filter((ch) => ch && ch.id === id);
  if (matchingEntries.length === 0) return { hit: false, reason: 'channel_not_listed' };
  if (matchingEntries.length > 1) return { hit: false, reason: 'duplicate_channel_id' };
  const entry = matchingEntries[0];

  const fileName = String(entry.file || '');
  if (!SAFE_CHANNEL_FILE_RE.test(fileName)) {
    return { hit: false, reason: 'unsafe_channel_filename' };
  }
  const expectedSha = String(entry.sha256 || '').toLowerCase();
  if (!SHA256_HEX_RE.test(expectedSha)) {
    return { hit: false, reason: 'invalid_manifest_sha256' };
  }
  const entrySourceHash = String(entry.sourceHash || '').toLowerCase();
  if (!SHA256_HEX_RE.test(entrySourceHash)) {
    return { hit: false, reason: 'invalid_manifest_sourcehash' };
  }
  const entryRuntimeSig = String(entry.runtimeSignature || '').toLowerCase();
  if (!SHA256_HEX_RE.test(entryRuntimeSig)) {
    return { hit: false, reason: 'invalid_manifest_runtime_signature' };
  }

  const filePath = path.join(dir, fileName);
  let expr = '';
  try {
    if (!fs.existsSync(filePath)) return { hit: false, reason: 'channel_file_missing' };
    expr = fs.readFileSync(filePath, 'utf8');
  } catch {
    return { hit: false, reason: 'channel_file_unreadable' };
  }

  const actualSha = crypto.createHash('sha256').update(expr, 'utf8').digest('hex');
  if (actualSha !== expectedSha) {
    return { hit: false, reason: 'sha256_mismatch' };
  }
  if (expectedSha256 && actualSha !== String(expectedSha256).toLowerCase()) {
    return { hit: false, reason: 'expected_sha256_mismatch' };
  }
  if (expectedSourceHash && entrySourceHash !== String(expectedSourceHash).toLowerCase()) {
    return { hit: false, reason: 'expected_sourcehash_mismatch' };
  }

  const taggedHash = extractTaggedChannelHash(expr);
  const manifestCodeHash = String(entry.codeHash || '');
  if (manifestCodeHash !== taggedHash) {
    return { hit: false, reason: 'manifest_codehash_mismatch' };
  }
  if (expectedCodeHash && (!taggedHash || taggedHash !== String(expectedCodeHash))) {
    return { hit: false, reason: 'expected_codehash_mismatch' };
  }
  // Fail-closed: untagged channels (e.g. ch1 with no /*#h:...*/ header) must pin sourceHash or sha256.
  if (!taggedHash && !expectedSourceHash && !expectedSha256) {
    return { hit: false, reason: 'untagged_requires_source_or_sha256' };
  }

  const entryStatic = entry.staticCompatible === true;
  if (requireStaticCompatible && !entryStatic) {
    return { hit: false, reason: 'channel_not_static_compatible' };
  }
  const hasDynamicRuntimeData =
    entry.requiresDynamicServerMeta === true ||
    entry.requiresDynamicUserData === true ||
    DYNAMIC_SERVER_META_CHANNELS.has(id) ||
    DYNAMIC_USER_DATA_CHANNELS.has(id);
  if (!_allowIntegrityOnly && hasDynamicRuntimeData) {
    return { hit: false, reason: 'requires_dynamic_runtime_data' };
  }
  const entryLocale = String(entry.buildLocale || manifest.buildLocale || '');
  if (expectedLocale && entryLocale !== String(expectedLocale)) {
    return { hit: false, reason: 'locale_mismatch' };
  }
  const hasExpectedConfig = Boolean(expectedConfig && typeof expectedConfig === 'object' && !Array.isArray(expectedConfig));
  if (!_allowIntegrityOnly && !entryStatic && !expectedRuntimeSignature && !hasExpectedConfig) {
    return { hit: false, reason: 'non_static_requires_runtime_binding' };
  }
  if (expectedRuntimeSignature && entryRuntimeSig !== String(expectedRuntimeSignature).toLowerCase()) {
    return { hit: false, reason: 'runtime_signature_mismatch' };
  }
  if (hasExpectedConfig && !entryStatic) {
    const computedSig = computeChannelRuntimeSignature({
      id,
      locale: expectedLocale || entryLocale,
      configKeys: Array.isArray(entry.configKeys) ? entry.configKeys : [],
      config: expectedConfig,
      staticCompatible: false,
      requiresDynamicServerMeta: Boolean(entry.requiresDynamicServerMeta),
      requiresDynamicUserData: Boolean(entry.requiresDynamicUserData),
    });
    if (computedSig !== entryRuntimeSig) {
      return { hit: false, reason: 'runtime_signature_mismatch' };
    }
  }

  return {
    hit: true,
    id,
    file: fileName,
    expr,
    bytes: Buffer.byteLength(expr, 'utf8'),
    sha256: actualSha,
    sourceHash: entrySourceHash,
    codeHash: taggedHash,
    runtimeSignature: entryRuntimeSig,
    staticCompatible: entryStatic,
    buildLocale: entryLocale,
    compiler: String(manifest.compiler || 'unknown'),
    esbuildVersion: manifest.esbuildVersion || null,
    pluginVersion: String(manifest.pluginVersion || ''),
  };
}

function verifyPrecompiledChannelSet({
  rootDir = null,
  precompiledDir = null,
  expectedPluginVersion = '',
  expectedLocale = '',
} = {}) {
  const dir = resolvePrecompiledDir(rootDir, precompiledDir);
  const manifest = readPrecompiledManifest(dir);
  if (!manifest) {
    return { ok: false, reason: 'manifest_missing_or_invalid', verifiedCount: 0, totalCount: 0, failed: [] };
  }
  if (!Number.isInteger(manifest.channelCount) || manifest.channels.length !== manifest.channelCount) {
    return {
      ok: false,
      reason: 'channel_count_mismatch',
      verifiedCount: 0,
      totalCount: manifest.channels.length,
      failed: [],
    };
  }
  if (expectedPluginVersion && String(manifest.pluginVersion || '') !== String(expectedPluginVersion)) {
    return {
      ok: false,
      reason: 'plugin_version_mismatch',
      verifiedCount: 0,
      totalCount: manifest.channels.length,
      failed: [],
    };
  }
  const topSourceHash = String(manifest.sourceHash || '').toLowerCase();
  if (!SHA256_HEX_RE.test(topSourceHash) || topSourceHash !== computeManifestSourceHash(manifest.channels)) {
    return {
      ok: false,
      reason: 'manifest_sourcehash_mismatch',
      verifiedCount: 0,
      totalCount: manifest.channels.length,
      failed: [],
    };
  }

  const failed = [];
  const seenIds = new Set();
  let verifiedCount = 0;
  for (const ch of manifest.channels) {
    const id = ch && ch.id ? String(ch.id).trim() : '';
    if (!id) {
      failed.push({ id: '', reason: 'empty_channel_id' });
      continue;
    }
    if (seenIds.has(id)) {
      failed.push({ id, reason: 'duplicate_channel_id' });
      continue;
    }
    seenIds.add(id);
    const res = loadVerifiedPrecompiledChannel(id, {
      precompiledDir: dir,
      expectedPluginVersion,
      expectedLocale,
      expectedSourceHash: ch && typeof ch.sourceHash === 'string' ? ch.sourceHash : '',
      expectedSha256: ch && typeof ch.sha256 === 'string' ? ch.sha256 : '',
      expectedRuntimeSignature: ch && typeof ch.runtimeSignature === 'string' ? ch.runtimeSignature : '',
      _allowIntegrityOnly: true,
    });
    if (res.hit) {
      verifiedCount += 1;
    } else {
      failed.push({ id, reason: res.reason });
    }
  }

  return {
    ok: failed.length === 0 && verifiedCount === manifest.channels.length && verifiedCount === manifest.channelCount && verifiedCount > 0,
    compiler: String(manifest.compiler || 'unknown'),
    esbuildVersion: manifest.esbuildVersion || null,
    pluginVersion: String(manifest.pluginVersion || ''),
    buildLocale: String(manifest.buildLocale || ''),
    sourceHash: topSourceHash,
    verifiedCount,
    totalCount: manifest.channels.length,
    failed,
  };
}

module.exports = {
  DEFAULT_PRECOMPILED_REL,
  DYNAMIC_SERVER_META_CHANNELS,
  DYNAMIC_USER_DATA_CHANNELS,
  FULL_CONFIG_SIGNATURE_CHANNELS,
  EXTRA_SIGNATURE_CONFIG_KEYS,
  EXTRA_SOURCE_DIGEST_FILES,
  resolvePrecompiledDir,
  readPrecompiledManifest,
  detectForbiddenEvalConstructs,
  computeCompilerSelfDigest,
  computeChannelSourceDigest,
  computeManifestSourceHash,
  computeChannelRuntimeSignature,
  loadVerifiedPrecompiledChannel,
  verifyPrecompiledChannelSet,
};
