# ASTRA

ASTRA is an experimental interpreted programming language implemented in Node.js. Programs use the `.astra` extension and are processed by ASTRA's own lexer, parser, AST, and interpreter.

## Requirements

- Node.js 18 or newer
- No third-party runtime dependencies

## Run

```powershell
git clone https://github.com/negitorojiamao-cell/ASTRA.git
cd ASTRA
node ./bin/astra.js run examples/hello.astra
npm test
```

## Language tour

### Values and output

```astra
value name := "ASTRA"
value score: number := 42
speak name
speak score
```

Built-in types: `number`, `string`, `boolean`, `array`, `function`, and `any`.

### Functions

```astra
fn add(a: number, b: number)
  return a + b
end

speak add(10, 32)
```

Functions support recursion and return values.

### Arrays

```astra
value numbers := [10, 20, 30]
speak numbers[0]
numbers[1] = 99
speak numbers.length
```

Array indices start at zero.

### Type aliases

```astra
type Score = number
value best: Score := 100
speak best
```

### Modules

Create `math.astra`:

```astra
export value answer := 42

export fn double(n: number)
  return n * 2
end
```

Import it from another ASTRA file:

```astra
import "math.astra" as math
speak math.answer
speak math.double(21)
```

Module paths are resolved relative to the importing file. Only declarations marked with `export` are visible through the module alias.

## Current language features

- Lexer, parser, AST and tree-walking interpreter
- Variables, primitive values and type annotations
- Arithmetic, comparisons and boolean operators
- Conditional branches and while loops
- Functions, parameters, return values and recursion
- Arrays, indexing, mutation and `length`
- Type aliases and module imports/exports
- Runtime errors and execution limits
- Automated tests using Node's built-in test runner

## Status

ASTRA is early-stage software. The language grammar and runtime behavior may change as the specification matures. The current implementation is a tree-walking interpreter; it does not compile to JavaScript.
