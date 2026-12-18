import test from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { TypeChecker } from "../src/typechecker.js";
import { BytecodeCompiler, VirtualMachine } from "../src/bytecode.js";
import { optimizeBytecode } from "../src/optimizer.js";

function parse(source){
  return new Parser(new Lexer(source).scan()).parse();
}

test("catch bindings do not assume thrown values are strings",()=>{
  const ast=parse([
    "fn recoverNumber(): number",
    "  try",
    "    throw 42",
    "  catch thrown",
    "    return thrown",
    "  end",
    "end",
    "fn recoverString(): string",
    "  try",
    '    throw "payload"',
    "  catch thrown",
    "    return thrown",
    "  end",
    "end"
  ].join("\n"));
  assert.equal(new TypeChecker().check(ast).ok,true);
});

test("interpreter, VM and optimized VM preserve thrown payload values",async()=>{
  const ast=parse([
    "try",
    "  throw 42",
    "catch caughtNumber",
    "  speak caughtNumber",
    "end",
    "try",
    '  throw "payload"',
    "catch caughtString",
    "  speak caughtString",
    "end",
    "try",
    "  throw null",
    "catch caughtNull",
    "  speak caughtNull",
    "end"
  ].join("\n"));
  const interpreterOutput=[],vmOutput=[],optimizedOutput=[];
  await new Interpreter(value=>interpreterOutput.push(value)).run(ast);
  const bytecode=new BytecodeCompiler().compile(ast);
  await new VirtualMachine(value=>vmOutput.push(value)).runAsync(bytecode);
  await new VirtualMachine(value=>optimizedOutput.push(value)).runAsync(optimizeBytecode(bytecode));
  assert.deepEqual(interpreterOutput,[42,"payload",null]);
  assert.deepEqual(vmOutput,interpreterOutput);
  assert.deepEqual(optimizedOutput,interpreterOutput);
});

test("class field inference unions writes from every method",()=>{
  const ast=parse([
    "class MutableBox",
    "  fn init(self)",
    "    self.value = 1",
    "  end",
    "  fn setText(self)",
    '    self.value = "text"',
    "  end",
    "end",
    "value box: MutableBox := MutableBox()",
    "box.setText()",
    "value result: number | string := box.value"
  ].join("\\n"));
  assert.equal(new TypeChecker().check(ast).ok,true);
  const unsafe=parse([
    "class MutableBox",
    "  fn init(self)",
    "    self.value = 1",
    "  end",
    "  fn setText(self)",
    '    self.value = "text"',
    "  end",
    "end",
    "value box: MutableBox := MutableBox()",
    "box.setText()",
    "value result: number := box.value"
  ].join("\\n"));
  assert.throws(()=>new TypeChecker().check(unsafe),/Cannot assign number \\| string to number/);
});
