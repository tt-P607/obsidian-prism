"use strict";

// Obsidian Prism — Daemon process shutdown, live CDP window attach verification, watcher & install status probes

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const processProbe = require("../process-probe.cjs");
const {
  ROOT_DIR,
  assertNotSymbolicLink,
  clearReadOnlyIfRegularFile,
  diagSwallow,
  getDefaultPluginTargetDir,
  isAutomatedTestRuntime,
  isProtectedUserDataPath,
  isTransientFsError,
  safeUnlinkNoSymlink,
} = require("./fs-and-paths.cjs");

const {
  readPidFromLockFile,
  isExpectedDaemonProcess,
  detectRunningAntigravityHostSync,
} = require(path.join(ROOT_DIR, "cdp.js"));
const { syncStandaloneWatcherExe: syncWatcherExeCore } = require(path.join(ROOT_DIR, "src", "platform", "watcher-exe-sync.cjs"));
const { formatInstallSelfCheckSummaryLocalized } = require(path.join(ROOT_DIR, "src", "utils", "install-summary-i18n.cjs"));

const DAEMON_STOP_POLL_MS = 30;
const DAEMON_STOP_GRACEFUL_TIMEOUT_MS = 800;
const DAEMON_STOP_SIGKILL_WAIT_MS = 200;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// 发送 SIGTERM 后轮询等待守护彻底退出（超时则升级 SIGKILL 再短等），防止退出中临终 flush 复活已清理的缓存文件
async function terminatePidAndWait(pid, opts = {}) {
  const num = Number(pid);
  if (!Number.isInteger(num) || num <= 0 || num === process.pid) {
    return { signaled: false, exited: false, escalated: false };
  }
  const killFn = typeof opts.kill === "function" ? opts.kill : (p, sig) => process.kill(p, sig);
  const aliveFn = typeof opts.isPidAlive === "function" ? opts.isPidAlive : (p) => processProbe.isPidAlive(p);
  const pollMs = Math.max(5, Number(opts.pollIntervalMs) || DAEMON_STOP_POLL_MS);
  const gracefulTimeoutMs = Math.max(
    0,
    opts.gracefulTimeoutMs !== undefined ? Number(opts.gracefulTimeoutMs) : DAEMON_STOP_GRACEFUL_TIMEOUT_MS
  );
  const killWaitMs = Math.max(
    0,
    opts.killWaitMs !== undefined ? Number(opts.killWaitMs) : DAEMON_STOP_SIGKILL_WAIT_MS
  );

  try {
    killFn(num, "SIGTERM");
  } catch (err) {
    if (err && err.code === "ESRCH") {
      return { signaled: false, exited: true, escalated: false };
    }
    throw err;
  }

  const gracefulDeadline = Date.now() + gracefulTimeoutMs;
  while (aliveFn(num)) {
    if (Date.now() >= gracefulDeadline) break;
    const remaining = gracefulDeadline - Date.now();
    await sleep(Math.min(pollMs, Math.max(1, remaining)));
  }

  if (!aliveFn(num)) {
    return { signaled: true, exited: true, escalated: false };
  }

  let escalated = false;
  try {
    killFn(num, "SIGKILL");
    escalated = true;
  } catch (err) {
    if (err && err.code === "ESRCH") {
      return { signaled: true, exited: true, escalated: false };
    }
    diagSwallow("daemon-stop-sigkill", err, { pid: num });
  }

  const killDeadline = Date.now() + killWaitMs;
  while (aliveFn(num)) {
    if (Date.now() >= killDeadline) break;
    const remaining = killDeadline - Date.now();
    await sleep(Math.min(pollMs, Math.max(1, remaining)));
  }

  return { signaled: true, exited: !aliveFn(num), escalated };
}

async function stopExistingDaemonInDir(targetDir, opts = {}) {
  if (!targetDir || !fs.existsSync(targetDir)) return null;
  const pidFile = path.join(targetDir, ".daemon.pid");
  if (!fs.existsSync(pidFile)) return null;
  let killedPid = null;
  const aliveFn = typeof opts.isPidAlive === "function" ? opts.isPidAlive : (p) => processProbe.isPidAlive(p);
  const checkExpected =
    typeof opts.isExpectedDaemonProcess === "function"
      ? opts.isExpectedDaemonProcess
      : (p) => isExpectedDaemonProcess(p, pidFile);
  try {
    const pid = readPidFromLockFile(pidFile);
    if (pid && aliveFn(pid) && checkExpected(pid)) {
      try {
        const res = await terminatePidAndWait(pid, opts);
        if (res.signaled) {
          killedPid = pid;
        }
      } catch (err) {
        diagSwallow("daemon-stop-terminate", err, { pid, targetDir });
      }
    }
  } catch (err) {
    diagSwallow("daemon-stop-read-pid", err, { pidFile });
  }
  try {
    clearReadOnlyIfRegularFile(pidFile, ".daemon.pid");
    fs.unlinkSync(pidFile);
  } catch (err) {
    diagSwallow("daemon-stop-unlink-pid", err, { pidFile });
  }
  return killedPid;
}

