import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { UpdateService } from '../sidecars/daemon/update-service.mjs';
import { readCommonCs, readSetupCs } from './helpers/read-cs-sources.mjs';
import { readUiRuntimeSource } from './helpers/read-ui-runtime.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const schema = require('../src/config/schema.cjs');
const { THEME_PACK_SPECS } = require('../src/channels/channel-specs-theme-pack.cjs');
const { buildThemePackChannel, THEME_PACK_REMOVE_EXPRESSION } = require('../src/channels/builders-ch30.cjs');

test('v1.1.4 composerPrismRim upgrades to on/silver/off enum with legacy boolean compat across schema and example config', () => {
  assert.equal(schema.DEFAULT_CONFIG.composerPrismRim, 'on');
  assert.equal(schema.validateConfigEntry('composerPrismRim', 'on'), true);
  assert.equal(schema.validateConfigEntry('composerPrismRim', 'silver'), true);
  assert.equal(schema.validateConfigEntry('composerPrismRim', 'off'), true);
  assert.equal(schema.validateConfigEntry('composerPrismRim', true), false);
  assert.equal(schema.validateConfigEntry('composerPrismRim', false), false);
  assert.equal(schema.validateConfigEntry('composerPrismRim', 'invalid'), false);
  assert.equal(schema.reconcileConfigAliases({ composerPrismRim: true }).composerPrismRim, 'on');
  assert.equal(schema.reconcileConfigAliases({ composerPrismRim: 'true' }).composerPrismRim, 'on');
  assert.equal(schema.reconcileConfigAliases({ composerPrismRim: 'rainbow' }).composerPrismRim, 'on');
  assert.equal(schema.reconcileConfigAliases({ composerPrismRim: 'silver' }).composerPrismRim, 'silver');
  assert.equal(schema.reconcileConfigAliases({ composerPrismRim: false }).composerPrismRim, 'off');
  assert.equal(schema.reconcileConfigAliases({ composerPrismRim: 'false' }).composerPrismRim, 'off');
  assert.equal(schema.reconcileConfigAliases({ composerPrismRim: 'off' }).composerPrismRim, 'off');
  assert.equal(schema.reconcileConfigAliases({ composerPrismRim: 'on' }).composerPrismRim, 'on');
  assert.deepEqual(schema.VALIDATORS.uiFontSize, ['default', '12px', '14px', '16px', '18px']);
  assert.deepEqual(schema.VALIDATORS.chatFontWeight, ['standard', 'medium']);
  assert.deepEqual(schema.VALIDATORS.spinnerTone, ['classic', 'camp']);
  assert.equal(schema.DEFAULT_CONFIG.titlebarIconBlend, true);
  assert.equal(schema.reconcileConfigAliases({ titlebarIconBlend: 'off' }).titlebarIconBlend, false);
  assert.equal(schema.reconcileConfigAliases({ titlebarIconBlend: 'on' }).titlebarIconBlend, true);

  const exampleCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.example.json'), 'utf8'));
  assert.equal(exampleCfg.composerPrismRim, 'on');
  assert.equal(exampleCfg.spinnerTone, 'classic');
  assert.equal(exampleCfg.chatFontWeight, 'standard');
  assert.equal(exampleCfg.titlebarIconBlend, true);

  const dockStore = require('../vendor/prism-dock/dock-store.js');
  assert.equal(dockStore.DEFAULT_CONFIG.composerPrismRim, 'on');
  assert.equal(dockStore.DEFAULT_CONFIG.spinnerTone, 'classic');
  assert.equal(dockStore.DEFAULT_CONFIG.chatFontWeight, 'standard');
  assert.equal(dockStore.DEFAULT_CONFIG.titlebarIconBlend, true);
  assert.equal(dockStore.normCfgVal('composerPrismRim', true), 'on');
  assert.equal(dockStore.normCfgVal('composerPrismRim', 'rainbow'), 'on');
  assert.equal(dockStore.normCfgVal('composerPrismRim', 'silver'), 'silver');
  assert.equal(dockStore.normCfgVal('composerPrismRim', false), 'off');

  const wsSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'prism-dock', 'dock-tab-workspace.js'), 'utf8');
  assert.match(wsSrc, /composerPrismRim\|wsComposerPrismRim\|1\|\|composer input rainbow silver glass prism rim/);
  assert.match(wsSrc, /composerPrismRim:!rB\(cfg,'composerRestyle',true\)/);

  const cjk = require('../vendor/prism-dock/dock-i18n-v3-cjk.js');
  const latin = require('../vendor/prism-dock/dock-i18n-v3-latin.js');
  const zhLabel = cjk.packs['zh-CN'].wsComposerPrismRim;
  assert.ok(zhLabel.includes('彩虹') && zhLabel.includes('光边') && zhLabel.includes('悬停'));
  for (const loc of ['en', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR']) {
    assert.ok(latin.packs[loc].wsComposerPrismRim?.length > 0, `Missing wsComposerPrismRim for ${loc}`);
    assert.equal(/[\u3400-\u9FFF\uF900-\uFAFF]/.test(latin.packs[loc].wsComposerPrismRim), false, `CJK leak in ${loc}`);
  }

  const uiRuntimeSrc = readUiRuntimeSource();
  assert.match(uiRuntimeSrc, /tc:accentTone\|composerPrismRim/);
  assert.match(uiRuntimeSrc, /getPrismRimMode = \(\) => \(!isCompOn\(\) \? 'off' : normPrismRim\(cfg\.composerPrismRim\)\)/);
  assert.match(uiRuntimeSrc, /isPrismRimOn = \(\) => getPrismRimMode\(\) !== 'off'/);
  assert.match(uiRuntimeSrc, /isPrismRimOn\(\) && isLmCard\(card\)/);
  assert.match(uiRuntimeSrc, /const allow = isPrismRimOn\(\) && ga\(de\(\), 'data-ag-prism-mode'\) !== 'chat'/);
});

