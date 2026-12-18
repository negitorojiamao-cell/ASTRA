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

const programs=[
  {
    name:"scalar expressions, strings and short-circuit logic",
    source:'value result: number := 2 + 3 * 4\nspeak result\nspeak false and missing\nspeak true or missing\nspeak "AST" + "RA"',
    expected:[14,false,true,"ASTRA"]
  },
  {
    name:"loops, branches and compound assignment",
    source:'value total := 0\nfor n in [1, 2, 3] do\n total += n\nend\nif total == 6 then\n speak "six"\nelse\n speak "unexpected"\nend\nspeak total',
    expected:["six",6]
  },
  {
    name:"recursive functions and default arguments",
    source:'fn power(base: number, exponent: number = 2): number\nif exponent <= 0 then\nreturn 1\nend\nreturn base * power(base, exponent - 1)\nend\nspeak power(3)\nspeak power(2, 3)',
    expected:[9,8]
  },
  {
    name:"class construction, mutable fields and methods",
    source:'class Counter\nfn init(self, start: number)\nself.value = start\nend\nfn add(self, amount: number): number\nself.value += amount\nreturn self.value\nend\nend\nvalue count: Counter := Counter(10)\nspeak count.add(5)\nspeak count.value',
    expected:[15,15]
  },
  {
    name:"throw, catch and finally ordering",
    source:'try\nthrow "problem"\ncatch error\nspeak error\nfinally\nspeak "cleanup"\nend',
    expected:["problem","cleanup"]
  },
  {
    name:"async function and await",
    source:'async fn getValue(): number\nreturn 42\nend\nspeak await getValue()',
    expected:[42]
  }
];

test("static checker accepts the typed conformance baseline",()=>{
  const ast=parse("fn add(a: number, b: number): number\nreturn a + b\nend\nvalue total: number := add(2, 3)");
  assert.equal(new TypeChecker().check(ast).ok,true);
});

test("shared language subset agrees across interpreter, VM and optimized VM",async t=>{
  for(const item of programs){
    await t.test(item.name,async()=>{
      const ast=parse(item.source);
      const interpreterOutput=[],vmOutput=[],optimizedOutput=[];
      await new Interpreter(value=>interpreterOutput.push(value)).run(ast);

      const bytecode=new BytecodeCompiler().compile(ast);
      await new VirtualMachine(value=>vmOutput.push(value)).runAsync(bytecode);

      const optimized=optimizeBytecode(bytecode);
      await new VirtualMachine(value=>optimizedOutput.push(value)).runAsync(optimized);

      assert.deepEqual(interpreterOutput,item.expected);
      assert.deepEqual(vmOutput,interpreterOutput);
      assert.deepEqual(optimizedOutput,interpreterOutput);
    });
  }
});

test("interpreter, VM and optimized VM preserve division-by-zero failures",async()=>{
  const ast=parse("speak 10 / 0");
  const bytecode=new BytecodeCompiler().compile(ast);
  await assert.rejects(new Interpreter(()=>{}).run(ast),/division by zero/i);
  await assert.rejects(new VirtualMachine(()=>{}).runAsync(bytecode),/division by zero/i);
  await assert.rejects(new VirtualMachine(()=>{}).runAsync(optimizeBytecode(bytecode)),/division by zero/i);
});
