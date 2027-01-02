"use strict";

// Obsidian Prism — Native plugin installPlugin lifecycle orchestrator

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const processProbe = require("../process-probe.cjs");
const {
  ROOT_DIR,
  assertNotSymbolicLink,
  atomicWriteFileSync,
  diagSwallow,
  getDefaultPluginTargetDir,
  getLegacyTempPluginDir,
  isAutomatedTestRuntime,
  isProtectedUserDataPath,
  isValidConfigJsonContent,
  pathsEqual,
  resolveHostGeminiConfigDir,
  syncHostPluginRegistry,
} = require("./fs-and-paths.cjs");
const {
  createMacosLosslessLauncher,
  getMacosLauncherAppPath,
} = require("./macos-launcher.cjs");
const {
  createLinuxLosslessLauncher,
  getLinuxLauncherDesktopPath,
} = require("./linux-launcher.cjs");
const {
  getPluginInstallStatus,
  sleep,
  stopExistingDaemonInDir,
  syncStandaloneWatcherExe,
  verifyLiveWindowAttach,
} = require("./daemon-and-status.cjs");

const {
  SYNC_ROOT_FILES,
  SYNC_SUBDIRS,
  ensureAntigravityShortcutsCdpFlag,
  detectRunningAntigravityHostSync,
  recordRelaunchPromptState,
} = require(path.join(ROOT_DIR, "cdp.js"));
const repoSync = require(path.join(ROOT_DIR, "src", "platform", "repo-sync.cjs"));

const ROOT_FILES_TO_SYNC = SYNC_ROOT_FILES;
const DIRS_TO_SYNC = ["assets", "src", "vendor", "sidecars"];

async function migrateLegacySiblingDir(targetDir, opts) {
  const legacyDir = opts.cleanLegacySibling !== false ? getLegacyTempPluginDir(targetDir) : null;
  if (!legacyDir || isProtectedUserDataPath(legacyDir)) return false;
  try {
    const legacyStat = assertNotSymbolicLink(legacyDir, "legacy plugin directory");
    if (legacyStat && legacyStat.isDirectory()) {
      await stopExistingDaemonInDir(legacyDir, opts.daemonStopOpts);
      const legacyCfg = path.join(legacyDir, "config.json");
      const newCfg = path.join(targetDir, "config.json");
      const legacyCfgStat = assertNotSymbolicLink(legacyCfg, "legacy config.json");
      if (legacyCfgStat && legacyCfgStat.isFile() && !fs.existsSync(newCfg)) {
        try {
          const legacyContent = fs.readFileSync(legacyCfg, "utf8");
          atomicWriteFileSync(newCfg, legacyContent, { encoding: "utf8", mode: 0o600 });
        } catch (err) {
          diagSwallow("install-migrate-legacy-config", err, { legacyCfg, newCfg });
        }
      }
      fs.rmSync(legacyDir, { recursive: true, force: true });
      return !fs.existsSync(legacyDir);
    }
  } catch (err) {
    diagSwallow("install-clean-legacy-dir", err, { legacyDir });
  }
  return false;
}

