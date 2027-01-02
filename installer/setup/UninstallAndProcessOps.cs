using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.Win32;

namespace AgyClaudeStyle.Installer
{
    internal static partial class InstallerCore
    {
        private const string FallbackSwarmI18nRemoveExpression =
            "(() => { try { window.__agPrismSwarmI18n && window.__agPrismSwarmI18n.destroy && window.__agPrismSwarmI18n.destroy(); } catch {} try { document.documentElement && document.documentElement.removeAttribute && document.documentElement.removeAttribute('data-ag-prism-swarm-i18n'); } catch {} try { delete window.__agPrismSwarmI18n; } catch {} try { delete globalThis.__agPrismSwarmI18n; } catch {} try { delete window.__agPrismSwarmI18nFactory; } catch {} try { delete globalThis.__agPrismSwarmI18nFactory; } catch {} return { ok: true, status: 'off' }; })()";

        private static readonly Regex SensitiveUrlQueryRegex =
            new Regex(
                @"([?&](?:token|auth|signature|key|secret|csrf|_workstationAccessToken|_cloudshellAccessToken)=)[^&\s#""']+",
                RegexOptions.IgnoreCase | RegexOptions.Compiled
            );

        private static readonly Regex SensitiveUrlFragmentRegex =
            new Regex(
                @"#([^\s""'<>]+)",
                RegexOptions.Compiled
            );

        private static readonly Regex BootstrapFragmentParamRegex =
            new Regex(
                @"(^|&)t=[^&]+",
                RegexOptions.IgnoreCase | RegexOptions.Compiled
            );

        private static readonly Regex SwarmSidecarHostRegex =
            new Regex(
                @"^swarm--swarm_board-\d+$",
                RegexOptions.Compiled
            );

        private static string RedactSensitiveUrl(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            string redacted = SensitiveUrlQueryRegex.Replace(raw, "$1<REDACTED>");
            return SensitiveUrlFragmentRegex.Replace(
                redacted,
                m => "#" + BootstrapFragmentParamRegex.Replace(m.Groups[1].Value, "$1t=<REDACTED>")
            );
        }

        private static bool IsSwarmSidecarUrl(string rawUrl)
        {
            if (string.IsNullOrWhiteSpace(rawUrl)) return false;
            try
            {
                Uri u = new Uri(rawUrl.Trim());
                if (!string.Equals(u.Scheme, "plugin", StringComparison.OrdinalIgnoreCase)) return false;
                if (!SwarmSidecarHostRegex.IsMatch(u.Host ?? "")) return false;
                if (!u.IsDefaultPort && u.Port >= 0) return false;
                if (!string.IsNullOrEmpty(u.UserInfo)) return false;
                if (!string.Equals(u.AbsolutePath, "/", StringComparison.Ordinal)) return false;
                return true;
            }
            catch
            {
                return false;
            }
        }

        private static async Task<List<CdpPageInfo>> ListSwarmTargetsAsync(int port)
        {
            List<CdpPageInfo> res = new List<CdpPageInfo>();
            using (System.Net.Http.HttpClient http = new System.Net.Http.HttpClient())
            {
                http.Timeout = TimeSpan.FromMilliseconds(2000);
                string url = string.Format("http://127.0.0.1:{0}/json/list", port);
                string json = await http.GetStringAsync(url).ConfigureAwait(false);
                List<object> targets = MiniJson.ParseArray(json);
                if (targets == null) return res;
                for (int i = 0; i < targets.Count; i++)
                {
                    Dictionary<string, object> t = targets[i] as Dictionary<string, object>;
                    if (t == null) continue;
                    string type = t.ContainsKey("type") ? (t["type"] as string ?? "") : "";
                    string wsUrl = t.ContainsKey("webSocketDebuggerUrl") ? (t["webSocketDebuggerUrl"] as string ?? "") : "";
                    string pageUrl = t.ContainsKey("url") ? (t["url"] as string ?? "") : "";
                    string title = t.ContainsKey("title") ? (t["title"] as string ?? "") : "";
                    if ((string.Equals(type, "iframe", StringComparison.OrdinalIgnoreCase) ||
                         string.Equals(type, "page", StringComparison.OrdinalIgnoreCase)) &&
                        !string.IsNullOrEmpty(wsUrl) &&
                        IsSwarmSidecarUrl(pageUrl))
                    {
                        CdpPageInfo info = new CdpPageInfo();
                        info.Id = t.ContainsKey("id") ? (t["id"] as string ?? wsUrl) : wsUrl;
                        info.Title = RedactSensitiveUrl(string.IsNullOrEmpty(title) ? pageUrl : title);
                        info.Url = RedactSensitiveUrl(pageUrl);
                        info.WebSocketDebuggerUrl = wsUrl;
                        res.Add(info);
                    }
                }
            }
            return res;
        }