test('v1.1.3 [TH-005] effortMemoryMap schema enforces bounds, orch: keys, and prototype-pollution guards', () => {
  assert.deepEqual(schema.DEFAULT_CONFIG.effortMemoryMap, {});
  assert.equal(schema.CONFIG_SCHEMA.effortMemoryMap.inValidators, false);
  assert.equal(schema.validateConfigEntry('effortMemoryMap', {}), true);
  assert.equal(
    schema.validateConfigEntry('effortMemoryMap', {
      'Gemini 4 Neon': 'high',
      'orch:Gemini 4 Neon': 'xhigh',
      'Claude (Sonnet 4.5)': 'max',
      'model-v1.2': 'medium',
      minimal: 'low',
    }),
    true
  );

  // Accept Ultra tier (Antigravity 2.43+) and reject invalid effort level
  assert.equal(schema.validateConfigEntry('effortMemoryMap', { m1: 'ultra' }), true);
  assert.equal(schema.validateConfigEntry('effortMemoryMap', { m1: 'extreme' }), false);
  // Reject non-object / array / null
  assert.equal(schema.validateConfigEntry('effortMemoryMap', []), false);
  assert.equal(schema.validateConfigEntry('effortMemoryMap', null), false);
  assert.equal(schema.validateConfigEntry('effortMemoryMap', 'high'), false);
  // Reject prototype pollution keys (including JSON.parse __proto__)
  assert.equal(schema.validateConfigEntry('effortMemoryMap', JSON.parse('{"__proto__":"high"}')), false);
  assert.equal(schema.validateConfigEntry('effortMemoryMap', { constructor: 'high' }), false);
  assert.equal(schema.validateConfigEntry('effortMemoryMap', { prototype: 'high' }), false);
  // Reject control chars & >32 keys
  assert.equal(schema.validateConfigEntry('effortMemoryMap', { 'bad\nkey': 'high' }), false);
  assert.equal(schema.validateConfigEntry('effortMemoryMap', { 'bad\0key': 'high' }), false);
  const tooMany = {};
  for (let i = 0; i < 33; i += 1) tooMany[`m${i}`] = 'high';
  assert.equal(schema.validateConfigEntry('effortMemoryMap', tooMany), false);
  const exactMax = {};
  for (let i = 0; i < 32; i += 1) exactMax[`m${i}`] = 'medium';
  assert.equal(schema.validateConfigEntry('effortMemoryMap', exactMax), true);
});

