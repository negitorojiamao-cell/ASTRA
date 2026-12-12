# ASTRA Language Specification (v0.3)

This document describes the implemented v0.3 language. It is intentionally conservative: features not listed here should be treated as unsupported.

## Program model

- Source files use the `.astra` extension and UTF-8 encoding.
- Execution is performed by a tree-walking interpreter written in Node.js.
- Statements are separated by newlines or semicolons.
- A line beginning with `#` is a comment.
- Identifiers start with an ASCII letter or underscore and may contain digits.
- Strings use double quotes. Supported escapes are `\\n`, `\\t`, `\"`, and `\\\\`.

## Values

Supported values are numbers, strings, booleans, null, arrays, functions, class values, instances, and modules.

```astra
value title := "ASTRA"
value count: number := 3
value enabled: boolean := true
value nothing: null := null
value items := [1, 2, 3]
```

The built-in annotation names are `number`, `string`, `boolean`, `null`, `array`, `function`, and `any`. Type annotations are checked when a value is declared or assigned and when typed function arguments or results are passed.

Type aliases use `type Alias = BuiltInType`. Class names can be used as annotations for instance values.

## Operators

Arithmetic: `+`, `-`, `*`, `/`, `%`, `^`.

Comparison: `==`, `!=`, `<`, `<=`, `>`, `>=`.

Boolean: `and`, `or`, `not`.

Unary plus and minus are supported. Boolean operators short-circuit.

## Statements

### Output and assignment

```astra
speak "Hello"
value score := 10
score += 5
score = score * 2
```

Compound assignments: `+=`, `-=`, `*=`, `/=`.

### Conditions

```astra
if score >= 10 then
  speak "Pass"
else
  speak "Try again"
end
```

### Loops

```astra
while score > 0 do
  score -= 1
end

for item in [1, 2, 3] do
  speak item
end
```

`for` iterates over arrays and strings. `break` and `continue` are supported inside loops. They cannot cross function boundaries.

### Functions

```astra
fn add(a: number, b: number): number
  return a + b
end

speak add(2, 3)
```

Functions support lexical closures, recursion, typed parameters, optional return type annotations, and `return`. A function without an explicit return produces null.

### Classes

```astra
class Counter
  fn init(self, start: number)
    self.value = start
  end

  fn increment(self): number
    self.value += 1
    return self.value
  end
end

value counter: Counter := Counter(5)
speak counter.increment()
```

- Class bodies contain methods.
- `init` is the optional constructor.
- Every method declares `self` as its first parameter.
- Instance fields are created by assigning to `self.field`.
- Methods are called with `instance.method(...)`.
- Inheritance, static methods, and access modifiers are not implemented in v0.3.

### Exceptions

```astra
try
  throw "something went wrong"
catch problem
  speak problem
finally
  speak "always runs"
end
```

`catch` also receives interpreter runtime errors as strings. `finally` runs when control leaves the try block, including a return.

## Arrays and strings

Array literals use square brackets. Indices start at zero. Both arrays and strings expose `.length`. Arrays support `.push(value)`, `.pop()`, `.includes(value)`, `.join(separator)`, and `.slice(start, end)`. Strings support `.upper()`, `.lower()`, `.trim()`, `.includes(value)`, `.split(separator)`, and `.replace(old, new)`.

## Modules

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

Paths for file modules are resolved relative to the importing file. Only exported values, functions, and classes are exposed as module members. Built-in standard modules are imported with names such as `std/math`.

## Runtime limits

The interpreter enforces an execution-step budget and a per-loop iteration limit to prevent accidental runaway programs. These are implementation safeguards, not language-level guarantees.

## Not yet implemented

The v0.3 interpreter does not implement inheritance, dictionaries/maps, user-defined operators, asynchronous execution, package management, a debugger, a bytecode compiler, or a formal static type checker. Type checks currently happen at runtime.
