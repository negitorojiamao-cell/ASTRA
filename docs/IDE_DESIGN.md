# ASTRA IDE Design System

## Design intent

ASTRA is a desktop code editor. Its primary job is to make this loop legible and fast:

1. Open or create a .astra source file.
2. Edit it in the largest available surface.
3. Run or check it using one obvious primary action.
4. Read the output and process result without losing the source context.

The UI should borrow good information hierarchy from well-designed media and utility apps without borrowing mobile navigation or turning the editor into a card dashboard.

## Reference principles

- UI Pocket's April 2026 YouTube gallery entry is used as a visual-research starting point for clear grouping and media-app hierarchy, not as a screen to reproduce.
- Visual Studio Code's workbench separates the editor, primary sidebar, lower panel and status bar. ASTRA applies a smaller version of that structure: sample workspace, editor, output and status.
- The VS Code status-bar guidance recommends short labels, clear icon metaphors, primary workspace information on the left, secondary context on the right, and restraint in the number of items.
- Microsoft's desktop UX guidance prioritizes likely user tasks, removes redundant controls, and reveals secondary detail only when needed.

## Layout

| Region | Target size | Responsibility |
|---|---:|---|
| Header | 64 px | ASTRA identity, workspace context, language |
| Toolbar | 50 px | New/Open/Save/Save As, Run, Check |
| Workspace sidebar | 222 px initial | Direct access to packaged examples |
| Editor | Flexible, dominant | Source editing, line numbers, syntax colors |
| Output | Flexible lower panel | Runtime stdout/stderr, exit code, Clear |
| Status bar | 32 px | Current state, shortcut hint, line/column |

The main window has a 980×680 minimum size. The header uses a two-column brand block: a mark spanning two rows beside a title and a separate subtitle row. No brand labels are positioned with fixed X/Y coordinates. The language selector occupies its own measured column. The left workspace and editor/output split remain resizable. The toolbar scrolls horizontally on narrow widths; each button width is recalculated from its localized text at the current DPI. The output-clear control has a dedicated 116px column for the full localized label. Long file names and status text are ellipsized to avoid collisions.

## Color tokens

| Token | Hex | Use |
|---|---|---|
| Background | #0A111D | Window background |
| Header | #0F1929 | Top identity surface |
| Toolbar | #131F31 | Action surface |
| Sidebar | #0E1827 | Sample workspace |
| Sidebar hover | #1A2E45 | Hover state |
| Sidebar selected | #1C3B53 | Current sample |
| Editor | #0B1320 | Source canvas |
| Console | #090F19 | Output canvas |
| Border | #1F2F43 | Separators |
| Text | #E2ECF7 | Primary text |
| Muted | #879AB1 | Secondary text |
| Accent | #56DAED | ASTRA cyan accent |
| Success | #6CD9A6 | Successful runtime/save |
| Warning | #F0C26F | Missing runtime / warning |
| Error | #FF8B97 | Failed run / blocking error |
| Active | #5BD2E5 | Running/checking |

Avoid using accent colors for decoration. Color has a semantic job: primary action, selection, or runtime state.

## Typography

- Interface: Segoe UI.
- Source and console: Consolas.
- Brand title: 19 pt; brand mark: 25 pt.
- Toolbar: 9 pt.
- Supporting labels: 8 pt.
- Source editor: 12.5 pt.
- Console: 10.5 pt.

Text hierarchy is created with weight, contrast and spacing, not a large collection of different typefaces.

## Component behavior

### Toolbar

File operations remain grouped together. A single divider separates them from Run and Check. Run is the filled primary action. Check is outlined and secondary. Button widths are measured from the final localized label after language changes, with minimum target widths for the file and execution actions. Tooltips expose keyboard shortcuts without keeping extra labels permanently visible.

### Workspace sidebar

The sidebar reads actual examples/*.astra files from the distribution folder. Selecting an example goes through the existing unsaved-change confirmation and common file-loading path. Arbitrary files remain available through Open. No placeholder navigation items are presented as working features.

### Editor

The source editor remains the largest surface. The line-number gutter has a subtle separator; syntax colors use consistent roles. The current file name stays in a dedicated header region and truncates rather than overlapping controls.

### Run and Check

Run and Check execute the latest editor buffer even when it has not been saved. When the buffer is modified or has no file path, the launcher writes a uniquely named temporary .astra file in the current source directory (or the application directory for an untitled buffer). This keeps relative imports anchored to the source folder. The temporary source is deleted after the child process exits; the original file and dirty-state indicator are not changed.

### Output panel

The output panel is visually subordinate to the editor but remains distinct. The localized Clear action has enough width for the complete Japanese label rather than a clipped or icon-only control. Output content retains the process exit code and error output.

### Status

The left side reports the main state. Shortcut guidance is centered, with line/column at the right. Success, warning, error and active execution use distinct semantic tones. A missing Node.js runtime is reported once in the status region and once in the output log; the same warning is not repeated in an additional modal dialog. Routine details do not create modal popups; blocking conditions still use dialogs.

## Localization and accessibility

- English and Japanese remain switchable and the preference remains persisted per Windows user.
- Button labels remain visible; no unexplained symbol-only commands are introduced.
- Tooltips clarify keyboard shortcuts.
- Ellipsis and scroll behavior prevent clipping on constrained widths.
- Layout uses DPI-aware WinForms sizing.

## Non-goals

This redesign does not add a full project-folder picker, multi-tab editing, search, extension marketplace, diagnostics engine, or AI panel. Those features would require actual product behavior and should not appear as decorative, nonfunctional controls.


## Integrated debugger

The desktop toolbar exposes Debug, Step, Over and Continue controls plus a command field connected to the CLI debugger's standard input. Debug prompts are emitted as complete output lines so the launcher can display each pause without blocking its output reader. The command field accepts the full CLI command set, including conditional breakpoints (`b 12 if score > 5`), expression inspection (`p score`), variables (`v`), watches (`w score`) and stack inspection (`stack`).
