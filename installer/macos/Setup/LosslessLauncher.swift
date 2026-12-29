import Foundation
#if canImport(Darwin)
import Darwin
#endif

extension InstallerCore {
    // MARK: - Lossless macOS Wrapper Launcher (~/Applications/Antigravity Prism.app)

    static func getDefaultLauncherDir() -> String {
        if let envDir = ProcessInfo.processInfo.environment["AG_PRISM_LAUNCHER_DIR"]?
            .trimmingCharacters(in: .whitespacesAndNewlines),
           !envDir.isEmpty {
            return URL(fileURLWithPath: envDir).standardizedFileURL.path
        }
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        return (home as NSString).appendingPathComponent("Applications")
    }

    static func resolveLauncherAppPath(opts: InstallerOptions) -> String {
        let baseDir: String
        if let customDir = opts.launcherDir?.trimmingCharacters(in: .whitespacesAndNewlines), !customDir.isEmpty {
            baseDir = URL(fileURLWithPath: customDir).standardizedFileURL.path
        } else {
            baseDir = getDefaultLauncherDir()
        }
        return (baseDir as NSString).appendingPathComponent(launcherBundleName)
    }

    private static func isTempSandboxInstallDir(_ dir: String) -> Bool {
        let norm = normalizeSystemRootPrefix(dir)
        let normTmp = normalizeSystemRootPrefix(NSTemporaryDirectory())
        if norm == "/private/tmp" || norm.hasPrefix("/private/tmp/") {
            return true
        }
        if !normTmp.isEmpty && (norm == normTmp || norm.hasPrefix(normTmp + "/")) {
            return true
        }
        return false
    }

    static func shouldManageHostLauncher(opts: InstallerOptions, installDir: String) -> Bool {
        if opts.launcherDir?.isEmpty == false || opts.explicitLauncherFlag {
            return true
        }
        if let envDir = ProcessInfo.processInfo.environment["AG_PRISM_LAUNCHER_DIR"]?
            .trimmingCharacters(in: .whitespacesAndNewlines),
           !envDir.isEmpty {
            return true
        }
        let defaultDir = URL(fileURLWithPath: getDefaultInstallDir()).standardizedFileURL.path
        let normInstall = URL(fileURLWithPath: installDir).standardizedFileURL.path
        if normInstall == defaultDir {
            return true
        }
        return !isTempSandboxInstallDir(normInstall)
    }

    private static func isUnsafeSymlinkPath(_ path: String) -> Bool {
        return isSymbolicLink(path) || CdpHelper.isSymbolicLinkOrUnsafePath(path)
    }

    private static func shellSingleQuote(_ value: String) -> String {
        return "'" + value.replacingOccurrences(of: "'", with: "'\\''") + "'"
    }

