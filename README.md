# ASTRA

![ASTRA application icon (generated from the current ICO)](assets/astra-icon.png)

**ASTRA is a custom interpreted programming language built with Node.js.**

[日本語版 README](README.ja.md) · [Language specification](docs/LANGUAGE_SPEC.md) · [Japanese language specification](docs/LANGUAGE_SPEC_JA.md)

| Item | Details |
|---|---|
| Project version | 1.0.0 development milestone (not a stable language release) |
| Source extension | `.astra` |
| Runtime | Node.js 18 or later |
| Windows GUI | Windows 10/11 and .NET Framework 4.8 (Node.js 22 x64 is bundled in the official ZIP) |
| Runtime packages | No third-party npm packages required for normal execution |

> **Project status: Development resumed on 2026-12-17.**  
> Work is proceeding incrementally, beginning with type-system reliability and interpreter/VM consistency. This is still a development-milestone project, not a stable release or production-hardened language toolchain; no release schedule is promised.

## Project focus

ASTRA is an experimental language-toolchain project. Its purpose is to explore the complete path from a small custom language (lexer, parser and AST) through an interpreter, a separate bytecode VM, static diagnostics and editor tooling. It prioritizes explicit language semantics and inspectable implementation rather than claiming to replace mature general-purpose languages. The interpreter is the reference runtime; the VM supports a documented subset and is being brought closer to it through shared conformance tests.

## Windows application (download from main)

The `main` branch is the distribution source for this project.

