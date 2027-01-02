#!/usr/bin/env node
// Formal engineering health report for Obsidian Prism (dev-only, 0 runtime deps, 0 network, 0 private paths).
// Separates deterministic Tier-A blockers, objective repository facts, Tier-C heuristic alerts,
// and Tier-D manualPending verification boundaries (see .github/ARCHITECTURE.md & ADR-015).
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAllChannels, isEsbuildAvailable } from './build-channels.mjs';
import { checkVersionSync } from './bump-version.mjs';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');
const DEFAULT_JSON_REL = 'dist/health/health-report.json';

const SOURCE_CODE_EXT_RE = /\.(?:mjs|cjs|js|css|cs|swift)$/;
const PRIVATE_PATH_RE = /(?:[A-Z]:[\\/]Users[\\/]|\/(?:home|Users)\/)[\w.-]+[\\/]/i;

const STATIC_ASSET_OR_GENERATED_RE =
  /(?:\.css$|\.g\.(?:cs|swift)$|^i18n-locales\.js$|^vendor\/host-i18n\/|^vendor\/prism-dock\/dock-i18n-|^vendor\/prism-dock\/dock-theme-covers\.js$|^vendor\/sidebar-studio\/modules\/01-assets-and-css\.js$|^vendor\/periodic-picker\/(?:model-catalog|bento-ui)\.js$|^vendor\/periodic-picker\/pbr-grain-assets|^src\/daemon\/dock-human-errors\.mjs$|^sidecars\/daemon\/storage-guard-i18n\.mjs$|^vendor\/thought-translator\/thought-settings-i18n-|^src\/utils\/service-messages-|^src\/runtime\/(?:i18n-ext-|mascot-bond-i18n)|-styles?\.js$|^vendor\/wallpaper\/optics-css|^vendor\/pulse-dashboard\/capsule-skin\.js$|^src\/runtime\/mascot-codex-theme\.js$)/;

const MANUAL_PENDING_CATALOG = Object.freeze([
  {
    id: 'high-refresh-300hz-device-acceptance',
    tier: 'D',
    summary: 'Real high-refresh-rate (120–300Hz) desktop smoothness, input latency & scroll fluidity',
    automatedBoundary: 'Unit tests and synthetic DOM benchmarks cannot certify real GPU compositor frame pacing',
  },
  {
    id: 'visual-optical-review-dark-light',
    tier: 'D',
    summary: 'Eyes-on dark/light visual fidelity, frosted glass depth, contrast & zero-clipping overlay check',
    automatedBoundary: 'CSS hygiene gates validate syntax/tokens but cannot judge visual craft',
  },
  {
    id: 'settings-live-roundtrip-ui',
    tier: 'D',
    summary: 'Live Antigravity host settings toggles, restart persistence & yield banners',
    automatedBoundary: 'Isolated VM/MiniDOM suites prove logic; live Electron host interaction remains manual',
  },
  {
    id: 'cross-theme-borealis-live-coexistence',
    tier: 'D',
    summary: 'Live Classic <-> Borealis (external DLC) bidirectional theme switching & third-party plugin coexistence',
    automatedBoundary: 'Requires live host with signed external DLC installed',
  },
  {
    id: 'cross-platform-native-installer-e2e',
    tier: 'D',
    summary: 'Real Windows, macOS & Linux install, atomic upgrade, rollback & clean uninstall',
    automatedBoundary: 'Single-OS local runs cannot compile or execute other OS native bundles',
  },
  {
    id: 'av-false-positive-and-signing-review',
    tier: 'D',
    summary: 'Windows Defender / Kaspersky false-positive monitoring & SignPath certificate status',
    automatedBoundary: 'AV heuristic hygiene checks reduce risk but do not guarantee zero AV detections',
  },
  {
    id: 'host-policy-and-upstream-compat-review',
    tier: 'D',
    summary: 'Latest Antigravity host version DOM/RPC drift probe & upstream policy alignment',
    automatedBoundary: 'Requires live compat:probe against current installed Antigravity build',
  },
]);

function stripJsComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

