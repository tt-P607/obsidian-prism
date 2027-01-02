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
        private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
        private const int ProcessCommandLineInformation = 60;
        private const int ERROR_ACCESS_DENIED = 5;
        private const int ERROR_INVALID_PARAMETER = 87;
        private const int STATUS_ACCESS_DENIED = unchecked((int)0xC0000022);
        private const int STATUS_PRIVILEGE_NOT_HELD = unchecked((int)0xC0000061);
        private const int STATUS_PROCESS_IS_TERMINATING = unchecked((int)0xC000010A);

        [StructLayout(LayoutKind.Sequential)]
        private struct UNICODE_STRING
        {
            public ushort Length;
            public ushort MaximumLength;
            public IntPtr Buffer;
        }

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, int dwProcessId);

        [DllImport("ntdll.dll")]
        private static extern int NtQueryInformationProcess(
            IntPtr processHandle,
            int processInformationClass,
            IntPtr processInformation,
            int processInformationLength,
            out int returnLength
        );

        private static readonly object _daemonCacheLock = new object();
        private static int _verifiedDaemonPid = 0;
        private static long _verifiedStartTicks = 0L;

        public static string GetDefaultNativePluginDir()
        {
            string envOverride = Environment.GetEnvironmentVariable("AG_PRISM_PLUGIN_DIR");
            if (!string.IsNullOrEmpty(envOverride) && !string.IsNullOrEmpty(envOverride.Trim()))
            {
                return Path.GetFullPath(envOverride.Trim()).TrimEnd('\\', '/');
            }
            string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            if (string.IsNullOrEmpty(home))
            {
                home = Environment.GetEnvironmentVariable("USERPROFILE");
            }
            if (string.IsNullOrEmpty(home))
            {
                string hd = Environment.GetEnvironmentVariable("HOMEDRIVE");
                string hp = Environment.GetEnvironmentVariable("HOMEPATH");
                if (!string.IsNullOrEmpty(hd) && !string.IsNullOrEmpty(hp))
                {
                    home = hd + hp;
                }
            }
            return Path.Combine(home ?? "", ".gemini", "config", "plugins", "obsidian-prism");
        }

        public static int? ReadNativeDaemonPid(string pluginDir)
        {
            if (string.IsNullOrEmpty(pluginDir)) return null;
            try
            {
                string pidPath = Path.Combine(pluginDir, ".daemon.pid");
                if (!File.Exists(pidPath)) return null;
                string raw = File.ReadAllText(pidPath, Encoding.UTF8).Trim();
                if (string.IsNullOrEmpty(raw)) return null;
                int plainPid;
                if (int.TryParse(raw, out plainPid) && plainPid > 0) return plainPid;
                if (raw.StartsWith("{", StringComparison.Ordinal))
                {
                    Dictionary<string, object> obj = MiniJson.ParseObject(raw);
                    object pidVal;
                    if (obj != null && obj.TryGetValue("pid", out pidVal) && pidVal != null)
                    {
                        int parsed = Convert.ToInt32(pidVal);
                        if (parsed > 0) return parsed;
                    }
                }
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("daemon.read-pid", ex);
            }
            return null;
        }

        public static string QueryProcessCommandLineFast(int pid, out bool accessDenied)
        {
            bool notFound;
            return QueryProcessCommandLineFast(pid, out accessDenied, out notFound);
        }

        private static string QueryProcessCommandLineFast(int pid, out bool accessDenied, out bool notFound)
        {
            accessDenied = false;
            notFound = false;
            if (pid <= 0)
            {
                notFound = true;
                return "";
            }
            IntPtr hProc = IntPtr.Zero;
            IntPtr buf = IntPtr.Zero;
            try
            {
                hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
                if (hProc == IntPtr.Zero)
                {
                    int lastErr = Marshal.GetLastWin32Error();
                    if (lastErr == ERROR_ACCESS_DENIED)
                    {
                        accessDenied = true;
                    }
                    else if (lastErr == ERROR_INVALID_PARAMETER)
                    {
                        notFound = true;
                    }
                    return "";
                }
                int allocSize = 2048;
                buf = Marshal.AllocHGlobal(allocSize);
                int reqLen = 0;
                int status = NtQueryInformationProcess(hProc, ProcessCommandLineInformation, buf, allocSize, out reqLen);
                if (status != 0 && reqLen > allocSize && reqLen <= 262144)
                {
                    Marshal.FreeHGlobal(buf);
                    allocSize = reqLen + 64;
                    buf = Marshal.AllocHGlobal(allocSize);
                    status = NtQueryInformationProcess(hProc, ProcessCommandLineInformation, buf, allocSize, out reqLen);
                }
                if (status == 0)
                {
                    UNICODE_STRING us = (UNICODE_STRING)Marshal.PtrToStructure(buf, typeof(UNICODE_STRING));
                    if (us.Buffer != IntPtr.Zero && us.Length > 0 && (us.Length % 2) == 0)
                    {
                        long bufStart = buf.ToInt64();
                        long bufEnd = bufStart + allocSize;
                        long strStart = us.Buffer.ToInt64();
                        long strEnd = strStart + us.Length;
                        if (strStart >= bufStart && strEnd <= bufEnd)
                        {
                            return Marshal.PtrToStringUni(us.Buffer, us.Length / 2) ?? "";
                        }
                    }
                }
                else if (status == STATUS_ACCESS_DENIED || status == STATUS_PRIVILEGE_NOT_HELD)
                {
                    accessDenied = true;
                }
                else if (status == STATUS_PROCESS_IS_TERMINATING)
                {
                    notFound = true;
                }
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("proc.query-cmdline-fast", ex);
            }
            finally
            {
                if (buf != IntPtr.Zero) Marshal.FreeHGlobal(buf);
                if (hProc != IntPtr.Zero) CloseHandle(hProc);
            }
            return "";
        }

        private static string QueryWindowsProcessCommandLine(int pid)
        {
            bool accessDenied;
            return QueryWindowsProcessCommandLine(pid, true, out accessDenied);
        }

        public static string QueryWindowsProcessCommandLine(int pid, bool allowRetry, out bool accessDenied)
        {
            accessDenied = false;
            if (pid <= 0) return "";
            // 纯 PEB 通道：遇拒绝/退出即返，瞬态空串极短重试
            int maxAttempts = 2;
            int retryDelayMs = allowRetry ? 50 : 25;
            for (int attempt = 0; attempt < maxAttempts; attempt++)
            {
                bool denied;
                bool notFound;
                string fastCmd = (QueryProcessCommandLineFast(pid, out denied, out notFound) ?? "").Trim();
                if (!string.IsNullOrEmpty(fastCmd)) return fastCmd;
                if (denied)
                {
                    accessDenied = true;
                    return "";
                }
                if (notFound)
                {
                    return "";
                }
                if (attempt == 0)
                {
                    if (allowRetry)
                    {
                        try
                        {
                            using (Process checkProc = Process.GetProcessById(pid))
                            {
                                if (checkProc.HasExited) return "";
                            }
                        }
                        catch (Win32Exception wex)
                        {
                            if (wex.NativeErrorCode == ERROR_ACCESS_DENIED)
                            {
                                accessDenied = true;
                            }
                            return "";
                        }
                        catch (Exception ex)
                        {
                            DiagnosticLog.SwallowExpected("proc.check-exited", ex);
                            return "";
                        }
                    }
                    try { Thread.Sleep(retryDelayMs); } catch { }
                }
            }
            return "";
        }

        private static bool MatchesNativeLockFilePid(int pid, string pluginDir, bool requireToken = false)
        {
            if (pid <= 0) return false;
            List<string> dirs = new List<string>();
            if (!string.IsNullOrEmpty(pluginDir)) dirs.Add(pluginDir);
            string defDir = GetDefaultNativePluginDir();
            if (!string.IsNullOrEmpty(defDir) && !dirs.Contains(defDir)) dirs.Add(defDir);
            for (int d = 0; d < dirs.Count; d++)
            {
                try
                {
                    string pidPath = Path.Combine(dirs[d], ".daemon.pid");
                    if (!File.Exists(pidPath) || IsUnsafeReparsePoint(pidPath)) continue;
                    string raw = File.ReadAllText(pidPath, Encoding.UTF8).Trim();
                    if (string.IsNullOrEmpty(raw)) continue;
                    int plainPid;
                    if (!requireToken && int.TryParse(raw, out plainPid) && plainPid == pid) return true;
                    if (raw.StartsWith("{", StringComparison.Ordinal))
                    {
                        Dictionary<string, object> obj = MiniJson.ParseObject(raw);
                        object pidVal;
                        if (obj != null && obj.TryGetValue("pid", out pidVal) && pidVal != null && Convert.ToInt32(pidVal) == pid)
                        {
                            if (!requireToken) return true;
                            object tokVal;
                            if (obj.TryGetValue("token", out tokVal) && tokVal is string && !string.IsNullOrEmpty(((string)tokVal).Trim()))
                            {
                                return true;
                            }
                        }
                    }
                }
                catch (Exception ex)
                {
                    DiagnosticLog.SwallowExpected("daemon.match-lock-pid", ex);
                }
            }
            return false;
        }

        private static bool HasPrismOwnerToken(string c)
        {
            return c.Contains("obsidian-prism") || c.Contains("antigravity-prism") || c.Contains("agy-claude-style");
        }

        private static bool HasDaemonEntryToken(string c, bool slash)
        {
            return c.Contains("sidecars/daemon/main.mjs") ||
                c.Contains(slash ? "/daemon/boot.mjs" : "daemon/boot.mjs") ||
                c.Contains(slash ? "/daemon/main.mjs" : "daemon/main.mjs") ||
                c.Contains(slash ? "/watch.js" : "watch.js");
        }

        public static bool IsExpectedPrismDaemonProcess(Process proc, string pluginDir = null)
        {
            if (proc == null) return false;
            try
            {
                string name = (proc.ProcessName ?? "").ToLowerInvariant();
                if (string.IsNullOrEmpty(name)) return false;
                if (name == "obsidian-prism-watcher" || name.Contains("obsidian-prism") || name.Contains("agy-claude-style")) return true;
                if (name.Contains("node") || name.Contains("watcher"))
                {
                    bool accessDenied;
                    string cmd = (QueryWindowsProcessCommandLine(proc.Id, false, out accessDenied) ?? "").Replace('\\', '/').ToLowerInvariant();
                    if (string.IsNullOrEmpty(cmd))
                    {
                        if (!accessDenied && MatchesNativeLockFilePid(proc.Id, pluginDir, true))
                        {
                            try
                            {
                                if (proc.MainWindowHandle == IntPtr.Zero &&
                                    string.Equals(Path.GetFileName(proc.MainModule.FileName ?? ""), "node.exe", StringComparison.OrdinalIgnoreCase))
                                {
                                    return true;
                                }
                            }
                            catch (Exception ex) { DiagnosticLog.SwallowExpected("daemon.node-main-module", ex); }
                        }
                        return false;
                    }
                    if (HasPrismOwnerToken(cmd) || HasDaemonEntryToken(cmd, false)) return true;
                    if (MatchesNativeLockFilePid(proc.Id, pluginDir) && (cmd.Contains("boot.mjs") || cmd.Contains("main.mjs"))) return true;
                    if (!string.IsNullOrEmpty(pluginDir))
                    {
                        string normPlugin = pluginDir.Replace('\\', '/').TrimEnd('/').ToLowerInvariant();
                        if (!string.IsNullOrEmpty(normPlugin) && cmd.Contains(normPlugin)) return true;
                    }
                    return false;
                }
                if (name.Contains("antigravity") || name.Contains("electron") || name == "agy")
                {
                    bool matchedLock = MatchesNativeLockFilePid(proc.Id, pluginDir);
                    bool accessDenied;
                    string cmd = (QueryWindowsProcessCommandLine(proc.Id, true, out accessDenied) ?? "").Replace('\\', '/').ToLowerInvariant();
                    if (string.IsNullOrEmpty(cmd))
                    {
                        if (!accessDenied && MatchesNativeLockFilePid(proc.Id, pluginDir, true))
                        {
                            try
                            {
                                if (proc.MainWindowHandle == IntPtr.Zero)
                                {
                                    string modFile = Path.GetFileName(proc.MainModule.FileName ?? "");
                                    if (string.Equals(modFile, "Antigravity.exe", StringComparison.OrdinalIgnoreCase) ||
                                        string.Equals(modFile, "electron.exe", StringComparison.OrdinalIgnoreCase) ||
                                        string.Equals(modFile, "agy.exe", StringComparison.OrdinalIgnoreCase))
                                    {
                                        return true;
                                    }
                                }
                            }
                            catch (Exception ex) { DiagnosticLog.SwallowExpected("daemon.electron-main-module", ex); }
                        }
                        return false;
                    }
                    if (cmd.Contains("--type=")) return false;
                    bool hasPrismOwner = HasPrismOwnerToken(cmd);
                    if (!hasPrismOwner && !string.IsNullOrEmpty(pluginDir))
                    {
                        string normPlugin = pluginDir.Replace('\\', '/').TrimEnd('/').ToLowerInvariant();
                        if (!string.IsNullOrEmpty(normPlugin) && cmd.Contains(normPlugin)) hasPrismOwner = true;
                    }
                    bool hasDaemonEntry = HasDaemonEntryToken(cmd, true);
                    if ((hasPrismOwner || matchedLock) && hasDaemonEntry) return true;
                    if (matchedLock && cmd.Contains("sidecar_sdk/register_loader.js") && (cmd.Contains("boot.mjs") || cmd.Contains("main.mjs"))) return true;
                    return false;
                }
                return false;
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("daemon.is-expected-proc", ex);
                return false;
            }
        }

        private static string HashPluginDirHex(string pluginDir)
        {
            string norm = (pluginDir ?? "").Trim().TrimEnd('\\', '/').ToLowerInvariant();
            uint h = 2166136261u;
            for (int i = 0; i < norm.Length; i++) { h ^= norm[i]; h *= 16777619u; }
            return h.ToString("x8");
        }

        public static bool EnsureNativeDaemonRunning(string pluginDir, int? cdpPort = null, string preferredAgExe = null, Action<string> log = null)
        {
            if (string.Equals(Environment.GetEnvironmentVariable("AG_PRISM_NO_NATIVE_DAEMON"), "1", StringComparison.Ordinal) || string.IsNullOrEmpty(pluginDir)) return false;
            string daemonDir = Path.Combine(pluginDir, Path.Combine("sidecars", "daemon"));
            string bootMjs = Path.Combine(daemonDir, "boot.mjs"), mainMjs = Path.Combine(daemonDir, "main.mjs");
            string entryMjs = File.Exists(bootMjs) ? bootMjs : mainMjs;
            if (!File.Exists(entryMjs)) return false;
            if (IsNativeDaemonAlive(pluginDir)) return true;
            Mutex mtx = null;
            bool own = false;
            try
            {
                try
                {
                    mtx = new Mutex(false, "Local\\ObsPrismDaemon_" + HashPluginDirHex(pluginDir));
                    try { own = mtx.WaitOne(3000); }
                    catch (AbandonedMutexException) { own = true; }
                }
                catch (Exception ex)
                {
                    DiagnosticLog.SwallowExpected("daemon.mutex-acquire", ex);
                }
                if (!own || IsNativeDaemonAlive(pluginDir)) return IsNativeDaemonAlive(pluginDir);
                string nodeExe = FindFallbackNodeExecutable();
                bool nodeOk = !string.IsNullOrEmpty(nodeExe) && IsNodeMajorAtLeast(nodeExe, 22);
                if (!nodeOk && !string.IsNullOrEmpty(nodeExe) && log != null) log(InstallerI18n.Tr("[!] 检测到系统 Node < 22，回退宿主运行时", "[!] System node < 22; fallback host runtime"));
                string agExe = FindAntigravityExecutable(preferredAgExe);
                for (int pass = 0; pass < 2; pass++)
                {
                    bool eNode = pass == 1 || !nodeOk;
                    string exe = eNode ? agExe : nodeExe;
                    if (string.IsNullOrEmpty(exe) || !File.Exists(exe)) continue;
                    string args = "--max-old-space-size=768 \"" + entryMjs + "\" --root \"" + pluginDir.TrimEnd('\\', '/') + "\"" + (cdpPort.HasValue && cdpPort.Value > 0 ? " --port " + cdpPort.Value : "");
                    ProcessStartInfo psi = new ProcessStartInfo { FileName = exe, Arguments = args, WorkingDirectory = Path.GetDirectoryName(entryMjs), UseShellExecute = false, CreateNoWindow = true };
                    if (eNode) psi.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";
                    Process started = Process.Start(psi);
                    if (started == null) continue;
                    bool exitedEarly = false;
                    Stopwatch sw = Stopwatch.StartNew();
                    while (sw.ElapsedMilliseconds < 9000)
                    {
                        if (IsNativeDaemonAlive(pluginDir))
                        {
                            if (log != null) log(InstallerI18n.TrFormat("[✓] 已拉起原生五通道 Sidecar Daemon ({0})", "[✓] Started native 5-channel Sidecar Daemon ({0})", eNode ? "ELECTRON_RUN_AS_NODE=1" : "node"));
                            return true;
                        }
                        try { if (started.HasExited) { exitedEarly = true; break; } } catch { }
                        Thread.Sleep(120);
                    }
                    if (IsNativeDaemonAlive(pluginDir)) return true;
                    if (!eNode && exitedEarly && !string.IsNullOrEmpty(agExe))
                    {
                        if (log != null) log(InstallerI18n.Tr("[!] system node 早退，回退宿主运行时", "[!] system node exited early; fallback host"));
                        continue;
                    }
                    break;
                }
                return IsNativeDaemonAlive(pluginDir);
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("daemon.ensure-running", ex);
                return false;
            }
            finally
            {
                if (own && mtx != null) { try { mtx.ReleaseMutex(); } catch { } }
                if (mtx != null) { try { mtx.Dispose(); } catch { } }
            }
        }

        private static void RemoveStaleDaemonLockIfMatches(string pluginDir, int stalePid)
        {
            if (string.IsNullOrEmpty(pluginDir) || stalePid <= 0) return;
            try
            {
                if (ReadNativeDaemonPid(pluginDir) == stalePid)
                {
                    string p = Path.Combine(pluginDir, ".daemon.pid");
                    if (File.Exists(p)) File.Delete(p);
                }
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("daemon.remove-stale-pid", ex);
            }
        }

        public static bool IsNativeDaemonAlive(string pluginDir)
        {
            int? pid = ReadNativeDaemonPid(pluginDir);
            if (!pid.HasValue || pid.Value <= 0) return false;
            Process proc = null;
            try
            {
                proc = Process.GetProcessById(pid.Value);
                if (proc.HasExited)
                {
                    lock (_daemonCacheLock) { if (_verifiedDaemonPid == pid.Value) { _verifiedDaemonPid = 0; _verifiedStartTicks = 0L; } }
                    RemoveStaleDaemonLockIfMatches(pluginDir, pid.Value);
                    return false;
                }
                long procStartTicks = 0L;
                try { procStartTicks = proc.StartTime.ToUniversalTime().Ticks; } catch { procStartTicks = 0L; }
                lock (_daemonCacheLock) { if (_verifiedDaemonPid == pid.Value && _verifiedStartTicks == procStartTicks) return true; }
                if (IsExpectedPrismDaemonProcess(proc, pluginDir))
                {
                    lock (_daemonCacheLock) { _verifiedDaemonPid = pid.Value; _verifiedStartTicks = procStartTicks; }
                    return true;
                }
                long ageTicks = procStartTicks > 0L ? (DateTime.UtcNow.Ticks - procStartTicks) : -1L;
                if (ageTicks >= 0L && ageTicks < TimeSpan.FromSeconds(8).Ticks)
                {
                    string pn = (proc.ProcessName ?? "").ToLowerInvariant();
                    return pn.Contains("node") || pn.Contains("antigravity") || pn == "agy" || pn.Contains("electron");
                }
                RemoveStaleDaemonLockIfMatches(pluginDir, pid.Value);
                return false;
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("daemon.is-alive", ex);
                lock (_daemonCacheLock) { if (_verifiedDaemonPid == pid.Value) { _verifiedDaemonPid = 0; _verifiedStartTicks = 0L; } }
                RemoveStaleDaemonLockIfMatches(pluginDir, pid.Value);
                return false;
            }
            finally
            {
                if (proc != null) { try { proc.Dispose(); } catch { } }
            }
        }
    }
}
