# ASTRA

**A custom interpreted programming language built with Node.js.**  
**Node.jsで実装された、独自構文を持つインタプリタ型プログラミング言語です。**

- **Release / リリース:** 1.0.0 development milestone / 開発マイルストーン
- **Runtime / 実行環境:** Node.js 18+ / Node.js 18以降
- **Source extension / ソース拡張子:** `.astra`
- **Dependencies / 依存関係:** No third-party runtime dependencies / 実行時の外部依存パッケージなし

> **Status / 状態:** ASTRA can run small programs and experiments, but it is not yet a production-hardened language toolchain.  
> ASTRAは小規模なプログラムや実験に利用できますが、実運用向けに十分な堅牢性を備えた言語処理系として完成したわけではありません。

## Windows ZIP package / Windows ZIP版

Download the `ASTRA-Windows-x64` artifact from the Windows Launcher workflow. GitHub packages the folder as a single ZIP. Extract it once; the extracted folder contains the files directly. There is no ZIP nested inside the ZIP.

Windows Launcherワークフローの `ASTRA-Windows-x64` artifactをダウンロードしてください。GitHubがフォルダを1つのZIPにまとめます。ZIPを1回だけ展開すれば、ファイルが直接表示されます。ZIPの中に別のZIPは入れません。

The extracted folder includes:

- `ASTRA Launcher.exe` — GUI editor with New/Open/Save/Run/Check.
- `ASTRA PowerShell.cmd` — double-click to run the included hello-world sample; or pass CLI arguments.
- `astra.ps1` — PowerShell CLI entry point.
- `ASTRA.cmd` — command-line wrapper.
- `bin/`, `src/` — ASTRA runtime.
- `examples/` — runnable sample programs.

**Requirement / 必要環境:** Node.js 18 or later must be installed and available on PATH. The launcher is not a self-contained runtime.

### Quick start / 起動方法

1. Extract the ZIP once.
2. Double-click `ASTRA Launcher.exe` for the editor.
3. Or double-click `ASTRA PowerShell.cmd` to run `examples/hello.astra`.
4. To run another file from PowerShell in the extracted folder:

```powershell
.\ASTRA PowerShell.cmd run .\examples\advanced.astra
.\ASTRA PowerShell.cmd check .\examples\hello.astra
```

## First working program / 最初の実行プログラム

Save as `hello.astra`:

```astra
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
```

Run it:

```powershell
.\ASTRA PowerShell.cmd run .\hello.astra
```

Expected output:

```text
Hello, World!
ASTRA
PASS
1
2
3
```

## More working examples / 追加サンプル

- `examples/advanced.astra` — functions, classes, loops, standard modules and exception handling.
- `examples/vm.astra` — program for the supported bytecode VM subset.
- `examples/async.astra` — async functions, tasks and await.

## Development / 開発

```powershell
node .\bin\astra.js --version
node .\bin\astra.js check .\examples\hello.astra
node .\bin\astra.js run .\examples\hello.astra
npm test
npm run check:examples
```

ASTRA is an evolving language project. Passing tests establish only the tested behavior; they do not guarantee that every possible program is error-free.
