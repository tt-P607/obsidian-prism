#!/usr/bin/env node
// Codified read-only release readiness check for Obsidian Prism (dev | beta | rc | stable).
// Strictly NEVER modifies versions, creates releases, pushes remotes, or fabricates human sign-off.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateHealthReport } from './health-report.mjs';
import { checkSignedBorealis } from './test-theme-matrix.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');

export const VALID_CHANNELS = Object.freeze(['dev', 'beta', 'rc', 'stable']);

export const CHANNEL_POLICIES = Object.freeze({
  dev: {
    requireGates: true,
    requireHealthClean: true,
    requireVersionSync: false,
    requireDualTrackChannels: false,
    requireBiomeZeroErrors: false,
    requireCleanTree: false,
    requireNonPrereleaseVersion: false,
    requireSignPathPreflightDoc: false,
    manualPending: ['local-smoke-of-modified-area', 'visual-spot-check-if-ui-changed'],
  },
  beta: {
    requireGates: true,
    requireHealthClean: true,
    requireVersionSync: true,
    requireDualTrackChannels: true,
    requireBiomeZeroErrors: false,
    requireCleanTree: false,
    requireNonPrereleaseVersion: false,
    requireSignPathPreflightDoc: false,
    manualPending: [
      'settings-live-roundtrip-ui',
      'live-cdp-host-compat-probe-brokenCritical-0',
      'affected-external-theme-and-third-party-spot-check',
      'maintainer-beta-release-authorization',
    ],
  },
  rc: {
    requireGates: true,
    requireHealthClean: true,
    requireVersionSync: true,
    requireDualTrackChannels: true,
    requireBiomeZeroErrors: true,
    requireCleanTree: true,
    requireNonPrereleaseVersion: false,
    requireSignPathPreflightDoc: true,
    manualPending: [
      'full-multi-os-test-suite-all-green',
      'cross-theme-borealis-live-coexistence',
      'cross-platform-native-installer-e2e',
      'high-refresh-300hz-device-acceptance',
      'visual-optical-review-dark-light',
      'maintainer-rc-signoff',
    ],
  },
  stable: {
    requireGates: true,
    requireHealthClean: true,
    requireVersionSync: true,
    requireDualTrackChannels: true,
    requireBiomeZeroErrors: true,
    requireCleanTree: true,
    requireNonPrereleaseVersion: true,
    requireSignPathPreflightDoc: true,
    manualPending: [
      'isolated-5-stage-zero-skip-acceptance-pack',
      'full-multi-os-test-suite-and-ci-all-green',
      'cross-theme-borealis-live-coexistence',
      'cross-platform-native-installer-e2e',
      'high-refresh-300hz-device-acceptance',
      'visual-optical-review-dark-light',
      'av-false-positive-and-signing-review',
      'explicit-human-maintainer-stable-signoff',
    ],
  },
});

export function classifyVersion(version) {
  const raw = String(version || '').trim();
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(raw);
  if (!match) return { valid: false, version: raw, prerelease: false, tag: null };
  return {
    valid: true,
    version: raw,
    prerelease: Boolean(match[4]),
    prereleaseLabel: match[4] || null,
    tag: `v${raw}`,
  };
}

function runSubprocessCheck(cmd, args, cwd) {
  const res = spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 10 * 1024 * 1024,
  });
  return {
    ok: res.status === 0,
    exitCode: res.status ?? 1,
    stderrTail: String(res.stderr || '').trim().split(/\r?\n/).slice(-5).join('\n'),
    stdoutTail: String(res.stdout || '').trim().split(/\r?\n/).slice(-5).join('\n'),
  };
}

function inspectBorealisInput(borealisDir) {
  if (!borealisDir) {
    return { declared: false, available: false, version: null };
  }
  const abs = path.resolve(borealisDir);
  if (!fs.existsSync(abs)) {
    return { declared: true, available: false, version: null };
  }
  const candManifest = [path.join(abs, 'dlc.manifest.json'), path.join(abs, 'prism-dlc', 'dlc.manifest.json')].find((p) =>
    fs.existsSync(p)
  );
  if (!candManifest) {
    return { declared: true, available: false, version: null };
  }
  try {
    const manifest = JSON.parse(fs.readFileSync(candManifest, 'utf8'));
    const available = manifest?.id === 'theme-borealis' && manifest.themeId === 'borealis' &&
      classifyVersion(manifest.version).valid && fs.existsSync(path.join(path.dirname(candManifest), 'borealis-client.js'));
    return { declared: true, available, id: manifest?.id || null, version: manifest?.version || null };
  } catch {
    return { declared: true, available: false, version: null };
  }
}

