import test from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { BytecodeCompiler, VirtualMachine } from "../src/bytecode.js";
import { optimizeBytecode } from "../src/optimizer.js";
import { TypeChecker } from "../src/typechecker.js";

function seededRandom(seed){
  let state=seed>>>0;
  return ()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/0x100000000);
}

function parse(source){
  return new Parser(new Lexer(source).scan()).parse();
}

function statefulCase(random,index){
  const initial=Math.floor(random()*21)-10;
  const length=3+Math.floor(random()*10);
  const values=Array.from({length},()=>1+Math.floor(random()*9));
  const threshold=1+Math.floor(random()*12);
  const multiplier=1+Math.floor(random()*3);
  const source=[
    "value state: number := "+initial,
    "value values: array<number> := ["+values.join(", ")+"]",
    "fn adjust(delta: number): number",
    "  state += delta",
    "  return state",
    "end",
    "for item in values do",
    "  if state >= item then",
    "    state -= item",
    "  else",
    "    state += item",
    "  end",
    "  state = adjust((item % "+(2+Math.floor(random()*5))+") + "+multiplier+")",
    "  if state > "+threshold+" then",
    "    state -= "+multiplier,
    "  else",
    "    state += "+threshold,
    "  end",
    "end",
    "speak state"
  ].join("\n");
  return{name:"stateful-"+index,source};
}

const requested=Number.parseInt(process.env.ASTRA_FUZZ_STATEFUL_CASES??"",10);
const CASES=Number.isSafeInteger(requested)&&requested>0?Math.min(requested,5000):120;

test("seeded stateful programs agree across interpreter, VM and optimized VM",async()=>{
  const random=seededRandom(0x57A7EF01);
  for(let index=0;index<CASES;index++){
    const item=statefulCase(random,index);
    const ast=parse(item.source);
    const checked=new TypeChecker().check(ast);
    assert.equal(checked.ok,true,item.name+" type-check failed: "+JSON.stringify(checked.errors));
    const interpreterOutput=[],vmOutput=[],optimizedOutput=[];
    await new Interpreter(value=>interpreterOutput.push(value)).run(ast);
    const bytecode=new BytecodeCompiler().compile(ast);
    await new VirtualMachine(value=>vmOutput.push(value)).runAsync(bytecode);
    await new VirtualMachine(value=>optimizedOutput.push(value)).runAsync(optimizeBytecode(bytecode));
    assert.deepEqual(vmOutput,interpreterOutput,item.name+" VM mismatch:\n"+item.source);
    assert.deepEqual(optimizedOutput,interpreterOutput,item.name+" optimized VM mismatch:\n"+item.source);
  }
});
