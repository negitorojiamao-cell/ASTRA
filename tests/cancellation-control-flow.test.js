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

test("nested finalizers run inner-to-outer while cancellation bypasses both catches",async()=>{
  const source=[
    "try",
    "  try",
    "    while true do",
    "      speak \"work\"",
    "    end",
    "  catch innerError",
    "    speak \"inner-caught\"",
    "  finally",
    "    speak \"inner-finally\"",
    "  end",
    "catch outerError",
    "  speak \"outer-caught\"",
    "finally",
    "  speak \"outer-finally\"",
    "end"
  ].join("\n");
  const interpreterController=new AbortController(),vmController=new AbortController();
  const interpreterOutput=[],vmOutput=[];
  const interpreter=new Interpreter(value=>{
    interpreterOutput.push(value);
    if(value==="work")interpreterController.abort("stop");
  },{signal:interpreterController.signal});
  const bytecode=new BytecodeCompiler().compile(parse(source));
  const vm=new VirtualMachine(value=>{
    vmOutput.push(value);
    if(value==="work")vmController.abort("stop");
  },{signal:vmController.signal});
  await assert.rejects(interpreter.run(parse(source)),isAbort);
  await assert.rejects(vm.runAsync(bytecode),isAbort);
  assert.deepEqual(interpreterOutput,["work","inner-finally","outer-finally"]);
  assert.deepEqual(vmOutput,interpreterOutput);
});

test("a failing finally block replaces the pending cancellation in both runtimes",async()=>{
  const source=[
    "try",
    "  while true do",
    "    speak \"work\"",
    "  end",
    "finally",
    "  throw \"cleanup failed\"",
    "end"
  ].join("\n");
  const interpreterController=new AbortController(),vmController=new AbortController();
  const interpreter=new Interpreter(value=>{
    if(value==="work")interpreterController.abort("stop");
  },{signal:interpreterController.signal});
  const vm=new VirtualMachine(value=>{
    if(value==="work")vmController.abort("stop");
  },{signal:vmController.signal});
  await assert.rejects(interpreter.run(parse(source)),/cleanup failed/);
  await assert.rejects(vm.runAsync(new BytecodeCompiler().compile(parse(source))),/cleanup failed/);
});