        private static void SafeDeleteFileNoReparsePoint(string filePath)
        {
            if (string.IsNullOrEmpty(filePath) || !File.Exists(filePath) || IsReparsePoint(filePath)) return;
            try { File.Delete(filePath); }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("uninstall.delete-file", ex); }
        }

        private static void PurgeUserPluginData(string pluginDir)
        {
            // 绝对红线：严禁触碰 conversations_archive、Antigravity-Spark、prism-knowledge-space
            string hostCfgDir = CdpHelper.ResolveHostGeminiConfigDir(pluginDir);
            string geminiRoot = !string.IsNullOrEmpty(hostCfgDir) ? Path.GetDirectoryName(hostCfgDir) : null;
            Action<string, string> delProtectedDir = (dir, stopRoot) =>
            {
                if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir) || IsDangerousRootPath(dir)) return;
                try { AssertNoReparsePointChain(dir, stopRoot); SafeDeleteDirectory(dir); }
                catch (Exception ex) { DiagnosticLog.SwallowExpected("uninstall.purge-dir", ex); }
            };
            if (!string.IsNullOrEmpty(hostCfgDir) && Directory.Exists(hostCfgDir) && !CdpHelper.IsUnsafeDirectoryChain(hostCfgDir))
            {
                // SSOT: GeneratedSsot.PurgeDataFiles (generated from src/platform/install-manifest.cjs; includes obsidian-prism-thought.json, obsidian-prism-storage-guard-state.json, obsidian-prism-drafts.json, obsidian-prism-mascot-bond.json)
                foreach (string f in GeneratedSsot.PurgeDataFiles) SafeDeleteFileNoReparsePoint(Path.Combine(hostCfgDir, f));
                try { foreach (string f in Directory.GetFiles(hostCfgDir, "obsidian-prism-sidebar.json.v1*.bak")) SafeDeleteFileNoReparsePoint(f); } catch { }

                string sidecarPluginDir = !string.IsNullOrEmpty(geminiRoot) ? Path.Combine(geminiRoot, "antigravity", "sidecar_data", "obsidian-prism") : null;
                string envTel = Environment.GetEnvironmentVariable("AG_PRISM_TELEMETRY_DIR");
                string telemetryDir = null, telStopRoot = geminiRoot;
                if (!string.IsNullOrEmpty(envTel) && !string.IsNullOrEmpty(envTel.Trim()))
                {
                    string matchedTelRoot;
                    if (IsAllowedTelemetryOverrideDir(envTel, geminiRoot, out matchedTelRoot))
                    {
                        telemetryDir = NormalizeDirPath(envTel.Trim());
                        telStopRoot = matchedTelRoot;
                    }
                }
                else if (!string.IsNullOrEmpty(sidecarPluginDir)) telemetryDir = Path.Combine(sidecarPluginDir, "telemetry");
                delProtectedDir(telemetryDir, telStopRoot);

                string envAddons = Environment.GetEnvironmentVariable("AG_PRISM_ADDONS_DIR");
                string addonsDir = null, addonsStopRoot = geminiRoot;
                if (!string.IsNullOrEmpty(envAddons) && !string.IsNullOrEmpty(envAddons.Trim()))
                {
                    string matchedAddonsRoot;
                    if (IsAllowedAddonsOverrideDir(envAddons, geminiRoot, out matchedAddonsRoot)) { addonsDir = NormalizeDirPath(envAddons.Trim()); addonsStopRoot = matchedAddonsRoot; }
                }
                else if (!string.IsNullOrEmpty(sidecarPluginDir)) addonsDir = Path.Combine(sidecarPluginDir, "addons");
                delProtectedDir(addonsDir, addonsStopRoot);

                if (!string.IsNullOrEmpty(sidecarPluginDir) && Directory.Exists(sidecarPluginDir) && !IsDangerousRootPath(sidecarPluginDir) && !IsReparsePoint(sidecarPluginDir))
                {
                    try
                    {
                        AssertNoReparsePointChain(sidecarPluginDir, geminiRoot);
                        foreach (string f in new string[] { "obsidian-prism-wallpaper.json", "obsidian-prism-we-props.json", ".bundle-cache.json" }) SafeDeleteFileNoReparsePoint(Path.Combine(sidecarPluginDir, f));
                        foreach (string cf in Directory.GetFiles(sidecarPluginDir, "*-cache.json")) SafeDeleteFileNoReparsePoint(cf);
                        foreach (string d in new string[] { "dlc", "we-scene-props", ".bundle-cache" }) delProtectedDir(Path.Combine(sidecarPluginDir, d), sidecarPluginDir);
                    }
                    catch (Exception ex) { DiagnosticLog.SwallowExpected("uninstall.purge-sidecar-data", ex); }
                }
            }

            string envUsageCache = Environment.GetEnvironmentVariable("PRISM_USAGE_CACHE_PATH");
            string usageCacheStopRoot;
            if (IsAllowedUsageCacheOverrideFile(envUsageCache, hostCfgDir, geminiRoot, out usageCacheStopRoot))
            {
                try
                {
                    string overrideFile = Path.GetFullPath(envUsageCache.Trim());
                    string overrideParent = Path.GetDirectoryName(overrideFile);
                    if (!string.IsNullOrEmpty(overrideParent) && Directory.Exists(overrideParent))
                    {
                        AssertNoReparsePointChain(overrideParent, ResolveInstallChainStopRoot(overrideParent));
                        SafeDeleteFileNoReparsePoint(overrideFile);
                        SafeDeleteFileNoReparsePoint(overrideFile + ".wal.jsonl");
                    }
                }
                catch (Exception ex) { DiagnosticLog.SwallowExpected("uninstall.purge-usage-override", ex); }
            }
        }

        private static void LoadUninstallExpressions(string installDir, out string removeExpr, out string swarmRemoveExpr)
        {
            removeExpr = null;
            swarmRemoveExpr = null;
            string manifestPath = Path.Combine(installDir, "manifest.json");
            if (File.Exists(manifestPath))
            {
                try { removeExpr = PluginManifest.Load(installDir).RemoveExpression; }
                catch (Exception ex) { DiagnosticLog.SwallowExpected("uninstall.load-disk-manifest", ex); }
                try
                {
                    Dictionary<string, object> rawDisk = MiniJson.ParseObject(File.ReadAllText(manifestPath, Encoding.UTF8));
                    if (rawDisk != null && rawDisk.ContainsKey("swarmI18nRemoveExpression"))
                    {
                        swarmRemoveExpr = rawDisk["swarmI18nRemoveExpression"] as string;
                    }
                }
                catch (Exception ex) { DiagnosticLog.SwallowExpected("uninstall.load-disk-swarm-expr", ex); }
            }
            if (string.IsNullOrEmpty(removeExpr) || string.IsNullOrEmpty(swarmRemoveExpr))
            {
                try
                {
                    using (Stream resStream = Assembly.GetExecutingAssembly().GetManifestResourceStream("AGY_PAYLOAD.zip"))
                    using (ZipArchive archive = new ZipArchive(resStream, ZipArchiveMode.Read))
                    {
                        ZipArchiveEntry entry = archive.GetEntry("manifest.json");
                        if (entry != null)
                        {
                            using (StreamReader sr = new StreamReader(entry.Open(), Encoding.UTF8))
                            {
                                Dictionary<string, object> raw = MiniJson.ParseObject(sr.ReadToEnd());
                                if (string.IsNullOrEmpty(removeExpr) && raw.ContainsKey("removeExpression"))
                                {
                                    removeExpr = raw["removeExpression"] as string;
                                }
                                if (string.IsNullOrEmpty(swarmRemoveExpr) && raw.ContainsKey("swarmI18nRemoveExpression"))
                                {
                                    swarmRemoveExpr = raw["swarmI18nRemoveExpression"] as string;
                                }
                            }
                        }
                    }
                }
                catch (Exception ex) { DiagnosticLog.SwallowExpected("uninstall.load-embedded-manifest", ex); }
            }
            if (string.IsNullOrEmpty(swarmRemoveExpr))
            {
                swarmRemoveExpr = FallbackSwarmI18nRemoveExpression;
            }
        }

        private static void TeardownRunningCdpPages(int? port, string removeExpr, string swarmRemoveExpr, OperationResult result, Action<int, string> report)
        {
            if (port.HasValue && !string.IsNullOrEmpty(removeExpr))
            {
                try
                {
                    List<CdpPageInfo> pages = CdpHelper.ListPagesAsync(port.Value).GetAwaiter().GetResult();
                    for (int i = 0; i < pages.Count; i++)
                    {
                        try
                        {
                            using (CdpSession s = CdpSession.ConnectAsync(pages[i].WebSocketDebuggerUrl, 3000).GetAwaiter().GetResult())
                            {
                                s.EvaluateAsync(removeExpr, false).GetAwaiter().GetResult();
                                string title = RedactSensitiveUrl(CdpHelper.ShortTitle(pages[i]));
                                result.InjectedPages.Add(title);
                                report(55, InstallerI18n.TrFormat("已恢复原生界面: {0}", "Restored native UI: {0}", title));
                            }
                        }
                        catch (Exception ex) { DiagnosticLog.SwallowExpected("uninstall.cdp-page-remove", ex); }
                    }
                }
                catch (Exception ex) { DiagnosticLog.SwallowExpected("uninstall.cdp-list-pages", ex); }
            }
            if (port.HasValue && !string.IsNullOrEmpty(swarmRemoveExpr))
            {
                try
                {
                    List<CdpPageInfo> swarmTargets = ListSwarmTargetsAsync(port.Value).GetAwaiter().GetResult();
                    for (int i = 0; i < swarmTargets.Count; i++)
                    {
                        try
                        {
                            using (CdpSession s = CdpSession.ConnectAsync(swarmTargets[i].WebSocketDebuggerUrl, 2000).GetAwaiter().GetResult())
                            {
                                s.EvaluateAsync(swarmRemoveExpr, false).GetAwaiter().GetResult();
                                string title = RedactSensitiveUrl(CdpHelper.ShortTitle(swarmTargets[i]));
                                report(62, InstallerI18n.TrFormat("已恢复原生 Swarm 面板: {0}", "Restored native Swarm pane: {0}", title));
                            }
                        }
                        catch (Exception ex) { DiagnosticLog.SwallowExpected("uninstall.cdp-swarm-remove", ex); }
                    }
                }
                catch (Exception ex) { DiagnosticLog.SwallowExpected("uninstall.cdp-list-swarm", ex); }
            }
        }

        public static OperationResult RunUninstall(InstallerOptions opts, Action<int, string> progress)
        {
            OperationResult result = new OperationResult();
            result.Mode = "uninstall";
            string installDir = NormalizeDirPath(string.IsNullOrEmpty(opts.InstallDir) ? GetDefaultInstallDir() : opts.InstallDir);
            string pluginDir = ResolveNativePluginDir(opts, installDir);
            if (IsDangerousRootPath(installDir))
            {
                throw new InvalidOperationException(InstallerI18n.TrFormat(
                    "已拒绝在受保护的系统或用户根目录执行卸载: {0}",
                    "Refused to uninstall from protected system or user root directory: {0}",
                    installDir
                ));
            }
            if (!string.IsNullOrEmpty(pluginDir) && IsDangerousRootPath(pluginDir))
            {
                throw new InvalidOperationException(InstallerI18n.TrFormat(
                    "已拒绝在受保护的系统或用户根目录执行插件目录卸载: {0}",
                    "Refused to uninstall plugin from protected system or user root directory: {0}",
                    pluginDir
                ));
            }
            result.InstallDir = installDir;
            result.PluginDir = pluginDir;

            Action<int, string> report = (pct, msg) =>
            {
                if (progress != null) progress(pct, msg);
            };

            report(15, InstallerI18n.Tr("正在停止后台守护进程...", "Stopping background watcher processes..."));
            StopWatcherInDir(installDir, (m) => report(25, m));
            StopNativeDaemonInDir(pluginDir, (m) => report(30, m));

            report(40, InstallerI18n.Tr("正在通过 CDP 清理运行中的 Antigravity Desktop 界面...", "Cleaning up injected UI in running Antigravity windows via CDP..."));
            int? port = CdpHelper.ReadPort(opts.CdpPort);
            result.CdpPort = port;
            string removeExpr;
            string swarmRemoveExpr;
            LoadUninstallExpressions(installDir, out removeExpr, out swarmRemoveExpr);
            TeardownRunningCdpPages(port, removeExpr, swarmRemoveExpr, result, report);

            report(70, InstallerI18n.Tr("正在还原快捷方式并移除开机自启与卸载注册表项...", "Restoring shortcuts and removing autostart & uninstall registry entries..."));
            result.RestoredShortcuts = CdpHelper.RestoreAntigravityShortcutsOptIn(
                installDir,
                GetDefaultInstallDir(),
                !string.IsNullOrEmpty(pluginDir) ? pluginDir : installDir,
                (m) => report(72, m)
            );
            bool isDefaultInstall = string.Equals(
                NormalizeDirPath(installDir),
                NormalizeDirPath(GetDefaultInstallDir()),
                StringComparison.OrdinalIgnoreCase
            );
            try
            {
                string lnk = GetStartupShortcutPath();
                if (File.Exists(lnk) && !IsReparsePoint(lnk))
                {
                    string lnkWork = ReadShortcutWorkingDir(lnk);
                    if (isDefaultInstall || (!string.IsNullOrEmpty(lnkWork) &&
                        string.Equals(NormalizeDirPath(lnkWork), NormalizeDirPath(installDir), StringComparison.OrdinalIgnoreCase)))
                    {
                        CdpHelper.ClearReadOnlyAndHiddenAttributes(lnk);
                        File.Delete(lnk);
                    }
                }
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("uninstall.remove-startup-lnk", ex); }
            try
            {
                using (RegistryKey regKey = Registry.CurrentUser.OpenSubKey(UninstallRegSubKey))
                {
                    if (regKey != null)
                    {
                        string regLoc = regKey.GetValue("InstallLocation") as string;
                        if (isDefaultInstall || (!string.IsNullOrEmpty(regLoc) &&
                            string.Equals(NormalizeDirPath(regLoc), NormalizeDirPath(installDir), StringComparison.OrdinalIgnoreCase)))
                        {
                            regKey.Close();
                            Registry.CurrentUser.DeleteSubKeyTree(UninstallRegSubKey, false);
                        }
                    }
                }
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("uninstall.delete-reg-key", ex); }

            if (!opts.PurgeData)
            {
                BackupUserConfigBeforeUninstall(installDir, pluginDir);
            }

            if (!string.IsNullOrEmpty(pluginDir))
            {
                CdpHelper.SyncHostPluginRegistry(pluginDir, false);
            }

            if (!string.IsNullOrEmpty(pluginDir) && Directory.Exists(pluginDir))
            {
                report(80, InstallerI18n.TrFormat("正在清理本地插件目录: {0}", "Removing local plugin directory: {0}", pluginDir));
                try
                {
                    AssertNoReparsePointChain(pluginDir, ResolveInstallChainStopRoot(pluginDir));
                    InstallManifestHelper.UninstallDirPreservingUserAssets(pluginDir, opts.PurgeData, IsReparsePoint, SafeDeleteDirectory);
                }
                catch (Exception ex) { DiagnosticLog.SwallowExpected("uninstall.remove-plugin-dir", ex); }
            }

            report(85, InstallerI18n.TrFormat("正在清理安装目录: {0}", "Removing install directory: {0}", installDir));
            string selfExe = Assembly.GetExecutingAssembly().Location;
            string installDirPrefix = NormalizeDirPath(installDir).TrimEnd('\\', '/').ToLowerInvariant() + "\\";
            bool runningInsideInstallDir = !string.IsNullOrEmpty(selfExe) &&
                Path.GetFullPath(selfExe).ToLowerInvariant().StartsWith(installDirPrefix, StringComparison.Ordinal);

            if (Directory.Exists(installDir))
            {
                if (!runningInsideInstallDir)
                {
                    try
                    {
                        AssertNoReparsePointChain(installDir, ResolveInstallChainStopRoot(installDir));
                        SafeDeleteDirectory(installDir);
                    }
                    catch (Exception ex) { DiagnosticLog.SwallowExpected("uninstall.remove-install-dir", ex); }
                }
                else
                {
                    if (IsDangerousRootPath(installDir))
                    {
                        throw new InvalidOperationException(InstallerI18n.TrFormat(
                            "已拒绝清理受保护的系统或用户根目录: {0}",
                            "Refused to clean protected system or user root directory: {0}",
                            installDir
                        ));
                    }
                    AssertNoReparsePointChain(installDir, ResolveInstallChainStopRoot(installDir));
                    CleanInstallDirKeepingSelfExe(installDir, Path.GetFullPath(selfExe));
                    result.SelfDeleteScheduled = true;
                }
            }

            if (opts.PurgeData)
            {
                report(92, InstallerI18n.Tr("正在清除插件配置与遥测缓存...", "Purging plugin configuration and telemetry cache..."));
                PurgeUserPluginData(pluginDir);
            }

            result.Ok = true;
            result.Headline = InstallerI18n.Tr(
                "已卸载并恢复 Antigravity Desktop 原生界面",
                "Uninstalled & restored native Antigravity UI"
            );
            result.Detail = result.InjectedPages.Count > 0
                ? InstallerI18n.TrFormat(
                    "已停止守护、移除自启，并立即还原了 {0} 个打开的窗口。",
                    "Stopped watcher, removed autostart, and immediately restored {0} open window(s).",
                    result.InjectedPages.Count
                )
                : InstallerI18n.Tr(
                    "已停止守护、移除开机自启并清理安装文件。",
                    "Stopped watcher, removed autostart, and cleaned up installation files."
                );
            report(100, result.Headline);
            return result;
        }

        private const uint MOVEFILE_DELAY_UNTIL_REBOOT = 0x00000004;
        private const string RemovedSelfTempPrefix = "obsidian-prism-removed-";
        private const string HiddenRemovedSelfTempPrefix = ".obsidian-prism-removed-";
        private const string PendingCleanupManifestName = "obsidian-prism-pending-cleanup.txt";

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool MoveFileExW(string lpExistingFileName, string lpNewFileName, uint dwFlags);

        private static bool IsSafeRemovedSelfTempFilePath(string filePath)
        {
            if (string.IsNullOrEmpty(filePath)) return false;
            try
            {
                string name = Path.GetFileName(filePath);
                if (string.IsNullOrEmpty(name) || name.Length > 128) return false;
                if (!name.EndsWith(".tmp", StringComparison.OrdinalIgnoreCase)) return false;
                bool hasPrefix = name.StartsWith(RemovedSelfTempPrefix, StringComparison.OrdinalIgnoreCase) ||
                                 name.StartsWith(HiddenRemovedSelfTempPrefix, StringComparison.OrdinalIgnoreCase);
                if (!hasPrefix) return false;
                return !IsReparsePoint(filePath);
            }
            catch
            {
                return false;
            }
        }

        public static string ResolveSameVolumeMoveTarget(string selfExeFullPath, string safeInstallDir, string tempDir)
        {
            if (string.IsNullOrEmpty(selfExeFullPath) || string.IsNullOrEmpty(safeInstallDir)) return null;
            string selfRoot = Path.GetPathRoot(selfExeFullPath);
            if (string.IsNullOrEmpty(selfRoot)) return null;

            string token = Process.GetCurrentProcess().Id + "-" + Guid.NewGuid().ToString("N") + ".tmp";
            if (!string.IsNullOrEmpty(tempDir) && Directory.Exists(tempDir) && !IsReparsePoint(tempDir))
            {
                string tempRoot = Path.GetPathRoot(Path.GetFullPath(tempDir));
                if (!string.IsNullOrEmpty(tempRoot) &&
                    string.Equals(selfRoot, tempRoot, StringComparison.OrdinalIgnoreCase))
                {
                    return Path.Combine(tempDir, RemovedSelfTempPrefix + token);
                }
            }

            // 跨盘符降级：移至同卷父目录隐藏临时文件，确保普通用户权限下也能立即同步删净安装目录
            string parentDir = Path.GetDirectoryName(safeInstallDir.TrimEnd('\\', '/'));
            if (!string.IsNullOrEmpty(parentDir) && Directory.Exists(parentDir) && !IsReparsePoint(parentDir))
            {
                string parentRoot = Path.GetPathRoot(Path.GetFullPath(parentDir));
                if (!string.IsNullOrEmpty(parentRoot) &&
                    string.Equals(selfRoot, parentRoot, StringComparison.OrdinalIgnoreCase))
                {
                    return Path.Combine(parentDir, HiddenRemovedSelfTempPrefix + token);
                }
            }
            return null;
        }

        private static void RecordPendingRemovedSelfTempFile(string tempDir, string movedPath)
        {
            if (string.IsNullOrEmpty(tempDir) || string.IsNullOrEmpty(movedPath)) return;
            try
            {
                if (!Directory.Exists(tempDir) || IsReparsePoint(tempDir)) return;
                string manifestPath = Path.Combine(tempDir, PendingCleanupManifestName);
                if (IsReparsePoint(manifestPath)) return;
                File.AppendAllText(manifestPath, movedPath + "\n", new UTF8Encoding(false));
            }
            catch { }
        }

        private static void CleanupStaleRemovedSelfTempFiles()
        {
            try
            {
                string tempDir = Path.GetTempPath();
                if (string.IsNullOrEmpty(tempDir) || !Directory.Exists(tempDir) || IsReparsePoint(tempDir)) return;
                string[] staleFiles = Directory.GetFiles(tempDir, RemovedSelfTempPrefix + "*.tmp", SearchOption.TopDirectoryOnly);
                for (int i = 0; i < staleFiles.Length; i++)
                {
                    string fp = staleFiles[i];
                    if (!IsSafeRemovedSelfTempFilePath(fp)) continue;
                    try
                    {
                        CdpHelper.ClearReadOnlyAndHiddenAttributes(fp);
                        File.Delete(fp);
                    }
                    catch { }
                }

                string manifestPath = Path.Combine(tempDir, PendingCleanupManifestName);
                if (File.Exists(manifestPath) && !IsReparsePoint(manifestPath))
                {
                    string[] lines = File.ReadAllLines(manifestPath, Encoding.UTF8);
                    List<string> remaining = new List<string>();
                    for (int i = 0; i < lines.Length; i++)
                    {
                        string fp = (lines[i] ?? "").Trim();
                        if (fp.Length == 0 || !IsSafeRemovedSelfTempFilePath(fp)) continue;
                        if (!File.Exists(fp)) continue;
                        try
                        {
                            CdpHelper.ClearReadOnlyAndHiddenAttributes(fp);
                            File.Delete(fp);
                        }
                        catch
                        {
                            if (File.Exists(fp)) remaining.Add(fp);
                        }
                    }
                    if (remaining.Count == 0)
                    {
                        try { File.Delete(manifestPath); } catch { }
                    }
                    else
                    {
                        try { File.WriteAllLines(manifestPath, remaining.ToArray(), new UTF8Encoding(false)); } catch { }
                    }
                }
            }
            catch { }
        }

        public static void ScheduleSelfDeleteIfNeeded(string installDir)
        {
            string selfExe = Assembly.GetExecutingAssembly().Location;
            if (string.IsNullOrEmpty(selfExe) || !File.Exists(selfExe) || IsReparsePoint(selfExe)) return;
            string safeInstallDir = (!string.IsNullOrEmpty(installDir) && !IsDangerousRootPath(installDir))
                ? NormalizeDirPath(installDir)
                : string.Empty;
            if (string.IsNullOrEmpty(safeInstallDir) || IsReparsePoint(safeInstallDir)) return;

            string selfFull = Path.GetFullPath(selfExe);
            string installPrefix = safeInstallDir.TrimEnd('\\', '/') + "\\";
            if (!selfFull.StartsWith(installPrefix, StringComparison.OrdinalIgnoreCase)) return;

            // 纯原生无子进程清理：先切离安装目录并把运行中的自身同卷移至临时文件，再立即同步删空安装目录（零脚本宿主）
            string tempDir = Path.GetTempPath();
            try
            {
                if (!string.IsNullOrEmpty(tempDir) && Directory.Exists(tempDir))
                {
                    Environment.CurrentDirectory = tempDir;
                }
            }
            catch { }

            CleanupStaleRemovedSelfTempFiles();

            bool movedOut = false;
            bool movedOutsideTemp = false;
            string movedTemp = null;
            try
            {
                movedTemp = ResolveSameVolumeMoveTarget(selfFull, safeInstallDir, tempDir);
                if (!string.IsNullOrEmpty(movedTemp) && !File.Exists(movedTemp) && !IsReparsePoint(movedTemp))
                {
                    CdpHelper.ClearReadOnlyAndHiddenAttributes(selfFull);
                    File.Move(selfFull, movedTemp);
                    movedOut = true;
                    string movedDir = Path.GetDirectoryName(movedTemp) ?? "";
                    movedOutsideTemp = string.IsNullOrEmpty(tempDir) ||
                        !string.Equals(
                            NormalizeDirPath(movedDir),
                            NormalizeDirPath(tempDir),
                            StringComparison.OrdinalIgnoreCase
                        );
                    if (movedOutsideTemp)
                    {
                        try
                        {
                            File.SetAttributes(movedTemp, FileAttributes.Hidden | FileAttributes.Temporary);
                        }
                        catch { }
                        RecordPendingRemovedSelfTempFile(tempDir, movedTemp);
                    }
                }
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("uninstall.self-move", ex); }

            if (movedOut)
            {
                try
                {
                    SafeDeleteDirectory(safeInstallDir);
                }
                catch { }
                try
                {
                    if (!string.IsNullOrEmpty(movedTemp) && File.Exists(movedTemp))
                    {
                        MoveFileExW(movedTemp, null, MOVEFILE_DELAY_UNTIL_REBOOT);
                    }
                }
                catch { }
                return;
            }

            // 极端只读跨卷兜底：标记系统重启清理，绝不派生脚本或命令行子进程
            try
            {
                MoveFileExW(selfFull, null, MOVEFILE_DELAY_UNTIL_REBOOT);
                MoveFileExW(safeInstallDir, null, MOVEFILE_DELAY_UNTIL_REBOOT);
            }
            catch { }
        }
    }
}
