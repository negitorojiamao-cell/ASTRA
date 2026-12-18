# ASTRA Language Specification (1.0.0 development milestone)\n\n[日本語版](LANGUAGE_SPEC_JA.md)

This document describes the syntax and runtime behavior implemented in ASTRA 1.0.0. A documented construct is intended to work in the interpreter. The bytecode VM supports only the subset listed near the end of this document.

## 1. Program model

- Source files use UTF-8 and the `.astra` extension.
- The reference runtime is a tree-walking interpreter written in Node.js.
- Statements are separated by newlines or semicolons.
- Top-level function, class, type-alias and import declarations are initialized before top-level executable statements. Top-level class declarations are initialized parent-first even when a child appears earlier in the source. Nested declarations retain their enclosing block's execution order.
- A line beginning with `#` is a comment.
- Identifiers use ASCII letters or underscore at the start, followed by letters, digits, or underscore.
- Strings use double quotes. Supported escapes: `\n`, `\t`, `\"`, and `\\`.
- Numeric literals are finite decimal integers or fractions. Arithmetic results must also be finite; an operation that overflows to infinity or NaN raises a runtime error.

## 2. Values and types

Runtime values include numbers, strings, booleans, null, arrays, maps, functions, classes, instances, modules, and tasks.

```astra
value title := "ASTRA"
value count: number := 3
value enabled: boolean := true
value nothing: null := null
value scores: array<number> := [10, 20, 30]
value settings: map<string, boolean> := {"debug": true}
```

Built-in type annotations:

| Type | Meaning |
|---|---|
| `number` | Finite JavaScript number |
| `string` | Text |
| `boolean` | `true` or `false` |
| `null` | Null value |
| `array` / `array<T>` | Array; optional element type |
| `map<K, V>` | Map with key and value types |
| `function` | Callable value |
| `task<T>` | Asynchronous task returning T |
| `any` | Dynamic value; skips strict type comparison |
| `A | B` | Union type; accepts a value matching either member |

`list<T>` is an alias for `array<T>`. `Map` and `map` refer to the map type.

### Union types

A type annotation can accept one of multiple member types by separating them with `|`. Union members can be nested inside generic collection types.

```astra
value id: number | string := 42
id = "ASTRA"
value items: array<number | string> := [1, "two"]

fn display(item: number | string): number | string
  return item
end
```

The static checker checks assignment and argument compatibility against union members. Both the interpreter and VM enforce union membership at runtime, including typed collection mutations through dynamic aliases. Flow-sensitive narrowing supports simple `== null` and `!= null` guards on variables, including reversed comparisons and a leading `not`. For short-circuit conditions, the true branch of `and` and the false branch of `or` combine only the safe facts guaranteed by both operands. Direct or nested assignments to the guarded variable invalidate narrowing. Function and method calls and `await` conservatively clear active narrowing because a called closure or async task may mutate captured bindings. General type predicates (such as proving a union member is a string) and full control-flow proofs are not implemented.

### Type aliases

```astra
type Score = number
type ScoreList = array<Score>
type NameToScore = map<string, Score>

value best: Score := 100
value scores: ScoreList := [80, 90, 100]
```

Aliases can target built-in, class, and generic collection types. At the top level, aliases and classes are collected before type validation, so an alias may refer to another top-level alias or class declared later in the file. Circular aliases, including recursion through collection arguments, are rejected.

### Generic functions

```astra
fn identity<T>(item: T): T
  return item
end

speak identity(42)
speak identity("ASTRA")
```

Generic type parameters are inferred from call arguments. When arguments use a class and one of its subclasses, inference widens to the assignable parent type; unrelated concrete argument types are rejected rather than depending on argument order. An empty collection contributes no element-type evidence; another argument may determine the type parameter. Default parameter expressions must be compatible with their declared type for every permitted generic substitution. Collection type arguments are validated recursively when a typed value is declared or passed.

## 3. Operators

Arithmetic: `+`, `-`, `*`, `/`, `%`, `^`.

Comparison: `==`, `!=`, `<`, `<=`, `>`, `>=`.

Boolean: `and`, `or`, `not`.

Unary plus and minus are supported. `and` and `or` short-circuit. Addition concatenates if either operand is a string; otherwise arithmetic requires finite numbers. Division and remainder by zero raise runtime errors.

## 4. Statements

### Output, declarations, assignment

```astra
speak "Hello"
value score := 10
score += 5
score = score * 2
```

Compound assignment operators: `+=`, `-=`, `*=`, `/=`. Values are declared with `value name := expression`; optional annotations use `value name: type := expression`. `const name := expression` declares an immutable binding. Reassignment is rejected, while a referenced array or map may still be mutated.

### Conditions

```astra
if score >= 10 then
  speak "Pass"
else
  speak "Try again"
end
```

Each branch has its own block scope.

### Loops

```astra
while score > 0 do
  score -= 1
end

for item in [1, 2, 3] do
  speak item
end
```

