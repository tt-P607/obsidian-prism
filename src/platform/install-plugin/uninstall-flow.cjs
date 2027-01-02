"use strict";

// Obsidian Prism — Native plugin uninstallPlugin lifecycle, live CDP teardown & SSOT data purge

const fs = require("node:fs");
const path = require("node:path");
const {
  ROOT_DIR,
  assertNoSymbolicLinkInChain,
  assertNotSymbolicLink,
  atomicWriteFileSync,
  diagSwallow,
  getDefaultPluginTargetDir,
  getLegacyTempPluginDir,
  isAutomatedTestRuntime,
  isProtectedUserDataPath,
  isValidConfigJsonContent,
  pathsEqual,
  resolveAddonsDir,
  resolveHostGeminiConfigDir,
  resolveSafeUsageCacheOverridePath,
  resolveTelemetryDir,
  safeUnlinkNoSymlink,
  syncHostPluginRegistry,
} = require("./fs-and-paths.cjs");
const { removeMacosLosslessLauncher } = require("./macos-launcher.cjs");
const { removeLinuxLosslessLauncher } = require("./linux-launcher.cjs");
const { stopExistingDaemonInDir } = require("./daemon-and-status.cjs");

const { restoreAntigravityShortcutsCdpFlag } = require(path.join(ROOT_DIR, "cdp.js"));
const im = require(path.join(ROOT_DIR, "src", "platform", "install-manifest.cjs"));
const repoSync = require(path.join(ROOT_DIR, "src", "platform", "repo-sync.cjs"));

async function detachLiveCdpPages(targetDir, cdpPort) {
  let removedDomPages = 0;
  try {
    const cdpPath = fs.existsSync(path.join(targetDir, "cdp.js"))
      ? path.join(targetDir, "cdp.js")
      : path.join(ROOT_DIR, "cdp.js");
    const cdp = require(cdpPath);
    const port = cdpPort || cdp.readPort();
    if (port) {
      const pages = await cdp.listPages(port).catch(() => []);
      for (const p of pages) {
        let s = null;
        try {
          s = await cdp.CdpSession.connect(p.webSocketDebuggerUrl, 2000);
          await s.evaluate(cdp.REMOVE_EXPRESSION);
          removedDomPages += 1;
        } catch (err) {
          diagSwallow("uninstall-cdp-remove-page", err, { pageId: p && p.id });
        } finally {
          if (s) s.close();
        }
      }
      if (typeof cdp.listSwarmTargets === "function" && cdp.SWARM_I18N_REMOVE_EXPRESSION) {
        const swarmTargets = await cdp.listSwarmTargets(port).catch(() => []);
        for (const st of swarmTargets) {
          let s = null;
          try {
            s = await cdp.CdpSession.connect(st.webSocketDebuggerUrl, 2000);
            await s.evaluate(cdp.SWARM_I18N_REMOVE_EXPRESSION);
          } catch (err) {
            diagSwallow("uninstall-cdp-remove-swarm", err, { targetId: st && st.id });
          } finally {
            if (s) s.close();
          }
        }
      }
    }
  } catch (err) {
    diagSwallow("uninstall-cdp-detach", err);
  }
  return removedDomPages;
}

