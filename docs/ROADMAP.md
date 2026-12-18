# ASTRA Development Roadmap / 開発ロードマップ

This roadmap separates implemented capabilities from remaining work. A capability is complete only when its code, regression tests, documentation and CI checks are present. This is not a promise of dates.

このロードマップは、実装済みの機能と残っている作業を分けて記載します。機能を完了扱いにするのは、コード・回帰テスト・ドキュメント・CI検証が揃った場合に限ります。日程を約束するものではありません。

## Current baseline / 現在の基準点

- Custom `.astra` syntax with lexer, parser, AST and a Node.js tree-walking interpreter.
- A best-effort static checker with union annotations, aliases, generic functions, nullable collection results, union-aware return inference, class override checks and runtime type enforcement.
- A separate stack bytecode compiler, validator and VM for a documented language subset.
- Local file modules, local package installation, local transitive dependency resolution and semver range constraints.
- A CLI, syntax-validating indentation formatter, optional scalar constant-folding optimizer and interactive AST debugger.
- A stdio LSP service with diagnostics, completion, hover, document symbols, bounded workspace indexing, workspace symbol search, import-aware navigation to exported local-module declarations, imported-alias rename and duplicate-import quick fixes.
- A Windows WinForms editor/launcher; the official ZIP bundles Node.js 22 x64 and source checkouts can fall back to Node.js on PATH.
- CI on Node.js 18, 20 and 22 across Linux and Windows, with Windows PowerShell 5.1 launcher smoke coverage.

現在の基準点は、独自構文・インタプリタ・補助的な静的チェッカー・一部構文対応VM・ローカルパッケージ管理・CLI・基本的なLSP・Windowsエディターです。

## Completed in the current implementation / 現在実装・検証済み

- VM support for functions, recursion, closures, classes, inheritance, exceptions, modules and async tasks within its documented subset.
- Catch bindings remain dynamic to reflect arbitrary thrown payload values; bytecode validation tracks exception-handler stacks across control-flow joins and rejects leaked handlers.
- Bytecode `RETURN` is a frame-cleanup boundary: a return value is required, active handlers are forbidden, and leftover frame-local temporaries are discarded. Root `HALT` still requires an empty stack.
- Class fields use first-write inference across base-to-derived order and nested method blocks; later incompatible writes are rejected, and an unknown first write widens to `any`.
- Matching top-level declaration preparation in the interpreter and bytecode compiler for functions, classes, type aliases and imports; top-level classes are initialized parent-first.
- Interpreter/VM agreement for empty-array pop semantics and finite arithmetic results; both reject arithmetic overflow to Infinity or NaN.
- Static inference for heterogeneous return branches, implicit null fallthrough, never-returning and recursive functions, forward-referenced top-level signatures and long class-method call chains.
- Class inheritance cycle detection and method override checks for contravariant parameters, covariant return types, optional arity and async modifiers; strict override subtyping rejects dynamic `any` hidden in unions.
- Generic inference ignores empty-collection bottom types when later arguments provide concrete type evidence, widens base/subclass arguments to an assignable parent type independent of argument order, and checks generic default expressions against the declared type.
- Awaiting a non-task value preserves its original static type, matching interpreter and VM behavior; circular type aliases are rejected by both engines.
- Typed `map.get()` and `array.pop()` return nullable types so missing/empty results must be handled explicitly.
- Bytecode validation for opcodes, argument counts, jump bounds, function metadata, control-flow boundaries and reachable stack heights.
- Local semver constraints: exact versions, caret, tilde, comparator sets, trailing wildcards and OR alternatives. Prerelease/build syntax and numeric core components are validated; installed versions are pinned exactly in the manifest and lockfile.
- Lockfile version 2 with SHA-256 package integrity, dependency graph checks, cycle checks and transactional package mutations.
- A CLI debugger with line breakpoints, step-into/over, watches, local-variable inspection and call-stack display.
- A syntax-validating formatter that normalizes block indentation and line endings while preserving expression layout.
- An opt-in bytecode optimizer for conservative scalar constant folding, with validation and regression tests that protect jump targets, finally handlers, function entries and class-method entries.
- Cooperative `AbortSignal` cancellation in the interpreter and VM, checked at execution boundaries and propagated to nested language functions and module runtimes. Pending native I/O and arbitrary host promises are not forcibly interrupted.
- Seeded stateful interpreter/VM/optimized-VM differential fuzzing for mutable variables, arrays, closures, branches and loops.
- Local package installation rejects symlinks and non-regular filesystem entries, and validates semantic-version prerelease/build identifiers, arbitrary-precision core numbers with bounded token lengths and trailing wildcard placement.
- A stdio LSP implementation with bounded message framing, stale document-version rejection, bounded workspace indexing, workspace symbol search, import-aware exported-symbol navigation, imported-module alias rename, duplicate-import quick fixes and protocol regression tests.
- A scheduled deterministic fuzz workflow runs seeded arithmetic parity, stateful differential programs, malformed-source, opcode and bytecode-operand campaigns. Coverage-guided generation, larger stateful campaigns and runtime fault injection remain future work.
- A Windows build workflow that compiles and smoke-tests the GUI launcher.

