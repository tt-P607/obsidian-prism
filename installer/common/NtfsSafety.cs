using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace AgyClaudeStyle
{
    public static partial class CdpHelper
    {
        private const uint IO_REPARSE_TAG_MOUNT_POINT = 0xA0000003u;
        private const uint IO_REPARSE_TAG_SYMLINK = 0xA000000Cu;
        private const uint IO_REPARSE_TAG_LX_SYMLINK = 0xA000001Du;
        private const uint IO_REPARSE_TAG_WOF = 0x80000017u;
        private const uint IO_REPARSE_TAG_DEDUP = 0x80000013u;
        private const uint IO_REPARSE_TAG_ONEDRIVE = 0x80000021u;
        private const uint IO_REPARSE_TAG_CLOUD_BASE = 0x9000001Au;
        private const uint IO_REPARSE_TAG_CLOUD_MASK = 0xFFFF0FFFu;
        private const int ERROR_FILE_NOT_FOUND = 2;
        private const int ERROR_PATH_NOT_FOUND = 3;
        private const uint FILE_FLAG_BACKUP_SEMANTICS = 0x02000000u;
        private const uint FILE_SHARE_ALL = 0x00000007u;
        private const uint OPEN_EXISTING = 3u;
        private const uint VOLUME_NAME_DOS = 0x0u;
        private const uint MOVEFILE_REPLACE_EXISTING = 0x00000001u;
        private static readonly IntPtr INVALID_HANDLE_VALUE = new IntPtr(-1);
        private static int _atomicWriteSeq = 0;

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct WIN32_FIND_DATAW
        {
            public uint dwFileAttributes;
            public System.Runtime.InteropServices.ComTypes.FILETIME ftCreationTime;
            public System.Runtime.InteropServices.ComTypes.FILETIME ftLastAccessTime;
            public System.Runtime.InteropServices.ComTypes.FILETIME ftLastWriteTime;
            public uint nFileSizeHigh;
            public uint nFileSizeLow;
            public uint dwReserved0;
            public uint dwReserved1;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
            public string cFileName;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 14)]
            public string cAlternateFileName;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr FindFirstFileW(string lpFileName, out WIN32_FIND_DATAW lpFindFileData);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool FindClose(IntPtr hFindFile);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr hObject);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr CreateFileW(
            string lpFileName,
            uint dwDesiredAccess,
            uint dwShareMode,
            IntPtr lpSecurityAttributes,
            uint dwCreationDisposition,
            uint dwFlagsAndAttributes,
            IntPtr hTemplateFile
        );

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern uint GetFinalPathNameByHandleW(
            IntPtr hFile,
            StringBuilder lpszFilePath,
            uint cchFilePath,
            uint dwFlags
        );

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool MoveFileExW(string lpExistingFileName, string lpNewFileName, uint dwFlags);

        public static void AtomicReplaceFile(string sourceTempPath, string destPath)
        {
            if (string.IsNullOrEmpty(sourceTempPath) || string.IsNullOrEmpty(destPath))
            {
                throw new ArgumentException("Source or destination path is empty");
            }
            if (!MoveFileExW(sourceTempPath, destPath, MOVEFILE_REPLACE_EXISTING))
            {
                int err = Marshal.GetLastWin32Error();
                if (err == ERROR_ACCESS_DENIED)
                {
                    throw new UnauthorizedAccessException("Access denied replacing file (Win32 error 5): " + destPath);
                }
                throw new IOException(
                    "Failed to atomically replace file (Win32 error " + err + "): " + destPath,
                    Marshal.GetHRForLastWin32Error()
                );
            }
        }

        public static bool TryResolveTrustedGeminiJunctionTarget(string path, out string realTarget)
        {
            realTarget = null;
            if (string.IsNullOrEmpty(path)) return false;
            try
            {
                string userHome = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
                if (string.IsNullOrEmpty(userHome)) userHome = Environment.GetEnvironmentVariable("USERPROFILE");
                if (string.IsNullOrEmpty(userHome)) return false;
                string norm = NormalizeChainPath(path);
                string geminiRoot = NormalizeChainPath(Path.Combine(userHome, ".gemini"));
                string[] trustedDirs = new string[]
                {
                    geminiRoot,
                    NormalizeChainPath(Path.Combine(geminiRoot, "config")),
                    NormalizeChainPath(Path.Combine(geminiRoot, "config", "plugins")),
                    NormalizeChainPath(Path.Combine(geminiRoot, "antigravity")),
                    NormalizeChainPath(Path.Combine(geminiRoot, "antigravity", "conversations_archive")),
                    NormalizeChainPath(Path.Combine(geminiRoot, "antigravity-cli")),
                };
                bool isTrustedSlot = false;
                for (int i = 0; i < trustedDirs.Length; i++)
                {
                    if (string.Equals(norm, trustedDirs[i], StringComparison.OrdinalIgnoreCase))
                    {
                        isTrustedSlot = true;
                        break;
                    }
                }
                if (!isTrustedSlot) return false;

                uint tag;
                if (!TryGetReparseTag(norm, out tag) || tag != IO_REPARSE_TAG_MOUNT_POINT) return false;

                IntPtr handle = CreateFileW(norm, 0u, FILE_SHARE_ALL, IntPtr.Zero, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, IntPtr.Zero);
                if (handle == INVALID_HANDLE_VALUE || handle == IntPtr.Zero) return false;
                string resolved;
                try
                {
                    StringBuilder sb = new StringBuilder(1024);
                    uint len = GetFinalPathNameByHandleW(handle, sb, (uint)sb.Capacity, VOLUME_NAME_DOS);
                    if (len == 0u) return false;
                    if (len >= (uint)sb.Capacity)
                    {
                        sb = new StringBuilder((int)len + 2);
                        len = GetFinalPathNameByHandleW(handle, sb, (uint)sb.Capacity, VOLUME_NAME_DOS);
                        if (len == 0u || len >= (uint)sb.Capacity) return false;
                    }
                    resolved = sb.ToString();
                }
                finally
                {
                    CloseHandle(handle);
                }

                if (string.IsNullOrEmpty(resolved)) return false;
                if (resolved.StartsWith(@"\\?\UNC\", StringComparison.OrdinalIgnoreCase)) return false;
                if (resolved.StartsWith(@"\\?\", StringComparison.Ordinal) &&
                    resolved.Length >= 7 &&
                    char.IsLetter(resolved[4]) &&
                    resolved[5] == ':' &&
                    resolved[6] == '\\')
                {
                    resolved = resolved.Substring(4);
                }
                if (resolved.StartsWith(@"\\", StringComparison.Ordinal)) return false;
                if (resolved.Length < 4 || !char.IsLetter(resolved[0]) || resolved[1] != ':' || resolved[2] != '\\') return false;
                string targetNorm = NormalizeChainPath(resolved);
                string targetRoot = Path.GetPathRoot(targetNorm);
                if (string.IsNullOrEmpty(targetRoot) ||
                    string.Equals(targetNorm.TrimEnd('\\', '/'), targetRoot.TrimEnd('\\', '/'), StringComparison.OrdinalIgnoreCase))
                {
                    return false;
                }
                if (System.Text.RegularExpressions.Regex.IsMatch(
                        targetNorm,
                        @"^[a-z]:\\(?:windows|programdata|system volume information|\$recycle\.bin)(?:\\|$)",
                        System.Text.RegularExpressions.RegexOptions.IgnoreCase))
                {
                    return false;
                }
                if (!Directory.Exists(targetNorm)) return false;
                if (IsUnsafeReparsePoint(targetNorm)) return false;
                realTarget = targetNorm;
                return true;
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("ntfs.resolve-gemini-junction", ex);
                realTarget = null;
                return false;
            }
        }

        public static bool IsTrustedGeminiRootJunction(string path)
        {
            string realTarget;
            return TryResolveTrustedGeminiJunctionTarget(path, out realTarget);
        }

        // 放行 WOF/OneDrive/Dedup 非重定向标签，其余 Fail-Closed
        public static bool IsSafeNonRedirectReparseTag(uint tag)
        {
            if (tag == IO_REPARSE_TAG_WOF ||
                tag == IO_REPARSE_TAG_DEDUP ||
                tag == IO_REPARSE_TAG_ONEDRIVE)
            {
                return true;
            }
            if ((tag & IO_REPARSE_TAG_CLOUD_MASK) == IO_REPARSE_TAG_CLOUD_BASE)
            {
                return true;
            }
            return false;
        }

        public static string DescribeReparseTag(uint tag)
        {
            if (tag == IO_REPARSE_TAG_SYMLINK) return "Symlink (0xA000000C)";
            if (tag == IO_REPARSE_TAG_MOUNT_POINT) return "Junction/MountPoint (0xA0000003)";
            if (tag == IO_REPARSE_TAG_LX_SYMLINK) return "WSL Symlink (0xA000001D)";
            if (tag == IO_REPARSE_TAG_WOF) return "WOF CompactOS (0x80000017)";
            if (tag == IO_REPARSE_TAG_DEDUP) return "NTFS Dedup (0x80000013)";
            if (tag == IO_REPARSE_TAG_ONEDRIVE || (tag & IO_REPARSE_TAG_CLOUD_MASK) == IO_REPARSE_TAG_CLOUD_BASE)
            {
                return string.Format("Cloud/OneDrive (0x{0:X8})", tag);
            }
            if (tag == 0u) return "Unknown ReparsePoint";
            return string.Format("ReparsePoint (0x{0:X8})", tag);
        }

        private static bool TryBuildFindFirstQuery(string path, out string query, out bool isDriveRoot)
        {
            query = null;
            isDriveRoot = false;
            if (string.IsNullOrEmpty(path)) return false;

            bool hasExtendedPrefix = path.StartsWith(@"\\?\", StringComparison.Ordinal);
            string wildcardCheckSlice = hasExtendedPrefix ? path.Substring(4) : path;
            if (wildcardCheckSlice.IndexOf('*') >= 0 || wildcardCheckSlice.IndexOf('?') >= 0)
            {
                return false;
            }

            string normalized = hasExtendedPrefix ? path : path.Replace('/', '\\');
            if (!hasExtendedPrefix &&
                (normalized.EndsWith(@"\.", StringComparison.Ordinal) ||
                 normalized.EndsWith(@"\..", StringComparison.Ordinal) ||
                 normalized == "." ||
                 normalized == ".."))
            {
                normalized = Path.GetFullPath(normalized);
            }

            string trimmed = normalized.TrimEnd('\\');
            if (string.IsNullOrEmpty(trimmed))
            {
                return false;
            }

            if (hasExtendedPrefix)
            {
                if (trimmed.Length == 6 && char.IsLetter(trimmed[4]) && trimmed[5] == ':')
                {
                    isDriveRoot = true;
                    return true;
                }
                query = trimmed;
                return true;
            }

            if (trimmed.Length == 2 && char.IsLetter(trimmed[0]) && trimmed[1] == ':')
            {
                isDriveRoot = true;
                return true;
            }

            if (trimmed.Length >= 248)
            {
                string abs = trimmed;
                bool isUnc = abs.StartsWith(@"\\", StringComparison.Ordinal) && !abs.StartsWith(@"\\.\", StringComparison.Ordinal);
                bool isDriveAbs = abs.Length >= 3 && char.IsLetter(abs[0]) && abs[1] == ':' && abs[2] == '\\';
                if (!isUnc && !isDriveAbs)
                {
                    abs = Path.GetFullPath(abs).TrimEnd('\\');
                    isUnc = abs.StartsWith(@"\\", StringComparison.Ordinal) && !abs.StartsWith(@"\\.\", StringComparison.Ordinal);
                }
                if (abs.Length == 2 && char.IsLetter(abs[0]) && abs[1] == ':')
                {
                    isDriveRoot = true;
                    return true;
                }
                query = isUnc ? (@"\\?\UNC\" + abs.Substring(2)) : (@"\\?\" + abs);
                return true;
            }

            query = trimmed;
            return true;
        }

        public static bool TryGetReparseTag(string path, out uint reparseTag)
        {
            reparseTag = 0u;
            if (string.IsNullOrEmpty(path)) return false;
            try
            {
                string query;
                bool isDriveRoot;
                if (!TryBuildFindFirstQuery(path, out query, out isDriveRoot) || isDriveRoot)
                {
                    return false;
                }
                WIN32_FIND_DATAW data;
                IntPtr handle = FindFirstFileW(query, out data);
                if (handle == INVALID_HANDLE_VALUE)
                {
                    return false;
                }
                try
                {
                    if ((data.dwFileAttributes & (uint)FileAttributes.ReparsePoint) != 0u)
                    {
                        reparseTag = data.dwReserved0;
                        return true;
                    }
                    return false;
                }
                finally
                {
                    FindClose(handle);
                }
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("ntfs.try-get-reparse-tag", ex);
                return false;
            }
        }

        public static bool IsUnsafeReparsePoint(string path)
        {
            uint tag;
            return IsUnsafeReparsePoint(path, out tag);
        }

        // FindFirstFileW 判定不安全重解析点（非 NotFound 错误一律 Fail-Closed）
        public static bool IsUnsafeReparsePoint(string path, out uint reparseTag)
        {
            reparseTag = 0u;
            if (string.IsNullOrEmpty(path)) return false;
            try
            {
                string query;
                bool isDriveRoot;
                if (!TryBuildFindFirstQuery(path, out query, out isDriveRoot))
                {
                    return true;
                }
                if (isDriveRoot)
                {
                    return false;
                }
                WIN32_FIND_DATAW data;
                IntPtr handle = FindFirstFileW(query, out data);
                if (handle == INVALID_HANDLE_VALUE)
                {
                    int err = Marshal.GetLastWin32Error();
                    if (err == ERROR_FILE_NOT_FOUND || err == ERROR_PATH_NOT_FOUND)
                    {
                        return false;
                    }
                    return true;
                }
                try
                {
                    if ((data.dwFileAttributes & (uint)FileAttributes.ReparsePoint) == 0u)
                    {
                        return false;
                    }
                    reparseTag = data.dwReserved0;
                    return !IsSafeNonRedirectReparseTag(reparseTag);
                }
                finally
                {
                    FindClose(handle);
                }
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("ntfs.is-unsafe-reparse", ex);
                return true;
            }
        }

        public static string NormalizeChainPath(string rawPath)
        {
            if (string.IsNullOrEmpty(rawPath)) return "";
            string full = Path.GetFullPath(rawPath);
            string root = Path.GetPathRoot(full);
            if (!string.IsNullOrEmpty(root) &&
                string.Equals(full.TrimEnd('\\', '/'), root.TrimEnd('\\', '/'), StringComparison.OrdinalIgnoreCase))
            {
                return root;
            }
            return full.TrimEnd('\\', '/');
        }

        public static string ResolveInstallChainStopRoot(string dirPath)
        {
            if (string.IsNullOrEmpty(dirPath)) return dirPath;
            string norm = NormalizeChainPath(dirPath);
            string[] candidates = new string[]
            {
                Environment.GetEnvironmentVariable("LOCALAPPDATA"),
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                Environment.GetEnvironmentVariable("USERPROFILE"),
                Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            };
            for (int i = 0; i < candidates.Length; i++)
            {
                string cand = candidates[i];
                if (string.IsNullOrEmpty(cand) || string.IsNullOrEmpty(cand.Trim())) continue;
                try
                {
                    string candNorm = NormalizeChainPath(cand.Trim());
                    string candPrefix = candNorm.TrimEnd('\\', '/') + Path.DirectorySeparatorChar;
                    if (string.Equals(norm, candNorm, StringComparison.OrdinalIgnoreCase) ||
                        norm.StartsWith(candPrefix, StringComparison.OrdinalIgnoreCase))
                    {
                        return candNorm;
                    }
                }
                catch (Exception ex)
                {
                    DiagnosticLog.SwallowExpected("ntfs.resolve-stop-root", ex);
                }
            }
            try
            {
                string root = Path.GetPathRoot(norm);
                if (!string.IsNullOrEmpty(root)) return NormalizeChainPath(root);
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("ntfs.resolve-stop-root-drive", ex);
            }
            return norm;
        }

        public static void AssertNoReparsePointChain(string dirPath, string stopAtRoot)
        {
            if (string.IsNullOrEmpty(dirPath)) return;
            string cur = NormalizeChainPath(dirPath);
            string rootNorm = !string.IsNullOrEmpty(stopAtRoot) ? NormalizeChainPath(stopAtRoot) : null;
            string rootPrefix = !string.IsNullOrEmpty(rootNorm)
                ? rootNorm.TrimEnd('\\', '/') + Path.DirectorySeparatorChar
                : null;

            if (!string.IsNullOrEmpty(rootNorm) &&
                !string.Equals(cur, rootNorm, StringComparison.OrdinalIgnoreCase) &&
                !cur.StartsWith(rootPrefix, StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException(InstallerI18n.TrFormat(
                    "目标路径不在受信任的根目录边界内，已拒绝操作: {0}",
                    "Target path is outside trusted root boundary; operation refused: {0}",
                    cur
                ));
            }

            bool reachedStop = string.IsNullOrEmpty(rootNorm);
            for (int step = 0; step < 64 && !string.IsNullOrEmpty(cur); step++)
            {
                uint tag;
                if (IsUnsafeReparsePoint(cur, out tag) &&
                    !(tag == IO_REPARSE_TAG_MOUNT_POINT && IsTrustedGeminiRootJunction(cur)))
                {
                    throw new InvalidOperationException(InstallerI18n.TrFormat(
                        "检测到符号链接或重解析点目录 [{0}]，已拒绝操作: {1}",
                        "Detected symbolic link or reparse point directory [{0}]; operation refused: {1}",
                        DescribeReparseTag(tag),
                        cur
                    ));
                }
                if (!string.IsNullOrEmpty(rootNorm) &&
                    string.Equals(cur, rootNorm, StringComparison.OrdinalIgnoreCase))
                {
                    reachedStop = true;
                    break;
                }
                string parent = Path.GetDirectoryName(cur);
                if (string.IsNullOrEmpty(parent) || string.Equals(parent, cur, StringComparison.OrdinalIgnoreCase))
                {
                    break;
                }
                cur = NormalizeChainPath(parent);
            }
            if (!reachedStop)
            {
                throw new InvalidOperationException(InstallerI18n.TrFormat(
                    "目录祖先链深度超限或未抵达安全根目录，已拒绝操作: {0}",
                    "Directory ancestor chain exceeded depth or failed to reach stop root; operation refused: {0}",
                    dirPath
                ));
            }
        }

        public static bool IsUnsafeDirectoryChain(string dirPath)
        {
            string unsafePath;
            uint tag;
            return HasUnsafeReparsePointInChain(dirPath, out unsafePath, out tag);
        }

        // 检查目录祖先链不安全重解析点（异常 Fail-Closed）
        public static bool HasUnsafeReparsePointInChain(string dirPath, out string unsafePath, out uint reparseTag)
        {
            unsafePath = dirPath ?? "";
            reparseTag = 0u;
            if (string.IsNullOrEmpty(dirPath)) return false;
            try
            {
                string probeQuery;
                bool probeIsRoot;
                if (!TryBuildFindFirstQuery(dirPath, out probeQuery, out probeIsRoot))
                {
                    unsafePath = dirPath;
                    return true;
                }
                string cur = NormalizeChainPath(dirPath);
                if (string.IsNullOrEmpty(cur)) return true;

                string stopRoot = null;
                string userHome = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
                if (string.IsNullOrEmpty(userHome)) userHome = Environment.GetEnvironmentVariable("USERPROFILE");
                if (!string.IsNullOrEmpty(userHome))
                {
                    string defaultGemini = NormalizeChainPath(Path.Combine(userHome, ".gemini"));
                    string defaultGeminiPrefix = defaultGemini.TrimEnd('\\', '/') + Path.DirectorySeparatorChar;
                    if (string.Equals(cur, defaultGemini, StringComparison.OrdinalIgnoreCase) ||
                        cur.StartsWith(defaultGeminiPrefix, StringComparison.OrdinalIgnoreCase))
                    {
                        stopRoot = defaultGemini;
                    }
                }
                if (string.IsNullOrEmpty(stopRoot))
                {
                    stopRoot = ResolveInstallChainStopRoot(cur);
                }

                string walk = cur;
                bool reachedStop = false;
                for (int step = 0; step < 64 && !string.IsNullOrEmpty(walk); step++)
                {
                    uint tag;
                    if (IsUnsafeReparsePoint(walk, out tag) &&
                        !(tag == IO_REPARSE_TAG_MOUNT_POINT && IsTrustedGeminiRootJunction(walk)))
                    {
                        unsafePath = walk;
                        reparseTag = tag;
                        return true;
                    }
                    if (string.Equals(walk, stopRoot, StringComparison.OrdinalIgnoreCase))
                    {
                        reachedStop = true;
                        break;
                    }
                    string parent = Path.GetDirectoryName(walk);
                    if (string.IsNullOrEmpty(parent) || string.Equals(parent, walk, StringComparison.OrdinalIgnoreCase))
                    {
                        break;
                    }
                    walk = NormalizeChainPath(parent);
                }
                if (!reachedStop)
                {
                    unsafePath = dirPath;
                    return true;
                }
                return false;
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("ntfs.unsafe-chain", ex);
                unsafePath = dirPath;
                reparseTag = 0u;
                return true;
            }
        }

        public static void ClearReadOnlyAndHiddenAttributes(string path)
        {
            if (string.IsNullOrEmpty(path)) return;
            try
            {
                if (IsUnsafeReparsePoint(path)) return;
                if (!File.Exists(path) && !Directory.Exists(path)) return;
                FileAttributes attrs = File.GetAttributes(path);
                FileAttributes toStrip = FileAttributes.ReadOnly | FileAttributes.Hidden | FileAttributes.System;
                if ((attrs & toStrip) != 0)
                {
                    FileAttributes next = attrs & ~toStrip;
                    File.SetAttributes(path, next == 0 ? FileAttributes.Normal : next);
                }
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("ntfs.clear-attrs", ex);
            }
        }

        private static void AssertSafeJsonWriteTarget(string parentDir, string cfgPath, bool isFallback)
        {
            if (!string.IsNullOrEmpty(parentDir))
            {
                string badDir;
                uint badTag;
                if (HasUnsafeReparsePointInChain(parentDir, out badDir, out badTag))
                {
                    throw new InvalidOperationException(InstallerI18n.TrFormat(
                        isFallback ? "目标目录链路包含符号链接或重解析点 [{0}]，已拒绝回退写入: {1}" : "目标目录链路包含符号链接或重解析点 [{0}]，已拒绝写入: {1}",
                        isFallback ? "Target directory chain contains a symbolic link or reparse point [{0}]; fallback write refused: {1}" : "Target directory chain contains a symbolic link or reparse point [{0}]; write refused: {1}",
                        DescribeReparseTag(badTag),
                        badDir
                    ));
                }
            }
            if (IsUnsafeReparsePoint(cfgPath))
            {
                throw new InvalidOperationException(InstallerI18n.TrFormat(
                    isFallback ? "目标文件为符号链接或重解析点，已拒绝回退覆盖: {0}" : "目标文件为符号链接或重解析点，已拒绝覆盖: {0}",
                    isFallback ? "Target file is a symbolic link or reparse point; fallback overwrite refused: {0}" : "Target file is a symbolic link or reparse point; overwrite refused: {0}",
                    cfgPath
                ));
            }
        }

        private static void AtomicWriteJson(string cfgPath, Dictionary<string, object> next)
        {
            if (string.IsNullOrEmpty(cfgPath)) return;
            string parentDir = Path.GetDirectoryName(cfgPath);
            AssertSafeJsonWriteTarget(parentDir, cfgPath, false);
            int seq = Interlocked.Increment(ref _atomicWriteSeq);
            string tmpPath = cfgPath + ".tmp." + Process.GetCurrentProcess().Id + "." + seq;
            string content = MiniJson.Stringify(next, true) + "\n";
            byte[] utf8Bytes = new UTF8Encoding(false).GetBytes(content);
            int[] backoffs = new int[] { 50, 100, 200, 350 };
            Exception lastErr = null;
            for (int attempt = 0; attempt <= backoffs.Length; attempt++)
            {
                try
                {
                    AssertSafeJsonWriteTarget(parentDir, cfgPath, false);
                    if (IsUnsafeReparsePoint(tmpPath))
                    {
                        throw new InvalidOperationException(InstallerI18n.TrFormat(
                            "临时文件为符号链接或重解析点，已拒绝写入: {0}",
                            "Temporary file is a symbolic link or reparse point; write refused: {0}",
                            tmpPath
                        ));
                    }
                    if (File.Exists(tmpPath)) File.Delete(tmpPath);
                    using (FileStream tmpFs = new FileStream(tmpPath, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                    {
                        tmpFs.Write(utf8Bytes, 0, utf8Bytes.Length);
                    }
                    if (File.Exists(cfgPath))
                    {
                        ClearReadOnlyAndHiddenAttributes(cfgPath);
                        try
                        {
                            AtomicReplaceFile(tmpPath, cfgPath);
                        }
                        catch (Exception replaceEx)
                        {
                            if ((!(replaceEx is IOException) && !(replaceEx is UnauthorizedAccessException)) || attempt < backoffs.Length) throw;
                            AssertSafeJsonWriteTarget(parentDir, cfgPath, true);
                            ClearReadOnlyAndHiddenAttributes(cfgPath);
                            using (FileStream fs = new FileStream(cfgPath, FileMode.Create, FileAccess.Write, FileShare.ReadWrite))
                            {
                                fs.Write(utf8Bytes, 0, utf8Bytes.Length);
                            }
                            try { if (File.Exists(tmpPath)) File.Delete(tmpPath); } catch (Exception ex) { DiagnosticLog.SwallowExpected("ntfs.cleanup-tmp", ex); }
                        }
                    }
                    else
                    {
                        AssertSafeJsonWriteTarget(null, cfgPath, false);
                        File.Move(tmpPath, cfgPath);
                    }
                    return;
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
                catch
                {
                    try { if (File.Exists(tmpPath)) File.Delete(tmpPath); } catch { }
                    throw;
                }
            }
            if (lastErr != null) throw lastErr;
        }

        public static string ResolveSafePluginFile(string pluginDir, string relPath)
        {
            if (string.IsNullOrEmpty(pluginDir) || string.IsNullOrEmpty(relPath)) return null;
            try
            {
                string rootFull = Path.GetFullPath(pluginDir).TrimEnd('\\', '/');
                if (string.IsNullOrEmpty(rootFull)) return null;
                string rootPrefix = rootFull + Path.DirectorySeparatorChar;
                string normalizedRel = relPath.Replace('/', Path.DirectorySeparatorChar).TrimStart('\\', '/');
                string fullPath = Path.GetFullPath(Path.Combine(rootFull, normalizedRel));
                if (!fullPath.StartsWith(rootPrefix, StringComparison.OrdinalIgnoreCase)) return null;
                if (!File.Exists(fullPath)) return null;
                if (IsUnsafeReparsePoint(fullPath)) return null;
                string curDir = Path.GetDirectoryName(fullPath);
                while (!string.IsNullOrEmpty(curDir) &&
                       curDir.Length > rootFull.Length &&
                       curDir.StartsWith(rootPrefix, StringComparison.OrdinalIgnoreCase))
                {
                    if (IsUnsafeReparsePoint(curDir)) return null;
                    string parent = Path.GetDirectoryName(curDir);
                    if (string.Equals(parent, curDir, StringComparison.OrdinalIgnoreCase)) break;
                    curDir = parent;
                }
                return fullPath;
            }
            catch (Exception ex)
            {
                DiagnosticLog.SwallowExpected("ntfs.resolve-plugin-file", ex);
                return null;
            }
        }
    }
}
