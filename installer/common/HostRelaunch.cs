using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace AgyClaudeStyle
{
    public static partial class CdpHelper
    {
        private const uint MB_YESNO = 0x00000004;
        private const uint MB_ICONQUESTION = 0x00000020;
        private const uint MB_SETFOREGROUND = 0x00010000;
        private const int IDYES = 6;
        private const long RelaunchDeclineCooldownMs = 86400000L;

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int MessageBoxW(IntPtr hWnd, string lpText, string lpCaption, uint uType);

        private static readonly object _promptedHostLock = new object();
        private static readonly HashSet<string> _promptedHostKeys = new HashSet<string>(StringComparer.Ordinal);

        private static long ProcessStartEpochMs(Process proc)
        {
            try
            {
                DateTime epoch = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);
                return (long)(proc.StartTime.ToUniversalTime() - epoch).TotalMilliseconds;
            }
            catch
            {
                return 0L;
            }
        }

        public static BareHostProcessInfo FindBareAntigravityMainProcess()
        {
            string mockPidEnv = Environment.GetEnvironmentVariable("AG_PRISM_MOCK_BARE_HOST_PID");
            int mockPid;
            if (!string.IsNullOrEmpty(mockPidEnv) && int.TryParse(mockPidEnv.Trim(), out mockPid) && mockPid > 0)
            {
                Process mp = null;
                try
                {
                    mp = Process.GetProcessById(mockPid);
                    if (!mp.HasExited)
                    {
                        long startMs = ProcessStartEpochMs(mp);
                        long uptimeMs = startMs > 0L ? Math.Max(0L, NowEpochMs() - startMs) : 10000L;
                        string mockUptimeEnv = Environment.GetEnvironmentVariable("AG_PRISM_MOCK_BARE_HOST_UPTIME_MS");
                        long forcedUptime;
                        if (!string.IsNullOrEmpty(mockUptimeEnv) && long.TryParse(mockUptimeEnv.Trim(), out forcedUptime))
                        {
                            uptimeMs = forcedUptime;
                        }
                        string exe = "";
                        try { exe = mp.MainModule.FileName; } catch { }
                        BareHostProcessInfo info = new BareHostProcessInfo();
                        info.Pid = mockPid;
                        info.ExePath = exe;
                        info.StartTimeMs = startMs;
                        info.UptimeMs = uptimeMs;
                        return info;
                    }
                }
                catch (Exception ex) { DiagnosticLog.SwallowExpected("relaunch.mock-bare-host", ex); }
                finally
                {
                    if (mp != null) { try { mp.Dispose(); } catch { } }
                }
                return null;
            }

            try
            {
                Process[] procs = Process.GetProcessesByName("Antigravity");
                BareHostProcessInfo candidate = null;
                BareHostProcessInfo windowFallbackCandidate = null;
                for (int i = 0; i < procs.Length; i++)
                {
                    Process p = procs[i];
                    try
                    {
                        bool exited = false;
                        try
                        {
                            exited = p.HasExited;
                        }
                        catch (Win32Exception wex)
                        {
                            // 权限不足跳过，防误判裸启
                            if (wex.NativeErrorCode == ERROR_ACCESS_DENIED) continue;
                        }
                        if (exited) continue;
                        bool hasMainWindow = false;
                        try { hasMainWindow = (p.MainWindowHandle != IntPtr.Zero); } catch { }
                        bool accessDenied;
                        string cmd = QueryWindowsProcessCommandLine(p.Id, hasMainWindow, out accessDenied);
                        if (string.IsNullOrEmpty(cmd))
                        {
                            // 命令行不可读时不激活 fallback，防误判带参管理员窗口
                            if (!accessDenied && windowFallbackCandidate == null && hasMainWindow)
                            {
                                bool mainModuleDenied = false;
                                string fbExe = "";
                                try
                                {
                                    fbExe = p.MainModule.FileName;
                                }
                                catch (Win32Exception wex)
                                {
                                    if (wex.NativeErrorCode == ERROR_ACCESS_DENIED) mainModuleDenied = true;
                                }
                                catch { }
                                if (mainModuleDenied) continue;
                                long fbStartMs = ProcessStartEpochMs(p);
                                if (string.IsNullOrEmpty(fbExe)) fbExe = FindAntigravityExecutable(null);
                                windowFallbackCandidate = new BareHostProcessInfo();
                                windowFallbackCandidate.Pid = p.Id;
                                windowFallbackCandidate.ExePath = fbExe;
                                windowFallbackCandidate.StartTimeMs = fbStartMs;
                                windowFallbackCandidate.UptimeMs = fbStartMs > 0L ? Math.Max(0L, NowEpochMs() - fbStartMs) : 0L;
                            }
                            continue;
                        }
                        if (cmd.IndexOf("--type=", StringComparison.OrdinalIgnoreCase) >= 0) continue;
                        if (cmd.IndexOf("--import=", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            cmd.IndexOf("sidecar_sdk", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            cmd.IndexOf("boot.mjs", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            cmd.IndexOf("main.mjs", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            cmd.IndexOf("watch.js", StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            continue;
                        }
                        if (cmd.IndexOf("--remote-debugging-port", StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            // CDP active
                            return null;
                        }
                        if (candidate == null)
                        {
                            long stMs = ProcessStartEpochMs(p);
                            string exePath = "";
                            try { exePath = p.MainModule.FileName; } catch { }
                            if (string.IsNullOrEmpty(exePath)) exePath = FindAntigravityExecutable(null);
                            candidate = new BareHostProcessInfo();
                            candidate.Pid = p.Id;
                            candidate.ExePath = exePath;
                            candidate.StartTimeMs = stMs;
                            candidate.UptimeMs = stMs > 0L ? Math.Max(0L, NowEpochMs() - stMs) : 0L;
                        }
                    }
                    catch { }
                    finally
                    {
                        try { p.Dispose(); } catch { }
                    }
                }
                if (candidate == null && windowFallbackCandidate != null)
                {
                    int? livePort = ReadPort(null);
                    if (livePort.HasValue && livePort.Value > 0)
                    {
                        try
                        {
                            ActivePortProbeResult probe = ProbeActivePortAsync(livePort.Value, false, 0).GetAwaiter().GetResult();
                            if (probe != null && !probe.IsStalePort)
                            {
                                return null;
                            }
                        }
                        catch (Exception ex) { DiagnosticLog.SwallowExpected("relaunch.probe-fallback", ex); }
                    }
                }
                return candidate ?? windowFallbackCandidate;
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("relaunch.find-bare-host", ex);
                return null;
            }
        }

        private static string GetHostExeVersion(string exePath)
        {
            if (string.IsNullOrEmpty(exePath)) return "";
            try
            {
                if (!File.Exists(exePath)) return "";
                FileVersionInfo fvi = FileVersionInfo.GetVersionInfo(exePath);
                return (fvi.ProductVersion ?? fvi.FileVersion ?? "").Trim();
            }
            catch { return ""; }
        }

        private static bool StateFileMatchesHost(string filePath, int hostPid, long startTimeMs, string hostExePath = null)
        {
            if (string.IsNullOrEmpty(filePath) || !File.Exists(filePath) || hostPid <= 0) return false;
            try
            {
                string raw = File.ReadAllText(filePath, Encoding.UTF8).Trim();
                if (string.IsNullOrEmpty(raw)) return false;
                Dictionary<string, object> obj = MiniJson.ParseObject(raw);
                if (obj == null) return false;
                string expectedKey = hostPid + ":" + startTimeMs, pidPrefix = hostPid + ":";
                object v;
                foreach (string kName in new string[] { "hostKey", "key" })
                {
                    if (obj.TryGetValue(kName, out v) && v is string)
                    {
                        string s = (string)v;
                        if (string.Equals(s, expectedKey, StringComparison.Ordinal) || (startTimeMs <= 0L && s.StartsWith(pidPrefix, StringComparison.Ordinal))) return true;
                    }
                }
                object pidObj;
                if (obj.TryGetValue("hostPid", out pidObj) && pidObj != null && Convert.ToInt32(pidObj) == hostPid)
                {
                    long savedStart = 0L;
                    object st;
                    if (obj.TryGetValue("hostStartMs", out st) && st != null) savedStart = Convert.ToInt64(st);
                    else if (obj.TryGetValue("startTimeMs", out st) && st != null) savedStart = Convert.ToInt64(st);
                    if (savedStart <= 0L || startTimeMs <= 0L || Math.Abs(savedStart - startTimeMs) <= 15000L) return true;
                }
                // Respect 24h cooldown when user clicked No for the same Antigravity build across restarts.
                object decObj;
                if (obj.TryGetValue("decision", out decObj) && decObj is string &&
                    string.Equals((string)decObj, "no", StringComparison.OrdinalIgnoreCase))
                {
                    long declinedAtMs = 0L;
                    object daObj;
                    if (obj.TryGetValue("declinedAtMs", out daObj) && daObj != null)
                    {
                        try { declinedAtMs = Convert.ToInt64(daObj); } catch { declinedAtMs = 0L; }
                    }
                    if (declinedAtMs <= 0L && obj.TryGetValue("updatedAt", out daObj) && daObj != null)
                    {
                        try { declinedAtMs = Convert.ToInt64(daObj); } catch { declinedAtMs = 0L; }
                    }
                    long nowMs = NowEpochMs();
                    if (declinedAtMs > 0L && nowMs >= declinedAtMs && (nowMs - declinedAtMs) < RelaunchDeclineCooldownMs)
                    {
                        if (string.IsNullOrEmpty(hostExePath)) return true;
                        string curVer = GetHostExeVersion(hostExePath);
                        object savedVerObj, savedPathObj;
                        string savedVer = obj.TryGetValue("hostVersion", out savedVerObj) ? (savedVerObj as string ?? "") : "";
                        string savedPath = obj.TryGetValue("exePath", out savedPathObj) ? (savedPathObj as string ?? "") : "";
                        bool verOk = string.IsNullOrEmpty(savedVer) || string.IsNullOrEmpty(curVer) || string.Equals(savedVer, curVer, StringComparison.OrdinalIgnoreCase);
                        bool pathOk = string.IsNullOrEmpty(savedPath) || string.Equals(Path.GetFullPath(savedPath), Path.GetFullPath(hostExePath), StringComparison.OrdinalIgnoreCase);
                        if (verOk && pathOk) return true;
                    }
                }
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("relaunch.state-match", ex); }
            return false;
        }

        private static bool IsHostKeyPromptedInMemory(int hostPid, long startTimeMs)
        {
            if (hostPid <= 0) return true;
            string expectedKey = hostPid + ":" + startTimeMs, pidPrefix = hostPid + ":";
            lock (_promptedHostLock)
            {
                if (_promptedHostKeys.Contains(expectedKey)) return true;
                foreach (string hk in _promptedHostKeys)
                {
                    if (string.IsNullOrEmpty(hk) || !hk.StartsWith(pidPrefix, StringComparison.Ordinal)) continue;
                    if (startTimeMs <= 0L) return true;
                    long savedStart;
                    if (long.TryParse(hk.Substring(pidPrefix.Length), out savedStart) && (savedStart <= 0L || Math.Abs(savedStart - startTimeMs) <= 15000L)) return true;
                }
            }
            return false;
        }

        private static void RememberPromptedHostInMemory(int hostPid, long startTimeMs)
        {
            if (hostPid <= 0) return;
            string hostKey = hostPid + ":" + startTimeMs;
            lock (_promptedHostLock) { if (_promptedHostKeys.Count >= 256) _promptedHostKeys.Clear(); _promptedHostKeys.Add(hostKey); }
        }

        public static bool HasPromptedForHost(int hostPid, long startTimeMs, string installDir, string pluginDir)
        {
            return HasPromptedForHost(hostPid, startTimeMs, installDir, pluginDir, null);
        }

        public static bool HasPromptedForHost(int hostPid, long startTimeMs, string installDir, string pluginDir, string hostExePath)
        {
            if (hostPid <= 0) return true;
            if (IsHostKeyPromptedInMemory(hostPid, startTimeMs)) return true;
            foreach (string d in new string[] { pluginDir, installDir })
            {
                if (!string.IsNullOrEmpty(d) && StateFileMatchesHost(Path.Combine(d, ".relaunch-prompt-state.json"), hostPid, startTimeMs, hostExePath))
                {
                    RememberPromptedHostInMemory(hostPid, startTimeMs);
                    return true;
                }
            }
            return false;
        }

        public static void RecordPromptedForHost(int hostPid, long startTimeMs, string decision, string installDir, string pluginDir)
        {
            RecordPromptedForHost(hostPid, startTimeMs, decision, installDir, pluginDir, null);
        }

        public static void RecordPromptedForHost(int hostPid, long startTimeMs, string decision, string installDir, string pluginDir, string hostExePath)
        {
            if (hostPid <= 0) return;
            // 先记内存防磁盘只读时重复弹窗
            RememberPromptedHostInMemory(hostPid, startTimeMs);
            string hostKey = hostPid + ":" + startTimeMs;
            long nowMs = NowEpochMs();
            string decStr = string.IsNullOrEmpty(decision) ? "prompted" : decision;
            Dictionary<string, object> obj = new Dictionary<string, object>(StringComparer.Ordinal)
            {
                { "hostPid", hostPid }, { "hostStartMs", startTimeMs }, { "startTimeMs", startTimeMs },
                { "hostKey", hostKey }, { "key", hostKey },
                { "decision", decStr },
                { "updatedAt", nowMs },
            };
            if (string.Equals(decStr, "no", StringComparison.OrdinalIgnoreCase))
            {
                obj["declinedAtMs"] = nowMs;
            }
            if (!string.IsNullOrEmpty(hostExePath))
            {
                obj["exePath"] = hostExePath;
                string hv = GetHostExeVersion(hostExePath);
                if (!string.IsNullOrEmpty(hv)) obj["hostVersion"] = hv;
            }
            foreach (string d in new string[] { pluginDir, installDir })
            {
                if (string.IsNullOrEmpty(d)) continue;
                try
                {
                    Directory.CreateDirectory(d);
                    AtomicWriteJson(Path.Combine(d, ".relaunch-prompt-state.json"), obj);
                }
                catch (Exception ex) { DiagnosticLog.SwallowExpected("relaunch.record-prompt", ex); }
            }
        }

        public static string GetCdpRelaunchPromptCaption()
        {
            return InstallerI18n.Tr(
                InstallerI18n.IsTraditionalZhUi ? "啟用 Obsidian Prism 連線" : "启用 Obsidian Prism 连接",
                "Enable Obsidian Prism Connection"
            );
        }

        public static string GetCdpRelaunchPromptText()
        {
            return InstallerI18n.Tr(
                InstallerI18n.IsTraditionalZhUi
                    ? "偵測到 Antigravity 目前未開啟外掛連線（常見於用戶端更新後）。\r\n是否立即自動修復並重新開啟視窗？\r\n\r\n選擇「否」後 24 小時內不再提示（可在 Prism Dock → 系統 中關閉此提醒）。"
                    : "检测到 Antigravity 当前未开启插件连接（常见于客户端更新后）。\r\n是否立即自动修复并重新打开窗口？\r\n\r\n选择「否」后 24 小时内不再提示（可在 Prism Dock → 系统 中关闭此提醒）。",
                "Antigravity launched without the Obsidian Prism connection enabled (common after an app update).\r\nRepair and reopen the window now?\r\n\r\nChoosing \"No\" pauses this reminder for 24 hours (you can also turn it off in Prism Dock -> System)."
            );
        }

        public static bool PromptUserForCdpRelaunch()
        {
            string mockDec = Environment.GetEnvironmentVariable("AG_PRISM_MOCK_RELAUNCH_DECISION");
            if (!string.IsNullOrEmpty(mockDec))
            {
                return string.Equals(mockDec.Trim(), "yes", StringComparison.OrdinalIgnoreCase) ||
                       string.Equals(mockDec.Trim(), "1", StringComparison.OrdinalIgnoreCase);
            }
            string text = GetCdpRelaunchPromptText();
            string caption = GetCdpRelaunchPromptCaption();
            int ans = MessageBoxW(IntPtr.Zero, text, caption, MB_YESNO | MB_ICONQUESTION | MB_SETFOREGROUND);
            return ans == IDYES;
        }

        public static bool RelaunchAntigravityWithCdp(
            BareHostProcessInfo host,
            int waitExitMs = 15000,
            Action<string> log = null
        )
        {
            if (host == null || host.Pid <= 0 || string.IsNullOrEmpty(host.ExePath) || !File.Exists(host.ExePath))
            {
                return false;
            }
            try
            {
                int gracefulWaitMs = Math.Max(1000, waitExitMs);
                Process target = null;
                try
                {
                    target = Process.GetProcessById(host.Pid);
                    if (!target.HasExited)
                    {
                        try { target.CloseMainWindow(); } catch { }
                        if (!target.WaitForExit(gracefulWaitMs) && !target.HasExited)
                        {
                            if (log != null)
                            {
                                log(InstallerI18n.TrFormat(
                                    "等待 Antigravity (PID {0}) 体面退出超时（{1} ms），已中止自动重启以免数据受损，请手动关闭后重开",
                                    "Timed out waiting {1} ms for Antigravity (PID {0}) to exit gracefully; aborted relaunch to protect session state",
                                    host.Pid,
                                    gracefulWaitMs
                                ));
                            }
                            return false;
                        }
                    }
                }
                catch (ArgumentException) { }
                catch (InvalidOperationException) { }
                finally
                {
                    if (target != null) { try { target.Dispose(); } catch { } }
                }

                // Wait until lock holder exits before relaunch
                int waited = 0;
                while (waited < 5000)
                {
                    BareHostProcessInfo lingering = FindBareAntigravityMainProcess();
                    if (lingering == null || lingering.Pid != host.Pid) break;
                    Thread.Sleep(150);
                    waited += 150;
                }
                BareHostProcessInfo stillRunning = FindBareAntigravityMainProcess();
                if (stillRunning != null && stillRunning.Pid == host.Pid)
                {
                    if (log != null)
                    {
                        log(InstallerI18n.TrFormat(
                            "Antigravity (PID {0}) 仍持有单实例锁，已取消自动重启，请手动关闭后重开",
                            "Antigravity (PID {0}) is still holding the single-instance lock; aborted relaunch",
                            host.Pid
                        ));
                    }
                    return false;
                }
                Thread.Sleep(250);

                string launchArgs = Environment.GetEnvironmentVariable("AG_PRISM_MOCK_RELAUNCH_ARGS");
                if (string.IsNullOrEmpty(launchArgs)) launchArgs = CdpOptInFlag;
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = host.ExePath;
                psi.Arguments = launchArgs;
                psi.WorkingDirectory = Path.GetDirectoryName(host.ExePath);
                psi.UseShellExecute = false;
                using (Process spawned = Process.Start(psi))
                {
                    if (spawned != null)
                    {
                        if (log != null)
                        {
                            log(InstallerI18n.TrFormat(
                                "已带 {0} 重新打开 Antigravity (PID {1})",
                                "Relaunched Antigravity with {0} (PID {1})",
                                CdpOptInFlag,
                                spawned.Id
                            ));
                        }
                        return true;
                    }
                }
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("relaunch.exec", ex); }
            return false;
        }
    }
}