1. Open the [ASTRA repository](https://github.com/negitorojiamao-cell/ASTRA).
2. Select **Code → Download ZIP**.
3. Extract the ZIP.
4. Launch `ASTRA Launcher.exe` from the repository root.

After a successful Windows build on `main`, the launcher executable and `ASTRA.ico` are updated on that branch. Keep the source, `bin/`, `src/` and `examples/` together in the extracted folder. A tagged `v*` build also publishes a versioned Windows ZIP and SHA-256 checksum on the [GitHub Releases page](https://github.com/negitorojiamao-cell/ASTRA/releases). The `main` ZIP is a development snapshot; use a tagged release when one is available.

### Package contents

| File/folder | Purpose |
|---|---|
| `ASTRA Launcher.exe` | Windows GUI editor |
| `ASTRA.ico` | Windows application icon with 16–256 px image sizes |
| `assets/astra-icon.ico` | Authoritative Windows icon source (multi-size, transparent) |
| `assets/astra-icon.png` | README preview generated from the ICO during the Windows build |
| `ASTRA PowerShell.cmd` | Double-click to run the default sample, or pass CLI arguments |
| `ASTRA.cmd` | Command-line wrapper |
| `astra.ps1` | PowerShell CLI entry point |
| `bin/`, `src/` | ASTRA runtime and language implementation |
| `runtime/` | Portable Node.js 22 x64 runtime and license notices |
| `examples/` | Example `.astra` programs |
| `docs/` | Language, CLI and VM documentation |
| `README.md`, `README.ja.md` | English and Japanese documentation |

### Requirements

- Windows 10 or Windows 11.
- The official Windows ZIP includes a portable Node.js 22 x64 runtime. **A separate Node.js installation is not required** for the GUI, CMD or PowerShell launchers.
- When the bundled runtime is absent (for example, a source checkout), the launchers fall back to Node.js 18 or later on `PATH`.
- Git, Python and a global npm installation are not required for the ZIP workflow.

Tagged GitHub Releases can apply an Authenticode signature when the repository secrets `WINDOWS_SIGNING_PFX_BASE64` and `WINDOWS_SIGNING_PFX_PASSWORD` are configured. Pull-request and main-branch builds do not receive the signing secret and remain unsigned. Windows may display a SmartScreen or unknown-publisher warning for unsigned builds.

### Start the GUI

1. Download the `main` branch using **Code → Download ZIP**.
2. Extract the ZIP.
3. Double-click `ASTRA Launcher.exe` in the repository root.
4. Use **Open** to open an `.astra` file, or **New** to create one.
5. Click **Run** to execute or **Check** to run the checker.

### Start the PowerShell version

Double-click `ASTRA PowerShell.cmd` to run `examples/hello.astra`.

To run another sample from PowerShell opened in the extracted folder:

```powershell
.\ASTRA PowerShell.cmd run .\examples\sales-report.astra
.\ASTRA PowerShell.cmd check .\examples\hello.astra
```

The CMD wrapper launches a child PowerShell process with a process-scoped execution-policy bypass. It does not change the user's persistent execution-policy settings. Directly invoking the unsigned `astra.ps1` may be blocked by local PowerShell policy; use the CMD wrapper or GUI instead.

## IDE features

- New, Open, Save and Save As for `.astra` files.
- Open bundled examples directly from the workspace sidebar; unsaved edits are confirmed before switching.
- English / Japanese interface selector; the selection is remembered for the current Windows user.
- Save confirmation when discarding edits, switching files or closing the window.
- Run and Check execute the current unsaved editor buffer without requiring a save. A temporary source copy is removed after the process exits; the original file is left unchanged.
- DPI-aware Windows rendering, anti-aliased line numbers and a larger editor font for clearer display.
- Syntax coloring for comments, strings, numbers, keywords, built-ins and type names.
- Line-number gutter.
- Smart indentation when pressing Enter, including extra indentation after common block-opening statements.
- Run and Check buttons, plus keyboard shortcuts.
- Output panel showing standard output, errors and process exit code, with a dedicated Clear action.
- Current line and column indicator.

### Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl + N` | New file |
| `Ctrl + O` | Open file |
| `Ctrl + S` | Save |
| `F5` | Run current file |
| `Ctrl + F5` | Check current file |
| `Enter` | Continue/add indentation |

## IDE design system

The desktop layout is built around the editing task rather than imitating a mobile app. The left workspace exposes bundled examples, the top toolbar separates file operations from execution, and the bottom panel is reserved for runtime output.

| Role | Token | Color |
|---|---|---|
| App background | Background | #0A111D |
| Header | Header | #0F1929 |
| Workspace | Sidebar | #0E1827 |
| Editor | Editor | #0B1320 |
| Console | Console | #090F19 |
| Divider | Border | #1F2F43 |
| Primary text | Text | #E2ECF7 |
| Secondary text | Muted | #879AB1 |
| ASTRA accent | Accent | #56DAED |
| Success | Success | #6CD9A6 |
| Warning | Warning | #F0C26F |
| Error | Error | #FF8B97 |

**Typography and spacing:** Segoe UI is used for interface text; Consolas is used for source and console output. Buttons are about 9pt, supporting labels 8pt, and source text 12.5pt. Spacing follows 4/8/12/16px increments. Long file names and status messages are ellipsized rather than pushing neighboring controls out of view.

**Layout:** 64px header, 50px toolbar and 32px status bar. The workspace sidebar starts at 222px and remains resizable. The editor receives the largest area; output remains a separate lower panel. The toolbar scrolls horizontally when needed, and the output panel has its own Clear action.

**States:** Saved/modified, running, success, warning and error are expressed in one status region. Run is the only filled primary action; Check is secondary. Tooltips expose shortcuts such as F5 and Ctrl+F5 without keeping extra labels permanently visible.

## First program

Create `hello.astra`:

```astra
speak "Hello, World!"
value language := "ASTRA"
speak language
```

Run it with the GUI's **Run** button, or:

```powershell
.\ASTRA PowerShell.cmd run .\hello.astra
```

Expected output:

```text
Hello, World!
ASTRA
```

## Included examples

- `examples/hello.astra` — output, variables, conditions and loops.
- `examples/sales-report.astra` — functions, arithmetic, maps and a conditional report. This is the sales calculation example that was run successfully in the ASTRA IDE.
- `examples/async.astra` — async functions, tasks and `await`.
- `examples/vm.astra` — a program targeting the documented VM subset.

## Random number generation

Import the `std/random` module to generate random values. Its API follows the naming and general behavior of Python's `random` module, while using ASTRA's own random-number generator.

```astra
import "std/random" as rng

rng.seed(42) // Reproduce the same ASTRA random sequence

speak rng.random()             // Float in [0.0, 1.0)
speak rng.randint(1, 100)      // Integer from 1 through 100 (inclusive)
speak rng.integer(1, 100)      // ASTRA-compatible alias for inclusive integer
speak rng.uniform(1, 10)       // Float between the two bounds
speak rng.randrange(0, 100, 5) // 0, 5, 10, ... 95

speak rng.choice([10, 20, 30])       // One element
speak rng.choices([1, 2, 3], 5)      // Five selections, with replacement

value numbers := [1, 2, 3, 4, 5]
rng.shuffle(numbers)                 // Shuffle the original array in place
speak numbers
speak rng.sample([1, 2, 3, 4, 5], 2) // Two unique elements in a new array
```

| Function | Behavior |
|---|---|
| `random()` | Random float greater than or equal to 0 and less than 1. |
| `randint(min, max)` | Random integer including both bounds. |
| `integer(min, max)` | Inclusive integer helper retained for ASTRA compatibility. |
| `uniform(a, b)` | Random float between the supplied bounds. |
| `randrange(stop)` / `randrange(start, stop, step?)` | Random value from the specified integer range; `stop` is excluded. |
| `choice(array)` | Select one element from a non-empty array. |
| `choices(array, count?)` | Return selections with replacement; the default count is one. |
| `shuffle(array)` | Shuffle an array in place. |
| `sample(array, count)` | Return a new array of unique selections. |
| `seed(value)` | Set the module's deterministic seed (safe integer or string). |

All functions in `std/random` share the module's random state. Calling `seed()` makes subsequent results reproducible within ASTRA. **ASTRA does not use Python's Mersenne Twister**, so the same seed will not produce the same sequence as Python. The module currently provides a compatible API shape, not bit-for-bit Python compatibility. The optional `weights` and `cum_weights` parameters of Python's `choices()` are not implemented.

## Language capabilities

The interpreter currently implements:

- Numbers, strings, booleans, null, arrays and maps.
- Variables, constants, type annotations, basic union types (`number | string`) and type aliases.
- Arithmetic, comparisons and short-circuit boolean operators.
- `if / else`, `while`, `for ... in`, `break` and `continue`.
- Functions, recursion, lexical closures, default parameters and generic functions.
- Classes, constructors, methods, single inheritance and `super`.
- `throw`, `try`, `catch` and `finally`.
- Async functions, task values and `await`.
- File modules, local packages and standard modules (`std/fs`, `std/path`, `std/time`, `std/csv`, `std/http`, `std/test`, plus math/text/array/JSON/async utilities).
- An ASTRA test runner: `astra test file.astra` runs top-level `test_<name>` functions.
- A best-effort static checker with union annotations, a syntax-validating indentation formatter, an interactive debugger shared by the interpreter and bytecode VM through ADP v1 (breakpoints, conditional breakpoints, stepping, expression evaluation, variable inspection/expansion, watches and call stack), and an opt-in bytecode optimizer for conservative scalar constant folding.

The stack bytecode VM has a separate compiler, validator and runtime. It supports a documented subset of the language. See the [language specification](docs/LANGUAGE_SPEC.md) for exact syntax and VM coverage.

## Editor integration (LSP)

ASTRA includes a stdio Language Server Protocol service. Configure an LSP client to start `node ./bin/astra.js lsp` from the repository root. It provides syntax/type diagnostics, completion, hover, document symbols, bounded workspace indexing and workspace symbol search. Imports can navigate to exported declarations in local `.astra` files; same-document references are searchable, imported module aliases can be renamed, and duplicate imports have a quick fix. General symbol refactoring and broad code actions remain future work.

## CLI reference

From the extracted project folder:

```powershell
node .\bin\astra.js --version
node .\bin\astra.js run .\examples\hello.astra
node .\bin\astra.js check .\examples\hello.astra
node .\bin\astra.js compile .\examples\vm.astra
node .\bin\astra.js compile .\examples\vm.astra --optimize
node .\bin\astra.js vm .\examples\vm.astra
node .\bin\astra.js vm .\examples\vm.astra --optimize
node .\bin\astra.js vm .\examples\vm.astra --debug
node .\bin\astra.js vm-file .\program.ab.json
node .\bin\astra.js vm-file .\program.ab.json --debug
node .\bin\astra.js debug .\examples\hello.astra
node .\bin\astra.js debug .\examples\hello.astra --vm
node .\bin\astra.js format .\examples\hello.astra --check
npm test
npm run check:examples
npm run check:docs
npm run benchmark
```

For the Windows ZIP wrapper, replace `node .\bin\astra.js` with ` .\ASTRA PowerShell.cmd`.

### Interactive debugger (ADP v1)

The CLI debugger uses the same ADP v1 session and adapter for both execution engines. `debug` selects the tree-walking interpreter by default; add `--vm` to debug the bytecode VM. The `vm` and `vm-file` commands accept `--debug` to enter the same interactive debugger.

| Command | Action |
|---|---|
| `b <line> [if <expression>]` | Add a line breakpoint, optionally with an ASTRA expression condition. Enter `b <line>` again without a condition to remove it. |
| `bl` | List breakpoints, enabled state and hit counts. |
| `enable <line>` / `disable <line>` | Enable or disable a breakpoint. |
| `s` | Step into. |
| `n` | Step over. |
| `out` | Step out. |
| `c` | Continue execution. |
| `v` | Show variables in the stopped stack frames. |
| `p <expression>` | Evaluate an ASTRA expression against the current stopped scope. |
| `x <id>` | Expand a variable from the current immutable value snapshot. |
| `w <name>` | Toggle a watched variable; its current preview is printed at each stop. |
| `stack` | Show the call stack. |
| `q` | Terminate the debug session. |

ADP v1 defines validated JSON request/response and event envelopes, execution state, source positions, breakpoints, stack frames and bounded variable snapshots. Its command set includes `initialize`, `setBreakpoints`, `removeBreakpoint`, `setBreakpointEnabled`, `continue`, `stepInto`, `stepOver`, `stepOut`, `getState`, `expandVariable`, `evaluate` and `terminate`. The current CLI uses the adapter in-process; a standalone stdio/socket ADP server and a graphical debugger are not included.

## Known limitations

- The static checker is best-effort. It supports union annotations and flow-sensitive narrowing for simple `== null` / `!= null` guards, including safe short-circuit facts in the true branch of `and` and false branch of `or`; general type predicates and complete control-flow proofs are not implemented.
- The interpreter and VM are not yet guaranteed to have complete semantic parity. The VM intentionally rejects syntax outside its supported subset.
- Exception and iterator behavior have targeted regression tests, not a proof of every possible control-flow path.
- The VM does not provide complete runtime type checking for every dynamic operation.
- Async execution uses JavaScript promises; it does not provide worker-thread parallelism, cancellation or structured-concurrency guarantees. HTTP calls have per-request timeouts, but ASTRA tasks cannot yet be cancelled.
- Package management is local-folder based and supports semver ranges with exact resolved versions pinned in the lockfile. There is no public package registry or remote resolver.
- The LSP is an initial single-document implementation; workspace indexing, cross-file navigation, rename/refactoring and code actions remain open.
- The CLI debugger is integrated with ADP v1 for both the interpreter and VM. It supports conditional line breakpoints, enable/disable/remove, step-into/over/out, expression evaluation, variable inspection and expansion, watches, call-stack display and error stops. ADP currently runs through an in-process adapter; a standalone protocol server and graphical debugger are not implemented.
- The bytecode optimizer is opt-in and currently performs conservative scalar constant folding; it is not a general optimizing compiler and does not promise a speedup for every program.
- Native code generation, worker-thread parallelism, task cancellation and a graphical IDE debugger are not implemented.
- `std/fs` is project-contained; `std/http` supports HTTP/HTTPS with bounded timeouts.
- The official Windows ZIP bundles Node.js 22 x64. Source checkouts still require Node.js 18 or later on `PATH`.
- Tagged GitHub Releases are signed only when the repository's code-signing certificate secrets are configured; pull-request and main-branch builds remain unsigned.

## Licensing status

The repository does not currently grant an open-source reuse license. Its package metadata is marked `UNLICENSED`; public visibility on GitHub does not itself grant permission to redistribute or publish derivative packages. The project owner must choose and add an explicit license before outside reuse or contributions are invited.

## Build and verification

For contributors with Node.js 18 or later:

```powershell
npm test
npm run check:examples
npm run check:docs
```

GitHub Actions validates the configured Node.js 18, 20 and 22 matrix on Linux and Windows. The Windows jobs include PowerShell 5.1 smoke coverage. A passing CI run covers the tests that are present; it does not prove that every possible program is defect-free. A scheduled fuzz workflow runs larger deterministic campaigns with fixed seeds; coverage-guided fuzzing remains future work.

## Development status — resumed

**Development resumed on 2026-12-17.** As of 2026-12-18, the ADP v1 debugger foundation is connected to both the interpreter and bytecode VM, and the CLI can control either engine through the shared adapter. The debugger test suite and configured Node.js/Windows CI matrix pass for the current changes.

- Current engineering work emphasizes runtime consistency, debugger correctness and regression coverage; passing CI only validates the exercised paths.
- Features are being implemented in small, verified increments.
- The current milestone is still not a stable language release.
- The repository, source code and Windows application remain publicly available.
- No release date or future update schedule is promised.

Passing CI validates only the paths covered by the tests; it does not establish that ASTRA is complete or ready for production use.
