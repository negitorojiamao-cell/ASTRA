import test from "node:test";
import assert from "node:assert/strict";
import { validateBytecode } from "../src/bytecode-validator.js";

const ins=(op,...args)=>({op,args});

test("accepts a try block whose normal and exceptional paths close the handler correctly",()=>{
  const code=[
    ins("TRY_BEGIN",5),
    ins("CONST","ok"),
    ins("PRINT"),
    ins("TRY_END"),
    ins("JUMP",6),
    ins("POP"),
    ins("HALT")
  ];
  assert.equal(validateBytecode(code).ok,true);
});

test("rejects a branch that reaches a catch block with a live handler",()=>{
  const code=[
    ins("TRY_BEGIN",4),
    ins("CONST","value"),
    ins("JUMP",4),
    ins("TRY_END"),
    ins("POP"),
    ins("HALT")
  ];
  assert.throws(()=>validateBytecode(code),/inconsistent exception handler stack/);
});

test("rejects a function return that bypasses handler cleanup",()=>{
  const code=[
    ins("MAKE_FUNCTION","bad",3,10,{params:[]}),
    ins("POP"),
    ins("JUMP",10),
    ins("TRY_BEGIN",7),
    ins("CONST",1),
    ins("RETURN"),
    ins("TRY_END"),
    ins("POP"),
    ins("CONST",2),
    ins("RETURN"),
    ins("HALT")
  ];
  // The metadata intentionally describes a function whose return path leaks
  // the active handler. The validator must reject it before execution.
  assert.throws(()=>validateBytecode(code),/active exception handlers|handler stack/);
});
