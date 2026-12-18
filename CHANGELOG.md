## [Unreleased] — reliability and documentation alignment

- Expanded `std/random` with Python-style `uniform`, `randrange`, `choice`, `choices`, `shuffle`, `sample`, and reproducible `seed` support across the interpreter and bytecode VM.

- Added a global `random()` built-in to the interpreter and bytecode VM, with static type information and regression coverage.

### Added
- Add deterministic generated arithmetic programs to compare interpreter, VM and optimized VM results.
- Add malformed-source and malformed-bytecode fuzz cases with deterministic seeds.
- Add a nightly scheduled fuzz workflow with configurable iteration counts for arithmetic parity, malformed source streams, invalid opcodes and bytecode operands.
- Add a repeatable interpreter/VM/optimized-VM benchmark harness with output parity checks and median/p95/mean timings; run it in the Node.js CI matrix without performance thresholds.
- Split the bytecode compiler, validator and VM runtime into dedicated modules while preserving the public `src/bytecode.js` facade.
- Bundle Node.js 22 x64 and its license notices in the official Windows ZIP; validate the GUI and CLI launchers without Node.js on `PATH`.
- Add optional Authenticode signing for tagged releases when certificate secrets are configured.
- Add shared-subset conformance tests that compare interpreter, VM and optimized VM output and runtime failures.
- Add architecture notes and a CI check for stale or contradictory language-specification claims.
- Publish version-tagged Windows ZIP releases with SHA-256 checksums.
- Add tests for strict semantic-version edge cases, optimizer control-flow entries, LSP framing/version handling and unsafe package filesystem entries.
- Add type-system tests for nullable collection results, union return inference, recursive and forward function/method references, class override variance and inheritance cycles.
- Add regression coverage for generic defaults, empty collection generic inference, non-task await typing and circular type aliases in direct interpreter/VM execution.
- Add interpreter/VM parity tests for null-returning empty-array pop and rejection of non-finite arithmetic results.
- Hoist top-level functions, classes, type aliases and imports consistently in the interpreter and bytecode compiler, with parent-first initialization for top-level class hierarchies.

### Changed
- Align bytecode `RETURN` validation with VM frame cleanup: require a return value and no active handlers, then allow frame-local temporaries to be discarded when the caller frame is restored.
- Treat catch bindings as dynamic values instead of assuming strings; explicit thrown payloads retain their original runtime values.
- Infer class-field types from the first write across base-to-derived class order and nested method blocks; reject later incompatible writes instead of silently widening the field.
- Validate exception-handler state through bytecode control flow, including branch merges and handler cleanup before return/HALT.
- Add flow-sensitive nullable-union narrowing for `== null` / `!= null` guards and safe short-circuit `and` / `or` combinations; writes, calls and `await` conservatively invalidate facts.
- Infer function return unions from all return paths, include null for possible fallthrough, infer never for non-returning functions, and resolve recursive/forward-referenced top-level functions and long method call chains with per-function fixed-point passes.
- Enforce class inheritance acyclicity and method override contracts, including contravariant parameters, covariant returns, optional-argument compatibility and async-modifier preservation.
- Type typed `map.get()` and `array.pop()` as nullable results; make empty-array `pop()` return null consistently in the interpreter and VM.
- Preserve the static type of values passed through `await` when the operand is not a task; reject circular type aliases during direct interpreter and VM execution.
- Check generic default expressions even when their parameter uses a type variable; an unsafe concrete default can no longer pass static checking for a differently inferred type.
- Widen generic bindings to an assignable parent class when arguments provide a base/subclass pair, keeping type-checker, interpreter and VM inference independent of argument order.
- Check all possible operand pairs in union comparisons and addition; reject arithmetic results that overflow to non-finite numbers in both runtimes.
- Infer empty array/map literal contents as `never`, allowing explicitly typed empty collections without widening mutable collection element types.
- Align English/Japanese language specifications and the roadmap with implemented LSP, local semver ranges and optional bytecode constant folding.
- Harden semantic-version range parsing: reject wildcard components after a wildcard, invalid prerelease/build identifiers and overlong tokens; compare arbitrarily large numeric core and prerelease identifiers without floating-point precision loss.
- Protect optimizer jump, function and class-method entry points, including the VM's finally-handler targets, from constant-folding rewrites.
- Ignore stale LSP document versions and cap unterminated headers as well as message bodies.
- Reject package source trees containing special non-regular filesystem entries, in addition to symlinks.
- Mark package metadata as `UNLICENSED` until the repository owner chooses an explicit reuse license.
- Clarify ASTRA's current project focus and distinguish main-branch development snapshots from tagged releases.

### Still open
- A formally sound static type system, complete interpreter/VM parity, coverage-guided fuzzing, broader runtime fault injection, remote package registry and package signature verification remain future work. The current stateful differential fuzzer is bounded and deterministic.

