import test from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { BytecodeCompiler, VirtualMachine } from "../src/bytecode.js";

function parse(source){
  return new Parser(new Lexer(source).scan()).parse();
}

test("interpreter and VM reject direct and indirect circular type aliases",async()=>{
  for(const source of [
    "type Self = Self\nvalue invalid: Self := 1",
    "type First = Second\ntype Second = array<First>\nvalue invalid: First := []"
  ]){
    const ast=parse(source);
    await assert.rejects(
      new Interpreter(()=>{}).run(ast),
      /Circular type alias/
    );
    await assert.rejects(
      new VirtualMachine(()=>{}).runAsync(new BytecodeCompiler().compile(ast)),
      /Circular type alias/i
    );
  }
});