function purgeHostAndSidecarData({ hostConfigDir, opts, purgedPaths }) {
  if (hostConfigDir) {
    try {
      assertNoSymbolicLinkInChain(hostConfigDir, null, "host config directory");
      assertNotSymbolicLink(hostConfigDir, "host config directory");
      // PURGE_DATA_FILES (includes obsidian-prism-storage-guard-state.json)
      for (const name of im.PURGE_DATA_FILES) {
        const fp = path.join(hostConfigDir, name);
        if (safeUnlinkNoSymlink(fp, name)) purgedPaths.push(fp);
      }
      if (fs.existsSync(hostConfigDir)) {
        for (const entry of fs.readdirSync(hostConfigDir, { withFileTypes: true })) {
          if (entry.isSymbolicLink() || !entry.isFile()) continue;
          if (/^obsidian-prism-sidebar\.json\.v1.*\.bak$/i.test(entry.name)) {
            const fp = path.join(hostConfigDir, entry.name);
            if (safeUnlinkNoSymlink(fp, entry.name)) purgedPaths.push(fp);
          }
        }
      }
      const geminiRoot = path.dirname(path.resolve(hostConfigDir));
      const sidecarPluginDir = path.join(geminiRoot, "antigravity", "sidecar_data", "obsidian-prism");
      if (sidecarPluginDir && !isProtectedUserDataPath(sidecarPluginDir) && fs.existsSync(sidecarPluginDir)) {
        assertNoSymbolicLinkInChain(sidecarPluginDir, null, "sidecar_data/obsidian-prism directory");
        const sidecarStat = assertNotSymbolicLink(sidecarPluginDir, "sidecar_data/obsidian-prism directory");
        if (sidecarStat && sidecarStat.isDirectory()) {
          for (const name of ["obsidian-prism-wallpaper.json", "obsidian-prism-we-props.json", ".bundle-cache.json"]) {
            const fp = path.join(sidecarPluginDir, name);
            if (safeUnlinkNoSymlink(fp, name)) purgedPaths.push(fp);
          }
          for (const entry of fs.readdirSync(sidecarPluginDir, { withFileTypes: true })) {
            if (entry.isSymbolicLink() || !entry.isFile()) continue;
            if (/-cache\.json$/i.test(entry.name)) {
              const fp = path.join(sidecarPluginDir, entry.name);
              if (safeUnlinkNoSymlink(fp, entry.name)) purgedPaths.push(fp);
            }
          }
          for (const subName of ["dlc", "we-scene-props", ".bundle-cache"]) {
            const subDir = path.join(sidecarPluginDir, subName);
            if (isProtectedUserDataPath(subDir) || !fs.existsSync(subDir)) continue;
            try {
              assertNoSymbolicLinkInChain(subDir, sidecarPluginDir, `sidecar_data/obsidian-prism/${subName}`);
              const subStat = assertNotSymbolicLink(subDir, `sidecar_data/obsidian-prism/${subName}`);
              if (subStat && subStat.isDirectory()) {
                fs.rmSync(subDir, { recursive: true, force: true });
                purgedPaths.push(subDir);
              }
            } catch (err) {
              diagSwallow("uninstall-purge-sidecar-subdir", err, { subDir });
            }
          }
        }
      }
    } catch (err) {
      diagSwallow("uninstall-purge-host-config", err, { hostConfigDir });
    }
  }

  const usageCacheOverride = resolveSafeUsageCacheOverridePath(hostConfigDir, opts.usageCachePath || null);
  if (usageCacheOverride) {
    try {
      if (safeUnlinkNoSymlink(usageCacheOverride, "obsidian-prism-usage-rollup-cache.json")) {
        purgedPaths.push(usageCacheOverride);
      }
      const usageWalOverride = `${usageCacheOverride}.wal.jsonl`;
      if (safeUnlinkNoSymlink(usageWalOverride, "obsidian-prism-usage-rollup-cache.json.wal.jsonl")) {
        purgedPaths.push(usageWalOverride);
      }
    } catch (err) {
      diagSwallow("uninstall-purge-usage-override", err, { usageCacheOverride });
    }
  }

  const telemetryDir = resolveTelemetryDir(hostConfigDir, opts.telemetryDir || null);
  if (telemetryDir && !isProtectedUserDataPath(telemetryDir) && fs.existsSync(telemetryDir)) {
    try {
      const pluginDataDir = path.dirname(telemetryDir);
      const sidecarDataDir = path.dirname(pluginDataDir);
      assertNoSymbolicLinkInChain(telemetryDir, null, "telemetry directory");
      assertNotSymbolicLink(sidecarDataDir, "sidecar_data directory");
      assertNotSymbolicLink(pluginDataDir, "sidecar_data/obsidian-prism directory");
      const telStat = assertNotSymbolicLink(telemetryDir, "telemetry directory");
      if (telStat && telStat.isDirectory()) {
        fs.rmSync(telemetryDir, { recursive: true, force: true });
        purgedPaths.push(telemetryDir);
      }
    } catch (err) {
      diagSwallow("uninstall-purge-telemetry-dir", err, { telemetryDir });
    }
  }
}

