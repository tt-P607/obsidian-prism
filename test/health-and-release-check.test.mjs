import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  classifySourceFile,
  computeBaselineDiff,
  formatHealthMarkdown,
  generateHealthReport,
  isEmbeddedStringOrCssLine,
} from '../scripts/health-report.mjs';
import {
  CHANNEL_POLICIES,
  classifyVersion,
  evaluateDualTrackChannelBudgets,
  runReleaseCheck,
  VALID_CHANNELS,
} from '../scripts/release-check.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const PRIVATE_PATH_RE = /(?:[A-Z]:[\\/]Users[\\/]|\/(?:home|Users)\/)[\w.-]+[\\/]/i;

test('health-report: classifySourceFile separates handwritten, i18n, CSS, assets, native, workbench & generated files', () => {
  assert.equal(classifySourceFile('installer/common/GeneratedSsot.g.cs'), 'generated');
  assert.equal(classifySourceFile('installer/macos/Common/GeneratedSsot.g.swift'), 'generated');
  assert.equal(classifySourceFile('style.css'), 'cssAsset');
  assert.equal(classifySourceFile('installer/setup/Program.cs'), 'nativeInstaller');
  assert.equal(classifySourceFile('workbench/app.js'), 'workbenchTool');
  assert.equal(classifySourceFile('scripts/health-report.mjs'), 'toolingScript');
  assert.equal(classifySourceFile('src/daemon/dock-human-errors.mjs'), 'i18nDictionary');
  assert.equal(classifySourceFile('vendor/sidebar-studio/modules/01-assets-and-css.js'), 'staticAsset');
  assert.equal(classifySourceFile('vendor/effort-slider/model-sync-helper.js'), 'handwritten');
});

test('health-report: generates complete Tier A/C/D report with 0 blockers, 0 private paths, dual-track channels & baseline diff', async () => {
  const report = await generateHealthReport({ rootDir: ROOT, skipChannels: false });

  assert.equal(report.schemaVersion, 1);
  assert.equal(report.status, 'healthy', `Expected 0 Tier-A blockers, got: ${JSON.stringify(report.blockers)}`);
  assert.deepEqual(report.blockers, []);
  assert.equal(report.facts.boundaries.runtimeDependenciesCount, 0);
  assert.equal(report.facts.securityAndSync.versionSync.ok, true);
  assert.equal(report.facts.securityAndSync.configAlignment.aligned, true);
  assert.equal(report.facts.securityAndSync.securityRedteamGate.ok, true);
  assert.equal(report.facts.securityAndSync.runtimeHtmlWriteCount, 0);
  assert.equal(report.facts.monoliths.ghostCount, 0);
  assert.equal(report.facts.monoliths.shrunkenUnder800HighCapCount, 0);
  assert.ok(report.facts.securityAndSync.adrCount >= 15, 'Must discover ADR-001..ADR-015');
  assert.ok(report.facts.securityAndSync.gateSuiteCount >= 6, 'Must discover >= 6 gate suites');
  assert.equal(report.facts.channels.skipped, false);
  assert.equal(report.facts.channels.channelCount, 33);
  assert.equal(report.facts.channels.nativeTrack.overBudgetCount, 0);
  assert.ok(report.facts.boundaries.uiCoreAudit.fileCount >= 14);
  assert.ok(Array.isArray(report.manualPending) && report.manualPending.length >= 6);
  assert.ok(
    report.manualPending.some((m) => m.id === 'high-refresh-300hz-device-acceptance'),
    'manualPending must explicitly declare 300Hz real-device boundary'
  );

  // Strict privacy invariant: zero machine/user home paths in JSON or Markdown output
  const jsonText = JSON.stringify(report, null, 2);
  assert.equal(PRIVATE_PATH_RE.test(jsonText), false, 'Health JSON must contain 0 private user paths');
  const mdText = formatHealthMarkdown(report);
  assert.equal(PRIVATE_PATH_RE.test(mdText), false, 'Health Markdown must contain 0 private user paths');
  assert.ok(mdText.includes('Tier-D 人工与真机待验边界'), 'Markdown must include Tier-D manualPending section');

  // Baseline diff computation
  const prev = structuredClone(report);
  prev.facts.inventory.sourceCodeTotal -= 2;
  prev.facts.readability.denseLineTotal += 5;
  const diff = computeBaselineDiff(report, prev);
  assert.equal(diff.sourceCodeTotalDelta, 2);
  assert.equal(diff.denseLineTotalDelta, -5);
  assert.equal(diff.blockerCountDelta, 0);
});

