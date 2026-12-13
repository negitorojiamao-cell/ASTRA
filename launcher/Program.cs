using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Text;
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
        private readonly RichTextBox editor;
        private readonly RichTextBox output;
        private readonly Label status;
        private readonly Button saveButton;
        private readonly Button runButton;
        private readonly Button checkButton;
        private string currentFile;
        private bool dirty;
        private Process activeProcess;

        private const string StarterCode =
            "# My first ASTRA program\r\n" +
            "speak \"Hello from ASTRA!\"\r\n" +
            "\r\n" +
            "value language := \"ASTRA\"\r\n" +
            "speak language\r\n" +
            "\r\n" +
            "value score := 85\r\n" +
            "if score >= 80 then\r\n" +
            "  speak \"PASS\"\r\n" +
            "else\r\n" +
            "  speak \"TRY AGAIN\"\r\n" +
            "end\r\n";

        public LauncherForm()
        {
            Text = "ASTRA IDE";
            StartPosition = FormStartPosition.CenterScreen;
            MinimumSize = new Size(820, 600);
            Size = new Size(1040, 760);
            Font = new Font("Segoe UI", 9F);
            BackColor = Color.FromArgb(245, 247, 250);
            KeyPreview = true;

            var header = new Panel {
                Dock = DockStyle.Top,
                Height = 76,
                BackColor = Color.White
            };
            Controls.Add(header);

            var title = new Label {
                Text = "ASTRA",
                Font = new Font("Segoe UI Semibold", 23F, FontStyle.Bold),
                ForeColor = Color.FromArgb(30, 43, 62),
                AutoSize = true,
                Location = new Point(20, 8)
            };
            header.Controls.Add(title);

            var subtitle = new Label {
                Text = "Code • Check • Run",
                ForeColor = Color.FromArgb(100, 112, 128),
                AutoSize = true,
                Location = new Point(24, 48)
            };
            header.Controls.Add(subtitle);

            var toolbar = new FlowLayoutPanel {
                Dock = DockStyle.Top,
                Height = 48,
                Padding = new Padding(12, 7, 8, 5),
                BackColor = Color.FromArgb(237, 241, 246),
                WrapContents = false
            };
            Controls.Add(toolbar);

            AddButton(toolbar, "New", NewFile);
            AddButton(toolbar, "Open", OpenFile);
            saveButton = AddButton(toolbar, "Save", delegate { SaveFile(this, EventArgs.Empty); });
            AddButton(toolbar, "Save As", delegate { SaveFileAs(this, EventArgs.Empty); });
            runButton = AddButton(toolbar, "▶ Run", delegate { StartAstraCommand("run"); });
            runButton.BackColor = Color.FromArgb(38, 92, 160);
            runButton.ForeColor = Color.White;
            checkButton = AddButton(toolbar, "✓ Check", delegate { StartAstraCommand("check"); });

            var split = new SplitContainer {
                Dock = DockStyle.Fill,
                Orientation = Orientation.Horizontal,
                SplitterDistance = 420,
                SplitterWidth = 7,
                BackColor = Color.FromArgb(220, 226, 234),
                Panel1MinSize = 180,
                Panel2MinSize = 100
            };
            Controls.Add(split);

            var editorHeader = new Panel { Dock = DockStyle.Top, Height = 30, BackColor = Color.FromArgb(250, 251, 253) };
            editorHeader.Controls.Add(new Label {
                Text = "  SOURCE  |  .astra",
                AutoSize = true,
                Location = new Point(8, 7),
                ForeColor = Color.FromArgb(80, 91, 106)
            });
            editor = new RichTextBox {
                Dock = DockStyle.Fill,
                BorderStyle = BorderStyle.None,
                AcceptsTab = true,
                WordWrap = false,
                Font = new Font("Consolas", 11F),
                BackColor = Color.FromArgb(255, 255, 255),
                ForeColor = Color.FromArgb(35, 45, 58),
                DetectUrls = false,
                HideSelection = false
            };
            split.Panel1.Controls.Add(editor);
            split.Panel1.Controls.Add(editorHeader);

            var outputHeader = new Panel { Dock = DockStyle.Top, Height = 30, BackColor = Color.FromArgb(250, 251, 253) };
            outputHeader.Controls.Add(new Label {
                Text = "  OUTPUT",
                AutoSize = true,
                Location = new Point(8, 7),
                ForeColor = Color.FromArgb(80, 91, 106)
            });
            output = new RichTextBox {
                Dock = DockStyle.Fill,
                ReadOnly = true,
                BorderStyle = BorderStyle.None,
                BackColor = Color.FromArgb(22, 27, 36),
                ForeColor = Color.FromArgb(226, 232, 240),
                Font = new Font("Consolas", 10F),
                DetectUrls = false
            };
            split.Panel2.Controls.Add(output);
            split.Panel2.Controls.Add(outputHeader);

            status = new Label {
                Dock = DockStyle.Bottom,
                Height = 26,
                TextAlign = ContentAlignment.MiddleLeft,
                Padding = new Padding(10, 0, 0, 0),
                BackColor = Color.White,
                ForeColor = Color.FromArgb(80, 91, 106),
                Text = "Ready"
            };
            Controls.Add(status);
            status.BringToFront();

            editor.Text = StarterCode;
            dirty = true;
            currentFile = null;
            UpdateTitle();

            editor.TextChanged += delegate {
                if (!loading) {
                    dirty = true;
                    UpdateTitle();
                }
            };
            Shown += delegate {
                AppendOutput("ASTRA IDE ready.");
                AppendOutput("Create or open a .astra file, then click Run.");
                CheckRuntime();
            };
            FormClosing += OnFormClosing;
            KeyDown += OnShortcut;
        }

        private bool loading;

        private Button AddButton(FlowLayoutPanel panel, string caption, EventHandler handler)
        {
            var button = new Button {
                Text = caption,
                Width = 88,
                Height = 31,
                Margin = new Padding(3, 0, 3, 0),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.White,
                ForeColor = Color.FromArgb(45, 57, 72)
            };
            button.FlatAppearance.BorderColor = Color.FromArgb(210, 218, 228);
            button.Click += handler;
            panel.Controls.Add(button);
            return button;
        }

        private void OnShortcut(object sender, KeyEventArgs e)
        {
            if (e.Control && e.KeyCode == Keys.S) { SaveFile(this, EventArgs.Empty); e.SuppressKeyPress = true; }
            else if (e.Control && e.KeyCode == Keys.O) { OpenFile(this, EventArgs.Empty); e.SuppressKeyPress = true; }
            else if (e.Control && e.KeyCode == Keys.N) { NewFile(this, EventArgs.Empty); e.SuppressKeyPress = true; }
            else if (e.Control && e.KeyCode == Keys.F5) { StartAstraCommand("check"); e.SuppressKeyPress = true; }
            else if (e.KeyCode == Keys.F5) { StartAstraCommand("run"); e.SuppressKeyPress = true; }
        }

        private void UpdateTitle()
        {
            string name = currentFile == null ? "Untitled.astra" : Path.GetFileName(currentFile);
            Text = (dirty ? "* " : "") + name + " - ASTRA IDE";
            saveButton.Enabled = dirty;
        }

        private bool ConfirmDiscard()
        {
            if (!dirty) return true;
            DialogResult answer = MessageBox.Show(this, "Save changes before continuing?", "ASTRA IDE",
                MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
            if (answer == DialogResult.Cancel) return false;
            if (answer == DialogResult.Yes) return SaveFile(this, EventArgs.Empty);
            return true;
        }

        private void NewFile(object sender, EventArgs e)
        {
            if (!ConfirmDiscard()) return;
            loading = true;
            editor.Clear();
            loading = false;
            currentFile = null;
            dirty = false;
            UpdateTitle();
            status.Text = "New file";
        }

        private void OpenFile(object sender, EventArgs e)
        {
            if (!ConfirmDiscard()) return;
            using (var dialog = new OpenFileDialog())
            {
                dialog.Title = "Open ASTRA source";
                dialog.Filter = "ASTRA source (*.astra)|*.astra|All files (*.*)|*.*";
                dialog.CheckFileExists = true;
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                try
                {
                    loading = true;
                    editor.Text = File.ReadAllText(dialog.FileName, Encoding.UTF8);
                    loading = false;
                    currentFile = dialog.FileName;
                    dirty = false;
                    UpdateTitle();
                    status.Text = "Opened " + Path.GetFileName(currentFile);
                }
                catch (Exception ex)
                {
                    loading = false;
                    MessageBox.Show(this, ex.Message, "Could not open file", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            }
        }

        private bool SaveFile(object sender, EventArgs e)
        {
            if (String.IsNullOrEmpty(currentFile)) return SaveFileAs(sender, e);
            return WriteCurrentFile();
        }

        private bool SaveFileAs(object sender, EventArgs e)
        {
            using (var dialog = new SaveFileDialog())
            {
                dialog.Title = "Save ASTRA program";
                dialog.Filter = "ASTRA source (*.astra)|*.astra|All files (*.*)|*.*";
                dialog.DefaultExt = "astra";
                dialog.AddExtension = true;
                if (!String.IsNullOrEmpty(currentFile)) dialog.FileName = Path.GetFileName(currentFile);
                else dialog.FileName = "program.astra";
                if (dialog.ShowDialog(this) != DialogResult.OK) return false;
                currentFile = dialog.FileName;
                return WriteCurrentFile();
            }
        }

        private bool WriteCurrentFile()
        {
            try
            {
                File.WriteAllText(currentFile, editor.Text, new UTF8Encoding(false));
                dirty = false;
                UpdateTitle();
                status.Text = "Saved " + Path.GetFileName(currentFile);
                return true;
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, ex.Message, "Could not save file", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return false;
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
                    process.WaitForExit();
                    if (process.ExitCode == 0)
                    {
                        status.Text = "Node.js " + version + " detected";
                        AppendOutput("Runtime: Node.js " + version);
                    }
                    else status.Text = "Node.js check failed";
                }
            }
            catch (Exception ex)
            {
                status.Text = "Node.js not found";
                AppendOutput("Node.js 18 or later was not found on PATH.");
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

            if (String.IsNullOrEmpty(currentFile) || dirty)
            {
                if (!SaveFile(this, EventArgs.Empty)) return;
            }
            if (String.IsNullOrEmpty(currentFile) || !File.Exists(currentFile))
            {
                MessageBox.Show(this, "Save your ASTRA program first.", "ASTRA IDE", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }

            string cliPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "bin", "astra.js");
            if (!File.Exists(cliPath))
            {
                MessageBox.Show(this, "ASTRA runtime not found. Keep this application beside the bin and src folders.", "ASTRA IDE", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }

            try
            {
                output.Clear();
                AppendOutput("> astra " + command + " \"" + currentFile + "\"");
                var info = new ProcessStartInfo();
                info.FileName = "node.exe";
                info.Arguments = QuoteArgument(cliPath) + " " + command + " " + QuoteArgument(currentFile);
                info.WorkingDirectory = Path.GetDirectoryName(currentFile);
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
                    int exitCode = process.ExitCode;
                    if (!IsDisposed && IsHandleCreated)
                    {
                        try
                        {
                            BeginInvoke((MethodInvoker)delegate {
                                activeProcess = null;
                                SetBusy(false);
                                status.Text = exitCode == 0 ? "Finished successfully" : "Finished with errors (exit " + exitCode + ")";
                                AppendOutput("[Process exited with code " + exitCode + "]");
                                process.Dispose();
                            });
                        }
                        catch (InvalidOperationException) { process.Dispose(); }
                    }
                    else process.Dispose();
                };

                activeProcess = process;
                SetBusy(true);
                status.Text = command == "run" ? "Running..." : "Checking...";
                if (!process.Start()) throw new InvalidOperationException("Could not start Node.js.");
                process.BeginOutputReadLine();
                process.BeginErrorReadLine();
            }
            catch (Exception ex)
            {
                if (activeProcess != null) { activeProcess.Dispose(); activeProcess = null; }
                SetBusy(false);
                status.Text = "Could not start";
                AppendOutput("Launcher error: " + ex.Message);
                MessageBox.Show(this, ex.Message, "ASTRA IDE", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private static string QuoteArgument(string value)
        {
            return "\"" + value.Replace("\"", "\\\"") + "\"";
        }

        private void SetBusy(bool busy)
        {
            runButton.Enabled = !busy;
            checkButton.Enabled = !busy;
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
            output.AppendText(line + Environment.NewLine);
            output.SelectionStart = output.TextLength;
            output.ScrollToCaret();
        }

        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            if (!ConfirmDiscard()) { e.Cancel = true; return; }
            if (activeProcess != null)
            {
                try { if (!activeProcess.HasExited) activeProcess.Kill(); }
                catch { }
            }
        }
    }
}