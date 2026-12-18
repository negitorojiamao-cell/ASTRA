# ASTRA

![ASTRA アプリケーションアイコン（最新ICOから生成）](assets/astra-icon.png)

**ASTRAはNode.jsで実装された、独自構文を持つインタプリタ型プログラミング言語です。**

[English README](README.md) · [言語仕様（日本語）](docs/LANGUAGE_SPEC_JA.md) · [Language specification](docs/LANGUAGE_SPEC.md)

| 項目 | 内容 |
|---|---|
| プロジェクトバージョン | 1.0.0 開発マイルストーン（安定版リリースではありません） |
| ソース拡張子 | `.astra` |
| 実行環境 | Node.js 18以降 |
| Windows GUI | Windows 10/11、.NET Framework 4.8（公式ZIPにNode.js 22 x64を同梱） |
| 実行時パッケージ | 通常実行にサードパーティnpmパッケージは不要 |

> **開発状況：2026年12月17日に開発を再開しました。**  
> 型システムの信頼性向上とインタプリタ・VMの互換性を最初の対象として、機能を段階的に実装・検証しています。ASTRAは引き続き開発マイルストーン段階であり、安定版または本番運用向けに堅牢化された言語処理系ではありません。リリース日程は未定です。

## プロジェクトの目的

ASTRAは、独自言語の処理系を一通り構築する実験的なプロジェクトです。独自構文の字句解析・構文解析・ASTから、インタプリタ、独立したバイトコードVM、静的診断、エディタ連携までを一つのリポジトリで検証します。既存の汎用言語を置き換えることを目標にはせず、明確な言語仕様と検証可能な実装を重視します。インタプリタを基準実行環境とし、VMは文書化された対応範囲から共通適合性テストを通じて互換性を高めています。

## Windows版（mainブランチからダウンロード）

このリポジトリでは **`main` ブランチを配布元**として扱います。