test('health-report CLI: supports --json, --markdown, and --baseline in isolated temp directory', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-health-cli-'));
  try {
    const baseJson = path.join(tmpDir, 'base.json');
    const curJson = path.join(tmpDir, 'cur.json');
    const curMd = path.join(tmpDir, 'cur.md');

    const r1 = spawnSync(
      process.execPath,
      ['scripts/health-report.mjs', '--skip-channels', '--json', baseJson],
      { cwd: ROOT, encoding: 'utf8', windowsHide: true }
    );
    assert.equal(r1.status, 0, `First health CLI run failed: ${r1.stderr}`);
    assert.equal(fs.existsSync(baseJson), true);

    const r2 = spawnSync(
      process.execPath,
      ['scripts/health-report.mjs', '--skip-channels', '--baseline', baseJson, '--json', curJson, '--markdown', curMd],
      { cwd: ROOT, encoding: 'utf8', windowsHide: true }
    );
    assert.equal(r2.status, 0, `Second health CLI run failed: ${r2.stderr}`);
    const parsed = JSON.parse(fs.readFileSync(curJson, 'utf8'));
    assert.equal(parsed.baselineDiff.sourceCodeTotalDelta, 0);
    assert.equal(parsed.baselineDiff.blockerCountDelta, 0);
    assert.equal(PRIVATE_PATH_RE.test(fs.readFileSync(curJson, 'utf8')), false);
    assert.ok(fs.readFileSync(curMd, 'utf8').includes('相较基线变化'));

    // ATK-H1 regression: --json before --root must NOT be overwritten or pollute target dist/
    const explicitBeforeRoot = path.join(tmpDir, 'explicit-before-root.json');
    const rOrder = spawnSync(
      process.execPath,
      ['scripts/health-report.mjs', '--skip-channels', '--json', explicitBeforeRoot, '--root', ROOT],
      { cwd: ROOT, encoding: 'utf8', windowsHide: true }
    );
    assert.equal(rOrder.status, 0, `Arg-order health CLI run failed: ${rOrder.stderr}`);
    assert.equal(fs.existsSync(explicitBeforeRoot), true, '--root must not overwrite earlier explicit --json output path');

    // ATK-H2 regression: missing or corrupt --baseline must fail loudly with clean error (no silent exit 0 or raw stack)
    const rMissing = spawnSync(
      process.execPath,
      ['scripts/health-report.mjs', '--skip-channels', '--no-write', '--baseline', path.join(tmpDir, 'does-not-exist.json')],
      { cwd: ROOT, encoding: 'utf8', windowsHide: true }
    );
    assert.equal(rMissing.status, 1, 'Missing --baseline file must exit 1');
    assert.match(rMissing.stderr, /\[health\] ERROR: Baseline file not found/);

    const badJsonPath = path.join(tmpDir, 'corrupt-baseline.json');
    fs.writeFileSync(badJsonPath, '{not valid json', 'utf8');
    const rCorrupt = spawnSync(
      process.execPath,
      ['scripts/health-report.mjs', '--skip-channels', '--no-write', '--baseline', badJsonPath],
      { cwd: ROOT, encoding: 'utf8', windowsHide: true }
    );
    assert.equal(rCorrupt.status, 1, 'Corrupt --baseline JSON must exit 1');
    assert.match(rCorrupt.stderr, /\[health\] ERROR: Failed to parse baseline JSON/);
    assert.equal(rCorrupt.stderr.includes('<anonymous_script>'), false, 'Corrupt --baseline must not dump raw stack trace');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Stage 6 red-team regression locks: ATK-R1/G1/9b/DOC1 fail-closed & alignment guards', () => {
  // ATK-R1: dual-track channel budgets MUST fail closed when esbuildTrack is unavailable
  const noEsbuild = evaluateDualTrackChannelBudgets({
    skipped: false,
    nativeTrack: { overBudgetCount: 0 },
    esbuildTrack: null,
  });
  assert.equal(noEsbuild.ok, false, 'Dual-track check must fail closed when esbuild is unavailable');
  assert.match(noEsbuild.detail, /fail-closed/i);

  const bothOk = evaluateDualTrackChannelBudgets({
    skipped: false,
    nativeTrack: { overBudgetCount: 0 },
    esbuildTrack: { overBudgetCount: 0 },
  });
  assert.equal(bothOk.ok, true);

  const esbuildOver = evaluateDualTrackChannelBudgets({
    skipped: false,
    nativeTrack: { overBudgetCount: 0 },
    esbuildTrack: { overBudgetCount: 1 },
  });
  assert.equal(esbuildOver.ok, false);

  // ATK-G1: pure CSS/SVG literal (and compact .replace token expander) allowed; trailing/interpolated JS blocked
  assert.equal(isEmbeddedStringOrCssLine("const PANEL_CSS = 'body{color:red;background:black;}';"), true);
  assert.equal(
    isEmbeddedStringOrCssLine(
      "const EAR_CSS = ':host{color:$Vtxt);background:$Vbg);}'.replace(/\\$([PV])/g, (_, k) => ({ P: '--x-', V: 'var(--x-' })[k]);"
    ),
    true,
    'Legitimate embedded CSS literal with short token-expander .replace() stays allowed'
  );
  assert.equal(isEmbeddedStringOrCssLine("  'body{color:red;margin:0;padding:0;}',"), true);
  assert.equal(isEmbeddedStringOrCssLine('  ".ces-set-opts{display:flex;gap:4px;}";'), true);
  assert.equal(
    isEmbeddedStringOrCssLine("  'body{color:red;margin:0;padding:0;}';evil();"),
    false,
    'Trailing JS after standalone CSS literal line must never bypass anti-obfuscation gate'
  );
  assert.equal(
    isEmbeddedStringOrCssLine("const X_CSS='';function evil(x){const a=1;const b=2;const c=3;const d=4;return a+b+c+d+x;}"),
    false,
    'Trailing JS after CSS constant assignment must never bypass anti-obfuscation gate'
  );
  assert.equal(
    isEmbeddedStringOrCssLine("const X_CSS=`body{a:1;b:2;c:3;}${const a=1;const b=2;const c=3;const d=4;}`;"),
    false,
    'Interpolated JS inside template literal must never bypass anti-obfuscation gate'
  );
  assert.equal(
    isEmbeddedStringOrCssLine("const X_CSS='a;b;c;d;' + eval('a=1;b=2;c=3;d=4;');"),
    false,
    'eval() payload after CSS constant must never bypass anti-obfuscation gate'
  );

  // ATK-9b: Law 9b file enumeration must scan untracked files and fall back cleanly when .git is absent
  const i18nGateSrc = fs.readFileSync(path.join(ROOT, 'test', 'gates', 'i18n-and-version-sync.test.mjs'), 'utf8');
  assert.ok(i18nGateSrc.includes('--others'), 'Law 9b must enumerate untracked files via git ls-files --others');
  assert.ok(i18nGateSrc.includes('readdirSync'), 'Law 9b must fall back to fs.readdirSync when .git is absent');

  // ATK-DOC1: docs/ROADMAP.md must align with canonical Ch1 ceiling (< 512,000 B)
  const roadmap = fs.readFileSync(path.join(ROOT, 'docs', 'ROADMAP.md'), 'utf8');
  assert.equal(roadmap.includes('< 450,000 B'), false, 'docs/ROADMAP.md must not retain stale < 450,000 B ceiling');
  assert.ok(roadmap.includes('< 512,000 B'), 'docs/ROADMAP.md must declare canonical < 512,000 B ceiling');
});

