import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { createConfigStore } = require('../src/config/store.cjs');
const {
  DEFAULT_CONFIG,
  createFreshInstallConfig,
  reconcileConfigAliases,
  validateThemePrefs,
} = require('../src/config/schema.cjs');
const {
  PROTECTED_USER_PATHS,
  USER_OWNED_ASSET_PATHS,
  PURGE_DATA_FILES,
  applyManifestAtomicUpgrade,
  computeBufferSha256,
  computeFileSha256,
  isProtectedUserPath,
} = require('../src/platform/install-manifest.cjs');

function sha256File(absPath) {
  return crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('Stage 8 §11.2 (1): Legacy v0/v1 config migrates losslessly across aliases, dialects, and mascot/ripple forms', () => {
  const tmp = makeTempDir('prism-mig-v0-');
  try {
    const cfgPath = path.join(tmp, 'config.json');
    const legacyV0 = {
      lang: 'yue-HK',
      palette: 'claude',
      preAstraPalette: 'claude',
      ripple: false,
      convRipple: true,
      periodicModelPicker: '2d',
      composerPrismRim: 'rainbow',
      mascot: 'dual',
      themeId: 'borealis',
      borealisHomePreset: 'lilac_mint',
      hiddenDockTabs: ['ai', 'wallpaper'],
      features: { wallpaper: 'off', mascot: true, ai: false },
    };
    fs.writeFileSync(cfgPath, `${JSON.stringify(legacyV0, null, 2)}\n`, 'utf8');

    const store = createConfigStore({ rootDir: tmp, configFile: cfgPath });
    const migrated = store.readConfig();
    assert.equal(migrated.language, 'zh-CN', 'legacy yue-HK must migrate to zh-CN');
    assert.equal(migrated.lang, 'zh-CN');
    assert.equal(migrated.palette, 'warm', 'legacy palette "claude" must migrate to "warm"');
    assert.equal(migrated.preAstraPalette, 'warm');
    assert.equal(migrated.homeRipple, false);
    assert.equal(migrated.homeGlow, false, 'legacy ripple=false without homeGlow must keep homeGlow disabled');
    assert.equal(migrated.convRipple, 'medium', 'legacy convRipple=true must map to "medium"');
    assert.equal(migrated.periodicModelPicker, 'standard', 'legacy 2d picker must map to "standard"');
    assert.equal(migrated.composerPrismRim, 'on');
    assert.equal(migrated.mascot, 'crab', 'legacy mascot="dual" must map to "crab"');
    assert.equal(migrated.themeId, 'borealis', 'themeId must survive migration');
    assert.equal(migrated.borealisHomePreset, 'lilac_mint');
    assert.equal(migrated.hiddenDockTabs, 'wallpaper,ai', 'hiddenDockTabs array must normalize deterministically');
    assert.equal(migrated.features.wallpaper, false);
    assert.equal(migrated.features.mascot, true);
    assert.equal(migrated.features.ai, false);

    // Round-trip persistence stays idempotent
    const written = store.writeConfig(migrated);
    const reread = store.readConfig();
    assert.deepEqual(reread, written);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Stage 8 §11.2 (2): User explicitly disabled features are never overwritten on read, write, or ensureConfigExists', () => {
  const tmp = makeTempDir('prism-mig-disabled-');
  try {
    const cfgPath = path.join(tmp, 'config.json');
    const userDisabled = {
      ...createFreshInstallConfig(),
      themeId: 'classic',
      telemetryModule: 'off',
      storageGuard: 'off',
      hostI18n: 'off',
      convReorder: 'off',
      hostPerf: 'off',
      nativeSkin: 'off',
      holidaySnow: 'off',
      mascot: 'off',
      homeGlow: false,
      homeRipple: false,
      convRipple: 'off',
      features: { wallpaper: false, mascot: false, ai: false },
    };
    fs.writeFileSync(cfgPath, `${JSON.stringify(userDisabled, null, 2)}\n`, 'utf8');

    const store = createConfigStore({ rootDir: tmp, configFile: cfgPath });
    const ensured = store.ensureConfigExists();
    assert.equal(ensured.created, false, 'existing config must not be recreated');

    const read1 = store.readConfig();
    const written = store.writeConfig(read1);
    const read2 = store.readConfig();

    for (const snapshot of [ensured.config, read1, written, read2]) {
      assert.equal(snapshot.telemetryModule, 'off');
      assert.equal(snapshot.storageGuard, 'off');
      assert.equal(snapshot.hostI18n, 'off');
      assert.equal(snapshot.convReorder, 'off');
      assert.equal(snapshot.hostPerf, 'off');
      assert.equal(snapshot.nativeSkin, 'off');
      assert.equal(snapshot.holidaySnow, 'off');
      assert.equal(snapshot.mascot, 'off');
      assert.equal(snapshot.homeGlow, false);
      assert.equal(snapshot.homeRipple, false);
      assert.equal(snapshot.convRipple, 'off');
      assert.equal(snapshot.features.wallpaper, false);
      assert.equal(snapshot.features.mascot, false);
      assert.equal(snapshot.features.ai, false);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Stage 8 §11.2 (3): Unknown/future custom fields survive config read and write roundtrip intact', () => {
  const tmp = makeTempDir('prism-mig-unknown-');
  try {
    const cfgPath = path.join(tmp, 'config.json');
    const futureConfig = {
      ...DEFAULT_CONFIG,
      palette: 'warm',
      futureExperimentalChannel: 'beta-next',
      customUserBookmark: { label: 'keep-me', priority: 7 },
    };
    fs.writeFileSync(cfgPath, `${JSON.stringify(futureConfig, null, 2)}\n`, 'utf8');

    const store = createConfigStore({ rootDir: tmp, configFile: cfgPath });
    const loaded = store.readConfig();
    assert.equal(loaded.futureExperimentalChannel, 'beta-next');
    assert.deepEqual(loaded.customUserBookmark, { label: 'keep-me', priority: 7 });

    store.writeConfig({ ...loaded, palette: 'obsidian' });
    const reloaded = store.readConfig();
    assert.equal(reloaded.palette, 'obsidian');
    assert.equal(reloaded.futureExperimentalChannel, 'beta-next');
    assert.deepEqual(reloaded.customUserBookmark, { label: 'keep-me', priority: 7 });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Stage 8 §11.2 (4): Truncated, corrupt, empty, non-object, and UTF-8 BOM config files recover safely', () => {
  const tmp = makeTempDir('prism-mig-corrupt-');
  try {
    const cfgPath = path.join(tmp, 'config.json');
    const store = createConfigStore({ rootDir: tmp, configFile: cfgPath });

    // Truncated JSON -> falls back safely to DEFAULT_CONFIG without throwing
    fs.writeFileSync(cfgPath, '{"palette":"warm","themeId":', 'utf8');
    const fromTruncated = store.readConfig();
    assert.equal(fromTruncated.palette, DEFAULT_CONFIG.palette);
    assert.equal(fromTruncated.themeId, DEFAULT_CONFIG.themeId);

    // Empty 0-byte file -> safe fallback
    fs.writeFileSync(cfgPath, '', 'utf8');
    assert.equal(store.readConfig().palette, DEFAULT_CONFIG.palette);

    // Non-object JSON ([], "str", null) -> safe fallback
    for (const badPayload of ['[]', '"plain-string"', 'null', '42']) {
      fs.writeFileSync(cfgPath, badPayload, 'utf8');
      store.invalidateConfigCache();
      const recovered = store.readConfig();
      assert.equal(recovered.palette, DEFAULT_CONFIG.palette, `payload ${badPayload} must fall back safely`);
    }

    // UTF-8 BOM prefixed valid JSON -> parses losslessly
    const bomJson = `\uFEFF${JSON.stringify({ ...DEFAULT_CONFIG, palette: 'warm', language: 'ja' })}`;
    fs.writeFileSync(cfgPath, bomJson, 'utf8');
    store.invalidateConfigCache();
    const fromBom = store.readConfig();
    assert.equal(fromBom.palette, 'warm');
    assert.equal(fromBom.language, 'ja');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Stage 8 §11.2 (5): Atomic config writes leave 0 leftover temp files, invalidate mtime cache immediately, and reject symlinks', () => {
  const tmp = makeTempDir('prism-mig-atomic-');
  try {
    const cfgPath = path.join(tmp, 'config.json');
    const store = createConfigStore({ rootDir: tmp, configFile: cfgPath });

    // 50 rapid back-to-back writes must never serve stale cached config
    for (let i = 0; i < 50; i += 1) {
      const palette = i % 2 === 0 ? 'warm' : 'obsidian';
      const themeOverride = i % 3 === 0 ? 'light' : 'dark';
      store.writeConfig({ ...DEFAULT_CONFIG, palette, themeOverride });
      const cur = store.readConfig();
      assert.equal(cur.palette, palette, `iteration ${i} must observe newly written palette immediately`);
      assert.equal(cur.themeOverride, themeOverride, `iteration ${i} must observe newly written themeOverride immediately`);
    }

    // Verify 0 leftover .tmp files in config directory
    const dirEntries = fs.readdirSync(tmp);
    assert.deepEqual(dirEntries, ['config.json'], `expected only config.json with 0 temp leftovers, got ${JSON.stringify(dirEntries)}`);

    // Symlink target rejection (best-effort skip only if OS disallows unprivileged symlink creation)
    const linkTarget = path.join(tmp, 'real-outside.json');
    const linkPath = path.join(tmp, 'symlink-config.json');
    fs.writeFileSync(linkTarget, '{}', 'utf8');
    let symlinkCreated = false;
    try {
      fs.symlinkSync(linkTarget, linkPath, 'file');
      symlinkCreated = true;
    } catch {
      symlinkCreated = false;
    }
    if (symlinkCreated) {
      const linkStore = createConfigStore({ rootDir: tmp, configFile: linkPath });
      assert.throws(() => linkStore.writeConfig({ ...DEFAULT_CONFIG }), /symbolic link/i);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Stage 8 §11.2 (6): themePrefs multi-theme isolation and project-partitions.json prototype-pollution & corruption resilience', () => {
  const tmp = makeTempDir('prism-mig-prefs-');
  try {
    const cfgPath = path.join(tmp, 'config.json');
    const store = createConfigStore({ rootDir: tmp, configFile: cfgPath });

    // Valid multi-theme prefs stay isolated
    const validPrefs = {
      borealis: { orbSkin: 'aurora', soundEnabled: true, readingScale: 110 },
      'synth-ceramic': { density: 'compact', contrast: 2 },
    };
    const reconciled = reconcileConfigAliases({ ...DEFAULT_CONFIG, themePrefs: validPrefs });
    store.writeConfig(reconciled);
    const loaded = store.readConfig();
    assert.deepEqual(loaded.themePrefs.borealis, validPrefs.borealis);
    assert.deepEqual(loaded.themePrefs['synth-ceramic'], validPrefs['synth-ceramic']);

    // Malicious or malformed themePrefs are rejected by validator
    assert.equal(validateThemePrefs(JSON.parse('{"__proto__":{"a":1}}')), null);
    assert.equal(validateThemePrefs({ borealis: JSON.parse('{"__proto__":{"a":1}}') }), null);
    assert.equal(validateThemePrefs({ borealis: { 'bad\nkey': 'x' } }), null);
    assert.equal(validateThemePrefs({ borealis: { huge: 'x'.repeat(200) } }), null);
    assert.equal(validateThemePrefs({ '../escape': { ok: true } }), null);

    // project-partitions.json: preserves valid partitions, strips forbidden prototype keys, recovers from corruption
    const partPath = store.PARTITIONS_FILE;
    const savedParts = store.writeProjectPartitionsData(
      {
        version: 1,
        partitions: [
          { id: 'work', name: 'Work', collapsed: false },
          { id: 'personal', name: 'Personal', collapsed: true },
        ],
        projectToPartition: Object.assign(Object.create(null), {
          'proj-a': 'work',
          'proj-orphan': 'non-existent',
          __proto__: 'work',
          constructor: 'work',
        }),
        expandedProjects: Object.assign(Object.create(null), {
          'proj-a': true,
          prototype: true,
        }),
      },
      partPath,
    );
    assert.equal(savedParts.partitions.length, 2);
    assert.equal(savedParts.projectToPartition['proj-a'], 'work');
    assert.equal(savedParts.projectToPartition['proj-orphan'], undefined);
    assert.equal(Object.hasOwn(savedParts.projectToPartition, '__proto__'), false);
    assert.equal(Object.hasOwn(savedParts.projectToPartition, 'constructor'), false);
    assert.equal(savedParts.expandedProjects['proj-a'], true);
    assert.equal(Object.hasOwn(savedParts.expandedProjects, 'prototype'), false);

    const readParts = store.readProjectPartitionsData(partPath);
    assert.equal(readParts.exists, true);
    assert.equal(readParts.data.partitions.length, 2);

    // Corrupt partitions file recovers to clean empty structure without throwing
    fs.writeFileSync(partPath, '{"partitions":[', 'utf8');
    const badParts = store.readProjectPartitionsData(partPath);
    assert.equal(badParts.exists, false);
    assert.deepEqual(badParts.data.partitions, []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Stage 8 §11.2 (7): Atomic upgrade, malicious obsolete cleanup, and mid-commit rollback preserve 100% SHA-256 of all user config and assets', () => {
  const tmp = makeTempDir('prism-mig-upgrade-');
  try {
    const installDir = path.join(tmp, 'install');
    fs.mkdirSync(installDir, { recursive: true });

    // Seed realistic protected user data & assets (config, custom.css, wallpapers, partitions, AI/LLM profiles, backups, DLC, drafts)
    const userAssets = {
      'config.json': JSON.stringify({ ...DEFAULT_CONFIG, palette: 'warm', themeId: 'borealis', telemetryModule: 'off' }, null, 2),
      'custom.css': '/* user custom ceramic overrides */\n:root { --my-accent: #c25e28; }\n',
      'wallpapers/aurora-4k.webp': Buffer.from('RIFF\x30\x00\x00\x00WEBPVP8 user-wallpaper-bytes-123456', 'binary'),
      'project-partitions.json': JSON.stringify({ version: 1, partitions: [{ id: 'p1', name: 'Core', collapsed: false }] }),
      'llm-profiles.json': JSON.stringify({ active: 'local-ollama', profiles: [{ id: 'local-ollama', baseUrl: 'http://127.0.0.1:11434' }] }),
      'backups/snapshots/2026-12-01.json': JSON.stringify({ snapshot: 'user-backup-keep' }),
      'dlc/theme-synth-ceramic/dlc.manifest.json': JSON.stringify({ id: 'theme-synth-ceramic', version: '1.0.0' }),
      'obsidian-prism-drafts.json': JSON.stringify({ drafts: { 'conv-1': 'important unsent draft' } }),
      'obsidian-prism-suggester.json': JSON.stringify({ enabled: true, model: 'custom' }),
    };

    // Seed managed app files + 1 legitimate obsolete file
    const managedV1 = {
      'package.json': JSON.stringify({ name: 'obsidian-prism', version: '1.1.6' }),
      'cdp.js': '// v1.1.6 runtime\nmodule.exports = { v: 1 };\n',
      'src/app.cjs': 'module.exports = { build: "v1" };\n',
    };
    const obsoleteFile = 'vendor/borealis/borealis-client.js';

    const writeRel = (rel, content) => {
      const abs = path.join(installDir, ...rel.split('/'));
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content);
    };
    for (const [rel, content] of Object.entries(userAssets)) writeRel(rel, content);
    for (const [rel, content] of Object.entries(managedV1)) writeRel(rel, content);
    writeRel(obsoleteFile, '// legacy obsolete vendor file\n');

    // Verify all core user-owned asset paths are covered by PROTECTED_USER_PATHS / USER_OWNED_ASSET_PATHS
    for (const rel of ['config.json', 'custom.css', 'wallpapers/aurora-4k.webp', 'project-partitions.json', 'llm-profiles.json', 'backups/snapshots/2026-12-01.json', 'dlc/theme-synth-ceramic/dlc.manifest.json']) {
      assert.equal(isProtectedUserPath(rel, PROTECTED_USER_PATHS), true, `${rel} must be protected during upgrade`);
    }
    assert.ok(USER_OWNED_ASSET_PATHS.includes('custom.css'));
    assert.ok(USER_OWNED_ASSET_PATHS.includes('wallpapers/'));
    // Purge whitelist must NEVER include custom.css or wallpapers/
    assert.equal(PURGE_DATA_FILES.includes('custom.css'), false);
    assert.equal(PURGE_DATA_FILES.some((f) => f.startsWith('wallpapers')), false);

    // Snapshot pre-upgrade SHA-256 of every user asset
    const baselineHashes = Object.fromEntries(
      Object.keys(userAssets).map((rel) => [rel, sha256File(path.join(installDir, ...rel.split('/')))]),
    );

    // Build v2 upgrade payload that ALSO attempts to overwrite config.json/custom.css and delete user assets via obsoletePaths
    const managedV2Buffers = {
      'package.json': Buffer.from(JSON.stringify({ name: 'obsidian-prism', version: '1.1.7' }), 'utf8'),
      'cdp.js': Buffer.from('// v1.1.7 runtime\nmodule.exports = { v: 2 };\n', 'utf8'),
      'src/app.cjs': Buffer.from('module.exports = { build: "v2" };\n', 'utf8'),
      'config.json': Buffer.from('{"overwritten":true}', 'utf8'),
      'custom.css': Buffer.from('/* overwritten */', 'utf8'),
    };
    const manifestV2 = {
      schemaVersion: 2,
      layoutVersion: 2,
      version: '1.1.7',
      protectedUserPaths: [...PROTECTED_USER_PATHS],
      files: Object.entries(managedV2Buffers).map(([rel, buf]) => ({
        path: rel,
        size: buf.length,
        sha256: computeBufferSha256(buf),
        required: true,
        scope: 'both',
      })),
      obsoletePaths: [
        obsoleteFile,
        'config.json',
        'custom.css',
        'wallpapers/aurora-4k.webp',
        'project-partitions.json',
        'llm-profiles.json',
        'dlc/theme-synth-ceramic/dlc.manifest.json',
      ],
    };

    const upRes = applyManifestAtomicUpgrade({
      targetDir: installDir,
      stagedFiles: managedV2Buffers,
      manifest: manifestV2,
    });
    assert.equal(upRes.ok, true);
    assert.deepEqual(upRes.removedObsolete, [obsoleteFile], 'legitimate obsolete vendor file must be removed');
    assert.equal(fs.existsSync(path.join(installDir, ...obsoleteFile.split('/'))), false);
    assert.ok(upRes.preservedProtected.includes('config.json'));
    assert.ok(upRes.preservedProtected.includes('custom.css'));
    assert.ok(upRes.rejectedObsolete.length >= 6, 'all protected user paths in obsoletePaths must be rejected');

    // Managed files upgraded to v2
    assert.equal(JSON.parse(fs.readFileSync(path.join(installDir, 'package.json'), 'utf8')).version, '1.1.7');
    assert.equal(computeFileSha256(path.join(installDir, 'cdp.js')), computeBufferSha256(managedV2Buffers['cdp.js']));

    // ALL user assets MUST remain 100% bit-for-bit identical (SHA-256 unchanged)
    for (const [rel, expectedHash] of Object.entries(baselineHashes)) {
      const actualHash = sha256File(path.join(installDir, ...rel.split('/')));
      assert.equal(actualHash, expectedHash, `post-upgrade SHA-256 drift on protected user asset: ${rel}`);
    }

    // Now simulate a failed v3 upgrade crashing mid-commit -> must rollback managed files AND keep user assets 100% untouched
    const managedV3Buffers = {
      'package.json': Buffer.from(JSON.stringify({ name: 'obsidian-prism', version: '1.1.8' }), 'utf8'),
      'cdp.js': Buffer.from('// v1.1.8 runtime\nmodule.exports = { v: 3 };\n', 'utf8'),
      'src/app.cjs': Buffer.from('module.exports = { build: "v3" };\n', 'utf8'),
    };
    const manifestV3 = {
      schemaVersion: 2,
      layoutVersion: 2,
      version: '1.1.8',
      protectedUserPaths: [...PROTECTED_USER_PATHS],
      files: Object.entries(managedV3Buffers).map(([rel, buf]) => ({
        path: rel,
        size: buf.length,
        sha256: computeBufferSha256(buf),
        required: true,
        scope: 'both',
      })),
      obsoletePaths: [],
    };
    let thrownErr = null;
    try {
      applyManifestAtomicUpgrade({
        targetDir: installDir,
        stagedFiles: managedV3Buffers,
        manifest: manifestV3,
        _testHooks: {
          beforeCommitFile(relPath) {
            if (relPath === 'package.json') {
              const err = new Error('Simulated mid-upgrade disk error');
              err.code = 'EIO';
              throw err;
            }
          },
        },
      });
    } catch (err) {
      thrownErr = err;
    }
    assert.ok(thrownErr, 'mid-commit failure must throw');
    assert.equal(thrownErr.rolledBack, true, 'failed upgrade must roll back cleanly');

    // Managed files restored to v2 (not half-upgraded v3!)
    assert.equal(JSON.parse(fs.readFileSync(path.join(installDir, 'package.json'), 'utf8')).version, '1.1.7');
    assert.equal(computeFileSha256(path.join(installDir, 'cdp.js')), computeBufferSha256(managedV2Buffers['cdp.js']));
    assert.equal(computeFileSha256(path.join(installDir, 'src/app.cjs')), computeBufferSha256(managedV2Buffers['src/app.cjs']));

    // ALL user assets remain 100% bit-for-bit identical after rollback
    for (const [rel, expectedHash] of Object.entries(baselineHashes)) {
      const actualHash = sha256File(path.join(installDir, ...rel.split('/')));
      assert.equal(actualHash, expectedHash, `post-rollback SHA-256 drift on protected user asset: ${rel}`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('A 55-field partial import keeps explicit choices and never infers reset from length', async (t) => {
  const { importPreferences, getResetPreferenceKeys } = await import('../src/daemon/prism-dock-reset.mjs');
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'partial-pref-'));
  t.after(() => fs.rmSync(baseDir, { recursive: true, force: true }));
  const keys = getResetPreferenceKeys().filter(k => Object.hasOwn(DEFAULT_CONFIG, k) && k !== 'hiddenDockTabs');
  const config = Object.fromEntries(keys.slice(0, 55).map(k => [k, DEFAULT_CONFIG[k]]));
  assert.equal(Object.keys(config).length, 55);
  assert.equal(config.homeRipple, true);
  let disk = { ...createFreshInstallConfig(), features: { ai: false }, hiddenDockTabs: '' };
  const env = { baseDir, readConfig: () => disk, refresh: async () => true };
  const res = await importPreferences(env, { config }, { writeConfig: (_, cfg) => { disk = cfg; } });
  assert.equal(res.ok, true);
  assert.equal(disk.homeRipple, true);
  assert.equal(disk.features.ai, false);
  assert.equal(res.snapshotId, undefined);
});

test('Reset undo preserves unexported state and private theme fields stay out of exports and backups', async (t) => {
  const { handleSnapshotAndResetAction } = await import('../src/daemon/prism-dock-reset.mjs');
  const { sanitizeSnapshotData } = await import('../src/daemon/config-snapshot-service.mjs');
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'reset-undo-'));
  t.after(() => fs.rmSync(baseDir, { recursive: true, force: true }));
  const privateValue = 'should-stay-local';
  let disk = { ...createFreshInstallConfig(), language: 'de', compatSeeded: true,
    futureSetting: 42, themePrefs: { aurora: { accent: 'blue', authToken: privateValue } } };
  const env = { baseDir, readConfig: () => disk, markConfig: cfg => { disk = cfg; }, refresh: async () => true };
  const backup = await handleSnapshotAndResetAction('snapshot-create', { reason: 'before-reset' }, env);
  assert.equal(JSON.stringify(backup).includes(privateValue), false);
  const exported = await handleSnapshotAndResetAction('config-export', { writeFile: false }, env);
  assert.equal(exported.config.themePrefs.aurora.accent, 'blue');
  assert.equal(JSON.stringify(exported).includes(privateValue), false);
  let tree = { secret: privateValue };
  for (let i = 0; i < 19; i++) tree = { child: tree };
  assert.equal(JSON.stringify(sanitizeSnapshotData(tree)).includes(privateValue), false);
  disk = { ...disk, language: 'en', futureSetting: 43 };
  const result = await handleSnapshotAndResetAction('snapshot-restore', { id: backup.id }, env);
  assert.equal(result.ok, true);
  assert.equal(JSON.stringify(result).includes(privateValue), false);
  const saved = JSON.parse(fs.readFileSync(path.join(baseDir, 'config.json'), 'utf8'));
  assert.equal(saved.language, 'de');
  assert.equal(saved.compatSeeded, true);
  assert.equal(saved.futureSetting, 43);
  assert.equal(saved.themePrefs.aurora.authToken, privateValue);
});
