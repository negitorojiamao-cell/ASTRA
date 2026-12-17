import test from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { BytecodeCompiler, VirtualMachine, validateBytecode } from "../src/bytecode.js";
import { optimizeBytecode } from "../src/optimizer.js";

test("bytecode optimizer folds safe scalar constants and preserves interpreter parity",async()=>{
  const source=[
    "speak 2 + 3",
    "speak 4 * 5",
    'speak "AST" + "RA"',
    "speak 7 > 3"
  ].join("\n");
  const ast=new Parser(new Lexer(source).scan()).parse();
  const raw=new BytecodeCompiler().compile(ast);
  const optimized=optimizeBytecode(raw);
  assert.ok(optimized.optimizationStats.foldedConstants>=4);
  assert.equal(validateBytecode(optimized).ok,true);
  const interpreterOutput=[],rawOutput=[],optimizedOutput=[];
  await new Interpreter(value=>interpreterOutput.push(value)).run(ast);
  const rawResult=await new VirtualMachine(value=>rawOutput.push(value)).runAsync(raw);
  const optimizedResult=await new VirtualMachine(value=>optimizedOutput.push(value)).runAsync(optimized);
  assert.deepEqual(rawOutput,interpreterOutput);
  assert.deepEqual(optimizedOutput,interpreterOutput);
  assert.ok(optimizedResult.steps<rawResult.steps);
});

test("bytecode optimizer leaves division-by-zero to runtime",async()=>{
  const source="speak 1 / 0";
  const ast=new Parser(new Lexer(source).scan()).parse();
  const optimized=optimizeBytecode(new BytecodeCompiler().compile(ast));
  assert.equal(optimized.optimizationStats.foldedConstants,0);
  await assert.rejects(new VirtualMachine(()=>{}).runAsync(optimized),/Division by zero/);
});

test("bytecode optimizer preserves jump targets and function metadata",async()=>{
  const source=[
    "fn calculate()",
    "return 2 + 3",
    "end",
    "speak calculate()",
    "if true then",
    "speak 4 * 5",
    "end"
  ].join("\n");
  const ast=new Parser(new Lexer(source).scan()).parse();
  const raw=new BytecodeCompiler().compile(ast);
  const optimized=optimizeBytecode(raw);
  assert.equal(validateBytecode(optimized).ok,true);
  const rawOutput=[],optimizedOutput=[];
  await new VirtualMachine(value=>rawOutput.push(value)).runAsync(raw);
  await new VirtualMachine(value=>optimizedOutput.push(value)).runAsync(optimized);
  assert.deepEqual(optimizedOutput,rawOutput);
});
