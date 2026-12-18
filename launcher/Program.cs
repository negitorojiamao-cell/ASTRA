using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.IO;
using System.Text;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows.Forms;

namespace AstraLauncher
{
    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            bool selfTestRunUnsaved = args != null && Array.Exists(args, delegate(string arg) {
                return String.Equals(arg, "--self-test-run-unsaved", StringComparison.OrdinalIgnoreCase);
            });
            bool selfTest = selfTestRunUnsaved || (args != null && Array.Exists(args, delegate(string arg) {
                return String.Equals(arg, "--self-test-ui", StringComparison.OrdinalIgnoreCase);
            }));

            try
            {
                Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
                Application.ThreadException += delegate(object sender, System.Threading.ThreadExceptionEventArgs e) {
                    ReportStartupException(e.Exception, false);
                };
                AppDomain.CurrentDomain.UnhandledException += delegate(object sender, UnhandledExceptionEventArgs e) {
                    ReportStartupException(e.ExceptionObject as Exception, false);
                };

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                if (selfTest)
                {
                    using (var form = new LauncherForm())
                    {
                        form.Show();
                        Application.DoEvents();
                        if (selfTestRunUnsaved && !form.RunUnsavedExecutionSmokeTest())
                            Environment.ExitCode = 1;
                        form.Close();
                    }
                    return;
                }

                Application.Run(new LauncherForm());
            }
            catch (Exception ex)
            {
                ReportStartupException(ex, !selfTest);
                Environment.ExitCode = 1;
            }
        }

        private static void ReportStartupException(Exception exception, bool showDialog)
        {
            if (exception == null) return;
            string message = exception.ToString();
            try
            {
                string directory = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ASTRA");
                Directory.CreateDirectory(directory);
                File.AppendAllText(
                    Path.Combine(directory, "launcher-startup.log"),
                    DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + Environment.NewLine +
                    message + Environment.NewLine + new String('-', 72) + Environment.NewLine,
                    new UTF8Encoding(false));
            }
            catch { }

            if (showDialog)
            {
                try
                {
                    MessageBox.Show(
                        "ASTRA IDEの起動中にエラーが発生しました。\r\n\r\n" +
                        exception.Message + "\r\n\r\n" +
                        "詳細ログ：%LOCALAPPDATA%\\ASTRA\\launcher-startup.log",
                        "ASTRA IDE - 起動エラー",
                        MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                catch { }
            }
        }
    }


    internal sealed class CodeEditor : RichTextBox
    {
        public event EventHandler ViewChanged;

        protected override void WndProc(ref Message message)
        {
            base.WndProc(ref message);
            if (message.Msg == 0x0115 || message.Msg == 0x020A ||
                message.Msg == 0x0101 || message.Msg == 0x0005)
            {
                EventHandler handler = ViewChanged;
                if (handler != null) handler(this, EventArgs.Empty);
            }
        }
    }

    internal sealed class LineNumberGutter : Control
    {
        private readonly CodeEditor editor;
        private readonly Brush numberBrush;
        private readonly Pen dividerPen;

        public LineNumberGutter(CodeEditor source)
        {
            editor = source;
            Width = 56;
            Dock = DockStyle.Left;
            BackColor = Color.FromArgb(13, 23, 37);
            ForeColor = Color.FromArgb(135, 154, 177);
            Font = new Font("Consolas", 9.5F);
            numberBrush = new SolidBrush(ForeColor);
            dividerPen = new Pen(Color.FromArgb(34, 49, 68));
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint |
                ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            e.Graphics.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
            if (editor.IsDisposed || editor.Lines.Length == 0) return;
            int firstChar = editor.GetCharIndexFromPosition(new Point(1, 1));
            int firstLine = Math.Max(0, editor.GetLineFromCharIndex(firstChar));
            int lastChar = editor.GetCharIndexFromPosition(new Point(1, Math.Max(1, editor.ClientSize.Height - 1)));
            int lastLine = Math.Min(editor.Lines.Length - 1, editor.GetLineFromCharIndex(lastChar) + 1);
            using (var format = new StringFormat())
            {
                format.Alignment = StringAlignment.Far;
                format.LineAlignment = StringAlignment.Near;
                for (int line = firstLine; line <= lastLine; line++)
                {
                    int charIndex = editor.GetFirstCharIndexFromLine(line);
                    if (charIndex < 0) continue;
                    Point position = editor.GetPositionFromCharIndex(charIndex);
                    e.Graphics.DrawString((line + 1).ToString(), Font, numberBrush,
                        new RectangleF(0, position.Y, Width - 10, editor.Font.Height + 5), format);
                }
            }
            e.Graphics.DrawLine(dividerPen, Width - 1, 0, Width - 1, Height);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                numberBrush.Dispose();
                dividerPen.Dispose();
            }
            base.Dispose(disposing);
        }
    }

    internal sealed class LauncherForm : Form
    {
        private readonly CodeEditor editor;
        private readonly LineNumberGutter gutter;
        private readonly RichTextBox output;
        private readonly Label status;
        private readonly Label cursorStatus;
        private readonly Label fileLabel;
        private readonly Button saveButton;
        private readonly Button runButton;
        private readonly Button checkButton;
        private readonly Button debugButton;
        private readonly Button stepButton;
        private readonly Button overButton;
        private readonly Button continueButton;
        private readonly TextBox debuggerCommandInput;
        private bool debugWaiting;
        private string currentFile;
        private bool dirty;
        private Process activeProcess;
        private string activeTemporaryRunFile;
        private bool loading;
        private readonly Timer highlightTimer;
        private readonly ComboBox languageSelector;
        private readonly ToolTip shortcutTips;
        private readonly FlowLayoutPanel exampleList;
        private readonly FlowLayoutPanel toolbar;
        private bool japanese;
        private bool nodeMissingReported;
        private const int WM_SETREDRAW = 0x000B;
        private const int EM_GETFIRSTVISIBLELINE = 0x00CE;
        private const int EM_LINESCROLL = 0x00B6;

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr handle, int message, IntPtr wParam, IntPtr lParam);

        private static readonly Regex SyntaxTokens = new Regex(
            @"(?<comment>\#[^\r\n]*)|(?<string>""(?:\\.|[^""\\])*"")|(?<number>\b\d+(?:\.\d+)?\b)|(?<keyword>\b(?:value|fn|return|if|then|else|end|while|for|in|do|break|continue|class|extends|try|catch|finally|throw|import|as|async|await|true|false|null)\b)|(?<builtin>\bspeak\b)|(?<type>\b(?:number|string|boolean|bool|array|map|any|void|task)\b)",
            RegexOptions.Compiled);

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

            // Prefer the icon embedded in the EXE; fall back to the bundled ICO
            // so the title bar/taskbar keeps its icon even if shell extraction fails.
            try
            {
                using (var associatedIcon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath))
                {
                    if (associatedIcon != null)
                        Icon = (System.Drawing.Icon)associatedIcon.Clone();
                }
            }
            catch { }

            if (Icon == null)
            {
                string bundledIconPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "ASTRA.ico");
                if (File.Exists(bundledIconPath))
                {
                    try
                    {
                        using (var bundledIcon = new System.Drawing.Icon(bundledIconPath))
                            Icon = (System.Drawing.Icon)bundledIcon.Clone();
                    }
                    catch { }
                }
            }

            StartPosition = FormStartPosition.CenterScreen;
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96F, 96F);
            MinimumSize = new Size(980, 680);
            Size = new Size(1200, 820);
            Font = new Font("Segoe UI", 9.5F);
            japanese = ReadJapanesePreference();
            BackColor = Color.FromArgb(10, 16, 28);
            KeyPreview = true;

            var root = new TableLayoutPanel {
                Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 4,
                BackColor = Color.FromArgb(10, 17, 29), Margin = new Padding(0), Padding = new Padding(0)
            };
            root.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            root.RowStyles.Add(new RowStyle(SizeType.Absolute, 64F));
            root.RowStyles.Add(new RowStyle(SizeType.Absolute, 50F));
            root.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            root.RowStyles.Add(new RowStyle(SizeType.Absolute, 32F));
            Controls.Add(root);

            var header = new TableLayoutPanel {
                Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 1,
                BackColor = Color.FromArgb(15, 25, 41), Margin = new Padding(0),
                Padding = new Padding(20, 0, 18, 0)
            };
            header.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            header.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 156F));
            header.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));

            // Brand is a real two-column layout, not overlapping absolute-position labels.
            var brand = new TableLayoutPanel {
                Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 2,
                BackColor = Color.FromArgb(15, 25, 41), Margin = new Padding(0),
                Padding = new Padding(0, 8, 0, 8)
            };
            brand.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 42F));
            brand.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            brand.RowStyles.Add(new RowStyle(SizeType.Absolute, 25F));
            brand.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));

            var brandMark = new Label {
                Text = "A", Font = new Font("Segoe UI", 25F, FontStyle.Bold),
                ForeColor = Color.FromArgb(86, 218, 237),
                Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft, Margin = new Padding(0)
            };
            brand.Controls.Add(brandMark, 0, 0);
            brand.SetRowSpan(brandMark, 2);

            brand.Controls.Add(new Label {
                Text = "ASTRA IDE", Font = new Font("Segoe UI Semibold", 17F, FontStyle.Bold),
                ForeColor = Color.FromArgb(237, 244, 252),
                Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft, Margin = new Padding(0)
            }, 1, 0);
            brand.Controls.Add(new Label {
                Text = Ui("subtitle"), Tag = "subtitle",
                ForeColor = Color.FromArgb(133, 153, 177), Font = new Font("Segoe UI", 8.5F),
                Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft,
                AutoEllipsis = true, Margin = new Padding(0)
            }, 1, 1);
            header.Controls.Add(brand, 0, 0);

            languageSelector = new ComboBox {
                DropDownStyle = ComboBoxStyle.DropDownList, Dock = DockStyle.Fill,
                Font = new Font("Segoe UI", 9F), BackColor = Color.FromArgb(23, 38, 59),
                ForeColor = Color.FromArgb(225, 236, 248), FlatStyle = FlatStyle.Flat,
                Margin = new Padding(4, 17, 0, 17)
            };
            languageSelector.Items.AddRange(new object[] { "English", "日本語" });
            languageSelector.SelectedIndex = japanese ? 1 : 0;
            languageSelector.SelectedIndexChanged += delegate {
                japanese = languageSelector.SelectedIndex == 1;
                SaveJapanesePreference();
                ApplyLanguage();
                PopulateExampleList();
            };
            header.Controls.Add(languageSelector, 1, 0);
            shortcutTips = new ToolTip {
                AutoPopDelay = 5500, InitialDelay = 450, ReshowDelay = 120, ShowAlways = true
            };
            shortcutTips.SetToolTip(languageSelector, "English / 日本語");
            root.Controls.Add(header, 0, 0);

            toolbar = new FlowLayoutPanel {
                Dock = DockStyle.Fill, Padding = new Padding(14, 8, 10, 6),
                BackColor = Color.FromArgb(19, 31, 49), WrapContents = false,
                AutoScroll = true, Margin = new Padding(0)
            };
            var newButton = AddButton(toolbar, "New", 80, NewFile);
            shortcutTips.SetToolTip(newButton, "Ctrl + N");
            newButton.Tag = "new";
            var openButton = AddButton(toolbar, "Open", 80, OpenFile);
            shortcutTips.SetToolTip(openButton, "Ctrl + O");
            openButton.Tag = "open";
            saveButton = AddButton(toolbar, "Save", 80, delegate { SaveFile(this, EventArgs.Empty); });
            shortcutTips.SetToolTip(saveButton, "Ctrl + S");
            saveButton.Tag = "save";
            var saveAsButton = AddButton(toolbar, "Save As", 104, delegate { SaveFileAs(this, EventArgs.Empty); });
            shortcutTips.SetToolTip(saveAsButton, "Save to a new path");
            saveAsButton.Tag = "saveAs";

            var fileActionDivider = new Panel {
                Width = 1, Height = 26, BackColor = Color.FromArgb(49, 66, 88),
                Margin = new Padding(8, 4, 10, 0)
            };
            toolbar.Controls.Add(fileActionDivider);

            runButton = AddButton(toolbar, "▶  Run", 104, delegate { StartAstraCommand("run"); });
            shortcutTips.SetToolTip(runButton, "F5");
            runButton.Tag = "run";
            runButton.BackColor = Color.FromArgb(53, 184, 207);
            runButton.ForeColor = Color.FromArgb(5, 23, 34);
            runButton.Font = new Font("Segoe UI Semibold", 9F, FontStyle.Bold);
            runButton.FlatAppearance.BorderColor = Color.FromArgb(53, 184, 207);
            runButton.FlatAppearance.MouseOverBackColor = Color.FromArgb(87, 205, 223);

            checkButton = AddButton(toolbar, "✓  Check", 104, delegate { StartAstraCommand("check"); });
            shortcutTips.SetToolTip(checkButton, "Ctrl + F5");
            checkButton.Tag = "check";
            debugButton = AddButton(toolbar, "◉  Debug", 104, delegate { StartAstraCommand("debug"); });
            debugButton.Tag = "debug";
            debugButton.BackColor = Color.FromArgb(109, 91, 190);
            debugButton.ForeColor = Color.White;
            stepButton = AddButton(toolbar, "Step", 68, delegate { SendDebuggerCommand("s"); });
            stepButton.Tag = "step";
            overButton = AddButton(toolbar, "Over", 68, delegate { SendDebuggerCommand("n"); });
            overButton.Tag = "over";
            continueButton = AddButton(toolbar, "Continue", 92, delegate { SendDebuggerCommand("c"); });
            continueButton.Tag = "continue";
            debuggerCommandInput = new TextBox { Width = 150, Height = 28, Margin = new Padding(5, 4, 0, 0), BackColor = Color.FromArgb(23, 38, 59), ForeColor = Color.FromArgb(225, 236, 248), BorderStyle = BorderStyle.FixedSingle, Font = new Font("Consolas", 9F) };
            debuggerCommandInput.KeyDown += delegate(object sender, KeyEventArgs e) { if (e.KeyCode == Keys.Enter) { SendDebuggerCommand(debuggerCommandInput.Text); debuggerCommandInput.Clear(); e.SuppressKeyPress = true; } };
            shortcutTips.SetToolTip(debuggerCommandInput, "Debugger command: b 12 or p expression");
            toolbar.Controls.Add(debuggerCommandInput);
            SetDebuggerControls(false);
            root.Controls.Add(toolbar, 0, 1);

            var workspaceSplit = new SplitContainer {
                Dock = DockStyle.Fill, Orientation = Orientation.Vertical,
                SplitterWidth = 6, BackColor = Color.FromArgb(31, 47, 67), Margin = new Padding(0)
            };

            var explorerLayout = new TableLayoutPanel {
                Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 3,
                BackColor = Color.FromArgb(14, 24, 39), Margin = new Padding(0), Padding = new Padding(0)
            };
            explorerLayout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            explorerLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 42F));
            explorerLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 42F));
            explorerLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));

            var explorerHeader = new Panel {
                Dock = DockStyle.Fill, BackColor = Color.FromArgb(17, 29, 47), Margin = new Padding(0)
            };
            explorerHeader.Controls.Add(new Label {
                Text = Ui("workspace"), Tag = "workspace",
                Font = new Font("Segoe UI Semibold", 8F, FontStyle.Bold),
                ForeColor = Color.FromArgb(151, 173, 199), AutoSize = true,
                Location = new Point(16, 14)
            });
            explorerLayout.Controls.Add(explorerHeader, 0, 0);

            var exampleHeader = new Panel {
                Dock = DockStyle.Fill, BackColor = Color.FromArgb(14, 24, 39), Margin = new Padding(0)
            };
            exampleHeader.Controls.Add(new Label {
                Text = Ui("examples"), Tag = "examples",
                Font = new Font("Segoe UI Semibold", 8F, FontStyle.Bold),
                ForeColor = Color.FromArgb(105, 209, 226), AutoSize = true,
                Location = new Point(16, 14)
            });
            explorerLayout.Controls.Add(exampleHeader, 0, 1);

            exampleList = new FlowLayoutPanel {
                Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown,
                WrapContents = false, AutoScroll = true, Padding = new Padding(8, 5, 8, 10),
                BackColor = Color.FromArgb(14, 24, 39), Margin = new Padding(0)
            };
            exampleList.SizeChanged += delegate {
                int itemWidth = Math.Max(130, exampleList.ClientSize.Width - 30);
                foreach (Control item in exampleList.Controls) item.Width = itemWidth;
            };
            explorerLayout.Controls.Add(exampleList, 0, 2);
            workspaceSplit.Panel1.Controls.Add(explorerLayout);

            var split = new SplitContainer {
                Dock = DockStyle.Fill, Orientation = Orientation.Horizontal,
                SplitterWidth = 6, BackColor = Color.FromArgb(31, 47, 67), Margin = new Padding(0)
            };

            var editorLayout = new TableLayoutPanel {
                Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 2,
                BackColor = Color.FromArgb(12, 21, 35), Margin = new Padding(0)
            };
            editorLayout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            editorLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 38F));
            editorLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));

            var sourceBar = new TableLayoutPanel {
                Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 1,
                BackColor = Color.FromArgb(19, 33, 53), Margin = new Padding(0),
                Padding = new Padding(16, 0, 8, 0)
            };
            sourceBar.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            sourceBar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            sourceBar.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            sourceBar.Controls.Add(new Label {
                Text = Ui("source"), Tag = "source",
                Font = new Font("Segoe UI Semibold", 8F, FontStyle.Bold),
                ForeColor = Color.FromArgb(145, 169, 197),
                Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft,
                AutoSize = true, Margin = new Padding(0)
            }, 0, 0);
            fileLabel = new Label {
                Text = "Untitled.astra", Font = new Font("Segoe UI", 8.5F),
                ForeColor = Color.FromArgb(151, 174, 200), AutoSize = false,
                Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleRight,
                AutoEllipsis = true, Padding = new Padding(6, 0, 8, 0), Margin = new Padding(0)
            };
            sourceBar.Controls.Add(fileLabel, 1, 0);
            editorLayout.Controls.Add(sourceBar, 0, 0);

            var editorSurface = new Panel {
                Dock = DockStyle.Fill, BackColor = Color.FromArgb(11, 19, 32),
                Padding = new Padding(0, 8, 10, 8), Margin = new Padding(0)
            };
            editor = new CodeEditor {
                Dock = DockStyle.Fill, BorderStyle = BorderStyle.None, AcceptsTab = true,
                WordWrap = false, Font = new Font("Consolas", 12.5F),
                BackColor = Color.FromArgb(11, 19, 32), ForeColor = Color.FromArgb(226, 236, 247),
                DetectUrls = false, HideSelection = false,
                ScrollBars = RichTextBoxScrollBars.Both, TabStop = true, Margin = new Padding(0)
            };
            gutter = new LineNumberGutter(editor);
            editorSurface.Controls.Add(editor);
            editorSurface.Controls.Add(gutter);
            editorLayout.Controls.Add(editorSurface, 0, 1);
            split.Panel1.Controls.Add(editorLayout);

            var outputLayout = new TableLayoutPanel {
                Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 2,
                BackColor = Color.FromArgb(10, 17, 29), Margin = new Padding(0)
            };
            outputLayout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            outputLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 38F));
            outputLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));

            var outputBar = new TableLayoutPanel {
                Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 1,
                BackColor = Color.FromArgb(18, 31, 50), Margin = new Padding(0),
                Padding = new Padding(16, 0, 12, 0)
            };
            outputBar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            outputBar.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 116F));
            outputBar.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            outputBar.Controls.Add(new Label {
                Text = Ui("output"), Tag = "output",
                Font = new Font("Segoe UI Semibold", 8F, FontStyle.Bold),
                ForeColor = Color.FromArgb(151, 174, 201),
                Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft,
                AutoSize = true, Margin = new Padding(0)
            }, 0, 0);
            var clearOutputButton = new Button {
                Text = Ui("clear"), Tag = "clearOutput",
                Dock = DockStyle.Fill, FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(24, 41, 62), ForeColor = Color.FromArgb(165, 184, 206),
                Font = new Font("Segoe UI", 8F), Cursor = Cursors.Hand,
                Margin = new Padding(5, 6, 0, 6)
            };
            clearOutputButton.FlatAppearance.BorderColor = Color.FromArgb(45, 63, 85);
            clearOutputButton.FlatAppearance.MouseOverBackColor = Color.FromArgb(35, 54, 78);
            clearOutputButton.Click += delegate {
                output.Clear();
                SetStatus(Ui("outputCleared"), "neutral");
            };
            shortcutTips.SetToolTip(clearOutputButton, Ui("clearOutput"));
            outputBar.Controls.Add(clearOutputButton, 1, 0);
            outputLayout.Controls.Add(outputBar, 0, 0);

            output = new RichTextBox {
                Dock = DockStyle.Fill, ReadOnly = true, BorderStyle = BorderStyle.None,
                BackColor = Color.FromArgb(9, 15, 25), ForeColor = Color.FromArgb(211, 225, 241),
                Font = new Font("Consolas", 10.5F), DetectUrls = false, WordWrap = false,
                ScrollBars = RichTextBoxScrollBars.Both, Margin = new Padding(0),
                HideSelection = false
            };
            outputLayout.Controls.Add(output, 0, 1);
            split.Panel2.Controls.Add(outputLayout);

            workspaceSplit.Panel2.Controls.Add(split);
            root.Controls.Add(workspaceSplit, 0, 2);

            var statusBar = new TableLayoutPanel {
                Dock = DockStyle.Fill, ColumnCount = 3, RowCount = 1,
                BackColor = Color.FromArgb(16, 27, 44), Margin = new Padding(0),
                Padding = new Padding(0, 0, 4, 0)
            };
            statusBar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            statusBar.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 220F));
            statusBar.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 142F));
            statusBar.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            status = new Label {
                Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft,
                Padding = new Padding(15, 0, 8, 0), ForeColor = Color.FromArgb(153, 174, 198),
                Text = Ui("ready"), AutoEllipsis = true
            };
            var shortcutStatus = new Label {
                Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter,
                ForeColor = Color.FromArgb(119, 143, 171), Font = new Font("Segoe UI", 8F),
                Text = Ui("shortcuts"), Tag = "shortcuts", AutoEllipsis = true
            };
            cursorStatus = new Label {
                Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleRight,
                Padding = new Padding(0, 0, 12, 0), ForeColor = Color.FromArgb(155, 178, 202),
                Text = "Ln 1, Col 1", AutoEllipsis = true
            };
            statusBar.Controls.Add(status, 0, 0);
            statusBar.Controls.Add(shortcutStatus, 1, 0);
            statusBar.Controls.Add(cursorStatus, 2, 0);
            root.Controls.Add(statusBar, 0, 3);

            highlightTimer = new Timer { Interval = 140 };
            highlightTimer.Tick += delegate { highlightTimer.Stop(); HighlightSyntax(); };

            editor.Text = StarterCode;
            dirty = false;
            currentFile = null;
            UpdateTitle();
            UpdateCaretPosition();
            ApplyLanguage();
            PopulateExampleList();
            UpdateExampleSelection();

            editor.TextChanged += delegate {
                if (!loading) { dirty = true; UpdateTitle(); }
                highlightTimer.Stop();
                highlightTimer.Start();
                gutter.Invalidate();
            };
            editor.SelectionChanged += delegate { UpdateCaretPosition(); };
            editor.ViewChanged += delegate { gutter.Invalidate(); };
            editor.KeyDown += OnEditorKeyDown;

            Shown += delegate {
                // SplitContainer dimensions are valid only after the dock layout is measured.
                ConfigureSplitter(workspaceSplit, 222, 178, 560);
                ConfigureSplitter(split, 438, 190, 118);
                HighlightSyntax();
                AppendOutput(Ui("readyOutput"));
                AppendOutput(Ui("helpOutput"));
                CheckRuntime();
            };
            FormClosing += OnFormClosing;
            KeyDown += OnShortcut;
        }

        private static void ConfigureSplitter(
            SplitContainer container, int preferredDistance, int preferredFirstMinimum, int preferredSecondMinimum)
        {
            if (container == null || container.IsDisposed) return;

            int dimension = container.Orientation == Orientation.Vertical
                ? container.ClientSize.Width
                : container.ClientSize.Height;
            int splitter = Math.Max(1, container.SplitterWidth);

            // SplitContainer is created before its parent lays it out. Its constructor-time
            // size is not the final docked size, so configure distances only after Shown.
            int maximumDistance = dimension - splitter - 25;
            if (maximumDistance < 25)
            {
                // Keep the panel constraints feasible on unusually small display areas.
                container.Panel1MinSize = 1;
                container.Panel2MinSize = 1;
                int fallbackMaximum = Math.Max(1, dimension - splitter - 1);
                container.SplitterDistance = Math.Min(Math.Max(1, dimension / 2), fallbackMaximum);
                return;
            }

            int distance = Math.Max(25, Math.Min(preferredDistance, maximumDistance));
            // Both panels still have the default 25px minimum at this point.
            container.SplitterDistance = distance;

            // Reduce requested minima when display scaling or screen size leaves less room.
            int firstMinimum = Math.Max(25, Math.Min(preferredFirstMinimum, distance));
            int secondCapacity = dimension - distance - splitter;
            int secondMinimum = Math.Max(25, Math.Min(preferredSecondMinimum, secondCapacity));
            container.Panel1MinSize = firstMinimum;
            container.Panel2MinSize = secondMinimum;
        }

        private void LayoutToolbarButtons()
        {
            if (toolbar == null) return;
            foreach (Control control in toolbar.Controls)
            {
                Button button = control as Button;
                if (button == null) continue;

                string key = button.Tag as string;
                int minimum = key == "saveAs" ? 112 :
                    (key == "run" || key == "check" ? 96 : 72);
                int measured = TextRenderer.MeasureText(
                    button.Text, button.Font, Size.Empty, TextFormatFlags.NoPadding).Width;
                button.Width = Math.Max(minimum, measured + 32);
                button.Height = 36;
            }
            toolbar.PerformLayout();
        }

        private Button AddButton(FlowLayoutPanel panel, string caption, int width, EventHandler handler)
        {
            var button = new Button {
                Text = caption, Width = width, Height = 34,
                Margin = new Padding(3, 0, 5, 0), FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(27, 44, 65), ForeColor = Color.FromArgb(224, 235, 247),
                Font = new Font("Segoe UI", 9F), Cursor = Cursors.Hand
            };
            button.FlatAppearance.BorderColor = Color.FromArgb(49, 68, 91);
            button.FlatAppearance.MouseOverBackColor = Color.FromArgb(38, 59, 84);
            button.Click += handler;
            panel.Controls.Add(button);
            return button;
        }

        private void OnEditorKeyDown(object sender, KeyEventArgs e)
        {
            if (e.KeyCode != Keys.Enter || e.Control || e.Alt) return;
            int caret = editor.SelectionStart;
            int lineStart = caret <= 0 || editor.Text.Length == 0 ? -1 : editor.Text.LastIndexOf('\n', Math.Min(caret - 1, editor.Text.Length - 1));
            lineStart = lineStart < 0 ? 0 : lineStart + 1;
            string beforeCaret = editor.Text.Substring(lineStart, caret - lineStart);
            string indent = Regex.Match(beforeCaret, @"^[ \t]*").Value;
            string trimmed = beforeCaret.TrimEnd();
            bool opensBlock = Regex.IsMatch(trimmed, @"\b(then|do)$") ||
                Regex.IsMatch(trimmed, @"^(fn|class)\b") || trimmed == "try" ||
                trimmed == "else" || trimmed.StartsWith("catch ", StringComparison.Ordinal) ||
                trimmed == "finally";
            if (opensBlock) indent += "  ";
            editor.SelectedText = Environment.NewLine + indent;
            e.SuppressKeyPress = true;
            e.Handled = true;
        }

        private void HighlightSyntax()
        {
            if (editor.IsDisposed || !editor.IsHandleCreated) return;
            int selectionStart = editor.SelectionStart;
            int selectionLength = editor.SelectionLength;
            int firstVisibleLine = (int)SendMessage(editor.Handle, EM_GETFIRSTVISIBLELINE, IntPtr.Zero, IntPtr.Zero);
            string source = editor.Text;
            SendMessage(editor.Handle, WM_SETREDRAW, new IntPtr(0), IntPtr.Zero);
            try
            {
                editor.Select(0, editor.TextLength);
                editor.SelectionColor = Color.FromArgb(219, 232, 246);
                foreach (Match match in SyntaxTokens.Matches(source))
                {
                    Color tokenColor = Color.FromArgb(219, 232, 246);
                    if (match.Groups["comment"].Success) tokenColor = Color.FromArgb(119, 139, 161);
                    else if (match.Groups["string"].Success) tokenColor = Color.FromArgb(145, 221, 174);
                    else if (match.Groups["number"].Success) tokenColor = Color.FromArgb(239, 188, 111);
                    else if (match.Groups["keyword"].Success) tokenColor = Color.FromArgb(196, 166, 246);
                    else if (match.Groups["builtin"].Success) tokenColor = Color.FromArgb(134, 187, 255);
                    else if (match.Groups["type"].Success) tokenColor = Color.FromArgb(104, 218, 224);
                    editor.Select(match.Index, match.Length);
                    editor.SelectionColor = tokenColor;
                }
                editor.Select(Math.Min(selectionStart, editor.TextLength),
                    Math.Min(selectionLength, Math.Max(0, editor.TextLength - selectionStart)));
            }
            finally
            {
                SendMessage(editor.Handle, WM_SETREDRAW, new IntPtr(1), IntPtr.Zero);
                int nowVisibleLine = (int)SendMessage(editor.Handle, EM_GETFIRSTVISIBLELINE, IntPtr.Zero, IntPtr.Zero);
                int scrollDelta = firstVisibleLine - nowVisibleLine;
                if (scrollDelta != 0) SendMessage(editor.Handle, EM_LINESCROLL, IntPtr.Zero, new IntPtr(scrollDelta));
                editor.Invalidate();
                gutter.Invalidate();
            }
        }

        private void UpdateCaretPosition()
        {
            if (editor == null || cursorStatus == null) return;
            int line = editor.GetLineFromCharIndex(editor.SelectionStart);
            int lineStart = editor.GetFirstCharIndexFromLine(line);
            int column = lineStart < 0 ? 1 : editor.SelectionStart - lineStart + 1;
            cursorStatus.Text = japanese
                ? "行 " + (line + 1) + "、列 " + column
                : "Ln " + (line + 1) + ", Col " + column;
        }

        private Button AddButton(FlowLayoutPanel panel, string caption, EventHandler handler)
        {
            var button = new Button {
                Text = caption,
                Width = 88,
                Height = 34,
                Margin = new Padding(3, 0, 3, 0),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(27, 44, 65),
                ForeColor = Color.FromArgb(224, 235, 247),
                Cursor = Cursors.Hand
            };
            button.FlatAppearance.BorderColor = Color.FromArgb(46, 64, 86);
            button.FlatAppearance.MouseOverBackColor = Color.FromArgb(34, 53, 77);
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
            fileLabel.Text = (dirty ? "● " : "") + name;
            fileLabel.ForeColor = dirty ? Color.FromArgb(91, 220, 235) : Color.FromArgb(151, 174, 200);
            saveButton.Enabled = dirty;
            UpdateExampleSelection();
        }

        private bool ConfirmDiscard()
        {
            if (!dirty) return true;
            DialogResult answer = MessageBox.Show(this, Ui("savePrompt"), Ui("saveTitle"),
                MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question, MessageBoxDefaultButton.Button1);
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
            UpdateExampleSelection();
            SetStatus(Ui("newFile"), "neutral");
        }

        private void OpenFile(object sender, EventArgs e)
        {
            using (var dialog = new OpenFileDialog())
            {
                dialog.Title = Ui("openDialogTitle");
                dialog.Filter = Ui("fileFilter");
                dialog.CheckFileExists = true;
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                if (!ConfirmDiscard()) return;
                LoadFile(dialog.FileName);
            }
        }

        private void LoadFile(string path)
        {
            try
            {
                loading = true;
                editor.Text = File.ReadAllText(path, Encoding.UTF8);
                loading = false;
                currentFile = path;
                dirty = false;
                UpdateTitle();
                UpdateExampleSelection();
                SetStatus(Ui("opened") + Path.GetFileName(currentFile), "success");
            }
            catch (Exception ex)
            {
                loading = false;
                MessageBox.Show(this, ex.Message, Ui("openFailed"), MessageBoxButtons.OK, MessageBoxIcon.Error);
                SetStatus(Ui("openFailed"), "error");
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
                dialog.Title = Ui("saveDialogTitle");
                dialog.Filter = Ui("fileFilter");
                dialog.DefaultExt = "astra";
                dialog.AddExtension = true;
                if (!String.IsNullOrEmpty(currentFile)) dialog.FileName = Path.GetFileName(currentFile);
                else dialog.FileName = "program.astra";
                if (dialog.ShowDialog(this) != DialogResult.OK) return false;
                string previousFile = currentFile;
                currentFile = dialog.FileName;
                if (WriteCurrentFile()) return true;
                currentFile = previousFile;
                UpdateTitle();
                return false;
            }
        }

        private bool WriteCurrentFile()
        {
            try
            {
                File.WriteAllText(currentFile, editor.Text, new UTF8Encoding(false));
                dirty = false;
                UpdateTitle();
                UpdateExampleSelection();
                SetStatus(Ui("saved") + Path.GetFileName(currentFile), "success");
                return true;
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, ex.Message, Ui("saveFailed"), MessageBoxButtons.OK, MessageBoxIcon.Error);
                return false;
            }
        }

        private void SetStatus(string message, string tone)
        {
            if (status == null) return;
            status.Text = message;
            switch (tone)
            {
                case "success": status.ForeColor = Color.FromArgb(108, 217, 166); break;
                case "warning": status.ForeColor = Color.FromArgb(240, 194, 111); break;
                case "error": status.ForeColor = Color.FromArgb(255, 139, 151); break;
                case "active": status.ForeColor = Color.FromArgb(91, 210, 229); break;
                default: status.ForeColor = Color.FromArgb(153, 174, 198); break;
            }
        }

        private void PopulateExampleList()
        {
            if (exampleList == null) return;
            exampleList.SuspendLayout();
            exampleList.Controls.Clear();

            string folder = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "examples");
            if (!Directory.Exists(folder))
            {
                var missing = new Label {
                    Text = Ui("noExamples"), AutoSize = false, Width = Math.Max(130, exampleList.ClientSize.Width - 24),
                    Height = 48, ForeColor = Color.FromArgb(127, 149, 174),
                    Font = new Font("Segoe UI", 8.5F), Padding = new Padding(8, 8, 8, 0)
                };
                exampleList.Controls.Add(missing);
                exampleList.ResumeLayout();
                return;
            }

            string[] files = Directory.GetFiles(folder, "*.astra", SearchOption.TopDirectoryOnly);
            Array.Sort(files, StringComparer.OrdinalIgnoreCase);
            if (files.Length == 0)
            {
                var empty = new Label {
                    Text = Ui("noExamples"), AutoSize = false, Width = Math.Max(130, exampleList.ClientSize.Width - 24),
                    Height = 48, ForeColor = Color.FromArgb(127, 149, 174),
                    Font = new Font("Segoe UI", 8.5F), Padding = new Padding(8, 8, 8, 0)
                };
                exampleList.Controls.Add(empty);
                exampleList.ResumeLayout();
                return;
            }

            foreach (string file in files)
            {
                var item = new Button {
                    Text = "  " + Path.GetFileName(file), Tag = file,
                    Width = Math.Max(130, exampleList.ClientSize.Width - 30), Height = 34,
                    TextAlign = ContentAlignment.MiddleLeft, FlatStyle = FlatStyle.Flat,
                    BackColor = Color.FromArgb(17, 29, 46), ForeColor = Color.FromArgb(190, 207, 226),
                    Font = new Font("Segoe UI", 8.5F), Cursor = Cursors.Hand,
                    Margin = new Padding(2, 3, 2, 3), AutoEllipsis = true
                };
                item.FlatAppearance.BorderSize = 0;
                item.FlatAppearance.MouseOverBackColor = Color.FromArgb(26, 46, 69);
                shortcutTips.SetToolTip(item, Path.GetFileName(file));
                item.Click += delegate {
                    if (!ConfirmDiscard()) return;
                    LoadFile(file);
                };
                exampleList.Controls.Add(item);
            }
            exampleList.ResumeLayout();
            UpdateExampleSelection();
        }

        private void UpdateExampleSelection()
        {
            if (exampleList == null) return;
            foreach (Control control in exampleList.Controls)
            {
                Button item = control as Button;
                if (item == null) continue;
                string path = item.Tag as string;
                bool selected = !String.IsNullOrEmpty(path) && !String.IsNullOrEmpty(currentFile) &&
                    String.Equals(Path.GetFullPath(path), Path.GetFullPath(currentFile), StringComparison.OrdinalIgnoreCase);
                item.BackColor = selected ? Color.FromArgb(28, 59, 83) : Color.FromArgb(17, 29, 46);
                item.ForeColor = selected ? Color.FromArgb(102, 222, 235) : Color.FromArgb(190, 207, 226);
                item.FlatAppearance.MouseOverBackColor = selected
                    ? Color.FromArgb(34, 68, 92) : Color.FromArgb(26, 46, 69);
            }
        }

        private string GetNodeExecutable()
        {
            string bundled = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "runtime", "node.exe");
            return File.Exists(bundled) ? bundled : "node.exe";
        }

        private void CheckRuntime()
        {
            try
            {
                var info = new ProcessStartInfo(GetNodeExecutable(), "--version");
                info.UseShellExecute = false;
                info.CreateNoWindow = true;
                info.RedirectStandardOutput = true;
                info.RedirectStandardError = true;
                info.RedirectStandardInput = command == "debug";
                info.RedirectStandardInput = command == "debug";
                using (var process = Process.Start(info))
                {
                    string version = process.StandardOutput.ReadToEnd().Trim();
                    process.WaitForExit();
                    if (process.ExitCode == 0)
                    {
                        nodeMissingReported = false;
                        SetStatus(Ui("nodeDetected") + version, "success");
                        AppendOutput(Ui("runtimeLine") + version);
                    }
                    else SetStatus(Ui("nodeCheckFailed"), "warning");
                }
            }
            catch
            {
                ReportNodeRuntimeMissing();
            }
        }

        private void ReportNodeRuntimeMissing()
        {
            SetStatus(Ui("nodeNotFound"), "warning");
            if (nodeMissingReported) return;
            AppendOutput(Ui("nodeNotFoundOutput"));
            nodeMissingReported = true;
        }

        private void StartAstraCommand(string command)
        {
            if (activeProcess != null)
            {
                MessageBox.Show(this, Ui("processRunning"), "ASTRA", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }

            string cliPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "bin", "astra.js");
            if (!File.Exists(cliPath))
            {
                MessageBox.Show(this, Ui("runtimeNotFound"), Ui("appTitle"), MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }

            string executionFile = currentFile;
            string executionDirectory = AppDomain.CurrentDomain.BaseDirectory;
            bool useTemporaryFile = String.IsNullOrEmpty(currentFile) || dirty ||
                !File.Exists(currentFile);

            try
            {
                if (!String.IsNullOrEmpty(currentFile))
                {
                    string sourceDirectory = Path.GetDirectoryName(Path.GetFullPath(currentFile));
                    if (!String.IsNullOrEmpty(sourceDirectory) && Directory.Exists(sourceDirectory))
                        executionDirectory = sourceDirectory;
                }

                if (useTemporaryFile)
                {
                    string sourceName = String.IsNullOrEmpty(currentFile)
                        ? "untitled"
                        : Path.GetFileNameWithoutExtension(currentFile);
                    string temporaryName = "." + sourceName + ".unsaved-" +
                        Guid.NewGuid().ToString("N") + ".astra";
                    executionFile = Path.Combine(executionDirectory, temporaryName);

                    // Run the exact editor buffer without writing to the user's source file.
                    // Keeping this temporary file beside an opened source preserves relative imports.
                    activeTemporaryRunFile = executionFile;
                    File.WriteAllText(executionFile, editor.Text, new UTF8Encoding(false));
                }

                output.Clear();
                AppendOutput("> astra " + command + " " +
                    (useTemporaryFile ? Ui("unsavedBuffer") : QuoteArgument(executionFile)));
                if (useTemporaryFile) AppendOutput(Ui("temporaryRunInfo"));

                var info = new ProcessStartInfo();
                info.FileName = GetNodeExecutable();
                info.Arguments = QuoteArgument(cliPath) + " " + command + " " + QuoteArgument(executionFile);
                info.WorkingDirectory = executionDirectory;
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
                                SetDebuggerControls(false);
                                SetStatus(exitCode == 0 ? Ui("finished") : Ui("finishedError") + exitCode + ")",
                                    exitCode == 0 ? "success" : "error");
                                AppendOutput(Ui("processExited") + exitCode + "]");
                                CleanupTemporaryRunFile();
                                process.Dispose();
                            });
                        }
                        catch (InvalidOperationException)
                        {
                            CleanupTemporaryRunFile();
                            process.Dispose();
                        }
                    }
                    else
                    {
                        CleanupTemporaryRunFile();
                        process.Dispose();
                    }
                };

                activeProcess = process;
                SetBusy(true);
                SetStatus(command == "run" ? Ui("running") : Ui("checking"), "active");
                if (!process.Start()) throw new InvalidOperationException("Could not start Node.js.");
                process.BeginOutputReadLine();
                process.BeginErrorReadLine();
                if (command == "debug") SetDebuggerControls(true);
            }
            catch (Exception ex)
            {
                if (activeProcess != null) { activeProcess.Dispose(); activeProcess = null; }
                CleanupTemporaryRunFile();
                SetBusy(false);
                if (ex is System.ComponentModel.Win32Exception || ex is FileNotFoundException)
                {
                    ReportNodeRuntimeMissing();
                }
                else
                {
                    SetStatus(Ui("couldNotStart"), "error");
                    AppendOutput(Ui("launcherError") + ex.Message);
                    MessageBox.Show(this, ex.Message, Ui("appTitle"),
                        MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            }
        }

        private void CleanupTemporaryRunFile()
        {
            string path = activeTemporaryRunFile;
            activeTemporaryRunFile = null;
            if (String.IsNullOrEmpty(path)) return;

            try
            {
                if (File.Exists(path)) File.Delete(path);
            }
            catch (Exception ex)
            {
                AppendOutput(Ui("temporaryCleanupFailed") + ex.Message);
            }
        }

        internal bool RunUnsavedExecutionSmokeTest()
        {
            currentFile = null;
            editor.Text = "speak \"UNSAVED_RUN_OK\"";
            dirty = true;
            UpdateTitle();
            int temporaryFilesBefore = Directory.GetFiles(
                AppDomain.CurrentDomain.BaseDirectory, ".untitled.unsaved-*.astra").Length;

            StartAstraCommand("run");
            bool runPassed = WaitForUnsavedCommand("UNSAVED_RUN_OK");
            bool runKeptBuffer = dirty && currentFile == null &&
                String.IsNullOrEmpty(activeTemporaryRunFile);

            bool checkPassed = false;
            if (runPassed && runKeptBuffer)
            {
                StartAstraCommand("check");
                checkPassed = WaitForUnsavedCommand("Syntax and types OK:");
            }
            bool checkKeptBuffer = dirty && currentFile == null &&
                String.IsNullOrEmpty(activeTemporaryRunFile);

            if (activeProcess != null)
            {
                try
                {
                    if (!activeProcess.HasExited) activeProcess.Kill();
                    activeProcess.WaitForExit(2000);
                }
                catch { }
                activeProcess.Dispose();
                activeProcess = null;
                CleanupTemporaryRunFile();
                SetBusy(false);
            }

            int temporaryFilesAfter = Directory.GetFiles(
                AppDomain.CurrentDomain.BaseDirectory, ".untitled.unsaved-*.astra").Length;
            bool passed = runPassed && runKeptBuffer && checkPassed &&
                checkKeptBuffer && temporaryFilesBefore == temporaryFilesAfter;

            // The smoke-test form is closed immediately afterwards; avoid a test-only
            // unsaved-changes dialog after checking that neither command saved the buffer.
            dirty = false;
            UpdateTitle();
            return passed;
        }

        private bool WaitForUnsavedCommand(string expectedOutput)
        {
            if (activeProcess == null) return false;
            var stopwatch = Stopwatch.StartNew();
            while (stopwatch.ElapsedMilliseconds < 15000 &&
                (activeProcess != null ||
                 output.Text.IndexOf(expectedOutput, StringComparison.Ordinal) < 0))
            {
                Application.DoEvents();
                System.Threading.Thread.Sleep(15);
            }
            Application.DoEvents();
            return activeProcess == null &&
                output.Text.IndexOf(expectedOutput, StringComparison.Ordinal) >= 0 &&
                status.Text == Ui("finished");
        }

        private static string QuoteArgument(string value)
        {
            return "\"" + value.Replace("\"", "\\\"") + "\"";
        }

        private void SetBusy(bool busy)
        {
            runButton.Enabled = !busy;
            checkButton.Enabled = !busy;
            debugButton.Enabled = !busy;
        }

        private void SetDebuggerControls(bool enabled)
        {
            debugWaiting = enabled;
            stepButton.Enabled = enabled;
            overButton.Enabled = enabled;
            continueButton.Enabled = enabled;
            debuggerCommandInput.Enabled = enabled;
        }

        private void SendDebuggerCommand(string command)
        {
            if (!debugWaiting || activeProcess == null || activeProcess.HasExited) return;
            try
            {
                activeProcess.StandardInput.WriteLine(command ?? "");
                activeProcess.StandardInput.Flush();
                if (command == "c" || command == "n" || command == "s")
                    SetStatus("debug: " + command, "active");
            }
            catch (Exception ex)
            {
                AppendOutput("[Debugger input error] " + ex.Message);
            }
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

        private string Ui(string key)
        {
            if (!japanese)
            {
                switch (key)
                {
                    case "subtitle": return "A focused programming workspace";
                    case "workspace": return "WORKSPACE";
                    case "examples": return "EXAMPLES";
                    case "noExamples": return "No .astra examples found.";
                    case "clear": return "Clear output";
                    case "clearOutput": return "Clear output";
                    case "outputCleared": return "Output cleared";
                    case "brandMeta": return "EDITOR  /  .ASTRA";
                    case "shortcuts": return "F5 Run  ·  Ctrl+F5 Check";
                    case "runtimeLine": return "Runtime: Node.js ";
                    case "unsavedBuffer": return "(unsaved editor buffer)";
                    case "temporaryRunInfo": return "[INFO] Running current editor contents without saving the source file.";
                    case "temporaryCleanupFailed": return "[WARN] Could not remove temporary source: ";
                    case "new": return "New";
                    case "open": return "Open";
                    case "save": return "Save";
                    case "saveAs": return "Save As";
                    case "run": return "▶  Run";
                    case "check": return "✓  Check";
                    case "debug": return "◉  Debug";
                    case "step": return "Step";
                    case "over": return "Over";
                    case "continue": return "Continue";
                    case "source": return "SOURCE";
                    case "output": return "OUTPUT";
                    case "ready": return "Ready";
                    case "readyOutput": return "ASTRA IDE ready.";
                    case "helpOutput": return "Open or write a .astra program, then press F5 to run.";
                    case "savePrompt": return "This file has unsaved changes. Save them before continuing?";
                    case "saveBeforeRun": return "The current file has unsaved changes. Save before running or checking?";
                    case "saveTitle": return "Save changes";
                    case "newFile": return "New file";
                    case "openDialogTitle": return "Open ASTRA source";
                    case "saveDialogTitle": return "Save ASTRA program";
                    case "fileFilter": return "ASTRA source (*.astra)|*.astra|All files (*.*)|*.*";
                    case "opened": return "Opened ";
                    case "saved": return "Saved ";
                    case "openFailed": return "Could not open file";
                    case "saveFailed": return "Could not save file";
                    case "nodeDetected": return "Node.js ";
                    case "nodeCheckFailed": return "Node.js check failed";
                    case "nodeNotFound": return "Node.js not found";
                    case "nodeNotFoundOutput": return "Node.js 18 or later was not found on PATH.";
                    case "processRunning": return "An ASTRA process is already running.";
                    case "saveFirst": return "Save your ASTRA program first.";
                    case "runtimeNotFound": return "ASTRA runtime not found. Keep this application beside the bin and src folders.";
                    case "finished": return "Finished successfully";
                    case "finishedError": return "Finished with errors (exit ";
                    case "processExited": return "[Process exited with code ";
                    case "running": return "Running...";
                    case "checking": return "Checking...";
                    case "couldNotStart": return "Could not start";
                    case "launcherError": return "Launcher error: ";
                    case "appTitle": return "ASTRA IDE";
                    default: return key;
                }
            }
            switch (key)
            {
                case "subtitle": return "コードに集中できる開発環境";
                case "workspace": return "ワークスペース";
                case "examples": return "サンプル";
                case "noExamples": return "サンプルファイルが見つかりません。";
                case "clear": return "出力をクリア";
                case "clearOutput": return "出力をクリア";
                case "outputCleared": return "出力を消去しました";
                case "brandMeta": return "エディター  /  .ASTRA";
                case "shortcuts": return "F5 実行  ·  Ctrl+F5 検査";
                case "runtimeLine": return "実行環境：Node.js ";
                case "unsavedBuffer": return "（未保存のエディター内容）";
                case "temporaryRunInfo": return "［情報］現在の編集内容を保存せずに実行します。元のソースファイルは変更しません。";
                case "temporaryCleanupFailed": return "［警告］一時ソースを削除できませんでした：";
                case "new": return "新規";
                case "open": return "開く";
                case "save": return "保存";
                case "saveAs": return "名前を付けて保存";
                case "run": return "▶  実行";
                case "check": return "✓  検査";
                case "debug": return "◉  デバッグ";
                case "step": return "ステップ";
                case "over": return "オーバー";
                case "continue": return "続行";
                case "source": return "ソースコード";
                case "output": return "実行結果";
                case "ready": return "待機中";
                case "readyOutput": return "ASTRA IDEを起動しました。";
                case "helpOutput": return "「開く」から.astraファイルを選択するか、コードを入力してF5で実行します。";
                case "savePrompt": return "未保存の変更があります。続行する前に保存しますか？";
                case "saveBeforeRun": return "現在のファイルに未保存の変更があります。保存してから実行・検査しますか？";
                case "saveTitle": return "変更を保存";
                case "newFile": return "新しいファイル";
                case "openDialogTitle": return "ASTRAソースを開く";
                case "saveDialogTitle": return "ASTRAプログラムを保存";
                case "fileFilter": return "ASTRAソース (*.astra)|*.astra|すべてのファイル (*.*)|*.*";
                case "opened": return "開きました：";
                case "saved": return "保存しました：";
                case "openFailed": return "ファイルを開けません";
                case "saveFailed": return "ファイルを保存できません";
                case "nodeDetected": return "Node.jsを検出しました：";
                case "nodeCheckFailed": return "Node.jsの確認に失敗しました";
                case "nodeNotFound": return "Node.jsが見つかりません";
                case "nodeNotFoundOutput": return "Node.js 18以降がPATHに見つかりません。Node.jsをインストールしてください。";
                case "processRunning": return "ASTRAのプログラムを実行中です。終了してから再度お試しください。";
                case "saveFirst": return "先にASTRAプログラムを保存してください。";
                case "runtimeNotFound": return "ASTRAの実行ファイルが見つかりません。アプリをbinおよびsrcフォルダーと同じ場所に置いてください。";
                case "finished": return "正常に終了しました";
                case "finishedError": return "エラー終了（終了コード：";
                case "processExited": return "[終了コード：";
                case "running": return "実行中…";
                case "checking": return "検査中…";
                case "couldNotStart": return "起動できませんでした";
                case "launcherError": return "ランチャーエラー：";
                case "appTitle": return "ASTRA IDE";
                default: return key;
            }
        }

        private static string LanguagePreferencePath()
        {
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ASTRA", "language.txt");
        }

        private static bool ReadJapanesePreference()
        {
            try { return File.Exists(LanguagePreferencePath()) && File.ReadAllText(LanguagePreferencePath()).Trim() == "ja"; }
            catch { return false; }
        }

        private void SaveJapanesePreference()
        {
            try
            {
                string directory = Path.GetDirectoryName(LanguagePreferencePath());
                Directory.CreateDirectory(directory);
                File.WriteAllText(LanguagePreferencePath(), japanese ? "ja" : "en", new UTF8Encoding(false));
            }
            catch { }
        }

        private void ApplyLanguage()
        {
            ApplyLanguageToControls(this);
            LayoutToolbarButtons();
            UpdateTitle();
            UpdateCaretPosition();
        }

        private void ApplyLanguageToControls(Control parent)
        {
            foreach (Control control in parent.Controls)
            {
                string key = control.Tag as string;
                if (!String.IsNullOrEmpty(key)) control.Text = Ui(key);
                ApplyLanguageToControls(control);
            }
        }

        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            if (!ConfirmDiscard()) { e.Cancel = true; return; }
            if (activeProcess != null)
            {
                try
                {
                    if (!activeProcess.HasExited) activeProcess.Kill();
                    activeProcess.WaitForExit(2000);
                }
                catch { }
                activeProcess.Dispose();
                activeProcess = null;
            }
            CleanupTemporaryRunFile();
        }
    }
}