const EMBEDDED_CONST_DECL_RE =
  /^(?:export\s+)?(?:const|let|var)\s+[A-Z0-9_]*(?:CSS|STYLE|SVG|HTML|TPL|TEMPLATE|I18N|DICT|STRINGS)\s*=\s*['"`]/;

function stripJsStringBodies(line) {
  let out = '';
  for (let i = 0; i < line.length; ) {
    const ch = line[i];
    if (ch !== "'" && ch !== '"' && ch !== '`') {
      out += ch;
      i += 1;
      continue;
    }
    const q = ch;
    out += q;
    i += 1;
    while (i < line.length) {
      if (line[i] === '\\') {
        i += 2;
        continue;
      }
      if (q === '`' && line[i] === '$' && line[i + 1] === '{') {
        out += '${';
        i += 2;
        for (let depth = 1; i < line.length && depth > 0; i += 1) {
          if (line[i] === '{') depth += 1;
          else if (line[i] === '}') depth -= 1;
          out += line[i];
        }
        continue;
      }
      if (line[i] === q) {
        i += 1;
        break;
      }
      i += 1;
    }
    out += q;
  }
  return out;
}

export function isEmbeddedStringOrCssLine(line) {
  const t = line.trim();
  const isNamedConst = EMBEDDED_CONST_DECL_RE.test(t);
  const startsWithQuote = /^['"`]/.test(t);
  if (!isNamedConst && !startsWithQuote) return false;
  const skeleton = stripJsStringBodies(t).trim();
  if (startsWithQuote && !isNamedConst) {
    return /[{:};]/.test(t) && /^(?:''|""|``)(?:\s*\+\s*(?:''|""|``))*\s*[,+;]?$/.test(skeleton);
  }
  const withoutTrailingSemi = skeleton.replace(/;\s*$/, '');
  return (
    withoutTrailingSemi.length <= 240 &&
    !withoutTrailingSemi.includes(';') &&
    !/\b(?:function|class|eval|Function)\b/.test(withoutTrailingSemi)
  );
}

export function classifySourceFile(rel) {
  if (/\.g\.(?:cs|swift)$/.test(rel)) return 'generated';
  if (rel.endsWith('.css')) return 'cssAsset';
  if (/\.(?:cs|swift)$/.test(rel)) return 'nativeInstaller';
  if (rel.startsWith('workbench/')) return 'workbenchTool';
  if (/^(?:scripts|tools)\//.test(rel)) return 'toolingScript';
  if (
    /^i18n-locales\.js$|^vendor\/host-i18n\/|^vendor\/prism-dock\/dock-i18n-|^src\/daemon\/dock-human-errors\.mjs$|^sidecars\/daemon\/storage-guard-i18n\.mjs$|^vendor\/thought-translator\/thought-settings-i18n-|^src\/utils\/service-messages-|^src\/runtime\/(?:i18n-ext-|mascot-bond-i18n)|^vendor\/periodic-picker\/model-catalog\.js$/.test(
      rel
    )
  ) {
    return 'i18nDictionary';
  }
  if (
    /^vendor\/sidebar-studio\/modules\/01-assets-and-css\.js$|^vendor\/prism-dock\/dock-theme-covers\.js$|^vendor\/periodic-picker\/pbr-grain-assets|-styles?\.js$|^vendor\/wallpaper\/optics-css|^vendor\/pulse-dashboard\/capsule-skin\.js$|^src\/runtime\/mascot-codex-theme\.js$/.test(
      rel
    )
  ) {
    return 'staticAsset';
  }
  return 'handwritten';
}

function listTrackedFiles(rootDir) {
  try {
    const tracked = execFileSync('git', ['ls-files'], {
      cwd: rootDir,
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], {
      cwd: rootDir,
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return [...new Set([...tracked.split(/\r?\n/), ...untracked.split(/\r?\n/)])]
      .map((s) => s.trim())
      .filter((s) => s && fs.existsSync(path.join(rootDir, s)))
      .sort();
  } catch {
    const out = [];
    const walk = (dir) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (ent.name === '.git' || ent.name === 'node_modules' || ent.name === 'dist' || ent.name === 'coverage') continue;
        const abs = path.join(dir, ent.name);
        if (ent.isDirectory()) walk(abs);
        else if (ent.isFile()) out.push(path.relative(rootDir, abs).replace(/\\/g, '/'));
      }
    };
    walk(rootDir);
    return out.sort();
  }
}

function readGitMetadata(rootDir) {
  const safeGit = (args) => {
    try {
      return execFileSync('git', args, {
        cwd: rootDir,
        encoding: 'utf8',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    } catch {
      return null;
    }
  };
  const head = safeGit(['rev-parse', 'HEAD']);
  const branch = safeGit(['branch', '--show-current']) || 'detached';
  const statusRaw = safeGit(['status', '--porcelain']);
  const statusLines = statusRaw ? statusRaw.split(/\r?\n/).filter(Boolean) : [];
  const untrackedCount = statusLines.filter((l) => l.startsWith('?? ')).length;
  return {
    available: Boolean(head) && statusRaw !== null,
    branch,
    headShort: head ? head.slice(0, 8) : 'unknown',
    dirtyCount: statusLines.length,
    untrackedCount,
  };
}

function parseLegacyRatchet(rootDir) {
  const gatePath = path.join(rootDir, 'test', 'gates', 'architecture-fitness.test.mjs');
  if (!fs.existsSync(gatePath)) return new Map();
  const src = fs.readFileSync(gatePath, 'utf8');
  const m = src.match(/const LEGACY_SIZE_RATCHET = Object\.freeze\(\{([\s\S]*?)\}\);/);
  if (!m) return new Map();
  const map = new Map();
  for (const hit of m[1].matchAll(/'([^']+)':\s*\{\s*maxLines:\s*(\d+),\s*maxBytes:\s*(\d+)/g)) {
    map.set(hit[1], { maxLines: Number(hit[2]), maxBytes: Number(hit[3]) });
  }
  return map;
}

function auditUiCoreBoundaries(rootDir) {
  const uiCoreDir = path.join(rootDir, 'src', 'runtime', 'ui-core');
  if (!fs.existsSync(uiCoreDir)) {
    return { available: false, fileCount: 0, totalLines: 0, topLevelLetCount: 0, activeCrossWrites: 0, teardownCrossWrites: 0 };
  }
  const files = fs
    .readdirSync(uiCoreDir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.js'))
    .map((d) => d.name)
    .sort();
  let totalLines = 0;
  const letOwner = new Map();
  const fileBodies = new Map();
  const declRe = /^(?: {2}|\t)?let\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm;

  for (const name of files) {
    const raw = fs.readFileSync(path.join(uiCoreDir, name), 'utf8');
    totalLines += raw.split(/\r?\n/).length;
    const clean = stripJsComments(raw);
    fileBodies.set(name, clean);
    for (const m of clean.matchAll(declRe)) {
      if (!letOwner.has(m[1])) letOwner.set(m[1], name);
    }
  }

  const activeCross = new Set();
  const teardownCross = new Set();
  for (const [varName, owner] of letOwner.entries()) {
    const assignRe = new RegExp(`(?<![.\\w$])${varName}\\s*(?:=(?!=)|\\+=|-=|\\|=|&=|\\+\\+|--)`, 'g');
    for (const [name, clean] of fileBodies.entries()) {
      if (name === owner) continue;
      if (assignRe.test(clean)) {
        if (name === 'teardown.js') teardownCross.add(varName);
        else activeCross.add(varName);
      }
      assignRe.lastIndex = 0;
    }
  }

  return {
    available: true,
    fileCount: files.length,
    totalLines,
    topLevelLetCount: letOwner.size,
    activeCrossWrites: activeCross.size,
    teardownCrossWrites: teardownCross.size,
  };
}

function runSecurityRedteamGate(rootDir) {
  const gatePath = path.join(rootDir, 'test', 'gates', 'security-redteam.test.mjs');
  if (!fs.existsSync(gatePath)) {
    return { ok: false, exitCode: 1, detail: 'missing test/gates/security-redteam.test.mjs' };
  }
  const res = spawnSync(process.execPath, ['--test', 'test/gates/security-redteam.test.mjs'], {
    cwd: rootDir,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
  });
  return {
    ok: res.status === 0,
    exitCode: res.status ?? 1,
    detail: res.status === 0 ? 'Law 7a-7e passed (5/5)' : `security-redteam exit=${res.status ?? 1}`,
  };
}

function checkConfigAlignment(rootDir) {
  try {
    const cdp = require(path.join(rootDir, 'cdp.js'));
    const exampleCfg = JSON.parse(fs.readFileSync(path.join(rootDir, 'config.example.json'), 'utf8'));
    const exampleKeys = Object.keys(exampleCfg).sort();
    const requiredSchemaKeys = Object.entries(cdp.CONFIG_SCHEMA)
      .filter(([, def]) => !def.optional)
      .map(([k]) => k)
      .sort();
    const missingInExample = requiredSchemaKeys.filter((k) => !Object.hasOwn(exampleCfg, k));
    const extraInExample = exampleKeys.filter((k) => !requiredSchemaKeys.includes(k));
    return {
      aligned: missingInExample.length === 0 && extraInExample.length === 0,
      totalSchemaKeys: Object.keys(cdp.CONFIG_SCHEMA).length,
      requiredSchemaKeys: requiredSchemaKeys.length,
      exampleKeys: exampleKeys.length,
      missingInExample,
      extraInExample,
    };
  } catch (err) {
    return { aligned: false, error: String(err?.message || err) };
  }
}

export function computeBaselineDiff(current, prev) {
  if (!prev || typeof prev !== 'object') return null;
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const delta = (a, b) => (num(a) !== null && num(b) !== null ? a - b : null);
  return {
    baselineVersion: prev.meta?.version || 'unknown',
    baselineHead: prev.meta?.git?.headShort || 'unknown',
    sourceCodeTotalDelta: delta(current.facts?.inventory?.sourceCodeTotal, prev.facts?.inventory?.sourceCodeTotal),
    over800CountDelta: delta(current.facts?.monoliths?.over800Count, prev.facts?.monoliths?.over800Count),
    denseLineTotalDelta: delta(current.facts?.readability?.denseLineTotal, prev.facts?.readability?.denseLineTotal),
    esbuildTotalBytesDelta: delta(
      current.facts?.channels?.esbuildTrack?.totalBytes,
      prev.facts?.channels?.esbuildTrack?.totalBytes
    ),
    nativeTotalBytesDelta: delta(
      current.facts?.channels?.nativeTrack?.totalBytes,
      prev.facts?.channels?.nativeTrack?.totalBytes
    ),
    blockerCountDelta: delta(current.blockers?.length, prev.blockers?.length),
    alertCountDelta: delta(current.heuristicAlerts?.length, prev.heuristicAlerts?.length),
    uiCoreActiveCrossWritesDelta: delta(
      current.facts?.boundaries?.uiCoreAudit?.activeCrossWrites,
      prev.facts?.boundaries?.uiCoreAudit?.activeCrossWrites
    ),
  };
}

export async function generateHealthReport({
  rootDir = DEFAULT_ROOT,
  skipChannels = false,
  baseline = null,
} = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const pkg = JSON.parse(fs.readFileSync(path.join(resolvedRoot, 'package.json'), 'utf8'));
  const pluginPath = path.join(resolvedRoot, 'plugin.json');
  const plugin = fs.existsSync(pluginPath) ? JSON.parse(fs.readFileSync(pluginPath, 'utf8')) : null;
  const git = readGitMetadata(resolvedRoot);
  const allFiles = listTrackedFiles(resolvedRoot);
  const nonTestFiles = allFiles.filter((f) => !f.startsWith('test/'));
  const sourceFiles = nonTestFiles.filter((f) => SOURCE_CODE_EXT_RE.test(f));

  const byCategory = {
    handwritten: { files: 0, lines: 0, bytes: 0 },
    i18nDictionary: { files: 0, lines: 0, bytes: 0 },
    cssAsset: { files: 0, lines: 0, bytes: 0 },
    staticAsset: { files: 0, lines: 0, bytes: 0 },
    nativeInstaller: { files: 0, lines: 0, bytes: 0 },
    toolingScript: { files: 0, lines: 0, bytes: 0 },
    workbenchTool: { files: 0, lines: 0, bytes: 0 },
    generated: { files: 0, lines: 0, bytes: 0 },
  };
  const sizeDistribution = {
    under200L: 0,
    l200to500: 0,
    l500to800: 0,
    over800L: 0,
    over40KiB: 0,
    over128KiB: 0,
  };

  const ratchetMap = parseLegacyRatchet(resolvedRoot);
  const ghostEntries = [...ratchetMap.keys()].filter((rel) => !fs.existsSync(path.join(resolvedRoot, rel)));
  const shrunkenUnder800HighCap = [];
  const largestModules = [];
  const longestLines = [];
  let denseLineFileCount = 0;
  let denseLineTotal = 0;
  const privatePathHits = [];
  const runtimeHtmlWriteHits = [];

  for (const rel of sourceFiles) {
    const abs = path.join(resolvedRoot, rel);
    const buf = fs.readFileSync(abs);
    const text = buf.toString('utf8');
    const linesArr = text.split(/\r?\n/);
    const lineCount = linesArr.length;
    const byteCount = buf.length;
    const category = classifySourceFile(rel);

    byCategory[category].files += 1;
    byCategory[category].lines += lineCount;
    byCategory[category].bytes += byteCount;

    if (lineCount < 200) sizeDistribution.under200L += 1;
    else if (lineCount <= 500) sizeDistribution.l200to500 += 1;
    else if (lineCount <= 800) sizeDistribution.l500to800 += 1;
    else sizeDistribution.over800L += 1;
    if (byteCount > 40960) sizeDistribution.over40KiB += 1;
    if (byteCount > 131072) sizeDistribution.over128KiB += 1;

    const ratchet = ratchetMap.get(rel);
    if (ratchet && lineCount <= 800 && ratchet.maxLines > 800) {
      shrunkenUnder800HighCap.push({ file: rel, lines: lineCount, ratchetMaxLines: ratchet.maxLines });
    }
    largestModules.push({
      file: rel,
      category,
      lines: lineCount,
      bytes: byteCount,
      ratchetMaxLines: ratchet ? ratchet.maxLines : null,
    });

    // Anti-obfuscation readability scan on handwritten JS business source
    if (/\.(?:mjs|cjs|js)$/.test(rel) && !rel.startsWith('workbench/') && !STATIC_ASSET_OR_GENERATED_RE.test(rel)) {
      let fileDense = 0;
      let maxLen = 0;
      let maxLineNum = 0;
      let maxSemi = 0;
      for (let i = 0; i < linesArr.length; i += 1) {
        const line = linesArr[i];
        const semi = (line.match(/;/g) || []).length;
        if (line.length > maxLen) {
          maxLen = line.length;
          maxLineNum = i + 1;
          maxSemi = semi;
        }
        if (line.length > 500 && semi >= 4 && !isEmbeddedStringOrCssLine(line)) {
          fileDense += 1;
        }
      }
      if (fileDense > 0) {
        denseLineFileCount += 1;
        denseLineTotal += fileDense;
      }
      if (maxLen > 300) {
        longestLines.push({ file: rel, line: maxLineNum, length: maxLen, semicolons: maxSemi, denseLines: fileDense });
      }
    }

    // Runtime HTML sink & private path checks (delegates Law 7a-7e AV/CDP/DB rules to security-redteam SSOT)
    const clean = rel.endsWith('.css') ? text : stripJsComments(text);
    if (/\.(?:mjs|cjs|js)$/.test(rel) && !rel.startsWith('workbench/')) {
      for (const line of clean.split(/\r?\n/)) {
        if (/\.\s*(?:innerHTML|outerHTML)\s*[+]?=(?!=)|\.\s*insertAdjacentHTML\s*\(/.test(line)) {
          runtimeHtmlWriteHits.push(rel);
          break;
        }
      }
    }
    if (PRIVATE_PATH_RE.test(clean) && !rel.startsWith('scripts/health-report.mjs')) {
      privatePathHits.push(rel);
    }
  }

  largestModules.sort((a, b) => b.lines - a.lines || b.bytes - a.bytes);
  longestLines.sort((a, b) => b.length - a.length);

  // Dual-track channel compilation summary
  let channels = { skipped: true };
  if (!skipChannels) {
    const hasEsbuild = isEsbuildAvailable(true);
    const nativeRes = await buildAllChannels({ rootDir: resolvedRoot, useEsbuild: false, write: false });
    const esbuildRes = hasEsbuild
      ? await buildAllChannels({ rootDir: resolvedRoot, useEsbuild: true, write: false })
      : null;
    const primaryChannels = (esbuildRes || nativeRes).manifest.channels;
    const tightestChannels = [...primaryChannels]
      .sort((a, b) => b.usagePct - a.usagePct)
      .slice(0, 8)
      .map((c) => ({
        id: c.id,
        channelNumber: c.channelNumber,
        bytes: c.bytes,
        budgetBytes: c.budgetBytes,
        headroomBytes: c.headroomBytes,
        usagePct: c.usagePct,
      }));
    channels = {
      skipped: false,
      channelCount: nativeRes.manifest.channelCount,
      esbuildAvailable: hasEsbuild,
      esbuildVersion: esbuildRes?.manifest.esbuildVersion || null,
      nativeTrack: {
        totalBytes: nativeRes.manifest.totals.precompiledBytes,
        overBudgetCount: nativeRes.manifest.totals.overBudgetCount,
        softWarnCount: nativeRes.manifest.totals.softWarnCount,
        softWarnChannels: nativeRes.manifest.totals.softWarnChannels,
      },
      esbuildTrack: esbuildRes
        ? {
            totalBytes: esbuildRes.manifest.totals.precompiledBytes,
            savedBytes: esbuildRes.manifest.totals.savedBytes,
            savedPct: esbuildRes.manifest.totals.savedPct,
            overBudgetCount: esbuildRes.manifest.totals.overBudgetCount,
            softWarnCount: esbuildRes.manifest.totals.softWarnCount,
            softWarnChannels: esbuildRes.manifest.totals.softWarnChannels,
          }
        : null,
      tightestChannels,
    };
  }

  const versionSync = checkVersionSync(resolvedRoot);
  const configAlignment = checkConfigAlignment(resolvedRoot);
  const securityRedteamGate = runSecurityRedteamGate(resolvedRoot);
  const uiCoreAudit = auditUiCoreBoundaries(resolvedRoot);
  const adrCount = allFiles.filter((f) => /^docs\/adr\/ADR-\d{3}-.+\.md$/.test(f)).length;
  const gateSuiteCount = allFiles.filter((f) => /^test\/gates\/.+\.test\.mjs$/.test(f)).length;
  const runtimeDeps = Object.keys(pkg.dependencies || {});
  const devDeps = Object.keys(pkg.devDependencies || {}).sort();

  // Tier-A deterministic blockers
  const blockers = [];
  if (runtimeDeps.length > 0) {
    blockers.push({ code: 'runtime-dependencies', detail: `package.json has runtime deps: ${runtimeDeps.join(', ')}` });
  }
  if (!versionSync.ok) {
    blockers.push({ code: 'version-sync-drift', detail: versionSync.errors.slice(0, 5).join('; ') });
  }
  if (!configAlignment.aligned) {
    blockers.push({ code: 'config-schema-drift', detail: JSON.stringify(configAlignment) });
  }
  if (!securityRedteamGate.ok) {
    blockers.push({ code: 'security-redteam-gate-failed', detail: securityRedteamGate.detail });
  }
  if (runtimeHtmlWriteHits.length > 0) {
    blockers.push({ code: 'runtime-html-sink', detail: runtimeHtmlWriteHits.join(', ') });
  }
  if (ghostEntries.length > 0) {
    blockers.push({ code: 'ratchet-ghost-entries', detail: ghostEntries.join(', ') });
  }
  if (!channels.skipped) {
    if (channels.nativeTrack.overBudgetCount > 0) {
      blockers.push({ code: 'channel-over-budget-native', detail: `${channels.nativeTrack.overBudgetCount} channel(s)` });
    }
    if (channels.esbuildTrack && channels.esbuildTrack.overBudgetCount > 0) {
      blockers.push({ code: 'channel-over-budget-esbuild', detail: `${channels.esbuildTrack.overBudgetCount} channel(s)` });
    }
  }

  // Tier-C heuristic alerts (for review, never auto-blocking)
  const heuristicAlerts = [];
  if (denseLineTotal > 0) {
    heuristicAlerts.push({
      code: 'legacy-dense-lines',
      tier: 'C',
      detail: `${denseLineFileCount} non-asset JS file(s) contain ${denseLineTotal} >500-char semicolon-dense line(s)`,
    });
  }
  if (sizeDistribution.over800L > 0) {
    heuristicAlerts.push({
      code: 'monoliths-over-800-lines',
      tier: 'C',
      detail: `${sizeDistribution.over800L} tracked non-test source file(s) exceed 800 lines`,
    });
  }
  if (uiCoreAudit.activeCrossWrites > 0) {
    heuristicAlerts.push({
      code: 'ui-core-cross-file-writes',
      tier: 'C',
      detail: `${uiCoreAudit.activeCrossWrites} active cross-file let write(s) across ${uiCoreAudit.fileCount} ui-core files`,
    });
  }
  if (!channels.skipped && channels.nativeTrack.softWarnCount > 0) {
    heuristicAlerts.push({
      code: 'channel-budget-soft-warn',
      tier: 'C',
      detail: `native>=80%: ${channels.nativeTrack.softWarnCount}; esbuild>=80%: ${channels.esbuildTrack?.softWarnCount ?? 'n/a'}`,
    });
  }
  if (privatePathHits.length > 0) {
    heuristicAlerts.push({
      code: 'potential-private-path-literal',
      tier: 'C',
      detail: privatePathHits.slice(0, 10).join(', '),
    });
  }

  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    meta: {
      name: pkg.name,
      version: pkg.version,
      pluginVersion: plugin?.version || null,
      git,
    },
    status: blockers.length === 0 ? 'healthy' : 'blocked',
    facts: {
      inventory: {
        trackedTotal: allFiles.length,
        nonTestTotal: nonTestFiles.length,
        sourceCodeTotal: sourceFiles.length,
        byCategory,
        sizeDistribution,
      },
      monoliths: {
        over800Count: sizeDistribution.over800L,
        ratchetCount: ratchetMap.size,
        ghostCount: ghostEntries.length,
        shrunkenUnder800HighCapCount: shrunkenUnder800HighCap.length,
        top10Largest: largestModules.slice(0, 10),
      },
      readability: {
        denseLineFileCount,
        denseLineTotal,
        top10LongestLines: longestLines.slice(0, 10),
      },
      channels,
      boundaries: {
        runtimeDependenciesCount: runtimeDeps.length,
        devDependencies: devDeps,
        uiCoreAudit,
      },
      securityAndSync: {
        versionSync: { ok: versionSync.ok, checkedCount: versionSync.checked.length, errorCount: versionSync.errors.length },
        configAlignment,
        securityRedteamGate,
        runtimeHtmlWriteCount: runtimeHtmlWriteHits.length,
        privatePathHitCount: privatePathHits.length,
        adrCount,
        gateSuiteCount,
      },
    },
    blockers,
    heuristicAlerts,
    manualPending: MANUAL_PENDING_CATALOG,
    baselineDiff: computeBaselineDiff(
      {
        facts: {
          inventory: { sourceCodeTotal: sourceFiles.length },
          monoliths: { over800Count: sizeDistribution.over800L },
          readability: { denseLineTotal },
          channels,
          boundaries: { uiCoreAudit },
        },
        blockers,
        heuristicAlerts,
      },
      baseline
    ),
  };

  return report;
}

export function formatHealthMarkdown(report) {
  const f = report.facts;
  const lines = [
    `# Obsidian Prism 工程健康报告（${report.meta.version} · \`${report.meta.git.headShort}\`）`,
    '',
    `- **总体状态**：\`${report.status}\`（Tier-A 阻断：\`${report.blockers.length}\` · Tier-C 启发式告警：\`${report.heuristicAlerts.length}\` · Tier-D 人工待验：\`${report.manualPending.length}\`）`,
    `- **分支与工作树**：\`${report.meta.git.branch}\`（dirty=\`${report.meta.git.dirtyCount}\`, untracked=\`${report.meta.git.untrackedCount}\`）`,
    `- **代码规模与分类**：非测试源码 \`${f.inventory.sourceCodeTotal}\` 份（手写业务 \`${f.inventory.byCategory.handwritten.files}\` · 词典 \`${f.inventory.byCategory.i18nDictionary.files}\` · CSS \`${f.inventory.byCategory.cssAsset.files}\` · 静态资产 \`${f.inventory.byCategory.staticAsset.files}\` · 原生安装器 \`${f.inventory.byCategory.nativeInstaller.files}\` · 自动生成 \`${f.inventory.byCategory.generated.files}\`）`,
    `- **体积与可读性**：\`>800 L\` 模块 \`${f.monoliths.over800Count}\` 个（棘轮 \`${f.monoliths.ratchetCount}\` · 幽灵 \`${f.monoliths.ghostCount}\`）；非资产业务压行 \`${f.readability.denseLineTotal}\` 处（\`${f.readability.denseLineFileCount}\` 文件）`,
    `- **安全与真源**：运行期依赖 \`${f.boundaries.runtimeDependenciesCount}\` · 版本锚点 \`${f.securityAndSync.versionSync.checkedCount}\` (\`ok=${f.securityAndSync.versionSync.ok}\`) · 配置对齐 \`${f.securityAndSync.configAlignment.aligned}\` · 四防门禁 \`${f.securityAndSync.securityRedteamGate.ok}\` · HTML 写入 \`${f.securityAndSync.runtimeHtmlWriteCount}\` · ADR \`${f.securityAndSync.adrCount}\` · 门禁 \`${f.securityAndSync.gateSuiteCount}\``,
    `- **\`ui-core\` 边界**：\`${f.boundaries.uiCoreAudit.fileCount}\` 文件 / \`${f.boundaries.uiCoreAudit.totalLines}\` 行，活跃跨写 \`let\` \`${f.boundaries.uiCoreAudit.activeCrossWrites}\` 个（teardown 跨写 \`${f.boundaries.uiCoreAudit.teardownCrossWrites}\` 个）`,
  ];

  if (!f.channels.skipped) {
    lines.push(
      `- **33 通道双轨体积**：native \`${f.channels.nativeTrack.totalBytes} B\`（overBudget=\`${f.channels.nativeTrack.overBudgetCount}\`, warn>=80%=\`${f.channels.nativeTrack.softWarnCount}\`）` +
        (f.channels.esbuildTrack
          ? `；esbuild \`${f.channels.esbuildTrack.totalBytes} B\`（省 \`${f.channels.esbuildTrack.savedBytes} B / ${f.channels.esbuildTrack.savedPct}%\`, overBudget=\`${f.channels.esbuildTrack.overBudgetCount}\`, warn>=80%=\`${f.channels.esbuildTrack.softWarnCount}\`）`
          : '；esbuild 未安装（仅测原生零依赖轨）')
    );
  }

  if (report.baselineDiff) {
    const d = report.baselineDiff;
    lines.push(
      '',
      `## 相较基线变化（对照 \`${d.baselineVersion}\` @ \`${d.baselineHead}\`）`,
      `- 源码数变化：\`${d.sourceCodeTotalDelta}\` · \`>800 L\` 变化：\`${d.over800CountDelta}\` · 压行数变化：\`${d.denseLineTotalDelta}\` · esbuild 字节变化：\`${d.esbuildTotalBytesDelta}\` · 阻断变化：\`${d.blockerCountDelta}\``
    );
  }

  lines.push('', '## Tier-A 阻断项（自动失败）');
  if (report.blockers.length === 0) lines.push('- 无（0 阻断）');
  else for (const b of report.blockers) lines.push(`- **\`${b.code}\`**：${b.detail}`);

  lines.push('', '## Tier-C 启发式告警（仅供工程复核，不自动阻断）');
  if (report.heuristicAlerts.length === 0) lines.push('- 无');
  else for (const a of report.heuristicAlerts) lines.push(`- **\`${a.code}\`**：${a.detail}`);

  lines.push('', '## Tier-D 人工与真机待验边界（`manualPending`）');
  for (const m of report.manualPending) {
    lines.push(`- [ ] **\`${m.id}\`**：${m.summary} *（边界：${m.automatedBoundary}）*`);
  }
  lines.push('');
  return lines.join('\n');
}

function parseArgs(argv) {
  const opts = {
    rootDir: DEFAULT_ROOT,
    jsonOut: path.join(DEFAULT_ROOT, DEFAULT_JSON_REL),
    markdownOut: null,
    baselinePath: null,
    write: true,
    skipChannels: false,
    quiet: false,
  };
  let jsonOutExplicit = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json' && argv[i + 1]) {
      opts.jsonOut = path.resolve(argv[++i]);
      jsonOutExplicit = true;
    } else if (a === '--markdown' && argv[i + 1]) {
      opts.markdownOut = path.resolve(argv[++i]);
    } else if (a === '--baseline' && argv[i + 1]) {
      opts.baselinePath = path.resolve(argv[++i]);
    } else if (a === '--root' && argv[i + 1]) {
      opts.rootDir = path.resolve(argv[++i]);
      if (!jsonOutExplicit) opts.jsonOut = path.join(opts.rootDir, DEFAULT_JSON_REL);
    } else if (a === '--no-write') {
      opts.write = false;
    } else if (a === '--skip-channels') {
      opts.skipChannels = true;
    } else if (a === '--quiet') {
      opts.quiet = true;
    }
  }
  return opts;
}

const isCli =
  process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === path.resolve(__filename).toLowerCase();

if (isCli) {
  const opts = parseArgs(process.argv.slice(2));
  let baseline = null;
  if (opts.baselinePath) {
    const baseLabel = path.basename(opts.baselinePath);
    if (!fs.existsSync(opts.baselinePath)) {
      process.stderr.write(`[health] ERROR: Baseline file not found (${baseLabel}).\n`);
      process.exit(1);
    }
    try {
      const parsedBaseline = JSON.parse(fs.readFileSync(opts.baselinePath, 'utf8'));
      if (!parsedBaseline || typeof parsedBaseline !== 'object' || Array.isArray(parsedBaseline)) {
        throw new Error('Baseline JSON root must be an object');
      }
      baseline = parsedBaseline;
    } catch (err) {
      process.stderr.write(`[health] ERROR: Failed to parse baseline JSON (${baseLabel}): ${err?.message || err}\n`);
      process.exit(1);
    }
  }
  generateHealthReport({ rootDir: opts.rootDir, skipChannels: opts.skipChannels, baseline })
    .then((report) => {
      const jsonText = `${JSON.stringify(report, null, 2)}\n`;
      if (PRIVATE_PATH_RE.test(jsonText)) {
        process.stderr.write('[health] ERROR: Refusing to emit report containing private user path.\n');
        process.exit(2);
      }
      if (opts.write && opts.jsonOut) {
        fs.mkdirSync(path.dirname(opts.jsonOut), { recursive: true });
        fs.writeFileSync(opts.jsonOut, jsonText, 'utf8');
      }
      if (opts.markdownOut) {
        fs.mkdirSync(path.dirname(opts.markdownOut), { recursive: true });
        fs.writeFileSync(opts.markdownOut, formatHealthMarkdown(report), 'utf8');
      }
      if (!opts.quiet) {
        const chSummary = report.facts.channels.skipped
          ? 'channels=skipped'
          : `channels=${report.facts.channels.channelCount} (native=${report.facts.channels.nativeTrack.totalBytes}B, esbuild=${report.facts.channels.esbuildTrack?.totalBytes ?? 'n/a'}B)`;
        process.stdout.write(
          `[health] ${report.meta.version}@${report.meta.git.headShort} status=${report.status} | blockers=${report.blockers.length} | alerts=${report.heuristicAlerts.length} | manualPending=${report.manualPending.length} | ${chSummary}\n`
        );
      }
      if (report.blockers.length > 0) process.exit(1);
    })
    .catch((err) => {
      process.stderr.write(`[health] ERROR: ${err?.stack || err}\n`);
      process.exit(1);
    });
}
