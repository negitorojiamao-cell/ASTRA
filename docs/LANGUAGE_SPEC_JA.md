# ASTRA 言語仕様書（1.0.0 開発マイルストーン）

[English version](LANGUAGE_SPEC.md)

この文書はASTRA 1.0.0で実装されている構文と実行時の動作を説明します。ここに記載した構文はインタプリタでの動作を想定しています。バイトコードVMは末尾に記載した一部の構文のみ対応します。

## 1. プログラムの基本

- ソースファイルはUTF-8、拡張子は `.astra` です。
- 基準となる実行環境はNode.jsで動くツリーウォーキング型インタプリタです。
- 文は改行またはセミコロンで区切ります。
- トップレベルの関数・クラス・型エイリアス・importは、トップレベルの実行文より先に初期化されます。クラスはソース上で子クラスが先に書かれていても親クラスから先に初期化されます。ネストした宣言は、それを囲むブロックの実行順序に従います。
- `#` から行末まではコメントです。
- 識別子は英字またはアンダースコアで始まり、その後に英字・数字・アンダースコアを使用できます。
- 文字列はダブルクォートで囲みます。エスケープは `\n`、`\t`、`\"`、`\\` に対応します。
- 数値リテラルは有限の10進整数または小数です。演算結果も有限でなければならず、InfinityやNaNになる演算は実行時エラーになります。

## 2. 値と型

実行時の値には、数値・文字列・真偽値・null・配列・マップ・関数・クラス・インスタンス・モジュール・タスクがあります。

```astra
value title := "ASTRA"
value count: number := 3
value enabled: boolean := true
value nothing: null := null
value scores: array<number> := [10, 20, 30]
value settings: map<string, boolean> := {"debug": true}
```

| 型 | 意味 |
|---|---|
| `number` | 有限の数値 |
| `string` | 文字列 |
| `boolean` | `true` または `false` |
| `null` | null値 |
| `array` / `array<T>` | 配列。要素型を指定可能 |
| `map<K, V>` | キーと値の型を指定できるマップ |
| `function` | 呼び出し可能な値 |
| `task<T>` | Tを返す非同期タスク |
| `any` | 動的な値。厳密な型比較を省略 |
| `A \| B` | Union型。いずれかの型に一致する値を許可 |

`list<T>` は `array<T>` の別名です。`Map` と `map` はマップ型を表します。

### Union型

型注釈の中で `|` を使うと、複数の型のいずれかに一致する値を許可できます。ジェネリックなコレクション型の内部にも指定できます。

```astra
value id: number | string := 42
id = "ASTRA"
value items: array<number | string> := [1, "two"]

fn display(item: number | string): number | string
  return item
end
```

静的チェッカーは代入・関数引数などの型互換性をUnionの各メンバーに照らして検証します。インタプリタとVMも実行時にUnion型を強制し、動的な別名を経由した型付きコレクションの変更も検査します。現在のフロー解析は、変数に対する単純な `== null` / `!= null` ガード（左右を逆にした比較と先頭の `not` を含む）に対応します。短絡条件では、`and` の真分岐と `or` の偽分岐に限り、安全に組み合わせられる事実を適用します。直接・入れ子の再代入で絞り込みは解除されます。クロージャが捕捉変数を書き換える可能性があるため、関数・メソッド呼び出しと `await` でも有効な絞り込みを保守的に解除します。Unionメンバーがstringであることを証明する他の型ガード、複合条件の推論、完全な制御フロー証明は未実装です。

### 型エイリアス

```astra
type Score = number
type ScoreList = array<Score>
type NameToScore = map<string, Score>

value best: Score := 100
value scores: ScoreList := [80, 90, 100]
```

型エイリアスは組み込み型・クラス型・ジェネリックなコレクション型を参照できます。トップレベルでは型エイリアスとクラスを型検査前に収集するため、同じファイル内で後ろに宣言されたトップレベルの別名やクラスも参照できます。コレクション型引数を経由するものを含め、循環する型エイリアスは拒否されます。

### ジェネリック関数

```astra
fn identity<T>(item: T): T
  return item
end

speak identity(42)
speak identity("ASTRA")
```

ジェネリック型パラメータは呼び出し引数から推論されます。クラス型とその派生クラス型が同じ型パラメータへ渡された場合は、代入可能な親型へ拡張し、引数の順序に依存させません。無関係な具体型同士は拒否します。空のコレクションは要素型の推論材料を持たないため、別の引数から型パラメータを推論できます。デフォルト引数式は、許可されるすべてのジェネリック型への置換に対して宣言型と互換でなければなりません。型指定された値や引数では、コレクションの要素型を再帰的に検証します。