test('v1.1.3 [TH-005] themePrefs schema enforces theme/key/byte/string/prototype bounds', () => {
  assert.deepEqual(schema.DEFAULT_CONFIG.themePrefs, {});
  assert.equal(schema.CONFIG_SCHEMA.themePrefs.inValidators, false);
  assert.equal(
    schema.validateConfigEntry('themePrefs', {
      borealis: { preset: 'terracotta', glowScale: 0.75, ambient: true },
    }),
    true
  );

  // Reject bad themeId
  assert.equal(schema.validateConfigEntry('themePrefs', { 'Bad_Theme': { a: 1 } }), false);
  // Reject prototype pollution at theme level and key level
  assert.equal(schema.validateConfigEntry('themePrefs', JSON.parse('{"__proto__":{"a":1}}')), false);
  assert.equal(schema.validateConfigEntry('themePrefs', JSON.parse('{"borealis":{"__proto__":"x"}}')), false);
  assert.equal(schema.validateConfigEntry('themePrefs', { borealis: { constructor: true } }), false);
  assert.equal(schema.validateConfigEntry('themePrefs', { borealis: { prototype: 1 } }), false);
  // Reject nested objects, arrays, NaN, Infinity, oversized strings
  assert.equal(schema.validateConfigEntry('themePrefs', { borealis: { nested: { a: 1 } } }), false);
  assert.equal(schema.validateConfigEntry('themePrefs', { borealis: { arr: [1] } }), false);
  assert.equal(schema.validateConfigEntry('themePrefs', { borealis: { badNum: Number.NaN } }), false);
  assert.equal(schema.validateConfigEntry('themePrefs', { borealis: { badInf: Number.POSITIVE_INFINITY } }), false);
  assert.equal(schema.validateConfigEntry('themePrefs', { borealis: { longStr: 'a'.repeat(121) } }), false);
  assert.equal(schema.validateConfigEntry('themePrefs', { borealis: { okStr: 'a'.repeat(120) } }), true);
  // Reject >16 themes and >32 keys/theme and >4096 UTF-8 bytes/theme
  const tooManyThemes = {};
  for (let i = 0; i < 17; i += 1) tooManyThemes[`theme-${i}`] = { a: 1 };
  assert.equal(schema.validateConfigEntry('themePrefs', tooManyThemes), false);
  const tooManyKeys = {};
  for (let i = 0; i < 33; i += 1) tooManyKeys[`k${i}`] = true;
  assert.equal(schema.validateConfigEntry('themePrefs', { borealis: tooManyKeys }), false);
  const bigBucket = {};
  for (let i = 0; i < 32; i += 1) bigBucket[`long-pref-key-${i}`] = '中'.repeat(45); // 135 UTF-8 bytes * 32 > 4096
  assert.equal(schema.validateConfigEntry('themePrefs', { borealis: bigBucket }), false);
});

