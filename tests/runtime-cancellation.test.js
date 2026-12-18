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

test("interpreter cooperatively aborts an active synchronous loop",async()=>{
  const controller=new AbortController();
  let outputs=0;
  const ast=parse("while true do\n  speak 1\nend");
  const interpreter=new Interpreter(()=>{
    outputs++;
    if(outputs===2)controller.abort("test cancellation");
  },{signal:controller.signal});
  await assert.rejects(interpreter.run(ast),isAbort);
  assert.equal(outputs,2);
});

test("VM cooperatively aborts an active synchronous loop",async()=>{
  const controller=new AbortController();
  let outputs=0;
  const ast=parse("while true do\n  speak 1\nend");
  const bytecode=new BytecodeCompiler().compile(ast);
  const vm=new VirtualMachine(()=>{
    outputs++;
    if(outputs===2)controller.abort("test cancellation");
  },{signal:controller.signal});
  await assert.rejects(vm.runAsync(bytecode),isAbort);
  assert.equal(outputs,2);
});

test("interpreter cancellation signal reaches async child functions",async()=>{
  const controller=new AbortController();
  let outputs=0;
  const ast=parse([
    "async fn worker()",
    "  while true do",
    "    speak 1",
    "  end",
    "end",
    "value pending := worker()",
    "await pending"
  ].join("\n"));
  const interpreter=new Interpreter(()=>{
    outputs++;
    if(outputs===2)controller.abort("test cancellation");
  },{signal:controller.signal});
  await assert.rejects(interpreter.run(ast),isAbort);
  assert.equal(outputs,2);
});

test("VM cancellation signal reaches async child functions",async()=>{
  const controller=new AbortController();
  let outputs=0;
  const ast=parse([
    "async fn worker()",
    "  while true do",
    "    speak 1",
    "  end",
    "end",
    "value pending := worker()",
    "await pending"
  ].join("\n"));
  const bytecode=new BytecodeCompiler().compile(ast);
  const vm=new VirtualMachine(()=>{
    outputs++;
    if(outputs===2)controller.abort("test cancellation");
  },{signal:controller.signal});
  await assert.rejects(vm.runAsync(bytecode),isAbort);
  assert.equal(outputs,2);
});

test("pre-aborted signals reject even for empty interpreter programs",async()=>{
  const controller=new AbortController();
  controller.abort();
  await assert.rejects(new Interpreter(()=>{}, {signal:controller.signal}).run({type:"Program",body:[]}),isAbort);
});

test("pre-aborted signals reject before VM execution starts",async()=>{
  const controller=new AbortController();
  controller.abort();
  const code=new BytecodeCompiler().compile(parse("speak 1"));
  const vm=new VirtualMachine(()=>{}, {signal:controller.signal});
  await assert.rejects(vm.runAsync(code),isAbort);
});
