import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  PERIODIC_GL_TOP_PARTS,
  PERIODIC_GL_RENDERER_PARTS,
  PERIODIC_PICKER_TOP_PARTS,
  PERIODIC_PICKER_MOUNT_PARTS,
  PERIODIC_3D_WIRE_FILES,
  PERIODIC_PBR_DATA_REL,
  assemblePeriodic3dSources,
} from '../scripts/lib/assemble-periodic-3d.mjs';
import { buildAgyDockZip } from '../scripts/build-agy-dock-zip.mjs';
import { buildSidebarCleanupExpression } from '../src/daemon/channel-coordinator.mjs';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const cdp = require(path.join(ROOT, 'cdp.js'));
const { createCoreChannelBuilders } = require(path.join(ROOT, 'src', 'channels', 'builders-core.cjs'));
const { createAddonChannelBuilders } = require(path.join(ROOT, 'src', 'channels', 'builders-addons.cjs'));
const { buildMascotStageBundleExpression } = require(path.join(ROOT, 'src', 'channels', 'builders-prism-dock.cjs'));
const { UI_CORE_PARTS } = require(path.join(ROOT, 'src', 'utils', 'ui-runtime-assembler.cjs'));
const { RIPPLE_CORE_PARTS } = require(path.join(ROOT, 'src', 'utils', 'ripple-core-assembler.cjs'));
const {
  DEFAULT_OBSOLETE_PATHS,
  isPeriodic3dSourcePath,
} = require(path.join(ROOT, 'src', 'platform', 'install-manifest.cjs'));

function mkTmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function copyTreeFiltered(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, ent.name);
    const dst = path.join(dstDir, ent.name);
    if (ent.isDirectory()) copyTreeFiltered(src, dst);
    else if (ent.isFile()) fs.copyFileSync(src, dst);
  }
}

function countZipCentralEntries(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  assert.ok(eocd >= 0, 'ZIP must contain EOCD');
  return buf.readUInt16LE(eocd + 10);
}

function makeFakeBundleCache() {
  return {
    getChannelMemCache: () => null,
    resolveChannelAssetsWithDiskCache: ({ compileFn }) => compileFn(),
  };
}

function assertDeepFrozen(val, label = 'root') {
  if (val && typeof val === 'object') {
    assert.equal(Object.isFrozen(val), true, `${label} must be frozen`);
    for (const key of Object.keys(val)) {
      assertDeepFrozen(val[key], `${label}.${key}`);
    }
  }
}

