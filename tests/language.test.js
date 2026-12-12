import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";

function execute(source,options={}){
  const output=[];
  const program=new Parser(new Lexer(source).scan()).parse();
  new Interpreter(v=>output.push(v),options).run(program);
  return output;
}

test("prints strings and variables",()=>assert.deepEqual(execute('value name := "ASTRA"\nspeak name'),["ASTRA"]));
test("evaluates arithmetic precedence",()=>assert.deepEqual(execute("speak 2 + 3 * 4"),[14]));
test("runs if/else",()=>assert.deepEqual(execute('value n := 5\nif n > 3 then\nspeak "yes"\nelse\nspeak "no"\nend'),["yes"]));
test("runs while and compound assignment",()=>assert.deepEqual(execute("value n := 1\nwhile n <= 3 do\nspeak n\nn += 1\nend"),[1,2,3]));
test("rejects undeclared variables",()=>assert.throws(()=>execute("speak missing"),/Unknown variable/));
test("defines and calls functions with return values",()=>assert.deepEqual(execute("fn add(a, b)\nreturn a + b\nend\nspeak add(7, 8)"),[15]));
test("supports recursive functions",()=>assert.deepEqual(execute("fn fact(n)\nif n <= 1 then\nreturn 1\nend\nreturn n * fact(n - 1)\nend\nspeak fact(5)"),[120]));
test("supports arrays, indexing and mutation",()=>assert.deepEqual(execute("value xs := [10, 20, 30]\nxs[1] = 99\nspeak xs[1]\nspeak xs.length"),[99,3]));
test("enforces declared types",()=>assert.throws(()=>execute('value age: number := "young"'),/Type error/));
test("supports type aliases",()=>assert.deepEqual(execute("type Score = number\nvalue points: Score := 42\nspeak points"),[42]));
test("imports exported module members",()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-test-"));
  try{
    mkdirSync(join(dir,"lib"));
    writeFileSync(join(dir,"lib","math.astra"),"export value base := 40\nexport fn twice(n)\nreturn n * 2\nend\n");
    assert.deepEqual(execute('import "lib/math.astra" as math\nspeak math.base\nspeak math.twice(21)',{baseDir:dir}),[40,42]);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test("rejects wrong function argument count",()=>assert.throws(()=>execute("fn one(x)\nreturn x\nend\nspeak one()"),/expects 1 argument/));

test("creates classes, initializes fields and calls methods",()=>assert.deepEqual(execute(
  "class Counter\nfn init(self, start: number)\nself.value = start\nend\nfn add(self, amount: number): number\nself.value += amount\nreturn self.value\nend\nend\nvalue count: Counter := Counter(10)\nspeak count.add(5)\nspeak count.value"
),[15,15]));
test("checks class types",()=>assert.throws(()=>execute(
  'class User\nfn init(self)\nself.name = "A"\nend\nend\nvalue n: number := User()'
),/Type error/));
test("supports for loops over arrays and strings",()=>assert.deepEqual(execute(
  'for item in [2, 4, 6] do\nspeak item\nend\nfor letter in "ab" do\nspeak letter\nend'
),[2,4,6,"a","b"]));
test("supports break and continue",()=>assert.deepEqual(execute(
  "value n := 0\nwhile n < 6 do\nn += 1\nif n == 2 then\ncontinue\nend\nif n == 5 then\nbreak\nend\nspeak n\nend"
),[1,3,4]));
test("rejects break outside loops",()=>assert.throws(()=>execute("break"),/outside a loop/));
test("catches thrown values and executes finally",()=>assert.deepEqual(execute(
  'try\nthrow "problem"\ncatch error\nspeak error\nfinally\nspeak "cleanup"\nend'
),["problem","cleanup"]));
test("executes finally before returning",()=>assert.deepEqual(execute(
  'fn getValue()\ntry\nreturn 7\nfinally\nspeak "finally"\nend\nend\nspeak getValue()'
),["finally",7]));
test("does not let function break escape into caller loop",()=>assert.throws(()=>execute(
  "fn invalid()\nbreak\nend\nwhile true do\ninvalid()\nend"
),/cannot cross a function boundary/));
test("supports built-in standard modules",()=>assert.deepEqual(execute(
  'import "std/math" as math\nimport "std/text" as text\nimport "std/sequence" as seq\nspeak math.sqrt(81)\nspeak text.upper("astra")\nfor n in seq.range(1, 4) do\nspeak n\nend'
),[9,"ASTRA",1,2,3]));
test("supports array helpers and mutation",()=>assert.deepEqual(execute(
  'import "std/array" as array\nvalue items := [3, 1, 2]\narray.push(items, 4)\nspeak array.length(items)\nspeak array.sort(items)\nspeak array.pop(items)'
),[4,[1,2,3,4],4]));
test("checks function return types",()=>assert.throws(()=>execute(
  'fn wrong(): number\nreturn "text"\nend\nwrong()'
),/Type error/));

test("runs a for loop with break and continue",()=>assert.deepEqual(execute(
  "for n in [1, 2, 3, 4, 5] do\nif n == 2 then\ncontinue\nend\nif n == 5 then\nbreak\nend\nspeak n\nend"
),[1,3,4]));
test("creates a fresh block scope for each while iteration",()=>assert.deepEqual(execute(
  "value i := 0\nwhile i < 3 do\nvalue temporary := i\nspeak temporary\ni += 1\nend"
),[0,1,2]));
test("catches interpreter runtime errors",()=>assert.deepEqual(execute(
  'try\nspeak 1 / 0\ncatch problem\nspeak problem\nend'
),["Division by zero"]));
test("supports empty return before finally",()=>assert.deepEqual(execute(
  'fn done()\ntry\nreturn\nfinally\nspeak "closed"\nend\nend\ndone()\nspeak "after"'
),["closed","after"]));
test("rejects return outside a function",()=>assert.throws(()=>execute("return 1"),/outside a function/));
test("supports class instance types",()=>assert.deepEqual(execute(
  "class Point\nfn init(self, x: number, y: number)\nself.x = x\nself.y = y\nend\nfn sum(self): number\nreturn self.x + self.y\nend\nend\nvalue p: Point := Point(4, 9)\nspeak p.sum()"
),[13]));
test("supports string and array methods",()=>assert.deepEqual(execute(
  'value word := " Astra "\nspeak word.trim().upper()\nvalue list := [1, 2]\nlist.push(3)\nspeak list.length\nspeak list.join("-")'
),["ASTRA",3,"1-2-3"]));
test("supports math, text, sequence, and array standard modules",()=>assert.deepEqual(execute(
  'import "std/math" as math\nimport "std/text" as text\nimport "std/sequence" as seq\nimport "std/array" as array\nspeak math.sqrt(49)\nspeak text.contains("ASTRA", "TRA")\nspeak seq.range(2, 5)\nspeak array.reverse([1, 2, 3])'
),[7,true,[2,3,4],[3,2,1]]));
test("function break does not break its caller loop",()=>assert.throws(()=>execute(
  "fn invalid()\nbreak\nend\nwhile true do\ninvalid()\nend"
),/cannot cross a function boundary/));