    private static func atomicWriteFileNoFollow(data: Data, toFile path: String, mode: mode_t) throws {
        guard !path.isEmpty else {
            throw CdpError(InstallerI18n.tr("目标文件路径为空", "Target file path is empty"))
        }
        let parentDir = (path as NSString).deletingLastPathComponent
        let stopRoot = resolveInstallChainStopRoot(parentDir)
        if hasSymbolicLinkInChain(parentDir, stopRoot: stopRoot) || isUnsafeSymlinkPath(parentDir) {
            throw CdpError(InstallerI18n.tr(
                "目标父目录链路包含符号链接或无法验证，已拒绝写入: \(parentDir)",
                "Target parent directory chain contains a symbolic link or cannot be verified; write refused: \(parentDir)"
            ))
        }
        if isUnsafeSymlinkPath(path) {
            throw CdpError(InstallerI18n.tr(
                "目标路径为符号链接或无法验证，已拒绝写入: \(path)",
                "Target path is a symbolic link or cannot be verified; write refused: \(path)"
            ))
        }
        let tmpPath = "\(path).tmp.\(getpid()).\(UUID().uuidString)"
        let fd = open(tmpPath, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, mode)
        if fd < 0 {
            let errCode = errno
            throw CdpError(InstallerI18n.tr(
                "无法安全创建临时文件 \(tmpPath) (errno=\(errCode))",
                "Failed to safely create temporary file \(tmpPath) (errno=\(errCode))"
            ))
        }
        var closed = false
        var committed = false
        defer {
            if !closed { _ = close(fd) }
            if !committed { _ = unlink(tmpPath) }
        }
        if !data.isEmpty {
            try data.withUnsafeBytes { rawBuf in
                guard let baseAddr = rawBuf.baseAddress else { return }
                var totalWritten = 0
                while totalWritten < data.count {
                    let remaining = data.count - totalWritten
                    let written = write(fd, baseAddr.advanced(by: totalWritten), remaining)
                    if written < 0 {
                        if errno == EINTR { continue }
                        let errCode = errno
                        throw CdpError(InstallerI18n.tr(
                            "写入临时文件失败 \(tmpPath) (errno=\(errCode))",
                            "Failed to write temporary file \(tmpPath) (errno=\(errCode))"
                        ))
                    }
                    if written == 0 {
                        throw CdpError(InstallerI18n.tr(
                            "写入临时文件提前结束: \(tmpPath)",
                            "Short write while writing temporary file: \(tmpPath)"
                        ))
                    }
                    totalWritten += written
                }
            }
        }
        _ = fchmod(fd, mode)
        _ = fsync(fd)
        let closeRc = close(fd)
        closed = true
        if closeRc != 0 {
            let errCode = errno
            throw CdpError(InstallerI18n.tr(
                "关闭临时文件失败 \(tmpPath) (errno=\(errCode))",
                "Failed to close temporary file \(tmpPath) (errno=\(errCode))"
            ))
        }
        if isUnsafeSymlinkPath(path) {
            throw CdpError(InstallerI18n.tr(
                "目标路径为符号链接或无法验证，已拒绝覆盖: \(path)",
                "Target path is a symbolic link or cannot be verified; overwrite refused: \(path)"
            ))
        }
        if rename(tmpPath, path) != 0 {
            let errCode = errno
            throw CdpError(InstallerI18n.tr(
                "原子替换目标文件失败 \(path) (errno=\(errCode))",
                "Failed to atomically replace target file \(path) (errno=\(errCode))"
            ))
        }
        committed = true
    }

    static func isManagedLauncherBundle(at appPath: String) -> Bool {
        guard !appPath.isEmpty, !isUnsafeSymlinkPath(appPath) else { return false }
        let fm = FileManager.default
        var isDir: ObjCBool = false
        guard fm.fileExists(atPath: appPath, isDirectory: &isDir), isDir.boolValue else {
            return false
        }
        let contentsDir = (appPath as NSString).appendingPathComponent("Contents")
        if isUnsafeSymlinkPath(contentsDir) { return false }
        let resourcesDir = (contentsDir as NSString).appendingPathComponent("Resources")
        if isUnsafeSymlinkPath(resourcesDir) { return false }

        let markerPath = (appPath as NSString).appendingPathComponent(launcherMarkerRelPath)
        if !isUnsafeSymlinkPath(markerPath),
           isRegularFileNoSymlink(markerPath),
           let raw = try? String(contentsOfFile: markerPath, encoding: .utf8),
           let obj = try? MiniJson.parseObject(raw.trimmingCharacters(in: .whitespacesAndNewlines)),
           obj["managedBy"]?.stringValue == "obsidian-prism" {
            return true
        }

        let plistPath = (contentsDir as NSString).appendingPathComponent("Info.plist")
        if !isUnsafeSymlinkPath(plistPath),
           isRegularFileNoSymlink(plistPath),
           let dict = NSDictionary(contentsOfFile: plistPath),
           let bundleId = dict["CFBundleIdentifier"] as? String,
           bundleId == launcherBundleId {
            return true
        }
        return false
    }

