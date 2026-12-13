# ASTRA

**ASTRA is a custom interpreted programming language built with Node.js.**  
**ASTRAはNode.jsで実装された、独自構文を持つインタプリタ型プログラミング言語です。**

| Item | Details |
|---|---|
| Current milestone | 1.0.0 development milestone |
| Runtime | Node.js 18 or later |
| Source extension | .astra |
| Runtime dependencies | No third-party runtime packages |
| Windows support | Windows 10/11, PowerShell 5.1+ |

> **Project status / 開発状況**
>
> ASTRA can run real example programs using functions, control flow, modules, async tasks and a documented subset of bytecode VM features. It is still under active development and is not yet a production-hardened language toolchain.
>
> ASTRAは関数・制御構文・モジュール・非同期タスクなどを使った実プログラムを実行できます。ただし開発継続中であり、実運用向けに完成された言語処理系ではありません。

## Windows ZIP package / Windows ZIP版

Download the latest **ASTRA-Windows-x64** artifact from the [Windows Launcher workflow](https://github.com/negitorojiamao-cell/ASTRA/actions/workflows/windows-launcher.yml).

GitHub creates one ZIP directly from the package folder. **Extract it once.** The resulting folder contains the files directly; there is no nested ZIP.
The Windows package is rebuilt whenever the launcher, runtime, examples or this README changes.

Windows Launcherワークフローから最新の **ASTRA-Windows-x64** をダウンロードしてください。ZIPは1つだけです。展開も1回で完了し、展開先に実行ファイルやフォルダが直接表示されます。
ランチャー・実行環境・サンプル・READMEを更新すると、配布ZIPも自動的に再ビルドされます。

### Package contents / ZIPの中身

| File or folder | Purpose |
|---|---|
| ASTRA Launcher.exe | GUI editor with line numbers, syntax colors, smart indentation, Run and Check |
| ASTRA PowerShell.cmd | Double-click to run the hello-world sample, or pass CLI arguments |
| ASTRA.cmd | Command-line wrapper |
| astra.ps1 | PowerShell CLI entry point |
| bin/ and src/ | ASTRA command-line runtime |
| examples/ | Runnable ASTRA programs |
| docs/ | Language, CLI and library documentation |

**Requirement:** Node.js 18 or later must be installed and available on PATH. The EXE is a GUI launcher, not a self-contained runtime; it starts the bundled ASTRA interpreter through node.exe.

**必要環境:** Node.js 18以降をインストールし、PATHから node.exe を実行できる状態にしてください。EXEはGUIランチャーであり、Node.jsを内蔵した単体実行ファイルではありません。

### Quick start / 起動方法

1. Download ASTRA-Windows-x64 and extract it once.
2. Double-click ASTRA Launcher.exe to open the editor.
3. Or double-click ASTRA PowerShell.cmd to run examples/hello.astra.
4. To run another program from PowerShell opened in the extracted folder:

    .\ASTRA PowerShell.cmd run .\examples\sales-report.astra
    .\ASTRA PowerShell.cmd check .\examples\hello.astra

### IDE features / IDEの機能

- **Syntax colors:** comments, strings, numbers, keywords, built-ins and type names are displayed in different colors.
- **Line numbers:** a separate gutter keeps source line numbers visible while scrolling.
- **Smart indentation:** Enter carries the current indentation and adds two spaces after common block-opening lines such as if/then, loops, functions and classes.
- **File operations:** New, Open, Save and Save As, with a prompt before discarding unsaved changes.
- **Run and Check:** execute the current file or run the ASTRA checker from the toolbar.
- **Output panel:** shows program output, errors and the process exit code.
- **Caret status:** displays the current line and column.

- **構文ハイライト:** コメント・文字列・数値・キーワード・組み込み命令・型名を色分けします。
- **行番号:** スクロールに追従する行番号を表示します。
- **自動インデント:** Enterで現在の字下げを引き継ぎ、if/then・ループ・関数・クラスなどのブロック開始行では2スペース追加します。
- **ファイル操作:** 新規・開く・保存・名前を付けて保存。未保存の変更を破棄する前に確認します。
- **実行と検査:** ツールバーから現在のファイルを実行、または構文・静的検査します。
- **出力パネル:** 実行結果・エラー・プロセス終了コードを表示します。
- **カーソル位置:** 現在の行と列を表示します。

### IDE shortcuts / IDEのショートカット

| Shortcut | Action |
|---|---|
| Ctrl + N | New file |
| Ctrl + O | Open file |
| Ctrl + S | Save |
| F5 | Run current .astra file |
| Ctrl + F5 | Check current .astra file |
| Enter | Continue indentation / indent after block opener |

## First program / 最初のプログラム

Save the following as hello.astra:

    # Hello ASTRA
    speak "Hello, World!"

    value language := "ASTRA"
    speak language

    value score := 85
    if score >= 80 then
      speak "PASS"
    else
      speak "FAIL"
    end

    value count := 1
    while count <= 3 do
      speak count
      count += 1
    end

Run it:

    .\ASTRA PowerShell.cmd run .\hello.astra

Expected output:

    Hello, World!
    ASTRA
    PASS
    1
    2
    3

## Practical sample / 実用サンプル

examples/sales-report.astra demonstrates functions, arithmetic, variables, output and conditional branching:

    fn lineTotal(price: number, sold: number): number
      return price * sold
    end

    value keyboard := lineTotal(8500, 8)
    value mouse := lineTotal(3200, 15)
    value monitor := lineTotal(29800, 4)

    value totalRevenue := keyboard + mouse + monitor
    value totalUnits := 8 + 15 + 4

    speak "Revenue: " + totalRevenue + " yen"
    speak "Products sold: " + totalUnits

    if totalRevenue >= 100000 then
      speak "Status: TARGET ACHIEVED"
    else
      speak "Status: KEEP GROWING"
    end

Expected key results: Products sold: 27, Revenue: 235200 yen, and Status: TARGET ACHIEVED.

## Language features / 言語機能

Current interpreter and runtime features include:

- Numbers, strings, booleans, null, arrays and maps.
- Variable declarations, constants, type annotations and default function parameters.
- Arithmetic, comparisons and short-circuit boolean operators.
- if / else / end, while, for, break and continue.
- Functions, closures, recursion and generic functions.
- Classes, constructors, methods and single inheritance.
- Exceptions with throw, try, catch and finally.
- Async functions, tasks and await.
- File modules, local packages and standard modules.
- Best-effort static checks, source formatting and an AST step debugger.
- A stack bytecode VM for its documented supported subset.

日本語での概要:

- 数値・文字列・真偽値・null・配列・マップ
- 変数・定数・型注釈・関数のデフォルト引数
- 算術・比較・論理演算
- 条件分岐・while/for・break/continue
- 関数・クロージャ・再帰・ジェネリック関数
- クラス・コンストラクタ・メソッド・単一継承
- 例外処理・非同期関数・タスク・await
- ファイルモジュール・ローカルパッケージ・標準モジュール
- 補助的な静的検査・フォーマッター・ASTステップデバッガー
- 対応構文を限定したスタック型バイトコードVM

## CLI reference / CLIコマンド

Run commands from the extracted ASTRA directory:

    node .\bin\astra.js --version
    node .\bin\astra.js run .\examples\hello.astra
    node .\bin\astra.js check .\examples\hello.astra
    node .\bin\astra.js compile .\examples\vm.astra
    node .\bin\astra.js vm .\examples\vm.astra
    node .\bin\astra.js debug .\examples\hello.astra
    npm test
    npm run check:examples

When using the PowerShell wrapper, replace node .\bin\astra.js with .\ASTRA PowerShell.cmd.

PowerShellランチャーを使う場合は、先頭の node .\bin\astra.js を .\ASTRA PowerShell.cmd に置き換えてください。

## VM compatibility / VMの対応範囲

The stack VM supports a documented subset of ASTRA. It includes declarations, expressions, arrays/maps, branches and loops; functions, closures and recursion; classes and single inheritance; project-local file modules; exception handling; and async functions and await. Unsupported syntax is rejected during compilation; the VM command does not silently switch to the interpreter.

スタックVMはASTRA全構文を実装したものではありません。対応範囲外の構文はコンパイル時にエラーとして拒否されます。VMコマンドが自動的にインタプリタへ切り替わることはありません。

## Known limitations / 現在の制限

- The static checker is best-effort, not a formally complete type system.
- The VM does not yet support every interpreter feature.
- Local package management has no public registry or remote package resolver.
- The debugger is an AST stepper, not a full IDE debugger.
- Native compilation, optimization and a language server are not implemented.
- The Windows GUI launcher requires Node.js to be installed separately.

- 静的チェッカーは補助的な検査機能であり、完全な型システムではありません。
- VMはインタプリタの全機能には対応していません。
- パッケージ管理に公開レジストリやリモート解決機能はありません。
- デバッガーはASTステップ実行であり、統合デバッガーではありません。
- ネイティブコンパイル・最適化・Language Serverは未実装です。
- Windows GUIランチャーには別途Node.jsが必要です。

## Development and verification / 開発と検証

    npm test
    npm run check:examples
    npm run check:docs

GitHub Actions validates Node.js 18, 20 and 22 on Linux and Windows, including PowerShell 5.1 smoke tests, UTF-8 BOM input, example programs and VM execution.

GitHub ActionsではNode.js 18・20・22をLinuxとWindowsで検証し、PowerShell 5.1・UTF-8 BOM付き入力・サンプル実行・VM実行も確認します。

Passing CI confirms the tested paths only. It does not prove that every possible ASTRA program is error-free.  
CI成功はテスト対象の経路が正常であることを示すもので、あらゆるASTRAプログラムの無欠陥を保証するものではありません。