## 3. 演算子

- 算術演算子：`+`、`-`、`*`、`/`、`%`、`^`
- 比較演算子：`==`、`!=`、`<`、`<=`、`>`、`>=`
- 論理演算子：`and`、`or`、`not`

単項プラス・マイナスに対応します。`and` と `or` は短絡評価です。加算はどちらかの値が文字列なら文字列連結、それ以外は有限数値同士の演算です。ゼロ除算とゼロによる剰余は実行時エラーになります。

## 4. 文と制御構文

### 出力・宣言・代入

```astra
speak "Hello"
value score := 10
score += 5
score = score * 2
```

値は `value name := expression` で宣言します。型注釈は `value name: type := expression` の形式です。`const name := expression` は再代入できない束縛を宣言します。ただし、参照先の配列やマップの内容は変更できます。複合代入は `+=`、`-=`、`*=`、`/=` に対応します。

### 条件分岐

```astra
if score >= 10 then
  speak "Pass"
else
  speak "Try again"
end
```

各分岐ブロックは独立したスコープを持ちます。

### ループ

```astra
while score > 0 do
  score -= 1
end

for item in [1, 2, 3] do
  speak item
end
```

- `while` は条件がtruthyである間、繰り返します。
- `for ... in` は配列・文字列・マップのキーを反復します。
- `break` は最も内側のループを終了します。
- `continue` は次の反復へ進みます。
- ループ制御で関数境界を越えることはできません。

### 関数

```astra
fn add(a: number, b: number): number
  return a + b
end

speak add(2, 3)
```

関数はレキシカルクロージャ・再帰・引数・デフォルト引数・ジェネリック型パラメータ・任意の引数型注釈・任意の戻り値型注釈・`return` に対応します。デフォルト値のある引数は必須引数より後ろに置きます。デフォルト値は呼び出し時に左から順番に評価され、前の引数を参照できます。戻り値型を省略した関数は、各return文の型からUnion型を推論します。制御が関数末尾へ到達する可能性がある場合はnullも戻り値型に含め、正常終了する戻り道がない場合はneverとします。return文がなく通常どおり末尾へ到達する関数はnullを返します。空の配列・マップリテラルは要素型・キー型・値型をneverとして推論します。特定の型の値を追加する空コレクションには型注釈を付けてください。

### クラスと継承

```astra
class Animal
  fn init(self, name: string)
    self.name = name
  end

  fn speak(self): string
    return self.name
  end
end

class Dog extends Animal
  fn speak(self): string
    return super.speak() + " says woof"
  end
end

value pet: Animal := Dog("Mochi")
speak pet.speak()
```

- クラスはメソッドを持ちます。
- `init` は任意のコンストラクタです。派生クラスは親のコンストラクタを継承できます。
- インスタンスメソッドは最初の引数に `self` を宣言します。
- `self.field` への代入でインスタンスフィールドを作成します。
- `class Child extends Parent` で単一継承します。
- `super.method(...)` は親クラスの実装を呼び出します。
- クラス型には、そのクラスおよび派生クラスのインスタンスを代入できます。
- 派生クラスのメソッド上書きでは、親とasync属性を一致させ、親が受け付けるすべての引数パターンを受け付ける必要があります。引数型は反変、戻り値型は親の戻り値に代入可能な共変の関係を守ります。
- 循環するクラス継承は拒否します。ジェネリックメソッドを上書きする場合は、親の型パラメータ名と順序を維持する必要があります。

多重継承・staticメソッド・アクセス修飾子・インターフェース・トレイトは未実装です。

### 例外処理

```astra
try
  throw "something went wrong"
catch problem
  speak problem
finally
  speak "always runs"
end
```

`throw` はASTRAの値を送出します。`catch` は送出された値、または実行時エラーのメッセージを文字列として受け取ります。`finally` はreturn・break・continueを含め、tryブロックから制御が離れるときに実行されます。finally内の失敗は保留中の制御移動やエラーを置き換えます。

## 5. 配列・マップ・文字列

### 配列

配列リテラルは角括弧で記述し、インデックスは0から始まります。

```astra
value numbers := [10, 20, 30]
numbers[1] = 99
numbers.push(40)
speak numbers.length
```

利用できるメンバー：`.length`、`.push(value)`、`.pop()`、`.includes(value)`、`.join(separator)`、`.slice(start, end)`。

型付き配列の `.pop()` の戻り値型は要素型とnullのUnionです。空配列から取り出した場合はnullを返します。

