# ASTRA CLI Reference / ASTRA CLIリファレンス

This reference describes the commands implemented by `bin/astra.js`. Run commands from a project directory or pass the path to an ASTRA source file. Node.js 18 or later is required.

この文書は `bin/astra.js` に実装されているCLIコマンドを説明します。プロジェクトのルートから実行するか、ASTRAソースファイルのパスを指定してください。Node.js 18以降が必要です。

## Invocation / 起動方法

From a source checkout / ソースコードから:

```powershell
node .\bin\astra.js --help
node .\bin\astra.js run .\examples\hello.astra
```

After global installation / グローバルインストール後:

```powershell
astra --help
astra run examples\hello.astra
```

On Windows, the repository also includes a PowerShell 5.1 launcher / WindowsではPowerShell 5.1用ランチャーも利用できます:

```powershell
.\astra.ps1 run .\examples\hello.astra
```

## Commands / コマンド一覧

| Command | Behavior / 動作 |
|---|---|
| `astra run <file.astra>` | Execute with the tree-walking interpreter. / インタプリタで実行します。 |
| `astra check <file.astra>` | Parse and run best-effort static checks. / 構文解析と補助的な静的型検査を行います。 |
| `astra compile <file.astra> [output.ab.json]` | Compile VM-supported syntax to validated JSON bytecode. / VM対応構文をJSONバイトコードへ変換します。 |
| `astra compile <file.astra> --optimize` | Apply conservative scalar constant folding before writing bytecode. / バイトコード保存前に保守的なスカラー定数畳み込みを適用します。 |
| `astra vm <file.astra> --optimize` | Compile and run with the optional scalar constant-folding pass. / 任意指定のスカラー定数畳み込みを適用してVMで実行します。 |
| `astra vm <file.astra> --debug` | Compile and run on the VM under the interactive ADP debugger. / VMで実行し、ADPデバッガーを起動します。 |
| `astra vm <file.astra>` | Compile and execute on the stack VM. The CLI uses the async-capable VM API. / スタックVMでコンパイル・実行します。非同期対応APIを利用します。 |
| `astra vm-file <file.ab.json>` | Validate and execute saved bytecode. / 保存済みバイトコードを検証して実行します。 |
| `astra vm-file <file.ab.json> --debug` | Debug validated saved bytecode with the VM debugger. / 検証済み保存バイトコードをVMデバッガーで実行します。 |
| `astra debug <file.astra>` | Interactive interpreter debugger with conditional breakpoints, expression evaluation, stepping, variable inspection/expansion, watches and call stack. / 条件付きブレークポイント・式評価・ステップ実行・変数確認／展開・ウォッチ・コールスタックに対応したInterpreterデバッガー。 |
| `astra debug <file.astra> --vm` | Use the same debugger with the bytecode VM. / 同じデバッガーをバイトコードVMで使用します。 |
| `astra lsp` | Start the stdio Language Server Protocol service. / 標準入出力でLSPサーバーを起動します。 |
| `astra test <file.astra>` | Run top-level `test_<name>` functions and return a failing exit code if any test fails. / トップレベルの `test_<名前>` 関数を実行し、失敗があれば非ゼロ終了コードを返します。 |
| `astra format <file.astra>` | Write formatted source to standard output. / 整形結果を標準出力へ出します。 |
| `astra format <file.astra> --write` | Rewrite the file. / ファイルを整形結果で上書きします。 |
| `astra format <file.astra> --check` | Exit with an error if indentation is not canonical. / 字下げが標準形式でない場合はエラー終了します。 |
| `astra pkg init [name]` | Create `astra.json` and an initial lockfile. / `astra.json`と初期lockfileを作成します。 |
| `astra pkg add <name> <local-folder>` | Copy a local package and its local transitive dependencies. / ローカルパッケージとローカル推移依存をコピーします。 |
| `astra pkg install` | Verify the manifest, lockfile, installed metadata and package integrity. / manifest・lockfile・導入済みメタデータ・内容整合性を検証します。 |
| `astra pkg remove <name>` | Remove a package unless another installed package depends on it. / 他パッケージから必要とされていない場合に削除します。 |
| `astra --version` | Print the CLI version. / CLIバージョンを表示します。 |
| `astra --help` | Print command help. / コマンドヘルプを表示します。 |

