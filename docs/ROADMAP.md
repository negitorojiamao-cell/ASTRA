# ASTRA Development Roadmap / 開発ロードマップ

This roadmap separates verified current capabilities from proposed next work. A roadmap item is not implemented until code, tests and documentation are merged.

このロードマップは、現在確認済みの機能と今後の提案を分けて記載します。コード・テスト・ドキュメントが追加されるまでは、予定機能を実装済みとして扱いません。

## Current baseline / 現在の基準点

- Custom `.astra` syntax with lexer, parser, AST and Node.js interpreter.  
  独自の `.astra` 構文、字句解析器、パーサー、AST、Node.jsインタプリタ。
- Runtime type annotations, generic functions, classes, exceptions and async tasks.  
  実行時型注釈、ジェネリック関数、クラス、例外、非同期タスク。
- Local file modules and local-folder package management.  
  ローカルファイルモジュールとローカルフォルダ方式のパッケージ管理。
- Best-effort static checker with union annotations, AST step debugger, subset bytecode VM and a stdio LSP server.  
  Union型注釈に対応した補助的な静的チェッカー、ASTステップデバッガ、一部構文対応のバイトコードVM、標準入出力方式のLSPサーバー。
- CI: Node.js 18/20/22 on both Linux and Windows.  
  CI：LinuxとWindows双方のNode.js 18/20/22。

## Completed in current implementation / 現在実装・検証した範囲

- VM functions, calls, recursion, closures, default parameters, returns, classes, constructors, instance fields, single inheritance, `super`, project-local file modules, cross-module calls, synchronous standard modules, `std/async`, `async fn`, `await`, `throw`, `try/catch/finally`, immutable declarations and reachable stack/control-flow validation.
- CLI parse/type/runtime/VM/package errors use a file:line:column diagnostic prefix where a source position is available; unknown-location CLI errors use line 1, column 1. BOM handling is supported for source and bytecode files.
- Local transitive package installation with exact semantic-version pins, cycle/conflict checks, lockfile dependency-set verification and SHA-256 package content integrity in lockfile version 2.
- Windows PowerShell 5.1 ZIP launcher and interactive CLI debugger with line breakpoints, step-into/over, variable watches and call-stack inspection.
- A syntax-validating formatter for two-space block indentation; expression spacing and line wrapping are intentionally unchanged.
- Package mutation checks verify lockfile integrity before add/remove and prevent removal of a package required by another installed package.
- A stdio LSP server provides syntax/type diagnostics, basic completion, hover, same-document definition lookup and document symbols.
- `astra test` discovers and runs top-level test functions; `std/test` provides assertion helpers.
- Standard library modules `std/fs`, `std/path`, `std/time`, `std/csv` and asynchronous `std/http` are available in interpreter and VM.

## Remaining reliability work / 残る信頼性課題

- Property-based/fuzz testing, stable machine-readable error codes and broader hostile-bytecode validation remain open.
- The ASTRA test runner is an initial function-based harness; fixtures, mocks, coverage and snapshot testing remain open.
- The formatter validates syntax and normalizes block indentation only; full expression formatting and formatter-driven editor actions remain open.
- The LSP is an initial single-document implementation; workspace indexing, import-aware cross-file navigation, rename/refactoring, code actions and editor extension packaging remain open.
- Debugger conditional breakpoints, expression evaluation/watches and a graphical IDE debugger remain open.
- The static checker remains best-effort and is not a formally sound type system; basic union annotations are implemented, while flow-sensitive narrowing and complete definite-assignment analysis remain open.
- Package resolution is local-folder based and requires exact version pins. Semantic-version ranges, remote registry access, package signing and reproducible remote fetches are not implemented.
- Native compilation, optimization, worker-thread parallelism, cancellation, a language server and a full IDE debugger remain outside this milestone.

## Phase 1 — Reliability / 信頼性の強化

**Goal:** Make behavior predictable before adding more syntax.  
**目標：** 構文を増やす前に、既存機能の動作を安定させる。

- Define a stable error taxonomy with source file, line, column and error codes.  
  ファイル名・行・列・エラーコードを持つエラー体系を定義する。
- Add parser/runtime fuzz and property-based tests.  
  パーサーとランタイムのファジング・プロパティベーステストを追加する。
- Add tests for path traversal, symlinks, package corruption and malformed bytecode.  
  パストラバーサル、シンボリックリンク、パッケージ破損、不正バイトコードのテストを追加する。
- Document language compatibility and semantic versioning policy.  
  言語互換性とセマンティックバージョニング方針を文書化する。

## Phase 2 — Developer experience / 開発体験

**Goal:** Make ASTRA comfortable to write and debug.  
**目標：** ASTRAを編集・デバッグしやすくする。

- Add a formatter with a documented canonical style.  
  標準スタイルに基づくコードフォーマッターを追加する。
- Improve diagnostics with source spans and actionable suggestions.  
  ソース位置と修正候補を含む診断を強化する。
- Extend the initial language server with workspace indexing, cross-file navigation, rename/refactoring and code actions.  
  初期版の言語サーバーを拡張し、ワークスペース索引・複数ファイル間ジャンプ・リネーム/リファクタリング・コードアクションを追加する。
- Add debugger breakpoints, variable inspection and stack traces.  
  ブレークポイント・変数確認・スタックトレースをデバッガに追加する。

## Phase 3 — VM expansion / VMの機能拡張

**Goal:** Reduce the gap between interpreter and VM.  
**目標：** インタプリタとVMの対応範囲の差を縮める。

- Add function calls, call frames and closures to bytecode.  
  バイトコードに関数呼び出し・コールフレーム・クロージャを追加する。
- Add classes, module loading and exception handling to the VM.  
  VMにクラス・モジュール読み込み・例外処理を追加する。
- Define bytecode versioning and compatibility guarantees.  
  バイトコードのバージョン管理と互換性保証を定義する。
- Benchmark VM and interpreter using repeatable workloads.  
  再現可能な負荷でVMとインタプリタをベンチマークする。

## Phase 4 — Package ecosystem / パッケージ環境

**Goal:** Make sharing and reusing ASTRA code safe and reproducible.  
**目標：** ASTRAコードを安全かつ再現可能に共有・再利用できるようにする。

- Add semantic-version constraints and transitive dependency resolution.  
  セマンティックバージョン制約と推移的依存関係の解決を追加する。
- Add package integrity hashes and a registry client.  
  パッケージ整合性ハッシュとレジストリクライアントを追加する。
- Define package trust and script execution policies.  
  パッケージの信頼性とスクリプト実行方針を定義する。

## Definition of done / 完了条件

A phase is complete only when its implementation, automated tests, documentation and CI checks are merged and passing.  
各段階は、実装・自動テスト・ドキュメント・CIチェックがすべて追加され、成功した時点でのみ完了とします。
