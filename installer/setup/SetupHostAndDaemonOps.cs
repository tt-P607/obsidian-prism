using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using Microsoft.Win32;

namespace AgyClaudeStyle.Installer
{
    internal static partial class InstallerCore
    {
        public static bool MatchesExactCommandPath(string normalizedCmd, string exactPath)
        {
            if (string.IsNullOrEmpty(normalizedCmd) || string.IsNullOrEmpty(exactPath)) return false;
            int idx = 0;
            while (idx <= normalizedCmd.Length - exactPath.Length)
            {
                int found = normalizedCmd.IndexOf(exactPath, idx, StringComparison.Ordinal);
                if (found < 0) return false;
                bool leftOk = (found == 0);
                if (!leftOk)
                {
                    char prev = normalizedCmd[found - 1];
                    leftOk = char.IsWhiteSpace(prev) || prev == '"' || prev == '\'' || prev == '=';
                }
                int afterIdx = found + exactPath.Length;
                bool rightOk = (afterIdx == normalizedCmd.Length);
                if (!rightOk)
                {
                    char next = normalizedCmd[afterIdx];
                    rightOk = char.IsWhiteSpace(next) || next == '"' || next == '\'' || next == ',' || next == ';';
                }
                if (leftOk && rightOk) return true;
                idx = found + 1;
            }
            return false;
        }

        public static bool IsExactOrphanDaemonCommand(string rawCmd, string pluginDir, bool isAntigravityMainBinary, bool hasMainWindow)
        {
            if (string.IsNullOrEmpty(rawCmd) || string.IsNullOrEmpty(pluginDir)) return false;
            string normPlugin = NormalizeDirPath(pluginDir).Replace('\\', '/').TrimEnd('/').ToLowerInvariant();
            if (string.IsNullOrEmpty(normPlugin)) return false;
            string cmd = rawCmd.Replace('\\', '/').ToLowerInvariant();
            if (cmd.Contains("--type=")) return false;

            bool matchesExactEntry =
                MatchesExactCommandPath(cmd, normPlugin + "/sidecars/daemon/boot.mjs") ||
                MatchesExactCommandPath(cmd, normPlugin + "/daemon/boot.mjs") ||
                MatchesExactCommandPath(cmd, normPlugin + "/sidecars/daemon/main.mjs") ||
                MatchesExactCommandPath(cmd, normPlugin + "/daemon/main.mjs") ||
                MatchesExactCommandPath(cmd, normPlugin + "/watch.js");
            if (!matchesExactEntry) return false;

            if (isAntigravityMainBinary)
            {
                if (hasMainWindow) return false;
                bool hasDaemonFeature =
                    cmd.Contains("--root ") ||
                    cmd.Contains("sidecar_sdk") ||
                    cmd.Contains("--import=");
                if (!hasDaemonFeature) return false;
            }
            return true;
        }

