import test from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { TypeChecker } from "../src/typechecker.js";

function check(source){
  const ast=new Parser(new Lexer(source).scan()).parse();
  return new TypeChecker().check(ast);
}

test("does not retain a nullable guard across a mutating call in an and condition",()=>{
  const source=[
    "fn unsafeAnd(item: number | null): number",
    "  fn clearItem()",
    "    item = null",
    "  end",
    "  if item != null and clearItem() then",
    "    return item + 1",
    "  else",
    "    return 0",
    "  end",
    "end"
  ].join("\n");
  assert.throws(()=>check(source),/Operator.*expects numbers/);
});

test("does not retain a nullable guard across a mutating call in an or condition",()=>{
  const source=[
    "fn unsafeOr(item: number | null): number",
    "  fn clearItem()",
    "    item = null",
    "  end",
    "  if item == null or clearItem() then",
    "    return 0",
    "  else",
    "    return item + 1",
    "  end",
    "end"
  ].join("\n");
  assert.throws(()=>check(source),/Operator.*expects numbers/);
});

test("retains safe nullable narrowing when the condition has no calls or awaits",()=>{
  const source=[
    "fn safeGuard(item: number | null): number",
    "  if item != null and item > 0 then",
    "    return item + 1",
    "  else",
    "    return 0",
    "  end",
    "end"
  ].join("\n");
  assert.equal(check(source).ok,true);
});


test("does not retain a nullable guard across an awaited call in a condition",()=>{
  const source=[
    "async fn unsafeAwait(item: number | null): number",
    "  async fn clearItem()",
    "    item = null",
    "  end",
    "  if item != null and await clearItem() then",
    "    return item + 1",
    "  else",
    "    return 0",
    "  end",
    "end"
  ].join("\n");
  assert.throws(()=>check(source),/Operator.*expects numbers/);
});
