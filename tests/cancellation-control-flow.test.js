import test from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { BytecodeCompiler, VirtualMachine } from "../src/bytecode.js";

function parse(source){
  return new Parser(new Lexer(source).scan()).parse();
}

function isAbort(error){
  return error?.name==="AbortError"&&/execution aborted/.test(error.message);
}

test("interpreter cancellation bypasses language catch but executes finally",async()=>{
  const controller=new AbortController();
  const output=[];
  const ast=parse([
    "try",
    "  while true do",
    "    speak \"work\"",
    "  end",
    "catch error",
    "  speak \"caught\"",
    "finally",
    "  speak \"finally\"",
    "end"
  ].join("\n"));
  const interpreter=new Interpreter(value=>{
    output.push(value);
    if(value==="work")controller.abort("stop");
  },{signal:controller.signal});
  await assert.rejects(interpreter.run(ast),isAbort);
  assert.deepEqual(output,["work","finally"]);
});

test("VM cancellation bypasses language catch but executes finally",async()=>{
  const controller=new AbortController();
  const output=[];
  const ast=parse([
    "try",
    "  while true do",
    "    speak \"work\"",
    "  end",
    "catch error",
    "  speak \"caught\"",
    "finally",
    "  speak \"finally\"",
    "end"
  ].join("\n"));
  const code=new BytecodeCompiler().compile(ast);
  const vm=new VirtualMachine(value=>{
    output.push(value);
    if(value==="work")controller.abort("stop");
  },{signal:controller.signal});
  await assert.rejects(vm.runAsync(code),isAbort);
  assert.deepEqual(output,["work","finally"]);
});