## [Unreleased] — interactive debugger

### Added

- Add runtime call-stack frames to interpreter debug events, preserving independent parent stacks for async calls.
- Add line breakpoints, step-over and step-into commands, scope variable inspection, named watches and call-stack display to the CLI debugger.
- Add an interactive end-to-end debugger regression test.

## [Unreleased] — standard library and ASTRA test runner

### Added

- Add `std/fs` with project-contained text read/write, existence checks and directory listing; reject symlink and project-boundary escapes.
- Add `std/path`, `std/time`, and `std/csv` helpers in both interpreter and VM.
- Add async `std/http` GET/POST with HTTP/HTTPS protocol checks and bounded per-request timeouts.
- Add `std/test` assertion functions and `astra test` discovery/runner for top-level test functions.

### Tests

- Add interpreter/VM parity tests for filesystem, path, date/time, CSV and local HTTP GET/POST behavior.
- Add CLI tests for synchronous/asynchronous suites, mixed pass/fail results and empty suites.

## [Unreleased] — Language Server Protocol

### Added

- Add a dependency-free stdio LSP server with full-document sync, parser/type-checker diagnostics, completion, hover, same-document definition lookup and document symbols.
- Add the `astra lsp` CLI entry point and package export.
- Preserve lexical completion candidates while the current document contains incomplete syntax.

### Tests

- Add LSP protocol tests for initialization, syntax/type diagnostics, completion and definition lookup.

## [Unreleased] — union type annotations

### Added

- Add `A | B` annotations for declarations, function parameters and returns, type aliases, and generic collection members.
- Infer union types for mixed values and collections; enforce union membership in the interpreter and VM.
- Preserve generic bindings through union annotations and retain runtime collection constraints through dynamic aliases.

### Tests

- Add interpreter/VM parity, invalid union member, circular alias, and dynamic collection regression tests.

## [Unreleased] — type-safety and checker correctness

### Fixed

- Recognize nested function and class declarations in lexical scopes, including recursive nested closures.
- Diagnose assignments to undeclared names and duplicate declarations instead of silently accepting them.
- Preserve the declared class type of `self` in methods so instance-field assignments can be checked.
- Treat mutable generic arrays and maps invariantly to prevent unsafe widening.
- Retain runtime element/key/value constraints on typed collections across aliases, including `any`, and enforce them for indexed writes, collection methods and standard array helpers.
- Make `Map.get` return `null` for absent keys consistently in the interpreter and VM.
- Improve static type extraction for `list<T>`, `Map<K, V>` and `promise<T>`.

### Tests

- Add regression coverage for closures, lexical shadowing, invalid assignments, mutable collection aliases and missing map keys.

## [Unreleased] — static typing and VM parity / 静的型検査・VM互換性

### Improved / 改善

- Validate nested generic type annotations and improve type inference for array/map literals.
- Check assignment values for typed array/map indexes and validate common built-in collection/string method calls.
- Preserve boolean result semantics for short-circuit `and` / `or` in both the interpreter and VM.
- Enforce declared variable, function parameter and return types in the VM, including generic parameters and type aliases.

### Tests / テスト

- Add cross-runtime logical-operator parity tests and runtime type-enforcement regression tests.

## [Unreleased] — run unsaved editor buffers / 未保存コードの実行

### Improved / 改善

- Run and Check operate on the current editor buffer without a save prompt.
- Modified buffers are written to a uniquely named temporary .astra file beside the source to preserve relative imports; the temporary file is removed when the process exits.
- The original source remains untouched and retains its unsaved indicator.

## [Unreleased] — IDE workspace redesign / IDEワークスペース再設計

### Added / 追加

