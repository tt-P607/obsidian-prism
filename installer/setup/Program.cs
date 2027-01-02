using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

namespace AgyClaudeStyle.Installer
{
    internal class InstallerOptions
    {
        public bool Uninstall;
        public bool Silent;
        public bool Popup;
        public bool StatusOnly;
        public bool ShowHelp;
        public bool NoAutostart;
        public bool NoKillLegacy;
        public bool NoNativeDaemon;
        public bool NoRelaunchPrompt;
        public bool PurgeData;
        public string InstallDir;
        public string PluginDir;
        public int? CdpPort;
        public string OutFile;
        public string Lang;
    }

    internal class AntigravityDetectResult
    {
        public string ExePath;
        public string Version;
        public bool IsRunning;
    }

    internal class InstallerStepException : Exception
    {
        public readonly string StepCode;
        public readonly string StepLabel;
        public readonly string TargetPath;
        public readonly string Hint;

        public InstallerStepException(string stepCode, string stepLabel, string targetPath, string hint, string message, Exception inner)
            : base(message, inner)
        {
            StepCode = stepCode ?? "unknown";
            StepLabel = stepLabel ?? InstallerI18n.Tr("安装操作", "Installation");
            TargetPath = targetPath ?? "";
            Hint = hint ?? "";
        }
    }

    internal class OperationResult
    {
        public bool Ok;
        public string Mode;
        public string Headline;
        public string Detail;
        public string InstallDir;
        public string PluginDir;
        public bool NativePluginDeployed;
        public bool NativeDaemonStarted;
        public string AntigravityExe;
        public string AntigravityVersion;
        public int? CdpPort;
        public List<string> InjectedPages = new List<string>();
        public bool PreservedExistingConfig;
        public bool SelfDeleteScheduled;
        public int PatchedShortcuts;
        public int SkippedShortcuts;
        public int RestoredShortcuts;
        public bool BareHostDetected;
        public string ConfigSummary;
        public List<string> Warnings = new List<string>();
    }

    internal static partial class InstallerCore
    {
        private const string UninstallRegSubKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\ObsidianPrism";
        private const string StartupLnkName = "Obsidian-Prism.lnk";
        private const string WatcherExeName = "obsidian-prism-watcher.exe";
        private const string SelfInstalledExeName = "obsidian-prism-installer.exe";

        public static string BuildHelpText()
        {
            return InstallerI18n.Tr(
                "Obsidian Prism · 黑曜棱镜 Windows 安装与配置工具\r\n" +
                "用法: obsidian-prism-installer.exe [选项]\r\n\r\n" +
                "选项:\r\n" +
                "  --silent, -s, /S      静默模式运行（无交互界面）\r\n" +
                "  --uninstall           卸载 Obsidian Prism 并恢复原生界面\r\n" +
                "  --purge-data          卸载时同时清理配置、思考翻译设置与遥测缓存\r\n" +
                "  --status              输出当前安装与运行状态 JSON\r\n" +
                "  --popup               静默模式下执行完成后弹窗提示结果\r\n" +
                "  --no-autostart        安装时跳过卸载注册表项（已不再创建开机自启快捷方式）\r\n" +
                "  --no-kill-legacy      安装时不终止旧版 Node 守护进程\r\n" +
                "  --no-native-daemon    不自动拉起本地守护服务\r\n" +
                "  --no-relaunch-prompt  不弹出 Antigravity 带参重开提示\r\n" +
                "  --install-dir <目录>  自定义后台辅助工具安装目录\r\n" +
                "  --plugin-dir <目录>   自定义本地插件目录\r\n" +
                "  --cdp-port <端口>     指定 Antigravity CDP 调试端口\r\n" +
                "  --lang <zh|en>        指定界面与日志语言（覆盖 AG_PRISM_LANG 与系统语言）\r\n" +
                "  --out <文件>          将执行结果写入指定文件\r\n" +
                "  --help, -h, /?        显示此帮助信息",
                "Obsidian Prism Installer for Windows\r\n" +
                "Usage: obsidian-prism-installer.exe [options]\r\n\r\n" +
                "Options:\r\n" +
                "  --silent, -s, /S      Run silently without the GUI window\r\n" +
                "  --uninstall           Uninstall Obsidian Prism and restore the native UI\r\n" +
                "  --purge-data          Also purge saved configs, thought settings & telemetry cache on uninstall\r\n" +
                "  --status              Print current installation and runtime status as JSON\r\n" +
                "  --popup               Show a result dialog after silent execution\r\n" +
                "  --no-autostart        Skip Uninstall registry registration (startup shortcut is no longer created)\r\n" +
                "  --no-kill-legacy      Do not stop legacy Node watcher processes during install\r\n" +
                "  --no-native-daemon    Do not auto-start the local background daemon\r\n" +
                "  --no-relaunch-prompt  Disable the Antigravity CDP relaunch prompt\r\n" +
                "  --install-dir <dir>   Custom directory for on-demand helper files\r\n" +
                "  --plugin-dir <dir>    Custom directory for the local plugin\r\n" +
                "  --cdp-port <port>     Override the Antigravity CDP debug port\r\n" +
                "  --lang <zh|en>        Set UI/log language (overrides AG_PRISM_LANG and OS locale)\r\n" +
                "  --out <file>          Write result output to the specified file\r\n" +
                "  --help, -h, /?        Show this help message"
            );
        }