async function uninstallPlugin(opts = {}) {
  const targetDir = path.resolve(opts.targetDir || getDefaultPluginTargetDir());
  const purgeData = opts.purgeData === true;
  if (isProtectedUserDataPath(targetDir)) {
    throw new Error(`Refusing to uninstall protected directory: ${targetDir}`);
  }
  assertNoSymbolicLinkInChain(targetDir, null, "target directory");
  const stoppedPid = await stopExistingDaemonInDir(targetDir, opts.daemonStopOpts);
  const legacyDir = getLegacyTempPluginDir(targetDir);
  if (legacyDir && !isProtectedUserDataPath(legacyDir)) {
    try {
      assertNoSymbolicLinkInChain(legacyDir, null, "legacy plugin directory");
      const legStat = assertNotSymbolicLink(legacyDir, "legacy plugin directory");
      if (legStat && legStat.isDirectory()) {
        await stopExistingDaemonInDir(legacyDir, opts.daemonStopOpts);
      }
    } catch (err) {
      diagSwallow("uninstall-stop-legacy-daemon", err, { legacyDir });
    }
  }
  const removedDomPages = opts.noCdp ? 0 : await detachLiveCdpPages(targetDir, opts.cdpPort);

  const effectivePlatform = opts.platformOverride || process.platform;
  const isDefaultTarget = pathsEqual(targetDir, getDefaultPluginTargetDir(), effectivePlatform);
  const hasExplicitShortcutScope = Boolean(opts.shortcutSearchDirs || opts.shortcutAdapter);
  const shouldSyncShortcuts =
    opts.syncShortcuts !== undefined
      ? Boolean(opts.syncShortcuts)
      : hasExplicitShortcutScope || (isDefaultTarget && !isAutomatedTestRuntime());

  let shortcuts = { supported: false, restored: [], skipped: [] };
  if (shouldSyncShortcuts) {
    shortcuts = restoreAntigravityShortcutsCdpFlag({
      pluginDir: targetDir,
      searchDirs: opts.shortcutSearchDirs || null,
      systemDirs: opts.shortcutSystemDirs || null,
      userApplicationsDir: opts.userApplicationsDir || null,
      homeDir: opts.homeDir || null,
      env: opts.env || null,
      shortcutAdapter: opts.shortcutAdapter,
      platformOverride: effectivePlatform,
    });
  }

  const shouldRemoveLauncher =
    opts.removeLauncher === false
      ? false
      : opts.removeLauncher === true || Boolean(opts.launcherDir)
        ? effectivePlatform === "darwin" || effectivePlatform === "linux"
        : (effectivePlatform === "darwin" || effectivePlatform === "linux") && isDefaultTarget && !isAutomatedTestRuntime();

  let launcher = { supported: effectivePlatform === "darwin" || effectivePlatform === "linux", removed: false, refused: false, appPath: null };
  if (shouldRemoveLauncher) {
    if (effectivePlatform === "darwin") {
      launcher = removeMacosLosslessLauncher({
        launcherDir: opts.launcherDir,
        stopRoot: opts.launcherStopRoot,
        platformOverride: effectivePlatform,
      });
    } else if (effectivePlatform === "linux") {
      launcher = removeLinuxLosslessLauncher({
        launcherDir: opts.launcherDir,
        iconDir: opts.iconDir,
        homeDir: opts.homeDir,
        env: opts.env,
        stopRoot: opts.launcherStopRoot,
        platformOverride: effectivePlatform,
      });
    }
  }

  const hostConfigDir = resolveHostGeminiConfigDir(opts.targetDir ? targetDir : null, opts.hostConfigDir || null);
  let backedUpConfig = null;
  if (!purgeData && hostConfigDir) {
    const targetCfg = path.join(targetDir, "config.json");
    try {
      assertNoSymbolicLinkInChain(targetDir, null, "target directory");
      assertNoSymbolicLinkInChain(hostConfigDir, null, "host config directory");
      const cfgStat = assertNotSymbolicLink(targetCfg, "config.json");
      if (cfgStat && cfgStat.isFile()) {
        const rawCfg = fs.readFileSync(targetCfg, "utf8");
        if (isValidConfigJsonContent(rawCfg)) {
          const backupCfgPath = path.join(hostConfigDir, "obsidian-prism-config.backup.json");
          atomicWriteFileSync(backupCfgPath, rawCfg, { encoding: "utf8", mode: 0o600 });
          backedUpConfig = backupCfgPath;
        }
      }
    } catch (err) {
      diagSwallow("uninstall-backup-config", err, { targetCfg });
    }
  }

  syncHostPluginRegistry(hostConfigDir, false);

  if (fs.existsSync(targetDir)) {
    assertNoSymbolicLinkInChain(targetDir, null, "target directory");
    if (assertNotSymbolicLink(targetDir, "target directory")) {
      if (!purgeData && repoSync.hasUserOwnedAssetsInDir(targetDir)) repoSync.removeManagedFilesKeepingUserAssets(targetDir);
      else fs.rmSync(targetDir, { recursive: true, force: true });
    }
  }
  let cleanedLegacyPluginDir = false;
  if (legacyDir && !isProtectedUserDataPath(legacyDir)) {
    try {
      assertNoSymbolicLinkInChain(legacyDir, null, "legacy plugin directory");
      const legStat = assertNotSymbolicLink(legacyDir, "legacy plugin directory");
      if (legStat && legStat.isDirectory()) {
        fs.rmSync(legacyDir, { recursive: true, force: true });
        cleanedLegacyPluginDir = !fs.existsSync(legacyDir);
      }
    } catch (err) {
      diagSwallow("uninstall-remove-legacy-dir", err, { legacyDir });
    }
  }
  const purgedPaths = [];
  if (purgeData) {
    purgeHostAndSidecarData({ hostConfigDir, opts, purgedPaths });
  }

  if (purgeData || opts.purgeAddons === true) {
    const addonsDir = resolveAddonsDir(hostConfigDir, opts.addonsDir || null);
    if (addonsDir && !isProtectedUserDataPath(addonsDir) && fs.existsSync(addonsDir)) {
      try {
        const pluginDataDir = path.dirname(addonsDir);
        const sidecarDataDir = path.dirname(pluginDataDir);
        assertNoSymbolicLinkInChain(addonsDir, null, "addons directory");
        assertNotSymbolicLink(sidecarDataDir, "sidecar_data directory");
        assertNotSymbolicLink(pluginDataDir, "sidecar_data/obsidian-prism directory");
        const addonsStat = assertNotSymbolicLink(addonsDir, "addons directory");
        if (addonsStat && addonsStat.isDirectory()) {
          fs.rmSync(addonsDir, { recursive: true, force: true });
          purgedPaths.push(addonsDir);
        }
      } catch (err) {
        diagSwallow("uninstall-purge-addons-dir", err, { addonsDir });
      }
    }
  }

  return {
    ok: true,
    targetDir,
    stoppedPid,
    removedDomPages,
    cleanedLegacyPluginDir,
    shortcuts,
    launcher,
    purgeData,
    backedUpConfig,
    purgedPaths,
  };
}

module.exports = {
  uninstallPlugin,
};
