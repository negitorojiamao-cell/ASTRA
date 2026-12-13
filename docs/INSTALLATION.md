# Installation and usage / インストールと使い方

## Requirements / 必要環境

- Node.js 18 or later / Node.js 18以降
- No Git, npm global install, Python, or third-party runtime packages are required for ZIP use. / ZIPからの利用にGit・npmのグローバルインストール・Python・外部実行時パッケージは不要です。

## Windows 11: run directly from ZIP / ZIPから直接実行

Download the ZIP for the `fix/windows-zip-setup` branch, extract it, and run the included `astra.cmd`. Do not run `npm install`.

`fix/windows-zip-setup`ブランチのZIPをダウンロード・展開し、同梱の`astra.cmd`から起動します。`npm install`は不要です。

```powershell
$zip = Join-Path $env:TEMP "ASTRA.zip"
$dest = Join-Path $env:USERPROFILE "ASTRA-ZIP"
Invoke-WebRequest "https://github.com/negitorojiamao-cell/ASTRA/archive/refs/heads/fix/windows-zip-setup.zip" -OutFile $zip
Expand-Archive $zip -DestinationPath $dest -Force
Set-Location (Join-Path $dest "ASTRA-fix-windows-zip-setup")
.\astra.cmd run .\hello.astra
```

Run the loop and modulo sample:

```powershell
.\astra.cmd run .\examples\loops.astra
```

The launcher resolves its own folder before locating `bin\astra.js`. It therefore works when the extracted directory contains spaces or is moved. Source paths are resolved from the current PowerShell directory. Double-clicking `astra.cmd` without arguments displays the CLI help and pauses; from PowerShell, pass a command such as `run .\hello.astra`.

ランチャーは自身のフォルダを基準に`bin\astra.js`を探します。展開先に空白が含まれていても、フォルダを移動しても利用できます。ソースファイルのパスはPowerShellの現在のフォルダを基準に解決されます。`astra.cmd`を引数なしでダブルクリックするとCLIヘルプを表示して停止します。PowerShellからは`run .\hello.astra`のようにコマンドを指定してください。

## Run from a source checkout / ソースコードから実行

```powershell
node .\bin\astra.js --version
node .\bin\astra.js check .\hello.astra
node .\bin\astra.js run .\hello.astra
npm test
npm run check:examples
```

## Optional global installation / 任意のグローバルインストール

Global installation is optional. Installing from a Git URL requires Git; ZIP users should use `astra.cmd` instead.

グローバルインストールは任意です。Git URLからのインストールにはGitが必要です。ZIP利用者は`astra.cmd`を使用してください。

```powershell
npm install --global git+https://github.com/negitorojiamao-cell/ASTRA.git
astra --version
```

## Main commands / 主なコマンド

| Command | Description / 説明 |
|---|---|
| `astra.cmd run file.astra` | Execute with the interpreter / インタプリタで実行 |
| `astra.cmd check file.astra` | Parse and run best-effort static checks / 構文・簡易静的チェック |
| `astra.cmd compile file.astra` | Compile the VM-supported subset / VM対応構文をコンパイル |
| `astra.cmd vm file.astra` | Execute with the stack VM / スタックVMで実行 |
| `astra.cmd vm-file file.ab.json` | Validate and execute saved bytecode / 保存済みバイトコードを検証・実行 |
| `astra.cmd debug file.astra` | Step through execution / ステップ実行 |
| `astra.cmd pkg init [name]` | Create a local project manifest / プロジェクト設定を作成 |

## Troubleshooting / トラブルシューティング

- If the launcher says Node.js is missing, install Node.js 18 or later and reopen PowerShell.
- If a source file was saved with a UTF-8 BOM by Windows PowerShell 5.1, ASTRA removes a BOM at the beginning of the file automatically.
- Syntax and file-read errors include the resolved source path.
- VM compilation intentionally rejects syntax the VM does not support. Use `run` for the full interpreter.

- Node.jsが見つからない場合はNode.js 18以降をインストールし、PowerShellを開き直してください。
- Windows PowerShell 5.1でUTF-8 BOM付き保存されたソースも、ファイル先頭のBOMを自動除去します。
- 構文エラーとファイル読み込みエラーには解決済みファイルパスが表示されます。
- VM未対応構文はVMコンパイルで拒否されます。全機能を使う場合は`run`を利用してください。
