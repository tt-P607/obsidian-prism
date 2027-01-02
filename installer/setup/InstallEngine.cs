using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Threading;
using Microsoft.Win32;

namespace AgyClaudeStyle.Installer
{
    internal static partial class InstallerCore
    {
        private static bool IsValidConfigJsonFile(string path)
        {
            if (string.IsNullOrEmpty(path) || !File.Exists(path) || IsReparsePoint(path)) return false;
            try
            {
                string raw = File.ReadAllText(path, Encoding.UTF8).TrimStart('\uFEFF').Trim();
                if (raw.Length == 0) return false;
                return MiniJson.ParseObject(raw) != null;
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("install.validate-config-json", ex);
                return false;
            }
        }

        private static void BackupUserConfigBeforeUninstall(string installDir, string pluginDir)
        {
            string hostCfgDir = CdpHelper.ResolveHostGeminiConfigDir(pluginDir);
            if (string.IsNullOrEmpty(hostCfgDir) || CdpHelper.IsUnsafeDirectoryChain(hostCfgDir)) return;

            string installCfg = !string.IsNullOrEmpty(installDir) ? Path.Combine(installDir, "config.json") : null;
            string pluginCfg = !string.IsNullOrEmpty(pluginDir) ? Path.Combine(pluginDir, "config.json") : null;
            string chosen = null;
            bool installValid = IsValidConfigJsonFile(installCfg);
            bool pluginValid = IsValidConfigJsonFile(pluginCfg);
            if (installValid && pluginValid)
            {
                chosen = File.GetLastWriteTimeUtc(pluginCfg) > File.GetLastWriteTimeUtc(installCfg) ? pluginCfg : installCfg;
            }
            else if (pluginValid)
            {
                chosen = pluginCfg;
            }
            else if (installValid)
            {
                chosen = installCfg;
            }
            if (string.IsNullOrEmpty(chosen)) return;

            try
            {
                Directory.CreateDirectory(hostCfgDir);
                if (CdpHelper.IsUnsafeDirectoryChain(hostCfgDir)) return;
                string backupPath = Path.Combine(hostCfgDir, "obsidian-prism-config.backup.json");
                if (IsReparsePoint(backupPath)) return;
                string tmpPath = backupPath + ".tmp." + Process.GetCurrentProcess().Id + "." + Guid.NewGuid().ToString("N");
                if (IsReparsePoint(tmpPath)) return;
                try
                {
                    File.Copy(chosen, tmpPath, true);
                    CdpHelper.ClearReadOnlyAndHiddenAttributes(tmpPath);
                    if (File.Exists(backupPath) && !IsReparsePoint(backupPath))
                    {
                        CdpHelper.ClearReadOnlyAndHiddenAttributes(backupPath);
                    }
                    CdpHelper.AtomicReplaceFile(tmpPath, backupPath);
                }
                finally
                {
                    try
                    {
                        if (File.Exists(tmpPath) && !IsReparsePoint(tmpPath))
                        {
                            CdpHelper.ClearReadOnlyAndHiddenAttributes(tmpPath);
                            File.Delete(tmpPath);
                        }
                    }
                    catch (Exception cleanupEx) { DiagnosticLog.SwallowExpected("install.backup-config-tmp-cleanup", cleanupEx); }
                }
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("install.backup-config", ex);
            }
        }

        private static bool RestoreUserConfigBackupIfNeeded(string installDir, string pluginDir)
        {
            string installCfg = !string.IsNullOrEmpty(installDir) ? Path.Combine(installDir, "config.json") : null;
            string pluginCfg = !string.IsNullOrEmpty(pluginDir) ? Path.Combine(pluginDir, "config.json") : null;
            if ((!string.IsNullOrEmpty(installCfg) && File.Exists(installCfg)) ||
                (!string.IsNullOrEmpty(pluginCfg) && File.Exists(pluginCfg)))
            {
                return false;
            }
            string hostCfgDir = CdpHelper.ResolveHostGeminiConfigDir(pluginDir);
            if (string.IsNullOrEmpty(hostCfgDir) || CdpHelper.IsUnsafeDirectoryChain(hostCfgDir)) return false;
            string backupPath = Path.Combine(hostCfgDir, "obsidian-prism-config.backup.json");
            if (!IsValidConfigJsonFile(backupPath) || string.IsNullOrEmpty(installCfg)) return false;
            try
            {
                if (IsReparsePoint(installCfg)) return false;
                File.Copy(backupPath, installCfg, false);
                return true;
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("install.restore-config-backup", ex);
                return false;
            }
        }

