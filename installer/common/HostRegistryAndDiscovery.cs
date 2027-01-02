using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using Microsoft.Win32;

namespace AgyClaudeStyle
{
    public static partial class CdpHelper
    {
        public static string ResolveHostGeminiConfigDir(string pluginDir)
        {
            string envDir = Environment.GetEnvironmentVariable("AG_PRISM_GEMINI_CONFIG_DIR");
            if (!string.IsNullOrEmpty(envDir))
            {
                return Path.GetFullPath(envDir.Trim()).TrimEnd('\\', '/');
            }
            string defPlugin = Path.GetFullPath(GetDefaultNativePluginDir()).TrimEnd('\\', '/');
            string resolvedPlugin = string.IsNullOrEmpty(pluginDir) ? defPlugin : Path.GetFullPath(pluginDir).TrimEnd('\\', '/');
            if (string.Equals(resolvedPlugin, defPlugin, StringComparison.OrdinalIgnoreCase))
            {
                string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
                if (string.IsNullOrEmpty(home)) home = Environment.GetEnvironmentVariable("USERPROFILE") ?? "";
                return Path.Combine(home, ".gemini", "config");
            }
            string parent = Path.GetDirectoryName(resolvedPlugin);
            if (!string.IsNullOrEmpty(parent) && string.Equals(Path.GetFileName(parent), "plugins", StringComparison.OrdinalIgnoreCase))
            {
                return Path.GetDirectoryName(parent);
            }
            return null;
        }

        public static bool SyncHostPluginRegistry(string pluginDir, bool enable)
        {
            string ignoredReason;
            return SyncHostPluginRegistry(pluginDir, enable, out ignoredReason);
        }

