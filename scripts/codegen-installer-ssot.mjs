#!/usr/bin/env node
// Deterministic build-time SSOT code generator for Windows C# and macOS Swift installers.
// Zero external dependencies (Node.js built-ins only). Strict UTF-8 (no BOM) + LF output.
//
// Sources of truth:
//   - package.json (version -> PluginVersion, PluginNumericVersion)
//   - src/platform/install-manifest.cjs (PURGE_DATA_FILES, PROTECTED_USER_PATHS, USER_OWNED_ASSET_PATHS)
//   - src/config/schema.cjs (CONFIG_SCHEMA, DEFAULT_CONFIG, DEFAULT_FEATURES, FRESH_INSTALL_CONFIG_VERSION)
//
// Usage:
//   node scripts/codegen-installer-ssot.mjs --write   (default)
//   node scripts/codegen-installer-ssot.mjs --check   (CI drift gate; exits 1 on mismatch)

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const CS_OUT_REL = 'installer/common/GeneratedSsot.g.cs';
const SWIFT_OUT_REL = 'installer/macos/Common/GeneratedSsot.g.swift';

function escapeLiteral(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t')
    .replace(/\0/g, '\\0');
}

function q(value) {
  return `"${escapeLiteral(value)}"`;
}

function extractSsotModel(rootDir = ROOT_DIR) {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const pluginVersion = String(pkg?.version || '').trim().replace(/^v/i, '');
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/.test(pluginVersion)) {
    throw new Error(`Invalid package.json#version for installer SSOT: "${pkg?.version}"`);
  }
  const pluginNumericVersion = pluginVersion.split('-')[0];
  const manifest = require(path.join(rootDir, 'src', 'platform', 'install-manifest.cjs'));
  const schema = require(path.join(rootDir, 'src', 'config', 'schema.cjs'));

  const cfgEntries = Object.entries(schema.CONFIG_SCHEMA);
  const canonicalLangValues = [...schema.CONFIG_SCHEMA.language.values];
  const onOffValues = ['on', 'off'];
  const autoOnOffValues = ['auto', 'on', 'off'];

  const langJoined = canonicalLangValues.join(',');
  const autoJoined = autoOnOffValues.join(',');
  const onOffJoined = onOffValues.join(',');

  const enumSchemaSpecs = [];
  const boolSchemaDefaultTrueKeys = [];
  const boolSchemaDefaultFalseKeys = [];
  const stringSchemaKeys = [];
  const strictOnBoolKeys = [];
  const notOffBoolKeys = [];
  const boolToOnOffKeys = [];
  const stringAliasPairs = [];
  const boolOnOffAliasPairs = [];
  const legacyValueMaps = [];

  for (const [key, spec] of cfgEntries) {
    if (!spec.optional) {
      if (spec.type === 'enum' && Array.isArray(spec.values)) {
        const joined = spec.values.join(',');
        const encoded = joined === langJoined ? 'L' : (joined === autoJoined ? 'A' : (joined === onOffJoined ? 'O' : joined));
        enumSchemaSpecs.push([key, String(spec.default), encoded]);
      } else if (spec.type === 'boolean') {
        if (spec.default === true) boolSchemaDefaultTrueKeys.push(key);
        else boolSchemaDefaultFalseKeys.push(key);
      } else if (spec.type === 'string') {
        stringSchemaKeys.push(key);
      }
    }
    if (spec.stringBoolMode === 'strictOn') strictOnBoolKeys.push(key);
    else if (spec.stringBoolMode === 'notOff') notOffBoolKeys.push(key);
    if (spec.coerceBoolToOnOff) boolToOnOffKeys.push(key);
    if (spec.aliasPair && spec.aliasKind === 'string') stringAliasPairs.push([key, spec.aliasPair]);
    else if (spec.aliasPair && spec.aliasKind === 'boolOnOff') boolOnOffAliasPairs.push([key, spec.aliasPair]);
    if (spec.legacyMap && typeof spec.legacyMap === 'object') {
      for (const [fromVal, toVal] of Object.entries(spec.legacyMap)) {
        legacyValueMaps.push([key, String(fromVal), String(toVal)]);
      }
    }
  }

  return {
    pluginVersion,
    pluginNumericVersion,
    purgeDataFiles: [...manifest.PURGE_DATA_FILES],
    protectedUserPaths: [...manifest.PROTECTED_USER_PATHS],
    userOwnedAssetPaths: [...manifest.USER_OWNED_ASSET_PATHS],
    canonicalLangValues,
    onOffValues,
    autoOnOffValues,
    strictOnBoolKeys,
    notOffBoolKeys,
    boolToOnOffKeys,
    enumSchemaSpecs,
    boolSchemaDefaultTrueKeys,
    boolSchemaDefaultFalseKeys,
    stringSchemaKeys,
    stringAliasPairs,
    boolOnOffAliasPairs,
    legacyValueMaps,
    freshInstallConfigVersion: Number(schema.FRESH_INSTALL_CONFIG_VERSION),
    defaultThemeId: String(schema.DEFAULT_CONFIG.themeId),
    defaultPollIntervalMs: Number(schema.DEFAULT_CONFIG.pollIntervalMs),
    defaultConfigVersion: Number(schema.DEFAULT_CONFIG.configVersion),
    defaultFeatureKeys: Object.keys(schema.DEFAULT_FEATURES),
  };
}

