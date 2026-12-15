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
        private static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new LauncherForm());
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
            Width = 48;
            Dock = DockStyle.Left;
            BackColor = Color.FromArgb(15, 26, 42);
            ForeColor = Color.FromArgb(117, 136, 160);
            Font = new Font("Consolas", 9.5F);
            numberBrush = new SolidBrush(ForeColor);
            dividerPen = new Pen(Color.FromArgb(36, 52, 72));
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
        private string currentFile;
        private bool dirty;
        private Process activeProcess;
        private bool loading;
        private readonly Timer highlightTimer;
        private readonly ComboBox languageSelector;
        private readonly ToolTip shortcutTips;
        private bool japanese;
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
            try { Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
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
                BackColor = BackColor, Margin = new Padding(0), Padding = new Padding(0)
            };
            root.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            root.RowStyles.Add(new RowStyle(SizeType.Absolute, 58F));
            root.RowStyles.Add(new RowStyle(SizeType.Absolute, 46F));
            root.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            root.RowStyles.Add(new RowStyle(SizeType.Absolute, 28F));
            Controls.Add(root);

            var header = new TableLayoutPanel {
                Dock = DockStyle.Fill, ColumnCount = 3, RowCount = 1,
                BackColor = Color.FromArgb(17, 27, 43), Margin = new Padding(0),
                Padding = new Padding(18, 0, 16, 0)
            };
            header.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            header.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 194F));
            header.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 136F));
            header.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            var brand = new Panel { Dock = DockStyle.Fill, BackColor = Color.FromArgb(17, 27, 43), Margin = new Padding(0) };
            brand.Controls.Add(new Panel { Dock = DockStyle.Left, Width = 5, BackColor = Color.FromArgb(91, 220, 235) });
            brand.Controls.Add(new Label {
                Text = "ASTRA", Font = new Font("Segoe UI Semibold", 20F, FontStyle.Bold),
                ForeColor = Color.FromArgb(234, 245, 255), AutoSize = true, Location = new Point(21, 5)
            });
            brand.Controls.Add(new Label {
                Text = Ui("subtitle"), Tag = "subtitle",
                ForeColor = Color.FromArgb(143, 161, 181), Font = new Font("Segoe UI", 8.5F),
                AutoSize = true, Location = new Point(23, 34)
            });
            header.Controls.Add(brand, 0, 0);
            var brandMeta = new Label {
                Text = Ui("brandMeta"), Tag = "brandMeta",
                ForeColor = Color.FromArgb(143, 161, 181),
                Font = new Font("Segoe UI Semibold", 8F, FontStyle.Bold),
                Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleRight,
                AutoSize = false, Margin = new Padding(4, 0, 8, 0)
            };
            header.Controls.Add(brandMeta, 1, 0);
            languageSelector = new ComboBox {
                DropDownStyle = ComboBoxStyle.DropDownList, Dock = DockStyle.Fill,
                Font = new Font("Segoe UI", 8.5F), BackColor = Color.FromArgb(22, 36, 56),
                ForeColor = Color.FromArgb(220, 233, 247), FlatStyle = FlatStyle.Flat,
                Margin = new Padding(8, 15, 0, 15)
            };
            languageSelector.Items.AddRange(new object[] { "English", "日本語" });
            languageSelector.SelectedIndex = japanese ? 1 : 0;
            languageSelector.SelectedIndexChanged += delegate {
                japanese = languageSelector.SelectedIndex == 1;
                SaveJapanesePreference();
                ApplyLanguage();
            };
            header.Controls.Add(languageSelector, 2, 0);
            root.Controls.Add(header, 0, 0);

            var toolbar = new FlowLayoutPanel {
                Dock = DockStyle.Fill, Padding = new Padding(12, 7, 8, 5),
                BackColor = Color.FromArgb(14, 24, 40), WrapContents = false, AutoScroll = true, Margin = new Padding(0)
            };
            shortcutTips = new ToolTip { AutoPopDelay = 5000, InitialDelay = 450, ReshowDelay = 120, ShowAlways = true };
            var newButton = AddButton(toolbar, "New", 74, NewFile);
            shortcutTips.SetToolTip(newButton, "Ctrl + N");
            newButton.Tag = "new";
            var openButton = AddButton(toolbar, "Open", 74, OpenFile);
            shortcutTips.SetToolTip(openButton, "Ctrl + O");
            openButton.Tag = "open";
            saveButton = AddButton(toolbar, "Save", 74, delegate { SaveFile(this, EventArgs.Empty); });
            shortcutTips.SetToolTip(saveButton, "Ctrl + S");
            saveButton.Tag = "save";
            var saveAsButton = AddButton(toolbar, "Save As", 86, delegate { SaveFileAs(this, EventArgs.Empty); });
            shortcutTips.SetToolTip(saveAsButton, "Save to a new path");
            saveAsButton.Tag = "saveAs";
            runButton = AddButton(toolbar, "▶  Run", 84, delegate { StartAstraCommand("run"); });
            shortcutTips.SetToolTip(runButton, "F5");
            runButton.Tag = "run";
            runButton.BackColor = Color.FromArgb(40, 132, 159);
            runButton.ForeColor = Color.White;
            runButton.FlatAppearance.BorderColor = Color.FromArgb(40, 132, 159);
            checkButton = AddButton(toolbar, "✓  Check", 88, delegate { StartAstraCommand("check"); });
            shortcutTips.SetToolTip(checkButton, "Ctrl + F5");
            checkButton.Tag = "check";
            root.Controls.Add(toolbar, 0, 1);

            var split = new SplitContainer {
                Dock = DockStyle.Fill, Orientation = Orientation.Horizontal, SplitterDistance = 430,
                SplitterWidth = 6, BackColor = Color.FromArgb(35, 51, 70),
                Panel1MinSize = 180, Panel2MinSize = 110, Margin = new Padding(0)
            };

            var editorLayout = new TableLayoutPanel {
                Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 2,
                BackColor = Color.FromArgb(15, 26, 42), Margin = new Padding(0)
            };
            editorLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 31F));
            editorLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            var sourceBar = new Panel { Dock = DockStyle.Fill, BackColor = Color.FromArgb(21, 36, 58), Margin = new Padding(0) };
            sourceBar.Controls.Add(new Label {
                Text = Ui("source"), Tag = "source", Font = new Font("Segoe UI Semibold", 8F, FontStyle.Bold),
                ForeColor = Color.FromArgb(156, 178, 202), AutoSize = true, Location = new Point(14, 8)
            });
            fileLabel = new Label {
                Text = "Untitled.astra", Font = new Font("Segoe UI", 8.5F),
                ForeColor = Color.FromArgb(145, 166, 190), AutoSize = false,
                Dock = DockStyle.Right, Width = 320, TextAlign = ContentAlignment.MiddleRight,
                AutoEllipsis = true, Padding = new Padding(0, 0, 14, 0)
            };
            sourceBar.Controls.Add(fileLabel);
            editorLayout.Controls.Add(sourceBar, 0, 0);

            var editorSurface = new Panel {
                Dock = DockStyle.Fill, BackColor = Color.FromArgb(15, 26, 42),
                Padding = new Padding(8, 7, 8, 7), Margin = new Padding(0)
            };
            editor = new CodeEditor {
                Dock = DockStyle.Fill, BorderStyle = BorderStyle.None, AcceptsTab = true,
                WordWrap = false, Font = new Font("Consolas", 12F),
                BackColor = Color.FromArgb(12, 21, 35), ForeColor = Color.FromArgb(219, 232, 246),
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
                BackColor = Color.FromArgb(8, 14, 25), Margin = new Padding(0)
            };
            outputLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 31F));
            outputLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            var outputBar = new Panel { Dock = DockStyle.Fill, BackColor = Color.FromArgb(21, 36, 58), Margin = new Padding(0) };
            outputBar.Controls.Add(new Label {
                Text = Ui("output"), Tag = "output", Font = new Font("Segoe UI Semibold", 8F, FontStyle.Bold),
                ForeColor = Color.FromArgb(156, 178, 202), AutoSize = true, Location = new Point(14, 8)
            });
            outputLayout.Controls.Add(outputBar, 0, 0);
            output = new RichTextBox {
                Dock = DockStyle.Fill, ReadOnly = true, BorderStyle = BorderStyle.None,
                BackColor = Color.FromArgb(10, 18, 31), ForeColor = Color.FromArgb(220, 232, 245),
                Font = new Font("Consolas", 10F), DetectUrls = false, WordWrap = false,
                ScrollBars = RichTextBoxScrollBars.Both, Margin = new Padding(0)
            };
            outputLayout.Controls.Add(output, 0, 1);
            split.Panel2.Controls.Add(outputLayout);
            root.Controls.Add(split, 0, 2);

            var statusBar = new TableLayoutPanel {
                Dock = DockStyle.Fill, ColumnCount = 3, RowCount = 1,
                BackColor = Color.FromArgb(17, 27, 43), Margin = new Padding(0)
            };
            statusBar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            statusBar.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 202F));
            statusBar.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 145F));
            statusBar.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            status = new Label {
                Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft,
                Padding = new Padding(14, 0, 8, 0), ForeColor = Color.FromArgb(166, 184, 205),
                Text = Ui("ready"), AutoEllipsis = true
            };
            var shortcutStatus = new Label {
                Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter,
                ForeColor = Color.FromArgb(126, 148, 174), Font = new Font("Segoe UI", 8F),
                Text = Ui("shortcuts"), Tag = "shortcuts", AutoEllipsis = true
            };
            cursorStatus = new Label {
                Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleRight,
                Padding = new Padding(0, 0, 13, 0), ForeColor = Color.FromArgb(145, 166, 190), Text = "Ln 1, Col 1"
            };
            statusBar.Controls.Add(status, 0, 0);
            statusBar.Controls.Add(shortcutStatus, 1, 0);
            statusBar.Controls.Add(cursorStatus, 2, 0);
            root.Controls.Add(statusBar, 0, 3);

            highlightTimer = new Timer { Interval = 140 };
            highlightTimer.Tick += delegate { highlightTimer.Stop(); HighlightSyntax(); };

            editor.Text = StarterCode;
            dirty = true;
            currentFile = null;
            UpdateTitle();
            UpdateCaretPosition();
            ApplyLanguage();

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
                HighlightSyntax();
                AppendOutput(Ui("readyOutput"));
                AppendOutput(Ui("helpOutput"));
                CheckRuntime();
            };
            FormClosing += OnFormClosing;
            KeyDown += OnShortcut;
        }

        private Button AddButton(FlowLayoutPanel panel, string caption, int width, EventHandler handler)
        {
            var button = new Button {
                Text = caption, Width = width, Height = 31,
                Margin = new Padding(3, 0, 4, 0), FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(25, 41, 61), ForeColor = Color.FromArgb(220, 232, 245),
                Font = new Font("Segoe UI", 8.5F), Cursor = Cursors.Hand
            };
            button.FlatAppearance.BorderColor = Color.FromArgb(46, 64, 86);
            button.FlatAppearance.MouseOverBackColor = Color.FromArgb(34, 53, 77);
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
                Height = 31,
                Margin = new Padding(3, 0, 3, 0),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(25, 41, 61),
                ForeColor = Color.FromArgb(220, 232, 245),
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
            fileLabel.ForeColor = dirty ? Color.FromArgb(91, 220, 235) : Color.FromArgb(145, 166, 190);
            saveButton.Enabled = dirty;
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
            status.Text = Ui("newFile");
        }

        private void OpenFile(object sender, EventArgs e)
        {
            if (!ConfirmDiscard()) return;
            using (var dialog = new OpenFileDialog())
            {
                dialog.Title = Ui("openDialogTitle");
                dialog.Filter = Ui("fileFilter");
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
                    status.Text = Ui("opened") + Path.GetFileName(currentFile);
                }
                catch (Exception ex)
                {
                    loading = false;
                    MessageBox.Show(this, ex.Message, Ui("openFailed"), MessageBoxButtons.OK, MessageBoxIcon.Error);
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
                status.Text = Ui("saved") + Path.GetFileName(currentFile);
                return true;
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, ex.Message, Ui("saveFailed"), MessageBoxButtons.OK, MessageBoxIcon.Error);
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
                        status.Text = Ui("nodeDetected") + version;
                        AppendOutput(Ui("runtimeLine") + version);
                    }
                    else status.Text = Ui("nodeCheckFailed");
                }
            }
            catch
            {
                status.Text = Ui("nodeNotFound");
                AppendOutput(Ui("nodeNotFoundOutput"));
            }
        }

        private void StartAstraCommand(string command)
        {
            if (activeProcess != null)
            {
                MessageBox.Show(this, Ui("processRunning"), "ASTRA", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }

            if (String.IsNullOrEmpty(currentFile) || dirty)
            {
                DialogResult saveAnswer = MessageBox.Show(this, Ui("saveBeforeRun"), Ui("saveTitle"),
                    MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button1);
                if (saveAnswer != DialogResult.Yes || !SaveFile(this, EventArgs.Empty)) return;
            }
            if (String.IsNullOrEmpty(currentFile) || !File.Exists(currentFile))
            {
                MessageBox.Show(this, Ui("saveFirst"), Ui("saveTitle"), MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }

            string cliPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "bin", "astra.js");
            if (!File.Exists(cliPath))
            {
                MessageBox.Show(this, Ui("runtimeNotFound"), Ui("appTitle"), MessageBoxButtons.OK, MessageBoxIcon.Error);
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
                                status.Text = exitCode == 0 ? Ui("finished") : Ui("finishedError") + exitCode + ")";
                                AppendOutput(Ui("processExited") + exitCode + "]");
                                process.Dispose();
                            });
                        }
                        catch (InvalidOperationException) { process.Dispose(); }
                    }
                    else process.Dispose();
                };

                activeProcess = process;
                SetBusy(true);
                status.Text = command == "run" ? Ui("running") : Ui("checking");
                if (!process.Start()) throw new InvalidOperationException("Could not start Node.js.");
                process.BeginOutputReadLine();
                process.BeginErrorReadLine();
            }
            catch (Exception ex)
            {
                if (activeProcess != null) { activeProcess.Dispose(); activeProcess = null; }
                SetBusy(false);
                if (ex is System.ComponentModel.Win32Exception || ex is FileNotFoundException)
                {
                    status.Text = Ui("nodeNotFound");
                    AppendOutput(Ui("nodeNotFoundOutput"));
                    MessageBox.Show(this, Ui("nodeNotFoundOutput"), Ui("appTitle"),
                        MessageBoxButtons.OK, MessageBoxIcon.Warning);
                }
                else
                {
                    status.Text = Ui("couldNotStart");
                    AppendOutput(Ui("launcherError") + ex.Message);
                    MessageBox.Show(this, ex.Message, Ui("appTitle"),
                        MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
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

        private string Ui(string key)
        {
            if (!japanese)
            {
                switch (key)
                {
                    case "subtitle": return "A lightweight programming workspace";
                    case "brandMeta": return "EDITOR  /  .ASTRA";
                    case "shortcuts": return "F5 Run  ·  Ctrl+F5 Check";
                    case "runtimeLine": return "Runtime: Node.js ";
                    case "new": return "New";
                    case "open": return "Open";
                    case "save": return "Save";
                    case "saveAs": return "Save As";
                    case "run": return "▶  Run";
                    case "check": return "✓  Check";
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
                case "subtitle": return "軽量なプログラミングワークスペース";
                case "brandMeta": return "エディター  /  .ASTRA";
                case "shortcuts": return "F5 実行  ·  Ctrl+F5 検査";
                case "runtimeLine": return "実行環境：Node.js ";
                case "new": return "新規";
                case "open": return "開く";
                case "save": return "保存";
                case "saveAs": return "名前を付けて保存";
                case "run": return "▶  実行";
                case "check": return "✓  検査";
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
                try { if (!activeProcess.HasExited) activeProcess.Kill(); }
                catch { }
            }
        }
    }
}