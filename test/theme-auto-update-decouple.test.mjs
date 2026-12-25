import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { checkAndAutoUpdateThemes } from '../src/daemon/theme-auto-updater.mjs';
import { UpdateStorageSubsystem } from '../src/daemon/update-storage-subsystem.mjs';

function makeSubsystemFixture({ cfg, dlcService }) {
  let currentCfg = { ...cfg };
  let running = true;
  let mainUpdateChecks = 0;
  let themeRefreshCount = 0;
  const upd = new UpdateStorageSubsystem({
    rootDir: path.join(os.tmpdir(), `prism-upd-decouple-${Date.now()}`),
    isRunning: () => running,
    log: () => {},
    getCdp: () => ({
      PLUGIN_VERSION: '1.1.1',
      readConfig: () => ({ ...currentCfg }),
    }),
    sessionRegistry: { sessions: new Map(), browserPort: 0 },
    channelOrchestrator: {
      updateConfigSetting(k, v) {
        currentCfg = { ...currentCfg, [k]: v };
        return true;
      },
      async broadcastConfigRefresh() {
        themeRefreshCount += 1;
      },
    },
    enableAutoUpdateTimer: true,
    enableStorageGuardTimer: false,
    updateCheckInitialDelayMs: 600000,
    updateCheckIntervalMs: 600000,
  });
  upd._testDlcService = dlcService;
  upd.runUpdateCheck = async () => {
    mainUpdateChecks += 1;
    return { ok: true };
  };
  return {
    upd,
    setCfg(patch) { currentCfg = { ...currentCfg, ...patch }; },
    getMainUpdateChecks: () => mainUpdateChecks,
    getThemeRefreshCount: () => themeRefreshCount,
    stop() { running = false; upd.stopTimers(); },
  };
}

test('1. autoUpdate=off + themeAutoUpdate=true starts independent theme timer and auto-upgrades installed DLC theme without touching main updater', async () => {
  const dlcCalls = [];
  const installed = [];
  const packLocal = { id: 'theme-borealis', kind: 'theme', installed: true, source: 'dlc', installedVersion: '1.1.0' };
  const packRemote = {
    ...packLocal,
    version: '1.2.0',
    url: 'https://github.com/RMvdesi/prism-borealis-console/releases/download/v1.2.0/theme-borealis-v1.2.0.zip',
    sha256: 'a'.repeat(64),
  };
  const dlcService = {
    async getDlcState(opts) {
      dlcCalls.push(Boolean(opts?.showDownloadableContent));
      if (!opts?.showDownloadableContent) return { ok: true, remoteFetched: false, installed: [packLocal], packs: [packLocal] };
      return { ok: true, remoteFetched: true, installed: [packLocal], packs: [packRemote] };
    },
    async installRemotePack(id, opts) {
      installed.push({ id, ver: opts?.packMeta?.version });
      return { ok: true };
    },
  };

  const fx = makeSubsystemFixture({
    cfg: { autoUpdate: 'off', themeAutoUpdate: true },
    dlcService,
  });
  try {
    fx.upd.startTimers();
    assert.ok(fx.upd._updateInitialTimer && fx.upd._updateIntervalTimer, 'independent timer must start even when autoUpdate=off');
    const res = await fx.upd.runThemeAutoUpdateCheck({ allowInTest: true });
    assert.equal(res.ok, true);
    assert.equal(res.updated.length, 1);
    assert.deepEqual(installed, [{ id: 'theme-borealis', ver: '1.2.0' }]);
    assert.deepEqual(dlcCalls, [false, true], 'must run local precheck first, then fetch remote catalog');
    assert.equal(fx.getThemeRefreshCount(), 1, 'must hot-refresh channels after silent theme update');
    assert.equal(fx.getMainUpdateChecks(), 0, 'must never trigger main app update check');

    // Also verify scheduled tick routes exclusively to theme updater when autoUpdate=off
    let themeTickCalls = 0;
    fx.upd.runThemeAutoUpdateCheck = async () => { themeTickCalls += 1; return { ok: true }; };
    fx.upd._runScheduledUpdateTick();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(themeTickCalls, 1);
    assert.equal(fx.getMainUpdateChecks(), 0);
  } finally {
    fx.stop();
  }
});

