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
| `astra vm <file.astra>` | Compile and execute on the stack VM. The CLI uses the async-capable VM API. / スタックVMでコンパイル・実行します。非同期対応APIを利用します。 |
| `astra vm-file <file.ab.json>` | Validate and execute saved bytecode. / 保存済みバイトコードを検証して実行します。 |
| `astra debug <file.astra>` | Step through interpreter execution. / インタプリタをステップ実行します。 |
| `astra lsp` | Start the stdio Language Server Protocol service. / 標準入出力でLSPサーバーを起動します。 |
| `astra format <file.astra>` | Write formatted source to standard output. / 整形結果を標準出力へ出します。 |
| `astra format <file.astra> --write` | Rewrite the file. / ファイルを整形結果で上書きします。 |
| `astra format <file.astra> --check` | Exit with an error if indentation is not canonical. / 字下げが標準形式でない場合はエラー終了します。 |
| `astra pkg init [name]` | Create `astra.json` and an initial lockfile. / `astra.json`と初期lockfileを作成します。 |
| `astra pkg add <name> <local-folder>` | Copy a local package and its local transitive dependencies. / ローカルパッケージとローカル推移依存をコピーします。 |
| `astra pkg install` | Verify the manifest, lockfile, installed metadata and package integrity. / manifest・lockfile・導入済みメタデータ・内容整合性を検証します。 |
| `astra pkg remove <name>` | Remove a package unless another installed package depends on it. / 他パッケージから必要とされていない場合に削除します。 |
| `astra --version` | Print the CLI version. / CLIバージョンを表示します。 |
| `astra --help` | Print command help. / コマンドヘルプを表示します。 |

## Language Server Protocol / 言語サーバー

Start the language server from the project root or configure your editor to launch `node ./bin/astra.js lsp` (or the installed `astra lsp` command) using stdio. The current server supports full-document synchronization, syntax and static-type diagnostics, basic keyword/type/symbol completion, hover details, same-document definition lookup, and document symbols. It does not yet provide workspace-wide indexing, import-aware cross-file navigation, rename/refactoring, or code actions.

エディタ側のLSPクライアントから標準入出力方式で `node ./bin/astra.js lsp`（またはインストール済みの `astra lsp`）を起動します。現時点では全文同期、構文・静的型診断、キーワード・型・識別子補完、ホバー情報、同一ファイル内の定義ジャンプ、ドキュメントシンボルに対応します。ワークスペース全体の索引、importをまたぐ複数ファイル間ジャンプ、リネーム・リファクタリング、コードアクションは未対応です。

## VM execution / VMでの実行

The interpreter command `run` is the reference runtime. The VM supports the documented bytecode subset, including `finally`, default parameters, async functions, `await`, and `std/async`.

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

Package versions use exact semantic-version pins (`major.minor.patch`, with optional prerelease/build metadata). Local transitive dependencies are resolved from folders declared by each package. The version 2 lockfile records SHA-256 content integrity and is checked against the project manifest and installed package metadata.

パッケージのバージョンは完全一致のsemver pin（`major.minor.patch`。任意のprerelease/build metadata付き）を使います。ローカル推移依存は各パッケージが指定したフォルダから解決します。lockfile version 2にはSHA-256内容整合性を記録し、プロジェクトmanifestと導入済みパッケージメタデータに照合します。

Version ranges, remote URLs, a public registry, signature verification and automatic network fetching are not implemented. A package dependency must resolve to a local folder.

バージョン範囲指定・リモートURL・公開レジストリ・署名検証・ネットワークからの自動取得は未実装です。依存パッケージはローカルフォルダに解決する必要があります。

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
```

GitHub Actions runs the regression suite and example checks on Node.js 18, 20 and 22 on Linux and Windows, including the PowerShell 5.1 launcher smoke tests.

GitHub ActionsではLinux・Windows双方でNode.js 18・20・22を使って回帰テストとサンプル検査を行い、PowerShell 5.1ランチャーも確認します。