function formatCsStringArray(indent, name, items) {
  const lines = [`${indent}public static readonly string[] ${name} = new string[]`, `${indent}{`];
  for (const item of items) {
    lines.push(`${indent}    ${q(item)},`);
  }
  lines.push(`${indent}};`);
  return lines.join('\n');
}

function formatCsStringPairs(indent, name, pairs) {
  const lines = [`${indent}public static readonly string[][] ${name} = new string[][]`, `${indent}{`];
  for (const pair of pairs) {
    lines.push(`${indent}    new string[] { ${pair.map(q).join(', ')} },`);
  }
  lines.push(`${indent}};`);
  return lines.join('\n');
}

function renderCSharp(model) {
  const enumLines = model.enumSchemaSpecs.map(
    ([k, def, spec]) => `            { ${q(k)}, ${q(def)}, ${q(spec)} },`
  );
  return [
    '// <auto-generated>',
    '// Generated by scripts/codegen-installer-ssot.mjs from:',
    '//   - package.json',
    '//   - src/platform/install-manifest.cjs',
    '//   - src/config/schema.cjs',
    '// Do not edit manually. Run: node scripts/codegen-installer-ssot.mjs --write',
    '// </auto-generated>',
    '',
    'namespace AgyClaudeStyle.Installer',
    '{',
    '    internal static class GeneratedSsot',
    '    {',
    `        public const string PluginVersion = ${q(model.pluginVersion)};`,
    `        public const string PluginNumericVersion = ${q(model.pluginNumericVersion)};`,
    `        public const int FreshInstallConfigVersion = ${model.freshInstallConfigVersion};`,
    `        public const string DefaultThemeId = ${q(model.defaultThemeId)};`,
    `        public const long DefaultPollIntervalMs = ${model.defaultPollIntervalMs}L;`,
    `        public const long DefaultConfigVersion = ${model.defaultConfigVersion}L;`,
    '',
    formatCsStringArray('        ', 'PurgeDataFiles', model.purgeDataFiles),
    '',
    formatCsStringArray('        ', 'ProtectedUserPaths', model.protectedUserPaths),
    '',
    formatCsStringArray('        ', 'UserOwnedAssetPaths', model.userOwnedAssetPaths),
    '',
    formatCsStringArray('        ', 'CanonicalLangValues', model.canonicalLangValues),
    '',
    formatCsStringArray('        ', 'OnOffValues', model.onOffValues),
    '',
    formatCsStringArray('        ', 'AutoOnOffValues', model.autoOnOffValues),
    '',
    formatCsStringArray('        ', 'StrictOnBoolKeys', model.strictOnBoolKeys),
    '',
    formatCsStringArray('        ', 'NotOffBoolKeys', model.notOffBoolKeys),
    '',
    formatCsStringArray('        ', 'BoolToOnOffKeys', model.boolToOnOffKeys),
    '',
    '        public static readonly string[,] EnumSchemaSpecs = new string[,]',
    '        {',
    ...enumLines,
    '        };',
    '',
    formatCsStringArray('        ', 'BoolSchemaDefaultTrueKeys', model.boolSchemaDefaultTrueKeys),
    '',
    formatCsStringArray('        ', 'BoolSchemaDefaultFalseKeys', model.boolSchemaDefaultFalseKeys),
    '',
    formatCsStringArray('        ', 'StringSchemaKeys', model.stringSchemaKeys),
    '',
    formatCsStringPairs('        ', 'StringAliasPairs', model.stringAliasPairs),
    '',
    formatCsStringPairs('        ', 'BoolOnOffAliasPairs', model.boolOnOffAliasPairs),
    '',
    formatCsStringPairs('        ', 'LegacyValueMaps', model.legacyValueMaps),
    '',
    formatCsStringArray('        ', 'DefaultFeatureKeys', model.defaultFeatureKeys),
    '    }',
    '}',
    '',
  ].join('\n');
}