- `while` repeats while the condition is truthy.
- `for ... in` iterates over arrays, strings, or map keys.
- `break` exits the nearest loop.
- `continue` starts the next iteration.
- Loop control cannot cross a function boundary.

### Functions

```astra
fn add(a: number, b: number): number
  return a + b
end

speak add(2, 3)
```

Functions support lexical closures, recursion, parameters, default parameter values, generic type parameters, optional parameter annotations, optional return annotations, and `return`. Parameters with defaults must appear after required parameters. Defaults are evaluated at call time from left to right and may use earlier parameters. An unannotated function infers a union of the types of its return statements. If control can fall through, null is included in the inferred return type; if it cannot return normally, the inferred type is never. A function with no explicit return and a normal fallthrough therefore produces null. Empty array and map literals infer never element/key/value types; annotate an empty collection when it is intended to receive values of a specific type. Function parameters are local to the call.

### Classes and inheritance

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

- Classes contain methods.
- `init` is the optional constructor; a derived class can inherit it.
- Every instance method declares `self` as its first parameter.
- Instance fields are created by assigning to `self.field`.
- Single inheritance uses `class Child extends Parent`.
- `super.method(...)` invokes a parent implementation.
- Class types accept instances of that class and its subclasses.
- A subclass override must preserve the async modifier, accept every argument list accepted by the parent (including optional arguments), use contravariant parameter types, and return a type assignable to the parent's return type.
- Cyclic class inheritance is rejected. Generic overrides must preserve the parent's generic parameter names and order.

Multiple inheritance, static methods, access modifiers, interfaces, and traits are not implemented.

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

`throw` raises a language value. `catch` receives the thrown value or a runtime error message as a string. `finally` executes when control leaves the try block, including on return, break, or continue. A failure in finally replaces a pending control transfer or error.

## 5. Arrays, maps, and strings

### Arrays

Array literals use square brackets and indexes start at zero.

```astra
value numbers := [10, 20, 30]
numbers[1] = 99
numbers.push(40)
speak numbers.length
```

Array members:
- `.length`
- `.push(value)`
- `.pop()` (returns the element type unioned with null; returns null when the array is empty)
- `.includes(value)`
- `.join(separator)`
- `.slice(start, end)`

### Maps

Map literals use braces and key/value pairs.

```astra
value user := {"name": "Ada", "age": 17}
speak user["name"]
user["age"] = 18
speak user.get("age")
```

Map members:
- `.size` / `.length`
- `.get(key)`, `.set(key, value)`, `.has(key)`, `.delete(key)`
- `.keys()`, `.values()`, `.entries()`

Map iteration with `for ... in` yields keys. A missing map index raises an error; `.get(key)` returns null for a missing key. For a typed `map<K, V>`, the static return type of `.get(key)` is `V | null`; for an untyped map it remains `any`. A comparison between union-typed operands is accepted only when every possible pair of operand types is comparable.

### Strings

Strings expose `.length`, `.upper()`, `.lower()`, `.trim()`, `.includes(value)`, `.split(separator)`, and `.replace(old, new)`.

## 6. Async functions

```astra
import "std/async" as async

async fn getScore(): number
  await async.sleep(10)
  return 42
end

value task := getScore()
speak await task
```

Calling an async function returns a task. `await` waits for a task and produces its result; when its operand is not a task, it returns that value unchanged and preserves its static type. `std/async` currently exposes `sleep(milliseconds)` and `resolve(value)`. Sleep durations are clamped to 0–30,000 ms.

The async implementation uses JavaScript promises and independent interpreter call contexts. It is not a worker-thread runtime and does not provide CPU-parallel execution, cancellation, or structured-concurrency guarantees.

## 7. Modules and packages

### File modules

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

File module paths are resolved relative to the importing file and must remain inside the project directory after resolving symlinks. Only exported values, functions, and classes are exposed on the module object.

Built-in modules are imported with names such as `std/math` and `std/json`. The JSON module maps JSON objects to ASTRA maps and JSON arrays to arrays. Additional modules include `std/fs` (project-contained text-file I/O and directory listing), `std/path` (path utilities), `std/time` (timestamps and ISO conversion), `std/csv` (quoted CSV parsing/serialization), `std/http` (async HTTP/HTTPS GET/POST with 1–30,000 ms timeouts), and `std/test` (assertion helpers).

### Local packages

A project may contain `astra.json`; installed packages are stored under `packages/<name>`. Each local package source must include `astra-package.json` with `name`, `version`, and `entry` fields.

```astra
import "mylib" as lib
speak lib.answer
```

The package manager copies local package folders and resolves recursive local dependencies declared in `astra-package.json`. Dependency constraints support exact versions, caret ranges (for example `^1.2.0`), tilde ranges (for example `~1.2.0`), comparator sets (for example `>=1.0.0 <2.0.0`), wildcard ranges (for example `1.x`) and OR alternatives separated by `||`. Each installed dependency is recorded as an exact version in the project manifest and version 2 lockfile. The lockfile stores SHA-256 content integrity and is checked against installed package metadata. Packages must still be supplied from local folders: remote URLs, a public registry, signature verification and automatic network fetching are not implemented.

