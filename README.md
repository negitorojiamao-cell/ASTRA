# ASTRA

**A custom interpreted programming language built with Node.js.**  
**Node.jsで実装された、独自構文を持つインタプリタ型プログラミング言語です。**

- **Release / リリース:** 1.0.0 development milestone / 開発マイルストーン
- **Runtime / 実行環境:** Node.js 18+ / Node.js 18以降
- **Source extension / ソース拡張子:** `.astra`
- **Dependencies / 依存関係:** No third-party runtime dependencies / 実行時の外部依存パッケージなし

> **Status / 状態:** ASTRA can run small programs and experiments, but it is not yet a production-hardened language toolchain.  
> ASTRAは小規模なプログラムや実験に利用できますが、実運用向けに十分な堅牢性を備えた言語処理系として完成したわけではありません。

## Quick start / はじめ方

```powershell
git clone https://github.com/negitorojiamao-cell/ASTRA.git
cd ASTRA
node ./bin/astra.js --version
node ./bin/astra.js check examples/hello.astra
node ./bin/astra.js run examples/hello.astra
npm test
npm run check:examples
```

**日本語:** WindowsではPowerShellを開き、上記を順番に実行してください。Node.js 18以降が必要です。Pythonや追加のnpmパッケージは必要ありません。ZIPを展開しただけで起動する場合は、展開先で `.\astra.ps1 run examples\hello.astra` を実行します。PowerShell 5.1に対応しています。

## Windows install without Git / GitなしでWindowsにインストール

Git is not required. Download the repository ZIP using PowerShell, extract it, and install the local Node.js package.

Gitは不要です。PowerShellでGitHubのZIPをダウンロード・展開し、ローカルのNode.jsパッケージとしてインストールします。

```powershell
$zip = Join-Path $env:TEMP "ASTRA-main.zip"
$extract = Join-Path $env:TEMP ("ASTRA-" + [guid]::NewGuid().ToString("N"))
Invoke-WebRequest -Uri "https://github.com/negitorojiamao-cell/ASTRA/archive/refs/heads/main.zip" -OutFile $zip
Expand-Archive -Path $zip -DestinationPath $extract
npm install --global (Join-Path $extract "ASTRA-main")
astra --version
```

This uses Windows PowerShell, Node.js and npm only; Git and Python are not needed. If PowerShell says `astra` is not recognized after installation, close and reopen the terminal and try again.

この方法はWindows PowerShell・Node.js・npmだけを使用します。GitとPythonは不要です。インストール後に`astra`が認識されない場合は、PowerShellを再起動して再試行してください。

### Install the `astra` command / `astra`コマンドをインストール

```powershell
npm install --global git+https://github.com/negitorojiamao-cell/ASTRA.git
astra --version

If Git is not installed on Windows, use the [Git-free ZIP installation](docs/INSTALLATION.md#windows-install-without-git--gitなしでwindowsにインストール) instead.
```

After installation, you can run `astra run your-file.astra` from any project folder. To update, run the same install command again.

インストール後は、任意のプロジェクトフォルダで `astra run your-file.astra` と実行できます。更新するときは、同じインストールコマンドをもう一度実行してください。

## A taste of ASTRA / ASTRAのコード例

```astra
value name := "ASTRA"
speak "Hello, " + name

fn factorial(n: number): number
  if n <= 1 then
    return 1
  end
  return n * factorial(n - 1)
end

speak factorial(5)
```

**日本語:** `value`で値を宣言し、`speak`で出力します。`fn`で関数を定義でき、`if / else / end`で条件分岐できます。

## Language features / 言語機能