test('v1.1.3 [TH-005] Ch30 themePack forwards themePrefs/currentThemePrefs and exposes validated __agPrismThemePackSetPref', () => {
  const spec = THEME_PACK_SPECS[0];
  assert.ok(spec.configKeys.includes('themePrefs'));
  const sig1 = spec.cfgSig({ themeId: 'sample-theme', themePrefs: { 'sample-theme': { mode: 'a' } } });
  const sig2 = spec.cfgSig({ themeId: 'sample-theme', themePrefs: { 'sample-theme': { mode: 'b' } } });
  assert.notEqual(sig1, sig2);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v113-ch30-'));
  try {
    const themeDir = path.join(tmpRoot, 'themes', 'sample-theme');
    fs.mkdirSync(themeDir, { recursive: true });
    const css = ':root { --sample-color: #123456; }';
    const cssSha = crypto.createHash('sha256').update(css, 'utf8').digest('hex');
    fs.writeFileSync(path.join(themeDir, 'theme.css'), css, 'utf8');
    fs.writeFileSync(
      path.join(themeDir, 'manifest.json'),
      JSON.stringify({ id: 'sample-theme', version: '1.0.0', entry: 'theme.css', files: { 'theme.css': cssSha } }),
      'utf8'
    );

    const clientJs = 'window.__agPrismThemePack={status:"active",sync:function(){},syncConfig:function(){},getStatus:function(){return{status:this.status};},destroy:function(){this.status="destroyed";}};';
    const clientSha = crypto.createHash('sha256').update(clientJs, 'utf8').digest('hex');
    fs.writeFileSync(path.join(themeDir, 'theme-client.js'), clientJs, 'utf8');
    const expr = buildThemePackChannel(
      { themeId: 'sample-theme', themePrefs: { 'sample-theme': { glow: true, tone: 'warm' } } },
      {
        rootDir: ROOT,
        verifiedThemePack: {
          packId: 'sample-theme',
          themeId: 'sample-theme',
          source: 'standalone',
          installDir: themeDir,
          manifest: {
            id: 'sample-theme',
            kind: 'theme',
            version: '1.0.0',
            entry: { styles: ['theme.css'], scripts: ['theme-client.js'] },
            integrity: { algorithm: 'sha256', files: { 'theme.css': cssSha, 'theme-client.js': clientSha } },
          },
          files: new Map([
            ['theme.css', Buffer.from(css, 'utf8')],
            ['theme-client.js', Buffer.from(clientJs, 'utf8')],
          ]),
        },
      }
    );
    assert.ok(expr.length > 0, 'buildThemePackChannel must emit expression for verifiedThemePack');
    assert.ok(expr.includes('"currentThemePrefs":{"glow":true,"tone":"warm"}'), 'bootJson must include currentThemePrefs');

    const sentPayloads = [];
    const docEl = { setAttribute() {}, removeAttribute() {}, attributes: [] };
    const head = { appendChild() {} };
    const sandbox = {
      document: {
        documentElement: docEl,
        head,
        createElement: () => ({ id: '', setAttribute() {}, remove() {}, textContent: '' }),
        getElementById: () => null,
        querySelectorAll: () => [],
      },
      __agPrismSetting: (p) => sentPayloads.push(JSON.parse(p)),
      TextEncoder,
      console,
      Promise,
    };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    sandbox.top = sandbox;
    sandbox.globalThis = sandbox;
    sandbox.location = { href: 'file:///C:/Antigravity/index.html', protocol: 'file:' };
    const res = vm.runInNewContext(expr, sandbox);
    assert.equal(res.ok, true, `Expected mounted ok, got ${JSON.stringify(res)}`);
    assert.equal(typeof sandbox.__agPrismThemePackSetPref, 'function');

    // Valid sequential merges (same-realm plain objects, matching renderer invocation)
    assert.equal(vm.runInNewContext('__agPrismThemePackSetPref("sample-theme", { scale: 1.25 })', sandbox), true);
    assert.equal(vm.runInNewContext('__agPrismThemePackSetPref("sample-theme", { tone: "cool" })', sandbox), true);
    assert.deepEqual(sentPayloads[0], {
      action: 'patch-batch',
      entries: { themePrefs: { 'sample-theme': { glow: true, tone: 'warm', scale: 1.25 } } },
    });
    assert.deepEqual(sentPayloads[1], {
      action: 'patch-batch',
      entries: { themePrefs: { 'sample-theme': { glow: true, tone: 'cool', scale: 1.25 } } },
    });

    // Reject invalid inputs without sending
    assert.equal(vm.runInNewContext('__agPrismThemePackSetPref("Bad_Id", { a: 1 })', sandbox), false);
    assert.equal(vm.runInNewContext('__agPrismThemePackSetPref("sample-theme", JSON.parse(\'{"__proto__":"x"}\'))', sandbox), false);
    assert.equal(vm.runInNewContext('__agPrismThemePackSetPref("sample-theme", { nested: {} })', sandbox), false);
    assert.equal(vm.runInNewContext('__agPrismThemePackSetPref("sample-theme", { long: "x".repeat(121) })', sandbox), false);
    assert.equal(sentPayloads.length, 2);

    // Teardown cleans globals
    vm.runInNewContext(THEME_PACK_REMOVE_EXPRESSION, sandbox);
    assert.equal(sandbox.__agPrismThemePackSetPref, undefined);
    assert.equal(sandbox.__agPrismThemePrefsCache, undefined);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('v1.1.3 #531 UpdateService captures quick non-zero exit, delayed non-zero exit, and blocks silent re-downloads', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v113-upd-'));
  try {
    const payload = Buffer.from('MZ-dummy-installer');
    const sha = crypto.createHash('sha256').update(payload).digest('hex');
    const fetchFn = async (url) => {
      if (url.endsWith('/releases/latest')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            tag_name: 'v1.1.3',
            draft: false,
            prerelease: false,
            html_url: 'https://github.com/RMvdesi/obsidian-prism/releases/tag/v1.1.3',
            assets: [{
              name: 'obsidian-prism-installer.exe',
              digest: `sha256:${sha}`,
              browser_download_url: 'https://github.com/RMvdesi/obsidian-prism/releases/download/v1.1.3/obsidian-prism-installer.exe',
            }],
          }),
        };
      }
      return { ok: true, status: 200, headers: new Map([['content-length', String(payload.length)]]), arrayBuffer: async () => payload };
    };

    // Case 1: fast non-zero exit ([prepare-dirs] failure)
    let spawnCount1 = 0;
    const svcQuick = new UpdateService({
      platform: 'win32',
      currentVersion: '1.1.2',
      tmpRoot,
      installerQuickFailMs: 200,
      fetchFn,
      spawnFn: () => {
        spawnCount1 += 1;
        const child = new EventEmitter();
        child.unref = () => {};
        setTimeout(() => child.emit('exit', 1, null), 10);
        return child;
      },
    });
    const r1 = await svcQuick.applyReleaseUpdate({ confirm: true, auto: true });
    assert.equal(r1.ok, false);
    assert.equal(r1.error, 'installer_exit_1');
    assert.equal(svcQuick._lastError, 'installer_exit_1');
    assert.equal(svcQuick._failedAutoTags.has('v1.1.3'), true);
    assert.equal(fs.readdirSync(tmpRoot).filter((n) => n.startsWith('ag-prism-upd-')).length, 0);

    const r1Retry = await svcQuick.applyReleaseUpdate({ confirm: true, auto: true });
    assert.equal(r1Retry.ok, false);
    assert.equal(r1Retry.skippedFailedTag, true);
    assert.equal(spawnCount1, 1);

    // Case 2: delayed non-zero exit after quick timeout + no duplicate spawn while pending
    let spawnCount2 = 0;
    const svcDelayed = new UpdateService({
      platform: 'win32',
      currentVersion: '1.1.2',
      tmpRoot,
      installerQuickFailMs: 40,
      fetchFn,
      spawnFn: () => {
        spawnCount2 += 1;
        const child = new EventEmitter();
        child.unref = () => {};
        setTimeout(() => child.emit('exit', 2, null), 120);
        return child;
      },
    });
    const r2 = await svcDelayed.applyReleaseUpdate({ confirm: true, auto: true });
    assert.equal(r2.ok, true);
    assert.equal(Boolean(svcDelayed._pendingInstaller), true);
    const r2Dup = await svcDelayed.applyReleaseUpdate({ confirm: true, auto: true });
    assert.equal(r2Dup.ok, true);
    assert.equal(r2Dup.applied, false);
    assert.equal(r2Dup.alreadyPending, true);
    assert.equal(spawnCount2, 1);
    await new Promise((resolve) => setTimeout(resolve, 140));
    assert.equal(svcDelayed._pendingInstaller, null);
    assert.equal(svcDelayed._lastError, 'installer_exit_2');
    assert.equal(svcDelayed._failedAutoTags.has('v1.1.3'), true);
    assert.equal(fs.readdirSync(tmpRoot).filter((n) => n.startsWith('ag-prism-upd-')).length, 0);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('v1.1.3 #531 installer C# strictly allows only trusted Gemini NTFS Junctions', () => {
  const cdpCs = readCommonCs();
  const progCs = readSetupCs();
  assert.match(cdpCs, /TryResolveTrustedGeminiJunctionTarget/);
  assert.match(cdpCs, /tag != IO_REPARSE_TAG_MOUNT_POINT/);
  assert.match(cdpCs, /GetFinalPathNameByHandleW/);
  assert.match(cdpCs, /\\\\\?\\UNC\\/);
  assert.match(cdpCs, /windows\|programdata\|system volume information/);
  assert.match(cdpCs, /HasUnsafeReparsePointInChain[\s\S]*IsTrustedGeminiRootJunction\(walk\)/);
  assert.match(cdpCs, /AssertNoReparsePointChain[\s\S]*tag == IO_REPARSE_TAG_MOUNT_POINT && IsTrustedGeminiRootJunction\(cur\)/);
  assert.match(progCs, /CdpHelper\.AssertNoReparsePointChain\(/);
});

test('v1.1.3 dock eqVal compares plain objects independent of key order and tolerates cycles', () => {
  const bridges = require('../vendor/prism-dock/dock-bridges.js');
  const store = require('../vendor/prism-dock/dock-store.js');
  assert.equal(bridges.eqVal({ a: 1, b: 2 }, { b: 2, a: 1 }), true);
  assert.equal(bridges.eqVal({ t: { x: true, y: 'ok' } }, { t: { y: 'ok', x: true } }), true);
  assert.equal(bridges.eqVal({ a: 1 }, { a: 2 }), false);
  const c1 = {}; c1.self = c1;
  const c2 = {}; c2.self = c2;
  assert.equal(bridges.eqVal(c1, c2), false);
  assert.equal(store.eqVal({ k1: 'a', k2: 'b' }, { k2: 'b', k1: 'a' }), true);
});