### マップ

マップリテラルは波括弧内にキーと値を記述します。

```astra
value user := {"name": "Ada", "age": 17}
speak user["name"]
user["age"] = 18
speak user.get("age")
```

利用できるメンバー：`.size` / `.length`、`.get(key)`、`.set(key, value)`、`.has(key)`、`.delete(key)`、`.keys()`、`.values()`、`.entries()`。

マップを `for ... in` で反復するとキーが得られます。存在しないキーへのインデックスアクセスはエラーになり、`.get(key)` は存在しない場合にnullを返します。型付き `map<K, V>` の `.get(key)` は静的に `V | null` を返します。型指定のないマップでは `any` です。Union型を含む比較演算は、可能なすべての型の組み合わせが比較可能な場合に限り受け付けます。

### 文字列

利用できるメンバー：`.length`、`.upper()`、`.lower()`、`.trim()`、`.includes(value)`、`.split(separator)`、`.replace(old, new)`。

## 6. 非同期関数

```astra
import "std/async" as async

async fn getScore(): number
  await async.sleep(10)
  return 42
end

value task := getScore()
speak await task
```

非同期関数を呼び出すとタスクが返ります。`await` はタスクの完了を待ち、その結果を返します。オペランドがタスクでない場合は値を変更せずに返し、静的な型も保持します。`std/async` は現在 `sleep(milliseconds)` と `resolve(value)` を提供します。sleep時間は0～30,000ミリ秒に制限されます。

非同期処理はJavaScriptのPromiseを利用し、独立したインタプリタ呼び出しコンテキストで動作します。ワーカースレッドではないためCPU処理の並列実行・キャンセル・構造化並行性は保証しません。

## 7. モジュールとパッケージ

### ファイルモジュール

```astra
# helpers.astra
export value answer := 42

export fn double(n: number): number
  return n * 2
end
```

```astra
import "helpers.astra" as helpers
speak helpers.answer
speak helpers.double(21)
```

ファイルモジュールは読み込み元ファイルを基準に解決されます。シンボリックリンク解決後もプロジェクトディレクトリ内に存在する必要があります。モジュールオブジェクトに公開されるのはexportされた値・関数・クラスのみです。

`std/math` や `std/json` などの組み込みモジュールをimportできます。JSONオブジェクトはASTRAのマップ、JSON配列は配列として読み込まれます。追加モジュールには、プロジェクト内ファイルを扱う `std/fs`、パス操作の `std/path`、時刻変換の `std/time`、CSV変換の `std/csv`、タイムアウト付きHTTP/HTTPS通信の `std/http`、テスト用の `std/test` があります。

### ローカルパッケージ

プロジェクトには `astra.json` を置き、インストールしたパッケージは `packages/<name>` に格納します。パッケージのソースフォルダには `name`・`version`・`entry` を持つ `astra-package.json` が必要です。

パッケージ管理はローカルフォルダのコピーと、`astra-package.json` で宣言したローカル推移依存に対応します。依存バージョン指定は完全一致、caret範囲（例：`^1.2.0`）、tilde範囲（例：`~1.2.0`）、比較演算子の組み合わせ（例：`>=1.0.0 <2.0.0`）、ワイルドカード（例：`1.x`）、`||` によるOR指定に対応します。解決後の各依存バージョンはmanifestとversion 2 lockfileに完全一致の値として記録します。lockfileはSHA-256内容整合性を保存し、導入済みパッケージのメタデータと照合します。ただし、パッケージの取得元はローカルフォルダに限られます。リモートURL・公開レジストリ・署名検証・ネットワークからの自動取得は未対応です。

## 8. CLIと開発ツール

- `astra run file.astra`：インタプリタで実行
- `astra check file.astra`：構文解析と簡易静的チェック
- `astra compile file.astra [output.ab.json]`：VM対応構文をJSONバイトコードへ変換
- `astra vm file.astra`：VMでコンパイルして実行
- `astra vm-file output.ab.json`：保存済みバイトコードを検証して実行
- `astra debug file.astra`：対話型ASTデバッガー。Enter/`s`でステップイン、`n`でステップオーバー、`b <行>`で行ブレークポイント切替、`c`で続行、`v`で変数表示、`w <名前>`で変数監視、`stack`でコールスタック表示、`q`で終了。
- `astra test file.astra`：トップレベルの引数なし `test_<名前>` 関数を名前順で実行。失敗後も続行し、失敗またはテストなしなら非ゼロ終了
- `astra pkg init|add|install|remove`：semver制約付きローカル依存を含むローカルパッケージを管理
- `astra format file.astra [--write|--check]`：2スペースのブロック字下げを整形・検査（式の配置は維持）
- `astra lsp`：標準入出力方式の初期Language Server Protocolサーバーを起動
- `npm test`：自動回帰テストを実行

