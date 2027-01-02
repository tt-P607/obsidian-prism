// Stage 8 §6.5 & §12.3: End-user zero-devDependencies / zero-node_modules runtime verification.
// Intercepts Module._resolveFilename (CJS) and ESM module hooks so `esbuild` & `@biomejs/*`
// strictly throw MODULE_NOT_FOUND, proving the entire runtime compiles & runs with 0 third-party deps.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');
const PRIVATE_PATH_RE = /(?:[A-Z]:[\\/]Users[\\/]|\/(?:home|Users)\/)[\w.-]+[\\/]/i;

const CJS_BLOCKER_SOURCE = `'use strict';
const Module = require('node:module');
const origResolve = Module._resolveFilename;
const BLOCKED_RE = /^(?:esbuild|@esbuild\\/|@biomejs\\/)/;
Module._resolveFilename = function blockedDevDepsResolve(request, parent, isMain, options) {
  if (typeof request === 'string' && BLOCKED_RE.test(request)) {
    const err = new Error("Cannot find module '" + request + "' (blocked by zero-devdeps test)");
    err.code = 'MODULE_NOT_FOUND';
    throw err;
  }
  return origResolve.call(this, request, parent, isMain, options);
};
`;

const ESM_BLOCKER_SOURCE = `import { register } from 'node:module';
const hookSrc = \`export async function resolve(specifier, context, nextResolve) {
  if (/^(?:esbuild|@esbuild\\\\/|@biomejs\\\\/)/.test(specifier)) {
    const err = new Error("Cannot find package '" + specifier + "' (blocked by zero-devdeps test)");
    err.code = 'ERR_MODULE_NOT_FOUND';
    throw err;
  }
  return nextResolve(specifier, context);
}\`;
register('data:text/javascript,' + encodeURIComponent(hookSrc));
`;