| English | 日本語 |
|---|---|
| Numbers, strings, booleans, null, arrays and maps | 数値・文字列・真偽値・null・配列・マップ |
| Immutable constants, typed values and default function parameters | 定数・型注釈付き変数・関数のデフォルト引数 |
| Runtime type annotations, generic collections and inferred function returns | 実行時型注釈・ジェネリックコレクション・関数戻り値推論 |
| Generic functions and type aliases | ジェネリック関数と型エイリアス |
| Arithmetic, comparisons and short-circuit boolean operators | 算術・比較・短絡評価付き論理演算 |
| Conditions, while/for loops, break and continue | 条件分岐・while/forループ・break・continue |
| Functions, closures and recursion | 関数・クロージャ・再帰 |
| Classes, constructors and single inheritance | クラス・コンストラクタ・単一継承 |
| Exceptions: throw, try, catch and finally | 例外処理：throw・try・catch・finally |
| Async functions, tasks and await | 非同期関数・タスク・await |
| JSON parsing and serialization through `std/json` | `std/json`によるJSON解析・シリアライズ |
| File modules and local packages | ファイルモジュールとローカルパッケージ |
| Static-check command, AST step debugger and stack VM subset | 静的チェックコマンド・ASTステップデバッガ・一部構文に対応したスタックVM |

## CLI reference / コマンド一覧

Run commands from the repository or project directory.  
リポジトリまたはASTRAプロジェクトのディレクトリで実行してください。

| Command | English | 日本語 |
|---|---|---|
| `run file.astra` | Run with the interpreter | インタプリタで実行 |
| `check file.astra` | Parse and perform best-effort static checks | 構文解析と簡易静的チェック |
| `compile file.astra` | Compile the VM-supported subset to JSON bytecode | VM対応構文をJSONバイトコードに変換 |
| `vm file.astra` | Compile and run using the stack VM | スタックVMでコンパイル・実行 |
| `vm-file file.ab.json` | Validate and run saved bytecode | 保存済みバイトコードを検証して実行 |
| `debug file.astra` | Step through interpreter execution and inspect visible locals | インタプリタのステップ実行と変数確認 |
| `format file.astra --check` | Check canonical block indentation | 標準ブロック字下げを確認 |
| `format file.astra --write` | Rewrite with canonical block indentation | 標準ブロック字下げに整形して保存 |
| `pkg init [name]` | Create a project manifest | プロジェクト設定ファイルを作成 |
| `pkg add name folder` | Install a local package | ローカルパッケージを追加 |
| `pkg install` | Validate local dependencies and write the lock file | ローカル依存関係を検証してロックファイルを作成 |
| `pkg remove name` | Remove a local package | ローカルパッケージを削除 |
| `npm test` | Run automated tests | 自動テストを実行 |
| `npm run check:examples` | Check every bundled example | すべてのサンプルを検査 |

Examples:

```powershell
node ./bin/astra.js run examples/advanced.astra
node ./bin/astra.js check examples/advanced.astra
node ./bin/astra.js compile examples/vm.astra
node ./bin/astra.js vm examples/vm.astra
node ./bin/astra.js vm-file examples/vm.ab.json
node ./bin/astra.js debug examples/hello.astra
npm test
```

**日本語:** `astra`コマンドをグローバルインストールしていない場合は、上記のように`node ./bin/astra.js`を先頭につけて実行します。

## VM compatibility / VMの対応範囲

The stack VM supports declarations, expressions, arrays/maps, branches and loops; functions, closures, recursion and ordered default arguments; classes, constructors, methods, single inheritance and `super`; project-local file modules; `try/catch/finally/throw`; and asynchronous functions, methods, `await`, and `std/async`. Standard synchronous modules include `std/math`, `std/text`, `std/array`, `std/random`, `std/sequence`, and `std/json`. `VirtualMachine.run()` is the synchronous API; asynchronous programs use `VirtualMachine.runAsync()`. The `astra vm` and `astra vm-file` CLI commands use the async-capable API automatically. Unsupported syntax is rejected at compile time; the CLI does not silently fall back to the interpreter.

