import test from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { TypeChecker } from "../src/typechecker.js";

function check(source){
  const ast=new Parser(new Lexer(source).scan()).parse();
  return new TypeChecker().check(ast);
}

test("narrows nullable unions in the non-null branch",()=>{
  const source=[
    "fn incrementIfPresent(item: number | null): number",
    "  if item != null then",
    "    return item + 1",
    "  else",
    "    return 0",
    "  end",
    "end",
    "value result: number := incrementIfPresent(4)"
  ].join("\n");
  assert.equal(check(source).ok,true);
});

test("narrows nullable unions in the null branch and with reversed comparisons",()=>{
  const source=[
    "fn incrementIfPresent(item: number | null): number",
    "  if null == item then",
    "    return 0",
    "  else",
    "    return item + 1",
    "  end",
    "end"
  ].join("\n");
  assert.equal(check(source).ok,true);
});

test("supports negated nullable guards",()=>{
  const source=[
    "fn incrementIfPresent(item: number | null): number",
    "  if not (item == null) then",
    "    return item + 1",
    "  else",
    "    return 0",
    "  end",
    "end"
  ].join("\n");
  assert.equal(check(source).ok,true);
});

test("invalidates narrowing after assigning to the guarded variable",()=>{
  const source=[
    "fn invalidAfterAssignment(item: number | null): number",
    "  if item != null then",
    "    item = null",
    "    return item + 1",
    "  else",
    "    return 0",
    "  end",
    "end"
  ].join("\n");
  assert.throws(()=>check(source),/Operator \+ expects numbers/);
});

test("does not narrow dynamic any values",()=>{
  const source=[
    "fn dynamicValue(item: any): number",
    "  if item != null then",
    "    return 1",
    "  else",
    "    return 0",
    "  end",
    "end"
  ].join("\n");
  assert.equal(check(source).ok,true);
});

test("invalidates an outer null guard after a nested conditional writes the variable",()=>{
  const source=[
    "fn invalidAfterNestedWrite(item: number | null): number",
    "  if item != null then",
    "    if true then",
    "      item = null",
    "    end",
    "    return item + 1",
    "  else",
    "    return 0",
    "  end",
    "end"
  ].join("\n");
  assert.throws(()=>check(source),/Operator.*expects numbers/);
});

test("invalidates a null guard after a closure call that may mutate its capture",()=>{
  const source=[
    "fn invalidAfterClosureCall(item: number | null): number",
    "  if item != null then",
    "    fn clearItem()",
    "      item = null",
    "    end",
    "    clearItem()",
    "    return item + 1",
    "  else",
    "    return 0",
    "  end",
    "end"
  ].join("\n");
  assert.throws(()=>check(source),/Operator.*expects numbers/);
});

test("invalidates an outer null guard after a nested branch calls a mutating closure",()=>{
  const source=[
    "fn invalidAfterNestedCall(item: number | null): number",
    "  if item != null then",
    "    fn clearItem()",
    "      item = null",
    "    end",
    "    if true then",
    "      clearItem()",
    "    end",
    "    return item + 1",
    "  else",
    "    return 0",
    "  end",
    "end"
  ].join("\n");
  assert.throws(()=>check(source),/Operator.*expects numbers/);
});

test("invalidates a null guard after awaiting a task that can mutate a capture",()=>{
  const source=[
    "fn invalidAfterAwait(item: number | null): number",
    "  async fn clearItem()",
    "    item = null",
    "  end",
    "  value pending := clearItem()",
    "  if item != null then",
    "    await pending",
    "    return item + 1",
    "  else",
    "    return 0",
    "  end",
    "end"
  ].join("\n");
  assert.throws(()=>check(source),/Operator.*expects numbers/);
});

test("narrows nullable unions through the true branch of short-circuit and",()=>{
  const source=[
    "fn incrementPositive(item: number | null): number",
    "  if item != null and item + 2 > 0 then",
    "    return item + 1",
    "  else",
    "    return 0",
    "  end",
    "end"
  ].join("\\n");
  assert.equal(check(source).ok,true);
});

test("narrows nullable unions through the false branch of short-circuit or",()=>{
  const source=[
    "fn incrementUnlessNullOrNegative(item: number | null): number",
    "  if item == null or item + 1 < 0 then",
    "    return 0",
    "  else",
    "    return item + 1",
    "  end",
    "end"
  ].join("\\n");
  assert.equal(check(source).ok,true);
});

test("does not narrow the true branch of or where the left operand may be true",()=>{
  const source=[
    "fn invalidOrTrueBranch(item: number | null): number",
    "  if item == null or item + 1 > 0 then",
    "    return item + 1",
    "  else",
    "    return 0",
    "  end",
    "end"
  ].join("\\n");
  assert.throws(()=>check(source),/Operator.*expects numbers/);
});

test("does not narrow the false branch of and where either operand may be false",()=>{
  const source=[
    "fn invalidAndFalseBranch(item: number | null): number",
    "  if item != null and item + 1 > 0 then",
    "    return 0",
    "  else",
    "    return item + 1",
    "  end",
    "end"
  ].join("\\n");
  assert.throws(()=>check(source),/Operator.*expects numbers/);
});