export function evaluateDualTrackChannelBudgets(ch) {
  if (!ch || ch.skipped) {
    return { ok: false, detail: 'skipped' };
  }
  const nativeOver = ch.nativeTrack?.overBudgetCount ?? 1;
  if (!ch.esbuildTrack) {
    return {
      ok: false,
      detail: `native overBudget=${nativeOver}, esbuild=unavailable (fail-closed: dual-track requires esbuild)`,
    };
  }
  const esbuildOver = ch.esbuildTrack.overBudgetCount;
  return {
    ok: nativeOver === 0 && esbuildOver === 0,
    detail: `native overBudget=${nativeOver}, esbuild overBudget=${esbuildOver}`,
  };
}

export async function runReleaseCheck({
  channel = 'dev',
  rootDir = DEFAULT_ROOT,
  skipGates = false,
  skipChannels = false,
  borealisDir = null,
} = {}) {
  const normalizedChannel = String(channel || '').trim().toLowerCase();
  if (!VALID_CHANNELS.includes(normalizedChannel)) {
    throw new Error(`Invalid release channel "${channel}". Expected one of: ${VALID_CHANNELS.join(', ')}`);
  }

  const resolvedRoot = path.resolve(rootDir);
  const policy = CHANNEL_POLICIES[normalizedChannel];
  const health = await generateHealthReport({
    rootDir: resolvedRoot,
    skipChannels: skipChannels || !policy.requireDualTrackChannels,
  });
  const versionInfo = classifyVersion(health.meta.version);
  const checks = [];
  const blockers = [];
  const advisories = [];

  const record = (id, required, ok, detail) => {
    checks.push({ id, required, ok, detail });
    if (required && !ok) blockers.push({ code: id, detail });
    else if (!required && !ok) advisories.push({ code: id, detail });
  };

  record('semver-valid', true, versionInfo.valid, versionInfo.valid ? versionInfo.version : `Invalid version: ${health.meta.version}`);

  if (policy.requireNonPrereleaseVersion) {
    record(
      'stable-non-prerelease-version',
      true,
      versionInfo.valid && !versionInfo.prerelease,
      versionInfo.prerelease
        ? `Current version "${versionInfo.version}" is a prerelease and not eligible for stable promotion`
        : `Stable semver ${versionInfo.version}`
    );
  } else if (normalizedChannel === 'beta' && !versionInfo.prerelease) {
    advisories.push({
      code: 'beta-channel-on-stable-version',
      detail: `Current package.json version "${versionInfo.version}" has no prerelease suffix`,
    });
  }

  record(
    'health-zero-tier-a-blockers',
    policy.requireHealthClean,
    health.blockers.length === 0,
    health.blockers.length === 0 ? '0 Tier-A blockers' : health.blockers.map((b) => `${b.code}: ${b.detail}`).join('; ')
  );

  if (policy.requireVersionSync) {
    const vs = health.facts.securityAndSync.versionSync;
    record('version-ssot-sync', true, vs.ok, `${vs.checkedCount} anchors (errors=${vs.errorCount})`);
  }

  if (policy.requireDualTrackChannels) {
    const dualEval = evaluateDualTrackChannelBudgets(health.facts.channels);
    record('dual-track-channel-budgets', true, dualEval.ok, dualEval.detail);
  }

  if (skipGates && policy.requireGates) {
    record('constitutional-gates', true, false, 'skipped (diagnostic run only)');
  } else if (policy.requireGates) {
    const gateRes = runSubprocessCheck(process.execPath, ['scripts/run-tests.mjs', '--gates'], resolvedRoot);
    record('constitutional-gates', true, gateRes.ok, gateRes.ok ? 'test:gates passed (exit 0)' : `exit=${gateRes.exitCode}`);
  }

  if (policy.requireVersionSync && !skipGates) {
    const result = runSubprocessCheck(process.execPath, [
      '--test', 'test/settings-validity-matrix.test.mjs', 'test/config-migration-resilience.test.mjs',
    ], resolvedRoot);
    record('settings-and-migration', true, result.ok, result.ok ? 'passed' : 'failed');
  }

  if (policy.requireBiomeZeroErrors) {
    const biomeJs = path.join(resolvedRoot, 'node_modules', '@biomejs', 'biome', 'bin', 'biome');
    const biomeBin = path.join(
      resolvedRoot,
      'node_modules',
      '.bin',
      process.platform === 'win32' ? 'biome.cmd' : 'biome'
    );
    if (fs.existsSync(biomeJs)) {
      const lintRes = runSubprocessCheck(
        process.execPath,
        [biomeJs, 'lint', '--diagnostic-level=error', '--reporter=concise', '.'],
        resolvedRoot
      );
      record('biome-zero-errors', true, lintRes.ok, lintRes.ok ? '0 Biome errors' : `exit=${lintRes.exitCode}`);
    } else if (fs.existsSync(biomeBin)) {
      const lintRes = runSubprocessCheck(
        biomeBin,
        ['lint', '--diagnostic-level=error', '--reporter=concise', '.'],
        resolvedRoot
      );
      record('biome-zero-errors', true, lintRes.ok, lintRes.ok ? '0 Biome errors' : `exit=${lintRes.exitCode}`);
    } else {
      record('biome-zero-errors', true, false, 'Biome devDependency not installed (run npm ci)');
    }
  }

  if (policy.requireCleanTree) {
    const { available, dirtyCount } = health.meta.git;
    record('clean-working-tree', true, available && dirtyCount === 0,
      available ? 'dirtyCount=' + dirtyCount : 'Git status unavailable');
  }

  if (policy.requireSignPathPreflightDoc) {
    const releaseYml = path.join(resolvedRoot, '.github', 'workflows', 'release.yml');
    const signingPolicy = path.join(resolvedRoot, 'docs', 'CODE_SIGNING_POLICY.md');
    const hasPreflight =
      fs.existsSync(releaseYml) &&
      fs.existsSync(signingPolicy) &&
      fs.readFileSync(releaseYml, 'utf8').includes('SignPath Preflight');
    record('signing-policy-and-preflight', true, hasPreflight, hasPreflight ? 'present' : 'missing SignPath preflight or policy doc');
  }

  const borealisInput = inspectBorealisInput(borealisDir);
  if (borealisInput.declared && !borealisInput.available) {
    record('borealis-input-unavailable', true, false, 'Invalid or missing Borealis input');
  }

  if (borealisInput.available && !skipGates) {
    const result = checkSignedBorealis(borealisDir);
    borealisInput.tested = true;
    borealisInput.manifestSha256 = result.manifestSha256;
    borealisInput.signedCh30Bytes = result.signedCh30Bytes;
    borealisInput.counts = result.counts;
    record('signed-borealis-compatibility', true, result.status === 'pass',
      result.counts.pass + '/' + result.counts.tests + ' passed');
  } else {
    borealisInput.tested = false;
  }
  const automatedPassed = blockers.length === 0;
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    readOnly: true,
    channel: normalizedChannel,
    version: versionInfo,
    git: health.meta.git,
    automatedPassed,
    releaseDecision: automatedPassed ? 'automated-ready-pending-human-signoff' : 'blocked',
    humanSignOffRequired: true,
    checks,
    blockers,
    advisories,
    crossThemeInput: borealisInput,
    manualPending: policy.manualPending,
  };
}

