#!/usr/bin/env node
// Cross-Theme Compatibility Matrix Runner (3 strictly separated targets:
// 1. Built-in zero-external-repo synthetic fixture
// 2. Public Borealis sibling repo (e.g. v0.2.2)
// 3. Dev Borealis sibling repo (e.g. v0.2.5)
// Never conflates synthetic pass with real external Borealis pass.)

import { spawnSync } from 'node:child_process';
import reader from '../src/channels/theme-pack-reader.cjs';
import ch30 from '../src/channels/builders-ch30.cjs';
import schema from '../src/config/schema.cjs';
import fs from 'node:fs';
import os from 'node:os';
import { stripVTControlCharacters } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveBorealisSourceDir } from '../test/helpers/read-borealis-sources.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, '..');

function parseArgs(argv) {
  const opts = {
    v022: null,
    v025: null,
    syntheticOnly: false,
    strictExternal: false,
    json: false,
    out: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const readValue = (flag) => {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        console.error(`[theme-matrix] ERROR: Missing required value for ${flag}`);
        process.exit(1);
      }
      i += 1;
      return next;
    };
    if (arg === '--v022') {
      opts.v022 = readValue('--v022');
    } else if (arg === '--v025') {
      opts.v025 = readValue('--v025');
    } else if (arg === '--synthetic-only') {
      opts.syntheticOnly = true;
    } else if (arg === '--strict-external') {
      opts.strictExternal = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--out') {
      opts.out = readValue('--out');
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: node scripts/test-theme-matrix.mjs [options]',
          '  --v022 <path>       Path to public Borealis repo root or prism-dlc directory',
          '  --v025 <path>       Path to dev Borealis repo root or prism-dlc directory',
          '  --synthetic-only    Run only built-in zero-external-repo synthetic matrix',
          '  --strict-external   Exit non-zero if any external Borealis target is missing or fails',
          '  --json              Print machine-readable JSON report to stdout',
          '  --out <file>        Write JSON report to <file>',
        ].join('\n'),
      );
      process.exit(0);
    } else {
      console.error(`[theme-matrix] ERROR: Unknown argument: ${arg}`);
      process.exit(1);
    }
  }
  if (opts.syntheticOnly && (opts.strictExternal || opts.v022 || opts.v025)) {
    console.error('[theme-matrix] ERROR: --synthetic-only cannot verify external inputs');
    process.exit(1);
  }
  return opts;
}

function discoverSibling(explicitPath, candidateNames) {
  if (explicitPath) {
    return resolveBorealisSourceDir(explicitPath, explicitPath);
  }
  const parents = [path.resolve(ROOT_DIR, '..'), path.resolve(ROOT_DIR, '../..')];
  for (const parent of parents) {
    for (const name of candidateNames) {
      const candidate = path.join(parent, name);
      const info = resolveBorealisSourceDir(candidate, candidate);
      if (info.exists) return info;
    }
  }
  return resolveBorealisSourceDir(path.resolve(ROOT_DIR, '../..', candidateNames[0]), path.resolve(ROOT_DIR, '../..', candidateNames[0]));
}

export function parseSpecOutput(raw) {
  const output = stripVTControlCharacters(raw);
  const counts = { tests: 0, pass: 0, fail: 0, skipped: 0, durationMs: 0 };
  const extract = (label) => {
    const m = new RegExp('^ℹ\\s+' + label + '\\s+([\\d.]+)\\s*$', 'm').exec(output);
    return m ? Number(m[1]) : 0;
  };
  counts.tests = extract('tests');
  counts.pass = extract('pass');
  counts.fail = extract('fail');
  counts.skipped = extract('skipped');
  counts.todo = extract('todo');
  counts.cancelled = extract('cancelled');
  counts.durationMs = Math.round(extract('duration_ms'));

  const failures = [];
  const failSectionIdx = output.indexOf('failing tests:');
  if (failSectionIdx >= 0) {
    const tail = output.slice(failSectionIdx);
    const lines = tail.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const titleMatch = /^\s*(?:✖|not ok|\*)\s+(.+?)\s+\([\d.]+ms\)\s*$/.exec(line);
      if (titleMatch) {
        const reasonLine = (lines[i + 1] || '').trim();
        failures.push({
          test: titleMatch[1].trim(),
          summary: reasonLine.slice(0, 240),
        });
      }
    }
  }
  return { counts, failures };
}

function runTestSuites(suites, extraEnv = {}) {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-theme-matrix-'));
  try {
    const env = {
      ...process.env,
      HOME: tmpHome,
      USERPROFILE: tmpHome,
      APPDATA: tmpHome,
      LOCALAPPDATA: tmpHome,
      ...extraEnv,
    };
    if (!('PRISM_BOREALIS_SRC_DIR' in extraEnv)) {
      delete env.PRISM_BOREALIS_SRC_DIR;
    }
    const started = Date.now();
    const res = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...suites], {
      cwd: ROOT_DIR,
      env,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    });
    const combined = `${res.stdout || ''}\n${res.stderr || ''}`;
    const parsed = parseSpecOutput(combined);
    return {
      exitCode: typeof res.status === 'number' ? res.status : 1,
      wallMs: Date.now() - started,
      ...parsed,
    };
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
}

export function passedTarget({ exitCode, counts }) {
  return exitCode === 0 && counts.tests > 0 && counts.tests === counts.pass &&
    counts.fail === 0 && counts.skipped === 0 && counts.todo === 0 && counts.cancelled === 0;
}

