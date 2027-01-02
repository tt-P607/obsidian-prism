"use strict";

// Obsidian Prism — macOS lossless Antigravity Prism.app wrapper launcher management

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  ROOT_DIR,
  assertNoSymbolicLinkInChain,
  assertNotSymbolicLink,
  atomicWriteFileSync,
  diagSwallow,
  resolveDefaultPluginVersion,
} = require("./fs-and-paths.cjs");

const MACOS_LAUNCHER_APP_NAME = "Antigravity Prism.app";
const MACOS_LAUNCHER_BUNDLE_ID = "io.github.rmvdesi.obsidian-prism.launcher";
const MACOS_LAUNCHER_MARKER_REL = path.join("Contents", "Resources", ".obsidian-prism-launcher");

function escapeXmlText(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function shellSingleQuote(str) {
  return "'" + String(str || "").replace(/'/g, "'\\''") + "'";
}

function getDefaultMacosLauncherDir(opts = {}) {
  if (typeof opts.launcherDir === "string" && opts.launcherDir.trim()) {
    return path.resolve(opts.launcherDir.trim());
  }
  if (typeof process.env.AG_PRISM_LAUNCHER_DIR === "string" && process.env.AG_PRISM_LAUNCHER_DIR.trim()) {
    return path.resolve(process.env.AG_PRISM_LAUNCHER_DIR.trim());
  }
  return path.join(os.homedir(), "Applications");
}

function getMacosLauncherAppPath(opts = {}) {
  return path.join(getDefaultMacosLauncherDir(opts), MACOS_LAUNCHER_APP_NAME);
}

function normalizeMacosAntigravityAppPath(rawPath) {
  const fallback = "/Applications/Antigravity.app";
  const trimmed = String(rawPath || "").trim().replace(/^["']+|["']+$/g, "");
  if (!trimmed) return fallback;
  const posixClean = trimmed.replace(/\\/g, "/").replace(/\/+$/, "");
  const lower = posixClean.toLowerCase();
  const contentsIdx = lower.indexOf(".app/contents/");
  let normalized = posixClean;
  if (contentsIdx !== -1) {
    normalized = posixClean.slice(0, contentsIdx + 4);
  } else {
    const slashIdx = lower.indexOf(".app/");
    if (slashIdx !== -1) {
      normalized = posixClean.slice(0, slashIdx + 4);
    }
  }
  return normalized.toLowerCase().endsWith(".app") ? normalized : fallback;
}

function generateMacosLauncherInfoPlist(version = resolveDefaultPluginVersion()) {
  const fallbackVer = resolveDefaultPluginVersion();
  const resolvedVer = version || fallbackVer;
  const safeShort = escapeXmlText(resolvedVer);
  const numericMatch = String(resolvedVer).match(/^\d+(?:\.\d+){0,2}/);
  const safeBundleVer = escapeXmlText(numericMatch ? numericMatch[0] : "1.0.8");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleDisplayName</key>
  <string>Antigravity Prism</string>
  <key>CFBundleExecutable</key>
  <string>launch</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>${escapeXmlText(MACOS_LAUNCHER_BUNDLE_ID)}</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>Antigravity Prism</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${safeShort}</string>
  <key>CFBundleSignature</key>
  <string>????</string>
  <key>CFBundleVersion</key>
  <string>${safeBundleVer}</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>LSUIElement</key>
  <false/>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;
}

function generateMacosLauncherScript(targetApp = "/Applications/Antigravity.app") {
  const normalizedTarget = normalizeMacosAntigravityAppPath(targetApp);
  const quotedTarget = shellSingleQuote(normalizedTarget);
  return [
    "#!/bin/sh",
    "set -eu",
    "",
    "# Obsidian Prism lossless wrapper launcher (never modifies Antigravity.app)",
    `PREFERRED_APP=${quotedTarget}`,
    "",
    "resolve_target_app() {",
    '  if [ -n "$PREFERRED_APP" ] && [ -d "$PREFERRED_APP" ]; then',
    "    printf '%s\\n' \"$PREFERRED_APP\"",
    "    return 0",
    "  fi",
    '  if [ -d "/Applications/Antigravity.app" ]; then',
    "    printf '%s\\n' \"/Applications/Antigravity.app\"",
    "    return 0",
    "  fi",
    '  if [ -d "$HOME/Applications/Antigravity.app" ]; then',
    "    printf '%s\\n' \"$HOME/Applications/Antigravity.app\"",
    "    return 0",
    "  fi",
    "  return 1",
    "}",
    "",
    'TARGET_APP="$(resolve_target_app || true)"',
    'if [ -z "$TARGET_APP" ]; then',
    '  LOCALE_HINT="${AG_PRISM_LANG:-${LC_ALL:-${LANG:-}}}"',
    '  if [ -z "$LOCALE_HINT" ]; then',
    "    LOCALE_HINT=\"$(/usr/bin/defaults read -g AppleLanguages 2>/dev/null | /usr/bin/head -n 3 | /usr/bin/tr '\\n' ' ' || true)\"",
    "  fi",
    '  case "$LOCALE_HINT" in',
    "    *zh*|*ZH*|*cn*|*CN*)",
    "      NOT_FOUND_MSG=\"$(printf '未在 /Applications 或 ~/Applications 中找到 Antigravity.app。')\"",
    "      ;;",
    "    *)",
    "      NOT_FOUND_MSG=\"$(printf 'Antigravity.app was not found in /Applications or ~/Applications.')\"",
    "      ;;",
    "  esac",
    '  /usr/bin/osascript - "$NOT_FOUND_MSG" <<\'APPLESCRIPT\' >/dev/null 2>&1 || true',
    "on run argv",
    '  display dialog (item 1 of argv) with title "Antigravity Prism" buttons {"OK"} default button "OK"',
    "end run",
    "APPLESCRIPT",
    "  exit 1",
    "fi",
    "",
    "unset ELECTRON_RUN_AS_NODE",
    "",
    "detect_host_state() {",
    '  /bin/ps -ax -o pid=,command= | /usr/bin/awk -v app="$TARGET_APP" \'',
    "    BEGIN {",
    "      app_low = tolower(app)",
    '      main_pfx = app_low "/contents/macos/antigravity"',
    "      cdp_pid = 0",
    "      bare_pid = 0",
    "    }",
    "    {",
    "      pid = $1",
    "      cmd = $0",
    '      sub(/^[[:space:]]*[0-9]+[[:space:]]+/, "", cmd)',
    "      low = tolower(cmd)",
    '      if (index(low, "--type=") > 0 || index(low, "sidecar_sdk") > 0 || index(low, "boot.mjs") > 0 || index(low, "main.mjs") > 0 || index(low, "watch.js") > 0) next',
    "      pos = index(low, main_pfx)",
    "      if (pos == 0) next",
    "      after = substr(low, pos + length(main_pfx), 1)",
    '      if (after != "" && after != " " && after != "\\t" && after != "\\"") next',
    '      if (index(low, "--remote-debugging-port") > 0) {',
    "        if (cdp_pid == 0) cdp_pid = pid",
    "      } else {",
    "        if (bare_pid == 0) bare_pid = pid",
    "      }",
    "    }",
    "    END {",
    '      if (cdp_pid > 0) printf "cdp %s\\n", cdp_pid',
    '      else if (bare_pid > 0) printf "bare %s\\n", bare_pid',
    '      else printf "none 0\\n"',
    "    }",
    "  '",
    "}",
    "",
    "list_family_pids() {",
    '  /bin/ps -ax -o pid=,command= | /usr/bin/awk -v app="$TARGET_APP" \'',
    "    BEGIN {",
    "      app_low = tolower(app)",
    '      macos_pfx = app_low "/contents/macos/"',
    '      fw_pfx = app_low "/contents/frameworks/"',
    "    }",
    "    {",
    "      pid = $1",
    "      cmd = $0",
    '      sub(/^[[:space:]]*[0-9]+[[:space:]]+/, "", cmd)',
    "      low = tolower(cmd)",
    '      if (index(low, "sidecars/daemon/boot.mjs") > 0 || index(low, "/daemon/boot.mjs") > 0 || index(low, "sidecars/daemon/main.mjs") > 0 || index(low, "/daemon/main.mjs") > 0 || index(low, "sidecar_sdk") > 0 || index(low, "obsidian-prism") > 0 || index(low, "antigravity-prism") > 0 || index(low, "agy-claude-style") > 0 || index(low, "/watch.js") > 0) next',
    "      if (index(low, macos_pfx) > 0 || index(low, fw_pfx) > 0) print pid",
    "    }",
    "  '",
    "}",
    "",
    "is_singleton_lock_held() {",
    '  LOCK_PATH="$HOME/Library/Application Support/Antigravity/SingletonLock"',
    '  if [ -L "$LOCK_PATH" ]; then',
    '    LINK_DEST="$(/usr/bin/readlink "$LOCK_PATH" 2>/dev/null || true)"',
    '    LOCK_PID="${LINK_DEST##*-}"',
    '    case "$LOCK_PID" in',
    "      ''|*[!0-9]*) return 0 ;;",
    '      *) /bin/kill -0 "$LOCK_PID" 2>/dev/null && return 0 || return 1 ;;',
    "    esac",
    "  fi",
    '  [ -e "$LOCK_PATH" ]',
    "}",
    "",
    "STATE_LINE=\"$(detect_host_state || printf 'none 0')\"",
    'HOST_STATE="${STATE_LINE%% *}"',
    'HOST_PID="${STATE_LINE#* }"',
    "",
    'if [ "$HOST_STATE" = "cdp" ]; then',
    '  exec /usr/bin/open -a "$TARGET_APP"',
    "fi",
    "",
    'if [ "$HOST_STATE" = "bare" ]; then',
    '  LOCALE_HINT="${AG_PRISM_LANG:-${LC_ALL:-${LANG:-}}}"',
    '  if [ -z "$LOCALE_HINT" ]; then',
    "    LOCALE_HINT=\"$(/usr/bin/defaults read -g AppleLanguages 2>/dev/null | /usr/bin/head -n 3 | /usr/bin/tr '\\n' ' ' || true)\"",
    "  fi",
    '  case "$LOCALE_HINT" in',
    "    *zh*|*ZH*|*cn*|*CN*)",
    '      PROMPT_BTN="立即重启并开启"',
    '      KEEP_BTN="保持现状"',
    '      PROMPT_TITLE="Antigravity Prism"',
    "      PROMPT_MSG=\"$(printf '检测到 Antigravity 当前正在运行，但未开启光学桥接端口（--remote-debugging-port=0）。\\n\\n是否温和重启 Antigravity 以激活 Obsidian Prism？')\"",
    "      ;;",
    "    *)",
    '      PROMPT_BTN="Relaunch with Prism"',
    '      KEEP_BTN="Keep Running"',
    '      PROMPT_TITLE="Antigravity Prism"',
    "      PROMPT_MSG=\"$(printf 'Antigravity is currently running without --remote-debugging-port=0.\\n\\nGracefully relaunch Antigravity now to enable Obsidian Prism?')\"",
    "      ;;",
    "  esac",
    '  USER_CHOICE="$(/usr/bin/osascript - "$PROMPT_MSG" "$PROMPT_TITLE" "$KEEP_BTN" "$PROMPT_BTN" <<\'APPLESCRIPT\' 2>/dev/null || true',
    "on run argv",
    "  set msgText to item 1 of argv",
    "  set titleText to item 2 of argv",
    "  set keepBtn to item 3 of argv",
    "  set relaunchBtn to item 4 of argv",
    "  set res to display dialog msgText with title titleText buttons {keepBtn, relaunchBtn} default button relaunchBtn",
    "  return button returned of res",
    "end run",
    "APPLESCRIPT",
    ')"',
    '  if [ "$USER_CHOICE" != "$PROMPT_BTN" ]; then',
    '    exec /usr/bin/open -a "$TARGET_APP"',
    "  fi",
    "",
    '  APP_BASE="$(/usr/bin/basename "$TARGET_APP")"',
    '  if [ "$TARGET_APP" = "/Applications/Antigravity.app" ] || [ "$APP_BASE" = "Antigravity.app" ]; then',
    '    /usr/bin/osascript -e \'tell application "Antigravity" to quit\' >/dev/null 2>&1 || /bin/kill -TERM "$HOST_PID" 2>/dev/null || true',
    "  else",
    '    /usr/bin/osascript - "$TARGET_APP" <<\'APPLESCRIPT\' >/dev/null 2>&1 || /bin/kill -TERM "$HOST_PID" 2>/dev/null || true',
    "on run argv",
    "  tell application (POSIX file (item 1 of argv) as text) to quit",
    "end run",
    "APPLESCRIPT",
    "  fi",
    "",
    "  WAIT_COUNT=0",
    '  while [ "$WAIT_COUNT" -lt 80 ]; do',
    '    ALIVE_PIDS="$(list_family_pids || true)"',
    '    if [ -z "$ALIVE_PIDS" ] && ! is_singleton_lock_held; then',
    "      break",
    "    fi",
    "    /bin/sleep 0.12",
    "    WAIT_COUNT=$((WAIT_COUNT + 1))",
    "  done",
    "",
    '  ALIVE_PIDS="$(list_family_pids || true)"',
    '  if [ -n "$ALIVE_PIDS" ]; then',
    "    for P in $ALIVE_PIDS; do",
    '      /bin/kill -TERM "$P" 2>/dev/null || true',
    "    done",
    "    HARD_COUNT=0",
    '    while [ "$HARD_COUNT" -lt 40 ]; do',
    '      ALIVE_PIDS="$(list_family_pids || true)"',
    '      if [ -z "$ALIVE_PIDS" ] && ! is_singleton_lock_held; then',
    "        break",
    "      fi",
    "      /bin/sleep 0.1",
    "      HARD_COUNT=$((HARD_COUNT + 1))",
    "    done",
    "  fi",
    "  /bin/sleep 0.5",
    "fi",
    "",
    'exec /usr/bin/open -na "$TARGET_APP" --args --remote-debugging-port=0',
    "",
  ].join("\n");
}

function isManagedMacosLauncherBundle(appPath) {
  if (!appPath) return false;
  try {
    const appStat = fs.lstatSync(appPath);
    if (appStat.isSymbolicLink() || !appStat.isDirectory()) return false;
    const contentsDir = path.join(appPath, "Contents");
    const contentsStat = fs.lstatSync(contentsDir);
    if (contentsStat.isSymbolicLink() || !contentsStat.isDirectory()) return false;

    const resourcesDir = path.join(contentsDir, "Resources");
    try {
      const resStat = fs.lstatSync(resourcesDir);
      if (resStat.isSymbolicLink()) return false;
      const markerPath = path.join(appPath, MACOS_LAUNCHER_MARKER_REL);
      const markerStat = fs.lstatSync(markerPath);
      if (!markerStat.isSymbolicLink() && markerStat.isFile()) {
        const parsed = JSON.parse(fs.readFileSync(markerPath, "utf8").replace(/^\uFEFF/, ""));
        if (parsed && typeof parsed === "object" && parsed.managedBy === "obsidian-prism") {
          return true;
        }
      }
    } catch (err) {
      diagSwallow("macos-launcher-check-marker", err, { appPath });
    }

    const plistPath = path.join(contentsDir, "Info.plist");
    try {
      const plistStat = fs.lstatSync(plistPath);
      if (!plistStat.isSymbolicLink() && plistStat.isFile()) {
        const rawPlist = fs.readFileSync(plistPath, "utf8");
        if (
          /<key>\s*CFBundleIdentifier\s*<\/key>\s*<string>\s*io\.github\.rmvdesi\.obsidian-prism\.launcher\s*<\/string>/.test(
            rawPlist
          )
        ) {
          return true;
        }
      }
    } catch (err) {
      diagSwallow("macos-launcher-check-plist", err, { appPath });
    }
    return false;
  } catch (err) {
    diagSwallow("macos-launcher-check-bundle", err, { appPath });
    return false;
  }
}

function createMacosLosslessLauncher(opts = {}) {
  const plat = opts.platformOverride || process.platform;
  if (plat !== "darwin") {
    return { supported: false, created: false, appPath: null, skippedReason: "non-darwin" };
  }
  const launcherDir = getDefaultMacosLauncherDir(opts);
  const appPath = path.join(launcherDir, MACOS_LAUNCHER_APP_NAME);
  assertNoSymbolicLinkInChain(launcherDir, opts.stopRoot || null, "launcher parent directory");
  const existingAppStat = assertNotSymbolicLink(appPath, "launcher app bundle");
  const existedBefore = Boolean(existingAppStat);
  if (existingAppStat) {
    if (!existingAppStat.isDirectory() || !isManagedMacosLauncherBundle(appPath)) {
      throw new Error(`Refusing to overwrite unmanaged app bundle: ${appPath}`);
    }
  }

  fs.mkdirSync(launcherDir, { recursive: true });
  assertNoSymbolicLinkInChain(launcherDir, opts.stopRoot || null, "launcher parent directory");

  const contentsDir = path.join(appPath, "Contents");
  const macosDir = path.join(contentsDir, "MacOS");
  const resourcesDir = path.join(contentsDir, "Resources");
  for (const dir of [appPath, contentsDir, macosDir, resourcesDir]) {
    assertNotSymbolicLink(dir, "launcher directory");
    fs.mkdirSync(dir, { recursive: true });
    assertNotSymbolicLink(dir, "launcher directory");
  }

  let version = opts.version || "";
  if (!version) {
    version = resolveDefaultPluginVersion(opts.sourceDir || ROOT_DIR);
  }
  const targetApp = normalizeMacosAntigravityAppPath(opts.targetApp || "/Applications/Antigravity.app");
  const plistPath = path.join(contentsDir, "Info.plist");
  const pkgInfoPath = path.join(contentsDir, "PkgInfo");
  const markerPath = path.join(appPath, MACOS_LAUNCHER_MARKER_REL);
  const launchScriptPath = path.join(macosDir, "launch");

  const markerObj = {
    managedBy: "obsidian-prism",
    bundleIdentifier: MACOS_LAUNCHER_BUNDLE_ID,
    version,
    targetApp,
    createdAt: new Date().toISOString(),
  };

  atomicWriteFileSync(plistPath, generateMacosLauncherInfoPlist(version), { encoding: "utf8", mode: 0o644 });
  atomicWriteFileSync(pkgInfoPath, "APPL????", { encoding: "utf8", mode: 0o644 });
  atomicWriteFileSync(markerPath, JSON.stringify(markerObj, null, 2) + "\n", { encoding: "utf8", mode: 0o644 });
  atomicWriteFileSync(launchScriptPath, generateMacosLauncherScript(targetApp), { encoding: "utf8", mode: 0o755 });

  const iconCandidates = [
    opts.iconPath || null,
    path.join(opts.sourceDir || ROOT_DIR, "Obsidian Prism.app", "Contents", "Resources", "AppIcon.icns"),
  ].filter(Boolean);
  let iconCopied = false;
  for (const iconSrc of iconCandidates) {
    try {
      const iconStat = assertNotSymbolicLink(iconSrc, "launcher icon source");
      if (iconStat && iconStat.isFile()) {
        const iconBuf = fs.readFileSync(iconSrc);
        if (iconBuf.length > 0) {
          atomicWriteFileSync(path.join(resourcesDir, "AppIcon.icns"), iconBuf, { encoding: null, mode: 0o644 });
          iconCopied = true;
          break;
        }
      }
    } catch (err) {
      diagSwallow("macos-launcher-copy-icon", err, { iconSrc });
    }
  }

  return {
    supported: true,
    created: true,
    updated: existedBefore,
    appPath,
    targetApp,
    bundleId: MACOS_LAUNCHER_BUNDLE_ID,
    plistPath,
    markerPath,
    launchScriptPath,
    iconCopied,
  };
}

function removeMacosLosslessLauncher(opts = {}) {
  const plat = opts.platformOverride || process.platform;
  if (plat !== "darwin") {
    return { supported: false, removed: false, refused: false, appPath: null, skippedReason: "non-darwin" };
  }
  const launcherDir = getDefaultMacosLauncherDir(opts);
  const appPath = path.join(launcherDir, MACOS_LAUNCHER_APP_NAME);

  let appStat = null;
  try {
    appStat = fs.lstatSync(appPath);
  } catch (err) {
    if (err && err.code === "ENOENT") {
      return { supported: true, removed: false, refused: false, appPath, skippedReason: "not-found" };
    }
    diagSwallow("macos-launcher-remove-lstat", err, { appPath });
    return { supported: true, removed: false, refused: true, reason: "stat-error", appPath };
  }

  try {
    assertNoSymbolicLinkInChain(launcherDir, opts.stopRoot || null, "launcher parent directory");
  } catch (err) {
    diagSwallow("macos-launcher-remove-symlink-chain", err, { launcherDir });
    return { supported: true, removed: false, refused: true, reason: "symlink", appPath };
  }
  if (appStat.isSymbolicLink()) {
    return { supported: true, removed: false, refused: true, reason: "symlink", appPath };
  }
  if (!isManagedMacosLauncherBundle(appPath)) {
    return { supported: true, removed: false, refused: true, reason: "unmanaged-bundle", appPath };
  }

  fs.rmSync(appPath, { recursive: true, force: true });
  return {
    supported: true,
    removed: !fs.existsSync(appPath),
    refused: false,
    appPath,
  };
}

module.exports = {
  MACOS_LAUNCHER_APP_NAME,
  MACOS_LAUNCHER_BUNDLE_ID,
  MACOS_LAUNCHER_MARKER_REL,
  escapeXmlText,
  shellSingleQuote,
  getDefaultMacosLauncherDir,
  getMacosLauncherAppPath,
  normalizeMacosAntigravityAppPath,
  generateMacosLauncherInfoPlist,
  generateMacosLauncherScript,
  isManagedMacosLauncherBundle,
  createMacosLosslessLauncher,
  removeMacosLosslessLauncher,
};
