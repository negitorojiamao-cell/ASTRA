import test from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { TypeChecker } from "../src/typechecker.js";

function parse(source){
  return new Parser(new Lexer(source).scan()).parse();
}
function check(source){
  return new TypeChecker().check(parse(source));
}

test("typed map.get is nullable instead of silently dynamic",()=>{
  const safe=[
    'value scores: map<string, number> := {"Ada": 10}',
    'value maybeScore: number | null := scores.get("missing")'
  ].join("\n");
  assert.equal(check(safe).ok,true);
  const unsafe=[
    'value scores: map<string, number> := {"Ada": 10}',
    'value score: number := scores.get("Ada")'
  ].join("\n");
  assert.throws(()=>check(unsafe),/Cannot assign number \| null to number/);
  const arithmetic=[
    'value scores: map<string, number> := {"Ada": 10}',
    'speak scores.get("Ada") + 1'
  ].join("\n");
  assert.throws(()=>check(arithmetic),/Operator \+ expects numbers/);
});

test("typed array.pop is nullable and requires an empty-result guard",()=>{
  const safe=[
    "value values: array<number> := []",
    "value popped: number | null := values.pop()"
  ].join("\n");
  assert.equal(check(safe).ok,true);
  const unsafe=[
    "fn first(values: array<number>): number",
    "  return values.pop()",
    "end"
  ].join("\n");
  assert.throws(()=>check(unsafe),/Return type number \| null does not match number/);
  const arithmetic=[
    "value values: array<number> := [1]",
    "speak values.pop() + 1"
  ].join("\n");
  assert.throws(()=>check(arithmetic),/Operator \+ expects numbers/);
});

test("class inheritance cycles are rejected",()=>{
  assert.throws(()=>check([
    "class Alpha extends Beta",
    "end",
    "class Beta extends Alpha",
    "end"
  ].join("\n")),/Circular class inheritance/);
});

test("method overrides enforce contravariant parameters and covariant returns",()=>{
  const valid=[
    "class Animal",
    "end",
    "class Dog extends Animal",
    "end",
    "class Base",
    "  fn convert(self, input: Dog): Animal",
    "    return input",
    "  end",
    "end",
    "class Derived extends Base",
    "  fn convert(self, input: Animal): Dog",
    "    return Dog()",
    "  end",
    "end",
    "value instance: Base := Derived()"
  ].join("\n");
  assert.equal(check(valid).ok,true);

  const narrowParameter=[
    "class Animal",
    "end",
    "class Dog extends Animal",
    "end",
    "class Base",
    "  fn process(self, input: Animal): Animal",
    "    return input",
    "  end",
    "end",
    "class Derived extends Base",
    "  fn process(self, input: Dog): Animal",
    "    return input",
    "  end",
    "end"
  ].join("\n");
  assert.throws(()=>check(narrowParameter),/Override parameter input must accept Animal, but accepts Dog/);

  const wideReturn=[
    "class Animal",
    "end",
    "class Dog extends Animal",
    "end",
    "class Base",
    "  fn create(self): Dog",
    "    return Dog()",
    "  end",
    "end",
    "class Derived extends Base",
    '  fn create(self): string',
    '    return "not an animal"',
    "  end",
    "end"
  ].join("\n");
  assert.throws(()=>check(wideReturn),/Override return type string is not compatible with parent return type Dog/);
});

test("method overrides preserve optional arity and async behavior",()=>{
  const missingOptional=[
    "class Base",
    "  fn render(self, label: string = \"default\"): string",
    "    return label",
    "  end",
    "end",
    "class Derived extends Base",
    "  fn render(self, label: string): string",
    "    return label",
    "  end",
    "end"
  ].join("\n");
  assert.throws(()=>check(missingOptional),/must accept every argument list/);

  const asyncMismatch=[
    "class Base",
    "  async fn load(self): string",
    '    return "base"',
    "  end",
    "end",
    "class Derived extends Base",
    "  fn load(self): string",
    '    return "derived"',
    "  end",
    "end"
  ].join("\n");
  assert.throws(()=>check(asyncMismatch),/must preserve the async modifier/);
});

test("infers union return types across branches",()=>{
  const source=[
    "fn lookup(found: boolean)",
    "  if found then",
    "    return 42",
    "  else",
    '    return "missing"',
    "  end",
    "end",
    "value result: number | string := lookup(true)"
  ].join("\n");
  assert.equal(check(source).ok,true);
  assert.throws(()=>check(source.replace("number | string","number")),/Cannot assign number \| string to number/);
});