function withIsolatedZeroDevEnv(fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-zero-devdeps-'));
  const cjsBlocker = path.join(tmpDir, 'block-devdeps.cjs');
  const esmBlocker = path.join(tmpDir, 'block-devdeps.mjs');
  fs.writeFileSync(cjsBlocker, CJS_BLOCKER_SOURCE, 'utf8');
  fs.writeFileSync(esmBlocker, ESM_BLOCKER_SOURCE, 'utf8');
  const isoEnv = {
    ...process.env,
    HOME: path.join(tmpDir, 'home'),
    USERPROFILE: path.join(tmpDir, 'home'),
    APPDATA: path.join(tmpDir, 'appdata'),
    LOCALAPPDATA: path.join(tmpDir, 'localappdata'),
  };
  const runBlockedNode = (args, extraEnv = {}) =>
    spawnSync(
      process.execPath,
      ['--require', cjsBlocker, '--import', `file:///${esmBlocker.replace(/\\/g, '/')}`, ...args],
      {
        cwd: ROOT,
        encoding: 'utf8',
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
        env: { ...isoEnv, ...extraEnv },
      }
    );
  try {
    return fn({ tmpDir, isoEnv, runBlockedNode });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

test('zero-devdeps (1): blocker traps esbuild/@biomejs AND src/config/{schema,store}.cjs run 100% cleanly', () => {
  withIsolatedZeroDevEnv(({ tmpDir, runBlockedNode }) => {
    const cfgPath = path.join(tmpDir, 'isolated-config.json');
    const partPath = path.join(tmpDir, 'isolated-partitions.json');
    const probeScript = path.join(tmpDir, 'probe-config.cjs');
    fs.writeFileSync(
      probeScript,
      `'use strict';
const assert = require('node:assert/strict');
const schema = require(${JSON.stringify(path.join(ROOT, 'src', 'config', 'schema.cjs'))});
const { createConfigStore } = require(${JSON.stringify(path.join(ROOT, 'src', 'config', 'store.cjs'))});

// Verify blocker actively rejects devDependencies
assert.throws(() => require('esbuild'), { code: 'MODULE_NOT_FOUND' });
assert.throws(() => require('@biomejs/biome'), { code: 'MODULE_NOT_FOUND' });

const store = createConfigStore({ configFile: ${JSON.stringify(cfgPath)} });
const created = store.ensureConfigExists();
assert.equal(created.created, true);
assert.equal(typeof created.config.language, 'string');

const updated = store.writeConfig({ ...created.config, themeId: 'classic', convReorder: 'off', language: 'en' });
assert.equal(updated.language, 'en');
assert.equal(updated.convReorder, 'off');

const reread = store.readConfig();
assert.equal(reread.language, 'en');
assert.equal(reread.convReorder, 'off');
assert.equal(schema.validateConfigEntry('language', 'ja'), true);
assert.equal(schema.validateConfigEntry('language', 'not-a-real-locale'), false);
assert.equal(schema.reconcileConfigAliases({ ripple: false }).homeRipple, false);

const savedParts = store.writeProjectPartitionsData(
  { version: 1, partitions: [{ id: 'p1', name: 'Core', collapsed: false }], projectToPartition: { projA: 'p1' }, expandedProjects: { projA: true } },
  ${JSON.stringify(partPath)}
);
assert.equal(savedParts.partitions.length, 1);
const readParts = store.readProjectPartitionsData(${JSON.stringify(partPath)});
assert.equal(readParts.exists, true);
assert.equal(readParts.data.projectToPartition.projA, 'p1');
console.log(JSON.stringify({ ok: true, schemaKeys: Object.keys(schema.CONFIG_SCHEMA).length }));
`,
      'utf8'
    );

    const res = runBlockedNode([probeScript]);
    assert.equal(res.status, 0, `Config zero-devdeps probe failed:\nSTDOUT=${res.stdout}\nSTDERR=${res.stderr}`);
    const parsed = JSON.parse(res.stdout.trim());
    assert.equal(parsed.ok, true);
    assert.ok(parsed.schemaKeys >= 95);
  });
});

test('zero-devdeps (2): cdp.js compiles all 33 channels + Ch1 sharded disk cache cold/warm hit without esbuild', () => {
  withIsolatedZeroDevEnv(({ tmpDir, runBlockedNode }) => {
    const cachePath = path.join(tmpDir, '.bundle-cache');
    const coldScript = path.join(tmpDir, 'probe-cdp-cold.cjs');
    const warmScript = path.join(tmpDir, 'probe-cdp-warm.cjs');
    const outSummary = path.join(tmpDir, 'cold-ch1-sha.txt');

    fs.writeFileSync(
      coldScript,
      `'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');
const cdp = require(${JSON.stringify(path.join(ROOT, 'cdp.js'))});

assert.throws(() => require('esbuild'), { code: 'MODULE_NOT_FOUND' });

const cfg = {
  ...cdp.DEFAULT_CONFIG,
  language: 'zh-CN',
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

const opts = { cachePath: ${JSON.stringify(cachePath)}, sharded: true };
cdp.resetBundleCacheStats();
const ch1 = cdp.buildInjectExpression(cfg, opts);
assert.ok(ch1.length > 50000);
const ch1Bytes = Buffer.byteLength(ch1, 'utf8');
assert.ok(ch1Bytes < 512000, 'Ch1 exceeds 512,000 B: ' + ch1Bytes);
new vm.Script(ch1, { filename: 'ch1-zero-devdeps.js' });

const sampleCss = ':root{--ag-zero-dev:1;}';
const sampleDigest = crypto.createHash('sha256').update(sampleCss, 'utf8').digest('hex');
let builtCount = 1;
for (const ch of cdp.CHANNEL_REGISTRY) {
  let expr = '';
  if (ch.id === 'themePack') {
    expr = String(cdp.buildThemePackChannel({ ...cfg, themeId: 'zero-ext' }, {
      ...opts,
      externalTheme: {
        id: 'zero-ext',
        cssText: sampleCss,
        manifest: { id: 'zero-ext', kind: 'theme', entry: 'theme.css', integrity: { algorithm: 'sha256', files: { 'theme.css': sampleDigest } } },
      },
    }) || '');
  } else {
    expr = String(ch._buildForReport(cfg, opts) || '');
  }
  assert.ok(expr.length > 0, 'Channel emitted empty payload: ' + ch.id);
  const bytes = Buffer.byteLength(expr, 'utf8');
  assert.ok(bytes <= ch.budgetBytes, ch.id + ' exceeded budget: ' + bytes + ' > ' + ch.budgetBytes);
  new vm.Script(expr, { filename: ch.id + '-zero-devdeps.js' });
  builtCount += 1;
}
cdp.flushPendingBundleCache();
const stats = cdp.getBundleCacheStats();
assert.equal(builtCount, 33);
assert.ok(stats.diskMisses >= 1 && stats.diskWrites >= 1);
fs.writeFileSync(${JSON.stringify(outSummary)}, crypto.createHash('sha256').update(ch1).digest('hex'), 'utf8');
console.log(JSON.stringify({ builtCount, ch1Bytes, diskMisses: stats.diskMisses, diskWrites: stats.diskWrites }));
`,
      'utf8'
    );

    fs.writeFileSync(
      warmScript,
      `'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const cdp = require(${JSON.stringify(path.join(ROOT, 'cdp.js'))});

assert.throws(() => require('esbuild'), { code: 'MODULE_NOT_FOUND' });

const cfg = {
  ...cdp.DEFAULT_CONFIG,
  language: 'zh-CN',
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
const opts = { cachePath: ${JSON.stringify(cachePath)}, sharded: true };
cdp.resetBundleCacheStats();
const warmCh1 = cdp.buildInjectExpression(cfg, opts);
const warmSha = crypto.createHash('sha256').update(warmCh1).digest('hex');
const coldSha = fs.readFileSync(${JSON.stringify(outSummary)}, 'utf8').trim();
assert.equal(warmSha, coldSha, 'Warm Ch1 cache hit must be byte-identical to cold compile');
const hitStats = cdp.getBundleCacheStats();
assert.ok(hitStats.diskHits >= 1, 'Fresh process must hit Ch1 disk cache');

// Config delta must reuse cached base template (diskBaseHits >= 1)
const deltaCh1 = cdp.buildInjectExpression({ ...cfg, language: 'en' }, opts);
assert.ok(deltaCh1.length > 50000);
const deltaStats = cdp.getBundleCacheStats();
assert.ok(deltaStats.diskBaseHits >= 1, 'Config change must reuse disk base template');
console.log(JSON.stringify({ diskHits: hitStats.diskHits, diskBaseHits: deltaStats.diskBaseHits }));
`,
      'utf8'
    );

    const rCold = runBlockedNode([coldScript]);
    assert.equal(rCold.status, 0, `Cold 33-channel zero-devdeps build failed:\nSTDOUT=${rCold.stdout}\nSTDERR=${rCold.stderr}`);
    const coldData = JSON.parse(rCold.stdout.trim());
    assert.equal(coldData.builtCount, 33);

    const rWarm = runBlockedNode([warmScript]);
    assert.equal(rWarm.status, 0, `Warm Ch1 cache hit zero-devdeps failed:\nSTDOUT=${rWarm.stdout}\nSTDERR=${rWarm.stderr}`);
    const warmData = JSON.parse(rWarm.stdout.trim());
    assert.ok(warmData.diskHits >= 1);
    assert.ok(warmData.diskBaseHits >= 1);
  });
});

test('zero-devdeps (3): scripts/build-channels.mjs --no-esbuild --no-write --json succeeds with CJS+ESM blocker active', () => {
  withIsolatedZeroDevEnv(({ runBlockedNode }) => {
    const res = runBlockedNode(['scripts/build-channels.mjs', '--no-esbuild', '--no-write', '--json']);
    assert.equal(res.status, 0, `build-channels --no-esbuild failed:\nSTDOUT=${res.stdout}\nSTDERR=${res.stderr}`);
    const manifest = JSON.parse(res.stdout);
    assert.equal(manifest.compiler, 'native-fallback');
    assert.equal(manifest.esbuildVersion, null);
    assert.equal(manifest.channelCount, 33);
    assert.equal(manifest.totals.overBudgetCount, 0);
    assert.equal(manifest.totals.syntaxErrors, 0);
    assert.equal(manifest.totals.evalViolations, 0);
  });
});

test('zero-devdeps (4): scripts/perf-baseline-compare.mjs runs cleanly under blocker, emits 0 private paths, computes baseline diff & fails closed on bad baseline', () => {
  withIsolatedZeroDevEnv(({ tmpDir, runBlockedNode }) => {
    const outBase = path.join(tmpDir, 'perf-base.json');
    const outCur = path.join(tmpDir, 'perf-cur.json');

    const r1 = runBlockedNode(['scripts/perf-baseline-compare.mjs', '--json', outBase]);
    assert.equal(r1.status, 0, `perf-baseline-compare failed under blocker:\nSTDOUT=${r1.stdout}\nSTDERR=${r1.stderr}`);
    assert.ok(r1.stdout.includes('simulated-node-not-300hz-hardware'));
    const rawBase = fs.readFileSync(outBase, 'utf8');
    assert.equal(PRIVATE_PATH_RE.test(rawBase), false, 'perf JSON must contain 0 private user paths');
    const parsedBase = JSON.parse(rawBase);
    assert.equal(parsedBase.deviceAcceptanceBoundary, 'simulated-node-not-300hz-hardware');
    assert.equal(parsedBase.channels.channelCount, 33);
    assert.equal(parsedBase.channels.esbuildAvailable, false);
    assert.equal(parsedBase.channels.esbuildTrack, null);
    assert.equal(parsedBase.channels.nativeTrack.overBudgetCount, 0);
    assert.equal(parsedBase.diskCache.byteIdentical, true);
    assert.ok(parsedBase.diskCache.warmStats.diskHits >= 1);
    assert.equal(parsedBase.domBusCharacterData.batches, 1000);
    assert.equal(parsedBase.domBusCharacterData.hardThresholdEnforced, false);
    assert.equal(parsedBase.lifecycleLeakAudit100x.totalResidualDelta, 0);
    assert.equal(parsedBase.lifecycleLeakAudit100x.passed, true);

    // Baseline diff accuracy
    const mutatedBase = structuredClone(parsedBase);
    mutatedBase.channels.nativeTrack.ch1Bytes -= 128;
    const prevPath = path.join(tmpDir, 'perf-prev.json');
    fs.writeFileSync(prevPath, JSON.stringify(mutatedBase), 'utf8');
    const r2 = runBlockedNode(['scripts/perf-baseline-compare.mjs', '--baseline', prevPath, '--json', outCur, '--quiet']);
    assert.equal(r2.status, 0, `perf-baseline-compare --baseline failed: ${r2.stderr}`);
    const parsedCur = JSON.parse(fs.readFileSync(outCur, 'utf8'));
    assert.equal(parsedCur.baselineDiff.ch1NativeBytesDelta, 128);
    assert.equal(parsedCur.baselineDiff.residualLeakDelta, 0);

    // Fail-closed on missing baseline
    const rMissing = runBlockedNode(['scripts/perf-baseline-compare.mjs', '--baseline', path.join(tmpDir, 'missing.json')]);
    assert.equal(rMissing.status, 1);
    assert.match(rMissing.stderr, /Baseline file not found/);
  });
});