    static func generateLauncherShellScript(targetApp: String) -> String {
        let normalizedTarget = CdpHelper.normalizeAntigravityAppPath(targetApp)
        let quotedTarget = shellSingleQuote(normalizedTarget)
        let notFoundMsg = InstallerI18n.tr(
            "未在 /Applications 或 ~/Applications 中找到 Antigravity.app。",
            "Antigravity.app was not found in /Applications or ~/Applications."
        )
        let quotedNotFoundMsg = shellSingleQuote(notFoundMsg)
        let lines: [String] = [
            "#!/bin/sh",
            "set -eu",
            "",
            "# Obsidian Prism lossless wrapper launcher (never modifies Antigravity.app)",
            "PREFERRED_APP=\(quotedTarget)",
            "",
            "resolve_target_app() {",
            "  if [ -n \"$PREFERRED_APP\" ] && [ -d \"$PREFERRED_APP\" ]; then",
            "    printf '%s\\n' \"$PREFERRED_APP\"",
            "    return 0",
            "  fi",
            "  if [ -d \"/Applications/Antigravity.app\" ]; then",
            "    printf '%s\\n' \"/Applications/Antigravity.app\"",
            "    return 0",
            "  fi",
            "  if [ -d \"$HOME/Applications/Antigravity.app\" ]; then",
            "    printf '%s\\n' \"$HOME/Applications/Antigravity.app\"",
            "    return 0",
            "  fi",
            "  return 1",
            "}",
            "",
            "TARGET_APP=\"$(resolve_target_app || true)\"",
            "if [ -z \"$TARGET_APP\" ]; then",
            "  NOT_FOUND_MSG=\(quotedNotFoundMsg)",
            "  /usr/bin/osascript - \"$NOT_FOUND_MSG\" <<'APPLESCRIPT' >/dev/null 2>&1 || true",
            "on run argv",
            "  display dialog (item 1 of argv) with title \"Antigravity Prism\" buttons {\"OK\"} default button \"OK\"",
            "end run",
            "APPLESCRIPT",
            "  exit 1",
            "fi",
            "",
            "unset ELECTRON_RUN_AS_NODE",
            "",
            "detect_host_state() {",
            "  /bin/ps -ax -o pid=,command= | /usr/bin/awk -v app=\"$TARGET_APP\" '",
            "    BEGIN {",
            "      app_low = tolower(app)",
            "      main_pfx = app_low \"/contents/macos/antigravity\"",
            "      cdp_pid = 0",
            "      bare_pid = 0",
            "    }",
            "    {",
            "      pid = $1",
            "      cmd = $0",
            "      sub(/^[[:space:]]*[0-9]+[[:space:]]+/, \"\", cmd)",
            "      low = tolower(cmd)",
            "      if (index(low, \"--type=\") > 0 || index(low, \"sidecar_sdk\") > 0 || index(low, \"boot.mjs\") > 0 || index(low, \"main.mjs\") > 0 || index(low, \"watch.js\") > 0) next",
            "      pos = index(low, main_pfx)",
            "      if (pos == 0) next",
            "      after = substr(low, pos + length(main_pfx), 1)",
            "      if (after != \"\" && after != \" \" && after != \"\\t\" && after != \"\\\"\") next",
            "      if (index(low, \"--remote-debugging-port\") > 0) {",
            "        if (cdp_pid == 0) cdp_pid = pid",
            "      } else {",
            "        if (bare_pid == 0) bare_pid = pid",
            "      }",
            "    }",
            "    END {",
            "      if (cdp_pid > 0) printf \"cdp %s\\n\", cdp_pid",
            "      else if (bare_pid > 0) printf \"bare %s\\n\", bare_pid",
            "      else printf \"none 0\\n\"",
            "    }",
            "  '",
            "}",
            "",
            "list_family_pids() {",
            "  /bin/ps -ax -o pid=,command= | /usr/bin/awk -v app=\"$TARGET_APP\" '",
            "    BEGIN {",
            "      app_low = tolower(app)",
            "      macos_pfx = app_low \"/contents/macos/\"",
            "      fw_pfx = app_low \"/contents/frameworks/\"",
            "    }",
            "    {",
            "      pid = $1",
            "      cmd = $0",
            "      sub(/^[[:space:]]*[0-9]+[[:space:]]+/, \"\", cmd)",
            "      low = tolower(cmd)",
            "      if (index(low, \"/daemon/boot.mjs\") > 0 || index(low, \"sidecars/daemon/main.mjs\") > 0 || index(low, \"/daemon/main.mjs\") > 0 || index(low, \"sidecar_sdk\") > 0 || index(low, \"obsidian-prism\") > 0 || index(low, \"antigravity-prism\") > 0 || index(low, \"agy-claude-style\") > 0 || index(low, \"/watch.js\") > 0) next",
            "      if (index(low, macos_pfx) > 0 || index(low, fw_pfx) > 0) print pid",
            "    }",
            "  '",
            "}",
            "",
            "is_singleton_lock_held() {",
            "  LOCK_PATH=\"$HOME/Library/Application Support/Antigravity/SingletonLock\"",
            "  if [ -L \"$LOCK_PATH\" ]; then",
            "    LINK_DEST=\"$(/usr/bin/readlink \"$LOCK_PATH\" 2>/dev/null || true)\"",
            "    LOCK_PID=\"${LINK_DEST##*-}\"",
            "    case \"$LOCK_PID\" in",
            "      ''|*[!0-9]*) return 0 ;;",
            "      *) /bin/kill -0 \"$LOCK_PID\" 2>/dev/null && return 0 || return 1 ;;",
            "    esac",
            "  fi",
            "  [ -e \"$LOCK_PATH\" ]",
            "}",
            "",
            "STATE_LINE=\"$(detect_host_state || printf 'none 0')\"",
            "HOST_STATE=\"${STATE_LINE%% *}\"",
            "HOST_PID=\"${STATE_LINE#* }\"",
            "",
            "if [ \"$HOST_STATE\" = \"cdp\" ]; then",
            "  exec /usr/bin/open -a \"$TARGET_APP\"",
            "fi",
            "",
            "if [ \"$HOST_STATE\" = \"bare\" ]; then",
            "  LOCALE_HINT=\"${AG_PRISM_LANG:-${LC_ALL:-${LANG:-}}}\"",
            "  if [ -z \"$LOCALE_HINT\" ]; then",
            "    LOCALE_HINT=\"$(/usr/bin/defaults read -g AppleLanguages 2>/dev/null | /usr/bin/head -n 3 | /usr/bin/tr '\\n' ' ' || true)\"",
            "  fi",
            "  case \"$LOCALE_HINT\" in",
            "    *zh*|*ZH*|*cn*|*CN*)",
            "      PROMPT_BTN=\"立即重启并开启\"",
            "      KEEP_BTN=\"保持现状\"",
            "      PROMPT_TITLE=\"Antigravity Prism\"",
            "      PROMPT_MSG=\"$(printf '检测到 Antigravity 当前正在运行，但未开启光学桥接端口（--remote-debugging-port=0）。\\n\\n是否温和重启 Antigravity 以激活 Obsidian Prism？')\"",
            "      ;;",
            "    *)",
            "      PROMPT_BTN=\"Relaunch with Prism\"",
            "      KEEP_BTN=\"Keep Running\"",
            "      PROMPT_TITLE=\"Antigravity Prism\"",
            "      PROMPT_MSG=\"$(printf 'Antigravity is currently running without --remote-debugging-port=0.\\n\\nGracefully relaunch Antigravity now to enable Obsidian Prism?')\"",
            "      ;;",
            "  esac",
            "  USER_CHOICE=\"$(/usr/bin/osascript - \"$PROMPT_MSG\" \"$PROMPT_TITLE\" \"$KEEP_BTN\" \"$PROMPT_BTN\" <<'APPLESCRIPT' 2>/dev/null || true",
            "on run argv",
            "  set msgText to item 1 of argv",
            "  set titleText to item 2 of argv",
            "  set keepBtn to item 3 of argv",
            "  set relaunchBtn to item 4 of argv",
            "  set res to display dialog msgText with title titleText buttons {keepBtn, relaunchBtn} default button relaunchBtn",
            "  return button returned of res",
            "end run",
            "APPLESCRIPT",
            ")\"",
            "  if [ \"$USER_CHOICE\" != \"$PROMPT_BTN\" ]; then",
            "    exec /usr/bin/open -a \"$TARGET_APP\"",
            "  fi",
            "",
            "  APP_BASE=\"$(/usr/bin/basename \"$TARGET_APP\")\"",
            "  if [ \"$TARGET_APP\" = \"/Applications/Antigravity.app\" ] || [ \"$APP_BASE\" = \"Antigravity.app\" ]; then",
            "    /usr/bin/osascript -e 'tell application \"Antigravity\" to quit' >/dev/null 2>&1 || /bin/kill -TERM \"$HOST_PID\" 2>/dev/null || true",
            "  else",
            "    /usr/bin/osascript - \"$TARGET_APP\" <<'APPLESCRIPT' >/dev/null 2>&1 || /bin/kill -TERM \"$HOST_PID\" 2>/dev/null || true",
            "on run argv",
            "  tell application (POSIX file (item 1 of argv) as text) to quit",
            "end run",
            "APPLESCRIPT",
            "  fi",
            "",
            "  WAIT_COUNT=0",
            "  while [ \"$WAIT_COUNT\" -lt 80 ]; do",
            "    ALIVE_PIDS=\"$(list_family_pids || true)\"",
            "    if [ -z \"$ALIVE_PIDS\" ] && ! is_singleton_lock_held; then",
            "      break",
            "    fi",
            "    /bin/sleep 0.12",
            "    WAIT_COUNT=$((WAIT_COUNT + 1))",
            "  done",
            "",
            "  ALIVE_PIDS=\"$(list_family_pids || true)\"",
            "  if [ -n \"$ALIVE_PIDS\" ]; then",
            "    for P in $ALIVE_PIDS; do",
            "      /bin/kill -TERM \"$P\" 2>/dev/null || true",
            "    done",
            "    HARD_COUNT=0",
            "    while [ \"$HARD_COUNT\" -lt 40 ]; do",
            "      ALIVE_PIDS=\"$(list_family_pids || true)\"",
            "      if [ -z \"$ALIVE_PIDS\" ] && ! is_singleton_lock_held; then",
            "        break",
            "      fi",
            "      /bin/sleep 0.1",
            "      HARD_COUNT=$((HARD_COUNT + 1))",
            "    done",
            "  fi",
            "  /bin/sleep 0.5",
            "fi",
            "",
            "exec /usr/bin/open -na \"$TARGET_APP\" --args --remote-debugging-port=0",
        ]
        return lines.joined(separator: "\n") + "\n"
    }