test("includes implicit null in return inference when a function can fall through",()=>{
  const source=[
    "fn maybe(flag: boolean)",
    "  if flag then",
    "    return 42",
    "  end",
    "end",
    "value result: number | null := maybe(true)"
  ].join("\n");
  assert.equal(check(source).ok,true);
  assert.throws(()=>check(source.replace("number | null","number")),/Cannot assign number \| null to number/);
});

test("infers forward-referenced function returns before checking call sites",()=>{
  const source=[
    "fn caller(input: number)",
    "  return later(input)",
    "end",
    "fn later(input: number)",
    "  return input + 1",
    "end",
    "value result: number := caller(1)"
  ].join("\n");
  assert.equal(check(source).ok,true);
  assert.throws(()=>check(source.replace("value result: number","value result: string")),/Cannot assign number to string/);
});

test("functions that always throw infer never rather than null",()=>{
  const source=[
    "fn fail()",
    '  throw "failure"',
    "end",
    "fn use(): number",
    "  return fail()",
    "end"
  ].join("\n");
  assert.equal(check(source).ok,true);
});

test("checks every possible union operand pair for comparisons",()=>{
  const source=[
    "fn maybe(flag: boolean): number | string",
    "  if flag then",
    "    return 1",
    "  else",
    '    return "one"',
    "  end",
    "end",
    "value mixed: number | string := maybe(true)",
    "speak mixed < 5"
  ].join("\n");
  assert.throws(()=>check(source),/Cannot compare different types across possible union values: number \| string and number/);
});

test("infers all possible results of overloaded string and numeric addition",()=>{
  const safe=[
    "fn maybe(flag: boolean): number | string",
    "  if flag then",
    "    return 1",
    "  else",
    '    return "one"',
    "  end",
    "end",
    "value mixed: number | string := maybe(true)",
    "value result: number | string := mixed + 1"
  ].join("\n");
  assert.equal(check(safe).ok,true);
  assert.throws(()=>check(safe.replace("number | string := mixed + 1","number := mixed + 1")),/Cannot assign number \| string to number/);
});

test("class assignability, inherited methods and field lookup work beyond 100 levels",()=>{
  const lines=[
    "class Root",
    "  fn init(self, label: string)",
    "    self.label = label",
    "  end",
    "  fn value(self): number",
    "    return 7",
    "  end",
    "end"
  ];
  for(let index=1;index<=125;index++){
    lines.push("class Level"+index+" extends "+(index===1?"Root":"Level"+(index-1)),"end");
  }
  lines.push(
    "value root: Root := Level125(\"ASTRA\")",
    "value label: string := root.label",
    "value score: number := root.value()"
  );
  assert.equal(check(lines.join("\n")).ok,true);
  const invalid=lines.slice(0,-1).concat("value score: string := root.value()");
  assert.throws(()=>check(invalid.join("\n")),/Cannot assign number to string/);
});

test("override checking treats any as dynamic rather than as a proof of subtyping",()=>{
  const narrowAnyParameter=[
    "class Base",
    "  fn convert(self, input): any",
    "    return input",
    "  end",
    "end",
    "class Derived extends Base",
    "  fn convert(self, input: number): number",
    "    return input",
    "  end",
    "end"
  ].join("\n");
  assert.throws(()=>check(narrowAnyParameter),/Override parameter input must accept any, but accepts number/);

  const anyReturn=[
    "class Base",
    "  fn value(self): number",
    "    return 1",
    "  end",
    "end",
    "class Derived extends Base",
    "  fn value(self)",
    "    return self.unknownField",
    "  end",
    "end"
  ].join("\n");
  assert.throws(()=>check(anyReturn),/Override return type any is not compatible with parent return type number/);
});

test("instance methods must explicitly declare self as the first parameter",()=>{
  const source=[
    "class Example",
    "  fn invalid()",
    "    return 1",
    "  end",
    "end"
  ].join("\n");
  assert.throws(()=>check(source),/must declare self as its first parameter/);
});

test("resolves long chains of backward-referenced function signatures",()=>{
  const lines=[];
  lines.push("fn function0(): number","  return 1","end");
  for(let index=1;index<=60;index++){
    lines.push("fn function"+index+"()","  return function"+(index-1)+"()","end");
  }
  lines.push("value result: number := function60()");
  assert.equal(check(lines.join("\n")).ok,true);
  const invalid=lines.slice(0,-1).concat("value result: string := function60()");
  assert.throws(()=>check(invalid.join("\n")),/Cannot assign number to string/);
});