## ASTRA test framework / ASTRAテストフレームワーク

Import `std/test` and declare top-level zero-argument functions named `test_<name>`. Run them with `astra test file.astra`. Tests run in deterministic name order; a failed case is reported but does not prevent later cases from running. The process exits with code 1 if any test fails or if no test functions are found. `std/test` provides `assert`, `equal`, `notEqual`, `deepEqual`, `contains` and `fail`.

`std/test` をimportし、トップレベルに引数なしの `test_<名前>` 関数を定義します。`astra test file.astra` で実行できます。テストは名前順で実行され、失敗したケースがあっても後続を続けます。1件でも失敗、またはテスト関数がない場合は終了コード1です。`std/test` は `assert`・`equal`・`notEqual`・`deepEqual`・`contains`・`fail` を提供します。

```astra
import "std/test" as test

fn test_addition()
  test.equal(2 + 2, 4)
end
```

## Standard library additions / 標準ライブラリの追加

- `std/fs`: `readText`, `writeText`, `exists`, `list`. Access is restricted to the project directory; symlink traversal is rejected. Writes require an existing parent directory.
- `std/path`: `join`, `resolve`, `normalize`, `basename`, `dirname`, `extname`, `isAbsolute`, `relative`.
- `std/time`: `now`, `unix`, `iso`, `parse`.
- `std/csv`: `parse` and `stringify`, including quoted fields and doubled quotes.
- `std/http`: asynchronous `get(url, timeoutMs?)` and `post(url, body, contentType?, timeoutMs?)`. Only HTTP/HTTPS are accepted; timeout is 1–30,000 ms. Responses are maps with `status`, `ok`, `body` and `headers`.

`std/fs` のファイル操作はプロジェクトディレクトリ内に限定し、シンボリックリンク経由のアクセスを拒否します。書き込み先の親ディレクトリは事前に必要です。`std/http` はHTTP/HTTPSのみを扱い、タイムアウトは1～30,000ミリ秒です。

## Language Server Protocol / 言語サーバー

Start the language server from the project root or configure your editor to launch `node ./bin/astra.js lsp` (or the installed `astra lsp` command) using stdio. The server supports full-document synchronization, syntax and static-type diagnostics, keyword/type/symbol completion, hover, document symbols, bounded workspace indexing, workspace symbol search, and import-aware navigation to exported declarations in local `.astra` files. It also supports same-document reference lookup, renaming imported module aliases and a quick fix for duplicate imports. Workspace indexing skips hidden/build/dependency directories, symbolic links, files larger than 512 KiB, and stops at 1,000 files or 16 MiB total. General symbol rename/refactoring, cross-file references and broader code actions remain future work.

エディタ側のLSPクライアントから標準入出力方式で `node ./bin/astra.js lsp`（またはインストール済みの `astra lsp`）を起動します。全文同期、構文・静的型診断、キーワード・型・識別子補完、ホバー、ドキュメントシンボルに加え、上限付きワークスペース索引、ワークスペースシンボル検索、ローカル `.astra` ファイルのexport宣言へのimport越し定義ジャンプに対応します。同一ファイル内の参照検索、import別名のリネーム、重複importのクイックフィックスも利用できます。索引対象は隠し/ビルド/依存関係フォルダー、シンボリックリンク、512 KiB超のファイルを除外し、最大1,000ファイルまたは合計16 MiBで停止します。一般的なシンボルのリファクタリング、複数ファイル参照検索、広範なコードアクションは今後の課題です。

## VM execution / VMでの実行

The interpreter command `run` is the reference runtime. The VM supports the documented bytecode subset, including `finally`, default parameters, async functions, `await`, and `std/async`. The optional `--optimize` pass currently performs conservative scalar constant folding only; it does not guarantee a speedup for every program.

`run`は基準となるインタプリタ実行です。VMは仕様書に記載したバイトコード対応範囲を実行し、`finally`・デフォルト引数・非同期関数・`await`・`std/async`にも対応します。

