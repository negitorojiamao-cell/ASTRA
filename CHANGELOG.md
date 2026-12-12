# Changelog

All notable ASTRA language changes are documented here.

## [0.3.0] - 2026-12-12

### Added
- Class declarations with constructors, instance fields, and instance methods.
- Runtime type annotations for variables, function parameters, and function return values.
- Type annotations for class instances and simple type aliases.
- Array and string methods.
- for-in loops, break, and continue.
- throw, try, catch, and finally.
- Built-in modules: std/math, std/text, std/array, std/random, and std/sequence.
- CLI syntax validation through the check command.
- Language specification, standard library reference, advanced example, and expanded CI coverage.

### Improved
- More robust handling of control flow across functions and finally blocks.
- Better diagnostics for invalid return and loop-control statements.
- CI now checks all .astra examples and runs them on Node.js 18, 20, and 22.
- Expanded regression suite to cover the new runtime features.

### Known limitations
- No inheritance, maps/dictionaries, generics, async execution, package manager, debugger, bytecode compiler, or static type checker.
- Types are checked at runtime.
