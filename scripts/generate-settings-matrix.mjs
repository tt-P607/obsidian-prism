#!/usr/bin/env node
// Dev-only reusable Settings Validity Matrix generator (zero runtime deps, zero network, zero private paths).
// Verifies all 100 CONFIG_SCHEMA keys across 6 ends: schema, dock-store, dock-meta, config.example.json,
// C# GeneratedSsot.g.cs, Swift GeneratedSsot.g.swift + CdpClient.swift, plus UI routes, titles, reset policies,
// external-theme capability yield, and channel bindings.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');

function loadDockSandbox(rootDir, dockMeta) {
  const dockDir = path.join(rootDir, 'vendor', 'prism-dock');
  const i18nFiles = [
    'dock-i18n-cjk.js',
    'dock-i18n-latin.js',
    'dock-i18n-v2-cjk.js',
    'dock-i18n-v2-latin.js',
    'dock-i18n-v2-vi.js',
    'dock-i18n-v2-pt-br.js',
    'dock-i18n-v2-ru.js',
    'dock-i18n-v3-cjk.js',
    'dock-i18n-v3-latin.js',
  ];
  const coreFiles = [
    'dock-bridges.js',
    'dock-store.js',
    'dock-ui-kit.js',
    'dock-tab-appearance.js',
    'dock-tab-themes.js',
    'dock-tab-wallpaper.js',
    'dock-tab-workspace.js',
    'dock-tab-mascot.js',
    'dock-tab-ai.js',
    'dock-tab-system-modules.js',
    'dock-tab-system-about.js',
    'dock-tab-system.js',
    'dock-host-trigger.js',
  ];
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    __agPrismDockMeta: dockMeta,
    navigator: { language: 'zh-CN', languages: ['zh-CN', 'en'] },
    document: {
      documentElement: { getAttribute: () => null },
      body: null,
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const name of [...i18nFiles, ...coreFiles]) {
    const fp = path.join(dockDir, name);
    if (!fs.existsSync(fp)) continue;
    vm.runInContext(fs.readFileSync(fp, 'utf8'), ctx, { filename: name });
  }
  return sandbox;
}

function parseCsharpStringArray(src, memberName) {
  const re = new RegExp(`${memberName}\\s*=\\s*new\\s+(?:string\\[\\]|HashSet<string>)[^{]*\\{([\\s\\S]*?)\\};`);
  const m = re.exec(src);
  if (!m) return new Set();
  const out = new Set();
  for (const hit of m[1].matchAll(/"([^"]+)"/g)) out.add(hit[1]);
  return out;
}

function parseSwiftStringArray(src, memberName) {
  const re = new RegExp(`static\\s+let\\s+${memberName}\\s*:\\s*(?:\\[String\\]|Set<String>)\\s*=\\s*\\[([\\s\\S]*?)\\]`);
  const m = re.exec(src);
  if (!m) return new Set();
  const out = new Set();
  for (const hit of m[1].matchAll(/"([^"]+)"/g)) out.add(hit[1]);
  return out;
}

function extractSwiftKeysInFile(src) {
  const out = new Set();
  for (const hit of src.matchAll(/"([a-zA-Z][a-zA-Z0-9]+)"/g)) out.add(hit[1]);
  return out;
}

function extractCsharpKeysInFile(src) {
  const out = new Set();
  for (const hit of src.matchAll(/"([a-zA-Z][a-zA-Z0-9]+)"/g)) out.add(hit[1]);
  return out;
}