The JavaScript API separates synchronous and asynchronous execution:

JavaScript APIでは同期・非同期の実行方法を分けています。

```js
import { Lexer } from "./src/lexer.js";
import { Parser } from "./src/parser.js";
import { BytecodeCompiler, VirtualMachine } from "./src/bytecode.js";

const source = 'import "std/async" as async\nspeak await async.resolve("ready")';
const program = new Parser(new Lexer(source).scan()).parse();
const code = new BytecodeCompiler().compile(program);

await new VirtualMachine(console.log).runAsync(code);
```

- Use `vm.run(code)` when the program is synchronous.
- Use `await vm.runAsync(code)` when it can suspend at `await` or call async functions.
- `astra vm` and `astra vm-file` automatically call the async-capable API.
- Unsupported ASTRA constructs fail during VM compilation; the CLI does not silently switch to the interpreter.

- 同期プログラムには `vm.run(code)` を使います。
- `await` や非同期関数を使う場合は `await vm.runAsync(code)` を使います。
- CLIの `astra vm` と `astra vm-file` は非同期対応APIを自動的に呼び出します。
- VM未対応の構文はコンパイル時にエラーとなり、インタプリタへ暗黙に切り替わることはありません。

## Local packages / ローカルパッケージ

Create a project manifest:

プロジェクト設定ファイルを作成します:

```powershell
astra pkg init my_app
astra pkg add mylib ..\mylib
astra pkg install
```

A package directory contains `astra-package.json`:

パッケージのフォルダには `astra-package.json` を配置します:

```json
{
  "name": "mylib",
  "version": "1.2.3",
  "entry": "main.astra",
  "dependencies": {}
}
```

Package versions use semantic-version ranges (`1.2.3`, `^1.2.0`, `~1.2.0`, comparator sets such as `>=1.0.0 <2.0.0`, and `1.x` wildcards). Resolved local package versions are written as exact pins in the manifest and version 2 lockfile. Local transitive dependencies are resolved from folders declared by each package; the lockfile records SHA-256 content integrity and is checked against the project manifest and installed package metadata.

パッケージの依存指定はsemver範囲に対応します（`1.2.3`、`^1.2.0`、`~1.2.0`、`>=1.0.0 <2.0.0`、`1.x`など）。解決された導入バージョンはmanifestとlockfileに完全一致のバージョンとして固定します。ローカル推移依存は各パッケージが指定したフォルダから解決し、lockfile version 2ではSHA-256内容整合性を検証します。

Remote URLs, a public registry, signature verification and automatic network fetching are not implemented. A package dependency must resolve to a local folder.

リモートURL・公開レジストリ・署名検証・ネットワークからの自動取得は未実装です。依存パッケージはローカルフォルダに解決する必要があります。

## Formatting / フォーマット

The formatter parses the complete source before writing output and is idempotent for supported syntax. Its current style operation normalizes two-space block indentation and line endings; it preserves expression text, token spacing and line wrapping.

フォーマッターは出力前にソース全体を構文解析し、対応構文では冪等に動作します。現在の整形対象は2スペースのブロック字下げと改行コードです。式の文字列・トークン間の空白・行の折り返しは変更しません。

```powershell
astra format examples\hello.astra
astra format examples\hello.astra --check
astra format examples\hello.astra --write
```

## Diagnostics / エラー診断

CLI diagnostics use `file:line:column: message`. Syntax errors, static type errors, runtime errors, VM compilation/runtime errors and package-manager errors are associated with a source or manifest file. When a diagnostic has no specific source location, the CLI uses line 1, column 1 as a fallback.

CLIの診断は `file:line:column: message` 形式です。構文エラー・静的型エラー・実行時エラー・VMコンパイル/実行エラー・パッケージ管理エラーをソースファイルまたはmanifestファイルに関連付けます。具体的な位置が得られない診断は行1・列1を代替位置として表示します。

The static checker is best-effort, not a formally sound type system. A successful `check` does not replace runtime validation.

静的チェッカーは補助的な検査機能であり、形式的に健全な型システムではありません。`check`の成功は実行時検査の代わりにはなりません。