function formatSwiftStringArray(indent, name, items) {
  const lines = [`${indent}static let ${name}: [String] = [`];
  for (const item of items) {
    lines.push(`${indent}    ${q(item)},`);
  }
  lines.push(`${indent}]`);
  return lines.join('\n');
}

function formatSwiftTuples(indent, name, typeAnnotation, tuples) {
  const lines = [`${indent}static let ${name}: ${typeAnnotation} = [`];
  for (const tuple of tuples) {
    lines.push(`${indent}    (${tuple.map(q).join(', ')}),`);
  }
  lines.push(`${indent}]`);
  return lines.join('\n');
}

function renderSwift(model) {
  return [
    '// <auto-generated>',
    '// Generated by scripts/codegen-installer-ssot.mjs from:',
    '//   - package.json',
    '//   - src/platform/install-manifest.cjs',
    '//   - src/config/schema.cjs',
    '// Do not edit manually. Run: node scripts/codegen-installer-ssot.mjs --write',
    '// </auto-generated>',
    '',
    'import Foundation',
    '',
    'enum GeneratedSsot {',
    `    static let pluginVersion: String = ${q(model.pluginVersion)}`,
    `    static let pluginNumericVersion: String = ${q(model.pluginNumericVersion)}`,
    `    static let freshInstallConfigVersion: Int64 = ${model.freshInstallConfigVersion}`,
    `    static let defaultThemeId: String = ${q(model.defaultThemeId)}`,
    `    static let defaultPollIntervalMs: Int64 = ${model.defaultPollIntervalMs}`,
    `    static let defaultConfigVersion: Int64 = ${model.defaultConfigVersion}`,
    '',
    formatSwiftStringArray('    ', 'purgeDataFiles', model.purgeDataFiles),
    '',
    formatSwiftStringArray('    ', 'protectedUserPaths', model.protectedUserPaths),
    '',
    formatSwiftStringArray('    ', 'userOwnedAssetPaths', model.userOwnedAssetPaths),
    '',
    formatSwiftStringArray('    ', 'canonicalLangValues', model.canonicalLangValues),
    '',
    formatSwiftStringArray('    ', 'onOffValues', model.onOffValues),
    '',
    formatSwiftStringArray('    ', 'autoOnOffValues', model.autoOnOffValues),
    '',
    formatSwiftStringArray('    ', 'strictOnBoolKeys', model.strictOnBoolKeys),
    '',
    formatSwiftStringArray('    ', 'notOffBoolKeys', model.notOffBoolKeys),
    '',
    formatSwiftStringArray('    ', 'boolToOnOffKeys', model.boolToOnOffKeys),
    '',
    formatSwiftTuples('    ', 'enumSchemaSpecs', '[(String, String, String)]', model.enumSchemaSpecs),
    '',
    formatSwiftStringArray('    ', 'boolSchemaDefaultTrueKeys', model.boolSchemaDefaultTrueKeys),
    '',
    formatSwiftStringArray('    ', 'boolSchemaDefaultFalseKeys', model.boolSchemaDefaultFalseKeys),
    '',
    formatSwiftStringArray('    ', 'stringSchemaKeys', model.stringSchemaKeys),
    '',
    formatSwiftTuples('    ', 'stringAliasPairs', '[(String, String)]', model.stringAliasPairs),
    '',
    formatSwiftTuples('    ', 'boolOnOffAliasPairs', '[(String, String)]', model.boolOnOffAliasPairs),
    '',
    formatSwiftTuples('    ', 'legacyValueMaps', '[(String, String, String)]', model.legacyValueMaps),
    '',
    formatSwiftStringArray('    ', 'defaultFeatureKeys', model.defaultFeatureKeys),
    '}',
    '',
  ].join('\n');
}