    @discardableResult
    static func createLosslessLauncher(appPath: String, targetApp: String?, version: String, log: ((String) -> Void)?) throws -> String {
        let normAppPath = URL(fileURLWithPath: appPath).standardizedFileURL.path
        let parentDir = (normAppPath as NSString).deletingLastPathComponent
        guard !parentDir.isEmpty else {
            throw CdpError(InstallerI18n.tr("无损启动器目标路径无效", "Invalid lossless launcher path"))
        }
        let stopRoot = resolveInstallChainStopRoot(parentDir)
        if hasSymbolicLinkInChain(parentDir, stopRoot: stopRoot) || isUnsafeSymlinkPath(parentDir) {
            throw CdpError(InstallerI18n.tr(
                "启动器目录链路包含符号链接，已拒绝创建: \(parentDir)",
                "Launcher directory chain contains a symbolic link; creation refused: \(parentDir)"
            ))
        }
        if isUnsafeSymlinkPath(normAppPath) {
            throw CdpError(InstallerI18n.tr(
                "目标启动器路径为符号链接，已拒绝覆盖: \(normAppPath)",
                "Target launcher path is a symbolic link; overwrite refused: \(normAppPath)"
            ))
        }

        let fm = FileManager.default
        if fm.fileExists(atPath: normAppPath) {
            guard isManagedLauncherBundle(at: normAppPath) else {
                throw CdpError(InstallerI18n.tr(
                    "检测到同名但非 Obsidian Prism 托管的应用，已拒绝覆盖: \(normAppPath)",
                    "Refused to overwrite existing unmanaged app with the same name: \(normAppPath)"
                ))
            }
        }

        try fm.createDirectory(atPath: parentDir, withIntermediateDirectories: true, attributes: nil)
        if hasSymbolicLinkInChain(parentDir, stopRoot: stopRoot) || isUnsafeSymlinkPath(normAppPath) {
            throw CdpError(InstallerI18n.tr(
                "启动器目录校验失败，已拒绝写入: \(normAppPath)",
                "Launcher directory verification failed; write refused: \(normAppPath)"
            ))
        }

        let contentsDir = (normAppPath as NSString).appendingPathComponent("Contents")
        let macosDir = (contentsDir as NSString).appendingPathComponent("MacOS")
        let resourcesDir = (contentsDir as NSString).appendingPathComponent("Resources")
        for dir in [normAppPath, contentsDir, macosDir, resourcesDir] {
            if isUnsafeSymlinkPath(dir) {
                throw CdpError(InstallerI18n.tr(
                    "启动器子目录为符号链接，已拒绝写入: \(dir)",
                    "Launcher subdirectory is a symbolic link; write refused: \(dir)"
                ))
            }
            try fm.createDirectory(atPath: dir, withIntermediateDirectories: true, attributes: nil)
            if isUnsafeSymlinkPath(dir) {
                throw CdpError(InstallerI18n.tr(
                    "启动器子目录为符号链接，已拒绝写入: \(dir)",
                    "Launcher subdirectory is a symbolic link; write refused: \(dir)"
                ))
            }
        }

        let resolvedTargetApp = CdpHelper.normalizeAntigravityAppPath(targetApp ?? "/Applications/Antigravity.app")
        let plistContent = generateLauncherInfoPlist(version: version)
        let launchScript = generateLauncherShellScript(targetApp: resolvedTargetApp)
        let isoFmt = ISO8601DateFormatter()
        let markerObj: [String: JsonValue] = [
            "managedBy": .string("obsidian-prism"),
            "bundleIdentifier": .string(launcherBundleId),
            "version": .string(version),
            "targetApp": .string(resolvedTargetApp),
            "createdAt": .string(isoFmt.string(from: Date())),
        ]
        let markerJson = MiniJson.stringify(.object(markerObj), pretty: true) + "\n"

        let plistPath = (contentsDir as NSString).appendingPathComponent("Info.plist")
        let pkgInfoPath = (contentsDir as NSString).appendingPathComponent("PkgInfo")
        let markerPath = (normAppPath as NSString).appendingPathComponent(launcherMarkerRelPath)
        let launchPath = (macosDir as NSString).appendingPathComponent("launch")

        try atomicWriteFileNoFollow(data: Data(plistContent.utf8), toFile: plistPath, mode: mode_t(0o644))
        try atomicWriteFileNoFollow(data: Data("APPL????".utf8), toFile: pkgInfoPath, mode: mode_t(0o644))
        try atomicWriteFileNoFollow(data: Data(markerJson.utf8), toFile: markerPath, mode: mode_t(0o644))
        try atomicWriteFileNoFollow(data: Data(launchScript.utf8), toFile: launchPath, mode: mode_t(0o755))

        if let resPath = Bundle.main.resourcePath {
            let iconSrc = (resPath as NSString).appendingPathComponent("AppIcon.icns")
            if !isUnsafeSymlinkPath(iconSrc),
               isRegularFileNoSymlink(iconSrc),
               let iconData = try? Data(contentsOf: URL(fileURLWithPath: iconSrc)),
               !iconData.isEmpty {
                let iconDest = (resourcesDir as NSString).appendingPathComponent("AppIcon.icns")
                try? atomicWriteFileNoFollow(data: iconData, toFile: iconDest, mode: mode_t(0o644))
            }
        }

        log?(InstallerI18n.tr(
            "已创建无损启动器: \(normAppPath)（可拖进 Dock 一键启动）",
            "Created lossless launcher: \(normAppPath) (drag to Dock for 1-click launch)"
        ))
        return normAppPath
    }