        public static bool SyncHostPluginRegistry(string pluginDir, bool enable, out string reason)
        {
            reason = null;
            string cfgDir = ResolveHostGeminiConfigDir(pluginDir);
            if (string.IsNullOrEmpty(cfgDir))
            {
                reason = InstallerI18n.Tr(
                    "未解析到宿主 .gemini/config 目录",
                    "Could not resolve host .gemini/config directory"
                );
                return false;
            }
            string cfgPath = Path.Combine(cfgDir, "config.json");
            try
            {
                string badDir;
                uint dirTag;
                if (HasUnsafeReparsePointInChain(cfgDir, out badDir, out dirTag))
                {
                    reason = InstallerI18n.TrFormat(
                        "宿主配置目录链路包含 {0}，已按安全策略跳过自动写入: {1}",
                        "Host config directory chain contains {0}; auto-write skipped by security policy: {1}",
                        DescribeReparseTag(dirTag),
                        badDir
                    );
                    return false;
                }
                uint cfgTag;
                if (IsUnsafeReparsePoint(cfgPath, out cfgTag))
                {
                    reason = InstallerI18n.TrFormat(
                        "宿主 config.json 为 {0}（如 dotfiles 软链接），已保护原链接未覆盖: {1}",
                        "Host config.json is a {0} (e.g. dotfiles symlink); original link preserved without overwriting: {1}",
                        DescribeReparseTag(cfgTag),
                        cfgPath
                    );
                    return false;
                }
                if (enable)
                {
                    Directory.CreateDirectory(cfgDir);
                    if (HasUnsafeReparsePointInChain(cfgDir, out badDir, out dirTag))
                    {
                        reason = InstallerI18n.TrFormat(
                            "宿主配置目录链路包含 {0}，已按安全策略跳过自动写入: {1}",
                            "Host config directory chain contains {0}; auto-write skipped by security policy: {1}",
                            DescribeReparseTag(dirTag),
                            badDir
                        );
                        return false;
                    }
                    if (IsUnsafeReparsePoint(cfgPath, out cfgTag))
                    {
                        reason = InstallerI18n.TrFormat(
                            "宿主 config.json 为 {0}（如 dotfiles 软链接），已保护原链接未覆盖: {1}",
                            "Host config.json is a {0} (e.g. dotfiles symlink); original link preserved without overwriting: {1}",
                            DescribeReparseTag(cfgTag),
                            cfgPath
                        );
                        return false;
                    }
                    Dictionary<string, object> rootObj = new Dictionary<string, object>(StringComparer.Ordinal);
                    if (File.Exists(cfgPath))
                    {
                        string raw = File.ReadAllText(cfgPath, Encoding.UTF8).TrimStart('\uFEFF').Trim();
                        if (raw.Length > 0)
                        {
                            Dictionary<string, object> parsed = MiniJson.ParseObject(raw);
                            if (parsed == null)
                            {
                                reason = InstallerI18n.Tr(
                                    "宿主 config.json JSON 格式异常，已保护原文件未覆盖",
                                    "Host config.json has invalid JSON syntax; original file preserved without overwriting"
                                );
                                return false;
                            }
                            rootObj = parsed;
                        }
                    }
                    Dictionary<string, object> pluginsObj = null;
                    object existingPlugins;
                    if (rootObj.TryGetValue("plugins", out existingPlugins) && existingPlugins is Dictionary<string, object>)
                    {
                        pluginsObj = (Dictionary<string, object>)existingPlugins;
                    }
                    else
                    {
                        pluginsObj = new Dictionary<string, object>(StringComparer.Ordinal);
                        rootObj["plugins"] = pluginsObj;
                    }
                    Dictionary<string, object> entryObj = null;
                    object existingEntry;
                    if (pluginsObj.TryGetValue("obsidian-prism", out existingEntry) && existingEntry is Dictionary<string, object>)
                    {
                        entryObj = (Dictionary<string, object>)existingEntry;
                    }
                    else
                    {
                        entryObj = new Dictionary<string, object>(StringComparer.Ordinal);
                    }
                    entryObj["enabled"] = true;
                    pluginsObj["obsidian-prism"] = entryObj;
                    if (pluginsObj.ContainsKey("antigravity-prism"))
                    {
                        pluginsObj.Remove("antigravity-prism");
                    }
                    AtomicWriteJson(cfgPath, rootObj);
                    return true;
                }

                if (File.Exists(cfgPath))
                {
                    string raw = File.ReadAllText(cfgPath, Encoding.UTF8).TrimStart('\uFEFF').Trim();
                    if (raw.Length > 0)
                    {
                        Dictionary<string, object> parsed = MiniJson.ParseObject(raw);
                        if (parsed != null)
                        {
                            bool changed = false;
                            object pVal;
                            if (parsed.TryGetValue("plugins", out pVal) && pVal is Dictionary<string, object>)
                            {
                                Dictionary<string, object> pDict = (Dictionary<string, object>)pVal;
                                if (pDict.Remove("obsidian-prism")) changed = true;
                                if (pDict.Remove("antigravity-prism")) changed = true;
                            }
                            object sVal;
                            if (parsed.TryGetValue("sidecars", out sVal) && sVal is Dictionary<string, object>)
                            {
                                Dictionary<string, object> sDict = (Dictionary<string, object>)sVal;
                                if (sDict.Remove("obsidian-prism/daemon")) changed = true;
                            }
                            if (changed)
                            {
                                AtomicWriteJson(cfgPath, parsed);
                            }
                        }
                    }
                }
                string cacheFile = Path.Combine(cfgDir, "obsidian-prism-thought-cache.json");
                if (!IsUnsafeReparsePoint(cacheFile) && File.Exists(cacheFile))
                {
                    try
                    {
                        ClearReadOnlyAndHiddenAttributes(cacheFile);
                        File.Delete(cacheFile);
                    }
                    catch (Exception ex)
                    {
                        DiagnosticLog.SwallowExpected("host-reg.del-thought-cache", ex);
                    }
                }
                return true;
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("host-reg.sync", ex);
                reason = ex.GetType().Name + ": " + ex.Message;
                return false;
            }
        }

