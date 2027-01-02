"use strict";

/**
 * Obsidian Prism 原生自启动插件一键同步安装器 (tools/install-plugin.cjs — 薄 CLI & CJS 外观入口)
 *
 * 模块拆解至 src/platform/install-plugin/*.cjs：
 * - fs-and-paths.cjs     : 结构化诊断日志、安全路径/红线守卫、排他原子写盘、宿主插件注册表与事务目录同步
 * - macos-launcher.cjs   : macOS 无损包装启动器 Antigravity Prism.app 生成与移除
 * - linux-launcher.cjs   : Linux XDG .desktop 无损启动器与零依赖 PNG 图标编码器
 * - daemon-and-status.cjs: 守护进程优雅停机、实时 CDP 附着验收、独立 Watcher 状态与安装自检
 * - install-flow.cjs     : installPlugin 生命周期编排、旧目录迁移、配置保真与守护自启
 * - uninstall-flow.cjs   : uninstallPlugin 生命周期、实时 CDP 卸载与 SSOT 数据清扫
 */

const { PLUGIN_VERSION } = require("../cdp.js");
const fsAndPaths = require("../src/platform/install-plugin/fs-and-paths.cjs");
const macosLauncher = require("../src/platform/install-plugin/macos-launcher.cjs");
const linuxLauncher = require("../src/platform/install-plugin/linux-launcher.cjs");
const daemonAndStatus = require("../src/platform/install-plugin/daemon-and-status.cjs");
const installFlow = require("../src/platform/install-plugin/install-flow.cjs");
const uninstallFlow = require("../src/platform/install-plugin/uninstall-flow.cjs");

const DIRS_TO_SYNC = ["assets", "src", "vendor", "sidecars"];

function getFallbackPluginVersion() {
  return PLUGIN_VERSION || "1.1.7-beta.6";
}
fsAndPaths.setDefaultPluginVersionFallback(getFallbackPluginVersion);

function parseCliArgs(argv) {
  const args = argv.slice(2);
  let action = "install";
  let targetDir = null;
  let noDaemon = false;
  let noCdp = false;
  let cdpPort = null;
  let deferRelaunchPrompt = true;
  let noShortcuts = false;
  let purgeData = false;
  let createLauncher = undefined;
  let launcherDir = null;
  let targetExe = null;
  let lang = null;
  const unknownArgs = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--help" || a === "-h") {
      action = "help";
      break;
    } else if (a === "--install") action = "install";
    else if (a === "--uninstall") action = "uninstall";
    else if (a === "--status") action = "status";
    else if (a === "--no-daemon") noDaemon = true;
    else if (a === "--no-cdp") noCdp = true;
    else if (a === "--defer-relaunch-prompt" || a === "--no-relaunch-prompt") deferRelaunchPrompt = true;
    else if (a === "--prompt-relaunch") deferRelaunchPrompt = false;
    else if (a === "--no-shortcuts") noShortcuts = true;
    else if (a === "--purge-data") purgeData = true;
    else if (a === "--create-launcher") createLauncher = true;
    else if (a === "--no-launcher") createLauncher = false;
    else if (a === "--launcher-dir" && args[i + 1]) launcherDir = args[++i];
    else if (a === "--target-exe" && args[i + 1]) targetExe = args[++i];
    else if (a === "--target" && args[i + 1]) targetDir = args[++i];
    else if (a === "--lang" && args[i + 1]) lang = args[++i];
    else if (a.startsWith("--lang=") && a.length > 7) lang = a.slice(7);
    else if (a === "--cdp-port" && args[i + 1]) cdpPort = parseInt(args[++i], 10);
    else unknownArgs.push(a);
  }
  if (action !== "help" && unknownArgs.length > 0) action = "unknown";
  return {
    action,
    unknownArgs,
    targetDir,
    noDaemon,
    noCdp,
    cdpPort,
    deferRelaunchPrompt,
    noShortcuts,
    purgeData,
    createLauncher,
    launcherDir,
    targetExe,
    lang,
  };
}

const CLI_USAGE =
  "Usage: node tools/install-plugin.cjs [--install | --uninstall | --status | --help]\n" +
  "Options: --target <dir> --no-daemon --no-cdp --cdp-port <port> --no-shortcuts --purge-data --create-launcher|--no-launcher --lang <code>";