        public static string BuildFailureHint(Exception ex, string stepCode)
        {
            Exception root = ex is InstallerStepException && ex.InnerException != null ? ex.InnerException : ex;
            string msg = root != null ? (root.Message ?? "") : "";
            if (root is InvalidOperationException &&
                (msg.IndexOf("符号链接", StringComparison.Ordinal) >= 0 ||
                 msg.IndexOf("重解析点", StringComparison.Ordinal) >= 0 ||
                 msg.IndexOf("symbolic link", StringComparison.OrdinalIgnoreCase) >= 0 ||
                 msg.IndexOf("symlink", StringComparison.OrdinalIgnoreCase) >= 0 ||
                 msg.IndexOf("reparse point", StringComparison.OrdinalIgnoreCase) >= 0 ||
                 msg.IndexOf("junction", StringComparison.OrdinalIgnoreCase) >= 0))
            {
                return InstallerI18n.Tr(
                    "目标路径包含符号链接或目录联接，请检查并移除手动创建的软链接目录，或使用 --install-dir / --plugin-dir 指定普通本地目录。",
                    "Target path contains a symbolic link or directory junction. Remove the symlink/junction or specify a standard local folder via --install-dir / --plugin-dir."
                );
            }
            if (root is IOException || msg.IndexOf("being used by another process", StringComparison.OrdinalIgnoreCase) >= 0 || msg.IndexOf("正由另一进程使用", StringComparison.Ordinal) >= 0)
            {
                return InstallerI18n.Tr(
                    "目标文件正被旧版守护进程、Antigravity 或杀毒软件占用，请先完全关闭 Antigravity 客户端后重试安装。",
                    "Target file is in use by a legacy watcher, Antigravity, or antivirus software. Close Antigravity completely and try again."
                );
            }
            if (root is UnauthorizedAccessException || msg.IndexOf("拒绝访问", StringComparison.Ordinal) >= 0 || msg.IndexOf("denied", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return InstallerI18n.Tr(
                    "文件权限不足或被 Windows Defender / 杀毒软件拦截，请检查目录权限或将安装目录加入安全软件白名单后重试。",
                    "Insufficient permissions or blocked by Windows Defender / antivirus. Check folder permissions or add the install folder to exclusions and retry."
                );
            }
            if (string.Equals(stepCode, "start-watcher", StringComparison.Ordinal))
            {
                return InstallerI18n.Tr(
                    "后台守护程序 obsidian-prism-watcher.exe 启动被拦截，请检查杀毒软件隔离区或将 %LOCALAPPDATA%\\obsidian-prism 加入白名单。",
                    "Background watcher obsidian-prism-watcher.exe was blocked from starting. Check antivirus quarantine or add %LOCALAPPDATA%\\obsidian-prism to exclusions."
                );
            }
            return InstallerI18n.Tr(
                "请截图当前日志反馈，并尝试完全关闭 Antigravity 后重新运行安装器。",
                "Please share a screenshot of this log and retry after closing Antigravity completely."
            );
        }

        public static string FormatFailureLogBlock(Exception ex)
        {
            InstallerStepException stepEx = ex as InstallerStepException;
            Exception root = (stepEx != null && stepEx.InnerException != null) ? stepEx.InnerException : ex;
            string stepLabel = stepEx != null ? (stepEx.StepLabel + " [" + stepEx.StepCode + "]") : InstallerI18n.Tr("安装执行", "Installation");
            string targetPath = stepEx != null ? stepEx.TargetPath : "";
            string hint = stepEx != null && !string.IsNullOrEmpty(stepEx.Hint)
                ? stepEx.Hint
                : BuildFailureHint(ex, stepEx != null ? stepEx.StepCode : "");
            string exType = root != null ? root.GetType().FullName : "UnknownException";
            string rawMsg = root != null ? root.Message : (ex != null ? ex.Message : InstallerI18n.Tr("未知错误", "Unknown error"));

            StringBuilder sb = new StringBuilder();
            sb.Append(InstallerI18n.Tr("失败步骤: ", "Failed step: ")).Append(stepLabel);
            sb.Append(InstallerI18n.Tr("\r\n异常类型: ", "\r\nException type: ")).Append(exType);
            if (!string.IsNullOrEmpty(targetPath))
            {
                sb.Append(InstallerI18n.Tr("\r\n关键路径: ", "\r\nTarget path: ")).Append(targetPath);
            }
            sb.Append(InstallerI18n.Tr("\r\n错误详情: ", "\r\nError detail: ")).Append(rawMsg);
            if (!string.IsNullOrEmpty(hint))
            {
                sb.Append(InstallerI18n.Tr("\r\n排查建议: ", "\r\nSuggested fix: ")).Append(hint);
            }
            return sb.ToString();
        }
    }