test("empty collection arguments do not mask generic inference from later arguments",()=>{
  const source=[
    "fn append<T>(items: array<T>, item: T): number",
    "  items.push(item)",
    "  return items.length",
    "end",
    "value values: array<number> := []",
    "value count: number := append(values, 7)"
  ].join("\n");
  assert.equal(check(source).ok,true);
  assert.throws(()=>check(source.replace("append(values, 7)","append(values, \"bad\")")),/Argument item expects number, got string/);
});

test("await preserves non-task expression types",()=>{
  const source=[
    "value numberValue: number := await 42",
    'value textValue: string := await "ASTRA"',
    "value booleanValue: boolean := await true"
  ].join("\n");
  assert.equal(check(source).ok,true);
  assert.throws(()=>check(source.replace("numberValue: number","numberValue: string")),/Cannot assign number to string/);
});

test("await unwraps task return types without widening them",()=>{
  const source=[
    "async fn load(): number",
    "  return 42",
    "end",
    "value result: number := await load()"
  ].join("\n");
  assert.equal(check(source).ok,true);
});

test("override subtyping rejects any hidden inside union parameters and returns",()=>{
  const narrowParameter=[
    "class Base",
    "  fn convert(self, input: number | any): number",
    "    return 1",
    "  end",
    "end",
    "class Derived extends Base",
    "  fn convert(self, input: number): number",
    "    return 1",
    "  end",
    "end"
  ].join("\n");
  assert.throws(()=>check(narrowParameter),/Override parameter input must accept number \\| any, but accepts number/);

  const wideReturn=[
    "class Base",
    "  fn value(self): number",
    "    return 1",
    "  end",
    "end",
    "class Derived extends Base",
    "  fn value(self): number | any",
    "    return 1",
    "  end",
    "end"
  ].join("\n");
  assert.throws(()=>check(wideReturn),/Override return type number \\| any is not compatible with parent return type number/);
});

test("infers recursive return types from terminating base branches",()=>{
  const source=[
    "fn countdown(count: number)",
    "  if count <= 0 then",
    "    return 0",
    "  else",
    "    return countdown(count - 1)",
    "  end",
    "end",
    "value result: number := countdown(5)"
  ].join("\n");
  assert.equal(check(source).ok,true);
  assert.throws(()=>check(source.replace("value result: number","value result: string")),/Cannot assign number to string/);
});

test("mutually recursive functions propagate inferred return types",()=>{
  const source=[
    "fn even(count: number)",
    "  if count == 0 then",
    "    return true",
    "  else",
    "    return odd(count - 1)",
    "  end",
    "end",
    "fn odd(count: number)",
    "  if count == 0 then",
    "    return false",
    "  else",
    "    return even(count - 1)",
    "  end",
    "end",
    "value result: boolean := even(10)"
  ].join("\n");
  assert.equal(check(source).ok,true);
});

test("propagates inferred return types through long class-method call chains",()=>{
  const lines=["class Chain"];
  for(let index=0;index<40;index++){
    lines.push("  fn value"+index+"(self)");
    lines.push(index===39?"    return 42":"    return self.value"+(index+1)+"()");
    lines.push("  end");
  }
  lines.push("end","value result: number := Chain().value0()");
  assert.equal(check(lines.join("\n")).ok,true);
  const invalid=lines.slice(0,-1).concat("value result: string := Chain().value0()");
  assert.throws(()=>check(invalid.join("\n")),/Cannot assign number to string/);
});

test("generic default parameters must be valid for every inferred type",()=>{
  const unsafe=[
    "fn choose<T>(input: T, fallback: T = 1): T",
    "  return fallback",
    "end",
    'value result: string := choose("text")'
  ].join("\n");
  assert.throws(()=>check(unsafe),/Default value for fallback has type number, expected T/);

  const safe=[
    "fn choose<T>(input: T, fallback: T = input): T",
    "  return fallback",
    "end",
    'value result: string := choose("text")'
  ].join("\n");
  assert.equal(check(safe).ok,true);
});

test("string concatenation retains a string result when the other operand is dynamic",()=>{
  const source=[
    "value dynamic: any := false",
    'value text: string := dynamic + "suffix"'
  ].join("\n");
  assert.equal(check(source).ok,true);
});
