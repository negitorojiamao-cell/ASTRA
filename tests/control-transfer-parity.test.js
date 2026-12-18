import test from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { BytecodeCompiler, VirtualMachine } from "../src/bytecode.js";
import { optimizeBytecode } from "../src/optimizer.js";

function parse(source){
  return new Parser(new Lexer(source).scan()).parse();
}

async function compareRuntimes(source,expected){
  const ast=parse(source);
  const interpreterOutput=[],vmOutput=[],optimizedOutput=[];
  await new Interpreter(value=>interpreterOutput.push(value)).run(ast);
  const bytecode=new BytecodeCompiler().compile(ast);
  await new VirtualMachine(value=>vmOutput.push(value)).runAsync(bytecode);
  await new VirtualMachine(value=>optimizedOutput.push(value)).runAsync(optimizeBytecode(bytecode));
  assert.deepEqual(interpreterOutput,expected);
  assert.deepEqual(vmOutput,interpreterOutput);
  assert.deepEqual(optimizedOutput,interpreterOutput);
}

test("return from nested try blocks executes finalizers from inner to outer",async()=>{
  await compareRuntimes([
    "fn result(): number",
    "  try",
    "    try",
    "      return 7",
    "    finally",
    '      speak "inner"',
    "    end",
    "  finally",
    '    speak "outer"',
    "  end",
    "end",
    "speak result()"
  ].join("\n"),["inner","outer",7]);
});

test("break from a try block executes its finalizer exactly once",async()=>{
  await compareRuntimes([
    "value total := 0",
    "for n in [1, 2, 3] do",
    "  try",
    "    if n == 2 then",
    "      break",
    "    end",
    "    total += n",
    "  finally",
    "    speak n",
    "  end",
    "end",
    "speak total"
  ].join("\n"),[1,2,1]);
});

test("continue from a try block executes its finalizer before advancing",async()=>{
  await compareRuntimes([
    "value total := 0",
    "for n in [1, 2, 3] do",
    "  try",
    "    if n == 2 then",
    "      continue",
    "    end",
    "    total += n",
    "  finally",
    "    speak n",
    "  end",
    "end",
    "speak total"
  ].join("\n"),[1,2,3,4]);
});

test("a return from finally overrides a pending return consistently",async()=>{
  await compareRuntimes([
    "fn result(): number",
    "  try",
    "    return 1",
    "  finally",
    "    return 2",
    "  end",
    "end",
    "speak result()"
  ].join("\n"),[2]);
});