test('2. checkAndAutoUpdateThemes performs zero remote fetches when no DLC-source theme is installed (skips standalone & dev-local)', async () => {
  const dlcCalls = [];
  const dlcService = {
    async getDlcState(opts) {
      dlcCalls.push(Boolean(opts?.showDownloadableContent));
      return {
        ok: true,
        remoteFetched: false,
        installed: [
          { id: 'theme-borealis', kind: 'theme', installed: true, source: 'standalone', installedVersion: '1.1.0' },
          { id: 'theme-dev', kind: 'theme', installed: true, source: 'dev-local', installedVersion: '1.1.0' },
          { id: 'periodic-keyboard-3d', kind: 'ui-addon', installed: true, source: 'dlc', installedVersion: '1.1.0' },
        ],
        packs: [],
      };
    },
    async installRemotePack() { throw new Error('should_not_install'); },
  };
  const res = await checkAndAutoUpdateThemes({
    dlcService,
    readConfig: () => ({ themeAutoUpdate: true }),
    baseDir: `tmp-no-dlc-${Date.now()}`,
  });
  assert.equal(res.ok, true);
  assert.equal(res.skipped, true);
  assert.equal(res.reason, 'no_dlc_theme_installed');
  assert.deepEqual(dlcCalls, [false], 'must strictly stay local-only with zero remote manifest request');
});

test('3. themeAutoUpdate=false stops timers when autoUpdate=off, restarts smoothly on hot toggle, and never auto-downloads', async () => {
  const installCalls = [];
  const packLocal = { id: 'theme-borealis', kind: 'theme', installed: true, source: 'dlc', installedVersion: '1.1.0' };
  const packRemote = {
    ...packLocal,
    version: '1.3.0',
    url: 'https://github.com/RMvdesi/prism-borealis-console/releases/download/v1.3.0/theme-borealis-v1.3.0.zip',
    sha256: 'b'.repeat(64),
  };
  const dlcService = {
    async getDlcState(opts) {
      if (!opts?.showDownloadableContent) return { ok: true, remoteFetched: false, installed: [packLocal], packs: [packLocal] };
      return { ok: true, remoteFetched: true, installed: [packLocal], packs: [packRemote] };
    },
    async installRemotePack(id) { installCalls.push(id); return { ok: true }; },
  };

  const fx = makeSubsystemFixture({
    cfg: { autoUpdate: 'off', themeAutoUpdate: false },
    dlcService,
  });
  try {
    fx.upd.startTimers();
    assert.equal(fx.upd._updateInitialTimer, null);
    assert.equal(fx.upd._updateIntervalTimer, null);

    // Hot-enable themeAutoUpdate -> timer starts smoothly
    fx.upd.updateConfigSetting('themeAutoUpdate', true);
    assert.ok(fx.upd._updateInitialTimer && fx.upd._updateIntervalTimer);

    // Hot-disable themeAutoUpdate -> timer stops cleanly
    fx.upd.updateConfigSetting('themeAutoUpdate', false);
    assert.equal(fx.upd._updateInitialTimer, null);
    assert.equal(fx.upd._updateIntervalTimer, null);

    // Direct check with themeAutoUpdate=false records available update but downloads nothing
    const res = await checkAndAutoUpdateThemes({
      dlcService,
      readConfig: () => ({ themeAutoUpdate: false }),
      baseDir: `tmp-off-${Date.now()}`,
    });
    assert.equal(res.autoEnabled, false);
    assert.equal(installCalls.length, 0);
    assert.equal(res.updated.length, 0);
    assert.equal(res.available.length, 1);
  } finally {
    fx.stop();
  }
});
