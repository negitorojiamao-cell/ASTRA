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

test("generic type inference widens subclass and parent arguments independent of order",async()=>{
  const source=[
    "class Animal",
    "  fn score(self): number",
    "    return 42",
    "  end",
    "end",
    "class Dog extends Animal",
    "end",
    "fn choose<T>(first: T, second: T): T",
    "  return second",
    "end",
    "value left: Animal := choose(Dog(), Animal())",
    "value right: Animal := choose(Animal(), Dog())",
    "speak left.score()",
    "speak right.score()"
  ].join("\n");
  const ast=parse(source);
  assert.equal(new TypeChecker().check(ast).ok,true);
  const interpreted=[],vmOutput=[];
  await new Interpreter(value=>interpreted.push(value)).run(ast);
  await new VirtualMachine(value=>vmOutput.push(value)).runAsync(new BytecodeCompiler().compile(ast));
  assert.deepEqual(interpreted,[42,42]);
  assert.deepEqual(vmOutput,interpreted);
});