        public static string ResolveNativePluginDir(InstallerOptions opts, string resolvedInstallDir)
        {
            if (opts != null && !string.IsNullOrEmpty(opts.PluginDir))
            {
                return NormalizeDirPath(opts.PluginDir);
            }
            if (!string.IsNullOrEmpty(Environment.GetEnvironmentVariable("AG_PRISM_PLUGIN_DIR")))
            {
                return NormalizeDirPath(CdpHelper.GetDefaultNativePluginDir());
            }
            if (opts == null || string.IsNullOrEmpty(opts.InstallDir))
            {
                return NormalizeDirPath(CdpHelper.GetDefaultNativePluginDir());
            }
            string normInstall = NormalizeDirPath(resolvedInstallDir);
            string parentDir = Path.GetDirectoryName(normInstall);
            string baseName = Path.GetFileName(normInstall);
            return Path.Combine(string.IsNullOrEmpty(parentDir) ? normInstall : parentDir, (string.IsNullOrEmpty(baseName) ? "obsidian-prism" : baseName) + "-native-plugin");
        }

        public static void RegisterUninstallEntry(string installDir, string version)
        {
            using (RegistryKey key = Registry.CurrentUser.CreateSubKey(UninstallRegSubKey))
            {
                if (key == null) return;
                string exePath = Path.Combine(installDir, SelfInstalledExeName);
                key.SetValue(
                    "DisplayName",
                    InstallerI18n.Tr(
                        "Obsidian Prism · 黑曜棱镜 (Optical UI & Motion Suite for Antigravity)",
                        "Obsidian Prism (Optical UI & Motion Suite for Antigravity)"
                    ),
                    RegistryValueKind.String
                );
                key.SetValue("DisplayVersion", version ?? GeneratedSsot.PluginVersion, RegistryValueKind.String);
                key.SetValue("Publisher", "Obsidian Prism Contributors", RegistryValueKind.String);
                key.SetValue("InstallLocation", installDir, RegistryValueKind.String);
                key.SetValue("DisplayIcon", exePath + ",0", RegistryValueKind.String);
                key.SetValue("UninstallString", QuotePathArgumentStrict(exePath, "UninstallString") + " --uninstall", RegistryValueKind.String);
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
        }

        private static void TryCleanupLegacySiblingPluginDir(string pluginDir, Action<string> log)
        {
            if (string.IsNullOrEmpty(pluginDir)) return;
            try
            {
                string normPlugin = NormalizeDirPath(pluginDir);
                string parent = Path.GetDirectoryName(normPlugin);
                if (string.IsNullOrEmpty(parent)) return;
                string legacyDir = Path.Combine(parent, "antigravity-prism");
                if (string.Equals(NormalizeDirPath(legacyDir), normPlugin, StringComparison.OrdinalIgnoreCase)) return;
                if (!Directory.Exists(legacyDir) || IsDangerousRootPath(legacyDir) || IsReparsePoint(legacyDir)) return;

                StopNativeDaemonInDir(legacyDir, log);
                string legacyCfg = Path.Combine(legacyDir, "config.json");
                string targetCfg = Path.Combine(normPlugin, "config.json");
                if (IsValidConfigJsonFile(legacyCfg) && !File.Exists(targetCfg) && !IsReparsePoint(targetCfg))
                {
                    try { CopyFileWithRetry(legacyCfg, targetCfg, false); }
                    catch (Exception ex) { DiagnosticLog.SwallowExpected("install.migrate-legacy-cfg", ex); }
                }
                SafeDeleteDirectory(legacyDir);
                if (log != null)
                {
                    log(InstallerI18n.TrFormat(
                        "已清理旧临时插件目录: {0}",
                        "Cleaned up legacy plugin directory: {0}",
                        legacyDir
                    ));
                }
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("install.cleanup-legacy-sibling", ex);
            }
        }

        private static void StageValidatePathsAndStopLegacy(
            InstallerOptions opts,
            OperationResult result,
            Action<int, string> report,
            out string installDir,
            out string pluginDir,
            out AntigravityDetectResult ag,
            ref string currentStep,
            ref string currentStepLabel,
            ref string currentTargetPath
        )
        {
            installDir = NormalizeDirPath(string.IsNullOrEmpty(opts.InstallDir) ? GetDefaultInstallDir() : opts.InstallDir);
            pluginDir = ResolveNativePluginDir(opts, installDir);
            currentTargetPath = installDir;
            if (IsDangerousRootPath(installDir))
            {
                throw new InvalidOperationException(InstallerI18n.TrFormat(
                    "已拒绝将受保护的系统或用户根目录作为安装目录: {0}",
                    "Refused to use protected system or user root directory as install directory: {0}",
                    installDir
                ));
            }
            if (!string.IsNullOrEmpty(pluginDir) && IsDangerousRootPath(pluginDir))
            {
                currentTargetPath = pluginDir;
                throw new InvalidOperationException(InstallerI18n.TrFormat(
                    "已拒绝将受保护的系统或用户根目录作为插件目录: {0}",
                    "Refused to use protected system or user root directory as plugin directory: {0}",
                    pluginDir
                ));
            }
            result.InstallDir = installDir;
            result.PluginDir = pluginDir;

            currentStep = "detect-host";
            currentStepLabel = InstallerI18n.Tr("检测 Antigravity 环境", "Detect Antigravity environment");
            currentTargetPath = "";
            report(10, InstallerI18n.Tr("正在检测本机 Antigravity Desktop 环境...", "Detecting local Antigravity Desktop environment..."));
            ag = DetectAntigravityDesktop();
            result.AntigravityExe = ag.ExePath;
            result.AntigravityVersion = ag.Version;
            if (!string.IsNullOrEmpty(ag.ExePath))
            {
                report(18, InstallerI18n.TrFormat(
                    "已发现 Antigravity Desktop{0}: {1}",
                    "Found Antigravity Desktop{0}: {1}",
                    string.IsNullOrEmpty(ag.Version) ? "" : " (" + ag.Version + ")",
                    ag.ExePath
                ));
            }
            else
            {
                report(18, InstallerI18n.Tr(
                    "未在默认目录检测到 Antigravity.exe，仍将安装并启用 CDP 自动监听",
                    "Antigravity.exe not found in default locations; continuing install with automatic CDP watcher"
                ));
            }

            currentStep = "stop-legacy";
            currentStepLabel = InstallerI18n.Tr("停止旧版守护服务", "Stop legacy watcher & daemon");
            currentTargetPath = installDir;
            report(28, InstallerI18n.Tr("正在停止旧版守护进程（如存在）...", "Stopping existing watcher processes (if any)..."));
            StopWatcherInDir(installDir, (m) => report(32, m));
            StopNativeDaemonInDir(pluginDir, (m) => report(34, m));
            if (!opts.NoKillLegacy)
            {
                StopLegacyNodeWatchers((m) => report(35, m));
            }
        }

        private static bool StagePrepareDirsAndSyncConfig(
            string installDir,
            string pluginDir,
            Action<int, string> report,
            out string installCfgPath,
            out string pluginCfgPath,
            ref string currentStep,
            ref string currentStepLabel,
            ref string currentTargetPath
        )
        {
            currentStep = "prepare-dirs";
            currentStepLabel = InstallerI18n.Tr("校验并准备安装目录", "Validate & prepare install directories");
            report(45, InstallerI18n.Tr("正在部署本地插件与独立守护资源...", "Deploying local plugin & standalone watcher resources..."));
            currentTargetPath = installDir;
            AssertNoReparsePointChain(installDir, ResolveInstallChainStopRoot(installDir));
            Directory.CreateDirectory(installDir);
            if (!string.IsNullOrEmpty(pluginDir))
            {
                currentTargetPath = pluginDir;
                AssertNoReparsePointChain(pluginDir, ResolveInstallChainStopRoot(pluginDir));
                Directory.CreateDirectory(pluginDir);
                TryCleanupLegacySiblingPluginDir(pluginDir, (m) => report(46, m));
            }

            RestoreUserConfigBackupIfNeeded(installDir, pluginDir);

            installCfgPath = Path.Combine(installDir, "config.json");
            pluginCfgPath = !string.IsNullOrEmpty(pluginDir) ? Path.Combine(pluginDir, "config.json") : null;
            bool hadInstallCfg = File.Exists(installCfgPath);
            bool hadPluginCfg = !string.IsNullOrEmpty(pluginCfgPath) && File.Exists(pluginCfgPath);
            if (!hadInstallCfg && hadPluginCfg)
            {
                try
                {
                    CopyFileWithRetry(pluginCfgPath, installCfgPath, false);
                    hadInstallCfg = File.Exists(installCfgPath);
                }
                catch (Exception ex)
                {
                    DiagnosticLog.SwallowExpected("install.copy-plugin-cfg", ex);
                }
            }
            else if (hadInstallCfg && hadPluginCfg)
            {
                try
                {
                    if (File.GetLastWriteTimeUtc(pluginCfgPath) > File.GetLastWriteTimeUtc(installCfgPath))
                    {
                        CopyFileWithRetry(pluginCfgPath, installCfgPath, true);
                    }
                }
                catch (Exception ex)
                {
                    DiagnosticLog.SwallowExpected("install.sync-newer-plugin-cfg", ex);
                }
            }
            return hadInstallCfg;
        }

        private static bool StageExtractPayloadAndCopySelf(
            string installDir,
            string pluginDir,
            bool hadInstallCfg,
            string installCfgPath,
            string pluginCfgPath,
            OperationResult result,
            ref string currentStep,
            ref string currentStepLabel,
            ref string currentTargetPath
        )
        {
            currentStep = "extract-payload";
            currentStepLabel = InstallerI18n.Tr("解压部署插件与守护文件", "Extract plugin & watcher files");
            bool preservedConfig = false;
            const string nativePrefix = "native-plugin/";
            InstallManifestInfo installM = null, pluginM = null;
            using (Stream resStream = Assembly.GetExecutingAssembly().GetManifestResourceStream("AGY_PAYLOAD.zip"))
            {
                if (resStream == null) throw new InvalidOperationException(InstallerI18n.Tr("安装包内嵌资源 AGY_PAYLOAD.zip 缺失", "Embedded installer resource AGY_PAYLOAD.zip is missing"));
                using (ZipArchive archive = new ZipArchive(resStream, ZipArchiveMode.Read))
                {
                    InstallManifestHelper.LoadArchiveManifests(archive, out installM, out pluginM);
                    foreach (ZipArchiveEntry entry in archive.Entries)
                    {
                        if (string.IsNullOrEmpty(entry.Name)) continue;
                        string normFull = entry.FullName.Replace('\\', '/');
                        bool isNative = normFull.StartsWith(nativePrefix, StringComparison.OrdinalIgnoreCase);
                        string relPath = isNative ? normFull.Substring(nativePrefix.Length) : normFull;
                        string targetRoot = isNative ? pluginDir : installDir;
                        if (string.IsNullOrEmpty(relPath) || string.IsNullOrEmpty(targetRoot)) continue;

                        string destPath = ResolveSafeZipEntryDestPath(targetRoot, relPath);
                        currentTargetPath = destPath;
                        string parent = Path.GetDirectoryName(destPath);
                        if (!string.IsNullOrEmpty(parent)) { Directory.CreateDirectory(parent); AssertNoReparsePointChain(parent, targetRoot); }
                        uint destTag;
                        if (IsReparsePoint(destPath, out destTag))
                        {
                            throw new InvalidOperationException(InstallerI18n.TrFormat(
                                "检测到目标文件为符号链接或重解析点 [{0}]，已拒绝覆盖: {1}",
                                "Target file is a symbolic link or reparse point [{0}]; overwrite refused: {1}",
                                CdpHelper.DescribeReparseTag(destTag),
                                destPath
                            ));
                        }
                        if (InstallManifestHelper.ShouldSkipProtectedExtract(relPath, isNative, destPath, installM, pluginM, ref preservedConfig)) continue;
                        WriteZipEntryWithRetry(entry, destPath);
                    }
                }
            }
            InstallManifestHelper.CleanupBothDirs(installDir, pluginDir, installM, pluginM, IsReparsePoint, AssertNoReparsePointChain);
            CleanupStaleOldFiles(installDir);
            CleanupStaleOldFiles(pluginDir);
            CleanupStaleRemovedSelfTempFiles();

            if (hadInstallCfg && !string.IsNullOrEmpty(pluginCfgPath) && File.Exists(installCfgPath))
            {
                try { CopyFileWithRetry(installCfgPath, pluginCfgPath, true); }
                catch (Exception ex) { DiagnosticLog.SwallowExpected("install.copy-install-cfg-to-plugin", ex); }
            }
            result.PreservedExistingConfig = preservedConfig;
            result.NativePluginDeployed = !string.IsNullOrEmpty(pluginDir) && File.Exists(Path.Combine(pluginDir, "plugin.json"));

            try
            {
                string selfSrc = Assembly.GetExecutingAssembly().Location;
                string selfDest = Path.Combine(installDir, SelfInstalledExeName);
                if (!string.IsNullOrEmpty(selfSrc) && File.Exists(selfSrc) &&
                    !string.Equals(Path.GetFullPath(selfSrc), Path.GetFullPath(selfDest), StringComparison.OrdinalIgnoreCase))
                {
                    CopyFileWithRetry(selfSrc, selfDest, true);
                }
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("install.copy-self-exe", ex);
            }
            return preservedConfig;
        }

        private static void StageRegisterHostShortcutsAndDaemon(
            InstallerOptions opts,
            string installDir,
            string pluginDir,
            bool preservedConfig,
            AntigravityDetectResult ag,
            OperationResult result,
            Action<int, string> report,
            out int skippedShortcuts,
            out int alreadySetShortcuts,
            ref string currentStep,
            ref string currentStepLabel,
            ref string currentTargetPath
        )
        {
            currentStep = "sync-registry";
            currentStepLabel = InstallerI18n.Tr("注册 Antigravity 插件配置", "Register Antigravity plugin config");
            currentTargetPath = pluginDir ?? "";
            if (!string.IsNullOrEmpty(pluginDir))
            {
                string regReason;
                bool regOk = CdpHelper.SyncHostPluginRegistry(pluginDir, true, out regReason);
                if (!regOk && !string.IsNullOrEmpty(regReason))
                {
                    string warn = InstallerI18n.TrFormat(
                        "[!] 未能自动写入宿主插件注册表（非致命）: {0}",
                        "[!] Could not update host plugin registry automatically (non-fatal): {0}",
                        regReason
                    );
                    result.Warnings.Add(warn);
                    report(60, warn);
                }
            }
            report(62, preservedConfig
                ? InstallerI18n.Tr("已保留本机现有 config.json 用户配置并同步部署本地插件", "Preserved existing config.json and deployed local plugin")
                : InstallerI18n.Tr("已部署本地插件并写入默认配置 config.json", "Deployed local plugin and wrote default config.json"));

            currentStep = "load-manifest";
            currentStepLabel = InstallerI18n.Tr("读取插件清单与配置", "Load plugin manifest & config");
            currentTargetPath = Path.Combine(installDir, "manifest.json");
            PluginManifest manifest = PluginManifest.Load(installDir);
            Dictionary<string, object> activeCfg = CdpHelper.ReadConfig(installDir, manifest);
            result.ConfigSummary = InstallerI18n.TrFormat(
                "语言={0} | 配色={1} | 动效={2} | Omni={3}",
                "Lang={0} | Palette={1} | Motion={2} | Omni={3}",
                activeCfg.ContainsKey("language") ? activeCfg["language"] : "auto",
                activeCfg.ContainsKey("palette") ? activeCfg["palette"] : "obsidian",
                activeCfg.ContainsKey("motionLevel") ? activeCfg["motionLevel"] : "standard",
                activeCfg.ContainsKey("omniModule") ? activeCfg["omniModule"] : "on"
            );

            currentStep = "patch-shortcuts";
            currentStepLabel = InstallerI18n.Tr("维护 Antigravity 快捷方式参数", "Update Antigravity shortcut arguments");
            currentTargetPath = "";
            string shortcutStateDir = !string.IsNullOrEmpty(pluginDir) ? pluginDir : installDir;
            skippedShortcuts = 0;
            alreadySetShortcuts = 0;
            List<string> skippedShortcutPaths = new List<string>();
            try
            {
                result.PatchedShortcuts = CdpHelper.EnsureAntigravityShortcutsOptIn(
                    installDir,
                    GetDefaultInstallDir(),
                    shortcutStateDir,
                    out skippedShortcuts,
                    out alreadySetShortcuts,
                    skippedShortcutPaths,
                    (m) => report(68, m)
                );
                result.SkippedShortcuts = skippedShortcuts;
                if (skippedShortcuts > 0)
                {
                    result.Warnings.Add(InstallerI18n.TrFormat(
                        "已跳过 {0} 个需要管理员权限的系统级快捷方式",
                        "Skipped {0} system shortcut(s) requiring Administrator privileges",
                        skippedShortcuts
                    ));
                }
            }
            catch (Exception scEx)
            {
                string warn = InstallerI18n.TrFormat(
                    "[!] 快捷方式启动参数配置异常（非致命，核心插件已安装）: {0}",
                    "[!] Shortcut configuration warning (non-fatal, core plugin installed): {0}",
                    scEx.Message
                );
                result.Warnings.Add(warn);
                report(68, warn);
            }

            currentStep = "register-autostart";
            currentStepLabel = InstallerI18n.Tr("清理旧版自启与配置卸载入口", "Clean legacy startup & configure uninstall entry");
            currentTargetPath = GetStartupShortcutPath();
            RemoveLegacyStartupShortcut(installDir, (m) => report(72, m));
            if (!opts.NoAutostart)
            {
                report(73, InstallerI18n.Tr("正在配置 Windows 卸载入口（无开机自启）...", "Configuring Windows uninstall entry (no startup shortcut)..."));
                try
                {
                    RegisterUninstallEntry(installDir, manifest.Version);
                }
                catch (Exception regEx)
                {
                    string warn = InstallerI18n.TrFormat(
                        "[!] 写入 Windows 卸载注册表入口被拦截（非致命）: {0}",
                        "[!] Writing Windows Uninstall registry entry blocked (non-fatal): {0}",
                        regEx.Message
                    );
                    result.Warnings.Add(warn);
                    report(74, warn);
                }
            }
            else
            {
                report(73, InstallerI18n.Tr("已按参数跳过卸载注册表注册", "Skipped uninstall registry registration per CLI option"));
            }

            currentStep = "start-native-daemon";
            currentStepLabel = InstallerI18n.Tr("激活本地守护服务", "Start local background daemon");
            currentTargetPath = pluginDir ?? "";
            if (!opts.NoNativeDaemon && result.NativePluginDeployed)
            {
                report(78, InstallerI18n.Tr("正在激活本地插件与后台守护服务...", "Starting local plugin & background daemon..."));
                result.NativeDaemonStarted = CdpHelper.EnsureNativeDaemonRunning(pluginDir, opts.CdpPort, ag.ExePath, (m) => report(80, m));
            }

            currentStep = "stop-watcher-resident";
            currentStepLabel = InstallerI18n.Tr("确保无常驻 Watcher", "Ensure zero resident watcher");
            currentTargetPath = Path.Combine(installDir, WatcherExeName);
            report(84, InstallerI18n.Tr("已切换为按需一次性 Helper 模式（0 开机自启 / 0 后台常驻）。", "Using on-demand one-shot helper mode (no startup shortcut, no resident watcher)."));
        }

        private static bool StageVerifyLiveCdpInjection(
            InstallerOptions opts,
            string pluginDir,
            AntigravityDetectResult ag,
            OperationResult result,
            Action<int, string> report,
            out int? port,
            ref string currentStep,
            ref string currentStepLabel,
            ref string currentTargetPath
        )
        {
            currentStep = "verify-cdp";
            currentStepLabel = InstallerI18n.Tr("检测 Antigravity 实时注入状态", "Verify live Antigravity injection");
            currentTargetPath = "";
            report(90, InstallerI18n.Tr("正在检查 Antigravity Desktop 实时注入状态...", "Checking live Antigravity Desktop injection status..."));
            port = CdpHelper.ReadPort(opts.CdpPort);
            bool cdpReachable = false;
            if (port.HasValue)
            {
                bool checkLoop = result.NativeDaemonStarted || (!string.IsNullOrEmpty(pluginDir) && CdpHelper.IsNativeDaemonAlive(pluginDir));
                int maxAttempts = checkLoop ? 15 : 1;
                for (int attempt = 0; attempt < maxAttempts; attempt++)
                {
                    try
                    {
                        List<CdpPageInfo> pages = CdpHelper.ListPagesAsync(port.Value).GetAwaiter().GetResult();
                        cdpReachable = true;
                        bool daemonAlive = !string.IsNullOrEmpty(pluginDir) && CdpHelper.IsNativeDaemonAlive(pluginDir);
                        if (pages != null && pages.Count > 0 && daemonAlive)
                        {
                            bool allReady = true;
                            List<string> titles = new List<string>();
                            for (int p = 0; p < pages.Count; p++)
                            {
                                titles.Add(RedactSensitiveUrl(CdpHelper.ShortTitle(pages[p])));
                                using (CdpSession s = CdpSession.ConnectAsync(pages[p].WebSocketDebuggerUrl, 2000).GetAwaiter().GetResult())
                                {
                                    object okVal = s.EvaluateAsync("Boolean(window.__agPrism || window.__agClaudeStyle)", false).GetAwaiter().GetResult();
                                    if (!(okVal is bool) || !((bool)okVal))
                                    {
                                        allReady = false;
                                    }
                                }
                            }
                            if (allReady)
                            {
                                result.InjectedPages = titles;
                                break;
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        DiagnosticLog.SwallowExpected("install.verify-cdp", ex);
                        if (!opts.CdpPort.HasValue && attempt >= 1)
                        {
                            if (!ag.IsRunning || CdpHelper.FindBareAntigravityMainProcess() != null)
                            {
                                break;
                            }
                        }
                    }
                    if (attempt + 1 < maxAttempts) Thread.Sleep(350);
                }
            }
            result.CdpPort = cdpReachable ? port : null;
            return cdpReachable;
        }

        private static void StagePopulateInstallSummary(
            InstallerOptions opts,
            OperationResult result,
            bool cdpReachable,
            int? port,
            int skippedShortcuts,
            int alreadySetShortcuts,
            Action<int, string> report
        )
        {
            result.Ok = true;
            if (result.InjectedPages.Count > 0)
            {
                result.Headline = InstallerI18n.TrFormat(
                    "安装成功！已实时激活 {0} 个 Antigravity 窗口",
                    "Installed! Activated {0} Antigravity window(s)",
                    result.InjectedPages.Count
                );
                result.Detail = InstallerI18n.Tr(
                    "已部署本地插件与按需辅助工具（无开机自启、无后台常驻 Watcher），由 Antigravity 本地插件服务自动生效。",
                    "Local plugin and on-demand helper are deployed with no startup shortcut or resident watcher."
                );
                for (int i = 0; i < result.InjectedPages.Count; i++)
                {
                    report(98, InstallerI18n.TrFormat(
                        "已注入窗口: {0}",
                        "Injected window: {0}",
                        result.InjectedPages[i]
                    ));
                }
            }
            else if (cdpReachable && port.HasValue)
            {
                result.Headline = InstallerI18n.Tr(
                    "已安装本地插件！等待 Antigravity 窗口就绪",
                    "Installed! Waiting for Antigravity window"
                );
                result.Detail = InstallerI18n.TrFormat(
                    "已部署本地插件与按需辅助工具（无常驻 Watcher）。检测到调试端口 {0}，窗口就绪后将自动完成激活。",
                    "Local plugin & on-demand helper deployed (no resident watcher). Detected debug port {0}; activation will complete automatically once a window is ready.",
                    port.Value
                );
            }
            else
            {
                BareHostProcessInfo bareHost = !opts.CdpPort.HasValue ? CdpHelper.FindBareAntigravityMainProcess() : null;
                if (bareHost != null)
                {
                    result.BareHostDetected = true;
                    result.Headline = InstallerI18n.Tr(
                        "安装完成！重新打开一次 Antigravity 即可激活界面",
                        "Installed! Reopen Antigravity once to activate"
                    );
                    if (result.PatchedShortcuts == 0 && alreadySetShortcuts == 0 && skippedShortcuts > 0)
                    {
                        result.Detail = InstallerI18n.Tr(
                            "检测到 Antigravity 快捷方式位于系统受保护目录（需管理员权限写入）；核心插件已安装完毕，请以管理员身份运行安装器补齐快捷方式参数或手动追加 --remote-debugging-port=0 后重开 Antigravity。",
                            "Antigravity shortcuts are in a protected folder. Core plugin is installed; run as Administrator or append --remote-debugging-port=0, then reopen Antigravity."
                        );
                    }
                    else
                    {
                        result.Detail = InstallerI18n.Tr(
                            "检测到当前 Antigravity (v2.33.0+) 未开启本地光学桥接端口；桌面与开始菜单快捷方式已自动补齐 --remote-debugging-port=0，重新打开后将自动永久生效。",
                            "Running Antigravity (v2.33.0+) lacks the local CDP bridge. Shortcuts were updated with --remote-debugging-port=0; reopen Antigravity to activate."
                        );
                    }
                }
                else
                {
                    result.Headline = InstallerI18n.Tr(
                        "安装成功！本地插件与按需辅助工具已就绪",
                        "Installed! Local plugin & helper are ready"
                    );
                    if (result.PatchedShortcuts == 0 && alreadySetShortcuts == 0 && skippedShortcuts > 0)
                    {
                        result.Detail = InstallerI18n.TrFormat(
                            "核心插件已就绪（无开机自启、无常驻 Watcher）；但有 {0} 个系统级快捷方式需要管理员权限才能写入 --remote-debugging-port=0，请以管理员身份运行一次或手动补充启动参数。",
                            "Core plugin is ready (no startup shortcut or resident watcher), but {0} system shortcut(s) need Administrator rights for --remote-debugging-port=0. Run as Administrator or add the flag manually.",
                            skippedShortcuts
                        );
                    }
                    else
                    {
                        result.Detail = InstallerI18n.Tr(
                            "当前未检测到运行中的 Antigravity Desktop；本地插件与快捷方式已就绪（无开机自启、无常驻 Watcher），打开 Antigravity 后自动生效。",
                            "Antigravity Desktop is not running. Local plugin & shortcuts are ready (no startup shortcut or resident watcher) and activate on launch."
                        );
                    }
                }
            }
            report(100, result.Headline);
        }

        public static OperationResult RunInstall(InstallerOptions opts, Action<int, string> progress)
        {
            string currentStep = "validate-paths";
            string currentStepLabel = InstallerI18n.Tr("校验安装路径", "Validate install paths");
            string currentTargetPath = "";
            try
            {
                OperationResult result = new OperationResult();
                result.Mode = "install";
                Action<int, string> report = (pct, msg) =>
                {
                    if (progress != null) progress(pct, msg);
                };

                string installDir;
                string pluginDir;
                AntigravityDetectResult ag;
                StageValidatePathsAndStopLegacy(
                    opts, result, report,
                    out installDir, out pluginDir, out ag,
                    ref currentStep, ref currentStepLabel, ref currentTargetPath
                );

                string installCfgPath;
                string pluginCfgPath;
                bool hadInstallCfg = StagePrepareDirsAndSyncConfig(
                    installDir, pluginDir, report,
                    out installCfgPath, out pluginCfgPath,
                    ref currentStep, ref currentStepLabel, ref currentTargetPath
                );

                bool preservedConfig = StageExtractPayloadAndCopySelf(
                    installDir, pluginDir, hadInstallCfg, installCfgPath, pluginCfgPath, result,
                    ref currentStep, ref currentStepLabel, ref currentTargetPath
                );

                int skippedShortcuts;
                int alreadySetShortcuts;
                StageRegisterHostShortcutsAndDaemon(
                    opts, installDir, pluginDir, preservedConfig, ag, result, report,
                    out skippedShortcuts, out alreadySetShortcuts,
                    ref currentStep, ref currentStepLabel, ref currentTargetPath
                );

                int? port;
                bool cdpReachable = StageVerifyLiveCdpInjection(
                    opts, pluginDir, ag, result, report,
                    out port,
                    ref currentStep, ref currentStepLabel, ref currentTargetPath
                );

                StagePopulateInstallSummary(opts, result, cdpReachable, port, skippedShortcuts, alreadySetShortcuts, report);
                return result;
            }
            catch (InstallerStepException)
            {
                throw;
            }
            catch (Exception ex)
            {
                throw new InstallerStepException(
                    currentStep,
                    currentStepLabel,
                    currentTargetPath,
                    BuildFailureHint(ex, currentStep),
                    ex.Message,
                    ex
                );
            }
        }
    }
}
