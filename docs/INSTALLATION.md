# Installation and usage / インストールと使い方

## Requirements / 必要環境

- Node.js 18 or later / Node.js 18以降
- npm (included with Node.js) / Node.jsに付属するnpm
- No Python or third-party runtime packages are required. / Pythonや実行時の外部パッケージは不要です。

## Windows install without Git and without global installation

Extract the `main` ZIP, open Windows PowerShell 5.1 in the extracted folder, then run:

```powershell
.\astra.ps1 --version
.\astra.ps1 run examples\hello.astra
.\astra.ps1 check examples\hello.astra
```

The launcher calls the repository's `bin/astra.js` directly. It does not require Git, Python, or a global npm installation. Node.js 18 or newer is required.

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

## Install globally / グローバルインストール

```powershell
npm install --global git+https://github.com/negitorojiamao-cell/ASTRA.git
astra --version
```

Then create a file named `hello.astra`: / `hello.astra`を作成します。

```astra
 value name := "ASTRA"
 speak "Hello, " + name
```

Run it / 実行:

```powershell
astra run hello.astra
```

## Run from a source checkout / ソースコードから実行

```powershell
git clone https://github.com/negitorojiamao-cell/ASTRA.git
cd ASTRA
node .\bin\astra.js --version
node .\bin\astra.js check .\examples\hello.astra
node .\bin\astra.js run .\examples\hello.astra
npm test
npm run check:examples
```

## Main commands / 主なコマンド

For full argument syntax and examples, see [CLI reference / CLIリファレンス](CLI.md). / 引数の詳細と例は[CLIリファレンス](CLI.md)を参照してください。

| Command | Description / 説明 |
|---|---|
| `astra run file.astra` | Execute with the interpreter / インタプリタで実行 |
| `astra check file.astra` | Parse and run best-effort static checks / 構文・簡易静的チェック |
| `astra compile file.astra` | Compile the VM-supported subset / VM対応構文をコンパイル |
| `astra vm file.astra` | Compile and run with the async-capable VM / 非同期対応VMでコンパイル・実行 |
| `astra vm-file file.ab.json` | Validate and execute saved bytecode using the async-capable VM / 非同期対応VMで保存済みバイトコードを検証・実行 |
| `astra debug file.astra` | Step through execution / ステップ実行 |
| `astra format file.astra --check` | Check two-space block indentation / 2スペースのブロック字下げを確認 |
| `astra format file.astra --write` | Rewrite canonical indentation / 標準字下げに整形して保存 |
| `astra pkg init [name]` | Create a local project manifest / プロジェクト設定を作成 |
| `astra pkg add name folder` | Add a local package / ローカルパッケージを追加 |
| `astra pkg install` | Validate packages and write lockfile / 依存関係を検証してロックファイル作成 |
| `astra pkg remove name` | Remove a local package / ローカルパッケージを削除 |
| `astra format file.astra --check` | Verify two-space block indentation / 2スペースのブロック字下げを検査 |
| `astra format file.astra --write` | Apply two-space block indentation / 2スペースのブロック字下げを適用 |

## Troubleshooting / トラブルシューティング

- If `astra` is not recognized after global installation, close and reopen PowerShell, then check `npm config get prefix` and confirm its global bin directory is on PATH.
- If Node.js is older than 18, install a current Node.js LTS release.
- Run `node .\bin\astra.js --help` from the cloned repository to see the full command list.
- `astra vm` and `astra vm-file` support async bytecode and automatically use the async-capable VM API. The JavaScript API uses `vm.run()` for synchronous bytecode and `await vm.runAsync()` for async bytecode.
- The formatter preserves expression text and normalizes block indentation only; it does not reflow expressions or normalize every token's spacing.
- The static checker is best-effort. Runtime checks remain authoritative.

- グローバルインストール後に `astra` が認識されない場合は、PowerShellを再起動し、`npm config get prefix` とPATHを確認してください。
- Node.jsが18未満の場合は、Node.jsの新しいLTS版を導入してください。
- クローンしたリポジトリ内で `node .\bin\astra.js --help` を実行すると、コマンド一覧を確認できます。
- `astra vm` と `astra vm-file` は非同期バイトコードにも対応し、非同期対応VM APIを自動的に利用します。JavaScript APIでは同期コードに `vm.run()`、非同期コードに `await vm.runAsync()` を使います。
- フォーマッターは式の文字列を維持してブロック字下げのみを整えます。式の折り返しや全トークンの空白統一は行いません。
- 静的チェッカーは補助的な検査です。実行時チェックを最終的な判定としてください。