test('Fix-D [P1-12]: missing mascot rig or sidebar studio submodule fails closed with error payload', () => {
  const tmp = mkTmp('ag-fixd-p112-');
  try {
    // 1) Mascot rig missing 09-stage-interaction-and-api.js
    const mascotRoot = path.join(tmp, 'mascot');
    fs.mkdirSync(path.join(mascotRoot, 'src', 'runtime'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'dual-mascot-rig.js'), path.join(mascotRoot, 'dual-mascot-rig.js'));
    fs.copyFileSync(
      path.join(ROOT, 'src', 'runtime', 'mascot-hop-transition.js'),
      path.join(mascotRoot, 'src', 'runtime', 'mascot-hop-transition.js')
    );
    fs.copyFileSync(
      path.join(ROOT, 'src', 'runtime', 'mascot-winter-decor.js'),
      path.join(mascotRoot, 'src', 'runtime', 'mascot-winter-decor.js')
    );
    copyTreeFiltered(path.join(ROOT, 'vendor', 'clawd-mascot', 'rig'), path.join(mascotRoot, 'vendor', 'clawd-mascot', 'rig'));
    fs.unlinkSync(path.join(mascotRoot, 'vendor', 'clawd-mascot', 'rig', '09-stage-interaction-and-api.js'));

    const addons = createAddonChannelBuilders({
      rootDir: mascotRoot,
      pluginVersion: '1.0.9',
      readConfig: () => ({ ...cdp.DEFAULT_CONFIG, mascot: 'crab' }),
      bundleCache: makeFakeBundleCache(),
      detectSystemUiLocale: () => 'en',
    });
    assert.equal(addons.buildMascotChannelExpression({ ...cdp.DEFAULT_CONFIG, mascot: 'off' }), '');
    const mascotErrExpr = addons.buildMascotChannelExpression({ ...cdp.DEFAULT_CONFIG, mascot: 'crab' }, { noDiskCache: true });
    assert.ok(mascotErrExpr, 'Missing rig part must emit explicit fail-closed expression');
    const mascotRes = vm.runInNewContext(mascotErrExpr, {});
    assert.equal(mascotRes.ok, false);
    assert.equal(mascotRes.status, 'error');
    assert.equal(mascotRes.channel, 'mascot');
    assert.match(mascotRes.error, /09-stage-interaction-and-api\.js/);

    // 2) Sidebar studio missing 11-home-renderer.js
    const sbRoot = path.join(tmp, 'sidebar');
    copyTreeFiltered(path.join(ROOT, 'vendor', 'sidebar-studio'), path.join(sbRoot, 'vendor', 'sidebar-studio'));
    fs.unlinkSync(path.join(sbRoot, 'vendor', 'sidebar-studio', 'modules', '11-home-renderer.js'));

    const core = createCoreChannelBuilders({
      rootDir: sbRoot,
      pluginVersion: '1.0.9',
      readConfig: () => ({ ...cdp.DEFAULT_CONFIG, sidebarStudio: 'on' }),
      bundleCache: makeFakeBundleCache(),
      detectSystemUiLocale: () => 'en',
    });
    assert.equal(core.buildSidebarStudioExpression({ sidebarStudio: 'off' }), '');
    const sbErrExpr = core.buildSidebarStudioExpression({ sidebarStudio: 'on' }, null, { noDiskCache: true });
    const sbRes = vm.runInNewContext(sbErrExpr, {});
    assert.equal(sbRes.ok, false);
    assert.equal(sbRes.status, 'error');
    assert.equal(sbRes.channel, 'sidebar');
    assert.match(sbRes.error, /11-home-renderer\.js/);

    // 3) Cleanup expressions delete __agPrismSidebarParts
    assert.ok(buildSidebarCleanupExpression(true).includes('__agPrismSidebarParts'));
    assert.ok(core.buildSidebarStudioExpression({ sidebarStudio: 'on' }, '/* unsafe */').includes('__agPrismSidebarParts'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Fix-D [P1-12]: dual-mascot-rig and sidebar-client clear *Parts globals and roll back on throw', () => {
  // 1) dual-mascot-rig partial __agDualMascotRigParts deletes global and throws
  const rigSrc = fs.readFileSync(path.join(ROOT, 'dual-mascot-rig.js'), 'utf8');
  const rigSandbox = { window: {}, globalThis: null, __agDualMascotRigParts: { base: () => ({}) } };
  rigSandbox.globalThis = rigSandbox;
  assert.throws(() => vm.runInNewContext(rigSrc, rigSandbox), /Dual mascot rig modules missing/);
  assert.equal('__agDualMascotRigParts' in rigSandbox, false, '__agDualMascotRigParts must be deleted even on error');

  // 2) dual-mascot-rig mountDualMascotStage rolls back DOM/style/cleanup callbacks when stageInteract throws
  const removed = [];
  let cleanupRan = 0;
  let styleReleased = 0;
  const fakeEl = {
    isConnected: true,
    setAttribute() {},
    remove() {
      removed.push('node');
    },
  };
  const fakeDoc = {
    defaultView: null,
    hidden: false,
    documentElement: { getAttribute: () => null, removeAttribute() {} },
  };
  const fakeWin = { devicePixelRatio: 1, matchMedia: null };
  fakeDoc.defaultView = fakeWin;
  const hostEl = { ownerDocument: fakeDoc, isConnected: true };
  const rigMountSandbox = {
    window: fakeWin,
    globalThis: null,
    document: fakeDoc,
    setTimeout,
    clearTimeout,
    clearInterval,
    __agDualMascotRigParts: {
      base: () => ({
        PX: 2, TICK: 16, DOZE_TICK: 60, max: Math.max, min: Math.min, round: Math.round, floor: Math.floor,
        clamp: (v) => v, isFin: Number.isFinite, hasOwn: Object.hasOwn, nowMs: () => 0,
        OFFICIAL_OPEN_REF: '', PALETTES: {}, RIM_PALS: {}, HABITAT_LIGHT_STYLE_ID: 'x',
        HABITAT_MODES: [], HABITAT_LIGHT_KIND: {}, resolveHabitatModeForTime: () => 'lamp',
        HABITAT_LIGHT_CSS: '',
        releaseHabitatStyle: () => { styleReleased += 1; },
        disposeHabitatStyle: () => {},
      }),
      atlas: () => ({
        CLAWD_PARTS: {}, CAT_PARTS: {}, DRAGON_PARTS: {}, WHALE_PARTS: {}, PROPS: {}, SYMS: {},
        MINI_SPRITES: {}, MINI_ANIM_FRAMES: {}, resolveClawdStandGrid: () => 0,
      }),
      render: () => ({ drawLayerSet: () => {}, renderPixelLayers: () => {} }),
      pose: () => ({
        ALL_POSE_KEYS: [], buildClipLayers: () => [], classifyPairEncounter: () => null,
        stepMiniCrabCorridor: () => {}, evalChromaColorAt: () => '', resolveGroundSeparation: () => 0,
        chooseObstacleAction: () => '', MASCOT_SPECIES_ORDER: [], MASCOT_MAX_PER_SPECIES: 1,
        MASCOT_MAX_TOTAL: 4, parseMascotSpec: () => ({}), encodeMascotSpec: () => '',
        normalizeMascotValue: () => '', isValidMascotValue: () => true,
      }),
      stageDom: (S) => {
        S.mG = fakeEl;
        S.fx = fakeEl;
        S.hEl = fakeEl;
        S.ac = { clawd: { el: fakeEl } };
        S.ms = [{ el: fakeEl }];
        S.cln = [() => { cleanupRan += 1; }];
        S.hTk = { token: true };
        S.rmN = (n) => { if (n) n.remove(); };
        S.sDA = () => {};
      },
      stageLayout: () => {},
      stageRender: () => {},
      stageTheater: () => {},
      stageInteract: () => { throw new Error('boom-stage-interact'); },
    },
  };
  rigMountSandbox.globalThis = rigMountSandbox;
  vm.runInNewContext(rigSrc, rigMountSandbox);
  assert.equal('__agDualMascotRigParts' in rigMountSandbox, false);
  assert.throws(() => rigMountSandbox.__agDualMascotRig.mountDualMascotStage(hostEl, {}), /boom-stage-interact/);
  assert.equal(cleanupRan, 1, 'Rollback must invoke S.cln callbacks');
  assert.equal(styleReleased, 1, 'Rollback must release habitat style');
  assert.equal(removed.length, 5, 'Rollback must remove all created stage/actor/mini/fx/habitat nodes');

  // 3) sidebar-client partial __agPrismSidebarParts clears global and throws; activateRuntime failure unbinds all listeners
  const sbSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'sidebar-studio', 'sidebar-client.js'), 'utf8');
  const sbPartialWin = { __agPrismSidebarParts: { assets: null } };
  const sbPartialSandbox = { window: sbPartialWin, globalThis: sbPartialWin, document: {} };
  assert.throws(() => vm.runInNewContext(sbSrc, sbPartialSandbox), /Sidebar Studio modules missing/);
  assert.equal('__agPrismSidebarParts' in sbPartialWin, false);

  const bound = [];
  const unbound = [];
  const sbDoc = {
    hidden: false,
    addEventListener: (t) => bound.push(`doc:${t}`),
    removeEventListener: (t) => unbound.push(`doc:${t}`),
    getElementById: () => null,
    querySelectorAll: () => [],
  };
  const noop = () => {};
  const sbWin = {
    addEventListener: (t) => bound.push(`win:${t}`),
    removeEventListener: (t) => unbound.push(`win:${t}`),
    __agPrism: { getState: () => ({ cfg: { sidebarStudio: 'on' } }) },
    __agPrismSidebarParts: {
      assets: { DEFAULT_GEMINI_MODELS: [] },
      createHelpers: () => ({ runGuarded: (fn) => fn() }),
      registerUiI18nModels: (ctx) => {
        ctx.F.closePopover = noop;
        ctx.F.closeModal = noop;
        ctx.F.invalidateSidebarSlotsCache = noop;
      },
      registerChatIsolation: noop,
      registerHostRpcOps: (ctx) => {
        ctx.F.uninstallChatSendGuard = noop;
        ctx.F.registerHostOps = () => { throw new Error('boom-register-host-ops'); };
        ctx.F.scheduleDiscovery = noop;
        ctx.F.disengageStudioSidebar = noop;
        ctx.F.catalogByCid = new Map();
      },
      registerSlotsAndChrome: noop,
      registerPolicyAndAttachments: (ctx) => { ctx.F.clearPendingAttachments = noop; },
      registerPaneDock: noop,
      registerModalsAndMenus: noop,
      registerListRenderer: noop,
      registerHomeRenderer: noop,
    },
  };
  const sbThrowSandbox = { window: sbWin, globalThis: sbWin, document: sbDoc, Promise, Map, Set, Math, Object };
  assert.throws(() => vm.runInNewContext(sbSrc, sbThrowSandbox), /boom-register-host-ops/);
  assert.equal('__agPrismSidebarParts' in sbWin, false, '__agPrismSidebarParts must be cleared on register/activate throw');
  assert.equal(bound.length, 10, 'activateRuntime binds 10 global listeners');
  assert.deepEqual(unbound.sort(), bound.sort(), 'activateRuntime failure must unbind all 10 global listeners');
});

test('Fix-D [P1-13]: workbench/server.cjs and channel-specs.cjs cover all split runtime/sidebar/mascot modules', () => {
  const serverSrc = fs.readFileSync(path.join(ROOT, 'workbench', 'server.cjs'), 'utf8');
  for (const needle of [
    'src/runtime/ui-core',
    'src/runtime/ripple-core',
    'vendor/clawd-mascot/rig',
    'vendor/sidebar-studio/modules',
    'vendor/clawd-mascot/tavern-atlas-data.json',
    'src/utils/ui-runtime-assembler.cjs',
    'src/utils/ripple-core-assembler.cjs',
  ]) {
    assert.ok(serverSrc.includes(needle), `workbench/server.cjs must track ${needle}`);
  }
  assert.equal(UI_CORE_PARTS.length, 14);
  assert.equal(RIPPLE_CORE_PARTS.length, 8);

  const sidebarSpec = cdp.findChannel('sidebar');
  const mascotSpec = cdp.findChannel('mascot');
  const expectedSbMods = fs
    .readdirSync(path.join(ROOT, 'vendor', 'sidebar-studio', 'modules'))
    .filter((n) => n.endsWith('.js'))
    .sort()
    .map((n) => `vendor/sidebar-studio/modules/${n}`);
  const expectedRigParts = fs
    .readdirSync(path.join(ROOT, 'vendor', 'clawd-mascot', 'rig'))
    .filter((n) => n.endsWith('.js'))
    .sort()
    .map((n) => `vendor/clawd-mascot/rig/${n}`);
  for (const m of expectedSbMods) assert.ok(sidebarSpec.files.includes(m), `sidebar.files missing ${m}`);
  for (const r of expectedRigParts) assert.ok(mascotSpec.files.includes(r), `mascot.files missing ${r}`);
});

test('Fix-D [P2-7]: 3D assembler strips BOM/lone-CR, prefix normalization matches DLC rule, agy-dock fileCount matches ZIP, and demo HTML matches assembler', () => {
  // 1) BOM & lone CR normalization yields identical deterministic SHA-256
  const baseAssembled = assemblePeriodic3dSources(ROOT);
  const tmp = mkTmp('ag-fixd-p27-');
  try {
    const ppDst = path.join(tmp, 'vendor', 'periodic-picker');
    copyTreeFiltered(path.join(ROOT, 'vendor', 'periodic-picker'), ppDst);
    const samplePath = path.join(tmp, PERIODIC_GL_TOP_PARTS[0]);
    const orig = fs.readFileSync(samplePath, 'utf8');
    fs.writeFileSync(samplePath, `\uFEFF${orig.replace(/\n/g, '\r')}`, 'utf8');
    const bomAssembled = assemblePeriodic3dSources(tmp);
    for (const name of PERIODIC_3D_WIRE_FILES) {
      const hBase = crypto.createHash('sha256').update(baseAssembled.get(name)).digest('hex');
      const hBom = crypto.createHash('sha256').update(bomAssembled.get(name)).digest('hex');
      assert.equal(hBom, hBase, `BOM/CR normalization must preserve SHA-256 for ${name}`);
    }
    assert.ok(PERIODIC_PBR_DATA_REL);

    // 2) isPeriodic3dSourcePath strips native-plugin/ and ./ prefixes
    assert.equal(isPeriodic3dSourcePath('native-plugin/vendor/periodic-picker/keyboard-3d-gl.js'), true);
    assert.equal(isPeriodic3dSourcePath('./vendor/periodic-picker/gl/01-assets-and-fallback.js'), true);
    assert.equal(isPeriodic3dSourcePath('native-plugin/./vendor/periodic-picker/picker/doc-handlers.js'), true);
    assert.equal(isPeriodic3dSourcePath('native-plugin/vendor/periodic-picker/periodic-2d-view.js'), false);

    // 3) buildAgyDockZip fileCount equals actual ZIP entry count
    const zipRes = buildAgyDockZip({ repoDir: ROOT, versionOverride: '1.0.9', outDir: tmp });
    const actualCount = countZipCentralEntries(fs.readFileSync(zipRes.outputPath));
    assert.equal(zipRes.fileCount, actualCount, `buildAgyDockZip fileCount (${zipRes.fileCount}) must equal actual ZIP entries (${actualCount})`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // 4) workbench/periodic-demo.html hardcoded 40 chunk lists match assemble-periodic-3d.mjs
  const demoHtml = fs.readFileSync(path.join(ROOT, 'workbench', 'periodic-demo.html'), 'utf8');
  const parseArr = (varName) => {
    const m = demoHtml.match(new RegExp(`var ${varName} = \\[([\\s\\S]*?)\\];`));
    assert.ok(m, `Missing ${varName} in workbench/periodic-demo.html`);
    return [...m[1].matchAll(/'([^']+)'/g)].map((x) => `vendor/periodic-picker/${x[1]}`);
  };
  assert.deepEqual(parseArr('GL_TOP_PARTS'), [...PERIODIC_GL_TOP_PARTS]);
  assert.deepEqual(parseArr('GL_RENDERER_PARTS'), [...PERIODIC_GL_RENDERER_PARTS]);
  assert.deepEqual(parseArr('PICKER_TOP_PARTS'), [...PERIODIC_PICKER_TOP_PARTS]);
  assert.deepEqual(parseArr('PICKER_MOUNT_PARTS'), [...PERIODIC_PICKER_MOUNT_PARTS]);
});

test('Fix-D [P2-10][P2-12][P2-13]: obsolete legacy atlas path, deep-frozen atlas, tight channel budgets, and dead let removal', () => {
  assert.ok(DEFAULT_OBSOLETE_PATHS.includes('vendor/clawd-mascot/tavern-atlas-data.js'));

  const stageExpr = buildMascotStageBundleExpression({ rootDir: ROOT, noCache: true });
  assert.ok(stageExpr, 'buildMascotStageBundleExpression must emit expression');
  const stageWin = {};
  const stageSandbox = { window: stageWin, globalThis: stageWin, Object, document: {} };
  vm.runInNewContext(stageExpr, stageSandbox);
  assert.ok(stageWin.__agStarTavernAtlas, 'Stage bundle must expose __agStarTavernAtlas');
  assertDeepFrozen(stageWin.__agStarTavernAtlas, '__agStarTavernAtlas');

  const cfg = {
    ...cdp.DEFAULT_CONFIG,
    sidebarStudio: 'on',
    sidePanelVerticalTabs: 'on',
    customCss: 'on',
    uiFont: 'inter',
    terminalFont: 'nerd-mono',
    promptEnhancer: 'on',
  };
  const report = cdp.getChannelBudgetReport(cfg, { noDiskCache: true }).channels;
  const byId = new Map(report.map((c) => [c.id, c]));
  for (const id of ['mascotBond', 'sidePanelVtabs', 'customAssets', 'promptEnhancer']) {
    const row = byId.get(id);
    assert.ok(row && row.bytes > 0, `Missing active budget row for ${id}`);
    const pctFree = ((row.budgetBytes - row.bytes) / row.budgetBytes) * 100;
    assert.ok(pctFree >= 10, `Channel ${id} headroom ${pctFree.toFixed(2)}% must be >= 10% (${row.bytes}/${row.budgetBytes})`);
  }
  const settingsRow = byId.get('settings');
  assert.ok(settingsRow && settingsRow.bytes > 0 && settingsRow.bytes < settingsRow.budgetBytes, `Ch9 settings must stay under budget (${settingsRow?.bytes}/${settingsRow?.budgetBytes})`);
  assert.equal(settingsRow.budgetBytes, 8 * 1024, 'Ch9 settings stays locked at 8 KiB');

  const mod03 = fs.readFileSync(path.join(ROOT, 'vendor', 'sidebar-studio', 'modules', '03-ui-i18n-and-models.js'), 'utf8');
  const mod10 = fs.readFileSync(path.join(ROOT, 'vendor', 'sidebar-studio', 'modules', '10-list-renderer.js'), 'utf8');
  assert.equal(mod03.includes('let activePopoverAnchor = null;'), false);
  assert.equal(mod10.includes("let lastChatListRenderSig = '';"), false);
});