export async function generateSettingsMatrix(rootDir = DEFAULT_ROOT) {
  const absRoot = path.resolve(rootDir);
  const req = createRequire(path.join(absRoot, 'package.json'));

  const schemaMod = req(path.join(absRoot, 'src', 'config', 'schema.cjs'));
  const metaMod = req(path.join(absRoot, 'src', 'config', 'settings-meta.cjs'));
  const capMod = req(path.join(absRoot, 'src', 'config', 'theme-capabilities.cjs'));
  const { CHANNEL_STATIC_SPECS } = req(path.join(absRoot, 'src', 'channels', 'channel-specs.cjs'));
  const resetMod = await import(pathToFileURL(path.join(absRoot, 'src', 'daemon', 'prism-dock-reset.mjs')).href);

  const schemaValidation = metaMod.validateSettingsMetaAgainstSchema(schemaMod);
  const dockMeta = metaMod.buildDockMetaSlice();
  const sandbox = loadDockSandbox(absRoot, dockMeta);
  const dockStore = sandbox.__agPrismDockStore;
  const dockHt = sandbox.__agPrismDockHostTrigger;
  const dockBridges = sandbox.__agPrismDockBridges;
  const dockModules = sandbox.__agPrismDockModules || {};

  const exampleCfg = JSON.parse(fs.readFileSync(path.join(absRoot, 'config.example.json'), 'utf8'));
  const csPath = path.join(absRoot, 'installer', 'common', 'GeneratedSsot.g.cs');
  const swiftGenPath = path.join(absRoot, 'installer', 'macos', 'Common', 'GeneratedSsot.g.swift');
  const swiftCdpPath = path.join(absRoot, 'installer', 'macos', 'Common', 'CdpClient.swift');

  const csSrc = fs.existsSync(csPath) ? fs.readFileSync(csPath, 'utf8') : '';
  const swiftGenSrc = fs.existsSync(swiftGenPath) ? fs.readFileSync(swiftGenPath, 'utf8') : '';
  const swiftCdpSrc = fs.existsSync(swiftCdpPath) ? fs.readFileSync(swiftCdpPath, 'utf8') : '';

  const csKeys = extractCsharpKeysInFile(csSrc);
  const swiftKeys = extractSwiftKeysInFile(swiftGenSrc);
  const csStrictOn = parseCsharpStringArray(csSrc, 'StrictOnBoolKeys');
  const swiftStrictOn = parseSwiftStringArray(swiftGenSrc, 'strictOnBoolKeys');
  const swiftHasManualEnumDup = /\bprivate\s+static\s+let\s+enumSchemaSpecs\b/.test(swiftCdpSrc);

  const resetKeys = new Set(resetMod.getResetPreferenceKeys());
  const expectedResetKeys = new Set(metaMod.getResettableKeys());

  // Collect which channels reference each config key from static channel specs.
  const keyToChannels = new Map();
  for (const spec of CHANNEL_STATIC_SPECS) {
    for (const key of spec.configKeys || []) {
      if (!keyToChannels.has(key)) keyToChannels.set(key, []);
      keyToChannels.get(key).push(spec.id);
    }
  }

  const makeSearchCtx = (lang) => ({
    lang,
    state: {
      lang,
      resolvedTheme: 'dark',
      config: { ...schemaMod.DEFAULT_CONFIG, language: lang, thoughtTranslate: 'ai', promptEnhancer: 'on' },
    },
    t: dockBridges.createTranslator({ lang }),
    bridges: dockBridges,
  });
  const ctxZh = makeSearchCtx('zh-CN');
  const ctxEn = makeSearchCtx('en');

  const byKind = {};
  const entries = [];
  let sixEndDriftCount = 0;
  let routeMismatchCount = 0;
  let rawTitleFallbackCount = 0;
  let resetMismatchCount = 0;

  for (const key of Object.keys(schemaMod.CONFIG_SCHEMA)) {
    const spec = schemaMod.CONFIG_SCHEMA[key];
    const meta = metaMod.getSettingMeta(key);
    const issues = [];
    byKind[meta.kind] = (byKind[meta.kind] || 0) + 1;

    const hasSchemaDef = Object.hasOwn(schemaMod.DEFAULT_CONFIG, key);
    const hasStoreDef =
      Object.hasOwn(dockStore.DEFAULT_CONFIG, key) ||
      Object.prototype.hasOwnProperty.call(dockStore.DEFAULT_CONFIG, key) ||
      Object.hasOwn(dockStore.OPTIONAL_DEFAULTS || {}, key);
    const hasDockMetaDef =
      Object.hasOwn(dockMeta.defaults, key) || Object.hasOwn(dockMeta.optionalDefaults || {}, key);
    const inExample = Object.hasOwn(exampleCfg, key);
    const inCsharp = csKeys.has(key);
    const inSwift = swiftKeys.has(key);

    const expectedInInstallerSsot =
      spec.type === 'enum' || (spec.type === 'boolean' && !spec.strictBoolean) || spec.type === 'string';

    if (hasSchemaDef && !hasStoreDef) issues.push('missing_in_dock_store_default');
    if (hasSchemaDef && !hasDockMetaDef) issues.push('missing_in_dock_meta_default');
    if (expectedInInstallerSsot && !inCsharp) issues.push('missing_in_csharp_ssot');
    if (expectedInInstallerSsot && !inSwift) issues.push('missing_in_swift_ssot');
    if (swiftHasManualEnumDup) issues.push('swift_manual_schema_duplicate');

    if (spec.stringBoolMode === 'strictOn') {
      if (!csStrictOn.has(key)) issues.push('missing_in_csharp_strictOn');
      if (!swiftStrictOn.has(key)) issues.push('missing_in_swift_strictOn');
      if (!dockMeta.strictOnBoolKeys.includes(key)) issues.push('missing_in_dock_meta_strictOn');
    }

    if (issues.some((x) => x.startsWith('missing_in_') || x === 'swift_manual_schema_duplicate')) {
      sixEndDriftCount += 1;
    }

    let uiInfo = null;
    if (meta.ui) {
      const route = dockHt.keyToRoute(key);
      const routeMatches =
        route.tab === meta.ui.tab &&
        (route.subtab || '') === (meta.ui.subtab || '') &&
        (route.fieldId || key) === (meta.ui.fieldId || key);
      if (!routeMatches) {
        routeMismatchCount += 1;
        issues.push(`route_mismatch:${route.tab}/${route.subtab}/${route.fieldId}`);
      }
      const modItem = { key, tab: meta.ui.tab, subtab: meta.ui.subtab || '' };
      const titleZh = dockHt.resolveModTitle(modItem, dockModules, ctxZh, ctxZh.t);
      const titleEn = dockHt.resolveModTitle(modItem, dockModules, ctxEn, ctxEn.t);
      const rawFallback = titleZh === key || titleEn === key;
      if (rawFallback) {
        rawTitleFallbackCount += 1;
        issues.push('raw_camelCase_title_fallback');
      }
      uiInfo = {
        tab: meta.ui.tab,
        subtab: meta.ui.subtab || '',
        fieldId: meta.ui.fieldId || key,
        titleI18nKey: meta.ui.titleI18nKey,
        resolvedTitleZh: titleZh,
        resolvedTitleEn: titleEn,
        hasRawKeyFallback: rawFallback,
        keyToRouteMatchesMeta: routeMatches,
      };
    }

    const inReset = resetKeys.has(key);
    const shouldReset = expectedResetKeys.has(key);
    if (inReset !== shouldReset) {
      resetMismatchCount += 1;
      issues.push(`reset_policy_mismatch:expected=${shouldReset},actual=${inReset}`);
    }

    entries.push({
      key,
      type: spec.type,
      kind: meta.kind,
      optional: Boolean(spec.optional),
      dockOnly: Boolean(spec.dockOnly),
      defaultValue: meta.defaultValue === undefined ? null : meta.defaultValue,
      boolMode: meta.boolMode,
      sixEnds: {
        schema: true,
        storeDefault: hasStoreDef,
        dockMeta: hasDockMetaDef,
        configExample: inExample,
        csharpSsot: inCsharp,
        swiftSsot: inSwift,
        swiftManualDuplicateFree: !swiftHasManualEnumDup,
      },
      ui: uiInfo,
      themeYield: {
        mode: meta.themeYield.mode,
        capability: meta.themeYield.capability,
        externalDefaultSupported: meta.themeYield.capability
          ? capMod.isCapabilitySupported('borealis', meta.themeYield.capability)
          : true,
      },
      resetPolicy: {
        policy: meta.resetPolicy,
        inResetKeys: inReset,
        protectedAsset: meta.resetPolicy === 'keep',
      },
      showInModified: meta.showInModified,
      deps: meta.deps,
      channels: keyToChannels.get(key) || [],
      issues,
    });
  }

  const totalIssues =
    schemaValidation.errors.length + entries.reduce((sum, item) => sum + item.issues.length, 0);

  return {
    schemaVersion: 1,
    verification: {
      scope: 'schema-and-metadata-alignment',
      persistenceSuite: 'test/settings-validity-matrix.test.mjs',
      liveHostVerified: false,
    },
    generatedAt: new Date().toISOString(),
    summary: {
      status: totalIssues === 0 ? 'pass' : 'fail',
      totalSchemaKeys: entries.length,
      byKind,
      sixEndDriftCount,
      routeMismatchCount,
      rawTitleFallbackCount,
      resetMismatchCount,
      metaSchemaErrorCount: schemaValidation.errors.length,
      totalIssues,
    },
    schemaValidationErrors: schemaValidation.errors,
    entries,
  };
}

