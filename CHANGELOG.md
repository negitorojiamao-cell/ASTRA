# Changelog

All notable ASTRA language changes are documented here.

## [1.0.0] - 2026-12-13

### Added
- Single inheritance with parent-method dispatch through `super`.
- Maps with literals, typed maps, indexing, mutation, and standard members.
- Generic functions and recursive generic collection annotations.
- Async functions, task values, `await`, and the `std/async` module.
- A best-effort static checker exposed by `astra check`.
- A stack-based bytecode compiler and virtual machine for a documented ASTRA subset.
- Bytecode validation and saved bytecode execution using `astra vm-file`.
- Interactive AST-step debugging using `astra debug`.
- A local package manager using `astra.json`, `astra-package.json`, and `astra.lock.json`.
- Local package imports by package name.
- Runtime real-path checks for project and installed-package module boundaries.
- Expanded tests for async tasks, inheritance, generic types, maps, nested VM loops, bytecode validation, saved bytecode, and local package integration.
- CI coverage across Node.js 18, 20, and 22 on Linux, plus a Windows/PowerShell smoke job.

### Improved
- VM lexical scope handling and nested iterator state.
- VM short-circuit evaluation and indexed assignment.
- Runtime type alias and generic collection validation.
- Module path checks, package path validation, and symlink rejection.
- CLI documentation and the language/standard-library specifications.

### Known limitations
- The VM supports a subset of ASTRA and does not compile functions, classes, exceptions, modules, or async code.
- Static type checking is best-effort, not a formally sound type system.
- Package installation is local-folder based; there is no public registry, semver solver, transitive dependency resolver, or signature verification.
- The debugger is an AST stepper, not a full IDE debugger.
- No native-code compiler, optimizer, language server, or worker-thread concurrency is included.