        public static void StopNativeDaemonInDir(string pluginDir, Action<string> log)
        {
            if (string.IsNullOrEmpty(pluginDir) || !Directory.Exists(pluginDir)) return;
            int selfPid = Process.GetCurrentProcess().Id;
            HashSet<int> stoppedPids = new HashSet<int>();
            int? pid = CdpHelper.ReadNativeDaemonPid(pluginDir);
            if (pid.HasValue && pid.Value > 0 && pid.Value != selfPid)
            {
                try
                {
                    using (Process p = Process.GetProcessById(pid.Value))
                    {
                        if (!p.HasExited && CdpHelper.IsExpectedPrismDaemonProcess(p, pluginDir))
                        {
                            p.Kill();
                            p.WaitForExit(2000);
                            stoppedPids.Add(pid.Value);
                            if (log != null)
                            {
                                log(InstallerI18n.TrFormat(
                                    "已停止本地守护服务 (PID {0})",
                                    "Stopped local background daemon (PID {0})",
                                    pid.Value
                                ));
                            }
                        }
                    }
                }
                catch (Exception ex) { DiagnosticLog.SwallowExpected("setup.stop-daemon-pid", ex); }
            }

            // 额外清理命令行精确指向当前 pluginDir 入口脚本的残留孤儿 daemon（组合完整路径匹配 + 宿主主进程强门禁，绝不误杀宿主主窗口或其他插件）
            try
            {
                string normPlugin = NormalizeDirPath(pluginDir).Replace('\\', '/').TrimEnd('/').ToLowerInvariant();
                if (!string.IsNullOrEmpty(normPlugin))
                {
                    string[] procNames = new string[] { "node", "Antigravity" };
                    for (int n = 0; n < procNames.Length; n++)
                    {
                        bool isAgMain = string.Equals(procNames[n], "Antigravity", StringComparison.OrdinalIgnoreCase);
                        Process[] procs = null;
                        try { procs = Process.GetProcessesByName(procNames[n]); } catch { procs = null; }
                        if (procs == null) continue;
                        for (int i = 0; i < procs.Length; i++)
                        {
                            try
                            {
                                int candPid = procs[i].Id;
                                if (candPid == selfPid || stoppedPids.Contains(candPid)) continue;
                                if (procs[i].HasExited) continue;
                                bool hasMainWindow = false;
                                if (isAgMain)
                                {
                                    hasMainWindow = procs[i].MainWindowHandle != IntPtr.Zero;
                                    if (hasMainWindow) continue;
                                }
                                bool denied;
                                string cmd = CdpHelper.QueryProcessCommandLineFast(candPid, out denied) ?? "";
                                if (IsExactOrphanDaemonCommand(cmd, pluginDir, isAgMain, hasMainWindow))
                                {
                                    procs[i].Kill();
                                    procs[i].WaitForExit(2000);
                                    stoppedPids.Add(candPid);
                                    if (log != null)
                                    {
                                        log(InstallerI18n.TrFormat(
                                            "已清理残留守护服务 (PID {0})",
                                            "Cleaned up orphaned background daemon (PID {0})",
                                            candPid
                                        ));
                                    }
                                }
                            }
                            catch { }
                            finally
                            {
                                try { procs[i].Dispose(); } catch { }
                            }
                        }
                    }
                }
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("setup.stop-orphan-daemon", ex); }

            string pidFile = Path.Combine(pluginDir, ".daemon.pid");
            try
            {
                if (File.Exists(pidFile) && !IsReparsePoint(pidFile))
                {
                    CdpHelper.ClearReadOnlyAndHiddenAttributes(pidFile);
                    File.Delete(pidFile);
                }
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("setup.delete-daemon-pid", ex); }
        }

        public static string GetDirHash(string dir)
        {
            return CdpHelper.ComputeHash(NormalizeDirPath(dir).ToLowerInvariant());
        }