export function renderMatrixMarkdown(report) {
  const s = report.summary;
  const lines = [
    '# Settings Validity Matrix',
    '',
    'This report checks metadata alignment. See the separate Dock RPC round-trip suite for storage behavior.',
    'Rendered controls and effects in the live host require separate verification.',
    '',
    `- **Status**: \`${s.status.toUpperCase()}\``,
    `- **Total Schema Keys**: \`${s.totalSchemaKeys}\``,
    `- **Kinds**: ${Object.entries(s.byKind).map(([k, v]) => `\`${k}=${v}\``).join(', ')}`,
    `- **6-End Drift**: \`${s.sixEndDriftCount}\` | **Route Mismatch**: \`${s.routeMismatchCount}\` | **Raw Title Fallback**: \`${s.rawTitleFallbackCount}\` | **Reset Mismatch**: \`${s.resetMismatchCount}\` | **Total Issues**: \`${s.totalIssues}\``,
    '',
    '| Key | Kind | UI Route | Yield | Reset | Channels | Issues |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const e of report.entries) {
    const route = e.ui ? `${e.ui.tab}${e.ui.subtab ? '/' + e.ui.subtab : ''}${e.ui.fieldId !== e.key ? '#' + e.ui.fieldId : ''}` : '—';
    const yld = e.themeYield.mode === 'pass' ? 'pass' : `${e.themeYield.mode} (${e.themeYield.capability})`;
    const ch = e.channels.length ? e.channels.join(', ') : '—';
    const iss = e.issues.length ? e.issues.join('; ') : 'OK';
    lines.push(`| \`${e.key}\` | ${e.kind} | ${route} | ${yld} | ${e.resetPolicy.policy} | ${ch} | ${iss} |`);
  }
  lines.push('');
  return lines.join('\n');
}

