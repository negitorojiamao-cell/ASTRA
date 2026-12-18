import test from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { TypeChecker } from "../src/typechecker.js";
import { BytecodeCompiler, VirtualMachine } from "../src/bytecode.js";

function parse(source){
  return new Parser(new Lexer(source).scan()).parse();
}

async function runBoth(source){
  const ast=parse(source);
  assert.equal(new TypeChecker().check(ast).ok,true);
  const interpreterOutput=[],vmOutput=[];
  await new Interpreter(value=>interpreterOutput.push(value)).run(ast);
  await new VirtualMachine(value=>vmOutput.push(value)).runAsync(new BytecodeCompiler().compile(ast));
  assert.deepEqual(vmOutput,interpreterOutput);
  return interpreterOutput;
}

test("top-level functions are available before their declaration in both runtimes",async()=>{
  const output=await runBoth([
    "value answer: number := getAnswer()",
    "fn getAnswer(): number",
    "  return 42",
    "end",
    "speak answer"
  ].join("\n"));
  assert.deepEqual(output,[42]);
});

test("top-level class inheritance is resolved parent-first even when source order is reversed",async()=>{
  const output=await runBoth([
    "class Child extends Parent",
    "  fn value(self): number",
    "    return 42",
    "  end",
    "end",
    "value item: Parent := Child()",
    "speak item.value()",
    "class Parent",
    "end"
  ].join("\n"));
  assert.deepEqual(output,[42]);
});

test("top-level type aliases and imports are initialized before dependent values",async()=>{
  const output=await runBoth([
    "fn getAnswer(): Later",
    "  return 42",
    "end",
    "value answer: Later := getAnswer()",
    "value pi := math.PI",
    'import "std/math" as math',
    "type Later = number",
    "speak answer",
    "speak pi > 3"
  ].join("\n"));
  assert.deepEqual(output,[42,true]);
});

test("type aliases may refer to classes declared later",async()=>{
  const output=await runBoth([
    "type Entity = LaterClass",
    "fn getEntity(): Entity",
    '    return LaterClass("created")',
    "end",
    "value entity: Entity := getEntity()",
    "speak entity.name",
    "class LaterClass",
    "  fn init(self, name: string)",
    "    self.name = name",
    "  end",
    "end"
  ].join("\n"));
  assert.deepEqual(output,["created"]);
});
