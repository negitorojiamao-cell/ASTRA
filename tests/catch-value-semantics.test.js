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

test("class field types follow the first write and reject inconsistent writes",()=>{
  const inconsistent=parse([
    "class MutableBox",
    "  fn init(self)",
    "    self.value = 1",
    "  end",
    "  fn setText(self)",
    '    self.value = "text"',
    "  end",
    "end"
  ].join("\n"));
  assert.throws(()=>new TypeChecker().check(inconsistent),/member type number/);

  const nestedInconsistent=parse([
    "class MutableBox",
    "  fn init(self)",
    "    self.value = 1",
    "  end",
    "  fn setText(self, enabled: boolean)",
    "    if enabled then",
    '      self.value = "text"',
    "    end",
    "  end",
    "end"
  ].join("\n"));
  assert.throws(()=>new TypeChecker().check(nestedInconsistent),/member type number/);
});

test("inherited field writes preserve the parent field type",()=>{
  const source=parse([
    "class ParentBox",
    "  fn init(self)",
    "    self.value = 1",
    "  end",
    "end",
    "class ChildBox extends ParentBox",
    "  fn setText(self)",
    '    self.value = "text"',
    "  end",
    "end"
  ].join("\n"));
  assert.throws(()=>new TypeChecker().check(source),/member type number/);
});

test("class field inference handles simple expressions and recursive writes",()=>{
  const source=parse([
    "class NumericBox",
    "  fn init(self, start: number)",
    "    self.value = start + 1",
    "  end",
    "  fn increment(self)",
    "    self.value = self.value + 1",
    "  end",
    "  fn setText(self)",
    '    self.value = "wrong"',
    "  end",
    "end"
  ].join("\\n"));
  assert.throws(()=>new TypeChecker().check(source),/member type number/);

  const selfReferential=parse([
    "class SelfBox",
    "  fn init(self)",
    "    self.value = self.value",
    "  end",
    "end"
  ].join("\\n"));
  assert.doesNotThrow(()=>new TypeChecker().check(selfReferential));
});
