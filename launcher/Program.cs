using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Windows.Forms;

namespace AstraLauncher
{
    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new LauncherForm());
        }
    }

    internal sealed class LauncherForm : Form
    {
        private readonly TextBox fileBox;
        private readonly Button browseButton;
        private readonly Button runButton;
        private readonly Button checkButton;
        private readonly RichTextBox outputBox;
        private readonly Label statusLabel;
        private Process activeProcess;

        public LauncherForm()
        {
            Text = "ASTRA Launcher";
            StartPosition = FormStartPosition.CenterScreen;
            MinimumSize = new Size(700, 480);
            Size = new Size(820, 600);
            Font = new Font("Segoe UI", 9F);
            BackColor = Color.FromArgb(246, 248, 251);

            var title = new Label {
                Text = "ASTRA",
                Font = new Font("Segoe UI Semibold", 24F, FontStyle.Bold),
                ForeColor = Color.FromArgb(30, 43, 62),
                AutoSize = true,
                Location = new Point(24, 18)
            };
            Controls.Add(title);

            var subtitle = new Label {
                Text = "Programming Language Launcher",
                ForeColor = Color.FromArgb(100, 112, 128),
                AutoSize = true,
                Location = new Point(27, 62)
            };
            Controls.Add(subtitle);

            var fileLabel = new Label {
                Text = "ASTRA source file",
                AutoSize = true,
                Location = new Point(26, 112),
                ForeColor = Color.FromArgb(55, 65, 81)
            };
            Controls.Add(fileLabel);

            fileBox = new TextBox {
                Location = new Point(26, 137),
                Width = 610,
                Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right,
                ReadOnly = true,
                BackColor = Color.White
            };
            Controls.Add(fileBox);

            browseButton = new Button {
                Text = "Browse...",
                Location = new Point(646, 135),
                Size = new Size(130, 29),
                Anchor = AnchorStyles.Top | AnchorStyles.Right
            };
            browseButton.Click += BrowseFile;
            Controls.Add(browseButton);

            runButton = new Button {
                Text = "Run",
                Location = new Point(26, 181),
                Size = new Size(130, 38),
                BackColor = Color.FromArgb(38, 92, 160),
                ForeColor = Color.White,
                FlatStyle = FlatStyle.Flat
            };
            runButton.FlatAppearance.BorderSize = 0;
            runButton.Click += delegate { StartAstraCommand("run"); };
            Controls.Add(runButton);

            checkButton = new Button {
                Text = "Check",
                Location = new Point(166, 181),
                Size = new Size(130, 38)
            };
            checkButton.Click += delegate { StartAstraCommand("check"); };
            Controls.Add(checkButton);

            statusLabel = new Label {
                Text = "Ready",
                AutoSize = true,
                Location = new Point(315, 192),
                ForeColor = Color.FromArgb(80, 91, 106)
            };
            Controls.Add(statusLabel);

            var outputLabel = new Label {
                Text = "Output",
                AutoSize = true,
                Location = new Point(26, 244),
                ForeColor = Color.FromArgb(55, 65, 81)
            };
            Controls.Add(outputLabel);

            outputBox = new RichTextBox {
                Location = new Point(26, 269),
                Size = new Size(750, 260),
                Anchor = AnchorStyles.Top | AnchorStyles.Bottom | AnchorStyles.Left | AnchorStyles.Right,
                ReadOnly = true,
                BackColor = Color.FromArgb(22, 27, 36),
                ForeColor = Color.FromArgb(226, 232, 240),
                BorderStyle = BorderStyle.FixedSingle,
                Font = new Font("Consolas", 10F),
                DetectUrls = false
            };
            Controls.Add(outputBox);

            var clearButton = new Button {
                Text = "Clear output",
                Location = new Point(26, 536),
                Size = new Size(110, 27),
                Anchor = AnchorStyles.Bottom | AnchorStyles.Left
            };
            clearButton.Click += delegate { outputBox.Clear(); };
            Controls.Add(clearButton);

            Shown += delegate {
                AppendOutput("ASTRA Launcher ready.");
                AppendOutput("Select an .astra file, then click Run or Check.");
                CheckRuntime();
            };
            FormClosing += OnFormClosing;
        }

        private void BrowseFile(object sender, EventArgs e)
        {
            using (var dialog = new OpenFileDialog())
            {
                dialog.Title = "Open ASTRA program";
                dialog.Filter = "ASTRA source files (*.astra)|*.astra|All files (*.*)|*.*";
                dialog.CheckFileExists = true;
                if (dialog.ShowDialog(this) == DialogResult.OK)
                    fileBox.Text = dialog.FileName;
            }
        }

        private void CheckRuntime()
        {
            try
            {
                var info = new ProcessStartInfo("node.exe", "--version");
                info.UseShellExecute = false;
                info.CreateNoWindow = true;
                info.RedirectStandardOutput = true;
                info.RedirectStandardError = true;
                using (var process = Process.Start(info))
                {
                    string version = process.StandardOutput.ReadToEnd().Trim();
                    string error = process.StandardError.ReadToEnd().Trim();
                    process.WaitForExit();
                    if (process.ExitCode == 0)
                    {
                        statusLabel.Text = "Node.js " + version + " detected";
                        AppendOutput("Runtime: Node.js " + version);
                    }
                    else
                    {
                        statusLabel.Text = "Node.js check failed";
                        AppendOutput("Node.js error: " + error);
                    }
                }
            }
            catch (Exception ex)
            {
                statusLabel.Text = "Node.js not found";
                AppendOutput("Node.js was not found on PATH. Install Node.js 18 or later.");
                AppendOutput(ex.Message);
            }
        }

        private void StartAstraCommand(string command)
        {
            if (activeProcess != null)
            {
                MessageBox.Show(this, "An ASTRA process is already running.", "ASTRA", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }

            string sourceFile = fileBox.Text.Trim();
            if (sourceFile.Length == 0 || !File.Exists(sourceFile))
            {
                MessageBox.Show(this, "Select an existing .astra file first.", "ASTRA", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }

            string cliPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "bin", "astra.js");
            if (!File.Exists(cliPath))
            {
                MessageBox.Show(this, "The ASTRA runtime was not found.\r\nKeep this launcher beside the bin and src folders.", "ASTRA", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }

            try
            {
                outputBox.Clear();
                AppendOutput("> astra " + command + " \"" + sourceFile + "\"");
                var info = new ProcessStartInfo();
                info.FileName = "node.exe";
                info.Arguments = QuoteArgument(cliPath) + " " + command + " " + QuoteArgument(sourceFile);
                info.WorkingDirectory = Path.GetDirectoryName(sourceFile);
                info.UseShellExecute = false;
                info.CreateNoWindow = true;
                info.RedirectStandardOutput = true;
                info.RedirectStandardError = true;

                var process = new Process();
                process.StartInfo = info;
                process.EnableRaisingEvents = true;
                process.OutputDataReceived += delegate(object s, DataReceivedEventArgs args) {
                    if (args.Data != null) AppendOutput(args.Data);
                };
                process.ErrorDataReceived += delegate(object s, DataReceivedEventArgs args) {
                    if (args.Data != null) AppendOutput(args.Data);
                };
                process.Exited += delegate {
                    process.WaitForExit();
                    int exitCode = process.ExitCode;
                    if (!IsDisposed && IsHandleCreated)
                    {
                        BeginInvoke((MethodInvoker)delegate {
                            activeProcess = null;
                            SetBusy(false);
                            statusLabel.Text = exitCode == 0 ? "Finished successfully" : "Finished with errors (exit " + exitCode + ")";
                            AppendOutput("[ASTRA process exited with code " + exitCode + "]");
                            process.Dispose();
                        });
                    }
                    else
                    {
                        process.Dispose();
                    }
                };

                activeProcess = process;
                SetBusy(true);
                statusLabel.Text = "Running...";
                if (!process.Start())
                    throw new InvalidOperationException("Could not start Node.js.");
                process.BeginOutputReadLine();
                process.BeginErrorReadLine();
            }
            catch (Exception ex)
            {
                if (activeProcess != null)
                {
                    activeProcess.Dispose();
                    activeProcess = null;
                }
                SetBusy(false);
                statusLabel.Text = "Could not start";
                AppendOutput("Launcher error: " + ex.Message);
                MessageBox.Show(this, ex.Message, "ASTRA Launcher", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private static string QuoteArgument(string value)
        {
            return "\"" + value.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";
        }

        private void SetBusy(bool busy)
        {
            runButton.Enabled = !busy;
            checkButton.Enabled = !busy;
            browseButton.Enabled = !busy;
        }

        private void AppendOutput(string line)
        {
            if (IsDisposed || !IsHandleCreated) return;
            if (InvokeRequired)
            {
                try { BeginInvoke((MethodInvoker)delegate { AppendOutput(line); }); }
                catch (InvalidOperationException) { }
                return;
            }
            outputBox.AppendText(line + Environment.NewLine);
            outputBox.SelectionStart = outputBox.TextLength;
            outputBox.ScrollToCaret();
        }

        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            if (activeProcess != null)
            {
                try { if (!activeProcess.HasExited) activeProcess.Kill(); }
                catch { }
            }
        }
    }
}