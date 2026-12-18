import test from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { BytecodeCompiler, VirtualMachine } from "../src/bytecode.js";

function parse(source){
  return new Parser(new Lexer(source).scan()).parse();
}

test("interpreter and VM reject arithmetic results that overflow to Infinity",async()=>{
  const ast=parse("speak 10 ^ 1000");
  await assert.rejects(
    new Interpreter(()=>{}).run(ast),
    /Arithmetic result must be finite/
  );
  await assert.rejects(
    new VirtualMachine(()=>{}).runAsync(new BytecodeCompiler().compile(ast)),
    /arithmetic result must be finite/i
  );
});

test("interpreter and VM reject overflow from each numeric arithmetic family",async()=>{
  const overflowSources=[
    "speak (10 ^ 200) * (10 ^ 200)",
    "speak ((10 ^ 154) * (10 ^ 154)) + ((10 ^ 154) * (10 ^ 154))",
    "speak (10 ^ 200) ^ 2",
    "speak (10 ^ 200) / (10 ^ -200)"
  ];
  for(const source of overflowSources){
    const ast=parse(source);
    await assert.rejects(new Interpreter(()=>{}).run(ast),/Arithmetic result must be finite/);
    await assert.rejects(new VirtualMachine(()=>{}).runAsync(new BytecodeCompiler().compile(ast)),/arithmetic result must be finite/i);
  }
});

test("interpreter and VM preserve finite numeric boundary results",async()=>{
  const ast=parse("speak 10 ^ 10\nspeak 1 / 10");
  const interpreted=[],vmOutput=[];
  await new Interpreter(value=>interpreted.push(value)).run(ast);
  await new VirtualMachine(value=>vmOutput.push(value)).runAsync(new BytecodeCompiler().compile(ast));
  assert.deepEqual(vmOutput,interpreted);
  assert.deepEqual(interpreted,[10000000000,0.1]);
});