スタックVMは、宣言・式・配列/マップ・分岐/ループ、関数・クロージャ・再帰・左から順に評価されるデフォルト引数、クラス・コンストラクタ・メソッド・単一継承・`super`、プロジェクト内ファイルモジュール、`try/catch/finally/throw`、非同期関数・非同期メソッド・`await`・`std/async`に対応します。同期標準モジュールは `std/math`・`std/text`・`std/array`・`std/random`・`std/sequence`・`std/json` です。`VirtualMachine.run()`は同期API、非同期コードは`VirtualMachine.runAsync()`で実行します。CLIの`astra vm`と`astra vm-file`は非同期対応APIを自動的に使います。未対応構文はコンパイル時に拒否し、インタプリタへ暗黙にフォールバックしません。

## Local packages / ローカルパッケージ

A local package folder must contain an `astra-package.json` file:

ローカルパッケージのフォルダには、次の`astra-package.json`が必要です。

```json
{
  "name": "mylib",
  "version": "1.0.0",
  "entry": "main.astra"
}
```

Install it with `node ./bin/astra.js pkg add mylib ..\\mylib`, then import it:

`node ./bin/astra.js pkg add mylib ..\\mylib`で追加し、ASTRAコードから次のように読み込みます。

```astra
import "mylib" as lib
speak lib.answer
```

The package manager recursively resolves exact-version local folder dependencies and records SHA-256 content integrity in the lockfile. It has no public registry, semantic-version range solver, remote package source or signature verification.

パッケージ管理はローカルフォルダ内の依存を再帰的に解決し、lockfileにSHA-256整合性情報を記録します。公開レジストリ・semver範囲解決・リモート取得・署名検証には未対応です。

## Documentation / ドキュメント

- [Installation guide / インストールガイド](docs/INSTALLATION.md)
- [CLI reference (EN/JA) / CLIリファレンス](docs/CLI.md)
- [Language specification (EN)](docs/LANGUAGE_SPEC.md)
- [言語仕様書（日本語）](docs/LANGUAGE_SPEC_JA.md)
- [Standard library (EN)](docs/STANDARD_LIBRARY.md)
- [標準ライブラリ（日本語）](docs/STANDARD_LIBRARY_JA.md)
- [Development roadmap / 開発ロードマップ](docs/ROADMAP.md)
- [Changelog / 変更履歴](CHANGELOG.md)
- [Advanced interpreter example](examples/advanced.astra)
- [Bytecode VM example](examples/vm.astra)
- [Async/task example](examples/async.astra)

## Known limitations / 現在の制限

- The static checker is best-effort, not a formally sound or complete type system.  
  静的チェッカーは補助的な検査機能であり、完全または形式的に健全な型システムではありません。
- The VM is not yet a full language implementation; syntax outside its documented subset is rejected.  
  VMはまだ言語全体を実装しておらず、対応範囲外の構文は拒否します。
- Package management resolves exact semantic-version pins from local folders; semantic-version ranges and a public registry are not implemented.  
  パッケージ管理はローカルフォルダ内の完全一致semver pinを解決します。semver範囲指定や公開レジストリは未実装です。
- The debugger is an AST stepper, not a full IDE debugger.  
  デバッガはASTを順に実行する簡易版で、IDE統合型デバッガではありません。
- Native compilation, optimization, language server and editor extensions are not implemented. The formatter currently handles block indentation only.  
  ネイティブコンパイル・最適化・言語サーバー・エディタ拡張は未実装です。フォーマッターは現在、ブロック字下げのみを整えます。

## CI / 自動テスト

GitHub Actions tests Node.js 18, 20 and 22 on both Linux and Windows. It runs regression tests, checks examples and formatter output, exercises the PowerShell 5.1 launcher and BOM input, and compiles/runs saved VM bytecode.

GitHub ActionsではLinux・Windows双方のNode.js 18・20・22を検証します。回帰テスト・サンプル・フォーマッター・PowerShell 5.1ランチャー・BOM付き入力・保存済みVMバイトコードを確認します。

Passing CI confirms the tested paths only; it cannot prove that every possible program is error-free.  
CI成功はテスト対象の経路が正常であることを示しますが、あらゆるプログラムでエラーが起きないことを保証するものではありません。