静的チェッカーは `return` 式から関数・メソッドの戻り値型を推論し、戻り値の不一致を検査します。明示的な戻り値型注釈がある場合は、各returnの式をその型と照合します。ただしbest-effortの検査です。Union型は対応済みですが、分岐内の型絞り込みや完全な制御フロー証明は未実装です。動的コード・未対応構文ではエラーを見逃す場合や誤検出する場合があります。最終的な型検査は実行時チェックが担います。

### エディタ連携

ASTRAには標準入出力方式の初期LSPサーバーがあり、`node .\\bin\\astra.js lsp` で起動します。全文同期、構文・静的型診断、キーワード/型/識別子の基本補完、ホバー、同一ファイル内の定義ジャンプ、ドキュメントシンボルに対応します。ワークスペース全体の索引、importをまたぐ複数ファイル間ジャンプ、リネーム/リファクタリング、コードアクションは未対応です。

### 任意指定のバイトコード最適化

`astra compile` と `astra vm` には任意指定の `--optimize` フラグがあります。現行の最適化器は保守的なスカラー定数畳み込みを行い、ゼロ除算など実行時エラーを伴う演算の挙動を維持します。汎用的な最適化コンパイラではなく、すべてのワークロードで高速化を保証するものではありません。

## 9. バイトコードVMの対応範囲

スタックVMは独立したコンパイラ・命令検証器・実行環境を持ちます。対応範囲は次のとおりです。

- 宣言（再代入不能な `const` を含む）・変数参照・代入
- リテラル・算術・比較・単項演算・短絡論理演算・配列・マップ・インデックス・メンバーアクセス
- 関数・再帰・レキシカルクロージャ・左から順に評価されるデフォルト引数・`return`
- クラス・コンストラクタ・インスタンスフィールド・メソッド・非同期メソッド・単一継承・`super`
- `if / else`、`while`、`for ... in`、`break`、`continue`
- `throw`・`try/catch`・`finally`。正常終了・例外・return・break・continueの経路でfinallyを実行します。
- 非同期関数・`await`・`std/async`（`sleep(milliseconds)`・`resolve(value)`）
- プロジェクト内ファイルモジュールとexportされた値・関数・クラス（モジュール間の呼び出しを含む）
- 同期標準モジュール `std/math`・`std/text`・`std/array`・`std/random`・`std/sequence`・`std/json`・`std/fs`・`std/path`・`std/time`・`std/csv`・`std/test`
- 非同期標準モジュール `std/async`・`std/http`。HTTPレスポンスはstatus・ok・body・headersを持つマップ

`VirtualMachine.run(code)`は同期バイトコードを実行します。非同期処理の可能性があるプログラムには`await vm.runAsync(code)`を使用します。CLIの`astra vm`と`astra vm-file`は非同期対応APIを自動的に呼び出します。デフォルト値は呼び出し時に左から評価されるため、先行する引数を参照できます。

VMのファイルimportは実パス・シンボリックリンク解決後もプロジェクトディレクトリまたは導入済みローカルパッケージ内に制限し、循環ファイルimportは拒否します。未対応構文をコンパイルすると明示的なエラーになり、インタプリタへの暗黙フォールバックはしません。保存済みバイトコードは実行前に命令名・引数数・ジャンプ先・関数領域メタデータ・制御フロー境界・到達可能な命令のスタック高さ・末尾HALT命令を検証します。

## 10. 実行時制限と未実装機能

インタプリタには総実行ステップ数とループ反復回数の上限があり、VMにも命令実行上限があります。無限ループなどの偶発的な暴走を抑えるためのもので、悪意あるコードに対するセキュリティサンドボックスではありません。

未実装機能：ネイティブコードコンパイル・単一継承を超える継承・staticメソッド・アクセス修飾子・インターフェース/トレイト・リモートパッケージレジストリ・パッケージ署名検証・モジュールのホットリロード・タスクキャンセル・ワーカースレッド並列処理・条件付きブレークポイント・GUIデバッガー・LSPのワークスペース索引/複数ファイル間ジャンプ/リファクタリング/コードアクション・形式的に健全な静的型システム。静的チェッカーは補助的な検査機能であり、実行時検査が最終的な保証を担います。