function seedOrPreserveTargetConfig({ sourceDir, targetDir, hostConfigDir, opts }) {
  const targetCfg = path.join(targetDir, "config.json");
  assertNotSymbolicLink(targetCfg, "target config.json");
  let preservedConfig = false;
  let restoredFromBackup = false;
  let copiedExtra = 0;

  if (fs.existsSync(targetCfg)) {
    preservedConfig = true;
  } else {
    const backupCfgPath = hostConfigDir ? path.join(hostConfigDir, "obsidian-prism-config.backup.json") : null;
    const backupStat = backupCfgPath ? assertNotSymbolicLink(backupCfgPath, "backup config.json") : null;
    if (backupStat && backupStat.isFile()) {
      try {
        const backupRaw = fs.readFileSync(backupCfgPath, "utf8");
        if (isValidConfigJsonContent(backupRaw)) {
          atomicWriteFileSync(targetCfg, backupRaw, { encoding: "utf8", mode: 0o600 });
          preservedConfig = true;
          restoredFromBackup = true;
        }
      } catch (err) {
        diagSwallow("install-restore-backup-config", err, { backupCfgPath });
      }
    }
    if (!fs.existsSync(targetCfg)) {
      const srcLocalCfg = path.join(sourceDir, "config.json");
      const srcExampleCfg = path.join(sourceDir, "config.example.json");
      const localCfgStat = assertNotSymbolicLink(srcLocalCfg, "source config.json");
      if (localCfgStat && localCfgStat.isFile()) {
        const cfgContent = fs.readFileSync(srcLocalCfg, "utf8");
        atomicWriteFileSync(targetCfg, cfgContent, { encoding: "utf8", mode: 0o600 });
        copiedExtra += 1;
      } else {
        let freshContent = null;
        try {
          const { createFreshInstallConfig } = require("../../config/schema.cjs");
          if (typeof createFreshInstallConfig === "function") {
            freshContent = JSON.stringify(createFreshInstallConfig(), null, 2) + "\n";
          }
        } catch (err) {
          diagSwallow("install-load-fresh-schema-config", err);
        }
        if (freshContent) {
          atomicWriteFileSync(targetCfg, freshContent, { encoding: "utf8", mode: 0o600 });
          copiedExtra += 1;
        } else {
          const exampleCfgStat = assertNotSymbolicLink(srcExampleCfg, "source config.example.json");
          if (exampleCfgStat && exampleCfgStat.isFile()) {
            const cfgContent = fs.readFileSync(srcExampleCfg, "utf8");
            atomicWriteFileSync(targetCfg, cfgContent, { encoding: "utf8", mode: 0o600 });
            copiedExtra += 1;
          }
        }
      }
    }
  }

  // If installing into default host plugin dir and user already configured obsidian-prism-thought.json
  // with no explicit `thoughtTranslate` preference yet, default to 'ai'.
  if (!opts.targetDir && fs.existsSync(targetCfg)) {
    try {
      assertNotSymbolicLink(targetCfg, "target config.json");
      const parsedCfg = JSON.parse(fs.readFileSync(targetCfg, "utf8"));
      if (parsedCfg && typeof parsedCfg === "object" && parsedCfg.thoughtTranslate === undefined) {
        const prismThoughtCfg = path.join(os.homedir(), ".gemini", "config", "obsidian-prism-thought.json");
        if (fs.existsSync(prismThoughtCfg)) {
          parsedCfg.thoughtTranslate = "ai";
          parsedCfg.thoughtTrigger = parsedCfg.thoughtTrigger || "preload";
          atomicWriteFileSync(targetCfg, JSON.stringify(parsedCfg, null, 2) + "\n", {
            encoding: "utf8",
            mode: 0o600,
          });
        }
      }
    } catch (err) {
      diagSwallow("install-auto-thought-translate-default", err, { targetCfg });
    }
  }

  return { preservedConfig, restoredFromBackup, copiedExtra };
}