test('release-check: classifies versions, enforces Dev/Beta/RC/Stable policies strictly read-only, and blocks invalid/prerelease stable promotion', async () => {
  assert.deepEqual([...VALID_CHANNELS], ['dev', 'beta', 'rc', 'stable']);
  assert.equal(classifyVersion('1.1.7-beta.5').prerelease, true);
  assert.equal(classifyVersion('1.1.7').prerelease, false);
  assert.equal(classifyVersion('not-a-version').valid, false);

  await assert.rejects(() => runReleaseCheck({ channel: 'nightly', rootDir: ROOT }), /Invalid release channel/);

  const devRes = await runReleaseCheck({ channel: 'dev', rootDir: ROOT, skipGates: true });
  assert.equal(devRes.readOnly, true);
  assert.equal(devRes.humanSignOffRequired, true);
  assert.equal(devRes.automatedPassed, false);
  assert.deepEqual(devRes.blockers.map(b => b.code), ['constitutional-gates']);
  assert.equal(devRes.releaseDecision, 'blocked');

  const betaRes = await runReleaseCheck({ channel: 'beta', rootDir: ROOT, skipGates: true, skipChannels: false });
  const hasEsbuild = fs.existsSync(path.join(ROOT, 'node_modules/esbuild/package.json'));
  assert.equal(betaRes.automatedPassed, false);
  assert.equal(betaRes.checks.find(c => c.id === 'dual-track-channel-budgets').ok, hasEsbuild);
  assert.deepEqual(betaRes.blockers.map(b => b.code),
    hasEsbuild ? ['constitutional-gates'] : ['dual-track-channel-budgets', 'constitutional-gates']);
  assert.ok(betaRes.checks.some((c) => c.id === 'version-ssot-sync' && c.ok));

  const rcRes = await runReleaseCheck({ channel: 'rc', rootDir: ROOT, skipGates: true, skipChannels: true });
  assert.equal(rcRes.automatedPassed, false);
  for (const code of ['constitutional-gates', 'dual-track-channel-budgets']) {
    assert.ok(rcRes.blockers.some(b => b.code === code));
  }
  assert.equal(rcRes.checks.find(c => c.id === 'clean-working-tree').ok, rcRes.git.available && !rcRes.git.dirtyCount);
  assert.equal(rcRes.checks.find(c => c.id === 'biome-zero-errors').ok,
    fs.existsSync(path.join(ROOT, 'node_modules/@biomejs/biome/bin/biome')));
  assert.ok(rcRes.checks.some((c) => c.id === 'signing-policy-and-preflight' && c.ok));

  // A prerelease cannot be promoted even with diagnostic flags.
  const stableRes = await runReleaseCheck({ channel: 'stable', rootDir: ROOT, skipGates: true, skipChannels: true });
  assert.equal(stableRes.automatedPassed, false);
  assert.equal(stableRes.releaseDecision, 'blocked');
  assert.equal(stableRes.blockers.some(b => b.code === 'stable-non-prerelease-version'),
    stableRes.version.prerelease);
  for (const args of [['--chanel', 'stable'], ['--channel'], ['--json', '--skip-gates'], ['--allow-dirty']]) {
    const result = spawnSync(process.execPath, ['scripts/release-check.mjs', ...args], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Unknown option|Missing value/);
  }
  assert.ok(
    CHANNEL_POLICIES.stable.manualPending.includes('explicit-human-maintainer-stable-signoff'),
    'Stable policy must explicitly require human maintainer sign-off'
  );
});