async function verifyLiveWindowAttach(targetCdp, portOverride = null) {
  const port = portOverride || targetCdp.readPort();
  if (!port) return { cdpPort: null, attachedPages: [] };
  let active;
  try {
    active = await targetCdp.listPages(port);
  } catch (err) {
    diagSwallow("verify-live-list-pages", err, { port });
    return { cdpPort: port, attachedPages: [], unreachable: true };
  }
  const attachedPages = [];
  for (const page of active) {
    let session = null;
    try {
      session = await targetCdp.CdpSession.connect(page.webSocketDebuggerUrl, 2500);
      const state = await session.evaluate(
        `(() => ({
        hasPrism: Boolean(window.__agPrism),
        hasRepoBridge: Boolean(window.__agPrismRepoBridge),
        hasSidebarBridge: Boolean(window.__agPrismSidebarBridge),
        version: document.documentElement?.getAttribute('data-ag-prism') || null,
        hasStyle: Boolean(document.getElementById('ag-prism-css')),
      }))()`,
        false,
        2000
      );
      if (state && state.hasPrism && state.hasStyle) {
        const rawTitle = page.title || page.url || "";
        const safeTitle =
          typeof targetCdp.redactSensitiveUrl === "function"
            ? targetCdp.redactSensitiveUrl(rawTitle)
            : String(rawTitle).replace(/([?&](?:token|auth|signature|key|secret)=)[^&\s#"']+/gi, "$1<REDACTED>");
        attachedPages.push({
          id: page.id,
          title: safeTitle,
          version: state.version,
          hasRepoBridge: state.hasRepoBridge,
          hasSidebarBridge: state.hasSidebarBridge,
        });
      }
    } catch (err) {
      diagSwallow("verify-live-page-eval", err, { pageId: page && page.id });
    } finally {
      if (session) session.close();
    }
  }
  return { cdpPort: port, attachedPages };
}

function syncStandaloneWatcherExe(opts = {}) {
  return syncWatcherExeCore(opts, { assertNotSymbolicLink, isProtectedUserDataPath, safeUnlinkNoSymlink, isTransientFsError });
}

function isStandaloneWatcherInstalled(opts = {}) {
  const plat = opts.platformOverride || process.platform;
  const customDir = typeof opts.watcherDir === "string" && opts.watcherDir.trim() ? path.resolve(opts.watcherDir.trim()) : null;
  if (plat === "win32") {
    const base =
      customDir ||
      path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "obsidian-prism");
    return fs.existsSync(path.join(base, "obsidian-prism-watcher.exe"));
  }
  if (plat === "darwin") {
    const base =
      customDir ||
      path.join(os.homedir(), "Library", "Application Support", "obsidian-prism");
    return fs.existsSync(path.join(base, "obsidian-prism-watcher"));
  }
  if (plat === "linux") {
    const home = opts.homeDir ? path.resolve(opts.homeDir) : os.homedir();
    const env = opts.env || process.env;
    const hasCustomHome = Boolean(opts.homeDir && path.resolve(opts.homeDir) !== path.resolve(os.homedir()));
    const xdgData =
      !hasCustomHome && env && typeof env.XDG_DATA_HOME === "string" && env.XDG_DATA_HOME.trim()
        ? path.resolve(env.XDG_DATA_HOME.trim())
        : path.join(home, ".local", "share");
    const xdgConfig =
      !hasCustomHome && env && typeof env.XDG_CONFIG_HOME === "string" && env.XDG_CONFIG_HOME.trim()
        ? path.resolve(env.XDG_CONFIG_HOME.trim())
        : path.join(home, ".config");
    const base = customDir || path.join(xdgData, "obsidian-prism");
    if (fs.existsSync(path.join(base, "obsidian-prism-watcher"))) return true;
    if (!customDir && fs.existsSync(path.join(xdgConfig, "systemd", "user", "obsidian-prism.service"))) return true;
    return false;
  }
  return false;
}

function detectBareAntigravityRunningSync(opts = {}) {
  if (opts.bareAntigravityRunning !== undefined) {
    return Boolean(opts.bareAntigravityRunning);
  }
  const allowProbe =
    typeof opts.hostProbe === "function" ||
    opts.probeHost === true ||
    !isAutomatedTestRuntime();
  if (!allowProbe) return false;
  try {
    const runningHost = detectRunningAntigravityHostSync({ probeProcesses: opts.hostProbe });
    return Boolean(runningHost && runningHost.pid && !runningHost.hasDebugPortSwitch);
  } catch (err) {
    diagSwallow("detect-bare-antigravity-host", err);
    return false;
  }
}

function readThoughtTranslateMode(targetDir) {
  try {
    const cfgPath = path.join(targetDir, "config.json");
    if (!fs.existsSync(cfgPath)) return "off";
    const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8").replace(/^\uFEFF/, ""));
    const raw = typeof parsed?.thoughtTranslate === "string" ? parsed.thoughtTranslate.trim().toLowerCase() : "";
    return raw || "off";
  } catch (err) {
    diagSwallow("read-thought-translate-mode", err, { targetDir });
    return "off";
  }
}

function getPluginInstallStatus(opts = {}) {
  const targetDir = path.resolve(opts.targetDir || getDefaultPluginTargetDir());
  const pluginJsonPath = path.join(targetDir, "plugin.json");
  const sidecarJsonPath = path.join(targetDir, "sidecars", "daemon", "sidecar.json");
  const logoPath = path.join(targetDir, "assets", "logo.svg");
  const sidebarServicePath = path.join(targetDir, "vendor", "sidebar-studio", "sidebar-service.mjs");
  const sidebarClientPath = path.join(targetDir, "vendor", "sidebar-studio", "sidebar-client.js");
  const thoughtServicePath = path.join(targetDir, "vendor", "thought-translator", "translator-service.mjs");
  const wallpaperServicePath = path.join(targetDir, "vendor", "wallpaper", "wallpaper-service.mjs");
  const pidFile = path.join(targetDir, ".daemon.pid");

  let daemonPid = null;
  let daemonAlive = false;
  if (fs.existsSync(pidFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(pidFile, "utf8"));
      daemonPid = parsed?.pid || null;
      daemonAlive = Boolean(daemonPid && processProbe.isPidAlive(daemonPid));
    } catch (err) {
      diagSwallow("status-read-daemon-pid", err, { pidFile });
    }
  }

  const hasThoughtTranslator = fs.existsSync(thoughtServicePath);
  const hasWallpaperChannel = fs.existsSync(wallpaperServicePath);
  const bareAntigravityRunning = detectBareAntigravityRunningSync(opts);
  const watcherInstalled = isStandaloneWatcherInstalled(opts);
  const thoughtTranslateMode = readThoughtTranslateMode(targetDir);

  return {
    installed: fs.existsSync(pluginJsonPath) && fs.existsSync(sidecarJsonPath),
    targetDir,
    hasLogo: fs.existsSync(logoPath),
    hasSidecar: fs.existsSync(sidecarJsonPath),
    hasSidebarService: fs.existsSync(sidebarServicePath),
    hasSidebarClient: fs.existsSync(sidebarClientPath),
    hasThoughtTranslator,
    hasWallpaperChannel,
    bareAntigravityRunning,
    watcherInstalled,
    thoughtTranslateMode,
    daemonPid,
    daemonAlive,
  };
}

function formatInstallSelfCheckSummary(res, opts = {}) {
  return formatInstallSelfCheckSummaryLocalized(res, {
    ...opts,
    defaultTargetDir: getDefaultPluginTargetDir(),
  });
}

module.exports = {
  DAEMON_STOP_POLL_MS,
  DAEMON_STOP_GRACEFUL_TIMEOUT_MS,
  DAEMON_STOP_SIGKILL_WAIT_MS,
  sleep,
  terminatePidAndWait,
  stopExistingDaemonInDir,
  verifyLiveWindowAttach,
  syncStandaloneWatcherExe,
  isStandaloneWatcherInstalled,
  detectBareAntigravityRunningSync,
  readThoughtTranslateMode,
  getPluginInstallStatus,
  formatInstallSelfCheckSummary,
};
