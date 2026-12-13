# Installation and usage / インストールと使い方

## Requirements / 必要環境

- Node.js 18 or later / Node.js 18以降
- npm (included with Node.js) / Node.jsに付属するnpm
- No Python or third-party runtime packages are required. / Pythonや実行時の外部パッケージは不要です。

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
node .\bin\astra.js serve
npm test
npm run check:examples
```

## Browser editor / ブラウザエディタ

Start the local editor from the ASTRA project folder:

```powershell
node .\bin\astra.js serve
```

The browser opens at `http://127.0.0.1:4317`. Keep the terminal window open while using the editor; press Ctrl+C there to stop the server. Choose another port with `node .\bin\astra.js serve 4320` if 4317 is already in use. The editor can open and save `.astra` files through your browser. It does not expose a network-accessible server.

ASTRAプロジェクトのフォルダで上記を実行すると、`http://127.0.0.1:4317`がブラウザで開きます。利用中はターミナルを閉じず、停止するときはCtrl+Cを押してください。4317番ポートが使用中なら`node .\bin\astra.js serve 4320`のように変更できます。ブラウザから`.astra`ファイルを開いたり保存したりできます。サーバーは外部ネットワークには公開されません。

## Main commands / 主なコマンド

| Command | Description / 説明 |
|---|---|
| `astra run file.astra` | Execute with the interpreter / インタプリタで実行 |
| `astra check file.astra` | Parse and run best-effort static checks / 構文・簡易静的チェック |
| `astra compile file.astra` | Compile the VM-supported subset / VM対応構文をコンパイル |
| `astra vm file.astra` | Execute with the stack VM / スタックVMで実行 |
| `astra vm-file file.ab.json` | Validate and execute saved bytecode / 保存済みバイトコードを検証・実行 |
| `astra debug file.astra` | Step through execution / ステップ実行 |
| `astra serve [port]` | Start local browser editor / ローカルブラウザエディタを起動 |
| `astra pkg init [name]` | Create a local project manifest / プロジェクト設定を作成 |
| `astra pkg add name folder` | Add a local package / ローカルパッケージを追加 |
| `astra pkg install` | Validate packages and write lockfile / 依存関係を検証してロックファイル作成 |
| `astra pkg remove name` | Remove a local package / ローカルパッケージを削除 |

## Troubleshooting / トラブルシューティング

- If `astra` is not recognized after global installation, close and reopen PowerShell, then check `npm config get prefix` and confirm its global bin directory is on PATH.
- If Node.js is older than 18, install a current Node.js LTS release.
- Run `node .\bin\astra.js --help` from the cloned repository to see the full command list.
- VM compilation intentionally rejects language features that the VM does not support. Use `astra run` for the complete interpreter feature set.

- グローバルインストール後に `astra` が認識されない場合は、PowerShellを再起動し、`npm config get prefix` とPATHを確認してください。
- Node.jsが18未満の場合は、Node.jsの新しいLTS版を導入してください。
- クローンしたリポジトリ内で `node .\bin\astra.js --help` を実行すると、コマンド一覧を確認できます。
- VM未対応の構文はVMコンパイルで拒否されます。言語機能をすべて使う場合は `astra run` を利用してください。