function generateArtifacts(rootDir = ROOT_DIR) {
  const model = extractSsotModel(rootDir);
  return {
    model,
    files: [
      { relPath: CS_OUT_REL, content: renderCSharp(model) },
      { relPath: SWIFT_OUT_REL, content: renderSwift(model) },
    ],
  };
}

function runCodegen({ rootDir = ROOT_DIR, outDir = rootDir, check = false } = {}) {
  const startedAt = performance.now();
  const { model, files } = generateArtifacts(rootDir);
  const drifted = [];
  const written = [];

  for (const file of files) {
    const absPath = path.join(outDir, file.relPath);
    const expectedBuf = Buffer.from(file.content, 'utf8');
    if (check) {
      if (!fs.existsSync(absPath)) {
        drifted.push(`${file.relPath}: missing`);
        continue;
      }
      const actualBuf = fs.readFileSync(absPath);
      if (actualBuf.length >= 3 && actualBuf[0] === 0xef && actualBuf[1] === 0xbb && actualBuf[2] === 0xbf) {
        drifted.push(`${file.relPath}: contains UTF-8 BOM`);
      } else if (actualBuf.includes(0x0d)) {
        drifted.push(`${file.relPath}: contains CRLF line endings`);
      } else if (!actualBuf.equals(expectedBuf)) {
        drifted.push(`${file.relPath}: out of sync with SSOT sources`);
      }
    } else {
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      const needsWrite = !fs.existsSync(absPath) || !fs.readFileSync(absPath).equals(expectedBuf);
      if (needsWrite) {
        fs.writeFileSync(absPath, expectedBuf);
        written.push(file.relPath);
      }
    }
  }

  const elapsedMs = Number((performance.now() - startedAt).toFixed(2));
  return {
    ok: drifted.length === 0,
    check,
    drifted,
    written,
    elapsedMs,
    counts: {
      purgeDataFiles: model.purgeDataFiles.length,
      protectedUserPaths: model.protectedUserPaths.length,
      userOwnedAssetPaths: model.userOwnedAssetPaths.length,
      enumSchemaSpecs: model.enumSchemaSpecs.length,
      boolTrue: model.boolSchemaDefaultTrueKeys.length,
      boolFalse: model.boolSchemaDefaultFalseKeys.length,
      stringKeys: model.stringSchemaKeys.length,
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const write = args.includes('--write');
  if (check && write) {
    console.error('[codegen-installer-ssot] Cannot combine --check and --write');
    process.exit(2);
  }
  const res = runCodegen({ check });
  if (check) {
    if (!res.ok) {
      console.error(`[codegen-installer-ssot] DRIFT DETECTED (${res.elapsedMs}ms):`);
      for (const line of res.drifted) console.error(`  - ${line}`);
      console.error('Run: node scripts/codegen-installer-ssot.mjs --write');
      process.exit(1);
    }
    console.log(
      `[codegen-installer-ssot] OK (${res.elapsedMs}ms): ` +
      `purge=${res.counts.purgeDataFiles}, protected=${res.counts.protectedUserPaths}, ` +
      `enums=${res.counts.enumSchemaSpecs}, bool=${res.counts.boolTrue}+${res.counts.boolFalse}, str=${res.counts.stringKeys}`
    );
  } else {
    console.log(
      `[codegen-installer-ssot] Wrote ${res.written.length} file(s) in ${res.elapsedMs}ms ` +
      `(purge=${res.counts.purgeDataFiles}, protected=${res.counts.protectedUserPaths}, enums=${res.counts.enumSchemaSpecs})`
    );
  }
}

export {
  CS_OUT_REL,
  SWIFT_OUT_REL,
  extractSsotModel,
  renderCSharp,
  renderSwift,
  generateArtifacts,
  runCodegen,
};
