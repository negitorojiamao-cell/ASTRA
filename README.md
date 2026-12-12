# ASTRA

ASTRA is an experimental interpreted programming language implemented in Node.js. It uses its own .astra syntax, lexer, parser, abstract syntax tree, and tree-walking interpreter. ASTRA source is not JavaScript.

## Requirements
- Node.js 18 or newer
- No third-party runtime dependencies

## Get started
```powershell
git clone https://github.com/negitorojiamao-cell/ASTRA.git
cd ASTRA
node ./bin/astra.js --version
node ./bin/astra.js check examples/hello.astra
node ./bin/astra.js run examples/hello.astra
npm test
```

## Example
```astra
value name := "ASTRA"
speak "Hello, " + name

fn factorial(n: number): number
  if n <= 1 then
    return 1
  end
  return n * factorial(n - 1)
end

speak factorial(5)
```

## Language features
- Variables and values: numbers, strings, booleans, null, arrays, functions, classes, instances, modules.
- Type annotations on variables, function parameters, and return values; built-in types, class types, and simple type aliases.
- Arithmetic, comparison and short-circuit boolean operators.
- if / else, while, for ... in, break, and continue.
- Functions with lexical closures, recursion, parameters, and return values.
- Classes with constructors (init), instance fields (self.field), and methods.
- Exceptions with throw, try, catch, and finally.
- Arrays and strings with common methods.
- File modules with import and export.
- Built-in modules: std/math, std/text, std/array, std/random, and std/sequence.
- CLI syntax validation using check, program execution using run, and --version / --help.
- Automated regression tests and GitHub Actions CI on Node.js 18, 20, and 22.

## Commands
```powershell
node ./bin/astra.js run <file.astra>
node ./bin/astra.js check <file.astra>
node ./bin/astra.js --version
node ./bin/astra.js --help
npm test
```

## Documentation
- Language specification: docs/LANGUAGE_SPEC.md
- Standard library reference: docs/STANDARD_LIBRARY.md
- Advanced example: examples/advanced.astra

## Project status
ASTRA v0.3 is an early-stage language implementation, not yet a production-ready general-purpose language. The current implementation is an interpreter, not a bytecode or native-code compiler. See the language specification for supported features and known limitations.

Not implemented in v0.3: inheritance, dictionaries/maps, generics, asynchronous execution, package management, a debugger, a bytecode compiler, and static type checking.