## Remaining reliability work / 残る信頼性課題

- Expand interpreter/VM/optimized-VM differential conformance tests across every shared syntax feature and error path.
- Extend the scheduled campaign with coverage-guided parser exploration, type-checker mutation sequences and runtime fault injection. Stateful differential fuzzing now covers a bounded set of generated mutable programs, but the overall campaign remains deterministic and does not provide coverage-guided exploration or proof of full semantic correctness.
- The current scheduled deterministic fuzz campaign is broader than the pull-request smoke checks, but it is still not a substitute for coverage-guided fuzzing or a proof of semantic correctness.
- Establish stable machine-readable diagnostic codes and precise source spans for all front-end and runtime errors.
- Expand hostile-input tests for malformed bytecode, path traversal, symlinks, corrupted lockfiles and package metadata.
- Improve static analysis. The checker remains best-effort and is not formally sound; current flow-sensitive narrowing is limited to nullable guards and safe short-circuit combinations (`and` true branch / `or` false branch). Generic constraints, effect-aware flow analysis, richer control-flow joins and a formal soundness argument remain open. Variable declarations require an initializer, so uninitialized local declarations are not currently part of the language.
- Define bytecode format compatibility and versioning guarantees.
- Add multi-workload and memory-profile benchmarks. The current `npm run benchmark` harness compares one deterministic loop workload across the interpreter, VM and optimized VM, verifies output parity, and reports median/p95 timings without enforcing a speedup threshold.

## Remaining developer experience / 残る開発体験の課題

- Extend LSP rename/refactoring from imported module aliases to general symbols with scope-aware reference resolution; add scope-aware cross-file references and broader code actions; same-document reference lookup is now implemented. Workspace indexing, workspace symbol search, exported-member navigation, alias rename and duplicate-import quick fixes are now implemented for indexed local `.astra` files.
- Add source-line highlighting, a breakpoint gutter and a structured variable tree to the desktop debugger. The launcher now exposes the CLI debugger through integrated Step, Over, Continue and command controls; the CLI supports conditional breakpoints, scoped expression evaluation, watches and call-stack inspection.
- Extend the formatter beyond block indentation and line-ending normalization.
- Add structured tutorial material and end-to-end examples for modules, packages, async code and the VM.
- The bytecode compiler, validator and VM runtime already live in separate modules behind a stable public facade. Further refactoring should target VM instruction dispatch, exception routing and shared runtime metadata only when focused conformance coverage is available.

## Remaining distribution and ecosystem work / 配布とエコシステムの課題

- Versioned GitHub Releases with a Windows ZIP and SHA-256 checksum are published when a `v*` tag is pushed. The main-branch ZIP remains a development snapshot.
- The official Windows ZIP bundles the Node.js 22 x64 runtime and license notices; the GUI/CMD/PowerShell launchers are tested with Node.js removed from PATH.
- Authenticode signing is supported only for tagged GitHub Releases through the `WINDOWS_SIGNING_PFX_BASE64` and `WINDOWS_SIGNING_PFX_PASSWORD` repository secrets. PR and main-branch builds remain unsigned; tagged releases also remain unsigned until the owner configures a valid code-signing certificate.
- There is no remote package registry, remote package fetching or package signature verification.
- The repository currently has no open-source reuse license. Package metadata is explicitly marked `UNLICENSED`; the project owner must select a license before outside redistribution or contributions are invited.
- Native compilation, worker-thread parallelism and structured task cancellation are outside the current milestone.

## Priorities / 優先順位

1. Improve semantic correctness and interpreter/VM conformance.
2. Strengthen generated, adversarial and regression testing.
3. Keep source, tests, CLI docs, English specification and Japanese specification synchronized.
4. Improve editor tooling and maintainable module boundaries.
5. Improve release and package distribution after the license and trust model are decided.

## Definition of done / 完了条件

A change is complete only when implementation, tests, English and Japanese documentation, and CI checks agree. A green CI run validates only the paths covered by the test suite; it is not a proof that every ASTRA program is correct.

変更は、実装・テスト・英語/日本語のドキュメント・CI検証が一致した時点で完了とします。CI成功が証明するのはテストされた経路のみであり、すべてのASTRAプログラムが正しいことの証明ではありません。