function syncInstallLaunchers({ sourceDir, effectivePlatform, isDefaultTarget, shortcuts, opts }) {
  let launcher = { supported: effectivePlatform === "darwin" || effectivePlatform === "linux", created: false, appPath: null };
  if (effectivePlatform === "darwin") {
    const shouldCreateMacLauncher =
      opts.createLauncher === false
        ? false
        : opts.createLauncher === true || Boolean(opts.launcherDir)
          ? true
          : isDefaultTarget && !isAutomatedTestRuntime();
    if (shouldCreateMacLauncher) {
      try {
        launcher = createMacosLosslessLauncher({
          sourceDir,
          launcherDir: opts.launcherDir,
          targetApp: opts.targetApp,
          version: opts.version,
          iconPath: opts.iconPath,
          stopRoot: opts.launcherStopRoot,
          platformOverride: effectivePlatform,
        });
      } catch (err) {
        if (opts.strictLauncher) throw err;
        diagSwallow("install-create-macos-launcher", err);
        launcher = {
          supported: true,
          created: false,
          appPath: getMacosLauncherAppPath({ launcherDir: opts.launcherDir }),
          error: err && err.message ? err.message : String(err),
        };
      }
    }
  } else if (effectivePlatform === "linux") {
    const envForLinux = opts.env || process.env;
    const isPortableOrNoDesktop =
      Boolean(opts.targetExe) ||
      Boolean(envForLinux && typeof envForLinux.APPIMAGE === "string" && envForLinux.APPIMAGE.trim()) ||
      Number(shortcuts?.matched || 0) === 0;
    const shouldCreateLinuxLauncher =
      opts.createLauncher === false
        ? false
        : opts.createLauncher === true || Boolean(opts.launcherDir) || Boolean(opts.targetExe)
          ? true
          : isDefaultTarget && !isAutomatedTestRuntime() && isPortableOrNoDesktop;
    if (shouldCreateLinuxLauncher) {
      try {
        launcher = createLinuxLosslessLauncher({
          sourceDir,
          launcherDir: opts.launcherDir,
          iconDir: opts.iconDir,
          homeDir: opts.homeDir,
          env: opts.env,
          targetExe: opts.targetExe,
          version: opts.version,
          stopRoot: opts.launcherStopRoot,
          platformOverride: effectivePlatform,
        });
      } catch (err) {
        if (opts.strictLauncher) throw err;
        diagSwallow("install-create-linux-launcher", err);
        const dp = getLinuxLauncherDesktopPath({ launcherDir: opts.launcherDir, homeDir: opts.homeDir, env: opts.env });
        launcher = {
          supported: true,
          created: false,
          desktopPath: dp,
          appPath: dp,
          error: err && err.message ? err.message : String(err),
        };
      }
    }
  }
  return launcher;
}

function recordDeferredRelaunchIfBare({ targetDir, cdpPort, isDefaultTarget, opts }) {
  const deferRelaunchPrompt = opts.deferRelaunchPrompt !== false;
  if (!deferRelaunchPrompt || cdpPort) return null;
  if (!(typeof opts.hostProbe === "function" || (isDefaultTarget && !isAutomatedTestRuntime()))) return null;
  try {
    const targetCdpEarly = require(path.join(targetDir, "cdp.js"));
    let activePortNow = null;
    if (opts.portFile) {
      try {
        const text = fs.readFileSync(opts.portFile, "utf8");
        const parsed = parseInt(text.split(/\r?\n/)[0].trim(), 10);
        activePortNow = Number.isInteger(parsed) && parsed > 0 ? parsed : null;
      } catch (err) {
        diagSwallow("install-read-port-file", err, { portFile: opts.portFile });
        activePortNow = null;
      }
    } else {
      activePortNow = targetCdpEarly.readPort();
    }
    if (!activePortNow) {
      const runningHost = detectRunningAntigravityHostSync({ probeProcesses: opts.hostProbe });
      if (runningHost && runningHost.pid && !runningHost.hasDebugPortSwitch) {
        recordRelaunchPromptState(
          targetDir,
          runningHost.pid,
          runningHost.startMs || 0,
          "deferred",
          opts.stateExtraDirs || []
        );
        return {
          pid: runningHost.pid,
          startMs: runningHost.startMs || 0,
        };
      }
    }
  } catch (err) {
    diagSwallow("install-defer-relaunch-probe", err, { targetDir });
  }
  return null;
}

