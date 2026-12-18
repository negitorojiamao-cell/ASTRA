import test from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { BytecodeCompiler, VirtualMachine } from "../src/bytecode.js";
import { optimizeBytecode } from "../src/optimizer.js";
import { validateBytecode } from "../src/bytecode-validator.js";

function parse(source){
  return new Parser(new Lexer(source).scan()).parse();
}

test("optimizer preserves finally handler entries and behavior",async()=>{
  const ast=parse([
    "try",
    "  speak \"body\"",
    "finally",
    "  speak 2 + 3",
    "end"
  ].join("\n"));
  const bytecode=new BytecodeCompiler().compile(ast);
  assert.ok(bytecode.some(instruction=>instruction.op==="TRY_BEGIN_FINALLY"));
  const optimized=optimizeBytecode(bytecode);
  assert.equal(validateBytecode(optimized).ok,true);
  const interpreterOutput=[],vmOutput=[],optimizedOutput=[];
  await new Interpreter(value=>interpreterOutput.push(value)).run(ast);
  await new VirtualMachine(value=>vmOutput.push(value)).runAsync(bytecode);
  await new VirtualMachine(value=>optimizedOutput.push(value)).runAsync(optimized);
  assert.deepEqual(vmOutput,interpreterOutput);
  assert.deepEqual(optimizedOutput,interpreterOutput);
});

test("optimizer preserves function and class-method entry offsets",async()=>{
  const ast=parse([
    "fn calculate()",
    "  return 2 + 3",
    "end",
    "class Counter",
    "  fn value(self)",
    "    return 4 * 5",
    "  end",
    "end",
    "speak calculate()",
    "value counter := Counter()",
    "speak counter.value()"
  ].join("\n"));
  const bytecode=new BytecodeCompiler().compile(ast);
  const optimized=optimizeBytecode(bytecode);
  const rawOutput=[],optimizedOutput=[];
  await new VirtualMachine(value=>rawOutput.push(value)).runAsync(bytecode);
  await new VirtualMachine(value=>optimizedOutput.push(value)).runAsync(optimized);
  assert.deepEqual(optimizedOutput,rawOutput);
});