    internal static class Program
    {
        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [STAThread]
        private static int Main(string[] args)
        {
            try { SetProcessDPIAware(); } catch { }

            InstallerOptions opts = ParseArgs(args);
            if (!string.IsNullOrEmpty(opts.Lang))
            {
                InstallerI18n.SetPreferredLang(opts.Lang);
            }

            if (opts.ShowHelp)
            {
                string helpText = InstallerCore.BuildHelpText();
                if (!string.IsNullOrEmpty(opts.OutFile))
                {
                    File.WriteAllText(opts.OutFile, helpText, new UTF8Encoding(false));
                }
                else
                {
                    try { Console.WriteLine(helpText); } catch { }
                }
                if (opts.Popup)
                {
                    MessageBox.Show(
                        helpText,
                        InstallerI18n.Tr("Obsidian Prism 安装器帮助", "Obsidian Prism Installer Help"),
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Information
                    );
                }
                return 0;
            }

            if (opts.StatusOnly)
            {
                string dir = InstallerCore.NormalizeDirPath(string.IsNullOrEmpty(opts.InstallDir) ? InstallerCore.GetDefaultInstallDir() : opts.InstallDir);
                string pluginDir = InstallerCore.ResolveNativePluginDir(opts, dir);
                AntigravityDetectResult ag = InstallerCore.DetectAntigravityDesktop();
                int? port = CdpHelper.ReadPort(opts.CdpPort);
                Dictionary<string, object> st = new Dictionary<string, object>(StringComparer.Ordinal);
                st["installed"] = Directory.Exists(dir) && File.Exists(Path.Combine(dir, "obsidian-prism-watcher.exe"));
                st["installDir"] = dir;
                st["pluginDir"] = pluginDir;
                st["nativePluginInstalled"] = !string.IsNullOrEmpty(pluginDir) && File.Exists(Path.Combine(pluginDir, "plugin.json"));
                st["nativeDaemonAlive"] = !string.IsNullOrEmpty(pluginDir) && CdpHelper.IsNativeDaemonAlive(pluginDir);
                st["startupShortcut"] = File.Exists(InstallerCore.GetStartupShortcutPath());
                st["watcherResident"] = InstallerCore.IsWatcherRunningInDir(dir);
                st["watcherMode"] = "on-demand";
                st["antigravityExe"] = ag.ExePath;
                st["antigravityVersion"] = ag.Version;
                st["antigravityRunning"] = ag.IsRunning;
                st["cdpPort"] = port.HasValue ? (object)port.Value : null;
                st["uiLang"] = InstallerI18n.EffectiveLang;
                string json = MiniJson.Stringify(st, true);
                if (!string.IsNullOrEmpty(opts.OutFile)) File.WriteAllText(opts.OutFile, json, new UTF8Encoding(false));
                else Console.WriteLine(json);
                return 0;
            }

            if (opts.Silent)
            {
                try
                {
                    OperationResult res = opts.Uninstall
                        ? InstallerCore.RunUninstall(opts, null)
                        : InstallerCore.RunInstall(opts, null);
                    WriteOutFile(opts.OutFile, res);
                    if (opts.Popup)
                    {
                        MessageBox.Show(res.Detail, res.Headline, MessageBoxButtons.OK, MessageBoxIcon.Information);
                    }
                    if (res.SelfDeleteScheduled)
                    {
                        InstallerCore.ScheduleSelfDeleteIfNeeded(res.InstallDir);
                    }
                    return res.Ok ? 0 : 1;
                }
                catch (Exception ex)
                {
                    InstallerStepException stepEx = ex as InstallerStepException;
                    Exception rootEx = (stepEx != null && stepEx.InnerException != null) ? stepEx.InnerException : ex;
                    string diagText = InstallerCore.FormatFailureLogBlock(ex);
                    if (!string.IsNullOrEmpty(opts.OutFile))
                    {
                        Dictionary<string, object> err = new Dictionary<string, object>(StringComparer.Ordinal);
                        err["ok"] = false;
                        err["error"] = rootEx.Message;
                        err["errorType"] = rootEx.GetType().FullName;
                        err["failedStep"] = stepEx != null ? stepEx.StepCode : "unknown";
                        err["failedStepLabel"] = stepEx != null ? stepEx.StepLabel : InstallerI18n.Tr("安装操作", "Installation");
                        err["failedPath"] = stepEx != null ? stepEx.TargetPath : "";
                        err["hint"] = stepEx != null && !string.IsNullOrEmpty(stepEx.Hint)
                            ? stepEx.Hint
                            : InstallerCore.BuildFailureHint(ex, stepEx != null ? stepEx.StepCode : "");
                        File.WriteAllText(opts.OutFile, MiniJson.Stringify(err, true), new UTF8Encoding(false));
                    }
                    else
                    {
                        try { Console.Error.WriteLine(diagText); } catch { }
                    }
                    if (opts.Popup)
                    {
                        MessageBox.Show(
                            diagText,
                            InstallerI18n.Tr("Obsidian Prism 操作失败", "Obsidian Prism Operation Failed"),
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Error
                        );
                    }
                    return 1;
                }
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new InstallerForm(opts));
            return 0;
        }