test('CI & Release workflows enforce symmetric esbuild verification and 40-char SHA pinning', () => {
  const ciYml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  const releaseYml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');

  // CI gates job verifies both esbuild and native-fallback tracks + health report
  assert.ok(ciYml.includes('build-channels.mjs --no-write --compare'), 'ci.yml must verify esbuild channel build');
  assert.ok(ciYml.includes('build-channels.mjs --no-esbuild --no-write --compare'), 'ci.yml must verify native-fallback channel build');
  assert.ok(ciYml.includes('test/build-channels-esbuild.test.mjs'), 'ci.yml must run esbuild test suite with esbuild installed');
  assert.ok(ciYml.includes('npm run health -- --no-write'), 'ci.yml must run health report gate');

  assert.match(releaseYml.split('\n  build-windows:')[0], /node scripts\/release-check\.mjs --channel/);
  assert.ok(ciYml.split('\n  test:')[0].includes('test/health-and-release-check.test.mjs'));

  // CI test matrix job keeps end-user zero-node_modules execution path untouched (no npm ci inside test job)
  const testJobSection = ciYml.slice(ciYml.indexOf('\n  test:'));
  assert.equal(/\bnpm ci\b/.test(testJobSection), false, 'ci.yml test job must stay zero-node_modules to verify runtime fallback');

  // release.yml build-linux runs npm ci --ignore-scripts symmetrically with build-windows and build-macos
  const linuxJobSection = releaseYml.slice(releaseYml.indexOf('\n  build-linux:'), releaseYml.indexOf('\n  publish-release:'));
  assert.ok(linuxJobSection.includes('npm ci --ignore-scripts'), 'release.yml build-linux must install esbuild symmetrically');

  // Every `uses:` action in both workflows remains pinned to a 40-char commit SHA
  for (const [name, txt] of [['ci.yml', ciYml], ['release.yml', releaseYml]]) {
    for (const m of txt.matchAll(/uses:\s*([^\s#]+)/g)) {
      assert.match(m[1], /@[0-9a-f]{40}$/, `${name} action must be pinned to 40-char SHA: ${m[1]}`);
    }
  }
});