function parseCliArgs(argv) {
  const opts = {
    channel: 'dev',
    rootDir: DEFAULT_ROOT,
    jsonOut: null,
    skipGates: false,
    skipChannels: false,
    borealisDir: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (['--channel', '--root', '--json', '--borealis-dir'].includes(a) &&
        (!argv[i + 1]?.trim() || argv[i + 1].startsWith('--'))) throw new Error('Missing value for ' + a);
    if (a === '--channel' && argv[i + 1]) opts.channel = argv[++i];
    else if (a === '--root' && argv[i + 1]) opts.rootDir = path.resolve(argv[++i]);
    else if (a === '--json' && argv[i + 1]) opts.jsonOut = path.resolve(argv[++i]);
    else if (a === '--borealis-dir' && argv[i + 1]) opts.borealisDir = argv[++i];
    else if (a === '--skip-gates') opts.skipGates = true;
    else if (a === '--skip-channels') opts.skipChannels = true;
    else throw new Error('Unknown option or missing value: ' + a);
  }
  return opts;
}

const isCli =
  process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === path.resolve(__filename).toLowerCase();

if (isCli) {
  let opts;
  try {
    opts = parseCliArgs(process.argv.slice(2));
  } catch (error) {
    console.error('[release:check] ' + error.message);
    process.exit(1);
  }
  runReleaseCheck(opts)
    .then((result) => {
      const jsonText = `${JSON.stringify(result, null, 2)}\n`;
      if (opts.jsonOut) {
        fs.mkdirSync(path.dirname(opts.jsonOut), { recursive: true });
        fs.writeFileSync(opts.jsonOut, jsonText, 'utf8');
      }
      process.stdout.write(
        `[release:check] channel=${result.channel} version=${result.version.version} automatedPassed=${result.automatedPassed} decision=${result.releaseDecision} blockers=${result.blockers.length} manualPending=${result.manualPending.length}\n`
      );
      if (result.blockers.length > 0) {
        for (const b of result.blockers) process.stdout.write(`  [BLOCKER] ${b.code}: ${b.detail}\n`);
        process.exit(1);
      }
    })
    .catch((err) => {
      process.stderr.write(`[release:check] ERROR: ${err?.message || err}\n`);
      process.exit(1);
    });
}
