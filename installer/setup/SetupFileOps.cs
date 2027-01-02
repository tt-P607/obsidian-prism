using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Threading;

namespace AgyClaudeStyle.Installer
{
    internal static partial class InstallerCore
    {
        private static int _fileWriteSeq = 0;

        public static string GetDefaultInstallDir()
        {
            string localAppData = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrEmpty(localAppData) || string.IsNullOrEmpty(localAppData.Trim()))
            {
                localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            }
            return Path.Combine(localAppData.Trim(), "obsidian-prism");
        }

        /// <summary>
        /// 规范化目录路径，保留盘符根路径末尾斜杠（例如 C:\ 不会被截断为 C:）。
        /// </summary>
        public static string NormalizeDirPath(string path)
        {
            return CdpHelper.NormalizeChainPath(path);
        }

        private static bool IsReparsePoint(string path)
        {
            return CdpHelper.IsUnsafeReparsePoint(path);
        }

        private static bool IsReparsePoint(string path, out uint reparseTag)
        {
            return CdpHelper.IsUnsafeReparsePoint(path, out reparseTag);
        }

        private static string ResolveInstallChainStopRoot(string dirPath)
        {
            return CdpHelper.ResolveInstallChainStopRoot(dirPath);
        }

        private static void AssertNoReparsePointChain(string dirPath, string stopAtRoot)
        {
            CdpHelper.AssertNoReparsePointChain(dirPath, stopAtRoot);
        }