        private static bool IsAntigravityRegistryDisplayName(string disp)
        {
            if (string.IsNullOrEmpty(disp)) return false;
            if (disp.IndexOf("IDE", StringComparison.OrdinalIgnoreCase) >= 0) return false;
            if (disp.IndexOf("Tools", StringComparison.OrdinalIgnoreCase) >= 0) return false;
            return disp.StartsWith("Antigravity", StringComparison.OrdinalIgnoreCase) ||
                   disp.StartsWith("Google Antigravity", StringComparison.OrdinalIgnoreCase);
        }

        private static string TryProbeAntigravityDirCandidate(string dir)
        {
            if (string.IsNullOrEmpty(dir)) return null;
            string cleaned = dir.Trim().Trim('"');
            if (string.IsNullOrEmpty(cleaned)) return null;
            try
            {
                string cand = Path.Combine(cleaned, "Antigravity.exe");
                return File.Exists(cand) ? cand : null;
            }
            catch
            {
                return null;
            }
        }

        private static string TryProbeAntigravityFromCommand(string cmd)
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
                if (string.Equals(Path.GetFileName(pathPart), "Antigravity.exe", StringComparison.OrdinalIgnoreCase) &&
                    File.Exists(pathPart))
                {
                    return pathPart;
                }
                return TryProbeAntigravityDirCandidate(Path.GetDirectoryName(pathPart));
            }
            catch
            {
                return null;
            }
        }

        public static string FindAntigravityExecutable(string preferredExe = null)
        {
            string envExe = Environment.GetEnvironmentVariable("AG_PRISM_ELECTRON_EXE");
            if (!string.IsNullOrEmpty(envExe) && File.Exists(envExe.Trim())) return envExe.Trim();
            if (!string.IsNullOrEmpty(preferredExe) && File.Exists(preferredExe)) return preferredExe;

            string runningExe = null;
            try
            {
                Process[] procs = Process.GetProcessesByName("Antigravity");
                for (int i = 0; i < procs.Length; i++)
                {
                    try
                    {
                        if (runningExe == null)
                        {
                            string p = procs[i].MainModule.FileName;
                            if (!string.IsNullOrEmpty(p) && File.Exists(p)) runningExe = p;
                        }
                    }
                    catch { }
                    finally
                    {
                        try { procs[i].Dispose(); } catch { }
                    }
                }
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("host.probe-running-exe", ex); }
            if (!string.IsNullOrEmpty(runningExe)) return runningExe;

            string localAppData = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrEmpty(localAppData))
            {
                localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            }
            string userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            if (string.IsNullOrEmpty(userProfile))
            {
                userProfile = Environment.GetEnvironmentVariable("USERPROFILE");
            }
            string progFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string progFilesX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string[] candidates = new string[]
            {
                !string.IsNullOrEmpty(localAppData) ? Path.Combine(localAppData, "Programs", "antigravity", "Antigravity.exe") : null,
                !string.IsNullOrEmpty(localAppData) ? Path.Combine(localAppData, "Antigravity", "Antigravity.exe") : null,
                !string.IsNullOrEmpty(progFiles) ? Path.Combine(progFiles, "Antigravity", "Antigravity.exe") : null,
                !string.IsNullOrEmpty(progFilesX86) ? Path.Combine(progFilesX86, "Antigravity", "Antigravity.exe") : null,
                !string.IsNullOrEmpty(userProfile) ? Path.Combine(userProfile, "scoop", "apps", "antigravity", "current", "Antigravity.exe") : null
            };
            for (int i = 0; i < candidates.Length; i++)
            {
                if (!string.IsNullOrEmpty(candidates[i]) && File.Exists(candidates[i])) return candidates[i];
            }

            try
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
                                            if (!IsAntigravityRegistryDisplayName(disp)) continue;

                                            string exe = TryProbeAntigravityDirCandidate(item.GetValue("InstallLocation") as string);
                                            if (exe != null) return exe;

                                            exe = TryProbeAntigravityFromCommand(item.GetValue("UninstallString") as string);
                                            if (exe != null) return exe;

                                            exe = TryProbeAntigravityFromCommand(item.GetValue("DisplayIcon") as string);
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
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("host.probe-registry", ex); }

            if (!IsTestSandboxEnvironment(null))
            {
                string fromShortcut = TryFindAntigravityExeFromShortcuts();
                if (!string.IsNullOrEmpty(fromShortcut)) return fromShortcut;
            }
            return null;
        }

        private static string TryFindAntigravityExeFromShortcuts()
        {
            try
            {
                List<string> dirs = GetShortcutCandidateDirs(null, null);
                if (dirs.Count == 0) return null;
                List<string> lnks = new List<string>();
                for (int i = 0; i < dirs.Count; i++)
                {
                    CollectLnkFilesBounded(dirs[i], 0, lnks);
                }
                if (lnks.Count == 0) return null;
                for (int i = 0; i < lnks.Count; i++)
                {
                    try
                    {
                        WindowsLnkInfo info = WindowsLnkCodec.ReadFile(lnks[i]);
                        string t = info == null ? "" : (info.TargetPath ?? "").Trim().Trim('"');
                        if (!string.IsNullOrEmpty(t) && string.Equals(Path.GetFileName(t), "Antigravity.exe", StringComparison.OrdinalIgnoreCase) && File.Exists(t)) return t;
                    }
                    catch { }
                }
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("host.probe-shortcuts", ex); }
            return null;
        }

        public static string FindFallbackNodeExecutable()
        {
            foreach (string p in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(new char[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
            {
                try { string c = Path.Combine(p.Trim().Trim('"'), "node.exe"); if (File.Exists(c)) return c; } catch { }
            }
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), lad = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), ad = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string[] extra = { string.IsNullOrEmpty(pf) ? "" : Path.Combine(pf, "nodejs", "node.exe"), string.IsNullOrEmpty(lad) ? "" : Path.Combine(lad, "Volta", "bin", "node.exe"), string.IsNullOrEmpty(lad) ? "" : Path.Combine(lad, "Programs", "nodejs", "node.exe") };
            for (int i = 0; i < extra.Length; i++) if (!string.IsNullOrEmpty(extra[i]) && File.Exists(extra[i])) return extra[i];
            if (!string.IsNullOrEmpty(ad))
            {
                string nr = Path.Combine(ad, "nvm");
                if (Directory.Exists(nr))
                {
                    try
                    {
                        string[] ds = Directory.GetDirectories(nr, "v*");
                        Array.Sort(ds, StringComparer.OrdinalIgnoreCase);
                        for (int i = ds.Length - 1; i >= 0; i--)
                        {
                            string c = Path.Combine(ds[i], "node.exe");
                            if (File.Exists(c)) return c;
                        }
                    }
                    catch (Exception ex) { DiagnosticLog.SwallowExpected("host.probe-nvm", ex); }
                }
            }
            return null;
        }

        private static bool IsNodeMajorAtLeast(string exe, int minMajor)
        {
            if (string.IsNullOrEmpty(exe) || !File.Exists(exe)) return false;
            try { int fm = FileVersionInfo.GetVersionInfo(exe).FileMajorPart; if (fm > 0) return fm >= minMajor; } catch { }
            try
            {
                using (Process p = Process.Start(new ProcessStartInfo { FileName = exe, Arguments = "-v", UseShellExecute = false, RedirectStandardOutput = true, CreateNoWindow = true }))
                {
                    if (p == null) return false;
                    string ver = (p.StandardOutput.ReadToEnd() ?? "").Trim().TrimStart('v', 'V');
                    if (!p.WaitForExit(2000) || p.ExitCode != 0) return false;
                    int dot = ver.IndexOf('.'), maj;
                    return int.TryParse(dot > 0 ? ver.Substring(0, dot) : ver, out maj) && maj >= minMajor;
                }
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("host.node-version-check", ex);
                return false;
            }
        }
    }
}