function parseArgs(argv) {
  let rootDir = DEFAULT_ROOT;
  let outPath = '';
  let outExplicit = false;
  let mdPath = '';
  let noWrite = false;
  let toStdout = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root') {
      const next = argv[++i];
      if (!next) throw new Error('Missing value for --root');
      rootDir = path.resolve(next);
    } else if (arg === '--out') {
      const next = argv[++i];
      if (!next) throw new Error('Missing value for --out');
      outPath = path.resolve(next);
      outExplicit = true;
    } else if (arg === '--markdown') {
      const next = argv[++i];
      if (!next) throw new Error('Missing value for --markdown');
      mdPath = path.resolve(next);
    } else if (arg === '--no-write') {
      noWrite = true;
    } else if (arg === '--stdout') {
      toStdout = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!outExplicit) {
    outPath = path.join(rootDir, 'dist', 'health', 'settings-matrix.json');
  }
  return { rootDir, outPath, mdPath, noWrite, toStdout };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const report = await generateSettingsMatrix(opts.rootDir);
    const jsonText = JSON.stringify(report, null, 2) + '\n';
    if (!opts.noWrite) {
      fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
      fs.writeFileSync(opts.outPath, jsonText, 'utf8');
      if (opts.mdPath) {
        fs.mkdirSync(path.dirname(opts.mdPath), { recursive: true });
        fs.writeFileSync(opts.mdPath, renderMatrixMarkdown(report), 'utf8');
      }
    }
    if (opts.toStdout) {
      process.stdout.write(jsonText);
    } else {
      const s = report.summary;
      console.log(
        `[settings-matrix] status=${s.status} keys=${s.totalSchemaKeys} drift=${s.sixEndDriftCount} routeMismatch=${s.routeMismatchCount} rawTitle=${s.rawTitleFallbackCount} resetMismatch=${s.resetMismatchCount} issues=${s.totalIssues}`
      );
    }
    process.exitCode = report.summary.status === 'pass' ? 0 : 1;
  } catch (err) {
    console.error(`[settings-matrix] ERROR: ${err && err.message ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}
