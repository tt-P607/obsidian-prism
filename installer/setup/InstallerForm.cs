using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace AgyClaudeStyle.Installer
{
    internal class InstallerForm : Form
    {
        private readonly InstallerOptions _opts;
        private readonly Label _titleLabel;
        private readonly Label _subtitleLabel;
        private readonly Label _statusHeadline;
        private readonly Label _statusDetail;
        private readonly Label _metaLabel;
        private readonly ProgressBar _progressBar;
        private readonly TextBox _logBox;
        private readonly Button _uninstallBtn;
        private readonly Button _openDirBtn;
        private readonly Button _installBtn;
        private readonly Button _launchAgBtn;
        private readonly Button _closeBtn;

        private string _activeInstallDir;
        private string _activePluginDir;
        private string _antigravityExe;
        private bool _selfDeleteOnClose;
        private bool _busy;

        public InstallerForm(InstallerOptions opts)
        {
            _opts = opts;
            _activeInstallDir = InstallerCore.NormalizeDirPath(string.IsNullOrEmpty(opts.InstallDir) ? InstallerCore.GetDefaultInstallDir() : opts.InstallDir);
            _activePluginDir = InstallerCore.ResolveNativePluginDir(opts, _activeInstallDir);
            string uiFontFamily = InstallerI18n.IsZhUi ? "Microsoft YaHei UI" : "Segoe UI";

            SuspendLayout();

            Text = InstallerI18n.Tr("Obsidian Prism · 黑曜棱镜 安装与配置工具", "Obsidian Prism Installer");
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            Font = new Font(uiFontFamily, 9.5f, FontStyle.Regular);
            ClientSize = new Size(588, 464);
            BackColor = Color.FromArgb(244, 247, 251);
            try { Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location); } catch { }

            Panel header = new Panel();
            header.Dock = DockStyle.Top;
            header.Height = 80;
            header.BackColor = Color.FromArgb(14, 17, 25);
            header.Padding = new Padding(20, 14, 20, 12);

            _titleLabel = new Label();
            _titleLabel.UseMnemonic = false;
            _titleLabel.Text = InstallerI18n.Tr("Obsidian Prism · 黑曜棱镜安装器", "Obsidian Prism Installer");
            _titleLabel.ForeColor = Color.FromArgb(248, 250, 252);
            _titleLabel.Font = new Font(uiFontFamily, 13.5f, FontStyle.Bold);
            _titleLabel.AutoSize = true;
            _titleLabel.Location = new Point(20, 14);

            _subtitleLabel = new Label();
            _subtitleLabel.UseMnemonic = false;
            _subtitleLabel.Text = InstallerI18n.Tr(
                "Antigravity 主题外观、动效调节、上下文监控与思考翻译套件",
                "Theme, motion, context telemetry & thought translation suite for Antigravity"
            );
            _subtitleLabel.ForeColor = Color.FromArgb(96, 165, 250);
            _subtitleLabel.Font = new Font(uiFontFamily, 9f, FontStyle.Regular);
            _subtitleLabel.AutoSize = true;
            _subtitleLabel.Location = new Point(21, 46);

            header.Controls.Add(_titleLabel);
            header.Controls.Add(_subtitleLabel);
            Controls.Add(header);

            Panel card = new Panel();
            card.Location = new Point(20, 96);
            card.Size = new Size(548, 118);
            card.BackColor = Color.White;
            card.BorderStyle = BorderStyle.FixedSingle;

            _statusHeadline = new Label();
            _statusHeadline.UseMnemonic = false;
            _statusHeadline.Text = opts.Uninstall
                ? InstallerI18n.Tr("准备卸载并恢复原版界面...", "Preparing to uninstall & restore native UI...")
                : InstallerI18n.Tr("正在检测本地 Antigravity 环境...", "Detecting local Antigravity environment...");
            _statusHeadline.ForeColor = Color.FromArgb(28, 25, 23);
            _statusHeadline.Font = new Font(uiFontFamily, 11f, FontStyle.Bold);
            _statusHeadline.Location = new Point(14, 12);
            _statusHeadline.Size = new Size(520, 26);

            _statusDetail = new Label();
            _statusDetail.UseMnemonic = false;
            _statusDetail.Text = opts.Uninstall
                ? InstallerI18n.Tr(
                    "请确认是否卸载 Obsidian Prism、停止后台守护并恢复原生界面。",
                    "Confirm to uninstall Obsidian Prism, stop background watchers, and restore the native UI."
                )
                : InstallerI18n.Tr(
                    "正在只读检测 Antigravity Desktop 与安装状态，等待你确认后再开始安装...",
                    "Running read-only check on Antigravity Desktop and install state. Waiting for your confirmation..."
                );
            _statusDetail.ForeColor = Color.FromArgb(87, 83, 78);
            _statusDetail.Location = new Point(14, 42);
            _statusDetail.Size = new Size(520, 44);

            _metaLabel = new Label();
            _metaLabel.UseMnemonic = false;
            _metaLabel.Text = InstallerI18n.Tr("插件目录: ", "Plugin dir: ") + _activePluginDir;
            _metaLabel.ForeColor = Color.FromArgb(120, 113, 108);
            _metaLabel.Font = new Font(uiFontFamily, 8.2f, FontStyle.Regular);
            _metaLabel.Location = new Point(14, 90);
            _metaLabel.Size = new Size(520, 20);
            _metaLabel.AutoEllipsis = true;

            card.Controls.Add(_statusHeadline);
            card.Controls.Add(_statusDetail);
            card.Controls.Add(_metaLabel);
            Controls.Add(card);

            _progressBar = new ProgressBar();
            _progressBar.Location = new Point(20, 224);
            _progressBar.Size = new Size(548, 14);
            _progressBar.Minimum = 0;
            _progressBar.Maximum = 100;
            _progressBar.Value = 0;
            Controls.Add(_progressBar);

            _logBox = new TextBox();
            _logBox.Location = new Point(20, 248);
            _logBox.Size = new Size(548, 148);
            _logBox.Multiline = true;
            _logBox.ReadOnly = true;
            _logBox.ScrollBars = ScrollBars.Vertical;
            _logBox.BackColor = Color.FromArgb(252, 251, 249);
            _logBox.ForeColor = Color.FromArgb(41, 37, 36);
            _logBox.Font = new Font("Consolas", 8.8f, FontStyle.Regular);
            Controls.Add(_logBox);

            _uninstallBtn = new Button();
            _uninstallBtn.UseMnemonic = false;
            _uninstallBtn.Text = InstallerI18n.Tr("卸载并恢复原版", "Uninstall & Reset");
            _uninstallBtn.Location = new Point(20, 412);
            _uninstallBtn.Size = new Size(136, 34);
            _uninstallBtn.Enabled = false;
            _uninstallBtn.FlatStyle = FlatStyle.System;
            _uninstallBtn.Click += async (s, e) => await HandleUninstallClickAsync();

            _openDirBtn = new Button();
            _openDirBtn.UseMnemonic = false;
            _openDirBtn.Text = InstallerI18n.Tr("打开配置目录", "Open Config Dir");
            _openDirBtn.Location = new Point(164, 412);
            _openDirBtn.Size = new Size(122, 34);
            _openDirBtn.Enabled = false;
            _openDirBtn.FlatStyle = FlatStyle.System;
            _openDirBtn.Click += (s, e) =>
            {
                try
                {
                    string targetDir = (!string.IsNullOrEmpty(_activePluginDir) && Directory.Exists(_activePluginDir))
                        ? _activePluginDir
                        : _activeInstallDir;
                    if (!string.IsNullOrEmpty(targetDir) && Directory.Exists(targetDir))
                    {
                        string explorerArg = FormatExplorerDirArg(targetDir);
                        if (!string.IsNullOrEmpty(explorerArg))
                        {
                            ProcessStartInfo psi = new ProcessStartInfo("explorer.exe", explorerArg);
                            psi.UseShellExecute = false;
                            Process.Start(psi);
                        }
                    }
                }
                catch { }
            };

            _installBtn = new Button();
            _installBtn.UseMnemonic = false;
            _installBtn.Text = InstallerI18n.Tr("立即安装", "Install Now");
            _installBtn.Location = new Point(306, 412);
            _installBtn.Size = new Size(144, 34);
            _installBtn.Visible = !opts.Uninstall;
            _installBtn.Enabled = false;
            _installBtn.FlatStyle = FlatStyle.Flat;
            _installBtn.FlatAppearance.BorderSize = 0;
            _installBtn.Font = new Font(uiFontFamily, 9.5f, FontStyle.Bold);
            _installBtn.Cursor = Cursors.Hand;
            _installBtn.Click += async (s, e) => await ExecuteInstallAsync();

            _launchAgBtn = new Button();
            _launchAgBtn.UseMnemonic = false;
            _launchAgBtn.Text = InstallerI18n.Tr("启动 Antigravity", "Launch Antigravity");
            _launchAgBtn.Location = new Point(306, 412);
            _launchAgBtn.Size = new Size(144, 34);
            _launchAgBtn.Visible = false;
            _launchAgBtn.FlatStyle = FlatStyle.System;
            _launchAgBtn.Click += (s, e) =>
            {
                try
                {
                    if (!string.IsNullOrEmpty(_antigravityExe) && File.Exists(_antigravityExe))
                    {
                        ProcessStartInfo lpsi = new ProcessStartInfo(_antigravityExe, CdpHelper.CdpOptInFlag);
                        lpsi.UseShellExecute = false;
                        Process.Start(lpsi);
                    }
                }
                catch { }
            };

            _closeBtn = new Button();
            _closeBtn.UseMnemonic = false;
            _closeBtn.Text = InstallerI18n.Tr("取消", "Cancel");
            _closeBtn.Location = new Point(458, 412);
            _closeBtn.Size = new Size(110, 34);
            _closeBtn.Enabled = true;
            _closeBtn.FlatStyle = FlatStyle.System;
            _closeBtn.Click += (s, e) => Close();

            Controls.Add(_uninstallBtn);
            Controls.Add(_openDirBtn);
            Controls.Add(_installBtn);
            Controls.Add(_launchAgBtn);
            Controls.Add(_closeBtn);
            CancelButton = _closeBtn;
            UpdateInstallButtonStyle();

            // Coordinates above are designed at 96 DPI; set AutoScaleDimensions + Dpi mode
            // so PerMonitorV2 scales the form and child controls proportionally on high-DPI displays.
            AutoScaleDimensions = new SizeF(96F, 96F);
            AutoScaleMode = AutoScaleMode.Dpi;
            ResumeLayout(false);
            PerformLayout();

            Shown += async (s, e) => await StartInitialActionAsync();
            FormClosing += (s, e) =>
            {
                if (_busy)
                {
                    e.Cancel = true;
                    return;
                }
                if (_selfDeleteOnClose)
                {
                    InstallerCore.ScheduleSelfDeleteIfNeeded(_activeInstallDir);
                }
            };
        }

        private void UpdateInstallButtonStyle()
        {
            if (_installBtn.Enabled)
            {
                _installBtn.BackColor = Color.FromArgb(37, 99, 235);
                _installBtn.ForeColor = Color.White;
            }
            else
            {
                _installBtn.BackColor = Color.FromArgb(203, 213, 225);
                _installBtn.ForeColor = Color.FromArgb(100, 116, 139);
            }
        }

        private void AppendLog(string msg)
        {
            if (IsDisposed || Disposing) return;
            if (InvokeRequired)
            {
                try { BeginInvoke(new Action<string>(AppendLog), msg); } catch { }
                return;
            }
            _logBox.AppendText(string.Format("[{0}] {1}\r\n", DateTime.Now.ToString("HH:mm:ss"), msg));
        }

        private void UpdateProgress(int pct, string msg)
        {
            if (IsDisposed || Disposing) return;
            if (InvokeRequired)
            {
                try { BeginInvoke(new Action<int, string>(UpdateProgress), pct, msg); } catch { }
                return;
            }
            _progressBar.Value = Math.Max(0, Math.Min(100, pct));
            AppendLog(msg);
        }

        private async Task StartInitialActionAsync()
        {
            if (_opts.Uninstall)
            {
                DialogResult dr = MessageBox.Show(
                    this,
                    InstallerI18n.Tr(
                        "确认要卸载 Obsidian Prism 并恢复 Antigravity Desktop 原生界面吗？",
                        "Are you sure you want to uninstall Obsidian Prism and restore the native Antigravity Desktop UI?"
                    ),
                    InstallerI18n.Tr("卸载确认", "Confirm Uninstall"),
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Question
                );
                if (dr != DialogResult.Yes)
                {
                    Close();
                    return;
                }
                await ExecuteUninstallAsync();
            }
            else
            {
                await PrepareInstallChoiceAsync();
            }
        }

        private async Task PrepareInstallChoiceAsync()
        {
            SetButtonsEnabled(false);
            _closeBtn.Enabled = true;
            try
            {
                string installDir = _activeInstallDir;
                string pluginDir = _activePluginDir;
                AntigravityDetectResult ag = null;
                bool alreadyInstalled = false;
                bool hasDir = false;
                int? port = null;

                await Task.Run(() =>
                {
                    ag = InstallerCore.DetectAntigravityDesktop();
                    bool hasNative = !string.IsNullOrEmpty(pluginDir) && File.Exists(Path.Combine(pluginDir, "plugin.json"));
                    bool hasWatcher = Directory.Exists(installDir) && File.Exists(Path.Combine(installDir, "obsidian-prism-watcher.exe"));
                    alreadyInstalled = hasNative || hasWatcher;
                    hasDir = (!string.IsNullOrEmpty(pluginDir) && Directory.Exists(pluginDir)) || Directory.Exists(installDir);
                    port = CdpHelper.ReadPort(_opts.CdpPort);
                });

                if (IsDisposed || Disposing) return;

                _antigravityExe = ag != null ? ag.ExePath : null;
                if (alreadyInstalled)
                {
                    _statusHeadline.Text = InstallerI18n.Tr(
                        "已检测到本地 Obsidian Prism · 请选择操作",
                        "Obsidian Prism Detected · Choose an Action"
                    );
                    _statusHeadline.ForeColor = Color.FromArgb(28, 25, 23);
                    _statusDetail.Text = InstallerI18n.Tr(
                        "点击「重新安装 / 升级」可覆盖更新插件并保留现有配置；点击「卸载并恢复原版」可彻底卸载并还原原生界面。",
                        "Click 'Reinstall / Update' to update while preserving settings, or 'Uninstall & Reset' to restore the native UI."
                    );
                    _installBtn.Text = InstallerI18n.Tr("重新安装 / 升级", "Reinstall / Update");
                }
                else
                {
                    _statusHeadline.Text = InstallerI18n.Tr(
                        "是否安装 Obsidian Prism · 黑曜棱镜？",
                        "Install Obsidian Prism?"
                    );
                    _statusHeadline.ForeColor = Color.FromArgb(28, 25, 23);
                    _statusDetail.Text = InstallerI18n.Tr(
                        "将部署本地插件与按需辅助工具（无开机自启、无后台常驻 Watcher，不修改 Antigravity 核心程序文件）。请点击「立即安装」开始，或点击「取消」退出。",
                        "Deploys the local plugin & on-demand helper (no startup shortcut or resident watcher) without modifying Antigravity binaries. Click 'Install Now' to proceed."
                    );
                    _installBtn.Text = InstallerI18n.Tr("立即安装", "Install Now");
                }

                string agSummary;
                if (ag != null && !string.IsNullOrEmpty(ag.ExePath))
                {
                    string ver = !string.IsNullOrEmpty(ag.Version)
                        ? "v" + ag.Version
                        : InstallerI18n.Tr("已检测到", "Detected");
                    string runState = ag.IsRunning
                        ? (port.HasValue
                            ? InstallerI18n.TrFormat("运行中 · 端口 {0}", "Running · Port {0}", port.Value)
                            : InstallerI18n.Tr("运行中", "Running"))
                        : InstallerI18n.Tr("未运行", "Not running");
                    agSummary = "Antigravity: " + ver + " (" + runState + ")";
                }
                else
                {
                    agSummary = InstallerI18n.Tr(
                        "未检测到运行中的 Antigravity（支持预先安装）",
                        "Antigravity not detected (pre-install supported)"
                    );
                }
                _metaLabel.Text = agSummary + " | " + pluginDir;

                AppendLog(InstallerI18n.Tr(
                    "环境只读预检完成，当前未对本机做任何修改，等待你确认操作。",
                    "Read-only environment check complete. No changes made yet; waiting for confirmation."
                ));
                AppendLog(InstallerI18n.Tr("原生插件目录: ", "Native plugin dir: ") + pluginDir);
                AppendLog(InstallerI18n.Tr("后台守护目录: ", "Watcher dir: ") + installDir);
                if (ag != null && !string.IsNullOrEmpty(ag.ExePath))
                {
                    AppendLog(InstallerI18n.Tr("检测到 Antigravity Desktop: ", "Detected Antigravity Desktop: ") + ag.ExePath);
                }

                _progressBar.Value = 0;
                _launchAgBtn.Visible = false;
                _installBtn.Visible = true;
                _installBtn.Enabled = true;
                _uninstallBtn.Enabled = alreadyInstalled;
                _openDirBtn.Enabled = hasDir;
                _closeBtn.Text = InstallerI18n.Tr("取消", "Cancel");
                _closeBtn.Enabled = true;
                AcceptButton = _installBtn;
                UpdateInstallButtonStyle();
            }
            catch (Exception ex)
            {
                if (IsDisposed || Disposing) return;
                _statusHeadline.Text = InstallerI18n.Tr("准备安装 Obsidian Prism", "Ready to Install Obsidian Prism");
                _statusDetail.Text = InstallerI18n.TrFormat(
                    "环境预检遇到提示：{0}。你仍可点击「立即安装」继续或点击「取消」退出。",
                    "Pre-check notice: {0}. You can still click 'Install Now' to continue or 'Cancel' to exit.",
                    ex.Message
                );
                AppendLog(InstallerI18n.Tr("[!] 预检提示: ", "[!] Pre-check notice: ") + ex.Message);
                _installBtn.Visible = true;
                _installBtn.Text = InstallerI18n.Tr("立即安装", "Install Now");
                _installBtn.Enabled = true;
                _closeBtn.Text = InstallerI18n.Tr("取消", "Cancel");
                _closeBtn.Enabled = true;
                AcceptButton = _installBtn;
                UpdateInstallButtonStyle();
            }
        }

        private async Task ExecuteInstallAsync()
        {
            if (_busy) return;
            _busy = true;
            _statusHeadline.Text = InstallerI18n.Tr(
                "正在安装并配置本机 Antigravity Desktop...",
                "Installing & configuring Antigravity Desktop..."
            );
            _statusHeadline.ForeColor = Color.FromArgb(28, 25, 23);
            _statusDetail.Text = InstallerI18n.Tr(
                "正在部署本地插件与后台守护服务，请稍候...",
                "Deploying local plugin and standby background watcher, please wait..."
            );
            _progressBar.Value = 5;
            SetButtonsEnabled(false);
            try
            {
                OperationResult res = await Task.Run(() => InstallerCore.RunInstall(_opts, UpdateProgress));
                _activeInstallDir = res.InstallDir;
                if (!string.IsNullOrEmpty(res.PluginDir)) _activePluginDir = res.PluginDir;
                _antigravityExe = res.AntigravityExe;
                _statusHeadline.Text = res.Headline;
                _statusHeadline.ForeColor = Color.FromArgb(21, 128, 61);
                _statusDetail.Text = res.Detail;
                _metaLabel.Text = InstallerI18n.Tr("配置: ", "Config: ") + res.ConfigSummary;
                _openDirBtn.Enabled = (!string.IsNullOrEmpty(_activePluginDir) && Directory.Exists(_activePluginDir)) || Directory.Exists(_activeInstallDir);
                _uninstallBtn.Enabled = true;
                bool showLaunch = (!string.IsNullOrEmpty(_antigravityExe) && res.InjectedPages.Count == 0 && !res.BareHostDetected);
                _launchAgBtn.Visible = showLaunch;
                _launchAgBtn.Enabled = showLaunch;
                _installBtn.Visible = !showLaunch;
                if (!showLaunch)
                {
                    _installBtn.Text = InstallerI18n.Tr("重新安装", "Reinstall");
                    _installBtn.Enabled = true;
                }
                _closeBtn.Text = InstallerI18n.Tr("完成并关闭", "Done & Close");
                AcceptButton = _closeBtn;

                if (res.BareHostDetected &&
                    !_opts.Silent &&
                    !_opts.NoRelaunchPrompt &&
                    Environment.GetEnvironmentVariable("PRISM_NO_RELAUNCH_PROMPT") != "1" &&
                    Environment.GetEnvironmentVariable("AG_PRISM_NO_RELAUNCH_PROMPT") != "1")
                {
                    BareHostProcessInfo bareHost = CdpHelper.FindBareAntigravityMainProcess();
                    if (bareHost != null)
                    {
                        DialogResult relaunchDr = MessageBox.Show(
                            this,
                            InstallerI18n.Tr(
                                "检测到正在运行的 Antigravity 未开启本地光学桥接端口（v2.33.0+ 默认关闭）。\r\n" +
                                "桌面与开始菜单快捷方式已自动补齐 --remote-debugging-port=0。\r\n\r\n" +
                                "是否立即重新打开 Antigravity 使黑曜棱镜（Obsidian Prism）界面当场生效？",
                                "Running Antigravity does not have the local optical bridge enabled (disabled by default in v2.33.0+).\r\n" +
                                "Desktop and Start Menu shortcuts have been updated with --remote-debugging-port=0.\r\n\r\n" +
                                "Reopen Antigravity now to activate Obsidian Prism immediately?"
                            ),
                            InstallerI18n.Tr("立即激活 Obsidian Prism", "Activate Obsidian Prism Now"),
                            MessageBoxButtons.YesNo,
                            MessageBoxIcon.Question
                        );
                        CdpHelper.RecordPromptedForHost(
                            bareHost.Pid,
                            bareHost.StartTimeMs,
                            relaunchDr == DialogResult.Yes ? "yes" : "no",
                            res.InstallDir,
                            res.PluginDir
                        );
                        if (relaunchDr == DialogResult.Yes)
                        {
                            _statusHeadline.Text = InstallerI18n.Tr(
                                "正在带参重新打开 Antigravity 并激活界面...",
                                "Relaunching Antigravity with CDP enabled..."
                            );
                            AppendLog(InstallerI18n.Tr(
                                "正在等待旧实例释放锁并带 --remote-debugging-port=0 重新打开 Antigravity...",
                                "Waiting for previous instance to release lock and relaunching Antigravity with --remote-debugging-port=0..."
                            ));
                            bool relaunched = await Task.Run(() =>
                            {
                                bool ok = CdpHelper.RelaunchAntigravityWithCdp(bareHost, 15000, AppendLog);
                                if (!ok) return false;
                                for (int w = 0; w < 24; w++)
                                {
                                    int? newPort = CdpHelper.ReadPort(null);
                                    if (newPort.HasValue)
                                    {
                                        if (!_opts.NoNativeDaemon && res.NativePluginDeployed)
                                        {
                                            CdpHelper.EnsureNativeDaemonRunning(res.PluginDir, newPort, res.AntigravityExe, AppendLog);
                                        }
                                        return true;
                                    }
                                    Thread.Sleep(350);
                                }
                                return true;
                            });
                            if (relaunched)
                            {
                                _statusHeadline.Text = InstallerI18n.Tr(
                                    "安装成功！已带参重开并激活 Antigravity 界面",
                                    "Installed! Antigravity relaunched & activated"
                                );
                                _statusDetail.Text = InstallerI18n.Tr(
                                    "已自动为快捷方式补齐 --remote-debugging-port=0 并激活本地插件与后台守护服务，后续日常启动将自动生效。",
                                    "Shortcuts were updated with --remote-debugging-port=0 and the local plugin & background daemon are active for future launches."
                                );
                            }
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                InstallerStepException stepEx = ex as InstallerStepException;
                string stepTitle = stepEx != null
                    ? InstallerI18n.TrFormat("安装失败 · {0}", "Installation failed · {0}", stepEx.StepLabel)
                    : InstallerI18n.Tr("安装失败", "Installation failed");
                string hint = stepEx != null && !string.IsNullOrEmpty(stepEx.Hint)
                    ? stepEx.Hint
                    : InstallerCore.BuildFailureHint(ex, stepEx != null ? stepEx.StepCode : "");
                _statusHeadline.Text = stepTitle;
                _statusHeadline.ForeColor = Color.FromArgb(185, 28, 28);
                _statusDetail.Text = string.IsNullOrEmpty(hint) ? ex.Message : (ex.Message + " — " + hint);
                AppendLog(InstallerI18n.Tr("[✗] 错误诊断:\r\n", "[✗] Failure diagnostics:\r\n") + InstallerCore.FormatFailureLogBlock(ex));
                _launchAgBtn.Visible = false;
                _installBtn.Visible = true;
                _installBtn.Text = InstallerI18n.Tr("重试安装", "Retry Install");
                _installBtn.Enabled = true;
                _closeBtn.Text = InstallerI18n.Tr("关闭", "Close");
                AcceptButton = _installBtn;
            }
            finally
            {
                _busy = false;
                _closeBtn.Enabled = true;
                UpdateInstallButtonStyle();
            }
        }

        private async Task HandleUninstallClickAsync()
        {
            DialogResult dr = MessageBox.Show(
                this,
                InstallerI18n.Tr(
                    "确认卸载 Obsidian Prism、停止后台守护并立即恢复 Antigravity 原生界面？",
                    "Confirm uninstalling Obsidian Prism, stopping background watchers, and restoring the native Antigravity UI?"
                ),
                InstallerI18n.Tr("卸载并恢复原版", "Uninstall & Reset"),
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Question
            );
            if (dr != DialogResult.Yes) return;
            await ExecuteUninstallAsync();
        }

        private async Task ExecuteUninstallAsync()
        {
            if (_busy) return;
            _busy = true;
            _statusHeadline.Text = InstallerI18n.Tr(
                "正在卸载 Obsidian Prism 并恢复原版界面...",
                "Uninstalling Obsidian Prism & restoring UI..."
            );
            _statusHeadline.ForeColor = Color.FromArgb(28, 25, 23);
            _statusDetail.Text = InstallerI18n.Tr(
                "正在停止后台守护、还原快捷方式并清理插件文件，请稍候...",
                "Stopping background watchers, restoring shortcuts, and removing plugin files, please wait..."
            );
            _progressBar.Value = 5;
            SetButtonsEnabled(false);
            try
            {
                OperationResult res = await Task.Run(() => InstallerCore.RunUninstall(_opts, UpdateProgress));
                _selfDeleteOnClose = res.SelfDeleteScheduled;
                _statusHeadline.Text = res.Headline;
                _statusHeadline.ForeColor = Color.FromArgb(3, 105, 161);
                _statusDetail.Text = res.Detail;
                _metaLabel.Text = InstallerI18n.Tr("已清理目录: ", "Cleaned dir: ") + res.InstallDir;
                _openDirBtn.Enabled = false;
                _uninstallBtn.Enabled = false;
                _launchAgBtn.Visible = false;
                if (!_selfDeleteOnClose)
                {
                    _installBtn.Visible = true;
                    _installBtn.Text = InstallerI18n.Tr("重新安装", "Reinstall");
                    _installBtn.Enabled = true;
                }
                else
                {
                    _installBtn.Visible = false;
                    _installBtn.Enabled = false;
                }
                _closeBtn.Text = InstallerI18n.Tr("完成并关闭", "Done & Close");
                AcceptButton = _closeBtn;
            }
            catch (Exception ex)
            {
                _statusHeadline.Text = InstallerI18n.Tr("卸载失败", "Uninstall failed");
                _statusHeadline.ForeColor = Color.FromArgb(185, 28, 28);
                _statusDetail.Text = ex.Message;
                AppendLog(InstallerI18n.Tr("[✗] 错误: ", "[✗] Error: ") + ex);
                _closeBtn.Text = InstallerI18n.Tr("关闭", "Close");
            }
            finally
            {
                _busy = false;
                _closeBtn.Enabled = true;
                UpdateInstallButtonStyle();
            }
        }

        internal static string FormatExplorerDirArg(string dir)
        {
            if (string.IsNullOrEmpty(dir)) return string.Empty;
            string full = Path.GetFullPath(dir);
            string trimmed = full.TrimEnd('\\', '/');
            if (trimmed.Length == 2 && trimmed[1] == ':')
            {
                return trimmed + "\\";
            }
            if (trimmed.IndexOf('"') >= 0) return string.Empty;
            return "\"" + trimmed + "\"";
        }

        private void SetButtonsEnabled(bool enabled)
        {
            _uninstallBtn.Enabled = enabled;
            _openDirBtn.Enabled = enabled;
            _installBtn.Enabled = enabled;
            _launchAgBtn.Enabled = enabled;
            _closeBtn.Enabled = enabled;
            UpdateInstallButtonStyle();
        }
    }
}
