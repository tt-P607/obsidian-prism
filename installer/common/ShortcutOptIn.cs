using System;
using System.Collections.Generic;
using System.IO;
using System.Text;

namespace AgyClaudeStyle
{
    public static partial class CdpHelper
    {
        public const string CdpOptInFlag = "--remote-debugging-port=0";

        private static long NowEpochMs()
        {
            DateTime epoch = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);
            return (long)(DateTime.UtcNow - epoch).TotalMilliseconds;
        }

        public static bool IsTestSandboxEnvironment(string installDir = null)
        {
            string disable1 = Environment.GetEnvironmentVariable("PRISM_DISABLE_SHORTCUT_SYNC");
            string disable2 = Environment.GetEnvironmentVariable("AG_PRISM_DISABLE_SHORTCUT_SYNC");
            if (disable1 == "1" || disable2 == "1") return true;
            string nodeEnv = Environment.GetEnvironmentVariable("NODE_ENV");
            if (string.Equals(nodeEnv, "test", StringComparison.OrdinalIgnoreCase)) return true;
            if (!string.IsNullOrEmpty(Environment.GetEnvironmentVariable("NODE_TEST_CONTEXT"))) return true;
            if (!string.IsNullOrEmpty(Environment.GetEnvironmentVariable("AG_PRISM_GEMINI_CONFIG_DIR"))) return true;
            if (!string.IsNullOrEmpty(Environment.GetEnvironmentVariable("AG_PRISM_ELECTRON_EXE"))) return true;
            if (!string.IsNullOrEmpty(installDir))
            {
                try
                {
                    string normInst = Path.GetFullPath(installDir).TrimEnd('\\', '/');
                    string normTemp = Path.GetFullPath(Path.GetTempPath()).TrimEnd('\\', '/');
                    if (!string.IsNullOrEmpty(normTemp) &&
                        (string.Equals(normInst, normTemp, StringComparison.OrdinalIgnoreCase) ||
                         normInst.StartsWith(normTemp + "\\", StringComparison.OrdinalIgnoreCase)))
                    {
                        return true;
                    }
                }
                catch { }
            }
            return false;
        }

        public static List<string> GetShortcutCandidateDirs(string installDir, string defaultInstallDir)
        {
            List<string> dirs = new List<string>();
            string envDirs = Environment.GetEnvironmentVariable("AG_PRISM_SHORTCUT_DIRS");
            if (!string.IsNullOrEmpty(envDirs))
            {
                string trimmedEnv = envDirs.Trim();
                if (string.Equals(trimmedEnv, "none", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(trimmedEnv, "off", StringComparison.OrdinalIgnoreCase))
                {
                    return dirs;
                }
                string[] parts = trimmedEnv.Split(new char[] { ';' }, StringSplitOptions.RemoveEmptyEntries);
                for (int i = 0; i < parts.Length; i++)
                {
                    string d = parts[i].Trim();
                    if (!string.IsNullOrEmpty(d) && Directory.Exists(d) && !dirs.Contains(d)) dirs.Add(d);
                }
                return dirs;
            }

            // 隔离测试沙盒，避免触碰真实桌面快捷方式
            if (IsTestSandboxEnvironment(installDir))
            {
                return dirs;
            }

            string userDesktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            string userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            if (string.IsNullOrEmpty(userProfile))
            {
                userProfile = Environment.GetEnvironmentVariable("USERPROFILE");
            }
            string profileDesktop = !string.IsNullOrEmpty(userProfile) ? Path.Combine(userProfile, "Desktop") : null;
            string userStartMenu = Environment.GetFolderPath(Environment.SpecialFolder.StartMenu);
            string userPrograms = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
            string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string ql = !string.IsNullOrEmpty(appData) ? Path.Combine(appData, @"Microsoft\Internet Explorer\Quick Launch") : null;
            string quickLaunch = ql;
            string taskbarPinned = ql != null ? Path.Combine(ql, @"User Pinned\TaskBar") : null;
            string startMenuPinned = ql != null ? Path.Combine(ql, @"User Pinned\StartMenu") : null;
            string implicitPinned = ql != null ? Path.Combine(ql, @"User Pinned\ImplicitAppShortcuts") : null;
            string commonDesktop = Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory);
            string commonStartMenu = Environment.GetFolderPath(Environment.SpecialFolder.CommonStartMenu);
            string commonPrograms = Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms);

