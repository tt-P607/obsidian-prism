import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { CS_OUT_REL, SWIFT_OUT_REL, generateArtifacts, runCodegen } from '../scripts/codegen-installer-ssot.mjs';
import { collectCsSources } from '../scripts/build-installer.mjs';
import { listCommonCsFiles, readCommonCs, readSetupCs } from './helpers/read-cs-sources.mjs';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const installManifest = require(path.join(ROOT, 'src', 'platform', 'install-manifest.cjs'));
const schema = require(path.join(ROOT, 'src', 'config', 'schema.cjs'));
const teardown = require(path.join(ROOT, 'src', 'channels', 'teardown.cjs'));
const removeMod = require(path.join(ROOT, 'remove.js'));
const installPluginMod = require(path.join(ROOT, 'tools', 'install-plugin.cjs'));

function readUtf8(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function extractCsStringArray(src, name) {
  const re = new RegExp(`public static readonly string\\[\\] ${name} = new string\\[\\]\\s*\\{([\\s\\S]*?)\\};`);
  const m = src.match(re);
  assert.ok(m, `Missing C# array ${name}`);
  return [...m[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((x) => x[1]);
}

function extractSwiftStringArray(src, name) {
  const re = new RegExp(`static let ${name}: \\[String\\] = \\[([\\s\\S]*?)\\]`);
  const m = src.match(re);
  assert.ok(m, `Missing Swift array ${name}`);
  return [...m[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((x) => x[1]);
}

function extractCsEnumSpecs(src) {
  const m = src.match(/EnumSchemaSpecs\s*=\s*new string\[,\]\s*\{([\s\S]*?)\};/);
  assert.ok(m, 'Missing C# EnumSchemaSpecs');
  return [...m[1].matchAll(/\{\s*"([^"]*)"\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"\s*\}/g)].map((x) => [x[1], x[2], x[3]]);
}

function extractSwiftEnumSpecs(src) {
  const m = src.match(/enumSchemaSpecs:\s*\[\(String,\s*String,\s*String\)\]\s*=\s*\[([\s\S]*?)\n    \]/);
  assert.ok(m, 'Missing Swift enumSchemaSpecs');
  return [...m[1].matchAll(/\(\s*"([^"]*)"\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"\s*\)/g)].map((x) => [x[1], x[2], x[3]]);
}

function assertCleanUtf8Lf(rel) {
  const buf = fs.readFileSync(path.join(ROOT, rel));
  assert.equal(buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf, false, `${rel} must not have UTF-8 BOM`);
  assert.equal(buf.includes(0x0d), false, `${rel} must use pure LF`);
}

function checkSwiftBraceBalance(src, label) {
  let depth = 0;
  let inStr = false;
  let inTriple = false;
  let inLineComment = false;
  let inBlockComment = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') { inBlockComment = false; i++; }
      continue;
    }
    if (inTriple) {
      if (src.slice(i, i + 3) === '"""') { inTriple = false; i += 2; }
      else if (ch === '\\') i++;
      continue;
    }
    if (inStr) {
      if (ch === '\\') i++;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '/' && next === '/') { inLineComment = true; i++; continue; }
    if (ch === '/' && next === '*') { inBlockComment = true; i++; continue; }
    if (src.slice(i, i + 3) === '"""') { inTriple = true; i += 2; continue; }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      assert.ok(depth >= 0, `${label}: unmatched closing brace at index ${i}`);
    }
  }
  assert.equal(depth, 0, `${label}: unbalanced braces (final depth=${depth})`);
}

