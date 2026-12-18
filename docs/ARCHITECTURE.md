# ASTRA Architecture

This document describes the current implementation boundaries. It is an orientation guide, not a claim that every subsystem is already isolated into small modules.

## Source pipeline

```text
.astra source
   |
   v
src/lexer.js -> src/parser.js -> Program AST
                              |          |
                              v          v
                     src/typechecker.js  src/interpreter.js

Program AST -> src/bytecode-compiler.js -> bytecode-validator.js -> VirtualMachine
                                         |
                                         v
                                  src/optimizer.js
```

The interpreter is the reference runtime. The bytecode VM is an independent execution path for the subset documented in the language specification. Unsupported VM syntax must fail explicitly; it must not silently fall back to the interpreter.

## Current ownership map

| Area | Current files | Responsibility |
|---|---|---|
| Front end | `src/lexer.js`, `src/parser.js` | Tokens, syntax and source locations |
| Static analysis | `src/typechecker.js` | Best-effort type compatibility and diagnostics |
| Interpreter | `src/interpreter.js`, `src/runtime-control.js` | Reference language semantics, runtime values and cooperative cancellation |
| Bytecode compiler | `src/bytecode-compiler.js` | AST-to-stack-bytecode compiler |
| Bytecode validator | `src/bytecode-validator.js` | Opcode, metadata, control-flow and stack validation |
| Bytecode VM facade | `src/bytecode.js` | Stable public exports for the compiler, validator and runtime |
| Bytecode VM runtime | `src/bytecode-vm.js`, `src/runtime-control.js` | Execution engine, async runtime, imports, runtime values and cooperative cancellation |
| Optimization | `src/optimizer.js` | Optional conservative bytecode constant folding |
| Modules | `src/stdlib.js`, `src/package-manager.js` | Built-ins, local modules and package integrity |
| Editor services | `src/lsp.js`, `launcher/Program.cs` | Stdio LSP and Windows editor/launcher |
| CLI | `bin/astra.js` | Command dispatch and diagnostics |
| Verification | `tests/`, `scripts/check-*.js`, `.github/workflows/` | Regression, example, documentation and platform checks |

## Runtime invariants

1. The interpreter is the semantic reference. A VM implementation change must include a parity test for every affected shared construct.
2. Top-level functions, classes, type aliases and imports are prepared before top-level executable statements; top-level class parents are initialized before children. Interpreter and bytecode compiler must preserve this declaration model.
3. The VM must reject unsupported syntax during compilation. Its supported subset must not be described as the full language.
4. The bytecode validator is a format and structural validation layer, not a security sandbox for hostile programs.
5. Project file and package paths must remain inside their declared project/package boundaries after path and symlink resolution. Package trees must contain only regular files and directories; symlinks and special filesystem entries are rejected.
6. Static checking is best-effort. Runtime validation remains required; a successful `astra check` is not a proof of program safety or correctness.
7. An `AbortSignal` may be supplied as the interpreter or VM constructor's `signal` option. Cancellation is cooperative at AST-node or bytecode-instruction boundaries and is propagated to nested language functions and modules. It does not forcibly interrupt pending native I/O or arbitrary host promises.
8. Optimizations must preserve observable output and runtime failure behavior. Each optimization needs tests against both the interpreter and unoptimized VM.
9. A `catch` binding is dynamically typed because explicit `throw` preserves arbitrary values while host/runtime failures are exposed as messages. The checker must not assume every caught payload is a string.
10. Bytecode control-flow validation tracks the active exception-handler stack at each reachable instruction. Branches must agree on both operand-stack height and handler state, and normal returns or HALT may not leak active handlers.
11. A bytecode `RETURN` requires a return value and no active exception handler; it consumes that value and discards the rest of the current frame's operand stack when restoring the caller. `HALT` remains strict and requires an empty root stack.
11. An inferred class-field type is established by the first assignment found in base-to-derived class order and source order within methods (including nested blocks). Subsequent writes are checked against that type. If the first write cannot be inferred precisely, the field widens to dynamic `any`.

## Cooperative cancellation API

The JavaScript host may pass a standard `AbortSignal` when constructing either runtime:

```js
const controller = new AbortController();
const interpreter = new Interpreter(console.log, { signal: controller.signal });
const execution = interpreter.run(ast);

// From the host's cancellation control:
controller.abort();
await execution; // rejects with an AbortError
```

For bytecode, pass the same option to `VirtualMachine` and use `runAsync(code)`.
Cancellation is checked between AST nodes or bytecode instructions. It bypasses ASTRA
language `catch` blocks, while an active `finally` block is allowed to complete before
the `AbortError` is returned. Async language tasks inherit the signal. This is not
preemptive cancellation: a pending host-native I/O operation or arbitrary host Promise
cannot be forcibly interrupted unless that operation supports its own cancellation API.

## Testing boundaries

- Front-end tests should cover valid syntax, malformed input and source locations.
- Static-checker tests should include valid and invalid programs, unions, aliases, generics, class inheritance and function returns.
- Shared interpreter/VM behavior should use differential output and error tests, including mutable state, closures, loops and cancellation.
- Optimizer tests should compare optimized VM output and failures with the unoptimized VM and interpreter.
- Runtime cancellation tests should cover both root execution and nested asynchronous language functions.
- Package tests should cover strict semantic-version grammar and range edges, transitive graphs, lockfile integrity, rollback, symlinks, special filesystem entries and path escapes.
- LSP tests should cover monotonic document versions, malformed/oversized headers and message-body bounds.
- CI success is evidence only for the executed test corpus; it is not a formal proof.

## Refactoring direction

The public `src/bytecode.js` entry point is now a compatibility facade. The largest remaining runtime boundary is `src/bytecode-vm.js`, which still owns instruction dispatch, call-frame handling, exception routing, module loading and runtime values. Further separation should be incremental: preserve the existing VM API, move one cohesive responsibility at a time, and add interpreter/VM parity tests before changing execution behavior.