        private static string ResolveSafeZipEntryDestPath(string targetRoot, string relPath)
        {
            if (string.IsNullOrEmpty(targetRoot) || string.IsNullOrEmpty(relPath))
            {
                throw new InvalidOperationException(InstallerI18n.Tr(
                    "非法的 ZIP 解压目标路径",
                    "Invalid ZIP extraction target path"
                ));
            }
            string normalizedRel = relPath.Replace('/', '\\');
            if (normalizedRel.StartsWith("\\", StringComparison.Ordinal) || Path.IsPathRooted(normalizedRel))
            {
                throw new InvalidOperationException(InstallerI18n.TrFormat(
                    "检测到非法绝对路径 ZIP 条目: {0}",
                    "Detected illegal absolute path in ZIP entry: {0}",
                    relPath
                ));
            }
            string rootFull = NormalizeDirPath(targetRoot);
            string rootPrefix = rootFull.TrimEnd('\\', '/') + Path.DirectorySeparatorChar;
            string destFull = Path.GetFullPath(Path.Combine(rootFull, normalizedRel));
            if (!destFull.StartsWith(rootPrefix, StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException(InstallerI18n.TrFormat(
                    "检测到 ZIP Slip 越界路径: {0}",
                    "Detected ZIP Slip path traversal: {0}",
                    relPath
                ));
            }
            string parent = Path.GetDirectoryName(destFull);
            if (!string.IsNullOrEmpty(parent))
            {
                AssertNoReparsePointChain(parent, rootFull);
            }
            uint destTag;
            if (IsReparsePoint(destFull, out destTag))
            {
                throw new InvalidOperationException(InstallerI18n.TrFormat(
                    "检测到目标文件为符号链接或重解析点 [{0}]，已拒绝覆盖: {1}",
                    "Target file is a symbolic link or reparse point [{0}]; overwrite refused: {1}",
                    CdpHelper.DescribeReparseTag(destTag),
                    destFull
                ));
            }
            return destFull;
        }

        /// <summary>
        /// 判断路径是否为驱动器根目录、用户主目录或系统关键目录等危险根路径。
        /// </summary>
        public static bool IsDangerousRootPath(string dirPath)
        {
            if (string.IsNullOrEmpty(dirPath) || string.IsNullOrEmpty(dirPath.Trim())) return true;
            string norm;
            string root;
            try
            {
                norm = NormalizeDirPath(dirPath);
                root = Path.GetPathRoot(norm);
            }
            catch
            {
                return true;
            }
            if (string.IsNullOrEmpty(norm) || string.IsNullOrEmpty(root)) return true;
            if (string.Equals(norm.TrimEnd('\\', '/'), root.TrimEnd('\\', '/'), StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }

            string normSlash = norm.TrimEnd('\\', '/') + Path.DirectorySeparatorChar;
            List<string> protectedRoots = new List<string>();
            Action<string> addProtected = (p) =>
            {
                if (string.IsNullOrEmpty(p)) return;
                try { protectedRoots.Add(NormalizeDirPath(p)); } catch { }
            };

            addProtected(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile));
            addProtected(Environment.GetEnvironmentVariable("USERPROFILE"));
            string homeDrive = Environment.GetEnvironmentVariable("HOMEDRIVE");
            string homePath = Environment.GetEnvironmentVariable("HOMEPATH");
            if (!string.IsNullOrEmpty(homeDrive) && !string.IsNullOrEmpty(homePath))
            {
                addProtected(homeDrive + homePath);
            }
            addProtected(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData));
            addProtected(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData));
            addProtected(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData));
            addProtected(Environment.GetFolderPath(Environment.SpecialFolder.Windows));
            addProtected(Environment.GetFolderPath(Environment.SpecialFolder.System));
            addProtected(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles));
            addProtected(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86));
            addProtected(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory));
            addProtected(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments));
            addProtected(Path.GetTempPath());

            string userHome = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            if (string.IsNullOrEmpty(userHome)) userHome = Environment.GetEnvironmentVariable("USERPROFILE");
            List<string> redlineDirs = new List<string>();
            Action<string> addRedline = (p) =>
            {
                if (string.IsNullOrEmpty(p)) return;
                try { redlineDirs.Add(NormalizeDirPath(p)); } catch { }
            };
            if (!string.IsNullOrEmpty(userHome))
            {
                string geminiDir = Path.Combine(userHome, ".gemini");
                addProtected(geminiDir);
                addProtected(Path.Combine(geminiDir, "config"));
                addProtected(Path.Combine(geminiDir, "config", "plugins"));
                addProtected(Path.Combine(geminiDir, "antigravity"));
                addRedline(Path.Combine(geminiDir, "antigravity", "conversations_archive"));
                addRedline(Path.Combine(geminiDir, "antigravity", "prism-knowledge-space"));
                addRedline(Path.Combine(userHome, "Documents", "Antigravity-Spark"));
            }
            string myDocs = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
            if (!string.IsNullOrEmpty(myDocs))
            {
                addRedline(Path.Combine(myDocs, "Antigravity-Spark"));
            }

            for (int i = 0; i < protectedRoots.Count; i++)
            {
                string p = protectedRoots[i];
                if (string.IsNullOrEmpty(p)) continue;
                if (string.Equals(norm, p, StringComparison.OrdinalIgnoreCase)) return true;
                if (p.StartsWith(normSlash, StringComparison.OrdinalIgnoreCase)) return true;
            }
            for (int i = 0; i < redlineDirs.Count; i++)
            {
                string p = redlineDirs[i];
                if (string.IsNullOrEmpty(p)) continue;
                string pSlash = p.TrimEnd('\\', '/') + Path.DirectorySeparatorChar;
                if (string.Equals(norm, p, StringComparison.OrdinalIgnoreCase)) return true;
                if (norm.StartsWith(pSlash, StringComparison.OrdinalIgnoreCase)) return true;
                if (p.StartsWith(normSlash, StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        private static bool IsValidGeminiRootDir(string dirPath)
        {
            if (string.IsNullOrEmpty(dirPath)) return false;
            try
            {
                string norm = NormalizeDirPath(dirPath);
                return string.Equals(Path.GetFileName(norm), ".gemini", StringComparison.OrdinalIgnoreCase);
            }
            catch { return false; }
        }

        private static bool IsAllowedTelemetryOverrideDir(string candidate, string geminiRoot, out string matchedRoot)
        {
            matchedRoot = null;
            if (string.IsNullOrEmpty(candidate) || string.IsNullOrEmpty(candidate.Trim())) return false;
            string norm;
            try { norm = NormalizeDirPath(candidate.Trim()); }
            catch { return false; }
            if (IsDangerousRootPath(norm)) return false;

            string[] segs = norm.Split(new char[] { Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar }, StringSplitOptions.RemoveEmptyEntries);
            bool owned = false;
            for (int i = 0; i < segs.Length; i++)
            {
                if (string.Equals(segs[i], "conversations_archive", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(segs[i], "prism-knowledge-space", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(segs[i], "antigravity-spark", StringComparison.OrdinalIgnoreCase))
                {
                    return false;
                }
                if (string.Equals(segs[i], "telemetry", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(segs[i], "obsidian-prism", StringComparison.OrdinalIgnoreCase))
                {
                    owned = true;
                }
            }
            if (!owned) return false;

            List<string> allowedRoots = new List<string>();
            Action<string> addBase = (b) =>
            {
                if (string.IsNullOrEmpty(b)) return;
                try { allowedRoots.Add(NormalizeDirPath(b)); } catch { }
            };
            if (IsValidGeminiRootDir(geminiRoot)) addBase(geminiRoot);
            string userHome = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            if (string.IsNullOrEmpty(userHome)) userHome = Environment.GetEnvironmentVariable("USERPROFILE");
            if (!string.IsNullOrEmpty(userHome)) addBase(Path.Combine(userHome, ".gemini"));
            addBase(Path.GetTempPath());

            for (int i = 0; i < allowedRoots.Count; i++)
            {
                string root = allowedRoots[i];
                string prefix = root.TrimEnd('\\', '/') + Path.DirectorySeparatorChar;
                if (norm.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                {
                    matchedRoot = root;
                    return true;
                }
            }
            return false;
        }

        private static bool IsAllowedAddonsOverrideDir(string candidate, string geminiRoot, out string matchedRoot)
        {
            matchedRoot = null;
            if (string.IsNullOrEmpty(candidate) || string.IsNullOrEmpty(candidate.Trim())) return false;
            string norm;
            try { norm = NormalizeDirPath(candidate.Trim()); }
            catch { return false; }
            if (IsDangerousRootPath(norm)) return false;

            string[] segs = norm.Split(new char[] { Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar }, StringSplitOptions.RemoveEmptyEntries);
            bool owned = false;
            for (int i = 0; i < segs.Length; i++)
            {
                if (string.Equals(segs[i], "conversations_archive", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(segs[i], "prism-knowledge-space", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(segs[i], "antigravity-spark", StringComparison.OrdinalIgnoreCase))
                {
                    return false;
                }
                if (string.Equals(segs[i], "addons", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(segs[i], "obsidian-prism", StringComparison.OrdinalIgnoreCase))
                {
                    owned = true;
                }
            }
            if (!owned) return false;

            List<string> allowedRoots = new List<string>();
            Action<string> addBase = (b) =>
            {
                if (string.IsNullOrEmpty(b)) return;
                try { allowedRoots.Add(NormalizeDirPath(b)); } catch { }
            };
            if (IsValidGeminiRootDir(geminiRoot)) addBase(geminiRoot);
            string userHome = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            if (string.IsNullOrEmpty(userHome)) userHome = Environment.GetEnvironmentVariable("USERPROFILE");
            if (!string.IsNullOrEmpty(userHome)) addBase(Path.Combine(userHome, ".gemini"));
            addBase(Path.GetTempPath());

            for (int i = 0; i < allowedRoots.Count; i++)
            {
                string root = allowedRoots[i];
                string prefix = root.TrimEnd('\\', '/') + Path.DirectorySeparatorChar;
                if (norm.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                {
                    matchedRoot = root;
                    return true;
                }
            }
            return false;
        }

        private static bool IsAllowedUsageCacheOverrideFile(string candidate, string hostCfgDir, string geminiRoot, out string matchedRoot)
        {
            matchedRoot = null;
            if (string.IsNullOrEmpty(candidate) || string.IsNullOrEmpty(candidate.Trim())) return false;
            string normFile;
            string parentDir;
            try
            {
                normFile = Path.GetFullPath(candidate.Trim());
                parentDir = Path.GetDirectoryName(normFile);
            }
            catch { return false; }
            if (string.IsNullOrEmpty(parentDir)) return false;
            if (!string.Equals(Path.GetFileName(normFile), "obsidian-prism-usage-rollup-cache.json", StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }
            string normParent;
            try { normParent = NormalizeDirPath(parentDir); }
            catch { return false; }
            string[] segs = normParent.Split(new char[] { Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar }, StringSplitOptions.RemoveEmptyEntries);
            for (int i = 0; i < segs.Length; i++)
            {
                if (string.Equals(segs[i], "conversations_archive", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(segs[i], "prism-knowledge-space", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(segs[i], "Antigravity-Spark", StringComparison.OrdinalIgnoreCase))
                {
                    return false;
                }
            }

            List<string> allowedRoots = new List<string>();
            Action<string> addBase = (b) =>
            {
                if (string.IsNullOrEmpty(b)) return;
                try { allowedRoots.Add(NormalizeDirPath(b)); } catch { }
            };
            if (!string.IsNullOrEmpty(hostCfgDir)) addBase(hostCfgDir);
            if (IsValidGeminiRootDir(geminiRoot)) addBase(geminiRoot);
            string userHome = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            if (string.IsNullOrEmpty(userHome)) userHome = Environment.GetEnvironmentVariable("USERPROFILE");
            if (!string.IsNullOrEmpty(userHome)) addBase(Path.Combine(userHome, ".gemini"));
            addBase(Path.GetTempPath());

            for (int i = 0; i < allowedRoots.Count; i++)
            {
                string root = allowedRoots[i];
                string rootSlash = root.TrimEnd('\\', '/') + Path.DirectorySeparatorChar;
                if (string.Equals(normParent, root, StringComparison.OrdinalIgnoreCase) ||
                    normParent.StartsWith(rootSlash, StringComparison.OrdinalIgnoreCase))
                {
                    matchedRoot = root;
                    return true;
                }
            }
            return false;
        }

        private static void ClearTreeReadOnlyAttributesNoSymlink(string dir, int depth)
        {
            if (depth > 16 || string.IsNullOrEmpty(dir) || !Directory.Exists(dir) || IsReparsePoint(dir)) return;
            CdpHelper.ClearReadOnlyAndHiddenAttributes(dir);
            try
            {
                string[] files = Directory.GetFiles(dir);
                for (int i = 0; i < files.Length; i++)
                {
                    if (!IsReparsePoint(files[i])) CdpHelper.ClearReadOnlyAndHiddenAttributes(files[i]);
                }
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("setup.clear-tree-files", ex); }
            try
            {
                string[] subDirs = Directory.GetDirectories(dir);
                for (int i = 0; i < subDirs.Length; i++)
                {
                    if (!IsReparsePoint(subDirs[i])) ClearTreeReadOnlyAttributesNoSymlink(subDirs[i], depth + 1);
                }
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("setup.clear-tree-dirs", ex); }
        }

        private static void SafeDeleteDirectory(string dir)
        {
            if (string.IsNullOrEmpty(dir)) return;
            if (IsDangerousRootPath(dir))
            {
                throw new InvalidOperationException(InstallerI18n.TrFormat(
                    "已拒绝删除受保护的系统或用户根目录: {0}",
                    "Refused to delete protected system or user root directory: {0}",
                    dir
                ));
            }
            if (!Directory.Exists(dir)) return;
            if (IsReparsePoint(dir))
            {
                Directory.Delete(dir, false);
                return;
            }
            ClearTreeReadOnlyAttributesNoSymlink(dir, 0);
            int[] backoffs = new int[] { 80, 160, 300 };
            for (int attempt = 0; attempt <= backoffs.Length; attempt++)
            {
                try
                {
                    if (!Directory.Exists(dir)) return;
                    Directory.Delete(dir, true);
                    return;
                }
                catch (IOException)
                {
                    if (attempt >= backoffs.Length) throw;
                    ClearTreeReadOnlyAttributesNoSymlink(dir, 0);
                    Thread.Sleep(backoffs[attempt]);
                }
                catch (UnauthorizedAccessException)
                {
                    if (attempt >= backoffs.Length) throw;
                    ClearTreeReadOnlyAttributesNoSymlink(dir, 0);
                    Thread.Sleep(backoffs[attempt]);
                }
            }
        }

        private static void CleanInstallDirKeepingSelfExe(string dir, string selfExeFullPath)
        {
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir) || IsReparsePoint(dir)) return;
            try
            {
                string[] files = Directory.GetFiles(dir);
                for (int i = 0; i < files.Length; i++)
                {
                    string fp = files[i];
                    if (string.Equals(Path.GetFullPath(fp), selfExeFullPath, StringComparison.OrdinalIgnoreCase)) continue;
                    if (IsReparsePoint(fp)) continue;
                    try
                    {
                        CdpHelper.ClearReadOnlyAndHiddenAttributes(fp);
                        File.Delete(fp);
                    }
                    catch (Exception ex) { DiagnosticLog.SwallowExpected("setup.clean-self-file", ex); }
                }
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("setup.clean-self-enum", ex); }

            try
            {
                string[] subDirs = Directory.GetDirectories(dir);
                for (int i = 0; i < subDirs.Length; i++)
                {
                    string subDir = subDirs[i];
                    if (IsReparsePoint(subDir))
                    {
                        try { Directory.Delete(subDir, false); } catch { }
                        continue;
                    }
                    CleanInstallDirKeepingSelfExe(subDir, selfExeFullPath);
                    try
                    {
                        if (Directory.GetFileSystemEntries(subDir).Length == 0)
                        {
                            Directory.Delete(subDir, false);
                        }
                    }
                    catch { }
                }
            }
            catch (Exception ex) { DiagnosticLog.SwallowExpected("setup.clean-self-dirs", ex); }
        }

        private static bool IsExecutableLikeFile(string path)
        {
            if (string.IsNullOrEmpty(path)) return false;
            string ext = Path.GetExtension(path);
            return string.Equals(ext, ".exe", StringComparison.OrdinalIgnoreCase) ||
                   string.Equals(ext, ".dll", StringComparison.OrdinalIgnoreCase);
        }

        private static void CleanupStaleOldFiles(string dir, int depth = 0)
        {
            if (depth > 8 || string.IsNullOrEmpty(dir) || !Directory.Exists(dir) || IsReparsePoint(dir)) return;
            try
            {
                string[] oldFiles = Directory.GetFiles(dir, "*.old.*", SearchOption.TopDirectoryOnly);
                for (int i = 0; i < oldFiles.Length; i++)
                {
                    try
                    {
                        if (!IsReparsePoint(oldFiles[i]))
                        {
                            CdpHelper.ClearReadOnlyAndHiddenAttributes(oldFiles[i]);
                            File.Delete(oldFiles[i]);
                        }
                    }
                    catch (Exception ex) { DiagnosticLog.SwallowExpected("setup.cleanup-stale-old", ex); }
                }
            }
            catch { }
            if (depth >= 8) return;
            try
            {
                string[] subDirs = Directory.GetDirectories(dir);
                for (int i = 0; i < subDirs.Length; i++)
                {
                    if (!IsReparsePoint(subDirs[i]))
                    {
                        CleanupStaleOldFiles(subDirs[i], depth + 1);
                    }
                }
            }
            catch { }
        }

        private static void WriteZipEntryWithRetry(ZipArchiveEntry entry, string destPath)
        {
            uint preTag;
            if (IsReparsePoint(destPath, out preTag))
            {
                throw new InvalidOperationException(InstallerI18n.TrFormat(
                    "检测到目标文件为符号链接或重解析点 [{0}]，已拒绝覆盖: {1}",
                    "Target file is a symbolic link or reparse point [{0}]; overwrite refused: {1}",
                    CdpHelper.DescribeReparseTag(preTag),
                    destPath
                ));
            }

            byte[] payloadBytes;
            using (Stream inStream = entry.Open())
            using (MemoryStream ms = new MemoryStream())
            {
                inStream.CopyTo(ms);
                payloadBytes = ms.ToArray();
            }

            int pid = Process.GetCurrentProcess().Id;
            int seq = Interlocked.Increment(ref _fileWriteSeq);
            string tmpPath = destPath + ".tmp." + pid + "." + seq;
            bool isExe = IsExecutableLikeFile(destPath);
            int[] backoffs = new int[] { 60, 120, 220, 350, 500 };
            Exception lastErr = null;

            try
            {
                for (int attempt = 0; attempt <= backoffs.Length; attempt++)
                {
                    try
                    {
                        uint curTag;
                        if (IsReparsePoint(destPath, out curTag))
                        {
                            throw new InvalidOperationException(InstallerI18n.TrFormat(
                                "检测到目标文件为符号链接或重解析点 [{0}]，已拒绝覆盖: {1}",
                                "Target file is a symbolic link or reparse point [{0}]; overwrite refused: {1}",
                                CdpHelper.DescribeReparseTag(curTag),
                                destPath
                            ));
                        }
                        if (!File.Exists(destPath))
                        {
                            // 全新文件以 CreateNew 一次原子落盘，避免先写 .tmp 再改名触发实时防护双重扫描与抢锁重试
                            using (FileStream directStream = new FileStream(destPath, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                            {
                                directStream.Write(payloadBytes, 0, payloadBytes.Length);
                            }
                            return;
                        }

                        if (IsReparsePoint(tmpPath))
                        {
                            throw new InvalidOperationException(InstallerI18n.TrFormat(
                                "检测到临时目标为符号链接或重解析点，已拒绝写入: {0}",
                                "Temporary target is a symbolic link or reparse point; write refused: {0}",
                                tmpPath
                            ));
                        }

                        using (FileStream tmpStream = new FileStream(tmpPath, FileMode.Create, FileAccess.Write, FileShare.None))
                        {
                            tmpStream.Write(payloadBytes, 0, payloadBytes.Length);
                        }

                        if (!File.Exists(destPath))
                        {
                            File.Move(tmpPath, destPath);
                            return;
                        }

                        CdpHelper.ClearReadOnlyAndHiddenAttributes(destPath);
                        try
                        {
                            CdpHelper.AtomicReplaceFile(tmpPath, destPath);
                            return;
                        }
                        catch (Exception replaceEx)
                        {
                            if (!(replaceEx is IOException) && !(replaceEx is UnauthorizedAccessException))
                            {
                                throw;
                            }
                            if (isExe)
                            {
                                // Windows 允许对运行中/杀软扫描中的 PE 可执行映像重命名为 .old，再将新版 exe 原子移入；二阶段失败尽力回滚原 PE
                                string staleOld = destPath + ".old." + pid + "." + seq + "." + attempt;
                                bool movedToOld = false;
                                try
                                {
                                    uint preMoveTag;
                                    if (IsReparsePoint(destPath, out preMoveTag))
                                    {
                                        throw new InvalidOperationException(InstallerI18n.TrFormat(
                                            "检测到目标文件为符号链接或重解析点 [{0}]，已拒绝覆盖: {1}",
                                            "Target file is a symbolic link or reparse point [{0}]; overwrite refused: {1}",
                                            CdpHelper.DescribeReparseTag(preMoveTag),
                                            destPath
                                        ));
                                    }
                                    CdpHelper.ClearReadOnlyAndHiddenAttributes(destPath);
                                    File.Move(destPath, staleOld);
                                    movedToOld = true;
                                    File.Move(tmpPath, destPath);
                                    try { File.Delete(staleOld); } catch { }
                                    return;
                                }
                                catch (Exception moveEx)
                                {
                                    if (movedToOld && File.Exists(staleOld) && !File.Exists(destPath))
                                    {
                                        try { File.Move(staleOld, destPath); } catch { }
                                    }
                                    if (moveEx is InvalidOperationException) throw;
                                    throw replaceEx;
                                }
                            }
                            else
                            {
                                // 非可执行文件（如 main.mjs/cdp.js）若正被宿主 Sidecar 共享只读打开，回退写入前复检重解析点再使用 FileShare.ReadWrite 覆盖内容
                                uint fallbackTag;
                                if (IsReparsePoint(destPath, out fallbackTag))
                                {
                                    throw new InvalidOperationException(InstallerI18n.TrFormat(
                                        "检测到目标文件为符号链接或重解析点 [{0}]，已拒绝覆盖: {1}",
                                        "Target file is a symbolic link or reparse point [{0}]; overwrite refused: {1}",
                                        CdpHelper.DescribeReparseTag(fallbackTag),
                                        destPath
                                    ));
                                }
                                CdpHelper.ClearReadOnlyAndHiddenAttributes(destPath);
                                using (FileStream outStream = new FileStream(destPath, FileMode.Create, FileAccess.Write, FileShare.ReadWrite))
                                {
                                    outStream.Write(payloadBytes, 0, payloadBytes.Length);
                                }
                                try { if (File.Exists(tmpPath)) File.Delete(tmpPath); } catch { }
                                return;
                            }
                        }
                    }
                    catch (IOException ioEx)
                    {
                        lastErr = ioEx;
                        try { if (File.Exists(tmpPath)) File.Delete(tmpPath); } catch { }
                        if (attempt < backoffs.Length) Thread.Sleep(backoffs[attempt]);
                    }
                    catch (UnauthorizedAccessException uaEx)
                    {
                        lastErr = uaEx;
                        try { if (File.Exists(tmpPath)) File.Delete(tmpPath); } catch { }
                        if (attempt < backoffs.Length) Thread.Sleep(backoffs[attempt]);
                    }
                }
            }
            finally
            {
                try { if (File.Exists(tmpPath)) File.Delete(tmpPath); } catch { }
            }

            if (lastErr != null)
            {
                throw lastErr;
            }
        }

        private static void CopyFileWithRetry(string srcPath, string destPath, bool overwrite)
        {
            if (string.IsNullOrEmpty(srcPath) || string.IsNullOrEmpty(destPath)) return;
            uint srcTag;
            if (IsReparsePoint(srcPath, out srcTag))
            {
                throw new InvalidOperationException(InstallerI18n.TrFormat(
                    "检测到源文件为符号链接或重解析点 [{0}]，已拒绝复制: {1}",
                    "Source file is a symbolic link or reparse point [{0}]; copy refused: {1}",
                    CdpHelper.DescribeReparseTag(srcTag),
                    srcPath
                ));
            }
            uint dstTag;
            if (IsReparsePoint(destPath, out dstTag))
            {
                throw new InvalidOperationException(InstallerI18n.TrFormat(
                    "检测到目标文件为符号链接或重解析点 [{0}]，已拒绝覆盖: {1}",
                    "Target file is a symbolic link or reparse point [{0}]; overwrite refused: {1}",
                    CdpHelper.DescribeReparseTag(dstTag),
                    destPath
                ));
            }
            if (!overwrite && File.Exists(destPath)) return;
            int pid = Process.GetCurrentProcess().Id;
            int seq = Interlocked.Increment(ref _fileWriteSeq);
            bool isExe = IsExecutableLikeFile(destPath);
            int[] backoffs = new int[] { 60, 120, 220, 350 };
            Exception lastErr = null;
            for (int attempt = 0; attempt <= backoffs.Length; attempt++)
            {
                try
                {
                    uint curDstTag;
                    if (IsReparsePoint(destPath, out curDstTag))
                    {
                        throw new InvalidOperationException(InstallerI18n.TrFormat(
                            "检测到目标文件为符号链接或重解析点 [{0}]，已拒绝覆盖: {1}",
                            "Target file is a symbolic link or reparse point [{0}]; overwrite refused: {1}",
                            CdpHelper.DescribeReparseTag(curDstTag),
                            destPath
                        ));
                    }
                    if (File.Exists(destPath))
                    {
                        CdpHelper.ClearReadOnlyAndHiddenAttributes(destPath);
                    }
                    File.Copy(srcPath, destPath, overwrite);
                    return;
                }
                catch (Exception copyEx)
                {
                    if (!(copyEx is IOException) && !(copyEx is UnauthorizedAccessException))
                    {
                        throw;
                    }
                    lastErr = copyEx;
                    if (isExe && overwrite && File.Exists(destPath))
                    {
                        uint preMoveTag;
                        if (IsReparsePoint(destPath, out preMoveTag))
                        {
                            throw new InvalidOperationException(InstallerI18n.TrFormat(
                                "检测到目标文件为符号链接或重解析点 [{0}]，已拒绝覆盖: {1}",
                                "Target file is a symbolic link or reparse point [{0}]; overwrite refused: {1}",
                                CdpHelper.DescribeReparseTag(preMoveTag),
                                destPath
                            ));
                        }
                        string staleOld = destPath + ".old." + pid + "." + seq + "." + attempt;
                        bool movedToOld = false;
                        try
                        {
                            CdpHelper.ClearReadOnlyAndHiddenAttributes(destPath);
                            File.Move(destPath, staleOld);
                            movedToOld = true;
                            File.Copy(srcPath, destPath, true);
                            try { File.Delete(staleOld); } catch { }
                            return;
                        }
                        catch (Exception moveEx)
                        {
                            DiagnosticLog.SwallowExpected("setup.copy-retry-move", moveEx);
                            if (movedToOld && File.Exists(staleOld) && !File.Exists(destPath))
                            {
                                try { File.Move(staleOld, destPath); } catch { }
                            }
                        }
                    }
                    if (attempt < backoffs.Length) Thread.Sleep(backoffs[attempt]);
                }
            }
            if (lastErr != null) throw lastErr;
        }
    }
}
