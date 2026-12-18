# ASTRA 標準ライブラリ（1.0.0）

[English version](STANDARD_LIBRARY.md)

組み込み標準モジュールに外部npmパッケージは必要ありません。`std/math`、`std/text`、`std/array`、`std/random`、`std/sequence`、`std/json` はインタプリタとVMの両方で利用できます。`std/async` は現在インタプリタ専用です。予約されたモジュール名をimportして使用します。

## std/math — 数学

```astra
import "std/math" as math
speak math.sqrt(81)
speak math.PI
```

- 単項関数：`abs`、`floor`、`ceil`、`round`、`sqrt`、`sin`、`cos`、`tan`、`log`、`exp`
- 二項関数：`min`、`max`、`pow`
- 定数：`PI`、`E`

数学関数は有限の数値引数を受け取ります。定義域などの動作はランタイムで利用しているJavaScriptのMath関数に従います。

## std/text — 文字列処理

関数：`length(text)`、`upper(text)`、`lower(text)`、`trim(text)`、`contains(text, part)`、`split(text, separator)`、`join(array, separator)`。

`join` は配列を必要とします。それ以外の関数は最初の引数を文字列に変換します。

## std/array — 配列操作

- `length(array)`：配列の長さ
- `push(array, value)`：配列に値を追加
- `pop(array)`：末尾の値を取り出す
- `sort(array)`：並べ替えた新しい配列を返す
- `reverse(array)`：逆順にした新しい配列を返す

`push` と `pop` は元の配列を変更します。`sort` と `reverse` は新しい配列を返します。数値配列は数値順、それ以外は文字列表現に基づいて並べ替えます。

## std/random — 乱数

- `random()`：0以上1未満の疑似乱数を返します。
- `integer(min, max)` / `randint(min, max)`：minからmaxまでを含む整数の疑似乱数を返します。
- `uniform(a, b)`：aからbまでの範囲の小数を返します。
- `randrange(stop)`、`randrange(start, stop, step?)`：指定範囲から整数を選びます。stopは含みません。
- `choice(array)`：配列から1つ選びます。
- `choices(array, count?)`：重複を許して複数選び、配列で返します。
- `shuffle(array)`：配列をその場でシャッフルします。
- `sample(array, count)`：重複なしでcount個を選び、新しい配列で返します。
- `seed(value)`：整数または文字列のシードを設定し、同じシードから再現可能な乱数列を生成します。

モジュール内の関数は同じ乱数状態を共有します。シード指定時のアルゴリズムはASTRA独自であり、Pythonと同じ数列になることは保証しません。モジュールをimportせずに使える組み込み関数 `random()` は従来どおり独立した疑似乱数を返します。暗号用途には使用しないでください。

## std/sequence — 数列

- `range(end)`：0からend未満までの整数を返します。
- `range(start, end)`：startからend未満までの整数を返します。

境界値と省略可能なステップは安全な整数である必要があります。第3引数には負数を指定でき、降順の数列を生成します。ステップ0は指定できません。生成できる範囲の長さは最大50,000です。

```astra
import "std/sequence" as sequence
for i in sequence.range(1, 4) do
  speak i
end
```

## std/json — JSON入出力

- `parse(text)`：JSON文字列を解析します。JSONオブジェクトはASTRAのマップ、配列は配列になります。
- `stringify(value, space?)`：ASTRAのマップと配列をJSON文字列に変換します。マップのキーは文字列のみ対応し、循環参照やJSONに変換できない値は拒否します。`space` は0～10の整数、または10文字以内の文字列です。

## std/async — 非同期処理

```astra
import "std/async" as async

async fn task()
  await async.sleep(25)
  return "ready"
end

speak await task()
speak await async.resolve(42)
```

- `sleep(milliseconds)`：指定時間後に完了するタスクを返します。待機時間は0～30,000ミリ秒に制限されます。
- `resolve(value)`：指定値で完了するタスクを返します。

ランタイムはワーカースレッドではなくJavaScript Promiseを使用します。CPU負荷の高い処理を並列実行する機能ではありません。

## 組み込みのコレクション・文字列メンバー

これらはモジュールをimportせずに利用できます。

### 配列

`length`、`push(value)`、`pop()`、`includes(value)`、`join(separator)`、`slice(start, end)`。

### マップ

`size` / `length`、`get(key)`、`set(key, value)`、`has(key)`、`delete(key)`、`keys()`、`values()`、`entries()`。

マップの `.get(key)` はキーがない場合にnullを返します。インデックス構文 `map[key]` はキーがない場合にエラーになります。

### 文字列

`length`、`upper()`、`lower()`、`trim()`、`includes(value)`、`split(separator)`、`replace(old, new)`。
