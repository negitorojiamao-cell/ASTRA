# ASTRA

ASTRA is an experimental general-purpose programming language with its own `.astra` syntax, lexer, parser, AST, interpreter, static-checking pass, and a stack-based bytecode VM for a supported subset. The runtime and tools are implemented in Node.js. ASTRA programs are not JavaScript files.

> **Release:** 1.0.0 development milestone. The language is usable for small programs and experiments, but it is not yet a production-hardened compiler toolchain.

## Requirements

- Node.js 18 or newer
- No third-party runtime dependencies

## Quick start

```powershell
git clone https://github.com/negitorojiamao-cell/ASTRA.git
cd ASTRA
node ./bin/astra.js --version
node ./bin/astra.js check examples/hello.astra
node ./bin/astra.js run examples/hello.astra
npm test
```

## A taste of ASTRA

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

## Language capabilities

- Values: numbers, strings, booleans, null, arrays, maps, functions, classes, instances, modules, and asynchronous tasks.
- Runtime type annotations for variables, parameters, return values, class instances, and generic arrays/maps.
- Generic functions with inferred type parameters and type aliases.
- Arithmetic, comparisons, short-circuit boolean operators, array/map literals and indexing.
- `if / else`, `while`, `for ... in`, `break`, and `continue`.
- Functions, lexical closures, recursion, and return values.
- Classes, constructors (`init`), single inheritance, `self`, and `super`.
- Exceptions using `throw`, `try`, `catch`, and `finally`.
- `async fn`, task values, `await`, and `std/async`.
- File modules and local package imports with `export`.
- Built-in modules: `std/math`, `std/text`, `std/array`, `std/random`, `std/sequence`, and `std/async`.
- An AST-based static-checking command, a simple step debugger, and an independently executable stack VM for its supported language subset.
- A local package manager with project manifests, package metadata, and a lock file.

## CLI

Run these from the project directory:

```powershell
# Interpret an ASTRA source file
node ./bin/astra.js run examples/advanced.astra

# Parse and perform best-effort static checks
node ./bin/astra.js check examples/advanced.astra

# Compile VM-supported syntax to a portable JSON bytecode file
node ./bin/astra.js compile examples/vm.astra

# Execute directly in the VM, or execute a saved bytecode file
node ./bin/astra.js vm examples/vm.astra
node ./bin/astra.js vm-file examples/vm.ab.json

# Step through AST nodes interactively
node ./bin/astra.js debug examples/hello.astra

# Create a project and manage local packages
node ./bin/astra.js pkg init my-project
node ./bin/astra.js pkg add mylib ..\mylib
node ./bin/astra.js pkg install
node ./bin/astra.js pkg remove mylib

# Run the regression suite
npm test
```

The bytecode compiler deliberately rejects unsupported syntax rather than silently switching to the interpreter. The VM currently supports values, variables, assignments, arrays, maps, expressions, conditional branches, loops, and loop control. Functions, classes, modules, exceptions, and async execution currently use the interpreter.

## Local packages

A local package source folder contains an `astra-package.json` manifest:

```json
{
  "name": "mylib",
  "version": "1.0.0",
  "entry": "main.astra"
}
```

After installing it with `astra pkg add mylib <folder>`, import it by package name:

```astra
import "mylib" as lib
speak lib.answer
```

The package manager is local-directory based. It does not download packages from a public registry or perform semantic-version resolution yet. Installed files are copied into the project's `packages/` directory; `astra.lock.json` records the selected local package versions and entry paths.

## Documentation and examples

- [Language specification](docs/LANGUAGE_SPEC.md)
- [Standard library reference](docs/STANDARD_LIBRARY.md)
- [Change log](CHANGELOG.md)
- [Advanced interpreter example](examples/advanced.astra)
- [Bytecode VM example](examples/vm.astra)
- [Async/task example](examples/async.astra)

## Important limitations

ASTRA 1.0.0 is a development milestone, not a claim of production readiness. In particular:

- The static checker is a useful early diagnostic pass, not a formally sound or complete static type system. Runtime type checks remain authoritative.
- The VM supports a subset of ASTRA. It does not yet compile functions, classes, module imports, exceptions, or async code.
- The package manager supports local folders only; there is no public package registry, dependency solver, or package signing.
- Class inheritance is single inheritance. Static methods, access modifiers, interfaces/traits, and reflection are not implemented.
- The debugger is a simple interactive AST-stepper, not a full IDE debugger with breakpoints or variable inspection panes.
- There is no native-code compiler, optimizer, language server, formatter, or editor extension yet.

The CI workflow runs the test suite and checks examples using Node.js 18, 20, and 22. Passing CI confirms those tested paths, not every possible program or platform configuration.
