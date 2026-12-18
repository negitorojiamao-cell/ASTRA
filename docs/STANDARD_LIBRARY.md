# ASTRA Standard Library (1.0.0)\n\n[日本語版](STANDARD_LIBRARY_JA.md)

The built-in standard modules require no third-party npm packages. `std/math`, `std/text`, `std/array`, `std/random`, `std/sequence` and `std/json` are available in both the interpreter and VM. `std/async` is currently interpreter-only. Import modules using their reserved module paths.

## std/math

```astra
import "std/math" as math
speak math.sqrt(81)
speak math.PI
```

Functions:
- Unary: `abs`, `floor`, `ceil`, `round`, `sqrt`, `sin`, `cos`, `tan`, `log`, `exp`
- Binary: `min`, `max`, `pow`

Constants: `PI`, `E`.

Math functions accept finite numeric arguments. Domain behavior follows the JavaScript Math functions used by the runtime.

## std/text

Functions: `length(text)`, `upper(text)`, `lower(text)`, `trim(text)`, `contains(text, part)`, `split(text, separator)`, and `join(array, separator)`.

`join` requires an array. The other functions convert their first input to a string.

## std/array

Functions:
- `length(array)`
- `push(array, value)`
- `pop(array)`
- `sort(array)`
- `reverse(array)`

`push` and `pop` modify the supplied array. `sort` and `reverse` return new arrays. Numeric arrays are sorted numerically; other values are sorted by their string representation.

## std/random

- `random()` returns a pseudo-random number in the range [0, 1).
- `integer(min, max)` / `randint(min, max)` returns a pseudo-random integer in the inclusive range.
- `uniform(a, b)` returns a floating-point value between a and b.
- `randrange(stop)` / `randrange(start, stop, step?)` chooses an integer from a range; stop is excluded.
- `choice(array)` chooses one array item.
- `choices(array, count?)` chooses items with replacement and returns an array.
- `shuffle(array)` shuffles an array in place.
- `sample(array, count)` chooses distinct items and returns a new array.
- `seed(value)` accepts a safe integer or string and resets the reproducible random sequence.

All module functions share one random state. ASTRA uses its own seeded generator, so seeded output is not guaranteed to match Python's sequence. The global `random()` remains independent for backward compatibility. Do not use these functions for cryptographic purposes.

## std/sequence

- `range(end)` returns integers from zero up to, but not including, end.
- `range(start, end)` returns integers from start up to, but not including, end.

Bounds and an optional step must be safe integers. The optional third argument may be negative for descending ranges, must not be zero, and the range length is limited to 50,000 values.

```astra
import "std/sequence" as sequence
for i in sequence.range(1, 4) do
  speak i
end
```

## std/json

- `parse(text)` parses JSON text. JSON objects become ASTRA maps and JSON arrays remain arrays.
- `stringify(value, space?)` serializes ASTRA maps and arrays. Map keys must be strings; circular and non-JSON values are rejected. `space` accepts an integer from 0 to 10 or a string up to 10 characters.

## std/async

```astra
import "std/async" as async

async fn task()
  await async.sleep(25)
  return "ready"
end

speak await task()
speak await async.resolve(42)
```

- `sleep(milliseconds)` returns a task that resolves after the requested delay. The delay is clamped to 0–30,000 milliseconds.
- `resolve(value)` returns a task that resolves to value.

The runtime uses JavaScript promises, not worker threads. Async support does not make CPU-bound code run in parallel.

## Built-in collection and string members

These members are available without importing a module.

### Arrays

`length`, `push(value)`, `pop()`, `includes(value)`, `join(separator)`, `slice(start, end)`.

### Maps

`size` / `length`, `get(key)`, `set(key, value)`, `has(key)`, `delete(key)`, `keys()`, `values()`, `entries()`.

Map `.get(key)` returns null when the key is absent; index syntax `map[key]` raises an error when the key is missing.

### Strings

`length`, `upper()`, `lower()`, `trim()`, `includes(value)`, `split(separator)`, `replace(old, new)`.