function runTarget(name, sourceKind, suites, sourceInfo = null) {
  if (sourceKind === 'external-repo' && !sourceInfo?.exists) {
    return {
      target: name,
      sourceKind,
      status: 'skipped-missing',
      version: null,
      manifestSha256: null,
      fileCount: 0,
      suites,
      counts: { tests: 0, pass: 0, fail: 0, skipped: 0, durationMs: 0 },
      failures: [],
    };
  }
  const extraEnv = sourceKind === 'external-repo' ? { PRISM_BOREALIS_SRC_DIR: sourceInfo.dir } : {};
  const result = runTestSuites(suites, extraEnv);
  return {
    target: name,
    sourceKind,
    status: passedTarget(result) ? 'pass' : 'fail',
    version: sourceInfo?.version || (sourceKind === 'builtin-synthetic' ? 'synthetic-fixture' : 'unknown'),
    manifestSha256: sourceInfo?.manifestSha256 || null,
    fileCount: sourceInfo?.fileCount || 0,
    resolvedFrom: sourceInfo?.resolvedFrom || 'builtin',
    suites,
    exitCode: result.exitCode,
    wallMs: result.wallMs,
    counts: result.counts,
    failures: result.failures,
  };
}

const BOREALIS_SUITES = ['test/theme-pack.test.mjs', 'test/borealis-transitions.test.mjs', 'test/prism-dock-ui.test.mjs'];

export function checkSignedBorealis(dir, name = 'borealis-release') {
  const info = resolveBorealisSourceDir(dir, dir);
  const suites = BOREALIS_SUITES;
  if (!info.exists) return runTarget(name, 'external-repo', suites, info);
  // Pin the requested standalone package. Never read a locally installed fallback.
  const isolated = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-signed-review-'));
  try {
    const opts = { dlcDir: isolated, standaloneDirs: [info.dir], rootDir: ROOT_DIR, noCache: true };
    const verified = reader.readVerifiedThemePackFiles('borealis', opts);
    if (verified?.source !== 'standalone' || verified.themeId !== 'borealis' ||
        verified.version !== info.version || verified.files.size !== info.fileCount) {
      throw new Error('Invalid signed Borealis input for ' + name);
    }
    const cfg = { ...schema.DEFAULT_CONFIG, themeId: 'borealis', borealisHomePreset: 'terracotta' };
    const bytes = Buffer.byteLength(ch30.buildThemePackChannel(cfg, { ...opts, verifiedThemePack: verified }));
    const result = runTarget(name, 'external-repo', suites, info);
    result.signedCh30Bytes = bytes;
    if (!bytes || bytes >= 1920000 || resolveBorealisSourceDir(dir, dir).manifestSha256 !== info.manifestSha256) {
      result.status = 'fail';
      result.failures.push({ test: 'Signed Ch30 budget and input stability' });
    }
    return result;
  } finally {
    fs.rmdirSync(isolated);
  }
}

function printHumanSummary(report) {
  console.log('=== Obsidian Prism Cross-Theme Compatibility Matrix ===');
  console.log(`Generated: ${report.generatedAt}`);
  for (const t of report.targets) {
    const shaShort = t.manifestSha256 ? t.manifestSha256.slice(0, 12) : 'n/a';
    console.log(
      `\n[${t.target}] status=${t.status} kind=${t.sourceKind} version=${t.version || 'n/a'} manifest=${shaShort} files=${t.fileCount}`,
    );
    if (t.status === 'skipped-missing') {
      console.log('  (external sibling repository not present on this machine)');
      continue;
    }
    console.log(
      `  tests=${t.counts.tests} pass=${t.counts.pass} fail=${t.counts.fail} skipped=${t.counts.skipped} duration=${t.wallMs}ms`,
    );
    for (const f of t.failures) {
      console.log(`  FAIL: ${f.test}`);
      if (f.summary) console.log(`        ${f.summary}`);
    }
  }
  console.log(
    `\nSummary: synthetic=${report.summary.syntheticStatus} externalChecked=${report.summary.externalChecked} externalPassing=${report.summary.externalPassing} externalDefects=${report.summary.externalDefectCount}`,
  );
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const targets = [];

  const syntheticTarget = runTarget('synthetic-core', 'builtin-synthetic', [
    'test/theme-compat-matrix.test.mjs',
    'test/theme-decoupling-and-interop.test.mjs',
  ]);
  targets.push(syntheticTarget);

  if (!opts.syntheticOnly) {
    const v022Info = discoverSibling(opts.v022, ['prism-borealis-console']);
    const v025Info = discoverSibling(opts.v025, ['prism-borealis-console-dev']);
    for (const [name, info] of [['borealis-public', v022Info], ['borealis-dev', v025Info]]) {
      targets.push(opts.strictExternal ? checkSignedBorealis(info.dir, name) : runTarget(name, 'external-repo', BOREALIS_SUITES, info));
    }
  }

  const externals = targets.filter((t) => t.sourceKind === 'external-repo');
  const externalChecked = externals.filter((t) => t.status !== 'skipped-missing').length;
  const externalPassing = externals.filter((t) => t.status === 'pass').length;
  const externalDefectCount = externals.reduce((acc, t) => acc + (t.counts?.fail || 0), 0);

  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    note: 'Synthetic fixture pass never substitutes for external Borealis repository verification.',
    targets,
    summary: {
      syntheticStatus: syntheticTarget.status,
      externalChecked,
      externalPassing,
      externalDefectCount,
    },
  };

  if (opts.out) {
    const absOut = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(absOut), { recursive: true });
    fs.writeFileSync(absOut, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printHumanSummary(report);
  }

  const syntheticFailed = syntheticTarget.status !== 'pass';
  const externalFailed =
    opts.strictExternal && externals.some((t) => t.status !== 'pass');
  process.exitCode = syntheticFailed || externalFailed ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