if (require.main === module) {
  const cli = parseCliArgs(process.argv);
  if (cli.action === "help") {
    console.log(CLI_USAGE);
    process.exit(0);
  }
  if (cli.action === "unknown") {
    console.error(`Unknown or incomplete argument(s): ${cli.unknownArgs.join(" ")}\n${CLI_USAGE}`);
    process.exit(1);
  }
  (async () => {
    if (cli.action === "status") {
      console.log(JSON.stringify(daemonAndStatus.getPluginInstallStatus({ targetDir: cli.targetDir }), null, 2));
      return;
    }
    if (cli.action === "uninstall") {
      const res = await uninstallFlow.uninstallPlugin({
        targetDir: cli.targetDir,
        noCdp: cli.noCdp,
        cdpPort: cli.cdpPort,
        syncShortcuts: cli.noShortcuts ? false : undefined,
        purgeData: cli.purgeData,
        removeLauncher: cli.createLauncher === false ? false : undefined,
        launcherDir: cli.launcherDir,
      });
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    const res = await installFlow.installPlugin({
      targetDir: cli.targetDir,
      startDaemon: !cli.noDaemon,
      cdpPort: cli.cdpPort,
      deferRelaunchPrompt: cli.deferRelaunchPrompt,
      syncShortcuts: cli.noShortcuts ? false : undefined,
      createLauncher: cli.createLauncher,
      launcherDir: cli.launcherDir,
      targetExe: cli.targetExe,
    });
    console.log(JSON.stringify(res, null, 2));
    console.error(daemonAndStatus.formatInstallSelfCheckSummary(res, { autoLocale: true, lang: cli.lang || undefined }));
  })().catch((err) => {
    console.error("[Obsidian Prism InstallPlugin] Error:", err);
    process.exit(1);
  });
}

module.exports = {
  DIRS_TO_SYNC,
  DAEMON_STOP_POLL_MS: daemonAndStatus.DAEMON_STOP_POLL_MS,
  DAEMON_STOP_GRACEFUL_TIMEOUT_MS: daemonAndStatus.DAEMON_STOP_GRACEFUL_TIMEOUT_MS,
  DAEMON_STOP_SIGKILL_WAIT_MS: daemonAndStatus.DAEMON_STOP_SIGKILL_WAIT_MS,
  MACOS_LAUNCHER_APP_NAME: macosLauncher.MACOS_LAUNCHER_APP_NAME,
  MACOS_LAUNCHER_BUNDLE_ID: macosLauncher.MACOS_LAUNCHER_BUNDLE_ID,
  MACOS_LAUNCHER_MARKER_REL: macosLauncher.MACOS_LAUNCHER_MARKER_REL,
  LINUX_LAUNCHER_DESKTOP_NAME: linuxLauncher.LINUX_LAUNCHER_DESKTOP_NAME,
  LINUX_LAUNCHER_ICON_NAME: linuxLauncher.LINUX_LAUNCHER_ICON_NAME,
  pathsEqual: fsAndPaths.pathsEqual,
  renderPrismIconPng: linuxLauncher.renderPrismIconPng,
  getDefaultPluginTargetDir: fsAndPaths.getDefaultPluginTargetDir,
  getLegacyTempPluginDir: fsAndPaths.getLegacyTempPluginDir,
  resolveHostGeminiConfigDir: fsAndPaths.resolveHostGeminiConfigDir,
  resolveTelemetryDir: fsAndPaths.resolveTelemetryDir,
  resolveAddonsDir: fsAndPaths.resolveAddonsDir,
  isProtectedUserDataPath: fsAndPaths.isProtectedUserDataPath,
  syncHostPluginRegistry: fsAndPaths.syncHostPluginRegistry,
  clearReadOnlyIfRegularFile: fsAndPaths.clearReadOnlyIfRegularFile,
  atomicWriteFileSync: fsAndPaths.atomicWriteFileSync,
  copyDirRecursiveSync: fsAndPaths.copyDirRecursiveSync,
  getInstallerDiagnostics: fsAndPaths.getInstallerDiagnostics,
  getDefaultMacosLauncherDir: macosLauncher.getDefaultMacosLauncherDir,
  getMacosLauncherAppPath: macosLauncher.getMacosLauncherAppPath,
  normalizeMacosAntigravityAppPath: macosLauncher.normalizeMacosAntigravityAppPath,
  generateMacosLauncherInfoPlist: macosLauncher.generateMacosLauncherInfoPlist,
  generateMacosLauncherScript: macosLauncher.generateMacosLauncherScript,
  isManagedMacosLauncherBundle: macosLauncher.isManagedMacosLauncherBundle,
  createMacosLosslessLauncher: macosLauncher.createMacosLosslessLauncher,
  removeMacosLosslessLauncher: macosLauncher.removeMacosLosslessLauncher,
  getDefaultLinuxLauncherDir: linuxLauncher.getDefaultLinuxLauncherDir,
  getLinuxLauncherDesktopPath: linuxLauncher.getLinuxLauncherDesktopPath,
  getLinuxLauncherIconPath: linuxLauncher.getLinuxLauncherIconPath,
  formatDesktopExecArg: linuxLauncher.formatDesktopExecArg,
  resolveLinuxLauncherTargetExe: linuxLauncher.resolveLinuxLauncherTargetExe,
  generateLinuxLauncherDesktop: linuxLauncher.generateLinuxLauncherDesktop,
  isManagedLinuxLauncherDesktop: linuxLauncher.isManagedLinuxLauncherDesktop,
  createLinuxLosslessLauncher: linuxLauncher.createLinuxLosslessLauncher,
  removeLinuxLosslessLauncher: linuxLauncher.removeLinuxLosslessLauncher,
  installPlugin: installFlow.installPlugin,
  uninstallPlugin: uninstallFlow.uninstallPlugin,
  verifyLiveWindowAttach: daemonAndStatus.verifyLiveWindowAttach,
  getPluginInstallStatus: daemonAndStatus.getPluginInstallStatus,
  syncStandaloneWatcherExe: daemonAndStatus.syncStandaloneWatcherExe,
  isStandaloneWatcherInstalled: daemonAndStatus.isStandaloneWatcherInstalled,
  detectBareAntigravityRunningSync: daemonAndStatus.detectBareAntigravityRunningSync,
  formatInstallSelfCheckSummary: daemonAndStatus.formatInstallSelfCheckSummary,
  terminatePidAndWait: daemonAndStatus.terminatePidAndWait,
  stopExistingDaemonInDir: daemonAndStatus.stopExistingDaemonInDir,
  parseCliArgs,
};