    @discardableResult
    static func removeLosslessLauncherIfManaged(appPath: String, log: ((String) -> Void)?) -> Bool {
        let normAppPath = URL(fileURLWithPath: appPath).standardizedFileURL.path
        var st = stat()
        if lstat(normAppPath, &st) != 0 {
            return false
        }
        let parentDir = (normAppPath as NSString).deletingLastPathComponent
        let stopRoot = resolveInstallChainStopRoot(parentDir)
        if hasSymbolicLinkInChain(parentDir, stopRoot: stopRoot) || isUnsafeSymlinkPath(normAppPath) {
            log?(InstallerI18n.tr(
                "[!] 检测到无损启动器路径或父目录为符号链接，已拒绝删除: \(normAppPath)",
                "[!] Launcher path or parent directory is a symbolic link; removal refused: \(normAppPath)"
            ))
            return false
        }
        guard isManagedLauncherBundle(at: normAppPath) else {
            log?(InstallerI18n.tr(
                "[!] 跳过移除 \(normAppPath)：未检测到 Obsidian Prism 启动器托管标记",
                "[!] Skipping removal of \(normAppPath): missing Obsidian Prism launcher marker"
            ))
            return false
        }
        clearReadOnlyPermissionsNoSymlink(normAppPath)
        do {
            try FileManager.default.removeItem(atPath: normAppPath)
            log?(InstallerI18n.tr(
                "已安全移除无损启动器: \(normAppPath)",
                "Safely removed lossless launcher: \(normAppPath)"
            ))
            return true
        } catch {
            return false
        }
    }
}