test('codegen-installer-ssot.mjs --check exits 0, is deterministic, and detects drift', () => {
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'codegen-installer-ssot.mjs'), '--check'], {
    cwd: ROOT,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(res.status, 0, `codegen --check failed:\n${res.stdout}\n${res.stderr}`);
  assertCleanUtf8Lf(CS_OUT_REL);
  assertCleanUtf8Lf(SWIFT_OUT_REL);

  const a = generateArtifacts(ROOT).files;
  const b = generateArtifacts(ROOT).files;
  assert.deepEqual(a, b, 'codegen output must be byte-for-byte deterministic');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-ssot-drift-'));
  try {
    const csDest = path.join(tmp, CS_OUT_REL);
    const swDest = path.join(tmp, SWIFT_OUT_REL);
    fs.mkdirSync(path.dirname(csDest), { recursive: true });
    fs.mkdirSync(path.dirname(swDest), { recursive: true });
    fs.writeFileSync(csDest, a[0].content + '// drift\n', 'utf8');
    fs.writeFileSync(swDest, a[1].content, 'utf8');
    const driftRes = runCodegen({ rootDir: ROOT, outDir: tmp, check: true });
    assert.equal(driftRes.ok, false, 'runCodegen --check must detect drifted generated file');
    assert.ok(driftRes.drifted.some((d) => d.includes(CS_OUT_REL)));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('PURGE_DATA_FILES (17/17), PROTECTED_USER_PATHS (15/15), and USER_OWNED_ASSET_PATHS (3/3) align across all 3 platforms', () => {
  const expectedPurge = [...installManifest.PURGE_DATA_FILES];
  assert.equal(expectedPurge.length, 17, 'Expected 17 canonical PURGE_DATA_FILES entries');
  assert.ok(expectedPurge.includes('obsidian-prism-drafts.json'));
  assert.ok(expectedPurge.includes('obsidian-prism-mascot-bond.json'));

  const genCs = readUtf8(CS_OUT_REL);
  const genSwift = readUtf8(SWIFT_OUT_REL);
  assert.deepEqual([...teardown.PURGE_DATA_FILES], expectedPurge, 'teardown.cjs must match install-manifest.cjs 17/17');
  assert.deepEqual([...removeMod.PURGE_EXACT_FILES], expectedPurge, 'remove.js must match install-manifest.cjs 17/17');
  assert.deepEqual(extractCsStringArray(genCs, 'PurgeDataFiles'), expectedPurge, 'GeneratedSsot.g.cs PurgeDataFiles must match 17/17');
  assert.deepEqual(extractSwiftStringArray(genSwift, 'purgeDataFiles'), expectedPurge, 'GeneratedSsot.g.swift purgeDataFiles must match 17/17');

  // tools/install-plugin.cjs (+ src/platform/install-plugin/*.cjs) must consume im.PURGE_DATA_FILES directly (no stale hardcoded list)
  const installPluginSrc = [
    readUtf8('tools/install-plugin.cjs'),
    readUtf8('src/platform/install-plugin/uninstall-flow.cjs'),
  ].join('\n');
  assert.ok(installPluginSrc.includes('for (const name of im.PURGE_DATA_FILES)'), 'install-plugin uninstall-flow must iterate im.PURGE_DATA_FILES');

  // remove.js fallback array must also retain all 17 entries
  const removeSrc = readUtf8('remove.js');
  for (const name of expectedPurge) {
    if (name === 'obsidian-prism-usage-rollup-cache.json') {
      assert.ok(removeSrc.includes('USAGE_ROLLUP_CACHE_FILENAME'), 'remove.js fallback must include USAGE_ROLLUP_CACHE_FILENAME');
    } else {
      assert.ok(removeSrc.includes(`'${name}'`), `remove.js fallback missing ${name}`);
    }
  }

  // Windows setup/*.cs and macOS Setup/main.swift must consume GeneratedSsot with zero-downgrade symlink guards
  const programCs = readSetupCs();
  assert.ok(programCs.includes('foreach (string f in GeneratedSsot.PurgeDataFiles) SafeDeleteFileNoReparsePoint('), 'setup/*.cs must purge via GeneratedSsot.PurgeDataFiles + SafeDeleteFileNoReparsePoint');
  assert.equal(programCs.includes('string[] exactFiles ='), false, 'setup/*.cs must not keep legacy hardcoded purge array');

  const mainSwift = readUtf8('installer/macos/Setup/main.swift');
  assert.ok(mainSwift.includes('for name in GeneratedSsot.purgeDataFiles {'), 'main.swift must purge via GeneratedSsot.purgeDataFiles');
  assert.ok(mainSwift.includes('!isSymbolicLink(fp) && isRegularFileNoSymlink(fp)'), 'main.swift must guard purge deletions with !isSymbolicLink && isRegularFileNoSymlink');
  assert.equal(mainSwift.includes('let exactFiles ='), false, 'main.swift must not keep legacy hardcoded purge array');

  // PROTECTED_USER_PATHS (15/15) and USER_OWNED_ASSET_PATHS (3/3)
  const expectedProtected = [...installManifest.PROTECTED_USER_PATHS];
  const expectedOwned = [...installManifest.USER_OWNED_ASSET_PATHS];
  assert.deepEqual(extractCsStringArray(genCs, 'ProtectedUserPaths'), expectedProtected);
  assert.deepEqual(extractSwiftStringArray(genSwift, 'protectedUserPaths'), expectedProtected);
  assert.deepEqual(extractCsStringArray(genCs, 'UserOwnedAssetPaths'), expectedOwned);
  assert.deepEqual(extractSwiftStringArray(genSwift, 'userOwnedAssetPaths'), expectedOwned);

  const imCs = readUtf8('installer/common/InstallManifest.cs');
  const imSwift = readUtf8('installer/macos/Common/InstallManifest.swift');
  for (const p of expectedProtected) {
    assert.ok(imCs.includes(`"${p}"`), `InstallManifest.cs missing protected path ${p}`);
    assert.ok(imSwift.includes(`"${p}"`), `InstallManifest.swift missing protected path ${p}`);
  }
  for (const p of expectedOwned) {
    assert.ok(imCs.includes(`"${p}"`), `InstallManifest.cs missing user-owned path ${p}`);
    assert.ok(imSwift.includes(`"${p}"`), `InstallManifest.swift missing user-owned path ${p}`);
  }
});

test('GeneratedSsot CONFIG_SCHEMA tables stay 100% aligned with schema.cjs, installer/common/*.cs, and CdpClient.swift', () => {
  const genCs = readUtf8(CS_OUT_REL);
  const genSwift = readUtf8(SWIFT_OUT_REL);
  const cdpCs = readCommonCs({ exclude: ['GeneratedSsot.g.cs'] });
  const cdpSwift = readUtf8('installer/macos/Common/CdpClient.swift');

  const expectedEnums = Object.entries(schema.CONFIG_SCHEMA)
    .filter(([, s]) => !s.optional && s.type === 'enum')
    .map(([k, s]) => {
      const joined = s.values.join(',');
      const spec = joined === schema.CONFIG_SCHEMA.language.values.join(',')
        ? 'L'
        : (joined === 'auto,on,off' ? 'A' : (joined === 'on,off' ? 'O' : joined));
      return [k, String(s.default), spec];
    });

  assert.deepEqual(extractCsEnumSpecs(genCs), expectedEnums);
  assert.deepEqual(extractSwiftEnumSpecs(genSwift), expectedEnums);

  // Non-generated installer/common/*.cs must consume GeneratedSsot directly without duplicating EnumSchemaSpecs
  assert.equal(
    /EnumSchemaSpecs\s*=\s*new\s+string\[,\]/.test(cdpCs),
    false,
    'Non-generated installer/common/*.cs must not duplicate EnumSchemaSpecs literal'
  );
  for (const sym of [
    'GeneratedSsot.EnumSchemaSpecs',
    'GeneratedSsot.BoolSchemaDefaultTrueKeys',
    'GeneratedSsot.BoolSchemaDefaultFalseKeys',
    'GeneratedSsot.StringSchemaKeys',
    'GeneratedSsot.StrictOnBoolKeys',
    'GeneratedSsot.NotOffBoolKeys',
    'GeneratedSsot.BoolToOnOffKeys',
    'GeneratedSsot.StringAliasPairs',
    'GeneratedSsot.BoolOnOffAliasPairs',
    'GeneratedSsot.LegacyValueMaps',
  ]) {
    assert.ok(cdpCs.includes(sym), `Non-generated installer/common/*.cs must consume ${sym}`);
  }

  // Non-generated installer/macos/Common/CdpClient.swift must consume GeneratedSsot directly without duplicating enumSchemaSpecs
  assert.equal(
    /private\s+static\s+let\s+enumSchemaSpecs\s*:/.test(cdpSwift),
    false,
    'CdpClient.swift must not duplicate enumSchemaSpecs literal'
  );
  for (const sym of [
    'GeneratedSsot.enumSchemaSpecs',
    'GeneratedSsot.boolSchemaDefaultTrueKeys',
    'GeneratedSsot.boolSchemaDefaultFalseKeys',
    'GeneratedSsot.stringSchemaKeys',
    'GeneratedSsot.strictOnBoolKeys',
    'GeneratedSsot.notOffBoolKeys',
    'GeneratedSsot.boolToOnOffKeys',
    'GeneratedSsot.stringAliasPairs',
    'GeneratedSsot.boolOnOffAliasPairs',
    'GeneratedSsot.legacyValueMaps',
  ]) {
    assert.ok(cdpSwift.includes(sym), `CdpClient.swift must consume ${sym}`);
  }

  for (const [csName, swName, pred] of [
    ['BoolSchemaDefaultTrueKeys', 'boolSchemaDefaultTrueKeys', (s) => !s.optional && s.type === 'boolean' && s.default === true],
    ['BoolSchemaDefaultFalseKeys', 'boolSchemaDefaultFalseKeys', (s) => !s.optional && s.type === 'boolean' && s.default === false],
    ['StringSchemaKeys', 'stringSchemaKeys', (s) => !s.optional && s.type === 'string'],
    ['StrictOnBoolKeys', 'strictOnBoolKeys', (s) => s.stringBoolMode === 'strictOn'],
    ['NotOffBoolKeys', 'notOffBoolKeys', (s) => s.stringBoolMode === 'notOff'],
    ['BoolToOnOffKeys', 'boolToOnOffKeys', (s) => Boolean(s.coerceBoolToOnOff)],
  ]) {
    const expected = Object.entries(schema.CONFIG_SCHEMA).filter(([, s]) => pred(s)).map(([k]) => k);
    assert.deepEqual(extractCsStringArray(genCs, csName), expected, `GeneratedSsot.g.cs ${csName} mismatch`);
    assert.deepEqual(extractSwiftStringArray(genSwift, swName), expected, `GeneratedSsot.g.swift ${swName} mismatch`);
  }
});

test('Build scripts, macOS inline swiftc tests, and Setup/main.swift monolith rescue invariants hold', () => {
  const buildWin = readUtf8('scripts/build-installer.mjs');
  const buildMac = readUtf8('scripts/build-macos.mjs');
  const macTest = readUtf8('test/macos-installer.test.mjs');

  const watcherCommonFiles = collectCsSources('installer/common', { exclude: ['InstallManifest.cs'] }).map((p) => path.basename(p));
  const setupCommonFiles = collectCsSources('installer/common').map((p) => path.basename(p));
  assert.ok(watcherCommonFiles.includes('GeneratedSsot.g.cs'), 'build-installer.mjs watcher common sources must include GeneratedSsot.g.cs');
  assert.ok(setupCommonFiles.includes('GeneratedSsot.g.cs'), 'build-installer.mjs setup common sources must include GeneratedSsot.g.cs');
  assert.equal((buildWin.match(/collectCsSources\(/g) || []).length >= 5, true, 'build-installer.mjs must collect C# sources deterministically by directory');
  assert.equal((buildMac.match(/commonGeneratedSsot/g) || []).length >= 3, true, 'build-macos.mjs must compile GeneratedSsot.g.swift in both watcher and setup');
  assert.ok(buildMac.includes("LosslessLauncher.swift"), 'build-macos.mjs must compile LosslessLauncher.swift in setup');
  assert.equal((macTest.match(/'GeneratedSsot\.g'/g) || []).length, 2, 'test/macos-installer.test.mjs must include GeneratedSsot.g in both inline xcrun swiftc source arrays');

  // Verify monolith size rescue & new-file caps (<= 800 lines / 40,960 B)
  const mainSwiftBuf = fs.readFileSync(path.join(ROOT, 'installer/macos/Setup/main.swift'));
  assert.ok(mainSwiftBuf.length < 135000, `main.swift must keep >19 KB headroom under 154,603 B ratchet (got ${mainSwiftBuf.length} B)`);
  for (const rel of [CS_OUT_REL, SWIFT_OUT_REL, 'installer/macos/Setup/LosslessLauncher.swift']) {
    assertCleanUtf8Lf(rel);
    const buf = fs.readFileSync(path.join(ROOT, rel));
    const lines = buf.toString('utf8').split(/\r?\n/).length;
    assert.ok(lines <= 800, `${rel}: ${lines} lines exceeds 800-line cap`);
    assert.ok(buf.length <= 40960, `${rel}: ${buf.length} bytes exceeds 40 KB cap`);
  }

  // Structural Swift brace balance check across all modified/new Swift files
  checkSwiftBraceBalance(readUtf8(SWIFT_OUT_REL), SWIFT_OUT_REL);
  checkSwiftBraceBalance(readUtf8('installer/macos/Setup/LosslessLauncher.swift'), 'LosslessLauncher.swift');
  checkSwiftBraceBalance(readUtf8('installer/macos/Setup/main.swift'), 'Setup/main.swift');
});

test('install-plugin.cjs and remove.js purge all 17 regular PURGE_DATA_FILES and refuse malicious symlinks', async () => {
  const purgeList = [...installManifest.PURGE_DATA_FILES];

  for (const mode of ['install-plugin', 'remove']) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `prism-ssot-purge-${mode}-`));
    try {
      const geminiRoot = path.join(tmp, '.gemini');
      const hostCfgDir = path.join(geminiRoot, 'config');
      const targetDir = path.join(hostCfgDir, 'plugins', 'obsidian-prism');
      const victimDir = path.join(tmp, 'victim-dir');
      const victimFile = path.join(tmp, 'victim-secret.txt');
      fs.mkdirSync(targetDir, { recursive: true });
      fs.mkdirSync(victimDir, { recursive: true });
      fs.writeFileSync(victimFile, 'DO-NOT-DELETE', 'utf8');
      fs.writeFileSync(path.join(victimDir, 'keep.txt'), 'DO-NOT-DELETE', 'utf8');

      // Seed all 17 regular files first
      for (const name of purgeList) {
        fs.writeFileSync(path.join(hostCfgDir, name), '{"seeded":true}', 'utf8');
      }

      // Replace drafts & mascot-bond with malicious symlinks (fallback to directory junction if Windows denies file symlinks)
      const linkedNames = [];
      for (const cand of ['obsidian-prism-drafts.json', 'obsidian-prism-mascot-bond.json']) {
        const fp = path.join(hostCfgDir, cand);
        fs.unlinkSync(fp);
        try {
          fs.symlinkSync(victimFile, fp, 'file');
          linkedNames.push({ name: cand, type: 'file' });
        } catch {
          fs.symlinkSync(victimDir, fp, 'junction');
          linkedNames.push({ name: cand, type: 'junction' });
        }
      }

      if (mode === 'install-plugin') {
        const res = await installPluginMod.uninstallPlugin({
          targetDir,
          hostConfigDir: hostCfgDir,
          noCdp: true,
          syncShortcuts: false,
          purgeData: true,
        });
        assert.equal(res.ok, true);
      } else {
        removeMod.purgeUserPluginData({ hostConfigDir: hostCfgDir });
      }

      for (const name of purgeList) {
        const fp = path.join(hostCfgDir, name);
        if (linkedNames.some((l) => l.name === name)) {
          // Symlink/junction target must never be deleted or followed
          assert.equal(fs.existsSync(fp), true, `${mode}: symlink entry ${name} must not be unlinked`);
        } else {
          assert.equal(fs.existsSync(fp), false, `${mode}: regular file ${name} must be purged`);
        }
      }
      assert.equal(fs.readFileSync(victimFile, 'utf8'), 'DO-NOT-DELETE', `${mode}: victim file must remain untouched`);
      assert.equal(fs.readFileSync(path.join(victimDir, 'keep.txt'), 'utf8'), 'DO-NOT-DELETE', `${mode}: victim dir must remain untouched`);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
});

test('Windows GeneratedSsot.g.cs compiles cleanly with csc /warnaserror and matches 17/17 purge items + refuses reparse points', (t) => {
  if (process.platform !== 'win32') {
    t.skip('Windows csc.exe test');
    return;
  }
  const winDir = process.env.WINDIR || 'C:\\Windows';
  const csc = [
    path.join(winDir, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    path.join(winDir, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
  ].find((p) => fs.existsSync(p));
  if (!csc) {
    t.skip('csc.exe not available');
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-ssot-cs-'));
  try {
    const hostCfgDir = path.join(tmp, 'cfg');
    const victimDir = path.join(tmp, 'victim');
    fs.mkdirSync(hostCfgDir, { recursive: true });
    fs.mkdirSync(victimDir, { recursive: true });
    fs.writeFileSync(path.join(victimDir, 'keep.txt'), 'KEEP', 'utf8');

    for (const name of installManifest.PURGE_DATA_FILES) {
      fs.writeFileSync(path.join(hostCfgDir, name), '{}', 'utf8');
    }
    const junctionName = 'obsidian-prism-mascot-bond.json';
    fs.unlinkSync(path.join(hostCfgDir, junctionName));
    fs.symlinkSync(victimDir, path.join(hostCfgDir, junctionName), 'junction');

    const probeCs = path.join(tmp, 'Probe.cs');
    const probeExe = path.join(tmp, 'Probe.exe');
    fs.writeFileSync(probeCs, `
using System;
using System.IO;
using AgyClaudeStyle.Installer;
class Probe {
    static bool IsReparse(string p) {
        try { return (File.GetAttributes(p) & FileAttributes.ReparsePoint) != 0; }
        catch { return true; }
    }
    static int Main(string[] args) {
        string dir = args[0];
        foreach (string f in GeneratedSsot.PurgeDataFiles) {
            string fp = Path.Combine(dir, f);
            if (!File.Exists(fp) || IsReparse(fp)) continue;
            File.Delete(fp);
        }
        Console.WriteLine(string.Join("|", GeneratedSsot.PurgeDataFiles));
        return 0;
    }
}
`, 'utf8');

    execFileSync(csc, [
      '/nologo', '/utf8output', '/warnaserror', '/target:exe', `/out:${probeExe}`,
      path.join(ROOT, CS_OUT_REL),
      probeCs,
    ], { stdio: 'pipe' });

    const out = execFileSync(probeExe, [hostCfgDir], { encoding: 'utf8' }).trim();
    assert.deepEqual(out.split('|'), [...installManifest.PURGE_DATA_FILES]);
    for (const name of installManifest.PURGE_DATA_FILES) {
      const fp = path.join(hostCfgDir, name);
      if (name === junctionName) {
        assert.equal(fs.existsSync(fp), true, 'Reparse point must not be followed or deleted');
      } else {
        assert.equal(fs.existsSync(fp), false, `Regular file ${name} must be deleted`);
      }
    }
    assert.equal(fs.readFileSync(path.join(victimDir, 'keep.txt'), 'utf8'), 'KEEP');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Windows DiagnosticLog.SwallowExpected records bounded ring entries, stays silent by default, and emits on PRISM_DEBUG_INSTALLER=1', (t) => {
  if (process.platform !== 'win32') {
    t.skip('Windows-only csc.exe probe');
    return;
  }
  const winDir = process.env.WINDIR || 'C:\\Windows';
  const csc = [
    path.join(winDir, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    path.join(winDir, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
  ].find((p) => fs.existsSync(p));
  if (!csc) {
    t.skip('csc.exe not available');
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-diag-log-'));
  try {
    const cfgDir = path.join(tmp, 'badcfg');
    fs.mkdirSync(cfgDir, { recursive: true });
    fs.writeFileSync(path.join(cfgDir, 'config.json'), '{broken json', 'utf8');

    const probeCs = path.join(tmp, 'DiagProbe.cs');
    const probeExe = path.join(tmp, 'DiagProbe.exe');
    fs.writeFileSync(
      probeCs,
      [
        'using System;',
        'using AgyClaudeStyle;',
        'class DiagProbe {',
        '  static int Main(string[] args) {',
        '    DiagnosticLog.Clear();',
        '    var cfg = CdpHelper.ReadConfig(args[0], null);',
        '    var entries = DiagnosticLog.GetRecentEntries();',
        '    Console.WriteLine("COUNT=" + entries.Length);',
        '    Console.WriteLine("HAS_TAG=" + (entries.Length > 0 && entries[0].Contains("config.read")));',
        '    Console.WriteLine("THEME=" + (cfg.ContainsKey("themeId") ? cfg["themeId"] : ""));',
        '    for (int i = 0; i < 150; i++) DiagnosticLog.SwallowExpected("ring." + i, new InvalidOperationException("m" + i));',
        '    var bounded = DiagnosticLog.GetRecentEntries();',
        '    Console.WriteLine("BOUNDED=" + bounded.Length);',
        '    Console.WriteLine("LAST=" + bounded[bounded.Length - 1]);',
        '    return 0;',
        '  }',
        '}',
      ].join('\n'),
      'utf8'
    );

    execFileSync(
      csc,
      [
        '/nologo',
        '/utf8output',
        '/codepage:65001',
        '/warnaserror',
        '/target:exe',
        `/out:${probeExe}`,
        '/r:System.dll',
        '/r:System.Core.dll',
        '/r:System.Net.Http.dll',
        ...listCommonCsFiles({ root: ROOT }),
        probeCs,
      ],
      { stdio: 'pipe' }
    );

    const silentRun = spawnSync(probeExe, [cfgDir], {
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, PRISM_DEBUG_INSTALLER: '' },
    });
    assert.equal(silentRun.status, 0, silentRun.stderr);
    assert.match(silentRun.stdout, /COUNT=1/);
    assert.match(silentRun.stdout, /HAS_TAG=True/);
    assert.match(silentRun.stdout, /THEME=classic/);
    assert.match(silentRun.stdout, /BOUNDED=128/);
    assert.match(silentRun.stdout, /LAST=.*ring\.149: InvalidOperationException: m149/);
    assert.equal(silentRun.stderr.trim(), '', 'DiagnosticLog must remain silent on stderr by default');

    const debugRun = spawnSync(probeExe, [cfgDir], {
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, PRISM_DEBUG_INSTALLER: '1' },
    });
    assert.equal(debugRun.status, 0, debugRun.stderr);
    assert.match(debugRun.stderr, /\[obsidian-prism\]\[diag\].*config\.read:/);

    // P1-7 regression: redact UserProfile (\, /, \\, case-insensitive), URL credentials/query/fragment, Bearer/sk- tokens, and flatten CR/LF
    const redactCs = path.join(tmp, 'DiagRedactProbe.cs');
    const redactExe = path.join(tmp, 'DiagRedactProbe.exe');
    fs.writeFileSync(
      redactCs,
      [
        'using System;',
        'using AgyClaudeStyle;',
        'class DiagRedactProbe {',
        '  static int Main() {',
        '    DiagnosticLog.Clear();',
        '    string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);',
        '    string homeSlash = home.Replace("\\\\", "/");',
        '    string homeDouble = home.Replace("\\\\", "\\\\\\\\");',
        '    string rawMsg = "Paths " + home.ToLowerInvariant() + "\\\\secret\\\\a.json " + homeSlash + "/b.json " + homeDouble + "\\\\\\\\c.json " +',
        '      "url=https://alice:topsecret@example.com/cb?token=tok123&sig=sig456#t=boot789 " +',
        '      "git=https://ghp_passwordlessToken777@github.com/org/repo.git " +',
        '      "auth=Bearer secretBearer9999 key=sk-proj-secret1234567890\\r\\nFORGED_LINE";',
        '    DiagnosticLog.SwallowExpected("red\\r\\ntag", new InvalidOperationException(rawMsg));',
        '    var entries = DiagnosticLog.GetRecentEntries();',
        '    Console.WriteLine("ENTRY=" + entries[0]);',
        '    Console.WriteLine("HAS_NEWLINE=" + (entries[0].Contains("\\n") || entries[0].Contains("\\r")));',
        '    return 0;',
        '  }',
        '}',
      ].join('\n'),
      'utf8'
    );
    execFileSync(
      csc,
      [
        '/nologo',
        '/utf8output',
        '/codepage:65001',
        '/warnaserror',
        '/target:exe',
        `/out:${redactExe}`,
        '/r:System.dll',
        '/r:System.Core.dll',
        '/r:System.Net.Http.dll',
        ...listCommonCsFiles({ root: ROOT }),
        redactCs,
      ],
      { stdio: 'pipe' }
    );
    const redactRun = spawnSync(redactExe, [], {
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, PRISM_DEBUG_INSTALLER: '1' },
    });
    assert.equal(redactRun.status, 0, redactRun.stderr);
    const combined = `${redactRun.stdout}\n${redactRun.stderr}`;
    const realHome = os.homedir();
    assert.equal(combined.toLowerCase().includes(realHome.toLowerCase()), false, 'DiagnosticLog must redact UserProfile in all path encodings');
    assert.equal(combined.includes(realHome.replace(/\\/g, '/')), false, 'DiagnosticLog must redact forward-slash UserProfile');
    assert.equal(combined.includes(realHome.replace(/\\/g, '\\\\')), false, 'DiagnosticLog must redact JSON-escaped UserProfile');
    for (const secret of ['topsecret', 'ghp_passwordlessToken777', 'tok123', 'sig456', 'boot789', 'secretBearer9999', 'sk-proj-secret1234567890']) {
      assert.equal(combined.includes(secret), false, `DiagnosticLog must redact secret: ${secret}`);
    }
    assert.match(redactRun.stdout, /ENTRY=.*<USER_HOME>\\secret\\a\.json <USER_HOME>\/b\.json <USER_HOME>\\\\c\.json/);
    assert.match(redactRun.stdout, /https:\/\/<REDACTED>@example\.com\/cb\?token=<REDACTED>&sig=<REDACTED>#<REDACTED>/);
    assert.match(redactRun.stdout, /git=https:\/\/<REDACTED>@github\.com\/org\/repo\.git/);
    assert.match(redactRun.stdout, /Bearer <REDACTED>/);
    assert.match(redactRun.stdout, /HAS_NEWLINE=False/);
    assert.equal(redactRun.stderr.trim().split(/\r?\n/).length, 1, 'PRISM_DEBUG_INSTALLER stderr output must be single-line');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
