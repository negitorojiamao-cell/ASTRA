import test from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { BytecodeCompiler, VirtualMachine } from "../src/bytecode.js";

function seededRandom(seed){
  let state=seed>>>0;
  return ()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/0x100000000);
}

function parse(source){
  return new Parser(new Lexer(source).scan()).parse();
}

function generatedExpression(random,depth){
  if(depth<=0)return String(Math.floor(random()*5));
  const operators=["+","-","*"];
  const operator=operators[Math.floor(random()*operators.length)];
  return "("+generatedExpression(random,depth-1)+" "+operator+" "+generatedExpression(random,depth-1)+")";
}

test("deterministic generated arithmetic programs agree across interpreter and VM",async()=>{
  const random=seededRandom(0xA57A2026);
  for(let index=0;index<120;index++){
    const source="speak "+generatedExpression(random,3);
    const ast=parse(source),interpreterOutput=[],vmOutput=[];
    await new Interpreter(value=>interpreterOutput.push(value)).run(ast);
    await new VirtualMachine(value=>vmOutput.push(value)).runAsync(new BytecodeCompiler().compile(ast));
    assert.deepEqual(vmOutput,interpreterOutput,"generated case "+index+": "+source);
  }
});