        public static string GetStartupShortcutPath()
        {
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup), StartupLnkName);
        }

        public static AntigravityDetectResult DetectAntigravityDesktop()
        {
            AntigravityDetectResult res = new AntigravityDetectResult();
            try
            {
                Process[] procs = Process.GetProcessesByName("Antigravity");
                if (procs != null && procs.Length > 0)
                {
                    res.IsRunning = true;
                    for (int i = 0; i < procs.Length; i++)
                    {
                        try
                        {
                            if (string.IsNullOrEmpty(res.ExePath))
                            {
                                string p = procs[i].MainModule.FileName;
                                if (!string.IsNullOrEmpty(p) && File.Exists(p))
                                {
                                    res.ExePath = p;
                                }
                            }
                        }
                        catch { }
                        finally
                        {
                            try { procs[i].Dispose(); } catch { }
                        }
                    }
                }
            }
            catch { }

            if (string.IsNullOrEmpty(res.ExePath))
            {
                res.ExePath = CdpHelper.FindAntigravityExecutable(null);
            }

            if (string.IsNullOrEmpty(res.ExePath))
            {
                res.ExePath = FindAntigravityFromUninstallRegistry();
            }

            if (!string.IsNullOrEmpty(res.ExePath))
            {
                try
                {
                    FileVersionInfo fvi = FileVersionInfo.GetVersionInfo(res.ExePath);
                    res.Version = !string.IsNullOrEmpty(fvi.FileVersion) ? fvi.FileVersion : fvi.ProductVersion;
                }
                catch { }
                if (string.IsNullOrEmpty(res.Version))
                {
                    string dir = Path.GetDirectoryName(res.ExePath);
                    string versionFile = Path.Combine(dir, "version");
                    if (File.Exists(versionFile))
                    {
                        try { res.Version = File.ReadAllText(versionFile, Encoding.UTF8).Trim(); } catch { }
                    }
                }
            }

            return res;
        }

        private static string FindAntigravityFromUninstallRegistry()
        {
            RegistryKey[] roots = new RegistryKey[] { Registry.CurrentUser, Registry.LocalMachine };
            string[] subPaths = new string[]
            {
                @"Software\Microsoft\Windows\CurrentVersion\Uninstall",
                @"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"
            };
            for (int r = 0; r < roots.Length; r++)
            {
                for (int sp = 0; sp < subPaths.Length; sp++)
                {
                    try
                    {
                        using (RegistryKey parent = roots[r].OpenSubKey(subPaths[sp]))
                        {
                            if (parent == null) continue;
                            string[] names = parent.GetSubKeyNames();
                            for (int i = 0; i < names.Length; i++)
                            {
                                try
                                {
                                    using (RegistryKey item = parent.OpenSubKey(names[i]))
                                    {
                                        if (item == null) continue;
                                        string disp = item.GetValue("DisplayName") as string;
                                        if (string.IsNullOrEmpty(disp)) continue;
                                        if (!disp.StartsWith("Antigravity", StringComparison.OrdinalIgnoreCase) &&
                                            !disp.StartsWith("Google Antigravity", StringComparison.OrdinalIgnoreCase)) continue;
                                        if (disp.IndexOf("IDE", StringComparison.OrdinalIgnoreCase) >= 0) continue;
                                        if (disp.IndexOf("Tools", StringComparison.OrdinalIgnoreCase) >= 0) continue;

                                        string loc = item.GetValue("InstallLocation") as string;
                                        string exe = TryProbeAntigravityDir(loc);
                                        if (exe != null) return exe;

                                        string uninst = item.GetValue("UninstallString") as string;
                                        exe = TryProbeAntigravityFromCmd(uninst);
                                        if (exe != null) return exe;

                                        string icon = item.GetValue("DisplayIcon") as string;
                                        exe = TryProbeAntigravityFromCmd(icon);
                                        if (exe != null) return exe;
                                    }
                                }
                                catch { }
                            }
                        }
                    }
                    catch { }
                }
            }
            return null;
        }

        private static string TryProbeAntigravityDir(string dir)
        {
            if (string.IsNullOrEmpty(dir)) return null;
            string cleaned = dir.Trim().Trim('"');
            if (string.IsNullOrEmpty(cleaned)) return null;
            string exe = Path.Combine(cleaned, "Antigravity.exe");
            return File.Exists(exe) ? exe : null;
        }

        private static string TryProbeAntigravityFromCmd(string cmd)
        {
            if (string.IsNullOrEmpty(cmd)) return null;
            string s = cmd.Trim();
            string pathPart = null;
            if (s.StartsWith("\"", StringComparison.Ordinal))
            {
                int end = s.IndexOf('"', 1);
                if (end > 1) pathPart = s.Substring(1, end - 1);
            }
            else
            {
                int exeIdx = s.IndexOf(".exe", StringComparison.OrdinalIgnoreCase);
                if (exeIdx > 0) pathPart = s.Substring(0, exeIdx + 4);
            }
            if (string.IsNullOrEmpty(pathPart)) return null;
            int comma = pathPart.IndexOf(',');
            if (comma > 0) pathPart = pathPart.Substring(0, comma);
            try
            {
                return TryProbeAntigravityDir(Path.GetDirectoryName(pathPart));
            }
            catch
            {
                return null;
            }
        }

        public static void StopWatcherInDir(string dir, Action<string> log)
        {
            if (!Directory.Exists(dir)) return;
            string hash = GetDirHash(dir);
            try
            {
                using (EventWaitHandle stopEvt = EventWaitHandle.OpenExisting("Local\\ObsidianPrismStop_" + hash))
                {
                    stopEvt.Set();
                }
            }
            catch { }

            string pidFile = Path.Combine(dir, ".watch.pid");
            if (File.Exists(pidFile))
            {
                try
                {
                    int pid;
                    if (int.TryParse(File.ReadAllText(pidFile, Encoding.UTF8).Trim(), out pid) &&
                        pid > 0 &&
                        pid != Process.GetCurrentProcess().Id)
                    {
                        try
                        {
                            using (Process p = Process.GetProcessById(pid))
                            {
                                if (!p.HasExited && CdpHelper.IsExpectedPrismDaemonProcess(p, dir))
                                {
                                    if (!p.WaitForExit(2000))
                                    {
                                        p.Kill();
                                        p.WaitForExit(2000);
                                    }
                                    if (log != null)
                                    {
                                        log(InstallerI18n.TrFormat(
                                            "已停止运行中的守护进程 (PID {0})",
                                            "Stopped running watcher process (PID {0})",
                                            pid
                                        ));
                                    }
                                }
                            }
                        }
                        catch { }
                    }
                }
                catch (Exception ex) { DiagnosticLog.SwallowExpected("setup.stop-watcher-pid", ex); }
                try
                {
                    if (File.Exists(pidFile) && !IsReparsePoint(pidFile))
                    {
                        CdpHelper.ClearReadOnlyAndHiddenAttributes(pidFile);
                        File.Delete(pidFile);
                    }
                }
                catch { }
            }

            int selfPid = Process.GetCurrentProcess().Id;
            string normalizedDir = NormalizeDirPath(dir).TrimEnd('\\', '/').ToLowerInvariant();
            string normalizedDirPrefix = normalizedDir + "\\";
            string normalizedDirSlash = normalizedDir.Replace('\\', '/');
            string expectedWatcherExeSlash = (normalizedDirSlash + "/" + WatcherExeName).ToLowerInvariant();
            try
            {
                Process[] procs = Process.GetProcessesByName(Path.GetFileNameWithoutExtension(WatcherExeName));
                for (int i = 0; i < procs.Length; i++)
                {
                    try
                    {
                        int candPid = procs[i].Id;
                        if (candPid == selfPid) continue;
                        bool belongsToDir = false;
                        try
                        {
                            string path = procs[i].MainModule.FileName;
                            if (!string.IsNullOrEmpty(path) &&
                                Path.GetFullPath(path).ToLowerInvariant().StartsWith(normalizedDirPrefix, StringComparison.Ordinal))
                            {
                                belongsToDir = true;
                            }
                        }
                        catch
                        {
                            bool denied;
                            string cmd = (CdpHelper.QueryProcessCommandLineFast(candPid, out denied) ?? "").Replace('\\', '/').ToLowerInvariant();
                            if (!string.IsNullOrEmpty(cmd) &&
                                (MatchesExactCommandPath(cmd, expectedWatcherExeSlash) ||
                                 (cmd.Contains("--dir ") && MatchesExactCommandPath(cmd, normalizedDirSlash))))
                            {
                                belongsToDir = true;
                            }
                        }
                        if (belongsToDir)
                        {
                            if (!procs[i].WaitForExit(1500))
                            {
                                procs[i].Kill();
                                procs[i].WaitForExit(1500);
                            }
                        }
                    }
                    catch { }
                    finally
                    {
                        try { procs[i].Dispose(); } catch { }
                    }
                }
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("setup.stop-watcher-scan", ex); }
        }

        public static void StopLegacyNodeWatchers(Action<string> log)
        {
            try
            {
                string lnkPath = GetStartupShortcutPath();
                if (File.Exists(lnkPath))
                {
                    string workDir = ReadShortcutWorkingDir(lnkPath);
                    if (!string.IsNullOrEmpty(workDir) && Directory.Exists(workDir))
                    {
                        string legacyPidFile = Path.Combine(workDir, ".watch.pid");
                        if (File.Exists(legacyPidFile))
                        {
                            int pid;
                            if (int.TryParse(File.ReadAllText(legacyPidFile, Encoding.UTF8).Trim(), out pid) &&
                                pid > 0 &&
                                pid != Process.GetCurrentProcess().Id)
                            {
                                try
                                {
                                    using (Process p = Process.GetProcessById(pid))
                                    {
                                        if (!p.HasExited && string.Equals(p.ProcessName, "node", StringComparison.OrdinalIgnoreCase))
                                        {
                                            p.Kill();
                                            p.WaitForExit(1500);
                                            if (log != null)
                                            {
                                                log(InstallerI18n.TrFormat(
                                                    "已停止旧版脚本守护进程 (PID {0})",
                                                    "Stopped legacy script watcher (PID {0})",
                                                    pid
                                                ));
                                            }
                                        }
                                    }
                                }
                                catch { }
                            }
                            try { File.Delete(legacyPidFile); } catch { }
                        }
                    }
                }
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("setup.stop-legacy-lnk", ex); }

            try
            {
                int selfPid = Process.GetCurrentProcess().Id;
                Process[] nodeProcs = Process.GetProcessesByName("node");
                for (int i = 0; i < nodeProcs.Length; i++)
                {
                    Process p = nodeProcs[i];
                    try
                    {
                        int pid = p.Id;
                        if (pid <= 0 || pid == selfPid) continue;
                        bool exited = false;
                        try { exited = p.HasExited; } catch { continue; }
                        if (exited) continue;

                        bool accessDenied;
                        string cmd = CdpHelper.QueryProcessCommandLineFast(pid, out accessDenied);
                        if (accessDenied || string.IsNullOrEmpty(cmd)) continue;
                        if (cmd.IndexOf("agy-claude-style", StringComparison.OrdinalIgnoreCase) >= 0 &&
                            cmd.IndexOf("inject.js", StringComparison.OrdinalIgnoreCase) >= 0 &&
                            cmd.IndexOf("--watch", StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            if (!p.HasExited && string.Equals(p.ProcessName, "node", StringComparison.OrdinalIgnoreCase))
                            {
                                p.Kill();
                                p.WaitForExit(1500);
                                if (log != null)
                                {
                                    log(InstallerI18n.TrFormat(
                                        "已替换旧版 Node 守护进程 (PID {0})",
                                        "Replaced legacy Node watcher (PID {0})",
                                        pid
                                    ));
                                }
                            }
                        }
                    }
                    catch { }
                    finally
                    {
                        try { p.Dispose(); } catch { }
                    }
                }
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("setup.stop-legacy-node", ex); }
        }

        private static string ReadShortcutWorkingDir(string lnkPath)
        {
            try
            {
                WindowsLnkInfo info = WindowsLnkCodec.ReadFile(lnkPath);
                return info != null ? info.WorkingDir : null;
            }
            catch
            {
                return null;
            }
        }

        public static string QuotePathArgumentStrict(string value, string paramName)
        {
            if (string.IsNullOrEmpty(value)) return "\"\"";
            if (value.IndexOf('"') >= 0 || value.IndexOf('\r') >= 0 || value.IndexOf('\n') >= 0 || value.IndexOf('\0') >= 0)
            {
                throw new InvalidOperationException(InstallerI18n.TrFormat(
                    "路径参数 {0} 包含非法引号或控制字符，已拒绝操作",
                    "Path argument {0} contains illegal quotes or control characters; operation refused",
                    paramName
                ));
            }
            int trailingBackslashes = 0;
            for (int i = value.Length - 1; i >= 0 && value[i] == '\\'; i--)
            {
                trailingBackslashes++;
            }
            if (trailingBackslashes > 0)
            {
                return "\"" + value + new string('\\', trailingBackslashes) + "\"";
            }
            return "\"" + value + "\"";
        }

        public static void RemoveLegacyStartupShortcut(string installDir, Action<string> log)
        {
            try
            {
                string lnkPath = GetStartupShortcutPath();
                if (!File.Exists(lnkPath) || IsReparsePoint(lnkPath)) return;
                bool isDefaultInstall = string.IsNullOrEmpty(installDir) || string.Equals(
                    NormalizeDirPath(installDir),
                    NormalizeDirPath(GetDefaultInstallDir()),
                    StringComparison.OrdinalIgnoreCase
                );
                string lnkWork = ReadShortcutWorkingDir(lnkPath);
                if (!isDefaultInstall && (string.IsNullOrEmpty(lnkWork) ||
                    !string.Equals(NormalizeDirPath(lnkWork), NormalizeDirPath(installDir), StringComparison.OrdinalIgnoreCase)))
                {
                    return;
                }
                CdpHelper.ClearReadOnlyAndHiddenAttributes(lnkPath);
                File.Delete(lnkPath);
                if (log != null)
                {
                    log(InstallerI18n.Tr(
                        "已清理旧版开机自启快捷方式 Obsidian-Prism.lnk",
                        "Removed legacy startup shortcut Obsidian-Prism.lnk"
                    ));
                }
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("setup.remove-startup-lnk", ex); }
        }

        public static bool IsWatcherRunningInDir(string dir)
        {
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return false;
            string pidFile = Path.Combine(dir, ".watch.pid");
            if (File.Exists(pidFile) && !IsReparsePoint(pidFile))
            {
                try
                {
                    int pid;
                    if (int.TryParse(File.ReadAllText(pidFile, Encoding.UTF8).Trim(), out pid) && pid > 0)
                    {
                        using (Process p = Process.GetProcessById(pid))
                        {
                            if (!p.HasExited && CdpHelper.IsExpectedPrismDaemonProcess(p, dir)) return true;
                        }
                    }
                }
                catch { }
            }
            return false;
        }
    }
}
