# ASTRA Standard Library (v0.3)

The v0.3 standard library is built into the interpreter. It has no external npm dependencies.

## std/math

```astra
import "std/math" as math
speak math.sqrt(81)
speak math.PI
```

Functions: `abs`, `floor`, `ceil`, `round`, `sqrt`, `sin`, `cos`, `tan`, `log`, `exp`, `min`, `max`, and `pow`. Constants: `PI`, `E`.

## std/text

Functions: `length(text)`, `upper(text)`, `lower(text)`, `trim(text)`, `contains(text, part)`, `split(text, separator)`, and `join(array, separator)`.

## std/array

Functions: `length(array)`, `push(array, value)`, `pop(array)`, `sort(array)`, and `reverse(array)`.

`sort` and `reverse` return new arrays. `push` and `pop` modify the supplied array.

## std/random

Functions: `random()` returns a number in the range [0, 1), and `integer(min, max)` returns an integer in the inclusive range.

## std/sequence

`range(end)` returns integers starting at zero and ending before end. `range(start, end)` returns integers starting at start and ending before end. Bounds must be integers and the range is limited to 50,000 values.

```astra
import "std/sequence" as sequence
for i in sequence.range(1, 4) do
  speak i
end
```