            string[] raw = new string[]
            {
                userDesktop,
                profileDesktop,
                userStartMenu,
                userPrograms,
                quickLaunch,
                taskbarPinned,
                startMenuPinned,
                implicitPinned,
                commonDesktop,
                commonStartMenu,
                commonPrograms
            };
            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            for (int i = 0; i < raw.Length; i++)
            {
                if (string.IsNullOrEmpty(raw[i])) continue;
                try
                {
                    if (!Directory.Exists(raw[i])) continue;
                    string norm = Path.GetFullPath(raw[i]).TrimEnd('\\', '/');
                    if (seen.Add(norm))
                    {
                        dirs.Add(raw[i]);
                    }
                }
                catch { }
            }
            return dirs;
        }

        private static void CollectLnkFilesBounded(string dir, int depth, List<string> outFiles)
        {
            if (depth > 3 || string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return;
            try
            {
                string[] lnks = Directory.GetFiles(dir, "*.lnk", SearchOption.TopDirectoryOnly);
                for (int i = 0; i < lnks.Length; i++)
                {
                    outFiles.Add(lnks[i]);
                }
            }
            catch { }
            if (depth >= 3) return;
            try
            {
                string[] subs = Directory.GetDirectories(dir);
                for (int i = 0; i < subs.Length; i++)
                {
                    if (IsUnsafeReparsePoint(subs[i])) continue;
                    CollectLnkFilesBounded(subs[i], depth + 1, outFiles);
                }
            }
            catch { }
        }

        private static List<string> ReadPatchedShortcutsRecord(string stateDir)
        {
            List<string> list = new List<string>();
            if (string.IsNullOrEmpty(stateDir)) return list;
            try
            {
                string recPath = Path.Combine(stateDir, ".patched-shortcuts.json");
                if (!File.Exists(recPath)) return list;
                Dictionary<string, object> obj = MiniJson.ParseObject(File.ReadAllText(recPath, Encoding.UTF8));
                object arrObj;
                if (obj != null && obj.TryGetValue("patchedPaths", out arrObj) && arrObj is List<object>)
                {
                    List<object> rawList = (List<object>)arrObj;
                    for (int i = 0; i < rawList.Count; i++)
                    {
                        string p = rawList[i] as string;
                        if (!string.IsNullOrEmpty(p)) list.Add(p);
                    }
                }
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("shortcut.read-record", ex);
            }
            return list;
        }

        private static void WritePatchedShortcutsRecord(string stateDir, List<string> paths)
        {
            if (string.IsNullOrEmpty(stateDir)) return;
            try
            {
                Directory.CreateDirectory(stateDir);
                string recPath = Path.Combine(stateDir, ".patched-shortcuts.json");
                List<object> arr = new List<object>();
                HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                for (int i = 0; i < paths.Count; i++)
                {
                    if (!string.IsNullOrEmpty(paths[i]) && seen.Add(paths[i]))
                    {
                        arr.Add(paths[i]);
                    }
                }
                Dictionary<string, object> root = new Dictionary<string, object>(StringComparer.Ordinal);
                root["patchedPaths"] = arr;
                root["updatedAt"] = NowEpochMs();
                AtomicWriteJson(recPath, root);
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("shortcut.write-record", ex);
            }
        }

        public static int EnsureAntigravityShortcutsOptIn(
            string installDir,
            string defaultInstallDir,
            string stateDir,
            Action<string> log = null
        )
        {
            int skippedCount;
            int alreadySetCount;
            return EnsureAntigravityShortcutsOptIn(installDir, defaultInstallDir, stateDir, out skippedCount, out alreadySetCount, null, log);
        }

        public static int EnsureAntigravityShortcutsOptIn(
            string installDir,
            string defaultInstallDir,
            string stateDir,
            out int skippedCount,
            out int alreadySetCount,
            List<string> skippedPaths = null,
            Action<string> log = null
        )
        {
            skippedCount = 0;
            alreadySetCount = 0;
            List<string> rootDirs = GetShortcutCandidateDirs(installDir, defaultInstallDir);
            if (rootDirs.Count == 0) return 0;

            List<string> rawLnkFiles = new List<string>();
            for (int i = 0; i < rootDirs.Count; i++)
            {
                CollectLnkFilesBounded(rootDirs[i], 0, rawLnkFiles);
            }
            if (rawLnkFiles.Count == 0) return 0;

            HashSet<string> seenLnks = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            List<string> lnkFiles = new List<string>();
            for (int i = 0; i < rawLnkFiles.Count; i++)
            {
                string p = rawLnkFiles[i];
                if (!string.IsNullOrEmpty(p) && seenLnks.Add(p))
                {
                    lnkFiles.Add(p);
                }
            }
            if (lnkFiles.Count == 0) return 0;

            List<string> recorded = ReadPatchedShortcutsRecord(stateDir);
            List<string> localSkipped = skippedPaths ?? new List<string>();
            int patchedCount = 0;
            try
            {
                for (int i = 0; i < lnkFiles.Count; i++)
                {
                    string lnkPath = lnkFiles[i];
                    if (IsUnsafeReparsePoint(lnkPath)) continue;
                    bool matchedAntigravity = false;
                    try
                    {
                        WindowsLnkInfo info = WindowsLnkCodec.ReadFile(lnkPath);
                        if (info == null) continue;
                        string target = info.TargetPath ?? "";
                        string fileName = Path.GetFileName(target.Trim().Trim('"'));
                        if (!string.Equals(fileName, "Antigravity.exe", StringComparison.OrdinalIgnoreCase))
                        {
                            continue;
                        }
                        matchedAntigravity = true;
                        string origArgs = info.Arguments ?? "";
                        if (origArgs.IndexOf("--remote-debugging-port", StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            alreadySetCount++;
                            continue;
                        }
                        string nextArgs = string.IsNullOrEmpty(origArgs.Trim())
                            ? CdpOptInFlag
                            : (origArgs.TrimEnd() + " " + CdpOptInFlag);
                        // 清理普通 .lnk 只读属性后以 MS-SHLLINK 写回
                        ClearReadOnlyAndHiddenAttributes(lnkPath);
                        WindowsLnkCodec.WriteArguments(lnkPath, nextArgs);
                        recorded.Add(lnkPath);
                        patchedCount++;
                    }
                    catch (Exception itemEx)
                    {
                        DiagnosticLog.SwallowExpected("shortcut.patch-item", itemEx);
                        if (matchedAntigravity ||
                            string.Equals(Path.GetFileName(lnkPath), "Antigravity.lnk", StringComparison.OrdinalIgnoreCase))
                        {
                            skippedCount++;
                            localSkipped.Add(lnkPath);
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("shortcut.scan", ex);
                if (log != null)
                {
                    log(InstallerI18n.TrFormat(
                        "[!] 快捷方式扫描异常（非致命，已跳过）: {0}",
                        "[!] Shortcut scan warning (non-fatal, skipped): {0}",
                        ex.Message
                    ));
                }
            }

            if (patchedCount > 0)
            {
                WritePatchedShortcutsRecord(stateDir, recorded);
                if (log != null)
                {
                    log(InstallerI18n.TrFormat(
                        "已自动维护 {0} 个 Antigravity 快捷方式开启 --remote-debugging-port=0",
                        "Updated {0} Antigravity shortcut(s) with --remote-debugging-port=0",
                        patchedCount
                    ));
                }
            }
            if (skippedCount > 0 && log != null)
            {
                log(InstallerI18n.TrFormat(
                    "[!] 已跳过 {0} 个受保护或只读的系统级 Antigravity 快捷方式（不影响安装，需提权或手动追加参数）: {1}",
                    "[!] Skipped {0} protected/read-only system Antigravity shortcut(s) (non-fatal; run as Administrator or append flag manually): {1}",
                    skippedCount,
                    localSkipped[0]
                ));
            }
            return patchedCount;
        }

        private static string StripOptInFlagFromArguments(string rawArgs)
        {
            if (string.IsNullOrEmpty(rawArgs)) return "";
            string[] tokens = rawArgs.Split(new char[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
            List<string> kept = new List<string>();
            for (int i = 0; i < tokens.Length; i++)
            {
                string t = tokens[i];
                if (string.Equals(t, CdpOptInFlag, StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(t, "\"--remote-debugging-port=0\"", StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }
                kept.Add(t);
            }
            return string.Join(" ", kept.ToArray());
        }

        public static int RestoreAntigravityShortcutsOptIn(
            string installDir,
            string defaultInstallDir,
            string stateDir,
            Action<string> log = null
        )
        {
            HashSet<string> candidateLnks = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            List<string> rootDirs = GetShortcutCandidateDirs(installDir, defaultInstallDir);
            List<string> scanned = new List<string>();
            for (int i = 0; i < rootDirs.Count; i++)
            {
                CollectLnkFilesBounded(rootDirs[i], 0, scanned);
            }
            for (int i = 0; i < scanned.Count; i++) candidateLnks.Add(scanned[i]);

            string[] stateCandidates = new string[] { stateDir, installDir };
            for (int s = 0; s < stateCandidates.Length; s++)
            {
                List<string> rec = ReadPatchedShortcutsRecord(stateCandidates[s]);
                for (int i = 0; i < rec.Count; i++) candidateLnks.Add(rec[i]);
            }

            int restoredCount = 0;
            if (candidateLnks.Count > 0)
            {
                try
                {
                    foreach (string lnkPath in candidateLnks)
                    {
                        if (string.IsNullOrEmpty(lnkPath) || !File.Exists(lnkPath) || IsUnsafeReparsePoint(lnkPath)) continue;
                        try
                        {
                            WindowsLnkInfo info = WindowsLnkCodec.ReadFile(lnkPath);
                            if (info == null) continue;
                            string target = info.TargetPath ?? "";
                            string fileName = Path.GetFileName(target.Trim().Trim('"'));
                            if (!string.Equals(fileName, "Antigravity.exe", StringComparison.OrdinalIgnoreCase))
                            {
                                continue;
                            }
                            string origArgs = info.Arguments ?? "";
                            if (origArgs.IndexOf(CdpOptInFlag, StringComparison.OrdinalIgnoreCase) < 0)
                            {
                                continue;
                            }
                            string restoredArgs = StripOptInFlagFromArguments(origArgs);
                            ClearReadOnlyAndHiddenAttributes(lnkPath);
                            WindowsLnkCodec.WriteArguments(lnkPath, restoredArgs);
                            restoredCount++;
                        }
                        catch (Exception ex) { DiagnosticLog.SwallowExpected("shortcut.restore-item", ex); }
                    }
                }
                catch (Exception ex) { DiagnosticLog.SwallowExpected("shortcut.restore-loop", ex); }
            }

            for (int s = 0; s < stateCandidates.Length; s++)
            {
                if (string.IsNullOrEmpty(stateCandidates[s])) continue;
                try
                {
                    string recFile = Path.Combine(stateCandidates[s], ".patched-shortcuts.json");
                    if (File.Exists(recFile)) File.Delete(recFile);
                }
                catch (Exception ex) { DiagnosticLog.SwallowExpected("shortcut.delete-record", ex); }
            }

            if (restoredCount > 0 && log != null)
            {
                log(InstallerI18n.TrFormat(
                    "已还原 {0} 个 Antigravity 快捷方式启动参数",
                    "Restored launch arguments for {0} Antigravity shortcut(s)",
                    restoredCount
                ));
            }
            return restoredCount;
        }
    }
}