async function launchAndVerifyDaemon({ sourceDir, targetDir, cdpPort, stoppedOldPid }) {
  const bootDaemonScript = path.join(targetDir, "sidecars", "daemon", "boot.mjs");
  const legacyDaemonScript = path.join(targetDir, "sidecars", "daemon", "main.mjs");
  const daemonScript = fs.existsSync(bootDaemonScript) ? bootDaemonScript : legacyDaemonScript;
  const daemonArgs = ["--max-old-space-size=768", daemonScript, "--root", targetDir, "--repo", sourceDir];
  if (cdpPort) daemonArgs.push("--port", String(cdpPort));

  const spawnRes = processProbe.spawnBreakawayNodeProcess(daemonArgs, {
    cwd: path.dirname(daemonScript),
  });

  const pidFile = path.join(targetDir, ".daemon.pid");
  let verifiedPid = spawnRes.pid;
  let pidVerified = false;

  for (let i = 0; i < 20; i++) {
    if (fs.existsSync(pidFile)) {
      try {
        const info = JSON.parse(fs.readFileSync(pidFile, "utf8"));
        if (info && info.pid && processProbe.isPidAlive(info.pid)) {
          verifiedPid = info.pid;
          pidVerified = true;
          break;
        }
      } catch (err) {
        diagSwallow("install-poll-daemon-pid", err, { pidFile });
      }
    }
    await sleep(150);
  }

  const daemonInfo = {
    started: Boolean(spawnRes.spawned),
    pid: verifiedPid,
    method: spawnRes.method,
    pidVerified,
    stoppedOldPid,
  };

  let liveCheck = { cdpPort: null, attachedPages: [] };
  try {
    const targetCdp = require(path.join(targetDir, "cdp.js"));
    for (let attempt = 0; attempt < 12; attempt++) {
      liveCheck = await verifyLiveWindowAttach(targetCdp, cdpPort);
      if (!liveCheck.cdpPort || liveCheck.unreachable || liveCheck.attachedPages.length > 0) {
        break;
      }
      await sleep(250);
    }
  } catch (err) {
    diagSwallow("install-verify-live-attach", err, { targetDir });
  }
  return { daemonInfo, liveCheck };
}