        private static InstallerOptions ParseArgs(string[] args)
        {
            InstallerOptions opts = new InstallerOptions();
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                string parsedLang;
                if (a == "--uninstall") opts.Uninstall = true;
                else if (a == "--silent" || a == "/S" || a == "-s") opts.Silent = true;
                else if (a == "--popup") opts.Popup = true;
                else if (a == "--status") opts.StatusOnly = true;
                else if (a == "--help" || a == "-h" || a == "/?") opts.ShowHelp = true;
                else if (InstallerI18n.TryParseLangArg(args, ref i, out parsedLang)) opts.Lang = parsedLang;
                else if (a == "--no-autostart") opts.NoAutostart = true;
                else if (a == "--no-kill-legacy") opts.NoKillLegacy = true;
                else if (a == "--no-native-daemon") opts.NoNativeDaemon = true;
                else if (a == "--no-relaunch-prompt") opts.NoRelaunchPrompt = true;
                else if (a == "--purge-data") opts.PurgeData = true;
                else if (a == "--install-dir" && i + 1 < args.Length) opts.InstallDir = args[++i];
                else if (a == "--plugin-dir" && i + 1 < args.Length) opts.PluginDir = args[++i];
                else if (a == "--cdp-port" && i + 1 < args.Length)
                {
                    int p;
                    if (int.TryParse(args[++i], out p) && p > 0) opts.CdpPort = p;
                }
                else if (a == "--out" && i + 1 < args.Length) opts.OutFile = args[++i];
            }
            return opts;
        }

        private static void WriteOutFile(string outFile, OperationResult res)
        {
            if (string.IsNullOrEmpty(outFile)) return;
            Dictionary<string, object> d = new Dictionary<string, object>(StringComparer.Ordinal);
            d["ok"] = res.Ok;
            d["mode"] = res.Mode;
            d["headline"] = res.Headline;
            d["detail"] = res.Detail;
            d["installDir"] = res.InstallDir;
            d["pluginDir"] = res.PluginDir;
            d["nativePluginDeployed"] = res.NativePluginDeployed;
            d["nativeDaemonStarted"] = res.NativeDaemonStarted;
            d["antigravityExe"] = res.AntigravityExe;
            d["antigravityVersion"] = res.AntigravityVersion;
            d["cdpPort"] = res.CdpPort.HasValue ? (object)res.CdpPort.Value : null;
            d["injectedPages"] = res.InjectedPages;
            d["preservedExistingConfig"] = res.PreservedExistingConfig;
            d["selfDeleteScheduled"] = res.SelfDeleteScheduled;
            d["patchedShortcuts"] = res.PatchedShortcuts;
            d["skippedShortcuts"] = res.SkippedShortcuts;
            d["restoredShortcuts"] = res.RestoredShortcuts;
            d["bareHostDetected"] = res.BareHostDetected;
            d["warnings"] = res.Warnings;
            File.WriteAllText(outFile, MiniJson.Stringify(d, true), new UTF8Encoding(false));
        }
    }
}