## 8. CLI and development tools

- `astra run file.astra`: execute with the interpreter.
- `astra check file.astra`: parse and run the best-effort static checker.
- `astra compile file.astra [output.ab.json]`: compile the VM-supported subset to JSON bytecode.
- `astra vm file.astra`: compile and execute directly in the VM.
- `astra vm-file output.ab.json`: validate and execute saved bytecode.
- `astra debug file.astra`: interactive AST debugger. Press Enter/`s` to step into, `n` to step over, `b <line>` to toggle a line breakpoint, `c` to continue, `v` to inspect variables, `w <name>` to watch a variable, `stack` to view the call stack, or `q` to quit.
- `astra test file.astra`: run top-level zero-argument `test_<name>` functions in deterministic name order; continue after failures and exit nonzero if any fail or no tests are present.
- `astra format file.astra [--write|--check]`: normalize or verify two-space block indentation; expression layout is preserved.
- `astra lsp`: start the initial stdio Language Server Protocol service.
- `astra pkg init|add|install|remove`: manage local packages and local semver-constrained dependencies.
- `npm test`: run the automated regression suite.

The static checker infers function and method return types from reachable `return` statements and checks their consistency; explicit return annotations are checked against each return. It remains best-effort. Union annotations are supported, but flow-sensitive narrowing and full control-flow proof are not implemented. It can miss errors or report false positives in unsupported or dynamic code. Runtime checks remain authoritative.

### Editor tooling

ASTRA includes an initial single-document stdio Language Server Protocol service, started with `node ./bin/astra.js lsp`. It provides full-document synchronization, syntax and static-type diagnostics, basic keyword/type/symbol completion, hover information, same-document definition lookup and document symbols. Workspace indexing, import-aware cross-file navigation, rename/refactoring and code actions are not implemented.

### Optional bytecode optimization

The `astra compile` and `astra vm` commands accept the opt-in `--optimize` flag. The current optimizer performs conservative scalar constant folding and preserves runtime failure behavior for operations such as division by zero. It is not a general optimizing compiler and does not guarantee a speedup for every workload.

## 9. Bytecode VM compatibility

The stack VM has a separate compiler, instruction validator, and runtime. Its supported subset includes:
- Declarations (including immutable `const`), variable access and assignment.
- Literals, arithmetic, comparisons, unary operators, short-circuit boolean expressions, arrays, maps, indexing and member access.
- Functions, recursion, lexical closures, ordered default parameters and `return`.
- Classes, constructors, instance fields, methods, async methods, single inheritance and `super`.
- `if / else`, `while`, `for ... in`, `break`, and `continue`.
- `throw`, `try/catch`, and `finally`. The VM executes finalizers on normal completion, thrown errors, returns, breaks and continues.
- Async functions, `await`, and `std/async` (`sleep(milliseconds)` and `resolve(value)`).
- Project-local file modules with exported values/functions/classes and cross-module calls.
- Synchronous `std/math`, `std/text`, `std/array`, `std/random`, `std/sequence`, `std/json`, `std/fs`, `std/path`, `std/time`, `std/csv`, and `std/test` modules.
- Async `std/async` and `std/http` modules. HTTP responses are maps containing `status`, `ok`, `body` and `headers`.

`VirtualMachine.run(code)` executes synchronous bytecode and throws a clear API error if the program suspends. Use `await vm.runAsync(code)` for bytecode that may use asynchronous functions, `await`, or async standard-library calls. The `astra vm` and `astra vm-file` CLI commands call the async-capable API automatically. Default values are evaluated from left to right at call time, so they can refer to earlier parameters.

VM file imports are restricted to the project directory (or installed local packages) after real-path/symlink resolution; circular file-module imports are rejected. Compiling unsupported syntax produces an explicit compiler error; the CLI does not silently fall back to the interpreter. Saved bytecode is validated for known opcodes, operand counts, jump bounds, function region metadata, control-flow boundaries, reachable stack heights, and the final HALT instruction before execution.

## 10. Runtime limits and known gaps

The interpreter enforces a total execution-step budget and a per-loop iteration limit. The VM has its own instruction budget. These safeguards reduce accidental runaway programs; they are not a sandbox against hostile code.

Not implemented in this milestone: native-code compilation, inheritance beyond single inheritance, static methods, access modifiers, interfaces/traits, a remote package registry or package signature verification, module hot reload, task cancellation, worker-thread parallelism, conditional debugger breakpoints, a graphical IDE debugger, LSP workspace indexing/cross-file navigation/refactoring/code actions, and a formally sound static type system. The static checker remains best-effort; runtime checks remain authoritative.