async function installPlugin(opts = {}) {
  const sourceDir = path.resolve(opts.sourceDir || ROOT_DIR);
  const targetDir = path.resolve(opts.targetDir || getDefaultPluginTargetDir());
  const startDaemon = opts.startDaemon !== false;
  const cdpPort = opts.cdpPort || null;

  assertNotSymbolicLink(targetDir, "target directory");
  fs.mkdirSync(targetDir, { recursive: true });
  assertNotSymbolicLink(targetDir, "target directory");

  const cleanedLegacyPluginDir = await migrateLegacySiblingDir(targetDir, opts);
  const stoppedOldPid = await stopExistingDaemonInDir(targetDir, opts.daemonStopOpts);

  const { copiedFiles: syncedCount, missingOptional } = repoSync.syncPluginDirWithManifest({
    sourceDir,
    targetDir,
    rootFiles: ROOT_FILES_TO_SYNC,
    dirs: Array.isArray(SYNC_SUBDIRS) && SYNC_SUBDIRS.length > 0 ? SYNC_SUBDIRS : DIRS_TO_SYNC,
    assertNotSymlink: assertNotSymbolicLink,
    _testHooks: opts._atomicTestHooks || null,
  });
  let copiedFiles = syncedCount;

  // Record linked Git repository metadata so Sidecar can inspect/pull source repo
  const repoMetaPath = path.join(targetDir, "repo-meta.json");
  assertNotSymbolicLink(repoMetaPath, "repo-meta.json");
  try {
    atomicWriteFileSync(
      repoMetaPath,
      JSON.stringify({ sourceRepoDir: sourceDir, installedAt: new Date().toISOString() }, null, 2) + "\n",
      { encoding: "utf8", mode: 0o600 }
    );
  } catch (err) {
    if (err && /symbolic link/i.test(err.message)) throw err;
    diagSwallow("install-write-repo-meta", err, { repoMetaPath });
  }

  const hostConfigDir = resolveHostGeminiConfigDir(opts.targetDir ? targetDir : null, opts.hostConfigDir || null);
  const cfgState = seedOrPreserveTargetConfig({ sourceDir, targetDir, hostConfigDir, opts });
  copiedFiles += cfgState.copiedExtra;

  // Ensure ~/.gemini/config/config.json (including 0-byte empty file) registers `obsidian-prism` cleanly
  const registrySynced = syncHostPluginRegistry(hostConfigDir, true);

  const effectivePlatform = opts.platformOverride || process.platform;
  const isDefaultTarget = pathsEqual(targetDir, getDefaultPluginTargetDir(), effectivePlatform);
  let watcherSynced = false;
  if (
    effectivePlatform === "win32" &&
    opts.syncWatcher !== false &&
    (opts.watcherDir || (isDefaultTarget && !isAutomatedTestRuntime()))
  ) {
    try {
      watcherSynced = syncStandaloneWatcherExe({ sourceDir, watcherDir: opts.watcherDir, platformOverride: effectivePlatform }).synced;
    } catch (err) {
      diagSwallow("install-sync-watcher-exe", err);
    }
  }
  const hasExplicitShortcutScope = Boolean(opts.shortcutSearchDirs || opts.shortcutAdapter);
  const shouldSyncShortcuts =
    opts.syncShortcuts !== undefined
      ? Boolean(opts.syncShortcuts)
      : hasExplicitShortcutScope || (isDefaultTarget && !isAutomatedTestRuntime());

  let shortcuts = { supported: false, patched: [], alreadySet: [], skipped: [] };
  if (shouldSyncShortcuts) {
    shortcuts = ensureAntigravityShortcutsCdpFlag({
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

  const launcher = syncInstallLaunchers({ sourceDir, effectivePlatform, isDefaultTarget, shortcuts, opts });
  const deferredRelaunchHost = recordDeferredRelaunchIfBare({ targetDir, cdpPort, isDefaultTarget, opts });

  let daemonInfo = { started: false, pid: null, method: null, pidVerified: false };
  let liveCheck = { cdpPort: null, attachedPages: [] };
  if (startDaemon) {
    const launched = await launchAndVerifyDaemon({ sourceDir, targetDir, cdpPort, stoppedOldPid });
    daemonInfo = launched.daemonInfo;
    liveCheck = launched.liveCheck;
  }

  const sidebarStudio = {
    hasService: fs.existsSync(path.join(targetDir, "vendor", "sidebar-studio", "sidebar-service.mjs")),
    hasClient: fs.existsSync(path.join(targetDir, "vendor", "sidebar-studio", "sidebar-client.js")),
  };

  const statusSnap = getPluginInstallStatus({
    targetDir,
    hostProbe: opts.hostProbe,
    watcherDir: opts.watcherDir,
    platformOverride: opts.platformOverride,
    probeHost: typeof opts.hostProbe === "function" || (isDefaultTarget && !isAutomatedTestRuntime()),
    bareAntigravityRunning:
      deferredRelaunchHost && deferredRelaunchHost.pid ? true : undefined,
  });

  const selfCheck = {
    hasThoughtTranslator: statusSnap.hasThoughtTranslator,
    hasWallpaperChannel: statusSnap.hasWallpaperChannel,
    bareAntigravityRunning: statusSnap.bareAntigravityRunning,
    watcherInstalled: statusSnap.watcherInstalled,
    thoughtTranslateMode: statusSnap.thoughtTranslateMode,
    thoughtTranslateDefaultOff: statusSnap.thoughtTranslateMode === "off",
    needsHostRelaunch: Boolean(
      statusSnap.bareAntigravityRunning ||
        (liveCheck && liveCheck.unreachable) ||
        (deferredRelaunchHost && deferredRelaunchHost.pid)
    ),
  };

  return {
    ok: true,
    targetDir,
    cleanedLegacyPluginDir,
    copiedFiles,
    missingOptional,
    preservedConfig: cfgState.preservedConfig,
    restoredFromBackup: cfgState.restoredFromBackup,
    registrySynced,
    watcherSynced,
    shortcuts,
    launcher,
    deferredRelaunchHost,
    sidebarStudio,
    selfCheck,
    daemon: daemonInfo,
    live: liveCheck,
  };
}

module.exports = {
  ROOT_FILES_TO_SYNC,
  DIRS_TO_SYNC,
  installPlugin,
};