1. GitHubの [ASTRAリポジトリ](https://github.com/negitorojiamao-cell/ASTRA) を開く。
2. **Code → Download ZIP** を選択する。
3. ZIPを展開する。
4. ルート直下の `ASTRA Launcher.exe` を起動する。

`main` でWindowsビルドが成功すると、GUIランチャー本体と `ASTRA.ico` も同じブランチに反映されます。ソース、`bin/`、`src/`、`examples/` は同じ展開フォルダーに置いたまま使用してください。`v*` タグによるビルドでは、バージョン付きWindows ZIPとSHA-256チェックサムを[GitHub Releases](https://github.com/negitorojiamao-cell/ASTRA/releases)に公開します。`main` のZIPは開発中のスナップショットです。利用可能ならタグ付きリリースを使用してください。

### ZIPの内容

| ファイル／フォルダー | 用途 |
|---|---|
| `ASTRA Launcher.exe` | Windows GUIエディター |
| `ASTRA.ico` | 16〜256pxを内包したWindowsアプリケーションアイコン |
| `assets/astra-icon.ico` | Windowsアイコンの正本（複数サイズ・透明背景） |
| `assets/astra-icon.png` | README表示用プレビュー。Windowsビルド時にICOから生成 |
| `ASTRA PowerShell.cmd` | ダブルクリックで標準サンプルを実行、またはCLI引数を指定 |
| `ASTRA.cmd` | コマンドライン用ラッパー |
| `astra.ps1` | PowerShell CLIエントリーポイント |
| `bin/`、`src/` | ASTRAの実行環境と言語実装 |
| `runtime/` | ポータブルNode.js 22 x64とライセンス通知 |
| `examples/` | `.astra` のサンプルプログラム |
| `docs/` | 言語仕様・CLI・VMのドキュメント |
| `README.md`、`README.ja.md` | 英語・日本語の説明書 |

### 必要環境

- Windows 10 または Windows 11。
- 公式Windows ZIPにはポータブルNode.js 22 x64を同梱しています。**GUI・CMD・PowerShellランチャーの利用に別途Node.jsをインストールする必要はありません。**
- 同梱ランタイムがないソースチェックアウトでは、`PATH` 上のNode.js 18以降にフォールバックします。
- ZIP版の利用にGit、Python、グローバルnpmインストールは必要ありません。

リポジトリSecretsに `WINDOWS_SIGNING_PFX_BASE64` と `WINDOWS_SIGNING_PFX_PASSWORD` を設定すると、タグ付きGitHub ReleaseのビルドにAuthenticode署名を適用します。PR・mainブランチのビルドには署名用Secretsを渡さず、未署名のままです。未署名のビルドではWindows SmartScreenや発行元不明の警告が表示される場合があります。

### GUIの起動方法

1. `main` ブランチの **Code → Download ZIP** からダウンロード。
2. ZIPを展開。
3. ルート直下の `ASTRA Launcher.exe` をダブルクリック。
4. **Open**で既存の `.astra` を開くか、**New**で新規作成。
5. **Run**で実行、**Check**でチェッカーを実行。

### PowerShell版の起動方法

`ASTRA PowerShell.cmd` をダブルクリックすると、`examples/hello.astra` を実行します。

展開したフォルダーでPowerShellを開き、別のサンプルを実行する場合：

```powershell
.\ASTRA PowerShell.cmd run .\examples\sales-report.astra
.\ASTRA PowerShell.cmd check .\examples\hello.astra
```

CMDラッパーは、子プロセスとして起動するPowerShellに限って実行ポリシーのバイパスを指定します。ユーザーの永続的な実行ポリシー設定は変更しません。署名されていない `astra.ps1` を直接実行すると、ローカルのPowerShellポリシーで拒否される場合があります。その場合はCMDラッパーまたはGUIを使用してください。

## IDEの機能

- `.astra` ファイルの新規作成・開く・保存・名前を付けて保存。
- ワークスペースのサイドバーから同梱サンプルを直接開く。保存確認を通してから切り替える。
- English／日本語のUI切替。選択した言語はWindowsユーザーごとに保存され、次回起動時にも維持。
- ウィンドウを閉じるときやファイルを切り替えるときは保存確認を表示。
- Run／Checkは未保存の編集内容をそのまま実行・検査し、保存を要求しない。一時ソースは処理終了後に削除され、元ファイルは変更しない。
- WindowsのDPIスケーリングに対応し、行番号をアンチエイリアス表示。エディターの文字サイズも拡大。
- コメント・文字列・数値・キーワード・組み込み命令・型名の構文色分け。
- 行番号ガター。
- Enterで現在の字下げを引き継ぎ、一般的なブロック開始文の後に追加インデント。
- Run／Checkボタンとキーボードショートカット。
- 標準出力・エラー・プロセス終了コードを表示し、ワンクリックで消去できる出力パネル。
- 現在の行・列の表示。

### キーボードショートカット

| キー | 動作 |
|---|---|
| `Ctrl + N` | 新規作成 |
| `Ctrl + O` | ファイルを開く |
| `Ctrl + S` | 保存 |
| `F5` | 現在のファイルを実行 |
| `Ctrl + F5` | 現在のファイルを検査 |
| `Enter` | インデントを継続／追加 |

## IDEデザインシステム

IDEはモバイル画面の模倣ではなく、編集領域を最大化するデスクトップ構成です。左のワークスペースは同梱サンプルへの入口、上部はファイル操作と実行操作、下部は実行結果に役割を分離しています。

| 役割 | トークン | 色 |
|---|---|---|
| アプリ背景 | Background | #0A111D |
| ヘッダー | Header | #0F1929 |
| ワークスペース | Sidebar | #0E1827 |
| エディター | Editor | #0B1320 |
| コンソール | Console | #090F19 |
| 区切り線 | Border | #1F2F43 |
| 基本文字 | Text | #E2ECF7 |
| 補助文字 | Muted | #879AB1 |
| ASTRAアクセント | Accent | #56DAED |
| 成功 | Success | #6CD9A6 |
| 注意 | Warning | #F0C26F |
| エラー | Error | #FF8B97 |

**文字と余白：** UIはSegoe UI、ソースコードとコンソールはConsolasを使用します。ボタンは約9pt、補助ラベルは8pt、コードは12.5ptを基準にします。余白は4/8/12/16pxの増分を使い、長いファイル名・状態メッセージは省略表示して隣の操作を押し出さないようにします。

**レイアウト：** ヘッダー64px、ツールバー50px、下部ステータス32px。左ワークスペースは初期幅222pxで、ウィンドウ幅に合わせて分割位置を調整できます。エディターを主役にし、出力パネルは下側に分離。ツールバーは狭い場合に横スクロールし、出力には独立したClear操作を置きます。

**状態表示：** 保存済み／未保存、実行中、成功、注意、エラーを同じステータス領域で色分けします。Runだけを塗りつぶしの主ボタンにし、Checkは二次ボタンとして扱います。ツールチップでF5、Ctrl+F5などのショートカットを案内します。

## 最初のプログラム

`hello.astra` として保存します。

```astra
speak "Hello, World!"
value language := "ASTRA"
speak language
```

IDEの **Run** ボタン、または次のコマンドで実行します。

```powershell
.\ASTRA PowerShell.cmd run .\hello.astra
```

期待される出力：

```text
Hello, World!
ASTRA
```

## 同梱サンプル

- `examples/hello.astra` — 出力、変数、条件分岐、ループ。
- `examples/sales-report.astra` — 関数、算術演算、マップ、条件付きレポート。ASTRA IDE上で実行成功を確認した売上計算サンプルです。
- `examples/async.astra` — 非同期関数、タスク、`await`。
- `examples/vm.astra` — 公開されているVM対応範囲を対象にしたプログラム。

## 乱数生成（std/random）

`std/random` モジュールを読み込むと、Pythonの `random` モジュールに近い名前と使い方で乱数を生成できます。乱数アルゴリズム自体はASTRA独自のものです。

```astra
import "std/random" as rng

rng.seed(42) // ASTRA内で同じ乱数列を再現するためのシード

speak rng.random()              // 0.0以上1.0未満の小数
speak rng.randint(1, 100)       // 1〜100（両端を含む）整数
speak rng.integer(1, 100)       // ASTRA互換の整数関数
speak rng.uniform(1, 10)        // 指定範囲の小数
speak rng.randrange(0, 100, 5)  // 0, 5, 10, ... 95（stopは含まない）

speak rng.choice([10, 20, 30])  // 要素を1つ選択
speak rng.choices([1, 2, 3], 5) // 重複を許可して5回選択

value numbers := [1, 2, 3, 4, 5]
rng.shuffle(numbers)             // 元の配列を直接シャッフル
speak numbers
speak rng.sample([1, 2, 3, 4, 5], 2) // 重複なしで2要素の新しい配列を返す
```

| 関数 | 動作 |
|---|---|
| `random()` | 0以上1未満のランダムな小数。 |
| `randint(min, max)` | minとmaxの両端を含むランダムな整数。 |
| `integer(min, max)` | ASTRAとの互換性のために残している両端を含む整数関数。 |
| `uniform(a, b)` | 指定した2つの値の範囲にあるランダムな小数。 |
| `randrange(stop)` / `randrange(start, stop, step?)` | 整数範囲から選択。stopは含みません。 |
| `choice(array)` | 空でない配列から要素を1つ選択。 |
| `choices(array, count?)` | 重複を許可して選択した配列を返す。countの既定値は1。 |
| `shuffle(array)` | 元の配列をその場でシャッフル。 |
| `sample(array, count)` | 重複なしで選択した新しい配列を返す。 |
| `seed(value)` | 乱数シードを設定（安全な整数または文字列）。 |

`std/random` 内の関数は乱数状態を共有します。`seed()` を呼ぶと、ASTRA内で以降の乱数結果を再現できます。ただし、**ASTRAはPythonのMersenne Twisterを使用していません**。そのため、Pythonと同じシードを指定しても同じ乱数列にはなりません。APIの形と基本的な使い方を合わせており、乱数列まで完全互換にしたものではありません。また、Pythonの `choices()` が持つ `weights` と `cum_weights` 引数には未対応です。

## 現在の言語機能

インタプリタに実装されている主な機能：

- 数値・文字列・真偽値・null・配列・マップ。
- 変数・定数・型注釈・Union型（`number | string`）・型エイリアス。
- 算術・比較・短絡評価を行う論理演算子。
- `if / else`、`while`、`for ... in`、`break`、`continue`。
- 関数・再帰・レキシカルクロージャ・デフォルト引数・ジェネリック関数。
- クラス・コンストラクタ・メソッド・単一継承・`super`。
- `throw`、`try`、`catch`、`finally`。
- 非同期関数・タスク値・`await`。
- ファイルモジュール・ローカルパッケージ・標準モジュール（`std/fs`・`std/path`・`std/time`・`std/csv`・`std/http`・`std/test`、およびmath/text/array/JSON/async系）。
- `astra test file.astra` によるASTRAコード内のテスト実行。トップレベルの `test_<名前>` 関数を自動検出します。
- Union型に対応した補助的な静的チェッカー、構文検証付きの字下げフォーマッター、ADP v1を通じてインタプリタとバイトコードVMで共通利用できる対話型デバッガー（条件付きブレークポイント、ステップ実行、式評価、変数確認・展開、ウォッチ、コールスタック）を備えます。また、保守的なスカラー定数畳み込みを行うオプション式バイトコード最適化器があります。

スタック型バイトコードVMは、独立したコンパイラ・バリデーター・ランタイムを持ちます。対応範囲は言語仕様に記載されたサブセットです。正確な構文とVM対応状況は[言語仕様（日本語）](docs/LANGUAGE_SPEC_JA.md)を参照してください。

## エディタ連携（LSP）

ASTRAには標準入出力方式のLanguage Server Protocolサーバーがあります。エディタのLSPクライアントから、リポジトリのルートで `node .\bin\astra.js lsp` を起動してください。構文・型診断、補完、ホバー、ドキュメントシンボル、上限付きワークスペース索引、ワークスペースシンボル検索に対応します。ローカル `.astra` ファイルのexport宣言へのimport越し定義ジャンプ、同一ファイル内の参照検索、import別名のリネーム、重複importのクイックフィックスも利用できます。一般的なシンボルのリファクタリングや広範なコードアクションは今後の課題です。

## CLIコマンド

展開したASTRAフォルダーから実行します。

```powershell
node .\bin\astra.js --version
node .\bin\astra.js run .\examples\hello.astra
node .\bin\astra.js check .\examples\hello.astra
node .\bin\astra.js compile .\examples\vm.astra
node .\bin\astra.js compile .\examples\vm.astra --optimize
node .\bin\astra.js vm .\examples\vm.astra
node .\bin\astra.js vm .\examples\vm.astra --optimize
node .\bin\astra.js vm .\examples\vm.astra --debug
node .\bin\astra.js vm-file .\program.ab.json
node .\bin\astra.js vm-file .\program.ab.json --debug
node .\bin\astra.js debug .\examples\hello.astra
node .\bin\astra.js debug .\examples\hello.astra --vm
node .\bin\astra.js format .\examples\hello.astra --check
npm test
npm run check:examples
npm run check:docs
npm run benchmark
```

Windows ZIP版のラッパーを使う場合、先頭の `node .\bin\astra.js` を ` .\ASTRA PowerShell.cmd` に置き換えてください。

### 対話型デバッガー（ADP v1）

CLIデバッガーは、InterpreterとVMの両方で共通のADP v1セッション・アダプターを使用します。通常の `debug` はInterpreterで起動し、`--vm` を付けるとバイトコードVMをデバッグします。通常実行用の `vm` と `vm-file` にも `--debug` を指定でき、同じ対話型デバッガーに入ります。

| コマンド | 動作 |
|---|---|
| `b <行番号> [if <式>]` | 行ブレークポイントを設定。ASTRA式による条件も指定可能。条件なしで同じ行に再入力すると削除。 |
| `bl` | ブレークポイント一覧、有効状態、ヒット数を表示。 |
| `enable <行番号>` / `disable <行番号>` | ブレークポイントを有効化／無効化。 |
| `s` | ステップイン。 |
| `n` | ステップオーバー。 |
| `out` | ステップアウト。 |
| `c` | 実行を続行。 |
| `v` | 停止中のスタックフレームの変数を表示。 |
| `p <式>` | 停止時点のスコープを使ってASTRA式を評価。 |
| `x <id>` | 現在の不変スナップショットから変数を展開。 |
| `w <名前>` | 監視変数を切り替え。停止するたびに現在の値の概要を表示。 |
| `stack` | コールスタックを表示。 |
| `q` | デバッグセッションを終了。 |

ADP v1は、検証付きJSONリクエスト／レスポンス／イベント形式、実行状態、ソース位置、ブレークポイント、スタックフレーム、上限付き変数スナップショットを定義します。コマンドは `initialize`、`setBreakpoints`、`removeBreakpoint`、`setBreakpointEnabled`、`continue`、`stepInto`、`stepOver`、`stepOut`、`getState`、`expandVariable`、`evaluate`、`terminate` です。現在のCLIはプロセス内アダプター経由で利用します。独立したstdio／ソケット型ADPサーバーとGUIデバッガーはまだ実装していません。

## 現在の制限事項

- 静的チェッカーは補助的な検査機能です。Union型に対応し、単純な `== null` / `!= null` ガードと、`and` の真分岐・`or` の偽分岐に限った安全な短絡条件の型絞り込みを行います。一般的な型述語や完全な制御フロー証明は未実装です。
- インタプリタとVMの意味論が完全に一致する保証はありません。VMは対応範囲外の構文を意図的に拒否します。
- 例外処理とイテレーターには回帰テストがありますが、あらゆる制御フローパスを証明したものではありません。
- VMはすべての動的操作に対する完全な実行時型検査を備えていません。
- 非同期処理はJavaScript Promiseを利用します。ワーカースレッドによる並列実行・タスクキャンセル・構造化並行性は未対応です。HTTPリクエストには個別タイムアウトがあります。
- パッケージ管理はローカルフォルダー方式です。`^`・`~`・比較演算子・ワイルドカードによるsemver範囲指定とlockfileへの正確なバージョン固定に対応します。公開レジストリ・リモート解決はありません。
- LSPは同一ファイル中心の初期版です。ワークスペース索引・複数ファイル間ジャンプ・リネーム・コードアクションは未実装です。
- CLIデバッガーはADP v1を通じてInterpreterとVMの両方に接続しています。条件付き行ブレークポイント、有効化／無効化／削除、ステップイン／オーバー／アウト、式評価、変数確認・展開、ウォッチ、コールスタック、エラー停止に対応します。ADPは現在プロセス内アダプターとして動作し、独立したプロトコルサーバーとGUIデバッガーは未実装です。
- バイトコード最適化器は任意指定で、現時点では安全なスカラー定数畳み込みのみを行います。汎用的な最適化コンパイラではなく、すべてのプログラムで高速化を保証するものではありません。
- ネイティブコード生成・ワーカースレッド並列処理・タスクキャンセル・GUIデバッガーは未実装です。
- `std/fs` はプロジェクトフォルダ内に限定し、`std/http` はHTTP/HTTPSと上限付きタイムアウトに対応します。
- 公式Windows ZIPにはNode.js 22 x64を同梱します。ソースチェックアウトにはNode.js 18以降が必要です。
- タグ付きGitHub Releaseはコード署名用Secretsが設定された場合のみ署名され、PR・mainブランチのビルドは未署名です。

## ライセンスの状態

現時点で、このリポジトリにはオープンソースとしての再利用を許可するライセンスがありません。パッケージのメタデータは `UNLICENSED` としています。GitHubで公開されていること自体は、再配布や派生パッケージの公開を許可するものではありません。外部からの再利用やコントリビューションを受け付ける前に、プロジェクト所有者が明示的なライセンスを選択する必要があります。

## ビルドと検証

Node.js 18以降の開発環境で実行します。

```powershell
npm test
npm run check:examples
npm run check:docs
```

GitHub ActionsはLinuxとWindowsでNode.js 18・20・22のマトリクスを検証します。WindowsジョブにはPowerShell 5.1のスモークテストが含まれます。CI成功が保証するのは存在するテスト経路であり、あらゆるプログラムに欠陥がないという証明ではありません。 別の定期実行ワークフローでは、反復数を増やした決定的ファジングも実施します。Coverage-guided fuzzingは今後の課題です。

## 開発状況 — 開発再開

**2026年12月17日にASTRAの開発を再開しました。** 2026年12月18日現在、ADP v1のデバッガー基盤をInterpreterとバイトコードVMの両方に接続し、共通アダプターを通じてCLIから操作できるようになりました。今回のデバッガーテストと、設定済みのNode.js／Windows CIマトリクスは成功しています。

- 現在の開発では、実行系の一貫性、デバッガーの正確性、回帰テストの強化を重視します。CI成功は検証された経路のみを保証します。
- 機能は小さな単位で実装し、テストと検証を通して反映します。
- 現在のマイルストーンは安定版リリースではありません。
- リポジトリ、ソースコード、Windows版は引き続き公開・ダウンロード可能です。
- リリース日や今後の更新スケジュールは未定です。

CI成功が保証するのはテストされた経路のみであり、ASTRA全体の完成や本番利用可能性を意味しません。
