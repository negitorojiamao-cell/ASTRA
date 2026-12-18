import test from "node:test";
import assert from "node:assert/strict";
import {
  BytecodeCompiler as PublicCompiler,
  VirtualMachine as PublicVM,
  validateBytecode as publicValidate
} from "../src/bytecode.js";
import { BytecodeCompiler as InternalCompiler } from "../src/bytecode-compiler.js";
import { VirtualMachine as InternalVM } from "../src/bytecode-vm.js";
import { validateBytecode as InternalValidate } from "../src/bytecode-validator.js";

test("public bytecode facade preserves direct module exports",()=>{
  assert.equal(PublicCompiler,InternalCompiler);
  assert.equal(PublicVM,InternalVM);
  assert.equal(publicValidate,InternalValidate);
});

test("public bytecode facade compiles, validates and executes a program",async()=>{
  const code=new PublicCompiler().compile({
    type:"Program",
    body:[{type:"Speak",value:{type:"Literal",value:"facade-ok"}}]
  });
  assert.equal(publicValidate(code).ok,true);
  const output=[];
  await new PublicVM(value=>output.push(value)).runAsync(code);
  assert.deepEqual(output,["facade-ok"]);
});