- Workspace sidebar populated from the bundled examples/*.astra files, with save confirmation before switching samples.
- A dedicated Clear action for the execution output panel.

### Improved / 改善

- Rebalanced the Windows Forms layout around the editor, with grouped file/run actions and a compact status bar.
- Applied a consistent navy/cyan design system, clearer semantic status colors, and responsive file-name and toolbar behavior.
- Kept the existing file, run/check, syntax-highlighting, keyboard-shortcut and language-preference paths intact.

# Changelog / 変更履歴

All notable ASTRA language changes are documented here.  
ASTRA言語の主な変更点を記録します。

## [Unreleased] — practical language features / 実用機能の追加

### Added / 追加

- Immutable `const` bindings while retaining mutable `value` declarations.
- Default function parameters with left-to-right call-time evaluation.
- `std/json` parsing and serialization for ASTRA maps and arrays.
- Optional signed steps for `std/sequence.range`.

### Improved / 改善

- Static checking rejects constant reassignment, validates default parameter values and call arity, checks numeric unary operators, and infers function/method return types.
- Windows CI now covers Node.js 18, 20 and 22.

## [Unreleased] — VM, diagnostics and package hardening / VM・診断・パッケージの強化

### Added / 追加

- A syntax-validating two-space block indentation formatter and CLI `format --write|--check`.
- Strict bytecode literal/operator/iterator metadata validation and function-region jump checks.
- Package mutation integrity checks and guards against removing required dependencies.
- VM function definitions, calls, recursion, lexical closures, default parameters and return values.
- VM classes with constructors, instance fields, methods, single inheritance, `super` dispatch and default method parameters.
- VM `throw` and `try/catch`, including propagation through function call frames.
- VM project-local file modules, cross-module exported function and class calls, circular-import rejection, and exception propagation back into caller handlers.
- VM immutable declaration opcode, static control-flow stack validation, and synchronous standard-library module imports (`std/math`, `std/text`, `std/array`, `std/random`, `std/sequence`, `std/json`).
- Recursive local package installation with SHA-256 lockfile integrity.
- UTF-8 BOM stripping, file/line/column diagnostics and PowerShell 5.1 launcher.
- Debugger source positions and visible-local inspection.

### Improved / 改善

- Static type checking rejects invalid numeric unary operators.
- Windows CI exercises Node.js 18, 20 and 22 plus PowerShell 5.1 launcher input.

## [1.0.0] - 2026-12-13

### Added / 追加

- Single inheritance with parent-method dispatch through `super`.  
  `super`による親クラスメソッド呼び出しを含む単一継承。
- Maps with literals, typed maps, indexing, mutation, and standard members.  
  リテラル・型指定・インデックス・変更・標準メンバーに対応したマップ。
- Generic functions and recursive generic collection annotations.  
  ジェネリック関数と再帰的なジェネリックコレクション型注釈。
- Async functions, task values, `await`, and the `std/async` module.  
  非同期関数・タスク値・`await`・`std/async`モジュール。
- A best-effort static checker exposed by `astra check`.  
  `astra check`で利用できる補助的な静的チェッカー。
- A stack-based bytecode compiler and virtual machine for a documented ASTRA subset.  
  ASTRAの一部構文に対応するスタック型バイトコードコンパイラと仮想マシン。
- Bytecode validation and saved bytecode execution using `astra vm-file`.  
  `astra vm-file`によるバイトコード検証と保存済みコードの実行。
- Interactive AST-step debugging using `astra debug`.  
  `astra debug`によるASTステップデバッグ。
- A local package manager using `astra.json`, `astra-package.json`, and `astra.lock.json`.  
  `astra.json`・`astra-package.json`・`astra.lock.json`を使うローカルパッケージ管理。
- Local package imports by package name.  
  パッケージ名によるローカルパッケージのimport。
- Runtime real-path checks for project and installed-package module boundaries.  
  プロジェクトとインストール済みパッケージのモジュール境界に対する実パス検証。
- Expanded regression tests and CI for Node.js 18, 20, 22 on Linux, plus Node.js 22 on Windows/PowerShell.  
  回帰テストを拡充し、LinuxのNode.js 18/20/22とWindows/PowerShellのNode.js 22をCIで検証。

### Improved / 改善

- VM lexical scope handling and nested iterator state.  
  VMのレキシカルスコープ処理とネストしたイテレータ状態管理。
- VM short-circuit evaluation and indexed assignment.  
  VMの短絡評価とインデックス代入。
- Runtime type alias and generic collection validation.  
  実行時の型エイリアスとジェネリックコレクションの検証。
- Module path checks, package path validation, and symlink rejection.  
  モジュールパス・パッケージパスの検証とシンボリックリンク経由の不正参照対策。
- Bilingual project documentation and development roadmap.  
  日英併記のプロジェクト説明・言語仕様・標準ライブラリ資料・開発ロードマップ。

### Known limitations / 既知の制限

- The VM supports a subset of ASTRA and does not compile functions, classes, exceptions, modules, or async code.  
  VMはASTRAの一部構文のみ対応し、関数・クラス・例外・モジュール・非同期コードはコンパイルできません。
- Static type checking is best-effort, not a formally sound type system.  
  静的型チェックは補助的なもので、形式的に健全な型システムではありません。
- Package installation is local-folder based; there is no public registry, semver solver, transitive dependency resolver, or signature verification.  
  パッケージ導入はローカルフォルダ方式で、公開レジストリ・semver解決・推移的依存解決・署名検証はありません。
- The debugger is an AST stepper, not a full IDE debugger.  
  デバッガはASTステッパーであり、完全なIDEデバッガではありません。
- No native-code compiler, optimizer, language server, or worker-thread concurrency is included.  
  ネイティブコンパイラ・最適化器・言語サーバー・ワーカースレッド並列処理は未実装です。
