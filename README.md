# ASTRA

ASTRA is an experimental interpreted programming language implemented in Node.js. It has its own lexer, parser, abstract syntax tree, and interpreter; it is not JavaScript with a renamed extension.

## Requirements

- Node.js 18 or newer

## Run

```powershell
node ./bin/astra.js run examples/hello.astra
```

## First syntax

```text
speak "Hello, World!"
value name := "ASTRA"
speak name
```

## Status

ASTRA v0.1 is an early implementation. Syntax and features may evolve.