## Testing / テスト

```powershell
npm test
npm run check:examples
npm run check:docs
npm run benchmark
```

GitHub Actions runs the regression suite, example/documentation checks and interpreter/VM benchmark parity on Node.js 18, 20 and 22 on Linux and Windows, including PowerShell 5.1 launcher smoke tests. A separate scheduled workflow expands the deterministic fuzz iteration counts.

GitHub ActionsではLinux・Windows双方でNode.js 18・20・22を使って回帰テスト・サンプル/ドキュメント検査・インタプリタ/VMのベンチマーク適合性検査を行い、PowerShell 5.1ランチャーも確認します。別の定期実行ワークフローではファジングの反復数を増やします。

## Benchmarking / ベンチマーク

Run `npm run benchmark` to compare the same deterministic loop workload across the interpreter, bytecode VM and optimized VM. The command verifies identical output and reports compile/optimization time plus median, p95 and mean execution time. Results are informational and depend on Node.js, hardware and system load; they are not a cross-machine performance guarantee.

## Interactive debugger / 対話型デバッガー

The `astra debug file.astra` command starts in step mode. Commands are entered at each pause:

| Command | Description |
|---|---|
| `s` / Enter | Step into the next AST node |
| `n` | Step over the current node |
| `b <line>` | Toggle an unconditional line breakpoint |
| `b <line> if <expression>` | Set a conditional line breakpoint; the expression is evaluated in the current local scope |
| `bl` | List active breakpoints |
| `c` | Continue until a breakpoint or program end |
| `v` | List visible local and outer variables |
| `p <expression>` | Evaluate and display an expression in the current scope |
| `w <name>` | Toggle a variable watch |
| `stack` | Display the language call stack |
| `q` | End the debug session |

条件式と `p` の式評価は現在の実行スコープを参照します。デバッガー自身の評価によって通常のステップ停止が再帰的に発生しないよう抑制されます。式評価は関数呼び出しなどの副作用を起こす可能性があるため、読み取り専用とは限りません。


## Debugger and ADP v1 / デバッガーとADP v1

The interpreter and bytecode VM share a `DebugSession` and `DebugAdapter`. The CLI routes its interactive commands through the adapter instead of maintaining a separate debugger state for each engine. ADP v1 validates JSON request, response and event envelopes and exposes commands for initialization, breakpoint management, continue/step control, state inspection, variable expansion, expression evaluation and termination.

InterpreterとバイトコードVMは、共通の `DebugSession` と `DebugAdapter` を使用します。CLIはエンジンごとに別々のデバッグ状態を持たず、対話コマンドをアダプター経由で処理します。ADP v1はJSONリクエスト・レスポンス・イベント形式を検証し、初期化、ブレークポイント管理、続行／ステップ制御、状態確認、変数展開、式評価、終了の各操作を提供します。

Interactive commands / 対話コマンド:

| Input | Behavior / 動作 |
|---|---|
| `b <line> [if <expression>]` | Set a line breakpoint, optionally conditional. Enter without a condition to remove that line's breakpoint. / 条件付き行ブレークポイントを設定。条件なしで同じ行を入力すると削除。 |
| `bl` | List breakpoints and hit counts. / 一覧とヒット数を表示。 |
| `enable <line>` / `disable <line>` | Toggle a breakpoint. / 有効／無効を切り替え。 |
| `s`, `n`, `out`, `c` | Step into, step over, step out, continue. / ステップイン、オーバー、アウト、続行。 |
| `v`, `p <expression>`, `x <id>` | Inspect variables, evaluate an expression, expand a snapshot value. / 変数確認、式評価、スナップショット値の展開。 |
| `w <name>`, `stack`, `q` | Toggle a watch, show call stack, terminate debugging. / 監視変数切替、コールスタック表示、デバッグ終了。 |

The current adapter is an in-process API used by the CLI; the repository does not yet expose a standalone ADP stdio/socket server or a graphical debugger.

現在のアダプターはCLIが使用するプロセス内APIです。独立したADP stdio／ソケットサーバーとGUIデバッガーは未実装です。
