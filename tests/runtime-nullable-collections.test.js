import test from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { BytecodeCompiler, VirtualMachine } from "../src/bytecode.js";

function parse(source){
  return new Parser(new Lexer(source).scan()).parse();
}

test("empty array pop returns null consistently in interpreter and VM",async()=>{
  const ast=parse([
    "value empty: array<number> := []",
    "value populated: array<number> := [7]",
    "speak empty.pop()",
    "speak populated.pop()"
  ].join("\n"));
  const interpreted=[],vmOutput=[];
  await new Interpreter(value=>interpreted.push(value)).run(ast);
  await new VirtualMachine(value=>vmOutput.push(value)).runAsync(new BytecodeCompiler().compile(ast));
  assert.deepEqual(interpreted,[null,7]);
  assert.deepEqual(vmOutput,interpreted);
});

test("typed collection nullable results retain runtime parity",async()=>{
  const ast=parse([
    "value values: array<number> := []",
    'value mapping: map<string, number> := {"present": 4}',
    "value popped: number | null := values.pop()",
    'value found: number | null := mapping.get("missing")',
    "speak popped",
    "speak found"
  ].join("\n"));
  const interpreted=[],vmOutput=[];
  await new Interpreter(value=>interpreted.push(value)).run(ast);
  await new VirtualMachine(value=>vmOutput.push(value)).runAsync(new BytecodeCompiler().compile(ast));
  assert.deepEqual(interpreted,[null,null]);
  assert.deepEqual(vmOutput,interpreted);
});

test("generic functions infer array element type from later arguments when the array is empty",async()=>{
  const source=[
    "fn append<T>(items: array<T>, item: T): number",
    "  items.push(item)",
    "  return items.length",
    "end",
    "value values: array<number> := []",
    "speak append(values, 7)",
    "speak values[0]"
  ].join("\n");
  const ast=parse(source),interpreterOutput=[],vmOutput=[];
  await new Interpreter(value=>interpreterOutput.push(value)).run(ast);
  await new VirtualMachine(value=>vmOutput.push(value)).runAsync(new BytecodeCompiler().compile(ast));
  assert.deepEqual(interpreterOutput,[1,7]);
  assert.deepEqual(vmOutput,interpreterOutput);
});

test("await returns ordinary values unchanged in both runtimes",async()=>{
  const ast=parse([
    "speak await 42",
    'speak await "ASTRA"',
    "speak await true"
  ].join("\n"));
  const interpreted=[],vmOutput=[];
  await new Interpreter(value=>interpreted.push(value)).run(ast);
  await new VirtualMachine(value=>vmOutput.push(value)).runAsync(new BytecodeCompiler().compile(ast));
  assert.deepEqual(interpreted,[42,"ASTRA",true]);
  assert.deepEqual(vmOutput,interpreted);
});
