import test from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { BytecodeCompiler, VirtualMachine, validateBytecode } from "../src/bytecode.js";
import { optimizeBytecode } from "../src/optimizer.js";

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
  for(let index=0;index<200;index++){
    const source="speak "+generatedExpression(random,3);
    const ast=parse(source),interpreterOutput=[],vmOutput=[],optimizedOutput=[];
    await new Interpreter(value=>interpreterOutput.push(value)).run(ast);
    const bytecode=new BytecodeCompiler().compile(ast);
    await new VirtualMachine(value=>vmOutput.push(value)).runAsync(bytecode);
    await new VirtualMachine(value=>optimizedOutput.push(value)).runAsync(optimizeBytecode(bytecode));
    assert.deepEqual(vmOutput,interpreterOutput,"generated VM case "+index+": "+source);
    assert.deepEqual(optimizedOutput,interpreterOutput,"generated optimized VM case "+index+": "+source);
  }
});

test("randomized malformed token streams fail with language diagnostics, never native exceptions",()=>{
  const random=seededRandom(0xA57A_F022);
  const fragments=[
    "value","const","speak","if","then","else","end","fn","return","for","in","do",
    "(",")","[","]","{","}",":",":=","=","+","-","*","/",",",".",
    "number","string","true","false","null","identifier","1",'"text"'
  ];
  for(let index=0;index<250;index++){
    const count=1+Math.floor(random()*28),parts=[];
    for(let token=0;token<count;token++)parts.push(fragments[Math.floor(random()*fragments.length)]);
    const source=parts.join(random()<0.25?String.fromCharCode(10):" ");
    try{
      const ast=parse(source);
      assert.equal(ast.type,"Program","case "+index+" returned an invalid AST root");
    }catch(error){
      assert.ok(error instanceof SyntaxError,"case "+index+" leaked a native exception: "+String(error));
    }
  }
});

test("generated invalid bytecode opcodes are rejected with validator diagnostics",()=>{
  const random=seededRandom(0xB17EC0DE);
  const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_";
  for(let index=0;index<300;index++){
    let opcode="INVALID_";
    const length=1+Math.floor(random()*16);
    for(let i=0;i<length;i++)opcode+=alphabet[Math.floor(random()*alphabet.length)];
    const candidate=[{op:opcode,args:[]},{op:"HALT",args:[]}];
    assert.throws(()=>validateBytecode(candidate),/^ASTRA bytecode:/);
  }
});
